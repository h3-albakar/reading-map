// make-icons.mjs: draws the app icons (a small metro line of three stops on the map's green) as PNG
// files in icons/.
// Run from the repo root: node tools/make-icons.mjs. No libraries: pixels by hand, PNG written with
// zlib.
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";

const GREEN = [47, 111, 94];    // --acc in options/map/style.css
const WHITE = [255, 255, 255];
// The mark in a 0..1 square: a bent line through three stops.
const STOPS = [[0.28, 0.68], [0.5, 0.4], [0.72, 0.6]];

function crc32(bytes) {
  let c = ~0;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

// Average of 4 samples inside the pixel, so edges are not jagged.
function smooth(colourAt, x, y, size) {
  const sum = [0, 0, 0];
  for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
    const c = colourAt((x + ox) / size, (y + oy) / size);
    for (let i = 0; i < 3; i++) sum[i] += c[i] / 4;
  }
  return sum.map(Math.round);
}

function png(size, colourAt) {
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = [0];   // filter type 0 for each row
    for (let x = 0; x < size; x++) row.push(...smooth(colourAt, x, y, size));
    rows.push(Buffer.from(row));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);   // 8-bit RGB
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const pixels = deflateSync(Buffer.concat(rows));
  const end = chunk("IEND", Buffer.alloc(0));
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", pixels), end]);
}

function distToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

// scale < 1 shrinks the mark toward the centre (maskable icons need a safe margin).
function mark(scale) {
  return (x, y) => {
    const u = 0.5 + (x - 0.5) / scale, v = 0.5 + (y - 0.5) / scale;
    const nearFirst = distToSegment(u, v, STOPS[0], STOPS[1]) < 0.035;
    const onLine = nearFirst || distToSegment(u, v, STOPS[1], STOPS[2]) < 0.035;
    const onStop = STOPS.some(([sx, sy]) => Math.hypot(u - sx, v - sy) < 0.075);
    return onLine || onStop ? WHITE : GREEN;
  };
}

mkdirSync("icons", { recursive: true });
writeFileSync("icons/icon-192.png", png(192, mark(1)));
writeFileSync("icons/icon-512.png", png(512, mark(1)));
writeFileSync("icons/icon-maskable-512.png", png(512, mark(0.75)));
writeFileSync("icons/apple-touch-icon.png", png(180, mark(1)));
console.log("wrote icons/ (192, 512, maskable 512, apple-touch 180)");
