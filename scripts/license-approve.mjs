import { createHash } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cargoChecksums, inspect, lockedInventory } from './license-audit.mjs';
import { screen } from './license-candidates.mjs';
import { key } from './license-release.mjs';
import { acquireNpmSources } from './license-npm-sources.mjs';
import { inspectUpstream } from './license-upstream.mjs';
import { createProgress } from './license-progress.mjs';
import { scanProjectMaterial } from './license-assets.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const provenance = /\b(?:copied|adapted|derived|ported|borrowed|vendored|forked|based)\s+(?:from|on)\b|\b(?:third[- ]party|copyright|spdx-license-identifier|licensed under|license terms)\b|©/i;

// Gather multiple leads even when the initial screen stopped at its first
// obstacle. These are leads, not proof that the referenced material ships.
export function investigate(entry, texts = new Map()) {
  const findings = [];
  const evidence = inspect(entry, texts, (name, path) => {
    if (findings.length >= 50) return;
    // License files are already preserved separately; their boilerplate must
    // not consume the limited space for clues in the rest of the package.
    if (/^(?:licen[cs]es?|copying|notice|copyright)(?:[._ -]|$)/i.test(basename(name))) return;
    const bytes = readFileSync(path);
    if (bytes.includes(0)) return;
    const lines = bytes.toString('utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length && findings.length < 50; i++) {
      if (provenance.test(lines[i])) findings.push({ file: name, line: i + 1, excerpt: lines[i].trim().slice(0, 250) });
    }
  });
  return { issues: evidence.issues, notices: evidence.files, binaries: evidence.binaries, provenance: findings, findingsLimit: 50 };
}

// Decisions and notice paths belong solely to this run.
export function prepareApprovals(entries, results, read = readFileSync) {
  const byKey = new Map(entries.map(entry => [key(entry), entry]));
  const counts = new Map();
  for (const entry of entries) counts.set(key(entry), (counts.get(key(entry)) ?? 0) + 1);
  const notices = new Map();
  const approvals = [];
  for (const result of results) {
    if (!result.selected) continue;
    if (result.inventoryIndex === undefined && counts.get(result.key) !== 1) throw new Error(`Ambiguous package identity: ${result.key}`);
    const entry = result.inventoryIndex === undefined ? byKey.get(result.key) : entries[result.inventoryIndex];
    if (!entry || key(entry) !== result.key) throw new Error(`Changed inventory: ${result.key}`);
    if (!entry || entry.source !== result.source || entry.license !== result.license) throw new Error(`Changed inventory: ${result.key}`);
    const root = entry.ecosystem === 'cargo' ? dirname(entry.manifest) : entry.auditRoot || entry.path;
    const primary = read(join(root, result.notice));
    if (hash(primary) !== result.noticeSha256) throw new Error(`Notice changed during scan: ${result.key}`);
    const parts = [primary];
    for (const additional of result.additionalNotices ?? []) {
      const bytes = read(join(root, additional.name));
      if (hash(bytes) !== additional.hash) throw new Error(`Notice changed during scan: ${result.key}`);
      parts.push(Buffer.from(`\n\n--- ${additional.name} ---\n\n`), bytes);
    }
    const bytes = Buffer.concat(parts);
    const digest = hash(bytes);
    const notice = `notices/${digest}.txt`;
    notices.set(notice, bytes);
    approvals.push({ key: result.key, ...(result.packagePath ? { packagePath: result.packagePath } : {}), license: entry.license, source: entry.source, outcome: 'approved',
      notes: `Automated policy: selected ${result.selected}; matched standard terms${result.attribution ? ` (${result.attribution})` : result.selected === 'Apache-2.0' ? '' : ' and attribution'}, scanned package contents and verified locked archive ${result.archiveSha256}. Heuristic source scan; review additional obligations when distributing.`,
      notice, noticeSha256: digest });
  }
  return { approvals, notices };
}

export function draftNotices(approvals, notices) {
  const sections = approvals.map(item => {
    const text = notices.get(item.notice);
    if (!text || hash(text) !== item.noticeSha256) throw new Error(`Missing generated notice: ${item.key}`);
    return `## ${item.key}${item.packagePath ? ` (${item.packagePath})` : ''}\nDeclared license: ${item.license}\nSource: ${item.source}\n\n${text.toString('utf8').trim()}\n`;
  });
  return `INCOMPLETE REVIEW OUTPUT — NOT FOR DISTRIBUTION\nThis draft excludes unresolved dependencies and assets.\n\n${sections.join('\n')}`;
}

export function textReport(report) {
  const lines = ['LENS DEPENDENCY SCAN — INCOMPLETE',
    `${report.inventoryCount} inventory entries; ${report.approved.length} automatically approved; ${report.held.length} unresolved.`,
    'Automatic decisions are heuristic. Project material requires provenance review; release packaging is not verified.',
    ...(report.projectMaterial ? [`${report.projectMaterial.assets.length} project assets, ${report.projectMaterial.sourceClues.length} source provenance clues and ${report.projectMaterial.skippedLinks.length} skipped links. See decisions.json.`] : []), ''];
  const groups = Map.groupBy(report.held, item => item.reason);
  for (const [reason, members] of [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
    lines.push(`## ${reason} (${members.length})`);
    for (const item of members) {
      lines.push(`- ${item.key}${item.packagePath ? ` (${item.packagePath})` : ''} | ${item.license || 'unknown'} | ${item.usage}`);
      if (item.file) lines.push(`  Flagged: ${item.file}`);
      if (item.acquisition) lines.push(`  Source: ${item.acquisition}`);
      if (item.upstream) lines.push(`  Upstream: ${item.upstream.status}`);
      for (const clue of item.evidence.provenance.slice(0, 3)) lines.push(`  ${clue.file}:${clue.line}: ${clue.excerpt}`);
    }
    lines.push('');
  }
  if (report.projectMaterial) {
    lines.push('## Project assets requiring provenance review');
    for (const asset of report.projectMaterial.assets) lines.push(`- ${asset.path} | SHA-256 ${asset.sha256}`);
    lines.push('', '## Possible third-party source material');
    for (const clue of report.projectMaterial.sourceClues) lines.push(`- ${clue.path}:${clue.line}: ${clue.excerpt}`);
    if (report.projectMaterial.skippedLinks.length) lines.push('', '## Skipped symbolic links', ...report.projectMaterial.skippedLinks.map(path => `- ${path}`));
    lines.push('');
  }
  lines.push('Full evidence, notice hashes and all decisions: decisions.json', '');
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== '--offline')) throw new Error('Expected only --offline or no arguments');
  const paths = ['Cargo.lock', 'package-lock.json'];
  const before = paths.map(path => readFileSync(path));
  const lock = JSON.parse(before[1]);
  const progress = createProgress();
  progress.message('Reading locked dependency metadata...');
  const entries = lockedInventory(lock, undefined, { offline: args[0] === '--offline' });
  const workBase = resolve('target/license-audit/work');
  mkdirSync(workBase, { recursive: true });
  const workDir = mkdtempSync(join(workBase, 'run-'));
  try {
  progress.message('Acquiring npm package evidence...');
  const acquisition = await acquireNpmSources(entries, lock, workDir, { offline: args[0] === '--offline',
    progress: (...args) => progress.update('npm sources', ...args) });
  progress.message('Checking dependency licenses and archives...');
  const results = screen(entries, { dependencies: [] }, lock, cargoChecksums(before[0].toString('utf8')),
    (...args) => progress.update('Screening', ...args));
  const { approvals, notices } = prepareApprovals(entries, results);
  for (let i = 0; i < paths.length; i++) {
    if (hash(readFileSync(paths[i])) !== hash(before[i])) throw new Error(`${paths[i]} changed during scan; no reviews written`);
  }
  const byKey = new Map(entries.map(entry => [key(entry), entry]));
  const evidenceTexts = new Map();
  const unresolved = results.filter(result => !result.selected);
  progress.message('Investigating unresolved package contents...');
  const held = unresolved.map((result, index) => {
    progress.update('Investigation', index, unresolved.length, result.key);
    const entry = entries[result.inventoryIndex] ?? byKey.get(result.key);
    return { ...result, acquisition: acquisition.get(entry.path), evidence: investigate(entry, evidenceTexts) };
  });
  progress.update('Investigation', unresolved.length, unresolved.length);
  progress.message('Looking for upstream license evidence...');
  const upstreamTexts = await inspectUpstream(entries, held, { offline: args[0] === '--offline',
    progress: (...args) => progress.update('Upstream', ...args) });
  progress.message('Scanning project assets and source attribution clues...');
  const projectMaterial = scanProjectMaterial();
  for (let i = 0; i < paths.length; i++) {
    if (hash(readFileSync(paths[i])) !== hash(before[i])) throw new Error(`${paths[i]} changed during investigation; no report written`);
  }
  progress.message('Writing independent report and notices...');
  mkdirSync('target/license-audit/runs', { recursive: true });
  const dir = mkdtempSync('target/license-audit/runs/run-');
  mkdirSync(join(dir, 'notices'));
  for (const [path, bytes] of notices) writeFileSync(join(dir, path), bytes, { flag: 'wx' });
  mkdirSync(join(dir, 'evidence'));
  for (const [digest, bytes] of new Map([...evidenceTexts, ...upstreamTexts])) writeFileSync(join(dir, 'evidence', `${digest}.txt`), bytes, { flag: 'wx' });
  const report = { schemaVersion: 1, lockfiles: Object.fromEntries(paths.map((path, i) => [path, hash(before[i])])),
    inventoryCount: entries.length, approved: approvals, held, projectMaterial };
  writeFileSync(join(dir, 'decisions.json'), `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
  writeFileSync(join(dir, 'REPORT.txt'), textReport(report), { flag: 'wx' });
  writeFileSync(join(dir, 'NOTICES-INCOMPLETE.txt'), draftNotices(approvals, notices), { flag: 'wx' });
  console.log(`Automatically approved ${approvals.length} dependencies; ${held.length} remain unresolved.`);
  console.log(`Independent report: ${join(dir, 'decisions.json')}`);
  console.log('Release still requires the separate release check and distribution obligations.');
  } finally {
    if (!resolve(workDir).startsWith(workBase + sep)) throw new Error('Unsafe temporary directory');
    rmSync(workDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
