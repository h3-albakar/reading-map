// ui-el.js: two tiny DOM helpers the sync dialog files share: make an element, make a button.
export function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  for (const k of kids) if (k) e.append(k);
  return e;
}

export function button(text, onclick, primary = false) {
  const className = primary ? "btn pri" : "btn";
  return el("button", { className, type: "button", textContent: text, onclick });
}
