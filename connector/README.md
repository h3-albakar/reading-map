# Reading map connector (remote MCP)

A small, stateless MCP server so people can use the reading map from Claude or ChatGPT: paste links, a screenshot or a goal, and get back a link that changes their map or shares a path.

**Privacy: it stores nothing unless you turn on sync.** No accounts, no logs of what you ask. With sync on (the map's Sync button), your progress document (done reads and times, un-ticks, your added links, your paths, the current focus) is kept in Cloudflare KV under the SHA-256 of your sync code, never the code itself, and is deleted after 180 days without a write, or at once with "Delete synced copy". The code is the only key: anyone with it can read and change that copy. Otherwise it downloads the public `map.json` (cached in memory for 10 minutes), answers from that, and returns data plus URLs. It never fetches a URL a user gives it (only the one `MAP_URL` set in config), so there is nothing to abuse as a proxy. Links it builds only work when the person opens them in the map and, for changes to their own map, taps Apply.

## Tools

| Tool | What it does |
| --- | --- |
| `search_map(query, limit?)` | Reads, ideas, roads and people (authors) matching the words. |
| `get_read(id)` | One read: what it teaches, what it needs first (with the best read for each), what it unlocks, and `builds_after` (the builds to do after it). Also takes a build id. |
| `list_builds(idea?, road?, query?, limit?)` | Builds (coding checkpoints from the optional `builds.json` next to `map.json`): what each covers, the reads it pairs with (`after`), language and repo. `search_map` also returns matching `builds`. |
| `suggest_path(goal, known?, max_steps?, code?)` | Ordered basics-first reads for a goal, a line on why each, plus gaps. `known` = read ids, idea ids or idea names to skip; `code` = a sync code, to skip the ideas its done reads teach. |
| `place_links(links)` | For each pasted link (or links the chat model read off a screenshot): already on the map (id), or nearest road and ideas with a confidence. Does not fetch the page. |
| `make_map_link(ops)` | `https://h3-albakar.github.io/reading-map/#do=<base64url JSON>`, the existing agent-action format `{"v":1,"ops":[...]}`. Unknown ids and non-https urls are dropped and reported. |
| `make_path_link(name, items, links?, checkpoints?, note?, by?)` | `#path=<base64url JSON>` with `{"v":1,"name","by"?,"note"?,"items":[ids],"links":[[url,title,why]],"checkpoints"?:[{after,title,url,build?}]}`. A build id inside `items` becomes a checkpoint after the read before it. |
| `get_my_progress(code)` | With the person's sync code: done reads (titles, ids), the current focus and its next reads, and each saved path with what is next. |
| `save_my_progress(code, ops)` | With the code and the person's go-ahead: applies `done`, `undone`, `focus`, `add` and `path` (`{name, items}`) straight to the saved progress, returns a summary. Their map picks it up when it next opens or comes back into view. |
| `search(query)`, `fetch(id)` | The two tools ChatGPT's deep research and company-knowledge modes expect. Same data. Served only on the `/chatgpt` route (same worker), so Claude and others do not see them; give ChatGPT the `/chatgpt` URL. |

All tools except `save_my_progress` are read-only. Limits: 50 items, 50 links, 50 ops per call; texts are length-capped; https links only; tracking params stripped.

Screenshots: the chat model reads the image itself and calls `place_links` with what it saw. The server never sees images.

## Run locally

```sh
cd connector
npm install
npm test                      # unit tests for src/map.ts (vitest)
npm run type-check
npx wrangler dev --port 8788  # MCP endpoint: http://localhost:8788/mcp
# to point at a local copy of the map:
python3 -m http.server 8812   # in the repo root, other terminal
npx wrangler dev --port 8788 --var MAP_URL:http://localhost:8812/map.json
npx @modelcontextprotocol/inspector --cli http://localhost:8788/mcp --transport http --method tools/list
```

## Sync endpoints

`GET`, `PUT` and `DELETE /sync/<code>` (code = 4 words from the EFF short list + 2 digits, e.g. `acorn-tiger-flask-pond-42`). PUT takes the progress document the site writes (`sync-doc.js`); anything with another shape, or over 64 KB, is refused. Browsers may call it only from `https://h3-albakar.github.io` or `http://localhost`/`127.0.0.1`. A per-IP limit of 60 requests a minute applies (the `SYNC_LIMIT` rate-limit binding). KV's free tier allows 1,000 writes a day per account; the site writes only after a change (4 s debounce), not on every pull.

## Deploy (owner)

Cloudflare's free Workers plan is enough. Type these yourself, from the repo root:

```sh
cd connector && npm install
npx wrangler login --scopes account:read user:read workers_scripts:write workers_kv:write
npx wrangler kv namespace create SYNC
# copy the id it prints into wrangler.jsonc, replacing PASTE_KV_NAMESPACE_ID_HERE
npx wrangler deploy
npx wrangler logout
```

`workers_kv:write` is the scope that lets wrangler create the KV namespace and bind it; the other three are what deploying a Worker needs. The first deploy asks you to pick a `workers.dev` subdomain and prints the URL, like `https://reading-map-mcp.<your-subdomain>.workers.dev`. The site's `sync-client.js` points at `https://reading-map-mcp.h3-albakar.workers.dev`; change `SERVICE` there if the URL differs. Check sync: `curl -i https://reading-map-mcp.h3-albakar.workers.dev/sync/acorn-tiger-flask-pond-42` answers 404 ("nothing saved"), not 503.

1. Create a free Cloudflare account first if you have none: https://dash.cloudflare.com/sign-up
2. The MCP endpoint is the Worker URL plus `/mcp`. Check it: `npx @modelcontextprotocol/inspector --cli https://reading-map-mcp.<your-subdomain>.workers.dev/mcp --transport http --method tools/list`
3. Put the real URL into `plugin/reading-map/.mcp.json` (replace `<account>`) and into the docs you share.

Config (`wrangler.jsonc` `vars`): `MAP_URL` (where `map.json` lives; `builds.json` is looked up next to it, or set `BUILDS_URL`; a missing builds file is fine) and `SITE_URL` (the map site that links point to). Change them if the site moves.

Browsers calling the endpoint directly are refused by Origin check (DNS-rebinding protection in the Agents SDK); Claude and ChatGPT call from their servers, which send no Origin, so this does not affect them.

## How a person adds it

**Claude** (web, desktop, mobile): Customize, Connectors, Add custom connector, paste `https://reading-map-mcp.<your-subdomain>.workers.dev/mcp`, Add. Custom connectors are available on Free, Pro, Max, Team and Enterprise; Free is limited to one custom connector. On Team and Enterprise an Owner adds it for the organization. Source: https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp (checked 2026-12-11). Menu names move around; the article is the authority.

**ChatGPT**: go to https://chatgpt.com/plugins, press the plus button, choose Add custom MCP server, give it a name and description, enter the same URL (including `/mcp`), set authentication to none, accept the warning, then create it. ChatGPT's custom-MCP support has been a developer-mode feature for Plus and Pro users, and workspace admins control it on Business, Enterprise and Edu; the exact plan list changes, so check https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt and https://developers.openai.com/api/docs/guides/custom-mcp-server (checked 2026-12-11; I could not confirm the plan list from the pages themselves). In a chat, pick the connector with `@`.

**Claude Code**: install the plugin in `../plugin` (see `../plugin/README.md`), or just `claude mcp add --transport http reading-map https://reading-map-mcp.<your-subdomain>.workers.dev/mcp`.

## Docs checked (2026-12-11)

- Cloudflare, remote MCP server (authless, Streamable HTTP, `createMcpHandler`, stateless): https://developers.cloudflare.com/agents/model-context-protocol/guides/remote-mcp-server/
- OpenAI, MCP servers for ChatGPT (`search` and `fetch` are needed for deep research and company knowledge; `readOnlyHint` on other read-only tools): https://developers.openai.com/api/docs/mcp and https://developers.openai.com/plugins/build/mcp-server
- OpenAI, connect and test in ChatGPT: https://developers.openai.com/plugins/deploy/connect-chatgpt
- Claude Code plugins (`plugin.json`, `.mcp.json`, `marketplace.json`): https://code.claude.com/docs/en/plugins-reference and https://code.claude.com/docs/en/mcp
