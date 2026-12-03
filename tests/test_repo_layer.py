import subprocess

from codemap.cli import repo_data, page_test_files
from codemap.config import parse


def test_sizes_binary_units_and_files_outside_the_zones(tmp_path):
    repo = tmp_path / "r"
    subprocess.run(["git", "init", "-q", str(repo)], check=True)
    files = {"host/a.py": b"x = 1\n", "bench/results/s1/README.md": b"# s1\n", "bench/results/s1/plots/p.png": b"\x89PNG\x00\x01" * 10,
             "bench/results/s2/data.json": b"{}", "tests/test_a.py": b"from host.a import x\n", "tests/helpers.py": b"y = 2\n", "notes.txt": b"hi\n"}
    for p, b in files.items():
        f = repo / p
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b)
    subprocess.run(["git", "-C", str(repo), "add", "-A"], check=True)
    subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x"], check=True)
    cfg = parse({"units": ["bench/results/*"], "zone": [{"id": "a", "paths": ["host", "bench", "tests"]}]})
    d = repo_data(repo, cfg, tuple(sorted(files)))
    rows = {r[0]: r for r in d["files"]}
    assert rows["host/a.py"][1:5] == [6, 0, 0, 1] and rows["bench/results/s1/plots/p.png"][3] == 1
    assert rows["host/a.py"][5] == 0.001 and d["caps"][rows["host/a.py"][6]] == "1000 lines"  # 1 line of a 1000-line cap
    png = rows["bench/results/s1/plots/p.png"]
    assert png[4] is None and d["caps"][png[6]] == "1 MB" and png[5] == round(60 / 1024 ** 2, 4)
    assert [u["path"] for u in d["units"]] == ["bench/results/s1", "bench/results/s2"]
    s1 = d["units"][0]
    assert s1["files"] == 2 and s1["readme"] and s1["plots"] == ["plots/p.png"]
    assert d["outside"] == ["notes.txt"]
    assert d["targets"] == {"tests/test_a.py": "host"}
    assert page_test_files(d, None) == [["tests/test_a.py", 1, "host"]]  # a helper beside the tests is no test file
    assert page_test_files(d, {"tests/helpers.py": ["pass", 1, 0, 0, "", 0]}) == [["tests/helpers.py", 1, ""], ["tests/test_a.py", 1, "host"]]
