// The page: the map now (or at the playhead in History mode), three layers, zoom, hover cards, and the History dock.
"use strict";
(function () {
  const C = globalThis.codemapCore;
  const D = JSON.parse(document.getElementById("codemap-data").textContent);
  const commits = D.commits, N = commits.length;
  const $ = (id) => document.getElementById(id);
  const svg = $("map"), tl = $("tl"), tip = $("tip");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const { day, stamp } = C; // local time
  const num = (n) => Math.round(n).toLocaleString("en");
  const size = (b) => (b >= 1 << 20 ? (b / (1 << 20)).toFixed(1) + " MB" : b >= 1024 ? Math.round(b / 1024) + " KB" : b + " B");
  const store = {
    get(k, d) { try { const v = localStorage.getItem("codemap:" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("codemap:" + k, JSON.stringify(v)); } catch (e) { /* storage blocked: memory only */ } },
  };
  const SEV = ["high", "mid", "low"], sevOf = (s) => (SEV.includes(s) ? s : "low");
  const KINDS = ["code", "test", "data", "docs", "media"];

  // ---- history: times along the first-parent line, made non-decreasing (a rebased commit can carry an older date) ----
  const T = new Float64Array(N);
  for (let k = 0, m = -Infinity; k < N; k++) T[k] = m = Math.max(m, commits[k][0]);
  const kAtTime = (t) => { let lo = 0, hi = N - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (T[mid] <= t) lo = mid; else hi = mid - 1; } return lo; };
  const touches = C.touchIndex(D.paths.length, commits), pathIdx = new Map(D.paths.map((p, i) => [p, i]));
  const total = C.totals(commits);

  // ---- repo layer: every file at the newest commit; area = size over its kind's cap (1 = at the cap) ----
  const RL = D.repoLayer || { files: [], caps: [], units: [], outside: [], targets: {} };
  const units = new Map(RL.units.map((u) => [u.path, u]));
  const unitOf = (p) => { for (const u of RL.units) if (p.startsWith(u.path + "/")) return u.path; return null; };
  const repoSizes = new Map(), repoInfo = new Map();
  for (const [p, bytes, kind, bin, lines, weight, cap] of RL.files) {
    const w = weight == null ? bytes / (1 << 20) : weight; // a binary under a lines cap: weighed against 1 MB
    repoInfo.set(p, { bytes, kind, binary: !!bin, lines, weight: w, cap: RL.caps[cap] });
    const key = unitOf(p) || p;
    repoSizes.set(key, (repoSizes.get(key) || 0) + w);
  }
  const unitOver = new Map(RL.units.map((u) => [u.path, 0]));
  for (const [p, r] of repoInfo) { const u = unitOf(p); if (u && r.weight > 1) unitOver.set(u, unitOver.get(u) + 1); }
  const repoZones = D.zones.length && RL.outside.length
    ? [...D.zones, { id: "_outside", caption: "Outside the zones", paths: RL.outside, exclude: [] }] : D.zones;
  const zoneIdx = (zones, p) => { const z = C.zoneOf(zones, p); return z ? zones.indexOf(z) : -1; };
  const zoneStats = repoZones.map(() => ({ files: 0, bytes: 0, over: 0 }));
  for (const [p, r] of repoInfo) {
    const i = zoneIdx(repoZones, p);
    if (i >= 0) { zoneStats[i].files++; zoneStats[i].bytes += r.bytes; if (r.weight > 1) zoneStats[i].over++; }
  }

  // ---- owners ([[owner]] in the config): each with paths gets a colour in order; those without work across the map ----
  const OW = D.owners || [];
  const OCOL = []; { let k = 0; OW.forEach((o, i) => { OCOL[i] = o.paths.length ? k++ : -1; }); }
  const oc = (i) => `var(--o${OCOL[i] % 10})`;

  const view = { history: false, range: [0, N - 1], cursor: N - 1, playing: false, speed: store.get("speed", 30),
                 done: store.get("done", false), dot: store.get("dot", 1), layer: store.get("layer", "activity"),
                 zoom: store.get("zoom", 1), focus: -1 };
  const LAYERS = ["activity", "repo", "owners"];
  const layerOk = { activity: true, repo: RL.files.length > 0, owners: OW.some((o) => o.paths.length) };
  if (!layerOk[view.layer]) view.layer = "activity";
  const state = C.makeState(D.paths.length);
  let rank = null;
  const rerank = () => { rank = C.rankOf(C.linesMap(D.paths, C.seek(C.makeState(D.paths.length), commits, view.range[1]).lines), D.zones); };
  const tau = () => Math.min(Math.max((view.range[1] - view.range[0]) / 25, 6), 120);

  // ---- hover cards: structured data, rendered on demand ----
  let cards = [];
  const card = (c) => { cards.push(c); return ` data-c="${cards.length - 1}"`; };
  function cardHtml(c) {
    const rows = (c.rows || []).filter((r) => r[1] !== "" && r[1] != null)
      .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
    const tags = (c.tags || []).map(([t, tone]) => `<span class="tag ${tone || ""}">${esc(t)}</span>`).join("");
    return `<div class="tc-h">${c.swatch ? `<i style="background:${c.swatch}"></i>` : ""}${esc(c.title)}</div>` +
      (c.sub ? `<div class="tc-s">${esc(c.sub)}</div>` : "") + (rows ? `<dl>${rows}</dl>` : "") +
      (tags ? `<div class="tc-t">${tags}</div>` : "") + (c.list ? `<div class="tc-l">${esc(c.list)}</div>` : "");
  }
  const split = (p) => { const i = p.lastIndexOf("/"); return i < 0 ? ["", p] : [p.slice(0, i + 1), p.slice(i + 1)]; };

  // ---- header and legend ----
  const zc = (i) => `var(--zc${i % 6})`;
  function drawStats() {
    const open = C.issuesAt(D.issues, Infinity, 0, false); // the present: issues opened after the newest commit count too
    const by = Object.fromEntries(SEV.map((s) => [s, 0]));
    for (const e of open) by[sevOf(e.issue.s)]++;
    const split = SEV.map((s) => `<span><i style="background:var(--${s})"></i>${by[s]} ${s}</span>`).join("") +
      (view.done ? `<span><i class="ring"></i>${D.issues.filter((i) => i.c != null && i.d).length} completed</span>` : "");
    $("stats").innerHTML = `<div class="fig"><span class="label">Open issues</span><span class="n">${open.length}</span><span class="d">${split}</span></div>`;
  }
  function drawLegend() {
    let layer;
    if (view.layer === "repo") {
      layer = KINDS.map((k) => `<span><b style="background:var(--k-${k})"></b>${k}</span>`).join("") +
        `<span><b class="out"></b>over its cap</span><span>area = size ÷ cap for its type</span>`;
    } else if (view.layer === "owners") {
      const chip = (o, i) => `<button type="button" class="chip" data-o="${i}" aria-pressed="${view.focus === i}" title="${esc(o.summary)}">` +
        `<b class="${o.paths.length ? "" : "free"}"${o.paths.length ? ` style="background:${oc(i)}"` : ""}></b>${esc(o.id)} <span>${esc(o.name)}</span></button>`;
      const mapped = OW.map((o, i) => [o, i]).filter(([o]) => o.paths.length), free = OW.map((o, i) => [o, i]).filter(([o]) => !o.paths.length);
      layer = mapped.map(([o, i]) => chip(o, i)).join("") +
        (free.length ? `<span class="label">Across the map</span>` + free.map(([o, i]) => chip(o, i)).join("") : "") +
        (view.focus >= 0 ? `<span class="osum"><b>${esc(OW[view.focus].id)}</b> ${esc(OW[view.focus].summary || OW[view.focus].name)}</span>`
                         : `<span class="osum">Click an owner to show only their part</span>`);
    } else layer = `<span>earlier<span class="ramp"></span>just changed</span>`;
    const name = { activity: "Activity", repo: "Repo", owners: "Owners" }[view.layer];
    $("legend").innerHTML = `<span class="label">${name}</span>${layer}`; // issue colours: the counts in the header are their key
  }

  // ---- the map ----
  function dotSvg(e, cx, cy, r) {
    const i = e.issue, ring = e.state === "done", s = sevOf(i.s);
    const c = card({ title: `#${i.n}`, sub: i.t, rows: [["Severity", s], ["Opened", day(i.o)], ["Completed", ring ? day(i.c) : ""]],
                     tags: [[ring ? "completed" : "open", ring ? "" : s]], swatch: `var(--${s})` });
    return `<a href="${esc(i.u)}" target="_blank" rel="noopener"${c}>` +
      `<circle class="hit" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(r + 3.5).toFixed(1)}"/>` +
      `<circle class="dot ${s}${ring ? " ring" : ""}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}"/>` +
      (r >= 6 ? `<text class="dn${ring ? " ring " + s : ""}" x="${cx.toFixed(1)}" y="${(cy + r * 0.34).toFixed(1)}" text-anchor="middle" ` +
        `style="font-size:${(r * 0.92).toFixed(1)}px">${i.n}</text>` : "") + "</a>";
  }
  function codeCard(t) {
    const [dir, name] = split(t.path);
    if (t.dir) return { title: name + "/", sub: dir, rows: [["Lines", num(t.lines)]] };
    const i = pathIdx.get(t.path), last = i == null ? -1 : C.lastTouch(touches[i], view.cursor);
    const ago = last < 0 ? "" : view.cursor - last ? `${num(view.cursor - last)} commits before` : "in this commit";
    return { title: name, sub: dir, rows: [["Lines", num(t.lines)], ["Last change", last < 0 ? "" : stamp(commits[last][0])], ["", ago]] };
  }
  function repoCard(t) {
    const u = units.get(t.top);
    if (u) {
      const over = unitOver.get(u.path);
      return { title: split(u.path)[1] + "/", sub: split(u.path)[0], rows: [["Files", num(u.files)], ["Size", size(u.bytes)], ["README", u.readme ? "yes" : "no"]],
        tags: [["opens on GitHub", "link"], ...(over ? [[`${over} over cap`, "bad"]] : [])],
        list: u.plots.length ? "Plots: " + u.plots.slice(0, 6).join(", ") + (u.plots.length > 6 ? ` +${u.plots.length - 6}` : "") : "" };
    }
    const [dir, name] = split(t.path);
    if (t.dir) return { title: name + "/", sub: dir };
    const r = repoInfo.get(t.path);
    if (!r) return { title: name, sub: dir };
    const pct = Math.round(r.weight * 100);
    return { title: name, sub: dir, swatch: `var(--k-${KINDS[r.kind]})`,
      rows: [["Kind", KINDS[r.kind] + (r.binary ? " · binary" : "")], ["Lines", r.lines == null ? "" : num(r.lines)], ["Size", size(r.bytes)],
             ["Cap", `${r.cap} · ${pct}% used`]],
      tags: r.weight > 1 ? [["over its cap", "bad"], ...(r.binary || r.kind >= 2 ? [["Git LFS candidate", ""]] : [["split it", ""]])] : [] };
  }
  // ---- size: Fit lays the map out in the shape of the room under the header, then draws it to fit; zoom scales that ----
  const wrapEl = document.querySelector(".wrap"), topEl = document.querySelector(".top");
  function room() {
    const cs = getComputedStyle(wrapEl), sticky = getComputedStyle(topEl).position === "sticky";
    const w = wrapEl.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const h = window.innerHeight - (sticky ? topEl.offsetHeight : 0) - parseFloat(cs.paddingTop) -
      (view.history ? $("dock").offsetHeight + 8 : parseFloat(cs.paddingBottom));
    return { w: Math.max(w, 240), h: Math.max(h, 240) };
  }
  function draw() {
    cards = [];
    drawLegend(); // first: the legend's height is part of the room the map fits in
    C.seek(state, commits, view.cursor);
    const repoOn = view.layer === "repo", ownOn = view.layer === "owners";
    const zones = repoOn ? repoZones : D.zones, box = room(), fit = C.fitBands(zones.length || 1, box.w, box.h);
    const lay = repoOn ? C.layout(repoSizes, repoZones, null, fit) : C.layout(C.linesMap(D.paths, state.lines), D.zones, rank, fit);
    const now = view.history ? T[view.cursor] : Infinity;
    const r = 9.5 * view.dot, step = 21 * view.dot, k = view.cursor, tk = tau();
    const items = [], across = [], byN = new Map();
    for (const e of C.issuesAt(D.issues, now, view.history ? T[view.range[0]] : 0, view.done)) {
      const tg = C.target(lay, zones, e.issue.p);
      byN.set(e.issue.n, e);
      if (tg) items.push({ box: tg.box, id: e.issue.n }); else across.push(e);
    }
    const spots = C.placeDots(lay, items, r, step + 1);
    for (const it of items) if (!spots.has(it.id)) across.push(byN.get(it.id)); // no room anywhere on its chain
    const W = lay.width, perRow = Math.max(Math.floor((W - 140) / (step + 2)), 1);
    const head = across.length ? 14 + (step + 2) * Math.ceil(across.length / perRow) : 4;
    const out = [`<g transform="translate(0,${head.toFixed(1)})">`];
    lay.bands.forEach((b, bi) => {
      const name = b.zone ? b.zone.caption : D.repo, col = b.zone && b.zone.id !== "_outside" ? zc(bi) : "var(--muted)";
      const st = zoneStats[repoZones.indexOf(b.zone)] || { files: 0, bytes: 0, over: 0 };
      const amount = repoOn ? `${num(st.files)} files · ${size(st.bytes)}${st.over ? ` · ${st.over} over cap` : ""}` : `${num(b.lines)} lines`;
      const c = card({ title: name, swatch: col, rows: repoOn ? [["Files", num(st.files)], ["Size", size(st.bytes)], ["Over cap", st.over || ""]] : [["Lines", num(b.lines)]] });
      out.push(`<rect class="zone" x="${b.x}" y="${b.y.toFixed(1)}" width="${b.w}" height="${b.h.toFixed(1)}"${c}/>`,
        `<line class="zonerule" x1="${b.x}" x2="${b.x + b.w}" y1="${b.y.toFixed(1)}" y2="${b.y.toFixed(1)}" style="stroke:${col}"/>`,
        `<rect x="${b.x}" y="${(b.y + 8).toFixed(1)}" width="10" height="10" rx="2" style="fill:${col}"/>`,
        `<text class="cap" x="${b.x + 16}" y="${(b.y + 17).toFixed(1)}">${esc(name.toUpperCase())}</text>`,
        `<text class="capn" x="${b.x + b.w}" y="${(b.y + 17).toFixed(1)}" text-anchor="end">${amount}</text>`);
    });
    const heads = [], ownerAt = [];
    for (const t of lay.tiles) {
      let cls = t.dir ? "dir" : "mod", wrapA = null, fill = "";
      const after = [];
      let info;
      if (ownOn) {
        info = codeCard(t);
        const o = C.ownerOf(OW, t.path), parent = t.depth > 1 ? ownerAt[t.depth - 1] : -1;
        ownerAt[t.depth] = o;
        if (o >= 0) {
          info.rows.push(["Owner", `${OW[o].id} · ${OW[o].name}`]); info.list = OW[o].summary; info.swatch = oc(o);
          const lit = view.focus < 0 || view.focus === o;
          if (o !== parent && lit) heads.push([t, o]);
          if (!t.dir && lit) { cls += " owned"; fill = ` style="fill:${oc(o)}"`; }
        }
      } else if (repoOn) {
        info = repoCard(t);
        if (units.has(t.top)) { cls = "mod unit" + (unitOver.get(t.top) ? " over" : ""); wrapA = D.treeUrl + t.top; }
        else if (!t.dir) { const ri = repoInfo.get(t.path); if (ri) cls += ` k${ri.kind}${ri.weight > 1 ? " over" : ""}`; }
      } else {
        info = codeCard(t);
        if (!t.dir) {
          const i = pathIdx.get(t.path), h = i == null ? 0 : C.heat(k - C.lastTouch(touches[i], k), tk);
          if (h > 0.04) after.push(`<rect class="glow" x="${t.x.toFixed(1)}" y="${t.y.toFixed(1)}" width="${t.w.toFixed(1)}" height="${t.h.toFixed(1)}" rx="1" fill-opacity="${(0.12 + 0.8 * h).toFixed(2)}"/>`);
        }
      }
      const rect = `<rect class="tile ${cls} d${Math.min(t.depth, 3)}" x="${t.x.toFixed(1)}" y="${t.y.toFixed(1)}" width="${t.w.toFixed(1)}" ` +
        `height="${t.h.toFixed(1)}" rx="${t.dir ? 2 : 1}"${fill}${card(info)}/>`;
      out.push(wrapA ? `<a href="${esc(wrapA)}" target="_blank" rel="noopener">${rect}</a>` : rect, ...after);
      const isUnit = cls.includes("unit"), fs = (t.dir && t.depth === 1) || isUnit ? 11 : t.dir ? 10 : 9;
      if (t.w > t.name.length * fs * 0.6 + 6 && t.h > fs + 4)
        out.push(`<text class="tl ${isUnit ? "unit" : t.dir ? "dir" : "mod"}" x="${(t.x + 3).toFixed(1)}" y="${(t.y + fs + 1).toFixed(1)}" style="font-size:${fs}px">${esc(t.name)}</text>`);
    }
    for (const [t, o] of heads) {  // each owner's region: an outline in their colour and their id in the corner
      out.push(`<rect class="own" x="${t.x.toFixed(1)}" y="${t.y.toFixed(1)}" width="${t.w.toFixed(1)}" height="${t.h.toFixed(1)}" rx="2" style="stroke:${oc(o)}"/>`);
      const id = OW[o].id, bw = id.length * 7 + 10;
      if (t.w > bw + 6 && t.h > 18)
        out.push(`<rect class="ownb" x="${(t.x + t.w - bw - 2).toFixed(1)}" y="${(t.y + 2).toFixed(1)}" width="${bw}" height="15" rx="3" style="fill:${oc(o)}"/>`,
          `<text class="ownt" x="${(t.x + t.w - 2 - bw / 2).toFixed(1)}" y="${(t.y + 13.2).toFixed(1)}" text-anchor="middle">${esc(id)}</text>`);
    }
    for (const [n, p] of spots) out.push(dotSvg(byN.get(n), p.x, p.y, r));
    out.push("</g>");
    if (across.length) {
      out.push(`<text class="across" x="16" y="${(8 + step / 2 + 3.5).toFixed(1)}">ACROSS ZONES</text>`);
      across.sort((a, c) => a.issue.n - c.issue.n).forEach((e, j) =>
        out.push(dotSvg(e, 120 + (j % perRow) * (step + 2), 8 + step / 2 + Math.floor(j / perRow) * (step + 2), r)));
    }
    const H = head + lay.height;
    svg.setAttribute("viewBox", `0 0 ${W} ${H.toFixed(0)}`);
    svg.style.width = (W * Math.min(box.w / W, box.h / H) * view.zoom).toFixed(0) + "px";
    svg.innerHTML = out.join("");
    hide();
    if (view.history) drawDock();
  }

  // ---- hover / tap ----
  const hl = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  hl.setAttribute("class", "hl");
  const placeTip = (e) => {
    const w = tip.offsetWidth, h = tip.offsetHeight, vw = document.documentElement.clientWidth, vh = window.innerHeight;
    let x = e.clientX + 16, y = e.clientY + 16;
    if (x + w > vw - 8) x = e.clientX - 16 - w;
    if (y + h > vh - 8) y = e.clientY - 16 - h;
    tip.style.left = Math.max(x, 8) + window.scrollX + "px"; tip.style.top = Math.max(y, 8) + window.scrollY + "px";
  };
  function mark(el) {
    if (el.tagName !== "rect" || el.classList.contains("zone")) { hl.remove(); return; }
    for (const a of ["x", "y", "width", "height", "rx"]) hl.setAttribute(a, el.getAttribute(a) || 0);
    el.parentNode.appendChild(hl);
  }
  function hide() { tip.hidden = true; hl.remove(); }
  function show(el, e) {
    const c = cards[+el.getAttribute("data-c")];
    if (!c) return hide();
    tip.innerHTML = cardHtml(c);
    tip.hidden = false; placeTip(e); mark(el);
  }
  const target = (e) => e.target.closest("[data-c]");
  svg.addEventListener("pointerover", (e) => { if (e.pointerType !== "mouse") return; const el = target(e); el ? show(el, e) : hide(); });
  svg.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" && !tip.hidden) placeTip(e); });
  svg.addEventListener("pointerout", (e) => { if (e.pointerType === "mouse" && !svg.contains(e.relatedTarget)) hide(); });
  svg.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    const el = target(e);
    el && !(el.closest("a") && el.tagName !== "rect") ? show(el, e) : hide();
  });
  document.addEventListener("pointerdown", (e) => { if (!svg.contains(e.target) && !tl.contains(e.target) && e.target !== tl) hide(); });

  // ---- History mode: the dock with play, the commit at the playhead and the timeline ----
  // The scale is commits ago on a log or linear axis (core.lookback, the viewer's choice, kept): now at the right edge, the first commit
  // at the left. The window always ends now; dragging on the scale sets how far back it starts (kept per viewer), the knob scrubs inside it.
  const TL_H = 68, PAD = 8, TRACK_Y = 14, TRACK_H = 30;
  let L = C.lookback(N, store.get("scale", "log") === "linear");
  let tlW = 800, ticks = null;
  const inner = () => tlW - 2 * PAD;
  const xOf = (k) => PAD + (1 - L.u(k)) * inner();
  const kOf = (x) => L.k(1 - (x - PAD) / inner());
  const startOf = (w) => Math.max(0, N - Math.max(2, Math.min(w, N)));  // a window of w commits ending now
  const ago = (k) => N - 1 - k;
  function backdrop() {
    const n = Math.max(Math.floor(inner()), 2), max = Math.max(...total, 1), pts = [];
    for (let i = 0; i <= n; i++) pts.push(`${(PAD + i).toFixed(1)},${(TRACK_Y + TRACK_H - (total[kOf(PAD + i)] / max) * (TRACK_H - 2)).toFixed(1)}`);
    const line = "M" + pts.join(" L");
    const parts = [`<path class="area" d="${line} L${(PAD + n).toFixed(1)},${TRACK_Y + TRACK_H} L${PAD},${TRACK_Y + TRACK_H} Z"/>`, `<path class="line" d="${line}"/>`];
    const tick = (x, label, cls) => {
      parts.push(`<line class="tick" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${TRACK_Y + TRACK_H}" y2="${TRACK_Y + TRACK_H + 4}"/>`);
      if (label) parts.push(`<text class="tt${cls ? " " + cls : ""}" x="${x.toFixed(1)}" y="${TL_H - 6}">${label}</text>`);
    };
    const short = (b) => (b >= 1000 && b % 100 === 0 ? `${b / 1000}k` : num(b));
    for (const b of L.ticks(56 / inner())) {
      const x = xOf(N - 1 - b);
      if (x > PAD + 70 && x < tlW - PAD - 34) tick(x, short(b));
    }
    tick(PAD, day(T[0]), "first");
    tick(tlW - PAD, "now", "now");
    for (const i of D.issues) {
      if (i.o >= T[0]) parts.push(`<circle class="im ${sevOf(i.s)}" cx="${xOf(kAtTime(i.o)).toFixed(1)}" cy="6" r="2.6"/>`);
      if (i.c != null && i.d && i.c >= T[0]) parts.push(`<circle class="im ring ${sevOf(i.s)}" cx="${xOf(kAtTime(i.c)).toFixed(1)}" cy="6" r="2.6"/>`);
    }
    return parts.join("");
  }
  function drawDock() {
    const w = Math.max(tl.clientWidth || 800, 200);
    if (w !== tlW || !ticks) { tlW = w; ticks = backdrop(); }
    const xa = xOf(view.range[0]), xp = xOf(view.cursor), whole = view.range[0] === 0;
    tl.setAttribute("viewBox", `0 0 ${tlW} ${TL_H}`);
    tl.innerHTML = ticks +
      `<rect class="veil" x="0" y="${TRACK_Y - 4}" width="${Math.max(xa, 0).toFixed(1)}" height="${TRACK_H + 8}"/>` +
      `<rect class="grip" x="${(xa - 3.5).toFixed(1)}" y="${TRACK_Y - 3}" width="7" height="${TRACK_H + 6}" rx="2"/>` +
      `<line class="gripline" x1="${xa.toFixed(1)}" x2="${xa.toFixed(1)}" y1="${TRACK_Y + 8}" y2="${TRACK_Y + TRACK_H - 8}"/>` +
      `<line class="head" x1="${xp.toFixed(1)}" x2="${xp.toFixed(1)}" y1="${TRACK_Y - 6}" y2="${TRACK_Y + TRACK_H + 2}"/>` +
      `<circle class="knob" cx="${xp.toFixed(1)}" cy="${TRACK_Y + TRACK_H + 2}" r="6"/>`;
    const c = commits[view.cursor];
    $("at").innerHTML = `<a href="${esc(D.commitUrl + c[1])}" target="_blank" rel="noopener">${esc(c[1].slice(0, 8))}</a>` +
      `<time>${stamp(c[0])}</time><span class="subj" title="${esc(c[2])}">${esc(c[2])}</span>`;
    $("pos").textContent = ago(view.cursor) ? `${num(ago(view.cursor))} ago` : "now";
    const n = N - view.range[0];
    $("rng").textContent = whole ? `Whole history · ${num(N)} commits since ${day(T[0])}` : `Last ${num(n)} commits · since ${day(T[view.range[0]])}`;
    tl.setAttribute("aria-valuenow", String(n));
    tl.setAttribute("aria-valuetext", `${num(n)} commits back, since ${day(T[view.range[0]])}; playhead ${c[1].slice(0, 8)}, ${stamp(c[0])}`);
  }
  function commitTip(e, k) {
    const c = commits[k];
    tip.innerHTML = cardHtml({ title: c[1].slice(0, 8), sub: c[2], rows: [["When", stamp(c[0])], ["Commits ago", ago(k) ? num(ago(k)) : "now"]] });
    tip.hidden = false; placeTip(e);
  }
  // Set how far back the window starts (a window of `w` commits ending now); kept for the next visit.
  function setWindow(w, settle) {
    view.range = [startOf(w), N - 1];
    if (settle) { store.set("window", N - view.range[0]); rerank(); view.cursor = view.range[0]; draw(); } else drawDock();
  }
  let drag = null;
  const px = (e) => { const b = tl.getBoundingClientRect(); return ((e.clientX - b.left) / b.width) * tlW; };
  const py = (e) => { const b = tl.getBoundingClientRect(); return ((e.clientY - b.top) / b.height) * TL_H; };
  const onKnob = (e) => Math.hypot(px(e) - xOf(view.cursor), py(e) - (TRACK_Y + TRACK_H + 2)) <= 11;  // the knob, not the handle it may sit on
  tl.addEventListener("pointerdown", (e) => {
    const x = px(e);
    tl.setPointerCapture(e.pointerId);
    pause();
    if (onKnob(e)) drag = "head";
    else { drag = "from"; setWindow(N - kOf(x), false); commitTip(e, view.range[0]); }
    e.preventDefault();
  });
  tl.addEventListener("pointermove", (e) => {
    const k = kOf(px(e));
    if (!drag) { if (e.pointerType === "mouse") commitTip(e, k); return; }
    if (drag === "head") { view.cursor = Math.max(k, view.range[0]); commitTip(e, view.cursor); draw(); return; }
    setWindow(N - k, false); commitTip(e, view.range[0]);
  });
  tl.addEventListener("pointerleave", (e) => { if (!drag && e.pointerType === "mouse") tip.hidden = true; });
  tl.addEventListener("pointerup", () => {
    if (!drag) return;
    const d = drag; drag = null; tip.hidden = true;
    if (d === "from") setWindow(N - view.range[0], true);
  });
  tl.addEventListener("pointercancel", () => { drag = null; tip.hidden = true; });

  const PLAY = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.5v11l9.5-5.5z"/></svg>';
  const PAUSE = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 1.5h3.2v11H2.5zM8.3 1.5h3.2v11H8.3z"/></svg>';
  let last = 0, carry = 0;
  function frame(ts) {
    if (!view.playing) return;
    carry += ((ts - last) / 1000) * view.speed;
    last = ts;
    const n = Math.floor(carry);
    if (n > 0) { carry -= n; view.cursor = Math.min(view.cursor + n, view.range[1]); draw(); }
    if (view.cursor >= view.range[1]) { pause(); return; }
    requestAnimationFrame(frame);
  }
  function play() {
    if (view.cursor < view.range[0] || view.cursor >= view.range[1]) view.cursor = view.range[0];
    view.playing = true; carry = 0; last = performance.now();
    $("play").innerHTML = PAUSE; $("play").setAttribute("aria-label", "Pause");
    draw();
    requestAnimationFrame(frame);
  }
  function pause() {
    if (!view.playing) return;
    view.playing = false;
    $("play").innerHTML = PLAY; $("play").setAttribute("aria-label", "Play");
  }
  function step(dk) { pause(); view.cursor = Math.max(view.range[0], Math.min(N - 1, view.cursor + dk)); draw(); }

  // History is a mode: it shows the Activity layer through time; leaving it returns to the newest commit.
  function setHistory(on) {
    pause();
    view.history = on;
    document.body.classList.toggle("history", on);
    $("history").setAttribute("aria-pressed", String(on));
    $("dock").hidden = !on;
    if (on) { if (view.layer !== "activity") setLayer("activity", false); ticks = null; view.range = [startOf(store.get("window", N)), N - 1]; rerank(); view.cursor = N - 1; }
    else { view.range = [0, N - 1]; view.cursor = N - 1; rank = null; rerank(); }
    for (const x of ["repo", "owners"]) $("layer-" + x).disabled = on || !layerOk[x];
    draw();
  }
  function setLayer(l, redraw = true) {
    view.layer = l; store.set("layer", l); view.focus = -1;
    for (const x of LAYERS) $("layer-" + x).setAttribute("aria-pressed", String(l === x));
    if (redraw) draw();
  }

  // ---- controls ----
  $("history").addEventListener("click", () => setHistory(!view.history));
  $("exit").addEventListener("click", () => setHistory(false));
  $("play").addEventListener("click", () => (view.playing ? pause() : play()));
  $("speed").value = String(view.speed);
  $("scale").value = L.linear ? "linear" : "log";
  $("scale").addEventListener("change", (e) => {
    L = C.lookback(N, e.target.value === "linear"); store.set("scale", e.target.value);
    tl.setAttribute("aria-label", `How far back: drag on the scale (commits ago, ${e.target.value}) to set where the replay starts; it always ends now. Drag the blue knob to move through it`);
    ticks = null; if (view.history) drawDock();
  });
  $("speed").addEventListener("change", (e) => { view.speed = +e.target.value; store.set("speed", view.speed); });
  $("done").checked = view.done;
  $("done").addEventListener("change", (e) => { view.done = e.target.checked; store.set("done", view.done); drawStats(); draw(); });
  $("dot").value = String(view.dot);
  $("dot").addEventListener("input", (e) => { view.dot = +e.target.value; store.set("dot", view.dot); draw(); });
  for (const l of LAYERS) {
    $("layer-" + l).addEventListener("click", () => setLayer(l));
    if (!layerOk[l]) { $("layer-" + l).disabled = true; $("layer-" + l).title = "No data for this layer"; }
  }
  $("legend").addEventListener("click", (e) => {
    const b = e.target.closest(".chip");
    if (b) { const i = +b.dataset.o; view.focus = view.focus === i ? -1 : i; draw(); }
  });

  // Zoom: a factor on Fit (1 = the whole map in the window), kept per viewer; the point at the middle of the window stays put.
  const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4];
  function setZoom(z) {
    z = Math.min(Math.max(z, ZOOMS[0]), ZOOMS[ZOOMS.length - 1]);
    const b = svg.getBoundingClientRect(), mx = innerWidth / 2, my = innerHeight / 2;
    const fx = (mx - b.left) / b.width, fy = (my - b.top) / b.height;
    view.zoom = z; store.set("zoom", z); zoomLabel(); draw();
    const a = svg.getBoundingClientRect();
    wrapEl.scrollLeft += a.left + fx * a.width - mx; window.scrollBy(0, a.top + fy * a.height - my);
  }
  const zoomStep = (d) => {
    const i = ZOOMS.findIndex((z) => z >= view.zoom - 1e-6);
    const at = i < 0 ? ZOOMS.length - 1 : i, exact = Math.abs(ZOOMS[at] - view.zoom) < 1e-6;
    setZoom(ZOOMS[Math.min(Math.max(d > 0 ? (exact ? at + 1 : at) : at - 1, 0), ZOOMS.length - 1)]);
  };
  function zoomLabel() { $("zoom-fit").textContent = Math.abs(view.zoom - 1) < 1e-6 ? "Fit" : Math.round(view.zoom * 100) + "%"; }
  $("zoom-in").addEventListener("click", () => zoomStep(1));
  $("zoom-out").addEventListener("click", () => zoomStep(-1));
  $("zoom-fit").addEventListener("click", () => setZoom(1));
  let pinch = 0;
  wrapEl.addEventListener("wheel", (e) => {  // trackpad pinch and Ctrl/⌘ + wheel zoom the map, not the page
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    pinch += e.deltaY;
    if (Math.abs(pinch) > 40) { zoomStep(pinch < 0 ? 1 : -1); pinch = 0; }
  }, { passive: false });
  zoomLabel();

  document.addEventListener("keydown", (e) => {
    if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.target.closest("input,select,textarea")) {
      if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomStep(1); return; }
      if (e.key === "-" || e.key === "_") { e.preventDefault(); zoomStep(-1); return; }
      if (e.key === "0") { e.preventDefault(); setZoom(1); return; }
      if (e.key === "Escape" && !view.history && view.focus >= 0) { view.focus = -1; draw(); return; }
    }
    if (!view.history || (e.target.closest("input,select,button,textarea,a") && e.target !== tl)) return;
    if (e.key === " ") { e.preventDefault(); view.playing ? pause() : play(); }
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); step((e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 10 : 1)); }
    else if (e.key === "Home") { e.preventDefault(); step(-N); }
    else if (e.key === "End") { e.preventDefault(); step(N); }
    else if (e.key === "Escape") setHistory(false);
  });
  let sized = 0;
  window.addEventListener("resize", () => { ticks = null; cancelAnimationFrame(sized); sized = requestAnimationFrame(draw); });

  rerank();
  setLayer(view.layer, false);
  drawStats();
  draw();
})();
