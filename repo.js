// repo.js: paths that live in a GitHub repo. Pure helpers, no DOM, no map needed. ES module.
//   ?path=gh:owner/repo[@branch]  ->  repo/HEAD/reading-map-path.json, star count, a link to star it, a gallery of repos with the topic.
// Nothing here writes to GitHub or needs a login: stars are read, "Star on GitHub" is a link, the repo files are downloads.

export const TOPIC = "reading-map-path";
export const FILE = "reading-map-path.json";
export const MAP_URL = "https://h3-albakar.github.io/reading-map/";
const RAW = "https://raw.githubusercontent.com", API = "https://api.github.com";
const NAME = /^[A-Za-z0-9_.-]{1,100}$/;

/** parseGh("gh:owner/repo@branch" | "owner/repo" | a github.com url) -> {owner, repo, branch|null, slug} | null */
export function parseGh(spec) {
  let s = String(spec ?? "").trim(); if (!s) return null;
  s = s.replace(/^gh:/i, "").replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
  let branch = null; const at = s.indexOf("@"); if (at >= 0) { branch = s.slice(at + 1) || null; s = s.slice(0, at); }
  const m = s.match(/^([^/\s]+)\/([^/\s]+)/); if (!m || !NAME.test(m[1]) || !NAME.test(m[2]) || /^\.+$/.test(m[1]) || /^\.+$/.test(m[2])) return null;
  if (branch && !/^[A-Za-z0-9_./-]{1,100}$/.test(branch)) return null;
  return { owner: m[1], repo: m[2], branch, slug: m[1] + "/" + m[2] };
}
export const repoPage = ref => `https://github.com/${ref.slug}`;
export const mapLink = (ref, base = MAP_URL) => `${base}?path=gh:${ref.slug}${ref.branch ? "@" + ref.branch : ""}`;

/** Base URLs for the two GitHub hosts. The page's ?ghbase= and ?ghapi= replace them only on localhost, so tests can serve fakes. */
export function bases(search = "", hostname = "") {
  const local = /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/.test(hostname);
  const q = new URLSearchParams(search), clean = u => (/^https?:\/\/[^\s]+$/.test(u || "") ? u.replace(/\/+$/, "") : null);
  return { raw: (local && clean(q.get("ghbase"))) || RAW, api: (local && clean(q.get("ghapi"))) || API };
}
export const pathFileUrl = (ref, b = bases()) => `${b.raw}/${ref.owner}/${ref.repo}/${ref.branch || "HEAD"}/${FILE}`;

/** fetchRepoPath(ref, {base, fetch}) -> the path JSON object. Throws an Error with a human message. */
export async function fetchRepoPath(ref, { b = bases(), fetch: f = globalThis.fetch } = {}) {
  let r; try { r = await f(pathFileUrl(ref, b)); } catch (e) { throw new Error("Could not reach GitHub. Check your connection and try again."); }
  if (r.status === 404) throw new Error(`No ${FILE} found in ${ref.slug}${ref.branch ? " on " + ref.branch : ""}. Is the repo public, and the file at its root?`);
  if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${ref.slug}.`);
  let o; try { o = JSON.parse(await r.text()); } catch (e) { throw new Error(`${FILE} in ${ref.slug} is not valid JSON.`); }
  if (!o || typeof o !== "object" || Array.isArray(o)) throw new Error(`${FILE} in ${ref.slug} is not a path.`);
  return o;
}

/** fetchStars(ref, {b, fetch, store}) -> number | null. Cached in sessionStorage for 10 minutes; fails quietly with null. */
export async function fetchStars(ref, { b = bases(), fetch: f = globalThis.fetch, store = globalThis.sessionStorage } = {}) {
  const key = "rm:stars:" + ref.slug;
  try { const c = JSON.parse(store?.getItem(key) || "null"); if (c && Date.now() - c.t < 600000) return c.n; } catch (e) {}
  try {
    const r = await f(`${b.api}/repos/${ref.slug}`, { headers: { Accept: "application/vnd.github+json" } });
    if (!r.ok) return null;
    const n = (await r.json()).stargazers_count;
    if (!Number.isInteger(n)) return null;
    try { store?.setItem(key, JSON.stringify({ n, t: Date.now() })); } catch (e) {}
    return n;
  } catch (e) { return null; }
}

/** searchRepos({b, fetch, page}) -> {ok, repos:[{slug, owner, name, stars, description, url}], total} or {ok:false, message}. Unauthenticated; the rate limit is explained, not hidden. */
export async function searchRepos({ b = bases(), fetch: f = globalThis.fetch, page = 1 } = {}) {
  let r;
  try { r = await f(`${b.api}/search/repositories?q=${encodeURIComponent("topic:" + TOPIC)}&sort=stars&order=desc&per_page=30&page=${page}`, { headers: { Accept: "application/vnd.github+json" } }); }
  catch (e) { return { ok: false, message: "Could not reach GitHub. Check your connection and try again." }; }
  if (r.status === 403 || r.status === 429) return { ok: false, message: "GitHub is limiting searches from this network for a minute or two (it allows only a few without signing in). Try again shortly." };
  if (!r.ok) return { ok: false, message: `GitHub answered ${r.status}. Try again later.` };
  try {
    const j = await r.json();
    return { ok: true, total: j.total_count || 0, repos: (j.items || []).map(x => ({ slug: x.full_name, owner: x.owner?.login || String(x.full_name).split("/")[0], name: x.name, stars: x.stargazers_count || 0, description: String(x.description || ""), url: x.html_url })) };
  } catch (e) { return { ok: false, message: "GitHub sent something unreadable. Try again later." }; }
}

const slugify = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "step";
/** checkpointDir(n, title) -> "checkpoints/01-title" */
export const checkpointDir = (n, title) => `checkpoints/${String(n).padStart(2, "0")}-${slugify(title)}`;

/** repoFiles(path, data, {owner, repo}) -> {json, readme, checkpoints:[{dir, readme}]}
 *  `path` = {name, by?, note?, items:[ids], links, checkpoints}, `data` = RM.data (byId). The files a repo needs; the person adds them by hand. */
export function repoFiles(path, byId, { owner = "", repo = "" } = {}) {
  const named = !!(owner && repo), slug = named ? `${owner}/${repo}` : "OWNER/REPO";
  const steps = [], cps = [];
  const cpAt = new Map(); for (const c of path.checkpoints || []) (cpAt.get(c.after) || cpAt.set(c.after, []).get(c.after)).push(c);
  const add = (title, url, kind) => steps.push({ n: steps.length + 1, title, url, kind });
  for (const id of path.items || []) {
    const it = byId[id]; if (it) add(it.title, it.url, "read");
    for (const c of cpAt.get(id) || []) { const b = c.build && byId[c.build]; const t = c.title || (b && b.title) || "Checkpoint"; cps.push({ title: t, url: c.url, after: it ? it.title : "", n: cps.length + 1 }); add(t, c.url, "checkpoint"); }
  }
  for (const l of path.links || []) add(l[1] || l[0], l[0], "read");
  const out = { v: 1, name: path.name || "My path" };
  if (path.by) out.by = path.by; if (path.note) out.note = path.note;
  if (named) out.repo = slug;
  out.items = path.items || []; out.links = path.links || [];
  if ((path.checkpoints || []).length) out.checkpoints = path.checkpoints;
  const dirs = cps.map(c => ({ dir: checkpointDir(c.n, c.title), c }));
  const readme = [
    `# ${out.name}`, "",
    path.note ? path.note + "\n" : "A reading path on the [reading map](" + MAP_URL + ").\n",
    `[Open this path on the map](${MAP_URL}?path=gh:${slug}): follow it, tick off steps, and star the repo if it helped.`, "",
    "## The steps", "",
    ...steps.map(s => s.kind === "checkpoint" ? `${s.n}. **Build:** [${s.title}](${s.url})` : `${s.n}. [${s.title}](${s.url})`), "",
    ...(dirs.length ? ["## Checkpoints", "", "Do these as you reach them. Put your own work in the folder:", "", ...dirs.map(d => `- \`${d.dir}/\`: ${d.c.title}${d.c.after ? ` (after reading "${d.c.after}")` : ""}`), ""] : []),
    "## Files", "", `- \`${FILE}\`: the path itself. The map reads it from here.`, ...(dirs.length ? ["- `checkpoints/`: one folder per build, each with its own README."] : []), "",
    "## Share it", "", `Add the GitHub topic \`${TOPIC}\` to this repo (About, the gear icon, Topics). It then shows up under Browse shared paths on the map, ranked by stars.`, "",
  ].join("\n");
  return { json: JSON.stringify(out, null, 2) + "\n", readme, checkpoints: dirs.map(d => ({ dir: d.dir, readme: `# ${d.c.title}\n\nBuild this yourself, then keep your code in this folder.\n\n- Source: ${d.c.url}\n${d.c.after ? `- Pairs with: ${d.c.after}\n` : ""}\n## What I built\n\n## What I learned\n` })) };
}

// ---------- a tiny zip writer (stored, no compression) so the repo files download as one folder ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** zipFiles([{name:"dir/file.md", text}]) -> Uint8Array of a .zip */
export function zipFiles(files) {
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  const u16 = n => [n & 255, (n >> 8) & 255], u32 = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
    const head = Uint8Array.from([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)]);
    parts.push(head, name, data);
    cen.push(Uint8Array.from([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), name);
    off += head.length + name.length + data.length;
  }
  const cdLen = cen.reduce((n, a) => n + a.length, 0);
  const end = Uint8Array.from([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(cdLen), ...u32(off), 0, 0]);
  const all = [...parts, ...cen, end], out = new Uint8Array(all.reduce((n, a) => n + a.length, 0)); let p = 0;
  for (const a of all) { out.set(a, p); p += a.length; }
  return out;
}
