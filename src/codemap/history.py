"""The line count of every code file at every commit on the first-parent line of HEAD, as git itself counts them.

One `git log --numstat` pass gives each commit's added and deleted lines per file; summing them from the root commit reproduces the
line count of each file at each commit. The page replays these deltas, so it can show any moment without one layout per commit.
Merges are diffed against their first parent: the first-parent line is the sequence of states the branch actually had.
"""

from __future__ import annotations

import subprocess
from dataclasses import dataclass, field
from pathlib import Path

SUBJECT_MAX = 90


@dataclass
class Commit:
    sha: str
    time: int  # committer time, unix seconds
    subject: str
    deltas: list[tuple[int, int]] = field(default_factory=list)  # (path index, added - deleted), every code file it touched


@dataclass
class History:
    paths: list[str]
    commits: list[Commit]

    def lines_at(self, k: int) -> dict[str, int]:
        """Line count of each code file after commit k (files at 0 lines are gone)."""
        acc: dict[int, int] = {}
        for c in self.commits[: k + 1]:
            for i, d in c.deltas:
                acc[i] = acc.get(i, 0) + d
        return {self.paths[i]: n for i, n in acc.items() if n > 0}


SEP = "\x1e"  # record separator: subjects can hold anything but this


def read(repo: Path, extensions: tuple[str, ...], ignore: tuple[str, ...] = ()) -> History:
    out = subprocess.run(
        ["git", "-C", str(repo), "-c", "core.quotepath=off", "log", "--reverse", "--first-parent", "--diff-merges=first-parent",
         "--no-renames", "--numstat", f"--format={SEP}%H %ct %s"],
        capture_output=True, check=True).stdout.decode("utf-8", "surrogateescape")
    paths: list[str] = []
    index: dict[str, int] = {}
    commits: list[Commit] = []
    for block in out.split(SEP)[1:]:
        head, _, body = block.partition("\n")
        sha, ct, subject = (head.split(" ", 2) + [""])[:3]
        c = Commit(sha, int(ct), subject[:SUBJECT_MAX])
        for row in body.splitlines():
            parts = row.split("\t", 2)
            if len(parts) != 3 or parts[0] == "-" or not parts[2].endswith(extensions):
                continue  # blank line, binary file, or not code
            if any(parts[2] == i or parts[2].startswith(i + "/") for i in ignore):
                continue  # the config's `ignore`
            added, deleted = int(parts[0]), int(parts[1])
            if added or deleted:  # a net-zero edit is still a touch: the page's activity layer shows it
                i = index.setdefault(parts[2], len(paths))
                if i == len(paths):
                    paths.append(parts[2])
                c.deltas.append((i, added - deleted))
        commits.append(c)
    return History(paths, commits)
