#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/art/apk-noarch" "$tmp/art/apk-x86_64" "$tmp/cache/snapshots/apk"
printf 'N' > "$tmp/art/apk-noarch/beta-2.0.apk"
cat > "$tmp/art/apk-noarch/build-info.json" <<'EOS'
{"sdk":"25.12.5","arch":"x86_64","pkg_type":"apk","packages":[{"pkg":"beta","kind":"local","ref":"","declared_arch":"all","files":[{"file":"beta-2.0.apk","name":"beta","version":"2.0","arch":"noarch","size":1,"sha256":"x"}]}]}
EOS
mkdir -p "$tmp/art/apk-noarch-luci"; printf 'D' > "$tmp/art/apk-noarch-luci/dash-3.0.apk"
cat > "$tmp/art/apk-noarch-luci/build-info.json" <<'EOS'
{"sdk":"25.12.5","arch":"x86_64","pkg_type":"apk","packages":[{"pkg":"dash","kind":"feed","ref":"d","declared_arch":"all","files":[{"file":"dash-3.0.apk","name":"dash","version":"3.0","arch":"noarch","size":1,"sha256":"z"}]}]}
EOS
printf 'X' > "$tmp/art/apk-x86_64/hello-arch-1.0.apk"
cat > "$tmp/art/apk-x86_64/build-info.json" <<'EOS'
{"sdk":"25.12.5","arch":"x86_64","pkg_type":"apk","packages":[{"pkg":"hello-arch","kind":"repo","ref":"h","declared_arch":"any","files":[{"file":"hello-arch-1.0.apk","name":"hello-arch","version":"1.0","arch":"x86_64","size":1,"sha256":"y"}]}]}
EOS
printf 'A' > "$tmp/cache/snapshots/apk/alpha-1.0.apk"
cat > "$tmp/live.json" <<'EOS'
{"sdk":{"apk":"25.12.5"},"channels":{"snapshots":{"apk":[{"pkg":"alpha","source":"alpha","file":"alpha-1.0.apk","version":"1.0","arch":"noarch","size":1,"sha256":"a","ref":"r","build_key":"bk-alpha"}],"opkg":[]}},"arches":{}}
EOS
cat > "$tmp/plan.json" <<'EOS'
{"sdk":{"apk":"25.12.5"},
 "packages":[{"pkg":"beta","ref":"sha-beta","subpath":"themes/beta","source_tree":"st-beta","formats":null}],
 "cells":[
 {"id":"apk-noarch","fmt":"apk","sdk":"25.12.5","target":"noarch","arch":"x86_64","dir":"snapshots/apk","build":[{"pkg":"beta"}],"reuse":["alpha"],"build_keys":{"alpha":"bk-alpha","beta":"bk-beta"}},
 {"id":"apk-noarch-luci","fmt":"apk","sdk":"25.12.5","target":"noarch","arch":"x86_64","dir":"snapshots/apk","override":"luci@d","build":[{"pkg":"dash"}],"reuse":[],"build_keys":{"dash":"bk-dash"}},
 {"id":"apk-x86_64","fmt":"apk","sdk":"25.12.5","target":"x86_64","arch":"x86_64","dir":"snapshots/apk/x86_64","build":[{"pkg":"hello-arch"}],"reuse":[],"build_keys":{"hello-arch":"bk-hello"}}]}
EOS
scripts/assemble.sh "$tmp/plan.json" "$tmp/art" "$tmp/cache" "$tmp/live.json" "$tmp/dist"
[ -f "$tmp/dist/snapshots/apk/beta-2.0.apk" ] && [ -f "$tmp/dist/snapshots/apk/alpha-1.0.apk" ] && [ -f "$tmp/dist/snapshots/apk/dash-3.0.apk" ] || { echo "noarch dir must merge both cells"; exit 1; }
[ "$(jq -r '.packages|length' "$tmp/dist/snapshots/apk/build-info.json")" = 3 ] || { echo "noarch build-info merged"; exit 1; }
[ ! -e "$tmp/dist/snapshots/apk/hello-arch-1.0.apk" ] || { echo "arch pkg must not be in noarch dir"; exit 1; }
for f in beta-2.0.apk alpha-1.0.apk dash-3.0.apk hello-arch-1.0.apk; do [ -f "$tmp/dist/snapshots/apk/x86_64/$f" ] || { echo "arch dir missing $f"; exit 1; }; done
bi="$tmp/dist/snapshots/apk/x86_64/build-info.json"
[ "$(jq -r '.packages|length' "$bi")" = 4 ] || { echo "merged packages: $(jq -c '[.packages[].pkg]' "$bi")"; exit 1; }
[ "$(jq -r '.packages[]|select(.pkg=="alpha")|.files[0].sha256' "$bi")" = a ] || { echo "reused entry from live manifest"; exit 1; }
[ "$(jq -r '.packages[]|select(.pkg=="alpha")|.files[0].build_key' "$bi")" = "bk-alpha" ] || { echo "reused entry build_key preserved"; exit 1; }
[ "$(jq -r '.packages[]|select(.pkg=="beta")|.ref' "$bi")" = "sha-beta" ] || { echo "local build ref backfilled from plan"; exit 1; }
[ "$(jq -r '.packages[]|select(.pkg=="beta")|.subpath' "$bi")" = "themes/beta" ] || { echo "local build subpath backfilled from plan"; exit 1; }
[ "$(jq -r '.packages[]|select(.pkg=="beta")|.source_tree' "$bi")" = "st-beta" ] || { echo "local build source_tree backfilled from plan"; exit 1; }
[ "$(jq -r '.packages[]|select(.pkg=="beta")|.files[0].build_key' "$bi")" = "bk-beta" ] || { echo "built file build_key attached from plan"; exit 1; }
[ "$(jq -r '.arch' "$bi")" = x86_64 ] || { echo "arch"; exit 1; }
[ "$(jq -r '.arch' "$tmp/dist/snapshots/apk/build-info.json")" = noarch ] || { echo "noarch label"; exit 1; }

# Default STRICT_VERSION_BUMP (=1 when unset) MUST fail closed when a rebuilt
# package emits an identical filename with a differing sha256:
cat > "$tmp/live-collide.json" <<'EOS'
{"sdk":{"apk":"25.12.5"},"channels":{"snapshots":{"apk":[{"pkg":"beta","source":"beta","file":"beta-2.0.apk","version":"2.0","arch":"noarch","size":1,"sha256":"old-sha"}],"opkg":[]}},"arches":{}}
EOS
cat > "$tmp/plan-collide.json" <<'EOS'
{"sdk":{"apk":"25.12.5"},"cells":[{"id":"apk-noarch","fmt":"apk","sdk":"25.12.5","target":"noarch","arch":"x86_64","dir":"snapshots/apk","build":[{"pkg":"beta"}],"reuse":[]}]}
EOS
if (unset STRICT_VERSION_BUMP; scripts/assemble.sh "$tmp/plan-collide.json" "$tmp/art" "$tmp/cache" "$tmp/live-collide.json" "$tmp/dist-collide" 2>/dev/null); then
  echo "default assemble.sh must reject identical filename with differing sha256"
  exit 1
fi

# Identical filename with identical sha256 is reproducible and must pass:
cat > "$tmp/live-same.json" <<'EOS'
{"sdk":{"apk":"25.12.5"},"channels":{"snapshots":{"apk":[{"pkg":"beta","source":"beta","file":"beta-2.0.apk","version":"2.0","arch":"noarch","size":1,"sha256":"x"}],"opkg":[]}},"arches":{}}
EOS
(unset STRICT_VERSION_BUMP; scripts/assemble.sh "$tmp/plan-collide.json" "$tmp/art" "$tmp/cache" "$tmp/live-same.json" "$tmp/dist-same")

# Explicit STRICT_VERSION_BUMP=0 opt-out warns instead of failing:
STRICT_VERSION_BUMP=0 scripts/assemble.sh "$tmp/plan-collide.json" "$tmp/art" "$tmp/cache" "$tmp/live-collide.json" "$tmp/dist-optout" 2>"$tmp/warn.err"
grep -q '^warning: assemble: rebuilt package overwrites identical filename' "$tmp/warn.err" || { echo "STRICT_VERSION_BUMP=0 must emit warning"; exit 1; }

# Unchanged luci-i18n-* (same PKG_PO_VERSION filename as live.json) reuses the
# previously signed binary from cache/.prev under STRICT_VERSION_BUMP=1 so ECDSA
# signature nonces never cause hash drift on CDN:
mkdir -p "$tmp/art-i18n/apk-noarch" "$tmp/cache/.prev/snapshots/apk"
printf 'NEW_MAIN' > "$tmp/art-i18n/apk-noarch/luci-app-foo-1.3.1-r1.apk"
printf 'NEW_SIG_NONCE' > "$tmp/art-i18n/apk-noarch/luci-i18n-foo-de-27.002~abc.apk"
printf 'PREV_SIGNED_I18N' > "$tmp/cache/.prev/snapshots/apk/luci-i18n-foo-de-27.002~abc.apk"
cat > "$tmp/art-i18n/apk-noarch/build-info.json" <<'EOS'
{"sdk":"25.12.5","arch":"x86_64","pkg_type":"apk","packages":[{"pkg":"luci-app-foo","kind":"local","ref":"","declared_arch":"all","files":[{"file":"luci-app-foo-1.3.1-r1.apk","name":"luci-app-foo","version":"1.3.1-r1","arch":"noarch","size":8,"sha256":"new-main-sha"},{"file":"luci-i18n-foo-de-27.002~abc.apk","name":"luci-i18n-foo-de","version":"27.002~abc","arch":"noarch","size":13,"sha256":"new-i18n-nonce"}]}]}
EOS
cat > "$tmp/live-i18n.json" <<'EOS'
{"sdk":{"apk":"25.12.5"},"channels":{"snapshots":{"apk":[{"pkg":"luci-app-foo","source":"luci-app-foo","file":"luci-app-foo-1.3.0-r1.apk","version":"1.3.0-r1","arch":"noarch","size":8,"sha256":"old-main-sha"},{"pkg":"luci-i18n-foo-de","source":"luci-app-foo","file":"luci-i18n-foo-de-27.002~abc.apk","version":"27.002~abc","arch":"noarch","size":16,"sha256":"prev-i18n-sha"}],"opkg":[]}},"arches":{}}
EOS
cat > "$tmp/plan-i18n.json" <<'EOS'
{"sdk":{"apk":"25.12.5"},"cells":[{"id":"apk-noarch","fmt":"apk","sdk":"25.12.5","target":"noarch","arch":"x86_64","dir":"snapshots/apk","build":[{"pkg":"luci-app-foo"}],"reuse":[]}]}
EOS
STRICT_VERSION_BUMP=1 scripts/assemble.sh "$tmp/plan-i18n.json" "$tmp/art-i18n" "$tmp/cache" "$tmp/live-i18n.json" "$tmp/dist-i18n"
[ "$(cat "$tmp/dist-i18n/snapshots/apk/luci-i18n-foo-de-27.002~abc.apk")" = "PREV_SIGNED_I18N" ] || { echo "unchanged luci-i18n-* must reuse cached signed bytes"; exit 1; }
[ "$(jq -r '.packages[0].files[]|select(.name=="luci-i18n-foo-de")|.sha256' "$tmp/dist-i18n/snapshots/apk/build-info.json")" = "prev-i18n-sha" ] || { echo "reused luci-i18n-* must preserve live sha256"; exit 1; }
! jq -e '.packages[0].files[]|has("_reuse_path")' "$tmp/dist-i18n/snapshots/apk/build-info.json" | grep -q true || { echo "_reuse_path must not leak into build-info.json"; exit 1; }

# Main package rebuilt solely due to langs change (identical source_tree + sdk)
# reuses its cached signed binary while refreshing build_key; differing source_tree
# with identical filename MUST still fail under STRICT_VERSION_BUMP=1:
mkdir -p "$tmp/art-langs/apk-noarch"
printf 'RESIGNED_MAIN' > "$tmp/art-langs/apk-noarch/luci-app-foo-1.3.1-r1.apk"
printf 'PREV_SIGNED_MAIN' > "$tmp/cache/.prev/snapshots/apk/luci-app-foo-1.3.1-r1.apk"
cat > "$tmp/art-langs/apk-noarch/build-info.json" <<'EOS'
{"sdk":"25.12.5","arch":"x86_64","pkg_type":"apk","packages":[{"pkg":"luci-app-foo","kind":"local","ref":"","declared_arch":"all","files":[{"file":"luci-app-foo-1.3.1-r1.apk","name":"luci-app-foo","version":"1.3.1-r1","arch":"noarch","size":13,"sha256":"resigned-nonce-sha"}]}]}
EOS
cat > "$tmp/live-langs.json" <<'EOS'
{"sdk":{"apk":"25.12.5"},"channels":{"snapshots":{"apk":[{"pkg":"luci-app-foo","source":"luci-app-foo","file":"luci-app-foo-1.3.1-r1.apk","version":"1.3.1-r1","arch":"noarch","size":16,"sha256":"prev-main-sha","source_tree":"st-same","build_key":"bk-old"}],"opkg":[]}},"arches":{}}
EOS
cat > "$tmp/plan-langs-same.json" <<'EOS'
{"sdk":{"apk":"25.12.5"},"packages":[{"pkg":"luci-app-foo","ref":"sha-foo","subpath":"applications/luci-app-foo","source_tree":"st-same","formats":null}],"cells":[{"id":"apk-noarch","fmt":"apk","sdk":"25.12.5","target":"noarch","arch":"x86_64","dir":"snapshots/apk","build":[{"pkg":"luci-app-foo"}],"reuse":[],"build_keys":{"luci-app-foo":"bk-new"}}]}
EOS
STRICT_VERSION_BUMP=1 scripts/assemble.sh "$tmp/plan-langs-same.json" "$tmp/art-langs" "$tmp/cache" "$tmp/live-langs.json" "$tmp/dist-langs-same"
[ "$(cat "$tmp/dist-langs-same/snapshots/apk/luci-app-foo-1.3.1-r1.apk")" = "PREV_SIGNED_MAIN" ] || { echo "identical source_tree main pkg must reuse cached signed bytes"; exit 1; }
[ "$(jq -r '.packages[0].files[0].sha256' "$tmp/dist-langs-same/snapshots/apk/build-info.json")" = "prev-main-sha" ] || { echo "reused main pkg must preserve live sha256"; exit 1; }
[ "$(jq -r '.packages[0].files[0].build_key' "$tmp/dist-langs-same/snapshots/apk/build-info.json")" = "bk-new" ] || { echo "reused main pkg must update build_key"; exit 1; }

jq '.packages[0].source_tree = "st-edited"' "$tmp/plan-langs-same.json" > "$tmp/plan-langs-diff.json"
if STRICT_VERSION_BUMP=1 scripts/assemble.sh "$tmp/plan-langs-diff.json" "$tmp/art-langs" "$tmp/cache" "$tmp/live-langs.json" "$tmp/dist-langs-diff" 2>/dev/null; then
  echo "edited source_tree without version bump MUST fail under STRICT_VERSION_BUMP=1"
  exit 1
fi
