import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const mem = {};
globalThis.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
const { loadMap } = await import("../core.js");
const { validate, validateBuilds } = await import("../validate.mjs");
const read = f => JSON.parse(readFileSync(new URL("../" + f, import.meta.url), "utf8"));
const V2 = read("map.json"), BUILDS = read("builds.json");
const fresh = async (m = V2, builds = BUILDS) => { for (const k in mem) delete mem[k]; return loadMap(m, { builds }); };

const violations = path => {   // reads whose hard needs were not taught earlier in the path
  const taught = new Set(), bad = [];
  for (const r of path) {
    if (r.gap) continue;
    for (const c of r.needs || []) if (!(r.covers || []).includes(c) && !taught.has(c)) bad.push(`${r.id} needs ${c}`);
    (r.covers || []).forEach(c => taught.add(c));
  }
  return bad;
};

test("map (v2) and builds validate", () => {
  assert.deepEqual(validate(V2), []);
  assert.deepEqual(validateBuilds(BUILDS, V2), []);
});

test("every v1 idea id still resolves on v2 (merged ones through aliases)", async () => {
  const RM = await fresh(), v1 = read("map-v1.json");
  for (const i of v1.ideas) assert.ok(RM.data.ideaById[i.id], i.id);
  assert.equal(RM.data.ideaById["clustering-pca"].id, "pca");
  assert.equal(RM.data.ideaName("validation-set"), RM.data.ideaName("train-test-split"));
  assert.deepEqual(RM.focusPath(["validation-set"]).map(x => x.id || x.gap), RM.focusPath(["train-test-split"]).map(x => x.id || x.gap));
});

test("a build that covers a merged idea is read as the kept idea", async () => {
  const RM = await fresh(), b = RM.data.builds.find(x => x.id === "build-pca-step-by-step");
  assert.ok(b.covers.includes("pca") && !b.covers.includes("clustering-pca"));
});

test("an agent focus goal given as an old idea id still works", async () => {
  const RM = await fresh(), res = RM.applyOps([{ focus: { goal: "f1-score" } }]);
  assert.ok(res.focus && res.focus.roads.length);
});

test("helps never gates; helpsFirst suggests it", async () => {
  const m = { schema: "reading-map/1", title: "t", roads: [{ id: "r", name: "R" }],
    ideas: [{ id: "a", name: "A", needs: [] }, { id: "b", name: "B", needs: [], helps: ["a"] }],
    items: [{ id: "ta", title: "teaches a", url: "https://x.org/a", road: "r", role: "stop", order: 1, kind: "article", covers: ["a"], needs: [] },
            { id: "tb", title: "teaches b", url: "https://x.org/b", road: "r", role: "stop", order: 2, kind: "article", covers: ["b"], needs: [] }] };
  assert.deepEqual(validate(m), []);
  const RM = await fresh(m, null), tb = RM.data.byId.tb;
  assert.equal(RM.status(tb), "ready");
  assert.deepEqual(RM.focusPath(["b"]).map(x => x.id), ["tb"]);
  assert.deepEqual(RM.helpsFirst(tb).map(h => [h.idea, h.teacher.id]), [["a", "ta"]]);
  RM.tick("ta");
  assert.deepEqual(RM.helpsFirst(tb), []);
});

test("validate catches a bad alias and a bad helps", () => {
  const m = { schema: "reading-map/1", roads: [], items: [], ideas: [{ id: "a", name: "A", helps: ["zz"] }], idea_aliases: { old: "nope", a: "a" } };
  const errs = validate(m).join("\n");
  assert.match(errs, /alias old: points at unknown idea "nope"/);
  assert.match(errs, /alias a: is also an idea id/);
  assert.match(errs, /helps unknown idea "zz"/);
});

test("v2 focus paths on every road and the five goals have no unmet hard needs", async () => {
  const RM = await fresh();
  const goals = [...V2.roads.map(r => [r.id]), ["gradient-boosting"], ["transformer", "attention"], ["conformal-prediction"], ["fc"], ["containers", "web-frameworks", "model-serving"]];
  for (const g of goals) assert.deepEqual(violations(RM.focusPath(g)), [], g.join(","));
});

test("soft maths: PCA no longer needs vectors, and its path does not ask for them", async () => {
  const pca = V2.ideas.find(i => i.id === "pca");
  assert.ok(!pca.needs.includes("vectors") && pca.helps.includes("vectors"));
  const RM = await fresh(), path = RM.focusPath(["pca"]).filter(x => x.id);
  assert.ok(path.every(r => !(r.covers || []).every(c => c === "vectors")));
  const log = read("tools/map-v2-changes.json").soft_maths;
  assert.deepEqual(log.map(x => x.slice(0, 2)), [["pca", "vectors"], ["x-karpathy-micrograd", "derivative"]]);
  assert.ok(log.every(x => x[2].length > 10));
});
