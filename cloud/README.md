# Cloud Services (`cloud/`)

The online Cloudflare Worker services powering the Aurora OpenWrt ecosystem inside [`eamonxg/openwrt-aurora`](../README.md). Neither directory carries an OpenWrt `Makefile`, so OpenWrt `./scripts/feeds` skips `cloud/` automatically:

| Directory | Serves | Purpose |
| --- | --- | --- |
| `cloud/feed/` | `openwrt.<DOMAIN>` | Signed `opkg` and `apk` binary package feed (`cloud/feed/packages.json`) and interactive `install.sh` landing site (`cloud/feed/site/`), built via `.github/actions/build-luci-package`. |
| `cloud/hub/` | `themes.<DOMAIN>` | Themes Hub Worker, D1 database, R2 asset store, and `/admin` console for sharing and moderating Aurora theme configurations. |

The live hostnames and D1 database ID are substituted at deploy time from GitHub repository variables (`FEED_HOST`, `HUB_HOST`, `HUB_D1_ID`). Signing keys and Cloudflare deploy credentials live in the `main`-restricted `production` GitHub Actions environment.

Dashboard packages (`luci-mod-dashboard`) stay in the upstream-aligned
`eamonxg/luci` fork so ongoing maintenance continues via `openwrt/luci` PRs
without duplicating files into this monorepo. Instead of overriding the entire
SDK `luci` feed, `cloud/feed/packages.json` pulls only
`modules/luci-mod-dashboard` via `subpath` (`sparse-checkout`), letting each
SDK generation (`25.12` APK and `24.10` IPK) keep its own native `luci` feed
dependencies while `build-luci-package` injects `luci.mk`-compatible
`PKG_SRC_VERSION` / `PKG_PO_VERSION` from the branch's git history. Keep the
tracked branch free of `master`-only runtime dependencies absent from 24.10 /
25.12 (such as `tools.dhcp`). The feed workflow verifies that Dashboard and its
Simplified Chinese translation are present in both signed indexes before
deployment and again on the live feed.

## `hub/` Worker secrets

None of these are injected by CI — set them once per environment with
`npx wrangler secret put <NAME> --config cloud/hub/wrangler.jsonc` (render the
config first with `cloud/hub/scripts/render-config.sh`).

| Secret | Without it |
| --- | --- |
| `ADMIN_TOKEN` | `/admin` and every `/api/v1/admin/*` route answers 500 `admin_disabled`. Fails closed on purpose: an empty expected value must never compare equal to an empty Bearer token. |
| `ADMIN_TOKENS` | Optional — without it, `ADMIN_TOKEN` is the only identity and every `admin_actions` row is attributed to `root`. Format is comma-separated `name:token` pairs (e.g. `alice:<hex>,bob:<hex>`); each name becomes the actor recorded in `admin_actions`. A name must match `[A-Za-z0-9_-]{1,32}`, and a malformed entry is skipped (with a `console.warn`) rather than rejecting the whole secret. |
| `TICKET_SECRET` | Browser-direct asset upload answers 500 `upload_disabled`. The single-request publish endpoint (`POST /api/v1/themes/:theme/configs`) keeps working, so an unset secret degrades rather than breaks. |

Generate `TICKET_SECRET` with `head -c32 /dev/urandom | xxd -p -c64`. Rotating
it invalidates outstanding upload tickets; they live 30 minutes, so a rotation
can at worst make someone's in-flight publish fail and need retrying.

## `hub/` notices and schema policy

Both are admin actions, recorded in `admin_actions`, and both have a panel in
`/admin` (通知 / Schema 策略). Routers pull `GET /api/v1/notices?theme=aurora&schema=N`
on their own schedule and the response is cacheable for 5 minutes, so a new
notice or a revoke is not instant.

Issue a notice. `level` is `info` (in-app inbox only), `warning` or `critical`
(also a global LuCI banner); `audience` is `all` or `creators`; `theme` is
`aurora` or `*`. `title`/`body` are the English default and `i18n` carries
per-locale overrides. `url` must be empty, `https://…`, or a LuCI path starting
with `admin/`. `min_schema`/`max_schema`/`starts_at`/`expires_at` are optional;
a timestamp without a zone is read as UTC. `body` and each `i18n.*.body` are a
Markdown subset (up to 4000 characters) that the hub stores and returns as
written; the renderer's source of truth is `applications/luci-app-aurora-config`
(`.dev/src/resource/utils/markdown.js`), and the console preview's copy
`cloud/hub/site/admin/markdown-core.js` is regenerated with
`node cloud/hub/scripts/sync-markdown.mjs` (`--check` reports drift in CI).

```sh
curl -X POST "https://$HUB_HOST/api/v1/admin/notices" \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H "content-type: application/json" \
  -d '{"theme":"aurora","level":"warning","audience":"creators",
       "title":"Schema 1 shares stop listing on 2026-12-01",
       "body":"Open Marketplace and update your shares.",
       "url":"admin/system",
       "i18n":{"zh-cn":{"title":"schema 1 的分享将于 2026-12-01 停止展示"}},
       "max_schema":1,"expires_at":"2026-12-01T00:00:00Z"}'
```

Take one back with `POST /api/v1/admin/notices/<id>/revoke`.

Set a schema policy. `current` lists normally; `deprecated` still lists but
tells the author (via `POST /api/v1/me`) to update before `sunset_at`;
`unsupported` hides that schema's configs from every client that reads a newer
one, while clients still on that schema keep seeing them. A schema with no
policy row counts as `current`, but `compat_summary.current_schema` only looks
at rows — add one for a new schema when it ships.

```sh
curl -X POST "https://$HUB_HOST/api/v1/admin/schemas/aurora/1" \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H "content-type: application/json" \
  -d '{"state":"deprecated","sunset_at":"2026-12-01T00:00:00Z"}'
```

## `hub/` R2 & D1 lifecycle

Retired `pending/`, `approved/`, and `draft/` R2 objects are reclaimed through
three cooperating layers so transient R2 failures or abandoned browser uploads
never strand orphaned bytes:

1. **Transactional `r2_cleanup_queue` + immediate delete**: Every D1 batch that
   retires R2 objects (draft commit, author update/delete, moderation
   approve/reject, or admin `/purge`) records the retired keys in
   `r2_cleanup_queue` atomically alongside the row transition and attempts an
   immediate `R2.delete`. Failed deletes stay queued with `attempts` and
   `last_error` (and retrying `POST /api/v1/admin/configs/:id/purge` drains any
   remaining queued keys for that config).
2. **Daily Cron Trigger (`17 3 * * *`)**: `runScheduledMaintenance` sweeps
   expired `drafts` older than 24 hours in cursor-paginated batches (up to
   5 × 200 drafts per run with per-draft error isolation), prunes `ip_counters`
   older than 7 days, and drains up to 500 pending keys from `r2_cleanup_queue`.
3. **R2 bucket lifecycle backstop**: Keep one object lifecycle rule on
   `themes-hub-assets` — **delete objects under the `draft/` prefix after 1 day**
   (*R2 → themes-hub-assets → Settings → Object lifecycle rules → Add rule*,
   prefix `draft/`, delete after 1 day) — as an infrastructure-level safety net
   for unreferenced `draft/` uploads.

## Third-party assets

Files in `feed/site/assets` that come from elsewhere, and the terms they
arrive under. The two fonts are distributed under the SIL Open Font License
1.1; this notice is where their required copyright and licence notice
travels.

| File | Source | License |
| --- | --- | --- |
| `geist-mono-variable.woff2` | [vercel/geist-font](https://github.com/vercel/geist-font) (npm `geist@1.3.1`, subset to Latin-1, punctuation, arrows, math operators and box drawing) | SIL OFL 1.1 |
| `shantell-sans-500.woff2` | [Shantell Sans](https://github.com/arrowtype/shantell-sans) (npm `@fontsource/shantell-sans@5.2.5`, latin 500) | SIL OFL 1.1 |
| `neat-annotations.css` (inlined as the first `<style>` in `index.html`) | [syabro/neat-annotations](https://github.com/syabro/neat-annotations) | MIT (original notice kept in the block's header comment) |
| `ambience-blinds.m4a` | ["200714 Early Summer morning birds, Robins House Window" by TRP, freesound.org](https://freesound.org/s/567912/) (100 s excerpt, level-matched, re-encoded AAC mono 64k) | CC0 |
| `ambience-leaves.m4a` | ["AMBTrop_Novo Airão, Amazonas, Brasil" by quehablas, freesound.org](https://freesound.org/s/826495/) (100 s excerpt, level-matched, re-encoded AAC mono 64k) | CC0 |
