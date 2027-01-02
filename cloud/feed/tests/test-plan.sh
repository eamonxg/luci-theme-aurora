#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkrepo() { git init -q -b main "$1"; git -C "$1" -c user.email=t@t -c user.name=t commit -q --allow-empty -m init; }
mkrepo "$tmp/alpha"; mkrepo "$tmp/beta"; mkrepo "$tmp/luci"
git -C "$tmp/luci" switch -q -c dash; git -C "$tmp/luci" -c user.email=t@t -c user.name=t commit -q --allow-empty -m d
git -C "$tmp/luci" switch -q -c dash24 main; git -C "$tmp/luci" -c user.email=t@t -c user.name=t commit -q --allow-empty -m d24
a=$(git -C "$tmp/alpha" rev-parse main); b=$(git -C "$tmp/beta" rev-parse main); d=$(git -C "$tmp/luci" rev-parse dash); d24=$(git -C "$tmp/luci" rev-parse dash24)
cat > "$tmp/packages.json" <<EOS
{"feed":"eamonxg","sdk":{"apk":"25.12.5","opkg":"24.10.4"},"arches":null,
 "packages":[
  {"pkg":"alpha","repo":"file://$tmp/alpha","langs":["zh-cn"]},
  {"pkg":"beta","repo":"file://$tmp/beta"},
  {"pkg":"hello-arch","repo":"file://$tmp/beta","arch":"any"},
  {"pkg":"luci-mod-dashboard","repo":"file://$tmp/luci","ref":"dash","feed":"luci","formats":["apk"]},
  {"pkg":"luci-mod-dashboard","repo":"file://$tmp/luci","ref":"dash24","feed":"luci","formats":["opkg"]}]}
EOS
export PLAN_ARCHES="x86_64 aarch64_cortex-a53"

# Bootstrap plan to extract exact build_keys for initial live.json fixture:
p_boot=$(scripts/plan.sh "$tmp/packages.json")
bk_alpha_apk=$(jq -r '.cells[]|select(.id=="apk-noarch")|.build_keys["alpha"]' <<<"$p_boot")
bk_alpha_opkg=$(jq -r '.cells[]|select(.id=="opkg-noarch")|.build_keys["alpha"]' <<<"$p_boot")
bk_hello_a53=$(jq -r '.cells[]|select(.id=="apk-aarch64_cortex-a53")|.build_keys["hello-arch"]' <<<"$p_boot")

cat > "$tmp/live.json" <<EOS
{"sdk":{"apk":"25.12.5","opkg":"24.10.3"},
 "channels":{"snapshots":{
   "apk":[
     {"pkg":"alpha","source":"alpha","ref":"$a","build_key":"$bk_alpha_apk"},
     {"pkg":"luci-i18n-alpha-zh-cn","source":"alpha","ref":"$a","build_key":"$bk_alpha_apk"},
     {"pkg":"beta","source":"beta","ref":"old"}],
   "opkg":[
     {"pkg":"alpha","source":"alpha","ref":"$a","build_key":"$bk_alpha_opkg"},
     {"pkg":"luci-i18n-alpha-zh-cn","source":"alpha","ref":"$a","build_key":"$bk_alpha_opkg"}]}},
 "arches":{"aarch64_cortex-a53":{"apk":[{"pkg":"hello-arch","source":"hello-arch","ref":"$b","build_key":"$bk_hello_a53"}],"opkg":[]}}}
EOS
p=$(scripts/plan.sh "$tmp/packages.json" "$tmp/live.json")

[ "$(jq -r '.packages[]|select(.pkg=="alpha")|.ref' <<<"$p")" = "$a" ] || { echo "alpha ref"; exit 1; }
[ "$(jq -r '.packages[]|select(.pkg=="luci-mod-dashboard" and .formats==["apk"])|.ref' <<<"$p")" = "$d" ] || { echo "branch ref"; exit 1; }
[ "$(jq -r '.packages[]|select(.pkg=="luci-mod-dashboard" and .formats==["apk"])|.kind' <<<"$p")" = feed ] || { echo "feed kind"; exit 1; }
[ "$(jq -r '.packages[]|select(.pkg=="alpha")|.changed.apk' <<<"$p")" = false ] || { echo "alpha apk unchanged"; exit 1; }
[ "$(jq -r '.packages[]|select(.pkg=="alpha")|.changed.opkg' <<<"$p")" = true ]  || { echo "sdk bump must invalidate opkg"; exit 1; }
[ "$(jq -r '.packages[]|select(.pkg=="beta")|.changed.apk' <<<"$p")" = true ]   || { echo "beta changed"; exit 1; }
[ "$(jq -c '.arches' <<<"$p")" = '["aarch64_cortex-a53","x86_64"]' ] || { echo "arches: $(jq -c .arches <<<"$p")"; exit 1; }

apkn=$(jq -c '.cells[]|select(.id=="apk-noarch")' <<<"$p")
[ "$(jq -r '.dir' <<<"$apkn")" = "snapshots/apk" ] || { echo "noarch dir"; exit 1; }
[ "$(jq -r '.arch' <<<"$apkn")" = x86_64 ] || { echo "noarch builds on x86_64"; exit 1; }
[ "$(jq -c '[.build[].pkg]' <<<"$apkn")" = '["beta"]' ] || { echo "noarch build: $(jq -c '[.build[].pkg]' <<<"$apkn")"; exit 1; }
ov=$(jq -c '.cells[]|select(.id=="apk-noarch-luci")' <<<"$p")
[ -n "$ov" ] || { echo "override cell missing"; exit 1; }
[ "$(jq -r '.dir' <<<"$ov")" = "snapshots/apk" ] && [ "$(jq -r '.override' <<<"$ov")" = "luci@$d" ] || { echo "override cell shape"; exit 1; }
[ "$(jq -c '[.build[].pkg]' <<<"$ov")" = '["luci-mod-dashboard"]' ] || { echo "override build"; exit 1; }
ov24=$(jq -c '.cells[]|select(.id=="opkg-noarch-luci")' <<<"$p")
[ "$(jq -r '.override' <<<"$ov24")" = "luci@$d24" ] || { echo "opkg override must use its own entry: $ov24"; exit 1; }
[ "$(jq -c '[.build[]|{pkg,ref}]' <<<"$ov24")" = "[{\"pkg\":\"luci-mod-dashboard\",\"ref\":\"$d24\"}]" ] || { echo "opkg override build: $ov24"; exit 1; }
[ "$(jq -c '.reuse' <<<"$apkn")" = '["alpha"]' ] || { echo "noarch reuse"; exit 1; }
[ "$(jq -r '.build[0]|has("changed")' <<<"$apkn")" = false ] || { echo "build entries must be plain specs"; exit 1; }
[ "$(jq -r '.build[0]|has("kind") or has("url")' <<<"$apkn")" = false ] || { echo "build entries must be raw action specs"; exit 1; }
[ "$(jq -r '.build[]|select(.pkg=="luci-mod-dashboard")|.repo' <<<"$ov")" = "file://$tmp/luci" ] || { echo "repo must be the resolved url"; exit 1; }
[ "$(jq -r '.build[]|select(.pkg=="luci-mod-dashboard")|.feed' <<<"$ov")" = luci ] || { echo "feed kept"; exit 1; }
[ "$(jq -r '.build[]|select(.pkg=="luci-mod-dashboard")|.ref' <<<"$ov")" = "$d" ] || { echo "spec ref"; exit 1; }

apka=$(jq -c '.cells[]|select(.id=="apk-aarch64_cortex-a53")' <<<"$p")
[ "$(jq -r '.dir' <<<"$apka")" = "snapshots/apk/aarch64_cortex-a53" ] || { echo "arch dir"; exit 1; }
[ "$(jq -c '[.build[].pkg]' <<<"$apka")" = '[]' ] || { echo "hello-arch unchanged on a53"; exit 1; }
[ "$(jq -c '.reuse' <<<"$apka")" = '["hello-arch"]' ] || { echo "a53 reuse"; exit 1; }
apkx=$(jq -c '.cells[]|select(.id=="apk-x86_64")' <<<"$p")
[ "$(jq -c '[.build[].pkg]' <<<"$apkx")" = '["hello-arch"]' ] || { echo "hello-arch must build on x86_64"; exit 1; }
[ "$(jq -r '.any_changed' <<<"$p")" = true ] || { echo "any_changed"; exit 1; }
[ "$(jq -r '[.cells[]|.id]|length' <<<"$p")" = 8 ] || { echo "8 cells: $(jq -c '[.cells[].id]' <<<"$p")"; exit 1; }
cat > "$tmp/badfmt.json" <<EOS
{"feed":"eamonxg","sdk":{"apk":"25.12.5"},"packages":[{"pkg":"a","repo":"file://$tmp/alpha","formats":["opkg"]}]}
EOS
if scripts/plan.sh "$tmp/badfmt.json" >/dev/null 2>&1; then echo "formats outside sdk keys must fail"; exit 1; fi
cat > "$tmp/dupfmt.json" <<EOS
{"feed":"eamonxg","sdk":{"apk":"25.12.5","opkg":"24.10.4"},"packages":[
  {"pkg":"a","repo":"file://$tmp/alpha"},{"pkg":"a","repo":"file://$tmp/beta","formats":["opkg"]}]}
EOS
if scripts/plan.sh "$tmp/dupfmt.json" >/dev/null 2>&1; then echo "a package twice in one format must fail"; exit 1; fi

p2=$(scripts/plan.sh "$tmp/packages.json")
[ "$(jq -r '.packages[]|select(.pkg=="alpha")|.changed.apk' <<<"$p2")" = true ] || { echo "no live manifest → all changed"; exit 1; }

cat > "$tmp/bad.json" <<EOS
{"feed":"eamonxg","sdk":{"apk":"25.12.5"},"arches":["x86_64"],
 "packages":[{"pkg":"a","repo":"file://$tmp/alpha","arch":["mips_24kc"]}]}
EOS
if scripts/plan.sh "$tmp/bad.json" >/dev/null 2>&1; then echo "arch outside arches must fail"; exit 1; fi

# Monorepo subpath + filtered materialized source_tree + build_key reuse:
mkdir -p "$tmp/mono/themes/luci-theme-aurora/.dev" "$tmp/mono/applications/luci-app-aurora-config"
echo "v1" > "$tmp/mono/themes/luci-theme-aurora/Makefile"
echo "doc1" > "$tmp/mono/themes/luci-theme-aurora/README.md"
echo "dev1" > "$tmp/mono/themes/luci-theme-aurora/.dev/app.ts"
echo "v1" > "$tmp/mono/applications/luci-app-aurora-config/Makefile"
git init -q -b main "$tmp/mono"
git -C "$tmp/mono" -c user.email=t@t -c user.name=t add -A
git -C "$tmp/mono" -c user.email=t@t -c user.name=t commit -q -m "c1"
mc1=$(git -C "$tmp/mono" rev-parse HEAD)

mkdir -p "$tmp/recipe/scripts"
cp ../../.github/actions/build-luci-package/action.yml "$tmp/recipe/"
cp ../../.github/actions/build-luci-package/entrypoint.sh "$tmp/recipe/"
cp ../../.github/actions/build-luci-package/scripts/* "$tmp/recipe/scripts/"

cat > "$tmp/mono-pkgs.json" <<EOS
{"feed":"eamonxg","sdk":{"apk":"25.12.5"},"arches":null,
 "packages":[
  {"pkg":"luci-theme-aurora","repo":"file://$tmp/mono","subpath":"themes/luci-theme-aurora"},
  {"pkg":"luci-app-aurora-config","repo":"file://$tmp/mono","subpath":"applications/luci-app-aurora-config","langs":["zh-cn","de"]}]}
EOS
pm0=$(PLAN_RECIPE_DIR="$tmp/recipe" scripts/plan.sh "$tmp/mono-pkgs.json")
bk_au=$(jq -r '.cells[0].build_keys["luci-theme-aurora"]' <<<"$pm0")
bk_app=$(jq -r '.cells[0].build_keys["luci-app-aurora-config"]' <<<"$pm0")
st_au1=$(jq -r '.packages[]|select(.pkg=="luci-theme-aurora")|.source_tree' <<<"$pm0")

cat > "$tmp/mono-live.json" <<EOS
{"sdk":{"apk":"25.12.5"},
 "channels":{"snapshots":{"apk":[
   {"pkg":"luci-theme-aurora","source":"luci-theme-aurora","ref":"$mc1","subpath":"themes/luci-theme-aurora","source_tree":"$st_au1","build_key":"$bk_au"},
   {"pkg":"luci-app-aurora-config","source":"luci-app-aurora-config","ref":"$mc1","subpath":"applications/luci-app-aurora-config","build_key":"$bk_app"},
   {"pkg":"luci-i18n-aurora-config-de","source":"luci-app-aurora-config","ref":"$mc1","subpath":"applications/luci-app-aurora-config","build_key":"$bk_app"},
   {"pkg":"luci-i18n-aurora-config-zh-cn","source":"luci-app-aurora-config","ref":"$mc1","subpath":"applications/luci-app-aurora-config","build_key":"$bk_app"}]}}}
EOS

# Baseline: exact match on build_key and complete outputs reuses both packages:
pm_reuse=$(PLAN_RECIPE_DIR="$tmp/recipe" scripts/plan.sh "$tmp/mono-pkgs.json" "$tmp/mono-live.json")
[ "$(jq -c '.cells[0].build' <<<"$pm_reuse")" = '[]' ] || { echo "baseline reuse failed: $pm_reuse"; exit 1; }
[ "$(jq -c '.cells[0].reuse' <<<"$pm_reuse")" = '["luci-theme-aurora","luci-app-aurora-config"]' ] || { echo "baseline reuse list wrong"; exit 1; }

# Ref-only match without matching build_key MUST NOT reuse (no 'or ref:' shortcut):
cat > "$tmp/mono-live-refonly.json" <<EOS
{"sdk":{"apk":"25.12.5"},
 "channels":{"snapshots":{"apk":[
   {"pkg":"luci-theme-aurora","source":"luci-theme-aurora","ref":"$mc1","subpath":"themes/luci-theme-aurora","source_tree":"$st_au1"}]}}}
EOS
pm_refonly=$(PLAN_RECIPE_DIR="$tmp/recipe" scripts/plan.sh "$tmp/mono-pkgs.json" "$tmp/mono-live-refonly.json")
[ "$(jq -c '.cells[0].reuse' <<<"$pm_refonly")" = '[]' ] || { echo "ref-only entry without build_key must not reuse"; exit 1; }

# Case (c): Editing README.md, README_zh.md, CLAUDE.md, AGENTS.md, or .dev/* inside
# package subpath MUST NOT alter source_tree or trigger a rebuild:
echo "doc2" > "$tmp/mono/themes/luci-theme-aurora/README.md"
echo "zh" > "$tmp/mono/themes/luci-theme-aurora/README_zh-CN.md"
echo "claude" > "$tmp/mono/themes/luci-theme-aurora/CLAUDE.md"
echo "agents" > "$tmp/mono/themes/luci-theme-aurora/AGENTS.md"
echo "dev2" > "$tmp/mono/themes/luci-theme-aurora/.dev/app.ts"
git -C "$tmp/mono" -c user.email=t@t -c user.name=t add -A
git -C "$tmp/mono" -c user.email=t@t -c user.name=t commit -q -m "c2-docs-and-dev-only"
mc2=$(git -C "$tmp/mono" rev-parse HEAD)

pm_docs=$(PLAN_RECIPE_DIR="$tmp/recipe" scripts/plan.sh "$tmp/mono-pkgs.json" "$tmp/mono-live.json")
st_au2=$(jq -r '.packages[]|select(.pkg=="luci-theme-aurora")|.source_tree' <<<"$pm_docs")
[ "$st_au1" = "$st_au2" ] || { echo "doc/.dev edit must not alter source_tree ($st_au1 != $st_au2)"; exit 1; }
[ "$(jq -c '.cells[0].build' <<<"$pm_docs")" = '[]' ] || { echo "doc/.dev edit must not trigger rebuild: $pm_docs"; exit 1; }

# Case (a): Changing langs alone MUST trigger rebuild of that package only:
jq '.packages[1].langs = ["zh-cn","de","ja"]' "$tmp/mono-pkgs.json" > "$tmp/mono-pkgs-langs.json"
pm_langs=$(PLAN_RECIPE_DIR="$tmp/recipe" scripts/plan.sh "$tmp/mono-pkgs-langs.json" "$tmp/mono-live.json")
[ "$(jq -c '[.cells[0].build[].pkg]' <<<"$pm_langs")" = '["luci-app-aurora-config"]' ] || { echo "changing langs must rebuild luci-app-aurora-config: $pm_langs"; exit 1; }
[ "$(jq -c '.cells[0].reuse' <<<"$pm_langs")" = '["luci-theme-aurora"]' ] || { echo "untouched package must stay reused when sibling langs change"; exit 1; }

# Case (d): live.json missing a requested language pack OR missing main package MUST trigger rebuild:
jq 'del(.channels.snapshots.apk[] | select(.pkg=="luci-i18n-aurora-config-de"))' "$tmp/mono-live.json" > "$tmp/mono-live-missing-lang.json"
pm_mlang=$(PLAN_RECIPE_DIR="$tmp/recipe" scripts/plan.sh "$tmp/mono-pkgs.json" "$tmp/mono-live-missing-lang.json")
[ "$(jq -c '[.cells[0].build[].pkg]' <<<"$pm_mlang")" = '["luci-app-aurora-config"]' ] || { echo "missing i18n pack in live.json must trigger rebuild: $pm_mlang"; exit 1; }

jq 'del(.channels.snapshots.apk[] | select(.pkg=="luci-app-aurora-config"))' "$tmp/mono-live.json" > "$tmp/mono-live-missing-main.json"
pm_mmain=$(PLAN_RECIPE_DIR="$tmp/recipe" scripts/plan.sh "$tmp/mono-pkgs.json" "$tmp/mono-live-missing-main.json")
[ "$(jq -c '[.cells[0].build[].pkg]' <<<"$pm_mmain")" = '["luci-app-aurora-config"]' ] || { echo "missing main package in live.json must trigger rebuild: $pm_mmain"; exit 1; }

# Case (b): Changing build-luci-package recipe MUST trigger rebuild:
echo "# recipe tweak" >> "$tmp/recipe/entrypoint.sh"
pm_recipe=$(PLAN_RECIPE_DIR="$tmp/recipe" scripts/plan.sh "$tmp/mono-pkgs.json" "$tmp/mono-live.json")
[ "$(jq -c '[.cells[0].build[].pkg]' <<<"$pm_recipe")" = '["luci-theme-aurora","luci-app-aurora-config"]' ] || { echo "recipe change must rebuild packages: $pm_recipe"; exit 1; }

# Touching shipped Makefile inside themes/luci-theme-aurora rebuilds aurora while reusing aurora-config:
cp ../../.github/actions/build-luci-package/entrypoint.sh "$tmp/recipe/"
echo "v2" > "$tmp/mono/themes/luci-theme-aurora/Makefile"
git -C "$tmp/mono" -c user.email=t@t -c user.name=t add -A
git -C "$tmp/mono" -c user.email=t@t -c user.name=t commit -q -m "c3-shipped-aurora-change"
pm_shipped=$(PLAN_RECIPE_DIR="$tmp/recipe" scripts/plan.sh "$tmp/mono-pkgs.json" "$tmp/mono-live.json")
[ "$(jq -c '[.cells[0].build[].pkg]' <<<"$pm_shipped")" = '["luci-theme-aurora"]' ] || { echo "shipped Makefile change must rebuild aurora"; exit 1; }
[ "$(jq -c '.cells[0].reuse' <<<"$pm_shipped")" = '["luci-app-aurora-config"]' ] || { echo "sibling aurora-config must be reused"; exit 1; }

# Pin self-repository commits via GITHUB_SHA in CI instead of racing remote HEAD:
cat > "$tmp/self-pkgs.json" <<EOS
{"feed":"eamonxg","sdk":{"apk":"25.12.5"},"arches":null,
 "packages":[{"pkg":"luci-theme-aurora","repo":"file://$tmp/mono"}]}
EOS
pself=$(GITHUB_REPOSITORY="file://$tmp/mono" GITHUB_SHA="$mc1" scripts/plan.sh "$tmp/self-pkgs.json")
[ "$(jq -r '.packages[0].ref' <<<"$pself")" = "$mc1" ] || { echo "GITHUB_SHA must pin self-repo commit instead of remote HEAD ($mc2)"; exit 1; }
