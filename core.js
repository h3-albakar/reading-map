// core.js: the shared brain of the reading map. ES module, no libraries, no DOM needed.
// Ported from the lab's engine.js; see options/README.md for the interface.

const heavy = { video: 1, series: 1, course: 1 };   // a whole series or course is a poor "one read" for one idea
const ROLE_RANK = { stop: 0, side: 1, deep: 2, extra: 3 };
const rank = r => (ROLE_RANK[r.role] ?? 0) * 1000 + (heavy[r.kind] ? 300 : 0) + (r.order ?? 500);
const ownNeeds = r => (r.needs || []).filter(c => !(r.covers || []).includes(c));  // a read never waits on what it teaches
const slug = s => String(s || "map").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "map";
const isHttp = u => /^https?:\/\/[^\s]+$/i.test(u || "");
const MINE = { id: "mine", name: "My saved links", q: "Things you added yourself." };

function shortHash(s) {   // FNV-1a, 32 bit, hex
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}
const b64e = str => { const b = new TextEncoder().encode(str); let s = ""; b.forEach(c => s += String.fromCharCode(c)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const b64d = code => { const s = atob(code.replace(/-/g, "+").replace(/_/g, "/")); return new TextDecoder().decode(Uint8Array.from(s, c => c.charCodeAt(0))); };

/** loadMap(url = "map.json", {builds?, buildsUrl?}) -> Promise<RM>. `url` may also be an already-parsed map object (used by tests).
 *  Builds (coding checkpoints) come from `opts.builds` (parsed object or array) or, for a url, from the optional builds.json next to the map. */
export async function loadMap(url = "map.json", opts = {}) {
  const isObj = typeof url === "object" && url;
  const map = isObj ? url : await (await fetch(url)).json();
  if (map.schema !== "reading-map/1") throw new Error("unsupported map schema: " + map.schema);
  let builds = opts.builds;
  if (builds === undefined && !isObj) {
    try { const r = await fetch(new URL(opts.buildsUrl || "builds.json", new URL(url, globalThis.location?.href))); builds = r.ok ? await r.json() : null; } catch (e) { builds = null; }
  }
  return makeRM(map, builds);
}

/** cleanBuilds(raw, map) -> build items. Anything malformed is dropped: ids unique and not clashing with map items, https url, known road. */
export function cleanBuilds(raw, map) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.builds) ? raw.builds : [];
  const roads = new Set(map.roads.map(r => r.id)), ideas = new Set(map.ideas.map(i => i.id)), ids = new Set(map.items.map(i => i.id)), seen = new Set(), out = [];
  const al = map.idea_aliases || {}, idea = x => ideas.has(al[x] || x);   // a merged idea id still counts, as the idea it was merged into
  const t = (s, n) => String(s ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, n);
  for (const b of list) {
    if (!b || typeof b !== "object" || typeof b.id !== "string" || !b.id || ids.has(b.id) || seen.has(b.id)) continue;
    if (!/^https:\/\/[^\s]+$/i.test(String(b.url || "").trim()) || !t(b.title, 200) || !roads.has(b.road)) continue;
    seen.add(b.id);
    const arr = (a, ok, f = x => x) => [...new Set((Array.isArray(a) ? a : []).filter(x => typeof x === "string" && ok(x)).map(f))];
    out.push({ id: t(b.id, 80), title: t(b.title, 200), author: t(b.author, 120), url: String(b.url).trim(), repo: /^[\w.-]+\/[\w.-]+$/.test(b.repo || "") ? b.repo : null, road: b.road, role: "build", order: null, kind: "build",
      covers: arr(b.covers, idea, x => al[x] || x), needs: arr(b.needs, idea, x => al[x] || x), after: arr(b.after, x => ids.has(x)), lang: t(b.lang, 30), why: t(b.why, 300) });
  }
  return out;
}

function makeRM(map, buildsRaw) {
  const KEY = "rm:" + slug(map.title);
  const store = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };
  let S = { done: {}, added: [], skipped: {}, paths: [], active: null };
  const listeners = new Set();

  // ---------- data ----------
  const mapItems = map.items.filter(i => i.url);
  const buildItems = cleanBuilds(buildsRaw, map);   // coding checkpoints: never reads, never teachers; they pair with the reads in `after`
  const buildById = Object.fromEntries(buildItems.map(b => [b.id, b]));
  const reads = mapItems.filter(i => i.role !== "extra");   // extras (videos etc.) never count as teaching a concept
  const ideaById = Object.fromEntries(map.ideas.map(i => [i.id, i]));
  const canon = id => (map.idea_aliases || {})[id] || id;   // merged ideas keep their old id as an alias, so old links still resolve
  for (const a in map.idea_aliases || {}) if (ideaById[canon(a)]) ideaById[a] = ideaById[canon(a)];
  const ideaName = id => (ideaById[id] || {}).name || id;
  const data = { roads: [], ideas: map.ideas, items: [], byId: {}, roadById: {}, ideaById, ideaName, builds: buildItems };
  function rebuildData() {   // arrays and maps are mutated in place so holders of RM.data.* stay valid
    data.roads.length = 0; data.roads.push(...map.roads); if (S.added.some(i => i.kind !== "build")) data.roads.push(MINE);
    data.items.length = 0; data.items.push(...mapItems, ...buildItems, ...S.added);
    for (const k in data.byId) delete data.byId[k]; for (const i of data.items) data.byId[i.id] = i;
    for (const k in data.roadById) delete data.roadById[k]; for (const r of data.roads) data.roadById[r.id] = r;
    cov = null;
  }
  const teachers = {};
  for (const r of reads) for (const c of r.covers || []) (teachers[c] ??= []).push(r);
  for (const c in teachers) teachers[c].sort((a, b) => rank(a) - rank(b));
  const bestTeacher = (c, exceptRoad) => (teachers[c] || []).find(r => r.role !== "deep" && r.road !== exceptRoad) || (teachers[c] || [])[0];

  // ---------- persistence ----------
  function load() {
    try { const o = JSON.parse(store()?.getItem(KEY) || "null"); if (o) S = { done: o.done || {}, added: Array.isArray(o.added) ? o.added : [], skipped: o.skipped || {}, paths: (Array.isArray(o.paths) ? o.paths : []).map(cleanPathRec).filter(Boolean), active: typeof o.active === "string" ? o.active : null }; } catch (e) {}
  }
  const save = () => { try { store()?.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
  const emit = () => { cov = null; rebuildData(); save(); listeners.forEach(f => { try { f(); } catch (e) { console.error(e); } }); };

  // ---------- progress ----------
  let cov = null;
  const covered = () => cov ??= new Set(reads.filter(r => S.done[r.id]).flatMap(r => r.covers || []));
  const isAdded = i => i.kind === "saved" || String(i.id).startsWith("me:");
  const progress = {
    isDone: id => !!S.done[id],
    tick(id, on = true) { if (on) { S.done[id] = Date.now(); delete S.skipped[id]; } else delete S.done[id]; emit(); },
    skip(id, on = true) { if (on) S.skipped[id] = Date.now(); else delete S.skipped[id]; emit(); },
    isSkipped: id => !!S.skipped[id],
    doneCount: () => Object.keys(S.done).filter(id => data.byId[id]).length,
    state: () => JSON.parse(JSON.stringify(S)),
  };

  function addLink({ url, title, why, road } = {}) {
    url = String(url || "").trim();
    if (!isHttp(url)) throw new Error("addLink: url must start with http:// or https://");
    const id = "me:" + shortHash(url), have = S.added.find(i => i.id === id);
    if (have) return have;
    let host = ""; try { host = new URL(url).hostname.replace(/^www\./, ""); } catch (e) {}
    const item = { id, title: String(title || "").trim() || host || url, author: "", url, road: road || "mine", role: "stop", order: null, kind: "saved", covers: [], needs: [], why: String(why || "").trim(), added_at: Date.now() };
    S.added.push(item); emit(); return item;
  }
  function removeLink(id) {
    const n = S.added.length; S.added = S.added.filter(i => i.id !== id);
    delete S.done[id]; delete S.skipped[id];
    if (S.added.length !== n) { S.paths.forEach(p => { p.items = p.items.filter(x => x !== id); }); emit(); }
  }

  // ---------- status ----------
  const missingIdeas = (r, c = covered()) => isAdded(r) ? [] : ownNeeds(r).filter(x => !c.has(x));
  const status = r => S.done[r.id] ? "done" : missingIdeas(r).length ? "needs" : "ready";
  const missing = r => missingIdeas(r);
  function readFirst(r) {   // for each idea the read is missing: the best teacher (another road first)
    return missingIdeas(r).map(idea => ({ idea, teacher: bestTeacher(idea, r.road) || null }));
  }
  function helpsFirst(r) {   // suggestions, never gates: ideas the read's own `helps` and its ideas' `helps` name, not yet read, with a teacher
    if (S.done[r.id] || isAdded(r)) return [];
    const c = covered(), miss = new Set(missingIdeas(r)), own = new Set(r.covers || []);
    const ids = [...new Set([...(r.helps || []), ...(r.covers || []).flatMap(x => (ideaById[x] || {}).helps || [])].map(canon))];
    return ids.filter(x => !c.has(x) && !miss.has(x) && !own.has(x)).map(idea => ({ idea, teacher: bestTeacher(idea, r.road) || null }));
  }
  // Side reads that hang off a stop: same road, and they teach or need an idea the stop teaches.
  function sideReads(r) {
    if (r.role !== "stop") return [];
    const own = new Set(r.covers || []);
    const hangsOff = x => [...(x.covers || []), ...(x.needs || [])].some(c => own.has(c));
    const sides = reads.filter(x => x.role === "side" && x.road === r.road && hangsOff(x));
    return sides.sort((a, b) => rank(a) - rank(b));
  }
  // Optional reads beside a read, never gates: teachers of its `helps` ideas, then its side reads.
  function goesWith(r, n = 4) {
    const out = [];
    for (const h of helpsFirst(r)) {
      if (!h.teacher || h.teacher.id === r.id) continue;
      out.push({ item: h.teacher, why: "helps: " + ideaName(h.idea) });
    }
    for (const x of sideReads(r)) out.push({ item: x, why: "side read" });
    const kept = [];
    for (const g of out) {
      const dup = kept.some(k => k.item.id === g.item.id);
      if (!dup && !S.done[g.item.id]) kept.push(g);
    }
    return kept.slice(0, n);
  }
  function unlocks(r) {   // how many not-done reads become ready once this one is done
    if (S.done[r.id]) return 0;
    const c = new Set(covered()); (reads.includes(r) ? r.covers || [] : []).forEach(x => c.add(x));
    return reads.filter(x => x.id !== r.id && !S.done[x.id] && missingIdeas(x).length && !missingIdeas(x, c).length).length;
  }

  // ---------- suggestions ----------
  // Added items first (newest first), then ready main stops by rank, one per road for variety, skipped ones last.
  function nextUp({ n = 3, roads } = {}) {
    const mine = S.added.filter(i => i.kind !== "build" && !S.done[i.id]).sort((a, b) => (b.added_at || 0) - (a.added_at || 0));
    const ready = reads.filter(r => (!roads || roads.includes(r.road)) && r.role === "stop" && status(r) === "ready").sort((a, b) => rank(a) - rank(b));
    const fresh = ready.filter(r => !S.skipped[r.id]), skipped = ready.filter(r => S.skipped[r.id]), seen = new Set();
    const pick = fresh.filter(r => !seen.has(r.road) && seen.add(r.road));
    return [...mine, ...pick, ...fresh.filter(r => !pick.includes(r)), ...skipped].slice(0, n);
  }

  // ---------- focus path: one ordered path across roads ----------
  // goals: road ids and/or idea ids. DFS post-order over needs = basics first; one best read per idea.
  function focusPath(goals) {
    const ideas = new Set();
    for (const g of goals || []) {
      if (data.roadById[g] && g !== "mine") reads.filter(r => r.road === g && r.role !== "deep").forEach(r => (r.covers || []).forEach(c => ideas.add(c)));
      else if (ideaById[g]) ideas.add(canon(g));
    }
    // A teacher's need that itself (through the idea graph) needs c would make a loop: the idea graph wins.
    const reaches = (a, b, seen = new Set()) => a === b || (!seen.has(a) && seen.add(a) && ((ideaById[a] || {}).needs || []).some(n => reaches(n, b, seen)));
    const pick = {};
    const teacherFor = c => pick[c] ??= ((teachers[c] || []).filter(r => r.role !== "deep").find(r => !ownNeeds(r).some(x => reaches(x, c))) || bestTeacher(c));
    const edges = c => [...new Set([...((ideaById[c] || {}).needs || []), ...ownNeeds(teacherFor(c) || {}).filter(x => !reaches(x, c))])].filter(x => x !== c);
    const order = [], state = {};
    const visit = c => { if (state[c]) return; state[c] = 1; edges(c).forEach(visit); order.push(c); state[c] = 2; };
    [...ideas].forEach(visit);
    const path = [], taught = new Set(covered());
    for (const c of order) {
      if (taught.has(c)) continue;
      const r = teacherFor(c);
      if (!r) { path.push({ gap: c }); continue; }
      if (!path.includes(r)) path.push(r);
      (r.covers || []).forEach(x => taught.add(x));
    }
    return path;
  }
  const pathIds = roadIds => focusPath(roadIds).filter(x => x.id).map(x => x.id);

  // ---------- search ----------
  const hay = r => [r.title, r.author, r.venue, r.kind, (data.roadById[r.road] || {}).name, ...(r.covers || []).map(ideaName)].join(" ").toLowerCase();
  function search(q) {
    const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? data.items.filter(r => { const h = hay(r); return words.every(w => h.includes(w)); }) : data.items.slice();
  }

  // ---------- sync: the link carries the progress ----------
  // Compact form (#p=): order-independent. Each done/skipped map item is a 5 char base36 hash of its id (so map.json may be
  // reordered, regrouped or trimmed); entries are sorted by time and the times stored as minute deltas from the first.
  // Added links are [url, minutes, title, why, road]. On decode, hashes map back to ids through the current map; unknown hashes
  // are ignored, and on a hash collision between two current ids the first one in map.json wins. Legacy #sync= (full JSON) still merges.
  const idHash = id => (parseInt(shortHash(id), 16) % 60466176).toString(36).padStart(5, "0");   // 36^5
  const idxItems = [...map.items, ...buildItems];   // ids that sync and paths can name: map items, then curated builds
  const hashToId = new Map(); for (const it of idxItems) { const h = idHash(it.id); if (!hashToId.has(h)) hashToId.set(h, it.id); }
  const itemIdx = new Map(idxItems.map((it, i) => [it.id, i]));
  const idxById = Object.fromEntries(idxItems.map(it => [it.id, it]));
  const buildsAfter = id => buildItems.filter(b => b.after.includes(id));   // curated builds only; your own checkpoints are in data.items with kind "build"
  function listBuilds({ idea, road, query } = {}) {   // curated builds, optionally for an idea (covered or needed), a road, or words in title/author/why/lang
    const w = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
    return buildItems.filter(b => (!idea || b.covers.includes(idea) || b.needs.includes(idea)) && (!road || b.road === road)
      && w.every(x => [b.title, b.author, b.why, b.lang, b.repo, ...b.covers.map(ideaName)].join(" ").toLowerCase().includes(x)));
  }
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
  const isEmpty = () => !Object.keys(S.done).length && !Object.keys(S.skipped).length && !S.added.length && !S.paths.length;
  function encodeState() {
    const mins = t => Math.floor(t / 60000);
    const all = [...Object.values(S.done), ...Object.values(S.skipped), ...S.added.map(a => a.added_at || 0)].filter(t => t > 0).map(mins);
    const b = all.length ? Math.min(...all) : 0, o = { v: 2, b };
    const pack = (dict, kh, kt, kx) => {
      const mp = [], x = [];
      for (const [id, ts] of Object.entries(dict)) {
        if (!(ts > 0)) continue;
        if (itemIdx.has(id)) mp.push([idHash(id), mins(ts) - b]); else if (id.startsWith("me:")) x.push([id.slice(3), mins(ts) - b]);
      }
      mp.sort((p, q) => p[1] - q[1]);
      let prev = 0; const t = [];
      for (const [, m] of mp) { t.push(m - prev); prev = m; }
      if (mp.length) { o[kh] = mp.map(e => e[0]).join(""); o[kt] = t; }
      if (x.length) o[kx] = x;
    };
    pack(S.done, "d", "t", "dx"); pack(S.skipped, "s", "st", "sx");
    if (S.added.length) o.a = S.added.map(a => {
      const row = [a.url, a.added_at > 0 ? mins(a.added_at) - b : 0, a.title === hostOf(a.url) ? "" : a.title || "", a.why || "", a.road && a.road !== "mine" ? a.road : "", a.kind === "build" && itemIdx.has((a.after || [])[0]) ? idHash(a.after[0]) : ""];
      while (row.length > 2 && row[row.length - 1] === "") row.pop();
      return row;
    });
    // paths: [name, items, by, note, followed]; items = 5 char hashes for map reads, "~" + 8 hex for your own added links
    if (S.paths.length) o.pa = S.paths.map(p => {
      const tok = p.items.map(id => itemIdx.has(id) ? idHash(id) : S.added.some(a => a.id === id) ? "~" + id.slice(3) : "").join("");
      const row = [p.name, tok, p.by || "", p.note || "", p.followed ? 1 : 0];
      while (row.length > 2 && (row[row.length - 1] === "" || row[row.length - 1] === 0)) row.pop();
      return row;
    });
    return o;
  }
  function decodeState(o) {   // compact object -> {done, skipped, added} for merge()
    if (!o || o.v !== 2) return null;
    const b = +o.b || 0, ts = m => (b + (+m || 0)) * 60000, r = { done: {}, skipped: {}, added: [] };
    const unpack = (dict, h, t, x) => {
      let m = 0; const hs = typeof h === "string" ? h : "";
      for (let k = 0; k * 5 < hs.length; k++) { m += +(t?.[k]) || 0; const id = hashToId.get(hs.slice(k * 5, k * 5 + 5)); if (id) dict[id] = ts(m); }
      for (const [hx, mm] of Array.isArray(x) ? x : []) if (/^[0-9a-f]{8}$/.test(hx)) dict["me:" + hx] = ts(mm);
    };
    unpack(r.done, o.d, o.t, o.dx); unpack(r.skipped, o.s, o.st, o.sx);
    for (const a of Array.isArray(o.a) ? o.a : []) {
      if (!Array.isArray(a) || !isHttp(a[0])) continue;
      const af = typeof a[5] === "string" ? hashToId.get(a[5]) : null;   // a checkpoint carries the hash of the read it follows
      r.added.push({ id: "me:" + shortHash(a[0]), url: a[0], added_at: ts(a[1]), title: a[2] || hostOf(a[0]) || a[0], why: a[3] || "", road: a[4] || "mine", ...(af ? { kind: "build", after: [af] } : {}) });
    }
    r.paths = [];
    for (const row of Array.isArray(o.pa) ? o.pa : []) {
      if (!Array.isArray(row)) continue;
      const tok = typeof row[1] === "string" ? row[1] : "", items = [];
      for (let i = 0; i < tok.length;) {
        if (tok[i] === "~") { if (/^[0-9a-f]{8}$/.test(tok.slice(i + 1, i + 9))) items.push("me:" + tok.slice(i + 1, i + 9)); i += 9; }
        else { const id = hashToId.get(tok.slice(i, i + 5)); if (id) items.push(id); i += 5; }
      }
      r.paths.push({ name: row[0], items, by: row[2] || "", note: row[3] || "", followed: !!row[4] });
    }
    return r;
  }
  const syncLink = () => "#p=" + b64e(JSON.stringify(encodeState()));
  function cleanAdded(a) {
    if (!a || typeof a.id !== "string" || !a.id.startsWith("me:") || !isHttp(a.url)) return null;
    const after = a.kind === "build" ? (Array.isArray(a.after) ? a.after : []).filter(x => typeof x === "string" && itemIdx.has(x)).slice(0, 1) : [];
    const cp = after.length && map.roads.some(r => r.id === a.road);   // a checkpoint: your own coding step after a read of this map
    return { id: a.id, title: String(a.title || a.url).slice(0, 300), author: String(a.author || "").slice(0, 200), url: a.url, road: cp ? a.road : typeof a.road === "string" ? a.road : "mine", role: cp ? "build" : "stop", order: null, kind: cp ? "build" : "saved", ...(cp ? { after } : {}), covers: [], needs: [], why: String(a.why || "").slice(0, 1000), added_at: +a.added_at || 0 };
  }
  function merge(r) {   // union; newer timestamp wins; unknown ids ignored; returns number of changes
    if (!r || typeof r !== "object") return 0;
    let n = 0;
    for (const a of Array.isArray(r.added) ? r.added : []) { const c = cleanAdded(a); if (c && !S.added.some(i => i.id === c.id)) { S.added.push(c); n++; } }
    const known = id => itemIdx.has(id) || S.added.some(i => i.id === id);
    for (const k of ["done", "skipped"]) {
      for (const [id, ts] of Object.entries(r[k] && typeof r[k] === "object" ? r[k] : {})) {
        if (!known(id) || !(+ts > 0)) continue;
        if (!(S[k][id] >= +ts)) { S[k][id] = +ts; n++; }
      }
    }
    for (const p of Array.isArray(r.paths) ? r.paths : []) {
      const c = cleanPathRec(p); if (!c) continue;
      c.items = c.items.filter(known); if (!c.items.length) continue;
      if (S.paths.some(q => (p && p.id && q.id === c.id) || samePath(q, c))) continue;
      S.paths.push(c); n++;
    }
    if (n) emit();
    return n;
  }
  let pending = null, pendingP = null;
  const clearHash = () => { try { globalThis.history?.replaceState(null, "", globalThis.location.pathname + globalThis.location.search); } catch (e) {} };
  // Opening a link merges its progress (#p= or old #sync=) once and parks an agent action list (#do=) for the UI to confirm.
  // Returns the merged count, or null if the hash held neither. The hash is cleared.
  function takeHash(hash) {
    const h = String(hash ?? globalThis.location?.hash ?? ""), get = k => (h.match(new RegExp("(?:^|[#&])" + k + "=([^&]+)")) || [])[1];
    const p = get("p"), sy = get("sync"), dz = get("do"), pa = get("path");
    if (!p && !sy && !dz && !pa) return null;
    let n = 0;
    if (p) try { n += merge(decodeState(JSON.parse(b64d(decodeURIComponent(p))))); } catch (e) {}
    if (sy) try { n += merge(JSON.parse(b64d(decodeURIComponent(sy)))); } catch (e) {}
    if (dz) try { pending = parseOps(JSON.parse(b64d(decodeURIComponent(dz)))); } catch (e) { pending = null; }
    if (pa) pendingP = parsePath(pa);
    clearHash();
    return n;
  }
  // Keep the page URL's hash equal to the current progress (debounced), so the URL itself is the backup. Returns a stop function.
  function keepHash({ delay = 400 } = {}) {
    let t; const loc = () => globalThis.location;
    const write = () => { try { if (loc() && !isEmpty()) globalThis.history.replaceState(null, "", loc().pathname + loc().search + syncLink()); } catch (e) {} };
    const off = on(() => { clearTimeout(t); t = setTimeout(write, delay); });
    write();
    return () => { off(); clearTimeout(t); };
  }
  const exportFile = () => new Blob([JSON.stringify({ schema: "reading-map-progress/1", map: KEY, ...S }, null, 1)], { type: "application/json" });
  function importFile(text) { try { return merge(JSON.parse(text)); } catch (e) { return 0; } }

  // ---------- paths: named, ordered lists of reads you build, follow and share ----------
  // A stored path is {id, name, items:[item id], by, note, at, followed}. Items are map item ids or ids of links you added (me:...).
  // Share link: "#path=" + base64url(JSON {v:1, name, by?, note?, items:[map item ids], links:[[url, title, why]]}). Links are extra
  // articles that are not on the map; they come after the items. Opening one parks it (pendingPath) until the UI asks Follow / copy / close.
  const pid = () => "pa" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function cleanPathRec(p) {
    if (!p || typeof p !== "object") return null;
    return { id: typeof p.id === "string" && p.id ? p.id.slice(0, 40) : pid(), name: txt(p.name, 80) || "My path", by: txt(p.by, 60), note: txt(p.note, 300),
      items: [...new Set((Array.isArray(p.items) ? p.items : []).filter(x => typeof x === "string" && x.length < 100))].slice(0, 300), at: +p.at || Date.now(), followed: !!p.followed, ...(repoOf(p.repo) ? { repo: repoOf(p.repo) } : {}) };
  }
  const repoOf = r => (typeof r === "string" && /^[\w.-]+\/[\w.-]+$/.test(r.trim()) ? r.trim() : "");
  const samePath = (a, b) => a.name === b.name && a.items.length === b.items.length && a.items.every((x, i) => x === b.items[i]);
  const copyPath = p => p && { ...p, items: p.items.slice() };
  const pathRec = id => S.paths.find(p => p.id === id) || null;
  const knownId = id => itemIdx.has(id) || S.added.some(i => i.id === id);
  function cleanPathObj(v) {   // the wire shape -> {name, by, note, items, links} or null
    if (!v || typeof v !== "object") return null;
    const items = [...new Set((Array.isArray(v.items) ? v.items : []).filter(x => typeof x === "string" && x.length < 100))].slice(0, 200);
    const links = (Array.isArray(v.links) ? v.links : []).filter(l => Array.isArray(l) && isHttp(String(l[0] || "").trim())).slice(0, 100).map(l => [String(l[0]).trim(), txt(l[1], 200), txt(l[2], 300)]);
    const checkpoints = (Array.isArray(v.checkpoints) ? v.checkpoints : []).filter(c => c && typeof c === "object" && typeof c.after === "string" && isHttp(String(c.url || "").trim())).slice(0, 100)
      .map(c => ({ after: c.after.slice(0, 100), title: txt(c.title, 200), url: String(c.url).trim(), ...(typeof c.build === "string" && c.build ? { build: c.build.slice(0, 100) } : {}) }));
    if (!items.length && !links.length) return null;
    return { name: txt(v.name, 80) || "Shared path", by: txt(v.by, 60), note: txt(v.note, 300), items, links, checkpoints, repo: repoOf(v.repo) };
  }
  function parsePathObj(o) {   // the path JSON as an object (a #path= link or a repo's reading-map-path.json) -> {v, name, by, note, items (on this map), links, checkpoints, repo, unknown, count} | null
    if (!o || typeof o !== "object" || (o.v !== undefined && o.v !== 1)) return null;
    const c = cleanPathObj(o); if (!c) return null;
    const items = c.items.filter(id => itemIdx.has(id)), checkpoints = c.checkpoints.filter(k => itemIdx.has(k.after));   // unknown `after` ids are skipped
    return { v: 1, name: c.name, by: c.by, note: c.note, items, links: c.links, checkpoints, repo: c.repo, unknown: c.items.filter(id => !itemIdx.has(id)), count: items.length + c.links.length + checkpoints.length };
  }
  function parsePath(str) {   // a full URL, "#path=..." or the bare code -> parsePathObj shape | null
    let s = String(str ?? "").trim();
    const m = s.match(/(?:^|[#&?])path=([^&\s]+)/); if (m) s = m[1];
    try { return parsePathObj(JSON.parse(b64d(decodeURIComponent(s)))); } catch (e) { return null; }
  }
  const pathLink = p => "#path=" + b64e(JSON.stringify(pathObject(p)));   // stored path or {name, items, links?, checkpoints?, by?, note?} -> "#path=..."; build the full URL yourself, as with syncLink
  function pathObject(p) {   // the wire shape of a path: also what a repo keeps in reading-map-path.json
    const items = [], links = (Array.isArray(p.links) ? p.links : []).map(l => [l[0], l[1] || "", l[2] || ""]);
    const cps = (Array.isArray(p.checkpoints) ? p.checkpoints : []).map(c => ({ after: c.after, title: c.title || "", url: c.url, ...(c.build ? { build: c.build } : {}) }));
    let prev = null;   // a checkpoint is written as "after the read before it"
    for (const id of p.items || []) {
      const b = buildById[id], a = S.added.find(i => i.id === id);
      if (b || (a && a.kind === "build")) { const x = b || a, after = prev || (x.after || [])[0]; if (after) cps.push({ after, title: x.title === hostOf(x.url) ? "" : x.title || "", url: x.url, ...(b ? { build: b.id } : {}) }); }
      else if (itemIdx.has(id)) { items.push(id); prev = id; }
      else if (a) links.push([a.url, a.title === hostOf(a.url) ? "" : a.title || "", a.why || ""]);
    }
    const o = { v: 1, name: txt(p.name, 80) || "My path" };
    if (p.by) o.by = txt(p.by, 60); if (p.note) o.note = txt(p.note, 300);
    o.items = items; o.links = links; if (cps.length) o.checkpoints = cps; if (repoOf(p.repo)) o.repo = repoOf(p.repo);
    return o;
  }
  function addPath(o = {}) {   // save a path. Links become your own added links, in order after the items. Returns the path (+ skipped) ; the same name and items twice returns the first
    const want = (Array.isArray(o.items) ? o.items : []).filter(x => typeof x === "string");
    const items = [...new Set(want.filter(knownId))];
    for (const l of Array.isArray(o.links) ? o.links : []) { try { const it = addLink({ url: l[0], title: l[1], why: l[2] }); if (!items.includes(it.id)) items.push(it.id); } catch (e) {} }
    const ins = new Map();   // checkpoints go right after the read they follow, in order; an unknown or absent `after` puts them at the end
    for (const k of Array.isArray(o.checkpoints) ? o.checkpoints : []) {
      let cp = k && k.build && buildById[k.build];
      if (!cp) try { cp = addCheckpoint(k); } catch (e) { continue; }
      if (items.includes(cp.id)) continue;
      const at = items.indexOf(k.after), n = ins.get(k.after) || 0;
      if (at < 0) items.push(cp.id); else { items.splice(at + 1 + n, 0, cp.id); ins.set(k.after, n + 1); }
    }
    const rec = cleanPathRec({ name: o.name, by: o.by, note: o.note, items, followed: o.followed, repo: o.repo });
    const dup = S.paths.find(q => samePath(q, rec));
    if (dup) { if (o.followed && !dup.followed) { dup.followed = true; emit(); } S.active = dup.id; return { ...copyPath(dup), skipped: want.length - items.length }; }
    S.paths.push(rec); S.active = rec.id; emit();
    return { ...copyPath(rec), skipped: Math.max(0, want.length - want.filter(knownId).length) };
  }
  const paths = {
    list: () => S.paths.map(copyPath),
    get: id => copyPath(pathRec(id)),
    active: () => copyPath(pathRec(S.active) || S.paths[0] || null),
    setActive(id) { if (pathRec(id)) { S.active = id; emit(); } },
    create(name) { const p = cleanPathRec({ name: name || "My path", items: [] }); S.paths.push(p); S.active = p.id; emit(); return copyPath(p); },
    rename(id, name) { const p = pathRec(id); if (p && txt(name, 80)) { p.name = txt(name, 80); emit(); } },
    remove(id) { const n = S.paths.length; S.paths = S.paths.filter(p => p.id !== id); if (S.active === id) S.active = null; if (S.paths.length !== n) emit(); },
    add(id, itemId, afterId) { const p = pathRec(id); if (!p || !knownId(itemId) || p.items.includes(itemId)) return false; const at = afterId ? p.items.indexOf(afterId) : -1; if (at < 0) p.items.push(itemId); else p.items.splice(at + 1, 0, itemId); S.active = id; emit(); return true; },   // appended, or right after `afterId`
    addToActive(itemId) { const p = pathRec(S.active) || S.paths[0] || null; return paths.add(p ? p.id : paths.create("My path").id, itemId); },
    drop(id, itemId) { const p = pathRec(id); if (!p || !p.items.includes(itemId)) return false; p.items = p.items.filter(x => x !== itemId); emit(); return true; },
    move(id, itemId, dir) { const p = pathRec(id), i = p ? p.items.indexOf(itemId) : -1, j = i + (dir < 0 ? -1 : 1); if (i < 0 || j < 0 || j >= p.items.length) return false; [p.items[i], p.items[j]] = [p.items[j], p.items[i]]; emit(); return true; },
    has: (id, itemId) => !!(pathRec(id) || {}).items?.includes(itemId),
    link: id => { const p = pathRec(id); return p ? pathLink(p) : ""; },
  };
  function addCheckpoint({ after, title, url } = {}) {   // your own coding step after a read: an added item of kind "build" (id "me:"+hash of the url), on the road of that read
    url = String(url || "").trim();
    if (!isHttp(url)) throw new Error("addCheckpoint: url must start with http:// or https://");
    const anchor = idxById[after]; if (!anchor) throw new Error("addCheckpoint: after must be a read on this map");
    const id = "me:" + shortHash(url), have = S.added.find(i => i.id === id);
    if (have) return have;
    const item = { id, title: String(title || "").trim().slice(0, 200) || hostOf(url) || url, author: "", url, road: anchor.road, role: "build", order: null, kind: "build", after: [after], covers: [], needs: [], why: "", added_at: Date.now() };
    S.added.push(item); emit(); return item;
  }
  const pendingPath = () => pendingP;
  const offerPath = p => { pendingP = p && p.count ? p : null; };   // park a parsed path (for example one read from a repo) so the page can show Follow / Make my copy
  const clearPendingPath = () => { pendingP = null; };

  // ---------- agent action links: #do=<base64url JSON> ----------
  // {"v":1,"ops":[{add:{url,title,why,road?}},{remove:id},{done:id},{undone:id},{focus:{roads:[..]}|{goal:id}},{path:{name,items,links,by?,note?}},{note:"text"}]}
  const txt = (s, n) => String(s ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, n);
  const realRoad = id => typeof id === "string" && map.roads.some(r => r.id === id);
  function cleanOps(raw) {
    const list = raw && raw.v === 1 && Array.isArray(raw.ops) ? raw.ops.slice(0, 100) : (Array.isArray(raw) ? raw.slice(0, 100) : []);
    const ops = []; let ignored = 0;
    for (const o of list) {
      const k = o && typeof o === "object" ? Object.keys(o)[0] : null, v = k ? o[k] : null;
      if (k === "add" && v && /^https:\/\/[^\s]+$/i.test(String(v.url || "").trim())) ops.push({ add: { url: v.url.trim(), title: txt(v.title, 200), why: txt(v.why, 300), road: realRoad(v.road) ? v.road : undefined } });
      else if (k === "remove" && typeof v === "string" && v.startsWith("me:")) ops.push({ remove: v });
      else if ((k === "done" || k === "undone") && typeof v === "string" && (itemIdx.has(v) || S.added.some(i => i.id === v))) ops.push({ [k]: v });
      else if (k === "focus" && v && Array.isArray(v.roads) && v.roads.some(realRoad)) ops.push({ focus: { roads: [...new Set(v.roads.filter(realRoad))].slice(0, 3) } });
      else if (k === "focus" && v && typeof v.goal === "string" && (ideaById[v.goal] || itemIdx.has(v.goal))) ops.push({ focus: { goal: v.goal } });
      else if (k === "path" && cleanPathObj(v)) ops.push({ path: cleanPathObj(v) });
      else if (k === "note" && typeof v === "string" && txt(v, 200)) ops.push({ note: txt(v, 200) });
      else ignored++;
    }
    return { ops, ignored };
  }
  function resolveFocus(f) {   // -> {roads, name} ; a goal becomes the roads its basics-first path runs through
    if (f.roads) return { roads: f.roads, name: f.roads.map(id => (map.roads.find(r => r.id === id) || {}).name || id).join(", ") };
    const it = map.items.find(i => i.id === f.goal), ideas = it ? ((it.covers || []).length ? it.covers : ownNeeds(it)) : [canon(f.goal)];
    const path = focusPath(ideas).filter(x => x.id), count = {};
    for (const r of path) count[r.road] = (count[r.road] || 0) + 1;
    const roads = Object.keys(count).sort((a, b) => count[b] - count[a]);
    if (it && !roads.includes(it.road)) roads.unshift(it.road);
    return { roads: roads.slice(0, 3), name: it ? it.title : ideaName(f.goal) };
  }
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  function describe(ops) {
    const c = { add: 0, remove: 0, done: 0, undone: 0 }, parts = [], notes = []; let focusName = "";
    const pathOps = ops.filter(o => o.path).map(o => o.path);
    for (const o of ops) {
      const k = Object.keys(o)[0];
      if (k in c) c[k]++; else if (k === "focus") focusName = resolveFocus(o.focus).name; else if (k === "note") notes.push(o.note);
    }
    if (c.add) parts.push("add " + plural(c.add, "link"));
    if (c.remove) parts.push("remove " + plural(c.remove, "link"));
    if (c.done) parts.push(`mark ${c.done} done`);
    if (c.undone) parts.push(`mark ${c.undone} not done`);
    if (focusName) parts.push("set your path to " + focusName);
    for (const p of pathOps) parts.push(`add the path "${p.name}" (${plural(p.items.filter(id => itemIdx.has(id)).length + p.links.length, "read") + (p.checkpoints.some(c => itemIdx.has(c.after)) ? " and " + plural(p.checkpoints.filter(c => itemIdx.has(c.after)).length, "checkpoint") : "")})`);
    return { text: parts.join(", "), notes };
  }
  function parseOps(raw) { const { ops, ignored } = cleanOps(raw); return { ops, ignored, ...describe(ops) }; }
  const on = fn => { listeners.add(fn); return () => listeners.delete(fn); };
  const pendingOps = () => pending;
  const clearPending = () => { pending = null; };
  function applyOps(raw) {   // raw: an ops array or {v:1,ops}; unknown ids and bad links are ignored. Returns what happened.
    const { ops, ignored } = cleanOps(raw), res = { added: 0, removed: 0, done: 0, undone: 0, focus: null, paths: [], notes: [], ignored };
    for (const o of ops) {
      const k = Object.keys(o)[0], v = o[k];
      if (k === "add") { const had = S.added.some(i => i.id === "me:" + shortHash(v.url)); try { addLink(v); if (!had) res.added++; } catch (e) { res.ignored++; } }
      else if (k === "remove") { if (S.added.some(i => i.id === v)) { removeLink(v); res.removed++; } else res.ignored++; }
      else if (k === "done") { if (!S.done[v]) res.done++; progress.tick(v, true); }
      else if (k === "undone") { if (S.done[v]) res.undone++; progress.tick(v, false); }
      else if (k === "focus") res.focus = resolveFocus(v);
      else if (k === "path") { const p = addPath(v); res.paths.push({ id: p.id, name: p.name, count: p.items.length, skipped: p.skipped }); }
      else if (k === "note") res.notes.push(v);
    }
    const bits = [];
    if (res.added) bits.push("added " + plural(res.added, "link")); if (res.removed) bits.push("removed " + res.removed);
    if (res.done) bits.push(`marked ${res.done} done`); if (res.undone) bits.push(`marked ${res.undone} not done`);
    if (res.focus) bits.push("set your path to " + res.focus.name);
    for (const p of res.paths) bits.push(`added the path "${p.name}"`);
    res.summary = bits.length ? bits.join(", ") : "nothing changed";
    return res;
  }

  // ---------- paste parsing ----------
  const TLDS = "com|org|net|io|dev|ai|co|uk|edu|gov|me|app|blog|xyz|ly|in|to|so|sh|fm|tv|gg|cc|us|de|fr|nl|ca|au|info|page|news|tech|be|ee|link|wiki|site|online|cloud|ml|ie|se|no|dk|ch|it|es|eu|ru|jp|cn|tools|run";
  const URL_RE = new RegExp("\\[([^\\]\\n]+)\\]\\(\\s*<?([^\\s<>)]+)>?\\s*\\)|(?<![\\w@./-])((?:https?:\\/\\/|www\\.)[^\\s<>\"]+|(?:[a-z0-9][a-z0-9-]*\\.)+(?:" + TLDS + ")(?![a-z0-9-])(?:[\\/?#][^\\s<>\"]*)?)", "giu");
  const stripTail = u => {
    for (;;) {
      const n = u.replace(/[.,;:!?'"”’*_…>\]}]+$/u, "");
      if (n.endsWith(")") && (n.match(/\)/g) || []).length > (n.match(/\(/g) || []).length) { u = n.slice(0, -1); continue; }
      if (n === u) return u; u = n;
    }
  };
  function normUrl(u) {   // key for "same link": no scheme, www, utm_*, trailing slash
    try {
      const x = new URL(/^https?:\/\//i.test(u) ? u : "https://" + u);
      const q = [...x.searchParams].filter(([k]) => !/^(utm_|fbclid$|gclid$|igshid$|mc_)/i.test(k)).map(([k, v]) => k + "=" + v).join("&");
      return x.hostname.replace(/^www\./, "").toLowerCase() + x.pathname.replace(/\/+$/, "") + (q ? "?" + q : "");
    } catch (e) { return String(u).toLowerCase(); }
  }
  function cleanUrl(u) {   // https://, no utm_* params
    const x = new URL(/^https?:\/\//i.test(u) ? u : "https://" + u);
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|igshid$|mc_)/i.test(k)) x.searchParams.delete(k);
    let s = x.toString(); if (x.pathname === "/" && !x.search && !x.hash) s = s.replace(/\/$/, "");
    return s;
  }
  const LABEL = /^(link|links|url|read( it| the post| more)?( here)?|source|here|via|more|check( it)? out|see|watch|article|post|resources?|full (post|article)|link in (the )?comments?)$/i;
  function cleanText(s) {
    s = s.replace(/[\u0001-\u0003]/g, " ").replace(/[0-9#*]️?⃣/gu, " ").replace(/[\p{Extended_Pictographic}️‍→➡▶►➜»]/gu, " ").replace(/\*\*|__|`|\(\s*\)|\[\s*\]|<\s*>/g, "").replace(/\s+/g, " ").replace(/\s+([.,;:!?])/g, "$1").trim();
    let prev; do { prev = s; s = s.replace(/^(?:\d+[.)]|[-*•▪●◦–—#>]+|\(\d+\))\s*/, "").replace(/^(?:link|url|read(?: it)?(?: here)?|source|via|watch)\s*[:–—-]\s*/i, "").trim(); } while (s !== prev);
    s = s.replace(/^[\s:–—|-]+|[\s:–—|,(\[-]+$/g, "").trim();
    return LABEL.test(s.replace(/[:.!]+$/, "")) ? "" : s;
  }
  const shorten = (s, n = 80) => { if (s.length <= n) return s; const c = s.slice(0, n), i = c.lastIndexOf(" "); return (i > 40 ? c.slice(0, i) : c).replace(/[\s,;:–—-]+$/, "") + "…"; };
  function titleFromUrl(u) {
    try { const x = new URL(u), tail = decodeURIComponent(x.pathname.split("/").filter(Boolean).pop() || "").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[-_+]+/g, " ").trim();
      return x.hostname.replace(/^www\./, "") + (tail ? " / " + tail : ""); } catch (e) { return u; }
  }
  function parseLinks(text) {
    const lines = String(text || "").split(/\r?\n/), found = [], byKey = new Map();
    const mapKey = new Map(map.items.filter(i => i.url).map(i => [normUrl(i.url), i.id]));
    let prevText = "";
    for (const line of lines) {
      const ms = [...line.matchAll(URL_RE)].map((m, j) => {
        const md = m[1] != null, raw = md ? m[2] : m[3];
        const url = stripTail(raw);
        if (md && !/^(https?:\/\/|www\.)/i.test(url) && !new RegExp("^(?:[a-z0-9-]+\\.)+(?:" + TLDS + ")(?:[/?#]|$)", "i").test(url)) return null;
        return { m, j, md, mdTitle: md ? m[1].trim() : "", url, raw, start: m.index, end: m.index + m[0].length - (md ? 0 : raw.length - stripTail(raw).length) };
      }).filter(Boolean);
      if (ms.length) {
        let marked = "", at = 0;
        ms.forEach((x, k) => { marked += line.slice(at, x.start) + `\u0001${k}\u0001`; at = x.end; });
        marked += line.slice(at);
        ms.forEach((x, k) => {
          // the sentence around this link; other links in it stand for their title (markdown) or vanish
          const subst = t => t.replace(/\u0001(\d+)\u0001/g, (_, n) => " " + (+n === k ? x.mdTitle : ms[+n].mdTitle) + " ");
          const sents = marked.split(/(?<=[.!?…])\s+/);
          let si = sents.findIndex(t => t.includes(`\u0001${k}\u0001`)); if (si < 0) si = 0;
          let ctx = cleanText(subst(sents[si] || marked));
          while (ctx.length < 20 && si > 0 && !x.mdTitle) ctx = cleanText(subst(sents[--si])) || ctx;   // "Read it here 👉 url": the sentence before says what it is
          if (!ctx) ctx = prevText;
          const title0 = x.mdTitle && !/^(https?:\/\/|www\.)/i.test(x.mdTitle) ? x.mdTitle : shorten(ctx.split(/(?<=[.!?…])\s+/)[0] || "");
          let url; try { url = cleanUrl(x.url); } catch (e) { return; }
          const key = normUrl(url), c = ctx.slice(0, 240);
          if (byKey.has(key)) { const e = byKey.get(key); if (!e._t && title0) { e.title = title0; e.context = c; e._t = 1; } return; }
          const e = { url, title: title0 || titleFromUrl(url), context: c, onMap: mapKey.get(key) || null, alreadyAdded: S.added.some(a => normUrl(a.url) === key), _t: title0 ? 1 : 0 };
          byKey.set(key, e); found.push(e);
        });
        prevText = "";
      } else { const t = cleanText(line); if (t) prevText = t; }
    }
    return found.map(({ _t, ...e }) => e);
  }

  load(); rebuildData();
  return {
    data, KEY, progress,
    isDone: progress.isDone, tick: progress.tick, skip: progress.skip, doneCount: progress.doneCount, state: progress.state,
    addLink, removeLink, status, missing, readFirst, helpsFirst, goesWith, unlocks, nextUp, focusPath, pathIds, search,
    syncLink, takeHash, keepHash, exportFile, importFile, merge,
    applyOps, parseOps, pendingOps, clearPending, parseLinks, normUrl, isEmpty,
    paths, addPath, pathLink, pathObject, parsePath, parsePathObj, offerPath, pendingPath, clearPendingPath, addCheckpoint, buildsAfter, listBuilds,
    on,
    bestTeacher, rank,
  };
}
