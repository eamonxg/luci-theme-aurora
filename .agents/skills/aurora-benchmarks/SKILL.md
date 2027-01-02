---
name: aurora-benchmarks
description: >-
  Project-specific benchmark playbook for eamonxg/openwrt-aurora. Use when
  measuring OpenWrt LuCI theme speed, router /proc CPU and memory, browser CDP
  CPU/RAM and SPA leak checks, comparing old vs. new GitHub Release .apk sizes,
  archiving raw JSON datasets under docs/benchmarks/, or refreshing benchmark
  metrics across READMEs and SVG generator scripts.
---

# OpenWrt Aurora Benchmark Playbook

Reproducible, zero-dependency benchmarking workflow for `luci-theme-aurora`,
`luci-theme-shadcn`, and `luci-app-aurora-config`.

## 1. GitHub Releases Package Size Comparison (`.apk` Default)

- **Compare official `.apk` releases only** (skip `.ipk` by default unless
  explicitly requested).
- Always compare against official GitHub Releases (e.g., legacy repos
  `eamonxg/luci-theme-aurora`, `eamonxg/luci-theme-shadcn`,
  `eamonxg/luci-app-aurora-config` vs. `eamonxg/openwrt-aurora`) so any user
  can independently verify every byte from Releases.
- Download release assets into the conversation scratch directory (never commit
  binaries to the repo) and inspect both:
  1. Compiled `.apk` byte size (closest to compressed SquashFS/JFFS2/UBIFS flash).
  2. Unpacked payload bytes (verify on-router via `apk info -s <pkg>` or from
     extracted release payload).

## 2. Live Router & Browser CPU / Memory Benchmark (`--mode live`)

Run the zero-dependency harness against a reachable OpenWrt router:

```sh
node packages/devkit/tools/bench-resources.mjs \
  --mode live \
  --host <router-ip> \
  --rounds 3 \
  --idle-sec 20 \
  --leak-clicks 30 \
  --out docs/benchmarks/YYYY-MM-DD-<soc>-resources.json
```

### Guardrails & Measurement Invariants

1. **Zero permanent router mutation**: Snapshot `uci get luci.main.mediaurlbase`
   before switching themes and always restore it in `finally`. Never install old
   release packages onto a live production/test router.
2. **SSH safety**: Use `ssh -o BatchMode=yes`. If a router fails strict host-key
   verification, skip it and report to the user—never bypass host-key checks.
3. **Router CPU via `/proc/<pid>/stat` (never `top`)**: Measure cumulative
   `utime + stime + cutime + cstime` (at `CLK_TCK=100`, 1 tick = 10 ms) for
   `uhttpd`, `rpcd`, and `ubusd` across 14+ real view switches (interleaved round
   order). Including `cutime + cstime` is mandatory so forked LuCI CGI child
   processes are captured; cross-check with `/proc/stat` total active ticks.
4. **Router memory**: Record `uhttpd`/`rpcd`/`ubusd` `VmRSS` & `VmHWM` from
   `/proc/<pid>/status`, and cold-load kernel Page Cache delta (`Cached` in
   `/proc/meminfo`) after `sync && echo 3 > /proc/sys/vm/drop_caches`.
5. **Browser CDP per-step accumulation**: `Performance.getMetrics()` resets on
   full-document reloads (e.g., `bootstrap`). Always sample per navigation step
   and accumulate `cur >= prev ? cur - prev : cur` so full-reload CPU is never
   clamped to zero.
6. **SPA leak check**: Force `HeapProfiler.collectGarbage` before sampling
   `JSHeapUsedSize`, `Nodes`, and `JSEventListeners` at clicks 1, 10, 20, and 30.

## 3. Old vs. New Release Browser CPU & RAM (`--mode release-compare`)

To quantify how asset shrinkage (native CSS vs. Tailwind, dropped bundled fonts
and login wallpapers, zero-dep OKLCH vs. `colorjs.io`) reduces client CPU and
RAM without mutating a router:

```sh
node packages/devkit/tools/bench-resources.mjs \
  --mode release-compare \
  --releases-dir <scratch-extracted-dir> \
  --rounds 3 \
  --out docs/benchmarks/YYYY-MM-DD-release-compare-resources.json
```

Measure across alternating runs (median):
- **Style + Layout CPU** (`RecalcStyleDuration` + `LayoutDuration`) on a ~1,600-node
  LuCI dashboard (initial paint + 20 Light/Dark toggles) at both `1×` native and
  `4×` mobile CPU throttling (`Emulation.setCPUThrottlingRate`).
- **Renderer OS Memory (RSS)** via `ps` on Chrome `--type=renderer` child PIDs
  (captures CSSOM, font caches, and decoded wallpaper bitmaps that `JSHeapUsedSize`
  misses).
- **Config color engine**: `ScriptDuration` and GC'd `JSHeapUsedSize`.

## 4. Archival & Downstream Sync

1. Archive raw JSON outputs under `docs/benchmarks/`.
2. Update `.github/scripts/gen-speed.mjs` and `.github/scripts/gen-footprint.mjs`
   (following the `readme-svg-cards` skill) and run both to regenerate all 8 SVGs.
3. Keep `README.md`, `README_zh.md`, and package READMEs numerically synced with
   the archived JSONs and generated SVGs.
