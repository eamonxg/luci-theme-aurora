#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=$PWD
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
fail=0

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

REAL_FPR=$(scripts/usign-fpr.sh "$REPO/keys/eamonxg.pub")
REAL_APK_FPR="SHA256:$(openssl pkey -pubin -in "$REPO/keys/eamonxg.pem" -outform DER | openssl dgst -sha256 -binary | openssl base64)"
REAL_USIGN_SHA=$(sha256_of "$REPO/keys/eamonxg.pub")
REAL_APK_SHA=$(sha256_of "$REPO/keys/eamonxg.pem")

# Render install.sh the way the site build does, so tests exercise the shipped
# file rather than the placeholder template.
render() { # [arches] [extra packages for aarch64_cortex-a53]
  printf 'arch_extra() { case "$1" in aarch64_cortex-a53) echo "%s" ;; *) echo "" ;; esac; }\n' "${2:-}" > "$tmp/fn.sh"
  sed -e 's/__FEED_HOST__/feed.example.test/g' \
      -e "s/__USIGN_FPR__/$REAL_FPR/g" \
      -e "s|__APK_FPR__|$REAL_APK_FPR|g" \
      -e "s/__USIGN_SHA256__/$REAL_USIGN_SHA/g" \
      -e "s/__APK_SHA256__/$REAL_APK_SHA/g" \
      -e 's/__PACKAGES__/luci-theme-aurora luci-theme-shadcn luci-app-aurora-config/g' \
      -e "s/__ARCHES__/${1:-}/g" \
      "$REPO/site/install.sh" \
    | awk -v f="$tmp/fn.sh" '$0=="__ARCH_PACKAGES__" { while ((getline line < f) > 0) print line; close(f); next } { print }' > "$tmp/install.sh"
  chmod +x "$tmp/install.sh"
}

# setup_sandbox <pm>   pm = apk | opkg
setup_sandbox() {
  rm -rf "$tmp/root" "$tmp/log"
  mkdir -p "$tmp/root/etc" "$tmp/root/lib/apk/db" "$tmp/root/usr/lib/opkg"
  if [ "$1" = apk ]; then touch "$tmp/root/lib/apk/db/installed"
  else touch "$tmp/root/usr/lib/opkg/status"; fi
  cp "$REPO/tests/fixtures/openwrt_release" "$tmp/root/etc/openwrt_release"
  : > "$tmp/log"
}

# run_install <stdin-for-tty|""> [env assignments...]
# Returns the script's exit code in $rc, its output in $out.
run_install() {
  local ttyin=$1; shift
  if [ -n "$ttyin" ]; then printf '%s' "$ttyin" > "$tmp/ttyin"
  else rm -f "$tmp/ttyin"; fi
  set +e
  out=$(env PATH="$REPO/tests/fixtures/fake-bin:$PATH" \
        ROOT="$tmp/root" \
        TTY_DEV="${ttyin:+$tmp/ttyin}" \
        RETRY_SLEEP=0 \
        FAKE_LOG="$tmp/log" \
        "$@" sh "$tmp/install.sh" 2>&1)
  rc=$?
  set -e
}

assert_log() { grep -qxF "$1" "$tmp/log" || { echo "FAIL: expected log line: $1"; cat "$tmp/log"; fail=1; }; }
refute_log() { grep -qxF "$1" "$tmp/log" && { echo "FAIL: unexpected log line: $1"; fail=1; }; return 0; }
assert_out() { grep -qF "$1" <<<"$out" || { echo "FAIL: expected output: $1"; echo "$out"; fail=1; }; }

# --- no controlling terminal: add the feed, print commands, exit 0 -----------
render
setup_sandbox opkg
run_install "" FAKE_AVAIL="luci-theme-aurora=1.1.0"
[ "$rc" = 0 ] || { echo "FAIL: no-tty run exited $rc"; echo "$out"; fail=1; }
assert_log "opkg update"
assert_out "opkg install luci-theme-aurora"
refute_log "opkg install luci-theme-aurora"
grep -q "src/gz eamonxg https://feed.example.test/snapshots/opkg" \
  "$tmp/root/etc/opkg/customfeeds.conf" || { echo "FAIL: feed line not written"; fail=1; }
assert_out "Package manager: opkg  |  arch: aarch64_cortex-a53"

# --- non-root exits early with a clear message -------------------------------
setup_sandbox opkg
run_install "" FAKE_UID=1000
[ "$rc" != 0 ] || { echo "FAIL: non-root run should exit non-zero"; fail=1; }
assert_out "must be run as root"
refute_log "opkg update"

# --- a failed key download explains HTTPS/CA and transient TLS checks --------
setup_sandbox opkg
run_install "" FAKE_WGET_FAIL=1
[ "$rc" != 0 ] || { echo "FAIL: failed download should exit non-zero"; fail=1; }
assert_out "HTTPS/CA support"

# --- tampered or empty signing keys are rejected before touching feed config -
setup_sandbox opkg
mkdir -p "$tmp/root/etc/opkg"
printf 'src/gz existing https://existing.example/opkg\n' > "$tmp/root/etc/opkg/customfeeds.conf"
run_install "" FAKE_BAD_KEY=1
[ "$rc" != 0 ] || { echo "FAIL: tampered usign key must fail"; fail=1; }
assert_out "SHA-256 mismatch"
refute_log "opkg update"
[ "$(cat "$tmp/root/etc/opkg/customfeeds.conf")" = "src/gz existing https://existing.example/opkg" ] \
  || { echo "FAIL: tampered key must not modify customfeeds.conf"; fail=1; }
[ ! -e "$tmp/root/etc/opkg/keys/$REAL_FPR" ] || { echo "FAIL: tampered key must not be installed"; fail=1; }

setup_sandbox apk
run_install "" FAKE_BAD_KEY=1
[ "$rc" != 0 ] || { echo "FAIL: tampered apk key must fail"; fail=1; }
[ ! -e "$tmp/root/etc/apk/keys/eamonxg.pem" ] || { echo "FAIL: tampered apk key must not be installed"; fail=1; }

setup_sandbox apk
run_install "" FAKE_EMPTY_KEY=1
[ "$rc" != 0 ] || { echo "FAIL: empty apk key must fail"; fail=1; }
assert_out "empty"

# --- failed refresh_indexes rolls back feed config and signing key -----------
setup_sandbox opkg
mkdir -p "$tmp/root/etc/opkg/keys"
printf 'src/gz existing https://existing.example/opkg\n' > "$tmp/root/etc/opkg/customfeeds.conf"
printf 'old-key\n' > "$tmp/root/etc/opkg/keys/$REAL_FPR"
run_install "" FAKE_UPDATE_FAIL=1
[ "$rc" != 0 ] || { echo "FAIL: failed refresh_indexes must exit non-zero"; fail=1; }
[ "$(cat "$tmp/root/etc/opkg/customfeeds.conf")" = "src/gz existing https://existing.example/opkg" ] \
  || { echo "FAIL: customfeeds.conf not rolled back after update failure"; fail=1; }
[ "$(cat "$tmp/root/etc/opkg/keys/$REAL_FPR")" = "old-key" ] \
  || { echo "FAIL: key file not rolled back after update failure"; fail=1; }

setup_sandbox apk
run_install "" FAKE_UPDATE_FAIL=1
[ "$rc" != 0 ] || { echo "FAIL: failed apk refresh_indexes must exit non-zero"; fail=1; }
[ ! -e "$tmp/root/etc/apk/keys/eamonxg.pem" ] || { echo "FAIL: new apk key not cleaned up after update failure"; fail=1; }
[ ! -e "$tmp/root/etc/apk/repositories.d/customfeeds.list" ] || { echo "FAIL: new customfeeds.list not cleaned up after update failure"; fail=1; }

# --- the printed listing reflects probed state ------------------------------
setup_sandbox opkg
run_install "" \
  FAKE_INSTALLED="luci-theme-shadcn" \
  FAKE_INSTALLED_VER="luci-theme-shadcn=1.0.1" \
  FAKE_AVAIL="luci-theme-aurora=1.1.0 luci-theme-shadcn=1.0.3 luci-app-aurora-config=2.0.0"
[ "$rc" = 0 ] || { echo "FAIL: listing run exited $rc"; echo "$out"; fail=1; }
assert_out "not installed"
assert_out "installed 1.0.1"
assert_log "opkg list-installed luci-theme-shadcn"
assert_log "opkg list luci-theme-aurora"

# --- the available version is the highest across every configured feed ------
setup_sandbox apk
run_install "" FAKE_AVAIL="luci-theme-shadcn=0.5.1 luci-theme-shadcn=0.5.2"
grep -qE '^  luci-theme-shadcn +0\.5\.2 ' <<<"$out" \
  || { echo "FAIL: apk listing should show the highest available version"; echo "$out"; fail=1; }
setup_sandbox opkg
run_install "" FAKE_AVAIL="luci-theme-shadcn=0.5.1 luci-theme-shadcn=0.5.2"
grep -qE '^  luci-theme-shadcn +0\.5\.2 ' <<<"$out" \
  || { echo "FAIL: opkg listing should show the highest available version"; echo "$out"; fail=1; }

# --- PKGS= picks the verb per package and records only newly installed pkgs --
setup_sandbox apk
run_install "" PKGS="luci-mod-dashboard" \
  FAKE_AVAIL="luci-mod-dashboard=1.0 luci-theme-aurora=1.1.0"
[ "$rc" = 0 ] || { echo "FAIL: single-package run exited $rc"; echo "$out"; fail=1; }
assert_log "apk update"
assert_log "apk add luci-mod-dashboard"
refute_log "apk add luci-theme-aurora"
grep -qxF "luci-mod-dashboard" "$tmp/root/etc/aurora/feed-installed" \
  || { echo "FAIL: newly installed package not recorded in /etc/aurora/feed-installed"; fail=1; }
grep -q 'feed.example.test/snapshots/apk/' "$tmp/root/etc/apk/repositories.d/customfeeds.list" \
  || { echo "FAIL: single-package run did not add feed"; fail=1; }

setup_sandbox opkg
run_install "" YES=1 PKGS="luci-theme-aurora luci-theme-shadcn" \
  FAKE_INSTALLED="luci-theme-shadcn" \
  FAKE_INSTALLED_VER="luci-theme-shadcn=1.0.1" \
  FAKE_AVAIL="luci-theme-aurora=1.1.0 luci-theme-shadcn=1.0.3"
[ "$rc" = 0 ] || { echo "FAIL: PKGS run exited $rc"; echo "$out"; fail=1; }
assert_log "opkg install luci-theme-aurora"
assert_log "opkg upgrade luci-theme-shadcn"
refute_log "opkg install luci-theme-shadcn"
grep -qxF "luci-theme-aurora" "$tmp/root/etc/aurora/feed-installed" \
  || { echo "FAIL: newly installed aurora must be recorded in feed-installed"; fail=1; }
! grep -qxF "luci-theme-shadcn" "$tmp/root/etc/aurora/feed-installed" \
  || { echo "FAIL: pre-installed upgraded shadcn must NOT be newly claimed in feed-installed"; fail=1; }

# --- unattended PKGS= restores previous luci.main.mediaurlbase unless SWITCH_THEME=1 ---
setup_sandbox opkg
run_install "" YES=1 PKGS="luci-theme-aurora" FAKE_THEME="/luci-static/bootstrap" \
  FAKE_AVAIL="luci-theme-aurora=1.1.0"
[ "$rc" = 0 ] || { echo "FAIL: unattended theme guard exited $rc"; echo "$out"; fail=1; }
assert_log "uci set luci.main.mediaurlbase=/luci-static/bootstrap"
assert_log "uci commit luci"

setup_sandbox opkg
run_install "" YES=1 SWITCH_THEME=1 PKGS="luci-theme-aurora" FAKE_THEME="/luci-static/bootstrap" \
  FAKE_AVAIL="luci-theme-aurora=1.1.0"
[ "$rc" = 0 ] || { echo "FAIL: SWITCH_THEME=1 run exited $rc"; echo "$out"; fail=1; }
refute_log "uci set luci.main.mediaurlbase=/luci-static/bootstrap"

# --- same split on apk ------------------------------------------------------
setup_sandbox apk
run_install "" YES=1 PKGS="luci-theme-aurora luci-theme-shadcn" \
  FAKE_INSTALLED="luci-theme-shadcn" \
  FAKE_INSTALLED_VER="luci-theme-shadcn=1.0.1" \
  FAKE_AVAIL="luci-theme-aurora=1.1.0 luci-theme-shadcn=1.0.3"
assert_log "apk add luci-theme-aurora"
assert_log "apk upgrade luci-theme-shadcn"

# --- apk: an upgrade is preceded by an `add` that clears the world pin -------
setup_sandbox apk
run_install "" YES=1 PKGS="luci-theme-shadcn" \
  FAKE_INSTALLED="luci-theme-shadcn" \
  FAKE_INSTALLED_VER="luci-theme-shadcn=1.0.1" \
  FAKE_AVAIL="luci-theme-shadcn=1.0.3"
order=$(grep -E '^apk (add|upgrade) ' "$tmp/log" | tr '\n' '|')
[ "$order" = "apk add luci-theme-shadcn|apk upgrade luci-theme-shadcn|" ] \
  || { echo "FAIL: apk upgrade not preceded by an unpinning add: $order"; fail=1; }

# --- apk: a fresh install stays a single add --------------------------------
setup_sandbox apk
run_install "" YES=1 PKGS="luci-theme-aurora" FAKE_AVAIL="luci-theme-aurora=1.1.0"
[ "$(grep -c '^apk add luci-theme-aurora$' "$tmp/log")" = 1 ] \
  || { echo "FAIL: fresh install should issue exactly one apk add"; cat "$tmp/log"; fail=1; }
refute_log "apk upgrade luci-theme-aurora"

# --- opkg has no world, so it gains no unpinning step -----------------------
setup_sandbox opkg
run_install "" YES=1 PKGS="luci-theme-shadcn" \
  FAKE_INSTALLED="luci-theme-shadcn" \
  FAKE_INSTALLED_VER="luci-theme-shadcn=1.0.1" \
  FAKE_AVAIL="luci-theme-shadcn=1.0.3"
assert_log "opkg upgrade luci-theme-shadcn"
refute_log "opkg install luci-theme-shadcn"

# --- apk: the unpinning add is best effort, the upgrade decides the verdict --
setup_sandbox apk
run_install "" YES=1 PKGS="luci-theme-shadcn" \
  FAKE_INSTALLED="luci-theme-shadcn" \
  FAKE_INSTALLED_VER="luci-theme-shadcn=1.0.1" \
  FAKE_AVAIL="luci-theme-shadcn=1.0.3" \
  FAKE_FAIL="luci-theme-shadcn"
[ "$rc" != 0 ] || { echo "FAIL: a failed apk upgrade should exit non-zero"; echo "$out"; fail=1; }
assert_log "apk upgrade luci-theme-shadcn"
assert_out "Failed:"

# --- an unknown name in PKGS is an error, and nothing is installed -----------
setup_sandbox opkg
run_install "" YES=1 PKGS="luci-theme-nope" FAKE_AVAIL="luci-theme-aurora=1.1.0"
[ "$rc" != 0 ] || { echo "FAIL: unknown PKGS name should exit non-zero"; fail=1; }
assert_out "not in this feed"
refute_log "opkg install luci-theme-nope"

# --- one failing package does not abandon the rest --------------------------
setup_sandbox opkg
run_install "" YES=1 PKGS="luci-theme-aurora luci-app-aurora-config" \
  FAKE_AVAIL="luci-theme-aurora=1.1.0 luci-app-aurora-config=2.0.0" \
  FAKE_FAIL="luci-theme-aurora"
[ "$rc" != 0 ] || { echo "FAIL: a failed package should make the run exit non-zero"; fail=1; }
assert_log "opkg install luci-theme-aurora"
assert_log "opkg install luci-app-aurora-config"
assert_out "Failed:"

# --- toggling by number goes straight to the confirmation --------------------
setup_sandbox opkg
run_install $'1\ny\n\n' \
  FAKE_INSTALLED="luci-theme-shadcn" \
  FAKE_INSTALLED_VER="luci-theme-shadcn=1.0.1" \
  FAKE_AVAIL="luci-theme-aurora=1.1.0 luci-theme-shadcn=1.0.3 luci-app-aurora-config=2.0.0"
[ "$rc" = 0 ] || { echo "FAIL: menu run exited $rc"; echo "$out"; fail=1; }
assert_out "[x] luci-theme-shadcn"
assert_log "opkg install luci-theme-aurora"
assert_log "opkg upgrade luci-theme-shadcn"
refute_log "opkg install luci-app-aurora-config"

# --- "q" quits without touching anything ------------------------------------
setup_sandbox opkg
run_install $'q\n' FAKE_AVAIL="luci-theme-aurora=1.1.0"
[ "$rc" = 0 ] || { echo "FAIL: quit should exit 0"; fail=1; }
refute_log "opkg install luci-theme-aurora"

# --- invalid input reprompts instead of exiting -----------------------------
setup_sandbox opkg
run_install $'zzz\n9\nn\nq\n' FAKE_AVAIL="luci-theme-aurora=1.1.0"
[ "$rc" = 0 ] || { echo "FAIL: reprompt run exited $rc"; echo "$out"; fail=1; }
assert_out "not a choice"

# --- "a" ticks everything and confirms straight away ------------------------
setup_sandbox opkg
run_install $'a\ny\n\n' \
  FAKE_AVAIL="luci-theme-aurora=1.1.0 luci-theme-shadcn=1.0.3 luci-app-aurora-config=2.0.0"
assert_log "opkg install luci-theme-aurora"
assert_log "opkg install luci-theme-shadcn"
assert_log "opkg install luci-app-aurora-config"
[ "$(grep -c 'Toggle by number' <<<"$out")" = 1 ] \
  || { echo "FAIL: \"a\" reprinted the toggle prompt"; echo "$out"; fail=1; }

# --- "n" is the one answer that has to redraw -------------------------------
setup_sandbox opkg
run_install $'n\nq\n' \
  FAKE_INSTALLED="luci-theme-shadcn" \
  FAKE_AVAIL="luci-theme-aurora=1.1.0 luci-theme-shadcn=1.0.3 luci-app-aurora-config=2.0.0"
[ "$rc" = 0 ] || { echo "FAIL: \"n\" then quit exited $rc"; echo "$out"; fail=1; }
assert_out "Nothing selected."
refute_log "opkg upgrade luci-theme-shadcn"

# --- the language pack follows the app package + UCI locale mapping ---------
setup_sandbox opkg
run_install "" YES=1 PKGS="luci-app-aurora-config" FAKE_LANG="zh-cn" \
  FAKE_AVAIL="luci-app-aurora-config=2.0.0 luci-i18n-aurora-config-zh-cn=2.0.0"
assert_log "opkg install luci-app-aurora-config"
assert_log "opkg install luci-i18n-aurora-config-zh-cn"

for pair in "zh_Hans:zh-cn" "zh_Hant:zh-tw" "pt_BR:pt-br" "nb_NO:no" "bn_BD:bn"; do
  raw_lang=${pair%:*}
  want_lang=${pair#*:}
  setup_sandbox opkg
  run_install "" YES=1 PKGS="luci-app-aurora-config" FAKE_LANG="$raw_lang" \
    FAKE_AVAIL="luci-app-aurora-config=2.0.0 luci-i18n-aurora-config-$want_lang=2.0.0"
  assert_log "opkg install luci-i18n-aurora-config-$want_lang"
done

# --- standalone theme installs also pull matching theme language packs -------
setup_sandbox opkg
run_install "" YES=1 PKGS="luci-theme-aurora" FAKE_LANG="zh-cn" \
  FAKE_AVAIL="luci-theme-aurora=1.5.0 luci-i18n-aurora-zh-cn=1.5.0"
assert_log "opkg install luci-theme-aurora"
assert_log "opkg install luci-i18n-aurora-zh-cn"

# --- a language the feed does not carry is skipped, main package unaffected --
setup_sandbox opkg
run_install "" YES=1 PKGS="luci-app-aurora-config" FAKE_LANG="eo" \
  FAKE_AVAIL="luci-app-aurora-config=2.0.0"
[ "$rc" = 0 ] || { echo "FAIL: missing language pack must not fail the run"; echo "$out"; fail=1; }
assert_log "opkg install luci-app-aurora-config"
refute_log "opkg install luci-i18n-aurora-config-eo"

# --- lang=auto means no language pack ---------------------------------------
setup_sandbox opkg
run_install "" YES=1 PKGS="luci-app-aurora-config" FAKE_LANG="auto" \
  FAKE_AVAIL="luci-app-aurora-config=2.0.0 luci-i18n-aurora-config-auto=2.0.0"
refute_log "opkg install luci-i18n-aurora-config-auto"

# --- accepting the offer points LuCI at the theme's static directory --------
setup_sandbox opkg
run_install $'1\ny\ny\n' \
  FAKE_AVAIL="luci-theme-aurora=1.1.0 luci-theme-shadcn=1.0.3 luci-app-aurora-config=2.0.0"
assert_log "opkg install luci-theme-aurora"
assert_log "opkg files luci-theme-aurora"
assert_log "uci set luci.main.mediaurlbase=/luci-static/aurora"
refute_log "uci set luci.main.mediaurlbase=/luci-static/resources"
assert_log "uci commit luci"

# --- same on apk, where "resources" sorts first in the file listing ----------
setup_sandbox apk
run_install $'1\ny\ny\n' \
  FAKE_AVAIL="luci-theme-aurora=1.1.0 luci-theme-shadcn=1.0.3 luci-app-aurora-config=2.0.0"
assert_log "uci set luci.main.mediaurlbase=/luci-static/aurora"
refute_log "uci set luci.main.mediaurlbase=/luci-static/resources"

# --- declining leaves the configuration alone -------------------------------
setup_sandbox opkg
run_install $'1\ny\nn\n' \
  FAKE_AVAIL="luci-theme-aurora=1.1.0 luci-theme-shadcn=1.0.3 luci-app-aurora-config=2.0.0"
assert_log "opkg install luci-theme-aurora"
refute_log "uci commit luci"

# --- no theme installed, no offer -------------------------------------------
setup_sandbox opkg
run_install $'3\ny\n' \
  FAKE_AVAIL="luci-theme-aurora=1.1.0 luci-theme-shadcn=1.0.3 luci-app-aurora-config=2.0.0"
assert_log "opkg install luci-app-aurora-config"
refute_log "uci commit luci"

# --- "b" reopens the menu on the selection already made ---------------------
setup_sandbox opkg
run_install $'1\nb\n3\ny\nn\n' \
  FAKE_AVAIL="luci-theme-aurora=1.1.0 luci-theme-shadcn=1.0.3 luci-app-aurora-config=2.0.0"
[ "$rc" = 0 ] || { echo "FAIL: back-and-forth run exited $rc"; echo "$out"; fail=1; }
[ "$(grep -c 'luci-theme-aurora' <<<"$out")" -ge 2 ] \
  || { echo "FAIL: menu was not reprinted after \"b\""; echo "$out"; fail=1; }
assert_out "[x] luci-theme-aurora"
assert_log "opkg install luci-theme-aurora"
assert_log "opkg install luci-app-aurora-config"

# --- going back does not accumulate language packs --------------------------
setup_sandbox opkg
run_install $'3\nb\n\ny\n' FAKE_LANG="zh-cn" \
  FAKE_AVAIL="luci-app-aurora-config=2.0.0 luci-i18n-aurora-config-zh-cn=2.0.0 luci-theme-aurora=1.1.0 luci-theme-shadcn=1.0.3"
[ "$(grep -c '^opkg install luci-i18n-aurora-config-zh-cn$' "$tmp/log")" = 1 ] \
  || { echo "FAIL: language pack installed more than once"; cat "$tmp/log"; fail=1; }

# --- the run order matches the printed list order ---------------------------
setup_sandbox opkg
run_install $'1\ny\nn\n' \
  FAKE_INSTALLED="luci-theme-shadcn" \
  FAKE_INSTALLED_VER="luci-theme-shadcn=1.0.1" \
  FAKE_AVAIL="luci-theme-aurora=1.1.0 luci-theme-shadcn=1.0.3 luci-app-aurora-config=2.0.0"
order=$(grep -E '^opkg (install|upgrade) ' "$tmp/log" | tr '\n' '|')
[ "$order" = "opkg install luci-theme-aurora|opkg upgrade luci-theme-shadcn|" ] \
  || { echo "FAIL: run order does not match list order: $order"; fail=1; }

# --- v2: the arch directory is used when the feed builds for this arch --------
render "aarch64_cortex-a53 x86_64" "hello-arch"
setup_sandbox apk
run_install "" FAKE_AVAIL="luci-theme-aurora=1.1.0 hello-arch=1.0"
[ "$rc" = 0 ] || { echo "FAIL: arch run rc=$rc"; echo "$out"; fail=1; }
grep -q 'https://feed.example.test/snapshots/apk/aarch64_cortex-a53/packages.adb' "$tmp/root/etc/apk/repositories.d/customfeeds.list" \
  || { echo "FAIL: arch feed line expected"; cat "$tmp/root/etc/apk/repositories.d/customfeeds.list"; fail=1; }
assert_out "hello-arch"
setup_sandbox opkg
run_install "" FAKE_AVAIL="luci-theme-aurora=1.1.0"
grep -q 'src/gz eamonxg https://feed.example.test/snapshots/opkg/aarch64_cortex-a53$' "$tmp/root/etc/opkg/customfeeds.conf" \
  || { echo "FAIL: opkg arch feed line expected"; cat "$tmp/root/etc/opkg/customfeeds.conf"; fail=1; }

# --- v2: an arch the feed does not build for falls back to universal, loudly --
render "x86_64" ""
setup_sandbox apk
run_install "" FAKE_AVAIL="luci-theme-aurora=1.1.0"
[ "$rc" = 0 ] || { echo "FAIL: fallback rc=$rc"; echo "$out"; fail=1; }
grep -q 'https://feed.example.test/snapshots/apk/packages.adb' "$tmp/root/etc/apk/repositories.d/customfeeds.list" \
  || { echo "FAIL: universal feed line expected"; fail=1; }
assert_out "no aarch64_cortex-a53-specific packages"

# --- v2: re-running drops an old releases line and never duplicates ---------
setup_sandbox apk
mkdir -p "$tmp/root/etc/apk/repositories.d"
printf 'https://feed.example.test/releases/apk/packages.adb\n' > "$tmp/root/etc/apk/repositories.d/customfeeds.list"
run_install "" FAKE_AVAIL="luci-theme-aurora=1.1.0"
grep -q '/releases/' "$tmp/root/etc/apk/repositories.d/customfeeds.list" && { echo "FAIL: releases line must be dropped"; fail=1; }
[ "$(grep -c feed.example.test "$tmp/root/etc/apk/repositories.d/customfeeds.list")" = 1 ] || { echo "FAIL: exactly one feed line"; fail=1; }

# --- v2: CHANNEL is refused with a pointer to the change -------------------
setup_sandbox apk
run_install "" CHANNEL=releases
[ "$rc" != 0 ] || { echo "FAIL: CHANNEL=releases must fail"; fail=1; }
assert_out "releases"

exit "$fail"
