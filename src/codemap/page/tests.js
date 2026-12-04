// tests.html: every test file a tile inside the code folder it exercises, folders inside their zone (core.testPlacement, core.layout);
// area = lines, cases or run time; colour = the newest report's verdict. Hover for the numbers, click to open the file.
"use strict";
(function () {
  const C = globalThis.codemapCore;
  const D = JSON.parse(document.getElementById("codemap-data").textContent);
  const $ = (id) => document.getElementById(id);
  const svg = $("map"), tip = $("tip");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const num = (n) => Math.round(n).toLocaleString("en");
  const secs = (s) => (s < 1 ? `${s.toFixed(2)} s` : s < 90 ? `${s.toFixed(s < 10 ? 1 : 0)} s` : s < 5400 ? `${(s / 60).toFixed(1)} min` : `${(s / 3600).toFixed(1)} h`);
  const short = (c) => (c ? String(c).slice(0, 8) : ""); // a commit as the map's playhead shows it
  const reportText = (v) => (v[4] == null ? "no stamp" : `${C.stamp(v[4])} · ${short(v[6])}`); // a verdict's report: finish time, commit
  const store = {
    get(k, d) { try { const v = localStorage.getItem("codemap:tests:" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("codemap:tests:" + k, JSON.stringify(v)); } catch (e) { /* storage blocked: memory only */ } },
  };
  const zc = (z) => { const i = D.zones.findIndex((x) => x.id === z.id); return i < 0 ? "var(--muted)" : `var(--zc${i % 6})`; };

  // a file: its path, lines, target and verdict [state, passed, failed, skipped, finished, seconds, commit, freshness] (null = no report ran it)
  const files = D.files.map(([path, lines, target]) => ({ path, lines, target, v: D.verdicts[path] || null }));
  const byPath = new Map(files.map((f) => [f.path, f]));
  const state = (f) => (f.v ? f.v[0] : "none");
  const cases = (f) => (f.v ? f.v[1] + f.v[2] + f.v[3] : 0);
  const hasReports = files.some((f) => f.v);
  const SIZE = { lines: (f) => f.lines, cases, time: (f) => (f.v ? f.v[5] || 0 : 0) };
  const view = { size: store.get("size", "lines"), show: store.get("show", "all") };
  if (!hasReports) { view.size = "lines"; view.show = "all"; }

  // ---- header and legend ----
  function drawStats() {
    const by = { pass: 0, fail: 0, skip: 0, none: 0 };
    let p = 0, f = 0, s = 0, t = 0;
    for (const x of files) { by[state(x)]++; if (x.v) { p += x.v[1]; f += x.v[2]; s += x.v[3]; t += x.v[5] || 0; } }
    const d = [["pass", "var(--pass)", "passing"], ["fail", "var(--fail)", "failing"], ["skip", "var(--mid)", "skipped only"], ["none", "var(--cell)", "no report"]]
      .filter((r) => by[r[0]]).map(([k, c, l]) => `<span><i style="background:${c}"></i>${num(by[k])} ${l}</span>`).join("");
    let html = `<div class="fig"><span class="label">Test files</span><span class="n">${num(files.length)}</span><span class="d">${d}</span></div>`;
    if (hasReports) {
      html += `<div class="fig"><span class="label">Failing cases</span><span class="n${f ? " bad" : ""}">${num(f)}</span>` +
        `<span class="d"><span>of ${num(p + f + s)} run${s ? ` · ${num(s)} skipped` : ""}</span></span></div>` +
        `<div class="fig"><span class="label">Run time</span><span class="n">${secs(t)}</span><span class="d"><span>summed over files</span></span></div>`;
    }
    if (D.source) html += newestFig() + unreadableFig();
    $("stats").innerHTML = html;
  }
  // the newest report by its finish stamp (results.py): its time, its commit, and whether it ran the build clone's HEAD
  function newestFig() {
    const n = D.newest, reports = `${num(D.reports)} report${D.reports === 1 ? "" : "s"}`;
    let value, detail;
    if (!D.reports) { value = "no run yet"; detail = "<span>no report in its folder</span>"; }
    else if (!n || n.freshness === "no stamp") { value = "no stamp"; detail = `<span>${reports}, none stamped</span>`; }
    else {
      value = C.stamp(n.finished);
      detail = `<span class="sha">${esc(short(n.commit))}</span>` + (n.freshness === "stale" ? `<b class="stale">stale</b>` : "<span>fresh</span>") +
        `<span>${reports} · ${esc(C.zone(Date.now() / 1000))}</span>`;
    }
    return `<div class="fig"><span class="label">Newest report</span><span class="n">${esc(value)}</span><span class="d">${detail}</span></div>`;
  }
  // the reports that did not parse, named (results.py skips them)
  function unreadableFig() {
    if (!D.skipped.length) return "";
    return `<div class="fig"><span class="label">Unreadable</span><span class="n bad">${num(D.skipped.length)}</span>` +
      `<span class="d wrap">${esc(D.skipped.join(", "))}</span></div>`;
  }
  function drawLegend(hidden) {
    const area = { lines: "area = lines of test code", cases: "area = test cases in the newest report", time: "area = run time in the newest report" }[view.size];
    $("legend").innerHTML = `<span class="label">Verdict</span><span><b style="background:var(--pass);opacity:.45"></b>pass</span>` +
      `<span><b style="background:var(--fail)"></b>fail</span><span><b style="background:var(--mid);opacity:.4"></b>skipped only</span>` +
      `<span><b class="none"></b>no report</span><span>${area}</span><span>grouped by the code folder each file imports most</span>` +
      (hidden ? `<span class="note">${num(hidden)} not shown (${view.show === "fail" ? "passing or not run" : "no report for this size"})</span>` : "");
  }

  // ---- hover cards ----
  let cards = [];
  const card = (c) => { cards.push(c); return ` data-c="${cards.length - 1}"`; };
  function cardHtml(c) {
    const rows = (c.rows || []).filter((r) => r[1] !== "" && r[1] != null).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
    const tags = (c.tags || []).map(([t, tone]) => `<span class="tag ${tone || ""}">${esc(t)}</span>`).join("");
    return `<div class="tc-h">${c.swatch ? `<i style="background:${c.swatch}"></i>` : ""}${esc(c.title)}</div>` +
      (c.sub ? `<div class="tc-s">${esc(c.sub)}</div>` : "") + (rows ? `<dl>${rows}</dl>` : "") + (tags ? `<div class="tc-t">${tags}</div>` : "");
  }
  const split = (p) => { const i = p.lastIndexOf("/"); return i < 0 ? ["", p] : [p.slice(0, i + 1), p.slice(i + 1)]; };
  function fileCard(f) {
    const [dir, name] = split(f.path), v = f.v;
    const said = v ? [[v[2], "failed"], [v[1], "passed"], [v[3], "skipped"]].filter((x) => x[0]).map((x) => `${num(x[0])} ${x[1]}`).join(", ") : "";
    const tone = { pass: "var(--pass)", fail: "var(--fail)", skip: "var(--mid)", none: "var(--cell)" }[state(f)];
    return { title: name, sub: dir, swatch: tone,
      rows: [["Exercises", f.target ? f.target + "/" : "no repo code"], ["Lines", num(f.lines)], ["Cases", said || "no report ran it"],
             ["Run time", v ? secs(v[5] || 0) : ""], ["Report", v ? reportText(v) : ""]],
      tags: [...(state(f) === "fail" ? [["failing", "bad"]] : []), ...(v && v[7] === "stale" ? [["stale", "bad"]] : []), ["opens the file", "link"]] };
  }
  function folderCard(t, inside) {
    const fail = inside.filter((f) => state(f) === "fail").length;
    return { title: t.top.startsWith("no target") ? "Imports no repo code" : t.top + "/", sub: "code folder",
      rows: [["Test files", num(inside.length)], ["Failing", fail ? num(fail) : ""], ["Cases", num(inside.reduce((a, f) => a + cases(f), 0))]],
      tags: fail ? [[`${fail} failing`, "bad"]] : [] };
  }

  // ---- the map ----
  function draw() {
    cards = [];
    const size = SIZE[view.size], shown = files.filter((f) => size(f) > 0 && (view.show === "all" || state(f) === "fail"));
    const P = C.testPlacement(shown.map((f) => [f.path, size(f), f.target]), D.zones);
    const lay = C.layout(P.lines, P.zones, null);
    const under = (t) => { const pre = t.top + "/", out = []; for (const [v, p] of P.real) if (v.startsWith(pre)) out.push(byPath.get(p)); return out; };
    const out = [];
    for (const b of lay.bands) {
      const col = zc(b.zone), n = [...P.real.keys()].filter((v) => C.zoneOf(P.zones, v) === b.zone).length;
      out.push(`<rect class="zone" x="${b.x}" y="${b.y.toFixed(1)}" width="${b.w}" height="${b.h.toFixed(1)}"${card({ title: b.zone.caption, swatch: col, rows: [["Test files", num(n)]] })}/>`,
        `<line class="zonerule" x1="${b.x}" x2="${b.x + b.w}" y1="${b.y.toFixed(1)}" y2="${b.y.toFixed(1)}" style="stroke:${col}"/>`,
        `<rect x="${b.x}" y="${(b.y + 8).toFixed(1)}" width="10" height="10" rx="2" style="fill:${col}"/>`,
        `<text class="cap" x="${b.x + 16}" y="${(b.y + 17).toFixed(1)}">${esc(b.zone.caption.toUpperCase())}</text>`,
        `<text class="capn" x="${b.x + b.w}" y="${(b.y + 17).toFixed(1)}" text-anchor="end">${num(n)} test file${n === 1 ? "" : "s"}</text>`);
    }
    for (const t of lay.tiles) {
      let rect;
      if (t.dir) {
        const inside = under(t), fail = inside.some((f) => state(f) === "fail");
        rect = `<rect class="tile dir d${Math.min(t.depth, 3)}${fail ? " fail" : ""}" x="${t.x.toFixed(1)}" y="${t.y.toFixed(1)}" width="${t.w.toFixed(1)}" ` +
          `height="${t.h.toFixed(1)}" rx="2"${card(folderCard(t, inside))}/>`;
      } else {
        const f = byPath.get(P.real.get(t.path));
        rect = `<a href="${esc(D.treeUrl + f.path)}" target="_blank" rel="noopener"><rect class="tile mod ${state(f)}" x="${t.x.toFixed(1)}" ` +
          `y="${t.y.toFixed(1)}" width="${t.w.toFixed(1)}" height="${t.h.toFixed(1)}" rx="1"${card(fileCard(f))}/></a>`;
      }
      out.push(rect);
      const fs = t.dir && t.depth === 1 ? 11 : t.dir ? 10 : 9, label = t.dir ? t.name : t.name.replace(/^test_/, "").replace(/(_test|\.test|\.spec)?\.(py|m?js|cjs|ts)$/, "");
      if (t.w > label.length * fs * 0.6 + 6 && t.h > fs + 4)
        out.push(`<text class="tl ${t.dir ? "dir" : "mod"}" x="${(t.x + 3).toFixed(1)}" y="${(t.y + fs + 1).toFixed(1)}" style="font-size:${fs}px">${esc(label)}</text>`);
    }
    if (!lay.bands.length) out.push(`<text class="capn" x="16" y="40">${view.show === "fail" ? "No failing test file in the newest reports." : "No test files."}</text>`);
    svg.setAttribute("viewBox", `0 0 ${lay.width} ${Math.max(lay.height, 80).toFixed(0)}`);
    svg.innerHTML = out.join("");
    hide();
    drawLegend(files.length - shown.length);
  }

  // ---- hover / tap ----
  const hl = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  hl.setAttribute("class", "hl");
  function placeTip(e) {
    const w = tip.offsetWidth, h = tip.offsetHeight, vw = document.documentElement.clientWidth, vh = window.innerHeight;
    let x = e.clientX + 16, y = e.clientY + 16;
    if (x + w > vw - 8) x = e.clientX - 16 - w;
    if (y + h > vh - 8) y = e.clientY - 16 - h;
    tip.style.left = Math.max(x, 8) + window.scrollX + "px"; tip.style.top = Math.max(y, 8) + window.scrollY + "px";
  }
  function hide() { tip.hidden = true; hl.remove(); }
  function show(el, e) {
    const c = cards[+el.getAttribute("data-c")];
    if (!c) return hide();
    tip.innerHTML = cardHtml(c); tip.hidden = false; placeTip(e);
    if (el.classList.contains("zone")) { hl.remove(); return; }
    for (const a of ["x", "y", "width", "height", "rx"]) hl.setAttribute(a, el.getAttribute(a) || 0);
    el.parentNode.appendChild(hl);
  }
  const hit = (e) => e.target.closest("[data-c]");
  svg.addEventListener("pointerover", (e) => { if (e.pointerType !== "mouse") return; const el = hit(e); el ? show(el, e) : hide(); });
  svg.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" && !tip.hidden) placeTip(e); });
  svg.addEventListener("pointerout", (e) => { if (e.pointerType === "mouse" && !svg.contains(e.relatedTarget)) hide(); });
  svg.addEventListener("pointerdown", (e) => {  // touch: a tap shows the card (on a file it also opens it, as on the map)
    if (e.pointerType === "mouse") return;
    const el = hit(e);
    el ? show(el, e) : hide();
  });
  document.addEventListener("pointerdown", (e) => { if (!svg.contains(e.target)) hide(); });

  // ---- controls ----
  function seg(id, key, ok) {
    const btns = [...$(id).querySelectorAll("button")];
    const sync = () => { for (const b of btns) b.setAttribute("aria-pressed", String(b.dataset.v === view[key])); };
    for (const b of btns) {
      if (!ok(b.dataset.v)) { b.disabled = true; b.title = "Needs a test report"; }
      b.addEventListener("click", () => { view[key] = b.dataset.v; store.set(key, view[key]); sync(); draw(); });
    }
    sync();
  }
  seg("size", "size", (v) => v === "lines" || hasReports);
  seg("show", "show", (v) => v === "all" || hasReports);
  drawStats();
  draw();
})();
