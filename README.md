# Lens

A local-first desktop workspace for lecture notes, LaTeX assignments and interactive practice. The project is in early development. This checkout includes development tooling. There is no runnable desktop app yet.

[Issues](https://github.com/albinwarvelin/lens/issues) · [Milestones](https://github.com/albinwarvelin/lens/milestones) · [Contributor guidance](AGENTS.md)

## Check the repository

Use stable Rust with Cargo, rustfmt and Clippy. Run these commands from the repository root.

```sh
cargo xtask test
cargo xtask verify
```

The first command runs the Rust workspace tests. The second runs formatting checks, Clippy and tests. The starter tools use only the Rust standard library. No accounts, course files or model access are needed.

Run focused checks first, then `cargo xtask verify`. The workflow in `.github/workflows/checks.yml` runs the Rust checks on Windows and macOS; it does not yet test a desktop app. Frontend formatting, type checking and tests, native smoke tests, seeded fixtures and automated license checks are not available in this checkout. The desktop bootstrap is tracked in [#2](https://github.com/albinwarvelin/lens/issues/2), the broader test entry point in [#3](https://github.com/albinwarvelin/lens/issues/3), platform CI in [#4](https://github.com/albinwarvelin/lens/issues/4), license tooling in [#5](https://github.com/albinwarvelin/lens/issues/5) and fixtures and benchmarks in [#6](https://github.com/albinwarvelin/lens/issues/6).

For UI work, follow the [design reference](docs/design.md), verify interaction and inspect the rendered result; report which environment was tested. For performance, see the [measurement contract and sample summarizer](docs/performance.md). Review dependencies and provenance using the [attribution policy](licenses/README.md). Track implementation work on GitHub and reference the issue number in commits and PRs.

## License

Original Lens code is available under the [MIT License](LICENSE). [Third-party material](licenses/README.md) retains its own terms.
