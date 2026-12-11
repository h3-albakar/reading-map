# Reading map

I kept seeing "what you should read" posts, saved them, and never opened them again. A list only grows. So I turned the saved links into roads on a map instead.

**[Open the map](index.html)** · it is one static page, no build step, no tracking.

## The idea

- **One road per subject.** This repo has the classical ML part: trees and forests, then gradient boosting.
- **Basics first.** Every read lists the ideas it teaches and the ideas it assumes. A read sits after the reads that teach what it needs, so the order is worked out, not guessed.
- **Each stop is one whole article.** No chopped-up sections, no time estimates. You read a piece the way its author wrote it and decide where to stop.
- **Built from core authors.** Start from the writers whose work you trust (here: MLU-Explain, Terence Parr and Jeremy Howard at explained.ai, the ISLP authors, the library docs), read their pieces whole, and only then fill gaps.
- **Reads better after.** When a stop needs an idea taught on another road, its node gets a ring and names the read to do first. That is what makes it a graph rather than a list.
- **Side stops, build stops, originals.** Side stops go deeper on the stop above them and are optional. Diamonds are build-it-yourself stops with a guide. The last stops are the original papers.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The page. Draws the roads from `map.js`. |
| `map.js` | The data: roads, stops, and the ideas each stop covers and needs. Edit this to change the map. |
| `skill/build-a-road/SKILL.md` | The recipe for turning your own saved links into a road, written so an AI assistant (or you) can follow it. |

## Make your own

1. Fork this repo.
2. Follow `skill/build-a-road/SKILL.md` with your own saved links, or hand it to an assistant along with them.
3. Replace the roads in `map.js`. Open `index.html` to check it, then turn on GitHub Pages (Settings → Pages → deploy from the `main` branch, root folder).

Every link points to the author's own site. The reads belong to their authors; this repo only orders them.


## Use it from Claude or ChatGPT

Add the connector `https://reading-map-mcp.h3-albakar.workers.dev/mcp` (no sign-in; stores nothing unless you turn on sync). In Claude: Customize → Connectors → Add custom connector. In ChatGPT (Plus and up, developer mode): add a custom MCP server, no auth. Then paste links, a screenshot or a goal and ask it to build you a path. If you share your sync code (the map's Sync button), it can also read your progress and save changes to it.
