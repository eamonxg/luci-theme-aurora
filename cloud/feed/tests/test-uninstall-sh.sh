#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=$PWD
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

# Deliberately put luci-app-aurora-config BEFORE luci-i18n-aurora-config-de in
# the raw placeholder list to prove uninstall.sh itself also enforces i18n-first order.
sed -e 's/__FEED_HOST__/feed.example.test/g' \
    -e 's/__USIGN_FPR__/0b26f36ae0f4106d/g' \
    -e 's/__UNINSTALL_PACKAGES__/luci-app-aurora-config luci-i18n-aurora-config-de luci-mod-dashboard luci-i18n-dashboard-de luci-theme-aurora/g' \
    site/uninstall.sh > "$tmp/uninstall.sh"
sh -n "$tmp/uninstall.sh"

setup() {
  rm -rf "$tmp/root" "$tmp/removed"
  mkdir -p "$tmp/root/etc/opkg/keys" "$tmp/root/etc/apk/keys" "$tmp/root/etc/apk/repositories.d" \
           "$tmp/root/lib/apk/db" "$tmp/root/usr/lib/opkg" "$tmp/root/var/opkg-lists" \
           "$tmp/root/www/luci-static/bootstrap" "$tmp/root/www/luci-static/aurora"
  if [ "$1" = apk ]; then touch "$tmp/root/lib/apk/db/installed"
  else touch "$tmp/root/usr/lib/opkg/status"; fi
  printf '%s\n' 'src/gz other https://other.example/packages' 'src/gz eamonxg https://feed.example.test/snapshots/opkg' > "$tmp/root/etc/opkg/customfeeds.conf"
  printf '%s\n' 'https://other.example/packages.adb' 'https://feed.example.test/snapshots/apk/packages.adb' > "$tmp/root/etc/apk/repositories.d/customfeeds.list"
  touch "$tmp/root/etc/opkg/keys/0b26f36ae0f4106d" "$tmp/root/etc/apk/keys/eamonxg.pem" "$tmp/root/var/opkg-lists/eamonxg"
  : > "$tmp/log"
  : > "$tmp/removed"
}

run_uninstall() {
  local ttyin=${TTY_IN:-}
  if [ -n "$ttyin" ]; then printf '%s' "$ttyin" > "$tmp/ttyin"; else rm -f "$tmp/ttyin"; fi
  set +e
  out=$(env PATH="$REPO/tests/fixtures/fake-bin:$PATH" ROOT="$tmp/root" TTY_DEV="${ttyin:+$tmp/ttyin}" \
    FAKE_LOG="$tmp/log" FAKE_REMOVED_FILE="$tmp/removed" \
    FAKE_INSTALLED="${TEST_INSTALLED:-luci-theme-aurora luci-i18n-aurora-config-de}" \
    "$@" sh "$tmp/uninstall.sh" 2>&1)
  rc=$?
  set -e
}

# 1. Unconfirmed non-TTY uninstall refuses to change anything:
setup opkg
TEST_INSTALLED='luci-theme-aurora luci-i18n-aurora-config-de' run_uninstall
[ "$rc" != 0 ] && ! grep -q 'opkg remove' "$tmp/log" || { echo "unconfirmed uninstall changed packages"; exit 1; }
grep -q 'src/gz eamonxg ' "$tmp/root/etc/opkg/customfeeds.conf"

# 2. Dependency-safe order: luci-i18n-aurora-config-de MUST be removed before luci-app-aurora-config:
setup opkg
TEST_INSTALLED='luci-app-aurora-config luci-i18n-aurora-config-de luci-theme-aurora' \
  run_uninstall YES=1 FAKE_THEME=/luci-static/aurora FAKE_RDEPS='luci-app-aurora-config:luci-i18n-aurora-config-de'
[ "$rc" = 0 ] || { echo "rdep order failed: $out"; exit 1; }
rem_order=$(grep -E '^opkg remove ' "$tmp/log" | tr '\n' '|')
[ "$rem_order" = "opkg remove luci-i18n-aurora-config-de|opkg remove luci-app-aurora-config|opkg remove luci-theme-aurora|" ] \
  || { echo "unexpected removal order: $rem_order"; exit 1; }
grep -qx 'uci set luci.main.mediaurlbase=/luci-static/bootstrap' "$tmp/log"
grep -qx 'src/gz other https://other.example/packages' "$tmp/root/etc/opkg/customfeeds.conf"
[ ! -e "$tmp/root/etc/opkg/keys/0b26f36ae0f4106d" ]
[ ! -e "$tmp/root/var/opkg-lists/eamonxg" ]

# 3. Theme fallback safety when /www/luci-static/bootstrap is NOT installed:
# 3a. Falls back to another installed theme in uci show luci.themes (excluding removed themes):
setup opkg
rm -rf "$tmp/root/www/luci-static/bootstrap"
mkdir -p "$tmp/root/www/luci-static/material"
TEST_INSTALLED='luci-theme-aurora' \
  run_uninstall YES=1 FAKE_THEME=/luci-static/aurora \
  FAKE_LUCI_THEMES=$'luci.themes.Aurora=\'/luci-static/aurora\'\nluci.themes.Material=\'/luci-static/material\''
[ "$rc" = 0 ] || { echo "fallback to material failed: $out"; exit 1; }
grep -qx 'uci set luci.main.mediaurlbase=/luci-static/material' "$tmp/log" || { echo "expected fallback to material"; cat "$tmp/log"; exit 1; }

# 3b. When neither bootstrap nor any other installed theme exists, skips changing mediaurlbase with warning:
setup opkg
rm -rf "$tmp/root/www/luci-static/bootstrap"
TEST_INSTALLED='luci-theme-aurora' \
  run_uninstall YES=1 FAKE_THEME=/luci-static/aurora \
  FAKE_LUCI_THEMES="luci.themes.Aurora='/luci-static/aurora'"
[ "$rc" = 0 ] || { echo "no-fallback uninstall failed: $out"; exit 1; }
! grep -q 'uci set luci.main.mediaurlbase=' "$tmp/log" || { echo "must not point mediaurlbase at missing theme"; cat "$tmp/log"; exit 1; }
grep -q 'WARNING: active theme /luci-static/aurora is being removed' <<<"$out" || { echo "expected warning when no fallback theme exists"; exit 1; }

# 4. Shared package ownership protection (/etc/aurora/feed-installed):
# 4a. Unrecorded luci-mod-dashboard is NOT auto-removed under YES=1:
setup opkg
mkdir -p "$tmp/root/etc/aurora"
printf 'luci-theme-aurora\n' > "$tmp/root/etc/aurora/feed-installed"
TEST_INSTALLED='luci-theme-aurora luci-mod-dashboard luci-i18n-dashboard-de' \
  run_uninstall YES=1
[ "$rc" = 0 ] || { echo "$out"; exit 1; }
grep -qx 'opkg remove luci-theme-aurora' "$tmp/log"
! grep -q 'opkg remove luci-mod-dashboard' "$tmp/log" || { echo "unowned luci-mod-dashboard must not be removed under YES=1"; exit 1; }
! grep -q 'opkg remove luci-i18n-dashboard-de' "$tmp/log" || { echo "unowned luci-i18n-dashboard-de must not be removed under YES=1"; exit 1; }
[ ! -e "$tmp/root/etc/aurora/feed-installed" ] || { echo "feed-installed must be removed once owned packages are uninstalled"; exit 1; }

# 4b. Recorded luci-mod-dashboard IS removed under YES=1, and feed-installed is cleaned up:
setup opkg
mkdir -p "$tmp/root/etc/aurora"
printf 'luci-theme-aurora\nluci-mod-dashboard\nluci-i18n-dashboard-de\n' > "$tmp/root/etc/aurora/feed-installed"
TEST_INSTALLED='luci-theme-aurora luci-mod-dashboard luci-i18n-dashboard-de' \
  run_uninstall YES=1 FAKE_RDEPS='luci-mod-dashboard:luci-i18n-dashboard-de'
[ "$rc" = 0 ] || { echo "$out"; exit 1; }
grep -qx 'opkg remove luci-i18n-dashboard-de' "$tmp/log"
grep -qx 'opkg remove luci-mod-dashboard' "$tmp/log"
[ ! -e "$tmp/root/etc/aurora/feed-installed" ] || { echo "feed-installed must be cleaned up"; exit 1; }

# 4c. FORCE_ALL=1 removes unrecorded shared packages too:
setup opkg
TEST_INSTALLED='luci-mod-dashboard' run_uninstall YES=1 FORCE_ALL=1
[ "$rc" = 0 ] || { echo "$out"; exit 1; }
grep -qx 'opkg remove luci-mod-dashboard' "$tmp/log"

# 4d. Interactive TTY prompts for unowned shared package:
setup opkg
TTY_IN=$'n\ny\n' TEST_INSTALLED='luci-theme-aurora luci-mod-dashboard' run_uninstall
[ "$rc" = 0 ] || { echo "$out"; exit 1; }
grep -qx 'opkg remove luci-theme-aurora' "$tmp/log"
! grep -q 'opkg remove luci-mod-dashboard' "$tmp/log" || { echo "declined shared package must be kept"; exit 1; }

# 5. APK removal & feed cleanup:
setup apk
TEST_INSTALLED='luci-theme-aurora luci-i18n-aurora-config-de' run_uninstall YES=1
[ "$rc" = 0 ] || { echo "$out"; exit 1; }
grep -qx 'apk del luci-theme-aurora' "$tmp/log"
grep -qx 'apk del luci-i18n-aurora-config-de' "$tmp/log"
grep -qx 'https://other.example/packages.adb' "$tmp/root/etc/apk/repositories.d/customfeeds.list"
[ ! -e "$tmp/root/etc/apk/keys/eamonxg.pem" ]

# 6. Failed package removal aborts before removing feed config/key:
setup opkg
TEST_INSTALLED='luci-theme-aurora' run_uninstall YES=1 FAKE_FAIL=luci-theme-aurora
[ "$rc" != 0 ] || { echo "failed package removal should stop"; exit 1; }
grep -q 'src/gz eamonxg ' "$tmp/root/etc/opkg/customfeeds.conf"
[ -e "$tmp/root/etc/opkg/keys/0b26f36ae0f4106d" ]
