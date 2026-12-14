// node --test tests/js: the page's layout, replay and dot placement (src/codemap/page/core.js).
const test = require("node:test");
const assert = require("node:assert/strict");
require("../../src/codemap/page/core.js");
const C = globalThis.codemapCore;

const FILES = new Map([["a/x.py", 3000], ["a/y.py", 1000], ["a/sub/z.py", 2000], ["b/p.js", 4000], ["b/q.js", 500],
  ["tests/t1.py", 1500], ["docs/readme.py", 100]]);
const ZONES = [{ id: "one", caption: "ONE", paths: ["a", "b"], exclude: [] }, { id: "two", caption: "TWO", paths: ["tests"], exclude: [] }];
const inside = (o, i, e = 1e-6) => i.x >= o.x - e && i.y >= o.y - e && i.x + i.w <= o.x + o.w + e && i.y + i.h <= o.y + o.h + e;

test("tiles nest in their parent and band, and area follows lines", () => {
  const lay = C.layout(FILES, ZONES, null);
  const by = Object.fromEntries(lay.tiles.map((t) => [t.path, t]));
  for (const t of lay.tiles) for (const u of lay.tiles)
    if (u.path.startsWith(t.path + "/") && u.depth === t.depth + 1) assert.ok(inside(t, u), `${u.path} in ${t.path}`);
  const ra = (by.a.w * by.a.h) / by.a.lines, rb = (by.b.w * by.b.h) / by.b.lines;
  assert.ok(Math.abs(ra - rb) / ra < 0.05);
  assert.equal(by.a.lines, 6000);
  assert.ok(!by["docs/readme.py"], "a path no zone lists is not drawn");
  assert.ok(lay.tiles.every((t) => t.w > 0 && t.h > 0));
});

test("squarify covers its rectangle exactly", () => {
  const r = C.squarify([6, 6, 4, 3, 2, 2, 1], 0, 0, 60, 40);
  assert.ok(Math.abs(r.reduce((a, q) => a + q.dx * q.dy, 0) - 2400) < 1e-6);
});

test("a rank keeps sibling order fixed while sizes change", () => {
  const rank = new Map([["b", 1], ["a", 2]]);
  const lay = C.layout(new Map([["a/x.py", 10], ["b/y.py", 1000]]), [{ id: "z", paths: ["a", "b"], exclude: [] }], rank);
  const a = lay.tiles.find((t) => t.path === "a"), b = lay.tiles.find((t) => t.path === "b");
  assert.ok(a.x <= b.x && a.y <= b.y, "a (ranked first) is laid out first although it is smaller");
});

test("seek forward and back gives the same counts as a fresh replay", () => {
  const commits = [[1, "s1", "", [0, 5, 1, 3]], [2, "s2", "", [0, -2, 2, 7]], [3, "s3", "", [1, -3]]];
  const s = C.makeState(3);
  C.seek(s, commits, 2); C.seek(s, commits, 0); C.seek(s, commits, 1);
  assert.deepEqual([...s.lines], [3, 3, 7]);
  assert.deepEqual([...C.linesMap(["a", "b", "c"], C.seek(C.makeState(3), commits, 2).lines)], [["a", 3], ["c", 7]]);
});

test("a dot goes to the innermost tile holding all its paths, a collapsed folder included", () => {
  const lines = new Map([["o/x.py", 900], ["o/deep/inner/w.py", 500], ["o/deep/inner/v.py", 500], ["p/q.py", 900]]);
  const zones = [{ id: "z", paths: ["o"], exclude: [] }, { id: "y", paths: ["p"], exclude: [] }];
  const lay = C.layout(lines, zones, null);
  assert.equal(C.target(lay, zones, ["o/deep"]).box.path, "o/deep/inner");
  assert.equal(C.target(lay, zones, ["o/x.py", "o/deep/inner/w.py"]).box.path, "o");
  assert.equal(C.target(lay, zones, ["o/x.py", "p/q.py"]), null, "two zones: the top row");
  assert.equal(C.target(lay, zones, ["o/later.py"]).box.path, "o", "a file not there yet sits on its folder");
  assert.equal(C.target(lay, zones, []), null);
});

test("issues at a moment: open ones, and with `done` the ones completed in the range", () => {
  const issues = [{ n: 1, o: 10, c: null, d: false }, { n: 2, o: 10, c: 20, d: true }, { n: 3, o: 10, c: 20, d: false },
    { n: 4, o: 30, c: null, d: false }, { n: 5, o: 1, c: 5, d: true }];
  const at = (t, from, done) => C.issuesAt(issues, t, from, done).map((e) => `${e.issue.n}${e.state[0]}`).join(" ");
  assert.equal(at(15, 0, false), "1o 2o 3o");
  assert.equal(at(25, 0, false), "1o");
  assert.equal(at(25, 8, true), "1o 2d", "#3 closed as not planned leaves; #5 completed before the range is not shown");
  assert.equal(at(35, 8, true), "1o 2d 4o");
});

test("activity: the last touch at or before a commit, and totals over the replay", () => {
  const commits = [[1, "a", "", [0, 5, 1, 2]], [2, "b", "", [0, 0]], [3, "c", "", [1, -2]]];
  const idx = C.touchIndex(2, commits);
  assert.deepEqual(idx, [[0, 1], [0, 2]]);
  assert.equal(C.lastTouch(idx[0], 2), 1);
  assert.equal(C.lastTouch(idx[1], 1), 0);
  assert.equal(C.lastTouch([5], 2), -1);
  assert.deepEqual([...C.totals(commits)], [7, 7, 5]);
  assert.equal(C.heat(0, 10), 1);
  assert.ok(C.heat(30, 10) < 0.06 && C.heat(-1, 10) === 0);
});

test("dots never overlap, stay inside a box on their target's chain, and sit near their own tile", () => {
  const files = new Map([["a/big.py", 20000], ["a/tiny.py", 150], ["a/t2.py", 160], ["b/p.js", 4000], ["b/q.js", 300]]);
  const zones = [{ id: "o", paths: ["a", "b"], exclude: [] }];
  const lay = C.layout(files, zones, null);
  const tile = (p) => lay.tiles.find((t) => t.path === p);
  const items = [];
  for (let i = 0; i < 12; i++) items.push({ box: tile("a/tiny.py"), id: i });
  for (let i = 12; i < 18; i++) items.push({ box: tile("a/t2.py"), id: i });
  for (let i = 18; i < 22; i++) items.push({ box: tile("b/q.js"), id: i });
  const r = 9.5, step = 22, spots = C.placeDots(lay, items, r, step);
  assert.equal(spots.size, items.length);
  const pts = [...spots.values()];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++)
    assert.ok(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) >= step * 0.97, "two dots overlap");
  for (const p of pts) {
    const b = p.box;
    assert.ok(p.x - r >= b.x - 1e-6 && p.x + r <= b.x + b.w + 1e-6 && p.y - r >= b.y - 1e-6 && p.y + r <= b.y + b.h + 1e-6, "dot leaves its box");
  }
  // a tiny tile's dots go to its folder, the one holding it, not across the map
  for (let i = 0; i < 12; i++) assert.ok(["a/tiny.py", "a"].includes(spots.get(i).box.path) || spots.get(i).box.top === undefined);
});

test("the look-back scale puts now at 0 and the first commit at 1, a decade per equal width", () => {
  const L = C.lookback(1001);
  assert.equal(L.u(1000), 0);
  assert.equal(L.u(0), 1);
  const w1 = L.u(990) - L.u(1000), w2 = L.u(900) - L.u(990);  // 0→10 ago and 10→100 ago
  assert.ok(Math.abs(Math.log1p(10) / Math.log1p(1000) - w1) < 1e-12 && w2 > 0);
  for (const k of [0, 1, 500, 989, 999, 1000]) assert.equal(L.k(L.u(k)), k, `k ${k} round-trips`);
  assert.equal(L.k(-1), 1000); assert.equal(L.k(2), 0);
  assert.deepEqual(L.ticks(0), [1, 2, 5, 10, 20, 50, 100, 200, 500]);
  assert.ok(L.ticks(0.12).every((b, i, a) => i === 0 || L.u(1000 - b) - L.u(1000 - a[i - 1]) >= 0.12));
  assert.equal(C.lookback(1).u(0), 0); assert.equal(C.lookback(1).k(0.5), 0);
});

test("the linear look-back scale gives every commit the same width and even ticks", () => {
  const L = C.lookback(1001, true);
  assert.equal(L.linear, true);
  assert.equal(L.u(1000), 0); assert.equal(L.u(0), 1); assert.equal(L.u(500), 0.5);
  for (const k of [0, 1, 500, 999, 1000]) assert.equal(L.k(L.u(k)), k, `k ${k} round-trips`);
  assert.deepEqual(L.ticks(0.2), [200, 400, 600, 800]);
  assert.deepEqual(C.lookback(1, true).ticks(0.1), []);
  assert.equal(C.lookback(1001).linear, false);
});

test("local time: the formatters read the viewer's clock", () => {
  const t = Date.UTC(2026, 11, 4, 8, 34) / 1000, d = new Date(t * 1000), p = (v) => String(v).padStart(2, "0");
  assert.equal(C.clock(t), `${p(d.getHours())}:${p(d.getMinutes())}`);
  assert.equal(C.stamp(t), `${C.day(t)}, ${C.clock(t)}`);
  assert.equal(C.tzOffset(t), -d.getTimezoneOffset() * 60);
});

test("the open series steps by severity and a close comes before an open at the same time", () => {
  const issues = [{ o: 10, c: 30, s: "high", d: true }, { o: 20, c: null, s: "mid" }, { o: 30, c: 40, s: "low", d: false }, { o: 50, c: 90, s: "x", d: true }];
  assert.deepEqual(C.openSeries(issues, 60), [[10, 1, 0, 0], [20, 1, 1, 0], [30, 0, 1, 1], [40, 0, 1, 0], [50, 0, 1, 1]]);
});

test("the flow counts a window's openings and closings and the median time to resolve", () => {
  const issues = [{ o: 0, c: 100, d: true }, { o: 10, c: 40, d: true }, { o: 20, c: 60, d: false }, { o: 70, c: null }, { o: 5, c: 300, d: true }];
  assert.deepEqual(C.flow(issues, 0, 100), { opened: 4, resolved: 2, dropped: 1, median: 65 });
  assert.equal(C.flow([], 0, 1).median, null);
});

test("packed lanes never overlap and number as many as the most bars at one point", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let round = 0; round < 200; round++) {
    const gap = round % 3, bars = Array.from({ length: 1 + Math.floor(rnd() * 40) }, () => {
      const a = Math.floor(rnd() * 100);
      return [a, a + 1 + Math.floor(rnd() * 30)];  // (the page gives every bar a visible length)
    });
    const { lane, lanes } = C.packLanes(bars, gap);
    for (let p = 0; p < bars.length; p++) for (let q = p + 1; q < bars.length; q++)
      if (lane[p] === lane[q]) assert.ok(bars[p][1] + gap <= bars[q][0] || bars[q][1] + gap <= bars[p][0], `bars ${p} ${q} share lane ${lane[p]}`);
    // the most bars covering one point, each widened by gap at its end (half-open [start, end + gap)): the lower bound any packing meets
    let most = 0;
    for (const [t] of bars) most = Math.max(most, bars.filter(([a, b]) => a <= t && t < b + gap).length);
    assert.equal(lanes, Math.max(most, bars.length ? 1 : 0), `round ${round}`);
  }
  assert.deepEqual(C.packLanes([], 1), { lane: [], lanes: 0 });
  assert.deepEqual(C.packLanes([[0, 5], [6, 9], [2, 3], [5, 7]], 1).lane, [0, 0, 1, 1]);
});

test("the zoom keeps the time under the cursor fixed and stays inside the bounds", () => {
  assert.deepEqual(C.zoomWindow([0, 100], 0.5, 50, [0, 1000], 1), [25, 75]);
  assert.deepEqual(C.zoomWindow([0, 100], 0.5, 100, [0, 1000], 1), [50, 100]);
  assert.deepEqual(C.zoomWindow([900, 1000], 3, 1000, [0, 1000], 1), [700, 1000]);  // past the end: shifted back, not squeezed
  assert.deepEqual(C.zoomWindow([0, 100], 50, 50, [0, 1000], 1), [0, 1000]);  // never longer than the bounds
  assert.deepEqual(C.zoomWindow([0, 100], 0.001, 0, [0, 1000], 10), [0, 10]);  // never shorter than minSpan
});

test("each test file sits under the code folder it exercises, in that folder's zone; zones without tests are dropped", () => {
  const P = C.testPlacement([["tests/test_x.py", 30, "a/sub"], ["tests/js/test_x.py", 10, "a/sub"], ["tests/test_y.py", 20, "b"],
    ["tests/test_z.py", 5, ""], ["tests/test_w.py", 5, "elsewhere/deep"], ["tests/test_empty.py", 0, "a"]], ZONES);
  assert.deepEqual([...P.real], [["a/sub/test_x.py", "tests/test_x.py"], ["a/sub/test_x.py (2)", "tests/js/test_x.py"],
    ["b/test_y.py", "tests/test_y.py"], ["no target/test_z.py", "tests/test_z.py"], ["elsewhere/deep/test_w.py", "tests/test_w.py"]]);
  assert.deepEqual(P.zones.map((z) => z.id), ["one", "_outside", "_none"]);  // "two" (tests/) exercises nothing here
  assert.deepEqual(P.zones[1].paths, ["elsewhere"]);
  const lay = C.layout(P.lines, P.zones, null), by = Object.fromEntries(lay.tiles.map((t) => [t.path, t]));
  assert.ok(inside(by["a/sub"], by["a/sub/test_x.py"]) && inside(by["a/sub"], by["a/sub/test_x.py (2)"]));
  assert.equal(lay.bands.length, 3);
});

test("an empty test list lays out no band, so the Tests page's Failing filter finds nothing to read a caption from", () => {
  const P = C.testPlacement([], ZONES);
  assert.deepEqual(P.zones, []);
  const lay = C.layout(P.lines, P.zones, null);
  assert.deepEqual(lay.bands, []);
  assert.deepEqual(lay.tiles, []);
  const one = C.layout(new Map([["a/x.py", 10]]), [], null);  // no zones configured, one file: still one unnamed band
  assert.equal(one.bands.length, 1);
});

test("an owner holds a path through its longest matching prefix, whole segments only", () => {
  const owners = [{ id: "A", paths: ["host"] }, { id: "B", paths: ["host/cal", "vision"] }, { id: "C", paths: [] }];
  assert.equal(C.ownerOf(owners, "host/cal/x.py"), 1);
  assert.equal(C.ownerOf(owners, "host/calrun/x.py"), 0);  // `host/cal` is not a prefix of `host/calrun`
  assert.equal(C.ownerOf(owners, "host"), 0);
  assert.equal(C.ownerOf(owners, "tests/t.py"), -1);
});

test("fitBands gives the map the window's shape, never squeezing a band below its minimum", () => {
  for (const [w, h] of [[1400, 700], [900, 1400]]) {
    const lay = C.layout(FILES, ZONES, null, C.fitBands(ZONES.length, w, h));
    assert.ok(Math.abs(lay.height / lay.width - h / w) < 1e-9, `${w}x${h}`);
  }
  const wide = C.layout(FILES, ZONES, null, C.fitBands(ZONES.length, 4000, 300));
  assert.ok(wide.bands.every((b) => b.h >= 150 - 1e-9));
  assert.deepEqual(C.layout(FILES, ZONES, null).bands, C.layout(FILES, ZONES, null, undefined).bands);  // default unchanged
});
