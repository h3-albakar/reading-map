// share-ui.js: the bits of UI the three options share: progress link + QR, backup file, pasted-text parsing, agent action links.
// Plain DOM, no libraries. Styles are injected once and use the page's own CSS variables with fallbacks.
import { qrSvg } from "./qr.js";

const CSS = `
.rms-dlg{border:1px solid var(--line,#8886);border-radius:16px;background:var(--card,#fff);color:var(--fg,#1c1c1e);padding:18px;width:min(92vw,420px);max-height:90vh;overflow:auto;font:15px/1.4 system-ui,-apple-system,sans-serif}
.rms-dlg::backdrop{background:rgba(0,0,0,.45)}
.rms-dlg h3{margin:0 0 6px;font-size:18px}
.rms-dlg p{margin:6px 0;color:var(--mut,#6b6b70);font-size:14px}
.rms-qr{background:#fff;border-radius:8px;padding:4px;margin:10px auto;width:min(100%,320px)}
.rms-qr svg{display:block;width:100%;height:auto}
.rms-btn{min-height:44px;padding:0 14px;border-radius:10px;border:1px solid var(--line,#8886);background:transparent;color:inherit;font:inherit;font-size:15px;cursor:pointer}
.rms-btn.pri{background:var(--acc,#2457d6);border-color:var(--acc,#2457d6);color:#fff}
.rms-btn[disabled]{opacity:.55;cursor:default}
.rms-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.rms-link{width:100%;box-sizing:border-box;font:12px monospace;padding:8px;border-radius:8px;border:1px solid var(--line,#8886);background:transparent;color:inherit}
.rms-backup{margin-top:10px;font-size:13px;color:var(--mut,#6b6b70)}
.rms-backup summary{min-height:44px;display:flex;align-items:center;cursor:pointer}
.rms-parsed{margin-top:10px}
.rms-parsed .rms-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;font-size:14px}
.rms-row{border-top:1px solid var(--line,#8884);padding:10px 0;display:grid;gap:4px}
.rms-row input{width:100%;box-sizing:border-box;min-height:40px;font:inherit;font-size:16px;padding:6px 8px;border-radius:8px;border:1px solid var(--line,#8886);background:transparent;color:inherit}
.rms-row .ctx{font-size:13px;color:var(--mut,#6b6b70);overflow-wrap:anywhere}
.rms-row .host{font-size:12px;color:var(--mut,#6b6b70);overflow-wrap:anywhere}
.rms-row .rms-btn{justify-self:start}
.rms-ops{margin:8px 0;padding-left:18px;font-size:14px}
.rms-ops li{overflow-wrap:anywhere}
`;
let styled = false;
const style = () => { if (styled) return; styled = true; const s = document.createElement("style"); s.textContent = CSS; document.head.append(s); };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); kids.flat().forEach(k => e.append(k)); return e; };
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

export const EXPLAIN = "Your progress lives in this browser. The link carries it: open it on another device to carry on there, or bookmark it as a backup.";
export const progressUrl = RM => location.href.split("#")[0] + RM.syncLink();

export async function copyLink(RM, toast) {
  const url = progressUrl(RM);
  try { await navigator.clipboard.writeText(url); toast("Link copied. It carries your progress."); }
  catch { prompt("Copy your link (it carries your progress):", url); }
}

function modal(...kids) {
  style();
  const d = el("dialog", { className: "rms-dlg" }, ...kids);
  d.addEventListener("close", () => d.remove());
  d.addEventListener("click", e => { if (e.target === d) d.close(); });
  document.body.append(d); d.showModal(); return d;
}

/** "Send to my phone": a QR code of the current progress link, made right here in the page. */
export function showQR(RM, toast) {
  const url = progressUrl(RM);
  let svg = "", err = "";
  try { svg = qrSvg(url); } catch { err = "Your progress is too big for a QR code. Use Copy my link instead."; }
  const box = el("div", { className: "rms-qr" }); if (svg) box.innerHTML = svg;
  const input = el("input", { className: "rms-link", readOnly: true, value: url, "aria-label": "Your progress link" });
  input.onfocus = () => input.select();
  const close = el("button", { className: "rms-btn pri", textContent: "Done", type: "button" });
  const copy = el("button", { className: "rms-btn", textContent: "Copy my link", type: "button", onclick: () => copyLink(RM, toast) });
  const d = modal(el("h3", { textContent: "Send to my phone" }),
    el("p", { textContent: err || "Scan this with your phone's camera. The map opens there with your progress merged in." }),
    err ? "" : box, input, el("div", { className: "rms-acts" }, close, copy));
  close.onclick = () => d.close();
  return d;
}

/** A small "Backup file" control, tucked away. */
export function backupControls(RM, toast) {
  style();
  const file = el("input", { type: "file", accept: "application/json,.json", hidden: true });
  file.onchange = async () => { const f = file.files[0]; if (!f) return; const n = RM.importFile(await f.text()); toast(n ? `Restored ${n}` : "Nothing new in that file"); file.value = ""; };
  const dl = el("button", { className: "rms-btn", type: "button", textContent: "Download backup file", onclick: () => {
    const a = el("a", { href: URL.createObjectURL(RM.exportFile()), download: "reading-map-progress.json" }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); } });
  const up = el("button", { className: "rms-btn", type: "button", textContent: "Restore from file", onclick: () => file.click() });
  return el("details", { className: "rms-backup" }, el("summary", { textContent: "Backup file" }),
    el("p", { textContent: "The same progress as a file, for the rare case you want one. Restoring merges; it never erases." }),
    el("div", { className: "rms-acts" }, dl, up), file);
}

/** Show what was found in pasted text: one row per link with an editable title and an Add button. */
export function renderParsed(RM, box, text, { toast, onJump, onAdded } = {}) {
  style(); box.replaceChildren(); box.classList.add("rms-parsed");
  if (!String(text || "").trim()) return [];
  const found = RM.parseLinks(text);
  if (!found.length) { box.append(el("p", { className: "rms-note", textContent: "No links found in that text." })); return found; }
  const fresh = found.filter(f => !f.onMap && !f.alreadyAdded);
  const rows = [];
  const addBtn = el("button", { className: "rms-btn pri", type: "button", textContent: `Add all (${fresh.length})` });
  const refresh = () => { const n = rows.filter(r => r.todo && !r.done).length; addBtn.textContent = `Add all (${n})`; addBtn.disabled = !n; };
  box.append(el("div", { className: "rms-head" }, el("span", { textContent: `${found.length} link${found.length === 1 ? "" : "s"} found` }), addBtn));
  for (const f of found) {
    const row = { f, todo: !f.onMap && !f.alreadyAdded, done: false };
    const title = el("input", { value: f.title, "aria-label": "Title", maxLength: 200 });
    const btn = el("button", { className: "rms-btn" + (row.todo ? " pri" : ""), type: "button" });
    row.add = () => { if (row.done) return false; try { RM.addLink({ url: f.url, title: title.value.trim() || f.title, why: f.context && f.context !== title.value ? f.context : undefined }); row.done = true; btn.textContent = "Added"; btn.disabled = true; title.disabled = true; refresh(); onAdded?.(f); return true; } catch { toast?.("That link could not be added"); return false; } };
    if (f.onMap) { btn.textContent = "On the map already"; btn.onclick = () => onJump?.(f.onMap); title.disabled = true; }
    else if (f.alreadyAdded) { btn.textContent = "Added already"; btn.disabled = true; title.disabled = true; }
    else { btn.textContent = "Add"; btn.onclick = row.add; }
    box.append(el("div", { className: "rms-row" }, title, f.context && f.context !== f.title ? el("div", { className: "ctx", textContent: f.context }) : "", el("div", { className: "host", textContent: f.url.replace(/^https?:\/\//, "") }), btn));
    rows.push(row);
  }
  addBtn.onclick = () => { let n = 0; rows.forEach(r => { if (r.todo && r.add()) n++; }); toast?.(n ? `Added ${n}` : "Nothing new to add"); };
  refresh();
  return found;
}

/** Agent action links (#do=): ask before applying anything, because a link can come from anyone. */
export function confirmOps(RM, pending, { toast, onFocus } = {}) {
  const adds = pending.ops.filter(o => o.add).map(o => o.add);
  const list = adds.length ? el("ul", { className: "rms-ops" }, adds.slice(0, 8).map(a => el("li", { textContent: `${a.title || hostOf(a.url)} (${hostOf(a.url)})` })), adds.length > 8 ? el("li", { textContent: `and ${adds.length - 8} more` }) : "") : "";
  const notes = pending.notes.map(n => el("p", { textContent: "Note from the agent: " + n }));
  const ok = el("button", { className: "rms-btn pri", type: "button", textContent: "Apply" });
  const no = el("button", { className: "rms-btn", type: "button", textContent: "Not now" });
  const d = modal(el("h3", { textContent: "An agent suggests changes" }),
    el("p", { textContent: `An agent wants to: ${pending.text || "do nothing I can apply"}. Apply?` }), list, ...notes,
    pending.ignored ? el("p", { textContent: `${pending.ignored} part${pending.ignored === 1 ? "" : "s"} of the link were not understood and will be skipped.` }) : "",
    el("div", { className: "rms-acts" }, ok, no));
  ok.onclick = () => { const res = RM.applyOps(pending.ops); RM.clearPending(); d.close(); toast?.(res.summary.charAt(0).toUpperCase() + res.summary.slice(1) + (res.notes.length ? ". " + res.notes[0] : "")); if (res.focus) onFocus?.(res.focus); };
  no.onclick = () => { RM.clearPending(); d.close(); };
  d.addEventListener("cancel", () => RM.clearPending());
  return d;
}

/** Call once after loadMap: merges a progress link, keeps the URL up to date, and asks about an agent action link. */
export function initSharing(RM, { toast, onFocus } = {}) {
  const take = first => {
    const n = RM.takeHash();
    if (n !== null && n > 0) toast?.(`Merged ${n} from the link`);
    const p = RM.pendingOps();
    if (p) { if (p.ops.length) confirmOps(RM, p, { toast, onFocus }); else { RM.clearPending(); toast?.("That action link had nothing I could apply."); } }
    return n;
  };
  const n = take(true);
  RM.keepHash();
  addEventListener("hashchange", () => take(false));
  return n;
}
