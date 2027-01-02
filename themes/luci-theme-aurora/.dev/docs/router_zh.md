# SPA 导航路由（`router-aurora.js`）

Navigation API SPA 路由器的完整架构规范、LuCI 内部接口契约、视图生命周期清理机制与页面补丁挂载设计统一维护在 [`packages/devkit/docs/router.md`](../../../../packages/devkit/docs/router.md)。

## Aurora 主题绑定说明

- **构建产物**：`htdocs/luci-static/resources/router-aurora.js`（由 `@eamonxg/luci-theme-devkit/vite/router` 将 `packages/devkit/runtime/router.js` 与 `patches.js` 编译合并产出）。
- **菜单联动**：自动加载并驱动 `menu-aurora`（调用 `syncRoute()` 与 `closeSurfaces()`），同时派发 `luci-navigate` / `luci-navigated` 文档事件。
- **样式表契约**：`#view` 之外的持久外壳 `<link>` / `<style>`（包括全局通知预加载指示器与字体实时预览样式）必须标记 `data-luci-shell`；按需页面补丁标记 `data-luci-patch`。
