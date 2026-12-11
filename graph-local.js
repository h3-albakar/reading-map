// graph-local.js: "Local focus" graph (design 1). Never the whole map: always ONE centre and its neighbourhood.
// mountLocalGraph(container, RM, { onOpen(item), onCenter(info), depth, path }) ->
//   { center(spec, {path}), setFilters(f), setPath(bool), getPath(), setDepth(1|2), setMarks(ids), refresh(), current(), destroy() }
// "Path to here" belongs to one centre: moving to another centre (tap, search, Next) switches it off, unless center(spec, {path:true}) says otherwise.
// setMarks(ids) numbers those reads (1, 2, 3...) with a small badge, to show a path you follow.
// spec: item id | item object | "next" | {idea} | {person} | {road}
// filters: { roads:[ids], kinds:[kind], status:["ready"|"needs"|"done"] } (empty = all)
// Also exports findThings(RM, q) for a search box and peopleOf(item).
// Layout is in screen pixels (no zoom), so labels stay the same size. On a phone it flows top to bottom
// (needs above, unlocks below); on a laptop left to right.

const SVGNS = "http://www.w3.org/2000/svg";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ownNeeds = r => (r.needs || []).filter(c => !(r.covers || []).includes(c));
const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const hueOf = i => Math.round((i * 137.5) % 360);
const STOP = new Set("this that with from your what when about into the and for how why are you not can use using guide intro introduction basics".split(" "));

export function peopleOf(item) {
  return String(item.author || "").replace(/\([^)]*\)/g, "").split(/,|&|\band\b|;/).map(s => s.trim()).filter(s => s.length > 2);
}
const peopleIndex = RM => {
  const m = new Map();
  for (const it of RM.data.items) for (const p of peopleOf(it)) { const k = norm(p); if (!m.has(k)) m.set(k, { name: p, items: [] }); m.get(k).items.push(it); }
  return m;
};

/** Search for reads, people, ideas, roads. -> [{type:"item"|"person"|"idea"|"road", id|name, label, sub}] */
export function findThings(RM, q, limit = 14) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const all = s => { const h = norm(s); return words.every(w => h.includes(w)); };
  const out = [];
  for (const r of RM.data.roads) if (all(r.name)) out.push({ type: "road", id: r.id, label: r.name, sub: "road" });
  const ppl = [...peopleIndex(RM).values()].filter(p => all(p.name)).sort((a, b) => b.items.length - a.items.length);
  for (const p of ppl.slice(0, 4)) out.push({ type: "person", name: p.name, label: p.name, sub: p.items.length + (p.items.length === 1 ? " read" : " reads") });
  for (const i of RM.data.ideas) if (all(i.name)) out.push({ type: "idea", id: i.id, label: i.name, sub: "idea" });
  const seen = new Set();
  for (const it of RM.search(q)) { if (seen.has(it.id)) continue; seen.add(it.id); out.push({ type: "item", id: it.id, label: it.title, sub: (it.author || it.kind) + " · " + ((RM.data.roadById[it.road] || {}).name || it.road) }); }
  // keep a mix: roads, people, ideas first (few), then reads
  const head = out.filter(o => o.type !== "item").slice(0, 6), reads = out.filter(o => o.type === "item");
  return [...head, ...reads].slice(0, limit);
}

const CSS = `
.rml{position:relative;overflow:hidden;background:var(--card,#fff);border:1px solid var(--line,#ddd);border-radius:14px;touch-action:none;user-select:none;-webkit-user-select:none}
.rml svg{display:block;width:100%;height:100%;touch-action:none}
.rml text{font:12px system-ui,-apple-system,sans-serif;fill:var(--fg,#1a1a1a);pointer-events:none;paint-order:stroke;stroke:var(--card,#fff);stroke-width:3.5px;stroke-linejoin:round}
.rml .nd{cursor:pointer;outline:none}
.rml .nd .hit{fill:transparent}
.rml .nd:focus-visible .body{stroke-width:5}
.rml .nd.ctr text{font-weight:700;font-size:13.5px}
.rml .nd.idea text{font-size:10.5px;font-style:italic;fill:var(--mut,#666);stroke-width:3px}
.rml .nd.road text,.rml .nd.person text{font-weight:650}
.rml .nd.more text{font-weight:700;fill:var(--acc,#06c)}
.rml .halo{fill:none;stroke:var(--acc,#06c);stroke-width:2.5;opacity:.7}
.rml .nxt{fill:none;stroke:var(--acc,#06c);stroke-width:2.5;animation:rml-pulse 1.6s ease-out infinite}
@keyframes rml-pulse{from{r:14;opacity:.9}to{r:34;opacity:0}}
.rml .lk path{fill:none;stroke-linecap:round}
.rml .lk{animation:rml-in .45s ease both}
@keyframes rml-in{from{opacity:0}to{opacity:1}}
.rml .ax{position:absolute;font:600 10px system-ui,sans-serif;letter-spacing:.09em;text-transform:uppercase;color:var(--mut,#666);opacity:.75;pointer-events:none}
.rml .note{position:absolute;left:10px;right:10px;bottom:8px;font:12px system-ui,sans-serif;color:var(--mut,#666);text-align:center;pointer-events:none}
.rml .empty{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);text-align:center;color:var(--mut,#666);font:14px system-ui,sans-serif;padding:0 24px;pointer-events:none}
@media (prefers-reduced-motion:reduce){.rml .nxt{animation:none}.rml .lk{animation:none}}
`;

export function mountLocalGraph(container, RM, opts = {}) {
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!document.getElementById("rml-style")) { const s = document.createElement("style"); s.id = "rml-style"; s.textContent = CSS; document.head.appendChild(s); }
  container.classList.add("rml");
  container.innerHTML = `<svg role="group" aria-label="Reading neighbourhood"><defs><marker id="rml-ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1L9 5L0 9z" fill="context-stroke" style="fill:var(--mut,#666)"/></marker></defs><g class="lks"></g><g class="nds"></g></svg><span class="ax a1"></span><span class="ax a2"></span><div class="note"></div><div class="empty" hidden></div>`;
  const svg = container.querySelector("svg"), gL = svg.querySelector(".lks"), gN = svg.querySelector(".nds");
  const ax1 = container.querySelector(".a1"), ax2 = container.querySelector(".a2"), noteEl = container.querySelector(".note"), emptyEl = container.querySelector(".empty");
  const roadColor = rid => `var(--r-${rid}, hsl(${hueOf(Math.max(0, RM.data.roads.findIndex(r => r.id === rid)))} 55% 42%))`;
  const roadName = rid => (RM.data.roadById[rid] || {}).name || rid;

  let spec = null, ctr = null, filters = { roads: [], kinds: [], status: [] }, pathOn = !!opts.path, depth = opts.depth === 2 ? 2 : 1;
  let more = { n: false, u: false, p: false, r: false }, nodes = [], links = [], elOf = new Map(), pos = new Map(), raf = 0, origin = null, destroyed = false, drag = null, info = null;
  let people = peopleIndex(RM), marks = new Map();

  // ---------- geometry ----------
  const dims = () => { const r = container.getBoundingClientRect(); return { W: Math.max(200, r.width), H: Math.max(200, r.height) }; };
  const isPortrait = () => { const { W, H } = dims(); return W < 640 || W < H * 0.85; };

  // ---------- resolving a centre ----------
  function resolve(s) {
    if (s == null) return null;
    if (s === "next") { const n = RM.nextUp({ n: 1 })[0]; return n ? { kind: "item", item: n } : null; }
    if (typeof s === "string") { const it = RM.data.byId[s]; return it ? { kind: "item", item: it } : (RM.data.roadById[s] ? { kind: "road", road: RM.data.roadById[s] } : null); }
    if (s.id && s.url) return { kind: "item", item: RM.data.byId[s.id] || s };
    if (s.idea) { const i = RM.data.ideaById[s.idea]; return i ? { kind: "idea", idea: i } : null; }
    if (s.person) { const p = people.get(norm(s.person)); return p ? { kind: "person", person: p } : null; }
    if (s.road) { const r = RM.data.roadById[s.road]; return r ? { kind: "road", road: r } : null; }
    return null;
  }
  const keyOf = c => c.kind === "item" ? "i:" + c.item.id : c.kind === "idea" ? "d:" + c.idea.id : c.kind === "person" ? "p:" + norm(c.person.name) : "r:" + c.road.id;

  // ---------- neighbourhood model ----------
  const okItem = it => {
    const f = filters;
    if (f.roads.length && !f.roads.includes(it.road)) return false;
    if (f.kinds.length && !f.kinds.includes(it.kind)) return false;
    if (f.status.length && !f.status.includes(RM.status(it))) return false;
    return true;
  };
  const main = r => r.role === "stop" || r.role === "side" || r.kind === "saved";
  const byRank = (a, b) => (RM.status(a) === "done") - (RM.status(b) === "done") || RM.rank(a) - RM.rank(b);

  function similar(item, n = 3) {   // for links you added: nearest map reads by shared words
    const w = new Set(norm(item.title + " " + (item.why || "")).split(/[^a-z0-9]+/).filter(x => x.length > 3 && !STOP.has(x)));
    if (!w.size) return [];
    const sc = [];
    for (const m of RM.data.items) {
      if (m.kind === "saved" || !main(m)) continue;
      const h = new Set(norm(m.title + " " + (m.covers || []).map(RM.data.ideaName).join(" ") + " " + roadName(m.road)).split(/[^a-z0-9]+/));
      let s = 0; w.forEach(x => { if (h.has(x)) s++; });
      if (s >= 1) sc.push([s, m]);
    }
    return sc.sort((a, b) => b[0] - a[0] || RM.rank(a[1]) - RM.rank(b[1])).slice(0, n).map(x => x[1]);
  }

  function build(c, P) {   // -> {nodes, links, hidden, note, pathCount}
    const N = [], L = [], by = new Map(); let hidden = 0, note = "";
    const mk = (type, ref, extra) => { const key = type === "item" ? "i:" + ref.id : type === "idea" ? "d:" + ref.id : type === "person" ? "p:" + norm(ref.name) : type === "road" ? "r:" + ref.id : "m:" + ref; if (by.has(key)) return by.get(key); const n = Object.assign({ key, type, ref, x: NaN, y: NaN, vx: 0, vy: 0, op: 0, lv: null, cx: 0 }, extra); by.set(key, n); N.push(n); return n; };
    const link = (a, b, kind, extra) => { if (a && b && a !== b && !L.some(l => l.a === a && l.b === b && l.kind === kind)) L.push(Object.assign({ a, b, kind }, extra)); };
    const cap = (side) => P.portrait ? (more[side] ? 6 : 3) : (more[side] ? 10 : 5);
    const itemNode = (it, extra) => mk("item", it, extra);
    const moreNode = (side, count, lv) => mk("more", side, { lv, grp: lv, count, label: "+" + count });
    let ctrNode;

    if (pathOn && (c.kind !== "person")) {   // ---- path to here: ordered chain, rows layout
      let goals, tail = null;
      if (c.kind === "item") { goals = ownNeeds(c.item).filter(x => RM.data.ideaById[x]); tail = c.item; }
      else if (c.kind === "road") goals = [c.road.id];
      else goals = [c.idea.id];
      let path = c.kind === "item" && c.item.kind === "saved" ? [] : RM.focusPath(goals);
      const gaps = path.filter(x => x.gap).length;
      path = path.filter(x => x.id && !(tail && x.id === tail.id));
      if (tail) path.push(tail);
      const capN = P.portrait ? 3 * Math.max(2, Math.floor((P.H - 80) / 84)) : 5 * Math.max(2, Math.floor((P.H - 60) / 110));
      let cut = 0; if (path.length > capN) { cut = path.length - (capN - 1); path = path.slice(cut); }
      const rows = []; let row = [];
      const cols = P.portrait ? 3 : Math.max(3, Math.min(6, Math.floor((P.W - 40) / 150)));
      let prev = null;
      if (cut) { const m = moreNode("p", cut, 0); m.label = `${cut} earlier`; row.push(m); prev = m; }
      path.forEach((it, i) => {
        const n = itemNode(it, { onPath: true }); if (tail && it.id === tail.id) { n.isCtr = true; ctrNode = n; }
        if (row.length >= cols) { rows.push(row); row = []; }
        row.push(n); if (prev) link(prev, n, "path"); prev = n;
      });
      if (row.length) rows.push(row);
      rows.forEach((r, i) => { if (i % 2) r.reverse(); });   // serpentine: the chain never doubles back across the rows
      if (c.kind !== "item") { const h = mk(c.kind === "road" ? "road" : "idea", c.kind === "road" ? c.road : c.idea, { isCtr: true }); ctrNode = h; if (prev) link(prev, h, "path"); rows.push([h]); }
      note = !path.length ? "Nothing to read first: start here." : `Path to here: ${path.length - (tail ? 1 : 0)} step${path.length - (tail ? 1 : 0) === 1 ? "" : "s"} first, in order.` + (gaps ? ` ${gaps} idea${gaps > 1 ? "s" : ""} have no read yet.` : "");
      if (ctrNode && ctrNode.type === "item" && path.length === 1) note = "Nothing to read first: this is a starting point.";
      return { nodes: N, links: L, rows, hidden: 0, note, ctrNode, pathCount: path.length };
    }

    if (c.kind === "item") {
      const it = c.item; ctrNode = itemNode(it, { isCtr: true, lv: 0, cx: 0 });
      const isBld = it.kind === "build", covers = new Set(isBld ? [] : it.covers || []);   // a build teaches nothing on its own, so it unlocks no read
      // needs (up / left)
      const needMap = new Map();
      for (const idea of ownNeeds(it)) { const t = RM.bestTeacher(idea, it.road); if (!t || t.id === it.id) continue; (needMap.get(t.id) || needMap.set(t.id, { t, ideas: [] }).get(t.id)).ideas.push(idea); }
      let needs = [...needMap.values()].sort((a, b) => byRank(a.t, b.t));
      const needsAll = needs.length; needs = needs.filter(x => okItem(x.t)); hidden += needsAll - needs.length;
      const nShow = needs.slice(0, cap("n"));
      // unlocks (down / right)
      const un = [];
      for (const x of RM.data.items) {
        if (x.id === it.id || !main(x) || x.kind === "saved" || !covers.size) continue;
        const sh = ownNeeds(x).filter(i => covers.has(i)); if (sh.length) un.push({ t: x, ideas: sh });
      }
      un.sort((a, b) => byRank(a.t, b.t) || a.t.road.localeCompare(b.t.road));
      const unF = un.filter(x => okItem(x.t)); hidden += un.length - unF.length;
      const uShow = unF.slice(0, cap("u"));
      const addSide = (list, sign, side) => {
        const ns = list.map(x => itemNode(x.t, { lv: sign, grp: sign, cx: 0, isNeed: sign < 0, isUnl: sign > 0 }));
        const total = (side === "n" ? needs : unF).length;
        if (total > list.length) ns.push(moreNode(side, total - list.length, sign));
        ns.forEach((n, i) => { n.cx = i - (ns.length - 1) / 2; });
        if (ns.length > (P.portrait ? 3 : 5)) ns.forEach((n, i) => { if (i % 2) n.lv += sign * 0.42; });
        list.forEach((x, i) => {
          const n = ns[i], idk = x.ideas.slice(0, 2);
          const chip = mk("idea", RM.data.ideaById[idk[0]] || { id: idk[0], name: idk[0] }, { chip: true, tgt: [n], lv: null, extra: x.ideas.length - 1 });
          if (sign < 0) { link(n, chip, "need"); link(chip, ctrNode, "need"); } else { link(ctrNode, chip, "unlock"); link(chip, n, "unlock"); }
        });
        return ns;
      };
      const nN = addSide(nShow, -1, "n"), uN = addSide(uShow, 1, "u");
      // merge chips that share an idea: one chip per idea on a side
      const chips = N.filter(n => n.chip), seenChip = new Map();
      for (const ch of chips) {
        const k = ch.key + (ch.tgt[0].lv < 0 ? "-" : "+");
        if (seenChip.has(k)) { const f = seenChip.get(k); f.tgt.push(...ch.tgt); L.forEach(l => { if (l.a === ch) l.a = f; if (l.b === ch) l.b = f; }); N.splice(N.indexOf(ch), 1); }
        else seenChip.set(k, ch);
      }
      for (let i = L.length - 1; i >= 0; i--) { const l = L[i]; if (L.findIndex(m => m.a === l.a && m.b === l.b && m.kind === l.kind) !== i) L.splice(i, 1); }
      // same road neighbours + the same idea elsewhere (level 0)
      const seq = RM.data.items.filter(x => x.road === it.road && x.role === "stop" && x.order != null).sort((a, b) => a.order - b.order);
      const ix = seq.findIndex(x => x.id === it.id);
      const side0 = [];
      if (ix > 0) { if (okItem(seq[ix - 1])) side0.push(["prev", seq[ix - 1]]); else hidden++; }
      if (ix >= 0 && ix < seq.length - 1) { if (okItem(seq[ix + 1])) side0.push(["next", seq[ix + 1]]); else hidden++; }
      for (const [role, x] of side0) { const n = itemNode(x, { lv: 0, cx: role === "prev" ? -1 : 1, isSeq: role }); link(role === "prev" ? n : ctrNode, role === "prev" ? ctrNode : n, "seq", { road: it.road }); }
      const alsoN = P.portrait ? (side0.length ? 0 : 1) : 2;
      if (covers.size && alsoN) {
        const al = RM.data.items.filter(x => x.road !== it.road && main(x) && x.kind !== "saved" && !by.has("i:" + x.id) && (x.covers || []).some(i => covers.has(i)) && okItem(x)).sort((a, b) => ((b.covers || []).filter(i => covers.has(i)).length - (a.covers || []).filter(i => covers.has(i)).length) || RM.rank(a) - RM.rank(b)).slice(0, alsoN);
        al.forEach((x, i) => { const n = itemNode(x, { lv: 0, cx: (i % 2 ? -1 : 1) * (side0.length ? 2 : 1) * (i < 2 ? 1 : 1.5), isAlso: true }); link(ctrNode, n, "same"); });
      }
      // coding checkpoints: the builds that pair with this read, or the reads this build pairs with, beside it on the middle row
      const pair = isBld ? (it.after || []).map(a => RM.data.byId[a]).filter(Boolean) : RM.data.items.filter(x => x.kind === "build" && (x.after || []).includes(it.id));
      const used = new Set(N.filter(n => n.lv === 0 && n !== ctrNode).map(n => n.cx)), slots = (P.portrait ? [1, -1] : [1, -1, 2, -2, 3, -3]).filter(c => !used.has(c));
      pair.filter(okItem).slice(0, P.portrait ? 2 : 4).forEach(x => { const c = slots.shift(), n = itemNode(x, { lv: c === undefined ? 0.55 : 0, cx: c === undefined ? 0 : c, isPair: true }); isBld ? link(n, ctrNode, "build") : link(ctrNode, n, "build"); });
      hidden += pair.length - pair.filter(okItem).length;
      if (it.kind === "saved") {   // your own link: nearest map reads
        const sm = similar(it, P.portrait ? 3 : 4);
        sm.forEach((x, i) => { const n = itemNode(x, { lv: -1, cx: i - (sm.length - 1) / 2, isNear: true }); link(n, ctrNode, "near"); });
        note = sm.length ? "Not placed on a road. Nearest reads by title words, dotted." : "Not placed on a road yet: no read shares its words.";
      }
      // depth 2
      if (depth === 2) {
        const o2 = P.portrait ? 3 : 6;
        const grow = (src, sign) => {
          let out = [];
          src.filter(n => n.type === "item" && !n.isSeq && !n.isAlso).forEach(n => {
            const r = n.ref; let cand = [];
            if (sign < 0) { const mm = new Map(); for (const idea of ownNeeds(r)) { const t = RM.bestTeacher(idea, r.road); if (t && t.id !== r.id && t.id !== it.id && !by.has("i:" + t.id)) mm.set(t.id, t); } cand = [...mm.values()]; }
            else { const cv = new Set(r.covers || []); cand = RM.data.items.filter(x => x.id !== r.id && x.id !== it.id && main(x) && x.kind !== "saved" && !by.has("i:" + x.id) && ownNeeds(x).some(i => cv.has(i))); }
            cand = cand.filter(okItem).sort(byRank).slice(0, 2);
            cand.forEach(x => { if (by.has("i:" + x.id)) return; const k = itemNode(x, { lv: 2 * sign, grp: 2 * sign, cx: 0, isOuter: true }); out.push(k); link(sign < 0 ? k : n, sign < 0 ? n : k, sign < 0 ? "need2" : "unlock2"); });
          });
          out = out.slice(0, o2); const keep = new Set(out);
          for (let i = N.length - 1; i >= 0; i--) if (N[i].isOuter && N[i].lv === 2 * sign && !keep.has(N[i])) N.splice(i, 1);
          for (let i = L.length - 1; i >= 0; i--) if (!N.includes(L[i].a) || !N.includes(L[i].b)) L.splice(i, 1);
          out.forEach((n, i) => { n.cx = i - (out.length - 1) / 2; });
        };
        grow(nN, -1); grow(uN, 1);
      }
      if (!needs.length && !ownNeeds(it).length && it.kind !== "saved") note ||= "";
      if (it.kind !== "saved" && !nN.length && !uN.length && !side0.length && !pair.length) note = hidden ? `${hidden} hidden by filters.` : "Nothing else connects to this read.";
      return { nodes: N, links: L, hidden, note, ctrNode, levels: true };
    }

    if (c.kind === "idea") {
      const idea = c.idea; ctrNode = mk("idea", idea, { isCtr: true, lv: 0, cx: 0 });
      const teach = RM.data.items.filter(x => main(x) && x.kind !== "saved" && (x.covers || []).includes(idea.id)).sort(byRank);
      const need = RM.data.items.filter(x => main(x) && x.kind !== "saved" && ownNeeds(x).includes(idea.id)).sort(byRank);
      const tF = teach.filter(okItem), nF = need.filter(okItem); hidden += teach.length + need.length - tF.length - nF.length;
      const side = (list, sign, key, all) => {
        const ns = list.slice(0, cap(key)).map(x => itemNode(x, { lv: sign, grp: sign, cx: 0 }));
        if (all.length > ns.length) ns.push(moreNode(key, all.length - ns.length, sign));
        ns.forEach((n, i) => { n.cx = i - (ns.length - 1) / 2; if (ns.length > (P.portrait ? 3 : 5) && i % 2) n.lv += sign * 0.42; if (n.type === "item") link(sign < 0 ? n : ctrNode, sign < 0 ? ctrNode : n, sign < 0 ? "need" : "unlock"); });
      };
      side(tF, -1, "n", tF); side(nF, 1, "u", nF);
      const pre = (idea.needs || []).map(i => RM.data.ideaById[i]).filter(Boolean).slice(0, P.portrait ? 2 : 3);
      const post = RM.data.ideas.filter(i => (i.needs || []).includes(idea.id)).slice(0, P.portrait ? 2 : 3);
      pre.forEach((i, k) => { const n = mk("idea", i, { lv: 0, cx: -(k + 1) * (P.portrait ? 1.2 : 1) }); link(n, ctrNode, "need"); });
      post.forEach((i, k) => { const n = mk("idea", i, { lv: 0, cx: (k + 1) * (P.portrait ? 1.2 : 1) }); link(ctrNode, n, "unlock"); });
      note = "Reads that teach it above, reads that need it below.";
      if (!tF.length && !nF.length) note = hidden ? `${hidden} hidden by filters.` : "No reads attached to this idea.";
      return { nodes: N, links: L, hidden, note, ctrNode, levels: true, axisLabels: ["Taught by", "Needed by"] };
    }

    // road / person: rows layout
    const rows = []; let list, head;
    if (c.kind === "road") {
      const road = c.road; head = mk("road", road, { isCtr: true }); ctrNode = head;
      const mine = road.id === "mine";
      let all = RM.data.items.filter(x => x.road === road.id && (mine ? true : x.role === "stop")).sort(mine ? (a, b) => (b.added_at || 0) - (a.added_at || 0) : (a, b) => (a.order ?? 999) - (b.order ?? 999) || RM.rank(a) - RM.rank(b));
      list = all.filter(okItem); hidden += all.length - list.length;
      if (!mine) { // next ready first
        const nx = list.findIndex(x => RM.status(x) === "ready"); if (nx > 0 && !more.r) list = [...list.slice(nx), ...list.slice(0, nx)].slice(0, list.length);
      }
      // other roads this road talks to
      const w = new Map(); const mineSet = new Set(all.map(x => x.id));
      if (!mine) for (const x of all) {
        for (const idea of ownNeeds(x)) { const t = RM.bestTeacher(idea, road.id); if (t && t.road !== road.id) w.set(t.road, (w.get(t.road) || 0) + 1); }
        const cv = new Set(x.covers || []); if (cv.size) for (const y of RM.data.items) if (y.road !== road.id && main(y) && y.kind !== "saved" && ownNeeds(y).some(i => cv.has(i))) w.set(y.road, (w.get(y.road) || 0) + 0.25);
      }
      const rds = [...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, P.portrait ? 3 : 5).map(e => RM.data.roadById[e[0]]).filter(Boolean);
      if (rds.length) { const r0 = rds.map(r => mk("road", r)); rows.push(r0); r0.forEach(n => link(n, head, "road")); }
      let nearMap = null;
      if (mine) {   // where the links you added would fit: nearest map reads, dotted
        nearMap = new Map(); const nr = [];
        for (const x of list) { const t = similar(x, 1)[0]; if (t) { nearMap.set(x.id, t); if (!by.has("i:" + t.id) && nr.length < (P.portrait ? 3 : 5)) nr.push(itemNode(t, { isNear: true })); } }
        if (nr.length) rows.push(nr);
      }
      rows.push([head]);
      const cols = P.portrait ? 3 : Math.max(3, Math.min(6, Math.floor((P.W - 40) / 150)));
      const rowsCap = P.portrait ? Math.max(2, Math.floor((P.H - 150) / 84)) : Math.max(2, Math.floor((P.H - 150) / 100));
      const capN = (more.r ? 2 : 1) * cols * rowsCap - 1;
      const gi = rows.length, shown = list.slice(0, capN); let prev = head; let row = [];
      shown.forEach(x => { const n = itemNode(x, {}); if (row.length >= cols) { rows.push(row); row = []; } row.push(n); if (mine) { link(head, n, "road"); const t = nearMap.get(x.id); if (t && by.has("i:" + t.id)) link(by.get("i:" + t.id), n, "near"); } else { link(prev, n, "seq", { road: road.id }); prev = n; } });
      if (list.length > shown.length) { const m = moreNode("r", list.length - shown.length, 0); if (row.length >= cols) { rows.push(row); row = []; } row.push(m); }
      if (row.length) rows.push(row);
      if (!mine) rows.slice(gi).forEach((r, i) => { if (i % 2) r.reverse(); });   // serpentine
      note = mine ? (list.length ? `Your own links, apart from the roads. Dotted lines point to the nearest read by title words; ${list.filter(x => !nearMap.has(x.id)).length} unplaced.` : "No saved links yet.") : `${road.q || ""}`;
      if (!list.length && hidden) note = `${hidden} hidden by filters.`;
      return { nodes: N, links: L, rows, hidden, note, ctrNode, rowsMode: true };
    }
    // person
    const p = c.person; head = mk("person", p, { isCtr: true }); ctrNode = head;
    const its = p.items.slice().sort((a, b) => (a.road === b.road ? (a.order ?? 999) - (b.order ?? 999) : a.road.localeCompare(b.road)));
    list = its.filter(okItem); hidden += its.length - list.length;
    const rset = [...new Set(list.map(x => x.road))].slice(0, P.portrait ? 3 : 5);
    const roadsRow = rset.map(r => mk("road", RM.data.roadById[r])); if (roadsRow.length) rows.push(roadsRow);
    rows.push([head]);
    const cols = P.portrait ? 3 : Math.max(3, Math.min(6, Math.floor((P.W - 40) / 150)));
    const rowsCap = P.portrait ? Math.max(2, Math.floor((P.H - 190) / 84)) : Math.max(2, Math.floor((P.H - 190) / 100));
    const capN = (more.r ? 2 : 1) * cols * rowsCap - 1;
    const shown = list.slice(0, capN); let row = [];
    shown.forEach(x => { const n = itemNode(x, {}); if (row.length >= cols) { rows.push(row); row = []; } row.push(n); link(head, n, "author"); const rn = roadsRow.find(r => r.ref.id === x.road); if (rn) link(rn, n, "road"); });
    if (list.length > shown.length) { const m = moreNode("r", list.length - shown.length, 0); if (row.length >= cols) { rows.push(row); row = []; } row.push(m); }
    if (row.length) rows.push(row);
    note = `${p.items.length} read${p.items.length === 1 ? "" : "s"} by ${p.name}. Roads above. Tap a read to see what it needs and unlocks.`;
    if (!list.length && hidden) note = `${hidden} hidden by filters.`;
    return { nodes: N, links: L, rows, hidden, note, ctrNode, rowsMode: true };
  }

  // ---------- layout ----------
  function layout(B, P) {
    const { W, H, portrait } = P;
    const mkLabel = (n, cell) => {
      const ref = n.ref; let t = n.type === "item" ? ref.title : n.type === "more" ? n.label : n.type === "person" ? ref.name : ref.name;
      const per = Math.max(9, Math.min(portrait ? 20 : 24, Math.floor(cell / 6.4)));
      const maxLines = n.isCtr ? 3 : n.type === "idea" ? 2 : 2;
      const words = String(t).split(/\s+/); const lines = []; let cur = "";
      for (const w of words) { if ((cur + " " + w).trim().length <= per || !cur) cur = (cur + " " + w).trim(); else { lines.push(cur); cur = w; } }
      if (cur) lines.push(cur);
      if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/.{0,2}$/, "").slice(0, per - 1) + "…"; }
      n.lines = lines.map(l => l.length > per + 3 ? l.slice(0, per + 2) + "…" : l);
    };
    const radii = n => n.type === "item" ? (n.isCtr ? 17 : 12) : n.type === "idea" ? (n.isCtr ? 15 : 5) : n.type === "road" ? (n.isCtr ? 17 : 13) : n.type === "person" ? 17 : 13;
    B.nodes.forEach(n => { n.r = radii(n); });
    if (B.rowsMode || B.rows) {
      const rows = B.rows, nr = rows.length, mTop = 44, mBot = B.note ? 84 : 56;
      const step = Math.min(portrait ? 98 : 120, (H - mTop - mBot) / Math.max(1, nr - 1 || 1));
      const used = step * (nr - 1), y0 = nr === 1 ? H / 2 : mTop + (H - mTop - mBot - used) / 2;
      rows.forEach((row, ri) => {
        const cell = Math.min(portrait ? 125 : 165, (W - 24) / Math.max(1, row.length));
        row.forEach((n, ci) => { n.tx = W / 2 + (ci - (row.length - 1) / 2) * cell; n.ty = y0 + ri * step; n.cell = cell; n.below = true; mkLabel(n, cell); });
      });
      // serpentine rows (path): keep reading order left to right; no reversal, links carry the order
      return;
    }
    // levels mode
    const lvN = B.nodes.filter(n => n.lv != null);
    const lo = Math.min(-0.8, ...lvN.map(n => n.lv)), hi = Math.max(0.8, ...lvN.map(n => n.lv));
    const mainSize = portrait ? H : W, crossSize = portrait ? W : H;
    const mMain = portrait ? 52 : 70, span = Math.max(0.0001, hi - lo);
    const Ls = Math.min(portrait ? 135 : 230, (mainSize - 2 * mMain) / span);
    const start = (mainSize - Ls * span) / 2;
    const groups = new Map();
    lvN.forEach(n => { const key = n.grp ?? 0; (groups.get(key) || groups.set(key, []).get(key)).push(n); });
    groups.forEach(g => {
      const cxs = g.map(n => n.cx), spanC = Math.max(...cxs) - Math.min(...cxs) + 1;
      const cell = Math.min(portrait ? 128 : 150, (crossSize - 24) / Math.max(1, spanC));
      g.forEach(n => {
        const m = start + (n.lv - lo) * Ls, c = crossSize / 2 + n.cx * cell;
        n.tx = portrait ? c : m; n.ty = portrait ? m : c; n.cell = cell; mkLabel(n, cell * (n.lv !== 0 && Math.abs(n.cx) % 1 ? 1 : 1));
        n.below = portrait ? n.lv >= 0 : true;
      });
    });
    // chips between the centre and what they link
    const cn = B.ctrNode;
    B.nodes.filter(n => n.chip).forEach(ch => {
      const ax = ch.tgt.reduce((s, t) => s + t.tx, 0) / ch.tgt.length, ay = ch.tgt.reduce((s, t) => s + t.ty, 0) / ch.tgt.length;
      const f = 0.6; ch.tx = cn.tx + (ax - cn.tx) * f; ch.ty = cn.ty + (ay - cn.ty) * f; ch.cell = 100; mkLabel(ch, portrait ? 100 : 130);
      if (ch.extra > 0 && ch.lines.length) ch.lines[ch.lines.length - 1] += ` +${ch.extra}`;
      ch.below = !portrait ? false : ch.ty > cn.ty;
    });
    // idea nodes in idea mode keep default
  }

  // ---------- rendering ----------
  const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  function makeEl(n) {
    const g = svgEl("g", { class: "nd " + n.type + (n.isCtr ? " ctr" : ""), tabindex: "0", role: "button" });
    n.g = g;
    const hit = svgEl("circle", { class: "hit", r: Math.max(24, n.r + 10) }); g.append(hit);
    const fillBody = () => {
      if (n.type === "item") {
        const st = RM.status(n.ref), col = roadColor(n.ref.road);
        const fillc = st === "done" ? col : "var(--card,#fff)";
        const body = n.ref.kind === "build" ? svgEl("rect", { class: "body", x: -n.r, y: -n.r, width: 2 * n.r, height: 2 * n.r, rx: 4, "stroke-width": n.isCtr ? 4 : 3, stroke: col, fill: fillc })   // a coding checkpoint: a square
          : svgEl("circle", { class: "body", r: n.r, "stroke-width": n.isCtr ? 4 : 3, stroke: col, fill: fillc });
        if (st === "needs") body.setAttribute("stroke-dasharray", "4 3");
        g.append(body);
        if (st === "ready") { g.append(svgEl("circle", { class: "halo", r: n.r + 5 })); }
        n.stat = st;
      } else if (n.type === "idea") {
        g.append(svgEl("rect", { class: "body", x: -n.r, y: -n.r, width: 2 * n.r, height: 2 * n.r, transform: "rotate(45)", fill: "var(--mut,#666)", stroke: "var(--card,#fff)", "stroke-width": 1.5 }));
      } else if (n.type === "road") {
        g.append(svgEl("rect", { class: "body", x: -n.r - 3, y: -n.r + 3, width: 2 * n.r + 6, height: 2 * n.r - 6, rx: 8, fill: roadColor(n.ref.id), stroke: "none" }));
      } else if (n.type === "person") {
        g.append(svgEl("circle", { class: "body", r: n.r, fill: "var(--fg,#222)", stroke: "none" }));
        const t = svgEl("text", { y: 4, "text-anchor": "middle", style: "fill:var(--card,#fff);stroke:none;font-size:12px;font-weight:700" }); t.textContent = n.ref.name.split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase(); g.append(t);
      } else {
        g.append(svgEl("circle", { class: "body", r: n.r, fill: "var(--card,#fff)", stroke: "var(--acc,#06c)", "stroke-width": 2, "stroke-dasharray": "3 3" }));
      }
    };
    fillBody();
    const mark = n.type === "item" && marks.get(n.ref.id);
    if (mark) {   // step number of the path being followed
      g.append(svgEl("circle", { cx: n.r * 0.85, cy: -n.r * 0.85, r: 8.5, fill: "var(--fg,#222)", stroke: "var(--card,#fff)", "stroke-width": 1.5 }));
      const t = svgEl("text", { x: n.r * 0.85, y: -n.r * 0.85 + 3.5, "text-anchor": "middle", style: "fill:var(--card,#fff);stroke:none;font-size:10px;font-weight:700" }); t.textContent = mark; g.append(t);
    }
    const lab = svgEl("text", { class: "lb", "text-anchor": "middle" }); g.append(lab); n.lab = lab;
    if (n.type === "item" && !n.isCtr && RM.nextUp({ n: 1 })[0] === n.ref) g.insertBefore(svgEl("circle", { class: "nxt", r: 14 }), g.firstChild.nextSibling);
    g.setAttribute("aria-label", n.type === "item" ? `${n.ref.title}, ${RM.status(n.ref)}` : (n.type === "more" ? "Show more" : (n.ref.name || "")));
    gN.append(g);
  }
  function paintLabel(n) {
    const lab = n.lab; lab.textContent = "";
    const lh = n.isCtr ? 15.5 : n.type === "idea" ? 12 : 13.5;
    const above = !n.below && n.type !== "road" && n.type !== "person";
    const off = n.r + (n.type === "idea" ? 9 : 14);
    const n1 = n.lines.length;
    n.lines.forEach((t, i) => {
      const ts = svgEl("tspan", { x: 0, y: above ? -(off + (n1 - 1 - i) * lh - 3) : off + i * lh - (n.type === "idea" ? 0 : 0) });
      ts.textContent = t; lab.append(ts);
    });
    if (n.type === "road" && !n.isCtr) { /* label below */ }
  }
  function edgeGeom(a, b, kind) {
    let dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    const ra = a.r + 2, rb = b.r + (kind === "seq" || kind === "road" || kind === "author" ? 2 : 5);
    const x1 = a.x + dx * ra, y1 = a.y + dy * ra, x2 = b.x - dx * rb, y2 = b.y - dy * rb;
    const bend = (kind === "same" || kind === "near") ? 0.18 : 0.08, mx = (x1 + x2) / 2 - dy * d * bend, my = (y1 + y2) / 2 + dx * d * bend;
    return `M${x1.toFixed(1)} ${y1.toFixed(1)}Q${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  function styleLink(l, p) {
    const k = l.kind;
    if (k === "seq") { p.setAttribute("stroke", roadColor(l.road)); p.setAttribute("stroke-width", 5); p.setAttribute("opacity", ".75"); }
    else if (k === "road" || k === "author") { p.setAttribute("stroke", "var(--mut,#666)"); p.setAttribute("stroke-width", 1.5); p.setAttribute("opacity", ".55"); }
    else if (k === "path") { p.setAttribute("stroke", "var(--fg,#222)"); p.setAttribute("stroke-width", 4); p.setAttribute("opacity", ".8"); p.setAttribute("marker-end", "url(#rml-ar)"); }
    else if (k === "build") { p.setAttribute("stroke", "var(--acc,#06c)"); p.setAttribute("stroke-width", 2.5); p.setAttribute("opacity", ".85"); p.setAttribute("stroke-dasharray", "7 4"); }
    else if (k === "same") { p.setAttribute("stroke", "var(--mut,#666)"); p.setAttribute("stroke-width", 1.5); p.setAttribute("stroke-dasharray", "2 5"); p.setAttribute("opacity", ".7"); }
    else if (k === "near") { p.setAttribute("stroke", "var(--acc,#06c)"); p.setAttribute("stroke-width", 2); p.setAttribute("stroke-dasharray", "2 5"); p.setAttribute("opacity", ".8"); }
    else { p.setAttribute("stroke", "var(--mut,#666)"); p.setAttribute("stroke-width", k.endsWith("2") ? 1.2 : 1.8); p.setAttribute("opacity", k.endsWith("2") ? ".4" : ".7"); p.setAttribute("marker-end", "url(#rml-ar)"); }
  }

  function draw() {
    for (const n of nodes) { if (!n.g) continue; n.g.setAttribute("transform", `translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`); n.g.setAttribute("opacity", Math.max(0, Math.min(1, n.op)).toFixed(2)); }
    for (const l of links) if (l.el) l.el.setAttribute("d", edgeGeom(l.a, l.b, l.kind));
  }
  let lastTs = 0;
  function step() {
    let moving = false;
    for (const n of nodes) {
      if (n === drag?.n) { n.vx = n.vy = 0; moving = true; continue; }
      const k = 0.075, dmp = 0.74;
      n.vx = (n.vx + (n.tx - n.x) * k) * dmp; n.vy = (n.vy + (n.ty - n.y) * k) * dmp;
      n.x += n.vx; n.y += n.vy;
      const top = n.leaving ? 0 : 1; n.op += (top - n.op) * 0.14;
      if (Math.abs(n.tx - n.x) > 0.3 || Math.abs(n.ty - n.y) > 0.3 || Math.abs(n.vx) > 0.05 || Math.abs(n.vy) > 0.05 || Math.abs(top - n.op) > 0.02) moving = true; else { n.x = n.tx; n.y = n.ty; n.op = top; }
    }
    // soft collision while gliding (keeps labels from stacking)
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j]; if (a.leaving || b.leaving || a === drag?.n || b === drag?.n) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.1, m = a.r + b.r + 4; if (d < m && d > 0) { const s = (m - d) / d * 0.15; a.x -= dx * s; a.y -= dy * s; b.x += dx * s; b.y += dy * s; }
    }
    return moving;
  }
  function frame(ts) {
    raf = 0; if (destroyed) return;
    const dt = lastTs ? Math.min(400, ts - lastTs) : 16; lastTs = ts;   // time based: stays smooth when frames are slow
    let moving = false;
    for (let k = 0, m = Math.max(1, Math.round(dt / 16)); k < m; k++) moving = step();
    for (let i = nodes.length - 1; i >= 0; i--) if (nodes[i].leaving && nodes[i].op < 0.03) { nodes[i].g?.remove(); nodes.splice(i, 1); }
    draw();
    if (moving) raf = requestAnimationFrame(frame); else lastTs = 0;
  }
  const kick = () => { if (reduced) { for (const n of nodes) { n.x = n.tx; n.y = n.ty; n.op = n.leaving ? 0 : 1; } for (let i = nodes.length - 1; i >= 0; i--) if (nodes[i].leaving) { nodes[i].g?.remove(); nodes.splice(i, 1); } draw(); return; } if (!raf) raf = requestAnimationFrame(frame); };

  // ---------- apply a new neighbourhood ----------
  function apply(c, { from } = {}) {
    const P = Object.assign({ portrait: isPortrait() }, dims());
    const B = build(c, P); layout(B, P);
    const oldByKey = new Map(nodes.map(n => [n.key, n]));
    const ctrOld = origin || (ctr && oldByKey.get(keyOf(ctr))) || { x: P.W / 2, y: P.H / 2 };
    const ox = ctrOld.x ?? P.W / 2, oy = ctrOld.y ?? P.H / 2;
    const newNodes = [];
    for (const n of B.nodes) {
      const o = oldByKey.get(n.key);
      if (o && !o.leaving) { // reuse DOM + position
        Object.assign(o, { tx: n.tx, ty: n.ty, lines: n.lines, r: n.r, below: n.below, isCtr: n.isCtr, cell: n.cell, label: n.label, ref: n.ref });
        const was = o.g; o.leaving = false; o.g.remove(); makeEl(o); paintLabel(o);
        B.nodes[B.nodes.indexOf(n)] = o; for (const l of B.links) { if (l.a === n) l.a = o; if (l.b === n) l.b = o; } if (B.ctrNode === n) B.ctrNode = o; if (n.tgt) o.tgt = n.tgt.map(t => t === n ? o : t);
        o.stat = o.stat; void was;
        newNodes.push(o);
      } else {
        n.x = ox + (Math.random() - .5) * 6; n.y = oy + (Math.random() - .5) * 6; n.op = 0; makeEl(n); paintLabel(n); newNodes.push(n);
      }
    }
    // fix chip target refs to final node objects
    const finalByKey = new Map(newNodes.map(n => [n.key, n]));
    for (const n of newNodes) if (n.tgt) n.tgt = n.tgt.map(t => finalByKey.get(t.key) || t);
    // leaving nodes drift to the new centre and fade
    const nc = B.ctrNode; const gone = nodes.filter(o => !finalByKey.has(o.key));
    gone.forEach(o => { o.leaving = true; o.tx = nc.tx; o.ty = nc.ty; });
    // links
    gL.replaceChildren();
    const lkg = svgEl("g", { class: "lk" }); gL.append(lkg);
    B.links.forEach(l => { l.a = finalByKey.get(l.a.key) || l.a; l.b = finalByKey.get(l.b.key) || l.b; const p = svgEl("path"); styleLink(l, p); l.el = p; lkg.append(p); });
    nodes = [...newNodes, ...gone]; links = B.links;
    // draw order: centre last so it sits on top
    nodes.forEach(n => { if (n.g && n.isCtr) gN.append(n.g); });
    ctr = c; info = { B };
    // axis hints + note
    const P2 = P, show = B.levels;
    ax1.style.display = ax2.style.display = show ? "" : "none";
    if (show) {
      const labs = B.axisLabels || ["Needs first", "Unlocks"];
      const cnt = sg => B.nodes.filter(n => n.lv != null && Math.sign(n.lv) === sg && n.type !== "idea" || (B.axisLabels && n.lv != null && Math.sign(n.lv) === sg)).length;
      ax1.textContent = labs[0] + (cnt(-1) ? "" : ": nothing, start here"); ax2.textContent = labs[1] + (cnt(1) ? "" : ": nothing yet");
      if (P2.portrait) { Object.assign(ax1.style, { left: "10px", top: "8px", right: "", bottom: "" }); Object.assign(ax2.style, { left: "10px", bottom: "34px", top: "", right: "" }); }
      else { Object.assign(ax1.style, { left: "12px", top: "8px", right: "", bottom: "" }); Object.assign(ax2.style, { right: "12px", top: "8px", left: "", bottom: "" }); }
    }
    noteEl.textContent = B.note || ""; emptyEl.hidden = true;
    origin = null; kick();
    const payload = { kind: c.kind, item: c.item, idea: c.idea, road: c.road, person: c.person, title: c.kind === "item" ? c.item.title : c.kind === "idea" ? c.idea.name : c.kind === "person" ? c.person.name : c.road.name, hidden: B.hidden, note: B.note, path: pathOn, depth, pathCount: B.pathCount, key: keyOf(c) };
    opts.onCenter && opts.onCenter(payload);
    return payload;
  }

  // ---------- interaction ----------
  function tapNode(n) {
    if (n.type === "more") { more[n.ref] = !more[n.ref]; origin = ctrNodeOf(); apply(ctr); return; }
    origin = n;
    const next = n.type === "item" ? { kind: "item", item: n.ref } : n.type === "idea" ? { kind: "idea", idea: n.ref } : n.type === "road" ? { kind: "road", road: n.ref } : n.type === "person" ? { kind: "person", person: n.ref.items ? n.ref : people.get(norm(n.ref.name)) } : null;
    if (next && next.person !== undefined && !next.person) return;
    if (ctr && next && keyOf(next) !== keyOf(ctr)) pathOn = false;
    if (n.type === "item") apply({ kind: "item", item: n.ref });
    else if (n.type === "idea") apply({ kind: "idea", idea: n.ref });
    else if (n.type === "road") apply({ kind: "road", road: n.ref });
    else if (n.type === "person") apply({ kind: "person", person: n.ref.items ? n.ref : people.get(norm(n.ref.name)) });
  }
  const ctrNodeOf = () => nodes.find(n => n.isCtr && !n.leaving);
  const pt = e => { const r = svg.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  let down = null;
  svg.addEventListener("pointerdown", e => {
    const g = e.target.closest(".nd"); if (!g) return;
    const n = nodes.find(m => m.g === g); if (!n) return;
    down = { n, p: pt(e), moved: false, id: e.pointerId };
  });
  svg.addEventListener("pointermove", e => {
    if (!down) return; const p = pt(e);
    if (!down.moved && Math.hypot(p.x - down.p.x, p.y - down.p.y) > 8) { down.moved = true; drag = { n: down.n }; try { svg.setPointerCapture(down.id); } catch (x) {} }
    if (down.moved) { down.n.x = p.x; down.n.y = p.y; draw(); kick(); }
  });
  const up = e => {
    if (!down) return; const d = down; down = null;
    if (d.moved) { drag = null; kick(); return; }
    tapNode(d.n);
  };
  svg.addEventListener("pointerup", up);
  svg.addEventListener("pointercancel", () => { down = null; drag = null; });
  svg.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { const g = e.target.closest(".nd"); const n = g && nodes.find(m => m.g === g); if (n) { e.preventDefault(); tapNode(n); } } });

  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => { if (ctr && container.offsetWidth && Math.abs(lastW - container.offsetWidth) + Math.abs(lastH - container.offsetHeight) > 2) { lastW = container.offsetWidth; lastH = container.offsetHeight; apply(ctr); } }) : null;
  let lastW = 0, lastH = 0; ro && ro.observe(container);
  const off = RM.on(() => { people = peopleIndex(RM); if (!ctr) return; if (ctr.kind === "item" && !RM.data.byId[ctr.item.id]) { center("next"); return; } if (ctr.kind === "road" && !RM.data.roadById[ctr.road.id]) { center("next"); return; } apply(ctr); });

  function center(s, o = {}) {
    const c = resolve(s); if (!c) return null;
    if (o.path != null) pathOn = !!o.path; else if (!ctr || keyOf(c) !== keyOf(ctr)) pathOn = false;   // "Path to here" never sticks to the next centre
    more = { n: false, u: false, p: false, r: false };
    if (ctr && keyOf(c) !== keyOf(ctr)) origin = ctrNodeOf() || null;
    lastW = container.offsetWidth; lastH = container.offsetHeight;
    return apply(c);
  }
  return {
    center,
    setFilters(f) { filters = { roads: [], kinds: [], status: [], ...f }; if (ctr) apply(ctr); },
    setPath(on) { pathOn = !!on; more.p = false; if (ctr) return apply(ctr); },
    getPath: () => pathOn,
    setMarks(ids) { marks = new Map((ids || []).map((id, i) => [id, i + 1])); if (ctr) apply(ctr); },
    setDepth(d) { depth = d === 2 ? 2 : 1; if (ctr) return apply(ctr); },
    refresh() { people = peopleIndex(RM); if (ctr) apply(ctr); },
    current: () => ctr,
    destroy() { destroyed = true; cancelAnimationFrame(raf); off(); ro && ro.disconnect(); container.classList.remove("rml"); container.innerHTML = ""; },
  };
}
