// Tests for "goes with": helpful ideas and side reads sit beside a stop as options and never gate it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const mem = {};
globalThis.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
const { loadMap } = await import("../core.js");
const read = f => JSON.parse(readFileSync(new URL("../" + f, import.meta.url), "utf8"));
const MAP = read("map.json");
const fresh = async () => { for (const k in mem) delete mem[k]; return loadMap(MAP, { builds: read("builds.json") }); };
const ids = list => list.map(g => g.item.id);

test("a stop lists its side reads as goes-with, marked as side reads", async () => {
  const RM = await fresh(), stop = RM.data.byId["tds-finetune-guide"];
  const gw = RM.goesWith(stop, 10);
  assert.ok(ids(gw).includes("lora-paper"));
  assert.equal(gw.find(g => g.item.id === "lora-paper").why, "side read");
});

test("side reads never gate a stop: no stop needs an idea only a side read teaches", () => {
  const teachers = {};
  for (const it of MAP.items) if (it.role !== "extra") for (const c of it.covers) (teachers[c] ??= []).push(it.role);
  for (const it of MAP.items.filter(x => x.role === "stop")) {
    for (const c of it.needs.filter(x => !it.covers.includes(x))) {
      const roles = teachers[MAP.idea_aliases[c] || c] || [];
      assert.ok(!roles.length || roles.includes("stop"), `${it.id} needs ${c}, taught only by side or deep reads`);
    }
  }
});

test("helpful ideas show as goes-with, and do not change the read's status", async () => {
  const RM = await fresh(), mg = RM.data.byId["x-karpathy-micrograd"];
  assert.equal(RM.status(mg), "ready");
  assert.ok(RM.goesWith(mg).some(g => g.why === "helps: " + RM.data.ideaName("derivative")));
});

test("done reads drop out of goes-with", async () => {
  const RM = await fresh(), stop = RM.data.byId["tds-finetune-guide"];
  RM.tick("lora-paper");
  assert.ok(!ids(RM.goesWith(stop, 10)).includes("lora-paper"));
});
