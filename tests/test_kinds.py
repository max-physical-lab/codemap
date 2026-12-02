from codemap.kinds import kind


def test_kinds_from_the_path():
    assert kind("host/a.py") == "code"
    assert kind("tests/test_a.py") == "test" and kind("web/a.test.mjs") == "test" and kind("tests/golden.json") == "test"
    assert kind("bench/results/x/plots/a.png") == "media" and kind("cad/out/part.step") == "media"
    assert kind("docs/a.md") == "docs" and kind("README") == "docs"
    assert kind("bench/results/x/study.json") == "data" and kind("raw/a.json.gz") == "data"
