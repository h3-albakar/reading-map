// Tests for guards.js (blocked hosts, off-map reads, shared paths) and the preview a shared path opens in.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanBlocked, isBlocked, isOffMap, guardPath, hostOf } from "../guards.js";

const mem = {};
globalThis.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
const { loadMap } = await import("../core.js");
const read = f => JSON.parse(readFileSync(new URL("../" + f, import.meta.url), "utf8"));

test("blocked.json ships with an empty list and a comment", () => {
  const b = read("blocked.json");
  assert.deepEqual(b.blocked, []);
  assert.ok(b.comment.length > 20);
});

test("cleanBlocked keeps strings, lowercases them and drops the scheme and www", () => {
  assert.deepEqual(cleanBlocked({ blocked: ["Bad.example", "https://www.x.org/spam/", 3, "", null] }), ["bad.example", "x.org/spam/"]);
  assert.deepEqual(cleanBlocked(null), []);
  assert.deepEqual(cleanBlocked({ blocked: "bad.example" }), []);
});

test("a host entry blocks the host and its subdomains, not look-alikes", () => {
  const list = cleanBlocked({ blocked: ["bad.example"] });
  assert.ok(isBlocked("https://bad.example/post", list));
  assert.ok(isBlocked("http://www.bad.example", list));
  assert.ok(isBlocked("https://cdn.bad.example/x", list));
  assert.ok(!isBlocked("https://notbad.example/x", list));
  assert.ok(!isBlocked("https://good.example/bad.example", list));
});

test("a prefix entry blocks only URLs under it", () => {
  const list = cleanBlocked({ blocked: ["x.org/spam/"] });
  assert.ok(isBlocked("https://x.org/spam/1", list));
  assert.ok(!isBlocked("https://x.org/good", list));
  assert.ok(!isBlocked("not a url", []));
});

test("hostOf and isOffMap", () => {
  assert.equal(hostOf("https://www.Example.com/a"), "example.com");
  assert.equal(hostOf("nope"), "");
  assert.ok(isOffMap({ id: "me:1234abcd", kind: "saved" }));
  assert.ok(isOffMap({ id: "me:1234abcd", kind: "build" }));
  assert.ok(!isOffMap({ id: "mlu-decision-trees", kind: "visual-essay" }));
});

test("guardPath takes blocked links and checkpoints out and recounts", () => {
  const path = { items: ["a"], links: [["https://bad.example/1", "x", ""], ["https://ok.example/2", "y", ""]], checkpoints: [{ after: "a", url: "https://bad.example/c" }] };
  const g = guardPath(path, ["bad.example"]);
  assert.deepEqual(g.links.map(l => l[0]), ["https://ok.example/2"]);
  assert.equal(g.checkpoints.length, 0);
  assert.equal(g.blocked, 2);
  assert.equal(g.count, 2);
  assert.equal(guardPath(path, []).blocked, 0);
});

test("a shared #path= link is only a preview: nothing is saved until it is followed", async () => {
  for (const k in mem) delete mem[k];
  const RM = await loadMap(read("map.json"), { builds: read("builds.json") });
  const link = RM.pathLink({ name: "Shared", items: ["mlu-decision-trees"], links: [["https://ok.example/post", "A post", ""]] });
  const before = JSON.stringify(RM.state());
  RM.takeHash(link);
  const p = RM.pendingPath();
  assert.equal(p.name, "Shared");
  assert.equal(JSON.stringify(RM.state()), before);
  RM.addPath({ ...p, followed: true });
  assert.equal(RM.paths.list().length, 1);
  assert.equal(RM.state().added.length, 1);
});
