from codemap.place import Index, issue_paths, resolve

TRACKED = ("a/x.py", "a/y.py", "a/sub/z.py", "b/p.js", "b/q.js", "tests/t1.py", "other/deep/w.py", "docs/d.md")
IDX = Index.of(TRACKED)


def test_code_beats_tests_which_beat_docs():
    assert issue_paths("tests/t1.py and a/x.py", IDX) == ["a/x.py"]
    assert issue_paths("tests/t1.py and docs/d.md", IDX) == ["tests/t1.py"]
    assert issue_paths("docs/d.md only", IDX) == ["docs/d.md"]


def test_unknown_path_gives_nothing():
    assert issue_paths("no file mentioned here", IDX) == []
    assert issue_paths("see nothing/at/all.py", IDX) == []


def test_suffix_and_url_resolve():
    assert resolve("https://github.com/o/r/blob/main/a/sub/z.py#L3", IDX) == {"a/sub/z.py"}
    assert resolve("z.py is wrong", IDX) == {"a/sub/z.py"}


def test_ambiguous_suffix_uses_lowest_common_dir():
    assert resolve("w.py: deep/w.py", IDX) == {"other/deep/w.py"}
    assert resolve("p.js and q.js", IDX) == {"b/p.js", "b/q.js"}


def test_a_directory_with_a_trailing_slash_resolves_and_a_bare_word_does_not():
    assert resolve("everything in a/ is slow", IDX) == {"a"}
    assert resolve("a word like other is prose", IDX) == set()
