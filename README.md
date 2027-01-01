# Lens

A local-first desktop workspace for lecture notes, LaTeX assignments and interactive practice. The project is in early development. This checkout contains a desktop smoke test; the study workspace is not implemented yet.

[Issues](https://github.com/albinwarvelin/lens/issues) · [Milestones](https://github.com/albinwarvelin/lens/milestones) · [Contributor guidance](AGENTS.md)

## Desktop smoke test

Install Node.js 24.13.0 (see `.nvmrc`), rustup, and the platform prerequisites in the [Tauri setup guide](https://v2.tauri.app/start/prerequisites/). On Windows, install the Visual Studio C++ desktop build tools and WebView2 runtime. On macOS, install the Xcode command line tools. The pinned Rust toolchain is installed by rustup when first used. From a clean checkout, with network access for dependencies:

```sh
npm ci
npm run tauri -- dev
```

For a release executable, run `npm run tauri -- build --no-bundle -- --locked`. The output is `target/release/lens-desktop.exe` on Windows. The executable uses the installed WebView2 runtime. An offline Windows launch and both command outcomes have been checked manually. This early smoke test does not produce an installer or contain a study workspace. Enter a name and select **Check connection**; clear the field to exercise the native error response.

### Automated Windows desktop check

On an unlocked Windows desktop, first build the release executable as above. Prepare a path containing spaces and Unicode before the measurement (this copies only the executable):

```powershell
New-Item -ItemType Directory -Force 'target/lens smoke å' | Out-Null
Copy-Item 'target/release/lens-desktop.exe' 'target/lens smoke å/lens-desktop.exe'
powershell -NoProfile -File scripts/desktop-smoke.ps1 -Executable 'target/lens smoke å/lens-desktop.exe'
```

The script opens the real window, checks the success and error messages through Windows UI Automation, and exits nonzero on failure or timeout. It records process-start-to-accessible-controls as a **readiness proxy**, not actual paint or verified usability. It also records the time to the verified success response, which includes a 500 ms settling period and the automated interaction; this is an upper-bound proxy, not a pure startup measurement. One launch warms up and 20 launches are measured by default; `-Samples` changes the count. It writes raw samples, nearest-rank percentiles and environment details to an ignored `benchmark-results/desktop-smoke-*.json`. It uses a fresh isolated WebView profile under `target/` and does not touch an existing Lens profile. Do not interact with its windows while it runs.

For an approximate cold result, prepare the executable first, reboot, sign in, and run the same command with `-ColdAfterBoot` before launching Lens. The switch records your assertion; it cannot clear or verify operating-system caches. Disconnect the network and add `-Offline` only if you have actually done so; the switch records the assertion and does not control networking. The first launch is then recorded as cold rather than warm-up. Record idle memory separately, including WebView2 child processes. Avoid comparing a loaded or shared machine against an idle baseline. This Windows-only check is separate from the existing repository checks; macOS automation remains future work.

If the build cannot find a C++ compiler, install the desktop C++ workload and reopen the terminal. If the window fails to start on Windows, check that the WebView2 runtime is installed. If port 1420 is occupied, stop the other process before starting the development server. `npm ci` and the initial Cargo build require registry access; the release application is intended to run offline.

## Check the repository

Use the pinned Rust toolchain with Cargo, rustfmt and Clippy. Run these commands from the repository root.

```sh
cargo xtask test
cargo xtask verify
```

The first command runs the Rust workspace tests. The second runs formatting checks, Clippy and tests. The workspace includes the Tauri desktop dependencies. No accounts, course files or model access are needed.

Run focused checks first, then `cargo xtask verify`. The workflow in `.github/workflows/checks.yml` runs the Rust checks on Windows and macOS; it does not yet run a desktop interaction smoke test. The frontend build runs TypeScript checks, and the Windows desktop smoke test above is run separately. Frontend tests, seeded fixtures and automated license checks are not yet part of the repository checks. The desktop bootstrap is tracked in [#2](https://github.com/albinwarvelin/lens/issues/2), the broader test entry point in [#3](https://github.com/albinwarvelin/lens/issues/3), platform CI in [#4](https://github.com/albinwarvelin/lens/issues/4), license tooling in [#5](https://github.com/albinwarvelin/lens/issues/5) and fixtures and benchmarks in [#6](https://github.com/albinwarvelin/lens/issues/6).

For UI work, follow the [design reference](docs/design.md), verify interaction and inspect the rendered result; report which environment was tested. For performance, see the [measurement contract and sample summarizer](docs/performance.md). Review dependencies and provenance using the [attribution policy](licenses/README.md). Track implementation work on GitHub and reference the issue number in commits and PRs.

## License

Original Lens code is available under the [MIT License](LICENSE). [Third-party material](licenses/README.md) retains its own terms.
