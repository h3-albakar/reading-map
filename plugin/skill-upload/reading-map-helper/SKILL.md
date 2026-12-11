---
name: reading-map-helper
description: Help someone use their reading map. Use when a person asks what to read next, wants a reading path for a goal, wants links added to or ticked off their map, pastes saved links or screenshots to fit in, or wants to share a path. You choose reads and hand back one link that, once the person opens it (and confirms, for changes to their own map), does it for them. No account, nothing stored.
---

# Help a person with their reading map

The map is a static site: `https://h3-albakar.github.io/reading-map/`. The person's progress lives in their browser. You cannot see it and cannot write to it. What you can do is hand them **one link**. When they open it, their map shows "An agent wants to: add 3 links, mark 2 done, set your path to Gradient boosting. Apply?" and changes only if they say yes.

## If the reading-map connector is available, use its tools

Look for these tools (a connector named "reading-map"). They return ids that exist and build the links for you, so you do not hand-encode anything:

- `search_map(query)`: reads, ideas, roads, people. Start here to find ids.
- `get_read(id)`: one read, what it needs first, what it unlocks, and the builds to do after it (also takes a build id).
- `list_builds(idea?, road?, query?)`: builds, the coding checkpoints (see below).
- `suggest_path(goal, known?)`: ordered basics-first reads with a line on why each, plus gaps.
- `place_links(links)`: for pasted links, or links you read off a screenshot (you read the image yourself, then pass the url, title and a sentence of context): already on the map, or which road and ideas they fit, with a confidence.
- `make_map_link(ops)`: the `#do=` link below (changes the person's map after they tap Apply).
- `make_path_link(name, items, links?, checkpoints?, note?)`: the `#path=` link below (shows a named path to anyone who opens it). A build id inside `items` becomes a checkpoint.

No connector? Do the same by hand with the steps and snippets below.

## Steps

1. **Read the map.** Fetch `https://h3-albakar.github.io/reading-map/map.json`. It has `roads` (subjects), `ideas` (concepts, with `needs`), and `items` (reads: `id`, `title`, `author`, `url`, `road`, `role` = stop | side | deep | extra, `covers`, `needs`, `why`).
2. **Ask what they are after, once, if it is not clear.** A goal ("get to gradient boosting"), links they saved, or reads they have finished.
3. **Pick, do not dump.** For a goal: the road or idea that matches, then the few reads that get them there, basics first (a read's `needs` are ideas an earlier read should `cover`). For saved links: one `add` per link, with a short title and one line on why.
4. **Build one link** (snippets below) and give it to them with a plain sentence about what it does. Say that nothing changes until they open it and tap Apply.

## The link

`https://h3-albakar.github.io/reading-map/#do=<base64url of JSON>` where the JSON is:

```json
{"v":1,"ops":[
  {"add":{"url":"https://example.com/post","title":"A short title","why":"One line: why this one","road":"gb"}},
  {"done":"<item id from map.json>"},
  {"undone":"<item id>"},
  {"remove":"me:1a2b3c4d"},
  {"focus":{"roads":["gb","prob"]}},
  {"focus":{"goal":"<idea id or item id>"}},
  {"note":"One line shown to the person"}
]}
```

- `add`: `url` (https only), `title`, `why`, optional `road` (an id from `roads`; omit to file it under "My saved links").
- `done` / `undone`: an item `id` from map.json (or an earlier added link's id).
- `remove`: only for links the person added themselves (ids start `me:`).
- `focus`: `roads` (up to 3 road ids) or `goal` (an idea id or item id; the map works out the path).
- `note`: shown on the confirm card. Keep it to one line.

### Python

```python
import base64, json
ops = {"v": 1, "ops": [
    {"add": {"url": "https://example.com/post", "title": "A short title", "why": "Why this one"}},
    {"focus": {"roads": ["gb"]}},
    {"note": "Start with the first one."},
]}
code = base64.urlsafe_b64encode(json.dumps(ops, separators=(",", ":")).encode()).decode().rstrip("=")
print("https://h3-albakar.github.io/reading-map/#do=" + code)
```

### JavaScript

```js
const ops = { v: 1, ops: [
  { add: { url: "https://example.com/post", title: "A short title", why: "Why this one" } },
  { focus: { roads: ["gb"] } },
  { note: "Start with the first one." },
] };
const code = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(ops))))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
console.log("https://h3-albakar.github.io/reading-map/#do=" + code);
```

## Sharing a path: `#path=`

To hand someone a named path (or share your own), build `https://h3-albakar.github.io/reading-map/#path=<base64url of JSON>`. Opening it only shows the path; it changes nothing on their map.

```json
{"v":1,"name":"Gradient boosting from scratch","by":"optional name","note":"optional one line",
 "items":["<item id from map.json>","<item id>"],
 "links":[["https://example.com/post","A short title","why it is on the path"]]}
```

- `items`: ids from map.json, in reading order, at most 50. Unknown ids are dropped.
- `links`: outside reads as `[https url, title, why]`, at most 50. https only.
- `by` and `note` are optional; leave them out rather than empty.
- `checkpoints` (optional): coding steps inside the path, `[{"after":"<item id>","title":"Build a decision tree","url":"https://github.com/owner/repo/tree/main/dir","build":"<build id, optional>"}]`. `after` is the read it follows; ids not on the map are skipped. Leave the key out when there are none.
- Encode exactly as for `#do=` (base64 of the UTF-8 JSON, `+/` to `-_`, no `=` padding), with the same Python or JavaScript snippet, swapping the object and `#do=` for `#path=`.

## Builds and checkpoints

A **build** is a coding checkpoint: something to build yourself after reading the reads it pairs with. Builds are optional (`https://h3-albakar.github.io/reading-map/builds.json`, or `list_builds`): `{"id","title","url","repo","road","covers","needs","after":["<item id>"],"lang","why","kind":"build"}`. They show on the map as squares next to the reads in `after`; they are never counted as reads and never teach an idea for the map's "ready" logic.

- When a person wants to learn by doing, add a build after the read it pairs with: put its `build` id in `checkpoints`, or give your own `{after, title, url}` (a folder in their repo, say). Use only build ids that `list_builds` or builds.json returned.
- A checkpoint belongs after a read, so a path with only checkpoints is not valid.

## Paths that live in a GitHub repo

A path can sit in a repo as `reading-map-path.json` at the repo root: the same JSON as `#path=` (optionally with `"repo":"owner/name"`), plus a README that lists the steps and a `checkpoints/01-<slug>/` folder with its own README for each checkpoint. The map opens it from a link:

`https://h3-albakar.github.io/reading-map/?path=gh:OWNER/REPO` (add `@branch` for a branch other than the default)

The page shows "Follow / Make my copy", the repo name, its live star count and a "Star on GitHub" link (a person has to star it themselves; the map cannot). To publish: create a public repo, add the files (the map's Paths panel has "Put this path in a repo", which downloads them), and add the GitHub topic `reading-map-path`; it then appears under "Browse shared paths", ranked by stars. You can write the JSON and README for a person, but you cannot create the repo or add the topic for them: tell them to.

## Rules

- Use only ids that exist in map.json. A made-up id is ignored by the map, and you will have promised something that did not happen.
- https links only. Never add a link you did not get from the person or from map.json, and never invent a URL.
- Keep to what they asked. No extra `done` marks "to be tidy", no `remove` of things they did not mention.
- Do not mark something done on a guess. Only when the person says they have read it.
- Keep the link short: around 10 ops at most. For a big pile, give several links.
- Say what the link does in one plain sentence. For a `#do=` link, say they must confirm it.
- Screenshots: read the image yourself, list the links and titles you can actually see, and say what you could not read. Do not guess a url from a blurry thumbnail.
