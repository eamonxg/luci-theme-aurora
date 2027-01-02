# Build & dev server

**Dual-layer build**: source in `.dev/` → OpenWrt-compatible output committed to `htdocs/luci-static/` and `ucode/template/themes/shadcn/`.

| source                        | output                                                                                                     |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `.dev/src/media/main.css`     | `htdocs/luci-static/shadcn/main.css`                                                                       |
| `.dev/src/media/login.css`    | `htdocs/luci-static/shadcn/login.css`                                                                      |
| `.dev/src/resource/*.js`      | `htdocs/luci-static/resources/*.js` (`menu-shadcn`, `palette-shadcn`, `sidebar-shadcn`, `router-shadcn`)   |
| `.dev/src/media/patches/*`    | `htdocs/luci-static/shadcn/patches/*.css` (see [patches.md](patches.md))                                   |
| `.dev/src/resource/patches/*` | `htdocs/luci-static/shadcn/patches/*.js`                                                                   |
| `.dev/public/shadcn/`         | `htdocs/luci-static/shadcn/` — icons/images copied as-is                                                   |
| `.dev/ucode-src/*.ut`         | `ucode/template/themes/shadcn/*.ut` — ucode-safe whitespace compaction + inline `<script>` Terser minifier |

`htdocs/` and `ucode/template/themes/shadcn/*.ut` are generated outputs checked into git so OpenWrt `src-git` feeds compile firmware with zero Node.js dependency. Rebuild with `pnpm build`.

## Build pipeline (`defineLuciTheme`)

`vite.config.ts` delegates to `defineLuciTheme` from `@eamonxg/luci-theme-devkit/vite/theme`:

1. **`luci-ut-compile`**: compiles `.dev/ucode-src/*.ut` → `ucode/template/themes/shadcn/*.ut`, preserving `{# PKG_VERSION #}` verbatim and double-quoted `"{{ media|resource }}/..."` attributes.
2. **`luciRouter`**: splices `@eamonxg/luci-theme-devkit/router` into `router-shadcn.js`.
3. **`luci-js-compress`**: bundles `@eamonxg/luci-theme-devkit/runtime/*` helper imports via esbuild and minifies each LuCI module with Terser (`compress.directives: false`, `mangle.toplevel: false`, `parse.bare_returns: true`).
4. **`luci-css-optimize`**: runs LightningCSS (`BROWSER_FLOOR`: Chrome ≥ 120, Edge ≥ 120, Firefox ≥ 128, Safari ≥ 17.2), prunes dead custom properties, AST-mangles `--_sh-*` private variables, compacts & hoists duplicate inline SVG data-URIs, and verifies zero Tailwind residue and zero unresolved `var()`.
5. **`luciDev`**: local dev server serving `/luci-static/...`, `/mocks/...`, and SSH `.ut` live sync to `VITE_OPENWRT_HOST`.
