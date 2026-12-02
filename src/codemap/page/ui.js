// The page: the map now (or at the playhead in History mode), three layers, hover cards, and the History dock.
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
  const hhmm = (t) => { const d = new Date(t * 1000); return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
  const stamp = (t) => `${day(t)}, ${hhmm(t)} UTC`;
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
  const hasTests = !!(D.tests && Object.keys(D.tests).length);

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

  const view = { history: false, range: [0, N - 1], cursor: N - 1, playing: false, speed: store.get("speed", 30),
                 done: store.get("done", false), dot: store.get("dot", 1), layer: store.get("layer", "activity") };
  const layerOk = { activity: true, tests: hasTests || Object.keys(RL.targets).length > 0, repo: RL.files.length > 0 };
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
    let html = `<span><b>${open.length}</b> open issues</span>` + SEV.map((s) => `<span><i style="background:var(--${s})"></i>${by[s]} ${s}</span>`).join("");
    if (view.done) {
      const doneN = D.issues.filter((i) => i.c != null && i.d).length;
      html += `<span><i class="ring"></i>${doneN} completed</span>`;
    }
    if (hasTests) {
      let f = 0, p = 0;
      for (const r of Object.values(D.tests)) { p += r[1]; f += r[2]; }
      html += `<span class="${f ? "bad" : ""}">tests <b>${num(f)}</b> failing · ${num(p)} passing</span>`;
    }
    $("stats").innerHTML = html;
  }
  function drawLegend() {
    let layer;
    if (view.layer === "tests") {
      layer = `<span><b style="background:var(--pass);opacity:.45"></b>pass</span><span><b style="background:var(--fail)"></b>fail</span>` +
        `<span>left edge = the zone of the code it tests</span>`;
    } else if (view.layer === "repo") {
      layer = KINDS.map((k) => `<span><b style="background:var(--k-${k})"></b>${k}</span>`).join("") +
        `<span><b class="out"></b>over its cap</span><span>area = size ÷ cap for its type</span>`;
    } else layer = `<span>earlier<span class="ramp"></span>just changed</span>`;
    const name = { activity: "Activity", tests: "Tests", repo: "Repo" }[view.layer];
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
  function testCell(path) {
    const r = D.tests && D.tests[path];
    if (!r || view.cursor !== N - 1) return { rows: [], tags: [] };
    const said = [[r[2], "failed"], [r[1], "passed"], [r[3], "skipped"]].filter((x) => x[0]).map((x) => x[0] + " " + x[1]).join(", ");
    return { rows: [["Tests", said], ["Report", (r[4] || "").slice(0, 16).replace("T", " ")]], tags: r[0] === "fail" ? [["failing", "bad"]] : [] };
  }
  function codeCard(t) {
    const [dir, name] = split(t.path);
    if (t.dir) return { title: name + "/", sub: dir, rows: [["Lines", num(t.lines)]] };
    const i = pathIdx.get(t.path), last = i == null ? -1 : C.lastTouch(touches[i], view.cursor);
    const ago = last < 0 ? "" : view.cursor - last ? `${num(view.cursor - last)} commits before` : "in this commit";
    const tc = testCell(t.path), tg = RL.targets[t.path];
    return { title: name, sub: dir, rows: [["Lines", num(t.lines)], ["Last change", last < 0 ? "" : stamp(commits[last][0])], ["", ago],
      ...tc.rows, ["Tests code in", tg ? tg + "/" : ""]], tags: tc.tags };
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
  function dirFails(t) {
    const pre = t.top + "/";
    for (const f in D.tests) if (D.tests[f][0] === "fail" && f.startsWith(pre)) return true;
    return false;
  }
  function draw() {
    cards = [];
    C.seek(state, commits, view.cursor);
    const repoOn = view.layer === "repo", testsLayer = view.layer === "tests";
    const zones = repoOn ? repoZones : D.zones;
    const lay = repoOn ? C.layout(repoSizes, repoZones, null) : C.layout(C.linesMap(D.paths, state.lines), D.zones, rank);
    const now = view.history ? T[view.cursor] : Infinity, latest = view.cursor === N - 1, testsOn = testsLayer && latest && hasTests;
    const r = 9.5 * view.dot, step = 21 * view.dot, k = view.cursor, tk = tau();
    const groups = new Map(), across = [];
    for (const e of C.issuesAt(D.issues, now, view.history ? T[view.range[0]] : 0, view.done)) {
      const tg = C.target(lay, zones, e.issue.p);
      if (!tg) { across.push(e); continue; }
      if (!groups.has(tg.box)) groups.set(tg.box, []);
      groups.get(tg.box).push(e);
    }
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
    for (const t of lay.tiles) {
      let cls = t.dir ? "dir" : "mod", extra = "", wrapA = null;
      const after = [];
      let info;
      if (repoOn) {
        info = repoCard(t);
        if (units.has(t.top)) { cls = "mod unit" + (unitOver.get(t.top) ? " over" : ""); wrapA = D.treeUrl + t.top; }
        else if (!t.dir) { const ri = repoInfo.get(t.path); if (ri) cls += ` k${ri.kind}${ri.weight > 1 ? " over" : ""}`; }
      } else {
        info = codeCard(t);
        if (testsLayer) {
          if (testsOn) {
            if (t.dir) { if (dirFails(t)) cls += " fail"; }
            else if (D.tests[t.path] && D.tests[t.path][0] !== "skip") cls += " " + D.tests[t.path][0];
          }
          const tg = !t.dir && RL.targets[t.path];
          if (tg) {
            const zi = zoneIdx(D.zones, tg);
            extra = ` data-target="${esc(tg)}"`;
            if (zi >= 0) after.push(`<rect class="stripe" x="${t.x.toFixed(1)}" y="${t.y.toFixed(1)}" width="${Math.min(3, t.w / 2).toFixed(1)}" height="${t.h.toFixed(1)}" style="fill:${zc(zi)}"/>`);
          }
        } else if (!t.dir) {
          const i = pathIdx.get(t.path), h = i == null ? 0 : C.heat(k - C.lastTouch(touches[i], k), tk);
          if (h > 0.04) after.push(`<rect class="glow" x="${t.x.toFixed(1)}" y="${t.y.toFixed(1)}" width="${t.w.toFixed(1)}" height="${t.h.toFixed(1)}" rx="1" fill-opacity="${(0.12 + 0.8 * h).toFixed(2)}"/>`);
        }
      }
      const rect = `<rect class="tile ${cls} d${Math.min(t.depth, 3)}" x="${t.x.toFixed(1)}" y="${t.y.toFixed(1)}" width="${t.w.toFixed(1)}" ` +
        `height="${t.h.toFixed(1)}" rx="${t.dir ? 2 : 1}" data-top="${esc(t.top)}"${extra}${card(info)}/>`;
      out.push(wrapA ? `<a href="${esc(wrapA)}" target="_blank" rel="noopener">${rect}</a>` : rect, ...after);
      const isUnit = cls.includes("unit"), fs = (t.dir && t.depth === 1) || isUnit ? 11 : t.dir ? 10 : 9;
      if (t.w > t.name.length * fs * 0.6 + 6 && t.h > fs + 4)
        out.push(`<text class="tl ${isUnit ? "unit" : t.dir ? "dir" : "mod"}" x="${(t.x + 3).toFixed(1)}" y="${(t.y + fs + 1).toFixed(1)}" style="font-size:${fs}px">${esc(t.name)}</text>`);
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
    svg.setAttribute("viewBox", `0 0 ${W} ${(head + lay.height).toFixed(0)}`);
    svg.innerHTML = out.join("");
    hide();
    drawLegend();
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
  let matched = [];
  function unmatch() { for (const m of matched) m.classList.remove("match"); matched = []; }
  function matchTests(el, c) {
    unmatch();
    const top = el.getAttribute("data-top");
    if (view.layer !== "tests" || !top || el.hasAttribute("data-target")) return c;
    for (const t of svg.querySelectorAll("[data-target]")) {
      const g = t.getAttribute("data-target");
      if (g === top || g.startsWith(top + "/") || top.startsWith(g + "/")) { t.classList.add("match"); matched.push(t); }
    }
    if (!matched.length) return c;
    const names = matched.map((m) => split(m.getAttribute("data-top"))[1]).sort();
    return { ...c, tags: [...(c.tags || []), [`${matched.length} test files outlined`, "link"]],
             list: "Tested by: " + names.slice(0, 8).join(", ") + (names.length > 8 ? ` +${names.length - 8} more` : "") };
  }
  function hide() { tip.hidden = true; hl.remove(); unmatch(); }
  function show(el, e) {
    const c = cards[+el.getAttribute("data-c")];
    if (!c) return hide();
    tip.innerHTML = cardHtml(matchTests(el, c));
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
    const parts = [`<path class="area" d="${line} L${(PAD + n).toFixed(1)},${TRACK_Y + TRACK_H} L${PAD},${TRACK_Y + TRACK_H} Z"/>`, `<path class="line" d="${line}"/>`];
    let prev = "", lastX = -1e9;
    for (let k = 0; k < N; k++) {
      const d = day(T[k]);
      if (d === prev) continue;
      prev = d;
      const x = xOf(k), month = d.endsWith(" 1") || k === 0;
      parts.push(`<line class="tick" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${TRACK_Y + TRACK_H}" y2="${TRACK_Y + TRACK_H + 4}"/>`);
      if (x - lastX >= 64 && x < tlW - 40) { parts.push(`<text class="tt${month ? " m" : ""}" x="${x.toFixed(1)}" y="${TL_H - 6}">${d}</text>`); lastX = x; }
    }
    for (const i of D.issues) {
      if (i.o >= T[0]) parts.push(`<circle class="im ${sevOf(i.s)}" cx="${xOf(kAtTime(i.o)).toFixed(1)}" cy="6" r="2.6"/>`);
      if (i.c != null && i.d && i.c >= T[0]) parts.push(`<circle class="im ring ${sevOf(i.s)}" cx="${xOf(kAtTime(i.c)).toFixed(1)}" cy="6" r="2.6"/>`);
    }
    return parts.join("");
  }
  function drawDock() {
    const w = Math.max(tl.clientWidth || 800, 200);
    if (w !== tlW || !ticks) { tlW = w; ticks = backdrop(); }
    const xa = xOf(view.range[0]), xb = xOf(view.range[1]), xp = xOf(view.cursor);
    const whole = view.range[0] === 0 && view.range[1] === N - 1;
    const grip = (x) => `<rect class="grip" x="${(x - 3.5).toFixed(1)}" y="${TRACK_Y - 3}" width="7" height="${TRACK_H + 6}" rx="2"/>` +
      `<line class="gripline" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${TRACK_Y + 8}" y2="${TRACK_Y + TRACK_H - 8}"/>`;
    tl.setAttribute("viewBox", `0 0 ${tlW} ${TL_H}`);
    tl.innerHTML = ticks +
      `<rect class="veil" x="0" y="${TRACK_Y - 4}" width="${Math.max(xa, 0).toFixed(1)}" height="${TRACK_H + 8}"/>` +
      `<rect class="veil" x="${xb.toFixed(1)}" y="${TRACK_Y - 4}" width="${Math.max(tlW - xb, 0).toFixed(1)}" height="${TRACK_H + 8}"/>` +
      (whole ? "" : `<rect class="sel" x="${xa.toFixed(1)}" y="${TRACK_Y - 3}" width="${Math.max(xb - xa, 0.5).toFixed(1)}" height="${TRACK_H + 6}"/>` + grip(xa) + grip(xb)) +
      `<line class="head" x1="${xp.toFixed(1)}" x2="${xp.toFixed(1)}" y1="${TRACK_Y - 6}" y2="${TRACK_Y + TRACK_H + 2}"/>` +
      `<circle class="knob" cx="${xp.toFixed(1)}" cy="${TRACK_Y + TRACK_H + 2}" r="6"/>`;
    const c = commits[view.cursor];
    $("at").innerHTML = `<a href="${esc(D.commitUrl + c[1])}" target="_blank" rel="noopener">${esc(c[1].slice(0, 8))}</a>` +
      `<time>${stamp(c[0])}</time><span class="subj" title="${esc(c[2])}">${esc(c[2])}</span>`;
    $("pos").textContent = `${num(view.cursor + 1)} / ${num(N)}`;
    $("rng").textContent = whole ? "whole history" : `${day(T[view.range[0]])} – ${day(T[view.range[1]])} · ${num(view.range[1] - view.range[0] + 1)} commits`;
    $("full").disabled = whole;
    tl.setAttribute("aria-valuenow", String(view.cursor + 1));
    tl.setAttribute("aria-valuetext", `${c[1].slice(0, 8)}, ${stamp(c[0])}`);
  }
  function commitTip(e, k) {
    const c = commits[k];
    tip.innerHTML = cardHtml({ title: c[1].slice(0, 8), sub: c[2], rows: [["When", stamp(c[0])], ["Commit", `${num(k + 1)} of ${num(N)}`]] });
    tip.hidden = false; placeTip(e);
  }
  let drag = null;
  const px = (e) => { const b = tl.getBoundingClientRect(); return ((e.clientX - b.left) / b.width) * tlW; };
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
      view.range = r; drawDock();
      return;
    }
    if (Math.abs(x - drag.x0) > 4) {
      drag.moved = true;
      const a = kOf(Math.min(x, drag.x0)), b = kOf(Math.max(x, drag.x0));
      view.range = [a, Math.max(b, a)]; drawDock();
    }
  });
  tl.addEventListener("pointerleave", (e) => { if (!drag && e.pointerType === "mouse") tip.hidden = true; });
  tl.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const d = drag; drag = null; tip.hidden = true;
    if (d.kind === "brush" && !d.moved) { view.cursor = kOf(px(e)); draw(); return; }
    if (d.kind === "head") return;
    rerank(); view.cursor = view.range[0]; draw();
  });
  tl.addEventListener("pointercancel", () => { drag = null; tip.hidden = true; });
  tl.addEventListener("dblclick", () => resetRange());
  function resetRange() { pause(); view.range = [0, N - 1]; rerank(); view.cursor = N - 1; draw(); }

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

  // History is a mode: it shows the Activity layer through time; leaving it returns to the newest commit.
  function setHistory(on) {
    pause();
    view.history = on;
    document.body.classList.toggle("history", on);
    $("history").setAttribute("aria-pressed", String(on));
    $("dock").hidden = !on;
    if (on) { if (view.layer !== "activity") setLayer("activity", false); ticks = null; }
    else { view.range = [0, N - 1]; view.cursor = N - 1; rank = null; rerank(); }
    for (const l of ["tests", "repo"]) $("layer-" + l).disabled = on || !layerOk[l];
    draw();
  }
  function setLayer(l, redraw = true) {
    view.layer = l; store.set("layer", l);
    for (const x of ["activity", "tests", "repo"]) $("layer-" + x).setAttribute("aria-pressed", String(l === x));
    if (redraw) draw();
  }

  // ---- controls ----
  $("history").addEventListener("click", () => setHistory(!view.history));
  $("exit").addEventListener("click", () => setHistory(false));
  $("play").addEventListener("click", () => (view.playing ? pause() : play()));
  $("full").addEventListener("click", resetRange);
  $("speed").value = String(view.speed);
  $("speed").addEventListener("change", (e) => { view.speed = +e.target.value; store.set("speed", view.speed); });
  $("done").checked = view.done;
  $("done").addEventListener("change", (e) => { view.done = e.target.checked; store.set("done", view.done); drawStats(); draw(); });
  $("dot").value = String(view.dot);
  $("dot").addEventListener("input", (e) => { view.dot = +e.target.value; store.set("dot", view.dot); draw(); });
  for (const l of ["activity", "tests", "repo"]) {
    $("layer-" + l).addEventListener("click", () => setLayer(l));
    if (!layerOk[l]) { $("layer-" + l).disabled = true; $("layer-" + l).title = "No data for this layer"; }
  }
  document.addEventListener("keydown", (e) => {
    if (!view.history || (e.target.closest("input,select,button,textarea,a") && e.target !== tl)) return;
    if (e.key === " ") { e.preventDefault(); view.playing ? pause() : play(); }
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); step((e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 10 : 1)); }
    else if (e.key === "Home") { e.preventDefault(); step(-N); }
    else if (e.key === "End") { e.preventDefault(); step(N); }
    else if (e.key === "Escape") setHistory(false);
  });
  window.addEventListener("resize", () => { ticks = null; if (view.history) drawDock(); });

  rerank();
  setLayer(view.layer, false);
  drawStats();
  draw();
})();
