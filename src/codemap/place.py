"""Issue text -> the tracked paths it names. Where those paths sit on the map is decided in the page (core.js `target`)."""

from __future__ import annotations

import re
from dataclasses import dataclass

TOKEN = re.compile(r"[A-Za-z0-9_.\-/]+")


@dataclass(frozen=True)
class Index:
    files: frozenset[str]
    dirs: frozenset[str]
    tracked: tuple[str, ...]

    @classmethod
    def of(cls, tracked: tuple[str, ...]) -> "Index":
        dirs: set[str] = set()
        for f in tracked:
            parts = f.split("/")[:-1]
            for i in range(1, len(parts) + 1):
                dirs.add("/".join(parts[:i]))
        return cls(frozenset(tracked), frozenset(dirs), tracked)


def _lca(paths: list[str]) -> str:
    segs = [p.split("/") for p in paths]
    common = []
    for parts in zip(*segs):
        if len(set(parts)) != 1:
            break
        common.append(parts[0])
    return "/".join(common)


def _resolve_one(c: str, idx: Index) -> str | None:
    """Exact file or directory; else the files that end with `c` (one match, or their lowest common directory)."""
    if c in idx.files or c in idx.dirs:
        return c
    hits = [f for f in idx.tracked if f.endswith("/" + c)]
    if not hits:
        return None
    return _lca(hits) or None


def resolve(text: str, idx: Index) -> set[str]:
    """Paths the text mentions. A token like github.com/o/r/blob/main/x/y.py resolves at its first suffix that exists."""
    found: set[str] = set()
    for raw in TOKEN.findall(text):
        tok = raw.strip("./")
        if not tok:
            continue
        if "/" not in tok:
            if raw.endswith("/") and tok in idx.dirs:  # `host/`: a directory; a bare word without the slash stays prose
                found.add(tok)
            elif tok in idx.files:
                found.add(tok)
            else:
                hits = [f for f in idx.tracked if f.endswith("/" + tok)]
                if len(hits) == 1:
                    found.add(hits[0])
            continue
        segs = tok.split("/")
        for i in range(len(segs) - 1):
            r = _resolve_one("/".join(segs[i:]), idx)
            if r is not None:
                found.add(r)
                break
    return found


def issue_paths(text: str, idx: Index) -> list[str]:
    """The paths that place an issue: code decides first; tests count only when no code is named, docs only when neither is."""
    paths = sorted(resolve(text, idx))
    for tier in ([p for p in paths if not p.startswith(("tests/", "docs/"))],
                 [p for p in paths if p.startswith("tests/")],
                 [p for p in paths if p.startswith("docs/")]):
        if tier:
            return tier
    return []
