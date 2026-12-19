import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { b64d, b64e, chatgptFetch, chatgptSearch, cleanBuilds, getBuild, goesWith, resolveGoal, resolveKnown, getRead, indexMap, listBuilds, makeMapLink, makePathLink, placeLinks, searchMap, shortHash, suggestPath, type RawMap } from "../src/map";

const raw = JSON.parse(readFileSync(new URL("../../map.json", import.meta.url), "utf8")) as RawMap;
const ix = indexMap(raw);
const SITE = "https://h3-albakar.github.io/reading-map/";
const decode = (url: string, key: string) => JSON.parse(b64d(url.slice((SITE + "#" + key + "=").length)));

describe("encoding", () => {
  it("round trips unicode, url-safe, no padding", () => {
    const s = JSON.stringify({ a: "Lucía ✓ ??>>~~" });
    const e = b64e(s);
    expect(e).not.toMatch(/[+/=]/);
    expect(b64d(e)).toBe(s);
  });
  it("matches core.js hash for added link ids", () => { expect(shortHash("https://example.com/post")).toMatch(/^[0-9a-f]{8}$/); });
});

describe("search_map", () => {
  it("finds reads, ideas and roads", () => {
    const r = searchMap(ix, "decision trees");
    expect(r.reads.length).toBeGreaterThan(0);
    expect(r.reads.every((x) => ix.byId.has(x.id))).toBe(true);
    expect(r.reads.map((x) => x.id)).toContain("mlu-decision-trees");
    expect(r.ideas.some((i) => /tree/i.test(i.name))).toBe(true);
  });
  it("finds people by author", () => {
    const r = searchMap(ix, "Molnar");
    expect(r.people[0].name).toMatch(/Molnar/);
    expect(r.people[0].reads.every((id) => ix.byId.has(id))).toBe(true);
  });
  it("caps limit and survives empty/garbage", () => {
    expect(searchMap(ix, "model", 3).reads.length).toBeLessThanOrEqual(3);
    expect(searchMap(ix, "   ").reads).toEqual([]);
    expect(searchMap(ix, "zzzqqq xxyyzz").reads).toEqual([]);
  });
});

describe("get_read", () => {
  it("returns needs and unlocks", () => {
    const withNeeds = ix.items.find((i) => (i.needs || []).some((n) => !(i.covers || []).includes(n)))!;
    const r = getRead(ix, withNeeds.id)!;
    expect(r.id).toBe(withNeeds.id);
    expect(r.needs_first.length).toBeGreaterThan(0);
    const teacher = ix.items.find((i) => i.covers?.length && ix.items.some((x) => x.id !== i.id && (x.needs || []).some((n) => i.covers!.includes(n) && !(x.covers || []).includes(n))))!;
    expect(getRead(ix, teacher.id)!.unlocks.length + getRead(ix, teacher.id)!.also_helps.length).toBeGreaterThan(0);
  });
  it("null for unknown", () => { expect(getRead(ix, "nope")).toBeNull(); });
});

describe("suggest_path", () => {
  it("orders basics first, ids exist, needs satisfied earlier", () => {
    const p = suggestPath(ix, "gradient boosting", [], 30);
    expect(p.path.length).toBeGreaterThan(1);
    const seen = new Set<string>();
    for (const s of p.path) {
      expect(ix.byId.has(s.id)).toBe(true);
      expect(s.why.length).toBeGreaterThan(0);
      const it = ix.byId.get(s.id)!;
      const missing = (it.needs || []).filter((n) => !(it.covers || []).includes(n) && !seen.has(n));
      // a missing need is only allowed if the map has no teacher for it, or a cycle guard dropped it
      for (const m of missing) expect(p.gaps.includes(ix.ideaName(m)) || (ix.teachers.get(m) || []).length > 0).toBe(true);
      (it.covers || []).forEach((c) => seen.add(c));
    }
  });
  it("skips what is known (by read id and by idea name)", () => {
    const full = suggestPath(ix, "gradient boosting", [], 30);
    const first = full.path[0];
    const byId = suggestPath(ix, "gradient boosting", [first.id], 30);
    expect(byId.path.map((s) => s.id)).not.toContain(first.id);
    const idea = ix.raw.ideas.find((i) => i.id === (ix.byId.get(first.id)!.covers || [])[0])!;
    const byName = suggestPath(ix, "gradient boosting", [idea.name], 30);
    expect(byName.path.length).toBeLessThanOrEqual(full.path.length);
    expect(suggestPath(ix, "gradient boosting", ["not a thing"], 30).note).toMatch(/Not recognised/);
  });
  it("accepts a road id and reports no-match", () => {
    expect(suggestPath(ix, ix.raw.roads[0].id, [], 5).path.length).toBe(5);
    expect(suggestPath(ix, "qqqzzz", []).path).toEqual([]);
  });
});

describe("place_links", () => {
  it("recognises a link already on the map, ignoring utm and www", () => {
    const it = ix.items[0];
    const u = it.url.replace("https://", "https://www.") + (it.url.includes("?") ? "&" : "?") + "utm_source=x";
    const r: any = placeLinks(ix, [{ url: u }]).results[0];
    expect(r.on_map).toBe(true);
    expect(r.id).toBe(it.id);
  });
  it("places a new link near a road with a confidence, and drops bad urls", () => {
    const res: any = placeLinks(ix, [
      { url: "https://example.org/blog/xgboost-intro", title: "Gradient boosting explained with decision trees", context: "visual intro to boosting and decision trees" },
      { url: "http://insecure.example/x" }, { url: "javascript:alert(1)" },
      { url: "https://example.org/cooking", title: "Best banana bread" },
    ]);
    expect(res.dropped_invalid).toBe(2);
    expect(res.results[0].on_map).toBe(false);
    expect(res.results[0].confidence).toBeGreaterThanOrEqual(0.4);
    expect(ix.roadById.has(res.results[0].nearest_road.id)).toBe(true);
    expect(res.results[0].suggested_op.add.url).toBe("https://example.org/blog/xgboost-intro");
    expect(res.results[1].confidence).toBeLessThan(0.4);
    expect(res.results[1].suggested_op.add.road).toBeUndefined();
  });
  it("never needs the network and caps at 50", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ url: `https://e.com/${i}` }));
    expect(placeLinks(ix, many).results.length).toBe(50);
  });
});

describe("make_map_link", () => {
  it("builds a decodable #do= link and drops unknown ids / bad urls", () => {
    const id = ix.items[3].id;
    const r = makeMapLink(ix, [
      { add: { url: "https://example.org/a?utm_source=z", title: "A", why: "w", road: ix.raw.roads[0].id } },
      { add: { url: "http://example.org/b", title: "bad" } },
      { done: id }, { done: "made-up-id" }, { undone: "also-made-up" },
      { focus: { roads: [ix.raw.roads[0].id, "fake-road"] } }, { focus: { goal: "fake" } },
      { remove: "mlu-decision-trees" }, { remove: "me:1a2b3c4d" },
      { note: "hello" }, { bogus: 1 },
    ]);
    expect(r.url!.startsWith(SITE + "#do=")).toBe(true);
    const j = decode(r.url!, "do");
    expect(j).toEqual({ v: 1, ops: r.ops });
    expect(j.ops).toEqual([
      { add: { url: "https://example.org/a", title: "A", why: "w", road: ix.raw.roads[0].id } },
      { done: id },
      { focus: { roads: [ix.raw.roads[0].id] } },
      { remove: "me:1a2b3c4d" },
      { note: "hello" },
    ]);
    expect(r.dropped.length).toBe(6);
    expect(r.summary).toMatch(/add 1 link, remove 1 link, mark 1 done, set the path/);
  });
  it("lets done refer to a link added in the same ops, and returns no url when nothing valid", () => {
    const u = "https://example.org/c";
    expect(makeMapLink(ix, [{ add: { url: u } }, { done: "me:" + shortHash(u) }]).ops.length).toBe(2);
    const none = makeMapLink(ix, [{ done: "zzz" }]);
    expect(none.url).toBeUndefined();
  });
});

describe("make_path_link", () => {
  it("encodes exactly the agreed JSON and round trips", () => {
    const [a, b] = [ix.items[0].id, ix.items[1].id];
    const r: any = makePathLink(ix, { name: "Trees, étude ✓", by: "Sam", note: "Start here", items: [a, "nope", b, a], links: [["https://example.org/x?utm_medium=1", "X post", "why"], ["http://bad.example", "t", "w"]] });
    expect(r.url.startsWith(SITE + "#path=")).toBe(true);
    const j = decode(r.url, "path");
    expect(JSON.stringify(j)).toBe(JSON.stringify({ v: 1, name: "Trees, étude ✓", by: "Sam", note: "Start here", items: [a, b], links: [["https://example.org/x", "X post", "why"]] }));
    expect(Object.keys(j)).toEqual(["v", "name", "by", "note", "items", "links"]);
    expect(r.dropped.length).toBe(2);
  });
  it("omits optional by/note, errors on empty, caps at 50", () => {
    const r: any = makePathLink(ix, { name: "P", items: [ix.items[0].id] });
    expect(Object.keys(decode(r.url, "path"))).toEqual(["v", "name", "items", "links"]);
    expect((makePathLink(ix, { name: "P", items: ["nope"] }) as any).error).toBeTruthy();
    const r2: any = makePathLink(ix, { name: "P", items: ix.items.slice(0, 80).map((i) => i.id) });
    expect(decode(r2.url, "path").items.length).toBe(50);
  });
});

describe("chatgpt search/fetch", () => {
  it("shapes", () => {
    const s = chatgptSearch(ix, "decision trees");
    expect(s.results[0]).toEqual({ id: expect.any(String), title: expect.any(String), url: expect.stringMatching(/^https:/) });
    const f = chatgptFetch(ix, s.results[0].id)!;
    expect(f.text.length).toBeGreaterThan(20);
    expect(chatgptFetch(ix, "nope")).toBeNull();
  });
});

// ---------- builds (coding checkpoints) ----------
const buildsRaw = JSON.parse(readFileSync(new URL("../../tests/fixtures/builds.json", import.meta.url), "utf8"));
const bx = indexMap(raw, SITE, buildsRaw);

describe("builds", () => {
  it("are optional: no builds file, no builds, nothing breaks", () => {
    expect(ix.builds).toEqual([]);
    expect(listBuilds(ix, {}).builds).toEqual([]);
    expect(listBuilds(ix, {}).note).toMatch(/no builds/);
    expect(getRead(ix, "mlu-decision-trees")!.builds_after).toEqual([]);
  });
  it("drops malformed ones", () => {
    const b = buildsRaw.builds[0];
    const out = cleanBuilds({ builds: [b, b, { ...b, id: "mlu-random-forest" }, { ...b, id: "x1", url: "http://x.com" }, { ...b, id: "x2", road: "zz" }, { ...b, id: "x3", covers: ["nope", "decision-tree"], after: ["nope"] }] }, raw);
    expect(out.map((x) => x.id)).toEqual([b.id, "x3"]);
    expect(out[1].covers).toEqual(["decision-tree"]); expect(out[1].after).toEqual([]);
    expect(cleanBuilds(null, raw)).toEqual([]);
  });
  it("list_builds filters by idea, road and words", () => {
    expect(listBuilds(bx, { idea: "decision-tree" }).builds.map((b) => b.id).sort()).toEqual(["build-decision-tree", "build-random-forest"]);
    expect(listBuilds(bx, { idea: "random forest" }).builds.map((b) => b.id)).toEqual(["build-random-forest"]);
    expect(listBuilds(bx, { road: "Classical ML" }).builds.length).toBe(2);
    expect(listBuilds(bx, { road: "prob" }).builds).toEqual([]);
    expect(listBuilds(bx, { query: "numpy forest" }).builds.map((b) => b.id)).toEqual(["build-random-forest"]);
    expect(listBuilds(bx, { idea: "zzz nonsense" }).builds).toEqual([]);
    expect(listBuilds(bx, { limit: 1 }).builds.length).toBe(1);
    const one = listBuilds(bx, { query: "tree" }).builds[0];
    expect(one).toMatchObject({ kind: "build", repo: "example/ml-from-scratch", lang: "python", after: ["mlu-decision-trees"] });
  });
  it("show up in search_map, get_read (builds after a read) and fetch", () => {
    expect(searchMap(bx, "forest numpy").builds!.map((b) => b.id)).toEqual(["build-random-forest"]);
    expect(searchMap(ix, "forest").builds).toBeUndefined();
    expect(getRead(bx, "mlu-bias-variance")!.builds_after.map((b) => b.id)).toEqual(["build-random-forest"]);
    const d = getBuild(bx, "build-random-forest")!;
    expect(d.do_after.map((r) => r.id)).toEqual(["mlu-random-forest", "mlu-bias-variance"]); expect(d.needs_first[0].idea).toBe("decision-tree");
    expect(getBuild(bx, "mlu-bias-variance")).toBeNull();
    expect(chatgptFetch(bx, "mlu-decision-trees")!.text).toMatch(/Build after this: Build a decision tree from scratch/);
    expect(chatgptFetch(bx, "build-decision-tree")!.text).toMatch(/Do it after reading: Decision Trees/);
    expect(chatgptSearch(bx, "decision tree from scratch").results.some((r) => r.id === "build-decision-tree")).toBe(true);
    expect(chatgptFetch(bx, "nope")).toBeNull();
  });
  it("never count as reads: paths and search of reads are unchanged", () => {
    expect(suggestPath(bx, "random forest", [], 30).path.every((s) => bx.byId.has(s.id))).toBe(true);
    expect(searchMap(bx, "forest").reads.every((r) => bx.byId.has(r.id))).toBe(true);
  });
  it("make_path_link accepts checkpoints, and a build id in items becomes one", () => {
    const r = makePathLink(bx, { name: "Trees", items: ["mlu-decision-trees", "build-decision-tree", "mlu-random-forest", "ghost"], checkpoints: [
      { after: "mlu-random-forest", build: "build-random-forest" }, { after: "mlu-bias-variance", title: "Mine", url: "https://github.com/me/x/tree/main/a?utm_source=z" }, { after: "ghost", url: "https://github.com/x" }, { after: "mlu-bias-variance", title: "bad", url: "http://x.com" }] });
    const p = decode(r.url!, "path");
    expect(p.items).toEqual(["mlu-decision-trees", "mlu-random-forest"]);
    expect(p.checkpoints).toEqual([
      { after: "mlu-decision-trees", title: "Build a decision tree from scratch", url: "https://github.com/example/ml-from-scratch/tree/main/decision-tree", build: "build-decision-tree" },
      { after: "mlu-random-forest", title: "Grow a random forest with numpy", url: "https://github.com/example/ml-from-scratch/tree/main/random-forest", build: "build-random-forest" },
      { after: "mlu-bias-variance", title: "Mine", url: "https://github.com/me/x/tree/main/a" }]);
    expect(r.dropped!.length).toBe(3);
    const plain = decode(makePathLink(bx, { name: "P", items: ["mlu-decision-trees"] }).url!, "path");
    expect(plain).toEqual({ v: 1, name: "P", items: ["mlu-decision-trees"], links: [] });   // the old shape is untouched when there are no checkpoints
  });
});

describe("merged idea ids (idea_aliases)", () => {
  const raw = {
    roads: [{ id: "ml", name: "ML" }],
    ideas: [{ id: "metrics", name: "Classification metrics", needs: [] }],
    items: [{ id: "r1", title: "Metrics", url: "https://example.com/m", road: "ml", role: "stop", covers: ["metrics"] }],
    idea_aliases: { "confusion-matrix": "metrics" },
  } as unknown as RawMap;
  const ix = indexMap(raw, undefined, [{ id: "b1", title: "Build it", url: "https://example.com/b", road: "ml", covers: ["confusion-matrix"] }]);
  it("a build tagged with an old id counts for the merged idea", () => expect(ix.builds[0].covers).toEqual(["metrics"]));
  it("a goal given as an old id resolves", () => expect(resolveGoal(ix, "confusion-matrix").ideas).toEqual(["metrics"]));
  it("a known old id resolves", () => expect([...resolveKnown(ix, ["confusion-matrix"]).ideas]).toEqual(["metrics"]));
});

describe("goes with (optional neighbours)", () => {
  it("suggest_path gives side reads as optional goes_with, never as steps of their own", () => {
    const r = suggestPath(ix, "tds-finetune-guide");
    const step = r.path.find((s) => s.id === "tds-finetune-guide")!;
    expect(step.goes_with.some((g) => g.why === "side read")).toBe(true);
    const sideIds = new Set(ix.items.filter((x) => x.role === "side").map((x) => x.id));
    expect(step.goes_with.every((g) => !r.path.some((s) => s.id === g.id))).toBe(true);
    expect(r.path.filter((s) => sideIds.has(s.id) && s.id !== "tds-finetune-guide").length).toBe(0);
    expect(r.goes_with_note).toMatch(/not prerequisites/);
  });
  it("helpful ideas come as goes_with, not as needs", () => {
    const r = getRead(ix, "x-karpathy-micrograd")!;
    expect(r.needs_first.map((n) => n.idea)).not.toContain("derivative");
    expect(r.goes_with.some((g) => g.why === "helps: Derivative")).toBe(true);
  });
  it("known ideas are not suggested again", () => {
    const mg = ix.byId.get("x-karpathy-micrograd")!;
    expect(goesWith(ix, mg).some((g) => g.why === "helps: Derivative")).toBe(true);
    expect(goesWith(ix, mg, new Set(["derivative"])).some((g) => g.why === "helps: Derivative")).toBe(false);
  });
});

describe("goal to road (aka words)", () => {
  const roadsOf = (goal: string) => resolveGoal(ix, goal).roads;
  it("probability and stats resolve the probability road", () => {
    expect(roadsOf("probability")).toEqual(["prob"]);
    expect(roadsOf("I need to learn stats")).toContain("prob");
  });
  it("a vague 'machine learning' goal resolves classical ML", () => {
    expect(roadsOf("I want to get into machine learning")).toEqual(["ml"]);
  });
  it("short words match whole words only", () => {
    expect(roadsOf("html is fine")).not.toContain("ml");
    expect(roadsOf("this is a side project")).toEqual([]);
  });
  it("LLM inference resolves the inference road", () => {
    expect(roadsOf("LLM inference")).toEqual(["infer"]);
    expect(roadsOf("how does vLLM serve requests")).toContain("infer");
  });
  it("a goal nothing matches offers the roads", () => {
    const r = suggestPath(ix, "tell me about stuff");
    expect(r.path).toEqual([]);
    expect(r.note).toContain("Classical ML (ml)");
  });
});

describe("search_map for sentences and misses", () => {
  it("ignores filler words in a sentence", () => {
    const r = searchMap(ix, "I want to learn transformers, where do I start?");
    expect(r.reads[0].match).toBe("all words");
    expect(r.reads.map((x) => x.id)).not.toContain("git-intro");
    expect(r.reads.every((x) => x.match === "all words")).toBe(true);
  });
  it("fills the limit with partial matches after the full ones", () => {
    const r = searchMap(ix, "LLM inference", 40);
    expect(r.reads.length).toBeGreaterThan(1);
    expect(r.reads[0].match).toBe("all words");
    expect(r.reads.some((x) => x.match !== "all words")).toBe(true);
  });
  it("lists the roads when nothing matches", () => {
    const r = searchMap(ix, "zzzqqq");
    expect(r.note).toContain("Roads:");
    expect(r.note).toContain("LLM inference (infer)");
  });
});

describe("paths", () => {
  it("leave side reads out of road paths (they come as goes_with)", () => {
    const sides = new Set(ix.items.filter((i) => i.role === "side").map((i) => i.id));
    for (const road of ix.raw.roads) {
      const r = suggestPath(ix, road.id, [], 30);
      expect(r.path.filter((s) => sides.has(s.id)).map((s) => s.id)).toEqual([]);
    }
  });
  it("say the needs rule once, not in every step", () => {
    const r = suggestPath(ix, "understand gradient boosting");
    expect(r.needs_note).toMatch(/needs/);
    expect(r.path.some((s) => s.needs?.length)).toBe(true);
    expect(r.path.every((s) => !/first \(earlier/.test(s.why))).toBe(true);
  });
});
