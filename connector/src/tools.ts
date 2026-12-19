// The map tools. registerMapTools(server, env, chatgpt) adds them to an MCP server; the two
// ChatGPT-only tools (`search`, `fetch`) are added only when chatgpt is true (the /chatgpt route).
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { loadIndex, type Env } from "./load-map";
import {
  LIMITS, chatgptFetch, chatgptSearch, getBuild, getRead, listBuilds, makeMapLink, makePathLink,
  placeLinks, searchMap, suggestPath, type MapIndex,
} from "./map";
import { opSchema } from "./op-schema";
import { codeInput, progressFor, registerSyncTools } from "./sync-tools";

/** Annotations for a read-only tool; MCP clients show the title from here too. */
export const readOnly = (title: string) => ({
  title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
});
const ok = (data: unknown, structured = false) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data) }],
  ...(structured ? { structuredContent: data as Record<string, unknown> } : {}),
});
const fail = (message: string) => ({
  isError: true, content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }],
});
const NOT_FOUND = (id: string) =>
  `"${id}" is not on the map. Use an id returned by search_map or suggest_path.`;

type Fn<A> = (ix: MapIndex, a: A) => unknown;

function mapTools(server: McpServer, env: Env) {
  const withIx = <A>(fn: Fn<A>, structured = false) => async (a: A) => {
    try {
      const r = fn(await loadIndex(env), a);
      const id = (a as { id?: string }).id ?? "that id";
      return r === null ? fail(NOT_FOUND(id)) : ok(r, structured);
    } catch (e) { return fail(e instanceof Error ? e.message : "failed"); }
  };
  // fn's argument type comes from each call site, so it is `any` here
  const tool = (name: string, title: string, description: string, shape: z.ZodObject,
    fn: Fn<any>) => server.registerTool(name, {
    title, description, inputSchema: shape, annotations: readOnly(title),
  }, withIx(fn));
  return { withIx, tool };
}

export function registerMapTools(server: McpServer, env: Env, chatgpt = false) {
  const { withIx, tool } = mapTools(server, env);

  tool("search_map", "Search the reading map",
    "Look up specific reads, authors or ideas by 1-3 keywords (not a whole sentence). "
    + "Returns matching reads (id, title, url, why), ideas, roads and people (authors). "
    + "For 'where do I start' or 'make me a path', use suggest_path instead.",
    z.object({
      query: z.string().min(1).max(LIMITS.query),
      limit: z.number().int().min(1).max(25).optional().describe("Max reads, default 8"),
    }),
    (ix, a: { query: string; limit?: number }) => searchMap(ix, a.query, a.limit ?? 8));

  tool("get_read", "Get one read",
    "Full detail for one read by id: what it teaches, what it needs first (with the best read "
    + "for each missing idea), which reads it unlocks, and the builds (coding checkpoints) to do "
    + "after it. Also takes a build id.",
    z.object({ id: z.string().min(1).max(80) }),
    (ix, a: { id: string }) => getRead(ix, a.id) ?? getBuild(ix, a.id));

  tool("list_builds", "List builds (coding checkpoints)",
    "Builds are coding checkpoints: things to build yourself after reading the reads they pair "
    + "with (`after`). Filter by idea (id or words), road (id or name) and/or query words. Each "
    + "build says which reads it pairs with, the language, and the repo or folder to start from. "
    + "Use it to add a hands-on step to a path.",
    z.object({
      idea: z.string().max(LIMITS.text).optional(),
      road: z.string().max(LIMITS.text).optional(),
      query: z.string().max(LIMITS.query).optional(),
      limit: z.number().int().min(1).max(50).optional().describe("Default 20"),
    }),
    (ix, a: { idea?: string; road?: string; query?: string; limit?: number }) => listBuilds(ix, a));

  registerSuggestPath(server, env);

  tool("place_links", "Place links on the map",
    "For links the person pasted (or that you read from a screenshot: look at the image "
    + "yourself, then pass the urls and titles you saw), say whether each is already on the map "
    + "(id) or which road and ideas it is nearest to, with a confidence. The page is NOT fetched; "
    + "matching uses the title, your context text and url words, so give a good title and a "
    + "sentence of context. Returns a ready add-op for make_map_link.",
    z.object({
      links: z.array(z.object({
        url: z.string().max(LIMITS.url),
        title: z.string().max(200).optional(),
        context: z.string().max(400).optional()
          .describe("What the person said about it, or what the post was about"),
      })).min(1).max(LIMITS.links),
    }),
    (ix, a: { links: { url: string; title?: string; context?: string }[] }) =>
      placeLinks(ix, a.links));

  registerLinkTools(server, withIx);
  registerSyncTools(server, env, () => loadIndex(env));
  if (chatgpt) registerChatgptTools(server, withIx);
}

function registerSuggestPath(server: McpServer, env: Env) {
  const title = "Suggest a reading path";
  server.registerTool("suggest_path", {
    title,
    description:
      "Use first when someone wants to learn a topic, asks where to start, or wants a path. "
      + "Given a goal in plain words (e.g. 'understand gradient boosting'), or a road, idea or "
      + "read id, returns an ordered basics-first list of reads with a one-line why each, plus "
      + "gaps (ideas with no read on the map). A step's goes_with lists optional reads beside it "
      + "(helpful ideas, side reads): suggestions, never prerequisites. Pass `known` (read ids, "
      + "idea ids or idea names the person already has) to skip those parts, or `code` (their "
      + "sync code, only if they gave it) to skip what their saved progress says they have read. "
      + "A vague goal returns the roads to pick from.",
    inputSchema: z.object({
      goal: z.string().min(1).max(LIMITS.query),
      code: codeInput.optional(),
      known: z.array(z.string().max(LIMITS.text)).max(LIMITS.items).optional(),
      max_steps: z.number().int().min(1).max(30).optional().describe("Default 15"),
    }),
    annotations: readOnly(title),
  }, async (a: { goal: string; known?: string[]; max_steps?: number; code?: string }) => {
    try {
      const ix = await loadIndex(env);
      const knownIdeas = a.code ? await progressFor(env, ix, a.code) : new Set<string>();
      return ok(suggestPath(ix, a.goal, a.known || [], a.max_steps ?? 15, knownIdeas));
    } catch (e) { return fail(e instanceof Error ? e.message : "failed"); }
  });
}

type WithIx = ReturnType<typeof mapTools>["withIx"];

function registerLinkTools(server: McpServer, withIx: WithIx) {
  const mapTitle = "Make a link that changes their map";
  server.registerTool("make_map_link", {
    title: mapTitle,
    description:
      "Build one link that, when the person opens it in the reading map, shows 'An agent wants "
      + "to: ...' and applies only after they tap Apply. Ops: add (their https links), "
      + "done/undone (read ids; only when they say they finished), focus (road ids or a goal "
      + "id), remove (me: ids), note. Unknown ids and non-https urls are dropped and reported. "
      + "Keep to about 10 ops; max 50.",
    inputSchema: z.object({
      ops: z.array(opSchema).min(1).max(LIMITS.ops).describe("Each item has exactly one key set"),
    }),
    annotations: readOnly(mapTitle),
  }, withIx((ix, a: { ops: unknown[] }) => {
    const r = makeMapLink(ix, a.ops);
    if (!r.url) return { error: "No valid ops left.", dropped: r.dropped };
    return {
      url: r.url, will_do: r.summary, ops: r.ops, dropped: r.dropped.length ? r.dropped : undefined,
      tell_the_person: "Nothing changes until they open the link and tap Apply.",
    };
  }));

  const pathTitle = "Make a shareable path link";
  const checkpoint = z.object({
    after: z.string().max(80).describe("The read id this checkpoint follows"),
    title: z.string().max(200).optional(),
    url: z.string().max(LIMITS.url).optional()
      .describe("https link to the folder or repo to build in"),
    build: z.string().max(80).optional()
      .describe("A build id from list_builds instead of title/url"),
  });
  type PathIn = Parameters<typeof makePathLink>[1];
  server.registerTool("make_path_link", {
    title: pathTitle,
    description:
      "Build a link that shows a named reading path to anyone who opens it: ordered read ids "
      + "from the map (items) plus optional outside links as [url, title, why]. Coding "
      + "checkpoints go in `checkpoints` ({after: a read id, title, url} or {after, build: a "
      + "build id from list_builds}); a build id placed inside `items` also becomes a checkpoint "
      + "after the read before it. Unknown ids and non-https urls are dropped and reported. Max "
      + "50 items and 50 links.",
    inputSchema: z.object({
      name: z.string().min(1).max(LIMITS.name),
      items: z.array(z.string().max(80)).max(LIMITS.items).describe("Read ids, in reading order"),
      links: z.array(z.tuple([
        z.string().max(LIMITS.url), z.string().max(120), z.string().max(200),
      ]))
        .max(LIMITS.links).optional().describe("[https url, title, why]"),
      checkpoints: z.array(checkpoint).max(LIMITS.links).optional()
        .describe("Coding checkpoints in the path"),
      note: z.string().max(LIMITS.note).optional(),
      by: z.string().max(40).optional().describe("Optional name of who made it"),
    }),
    annotations: readOnly(pathTitle),
  }, withIx((ix, a: PathIn) => makePathLink(ix, a)));
}

// ChatGPT deep research / company knowledge expect these two exact tools (OpenAI MCP docs).
function registerChatgptTools(server: McpServer, withIx: WithIx) {
  const searchTitle = "Search (ChatGPT compatibility)";
  server.registerTool("search", {
    title: searchTitle,
    description:
      "Search the reading map; returns {results:[{id,title,url}]}. Same data as search_map.",
    inputSchema: z.object({ query: z.string().min(1).max(LIMITS.query) }),
    annotations: readOnly(searchTitle),
  }, withIx((ix, a: { query: string }) => chatgptSearch(ix, a.query), true));

  const fetchTitle = "Fetch (ChatGPT compatibility)";
  server.registerTool("fetch", {
    title: fetchTitle,
    description: "Fetch one read by id (from search); returns {id,title,text,url,metadata}.",
    inputSchema: z.object({ id: z.string().min(1).max(80) }),
    annotations: readOnly(fetchTitle),
  }, withIx((ix, a: { id: string }) => chatgptFetch(ix, a.id), true));
}
