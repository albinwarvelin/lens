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
