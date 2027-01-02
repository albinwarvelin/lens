import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function summarize(record) {
  if (!record || !Array.isArray(record.entries) || typeof record.definition !== 'string') throw new Error('Invalid interaction recording');
  const groups = new Map();
  for (const entry of record.entries) {
    if (typeof entry.kind !== 'string' || typeof entry.scope !== 'string' || !Number.isFinite(entry.durationMs) || entry.durationMs < 0 ||
        typeof entry.composing !== 'boolean' || typeof entry.saving !== 'boolean' || typeof entry.suggestionVisible !== 'boolean') throw new Error('Invalid interaction sample');
    const key = JSON.stringify([entry.scope, entry.kind, entry.composing, entry.saving, entry.suggestionVisible]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry.durationMs);
  }
  const percent = (sorted, p) => sorted[Math.ceil(sorted.length * p) - 1];
  return {
    candidate: record.candidate, workload: record.workload, definition: record.definition,
    compositionStarts: record.compositionStarts, compositionEnds: record.compositionEnds, compositionActiveAtStop: record.compositionActiveAtStop,
    dropped: record.dropped, snapshot: record.snapshot,
    groups: [...groups].map(([key, values]) => {
      const [scope, kind, composing, saving, suggestionVisible] = JSON.parse(key);
      values.sort((a, b) => a - b);
      return { scope, kind, composing, saving, suggestionVisible, count: values.length, p50: percent(values, 0.5), p95: percent(values, 0.95), p99: percent(values, 0.99), max: values.at(-1) };
    }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , path] = process.argv;
  if (!path || process.argv.length !== 3) { console.error('Usage: node scripts/summarize-interaction-recording.mjs <recording.json>'); process.exitCode = 1; }
  else try { console.log(JSON.stringify(summarize(JSON.parse(await readFile(path, 'utf8'))), null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
