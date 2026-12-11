// progress-save.ts: applies an assistant's changes to a saved progress document, the same ops the
// site's #do= links
// carry: done, undone, focus, add (a link), plus path (save a named path). Returns the new document
// and a summary.
// The document has passed checkDoc and the ops have passed the tool's input schema.
import { cleanOps, shortHash, type MapIndex } from "./map";
import type { Doc } from "./progress-read";

type Op = Record<string, any>;
const NOT_HERE = "only done, undone, focus, add and path can be saved; "
  + "use make_map_link for the rest";

type PathIn = { name: string; items: string[] };

function addPath(ix: MapIndex, doc: Doc, p: PathIn, now: number): string {
  const ownIds = new Set(doc.added.map((a: Doc) => a.id));
  const known = (id: string) => ix.byId.has(id) || ix.buildById.has(id) || ownIds.has(id);
  const items = [...new Set(p.items.filter(known))];
  const name = p.name.trim().slice(0, 80);
  if (!name || !items.length) return "";
  const id = "pa" + now.toString(36) + shortHash(name).slice(0, 4);
  doc.paths.push({ id, name, items, by: "", note: "", at: now, followed: true });
  return name;
}

function addLink(doc: Doc, a: Op, now: number): boolean {
  const id = "me:" + shortHash(a.url);
  if (doc.added.some((x: Doc) => x.id === id)) return false;
  const title = a.title || new URL(a.url).hostname.replace(/^www\./, "");
  const link = { id, url: a.url, title, why: a.why || "" };
  doc.added.push({ ...link, road: a.road || "mine", added_at: now });
  return true;
}

// One cleaned op. Returns what it did, "" for nothing new, or null when this tool cannot save that
// op.
function applyOp(doc: Doc, o: Op, now: number): string | null {
  if (o.done) {
    doc.done[o.done] = now;
    delete doc.undone[o.done];
    return "done: " + o.done;
  }
  if (o.undone) {
    delete doc.done[o.undone];
    doc.undone[o.undone] = now;
    return "not done: " + o.undone;
  }
  if (o.focus) {
    doc.focus = { ...o.focus, at: now };
    return "focus set";
  }
  if (o.add) return addLink(doc, o.add, now) ? "link added" : "";
  return null;
}

export function saveMyProgress(ix: MapIndex, doc: Doc, input: Op[], now = Date.now()) {
  const { ops, dropped } = cleanOps(ix, input.filter((o) => !o.path));
  const did: string[] = [];
  for (const o of ops) {
    const result = applyOp(doc, o, now);
    if (result === null) dropped.push({ op: o, reason: NOT_HERE });
    else if (result) did.push(result);
  }
  for (const o of input.filter((o) => o.path)) {
    const name = addPath(ix, doc, o.path, now);
    if (name) did.push(`path "${name}" saved`);
    else dropped.push({ op: o, reason: "a path needs a name and read ids from the map" });
  }
  doc.at = now;
  return { doc, summary: did.length ? did.join("; ") : "nothing changed", dropped };
}
