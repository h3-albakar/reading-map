// Tests for the installable app: the manifest, its icons, the head tags and the service worker's file list.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root));
const pngSize = path => { const b = read(path); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

test("manifest: standalone, relative paths (works under /reading-map/), icons of the stated sizes", () => {
  const m = JSON.parse(read("manifest.webmanifest"));
  assert.equal(m.name, "Reading map");
  assert.equal(m.short_name, "Reading map");
  assert.equal(m.display, "standalone");
  assert.equal(m.start_url, "./");
  assert.equal(m.scope, "./");
  assert.ok(m.icons.some(i => i.purpose === "maskable"));
  for (const icon of m.icons) {
    assert.ok(!icon.src.startsWith("/"), icon.src + " must be relative");
    const [w, h] = pngSize(icon.src);
    assert.equal(`${w}x${h}`, icon.sizes);
  }
  assert.deepEqual(pngSize("icons/apple-touch-icon.png"), [180, 180]);
});

test("index.html links the manifest and the phone-app tags", () => {
  const html = String(read("index.html"));
  for (const tag of ['rel="manifest" href="manifest.webmanifest"', 'rel="apple-touch-icon"', 'name="theme-color"', 'name="apple-mobile-web-app-capable" content="yes"', 'name="apple-mobile-web-app-status-bar-style"'])
    assert.ok(html.includes(tag), tag);
});

test("service worker caches files that exist, with relative paths, and is registered by the app", () => {
  const sw = String(read("sw.js"));
  const list = JSON.parse(sw.match(/const SHELL = (\[[\s\S]*?\]);/)[1].replace(/,\s*\]/, "]"));
  for (const path of list) {
    assert.ok(!path.startsWith("/"), path + " must be relative");
    if (path !== "./") assert.ok(existsSync(new URL(path, root)), path + " is missing");
  }
  assert.ok(String(read("options/map/app.js")).includes('navigator.serviceWorker.register(new URL("../../sw.js"'));
});
