#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/dist" "$tmp/site/assets"; echo a > "$tmp/site/assets/a.css"
cat > "$tmp/dist/manifest.json" <<'EOS'
{"generated":"t","feed":"eamonxg","sdk":{"apk":"25.12.5","opkg":"24.10.4"},"built":{"snapshots":{"apk":"t","opkg":"t"}},
 "channels":{"snapshots":{"apk":[{"pkg":"luci-theme-aurora"},{"pkg":"luci-i18n-aurora-config-de"},{"pkg":"luci-app-aurora-config"}],"opkg":[{"pkg":"luci-theme-aurora"}]}},
 "arches":{"aarch64_cortex-a53":{"apk":[{"pkg":"luci-theme-aurora"},{"pkg":"hello-arch"}],"opkg":[]},"x86_64":{"apk":[{"pkg":"luci-theme-aurora"}],"opkg":[]}}}
EOS
printf '<p>__FEED_HOST__ __PACKAGES__ __ARCHES__ __UNINSTALL_PACKAGES__</p>\n' > "$tmp/site/index.html"
printf 'HOST="__FEED_HOST__"\nFPR="__USIGN_FPR__"\nAPK_FPR="__APK_FPR__"\nUSHA="__USIGN_SHA256__"\nASHA="__APK_SHA256__"\nALL="__PACKAGES__"\nARCHES="__ARCHES__"\n__ARCH_PACKAGES__\n' > "$tmp/site/install.sh"
printf 'HOST="__FEED_HOST__"\nFPR="__USIGN_FPR__"\nALL="__UNINSTALL_PACKAGES__"\n' > "$tmp/site/uninstall.sh"
printf '/x\n  A: b\n' > "$tmp/site/_headers"
scripts/render-site.sh "$tmp/site" "$tmp/dist" feed.example fpr123 SHA256:apk
grep -q 'ALL="luci-app-aurora-config luci-theme-aurora"' "$tmp/dist/install.sh" || { echo "packages: $(grep ALL= "$tmp/dist/install.sh")"; exit 1; }
# luci-i18n-* MUST sort ahead of luci-app-* and luci-theme-* in uninstall list:
grep -q 'luci-i18n-aurora-config-de hello-arch luci-app-aurora-config luci-theme-aurora' "$tmp/dist/index.html" || { echo "uninstall package order in index.html: $(cat "$tmp/dist/index.html")"; exit 1; }
grep -q 'ALL="luci-i18n-aurora-config-de hello-arch luci-app-aurora-config luci-theme-aurora"' "$tmp/dist/uninstall.sh" || { echo "uninstall script package order: $(cat "$tmp/dist/uninstall.sh")"; exit 1; }
grep -qE '^USHA="[0-9a-f]{64}"$' "$tmp/dist/install.sh" || { echo "missing usign sha256"; exit 1; }
grep -qE '^ASHA="[0-9a-f]{64}"$' "$tmp/dist/install.sh" || { echo "missing apk sha256"; exit 1; }
grep -q 'ARCHES="aarch64_cortex-a53 x86_64"' "$tmp/dist/install.sh" || { echo "arches"; exit 1; }
grep -q '^arch_extra() {' "$tmp/dist/install.sh" || { echo "arch_extra fn"; exit 1; }
sed -n '/^arch_extra() {/,/^}/p' "$tmp/dist/install.sh" > "$tmp/fn.sh"
( . "$tmp/fn.sh"; [ "$(arch_extra aarch64_cortex-a53)" = "hello-arch" ] && [ -z "$(arch_extra x86_64)" ] && [ -z "$(arch_extra mips_24kc)" ] ) || { echo "arch_extra values"; exit 1; }
grep -q 'feed.example' "$tmp/dist/index.html" && ! grep -q '__' "$tmp/dist/index.html" && ! grep -q '__' "$tmp/dist/install.sh" && ! grep -q '__' "$tmp/dist/uninstall.sh" || { echo "residue"; exit 1; }
