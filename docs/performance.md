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

## Isolated interaction prototype

This temporary build uses the same Tauri/WebView stack but a separate synthetic textarea, not the Lens editor. On an unlocked Windows desktop, build in a separate Cargo target directory so the normal release executable is not overwritten:

```powershell
$benchmarkTarget = Join-Path (Get-Location) 'target/interaction-cargo'
$previousCargoTarget = [Environment]::GetEnvironmentVariable('CARGO_TARGET_DIR', 'Process')
try {
  [Environment]::SetEnvironmentVariable('CARGO_TARGET_DIR', $benchmarkTarget, 'Process')
  npm run tauri -- build --no-bundle --config src-tauri/tauri.benchmark.conf.json -- --locked
  if ($LASTEXITCODE -ne 0) { throw 'Benchmark build failed' }
} finally {
  [Environment]::SetEnvironmentVariable('CARGO_TARGET_DIR', $previousCargoTarget, 'Process')
}
powershell -NoProfile -File scripts/interaction-benchmark.ps1 `
  -Executable "$benchmarkTarget/release/lens-desktop.exe"
```

The runner launches an isolated WebView profile and performs two sequential runs in the same process, each with 10 warm-up and 100 measured edits against the same seed-42 5,000-word note. It saves raw JSON in `benchmark-results/` and prints a command to compare the second with the first. `-Advisory` marks shared or noisy runs as advisory. The result records the executable hash and whether the worktree was dirty; preserve those with the raw samples. The profile remains under `target/` for inspection.

The interaction samples measure a **programmatic textarea edit and synthetic input event to the next requestAnimationFrame callback**. They are scheduling proxies, not physical key-to-paint measurements, and no editor target is applied. Long frames count paired animation-frame intervals above 16.7 ms; at 60 Hz normal scheduling variation can cross that threshold, so this is not a verified dropped-frame count. Memory sums the working sets of the benchmark process and observed descendants, potentially counting shared pages more than once. Idle CPU sums their CPU time over 10 seconds, as a percentage of one logical CPU. Process-tree changes invalidate that sample. No network request occurs in this workload. Startup is recorded separately by the desktop smoke procedure; its accessibility result is also a proxy.

On one Windows 11 / Ryzen 7 5800HS / WebView2 159 / 60 Hz / Balanced run, using the release prototype with a dirty worktree based on `06d8cbd` (executable SHA-256 `d460fb69cd23b008d6ac8a407acc5bda821f83f331947247c9df989c65484cb7`), the first and second runs respectively reported p50 16.2/16.2 ms, p95 16.7/16.6 ms and p99 16.9/16.8 ms (100 samples each). The interval counts above 16.7 ms were 59/45, summed working sets 350.73/391.67 MiB and idle CPU 0.60/0.76%. The second memory observation increased by 40.94 MiB; investigate with repeated independent launches before attributing this to a leak or treating it as a stable baseline. Raw runs remain in the local ignored results directory. These numbers characterize this prototype and measurement method, not future editor performance.

The current application has no note editor, search, quiz, TeX preview or study data loader. Update the workload for real editor candidates in #7 and distinguish the new results from this synthetic proxy. Actual display paint, real keyboard input and network latency remain separately measurable future work.
