<p align="right"><a href="../../README.md">← openwrt-aurora</a> &nbsp;·&nbsp; <strong>English</strong> · <a href="README_zh.md">简体中文</a></p>

<br>

<p align="center">
  <img src="../../docs/assets/aurora/logo/logo-rounded.png" width="76" alt="Aurora Config">
</p>

<h2 align="center">luci-app-aurora-config</h2>

<p align="center">
  <strong>Visual Design Studio &amp; Theme Marketplace for LuCI Theme Aurora.</strong><br>
  Live OKLCH palettes, navigation layouts, typography, brand assets, and one-click theme sharing.
</p>

<div align="center">
  <a href="https://github.com/eamonxg/openwrt-aurora/releases"><img alt="Version" src="https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Feamonxg%2Fopenwrt-aurora%2Fmain%2Fapplications%2Fluci-app-aurora-config%2FMakefile&search=PKG_VERSION%3A%3D(%5B0-9.%5D%2B)&replace=v%241&label=version&color=0EA5E9"></a>
  <a href="https://github.com/eamonxg/openwrt-aurora/releases"><img alt="APK Size" src="https://img.shields.io/badge/apk-95.0%20KiB-10B981"></a>
  <a href="../../themes/luci-theme-aurora/README.md"><img alt="Requires Aurora" src="https://img.shields.io/badge/Aurora-%E2%89%A5v1.5.0-0EA5E9?logo=openwrt&logoColor=white"></a>
</div>

<br>

<div align="center">
  <img src="../../docs/assets/aurora/preview/config/preview-demo.webp" alt="Aurora Config Studio &amp; Marketplace Demo" width="100%">
</div>

## Highlights

| Capability | Overview |
| :--- | :--- |
| **5 Built-in Presets** | Offline-ready complete looks (`Default`, `Monochrome`, `Sage Green`, `Amber Sand`, `Sky Blue`), bundling palette, navigation style, corner radius, spacing, and typography. |
| **Zero-Dep OKLCH Studio** | Self-contained CSS Color 4 OKLCH engine (`15.9 KiB`) with independent Light & Dark source tokens and live 60 fps derived-tone preview. |
| **Multi-Layout & Density** | Switch between **Sidebar**, **Mega Menu**, and **Dropdown** navigation; fine-tune spacing scale, corner radius, and container width with live sliders. |
| **On-Demand Typography** | System UI font stack out of the box, curated checksum-verified webfonts downloaded only on save, or drag-and-drop `.woff2` uploads. |
| **Wallpapers & Branding** | Separate login and main-view backgrounds with frosted-glass blur & scrim sliders, drag-and-drop icon/logo asset library, and generated PWA manifest. |
| **Toolbar & Backup** | Drag-sortable floating shortcut launcher plus zero-SSH configuration export, import, and factory reset (sparse runtime `/etc/config/aurora`). |
| **Theme Marketplace** | Browse, apply, and publish complete themes with bundled fonts, shortcut icons, and wallpapers. |

## Install

Requires **OpenWrt `≥ 23.05`** (`ucode` LuCI) paired with [**`luci-theme-aurora`**](../../themes/luci-theme-aurora/README.md) `≥ v1.5.0`.

```sh
# Recommended: eamonxg package feed (opkg & apk)
wget -qO- https://openwrt.eamonxg.fun/install.sh | sh

# Or install a downloaded GitHub Release asset manually
opkg install /tmp/luci-app-aurora-config_*.ipk
apk add --allow-untrusted /tmp/luci-app-aurora-config-*.apk
```

## Build from Source

Pre-minified assets are committed in `htdocs/` and `root/` — **no Node.js required** in OpenWrt Buildroot or the [SDK](https://openwrt.org/docs/guide-developer/toolchain/using_the_sdk).

```sh
# From your OpenWrt source tree or SDK root (use feeds.conf if present)
echo 'src-git aurora https://github.com/eamonxg/openwrt-aurora.git' >> feeds.conf.default
./scripts/feeds update -a
./scripts/feeds install -p aurora luci-theme-aurora luci-app-aurora-config

# Select in menuconfig: LuCI → 3. Applications → luci-app-aurora-config
make menuconfig
make package/luci-app-aurora-config/compile -j$(nproc) V=s
```

Or pull only the packages into `package/` via sparse checkout (requires `luci` and `packages` feeds updated):

```sh
./scripts/feeds update -a && ./scripts/feeds install luci-base rpcd-mod-ucode
git clone --depth 1 --filter=blob:none --sparse https://github.com/eamonxg/openwrt-aurora.git package/aurora
git -C package/aurora sparse-checkout add themes/luci-theme-aurora applications/luci-app-aurora-config
```

<br>

<p align="center">
  <sub><a href="LICENSE">Apache-2.0 License</a> &nbsp;·&nbsp; <a href="../../README.md#lightweight-by-design">Footprint Benchmarks</a> &nbsp;·&nbsp; <a href="../../README.md">openwrt-aurora</a></sub>
</p>
