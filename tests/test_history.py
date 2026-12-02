import subprocess

from codemap.history import read


def _commit(repo, files, msg):
    for path, text in files.items():
        p = repo / path
        if text is None:
            p.unlink()
            continue
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
    subprocess.run(["git", "-C", str(repo), "add", "-A"], check=True)
    subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", msg], check=True)


def test_replay_gives_each_files_lines_at_each_commit_and_skips_non_code(tmp_path):
    repo = tmp_path / "r"
    subprocess.run(["git", "init", "-q", str(repo)], check=True)
    _commit(repo, {"a/x.py": "1\n2\n3\n", "notes.md": "hi\n"}, "one")
    _commit(repo, {"a/x.py": "1\n3\n", "b/y.js": "y\ny\n"}, "two: </script> in a subject")
    _commit(repo, {"b/y.js": None, "a/z.py": "z"}, "three")  # z.py has no final newline: git counts it as a line
    h = read(repo, (".py", ".js"))
    assert [c.subject for c in h.commits] == ["one", "two: </script> in a subject", "three"]
    assert h.lines_at(0) == {"a/x.py": 3}
    assert h.lines_at(1) == {"a/x.py": 2, "b/y.js": 2}
    assert h.lines_at(2) == {"a/x.py": 2, "a/z.py": 1}
    assert "notes.md" not in h.paths
    assert [d for d in h.commits[1].deltas if h.paths[d[0]] == "a/x.py"] == [(0, -1)]


def test_an_edit_that_keeps_the_count_is_still_a_touch(tmp_path):
    repo = tmp_path / "r"
    subprocess.run(["git", "init", "-q", str(repo)], check=True)
    _commit(repo, {"a.py": "1\n"}, "one")
    _commit(repo, {"a.py": "2\n"}, "two")
    h = read(repo, (".py",))
    assert h.commits[1].deltas == [(0, 0)] and h.lines_at(1) == {"a.py": 1}


def test_a_merge_counts_as_its_first_parent_diff(tmp_path):
    repo = tmp_path / "r"
    git = lambda *a: subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t", *a], check=True,
                                    capture_output=True)
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    _commit(repo, {"a.py": "1\n"}, "base")
    git("checkout", "-qb", "side")
    _commit(repo, {"b.py": "1\n2\n"}, "side work")
    git("checkout", "-q", "main")
    git("merge", "-q", "--no-ff", "side", "-m", "merge side")
    h = read(repo, (".py",))
    assert [c.subject for c in h.commits] == ["base", "merge side"]
    assert h.lines_at(1) == {"a.py": 1, "b.py": 2}
