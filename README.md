# Text Effects for Obsidian

iMessage-style inline text effects for Obsidian 1.14+, rendered in Reading view and Live Preview while leaving Source mode untouched.

## Installation

**Via [BRAT](https://github.com/TfTHacker/obsidian42-brat):** install and enable BRAT, run **BRAT: Add Beta Plugin**, and enter `calvbore/obsidian-text-effects`.

**Manual:** download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/calvbore/obsidian-text-effects/releases) into `<vault>/.obsidian/plugins/text-effects/`, then enable Text Effects in Obsidian's community plugins settings. Requires Obsidian 1.14 or later.

## Usage

Write an effect inside a Markdown highlight:

```md
=={shake}Watch out!==
```

Effect-only spans do not show a highlight background. To combine an effect with a native Obsidian highlight colour, put the colour emoji first:

```md
==🟡{ripple}Make some waves==
```

Built-in effects: `big`, `small`, `shake`, `nod`, `explode`, `ripple`, `bloom`, `jitter`. Unknown tokens stay literal. In Reading view tokens are hidden; in Live Preview they are revealed while the cursor is inside the effect.

The **Apply text effect…** command opens a picker and applies an effect to the current highlight or selection. Other commands remove an effect or replay effects in the active pane.

## Playback settings

- **Repeat effects:** Once or Loop. Default: Once.
- **Time between loops:** default 2 seconds.
- **Across separate effects:** Together or One after another. Default: Together, queued per pane in document order.
- **Gap between effects:** default 0.25 seconds.

Duration and word/letter stagger belong to each effect. Reduced-motion preferences disable animation and looping.

## Custom effects

Open **Settings → Text Effects → Effects** to create, duplicate, edit, import, export, enable, disable, and delete custom effects. Custom effects live in the plugin's `data.json`; there is no vault folder to manage.

A custom effect is CSS-only. Its rules must be scoped beneath `.te-effect`, keyframes must start with `te-<id>`, and remote assets, `@import`, and infinite animations are rejected. The core generates `.te-unit` elements with CSS variables such as `--te-index`, `--te-count`, `--te-duration`, `--te-stagger`, `--te-delay`, `--te-x`, `--te-y`, `--te-rot`, and `--te-seed`. Optional decoration slots receive `--te-sx`, `--te-sy`, `--te-srot`, `--te-sscale`, and `--te-sdelay`.

Single effects can be exported/imported as a portable bundle; the whole custom library can also be exported as a backup. See `PLAN.md` for the full contract and product outline.

## Releasing

1. Ensure `manifest.json`, `package.json`, and `versions.json` agree on the new `x.y.z` version.
2. Run `npm run typecheck && npm test && npm run release`.
3. Commit and push `main`, then create and push tag `x.y.z` (no `v` prefix).
4. Create a **published** GitHub release for that tag and attach `dist/main.js`, `dist/manifest.json`, and `dist/styles.css`. BRAT can then install from `calvbore/obsidian-text-effects`.

## Development

Requirements: Node 22+, npm, and Obsidian with the Hot Reload community plugin enabled.

```bash
npm install
npm run link   # one-time: symlink the test-vault plugin folder to ./dist
npm run dev    # watch and rebuild; Hot Reload reloads the plugin automatically
npm test       # unit tests
npm run typecheck
npm run build   # production bundle in ./dist (preserves .hotreload for a running dev loop)
npm run release # same, removing the dev-only .hotreload marker from ./dist
```

`npm run link` reads `OBSIDIAN_VAULT` from `.env.local` (gitignored) or the environment. Builds write directly into `dist/`, which is symlinked into the test vault. Never delete `dist/` during development: Obsidian writes settings and custom effects to `dist/data.json`.

The browser demo is built into `web-dist/` by every build. Serve it with any static server and open `index.html` to exercise the portable core without Obsidian:

```bash
npx serve web-dist
```
