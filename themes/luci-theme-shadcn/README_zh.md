<p align="right"><a href="../../README_zh.md">← openwrt-aurora</a> &nbsp;·&nbsp; <a href="README.md">English</a> · <strong>简体中文</strong></p>

<br>

<p align="center">
  <img src="../../docs/assets/shadcn/logo/logo-lockup.png" width="280" alt="Shadcn LuCI Theme">
</p>

<p align="center">
  <strong>基于 <code>shadcn/ui</code> 设计语言与现代原生 CSS 打造的极简侧边栏 OpenWrt LuCI 主题。</strong><br>
  可折叠图标侧栏、同文档无刷新切页、按需懒加载 <code>⌘K</code> 搜索，安装包仅 <code>57.4 KiB</code>。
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
  <img src="../../docs/assets/shadcn/preview/preview-demo.webp" alt="Shadcn 主题演示" width="100%">
</div>

## 核心特性

| 能力模块 | 说明 |
| :--- | :--- |
| **可折叠侧边栏** | 手风琴式子菜单、一键收起为紧凑图标栏并支持悬停浮窗、`F5` 刷新 `0 ms` 原地恢复展开与滚动状态，内置移动端滑出抽屉。 |
| **同文档无刷新路由** | 原生 Navigation API 仅替换内容区 + `65 ms` 悬停预热（ARMv8 硬路由切页快 `5.1 倍`，旧浏览器自动无损回退）。 |
| **分屏极简登录页** | 首帧直出原生 HTML 表单（`4.7 KiB` `login.css`，支持 2FA 二次验证），右侧配按需延后加载的交互式 3D 点阵地球。 |
| **命令面板（`⌘K`）** | 顶栏一键检索全站路由、子标签与主题切换命令，拆分为 `8.0 KiB` 模块仅在首次按下快捷键时加载。 |
| **`shadcn/ui` OKLCH 配色** | 纯净克制的现代中性灰阶层次，内置浅色/深色无缝切换与加载零闪烁恢复。 |
| **羽量级安装包** | `.apk` 仅 `57.4 KiB`（解压 `162.8 KiB`，较 `v0.6.0` 缩减 `88.8%`）——纯现代原生 CSS、系统原生字体栈、零 Tailwind 冗余。 |

## 界面预览

<div align="center">
  <img src="../../docs/assets/shadcn/preview/preview.png" alt="桌面端与移动端概览" width="100%">
</div>

## 安装

需 **OpenWrt `≥ 23.05`**（`ucode` LuCI）及支持原生 CSS Nesting / OKLCH 的现代浏览器（`Chrome/Edge ≥ 120`、`Safari ≥ 17.2`、`Firefox ≥ 128`）。

```sh
# 推荐：通过软件源一键安装（自动适配 opkg / apk）
wget -qO- https://openwrt.eamonxg.fun/install.sh | sh

# 或手动安装从 GitHub Releases 下载的离线包
opkg install /tmp/luci-theme-shadcn_*.ipk
apk add --allow-untrusted /tmp/luci-theme-shadcn-*.apk
```

## 源码编译

生产环境静态资源已预构建并提交至 `htdocs/` 与 `ucode/`，使用 OpenWrt 源码树或 [SDK](https://openwrt.org/docs/guide-developer/toolchain/using_the_sdk) 编译时**无需安装 Node.js**。

```sh
# 在 OpenWrt 源码或 SDK 根目录执行（若存在 feeds.conf 则追加至 feeds.conf）
echo 'src-git aurora https://github.com/eamonxg/openwrt-aurora.git' >> feeds.conf.default
./scripts/feeds update -a
./scripts/feeds install -p aurora luci-theme-shadcn

# 在 menuconfig 中勾选：LuCI → 4. Themes → luci-theme-shadcn
make menuconfig
make package/luci-theme-shadcn/compile -j$(nproc) V=s
```

也可不改 `feeds.conf.default`，仅稀疏检出本主题目录至 `package/`（需先拉取官方 `luci` 等依赖源）：

```sh
./scripts/feeds update -a && ./scripts/feeds install luci-base rpcd-mod-ucode
git clone --depth 1 --filter=blob:none --sparse https://github.com/eamonxg/openwrt-aurora.git package/aurora
git -C package/aurora sparse-checkout add themes/luci-theme-shadcn
```

<br>

<p align="center">
  <sub><a href="LICENSE">Apache-2.0 协议</a> &nbsp;·&nbsp; <a href=".dev/docs/build.md">构建与架构</a> &nbsp;·&nbsp; <a href=".dev/docs/router.md">无刷新路由</a> &nbsp;·&nbsp; <a href="../../README_zh.md#为速度而生">性能基准</a></sub>
</p>
