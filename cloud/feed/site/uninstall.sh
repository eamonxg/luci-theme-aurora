#!/bin/sh
# eamonxg OpenWrt feed uninstaller — https://__FEED_HOST__
# Usage: wget -qO- https://__FEED_HOST__/uninstall.sh | sh
#        wget -qO- https://__FEED_HOST__/uninstall.sh | YES=1 sh
set -e
HOST="__FEED_HOST__"
FPR="__USIGN_FPR__"
PACKAGES="__UNINSTALL_PACKAGES__"
ROOT="${ROOT:-}"
TTY_DEV="${TTY_DEV-/dev/tty}"
OWNED_FILE="$ROOT/etc/aurora/feed-installed"

[ "$(id -u)" = 0 ] || { echo "This uninstaller must be run as root." >&2; exit 1; }

if [ -f "$ROOT/lib/apk/db/installed" ]; then
  PM=apk
elif [ -f "$ROOT/usr/lib/opkg/status" ]; then
  PM=opkg
else
  echo "Cannot detect apk or opkg from the on-disk package database." >&2
  exit 1
fi
command -v "$PM" >/dev/null 2>&1 || { echo "$PM database found but $PM binary is missing" >&2; exit 1; }

is_installed() {
  if [ "$PM" = apk ]; then
    [ -n "$(apk info -e "$1" 2>/dev/null)" ]
  else
    opkg list-installed "$1" 2>/dev/null | awk -v p="$1" '$1 == p { found=1 } END { exit !found }'
  fi
}

is_shared_pkg() {
  case "$1" in
    luci-mod-dashboard|luci-i18n-dashboard-*) return 0 ;;
    *) return 1 ;;
  esac
}

is_recorded_owned() {
  [ -f "$OWNED_FILE" ] && grep -qxF "$1" "$OWNED_FILE" 2>/dev/null
}

# Always sort luci-i18n-* packages BEFORE luci-app-*/luci-mod-* and luci-theme-*
# so opkg remove never fails on reverse dependencies under set -e.
i18n_pkgs=""
app_pkgs=""
theme_pkgs=""
for pkg in $PACKAGES; do
  case "$pkg" in
    luci-i18n-*)  i18n_pkgs="$i18n_pkgs $pkg" ;;
    luci-theme-*) theme_pkgs="$theme_pkgs $pkg" ;;
    *)            app_pkgs="$app_pkgs $pkg" ;;
  esac
done
ORDERED_PACKAGES="$i18n_pkgs $app_pkgs $theme_pkgs"

if [ -z "${YES:-}" ]; then
  if [ -z "$TTY_DEV" ] || ! (exec 3<"$TTY_DEV") 2>/dev/null; then
    echo "A terminal is required to confirm. For unattended use, pipe to YES=1 sh." >&2
    exit 1
  fi
  exec 3<"$TTY_DEV"
fi

installed=""
unowned_shared=""
for pkg in $ORDERED_PACKAGES; do
  is_installed "$pkg" || continue
  if is_shared_pkg "$pkg" && [ "${FORCE_ALL:-0}" != "1" ] && ! is_recorded_owned "$pkg"; then
    unowned_shared="$unowned_shared $pkg"
  else
    installed="$installed $pkg"
  fi
done

echo "Package manager: $PM"
if [ -n "$unowned_shared" ]; then
  if [ -n "${YES:-}" ]; then
    for pkg in $unowned_shared; do
      echo "Skipping shared package $pkg (not recorded in /etc/aurora/feed-installed; set FORCE_ALL=1 to remove)."
    done
  else
    for pkg in $unowned_shared; do
      printf 'Shared package %s was not recorded in /etc/aurora/feed-installed. Remove it too? [y/N] ' "$pkg"
      read -r shared_ans <&3 || shared_ans=""
      case "$shared_ans" in
        y|Y|yes|YES) installed="$installed $pkg" ;;
        *) echo "Keeping $pkg." ;;
      esac
    done
    # Re-establish dependency-safe removal order if shared packages were added.
    re_i18n=""
    re_app=""
    re_theme=""
    for pkg in $installed; do
      case "$pkg" in
        luci-i18n-*)  re_i18n="$re_i18n $pkg" ;;
        luci-theme-*) re_theme="$re_theme $pkg" ;;
        *)            re_app="$re_app $pkg" ;;
      esac
    done
    installed="$re_i18n $re_app $re_theme"
  fi
fi

if [ -n "${installed# }" ]; then
  echo "Installed feed package names to remove:"
  for pkg in $installed; do echo "  $pkg"; done
else
  echo "No feed package names to remove."
fi
echo "The eamonxg feed entry and signing key will also be removed."

if [ -z "${YES:-}" ]; then
  printf 'Continue? [y/N] '
  read -r answer <&3 || answer=""
  case "$answer" in y|Y|yes|YES) ;; *) echo "Nothing done."; exit 0 ;; esac
fi

# Collect theme static paths being removed so LuCI never points at a removed or
# non-existent theme directory.
removing_themes=""
for pkg in $installed; do
  case "$pkg" in
    luci-theme-*) removing_themes="$removing_themes /luci-static/${pkg#luci-theme-}" ;;
  esac
done

is_removing_theme_url() {
  case " $removing_themes " in
    *" $1 "*) return 0 ;;
    *) return 1 ;;
  esac
}

current_theme=$(uci -q get luci.main.mediaurlbase 2>/dev/null || true)
if [ -n "$current_theme" ] && { is_removing_theme_url "$current_theme" || { [ "$current_theme" = "/luci-static/aurora" ] || [ "$current_theme" = "/luci-static/shadcn" ]; }; }; then
  if is_removing_theme_url "$current_theme" || [ ! -d "$ROOT/www$current_theme" ]; then
    fallback_theme=""
    if [ -d "$ROOT/www/luci-static/bootstrap" ] && ! is_removing_theme_url "/luci-static/bootstrap"; then
      fallback_theme="/luci-static/bootstrap"
    else
      for cand in $(uci -q show luci.themes 2>/dev/null | sed -n "s/^luci\.themes\.[^=]*=['\"]*\(\/luci-static\/[^'\"]*\)['\"]*$/\1/p"); do
        [ "$cand" != "/luci-static/resources" ] || continue
        [ "$cand" != "$current_theme" ] || continue
        is_removing_theme_url "$cand" && continue
        if [ -d "$ROOT/www$cand" ]; then
          fallback_theme="$cand"
          break
        fi
      done
    fi
    if [ -n "$fallback_theme" ]; then
      uci set "luci.main.mediaurlbase=$fallback_theme"
      uci commit luci
      echo "Active LuCI theme reset to ${fallback_theme#/luci-static/}."
    else
      echo "WARNING: active theme $current_theme is being removed, but /www/luci-static/bootstrap and no other installed theme in luci.themes was found; leaving luci.main.mediaurlbase unchanged." >&2
    fi
  fi
fi

remove_owned_record() {
  [ -f "$OWNED_FILE" ] || return 0
  if { grep -vxF "$1" "$OWNED_FILE" || [ $? -eq 1 ]; } > "$OWNED_FILE.tmp"; then
    mv "$OWNED_FILE.tmp" "$OWNED_FILE"
  else
    rm -f "$OWNED_FILE.tmp"
  fi
}

for pkg in $installed; do
  # apk may remove another selected package as a dependent of the first.
  if is_installed "$pkg"; then
    echo "==> $PM remove $pkg"
    if [ "$PM" = apk ]; then apk del "$pkg"; else opkg remove "$pkg"; fi
  fi
  remove_owned_record "$pkg"
done

if [ -f "$OWNED_FILE" ]; then
  # Prune any stale lines whose package is no longer installed, and remove file when empty.
  : > "$OWNED_FILE.clean"
  while IFS= read -r owned_pkg; do
    [ -n "$owned_pkg" ] || continue
    if is_installed "$owned_pkg"; then
      printf '%s\n' "$owned_pkg" >> "$OWNED_FILE.clean"
    fi
  done < "$OWNED_FILE"
  if [ -s "$OWNED_FILE.clean" ]; then
    mv "$OWNED_FILE.clean" "$OWNED_FILE"
  else
    rm -f "$OWNED_FILE.clean" "$OWNED_FILE"
    rmdir "$ROOT/etc/aurora" 2>/dev/null || true
  fi
fi

if [ "$PM" = apk ]; then
  feed_file="$ROOT/etc/apk/repositories.d/customfeeds.list"
  if [ -f "$feed_file" ]; then
    grep -vF "https://$HOST/" "$feed_file" > "$feed_file.tmp" || true
    mv "$feed_file.tmp" "$feed_file"
  fi
  rm -f "$ROOT/etc/apk/keys/eamonxg.pem"
else
  feed_file="$ROOT/etc/opkg/customfeeds.conf"
  if [ -f "$feed_file" ]; then
    grep -vF 'src/gz eamonxg ' "$feed_file" > "$feed_file.tmp" || true
    mv "$feed_file.tmp" "$feed_file"
  fi
  rm -f "$ROOT/etc/opkg/keys/$FPR" "$ROOT/var/opkg-lists/eamonxg"
fi
"$PM" update
echo "eamonxg packages, feed entry and signing key removed."
