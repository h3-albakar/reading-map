// sync-client.js: talks to the sync service (GET/PUT/DELETE /sync/<code>) and runs one sync round:
// pull the saved copy, merge it into this browser, and push this browser's copy back when it has
// something new.
import { makeDoc, newUnticks, planPull } from "./sync-doc.js";

const SERVICE = "https://reading-map-mcp.h3-albakar.workers.dev";
const MEMORY_KEY = "rm-sync";

// On localhost, ?syncbase=http://localhost:8788 points the page at a local Worker (for testing).
function base() {
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  const asked = new URLSearchParams(location.search).get("syncbase");
  return local && asked ? asked.replace(/\/$/, "") : SERVICE;
}

async function call(method, code, doc) {
  const opts = { method };
  if (doc) {
    opts.headers = { "content-type": "application/json" };
    opts.body = JSON.stringify(doc);
  }
  const res = await fetch(base() + "/sync/" + encodeURIComponent(code), opts);
  if (method === "GET" && res.status === 404) return null;   // nothing saved under this code yet
  if (!res.ok) throw new Error("sync service answered " + res.status);
  return method === "GET" ? res.json() : true;
}

export const pullDoc = code => call("GET", code);
export const pushDoc = (code, doc) => call("PUT", code, doc);
export const deleteDoc = code => call("DELETE", code);

// What this browser remembers about sync: {code, dirty, undone, lastDone, focus}. Only the code
// leaves the browser.
// localStorage can throw (private mode, storage off); sync then lasts for this visit only.
export function newMemory(code) {
  return { code, dirty: true, undone: {}, lastDone: [], focus: null };
}
// Nothing stored gives {}: no code means sync is off, and round() does nothing.
export function loadMemory() {
  try { return JSON.parse(localStorage.getItem(MEMORY_KEY)) || {}; } catch { return {}; }
}
export function saveMemory(memory) {
  try { localStorage.setItem(MEMORY_KEY, JSON.stringify(memory)); } catch { /* this visit only */ }
}
export function forgetMemory() {
  try { localStorage.removeItem(MEMORY_KEY); } catch { /* nothing stored */ }
}

// True only while a pulled copy is being merged in, so those changes are not mistaken for the
// person's own.
let applying = false;
export const isApplying = () => applying;

// Merge a pulled copy into this browser. Returns the number of changes and the un-tick list to
// keep.
function applyRemote(RM, localDone, remote, undone) {
  const plan = planPull(localDone, remote, undone);
  applying = true;
  try {
    const merged = RM.merge(plan.mergeIn);
    for (const id of plan.untick) RM.tick(id, false);
    return { changed: merged + plan.untick.length, undone: plan.undone };
  } finally {
    applying = false;
  }
}

// One round. Returns {changed: number of things pulled in, focus: a new focus set elsewhere, or
// null}.
export async function syncRound(RM, memory) {
  const wantPush = memory.dirty;
  memory.dirty = false;   // a change made while this round runs sets it again
  const before = RM.state();
  let undone = newUnticks(memory.lastDone, before.done, memory.undone);
  let changed = 0;
  let newFocus = null;
  const remote = await pullDoc(memory.code);
  if (remote) {
    ({ changed, undone } = applyRemote(RM, before.done, remote, undone));
    if (remote.focus && remote.focus.at > (memory.focus?.at || 0)) newFocus = remote.focus;
  }
  if (newFocus) memory.focus = newFocus;
  const after = RM.state();
  if (wantPush || !remote) await pushDoc(memory.code, makeDoc(after, undone, memory.focus));
  memory.undone = undone;
  memory.lastDone = Object.keys(after.done);
  saveMemory(memory);
  return { changed, focus: newFocus };
}
