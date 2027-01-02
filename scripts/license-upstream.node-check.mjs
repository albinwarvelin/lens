import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { inspectUpstream, upstreamCandidates } from './license-upstream.mjs';

test('upstream discovery uses only clean pinned GitHub revisions and safe paths', () => {
  const entry = { source: 'https://github.com/example/project' };
  const vcs = { git: { sha1: 'a'.repeat(40) }, path_in_vcs: 'crates/pkg' };
  assert.equal(upstreamCandidates(entry, vcs).length, 18);
  assert.equal(upstreamCandidates(entry, { ...vcs, path_in_vcs: '../other' }).length, 0);
  assert.equal(upstreamCandidates(entry, { ...vcs, git: { ...vcs.git, dirty: true } }).length, 0);
  assert.equal(upstreamCandidates({ source: 'https://example.com/a/b' }, vcs).length, 0);
});

test('retains upstream license evidence without approving the package', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'lens-upstream-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, '.cargo_vcs_info.json'), JSON.stringify({ git: { sha1: 'b'.repeat(40) }, path_in_vcs: '' }));
  const entry = { ecosystem: 'cargo', name: 'pkg', version: '1', source: 'https://github.com/a/b', manifest: join(dir, 'Cargo.toml') };
  const held = [{ key: 'cargo:pkg@1', evidence: { issues: ['No license or notice file found'] } }];
  const fetcher = async url => url.endsWith('/LICENSE')
    ? { ok: true, status: 200, body: Readable.from([Buffer.from('terms')]) }
    : { ok: false, status: 404 };
  const texts = await inspectUpstream([entry], held, { fetcher });
  assert.equal(texts.size, 1);
  assert.equal(held[0].upstream.files.length, 1);
  assert.equal(held[0].selected, undefined);
});
