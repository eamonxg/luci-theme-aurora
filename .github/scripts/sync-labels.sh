#!/usr/bin/env bash
# Synchronize declarative repository labels from .github/labels.json to any
# GitHub repository via `gh` CLI. Designed for one-command label bootstrapping
# when migrating this monorepo to a new GitHub repository.
#
# Usage:
#   bash .github/scripts/sync-labels.sh [OWNER/REPO] [--prune-obsolete | --prune-all] [--dry-run]

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
MANIFEST="${LABELS_MANIFEST:-$HERE/../labels.json}"

REPO=""
PRUNE_MODE="none"
DRY_RUN=false

usage() {
  cat <<'EOF'
Usage: bash .github/scripts/sync-labels.sh [OWNER/REPO] [options]

Options:
  --repo OWNER/REPO   Target GitHub repository (defaults to positional OWNER/REPO,
                      $GITHUB_REPOSITORY, or current `gh repo view` remote)
  --prune-obsolete    Delete unused default GitHub labels listed in "obsolete"
  --prune-all         Delete every remote label not declared in .github/labels.json
  --dry-run           Print planned create/update/delete operations without mutating
  -h, --help          Show this help text
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --repo|-R)
      [ $# -ge 2 ] || { echo "error: $1 requires OWNER/REPO" >&2; exit 1; }
      REPO="$2"
      shift 2
      ;;
    --prune-obsolete)
      PRUNE_MODE="obsolete"
      shift
      ;;
    --prune-all)
      PRUNE_MODE="all"
      shift
      ;;
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      echo "error: unknown flag '$1'" >&2
      usage >&2
      exit 1
      ;;
    *)
      if [ -z "$REPO" ]; then
        REPO="$1"
        shift
      else
        echo "error: unexpected positional argument '$1'" >&2
        usage >&2
        exit 1
      fi
      ;;
  esac
done

command -v jq >/dev/null 2>&1 || { echo "error: jq is required" >&2; exit 1; }
command -v gh >/dev/null 2>&1 || { echo "error: GitHub CLI (gh) is required" >&2; exit 1; }
[ -f "$MANIFEST" ] || { echo "error: manifest not found at $MANIFEST" >&2; exit 1; }

if [ -z "$REPO" ]; then
  REPO="${GITHUB_REPOSITORY:-}"
fi
if [ -z "$REPO" ]; then
  REPO="$(gh repo view --json nameWithOwner --jq .nameWithOwner 2>/dev/null || true)"
fi
[ -n "$REPO" ] || { echo "error: unable to detect repository; pass OWNER/REPO explicitly" >&2; exit 1; }

# Validate manifest schema and GitHub limits (name <= 50 chars, description <= 100 chars, 6-hex color).
jq -e '
  (.labels | type == "array" and length > 0) and
  (.labels | all(.[];
    (.name | type == "string" and length > 0 and length <= 50) and
    (.color | type == "string" and test("^#?[0-9A-Fa-f]{6}$")) and
    (.description | type == "string" and length <= 100)
  )) and
  ([.labels[].name | ascii_downcase] | length == (unique | length))
' "$MANIFEST" >/dev/null || {
  echo "error: invalid label schema or duplicate names in $MANIFEST" >&2
  exit 1
}

echo "Target repository : $REPO"
echo "Manifest          : $MANIFEST"
echo "Prune mode        : $PRUNE_MODE"
echo "Dry run           : $DRY_RUN"
echo ""

existing_json="$(gh label list -R "$REPO" --limit 200 --json name,color,description)"

while IFS= read -r item; do
  name="$(jq -r '.name' <<<"$item")"
  color="$(jq -r '.color | ltrimstr("#") | ascii_downcase' <<<"$item")"
  desc="$(jq -r '.description' <<<"$item")"

  match="$(jq -c --arg n "$name" 'map(select((.name | ascii_downcase) == ($n | ascii_downcase))) | .[0] // empty' <<<"$existing_json")"
  if [ -n "$match" ]; then
    cur_name="$(jq -r '.name' <<<"$match")"
    cur_color="$(jq -r '.color | ascii_downcase' <<<"$match")"
    cur_desc="$(jq -r '.description // ""' <<<"$match")"
    if [ "$cur_name" = "$name" ] && [ "$cur_color" = "$color" ] && [ "$cur_desc" = "$desc" ]; then
      printf '  [ok]     %-22s (#%s)\n' "$name" "$color"
      continue
    fi
    action="update"
  else
    action="create"
  fi

  printf '  [%-6s] %-22s (#%s) — %s\n' "$action" "$name" "$color" "$desc"
  if [ "$DRY_RUN" = false ]; then
    gh label create "$name" --color "$color" --description "$desc" --force -R "$REPO" >/dev/null
  fi
done < <(jq -c '.labels[]' "$MANIFEST")

if [ "$PRUNE_MODE" = "obsolete" ]; then
  while IFS= read -r obs; do
    [ -n "$obs" ] || continue
    if jq -e --arg n "$obs" 'any(.[]; (.name | ascii_downcase) == ($n | ascii_downcase))' <<<"$existing_json" >/dev/null; then
      printf '  [delete] %-22s (obsolete default label)\n' "$obs"
      if [ "$DRY_RUN" = false ]; then
        gh label delete "$obs" --yes -R "$REPO" >/dev/null
      fi
    fi
  done < <(jq -r '.obsolete[]? // empty' "$MANIFEST")
elif [ "$PRUNE_MODE" = "all" ]; then
  wanted_lower="$(jq -c '[.labels[].name | ascii_downcase]' "$MANIFEST")"
  while IFS= read -r rem; do
    [ -n "$rem" ] || continue
    if ! jq -e --arg n "$rem" 'index($n | ascii_downcase) != null' <<<"$wanted_lower" >/dev/null; then
      printf '  [delete] %-22s (not in manifest)\n' "$rem"
      if [ "$DRY_RUN" = false ]; then
        gh label delete "$rem" --yes -R "$REPO" >/dev/null
      fi
    fi
  done < <(jq -r '.[].name' <<<"$existing_json")
fi

echo ""
echo "Done."
