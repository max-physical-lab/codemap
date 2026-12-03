#!/bin/sh
# The code maps on felix, for the tailnet (http://100.118.39.104:8740/<repo>/): GitHub Pages and Actions stopped when GitHub flagged the
# org (2026-12-03), so felix builds the same pages itself. Run by launchd (com.codemap.build) every 10 min: for each repo in ./sites,
# its own clone under $CODEMAP_HOME/repos is moved to origin's default branch, its issues (open and closed) are read with gh, and the page
# is rendered again only when the commit, the issues, the test reports or this codemap checkout changed. The new site replaces the old in
# one rename. Test reports: any JUnit XML dropped in $CODEMAP_HOME/state/<repo>.junit/ (Actions cannot upload them while the org is
# flagged); each test file shows the newest report that ran it.
set -eu
. "$HOME/.secrets/gh-token.env"  # GH_TOKEN (launchd does not read ~/.zshenv)
export GH_TOKEN GIT_LFS_SKIP_SMUDGE=1 GIT_TERMINAL_PROMPT=0
here=$(cd "$(dirname "$0")" && pwd)
cm=$(cd "$here/../.." && pwd)  # this codemap checkout
root=${CODEMAP_HOME:-$HOME/codemap-sites}
mkdir -p "$root/repos" "$root/www" "$root/state"
git_() { git -c credential.helper= -c 'credential.helper=!gh auth git-credential' "$@"; }
# issues <owner/repo> <cache dir>: every issue (open and closed) as one JSON list. While GitHub flags the org its list endpoints (REST and
# GraphQL) return none, but each issue still reads by number: so each is cached in its own file. The first run reads 1, 2, … until 5 numbers
# in a row are missing (a deleted or transferred one is a gap, not the end); later runs re-read the open ones and probe past the highest.
# Paced at one call a second: a burst of API calls is what flagged the org. A closed issue that is reopened shows when its number is read again.
issues() {
  mkdir -p "$2"
  for f in "$2"/*.json; do [ -e "$f" ] || continue; [ "$(jq -r .state "$f")" = open ] || continue
    gh api "repos/$1/issues/${f##*/}" >"$f.new" 2>/dev/null && mv "$f.new" "$f" || rm -f "$f.new"; sleep 1
  done
  n=$(ls "$2" | sed 's/\.json$//' | sort -n | tail -n 1); n=${n:-0} miss=0
  while [ $miss -lt 5 ]; do n=$((n + 1))
    if gh api "repos/$1/issues/$n" >"$2/$n.json.new" 2>/dev/null; then mv "$2/$n.json.new" "$2/$n.json"; miss=0; else rm -f "$2/$n.json.new"; miss=$((miss + 1)); fi
    sleep 1
  done
  cat "$2"/*.json 2>/dev/null | jq -s 'sort_by(.number)'
}
names=$(grep -v '^#' "$here/sites" | sed '/^$/d;s|.*/||' | paste -sd, -)
rc=0
for full in $(grep -v '^#' "$here/sites"); do
  name=${full#*/} repo=$root/repos/${full#*/}
  if ! {
    [ -d "$repo/.git" ] || git_ clone -q "https://github.com/$full.git" "$repo"
    git_ -C "$repo" fetch -q --prune origin
    git -C "$repo" remote set-head origin --auto >/dev/null
    git -C "$repo" reset -q --hard refs/remotes/origin/HEAD
    git -C "$repo" clean -qfdx
    issues "$full" "$root/state/$name.d" >"$root/state/$name.issues.json"
  }; then echo "codemap: $full: fetch failed" >&2; rc=1; continue; fi
  junit=$root/state/$name.junit
  set -- ; for x in "$junit"/*.xml; do [ -e "$x" ] && set -- "$@" "$x"; done
  key=$( { git -C "$repo" rev-parse HEAD; git -C "$cm" rev-parse HEAD; echo "$names"; cat "$root/state/$name.issues.json"; [ $# -eq 0 ] || cat "$@"; } |
    shasum -a 256 | cut -c1-16)
  [ "$(cat "$root/state/$name.key" 2>/dev/null)" != "$key" ] || continue  # nothing changed since the last page
  tmp=$root/www/.$name.new
  rm -rf "$tmp"
  if GITHUB_REPOSITORY=$full uv run --locked --project "$cm" codemap --repo "$repo" --config "$repo/.github/codemap.toml" \
      --issues "$root/state/$name.issues.json" --sites "$names" --site-base ../ ${1+--junit "$@"} --out "$tmp"; then
    rm -rf "$root/www/.$name.old"
    [ ! -d "$root/www/$name" ] || mv "$root/www/$name" "$root/www/.$name.old"
    mv "$tmp" "$root/www/$name" && rm -rf "$root/www/.$name.old"
    echo "$key" >"$root/state/$name.key"
    echo "codemap: $full: $(git -C "$repo" rev-parse --short HEAD) built $(date -u +%FT%TZ)"
  else echo "codemap: $full: render failed (the last page stays)" >&2; rc=1; fi
done
first=$(grep -v '^#' "$here/sites" | sed '/^$/d' | head -n 1)
printf '<!doctype html><meta http-equiv="refresh" content="0; url=%s/"><title>Codemap</title>\n' "${first#*/}" >"$root/www/index.html"
exit $rc
