# LuCI 菜单与页面加载性能分析

> 模板精简说明（2026-11-04）：两个主题已移除可选的翻译目录探测，恢复 LuCI 标准翻译请求，保留菜单/router 并行加载和会话缓存隔离。下文设备测量保留为原优化方案的历史记录，包含翻译请求省略逻辑，不能作为精简后版本的完整性能结果。

调查始于 2026-11-03，最后复测于 2026-11-04（新加坡时间）。目标是 Aurora、shadcn 与共享 devkit 一起减少等待、浏览器工作量和路由器负担，而不是只让菜单提前显示。

## 核实范围与版本

| 对象 | 本次核实的版本或身份 | 用途 |
| --- | --- | --- |
| 本地 OpenWrt 设备 | `ipq60xx`，版本标识 `r0-18a969c` | 本轮浏览器与设备测量对象 |
| LuCI 上游 `master` | `8ccc31358ee60316c8553ed9aed5cbcded2c372f`，2026-11-03 20:43:11，新加坡时间 | 固定源码参考；不能据此认定设备安装的 luci-base 与 master 完全相同 |
| footstrap 远程 `main` | `a1711eda02fefe87a12590bae9eaa80c373a4bd9`，`release: 0.14.20`，2026-11-02 16:31:17，新加坡时间 | 已通过 `git ls-remote` 和 `git fetch --no-tags origin main` 确认；本地 HEAD 与远程一致 |
| 本仓库 devkit | `packages/devkit`，本轮工作区实现 | Aurora 和 shadcn 共用的路由、页面补丁与构建插件 |

2026-11-04 00:00 新加坡时间再次通过 `git ls-remote` 核实，LuCI master 与 footstrap main 仍为上述提交；“最新”以本次核实时间为界。

源码证据：

- [固定版本 LuCI 模块加载器与核心运行时](https://github.com/openwrt/luci/blob/8ccc31358ee60316c8553ed9aed5cbcded2c372f/modules/luci-base/htdocs/luci-static/resources/luci.js)。
- [固定版本 LuCI UI / 菜单加载器](https://github.com/openwrt/luci/blob/8ccc31358ee60316c8553ed9aed5cbcded2c372f/modules/luci-base/htdocs/luci-static/resources/ui.js)。
- [固定版本 LuCI dispatcher](https://github.com/openwrt/luci/blob/8ccc31358ee60316c8553ed9aed5cbcded2c372f/modules/luci-base/ucode/dispatcher.uc)。
- [固定版本 footstrap 路由](https://github.com/VizzleTF/luci-theme-footstrap/blob/a1711eda02fefe87a12590bae9eaa80c373a4bd9/luci-theme-footstrap/htdocs/luci-static/resources/fs-router.js)、[菜单入口](https://github.com/VizzleTF/luci-theme-footstrap/blob/a1711eda02fefe87a12590bae9eaa80c373a4bd9/luci-theme-footstrap/htdocs/luci-static/resources/menu-footstrap.js)、[模板 head](https://github.com/VizzleTF/luci-theme-footstrap/blob/a1711eda02fefe87a12590bae9eaa80c373a4bd9/luci-theme-footstrap/ucode/template/themes/footstrap/partials/head.ut)。

本地实现入口：[共享 router](../packages/devkit/runtime/router.js)、[补丁加载器](../packages/devkit/runtime/patches.js)、[路由设计与兼容边界](../packages/devkit/docs/router.md)、[router 测试](../packages/devkit/test/router.test.js)。关联主题位于相邻仓库：[Aurora](../../luci-theme-aurora/)、[shadcn](../../luci-theme-shadcn/)、[footstrap 参考](../../luci-theme-footstrap/)。

## 先区分四种等待

| 场景 | 主要工作 | 需要观察的完成点 |
| --- | --- | --- |
| 冷启动、首次登录 | CGI dispatch、模板、翻译、CSS/JS、LuCI 初始化、菜单、视图 RPC | 菜单可操作；视图真正渲染；关键数据首次可见 |
| 同一会话整页重载 | 仍有 CGI 与脚本执行，但 HTTP / sessionStorage 可以命中 | 同上；区分缓存命中、304 与实际下载 |
| 首次点击某个页面 | 保留页面外壳；加载尚未访问的视图及依赖；页面 RPC、渲染 | 点击到目标视图完成，而非仅 URL 或菜单高亮改变 |
| 已访问页面再次点击 | 已有模块实例；重新运行视图生命周期；必要 RPC 与渲染 | 真实数据可见；不得以旧内容或 spinner 消失过早作终点 |

后台轮询是另一项独立成本：页面无操作时的 RPC 次数、路由器 CPU，以及隐藏标签页是否停止工作。导航变快但产生大量预取和后台请求，仍可能拖慢路由器和其他客户端。

FCP、LCP 适合描述完整文档加载；共享路由的页面切换还需独立的点击到视图完成指标。不能直接把 `DOMContentLoaded` 当成菜单、数据和表单已经可用，也不能把恢复的菜单 HTML 当成可交互菜单。

## LuCI 源码揭示的关键路径

### 首屏不仅在等菜单

LuCI 构造函数并行等待 DOM ready、`ui`、`rpc`、`form` 和 RPC 地址探测，然后 `setupDOM()` 探测系统特性与 preload 模块，最终发出 `luci-loaded`。视图的 `__init__()` 在这个事件之后才执行 `load()` → `render()`。这使得首屏慢可能来自底层初始化、插件 preload 或页面 RPC，不能仅通过缩小菜单文件解决。

证据：[luci.js 2273 行](https://github.com/openwrt/luci/blob/8ccc31358ee60316c8553ed9aed5cbcded2c372f/modules/luci-base/htdocs/luci-static/resources/luci.js#L2273)、[setupDOM 2752 行](https://github.com/openwrt/luci/blob/8ccc31358ee60316c8553ed9aed5cbcded2c372f/modules/luci-base/htdocs/luci-static/resources/luci.js#L2752)、[View 1954 行](https://github.com/openwrt/luci/blob/8ccc31358ee60316c8553ed9aed5cbcded2c372f/modules/luci-base/htdocs/luci-static/resources/luci.js#L1954)。

### 模块请求存在分层发现的瀑布

`L.require()` 先下载一个模块，扫描开头的 `require` 字符串指令，再并行加载发现的依赖；所有依赖就绪后执行模块工厂并构造实例。因此即使每个文件很小，多层依赖在高 RTT 下仍会明显延迟。

`baseclass`、`dom`、`poll`、`request`、`session`、`view` 是 luci.js 内置模块，没有独立文件。`network`、`fs`、`uci`、`form` 等不含点的名称仍是实际模块，不能把“不含点”当作“无需预热”的判断条件。已加载实例和已经在途的 `require()` 被 LuCI 自身缓存；主题无需再执行模块来填充这份缓存。

预热应只获取静态模块文本，并沿真正的依赖声明发现后续静态资源。URL 必须与 loader 完全一致：`base_url + '/' + name.replace(/\./g, '/') + '.js'`，有 `resource_version` 时追加相同的 `?v=`。主题包版本与 luci-base 版本不是同一个值，缓存键不一致会导致重复下载。

证据：[内置模块表 2237 行](https://github.com/openwrt/luci/blob/8ccc31358ee60316c8553ed9aed5cbcded2c372f/modules/luci-base/htdocs/luci-static/resources/luci.js#L2237)、[require 2459 行](https://github.com/openwrt/luci/blob/8ccc31358ee60316c8553ed9aed5cbcded2c372f/modules/luci-base/htdocs/luci-static/resources/luci.js#L2459)。

### 菜单已有会话缓存和在途去重

`ui.menu.load()` 先读取 `session.getLocalData('menu')`，未命中时将请求 Promise 保存在 `this.menu`。后续并发调用会复用同一个 Promise。`L.isObject()` 对 Promise 返回 true，故菜单与 router 并行启动不会因这两个调用而产生两次菜单请求。

原生 session 数据按 session ID 存储；dispatcher 对菜单应用会话 ACL。主题恢复菜单 HTML 时也必须考虑会话、语言、部署版本和退出登录，不能让前一会话的快照被当成当前权限结果。快照只是减少闪动的视觉优化，真实菜单仍来自 LuCI。

证据：[ui.menu.load 4027 行](https://github.com/openwrt/luci/blob/8ccc31358ee60316c8553ed9aed5cbcded2c372f/modules/luci-base/htdocs/luci-static/resources/ui.js#L4027)、[会话存储 1879 行](https://github.com/openwrt/luci/blob/8ccc31358ee60316c8553ed9aed5cbcded2c372f/modules/luci-base/htdocs/luci-static/resources/luci.js#L1879)、[菜单 ACL 436 行](https://github.com/openwrt/luci/blob/8ccc31358ee60316c8553ed9aed5cbcded2c372f/modules/luci-base/ucode/dispatcher.uc#L436)。

### 同文档导航省掉的是整套启动成本

共享 router 保留 LuCI、主题、菜单和浏览器模块状态，在新视图完成后提交内容。收益来自不再重复整个 CGI 文档与运行时初始化，而不是跳过必要的数据读取。仍需正确处理 poll、UCI 状态、视图监听器、CSS、会话过期、只读 ACL、别名和历史导航。

已经加载的视图在重新进入时要创建新的视图实例；第一次 `L.require(view)` 本身就会构造并渲染，不能再构造一次。旧页面的在途 LuCI XHR 没有可直接取消的公开句柄；串行渲染和 generation 检查不能为追求速度而删掉。

## footstrap 的参考价值与边界

| 做法 | 对本仓库的判断 |
| --- | --- |
| 保持外壳、重新实例化视图、串行 staging | 已有同类机制，应改善现有实现并保留兼容门槛 |
| hover / focus / pointerdown 获取模块及依赖 | 值得保留，但需要低优先级、限并发、失败可重试和弱网络约束 |
| idle 预热最多 5 个近期页面 | 可作为后续有预算的实验；必须验证首屏和 RPC 未受干扰 |
| 搜索面板首次交互才加载；Overview 扩展按页加载 | 可借鉴，先确认目标模块是否真在首屏关键路径，再决定拆分 |
| 同步 `cbi.js` 搭配版本键 | 值得验证缓存效果；不能直接加 `defer`，LuCI 会捕获 `cbi_init` |
| 无当前语言 `.lmo` 时省略 translations 请求 | 本轮已实现并测量；目录读取失败、未知语言或存在 catalog 均保留请求 |
| 每次导航重建菜单 | 不必照搬；当前只同步菜单状态的方式减少 DOM 和事件绑定工作 |

footstrap 0.14.20 仍会跳过所有不含点的依赖；其预热失败不清除去重标记，点击还可能等待在途预热最多 5 秒。这些都不是极致优化的最终答案。它的近期页预热也不能成为无预算抓取整棵菜单的理由。

[footstrap 已发布 benchmark](https://github.com/VizzleTF/luci-theme-footstrap/blob/a1711eda02fefe87a12590bae9eaa80c373a4bd9/docs/benchmark.md) 中的 `2.29×` 来自 2026-08-01、footstrap 0.12.0、特定硬件对 bootstrap 的实验，不能作为本次修改、当前版本或这台 ipq60xx 设备的收益。本文不对未测量的修改承诺百分比。

## 本轮实现方向

本轮已完成以下修改：

1. 完整识别静态模块依赖，排除明确的内置模块和已加载模块；兼容压缩指令与注释，使用匹配 LuCI 的缓存 URL。
2. 两阶段意图预热：鼠标进入 view 链接时只获取目标静态源码，停留 65ms 后才沿依赖展开；匹配 `:focus-visible` 的键盘焦点可直接展开。`pointerdown` 只取消待定展开，鼠标引起的普通 focus 不启动新请求；模板 CGI 始终等待 65ms。最多 2 个静态后台下载，5 秒超时释放槽；隐藏标签、导航中、会话过期、节省流量及 2G 不启动新预热。依赖失败或排队项被导航丢弃后增加预热 epoch，下一次意图可经过已缓存的父模块重试缺失依赖，同代循环仍会终止；不会自动无限重试。点击不等待预热队列，已发出的后台请求继续完成或超时。
3. Aurora 与 shadcn 并行启动菜单和共享 router，让它们复用 LuCI 自带的在途请求。菜单恢复检查会话与版本，保持回退到完整加载的能力。
4. 两个 header 在可读翻译目录中确认没有当前语言的 `.lmo` 时输出 `window.TR={};`，省去阻塞 CGI。按文件存在性判断，不能把英文一概当成无翻译；异常情况保留原加载顺序。shadcn 的侧栏品牌与控件先于菜单 RPC 初始化。
5. 参数化模板保留完整加载，避免在 hover 时请求带 query / wildcard 参数的模板；同一模板在不同 pathname 下使用独立 shell 缓存，防止复用错误内容。普通 view 的静态模块预热不受影响。

相关文件：[runtime/router.js](../packages/devkit/runtime/router.js)、[Aurora footer](../../luci-theme-aurora/ucode/template/themes/aurora/footer.ut)、[shadcn footer](../../luci-theme-shadcn/ucode/template/themes/shadcn/footer.ut)、[shadcn 菜单](../../luci-theme-shadcn/.dev/src/resource/menu-shadcn.js)。两个主题的构建输出需要随源码一起更新；本地构建通过不等于设备安装包已经更新。

## 本轮浏览器数据

设备为 `qualcommax/ipq60xx` / `aarch64_cortex-a53`，OpenWrt `r0-18a969c`；实际 LuCI resource version 为 `26.266.57128~f4f91ae-1793714234`。浏览器为 macOS Chrome `156.0.8078.74`，HTTP 局域网，无人为网络限速或 CPU 节流。每个场景各 10 次，before / after 交替顺序，每次新建浏览器上下文，HTTP 缓存和菜单 sessionStorage 都从空开始。

通过本机 loopback HTTP 代理连接真实设备：文档、LuCI 核心、页面模块与 RPC 均来自设备；仅 router 模块用本地 before/after 压缩产物替换，after HTML 将 footer 改为并行启动，并在真实翻译响应确认为空时替换为内联空表。baseline 为 devkit `2ad17df`。这是有真实后端的浏览器集成对比，**不是已部署安装包的端到端基准**：本机提供 router 字节，服务器新增目录探测不计入代理测量；shadcn 控件前移与缓存隔离也不在这些速度数字里。不能直接外推到中文、WAN、手机 CPU 或其他设备。

### 最终版本复测

2026-11-04 00:20 完成，使用最终 17,806 B router（SHA-256 `c18a6f9b…`），before / after 各 10 次。设置 `HOVER_MS=250 REAL_CLICK=1 SETTLE_MS=600`：派发 pointerover、等待 250ms 后再用真实鼠标点击；包含自动化调度在内的实际意图提前量中位数为 before 298.25ms、after 298.05ms，故应理解为约 300ms 的提前量。点击计时不包含这段等待。

首屏入口为 `admin/system/admin`，单位 ms，均为中位数：

| 指标 / 页面 | before | after | 差值 |
| --- | ---: | ---: | ---: |
| HTML TTFB | 120.4 | 118.6 | -1.8ms |
| DOMContentLoaded | 252.5 | 182.7 | -69.8ms |
| 菜单首个链接 DOM | 702.6 | 657.3 | -45.3ms |
| router 就绪标记 | 703.5 | 657.3 | -46.2ms |
| 首个非 spinner 视图节点 | 736.0 | 682.8 | -53.2ms |
| 悬停后 Interfaces 首次导航 | 391.7 | 340.5 | -51.2ms（13.1%） |
| 悬停后 Channel Analysis 首次导航 | 333.3 | 259.0 | -74.3ms（22.3%） |
| 悬停后 System 首次导航 | 456.5 | 434.3 | -22.2ms（4.9%） |

20 次首屏均只有一个菜单请求；menu → router 请求开始间隔中位数从 61.95ms 降到 0。60 次目标导航全部通过同文档和目标 `data-page` 检查，页面错误为 0。这组没有暖页复访。完整数据：[最终版本悬停对照](benchmarks/2026-11-04-aurora-final-hover.json)。

可支持的结论是：首屏等待和有意图提前量的首次导航改善。无停留快速点击、暖页和页面 RPC 仍有升有降，不能宣称所有页面均更快，也没有测出“极致性能”的统一上限。下面保留候选版本与反例，便于追溯为何采用两阶段策略；不可把不同批次的最快数字拼成一组结果。

### 初始候选：250ms 悬停

以下为早期候选记录，单位 ms，中位数：

| 指标 | before | after | 差值 |
| --- | ---: | ---: | ---: |
| HTML TTFB | 118.8 | 118.5 | -0.3 |
| DOMContentLoaded | 254.5 | 176.7 | -77.8 |
| 菜单首个链接 DOM 出现 | 737.3 | 636.4 | -100.9 |
| router 就绪标记出现 | 738.1 | 636.4 | -101.7 |
| 首个非 spinner 视图节点出现 | 782.3 | 669.7 | -112.6 |

首次访问目标页面前，模拟 250ms 菜单停留。下表从触发导航到 `navigation.navigate().finished` 完成计时；250ms 停留本身不计入点击延迟，因此它测的是可被利用的交互提前量，不是凭空消除了网络时间。

| 页面 | before | after | 减少 |
| --- | ---: | ---: | ---: |
| Interfaces | 430.4 | 358.6 | 71.8ms（16.7%） |
| Channel Analysis | 332.4 | 252.2 | 80.2ms（24.1%） |
| System | 450.9 | 406.2 | 44.7ms（9.9%） |

证据比单一耗时更明确：20 次首屏均只有 1 个 `/admin/menu` 请求；after 的 menu/router 请求在同一时刻发起，before 存在串行间隔。Channel Analysis 的 `network.js` 和 `firewall.js` 在 before 点击后仍传输了 48,134 B 与 10,294 B，在 after 点击后都为 `transferSize=0`；资源在停留期间下载，并未执行 view。全部 60 次页面跳转保持同文档、`data-page` 与目标一致，页面脚本错误为 0。

这些 DOM 标记不是 FCP/LCP，也不表示图表后续轮询已经完成。完整原始样本：[250ms 意图预热测量](benchmarks/2026-11-03-aurora-hover.json)。这组数据来自收紧 pointerdown / 鼠标焦点之前的候选版本；其 hover 分支与最终版本相同，但不能把旧候选数据当成最终文件的重新测量。

### 直接点击与暖页的反例

不能只保留预热有效的样本。最初候选仍在 `pointerdown` 立即预热，下面两组对照都使用合成 pointerdown 后调用 Navigation API；暖页为返回起始页后再访问目标页。每种模式、每个页面各 10 次，单位 ms，中位数：

| 场景 | 页面 | 首次 before → after | 暖页 before → after |
| --- | --- | ---: | ---: |
| 无停留、无额外等待 | Interfaces | 387.1 → 397.5 | 176.8 → 216.7 |
| 无停留、无额外等待 | Channel Analysis | 314.8 → 347.6 | 100.8 → 101.3 |
| 无停留、无额外等待 | System | 505.9 → 476.1 | 229.1 → 221.8 |
| 首屏视图出现后另等 600ms | Interfaces | 436.0 → 435.5 | 192.5 → 217.4 |
| 首屏视图出现后另等 600ms | Channel Analysis | 346.0 → 376.8 | 102.0 → 118.0 |

原始样本：[无额外等待](benchmarks/2026-11-03-aurora-direct.json)、[等待 600ms](benchmarks/2026-11-03-aurora-settled.json)。其中后一组 after 的 20 个暖页样本，静态 JS 请求、活跃预热数和排队数均为 0。Interfaces 暖页 RPC resource duration 总和的中位数从 140.15ms 增至 165.15ms，与导航耗时约 25ms 的差值同量级；请求可能重叠，总和不是关键路径时长，因此只能说明结果伴随 RPC 波动，不能证明因果，也不能把这部分归咎于静态预热。

据此收紧直接点击策略，保留 hover 与键盘意图；随后使用真实鼠标事件链复测。

### 真实鼠标点击揭示的冷页取舍

2026-11-04 00:00 完成的候选版本（router SHA-256 `093df2ec…`）采用“hover 等 65ms、pointerdown 只取消计时器、focus-visible 才预热”。首屏视图出现后等 600ms，使用 Playwright 真实鼠标点击注入的固定链接，从 pointerdown 到 `navigatesuccess` 计时；暖页仍是返回起始页后调用 `navigation.navigate().finished`，不是第二次鼠标点击。每种模式、每页 10 次：

| 指标 / 页面 | before | after | 差值 |
| --- | ---: | ---: | ---: |
| 首屏菜单首个链接 DOM | 680.3 | 640.2 | -40.1ms |
| 首屏首个非 spinner 视图节点 | 720.3 | 682.6 | -37.7ms |
| Interfaces 首次点击 | 391.0 | 419.2 | +28.2ms |
| Channel Analysis 首次点击 | 326.5 | 328.4 | +1.9ms |
| System 首次点击 | 486.6 | 534.1 | +47.5ms |
| Interfaces 暖页 | 190.9 | 188.4 | -2.5ms |
| Channel Analysis 暖页 | 100.9 | 92.9 | -8.0ms |
| System 暖页 | 209.7 | 201.2 | -8.5ms |

[原始样本](benchmarks/2026-11-04-aurora-real-click.json)。60 次首次目标导航均保持同文档且 `data-page` 正确，页面错误为 0，20 次首屏均只有一个菜单请求。30 个 after 暖页样本均没有静态 JS 请求，暖页完成后活跃预热和排队数均为 0；这不能证明冷点击开始时也没有在途预热。

这组结果不能被解释为所有页面都更快。before 的三个目标 view 模块请求全部缓存命中，after 则全部实际传输；原来的即时 pointerover 会在真正点击前产生提前量。Interfaces 的 RPC duration 求和中位数增加约 29.4ms，与总时长差值相近；System 的 RPC 求和只增加约 7.4ms，且配对的 10 轮均更慢，不能全部归为 RPC 噪声。多个意图事件策略一起变化，尚不能把差值单独归因于 pointerdown。

这一证据推动下一步采用两阶段预热：立即只抓取目标 view 文件，持续停留后才展开依赖图。保留快速点击的提前量，同时限制扫过菜单时触发整棵依赖图。

以上旧数据集的 `prewarm` 在点击前读取已完成的资源，`foreground` 仅收集点击后开始的资源，因此可能遗漏“点击前开始、点击后完成”的请求。不能把两组相加当作总流量，也不能断言所有预热字节都在停留期间完成。脚本现已补充跨点击边界的 `overlapping` 组、意图事件时刻、点击后请求起止时刻与暖页目标断言，用于后续复测；不能倒推补齐旧样本。

### 两阶段预热复测

2026-11-04 00:14 完成，条件与上一组相同，每种模式、每页 10 次；对应 router SHA-256 `2ccf18a9…`。这是最终两阶段策略在补充失败依赖重试恢复之前的版本，正常成功路径相同。原始样本：[两阶段真实点击](benchmarks/2026-11-04-aurora-two-stage.json)。

| 指标 / 页面 | before | after | 差值 |
| --- | ---: | ---: | ---: |
| 首屏菜单首个链接 DOM | 753.8 | 685.6 | -68.2ms |
| 首屏首个非 spinner 视图节点 | 798.8 | 763.2 | -35.6ms |
| Interfaces 首次点击 | 402.6 | 424.3 | +21.7ms |
| Channel Analysis 首次点击 | 344.5 | 335.9 | -8.6ms |
| System 首次点击 | 492.6 | 502.0 | +9.4ms |
| Interfaces 暖页 | 177.0 | 169.0 | -8.0ms |
| Channel Analysis 暖页 | 110.4 | 100.7 | -9.7ms |
| System 暖页 | 197.6 | 207.9 | +10.3ms |

明确恢复的是缓存行为：after 的 30 次目标 view 按需请求全部 `transferSize=0`，且每次都记录到一个跨点击边界完成的预取。鼠标进入到 pointerdown 的提前量中位数仅 1.65ms，预取多数并没有在点击前下载完；缓存命中不等于该下载耗时从关键路径完全消失。60 次首次导航与 60 次暖页复访都验证了同文档及目标 `data-page`，页面错误为 0。

两阶段保留了目标视图的提前请求，依赖仍须明确停留后才展开，避免为每个扫过的菜单项立即启动整棵图。耗时仍然有升有降：Interfaces 的 RPC duration 求和中位数增加约 17.5ms；System 的 RPC 求和反而减少约 6.7ms，说明剩余差异也不能统一归为 RPC。不同批次的绝对时间不能直接拼接成因果结论。本轮采用这一有界策略，但不声称已达到所有冷页、暖页均加速的验收条件。

测量记录应注明：设备 luci-base 版本、主题、生产或开发资源、浏览器、页面集合、重复次数、HTTP 缓存状态、会话菜单缓存状态、网络 RTT 和限速设置。分别报告菜单可操作、点击到视图完成、网络请求数与字节数；必要时加入主线程耗时和空闲 RPC。中位数之外保留原始样本，不能用一次最快结果作结论。

## 进一步优化的优先顺序

### 1. 把首屏瀑布拆到可归因的阶段

使用现有 [bench-fullload.mjs](../.agents/skills/aurora-performance/scripts/bench-fullload.mjs)、[bench-dispatch.sh](../.agents/skills/aurora-performance/scripts/bench-dispatch.sh)、[bench-router.mjs](../.agents/skills/aurora-performance/scripts/bench-router.mjs) 区分模板 CGI、translations CGI、LuCI 初始化、页面 RPC 和渲染。在没有这份分解之前，不应把 CSS 文件大小或菜单代码长度当作主要瓶颈的替代证据。

本轮已处理空 translations：即使只有 13 字节，CGI 启动和 dispatcher 仍占用关键路径。有翻译内容时，下一步应单独评估静态化或带版本缓存，同时解决语言、已安装包和升级失效，不能缓存一个永不更新的全局目录。也不能无条件延后翻译脚本：菜单模块可能在解析阶段调用 `_()`。

### 2. 精确提前发现必要静态资源

优先消除已证实的串行依赖，再测试少量静态资源 preload。`as`、credentials/CORS 模式和 URL 必须与消费者一致，否则可能重复下载。主题无法可靠知道 luci-base 模块版本时，不能用主题版本拼出似是而非的地址。大量 preload 会与 CSS、首屏视图和 RPC 争抢连接，收益需在冷启动、暖启动和高 RTT 下分别验证。

预热解析与请求调度都需要预算。限并发只是一个维度，还应观察单次意图总请求数、字节数、悬挂请求释放和进入新页面后的后台尾流。必要时限制深度或总模块数，并验证这些限制没有把常用视图的关键依赖截断。

### 3. 缩短真正必要的 RPC 链，而非缓存动态结果

LuCI 的请求层已经支持符合条件的 RPC 合批：POST、RPC 基地址、对象内容且未设置 `nobatch`。视图里没有前后依赖的调用应同一阶段发出，让现有合批机制工作；避免本可并行却逐个 `await` 的请求。确有数据依赖的调用仍须等待，不能把执行顺序改错。

证据：[luci.js 的批处理条件与实现](https://github.com/openwrt/luci/blob/8ccc31358ee60316c8553ed9aed5cbcded2c372f/modules/luci-base/htdocs/luci-static/resources/luci.js#L515)。

不要全局缓存 RPC 响应。接口、连接、无线、日志和 UCI 数据都有时效性；写操作更不能作为投机工作执行。也不要单纯保留跨页 UCI 缓存来隐藏请求成本：网络模块会持有初始化状态，必须遵守当前 router 的刷新与重载约束。

### 4. 保留静态 HTTP 缓存，验证服务器实际行为

`L.require()` 使用可缓存的 GET；静态预热应与它共享浏览器缓存，避免随意添加时间戳或 `no-store`。开发服务器故意使用 `no-store` 的结果不能代表生产。检查真实响应中的 `Cache-Control`、ETag、Last-Modified、Content-Encoding，以及 memory/disk cache、304 和 200 的比例。版本查询串解决身份，不自动赋予长期新鲜度。

对于带内容版本的静态资源，可另行评估服务器缓存策略；不能给动态 HTML、菜单权限或 RPC 套上同样策略。是否压缩也必须以设备响应为准，不能只生成 `.gz` 文件就宣称减少了传输。

### 5. 降低长期使用的成本

在配置页、状态页和第三方页之间反复导航，检查 DOM 节点、事件监听器、定时器、poll 队列和堆内存是否持续增长。隐藏标签暂停轮询，恢复时保留用户手动暂停和会话过期状态。菜单同步只修改必要状态；没有测出渲染瓶颈前，不应增加强制布局读取、全树重建或复杂动画。

CSS 动画、背景、字体和模糊效果的成本应与真实布局/绘制时间一起看。仅为了追求数字删除主题设计并非本任务目标；可以先减少不可见工作、重复样式和不必要资源，再讨论视觉取舍。

## 不能为了速度跨越的边界

- 不用 `L.require('view.…')` 预热：它会执行模块、运行 load/render 并可能发起 RPC。
- 不把所有菜单 GET 都当成无副作用读取。只有已经由路由器识别且明确支持的视图或模板路径才可考虑；logout、命令、上传、重启、应用配置、未知 `call/function` 等必须排除。
- 不缓存动态 RPC 结果来伪装暖页速度，不绕过服务端 ACL 或会话验证。
- 不删除串行渲染、过期会话、外来 CSS 污染、节点专用 CSS 和完整加载回退机制。
- 不全局取消所有 timer/listener；模块顶层只注册一次的行为可能永远不会恢复。
- 不默认修改 uhttpd keep-alive、TLS 或连接数。不同 LAN、HTTPS 和高 RTT 条件可能得出相反结果。
- 不把本地模拟、旧硬件报告或源码推断当成这次生产设备的实测收益。

最终验收应同时满足：冷启动没有退化；常用点击变快；数据与权限正确；回退可靠；后台与路由器资源消耗没有被转嫁成新的瓶颈。

## 验证、构建与发布

- 共享 devkit 最终 46 项测试通过；tokens 36 项通过。
- Aurora 完整 161 项通过，包含浏览器兼容夹具；最后一次共享 runtime 边界修改后重跑 20 项相关检查。shadcn 最终 30 项全通过，含颜色/对比度构建检查。
- 两主题 header/footer 的全部 4 个模板通过真实设备 `ucode -T -c -o /dev/null -` 编译。分别执行两个 header 的目录探测段，实际目录中 `en → false`、`zh-cn → true`，确认保留中文翻译。没有把 Node 模拟测试当成 ucode 语法检查。
- 两份生成 router 完全一致：17,806 B raw、6,618 B gzip（Node 默认参数），SHA-256 `c18a6f9b3a2f9b551ac7d7ee55560fdaec16901bfca9da3c9ff0dfc42a35973b`。相比原来增加 2,035 B raw / 778 B gzip；gzip 数字用于比较产物，不能代表设备实际启用了压缩。
- Aurora 管理页资源总量 263,992 B（预算 264,000 B），shadcn 219,373 B（预算 219,932 B）。仅调整 router 预算及 shadcn 对应总额度；没有放宽 CSS、菜单、字体等独立限制。Aurora 当前仅余 8 B，后续 runtime 修改必须重新核算预算。
- 版本提交准备时，两主题均改用普通 frozen install / build 验证依赖补丁，生成 router 哈希不变；Aurora 完整 161 项、shadcn 完整 30 项测试通过。shadcn 排除依赖补丁目录的 Tailwind 自动扫描后，主 CSS 与基线逐字节相同；Aurora 已有 `source(none)`，无需重复排除。
- 浏览器辅助脚本的导航总超时与求值提前失败，分别通过本地模拟后端和 Playwright 接口验证能触发浏览器清理；这项检查不访问设备，也不改变生产 runtime。

2026-11-04 已发布 `@eamonxg/luci-theme-devkit@0.3.2`，registry 的 `latest` 为 `0.3.2`。两个主题精确依赖该正式版本，并移除临时 pnpm 依赖补丁；锁文件记录 npm 包的完整性摘要。普通 `pnpm install --frozen-lockfile && pnpm build` 直接使用正式包，不需要临时链接。主题版本保持 Aurora 1.4.2-r20261104、shadcn 0.6.2-r20261104；依赖切换按普通更改提交，不另写 changelog，也未部署到设备。

下列协调脚本仅用于之后对相邻 devkit 工作区源码的本地开发验证：

```sh
# cwd: luci-theme-devkit；三个项目应先安装依赖
node packages/devkit/tools/build-local-themes.mjs
pnpm test
pnpm --dir ../luci-theme-aurora/.dev test
pnpm --dir ../luci-theme-shadcn/.dev test
```

helper 临时替换已安装包的 symlink，构建结束或失败后恢复，不向 manifest / lockfile 写入本机绝对路径。常规主题构建使用锁文件中的正式 npm 包；两主题另有各自说明：[Aurora](../../luci-theme-aurora/.dev/docs/navigation-loading.md)、[shadcn](../../luci-theme-shadcn/.dev/docs/navigation-loading.md)。

浏览器脚本：[bench-navigation.mjs](../packages/devkit/tools/bench-navigation.mjs)，需要可导入的 Playwright（或以 `PLAYWRIGHT_MODULE` 指定其 `index.mjs`）和 Chrome。使用自己创建的临时会话，将 cookie 放在环境变量中，脚本不会输出 cookie；不要把含凭据的命令或报告提交。设备须已选择匹配的主题，且 footer 仍符合脚本显式校验的结构，脚本不会自行改主题。单次导航与上游请求默认限制 30 秒，可用正整数 `TIMEOUT_MS` 调整；求值或点击失败、导航超时都会进入浏览器和代理的清理流程。

```sh
LUCI_URL=http://router COOKIE_VALUE="$TEST_SESSION" \
  CHROME_BIN="/path/to/chrome" BASE_REF=2ad17df RUNS=10 HOVER_MS=250 \
  node packages/devkit/tools/bench-navigation.mjs > hover-results.json

LUCI_URL=http://router COOKIE_VALUE="$TEST_SESSION" \
  CHROME_BIN="/path/to/chrome" BASE_REF=2ad17df RUNS=10 HOVER_MS=0 \
  REAL_CLICK=1 SETTLE_MS=600 WARM_REVISIT=1 \
  node packages/devkit/tools/bench-navigation.mjs > direct-results.json
```

本轮测量临时将设备从 Bootstrap 切到 Aurora，测试封装在 `finally` 中恢复原主题；未修改网络配置、重启设备或清空用户会话。测试使用独立临时会话。

收尾时已确认设备为 `/luci-static/bootstrap` 且 `uci changes luci` 为空；已销毁本次独立临时会话并删除含认证信息的临时文件。报告与测量数据通过了临时凭据检查。
