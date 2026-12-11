import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validate, validateBuilds } from "../validate.mjs";

const mem = {};
globalThis.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
const { loadMap, cleanBuilds } = await import("../core.js");
const MAP = JSON.parse(readFileSync(new URL("../map.json", import.meta.url), "utf8"));
const BUILDS = JSON.parse(readFileSync(new URL("./fixtures/builds.json", import.meta.url), "utf8"));
const fresh = async (builds = BUILDS) => { for (const k in mem) delete mem[k]; return loadMap(MAP, { builds }); };
const decode = h => JSON.parse(Buffer.from(h.replace(/^#path=/, "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));

test("validate accepts the fixture and rejects each kind of mistake", () => {
  assert.deepEqual(validate(MAP), []);
  assert.deepEqual(validateBuilds(BUILDS, MAP), []);
  const bad = (f) => { const b = JSON.parse(JSON.stringify(BUILDS)); f(b); return validateBuilds(b, MAP).join("|"); };
  assert.match(bad(b => { b.version = "x"; }), /version/);
  assert.match(bad(b => { b.builds[1].id = b.builds[0].id; }), /duplicate build id/);
  assert.match(bad(b => { b.builds[0].id = "mlu-random-forest"; }), /clashes with a map item/);
  assert.match(bad(b => { b.builds[0].url = "http://x.com"; }), /https/);
  assert.match(bad(b => { b.builds[0].road = "nope"; }), /unknown road/);
  assert.match(bad(b => { b.builds[0].covers = ["nope"]; }), /unknown idea/);
  assert.match(bad(b => { b.builds[0].after = ["nope"]; }), /unknown item/);
  assert.match(bad(b => { b.builds[0].kind = "article"; }), /kind must be "build"/);
  assert.match(bad(b => { b.builds[0].repo = "nope"; }), /repo/);
});

test("builds join the map as items of kind build, never as reads or teachers", async () => {
  const RM = await fresh(), D = RM.data;
  assert.equal(D.builds.length, 2);
  const b = D.byId["build-random-forest"];
  assert.equal(b.kind, "build"); assert.equal(b.role, "build"); assert.deepEqual(b.after, ["mlu-random-forest", "mlu-bias-variance"]);
  assert.ok(D.items.includes(b));
  assert.notEqual(RM.bestTeacher("random-forest").kind, "build");   // a build covering an idea does not teach it
  assert.ok(RM.data.items.filter(x => (x.covers || []).includes("random-forest")).some(x => x.kind === "build"));
  assert.ok(!RM.focusPath(["ml"]).some(x => x.kind === "build"));
  assert.ok(!RM.nextUp({ n: 500 }).some(x => x.kind === "build"));
  assert.equal(RM.status(D.byId["build-decision-tree"]), "ready");
  assert.equal(RM.status(b), "needs");   // needs decision-tree, which no done read teaches yet
  RM.tick("mlu-decision-trees"); assert.equal(RM.status(b), "ready");
  assert.deepEqual(RM.buildsAfter("mlu-bias-variance").map(x => x.id), ["build-random-forest"]);
});

test("loadMap without builds is the old map; bad builds are dropped", async () => {
  const RM = await fresh(null); assert.equal(RM.data.builds.length, 0);
  const n = (await fresh({ builds: [{ ...BUILDS.builds[0], id: "mlu-random-forest" }, { ...BUILDS.builds[0], url: "http://x" }, { ...BUILDS.builds[0], road: "zz" }, BUILDS.builds[0], BUILDS.builds[0]] })).data.builds.length;
  assert.equal(n, 1);
  assert.equal(cleanBuilds([BUILDS.builds[0]], MAP).length, 1);
  assert.equal(cleanBuilds(null, MAP).length, 0);
});

test("listBuilds filters by idea, road and words", async () => {
  const RM = await fresh();
  assert.deepEqual(RM.listBuilds({ idea: "decision-tree" }).map(b => b.id).sort(), ["build-decision-tree", "build-random-forest"]);
  assert.deepEqual(RM.listBuilds({ idea: "random-forest" }).map(b => b.id), ["build-random-forest"]);
  assert.equal(RM.listBuilds({ road: "prob" }).length, 0);
  assert.deepEqual(RM.listBuilds({ query: "forest numpy" }).map(b => b.id), ["build-random-forest"]);
  assert.equal(RM.listBuilds().length, 2);
  assert.ok(RM.search("forest").some(x => x.id === "build-random-forest"));
});

test("a build in a path is written as a checkpoint after the read before it, and comes back", async () => {
  const RM = await fresh();
  const link = RM.pathLink({ name: "Trees", items: ["mlu-decision-trees", "build-decision-tree", "mlu-random-forest"] });
  const o = decode(link);
  assert.deepEqual(o.items, ["mlu-decision-trees", "mlu-random-forest"]);
  assert.deepEqual(o.checkpoints, [{ after: "mlu-decision-trees", title: "Build a decision tree from scratch", url: "https://github.com/example/ml-from-scratch/tree/main/decision-tree", build: "build-decision-tree" }]);
  const p = RM.parsePath(link); assert.equal(p.count, 3); assert.equal(p.checkpoints.length, 1);
  const saved = RM.addPath(p);
  assert.deepEqual(saved.items, ["mlu-decision-trees", "build-decision-tree", "mlu-random-forest"]);
});

test("own checkpoints: added after a read, ordered in the path, shared, synced and removed", async () => {
  const RM = await fresh();
  const cp = RM.addCheckpoint({ after: "mlu-decision-trees", title: "My tree", url: "https://github.com/me/trees/tree/main/a" });
  assert.equal(cp.kind, "build"); assert.equal(cp.road, "ml"); assert.ok(cp.id.startsWith("me:"));
  assert.ok(!RM.data.roads.some(r => r.id === "mine"));   // a checkpoint is not an unplaced saved link
  assert.ok(!RM.nextUp({ n: 500 }).some(x => x.id === cp.id));
  assert.throws(() => RM.addCheckpoint({ after: "nope", url: "https://x.com/a" })); assert.throws(() => RM.addCheckpoint({ after: "mlu-decision-trees", url: "ftp://x" }));
  const p = RM.paths.create("Mine"); RM.paths.add(p.id, "mlu-decision-trees"); RM.paths.add(p.id, "mlu-random-forest");
  assert.ok(RM.paths.add(p.id, cp.id, "mlu-decision-trees"));
  assert.deepEqual(RM.paths.get(p.id).items, ["mlu-decision-trees", cp.id, "mlu-random-forest"]);
  const link = RM.paths.link(p.id), o = decode(link);
  assert.deepEqual(o.checkpoints, [{ after: "mlu-decision-trees", title: "My tree", url: "https://github.com/me/trees/tree/main/a" }]);
  assert.deepEqual(o.items, ["mlu-decision-trees", "mlu-random-forest"]); assert.deepEqual(o.links, []);
  // another person opens it
  const B = await fresh(); const r = B.addPath(B.parsePath(link));
  assert.equal(r.items.length, 3); assert.equal(B.data.byId[r.items[1]].kind, "build"); assert.deepEqual(B.data.byId[r.items[1]].after, ["mlu-decision-trees"]);
  // sync link keeps it a checkpoint
  const sync = RM.syncLink(), C = await fresh(); assert.ok(C.takeHash(sync) > 0);
  const cp2 = C.data.byId[cp.id]; assert.equal(cp2.kind, "build"); assert.deepEqual(cp2.after, ["mlu-decision-trees"]);
  assert.deepEqual(C.paths.list()[0].items, ["mlu-decision-trees", cp.id, "mlu-random-forest"]);
  RM.removeLink(cp.id); assert.deepEqual(RM.paths.get(p.id).items, ["mlu-decision-trees", "mlu-random-forest"]);
});

test("unknown `after` ids are skipped; several checkpoints after one read keep their order; a repo field survives", async () => {
  const RM = await fresh();
  const wire = { v: 1, name: "R", repo: "me/trees", items: ["mlu-decision-trees", "mlu-random-forest"], links: [], checkpoints: [
    { after: "mlu-decision-trees", title: "one", url: "https://github.com/me/trees/tree/main/1" }, { after: "ghost", title: "x", url: "https://github.com/me/trees/tree/main/x" },
    { after: "mlu-decision-trees", title: "two", url: "https://github.com/me/trees/tree/main/2" }, { after: "mlu-random-forest", title: "bad", url: "javascript:1" }] };
  const p = RM.parsePathObj(wire); assert.equal(p.checkpoints.length, 2); assert.equal(p.repo, "me/trees"); assert.equal(p.count, 4);
  const s = RM.addPath(p), t = s.items.map(i => RM.data.byId[i].title);
  assert.deepEqual(t.slice(1, 3), ["one", "two"]); assert.equal(s.repo, "me/trees");
  assert.equal(RM.parsePathObj({ v: 2, items: ["mlu-decision-trees"] }), null);
  assert.equal(RM.parsePathObj({ items: ["mlu-decision-trees"] }).count, 1);   // a hand-written repo file may omit v
  // #do= path ops carry checkpoints
  const q = RM.parseOps({ v: 1, ops: [{ path: wire }] }); assert.match(q.text, /2 reads and 2 checkpoints/);
});
