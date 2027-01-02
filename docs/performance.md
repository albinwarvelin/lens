# Comparing interactive latency

Use a release build on the same machine and power mode. Record the commit, OS, WebView version, display refresh rate, fixture seed, workload size, warm-up and sample count. Report cold and warm runs separately. Save raw results locally under `benchmark-results/`. Use synthetic content for public comparisons.

## Definitions

| Metric | Interval | Initial p95 target |
| --- | --- | ---: |
| `typing` | Input to visible text in an ordinary note | 16.7 ms |
| `typing-large` | Same action in a 50,000-word note with 500 equations | 33 ms |
| `equation` | Source edit to updated supported expression | 30 ms |
| `quiz` | Answer input to local feedback | 30 ms |
| `quick-ask` | Shortcut to focused popout, excluding inference | 100 ms |
| `tab` | Select a cached tab to restored content | 100 ms |
| `search` | Query change to visible results in an indexed project | 100 ms |
| `lecture-open` | Open to editable note with 5,000 words and 100 equations | 250 ms |
| `tex-warm` | Warm eligible edit to first matching preview, experimental | 300 ms |
| `startup-warm` | Process start to usable window after warm-up | 1,500 ms |

Measure the actual display where feasible. Label scheduling or paint proxies explicitly. Keep network time, authoritative TeX verification and first visual feedback separate. Check accuracy, memory, idle CPU and dropped frames alongside latency.

## Summarize an existing run

The starter command consumes one nonnegative finite duration in milliseconds per line, without headers. It does not instrument the application. For example, from PowerShell in the repository root, exercise the checker with synthetic values.

```powershell
New-Item -ItemType Directory -Force benchmark-results | Out-Null
1..100 | ForEach-Object { if ($_ -le 96) { 12 } else { 45 } } | Set-Content -Encoding ascii benchmark-results/demo.txt
cargo xtask latency typing benchmark-results/demo.txt
```

This example has p95 of 12 ms and p99 of 45 ms. Change 96 to 90 to trigger failure. The tool uses nearest-rank percentiles. It exits unsuccessfully for invalid input or p95 above the named target. Small samples are useful for smoke checks only. Inspect the tail even when p95 passes.

Compare repeated runs against the same workload on the same machine. Investigate regressions even below a target. Shared runner measurements are advisory. A synthetic pass establishes only that the checker works.

## Synthetic study workloads

Create `benchmark-results` first, then run `node scripts/study-fixtures.mjs benchmark-results/fixtures-42 42`. The command creates a **new** directory and refuses to overwrite an existing one. The unsigned 32-bit seed controls the fixed synthetic vocabulary. The manifest describes sizes: a 5,000-word ordinary note, a 50,000-word note with 500 equations, 1,000 additional math expressions, 50 embed specifications, a 5,000-file tree, a 300-page PDF, 500 questions, 2,000 messages, and short and long TeX documents. These are neutral benchmark inputs, not an established Lens project format or real student data. Generate into two new directories with the same seed to compare bytes. Remove only the disposable directories when done.

## Structured reports

`node scripts/study-report.mjs benchmark-results/run.json [benchmark-results/baseline.json]` summarizes independently collected measurements. Save its JSON output and the raw input locally. It does **not** instrument Lens. Use null for unavailable observations; do not enter zero for a missing measurement. For example, the following is a synthetic schema example, not a measured result:

```json
{
  "schema": 1, "build": "release", "advisory": true,
  "commit": "example", "os": "example OS", "cpu": "example CPU",
  "powerMode": "balanced", "webview": "example version", "display": "60 Hz",
  "fixture": "lens-synthetic-fixtures-v1", "seed": 42,
  "workload": "ordinary note, 5000 words", "warmup": "10 interactions", "runKind": "warm",
  "measurements": {
    "startup": null,
    "inputToPaint": { "definition": "example scheduling proxy, not display paint", "kind": "proxy", "metric": "typing", "samplesMs": [12, 14, 20] },
    "network": null
  },
  "resources": {
    "longFrames": { "value": 0, "definition": "count of frames over 16.7 ms during measured interactions" },
    "memory": { "value": 250, "definition": "MiB total process and WebView children at idle" },
    "idleCpu": { "value": 1.2, "definition": "percent of one logical CPU over 60 seconds at idle" }
  }
}
```

The three timing categories are separate and each has its own definition, actual/proxy label and raw milliseconds. `metric` selects the documented p95 budget, or can be null when no budget applies. Reports use nearest-rank p50/p95/p99 and maximum, and flag budget breaches. A breach exits nonzero unless `advisory` is true; shared CI runs must be advisory. Baselines must match the environment, workload, seed, warm-up, cold/warm status and measurement definitions; commit may differ. Deltas are absolute milliseconds, not a statistical significance claim. Record frame threshold and observation period, memory scope and units, and idle CPU scope and interval in resource definitions. Resource observations are supplied by the operator, not inferred.

The current application has no note editor, search, quiz, TeX preview or study data loader. Those interactions, their actual input-to-paint timing, long frames, memory and idle CPU have not yet been measured by this harness. The separate Windows desktop smoke procedure records a startup accessibility proxy; its verified-response interval includes test interaction and a settling delay. Do not treat either as input-to-paint or network time. Capture those separately when the features and suitable instrumentation exist.
