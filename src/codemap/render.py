"""One self-contained HTML page: the data as JSON plus the page's own CSS and JS (layout runs in the browser), no external requests."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime
from html import escape
from importlib import resources

SEVERITIES = ("high", "mid", "low")
# Clean editorial: white ground, ink type, hairline rules, one ink-blue accent; colour only where it means something.
TOKENS = ("--bg:#ffffff;--ink:#14161a;--ink2:#3d434d;--muted:#6f7682;--rule:#e2e5ea;--cell:#eceef2;--cell2:#f6f7f9;"
          "--accent:#1d47c8;--tip-bg:#14161a;--tip-fg:#ffffff;--high:#c42b2b;--mid:#b8780f;--low:#7a818c;"
          "--pass:#2f7d4f;--fail:#c42b2b;--veil:rgba(255,255,255,.72);"
          "--k-code:#cdd7f2;--k-test:#d3e8d9;--k-data:#efe0bf;--k-docs:#e2d8f1;--k-media:#f1d6da;"
          "--zc0:#2e8a6c;--zc1:#b3741a;--zc2:#8752bd;--zc3:#c0465d;--zc4:#4f7d8f;--zc5:#7a818c;"
          "--o0:#d1453b;--o1:#e08a1e;--o2:#2f9a5a;--o3:#2f6fd6;--o4:#8a4fd0;--o5:#1aa3b8;--o6:#d0449a;--o7:#8c7a1c;--o8:#9a5a32;--o9:#22357a")
DARK = ("--bg:#101215;--ink:#eceef1;--ink2:#c3c8d0;--muted:#8d949e;--rule:#2a2e35;--cell:#1f2329;--cell2:#171a1f;"
        "--accent:#7d9cff;--tip-bg:#eceef1;--tip-fg:#101215;--high:#ff6b62;--mid:#e2a73a;--low:#8d949e;"
        "--pass:#4fb878;--fail:#ff6b62;--veil:rgba(16,18,21,.72);"
        "--k-code:#2b3550;--k-test:#24392c;--k-data:#41361f;--k-docs:#352c45;--k-media:#462a30;"
        "--zc0:#55c29a;--zc1:#e0a74a;--zc2:#b98ae8;--zc3:#ef7f92;--zc4:#7fb0c2;--zc5:#8d949e;"
        "--o0:#ff6b62;--o1:#f2a443;--o2:#57c784;--o3:#6f9dff;--o4:#b48cf0;--o5:#4fd0e0;--o6:#f07cc0;--o7:#cdb94a;--o8:#d08c5e;--o9:#8f9ff0;color-scheme:dark")
SIDE = "max(20px,env(safe-area-inset-left,0px))"
SIDE_R = "max(20px,env(safe-area-inset-right,0px))"

CSS = f"""
:root{{{TOKENS};--serif:ui-serif,"New York",Charter,Georgia,serif;--sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,
"Helvetica Neue",Arial,sans-serif;--mono:ui-monospace,"SF Mono",Menlo,Consolas,monospace}}
@media (prefers-color-scheme:dark){{:root:not([data-theme="light"]){{{DARK}}}}}
:root[data-theme="dark"]{{{DARK}}}
*{{box-sizing:border-box}}
body{{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 var(--sans);-webkit-font-smoothing:antialiased}}
button,select,input{{font:inherit;color:inherit}}
button:focus-visible,select:focus-visible,input:focus-visible,a:focus-visible{{outline:2px solid var(--accent);outline-offset:2px;border-radius:3px}}
.top{{position:sticky;top:env(safe-area-inset-top,0px);z-index:5;background:var(--bg);border-bottom:1px solid var(--rule);
padding-left:{SIDE};padding-right:{SIDE_R}}}
body::before{{content:"";position:fixed;inset:0 0 auto;height:env(safe-area-inset-top,0px);z-index:10;background:var(--bg)}}
.mast{{display:flex;align-items:flex-end;justify-content:space-between;gap:12px 32px;flex-wrap:wrap;padding-block:16px 12px}}
.brand{{display:flex;align-items:baseline;gap:14px;min-width:0}}
.brand h1{{margin:0;font:600 26px/1 var(--serif);letter-spacing:-.015em}}
.brand select{{appearance:none;-webkit-appearance:none;background:transparent;border:0;border-bottom:1px solid var(--rule);
padding:2px 18px 3px 0;color:var(--ink2);font-size:14px;cursor:pointer;max-width:60vw;text-overflow:ellipsis;
background-image:linear-gradient(45deg,transparent 50%,var(--muted) 50%),linear-gradient(135deg,var(--muted) 50%,transparent 50%);
background-position:calc(100% - 7px) 55%,calc(100% - 3px) 55%;background-size:4px 4px;background-repeat:no-repeat}}
.figs{{display:flex;font-variant-numeric:tabular-nums}}
.fig{{display:grid;align-content:start;row-gap:3px;padding-left:22px;margin-left:22px;border-left:1px solid var(--rule);min-width:0}}
.fig:first-child{{border-left:0;margin-left:0;padding-left:0}}
.fig .n{{font:600 26px/1 var(--serif);color:var(--ink)}}
.fig .n.bad{{color:var(--fail)}}
.fig .d{{font-size:12px;color:var(--muted);display:flex;flex-wrap:wrap;gap:2px 10px;white-space:nowrap}}
.fig .d i{{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:4px;vertical-align:1px}}
.fig .d i.ring{{background:transparent;border:1.5px solid var(--ink2);width:5px;height:5px}}
.label{{font-size:10.5px;font-weight:600;letter-spacing:.09em;text-transform:uppercase;color:var(--muted)}}
.bar{{display:flex;align-items:center;gap:10px 28px;flex-wrap:wrap;padding-block:10px;border-top:1px solid var(--rule);font-size:13px;color:var(--ink2)}}
.grp{{display:flex;align-items:center;gap:10px;flex-wrap:wrap}}
.grp.end{{margin-left:auto;gap:10px 18px}}
.seg{{display:inline-flex;height:30px;border:1px solid var(--rule);border-radius:7px;overflow:hidden}}
.seg button{{border:0;background:transparent;padding:0 13px;cursor:pointer;color:var(--ink2);font-size:13px}}
.seg button+button{{border-left:1px solid var(--rule)}}
.seg button[aria-pressed="true"]{{background:var(--ink);color:var(--bg)}}
.seg button:disabled{{color:var(--muted);cursor:default;opacity:.45}}
.hbtn{{display:inline-flex;align-items:center;gap:7px;height:30px;border:1px solid var(--rule);border-radius:7px;background:transparent;
padding:0 13px;cursor:pointer;color:var(--ink2);font-size:13px}}
.hbtn svg{{width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:1.6}}
.hbtn[aria-pressed="true"]{{background:var(--accent);border-color:var(--accent);color:#fff}}
.opt{{display:inline-flex;align-items:center;gap:8px;height:30px;cursor:pointer;white-space:nowrap}}
.opt input[type=checkbox]{{appearance:none;-webkit-appearance:none;width:28px;height:16px;border-radius:999px;background:var(--rule);
position:relative;margin:0;cursor:pointer;transition:background .15s}}
.opt input[type=checkbox]::after{{content:"";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:var(--bg);
box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .15s}}
.opt input[type=checkbox]:checked{{background:var(--ink)}}
.opt input[type=checkbox]:checked::after{{transform:translateX(12px)}}
.opt input[type=range]{{width:88px;accent-color:var(--ink);margin:0}}
@media (prefers-reduced-motion:reduce){{.opt input,.opt input::after{{transition:none}}}}
.legend{{margin:0;padding-block:0 10px;font-size:12px;color:var(--muted);display:flex;flex-wrap:wrap;gap:4px 18px;align-items:center}}
.legend i{{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;vertical-align:-1px}}
.legend b{{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}}
.legend b.out{{background:transparent;border:1.8px solid var(--fail);width:8px;height:8px}}
.legend .ramp{{width:56px;height:8px;border-radius:2px;background:linear-gradient(90deg,var(--cell),var(--accent));display:inline-block;vertical-align:0;margin:0 6px}}
.wrap{{overflow-x:auto;padding-block:6px 24px;padding-left:max(8px,env(safe-area-inset-left,0px));padding-right:max(8px,env(safe-area-inset-right,0px));-webkit-overflow-scrolling:touch}}
svg.arch{{display:block;margin:0 auto;max-width:none;height:auto}}
.seg.zoom button{{padding:0 11px;font-variant-numeric:tabular-nums}}
.seg.zoom #zoom-fit{{min-width:52px}}
.legend .chip{{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border:1px solid var(--rule);border-radius:999px;
background:transparent;cursor:pointer;font-size:12px;color:var(--ink2);white-space:nowrap}}
.legend .chip span{{color:var(--muted)}}
.legend .chip b{{margin-right:0;border-radius:50%}}
.legend .chip b.free{{background:transparent;border:1.5px dashed var(--muted);width:7px;height:7px}}
.legend .chip[aria-pressed="true"]{{border-color:var(--ink);color:var(--ink)}}
.legend .osum{{flex-basis:100%;color:var(--ink2)}}
.legend .osum b{{width:auto;height:auto;margin-right:6px;font-weight:600}}
svg .zonerule{{stroke-width:2}}
svg .zone{{fill:transparent}}
svg .cap{{font:600 11px var(--sans);letter-spacing:.08em;fill:var(--ink)}}
svg .capn{{font:11px var(--sans);fill:var(--muted);font-variant-numeric:tabular-nums}}
svg .tile.dir{{fill:transparent;stroke:var(--rule);stroke-width:1}}
svg .tile.dir.d1{{stroke:var(--muted);stroke-opacity:.55}}
svg .tile.mod{{fill:var(--cell)}}
svg .glow{{fill:var(--accent);pointer-events:none}}
svg .tile.mod.pass{{fill:var(--pass);fill-opacity:.32}}
svg .tile.mod.fail{{fill:var(--fail);fill-opacity:.85}}
svg .tile.mod.owned{{fill-opacity:.38}}
svg .own{{fill:none;stroke-width:2.6;pointer-events:none}}
svg .ownb{{pointer-events:none}}
svg .ownt{{font:700 10.5px var(--sans);fill:#fff;pointer-events:none}}
svg .tile.dir.fail{{stroke:var(--fail);stroke-opacity:1;stroke-width:1.4}}
svg .tile.k0{{fill:var(--k-code)}}svg .tile.k1{{fill:var(--k-test)}}svg .tile.k2{{fill:var(--k-data)}}svg .tile.k3{{fill:var(--k-docs)}}svg .tile.k4{{fill:var(--k-media)}}
svg .tile.unit{{fill:var(--k-data);stroke:var(--ink);stroke-width:1}}
svg .tile.over{{stroke:var(--fail);stroke-width:1.8}}
svg .tl.unit{{font-family:var(--sans);font-weight:600;fill:var(--ink)}}
svg .tl,svg .cap,svg .capn,svg .across{{pointer-events:none}}
svg .tl{{font-family:var(--mono);fill:var(--muted)}}
svg .tl.dir{{font-family:var(--sans);fill:var(--ink);font-weight:600}}
svg .across{{font:600 10px var(--sans);letter-spacing:.08em;fill:var(--muted)}}
svg .dot{{stroke:var(--bg);stroke-width:1.5}}
svg .dot.high{{fill:var(--high)}}svg .dot.mid{{fill:var(--mid)}}svg .dot.low{{fill:var(--low)}}
svg .dot.ring{{fill:var(--bg);stroke-width:2}}
svg .dot.ring.high{{stroke:var(--high)}}svg .dot.ring.mid{{stroke:var(--mid)}}svg .dot.ring.low{{stroke:var(--low)}}
svg .dn{{font-weight:600;font-family:var(--sans);fill:#fff;pointer-events:none;font-variant-numeric:tabular-nums}}
svg .dn.ring.high{{fill:var(--high)}}svg .dn.ring.mid{{fill:var(--mid)}}svg .dn.ring.low{{fill:var(--low)}}
svg .hit{{fill:transparent}}
svg a{{cursor:pointer}}
svg .hl{{fill:none;stroke:var(--ink);stroke-width:2;pointer-events:none}}
body.history .wrap{{padding-bottom:170px}}
.dock{{position:fixed;left:0;right:0;bottom:0;z-index:5;background:var(--bg);border-top:1px solid var(--rule);
padding-block:10px calc(6px + env(safe-area-inset-bottom,0px));padding-left:{SIDE};padding-right:{SIDE_R}}}
.dock .row{{display:flex;align-items:center;gap:14px;min-width:0}}
.play{{flex:none;width:38px;height:38px;border-radius:50%;border:0;background:var(--ink);color:var(--bg);cursor:pointer;display:grid;place-items:center}}
.play svg{{width:14px;height:14px;fill:currentColor}}
.at{{flex:1 1 auto;min-width:0;overflow:hidden;display:flex;gap:10px;align-items:baseline;font-size:13px;color:var(--muted);white-space:nowrap}}
.at a,.at time{{flex:none}}
.at a{{font-family:var(--mono);color:var(--accent);text-decoration:none}}
.at a:hover{{text-decoration:underline}}
.at .subj{{color:var(--ink);overflow:hidden;text-overflow:ellipsis;min-width:0}}
.pos{{flex:none;font-size:13px;color:var(--ink2);font-variant-numeric:tabular-nums}}
.dock .sub{{gap:18px;font-size:12px;color:var(--muted);margin-top:2px}}
.sub .rng{{font-variant-numeric:tabular-nums;color:var(--ink2)}}
.sub .hint{{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}}
.sub .opts{{flex:none;display:flex;gap:16px;align-items:center}}
.sub select{{border:1px solid var(--rule);border-radius:6px;background:var(--bg);padding:2px 6px;cursor:pointer;font-size:12px}}
.sub button{{border:0;background:none;color:var(--accent);cursor:pointer;padding:0;font-size:12px}}
.sub button:disabled{{color:var(--muted);cursor:default}}
svg#tl{{display:block;width:100%;height:68px;margin-top:6px;touch-action:none;user-select:none;-webkit-user-select:none;cursor:ew-resize}}
#tl .area{{fill:var(--cell)}}#tl .line{{fill:none;stroke:var(--ink2);stroke-width:1;stroke-opacity:.6}}
#tl .veil{{fill:var(--veil)}}
#tl .grip{{fill:var(--ink);cursor:ew-resize}}#tl .gripline{{stroke:var(--bg);stroke-width:1}}
#tl .tick{{stroke:var(--rule)}}#tl .tt{{font:11px var(--sans);fill:var(--muted);font-variant-numeric:tabular-nums}}
#tl .tt{{text-anchor:middle}}#tl .tt.first{{text-anchor:start}}#tl .tt.now{{text-anchor:end;fill:var(--ink);font-weight:600}}
#tl .head{{stroke:var(--accent);stroke-width:1.5}}#tl .knob{{fill:var(--accent);stroke:var(--bg);stroke-width:2;cursor:grab}}
#tl .im{{stroke:var(--bg);stroke-width:.8}}#tl .im.high{{fill:var(--high)}}#tl .im.mid{{fill:var(--mid)}}#tl .im.low{{fill:var(--low)}}
#tl .im.ring{{fill:var(--bg);stroke-width:1.3}}#tl .im.ring.high{{stroke:var(--high)}}#tl .im.ring.mid{{stroke:var(--mid)}}#tl .im.ring.low{{stroke:var(--low)}}
#tip{{position:absolute;z-index:20;pointer-events:none;background:var(--bg);color:var(--ink);border:1px solid var(--rule);border-radius:8px;
padding:10px 12px;font:12.5px/1.4 var(--sans);width:max-content;max-width:min(340px,86vw);box-shadow:0 8px 28px rgba(16,18,24,.16)}}
#tip .tc-h{{font-weight:600;font-size:13.5px;display:flex;gap:7px;align-items:center;overflow-wrap:anywhere}}
#tip .tc-h i{{flex:none;width:9px;height:9px;border-radius:2px}}
#tip .tc-s{{font-family:var(--mono);font-size:11px;color:var(--muted);margin-top:1px;overflow-wrap:anywhere}}
#tip dl{{display:grid;grid-template-columns:auto 1fr;gap:3px 14px;margin:8px 0 0;font-variant-numeric:tabular-nums}}
#tip dt{{color:var(--muted)}}#tip dd{{margin:0;overflow-wrap:anywhere}}
#tip .tc-t{{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}}
#tip .tag{{font-size:11px;padding:1px 7px;border-radius:999px;border:1px solid var(--rule);color:var(--ink2)}}
#tip .tag.bad,#tip .tag.high{{border-color:var(--fail);color:var(--fail)}}#tip .tag.mid{{border-color:var(--mid);color:var(--mid)}}
#tip .tag.link{{border-color:var(--accent);color:var(--accent)}}
#tip .tc-l{{margin-top:8px;padding-top:7px;border-top:1px solid var(--rule);font-size:11.5px;color:var(--ink2);overflow-wrap:anywhere}}
.pages{{display:inline-flex;height:30px;border:1px solid var(--rule);border-radius:7px;overflow:hidden}}
.pages a{{display:inline-flex;align-items:center;padding:0 13px;color:var(--ink2);text-decoration:none;font-size:13px}}
.pages a+a{{border-left:1px solid var(--rule)}}
.pages a[aria-current="page"]{{background:var(--ink);color:var(--bg)}}
.sub .exit{{border:1px solid var(--rule)!important;border-radius:6px;padding:2px 10px!important;color:var(--ink)!important}}
.sub .rng{{white-space:nowrap}}
@media (max-width:720px){{.top{{position:static}}.mast{{align-items:flex-start;flex-direction:column}}.figs{{width:100%}}
.fig{{flex:1 1 0}}.grp.end{{margin-left:0}}.sub .hint{{flex:1 1 0;visibility:hidden}}.at time{{display:none}}.legend{{font-size:11px}}}}
"""


@dataclass(frozen=True)
class Meta:
    repo: str  # owner/name
    sha: str
    generated: datetime
    sites: tuple[str, ...] = field(default_factory=tuple)  # the owner's repos that publish a code map (the repo menu)
    site_base: str = ""  # where the sites live: "" = each on the owner's GitHub Pages; else a prefix ("../" for one host serving them side by side)


def _asset(name: str) -> str:
    return resources.files("codemap").joinpath("page", name).read_text(encoding="utf-8")


def json_for_script(data: dict) -> str:
    """JSON inside <script type="application/json">: `</` escaped so no string can end the element."""
    return json.dumps(data, separators=(",", ":"), ensure_ascii=False).replace("</", "<\\/")


def _menu(meta: Meta) -> str:
    owner, _, name = meta.repo.partition("/")
    names = sorted(set(meta.sites) | {name})
    base = meta.site_base or f"https://{owner.lower()}.github.io/"
    opts = "".join(f'<option value="{escape(base + n, quote=True)}/"'
                   f'{" selected" if n == name else ""}>{escape(n)}</option>' for n in names)
    return f'<select id="repo" aria-label="Repository" onchange="location.href=this.value">{opts}</select>'


def nav(current: str) -> str:
    """The pages' switch: the map (index.html), the issue timeline (issues.html) and the test files (tests.html)."""
    links = (("./", "Map", "map"), ("issues.html", "Issues", "issues"), ("tests.html", "Tests", "tests"))
    return (
        '<nav class="pages" aria-label="Page">'
        + "".join(
            f'<a href="{href}"{" aria-current=page" if key == current else ""}>{label}</a>'
            for href, label, key in links
        )
        + "</nav>"
    )


PLAY_ICON = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.5v11l9.5-5.5z"/></svg>'


def render(data: dict, meta: Meta) -> str:
    """`data`: paths, commits [[time, sha, subject, [path index, delta, ...]]], zones, issues, repoLayer, commitUrl. The page lays the
    map out itself (core.js) at whatever commit the playhead is on. Test results belong to the tests page (testmap.py)."""
    page = {k: v for k, v in data.items() if k not in ("tests", "testFiles")}
    page.update(repo=meta.repo, built={"sha": meta.sha, "at": meta.generated.isoformat()})
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Codemap · {escape(meta.repo.partition("/")[2] or meta.repo)}</title>
<style>{CSS}</style></head>
<body>
<header class="top">
<div class="mast">
<div class="brand"><h1>Codemap</h1>{_menu(meta)}</div>
<div class="figs" id="stats"></div>
</div>
<div class="bar">
{nav("map")}
<div class="grp"><span class="label">Layer</span>
<span class="seg" role="group" aria-label="Map layer"><button type="button" id="layer-activity" aria-pressed="true">Activity</button><button type="button" id="layer-repo" aria-pressed="false">Repo</button><button type="button" id="layer-owners" aria-pressed="false">Owners</button></span>
<button type="button" class="hbtn" id="history" aria-pressed="false"><svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.6"/><path d="M7 3.8V7l2.2 1.6"/></svg>History</button></div>
<div class="grp end"><span class="label">Display</span>
<label class="opt"><input type="checkbox" id="done"> Completed issues</label>
<label class="opt">Dot size <input type="range" id="dot" min="0.5" max="2.5" step="0.1" aria-label="Dot size"></label>
<span class="seg zoom" role="group" aria-label="Zoom (keys − + 0)"><button type="button" id="zoom-out" aria-label="Zoom out">−</button><button type="button" id="zoom-fit" title="Fit the whole map in the window (0)">Fit</button><button type="button" id="zoom-in" aria-label="Zoom in">+</button></span></div>
</div>
<p class="legend" id="legend"></p>
</header>
<main class="wrap"><svg class="arch" id="map" role="img" aria-label="Code map of {escape(meta.repo, quote=True)} at the playhead: zones in flow
order, folders and files as tiles sized by lines of code, one numbered dot per issue"></svg></main>
<footer class="dock" id="dock" hidden>
<div class="row">
<button type="button" class="play" id="play" aria-label="Play">{PLAY_ICON}</button>
<div class="at" id="at"></div>
<span class="pos" id="pos"></span>
</div>
<svg id="tl" role="slider" aria-label="How far back: drag on the scale (commits ago, log) to set where the replay starts; it always ends now. Drag the blue knob to move through it"
aria-valuemin="2" aria-valuemax="{len(data.get('commits', []))}" tabindex="0"></svg>
<div class="row sub"><span class="rng" id="rng"></span><span class="hint">Drag the scale to choose how far back · drag the knob to scrub · space plays · ← → step · Esc leaves</span>
<span class="opts"><select id="scale" aria-label="Scale of the timeline"><option value="log">Log scale</option><option value="linear">Linear scale</option></select>
<select id="speed" aria-label="Playback speed"><option value="10">10 commits/s</option><option value="30">30 commits/s</option>
<option value="100">100 commits/s</option><option value="300">300 commits/s</option></select>
<button type="button" class="exit" id="exit">Back to now</button></span></div>
</footer>
<div id="tip" hidden></div>
<script type="application/json" id="codemap-data">{json_for_script(page)}</script>
<script>{_asset("core.js")}</script>
<script>{_asset("ui.js")}</script>
</body></html>
"""
