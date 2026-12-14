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
    if (!zones.length) { const nodes = [...tree(lines, "", []).kids.values()].map(collapse); return nodes.length ? [{ zone: null, nodes }] : []; }  // no files: no band (the pages show their empty state)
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
  // `bandsTotal`: the bands' summed height (default BANDS_TOTAL), so the map can take the window's shape (fitBands).
  function layout(lines, zones, rank, bandsTotal = BANDS_TOTAL) {
    const gs = groups(lines, zones);
    const totals = gs.map((g) => g.nodes.reduce((a, n) => a + n.size, 0));
    const grand = totals.reduce((a, b) => a + b, 0) || 1;
    const spare = Math.max(bandsTotal - gs.length * MIN_BAND, 0);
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

  // The bands' total height that gives a map of `bands` zones the aspect of a w × h box (the page's Fit). Never below every band
  // at its minimum: a window wider than that gets a map narrower than the window instead.
  function fitBands(bands, w, h) {
    const want = (WIDTH * h) / Math.max(w, 1) - 2 * MARGIN - Math.max(bands - 1, 0) * BAND_GAP;
    return Math.max(want, bands * MIN_BAND);
  }

  // ---- owners: the owner of a path is the one whose path holds it most closely (`host/cal` beats `host`); -1 for none ----
  function ownerOf(owners, path) {
    let best = -1, len = -1;
    owners.forEach((o, i) => { for (const p of o.paths) if (p.length > len && under(path, p)) { best = i; len = p.length; } });
    return best;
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
  // ---- dot layout: every dot inside a box on its target's chain, no two closer than one step, each as near its target as it can be
  // items: [{box, id}] (box = a tile or a band from target()). Returns Map id -> {x, y, box}; ids that fit nowhere are absent.
  function chainOf(lay, box) {
    if (box.top === undefined) return [box];
    const up = lay.tiles.filter((t) => t !== box && under(box.top, t.top)).sort((a, b) => b.depth - a.depth);
    const band = lay.bands.find((b) => box.y >= b.y && box.y <= b.y + b.h);
    return [box, ...up, ...(band ? [band] : [])];
  }
  function placeDots(lay, items, r, step) {
    const placed = [], out = new Map(), gap = step * 0.98;
    const free = (x, y) => placed.every((p) => (p.x - x) ** 2 + (p.y - y) ** 2 >= gap * gap);
    // the most constrained first: small targets, then by id
    const order = items.slice().sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h || (a.id < b.id ? -1 : 1));
    for (const it of order) {
      const tx = it.box.x + it.box.w, ty = it.box.y; // aim: the target's top-right corner
      let best = null;
      for (const b of chainOf(lay, it.box)) {
        const isBand = b.top === undefined, top = isBand ? 26 : 1.5;
        const x0 = b.x + b.w - r - 2, y0 = b.y + top + r;
        const cols = Math.floor((b.w - 2 * r - 4) / step) + 1, rows = Math.floor((b.h - top - 2 * r - 2) / step) + 1;
        if (cols < 1 || rows < 1 || b.w < 2 * r + 4) continue;
        for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
          const x = x0 - j * step, y = y0 + i * step;
          if (!free(x, y)) continue;
          const d = (x - tx) ** 2 + (y - ty) ** 2;
          if (!best || d < best.d) best = { x, y, d, box: b };
        }
        if (best) break; // the innermost box with room wins; nearest free spot inside it
      }
      if (best) { placed.push(best); out.set(it.id, { x: best.x, y: best.y, box: best.box }); }
    }
    return out;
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

  // ---- History's scale: commits ago, now at u = 0 and the first commit at u = 1 ----
  // Log (default): recent history gets the room, each decade of commits ago (1-9, 10-99, 100-999 …) takes the same width.
  // Linear: every commit the same width.
  function lookback(n, linear = false) {
    const last = Math.max(n - 1, 0);
    const span = linear ? last : Math.log1p(last);
    const fwd = linear ? (b) => b : Math.log1p, back = linear ? (v) => v : Math.expm1;
    const at = (b) => (span > 0 ? fwd(b) / span : 0);
    return {
      linear,
      u: (k) => at(n - 1 - k),
      k: (u) => Math.max(0, Math.min(n - 1, n - 1 - Math.round(back(Math.min(Math.max(u, 0), 1) * span)))),
      // tick counts (commits ago) below n, for labels at least `gap` apart in u: log 1, 2, 5, 10, 20, 50 …; linear one even step
      ticks(gap) {
        const out = [];
        if (linear) {
          if (!(last > 0)) return out;
          const raw = Math.max(gap * last, 1), e = 10 ** Math.floor(Math.log10(raw));
          const step = [1, 2, 5, 10].map((m) => m * e).find((s) => s >= raw);
          for (let b = step; b < last; b += step) out.push(b);
          return out;
        }
        let prev = -Infinity;
        for (let e = 1; e < n; e *= 10) for (const m of [1, 2, 5]) {
          const b = m * e;
          if (b >= last) return out;
          if (at(b) - prev >= gap) { out.push(b); prev = at(b); }
        }
        return out;
      },
    };
  }

  // ---- time: every page shows the viewer's local time (t in epoch seconds) ----
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const pad2 = (v) => String(v).padStart(2, "0");
  const day = (t) => { const d = new Date(t * 1000); return `${MON[d.getMonth()]} ${d.getDate()}`; };
  const clock = (t) => { const d = new Date(t * 1000); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const stamp = (t) => `${day(t)}, ${clock(t)}`;
  // seconds the local clock is ahead of UTC at t: ticks on a time axis fall on local midnights and hours
  const tzOffset = (t) => -new Date(t * 1000).getTimezoneOffset() * 60;
  function zone(t) { // the viewer's zone name at t, as "GMT+8"; "" where Intl cannot say
    try {
      const part = new Intl.DateTimeFormat("en", { timeZoneName: "short" }).formatToParts(new Date(t * 1000)).find((x) => x.type === "timeZoneName");
      return part ? part.value : "";
    } catch (e) { return ""; }
  }

  // ---- issue timeline (issues.html): open counts over time and the window's flow, from each issue's opened/closed times ----
  const sevKey = (s) => (s === "high" || s === "mid" ? s : "low");
  function openSeries(issues, end) {
    // steps [t, high, mid, low]: the open count by severity from t on, one step per open or close up to `end`
    const ev = [];
    for (const i of issues) {
      ev.push([i.o, 1, sevKey(i.s)]);
      if (i.c != null && i.c <= end) ev.push([i.c, -1, sevKey(i.s)]);
    }
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]); // a close before an open at the same second
    const n = { high: 0, mid: 0, low: 0 }, out = [];
    for (const [t, d, s] of ev) {
      if (t > end) break;
      n[s] += d;
      const row = [t, n.high, n.mid, n.low];
      if (out.length && out[out.length - 1][0] === t) out[out.length - 1] = row; else out.push(row);
    }
    return out;
  }
  function flow(issues, from, to) {
    // in (from, to]: opened, resolved (closed as completed), dropped (closed another way); the median time an issue
    // resolved in the window took, in seconds (null with none)
    let opened = 0, resolved = 0, dropped = 0;
    const took = [];
    for (const i of issues) {
      if (i.o > from && i.o <= to) opened++;
      if (i.c != null && i.c > from && i.c <= to) {
        if (i.d) { resolved++; took.push(i.c - i.o); } else dropped++;
      }
    }
    took.sort((a, b) => a - b);
    const m = took.length, median = m ? (m % 2 ? took[(m - 1) / 2] : (took[m / 2 - 1] + took[m / 2]) / 2) : null;
    return { opened, resolved, dropped, median };
  }

  function packLanes(bars, gap) {
    // bars [[start, end], ...] (start <= end) → { lane: each bar's lane, lanes: the count }: sorted by start, each bar takes the first lane
    // whose last bar ended at least `gap` before it starts, else a new lane. In start order this greedy is optimal for intervals: the lane
    // count is the most bars that overlap at one point (each widened by `gap` at its end).
    const order = bars.map((_, k) => k).sort((p, q) => bars[p][0] - bars[q][0] || bars[p][1] - bars[q][1] || p - q);
    const lane = new Array(bars.length), last = [];
    for (const k of order) {
      let j = last.findIndex((e) => e + gap <= bars[k][0]);
      if (j < 0) { j = last.length; last.push(0); }
      last[j] = bars[k][1];
      lane[k] = j;
    }
    return { lane, lanes: last.length };
  }
  function zoomWindow(win, factor, at, bounds, minSpan) {
    // the window [from, to] scaled by `factor` (< 1 zooms in) about time `at`, then kept inside bounds [lo, hi]: never shorter than
    // minSpan, never longer than the bounds, shifted (not squeezed) back inside when it runs past an edge
    const [lo, hi] = bounds, full = hi - lo;
    const span = Math.min(full, Math.max(minSpan, (win[1] - win[0]) * factor));
    const k = win[1] > win[0] ? (at - win[0]) / (win[1] - win[0]) : 1;
    let from = at - k * span;
    from = Math.min(Math.max(from, lo), hi - span);
    return [from, from + span];
  }

  // ---- the tests page: each test file under the code folder it exercises (the folder it imports most), in that folder's zone ----
  // tests: [[path, size, target]] (target "" = imports no repo code); the layout then runs on virtual paths target/name.
  // Returns { lines: virtual path -> size, real: virtual path -> test path, zones: those holding a test, plus the catch-all bands }.
  const NO_TARGET = "no target";
  function testPlacement(tests, zones) {
    const lines = new Map(), real = new Map(), outside = new Set();
    for (const [p, n, tg] of tests) {
      if (!(n > 0)) continue;
      const home = tg || NO_TARGET, base = p.slice(p.lastIndexOf("/") + 1);
      if (tg && !zoneOf(zones, tg)) outside.add(tg.split("/")[0]);
      let v = home + "/" + base;
      for (let k = 2; real.has(v); k++) v = `${home}/${base} (${k})`; // two test files of one name exercising one folder
      lines.set(v, n); real.set(v, p);
    }
    const all = [...zones];
    if (outside.size) all.push({ id: "_outside", caption: "Code outside the zones", paths: [...outside].sort(), exclude: [] });
    all.push({ id: "_none", caption: "Imports no repo code", paths: [NO_TARGET], exclude: [] });
    const used = new Set([...lines.keys()].map((v) => zoneOf(all, v)));
    return { lines, real, zones: all.filter((z) => used.has(z)) };
  }

  globalThis.codemapCore = { testPlacement, placeDots, zoneOf, touchIndex, lastTouch, totals, heat, makeState, seek, linesMap, tree, collapse, squarify, layout, fitBands, ownerOf, rankOf, target, issuesAt, under, lookback, day, clock, stamp, tzOffset, zone, openSeries, flow, packLanes, zoomWindow };
})();
