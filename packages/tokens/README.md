# @eamonxg/luci-theme-tokens

Design-token toolkit for eamonxg's LuCI themes: an OKLCH derivation engine, CSS
emission helpers, the Aurora token model, and prebuilt dist artifacts.

## Entry points

- **`/engine`** — the mechanism, theme-agnostic: five OKLCH operators (`mix` /
  `shade` / `set` / `alpha` / `konst`, plus `toOklch`) and `createResolver`,
  which binds a `DERIVATIONS` spec (your own or Aurora's) to a
  `resolveTokens(mode, inputs)` function.
- **`/emit`** — CSS building blocks shared by theme token generators: `kebab`
  (snake_case → kebab-case), `block` (selector + token maps → a `:root { ... }`
  body, deliberately left unclosed for callers to extend), and `themeColors`
  (keys → Tailwind `@theme inline` `--color-*` mappings).
- **`/aurora`** — the Aurora theme's own identity: `DERIVATIONS` / `FIXED`
  (spec), `DEFAULTS` (default palette), `STRUCTURE` / `THEME_STRUCTURE`
  (non-colour tokens), `PRESETS` (named palettes), and `resolveTokens` /
  `resolveMode`, the engine pre-bound to Aurora's spec.

## `dist/aurora/`

Built by `node build.mjs` (also runs on `prepublishOnly`); `dist/` itself is
gitignored, not committed.

| Artifact | Consumer |
|---|---|
| `tokens.css` | [luci-theme-aurora](https://github.com/eamonxg/luci-theme-aurora) `@import`s it directly as the theme's `_tokens.css`. |
| `tokens.global.js` | [luci-app-aurora-config](https://github.com/eamonxg/luci-app-aurora-config) vendors it as a browser IIFE (`AuroraTokens` global; expects a `Color` global from colorjs.io) for its live-preview theme editor. |
| `color-tokens.conf` | Vendored by luci-app-aurora-config: the ordered shell key list its `rpcd` backend reads for preset/import validation. |
| `presets.json` | Vendored by luci-app-aurora-config: named palettes fully resolved to runtime hex, in the same key order as `color-tokens.conf`. |

[luci-theme-shadcn](https://github.com/eamonxg/luci-theme-shadcn) doesn't
consume `dist/`; it imports `/engine` + `/emit` directly and binds its own
`DERIVATIONS` spec, independent of the Aurora model.

## Versioning

Independent semver. Removing/renaming a token or changing derivation
semantics is **major**; adding a token is **minor**; value tweaks are
**patch**.

## Release

Tag `tokens-vX.Y.Z` (matching this package's `package.json`) and push — the
repository's CI tests and publishes with its `NPM_TOKEN` secret. This package
lives in `packages/tokens/` of the shared repository; the `v*` tags before
2.0.0 predate that.

---

Renamed from `@eamonxg/aurora-tokens` (≤1.3.1).
