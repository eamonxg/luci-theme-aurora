# SPA Navigation Router (`router-aurora.js`)

The canonical design, LuCI compatibility contract, lifecycle teardown rules, and patch splicing architecture for the Navigation API SPA router live in [`packages/devkit/docs/router.md`](../../../../packages/devkit/docs/router.md).

## Aurora Theme Binding

- **Built artifact**: `htdocs/luci-static/resources/router-aurora.js` (compiled by `@eamonxg/luci-theme-devkit/vite/router` from `packages/devkit/runtime/router.js` + `packages/devkit/runtime/patches.js`).
- **Menu coupling**: Automatically binds to `menu-aurora` (`syncRoute()` and `closeSurfaces()`) and dispatches `luci-navigate` / `luci-navigated` document events.
- **Stylesheet contract**: Persistent shell `<link>` / `<style>` elements outside `#view` (including dynamic preload indicator styles and live preview font sheets) carry `data-luci-shell`; page patches carry `data-luci-patch`.
