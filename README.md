# Reading map

I kept seeing "what you should read" posts, saved them, and never opened them again. A list only grows. So I turned the saved links into roads on a map instead.

**[Open the map](index.html)** · it is one static page, no build step, no tracking.

## The idea

- **One road per subject.** The map has 16 roads: classical ML, probability and stats, forecasting, gradient boosting, tabular foundation models, maths for ML, deep learning and LLMs, fine-tuning, tensors and autograd, LLM inference, ML systems at big companies, production and MLOps, shipping a web service, web pages, Python, and shell/Git/editor.
- **Basics first.** Every read lists the ideas it teaches and the ideas it assumes. A read sits after the reads that teach what it needs, so the order is worked out, not guessed.
- **Each read is one whole article.** No chopped-up sections, no time estimates. You read a piece the way its author wrote it and decide where to stop.
- **Core reads and more.** Each road has a few core reads (the main way through). Side and deep reads sit beside them and are optional; a bubble shows "3 core · 28 more".
- **Built from core authors.** Start from the writers whose work you trust, read their pieces whole, and only then fill gaps.
- **Needs something first.** When a read needs an idea taught on another road, its dot is dashed and the card names what to read first. That is what makes it a graph rather than a list.
- **Squares are builds.** A square is a small project to code yourself, paired with a read. Everything else is a read.
- **Your progress stays in your browser.** Tick reads done; nothing is stored on a server. To carry progress to another device, use Sync (a link, a code, or a backup file).

## Files

| File | What it is |
| --- | --- |
| `index.html` | The page. `options/map/app.js` draws the roads from `map.json`. |
| `map.json` | The data: roads, ideas, and the reads with the ideas each one covers and needs. Edit this to change the map. |
| `builds.json` | The build-it-yourself squares. |
| `blocked.json` | Hosts the page hides links to. |
| `core.js`, `graph-atlas.js`, `graph-local.js`, `sync-*.js`, `share-ui.js` | The page's code. No libraries, no build step. |
| `sw.js`, `manifest.webmanifest` | Lets the page install as a phone app and work offline. |
| `skill/build-a-road/SKILL.md` | The recipe for turning your own saved links into a road, written so an AI assistant (or you) can follow it. |
| `connector/`, `plugin/` | The Claude/ChatGPT connector and plugin (see below). |
| `classic.html`, `options/`, `map.js`, `map-v1.json` | Earlier prototypes and the first, classical-ML-only version. Kept for reference; the real page is `index.html`. |

## Make your own

1. Fork this repo.
2. Follow `skill/build-a-road/SKILL.md` with your own saved links, or hand it to an assistant along with them.
3. Replace the roads in `map.json`. Serve the folder (for example `python3 -m http.server`) and open `index.html` to check it, then turn on GitHub Pages (Settings → Pages → deploy from the `main` branch, root folder).

Every link points to the author's own site. The reads belong to their authors; this repo only orders them.


## Use it from Claude or ChatGPT

Add the connector `https://reading-map-mcp.h3-albakar.workers.dev/mcp` (no sign-in; stores nothing unless you turn on sync). In Claude: Customize → Connectors → Add custom connector. In ChatGPT (Plus and up, developer mode): add a custom MCP server, no auth. Then paste links, a screenshot or a goal and ask it to build you a path. If you share your sync code (the map's Sync button), it can also read your progress and save changes to it.
