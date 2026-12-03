"""issues.html: every issue's life on one zoomable time axis, from opened to resolved, beside the open count over time. The bars
share lanes (page/core.js packLanes); the window opens on the last 24 h and zooms (wheel, pinch) and pans (drag). The same data and
style as the map (render.py); the page draws itself (page/timeline.js, with page/core.js openSeries, flow and zoomWindow)."""

from __future__ import annotations

from html import escape

from .render import CSS, Meta, _asset, _menu, json_for_script, nav

TIMELINE_CSS = """
.chip{height:26px;border:1px solid var(--rule);border-radius:999px;background:transparent;padding:0 11px;cursor:pointer;color:var(--ink2);
font-size:12.5px;display:inline-flex;align-items:center;gap:6px}
.chip i{width:8px;height:8px;border-radius:50%}
.chip[aria-pressed="false"]{opacity:.45}
.chip:disabled{opacity:.45;cursor:default}
.chip[aria-pressed="false"] i{background:transparent!important;border:1.5px solid var(--muted);width:5px;height:5px}
.opt select{border:1px solid var(--rule);border-radius:6px;background:var(--bg);padding:3px 6px;cursor:pointer;font-size:13px}
.tlw{padding-left:max(20px,env(safe-area-inset-left,0px));padding-right:max(20px,env(safe-area-inset-right,0px))}
.tlw section{padding-block:18px 4px}
.tlw h2{margin:0 0 6px}
.tlw .note{margin:0 0 8px;font-size:12px;color:var(--muted)}
.tlw svg{display:block;width:100%;height:auto}
.legend .bar{display:inline-block;width:20px;height:8px;border-radius:2px;margin-right:6px;vertical-align:0;border:0;padding:0}
.legend .bar.open{background:var(--ink2);opacity:.35}
.legend .bar.done{background:var(--ink2)}
.legend .bar.drop{background:transparent;border:1.4px dashed var(--muted);height:6px}
svg .grid{stroke:var(--rule);stroke-width:1}
svg .ax{font:11px var(--sans);fill:var(--muted);font-variant-numeric:tabular-nums}
svg .ax.now{fill:var(--ink);font-weight:600}
svg .nowline{stroke:var(--ink);stroke-width:1;stroke-dasharray:3 3;opacity:.55}
svg .lay.high{fill:var(--high)}svg .lay.mid{fill:var(--mid)}svg .lay.low{fill:var(--low)}
svg .lay{fill-opacity:.85}
svg .cursor{stroke:var(--ink);stroke-width:1;pointer-events:none}
svg .num{font:10.5px var(--mono);fill:var(--muted);font-variant-numeric:tabular-nums;pointer-events:none}
svg .bar-on .b{stroke:var(--ink);stroke-width:1.5}
svg .bar-on .num{fill:var(--ink)}
svg .b.high{fill:var(--high)}svg .b.mid{fill:var(--mid)}svg .b.low{fill:var(--low)}
svg .b.open{fill-opacity:.38}
svg .b.drop{fill:transparent;stroke-width:1.3;stroke-dasharray:3 2}
svg .b.drop.high{stroke:var(--high)}svg .b.drop.mid{stroke:var(--mid)}svg .b.drop.low{stroke:var(--low)}
svg .gantt-bar{cursor:pointer}
.zoomable{touch-action:pan-y;cursor:grab;user-select:none;-webkit-user-select:none}
.zoomable.dragging{cursor:grabbing}
.hint{font-size:12px;color:var(--muted)}
.axisbar{position:sticky;top:var(--headh,0px);z-index:3;background:var(--bg);border-bottom:1px solid var(--rule)}
.empty{padding:28px 0;color:var(--muted);font-size:13px}
@media (max-width:720px){.figs{flex-wrap:wrap;row-gap:14px}.fig{flex:1 1 auto}.fig:nth-child(3){border-left:0;margin-left:0;padding-left:0}.fig .n{white-space:nowrap}}
"""


def render_timeline(data: dict, meta: Meta) -> str:
    """`data`: issues ([{n, t, u, s, o, c, d}], render.py's shape). Open issues run to the build time (meta.generated)."""
    page = {
        "issues": [
            {k: i[k] for k in ("n", "t", "u", "s", "o", "c", "d")}
            for i in data.get("issues", [])
        ],
        "repo": meta.repo,
        "built": {"sha": meta.sha, "at": meta.generated.isoformat()},
    }
    name = escape(meta.repo.partition("/")[2] or meta.repo)
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Issues · {name}</title>
<style>{CSS}{TIMELINE_CSS}</style></head>
<body>
<header class="top">
<div class="mast">
<div class="brand"><h1>Codemap</h1>{_menu(meta)}</div>
<div class="figs" id="stats"></div>
</div>
<div class="bar">
{nav("issues")}
<div class="grp"><span class="label">Show</span>
<span class="seg" role="group" aria-label="Which issues" id="status"><button type="button" data-v="all">All</button><button type="button" data-v="open">Open</button><button type="button" data-v="closed">Closed</button></span></div>
<div class="grp" id="sev" role="group" aria-label="Severity"><span class="label">Severity</span>
<button type="button" class="chip" data-v="high"><i style="background:var(--high)"></i>high</button>
<button type="button" class="chip" data-v="mid"><i style="background:var(--mid)"></i>mid</button>
<button type="button" class="chip" data-v="low"><i style="background:var(--low)"></i>low</button></div>
<div class="grp end"><span class="label">Range</span>
<span class="seg" role="group" aria-label="Time range, ending now" id="range"><button type="button" data-v="1">24 h</button><button type="button" data-v="7">7 days</button><button type="button" data-v="0">All</button></span>
<button type="button" class="chip" id="now" title="Move the window to end now, keeping its length">Now</button></div>
</div>
<p class="legend"><span><b class="bar done"></b>resolved (closed as completed)</span><span><b class="bar drop"></b>closed, not planned</span>
<span><b class="bar open"></b>still open, runs to the build time (UTC)</span><span>colour: severity</span>
<span class="hint">Scroll or pinch to zoom, drag to pan</span></p>
</header>
<main class="tlw">
<section><h2 class="label">Open issues over time</h2><svg id="open" class="zoomable" role="img" aria-label="Open issues over time, stacked by severity"></svg></section>
<section><h2 class="label">Each issue, opened to resolved</h2><p class="note" id="count"></p>
<div class="axisbar"><svg id="gaxis" class="zoomable" aria-hidden="true"></svg></div>
<svg id="gantt" class="zoomable" role="img" aria-label="Each issue a bar from when it was opened to when it was closed, packed into shared lanes"></svg></section>
</main>
<div id="tip" hidden></div>
<script type="application/json" id="codemap-data">{json_for_script(page)}</script>
<script>{_asset("core.js")}</script>
<script>{_asset("timeline.js")}</script>
</body></html>
"""
