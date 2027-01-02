---
name: luci-knowledge
description: Verified facts about luci-base, uhttpd, and the openwrt-aurora theme contract — boot order, template scope, L.require semantics, dispatch costs, caching headers, packaging rewrites, router invariants, and budgets. Load before reviewing, changing, or benchmarking anything in ucode/, .dev/src/, htdocs/, or packages/devkit/.
---

# LuCI Knowledge (OpenWrt Aurora Monorepo)

Source-verified facts about upstream `luci-base`, `uhttpd`, and the
`openwrt-aurora` theme architecture.

| Touching | Read |
|---|---|
| `.ut` templates, `<head>` order, anything before `luci.js` exists | [references/luci-runtime.md](./references/luci-runtime.md) §1–2, [references/aurora-contract.md](./references/aurora-contract.md) |
| `menu-*.js`, `router-*.js`, `palette-*.js`, page JS patches, polling | [references/luci-runtime.md](./references/luci-runtime.md) §3–4, [references/spa-pitfalls.md](./references/spa-pitfalls.md) |
| TTFB, per-navigation cost, "is this worth a dispatch" | [references/dispatch-cost.md](./references/dispatch-cost.md) |
| caching, compression, CGI vs `uhttpd-mod-ucode`, HTTP-only constraints | [references/uhttpd.md](./references/uhttpd.md), [references/luci-runtime.md](./references/luci-runtime.md) §5 |
| `?v=`, `{# PKG_VERSION #}`, `Makefile`, feed, `apk`/`opkg` | [references/packaging.md](./references/packaging.md) |
| any claim that sounds familiar | [references/traps.md](./references/traps.md) — refute before repeating |

## Source checkouts (`$LUCI_SRC`, `$UHTTPD_SRC`)

The references cite files inside upstream `openwrt/luci` and `uhttpd`
checkouts. Machine-specific paths live only in git-ignored `.dev/.env`:

```sh
LUCI_SRC=/path/to/openwrt-luci      # git clone https://github.com/openwrt/luci
UHTTPD_SRC=/path/to/uhttpd          # git clone https://git.openwrt.org/project/uhttpd.git
```

If unset or missing, shallow-clone into `${TMPDIR:-/tmp}/luci-src/<name>`
(`git clone --depth 1`) and note it in output. Never write machine-specific
paths into repository files or reports—cite as
`openwrt/luci@<branch> modules/luci-base/ucode/http.uc:499` or
`uhttpd file.c:344`.

## Ground rules

1. Never assert `luci-base`/`uhttpd` behaviour from memory. Open the file,
   quote it, cite `path:line`, and name the branch.
2. Mark each claim `verified` (read the source) or `inferred` (reasoned).
3. Numbers come from `references/dispatch-cost.md`, `docs/benchmarks/*.json`,
   or a fresh benchmark run; never invent round figures.
4. Current platform floor: **OpenWrt `≥ 23.05`** + **Chrome/Edge `120+` /
   Safari `17.2+` / Firefox `128+`** (native CSS Nesting, OKLCH, `color-mix()`);
   the Navigation API is an optional progressive enhancement (Chrome `105+`,
   Safari `26.2+`, Firefox `147+`) with automatic MPA fallback.
