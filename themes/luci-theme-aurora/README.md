<p align="right"><a href="../../README.md">← openwrt-aurora</a> &nbsp;·&nbsp; <strong>English</strong> · <a href="README_zh.md">简体中文</a></p>

<br>

<p align="center">
  <img src="../../docs/assets/aurora/logo/logo-lockup.png" width="280" alt="Aurora Theme">
</p>

<p align="center">
  <strong>Customizable flagship OpenWrt LuCI theme built with native CSS and OKLCH tokens.</strong><br>
  Multi-layout navigation, zero-reload page switching, frosted-glass surfaces, and full studio control.
</p>

<div align="center">
  <a href="https://github.com/eamonxg/openwrt-aurora/releases"><img alt="Version" src="https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Feamonxg%2Fopenwrt-aurora%2Fmain%2Fthemes%2Fluci-theme-aurora%2FMakefile&search=PKG_VERSION%3A%3D(%5B0-9.%5D%2B)&replace=v%241&label=version&color=0EA5E9"></a>
  <a href="https://github.com/eamonxg/openwrt-aurora/releases"><img alt="APK Size" src="https://img.shields.io/badge/apk-60.7%20KiB-10B981"></a>
  <a href="https://www.google.com/chrome/"><img alt="Chrome" src="https://img.shields.io/badge/Chrome-%E2%89%A5120-4285F4?logo=googlechrome&logoColor=white"></a>
  <a href="https://www.apple.com/safari/"><img alt="Safari" src="https://img.shields.io/badge/Safari-%E2%89%A517.2-000000?logo=safari&logoColor=white"></a>
  <a href="https://www.mozilla.org/firefox/"><img alt="Firefox" src="https://img.shields.io/badge/Firefox-%E2%89%A5128-FF7139?logo=firefoxbrowser&logoColor=white"></a>
</div>

<br>

<div align="center">
  <img src="../../docs/assets/aurora/preview/theme/preview-demo.webp" alt="Aurora Theme Demo" width="100%">
</div>

## Highlights

| Capability | Overview |
| :--- | :--- |
| **3 Navigation Layouts** | Switch between **Sidebar**, **Mega Menu**, and **Dropdown** navigation via [`luci-app-aurora-config`](../../applications/luci-app-aurora-config/README.md). |
| **Zero-Reload Router** | Native Navigation API content swapping + `65 ms` hover prewarming (~`5×` faster switches on ARMv8, automatic MPA fallback). |
| **First-Paint Login** | Dedicated `login.css`, silky aurora curtain backdrop, and native HTML form ready on frame 1 (`46 ms` on x86 N100, `127–194 ms` on ARMv8), skipping login i18n CGI. |
| **Command Palette (`⌘K`)** | Fuzzy search across all LuCI routes, sub-tabs, and theme modes — split into a `7.5 KiB` chunk loaded only on first invocation. |
| **Auto / Light / Dark** | Perceptual CSS Color 4 OKLCH token architecture with instant flash-free mode switching and custom login/main wallpapers. |
| **Mobile, Toolbar & PWA** | Responsive touch drawer, full-screen mobile `⌘K`, configurable floating shortcut launcher, and installable Web App Manifest. |
| **100% Native CSS** | `60.7 KiB` `.apk` (`195.1 KiB` unpacked) — native CSS Nesting & `@custom-media`, zero Tailwind runtime, zero bundled webfonts. |

## Preview

<div align="center">
  <img src="../../docs/assets/aurora/preview/theme/multi-device-showcase.png" alt="Multi-Device Showcase" width="100%">
</div>

<p align="center">
  <img src="../../docs/assets/aurora/preview/theme/dark-light-preview.png" alt="Dark and Light Preview" width="49%">
  <img src="../../docs/assets/aurora/preview/theme/mobile-preview.png" alt="Mobile Preview" width="49%">
</p>

## Install

Requires **OpenWrt `≥ 23.05`** (`ucode` LuCI) and a modern CSS Color 4 / Nesting browser (`Chrome/Edge ≥ 120`, `Safari ≥ 17.2`, `Firefox ≥ 128`). Pair with [**`luci-app-aurora-config`**](../../applications/luci-app-aurora-config/README.md) for visual customization and the Theme Marketplace.

```sh
# Recommended: eamonxg package feed (opkg & apk)
wget -qO- https://openwrt.eamonxg.fun/install.sh | sh

# Or install a downloaded GitHub Release asset manually
opkg install /tmp/luci-theme-aurora_*.ipk
apk add --allow-untrusted /tmp/luci-theme-aurora-*.apk
```

## Build from Source

Pre-minified assets are committed in `htdocs/` and `ucode/` — **no Node.js required** in OpenWrt Buildroot or the [SDK](https://openwrt.org/docs/guide-developer/toolchain/using_the_sdk).

```sh
# From your OpenWrt source tree or SDK root (use feeds.conf if present)
echo 'src-git aurora https://github.com/eamonxg/openwrt-aurora.git' >> feeds.conf.default
./scripts/feeds update -a
./scripts/feeds install -p aurora luci-theme-aurora

# Select in menuconfig: LuCI → 4. Themes → luci-theme-aurora
make menuconfig
make package/luci-theme-aurora/compile -j$(nproc) V=s
```

Or pull only this theme into `package/` via sparse checkout (requires `luci` and `packages` feeds updated):

```sh
./scripts/feeds update -a && ./scripts/feeds install luci-base rpcd-mod-ucode
git clone --depth 1 --filter=blob:none --sparse https://github.com/eamonxg/openwrt-aurora.git package/aurora
git -C package/aurora sparse-checkout add themes/luci-theme-aurora
```

<br>

<p align="center">
  <sub><a href="LICENSE">Apache-2.0 License</a> &nbsp;·&nbsp; <a href=".dev/docs/DEVELOPMENT.md">Development Guide</a> &nbsp;·&nbsp; <a href=".dev/docs/router.md">SPA Router</a> &nbsp;·&nbsp; <a href="../../README.md#built-for-speed">Benchmarks</a></sub>
</p>
