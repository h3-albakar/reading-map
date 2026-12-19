// sync-texts.ts: the words the sync tools show an assistant: tool descriptions and error messages.
export const NO_CODE = "That is not a sync code. It is 4 words and 2 digits, "
  + "like acorn-tiger-flask-pond-42, from the Sync button on the map.";
export const NOTHING = "Nothing is saved under this code. Ask the person to check it, "
  + "or to tap Sync, then More ways, then Turn on sync, on the map.";
export const SAVED = "Saved. Their map picks it up when it next opens or comes back into view.";
export const READ_ABOUT = "Only when the person has given you their sync code. "
  + "Returns the reads they have done (titles, ids), "
  + "their current focus with the next reads on it, and each saved path with what is next.";
export const SAVE_ABOUT = "Only with the person's sync code and their go-ahead. "
  + "Applies ops straight to their saved progress (no confirm card): "
  + "done / undone (read ids; only reads they say they finished), focus (road ids or a goal id), "
  + "add (their https links), path ({name, items}). "
  + "Their devices pick it up the next time the map opens or comes back into view.";
