#!/usr/bin/env bash
set -euo pipefail
plan=$1 art=$2 cache=$3 live=$4 dist=$5

live_query_for() {
  case "$1" in
    snapshots/*/*) printf '.arches["%s"]["%s"]' "${1##*/}" "$2" ;;
    *) printf '.channels.snapshots["%s"]' "$2" ;;
  esac
}

enrich_pkg_from_plan() {
  local cell=$1 fmt=$2 pkg_json=$3 pname bkey pmeta
  pname=$(jq -r .pkg <<<"$pkg_json")
  bkey=$(jq -r --arg p "$pname" '.build_keys[$p] // empty' <<<"$cell")
  pmeta=$(jq -c --arg p "$pname" --arg f "$fmt" '
    ([.packages // [] | .[] | select(.pkg == $p and (.formats == null or (.formats | index($f)) != null))][0]) // {}
  ' "$plan")
  jq -c --arg bk "$bkey" --argjson pm "$pmeta" '
    (if ((.ref // "") == "") and (($pm.ref // "") != "") then . + {ref: $pm.ref} else . end)
    | (if (($pm.subpath // "") != "") then . + {subpath: $pm.subpath} else . end)
    | (if (($pm.source_tree // "") != "") then . + {source_tree: $pm.source_tree} else . end)
    | (if $bk != "" then
         . + {build_key: $bk}
         | .files |= map(. + {build_key: $bk})
       else . end)
  ' <<<"$pkg_json"
}

entries_from_live() {
  local cell=$1 dir=$2 fmt=$3 src=$4 q bkey
  q=$(live_query_for "$dir" "$fmt")
  bkey=$(jq -r --arg p "$src" '.build_keys[$p] // empty' <<<"$cell")
  jq -c --arg s "$src" --arg bk "$bkey" "[ $q[]? | select(.source==\$s) ]
    | ((\$bk | if . != \"\" then . else (.[0].build_key // \"\") end)) as \$ebk
    | ({pkg:\$s, kind:\"reused\", ref:(.[0].ref // \"\"), declared_arch:(.[0].arch // \"noarch\"),
        files: map({file, name:.pkg, version, arch, size, sha256} + (if \$ebk != \"\" then {build_key: \$ebk} else {} end))}
       + (if (.[0].subpath // \"\") != \"\" then {subpath: .[0].subpath} else {} end)
       + (if (.[0].source_tree // \"\") != \"\" then {source_tree: .[0].source_tree} else {} end)
       + (if \$ebk != \"\" then {build_key: \$ebk} else {} end))" "$live"
}

reuse_unchanged_i18n() {
  local dir=$1 fmt=$2 pkg_json=$3 q out_files fobj fname pname prev_json prev_sha prev_size prev_stree cached src_name cur_sdk prev_sdk cur_stree can_reuse
  [ -f "$live" ] || { printf '%s\n' "$pkg_json"; return 0; }
  q=$(live_query_for "$dir" "$fmt")
  src_name=$(jq -r '.pkg // empty' <<<"$pkg_json")
  cur_sdk=$(jq -r --arg f "$fmt" '.sdk[$f] // empty' "$plan")
  prev_sdk=$(jq -r --arg f "$fmt" '.sdk[$f] // empty' "$live" 2>/dev/null || true)
  cur_stree=$(jq -r --arg p "$src_name" --arg f "$fmt" '
    ([.packages // [] | .[] | select(.pkg == $p and (.formats == null or (.formats | index($f)) != null))][0].source_tree) // empty
  ' "$plan")
  out_files='[]'
  while read -r fobj; do
    [ -n "$fobj" ] || continue
    fname=$(jq -r .file <<<"$fobj")
    pname=$(jq -r .name <<<"$fobj")
    prev_json=$(jq -c --arg fn "$fname" "$q[]? | select(.file==\$fn)" "$live" 2>/dev/null | head -n1 || true)
    if [ -n "$prev_json" ]; then
      can_reuse=0
      if [[ "$pname" == luci-i18n-* ]]; then
        can_reuse=1
      elif [ -n "$cur_stree" ] && [ -n "$cur_sdk" ] && [ "$cur_sdk" = "$prev_sdk" ]; then
        prev_stree=$(jq -r '.source_tree // empty' <<<"$prev_json")
        if [ "$cur_stree" = "$prev_stree" ]; then
          can_reuse=1
        fi
      fi
      if [ "$can_reuse" = 1 ]; then
        prev_sha=$(jq -r '.sha256 // empty' <<<"$prev_json")
        prev_size=$(jq -r '.size // empty' <<<"$prev_json")
        cached="$cache/.prev/$dir/$fname"
        if [ -n "$prev_sha" ] && [ -f "$cached" ]; then
          fobj=$(jq -c --arg sha "$prev_sha" --argjson sz "${prev_size:-0}" --arg src "$cached" \
            '. + {sha256: $sha, size: (if $sz > 0 then $sz else .size end), _reuse_path: $src}' <<<"$fobj")
        fi
      fi
    fi
    out_files=$(jq -c --argjson item "$fobj" '. + [$item]' <<<"$out_files")
  done < <(jq -c '.files[]' <<<"$pkg_json")
  jq -c --argjson files "$out_files" '. + {files: $files}' <<<"$pkg_json"
}

check_version_monotonicity() {
  local dir=$1 fmt=$2 pkg_json=$3 q fobj fname fsha prev_sha msg
  [ -f "$live" ] || return 0
  q=$(live_query_for "$dir" "$fmt")
  while read -r fobj; do
    [ -n "$fobj" ] || continue
    fname=$(jq -r .file <<<"$fobj")
    fsha=$(jq -r .sha256 <<<"$fobj")
    prev_sha=$(jq -r --arg fn "$fname" "$q[]? | select(.file==\$fn) | .sha256 // empty" "$live" 2>/dev/null | head -n1 || true)
    if [ -n "$prev_sha" ] && [ "$prev_sha" != "$fsha" ]; then
      msg="assemble: rebuilt package overwrites identical filename '$dir/$fname' ($prev_sha -> $fsha) without bumping PKG_VERSION or PKG_RELEASE"
      if [ "${STRICT_VERSION_BUMP:-1}" != "0" ]; then
        echo "$msg" >&2
        return 1
      fi
      echo "warning: $msg" >&2
    fi
  done < <(jq -c '.files[]' <<<"$pkg_json")
}

cell_packages() {
  local cell=$1 dst=$2 id dir fmt p fobj f rpath src
  id=$(jq -r .id <<<"$cell"); dir=$(jq -r .dir <<<"$cell"); fmt=$(jq -r .fmt <<<"$cell")
  if jq -e '.build|length>0' <<<"$cell" >/dev/null; then
    [ -f "$art/$id/build-info.json" ] || { echo "assemble: missing artifact for $id" >&2; return 1; }
    while read -r p; do
      [ -n "$p" ] || continue
      p=$(reuse_unchanged_i18n "$dir" "$fmt" "$p") || return 1
      check_version_monotonicity "$dir" "$fmt" "$p" || return 1
      p=$(enrich_pkg_from_plan "$cell" "$fmt" "$p") || return 1
      while read -r fobj; do
        [ -n "$fobj" ] || continue
        f=$(jq -r .file <<<"$fobj")
        rpath=$(jq -r '._reuse_path // empty' <<<"$fobj")
        if [ -n "$rpath" ]; then
          cp -f "$rpath" "$dst/$f" || return 1
        else
          cp -f "$art/$id/$f" "$dst/" || return 1
        fi
      done < <(jq -c '.files[]' <<<"$p")
      p=$(jq -c '.files |= map(del(._reuse_path))' <<<"$p")
      printf '%s\n' "$p"
    done < <(jq -c '.packages[]' "$art/$id/build-info.json")
  fi
  while read -r src; do
    [ -n "$src" ] || continue
    p=$(entries_from_live "$cell" "$dir" "$fmt" "$src") || return 1
    while read -r f; do
      [ -n "$f" ] || continue
      cp -f "$cache/$dir/$f" "$dst/" || return 1
    done < <(jq -r '.files[].file' <<<"$p")
    printf '%s\n' "$p"
  done < <(jq -r '.reuse[]' <<<"$cell")
}

while read -r dir; do
  [ -n "$dir" ] || continue
  first=$(jq -c --arg d "$dir" '[.cells[] | select(.dir==$d)][0]' "$plan")
  fmt=$(jq -r .fmt <<<"$first"); target=$(jq -r .target <<<"$first"); sdk=$(jq -r .sdk <<<"$first")
  dst="$dist/$dir"; rm -rf "$dst"; mkdir -p "$dst"
  pk=""
  while read -r cell; do
    [ -n "$cell" ] || continue
    part=$(cell_packages "$cell" "$dst") || exit 1
    pk="$pk"$'\n'"$part"
  done < <(jq -c --arg d "$dir" '.cells[] | select(.dir==$d)' "$plan")
  if [ "$target" != noarch ]; then
    while read -r cell; do
      [ -n "$cell" ] || continue
      part=$(cell_packages "$cell" "$dst") || exit 1
      pk="$pk"$'\n'"$part"
    done < <(jq -c --arg f "$fmt" '.cells[] | select(.fmt==$f and .target=="noarch")' "$plan")
  fi
  printf '%s\n' "$pk" | grep -v '^$' | jq -sc --arg sdk "$sdk" --arg a "$target" --arg t "$fmt" \
    '{sdk:$sdk, arch:$a, pkg_type:(if $t=="opkg" then "ipk" else "apk" end), packages:.}' > "$dst/build-info.json"
done < <(jq -r '[.cells[].dir] | unique | .[]' "$plan")
