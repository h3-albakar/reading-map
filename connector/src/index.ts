import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { handleSync, type SyncEnv } from "./sync-http";
import { codeInput, progressFor, registerSyncTools } from "./sync-tools";
import { LIMITS, chatgptFetch, chatgptSearch, getBuild, getRead, indexMap, listBuilds, makeMapLink, makePathLink, placeLinks, searchMap, suggestPath, type MapIndex, type RawMap } from "./map";

interface Env extends SyncEnv { MAP_URL?: string; SITE_URL?: string; BUILDS_URL?: string }

const DEFAULT_MAP_URL = "https://h3-albakar.github.io/reading-map/map.json";
const DEFAULT_SITE = "https://h3-albakar.github.io/reading-map/";
const TTL_MS = 10 * 60 * 1000;
const MAX_MAP_BYTES = 5_000_000;

// In-memory cache per isolate. Holds only the public map, never anything about a user (saved progress lives in KV, see sync-store.ts).
let cache: { key: string; at: number; ix: MapIndex } | null = null;

async function loadIndex(env: Env): Promise<MapIndex> {
  const url = env.MAP_URL || DEFAULT_MAP_URL; // fixed by config; user input never reaches fetch()
  const site = env.SITE_URL || DEFAULT_SITE;
  if (cache && cache.key === url + site && Date.now() - cache.at < TTL_MS) return cache.ix;
  try {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`map.json answered ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_MAP_BYTES) throw new Error("map.json is unexpectedly large");
    // builds.json (coding checkpoints) sits next to map.json and is optional; the url comes from config only
    let builds: unknown = null;
    try {
      const br = await fetch(env.BUILDS_URL || new URL("builds.json", url).toString(), { headers: { accept: "application/json" } });
      const bt = br.ok ? await br.text() : "";
      if (bt && bt.length <= MAX_MAP_BYTES) builds = JSON.parse(bt);
    } catch { /* no builds is fine */ }
    const ix = indexMap(JSON.parse(text) as RawMap, site, builds);
    cache = { key: url + site, at: Date.now(), ix };
    return ix;
  } catch (e) {
    if (cache) return cache.ix; // stale beats nothing
    throw e;
  }
}

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const ok = (data: unknown, structured = false) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data) }],
  ...(structured ? { structuredContent: data as Record<string, unknown> } : {}),
});
const fail = (message: string) => ({ isError: true, content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }] });

const opSchema = z.object({
  add: z.object({ url: z.string().max(LIMITS.url), title: z.string().max(200).optional(), why: z.string().max(300).optional(), road: z.string().max(60).optional() }).optional()
    .describe("Add a link the person gave you. https only. road = a road id, or omit for 'My saved links'."),
  remove: z.string().max(40).optional().describe("Remove a link the person added earlier (id like me:1a2b3c4d). Never a curated read."),
  done: z.string().max(80).optional().describe("Mark a read done. Only when the person says they finished it. A read id from the map."),
  undone: z.string().max(80).optional().describe("Mark a read not done."),
  focus: z.object({ roads: z.array(z.string().max(60)).max(3).optional(), goal: z.string().max(80).optional() }).optional()
    .describe("Set the person's path: up to 3 road ids, or goal = an idea id or read id."),
  note: z.string().max(200).optional().describe("One line shown on the confirm card."),
});

function createServer(env: Env) {
  const server = new McpServer(
    { name: "reading-map", version: "1.0.0" },
    {
      instructions:
        "Helps someone use a public reading map (roads of subjects, ideas, and reads). " +
        "Their progress lives in their browser. To change their map or share a path, build a link with make_map_link or make_path_link and hand it over; the person opens it and confirms. " +
        "The map's Sync button can give them a sync code (4 words and 2 digits). Only if they share that code with you, you can read their progress with get_my_progress, " +
        "save changes straight to it with save_my_progress (after they agree to the change), and pass it to suggest_path to skip what they have read. " +
        "Never ask for a code more than once unprompted; if they would rather not use one, the map's 'Send to my phone' link carries progress to another device with nothing stored. " +
        "Use only ids that tools returned. Never invent urls.",
    },
  );
  const withIx = <A>(fn: (ix: MapIndex, a: A) => unknown, structured = false) => async (a: A) => {
    try { const r = fn(await loadIndex(env), a); return r === null ? fail("not found on the map") : ok(r, structured); }
    catch (e) { return fail(e instanceof Error ? e.message : "failed"); }
  };

  server.registerTool("search_map", {
    title: "Search the reading map",
    description: "Search the map by words (topic, author, road, idea). Returns matching reads (id, title, url, why), ideas, roads and people (authors). Start here to find ids for the other tools.",
    inputSchema: z.object({ query: z.string().min(1).max(LIMITS.query), limit: z.number().int().min(1).max(25).optional().describe("Max reads, default 8") }),
    annotations: RO,
  }, withIx((ix, a: { query: string; limit?: number }) => searchMap(ix, a.query, a.limit ?? 8)));

  server.registerTool("get_read", {
    title: "Get one read",
    description: "Full detail for one read by id: what it teaches, what it needs first (with the best read for each missing idea), which reads it unlocks, and the builds (coding checkpoints) to do after it. Also takes a build id.",
    inputSchema: z.object({ id: z.string().min(1).max(80) }),
    annotations: RO,
  }, withIx((ix, a: { id: string }) => getRead(ix, a.id) ?? getBuild(ix, a.id)));

  server.registerTool("list_builds", {
    title: "List builds (coding checkpoints)",
    description: "Builds are coding checkpoints: things to build yourself after reading the reads they pair with (`after`). Filter by idea (id or words), road (id or name) and/or query words. Each build says which reads it pairs with, the language, and the repo or folder to start from. Use it to add a hands-on step to a path.",
    inputSchema: z.object({ idea: z.string().max(LIMITS.text).optional(), road: z.string().max(LIMITS.text).optional(), query: z.string().max(LIMITS.query).optional(), limit: z.number().int().min(1).max(50).optional().describe("Default 20") }),
    annotations: RO,
  }, withIx((ix, a: { idea?: string; road?: string; query?: string; limit?: number }) => listBuilds(ix, a)));

  server.registerTool("suggest_path", {
    title: "Suggest a reading path",
    description: "Given a goal in plain words (e.g. 'understand gradient boosting'), or a road, idea or read id, returns an ordered basics-first list of reads with a one-line why each, plus gaps (ideas with no read on the map). A step's goes_with lists optional reads beside it (helpful ideas, side reads): suggestions, never prerequisites. Pass `known` (read ids, idea ids or idea names the person already has) to skip those parts, or `code` (their sync code, only if they gave it) to skip what their saved progress says they have read.",
    inputSchema: z.object({
      goal: z.string().min(1).max(LIMITS.query),
      code: codeInput.optional(),
      known: z.array(z.string().max(LIMITS.text)).max(LIMITS.items).optional(),
      max_steps: z.number().int().min(1).max(30).optional().describe("Default 15"),
    }),
    annotations: RO,
  }, async (a: { goal: string; known?: string[]; max_steps?: number; code?: string }) => {
    try {
      const ix = await loadIndex(env);
      const knownIdeas = a.code ? await progressFor(env, ix, a.code) : new Set<string>();
      return ok(suggestPath(ix, a.goal, a.known || [], a.max_steps ?? 15, knownIdeas));
    } catch (e) { return fail(e instanceof Error ? e.message : "failed"); }
  });

  server.registerTool("place_links", {
    title: "Place links on the map",
    description: "For links the person pasted (or that you read from a screenshot: look at the image yourself, then pass the urls and titles you saw), say whether each is already on the map (id) or which road and ideas it is nearest to, with a confidence. The page is NOT fetched; matching uses the title, your context text and url words, so give a good title and a sentence of context. Returns a ready add-op for make_map_link.",
    inputSchema: z.object({
      links: z.array(z.object({ url: z.string().max(LIMITS.url), title: z.string().max(200).optional(), context: z.string().max(400).optional().describe("What the person said about it, or what the post was about") })).min(1).max(LIMITS.links),
    }),
    annotations: RO,
  }, withIx((ix, a: { links: { url: string; title?: string; context?: string }[] }) => placeLinks(ix, a.links)));

  server.registerTool("make_map_link", {
    title: "Make a link that changes their map",
    description: "Build one link that, when the person opens it in the reading map, shows 'An agent wants to: ...' and applies only after they tap Apply. Ops: add (their https links), done/undone (read ids; only when they say they finished), focus (road ids or a goal id), remove (me: ids), note. Unknown ids and non-https urls are dropped and reported. Keep to about 10 ops; max 50.",
    inputSchema: z.object({ ops: z.array(opSchema).min(1).max(LIMITS.ops).describe("Each item has exactly one key set") }),
    annotations: RO,
  }, withIx((ix, a: { ops: unknown[] }) => {
    const r = makeMapLink(ix, a.ops);
    return r.url ? { url: r.url, will_do: r.summary, ops: r.ops, dropped: r.dropped.length ? r.dropped : undefined, tell_the_person: "Nothing changes until they open the link and tap Apply." }
      : { error: "No valid ops left.", dropped: r.dropped };
  }));

  server.registerTool("make_path_link", {
    title: "Make a shareable path link",
    description: "Build a link that shows a named reading path to anyone who opens it: ordered read ids from the map (items) plus optional outside links as [url, title, why]. Coding checkpoints go in `checkpoints` ({after: a read id, title, url} or {after, build: a build id from list_builds}); a build id placed inside `items` also becomes a checkpoint after the read before it. Unknown ids and non-https urls are dropped and reported. Max 50 items and 50 links.",
    inputSchema: z.object({
      name: z.string().min(1).max(LIMITS.name),
      items: z.array(z.string().max(80)).max(LIMITS.items).describe("Read ids, in reading order"),
      links: z.array(z.tuple([z.string().max(LIMITS.url), z.string().max(120), z.string().max(200)])).max(LIMITS.links).optional().describe("[https url, title, why]"),
      checkpoints: z.array(z.object({ after: z.string().max(80).describe("The read id this checkpoint follows"), title: z.string().max(200).optional(), url: z.string().max(LIMITS.url).optional().describe("https link to the folder or repo to build in"), build: z.string().max(80).optional().describe("A build id from list_builds instead of title/url") })).max(LIMITS.links).optional().describe("Coding checkpoints in the path"),
      note: z.string().max(LIMITS.note).optional(),
      by: z.string().max(40).optional().describe("Optional name of who made it"),
    }),
    annotations: RO,
  }, withIx((ix, a: { name: string; items: string[]; links?: unknown[]; checkpoints?: { after: string; title?: string; url?: string; build?: string }[]; note?: string; by?: string }) => makePathLink(ix, a)));

  registerSyncTools(server, env, () => loadIndex(env), opSchema);

  // ChatGPT deep research / company knowledge expect these two exact tools (OpenAI MCP docs).
  server.registerTool("search", {
    title: "Search (ChatGPT compatibility)",
    description: "Search the reading map; returns {results:[{id,title,url}]}. Same data as search_map.",
    inputSchema: z.object({ query: z.string().min(1).max(LIMITS.query) }),
    annotations: RO,
  }, withIx((ix, a: { query: string }) => chatgptSearch(ix, a.query), true));

  server.registerTool("fetch", {
    title: "Fetch (ChatGPT compatibility)",
    description: "Fetch one read by id (from search); returns {id,title,text,url,metadata}.",
    inputSchema: z.object({ id: z.string().min(1).max(80) }),
    annotations: RO,
  }, withIx((ix, a: { id: string }) => chatgptFetch(ix, a.id), true));

  return server;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    const sync = /^\/sync\/([^/]+)$/.exec(url.pathname);
    if (sync) return handleSync(request, env, sync[1]);
    if (url.pathname === "/" || url.pathname === "/health") {
      return new Response(JSON.stringify({ name: "reading-map-mcp", mcp: "/mcp", stores: "only progress saved under a sync code (SHA-256 of the code as key, 180-day expiry)" }), { headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
    }
    return createMcpHandler(() => createServer(env), { route: "/mcp" })(request, env, ctx);
  },
};
