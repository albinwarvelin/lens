import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const budgets = { typing: 16.7, 'typing-large': 33, equation: 30, quiz: 30, 'quick-ask': 100, tab: 100, search: 100, 'lecture-open': 250, 'tex-warm': 300, 'startup-warm': 1500 };
const categories = ['startup', 'inputToPaint', 'network'];
const finite = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const requiredText = (v, name) => { if (typeof v !== 'string' || !v.trim()) throw new Error(`${name} must be a nonempty string`); };

export function summarize(samples) {
  if (!Array.isArray(samples) || !samples.length || !samples.every(finite)) throw new Error('Samples must be a nonempty array of nonnegative finite milliseconds');
  const sorted = [...samples].sort((a, b) => a - b);
  const p = (n) => sorted[Math.ceil(n * sorted.length / 100) - 1];
  return { count: sorted.length, p50: p(50), p95: p(95), p99: p(99), max: sorted.at(-1) };
}

export function report(run, baseline = null) {
  if (!run || run.schema !== 1 || run.build !== 'release' || typeof run.advisory !== 'boolean') throw new Error('Expected schema 1, release build and advisory boolean');
  for (const field of ['commit', 'os', 'cpu', 'powerMode', 'webview', 'display', 'fixture', 'workload', 'warmup', 'runKind']) requiredText(run[field], field);
  if (!['cold', 'warm'].includes(run.runKind)) throw new Error('runKind must be cold or warm');
  if (!Number.isInteger(run.seed) || run.seed < 0 || run.seed > 0xffffffff) throw new Error('Invalid seed');
  if (!run.measurements || typeof run.measurements !== 'object') throw new Error('Missing measurements');
  const result = { schema: 1, environment: Object.fromEntries(['commit', 'os', 'cpu', 'powerMode', 'webview', 'display', 'fixture', 'seed', 'workload', 'warmup', 'runKind', 'build', 'advisory'].map((k) => [k, run[k]])), measurements: {}, resources: {} };
  if (run.candidate != null) result.environment.candidate = run.candidate;
  for (const category of categories) {
    const item = run.measurements[category];
    if (item === null) { result.measurements[category] = null; continue; }
    if (!item || typeof item !== 'object') throw new Error(`${category} must be a measurement or null`);
    requiredText(item.definition, `${category} definition`);
    if (!['actual', 'proxy'].includes(item.kind)) throw new Error(`${category} kind must be actual or proxy`);
    if (item.metric != null && !Object.hasOwn(budgets, item.metric)) throw new Error(`Unknown metric: ${item.metric}`);
    const stats = summarize(item.samplesMs);
    result.measurements[category] = { definition: item.definition, kind: item.kind, metric: item.metric ?? null, ...stats, targetMs: item.metric == null ? null : budgets[item.metric], exceedsTarget: item.metric == null ? null : stats.p95 > budgets[item.metric] };
  }
  for (const key of ['longFrames', 'memory', 'idleCpu']) {
    const value = run.resources?.[key];
    if (value === null) { result.resources[key] = null; continue; }
    if (!value || !finite(value.value)) throw new Error(`${key} must have a nonnegative value or be null`);
    requiredText(value.definition, `${key} definition`);
    result.resources[key] = value;
  }
  if (baseline) {
    const previous = report(baseline);
    const keys = ['os', 'cpu', 'powerMode', 'webview', 'display', 'fixture', 'seed', 'workload', 'warmup', 'runKind', 'build'];
    const differences = keys.filter((k) => run[k] !== baseline[k]);
    if (differences.length) throw new Error(`Incomparable baseline: ${differences.join(', ')}`);
    result.baselineCommit = baseline.commit;
    if (baseline.candidate != null) result.baselineCandidate = baseline.candidate;
    for (const category of categories) {
      const current = result.measurements[category], old = previous.measurements[category];
      if (!current || !old) continue;
      if (current.definition !== old.definition || current.kind !== old.kind || current.metric !== old.metric) throw new Error(`Incomparable ${category} definitions`);
      current.deltaMs = Object.fromEntries(['p50', 'p95', 'p99', 'max'].map((k) => [k, current[k] - old[k]]));
    }
    for (const key of ['longFrames', 'memory', 'idleCpu']) {
      const current = result.resources[key], old = previous.resources[key];
      if (!current || !old) continue;
      if (current.definition !== old.definition) throw new Error(`Incomparable ${key} definitions`);
      result.resources[key] = { ...current, delta: current.value - old.value };
    }
  }
  const evaluated = Object.values(result.measurements).filter((item) => item?.exceedsTarget != null);
  result.exceedsTarget = evaluated.length ? evaluated.some((item) => item.exceedsTarget) : null;
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , path, base] = process.argv;
  if (!path || process.argv.length > 4) { console.error('Usage: node scripts/study-report.mjs <run.json> [baseline.json]'); process.exitCode = 1; }
  else try {
    const read = async (p) => JSON.parse(await readFile(p, 'utf8'));
    const result = report(await read(path), base ? await read(base) : null);
    console.log(JSON.stringify(result, null, 2));
    if (result.exceedsTarget && !result.environment.advisory) process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
