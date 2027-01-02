# SPA Navigation Router (`router-shadcn.js`)

The canonical design, LuCI compatibility contract, lifecycle teardown rules, and patch splicing architecture for the Navigation API SPA router live in [`packages/devkit/docs/router.md`](../../../../packages/devkit/docs/router.md).

## Shadcn Theme Binding

- **Built artifact**: `htdocs/luci-static/resources/router-shadcn.js` (compiled by `@eamonxg/luci-theme-devkit/vite/router` from `packages/devkit/runtime/router.js` + `packages/devkit/runtime/patches.js`).
- **Inner scroller**: Shadcn scrolls `#maincontent` (`overflow-y: auto`), so the router automatically snapshots and restores `#maincontent.scrollTop` per `navigation.currentEntry.key` across history traversals.
- **Menu coupling**: Automatically binds to `menu-shadcn` (`syncRoute()` and `closeSurfaces()`) and dispatches `luci-navigate` / `luci-navigated` document events.
