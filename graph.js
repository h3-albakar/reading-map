// graph.js: a hand-rolled force-directed reading graph (SVG, no libraries). Extracted from the lab's "fluid metro".
// mountGraph(container, RM, { roads, onTap, height }) -> { setRoads(ids), highlight(ids), focus(id), fit(), destroy() }
// See options/README.md.

const SVGNS = "http://www.w3.org/2000/svg";
const MAX_NODES = 120;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const trunc = (s, n) => s.length > n ? s.slice(0, n - 1) + "…" : s;
const ownNeeds = r => (r.needs || []).filter(c => !(r.covers || []).includes(c));

const CSS = `
.rmg{position:relative;overflow:hidden;background:var(--card,#fff);border:1px solid var(--line,#ddd);border-radius:12px}
.rmg svg{display:block;width:100%;height:100%;touch-action:none;cursor:grab}
.rmg svg.pan{cursor:grabbing}
.rmg text{font:11px system-ui,sans-serif;fill:var(--fg,#1a1a1a);pointer-events:none;paint-order:stroke;stroke:var(--card,#fff);stroke-width:3px;stroke-linejoin:round}
.rmg .rl{font-weight:700;font-size:13px}
.rmg .nd{cursor:pointer}
.rmg .nd:focus-visible .ring{stroke:var(--acc,#06c);stroke-width:5}
.rmg .dim{opacity:.12}
.rmg .rk{stroke-linecap:round;fill:none}
.rmg .xk{stroke:var(--mut,#666);stroke-width:1;fill:none;opacity:.55}
.rmg .path{fill:none;stroke:var(--fg,#1a1a1a);stroke-width:5;stroke-linecap:round;stroke-linejoin:round;opacity:.85}
.rmg .pulse{fill:none;stroke:var(--acc,#06c);stroke-width:3;animation:rmg-pulse 1.1s ease-out 2}
@keyframes rmg-pulse{from{r:10;opacity:1}to{r:46;opacity:0}}
@media (prefers-reduced-motion:reduce){.rmg .pulse{animation:none;r:30}}
`;

// ---------- pure model + simulation (no DOM) ----------
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
const hueOf = i => Math.round((i * 137.5) % 360);

export function buildGraph(RM, roadIds, prev = {}) {
  const { roads: allRoads, items, ideaById } = RM.data;
  const memo = {};
  const ideaDepth = (c, seen = new Set()) => memo[c] ?? (seen.has(c) ? 0 : (seen.add(c), memo[c] = Math.max(0, ...((ideaById[c] || {}).needs || []).map(n => ideaDepth(n, seen) + 1))));
  const readDepth = r => Math.max(0, ...ownNeeds(r).map(c => ideaDepth(c) + 1));
  const valid = roadIds.filter(id => allRoads.some(r => r.id === id));
  // cap: keep the first roads until MAX_NODES; the first road alone is truncated if it is too big
  const lanes = [], model = {}; let total = 0;
  for (const rid of valid) {
    let stops = items.filter(i => i.road === rid && i.role === "stop");
    if (rid !== "mine") stops = stops.sort((a, b) => (a.order ?? 100 + readDepth(a)) - (b.order ?? 100 + readDepth(b)));
    else stops = stops.sort((a, b) => (a.added_at || 0) - (b.added_at || 0));
    if (!stops.length) continue;
    if (total + stops.length > MAX_NODES) { if (!lanes.length) stops = stops.slice(0, MAX_NODES); else break; }
    lanes.push(rid); model[rid] = stops; total += stops.length;
  }
  const nodes = [], idx = {}, links = [], laneGap = 120;
  const maxDepth = Math.max(1, ...lanes.flatMap(id => id === "mine" ? [0] : model[id].map(readDepth)));
  const span = Math.min(1500, Math.max(500, 110 * Math.max(1, ...lanes.map(id => model[id].length))));
  lanes.forEach((rid, li) => {
    const sts = model[rid];
    sts.forEach((r, i) => {
      const frac = sts.length > 1 ? i / (sts.length - 1) : 0.5;
      const tx = rid === "mine" ? (frac - 0.5) * span : (0.55 * frac + 0.45 * readDepth(r) / maxDepth - 0.5) * span;
      const ty = (li - (lanes.length - 1) / 2) * laneGap, p = prev[r.id];
      idx[r.id] = nodes.length;
      nodes.push({ id: r.id, item: r, road: rid, tx, ty, x: p ? p.x : tx + rnd() * 60, y: p ? p.y : ty + rnd() * 60, vx: 0, vy: 0, ax: 0, ay: 0, fx: null, fy: null, deg: 0, rad: 8, nb: new Set(), free: rid === "mine" });
    });
  });
  const seen = new Set(), add = (a, b, kind) => { const k = a + ">" + b; if (a === b || seen.has(k) || idx[a] == null || idx[b] == null) return; seen.add(k); links.push({ s: idx[a], t: idx[b], kind }); };
  lanes.forEach(rid => { if (rid === "mine") return; const sts = model[rid]; for (let i = 1; i < sts.length; i++) add(sts[i - 1].id, sts[i].id, "road"); });
  // weak links: a read needs an idea that a read on another road (in the graph) teaches
  nodes.forEach(n => {
    if (n.free) return;
    for (const c of ownNeeds(n.item)) {
      const t = RM.bestTeacher(c, n.item.road);
      let src = t && idx[t.id] != null && t.road !== n.road ? t : null;
      if (!src) { const o = nodes.find(m => !m.free && m.road !== n.road && (m.item.covers || []).includes(c)); src = o && o.item; }
      if (src && src.road !== n.road) add(src.id, n.id, "cross");
    }
  });
  links.forEach(l => { nodes[l.s].nb.add(l.t); nodes[l.t].nb.add(l.s); });
  nodes.forEach(n => { n.deg = n.nb.size; n.rad = Math.min(19, 7 + 2.4 * Math.sqrt(n.deg)); });
  return { nodes, links, lanes };
}

// velocity Verlet, link springs, many-body repulsion (grid, cutoff), collision, lane/basics pulls, centring, alpha decay
export function makeSim(nodes, links, o = {}) {
  const P = Object.assign({ alphaMin: 0.01, decay: 1 - Math.pow(0.01, 1 / 260), damp: 0.62, rep: 600, cut: 280, kRoad: 0.3, lRoad: 78, kCross: 0.035, lCross: 150, kY: 0.12, kX: 0.025, kC: 0.004, pad: 6 }, o);
  const sim = { alpha: 1, target: 0, ticks: 0, P };
  function accel() {
    const a = sim.alpha, n = nodes.length;
    for (const p of nodes) { p.ax = (p.tx - p.x) * P.kX * a - p.x * P.kC * a; p.ay = (p.ty - p.y) * P.kY * a - p.y * P.kC * a; }
    for (const l of links) {
      const s = nodes[l.s], t = nodes[l.t], road = l.kind === "road";
      const dx = t.x - s.x, dy = t.y - s.y, d = Math.hypot(dx, dy) || 0.01;
      const f = (d - (road ? P.lRoad : P.lCross)) * (road ? P.kRoad : P.kCross / Math.sqrt(Math.min(s.deg, t.deg) || 1)) * a, fx = f * dx / d, fy = f * dy / d;
      s.ax += fx; s.ay += fy; t.ax -= fx; t.ay -= fy;
    }
    const cell = P.cut, grid = new Map(), key = (i, j) => i * 73856093 ^ j * 19349663;
    for (let i = 0; i < n; i++) { const p = nodes[i], k = key(Math.floor(p.x / cell), Math.floor(p.y / cell)); (grid.get(k) || grid.set(k, []).get(k)).push(i); }
    for (let i = 0; i < n; i++) {
      const p = nodes[i], cx = Math.floor(p.x / cell), cy = Math.floor(p.y / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
        const c = grid.get(key(gx, gy)); if (!c) continue;
        for (const j of c) {
          if (j <= i) continue;
          const q = nodes[j]; let dx = q.x - p.x, dy = q.y - p.y, d2 = dx * dx + dy * dy;
          if (d2 > cell * cell) continue;
          if (d2 < 1) { dx = rnd(); dy = rnd(); d2 = dx * dx + dy * dy + 1; }
          const d = Math.sqrt(d2), f = P.rep * a / Math.max(d, 20), fx = f * dx / d, fy = f * dy / d;
          p.ax -= fx; p.ay -= fy; q.ax += fx; q.ay += fy;
          const m = p.rad + q.rad + P.pad;   // collision: push apart by position
          if (d < m) { const s = (m - d) / d * 0.5 * 0.7; p.x -= dx * s; p.y -= dy * s; q.x += dx * s; q.y += dy * s; }
        }
      }
    }
  }
  accel();
  sim.tick = function () {
    sim.alpha += (sim.target - sim.alpha) * P.decay; sim.ticks++;
    for (const p of nodes) {
      if (p.fx != null) { p.x = p.fx; p.y = p.fy; p.vx = p.vy = 0; continue; }
      p.x += p.vx + 0.5 * p.ax; p.y += p.vy + 0.5 * p.ay; p.ox = p.ax; p.oy = p.ay;
    }
    accel();
    for (const p of nodes) { if (p.fx != null) continue; p.vx = (p.vx + 0.5 * (p.ox + p.ax)) * P.damp; p.vy = (p.vy + 0.5 * (p.oy + p.ay)) * P.damp; }
  };
  sim.settled = () => sim.alpha < P.alphaMin && sim.target === 0;
  sim.run = (max = 400) => { let k = 0; while (!sim.settled() && k < max) { sim.tick(); k++; } return k; };
  return sim;
}

// ---------- the mount ----------
export function mountGraph(container, RM, opts = {}) {
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const phone = typeof matchMedia === "function" && matchMedia("(max-width:700px)").matches, MAXTICKS = phone ? 220 : 320;
  if (!document.getElementById("rmg-style")) { const s = document.createElement("style"); s.id = "rmg-style"; s.textContent = CSS; document.head.appendChild(s); }
  container.classList.add("rmg");
  if (opts.height) container.style.height = typeof opts.height === "number" ? opts.height + "px" : opts.height;
  else if (!container.style.height && !container.offsetHeight) container.style.height = "min(68vh,640px)";
  container.innerHTML = `<svg role="group" aria-label="Reading graph"><g class="world"></g></svg>`;
  const svg = container.querySelector("svg"), world = container.querySelector(".world");
  const roadColor = rid => `var(--r-${rid}, hsl(${hueOf(Math.max(0, RM.data.roads.findIndex(r => r.id === rid)))} 55% 42%))`;

  let roadIds = (opts.roads || []).slice(), G = null, sim = null, view = { x: 0, y: 0, k: 1 }, els = {}, raf = 0, budget = 0, userMoved = false, sel = null, hover = null, hl = null, destroyed = false;
  const pos = {};

  function build() {
    if (G) G.nodes.forEach(n => pos[n.id] = { x: n.x, y: n.y });
    G = buildGraph(RM, roadIds, pos);
    if (sel && !G.nodes.some(n => n.id === sel)) sel = null;
    sim = makeSim(G.nodes, G.links);
    let s = `<path class="path" style="display:none"/>`;
    G.links.forEach((l, k) => { if (l.kind === "cross") s += `<path class="xk" data-l="${k}"/>`; });
    G.links.forEach((l, k) => { if (l.kind === "road") s += `<line class="rk" data-l="${k}" stroke="${roadColor(G.nodes[l.t].road)}" stroke-width="6"/>`; });
    G.lanes.forEach(rid => s += `<text class="rl" data-rl="${esc(rid)}" style="fill:${roadColor(rid)}">${esc((RM.data.roadById[rid] || {}).name || rid)}</text>`);
    G.nodes.forEach((n, i) => s += `<g class="nd" data-i="${i}" tabindex="0" role="button" aria-label="${esc(n.item.title)}"><title>${esc(n.item.title)}</title><circle r="${n.rad + 8}" fill="transparent"/><circle class="ring" r="${n.rad}" stroke="${roadColor(n.road)}" stroke-width="4"/><text class="lb" y="${n.rad + 13}" text-anchor="middle">${esc(trunc(n.item.title, 22))}</text></g>`);
    world.innerHTML = s;
    els = { nodes: [...world.querySelectorAll(".nd")], links: [], rl: {}, path: world.querySelector(".path") };
    world.querySelectorAll("[data-l]").forEach(e => els.links[+e.dataset.l] = e);
    world.querySelectorAll("[data-rl]").forEach(e => els.rl[e.dataset.rl] = e);
    paintStatus(); start(1);
  }
  function paintStatus() {
    G.nodes.forEach((n, i) => {
      const stat = RM.status(n.item), c = els.nodes[i].querySelector(".ring");
      c.setAttribute("fill", stat === "done" ? roadColor(n.road) : "var(--card,#fff)");
      stat === "needs" ? c.setAttribute("stroke-dasharray", "4 3") : c.removeAttribute("stroke-dasharray");
      els.nodes[i].setAttribute("aria-label", `${n.item.title}, ${stat}`);
    });
  }
  function applyFocus() {
    const idxOf = id => G.nodes.findIndex(n => n.id === id);
    let on = null;
    if (hl && hl.length) { on = new Set(hl.map(idxOf).filter(i => i >= 0)); }
    else {
      const h = hover != null ? hover : sel != null ? idxOf(sel) : -1;
      if (h >= 0) on = new Set([h, ...G.nodes[h].nb]);
    }
    G.nodes.forEach((n, i) => els.nodes[i].classList.toggle("dim", !!on && !on.has(i)));
    G.links.forEach((l, k) => els.links[k].classList.toggle("dim", !!on && !(on.has(l.s) && on.has(l.t))));
    els.path.style.display = hl && hl.length ? "" : "none";
    drawLabels();
  }
  function drawLabels() {   // labels only when zoomed in, or for a big/highlighted node
    els.nodes.forEach((e, i) => { const n = G.nodes[i], lit = hover === i || n.id === sel || (hl && hl.includes(n.id)); e.querySelector(".lb").style.display = (view.k >= 0.8 || n.deg >= 4 || lit) ? "" : "none"; });
  }
  function draw() {
    G.nodes.forEach((n, i) => els.nodes[i].setAttribute("transform", `translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`));
    G.links.forEach((l, k) => {
      const a = G.nodes[l.s], b = G.nodes[l.t], e = els.links[k];
      if (l.kind === "road") { e.setAttribute("x1", a.x.toFixed(1)); e.setAttribute("y1", a.y.toFixed(1)); e.setAttribute("x2", b.x.toFixed(1)); e.setAttribute("y2", b.y.toFixed(1)); }
      else { const my = (a.y + b.y) / 2; e.setAttribute("d", `M${a.x.toFixed(1)} ${a.y.toFixed(1)}C${a.x.toFixed(1)} ${my.toFixed(1)} ${b.x.toFixed(1)} ${my.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`); }
    });
    G.lanes.forEach(rid => { const f = G.nodes.find(n => n.road === rid), e = els.rl[rid]; if (f && e) { e.setAttribute("x", (f.x - 14).toFixed(1)); e.setAttribute("y", (f.y - f.rad - 12).toFixed(1)); } });
    if (hl && hl.length) {
      const pts = hl.map(id => G.nodes.find(n => n.id === id)).filter(Boolean);
      els.path.setAttribute("d", pts.map((n, i) => (i ? "L" : "M") + n.x.toFixed(1) + " " + n.y.toFixed(1)).join(""));
    }
  }
  const setView = () => world.setAttribute("transform", `translate(${view.x.toFixed(1)} ${view.y.toFixed(1)}) scale(${view.k.toFixed(3)})`);
  function fit() {
    if (!G || !G.nodes.length) return;
    const r = svg.getBoundingClientRect(); if (!r.width || !r.height) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    G.nodes.forEach(n => { x0 = Math.min(x0, n.x - 60); x1 = Math.max(x1, n.x + 60); y0 = Math.min(y0, n.y - 40); y1 = Math.max(y1, n.y + 40); });
    const k = Math.max(0.15, Math.min(1.6, Math.min(r.width / (x1 - x0), r.height / (y1 - y0))));
    view = { k, x: r.width / 2 - k * (x0 + x1) / 2, y: r.height / 2 - k * (y0 + y1) / 2 }; setView(); drawLabels();
  }
  function start(alpha) {
    sim.alpha = Math.max(sim.alpha, alpha); sim.target = 0; budget = MAXTICKS;
    if (reduced) { sim.run(MAXTICKS); draw(); if (!userMoved) fit(); applyFocus(); return; }   // settled before first paint
    if (!raf) raf = requestAnimationFrame(frame);
    applyFocus();
  }
  function frame() {
    raf = 0; if (destroyed) return;
    const steps = G.nodes.length > 100 ? 1 : 2;
    for (let s = 0; s < steps && (sim.target > 0 || (!sim.settled() && budget > 0)); s++) { sim.tick(); budget--; }
    draw(); if (!userMoved && sim.ticks % 20 === 0) fit();
    if (sim.target > 0 || (!sim.settled() && budget > 0)) raf = requestAnimationFrame(frame); else if (!userMoved) fit();
  }

  // ---- pointer: drag node, pan, wheel zoom, pinch ----
  const ptrs = new Map(); let drag = null, panning = null, pinch0 = null;
  const toWorld = (cx, cy) => { const r = svg.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k }; };
  function zoomAt(cx, cy, f) {
    const r = svg.getBoundingClientRect(), px = cx - r.left, py = cy - r.top, k = Math.max(0.15, Math.min(4, view.k * f)), s = k / view.k;
    view = { k, x: px - (px - view.x) * s, y: py - (py - view.y) * s }; userMoved = true; setView(); drawLabels();
  }
  const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); cleanups.push(() => t.removeEventListener(ev, fn, o)); }, cleanups = [];
  on(svg, "wheel", e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  on(svg, "pointerdown", e => {
    svg.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), k: view.k }; if (drag) releaseDrag(); panning = null; return; }
    const g = e.target.closest(".nd");
    if (g) { const i = +g.dataset.i, w = toWorld(e.clientX, e.clientY); drag = { i, moved: 0, sx: e.clientX, sy: e.clientY, dx: G.nodes[i].x - w.x, dy: G.nodes[i].y - w.y }; }
    else { panning = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; svg.classList.add("pan"); }
  });
  on(svg, "pointermove", e => {
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch0 && ptrs.size === 2) { const [a, b] = [...ptrs.values()]; zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, pinch0.k * Math.hypot(a.x - b.x, a.y - b.y) / pinch0.d / view.k); return; }
    if (drag) {
      drag.moved = Math.max(drag.moved, Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy));
      if (drag.moved > 5) {
        const w = toWorld(e.clientX, e.clientY), n = G.nodes[drag.i]; n.fx = w.x + drag.dx; n.fy = w.y + drag.dy;
        if (!drag.on) { drag.on = true; sim.target = 0.25; sim.alpha = Math.max(sim.alpha, 0.3); budget = MAXTICKS; if (!reduced && !raf) raf = requestAnimationFrame(frame); }
        if (reduced) { sim.run(6); draw(); }
      }
    } else if (panning) { view.x = panning.vx + e.clientX - panning.x; view.y = panning.vy + e.clientY - panning.y; userMoved = true; setView(); }
    else if (e.pointerType === "mouse") { const g = e.target.closest(".nd"), h = g ? +g.dataset.i : null; if (h !== hover) { hover = h; applyFocus(); } }
  });
  function releaseDrag() {
    if (!drag) return; const n = G.nodes[drag.i]; n.fx = n.fy = null; sim.target = 0;
    if (drag.on) { budget = MAXTICKS; if (reduced) { sim.run(MAXTICKS); draw(); } else if (!raf) raf = requestAnimationFrame(frame); }
    drag = null;
  }
  function endPtr(e) {
    ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = null;
    if (drag && ptrs.size === 0) { const tap = drag.moved <= 5, n = G.nodes[drag.i]; releaseDrag(); if (tap) { sel = n.id; hover = null; applyFocus(); opts.onTap && opts.onTap(n.item); } }
    panning = null; svg.classList.remove("pan");
  }
  on(svg, "pointerup", endPtr); on(svg, "pointercancel", endPtr);
  on(svg, "pointerleave", () => { if (hover != null) { hover = null; applyFocus(); } });
  on(svg, "keydown", e => { const g = e.target.closest && e.target.closest(".nd"); if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); const n = G.nodes[+g.dataset.i]; sel = n.id; applyFocus(); opts.onTap && opts.onTap(n.item); } });
  on(svg, "focusin", e => { const g = e.target.closest && e.target.closest(".nd"); hover = g ? +g.dataset.i : null; applyFocus(); });
  let ro = null; if (typeof ResizeObserver === "function") { ro = new ResizeObserver(() => { if (!userMoved) fit(); }); ro.observe(container); }
  const off = RM.on(() => { if (destroyed) return; const had = G.nodes.length; const want = buildGraph(RM, roadIds, pos); if (want.nodes.length !== had) build(); else { paintStatus(); } });

  // ---- public ----
  const api = {
    setRoads(ids) { roadIds = (ids || []).slice(); userMoved = false; build(); },
    highlight(ids) { hl = ids && ids.length ? ids.slice() : null; applyFocus(); draw(); },
    focus(id) {
      const i = G.nodes.findIndex(n => n.id === id); if (i < 0) return;
      const n = G.nodes[i], r = svg.getBoundingClientRect(), k = Math.max(view.k, 0.9);
      view = { k, x: r.width / 2 - k * n.x, y: r.height / 2 - k * n.y }; userMoved = true; setView(); drawLabels();
      const p = document.createElementNS(SVGNS, "circle"); p.setAttribute("class", "pulse"); p.setAttribute("r", reduced ? 30 : 10);
      els.nodes[i].appendChild(p); setTimeout(() => p.remove(), 2400);
    },
    fit() { userMoved = false; fit(); },
    destroy() { destroyed = true; cancelAnimationFrame(raf); cleanups.forEach(f => f()); off(); ro && ro.disconnect(); container.innerHTML = ""; container.classList.remove("rmg"); },
  };
  build();
  return api;
}
