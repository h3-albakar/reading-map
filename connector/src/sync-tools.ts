// sync-tools.ts: the two MCP tools that read and save a person's progress by their sync code,
// plus progressFor(), which suggest_path uses to skip what the person has already read.
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { MapIndex } from "./map";
import { saveOpSchema } from "./op-schema";
import { getMyProgress, knownIdeas, type Doc } from "./progress-read";
import { saveMyProgress } from "./progress-save";
import type { SyncEnv } from "./sync-http";
import { codeOk, readDoc, tidyCode, writeDoc } from "./sync-store";
import { NO_CODE, NOTHING, READ_ABOUT, SAVE_ABOUT, SAVED } from "./sync-texts";

type Index = () => Promise<MapIndex>;

// Saving can overwrite: "undone" removes a done mark and "focus" replaces the current focus.
export const READ_ANNOTATIONS = {
  title: "Get my saved progress", readOnlyHint: true, destructiveHint: false,
  idempotentHint: true, openWorldHint: false,
};
export const SAVE_ANNOTATIONS = {
  title: "Save to my progress", readOnlyHint: false, destructiveHint: true,
  idempotentHint: false, openWorldHint: false,
};

export const codeInput = z.string().min(8).max(60)
  .describe("The person's sync code from the map's Sync button, e.g. acorn-tiger-flask-pond-42");

function text(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}
function errorText(e: unknown) {
  const message = e instanceof Error ? e.message : "failed";
  return { isError: true, ...text({ error: message }) };
}

// The tidy code and its saved document. Throws with a message for the assistant when there is none.
async function load(env: SyncEnv, code: string): Promise<{ tidy: string; doc: Doc }> {
  const tidy = tidyCode(code);
  if (!codeOk(tidy)) throw new Error(NO_CODE);
  if (!env.SYNC) throw new Error("Sync is not set up on this server.");
  const doc = await readDoc(env.SYNC, tidy);
  if (!doc) throw new Error(NOTHING);
  return { tidy, doc };
}

// Ideas the person already has, from their saved progress.
export async function progressFor(env: SyncEnv, ix: MapIndex, code: string): Promise<Set<string>> {
  const { doc } = await load(env, code);
  return knownIdeas(ix, doc);
}

async function readTool(env: SyncEnv, index: Index, a: { code: string }) {
  try {
    const { doc } = await load(env, a.code);
    return text(getMyProgress(await index(), doc));
  } catch (e) { return errorText(e); }
}

async function saveTool(env: SyncEnv, index: Index, a: { code: string; ops: unknown[] }) {
  try {
    const { tidy, doc } = await load(env, a.code);
    const res = saveMyProgress(await index(), doc, a.ops as Record<string, unknown>[]);
    const error = await writeDoc(env.SYNC!, tidy, res.doc);
    if (error) throw new Error(error);
    const dropped = res.dropped.length ? res.dropped : undefined;
    return text({ saved: res.summary, dropped, tell_the_person: SAVED });
  } catch (e) { return errorText(e); }
}

export function registerSyncTools(server: McpServer, env: SyncEnv, index: Index) {
  server.registerTool("get_my_progress", {
    title: "Get my saved progress",
    description: READ_ABOUT,
    inputSchema: z.object({ code: codeInput }),
    annotations: READ_ANNOTATIONS,
  }, (a: { code: string }) => readTool(env, index, a));

  const path = z.object({ name: z.string().max(80), items: z.array(z.string().max(80)).max(50) });
  const pathOp = z.object({ path: path.describe("Save a named path: read ids in order") });
  const ops = z.array(z.union([pathOp, saveOpSchema])).min(1).max(50);
  server.registerTool("save_my_progress", {
    title: "Save to my progress",
    description: SAVE_ABOUT,
    inputSchema: z.object({ code: codeInput, ops }),
    annotations: SAVE_ANNOTATIONS,
  }, (a: { code: string; ops: unknown[] }) => saveTool(env, index, a));
}
