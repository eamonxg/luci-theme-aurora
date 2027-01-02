<p align="right"><a href="../../README_zh.md">← openwrt-aurora</a> &nbsp;·&nbsp; <a href="README.md">English</a> · <strong>简体中文</strong></p>

<br>

<p align="center">
  <img src="../../docs/assets/aurora/logo/logo-lockup.png" width="280" alt="Aurora Theme">
</p>

<p align="center">
  <strong>基于现代原生 CSS 与 OKLCH 色彩系统打造的可定制旗舰 OpenWrt LuCI 主题。</strong><br>
  支持三种导航布局、无刷新秒切、壁纸毛玻璃质感与可视化配置工作台。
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
  <img src="../../docs/assets/aurora/preview/theme/preview-demo.webp" alt="Aurora 主题演示" width="100%">
</div>

## 核心特性

| 能力模块 | 说明 |
| :--- | :--- |
| **三种导航布局** | 配合 [`luci-app-aurora-config`](../../applications/luci-app-aurora-config/README_zh.md) 可在**侧边栏**、**Mega Menu** 与**下拉菜单**间自由切换。 |
| **同文档无刷新路由** | 基于原生 Navigation API 仅更新内容区 + `65 ms` 悬停预热（ARMv8 硬路由切页快约 `5 倍`，旧浏览器自动无损回退）。 |
| **首帧直出登录框** | 独立精简 `login.css`、丝绸极光流动背景与原生 HTML 表单首帧直出并跳过登录页语言包 CGI（x86 N100 `46 ms`，ARMv8 `127–194 ms`）。 |
| **命令面板（`⌘K`）** | 全局模糊检索任意 LuCI 页面、子标签与深浅色指令，拆分为 `7.5 KiB` 独立模块仅在首次唤起时按需加载。 |
| **自动 / 浅色 / 深色** | CSS Color 4 OKLCH 感知均匀色彩令牌架构，切换零闪烁，支持登录页与主界面独立自定义壁纸。 |
| **移动端、快捷栏与 PWA** | 触控抽屉导航、移动端全屏 `⌘K`、右侧悬浮快捷栏，内置 Web App Manifest 可安装至主屏幕。 |
| **100% 现代原生 CSS** | `.apk` 仅 `60.7 KiB`（解压 `195.1 KiB`）——原生 CSS Nesting 与 `@custom-media`，零 Tailwind 冗余、零默认内置字体包。 |

## 界面预览

<div align="center">
  <img src="../../docs/assets/aurora/preview/theme/multi-device-showcase.png" alt="多端响应式展示" width="100%">
</div>

<p align="center">
  <img src="../../docs/assets/aurora/preview/theme/dark-light-preview.png" alt="深色与浅色模式预览" width="49%">
  <img src="../../docs/assets/aurora/preview/theme/mobile-preview.png" alt="移动端预览" width="49%">
</p>

## 安装

需 **OpenWrt `≥ 23.05`**（`ucode` LuCI）及支持原生 CSS Nesting / OKLCH 的现代浏览器（`Chrome/Edge ≥ 120`、`Safari ≥ 17.2`、`Firefox ≥ 128`）。推荐同步安装 [**`luci-app-aurora-config`**](../../applications/luci-app-aurora-config/README_zh.md) 解锁可视化定制与主题商店。

```sh
# 推荐：通过软件源一键安装（自动适配 opkg / apk）
wget -qO- https://openwrt.eamonxg.fun/install.sh | sh

# 或手动安装从 GitHub Releases 下载的离线包
opkg install /tmp/luci-theme-aurora_*.ipk
apk add --allow-untrusted /tmp/luci-theme-aurora-*.apk
```

## 源码编译

生产环境静态资源已预构建并提交至 `htdocs/` 与 `ucode/`，使用 OpenWrt 源码树或 [SDK](https://openwrt.org/docs/guide-developer/toolchain/using_the_sdk) 编译时**无需安装 Node.js**。

```sh
# 在 OpenWrt 源码或 SDK 根目录执行（若存在 feeds.conf 则追加至 feeds.conf）
echo 'src-git aurora https://github.com/eamonxg/openwrt-aurora.git' >> feeds.conf.default
./scripts/feeds update -a
./scripts/feeds install -p aurora luci-theme-aurora

# 在 menuconfig 中勾选：LuCI → 4. Themes → luci-theme-aurora
make menuconfig
make package/luci-theme-aurora/compile -j$(nproc) V=s
```

也可不改 `feeds.conf.default`，仅稀疏检出本主题目录至 `package/`（需先拉取官方 `luci` 等依赖源）：

```sh
./scripts/feeds update -a && ./scripts/feeds install luci-base rpcd-mod-ucode
git clone --depth 1 --filter=blob:none --sparse https://github.com/eamonxg/openwrt-aurora.git package/aurora
git -C package/aurora sparse-checkout add themes/luci-theme-aurora
```

<br>

<p align="center">
  <sub><a href="LICENSE">Apache-2.0 协议</a> &nbsp;·&nbsp; <a href=".dev/docs/DEVELOPMENT_zh.md">开发指南</a> &nbsp;·&nbsp; <a href=".dev/docs/router_zh.md">无刷新路由</a> &nbsp;·&nbsp; <a href="../../README_zh.md#为速度而生">性能基准</a></sub>
</p>
