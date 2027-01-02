## Summary

<!-- Briefly state *what* changed and *why* in clear English. Link related issues via `Fixes #123` or `Refs #123`. -->

## Affected Scope

- [ ] `aurora` (`themes/luci-theme-aurora`)
- [ ] `shadcn` (`themes/luci-theme-shadcn`)
- [ ] `config` (`applications/luci-app-aurora-config`)
- [ ] `devkit` / `tokens` (`packages/devkit`, `packages/tokens`)
- [ ] `feed` (`cloud/feed`, `.github/actions/build-luci-package`)
- [ ] `hub` (`cloud/hub`)
- [ ] `ci` / `docs` (`.github/`, documentation)

## Verification & Architectural Checklist

<!-- Read `AGENTS.md` before submitting. Check all items that apply: -->

- [ ] Commit messages and PR description are written in **English** (`<type>[(<scope>)]: <imperative summary>`, linear history, no merge commits)
- [ ] Edited sources under `.dev/` or `packages/*` (never hand-edited `htdocs/` or compiled `ucode/template/themes/*/*.ut`) and regenerated committed artifacts via `corepack pnpm build`
- [ ] Native CSS invariants preserved (`corepack pnpm lint:css` passes; zero Tailwind directives/`--tw-*`; only `@layer reset, tokens, base` layered; core LuCI views in `components/`, third-party apps in `patches/`)
- [ ] Automated test suites pass (`corepack pnpm test`, plus `cloud/` or `.github/actions/build-luci-package/tests/run.sh` if touched)

## Screenshots / Footprint Notes (if applicable)

<!-- Attach Light & Dark mode / Desktop & Mobile screenshots for UI changes, or note unpacked payload delta for bundle changes. -->
