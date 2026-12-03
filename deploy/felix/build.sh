#!/bin/sh
# The code maps on felix, for the tailnet (http://100.118.39.104:8740/<repo>/): GitHub Pages and Actions stopped when GitHub flagged the
# org (2026-12-03), so felix builds the same pages itself. Run by launchd (com.codemap.build) every 10 min: for each repo in ./sites,
# its own clone under $CODEMAP_HOME/repos is moved to origin's default branch, its issues (open and closed) are read with gh, and the page
# is rendered again only when the commit, the issues or this codemap checkout changed. The new site replaces the old in one rename.
set -eu
. "$HOME/.secrets/gh-token.env"  # GH_TOKEN (launchd does not read ~/.zshenv)
export GH_TOKEN GIT_LFS_SKIP_SMUDGE=1 GIT_TERMINAL_PROMPT=0
here=$(cd "$(dirname "$0")" && pwd)
cm=$(cd "$here/../.." && pwd)  # this codemap checkout
root=${CODEMAP_HOME:-$HOME/codemap-sites}
mkdir -p "$root/repos" "$root/www" "$root/state"
git_() { git -c credential.helper= -c 'credential.helper=!gh auth git-credential' "$@"; }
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
    gh api --paginate "repos/$full/issues?state=all&per_page=100" --jq '.[]' | jq -s . >"$root/state/$name.issues.json"
  }; then echo "codemap: $full: fetch failed" >&2; rc=1; continue; fi
  key=$( { git -C "$repo" rev-parse HEAD; git -C "$cm" rev-parse HEAD; echo "$names"; cat "$root/state/$name.issues.json"; } | shasum -a 256 | cut -c1-16)
  [ "$(cat "$root/state/$name.key" 2>/dev/null)" != "$key" ] || continue  # nothing changed since the last page
  tmp=$root/www/.$name.new
  rm -rf "$tmp"
  if GITHUB_REPOSITORY=$full uv run --locked --project "$cm" codemap --repo "$repo" --config "$repo/.github/codemap.toml" \
      --issues "$root/state/$name.issues.json" --sites "$names" --site-base ../ --out "$tmp"; then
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
