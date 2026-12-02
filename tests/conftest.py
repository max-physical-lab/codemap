import itertools
import subprocess
from pathlib import Path

import pytest


@pytest.fixture
def make_repo(tmp_path: Path):
    """A throwaway git checkout: make_repo({"a/x.py": 500, ...}) tracks files with that many lines each."""
    counter = itertools.count()

    def make(files: dict[str, int]) -> Path:
        repo = tmp_path / f"repo{next(counter)}"
        repo.mkdir()
        subprocess.run(["git", "init", "-q", str(repo)], check=True)
        for path, n in files.items():
            p = repo / path
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("\n".join(f"x{i} = {i}" for i in range(n)) + "\n", encoding="utf-8")
        subprocess.run(["git", "-C", str(repo), "add", "-A"], check=True)
        return repo

    return make
