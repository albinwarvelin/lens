import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { draftNotices, investigate, prepareApprovals, textReport } from './license-approve.mjs';

test('records matching candidates with intact notice evidence and rejects ambiguous identities', () => {
  const text = Buffer.from('license text');
  const digest = createHash('sha256').update(text).digest('hex');
  const entry = { ecosystem: 'npm', name: 'example', version: '1', path: 'node_modules/example', source: 'registry', license: 'MIT' };
  const candidate = { key: 'npm:example@1', source: 'registry', license: 'MIT', selected: 'MIT', notice: 'LICENSE', noticeSha256: digest, archiveSha256: 'abc' };
  const result = prepareApprovals([entry], [candidate, { key: 'npm:held@1', reason: 'unknown' }], () => text);
  assert.equal(result.approvals.length, 1);
  assert.equal(result.approvals[0].outcome, 'approved');
  assert.deepEqual(result.notices.get(`notices/${digest}.txt`), text);
  assert.match(draftNotices(result.approvals, result.notices), /INCOMPLETE REVIEW OUTPUT/);
  assert.match(draftNotices(result.approvals, result.notices), /npm:example@1/);
  assert.throws(() => draftNotices(result.approvals, new Map()), /Missing generated notice/);
  assert.throws(() => prepareApprovals([entry], [candidate], () => Buffer.from('changed')), /Notice changed/);
  assert.throws(() => prepareApprovals([entry, entry], [candidate], () => text), /Ambiguous/);
  const entries = [entry, { ...entry, path: 'node_modules/other/node_modules/example' }];
  const duplicates = prepareApprovals(entries, entries.map((item, index) => ({ ...candidate, inventoryIndex: index, packagePath: item.path })), () => text);
  assert.deepEqual(duplicates.approvals.map(item => item.packagePath), entries.map(item => item.path));
  const both = prepareApprovals([entry], [{ ...candidate, selected: 'MIT AND Apache-2.0', additionalNotices: [{ name: 'APACHE', hash: digest }] }], () => text);
  assert.equal(both.notices.get(both.approvals[0].notice).toString().split('license text').length, 3);
});

test('investigates held packages for multiple provenance clues and notices', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lens-license-investigation-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'Cargo.toml'), '[package]\n');
  writeFileSync(join(dir, 'LICENSE'), 'License text');
  writeFileSync(join(dir, 'lib.rs'), '// Adapted from an upstream project\n// Copyright Example\n');
  const evidence = investigate({ ecosystem: 'cargo', manifest: join(dir, 'Cargo.toml') });
  assert.equal(evidence.notices[0].name, 'LICENSE');
  assert.deepEqual(evidence.provenance.map(item => item.line), [1, 2]);
});

test('reports held evidence without marking it approved', () => {
  const held = [{ key: 'npm:example@1', reason: 'Missing source', license: 'MIT', usage: 'development',
    evidence: { provenance: [{ file: 'lib.js', line: 2, excerpt: 'Adapted from upstream' }] } }];
  const text = textReport({ inventoryCount: 1, approved: [], held });
  assert.match(text, /1 unresolved/);
  assert.match(text, /lib\.js:2: Adapted from upstream/);
});
