# Third-party material

The root MIT license covers original Lens work. Preserve upstream copyright and license notices. Review the exact version, build features and files included in a distribution. A package's summary license can differ from that of bundled engines, assets or fonts.

For package-managed dependencies, keep the manifest and lockfile together. Review new transitive entries and distinguish development tools, shipped components and user-installed tools. Prefer a compatible, well-maintained option with a small footprint.

For copied code, modifications, vendored libraries, icons, fonts, fixtures and native tools, add an entry here when first introduced. Include the following information.

- Component name, upstream URL, exact version or commit and upstream path
- Local paths, build features and whether the component ships
- Copyright owner, SPDX expression, license text location and required notices
- Modifications, review outcome and any source or redistribution obligations

Store required upstream texts under this directory and package applicable notices with releases. Never silently relicense third-party work. Resolve uncertain provenance before incorporating it. Review copyleft and custom terms in context before bundling. Automated inventories help find material and do not replace this review.

## Manual entries

### Lucide icons in design reference screenshots

- Component: [lucide-react 0.545.0](https://github.com/lucide-icons/lucide/tree/0.545.0/packages/lucide-react), icons rendered by the A.2 prototype.
- Local use: pixels in `docs/design/reference/`; documentation only, not a bundled runtime dependency. The screenshots are unmodified prototype captures.
- Copyright: Lucide Contributors 2025; portions derived from Feather, copyright Cole Bemis 2013–2023. ISC and MIT for Feather-derived portions; notices and license texts: [lucide-0.545.0.txt](lucide-0.545.0.txt).
- Review: redistribution of screenshots retains the required notices here. No icon source or component implementation is included. Select and review a production icon dependency separately.

## Desktop bootstrap dependencies

The exact package-managed versions are in `Cargo.lock` and `package-lock.json`. The desktop application uses Tauri, its Rust dependency tree, `@tauri-apps/api`, React and React DOM. Vite, TypeScript, the Tauri CLI and their dependencies are development tools. Windows requires the separately installed WebView2 runtime. No dependencies are copied or modified in this repository.

The lockfile metadata includes MIT, Apache-2.0, BSD, ISC, Unicode, Zlib and MPL-2.0 terms, among others. In particular, `option-ext` 0.2.0 (MPL-2.0) is in Tauri's Windows normal dependency tree through `dirs`; MPL-2.0 dependencies including `cssparser` are also used in build tooling. `lightningcss` is an MPL-2.0 development dependency. MPL's file-level obligations and upstream notices must be considered when distributing an executable. The current bootstrap is not a distributable release: inventory the actual target's dependencies, provide the applicable license texts and notices, and satisfy any source-availability requirements before shipping. The full automated inventory and release gate remain in [#5](https://github.com/albinwarvelin/lens/issues/5).

Vitest 5.1.2 and jsdom 29.1.1 are development-only test tools. The newly added lockfile entries declare MIT, MIT-0, BSD-2-Clause, BSD-3-Clause, ISC, Apache-2.0, BlueOak-1.0.0 and CC0-1.0 licenses; these tools are not bundled in the application. Review the actual distribution and required notices before shipping.

Playwright Test 1.66.1 and its Playwright dependencies are Apache-2.0 development tools; browser binaries are downloaded for testing and are not bundled with Lens. Review browser redistribution terms separately if that changes.

The isolated interaction experiment uses Tiptap core, React integration and starter kit 3.35.4 and their ProseMirror dependencies, KaTeX 0.19.8, and MathLive 0.112.1. Their package metadata declares MIT licenses; upstream license files are in the installed packages. They are development dependencies bundled into the separate benchmark executable, not the normal application. The experiment also bundles unmodified KaTeX fonts: the 20 MathLive WOFF2 files match the corresponding KaTeX files by SHA-256, and the 20 corresponding KaTeX TTF files declare SIL OFL-1.1 in their embedded metadata, including reserved font names and copyright notices for Design Science and Khan Academy. See the [official OFL text](https://openfontlicense.org/open-font-license-official-text/). Review the exact shipped assets and include applicable copyright and license notices before distributing the benchmark executable or adopting these packages in the product.
