#!/usr/bin/env bash
set -euo pipefail
dist=$1 feed=$2 sdk_json=$3
now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
entries() {
  [ -f "$1" ] || { printf '[]'; return; }
  jq -c '[.packages[] as $p | $p.files[] | ({pkg:.name, version, file, size, sha256, arch, source:$p.pkg, ref:$p.ref}
    + (if ($p.subpath // "") != "" then {subpath:$p.subpath} else {} end)
    + (if ($p.source_tree // "") != "" then {source_tree:$p.source_tree} else {} end)
    + (if ((.build_key // $p.build_key // "") != "") then {build_key:(.build_key // $p.build_key)} else {} end))]' "$1"
}
fmts=$(jq -r 'keys[]' <<<"$sdk_json")
channels='{}'; built='{}'
for f in $fmts; do
  channels=$(jq -c --arg f "$f" --argjson e "$(entries "$dist/snapshots/$f/build-info.json")" '. + {($f):$e}' <<<"$channels")
  built=$(jq -c --arg f "$f" --arg t "$now" '. + {($f):$t}' <<<"$built")
done
arches='{}'
for d in "$dist"/snapshots/*/*/; do
  [ -d "$d" ] || continue
  a=$(basename "$d"); f=$(basename "$(dirname "$d")")
  arches=$(jq -c --arg a "$a" --arg f "$f" --argjson e "$(entries "$d/build-info.json")" '.[$a] = ((.[$a] // {}) + {($f):$e})' <<<"$arches")
done
retained='[]'
if [ -f "$dist/.retained.json" ]; then
  retained=$(jq -c 'if type=="array" then . else [] end' "$dist/.retained.json")
  rm -f "$dist/.retained.json"
fi
jq -n --arg gen "$now" --arg feed "$feed" --argjson sdk "$sdk_json" --argjson built "$built" \
  --argjson ch "$channels" --argjson ar "$arches" --argjson ret "$retained" \
  '{generated:$gen, feed:$feed, sdk:$sdk, built:{snapshots:$built}, channels:{snapshots:$ch}, arches:$ar, retained:$ret}' \
  > "$dist/manifest.json"
