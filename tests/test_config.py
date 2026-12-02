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
