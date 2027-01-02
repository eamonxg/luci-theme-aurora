# CLAUDE.md

This file provides guidance to coding agents working on `themes/luci-theme-aurora` inside the `eamonxg/openwrt-aurora` monorepo (also read root [`../../AGENTS.md`](../../AGENTS.md) for mandatory English commit rules and repo-wide invariants).

## Commands

Run from repo root (`pnpm --filter luci-theme-aurora-dev <cmd>`) or from `.dev/`:

```bash
cd .dev/
pnpm setup:router     # Configure .env and push SSH key to router
pnpm dev              # Vite dev server (proxies LuCI + compiles & live-syncs *.ut over SSH)
pnpm build            # Clean + compile production CSS, JS, and ucode templates
pnpm clean            # Clean generated htdocs output
pnpm test             # Run all Node & Headless Chrome CDP tests
```

## Architecture & Key Rules

- **100% Native Modern CSS (Zero Tailwind)**:
  - Author pure CSS with native CSS Nesting, shared `@custom-media` queries (`@media (--max-md)`, `@media (--md)`, `@media (--max-lg)` from `@eamonxg/luci-theme-devkit/css/_media.css`), and flat OKLCH tokens from `@eamonxg/luci-theme-tokens/dist/aurora/tokens.css`.
  - Tailwind CSS (`@apply`, `@theme`, `--tw-*`) is completely removed and banned by Stylelint + `verifyCssOutput`.
  - `main.css` uses `@layer reset, tokens, base;` at the top while keeping `_elements.css`, `_layout.css`, `components/*.css`, and `_utilities.css` **unlayered** so theme rules outrank layered resets, outrank view stylesheets like `nlbw.css`, and keep `.cbi-progressbar` at the top level of `sheet.cssRules` (`luci-app-qmodem-next` compatibility).
  - Private `--_au-*` custom properties (`--_au-s*` reactive spacing steps, `--_au-ico-*` Tabler SVG masks, `--_au-ease-*`) are AST-mangled to short `--_a` identifiers at build time while all 53 public `:root` tokens are preserved in `main.css` for `luci-app-aurora-config` Studio live probing.
- **Zero Bundled Webfonts**:
  - Built-in Lato `.woff2` is removed in v1.5.0; default typography uses the `System UI` stack. Custom Webfont uploads remain supported via `luci-app-aurora-config` (`aurora-font.css` + `preload.txt`, verified on disk by `header.ut` before emitting `<link rel="preload">`).
- **Templates & Lazy Command Palette**:
  - Edit readable ucode templates in `.dev/ucode-src/*.ut`; `pnpm build` compiles them to `ucode/template/themes/aurora/*.ut` while preserving `{# PKG_VERSION #}` and double-quoted `"{{ media|resource }}/..."` URLs.
  - `menu-aurora.js` mounts the lightweight `#cmdk-panel` input shell synchronously on `⌘K` / click and lazy-loads `palette-aurora.js` via `L.require('palette-aurora')`.
- **Core LuCI vs. Page Patches**:
  - Core LuCI views and shared structures (`.cbi-section`, `.ifacebox`, `.table`, `.syslog-view`) belong in `src/media/components/`. Reserve `src/media/patches/` strictly for third-party LuCI app compatibility.
