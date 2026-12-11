// sync-ui.js: the Sync dialog behind the header's Sync button. Two ways to carry progress to
// another device:
// "Send to my phone" (a link that holds the progress, nothing stored anywhere) and a sync code
// (kept in step automatically).
import { backupControls, copyLink, showQR } from "./share-ui.js";
import { codeSection } from "./sync-ui-code.js";
import { button, el } from "./ui-el.js";

const PRIVACY = "With sync on, a copy of your progress (reads done, your paths and added links) "
  + "is kept on a Cloudflare server, filed under a scrambled form of your code. "
  + "The code is the only key: anyone who has it can read and change that copy. "
  + "It is removed after 180 days without changes, or straight away with Delete synced copy.";
const LINK_INTRO = "A link that carries your progress. Open it on your phone and it is merged in. "
  + "Nothing is stored anywhere.";

// Call with the <dialog> element; prefill = a code that came in a link, shown ready to use.
export function openSync(RM, toast, dialog, prefill = "") {
  const box = dialog.querySelector(".dlg");
  const render = () => {
    box.replaceChildren(
      el("h3", { textContent: "Sync" }),
      el("h4", { textContent: "Send to my phone (no code)" }),
      el("p", { className: "mut", textContent: LINK_INTRO }),
      el("div", { className: "acts" },
        button("Send to my phone", () => showQR(RM, toast)),
        button("Copy my link", () => copyLink(RM, toast))),
      el("h4", { textContent: "Sync code" }),
      ...codeSection(toast, render, prefill),
      el("p", { className: "mut small", textContent: PRIVACY }),
      backupControls(RM, toast),
      el("div", { className: "acts" }, button("Done", () => dialog.close())),
    );
    prefill = "";
  };
  render();
  if (!dialog.open) dialog.showModal();
}
