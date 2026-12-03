# codemap

A live map of a repo, replayable through its history: zones in flow order, folders and code files as tiles sized by lines, every GitHub issue as a numbered dot on the code it names; beside it an issue timeline and a map of the test files with their latest verdicts. Self-contained HTML pages on GitHub Pages; no server, no external requests.

## What the page shows

- **Map** of the newest commit; in **History** mode (the History button), of the playhead commit. Tiles keep their order through a replay (siblings are ranked by size at the end of the chosen range), so the eye can follow them.
- **Activity layer** (default): files touched recently glow and fade over the following commits (time constant: 1/25 of the range, 6–120 commits).
- **Repo layer**: every tracked file at the newest commit, coloured by kind (code, test, data, docs, media; `kinds.py`; fixtures under `tests/` count as data). Each kind has a cap, in lines for text people edit and in size for the rest (`[caps]` in the config, by kind or extension, `caps.py`); area is size over cap, so assets no longer bury code, and a file over its cap is outlined red. Folders matching `units` in the config (e.g. `bench/results/*`) are one tile each that opens the folder on GitHub (its README and plots). Files outside every zone get their own band.
- Repo is a snapshot of the newest commit. **History** is a mode: it opens the dock and shows Activity through time; *Back to now* (or Esc) closes it.
- **Issues**: a dot appears when an issue is opened, on the innermost tile holding every path its title/body names (code beats `tests/`, which beats `docs/`; paths that existed once still count). Paths in two zones put it on the "across zones" row. With **Completed issues** on, an issue closed as completed inside the range stays as a ring; closed as not planned, it leaves.
- **Scale** (History dock): commits ago on a log axis, now at the right edge and the first commit at the left, so each decade (the last 10, 100, 1,000 commits) gets the same width; code size as the backdrop, issue openings (dots) and completions (rings) above. The replay always ends now: drag on the scale to set how far back it starts (remembered per viewer), drag the blue knob to scrub. Space plays, ← → step (Shift: 10).
- **Repo menu**: the owner's public repos that have `.github/codemap.toml`, found at build time.
- **Issues page** (`issues.html`, the *Map / Issues / Tests* switch): every issue's life on one time axis, a bar from opened to closed (solid: closed as completed; dashed: closed as not planned; faint: still open, running to the build time), coloured by severity, above the open count over time stacked by severity. Figures: open now, the last 7 days' openings and closings, the median time to resolve over 30 days. Filters: status, severity, range (24 h, 7 days, or All, which fits the axis to the first issue), sort (opened, time open, number). Hover a row for its dates; click it to open the issue.
- **Tests page** (`tests.html`): only the test files (by name, `kinds.is_test_file`, or because a report ran them), each a tile inside the code folder it exercises (the folder holding most of the distinct repo files it imports at module level, `targets.py`), folders inside their zone in flow order, so the tests of one part of the code sit together; files that import no repo code, or code outside every zone, get their own bands. Area: lines, cases or run time (the last two from the newest report). Colour: the newest JUnit verdict (pass, fail, skipped only, no report); a folder holding a failure gets a red outline. *Failing* shows only the failing files. Figures: test files by verdict, failing cases, summed run time, the newest report. Click a file to open it.

So an issue only lands on the map if its text names a path. **When you file an issue, write the repo path(s) of the code at fault, production file first** (e.g. `host/safety/powerview.py`), and a `severity:high|mid|low` label.

## Adopt

1. `.github/codemap.toml`: `extensions` (code files counted), optional `units` (folder globs drawn as one tile in the repo layer), optional `ignore` (paths left off the map entirely, e.g. generated type stubs; they also skip the zone guard), optional `[caps]` (e.g. `code = "500 lines"`, `media = "2 MB"`, `".step" = "10 MB"`), and `[[zone]]` entries in flow order, each with `id`, `caption`, `paths`, optional `exclude`. Every top-level entry holding source code (any common language) must belong to a zone, or the build fails: nothing drops off the map unseen.
2. A workflow that checks out with `fetch-depth: 0`, runs `max-physical-lab/codemap@<sha>` and deploys `_site` to Pages. Permissions: `contents: read`, `issues: read`, `actions: read` (test reports), `pages: write`, `id-token: write`. Triggers: `push` to the default branch, `issues`, `workflow_run` of the test workflow, `workflow_dispatch`. Use one concurrency group with `cancel-in-progress: false` (a deploy is never cut off; the newest pending run builds the newest state).
3. Tests page: the test workflow uploads its JUnit XML as an artifact (default name `junit`); pass `test-workflow: <file>.yml`. Reports of the last `test-days` (default 7) merge per test file, newest first, so a push run that tests a selection and a nightly full run combine.

Inputs: `config`, `output`, `test-workflow`, `test-artifact`, `test-days`. See `action.yml`.

## On felix (tailnet only)

GitHub Pages and Actions stopped when GitHub flagged the org (2026-12-03), so felix builds and serves the same pages: **http://100.118.39.104:8740/** (Tailscale only). `deploy/felix/build.sh` runs every 10 min (launchd `com.codemap.build`): for each repo in `deploy/felix/sites` it moves its own clone (`~/codemap-sites/repos`) to origin's default branch, reads the issues with `gh` (one by one, cached in `~/codemap-sites/state/<repo>.d`: while the org is flagged GitHub's issue lists come back empty, but each issue still reads by number), and renders again only when the commit, the issues or this checkout changed; `com.codemap.serve` serves `~/codemap-sites/www`. Install or reinstall on felix: `sh deploy/felix/install.sh` (`uninstall` removes both jobs). Test verdicts there: drop JUnit XML in `~/codemap-sites/state/<repo>.junit/` (part of the rebuild key). Logs: `~/Library/Logs/codemap-{build,serve}.log`.

## How it works

- `history.py`: one `git log --first-parent --numstat` pass gives every commit's added/deleted lines per code file; summing from the root reproduces each file's line count at every commit (checked equal to the working tree). Merges count as their first-parent diff.
- `place.py`: issue text → the repo paths it names (exact, suffix, URL, `dir/`).
- `results.py`: JUnit XML → each test file's newest verdict (pytest classnames, collection errors, `file` attribute).
- `render.py`: the page shell and its data as JSON. `page/core.js`: layout (squarified treemap), replay, dot placement, pure and tested with node. `page/ui.js`: the map's drawing and controls; `timeline.py` + `page/timeline.js`: the issues page; `testmap.py` + `page/tests.js`: the tests page (placement: `core.testPlacement`).

Local: `uv run codemap --repo <checkout> --issues <issues.json> --config <toml> [--junit <xml>...] --out <dir>`. Tests: `uv run pytest -q` and `node --test tests/js/core.test.cjs`.
