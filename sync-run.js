// sync-run.js: keeps sync going while it is on. A round runs when the page opens, when it comes
// back
// into view (at most every 30 s), and a few seconds after each change. Turn on / turn off live here
// too.
import { forgetMemory, isApplying, loadMemory, newMemory } from "./sync-client.js";
import { saveMemory, syncRound } from "./sync-client.js";

const PUSH_DELAY = 4000;
const PULL_GAP = 30000;
let memory = loadMemory();
let RM = null;
let hooks = {};          // {toast, onFocus, onStatus} from the page
let timer = null;
let lastRound = 0;
let running = false;
let status = "Sync is on.";

export const syncCode = () => memory.code || "";
export const syncStatus = () => status;

function tell(text) {
  status = text;
  hooks.onStatus?.(text);
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(round, PUSH_DELAY);
}

// A focus saved by an assistant is {roads} or {goal}; the map turns it into roads and a name.
function showFocus(saved) {
  const op = saved.roads ? { roads: saved.roads } : { goal: saved.goal };
  const res = RM.applyOps([{ focus: op }]);
  if (res.focus) hooks.onFocus?.(res.focus);
}

export async function round() {
  if (!memory.code) return;
  if (running) { schedule(); return; }
  running = true;
  lastRound = Date.now();
  try {
    const res = await syncRound(RM, memory);
    const changes = res.changed === 1 ? "1 change" : res.changed + " changes";
    if (res.changed) hooks.toast?.(`Synced ${changes} from your other device`);
    if (res.focus) showFocus(res.focus);
    tell("Synced at " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  } catch {
    memory.dirty = true;
    saveMemory(memory);
    tell("Could not reach the sync service. Your progress is safe here; it will try again.");
  } finally {
    running = false;
  }
}

function onChange() {
  if (!memory.code || isApplying()) return;
  memory.dirty = true;
  saveMemory(memory);
  schedule();
}

function onVisible() {
  if (document.visibilityState === "visible" && Date.now() - lastRound > PULL_GAP) round();
}

// Call once after loadMap. hooks: {toast, onFocus, onStatus}.
export function startSync(map, given = {}) {
  RM = map;
  hooks = given;
  RM.on(onChange);
  document.addEventListener("visibilitychange", onVisible);
  addEventListener("focus", onVisible);
  return round();
}

export function turnOn(code) {
  memory = newMemory(code);
  saveMemory(memory);
  return round();
}

export function turnOff() {
  clearTimeout(timer);
  forgetMemory();
  memory = {};
}

export const setStatusHook = fn => { hooks.onStatus = fn; };
