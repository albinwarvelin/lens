# Third-party material

The root MIT license covers original Lens work. Preserve upstream copyright and license notices. Review the exact version, build features and files included in a distribution. A package's summary license can differ from that of bundled engines, assets or fonts.

For package-managed dependencies, keep the manifest and lockfile together. Review new transitive entries and distinguish development tools, shipped components and user-installed tools. Prefer a compatible, well-maintained option with a small footprint.

For copied code, modifications, vendored libraries, icons, fonts, fixtures and native tools, add an entry here when first introduced. Include the following information.

- Component name, upstream URL, exact version or commit and upstream path
- Local paths, build features and whether the component ships
- Copyright owner, SPDX expression, license text location and required notices
- Modifications, review outcome and any source or redistribution obligations

Store required upstream texts under this directory and package applicable notices with releases. Never silently relicense third-party work. Resolve uncertain provenance before incorporating it. Review copyleft and custom terms in context before bundling. Automated inventories help find material and do not replace this review.

## Verify the audit locally

Run `npm run licenses:verify` from the repository root with the usual desktop build prerequisites, installed npm packages and cached Cargo sources. It runs the license tests, builds the frontend and a locked release-mode Lens executable under `target/license-audit/`, then writes [the local report](../target/license-audit/REVIEW.txt). This is a diagnostic build with Tauri's custom protocol enabled. It uses its own build directory and does not replace the ordinary smoke build. Each run creates a fresh frontend directory and linker map. The report identifies the build by hash.

On Windows x64 MSVC or macOS, the report matches linker archive names to Cargo compiler artifacts, checks that the generated frontend files are inputs to the executable, and lists npm modules that contributed code. Inspect generated runtime code separately. The Windows check also compares the linked WebView2 loader's crate and build copies and, when available, the pinned SDK archive at `target/webview2-1.0.3800.47.nupkg`. A missing archive leaves the upstream comparison unresolved. Run on each native host to collect its evidence. A missing linker match cannot exclude inlined code, generated material, embedded assets or system libraries.

The command succeeds when the tests and evidence collection succeed. It lists unresolved reviews and keeps distribution blocked. For issue #5, check the report for the full inventory, build contributors, unreviewed packages, asset findings and reviewed notices. Use the existing review records to document decisions. A reviewer still needs to check attribution, copied code, bundled material and redistribution obligations before approving a package.

## Find approval candidates

Run `npm run licenses:approve` for an independent scan of every entry in the lockfiles. Each run reads current package sources and archive evidence, without using previous decisions or `reviews.json`. It writes a new directory under `target/license-audit/runs/` containing a readable `REPORT.txt`, detailed `decisions.json`, selected license texts in `notices/`, investigation evidence in `evidence/`, and an explicitly incomplete draft notice bundle. The command prints its exact report path. It checks that neither lockfile changed during the scan. These generated records are separate from the existing human-reviewed registry and are not consumed by the release gate.

The command uses verified local npm and Cargo archives when available and attempts to fetch missing npm archives from the npm registry using the locked integrity hash. Cargo metadata may download missing locked Cargo sources. It does not execute package scripts. For Cargo packages lacking a notice, it also searches selected license paths at a clean GitHub revision recorded in the package's VCS metadata. Upstream files are discovery evidence, not proof the package matches that revision. Pass `--offline` after `--` to disable network access. Progress is displayed on stderr; redirected output receives periodic updates instead of terminal control codes.

Automated approvals use a heuristic scan and are identified as such in the generated report. They are not a guarantee that every embedded component or distribution obligation was identified. Unsupported licenses, missing sources and suspicious material remain unresolved. For each hold, the report includes the first reason and a deeper local scan of notice files, binaries and up to 50 provenance clues with file and line numbers. The report also inventories asset files in known project directories and lists source attribution clues; these are unreviewed leads and may contain false positives. It cannot establish the provenance of arbitrary copied code automatically. This command does not resolve every held case or implement release packaging and source delivery. Run the release check separately.

Run `npm run licenses:candidates` to screen outstanding Cargo and npm dependencies against the current lockfiles. It prints candidates first, then groups the remaining packages by reason. Use `npm run --silent licenses:candidates -- --json` for package versions, sources, notice paths and hashes. The command reads local files and leaves the review registry untouched.

The policy recognizes selected standard MIT, Apache-2.0, ISC, BSD-2-Clause and BSD-3-Clause texts. It can select MIT from supported alternatives and recognizes the specific combination `MIT AND Apache-2.0`, retaining both texts for that combination. A complete MIT text without an explicit copyright line is preserved as supplied and marked accordingly; the script does not infer a copyright holder. It checks the archive against the lockfile, compares individual files with the installed package, and looks for additional notices, bundled material and provenance markers. It requires locally cached archives; the independent command can also fetch missing npm archives. Missing or unsupported evidence, additional terms and existing unresolved reviews stay on hold. The screen recognizes only the variants in the script. Its source scan is heuristic, so a candidate still needs a review decision before distribution.

## Inventory without a build

Run `npm run licenses:audit` from the repository root after installing the locked sources. It uses offline Cargo metadata and the installed npm packages. Open `target/license-audit/REVIEW.txt` for the current questions, grouped evidence, release problems and reviewed notices. The audit copies matching license and notice files once per SHA-256 into `target/license-audit/texts/`. Only files referenced by the current report apply. Rerun after changing review records. An audit can finish successfully while distribution stays blocked.

The report covers the full inventory and shows usage in the Windows x64 and Apple Silicon macOS graphs. It verifies cached Cargo archive checksums against `Cargo.lock` and flags unavailable sources, unexpected npm versions, missing texts and possible bundled binaries or fonts. Optional packages for other systems may be absent. Archive checksums establish the identity of the cached archives only. Check unpacked sources, npm package contents and embedded notices separately. The audit never creates approvals.

Run `node scripts/license-inventory.mjs` from the repository root after installing the locked Cargo sources. It emits JSON for every resolved Cargo package across targets and every package-lock entry, and exits nonzero when metadata cannot be obtained or a license expression is absent. `node --test scripts/license-inventory.node-check.mjs` checks the inventory logic. Cargo may need network access to obtain registry metadata and sources.

`node scripts/license-evidence.mjs` groups identical top-level Cargo license and notice files by SHA-256 to help reuse collected texts across exact versions. This is a review aid, not an approval: inspect each package for other terms, bundled material and obligations, including files outside the top level. Packages with no matching top-level files do not appear in the report.

The usage labels are conservative candidates: Cargo follows normal dependency edges without resolving target conditions or build features, while npm uses the lockfile's development flag. Neither establishes what is in an executable or bundle. A declared expression is not an approval.

## Release review and notices

Run `npm run release:check -- --target <rust-triple>` for the exact target being built. Cargo metadata is filtered to that target; host build dependencies remain in its resolved graph. The separate inventory command still audits every locked target. npm packages remain conservatively included across targets, including development tools that can transform or contribute material to the frontend. A passing check is still only a dependency and asset notice check: final release packaging and MPL source delivery are not implemented. The ordinary `tauri build` command remains a smoke build and is not a release workflow.

Record reviews in `reviews.json`: a dependency entry needs its inventory `ecosystem:name@version` key, exact `license` and `source`, `outcome: approved`, review `notes`, and a repository-relative `notice` file and `noticeSha256` containing and identifying the applicable attribution and license texts. Review the actual source and obligations before approving; do not generate approvals from SPDX identifiers. Asset entries record source, revision, upstream path, local files and SHA-256 hashes, usage, build features, copyright, license, modifications, outcome and notice. Any changed asset requires a new review. Review lockfile changes and update their SHA-256 hashes in the registry; this also catches changed checksums at unchanged versions. The checker flags unregistered files under `src-tauri/icons` and `docs/design/reference`. Register other third-party files, including copied snippets and forks, when adding them. Include applicable source-availability materials separately when required by the review.

Most dependencies remain unreviewed, so release is blocked. Run `npm run test:licenses` for synthetic inventory, gate and notice tests. A passing test does not approve any real component.

For a working review document, run `node scripts/license-release.mjs --export-notices --target x86_64-pc-windows-msvc` (substitute the actual target). It writes `target/license-notices/INCOMPLETE-REVIEW.txt` with verified notices and outstanding problems. It is explicitly incomplete, is not a distributable notice file, and does not indicate release approval. A failed invocation removes the previous report; the release check also removes any stale release notice file. The report includes conservative development and host dependencies and is not a bill of shipped components.

### Build evidence, 2027-01-02

The locked Windows x86-64 MSVC smoke build succeeded with Tauri's default features. `cargo tree --locked --target x86_64-pc-windows-msvc -e features -i webview2-com-sys` places `webview2-com-sys` 0.39.1 on the Wry/Tauri path. Its `src/lib.rs` requests `WebView2LoaderStatic` for MSVC and its build script copies the x64 static library. A separate diagnostic `cargo rustc --locked --release -p lens-desktop -- -C link-arg=/MAP:target\license-link.map` shows `loader_impl.obj` and `CreateCoreWebView2EnvironmentWithOptions` from `libwebview2_com_sys` in the link map. This demonstrates inclusion in that diagnostic build, not a byte-for-byte verification of a future Tauri release. The WebView2 runtime itself is separately installed.

The sys crate's `bindings.rs` identifies `windows-bindgen` 0.66.0 as its generator; it contains WebView2 API declarations and a version string `145.0.3800.47`. The [upstream update script at the recorded revision](https://github.com/wravery/webview2-rs/blob/edc2caf886175ccaebe86078c9cfe1ae2a187328/crates/update-bindings/src/main.rs) identifies SDK `1.0.3800.47`, copies its loader libraries, and generates bindings from a separate `winmd` file. The downloaded [Microsoft.Web.WebView2 1.0.3800.47 package](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47) has SHA-256 `56c9f26bdd07916a2d1949fb58a5c7e434dfa1173577dca879206050c4e718db`; its x64, x86 and arm64 `WebView2LoaderStatic.lib` files match the locked crate byte for byte. The SDK's `LICENSE.txt` and `NOTICE.txt` are retained in [webview2-sdk-1.0.3800.47.txt](webview2-sdk-1.0.3800.47.txt). The metadata generator inputs and their applicable terms still need review; the sys crate remains unapproved.

A separate diagnostic Vite build with source maps identifies React 19.3.1, React DOM 19.3.1, scheduler 0.28.0 and `@tauri-apps/api` 2.13.0 including its bundled `external/tslib` as contributing frontend sources. Source-map membership is evidence of input, not proof every line remains after tree shaking. The React and scheduler package license texts match byte-for-byte; their shipped production files were reviewed. React DOM remains unreviewed: its production client mentions a Modernizr 3.0.0pre custom build whose exact attribution still needs verification. The API package's MIT option and bundled Microsoft tslib notice were inspected and retained together in [tauri-api-2.13.0-with-tslib.txt](tauri-api-2.13.0-with-tslib.txt).

For `aarch64-apple-darwin`, the locked feature graph includes `objc2-web-kit` via Wry and Tauri. A macOS executable, linker map, framework dependencies and actual bundled resources could not be inspected on this Windows machine. Repeat a locked macOS build, examine its link map and bundle, and verify the macOS-specific package terms before release; the frontend source-map evidence above is not a native macOS build.

### Windows runtime batch

Compared the locked Windows and macOS normal Cargo dependency graphs. The Windows-only runtime candidates `windows`, `windows-collections`, `windows-core`, `windows-future`, `windows-implement`, `windows-interface`, `windows-link`, `windows-numerics`, `windows-result`, `windows-strings`, `windows-sys`, `windows-threading` and `windows-version` each include `license-mit` and `license-apache-2.0` in their locked registry source. Both texts were inspected in every package; their SHA-256 hashes match across this `windows-rs` family. The combined texts are in `windows-rs-0.62.2.txt` and recorded for each locked package in `reviews.json`.

`unicode-segmentation` 1.14.0 is also in the Windows runtime graph. Its locked registry source includes `LICENSE-MIT` and `LICENSE-APACHE`; both texts are collected in `unicode-segmentation-1.14.0.txt` and recorded in `reviews.json`.

`webview2-com` 0.39.1 and `webview2-com-sys` 0.39.1 identify upstream revision [edc2caf886175ccaebe86078c9cfe1ae2a187328](https://github.com/wravery/webview2-rs/blob/edc2caf886175ccaebe86078c9cfe1ae2a187328/LICENSE), and `webview2-com-macros` 0.8.1 identifies [dffa41a8a46d3f5565eefbff2de57d38d399f158](https://github.com/wravery/webview2-rs/blob/dffa41a8a46d3f5565eefbff2de57d38d399f158/LICENSE), in the respective registry packages' `.cargo_vcs_info.json` files. Both upstream revisions contain a root MIT license naming Bill Avery. The registry packages do not contain that license. These components remain unapproved pending review of the generated bindings and any additional upstream material and notices.

The `webview2-com-sys` 0.39.1 crate includes `WebView2Loader.dll`, its import library, and `WebView2LoaderStatic.lib` for x86, x64 and arm64. Its build script copies these files and `src/lib.rs` contains a static link directive. The static loader was matched to the SDK and diagnostic link map as described above; verify the exact artifact and applicable terms for each distribution.

### macOS runtime batch

The macOS-only runtime graph also contains `block2` 0.6.2, `dispatch2` 0.3.1, `objc2` 0.6.5, `objc2-app-kit` 0.3.2, `objc2-core-foundation` 0.3.2, `objc2-core-graphics` 0.3.2, `objc2-core-video` 0.3.2, `objc2-encode` 4.1.0, `objc2-exception-helper` 0.1.1, `objc2-foundation` 0.3.2, `objc2-quartz-core` 0.3.2 and `objc2-web-kit` 0.3.2. Their locked manifests declare MIT or `Zlib OR Apache-2.0 OR MIT`, but their registry source packages have no license or notice files. These 12 packages remain unapproved because the actual package terms are missing. `embed_plist` 1.2.2 includes both `LICENSE-MIT` and `LICENSE-APACHE`; the inspected texts are collected in `embed-plist-1.2.2.txt` and recorded in `reviews.json`.

### Development package batch

Inspected the locked package license files for `@playwright/test`, `playwright`, `playwright-core`, `@tauri-apps/cli`, `@types/react`, `@types/react-dom`, `@vitejs/plugin-react`, `jsdom`, `typescript`, `vite` and `vitest`. Collected the exact license texts and applicable Playwright and TypeScript notices under `npm-*.txt` files and recorded each version, lock source, outcome and notice hash in `reviews.json`. The remaining development dependencies, including optional packages for other operating systems that are not installed in this checkout, still require individual source and notice review.

### Serde and error-handling batch

Reviewed `serde`, `serde_core` and `serde_derive` 1.0.230, `anyhow` 1.0.106 and `thiserror` 2.0.30. Their cached archives match `Cargo.lock`, and the extracted files match those archives. Their MIT texts are byte-identical and name no copyright holder; the notices retain the text and identify the authors named in each package manifest. The registry records each upstream revision. `serde_json` 1.0.158 remains unresolved: its `src/lexical` identifies an adaptation from rust-lexical, copyright Alexander Huszagh, under MIT or Apache-2.0. That module is gated by `float_roundtrip`, which was not enabled in the inspected Windows feature graph, but the upstream revision and complete attribution still need verification.

### Tauri runtime batch

Reviewed `tauri-runtime` 2.13.1 and `tauri-runtime-wry` 2.14.0: their extracted files match their locked archives, their MIT texts match, and the notice retains the source-file copyright. Other runtime candidates remain unreviewed: `tauri` 2.13.1 contains Deno-attributed material in `src/resources/mod.rs`; `tauri-utils` 2.11.1 identifies an adaptation from Rust standard-library documentation in `src/io.rs`; and `wry` 0.58.3 records a dirty upstream revision. Their specific missing evidence is recorded in the registry.

### MPL-2.0 review

The locked Cargo packages `cssparser` 0.38.0, `cssparser-macros` 0.7.1, `dtoa-short` 0.3.5, `option-ext` 0.2.0 and `selectors` 0.41.0 declare MPL-2.0. Cargo's Windows normal dependency graph places all five under Tauri's `dom_query` or `dirs` runtime paths; they are not merely build tools. Registry source license files were inspected and retained for `cssparser`, `cssparser-macros`, `dtoa-short` and `option-ext` under the `mpl-*.txt` names. The `selectors` registry package has no license or notice file and remains unresolved. The npm lock also has MPL-2.0 development packages `lightningcss` 1.33.0 and its platform packages; the package's actual `LICENSE` was collected as `mpl-lightningcss-1.33.0.txt`.

MPL-2.0 section 3.2 requires an executable distributor to tell recipients how to obtain the covered source code and make that source available at no charge other than distribution costs. Section 3.1 applies MPL terms to distributed source code form, including covered modifications. The current release script cannot produce a release and provides no MPL source archive or source retrieval instructions. These MPL dependencies therefore remain unapproved for release until source availability is implemented and verified; notices alone do not satisfy the executable-form requirement. No changes to these dependency sources were found in the repository.

The locally cached `.crate` archives for all five named Cargo packages were hashed against their respective `Cargo.lock` checksums and matched. This confirms those cached archive bytes correspond to the lockfile; it does not establish which covered files appear in a release or implement source delivery. The `selectors` 0.41.0 archive identifies upstream revision `34d25f741765a0bdb894f8271852e633299352d8` and path `selectors` in `.cargo_vcs_info.json`; its terms and notices still need review at that revision.

## Manual entries

### Lens application icons

The bootstrap session drew these icons for Lens using Pillow primitives; no third-party icon was copied. The 32- and 128-pixel images were resized from that drawing, and the macOS `icon.png` is a copy of the 256-pixel image. The original drawing entered the repository in [8e099a7](https://github.com/albinwarvelin/lens/commit/8e099a725e7539f92aae1021500408df62221a49), and the macOS copy in [77a3f3b](https://github.com/albinwarvelin/lens/commit/77a3f3bd433c4c97aebf462a2e85a6953e959b57). The files are original Lens work covered by the root MIT license. Their hashes are tracked in `reviews.json`.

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
