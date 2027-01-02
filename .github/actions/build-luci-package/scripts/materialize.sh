#!/usr/bin/env bash
set -euo pipefail
spec=$1 work=$2
mkdir -p "$work/feed" "$work/src" "$work/repos"
: > "$work/feed-overrides.txt"
cp "$spec" "$work/spec.json"

sync_tree() {
  rsync -a --delete --exclude .github --exclude .vscode --exclude .claude --exclude .dev "$1/" "$2/"
  if [ -f "$2/Makefile" ] && grep -q '^include \.\./\.\./luci\.mk' "$2/Makefile"; then
    sed -i.bak 's|^include \.\./\.\./luci\.mk|include $(TOPDIR)/feeds/luci/luci.mk|' "$2/Makefile"
    rm -f "$2/Makefile.bak"
  fi
}

fmt_yday() {
  date -u -d "@$1" "+%y.%j" 2>/dev/null || date -u -r "$1" "+%y.%j"
}

git_findrev() {
  local repo=$1 rev=$2; shift 2
  local line ts hash secs yday
  line=$(git -C "$repo" log -1 --format="%ct %h" --abbrev=7 "$rev" -- "$@" 2>/dev/null || true)
  [ -n "$line" ] || return 1
  ts=${line%% *}
  hash=${line#* }
  secs=$((ts % 86400))
  yday=$(fmt_yday "$ts")
  printf '%s.%05d~%s' "$yday" "$secs" "$hash"
}

ensure_commit_history() {
  local repo=$1 rev=$2 git_dir origin_url resolved_rev
  git_dir=$(git -C "$repo" rev-parse --git-dir 2>/dev/null || true)
  [ -n "$git_dir" ] || return 0
  case "$git_dir" in
    /*) ;;
    *) git_dir="$repo/$git_dir" ;;
  esac
  [ -f "$git_dir/shallow" ] || return 0
  origin_url=$(git -C "$repo" remote get-url origin 2>/dev/null || true)
  [ -n "$origin_url" ] || return 0
  resolved_rev=$(git -C "$repo" rev-parse "$rev" 2>/dev/null || printf '%s' "$rev")
  case "$origin_url" in
    file://*)
      git -C "$repo" fetch -q --unshallow origin "$resolved_rev" 2>/dev/null \
        || git -C "$repo" fetch -q --unshallow origin 2>/dev/null || true
      ;;
    *)
      git -C "$repo" fetch -q --filter=blob:none --unshallow origin "$resolved_rev" 2>/dev/null \
        || git -C "$repo" fetch -q --filter=blob:none --unshallow origin 2>/dev/null || true
      ;;
  esac
}

# Materialized subpath trees lose their parent .git directory, causing luci.mk's
# findrev fallback to emit 0.YYMMDD.SSSSS (< upstream 25.x/26.x). Precompute the
# exact luci.mk findrev strings from the source git history when the Makefile
# does not pin PKG_VERSION/PKG_SRC_VERSION or PKG_PO_VERSION itself.
inject_git_versions() {
  local mk=$1 repo=$2 rev=$3 rel=$4
  [ -f "$mk" ] || return 0
  grep -q 'luci\.mk' "$mk" || return 0
  local need_src=0 need_po=0 src_ver="" po_ver=""
  if ! grep -qE '^[[:space:]]*(PKG_VERSION|PKG_SRC_VERSION)[[:space:]]*[:?+]?=' "$mk"; then
    need_src=1
  fi
  if [ -d "$(dirname "$mk")/po" ] && ! grep -qE '^[[:space:]]*PKG_PO_VERSION[[:space:]]*[:?+]?=' "$mk"; then
    need_po=1
  fi
  [ "$need_src" = 1 ] || [ "$need_po" = 1 ] || return 0

  # Shallow (--depth=1) clones only fetch the commit graph when luci.mk actually
  # needs git history for PKG_SRC_VERSION or PKG_PO_VERSION.
  ensure_commit_history "$repo" "$rev"

  local target po_target
  if [ -n "$rel" ]; then
    target="$rel"
    po_target="$rel/po"
  else
    target="."
    po_target="po"
  fi
  if [ "$need_src" = 1 ]; then
    src_ver=$(git_findrev "$repo" "$rev" "$target" ":(exclude)$po_target" || true)
  fi
  if [ "$need_po" = 1 ]; then
    po_ver=$(git_findrev "$repo" "$rev" "$po_target" || true)
  fi
  [ -n "$src_ver" ] || [ -n "$po_ver" ] || return 0

  awk -v sv="$src_ver" -v pv="$po_ver" '
    /^include \$\(TOPDIR\)\/feeds\/luci\/luci\.mk/ && !done {
      if (sv != "") print "PKG_SRC_VERSION:=" sv
      if (pv != "") print "PKG_PO_VERSION:=" pv
      done = 1
    }
    { print }
  ' "$mk" > "$mk.tmp" && mv "$mk.tmp" "$mk"
}

repo_key() {
  if command -v sha256sum >/dev/null 2>&1; then
    printf '%s' "$1" | sha256sum | cut -c1-16
  else
    printf '%s' "$1" | shasum -a 256 | cut -c1-16
  fi
}

fetch_shallow_ref() {
  local dir=$1 url=$2 ref=$3
  if git -C "$dir" cat-file -e "${ref}^{commit}" 2>/dev/null; then
    return 0
  fi
  case "$url" in
    file://*) git -C "$dir" fetch -q --depth=1 origin "$ref" ;;
    *)        git -C "$dir" fetch -q --depth=1 --filter=blob:none origin "$ref" ;;
  esac
}

enriched='[]'
while read -r e; do
  pkg=$(jq -r .pkg <<<"$e"); kind=$(jq -r .kind <<<"$e")
  case "$kind" in
    local)
      local_src=$(jq -r .path <<<"$e")
      sync_tree "$local_src" "$work/feed/$pkg"
      if [ ! -d "$work/feed/$pkg/.git" ] && git -C "$local_src" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
        groot=$(git -C "$local_src" rev-parse --show-toplevel)
        grel=$(git -C "$local_src" rev-parse --show-prefix)
        inject_git_versions "$work/feed/$pkg/Makefile" "$groot" HEAD "${grel%/}"
      fi
      enriched=$(jq -c --argjson e "$e" '. + [$e]' <<<"$enriched") ;;
    repo)
      url=$(jq -r .url <<<"$e"); ref=$(jq -r .ref <<<"$e"); subpath=$(jq -r '.subpath // ""' <<<"$e")
      if [ -n "$subpath" ]; then
        rdir="$work/repos/$(repo_key "$url")"
        if [ ! -d "$rdir/.git" ]; then
          mkdir -p "$rdir"
          git -C "$rdir" init -q
          git -C "$rdir" remote add origin "$url"
          case "$url" in
            file://*) ;;
            *)
              git -C "$rdir" config remote.origin.promisor true
              git -C "$rdir" config remote.origin.partialCloneFilter blob:none
              ;;
          esac
          git -C "$rdir" sparse-checkout init --cone
        fi
        git -C "$rdir" sparse-checkout add "$subpath"
        fetch_shallow_ref "$rdir" "$url" "$ref"
        git -C "$rdir" -c advice.detachedHead=false checkout -q "$ref"
        [ -d "$rdir/$subpath" ] || { echo "materialize: subpath '$subpath' not found in $url @ $ref" >&2; exit 1; }
        stree=$(git -C "$rdir" rev-parse "${ref}:${subpath}")
        sync_tree "$rdir/$subpath" "$work/feed/$pkg"
        inject_git_versions "$work/feed/$pkg/Makefile" "$rdir" "$ref" "$subpath"
        enriched=$(jq -c --argjson e "$e" --arg st "$stree" '. + [$e + {source_tree: $st}]' <<<"$enriched")
      else
        rm -rf "$work/src/$pkg"
        mkdir -p "$work/src/$pkg"
        git -C "$work/src/$pkg" init -q
        git -C "$work/src/$pkg" remote add origin "$url"
        case "$url" in
          file://*) ;;
          *)
            git -C "$work/src/$pkg" config remote.origin.promisor true
            git -C "$work/src/$pkg" config remote.origin.partialCloneFilter blob:none
            ;;
        esac
        fetch_shallow_ref "$work/src/$pkg" "$url" "$ref"
        git -C "$work/src/$pkg" -c advice.detachedHead=false checkout -q "$ref"
        if [ -f "$work/src/$pkg/Makefile" ] && grep -q 'luci\.mk' "$work/src/$pkg/Makefile"; then
          if ! grep -qE '^[[:space:]]*(PKG_VERSION|PKG_SRC_VERSION)[[:space:]]*[:?+]?=' "$work/src/$pkg/Makefile" \
             || { [ -d "$work/src/$pkg/po" ] && ! grep -qE '^[[:space:]]*PKG_PO_VERSION[[:space:]]*[:?+]?=' "$work/src/$pkg/Makefile"; }; then
            ensure_commit_history "$work/src/$pkg" "$ref"
          fi
        fi
        sync_tree "$work/src/$pkg" "$work/feed/$pkg"
        enriched=$(jq -c --argjson e "$e" '. + [$e]' <<<"$enriched")
      fi ;;
    feed)
      printf '%s %s %s\n' "$(jq -r .feed <<<"$e")" "$(jq -r .url <<<"$e")" "$(jq -r .ref <<<"$e")" \
        >> "$work/feed-overrides.txt"
      enriched=$(jq -c --argjson e "$e" '. + [$e]' <<<"$enriched") ;;
    *) echo "materialize: unknown kind $kind" >&2; exit 1 ;;
  esac
done < <(jq -c '.[]' "$spec")

if jq -e 'any(.[]; has("source_tree"))' <<<"$enriched" >/dev/null; then
  printf '%s\n' "$enriched" > "$work/spec.json"
fi

sort -u -o "$work/feed-overrides.txt" "$work/feed-overrides.txt"
jq -r '.[] | [.pkg, .kind, (.feed // "-")] | @tsv' "$spec" > "$work/pkgs.tsv"
jq -r '[.[].langs[]] | unique | .[]' "$spec" > "$work/langs.txt"
