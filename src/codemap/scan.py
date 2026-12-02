"""The tracked files of a checkout."""

from __future__ import annotations

import subprocess
from pathlib import Path


def tracked(repo: Path) -> tuple[str, ...]:
    out = subprocess.run(["git", "-C", str(repo), "ls-files", "-z"], capture_output=True, check=True).stdout
    return tuple(f for f in out.decode("utf-8", "surrogateescape").split("\0") if f)
