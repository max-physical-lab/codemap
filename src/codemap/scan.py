"""The tracked files of a checkout, and each file's size and binary flag at HEAD."""

from __future__ import annotations

import subprocess
from dataclasses import dataclass
from pathlib import Path


def _git(repo: Path, *args: str) -> bytes:
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True, check=True).stdout


def tracked(repo: Path) -> tuple[str, ...]:
    return tuple(f for f in _git(repo, "ls-files", "-z").decode("utf-8", "surrogateescape").split("\0") if f)


@dataclass(frozen=True)
class FileMeta:
    bytes: int
    binary: bool  # git's own judgement (no text eol in the index); an LFS pointer is text, so LFS files are never binary here
    lines: int | None = None  # text files: newline count of the HEAD blob; binaries: None


def files_meta(repo: Path) -> dict[str, FileMeta]:
    sizes: dict[str, int] = {}
    for row in _git(repo, "ls-tree", "-r", "-l", "-z", "HEAD").decode("utf-8", "surrogateescape").split("\0"):
        if "\t" not in row:
            continue
        head, path = row.split("\t", 1)
        size = head.split()[-1]
        if size.isdigit():  # a submodule's size is "-"
            sizes[path] = int(size)
    binary: set[str] = set()
    for row in _git(repo, "ls-files", "--eol", "-z").decode("utf-8", "surrogateescape").split("\0"):
        if "\t" in row and row.startswith("i/-text"):
            binary.add(row.split("\t", 1)[1])
    lines: dict[str, int] = {}
    text = [p for p in sizes if p not in binary]
    if text:  # one `git cat-file --batch` pass over the HEAD blobs: line counts without a working tree
        req = "".join(f"HEAD:{p}\n" for p in text).encode("utf-8", "surrogateescape")
        out = subprocess.run(["git", "-C", str(repo), "cat-file", "--batch"], input=req, capture_output=True, check=True).stdout
        i = 0
        for p in text:
            head_end = out.index(b"\n", i)
            parts = out[i:head_end].split()
            if len(parts) < 3 or parts[1] != b"blob":
                i = head_end + 1
                continue
            n = int(parts[2])
            lines[p] = out.count(b"\n", head_end + 1, head_end + 1 + n)
            i = head_end + 1 + n + 1
    return {p: FileMeta(n, p in binary, lines.get(p)) for p, n in sizes.items()}
