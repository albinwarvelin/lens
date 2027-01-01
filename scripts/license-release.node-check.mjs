import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { checkRelease, parseTarget } from './license-release.mjs';

const entry = { ecosystem: 'npm', name: 'example', version: '1.0.0', license: 'MIT', source: 'https://example.test/example.tgz' };
const review = { key: 'npm:example@1.0.0', license: 'MIT', source: entry.source, outcome: 'approved', notes: 'Reviewed test material', notice: 'notice.txt', noticeSha256: 'expected' };
const asset = { name: 'Example icon', source: 'https://example.test/icon', revision: 'abc', upstreamPath: 'icon.svg', license: 'MIT', copyright: 'Example', changes: 'none', outcome: 'approved', notice: 'notice.txt', noticeSha256: 'expected', files: [{ path: 'icon.svg', sha256: 'expected' }] };
const read = () => 'Example copyright and license text';
const hash = () => 'expected';

test('approved dependency and asset produce notices', () => {
  const result = checkRelease([entry], [review], [asset], read, hash);
  assert.deepEqual(result.problems, []);
  assert.match(result.notices, /Example icon/);
  assert.match(result.notices, /Example copyright/);
});

test('unknown, unreviewed, changed and modified material blocks release', () => {
  assert.ok(checkRelease([{ ...entry, license: null }], [review], [asset], read, hash).problems.length);
  assert.ok(checkRelease([entry], [], [asset], read, hash).problems.length);
  assert.ok(checkRelease([{ ...entry, version: '2.0.0' }], [review], [asset], read, hash).problems.length);
  assert.ok(checkRelease([entry], [review], [asset], read, () => 'modified').problems.length);
  assert.ok(checkRelease([entry], [review], [{ ...asset, outcome: 'unreviewed' }], read, hash).problems.length);
  assert.ok(checkRelease([entry], [review], [{ ...asset, license: 'unknown' }], read, hash).problems.length);
  assert.ok(checkRelease([entry], [review], [asset], () => '', hash).problems.length);
});

test('MPL approval cannot bypass missing source distribution', () => {
  const mpl = { ...entry, license: 'MPL-2.0' };
  const approved = { ...review, license: 'MPL-2.0' };
  assert.match(checkRelease([mpl], [approved], [], read, hash).problems.join('\n'), /MPL source distribution/);
});

test('release target must be explicit and unambiguous', () => {
  assert.equal(parseTarget(['--target', 'x86_64-pc-windows-msvc']), 'x86_64-pc-windows-msvc');
  assert.throws(() => parseTarget([]), /Specify exactly one release target/);
  assert.throws(() => parseTarget(['--target', 'all']), /Specify exactly one release target/);
  assert.throws(() => parseTarget(['--target', 'x86_64-pc-windows-msvc', '--target', 'aarch64-apple-darwin']), /Specify exactly one release target/);
});

