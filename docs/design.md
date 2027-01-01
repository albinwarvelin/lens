# Lens desktop design reference

This is the implementation reference for the owner-reviewed A.2 direction
([#11](https://github.com/albinwarvelin/lens/issues/11),
[#61](https://github.com/albinwarvelin/lens/issues/61)). Feature behavior and
acceptance criteria remain in GitHub issues. A.2 is a browser design study, not
evidence of native integration, persistence or production performance.

## Decision status

- **Approved direction:** the workspace principles and responsibilities below.
- **Inferred starting values:** the [CSS tokens](design/tokens.css) map A.2's
  observed palette and dimensions to semantic roles. They are not approved
  pixel-perfect requirements. Proposed values are marked in that file.
- **Unresolved:** feature-specific choices at the end of this document. Do not
  promote a prototype limitation or a single screenshot into a product rule.

## Philosophy and hierarchy

Lens is a local-first study workspace: a project is a normal folder, and the
useful note, exercise or diagram remains available offline. Target Windows
first with a portable Rust/Tauri backend and React/TypeScript interaction.

- Put the document first; controls are compact, predictable and close to their
  work. Make the interface serious, inviting and information-dense.
- Use VS Code-inspired file, tab and pane mechanics and restrained,
  Apple-inspired neutral color and usability principles; neither dictates a skin.
- Use flat, contiguous surfaces rather than cards, decorative containers,
  large empty regions or strong color washes. Avoid redundant badges and
  decorative controls. Reserve branding and project overview for Home.
- Reveal complexity in context. Keep common targets stable and provide a larger
  hit area than a fine visual line. Limit simultaneous choices when possible.
- Preserve focus, selection, scroll and interactive state through layout changes.

## Workspace anatomy

| Region | Responsibility and behavior |
| --- | --- |
| Menu bar | Compact File, Edit, View, Insert, Tools, Window and Help menus; platform conventions and commands in [#16](https://github.com/albinwarvelin/lens/issues/16). |
| Center search | Quiet at rest; activating it exposes mode, filters and results. Restore prior focus on Escape. Do not reserve a large permanent search panel. |
| Activity rail | Permanent, narrow left rail: Explorer, Search and optional assistant; AI-provider account and Preferences at its foot. Account status is not a project badge. |
| Explorer | Collapsible independently of the rail and assistant. Project root heads a flat, compact file tree; folders contain any supported file type. Selection remains legible. |
| Editor groups | Tabs attach directly to their content. Active tab and document surface share a visual plane; inactive tabs sit on chrome. Split groups resize independently. |
| Assistant | Optional adjoining pane, independently collapsible. Keep the document usable offline and do not imply a provider is connected. |
| Home | Branding, project overview and recent work belong here, not in every workspace pane. |

An editable quiz is a document, not a separate dashboard. A visualization can
appear inline or expand while retaining its state. Source references, editor
tools and other feature-specific surfaces should follow their own issues.

## Layout, density and type

- Prefer aligned edges and a continuous writing surface. Center a readable
  document column in available space; let the column contract in a split.
- Use the reference rail, menu, tab and initial pane widths as starting points.
  Allow resizing rather than hard-coding the full workspace around one width.
- Preserve the rail when optional panes close. At narrow widths, keep the
  document and essential navigation usable; avoid overlaps and hidden commands.
- Use system UI typography and a separate monospace stack for source. The
  prototype uses a compact UI size and larger, comfortably spaced document text.
- Hierarchy comes from weight, placement and whitespace before color. Use small
  muted captions, legible body text and a clearly dominant document title.

## Color, borders and states

Use the [semantic token source](design/tokens.css) for both themes. Import it
as a unit or migrate it into the future frontend as the single source of values;
do not maintain parallel numeric token tables. No frontend is scaffolded here.

| Role | Convention |
| --- | --- |
| Document and chrome | Warm broken white in light mode; quiet, slightly differentiated neutrals in dark mode. |
| Primary and secondary text | Strong document text; muted metadata without sacrificing readability. Disabled is distinct and never the only indication of availability. |
| Hover and selection | Subtle neutral hover; restrained cool selection. Distinguish active, selected and focused states through shape or position as well as color. |
| Accent and feedback | Use blue sparingly for navigation/focus and green for positive actions or visualization data. Error and warning need text or icons as well as color. |
| Fixed boundary | One fine line; do not make every content region a box. |
| Adjustable separator | Two fine lines with an independently generous pointer target, keyboard resizing and a visible focus/active state. |

The A.2 rail uses monochrome line icons with small color accents for document
types. Icons need accessible names; use familiar native controls where suitable
instead of designing a custom widget for every control. Rounded controls are
subtle; panels and tabs remain largely square. Popups may have a restrained
border, radius and shadow to distinguish them from the continuous workspace.

## Keyboard, focus and motion

- Every command, pane, tab and splitter must be usable by keyboard as well as
  mouse. Use platform Ctrl/Cmd mappings, remapping, Swedish/Norwegian layouts,
  AltGr and composition. Give the editor first chance at Tab and Escape.
- Show a visible focus indicator, including on separators, without relying on
  hover. Restore the original focus and selection after transient interfaces.
- Single-click previews a file; double-click or editing makes it persistent.
  Preserve the shared buffer and per-view scroll anchors in split groups.
  Details and verification are in [#15](https://github.com/albinwarvelin/lens/issues/15).
- Motion should communicate relationships or confirmation. Frequent actions
  should be nearly immediate. Respect reduced motion; the proposed duration
  tokens are starting points, not a measured animation specification.
- Reserve blocking dialogs for consequential decisions. Do not move the caret,
  lose selection or change document content merely by opening a view.

## Component inventory

These are responsibilities, not a mandate for a component framework.

| Shared primitive | States and expectations |
| --- | --- |
| Button / icon button | Default, hover, pressed, disabled and keyboard focus; stable target and accessible name. |
| Menu / popup | Anchored, keyboard navigable and dismissible; restore focus. Prefer native controls where appropriate. |
| Text input / search field | Label, focus, value, disabled and error; support IME and normal selection. |
| Splitter | Fixed visual lines, larger hit target, pointer and arrow-key resize, visible focus. |
| Tab and tab strip | Active, inactive, preview, dirty, hover and focus; close and reorder without losing the underlying buffer. |
| Tree row | Indentation, expanded/collapsed, selection and focus; keyboard navigation and readable file names. |

| Feature component | Responsibility |
| --- | --- |
| Activity rail and pane header | Switch or disclose work areas; the rail stays visible. |
| Explorer / project search | Navigate actual project files; surface missing or changed files recoverably. |
| Search / command palette | Contextual modes, filters, results and shortcut hints. |
| Document group | Host a note, PDF, quiz or other file, with independently managed view state. |
| Assistant pane | Optional provider-aware interaction beside documents. |
| Quiz and visualization | Editable quiz document; embedded/expanded visualization with shared state and a static export path. |

## Reference images and verification

These A.2 screenshots use the prototype's synthetic study fixture, not user
files. They are visual references, not proof of implementation behavior.
The standalone prototype is kept outside production source; a local copy may be
under the ignored `prototype/` directory and is not included in a fresh checkout.
Screenshot icon attribution is in
[licenses/README.md](../licenses/README.md).

- [Light workspace and embedded plot](design/reference/workspace-light.png):
  1366 × 850, Explorer, tabs, document hierarchy and inline visualization.
- [Dark narrow workspace](design/reference/workspace-dark-narrow.png):
  960 × 740, compact rail, Explorer, tabs and a partially visible plot.
- [Split document view](design/reference/split-view.png): note and lecture PDF
  side by side, with the adjustable divider visible.
- [Search interface](design/reference/search.png): file search mode, type
  filters and project results over the split workspace.
- [Command interface](design/reference/commands.png): command mode and
  keyboard hints over the same workspace.
- [Quiz document](design/reference/quiz.png): a practice question and answer
  choices inside the document surface.

The screenshots do not demonstrate native Tauri behavior.

Color contrast was calculated from solid sRGB token values, not sampled from
rendered pixels: primary text on document is 15.13:1 light and 13.55:1 dark;
secondary text on chrome is 5.15:1 and 7.42:1. The subtle boundary on chrome
is only 1.25:1 and 1.58:1 respectively: do not rely on it alone to communicate
an interactive splitter. Check final combinations, zoom, focus and forced colors
in the implemented app; these samples are not a full accessibility audit.

## Avoid and resolve

- Avoid reproducing A.2's hidden close controls as the only keyboard path,
  or its narrow-layout menu hiding without an accessible alternative.
- Avoid interpreting placeholder account, quiz or PDF behavior as working
  persistence, native integration or a complete interaction specification.
- Resolve the toolbar trigger and insertion/caret behavior through the actual
  editor experiment in [#21](https://github.com/albinwarvelin/lens/issues/21).
- Resolve math input architecture through the priority experiment in
  [#7](https://github.com/albinwarvelin/lens/issues/7) and
  [#22](https://github.com/albinwarvelin/lens/issues/22). Exact token values,
  narrow-width adaptation and visual details remain adjustable during work.
