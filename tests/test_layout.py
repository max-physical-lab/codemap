from codemap.config import Config, Zone, parse
from codemap.layout import MARGIN, layout
from codemap.scan import scan

FILES = {
    "a/x.py": 3000, "a/y.py": 1000, "a/sub/z.py": 2000,
    "b/p.js": 4000, "b/q.js": 500,
    "tests/t1.py": 1500, "docs/readme.py": 100,
}
ZONES = Config(zones=(Zone("one", "ONE", ("a", "b")), Zone("two", "TWO", ("tests",))))


def _contains(outer, inner, eps=1e-6):
    ox, oy, ow, oh = outer
    ix, iy, iw, ih = inner
    return ix >= ox - eps and iy >= oy - eps and ix + iw <= ox + ow + eps and iy + ih <= oy + oh + eps


def test_areas_follow_lines_and_nest(make_repo):
    lay = layout(scan(make_repo(FILES), Config().extensions), ZONES)
    by_path = {t.path: t for t in lay.tiles}
    # children sit inside their parent tile
    for t in lay.tiles:
        for u in lay.tiles:
            if u.path != t.path and u.path.startswith(t.path + "/") and u.depth == t.depth + 1:
                assert _contains((t.x, t.y, t.w, t.h), (u.x, u.y, u.w, u.h)), (t.path, u.path)
    # every tile lies inside its band
    for b in lay.bands:
        for t in lay.tiles:
            if t.depth == 1 and b.zone and any(t.path == p or t.path.startswith(p + "/") for p in b.zone.paths):
                assert _contains((b.x, b.y, b.w, b.h), (t.x, t.y, t.w, t.h))
    # a and b share band one proportionally: area per line is equal across the band (within pad effects)
    a, b = by_path["a"], by_path["b"]
    assert a.lines == 6000 and b.lines == 4500
    ratio_a = a.w * a.h / a.lines
    ratio_b = b.w * b.h / b.lines
    assert abs(ratio_a - ratio_b) / ratio_a < 0.05
    assert a.is_dir and not by_path["a/x.py"].is_dir
    assert layout(scan(make_repo(FILES), Config().extensions), ZONES).width == 1200
    assert MARGIN > 0


def test_band_areas_sum_to_region(make_repo):
    lay = layout(scan(make_repo(FILES), Config().extensions), ZONES)
    for b in lay.bands:
        tops = [t for t in lay.tiles if t.depth == 1 and b.zone and any(t.path == p or t.path.startswith(p + "/") for p in b.zone.paths)]
        covered = sum((t.w + 2 * (1.5 if t.is_dir else 0.6)) * (t.h + 2 * (1.5 if t.is_dir else 0.6)) for t in tops)
        region = (b.w - 16) * (b.h - 26 - 8)
        assert abs(covered - region) / region < 0.01


def test_no_zones_is_plain_treemap(make_repo):
    lay = layout(scan(make_repo(FILES), Config().extensions), Config())
    assert len(lay.bands) == 1 and lay.bands[0].zone is None
    assert {t.path for t in lay.tiles if t.depth == 1} == {"a", "b", "tests", "docs"}


def test_unknown_zone_path_warns(make_repo):
    cfg = parse({"zone": [{"id": "z", "paths": ["nope"]}]})
    lay = layout(scan(make_repo(FILES), Config().extensions), cfg)
    assert lay.warnings and "nope" in lay.warnings[0]


def test_exclude_moves_path_out_of_zone(make_repo):
    cfg = parse({"zone": [{"id": "host", "paths": ["a"], "exclude": ["a/sub"]},
                          {"id": "mach", "paths": ["a/sub"]}]})
    lay = layout(scan(make_repo(FILES), Config().extensions), cfg)
    assert lay.chain("a/sub/z.py")[0] == "zone:mach"
    assert lay.chain("a/x.py")[0] == "zone:host"
