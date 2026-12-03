// issues.html: the open count over time (stacked by severity) and one row per issue from opened to closed, on one time axis.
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
  const view = { status: store.get("status", "all"), sev: store.get("sev", SEV), range: store.get("range", 0), sort: store.get("sort", "o") };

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

  // ---- the shared time axis: [from, now] mapped onto [L, W − R] ----
  function frame(width) {
    // All: from the first issue (a 2 % margin before it); else the last `range` days
    const first = Math.min(NOW - 3600, ...issues.map((i) => i.o));
    const from = view.range ? NOW - view.range * DAY : first - (NOW - first) * 0.02;
    const L = Math.round(Math.min(340, Math.max(width < 560 ? 92 : 170, width * 0.3))), R = width < 560 ? 40 : 56;
    const x = (t) => L + ((t - from) / (NOW - from)) * (width - L - R);
    const HOUR = 3600, steps = [1, 2, 3, 6, 12].map((h) => h * HOUR).concat([1, 2, 7, 14, 30, 61, 91, 182].map((d) => d * DAY));
    const step = steps.find((s) => (s / (NOW - from)) * (width - L - R) >= 64) || 365 * DAY;
    const ticks = [];
    for (let t = Math.ceil(from / step) * step; t < NOW - step * 0.4; t += step) ticks.push(t);
    const label = step < DAY ? (t) => (t % DAY === 0 ? day(t) : clock(t)) : day;
    return { from, L, R, x, ticks, width, label };
  }
  function axis(g, f, y0, y1, labelY) {
    for (const t of f.ticks) {
      el("line", { class: "grid", x1: f.x(t), x2: f.x(t), y1: y0, y2: y1 }, g);
      el("text", { class: "ax", x: f.x(t), y: labelY, "text-anchor": "middle" }, g, f.label(t));
    }
    el("line", { class: "nowline", x1: f.x(NOW), x2: f.x(NOW), y1: y0, y2: y1 }, g);
    el("text", { class: "ax now", x: f.x(NOW), y: labelY, "text-anchor": "middle" }, g, "now");
  }

  // ---- open issues over time: step areas stacked high (bottom), mid, low ----
  function drawOpen(f) {
    const svg = $("open"), H = 168, top = 10, base = H - 26;
    svg.replaceChildren();
    svg.setAttribute("viewBox", `0 0 ${f.width} ${H}`);
    const series = C.openSeries(issues, NOW);
    let at = [0, 0, 0, 0];
    for (const r of series) if (r[0] <= f.from) at = r; else break;
    const last = series.length ? series[series.length - 1] : at;
    const pts = [[f.from, at[1], at[2], at[3]], ...series.filter((r) => r[0] > f.from), [NOW, last[1], last[2], last[3]]];
    const max = Math.max(1, ...pts.map((r) => r[1] + r[2] + r[3]));
    const nice = [1, 2, 5, 10, 20, 25, 50, 100, 200].find((s) => max / s <= 4) || 500;
    const top_ = Math.ceil(max / nice) * nice, y = (v) => base - (v / top_) * (base - top);
    for (let v = 0; v <= top_; v += nice) {
      el("line", { class: "grid", x1: f.L, x2: f.width - f.R, y1: y(v), y2: y(v) }, svg);
      el("text", { class: "ax", x: f.L - 8, y: y(v) + 4, "text-anchor": "end" }, svg, String(v));
    }
    axis(svg, f, top, base, H - 8);
    SEV.forEach((s, k) => { // layer k sits on the layers before it
      const lo = (r) => r.slice(1, 1 + k).reduce((a, b) => a + b, 0), hi = (r) => lo(r) + r[1 + k];
      let up = "", down = "";
      for (let j = 0; j < pts.length; j++) {
        const x0 = f.x(pts[j][0]), x1 = f.x(j + 1 < pts.length ? pts[j + 1][0] : NOW);
        up += `${j ? "L" : "M"}${x0},${y(hi(pts[j]))}L${x1},${y(hi(pts[j]))}`;
        down = `L${x1},${y(lo(pts[j]))}L${x0},${y(lo(pts[j]))}` + down;
      }
      el("path", { class: `lay ${s}`, d: up + down + "Z" }, svg);
    });
    const cursor = el("line", { class: "cursor", y1: top, y2: base, visibility: "hidden" }, svg);
    const hit = el("rect", { x: f.L, y: top, width: f.width - f.L - f.R, height: base - top, fill: "transparent" }, svg);
    hit.addEventListener("pointermove", (e) => {
      const r = svg.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * f.width;
      const t = f.from + ((px - f.L) / (f.width - f.L - f.R)) * (NOW - f.from);
      let row = pts[0];
      for (const p of pts) if (p[0] <= t) row = p;
      cursor.setAttribute("x1", px); cursor.setAttribute("x2", px); cursor.setAttribute("visibility", "visible");
      tip.innerHTML = `<div class="tc-h">${stamp(Math.round(t))}</div><dl><dt>open</dt><dd>${row[1] + row[2] + row[3]}</dd>` +
        SEV.map((s, k) => `<dt>${s}</dt><dd>${row[1 + k]}</dd>`).join("") + "</dl>";
      show(e);
    });
    hit.addEventListener("pointerleave", () => { cursor.setAttribute("visibility", "hidden"); tip.hidden = true; });
  }

  // ---- one row per issue: a bar from opened to closed (or to now) ----
  function rows(f) {
    const keep = issues.filter((i) => view.sev.includes(i.s) && i.end >= f.from &&
      (view.status === "all" || (view.status === "open") === (i.c == null)));
    const key = { o: (i) => i.o, n: (i) => i.n, dur: (i) => -(i.end - i.o) }[view.sort] || ((i) => i.o);
    return keep.sort((a, b) => key(a) - key(b) || a.n - b.n);
  }
  function drawGantt(f) {
    const svg = $("gantt"), list = rows(f), RH = 22, head = 4;
    svg.replaceChildren();
    const resolved = list.filter((i) => i.c != null && i.d).length, open = list.filter((i) => i.c == null).length;
    $("count").textContent = list.length
      ? `${list.length} issues: ${open} open, ${resolved} resolved, ${list.length - open - resolved} closed not planned. Click a row to open the issue.`
      : "No issue matches the filters in this range.";
    const H = head + Math.max(1, list.length) * RH + 26;
    svg.setAttribute("viewBox", `0 0 ${f.width} ${H}`);
    for (const tk of f.ticks) el("line", { class: "grid", x1: f.x(tk), x2: f.x(tk), y1: 0, y2: H - 22 }, svg);
    el("line", { class: "nowline", x1: f.x(NOW), x2: f.x(NOW), y1: 0, y2: H - 22 }, svg);
    const ax = $("gaxis"); // the axis row stays under the header while the rows scroll
    ax.replaceChildren();
    ax.setAttribute("viewBox", `0 0 ${f.width} 22`);
    for (const tk of f.ticks) el("text", { class: "ax", x: f.x(tk), y: 15, "text-anchor": "middle" }, ax, f.label(tk));
    el("text", { class: "ax now", x: f.x(NOW), y: 15, "text-anchor": "middle" }, ax, "now");
    for (const t of f.ticks) el("text", { class: "ax", x: f.x(t), y: H - 6, "text-anchor": "middle" }, svg, f.label(t));
    const chars = Math.floor((f.L - 52) / 6.7);
    list.forEach((i, r) => {
      const y = head + r * RH, a = el("a", { href: i.u, target: "_blank", rel: "noopener", class: "gantt-row" }, svg);
      const bg = el("rect", { class: "row", x: 0, y, width: f.width, height: RH }, a);
      el("text", { class: "num", x: 4, y: y + 15 }, a, `#${i.n}`);
      const title = i.t.length > chars ? i.t.slice(0, Math.max(4, chars - 1)) + "…" : i.t;
      if (chars >= 8) el("text", { class: `ttl${i.c != null ? " dim" : ""}`, x: 48, y: y + 15 }, a, title); // (a phone: the number only, the title in the card)
      const x0 = f.x(Math.max(i.o, f.from)), x1 = Math.max(x0 + 3, f.x(i.end));
      const state = i.c == null ? "open" : i.d ? "done" : "drop";
      el("rect", { class: `b ${i.s} ${state}`, x: x0, y: y + 6, width: x1 - x0, height: RH - 12, rx: 2 }, a);
      const label = dur(i.end - i.o) + (i.c == null ? " open" : "");
      if (x1 + 6 + label.length * 6 < f.width) el("text", { class: "tip-end", x: x1 + 6, y: y + 15 }, a, label);
      a.addEventListener("pointerenter", (e) => {
        bg.classList.add("on");
        const end = i.c == null ? `<dt>open for</dt><dd>${dur(NOW - i.o)}</dd>` :
          `<dt>${i.d ? "resolved" : "closed"}</dt><dd>${stamp(i.c)}</dd><dt>took</dt><dd>${dur(i.c - i.o)}</dd>`;
        tip.innerHTML = `<div class="tc-h"><i style="background:var(--${i.s})"></i>#${i.n} ${esc(i.t)}</div>` +
          `<dl><dt>opened</dt><dd>${stamp(i.o)}</dd>${end}</dl><div class="tc-t"><span class="tag ${i.s}">${i.s}</span>` +
          `<span class="tag">${i.c == null ? "open" : i.d ? "completed" : "not planned"}</span></div>`;
        show(e);
      });
      a.addEventListener("pointermove", (e) => { if (!tip.hidden) show(e); });
      a.addEventListener("pointerleave", () => { bg.classList.remove("on"); tip.hidden = true; });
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

  // ---- controls ----
  function sync() {
    for (const b of $("status").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === view.status));
    for (const b of $("range").querySelectorAll("button")) b.setAttribute("aria-pressed", String(Number(b.dataset.v) === view.range));
    for (const b of $("sev").querySelectorAll("button")) b.setAttribute("aria-pressed", String(view.sev.includes(b.dataset.v)));
    $("sort").value = view.sort;
  }
  function draw() {
    sync();
    const top = document.querySelector(".top"); // (on a phone the header scrolls away: the axis sticks to the top)
    document.documentElement.style.setProperty("--headh", `${getComputedStyle(top).position === "sticky" ? top.offsetHeight : 0}px`);
    const width = Math.max(320, $("open").parentElement.clientWidth); // drawn at the real width: text keeps its size, nothing scrolls sideways
    const f = frame(width);
    drawOpen(f);
    drawGantt(f);
  }
  $("status").addEventListener("click", (e) => { const v = e.target.closest("button")?.dataset.v; if (v) { view.status = v; store.set("status", v); draw(); } });
  $("range").addEventListener("click", (e) => { const v = e.target.closest("button")?.dataset.v; if (v != null) { view.range = Number(v); store.set("range", view.range); draw(); } });
  $("sev").addEventListener("click", (e) => {
    const v = e.target.closest("button")?.dataset.v;
    if (!v) return;
    view.sev = view.sev.includes(v) ? view.sev.filter((s) => s !== v) : [...view.sev, v];
    store.set("sev", view.sev); draw();
  });
  $("sort").addEventListener("change", (e) => { view.sort = e.target.value; store.set("sort", view.sort); draw(); });
  let pending = 0;
  window.addEventListener("resize", () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(draw); });
  drawStats();
  draw();
})();
