import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from './summarize-interaction-recording.mjs';

test('summarizes independent event groups and detects invalid durations', () => {
  const sample = (durationMs, saving = false) => ({ scope: 'rich-note', kind: 'keydown:character', composing: false, saving, suggestionVisible: false, durationMs });
  const record = { definition: 'proxy', entries: [sample(5), sample(20), sample(10), sample(7, true)] };
  const result = summarize(record);
  assert.deepEqual(result.groups.map(({ count, p50, p95, max }) => ({ count, p50, p95, max })), [
    { count: 3, p50: 10, p95: 20, max: 20 }, { count: 1, p50: 7, p95: 7, max: 7 },
  ]);
  assert.throws(() => summarize({ ...record, entries: [sample(-1)] }), /Invalid interaction sample/);
});
