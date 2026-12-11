// sync-ui-code.js: the "Sync code" part of the Sync dialog: turn on, enter a code, show it, turn
// off, delete.
import { qrSvg } from "./qr.js";
import { isCode, makeCode, tidyCode } from "./sync-code.js";
import { deleteDoc } from "./sync-client.js";
import { button, el } from "./ui-el.js";
import { round, setStatusHook, syncCode, syncStatus, turnOff, turnOn } from "./sync-run.js";

const INTRO = "Keep this browser and your other devices in step automatically. "
  + "You get a code; enter it on your other device.";
const FROM_LINK = "This link carries a sync code. Use it only if it is yours.";
const ASK_DELETE = "Delete the synced copy for this code? "
  + "Progress on each device stays; the code stops working.";
const NOT_A_CODE = "That is not a sync code. It is 4 words and 2 digits.";
const HAVE_ONE = "Already have a code? Enter it here:";
const SCAN = "Your sync code. Enter it on your other device, or scan:";

// A link that opens the map with the code ready to use (on the other device it still needs a tap).
const codeLink = code => location.href.split("#")[0] + "#code=" + code;

// Read and remove "#code=..." from the address. Call before anything else rewrites the hash.
export function takeCodeFromLink() {
  const found = /(?:^|[#&])code=([a-z0-9-]+)/i.exec(location.hash);
  if (!found) return "";
  history.replaceState(null, "", location.pathname + location.search);
  return isCode(found[1]) ? tidyCode(found[1]) : "";
}

function offView(toast, rerender, prefill) {
  const input = el("input", { className: "share-in", value: prefill || "" });
  input.setAttribute("aria-label", "Sync code");
  input.placeholder = "e.g. acorn-tiger-flask-pond-42";
  const use = async () => {
    if (!isCode(input.value)) {
      toast(NOT_A_CODE);
      return;
    }
    await turnOn(tidyCode(input.value));
    rerender();
  };
  const start = async () => { await turnOn(makeCode()); rerender(); };
  return [
    el("p", { className: "mut", textContent: INTRO }),
    el("div", { className: "acts" }, button("Turn on sync", start, !prefill)),
    el("p", { className: "mut", textContent: prefill ? FROM_LINK : HAVE_ONE }),
    input,
    el("div", { className: "acts" }, button("Use this code", use, !!prefill)),
  ];
}

function onView(toast, rerender) {
  const code = syncCode();
  const status = el("p", { className: "mut", textContent: syncStatus() });
  setStatusHook(text => { status.textContent = text; });
  const qr = el("div", { className: "qr" });
  qr.innerHTML = qrSvg(codeLink(code));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast("Code copied");
    } catch {
      prompt("Your sync code:", code);   // clipboard blocked: show it to copy by hand
    }
  };
  const off = () => { turnOff(); toast("Sync is off on this device"); rerender(); };
  const wipe = async () => {
    if (!confirm(ASK_DELETE)) return;
    try {
      await deleteDoc(code);
    } catch {
      toast("Could not reach the sync service. Try again.");
      return;
    }
    turnOff();
    toast("Synced copy deleted");
    rerender();
  };
  return [
    el("p", { className: "mut", textContent: SCAN }),
    el("div", { className: "sync-code", textContent: code }),
    qr, status,
    el("div", { className: "acts" }, button("Copy code", copy, true), button("Sync now", round)),
    el("div", { className: "acts" },
      button("Turn off on this device", off),
      button("Delete synced copy", wipe)),
  ];
}

export function codeSection(toast, rerender, prefill) {
  return syncCode() ? onView(toast, rerender) : offView(toast, rerender, prefill);
}
