// sync-http.ts: the browser side of sync: GET, PUT and DELETE /sync/<code>. Only the map site (and
// localhost,
// for development) may call it from a browser. A per-IP rate limit applies when the SYNC_LIMIT
// binding exists.
import { MAX_BYTES } from "./sync-shape";
import { codeOk, deleteDoc, readDoc, tidyCode, writeDoc, type SyncKV } from "./sync-store";

export interface SyncEnv {
  SYNC?: SyncKV;
  SYNC_LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> };
}

const SITE_ORIGIN = "https://h3-albakar.github.io";
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

// No Origin header means a non-browser caller (curl, a script); CORS cannot limit those anyway.
export function originOk(origin: string | null): boolean {
  return !origin || origin === SITE_ORIGIN || LOCAL_ORIGIN.test(origin);
}

function reply(status: number, body: unknown, origin: string | null): Response {
  const headers: Record<string, string> = {};
  headers["content-type"] = "application/json";
  headers["cache-control"] = "no-store";
  headers.vary = "Origin";
  if (origin) {
    headers["access-control-allow-origin"] = origin;
    headers["access-control-allow-methods"] = "GET, PUT, DELETE, OPTIONS";
    headers["access-control-allow-headers"] = "content-type";
    headers["access-control-max-age"] = "86400";
  }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

async function tooMany(request: Request, env: SyncEnv): Promise<boolean> {
  if (!env.SYNC_LIMIT) return false;
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const { success } = await env.SYNC_LIMIT.limit({ key: ip });
  return !success;
}

async function readBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length") || 0) > MAX_BYTES) return undefined;
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BYTES) return undefined;
  try { return JSON.parse(text); } catch { return null; }
}

export async function handleSync(request: Request, env: SyncEnv, rawCode: string) {
  const origin = request.headers.get("origin");
  if (!originOk(origin)) return reply(403, { error: "origin not allowed" }, null);
  if (request.method === "OPTIONS") return reply(204, null, origin);
  const code = /^[A-Za-z0-9-]{1,60}$/.test(rawCode) ? tidyCode(rawCode) : "";
  if (!codeOk(code)) return reply(400, { error: "not a sync code" }, origin);
  if (!env.SYNC) return reply(503, { error: "sync is not set up on this server" }, origin);
  const slowDown = { error: "too many requests, try again in a minute" };
  if (await tooMany(request, env)) return reply(429, slowDown, origin);

  if (request.method === "GET") {
    const doc = await readDoc(env.SYNC, code);
    if (!doc) return reply(404, { error: "nothing saved for this code" }, origin);
    return reply(200, doc, origin);
  }
  if (request.method === "PUT") {
    const body = await readBody(request);
    if (body === undefined) return reply(413, { error: "progress is larger than 64 KB" }, origin);
    const error = await writeDoc(env.SYNC, code, body);
    return error ? reply(400, { error }, origin) : reply(200, { ok: true }, origin);
  }
  if (request.method === "DELETE") {
    await deleteDoc(env.SYNC, code);
    return reply(200, { ok: true }, origin);
  }
  return reply(405, { error: "use GET, PUT or DELETE" }, origin);
}
