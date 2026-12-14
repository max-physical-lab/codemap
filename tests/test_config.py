import pytest

from codemap.config import parse


def test_zones_keep_flow_order():
    cfg = parse({"zone": [{"id": "b", "paths": ["x"]}, {"id": "a", "paths": ["y"], "exclude": ["y/z"]}]})
    assert [z.id for z in cfg.zones] == ["b", "a"]
    assert cfg.zones[1].exclude == ("y/z",)


def test_duplicate_zone_rejected():
    with pytest.raises(ValueError):
        parse({"zone": [{"id": "a", "paths": ["x"]}, {"id": "a", "paths": ["y"]}]})


def test_extension_must_be_dotted():
    with pytest.raises(ValueError):
        parse({"extensions": ["py"]})


def test_a_named_config_that_does_not_exist_is_an_error(tmp_path):
    from codemap.config import load
    with pytest.raises(FileNotFoundError):
        load(tmp_path / "codemap-typo.toml")
    assert load(None).zones == ()


def test_ignore_matches_a_folder_or_file_by_whole_path_segment():
    from codemap.config import ignored
    cfg = parse({"ignore": ["typings/", "a/b.py"]})
    assert ignored("typings/mujoco/_enums.pyi", cfg) and ignored("a/b.py", cfg)
    assert not ignored("typings_x/a.py", cfg) and not ignored("a/b.pyc", cfg)


def test_owners_keep_order_and_paths_may_be_empty():
    cfg = parse({"owner": [{"id": "A1", "name": "Ops", "summary": "runs it", "paths": ["host/cal/"]}, {"id": "A0", "name": "Lead"}]})
    assert [(o.id, o.paths) for o in cfg.owners] == [("A1", ("host/cal",)), ("A0", ())]
    assert cfg.owners[0].summary == "runs it" and cfg.owners[1].summary == ""


@pytest.mark.parametrize("owners", [
    [{"id": "A", "paths": ["x"]}, {"id": "A", "paths": ["y"]}],  # one id twice
    [{"id": "A", "paths": ["x"]}, {"id": "B", "paths": ["x/"]}],  # one path, two owners
    [{"id": "A", "paths": ["/"]}],  # the empty path would own the whole repo
])
def test_bad_owners_rejected(owners):
    with pytest.raises(ValueError):
        parse({"owner": owners})
