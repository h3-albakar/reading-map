// graph-atlas.js: design 2, the "structured fluid map". Zoomed out: one soft bubble per road, linked by shared ideas.
// Expanded: a road's reads laid left to right by prerequisite depth; other roads stay as bubbles at the edge.
// mountAtlas(container, RM, { onOpen(item|null), onTap(item) -> true to take the tap, onGoal(info|null), onState(state) })
//   -> { expandRoad(id), collapse(), goal(id|null), showPath(ids, label), flyTo(id), showReads(ids), setFilters(f), setInsets(i), fit(), state(), destroy() }
// goal(id) lights the basics-first path to a road, idea or read; showPath(ids, label) lights a path you give (a followed or built one), numbered in that order.
// setFilters({kinds, roads, status}): status is "all" | "unread" | "ready" | "needs" | "done" or an array of those statuses.
// A phone (width under 620) fits a whole expanded road on screen.
// No libraries, no network. SVG + requestAnimationFrame springs, so everything glides.

import { mountKey } from "./atlas-key.js";

const NS = "http://www.w3.org/2000/svg";
const ownNeeds = r => (r.needs || []).filter(c => !(r.covers || []).includes(c));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const trunc = (s, n) => (s = String(s ?? "")).length > n ? s.slice(0, n - 1) + "…" : s;
const KMIN = 0.12, KMAX = 3.5;
let UID = 0;

const CSS = `
.atl{position:relative;overflow:hidden;background:var(--bg,#f6f5f1);touch-action:none;-webkit-user-select:none;user-select:none;--atl-acc:var(--acc,#2f6f5e)}
.atl svg{display:block;width:100%;height:100%;touch-action:none;cursor:grab;outline:none}
.atl svg.pan{cursor:grabbing}
.atl text{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;fill:var(--fg,#1d1d1b);pointer-events:none;paint-order:stroke;stroke:var(--bg,#f6f5f1);stroke-width:3.5px;stroke-linejoin:round}
.atl .bub{cursor:pointer}
.atl .bub .bg{fill:var(--c);fill-opacity:.15;stroke:var(--c);stroke-width:2.5}
.atl .bub:hover .bg{fill-opacity:.24}
.atl .bub.mine .bg{stroke-dasharray:6 5}
.atl .bub .dn{fill:var(--c);fill-opacity:.6}
.atl .bub .bl text{text-anchor:middle;font-weight:700;font-size:13px}
.atl .bub .bl text.sub{font-weight:500;font-size:11px;fill:var(--mut,#6b6a64)}
.atl .bub .nx{fill:var(--atl-acc);stroke:var(--bg,#f6f5f1);stroke-width:2}
.atl .bub .nxt{fill:var(--accfg,#fff);stroke:none;font-size:11px;font-weight:700;text-anchor:middle}
.atl .blk .bgr{fill:var(--c);fill-opacity:.07;stroke:var(--c);stroke-opacity:.45;stroke-width:1.5;stroke-dasharray:3 6}
.atl .blk .bt1{font-weight:700;font-size:20px;fill:var(--c);stroke-width:5px}
.atl .blk .bt2{font-size:12px;fill:var(--mut,#6b6a64)}
.atl .rd{cursor:pointer;outline:none}
.atl .rd .hit{fill:transparent}
.atl .rd .dot{fill:var(--card,#fff);stroke:var(--c);stroke-width:2.5}
.atl .rd .glow{fill:var(--c);fill-opacity:0}
.atl .rd.st-done .dot{fill:var(--c)}
.atl .rd .ck{display:none;fill:none;stroke:var(--card,#fff);stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.atl .rd.st-done .ck{display:block}
.atl .rd.st-ready .dot{fill:var(--c);fill-opacity:.28;stroke-width:3.5}
.atl .rd.st-ready .glow{fill-opacity:.22}
.atl .rd.st-needs .dot{stroke-dasharray:3.2 2.6;stroke-width:2;fill:var(--bg,#f6f5f1)}
.atl .rd.st-needs{--lo:.85}
.atl .rd .lb{display:none;text-anchor:middle;font-size:12px}
.atl .rd.bld .dot{stroke-dasharray:none}
.atl .rd.bld .lb{font-size:11px;font-style:italic}
.atl .rd.bld.st-needs .dot{stroke-dasharray:3.2 2.6}
.atl.zm .rd .lb,.atl .rd.keep .lb{display:block}
.atl .rd.sel .dot{stroke:var(--fg,#1d1d1b);stroke-width:4}
.atl .rd.hi .dot{stroke:var(--atl-acc);stroke-width:5}
.atl .rd.next .glow{fill:var(--atl-acc);fill-opacity:.35;animation:atl-br 1.8s ease-in-out infinite}
.atl .rd.fresh .glow{fill:#f2b705;fill-opacity:.55;animation:atl-br 1s ease-in-out infinite}
.atl .rd.fresh .dot{stroke:#c98f00}
.atl .rd .num{display:none;text-anchor:middle;font-weight:700;font-size:11px;fill:var(--card,#fff);stroke:none}
.atl .rd.path .num{display:block}
.atl .rd.path .dot{fill:var(--fg,#1d1d1b);fill-opacity:1;stroke:var(--c);stroke-width:3;stroke-dasharray:none}
.atl .rd.path.st-done .dot{fill:var(--c)}
.atl .rd.path .ck{display:none}
.atl .rd.dead,.atl .bub.dead{pointer-events:none}
.atl .pulse{fill:none;stroke:var(--atl-acc);stroke-width:3;animation:atl-pl 1.1s ease-out 2}
@keyframes atl-pl{from{r:10;opacity:1}to{r:52;opacity:0}}
@keyframes atl-br{0%,100%{transform:scale(1)}50%{transform:scale(1.35)}}
.atl .rd .glow{transform-box:fill-box;transform-origin:center}
.atl .ed{fill:none;stroke:var(--mut,#6b6a64);stroke-linecap:round;vector-effect:non-scaling-stroke}
.atl .ed.in{stroke-width:1.2;opacity:.28}
.atl .ed.x{stroke-width:1.6;stroke-dasharray:5 4;opacity:.45}
.atl .ed.ov{stroke:var(--fg,#1d1d1b);stroke-linecap:round;vector-effect:non-scaling-stroke}
.atl .ed.on{stroke:var(--atl-acc);opacity:.9;stroke-dasharray:none;stroke-width:1.8}
.atl .ed.off{opacity:.07}
.atl .ed.path{stroke:var(--atl-acc);stroke-width:5;opacity:.85;stroke-dasharray:none}
.atl .ctl{position:absolute;left:10px;top:10px;display:flex;gap:8px;z-index:3}
.atl .ctl.r{left:auto;right:10px;top:auto;bottom:10px;flex-direction:column}
.atl .ctl button{min-width:44px;min-height:44px;padding:0 12px;border-radius:22px;border:1px solid var(--line,#ddd);background:var(--card,#fff);color:var(--fg,#1d1d1b);font:600 15px system-ui,sans-serif;cursor:pointer;box-shadow:0 1px 4px #0002}
.atl .ctl button:hover{border-color:var(--atl-acc)}
.atl .ctl button[hidden]{display:none}
.atl .hint{position:absolute;left:50%;transform:translateX(-50%);bottom:8px;font:12px system-ui,sans-serif;color:var(--mut,#6b6a64);background:var(--card,#fff);border:1px solid var(--line,#ddd);border-radius:12px;padding:3px 10px;pointer-events:none;opacity:.9;white-space:nowrap}
@media (prefers-reduced-motion:reduce){.atl .rd.next .glow,.atl .rd.fresh .glow{animation:none}.atl .pulse{animation:none;r:30}}
`;

export function mountAtlas(container, RM, opts = {}) {
  if (!document.getElementById("atl-css")) { const st = document.createElement("style"); st.id = "atl-css"; st.textContent = CSS; document.head.append(st); }
  const uid = ++UID;
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  container.classList.add("atl"); container.replaceChildren();

  const mk = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs || {}) e.setAttribute(k, attrs[k]); if (parent) parent.append(e); return e; };
  const svg = mk("svg", { role: "application", "aria-label": "Reading atlas", tabindex: 0 }, container);
  const defs = mk("defs", {}, svg);
  for (const [n, c] of [["m", "#8a8a80"], ["a", "var(--acc,#2f6f5e)"]]) {
    const m = mk("marker", { id: `atl${uid}${n}`, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse", markerUnits: "userSpaceOnUse" }, defs);
    mk("path", { d: "M0 1 L10 5 L0 9z", fill: c }, m);
  }
  const cg = mk("g", {}, svg);
  const gBlk = mk("g", {}, cg), gEdge = mk("g", {}, cg), gBub = mk("g", {}, cg), gRd = mk("g", {}, cg), gTop = mk("g", {}, cg);
  const ctl = document.createElement("div"); ctl.className = "ctl";
  const btnBack = document.createElement("button"); btnBack.textContent = "‹ All roads"; btnBack.hidden = true; btnBack.setAttribute("aria-label", "Back to all roads");
  ctl.append(btnBack);
  const ctlR = document.createElement("div"); ctlR.className = "ctl r";
  const mkb = (t, l) => { const b = document.createElement("button"); b.textContent = t; b.setAttribute("aria-label", l); ctlR.append(b); return b; };
  const bZin = mkb("+", "Zoom in"), bZout = mkb("−", "Zoom out"), bFit = mkb("⤢", "Fit to screen");
  mountKey(container, ctlR);
  container.append(ctl, ctlR);

  // ---------- state ----------
  const S = { E: [], goal: null, hi: null, sel: null, filters: { kinds: null, roads: null, status: "all", main: true } };
  const ins = { top: 0, right: 0, bottom: 0, left: 0 };
  const cam = { tx: 0, ty: 0, k: 1 };
  let W = 0, H = 0, camAnim = null, dirtyEdges = true, raf = 0, dead = false, lastK = -1, blocks = [], fitK = 0.4;
  const N = new Map();            // node key -> node {kind, key, x,y,s,o, tx,ty,ts,to, v, el, ...}
  const fresh = new Map(), prevStat = new Map();
  let overview = null, overviewKey = "";
  let inEdges = [], xEdges = [], pathEdges = [];
  const edgePool = [];
  let nextIds = new Set(), nextNode = new Set();

  // ---------- data helpers ----------
  const D = () => RM.data;
  const memoD = {};
  const ideaDepth = (c, seen = new Set()) => memoD[c] ?? (seen.has(c) ? 0 : (seen.add(c), memoD[c] = Math.max(0, ...(((D().ideaById[c]) || {}).needs || []).map(n => ideaDepth(n, seen) + 1))));
  const readDepth = r => Math.max(0, ...ownNeeds(r).map(c => ideaDepth(c) + 1));
  const rkey = id => "r:" + id;
  const color = id => `var(--r-${id}, var(--atl-acc))`;
  const fpassNoStatus = i => (!S.filters.main || i.role === "stop" || i.kind === "saved" || i.kind === "build") && (!S.filters.kinds || i.kind === "saved" || S.filters.kinds.has(i.kind)) && (!S.filters.roads || S.filters.roads.has(i.road));
  const fpass = i => {
    if (!fpassNoStatus(i)) return false;
    const st = S.filters.status; if (!st || st === "all") return true;
    const s = RM.status(i);
    if (st instanceof Set) return st.has(s);
    return st === "unread" ? s !== "done" : s === st;
  };
  const passes = i => fpass(i) || (S.goal && S.goal.ids.has(i.id)) || (S.hi && S.hi.has(i.id)) || i.id === S.sel;
  const readableK = () => (W < 620 ? 0.85 : 1.0);

  // ---------- overview layout: road bubbles linked by shared ideas ----------
  // reads on a road that are not core (side, deep, extra): shown as "N more" so no road looks empty
  const moreReads = id => D().items.filter(i => i.road === id && i.kind !== "build" && i.role !== "stop"
    && i.kind !== "saved" && (!S.filters.kinds || S.filters.kinds.has(i.kind))).length;
  function roadStats() {
    const stats = {};
    for (const r of D().roads) {
      const its = D().items.filter(i => i.road === r.id && i.kind !== "build" && fpassNoStatus(i));
      const vis = its.filter(fpass);
      stats[r.id] = { total: its.length, vis: vis.length, done: its.filter(i => RM.isDone(i.id)).length, ready: vis.filter(i => RM.status(i) === "ready" && !RM.isDone(i.id)).length, more: moreReads(r.id) };
    }
    return stats;
  }
  const bubR = n => 52 + 4.5 * Math.sqrt(Math.max(1, n));
  function roadLinks() {
    const touch = {};
    for (const i of D().items) { if (i.role === "extra" || i.kind === "build" || i.road === "mine") continue; for (const c of new Set([...(i.covers || []), ...(i.needs || [])])) (touch[c] ??= new Set()).add(i.road); }
    const w = {};
    for (const c in touch) { const rs = [...touch[c]].sort(); for (let a = 0; a < rs.length; a++) for (let b = a + 1; b < rs.length; b++) { const k = rs[a] + "|" + rs[b]; w[k] = (w[k] || 0) + 1; } }
    const list = Object.entries(w).map(([k, v]) => ({ a: k.split("|")[0], b: k.split("|")[1], w: v })).sort((x, y) => y.w - x.w);
    const deg = {}, keep = [];
    for (const l of list) { if (l.w < 3) continue; if ((deg[l.a] || 0) >= 3 && (deg[l.b] || 0) >= 3) continue; deg[l.a] = (deg[l.a] || 0) + 1; deg[l.b] = (deg[l.b] || 0) + 1; keep.push(l); }
    return keep;
  }
  function ensureOverview() {
    const portraitNow = () => W < 620 || (W && H && W / H < 0.9), roads = D().roads, aspect = W && H ? (W < 620 ? Math.min(W / H, 0.6) : W / H) : 1.4, portrait = portraitNow();   // by width, so a card opening under the map does not flip the layout
    const stats = roadStats();
    const key = roads.map(r => r.id).join(",") + (portrait ? "p" : "l");
    // radii follow current filtered counts, so sizes change but positions only when the road set or orientation changes
    const rad = {}; roads.forEach(r => rad[r.id] = bubR(stats[r.id].vis || 1));
    if (key !== overviewKey) {
      overviewKey = key;
      const links = roadLinks(), ids = roads.map(r => r.id), pos = {};
      const R0 = ids.map(id => bubR((stats[id].total) || 1));
      ids.forEach((id, i) => { const a = i * 2.39996, d = 120 + 30 * Math.sqrt(i); pos[id] = { x: Math.cos(a) * d, y: Math.sin(a) * d, vx: 0, vy: 0 }; });
      const wx = portrait ? 0.55 : 1, wy = portrait ? 1 : 0.8;
      for (let it = 0; it < 600; it++) {
        const al = 1 - it / 600;
        for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
          const p = pos[ids[i]], q = pos[ids[j]]; let dx = q.x - p.x, dy = q.y - p.y; const d = Math.hypot(dx, dy) || 0.1; dx /= d; dy /= d;
          const min = R0[i] + R0[j] + 40, f = d < min ? (min - d) * 0.5 : 16000 / (d * d);
          p.vx -= dx * f; p.vy -= dy * f; q.vx += dx * f; q.vy += dy * f;
        }
        for (const l of links) {
          const p = pos[l.a], q = pos[l.b]; let dx = q.x - p.x, dy = q.y - p.y; const d = Math.hypot(dx, dy) || 0.1; dx /= d; dy /= d;
          const ia = ids.indexOf(l.a), ib = ids.indexOf(l.b), rest = R0[ia] + R0[ib] + 70 - Math.min(l.w, 12) * 4, f = (d - rest) * 0.012 * Math.min(l.w, 12) / 6;
          p.vx += dx * f; p.vy += dy * f; q.vx -= dx * f; q.vy -= dy * f;
        }
        for (const id of ids) { const p = pos[id]; p.vx -= p.x * 0.007 * wy; p.vy -= p.y * 0.007 * wx; p.x += p.vx * al; p.y += p.vy * al; p.vx *= 0.6; p.vy *= 0.6; }
      }
      // stretch to the screen's aspect, then relax overlaps
      const xs = ids.map(i => pos[i].x), ys = ids.map(i => pos[i].y), bw = Math.max(...xs) - Math.min(...xs) + 120, bh = Math.max(...ys) - Math.min(...ys) + 120;
      const sx = clamp(Math.sqrt((aspect * 0.95) * bh / bw), portrait ? 0.45 : 0.7, 2.4);   // a phone gets a tall layout so bubbles fill the width
      for (const id of ids) { pos[id].x *= sx; pos[id].y /= sx; }
      for (let it = 0; it < 80; it++) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
        const p = pos[ids[i]], q = pos[ids[j]]; let dx = q.x - p.x, dy = q.y - p.y; const d = Math.hypot(dx, dy) || 0.1, min = R0[i] + R0[j] + 18;
        if (d < min) { const s = (min - d) / d / 2; p.x -= dx * s; p.y -= dy * s; q.x += dx * s; q.y += dy * s; }
      }
      if (pos.mine) { // unplaced pile sits apart, below everything
        const others = ids.filter(i => i !== "mine"); const maxY = Math.max(...others.map(i => pos[i].y)), mx = others.reduce((s, i) => s + pos[i].x, 0) / others.length;
        pos.mine.x = mx; pos.mine.y = maxY + 130;
      }
      overview = { pos, links, ids };
    }
    overview.rad = rad; overview.stats = stats;
    return overview;
  }

  // ---------- block layout for one expanded road ----------
  function layoutBlock(R, items, compact) {
    const COLW = compact ? 140 : 190, SUBW = 150, ROWH = compact ? 58 : 56, HEAD = 84, PADX = 56;
    const pos = new Map();
    if (R === "mine") {
      const per = 3; items = items.slice().sort((a, b) => (a.added_at || 0) - (b.added_at || 0));
      items.forEach((it, i) => pos.set(it.id, { x: PADX + (i % per) * 130, y: HEAD + 40 + Math.floor(i / per) * ROWH }));
      return { R, items, pos, w: PADX * 2 + 130 * per, h: HEAD + 40 + Math.ceil(items.length / per) * ROWH + 30 };
    }
    const here = new Set(items.map(r => r.id));
    const anchored = items.filter(r => r.kind === "build" && (r.after || []).some(a => here.has(a)));   // a build sits right beside the first read it pairs with
    if (anchored.length) { const all = items; items = items.filter(r => !anchored.includes(r)); const lay = layoutBlock(R, items, compact); items = all;
      const slot = new Map();
      for (const b of anchored) { const a = b.after.find(x => lay.pos.has(x)); if (!a) { lay.items.push(b); lay.pos.set(b.id, { x: PADX, y: lay.h - 24 }); continue; }
        const p = lay.pos.get(a), k = slot.get(a) || 0; slot.set(a, k + 1); lay.pos.set(b.id, { x: p.x + 64, y: p.y + k * 24 }); lay.items.push(b); }
      lay.items = all; return lay; }
    const dep = new Map(items.map(r => [r.id, readDepth(r)]));
    const ds = [...new Set(dep.values())].sort((a, b) => a - b);
    const cols = ds.map(d => items.filter(r => dep.get(r.id) === d).sort((a, b) => (a.order ?? 999) - (b.order ?? 999)));
    const teach = {}; for (const r of items) for (const c of r.covers || []) (teach[c] ??= []).push(r);
    const yIdx = new Map();
    const setY = col => col.forEach((r, i) => yIdx.set(r.id, i - (col.length - 1) / 2));
    setY(cols[0] || []);
    for (let pass = 0; pass < 2; pass++) {
      for (let ci = 1; ci < cols.length; ci++) {
        const col = cols[ci], mean = new Map();
        for (const r of col) { const ys = []; for (const c of ownNeeds(r)) for (const t of teach[c] || []) if (t !== r && dep.get(t.id) < dep.get(r.id) && yIdx.has(t.id)) ys.push(yIdx.get(t.id)); mean.set(r.id, ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : null); }
        const cur = new Map(col.map((r, i) => [r.id, i - (col.length - 1) / 2]));
        col.sort((a, b) => (mean.get(a.id) ?? cur.get(a.id)) - (mean.get(b.id) ?? cur.get(b.id)) || (a.order ?? 999) - (b.order ?? 999));
        setY(col);
      }
    }
    let x = PADX, maxRows = 1;
    const placed = [];
    cols.forEach(col => {
      const nsub = Math.ceil(col.length / 9), per = Math.ceil(col.length / nsub); maxRows = Math.max(maxRows, per);
      col.forEach((r, i) => placed.push({ r, x: x + Math.floor(i / per) * SUBW, row: (i % per) - (per - 1) / 2 }));
      x += (nsub - 1) * SUBW + COLW;
    });
    const half = maxRows / 2 * ROWH, cy = HEAD + half + 28;
    for (const p of placed) pos.set(p.r.id, { x: p.x, y: cy + p.row * ROWH });
    return { R, items, pos, w: x + PADX - COLW + 100, h: HEAD + 2 * half + 70 };
  }

  // on a followed path, drop an opening the titles share ("Gradient boosting: ..."), so each stop's label says what is different
  function stopLabel(it) {
    const head = t => t.split(": ")[0], twins = S.goal && S.goal.custom ? S.goal.path.filter(x => head(x.title) === head(it.title)) : [];
    const rest = it.title.slice(head(it.title).length + 2) || it.title;
    return trunc(twins.length > 1 ? rest[0].toUpperCase() + rest.slice(1) : it.title, 18);
  }
  // a path you follow reads like a trail: left to right, then back, in the path's own order
  function layoutTrail(R, items) {
    const PER = Math.min(3, items.length), STEP = 165, ROW = 78, TOP = 118, PAD = 70, order = S.goal.custom;
    items = items.slice().sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    const pos = new Map(items.map((it, i) => {
      const row = Math.floor(i / PER), col = row % 2 ? PER - 1 - i % PER : i % PER;
      return [it.id, { x: PAD + col * STEP, y: TOP + row * ROW }];
    }));
    return { R, items, pos, w: PAD * 2 + (PER - 1) * STEP, h: TOP + Math.ceil(items.length / PER) * ROW };
  }

  // ---------- node creation ----------
  function mkRoadNode(r) {
    const n = { kind: "road", key: rkey(r.id), id: r.id, x: 0, y: 0, s: 1, o: 1, tx: 0, ty: 0, ts: 1, to: 1, v: {}, r: 60, lines: "" };
    const g = mk("g", { class: "bub" + (r.id === "mine" ? " mine" : ""), "data-k": n.key, role: "button", tabindex: 0, style: `--c:${color(r.id)}` }, gBub);
    n.bg = mk("circle", { class: "bg" }, g); n.dn = mk("circle", { class: "dn" }, g); n.bl = mk("g", { class: "bl" }, g);
    n.nx = mk("g", { class: "nx-g" }, g); n.nxc = mk("circle", { class: "nx", r: 11 }, n.nx); n.nxt = mk("text", { class: "nxt", y: 4 }, n.nx); n.nxt.textContent = "▶";
    n.el = g; N.set(n.key, n); return n;
  }
  function mkReadNode(it) {
    const n = { kind: "read", key: it.id, id: it.id, item: it, x: 0, y: 0, s: 0, o: 0, tx: 0, ty: 0, ts: 1, to: 1, v: {}, born: false };
    const g = mk("g", { class: "rd" + (it.kind === "build" ? " bld" : ""), "data-k": it.id, role: "button", tabindex: 0, "aria-label": it.title, style: `--c:${color(it.road)}` }, gRd);
    const bld = it.kind === "build";   // a coding checkpoint: a rounded square instead of a dot
    n.glow = mk("circle", { class: "glow", r: 17 }, g); n.dotc = bld ? mk("rect", { class: "dot", x: -8.5, y: -8.5, width: 17, height: 17, rx: 3.5 }, g) : mk("circle", { class: "dot", r: 9 }, g);
    mk("path", { class: "ck", d: "M-4 .5 L-1.2 3.4 L4.2 -2.8" }, g);
    n.num = mk("text", { class: "num", y: 4 }, g);
    n.hit = mk("circle", { class: "hit", r: 24 }, g);
    n.lb = mk("text", { class: "lb", y: 0 }, g); n.lb.textContent = trunc(it.title, 18);
    const t = mk("title", {}, g); t.textContent = it.title + (it.author ? " — " + it.author : "");
    n.el = g; N.set(n.key, n); return n;
  }
  function mkBlockNode(R) {
    const n = { kind: "block", key: "b:" + R, id: R, x: 0, y: 0, w: 100, h: 100, o: 0, tx: 0, ty: 0, tw: 100, th: 100, to: 1, v: {} };
    const g = mk("g", { class: "blk", style: `--c:${color(R)}` }, gBlk);
    n.rect = mk("rect", { class: "bgr", rx: 36 }, g); n.tg = mk("g", {}, g); n.t1 = mk("text", { class: "bt1", x: 0, y: 0 }, n.tg); n.t2 = mk("text", { class: "bt2", x: 0, y: 18 }, n.tg);
    n.el = g; N.set(n.key, n); return n;
  }

  // ---------- relayout: compute every target, let the springs do the rest ----------
  function relayout(snap) {
    const d = D(), ov = ensureOverview();
    S.E = S.E.filter(id => d.roadById[id]);
    if (S.goal) S.E = S.goal.roads.filter(id => d.roadById[id]);
    nextIds = new Set(RM.nextUp({ n: 60 }).map(i => i.id));
    nextNode = new Set([...RM.nextUp({ n: 1 }), ...S.E.flatMap(R => (R === "mine" ? [] : RM.nextUp({ n: 1, roads: [R] })))].map(i => i.id));
    // blocks
    blocks = S.E.map(R => {
      let items = d.items.filter(i => i.road === R);
      items = S.goal ? items.filter(i => S.goal.ids.has(i.id)) : items.filter(passes);
      return S.goal && S.goal.custom ? layoutTrail(R, items) : layoutBlock(R, items, !!S.goal);
    });
    const gap = 80, maxW = Math.max(0, ...blocks.map(b => b.w)), totH = blocks.reduce((s, b) => s + b.h, 0) + gap * Math.max(0, blocks.length - 1);
    let C = { x: 0, y: 0 };
    if (blocks.length) { C.x = S.E.reduce((s, id) => s + (ov.pos[id]?.x || 0), 0) / S.E.length; C.y = S.E.reduce((s, id) => s + (ov.pos[id]?.y || 0), 0) / S.E.length; }
    const left = C.x - maxW / 2; let cy = C.y - totH / 2;
    const wanted = new Map(), blockKeys = new Set();
    for (const b of blocks) {
      b.left = left; b.top = cy;
      const bk = N.get("b:" + b.R) || mkBlockNode(b.R); blockKeys.add(bk.key);
      Object.assign(bk, { tx: left, ty: cy, tw: maxW, th: b.h, to: 1 });
      if (bk.o < 0.01) { bk.x = left; bk.y = cy; bk.w = maxW; bk.h = b.h; }
      const r = d.roadById[b.R]; bk.t1.textContent = r.name + (b.R === "mine" ? " (unplaced)" : ""); bk.t2.textContent = trunc(r.q || "", S.goal && S.goal.custom ? 58 : 90);
      for (const [id, p] of b.pos) wanted.set(id, { x: left + p.x, y: cy + p.y });
      cy += b.h + gap;
    }
    for (const [k, n] of N) if (n.kind === "block" && !blockKeys.has(k)) n.to = 0;
    const rect = blocks.length ? { l: left, t: C.y - totH / 2, r: left + maxW, b: C.y - totH / 2 + totH } : null;
    // bubbles
    const ringPos = ringLayout(rect, ov, C);
    for (const r of d.roads) {
      const n = N.get(rkey(r.id)) || mkRoadNode(r), st = ov.stats[r.id], expanded = S.E.includes(r.id);
      n.r = ov.rad[r.id]; const p = rect ? ringPos[r.id] : ov.pos[r.id];
      if (p) { n.tx = p.x; n.ty = p.y; }
      if (!n.placed) { n.x = n.tx; n.y = n.ty; n.placed = true; }
      n.ts = expanded ? 0 : rect ? 0.78 : 1;
      let o = 1;
      if (expanded) o = 0; else if (S.goal) o = 0.18; else if (S.hi) o = [...S.hi].some(id => d.byId[id] && d.byId[id].road === r.id) ? 1 : 0.35; else if (!st.vis) o = 0.35;
      n.to = o; n.el.classList.toggle("dead", o === 0); n.stat = st; paintBubble(n, r, st);
    }
    // read nodes
    for (const b of blocks) for (const it of b.items) {
      const n = N.get(it.id) || mkReadNode(it); n.item = it; const w = wanted.get(it.id);
      if (!n.born) { const bn = N.get(rkey(it.road)); n.x = bn ? bn.x : w.x; n.y = bn ? bn.y : w.y; n.s = 0; n.o = 0; n.born = true; }
      n.tx = w.x; n.ty = w.y; n.ts = 1; n.el.classList.remove("dead");
      n.to = S.goal ? (S.goal.ids.has(it.id) ? 1 : 0.1) : S.hi ? (S.hi.has(it.id) || it.id === S.sel ? 1 : 0.3) : 1;
    }
    for (const [k, n] of N) if (n.kind === "read" && !wanted.has(k)) { const bn = N.get(rkey(n.item.road)); if (bn) { n.tx = bn.tx; n.ty = bn.ty; } n.ts = 0; n.to = 0; n.el.classList.add("dead"); }
    paintStatus();
    buildEdges(wanted);
    btnBack.hidden = !(S.E.length || S.goal);
    if (snap || reduced) for (const n of N.values()) snapNode(n);
    dirtyEdges = true; kick();
    opts.onState && opts.onState(api.state());
  }
  function ringLayout(rect, ov, C) {
    if (!rect) return {};
    const pos = {}, cx = (rect.l + rect.r) / 2, cyy = (rect.t + rect.b) / 2, hw = (rect.r - rect.l) / 2 + 70, hh = (rect.b - rect.t) / 2 + 70;
    let oc = { x: 0, y: 0 }; const ex = S.E.length ? S.E : [];
    if (ex.length) { oc.x = ex.reduce((s, id) => s + (ov.pos[id]?.x || 0), 0) / ex.length; oc.y = ex.reduce((s, id) => s + (ov.pos[id]?.y || 0), 0) / ex.length; }
    const ids = ov.ids.filter(id => !S.E.includes(id));
    ids.forEach((id, i) => {
      let dx = ov.pos[id].x - oc.x, dy = ov.pos[id].y - oc.y; const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
      // squash direction by the rectangle's aspect so bubbles hug the edge
      const t = Math.min(hw / (Math.abs(dx) || 1e-6), hh / (Math.abs(dy) || 1e-6)), r = ov.rad[id] * 0.78 + 26;
      pos[id] = { x: cx + dx * t + dx * r, y: cyy + dy * t + dy * r };
    });
    for (let it = 0; it < 60; it++) {
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
        const p = pos[ids[i]], q = pos[ids[j]]; let dx = q.x - p.x, dy = q.y - p.y; const d = Math.hypot(dx, dy) || 0.1, min = (ov.rad[ids[i]] + ov.rad[ids[j]]) * 0.78 + 16;
        if (d < min) { const s = (min - d) / d / 2; p.x -= dx * s; p.y -= dy * s; q.x += dx * s; q.y += dy * s; }
      }
      for (const id of ids) { const p = pos[id], r = ov.rad[id] * 0.78 + 20, ix = Math.max(rect.l - r, Math.min(p.x, rect.r + r)); // keep outside the block rectangle
        if (p.x > rect.l - r && p.x < rect.r + r && p.y > rect.t - r && p.y < rect.b + r) {
          const dl = p.x - (rect.l - r), dr = rect.r + r - p.x, dt = p.y - (rect.t - r), db = rect.b + r - p.y, m = Math.min(dl, dr, dt, db);
          if (m === dl) p.x = rect.l - r; else if (m === dr) p.x = rect.r + r; else if (m === dt) p.y = rect.t - r; else p.y = rect.b + r;
        }
      }
    }
    return pos;
  }
  function subLines(r, st) {   // the small print in a bubble: core reads done, then the rest
    if (r.id === "mine") return [`${st.total} unplaced`];
    return [`${st.done}/${st.total} core`, ...(st.more ? [`${st.more} more`] : [])];
  }
  function paintBubble(n, r, st) {
    n.bg.setAttribute("r", n.r);
    const frac = st.total ? st.done / st.total : 0;
    n.dn.setAttribute("r", frac ? n.r * Math.sqrt(frac) : 0);
    const key = r.name + "|" + st.done + "|" + st.total + "|" + st.more + "|" + st.vis + "|" + (r.id === "mine");
    if (n.lines !== key) {
      n.lines = key; n.bl.replaceChildren();
      const words = (r.id === "mine" ? "My saved links" : r.name).split(" "), lines = []; let cur = "";
      for (const w of words) { if ((cur + " " + w).trim().length > 13 && cur) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim(); }
      if (cur) lines.push(cur);
      const subs = subLines(r, st), fs = 14, y0 = -((lines.length + subs.length) * fs) / 2 + fs * 0.4;
      lines.forEach((l, i) => { const t = mk("text", { y: y0 + i * fs }, n.bl); t.textContent = l; });
      for (const [k, text] of subs.entries()) {
        const sub = mk("text", { class: "sub", y: y0 + (lines.length + k) * fs + 2 }, n.bl);
        sub.textContent = text;
      }
    }
    const hasNext = [...nextIds].some(id => D().byId[id] && D().byId[id].road === r.id);
    n.nx.style.display = hasNext && !S.goal ? "" : "none"; n.nx.setAttribute("transform", `translate(${n.r * 0.72},${-n.r * 0.72})`);
  }
  function paintStatus() {
    const now = Date.now();
    for (const [k, n] of N) {
      if (n.kind !== "read") continue;
      const it = n.item, st = RM.status(it), ps = prevStat.get(it.id);
      if (ps === "needs" && st === "ready") { fresh.set(it.id, now + 9000); setTimeout(() => { if (!dead) paintStatus(); }, 9100); }
      prevStat.set(it.id, st);
      const isFresh = (fresh.get(it.id) || 0) > now;
      const inPath = S.goal && S.goal.ids.has(it.id), isHi = S.hi && S.hi.has(it.id), adj = adjacentSel(it.id);
      const cls = ["rd", "st-" + st]; if (it.kind === "build") cls.push("bld");
      if (it.id === S.sel) cls.push("sel", "keep");
      if (isHi) cls.push("hi", "keep"); if (inPath) cls.push("path", "keep"); if (isFresh) cls.push("fresh", "keep");
      if (nextNode.has(it.id) && st === "ready" && !S.goal) cls.push("next", "keep");
      if (n.to === 0) cls.push("dead");
      n.el.setAttribute("class", cls.join(" "));
      if (inPath) { const i = S.goal.path.findIndex(x => x.id === it.id); n.num.textContent = i + 1; }
      n.lb.textContent = stopLabel(it);
    }
  }
  const selNeighbors = new Set();
  function adjacentSel(id) { return selNeighbors.has(id); }

  // ---------- edges ----------
  function buildEdges(wanted) {
    inEdges = []; xEdges = []; pathEdges = []; selNeighbors.clear();
    const d = D(), exp = new Set(S.E);
    if (!S.goal) {
      for (const b of blocks) {
        const teach = {}; for (const r of b.items) if (r.kind !== "build") for (const c of r.covers || []) (teach[c] ??= []).push(r);
        const seen = new Set();
        for (const r of b.items) if (r.kind === "build") { for (const a of r.after || []) if (wanted.has(a)) inEdges.push({ a, b: r.id, ideas: [], build: true }); }
        else for (const c of ownNeeds(r)) {
          const t = (teach[c] || []).filter(x => x !== r).sort((a, z) => RM.rank(a) - RM.rank(z))[0]; if (!t) continue;
          const k = t.id + ">" + r.id; if (seen.has(k)) continue; seen.add(k); inEdges.push({ a: t.id, b: r.id, ideas: [c] });
        }
      }
      // interchange edges: a read needs an idea that a read on another road teaches
      const agg = new Map();
      for (const it of d.items) for (const c of it.kind === "build" ? [] : ownNeeds(it)) {
        const t = RM.bestTeacher(c, it.road); if (!t || t.road === it.road) continue;
        const end = x => exp.has(x.road) ? (wanted.has(x.id) ? x.id : null) : rkey(x.road);
        const ka = end(t), kb = end(it); if (!ka || !kb || ka === kb) continue;
        if (ka.startsWith("r:") && kb.startsWith("r:")) continue;
        const k = ka + ">" + kb; let e = agg.get(k); if (!e) agg.set(k, e = { a: ka, b: kb, ideas: [], pairs: [] });
        if (!e.ideas.includes(c)) e.ideas.push(c); e.pairs.push([t.id, it.id]);
      }
      xEdges = [...agg.values()];
    } else {
      const p = S.goal.path;
      for (let i = 1; i < p.length; i++) if (wanted.has(p[i - 1].id) && wanted.has(p[i].id)) pathEdges.push({ a: p[i - 1].id, b: p[i].id });
    }
    const focus = new Set([S.sel, ...(S.hi || [])].filter(Boolean));
    if (focus.size) for (const e of [...inEdges, ...xEdges]) { if (focus.has(e.a) || focus.has(e.b)) { selNeighbors.add(e.a); selNeighbors.add(e.b); } }
    for (const e of xEdges) if (e.pairs) for (const [a, b] of e.pairs) if (focus.has(a) || focus.has(b)) { selNeighbors.add(a); selNeighbors.add(b); }
    paintStatus();
  }
  function ends(a, b) {
    const A = N.get(a), B = N.get(b); if (!A || !B) return null;
    const ra = A.kind === "road" ? A.r * A.s : 11, rb = B.kind === "road" ? B.r * B.s : 11;
    let dx = B.x - A.x, dy = B.y - A.y; const dist = Math.hypot(dx, dy) || 1; dx /= dist; dy /= dist;
    return { x1: A.x + dx * ra, y1: A.y + dy * ra, x2: B.x - dx * (rb + 4), y2: B.y - dy * (rb + 4), dist, A, B };
  }
  function drawEdges() {
    let used = 0;
    const focus = new Set([S.sel, ...(S.hi || [])].filter(Boolean));
    const put = (d, cls, marker) => {
      let p = edgePool[used++]; if (!p) { p = mk("path", {}, gEdge); edgePool.push(p); }
      p.setAttribute("d", d); p.setAttribute("class", "ed " + cls); p.style.display = ""; p.style.strokeWidth = ""; p.style.opacity = "";
      if (marker) p.setAttribute("marker-end", `url(#atl${uid}${marker})`); else p.removeAttribute("marker-end");
    };
    const incident = e => focus.size && (focus.has(e.a) || focus.has(e.b) || (e.pairs && e.pairs.some(([a, b]) => focus.has(a) || focus.has(b))));
    for (const e of inEdges) {
      const q = ends(e.a, e.b); if (!q || q.A.o < 0.05 || q.B.o < 0.05) continue;
      const mx = (q.x1 + q.x2) / 2, d = Math.abs(q.x2 - q.x1) < 20 ? `M${q.x1} ${q.y1}Q${q.x1 + 40} ${(q.y1 + q.y2) / 2} ${q.x2} ${q.y2}` : `M${q.x1} ${q.y1}C${mx} ${q.y1} ${mx} ${q.y2} ${q.x2} ${q.y2}`;
      const on = incident(e); put(d, "in" + (on ? " on" : focus.size ? " off" : ""), on ? "a" : null);
    }
    for (const e of xEdges) {
      const q = ends(e.a, e.b); if (!q || q.A.o < 0.05 || q.B.o < 0.05) continue;
      const nx = -(q.y2 - q.y1) / q.dist, ny = (q.x2 - q.x1) / q.dist, bend = q.dist * 0.14, cx = (q.x1 + q.x2) / 2 + nx * bend, cy = (q.y1 + q.y2) / 2 + ny * bend;
      const on = incident(e); put(`M${q.x1} ${q.y1}Q${cx} ${cy} ${q.x2} ${q.y2}`, "x" + (on ? " on" : focus.size ? " off" : ""), on ? "a" : "m");
    }
    for (const e of pathEdges) {
      const q = ends(e.a, e.b); if (!q) continue;
      const mx = (q.x1 + q.x2) / 2;
      put(Math.abs(q.x2 - q.x1) < 20 ? `M${q.x1} ${q.y1}Q${q.x1 + 50} ${(q.y1 + q.y2) / 2} ${q.x2} ${q.y2}` : `M${q.x1} ${q.y1}C${mx} ${q.y1} ${mx} ${q.y2} ${q.x2} ${q.y2}`, "path", "a");
    }
    // overview: road to road links, weighted by shared ideas
    if (!S.E.length && !S.goal && overview) for (const l of overview.links) {
      const A = N.get(rkey(l.a)), B = N.get(rkey(l.b)); if (!A || !B || A.o < 0.05 || B.o < 0.05) continue;
      let dx = B.x - A.x, dy = B.y - A.y; const dist = Math.hypot(dx, dy) || 1; dx /= dist; dy /= dist;
      const sel = S.selRoad && (S.selRoad === l.a || S.selRoad === l.b);
      let p = edgePool[used++]; if (!p) { p = mk("path", {}, gEdge); edgePool.push(p); }
      p.setAttribute("d", `M${A.x + dx * A.r * A.s} ${A.y + dy * A.r * A.s}L${B.x - dx * B.r * B.s} ${B.y - dy * B.r * B.s}`);
      p.setAttribute("class", "ed ov"); p.removeAttribute("marker-end"); p.style.display = ""; p.style.strokeWidth = String(1 + Math.min(l.w, 13) * 0.5); p.style.opacity = String(0.14 + Math.min(l.w, 13) * 0.03);
    }
    for (let i = used; i < edgePool.length; i++) edgePool[i].style.display = "none";
    dirtyEdges = false;
  }

  // ---------- animation ----------
  const eps = p => (p === "s" || p === "o" ? 0.004 : 0.15);
  function snapNode(n) { for (const p of n.kind === "block" ? ["x", "y", "w", "h", "o"] : ["x", "y", "s", "o"]) n[p] = n["t" + p]; n.v = {}; }
  function stepNode(n) {
    let moving = false;
    for (const p of n.kind === "block" ? ["x", "y", "w", "h", "o"] : ["x", "y", "s", "o"]) {
      const t = n["t" + p], dd = t - n[p];
      if (Math.abs(dd) < eps(p) && Math.abs(n.v[p] || 0) < eps(p) * 0.3) { n[p] = t; n.v[p] = 0; continue; }
      n.v[p] = (n.v[p] || 0) * 0.78 + dd * 0.075; n[p] += n.v[p]; moving = true;
    }
    return moving;
  }
  function applyNode(n) {
    if (n.kind === "block") {
      n.rect.setAttribute("x", n.x); n.rect.setAttribute("y", n.y); n.rect.setAttribute("width", Math.max(0, n.w)); n.rect.setAttribute("height", Math.max(0, n.h));
      const f = clamp(15 / cam.k / 20, 1, 2.2); n.tg.setAttribute("transform", `translate(${n.x + 30},${n.y + 40}) scale(${f})`);
      n.el.style.opacity = clamp(n.o, 0, 1); n.el.style.display = n.o < 0.01 && n.to === 0 ? "none" : "";
    } else {
      n.el.setAttribute("transform", `translate(${n.x},${n.y}) scale(${Math.max(0.001, n.s)})`);
      n.el.style.opacity = clamp(n.o, 0, 1); n.el.style.display = n.o < 0.01 && n.to === 0 ? "none" : "";
    }
  }
  function frame(now) {
    raf = 0; if (dead) return;
    let moving = false;
    if (camAnim) {
      const t = clamp((now - camAnim.t0) / camAnim.dur, 0, 1), e = 1 - Math.pow(1 - t, 3);
      cam.tx = camAnim.a.tx + (camAnim.b.tx - camAnim.a.tx) * e; cam.ty = camAnim.a.ty + (camAnim.b.ty - camAnim.a.ty) * e; cam.k = camAnim.a.k * Math.pow(camAnim.b.k / camAnim.a.k, e);
      if (t >= 1) camAnim = null; else moving = true;
      applyCam();
    }
    for (const n of N.values()) { if (stepNode(n)) moving = true; applyNode(n); }
    drawEdges();
    for (const [k, n] of N) if ((n.kind === "read" && n.to === 0 && n.o < 0.01 && n.s < 0.01) || (n.kind === "block" && n.to === 0 && n.o < 0.01)) { n.el.remove(); N.delete(k); }
    if (moving) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && !dead) raf = requestAnimationFrame(frame); }

  // ---------- camera ----------
  const usable = () => ({ x0: ins.left, y0: ins.top, x1: W - ins.right, y1: H - ins.bottom });
  function applyCam() {
    cg.setAttribute("transform", `translate(${cam.tx},${cam.ty}) scale(${cam.k})`);
    if (Math.abs(cam.k - lastK) > 0.002) { lastK = cam.k; zoomChanged(); }
  }
  function zoomChanged() {
    container.classList.toggle("zm", cam.k >= 0.7);
    const lf = clamp(11 / (12 * cam.k), 1, 1.5);
    for (const n of N.values()) {
      if (n.kind === "road") n.bl.setAttribute("transform", `scale(${clamp(12.5 / (13 * cam.k), 1, 1.45)})`);
      else if (n.kind === "read") { n.lb.setAttribute("transform", `translate(0,${12 + 13 * lf}) scale(${lf})`); n.hit.setAttribute("r", clamp(26 / cam.k, 11, W < 620 ? 44 : 26)); n.num.setAttribute("transform", `scale(1)`); }
      else applyNode(n);
    }
  }
  function camTo(cx, cy, k, dur = 600) {
    k = clamp(k, KMIN, KMAX); const u = usable(), sx = (u.x0 + u.x1) / 2, sy = (u.y0 + u.y1) / 2;
    const b = { tx: sx - cx * k, ty: sy - cy * k, k };
    if (reduced || !dur || !W) { Object.assign(cam, b); camAnim = null; applyCam(); return; }
    camAnim = { a: { ...cam }, b, t0: performance.now(), dur }; kick();
  }
  function camFit(rect, { pad = 50, maxK = 1.2, minK = KMIN, dur = 650 } = {}) {
    const u = usable(), uw = Math.max(50, u.x1 - u.x0 - pad * 2), uh = Math.max(50, u.y1 - u.y0 - pad * 2);
    const k = clamp(Math.min(uw / Math.max(1, rect.r - rect.l), uh / Math.max(1, rect.b - rect.t)), minK, maxK);
    camTo((rect.l + rect.r) / 2, (rect.t + rect.b) / 2, k, dur); return k;
  }
  function overviewRect() { const ov = overview, ids = ov.ids; return { l: Math.min(...ids.map(i => ov.pos[i].x - ov.rad[i])), r: Math.max(...ids.map(i => ov.pos[i].x + ov.rad[i])), t: Math.min(...ids.map(i => ov.pos[i].y - ov.rad[i])), b: Math.max(...ids.map(i => ov.pos[i].y + ov.rad[i])) }; }
  function allRect() {
    let l = 1e9, t = 1e9, r = -1e9, b = -1e9;
    for (const n of N.values()) { if (n.kind === "block") { if (n.to) { l = Math.min(l, n.tx); t = Math.min(t, n.ty); r = Math.max(r, n.tx + n.tw); b = Math.max(b, n.ty + n.th); } } else if (n.kind === "road" && n.ts > 0) { l = Math.min(l, n.tx - n.r * n.ts); r = Math.max(r, n.tx + n.r * n.ts); t = Math.min(t, n.ty - n.r * n.ts); b = Math.max(b, n.ty + n.r * n.ts); } }
    return { l, t, r, b };
  }
  function fitAll(dur) { const rect = S.E.length ? blockRect() : overviewRect(); fitK = camFit(rect, { maxK: 1, dur }); return fitK; }
  function blockRect() { const b = blocks; if (!b.length) return overviewRect(); const l = b[0].left, t = b[0].top; return { l, t, r: l + Math.max(...b.map(x => x.w)), b: t + b.reduce((s, x) => s + x.h, 0) + 80 * (b.length - 1) }; }
  function ensureVisible(id) {
    const n = N.get(id); if (!n) return; const u = usable(), m = 70, T = camAnim ? camAnim.b : cam;
    const sx = n.tx * T.k + T.tx, sy = n.ty * T.k + T.ty; let dx = 0, dy = 0;
    if (sx < u.x0 + m) dx = u.x0 + m - sx; else if (sx > u.x1 - m) dx = u.x1 - m - sx;
    if (sy < u.y0 + m) dy = u.y0 + m - sy; else if (sy > u.y1 - m - 20) dy = u.y1 - m - 20 - sy;
    if (dx || dy) { const k = T.k, sxm = (u.x0 + u.x1) / 2, sym = (u.y0 + u.y1) / 2; camTo((sxm - (T.tx + dx)) / k, (sym - (T.ty + dy)) / k, k, 350); }
  }

  // ---------- selection ----------
  function select(id, { fire = true } = {}) {
    S.sel = id; refreshAfterSel(); if (id) ensureVisible(id);
    if (fire && opts.onOpen) opts.onOpen(id ? D().byId[id] || null : null);
  }
  function refreshAfterSel() { relayoutLight(); }
  function relayoutLight() { relayout(false); }
  function pulse(id) {
    const n = N.get(id); if (!n) return; const p = mk("circle", { class: "pulse", r: 10 }, n.el); setTimeout(() => p.remove(), 2400);
  }

  // ---------- public actions ----------
  const dropGoal = () => { if (S.goal) { S.goal = null; opts.onGoal && opts.onGoal(null); } };   // never leave a stale goal card behind
  function expandRoad(id, o = {}) {
    if (!D().roadById[id]) return; S.refit = null;
    dropGoal(); S.hi = null; S.sel = null; S.E = [id]; S.selRoad = null;
    relayout(false);
    const nu = (id === "mine" ? RM.nextUp({ n: 200 }).filter(i => i.road === "mine") : RM.nextUp({ n: 200, roads: [id] })).filter(i => N.has(i.id))[0];
    const first = blocks[0]; if (!first) { fitAll(); return; }
    const fitAllK = camFitK();
    if (nu && o.select !== false) {
      S.sel = nu.id; relayout(false); const n = N.get(nu.id);
      if (fitAllK >= 0.6 || W < 620) { const fb = (d = 700) => camFit(blockRect(), { pad: 20, maxK: readableK(), minK: W < 620 ? 0.12 : 0.3, dur: d }); fb(); S.refit = fb; }   // a phone always sees the whole road
      else camTo(n.tx, n.ty, readableK(), 700);
      opts.onOpen && opts.onOpen(nu); pulse(nu.id);
    }
    else {
      const rect = blockRect(), k = clamp(Math.min((usable().x1 - usable().x0 - 60) / (rect.r - rect.l), (usable().y1 - usable().y0 - 60) / (rect.b - rect.t)), 0.12, readableK());
      fitK = k; const u = usable(); camTo(rect.l + (u.x1 - u.x0) / (2 * Math.max(k, 0.45)), (rect.t + rect.b) / 2, Math.max(k, 0.45), 700);
      opts.onOpen && opts.onOpen(null);
    }
    fitK = camFitK();
  }
  function camFitK() { const rect = blockRect(), u = usable(); return clamp(Math.min((u.x1 - u.x0 - 100) / (rect.r - rect.l), (u.y1 - u.y0 - 100) / (rect.b - rect.t)), KMIN, 1); }
  function collapse() {
    S.refit = null;
    S.E = []; S.goal = null; S.hi = null; const had = S.sel; S.sel = null; S.selRoad = null;
    relayout(false); fitAll(); if (had && opts.onOpen) opts.onOpen(null); opts.onGoal && opts.onGoal(null);
  }
  function resolveGoal(id) {
    const d = D(); let goals, extra = null, label;
    if (d.byId[id]) { extra = d.byId[id]; goals = ownNeeds(extra); label = extra.title; }
    else if (d.ideaById[id]) { goals = [id]; label = d.ideaName(id); }
    else if (d.roadById[id]) { goals = [id]; label = d.roadById[id].name; }
    else return null;
    const path = RM.focusPath(goals), items = path.filter(x => x.id), gaps = path.filter(x => x.gap).map(x => x.gap);
    if (extra && !items.includes(extra) && !RM.isDone(extra.id)) items.push(extra);
    const roads = []; for (const it of items) if (!roads.includes(it.road)) roads.push(it.road);
    return { id, label, path: items, gaps, ids: new Set(items.map(i => i.id)), roads, target: extra ? extra.id : null };
  }
  function pathGoal(ids, label) {   // a path you built or follow: the given reads, in the given order
    const items = (ids || []).map(i => D().byId[i]).filter(Boolean), roads = [];
    for (const it of items) if (!roads.includes(it.road)) roads.push(it.road);
    return { id: "path:" + label, label, path: items, gaps: [], ids: new Set(items.map(i => i.id)), roads, target: null, custom: items.map(i => i.id) };
  }
  const refreshGoal = g => g.custom ? pathGoal(g.custom, g.label) : resolveGoal(g.id);
  function goal(id) {
    if (id == null) return collapse();
    const g = resolveGoal(id); if (g) setGoal(g);
  }
  function showPath(ids, label) { const g = pathGoal(ids, label || "My path"); if (g.path.length) setGoal(g); }
  function setGoal(g) {
    S.goal = g; S.hi = null; S.sel = null; S.selRoad = null; S.E = g.roads;
    relayout(false);
    opts.onGoal && opts.onGoal({ id: g.id, label: g.label, path: g.path, gaps: g.gaps.map(c => D().ideaName(c)), roads: g.roads, custom: !!g.custom });
    if (opts.onOpen) opts.onOpen(null);
    if (!g.path.length) { fitAll(); return; }
    const pts = g.path.map(i => N.get(i.id)).filter(Boolean);
    const fitGoal = (dur = 650) => camFit({ l: Math.min(...pts.map(n => n.tx)) - 60, r: Math.max(...pts.map(n => n.tx)) + 60, t: Math.min(...pts.map(n => n.ty)) - 60, b: Math.max(...pts.map(n => n.ty)) + 70 }, { pad: 40, maxK: 1, minK: 0.25, dur });
    fitGoal(); S.refit = fitGoal;
  }
  function flyTo(id) {
    const d = D(); S.refit = null;
    if (d.roadById[id]) return expandRoad(id);
    const it = d.byId[id];
    if (!it) { if (d.ideaById[id]) { const ts = d.items.filter(i => i.kind !== "build" && (i.covers || []).includes(id)); return ts.length ? showReads(ts.map(i => i.id)) : undefined; } return; }
    let newRoad = false;
    if (S.goal && S.goal.ids.has(id)) { S.sel = id; relayout(false); }
    else { newRoad = !(S.E.length === 1 && S.E[0] === it.road && !S.goal); if (S.goal || !S.E.includes(it.road)) { dropGoal(); S.E = [it.road]; if (!(S.hi && S.hi.has(id))) S.hi = null; } S.sel = id; relayout(false); }
    const n = N.get(id);
    if (W < 620 && !S.goal && newRoad) { const fb = (dd = 700) => camFit(blockRect(), { pad: 20, maxK: readableK(), minK: 0.12, dur: dd }); fb(); S.refit = fb; }   // a phone sees the whole road it just opened
    else camTo(n.tx, n.ty, clamp(Math.max(cam.k, readableK()), 0.3, 1.6), 700);
    pulse(id);
    opts.onOpen && opts.onOpen(it);
  }
  function showReads(ids) {
    S.refit = null;
    const d = D(), items = ids.map(i => d.byId[i]).filter(Boolean); if (!items.length) return;
    dropGoal(); S.hi = new Set(items.map(i => i.id)); S.sel = items.length === 1 ? items[0].id : null;
    const roads = []; for (const it of items) if (!roads.includes(it.road)) roads.push(it.road);
    S.E = roads.slice(0, 3);
    relayout(false);
    const pts = items.map(i => N.get(i.id)).filter(n => n && n.to > 0);
    if (pts.length) camFit({ l: Math.min(...pts.map(n => n.tx)) - 80, r: Math.max(...pts.map(n => n.tx)) + 80, t: Math.min(...pts.map(n => n.ty)) - 80, b: Math.max(...pts.map(n => n.ty)) + 90 }, { pad: 30, maxK: 1.1, minK: 0.3 });
    else fitAll();
    if (opts.onOpen) opts.onOpen(items.length === 1 ? items[0] : null);
    if (items.length === 1) pulse(items[0].id);
  }
  function setFilters(f = {}) {
    const k = f.kinds === undefined ? S.filters.kinds : (f.kinds && [...f.kinds].length ? new Set(f.kinds) : null);
    const rd = f.roads === undefined ? S.filters.roads : (f.roads && [...f.roads].length ? new Set(f.roads) : null);
    const st = f.status === undefined ? S.filters.status : Array.isArray(f.status) ? (f.status.length ? new Set(f.status) : "all") : (f.status || "all");   // "all" | "unread" | a status | an array of statuses
    S.filters = { kinds: k, roads: rd, status: st, main: f.main ?? S.filters.main };
    relayout(false); if (!S.goal) fitAll(550);
  }
  function setInsets(i = {}) { Object.assign(ins, { top: 0, right: 0, bottom: 0, left: 0 }, i); if (S.refit) S.refit(400); else if (S.sel) ensureVisible(S.sel); }
  const api = {
    expandRoad, collapse, goal, showPath, flyTo, showReads, setFilters, setInsets, fit: () => fitAll(),
    state: () => ({ expanded: S.E.slice(), goal: S.goal ? { id: S.goal.id, label: S.goal.label } : null, selected: S.sel, highlighted: S.hi ? [...S.hi] : [], filters: { ...S.filters, kinds: S.filters.kinds ? [...S.filters.kinds] : null, roads: S.filters.roads ? [...S.filters.roads] : null, status: S.filters.status instanceof Set ? [...S.filters.status] : S.filters.status }, k: cam.k }),
    destroy() { dead = true; cancelAnimationFrame(raf); off(); ro.disconnect(); removeEventListener("keydown", onKey); container.replaceChildren(); container.classList.remove("atl", "zm"); },
  };

  // ---------- gestures ----------
  const ptrs = new Map(); let g0 = null, moved = false, gestured = false, wheelT = 0;
  const toWorld = (sx, sy) => ({ x: (sx - cam.tx) / cam.k, y: (sy - cam.ty) / cam.k });
  const local = e => { const r = svg.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  svg.addEventListener("pointerdown", e => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    camAnim = null; S.refit = null; const p = local(e); ptrs.set(e.pointerId, p);
    try { svg.setPointerCapture(e.pointerId); } catch (x) {}
    if (ptrs.size === 1) { g0 = { x: p.x, y: p.y, tx: cam.tx, ty: cam.ty, target: e.target.closest && e.target.closest("[data-k]") }; moved = false; gestured = false; }
    else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; g0 = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, k: cam.k, tx: cam.tx, ty: cam.ty, target: null }; moved = true; }
  });
  svg.addEventListener("pointermove", e => {
    if (!ptrs.has(e.pointerId)) return; const p = local(e); ptrs.set(e.pointerId, p); if (!g0) return;
    if (ptrs.size === 1) {
      const dx = p.x - g0.x, dy = p.y - g0.y;
      if (!moved && Math.hypot(dx, dy) > 7) { moved = true; svg.classList.add("pan"); }
      if (moved) { cam.tx = g0.tx + dx; cam.ty = g0.ty + dy; gestured = true; applyCam(); }
    } else if (ptrs.size === 2 && g0.dist) {
      const [a, b] = [...ptrs.values()], dist = Math.hypot(a.x - b.x, a.y - b.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const k = clamp(g0.k * dist / g0.dist, KMIN, KMAX), wx = (g0.mx - g0.tx) / g0.k, wy = (g0.my - g0.ty) / g0.k;
      cam.k = k; cam.tx = mx - wx * k; cam.ty = my - wy * k; gestured = true; applyCam();
    }
  });
  const up = e => {
    if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId); svg.classList.remove("pan");
    if (ptrs.size === 0) {
      const t = g0 && !moved && e.type === "pointerup" ? g0.target : null, wasTap = g0 && !moved && e.type === "pointerup";
      if (t) tap(t.getAttribute("data-k")); else if (wasTap) { if (S.sel) { select(null); } }
      if (gestured) semanticZoom(); g0 = null;
    } else if (ptrs.size === 1) { const [p] = [...ptrs.values()]; g0 = { x: p.x, y: p.y, tx: cam.tx, ty: cam.ty, target: null }; moved = true; }
  };
  svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
  svg.addEventListener("wheel", e => {
    e.preventDefault(); camAnim = null; S.refit = null; const p = local(e), w = toWorld(p.x, p.y);
    const k = clamp(cam.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), KMIN, KMAX);
    cam.k = k; cam.tx = p.x - w.x * k; cam.ty = p.y - w.y * k; applyCam(); gestured = true;
    clearTimeout(wheelT); wheelT = setTimeout(semanticZoom, 220);
  }, { passive: false });
  svg.addEventListener("dblclick", e => { const p = local(e), w = toWorld(p.x, p.y); if (!e.target.closest("[data-k]")) camTo(w.x, w.y, cam.k * 1.8, 350); });
  function onKey(e) { if (e.key === "Escape" && container.contains(document.activeElement)) { if (S.sel) select(null); else if (S.E.length || S.goal) collapse(); } }
  addEventListener("keydown", onKey);
  svg.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.getAttribute && e.target.getAttribute("data-k")) { e.preventDefault(); tap(e.target.getAttribute("data-k")); } });
  function tap(k) {
    if (k.startsWith("r:")) { expandRoad(k.slice(2)); return; }
    if (opts.onTap && opts.onTap(D().byId[k]) === true) return;   // the page may take a tap on a read (the one-page map glides to Local focus)
    select(k);
  }
  function semanticZoom() {
    gestured = false;
    if (!S.E.length && !S.goal && cam.k > 1.25 && overview) {   // zoomed far into the overview: open the bubble under the centre
      const u = usable(), c = toWorld((u.x0 + u.x1) / 2, (u.y0 + u.y1) / 2); let best = null, bd = 1e9;
      for (const id of overview.ids) { const n = N.get(rkey(id)); if (!n) continue; const d = Math.hypot(n.tx - c.x, n.ty - c.y); if (d < n.r * 1.1 && d < bd) { bd = d; best = id; } }
      if (best) expandRoad(best);
    } else if (S.E.length === 1 && !S.goal && cam.k < fitK * 0.55) collapse();
  }
  btnBack.onclick = () => collapse();
  bZin.onclick = () => { const u = usable(), c = toWorld((u.x0 + u.x1) / 2, (u.y0 + u.y1) / 2); camTo(c.x, c.y, cam.k * 1.5, 300); setTimeout(semanticZoom, 330); };
  bZout.onclick = () => { const u = usable(), c = toWorld((u.x0 + u.x1) / 2, (u.y0 + u.y1) / 2); camTo(c.x, c.y, cam.k / 1.5, 300); };
  bFit.onclick = () => fitAll();
  const hint = document.createElement("div"); hint.className = "hint"; hint.textContent = "Tap a bubble to open a road · pinch to zoom";
  container.append(hint);
  const updateHint = () => { hint.textContent = S.goal ? "The lit path, in reading order: 1 first" : S.E.length ? "Basics first, following the arrows · tap a dot" : "Tap a bubble to open a road · pinch to zoom"; };

  // ---------- lifecycle ----------
  const off = RM.on(() => { if (!dead) { relayout(false); if (S.goal) { const g = refreshGoal(S.goal); if (g && g.path.length) { S.goal = g; relayout(false); opts.onGoal && opts.onGoal({ id: g.id, label: g.label, path: g.path, gaps: g.gaps.map(c => D().ideaName(c)), roads: g.roads, custom: !!g.custom }); } } } });
  let first = true, lastW = 0, lastH = 0;
  const ro = new ResizeObserver(() => {
    const r = container.getBoundingClientRect(); if (!r.width || !r.height) return;
    const wasPortrait = W && H ? (W < 620 || W / H < 0.9) : null; W = r.width; H = r.height;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    if (first) { first = false; relayout(true); fitAll(0); Object.assign(cam, cam); }
    else if (wasPortrait !== (W < 620 || W / H < 0.9)) { relayout(false); if (!S.E.length) fitAll(0); }
    else if (Math.abs(W - lastW) + Math.abs(H - lastH) > 2) { if (S.refit) S.refit(250); else if (!S.E.length && !S.goal) fitAll(250); else if (S.sel) ensureVisible(S.sel); }   // the card opened or closed under the map
    lastW = W; lastH = H;
  });
  ro.observe(container);
  // keep the hint text current
  const origState = opts.onState; opts.onState = s => { updateHint(); origState && origState(s); };
  if (W) relayout(true);   // else the first resize does it, once the size is known
  updateHint();
  return api;
}
