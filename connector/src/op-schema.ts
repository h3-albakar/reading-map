// The op shapes the tools accept. make_map_link takes all of them; save_my_progress takes only
// the ones it can save (no remove, no note), so its schema does not promise more than it does.
import { z } from "zod";
import { LIMITS } from "./map";

const add = z.object({
  url: z.string().max(LIMITS.url),
  title: z.string().max(200).optional(),
  why: z.string().max(300).optional(),
  road: z.string().max(60).optional(),
}).optional().describe(
  "Add a link the person gave you. https only. road = a road id, or omit for 'My saved links'.");

const done = z.string().max(80).optional()
  .describe("Mark a read done. Only when the person says they finished it. "
    + "A read id from the map.");
const undone = z.string().max(80).optional().describe("Mark a read not done.");
const focus = z.object({
  roads: z.array(z.string().max(60)).max(3).optional(),
  goal: z.string().max(80).optional(),
}).optional().describe("Set the person's path: up to 3 road ids, or goal = an idea id or read id.");

/** Ops for make_map_link (a link the person opens and confirms). */
export const opSchema = z.object({
  add,
  remove: z.string().max(40).optional()
    .describe("Remove a link the person added earlier (id like me:1a2b3c4d). "
      + "Never a curated read."),
  done, undone, focus,
  note: z.string().max(200).optional().describe("One line shown on the confirm card."),
});

/** Ops for save_my_progress: only what progress-save.ts applies. */
export const saveOpSchema = z.object({ add, done, undone, focus });
