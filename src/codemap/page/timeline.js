// issues.html: the open count over time (stacked by severity) and every issue as a bar from opened to closed, packed into shared lanes,
// on one time axis that zooms (wheel, pinch) and pans (drag); the window opens on the last 24 h.
"use strict";
(function () {
  const C = globalThis.codemapCore;
  const D = JSON.parse(document.getElementById("codemap-data").textContent);
  const $ = (id) => document.getElementById(id);
  const tip = $("tip");
  const NS = "http://www.w3.org/2000/svg";
  const DAY = 86400, NOW = Math.floor(Date.parse(D.built.at) / 1000);
  const SEV = ["high", "mid", "low"], sevOf = (s) => (SEV.includes(s) ? s : "low");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = (t) => { const d = new Date(t * 1000); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
  const clock = (t) => { const d = new Date(t * 1000); return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
  const stamp = (t) => `${day(t)}, ${clock(t)} UTC`;
  const dur = (s) => (s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : s < 2 * DAY ? `${(s / 3600).toFixed(s < 36000 ? 1 : 0)} h` : `${(s / DAY).toFixed(1)} d`);
  const store = {
    get(k, d) { try { const v = localStorage.getItem("codemap:issues:" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("codemap:issues:" + k, JSON.stringify(v)); } catch (e) { /* storage blocked: memory only */ } },
  };
  const issues = D.issues.map((i) => ({ ...i, s: sevOf(i.s), end: i.c == null ? NOW : i.c }));
  const view = { status: store.get("status", "all"), sev: store.get("sev", SEV) };
  // the time window: its length is remembered, its end is now at every load; bounds = the first issue (less a margin) to just past now
  const FIRST = Math.min(NOW - 3600, ...issues.map((i) => i.o));
  const LO = FIRST - (NOW - FIRST) * 0.02, HI = NOW + (NOW - FIRST) * 0.01, MIN_SPAN = 600;
  const atNow = (span) => C.zoomWindow([HI - span, HI], 1, HI, [LO, HI], MIN_SPAN);
  let win = atNow(store.get("span", DAY));

  function el(name, attrs, parent, text) {
    const e = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }

  // ---- figures: open now, the last 7 days' flow, the median time to resolve over 30 days ----
  function drawStats() {
    const open = issues.filter((i) => i.c == null), by = Object.fromEntries(SEV.map((s) => [s, 0]));
    for (const i of open) by[i.s]++;
    const w = C.flow(issues, NOW - 7 * DAY, NOW), m = C.flow(issues, NOW - 30 * DAY, NOW);
    const fig = (label, n, d, bad) => `<div class="fig"><span class="label">${label}</span><span class="n${bad ? " bad" : ""}">${n}</span><span class="d">${d}</span></div>`;
    $("stats").innerHTML =
      fig("Open now", open.length, SEV.map((s) => `<span><i style="background:var(--${s})"></i>${by[s]} ${s}</span>`).join("")) +
      fig("Last 7 days", `+${w.opened} / −${w.resolved + w.dropped}`, `<span>${w.opened} opened</span><span>${w.resolved} resolved</span>` +
        (w.dropped ? `<span>${w.dropped} not planned</span>` : "")) +
      fig("Median to resolve", m.median == null ? "—" : dur(m.median), `<span>${m.resolved} resolved in 30 days</span>`);
  }

  // ---- the shared time axis: the window [from, to] mapped onto [L, W − R] ----
  const MIN = 60, HOUR = 3600;
  const STEPS = [5, 10, 15, 30].map((m) => m * MIN).concat([1, 2, 3, 6, 12].map((h) => h * HOUR), [1, 2, 7, 14, 30, 61, 91, 182, 365].map((d) => d * DAY));
  function frame(width) {
    const [from, to] = win, L = width < 560 ? 30 : 40, R = width < 560 ? 10 : 16, plot = width - L - R;
    const x = (t) => L + ((t - from) / (to - from)) * plot, t = (px) => from + ((px - L) / plot) * (to - from);
    const step = STEPS.find((s) => (s / (to - from)) * plot >= (width < 560 ? 58 : 72)) || STEPS[STEPS.length - 1];
    const nowIn = NOW >= from && NOW <= to, ticks = [];
    for (let k = Math.ceil(from / step) * step; k <= to; k += step) if (!nowIn || Math.abs(k - NOW) > step * 0.45) ticks.push(k);
    const label = step < DAY ? (k) => (k % DAY === 0 ? day(k) : clock(k)) : day;
    return { from, to, L, R, plot, x, t, ticks, width, label, nowIn };
  }
  function axisMarks(g, f, y0, y1) { // the grid and the now line, under the marks
    for (const k of f.ticks) el("line", { class: "grid", x1: f.x(k), x2: f.x(k), y1: y0, y2: y1 }, g);
    if (f.nowIn) el("line", { class: "nowline", x1: f.x(NOW), x2: f.x(NOW), y1: y0, y2: y1 }, g);
  }
  function axisLabels(g, f, y) {
    for (const k of f.ticks) el("text", { class: "ax", x: f.x(k), y, "text-anchor": "middle" }, g, f.label(k));
    if (f.nowIn) el("text", { class: "ax now", x: f.x(NOW), y, "text-anchor": f.x(NOW) > f.width - f.R - 12 ? "end" : "middle" }, g, "now");
  }

  // ---- open issues over time: step areas stacked high (bottom), mid, low ----
  function drawOpen(f) {
    const svg = $("open"), H = 168, top = 10, base = H - 26, end = Math.min(f.to, NOW);
    svg.replaceChildren();
    svg.setAttribute("viewBox", `0 0 ${f.width} ${H}`);
    const series = C.openSeries(issues, NOW);
    let at = [f.from, 0, 0, 0];
    for (const r of series) if (r[0] <= f.from) at = r; else break;
    const inside = series.filter((r) => r[0] > f.from && r[0] <= end), last = inside.length ? inside[inside.length - 1] : at;
    const pts = f.from < end ? [[f.from, at[1], at[2], at[3]], ...inside, [end, last[1], last[2], last[3]]] : [];
    const max = Math.max(1, ...pts.map((r) => r[1] + r[2] + r[3]));
    const nice = [1, 2, 5, 10, 20, 25, 50, 100, 200].find((s) => max / s <= 4) || 500;
    const top_ = Math.ceil(max / nice) * nice, y = (v) => base - (v / top_) * (base - top);
    for (let v = 0; v <= top_; v += nice) {
      el("line", { class: "grid", x1: f.L, x2: f.width - f.R, y1: y(v), y2: y(v) }, svg);
      el("text", { class: "ax", x: f.L - 6, y: y(v) + 4, "text-anchor": "end" }, svg, String(v));
    }
    axisMarks(svg, f, top, base);
    axisLabels(svg, f, H - 8);
    SEV.forEach((s, k) => { // layer k sits on the layers before it
      if (pts.length < 2) return;
      const lo = (r) => r.slice(1, 1 + k).reduce((a, b) => a + b, 0), hi = (r) => lo(r) + r[1 + k];
      let up = "", down = "";
      for (let j = 0; j + 1 < pts.length; j++) {
        const x0 = f.x(pts[j][0]), x1 = f.x(pts[j + 1][0]);
        up += `${j ? "L" : "M"}${x0},${y(hi(pts[j]))}L${x1},${y(hi(pts[j]))}`;
        down = `L${x1},${y(lo(pts[j]))}L${x0},${y(lo(pts[j]))}` + down;
      }
      el("path", { class: `lay ${s}`, d: up + down + "Z" }, svg);
    });
    const cursor = el("line", { class: "cursor", y1: top, y2: base, visibility: "hidden" }, svg);
    const hit = el("rect", { x: f.L, y: top, width: f.plot, height: base - top, fill: "transparent" }, svg);
    hit.addEventListener("pointermove", (e) => {
      if (drag) return;
      const px = svgX(svg, e, f.width), t = Math.min(f.t(px), NOW);
      let row = [t, 0, 0, 0];
      for (const p of series) if (p[0] <= t) row = p; else break;
      cursor.setAttribute("x1", px); cursor.setAttribute("x2", px); cursor.setAttribute("visibility", "visible");
      tip.innerHTML = `<div class="tc-h">${stamp(Math.round(t))}</div><dl><dt>open</dt><dd>${row[1] + row[2] + row[3]}</dd>` +
        SEV.map((s, k) => `<dt>${s}</dt><dd>${row[1 + k]}</dd>`).join("") + "</dl>";
      show(e);
    });
    hit.addEventListener("pointerleave", () => { cursor.setAttribute("visibility", "hidden"); tip.hidden = true; });
  }

  // ---- every issue as a bar from opened to closed (or to now), packed into as few lanes as fit (core.js packLanes) ----
  const LANE = 18, BAR = 10, MINW = 3, GAP = 8, NUMW = 7; // px; a bar's number follows it, so it counts in the packing
  function bars(f) {
    const keep = issues.filter((i) => view.sev.includes(i.s) && i.end >= f.from && i.o <= f.to &&
      (view.status === "all" || (view.status === "open") === (i.c == null)));
    return keep.map((i) => {
      const x0 = f.x(Math.max(i.o, f.from)), x1 = Math.max(x0 + MINW, f.x(Math.min(i.end, f.to))), label = `#${i.n}`;
      return { i, x0, x1, label, ext: x1 + 3 + label.length * NUMW };
    });
  }
  function drawGantt(f) {
    const svg = $("gantt"), list = bars(f), head = 6;
    svg.replaceChildren();
    const resolved = list.filter((b) => b.i.c != null && b.i.d).length, open = list.filter((b) => b.i.c == null).length;
    const { lane, lanes } = C.packLanes(list.map((b) => [b.x0, b.ext]), GAP);
    $("count").textContent = list.length
      ? `${list.length} issues in view: ${open} open, ${resolved} resolved, ${list.length - open - resolved} closed not planned; ${lanes} lane${lanes === 1 ? "" : "s"}. Click a bar to open the issue.`
      : "No issue matches the filters in this window.";
    const H = head + Math.max(1, lanes) * LANE + 26;
    svg.setAttribute("viewBox", `0 0 ${f.width} ${H}`);
    axisMarks(svg, f, 0, H - 22);
    axisLabels(svg, f, H - 6);
    const ax = $("gaxis"); // the axis row stays under the header while the lanes scroll
    ax.replaceChildren();
    ax.setAttribute("viewBox", `0 0 ${f.width} 22`);
    axisLabels(ax, f, 15);
    list.forEach((b, k) => {
      const i = b.i, y = head + lane[k] * LANE, a = el("a", { href: i.u, target: "_blank", rel: "noopener", class: "gantt-bar" }, svg);
      const state = i.c == null ? "open" : i.d ? "done" : "drop";
      el("rect", { x: b.x0, y, width: b.ext - b.x0, height: LANE, fill: "transparent" }, a); // the hover target: the bar and its number
      el("rect", { class: `b ${i.s} ${state}`, x: b.x0, y: y + (LANE - BAR) / 2, width: b.x1 - b.x0, height: BAR, rx: 2 }, a);
      if (b.ext <= f.width) el("text", { class: "num", x: b.x1 + 3, y: y + 12.5 }, a, b.label);
      a.addEventListener("pointerenter", (e) => {
        if (drag) return;
        a.classList.add("bar-on");
        const end = i.c == null ? `<dt>open for</dt><dd>${dur(NOW - i.o)}</dd>` :
          `<dt>${i.d ? "resolved" : "closed"}</dt><dd>${stamp(i.c)}</dd><dt>took</dt><dd>${dur(i.c - i.o)}</dd>`;
        tip.innerHTML = `<div class="tc-h"><i style="background:var(--${i.s})"></i>#${i.n} ${esc(i.t)}</div>` +
          `<dl><dt>opened</dt><dd>${stamp(i.o)}</dd>${end}</dl><div class="tc-t"><span class="tag ${i.s}">${i.s}</span>` +
          `<span class="tag">${i.c == null ? "open" : i.d ? "completed" : "not planned"}</span></div>`;
        show(e);
      });
      a.addEventListener("pointermove", (e) => { if (!tip.hidden) show(e); });
      a.addEventListener("pointerleave", () => { a.classList.remove("bar-on"); tip.hidden = true; });
    });
  }

  function show(e) {
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let left = e.pageX + 14, top = e.pageY + 14;
    if (left + w > window.scrollX + document.documentElement.clientWidth - 8) left = e.pageX - w - 14;
    if (top + h > window.scrollY + document.documentElement.clientHeight - 8) top = e.pageY - h - 14;
    tip.style.left = `${Math.max(8, left)}px`; tip.style.top = `${Math.max(8, top)}px`;
  }

  // ---- zoom and pan: the wheel or a pinch zooms about the pointer, a drag (one pointer) pans; one window for all three charts ----
  let f0 = null, drag = null, dragged = false, pending = 0;
  const svgX = (svg, e, width) => { const r = svg.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * width; };
  const redraw = () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(draw); };
  function zoom(factor, at) { win = C.zoomWindow(win, factor, at, [LO, HI], MIN_SPAN); store.set("span", win[1] - win[0]); redraw(); }
  function pan(dt) { win = C.zoomWindow([win[0] + dt, win[1] + dt], 1, win[0] + dt, [LO, HI], MIN_SPAN); redraw(); }
  for (const svg of document.querySelectorAll(".zoomable")) {
    svg.addEventListener("wheel", (e) => {
      if (!f0) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) { // a sideways swipe pans
        pan(((e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit / f0.plot) * (win[1] - win[0]));
        return;
      }
      zoom(Math.exp(e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0015)), f0.t(svgX(svg, e, f0.width))); // (a trackpad pinch is a wheel with ctrlKey)
    }, { passive: false });
    const pts = new Map();
    svg.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !f0) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      drag = { svg, x: e.clientX, win: win.slice(), pinch: null };
      dragged = false;
      if (pts.size === 2) { const [p, q] = [...pts.values()]; drag.pinch = { d: Math.hypot(p.x - q.x, p.y - q.y), win: win.slice() }; }
    });
    svg.addEventListener("pointermove", (e) => {
      if (!drag || !pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const r = svg.getBoundingClientRect(), scale = f0.width / r.width;
      if (pts.size === 2 && drag.pinch) {
        const [p, q] = [...pts.values()], d = Math.hypot(p.x - q.x, p.y - q.y);
        const mid = f0.t(((p.x + q.x) / 2 - r.left) * scale);
        win = C.zoomWindow(drag.pinch.win, drag.pinch.d / Math.max(1, d), mid, [LO, HI], MIN_SPAN);
        store.set("span", win[1] - win[0]); dragged = true; redraw();
        return;
      }
      const dx = (e.clientX - drag.x) * scale;
      if (!dragged && Math.abs(dx) < 4) return;
      if (!dragged) { svg.setPointerCapture(e.pointerId); svg.classList.add("dragging"); tip.hidden = true; }
      dragged = true;
      const span = drag.win[1] - drag.win[0], dt = -(dx / f0.plot) * span;
      win = C.zoomWindow([drag.win[0] + dt, drag.win[1] + dt], 1, drag.win[0] + dt, [LO, HI], MIN_SPAN);
      redraw();
    });
    const up = (e) => {
      pts.delete(e.pointerId);
      if (!pts.size) { drag = null; svg.classList.remove("dragging"); }
      else if (drag) { const [p] = [...pts.values()]; drag = { svg, x: p.x, win: win.slice(), pinch: null }; } // a pinch's last finger pans from here
    };
    svg.addEventListener("pointerup", up);
    svg.addEventListener("pointercancel", up);
    svg.addEventListener("click", (e) => { if (dragged) { e.preventDefault(); e.stopPropagation(); dragged = false; } }, true); // a drag is not a click on a bar
  }

  // ---- controls ----
  const PRESET = { 1: DAY, 7: 7 * DAY, 0: HI - LO };
  function sync() {
    for (const b of $("status").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === view.status));
    const span = win[1] - win[0], endsNow = win[1] >= HI - 1;
    for (const b of $("range").querySelectorAll("button")) {
      const want = Math.min(PRESET[b.dataset.v], HI - LO);
      b.setAttribute("aria-pressed", String(endsNow && Math.abs(span - want) <= want * 0.01));
    }
    $("now").disabled = endsNow; // an action, not a state: usable only when the window has moved off now
    for (const b of $("sev").querySelectorAll("button")) b.setAttribute("aria-pressed", String(view.sev.includes(b.dataset.v)));
  }
  function draw() {
    sync();
    const top = document.querySelector(".top"); // (on a phone the header scrolls away: the axis sticks to the top)
    document.documentElement.style.setProperty("--headh", `${getComputedStyle(top).position === "sticky" ? top.offsetHeight : 0}px`);
    const width = Math.max(320, $("open").parentElement.clientWidth); // drawn at the real width: text keeps its size, nothing scrolls sideways
    f0 = frame(width);
    drawOpen(f0);
    drawGantt(f0);
  }
  $("status").addEventListener("click", (e) => { const v = e.target.closest("button")?.dataset.v; if (v) { view.status = v; store.set("status", v); draw(); } });
  $("range").addEventListener("click", (e) => {
    const v = e.target.closest("button")?.dataset.v;
    if (v == null) return;
    win = atNow(PRESET[v]); store.set("span", win[1] - win[0]); draw();
  });
  $("now").addEventListener("click", () => { win = atNow(win[1] - win[0]); draw(); });
  $("sev").addEventListener("click", (e) => {
    const v = e.target.closest("button")?.dataset.v;
    if (!v) return;
    view.sev = view.sev.includes(v) ? view.sev.filter((s) => s !== v) : [...view.sev, v];
    store.set("sev", view.sev); draw();
  });
  window.addEventListener("resize", redraw);
  drawStats();
  draw();
})();
