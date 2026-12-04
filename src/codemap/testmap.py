"""tests.html: every test file as a tile, placed under the code folder it exercises (targets.py) inside that folder's zone, so the tests of
one part of the code sit together; area = lines, cases or run time; colour = the newest report's verdict. The same data and style as the
map (render.py); the page lays itself out (page/tests.js, with page/core.js testPlacement and layout)."""

from __future__ import annotations

from html import escape

from .render import CSS, Meta, _asset, _menu, json_for_script, nav

TESTS_CSS = """
svg .tile.mod.skip{fill:var(--mid);fill-opacity:.28}
svg .tile.mod.none{fill:var(--cell)}
.legend b.none{background:var(--cell);border:1px solid var(--rule);width:8px;height:8px}
.legend .note{color:var(--muted)}
.seg button[disabled]{pointer-events:none}
.fig .d b.stale{font-weight:600;color:var(--fail)}
.fig .d .sha{font-family:var(--mono)}
.fig .d.wrap{white-space:normal;max-width:34ch}
"""


def render_tests(data: dict, meta: Meta) -> str:
    """`data`: testFiles ([[path, lines, target]], cli.page_test_files), tests (None without a report source, else cli.tests_data:
    files, reports, newest, skipped), zones, treeUrl. `source`: the repo has a report folder or files, so an empty one reads 'no run yet'."""
    tests = data.get("tests")
    t = tests or {}
    page = {"files": data.get("testFiles", []), "source": tests is not None, "verdicts": t.get("files") or {},
            "reports": t.get("reports", 0), "newest": t.get("newest"), "skipped": t.get("skipped", []),
            "zones": data.get("zones", []), "treeUrl": data.get("treeUrl", ""),
            "repo": meta.repo, "built": {"sha": meta.sha, "at": meta.generated.isoformat()}}
    name = escape(meta.repo.partition("/")[2] or meta.repo)
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Tests · {name}</title>
<style>{CSS}{TESTS_CSS}</style></head>
<body>
<header class="top">
<div class="mast">
<div class="brand"><h1>Codemap</h1>{_menu(meta)}</div>
<div class="figs" id="stats"></div>
</div>
<div class="bar">
{nav("tests")}
<div class="grp"><span class="label">Size by</span>
<span class="seg" role="group" aria-label="Tile area" id="size"><button type="button" data-v="lines">Lines</button><button type="button" data-v="cases">Cases</button><button type="button" data-v="time">Run time</button></span></div>
<div class="grp end"><span class="label">Show</span>
<span class="seg" role="group" aria-label="Which test files" id="show"><button type="button" data-v="all">All</button><button type="button" data-v="fail">Failing</button></span></div>
</div>
<p class="legend" id="legend"></p>
</header>
<main class="wrap"><svg class="arch" id="map" role="img" aria-label="The test files of {escape(meta.repo, quote=True)}: each a tile inside the code
folder it exercises, folders inside their zone, coloured by the newest report's verdict"></svg></main>
<div id="tip" hidden></div>
<script type="application/json" id="codemap-data">{json_for_script(page)}</script>
<script>{_asset("core.js")}</script>
<script>{_asset("tests.js")}</script>
</body></html>
"""
