#!/usr/bin/env bash
# Copy N-1 previous package binaries (cached before indexing) into dist/<dir>/
# AFTER index-dir.sh has built single-version indexes, so edge-cached clients
# reading the previous 30s index window never encounter HTTP 404s during deploy,
# and record retained file metadata for gen-manifest.sh durable rollover persistence.
set -euo pipefail

cache=$1
dist=$2
prev_root="$cache/.prev"
rm -f "$dist/.retained.json"
[ -d "$prev_root" ] || exit 0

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

future_iso() {
  local secs=${1:-86400}
  date -u -d "+${secs} seconds" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null \
    || date -u -v+"${secs}"S +%Y-%m-%dT%H:%M:%SZ 2>/dev/null \
    || python3 -c "import datetime,sys; print((datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(seconds=int(sys.argv[1]))).strftime('%Y-%m-%dT%H:%M:%SZ'))" "$secs"
}

default_exp=$(future_iso "${RETENTION_SECONDS:-86400}")
meta_jsonl="$prev_root/retained.jsonl"
tmp_out=$(mktemp)
trap 'rm -f "$tmp_out"' EXIT

retained=0
while IFS= read -r -d '' prev_file; do
  rel=${prev_file#"$prev_root/"}
  dst="$dist/$rel"
  if [ ! -e "$dst" ] && [ -d "$(dirname "$dst")" ]; then
    cp -f "$prev_file" "$dst"
    rdir=$(dirname "$rel")
    rfile=$(basename "$rel")
    rsha=$(sha256_of "$dst")
    rsize=$(size_of "$dst")
    rexp=""
    if [ -f "$meta_jsonl" ]; then
      rexp=$(jq -r --arg d "$rdir" --arg f "$rfile" 'select(.dir==$d and .file==$f) | .expires_at // empty' "$meta_jsonl" | head -n1 || true)
    fi
    [ -n "$rexp" ] || rexp="$default_exp"
    jq -nc --arg f "$rfile" --arg d "$rdir" --arg s "$rsha" --argjson z "$rsize" --arg exp "$rexp" \
      '{file:$f, dir:$d, sha256:$s, size:$z, expires_at:$exp}' >> "$tmp_out"
    retained=$((retained + 1))
  fi
done < <(find "$prev_root" -type f \( -name '*.apk' -o -name '*.ipk' \) -print0)

mkdir -p "$dist"
jq -sc 'sort_by([.dir, .file])' "$tmp_out" > "$dist/.retained.json"

echo "retain-prev: kept $retained previous (N-1) package file(s) across rollover window"
