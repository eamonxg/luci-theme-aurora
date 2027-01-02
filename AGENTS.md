# AGENTS.md

Canonical guidance for AI coding agents and contributors working in `eamonxg/openwrt-aurora`.

## Repository Overview

`eamonxg/openwrt-aurora` is the **Aurora** OpenWrt & LuCI monorepo — functioning both as an OpenWrt `src-git` package feed and a self-contained `pnpm` workspace:

```text
openwrt-aurora/
├── applications/                  # OpenWrt & LuCI applications (luci-app-*, services)
│   └── luci-app-aurora-config/    # Theme Studio, OKLCH palette, fonts & Theme Store
├── themes/                        # Lightweight modern LuCI themes
│   ├── luci-theme-aurora/         # Flagship customizable LuCI theme (aurora)
│   └── luci-theme-shadcn/         # Minimalist shadcn/ui sidebar LuCI theme (shadcn)
├── packages/                      # Shared engineering libraries (no OpenWrt Makefile)
│   ├── devkit/                    # @eamonxg/luci-theme-devkit (build + SPA router core)
│   └── tokens/                    # @eamonxg/luci-theme-tokens (zero-dep OKLCH engine)
├── cloud/                         # Cloudflare Workers online services (no OpenWrt Makefile)
│   ├── feed/                      # Signed opkg/apk binary feed & installer site
│   └── hub/                       # Themes Hub Worker, D1 schema & /admin console
└── .github/actions/
    └── build-luci-package/        # Composite OpenWrt SDK build action
```

OpenWrt Buildroot and SDK builds consume `themes/*` and `applications/*` directly (`htdocs/`, `ucode/`, and `root/` contain committed minified production assets — **zero Node.js required on OpenWrt build hosts**). Never hand-edit `htdocs/` or compiled `ucode/template/themes/*/*.ut`; edit sources under `.dev/` and run `pnpm build`.

## Workspace Commands

Run from the repository root:

```bash
corepack pnpm install   # Install and link all workspace dependencies
corepack pnpm build     # Build tokens -> themes & applications production artifacts
corepack pnpm lint:css  # Run Stylelint (property order & zero-Tailwind guardrails)
corepack pnpm test      # Run all Node unit/contract tests + Headless Chrome CDP checks
```

Per-theme router proxy dev servers run from each theme's `.dev/` directory (`pnpm setup:router <ip>`, `pnpm dev`). See package-level guides in [`themes/luci-theme-aurora/CLAUDE.md`](themes/luci-theme-aurora/CLAUDE.md) and [`themes/luci-theme-shadcn/CLAUDE.md`](themes/luci-theme-shadcn/CLAUDE.md).

---

## Git Commit & History Discipline (Mandatory)

All agents and contributors **MUST** follow these commit rules without exception — even when conversing with the user in Chinese or another language, or when global user prompts suggest non-English commits:

1. **English Only**:
   - Write every commit subject, body, and trailer strictly in **clear, idiomatic English**. Non-English commit messages are forbidden in `eamonxg/openwrt-aurora`.
2. **Concise, Core-Focused Subject Line (`<= 72` chars)**:
   - Format: `<type>[(<scope>)]: <imperative summary>`
   - Allowed `<type>`: `feat`, `fix`, `perf`, `refactor`, `style`, `docs`, `test`, `build`, `ci`, `chore`.
   - Optional `<scope>`: `aurora`, `shadcn`, `config`, `devkit`, `tokens`, `workspace` — omit when repo-wide or self-evident from the summary.
   - Use imperative mood, lowercase after `: `, and **no trailing period**.
   - Express the **core responsibility or user/system outcome**, never a raw list of edited filenames or low-level syntax noise.
3. **Layered Detail — Subject vs. Body**:
   - **Self-explanatory single-purpose changes** (e.g., version bump, typo fix): keep to a single subject line; do not pad with a redundant body.
   - **Substantive changes**: separate the subject and body with one blank line, wrap body lines at ~72–80 columns, and place architectural rationale (*why* the change was made), key technical trade-offs, affected subsystems, or size/verification metrics in the body (short paragraphs or tight `- ` bullets). Let GitHub fold the details behind `…` while keeping `git log --oneline` effortless to scan.
4. **Issue, PR & Cross-Repo References via Trailers**:
   - Keep prose lean by linking issues, PRs, or upstream discussions with concise references — either `(#123)` at the end of a squash-merged PR subject or standard footer trailers separated by a blank line (`Refs #123`, `Fixes #456`).
5. **100% Linear & Atomic History**:
   - **Zero merge commits**: synchronize branches via `git rebase` and land PRs with **Squash Merge** (one clean commit per feature/fix) or **Rebase Merge** (for intentionally split atomic series).
   - Every commit that touches `.dev/` sources **must** include the regenerated `htdocs/` / `ucode/` outputs in the same commit so every revision builds cleanly in OpenWrt SDKs and passes `pnpm test`.
   - Release tags use package prefixes: `<package>-v<semver>` (e.g., `luci-theme-aurora-v1.5.0`, `luci-theme-shadcn-v0.7.0`, `luci-app-aurora-config-v1.3.0`).

### Commit Examples

```text
fix(config): silence uci batch stdout in synchronous rpcd replies

apply_theme_preset streams its stdout directly as the ubus JSON reply.
Anonymous `uci add` commands print generated section IDs (cfg0686e6) ahead
of `{ "result": 0 }`, causing rpcd to reject the payload with
INVALID_ARGUMENT even though the preset already committed.

Redirect `uci batch` stdout to /dev/null while preserving its exit status
for mid-batch error handling.

Fixes #42
```

```text
feat(aurora): split command palette into lazy-loaded AMD module

- Keep synchronous #cmdk-panel shell creation and input.focus() inside the
  keydown/click gesture in menu-aurora.js so iOS Safari opens the keyboard
- Defer fuzzy matcher and result list rendering to palette-aurora.js via
  L.require('palette-aurora'), cutting initial menu script payload by 24.5%

Refs #58
```

---

## Critical Architectural Invariants

1. **Zero Tailwind CSS**: All theme stylesheets use native modern CSS (`oklch()`, `color-mix()`, native CSS Nesting, and `@custom-media` compiled by LightningCSS). `@apply`, `@theme`, and `--tw-*` are strictly banned by Stylelint and build output verification.
2. **Cascade Layer Boundary**: Only `@layer reset, tokens, base;` may use CSS cascade layers. `_elements.css`, `_layout.css`, `components/*.css`, `_utilities.css`, and `patches/*.css` **MUST remain unlayered** so theme rules outrank unlayered third-party LuCI stylesheets (`nlbw.css`, `node.css`) and keep `.cbi-progressbar` visible to top-level `sheet.cssRules` probes (`luci-app-qmodem-next`).
3. **Public CSS Variable Contract**: Never rename, prune, or mangle public tokens (`packages/tokens/dist/aurora/public-tokens.json`) or JS/template-coupled custom properties (`--fab-*`, `--mega-menu-*`, `--menu-rows`, `--page-bg*`, `--main-bg*`, `--login-bg*`, `--breakpoint-md`). Only closed private `--_au-*` / `--_sh-*` custom properties may be AST-mangled.
4. **ucode Template Contract**: Compiled `ucode/template/themes/*/*.ut` must preserve `{# PKG_VERSION #}` verbatim and double-quoted `"{{ media }}/..."` / `"{{ resource }}/..."` asset URLs for OpenWrt `luci.mk` `SubstituteVersion`.
5. **Sparse UCI Boundary**: `applications/luci-app-aurora-config/root/usr/share/aurora/*.template` must retain all 67 keys (62 colors + 5 structural tokens). Only runtime `/etc/config/aurora` on fresh install or factory reset omits default keys.
6. **Core LuCI vs. Page Patches**: Core LuCI views (`admin/status`, `admin/network`, `admin/system`) and shared structures (`.cbi-section`, `.ifacebox`, `.table`) must be styled in `src/media/components/`, never in `src/media/patches/`. Reserve `patches/` exclusively for third-party LuCI packages.
7. **In-Repo Self-Authored Dependency Boundary**: All first-party `@eamonxg/*` packages (`packages/tokens`, `packages/devkit`), cloud services (`cloud/feed`, `cloud/hub`), and CI build tooling (`.github/actions/build-luci-package`) are private to this monorepo and linked exclusively via `workspace:*` or local `./.github/actions/*` paths — never published to or fetched from external npm or sibling GitHub repositories.
