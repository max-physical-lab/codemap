"""codemap --repo <checkout> --issues <issues.json> --config <codemap.toml> --out <dir>"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

from . import config as config_mod
from .layout import layout as build_layout
from .place import Index, place
from .render import Dot, Meta, render
from .scan import scan as scan_repo


def _label_names(issue: dict) -> list[str]:
    return [lab["name"] if isinstance(lab, dict) else str(lab) for lab in issue.get("labels", [])]


def severity(issue: dict) -> str:
    for name in _label_names(issue):
        if name.startswith("severity:") and name[len("severity:"):] in ("high", "mid", "low"):
            return name[len("severity:"):]
    return "low"


def open_issues(raw: list[dict]) -> list[dict]:
    """Issues only (the REST issues endpoint also lists pull requests) and open ones."""
    return [i for i in raw if "pull_request" not in i and i.get("state", "open") == "open"]


def _sha(repo: Path) -> str:
    out = subprocess.run(["git", "-C", str(repo), "rev-parse", "--short", "HEAD"], capture_output=True, text=True)
    return out.stdout.strip() or "unknown"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="codemap", description=__doc__)
    ap.add_argument("--repo", type=Path, default=Path.cwd(), help="checkout to map")
    ap.add_argument("--issues", type=Path, help="JSON list of GitHub issue objects (open ones are used)")
    ap.add_argument("--config", type=Path, help="codemap.toml; without zones the map is a plain directory treemap")
    ap.add_argument("--out", type=Path, default=Path("codemap-out"), help="output directory; writes index.html")
    args = ap.parse_args(argv)

    cfg = config_mod.load(args.config)
    s = scan_repo(args.repo, cfg.extensions)
    lay = build_layout(s, cfg)
    for w in lay.warnings:
        print(f"codemap: warning: {w}", file=sys.stderr)

    raw = json.loads(args.issues.read_text(encoding="utf-8")) if args.issues else []
    idx = Index.of(s.tracked)
    dots = []
    for i in open_issues(raw):
        text = f"{i.get('title', '')}\n{i.get('body') or ''}"
        dots.append(Dot(int(i["number"]), i.get("title", ""), i.get("html_url", ""), severity(i), place(text, lay, idx)))

    repo_name = os.environ.get("GITHUB_REPOSITORY") or args.repo.resolve().name
    meta = Meta(repo_name, _sha(args.repo), datetime.now(timezone.utc).replace(microsecond=0))
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "index.html").write_text(render(lay, dots, meta), encoding="utf-8")
    missing = config_mod.uncovered(cfg, list(s.lines))
    if missing:  # a new top-level folder no zone lists would silently drop off the map: fail, so the list gets updated
        print(f"codemap: error: code outside every zone (add to a zone in the config): {', '.join(missing)}", file=sys.stderr)
        return 1
    print(f"codemap: {len(s.lines)} code files, {sum(s.lines.values())} lines, {len(dots)} open issues -> {args.out / 'index.html'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
