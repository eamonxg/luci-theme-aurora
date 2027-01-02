<p align="right"><a href="../../README_zh.md">← openwrt-aurora</a> &nbsp;·&nbsp; <a href="README.md">English</a> · <strong>简体中文</strong></p>

<br>

<p align="center">
  <img src="../../docs/assets/aurora/logo/logo-rounded.png" width="76" alt="Aurora Config">
</p>

<h2 align="center">luci-app-aurora-config</h2>

<p align="center">
  <strong>LuCI Theme Aurora 的可视化设计工作台与在线主题商店。</strong><br>
  实时 OKLCH 配色、多导航布局、字体排版、品牌资源管理与整套主题一键分享。
</p>

<div align="center">
  <a href="https://github.com/eamonxg/openwrt-aurora/releases"><img alt="Version" src="https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Feamonxg%2Fopenwrt-aurora%2Fmain%2Fapplications%2Fluci-app-aurora-config%2FMakefile&search=PKG_VERSION%3A%3D(%5B0-9.%5D%2B)&replace=v%241&label=version&color=0EA5E9"></a>
  <a href="https://github.com/eamonxg/openwrt-aurora/releases"><img alt="APK Size" src="https://img.shields.io/badge/apk-95.0%20KiB-10B981"></a>
  <a href="../../themes/luci-theme-aurora/README_zh.md"><img alt="Requires Aurora" src="https://img.shields.io/badge/Aurora-%E2%89%A5v1.5.0-0EA5E9?logo=openwrt&logoColor=white"></a>
</div>

<br>

<div align="center">
  <img src="../../docs/assets/aurora/preview/config/preview-demo.webp" alt="Aurora Config 工作台与主题商店演示" width="100%">
</div>

## 核心特性

| 能力模块 | 说明 |
| :--- | :--- |
| **5 套离线内置预设** | 内置 `Default`、`Monochrome`、`Sage Green`、`Amber Sand`、`Sky Blue` 5 套完整视觉方案，同时涵盖配色、导航形态、圆角、间距与字体。 |
| **零依赖 OKLCH 调色台** | 内置自研 CSS Color 4 OKLCH 引擎（仅 `15.9 KiB`），浅色/深色独立编辑并自动计算派生色，修改即刻 60 fps 实时预览。 |
| **多布局与密度调节** | 一键切换**侧边栏**、**Mega Menu**、**下拉菜单**三种导航；滑块实时微调间距比例、圆角大小与页面内容宽度。 |
| **按需排版与网络字体** | 默认采用零体积系统原生 UI 字体栈；精选网络字体仅在保存时按校验和下载一次，亦支持拖拽上传自定义 `.woff2`。 |
| **壁纸毛玻璃与品牌库** | 登录页与主界面独立设置壁纸、毛玻璃模糊度与遮罩浓度；拖拽管理 Logo、Favicon 与应用图标并自动生成 PWA 清单。 |
| **快捷栏与免 SSH 备份** | 拖拽排序右侧悬浮快捷栏；支持一键导出、导入或重置配置（运行时 `/etc/config/aurora` 稀疏存储）。 |
| **在线主题商店** | 浏览、一键应用或分享整套主题，自定义字体、快捷图标与壁纸随配置打包流转。 |

## 安装

需 **OpenWrt `≥ 23.05`**（`ucode` LuCI），并搭配 [**`luci-theme-aurora`**](../../themes/luci-theme-aurora/README_zh.md) `≥ v1.5.0` 使用。

```sh
# 推荐：通过软件源一键安装（自动适配 opkg / apk）
wget -qO- https://openwrt.eamonxg.fun/install.sh | sh

# 或手动安装从 GitHub Releases 下载的离线包
opkg install /tmp/luci-app-aurora-config_*.ipk
apk add --allow-untrusted /tmp/luci-app-aurora-config-*.apk
```

## 源码编译

生产环境静态资源已预构建并提交至 `htdocs/` 与 `root/`，使用 OpenWrt 源码树或 [SDK](https://openwrt.org/docs/guide-developer/toolchain/using_the_sdk) 编译时**无需安装 Node.js**。

```sh
# 在 OpenWrt 源码或 SDK 根目录执行（若存在 feeds.conf 则追加至 feeds.conf）
echo 'src-git aurora https://github.com/eamonxg/openwrt-aurora.git' >> feeds.conf.default
./scripts/feeds update -a
./scripts/feeds install -p aurora luci-theme-aurora luci-app-aurora-config

# 在 menuconfig 中勾选：LuCI → 3. Applications → luci-app-aurora-config
make menuconfig
make package/luci-app-aurora-config/compile -j$(nproc) V=s
```

也可不改 `feeds.conf.default`，仅稀疏检出目录至 `package/`（需先拉取官方 `luci` 等依赖源）：

```sh
./scripts/feeds update -a && ./scripts/feeds install luci-base rpcd-mod-ucode
git clone --depth 1 --filter=blob:none --sparse https://github.com/eamonxg/openwrt-aurora.git package/aurora
git -C package/aurora sparse-checkout add themes/luci-theme-aurora applications/luci-app-aurora-config
```

<br>

<p align="center">
  <sub><a href="LICENSE">Apache-2.0 协议</a> &nbsp;·&nbsp; <a href="../../README_zh.md#轻量化设计">体积优化基准</a> &nbsp;·&nbsp; <a href="../../README_zh.md">openwrt-aurora</a></sub>
</p>
