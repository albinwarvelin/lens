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
