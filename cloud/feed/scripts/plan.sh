#!/usr/bin/env bash
set -euo pipefail
cfg=$1 live=${2:-}
here=$(cd "$(dirname "$0")" && pwd)
die() { echo "plan: $*" >&2; exit 1; }

treecache=$(mktemp -d)
trap 'rm -rf "$treecache"' EXIT

sha256_str() {
  if command -v sha256sum >/dev/null 2>&1; then
    printf '%s' "$1" | sha256sum | awk '{print $1}'
  else
    printf '%s' "$1" | shasum -a 256 | awk '{print $1}'
  fi
}

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

hash_key() {
  sha256_str "$1" | cut -c1-16
}

compute_recipe_hash() {
  local rdir="${PLAN_RECIPE_DIR:-$here/../../../.github/actions/build-luci-package}"
  [ -f "$rdir/action.yml" ] && [ -f "$rdir/entrypoint.sh" ] && [ -d "$rdir/scripts" ] \
    || die "missing build recipe files under $rdir"
  local acc="" f rel
  for f in "$rdir/action.yml" "$rdir/entrypoint.sh"; do
    rel=${f#"$rdir/"}
    acc="${acc}${rel}:$(sha256_file "$f")"$'\n'
  done
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    rel=${f#"$rdir/"}
    acc="${acc}${rel}:$(sha256_file "$f")"$'\n'
  done < <(find "$rdir/scripts" -maxdepth 1 -type f | LC_ALL=C sort)
  sha256_str "$acc"
}

jq -e 'type=="object" and (.feed|type)=="string" and (.sdk|type)=="object" and (.packages|type)=="array"' "$cfg" >/dev/null || die "bad config shape"
jq -e '(keys - ["feed","sdk","arches","packages"]) == []' "$cfg" >/dev/null || die "unknown top-level key"
jq -e '
  def relpath: (type=="string") and test("^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$") and (split("/") | all(.[]; . != "." and . != ".."));
  .packages | all(.[];
    (keys - ["pkg","repo","subpath","ref","feed","arch","langs","formats"]) == []
    and has("pkg") and has("repo")
    and ((has("subpath")|not) or ((has("feed")|not) and (.subpath | relpath)))
  )
' "$cfg" >/dev/null || die "bad package entry"
jq -e --argjson F "$(jq -c '.sdk|keys' "$cfg")" '.packages | all(.[]; (has("formats")|not) or ((.formats|type)=="array" and (.formats - $F) == []))' "$cfg" >/dev/null || die "formats must be a subset of the sdk keys"
jq -e --argjson F "$(jq -c '.sdk|keys' "$cfg")" '[.packages[] | .pkg as $p | (.formats // $F)[] | "\(.)|\($p)"] | length == (unique|length)' "$cfg" >/dev/null || die "a package is listed twice for one format"

feed=$(jq -r .feed "$cfg")
fmts=$(jq -r '.sdk|keys[]' "$cfg")
recipe_hash=$(compute_recipe_hash)

resolve() {
  local repo=$1 url=$2 ref=$3 out
  if [ -z "$ref" ] && [ -n "${GITHUB_REPOSITORY:-}" ] && [ "$repo" = "$GITHUB_REPOSITORY" ] && [[ "${GITHUB_SHA:-}" =~ ^[0-9a-f]{40}$ ]]; then
    printf '%s' "$GITHUB_SHA"
    return 0
  fi
  if [ -z "$ref" ]; then out=$(git ls-remote "$url" HEAD | awk '{print $1}')
  elif [[ "$ref" =~ ^[0-9a-f]{40}$ ]]; then out=$ref
  else out=$(git ls-remote "$url" "refs/heads/$ref" "refs/tags/$ref" | awk '{print $1}' | head -n1); fi
  [ -n "$out" ] || die "cannot resolve $ref in $url"
  printf '%s' "$out"
}

url_of() { case "$1" in *://*|*@*:*) printf '%s' "$1" ;; *) printf 'https://github.com/%s.git' "$1" ;; esac; }

# Compute deterministic materialized package tree hash excluding non-shipped
# dev/doc files (.dev, .github, .vscode, .claude, README.md, README_*.md,
# CLAUDE.md, AGENTS.md) so docs-only or .dev-only edits never force rebuilds.
resolve_materialized_tree() {
  local url=$1 sha=$2 sub=${3:-} rdir tree_spec listing
  rdir="$treecache/$(hash_key "$url")"
  if [ ! -d "$rdir" ]; then
    git init -q --bare "$rdir"
  fi
  if ! git -C "$rdir" cat-file -e "${sha}^{commit}" 2>/dev/null; then
    case "$url" in
      file://*) git -C "$rdir" fetch -q --depth=1 "$url" "$sha" ;;
      *)        git -C "$rdir" fetch -q --depth=1 --filter=blob:none "$url" "$sha" ;;
    esac
  fi
  if [ -n "$sub" ]; then
    git -C "$rdir" rev-parse --verify "${sha}:${sub}" >/dev/null 2>&1 || die "subpath '$sub' not found in $url @ $sha"
    tree_spec="${sha}:${sub}"
  else
    tree_spec="${sha}"
  fi
  listing=$(LC_ALL=C git -C "$rdir" ls-tree -r --full-tree "$tree_spec" \
    | awk -F'\t' '
        {
          p = $2
          if (p ~ /(^|\/)(\.dev|\.github|\.vscode|\.claude)(\/|$)/) next
          if (p ~ /(^|\/)(README\.md|README_[^\/]+\.md|CLAUDE\.md|AGENTS\.md)$/) next
          print $0
        }')
  if [ -z "$sub" ] && [ -z "$listing" ]; then
    sha256_str "empty-repo:$sha"
  else
    sha256_str "$listing"
  fi
}

LIVE_JSON='{}'
if [ -n "$live" ] && [ -f "$live" ]; then
  LIVE_JSON=$(jq -c 'if type=="object" then . else {} end' "$live" 2>/dev/null || echo '{}')
fi

pkgs='[]'
while read -r e; do
  raw_repo=$(jq -r .repo <<<"$e")
  url=$(url_of "$raw_repo"); sha=$(resolve "$raw_repo" "$url" "$(jq -r '.ref // ""' <<<"$e")")
  sub=$(jq -r '.subpath // ""' <<<"$e")
  has_feed=$(jq -r 'has("feed")' <<<"$e")
  stree=""
  if [ "$has_feed" != "true" ]; then
    stree=$(resolve_materialized_tree "$url" "$sha" "$sub")
  fi
  pkgs=$(jq -c --arg u "$url" --arg s "$sha" --arg sub "$sub" --arg st "$stree" --argjson e "$e" '
    . + [ ($e | (if has("feed") then "feed" else "repo" end) as $kind
          | {pkg, kind:$kind, url:$u, ref:$s}
          + (if $sub != "" then {subpath:$sub} else {} end)
          + (if $st != "" then {source_tree:$st} else {} end)
          + (if $kind=="feed" then {feed} else {} end)
          + {arch:(.arch // "all"), langs:(.langs // []), formats:(.formats // null)}) ]' <<<"$pkgs")
done < <(jq -c '.packages[]' "$cfg")

arches=$(jq -r '.arches // empty | .[]' "$cfg" | sort -u)
if [ -z "$arches" ] && jq -e '.packages|any(.[]; (.arch // "all") != "all")' "$cfg" >/dev/null; then
  first=$(printf '%s\n' $fmts | head -n1)
  arches=$("$here/upstream-arches.sh" "$first" "$(jq -r --arg f "$first" '.sdk[$f]' "$cfg")" | sort -u)
fi
arches_json=$(printf '%s\n' $arches | jq -R . | jq -sc 'map(select(length>0))')
jq -e --argjson A "$arches_json" '.packages | all(.[]; ((.arch // "all")|type)!="array" or (.arch - $A) == [])' "$cfg" >/dev/null \
  || die "a package lists an arch outside the arches set"

build_keys_for_target() {
  local fmt=$1 sdk=$2 target=$3 candidates=$4 map='{}' p pname kind src_id langs_csv bkey
  while read -r p; do
    [ -n "$p" ] || continue
    pname=$(jq -r .pkg <<<"$p")
    kind=$(jq -r .kind <<<"$p")
    langs_csv=$(jq -r '(.langs // []) | sort | unique | join(",")' <<<"$p")
    if [ "$kind" = "feed" ]; then
      src_id="feed:$(jq -r .feed <<<"$p")@$(jq -r .ref <<<"$p")"
    else
      src_id="tree:$(jq -r '.subpath // "."' <<<"$p"):$(jq -r .source_tree <<<"$p")"
    fi
    bkey=$(sha256_str "v1|pkg=${pname}|kind=${kind}|fmt=${fmt}|sdk=${sdk}|target=${target}|source=${src_id}|langs=${langs_csv}|recipe=${recipe_hash}")
    map=$(jq -c --arg k "$pname" --arg v "$bkey" '. + {($k): $v}' <<<"$map")
  done < <(jq -c '.[]' <<<"$candidates")
  printf '%s' "$map"
}

cells='[]'
for f in $fmts; do
  sdk=$(jq -r --arg f "$f" '.sdk[$f]' "$cfg")
  noarch_candidates=$(jq -c --arg f "$f" '[.[] | select(.formats == null or (.formats|index($f)) != null) | select(.arch=="all")]' <<<"$pkgs")
  noarch_bkeys=$(build_keys_for_target "$f" "$sdk" "noarch" "$noarch_candidates")

  cells=$(jq -c --arg f "$f" --arg sdk "$sdk" --argjson A "$noarch_candidates" --argjson BK "$noarch_bkeys" --argjson L "$LIVE_JSON" '
    def expected_names($p):
      ($p.pkg | sub("^luci-(app|mod|theme|proto|lib)-"; "")) as $short
      | [$p.pkg] + [(($p.langs // []) | sort | unique)[] as $l | "luci-i18n-\($short)-\($l)"];
    def is_fresh:
      . as $p
      | ($BK[$p.pkg] // "") as $want_bk
      | (($L.sdk[$f] // "") == $sdk)
        and ($want_bk != "")
        and (
          ([ ($L.channels.snapshots[$f] // [])[]? | select((.source // .pkg) == $p.pkg) ]) as $entries
          | all(expected_names($p)[]; . as $name | any($entries[]; .pkg == $name and (.build_key // "") == $want_bk))
        );
    def spec:
      {pkg, repo:.url, ref}
      + (if (.subpath // "") != "" then {subpath} else {} end)
      + (if .kind=="feed" then {feed} else {} end)
      + {arch, langs};
    def ovkey: if .kind=="feed" then "\(.feed)@\(.ref)" else "" end;
    . + [{id:"\($f)-noarch", fmt:$f, sdk:$sdk, target:"noarch", arch:"x86_64", dir:"snapshots/\($f)", override:"",
          build:[$A[] | select(.kind!="feed" and (is_fresh|not)) | spec],
          reuse:[$A[] | select(is_fresh) | .pkg],
          build_keys:$BK}]
      + ([ $A[] | select(.kind=="feed" and (is_fresh|not)) | ovkey ] | unique
         | map(. as $k | {id:"\($f)-noarch-\($k|split("@")[0])", fmt:$f, sdk:$sdk, target:"noarch", arch:"x86_64", dir:"snapshots/\($f)", override:$k,
                          build:[$A[] | select(.kind=="feed" and ovkey==$k and (is_fresh|not)) | spec],
                          reuse:[],
                          build_keys:$BK}))' <<<"$cells")

  for a in $arches; do
    arch_candidates=$(jq -c --arg f "$f" --arg a "$a" '
      [.[] | select(.formats == null or (.formats|index($f)) != null)
           | select(.arch=="any" or ((.arch|type)=="array" and (.arch|index($a))!=null))]
    ' <<<"$pkgs")
    arch_bkeys=$(build_keys_for_target "$f" "$sdk" "$a" "$arch_candidates")

    cells=$(jq -c --arg f "$f" --arg sdk "$sdk" --arg a "$a" --argjson A "$arch_candidates" --argjson BK "$arch_bkeys" --argjson L "$LIVE_JSON" '
      def expected_names($p):
        ($p.pkg | sub("^luci-(app|mod|theme|proto|lib)-"; "")) as $short
        | [$p.pkg] + [(($p.langs // []) | sort | unique)[] as $l | "luci-i18n-\($short)-\($l)"];
      def is_fresh:
        . as $p
        | ($BK[$p.pkg] // "") as $want_bk
        | (($L.sdk[$f] // "") == $sdk)
          and ($want_bk != "")
          and (
            ([ ($L.arches[$a][$f] // [])[]? | select((.source // .pkg) == $p.pkg) ]) as $entries
            | all(expected_names($p)[]; . as $name | any($entries[]; .pkg == $name and (.build_key // "") == $want_bk))
          );
      def spec:
        {pkg, repo:.url, ref}
        + (if (.subpath // "") != "" then {subpath} else {} end)
        + (if .kind=="feed" then {feed} else {} end)
        + {arch, langs};
      def ovkey: if .kind=="feed" then "\(.feed)@\(.ref)" else "" end;
      . + [{id:"\($f)-\($a)", fmt:$f, sdk:$sdk, target:$a, arch:$a, dir:"snapshots/\($f)/\($a)", override:"",
            build:[$A[] | select(.kind!="feed" and (is_fresh|not)) | spec],
            reuse:[$A[] | select(is_fresh) | .pkg],
            build_keys:$BK}]
        + ([ $A[] | select(.kind=="feed" and (is_fresh|not)) | ovkey ] | unique
           | map(. as $k | {id:"\($f)-\($a)-\($k|split("@")[0])", fmt:$f, sdk:$sdk, target:$a, arch:$a, dir:"snapshots/\($f)/\($a)", override:$k,
                            build:[$A[] | select(.kind=="feed" and ovkey==$k and (is_fresh|not)) | spec],
                            reuse:[],
                            build_keys:$BK}))' <<<"$cells")
  done
done

pkgs=$(jq -c --argjson C "$cells" --argjson F "$(printf '%s\n' $fmts | jq -R . | jq -sc .)" '
  map(. as $p | . + {changed: ([$F[] as $f | {key:$f, value: ([$C[] | select(.fmt==$f) | .build[] | .pkg] | index($p.pkg) != null)}] | from_entries)})' <<<"$pkgs")

jq -n --arg feed "$feed" --arg recipe "$recipe_hash" --argjson sdk "$(jq -c .sdk "$cfg")" --argjson A "$arches_json" \
  --argjson P "$pkgs" --argjson C "$cells" \
  '{feed:$feed, sdk:$sdk, recipe:$recipe, arches:$A, packages:$P, cells:$C,
    any_changed:([$C[] | (.build|length>0)] | any)}'
