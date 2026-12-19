import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const mem = {};
globalThis.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
const { loadMap } = await import("../core.js");
const MAP = JSON.parse(readFileSync(new URL("../map.json", import.meta.url), "utf8"));
const fresh = async () => { for (const k in mem) delete mem[k]; return loadMap(MAP); };

test("focusPath('gb') has no prerequisite violations", async () => {
  const RM = await fresh();
  const path = RM.focusPath(["gb"]);
  assert.ok(path.length > 3);
  const taught = new Set(); let bad = 0;
  for (const r of path) {
    if (r.gap) continue;
    for (const c of r.needs || []) if (!(r.covers || []).includes(c) && !taught.has(c)) bad++;
    (r.covers || []).forEach(c => taught.add(c));
  }
  assert.equal(bad, 0);
  assert.deepEqual(RM.pathIds(["gb"]), path.filter(x => x.id).map(x => x.id));
});

test("focusPath terminates on every road", async () => {
  const RM = await fresh();
  for (const r of MAP.roads) RM.focusPath([r.id]);
});

test("nextUp returns added items first, newest first", async () => {
  const RM = await fresh();
  assert.equal(RM.nextUp({ n: 3 }).length, 3);
  const a = RM.addLink({ url: "https://example.com/a", title: "A" });
  await new Promise(r => setTimeout(r, 3));
  const b = RM.addLink({ url: "https://example.com/b", title: "B" });
  const up = RM.nextUp({ n: 4 });
  assert.deepEqual(up.slice(0, 2).map(i => i.id), [b.id, a.id]);
  assert.ok(RM.data.roads.some(r => r.id === "mine"));
  assert.equal(RM.status(a), "ready");
  RM.tick(b.id, true);
  assert.equal(RM.nextUp({ n: 1 })[0].id, a.id);
});

test("addLink dedupes the same url; removeLink removes", async () => {
  const RM = await fresh();
  const a = RM.addLink({ url: "https://example.com/x" }), b = RM.addLink({ url: "https://example.com/x", title: "other" });
  assert.equal(a.id, b.id);
  assert.equal(RM.state().added.length, 1);
  assert.match(a.id, /^me:[0-9a-f]{8}$/);
  assert.throws(() => RM.addLink({ url: "javascript:alert(1)" }));
  RM.removeLink(a.id);
  assert.equal(RM.state().added.length, 0);
  assert.ok(!RM.data.roads.some(r => r.id === "mine"));
});

test("skipped reads sink to the end of nextUp", async () => {
  const RM = await fresh();
  const first = RM.nextUp({ n: 1 })[0];
  RM.skip(first.id);
  const all = RM.nextUp({ n: 500 });
  assert.equal(all[all.length - 1].id, first.id);
});

test("status, readFirst and unlocks agree", async () => {
  const RM = await fresh();
  const needy = MAP.items.find(i => RM.status(i) === "needs" && i.role === "stop");
  assert.ok(needy);
  const rf = RM.readFirst(needy);
  assert.equal(rf.length, RM.missing(needy).length);
  const t = rf.find(x => x.teacher)?.teacher;
  assert.ok(t);
  assert.ok(RM.unlocks(t) >= 0);
  RM.tick(t.id, true);
  assert.equal(RM.status(t), "done");
  assert.ok(RM.doneCount() === 1);
});

test("sync link round-trip merges; newer ts wins; union", async () => {
  const A = await fresh();
  const [x, y, z] = MAP.items.slice(0, 3).map(i => i.id);
  A.tick(x, true); A.tick(y, true);
  A.addLink({ url: "https://example.com/shared", title: "S" });
  const link = A.syncLink();
  assert.ok(link.startsWith("#p="));
  const sa = A.state();

  const B = await fresh();
  B.tick(z, true);
  // y done on B with a far-future ts: B's newer value must survive a merge of A's older one
  mem[B.KEY] = JSON.stringify({ ...B.state(), done: { ...B.state().done, [y]: sa.done[y] + 100000 } });
  const B2 = await loadMap(MAP);
  const n = B2.takeHash(link);
  assert.ok(n >= 2);
  const sb = B2.state();
  assert.ok(sb.done[x] && sb.done[z] && sb.done[y] === sa.done[y] + 100000);
  assert.equal(sb.added.length, 1);
  assert.equal(B2.takeHash(link), 0);   // second merge changes nothing
  // a newer remote timestamp wins over a local one
  const C = await loadMap(MAP), cy = C.state().done[y];
  assert.equal(C.importFile(JSON.stringify({ done: { [y]: cy + 500000 } })), 1);
  assert.equal(C.state().done[y], cy + 500000);
  assert.equal(C.importFile(JSON.stringify({ done: { [y]: cy } })), 0);   // older one does not
  assert.equal(C.state().done[y], cy + 500000);
});

test("unknown ids in an imported sync are ignored", async () => {
  const RM = await fresh();
  const bad = "#sync=" + Buffer.from(JSON.stringify({ done: { "nope-1": Date.now(), [MAP.items[0].id]: Date.now() }, skipped: { "nope-2": 1 }, added: [{ id: "x", url: "https://e.com" }, { id: "me:deadbeef", url: "javascript:1" }] })).toString("base64url");
  assert.equal(RM.takeHash(bad), 1);
  const s = RM.state();
  assert.deepEqual(Object.keys(s.done), [MAP.items[0].id]);
  assert.deepEqual(s.skipped, {});
  assert.deepEqual(s.added, []);
  assert.equal(RM.importFile("not json"), 0);
});

test("export file round-trips through importFile", async () => {
  const A = await fresh();
  A.tick(MAP.items[5].id, true);
  const text = await A.exportFile().text();
  const B = await fresh();
  assert.equal(B.importFile(text), 1);
  assert.ok(B.isDone(MAP.items[5].id));
});

test("on() fires after changes and persists", async () => {
  const RM = await fresh(); let k = 0;
  const off = RM.on(() => k++);
  RM.tick(MAP.items[0].id, true); RM.skip(MAP.items[1].id); RM.addLink({ url: "https://example.com/q" });
  assert.equal(k, 3);
  off(); RM.tick(MAP.items[0].id, false); assert.equal(k, 3);
  const again = await loadMap(MAP);
  assert.equal(again.state().added.length, 1);
});

test("search is an AND match across title, road and idea names", async () => {
  const RM = await fresh();
  const hits = RM.search("gradient boosting");
  assert.ok(hits.length > 0);
  assert.ok(hits.every(h => /gradient/.test(JSON.stringify(h).toLowerCase()) || h.road === "gb"));
  assert.equal(RM.search("zzzqqq").length, 0);
});

// ---------- compact link ----------
test("a 100-done state fits in a link under ~2 kB and round-trips", async () => {
  const A = await fresh(); const base = Date.now() - 20 * 86400000;
  const ids = MAP.items.filter((_, i) => i % 3 === 0).slice(0, 100).map(i => i.id);
  const done = {}; ids.forEach((id, k) => { done[id] = base + k * 3600000 * 4 + 12345; });
  mem[A.KEY] = JSON.stringify({ done, added: [], skipped: {} });
  const A2 = await loadMap(MAP);
  assert.equal(A2.doneCount(), 100);
  const link = A2.syncLink();
  assert.ok(link.length < 2000, "link is " + link.length);
  const B = await fresh();
  assert.equal(B.takeHash(link), 100);
  assert.deepEqual(Object.keys(B.state().done).sort(), ids.slice().sort());
  assert.ok(Object.entries(B.state().done).every(([id, ts]) => ts <= done[id] && done[id] - ts < 60000));   // minute precision, rounded down
  assert.equal(B.takeHash(link), 0);
});

test("compact link carries added links, skipped and done-on-added; legacy #sync= still merges", async () => {
  const A = await fresh();
  const x = A.addLink({ url: "https://example.com/a?x=1", title: "Mine", why: "because", road: "ml" });
  const y = A.addLink({ url: "https://www.example.org/b" });
  A.tick(x.id); A.skip(MAP.items[7].id); A.tick(MAP.items[2].id);
  const link = A.syncLink();
  const B = await fresh(); B.takeHash(link);
  const s = B.state();
  assert.deepEqual(s.added.map(i => [i.id, i.url, i.title, i.why, i.road]).sort(), [[x.id, x.url, "Mine", "because", "ml"], [y.id, y.url, "example.org", "", "mine"]].sort());
  assert.ok(s.done[x.id] && s.done[MAP.items[2].id] && s.skipped[MAP.items[7].id]);
  const legacy = "#sync=" + Buffer.from(JSON.stringify(A.state())).toString("base64url");
  const C = await fresh();
  assert.ok(C.takeHash(legacy) >= 4);
  assert.equal(C.takeHash("#nothing"), null);
});

test("ticking never writes progress into the url hash; takeHash still imports a #p= link", async () => {
  const calls = [];
  globalThis.location = { pathname: "/m/", search: "?a=1", hash: "" };
  globalThis.history = { replaceState: (_, __, u) => calls.push(u) };
  const A = await fresh();
  assert.equal(typeof A.keepHash, "undefined");
  A.tick(MAP.items[0].id); A.tick(MAP.items[1].id);
  await new Promise(r => setTimeout(r, 40));
  assert.deepEqual(calls, []);
  const link = A.syncLink();
  assert.ok(link.startsWith("#p="));
  const B = await fresh();
  assert.ok(B.takeHash(link) >= 2);
  delete globalThis.location; delete globalThis.history;
});

// ---------- paste parsing ----------
const POST = `🚀 5 free ML resources that made things click for me (save this!)

1. Gradient boosting, explained visually 🌳
Link: https://lnkd.in/gAbC123x

2️⃣ A gentle intro to Bayes, with a worked example. Read it here 👉 https://www.example.com/bayes/?utm_source=linkedin&utm_medium=social.

3. [The Illustrated Transformer](https://jalammar.github.io/illustrated-transformer/) by Jay Alammar

👉 https://example.org/forecasting-guide?id=7

4. Decision trees, the interactive way (https://mlu-explain.github.io/decision-tree/)
5. Bonus: lots of plots at plots.example.dev/gallery, and my newsletter at bit.ly/ml-weekly!

Duplicate of #2: http://example.com/bayes?utm_campaign=x
Email me at someone@example.com, I use Node.js and e.g. pandas.`;

test("parseLinks finds every link in a realistic LinkedIn post", async () => {
  const RM = await fresh();
  const mapItem = MAP.items.find(i => /mlu-explain\.github\.io\/decision-tree/.test(i.url));
  assert.ok(mapItem);
  const r = RM.parseLinks(POST);
  assert.deepEqual(r.map(x => x.url), [
    "https://lnkd.in/gAbC123x", "https://www.example.com/bayes/", "https://jalammar.github.io/illustrated-transformer/",
    "https://example.org/forecasting-guide?id=7", "https://mlu-explain.github.io/decision-tree/", "https://plots.example.dev/gallery", "https://bit.ly/ml-weekly"]);
  const by = u => r.find(x => x.url.includes(u));
  assert.equal(by("lnkd.in").title, "Gradient boosting, explained visually");   // from the line above "Link:"
  assert.match(by("bayes").title, /^A gentle intro to Bayes, with a worked example\.?$/);
  assert.equal(by("illustrated").title, "The Illustrated Transformer");
  assert.match(by("illustrated").context, /Jay Alammar/);
  assert.ok(!/https?:|lnkd/.test(r.map(x => x.title + x.context).join(" ")));
  assert.ok(r.every(x => x.title.length <= 81));
  assert.equal(by("decision-tree").onMap, mapItem.id);
  assert.equal(by("decision-tree").title, "Decision trees, the interactive way");
  assert.equal(by("bayes").onMap, null);
  assert.ok(r.filter(x => x.onMap).length >= 1);   // the Illustrated Transformer may be on the map too
  assert.ok(r.every(x => x.alreadyAdded === false));
  assert.ok(!r.some(x => /someone|node\.js|e\.g/i.test(x.url)));
});

test("parseLinks: dedupe ignores utm, www, scheme and trailing slash; alreadyAdded; wrapped and trailing punctuation", async () => {
  const RM = await fresh();
  RM.addLink({ url: "https://example.net/saved" });
  const r = RM.parseLinks("(https://example.net/saved/), see \"http://www.example.net/saved?utm_source=x\".\nAlso <https://example.com/a_(b)>, and example.com/post!");
  assert.deepEqual(r.map(x => x.url), ["https://example.net/saved/", "https://example.com/a_(b)", "https://example.com/post"]);
  assert.equal(r[0].alreadyAdded, true);
  assert.equal(r[1].alreadyAdded, false);
  assert.equal(RM.parseLinks("").length, 0);
  assert.equal(RM.parseLinks("no links, just words. e.g. this").length, 0);
  assert.equal(RM.parseLinks("https://example.com/x")[0].title, "example.com / x");   // nothing around it: title from the url
});

// ---------- agent action links ----------
const doLink = o => "#do=" + Buffer.from(JSON.stringify(o)).toString("base64url");

test("applyOps applies add/done/undone/remove/focus/note; unknown ids and bad links are ignored", async () => {
  const RM = await fresh();
  const [a, b, c] = MAP.items.slice(0, 3).map(i => i.id);
  const idea = MAP.ideas[0].id;
  const res = RM.applyOps([
    { add: { url: "https://example.com/one", title: "One", why: "why", road: "gb" } },
    { add: { url: "http://example.com/insecure" } }, { add: { url: "javascript:alert(1)" } },
    { done: a }, { done: b }, { done: "no-such-id" }, { undone: c }, { remove: a }, { remove: "me:00000000" },
    { focus: { roads: ["gb", "nope"] } }, { note: "hello" }, { weird: 1 }]);
  assert.equal(res.added, 1); assert.equal(res.done, 2); assert.equal(res.removed, 0);
  assert.deepEqual(res.focus.roads, ["gb"]);
  assert.deepEqual(res.notes, ["hello"]);
  assert.ok(res.ignored >= 5);
  const s = RM.state();
  assert.equal(s.added.length, 1); assert.equal(s.added[0].road, "gb");
  assert.ok(s.done[a] && s.done[b]);
  RM.applyOps([{ undone: a }, { remove: s.added[0].id }]);
  assert.ok(!RM.isDone(a) && RM.isDone(b)); assert.equal(RM.state().added.length, 0);
  const g = RM.applyOps([{ focus: { goal: idea } }]);
  assert.ok(g.focus && g.focus.roads.length >= 1 && g.focus.name);
  assert.equal(RM.applyOps([{ focus: { goal: "no-idea" } }]).focus, null);
  assert.equal(RM.applyOps({ v: 2, ops: [{ done: a }] }).summary, "nothing changed");
  assert.ok(!RM.isDone(a));
});

test("#do= is parked for confirmation, not applied; summary reads plainly", async () => {
  const RM = await fresh();
  const [a, b] = MAP.items.slice(0, 2).map(i => i.id);
  const ops = { v: 1, ops: [{ add: { url: "https://example.com/1" } }, { add: { url: "https://example.com/2" } }, { add: { url: "https://example.com/3" } }, { done: a }, { done: b }, { focus: { roads: ["gb"] } }, { note: "Start with the first" }] };
  assert.equal(RM.takeHash(doLink(ops)), 0);
  const p = RM.pendingOps();
  assert.equal(p.text, "add 3 links, mark 2 done, set your path to Gradient boosting");
  assert.deepEqual(p.notes, ["Start with the first"]);
  assert.equal(RM.state().added.length, 0); assert.equal(RM.doneCount(), 0);   // nothing applied yet
  const res = RM.applyOps(p.ops); RM.clearPending();
  assert.equal(res.summary, "added 3 links, marked 2 done, set your path to Gradient boosting");
  assert.equal(RM.pendingOps(), null);
  assert.equal(RM.takeHash("#do=%%%garbage"), 0); assert.equal(RM.pendingOps(), null);
  assert.equal(RM.takeHash(`#p=x&do=${doLink({ v: 1, ops: [{ done: a }] }).slice(4)}`), 0);   // p and do in one hash
  assert.equal(RM.pendingOps().ops.length, 1);
});

test("progress links do not depend on item order; dropped items are ignored", async () => {
  const A = await fresh();
  const ids = MAP.items.slice(0, 10).map(i => i.id);
  ids.forEach(id => A.tick(id));
  const link = A.syncLink();
  for (const k in mem) delete mem[k];
  const reshuffled = { ...MAP, items: MAP.items.slice(3).reverse() };   // reordered, and the first 3 dropped
  const B = await loadMap(reshuffled);
  assert.equal(B.takeHash(link), 7);
  assert.deepEqual(Object.keys(B.state().done).sort(), ids.slice(3).sort());
});

// ---------- paths ----------
const ids = (RM, n) => RM.data.items.filter(i => i.role === "stop").slice(0, n).map(i => i.id);
const decodeHash = h => JSON.parse(Buffer.from(h.replace(/^#path=/, "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
const encodeHash = o => "#path=" + Buffer.from(JSON.stringify(o)).toString("base64url");

test("pathLink / parsePath round trip, in the documented wire format", async () => {
  const RM = await fresh();
  const items = ids(RM, 4);
  const link = RM.pathLink({ name: "Trees first", by: "Ana", note: "Start here", items, links: [["https://example.com/post", "A post", "why it helps"]] });
  assert.match(link, /^#path=[A-Za-z0-9_-]+$/);
  const wire = decodeHash(link);
  assert.deepEqual(wire, { v: 1, name: "Trees first", by: "Ana", note: "Start here", items, links: [["https://example.com/post", "A post", "why it helps"]] });
  const p = RM.parsePath("https://example.org/map/" + link);
  assert.equal(p.name, "Trees first"); assert.equal(p.by, "Ana"); assert.deepEqual(p.items, items);
  assert.deepEqual(p.links, [["https://example.com/post", "A post", "why it helps"]]); assert.equal(p.count, 5); assert.deepEqual(p.unknown, []);
  assert.deepEqual(RM.parsePath(link.slice("#path=".length)).items, items);   // bare code works too
});

test("parsePath skips unknown ids, rejects junk", async () => {
  const RM = await fresh();
  const [a, b] = ids(RM, 2);
  const p = RM.parsePath(encodeHash({ v: 1, name: "X", items: [a, "no-such-read", b, a, 5], links: [["javascript:alert(1)", "bad", ""], ["https://ok.example/x", "ok", ""]] }));
  assert.deepEqual(p.items, [a, b]); assert.deepEqual(p.unknown, ["no-such-read"]); assert.equal(p.links.length, 1); assert.equal(p.count, 3);
  assert.equal(RM.parsePath("#path=!!!"), null);
  assert.equal(RM.parsePath(encodeHash({ v: 2, name: "x", items: [a] })), null);
  assert.equal(RM.parsePath(encodeHash({ v: 1, name: "empty", items: ["nope"], links: [] })).count, 0);
});

test("a path link in the hash is parked until the UI decides", async () => {
  const RM = await fresh();
  const items = ids(RM, 3);
  RM.takeHash(RM.pathLink({ name: "Parked", items }));
  const p = RM.pendingPath();
  assert.equal(p.name, "Parked"); assert.equal(RM.paths.list().length, 0);
  const saved = RM.addPath({ ...p, followed: true });
  assert.deepEqual(saved.items, items); assert.equal(saved.followed, true);
  RM.clearPendingPath(); assert.equal(RM.pendingPath(), null);
  assert.equal(RM.addPath({ ...p, followed: true }).id, saved.id);   // following twice does not duplicate
  assert.equal(RM.paths.list().length, 1);
});

test("addPath turns links into your own added links, in order after the items", async () => {
  const RM = await fresh();
  const items = ids(RM, 2);
  const p = RM.addPath({ name: "Mixed", items, links: [["https://example.com/one", "One", ""], ["https://example.com/two", "Two", "because"]] });
  assert.equal(p.items.length, 4); assert.deepEqual(p.items.slice(0, 2), items);
  assert.ok(p.items.slice(2).every(id => RM.data.byId[id].kind === "saved"));
  assert.equal(RM.data.byId[p.items[3]].why, "because");
  const link = RM.pathLink(p), back = RM.parsePath(link);
  assert.deepEqual(back.items, items); assert.deepEqual(back.links.map(l => l[0]), ["https://example.com/one", "https://example.com/two"]);
});

test("paths: create, add, move, drop, rename, remove; removing a link drops it from paths", async () => {
  const RM = await fresh();
  const [a, b, c] = ids(RM, 3);
  const p = RM.paths.create("Mine");
  assert.ok(RM.paths.add(p.id, a)); assert.ok(RM.paths.add(p.id, b)); assert.ok(RM.paths.add(p.id, c));
  assert.equal(RM.paths.add(p.id, a), false); assert.equal(RM.paths.add(p.id, "nope"), false);
  RM.paths.move(p.id, c, -1); assert.deepEqual(RM.paths.get(p.id).items, [a, c, b]);
  RM.paths.move(p.id, a, -1); assert.deepEqual(RM.paths.get(p.id).items, [a, c, b]);
  RM.paths.drop(p.id, c); RM.paths.rename(p.id, "  Renamed "); assert.equal(RM.paths.get(p.id).name, "Renamed");
  const l = RM.addLink({ url: "https://example.com/zz" }); RM.paths.add(p.id, l.id); RM.removeLink(l.id);
  assert.deepEqual(RM.paths.get(p.id).items, [a, b]);
  RM.paths.remove(p.id); assert.equal(RM.paths.list().length, 0);
});

test("paths survive reload and the #p= sync link, and do not duplicate on merge", async () => {
  const RM = await fresh();
  const [a, b, c] = ids(RM, 3);
  const mine = RM.addLink({ url: "https://example.com/mine", title: "Mine" });
  const p = RM.addPath({ name: "Trip", by: "Me", note: "n", items: [a, b, mine.id, c], followed: true });
  const stored = JSON.parse(mem[RM.KEY]); assert.equal(stored.paths.length, 1);
  const link = RM.syncLink();
  const RM2 = await fresh();   // a clean browser
  assert.equal(RM2.paths.list().length, 0);
  RM2.takeHash(link);
  const got = RM2.paths.list();
  assert.equal(got.length, 1); assert.equal(got[0].name, "Trip"); assert.equal(got[0].by, "Me"); assert.equal(got[0].followed, true);
  assert.deepEqual(got[0].items, p.items);
  RM2.takeHash(link); assert.equal(RM2.paths.list().length, 1);
  // a reload reads localStorage
  const RM3 = await loadMap(MAP); assert.equal(RM3.paths.list().length, 1);
});

test("an old saved state without paths still loads", async () => {
  for (const k in mem) delete mem[k];
  const a = MAP.items[0].id;
  mem["rm:" + (MAP.title || "map").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")] = JSON.stringify({ done: { [a]: Date.now() }, added: [], skipped: {} });
  const RM = await loadMap(MAP);
  assert.ok(RM.isDone(a)); assert.deepEqual(RM.paths.list(), []);
});

test("do= op adds a path through applyOps and parseOps describes it", async () => {
  const RM = await fresh();
  const items = ids(RM, 3);
  const raw = { v: 1, ops: [{ path: { name: "From an agent", items: [...items, "ghost"], links: [["https://example.com/a", "A", "w"]] } }, { path: { name: "empty", items: [] } }] };
  const parsed = RM.parseOps(raw);
  assert.equal(parsed.ops.length, 1); assert.equal(parsed.ignored, 1); assert.match(parsed.text, /From an agent/); assert.match(parsed.text, /4 reads/);
  const res = RM.applyOps(raw);
  assert.equal(res.paths.length, 1); assert.equal(res.paths[0].skipped, 1); assert.match(res.summary, /added the path/);
  const got = RM.paths.list()[0]; assert.equal(got.items.length, 4); assert.equal(got.name, "From an agent");
});
