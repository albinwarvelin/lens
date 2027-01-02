import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inventory } from './license-inventory.mjs';
import { inspectBuild } from './license-build.mjs';
import { checkReviews, key } from './license-release.mjs';

const targets = ['x86_64-pc-windows-msvc', 'aarch64-apple-darwin'];
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const noticeName = /^(licen[cs]es?|copying|notice|copyright|third[-_ ]party[-_ ](notices?|licen[cs]es?))([._ -]|$)/i;
const binaryName = /\.(dll|lib|exe|so|dylib|a|node|wasm|ttf|otf|woff2?)$/i;
const sections = ['Confirmed contributors', 'Open review questions', 'Runtime candidates', 'Build, development and other targets', 'Approved, with local findings'];

export function lockedInventory(lock, target, { offline = true } = {}) {
  const args = ['metadata', '--locked', ...(offline ? ['--offline'] : []), '--format-version', '1'];
  if (target) args.push('--filter-platform', target);
  const metadata = execFileSync('cargo', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return inventory(JSON.parse(metadata), lock);
}

// Cargo's generated registry records use one package table per locked version.
// Check the cached archive independently of the unpacked source tree.
export function cargoChecksums(lock) {
  const checksums = new Map();
  for (const block of lock.split(/^\[\[package\]\]$/m)) {
    const name = block.match(/^name = "([^"]+)"$/m)?.[1];
    const version = block.match(/^version = "([^"]+)"$/m)?.[1];
    const checksum = block.match(/^checksum = "([a-f0-9]{64})"$/m)?.[1];
    if (checksum) checksums.set(`cargo:${name}@${version}`, checksum);
  }
  return checksums;
}

export function cratePath(entry) {
  const registry = dirname(dirname(entry.manifest));
  return join(registry, '..', '..', 'cache', basename(registry), `${entry.name}-${entry.version}.crate`);
}

export function verifyArchives(entries, lock) {
  const checksums = cargoChecksums(lock);
  const verified = new Map();
  const missing = [];
  for (const entry of entries.filter(e => e.ecosystem === 'cargo')) {
    const id = key(entry);
    const expected = checksums.get(id);
    const archive = cratePath(entry);
    try {
      if (!expected) {
        missing.push(id);
        continue;
      }
      const actual = createHash('sha256').update(readFileSync(archive)).digest('hex');
      if (actual !== expected) throw new Error(`Cargo archive checksum mismatch: ${id}`);
      verified.set(id, actual);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      missing.push(id);
    }
  }
  return { verified, missing };
}

// Local evidence only. A matching text says nothing about other files or
// whether a package ships. Never follow links or inspect nested npm packages.
export function inspect(entry, texts, visitFile) {
  const files = [];
  const binaries = [];
  const issues = [];
  const root = entry.ecosystem === 'cargo' ? dirname(entry.manifest) : entry.auditRoot || entry.path;
  try {
    if (entry.ecosystem === 'npm') {
      if (!entry.auditRoot && (!root.startsWith('node_modules/') || root.split('/').some(part => part === '..' || part.includes('\\')))) {
        throw new Error('Invalid npm path');
      }
      if (!lstatSync(root).isDirectory()) throw new Error('Expected an installed package directory');
      const pkg = readJson(join(root, 'package.json'));
      if (pkg.name !== entry.name || pkg.version !== entry.version) throw new Error('Installed name or version differs from lockfile');
      if (pkg.license !== entry.license) issues.push('Installed license differs from lockfile');
    }
    const dirs = [root];
    for (const dir of dirs) {
      for (const file of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, file.name);
        const name = relative(root, path).replaceAll(sep, '/');
        if (file.isSymbolicLink()) issues.push(`Skipped link ${name}`);
        if (file.isDirectory() && file.name !== 'node_modules') dirs.push(path);
        if (!file.isFile()) continue;
        if (visitFile) visitFile(name, path);
        if (binaryName.test(file.name)) binaries.push(name);
        if (!noticeName.test(file.name)) continue;
        const bytes = readFileSync(path);
        const hash = createHash('sha256').update(bytes).digest('hex');
        texts.set(hash, bytes);
        files.push({ name, hash });
        if (!bytes.toString('utf8').trim()) issues.push(`Empty text ${name}`);
      }
    }
    if (!files.length) issues.push('No license or notice file found');
  } catch (error) {
    issues.push(error.code === 'ENOENT' ? 'Local source missing' : error.code || error.message);
  }
  return { files, binaries, issues };
}

export function audit(entries, graphs, records, result, build, archives) {
  const texts = new Map();
  const reviewedFiles = [];
  const batches = new Map();
  const reviews = new Map(records.dependencies.map(review => [review.key, review]));
  const lines = ['LENS LICENSE AUDIT — INCOMPLETE, NOT FOR DISTRIBUTION'];
  let missing = 0;
  let flagged = 0;
  for (const entry of entries) {
    const id = key(entry);
    const review = reviews.get(id);
    const evidence = inspect(entry, texts);
    const { files, binaries, issues } = evidence;
    if (issues.includes('Local source missing')) missing++;
    const usage = graphs.map(graph => graph.get(id) ?? 'absent');
    const runtime = usage.includes('runtime candidate');
    const approved = result.approved.has(id);
    const openQuestion = !approved && Boolean(review?.notes);
    const needsAttention = Boolean(issues.length || binaries.length || openQuestion || !entry.license || /MPL|GPL/.test(entry.license));
    if (approved && !needsAttention) {
      for (const file of files) reviewedFiles.push(`${id} | ${file.name} | texts/${file.hash}.txt`);
      continue;
    }
    if (needsAttention) flagged++;
    let section = 'Build, development and other targets';
    if (runtime) section = 'Runtime candidates';
    if (openQuestion) section = 'Open review questions';
    if (build?.contributors.has(id)) section = 'Confirmed contributors';
    if (approved) section = 'Approved, with local findings';
    const hashes = files.map(file => file.hash).sort();
    // Keep exceptions separate, even when their license text matches.
    const group = JSON.stringify([section, entry.license, needsAttention ? id : hashes]);
    if (!batches.has(group)) batches.set(group, { section, hashes, entries: [], needsAttention });
    batches.get(group).entries.push({ id, entry, review, evidence, usage });
  }
  const grouped = [...batches.values()].filter(batch => batch.entries.length > 1);
  const groupedCount = grouped.reduce((sum, batch) => sum + batch.entries.length, 0);
  lines.push(`${entries.length} dependencies | ${result.approved.size} approved | ${entries.length - result.approved.size} outstanding`,
    `${groupedCount} packages share identical evidence across ${grouped.length} review groups`,
    `${missing} missing local sources | ${flagged} packages with findings or existing questions | ${texts.size} distinct texts`,
    `Target columns in order: ${targets.join(' | ')}`,
    'Local evidence only. Runtime candidates come from dependency graphs, not inspected builds.',
    'Identical files can be reviewed together. Check each package for other terms and bundled material.',
    'The release check still requires target verification, packaging and source delivery.', '',
    ...(build?.lines ?? []));
  if (archives) {
    lines.push('## Cached Cargo archives', `${archives.verified.size} match Cargo.lock; ${archives.missing.length} unavailable or without a checksum`,
      ...archives.missing.map(id => `  Unverified: ${id}`), '');
  }
  const sorted = [...batches.values()].sort((a, b) => sections.indexOf(a.section) - sections.indexOf(b.section)
    || Number(b.needsAttention) - Number(a.needsAttention) || b.entries.length - a.entries.length);
  for (const { section, hashes, entries: members } of sorted) {
    lines.push(`## ${section} — ${members.length} package(s) — ${members[0].entry.license || 'unknown license'}`);
    for (const hash of new Set(hashes)) lines.push(`  texts/${hash}.txt`);
    for (const { id, entry, review, evidence, usage } of members) {
      lines.push(`- ${id} | ${usage.join(' | ')}`, `  ${entry.source || 'Unknown source'}`);
      if (review?.notes) lines.push(`  Review: ${review.notes}`);
      for (const issue of evidence.issues) lines.push(`  Check: ${issue}`);
      if (evidence.binaries.length) {
        const examples = evidence.binaries.slice(0, 5).join(', ');
        lines.push(`  Binaries or fonts (${evidence.binaries.length}): ${examples}`);
      }
      for (const file of evidence.files) lines.push(`  ${file.name} → ${file.hash}`);
    }
    lines.push('');
  }
  lines.push('## Local files for approved packages', ...reviewedFiles, '',
    '## Release check findings', ...result.problems, '', '## Reviewed notices', result.notices);
  return { report: lines.join('\n'), texts, missing };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--build')) throw new Error('Expected only --build or no arguments');
  const dir = 'target/license-audit';
  const reportPath = join(dir, 'REVIEW.txt');
  rmSync(reportPath, { force: true });
  const lock = readJson('package-lock.json');
  const records = readJson('licenses/reviews.json');
  const entries = lockedInventory(lock);
  const result = checkReviews(entries, records);
  const archives = verifyArchives(entries, readFileSync('Cargo.lock', 'utf8'));
  const graphs = targets.map(target => new Map(lockedInventory(lock, target).map(entry => [key(entry), entry.usage])));
  mkdirSync(dir, { recursive: true });
  const build = args.length ? await inspectBuild(dir, entries, result.approved) : undefined;
  const { report, texts, missing } = audit(entries, graphs, records, result, build, archives);
  mkdirSync(join(dir, 'texts'), { recursive: true });
  for (const [hash, bytes] of texts) writeFileSync(join(dir, 'texts', `${hash}.txt`), bytes);
  const temporary = `${reportPath}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, report, { flag: 'wx' });
    renameSync(temporary, reportPath);
  } finally { rmSync(temporary, { force: true }); }
  console.log(`Scanned ${entries.length} dependencies. ${result.approved.size} approved, ${entries.length - result.approved.size} outstanding, ${missing} missing locally.`);
  if (build) console.log(`${build.contributors.size} confirmed build contributors, ${build.pending.length} without approval.`);
  console.log(`Review report: ${reportPath} (release blocked)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
