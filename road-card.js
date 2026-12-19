// road-card.js: the numbered "read in this order" list on a road's card.
// Each main read of the road, sorted by its order, with a tick when done. Tapping one opens it.
export function roadReads(D, road) {
  const main = D.items.filter(i => i.road === road.id && (road.id === "mine" || i.role === "stop"));
  return main.sort((a, b) => (a.order ?? 500) - (b.order ?? 500));
}

export function roadStepsHTML(RM, D, road, { esc, trunc }) {
  const its = roadReads(D, road);
  if (!its.length) return "";
  const row = it => {
    const done = RM.isDone(it.id);
    return `<li class="${done ? "done" : ""}"><button data-act="fly" data-id="${esc(it.id)}">`
      + `${esc(trunc(it.title, 44))}</button></li>`;
  };
  const head = '<p class="by gw-head">Read in this order:</p>';
  return `${head}<ol class="steps">${its.map(row).join("")}</ol>`;
}
