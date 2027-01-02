#!/bin/sh
# eamonxg OpenWrt feed installer — https://__FEED_HOST__
# Usage: wget -qO- https://__FEED_HOST__/install.sh | sh
#        wget -qO- https://__FEED_HOST__/install.sh | PKGS="luci-theme-aurora" YES=1 sh
set -e
HOST="__FEED_HOST__"
FPR="__USIGN_FPR__"
APK_FPR="__APK_FPR__"
USIGN_SHA256="__USIGN_SHA256__"
APK_SHA256="__APK_SHA256__"
ARCHES="__ARCHES__"
ROOT="${ROOT:-}"
TTY_DEV="${TTY_DEV-/dev/tty}"
RETRY_SLEEP="${RETRY_SLEEP:-2}"
OWNED_FILE="$ROOT/etc/aurora/feed-installed"
if [ -n "${CHANNEL:-}" ]; then
  echo "The releases channel was merged into snapshots; run again without CHANNEL=$CHANNEL." >&2
  exit 1
fi
__ARCH_PACKAGES__

[ "$(id -u)" = 0 ] || { echo "This installer must be run as root." >&2; exit 1; }

TMP=$(mktemp -d) || { echo "cannot create a temporary directory" >&2; exit 1; }
trap 'rm -rf "$TMP"' EXIT INT TERM

# Step 1: detect the package manager by its on-disk database — authoritative,
# unlike binary presence (both binaries can coexist) or OS version inference.
if [ -f "$ROOT/lib/apk/db/installed" ]; then
  PM=apk; ADD=add; UP=upgrade
elif [ -f "$ROOT/usr/lib/opkg/status" ]; then
  PM=opkg; ADD=install; UP=upgrade
else
  echo "Cannot detect the package manager:" >&2
  echo "neither apk db ($ROOT/lib/apk/db/installed) nor opkg status ($ROOT/usr/lib/opkg/status) exists." >&2
  exit 1
fi
command -v "$PM" >/dev/null 2>&1 || { echo "$PM database found but $PM binary is missing" >&2; exit 1; }
ARCH=""
[ -f "$ROOT/etc/openwrt_release" ] && ARCH=$(. "$ROOT/etc/openwrt_release" 2>/dev/null; printf '%s' "${DISTRIB_ARCH:-}")
echo "Package manager: $PM  |  arch: ${ARCH:-unknown}"

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$1" | awk '{print $NF}'
  else
    echo "ERROR: sha256sum is required to verify the signing key." >&2
    return 1
  fi
}

# Retry transient transport failures and publish only a complete download.
# A TLS EOF does not imply a missing library; package names vary by release.
fetch() {
  for fetch_attempt in 1 2 3; do
    if wget -T 20 -qO "$TMP/download" "$1"; then
      mv "$TMP/download" "$2"
      return 0
    fi
    if [ "$fetch_attempt" -lt 3 ]; then
      echo "Download failed; retrying ($fetch_attempt/3): $1" >&2
      sleep "$RETRY_SLEEP"
    fi
  done
  echo "" >&2
  echo "ERROR: could not fetch $1" >&2
  echo "Check the connection, DNS, router clock and installed HTTPS/CA support." >&2
  echo "TLS EOF/reset errors can be transient network failures, even with HTTPS support installed." >&2
  exit 1
}

verify_staged_key() { # <staged-path>
  if [ ! -s "$1" ]; then
    echo "ERROR: downloaded signing key is empty." >&2
    return 1
  fi
  got_sha=$(sha256_file "$1") || return 1
  if [ "$PM" = apk ]; then
    grep -q '^-----BEGIN PUBLIC KEY-----' "$1" || {
      echo "ERROR: downloaded APK signing key is not a valid PEM public key." >&2
      return 1
    }
    if [ "$got_sha" != "$APK_SHA256" ]; then
      echo "ERROR: APK signing key SHA-256 mismatch (got $got_sha, expected $APK_SHA256)." >&2
      return 1
    fi
    case "$APK_FPR" in
      SHA256:*)
        if command -v openssl >/dev/null 2>&1; then
          got_fpr="SHA256:$(openssl pkey -pubin -in "$1" -outform DER 2>/dev/null | openssl dgst -sha256 -binary | openssl base64)"
          if [ "$got_fpr" != "$APK_FPR" ]; then
            echo "ERROR: APK signing key fingerprint mismatch (got $got_fpr, expected $APK_FPR)." >&2
            return 1
          fi
        fi
        ;;
    esac
  else
    if [ "$got_sha" != "$USIGN_SHA256" ]; then
      echo "ERROR: opkg usign key SHA-256 mismatch (got $got_sha, expected $USIGN_SHA256)." >&2
      return 1
    fi
  fi
  return 0
}

refresh_indexes() {
  for update_attempt in 1 2 3; do
    if "$PM" update; then return 0; fi
    if [ "$update_attempt" -lt 3 ]; then
      echo "Index update incomplete; retrying ($update_attempt/3)." >&2
      sleep "$RETRY_SLEEP"
    fi
  done
  echo "ERROR: package indexes could not be refreshed; no packages were installed." >&2
  return 1
}

# drop_lines <file> <fixed-string> — remove our previous feed lines (idempotent re-runs,
# clean channel switches; other feeds' lines are untouched). Preserves the original
# file if grep fails with an I/O error (exit status > 1, e.g. ENOSPC on /overlay).
drop_lines() {
  [ -f "$1" ] || return 0
  if { grep -vF "$2" "$1" || [ $? -eq 1 ]; } > "$1.tmp"; then
    mv "$1.tmp" "$1"
  else
    rm -f "$1.tmp"
    return 1
  fi
}

# Step 2: stage and verify the signing key, back up prior feed config & key,
# apply the update transactionally, and restore on refresh_indexes failure.
SUBDIR=""
case " $ARCHES " in *" $ARCH "*) [ -n "$ARCH" ] && SUBDIR="$ARCH/" ;; esac
if [ -n "$ARCHES" ] && [ -z "$SUBDIR" ]; then
  echo "This feed has no ${ARCH:-unknown}-specific packages; only universal packages will be available." >&2
fi

if [ "$PM" = apk ]; then
  KEY_URL="https://$HOST/eamonxg.pem"
  KEY_DST="$ROOT/etc/apk/keys/eamonxg.pem"
  FEED_DST="$ROOT/etc/apk/repositories.d/customfeeds.list"
  FEED_MATCH="https://$HOST/"
  FEED_LINE="https://$HOST/snapshots/apk/${SUBDIR}packages.adb"
else
  KEY_URL="https://$HOST/eamonxg.pub"
  KEY_DST="$ROOT/etc/opkg/keys/$FPR"
  FEED_DST="$ROOT/etc/opkg/customfeeds.conf"
  FEED_MATCH="src/gz eamonxg "
  FEED_LINE="src/gz eamonxg https://$HOST/snapshots/opkg${SUBDIR:+/${SUBDIR%/}}"
fi

fetch "$KEY_URL" "$TMP/staged.key"
verify_staged_key "$TMP/staged.key" || exit 1

HAD_KEY=0
if [ -f "$KEY_DST" ]; then
  cp -f "$KEY_DST" "$TMP/backup.key"
  HAD_KEY=1
fi
HAD_FEED=0
if [ -f "$FEED_DST" ]; then
  cp -f "$FEED_DST" "$TMP/backup.feed"
  cp -f "$FEED_DST" "$TMP/staged.feed"
  HAD_FEED=1
else
  : > "$TMP/staged.feed"
fi

restore_feed_state() {
  if [ "$HAD_KEY" = 1 ]; then
    cp -f "$TMP/backup.key" "$KEY_DST"
  else
    rm -f "$KEY_DST"
  fi
  if [ "$HAD_FEED" = 1 ]; then
    cp -f "$TMP/backup.feed" "$FEED_DST"
  else
    rm -f "$FEED_DST"
  fi
}

drop_lines "$TMP/staged.feed" "$FEED_MATCH"
printf '%s\n' "$FEED_LINE" >> "$TMP/staged.feed"
mkdir -p "$(dirname "$KEY_DST")" "$(dirname "$FEED_DST")"
cp -f "$TMP/staged.key" "$KEY_DST"
cp -f "$TMP/staged.feed" "$FEED_DST"

# Step 3: refresh the index (rolling back feed & key if refresh fails)
if ! refresh_indexes; then
  echo "Restoring previous feed configuration and signing key." >&2
  restore_feed_state
  exit 1
fi

ALL="__PACKAGES__"
EXTRA=$(arch_extra "$ARCH")
if [ -n "$SUBDIR" ]; then
  [ -z "$EXTRA" ] || ALL="$ALL $EXTRA"
elif [ -n "$EXTRA" ]; then
  echo "Not available for ${ARCH:-unknown}: $EXTRA" >&2
fi

# ---------------------------------------------------------------- probing ---
apk_ver() { # <pkg>; reads `apk list` lines on stdin, writes each version
  awk -v p="$1" '{ n = $1; sub("^" p "-", "", n); print n }'
}

newer() { # <a> <b> — true when a sorts after b
  if [ "$PM" = apk ]; then
    [ "$(apk version -t "$1" "$2" 2>/dev/null)" = ">" ]
  else
    opkg compare-versions "$1" '>>' "$2" 2>/dev/null
  fi
}

newest() { # reads versions on stdin, writes the highest
  best=""
  while read -r v; do
    if [ -z "$best" ] || newer "$v" "$best"; then best=$v; fi
  done
  echo "$best"
}

is_installed() { # <pkg>
  if [ "$PM" = apk ]; then
    [ -n "$(apk info -e "$1" 2>/dev/null)" ]
  else
    [ -n "$(opkg list-installed "$1" 2>/dev/null)" ]
  fi
}

installed_ver() { # <pkg>
  if [ "$PM" = apk ]; then
    apk list -I "$1" 2>/dev/null | apk_ver "$1"
  else
    opkg list-installed "$1" 2>/dev/null | awk -v p="$1" '$1 == p { print $3; exit }'
  fi
}

avail_ver() { # <pkg> — the same name may be listed by several indexes
  if [ "$PM" = apk ]; then
    apk list "$1" 2>/dev/null | apk_ver "$1" | newest
  else
    opkg list "$1" 2>/dev/null | awk -v p="$1" '$1 == p { print $3 }' | newest
  fi
}

in_feed() { # <pkg> — is the name known to any configured index?
  if [ "$PM" = apk ]; then
    [ -n "$(apk list "$1" 2>/dev/null)" ]
  else
    [ -n "$(opkg list "$1" 2>/dev/null)" ]
  fi
}

# ------------------------------------------------------------- language ------
# LuCI's configured language, normalized from UCI locale codes (e.g. zh_Hans)
# to OpenWrt luci-i18n-* package suffixes (e.g. zh-cn), or empty when unset/auto.
LUCI_LANG=$(uci -q get luci.main.lang 2>/dev/null || true)
case "$LUCI_LANG" in
  ""|auto)         LUCI_LANG="" ;;
  zh_Hans|zh-hans) LUCI_LANG="zh-cn" ;;
  zh_Hant|zh-hant) LUCI_LANG="zh-tw" ;;
  pt_BR|pt-br)     LUCI_LANG="pt-br" ;;
  nb_NO|nb-no)     LUCI_LANG="no" ;;
  bn_BD|bn-bd)     LUCI_LANG="bn" ;;
  *)               LUCI_LANG=$(printf '%s' "$LUCI_LANG" | tr '_' '-' | tr '[:upper:]' '[:lower:]') ;;
esac

lang_pkg_for() { # <pkg> — the matching i18n package name, or empty
  [ -n "$LUCI_LANG" ] || return 0
  case "$1" in
    luci-app-*)   echo "luci-i18n-${1#luci-app-}-$LUCI_LANG" ;;
    luci-theme-*) echo "luci-i18n-${1#luci-theme-}-$LUCI_LANG" ;;
    luci-mod-*)   echo "luci-i18n-${1#luci-mod-}-$LUCI_LANG" ;;
  esac
}

expand_langs() {
  add=""
  for p in $SEL; do
    lp=$(lang_pkg_for "$p")
    [ -n "$lp" ] || continue
    in_feed "$lp" || continue
    case " $SEL $add " in *" $lp "*) continue ;; esac
    add="$add $lp"
  done
  SEL="$SEL$add"
}

probe_all() {
  : > "$TMP/state"
  for p in $ALL; do
    if is_installed "$p"; then iv=$(installed_ver "$p"); iv=${iv:-?}; else iv="-"; fi
    printf '%s\t%s\t%s\n' "$p" "$iv" "$(avail_ver "$p")" >> "$TMP/state"
  done
}

state_field() { # <pkg> <field-number>
  awk -F'\t' -v p="$1" -v n="$2" '$1 == p { print $n; exit }' "$TMP/state"
}

status_text() { # <pkg>
  iv=$(state_field "$1" 2)
  if [ "$iv" = "-" ]; then
    echo "not installed"
  else
    echo "installed $iv -> upgrade"
  fi
}

probe_all

# -------------------------------------------------------------- executing ---
confirm() { # <prompt> — auto-yes under YES=, otherwise read one line from fd 3
  [ -z "${YES:-}" ] || return 0
  printf '%s [Y/n] ' "$1"
  read -r reply <&3 || reply=""
  case "$reply" in n*|N*) return 1 ;; *) return 0 ;; esac
}

unpin() { # <pkg>
  [ "$PM" = apk ] || return 0
  apk add "$1" || true
}

record_owned_pkg() { # <pkg>
  mkdir -p "$(dirname "$OWNED_FILE")"
  if [ ! -f "$OWNED_FILE" ] || ! grep -qxF "$1" "$OWNED_FILE" 2>/dev/null; then
    printf '%s\n' "$1" >> "$OWNED_FILE"
  fi
}

run_selection() {
  did_add="" did_up="" bad=""
  for p in $SEL; do
    if is_installed "$p"; then verb=$UP; else verb=$ADD; fi
    echo ""
    echo "==> $PM $verb $p"
    if [ "$verb" = "$UP" ]; then unpin "$p"; fi
    if "$PM" "$verb" "$p"; then
      if [ "$verb" = "$UP" ]; then
        did_up="$did_up $p"
      else
        did_add="$did_add $p"
        record_owned_pkg "$p"
      fi
    else
      bad="$bad $p"
    fi
  done
  echo ""
  echo "Summary:"
  [ -z "$did_add" ] || echo "  Installed:$did_add"
  [ -z "$did_up" ]  || echo "  Upgraded:$did_up"
  [ -z "$bad" ]     || echo "  Failed:$bad"
  if [ -n "$bad" ]; then RC=1; else RC=0; fi
}

# ---------------------------------------------------------------- theme -----
theme_dir() { # <pkg>
  want=${1#luci-theme-}
  if [ "$PM" = apk ]; then
    files=$(apk info -L "$1" 2>/dev/null || true)
  else
    files=$(opkg files "$1" 2>/dev/null || true)
  fi
  d=$(printf '%s\n' "$files" \
      | sed -n 's|^/*www/luci-static/\([^/][^/]*\)/.*|\1|p' \
      | awk -v want="$want" '
          $0 == "resources" { next }
          $0 == want        { found = 1; exit }
          !first            { first = $0 }
          END               { print (found ? want : first) }')
  [ -n "$d" ] || d=$want
  echo "$d"
}

offer_theme() {
  themes=""
  for p in $did_add $did_up; do
    case "$p" in luci-theme-*) themes="$themes $p" ;; esac
  done
  [ -n "$themes" ] || return 0

  set -- $themes
  if [ $# -gt 1 ]; then
    echo ""
    echo "Installed themes:"
    i=1
    for t in $themes; do echo "  $i  $t"; i=$((i + 1)); done
    printf 'Set one as the active LuCI theme? Enter a number, or Enter to skip: '
    read -r reply <&3 || reply=""
    case "$reply" in
      ''|*[!0-9]*) return 0 ;;
    esac
    [ "$reply" -ge 1 ] && [ "$reply" -le $# ] || return 0
    eval "pick=\${$reply}"
  else
    pick=$1
    confirm "Set $pick as the active LuCI theme?" || return 0
  fi

  d=$(theme_dir "$pick")
  uci set "luci.main.mediaurlbase=/luci-static/$d"
  uci commit luci
  echo "Active theme set to $pick (/luci-static/$d)."
}

# ----------------------------------------------------------------- menu -----
is_sel() { case " $SEL " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }

toggle() { # <pkg>
  if is_sel "$1"; then
    new=""
    for q in $SEL; do [ "$q" = "$1" ] || new="$new $q"; done
    SEL=$new
  else
    SEL="$SEL $1"
  fi
}

order_sel() {
  ord=""
  for p in $ALL; do is_sel "$p" && ord="$ord $p"; done
  SEL=$ord
}

menu() {
  while :; do
    echo ""
    i=1
    for p in $ALL; do
      if is_sel "$p"; then m=x; else m=" "; fi
      printf '  %2d  [%s] %-28s %-10s %s\n' \
        "$i" "$m" "$p" "$(state_field "$p" 3)" "$(status_text "$p")"
      lp=$(lang_pkg_for "$p")
      if [ -n "$lp" ] && is_sel "$p" && in_feed "$lp"; then
        printf '          + %s  (LuCI language)\n' "$lp"
      fi
      i=$((i + 1))
    done
    echo ""
    printf 'Toggle by number ("1 3"), "a" all, "n" none, "q" quit, Enter to confirm: '
    read -r reply <&3 || reply="q"
    case "$reply" in
      "")  if [ -n "$SEL" ]; then order_sel; return 0; fi
           echo "Nothing selected."; continue ;;
      q|Q) return 1 ;;
      a|A) SEL=$ALL; return 0 ;;
      n|N) SEL=""; echo "Nothing selected."; continue ;;
    esac
    bad=""
    for n in $reply; do
      case "$n" in
        ''|*[!0-9]*) bad="$bad $n"; continue ;;
      esac
      set -- $ALL
      if [ "$n" -ge 1 ] && [ "$n" -le $# ]; then
        eval "pick=\${$n}"
        toggle "$pick"
      else
        bad="$bad $n"
      fi
    done
    if [ -n "$bad" ]; then echo "not a choice:$bad"; continue; fi
    if [ -n "$SEL" ]; then order_sel; return 0; fi
    echo "Nothing selected."
  done
}

print_only() {
  echo ""
  echo "Feed installed (arch: ${ARCH:-unknown}). Available packages:"
  for p in $ALL; do
    av=$(state_field "$p" 3)
    printf '  %-28s %-10s %s\n' "$p" "${av:--}" "$(status_text "$p")"
  done
  echo ""
  echo "Install with:"
  for p in $ALL; do
    if is_installed "$p"; then echo "  $PM $UP $p"; else echo "  $PM $ADD $p"; fi
  done
  echo "Language packs: $PM $ADD luci-i18n-aurora-config-<lang>  (e.g. zh-cn, de, ja)"
}

have_tty() {
  [ -n "$TTY_DEV" ] || return 1
  (exec 3<"$TTY_DEV") 2>/dev/null
}

RC=0

if [ -n "${PKGS+x}" ]; then
  SEL=""
  missing=""
  for p in $PKGS; do
    if in_feed "$p"; then SEL="$SEL $p"; else missing="$missing $p"; fi
  done
  if [ -n "$missing" ]; then
    echo "ERROR: not in this feed:$missing" >&2
    exit 1
  fi
  prev_media=$(uci -q get luci.main.mediaurlbase 2>/dev/null || true)
  expand_langs
  run_selection
  # Guard against 30_luci-theme-* uci-defaults hijacking luci.main.mediaurlbase
  # during unattended PKGS= runs unless SWITCH_THEME=1 was explicitly requested.
  if [ -n "$prev_media" ] && [ "${SWITCH_THEME:-0}" != "1" ]; then
    uci set "luci.main.mediaurlbase=$prev_media"
    uci commit luci
  fi
elif have_tty; then
  exec 3<"$TTY_DEV"
  SEL=""
  for p in $ALL; do
    is_installed "$p" && SEL="$SEL $p"
  done
  while :; do
    if menu; then
      picked=$SEL
      expand_langs
      echo ""
      echo "Will run:"
      for p in $SEL; do
        if is_installed "$p"; then echo "  $PM $UP $p"; else echo "  $PM $ADD $p"; fi
      done
      if [ -n "${YES:-}" ]; then
        reply=y
      else
        printf 'Proceed? [Y/n], or "b" to change the selection: '
        read -r reply <&3 || reply=""
      fi
      case "$reply" in
        b|B)   SEL=$picked; continue ;;
        n*|N*) echo "Nothing done." ;;
        *)     run_selection; offer_theme ;;
      esac
    else
      echo "Nothing done."
    fi
    break
  done
else
  print_only
fi

exit "$RC"
