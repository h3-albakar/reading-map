// guards.js: guards for links that come from outside the map (a shared path, or a link someone added).
// Plain functions, no DOM. blocked.json lists hosts ("example.com") and URL prefixes ("example.com/bad/").
// The input is untrusted, so bad URLs and a broken blocked.json are handled, never thrown.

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

/** A host entry blocks the host and its subdomains; an entry with a "/" blocks URLs that start with it. */
export function isBlocked(url, blocked) {
  const host = hostOf(url), full = bare(url);
  const hit = entry => entry.includes("/") ? full.startsWith(entry) : host === entry || host.endsWith("." + entry);
  return blocked.some(hit);
}

/** A read that is not in map.json or builds.json: a link the person added, or one a shared path brought in. */
export function isOffMap(item) {
  return String(item.id).startsWith("me:") || item.kind === "saved";
}

/** A shared path without its blocked links and checkpoints; `blocked` counts what was taken out. */
export function guardPath(path, blocked) {
  const links = path.links.filter(l => !isBlocked(l[0], blocked));
  const checkpoints = path.checkpoints.filter(c => !isBlocked(c.url, blocked));
  const before = path.links.length + path.checkpoints.length;
  const after = links.length + checkpoints.length;
  return { ...path, links, checkpoints, count: path.items.length + after, blocked: before - after };
}
