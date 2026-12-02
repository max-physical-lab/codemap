"""Tracked files of a checkout and the line count of each code file."""

from __future__ import annotations

import subprocess
from dataclasses import dataclass, field
from pathlib import Path


@dataclass(frozen=True)
class Scan:
    tracked: tuple[str, ...]
    lines: dict[str, int] = field(default_factory=dict)


def count_lines(data: bytes) -> int:
    return data.count(b"\n") + (1 if data and not data.endswith(b"\n") else 0)


def scan(repo: Path, extensions: tuple[str, ...]) -> Scan:
    out = subprocess.run(["git", "-C", str(repo), "ls-files", "-z"], capture_output=True, check=True).stdout
    tracked = tuple(f for f in out.decode("utf-8", "surrogateescape").split("\0") if f)
    lines = {}
    for f in tracked:
        if f.endswith(extensions):
            try:
                lines[f] = count_lines((repo / f).read_bytes())
            except OSError:
                continue  # tracked but deleted in the working tree
    return Scan(tracked, lines)
