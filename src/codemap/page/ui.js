// The page: the map at the playhead, the transport dock (play, commit, timeline) and the map controls. Data: #codemap-data.
"use strict";
(function () {
  const C = globalThis.codemapCore;
  const D = JSON.parse(document.getElementById("codemap-data").textContent);
  const commits = D.commits, N = commits.length;
  const $ = (id) => document.getElementById(id);
  const svg = $("map"), tl = $("tl"), tip = $("tip");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = (t) => { const d = new Date(t * 1000); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
  const stamp = (t) => { const d = new Date(t * 1000); return `${day(t)}, ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`; };
  const num = (n) => n.toLocaleString("en");
  const store = {
    get(k, d) { try { const v = localStorage.getItem("codemap:" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("codemap:" + k, JSON.stringify(v)); } catch (e) { /* storage blocked: memory only */ } },
  };
  const SEV = ["high", "mid", "low"];
  const sevOf = (s) => (SEV.includes(s) ? s : "low");

  // times along the first-parent line, made non-decreasing (a rebased commit can carry an older date)
  const T = new Float64Array(N);
  for (let k = 0, m = -Infinity; k < N; k++) T[k] = m = Math.max(m, commits[k][0]);
  const kAtTime = (t) => { let lo = 0, hi = N - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (T[mid] <= t) lo = mid; else hi = mid - 1; } return lo; };
  const touches = C.touchIndex(D.paths.length, commits), pathIdx = new Map(D.paths.map((p, i) => [p, i]));
  const total = C.totals(commits);
  const hasTests = !!(D.tests && Object.keys(D.tests).length);

  const view = { range: [0, N - 1], cursor: N - 1, playing: false, speed: store.get("speed", 30), done: store.get("done", false),
                 dot: store.get("dot", 1), layer: hasTests ? store.get("layer", "activity") : "activity" };
  const state = C.makeState(D.paths.length);
  let rank = null;
  const rerank = () => { rank = C.rankOf(C.linesMap(D.paths, C.seek(C.makeState(D.paths.length), commits, view.range[1]).lines), D.zones); };
  const tau = () => Math.min(Math.max((view.range[1] - view.range[0]) / 25, 6), 120);

  // ---- header: the present (newest commit), whatever the playhead shows ----
  function drawStats() {
    const open = C.issuesAt(D.issues, T[N - 1], 0, false);
    const by = Object.fromEntries(SEV.map((s) => [s, 0]));
    for (const e of open) by[sevOf(e.issue.s)]++;
    let html = `<span><b>${open.length}</b> open issues</span>` +
      SEV.map((s) => `<span><i style="background:var(--${s})"></i>${by[s]} ${s}</span>`).join("");
    if (hasTests) {
      let f = 0, p = 0;
      for (const r of Object.values(D.tests)) { p += r[1]; f += r[2]; }
      html += `<span class="${f ? "bad" : ""}">tests <b>${num(f)}</b> failing · ${num(p)} passing</span>`;
    }
    $("stats").innerHTML = html;
  }
  function drawLegend() {
    const sev = SEV.map((s) => `<span><i style="background:var(--${s})"></i>${s}</span>`).join("");
    const done = view.done ? `<span><i class="ring"></i>completed</span>` : "";
    const layer = view.layer === "tests"
      ? `<span><b style="background:var(--pass);opacity:.45"></b>tests pass</span><span><b style="background:var(--fail)"></b>tests fail</span>` +
        `<span>${view.cursor === N - 1 ? "newest report " + esc((D.testsNewest || "").slice(0, 16).replace("T", " ")) : "test results are shown at the newest commit"}</span>`
      : `<span>earlier<span class="ramp"></span>just changed</span>`;
    $("legend").innerHTML = `<span class="label">Issues</span>${sev}${done}<span class="label">${view.layer === "tests" ? "Tests" : "Activity"}</span>${layer}`;
  }

  // ---- the map ----
  function dotSvg(e, cx, cy, r) {
    const i = e.issue, ring = e.state === "done", s = sevOf(i.s);
    const t = esc(`#${i.n} · ${i.t}\n${i.s} · opened ${day(i.o)}${ring ? " · completed " + day(i.c) : ""}`);
    return `<a href="${esc(i.u)}" target="_blank" rel="noopener" data-tip="${t}">` +
      `<circle class="hit" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(r + 3.5).toFixed(1)}"/>` +
      `<circle class="dot ${s}${ring ? " ring" : ""}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}"/>` +
      (r >= 6 ? `<text class="dn${ring ? " ring " + s : ""}" x="${cx.toFixed(1)}" y="${(cy + r * 0.34).toFixed(1)}" text-anchor="middle" ` +
        `style="font-size:${(r * 0.92).toFixed(1)}px">${i.n}</text>` : "") + "</a>";
  }
  function fileTip(t) {
    const i = pathIdx.get(t.path), last = i == null ? -1 : C.lastTouch(touches[i], view.cursor);
    let s = `${t.path}\n${num(t.lines)} lines`;
    if (last >= 0) s += ` · last changed ${stamp(commits[last][0])} (${view.cursor - last ? num(view.cursor - last) + " commits before" : "this commit"})`;
    const r = D.tests && D.tests[t.path];
    if (r && view.cursor === N - 1)
      s += "\ntests: " + [[r[2], "failed"], [r[1], "passed"], [r[3], "skipped"]].filter((x) => x[0]).map((x) => x[0] + " " + x[1]).join(", ");
    return s;
  }
  function dirFails(t) {
    const pre = t.top + "/";
    for (const f in D.tests) if (D.tests[f][0] === "fail" && f.startsWith(pre)) return true;
    return false;
  }
  function draw() {
    C.seek(state, commits, view.cursor);
    const lay = C.layout(C.linesMap(D.paths, state.lines), D.zones, rank);
    const now = T[view.cursor], latest = view.cursor === N - 1, testsOn = view.layer === "tests" && latest && hasTests;
    const r = 9.5 * view.dot, step = 21 * view.dot, k = view.cursor, tk = tau();
    const groups = new Map(), across = [];
    for (const e of C.issuesAt(D.issues, now, T[view.range[0]], view.done)) {
      const tg = C.target(lay, D.zones, e.issue.p);
      if (!tg) { across.push(e); continue; }
      if (!groups.has(tg.box)) groups.set(tg.box, []);
      groups.get(tg.box).push(e);
    }
    const W = lay.width, perRow = Math.max(Math.floor((W - 140) / (step + 2)), 1);
    const head = across.length ? 14 + (step + 2) * Math.ceil(across.length / perRow) : 4;
    const H = head + lay.height;
    const out = [`<g transform="translate(0,${head.toFixed(1)})">`];
    for (const b of lay.bands) {
      const name = b.zone ? b.zone.caption : D.repo;
      out.push(`<rect class="zone" x="${b.x}" y="${b.y.toFixed(1)}" width="${b.w}" height="${b.h.toFixed(1)}" data-tip="${esc(name + "\n" + num(b.lines) + " lines")}"/>`,
        `<line class="zonerule" x1="${b.x}" x2="${b.x + b.w}" y1="${b.y.toFixed(1)}" y2="${b.y.toFixed(1)}"/>`,
        `<text class="cap" x="${b.x}" y="${(b.y + 17).toFixed(1)}">${esc(name.toUpperCase())}</text>`,
        `<text class="capn" x="${b.x + b.w}" y="${(b.y + 17).toFixed(1)}" text-anchor="end">${num(b.lines)} lines</text>`);
    }
    for (const t of lay.tiles) {
      let cls = t.dir ? "dir" : "mod", glow = "";
      if (testsOn) {
        if (t.dir) { if (dirFails(t)) cls += " fail"; }
        else if (D.tests[t.path] && D.tests[t.path][0] !== "skip") cls += " " + D.tests[t.path][0];
      } else if (!t.dir) {
        const i = pathIdx.get(t.path), h = i == null ? 0 : C.heat(k - C.lastTouch(touches[i], k), tk);
        if (h > 0.04) glow = `<rect class="glow" x="${t.x.toFixed(1)}" y="${t.y.toFixed(1)}" width="${t.w.toFixed(1)}" height="${t.h.toFixed(1)}" rx="1" fill-opacity="${(0.12 + 0.8 * h).toFixed(2)}"/>`;
      }
      const tipText = t.dir ? `${t.path}/\n${num(t.lines)} lines` : fileTip(t);
      out.push(`<rect class="tile ${cls} d${Math.min(t.depth, 3)}" x="${t.x.toFixed(1)}" y="${t.y.toFixed(1)}" width="${t.w.toFixed(1)}" ` +
        `height="${t.h.toFixed(1)}" rx="${t.dir ? 2 : 1}" data-tip="${esc(tipText)}"/>` + glow);
      const fs = t.dir && t.depth === 1 ? 11 : t.dir ? 10 : 9;
      if (t.w > t.name.length * fs * 0.6 + 6 && t.h > fs + 4)
        out.push(`<text class="tl ${t.dir ? "dir" : "mod"}" x="${(t.x + 3).toFixed(1)}" y="${(t.y + fs + 1).toFixed(1)}" style="font-size:${fs}px">${esc(t.name)}</text>`);
    }
    for (const [box, items] of groups) {
      const b = C.dotBox(lay, box, items.length, step), per = Math.max(Math.floor((b.w - 14 * view.dot) / step), 1);
      const y0 = b.top === undefined ? b.y + 30 : b.y + 11 * view.dot;
      items.sort((a, c) => a.issue.n - c.issue.n).forEach((e, j) =>
        out.push(dotSvg(e, b.x + b.w - 12 * view.dot - (j % per) * step, y0 + Math.floor(j / per) * step, r)));
    }
    out.push("</g>");
    if (across.length) {
      out.push(`<text class="across" x="16" y="${(8 + step / 2 + 3.5).toFixed(1)}">ACROSS ZONES</text>`);
      across.sort((a, c) => a.issue.n - c.issue.n).forEach((e, j) =>
        out.push(dotSvg(e, 120 + (j % perRow) * (step + 2), 8 + step / 2 + Math.floor(j / perRow) * (step + 2), r)));
    }
    svg.setAttribute("viewBox", `0 0 ${W} ${H.toFixed(0)}`);
    svg.innerHTML = out.join("");
    if (hovered && !tip.hidden) hide();

    const c = commits[k];
    $("at").innerHTML = `<a href="${esc(D.commitUrl + c[1])}" target="_blank" rel="noopener">${esc(c[1].slice(0, 8))}</a>` +
      `<time>${stamp(c[0])}</time><span class="subj" title="${esc(c[2])}">${esc(c[2])}</span>`;
    $("pos").textContent = `${num(k + 1)} / ${num(N)}`;
    $("rng").textContent = view.range[0] === 0 && view.range[1] === N - 1 ? "whole history"
      : `${day(T[view.range[0]])} – ${day(T[view.range[1]])} · ${num(view.range[1] - view.range[0] + 1)} commits`;
    $("full").disabled = view.range[0] === 0 && view.range[1] === N - 1;
    tl.setAttribute("aria-valuenow", String(k + 1));
    tl.setAttribute("aria-valuetext", `${c[1].slice(0, 8)}, ${stamp(c[0])}`);
    drawLegend();
    drawTimeline();
  }

  // ---- hover / tap on the map: tooltip and an outline on the tile, folder or zone ----
  let hovered = null;
  const hl = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  hl.setAttribute("class", "hl");
  const placeTip = (e) => {
    const w = tip.offsetWidth, x = e.pageX + 14 + w > window.scrollX + document.documentElement.clientWidth ? e.pageX - 14 - w : e.pageX + 14;
    tip.style.left = Math.max(x, 4) + "px"; tip.style.top = e.pageY + 14 + "px";
  };
  function mark(el) {
    if (el.tagName !== "rect" || el.classList.contains("zone")) { hl.remove(); return; }
    for (const a of ["x", "y", "width", "height", "rx"]) hl.setAttribute(a, el.getAttribute(a) || 0);
    el.parentNode.appendChild(hl);
  }
  function hide() { tip.hidden = true; hl.remove(); hovered = null; }
  function show(el, e) { hovered = el; tip.textContent = el.getAttribute("data-tip"); tip.hidden = false; placeTip(e); mark(el); }
  svg.addEventListener("pointerover", (e) => { if (e.pointerType !== "mouse") return; const el = e.target.closest("[data-tip]"); el ? show(el, e) : hide(); });
  svg.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" && !tip.hidden) placeTip(e); });
  svg.addEventListener("pointerout", (e) => { if (e.pointerType === "mouse" && !svg.contains(e.relatedTarget)) hide(); });
  svg.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    const el = e.target.closest("[data-tip]");
    el && !el.closest("a") ? show(el, e) : hide();
  });
  document.addEventListener("pointerdown", (e) => { if (!svg.contains(e.target) && e.target !== tl && !tl.contains(e.target)) hide(); });

  // ---- the timeline: commits spaced evenly, code size as the backdrop, issues above, ticks per day below ----
  const TL_H = 68, PAD = 8, TRACK_Y = 14, TRACK_H = 30;
  let tlW = 800, ticks = null;
  const xOf = (k) => PAD + (N > 1 ? k / (N - 1) : 0) * (tlW - 2 * PAD);
  const kOf = (x) => Math.max(0, Math.min(N - 1, Math.round(((x - PAD) / (tlW - 2 * PAD)) * (N - 1))));
  function backdrop() {
    const n = Math.max(Math.floor(tlW - 2 * PAD), 2), max = Math.max(...total, 1), pts = [];
    for (let i = 0; i <= n; i++) {
      const k = Math.round((i / n) * (N - 1));
      pts.push(`${(PAD + i).toFixed(1)},${(TRACK_Y + TRACK_H - (total[k] / max) * (TRACK_H - 2)).toFixed(1)}`);
    }
    const line = "M" + pts.join(" L");
    const area = `${line} L${(PAD + n).toFixed(1)},${TRACK_Y + TRACK_H} L${PAD},${TRACK_Y + TRACK_H} Z`;
    // day ticks; labels thinned to stay 64px apart, month starts kept
    const days = [];
    let prev = "";
    for (let k = 0; k < N; k++) { const d = day(T[k]); if (d !== prev) { days.push([k, d]); prev = d; } }
    const parts = [`<path class="area" d="${area}"/>`, `<path class="line" d="${line}"/>`];
    let lastX = -1e9;
    for (const [k, d] of days) {
      const x = xOf(k), month = d.endsWith(" 1") || k === 0;
      parts.push(`<line class="tick" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${TRACK_Y + TRACK_H}" y2="${TRACK_Y + TRACK_H + 4}"/>`);
      if (x - lastX >= 64 && x < tlW - 40) { parts.push(`<text class="tt${month ? " m" : ""}" x="${x.toFixed(1)}" y="${TL_H - 6}">${d}</text>`); lastX = x; }
    }
    for (const i of D.issues) {
      if (i.o >= T[0]) parts.push(`<circle class="im ${sevOf(i.s)}" cx="${xOf(kAtTime(i.o)).toFixed(1)}" cy="6" r="2.6"><title>#${i.n} opened</title></circle>`);
      if (i.c != null && i.d && i.c >= T[0]) parts.push(`<circle class="im ring ${sevOf(i.s)}" cx="${xOf(kAtTime(i.c)).toFixed(1)}" cy="6" r="2.6"><title>#${i.n} completed</title></circle>`);
    }
    return parts.join("");
  }
  function drawTimeline() {
    const w = Math.max(tl.clientWidth || 800, 200);
    if (w !== tlW || !ticks) { tlW = w; ticks = backdrop(); }
    const xa = xOf(view.range[0]), xb = xOf(view.range[1]), xp = xOf(view.cursor);
    const grip = (x) => `<rect class="grip" x="${(x - 3.5).toFixed(1)}" y="${TRACK_Y - 3}" width="7" height="${TRACK_H + 6}" rx="2"/>` +
      `<line class="gripline" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${TRACK_Y + 8}" y2="${TRACK_Y + TRACK_H - 8}"/>`;
    const whole = view.range[0] === 0 && view.range[1] === N - 1;
    tl.setAttribute("viewBox", `0 0 ${tlW} ${TL_H}`);
    tl.innerHTML = ticks +
      `<rect class="veil" x="0" y="${TRACK_Y - 4}" width="${Math.max(xa, 0).toFixed(1)}" height="${TRACK_H + 8}"/>` +
      `<rect class="veil" x="${xb.toFixed(1)}" y="${TRACK_Y - 4}" width="${Math.max(tlW - xb, 0).toFixed(1)}" height="${TRACK_H + 8}"/>` +
      (whole ? "" : `<rect class="sel" x="${xa.toFixed(1)}" y="${TRACK_Y - 3}" width="${Math.max(xb - xa, 0.5).toFixed(1)}" height="${TRACK_H + 6}"/>` + grip(xa) + grip(xb)) +
      `<line class="head" x1="${xp.toFixed(1)}" x2="${xp.toFixed(1)}" y1="${TRACK_Y - 6}" y2="${TRACK_Y + TRACK_H + 2}"/>` +
      `<circle class="knob" cx="${xp.toFixed(1)}" cy="${TRACK_Y + TRACK_H + 2}" r="6"/>`;
  }
  let drag = null;
  const px = (e) => { const b = tl.getBoundingClientRect(); return ((e.clientX - b.left) / b.width) * tlW; };
  function commitTip(e, k) {
    const c = commits[k];
    tip.textContent = `${c[1].slice(0, 8)} · ${stamp(c[0])}\n${c[2]}`;
    tip.hidden = false;
    placeTip(e);
  }
  tl.addEventListener("pointerdown", (e) => {
    const x = px(e), xa = xOf(view.range[0]), xb = xOf(view.range[1]), xp = xOf(view.cursor);
    const whole = view.range[0] === 0 && view.range[1] === N - 1;
    tl.setPointerCapture(e.pointerId);
    pause();
    if (Math.abs(x - xp) <= 9) drag = { kind: "head" };
    else if (!whole && Math.abs(x - xa) <= 7) drag = { kind: "edge", which: 0 };
    else if (!whole && Math.abs(x - xb) <= 7) drag = { kind: "edge", which: 1 };
    else drag = { kind: "brush", x0: x, moved: false };
    e.preventDefault();
  });
  tl.addEventListener("pointermove", (e) => {
    const x = px(e), k = kOf(x);
    if (!drag) { if (e.pointerType === "mouse") commitTip(e, k); return; }
    commitTip(e, k);
    if (drag.kind === "head") { view.cursor = k; draw(); return; }
    if (drag.kind === "edge") {
      const r = view.range.slice(); r[drag.which] = k;
      if (r[0] > r[1]) { r.reverse(); drag.which = 1 - drag.which; }
      view.range = r; drawTimeline();
      return;
    }
    if (Math.abs(x - drag.x0) > 4) {
      drag.moved = true;
      const a = kOf(Math.min(x, drag.x0)), b = kOf(Math.max(x, drag.x0));
      view.range = [a, Math.max(b, a)]; drawTimeline();
    }
  });
  tl.addEventListener("pointerleave", (e) => { if (!drag && e.pointerType === "mouse") tip.hidden = true; });
  function endDrag(e) {
    if (!drag) return;
    const d = drag; drag = null;
    tip.hidden = true;
    if (d.kind === "brush" && !d.moved) { view.cursor = kOf(px(e)); draw(); return; }
    if (d.kind === "head") return;
    rerank(); view.cursor = view.range[0]; draw();
  }
  tl.addEventListener("pointerup", endDrag);
  tl.addEventListener("pointercancel", () => { drag = null; tip.hidden = true; });
  tl.addEventListener("dblclick", () => resetRange());
  function resetRange() { pause(); view.range = [0, N - 1]; rerank(); view.cursor = N - 1; draw(); }

  // ---- playback: from the playhead (or the range start) to the range end ----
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
  function step(dk) { pause(); view.cursor = Math.max(0, Math.min(N - 1, view.cursor + dk)); draw(); }

  // ---- controls ----
  $("play").addEventListener("click", () => (view.playing ? pause() : play()));
  $("full").addEventListener("click", resetRange);
  $("speed").value = String(view.speed);
  $("speed").addEventListener("change", (e) => { view.speed = +e.target.value; store.set("speed", view.speed); });
  $("done").checked = view.done;
  $("done").addEventListener("change", (e) => { view.done = e.target.checked; store.set("done", view.done); draw(); });
  $("dot").value = String(view.dot);
  $("dot").addEventListener("input", (e) => { view.dot = +e.target.value; store.set("dot", view.dot); draw(); });
  function setLayer(l) {
    view.layer = l; store.set("layer", l);
    $("layer-activity").setAttribute("aria-pressed", String(l === "activity"));
    $("layer-tests").setAttribute("aria-pressed", String(l === "tests"));
    draw();
  }
  $("layer-activity").addEventListener("click", () => setLayer("activity"));
  $("layer-tests").addEventListener("click", () => setLayer("tests"));
  if (!hasTests) { $("layer-tests").disabled = true; $("layer-tests").title = "No test reports for this repo"; }
  document.addEventListener("keydown", (e) => {
    if (e.target.closest("input,select,button,textarea,a") && e.target !== tl) return;
    if (e.key === " ") { e.preventDefault(); view.playing ? pause() : play(); }
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); step((e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 10 : 1)); }
    else if (e.key === "Home") { e.preventDefault(); step(-N); }
    else if (e.key === "End") { e.preventDefault(); step(N); }
  });
  window.addEventListener("resize", () => { ticks = null; drawTimeline(); });

  rerank();
  setLayer(view.layer);
  drawStats();
})();
