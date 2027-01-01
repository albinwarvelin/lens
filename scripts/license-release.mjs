import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inventory } from './license-inventory.mjs';

const requiredAssetFields = ['name', 'source', 'revision', 'upstreamPath', 'license', 'copyright', 'changes', 'outcome'];
const key = entry => `${entry.ecosystem}:${entry.name}@${entry.version}`;

// Review records are explicit per version and license expression. A notice is
// included verbatim; license identifiers alone are not copyright notices.
export function checkRelease(entries, reviews, assets, readText, hashFile) {
  const problems = [];
  const notices = [];
  const reviewed = new Map();
  for (const review of reviews) {
    if (reviewed.has(review.key)) problems.push(`Duplicate review: ${review.key}`);
    reviewed.set(review.key, review);
  }
  for (const entry of entries) {
    const id = key(entry);
    const review = reviewed.get(id);
    if (!entry.license || !entry.source || !review || review.license !== entry.license || review.source !== entry.source || review.outcome !== 'approved' || !review.notes || !review.notice || !review.noticeSha256) {
      problems.push(`Unreviewed or changed dependency: ${id} (${entry.license || 'unknown license'})`);
      continue;
    }
    try {
      const notice = readText(review.notice);
      if (!notice.trim()) throw new Error('empty notice');
      if (hashFile(review.notice) !== review.noticeSha256) throw new Error('notice changed');
      // MPL source distribution has not yet been implemented in the release
      // workflow. An approval record alone must never bypass that obligation.
      if (/\bMPL-2\.0\b/.test(entry.license)) throw new Error('MPL source distribution is not implemented');
      notices.push(`## ${id}\nLicense: ${entry.license}\n\n${notice.trim()}\n`);
    } catch (error) { problems.push(`Notice for ${id}: ${error.message}`); }
  }
  for (const asset of assets) {
    const validFields = requiredAssetFields.every(field => typeof asset[field] === 'string' && asset[field].trim() && asset[field].trim().toLowerCase() !== 'unknown');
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
    } catch (error) { problems.push(`Asset ${asset.name}: ${error.message}`); }
  }
  return { problems, notices: notices.join('\n') };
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

function main() {
  const target = parseTarget(process.argv.slice(2));
  const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--locked', '--format-version', '1', '--filter-platform', target], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  const records = JSON.parse(readFileSync('licenses/reviews.json', 'utf8'));
  for (const path of ['Cargo.lock', 'package-lock.json']) {
    const actual = createHash('sha256').update(readFileSync(path)).digest('hex');
    if (records.lockfiles?.[path] !== actual) throw new Error(`Release blocked: ${path} changed since review`);
  }
  const result = checkRelease(inventory(metadata, lock), records.dependencies, records.assets,
    path => readFileSync(localPath(path), 'utf8'),
    path => createHash('sha256').update(readFileSync(localPath(path))).digest('hex'));
  if (result.problems.length) {
    for (const problem of result.problems) console.error(problem);
    throw new Error(`Release blocked: ${result.problems.length} review or notice problem(s)`);
  }
  const destination = 'target/license-notices/THIRD-PARTY-NOTICES.txt';
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, `Third-party notices\n\n${result.notices}`, 'utf8');
  console.log(`License review passed for ${target}; notices written to ${destination}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
