# CSS conventions

Author pure modern CSS using native CSS Nesting (`&:hover`, `&[disabled]`, `& .child`), shared `@custom-media` breakpoints, and flat OKLCH custom properties. Tailwind CSS (`@apply`, `@theme`, `--tw-*`) is completely prohibited and enforced by root `stylelint.config.mjs` (`stylelint-config-recess-order`) and `verifyCssOutput`.

## Cascade & `@layer` order

`main.css` declares `@layer reset, tokens, base;` at the top:

1. `@eamonxg/luci-theme-devkit/css/_media.css` (`@custom-media` queries)
2. `@eamonxg/luci-theme-devkit/css/_reset.css` (`@layer reset`)
3. `@eamonxg/luci-theme-tokens/dist/shadcn/tokens.css` (`layer(tokens)`)
4. `./_base.css` (`layer(base)`)
5. Unlayered partials in strict cascade order: `_layout.css` → `components/_*.css` → `_utilities.css` → `_shared.css` → `_reduced-motion.css`.

Keep `_layout.css`, `components/*`, and `_utilities.css` **unlayered** so theme rules naturally outrank layered resets/defaults and expose top-level rules (such as `.cbi-progressbar`) to third-party LuCI apps inspecting `sheet.cssRules`.

## Tokens & private variables

- **Token source**: `packages/tokens/shadcn/{defaults,spec,structure,index}.js` in `@eamonxg/luci-theme-tokens`. Run `pnpm --filter @eamonxg/luci-theme-tokens build` after editing tokens.
- **Flat OKLCH**: All color and baked-alpha tokens compile to static `oklch()` literals; runtime token-based `color-mix()` and relative `oklch(from …)` are rejected by `scripts/check-built-css.js`.
- **Private `--_sh-*` variables**: Theme-internal repeated values (`--_sh-tr`, `--_sh-tr2`, `--_sh-lh`) use the `--_sh-` prefix and are AST-mangled to short `--_a` identifiers by LightningCSS while public tokens remain untouched.
- **`login.css`**: Separate Vite build entry for `sysauth.ut`; unreferenced admin-only tokens are automatically pruned at build time.

## Dark mode & responsive breakpoints

- Dark mode overrides live under `[data-darkmode="true"]`, set synchronously before first paint by `header.ut` (`localStorage['shadcn.theme']`).
- Use `@media (--max-md)` (`width < 48rem`) and `@media (--md)` (`width >= 48rem`) instead of ad-hoc pixel media queries.

## Icons, two sources

- `.dev/src/assets/icons/` (Lucide SVGs) are referenced from CSS via `@assets/icons/*.svg` as `mask-image`/`mask` (`currentColor`), compacted and deduplicated by `compactSvgDataUris`.
- `.dev/public/shadcn/icons/` are SVGs referenced directly via `<img>`/JS (`menu-shadcn.js`, `sidebar-shadcn.js`, `header.ut`, `sysauth.ut`) and copied to `htdocs/luci-static/shadcn/icons/`.
