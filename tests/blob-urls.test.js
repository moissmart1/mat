// The views that redraw pictures let go of their blob: addresses through
// letGoUrls (js/tickets.js), never with a bare URL.revokeObjectURL: revoked
// while an <img> is still loading it, the load fails and Safari logs it. The
// WebKit run caught the ticket stub doing that (2026-12-12); the pass case and
// bulk add had the same loop.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

for (const file of ["js/views/stub.js", "js/views/passcase.js", "js/views/bulkadd.js"]) {
  test(file + " lets go of its picture addresses through letGoUrls, never mid-load", () => {
    const src = read(file);
    assert.equal(/URL\.revokeObjectURL\(/.test(src), false, file + " revokes a blob: address directly");
    assert.match(src, /letGoUrls\(urls, document\.images\)/);
    assert.match(src, /import \{[^}]*\bletGoUrls\b[^}]*\} from "\.\.\/tickets\.js";/);
  });
}
