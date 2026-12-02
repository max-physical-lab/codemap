"""One self-contained HTML page: inline SVG treemap, dots for open issues, no external requests."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime
from html import escape

from .layout import Layout
from .place import ROOT

DOT_R = 9.5
DOT_STEP = 21.0
ROW_H = 22.0
SEVERITIES = ("high", "mid", "low")


@dataclass(frozen=True)
class Dot:
    number: int
    title: str
    url: str
    severity: str
    where: str | None  # tile key, ROOT, or None (unplaced -> whole map)


@dataclass(frozen=True)
class Meta:
    repo: str
    sha: str
    generated: datetime


CSS = """
:root{--bg:#fbfbfc;--fg:#1d1f23;--muted:#6b7280;--line:#c9ced6;--panel:#ffffff;--tip-bg:#111827;--tip-fg:#f9fafb;--hl:#2563eb;
--high:#d1242f;--mid:#bf8700;--low:#57606a;--z0:#eef4ff;--z1:#f1faf3;--z2:#fff7ec;--z3:#f7f0fb;--z4:#eefaf9;--z5:#fdf2f5}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0d1117;--fg:#e6edf3;--muted:#8b949e;--line:#30363d;
--panel:#161b22;--tip-bg:#e6edf3;--tip-fg:#0d1117;--hl:#58a6ff;--high:#ff7b72;--mid:#e3b341;--low:#8b949e;--z0:#131d2e;--z1:#122318;
--z2:#2a200f;--z3:#24172d;--z4:#102a28;--z5:#2c1520;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#0d1117;--fg:#e6edf3;--muted:#8b949e;--line:#30363d;--panel:#161b22;--tip-bg:#e6edf3;--tip-fg:#0d1117;--hl:#58a6ff;
--high:#ff7b72;--mid:#e3b341;--low:#8b949e;--z0:#131d2e;--z1:#122318;--z2:#2a200f;--z3:#24172d;--z4:#102a28;--z5:#2c1520;color-scheme:dark}
body{margin:0;background:var(--bg);color:var(--fg);font:14px system-ui,-apple-system,sans-serif}
header{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;padding:10px 16px;font-size:13px;color:var(--muted)}
header strong{color:var(--fg)}
.key{margin-left:auto;display:flex;gap:10px}
.key i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:4px;vertical-align:middle}
.wrap{overflow:auto;padding:0 8px 16px;-webkit-overflow-scrolling:touch}
svg.arch{display:block;width:100%;min-width:720px;height:auto}
svg .frame{fill:none;stroke:var(--line);stroke-dasharray:4 4}
svg .zone{stroke:var(--line);stroke-width:.8}
svg .z0{fill:var(--z0)}svg .z1{fill:var(--z1)}svg .z2{fill:var(--z2)}svg .z3{fill:var(--z3)}svg .z4{fill:var(--z4)}svg .z5{fill:var(--z5)}
svg .tile{stroke-width:.8}
svg .tile.dir{fill:transparent;stroke:var(--muted);stroke-opacity:.5}
svg .tile.mod{fill:var(--panel);stroke:var(--line)}
svg .tl,svg .cap{pointer-events:none}
svg .tl{font-family:ui-monospace,Menlo,monospace;fill:var(--muted)}
svg .tl.dir{fill:var(--fg);font-weight:600}
svg .cap{font-size:12px;font-weight:600;fill:var(--fg)}
svg .dot{stroke:var(--bg);stroke-width:1.5}
svg .dot.high{fill:var(--high)}svg .dot.mid{fill:var(--mid)}svg .dot.low{fill:var(--low)}
svg .dn{font:600 9px system-ui,sans-serif;fill:#fff;pointer-events:none}
svg .hit{fill:transparent}
svg a{cursor:pointer}
svg .hl{fill:var(--hl);fill-opacity:.14;stroke:var(--hl);stroke-width:2.5;pointer-events:none}
#tip{position:absolute;pointer-events:none;background:var(--tip-bg);color:var(--tip-fg);padding:4px 8px;border-radius:4px;
font:12px ui-monospace,Menlo,monospace;max-width:70vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
"""

JS = """
(function(){
var svg=document.querySelector('svg.arch'),tip=document.getElementById('tip');
function place(e){tip.style.left=(e.pageX+12)+'px';tip.style.top=(e.pageY+12)+'px';}
var hl=document.createElementNS('http://www.w3.org/2000/svg','rect');hl.setAttribute('class','hl');
function mark(el){if(el.tagName!=='rect'){hl.remove();return;}['x','y','width','height','rx'].forEach(function(a){hl.setAttribute(a,el.getAttribute(a)||0);});el.parentNode.appendChild(hl);}
function hide(){tip.hidden=true;hl.remove();}
function show(el,e){tip.textContent=el.getAttribute('data-tip');tip.hidden=false;place(e);mark(el);}
svg.addEventListener('pointerover',function(e){if(e.pointerType!=='mouse')return;var el=e.target.closest('[data-tip]');if(el)show(el,e);else hide();});
svg.addEventListener('pointermove',function(e){if(e.pointerType==='mouse'&&!tip.hidden)place(e);});
svg.addEventListener('pointerout',function(e){if(e.pointerType==='mouse'&&!svg.contains(e.relatedTarget))hide();});
svg.addEventListener('pointerdown',function(e){
  if(e.pointerType==='mouse')return;
  var el=e.target.closest('[data-tip]');
  if(el&&!el.closest('a')){show(el,e);}else{hide();}
});
document.addEventListener('pointerdown',function(e){if(!svg.contains(e.target))hide();});
})();
"""


def _sev(s: str) -> str:
    return s if s in SEVERITIES else "low"


def _dot(d: Dot, cx: float, cy: float) -> str:
    tip = escape(f"#{d.number} · {d.title}", quote=True)
    return (f'<a href="{escape(d.url, quote=True)}" target="_blank" rel="noopener" data-tip="{tip}">'
            f'<circle class="hit" cx="{cx:.1f}" cy="{cy:.1f}" r="13"/>'
            f'<circle class="dot {_sev(d.severity)}" cx="{cx:.1f}" cy="{cy:.1f}" r="{DOT_R}"/>'
            f'<text class="dn" x="{cx:.1f}" y="{cy + 3.2:.1f}" text-anchor="middle">{d.number}</text></a>')


def _corner_dots(dots: list[Dot], x: float, y: float, w: float) -> list[str]:
    per = max(int((w - 14) // DOT_STEP), 1)
    out = []
    for j, d in enumerate(dots):
        out.append(_dot(d, x + w - 12 - (j % per) * DOT_STEP, y + 11 + (j // per) * DOT_STEP))
    return out


def render(layout: Layout, dots: list[Dot], meta: Meta) -> str:
    known = {t.path for t in layout.tiles} | {f"zone:{b.zone.id}" for b in layout.bands if b.zone}
    by: dict[str, list[Dot]] = {}
    for d in sorted(dots, key=lambda d: d.number):
        key = d.where if d.where in known else ROOT  # unplaced or unknown -> whole-map band
        by.setdefault(key, []).append(d)

    root_dots = by.get(ROOT, [])
    per_row = max(int((layout.width - 40) // ROW_H), 1)
    rows = max(math.ceil(len(root_dots) / per_row), 1)
    head = 16 + ROW_H * rows
    total_h = head + layout.height + 8
    W = layout.width

    parts = [f'<rect class="frame" x="4" y="4" width="{W - 8}" height="{total_h - 8}" rx="18"/>']
    parts.append(f'<g transform="translate(0,{head:.1f})">')
    tiles_by_key = {}
    for t in layout.tiles:
        tiles_by_key.setdefault(t.path, t)
    for k, b in enumerate(layout.bands):
        name = escape(b.zone.caption) if b.zone else ""
        tip = escape(f"{b.zone.caption if b.zone else meta.repo} · {b.lines:,} lines", quote=True)
        parts.append(f'<rect class="zone z{k % 6}" x="{b.x}" y="{b.y:.1f}" width="{b.w}" height="{b.h:.1f}" rx="12" data-tip="{tip}"/>')
        if name:
            parts.append(f'<text class="cap" x="{b.x + 12}" y="{b.y + 18:.1f}">{name}</text>')
        if k + 1 < len(layout.bands):
            nxt = layout.bands[k + 1]
            cx = b.x + b.w / 2
            y1, y2 = b.y + b.h + 3, nxt.y - 3
            parts.append(f'<path d="M{cx:.1f},{y1:.1f} L{cx:.1f},{y2:.1f}" stroke="var(--muted)" stroke-width="1.5" '
                         f'marker-end="url(#ah)"/>')
    parts.insert(0, '<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">'
                    '<path d="M0,0 L10,5 L0,10 z" fill="var(--muted)"/></marker></defs>')

    for t in layout.tiles:
        kind = "dir" if t.is_dir else "mod"
        tip = escape(f"{t.path}{'/' if t.is_dir else ''} · {t.lines:,} lines", quote=True)
        parts.append(f'<rect class="tile {kind} d{min(t.depth, 3)}" x="{t.x:.1f}" y="{t.y:.1f}" width="{t.w:.1f}" '
                     f'height="{t.h:.1f}" rx="{3 if t.is_dir else 1}" data-tip="{tip}"/>')
        fs = 11 if t.is_dir and t.depth == 1 else 9
        if t.w > len(t.name) * fs * 0.6 + 6 and t.h > fs + 4:
            parts.append(f'<text class="tl {kind}" x="{t.x + 3:.1f}" y="{t.y + fs + 1:.1f}" style="font-size:{fs}px">'
                         f'{escape(t.name)}</text>')
    for key, items in by.items():
        if key == ROOT:
            continue
        if key in tiles_by_key:
            box = tiles_by_key[key]
            x, y, w = box.x, box.y, box.w
        else:
            band = next(b for b in layout.bands if b.zone and f"zone:{b.zone.id}" == key)
            x, y, w = band.x, band.y, band.w
        parts.extend(_corner_dots(items, x, y, w))
    parts.append("</g>")
    for j, d in enumerate(root_dots):
        r, c = divmod(j, per_row)
        parts.append(_dot(d, 28 + c * ROW_H, 19 + r * ROW_H))

    svg = (f'<svg class="arch" viewBox="0 0 {W:.0f} {total_h:.0f}" role="img" '
           f'aria-label="Code map of {escape(meta.repo, quote=True)}: zones as bands, directories as tiles sized by lines, '
           f'one numbered dot per open issue">' + "".join(parts) + "</svg>")
    key = "".join(f'<span><i class="{s}" style="background:var(--{s})"></i>{s}</span>' for s in SEVERITIES)
    when = meta.generated.strftime("%Y-%m-%d %H:%M UTC")
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(meta.repo)} code map</title>
<style>{CSS}</style></head>
<body>
<header><strong>{escape(meta.repo)}</strong><span>{escape(meta.sha)}</span><time datetime="{meta.generated.isoformat()}">{when}</time>
<span class="key">{key}</span></header>
<div class="wrap">{svg}</div>
<div id="tip" hidden></div>
<script>{JS}</script>
</body></html>
"""
