"""The tests page reads the folder its repo's test runs write to, and only that: the newest report is the one with the latest finish stamp;
an empty or missing folder is "no run yet"; the old drop folder beside it is never read; a report that does not parse is named."""

import json
import re
import subprocess
from datetime import datetime

import pytest

from codemap.cli import main

FAIL = '<failure message="x"/>'


def at(iso: str) -> int:
    return int(datetime.fromisoformat(iso).timestamp())


def head_of(repo) -> str:
    return subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()


def write(folder, name, cases, stamp=None):
    """A report as the test run writes it: stamp = (commit, finished) on its testsuite's <properties>."""
    folder.mkdir(parents=True, exist_ok=True)
    props = "" if stamp is None else (f'<properties><property name="commit" value="{stamp[0]}"/>'
                                      f'<property name="finished" value="{stamp[1]}"/></properties>')
    body = "".join(f'<testcase classname="{c}" name="{n}">{inner}</testcase>' for c, n, inner in cases)
    (folder / name).write_text(f'<?xml version="1.0"?><testsuites><testsuite name="pytest" timestamp="2026-12-04T00:00:00">'
                               f'{props}{body}</testsuite></testsuites>')


def build_page(repo, folder, out) -> dict:
    """The code map of `repo` built the way felix builds it (codemap --junit-dir), and the data of its tests page."""
    assert main(["--repo", str(repo), "--junit-dir", str(folder), "--out", str(out)]) == 0
    doc = (out / "tests.html").read_text(encoding="utf-8")
    return json.loads(re.search(r'id="codemap-data">(.*?)</script>', doc, re.S).group(1))


@pytest.fixture
def repo(tmp_path):
    """A checkout with one commit: a module and the test that imports it."""
    r = tmp_path / "project" / "stewart-platform-2-0"
    (r / "host").mkdir(parents=True)
    (r / "tests").mkdir()
    (r / "host" / "a.py").write_text("x = 1\n")
    (r / "tests" / "test_a.py").write_text("from host.a import x\n")
    subprocess.run(["git", "init", "-q", str(r)], check=True)
    subprocess.run(["git", "-C", str(r), "add", "-A"], check=True)
    subprocess.run(["git", "-C", str(r), "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x"], check=True)
    return r


def test_the_drop_folder_beside_the_reports_is_never_read(repo, tmp_path):
    drop = tmp_path / "codemap-sites" / "state" / "stewart-platform-2-0.junit"  # the old hand-filled folder, with a verdict of its own
    write(drop, "full.xml", [("tests.test_a", "t", FAIL)], stamp=(head_of(repo), at("2026-12-04T10:00:00Z")))
    folder = repo / "design" / "out" / "estimates" / "junit"  # the writer's folder: never written, so no run yet
    page = build_page(repo, folder, tmp_path / "out")
    assert page["source"] is True and page["reports"] == 0 and page["newest"] is None and page["verdicts"] == {}
    assert (drop / "full.xml").is_file()


def test_an_empty_folder_is_no_run_yet(repo, tmp_path):
    folder = repo / "design" / "out" / "estimates" / "junit"
    folder.mkdir(parents=True)
    page = build_page(repo, folder, tmp_path / "out")
    assert page["source"] is True and page["reports"] == 0 and page["newest"] is None and page["verdicts"] == {}


def test_the_newest_stamped_report_shows_its_finish_time_and_commit_and_that_it_ran_head(repo, tmp_path):
    head = head_of(repo)
    folder = repo / "design" / "out" / "estimates" / "junit"
    write(folder, "older.xml", [("tests.test_a", "t", FAIL)], stamp=("c" * 40, at("2026-12-03T10:00:00Z")))
    write(folder, "newer.xml", [("tests.test_a", "t", "")], stamp=(head, at("2026-12-04T10:00:00Z")))
    page = build_page(repo, folder, tmp_path / "out")
    assert page["newest"] == {"commit": head, "finished": at("2026-12-04T10:00:00Z"), "freshness": "fresh"}
    assert page["verdicts"]["tests/test_a.py"] == ["pass", 1, 0, 0, at("2026-12-04T10:00:00Z"), 0.0, head, "fresh"]
    assert page["reports"] == 2 and page["skipped"] == []


def test_a_report_for_another_commit_is_stale(repo, tmp_path):
    folder = repo / "design" / "out" / "estimates" / "junit"
    write(folder, "r.xml", [("tests.test_a", "t", "")], stamp=("c" * 40, at("2026-12-04T10:00:00Z")))
    page = build_page(repo, folder, tmp_path / "out")
    assert page["newest"]["freshness"] == "stale"
    assert page["verdicts"]["tests/test_a.py"][7] == "stale"


def test_an_unstamped_report_is_no_stamp_and_a_broken_one_is_named(repo, tmp_path):
    folder = repo / "design" / "out" / "estimates" / "junit"
    write(folder, "bare.xml", [("tests.test_a", "t", FAIL)])
    (folder / "broken.xml").write_text('<testsuites><testsuite name="pytest"')  # cut off mid-write
    page = build_page(repo, folder, tmp_path / "out")
    assert page["newest"] == {"commit": None, "finished": None, "freshness": "no stamp"}
    assert page["verdicts"]["tests/test_a.py"] == ["fail", 0, 1, 0, None, 0.0, None, "no stamp"]
    assert page["skipped"] == ["broken.xml"] and page["reports"] == 1
