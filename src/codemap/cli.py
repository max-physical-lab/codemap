"""codemap --repo <checkout> --issues <issues.json> --config <codemap.toml> [--junit <xml>...] [--junit-dir <folder>] [--sites a,b] --out <dir>"""

from __future__ import annotations

import argparse
import fnmatch
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

from . import config as config_mod
from .history import read as read_history
from .place import Index, issue_paths
from .render import Meta, render
from .testmap import render_tests
from .timeline import render_timeline
from .results import Results, freshness, load as load_results, reports_in
from .caps import Caps
from .kinds import KINDS, MEDIA, is_test_file, kind
from .scan import files_meta
from .scan import tracked as tracked_files
from .targets import targets


def _label_names(issue: dict) -> list[str]:
    return [lab["name"] if isinstance(lab, dict) else str(lab) for lab in issue.get("labels", [])]


def severity(issue: dict) -> str:
    for name in _label_names(issue):
        if name.startswith("severity:") and name[len("severity:"):] in ("high", "mid", "low"):
            return name[len("severity:"):]
    return "low"


def _unix(stamp: str | None) -> int | None:
    return int(datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp()) if stamp else None


def issues_data(raw: list[dict], idx: Index) -> list[dict]:
    """Every issue (the REST endpoint also lists pull requests: dropped) with its life span and the paths that place it.
    `d`: closed as completed (a ring after it closes); closed any other way, it leaves the map."""
    out = []
    for i in raw:
        if "pull_request" in i:
            continue
        out.append({"n": int(i["number"]), "t": i.get("title", ""), "u": i.get("html_url", ""), "s": severity(i),
                    "o": _unix(i.get("created_at")) or 0, "c": _unix(i.get("closed_at")) if i.get("state") == "closed" else None,
                    "d": i.get("state_reason") == "completed",
                    "p": issue_paths(f"{i.get('title', '')}\n{i.get('body') or ''}", idx)})
    return sorted(out, key=lambda d: d["n"])


def repo_data(repo: Path, cfg: config_mod.Config, files: tuple[str, ...]) -> dict:
    """The repo layer: every tracked file at HEAD as [path, bytes, kind, binary, lines, weight, cap index] (weight = size over
    its kind's cap, caps.py), the folders drawn as one tile, the band for files outside the zones, and the code folder each
    test file imports most."""
    meta = files_meta(repo)
    caps = Caps.of(cfg.caps)
    labels: list[str] = []
    rows = []
    for p, m in sorted(meta.items()):
        if config_mod.ignored(p, cfg):
            continue
        k = kind(p, cfg.extensions)
        c = caps.cap(p, k)
        if c.label not in labels:
            labels.append(c.label)
        w = c.weigh(m.lines, m.bytes)
        rows.append([p, m.bytes, KINDS.index(k), int(m.binary), m.lines, round(w, 4) if w is not None else None, labels.index(c.label)])
    dirs = Index.of(files).dirs
    unit_dirs = sorted(d for d in dirs if any(fnmatch.fnmatchcase(d, u) and d.count("/") == u.count("/") for u in cfg.units))
    units = []
    for d in unit_dirs:
        inside = [r for r in rows if r[0].startswith(d + "/")]
        units.append({"path": d, "files": len(inside), "bytes": sum(r[1] for r in inside),
                      "readme": any(r[0].rsplit("/", 1)[-1].lower().startswith("readme") for r in inside),
                      "plots": [r[0][len(d) + 1:] for r in inside if "." + r[0].rsplit(".", 1)[-1].lower() in MEDIA][:12]})
    tests = [r[0] for r in rows if KINDS[r[2]] == "test" and r[0].endswith((".py", ".js", ".mjs", ".cjs", ".ts"))]
    return {"files": rows, "caps": labels, "units": units, "outside": config_mod.outside(cfg, list(files)),
            "targets": targets(repo, tests, frozenset(files))}


def page_test_files(repo_layer: dict, verdicts: dict | None) -> list[list]:
    """The tests page's tiles: every test file (by its name, or because a report ran it) as [path, lines, the code folder it exercises]."""
    ran = verdicts or {}
    return [[r[0], r[4] or 0, repo_layer["targets"].get(r[0], "")] for r in repo_layer["files"]
            if KINDS[r[2]] == "test" and (is_test_file(r[0]) or r[0] in ran)]


def tests_data(res: Results, head: str) -> dict:
    """The tests page's data (testmap.py). files: each test file's newest verdict [state, passed, failed, skipped, finished, seconds,
    commit, freshness] (finished and commit null without a stamp); newest: the newest report [commit, finished, freshness] (null when
    there is no report); skipped: the reports that did not parse, by name. `head`: the build clone's HEAD, which a stamp is stale against."""
    files = {f: [r.state, r.passed, r.failed, r.skipped, r.stamp.finished if r.stamp else None, round(r.seconds, 3),
                 r.stamp.commit if r.stamp else None, freshness(r.stamp, head)] for f, r in res.files.items()}
    newest = None
    if res.reports:
        s = res.newest
        newest = {"commit": s.commit if s else None, "finished": s.finished if s else None, "freshness": freshness(s, head)}
    return {"files": files, "reports": res.reports, "newest": newest, "skipped": res.skipped}


def _full_sha(repo: Path) -> str:
    out = subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"], capture_output=True, text=True)
    return out.stdout.strip() or "HEAD"


def _sha(repo: Path) -> str:
    out = subprocess.run(["git", "-C", str(repo), "rev-parse", "--short", "HEAD"], capture_output=True, text=True)
    return out.stdout.strip() or "unknown"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="codemap", description=__doc__)
    ap.add_argument("--repo", type=Path, default=Path.cwd(), help="checkout to map (full history: the page replays it)")
    ap.add_argument("--issues", type=Path, help="JSON list of GitHub issue objects, open and closed")
    ap.add_argument("--config", type=Path, help="codemap.toml (must exist when given); without zones the map is a plain treemap")
    ap.add_argument("--junit", type=Path, nargs="*", default=None,
                    help="JUnit XML reports; each test file shows the newest report that ran it")
    ap.add_argument("--junit-dir", type=Path, default=None,
                    help="a folder of JUnit XML reports (its *.xml, ordered by their finish stamp); empty or missing: 'no run yet'")
    ap.add_argument("--sites", default="", help="comma-separated repo names of the same owner that publish a code map (the menu)")
    ap.add_argument("--site-base", default="", help="URL prefix of the sites in the menu (default: the owner's GitHub Pages; '../' when one host serves them side by side)")
    ap.add_argument("--out", type=Path, default=Path("codemap-out"), help="output directory; writes index.html")
    args = ap.parse_args(argv)

    try:
        cfg = config_mod.load(args.config)
    except FileNotFoundError as e:
        print(f"codemap: error: {e}", file=sys.stderr)
        return 2
    files = tuple(f for f in tracked_files(args.repo) if not config_mod.ignored(f, cfg))
    for z in cfg.zones:
        for top in z.paths:
            if not any(f == top or f.startswith(top + "/") for f in files):
                print(f"codemap: warning: zone {z.id}: {top!r} is not tracked in this repo", file=sys.stderr)
    for o in cfg.owners:
        for top in o.paths:
            if not any(f == top or f.startswith(top + "/") for f in files):
                print(f"codemap: warning: owner {o.id}: {top!r} is not tracked in this repo", file=sys.stderr)
    hist = read_history(args.repo, cfg.extensions, cfg.ignore)
    idx = Index.of(tuple(sorted(set(files) | set(hist.paths))))  # paths that existed once still place old issues
    raw = json.loads(args.issues.read_text(encoding="utf-8")) if args.issues else []
    tests = None
    if args.junit is not None or args.junit_dir is not None:
        paths = [*(args.junit or []), *(reports_in(args.junit_dir) if args.junit_dir else [])]
        res = load_results(sorted(paths), frozenset(files), cfg.extensions)
        tests = tests_data(res, _full_sha(args.repo))
        unreadable = f", unreadable: {', '.join(res.skipped)}" if res.skipped else ""
        print(f"codemap: {res.reports} test reports, {len(res.files)} test files with a verdict{unreadable}", file=sys.stderr)

    repo_name = os.environ.get("GITHUB_REPOSITORY") or args.repo.resolve().name
    data = {"paths": hist.paths,
            "commits": [[c.time, c.sha, c.subject, [x for pair in c.deltas for x in pair]] for c in hist.commits],
            "zones": [{"id": z.id, "caption": z.caption, "paths": list(z.paths), "exclude": list(z.exclude)} for z in cfg.zones],
            "issues": issues_data(raw, idx), "tests": tests, "commitUrl": f"https://github.com/{repo_name}/commit/",
            "treeUrl": f"https://github.com/{repo_name}/tree/{_full_sha(args.repo)}/", "repoLayer": repo_data(args.repo, cfg, files),
            "owners": [{"id": o.id, "name": o.name, "summary": o.summary, "paths": list(o.paths)} for o in cfg.owners]}
    data["testFiles"] = page_test_files(data["repoLayer"], tests and tests["files"])
    if not data["commits"]:
        print("codemap: error: no commits in the checkout's history", file=sys.stderr)
        return 2
    sites = tuple(s for s in args.sites.split(",") if s.strip())
    meta = Meta(repo_name, _sha(args.repo), datetime.now(timezone.utc).replace(microsecond=0), sites, args.site_base)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "index.html").write_text(render(data, meta), encoding="utf-8")
    (args.out / "issues.html").write_text(render_timeline(data, meta), encoding="utf-8")  # the issues' timeline page
    (args.out / "tests.html").write_text(render_tests(data, meta), encoding="utf-8")  # the test files, by the code they exercise
    missing = config_mod.uncovered(cfg, list(files))
    if missing:  # a new top-level folder no zone lists would silently drop off the map: fail, so the list gets updated
        print(f"codemap: error: code outside every zone (add to a zone in the config): {', '.join(missing)}", file=sys.stderr)
        return 1
    print(f"codemap: {len(hist.commits)} commits, {len(hist.paths)} code paths, {len(data['issues'])} issues -> {args.out / 'index.html'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
