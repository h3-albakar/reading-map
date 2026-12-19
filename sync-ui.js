// sync-ui.js: the Sync dialog behind the header's Sync button. Progress is already saved in this
// browser; the dialog is for carrying it to another device. One main action ("Open on my phone",
// a link that holds the progress, nothing stored on a server), then "More ways": a sync code
// (kept in step automatically) and a backup file.
import { backupControls, copyLink, showQR } from "./share-ui.js";
import { codeSection } from "./sync-ui-code.js";
import { button, el } from "./ui-el.js";

const SAVED = "Progress is saved in this browser automatically. "
  + "You only need this to use the map on another device.";
const PRIVACY = "With sync on, a copy of your progress (reads done, your paths and added links) "
  + "is kept on a Cloudflare server, filed under a scrambled form of your code. "
  + "The code is the only key: anyone who has it can read and change that copy. "
  + "It is removed after 180 days without changes, or straight away with Delete synced copy.";
const LINK_INTRO = "A link that carries your progress. Open it on your phone and it is merged in. "
  + "Nothing is stored on a server.";

// Call with the <dialog> element; prefill = a code that came in a link, shown ready to use.
export function openSync(RM, toast, dialog, prefill = "") {
  const box = dialog.querySelector(".dlg");
  let moreOpen = !!prefill;
  const more = () => {
    const d = el("details", { open: moreOpen, ontoggle: () => { moreOpen = d.open; } },
      el("summary", { textContent: "More ways" }),
      el("h4", { textContent: "Sync code" }),
      ...codeSection(toast, render, prefill),
      el("p", { className: "mut small", textContent: PRIVACY }),
      backupControls(RM, toast));
    return d;
  };
  const render = () => {
    box.replaceChildren(
      el("h3", { textContent: "Sync" }),
      el("p", { className: "mut", textContent: SAVED }),
      el("h4", { textContent: "Open on my phone" }),
      el("p", { className: "mut", textContent: LINK_INTRO }),
      el("div", { className: "acts" },
        button("Open on my phone", () => showQR(RM, toast), true),
        button("Copy my link", () => copyLink(RM, toast))),
      more(),
      el("div", { className: "acts" }, button("Done", () => dialog.close())),
    );
    prefill = "";
  };
  render();
  if (!dialog.open) dialog.showModal();
}
