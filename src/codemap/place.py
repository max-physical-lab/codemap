"""Issue text -> the smallest tile that holds every file path the issue mentions."""

from __future__ import annotations

import re
from dataclasses import dataclass

from .layout import Layout

ROOT = "root"  # the whole-map band at the top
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
    """Tracked paths the text mentions. A token like github.com/o/r/blob/main/x/y.py resolves at its first suffix that exists."""
    found: set[str] = set()
    for tok in TOKEN.findall(text):
        tok = tok.strip("./")
        if not tok:
            continue
        if "/" not in tok:
            if tok in idx.files:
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


def place(text: str, layout: Layout, idx: Index) -> str | None:
    """Tile key for an issue; ROOT when its paths span zones, None when it mentions no mapped path."""
    paths = sorted(resolve(text, idx))
    # Code decides first; tests count only when nothing else is mentioned, docs only when nothing else is either.
    tiers = [
        [p for p in paths if not p.startswith(("tests/", "docs/"))],
        [p for p in paths if p.startswith("tests/")],
        [p for p in paths if p.startswith("docs/")],
    ]
    chains: list[list[str]] = []
    for tier in tiers:
        chains = [c for c in (layout.chain(p) for p in tier) if c]
        if chains:
            break
    if not chains:
        return None
    common = chains[0]
    for c in chains[1:]:
        k = 0
        while k < min(len(common), len(c)) and common[k] == c[k]:
            k += 1
        common = common[:k]
    return common[-1] if common else ROOT
