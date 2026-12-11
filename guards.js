// guards.js: checks for links from outside the map (shared paths, links someone added).
// Untrusted input: these never throw.

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch (e) {
    return "";
  }
}

// "https://www.Example.com/a?x=1" -> "example.com/a?x=1": the form blocked entries are compared in.
function bare(url) {
  return String(url || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "");
}

/** Strings from blocked.json's `blocked` list; anything else is dropped. */
export function cleanBlocked(raw) {
  const list = raw && Array.isArray(raw.blocked) ? raw.blocked : [];
  return list.filter(x => typeof x === "string" && x.trim()).map(bare);
}

/** A missing or broken blocked.json blocks nothing. */
export async function loadBlocked(url) {
  try {
    const res = await fetch(url);
    return res.ok ? cleanBlocked(await res.json()) : [];
  } catch (e) {
    return [];
  }
}

/** "example.com" blocks the host and its subdomains;
 *  "example.com/bad/" blocks URLs that start with it. */
export function isBlocked(url, blocked) {
  const host = hostOf(url), full = bare(url);
  const hitsHost = entry => host === entry || host.endsWith("." + entry);
  const hit = entry => (entry.includes("/") ? full.startsWith(entry) : hitsHost(entry));
  return blocked.some(hit);
}

/** A read not in map.json or builds.json: added by the person or by a shared path. */
export function isOffMap(item) {
  return item.id.startsWith("me:") || item.kind === "saved";
}

/** A shared path without its blocked links and checkpoints; `blocked` counts what was taken out. */
export function guardPath(path, blocked) {
  const links = path.links.filter(l => !isBlocked(l[0], blocked));
  const checkpoints = path.checkpoints.filter(c => !isBlocked(c.url, blocked));
  const before = path.links.length + path.checkpoints.length;
  const after = links.length + checkpoints.length;
  return { ...path, links, checkpoints, count: path.items.length + after, blocked: before - after };
}
