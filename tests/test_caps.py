import pytest

from codemap.caps import Caps, parse


def test_parse_lines_and_sizes():
    assert parse("500 lines").unit == "lines" and parse("500 lines").amount == 500
    assert parse("2 MB").amount == 2 * 1024 ** 2 and parse("2 MB").label == "2 MB"
    assert parse("300kb").amount == 300 * 1024
    for bad in ("big", "0 MB", "5 parsecs"):
        with pytest.raises(ValueError):
            parse(bad)


def test_extension_beats_kind_and_defaults_fill_the_rest():
    caps = Caps.of({"code": "500 lines", ".step": "10 MB"})
    assert caps.cap("host/a.py", "code").label == "500 lines"
    assert caps.cap("cad/out/x.STEP", "media").label == "10 MB"
    assert caps.cap("docs/a.png", "media").label == "1 MB"
    with pytest.raises(ValueError):
        Caps.of({"pictures": "1 MB"})


def test_weight_is_size_over_cap_in_the_caps_unit():
    assert parse("500 lines").weigh(250, 99999) == 0.5
    assert parse("1 MB").weigh(None, 2 * 1024 ** 2) == 2.0
    assert parse("500 lines").weigh(None, 10) is None  # a binary under a lines cap has no weight
