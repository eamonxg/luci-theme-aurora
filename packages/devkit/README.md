# @eamonxg/luci-theme-devkit

Shared build pipeline and client runtime mechanisms for the [**openwrt-aurora**](../../README.md) monorepo — consumed internally via `pnpm` workspace links (`workspace:*`) by [`luci-theme-aurora`](../../themes/luci-theme-aurora/README.md), [`luci-theme-shadcn`](../../themes/luci-theme-shadcn/README.md), and [`luci-app-aurora-config`](../../applications/luci-app-aurora-config/README.md), with zero external repository dependency.

**The mechanism lives here; the visual identity stays in each theme.**

## Layout

```text
build/
  css-optimize.js     LightningCSS bundler + private custom-property mangler (--_au-*/--_sh-*),
                      unused private var pruner, and inline SVG data-URI deduplicator
  ut-compile.js       ucode (.ut) comment stripping & inline <script>/<style> minification
  shell-strip.js      rpcd / POSIX shell comment & whitespace stripper with heredoc safety
  js-bundle.js        esbuild LuCI AMD / ESM bundler wrapper
css/
  _media.css          Shared @custom-media breakpoints & motion/contrast queries
  _reset.css          Minimal modern box-sizing & form inheritance baseline
runtime/
  router.js           Same-document Navigation API SPA router (theme-agnostic)
  patches.js          Page-scoped LuCI patch lifecycle loader
  splice.js           Build-time router + patches splicer
  palette-core.js     Shared fuzzy matcher, highlight range splitter & keyboard controller for ⌘K
  log-parser.js       Shared syslog / kernel log parser
vite/
  define-luci-theme.js  Unified Vite dev-proxy & production build preset for LuCI themes
  router.js             luciRouter({ name }) Vite plugin
```

## The Router's Theme Contract

| The theme provides | Where |
| --- | --- |
| `data-luci-shell` on every stylesheet its header renders | `header.ut` |
| `data-luci-node-css` on the `dispatched.css` link | `header.ut` |
| `data-luci-patch` on patch `<link>`/`<script>` tags, and `body[data-patches]` listing installed patch files | `header.ut` |
| `body[data-asset-version]` (`{# PKG_VERSION #}`) so links added by the router carry `?v=` | `header.ut` |
| `#maincontent` (`tabindex="-1"`), `#tabmenu`, and the region between `#tabmenu` and a trailing `<footer>` child | `header.ut` / `footer.ut` |
| Styles for `#luci-nav-progress`, `#luci-nav-status`, `.view-staging`, `#view.view-leaving` | Theme CSS |
| `L.require('router-<name>')` from `footer.ut` when `window.navigation` exists | `footer.ut` |
| A menu module `menu-<theme>` exposing optional `syncRoute()` and `closeSurfaces()` | `menu-<name>.js` |
| JS patches registering `window.luciPatches[stem] = { mount, unmount }` | `patches/*.js` |

See [`docs/router.md`](docs/router.md) for full architecture, invariants, and measurements.
