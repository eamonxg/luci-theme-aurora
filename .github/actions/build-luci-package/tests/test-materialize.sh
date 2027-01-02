#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkgit() { git -C "$1" -c user.email=t@t -c user.name=t "${@:2}"; }

mkdir -p "$tmp/local"; printf 'include $(TOPDIR)/rules.mk\ninclude ../../luci.mk\n' > "$tmp/local/Makefile"
git init -q "$tmp/local"; mkgit "$tmp/local" add -A; mkgit "$tmp/local" commit -q -m init
mkdir -p "$tmp/local/.github"; echo x > "$tmp/local/.github/ci.yml"

mkdir -p "$tmp/remote"; printf 'include $(TOPDIR)/feeds/luci/luci.mk\n' > "$tmp/remote/Makefile"
git init -q -b main "$tmp/remote"; mkgit "$tmp/remote" add -A; mkgit "$tmp/remote" commit -q -m one
echo 2 > "$tmp/remote/v"; mkgit "$tmp/remote" add -A; mkgit "$tmp/remote" commit -q -m two
old=$(git -C "$tmp/remote" rev-parse HEAD~1)
sha=0123456789abcdef0123456789abcdef01234567

cat > "$tmp/spec.json" <<EOS
[
 {"pkg":"luci-theme-a","kind":"local","path":"$tmp/local","arch":"all","langs":[]},
 {"pkg":"luci-theme-b","kind":"repo","url":"file://$tmp/remote","ref":"$old","arch":"all","langs":[]},
 {"pkg":"luci-mod-x","kind":"feed","url":"https://example.com/luci.git","ref":"$sha","feed":"luci","arch":"all","langs":[]},
 {"pkg":"luci-mod-y","kind":"feed","url":"https://example.com/luci.git","ref":"$sha","feed":"luci","arch":"all","langs":[]}
]
EOS
bash scripts/materialize.sh "$tmp/spec.json" "$tmp/work"

grep -q 'include $(TOPDIR)/feeds/luci/luci.mk' "$tmp/work/feed/luci-theme-a/Makefile" || { echo "include not rewritten"; exit 1; }
[ -d "$tmp/work/feed/luci-theme-a/.git" ] || { echo ".git dropped"; exit 1; }
[ ! -e "$tmp/work/feed/luci-theme-a/.github" ] || { echo ".github should be excluded"; exit 1; }
[ "$(git -C "$tmp/work/feed/luci-theme-b" rev-parse HEAD)" = "$old" ] || { echo "repo not at ref"; exit 1; }
[ ! -e "$tmp/work/feed/luci-theme-b/v" ] || { echo "wrong tree"; exit 1; }
[ "$(cat "$tmp/work/feed-overrides.txt")" = "luci https://example.com/luci.git $sha" ] || { echo "overrides: $(cat "$tmp/work/feed-overrides.txt")"; exit 1; }
[ ! -e "$tmp/work/feed/luci-mod-x" ] || { echo "feed kind must not materialize"; exit 1; }
cmp -s "$tmp/spec.json" "$tmp/work/spec.json" || { echo "spec not copied"; exit 1; }
[ "$(cat "$tmp/work/pkgs.tsv")" = "$(printf 'luci-theme-a\tlocal\t-\nluci-theme-b\trepo\t-\nluci-mod-x\tfeed\tluci\nluci-mod-y\tfeed\tluci')" ] || { echo "pkgs.tsv: $(cat "$tmp/work/pkgs.tsv")"; exit 1; }
[ -f "$tmp/work/langs.txt" ] && [ ! -s "$tmp/work/langs.txt" ] || { echo "langs.txt should be empty"; exit 1; }

# Monorepo subpath materialization + source_tree recording
mkdir -p "$tmp/mono/themes/luci-theme-m1" "$tmp/mono/applications/luci-app-m2"
printf 'include $(TOPDIR)/feeds/luci/luci.mk\nPKG_VERSION:=2.0.0\n' > "$tmp/mono/themes/luci-theme-m1/Makefile"
printf 'include $(TOPDIR)/feeds/luci/luci.mk\nPKG_VERSION:=2.0.0\n' > "$tmp/mono/applications/luci-app-m2/Makefile"
git init -q -b main "$tmp/mono"; mkgit "$tmp/mono" add -A; mkgit "$tmp/mono" commit -q -m mono
mref=$(git -C "$tmp/mono" rev-parse HEAD)
mtree1=$(git -C "$tmp/mono" rev-parse "${mref}:themes/luci-theme-m1")
mtree2=$(git -C "$tmp/mono" rev-parse "${mref}:applications/luci-app-m2")

cat > "$tmp/spec-mono.json" <<EOS
[
 {"pkg":"luci-theme-m1","kind":"repo","url":"file://$tmp/mono","subpath":"themes/luci-theme-m1","ref":"$mref","arch":"all","langs":[]},
 {"pkg":"luci-app-m2","kind":"repo","url":"file://$tmp/mono","subpath":"applications/luci-app-m2","ref":"$mref","arch":"all","langs":["zh-cn"]}
]
EOS
bash scripts/materialize.sh "$tmp/spec-mono.json" "$tmp/work-mono"
[ -f "$tmp/work-mono/feed/luci-theme-m1/Makefile" ] || { echo "mono m1 missing"; exit 1; }
[ -f "$tmp/work-mono/feed/luci-app-m2/Makefile" ] || { echo "mono m2 missing"; exit 1; }
[ "$(jq -r '.[0].source_tree' "$tmp/work-mono/spec.json")" = "$mtree1" ] || { echo "m1 source_tree mismatch"; exit 1; }
[ "$(jq -r '.[1].source_tree' "$tmp/work-mono/spec.json")" = "$mtree2" ] || { echo "m2 source_tree mismatch"; exit 1; }
! grep -q '^PKG_SRC_VERSION:=' "$tmp/work-mono/feed/luci-theme-m1/Makefile" || { echo "pinned PKG_VERSION must not get PKG_SRC_VERSION"; exit 1; }
# Pinned PKG_VERSION packages without po/ must stay shallow (--depth=1):
[ -f "$tmp/work-mono/repos/"*"/.git/shallow" ] || { echo "pinned repo clone should stay shallow"; exit 1; }

# Upstream LuCI subpath package (no PKG_VERSION, relative ../../luci.mk, separate po commit):
# Must rewrite luci.mk include, sparse-checkout only the subpath, and inject luci.mk-compatible
# PKG_SRC_VERSION (excluding po/) and PKG_PO_VERSION (po/ only) from git history.
mkdir -p "$tmp/luci/modules/luci-mod-dash/po/zh_Hans" "$tmp/luci/applications/luci-app-other"
printf 'include $(TOPDIR)/rules.mk\nLUCI_TITLE:=Dash\ninclude ../../luci.mk\n' > "$tmp/luci/modules/luci-mod-dash/Makefile"
echo 'msgid "Hi"' > "$tmp/luci/modules/luci-mod-dash/po/zh_Hans/dash.po"
echo 'unrelated' > "$tmp/luci/applications/luci-app-other/Makefile"
git init -q -b main "$tmp/luci"
mkgit "$tmp/luci" add -A
GIT_AUTHOR_DATE="2026-11-30T00:08:25+08:00" GIT_COMMITTER_DATE="2026-11-30T00:08:25+08:00" \
  mkgit "$tmp/luci" commit -q -m "dash src"
src_short=$(git -C "$tmp/luci" rev-parse --short=7 HEAD)

echo 'msgstr "你好"' >> "$tmp/luci/modules/luci-mod-dash/po/zh_Hans/dash.po"
mkgit "$tmp/luci" add -A
GIT_AUTHOR_DATE="2026-12-01T12:00:00Z" GIT_COMMITTER_DATE="2026-12-01T12:00:00Z" \
  mkgit "$tmp/luci" commit -q -m "dash po"
po_short=$(git -C "$tmp/luci" rev-parse --short=7 HEAD)

echo 'noise' >> "$tmp/luci/applications/luci-app-other/Makefile"
mkgit "$tmp/luci" add -A
GIT_AUTHOR_DATE="2026-12-15T00:00:00Z" GIT_COMMITTER_DATE="2026-12-15T00:00:00Z" \
  mkgit "$tmp/luci" commit -q -m "unrelated app"
lref=$(git -C "$tmp/luci" rev-parse HEAD)

cat > "$tmp/spec-luci.json" <<EOS
[
 {"pkg":"luci-mod-dash","kind":"repo","url":"file://$tmp/luci","subpath":"modules/luci-mod-dash","ref":"$lref","arch":"all","langs":["zh-cn"]}
]
EOS
bash scripts/materialize.sh "$tmp/spec-luci.json" "$tmp/work-luci"
dmk="$tmp/work-luci/feed/luci-mod-dash/Makefile"
grep -q '^include \$(TOPDIR)/feeds/luci/luci\.mk$' "$dmk" || { echo "dash luci.mk not rewritten"; exit 1; }
grep -q "^PKG_SRC_VERSION:=26\.333\.58105~${src_short}$" "$dmk" || { echo "unexpected PKG_SRC_VERSION: $(cat "$dmk")"; exit 1; }
grep -q "^PKG_PO_VERSION:=26\.335\.43200~${po_short}$" "$dmk" || { echo "unexpected PKG_PO_VERSION: $(cat "$dmk")"; exit 1; }
# Sparse checkout must not materialize unrelated packages in the cached repo clone
[ ! -d "$tmp/work-luci/repos/"*"/applications/luci-app-other" ] || { echo "sparse checkout leaked unrelated directory"; exit 1; }
