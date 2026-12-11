// sync-doc.js: the progress document kept under a sync code, and how a pulled copy meets this
// browser's copy.
// Pure functions, no DOM and no network, so they can be tested in Node.
// The document: {v:1, at, done:{id:ms}, skipped:{id:ms}, undone:{id:ms}, added:[link],
// paths:[path], active, focus?}.
// `undone` remembers un-ticks, so a read un-ticked on one device does not come back from another.
// Inputs are complete: RM.state() always has every field, and the service only stores checked
// documents.

// Links saved by older versions of the site may lack a field, and the service refuses a document
// with a gap.
function pickAdded(a) {
  const out = { id: a.id, url: a.url, title: a.title || "", why: a.why || "" };
  out.road = a.road || "mine";
  out.added_at = a.added_at || 0;
  if (a.kind === "build") {
    out.kind = "build";
    out.after = a.after || [];
  }
  return out;
}

function pickPath(p) {
  const out = { id: p.id, name: p.name, items: p.items };
  return { ...out, by: p.by, note: p.note, at: p.at, followed: p.followed };
}

// This browser's state (RM.state()) -> the document to upload.
export function makeDoc(state, undone, focus, now = Date.now()) {
  const doc = { v: 1, at: now, done: state.done, skipped: state.skipped, undone };
  doc.added = state.added.map(pickAdded);
  doc.paths = state.paths.map(pickPath);
  doc.active = state.active;
  if (focus) doc.focus = focus;
  return doc;
}

// Ids that were done at the last sync but are not done now: un-ticked here since then.
export function newUnticks(lastDone, done, undone, now = Date.now()) {
  const out = { ...undone };
  for (const id of lastDone) if (!done[id]) out[id] = Math.max(out[id] || 0, now);
  return out;
}

// Join two un-tick lists, keeping the later time for each id.
export function joinUndone(a, b) {
  const out = { ...a };
  for (const [id, t] of Object.entries(b)) out[id] = Math.max(out[id] || 0, t);
  return out;
}

// What to do with a pulled document. Returns:
// mergeIn: the remote copy with done marks older than an un-tick removed (feed it to RM.merge)
// untick: ids done here that a later un-tick says are not done
// undone: the un-tick list to keep (entries beaten by a later tick are dropped)
export function planPull(localDone, remote, undone) {
  const all = joinUndone(undone, remote.undone);
  const done = {};
  for (const [id, t] of Object.entries(remote.done)) if (!(all[id] >= t)) done[id] = t;
  const untick = Object.keys(localDone).filter(id => all[id] >= localDone[id]);
  const keep = {};
  for (const [id, t] of Object.entries(all)) {
    const doneAt = Math.max(localDone[id] || 0, done[id] || 0);
    if (t >= doneAt) keep[id] = t;
  }
  return { mergeIn: { ...remote, done }, untick, undone: keep };
}
