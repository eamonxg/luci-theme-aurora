# CLAUDE.md

This file provides guidance to coding agents working on `themes/luci-theme-shadcn` inside the `eamonxg/openwrt-aurora` monorepo (also read root [`../../AGENTS.md`](../../AGENTS.md) for mandatory English commit rules and repo-wide invariants).

Keep this file short. Anything that needs more than a few lines belongs in `.dev/docs/` and is linked from here.

## Commands

Run from repo root (`pnpm --filter luci-theme-shadcn-dev <cmd>`) or from `.dev/`:

```bash
cd .dev/
pnpm setup:router     # One-shot dev setup: .env values + SSH key on the device
pnpm dev              # Vite dev server (proxies LuCI to the router; compiles & auto-syncs *.ut over SSH)
pnpm build            # Clean + check contrast + build production assets & ucode templates + check colors
pnpm clean            # Remove build output only
pnpm check:contrast   # Check muted text tokens meet WCAG AA contrast
pnpm test             # node --test tests/*.test.js (build budgets, palette, router, sidebar)
```

## Layout

**Dual-layer build**: source in `.dev/` (`src/`, `public/`, `ucode-src/`) → OpenWrt-compatible output committed to `htdocs/luci-static/` and `ucode/template/themes/shadcn/*.ut`. Never hand-edit `htdocs/` or compiled `ucode/template/themes/shadcn/*.ut`; edit `.dev/ucode-src/*.ut` and rebuild with `pnpm build`.

Details — output map, load-bearing Terser options, dev-server env, Vite plugins, release workflow: **[.dev/docs/build.md](.dev/docs/build.md)**.

## Rules that bite if ignored

- **100% Native CSS (Zero Tailwind)**: Author pure modern CSS with CSS Nesting, shared `@custom-media` breakpoints (`@media (--md)`, `@media (--max-md)` from `@eamonxg/luci-theme-devkit/css/_media.css`), and flat OKLCH tokens from `@eamonxg/luci-theme-tokens/dist/shadcn/tokens.css`. `@apply`, `@theme`, and `--tw-*` are banned by Stylelint and build integrity gates. Only `reset`, `tokens`, and `base` use `@layer`; `_layout.css`, `components/*`, and `_utilities.css` remain unlayered. → **[.dev/docs/css.md](.dev/docs/css.md)**
- **Page patches**: per-page third-party fixes in `src/media/patches/<page>.css` (+ optional `src/resource/patches/<page>.js`), discovered at render time by `header.ut`, not bundled into `main.css`. **Never use page patches for official LuCI core pages (e.g. `admin/status`) or shared LuCI structures (`.ifacebox`, `.cbi-section`)** — fix them in `src/media/components/`. → **[.dev/docs/patches.md](.dev/docs/patches.md)**
- **Client-side router**: `router-shadcn.js` turns navigation between LuCI **view** pages into same-document swaps via the Navigation API. Read **[.dev/docs/router.md](.dev/docs/router.md)** before touching navigation, teardown, page-scoped patches, `header.ut`'s `<head>`, or `#maincontent`'s scroll. Budget: 18 KiB built.
- **Sidebar, menu & lazy command palette**: `menu-shadcn.js` builds the sidebar chrome and mounts the sync `#cmdk-overlay` input shell; `palette-shadcn.js` is lazy-loaded via `L.require('palette-shadcn')` on first `⌘K` / click. `header.ut` replays a `sessionStorage` cache pre-paint to avoid a flash. → **[.dev/docs/sidebar.md](.dev/docs/sidebar.md)**
- **Mock pages**: snapshots in `.dev/mocks/`, served at `/mocks/`. → **[.dev/docs/mock-pages.md](.dev/docs/mock-pages.md)**

## Key references

- Vite config: `.dev/vite.config.ts` (`defineLuciTheme` from `@eamonxg/luci-theme-devkit/vite/theme`)
- Design tokens: `../../packages/tokens/shadcn/{defaults,spec,structure,index}.js`
- Version: `PKG_VERSION` / `PKG_RELEASE` in `Makefile`
