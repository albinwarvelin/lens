import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { inventory } from './license-inventory.mjs';

test('inventories transitive runtime and build dependencies and flags missing metadata', () => {
  const metadata = {
    packages: [
      { id: 'app', name: 'lens-desktop', source: null },
      { id: 'a', name: 'a', version: '1', source: 'registry', license: 'MIT' },
      { id: 'b', name: 'b', version: '2', source: 'registry', license: null },
      { id: 'c', name: 'c', version: '3', source: 'registry', license: 'Apache-2.0' },
    ],
    resolve: { nodes: [
      { id: 'app', deps: [{ pkg: 'a', dep_kinds: [{ kind: null }] }, { pkg: 'c', dep_kinds: [{ kind: 'build' }] }] },
      { id: 'a', deps: [{ pkg: 'b', dep_kinds: [{ kind: null }] }] },
      { id: 'b', deps: [] }, { id: 'c', deps: [] },
    ] },
  };
  const entries = inventory(metadata, { packages: { '': {}, 'node_modules/dev': { version: '1', license: 'MIT', dev: true } } });
  assert.equal(entries.find(e => e.name === 'b').usage, 'runtime candidate');
  assert.equal(entries.find(e => e.name === 'b').license, null);
  assert.equal(entries.find(e => e.name === 'c').usage, 'build or other target');
  assert.equal(entries.find(e => e.name === 'dev').usage, 'development');
});
