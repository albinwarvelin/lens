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

The current application has no note editor, search, quiz, TeX preview or study data loader. Actual display paint, real keyboard input and network latency remain separately measurable future work.

## Rich editor experiment

The same isolated build additionally provides seed-42 Tiptap documents with either 5,000 words and 100 equations or 50,000 words and 500 equations. They use the textarea proxy's word generator, partitioned into 50-word paragraphs with generated equation nodes; they are not byte-identical to the files produced by `study-fixtures.mjs`. Choose a lightweight DOM or React node view for the same KaTeX-rendered content. Selecting an equation exposes editable raw source and can mount a single MathLive field. Its converted source is shown before the explicit Apply action; the original document is unchanged until then. This is a feasibility prototype, not a Lens project format or an architecture decision.

To collect the existing synthetic transaction proxy and process-resource observations for each candidate, run the command above with `-Candidate dom -Size ordinary`, `-Candidate react -Size ordinary`, `-Candidate dom -Size large`, and `-Candidate react -Size large`. Each invocation produces two runs and leaves raw results locally. The first 10 transactions warm up and 100 are sampled per run. These edits are programmatic ProseMirror transactions, not keyboard events or physical paint; paired frame intervals above 16.7 ms are not verified missed frames. The original textarea runner remains available with the default `-Candidate proxy`. Do not compare it as editor performance. Actual selection, paste, undo, IME, interactive math input, keyboard layouts and display latency still require separate observations.

Add `-SaveDuringRun` to the candidate commands to write a synthetic JSON snapshot on a background Rust thread and read it back within the same process. Each write creates a new file under the system temporary directory and leaves it there; use synthetic content only. Results include byte equality and validated ProseMirror JSON equality, plus `savingSamplesMs` for measured samples that started while the save/readback was pending. The save starts after warm-up; a fast save may overlap very few samples, which is not sufficient evidence for a p95 during save. The snapshot is a disposable experiment, not a crash-safe project save or a restart test. The additional native commands and relaxed inline-style policy are compiled only into the isolated measurement build.

The window also contains an early separate Tiptap raw-math interaction experiment: typing `/` offers a fraction, Tab accepts it, and further typing leaves the slash literal. It does not establish keyboard-layout compatibility or decide #22. Test both layouts and record caret and conversion failures in the actual desktop build.

For a short additional Windows run on an unlocked desktop, use `powershell -NoProfile -File scripts/issue-7-benchmark.ps1`. It builds the isolated release executable, then exercises both node views at both sizes using 10 warm-up and 100 measured Windows-generated `a` keypresses per run. It checks editor focus before every key and verifies the resulting note. The keyboard timing is keydown-handler-to-next-animation-frame, not physical key-to-display latency. The browser's Event Timing entries, when available, are stored separately: the 16 ms reporting threshold and rounded durations omit fast events, so the entries do not form a complete latency distribution. The test restores the synthetic note after successful input.

The same command runs two synthetic math-input passes with the suggestion open inside a fraction. Each checks Tab acceptance, the resulting caret position and undo over 100 measured samples. One pass synchronizes the raw input to a KaTeX preview; the other synchronizes it to a single MathLive field. This compares preview-update paths, but the suggestion remains in the raw editor rather than inside the visual field. A changed MathLive source string is recorded as a conversion, not automatically classified as a semantic loss. These are synthetic Tab events timed to the next animation-frame callback; they do not prove physical display latency, actual visual-field suggestion behavior, or the full p95 criteria. Results are saved in new `interaction-*.json` and `hybrid-*.json` files under `benchmark-results/`.

For exploratory manual samples, load a rich note and select **Start manual interaction recording**. It records trusted `beforeinput` events in the rich note, raw math experiment and visual field, character and Tab keydowns in those fields, and selection changes while the rich note has focus. It records event categories, not typed characters. Each event records its input type, scope, composition/save state and whether the raw experiment's suggestion was visible, followed by its interval to the second animation-frame callback. Start a snapshot while recording to mark events overlapping a save. Stop recording and copy the JSON result for analysis. IME composition start/end counts are also recorded. This is a browser scheduling proxy with no physical key timestamp or measured display paint; it can miss operations that emit no relevant event. Record the layout, action sequence, caret observations and source before/after separately. The suggestion flag refers only to the raw experiment, not MathLive's own UI. At most 10,000 samples are retained; `dropped` records overflow.

A representative manual sequence is: type ordinary text including `/`, select and replace text, paste synthetic text, undo, and type while a snapshot is pending. Select an equation and try its visual field, including a fraction; compare the source before and after the edit before applying. In the separate raw-math experiment, type `/`, continue typing to check it remains literal, then try `/` followed by Tab and undo. Repeat with both node views, both sizes, Swedish and Norwegian layouts, and an actual IME where available. Record which interactions were actually performed and whether source, selection or caret behavior changed. The raw experiment and MathLive field are separate controls, so this procedure does not prove a combined suggestion menu inside a visual field.

After stopping a manual recording, select all of the **Editor benchmark result** field and copy it. From PowerShell in the repository root, `powershell -NoProfile -File scripts/save-interaction-recording.ps1 -Layout sv` saves the clipboard JSON as a new, uniquely named file under `benchmark-results/`; use `-Layout nb` for Norwegian. It rejects a clipboard that does not resemble a recording and never overwrites an existing file. The layout is an operator assertion encoded in the filename, not detected by the app.

Run `node scripts/summarize-interaction-recording.mjs <recording.json>` to group these samples by control, event, composition, save and suggestion state. It reports nearest-rank p50/p95/p99 and maximum with sample counts. Small groups and animation-frame intervals do not establish a physical key-to-display latency budget.

### Exploratory Windows run

On 2027-01-02, the release prototype was run on Windows 11 Home 26300, Ryzen 7 5800HS, WebView2 159.0.4402.78, 60 Hz and Balanced power. The worktree was dirty based on `2d7222d`; executable SHA-256 was `7ef0e2a27252e17a8b2e57e0ffd093573837ce92648d30e24542b38a338174e8`. With seed 42, each candidate and size had two sequential runs in a fresh process, 10 warm-up and 100 measured programmatic transactions per run, and 10-second process-tree idle observations. All results are advisory. Each pair below gives run 1 / run 2, in milliseconds except the final count.

| Candidate | Words / equations | p50 | p95 | p99 | Maximum | Paired frame intervals >16.7 ms |
| --- | --- | --- | --- | --- | --- | --- |
| DOM | 5,000 / 100 | 16.3 / 16.3 | 16.8 / 16.7 | 17.0 / 16.9 | 17.1 / 17.1 | 35 / 54 |
| DOM | 50,000 / 500 | 16.3 / 16.3 | 16.8 / 16.9 | 17.1 / 17.2 | 17.2 / 17.3 | 48 / 46 |
| React | 5,000 / 100 | 16.2 / 16.3 | 16.6 / 16.7 | 16.8 / 16.9 | 16.9 / 17.1 | 46 / 71 |
| React | 50,000 / 500 | 16.3 / 16.1 | 16.6 / 16.8 | 16.6 / 17.0 | 16.7 / 17.7 | 46 / 50 |

These are transaction-to-next-frame scheduling proxies, not actual input-to-paint or verified dropped frames. At 60 Hz the results cluster around a frame interval and cannot establish either input target or a meaningful winner. Summed process-tree working sets without save ranged from 429.48 to 635.46 MiB, potentially counting shared pages more than once. The initial DOM observations reported 24.82–63.66% of one logical CPU; subsequent DOM runs with save enabled reported 0.31–2.75%. React ranged from 0–19.27% without save and 0.15–13% with save. The runs were ordered, not randomized, and these variations preclude attributing the difference to a candidate. Repeat independent runs on an idle machine before using the resource figures as a baseline.

With a single background save started after warm-up, two runs per candidate and size all read back identical bytes and schema-valid, equal documents within the same process: 45,551 bytes for the ordinary and 418,604 for the large document. Only one to three samples per run began while save/readback was pending, so these runs cannot establish a during-save p95. The test did not cover process restart, moved files, interruption, or a real Lens project format. Broader typing and IME behavior, suggestion acceptance inside the active visual field, physical display latency, and source conversion fidelity remain to be established; a raw-LaTeX fallback is retained in the prototype.

In a user-operated Swedish-layout trial, ordinary `/` typing and `/` followed by Tab worked, and the user noticed no caret or undo problems. This is a qualitative observation, not a timed or comprehensive source-fidelity test. The Norwegian layout and an IME were not verified. For #22, the experiment supports exploring a context-limited, explicitly accepted suggestion while retaining raw source; it does not select a visual math library or establish that a suggestion works inside the visual field.

For a stronger timing experiment, investigate Chromium's [Event Timing API](https://www.w3.org/TR/2026/WD-event-timing-20261225/) alongside a physical display measurement. Event Timing has a minimum 16 ms reporting threshold and does not provide a complete distribution of sub-threshold inputs, so it cannot by itself establish the 16.7 ms p95 target. If a representative Tiptap implementation misses the targets, investigate bounded rendering of off-screen blocks or measure a separate editor candidate such as Lexical against the same workload before choosing an alternative. Neither is validated by these runs.

### Windows-generated keyboard and math follow-up

On 2027-01-02, the user ran the additional release benchmark on the same Windows, CPU, WebView2, display and power configuration above. The worktree was dirty at `2d7222d`; executable SHA-256 was `ec70f1bacd93b1d89b1186c9b2cc32510092ea18e86a13ff54bd36dd25bfa34b`. Two fresh processes per candidate and size each sent 10 warm-up and 100 measured Windows-generated `a` keypresses, with a 35 ms pause after each key and two-second process-tree idle observations. All eight runs checked focus and the resulting note content successfully. Each pair below gives run 1 / run 2.

| Candidate | Words / equations | Keydown-handler to next frame p50 / p95 / p99 / max, ms | Event Timing entries reported / 100 keydowns | Reported Event Timing p95 / max, ms |
| --- | --- | --- | --- | --- |
| DOM | 5,000 / 100 | 3.37 / 14.92 / 15.90 / 16.20; 2.90 / 14.30 / 15.10 / 15.50 | 100 / 99 | 32 / 32; 32 / 32 |
| DOM | 50,000 / 500 | 6.93 / 14.20 / 15.10 / 15.30; 6.83 / 13.40 / 14.77 / 15.40 | 100 / 100 | 56 / 88; 56 / 80 |
| React | 5,000 / 100 | 2.83 / 14.30 / 16.30 / 16.30; 2.90 / 15.00 / 16.30 / 16.50 | 100 / 100 | 32 / 32; 32 / 32 |
| React | 50,000 / 500 | 6.12 / 14.20 / 15.00 / 15.10; 6.12 / 13.10 / 14.60 / 14.70 | 99 / 100 | 56 / 88; 56 / 80 |

The first interval starts in the keydown handler and ends before the next paint; it excludes input delay and is not physical display latency. Event Timing is a different browser-reported interval, rounded and subject to a 16 ms reporting threshold; its p95 above is calculated only from reported entries, not a complete uncensored distribution. It nevertheless shows a material warning: the reported durations in the large-note runs were 40–88 ms, above the 33 ms target even before considering their rounding. The discrepancy between these two measures, the generated input, and the short idle sampling mean this is not a validated physical-key benchmark or a diagnosis of the cause. Treat the targets as unproven, not passed, and investigate input delay and bounded rendering in the real editor.

The same executable ran two synthetic Tab/undo passes with the suggestion open inside a raw-source fraction. Each pass checked 100 menus, acceptances, caret positions and undos successfully for both synchronized preview paths. KaTeX-preview next-frame p95 was 15.6 / 15.7 ms; the single MathLive-field preview p95 was 14.6 / 14.5 ms. No source-string conversions were observed for this specific synthetic expression. The menu was in the raw editor, not in the visual field; those timings do not establish an integrated visual-menu result, physical display latency or general conversion fidelity.
