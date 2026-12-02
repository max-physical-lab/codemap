# codemap

A live, self-contained code map of a repo: directories and files as nested tiles (area = lines of code) grouped into the repo's zones, with each open GitHub issue as a numbered dot on the smallest tile holding every path its text mentions.

**Adopt:** add `.github/codemap.toml` (zones in flow order, each with `paths` and optional `exclude`; `extensions` optional), then add a workflow that runs `max-physical-lab/codemap@<sha>` (inputs `config`, `output`) and deploys `output` to GitHub Pages. Without zones you get a plain directory treemap.

**Placement:** paths in the issue title/body resolve exactly or by suffix (URLs too). One tile holding all of them, the zone when they span one zone's tiles, the top band (`root`) when they span zones, and the top band when no path matches. Code paths beat `tests/`, which beat `docs/`.

Run locally: `uv run codemap --repo <checkout> --issues <issues.json> --config <toml> --out <dir>`. Tests: `uv run pytest -q`.

Every top-level folder with code must belong to a zone: an unlisted one fails the run (so nothing drops off the map silently).
