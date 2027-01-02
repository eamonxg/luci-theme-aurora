---
name: aurora-performance
description: Use when developing or reviewing OpenWrt LuCI themes in openwrt-aurora (aurora, shadcn, devkit) — editing ucode (.ut) templates, adding or loading CSS/JS/font/image assets, writing CSS animations or menu/drawer interactions, checking build size budgets, or debugging TTFB, transfer size, memory, or dropped frames. For full release benchmarks (multi-platform speed, router /proc CPU/RAM, old vs. new GitHub Release .apk sizes, README SVGs), pair with aurora-benchmarks.
---

# Aurora & Shadcn Theme Performance

## Overview

Two machines are involved, and they have almost nothing in common. The
**server** is the router: 1–2 slow cores, 64–512 MB RAM, compressed squashfs/JFFS2
flash, and `uhttpd` with no dynamic gzip — every cycle spent there repeats on
every page view. The **client** is the browser, often a phone on the router's
WiFi, doing the actual parsing, style recalculation, and painting. Both planes
have strict budgets enforced in tests, and every performance claim needs a
measurement rather than a guess.

## Scope & pairing with `aurora-benchmarks`

- **Use `aurora-performance` (this skill)** during development & PR review:
  server/loading/runtime engineering rules (S1–S4, L1–L3, R1–R3), build-size
  budgets, and focused dev micro-benchmarks (`bench-dispatch.sh`,
  `bench-fullload.mjs`, `bench-router.mjs`, `bench.mjs`).
- **Use `aurora-benchmarks`** for release-level benchmarking: 3-platform speed
  runs, router `/proc` CPU/RAM + browser CDP CPU/RAM/SPA leak checks via
  `packages/devkit/tools/bench-resources.mjs`, GitHub Release `.apk` comparisons,
  `docs/benchmarks/` JSON archiving, and README SVG updates.

Not for: pure copy edits or translation updates with no runtime/payload impact.

## The three planes

| Touching | Read |
|---|---|
| `.ut` templates, ubus/uci/fs calls, shipped file sizes | [references/server.md](./references/server.md) |
| `<head>` links/scripts, assets, caching, compression | [references/loading.md](./references/loading.md) |
| CSS animations, JS interactions, transitions | [references/runtime.md](./references/runtime.md) |
| Dev micro-benchmarks & A/B methodology | [references/measuring.md](./references/measuring.md) |
| Current v1.5 Aurora & v0.7 Shadcn byte budgets | [references/aurora-budgets.md](./references/aurora-budgets.md) |

## Non-negotiables (quick reference)

- **S1** — Compute at build time, never at request time. → `references/server.md`
- **S2** — Per-request ubus/uci/fs calls are a budget. → `references/server.md`
- **S3** — Every byte sent is router CPU. → `references/server.md`
- **S4** — Memory has a ceiling. → `references/server.md`
- **L1** — Kill render-blocking requests. → `references/loading.md`
- **L2** — Download once, cache forever. → `references/loading.md`
- **L3** — Make identity-transfer assets compact. → `references/loading.md`
- **R1** — Animate compositor properties only. → `references/runtime.md`
- **R2** — JS must not force synchronous layout. → `references/runtime.md`
- **R3** — Accessibility is functionality. → `references/runtime.md`

## Budgets & verification

Concrete raw-transfer budgets for **Aurora (`v1.5+`)** and **Shadcn (`v0.7+`)**
live in [references/aurora-budgets.md](./references/aurora-budgets.md) and are
enforced mechanically by `corepack pnpm test`
(`themes/luci-theme-aurora/.dev/tests/build-performance.test.js` and
`themes/luci-theme-shadcn/.dev/tests/build-output.test.js`). Local device
baselines sit in `baselines/` (git-ignored).
