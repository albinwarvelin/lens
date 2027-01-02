import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { cargoChecksums, cratePath, inspect, lockedInventory } from './license-audit.mjs';
import { key } from './license-release.mjs';

// Fingerprints of the complete terms after whitespace and case normalization.
// Compare the grant and disclaimer separately from the package's attribution.
// References: opensource.org/license/{mit,isc,bsd-2-clause,bsd-3-clause}
// and apache.org/licenses/LICENSE-2.0 (sections 1–9 and optional appendix).
const terms = {
  MIT: ['permission is hereby granted', '56959050891f7b737ac4e803051170c7197f02df73d80bd9a78d968e305bf558'],
  ISC: ['permission to use', 'a2a686418bbdbf37f28aaf01ff3aef45cfe077a641470465923c8c23fcbe08f9'],
  'BSD-2-Clause': ['redistribution and use', 'a63ef1112ebbd402f4b08567180951af8e947e407c24ee835882c6ffa65195d0'],
  'BSD-3-Clause': ['redistribution and use', 'e67a28b98bc45809b4963df778c62512492386503bfb2d148039abcf2d3525a7'],
};
const sha256 = value => createHash('sha256').update(value).digest('hex');
const normalize = text => text.replace(/\s+/g, ' ').trim().toLowerCase();
// Select an expressly offered MIT alternative, never a branch of an AND or
// WITH expression. Slash was historically used for OR in Cargo manifests.
export function selectLicense(expression) {
  if (expression === 'Apache-2.0') return expression;
  if (/^(?:MIT AND Apache-2\.0|Apache-2\.0 AND MIT)$/.test(expression)) return 'MIT AND Apache-2.0';
  if (Object.hasOwn(terms, expression)) return expression;
  if (typeof expression !== 'string' || /[()]|\b(?:AND|WITH)\b/i.test(expression)) return null;
  const choices = expression.split(/\s+OR\s+|\s*\/\s*/);
  const known = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'Unlicense', '0BSD', 'Zlib', 'LGPL-2.1-or-later']);
  if (choices.length > 1 && choices.every(choice => known.has(choice)) && choices.includes('MIT')) return 'MIT';
  return null;
}
const extraMaterial = /(?:^|\/)(?:vendor(?:ed)?|third[-_ ]?party|external|bundled|forks?|licenses?)(?:\/|$)|\.(?:zip|tar|gz|tgz|7z|jar|pdf|png|jpe?g|svg|ico|map|min\.js|bin|dat|class|exe|dll|lib|wasm)$/i;
const provenance = /\b(?:copied|adapted|derived|ported|borrowed|taken|vendored|translated|forked|modified|based|inspired|comes straight)\s+(?:from|on)\b|\b(?:third[- ]party|all rights reserved|copyright|[a-z]+ public license|non[- ]commercial|redistribution|spdx-license-identifier|licensed under|license terms)\b|©/i;

// Exact boilerplate lines describing the changelog format or the package's
// own declared license are not, on their own, evidence of copied code. All
// other lines, including other lines in these files, remain subject to review.
export function provenanceClue(name, bytes, declared) {
  if (bytes.includes(0)) return true;
  const markdown = /^(?:readme|changelog|changes)(?:\.[a-z0-9]+)?$/i.test(name.split('/').pop());
  const lines = bytes.toString('utf8').split(/\r?\n/).filter(line => {
    const trimmed = line.trim();
    if (markdown && /^the format is based on \[keep a changelog\]\(https:\/\/keepachangelog\.com\/en\/1\.0\.0\/\),?$/i.test(trimmed)) return false;
    return !(markdown && /^this project is licensed under the \[mit license\]\(license\)\.$/i.test(trimmed) && declared === 'MIT');
  });
  return provenance.test(lines.join('\n'));
}

function matchesApache(text) {
  const [body, appendix, extra] = normalize(text).split('end of terms and conditions');
  if (extra !== undefined || appendix === undefined) return false;
  if (sha256(body.trim()) !== '5b0cc88e22a82040428fa64c42868c1cadfcba123b56128368d55e85b5b5b16f') return false;
  const canonicalAppendix = appendix.replace('"{}"', '"[]"').replace('{yyyy}', '[yyyy]').replace('{name of copyright owner}', '[name of copyright owner]');
  return !appendix.trim() || sha256(`end of terms and conditions${canonicalAppendix}`) === '23c4cea66e280df52f1180f4c2aee51d39e2490f15ddbad3f7b43e582999317c';
}

export function matchTerms(license, files, texts) {
  const selected = selectLicense(license);
  if (!selected) return { reason: 'License expression needs a separate review' };
  if (selected === 'Apache-2.0') {
    if (files.length !== 1 || !/^(?:licen[cs]e|copying)(?:[-_. ]apache(?:[-_. ]2(?:\.0)?)?)?(?:\.(?:md|txt))?$/i.test(files[0].name)) return { reason: 'Missing, additional or nonstandard notice files' };
    if (!matchesApache(texts.get(files[0].hash).toString('utf8'))) return { reason: 'Terms differ from the reference text' };
    return { selected, notice: files[0].name, noticeSha256: files[0].hash };
  }
  const apache = files.find(file => /^licen[cs]e[-_. ]apache(?:[-_. ]2(?:\.0)?)?(?:\.(?:md|txt))?$/i.test(file.name));
  if (selected === 'MIT AND Apache-2.0' && !apache) return { reason: 'Missing Apache license required by AND expression' };
  if (apache && (!license.includes('Apache-2.0') || !matchesApache(texts.get(apache.hash).toString('utf8')))) {
    return { reason: 'Unfamiliar or unexpected Apache license file' };
  }
  const primary = files.filter(file => file !== apache);
  if (primary.length !== 1
      || !/^(?:licen[cs]e|copying)(?:[-_. ](?:mit|isc|bsd))?(?:\.(?:md|txt))?$/i.test(primary[0].name)) {
    return { reason: 'Missing, additional or nonstandard notice files' };
  }
  const text = texts.get(primary[0].hash).toString('utf8');
  const [start, expected] = terms[selected === 'MIT AND Apache-2.0' ? 'MIT' : selected];
  const body = normalize(text);
  const offset = body.indexOf(start);
  const grant = body.slice(offset);
  if (offset < 0 || (sha256(grant) !== expected && (grant.endsWith('.') || sha256(`${grant}.`) !== expected))) return { reason: 'Terms differ from the reference text' };
  const header = body.slice(0, offset).trim();
  // Some publishers supply the complete MIT grant without a copyright line.
  // Preserve the text as given; do not infer ownership from package authors.
  const missingAttribution = (selected === 'MIT' || selected === 'MIT AND Apache-2.0')
    && /^(?:|(?:# )?(?:the )?mit license(?: \(mit\))?)$/.test(header);
  const attribution = header.match(/^(?:(?:# )?(?:the )?(?:mit|isc|bsd [23]-clause) license(?: \(mit\))? )?copyright (?:\(c\) |© )?(.+)$/);
  const holder = attribution?.[1].replace(/all rights reserved\.?$/, '').trim();
  if (!missingAttribution && (!holder || !/[a-z]/i.test(holder)
      || /[<>]|\b(?:placeholder|your name|copyright holder|unknown|permission|prohibited|restrictions?|except|unless|subject to|non[- ]commercial|only|license)\b/i.test(holder))) {
    return { reason: 'Missing or uncertain copyright attribution' };
  }
  return { selected, notice: primary[0].name, noticeSha256: primary[0].hash,
    ...(missingAttribution ? { attribution: 'not stated in license text' } : {}),
    ...(selected === 'MIT AND Apache-2.0' ? { additionalNotices: [{ name: apache.name, hash: apache.hash }] } : {}) };
}

export function cachedArchive(entry, lock, checksums) {
  if (entry.ecosystem === 'cargo') {
    const expected = checksums.get(key(entry));
    if (!expected) throw new Error('No locked Cargo checksum');
    const bytes = readFileSync(cratePath(entry));
    if (sha256(bytes) !== expected) throw new Error('Cargo checksum mismatch');
    return bytes;
  }
  const integrity = lock.packages[entry.path].integrity;
  if (!/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity)) throw new Error('No supported npm integrity hash');
  const digest = Buffer.from(integrity.slice(7), 'base64').toString('hex');
  const relative = join('_cacache', 'content-v2', 'sha512', digest.slice(0, 2), digest.slice(2, 4), digest.slice(4));
  const cache = process.platform === 'win32' ? join(process.env.LOCALAPPDATA || homedir(), 'npm-cache') : join(homedir(), '.npm');
  if (entry.auditArchive) {
    if (createHash('sha512').update(entry.auditArchive).digest('hex') !== digest) throw new Error('npm integrity mismatch');
    return entry.auditArchive;
  }
  const path = [process.env.npm_config_cache, '.npm-cache', cache].filter(Boolean).map(root => join(root, relative)).find(existsSync);
  if (!path) throw new Error('npm archive unavailable locally');
  const bytes = readFileSync(path);
  if (createHash('sha512').update(bytes).digest('hex') !== digest) throw new Error('npm integrity mismatch');
  return bytes;
}

// Compare each file independently: comparing concatenated contents alone can
// miss bytes moved between adjacent files. Unsupported tar formats stay held.
export function verifyContents(bytes, prefix, files) {
  const raw = gunzipSync(bytes, { maxOutputLength: 256 * 1024 * 1024 });
  const string = bytes => bytes.toString('utf8').replace(/\0.*$/s, '');
  const seen = new Set();
  let paxPath;
  let offset = 0;
  while (offset + 512 <= raw.length) {
    const header = raw.subarray(offset, offset + 512);
    offset += 512;
    if (header.every(byte => byte === 0)) break;
    const number = field => {
      const value = string(field).trim();
      if (!/^[0-7]+$/.test(value)) throw new Error('Unsupported tar numeric field');
      return parseInt(value, 8);
    };
    const expected = number(header.subarray(148, 156));
    let checksum = 0;
    for (let i = 0; i < 512; i++) checksum += i >= 148 && i < 156 ? 32 : header[i];
    if (checksum !== expected) throw new Error('Invalid tar header checksum');
    const size = number(header.subarray(124, 136));
    if (!Number.isSafeInteger(size) || offset + size > raw.length) throw new Error('Invalid tar file size');
    const content = raw.subarray(offset, offset + size);
    offset += Math.ceil(size / 512) * 512;
    const type = String.fromCharCode(header[156] || 48);
    if (type === 'x') {
      let pos = 0;
      while (pos < content.length) {
        const space = content.indexOf(32, pos);
        const length = Number(content.subarray(pos, space).toString('ascii'));
        if (space < 0 || !Number.isSafeInteger(length) || length <= space - pos + 1 || pos + length > content.length || content[pos + length - 1] !== 10) throw new Error('Invalid tar extended header');
        const record = content.subarray(space + 1, pos + length - 1).toString('utf8');
        if (record.startsWith('path=')) paxPath = record.slice(5);
        if (record.startsWith('size=') || record.startsWith('linkpath=')) throw new Error('Unsupported tar extended entry');
        pos += length;
      }
      continue;
    }
    const base = string(header.subarray(0, 100));
    const parent = string(header.subarray(345, 500));
    const name = paxPath ?? (parent ? `${parent}/${base}` : base);
    paxPath = undefined;
    if (type === '5') continue;
    if (type !== '0') throw new Error('Unsupported tar entry type');
    const path = name.slice(prefix.length);
    if (!name.startsWith(prefix) || !files.has(path) || seen.has(path)) throw new Error('Archive file list differs from local package');
    seen.add(path);
    if (!content.equals(files.get(path))) throw new Error('Package contents differ from locked archive');
  }
  if (paxPath || seen.size !== files.size) throw new Error('Package contents differ from locked archive');
}

export function screen(entries, records, lock, checksums, progress = () => {}) {
  const reviews = new Map(records.dependencies.map(review => [review.key, review]));
  const results = [];
  for (const [index, entry] of entries.entries()) {
    progress(index, entries.length, key(entry));
    const id = key(entry);
    const review = reviews.get(id);
    if (review?.outcome === 'approved' && review.source === entry.source && review.license === entry.license) continue;
    const result = { key: id, inventoryIndex: index, license: entry.license, source: entry.source, usage: entry.usage,
      ...(entry.ecosystem === 'npm' ? { packagePath: entry.path } : {}) };
    results.push(result);
    if (review) {
      result.reason = review.source !== entry.source || review.license !== entry.license
        ? 'Existing review differs from the current source or license'
        : review.notes || 'Existing review needs attention';
      continue;
    }
    if (!entry.source || !entry.license) {
      result.reason = 'Missing source or declared license';
      continue;
    }
    if (!selectLicense(entry.license)) {
      result.reason = 'License expression needs a separate review';
      continue;
    }
    const texts = new Map();
    const files = new Map();
    const evidence = inspect(entry, texts, (name, path) => {
      if (entry.ecosystem === 'cargo' && name === '.cargo-ok') return;
      files.set(name, readFileSync(path));
    });
    const finding = matchTerms(entry.license, evidence.files, texts);
    const issue = evidence.issues[0] || finding.reason;
    if (issue) {
      result.reason = issue;
      continue;
    }
    const notices = new Set(evidence.files.map(file => file.name));
    const extra = [...files].find(([name, bytes]) => !notices.has(name)
      && (extraMaterial.test(name) || provenanceClue(name, bytes, entry.license)));
    if (evidence.binaries.length || extra) {
      result.reason = 'Possible bundled material or separate attribution';
      result.file = evidence.binaries[0] || extra[0];
      continue;
    }
    try {
      const archive = cachedArchive(entry, lock, checksums);
      const prefix = entry.ecosystem === 'cargo' ? `${entry.name}-${entry.version}/` : 'package/';
      verifyContents(archive, prefix, files);
      Object.assign(result, finding, { archiveSha256: sha256(archive) });
    } catch (error) {
      result.reason = error.code === 'ENOENT' ? 'Local archive or tar unavailable' : error.message;
    }
  }
  progress(entries.length, entries.length);
  return results;
}

function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--json')) throw new Error('Only --json is supported');
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  const records = JSON.parse(readFileSync('licenses/reviews.json', 'utf8'));
  const entries = lockedInventory(lock);
  const results = screen(entries, records, lock, cargoChecksums(readFileSync('Cargo.lock', 'utf8')));
  const candidates = results.filter(result => result.selected);
  const held = results.filter(result => !result.selected);
  if (args.length) {
    console.log(JSON.stringify({ candidates, held }, null, 2));
    return;
  }
  console.log(`Screened ${results.length} outstanding dependencies. ${candidates.length} candidates, ${held.length} need review.`);
  console.log('Candidates only. No approval records changed.');
  for (const item of candidates) console.log(`  ${item.key} | ${item.selected} | ${item.notice}`);
  for (const [reason, group] of Object.entries(Object.groupBy(held, item => item.reason))) {
    console.log(`\n${reason} (${group.length})`);
    for (const item of group) console.log(`  ${item.key} | ${item.license || 'unknown'}${item.file ? ` | ${item.file}` : ''}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
