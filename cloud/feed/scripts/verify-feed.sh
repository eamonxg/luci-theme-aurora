#!/usr/bin/env bash
set -euo pipefail
base=$1 fmt=$2 dir=$3 tools=$4 pub=$5; shift 5
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
tools=$(cd "$tools" && pwd)

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

headers_ok() {
  [ -z "${VERIFY_SKIP_HEADERS:-}" ] || return 0
  curl -fsSI "$base/$dir/$1" -o "$tmp/h"
  grep -qi '^content-type: application/octet-stream' "$tmp/h" || { echo "verify-feed: $dir/$1 content-type wrong" >&2; exit 1; }
  ! grep -qi '^content-encoding:' "$tmp/h" || { echo "verify-feed: $dir/$1 has content-encoding" >&2; exit 1; }
}

case "$fmt" in
  apk)
    command -v wget >/dev/null || { echo "verify-feed: apk fetches through wget, which is missing" >&2; exit 1; }
    verify_arch="${VERIFY_ARCH:-x86_64}"
    root="$tmp/root"; fetch_root="$tmp/fetched"
    mkdir -p "$root/etc/apk/keys" "$root/lib/apk/db" "$fetch_root"
    cp "$pub" "$root/etc/apk/keys/$(basename "$pub")"
    echo "$base/$dir/packages.adb" > "$root/etc/apk/repositories"
    a=("$tools/apk" --root "$root" --arch "$verify_arch" --keys-dir "$root/etc/apk/keys" --no-cache)
    "${a[@]}" add --initdb --usermode >/dev/null
    "${a[@]}" update >/dev/null
    for p in "$@"; do
      list_out=$("${a[@]}" list "$p")
      printf '%s\n' "$list_out" | grep -q "^$p-" || { echo "verify-feed: $p not in $dir index" >&2; exit 1; }
      pdir="$fetch_root/$p"
      rm -rf "$pdir" && mkdir -p "$pdir"
      if ! "${a[@]}" fetch --output "$pdir" "$p" >/dev/null 2>&1 && ! "${a[@]}" fetch -o "$pdir" "$p" >/dev/null 2>&1; then
        nv=$(printf '%s\n' "$list_out" | awk -v p="$p" '$1 ~ ("^" p "-[0-9]") { print $1; exit }')
        [ -n "$nv" ] || { echo "verify-feed: cannot determine .apk filename for $p from index" >&2; exit 1; }
        case "$nv" in /*|*..*|*/*) echo "verify-feed: unsafe package token '$nv'" >&2; exit 1 ;; esac
        curl -fsS "$base/$dir/${nv}.apk" -o "$pdir/${nv}.apk"
      fi
      apk_file=$(find "$pdir" -maxdepth 1 -type f -name '*.apk' | head -n1 || true)
      [ -n "$apk_file" ] && [ -s "$apk_file" ] || { echo "verify-feed: fetched .apk missing or empty for $p in $dir" >&2; exit 1; }
      "$tools/apk" verify --root "$root" --keys-dir "$root/etc/apk/keys" "$apk_file" >/dev/null \
        || { echo "verify-feed: apk signature verification failed for $(basename "$apk_file")" >&2; exit 1; }
      headers_ok "$(basename "$apk_file")"
    done
    headers_ok packages.adb ;;
  opkg)
    curl -fsS "$base/$dir/Packages" -o "$tmp/Packages"
    curl -fsS "$base/$dir/Packages.gz" -o "$tmp/Packages.gz"
    gunzip -c "$tmp/Packages.gz" > "$tmp/Packages.from_gz"
    cmp -s "$tmp/Packages" "$tmp/Packages.from_gz" \
      || { echo "verify-feed: $dir/Packages.gz content does not match signed Packages" >&2; exit 1; }
    curl -fsS "$base/$dir/Packages.sig" -o "$tmp/Packages.sig"
    "$tools/usign" -V -m "$tmp/Packages" -p "$pub" -x "$tmp/Packages.sig" >/dev/null \
      || { echo "verify-feed: signature check failed for $dir" >&2; exit 1; }
    for p in "$@"; do
      meta=$(awk -v pkg="$p" '
        BEGIN { RS=""; FS="\n" }
        {
          got_p=""; fn=""; sha=""
          for (i = 1; i <= NF; i++) {
            if ($i == "Package: " pkg) got_p = pkg
            else if ($i ~ /^Filename:[[:space:]]*/) { fn = $i; sub(/^Filename:[[:space:]]*/, "", fn) }
            else if ($i ~ /^SHA256sum:[[:space:]]*/) { sha = $i; sub(/^SHA256sum:[[:space:]]*/, "", sha) }
          }
          if (got_p == pkg) {
            printf "%s\t%s\n", fn, sha
            exit
          }
        }
      ' "$tmp/Packages")
      [ -n "$meta" ] || { echo "verify-feed: $p not in $dir index" >&2; exit 1; }
      IFS=$'\t' read -r fn want_sha <<<"$meta"
      [ -n "$fn" ] && [ -n "$want_sha" ] || { echo "verify-feed: $p in $dir index missing Filename or SHA256sum" >&2; exit 1; }
      case "$fn" in /*|*..*|*/*) echo "verify-feed: unsafe Filename '$fn' for $p" >&2; exit 1 ;; esac
      curl -fsS "$base/$dir/$fn" -o "$tmp/$fn"
      got_sha=$(sha256_of "$tmp/$fn")
      [ "$got_sha" = "$want_sha" ] || { echo "verify-feed: $dir/$fn sha256 mismatch ($got_sha != $want_sha)" >&2; exit 1; }
      headers_ok "$fn"
    done
    headers_ok Packages.gz ;;
  *) echo "verify-feed: unknown format $fmt" >&2; exit 1 ;;
esac
echo "verify-feed: $dir ok ($*)"
