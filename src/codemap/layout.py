"""Treemap layout: zones are full-width bands in flow order; inside each band the directories nest down to files, area = lines."""

from __future__ import annotations

from dataclasses import dataclass, field

import squarify

from .config import Config, Zone
from .scan import Scan

WIDTH = 1200.0
MARGIN = 16.0
BAND_GAP = 26.0  # room for the flow arrow between zones
CAP_H = 26.0  # a band's caption strip
MIN_BAND = 150.0  # every band is at least this tall
BANDS_TOTAL = 1000.0  # the rest is shared by zones in proportion to their lines
HEAD = 17.0  # a directory tile's label strip


@dataclass
class Node:
    path: str
    name: str
    kids: dict[str, "Node"] = field(default_factory=dict)
    own: int = 0

    @property
    def size(self) -> int:
        return self.own + sum(k.size for k in self.kids.values())


@dataclass(frozen=True)
class Tile:
    path: str
    name: str
    depth: int
    x: float
    y: float
    w: float
    h: float
    lines: int
    is_dir: bool


@dataclass(frozen=True)
class Band:
    zone: Zone | None
    x: float
    y: float
    w: float
    h: float
    lines: int


@dataclass
class Layout:
    width: float
    height: float
    bands: list[Band]
    tiles: list[Tile]
    warnings: list[str]

    def zone_of(self, path: str) -> Zone | None:
        best: tuple[Zone, str] | None = None
        for b in self.bands:
            z = b.zone
            if z is None:
                continue
            for top in z.paths:
                if _under(path, top) and not any(_under(path, x) for x in z.exclude):
                    if best is None or len(top) > len(best[1]):
                        best = (z, top)
        return best[0] if best else None

    def chain(self, path: str) -> list[str]:
        """Keys of the tiles holding `path`, outermost first, zone key in front. Empty when the path has no tile."""
        inside = sorted((t for t in self.tiles if _under(path, t.path)), key=lambda t: t.depth)
        if not inside:
            return []
        zone = self.zone_of(path)
        return ([f"zone:{zone.id}"] if zone else []) + [t.path for t in inside]


def _under(path: str, top: str) -> bool:
    return path == top or (top == "" or path.startswith(top + "/"))


def _tree(lines: dict[str, int], top: str, exclude: tuple[str, ...]) -> Node:
    """`top`'s subtree down to its code files; a file is a leaf tile."""
    root = Node(top, top.rsplit("/", 1)[-1])
    if top in lines:
        root.own = lines[top]
        return root
    prefix = top + "/" if top else ""
    for f, n in lines.items():
        if not f.startswith(prefix) or any(_under(f, x) for x in exclude):
            continue
        parts = f[len(prefix):].split("/")
        node = root
        for p in parts[:-1]:
            node = node.kids.setdefault(p, Node(f"{node.path}/{p}" if node.path else p, p))
        node.kids.setdefault(parts[-1], Node(f, parts[-1])).own += n
    return root


def _collapse(n: Node) -> Node:
    """A directory whose only child is a directory is shown as one tile: a/b/c."""
    while len(n.kids) == 1 and n.own == 0:
        (k,) = n.kids.values()
        if not k.kids:
            break
        n.path, n.name, n.kids = k.path, f"{n.name}/{k.name}", k.kids
    for k in n.kids.values():
        _collapse(k)
    return n


def _place(nodes: list[Node], rect: tuple[float, float, float, float], depth: int, out: list[Tile]) -> None:
    x, y, w, h = rect
    nodes = sorted((n for n in nodes if n.size > 0), key=lambda n: -n.size)
    if not nodes or w <= 0 or h <= 0:
        return
    rects = squarify.squarify(squarify.normalize_sizes([n.size for n in nodes], w, h), x, y, w, h)
    for n, r in zip(nodes, rects):
        pad = 1.5 if n.kids else 0.6
        tx, ty = r["x"] + pad, r["y"] + pad
        tw, th = max(r["dx"] - 2 * pad, 0.0), max(r["dy"] - 2 * pad, 0.0)
        out.append(Tile(n.path, n.name, depth, tx, ty, tw, th, n.size, bool(n.kids)))
        if n.kids:
            head = HEAD if th > 40 and tw > 40 else 3.0
            _place(list(n.kids.values()), (tx + 2, ty + head, tw - 4, th - head - 2), depth + 1, out)


def layout(scan: Scan, cfg: Config) -> Layout:
    warnings: list[str] = []
    groups: list[tuple[Zone | None, list[Node]]] = []
    if cfg.zones:
        for z in cfg.zones:
            nodes = []
            for top in z.paths:
                if not any(_under(f, top) for f in scan.tracked):
                    warnings.append(f"zone {z.id}: {top!r} is not tracked in this repo")
                    continue
                n = _collapse(_tree(scan.lines, top, z.exclude))
                if n.size:
                    nodes.append(n)
            groups.append((z, nodes))
    else:
        root = _tree(scan.lines, "", ())
        groups.append((None, [_collapse(k) for k in root.kids.values()]))

    totals = [sum(n.size for n in nodes) for _, nodes in groups]
    grand = sum(totals) or 1
    count = len(groups)
    spare = max(BANDS_TOTAL - count * MIN_BAND, 0.0)
    bands, tiles = [], []
    y = MARGIN
    for (zone, nodes), lines in zip(groups, totals):
        h = MIN_BAND + spare * lines / grand
        cap = CAP_H if zone else 6.0
        bands.append(Band(zone, MARGIN, y, WIDTH - 2 * MARGIN, h, lines))
        _place(nodes, (MARGIN + 8, y + cap, WIDTH - 2 * MARGIN - 16, h - cap - 8), 1, tiles)
        y += h + BAND_GAP
    height = y - BAND_GAP + MARGIN if groups else 2 * MARGIN
    return Layout(WIDTH, height, bands, tiles, warnings)
