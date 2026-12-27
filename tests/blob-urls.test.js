// The views that redraw pictures let go of their blob: addresses through
// letGoUrls (js/tickets.js), never with a bare URL.revokeObjectURL: revoked
// while an <img> is still loading it, the load fails and Safari logs it. The
// WebKit run caught the ticket stub doing that (2026-12-12); the pass case and
// bulk add had the same loop.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

for (const file of ["js/views/stub.js", "js/views/passcase.js", "js/views/bulkadd.js", "js/views/bookingsheet.js", "js/views/ticketpart.js"]) {
  test(file + " lets go of its picture addresses through letGoUrls, never mid-load", () => {
    const src = read(file);
    assert.equal(/URL\.revokeObjectURL\(/.test(src), false, file + " revokes a blob: address directly");
    assert.match(src, /letGoUrls\(urls, document\.images\)/);
    assert.match(src, /import \{[^}]*\bletGoUrls\b[^}]*\} from "\.\.\/tickets\.js";/);
  });
}

// The class closed: under js/ the only URL.revokeObjectURL is the one inside letGoUrls.
test("no file under js/ revokes a blob: address except letGoUrls itself", () => {
  const found = [];
  const walk = (dir) => {
    for (const e of readdirSync(new URL("../" + dir, import.meta.url), { withFileTypes: true })) {
      const p = dir + "/" + e.name;
      if (e.isDirectory()) walk(p);
      else if (/\.(m?js|cjs)$/.test(e.name)) {
        read(p).split("\n").forEach((line, i) => {
          if (/revokeObjectURL/.test(line)) found.push(p + ":" + (i + 1) + ": " + line.trim());
        });
      }
    }
  };
  walk("js");
  assert.equal(found.length, 1, "revokeObjectURL outside letGoUrls:\n" + found.join("\n"));
  const src = read("js/tickets.js");
  const start = src.indexOf("export function letGoUrls(");
  const end = src.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, "letGoUrls is in js/tickets.js");
  assert.match(found[0], /^js\/tickets\.js:/);
  assert.ok(src.slice(start, end).includes("revokeObjectURL"), "the one revoke is letGoUrls' own");
});

// A picture's box can be drawn again during any wait. Whether it is still in the page is asked after the last
// one: an address made for a box that is gone is let go mid-load (the WebKit run, 2026-12-24).
test("a ticket picture's address is made only after asking, with no wait in between, whether its box is still there", () => {
  const src = read("js/views/stub.js");
  const slot = src.slice(src.indexOf("export function pictureSlot("));
  const before = slot.slice(0, slot.indexOf("URL.createObjectURL("));
  const asked = before.lastIndexOf("if (!box.isConnected) return;");
  assert.ok(asked > 0, "pictureSlot asks");
  assert.equal(/\bawait\b/.test(before.slice(asked)), false, "a wait after asking");
});

test("the stub lets go of its addresses while its images are still in the page", () => {
  const src = read("js/views/stub.js");
  const close = src.slice(src.indexOf("  function close(restoreFocus"));
  assert.ok(close.indexOf("forget();") < close.indexOf("host.replaceChildren();"));
});

// Without its images letGoUrls cannot know that one is still loading: the optional section's page let go of the last
// version's pictures that way (the slowed WebKit run, 2026-12-26).
// (The player's two that wait LET_GO_MS first are not about an image.)
test("every view that lets go of picture addresses says which images may still be loading them, or waits first", () => {
  const calls = readdirSync(new URL("../js/views", import.meta.url))
    .filter((f) => f.endsWith(".js"))
    .flatMap((f) => [...read("js/views/" + f).matchAll(/\bletGoUrls\(([^;]*)\);/g)].map((m) => [f, m[1]]));
  assert.ok(calls.length >= 6);
  for (const [file, args] of calls) assert.match(args, /, /, file + " names no images");
});
