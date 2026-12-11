// Tests for sync: code -> key, document shape and size, the /sync HTTP handler with CORS, and the progress tools' logic.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { indexMap, suggestPath, type RawMap } from "../src/map";
import { getMyProgress, knownIdeas } from "../src/progress-read";
import { saveMyProgress } from "../src/progress-save";
import { handleSync } from "../src/sync-http";
import { checkDoc, emptyDoc } from "../src/sync-shape";
import { codeKey, codeOk, readDoc, tidyCode, writeDoc, type SyncKV } from "../src/sync-store";

const raw = JSON.parse(readFileSync(new URL("../../map.json", import.meta.url), "utf8")) as RawMap;
const ix = indexMap(raw);
const CODE = "acorn-tiger-flask-pond-42";
const SITE = "https://h3-albakar.github.io";
const [r1, r2] = ix.items.filter((i) => i.role === "stop");

// An in-memory stand-in for Cloudflare KV that also records the expiry asked for.
function fakeKV() {
  const data = new Map<string, string>(), ttl = new Map<string, number | undefined>();
  const kv: SyncKV = {
    get: async (k) => data.get(k) ?? null,
    put: async (k, v, o) => { data.set(k, v); ttl.set(k, o?.expirationTtl); },
    delete: async (k) => { data.delete(k); },
  };
  return { kv, data, ttl };
}

const doc = (extra: Record<string, unknown> = {}) => ({ ...emptyDoc(), at: 1, done: { [r1.id]: 1000 }, ...extra });
const req = (method: string, body?: unknown, origin: string | null = SITE) =>
  new Request("https://w.example/sync/" + CODE, { method, headers: origin ? { origin } : {}, body: body === undefined ? undefined : JSON.stringify(body) });

describe("codes and keys", () => {
  it("tidies and checks codes", () => {
    expect(tidyCode("  Acorn Tiger_flask--pond 42 ")).toBe(CODE);
    expect(codeOk(CODE)).toBe(true);
    expect(codeOk("acorn-tiger-flask-42")).toBe(false);
    expect(codeOk("acorn-tiger-flask-pond-4")).toBe(false);
  });
  it("keys by SHA-256 of the code, never the code", async () => {
    const key = await codeKey(CODE);
    expect(key).toMatch(/^sync:[0-9a-f]{64}$/);
    expect(key).not.toContain("acorn");
    const { kv, data, ttl } = fakeKV();
    expect(await writeDoc(kv, CODE, doc())).toBe("");
    expect([...data.keys()]).toEqual([key]);
    expect(ttl.get(key)).toBe(180 * 24 * 60 * 60);
    expect((await readDoc(kv, CODE))?.done).toEqual({ [r1.id]: 1000 });
  });
});

describe("document shape", () => {
  it("accepts what the site writes", () => {
    const added = [{ id: "me:1a2b3c4d", url: "https://x.example/a", title: "A", why: "", road: "mine", added_at: 5 }];
    const paths = [{ id: "pa1", name: "Mine", items: [r1.id], by: "", note: "", at: 1, followed: false }];
    expect(checkDoc(doc({ added, paths, active: "pa1", focus: { roads: [r1.road], at: 2 } }))).not.toBeNull();
  });
  it("rejects extra keys, wrong types and bad links", () => {
    expect(checkDoc(doc({ email: "a@b.c" }))).toBeNull();
    expect(checkDoc(doc({ done: { x: "yesterday" } }))).toBeNull();
    expect(checkDoc(doc({ added: [{ id: "me:zz", url: "javascript:1", title: "", why: "", road: "mine", added_at: 1 }] }))).toBeNull();
    expect(checkDoc({ ...doc(), v: 2 })).toBeNull();
    expect(checkDoc("hello")).toBeNull();
  });
  it("caps the size at 64 KB", async () => {
    const done: Record<string, number> = {};
    for (let i = 0; i < 4000; i++) done["read-" + String(i).padStart(10, "0")] = 1700000000000 + i;
    expect(await writeDoc(fakeKV().kv, CODE, doc({ done }))).toMatch(/64 KB/);
  });
});

describe("/sync over HTTP", () => {
  it("saves, reads and deletes for the site origin, with CORS headers", async () => {
    const env = { SYNC: fakeKV().kv };
    const put = await handleSync(req("PUT", doc()), env, CODE);
    expect(put.status).toBe(200);
    expect(put.headers.get("access-control-allow-origin")).toBe(SITE);
    const got = await handleSync(req("GET"), env, CODE);
    expect((await got.json()).done).toEqual({ [r1.id]: 1000 });
    expect((await handleSync(req("DELETE"), env, CODE)).status).toBe(200);
    expect((await handleSync(req("GET"), env, CODE)).status).toBe(404);
  });
  it("answers preflight, allows localhost, refuses other origins", async () => {
    const env = { SYNC: fakeKV().kv };
    const pre = await handleSync(req("OPTIONS", undefined, "http://localhost:8812"), env, CODE);
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-methods")).toContain("PUT");
    const evil = await handleSync(req("GET", undefined, "https://evil.example"), env, CODE);
    expect(evil.status).toBe(403);
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();
  });
  it("refuses bad codes, bad shapes, big bodies and rate-limited callers", async () => {
    const env = { SYNC: fakeKV().kv };
    expect((await handleSync(req("GET"), env, "not-a-code")).status).toBe(400);
    expect((await handleSync(req("PUT", { hello: 1 }), env, CODE)).status).toBe(400);
    expect((await handleSync(req("PUT", { pad: "x".repeat(70000) }), env, CODE)).status).toBe(413);
    const limited = { ...env, SYNC_LIMIT: { limit: async () => ({ success: false }) } };
    expect((await handleSync(req("GET"), limited, CODE)).status).toBe(429);
    expect((await handleSync(req("GET"), {}, CODE)).status).toBe(503);
  });
});

describe("progress tools", () => {
  it("get_my_progress lists done reads with titles, paths with what is next, and focus", () => {
    const d = doc({ paths: [{ id: "p", name: "Two", items: [r1.id, r2.id], by: "", note: "", at: 1, followed: true }], active: "p", focus: { roads: [r2.road], at: 5 } });
    const out = getMyProgress(ix, d);
    expect(out.done).toEqual([{ id: r1.id, title: r1.title, done_at: expect.any(String) }]);
    expect(out.paths[0]).toMatchObject({ name: "Two", steps: 2, done: 1, active: true, next: { id: r2.id, title: r2.title } });
    expect(out.focus?.name).toBe(ix.roadById.get(r2.road)!.name);
    expect(out.focus?.next.every((n) => n.id !== r1.id)).toBe(true);
  });
  it("save_my_progress applies done, undone, focus, add and path, and drops the rest", () => {
    const d = doc();
    const ops = [{ done: r2.id }, { undone: r1.id }, { focus: { roads: [r1.road] } }, { add: { url: "https://x.example/post?utm_source=a", title: "Post" } },
      { path: { name: "Next up", items: [r2.id, "no-such-read"] } }, { remove: "me:00000000" }, { done: "no-such-read" }];
    const res = saveMyProgress(ix, d, ops, 9000);
    expect(res.doc.done).toEqual({ [r2.id]: 9000 });
    expect(res.doc.undone).toEqual({ [r1.id]: 9000 });
    expect(res.doc.focus).toEqual({ roads: [r1.road], at: 9000 });
    expect(res.doc.added[0]).toMatchObject({ url: "https://x.example/post", title: "Post", road: "mine" });
    expect(res.doc.paths[0]).toMatchObject({ name: "Next up", items: [r2.id], followed: true });
    expect(res.dropped.length).toBe(2);
    expect(checkDoc(res.doc)).not.toBeNull();
  });
  it("suggest_path with saved progress skips what the person has read", () => {
    const goal = r1.road;
    const before = suggestPath(ix, goal).path.map((s) => s.id);
    const after = suggestPath(ix, goal, [], 15, knownIdeas(ix, doc())).path.map((s) => s.id);
    expect(before).toContain(r1.id);
    expect(after).not.toContain(r1.id);
  });
});
