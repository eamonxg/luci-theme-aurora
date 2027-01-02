# Internal Workspace Packages

Internal frontend build and runtime packages shared across `applications/*` and `themes/*` inside `openwrt-aurora` via `pnpm` workspace links (`workspace:*`).

None of the directories under `packages/` carry an OpenWrt `Makefile`, so OpenWrt `./scripts/feeds` ignores this directory automatically.

| Package | Directory | Purpose |
| :--- | :--- | :--- |
| [`@eamonxg/luci-theme-devkit`](devkit/README.md) | `packages/devkit` | Shared Vite build preset, LightningCSS AST optimizer, ucode/shell compactors, Navigation API SPA router, syslog parser, and command palette core |
| [`@eamonxg/luci-theme-tokens`](tokens/README.md) | `packages/tokens` | Zero-dependency CSS Color 4 OKLCH derivation engine, token specifications, and preset compiler |
