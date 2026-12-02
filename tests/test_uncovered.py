from codemap.config import parse, uncovered

CFG = parse({"zone": [{"id": "a", "paths": ["host"], "exclude": ["host/emu"]}, {"id": "b", "paths": ["host/emu", "web"]}]})


def test_every_listed_path_is_covered_including_an_exclude_another_zone_takes():
    assert uncovered(CFG, ["host/x.py", "host/emu/w.py", "web/a.js"]) == []


def test_a_new_top_level_folder_is_reported():
    assert uncovered(CFG, ["host/x.py", "rl/train.py", "rl/env.py", "setup.py"]) == ["rl", "setup.py"]


def test_an_excluded_path_no_other_zone_takes_is_reported():
    only_a = parse({"zone": [{"id": "a", "paths": ["host"], "exclude": ["host/emu"]}]})
    assert uncovered(only_a, ["host/emu/w.py"]) == ["host"]


def test_no_zones_means_nothing_is_missing():
    assert uncovered(parse({}), ["anything/x.py"]) == []
