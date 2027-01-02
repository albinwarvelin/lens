import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { checkRelease, parseTarget } from './license-release.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const entry = { ecosystem: 'npm', name: 'example', version: '1.0.0', license: 'MIT', source: 'https://example.test/example.tgz' };
const review = { key: 'npm:example@1.0.0', license: 'MIT', source: entry.source, outcome: 'approved', notes: 'Reviewed test material', notice: 'notice.txt', noticeSha256: 'expected' };
const asset = { name: 'Example icon', source: 'https://example.test/icon', revision: 'abc', upstreamPath: 'icon.svg', usage: 'shipped', buildFeatures: 'default', license: 'MIT', copyright: 'Example', changes: 'none', outcome: 'approved', notice: 'notice.txt', noticeSha256: 'expected', files: [{ path: 'icon.svg', sha256: 'expected' }] };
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
  assert.ok(checkRelease([{ ...entry, license: 'UNKNOWN' }], [{ ...review, license: 'UNKNOWN' }], [asset], read, hash).problems.length);
  assert.ok(checkRelease([{ ...entry, source: 'unknown' }], [{ ...review, source: 'unknown' }], [asset], read, hash).problems.length);
  assert.ok(checkRelease([entry], [{ ...review, notes: '  ' }], [asset], read, hash).problems.length);
  assert.ok(checkRelease([entry], [], [asset], read, hash).problems.length);
  assert.ok(checkRelease([{ ...entry, version: '2.0.0' }], [review], [asset], read, hash).problems.length);
  assert.ok(checkRelease([entry], [review], [asset], read, () => 'modified').problems.length);
  assert.ok(checkRelease([entry], [review], [{ ...asset, outcome: 'unreviewed' }], read, hash).problems.length);
  assert.ok(checkRelease([entry], [review], [{ ...asset, license: 'unknown' }], read, hash).problems.length);
  assert.ok(checkRelease([entry], [review], [{ ...asset, usage: '' }], read, hash).problems.length);
  assert.ok(checkRelease([entry], [review], [asset], () => '', hash).problems.length);
});

test('MPL approval cannot bypass missing source distribution', () => {
  const mpl = { ...entry, license: 'MPL-2.0' };
  const approved = { ...review, license: 'MPL-2.0' };
  assert.match(checkRelease([mpl], [approved], [], read, hash).problems.join('\n'), /MPL source distribution/);
  assert.match(checkRelease([], [], [{ ...asset, license: 'MPL-2.0' }], read, hash).problems.join('\n'), /MPL source distribution/);
});

test('command exports a reviewed asset and clears stale output on failure', () => {
  const root = mkdtempSync(join(tmpdir(), 'lens-license-'));
  const script = resolve('scripts/license-release.mjs');
  const write = (path, data) => writeFileSync(join(root, path), data);
  const digest = path => createHash('sha256').update(readFileSync(join(root, path))).digest('hex');
  const invoke = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });
  try {
    mkdirSync(join(root, 'src'));
    mkdirSync(join(root, 'licenses'));
    write('Cargo.toml', '[package]\nname = "lens-desktop"\nversion = "0.1.0"\nedition = "2021"\n');
    write('src/main.rs', 'fn main() {}\n');
    execFileSync('cargo', ['generate-lockfile', '--offline'], { cwd: root });
    write('package-lock.json', JSON.stringify({ packages: { 'node_modules/example': { version: '1.0.0', resolved: entry.source, license: 'MIT' } } }));
    write('icon.svg', 'original');
    write('notice.txt', 'Example copyright and license');
    const records = { dependencies: [{ ...review, noticeSha256: digest('notice.txt') }], assets: [{ ...asset, noticeSha256: digest('notice.txt'), files: [{ path: 'icon.svg', sha256: digest('icon.svg') }] }], lockfiles: { 'Cargo.lock': digest('Cargo.lock'), 'package-lock.json': digest('package-lock.json') } };
    const save = () => write('licenses/reviews.json', JSON.stringify(records));
    save();
    const args = ['--target', 'x86_64-pc-windows-msvc'];
    assert.equal(invoke('--export-notices', ...args).status, 0);
    assert.match(readFileSync(join(root, 'target/license-notices/INCOMPLETE-REVIEW.txt'), 'utf8'), /INCOMPLETE[\s\S]*npm:example[\s\S]*Example icon[\s\S]*Example copyright/);
    mkdirSync(join(root, 'src-tauri/icons'), { recursive: true });
    write('src-tauri/icons/extra.png', 'unregistered');
    write('src/font.woff2', 'unregistered');
    write('src/engine.sty', 'unregistered');
    write('src/loader.dll', 'unregistered');
    mkdirSync(join(root, 'vendor'));
    write('vendor/copied.rs', 'unregistered');
    const omitted = invoke(...args);
    assert.notEqual(omitted.status, 0);
    assert.match(omitted.stderr, /Unregistered asset: src-tauri\/icons\/extra.png/);
    for (const path of ['src/font.woff2', 'src/engine.sty', 'src/loader.dll', 'vendor/copied.rs']) {
      assert.ok(omitted.stderr.includes(`Unregistered asset: ${path}`));
      rmSync(join(root, path));
    }
    rmSync(join(root, 'src-tauri/icons/extra.png'));
    write('package-lock.json', JSON.stringify({ packages: { 'node_modules/example': { version: '1.0.0', resolved: entry.source } } }));
    records.lockfiles['package-lock.json'] = digest('package-lock.json');
    save();
    let blocked = invoke(...args);
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.stderr, /unknown license/);
    assert.equal(invoke('--export-notices', ...args).status, 0);
    assert.match(readFileSync(join(root, 'target/license-notices/INCOMPLETE-REVIEW.txt'), 'utf8'), /unknown license/);
    write('package-lock.json', JSON.stringify({ packages: { 'node_modules/example': { version: '1.0.0', resolved: entry.source, license: 'MIT' } } }));
    records.lockfiles['package-lock.json'] = digest('package-lock.json');
    records.dependencies = [];
    save();
    blocked = invoke(...args);
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.stderr, /Unreviewed or changed dependency: npm:example/);
    assert.equal(invoke('--export-notices', ...args).status, 0);
    assert.match(readFileSync(join(root, 'target/license-notices/INCOMPLETE-REVIEW.txt'), 'utf8'), /Unreviewed or changed dependency: npm:example/);
    records.dependencies.push({ ...review, noticeSha256: digest('notice.txt') });
    save();
    write('target/license-notices/THIRD-PARTY-NOTICES.txt', 'stale');
    write('icon.svg', 'modified');
    blocked = invoke(...args);
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.stderr, /missing or modified file: icon.svg/);
    assert.throws(() => readFileSync(join(root, 'target/license-notices/THIRD-PARTY-NOTICES.txt')));
    assert.equal(invoke('--export-notices', ...args).status, 0);
    assert.match(readFileSync(join(root, 'target/license-notices/INCOMPLETE-REVIEW.txt'), 'utf8'), /missing or modified file/);
    assert.notEqual(invoke('--export-notices', '--target', 'invalid').status, 0);
    assert.throws(() => readFileSync(join(root, 'target/license-notices/INCOMPLETE-REVIEW.txt')));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('release target must be explicit and unambiguous', () => {
  assert.equal(parseTarget(['--target', 'x86_64-pc-windows-msvc']), 'x86_64-pc-windows-msvc');
  assert.throws(() => parseTarget([]), /Specify exactly one release target/);
  assert.throws(() => parseTarget(['--target', 'all']), /Specify exactly one release target/);
  assert.throws(() => parseTarget(['--target', 'x86_64-pc-windows-msvc', '--target', 'aarch64-apple-darwin']), /Specify exactly one release target/);
});

