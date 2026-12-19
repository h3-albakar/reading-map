import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import type { Env } from "./load-map";
import { handleSync } from "./sync-http";
import { registerMapTools } from "./tools";

const INSTRUCTIONS =
  "Helps someone use a public reading map (roads of subjects, ideas, and reads). " +
  "The map links reads by the ideas they teach and need; it has no one right order. " +
  "Offer options and let the person choose (light reads, depth, code). " +
  "Their progress lives in their browser. To change their map or share a path, build a link with make_map_link or make_path_link and hand it over; the person opens it and confirms. " +
  "The map's Sync button can give them a sync code (4 words and 2 digits). Only if they share that code with you, you can read their progress with get_my_progress, " +
  "save changes straight to it with save_my_progress (after they agree to the change), and pass it to suggest_path to skip what they have read. " +
  "Never ask for a code more than once unprompted; if they would rather not use one, the map's 'Open on my phone' link carries progress to another device with nothing stored. " +
  "Use only ids that tools returned. Never invent urls.";

/** `chatgpt` adds the `search` and `fetch` tools ChatGPT's deep research needs (route /chatgpt). */
export function createServer(env: Env, chatgpt = false) {
  const server = new McpServer({ name: "reading-map", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  registerMapTools(server, env, chatgpt);
  return server;
}

const HEALTH = {
  name: "reading-map-mcp", mcp: "/mcp", chatgpt: "/chatgpt",
  stores: "only progress saved under a sync code (SHA-256 of the code as key, 180-day expiry)",
};

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    const sync = /^\/sync\/([^/]+)$/.exec(url.pathname);
    if (sync) return handleSync(request, env, sync[1]);
    if (url.pathname === "/" || url.pathname === "/health") {
      return new Response(JSON.stringify(HEALTH), { headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
    }
    const chatgpt = url.pathname.startsWith("/chatgpt");
    const route = chatgpt ? "/chatgpt" : "/mcp";
    return createMcpHandler(() => createServer(env, chatgpt), { route })(request, env, ctx);
  },
};
