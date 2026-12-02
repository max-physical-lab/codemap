from codemap.config import Config, Zone
from codemap.layout import layout
from codemap.place import ROOT, Index, place
from codemap.scan import scan

FILES = {
    "a/x.py": 3000, "a/y.py": 1000, "a/sub/z.py": 2000,
    "b/p.js": 4000, "b/q.js": 500,
    "tests/t1.py": 1500, "other/deep/w.py": 800,
}
ZONES = Config(zones=(Zone("one", "ONE", ("a", "b")), Zone("two", "TWO", ("tests", "other"))))


def _setup(make_repo):
    s = scan(make_repo(FILES), Config().extensions)
    return layout(s, ZONES), Index.of(s.tracked)


def test_single_file(make_repo):
    lay, idx = _setup(make_repo)
    assert place("bug in a/x.py", lay, idx) == "a/x.py"


def test_two_files_same_dir(make_repo):
    lay, idx = _setup(make_repo)
    assert place("a/x.py and a/y.py disagree", lay, idx) == "a"


def test_two_zones_go_to_whole_map(make_repo):
    lay, idx = _setup(make_repo)
    assert place("a/x.py touches other/deep/w.py", lay, idx) == ROOT


def test_tests_only_counts_when_nothing_else(make_repo):
    lay, idx = _setup(make_repo)
    assert place("tests/t1.py fails", lay, idx) == "tests/t1.py"
    assert place("tests/t1.py and a/x.py", lay, idx) == "a/x.py"


def test_unknown_path_is_none(make_repo):
    lay, idx = _setup(make_repo)
    assert place("no file mentioned here", lay, idx) is None
    assert place("see nothing/at/all.py", lay, idx) is None


def test_suffix_and_url_resolve(make_repo):
    lay, idx = _setup(make_repo)
    assert place("https://github.com/o/r/blob/main/a/sub/z.py#L3", lay, idx) == "a/sub/z.py"
    assert place("z.py is wrong", lay, idx) == "a/sub/z.py"


def test_ambiguous_suffix_uses_lowest_common_dir(make_repo):
    lay, idx = _setup(make_repo)
    assert place("w.py: deep/w.py", lay, idx) == "other/deep/w.py"
    assert place("p.js and q.js", lay, idx) == "b"
