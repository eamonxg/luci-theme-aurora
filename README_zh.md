<p align="right"><a href="README.md">English</a> · <strong>简体中文</strong></p>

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
  🍃&nbsp;<strong>够轻。</strong> ⚡&nbsp;<strong>够快。</strong> 🦢&nbsp;<strong>好看。</strong> 💡&nbsp;<strong>更好用。</strong><br>
  Aurora 面向 OpenWrt 打造的现代主题与实用插件仓库（Monorepo）。
</p>

<div align="center">
  <a href="https://openwrt.org"><img alt="OpenWrt" src="https://img.shields.io/badge/OpenWrt-%E2%89%A523.05-00B5E2?logo=openwrt&logoColor=white"></a>
  <a href="https://openwrt.eamonxg.fun"><img alt="Package Feed" src="https://img.shields.io/badge/feed-openwrt.eamonxg.fun-10B981?logo=openwrt&logoColor=white"></a>
  <a href="https://github.com/eamonxg/openwrt-aurora/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/eamonxg/openwrt-aurora/ci.yml?branch=main&logo=githubactions&logoColor=white&label=CI"></a>
  <a href="https://github.com/eamonxg/openwrt-aurora/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/eamonxg/openwrt-aurora/total?logo=github&logoColor=white"></a>
  <a href="#贡献者"><img alt="Contributors" src="https://img.shields.io/github/contributors/eamonxg/openwrt-aurora?color=orange&logo=githubsponsors&logoColor=white"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-Apache%202.0-0EA5E9?logo=apache&logoColor=white"></a>
</div>

<br>

## 软件包

| 软件包 | 版本 | 简介 |
| :--- | :---: | :--- |
| [**`luci-app-aurora-config`**](applications/luci-app-aurora-config/README_zh.md) | [![app version](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Feamonxg%2Fopenwrt-aurora%2Fmain%2Fapplications%2Fluci-app-aurora-config%2FMakefile&search=PKG_VERSION%3A%3D(%5B0-9.%5D%2B)&replace=v%241&label=app&color=10B981)](https://github.com/eamonxg/openwrt-aurora/releases) | 可视化配置工作台、品牌资源管理与在线预设商店 |
| [**`luci-theme-aurora`**](themes/luci-theme-aurora/README_zh.md) | [![theme version](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Feamonxg%2Fopenwrt-aurora%2Fmain%2Fthemes%2Fluci-theme-aurora%2FMakefile&search=PKG_VERSION%3A%3D(%5B0-9.%5D%2B)&replace=v%241&label=theme&color=0EA5E9)](https://github.com/eamonxg/openwrt-aurora/releases) | 支持多导航布局与高可定制特性的现代旗舰 LuCI 主题 |
| [**`luci-theme-shadcn`**](themes/luci-theme-shadcn/README_zh.md) | [![theme version](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Feamonxg%2Fopenwrt-aurora%2Fmain%2Fthemes%2Fluci-theme-shadcn%2FMakefile&search=PKG_VERSION%3A%3D(%5B0-9.%5D%2B)&replace=v%241&label=theme&color=52525B)](https://github.com/eamonxg/openwrt-aurora/releases) | 基于 `shadcn/ui` 设计语言的极简侧边栏 LuCI 主题 |
| [**`luci-mod-dashboard`**](https://github.com/eamonxg/luci/tree/network-topology/modules/luci-mod-dashboard) | [![feed](https://img.shields.io/badge/mod-openwrt%2Fluci-0EA5E9)](https://openwrt.eamonxg.fun) | 在 [`openwrt/luci`](https://github.com/openwrt/luci/tree/master/modules/luci-mod-dashboard) 上游维护的现代 LuCI 仪表盘，含实时图表与网络拓扑 |

## 为速度而生

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/speed-zh-dark.svg">
    <img src=".github/assets/speed-zh-light.svg" width="840" alt="后台操作有多快？真机实测对比 OpenWrt 官方默认主题">
  </picture>
</p>

- **点菜单不闪白屏，切页最高快 5.3 倍** —— 点左侧菜单时只刷新中间内容区、不再整页重刷（鼠标悬停还会提前预热，老浏览器自动兼容），连点 10 次菜单传输的数据量最高省掉 **`90%`**，再也不会每次点击都卡顿闪屏。
- **打开网址就能输密码，刷新不跳动** —— 登录输入框直接随首屏渲染出来，不用像官方默认主题那样苦等脚本加载完再弹窗（`IPQ60xx` 从 `569 ms` 缩到 **`170–194 ms`**，`MT7981` 从 `670 ms` 缩到 **`97–127 ms`**，`x86 N100` 仅 **`46–48 ms`**）；按 `F5` 刷新页面时菜单栏也会瞬间保持原位。
- **ARM 硬路由与 x86 软路由全覆盖，切走自动省电** —— 在高通 `IPQ60xx` 与联发科 `MT7981` 家用硬路由上切页快 **`4.5×–5.3×`**（实时监控页快达 **`10.9 倍`**），在 `Intel x86 N100` 上也能提速 **`1.4×–1.6×`**；切到别的浏览器标签页时会自动暂停后台刷新、不占路由器 CPU。

## 轻量化设计

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/footprint-zh-dark.svg">
    <img src=".github/assets/footprint-zh-light.svg" width="840" alt="包体积瘦身与 CPU / 内存收益 — 对比 GitHub Releases 旧版与新版 .apk 编译包及端侧实测">
  </picture>
</p>

- **编译包直降 74%，16 MB 老路由也能装** —— 彻底去掉旧版体积臃肿的 Tailwind 样式框架、内置大字体与笨重第三方配色库，3 个 `.apk` 编译包合计从 `828 KiB` 缩减到 **`213 KiB`（−74.3%，其中 `shadcn` 降 `88.8%`、`aurora` 降 `66.4%`）**，解压总计仅 **`704 KiB`（−54.0%）**，核心样式文件瘦身 **`50%–52%`**。
- **路由器与浏览器双端更省 CPU 和内存** —— 无刷新切页消除重复 CGI 渲染，连切 14 页路由器核心进程 CPU 累计耗时直降 **`88%`**（`IPQ60xx` 硬路由实测 `8.61 s → 1.03 s`，`x86 N100` 降 `72%–74%`）；精简原生 CSS 与零依赖色彩引擎让移动端 4× 限速下样式与布局 CPU 降 **`29%–33%`**、登录页浏览器内存最多省 **`17 MiB`**，页面 JS 堆降 **`36%`**（`6.09 → 3.89–3.92 MiB`）且连续切页 30 次平稳无泄漏。
- **用到才加载，开机更轻快** —— 把 `⌘K` 全局搜索面板拆成按需加载，不按快捷键就不占首屏加载时间，同时精简了后台模板和 `rpcd` 配置脚本。

## 快速开始

**路由器一键安装**（OpenWrt `≥ 23.05`，自动适配 `opkg` / `apk`）：

```sh
wget -qO- https://openwrt.eamonxg.fun/install.sh | sh
```

**接入 OpenWrt 源码编译**（已内置生产构建产物，编译主机无需安装 Node.js）：

```sh
echo 'src-git aurora https://github.com/eamonxg/openwrt-aurora.git' >> feeds.conf.default  # （若存在 feeds.conf 则追加至 feeds.conf）
./scripts/feeds update -a
./scripts/feeds install -a -p aurora                  # 全量引入源内所有包（含依赖），或：
./scripts/feeds install -p aurora <包名>              # 仅按需引入单个指定包（含依赖）
```

## 致谢

| 类别 | 上游项目与灵感来源 |
| :--- | :--- |
| **OpenWrt & LuCI** | [OpenWrt](https://github.com/openwrt/openwrt) · [LuCI](https://github.com/openwrt/luci)（[`bootstrap`](https://github.com/openwrt/luci/tree/master/themes/luci-theme-bootstrap)、[`material`](https://github.com/openwrt/luci/tree/master/themes/luci-theme-material)、[`footstrap`](https://github.com/openwrt/luci/tree/master/themes/luci-theme-footstrap)）—— SDK 构建基座、布局模式与客户端无刷新路由思路 |
| **设计灵感** | [shadcn/ui](https://github.com/shadcn-ui/ui) · [Apple](https://www.apple.com/) · [Vercel](https://vercel.com/) · [Linear](https://linear.app/) —— 界面视觉、布局与色彩系统灵感 |
| **图标与字体** | [Tabler Icons](https://tabler.io/icons) · [Lucide](https://github.com/lucide-icons/lucide) · [Fontsource](https://fontsource.org/) · [Geist](https://github.com/vercel/geist-font) · [Shantell Sans](https://github.com/arrowtype/shantell-sans) —— 界面图标集与按需网络字体源 |
| **工具链与托管** | [Vite](https://vite.dev/) · [LightningCSS](https://lightningcss.dev/) · [Cloudflare Workers](https://workers.cloudflare.com/) —— 前端构建管线与边缘服务基础设施 |

## 贡献者

<p align="center">
  <a href="https://github.com/eamonxg/openwrt-aurora/graphs/contributors">
    <img src=".github/assets/contributors.svg" alt="Contributors">
  </a>
</p>

<br>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/License-Apache%202.0-0EA5E9?logo=apache&logoColor=white"></a>
  <a href="AGENTS.md"><img alt="开发与贡献规范" src="https://img.shields.io/badge/Contributing-Guide-10B981?logo=github&logoColor=white"></a>
</p>

<p align="center">
  <sub>基于 <a href="LICENSE">Apache-2.0 协议</a> 开源 · 由 <a href="https://github.com/eamonxg/openwrt-aurora/graphs/contributors">openwrt-aurora 贡献者</a> 共同维护。</sub>
</p>
