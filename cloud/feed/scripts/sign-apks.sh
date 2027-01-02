#!/usr/bin/env bash
# Sign newly built APKv3 (.apk) packages on the trusted host runner outside the
# SDK container and refresh their size + sha256 entries in build-info.json.
set -euo pipefail

apk_bin=$1
target_dir=$2

[ -n "${APK_KEY:-}" ] || { echo "sign-apks: APK_KEY is empty" >&2; exit 1; }
[ -x "$apk_bin" ] || { echo "sign-apks: apk binary not executable at $apk_bin" >&2; exit 1; }
[ -d "$target_dir" ] || exit 0

apk_bin=$(cd "$(dirname "$apk_bin")" && pwd)/$(basename "$apk_bin")
tmp=$(mktemp -d)
chmod 700 "$tmp"
trap 'rm -rf "$tmp"' EXIT

key_file="$tmp/private-key.pem"
keys_dir="$tmp/keys"
root_dir="$tmp/root"
extract_dir="$tmp/extract"
mkdir -p "$keys_dir" "$root_dir/etc/apk/keys" "$root_dir/lib/apk/db"
(umask 077 && printf '%s\n' "$APK_KEY" > "$key_file")
openssl pkey -in "$key_file" -pubout -out "$keys_dir/signing.pub" 2>/dev/null

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

size_of() {
  if stat -c %s "$1" >/dev/null 2>&1; then
    stat -c %s "$1"
  else
    stat -f %z "$1"
  fi
}

signed_count=0
while IFS= read -r -d '' apk_file; do
  orig_size=$(size_of "$apk_file")
  "$apk_bin" adbsign --allow-untrusted --reset-signatures --sign-key "$key_file" "$apk_file"

  # Verify cryptographic signature AND full ADB data block integrity so a
  # silent adbsign truncation can never reach a GitHub Release or live feed.
  "$apk_bin" verify --root "$root_dir" --keys-dir "$keys_dir" "$apk_file"
  rm -rf "$extract_dir" && mkdir -p "$extract_dir"
  "$apk_bin" extract --root "$root_dir" --keys-dir "$keys_dir" --destination "$extract_dir" "$apk_file" >/dev/null
  new_size=$(size_of "$apk_file")
  if [ "$orig_size" -gt 4096 ] && [ "$new_size" -lt $((orig_size / 2)) ]; then
    echo "sign-apks: $apk_file shrank suspiciously ($orig_size -> $new_size bytes)" >&2
    exit 1
  fi
  signed_count=$((signed_count + 1))

  dir=$(dirname "$apk_file")
  base=$(basename "$apk_file")
  info="$dir/build-info.json"
  if [ -f "$info" ]; then
    new_sha=$(sha256_of "$apk_file")
    jq --arg f "$base" --arg s "$new_sha" --argjson z "$new_size" '
      .packages |= map(
        .files |= map(
          if .file == $f then . + {sha256: $s, size: $z} else . end
        )
      )
    ' "$info" > "$info.tmp"
    mv "$info.tmp" "$info"
  fi
done < <(find "$target_dir" -type f -name '*.apk' -print0)

echo "sign-apks: signed and verified $signed_count .apk file(s) under $target_dir"
