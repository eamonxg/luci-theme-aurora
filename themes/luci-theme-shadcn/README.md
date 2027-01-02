<p align="right"><a href="../../README.md">← openwrt-aurora</a> &nbsp;·&nbsp; <strong>English</strong> · <a href="README_zh.md">简体中文</a></p>

<br>

<p align="center">
  <img src="../../docs/assets/shadcn/logo/logo-lockup.png" width="280" alt="Shadcn LuCI Theme">
</p>

<p align="center">
  <strong>Minimalist sidebar OpenWrt LuCI theme crafted with <code>shadcn/ui</code> design language and native CSS.</strong><br>
  Collapsible icon-rail sidebar, zero-reload navigation, lazy <code>⌘K</code> search, and a <code>57.4 KiB</code> footprint.
</p>

<div align="center">
  <a href="https://github.com/eamonxg/openwrt-aurora/releases"><img alt="Version" src="https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Feamonxg%2Fopenwrt-aurora%2Fmain%2Fthemes%2Fluci-theme-shadcn%2FMakefile&search=PKG_VERSION%3A%3D(%5B0-9.%5D%2B)&replace=v%241&label=version&color=52525B"></a>
  <a href="https://github.com/eamonxg/openwrt-aurora/releases"><img alt="APK Size" src="https://img.shields.io/badge/apk-57.4%20KiB-10B981"></a>
  <a href="https://www.google.com/chrome/"><img alt="Chrome" src="https://img.shields.io/badge/Chrome-%E2%89%A5120-4285F4?logo=googlechrome&logoColor=white"></a>
  <a href="https://www.apple.com/safari/"><img alt="Safari" src="https://img.shields.io/badge/Safari-%E2%89%A517.2-000000?logo=safari&logoColor=white"></a>
  <a href="https://www.mozilla.org/firefox/"><img alt="Firefox" src="https://img.shields.io/badge/Firefox-%E2%89%A5128-FF7139?logo=firefoxbrowser&logoColor=white"></a>
</div>

<br>

<div align="center">
  <img src="../../docs/assets/shadcn/preview/preview-demo.webp" alt="Shadcn Theme Demo" width="100%">
</div>

## Highlights

| Capability | Overview |
| :--- | :--- |
| **Collapsible Sidebar** | Accordion navigation with one-click icon-rail collapse, hover flyout popovers, `0 ms` `sessionStorage` state replay on `F5`, and mobile drawer. |
| **Zero-Reload Router** | Native Navigation API view swapping + `65 ms` hover prewarming (`5.1×` faster switches on ARMv8, automatic MPA fallback). |
| **Split-Screen Login** | Frame-1 native HTML login form (`4.7 KiB` `login.css`, 2FA support) paired with a deferred interactive 3D dotted globe. |
| **Command Palette (`⌘K`)** | Instant keyboard filter across pages, sub-tabs, and theme commands — lazy-loaded on first shortcut press (`8.0 KiB`). |
| **`shadcn/ui` OKLCH Tokens** | Crisp zinc & neutral surfaces in Light and Dark modes with flash-free theme restoration on load. |
| **Featherweight Payload** | `57.4 KiB` `.apk` (`162.8 KiB` unpacked, `−88.8%` vs `v0.6.0`) — pure native CSS, system UI typography, zero Tailwind bloat. |

## Preview

<div align="center">
  <img src="../../docs/assets/shadcn/preview/preview.png" alt="Desktop &amp; Mobile Dashboard" width="100%">
</div>

## Install

Requires **OpenWrt `≥ 23.05`** (`ucode` LuCI) and a modern CSS Color 4 / Nesting browser (`Chrome/Edge ≥ 120`, `Safari ≥ 17.2`, `Firefox ≥ 128`).

```sh
# Recommended: eamonxg package feed (opkg & apk)
wget -qO- https://openwrt.eamonxg.fun/install.sh | sh

# Or install a downloaded GitHub Release asset manually
opkg install /tmp/luci-theme-shadcn_*.ipk
apk add --allow-untrusted /tmp/luci-theme-shadcn-*.apk
```

## Build from Source

Pre-minified assets are committed in `htdocs/` and `ucode/` — **no Node.js required** in OpenWrt Buildroot or the [SDK](https://openwrt.org/docs/guide-developer/toolchain/using_the_sdk).

```sh
# From your OpenWrt source tree or SDK root (use feeds.conf if present)
echo 'src-git aurora https://github.com/eamonxg/openwrt-aurora.git' >> feeds.conf.default
./scripts/feeds update -a
./scripts/feeds install -p aurora luci-theme-shadcn

# Select in menuconfig: LuCI → 4. Themes → luci-theme-shadcn
make menuconfig
make package/luci-theme-shadcn/compile -j$(nproc) V=s
```

Or pull only this theme into `package/` via sparse checkout (requires `luci` and `packages` feeds updated):

```sh
./scripts/feeds update -a && ./scripts/feeds install luci-base rpcd-mod-ucode
git clone --depth 1 --filter=blob:none --sparse https://github.com/eamonxg/openwrt-aurora.git package/aurora
git -C package/aurora sparse-checkout add themes/luci-theme-shadcn
```

<br>

<p align="center">
  <sub><a href="LICENSE">Apache-2.0 License</a> &nbsp;·&nbsp; <a href=".dev/docs/build.md">Build &amp; Architecture</a> &nbsp;·&nbsp; <a href=".dev/docs/router.md">SPA Router</a> &nbsp;·&nbsp; <a href="../../README.md#built-for-speed">Benchmarks</a></sub>
</p>
