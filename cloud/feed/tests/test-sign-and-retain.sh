#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

# 1. Host-side post-build APK signing updates binary bytes + build-info.json size/sha256:
test_key=$(openssl ecparam -name prime256v1 -genkey -noout 2>/dev/null)

cat > "$tmp/fake-apk" <<'EOS'
#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  adbsign)
    [ "$2" = "--allow-untrusted" ] && [ "$3" = "--reset-signatures" ] && [ "$4" = "--sign-key" ] && [ -s "$5" ]
    if [ "${FAKE_TRUNCATE:-0}" = "1" ]; then
      printf 'TRUNC' > "$6"
    else
      printf '\nSIGNED' >> "$6"
    fi
    ;;
  verify)
    [ "$2" = "--root" ] && [ -d "$3" ] && [ "$4" = "--keys-dir" ] && [ -s "$5/signing.pub" ] && [ -s "$6" ]
    ;;
  extract)
    [ "$2" = "--root" ] && [ -d "$3" ] && [ "$4" = "--keys-dir" ] && [ -s "$5/signing.pub" ] && [ "$6" = "--destination" ] && [ -d "$7" ] && [ -s "$8" ]
    ;;
  *)
    echo "unexpected fake-apk subcommand: $1" >&2
    exit 1
    ;;
esac
EOS
chmod +x "$tmp/fake-apk"

mkdir -p "$tmp/art/apk-noarch"
printf 'RAW_APK' > "$tmp/art/apk-noarch/luci-theme-aurora-1.5.0-r1.apk"
cat > "$tmp/art/apk-noarch/build-info.json" <<'EOS'
{"sdk":"25.12.5","arch":"x86_64","pkg_type":"apk","packages":[{"pkg":"luci-theme-aurora","kind":"repo","ref":"a","declared_arch":"all","files":[{"file":"luci-theme-aurora-1.5.0-r1.apk","name":"luci-theme-aurora","version":"1.5.0-r1","arch":"noarch","size":7,"sha256":"0000"}]}]}
EOS

APK_KEY="$test_key" scripts/sign-apks.sh "$tmp/fake-apk" "$tmp/art"
want_sha=$(if command -v sha256sum >/dev/null 2>&1; then sha256sum "$tmp/art/apk-noarch/luci-theme-aurora-1.5.0-r1.apk" | awk '{print $1}'; else shasum -a 256 "$tmp/art/apk-noarch/luci-theme-aurora-1.5.0-r1.apk" | awk '{print $1}'; fi)
got_sha=$(jq -r '.packages[0].files[0].sha256' "$tmp/art/apk-noarch/build-info.json")
got_size=$(jq -r '.packages[0].files[0].size' "$tmp/art/apk-noarch/build-info.json")
[ "$got_sha" = "$want_sha" ] || { echo "sign-apks did not update sha256 in build-info.json ($got_sha != $want_sha)"; exit 1; }
[ "$got_size" = "14" ] || { echo "sign-apks did not update size in build-info.json ($got_size)"; exit 1; }

# 1b. Size-drop guard rejects an .apk truncated by adbsign:
mkdir -p "$tmp/art-trunc/apk-noarch"
dd if=/dev/zero bs=8192 count=1 2>/dev/null > "$tmp/art-trunc/apk-noarch/big-1.0.0-r1.apk"
if FAKE_TRUNCATE=1 APK_KEY="$test_key" scripts/sign-apks.sh "$tmp/fake-apk" "$tmp/art-trunc" 2>/dev/null; then
  echo "sign-apks must reject suspiciously truncated .apk"
  exit 1
fi

# 2. N-1 retention copies previous non-colliding binaries without overwriting current N,
#    and records retained metadata consumed by gen-manifest.sh into manifest.json:
mkdir -p "$tmp/cache/.prev/snapshots/apk" "$tmp/dist/snapshots/apk"
printf 'OLD_V1' > "$tmp/cache/.prev/snapshots/apk/luci-theme-aurora-1.4.0-r1.apk"
printf 'OLD_COLLIDE' > "$tmp/cache/.prev/snapshots/apk/luci-theme-aurora-1.5.0-r1.apk"
printf 'NEW_V2' > "$tmp/dist/snapshots/apk/luci-theme-aurora-1.5.0-r1.apk"
cp "$tmp/art/apk-noarch/build-info.json" "$tmp/dist/snapshots/apk/build-info.json"
scripts/retain-prev.sh "$tmp/cache" "$tmp/dist"
[ "$(cat "$tmp/dist/snapshots/apk/luci-theme-aurora-1.4.0-r1.apk")" = "OLD_V1" ] || { echo "N-1 binary not retained"; exit 1; }
[ "$(cat "$tmp/dist/snapshots/apk/luci-theme-aurora-1.5.0-r1.apk")" = "NEW_V2" ] || { echo "current N binary overwritten"; exit 1; }
[ -f "$tmp/dist/.retained.json" ] || { echo ".retained.json not written by retain-prev.sh"; exit 1; }
scripts/gen-manifest.sh "$tmp/dist" eamonxg '{"apk":"25.12.5"}'
[ ! -e "$tmp/dist/.retained.json" ] || { echo ".retained.json dotfile must be cleaned up by gen-manifest.sh"; exit 1; }
[ "$(jq -r '.retained | length' "$tmp/dist/manifest.json")" = "1" ] || { echo "retained entry missing from manifest.json"; exit 1; }
[ "$(jq -r '.retained[0].file' "$tmp/dist/manifest.json")" = "luci-theme-aurora-1.4.0-r1.apk" ] || { echo "wrong retained filename"; exit 1; }
[ "$(jq -r '.retained[0].dir' "$tmp/dist/manifest.json")" = "snapshots/apk" ] || { echo "wrong retained dir"; exit 1; }
[ "$(jq -r '.retained[0].size' "$tmp/dist/manifest.json")" = "6" ] || { echo "wrong retained size"; exit 1; }
[ -n "$(jq -r '.retained[0].expires_at' "$tmp/dist/manifest.json")" ] || { echo "missing retained expires_at"; exit 1; }

# 3. Default assemble.sh (STRICT_VERSION_BUMP defaults to 1) catches overwriting an identical filename with new bytes:
cat > "$tmp/live.json" <<'EOS'
{"sdk":{"apk":"25.12.5"},"channels":{"snapshots":{"apk":[{"pkg":"luci-theme-aurora","source":"luci-theme-aurora","file":"luci-theme-aurora-1.5.0-r1.apk","version":"1.5.0-r1","arch":"noarch","size":10,"sha256":"different_old_sha"}]}},"arches":{}}
EOS
cat > "$tmp/plan.json" <<'EOS'
{"sdk":{"apk":"25.12.5"},"cells":[{"id":"apk-noarch","fmt":"apk","sdk":"25.12.5","target":"noarch","arch":"x86_64","dir":"snapshots/apk","override":"","build":[{"pkg":"luci-theme-aurora"}],"reuse":[]}]}
EOS
if (unset STRICT_VERSION_BUMP; scripts/assemble.sh "$tmp/plan.json" "$tmp/art" "$tmp/cache" "$tmp/live.json" "$tmp/dist2" 2>/dev/null); then
  echo "default assemble.sh must reject unbumped binary overwrite"
  exit 1
fi
