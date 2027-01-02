import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { matchTerms, provenanceClue, screen, selectLicense, verifyContents } from './license-candidates.mjs';
import { key } from './license-release.mjs';

const mit = readFileSync('LICENSE', 'utf8');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

test('requires a complete grant and rejects uncertain attribution or extra terms', () => {
  const check = (text, license = 'MIT') => matchTerms(license, [{ name: 'LICENSE', hash: 'test' }], new Map([['test', Buffer.from(text)]]));
  assert.equal(check(mit).selected, 'MIT');
  assert.equal(check(mit.trim().slice(0, -1)).selected, 'MIT');
  assert.ok(check(mit.replace('without restriction', 'for personal use only')).reason);
  assert.ok(check(mit + '\nNo commercial use.').reason);
  assert.equal(check(mit.slice(mit.indexOf('Permission'))).attribution, 'not stated in license text');
  assert.ok(check(`Unknown extra terms. ${mit.slice(mit.indexOf('Permission'))}`).reason);
  assert.ok(check(mit.replace('2026 Albin Warvelin', '2026')).reason);
  assert.ok(check(mit.replace('2026 Albin Warvelin', '2026 Example. Non-commercial use only.')).reason);
  assert.ok(check(mit, 'ISC').reason);
  assert.ok(check(mit, 'MIT AND GPL-3.0-only').reason);
  assert.equal(check(mit, 'MIT OR Apache-2.0').selected, 'MIT');
});

test('recognizes Apache terms and known appendix placeholders but rejects appended conditions', () => {
  const combined = readFileSync('licenses/unicode-segmentation-1.14.0.txt', 'utf8');
  const apache = combined.slice(combined.indexOf('Apache License'));
  const check = text => matchTerms('Apache-2.0', [{ name: 'LICENSE', hash: 'test' }], new Map([['test', Buffer.from(text)]]));
  assert.equal(check(apache).selected, 'Apache-2.0');
  assert.equal(check(apache.replace('"[]"', '"{}"').replace('[yyyy]', '{yyyy}').replace('[name of copyright owner]', '{name of copyright owner}')).selected, 'Apache-2.0');
  assert.ok(check(`${apache}\nNo commercial use.`).reason);
  const files = [{ name: 'LICENSE-MIT', hash: 'm' }, { name: 'LICENSE-APACHE', hash: 'a' }];
  const texts = new Map([['m', Buffer.from(mit)], ['a', Buffer.from(apache)]]);
  const andResult = matchTerms('MIT AND Apache-2.0', files, texts);
  assert.equal(andResult.selected, 'MIT AND Apache-2.0');
  assert.deepEqual(andResult.additionalNotices, [{ name: 'LICENSE-APACHE', hash: 'a' }]);
  assert.ok(matchTerms('MIT AND Apache-2.0', files.slice(0, 1), texts).reason);
});

test('chooses a known MIT alternative but never ignores AND, exceptions or unknown options', () => {
  assert.equal(selectLicense('Apache-2.0/MIT'), 'MIT');
  assert.equal(selectLicense('MIT OR Zlib OR Apache-2.0'), 'MIT');
  assert.equal(selectLicense('MIT AND GPL-3.0-only'), null);
  assert.equal(selectLicense('MIT WITH exception'), null);
  assert.equal(selectLicense('MIT OR custom'), null);
  assert.equal(selectLicense('(MIT OR Apache-2.0) AND Unicode-3.0'), null);
});

test('ignores only exact documentation boilerplate and still detects additional provenance', () => {
  const line = 'The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),';
  assert.equal(provenanceClue('CHANGELOG.md', Buffer.from(line), 'MIT'), false);
  assert.equal(provenanceClue('src/lib.rs', Buffer.from(line), 'MIT'), true);
  assert.equal(provenanceClue('CHANGELOG.md', Buffer.from(`${line}\nCode adapted from another project.`), 'MIT'), true);
  assert.equal(provenanceClue('src/lib.rs', Buffer.from('adapted\nfrom another project'), 'MIT'), true);
  assert.equal(provenanceClue('README.md', Buffer.from('This project is licensed under the [MIT license](LICENSE).'), 'MIT'), false);
  assert.equal(provenanceClue('README.md', Buffer.from('This project is licensed under the [MIT license](LICENSE). Except for non-commercial use.'), 'MIT'), true);
});

test('compares each archived file separately even when concatenated bytes match', t => {
  const root = mkdtempSync(join(tmpdir(), 'lens-tar-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'pkg'));
  writeFileSync(join(root, 'pkg', 'a'), 'ab');
  writeFileSync(join(root, 'pkg', 'b'), 'cd');
  const path = join(root, 'archive.tgz');
  execFileSync('tar', ['-czf', path, '-C', root, 'pkg']);
  const bytes = readFileSync(path);
  assert.doesNotThrow(() => verifyContents(bytes, 'pkg/', new Map([['a', Buffer.from('ab')], ['b', Buffer.from('cd')]])));
  assert.throws(() => verifyContents(bytes, 'pkg/', new Map([['a', Buffer.from('a')], ['b', Buffer.from('bcd')]])), /contents differ/);
});

test('screens a new version, preserves existing decisions and checks cached files', t => {
  const root = mkdtempSync(join(tmpdir(), 'lens-candidates-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'src', 'registry', 'future-2');
  const archive = join(root, 'cache', 'registry', 'future-2.crate');
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, 'cache', 'registry'), { recursive: true });
  const entry = { ecosystem: 'cargo', name: 'future', version: '2', license: 'MIT', source: 'registry', manifest: join(dir, 'Cargo.toml') };
  writeFileSync(entry.manifest, '[package]\nname = "future"\nversion = "2"\nlicense = "MIT"\n');
  writeFileSync(join(dir, 'LICENSE'), mit);
  const source = join(dir, 'lib.rs');
  writeFileSync(source, 'pub fn example() {}');
  execFileSync('tar', ['-czf', archive, 'future-2'], { cwd: join(root, 'src', 'registry') });
  const checksums = new Map([[key(entry), sha256(readFileSync(archive))]]);
  const records = { dependencies: [{ ...entry, key: 'cargo:future@1', outcome: 'approved' }] };
  const run = () => screen([entry], records, {}, checksums)[0];
  assert.equal(run().selected, 'MIT');
  assert.equal(run().noticeSha256, sha256(mit));
  assert.equal(records.dependencies.length, 1);
  writeFileSync(source, 'pub fn different() {}');
  assert.match(run().reason, /contents differ/);
  writeFileSync(source, '// Adapted from an external project');
  assert.equal(run().file, 'lib.rs');
  writeFileSync(join(dir, 'NOTICE'), 'Another notice');
  assert.match(run().reason, /additional/);
  records.dependencies.push({ ...entry, key: key(entry), outcome: 'unreviewed', notes: 'Needs provenance' });
  assert.equal(run().reason, 'Needs provenance');
});

test('missing packages and unsupported licenses do not stop the rest of the scan', () => {
  const entries = [
    { ecosystem: 'npm', name: 'absent', version: '1', path: 'node_modules/absent', license: 'MIT', source: 'registry' },
    { ecosystem: 'npm', name: 'other', version: '1', license: 'MPL-2.0', source: 'registry' },
    { ecosystem: 'npm', name: 'unknown', version: '1', license: null, source: 'registry' },
  ];
  const results = screen(entries, { dependencies: [] }, {}, new Map());
  assert.equal(results.length, entries.length);
  assert.ok(results.every(item => item.reason && !item.selected));
});
