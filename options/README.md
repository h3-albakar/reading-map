# Shared foundation: interfaces for the UI variants

Static, no build step, no libraries. Everything is ES modules served as-is.

- **`options/map/` is the main one**: one page with two modes of the same map (Overview = graph-atlas.js, Focus = graph-local.js), one search, one card, one filter set, and shareable paths. `a/`, `b/`, `c/`, `graph-local/`, `graph-atlas/` are kept as earlier explorations.
- `map.json` (schema `reading-map/1`): `roads[{id,name,q}]`, `ideas[{id,name,needs}]`, `items[{id,title,author,url,road,role,order,kind,covers,needs,why,year?,venue?}]`.
  `role` is `stop | side | deep | extra`; `kind` is one of: article, visual-essay, interactive, video, series, course, book-chapter, paper, docs, game, repo (user-added links use `saved`). `order` may be null.
- `node validate.mjs map.json [builds.json]` checks it (and the optional builds file). `node --test tests/*.mjs` runs the tests (`node --test tests/` does not work on Node 21+, and bare `node --test` also picks up the connector's TypeScript tests).
- CSS the graph reads (all optional, with fallbacks): `--fg --card --mut --line --acc` and per-road colours `--r-<roadId>`.

## core.js

```js
import { loadMap } from "./core.js";
const RM = await loadMap("map.json");   // also accepts an already-parsed map object
```

`RM.data` (arrays/maps are mutated in place after changes, so keep the reference and re-read after `on()` fires):
`roads` (adds virtual `{id:"mine", name:"My saved links", q:"Things you added yourself."}` once any link is added), `ideas`, `items` (map items + added), `byId`, `roadById`, `ideaById`, `ideaName(id)`.

Progress (localStorage key `rm:reading-map`; state `{done:{id:ts}, added:[item], skipped:{id:ts}}`). Available as `RM.x` and `RM.progress.x`:
`isDone(id)`, `tick(id, on=true)`, `skip(id, on=true)`, `isSkipped(id)`, `doneCount()`, `state()` (a copy).

Links you add yourself:
`addLink({url, title?, why?, road?}) -> item` (id `"me:"+8 hex of url`, `kind:"saved"`, `road` default `"mine"`, `role:"stop"`, no covers/needs, always status `ready`, has `added_at`). Same url returns the existing item. Throws if the url is not http(s). `removeLink(id)`.

Reading logic:
- `status(item)` -> `"done" | "ready" | "needs"`; `missing(item)` -> idea ids not yet taught by a done read.
- `readFirst(item)` -> `[{idea, teacher}]`, one per missing idea; `teacher` is the best read (another road preferred), or null.
- `unlocks(item)` -> number of not-done reads that become ready once this one is done.
- `nextUp({n=3, roads?})` -> items: added not-done items first (newest first), then ready main stops by rank, one per road first, skipped ones last. `roads` filters map items only.
- `focusPath(goals)` -> ordered items (and `{gap: ideaId}` entries) to read basics-first; `goals` = road ids and/or idea ids. Skips ideas already covered by done reads. Has the cycle guard.
- `pathIds(roadIds)` -> ordered item ids of that path, gaps dropped (feed to `graph.highlight`).
- `search(q)` -> items; AND match over title, author, venue, kind, road name, idea names.

Sync without files or a server: the link carries the progress.
- `syncLink()` -> `"#p=<base64url>"`, a compact, order-independent state: each done/skipped map item as a 5 char base36 hash of its id, times as minute deltas, added links as `[url, minutes, title, why, road]`. On decode, hashes map back to ids through the current `map.json` (unknown ones ignored; on a collision the first item wins). Build the full URL yourself: `location.href.split("#")[0] + RM.syncLink()`. So `map.json` can be reordered, regrouped or trimmed freely, as long as item ids stay stable. The old `#sync=` full-JSON form is still accepted.
- `takeHash(hash = location.hash)` -> merged count, or `null` if the hash held no `p=`/`sync=`/`do=`; merges once and clears the hash. Call on page load. A `do=` is parked, not applied (see agent action links).
- `keepHash({delay=400})` -> stop function. Keeps the page URL's hash equal to the current progress (debounced `history.replaceState`), so bookmarking, "Add to Home Screen" or sharing the URL carries progress. Does nothing while the state is empty.
- `exportFile()` -> `Blob` (JSON); `importFile(text)` -> merged count (0 on bad input). Kept as the small "Backup file" fallback.
- Merge = union; newer timestamp wins for done/skipped (a link's minute-rounded stamps never beat a newer local one); added links by id; unknown ids and non-http urls are ignored. Known limit: a merge never removes, so opening an old bookmark can bring back something you un-ticked.

`/qr.js`: `qrSvg(text) -> "<svg…>"` and `qrMatrix(text, "M"|"L")`. Byte mode, versions 1-40, M (switches to L above version 14 so the code stays scannable). A small MIT-style re-implementation of the Project Nayuki design, credited in the file; checked by decoding its output with OpenCV for 5 to 2900 byte inputs.

`/share-ui.js` is the DOM glue the three options share: `initSharing(RM, {toast, onFocus})` (merge a link, keep the URL up to date, show the agent confirm card), `showQR`, `copyLink`, `backupControls`, `renderParsed` (the parsed paste list), `confirmOps`.

Pasted text:
- `parseLinks(text)` -> `[{url, title, context, onMap: itemId|null, alreadyAdded}]`. Finds `https://` links, `www.` links, bare domains with a known TLD (`example.com/post`, `lnkd.in/x`, `bit.ly/x`), markdown `[title](url)` links and `(url)` wrapped ones; strips trailing punctuation; drops `utm_*` and similar params; dedupes by scheme-less, `www`-less, slash-less url. `title` is the markdown text, else the sentence around the link (or the line above, for a bare "Link: url" line), emoji and list markers removed, about 80 characters. `context` is that sentence. Short links (`lnkd.in`) cannot be matched to the map, since they are not followed. `normUrl(u)` is the comparison key.

Sync code (optional, needs the connector Worker): the header's Sync button opens `sync-ui.js`: "Send to my phone" (the `#p=` link and QR above, nothing stored), a sync code, the backup file and a privacy note.
- `sync-code.js`: `makeCode()` -> 4 words from `sync-words.js` (EFF short list, 1295 words) + 2 digits, about 48 bits; `tidyCode`, `isCode`.
- `sync-doc.js` (pure): `makeDoc(state, undone, focus)` is what is uploaded (`{v:1, at, done, skipped, undone, added, paths, active, focus?}`); `planPull` merges a pulled copy: done marks union, newest time wins, and `undone` (un-tick times) beats an older tick, so un-ticks travel too.
- `sync-client.js`: `GET/PUT/DELETE {worker}/sync/<code>` and `syncRound` (pull, `RM.merge`, push only when this browser changed). `sync-run.js`: a round on load, on coming back into view (at most every 30 s) and 4 s after a change; `turnOn`, `turnOff`. `sync-ui-code.js`: the code part of the dialog; `#code=<code>` links open the dialog with the code filled in (it still needs a tap). On localhost `?syncbase=http://localhost:8788` points at a local Worker.
- `RM.merge(state)` is exported for this.

Agent action links (`#do=`): a normal AI agent can change a person's map without a server.
- `#do=<base64url JSON>` with `{"v":1,"ops":[{"add":{url,title,why,road?}},{"remove":id},{"done":id},{"undone":id},{"focus":{"roads":[…]}|{"goal":ideaOrItemId}},{"note":"…"}]}`. At most 100 ops.
- `takeHash` parks the cleaned ops: `RM.pendingOps()` -> `{ops, text, notes, ignored}` or `null`, where `text` reads "add 3 links, mark 2 done, set your path to Gradient boosting". The UI shows a confirm card ("An agent wants to: … Apply?"); links can come from anyone, so nothing is applied without a tap. `RM.clearPending()` drops it.
- `applyOps(ops)` -> `{added, removed, done, undone, focus: {roads, name}|null, notes, ignored, summary}`. Unknown ids, non-https urls and `remove` of curated reads are ignored. A `goal` becomes the roads its basics-first path runs through (at most 3); the UI switches its path to `focus.roads`.
- The skill for agents is `skill/reading-map-helper/SKILL.md`: read `map.json`, pick reads for the person's goal, hand back one `https://h3-albakar.github.io/reading-map/#do=…` link.

`RM.on(fn)` -> unsubscribe function; fn fires after tick/skip/add/remove/import.
`RM.bestTeacher(idea, exceptRoad?)` and `RM.rank(item)` are exposed for graph code.

## graph.js

```js
import { mountGraph } from "./graph.js";
const g = mountGraph(document.getElementById("graph"), RM, {
  roads: ["ml", "gb", "prob"],            // road ids to show ("mine" for saved links)
  onTap: item => openCard(item),          // tap or Enter on a node
  height: 480,                            // px or CSS string; default: container height, else min(68vh,640px)
});
g.highlight(RM.pathIds(["gb"]));          // thick ordered path, rest dimmed; highlight([]) clears
g.focus(item.id);                         // pan to a node with a pulse
g.setRoads(["ml"]); g.fit(); g.destroy();
```

Nodes are `role:"stop"` items of the given roads (user-added "mine" items float freely). Road lines are strong springs; links from a read to a teacher of an idea it needs on another road are weak. Done = filled, needs-first = dashed ring. Capped at 120 nodes (first roads win). Redraws status on `RM.on`. Pan, wheel zoom, pinch, drag; labels hide when zoomed out; with `prefers-reduced-motion` the layout settles before paint. `buildGraph` and `makeSim` are also exported (pure, no DOM).

## options/map (one page, two modes)

Files: `index.html`, `style.css`, `app.js`. Opens in Overview (the atlas). Tapping a read glides into Focus on it; a read's card in Overview also has a Focus button. The `Overview` button returns to the atlas exactly as it was (it stays mounted, camera and goal kept). Search: reads and people open Focus; roads and goals (ideas) open the Overview. Next read prefers the road you are in. `?c=<item id>` opens Focus on that read.
Filters (roads, format, status) apply to both views: `A.setFilters({roads, kinds, status})`, `L.setFilters(...)`. Graph module changes: Local's "Path to here" switches off on any new centre and has `setMarks(ids)` (numbered badges); Atlas has `showPath(ids, label)`, `onTap`, `onGoal(null)` whenever a goal is dropped, road/status filters, whole-road fit on phones, and a layout orientation decided by width (so a card opening under it does not flip it).

## Paths (core.js)

A person can keep several named paths: `RM.paths.{list,get,active,setActive,create,rename,remove,add,addToActive,drop,move,has,link}`. A stored path is `{id, name, items:[item id], by, note, at, followed}`; items are map ids or your own added links (`me:...`). Stored in the same localStorage state (`paths`, `active`); old states load unchanged.

Share link, exactly: `#path=<base64url(JSON)>` with `{"v":1,"name":"...","by":"opt","note":"opt","items":["<item id>",...],"links":[["https://url","title","why"],...]}`.
- `RM.pathLink(path)` -> `"#path=..."` (prepend the page URL yourself). Your own added links in a path are written as `links`.
- `RM.parsePath(str)` (full URL, `#path=...` or bare code) -> `{v, name, by, note, items (known ids only), links, unknown (ids not on this map), count}` or `null`.
- `RM.addPath({name, items, links, by, note, followed})` saves one. Links become your own added links (road `mine`), placed in order after the items (the format has no position field, so a link cannot sit between items). Same name and items twice returns the first. Unknown ids are skipped (`skipped` on the result).
- `takeHash` parks a `#path=` (`RM.pendingPath()`, `RM.clearPendingPath()`); the page shows "Path: name (n reads), Follow / Make my copy / Close". Follow saves it (`followed:true`) and lights it on the map (numbered across roads in Overview, numbered badges and a step strip in Focus); Make my copy saves a renamed copy and opens the path panel.
- `#do=` accepts `{"path":{name, items, links, by?, note?}}`; `applyOps` adds it after the usual confirm card ("add the path "X" (n reads)"). `res.paths` lists what was added.
- Sync: paths ride in the `#p=` progress link, compactly (`pa`: `[name, items, by, note, followed]`, items as the same 5 char hashes, own links as `~` + 8 hex). Merge never removes and de-duplicates by id or by name plus items.

## Builds (coding checkpoints)

`builds.json` (optional, next to `map.json`; `loadMap` fetches it when given a url, or take `loadMap(map, {builds})`): `{"version":"reading-map-builds/1","builds":[{id,title,author,url,repo,road,covers,needs,after:[item ids],lang,why,kind:"build"}]}`. Checked by `node validate.mjs map.json builds.json` (ids unique and not clashing with item ids; ideas, items and roads exist; https url; `kind` "build").

A build is a coding checkpoint: build X yourself after reading the reads in `after`. In `RM.data` it is an item with `kind:"build"` and `role:"build"`, so `data.items`, `byId`, `status`, filters and search see it, but it is never a read: it is not in `nextUp`, `focusPath`, `bestTeacher` or `unlocks`, and a build that `covers` an idea does not teach it. `RM.data.builds` lists the curated ones; `RM.buildsAfter(readId)` and `RM.listBuilds({idea, road, query})` find them. They can be ticked done, added to a path (by id) and are part of the `#p=` sync link like any item.

Your own checkpoints: `RM.addCheckpoint({after: <read id>, title, url})` adds an item of kind `build` (id `me:` + hash of the url, on the road of that read, `after:[read]`, never under "My saved links"); `RM.removeLink(id)` removes it. `RM.paths.add(pathId, itemId, afterId?)` can insert after a step.

Path JSON gains optional `"checkpoints":[{"after":"<item id>","title":"...","url":"https://github.com/owner/repo/tree/main/dir","build":"<build id, optional>"}]`, and optional `"repo":"owner/name"`. `RM.pathLink`/`RM.pathObject` write a build (curated or your own) that sits in a path as a checkpoint after the read before it; `RM.parsePath`/`RM.parsePathObj` return `checkpoints` (unknown `after` ids skipped) and `count` includes them; `RM.addPath` puts each checkpoint right after its read. `RM.parsePathObj(obj)` takes the JSON as an object; `RM.offerPath(parsed)` parks it for the Follow banner.

## Paths in a GitHub repo (repo.js)

A repo holds `reading-map-path.json` at its root (the path JSON above) and the map opens it with `?path=gh:owner/repo[@branch]` (default branch via `raw.githubusercontent.com/owner/repo/HEAD/reading-map-path.json`). The banner shows the repo, its live star count (`api.github.com/repos/owner/repo`, cached in sessionStorage, failures ignored) and a "Star on GitHub" link; the map cannot star for anyone.

`repo.js` (pure, no DOM): `parseGh`, `bases(search, hostname)`, `fetchRepoPath`, `fetchStars`, `searchRepos` (GitHub search `topic:reading-map-path` by stars, unauthenticated, friendly rate-limit message), `repoFiles(pathObject, byId, {owner, repo})` -> `{json, readme, checkpoints:[{dir, readme}]}`, `zipFiles`. **Test hook:** `?ghbase=<url>` replaces raw.githubusercontent.com and `?ghapi=<url>` replaces api.github.com, honoured only when the page is on localhost / 127.0.0.1 (tests serve fake files from `tests/fixtures/gh-raw` and `tests/fixtures/gh-api`).

In `options/map/`: Paths, then "Browse shared paths" (search results plus `featured.json`, a list of `{repo, description?}`, empty for now); in a path, the ＋▣ button on a step adds a checkpoint (pick a build or give a title and link); "Put this path in a repo" shows and downloads `reading-map-path.json`, a README.md and one README per checkpoint folder (`checkpoints/01-slug/`), or all of it as a .zip, and says to add the topic `reading-map-path`. Nothing writes to GitHub.
