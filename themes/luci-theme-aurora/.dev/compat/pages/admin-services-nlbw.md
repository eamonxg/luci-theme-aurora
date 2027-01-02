# Services → Bandwidth Monitor

## host-detail-tooltip — uncap rich tabular tooltips and keep JS tooltips at full scale
- page: admin-services-nlbw (alias for admin-services-nlbw-display) · Services → Bandwidth Monitor
- package: stock luci-app-nlbwmon (`applications/luci-app-nlbwmon/htdocs/luci-static/resources/view/nlbw/display.js`, `nlbw.css`); global tooltip host from luci-base `ui.showTooltip()`
- dom: `body > .cbi-tooltip` populated on `tooltip-open` from MAC (`a[data-col="ip"][data-tooltip]`) and Connections (`a[data-col="layer7"][data-tooltip]`) links with `.head` (two `100×100` `<canvas>` charts `#bubble-pie1`/`#bubble-pie2` + `.kpi`) and a 6-column `table.table`; `display.js` dynamically appends `view/nlbw.css` after `main.css` (`.cbi-tooltip { box-shadow: 0 0 5px #000 }`)
- symptom: hovering a host MAC or connection count renders a 320 px-wide bubble whose 6-column `table.table` overflows past the right edge and overlaps the underlying `#host-data` table; the bubble is also stuck at `scale: 95%`, carries `nlbw.css`'s harsh black shadow, and its nested table inherits page-table `text-base` / `px-3 py-3` / `mb-3` sizing
- cause: `_tooltip.css` applied `max-w-xs` (20 rem / 320 px) and `scale-95` to all `.cbi-tooltip` nodes, assuming inline `.cbi-tooltip-container:hover` text bubbles; upstream LuCI themes set no `max-width`, and `ui.showTooltip()` reveals `body > .cbi-tooltip` via inline `top`/`left`/`opacity: 1` without matching any `:hover` rule
- fix: `.dev/src/media/components/_tooltip.css` `.cbi-tooltip` drops base `scale-95` (kept on `.cbi-tooltip-container .cbi-tooltip`) and adds `&:has(.table, table)` with `max-w-[calc(100vw-2rem)] overflow-x-auto shadow-xl`, plus compact nested `:is(table.table, .table)` (`mb-0 text-xs`, `md:px-2 md:py-1.5`); specificity `(0, 2, 0)` outranks `nlbw.css`'s `.cbi-tooltip` without `!important` or a page patch · v1.4.5
- verified: live on OpenWrt 25.12-SNAPSHOT (`192.168.1.1`) with `luci-app-nlbwmon` + `luci-i18n-nlbwmon-zh-cn` (English & Chinese verified visually); headless Chrome CDP fixture at 1280 px and 390 px fails against pre-fix `main.css` and passes against rebuilt `main.css`
- fixture: fixtures/admin-services-nlbw--host-detail-tooltip.html
- issue: #107 · mirror: pending · status: active
- footprint: Aurora `main.css` 184884 → 185363 B (+479 B); combined admin raw-transfer budget adjusted 264 → 265 KB in `tests/build-performance.test.js` (router prewarm had left 8 B of headroom)
- boundary: plain-text `body > .cbi-tooltip` and inline `.cbi-tooltip-container > .cbi-tooltip` keep `max-w-xs` (320 px); `<canvas>` elements inside `.head .pie` remain block-level under Tailwind Preflight (intentionally left untouched in `_elements.css`)
