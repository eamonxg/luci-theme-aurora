#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
mkdir -p "$tmp/live/snapshots/apk"
printf 'AAA' > "$tmp/live/snapshots/apk/alpha-1.0.apk"
printf 'BBB' > "$tmp/live/snapshots/apk/luci-i18n-alpha-de-1.0.apk"
printf 'OLD_KEEP' > "$tmp/live/snapshots/apk/beta-0.9.apk"
printf 'OLD_EXP' > "$tmp/live/snapshots/apk/gamma-0.8.apk"
sha() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }

cat > "$tmp/live.json" <<EOS
{"channels":{"snapshots":{"apk":[
  {"pkg":"alpha","source":"alpha","file":"alpha-1.0.apk","sha256":"$(sha "$tmp/live/snapshots/apk/alpha-1.0.apk")"},
  {"pkg":"luci-i18n-alpha-de","source":"alpha","file":"luci-i18n-alpha-de-1.0.apk","sha256":"$(sha "$tmp/live/snapshots/apk/luci-i18n-alpha-de-1.0.apk")"}],"opkg":[]}},
 "arches":{},
 "retained":[
  {"file":"beta-0.9.apk","dir":"snapshots/apk","sha256":"$(sha "$tmp/live/snapshots/apk/beta-0.9.apk")","size":8,"expires_at":"2099-01-01T00:00:00Z"},
  {"file":"gamma-0.8.apk","dir":"snapshots/apk","sha256":"$(sha "$tmp/live/snapshots/apk/gamma-0.8.apk")","size":7,"expires_at":"2000-01-01T00:00:00Z"}]}
EOS
cat > "$tmp/plan.json" <<'EOS'
{"cells":[{"id":"apk-noarch","fmt":"apk","dir":"snapshots/apk","build":[],"reuse":["alpha"]}]}
EOS
python3 -m http.server -d "$tmp/live" 18081 >/dev/null 2>&1 & srv=$!; trap 'kill $srv 2>/dev/null; wait $srv 2>/dev/null || true; rm -rf "$tmp"' EXIT; sleep 1
scripts/fetch-unchanged.sh "$tmp/plan.json" "$tmp/live.json" http://127.0.0.1:18081 "$tmp/cache"
[ "$(cat "$tmp/cache/snapshots/apk/alpha-1.0.apk")" = AAA ] || { echo "file"; exit 1; }
[ "$(cat "$tmp/cache/snapshots/apk/luci-i18n-alpha-de-1.0.apk")" = BBB ] || { echo "i18n sibling"; exit 1; }
[ "$(cat "$tmp/cache/.prev/snapshots/apk/beta-0.9.apk")" = OLD_KEEP ] || { echo "unexpired retained binary must be carried forward"; exit 1; }
[ ! -e "$tmp/cache/.prev/snapshots/apk/gamma-0.8.apk" ] || { echo "expired retained binary must be dropped"; exit 1; }

# Verify original expires_at is preserved across consecutive retain-prev + gen-manifest runs:
mkdir -p "$tmp/dist/snapshots/apk"
echo '{"sdk":"25.12.5","arch":"noarch","pkg_type":"apk","packages":[]}' > "$tmp/dist/snapshots/apk/build-info.json"
scripts/retain-prev.sh "$tmp/cache" "$tmp/dist"
scripts/gen-manifest.sh "$tmp/dist" eamonxg '{"apk":"25.12.5"}'
[ "$(jq -r '.retained | length' "$tmp/dist/manifest.json")" = "1" ] || { echo "expected 1 retained entry"; exit 1; }
[ "$(jq -r '.retained[0].expires_at' "$tmp/dist/manifest.json")" = "2099-01-01T00:00:00Z" ] || { echo "original expires_at must be preserved"; exit 1; }

printf 'BAD' > "$tmp/live/snapshots/apk/alpha-1.0.apk"; rm -f "$tmp/cache/snapshots/apk/alpha-1.0.apk"
if scripts/fetch-unchanged.sh "$tmp/plan.json" "$tmp/live.json" http://127.0.0.1:18081 "$tmp/cache" 2>/dev/null; then echo "sha mismatch must fail"; exit 1; fi
