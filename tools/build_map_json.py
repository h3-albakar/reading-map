#!/usr/bin/env python3
"""One-off: convert the lab's data/map-data.js (window.DATA = {...};) into map.json.

Usage: python3 tools/build_map_json.py path/to/map-data.js [out.json]
"""
import json, re, sys
from pathlib import Path

SRC = Path(sys.argv[1])
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else Path(__file__).resolve().parent.parent / "map.json")
# The lab data has four idea cycles; these edges are the backwards ones (the idea on the left should not need the one on the right).
DROP_EDGES = {("backprop", "language-model"), ("broadcasting", "tensor-ops"), ("css-selectors", "css-box-model"), ("js-functions", "dom-events")}
KIND = {"visual essay": "visual-essay", "book chapter": "book-chapter"}

text = SRC.read_text(encoding="utf-8")
data = json.loads(re.search(r"window\.DATA\s*=\s*(\{.*\})\s*;?\s*$", text, re.S).group(1))

roads = [{"id": r["id"], "name": r["name"], "q": r.get("q", "")} for r in data["roads"]]
ideas_all = {i["id"] for i in data["ideas"]}
ideas = [{"id": i["id"], "name": i["name"], "needs": [n for n in i.get("needs", []) if n in ideas_all and (i["id"], n) not in DROP_EDGES]} for i in data["ideas"]]

items = []
for it in data["items"]:
    if not it.get("url"):
        continue
    o = {k: it.get(k) for k in ("id", "title", "author", "url", "road", "role", "order")}
    o["kind"] = KIND.get(it.get("kind"), it.get("kind"))
    o["covers"] = [c for c in it.get("covers", []) if c in ideas_all]
    o["needs"] = [c for c in it.get("needs", []) if c in ideas_all]
    o["why"] = it.get("why") or ""
    if it.get("year"):
        o["year"] = it["year"]
    if it.get("venue"):
        o["venue"] = it["venue"]
    items.append(o)

out = {"schema": "reading-map/1", "title": "Reading map", "updated": "2026-12-11", "roads": roads, "ideas": ideas, "items": items}
OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(f"{OUT}: {len(roads)} roads, {len(ideas)} ideas, {len(items)} items")
