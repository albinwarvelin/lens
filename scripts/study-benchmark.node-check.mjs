import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { generate } from './study-fixtures.mjs';
import { report } from './study-report.mjs';
import { makeNote, runWorkload } from '../benchmarks/interaction/workload.js';

async function digest(dir, prefix = '') {
  const hash = createHash('sha256');
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const relative = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) hash.update(await digest(join(dir, entry.name), relative));
    else { hash.update(relative); hash.update(await readFile(join(dir, entry.name))); }
  }
  return hash.digest('hex');
}

test('fixture tree is reproducible and has the requested sizes', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'lens-fixtures-'));
  try {
    const a = join(temp, 'a'), b = join(temp, 'b');
    await generate(a, 42); await generate(b, 42);
    assert.equal(await digest(a), await digest(b));
    await assert.rejects(generate(a, 42), { code: 'EEXIST' });
    assert.equal((await readdir(join(a, 'tree'))).length, 50);
    assert.equal((await readdir(join(a, 'tree', 'folder-00'))).length, 100);
    for (const [file, count] of [['embeds.json', 50], ['questions.json', 500], ['messages.json', 2000]]) assert.equal(JSON.parse(await readFile(join(a, file))).length, count);
    assert.equal((await readFile(join(a, 'notes/large.txt'), 'utf8')).split('\n')[0].split(' ').length, 50000);
    assert.equal((await readFile(join(a, 'notes/ordinary.txt'), 'utf8')).trimEnd(), makeNote(42, 5000));
    assert.equal((await readFile(join(a, 'pages.pdf'), 'ascii')).match(/\/Type \/Page\b/g).length, 300);
    for (const [name, sections] of [['short', 2], ['long', 100]]) assert.equal((await readFile(join(a, `tex/${name}/main.tex`), 'utf8')).match(/\\section\{/g).length, sections);
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('workload keeps warmup out of samples and counts long frame intervals', async () => {
  const originalFrame = globalThis.requestAnimationFrame;
  const originalInput = globalThis.InputEvent;
  let t = performance.now() + 10;
  globalThis.requestAnimationFrame = (callback) => { t += 20; queueMicrotask(() => callback(t)); };
  globalThis.InputEvent = class { constructor(type) { this.type = type; } };
  const note = { setSelectionRange() {}, setRangeText() {}, dispatchEvent() {} };
  try {
    const data = await runWorkload(note, { warmup: 2, samples: 3 });
    assert.equal(data.samplesMs.length, 3);
    assert.equal(data.longFrames, 3);
    assert.equal(data.frameIntervalsMs.length, 3);
    await assert.rejects(runWorkload(note, { warmup: 0, samples: 0 }));
  } finally { globalThis.requestAnimationFrame = originalFrame; globalThis.InputEvent = originalInput; }
});

function run(samples) {
  return { schema: 1, build: 'release', advisory: false, commit: 'abc', os: 'os', cpu: 'cpu', powerMode: 'balanced', webview: 'version', display: '60 Hz', fixture: 'v1', seed: 42, workload: 'typing', warmup: '10', runKind: 'warm', measurements: { startup: null, inputToPaint: { definition: 'input to paint', kind: 'actual', metric: 'typing', samplesMs: samples }, network: null }, resources: { longFrames: null, memory: null, idleCpu: null } };
}

test('slow tail breaches target and comparable baseline deltas are reported', () => {
  const baseline = run(Array(100).fill(10));
  const current = run([...Array(90).fill(10), ...Array(10).fill(50)]);
  const result = report(current, baseline);
  assert.equal(result.measurements.inputToPaint.p95, 50);
  assert.equal(result.measurements.inputToPaint.p99, 50);
  assert.equal(result.measurements.inputToPaint.deltaMs.p95, 40);
  assert.equal(result.exceedsTarget, true);
  assert.equal(result.measurements.network, null);
  const proxy = run([10]);
  proxy.measurements.inputToPaint.metric = null;
  assert.equal(report(proxy).exceedsTarget, null);
  assert.throws(() => report(current, { ...baseline, seed: 43 }), /Incomparable baseline/);
  assert.throws(() => report(run([NaN])), /Samples/);
  assert.throws(() => report({ ...current, resources: {} }), /longFrames/);
});

test('slow samples fail the command except for advisory runs', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'lens-report-'));
  try {
    const path = join(temp, 'run.json');
    const input = run(Array(100).fill(50));
    await writeFile(path, JSON.stringify(input));
    assert.equal(spawnSync(process.execPath, ['scripts/study-report.mjs', path]).status, 1);
    input.advisory = true;
    await writeFile(path, JSON.stringify(input));
    assert.equal(spawnSync(process.execPath, ['scripts/study-report.mjs', path]).status, 0);
  } finally { await rm(temp, { recursive: true, force: true }); }
});
