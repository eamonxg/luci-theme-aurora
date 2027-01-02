# AGENTS.md

Guidance for coding agents working in `themes/luci-theme-shadcn`.

**Read [CLAUDE.md](CLAUDE.md) and root [../../AGENTS.md](../../AGENTS.md) — they are the single source of truth** (commands, layout, mandatory English commit conventions, and the rules that bite if ignored).

Deep dives live in `.dev/docs/`:

- [build.md](.dev/docs/build.md) — build output map, Terser & LightningCSS pipeline, dev-server env, releases
- [css.md](.dev/docs/css.md) — native CSS conventions, `@layer` & import order, tokens, dark mode, icons
- [patches.md](.dev/docs/patches.md) — on-demand per-page patches (CSS + JS)
- [router.md](.dev/docs/router.md) — the client-side router; read before touching navigation
- [sidebar.md](.dev/docs/sidebar.md) — sidebar/menu rendering, lazy palette, and the anti-flash cache
- [mock-pages.md](.dev/docs/mock-pages.md) — styling third-party pages without a device

## Key Agent Constraints

- **Core LuCI vs. Patches**: Official LuCI pages (`admin/status`, `admin/network`, `admin/system`) and shared LuCI markup structures (`.cbi-section`, `.ifacebox`) are **core LuCI**, not third-party packages. Fix them in `src/media/components/`, never in `src/media/patches/`.
- **Unified Breakpoints**: Use shared `@custom-media` queries (`@media (--max-md)` and `@media (--md)`) from `@eamonxg/luci-theme-devkit/css/_media.css` instead of ad-hoc pixel breakpoints.
- **Native Modern CSS Only**: Tailwind CSS (`@apply`, `@theme`, `--tw-*`) is completely removed and blocked by Stylelint + `verifyCssOutput`. Use native CSS Nesting, flat OKLCH custom properties, and private `--_sh-*` variables (AST-mangled at build time).
