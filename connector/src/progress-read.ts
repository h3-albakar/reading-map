// progress-read.ts: turns a saved progress document into what an assistant needs: the reads done
// (titles and ids),
// the current focus, each saved path with what is next on it, and the ideas the person already has.
// The document has passed checkDoc (sync-shape.ts), so every field is there.
import { focusPath, resolveGoal, type Item, type MapIndex } from "./map";

export type Doc = Record<string, any>;

// Title of a read, a build or one of the person's own links.
function titleOf(ix: MapIndex, doc: Doc, id: string): string {
  const own = doc.added.find((a: { id: string }) => a.id === id);
  return ix.byId.get(id)?.title || ix.buildById.get(id)?.title || own?.title || own?.url || id;
}

// The ideas taught by the reads the person has done.
export function knownIdeas(ix: MapIndex, doc: Doc): Set<string> {
  const ideas = new Set<string>();
  for (const id of Object.keys(doc.done)) {
    for (const c of ix.byId.get(id)?.covers || []) ideas.add(c);
  }
  return ideas;
}

function focusName(ix: MapIndex, f: Doc): string {
  if (f.roads) return f.roads.map((r: string) => ix.roadById.get(r)?.name || r).join(", ");
  return ix.byId.get(f.goal)?.title || ix.ideaName(f.goal);
}

function focusView(ix: MapIndex, doc: Doc) {
  const f = doc.focus;
  if (!f) return null;
  const goal = f.roads ? { roads: f.roads, ideas: [] } : resolveGoal(ix, f.goal);
  const steps = focusPath(ix, goal.roads, goal.ideas, knownIdeas(ix, doc));
  const next = steps.filter((s): s is Item => "id" in s && !doc.done[s.id]).slice(0, 3);
  const nextReads = next.map((r) => ({ id: r.id, title: r.title, url: r.url }));
  return { name: focusName(ix, f), set_at: new Date(f.at).toISOString(), next: nextReads };
}

function pathView(ix: MapIndex, doc: Doc, p: Doc) {
  const left = p.items.filter((id: string) => !doc.done[id]);
  const next = left[0] ? { id: left[0], title: titleOf(ix, doc, left[0]) } : null;
  const done = p.items.length - left.length;
  return { name: p.name, steps: p.items.length, done, active: doc.active === p.id, next };
}

export function getMyProgress(ix: MapIndex, doc: Doc) {
  const entries = Object.entries(doc.done as Record<string, number>);
  const newestFirst = entries.sort((a, b) => b[1] - a[1]);
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const done = newestFirst.map(([id, t]) => ({ id, title: titleOf(ix, doc, id), done_at: day(t) }));
  return {
    done_count: done.length,
    done: done.slice(0, 100),
    focus: focusView(ix, doc),
    paths: doc.paths.map((p: Doc) => pathView(ix, doc, p)),
    own_links: doc.added.length,
    last_saved: doc.at ? new Date(doc.at).toISOString() : null,
    note: done.length > 100 ? "Showing the 100 most recent done reads." : undefined,
  };
}
