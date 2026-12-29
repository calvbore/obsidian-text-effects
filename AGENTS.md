# AGENTS.md

## Repo and commands

- `PLAN.md` is the agreed product outline and architecture. Read it before changing behaviour or the effect DOM/CSS contract; update it when a product decision changes.
- Commands: `npm test` (Vitest + jsdom), `npm run typecheck`, `npm run build` (plugin to `dist/`, browser demo to `web-dist/`), `npm run release` (same without the dev `.hotreload` marker), `npm run dev` (watch build), and `npm run link` (one-time vault symlink). Run `npm run typecheck && npm test` before handing off changes.
- `src/core/` and `src/effects/` are the portable browser core and must never import Obsidian or CodeMirror. Obsidian syntax, editor, settings, and persistence code lives in `src/obsidian/`.
- Built-in effect CSS is plain CSS in `src/effects/packs/`; it is imported as text for runtime and concatenated into `styles.css` by `scripts/build.mjs`. `src/styles/contract.css` is shared with the browser demo; `src/styles/plugin.css` is Obsidian-only. `web/` is the standalone demo.

## Locked decisions that are easy to break

- Notes are never rewritten to render an effect. Source mode stays raw; rendering happens only in Reading view and Live Preview, with syntax revealed while editing.
- Syntax is `=={effect}text==`; effect-only spans have no highlight background. Native colour may precede the token (`==🟡{effect}text==`) and restores the highlight. Never use 🔴 🟠 🟡 🟢 🔵 🟣 as effect IDs.
- Effects return text to its normal resting state. Playback settings are Repeat (Once/Loop), loop interval (2 s), Across separate effects (Together/One after another), and gap (0.25 s). Duration and unit stagger belong to effect definitions; there is no global speed/roll-speed setting.
- Sequential playback is per pane in document order, only for visible effects. Gap runs between effects; loop interval runs after the queue drains. Reduced motion disables animation and looping.
- Custom effects are CSS-only, stored in plugin `data.json`, with no vault effects folder or external file watcher. Effect CSS must not use infinite animations; the coordinator owns looping and uses Web Animations API end times when available.
- Custom CSS is validated by `src/core/validate.ts`: selectors must start under `.te-effect`, keyframes must start with `te-<id>`, and remote assets, `@import`, and infinite animations are rejected. Keyframe and `data-effect` names must be rewritten when copying/importing under a new ID; use `rewriteEffectCssForNewId`.
- Target Obsidian 1.14+. Native reading-view highlights expose `data-highlight="<colour>"` for coloured marks; plain highlights must not receive that assumption.
- Live Preview uses CodeMirror decorations, never opaque content widgets. One logical effect may have multiple decoration roots/fragments; unit indexes stay global across them. `refreshEffectsEffect` forces rebinding when definitions change.
- Native colour must be inserted before the effect token. The Reading adapter removes the token from a clone and keeps the original nodes for unload cleanup; do not mutate notes or discard that restore path.

## Local development loop

- Local test vault is configured through the gitignored `.env.local` (`OBSIDIAN_VAULT=<path>`). Hot Reload is installed there. `.obsidian/plugins/text-effects` is a symlink to this repo's `dist/`.
- `npm run dev` writes `main.js`, `manifest.json`, `styles.css`, and `.hotreload` into `dist/`; Hot Reload reloads after its debounce. Runtime settings/custom effects arrive in `dist/data.json` through the symlink, so never clean or recreate `dist/` during dev and never commit it. Use `npm run release` only when producing distributable files without `.hotreload`.
- `Text Effects Demo.md` is the dedicated demo note in the test vault. Do not modify existing vault notes or fixtures.
- Unit tests and the browser demo are the fast inner loop; Obsidian is required for real adapter checks. The browser demo can be served from `web-dist/` with any static server.

## Releases

- Keep `manifest.json`, `package.json`, and the new `versions.json` entry on the same `x.y.z` version. Run `npm run typecheck && npm test && npm run release`, commit, and push `main`.
- Create and push tag `x.y.z` (no `v` prefix), then create a **published** GitHub release for it with assets `dist/main.js`, `dist/manifest.json`, and `dist/styles.css`. A tag alone is not enough; BRAT requires the published release and assets.
- BRAT install slug: `calvbore/obsidian-text-effects`.
