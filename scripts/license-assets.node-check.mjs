import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { scanProjectMaterial } from './license-assets.mjs';

test('independently inventories project assets and attribution leads without duplicate paths', t => {
  const root = mkdtempSync(join(tmpdir(), 'lens-project-assets-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'src', 'icons'), { recursive: true });
  writeFileSync(join(root, 'src', 'icons', 'symbol.svg'), '<svg/>');
  writeFileSync(join(root, 'src', 'app.ts'), '// Adapted from an upstream implementation\n');
  const report = scanProjectMaterial(root, ['src', 'src/icons']);
  assert.equal(report.assets.length, 1);
  assert.equal(report.assets[0].path, 'src/icons/symbol.svg');
  assert.equal(report.assets[0].outcome, 'unreviewed');
  assert.match(report.assets[0].sha256, /^[0-9a-f]{64}$/);
  assert.equal(report.sourceClues[0].path, 'src/app.ts');
  assert.equal(report.sourceClues[0].line, 1);
});
