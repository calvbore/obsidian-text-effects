# Text Effects for Obsidian — Product Outline and Implementation Plan

Status: initial implementation completed (v0.1.0); see `README.md` for usage and developer commands.

## 1. Product outline

### Vision

Text Effects renders short, iMessage-style animations on inline text in Obsidian. Notes stay ordinary Markdown: an effect is written using Obsidian's highlight syntax, and rendering never rewrites note content. Effects are decorative, momentary, and return text to its normal readable state.

The plugin ships with eight built-in effects inspired by Apple's Messages text effects:

- Big
- Small
- Shake
- Nod
- Explode
- Ripple
- Bloom
- Jitter

It also supports user-defined, CSS-only effects. Effect definitions are portable: the same definition can be rendered by the Obsidian plugin or by a small browser runtime in the future.

### Product principles

- Notes remain plain Markdown and remain readable without the plugin.
- Source mode stays raw. Rendering happens in Reading view and Live Preview.
- Effects are momentary; they never leave text permanently enlarged, displaced, or obscured.
- Effects are not highlighted by default. Native coloured highlights can be combined with effects.
- Playback is calm by default: once per appearance, paused when hidden, and disabled for reduced-motion preferences.
- Effect definitions contain CSS and declarative metadata only, with no executable JavaScript.
- The rendering core has no Obsidian dependencies, so effect behaviour is shared with a future web implementation.
- Custom effects are installed through a validated in-app library stored in plugin `data.json`.

### Viewing modes

| Mode | Behaviour |
| --- | --- |
| Reading view | Syntax is hidden. Effects play according to playback settings. Text remains selectable, copyable, and printable. |
| Live Preview | Syntax is hidden and the effect renders while the cursor/selection is outside the effect. Moving into the effect reveals raw Markdown so it can be edited normally. |
| Source mode | Raw Markdown only. No rendering or animation. |
| Print / PDF | Markers are not shown; no animation runs. Text prints in its resting state. |

Reading-view adapters also cover rendered embeds and other Markdown-rendered surfaces where Obsidian invokes the standard post-processor. Canvas cards and other special views are checked during hardening rather than assumed.

### Syntax

Effect-only:

```md
=={shake}Watch out!==
```

Effect with an existing native highlight colour:

```md
==🟡{shake}Watch out!==
```

Rules:

- `{shake}` is the effect token. The token name is the effect's ID.
- Effect-only spans use `==...==` as an effect container and do **not** display the normal highlight background.
- Adding a native colour emoji turns the highlight background back on and preserves Obsidian's native colour.
- The colour emoji must come before the effect token because Obsidian's native parser recognises colour only immediately after the opening `==`.
- Reserved native colour emoji: 🔴 🟠 🟡 🟢 🔵 🟣. They are never effect tokens.
- There is at most one effect per highlighted span. Separate effects need separate spans.
- Unknown, disabled, or malformed tokens are shown literally rather than partially applied.
- In another Markdown renderer, the highlight and token remain visible: for example, `{shake}` appears as ordinary text inside a highlight. No information is hidden from the source file.

Effects are normally inserted with a command and picker, not memorised and typed.

### Built-in effect behaviour

| Effect | Intended motion | Default animated unit |
| --- | --- | --- |
| Big | Briefly swells larger, then settles | Phrase |
| Small | Briefly shrinks, then settles | Phrase |
| Shake | Rapid horizontal emphasis, then settles | Phrase |
| Nod | Vertical emphasis, then settles | Phrase |
| Explode | Units push outward and return | Grapheme |
| Ripple | A wave travels through units | Grapheme |
| Bloom | Units enlarge in sequence like a bloom | Grapheme |
| Jitter | Small irregular movement in several directions | Phrase |

"Grapheme" means user-perceived characters, so emoji sequences and accented characters are not split incorrectly. Scripts where separating characters changes shaping (for example Arabic) fall back to word or phrase units. All durations and staggers are defined by the effect pack, not by global playback settings.

### Playback settings

| Setting | Values | Default | Purpose |
| --- | --- | --- | --- |
| Repeat effects | Once / Loop | Once | Whether effects replay |
| Time between loops | Seconds | 2 s | Pause after a playback cycle finishes |
| Across separate effects | Together / One after another | Together | Whether visible effects start independently or queue |
| Gap between effects | Seconds | 0.25 s | Pause after one effect finishes before the next starts in sequential mode |

Rules:

- The loop interval applies only in Loop mode. The gap applies only in One-after-another mode.
- In sequential + loop mode, the gap runs between effects within a cycle; the loop interval runs after the cycle finishes.
- Animation duration and internal word/letter stagger belong to the effect definition. There is no global roll-speed or animation-speed setting.
- Settings changes apply without reloading the plugin.

### Playback behaviour

- **Independent mode:** each visible effect runs when it appears, subject to looping and visibility rules.
- **Sequential mode:** each rendered pane has a queue in document order, top to bottom. Only one effect in that pane plays at a time.
- **Per-pane queues:** side-by-side panes are independent. Queues are not shared across notes or windows.
- **Visibility:** only visible effects play. An effect that leaves the viewport before its turn is skipped and becomes eligible again when visible. Newly visible effects join the pending queue in document order.
- **Loop cycles:** in loop mode, effects visible during a cycle play at most once in that cycle. When no pending visible effects remain, wait the loop interval and begin another cycle. Newly visible effects join the current cycle.
- **Editing:** in Live Preview, entering an effect reveals its source and cancels or removes it from playback. Leaving may queue it again.
- **Hidden panes:** when a pane, window, or app becomes hidden, playback and queue waiting pause and resume when visible.
- **Replay:** the replay command clears the current pass for visible effects and starts a fresh pass from the first visible effect in document order.
- **Reduced motion:** `prefers-reduced-motion: reduce` disables all animation and looping. Tokens are still hidden where text would normally render.
- **Resting state:** after an effect runs, it is visually identical to ordinary text apart from any explicit native highlight colour.

### Authoring commands

- **Apply text effect…** opens a picker listing built-in and enabled custom effects with previews and applies one to the current editor selection.
- Applying to unhighlighted text wraps it with the effect syntax.
- Applying inside or around an existing highlight adds or replaces the effect token without losing a native colour.
- Applying where an effect already exists changes that effect rather than nesting.
- **Remove text effect** removes the token while preserving the text and any native colour.
- **Replay effects** restarts visible effects in the active pane.
- Document edits made by these commands use normal editor transactions so undo works.

### Custom effects

Custom effects are CSS-only definitions managed in an in-app library.

Supported unit types:

- `phrase` — the whole highlighted content as one animated target.
- `word` — segmented words, preserving whitespace for normal wrapping.
- `grapheme` — user-perceived characters, with script-safe fallback.

A definition contains:

- stable ID, display name, and description;
- animated unit;
- timing values: duration, stagger, and optional delay;
- optional number of decorative slots per unit for CSS-generated sparkles or similar ornaments;
- scoped CSS.

A definition cannot run JavaScript, load remote assets, or introduce infinite animations. The playback controller owns repetition. CSS validation limits rules to the effect DOM contract and requires namespaced keyframes.

Built-in effects use the same conceptual definition format, but are bundled with the plugin and are read-only. **Duplicate as custom** creates an editable copy with a new ID.

### Effect library UX

The plugin settings page contains **Playback** and **Effects** sections.

The effect library:

- groups Built-in and Custom effects;
- gives every effect an inline preview, play button, and metadata summary;
- lets custom effects be enabled, disabled, edited, duplicated, exported, or deleted;
- shows validation or loading errors per effect without blocking other effects;
- provides **New effect**, **Import**, and **Export library**.

Adding a custom effect supports:

- **New effect:** start from a template or duplicate an existing effect.
- **Paste bundle:** paste the single-file JSON representation.
- **Import file:** choose a bundle file, or separate manifest/CSS files where supported by the platform.
- **Import from clipboard:** same as pasting a bundle.
- Raw CSS paste creates a new definition through a form for ID, name, unit, and timing.

The editor shows metadata, CSS, a live preview of the unsaved definition, and validation errors. Nothing replaces the installed version until validation passes and the user saves. Unsaved preview changes never affect notes outside the editor.

Importing an existing custom ID asks whether to replace, rename, or cancel. A built-in ID cannot be shadowed. Importing an effect with a built-in ID defaults to a custom copy with a new ID.

### Portable bundle and storage

Installed effects and settings live in the plugin's `data.json`. Individual effects are validated records containing metadata and CSS. Built-in definitions are not duplicated into `data.json`.

A source-format pack is conceptually:

```text
effects/<id>/
  effect.json
  effect.css
```

A shareable/importable single-file bundle wraps the same data:

```json
{
  "format": "text-effect",
  "version": 1,
  "effect": {
    "id": "sparkle",
    "name": "Sparkle",
    "description": "Small CSS sparkles around the text",
    "unit": "word",
    "timing": { "duration": 900, "stagger": 120 },
    "decorations": 2
  },
  "css": "@keyframes te-sparkle-pop { ... }"
}
```

- Export one effect as a bundle file or copy it to the clipboard.
- Export the whole custom library as a backup containing all custom definitions.
- Import a bundle or library backup.
- Separate manifest/CSS import is optional convenience; the single-file bundle is the canonical sharing format.
- No vault folder is used for installed effects and there is no external file watcher. Saving in the editor applies immediately. Development hot reload of the plugin itself is separate (see below).

### Portability and browser runtime

The repository produces two consumers of one shared core:

1. The Obsidian plugin.
2. A standalone browser entry point with a static demo/conformance page.

Portable layers contain no Obsidian imports and include:

- effect definition validation;
- text segmentation and effect DOM preparation;
- the documented DOM/CSS contract;
- playback, looping, visibility, sequencing, and reduced-motion logic.

Obsidian-specific syntax parsing, note integration, settings, persistence, and command handling stay in adapters.

The browser demo should be usable to:

- preview built-in and custom packs outside Obsidian;
- verify that custom effect CSS needs no Obsidian-specific selectors;
- exercise independent/sequential playback and looping;
- serve as the seed for future web embedding.

### DOM/CSS contract

The contract is the portability boundary. Its names and exact markup are finalised during the core spike, but the required semantics are:

- **Effect roots** carry `.te-effect`, `data-effect="<id>"`, and a playback state (`data-playing` or equivalent).
- Live Preview may split one logical effect into multiple root fragments at inline formatting boundaries. All fragments of an instance share effect data and unit indexing. Roots running together receive the same playback state.
- **Units** carry `.te-unit` and are `inline-block` only where transforms require it. Whitespace remains outside units so wrapping still works.
- Unit indexes and counts are global across fragments: `--te-index`, `--te-count`.
- Timing variables seed CSS: `--te-duration`, `--te-stagger`, `--te-delay`.
- Deterministic seeded values provide variation (direction, offsets, rotation, delay offsets) without JavaScript animation loops.
- **Decorative slots** are empty, `aria-hidden` elements generated by the engine when declared. CSS positions and animates them with the supplied variables.
- CSS animations exist only while playing. Infinite CSS animations are not part of the contract.
- Effect CSS uses `currentColor` and relative units, avoids assuming one theme or font, and does not rely on Obsidian classes or CSS variables.
- Built-in CSS is bundled into the plugin stylesheet. Custom CSS is injected in managed, scoped style elements and removed when disabled or deleted.

The first implementation spike must verify this contract in both the reading DOM and CodeMirror decorations before all effects are built on it.

### Architecture

Proposed layers:

- **Core:** pure TypeScript/browser code for definitions, validation, segmentation, DOM preparation, playback coordinator, queue policy, and effect registry.
- **Built-in effects:** portable definitions using the core contract.
- **Reading adapter:** Markdown post-processor that finds rendered highlight elements, parses effect tokens, hides them, prepares units, and registers instances with the pane coordinator.
- **Live Preview adapter:** CodeMirror 6 decorations driven by Obsidian's Markdown syntax tree. It hides or reveals the token according to selection, marks content and units, and registers instances by document position. It must not replace highlighted content with an opaque widget, because that would break links, selection, and editing.
- **Obsidian UI adapter:** settings, effect library, editor, import/export, commands, and picker.
- **Obsidian persistence:** load/save settings and custom definitions through `data.json`, with validation before committing changes.
- **Browser entry:** mounts the same core outside Obsidian for previews and tests.

Rendering invariants:

- Rendering never modifies source Markdown.
- Highlights inside code blocks, inline code, maths, or other literal contexts are ignored because adapters work from parsed highlights, not document-wide regular expressions.
- Syntax-hidden decorations are removed whenever they would interfere with editing.
- All observers, timers, styles, editors, and event handlers are cleaned up on unload and when panes close.
- Animations use transforms/opacity/filter where possible and avoid layout reflow. Long effects have a bounded number of animated units and duration.

### Non-goals for the first release

- Message-bubble effects, full-screen effects, confetti screens, balloons, or fireworks.
- Audio or haptics.
- Per-effect JavaScript, canvas, WebGL, or network-loaded assets.
- Persisting effects in a vault folder or watching external effect files.
- A global animation-speed or roll-speed setting.
- Highlight-only functionality; native Obsidian handles that.
- Editing source through a selection toolbar in Reading view.
- Support in Obsidian Publish or external Markdown renderers beyond readable fallback text.

## 2. Implementation plan

### Development loop

Local test vault path is configured through the gitignored `.env.local` (`OBSIDIAN_VAULT`). The community Hot Reload plugin is installed there.

Setup:

1. Build plugin output into a gitignored `dist/` directory.
2. Store the local vault path in a gitignored local configuration file so no personal path is committed.
3. Link `<vault>/.obsidian/plugins/<plugin-id>` to this repository's `dist/` as a directory symlink. Hot Reload supports directory symlinks.
4. Enable Hot Reload and Text Effects once in Obsidian.

Daily loop:

1. Run the equivalent of `npm run dev`.
2. The watcher rebuilds on TypeScript, manifest, or built-in effect-definition changes.
3. Output is written directly to `dist/`: `main.js`, `manifest.json`, `styles.css`, and a development-only `.hotreload` marker.
4. Hot Reload detects the symlinked output and reloads the plugin after its debounce (about 0.75 s).
5. CSS-only effect changes are included in `styles.css`, so they use the same loop.

Guardrails:

- The watcher must never wipe `dist/`, because Obsidian writes installed settings and custom effects to `dist/data.json` through the symlink.
- `.hotreload`, `dist/`, local vault configuration, and `data.json` are excluded from release packaging and version control.
- A release build writes only the distributable plugin files and does not include development markers or local data.
- Add one clearly named demo note/folder to the test vault for exercises. Do not modify existing notes or fixtures without agreement.
- Unit tests and the browser demo are the fast inner loop; Obsidian is needed for adapter and UX verification.

### Phase 0 — Scaffold and prove hot reload

- Set up TypeScript, bundling, manifest, linting, unit-test runner, and browser-demo build.
- Create the link/setup script and watch mode that writes into `dist/`.
- Verify that editing source triggers a successful automatic reload in the test vault, including recovery after a deliberate build error.
- Establish that runtime data through the symlink survives rebuilds.

Exit condition: save-to-Obsidian feedback works with no manual copying or toggling.

### Phase 1 — Portable core and contract spike

- Define the effect schema and bundle format.
- Implement validation and the DOM/CSS contract.
- Implement segmentation with grapheme and word boundaries plus safety fallback for shaping-sensitive scripts.
- Implement the playback coordinator: independent/sequential scheduling, visibility, hidden-pane pause, loop interval, gap, replay, and reduced-motion override.
- Implement one vertical slice, Shake, plus a sparkle-style decorative-slot fixture to prove extensibility.
- Build the static browser demo that mounts effects without Obsidian.
- Run a focused Obsidian spike for Reading DOM and Live Preview decoration behaviour; revise the contract based on real constraints.

Exit condition: Shake runs from the same definition in the browser demo and Obsidian; fragmented Live Preview roots and unit indexing are understood; queue timing is deterministic in tests.

### Phase 2 — Reading view and built-in effect pack

- Implement highlight/token parsing and the Reading-view post-processor.
- Hide effect tokens, remove default highlight styling for effect-only spans, preserve native colour styling, and restore clean text on teardown.
- Implement all eight built-in packs with unit, stagger, and seeded CSS animation suited to the contract.
- Integrate the shared playback coordinator per reading pane.
- Verify copy/selection, links inside effects, tables, lists, callouts, headings, embeds, print, and dark/light themes.
- Wire playback settings to live updates.

Exit condition: all eight effects, both playback modes, both order modes, and reduced motion work in Reading view, including print and custom decorative slots.

### Phase 3 — Live Preview

- Implement a CodeMirror view/state extension driven by Obsidian's Markdown syntax tree and Live Preview state.
- Hide only syntax that is safe to hide when selection is outside the effect; reveal all markup when selection overlaps.
- Apply effect/unit decorations without replacing content or breaking inline formatting.
- Register instances with document positions and update registration across edits and viewport changes.
- Coordinate cursor interruption with queue state and ensure unrelated edits do not restart idle effects unnecessarily.
- Do not decorate in Source mode.

Exit condition: effects render and queue identically in Live Preview, including nested formatting, while editing, undo, links, and cursor movement remain correct.

### Phase 4 — Authoring, library, and persistence

- Add Apply effect picker, Remove effect, and Replay commands with selection-aware editing and undo support.
- Add structured settings and `data.json` persistence for playback and custom definitions.
- Build the custom-effect library, previews, editor, enable/disable, duplicate, and delete.
- Implement bundle import/export, whole-library backup, paste/clipboard flows, file selection, collision handling, and clear validation errors.
- Add CSS scoping/safety validation and managed custom stylesheet injection.
- Verify unsaved preview cannot leak into open notes and failed saves keep the previous installed definition.

Exit condition: a user can create, paste, import, edit, export, disable, and remove a custom effect entirely through the plugin UI on supported platforms.

### Phase 5 — Hardening, documentation, and release

- Browser conformance checks for the DOM contract, sequencing, timing, and custom packs.
- Performance pass for long documents, many queued effects, scrolling, rapid edits, and hidden panes.
- Cross-platform checks: desktop and mobile Obsidian, touch, file pickers, clipboard, and themes.
- Accessibility pass: reduced motion, screen-reader-visible text, copy semantics, keyboard access to commands and library controls, focus handling in dialogs.
- Documentation: syntax, effect picker, playback semantics, writing custom effects, DOM/contract reference, bundle format, validation rules, browser demo, troubleshooting.
- Package release files and confirm no dev markers or local data are shipped.

### Key test matrix

- Syntax: effect only, native colour + effect, colour after token, unknown token, disabled token, malformed markers, multiple spans, inline formatting inside effects, tokens in code/math/links.
- Reading: copy/selection, links, wrapping, tables, lists, callouts, embeds, print/PDF, themes.
- Live Preview: reveal on cursor/selection overlap, typing inside token, undo, scroll-out/in, viewport reuse, large documents, Source mode untouched.
- Playback: once, loop, sequential across independent panes, gap timing, loop timing, visibility skip/re-entry, hidden pane pause, replay reset, reduced motion, live settings changes.
- Extensibility: built-in/custom ID collision, invalid manifest, malformed CSS, unscoped CSS, remote URL rejection, large CSS, imported preview, disabled/deleted definitions, export/import round trip, data persistence across reload.
- Portability: browser demo renders the same built-in and custom packs without Obsidian selectors or globals.

### Primary technical risks

- **Live Preview fragmentation:** CodeMirror marks cannot always create one wrapper around content with inline formatting. The DOM contract must tolerate multiple roots and keep unit sequencing coherent.
- **Native highlight dependence:** the Reading adapter relies on Obsidian 1.14+ highlight rendering and native colour parsing. The target minimum version is Obsidian 1.14; adapter tests must catch DOM changes.
- **Text shaping and wrapping:** unit wrappers can disrupt ligatures or cursive scripts and can affect line wrapping. Grapheme splitting needs script-aware fallback and visual checks.
- **Queue state complexity:** visibility, loops, edits, virtualised editor content, and pane lifecycle interact. The coordinator needs deterministic policy and focused tests rather than ad hoc timers.
- **Custom CSS trust:** scoped validation reduces accidental or malicious styling but is not a security sandbox. Imports are explicit user actions and should be treated like installing CSS snippets.
- **Cross-mode parity:** Reading view and CodeMirror produce different DOM shapes. Shared effect CSS must target the contract, not either renderer's incidental markup.
