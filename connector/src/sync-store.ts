// sync-store.ts: keeps progress documents in Cloudflare KV. The key is the SHA-256 of the sync
// code, never the code,
// so the store alone does not reveal anyone's code. Each write resets a 180-day expiry.
import { checkDoc, MAX_BYTES } from "./sync-shape";

export interface SyncKV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export const TTL_SECONDS = 180 * 24 * 60 * 60;
const CODE_RE = /^[a-z]{2,6}-[a-z]{2,6}-[a-z]{2,6}-[a-z]{2,6}-[0-9]{2}$/;

// Same tidying as the site: lower case, any run of other characters becomes one hyphen.
export function tidyCode(code: string): string {
  return String(code || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join("-");
}

export const codeOk = (code: string) => CODE_RE.test(code);

export async function codeKey(code: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
  const hex = [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return "sync:" + hex;
}

export async function readDoc(kv: SyncKV, code: string): Promise<Record<string, unknown> | null> {
  const text = await kv.get(await codeKey(code));
  if (!text) return null;
  try { return checkDoc(JSON.parse(text)); } catch { return null; }
}

// Returns an error message, or "" when saved.
export async function writeDoc(kv: SyncKV, code: string, doc: unknown): Promise<string> {
  const ok = checkDoc(doc);
  if (!ok) return "progress has an unexpected shape";
  const text = JSON.stringify(ok);
  if (new TextEncoder().encode(text).length > MAX_BYTES) return "progress is larger than 64 KB";
  await kv.put(await codeKey(code), text, { expirationTtl: TTL_SECONDS });
  return "";
}

export async function deleteDoc(kv: SyncKV, code: string): Promise<void> {
  await kv.delete(await codeKey(code));
}
