// sync-tools.ts: the two MCP tools that read and save a person's progress by their sync code,
// plus progressFor(), which suggest_path uses to skip what the person has already read.
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { MapIndex } from "./map";
import { getMyProgress, knownIdeas, type Doc } from "./progress-read";
import { saveMyProgress } from "./progress-save";
import type { SyncEnv } from "./sync-http";
import { codeOk, readDoc, tidyCode, writeDoc } from "./sync-store";

const NO_CODE = "That is not a sync code. It is 4 words and 2 digits, like acorn-tiger-flask-pond-42, "
  + "from the Sync button on the map.";
const NOTHING = "Nothing is saved under this code. Ask the person to check it, "
  + "or to tap Sync, then Turn on sync, on the map.";
const SAVED = "Saved. Their map picks it up when it next opens or comes back into view.";

export const codeInput = z.string().min(8).max(60)
  .describe("The person's sync code from the map's Sync button, e.g. acorn-tiger-flask-pond-42");

const text = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data) }] });
const errorText = (e: unknown) => ({ isError: true, ...text({ error: e instanceof Error ? e.message : "failed" }) });

// The saved document for a code. Throws with a message for the assistant when there is none.
async function load(env: SyncEnv, code: string): Promise<Doc> {
  if (!codeOk(tidyCode(code))) throw new Error(NO_CODE);
  if (!env.SYNC) throw new Error("Sync is not set up on this server.");
  const doc = await readDoc(env.SYNC, tidyCode(code));
  if (!doc) throw new Error(NOTHING);
  return doc;
}

// Ideas the person already has, from their saved progress.
export async function progressFor(env: SyncEnv, ix: MapIndex, code: string): Promise<Set<string>> {
  return knownIdeas(ix, await load(env, code));
}

async function readTool(env: SyncEnv, index: () => Promise<MapIndex>, a: { code: string }) {
  try { return text(getMyProgress(await index(), await load(env, a.code))); } catch (e) { return errorText(e); }
}

async function saveTool(env: SyncEnv, index: () => Promise<MapIndex>, a: { code: string; ops: unknown[] }) {
  try {
    const res = saveMyProgress(await index(), await load(env, a.code), a.ops as Record<string, unknown>[]);
    const error = await writeDoc(env.SYNC!, tidyCode(a.code), res.doc);
    if (error) throw new Error(error);
    const dropped = res.dropped.length ? res.dropped : undefined;
    return text({ saved: res.summary, dropped, tell_the_person: SAVED });
  } catch (e) { return errorText(e); }
}

export function registerSyncTools(server: McpServer, env: SyncEnv, index: () => Promise<MapIndex>, opSchema: z.ZodTypeAny) {
  server.registerTool("get_my_progress", {
    title: "Get my saved progress",
    description: "Only when the person has given you their sync code. Returns the reads they have done (titles, ids), "
      + "their current focus with the next reads on it, and each saved path with what is next.",
    inputSchema: z.object({ code: codeInput }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (a: { code: string }) => readTool(env, index, a));

  const path = z.object({ name: z.string().max(80), items: z.array(z.string().max(80)).max(50) });
  const pathOp = z.object({ path: path.describe("Save a named path: read ids in order") });
  server.registerTool("save_my_progress", {
    title: "Save to my progress",
    description: "Only with the person's sync code and their go-ahead. Applies ops straight to their saved progress "
      + "(no confirm card): done / undone (read ids; only reads they say they finished), focus (road ids or a goal id), "
      + "add (their https links), path ({name, items}). Their devices pick it up the next time the map opens or comes back into view.",
    inputSchema: z.object({ code: codeInput, ops: z.array(z.union([pathOp, opSchema])).min(1).max(50) }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (a: { code: string; ops: unknown[] }) => saveTool(env, index, a));
}
