---
name: luci-dom-compat
description: Use whenever a request is about how a LuCI page or third-party app renders under Aurora or Shadcn — a cell that wraps or overflows, misaligned controls, a mobile card layout, a screenshot of a page, a data-page value, a package name (luci-app-*), or a plugin visual bug. Reads the DOM compat ledger before touching CSS and writes the ledger entry (and geometry fixture) after.
argument-hint: <page, package, symptom or issue>
---

# luci-dom-compat $ARGUMENTS

The DOM compatibility ledger lives in `themes/luci-theme-aurora/.dev/compat/`
(format in its `README.md`). It answers "why is this rule here" for every
page-scoped rule, and `themes/luci-theme-aurora/.dev/tests/compat.test.js` runs
the geometric regression fixtures.

## 1. Locate — write the quadruple down before touching CSS

| what | where to get it |
|---|---|
| `data-page` | `body[data-page]` on the page, or URL segments after `/cgi-bin/luci/` joined with `-` |
| package | on the router: `apk list -I \| grep -i <name>` or `opkg list-installed \| grep -i <name>`; stock pages are `luci-mod-*`/`luci-app-*` from `openwrt/luci` |
| menu path | `/usr/share/luci/menu.d/*.json` (`grep -o '"admin/[^"]*"'` + `title`) or the page breadcrumb |
| DOM element | selector plus any inline `style`/attribute the layout relies on (`table-layout:fixed`, `white-space:nowrap`, `width:`) |

## 2. Read the ledger first

```sh
ls themes/luci-theme-aurora/.dev/compat/pages/ | grep <prefix>
grep -rln "<file you will edit>" themes/luci-theme-aurora/.dev/compat/pages/
grep -rln "<selector you will touch>" themes/luci-theme-aurora/.dev/compat/pages/
```

For every hit, confirm whether the change keeps, adjusts, or intentionally
replaces that entry's behaviour.

## 3. Evidence

Device reachable (`VITE_OPENWRT_HOST` in `themes/luci-theme-aurora/.dev/.env`):

```sh
node .agents/skills/luci-dom-compat/scripts/compat-probe.mjs
```

It logs in, opens each page in headless Chrome, serves the *before* CSS via
`Fetch` interception, measures, hot-swaps the *after* CSS into the same
document, measures again, and prints per-element computed-style diffs on
`.table` subtrees, wrap/overflow counts for `SELECTOR`, and screenshots. Nothing
on the device is written. Env: `HOST`, `PAGES` (comma-separated `admin/...`),
`WIDTHS`, `BEFORE`/`AFTER` (CSS files), `SELECTOR`, `OUT`, `PRESET_LS`.

Device unreachable: use a `.dev/mocks/` snapshot via `pnpm dev` or an existing
fixture. Wrap detection that survives inline swatches and checkboxes: walk text
nodes, collect client-rect tops, and treat "text starts below inline indicator"
as a wrap (`nowrap` in `tests/compat.test.js`).

## 4. Fix (respect Core LuCI vs. Patches boundary)

- **Core LuCI views** (`admin/status`, `admin/network`, `admin/system`) and
  shared widgets (`.cbi-section`, `.ifacebox`, `.table`) **must** be styled in
  `src/media/components/`, never in `src/media/patches/`.
- Reserve `src/media/patches/` exclusively for third-party LuCI packages whose
  markup the base theme cannot reasonably absorb.
- Check whether the same fix should be mirrored to `themes/luci-theme-shadcn/`.

## 5. Sink — same commit as the fix

1. Append the entry to
   `themes/luci-theme-aurora/.dev/compat/pages/<data-page prefix>.md` with
   measured `verified:` numbers from step 3.
2. If the symptom is geometric (wrap, overflow, width, height), add a minimal
   fixture in
   `themes/luci-theme-aurora/.dev/compat/fixtures/<data-page>--<slug>.html` and
   confirm it **fails against the pre-fix CSS** and passes after `corepack pnpm build && corepack pnpm test`.
3. Mark `mirror: pending` until mirrored to `themes/luci-theme-shadcn/` (or
   mirror in the same PR and mark synced).
