<p align="right"><strong>English</strong> · <a href="README_zh.md">简体中文</a></p>

<br>

<p align="center">
  <a href="https://openwrt.eamonxg.fun">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/logo-lockup-dark.svg">
      <img src=".github/assets/logo-lockup-light.svg" width="340" alt="Aurora">
    </picture>
  </a>
</p>

<p align="center">
  🍃&nbsp;<strong>Lightweight.</strong> &nbsp;⚡&nbsp;<strong>Fast.</strong> &nbsp;🦢&nbsp;<strong>Elegant.</strong> &nbsp;💡&nbsp;<strong>Intuitive.</strong><br>
  Modern LuCI themes and practical apps for OpenWrt, crafted by Aurora in one monorepo.
</p>

<div align="center">
  <a href="https://openwrt.org"><img alt="OpenWrt" src="https://img.shields.io/badge/OpenWrt-%E2%89%A523.05-00B5E2?logo=openwrt&logoColor=white"></a>
  <a href="https://openwrt.eamonxg.fun"><img alt="Package Feed" src="https://img.shields.io/badge/feed-openwrt.eamonxg.fun-10B981?logo=openwrt&logoColor=white"></a>
  <a href="https://github.com/eamonxg/openwrt-aurora/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/eamonxg/openwrt-aurora/ci.yml?branch=main&logo=githubactions&logoColor=white&label=CI"></a>
  <a href="https://github.com/eamonxg/openwrt-aurora/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/eamonxg/openwrt-aurora/total?logo=github&logoColor=white"></a>
  <a href="#contributors"><img alt="Contributors" src="https://img.shields.io/github/contributors/eamonxg/openwrt-aurora?color=orange&logo=githubsponsors&logoColor=white"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-Apache%202.0-0EA5E9?logo=apache&logoColor=white"></a>
</div>

<br>

## Packages

| Package | Version | Overview |
| :--- | :---: | :--- |
| [**`luci-app-aurora-config`**](applications/luci-app-aurora-config/README.md) | [![app version](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Feamonxg%2Fopenwrt-aurora%2Fmain%2Fapplications%2Fluci-app-aurora-config%2FMakefile&search=PKG_VERSION%3A%3D(%5B0-9.%5D%2B)&replace=v%241&label=app&color=10B981)](https://github.com/eamonxg/openwrt-aurora/releases) | Visual configuration studio, asset manager, and preset store |
| [**`luci-theme-aurora`**](themes/luci-theme-aurora/README.md) | [![theme version](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Feamonxg%2Fopenwrt-aurora%2Fmain%2Fthemes%2Fluci-theme-aurora%2FMakefile&search=PKG_VERSION%3A%3D(%5B0-9.%5D%2B)&replace=v%241&label=theme&color=0EA5E9)](https://github.com/eamonxg/openwrt-aurora/releases) | Customizable modern LuCI theme with multi-layout navigation |
| [**`luci-theme-shadcn`**](themes/luci-theme-shadcn/README.md) | [![theme version](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Feamonxg%2Fopenwrt-aurora%2Fmain%2Fthemes%2Fluci-theme-shadcn%2FMakefile&search=PKG_VERSION%3A%3D(%5B0-9.%5D%2B)&replace=v%241&label=theme&color=52525B)](https://github.com/eamonxg/openwrt-aurora/releases) | Minimalist sidebar LuCI theme built with `shadcn/ui` design language |
| [**`luci-mod-dashboard`**](https://github.com/eamonxg/luci/tree/network-topology/modules/luci-mod-dashboard) | [![feed](https://img.shields.io/badge/mod-openwrt%2Fluci-0EA5E9)](https://openwrt.eamonxg.fun) | Modern LuCI dashboard with live charts & network topology, maintained upstream in [`openwrt/luci`](https://github.com/openwrt/luci/tree/master/modules/luci-mod-dashboard) |

## Built for Speed

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/speed-en-dark.svg">
    <img src=".github/assets/speed-en-light.svg" width="840" alt="How Fast Is It? Real OpenWrt routers vs. default theme">
  </picture>
</p>

- **Instant Page Switching, Zero White Flash** — Clicking a menu item swaps only the content area instead of reloading the entire page (with hover prewarming and automatic fallback on older browsers), cutting data sent over 10 clicks by up to **`90%`**.
- **Type Your Password Immediately** — Renders the login form on the very first paint instead of hiding it behind a slow JavaScript popup (`569 ms → 170–194 ms` on `IPQ60xx`, `670 ms → 97–127 ms` on `MT7981`, `88 ms → 46–48 ms` on `x86 N100`), while keeping the menu rock-steady when you hit `F5`.
- **Tested Across ARM & x86, Quiet in the Background** — Delivers **`4.5×–5.3×` faster switching** (**`10.9×`** on Realtime Graphs) on `Qualcomm IPQ60xx` and `MediaTek MT7981` home routers and **`1.4×–1.6×`** on `Intel x86 N100`, while automatically pausing background polling whenever you switch to another browser tab.

## Lightweight by Design

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/footprint-en-dark.svg">
    <img src=".github/assets/footprint-en-light.svg" width="840" alt="Package, CPU & Memory Impact — GitHub Releases .apk size & client CPU/RAM">
  </picture>
</p>

- **74% Smaller `.apk` Packages, 16 MB Router Friendly** — Replaced bulky Tailwind CSS bundles, bundled webfonts, and heavy color libraries with hand-crafted native CSS and zero-dep engines, shrinking all 3 `.apk` releases combined from `828 KiB` to **`213 KiB` (`−74.3%`; `−88.8%` on `shadcn`, `−66.4%` on `aurora`)** and unpacked flash footprint to **`704 KiB` (`−54.0%`)**, with core stylesheets cut by **`50%–52%`**.
- **Lower CPU & Memory on Both Router and Browser** — Zero-reload switching eliminates repeated CGI renders, cutting router daemon CPU time over 14 view switches by **`88%`** on `IPQ60xx` (`8.61 s → 1.03 s`; `72%–74%` on `x86 N100`); leaner native CSS and zero-dep OKLCH cut mobile-throttled (`4×`) style/layout CPU by **`29%–33%`**, login renderer RSS by up to **`17 MiB`**, and browser JS heap by **`36%`** (`6.09 → 3.89–3.92 MiB`) with zero leaks across 30 consecutive switches.
- **Loads Only What You Use** — Keeps the `⌘K` command search out of initial boot until you press the shortcut, alongside slimmed-down router templates and compacted `rpcd` scripts.

## Quick Start

**Install on OpenWrt** (`≥ 23.05`, `opkg` & `apk`):

```sh
wget -qO- https://openwrt.eamonxg.fun/install.sh | sh
```

**Build with OpenWrt Source Feed** (pre-built assets included — no Node.js required):

```sh
echo 'src-git aurora https://github.com/eamonxg/openwrt-aurora.git' >> feeds.conf.default  # (or feeds.conf if present)
./scripts/feeds update -a
./scripts/feeds install -a -p aurora                  # install all Aurora packages (+ deps), or:
./scripts/feeds install -p aurora <package-name>      # install a single package (+ deps)
```

## Credits

| Area | Upstream Projects & Inspiration |
| :--- | :--- |
| **OpenWrt & LuCI** | [OpenWrt](https://github.com/openwrt/openwrt) · [LuCI](https://github.com/openwrt/luci) ([`bootstrap`](https://github.com/openwrt/luci/tree/master/themes/luci-theme-bootstrap), [`material`](https://github.com/openwrt/luci/tree/master/themes/luci-theme-material), [`footstrap`](https://github.com/openwrt/luci/tree/master/themes/luci-theme-footstrap)) — SDK build foundation, layouts, and client-side routing ideas |
| **Design** | [shadcn/ui](https://github.com/shadcn-ui/ui) · [Apple](https://www.apple.com/) · [Vercel](https://vercel.com/) · [Linear](https://linear.app/) — visual, layout, and color-system inspiration |
| **Icons & Type** | [Tabler Icons](https://tabler.io/icons) · [Lucide](https://github.com/lucide-icons/lucide) · [Fontsource](https://fontsource.org/) · [Geist](https://github.com/vercel/geist-font) · [Shantell Sans](https://github.com/arrowtype/shantell-sans) — icon sets and on-demand webfonts |
| **Toolchain** | [Vite](https://vite.dev/) · [LightningCSS](https://lightningcss.dev/) · [Cloudflare Workers](https://workers.cloudflare.com/) — build pipeline and edge infrastructure |

## Contributors

<p align="center">
  <a href="https://github.com/eamonxg/openwrt-aurora/graphs/contributors">
    <img src=".github/assets/contributors.svg" alt="Contributors">
  </a>
</p>

<br>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/License-Apache%202.0-0EA5E9?logo=apache&logoColor=white"></a>
  <a href="AGENTS.md"><img alt="Contributing Guide" src="https://img.shields.io/badge/Contributing-Guide-10B981?logo=github&logoColor=white"></a>
</p>

<p align="center">
  <sub>Released under the <a href="LICENSE">Apache-2.0 License</a> · Crafted by <a href="https://github.com/eamonxg/openwrt-aurora/graphs/contributors">openwrt-aurora contributors</a>.</sub>
</p>
