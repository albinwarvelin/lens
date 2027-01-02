import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { audit, verifyArchives } from './license-audit.mjs';
import { frontendInputs, linkedCrates } from './license-build.mjs';
import { checkRelease, key } from './license-release.mjs';

test('cached registry archives must match the locked checksum', t => {
  const root = mkdtempSync(join(tmpdir(), 'lens-archive-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const entry = { ecosystem: 'cargo', name: 'example', version: '1', manifest: join(root, 'src/index/example-1/Cargo.toml') };
  const lock = '[[package]]\nname = "example"\nversion = "1"\nchecksum = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"\n';
  const path = join(root, 'cache/index/example-1.crate');
  assert.deepEqual(verifyArchives([entry], lock).missing, [key(entry)]);
  mkdirSync(join(root, 'cache/index'), { recursive: true });
  writeFileSync(path, '');
  assert.equal(verifyArchives([entry], lock).verified.size, 1);
  writeFileSync(path, 'modified');
  assert.throws(() => verifyArchives([entry], lock), /checksum mismatch/);
});

test('linker evidence distinguishes versions and leaves unmatched archives visible', () => {
  const artifacts = new Map([
    ['libexample-0123456789abcdef', 'cargo:example@1'],
    ['libexample-1123456789abcdef', 'cargo:example@2'],
  ]);
  const map = 'libexample-0123456789abcdef:module.o\nlibstd-abcdef0123456789.rlib(std.o)';
  const result = linkedCrates(map, artifacts);
  assert.deepEqual([...result.linked], ['cargo:example@1']);
  assert.deepEqual([...result.unmatched], ['libstd-abcdef0123456789']);
  assert.throws(() => linkedCrates('no matches', artifacts), /No Cargo archives/);
});

test('frontend evidence includes generated code and nested npm packages, skips empty modules', () => {
  const entries = [{ ecosystem: 'npm', name: '@scope/pkg', version: '1', path: 'node_modules/@scope/pkg' }];
  const modules = {
    [join(process.cwd(), 'node_modules/@scope/pkg/index.js')]: { renderedLength: 10 },
    [join(process.cwd(), 'node_modules/unused/index.js')]: { renderedLength: 0 },
    '\0vite/runtime.js': { renderedLength: 5 },
  };
  const result = frontendInputs([{ type: 'chunk', modules }], entries);
  assert.deepEqual([...result.modules.values()], ['npm:@scope/pkg@1']);
  assert.deepEqual([...result.generated], ['vite/runtime.js']);
  assert.throws(() => frontendInputs([{ type: 'chunk', modules }], []), /outside locked inventory/);
});

test('one audit groups identical texts, isolates exceptions and continues past missing sources', t => {
  const root = mkdtempSync(join(tmpdir(), 'lens-audit-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const entries = ['first', 'second', 'binary', 'missing'].map(name => ({
    ecosystem: 'cargo', name, version: '1', license: 'MIT', source: 'registry',
    manifest: join(root, name, 'Cargo.toml'),
  }));
  for (const name of ['first', 'second', 'binary']) {
    mkdirSync(join(root, name, 'nested'), { recursive: true });
    writeFileSync(join(root, name, 'nested', 'LICENSE'), 'Same text');
  }
  writeFileSync(join(root, 'binary', 'loader.lib'), 'binary');
  const records = { dependencies: [], assets: [] };
  const result = checkRelease(entries, [], [], () => '', () => '');
  const graph = new Map(entries.map(entry => [key(entry), 'runtime candidate']));
  const { report, texts, missing } = audit(entries, [graph, graph], records, result);
  assert.equal(texts.size, 1);
  assert.equal(missing, 1);
  assert.match(report, /2 package\(s\) — MIT[\s\S]*first@1[\s\S]*second@1/);
  assert.match(report, /binary@1[\s\S]*loader.lib/);
  assert.match(report, /missing@1[\s\S]*Local source missing/);
  assert.match(report, /0 approved \| 4 outstanding/);
  assert.deepEqual(records.dependencies, []);
});
