import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const mem = {};
globalThis.localStorage = {
  getItem: k => (k in mem ? mem[k] : null),
  setItem: (k, v) => { mem[k] = String(v); },
  removeItem: k => { delete mem[k]; },
};
const { loadMap } = await import("../core.js");
const { roadReads, roadStepsHTML } = await import("../road-card.js");
const MAP = JSON.parse(readFileSync(new URL("../map.json", import.meta.url), "utf8"));
const fresh = async () => { for (const k in mem) delete mem[k]; return loadMap(MAP); };
const esc = s => String(s);
const trunc = (s, n) => String(s).slice(0, n);

test("a road lists its main reads sorted by order", async () => {
  const RM = await fresh(), road = RM.data.roads[0];
  const ids = roadReads(RM.data, road).map(i => i.id);
  const want = MAP.items.filter(i => i.road === road.id && i.role === "stop").map(i => i.id);
  assert.deepEqual([...ids].sort(), [...want].sort());
  const orders = roadReads(RM.data, road).map(i => i.order ?? 500);
  assert.deepEqual(orders, [...orders].sort((a, b) => a - b));
  assert.ok(ids.length > 0);
});

test("the road card list is numbered, taps open a read, done reads are ticked", async () => {
  const RM = await fresh(), road = RM.data.roads[0];
  const first = roadReads(RM.data, road)[0];
  RM.tick(first.id, true);
  const html = roadStepsHTML(RM, RM.data, road, { esc, trunc });
  assert.ok(html.includes("<ol"));
  assert.ok(html.includes(`data-act="fly" data-id="${first.id}"`));
  assert.ok(html.includes('<li class="done">'));
  assert.equal((html.match(/<li/g) || []).length, roadReads(RM.data, road).length);
});

test("every road has at least one main read, or it is skipped quietly", async () => {
  const RM = await fresh();
  for (const road of RM.data.roads) {
    const html = roadStepsHTML(RM, RM.data, road, { esc, trunc });
    assert.equal(html === "", roadReads(RM.data, road).length === 0);
  }
});
