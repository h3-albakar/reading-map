// road-card.js: the list of a road's main reads on its card.
// Each main read of the road, no set order, with a tick when done. Tapping one opens it.
export function roadReads(D, road) {
  return D.items.filter(i => i.road === road.id && (road.id === "mine" || i.role === "stop"));
}

export function roadStepsHTML(RM, D, road, { esc, trunc }) {
  const its = roadReads(D, road);
  if (!its.length) return "";
  const row = it => {
    const done = RM.isDone(it.id);
    return `<li class="${done ? "done" : ""}"><button data-act="fly" data-id="${esc(it.id)}">`
      + `${esc(trunc(it.title, 44))}</button></li>`;
  };
  const head = '<p class="by gw-head">Reads here:</p>';
  return `${head}<ul class="steps">${its.map(row).join("")}</ul>`;
}
