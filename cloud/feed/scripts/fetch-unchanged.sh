#!/usr/bin/env bash
set -euo pipefail
plan=$1 live=$2 base=$3 cache=$4

sha() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1"
  else
    shasum -a 256 "$1"
  fi | cut -d' ' -f1
}

future_iso() {
  local secs=${1:-86400}
  date -u -d "+${secs} seconds" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null \
    || date -u -v+"${secs}"S +%Y-%m-%dT%H:%M:%SZ 2>/dev/null \
    || python3 -c "import datetime,sys; print((datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(seconds=int(sys.argv[1]))).strftime('%Y-%m-%dT%H:%M:%SZ'))" "$secs"
}

now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
default_exp=$(future_iso "${RETENTION_SECONDS:-86400}")
mkdir -p "$cache/.prev"
meta_jsonl="$cache/.prev/retained.jsonl"
: > "$meta_jsonl"

while read -r cell; do
  [ -n "$cell" ] || continue
  dir=$(jq -r .dir <<<"$cell"); fmt=$(jq -r .fmt <<<"$cell")
  mkdir -p "$cache/$dir"
  case "$dir" in
    snapshots/*/*) arch=${dir##*/}; q=".arches[\"$arch\"][\"$fmt\"]" ;;
    *) q=".channels.snapshots[\"$fmt\"]" ;;
  esac

  while read -r src; do
    [ -n "$src" ] || continue
    while read -r ent; do
      [ -n "$ent" ] || continue
      f=$(jq -r .file <<<"$ent"); want=$(jq -r .sha256 <<<"$ent"); dst="$cache/$dir/$f"
      if [ -f "$dst" ] && [ "$(sha "$dst")" = "$want" ]; then continue; fi
      curl -fsS --retry 3 "$base/$dir/$f" -o "$dst"
      [ "$(sha "$dst")" = "$want" ] || { echo "fetch-unchanged: sha256 mismatch for $dir/$f" >&2; rm -f "$dst"; exit 1; }
    done < <(jq -c --arg s "$src" "$q[]? | select(.source==\$s)" "$live")
  done < <(jq -r '.reuse[]' <<<"$cell")

  # Cache newly displaced N-1 binaries for rebuilt packages (best-effort) so
  # retain-prev.sh keeps old versioned filenames HTTP-200 during CDN rollover.
  while read -r src; do
    [ -n "$src" ] || continue
    while read -r ent; do
      [ -n "$ent" ] || continue
      f=$(jq -r .file <<<"$ent"); want=$(jq -r .sha256 <<<"$ent")
      mkdir -p "$cache/.prev/$dir"
      dst="$cache/.prev/$dir/$f"
      if [ ! -f "$dst" ] || [ "$(sha "$dst")" != "$want" ]; then
        if curl -fsS --retry 2 "$base/$dir/$f" -o "$dst" 2>/dev/null; then
          [ "$(sha "$dst")" = "$want" ] || rm -f "$dst"
        else
          rm -f "$dst"
        fi
      fi
      if [ -f "$dst" ]; then
        jq -nc --arg f "$f" --arg d "$dir" --arg s "$want" --arg exp "$default_exp" \
          '{file:$f, dir:$d, sha256:$s, expires_at:$exp}' >> "$meta_jsonl"
      fi
    done < <(jq -c --arg s "$src" "$q[]? | select(.source==\$s)" "$live" 2>/dev/null || true)
  done < <(jq -r '.build[]?.pkg // empty' <<<"$cell")
done < <(jq -c '.cells[]' "$plan")

# Carry forward still-unexpired N-1 retained binaries from live.json so a second
# deployment minutes later does not prematurely purge rollover binaries.
if [ -f "$live" ]; then
  while read -r rent; do
    [ -n "$rent" ] || continue
    rfile=$(jq -r '.file // empty' <<<"$rent")
    rdir=$(jq -r '.dir // empty' <<<"$rent")
    rwant=$(jq -r '.sha256 // empty' <<<"$rent")
    rexp=$(jq -r '.expires_at // empty' <<<"$rent")
    [ -n "$rfile" ] && [ -n "$rdir" ] && [ -n "$rwant" ] && [ -n "$rexp" ] || continue
    case "$rdir/$rfile" in
      /*|*..*|snapshots/*) ;;
    esac
    case "$rdir" in snapshots/*) ;; *) continue ;; esac
    case "$rfile" in */*|*..*) continue ;; esac
    case "$rdir" in *..*) continue ;; esac

    mkdir -p "$cache/.prev/$rdir"
    dst="$cache/.prev/$rdir/$rfile"
    if [ ! -f "$dst" ] || [ "$(sha "$dst")" != "$rwant" ]; then
      if curl -fsS --retry 2 "$base/$rdir/$rfile" -o "$dst" 2>/dev/null; then
        [ "$(sha "$dst")" = "$rwant" ] || rm -f "$dst"
      else
        rm -f "$dst"
      fi
    fi
    if [ -f "$dst" ]; then
      jq -nc --arg f "$rfile" --arg d "$rdir" --arg s "$rwant" --arg exp "$rexp" \
        '{file:$f, dir:$d, sha256:$s, expires_at:$exp}' >> "$meta_jsonl"
    fi
  done < <(jq -c --arg now "$now" '.retained[]? | select((.expires_at // "") > $now)' "$live" 2>/dev/null || true)
fi
