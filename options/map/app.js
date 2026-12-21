// One page, two modes of the same map. Overview (graph-atlas.js) is "see all the paths"; Focus (graph-local.js) is
// "investigate one read and build your own path". One search, one filter set, one card, and paths you can share.
import { loadMap } from "../../core.js";
import { mountLocalGraph, findThings } from "../../graph-local.js";
import { mountAtlas } from "../../graph-atlas.js";
import { initSharing, renderParsed } from "../../share-ui.js";
import { qrSvg } from "../../qr.js";
import { openSync } from "../../sync-ui.js";
import { roadReads, roadStepsHTML } from "../../road-card.js";
import { startSync } from "../../sync-run.js";
import { takeCodeFromLink } from "../../sync-ui-code.js";
import { hostOf, loadBlocked, isBlocked, isOffMap, guardPath } from "../../guards.js";
import { bases, parseGh, repoPage, mapLink, fetchRepoPath, fetchStars, searchRepos, repoFiles, zipFiles, TOPIC, FILE } from "../../repo.js";

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const trunc = (s, n) => (s = String(s ?? "")).length > n ? s.slice(0, n - 1) + "…" : s;
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
function toast(m) { const t = document.createElement("div"); t.className = "toast"; t.textContent = m; document.body.append(t); setTimeout(() => t.remove(), 2800); }

const MAPF = /^[\w-]+\.json$/.test(new URLSearchParams(location.search).get("map") || "") ? new URLSearchParams(location.search).get("map") : "map.json";   // ?map=map-v2.json compares another map file in the repo root
const RM = await loadMap(new URL("../../" + MAPF, import.meta.url).href);   // also reads builds.json next to it, if there is one
const D = RM.data;
// hosts and URL prefixes the map hides
const BLOCKED = await loadBlocked(new URL("../../blocked.json", import.meta.url).href);
const GH = bases(location.search, location.hostname);   // ?ghbase= and ?ghapi= swap in fake GitHub hosts, on localhost only (tests)
const stars = {};
let mode = "atlas", foc = null, cardKey = "", cardFull = false;
const atl = { sel: null, goal: null, expanded: [] };
let shown = null, shownSig = "", shownDirty = false, incoming = null, A, L;
const filters = { roads: [], kinds: [], status: [] };

// ---------- mounting ----------
const linkCode = takeCodeFromLink();   // a "#code=" sync link; read it before initSharing rewrites the hash
const showFocus = f => { if (f && f.roads && f.roads[0]) { setMode("atlas"); A.expandRoad(f.roads[0]); } };
initSharing(RM, { toast, onFocus: showFocus });
L = mountLocalGraph($("#local"), RM, { onCenter: p => { foc = p; syncCtl(); renderCard(); } });
A = mountAtlas($("#atlas"), RM, {
  onOpen: it => { atl.sel = it; renderCard(); },
  onGoal: g => { atl.goal = g; renderCard(); },
  onState: s => { atl.expanded = s.expanded; renderCard(); },
  onTap: it => { if (!it) return false; goFocus(it.id); return true; },   // tap a read: glide into Focus on it
});
window.A = A; window.L = L; window.RM = RM;
startSync(RM, { toast, onFocus: showFocus });
$("#sync").onclick = () => openSync(RM, toast, $("#dlg-sync"));
if (linkCode) openSync(RM, toast, $("#dlg-sync"), linkCode);
if ("serviceWorker" in navigator) navigator.serviceWorker.register(new URL("../../sw.js", import.meta.url)).catch(() => {});   // installable app, works offline

// ---------- modes ----------
function setMode(m) {
  if (m === mode) return;
  mode = m; $("#app").dataset.mode = m;
  $("#atlas").classList.toggle("on", m === "atlas"); $("#local").classList.toggle("on", m === "focus");
  if (m === "atlas" && shownDirty) { shownDirty = false; applyShown(); }
  closeSearch(); syncCtl(); renderCard();
}
function goFocus(spec, o) { setMode("focus"); L.center(spec, o); }
function goAtlas() { setMode("atlas"); }
function syncCtl() {
  const f = mode === "focus";
  $("#ov").hidden = !f;
  $("#path").hidden = $("#depth").hidden = !f || !foc || foc.kind === "person";
  if (foc) {
    $("#path").setAttribute("aria-pressed", String(!!foc.path));
    $("#depth").setAttribute("aria-pressed", String(foc.depth === 2));
  }
}
$("#ov").onclick = goAtlas;
$("#path").onclick = () => L.setPath(!L.getPath());
$("#depth").onclick = () => L.setDepth(foc && foc.depth === 2 ? 1 : 2);

// ---------- next read: prefers the road you are in ----------
function currentRoad() {
  if (mode === "focus") return !foc ? null : foc.kind === "item" ? foc.item.road : foc.kind === "road" ? foc.road.id : null;
  return atl.sel ? atl.sel.road : atl.expanded.length === 1 && !atl.goal ? atl.expanded[0] : null;
}
function nextRead() {
  const r = currentRoad();
  if (r) { const x = RM.nextUp({ n: 300, roads: [r] }).find(i => i.road === r); if (x) return x; }
  return RM.nextUp({ n: 1 })[0] || null;
}
function updateNext() { const n = nextRead(); $("#next").disabled = !n; $("#next").title = n ? "Next: " + n.title : ""; }
function gotoRead(id) { if (mode === "atlas") A.flyTo(id); else L.center(id); }
function openNow() { return mode === "atlas" ? atl.sel : foc && foc.kind === "item" ? foc.item : null; }
$("#next").onclick = () => {
  const n = nextRead(); if (!n) return;
  const cur = openNow();
  if (cur && cur.id === n.id) toast("That read is already open. Mark it done to move on.");
  else gotoRead(n.id);
};

// ---------- search: reads and people open Focus; roads and ideas open the Overview ----------
let res = [];
function closeSearch() { $("#res").hidden = true; }
function runSearch() {
  const q = $("#q").value.trim(), box = $("#res");
  if (!q) { box.hidden = true; return; }
  res = findThings(RM, q);
  box.innerHTML = res.length ? res.map((r, i) => `<button role="option" data-i="${i}"><span class="ty">${r.type === "item" ? "read" : r.type}</span><span class="tt"><b>${esc(r.label)}</b><small>${esc(r.sub)}</small></span></button>`).join("") : `<button disabled><span class="tt"><b>Nothing found</b><small>Try fewer words</small></span></button>`;
  box.hidden = false;
}
function pick(r) {
  closeSearch(); $("#q").value = ""; $("#q").blur();
  if (r.type === "item") goFocus(r.id);
  else if (r.type === "person") goFocus({ person: r.name });
  else if (r.type === "road") { setMode("atlas"); A.expandRoad(r.id); }
  else { setMode("atlas"); A.goal(r.id); }
}
$("#q").oninput = runSearch;
$("#q").onkeydown = e => { if (e.key === "Enter" && res[0] && !$("#res").hidden) pick(res[0]); if (e.key === "Escape") closeSearch(); };
$("#res").onclick = e => { const b = e.target.closest("button[data-i]"); if (b) pick(res[+b.dataset.i]); };
document.addEventListener("pointerdown", e => { if (!e.target.closest("#res") && e.target !== $("#q")) closeSearch(); if (!e.target.closest("#flt,#fbtn")) setFilterOpen(false); });

// ---------- one filter set for both views ----------
const KINDS = [...new Set(D.items.map(i => i.kind))].filter(k => k !== "saved").sort();
const kindName = k => (k[0].toUpperCase() + k.slice(1)).replace("-", " ");
function chips(host, items, key) {
  host.innerHTML = items.map(([v, l, c]) => `<button class="chip" data-v="${esc(v)}" aria-pressed="false">${c ? `<i style="--c:${c}"></i>` : ""}${esc(l)}</button>`).join("");
  host.onclick = e => {
    const b = e.target.closest(".chip"); if (!b) return;
    const a = filters[key], v = b.dataset.v, i = a.indexOf(v); i < 0 ? a.push(v) : a.splice(i, 1);
    b.setAttribute("aria-pressed", String(i < 0)); applyFilters();
  };
}
function applyFilters() {
  L.setFilters(filters); A.setFilters({ roads: filters.roads, kinds: filters.kinds, status: filters.status });
  const n = filters.roads.length + filters.kinds.length + filters.status.length;
  $("#fbtn").textContent = n ? `Filters (${n})` : "Filters"; $("#fbtn").setAttribute("aria-pressed", String(!!n));
}
function buildRoadChips() { chips($("#froads"), D.roads.map(r => [r.id, r.name, `var(--r-${r.id})`]), "roads"); $("#froads").querySelectorAll(".chip").forEach(b => b.setAttribute("aria-pressed", String(filters.roads.includes(b.dataset.v)))); }
buildRoadChips();
chips($("#fkinds"), KINDS.map(k => [k, kindName(k)]), "kinds");
chips($("#fstat"), [["ready", "Ready"], ["needs", "Needs first"], ["done", "Done"]], "status");
function setFilterOpen(on) { $("#flt").hidden = !on; $("#fbtn").setAttribute("aria-expanded", String(on)); }
$("#fbtn").onclick = () => setFilterOpen($("#flt").hidden);
if ($("#fdone")) $("#fdone").onclick = () => setFilterOpen(false);

// ---------- the card ----------
const STAT = { done: "Done", ready: "Ready", needs: "Needs reads first" };
const col = id => `var(--r-${id},#888)`;
function view() {
  if (mode === "focus") return foc;
  if (atl.sel) return { kind: "item", item: atl.sel };
  if (atl.goal) return { kind: "goal", goal: atl.goal };
  if (atl.expanded.length === 1) { const r = D.roadById[atl.expanded[0]]; return r ? { kind: "road", road: r } : null; }
  return null;
}
const viewKey = v => !v ? "" : v.kind + ":" + (v.item ? v.item.id : v.road ? v.road.id : v.idea ? v.idea.id : v.person ? v.person.name : v.goal ? v.goal.id : "");
function inActivePath(id) { const p = RM.paths.active(); return !!(p && p.items.includes(id)); }
const isBuild = it => it.kind === "build";
const pairsOf = it => isBuild(it) ? (it.after || []).map(a => D.byId[a]).filter(Boolean) : D.items.filter(x => isBuild(x) && (x.after || []).includes(it.id));
function pairsHTML(it) {   // the builds that pair with a read, or the reads a build pairs with
  const ps = pairsOf(it); if (!ps.length) return "";
  return `<p class="by" style="display:block;margin:0 0 6px;font-size:13px">${isBuild(it) ? "Try it after reading" : "Try building it"}:</p><div class="pairs">${ps.map(x => `<button class="chip${isBuild(x) ? " bq" : ""}" data-act="fly" data-id="${esc(x.id)}">${isBuild(x) ? '<i class="sq"></i>' : ""}${esc(trunc(x.title, 34))}</button>`).join("")}</div>`;
}
function openHTML(it) {   // the Open button, or a short note when the link's host is blocked
  if (isOffMap(it) && isBlocked(it.url, BLOCKED)) {
    return `<span class="tag">Link hidden: ${esc(hostOf(it.url))} is blocked on this map</span>`;
  }
  const label = isBuild(it) ? "Build it" : "Open";
  const attrs = `class="btn pri open" href="${esc(it.url)}" target="_blank" rel="noopener"`;
  return `<a ${attrs}>${label}</a>`;
}
function offMapHTML(it) {   // a clear badge on a read that is not in map.json
  if (!isOffMap(it)) return "";
  const tip = "Added by you or by a shared link; not checked by the map";
  return `<span class="tag off" title="${tip}">not on the map · ${esc(hostOf(it.url))}</span>`;
}
// Optional reads beside this one: helpful ideas and side reads, never required first.
function goesWithHTML(it) {
  const gw = RM.goesWith(it);
  if (!gw.length) return "";
  const attrs = g => `class="chip" data-act="fly" data-id="${esc(g.item.id)}" title="${esc(g.why)}"`;
  const chip = g => `<button ${attrs(g)}>${esc(trunc(g.item.title, 34))}</button>`;
  const head = `<p class="by gw-head">Also good (optional):</p>`;
  return `${head}<div class="pairs">${gw.map(chip).join("")}</div>`;
}
function itemActs(it) {
  const st = RM.status(it), inP = inActivePath(it.id), ap = RM.paths.active();
  return `<div class="acts">${openHTML(it)}
    <button class="btn" data-act="tick" aria-pressed="${st === "done"}">${st === "done" ? "Undo done" : "Mark done"}</button>
    <button class="btn" data-act="addpath" aria-pressed="${inP}" title="${esc(ap ? ap.name : "Starts a new path")}">${inP ? "In my path ✓" : "Add to my path"}</button>
    ${mode === "atlas" ? '<button class="btn" data-act="focus">See what it needs</button>' : ""}
    ${it.kind === "saved" || String(it.id).startsWith("me:") ? '<button class="btn" data-act="rm">Remove</button>' : ""}</div>`;
}
function cardHTML(v) {
  const hid = v.hidden ? `<span class="tag">${v.hidden} hidden by filters</span>` : "";
  if (v.kind === "item") {
    const it = v.item, st = RM.status(it), u = RM.unlocks(it), first = RM.readFirst(it), helps = RM.helpsFirst(it);
    const bq = isBuild(it), meta = bq ? `${it.lang ? `<span class="tag">${esc(it.lang)}</span>` : ""}${it.repo ? `<a class="tag" href="https://github.com/${esc(it.repo)}" target="_blank" rel="noopener">${esc(it.repo)}</a>` : ""}` : "";
    return `<p class="eyebrow"><i class="${bq ? "sq" : ""}" style="--c:${col(it.road)}"></i>${esc((D.roadById[it.road] || {}).name || it.road)} · ${bq ? "build (code it yourself)" : esc(it.kind)}</p><h2>${esc(it.title)}</h2>
      ${it.author ? `<p class="by">${esc(it.author)}</p>` : ""}${it.why ? `<p class="why">${esc(it.why)}</p>` : ""}
      <div class="meta"><span class="tag ${st === "ready" ? "ok" : ""}">${STAT[st]}</span>${offMapHTML(it)}${meta}${u ? `<span class="tag">opens up ${plural(u, "read")}</span>` : ""}${st === "needs" ? `<span class="tag">first: ${esc(first.map(f => D.ideaName(f.idea)).slice(0, 2).join(", "))}</span>` : ""}${helps.length ? `<span class="tag" title="Helpful, not required">helpful to know: ${esc(helps.map(f => D.ideaName(f.idea)).slice(0, 2).join(", "))}</span>` : ""}${hid}</div>${itemActs(it)}${goesWithHTML(it)}${pairsHTML(it)}${v.note ? `<p class="by" style="margin-top:8px;font-size:12.5px">${esc(v.note)}</p>` : ""}`;
  }
  if (v.kind === "road") {
    const r = v.road, its = roadReads(D, r), dn = its.filter(i => RM.isDone(i.id)).length, nx = nextRead();
    const nxHere = RM.nextUp({ n: 300, roads: [r.id] }).find(i => i.road === r.id);
    return `<p class="eyebrow"><i style="--c:${col(r.id)}"></i>Road</p><h2>${esc(r.name)}</h2><p class="why">${esc(r.q || "")}</p><div class="meta"><span class="tag">${dn}/${its.length} core done</span>${hid}</div>
      <div class="acts">${nxHere ? `<button class="btn pri wrap" data-act="gonext">Next here: ${esc(trunc(nxHere.title, 34))}</button>` : ""}${r.id === "mine" ? "" : `<button class="btn wrap" data-act="goal" aria-pressed="${!!v.path}">Reading order to here</button>`}</div>${roadStepsHTML(RM, D, r, { esc, trunc })}`;
  }
  if (v.kind === "idea") {
    const i = v.idea, tn = D.items.filter(x => (x.covers || []).includes(i.id)).length, nn = D.items.filter(x => (x.needs || []).includes(i.id) && !(x.covers || []).includes(i.id)).length;
    return `<p class="eyebrow">Idea</p><h2>${esc(i.name)}</h2>${i.def ? `<p class="why">${esc(i.def)}</p>` : ""}<div class="meta"><span class="tag">${plural(tn, "read")} teach it</span><span class="tag">${nn} need it</span>${hid}</div><div class="acts"><button class="btn wrap" data-act="goal" aria-pressed="${!!v.path}">Reading order to this idea</button><button class="btn wrap" data-act="ideagoal">Show it on the overview</button></div>`;
  }
  if (v.kind === "person") {
    const q = v.person, rs = new Set(q.items.map(i => i.road));
    return `<p class="eyebrow">Person</p><h2>${esc(q.name)}</h2><div class="meta"><span class="tag">${plural(q.items.length, "read")}</span><span class="tag">${plural(rs.size, "road")}</span>${hid}</div><p class="by" style="font-size:13px">Tap one of their reads to see what it needs and unlocks.</p>`;
  }
  if (v.goal.custom) return pathCardHTML(v.goal);
  const g = v.goal, steps = g.path.map(i => `<li class="${RM.isDone(i.id) ? "done" : ""}"><button data-act="fly" data-id="${esc(i.id)}">${esc(trunc(i.title, 44))}</button></li>`).join("");
  const nxt = g.path.find(i => !RM.isDone(i.id) && RM.status(i) === "ready") || g.path.find(i => !RM.isDone(i.id));
  return `<p class="eyebrow">${g.custom ? "Path" : "Reading order"}</p><h2>${esc(g.label)}</h2>
    <p class="by" style="display:block">${g.path.length ? plural(g.path.length, "read") + (g.custom ? ", in your order" : ", basics first") + ", across " + plural(g.roads.length, "road") : "Nothing left to read for this goal."}${g.gaps && g.gaps.length ? " No read yet for: " + esc(g.gaps.join(", ")) : ""}</p>
    <div class="acts">${nxt ? `<button class="btn pri wrap" data-act="fly" data-id="${esc(nxt.id)}">Start: ${esc(trunc(nxt.title, 30))}</button>` : ""}${g.custom ? '<button class="btn" data-act="hidepath">Hide path</button>' : '<button class="btn wrap" data-act="savepath">Save as my path</button><button class="btn" data-act="clear">Clear</button>'}</div>
    <ol class="steps" style="margin-top:8px">${steps}</ol>`;
}
// a path you follow: every read as a numbered stop, with its full title, author and why it is there
function pathCardHTML(g) {
  const done = g.path.filter(i => RM.isDone(i.id)).length, next = g.path.find(i => !RM.isDone(i.id));
  const stops = g.path.map((i, n) => `<li class="${RM.isDone(i.id) ? "done" : i === next ? "next" : ""}"><button data-act="fly" data-id="${esc(i.id)}">
    <b class="num">${RM.isDone(i.id) ? "✓" : n + 1}</b><span><strong>${esc(i.title)}</strong><small>${esc(i.author || "")}</small><em>${esc(i.why || "")}</em></span></button></li>`).join("");
  return `<p class="eyebrow">Your path</p><h2>${esc(g.label)}</h2>
    <p class="prog">${done} of ${plural(g.path.length, "read")} done</p><div class="bar"><i style="width:${g.path.length ? 100 * done / g.path.length : 0}%"></i></div>
    <ol class="stops">${stops}</ol>
    <div class="acts pathacts">${next ? `<button class="btn pri" data-act="fly" data-id="${esc(next.id)}">${done ? "Next read" : "Start"}</button>` : ""}<button class="btn" data-act="hidepath">Hide path</button></div>`;
}
function renderCard() {
  const v = view(), el = $("#card"); updateNext();
  if (!v) { el.hidden = true; el.innerHTML = ""; cardKey = ""; return; }
  const k = viewKey(v); if (k !== cardKey) { cardKey = k; cardFull = false; }
  el.hidden = false; el.classList.toggle("pathcard", v.kind === "goal" && !!v.goal.custom); el.classList.toggle("full", cardFull); el.innerHTML = cardHTML(v);
}
$("#card").onclick = e => {
  if (e.target.closest("h2")) { cardFull = !cardFull; $("#card").classList.toggle("full", cardFull); return; }
  const b = e.target.closest("[data-act]"); if (!b) return;
  const act = b.dataset.act, v = view(), it = v && v.item;
  if (act === "tick" && it) tickRead(it);
  else if (act === "addpath" && it) togglePath(it);
  else if (act === "focus" && it) goFocus(it.id);
  else if (act === "rm" && it) { RM.removeLink(it.id); if (mode === "atlas") { atl.sel = null; A.collapse(); } else { const n = nextRead(); n ? L.center(n.id) : goAtlas(); } toast("Removed"); }
  else if (act === "fly") gotoRead(b.dataset.id);
  else if (act === "gonext") { const x = RM.nextUp({ n: 300, roads: [v.road.id] }).find(i => i.road === v.road.id); if (x) gotoRead(x.id); }
  else if (act === "goal") { if (mode === "focus") L.setPath(!L.getPath()); else A.goal(v.road.id); }
  else if (act === "ideagoal") { setMode("atlas"); A.goal(v.idea.id); }
  else if (act === "clear") A.collapse();
  else if (act === "hidepath") hidePath();
  else if (act === "savepath") { const g = v.goal, p = RM.addPath({ name: "Path to " + g.label, items: g.path.map(i => i.id) }); toast(`Saved as “${p.name}”`); openPaths(p.id); }
};
function tickRead(it) {
  const done = !RM.isDone(it.id);
  RM.tick(it.id, done);
  if (done) toast("Marked done. Tap Next read for what comes next.");
}
function togglePath(it) {
  const ap = RM.paths.active();
  if (ap && ap.items.includes(it.id)) { RM.paths.drop(ap.id, it.id); toast(`Removed from “${ap.name}”`); return; }
  RM.paths.addToActive(it.id); const p = RM.paths.active(); toast(`Added to “${p.name}” (${plural(p.items.length, "read")})`);
}
RM.on(() => { renderCard(); renderPathsUI(); });

// ---------- followed path: highlight on the map, step strip ----------
const pathIds = p => p ? p.items.filter(i => D.byId[i]) : [];
const sigOf = p => p ? p.name + "|" + pathIds(p).join(",") : "";
function applyShown() {
  const p = shown && RM.paths.get(shown), ids = pathIds(p);
  shownSig = sigOf(p);
  L.setMarks(ids);
  if (mode === "atlas") { if (ids.length) A.showPath(ids, p.name); else if (atl.goal && atl.goal.custom) A.collapse(); }
  else shownDirty = true;
  renderStrip();
}
function showPathById(id, { go = true } = {}) {
  const p = RM.paths.get(id); if (!p) return;
  shown = id; applyShown();
  const ids = pathIds(p);
  if (mode === "focus" && go && ids.length) L.center(ids.find(i => !RM.isDone(i)) || ids[0]);
}
function hidePath() { shown = null; shownSig = ""; applyShown(); }
function renderStrip() {
  const el = $("#strip"), p = shown && RM.paths.get(shown);
  if (!p) { el.hidden = true; el.innerHTML = ""; return; }
  const ids = pathIds(p), dn = ids.filter(i => RM.isDone(i)).length, nx = ids.find(i => !RM.isDone(i));
  el.hidden = false;
  el.innerHTML = `<span class="lab">${esc(p.name)} · ${dn}/${ids.length}</span>` + ids.map((id, i) => `<button class="step ${RM.isDone(id) ? "done" : ""} ${id === nx ? "next" : ""} ${isBuild(D.byId[id]) ? "bld" : ""}" data-id="${esc(id)}"><b>${i + 1}</b><span>${esc(trunc(D.byId[id].title, 26))}</span></button>`).join("") + (p.repo ? `<a class="step" href="${esc(repoPage(parseGh(p.repo) || { slug: p.repo }))}" target="_blank" rel="noopener">★ ${esc(trunc(p.repo, 28))}</a>` : "") + `<button class="step" data-hide><span>Hide</span></button>`;
}
$("#strip").onclick = e => { const b = e.target.closest("button"); if (!b) return; if (b.hasAttribute("data-hide")) hidePath(); else gotoRead(b.dataset.id); };

// ---------- my paths: several, named, reorderable ----------
let panelId = null, confirmDel = false, cpFor = null;
function anchorFor(p, id) {   // the map read a checkpoint after step `id` pairs with: that step, else the nearest read before it, else the first read after it
  const ok = x => D.byId[x] && !isBuild(D.byId[x]) && !String(x).startsWith("me:") && !D.items.some(y => y.id === x && y.kind === "saved");
  const i = p.items.indexOf(id), before = p.items.slice(0, i + 1).reverse().find(ok);
  return before || p.items.slice(i + 1).find(ok) || null;
}
function cpForm(p, id) {
  const anchor = anchorFor(p, id), bs = D.builds.filter(b => !p.items.includes(b.id)).sort((a, b) => ((b.after || []).includes(anchor) - (a.after || []).includes(anchor)));
  return `<li class="cpf"><div class="mut">Checkpoint after step ${p.items.indexOf(id) + 1}: something to build yourself.</div>
    ${bs.length ? `<select class="share-in" id="cpb" aria-label="Pick a build"><option value="">Pick a build from the map…</option>${bs.map(b => `<option value="${esc(b.id)}">${esc(trunc(b.title, 60))}</option>`).join("")}</select><div class="mut">or add your own</div>` : ""}
    <input class="share-in" id="cpt" placeholder="Title, for example: Build a decision tree" maxlength="200" aria-label="Checkpoint title"><input class="share-in" id="cpu" placeholder="https://github.com/you/repo/tree/main/folder" inputmode="url" aria-label="Checkpoint link" ${anchor ? "" : "disabled"}>
    <p class="mut" id="cpe" ${anchor ? "hidden" : ""}>${anchor ? "" : "Own checkpoints need a read from the map in the path. Pick a build instead."}</p>
    <div class="acts"><button class="btn pri" data-cpadd>Add checkpoint</button><button class="btn" data-cpx>Cancel</button></div></li>`;
}
function addCheckpointAfter(id) {
  const p = RM.paths.get(panelId), pick = $("#cpb") ? $("#cpb").value : "", url = $("#cpu").value.trim(), title = $("#cpt").value.trim(), err = m => { $("#cpe").hidden = false; $("#cpe").textContent = m; };
  try {
    if (pick) RM.paths.add(panelId, pick, id);
    else {
      if (!/^https?:\/\/[^\s]+$/i.test(url)) return err("Add a link starting with https:// to the folder or repo, or pick a build above.");
      const a = anchorFor(p, id); if (!a) return err("Own checkpoints need a read from the map in the path.");
      const cp = RM.addCheckpoint({ after: a, title, url }); if (!RM.paths.add(panelId, cp.id, id)) return err("That checkpoint is already in this path.");
    }
    cpFor = null; renderPathPanel(); toast("Checkpoint added");
  } catch (e) { err(e.message); }
}
function renderPathsUI() {
  const n = RM.paths.list().length; $("#paths").textContent = n ? `Paths (${n})` : "Paths";
  if (shown) { const p = RM.paths.get(shown); if (!p) { shown = null; applyShown(); } else if (sigOf(p) !== shownSig) applyShown(); else renderStrip(); }
  if ($("#dlg-paths").open) renderPathPanel();
}
function openPaths(id) { panelId = id || (RM.paths.active() || {}).id || null; confirmDel = false; renderPathPanel(); if (!$("#dlg-paths").open) $("#dlg-paths").showModal(); }
function renderPathPanel() {
  const list = RM.paths.list(); if (!list.some(p => p.id === panelId)) panelId = list[0] ? list[0].id : null;
  $("#ptabs").innerHTML = list.map(p => `<button class="chip" data-p="${esc(p.id)}" aria-pressed="${p.id === panelId}">${esc(trunc(p.name, 22))} (${p.items.length})</button>`).join("") + `<button class="chip" data-newp>+ New path</button>`;
  const p = list.find(x => x.id === panelId), box = $("#pbody");
  if (!p) { box.innerHTML = `<p class="mut">No paths yet. Open a read and tap “Add to my path”, or start one here.</p><div class="acts"><button class="btn" data-close>Close</button></div>`; return; }
  const rows = p.items.map((id, i) => { const it = D.byId[id]; return `<li class="${it && RM.isDone(id) ? "done" : ""}"><span class="n">${i + 1}</span><button class="t" data-go="${esc(id)}" ${it ? "" : "disabled"}>${it && isBuild(it) ? '<i class="sq"></i>' : ""}${esc(it ? it.title : "A read that is not on this map")}</button><button class="ic" data-cp="${esc(id)}" aria-label="Add a checkpoint after this step" title="Add a checkpoint after this step">＋▣</button><button class="ic" data-up="${esc(id)}" aria-label="Move up" ${i ? "" : "disabled"}>↑</button><button class="ic" data-down="${esc(id)}" aria-label="Move down" ${i < p.items.length - 1 ? "" : "disabled"}>↓</button><button class="ic" data-drop="${esc(id)}" aria-label="Remove from path">✕</button></li>${cpFor === id ? cpForm(p, id) : ""}`; }).join("");
  box.innerHTML = `<input class="pname" id="pname" value="${esc(p.name)}" maxlength="80" aria-label="Path name">
    ${p.by ? `<p class="mut">From ${esc(p.by)}</p>` : ""}${p.repo ? `<p class="mut">From GitHub: <a href="${esc(repoPage(parseGh(p.repo) || { slug: p.repo }))}" target="_blank" rel="noopener">${esc(p.repo)}</a> <a class="btn sm" href="${esc(repoPage(parseGh(p.repo) || { slug: p.repo }))}" target="_blank" rel="noopener">★ Star on GitHub</a></p>` : ""}${p.note ? `<p class="mut">${esc(p.note)}</p>` : ""}
    ${p.items.length ? `<ol class="plist">${rows}</ol>` : `<p class="mut">Empty. Open a read and tap “Add to my path”.</p>`}
    <div class="acts"><button class="btn pri" data-show ${p.items.length ? "" : "disabled"}>Show on map</button><button class="btn" data-share ${p.items.length ? "" : "disabled"}>Share</button><button class="btn" data-repo ${p.items.length ? "" : "disabled"}>Put this path in a repo</button><button class="btn" data-del>${confirmDel ? "Tap again to delete" : "Delete path"}</button><button class="btn" data-close>Close</button></div>`;
}
$("#paths").onclick = () => openPaths();
$("#ptabs").onclick = e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.hasAttribute("data-newp")) { const p = RM.paths.create("Path " + (RM.paths.list().length + 1)); panelId = p.id; }
  else { panelId = b.dataset.p; RM.paths.setActive(panelId); }
  confirmDel = false; cpFor = null; renderPathPanel();
};
$("#pbody").onchange = e => { if (e.target.id === "pname") RM.paths.rename(panelId, e.target.value); };
$("#pbody").onclick = e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.cp) { cpFor = cpFor === b.dataset.cp ? null : b.dataset.cp; renderPathPanel(); if (cpFor) { const f = $("#cpb") || $("#cpt"); f && f.focus(); } }
  else if (b.hasAttribute("data-cpadd")) addCheckpointAfter(cpFor);
  else if (b.hasAttribute("data-cpx")) { cpFor = null; renderPathPanel(); }
  else if (b.hasAttribute("data-repo")) openRepo(panelId);
  else if (b.dataset.up) RM.paths.move(panelId, b.dataset.up, -1);
  else if (b.dataset.down) RM.paths.move(panelId, b.dataset.down, 1);
  else if (b.dataset.drop) RM.paths.drop(panelId, b.dataset.drop);
  else if (b.dataset.go) { $("#dlg-paths").close(); gotoRead(b.dataset.go); }
  else if (b.hasAttribute("data-show")) { $("#dlg-paths").close(); showPathById(panelId); }
  else if (b.hasAttribute("data-share")) openShare(panelId);
  else if (b.hasAttribute("data-del")) { if (!confirmDel) { confirmDel = true; renderPathPanel(); } else { confirmDel = false; RM.paths.remove(panelId); toast("Path deleted"); } }
  else if (b.hasAttribute("data-close")) $("#dlg-paths").close();
};
for (const d of document.querySelectorAll("dialog")) d.addEventListener("click", e => { if (e.target === d) d.close(); });

// ---------- share a path: link, copy, QR ----------
function openShare(id) {
  const p = RM.paths.get(id); if (!p) return;
  const root = $("#share");
  root.innerHTML = `<h3>Share “${esc(trunc(p.name, 40))}”</h3><p class="mut">${plural(p.items.length, "read")}. Anyone with the link sees your path and can follow it. Nothing else of yours is in it.</p>
    <input class="share-in" id="sby" placeholder="Your name (optional)" maxlength="60" value="${esc(p.by || "")}" aria-label="Your name"><input class="share-in" id="snote" placeholder="A note for them (optional)" maxlength="300" value="${esc(p.note || "")}" aria-label="Note">
    <input class="share-link" id="slink" readonly aria-label="Path link"><div class="qr" id="sqr"></div><p class="mut" id="serr" hidden></p>
    <div class="acts"><button class="btn pri" id="scopy" autofocus>Copy link</button>${navigator.share ? '<button class="btn" id="ssend">Share…</button>' : ""}<button class="btn" id="sclose">Done</button></div>`;
  const url = () => location.href.split("#")[0] + RM.pathLink({ ...p, by: $("#sby").value.trim(), note: $("#snote").value.trim() });
  const refresh = () => {
    const u = url(); $("#slink").value = u;
    try { $("#sqr").innerHTML = qrSvg(u); $("#sqr").hidden = false; $("#serr").hidden = true; } catch (e) { $("#sqr").hidden = true; $("#serr").hidden = false; $("#serr").textContent = "This path is too long for a QR code. Copy the link instead."; }
  };
  $("#sby").oninput = $("#snote").oninput = refresh; refresh();
  $("#slink").onfocus = () => $("#slink").select();
  $("#scopy").onclick = async () => { try { await navigator.clipboard.writeText($("#slink").value); toast("Link copied"); } catch { $("#slink").select(); toast("Select the link and copy it"); } };
  const sd = $("#ssend"); if (sd) sd.onclick = () => navigator.share({ title: p.name, url: $("#slink").value }).catch(() => {});
  $("#sclose").onclick = () => $("#dlg-share").close();
  $("#dlg-share").showModal();
}

// ---------- an incoming path link: #path=... or ?path=gh:owner/repo ----------
function checkIncoming() {
  const p = RM.pendingPath();
  if (p) { incoming = guardPath(p, BLOCKED); showBanner(); }
}
// The links in a shared path that are not on the map, each with its host,
// shown before anything is saved.
function offMapListHTML(p) {
  if (!p.links.length) return "";
  const badge = url => `<span class="tag off">not on the map · ${esc(hostOf(url))}</span>`;
  const row = l => `<li>${esc(trunc(l[1] || hostOf(l[0]), 60))} ${badge(l[0])}</li>`;
  const rows = p.links.slice(0, 8).map(row).join("");
  const more = p.links.length > 8 ? `<li>and ${p.links.length - 8} more</li>` : "";
  return `<ul class="mut offlist">${rows}${more}</ul>`;
}
function blockedNoteHTML(p) {
  if (!p.blocked) return "";
  const whose = p.blocked === 1 ? "its host is" : "their hosts are";
  const text = `${plural(p.blocked, "link")} hidden: ${whose} blocked on this map.`;
  return `<div class="mut">${text}</div>`;
}
const starTxt = slug => (stars[slug] == null ? "" : ` · ★ ${stars[slug]}`);
function showBanner() {
  const p = incoming, el = $("#banner"); if (!p) { el.hidden = true; return; }
  el.hidden = false;
  if (p.loading || p.error) {
    el.innerHTML = `<div>${p.loading ? `Loading the path from <b>${esc(p.ref.slug)}</b>…` : `<b>${esc(p.error)}</b>`}</div><div class="acts"><button class="btn" data-x>Close</button></div>`; return;
  }
  const reads = p.items.length + p.links.length, cps = p.checkpoints.length;
  el.innerHTML = `<div><b>Path: ${esc(p.name)}</b> (${plural(reads, "read")}${cps ? `, ${plural(cps, "checkpoint")}` : ""})${p.by ? ` by ${esc(p.by)}` : ""}</div>
    ${p.repo ? `<div class="mut">From GitHub: <a href="${esc(repoPage(parseGh(p.repo) || { slug: p.repo }))}" target="_blank" rel="noopener">${esc(p.repo)}</a>${starTxt(p.repo)} <a class="btn sm" href="${esc(repoPage(parseGh(p.repo) || { slug: p.repo }))}" target="_blank" rel="noopener">★ Star on GitHub</a></div>` : ""}
    ${p.note ? `<div class="mut">${esc(p.note)}</div>` : ""}${offMapListHTML(p)}${blockedNoteHTML(p)}${p.unknown.length ? `<div class="mut">${plural(p.unknown.length, "read")} in this link ${p.unknown.length === 1 ? "is" : "are"} not on this map and ${p.unknown.length === 1 ? "was" : "were"} skipped.</div>` : ""}
    <div class="acts"><button class="btn pri" data-f ${p.count ? "" : "disabled"}>Follow</button><button class="btn" data-c ${p.count ? "" : "disabled"}>Make my copy</button><button class="btn" data-x>Close</button></div>`;
}
$("#banner").onclick = e => {
  const b = e.target.closest("button"); if (!b || !incoming) return;
  const p = incoming;
  if (b.hasAttribute("data-f")) { const sp = RM.addPath({ ...p, followed: true }); if (sp.skipped) toast(`${sp.skipped} reads skipped`); done(); showPathById(sp.id); }
  else if (b.hasAttribute("data-c")) { const sp = RM.addPath({ ...p, name: trunc(p.name, 66) + " (my copy)", by: "", note: "", followed: false }); done(); toast("Saved as your own path"); openPaths(sp.id); }
  else if (b.hasAttribute("data-x")) done();
  function done() { RM.clearPendingPath(); incoming = null; showBanner(); dropPathParam(); }
};
function dropPathParam() { try { const u = new URL(location.href); if (u.searchParams.has("path")) { u.searchParams.delete("path"); history.replaceState(null, "", u.pathname + u.search + u.hash); } } catch (e) {} }
async function openRepoPath(spec) {
  const ref = parseGh(spec); if (!ref) { toast("That is not a GitHub repo. Try owner/name."); return; }
  for (const d of document.querySelectorAll("dialog[open]")) d.close();
  incoming = { loading: true, ref }; showBanner();
  try {
    const p = RM.parsePathObj(await fetchRepoPath(ref, { b: GH }));
    if (!p) throw new Error(`The path in ${ref.slug} has nothing that is on this map.`);
    p.repo = ref.slug; RM.offerPath(p); incoming = guardPath(p, BLOCKED);
  } catch (e) { incoming = { error: e.message, ref }; }
  showBanner();
  fetchStars(ref, { b: GH }).then(n => { if (n != null) { stars[ref.slug] = n; if (incoming && !incoming.loading && !incoming.error) showBanner(); } });
}
checkIncoming();
addEventListener("hashchange", () => setTimeout(checkIncoming, 0));

// ---------- put a path in a repo: the files to download, no GitHub login ----------
const dl = (name, text, type = "text/plain") => { const a = document.createElement("a"); a.href = URL.createObjectURL(text instanceof Uint8Array ? new Blob([text], { type }) : new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
const copy = async (text, what) => { try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch (e) { toast("Select the text and copy it"); } };
function openRepo(id) {
  const p = RM.paths.get(id); if (!p) return;
  const root = $("#repo");
  root.innerHTML = `<h3>Put “${esc(trunc(p.name, 40))}” in a repo</h3>
    <p class="mut">A repo that holds your path gets its own page, can be starred, and shows up under Browse shared paths. You do this on GitHub yourself; nothing here logs in or writes there.</p>
    <ol class="steps rsteps"><li>Create a public repo on <a href="https://github.com/new" target="_blank" rel="noopener">GitHub</a> (any name).</li><li>Add the files below at its root, keeping the folder names.</li><li>Add the topic <code>${TOPIC}</code> (About, the gear icon, Topics).</li></ol>
    <input class="share-in" id="rown" placeholder="Your GitHub name (optional)" maxlength="40" autocapitalize="off" aria-label="GitHub owner"><input class="share-in" id="rrep" placeholder="Repo name (optional)" maxlength="80" autocapitalize="off" aria-label="Repo name">
    <div class="mut" id="rlink"></div>
    <h4>${FILE}</h4><textarea id="rjson" readonly rows="6" aria-label="${FILE}"></textarea><div class="acts"><button class="btn" id="rcj">Copy</button><button class="btn" id="rdj">Download</button></div>
    <h4>README.md</h4><textarea id="rmd" readonly rows="6" aria-label="README.md"></textarea><div class="acts"><button class="btn" id="rcm">Copy</button><button class="btn" id="rdm">Download</button></div>
    <p class="mut" id="rcps"></p>
    <div class="acts"><button class="btn pri" id="rzip">Download all as .zip</button><button class="btn" id="rclose">Done</button></div>`;
  let F;
  const refresh = () => {
    const owner = $("#rown").value.trim(), repo = $("#rrep").value.trim(), ok = parseGh(owner + "/" + repo);
    F = repoFiles(RM.pathObject(p), D.byId, ok ? { owner: ok.owner, repo: ok.repo } : {});
    $("#rjson").value = F.json; $("#rmd").value = F.readme;
    $("#rlink").textContent = ok ? "Open on the map: " + mapLink(ok) : "Fill in the two names above and the README links straight to your repo on the map.";
    $("#rcps").textContent = F.checkpoints.length ? `Also: ${F.checkpoints.length} checkpoint folder${F.checkpoints.length === 1 ? "" : "s"} (${F.checkpoints.map(c => c.dir).join(", ")}), each with a README. They are in the .zip.` : "No checkpoints in this path yet. Add some in the path panel (＋▣) and they get folders here.";
  };
  $("#rown").oninput = $("#rrep").oninput = refresh; refresh();
  $("#rcj").onclick = () => copy(F.json, FILE); $("#rdj").onclick = () => dl(FILE, F.json, "application/json");
  $("#rcm").onclick = () => copy(F.readme, "README"); $("#rdm").onclick = () => dl("README.md", F.readme, "text/markdown");
  $("#rzip").onclick = () => dl("reading-map-repo.zip", zipFiles([{ name: FILE, text: F.json }, { name: "README.md", text: F.readme }, ...F.checkpoints.map(c => ({ name: c.dir + "/README.md", text: c.readme }))]), "application/zip");
  $("#rclose").onclick = () => $("#dlg-repo").close();
  $("#dlg-repo").showModal();
}

// ---------- browse shared paths: GitHub repos with the topic, by stars ----------
let featured = null;
async function openGallery() {
  const root = $("#gallery");
  root.innerHTML = `<h3>Shared paths</h3><p class="mut">Public GitHub repos tagged <code>${TOPIC}</code>, most starred first.</p>
    <div class="sr"><input class="share-in" id="gopen" placeholder="Open one: owner/name" autocapitalize="off" aria-label="Open a repo path"><button class="btn" id="gopenb">Open</button></div>
    <div id="glist" class="glist"><p class="mut">Loading…</p></div><div class="acts"><button class="btn" id="gclose">Close</button></div>`;
  $("#gclose").onclick = () => $("#dlg-gallery").close();
  $("#gopenb").onclick = () => openRepoPath($("#gopen").value);
  $("#gopen").onkeydown = e => { if (e.key === "Enter") openRepoPath($("#gopen").value); };
  if (!$("#dlg-gallery").open) $("#dlg-gallery").showModal();
  if (featured === null) { try { const r = await fetch(new URL("featured.json", import.meta.url)); featured = r.ok ? await r.json() : []; } catch (e) { featured = []; } if (!Array.isArray(featured)) featured = []; }
  const r = await searchRepos({ b: GH }), box = $("#glist"); if (!box) return;
  const rows = [], seen = new Set();
  for (const f of featured) { const ref = parseGh(f && f.repo); if (!ref || seen.has(ref.slug)) continue; seen.add(ref.slug); const hit = r.ok && r.repos.find(x => x.slug.toLowerCase() === ref.slug.toLowerCase()); rows.push({ slug: ref.slug, owner: ref.owner, name: ref.repo, stars: hit ? hit.stars : null, description: (f.description || (hit && hit.description) || ""), featured: true }); }
  if (r.ok) for (const x of r.repos) if (!seen.has(x.slug)) { seen.add(x.slug); rows.push(x); }
  const msg = r.ok ? "" : `<p class="warn">${esc(r.message)}</p>`;
  box.innerHTML = msg + (rows.length ? rows.map(x => `<div class="grow"><div class="gh"><b>${esc(x.name)}</b><span class="mut"> by ${esc(x.owner)}</span>${x.featured ? ' <span class="tag">featured</span>' : ""}<span class="gst">${x.stars == null ? "" : "★ " + x.stars}</span></div>${x.description ? `<div class="mut">${esc(trunc(x.description, 140))}</div>` : ""}<div class="acts"><button class="btn pri" data-gopen="${esc(x.slug)}">Open on the map</button><a class="btn" href="https://github.com/${esc(x.slug)}" target="_blank" rel="noopener">Repo</a></div></div>`).join("")
    : r.ok ? `<p class="mut">No shared paths yet. Put yours in a repo and add the topic <code>${TOPIC}</code>: it will be the first.</p>` : "");
}
$("#gallery").onclick = e => { const b = e.target.closest("[data-gopen]"); if (b) openRepoPath(b.dataset.gopen); };
$("#browse").onclick = () => { $("#dlg-paths").close(); openGallery(); };

// ---------- add links (also on the phone) ----------
let added = 0;
$("#add").onclick = () => { added = 0; $("#bulk").value = ""; $("#parsed").replaceChildren(); $("#dlg-add").showModal(); };
$("#bulk").oninput = () => renderParsed(RM, $("#parsed"), $("#bulk").value, { toast, onJump: id => { $("#dlg-add").close(); goFocus(id); }, onAdded: () => { added++; } });
$("#add-done").onclick = () => { $("#dlg-add").close(); if (added) { setMode("atlas"); A.expandRoad("mine"); toast(`Added ${plural(added, "link")}. They sit under My saved links.`); } };
RM.on(() => { if (!$("#froads").querySelector(`[data-v="mine"]`) && D.roads.some(r => r.id === "mine")) buildRoadChips(); });

// ---------- start ----------
renderPathsUI(); renderCard(); updateNext();
const startQ = new URLSearchParams(location.search), startId = startQ.get("c");
if (startId && D.byId[startId]) goFocus(startId);
if (/^gh:/i.test(startQ.get("path") || "")) openRepoPath(startQ.get("path"));
