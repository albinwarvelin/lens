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

For the measurement format and an example, see [Performance checks](docs/performance.md). Track implementation work on GitHub. Reference the issue number in commits and PRs.

## License

Original Lens code is available under the [MIT License](LICENSE). [Third-party material](licenses/README.md) retains its own terms.
