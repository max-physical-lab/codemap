// Pure layout and replay functions (no DOM). The page and the node tests both load this file; it sets globalThis.codemapCore.
"use strict";
(function () {
  const WIDTH = 1200, MARGIN = 16, BAND_GAP = 26, CAP_H = 26, MIN_BAND = 150, BANDS_TOTAL = 1000, HEAD = 17;

  // ---- replay: line counts at a commit, moved forward or back by the commits' deltas ----
  function makeState(nPaths) {
    return { lines: new Int32Array(nPaths), k: -1 };
  }
  function seek(state, commits, k) {
    while (state.k < k) {
      const d = commits[++state.k][3];
      for (let j = 0; j < d.length; j += 2) state.lines[d[j]] += d[j + 1];
    }
    while (state.k > k) {
      const d = commits[state.k--][3];
      for (let j = 0; j < d.length; j += 2) state.lines[d[j]] -= d[j + 1];
    }
    return state;
  }
  function linesMap(paths, lines) {
    const m = new Map();
    for (let i = 0; i < paths.length; i++) if (lines[i] > 0) m.set(paths[i], lines[i]);
    return m;
  }

  // ---- tree: a zone path's subtree down to its files; a directory with one directory child is one tile (a/b/c) ----
  const under = (p, top) => p === top || top === "" || p.startsWith(top + "/");
  function node(path, name) { return { path, top: path, name, kids: new Map(), own: 0, size: 0 }; }
  function tree(lines, top, exclude) {
    const root = node(top, top.split("/").pop());
    if (lines.has(top)) { root.own = lines.get(top); return sized(root); }
    const prefix = top ? top + "/" : "";
    for (const [f, n] of lines) {
      if (!f.startsWith(prefix) || exclude.some((x) => under(f, x))) continue;
      const parts = f.slice(prefix.length).split("/");
      let cur = root;
      for (const p of parts.slice(0, -1)) {
        if (!cur.kids.has(p)) cur.kids.set(p, node(cur.path ? cur.path + "/" + p : p, p));
        cur = cur.kids.get(p);
      }
      const leaf = parts[parts.length - 1];
      if (!cur.kids.has(leaf)) cur.kids.set(leaf, node(f, leaf));
      cur.kids.get(leaf).own += n;
    }
    return sized(root);
  }
  function sized(n) { n.size = n.own; for (const k of n.kids.values()) n.size += sized(k).size; return n; }
  function collapse(n) {
    while (n.kids.size === 1 && n.own === 0) {
      const k = n.kids.values().next().value;
      if (k.kids.size === 0) break;
      n.path = k.path; n.name = n.name + "/" + k.name; n.kids = k.kids;
    }
    for (const k of n.kids.values()) collapse(k);
    return n;
  }

  // ---- squarified treemap (Bruls et al.; the algorithm of the `squarify` package) ----
  function strip(sizes, x, y, dx, dy) {
    const area = sizes.reduce((a, b) => a + b, 0), out = [];
    if (dx >= dy) { const w = area / dy; for (const s of sizes) { out.push({ x, y, dx: w, dy: s / w }); y += s / w; } }
    else { const h = area / dx; for (const s of sizes) { out.push({ x, y, dx: s / h, dy: h }); x += s / h; } }
    return out;
  }
  function worst(sizes, x, y, dx, dy) {
    let m = 0;
    for (const r of strip(sizes, x, y, dx, dy)) m = Math.max(m, r.dx / r.dy, r.dy / r.dx);
    return m;
  }
  function squarify(values, x, y, dx, dy) {
    const total = values.reduce((a, b) => a + b, 0);
    let sizes = values.map((v) => (v * dx * dy) / total);
    const out = [];
    while (sizes.length) {
      let i = 1;
      while (i < sizes.length && worst(sizes.slice(0, i), x, y, dx, dy) >= worst(sizes.slice(0, i + 1), x, y, dx, dy)) i++;
      const cur = sizes.slice(0, i);
      out.push(...strip(cur, x, y, dx, dy));
      const area = cur.reduce((a, b) => a + b, 0);
      if (dx >= dy) { const w = area / dy; x += w; dx -= w; } else { const h = area / dx; y += h; dy -= h; }
      sizes = sizes.slice(i);
    }
    return out;
  }

  // ---- layout: zones as full-width bands in flow order, tiles nested inside, area = lines ----
  // `rank` (top path -> lines) fixes the order of siblings, so a replay keeps tiles in place while their sizes change.
  function place(nodes, rect, depth, out, rank) {
    const [x, y, w, h] = rect;
    const key = (n) => (rank && rank.has(n.top) ? rank.get(n.top) : n.size);
    nodes = nodes.filter((n) => n.size > 0).sort((a, b) => key(b) - key(a) || (a.top < b.top ? -1 : 1));
    if (!nodes.length || w <= 0 || h <= 0) return;
    const rects = squarify(nodes.map((n) => n.size), x, y, w, h);
    nodes.forEach((n, i) => {
      const r = rects[i], dir = n.kids.size > 0, pad = dir ? 1.5 : 0.6;
      const tx = r.x + pad, ty = r.y + pad, tw = Math.max(r.dx - 2 * pad, 0), th = Math.max(r.dy - 2 * pad, 0);
      if (tw <= 0 || th <= 0) return; // too small to draw: no tile, no hover target, no dot target
      out.push({ path: n.path, top: n.top, name: n.name, depth, x: tx, y: ty, w: tw, h: th, lines: n.size, dir });
      if (dir) {
        const head = th > 40 && tw > 40 ? HEAD : 3;
        place([...n.kids.values()], [tx + 2, ty + head, tw - 4, th - head - 2], depth + 1, out, rank);
      }
    });
  }
  function groups(lines, zones) {
    if (!zones.length) return [{ zone: null, nodes: [...tree(lines, "", []).kids.values()].map(collapse) }];
    return zones.map((z) => ({
      zone: z,
      nodes: z.paths.map((t) => collapse(tree(lines, t, z.exclude || []))).filter((n) => n.size > 0),
    }));
  }
  function rankOf(lines, zones) {
    const rank = new Map();
    const walk = (n) => { rank.set(n.top, n.size); for (const k of n.kids.values()) walk(k); };
    for (const g of groups(lines, zones)) g.nodes.forEach(walk);
    return rank;
  }
  function layout(lines, zones, rank) {
    const gs = groups(lines, zones);
    const totals = gs.map((g) => g.nodes.reduce((a, n) => a + n.size, 0));
    const grand = totals.reduce((a, b) => a + b, 0) || 1;
    const spare = Math.max(BANDS_TOTAL - gs.length * MIN_BAND, 0);
    const bands = [], tiles = [];
    let y = MARGIN;
    gs.forEach((g, i) => {
      const h = MIN_BAND + (spare * totals[i]) / grand, cap = g.zone ? CAP_H : 6;
      bands.push({ zone: g.zone, x: MARGIN, y, w: WIDTH - 2 * MARGIN, h, lines: totals[i] });
      place(g.nodes, [MARGIN + 8, y + cap, WIDTH - 2 * MARGIN - 16, h - cap - 8], 1, tiles, rank);
      y += h + BAND_GAP;
    });
    return { width: WIDTH, height: gs.length ? y - BAND_GAP + MARGIN : 2 * MARGIN, bands, tiles };
  }

  // ---- where an issue's dot goes: the innermost tile holding every path it names, else its zone, else the top row ----
  // A tile stands for the directory it was before collapsing (`top`): the collapsed tile o/deep/inner holds o/deep.
  const holds = (t, p) => under(p, t.top);
  function zoneOf(zones, p) {
    let best = null, len = -1;
    for (const z of zones) for (const t of z.paths) {
      if (under(p, t) && !(z.exclude || []).some((x) => under(p, x)) && t.length > len) { best = z; len = t.length; }
    }
    return best;
  }
  function target(lay, zones, paths) {
    if (!paths.length) return null;
    let best = null;
    for (const t of lay.tiles) if (paths.every((p) => holds(t, p)) && (!best || t.depth > best.depth)) best = t;
    if (best) return { kind: "tile", box: best };
    const zs = new Set(paths.map((p) => zoneOf(zones, p)));
    if (zs.size === 1) {
      const z = [...zs][0];
      const band = z && lay.bands.find((b) => b.zone === z);
      if (band) return { kind: "band", box: band };
    }
    return null;
  }
  // The innermost box from `box` outward (its parent tiles, then its band) that holds n dots `step` apart inside its edges.
  function fits(b, n, step) {
    const per = Math.floor((b.w - 14 * step / 21) / step);
    return per >= 1 && b.h >= 11 * step / 21 + Math.ceil(n / per) * step - step / 2;
  }
  function dotBox(lay, box, n, step) {
    if (fits(box, n, step)) return box;
    if (box.top === undefined) return box; // a band
    const outer = lay.tiles.filter((t) => t !== box && under(box.top, t.top)).sort((a, b) => b.depth - a.depth);
    for (const t of outer) if (fits(t, n, step)) return t;
    const band = lay.bands.find((b) => box.y >= b.y && box.y <= b.y + b.h);
    return band || box;
  }

  // ---- issues at a moment: open ones filled; with `done`, ones completed inside the range stay as rings ----
  function issuesAt(issues, t, from, done) {
    const out = [];
    for (const i of issues) {
      if (i.o > t) continue;
      if (i.c == null || i.c > t) out.push({ issue: i, state: "open" });
      else if (done && i.d && i.c >= from) out.push({ issue: i, state: "done" });
    }
    return out;
  }

  // ---- activity: which commits touched each file, and how long ago the last touch was at a commit ----
  function touchIndex(nPaths, commits) {
    const lists = Array.from({ length: nPaths }, () => []);
    commits.forEach((c, k) => { const d = c[3]; for (let j = 0; j < d.length; j += 2) lists[d[j]].push(k); });
    return lists;
  }
  function lastTouch(list, k) {
    let lo = 0, hi = list.length - 1, best = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (list[mid] <= k) { best = list[mid]; lo = mid + 1; } else hi = mid - 1; }
    return best;
  }
  function totals(commits) {
    const out = new Float64Array(commits.length);
    let sum = 0;
    commits.forEach((c, k) => { const d = c[3]; for (let j = 1; j < d.length; j += 2) sum += d[j]; out[k] = sum; });
    return out;
  }
  // Glow of a file last touched `age` commits ago: 1 at the touch, fading with time constant tau (commits).
  const heat = (age, tau) => (age < 0 ? 0 : Math.exp(-age / tau));

  globalThis.codemapCore = { zoneOf, touchIndex, lastTouch, totals, heat, makeState, seek, linesMap, tree, collapse, squarify, layout, rankOf, target, dotBox, fits, issuesAt, under };
})();
