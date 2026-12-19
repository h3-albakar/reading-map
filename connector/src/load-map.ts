// Fetches and caches the public map (and optional builds) for the tools.
import { indexMap, type MapIndex, type RawMap } from "./map";
import type { SyncEnv } from "./sync-http";

export interface Env extends SyncEnv { MAP_URL?: string; SITE_URL?: string; BUILDS_URL?: string }

const DEFAULT_MAP_URL = "https://h3-albakar.github.io/reading-map/map.json";
const DEFAULT_SITE = "https://h3-albakar.github.io/reading-map/";
const TTL_MS = 10 * 60 * 1000;
const MAX_MAP_BYTES = 5_000_000;

// In-memory cache per isolate. Holds only the public map, never anything about a user (saved progress lives in KV, see sync-store.ts).
let cache: { key: string; at: number; ix: MapIndex } | null = null;

export async function loadIndex(env: Env): Promise<MapIndex> {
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
