import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inventory } from './license-inventory.mjs';

const requiredAssetFields = ['name', 'source', 'revision', 'upstreamPath', 'usage', 'buildFeatures', 'license', 'copyright', 'changes', 'outcome'];
export const key = entry => `${entry.ecosystem}:${entry.name}@${entry.version}`;
const known = value => typeof value === 'string' && value.trim() !== '' && !/^(?:unknown|noassertion|unlicensed)$/i.test(value.trim());

// Review records are explicit per version and license expression. A notice is
// included verbatim; license identifiers alone are not copyright notices.
export function checkRelease(entries, reviews, assets, readText, hashFile) {
  const problems = [];
  const notices = [];
  const approved = new Set();
  const reviewed = new Map();
  for (const review of reviews) {
    if (reviewed.has(review.key)) problems.push(`Duplicate review: ${review.key}`);
    reviewed.set(review.key, review);
  }
  for (const entry of entries) {
    const id = key(entry);
    const review = reviewed.get(id);
    if (!known(entry.license) || !known(entry.source) || !review || review.license !== entry.license || review.source !== entry.source || review.outcome !== 'approved' || !known(review.notes) || !known(review.notice) || !known(review.noticeSha256)) {
      const detail = review?.outcome !== 'approved' && review?.notes ? ` — ${review.notes}` : '';
      problems.push(`Unreviewed or changed dependency: ${id} (${entry.license || 'unknown license'})${detail}`);
      continue;
    }
    try {
      const notice = readText(review.notice);
      if (!notice.trim()) throw new Error('empty notice');
      if (hashFile(review.notice) !== review.noticeSha256) throw new Error('notice changed');
      // MPL source distribution has not yet been implemented in the release
      // workflow. An approval record alone must never bypass that obligation.
      notices.push(`## ${id}\nLicense: ${entry.license}\n\n${notice.trim()}\n`);
      if (/\bMPL-2\.0\b/.test(entry.license)) throw new Error('MPL source distribution is not implemented');
      approved.add(id);
    } catch (error) { problems.push(`Notice for ${id}: ${error.message}`); }
  }
  for (const asset of assets) {
    const validFields = requiredAssetFields.every(field => known(asset[field]));
    if (!validFields || asset.outcome !== 'approved' || !asset.notice || !asset.noticeSha256 || !Array.isArray(asset.files) || !asset.files.length) {
      problems.push(`Unreviewed asset: ${asset.name || '(unnamed)'}`);
      continue;
    }
    try {
      for (const file of asset.files) {
        if (!file.path || !file.sha256 || hashFile(file.path) !== file.sha256) throw new Error(`missing or modified file: ${file.path}`);
      }
      const notice = readText(asset.notice);
      if (!notice.trim()) throw new Error('empty notice');
      if (hashFile(asset.notice) !== asset.noticeSha256) throw new Error('notice changed');
      notices.push(`## ${asset.name}\nSource: ${asset.source} (${asset.revision})\nLicense: ${asset.license}\n\n${notice.trim()}\n`);
      if (/\bMPL-2\.0\b/.test(asset.license)) throw new Error('MPL source distribution is not implemented');
    } catch (error) { problems.push(`Asset ${asset.name}: ${error.message}`); }
  }
  return { problems, notices: notices.join('\n'), approved };
}

function localPath(path) {
  const root = resolve('.');
  const absolute = resolve(root, path);
  if (!absolute.startsWith(root + sep)) throw new Error(`Path must be inside repository: ${path}`);
  return absolute;
}

export function parseTarget(args) {
  if (args.length !== 2 || args[0] !== '--target' || !/^[A-Za-z0-9_]+-[A-Za-z0-9_]+-[A-Za-z0-9_.-]+$/.test(args[1])) {
    throw new Error('Specify exactly one release target: --target <rust-triple>');
  }
  return args[1];
}

export function checkReviews(entries, records) {
  const hash = path => createHash('sha256').update(readFileSync(localPath(path))).digest('hex');
  for (const path of ['Cargo.lock', 'package-lock.json']) {
    if (records.lockfiles?.[path] !== hash(path)) throw new Error(`Release blocked: ${path} changed since review`);
  }
  const result = checkRelease(entries, records.dependencies, records.assets,
    path => readFileSync(localPath(path), 'utf8'), hash);
  const registered = new Set(records.assets.flatMap(asset => asset.files?.map(file => file.path) ?? []));
  const assetFile = /\.(?:png|svg|jpe?g|gif|webp|ico|icns|otf|ttf|woff2?|tex|sty|cls|bib|dll|so|dylib|exe|lib|a|wasm|node|jar|zip|tgz)$/i;
  for (const dir of ['src-tauri/icons', 'docs/design/reference', 'src', 'src-tauri/src', 'public', 'docs', 'vendor', 'third-party']) {
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (file.isDirectory()) continue;
      const path = relative('.', resolve(file.parentPath, file.name)).replaceAll(sep, '/');
      if (registered.has(path)) continue;
      if (dir === 'docs' && path.startsWith('docs/design/reference/')) continue;
      if (['src', 'src-tauri/src', 'docs', 'public'].includes(dir) && !assetFile.test(path)) continue;
      result.problems.push(`Unregistered asset: ${path}`);
    }
  }
  return result;
}

function main() {
  // Never leave an old notice file looking like the output of this run.
  rmSync('target/license-notices/THIRD-PARTY-NOTICES.txt', { force: true });
  const args = process.argv.slice(2);
  const exportNotices = args[0] === '--export-notices';
  const reportPath = 'target/license-notices/INCOMPLETE-REVIEW.txt';
  rmSync(reportPath, { force: true });
  const target = parseTarget(exportNotices ? args.slice(1) : args);
  const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--locked', '--format-version', '1', '--filter-platform', target], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  const records = JSON.parse(readFileSync('licenses/reviews.json', 'utf8'));
  const result = checkReviews(inventory(metadata, lock), records);
  if (exportNotices) {
    mkdirSync('target/license-notices', { recursive: true });
    const temporaryPath = `${reportPath}.${process.pid}.tmp`;
    try {
      writeFileSync(temporaryPath, `INCOMPLETE REVIEW OUTPUT — NOT FOR DISTRIBUTION\nTarget: ${target}\nRelease packaging, target verification and source delivery are not implemented.\n\nBLOCKERS (${result.problems.length}):\n${result.problems.join('\n') || 'No review problems found; release packaging remains blocked.'}\n\nREVIEWED NOTICES:\n\n${result.notices}`, { encoding: 'utf8', flag: 'wx' });
      renameSync(temporaryPath, reportPath);
    } finally { rmSync(temporaryPath, { force: true }); }
    console.log(`Incomplete review report written to ${reportPath}; release remains blocked.`);
    return;
  }
  if (result.problems.length) {
    for (const problem of result.problems) console.error(problem);
    throw new Error(`Release blocked: ${result.problems.length} review or notice problem(s)`);
  }
  throw new Error(`Release blocked for ${target}: target build verification and source distribution packaging are not implemented`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
