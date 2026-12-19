// Usage: node validate.mjs map.json [builds.json]
import { readFileSync } from "node:fs";

export const KINDS = ["article", "visual-essay", "interactive", "video", "series", "course", "book", "book-chapter", "paper", "docs", "game", "repo"];
export const ROLES = ["stop", "side", "deep", "extra"];

export function validate(m) {
  const errs = [];
  const err = s => errs.push(s);
  if (m.schema !== "reading-map/1") err(`schema must be "reading-map/1", got ${JSON.stringify(m.schema)}`);
  for (const k of ["roads", "ideas", "items"]) if (!Array.isArray(m[k])) err(`"${k}" must be an array`);
  if (errs.length) return errs;
  const uniq = (list, what) => {
    const s = new Set();
    for (const x of list) { if (!x.id) err(`${what} without id: ${JSON.stringify(x).slice(0, 80)}`); else if (s.has(x.id)) err(`duplicate ${what} id: ${x.id}`); s.add(x.id); }
    return s;
  };
  const roads = uniq(m.roads, "road"), ideas = uniq(m.ideas, "idea"), items = uniq(m.items, "item");
  for (const r of m.roads) {
    if (!r.name) err(`road ${r.id}: missing name`);
    // optional aka: words people use for this road, matched against a goal ("stats" -> probability road)
    const aka = r.aka;
    if (aka != null && !(Array.isArray(aka) && aka.every(a => typeof a === "string" && a.trim()))) err(`road ${r.id}: aka must be an array of non-empty strings`);
  }
  // optional: idea_aliases {old: kept} (merged ideas, so old links resolve), idea.def, idea.helps / item.helps (suggestions, never gate)
  const alias = m.idea_aliases || {};
  for (const [a, b] of Object.entries(alias)) {
    if (ideas.has(a)) err(`alias ${a}: is also an idea id`);
    if (!ideas.has(b)) err(`alias ${a}: points at unknown idea "${b}"`);
  }
  for (const i of m.ideas) {
    if (!i.name) err(`idea ${i.id}: missing name`);
    if (i.def != null && typeof i.def !== "string") err(`idea ${i.id}: def must be a string`);
    for (const n of i.needs || []) if (!ideas.has(n)) err(`idea ${i.id}: needs unknown idea "${n}"`);
    for (const n of i.helps || []) if (!ideas.has(n) || n === i.id) err(`idea ${i.id}: helps unknown idea "${n}"`);
    for (const a of i.aliases || []) if (alias[a] !== i.id) err(`idea ${i.id}: alias "${a}" missing from idea_aliases`);
  }
  for (const it of m.items) {
    const w = `item ${it.id}`;
    if (!it.title) err(`${w}: missing title`);
    if (!/^https?:\/\/[^\s]+$/.test(it.url || "")) err(`${w}: url must be http(s), got ${JSON.stringify(it.url)}`);
    if (!roads.has(it.road)) err(`${w}: unknown road "${it.road}"`);
    if (!ROLES.includes(it.role)) err(`${w}: role "${it.role}" not in [${ROLES.join(", ")}]`);
    if (!KINDS.includes(it.kind)) err(`${w}: kind "${it.kind}" not in [${KINDS.join(", ")}]`);
    for (const k of ["covers", "needs", "helps"]) for (const c of it[k] || []) if (!ideas.has(c)) err(`${w}: ${k} unknown idea "${c}"`);
  }
  // idea graph must be acyclic (DFS with colours)
  const need = Object.fromEntries(m.ideas.map(i => [i.id, i.needs || []])), col = {};
  const dfs = (id, stack) => {
    if (col[id] === 2) return;
    if (col[id] === 1) { err(`idea cycle: ${[...stack.slice(stack.indexOf(id)), id].join(" -> ")}`); return; }
    col[id] = 1; stack.push(id);
    for (const n of need[id] || []) if (n in need) dfs(n, stack);
    stack.pop(); col[id] = 2;
  };
  for (const id of Object.keys(need)) dfs(id, []);
  return errs;
}

/** validateBuilds(builds, map) -> problems. builds = {version:"reading-map-builds/1", builds:[...]}. */
export function validateBuilds(b, m) {
  const errs = [], err = s => errs.push(s);
  if (!b || b.version !== "reading-map-builds/1") err(`version must be "reading-map-builds/1", got ${JSON.stringify(b && b.version)}`);
  if (!b || !Array.isArray(b.builds)) { err(`"builds" must be an array`); return errs; }
  const roads = new Set(m.roads.map(r => r.id)), ideas = new Set([...m.ideas.map(i => i.id), ...Object.keys(m.idea_aliases || {})]), items = new Set(m.items.map(i => i.id)), seen = new Set();
  for (const x of b.builds) {
    const w = `build ${x && x.id}`;
    if (!x || !x.id) { err(`build without id: ${JSON.stringify(x).slice(0, 80)}`); continue; }
    if (seen.has(x.id)) err(`duplicate build id: ${x.id}`); seen.add(x.id);
    if (items.has(x.id)) err(`${w}: id clashes with a map item`);
    if (!x.title) err(`${w}: missing title`);
    if (!/^https:\/\/[^\s]+$/.test(x.url || "")) err(`${w}: url must be https, got ${JSON.stringify(x.url)}`);
    if (x.repo != null && !/^[\w.-]+\/[\w.-]+$/.test(x.repo)) err(`${w}: repo must be "owner/name" or null, got ${JSON.stringify(x.repo)}`);
    if (!roads.has(x.road)) err(`${w}: unknown road "${x.road}"`);
    if (x.kind !== "build") err(`${w}: kind must be "build", got ${JSON.stringify(x.kind)}`);
    for (const k of ["covers", "needs"]) for (const c of x[k] || []) if (!ideas.has(c)) err(`${w}: ${k} unknown idea "${c}"`);
    for (const c of x.after || []) if (!items.has(c)) err(`${w}: after unknown item "${c}"`);
  }
  return errs;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("validate.mjs")) {
  const file = process.argv[2] || "map.json";
  let m;
  try { m = JSON.parse(readFileSync(file, "utf8")); } catch (e) { console.error(`cannot read ${file}: ${e.message}`); process.exit(2); }
  const errs = validate(m);
  console.log(`allowed kinds: ${KINDS.join(", ")}`);
  if (errs.length) { console.error(`${file}: ${errs.length} problem(s)\n` + errs.map(e => "  - " + e).join("\n")); process.exit(1); }
  console.log(`${file}: ok (${m.roads.length} roads, ${m.ideas.length} ideas, ${m.items.length} items)`);
  const bf = process.argv[3];
  if (bf) {
    let b;
    try { b = JSON.parse(readFileSync(bf, "utf8")); } catch (e) { console.error(`cannot read ${bf}: ${e.message}`); process.exit(2); }
    const be = validateBuilds(b, m);
    if (be.length) { console.error(`${bf}: ${be.length} problem(s)\n` + be.map(e => "  - " + e).join("\n")); process.exit(1); }
    console.log(`${bf}: ok (${b.builds.length} builds)`);
  }
}
