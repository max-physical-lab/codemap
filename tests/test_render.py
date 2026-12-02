from datetime import datetime, timezone
from html.parser import HTMLParser

from codemap.config import Config, Zone
from codemap.layout import layout
from codemap.place import ROOT
from codemap.render import Dot, Meta, render
from codemap.scan import scan

FILES = {"a/x.py": 3000, "a/y.py": 1000, "b/p.js": 4000, "tests/t1.py": 1500}
ZONES = Config(zones=(Zone("one", "ONE", ("a", "b")), Zone("two", "TWO", ("tests",))))


class Counter(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tiles = 0
        self.links = 0
        self.dots = 0
        self.stack = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "rect" and a.get("class", "").startswith("tile "):
            self.tiles += 1
        if tag == "a" and a.get("href"):
            self.links += 1
        if tag == "circle" and "dot" in a.get("class", "").split():
            self.dots += 1
        if tag in ("svg", "div", "html", "body", "header"):
            self.stack.append(tag)

    def handle_endtag(self, tag):
        if tag in ("svg", "div", "html", "body", "header"):
            assert self.stack and self.stack.pop() == tag, f"unbalanced {tag}"


def _meta():
    return Meta("max-physical-lab/x", "abc1234", datetime(2026, 12, 2, 9, 30, tzinfo=timezone.utc))


def test_html_structure(make_repo):
    lay = layout(scan(make_repo(FILES), Config().extensions), ZONES)
    dots = [Dot(7, "bug", "https://example.test/i/7", "high", "a/x.py"),
            Dot(8, "cross", "https://example.test/i/8", "mid", ROOT),
            Dot(9, "unplaced", "https://example.test/i/9", "low", None)]
    doc = render(lay, dots, _meta())
    p = Counter()
    p.feed(doc)
    assert p.stack == [] and doc.startswith("<!doctype html>")
    assert p.tiles == len(lay.tiles)
    assert p.links == len(dots)
    assert p.dots == len(dots)
    assert "http://" not in doc.replace("http://www.w3.org/2000/svg", "")
    assert "https://" in doc  # issue links only
    assert "<script src" not in doc and "<link " not in doc


def test_no_issues_renders(make_repo):
    lay = layout(scan(make_repo(FILES), Config().extensions), Config())
    doc = render(lay, [], _meta())
    assert "<svg" in doc and "<a " not in doc.split("<svg", 1)[1]
