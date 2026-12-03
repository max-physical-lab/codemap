import dataclasses
import json
import re
from datetime import datetime, timezone
from html.parser import HTMLParser

from codemap.render import Meta, json_for_script, render

DATA = {"paths": ["a/x.py"], "commits": [[1, "abc", "first </script><b>", [0, 3]]], "zones": [],
        "issues": [{"n": 7, "t": "</script> bug", "u": "https://example.test/7", "s": "high", "o": 1, "c": None, "d": False,
                    "p": ["a/x.py"]}],
        "tests": None, "commitUrl": "https://github.com/o/r/commit/"}
META = Meta("o/r", "abc1234", datetime(2026, 12, 2, 9, 30, tzinfo=timezone.utc), ("other",))


class Tags(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts, self.depth = [], 0

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            self.scripts.append(dict(attrs))


def test_one_page_with_the_data_and_no_external_requests():
    doc = render(DATA, META)
    p = Tags()
    p.feed(doc)
    assert len(p.scripts) == 3 and not any("src" in s for s in p.scripts)
    assert "<link " not in doc and "<title>Codemap · r</title>" in doc and "<h1>Codemap</h1>" in doc
    raw = re.search(r'<script type="application/json" id="codemap-data">(.*?)</script>', doc, re.S).group(1)
    page = json.loads(raw)
    assert page["issues"][0]["t"] == "</script> bug" and page["repo"] == "o/r"


def test_the_repo_menu_lists_the_sites_and_selects_this_repo():
    doc = render(DATA, META)
    assert '<option value="https://o.github.io/other/">other</option>' in doc
    assert '<option value="https://o.github.io/r/" selected>r</option>' in doc



def test_the_repo_menu_on_one_host_links_the_sites_beside_it():
    doc = render(DATA, dataclasses.replace(META, site_base="../"))
    assert '<option value="../other/">other</option>' in doc and '<option value="../r/" selected>r</option>' in doc

def test_json_cannot_close_its_script_element():
    assert "</" not in json_for_script({"x": "</script><script>alert(1)</script>"})


def test_test_results_reach_the_page_only_when_given():
    files = {"tests/t.py": ["fail", 1, 2, 0, "2026-12-02T01:00:00+00:00"]}
    page = lambda doc: json.loads(re.search(r'id="codemap-data">(.*?)</script>', doc, re.S).group(1))
    with_tests = page(render(dict(DATA, tests={"files": files, "newest": "2026-12-02T01:00:00+00:00"}), META))
    assert with_tests["tests"] == files and with_tests["testsNewest"].startswith("2026-12-02")
    assert page(render(DATA, META))["tests"] is None


def test_the_issue_timeline_is_its_own_page_with_the_issues_and_the_page_switch():
    from codemap.timeline import render_timeline

    doc = render_timeline(DATA, META)
    p = Tags()
    p.feed(doc)
    assert (
        len(p.scripts) == 3
        and not any("src" in s for s in p.scripts)
        and "<link " not in doc
    )
    assert (
        "<title>Issues · r</title>" in doc
        and '<a href="issues.html" aria-current=page>Issues</a>' in doc
    )
    page = json.loads(
        re.search(r'id="codemap-data">(.*?)</script>', doc, re.S).group(1)
    )
    assert page["issues"] == [
        {
            "n": 7,
            "t": "</script> bug",
            "u": "https://example.test/7",
            "s": "high",
            "o": 1,
            "c": None,
            "d": False,
        }
    ]
    assert page["built"]["at"].startswith(
        "2026-12-02T09:30"
    )  # open issues run to the build time
    assert '<a href="./" aria-current=page>Map</a>' in render(
        DATA, META
    )  # the map links to it
