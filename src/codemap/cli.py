"""codemap --repo <checkout> --issues <issues.json> --config <codemap.toml> [--junit <xml>...] [--sites a,b] --out <dir>"""

from __future__ import annotations

import argparse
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
from .results import load as load_results
from .scan import tracked as tracked_files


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
    ap.add_argument("--sites", default="", help="comma-separated repo names of the same owner that publish a code map (the menu)")
    ap.add_argument("--out", type=Path, default=Path("codemap-out"), help="output directory; writes index.html")
    args = ap.parse_args(argv)

    try:
        cfg = config_mod.load(args.config)
    except FileNotFoundError as e:
        print(f"codemap: error: {e}", file=sys.stderr)
        return 2
    files = tracked_files(args.repo)
    for z in cfg.zones:
        for top in z.paths:
            if not any(f == top or f.startswith(top + "/") for f in files):
                print(f"codemap: warning: zone {z.id}: {top!r} is not tracked in this repo", file=sys.stderr)
    hist = read_history(args.repo, cfg.extensions)
    idx = Index.of(tuple(sorted(set(files) | set(hist.paths))))  # paths that existed once still place old issues
    raw = json.loads(args.issues.read_text(encoding="utf-8")) if args.issues else []
    tests = None
    if args.junit is not None:
        res = load_results(sorted(args.junit), frozenset(files), cfg.extensions)
        tests = {"files": {f: [r.state, r.passed, r.failed, r.skipped, r.when] for f, r in res.files.items()}, "newest": res.newest}
        print(f"codemap: {res.reports} test reports, {len(res.files)} test files with a verdict", file=sys.stderr)

    repo_name = os.environ.get("GITHUB_REPOSITORY") or args.repo.resolve().name
    data = {"paths": hist.paths,
            "commits": [[c.time, c.sha, c.subject, [x for pair in c.deltas for x in pair]] for c in hist.commits],
            "zones": [{"id": z.id, "caption": z.caption, "paths": list(z.paths), "exclude": list(z.exclude)} for z in cfg.zones],
            "issues": issues_data(raw, idx), "tests": tests, "commitUrl": f"https://github.com/{repo_name}/commit/"}
    if not data["commits"]:
        print("codemap: error: no commits in the checkout's history", file=sys.stderr)
        return 2
    sites = tuple(s for s in args.sites.split(",") if s.strip())
    meta = Meta(repo_name, _sha(args.repo), datetime.now(timezone.utc).replace(microsecond=0), sites)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "index.html").write_text(render(data, meta), encoding="utf-8")
    missing = config_mod.uncovered(cfg, list(files))
    if missing:  # a new top-level folder no zone lists would silently drop off the map: fail, so the list gets updated
        print(f"codemap: error: code outside every zone (add to a zone in the config): {', '.join(missing)}", file=sys.stderr)
        return 1
    print(f"codemap: {len(hist.commits)} commits, {len(hist.paths)} code paths, {len(data['issues'])} issues -> {args.out / 'index.html'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
