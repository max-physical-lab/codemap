from codemap.results import load

TRACKED = frozenset({"tests/test_a.py", "tests/test_b.py", "tests/sub/test_c.py", "src/x.py"})
EXT = (".py",)


def _report(tmp_path, name, stamp, cases):
    body = "".join(f'<testcase classname="{c}" name="{n}">{inner}</testcase>' for c, n, inner in cases)
    p = tmp_path / name
    p.write_text(f'<?xml version="1.0"?><testsuites><testsuite name="pytest" timestamp="{stamp}">{body}</testsuite></testsuites>')
    return p


FAIL = '<failure message="x"/>'


def test_each_file_takes_the_newest_report_that_ran_it(tmp_path):
    nightly = _report(tmp_path, "n.xml", "2026-12-01T18:00:00+00:00", [
        ("tests.test_a", "t1", ""), ("tests.test_b", "t1", FAIL), ("tests.sub.test_c", "t1", "")])
    push = _report(tmp_path, "p.xml", "2026-12-02T09:00:00+08:00", [("tests.test_b", "t1", "")])  # 01:00 UTC: newer
    r = load([push, nightly], TRACKED, EXT)
    assert r.files["tests/test_b.py"].state == "pass"
    assert r.files["tests/test_a.py"].state == "pass" and r.newest.startswith("2026-12-02T09")
    assert r.reports == 2


def test_a_renamed_test_does_not_keep_its_old_verdict(tmp_path):
    old = _report(tmp_path, "o.xml", "2026-12-01T00:00:00+00:00", [("tests.test_a", "old_name", FAIL)])
    new = _report(tmp_path, "n.xml", "2026-12-02T00:00:00+00:00", [("tests.test_a", "new_name", "")])
    assert load([old, new], TRACKED, EXT).files["tests/test_a.py"].state == "pass"


def test_classes_errors_skips_and_collection_errors_map_to_their_file(tmp_path):
    rep = _report(tmp_path, "r.xml", "2026-12-02T00:00:00", [
        ("tests.test_a.TestThing", "t", '<error message="boom"/>'),
        ("tests.test_b", "t", '<skipped message="s"/>'),
        ("", "tests.sub.test_c", '<error message="collection failure"/>'),
        ("tests.test_gone", "t", FAIL)])
    r = load([rep], TRACKED, EXT)
    assert r.files["tests/test_a.py"].failed == 1
    assert r.files["tests/test_b.py"].state == "skip"
    assert r.files["tests/sub/test_c.py"].state == "fail"
    assert "tests/test_gone.py" not in r.files


def test_a_truncated_report_is_ignored(tmp_path):
    bad = tmp_path / "bad.xml"
    bad.write_text('<testsuites><testsuite timestamp="2026-12-03T00:00:00"><testcase classname="tests.test_a"')
    good = _report(tmp_path, "g.xml", "2026-12-01T00:00:00", [("tests.test_a", "t", "")])
    r = load([bad, good], TRACKED, EXT)
    assert r.reports == 1 and r.files["tests/test_a.py"].state == "pass"


def test_run_time_sums_over_a_files_cases(tmp_path):
    p = tmp_path / "t.xml"
    p.write_text('<?xml version="1.0"?><testsuites><testsuite timestamp="2026-12-02T00:00:00">'
                 '<testcase classname="tests.test_a" name="x" time="1.25"/><testcase classname="tests.test_a" name="y" time="0.5"/>'
                 '<testcase classname="tests.test_b" name="z" time="bad"/></testsuite></testsuites>')
    r = load([p], TRACKED, EXT)
    assert r.files["tests/test_a.py"].seconds == 1.75 and r.files["tests/test_b.py"].seconds == 0 and r.files["tests/test_b.py"].passed == 1
