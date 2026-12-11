import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseGh, bases, pathFileUrl, fetchRepoPath, fetchStars, searchRepos, repoFiles, zipFiles, mapLink, checkpointDir, TOPIC } from "../repo.js";

const res = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => typeof body === "string" ? body : JSON.stringify(body) });

test("parseGh takes gh:, plain and github.com forms, with an optional branch", () => {
  assert.deepEqual(parseGh("gh:ana/trees"), { owner: "ana", repo: "trees", branch: null, slug: "ana/trees" });
  assert.equal(parseGh("gh:ana/trees@dev").branch, "dev");
  assert.equal(parseGh("https://github.com/ana/trees.git").slug, "ana/trees");
  assert.equal(parseGh("https://github.com/ana/trees/tree/main/x").slug, "ana/trees");
  for (const bad of ["", "ana", "gh:/x", "gh:a b/c", "gh:../x", "gh:a/b@bad branch", null]) assert.equal(parseGh(bad), null, String(bad));
  assert.equal(mapLink(parseGh("ana/trees")), "https://h3-albakar.github.io/reading-map/?path=gh:ana/trees");
});

test("raw url defaults to HEAD on raw.githubusercontent.com; overrides only work on localhost", () => {
  const ref = parseGh("ana/trees");
  assert.equal(pathFileUrl(ref), "https://raw.githubusercontent.com/ana/trees/HEAD/reading-map-path.json");
  assert.equal(pathFileUrl(parseGh("ana/trees@v2")), "https://raw.githubusercontent.com/ana/trees/v2/reading-map-path.json");
  assert.equal(bases("?ghbase=http://localhost:1/x", "evil.example").raw, "https://raw.githubusercontent.com");
  assert.equal(bases("?ghbase=http://localhost:1/x/&ghapi=http://localhost:1/api", "localhost").raw, "http://localhost:1/x");
  assert.equal(bases("?ghapi=javascript:1", "127.0.0.1").api, "https://api.github.com");
});

test("fetchRepoPath explains each failure", async () => {
  const ref = parseGh("ana/trees");
  assert.deepEqual(await fetchRepoPath(ref, { fetch: async () => res(200, { v: 1, items: [] }) }), { v: 1, items: [] });
  await assert.rejects(fetchRepoPath(ref, { fetch: async () => res(404, "") }), /No reading-map-path\.json found in ana\/trees/);
  await assert.rejects(fetchRepoPath(ref, { fetch: async () => res(500, "") }), /500/);
  await assert.rejects(fetchRepoPath(ref, { fetch: async () => res(200, "{nope") }), /not valid JSON/);
  await assert.rejects(fetchRepoPath(ref, { fetch: async () => res(200, "[1]") }), /not a path/);
  await assert.rejects(fetchRepoPath(ref, { fetch: async () => { throw new Error("x"); } }), /Could not reach GitHub/);
});

test("stars are cached in the session and fail quietly", async () => {
  const ref = parseGh("ana/trees"), mem = {}, store = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  let calls = 0; const f = async () => { calls++; return res(200, { stargazers_count: 42 }); };
  assert.equal(await fetchStars(ref, { fetch: f, store }), 42); assert.equal(await fetchStars(ref, { fetch: f, store }), 42); assert.equal(calls, 1);
  assert.equal(await fetchStars(parseGh("a/b"), { fetch: async () => res(403, {}), store }), null);
  assert.equal(await fetchStars(parseGh("a/c"), { fetch: async () => { throw new Error("x"); }, store }), null);
  assert.equal(await fetchStars(parseGh("a/d"), { fetch: async () => res(200, { stargazers_count: "many" }), store }), null);
});

test("searchRepos asks for the topic by stars and handles the rate limit", async () => {
  let url; const f = async u => { url = u; return res(200, { total_count: 1, items: [{ full_name: "ana/trees", name: "trees", owner: { login: "ana" }, stargazers_count: 7, description: null, html_url: "https://github.com/ana/trees" }] }); };
  const r = await searchRepos({ fetch: f });
  assert.match(url, /search\/repositories\?q=topic%3Areading-map-path&sort=stars&order=desc/); assert.ok(url.includes(encodeURIComponent("topic:" + TOPIC)));
  assert.deepEqual(r.repos, [{ slug: "ana/trees", owner: "ana", name: "trees", stars: 7, description: "", url: "https://github.com/ana/trees" }]);
  const lim = await searchRepos({ fetch: async () => res(403, {}) }); assert.equal(lim.ok, false); assert.match(lim.message, /limiting searches/);
  assert.equal((await searchRepos({ fetch: async () => { throw new Error("x"); } })).ok, false);
});

test("repoFiles: json, a README with the steps, and a folder per checkpoint", () => {
  const byId = { a: { title: "Read A", url: "https://a.example/a" }, b: { title: "Read B", url: "https://b.example/b" }, bb: { title: "Grow a forest", url: "https://github.com/x/y/tree/main/f" } };
  const path = { name: "Trees", note: "Start with A", items: ["a", "b"], links: [["https://c.example/c", "Extra", ""]], checkpoints: [{ after: "a", title: "Build a tree", url: "https://github.com/x/y/tree/main/t" }, { after: "b", title: "", url: "https://github.com/x/y/tree/main/f", build: "bb" }] };
  const f = repoFiles(path, byId, { owner: "ana", repo: "trees" });
  const j = JSON.parse(f.json); assert.equal(j.repo, "ana/trees"); assert.equal(j.v, 1); assert.deepEqual(j.items, ["a", "b"]); assert.equal(j.checkpoints.length, 2);
  assert.match(f.readme, /^# Trees/); assert.match(f.readme, /\?path=gh:ana\/trees/); assert.match(f.readme, /1\. \[Read A\]\(https:\/\/a\.example\/a\)\n2\. \*\*Build:\*\* \[Build a tree\]/);
  assert.match(f.readme, /3\. \[Read B\]/); assert.match(f.readme, /4\. \*\*Build:\*\* \[Grow a forest\]/); assert.match(f.readme, /5\. \[Extra\]/);
  assert.match(f.readme, /`reading-map-path`/); assert.match(f.readme, /checkpoints\/01-build-a-tree\//); assert.match(f.readme, /checkpoints\/02-grow-a-forest\//);
  assert.deepEqual(f.checkpoints.map(c => c.dir), ["checkpoints/01-build-a-tree", "checkpoints/02-grow-a-forest"]); assert.match(f.checkpoints[0].readme, /^# Build a tree/);
  const anon = repoFiles(path, byId); assert.equal(JSON.parse(anon.json).repo, undefined); assert.match(anon.readme, /gh:OWNER\/REPO/);
  assert.equal(checkpointDir(3, "  !! "), "checkpoints/03-step");
});

test("zipFiles writes a valid archive", () => {
  const dir = mkdtempSync(join(tmpdir(), "rmzip-")), file = join(dir, "t.zip");
  writeFileSync(file, zipFiles([{ name: "a/b.md", text: "héllo ✓" }, { name: "c.json", text: "{}" }]));
  assert.match(execFileSync("unzip", ["-t", file]).toString(), /No errors detected/);
  assert.equal(execFileSync("unzip", ["-p", file, "a/b.md"]).toString(), "héllo ✓");
});
