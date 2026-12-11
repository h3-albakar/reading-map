// Tests for sync on the site: the code generator, merging a pulled copy, and two devices syncing through a fake service.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const mem = {};
globalThis.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
globalThis.location = { hostname: "example.org", search: "" };
const { loadMap } = await import("../core.js");
const { WORDS } = await import("../sync-words.js");
const { makeCode, tidyCode, isCode } = await import("../sync-code.js");
const { planPull, makeDoc } = await import("../sync-doc.js");
const { syncRound, newMemory } = await import("../sync-client.js");
const MAP = JSON.parse(readFileSync(new URL("../map.json", import.meta.url), "utf8"));
const [r1, r2] = MAP.items.filter(i => i.role === "stop" && i.url);

// A fake sync service: one stored document per code, like the Worker's GET/PUT.
const server = new Map();
globalThis.fetch = async (url, opts = {}) => {
  const code = url.split("/sync/")[1];
  if ((opts.method || "GET") === "PUT") { server.set(code, opts.body); return { ok: true, status: 200 }; }
  if (!server.has(code)) return { ok: false, status: 404 };
  return { ok: true, status: 200, json: async () => JSON.parse(server.get(code)) };
};

test("codes: 4 list words and 2 digits, about 48 bits, tidy and check", () => {
  assert.equal(new Set(WORDS).size, 1295);
  assert.ok(WORDS.every(w => /^[a-z]{3,5}$/.test(w)));
  assert.ok(Math.log2(WORDS.length ** 4 * 100) > 45);
  const codes = new Set();
  for (let i = 0; i < 200; i++) {
    const c = makeCode();
    assert.match(c, /^([a-z]+-){4}[0-9]{2}$/);
    assert.ok(isCode(c));
    codes.add(c);
  }
  assert.equal(codes.size, 200);
  assert.equal(tidyCode("  Acorn Tiger_flask--pond 42 "), "acorn-tiger-flask-pond-42");
  assert.ok(!isCode("acorn-tiger-flask-zzzzz-42"));
  assert.ok(!isCode("acorn-tiger-flask-42"));
});

test("planPull: done marks are a union; an un-tick beats an older tick; a newer tick beats an un-tick", () => {
  const remote = { done: { a: 100, b: 100, c: 300 }, undone: { d: 500 } };
  const plan = planPull({ d: 400, e: 50 }, remote, { c: 200, b: 200 });
  assert.deepEqual(plan.mergeIn.done, { a: 100, c: 300 });
  assert.deepEqual(plan.untick, ["d"]);
  assert.deepEqual(plan.undone, { b: 200, d: 500 });
});

test("makeDoc keeps only progress fields", async () => {
  const RM = await loadMap(MAP);
  RM.addLink({ url: "https://x.example/a", title: "A" });
  const doc = makeDoc(RM.state(), {}, null, 7);
  assert.deepEqual(Object.keys(doc).sort(), ["active", "added", "at", "done", "paths", "skipped", "undone", "v"]);
  assert.deepEqual(Object.keys(doc.added[0]).sort(), ["added_at", "id", "road", "title", "url", "why"]);
  assert.equal(doc.active, null);   // no active path: null, never missing (the service refuses a gap)
});

test("two devices: a tick and an un-tick travel both ways", async () => {
  for (const k in mem) delete mem[k];
  const phone = await loadMap(MAP), laptop = await loadMap(MAP);
  const pm = newMemory("acorn-tiger-flask-pond-42"), lm = { ...newMemory(pm.code), dirty: false };
  phone.tick(r1.id);
  await syncRound(phone, pm);
  const got = await syncRound(laptop, lm);
  assert.ok(laptop.isDone(r1.id));
  assert.equal(got.changed, 1);

  laptop.tick(r1.id, false);
  laptop.tick(r2.id);
  lm.dirty = true;
  await syncRound(laptop, lm);
  await syncRound(phone, pm);
  assert.ok(!phone.isDone(r1.id));
  assert.ok(phone.isDone(r2.id));
});

test("a focus saved elsewhere is handed to the page once", async () => {
  const code = "acorn-tiger-flask-pond-43";
  const saved = makeDoc({ done: {}, skipped: {}, added: [], paths: [], active: null }, {}, { roads: [r1.road], at: 10 });
  server.set(code, JSON.stringify(saved));
  const RM = await loadMap(MAP), memory = { ...newMemory(code), dirty: false };
  assert.deepEqual((await syncRound(RM, memory)).focus, { roads: [r1.road], at: 10 });
  assert.equal((await syncRound(RM, memory)).focus, null);
});
