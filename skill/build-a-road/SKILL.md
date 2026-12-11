---
name: build-a-road
description: Turn a pile of saved "you should read this" links into one road on a reading map - basics first, whole articles, ordered by what each read assumes. Use when someone hands over saved links on a subject and wants an order to read them in.
---

# Build a road from saved links

A road is one subject, read in order. Each stop is one whole article. The order comes from what each read teaches and what it assumes, not from when it was saved.

## Steps

1. **Pick the subject and its question.** One road, one sentence: "How a model learns rules from a table, and why it fails on new data." Saved links that do not fit go to another road or wait.
2. **Name the core authors first.** Before searching, list the writers whose work on this subject is known to be good (the people who built the method, the classic textbook authors, the best explainers). Read each candidate piece whole. A topic search alone finds popular pages, not good ones.
3. **List the ideas.** Short ids with plain names: `decision-tree: decision trees`, `bias-variance: bias and variance`. Ten to twenty per road is plenty.
4. **Tag every read.** For each article: `covers` (ideas it teaches well) and `needs` (ideas it assumes you already have). Be honest: a read that only mentions an idea does not cover it.
5. **Order the road.** A read goes after the reads that cover what it needs. Ties go to the shorter, more visual read. Original papers and graduate chapters go last, marked `deep`.
6. **Hang the extras.** A read that only goes deeper on one stop becomes a `side` stop under it. A from-scratch coding guide becomes a `build` stop with the guide linked.
7. **Check the gaps.** For every `needs` idea, something must cover it: earlier on this road, on another road, or in `elsewhere`. If nothing does, find a read for it (back to step 2) or drop the idea.
8. **Write one line per stop.** Why this read, in plain words: what you will see in it, not a summary of it.

## Rules

- Whole articles only. No "read sections 2 to 4" as the stop itself; put that in the why line as a tip.
- No time estimates and no schedule. The map suggests an order; the reader picks.
- Videos and courses are optional extras, never stops.
- Link to the author's own page, never a copy.
- Keep personal notes, ratings and progress out of a map you share.

## Data shape (map.js)

```js
{id: "mlu-random-forest", title: "Random Forest", author: "MLU-Explain",
 url: "https://mlu-explain.github.io/random-forest/", kind: "visual essay",
 covers: ["random-forest", "bagging"], needs: ["decision-tree", "bias-variance"],
 why: "The fix the decision-trees essay promises: many trees, each a little different, voting."}
```

Optional flags: `side: true`, `deep: true`. A build stop is `{build: true, title, guides: [{title, author, url}]}`.
