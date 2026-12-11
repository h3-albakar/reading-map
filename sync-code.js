// sync-code.js: make, tidy and check sync codes like "maple-otter-crisp-lunar-42".
// 4 words from a 1295-word list plus 2 digits: about 1295^4 * 100 = 2.8e14 codes (48 bits).
import { WORDS } from "./sync-words.js";

const CODE_RE = /^[a-z]{2,6}-[a-z]{2,6}-[a-z]{2,6}-[a-z]{2,6}-[0-9]{2}$/;

// A random whole number from 0 to n - 1, from the browser's (or Node's) secure random source.
function randomBelow(n) {
  // Throw away the top sliver so every number is equally likely.
  const limit = Math.floor(2 ** 32 / n) * n;
  const box = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(box);
    if (box[0] < limit) return box[0] % n;
  }
}

export function makeCode() {
  const words = [];
  for (let i = 0; i < 4; i++) words.push(WORDS[randomBelow(WORDS.length)]);
  const digits = String(randomBelow(100)).padStart(2, "0");
  return words.join("-") + "-" + digits;
}

// What a person typed -> the code's one written form: lower case, single hyphens, no spaces.
export function tidyCode(text) {
  const parts = String(text || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return parts.join("-");
}

export function isCode(text) {
  const parts = tidyCode(text).split("-");
  if (!CODE_RE.test(parts.join("-"))) return false;
  return parts.slice(0, 4).every(w => WORDS.includes(w));
}
