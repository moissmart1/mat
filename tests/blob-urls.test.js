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
