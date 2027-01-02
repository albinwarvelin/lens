import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { test } from 'node:test';
import { acquireNpmSources, materializeArchive, verifyNpmArchive } from './license-npm-sources.mjs';

function archive(name, type = '0') {
  const content = Buffer.from('contents');
  const header = Buffer.alloc(512);
  header.write(name, 0, 'utf8');
  header.write('0000644\0', 100, 'ascii');
  header.write('0000000\0', 108, 'ascii');
  header.write('0000000\0', 116, 'ascii');
  header.write(`${content.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
  header.write('00000000000\0', 136, 'ascii');
  header.fill(32, 148, 156);
  header.write(type, 156, 'ascii');
  header.write('ustar\0', 257, 'ascii');
  header.write('00', 263, 'ascii');
  const sum = header.reduce((a, b) => a + b, 0);
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return gzipSync(Buffer.concat([header, content, Buffer.alloc(512 - content.length), Buffer.alloc(1024)]));
}

test('only materializes verified, ordinary files with safe paths', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lens-npm-source-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bytes = archive('package/LICENSE');
  const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  verifyNpmArchive(bytes, integrity);
  assert.throws(() => verifyNpmArchive(Buffer.from('different'), integrity), /integrity/);
  materializeArchive(bytes, dir);
  assert.equal(readFileSync(join(dir, 'LICENSE'), 'utf8'), 'contents');
  assert.throws(() => materializeArchive(archive('package/../escape'), dir), /Unsafe|listing|tar/i);
  assert.throws(() => materializeArchive(archive('package/CON.txt'), dir), /Unsafe/);
  assert.throws(() => materializeArchive(archive('package/link', '2'), dir), /entry type/);
});

test('continues past transient registry failures and reports repeated connection failures', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'lens-npm-failures-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bytes = archive('package/LICENSE');
  const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  const entries = Array.from({ length: 4 }, (_, i) => ({ ecosystem: 'npm', name: `missing-${i}`, version: '1', path: `node_modules/missing-${i}` }));
  const lock = { packages: Object.fromEntries(entries.map(entry => [entry.path, { integrity, resolved: 'https://registry.npmjs.org/example' }])) };
  let attempts = 0;
  const failures = await acquireNpmSources(entries, lock, dir, { fetchArchive: async () => {
    attempts++;
    throw new Error('connection failed', { cause: new Error('network') });
  } });
  assert.equal(attempts, 3);
  assert.match(failures.get(entries[3].path), /after three connection failures/);
});

test('acquires an integrity-verified missing archive without executing package scripts', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'lens-npm-fetch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bytes = archive('package/LICENSE');
  const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  const entry = { ecosystem: 'npm', name: 'not-installed-fixture', version: '1', path: 'node_modules/not-installed-fixture' };
  const lock = { packages: { [entry.path]: { integrity, resolved: 'https://registry.npmjs.org/example' } } };
  const failures = await acquireNpmSources([entry], lock, dir, { fetchArchive: async () => bytes });
  assert.equal(failures.size, 0);
  assert.equal(readFileSync(join(entry.auditRoot, 'LICENSE'), 'utf8'), 'contents');
  assert.deepEqual(entry.auditArchive, bytes);
});
