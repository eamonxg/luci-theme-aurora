# Aurora & Shadcn Theme Contract (Monorepo Invariants)

What every change to `themes/luci-theme-aurora/`, `themes/luci-theme-shadcn/`,
`packages/devkit/`, or `packages/tokens/` must keep intact.

## Monorepo layout

- `themes/luci-theme-{aurora,shadcn}/.dev/src/media/**` → compiled into
  `htdocs/luci-static/{aurora,shadcn}/{main,login}.css` + `patches/*.css`.
- `themes/luci-theme-{aurora,shadcn}/.dev/src/resource/**` → compiled via Terser
  (`compress.directives: false` to keep `'require ...'` LuCI pragmas) into
  `htdocs/luci-static/resources/{menu,palette,router,sidebar}-*.js` +
  `patches/*.js`.
- `themes/luci-theme-{aurora,shadcn}/.dev/ucode-src/**` → compiled into
  `ucode/template/themes/{aurora,shadcn}/{header,footer,sysauth}.ut`.
- `htdocs/` and compiled `ucode/` are committed production outputs (zero Node.js
  on OpenWrt SDK hosts)—never hand-edit them; edit `.dev/` and run
  `corepack pnpm build`.
- Shared engineering libraries live in `packages/devkit` and `packages/tokens`
  linked strictly via `workspace:*`.

## Head & boot order (`header.ut` / `footer.ut`)

1. Inline theme script (`setTheme` / `data-darkmode` before first paint)
2. `main.css` (`[data-luci-shell]`) → matching `patches/<prefix>.css`
   (`[data-luci-patch]`) → `patches/<prefix>.js` (`defer`)
3. Icons / PWA manifest → `dispatched.css` (`[data-luci-node-css]`) → `{{ css }}`
   → sparse UCI token overrides
4. `admin/translations/<lang>` (sync, gated on `!blank_page` so login skips the
   i18n CGI) → `cbi.js` (sync; defines `_()`, must stay synchronous)
5. Footer boots `menu-{theme}` and `router-{theme}` **in parallel**
   (`L.require('menu-...'); if (window.navigation) L.require('router-...');`),
   reusing `ui.menu.load()`'s in-flight promise deduplication.
6. `palette-{aurora,shadcn}.js` is **never** loaded on initial boot—it is
   lazy-loaded via `L.require('palette-...')` on the first `⌘K` invocation while
   keeping `#cmdk-panel` creation and `input.focus()` synchronous inside the
   gesture (required for iOS Safari keyboard opening).

## ucode template invariants

- Compiled `ucode/template/themes/*/*.ut` must preserve `{# PKG_VERSION #}`
  verbatim and double-quoted `"{{ media }}/..."` / `"{{ resource }}/..."` URLs
  for OpenWrt `luci.mk` `SubstituteVersion`.
- All regexes in `.ut` templates must use **POSIX ERE only** (musl `regcomp`
  compatible—no `(?...)`, `\xHH`, `\s/\d/\w`, or non-greedy `*?`/`+?`;
  enforced by `themes/luci-theme-aurora/.dev/tests/build-performance.test.js`).

## CSS architecture & cascade invariants

- **Zero Tailwind CSS**: Pure native modern CSS (`oklch()`, `color-mix()`,
  native CSS Nesting, `@custom-media` via LightningCSS). `@apply`, `@theme`, and
  `--tw-*` are banned by Stylelint and build tests.
- **Cascade layer boundary**: Only `@layer reset, tokens, base;` may use CSS
  cascade layers. `_elements.css`, `_layout.css`, `components/*.css`,
  `_utilities.css`, and `patches/*.css` **must remain unlayered** so theme rules
  outrank unlayered third-party LuCI stylesheets (`nlbw.css`, `node.css`) and
  keep `.cbi-progressbar` visible to top-level `sheet.cssRules` probes
  (`luci-app-qmodem-next`).
- **Public CSS variable contract**: Never rename, prune, or mangle public tokens
  (`packages/tokens/dist/aurora/public-tokens.json`) or JS/template-coupled
  custom properties (`--fab-*`, `--mega-menu-*`, `--menu-rows`, `--page-bg*`,
  `--main-bg*`, `--login-bg*`, `--breakpoint-md`). Only closed private
  `--_au-*` / `--_sh-*` custom properties may be AST-mangled.
- **No bundled webfonts**: Default to System UI fonts (`aurora/fonts/` and
  `shadcn/*.woff2` must not exist).

## Router invariants (`packages/devkit/runtime/router.js`)

- `contract()` verifies every `luci-base` surface it requires—missing surfaces
  degrade cleanly to MPA.
- `menu-{theme}.js` must expose `syncRoute()` and `closeSurfaces()`.
- Page JS patches expose `window.luciPatches[stem] = { mount, unmount }`.
- Same-URL navigations, hash changes, forms, downloads, expired sessions, and a
  poisoned `<head>` fall back to full document loads.
- Teardown order: clear poll queue, stop/restart poll, hide poll indicator,
  clear view intervals/listeners, hide modal, close surfaces, unmount patches,
  and clear departed subtrees through `L.dom.content(node, null)` (prevents
  `data-idref` DOM leaks).

## Patches & compat ledger

- Core LuCI views (`admin/status`, `admin/network`, `admin/system`) and shared
  structures belong in `src/media/components/`. Reserve `src/media/patches/`
  strictly for third-party LuCI packages.
- File name = page `data-page` prefix matched on segment boundaries, discovered
  per render by `fs.lsdir()` in `header.ut`.
- Record page-scoped rules in `themes/luci-theme-aurora/.dev/compat/pages/` and
  geometric fixtures in `.dev/compat/fixtures/` (see `luci-dom-compat` skill).

## Verification & budgets

- Full workspace validation from repo root:
  `corepack pnpm build && corepack pnpm lint:css && corepack pnpm test`
- Current tightened byte budgets: see
  `.agents/skills/aurora-performance/references/aurora-budgets.md` (enforced by
  `build-performance.test.js` and `build-output.test.js`).
- Live router & browser benchmarks:
  - Release CPU/RAM/`.apk` suite: `packages/devkit/tools/bench-resources.mjs`
    (`aurora-benchmarks` skill)
  - Dev micro-benchmarks: `.agents/skills/aurora-performance/scripts/`
