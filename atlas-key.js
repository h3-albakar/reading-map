// atlas-key.js: the "Key" button on the map and the small panel that says what each shape means.
// mountKey(container, buttonHost) adds the button to buttonHost and the panel to container.
const ROWS = [
  ["k-dot ready", "Ready: you know what it needs"],
  ["k-dot needs", "Dashed: read other things first"],
  ["k-dot done", "Done (ticked)"],
  ["k-dot sq", "Square: build it yourself"],
  ["k-next", "Play mark: the next read on that road"],
  ["k-line", "Arrow: read the one it points from first"],
];
const CSS = `
.atl .key{position:absolute;right:64px;bottom:10px;z-index:4;width:min(260px,80%);padding:10px 12px;
  background:var(--card,#fff);border:1px solid var(--line,#ddd);border-radius:12px;font-size:13px;
  box-shadow:0 6px 20px #0003}
.atl .key[hidden]{display:none}
.atl .key p{display:flex;align-items:center;gap:10px;margin:6px 0}
.atl .key b{display:block;margin-bottom:4px}
.atl .key i{flex:none;width:18px;height:18px;border:2.5px solid var(--acc,#2f6f5e);
  border-radius:50%;display:inline-block;box-sizing:border-box}
.atl .key i.ready{background:color-mix(in srgb,var(--acc,#2f6f5e) 30%,transparent)}
.atl .key i.needs{border-style:dashed;border-width:2px}
.atl .key i.done{background:var(--acc,#2f6f5e)}
.atl .key i.sq{border-radius:4px}
.atl .key i.k-next{border:0;border-radius:0;width:16px;height:16px;margin-left:1px;
  background:var(--acc,#2f6f5e);clip-path:polygon(15% 5%,95% 50%,15% 95%)}
.atl .key i.k-line{border:0;border-radius:0;height:0;border-top:2px solid var(--mut,#6b6a64);
  margin-top:1px}
`;

export function mountKey(container, buttonHost) {
  if (!document.getElementById("atl-key-css")) {
    const st = document.createElement("style");
    st.id = "atl-key-css"; st.textContent = CSS; document.head.append(st);
  }
  const panel = document.createElement("div");
  panel.className = "key"; panel.hidden = true;
  panel.innerHTML = "<b>Key</b>" + ROWS.map(([c, t]) => `<p><i class="${c}"></i>${t}</p>`).join("");
  const btn = document.createElement("button");
  btn.textContent = "Key"; btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-label", "What the shapes mean");
  btn.onclick = () => {
    panel.hidden = !panel.hidden;
    btn.setAttribute("aria-expanded", String(!panel.hidden));
  };
  buttonHost.prepend(btn);
  container.append(panel);
}
