// Pure logic for the reading-map connector. No I/O, no Workers APIs: unit-tested with vitest under node.
// It mirrors the reading logic in the site's core.js (rank, focusPath, search, normUrl, the #do= ops cleaning).

export interface Road { id: string; name: string; q?: string; aka?: string[] }
export interface Idea { id: string; name: string; needs: string[]; helps?: string[] }
export interface Item {
  id: string; title: string; author?: string; url: string; road: string;
  role: "stop" | "side" | "deep" | "extra"; order: number | null; kind: string;
  covers?: string[]; needs?: string[]; helps?: string[]; why?: string; year?: number; venue?: string;
}
/** A build is a coding checkpoint: build X yourself. `after` = reads it pairs with (do it after reading those). From the optional builds.json. */
export interface Build {
  id: string; title: string; author?: string; url: string; repo: string | null; road: string;
  covers: string[]; needs: string[]; after: string[]; lang?: string; why?: string; kind: "build";
}
export interface RawMap { schema?: string; title?: string; updated?: string; roads: Road[]; ideas: Idea[]; items: Item[]; idea_aliases?: Record<string, string> }

/** A merged idea keeps its old id as an alias: turn it into the id of the idea it was merged into. */
export const canonIdea = (raw: RawMap, id: string) => (raw.idea_aliases || {})[id] || id;

export const LIMITS = { items: 50, links: 50, ops: 50, text: 200, query: 300, name: 80, note: 300, url: 2000 };

// ---------- encoding: same as core.js b64e / b64d (standard base64 of UTF-8, +/ -> -_, no padding) ----------
export function b64e(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let s = "";
  for (const c of bytes) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function b64d(code: string): string {
  const s = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0)));
}

// ---------- small helpers ----------
const ROLE_RANK: Record<string, number> = { stop: 0, side: 1, deep: 2, extra: 3 };
const HEAVY: Record<string, number> = { video: 1, series: 1, course: 1 };
const rank = (r: Item) => (ROLE_RANK[r.role] ?? 0) * 1000 + (HEAVY[r.kind] ? 300 : 0) + (r.order ?? 500);
const ownNeeds = (r: Item) => (r.needs || []).filter((c) => !(r.covers || []).includes(c));
const clip = (s: unknown, n: number) => String(s ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const STOP = new Set("the and for with from that this what how why are you your into about have has was were not but can will get use using used its their them they then than who whom does did doing been being over under also just more most some any all out one two new want need learn read reading article post link here there which when where while do start begin get understand make path should would could please tell show give find to of in on at is it me my we an as be or if so by".split(" "));
export const tokens = (s: string): string[] =>
  (String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").match(/[a-z0-9]+/g) || [])
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .filter((w) => w.length > 1 && !STOP.has(w));

export function shortHash(s: string): string { // FNV-1a 32 bit, hex; same as core.js (the id of an added link is "me:" + this)
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

export function normUrl(u: string): string { // key for "same link": no scheme, www, utm_*, trailing slash
  try {
    const x = new URL(/^https?:\/\//i.test(u) ? u : "https://" + u);
    const q = [...x.searchParams].filter(([k]) => !/^(utm_|fbclid$|gclid$|igshid$|mc_)/i.test(k)).map(([k, v]) => k + "=" + v).join("&");
    return x.hostname.replace(/^www\./, "").toLowerCase() + x.pathname.replace(/\/+$/, "") + (q ? "?" + q : "");
  } catch { return String(u).toLowerCase(); }
}

/** https only, no credentials, no tracking params. Returns null when not acceptable. */
export function cleanHttpsUrl(u: unknown): string | null {
  const s = String(u ?? "").trim();
  if (!s || s.length > LIMITS.url || /\s/.test(s) || !/^https:\/\//i.test(s)) return null;
  try {
    const x = new URL(s);
    if (x.protocol !== "https:" || x.username || x.password) return null;
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|igshid$|mc_)/i.test(k)) x.searchParams.delete(k);
    let out = x.toString();
    if (x.pathname === "/" && !x.search && !x.hash) out = out.replace(/\/$/, "");
    return out;
  } catch { return null; }
}

// ---------- the index ----------
export interface MapIndex {
  raw: RawMap;
  site: string;
  items: Item[];
  byId: Map<string, Item>;
  roadById: Map<string, Road>;
  ideaById: Map<string, Idea>;
  teachers: Map<string, Item[]>;
  byUrl: Map<string, Item>;
  builds: Build[];
  buildById: Map<string, Build>;
  ideaName(id: string): string;
}

const canonList = (raw: RawMap, a: unknown) => (Array.isArray(a) ? a : []).map((x) => (typeof x === "string" ? canonIdea(raw, x) : x));

/** Keep only well-formed builds: unique ids that do not clash with reads, https url, known road; unknown ideas and reads are dropped from the lists. */
export function cleanBuilds(rawBuilds: unknown, raw: RawMap): Build[] {
  const list: unknown[] = Array.isArray(rawBuilds) ? rawBuilds : Array.isArray((rawBuilds as { builds?: unknown })?.builds) ? (rawBuilds as { builds: unknown[] }).builds : [];
  const roads = new Set(raw.roads.map((r) => r.id)), ideas = new Set(raw.ideas.map((i) => i.id)), items = new Set(raw.items.map((i) => i.id)), seen = new Set<string>(), out: Build[] = [];
  for (const b0 of list.slice(0, 500)) {
    const b = b0 as Record<string, unknown> | null;
    if (!b || typeof b.id !== "string" || !b.id || items.has(b.id) || seen.has(b.id)) continue;
    const url = cleanHttpsUrl(b.url), title = clip(b.title, 200);
    if (!url || !title || typeof b.road !== "string" || !roads.has(b.road)) continue;
    seen.add(b.id);
    const arr = (a: unknown, ok: (x: string) => boolean) => [...new Set((Array.isArray(a) ? a : []).filter((x): x is string => typeof x === "string" && ok(x)))];
    out.push({ id: clip(b.id, 80), title, author: clip(b.author, 120) || undefined, url, repo: typeof b.repo === "string" && /^[\w.-]+\/[\w.-]+$/.test(b.repo) ? b.repo : null, road: b.road,
      covers: arr(canonList(raw, b.covers), (x) => ideas.has(x)), needs: arr(canonList(raw, b.needs), (x) => ideas.has(x)), after: arr(b.after, (x) => items.has(x)), lang: clip(b.lang, 30) || undefined, why: clip(b.why, 300) || undefined, kind: "build" });
  }
  return out;
}

export function indexMap(raw: RawMap, site = "https://h3-albakar.github.io/reading-map/", rawBuilds?: unknown): MapIndex {
  if (!raw || !Array.isArray(raw.items) || !Array.isArray(raw.roads) || !Array.isArray(raw.ideas)) throw new Error("map.json has an unexpected shape");
  const items = raw.items.filter((i) => i && i.id && i.url);
  const byId = new Map(items.map((i) => [i.id, i]));
  const roadById = new Map(raw.roads.map((r) => [r.id, r]));
  const ideaById = new Map(raw.ideas.map((i) => [i.id, i]));
  const teachers = new Map<string, Item[]>();
  for (const r of items) if (r.role !== "extra") for (const c of r.covers || []) (teachers.get(c) ?? teachers.set(c, []).get(c)!).push(r);
  for (const list of teachers.values()) list.sort((a, b) => rank(a) - rank(b));
  const byUrl = new Map<string, Item>();
  for (const i of items) if (!byUrl.has(normUrl(i.url))) byUrl.set(normUrl(i.url), i);
  const builds = cleanBuilds(rawBuilds, raw);
  return { raw, site: site.replace(/\/?$/, "/"), items, byId, roadById, ideaById, teachers, byUrl, builds, buildById: new Map(builds.map((b) => [b.id, b])), ideaName: (id) => ideaById.get(id)?.name ?? id };
}

const shortBuild = (ix: MapIndex, b: Build) => ({ id: b.id, title: b.title, author: b.author, url: b.url, repo: b.repo, road: b.road, lang: b.lang, kind: "build", why: clip(b.why, 140) || undefined, covers: b.covers.map(ix.ideaName), after: b.after });
const buildsAfter = (ix: MapIndex, id: string) => ix.builds.filter((b) => b.after.includes(id));
const short = (i: Item) => ({ id: i.id, title: i.title, author: i.author || undefined, road: i.road, role: i.role, kind: i.kind, url: i.url });
const bestTeacher = (ix: MapIndex, c: string, exceptRoad?: string): Item | undefined => {
  const t = ix.teachers.get(c) || [];
  return t.find((r) => r.role !== "deep" && r.road !== exceptRoad) || t[0];
};

/** The road names, for replies that cannot match a goal and should offer a choice. */
export const roadHint = (ix: MapIndex) =>
  "Roads: " + ix.raw.roads.map((r) => `${r.name} (${r.id})`).join("; ") + ".";

// ---------- search_map ----------
function splitAuthors(a: string): string[] {
  return a.replace(/\([^)]*\)/g, "").split(/,|\band\b|&/i).map((x) => x.trim()).filter((x) => x.length > 2);
}
export function searchMap(ix: MapIndex, query: string, limit = 8) {
  query = clip(query, LIMITS.query);
  limit = Math.max(1, Math.min(25, Math.floor(limit) || 8));
  const words = tokens(query);
  if (!words.length) return { query, reads: [], ideas: [], roads: [], people: [], note: "Empty query." };
  const hay = (r: Item) => tokens([r.title, r.author, r.venue, r.kind, ix.roadById.get(r.road)?.name, ...(r.covers || []).map(ix.ideaName)].join(" "));
  const scored = ix.items.map((r) => {
    const h = new Set(hay(r));
    const hit = words.filter((w) => h.has(w) || [...h].some((x) => x.length > 3 && w.length > 3 && (x.startsWith(w) || w.startsWith(x)))).length;
    return { r, hit, bonus: (r.role === "stop" ? 0.3 : r.role === "side" ? 0.15 : 0) - rank(r) / 1e6 };
  }).filter((x) => x.hit > 0).sort((a, b) => (b.hit + b.bonus) - (a.hit + a.bonus));
  const pool = scored; // sorted: every-word matches first, then partial ones fill the limit
  const reads = pool.slice(0, limit).map((x) => ({ ...short(x.r), why: clip(x.r.why, 140), match: x.hit === words.length ? "all words" : `${x.hit}/${words.length} words` }));

  const nameHits = <T extends { name: string }>(list: T[]) => list.map((o) => {
    const t = new Set(tokens(o.name));
    return { o, hit: words.filter((w) => t.has(w)).length, size: t.size };
  }).filter((x) => x.hit > 0).sort((a, b) => b.hit / b.size - a.hit / a.size || b.hit - a.hit);
  const ideas = nameHits(ix.raw.ideas).slice(0, 8).map(({ o }) => ({ id: o.id, name: o.name, taught_by: (ix.teachers.get(o.id) || []).slice(0, 3).map((r) => r.id) }));
  const roads = ix.raw.roads.map((r) => {
    const t = new Set(tokens([r.name, r.id, r.q, ...(r.aka || [])].join(" ")));
    return { r, hit: words.filter((w) => t.has(w)).length };
  }).filter((x) => x.hit > 0).sort((a, b) => b.hit - a.hit).slice(0, 4).map(({ r }) => ({ id: r.id, name: r.name, q: r.q, reads: ix.items.filter((i) => i.road === r.id && i.role === "stop").length }));

  const people = new Map<string, string[]>();
  for (const r of ix.items) for (const name of splitAuthors(r.author || "")) {
    const t = new Set(tokens(name));
    if (t.size && words.every((w) => t.has(w))) (people.get(name) ?? people.set(name, []).get(name)!).push(r.id);
  }
  const peopleOut = [...people].slice(0, 5).map(([name, ids]) => ({ name, count: ids.length, reads: ids.slice(0, 5) }));
  const bw = (b: Build) => new Set(tokens([b.title, b.author, b.why, b.lang, b.repo, ix.roadById.get(b.road)?.name, ...b.covers.map(ix.ideaName)].join(" ")));
  const builds = ix.builds.filter((b) => { const h = bw(b); return words.every((w) => h.has(w)); }).slice(0, 5).map((b) => shortBuild(ix, b));
  const none = !reads.length && !ideas.length && !roads.length && !peopleOut.length;
  const note = none ? `Nothing matched. Try 1-3 plain keywords. ${roadHint(ix)}` : undefined;
  return { query, reads, ...(builds.length ? { builds } : {}), ideas, roads, people: peopleOut, total_reads_matching: pool.length, note };
}

// ---------- get_read ----------
export function getBuild(ix: MapIndex, id: string) {
  const bd = ix.buildById.get(String(id));
  if (!bd) return null;
  return {
    ...shortBuild(ix, bd), kind: "build", road_name: ix.roadById.get(bd.road)?.name, needs_first: bd.needs.map((n) => ({ idea: n, name: ix.ideaName(n), best_read: ((t) => (t ? { id: t.id, title: t.title, url: t.url } : null))(bestTeacher(ix, n)) })),
    do_after: bd.after.map((a) => ix.byId.get(a)).filter((x): x is Item => !!x).map(short),
    note: "A build is a coding checkpoint: build it yourself after reading the reads in do_after. It is not a read and teaches nothing on the map by itself.",
  };
}

export function getRead(ix: MapIndex, id: string) {
  const r = ix.byId.get(String(id));
  if (!r) return null;
  const needs = ownNeeds(r).map((idea) => {
    const t = bestTeacher(ix, idea, r.road);
    return { idea: idea, name: ix.ideaName(idea), best_read: t ? { id: t.id, title: t.title, url: t.url } : null };
  });
  const covers = new Set(r.covers || []);
  const dependents = ix.items.filter((x) => x.id !== r.id && x.role !== "extra" && ownNeeds(x).some((c) => covers.has(c)));
  const unlocksAlone = dependents.filter((x) => ownNeeds(x).every((c) => covers.has(c)));
  return {
    ...r,
    road_name: ix.roadById.get(r.road)?.name,
    covers_named: (r.covers || []).map((c) => ({ id: c, name: ix.ideaName(c) })),
    needs_first: needs,
    unlocks: unlocksAlone.slice(0, 10).map(short),
    unlocks_note: "Reads whose only missing prerequisites are the ideas this read teaches.",
    also_helps: dependents.filter((x) => !unlocksAlone.includes(x)).slice(0, 5).map(short),
    goes_with: goesWith(ix, r, new Set(), new Set(), 5),
    builds_after: buildsAfter(ix, r.id).map((b) => shortBuild(ix, b)),
  };
}

// ---------- goes with: optional neighbours, never prerequisites ----------
/** Side reads that hang off a stop: same road, and they teach or need an idea the stop teaches. */
function sideReads(ix: MapIndex, r: Item): Item[] {
  if (r.role !== "stop") return [];
  const own = new Set(r.covers || []);
  const hangsOff = (x: Item) => [...(x.covers || []), ...(x.needs || [])].some((c) => own.has(c));
  const sides = ix.items.filter((x) => x.role === "side" && x.road === r.road && hangsOff(x));
  return sides.sort((a, b) => rank(a) - rank(b));
}

/** Ideas a read's `helps` (and its ideas' `helps`) name: suggestions only.
 *  Skips what it teaches, needs or the person knows. */
function helpIdeas(ix: MapIndex, r: Item, known: Set<string>): string[] {
  const fromIdeas = (r.covers || []).flatMap((c) => ix.ideaById.get(c)?.helps || []);
  const all = [...(r.helps || []), ...fromIdeas].map((x) => canonIdea(ix.raw, x));
  const skip = new Set([...(r.covers || []), ...ownNeeds(r), ...known]);
  return [...new Set(all)].filter((x) => !skip.has(x));
}

/** Optional reads beside a read: the best teacher of each helpful idea, then its side reads.
 *  `skip` = read ids to leave out. */
export function goesWith(
  ix: MapIndex, r: Item, known: Set<string> = new Set(), skip: Set<string> = new Set(), n = 3,
) {
  const out: { id: string; title: string; url: string; why: string }[] = [];
  const taken = (x: Item) => x.id === r.id || skip.has(x.id) || out.some((o) => o.id === x.id);
  const add = (x: Item | undefined, why: string) => {
    if (x && !taken(x)) out.push({ id: x.id, title: x.title, url: x.url, why });
  };
  for (const idea of helpIdeas(ix, r, known)) {
    add(bestTeacher(ix, idea, r.road), `helps: ${ix.ideaName(idea)}`);
  }
  for (const x of sideReads(ix, r)) add(x, "side read");
  return out.slice(0, n);
}

// ---------- list_builds ----------
/** Builds for an idea (id or words), a road (id or words) and/or words in the title, author, lang or why. Each argument narrows. */
export function listBuilds(ix: MapIndex, a: { idea?: string; road?: string; query?: string; limit?: number } = {}) {
  const limit = Math.max(1, Math.min(50, Math.floor(a.limit ?? 20) || 20));
  const notes: string[] = [];
  let ideaIds: Set<string> | null = null;
  if (a.idea) {
    const k = canonIdea(ix.raw, clip(a.idea, LIMITS.text)), t = tokens(k);
    ideaIds = new Set(ix.ideaById.has(k) ? [k] : ix.raw.ideas.filter((i) => { const it = tokens(i.name); return t.length && it.length && it.every((w) => t.includes(w)); }).map((i) => i.id));
    if (!ideaIds.size) notes.push(`No idea matched "${k}". Try search_map to find its id.`);
  }
  let roadId: string | null = null;
  if (a.road) {
    const k = clip(a.road, LIMITS.text), lk = k.toLowerCase();
    roadId = ix.roadById.has(k) ? k : ix.raw.roads.find((r) => r.name.toLowerCase() === lk || lk.includes(r.name.toLowerCase()))?.id ?? null;
    if (!roadId) notes.push(`No road matched "${k}".`);
  }
  const words = tokens(a.query || "");
  const bw = (b: Build) => new Set(tokens([b.title, b.author, b.why, b.lang, b.repo, ...b.covers.map(ix.ideaName)].join(" ")));
  const hits = ix.builds.filter((b) => (!a.idea || (ideaIds!.size > 0 && [...b.covers, ...b.needs].some((c) => ideaIds!.has(c)))) && (!a.road || (roadId !== null && b.road === roadId)) && words.every((w) => bw(b).has(w)));
  return { builds: hits.slice(0, limit).map((b) => shortBuild(ix, b)), total: hits.length, available: ix.builds.length, note: [...notes, ix.builds.length ? "" : "This map has no builds yet."].filter(Boolean).join(" ") || undefined };
}

// ---------- suggest_path ----------
/** Ideas or items the person already knows. Strings may be item ids, idea ids or idea names. */
export function resolveKnown(ix: MapIndex, known: string[] = []) {
  const ideas = new Set<string>(); const matched: string[] = []; const unmatched: string[] = [];
  const byName = new Map(ix.raw.ideas.map((i) => [clip(i.name, 200).toLowerCase(), i.id]));
  for (const k0 of known.slice(0, LIMITS.items)) {
    const k = canonIdea(ix.raw, clip(k0, LIMITS.text)); const lk = k.toLowerCase();
    if (ix.byId.has(k)) { (ix.byId.get(k)!.covers || []).forEach((c) => ideas.add(c)); matched.push(k); }
    else if (ix.ideaById.has(k)) { ideas.add(k); matched.push(k); }
    else if (byName.has(lk)) { ideas.add(byName.get(lk)!); matched.push(byName.get(lk)!); }
    else {
      const t = tokens(k);
      const hit = t.length ? ix.raw.ideas.find((i) => { const it = tokens(i.name); return it.length && it.every((w) => t.includes(w)) && t.length <= it.length + 1; }) : undefined;
      if (hit) { ideas.add(hit.id); matched.push(hit.id); } else unmatched.push(k);
    }
  }
  return { ideas, matched, unmatched };
}

/** Whole-word phrase test on tokens: "machine learning" is in "get into machine learning". */
const hasPhrase = (goalTokens: string[], phrase: string) =>
  ` ${goalTokens.join(" ")} `.includes(` ${tokens(phrase).join(" ")} `) && tokens(phrase).length > 0;

/** Roads a goal names: the road name, or one of its `aka` words, as whole words.
 *  A road without `aka` can also match by an id longer than 3 characters. */
function roadsFor(ix: MapIndex, goal: string): string[] {
  const gt = tokens(goal);
  const named = (r: Road) => [r.name, ...(r.aka || []), ...(r.aka || r.id.length < 4 ? [] : [r.id])];
  return ix.raw.roads.filter((r) => named(r).some((p) => hasPhrase(gt, p))).map((r) => r.id);
}

/** Turn free text into goal ideas / roads. */
export function resolveGoal(ix: MapIndex, goal: string) {
  goal = canonIdea(ix.raw, clip(goal, LIMITS.query));
  const gt = new Set(tokens(goal));
  const roads: string[] = []; const ideas: string[] = [];
  if (ix.roadById.has(goal)) roads.push(goal);
  else if (ix.ideaById.has(goal)) ideas.push(goal);
  else if (ix.byId.has(goal)) { const r = ix.byId.get(goal)!; ideas.push(...((r.covers || []).length ? r.covers! : ownNeeds(r))); }
  else {
    roads.push(...roadsFor(ix, goal));
    const hits = ix.raw.ideas.map((i) => ({ i, t: tokens(i.name) })).filter((x) => x.t.length && x.t.every((w) => gt.has(w)))
      .sort((a, b) => b.t.length - a.t.length).slice(0, 4);
    ideas.push(...hits.map((x) => x.i.id));
    if (!roads.length && !ideas.length) { // fall back: reads that match every word, then what they teach
      const s = searchMap(ix, goal, 3).reads.filter((x) => x.match === "all words");
      for (const r of s) ideas.push(...((ix.byId.get(r.id)!.covers || []).slice(0, 2)));
    }
  }
  return { roads: roads.slice(0, 3), ideas: [...new Set(ideas)].slice(0, 8) };
}

type PathStep = Item | { gap: string };

/** Basics-first ordered reads (port of core.js focusPath). `taught` = ideas already known. */
export function focusPath(ix: MapIndex, goalRoads: string[], goalIdeas: string[], taught: Set<string> = new Set()): PathStep[] {
  const ideas = new Set<string>(goalIdeas.filter((g) => ix.ideaById.has(g)));
  for (const road of goalRoads) for (const r of ix.items) if (r.road === road && !["deep", "extra", "side"].includes(r.role)) (r.covers || []).forEach((c) => ideas.add(c));
  const reaches = (a: string, b: string, seen = new Set<string>()): boolean =>
    a === b || (!seen.has(a) && !!seen.add(a) && (ix.ideaById.get(a)?.needs || []).some((n) => reaches(n, b, seen)));
  const pick: Record<string, Item | undefined> = {};
  const teacherFor = (c: string) => (c in pick ? pick[c] : (pick[c] = (ix.teachers.get(c) || []).filter((r) => r.role !== "deep").find((r) => !ownNeeds(r).some((x) => reaches(x, c))) || bestTeacher(ix, c)));
  const edges = (c: string) => [...new Set([...(ix.ideaById.get(c)?.needs || []), ...ownNeeds(teacherFor(c) || ({} as Item)).filter((x) => !reaches(x, c))])].filter((x) => x !== c);
  const order: string[] = []; const state: Record<string, number> = {};
  const visit = (c: string) => { if (state[c]) return; state[c] = 1; edges(c).forEach(visit); order.push(c); state[c] = 2; };
  [...ideas].forEach(visit);
  const path: PathStep[] = []; const done = new Set(taught);
  for (const c of order) {
    if (done.has(c)) continue;
    const r = teacherFor(c);
    if (!r) { path.push({ gap: c }); continue; }
    if (!path.includes(r)) path.push(r);
    (r.covers || []).forEach((x) => done.add(x));
  }
  return path;
}

export function suggestPath(ix: MapIndex, goal: string, known: string[] = [], maxSteps = 15, knownIdeas: Set<string> = new Set()) {
  const g = resolveGoal(ix, goal);
  const k = resolveKnown(ix, known);
  for (const idea of knownIdeas) k.ideas.add(idea); // ideas from saved progress (a sync code)
  const note: string[] = [];
  if (!g.roads.length && !g.ideas.length) {
    const note = "Nothing on the map matched this goal. Pick a road with the person, then call "
      + "suggest_path with its name, or try search_map with 1-3 keywords. " + roadHint(ix);
    return { goal: clip(goal, LIMITS.query), path: [], gaps: [], note };
  }
  const full = focusPath(ix, g.roads, g.ideas, k.ideas);
  const reads = full.filter((x): x is Item => "id" in x);
  const gaps = full.filter((x): x is { gap: string } => "gap" in x).map((x) => ix.ideaName(x.gap));
  const cap = Math.max(1, Math.min(30, Math.floor(maxSteps) || 15));
  const seenIdeas = new Set(k.ideas);
  const onPath = new Set(reads.map((r) => r.id));
  const path = reads.slice(0, cap).map((r, n) => {
    const fresh = (r.covers || []).filter((c) => !seenIdeas.has(c));
    (r.covers || []).forEach((c) => seenIdeas.add(c));
    const needs = ownNeeds(r).slice(0, 3).map(ix.ideaName);
    const why = clip(r.why, 220);
    const step = { step: n + 1, ...short(r), teaches: fresh.slice(0, 5).map(ix.ideaName),
      ...(needs.length ? { needs } : {}), why };
    return { ...step, goes_with: goesWith(ix, r, k.ideas, onPath) };
  });
  if (reads.length > cap) note.push(`Showing the first ${cap} of ${reads.length} reads; ask for more or narrow the goal.`);
  if (k.unmatched.length) note.push(`Not recognised as map ideas or reads: ${k.unmatched.join("; ")}`);
  return {
    goal: clip(goal, LIMITS.query),
    resolved: { roads: g.roads.map((r) => ix.roadById.get(r)!.name), ideas: g.ideas.map(ix.ideaName), known_ideas: k.ideas.size },
    path, gaps: [...new Set(gaps)], note: note.join(" ") || undefined,
    needs_note: "A step's needs are ideas it builds on, taught earlier in this path or already known.",
    goes_with_note:
      "goes_with on a step lists optional reads beside it (helpful ideas, side reads). " +
      "They are suggestions, not prerequisites: never put them before the step as required.",
    next: "Pass the ids to make_path_link to share it, or make_map_link with a focus op to set the person's own map path.",
  };
}

// ---------- place_links ----------
export interface LinkIn { url: string; title?: string; context?: string }
export function placeLinks(ix: MapIndex, links: LinkIn[]) {
  const out: unknown[] = []; let dropped = 0;
  for (const l of (links || []).slice(0, LIMITS.links)) {
    const url = cleanHttpsUrl(l?.url);
    if (!url) { dropped++; continue; }
    const title = clip(l.title, 200), context = clip(l.context, 400);
    const onMap = ix.byUrl.get(normUrl(url));
    if (onMap) { out.push({ url, on_map: true, id: onMap.id, title: onMap.title, road: onMap.road, note: "Already on the map." }); continue; }
    let host = ""; let pathWords = "";
    try { const x = new URL(url); host = x.hostname.replace(/^www\./, ""); pathWords = decodeURIComponent(x.pathname).replace(/[-_/.]+/g, " "); } catch { /* ignore */ }
    const text = new Set(tokens(`${title} ${title} ${context} ${pathWords}`));
    // ideas: every token of the idea name appears (single-token names need >3 chars)
    const ideaHits = ix.raw.ideas.map((i) => ({ i, t: tokens(i.name) }))
      .filter((x) => x.t.length && x.t.every((w) => text.has(w)) && (x.t.length > 1 || x.t[0].length > 3))
      .sort((a, b) => b.t.length - a.t.length).slice(0, 5);
    const roadScore = new Map<string, number>();
    for (const h of ideaHits) for (const r of ix.teachers.get(h.i.id) || []) roadScore.set(r.road, (roadScore.get(r.road) || 0) + h.t.length / (ix.teachers.get(h.i.id)!.length || 1));
    for (const r of ix.raw.roads) { const t = tokens(r.name); const o = t.filter((w) => text.has(w)).length; if (o) roadScore.set(r.id, (roadScore.get(r.id) || 0) + o * 0.5); }
    const ranked = [...roadScore].sort((a, b) => b[1] - a[1]);
    const total = ranked.reduce((s, x) => s + x[1], 0) || 1;
    const road = ranked[0];
    const strength = Math.min(1, ideaHits.reduce((s, h) => s + h.t.length, 0) / 3);
    const confidence = road ? Math.round(Math.min(0.95, 0.15 + 0.5 * strength + 0.3 * (road[1] / total)) * 100) / 100 : 0;
    const similar = ix.items.map((r) => {
      const t = new Set(tokens(`${r.title} ${(r.covers || []).map(ix.ideaName).join(" ")}`));
      const o = [...text].filter((w) => t.has(w)).length;
      return { r, s: o / Math.sqrt((t.size || 1) * (text.size || 1)) };
    }).filter((x) => x.s > 0.2).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => ({ id: x.r.id, title: x.r.title, road: x.r.road }));
    const rid = confidence >= 0.4 ? road?.[0] : undefined;
    out.push({
      url, on_map: false, title: title || host,
      nearest_road: road ? { id: road[0], name: ix.roadById.get(road[0])?.name } : null,
      nearest_ideas: ideaHits.map((h) => ({ id: h.i.id, name: h.i.name })),
      similar_reads: similar, confidence,
      suggested_op: { add: { url, title: title || host, why: "", ...(rid ? { road: rid } : {}) } },
      note: confidence >= 0.4 ? "Fits this road; explain it to the person, and fill in `why` before make_map_link." : "No clear fit; it will land under My saved links unless you pick a road.",
    });
  }
  return { results: out, dropped_invalid: dropped || undefined, note: "Matching is by word overlap with the title, your context and the url words only. The page was not fetched." };
}

// ---------- link builders ----------
export interface OpsResult { ops: Record<string, unknown>[]; dropped: { op: unknown; reason: string }[]; summary: string; url?: string }

export function cleanOps(ix: MapIndex, input: unknown[]): { ops: Record<string, unknown>[]; dropped: { op: unknown; reason: string }[] } {
  const ops: Record<string, unknown>[] = []; const dropped: { op: unknown; reason: string }[] = [];
  const addedIds = new Set<string>();
  const known = (id: unknown): id is string => typeof id === "string" && (ix.byId.has(id) || addedIds.has(id));
  const realRoad = (id: unknown): id is string => typeof id === "string" && ix.roadById.has(id);
  const flat: [string, any][] = [];
  for (const o of (Array.isArray(input) ? input : []).slice(0, LIMITS.ops)) {
    if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null) flat.push([k, v]);
  }
  for (const [k, v] of flat.slice(0, LIMITS.ops)) {
    const drop = (reason: string) => dropped.push({ op: { [k]: v }, reason });
    if (k === "add") {
      const url = cleanHttpsUrl(v?.url);
      if (!url) { drop("url must be https"); continue; }
      addedIds.add("me:" + shortHash(url));
      ops.push({ add: { url, title: clip(v.title, 200), why: clip(v.why, 300), ...(realRoad(v.road) ? { road: v.road } : {}) } });
    } else if (k === "remove") {
      if (typeof v === "string" && /^me:[0-9a-f]{8}$/.test(v)) ops.push({ remove: v }); else drop("remove only works on links the person added (ids like me:1a2b3c4d)");
    } else if (k === "done" || k === "undone") {
      if (known(v) || (typeof v === "string" && /^me:[0-9a-f]{8}$/.test(v))) ops.push({ [k]: v }); else drop("unknown id");
    } else if (k === "focus") {
      if (Array.isArray(v?.roads) && v.roads.some(realRoad)) ops.push({ focus: { roads: [...new Set(v.roads.filter(realRoad))].slice(0, 3) } });
      else if (typeof v?.goal === "string" && (ix.ideaById.has(v.goal) || ix.byId.has(v.goal))) ops.push({ focus: { goal: v.goal } });
      else drop("focus needs roads (road ids) or goal (an idea id or read id from map.json)");
    } else if (k === "note") {
      if (typeof v === "string" && clip(v, 200)) ops.push({ note: clip(v, 200) }); else drop("empty note");
    } else drop("unknown op");
  }
  return { ops, dropped };
}

function summarize(ix: MapIndex, ops: Record<string, any>[]): string {
  const c = { add: 0, remove: 0, done: 0, undone: 0 }; let focus = "";
  for (const o of ops) {
    const k = Object.keys(o)[0];
    if (k in c) c[k as keyof typeof c]++;
    else if (k === "focus") focus = o.focus.roads ? o.focus.roads.map((r: string) => ix.roadById.get(r)?.name || r).join(", ") : ix.byId.get(o.focus.goal)?.title || ix.ideaName(o.focus.goal);
  }
  const p: string[] = [];
  if (c.add) p.push(`add ${c.add} link${c.add === 1 ? "" : "s"}`);
  if (c.remove) p.push(`remove ${c.remove} link${c.remove === 1 ? "" : "s"}`);
  if (c.done) p.push(`mark ${c.done} done`);
  if (c.undone) p.push(`mark ${c.undone} not done`);
  if (focus) p.push(`set the path to ${focus}`);
  return p.join(", ");
}

export function makeMapLink(ix: MapIndex, input: unknown[]): OpsResult {
  const { ops, dropped } = cleanOps(ix, input);
  if (!ops.length) return { ops, dropped, summary: "" };
  const payload = { v: 1, ops };
  return { ops, dropped, summary: summarize(ix, ops), url: `${ix.site}#do=${b64e(JSON.stringify(payload))}` };
}

export interface CheckpointIn { after: string; title?: string; url?: string; build?: string }
export interface PathIn { name: string; items?: string[]; links?: unknown[]; checkpoints?: CheckpointIn[]; by?: string; note?: string }
export interface Checkpoint { after: string; title: string; url: string; build?: string }
export interface PathPayload { v: 1; name: string; by?: string; note?: string; items: string[]; links: [string, string, string][]; checkpoints?: Checkpoint[] }

export function makePathLink(ix: MapIndex, a: PathIn) {
  const dropped: { what: unknown; reason: string }[] = [];
  const items: string[] = [], checkpoints: Checkpoint[] = [];
  let prev: string | undefined; // a build named in `items` becomes a checkpoint after the read before it
  const addCp = (c: Checkpoint) => { if (!checkpoints.some((x) => x.after === c.after && x.url === c.url)) checkpoints.push(c); };
  for (const id of (a.items || []).slice(0, LIMITS.items)) {
    const b = typeof id === "string" ? ix.buildById.get(id) : undefined;
    if (b) { const after = prev ?? b.after.find((x) => ix.byId.has(x)); if (after) addCp({ after, title: b.title, url: b.url, build: b.id }); else dropped.push({ what: id, reason: "a build needs a read before it in items" }); }
    else if (typeof id === "string" && ix.byId.has(id)) { if (!items.includes(id)) { items.push(id); prev = id; } }
    else dropped.push({ what: id, reason: "unknown id" });
  }
  for (const c of (a.checkpoints || []).slice(0, LIMITS.links)) {
    const b = c?.build ? ix.buildById.get(String(c.build)) : undefined, url = cleanHttpsUrl(c?.url ?? b?.url), title = clip(c?.title, 200) || b?.title || "";
    if (!c || typeof c.after !== "string" || !ix.byId.has(c.after)) { dropped.push({ what: c, reason: "checkpoint after must be a read id on the map" }); continue; }
    if (!url) { dropped.push({ what: c, reason: "checkpoint url must be https (or give a build id)" }); continue; }
    addCp({ after: c.after, title, url, ...(b ? { build: b.id } : {}) });
  }
  const links: [string, string, string][] = [];
  for (const l of (a.links || []).slice(0, LIMITS.links)) {
    const [u, t, w] = Array.isArray(l) ? l : [];
    const url = cleanHttpsUrl(u);
    if (!url) { dropped.push({ what: l, reason: "url must be https" }); continue; }
    links.push([url, clip(t, 120) || new URL(url).hostname.replace(/^www\./, ""), clip(w, 200)]);
  }
  const name = clip(a.name, LIMITS.name);
  if (!name) return { error: "name is required", dropped };
  if (!items.length && !links.length) return { error: "no valid items or links left", dropped };
  const payload: PathPayload = { v: 1, name, ...(clip(a.by, 40) ? { by: clip(a.by, 40) } : {}), ...(clip(a.note, LIMITS.note) ? { note: clip(a.note, LIMITS.note) } : {}), items, links, ...(checkpoints.length ? { checkpoints } : {}) };
  const json = JSON.stringify(payload);
  return { url: `${ix.site}#path=${b64e(json)}`, json: payload, dropped: dropped.length ? dropped : undefined };
}

// ---------- ChatGPT-style search / fetch (ids are read ids) ----------
export function chatgptSearch(ix: MapIndex, query: string) {
  const s = searchMap(ix, query, 10);
  return { results: [...s.reads, ...(("builds" in s && s.builds) || [])].map((r) => ({ id: r.id, title: r.title, url: r.url })) };
}
export function chatgptFetch(ix: MapIndex, id: string) {
  const bd = getBuild(ix, id);
  if (bd) {
    const r = bd;
    const text = [r.title, r.author ? `by ${r.author}` : "", `A coding checkpoint (build it yourself). Road: ${r.road_name}.${r.lang ? " Language: " + r.lang + "." : ""}`, r.why || "",
      r.do_after.length ? `Do it after reading: ${r.do_after.map((x) => x.title).join("; ")}.` : ""].filter(Boolean).join("\n");
    return { id: r.id, title: r.title, text, url: r.url, metadata: { road: r.road, kind: "build" } };
  }
  const r = getRead(ix, id);
  if (!r) return null;
  const text = [r.title, r.author ? `by ${r.author}` : "", `Road: ${r.road_name}. Kind: ${r.kind}. Role: ${r.role}.`, r.why || "",
    r.covers_named.length ? `Teaches: ${r.covers_named.map((c) => c.name).join(", ")}.` : "",
    r.needs_first.length ? `Read first: ${r.needs_first.map((n) => `${n.name}${n.best_read ? ` (${n.best_read.title})` : ""}`).join("; ")}.` : "",
    r.unlocks.length ? `Unlocks: ${r.unlocks.map((u) => u.title).join("; ")}.` : "",
    r.builds_after.length ? `Build after this: ${r.builds_after.map((b) => b.title).join("; ")}.` : ""].filter(Boolean).join("\n");
  return { id: r.id, title: r.title, text, url: r.url, metadata: { road: r.road, role: r.role, kind: r.kind } };
}
