// sync-shape.ts: checks that an uploaded progress document has exactly the shape the site writes,
// and nothing else.
// {v:1, at, done:{id:ms}, skipped:{id:ms}, undone:{id:ms}, added:[link], paths:[path], active,
// focus?}
export const MAX_BYTES = 64 * 1024;

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const onlyKeys = (o: Obj, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));
const str = (x: unknown, max: number) => typeof x === "string" && x.length <= max;
const num = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0;
const strList = (x: unknown, count: number, max: number) =>
  Array.isArray(x) && x.length <= count && x.every((s) => str(s, max));
const LINK_KEYS = ["id", "url", "title", "why", "road", "added_at", "kind", "after"];
const PATH_KEYS = ["id", "name", "items", "by", "note", "at", "followed"];
const DOC_KEYS = ["v", "at", "done", "skipped", "undone", "added", "paths", "active", "focus"];

// {id: time} with at most 5000 entries
function times(x: unknown): boolean {
  if (!isObj(x)) return false;
  const entries = Object.entries(x);
  return entries.length <= 5000 && entries.every(([id, t]) => id.length <= 100 && num(t));
}

function link(a: unknown): boolean {
  if (!isObj(a) || !onlyKeys(a, LINK_KEYS)) return false;
  if (!str(a.id, 11) || !/^me:[0-9a-f]{8}$/.test(a.id as string)) return false;
  if (!str(a.url, 2000) || !/^https?:\/\/\S+$/i.test(a.url as string)) return false;
  if (!str(a.title, 300) || !str(a.why, 1000) || !str(a.road, 60) || !num(a.added_at)) return false;
  if (a.kind !== undefined && a.kind !== "build") return false;
  return a.after === undefined || strList(a.after, 1, 100);
}

function path(p: unknown): boolean {
  if (!isObj(p) || !onlyKeys(p, PATH_KEYS)) return false;
  if (!str(p.id, 40) || !str(p.name, 80) || !str(p.by, 60) || !str(p.note, 300)) return false;
  return strList(p.items, 300, 100) && num(p.at) && typeof p.followed === "boolean";
}

function focus(f: unknown): boolean {
  if (!isObj(f) || !onlyKeys(f, ["roads", "goal", "at"]) || !num(f.at)) return false;
  if (f.roads !== undefined && !strList(f.roads, 3, 60)) return false;
  return f.goal === undefined || str(f.goal, 80);
}

// The document, or null when anything about it is off.
export function checkDoc(doc: unknown): Obj | null {
  if (!isObj(doc) || doc.v !== 1 || !num(doc.at)) return null;
  if (!onlyKeys(doc, DOC_KEYS)) return null;
  if (!times(doc.done) || !times(doc.skipped) || !times(doc.undone)) return null;
  if (!Array.isArray(doc.added) || doc.added.length > 500 || !doc.added.every(link)) return null;
  if (!Array.isArray(doc.paths) || doc.paths.length > 100 || !doc.paths.every(path)) return null;
  if (doc.active !== null && !str(doc.active, 40)) return null;
  if (doc.focus !== undefined && !focus(doc.focus)) return null;
  return doc;
}

// An empty document, for a code that has nothing saved yet.
export function emptyDoc(): Obj {
  return { v: 1, at: 0, done: {}, skipped: {}, undone: {}, added: [], paths: [], active: null };
}
