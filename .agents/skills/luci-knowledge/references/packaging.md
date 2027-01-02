# Packaging facts (luci.mk, Makefile, feed)

## luci.mk rewrites at package build (`$LUCI_SRC/luci.mk:287-298`, `SubstituteVersion`)

Applied to every `*.ut` / `*.htm` under the installed template dir:

1. `{# PKG_VERSION #}` → the package version (aurora `header.ut:227` uses it
   for `body[data-asset-version]`; luci-base `header.ut:10` for `luci.js?v=`).
2. Quoted `"{{ media }}…/x.css"` and `"{{ resource }}…/x.js"` links get
   `?v=$(PKG_VERSION)` appended. The regex requires the literal `.css"`/`.js"`
   at the end of the quoted string, so `{{ resource }}/{{ dispatched.css }}`
   is **not** rewritten (same as bootstrap) while
   `{{ media }}/patches/{{ patch }}.css` **is**.

Never judge versioning from the source `.ut`; inspect the installed file or
the live HTML.

## Package Makefiles & Feed Integration

- `PKG_VERSION` / `PKG_RELEASE` (YYYYMMDD) are pinned in each `Makefile`, and
  every `Makefile` includes `$(TOPDIR)/feeds/luci/luci.mk`. Because `luci.mk`
  lives in the `luci` feed, OpenWrt source/SDK users adding `src-git aurora`
  to `feeds.conf.default` (or `feeds.conf` when present) **must** run
  `./scripts/feeds update -a` (not `./scripts/feeds update aurora` alone on a
  fresh checkout) so `feeds/luci/luci.mk` and cross-feed dependency indexes
  (`+luci-base`, `+rpcd-mod-ucode`) exist before `include/scan.mk` indexes
  `feeds/aurora`.
- Both `LUCI_MINIFY_CSS:=0` (on packages shipping `.css`) and
  `LUCI_MINIFY_JS:=0` (on packages shipping `.js`) override `luci.mk`'s
  defaults (`LUCI_MINIFY_CSS?=1`, `LUCI_MINIFY_JS?=1`) so legacy `csstidy`
  (`luci.mk:274-280`) and 2001 `jsmin` (`luci.mk:261-268`) never corrupt
  pre-minified modern CSS (`@layer`, CSS Nesting, `oklch()`/`lab()`,
  `color-mix()`) or ES6+ JavaScript bundles.
- `root/etc/uci-defaults/30_luci-theme-aurora` (and `30_luci-theme-shadcn`)
  register `luci.themes.*` and set `luci.main.mediaurlbase` on fresh installs
  only (`PKG_UPGRADE != 1`).
- OpenWrt build hosts require zero Node.js: `htdocs/` and `ucode/` are the
  committed production outputs of `corepack pnpm build`.
- Floors: OpenWrt `>= 23.05` (`ucode` templates); Chrome/Edge `120+` /
  Safari `17.2+` / Firefox `128+`; the Navigation API is an optional
  progressive enhancement with automatic MPA fallback.
- CI: `.github/workflows/ci.yml` guards feed `SCAN_DEPTH=5` `Makefile`
  boundaries, minifier flags, and `po/` ↔ `cloud/feed/packages.json` locale
  parity; `.github/workflows/release-package.yml` publishes signed `.apk` +
  `.ipk` GitHub Releases on `<package>-v<semver>` tags; and
  `.github/workflows/deploy-feed.yml` builds and deploys the signed
  `openwrt.eamonxg.fun` binary feed.
