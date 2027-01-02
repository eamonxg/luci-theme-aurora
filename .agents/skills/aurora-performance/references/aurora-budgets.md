# Performance — Aurora (`v1.5+`) & Shadcn (`v0.7+`) Budgets & Ledger

Methodology lives in `server.md`, `loading.md`, `runtime.md`, and `measuring.md`
alongside this file. Concrete budgets below mirror the mechanical assertions in:

- `themes/luci-theme-aurora/.dev/tests/build-performance.test.js`
- `themes/luci-theme-shadcn/.dev/tests/build-output.test.js`

Always update the test assertion **and** this table together when intentionally
revising a budget.

## Browser & platform floor

- **OpenWrt**: `≥ 23.05` (ucode templates + LuCI JS APIs).
- **Browsers**: Chrome/Edge `120+`, Safari `17.2+`, Firefox `128+` (native CSS
  Nesting, OKLCH, `color-mix()`). Same-document SPA navigation uses the
  Navigation API progressively and falls back cleanly to MPA on older browsers.

## Raw-transfer budgets (identity bytes, stock `uhttpd`)

### `luci-theme-aurora` (`v1.5.0`, pure native CSS)

| Metric | Budget | Pre-refactor (`v1.4.7`) | Notes |
|---|---:|---:|---|
| `aurora/main.css` | **≤ 91,000 B** | 185,363 B | Native CSS + LightningCSS + `--_au-*` AST private-var mangling |
| `aurora/login.css` | **≤ 8,800 B** | 12,318 B | Pruned reachable tokens only; zero unresolvable `var()` |
| `resources/menu-aurora.js` | **≤ 17,500 B** | 22,663 B | `⌘K` palette split out to lazy chunk |
| `resources/palette-aurora.js` | **≤ 8,200 B** | — | Loaded on-demand on first `⌘K` press (`L.require`) |
| `resources/router-aurora.js` | **≤ 18,432 B** (18 KiB) | 15,771 B | Shared `@eamonxg/luci-theme-devkit` SPA router + prewarm |
| `aurora/images/logo.svg` | **≤ 6,000 B** | 15,057 B | Compact vector mark |
| Admin cold-load (`main + menu + router + logo`) | **≤ 132,000 B** | 255,151 B | Zero bundled `.woff2` fonts (system UI stack by default) |
| Login cold-load (`login + logo`) | **≤ 14,500 B** | 41,637 B | First-paint native HTML form; skips login i18n CGI |
| Total installed (`htdocs + ucode + root`) | **≤ 204,000 B** | 375,705 B | Compiled `.apk` release: `60.7 KiB` (`−66.4%` vs `v1.4.0`) |
| Unique SVG data URLs in `main.css` | **≤ 13,000 B** | ≤ 17,000 B | Zero duplicate `data:image/svg+xml` payloads |

### `luci-theme-shadcn` (`v0.7.0`, pure native CSS)

| Metric | Budget | Pre-refactor (`v0.6.2`) | Notes |
|---|---:|---:|---|
| `shadcn/main.css` | **≤ 60,500 B** | 130,197 B | Native CSS + `--_sh-*` AST private-var mangling |
| `shadcn/login.css` | **≤ 7,800 B** | 10,521 B | Pruned tokens; zero `login-bg.jpeg` reference |
| `resources/login-globe-shadcn.js` | **≤ 17,500 B** | — | Interactive 3D dotted globe replacing `184 KB` JPEG |
| `menu-shadcn.js + sidebar-shadcn.js` | **≤ 15,000 B** | 21,966 B | `⌘K` palette extracted to lazy chunk |
| `resources/palette-shadcn.js` | **≤ 8,500 B** | — | Lazy-loaded on first `⌘K` invocation |
| `resources/router-shadcn.js` | **≤ 18,432 B** (18 KiB) | 15,771 B | Shared devkit SPA router |
| Admin cold-load (`main + menu + router + sidebar`) | **≤ 93,000 B** | 218,190 B | Zero bundled Inter `.woff2` files |
| Total installed (`htdocs + ucode + root`) | **≤ 170,000 B** | 657,385 B | Compiled `.apk` release: `57.4 KiB` (`−88.8%` vs `v0.6.0`) |

## Major landed optimizations (v1.5 / v0.7 / v1.3)

- **100% Tailwind CSS removal**: Rewrote all theme stylesheets in pure native
  modern CSS (`oklch()`, `color-mix()`, native CSS Nesting, `@custom-media`)
  compiled via LightningCSS with AST mangling of closed private `--_au-*` /
  `--_sh-*` properties (`−50%` to `−55%` core CSS bytes; `−29%` to `−33%` browser
  style+layout CPU at 4× mobile throttle).
- **Zero bundled webfonts & static wallpapers**: Default to crisp system UI
  fonts (optional on-demand webfonts in `luci-app-aurora-config`); dropped Lato
  (`.woff2`), 7 Inter `.woff2` files (`213.5 KiB`), and `login-bg.jpeg`
  (`179.8 KiB`), cutting login Chrome Renderer RSS by up to `17 MiB`.
- **Lazy `⌘K` command palette**: Keep shell creation + `input.focus()`
  synchronously inside the click/keydown gesture (iOS Safari keyboard support),
  deferring fuzzy matcher & list rendering to `palette-{aurora,shadcn}.js`.
- **Parallel menu + router boot & 2-stage hover prewarm**: Shared
  `packages/devkit/runtime/router.js` cuts page-switch latency `4.5×–5.3×` on
  ARM routers (`IPQ60xx`, `MT7981`) and router daemon CPU by `72%–74%` (`x86
  N100` `/proc`, `540 ms → 140–150 ms`), holding steady at `~3.0 MiB` JS heap
  with zero leaks over 30 switches.
- **Zero-dep OKLCH token engine (`packages/tokens`)**: Replaced `colorjs.io`
  (`66 KiB`) in `luci-app-aurora-config`, cutting color-engine script CPU by
  `93.8%` (`2.08 → 0.13 ms`) and JS heap by `27.1%`.
- **POSIX ERE ucode template guard**: Automated regression test ensures all
  `.ut` template regexes stay musl `regcomp` compatible.

## Accepted exceptions

- **`.cbi-progressbar > div` width transition**: LuCI core sets inline `width`
  on the inner bar; kept as an unlayered top-level rule (also required by
  `luci-app-qmodem-next` `sheet.cssRules` probes).
- **Per-request `fs.lsdir()` in `header.ut`**: Single directory read during
  dynamic template render enabling drop-in third-party `patches/` discovery.
- **No gzip on stock `uhttpd`**: Keep budgets and micro-benchmarks in raw
  identity bytes unless live target headers verify compression negotiation.
