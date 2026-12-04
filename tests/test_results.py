import os
from datetime import datetime
from xml.etree import ElementTree as ET

from codemap.results import Stamp, freshness, load, reports_in, stamp_of

TRACKED = frozenset({"tests/test_a.py", "tests/test_b.py", "tests/sub/test_c.py", "src/x.py"})
EXT = (".py",)
HEAD, OLD = "a" * 40, "b" * 40
FAIL = '<failure message="x"/>'


def at(iso: str) -> int:
    return int(datetime.fromisoformat(iso).timestamp())


def _report(folder, name, cases, stamp=None, when="2026-12-02T00:00:00"):
    """A report as the test run writes it: one testsuite, its stamp (commit, finished) on <properties> when given."""
    props = ""
    if stamp is not None:
        props = (f'<properties><property name="commit" value="{stamp[0]}"/>'
                 f'<property name="finished" value="{stamp[1]}"/></properties>')
    body = "".join(f'<testcase classname="{c}" name="{n}">{inner}</testcase>' for c, n, inner in cases)
    p = folder / name
    p.write_text(f'<?xml version="1.0"?><testsuites><testsuite name="pytest" timestamp="{when}">{props}{body}</testsuite></testsuites>')
    return p


def test_each_file_takes_the_newest_report_that_ran_it(tmp_path):
    nightly = _report(tmp_path, "n.xml", [("tests.test_a", "t1", ""), ("tests.test_b", "t1", FAIL), ("tests.sub.test_c", "t1", "")],
                      stamp=(OLD, at("2026-12-01T18:00:00Z")))
    push = _report(tmp_path, "p.xml", [("tests.test_b", "t1", "")], stamp=(HEAD, at("2026-12-02T01:00:00Z")))
    r = load([push, nightly], TRACKED, EXT)
    assert r.files["tests/test_b.py"].state == "pass"  # the push run ran it after the nightly one did
    assert r.files["tests/test_a.py"].state == "pass" and r.reports == 2
    assert r.newest == Stamp(HEAD, at("2026-12-02T01:00:00Z"))


def test_the_newest_report_is_the_latest_finish_stamp_not_the_latest_mtime(tmp_path):
    finished_last = _report(tmp_path, "a.xml", [("tests.test_a", "t", FAIL)], stamp=(HEAD, at("2026-12-04T10:00:00Z")))
    finished_first = _report(tmp_path, "b.xml", [("tests.test_a", "t", "")], stamp=(OLD, at("2026-12-04T09:00:00Z")))
    os.utime(finished_last, (at("2026-12-01T00:00:00Z"),) * 2)  # the oldest file, though it finished last
    os.utime(finished_first, (at("2026-12-05T00:00:00Z"),) * 2)  # the newest file, though it finished first
    r = load([finished_first, finished_last], TRACKED, EXT)
    assert r.newest == Stamp(HEAD, at("2026-12-04T10:00:00Z"))
    assert r.files["tests/test_a.py"].state == "fail"


def test_a_renamed_test_does_not_keep_its_old_verdict(tmp_path):
    old = _report(tmp_path, "o.xml", [("tests.test_a", "old_name", FAIL)], stamp=(OLD, at("2026-12-01T00:00:00Z")))
    new = _report(tmp_path, "n.xml", [("tests.test_a", "new_name", "")], stamp=(HEAD, at("2026-12-02T00:00:00Z")))
    assert load([old, new], TRACKED, EXT).files["tests/test_a.py"].state == "pass"


def test_a_stamp_is_the_first_testsuites_commit_and_finish_time_or_none():
    entries = '<property name="commit" value="{c}"/><property name="finished" value="{f}"/>'
    stamped = ET.fromstring(f'<testsuites><testsuite><properties>{entries.format(c=HEAD, f=1764849600)}</properties></testsuite>'
                            f'<testsuite><properties>{entries.format(c=OLD, f=1)}</properties></testsuite></testsuites>')
    assert stamp_of(stamped) == Stamp(HEAD, 1764849600)  # the first testsuite's entries; a later one does not count
    assert stamp_of(ET.fromstring(f'<testsuite><properties>{entries.format(c=HEAD, f=7)}</properties></testsuite>')) == Stamp(HEAD, 7)
    for xml in (
        f'<testsuite><properties><property name="commit" value="{HEAD}"/></properties></testsuite>',  # no finish time
        f'<testsuite><properties>{entries.format(c=HEAD[:12], f=1)}</properties></testsuite>',  # not a full commit
        f'<testsuite><properties>{entries.format(c=HEAD, f="2026-12-04")}</properties></testsuite>',  # not unix seconds
        f'<testsuite><properties>{entries.format(c="", f=1)}</properties></testsuite>',  # written outside git: no commit
        '<testsuite name="pytest"/>',
        f'<testsuites><testsuite/><testsuite><properties>{entries.format(c=HEAD, f=1)}</properties></testsuite></testsuites>',
    ):
        assert stamp_of(ET.fromstring(xml)) is None, xml


def test_fresh_when_the_report_ran_head_stale_when_it_ran_another_commit_no_stamp_otherwise():
    assert freshness(Stamp(HEAD, 1), HEAD) == "fresh"
    assert freshness(Stamp(OLD, 1), HEAD) == "stale"
    assert freshness(None, HEAD) == "no stamp"


def test_a_report_without_a_stamp_ranks_after_the_stamped_ones(tmp_path):
    stamped = _report(tmp_path, "s.xml", [("tests.test_a", "t", "")], stamp=(HEAD, at("2026-12-01T00:00:00Z")))
    bare = _report(tmp_path, "z.xml", [("tests.test_a", "t", FAIL)], when="2026-12-09T00:00:00")  # the latest start, unstamped
    r = load([bare, stamped], TRACKED, EXT)
    assert r.newest == Stamp(HEAD, at("2026-12-01T00:00:00Z"))
    assert r.files["tests/test_a.py"].state == "pass"  # the stamped verdict counts before the unstamped one


def test_only_unstamped_reports_are_no_stamp_but_still_give_verdicts(tmp_path):
    bare = _report(tmp_path, "b.xml", [("tests.test_b", "t", FAIL)])
    r = load([bare], TRACKED, EXT)
    assert r.reports == 1 and r.newest is None
    assert r.files["tests/test_b.py"].state == "fail" and r.files["tests/test_b.py"].stamp is None
    assert freshness(r.newest, HEAD) == "no stamp"


def test_an_unparseable_report_is_skipped_and_named(tmp_path):
    truncated = tmp_path / "truncated.xml"
    truncated.write_text('<testsuites><testsuite timestamp="2026-12-03T00:00:00"><testcase classname="tests.test_a"')
    not_junit = tmp_path / "notes.xml"
    not_junit.write_text("<html><body/></html>")
    good = _report(tmp_path, "g.xml", [("tests.test_a", "t", "")], stamp=(HEAD, at("2026-12-01T00:00:00Z")))
    r = load([truncated, not_junit, good], TRACKED, EXT)
    assert r.reports == 1 and r.skipped == ["notes.xml", "truncated.xml"]
    assert r.files["tests/test_a.py"].state == "pass"


def test_a_folder_is_read_by_its_own_xml_files_only(tmp_path):
    folder = tmp_path / "design" / "out" / "estimates" / "junit"
    (folder / "deep").mkdir(parents=True)
    _report(folder, "run.xml", [("tests.test_a", "t", "")], stamp=(HEAD, 1))
    _report(folder / "deep", "nested.xml", [("tests.test_b", "t", FAIL)], stamp=(HEAD, 2))  # below the folder: not its report
    (folder / "notes.txt").write_text("not a report")
    assert [p.name for p in reports_in(folder)] == ["run.xml"]
    assert reports_in(tmp_path / "missing") == []


def test_an_empty_folder_has_no_run(tmp_path):
    folder = tmp_path / "junit"
    folder.mkdir()
    r = load(reports_in(folder), TRACKED, EXT)
    assert r.reports == 0 and r.newest is None and r.skipped == [] and r.files == {}


def test_classes_errors_skips_and_collection_errors_map_to_their_file(tmp_path):
    rep = _report(tmp_path, "r.xml", [
        ("tests.test_a.TestThing", "t", '<error message="boom"/>'),
        ("tests.test_b", "t", '<skipped message="s"/>'),
        ("", "tests.sub.test_c", '<error message="collection failure"/>'),
        ("tests.test_gone", "t", FAIL)])
    r = load([rep], TRACKED, EXT)
    assert r.files["tests/test_a.py"].failed == 1
    assert r.files["tests/test_b.py"].state == "skip"
    assert r.files["tests/sub/test_c.py"].state == "fail"
    assert "tests/test_gone.py" not in r.files


def test_run_time_sums_over_a_files_cases(tmp_path):
    p = tmp_path / "t.xml"
    p.write_text('<?xml version="1.0"?><testsuites><testsuite timestamp="2026-12-02T00:00:00">'
                 '<testcase classname="tests.test_a" name="x" time="1.25"/><testcase classname="tests.test_a" name="y" time="0.5"/>'
                 '<testcase classname="tests.test_b" name="z" time="bad"/></testsuite></testsuites>')
    r = load([p], TRACKED, EXT)
    assert r.files["tests/test_a.py"].seconds == 1.75 and r.files["tests/test_b.py"].seconds == 0 and r.files["tests/test_b.py"].passed == 1
