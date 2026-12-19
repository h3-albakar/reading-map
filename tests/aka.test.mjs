import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validate } from "../validate.mjs";

const MAP = JSON.parse(readFileSync(new URL("../map.json", import.meta.url), "utf8"));

test("every road has aka words, and validate accepts them", () => {
  assert.ok(MAP.roads.every((r) => Array.isArray(r.aka) && r.aka.length));
  assert.deepEqual(validate(MAP), []);
});
test("validate rejects a bad aka", () => {
  const bad = structuredClone(MAP);
  bad.roads[0].aka = "stats";
  assert.ok(validate(bad).some((e) => /aka must be an array/.test(e)));
});
