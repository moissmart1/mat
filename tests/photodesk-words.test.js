/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Photos (js/views/photodesk.js, css/photodesk.css), look A, the contact
// sheet, read as source: every word it shows is in WORDS and is one of the
// standard ones (none of the words the look took away), every line and name
// goes in with textContent, the paper stays square and printed, and neither
// file touches the store's writers. Made-up data only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WORDS } from "../js/views/photodesk.js";

const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const VIEW = read("js/views/photodesk.js");
const CSS = read("css/photodesk.css");
const code = (src) => src.split("\n").filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l)).join("\n");

// Every word WORDS can show, with sample values in its blanks.
const call = (w) => {
  try {
    return w(2, 17, "x");
  } catch {
    return w(["x"]);
  }
};
const shown = Object.values(WORDS).map((w) => (typeof w === "function" ? call(w) : w));
const has = (s) => Object.values(WORDS).some((w) => (typeof w === "function" ? false : w === s));

test("WORDS holds the brief's every string (3.5)", () => {
  for (const s of ["Photos", "Close", "Back", "Take photo", "Choose from library", "☆ Star", "★ Starred", "Add to dump", "Remove from dump", "Save photo", "Delete", "Delete this photo for everyone?", "Delete this photo?", "Cancel", "Retry", "Today’s strip", "Next strip", "Last strip", "The whole roll", "What this is for", "MAT 400", "TODAY", "Any time today", "Any time that day", "any time today", "Nobody has shot it yet.", "You have 3 on this frame. Delete one to add another.", "A black frame is one we have not shot. Tap a frame to view it or add a photo.", "One Instagram post when we are home: the best 19 and the daily grid. This is it so far.", " · FINAL", "Getting the frames.", "The frames aren’t in yet.", "No signal. The frames load when you’re back online.", "Uploading…", "Uploading. Keep MAT open.", "Waiting for signal.", "Waiting to upload", "Upload failed", "Keep MAT open.", "Safe on this phone.", "毎日", "済", "写真部"]) assert.ok(has(s), s);
  assert.equal(WORDS.how, "Take photo keeps only the app’s smaller copy, the size Instagram posts. To keep your original, use your camera, then Choose from library.");
  assert.equal(WORDS.grid(2), "The daily grid, 2 of 9");
  assert.equal(WORDS.rollEdge(36), "ROLL 01 · 36 EXP");
  assert.equal(WORDS.day(3), "DAY 3");
  assert.equal(WORDS.now("16:40"), "NOW 16:40");
  assert.equal(WORDS.frameOf(2, 6), "FRAME 02 OF 6");
  assert.equal(WORDS.openUntil("14:00"), "Now, until 14:00");
  assert.equal(WORDS.bestFrom("17:00"), "Best from 17:00");
  assert.equal(WORDS.window("17:00", "19:00"), "From 17:00 to 19:00");
  assert.equal(WORDS.cellSoon("17:00"), "from 17:00");
  assert.equal(WORDS.cellOpen("14:00"), "now, until 14:00");
  assert.equal(WORDS.shots(2), "2 shots");
  assert.equal(WORDS.shotIt(["Aron", "Tess"]), "Aron and Tess shot it.");
  assert.equal(WORDS.added(2, 1), "You added 2. You can add 1 more.");
  assert.equal(WORDS.posts("MON 21 DEC", 9), "POSTS MON 21 DEC · 9 DAYS");
  assert.equal(WORDS.posts("MON 21 DEC", 1), "POSTS MON 21 DEC · 1 DAY");
  assert.equal(WORDS.posts("MON 21 DEC", 0), "POSTS MON 21 DEC");
  assert.equal(WORDS.filled(9), "9 OF 20 FILLED");
  assert.equal(WORDS.picked("Mika", 3), " · Mika PICKED 3");
  assert.equal(WORDS.stripSmall("SAT 12 DEC", 2, 4), "SAT 12 DEC · 2 OF 4 SHOT");
  assert.equal(WORDS.rollSmall(10, 36), "10 OF 36 SHOT · 26 TO GO");
  assert.equal(WORDS.rollSmall(36, 36), "36 OF 36 SHOT");
  assert.equal(WORDS.notAdded("too big"), "Not added: too big");
  assert.equal(WORDS.skipped(1), "1 photo wasn’t taken: a frame holds 3 of yours.");
});

test("none of the words the look took away, in WORDS or in the source", () => {
  const gone = ["Photo Desk", "写真部 PHOTO DESK", "Add yours", "Add another", "Nobody yet. Add yours", "Try again", "Remove", "Keep", "Remove this shot for everyone?", "Save to this phone", "frames by Haneda, for one dump at the end."];
  for (const g of gone) assert.equal(shown.includes(g), false, g);
  for (const g of ["Add yours", "Add another", "Try again", "Remove this", "Save to this phone", "Put it back", 'Keep"', "Photo Desk\"", "> Photo Desk", "PHOTO DESK"]) assert.equal(VIEW.indexOf(g), -1, "js/views/photodesk.js has " + g);
});

test("no innerHTML but the fixed markup; every line, name and message by textContent", () => {
  const src = code(VIEW);
  const sets = src.match(/innerHTML\s*=\s*([A-Za-z_]+)/g) || [];
  assert.deepEqual(sets.map((s) => s.replace(/\s+/g, " ")), ["innerHTML = MARKUP", "innerHTML = LOOK_MARKUP"]);
  assert.equal((src.match(/innerHTML/g) || []).length, 2);
  assert.equal(/insertAdjacentHTML|outerHTML|document\.write/.test(src), false);
  for (const name of ["MARKUP", "LOOK_MARKUP"]) {
    const m = new RegExp("const " + name + " = `([^`]*)`").exec(VIEW);
    assert.ok(m, name);
    assert.equal(m[1].indexOf("${"), -1, name + " has a ${");
  }
  // A frame's line, a name and a message reach the page only through el(..., text), textContent or a text node.
  assert.equal(/\.innerText\s*=/.test(src), false);
  for (const v of ["f.line", "p.by", "p.message", "r.message"]) {
    for (const m of src.matchAll(new RegExp("innerHTML[^;]*" + v.replace(".", "\\."), "g"))) assert.fail(v + " in " + m[0]);
  }
});

test("css: the roll's cells, the shots and the prints show the focus ring over their own outlines", () => {
  for (const sel of [".pd .pd-c:focus-visible", ".pd .pd-sq:focus-visible", ".pd .pd-g:focus-visible", ".pd .pd-fr:focus-visible", ".pd .pd-pr:focus-visible"]) assert.ok(CSS.includes(sel), sel);
  assert.match(CSS, /\.pd \.pd-c:focus-visible,\.pd \.pd-sq:focus-visible,\.pd \.pd-g:focus-visible\{outline:2px solid var\(--text\)/);
});

test("css: square printed paper, no drawn props", () => {
  const css = CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const sel = m[1].trim();
    const rad = /border-radius:\s*([^;]+)/.exec(m[2]);
    if (!rad) continue;
    const big = rad[1].split(/\s+/).some((v) => parseFloat(v) > 3 && !/^50%$/.test(v));
    // The panel's own top corners (18px 18px 0 0) and the seals (50%) only.
    if (big) assert.ok(sel === ".pd" , sel + " rounds " + rad[1]);
  }
  assert.equal(/linear-gradient/.test(css), false, "no gradient");
  assert.equal(/<svg|url\(["']?data:image\/svg/.test(css), false, "no drawn picture");
  assert.equal(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u.test(CSS + VIEW.replace(/[☆★]/g, "")), false, "no emoji");
});

test("neither js/photos.js nor the view imports the store; js/store.js names no photo", () => {
  for (const f of ["js/photos.js", "js/views/photodesk.js"]) {
    const imports = read(f).split("\n").filter((l) => /^import /.test(l));
    for (const l of imports) assert.equal(/store\.js/.test(l), false, f + ": " + l);
  }
  const store = read("js/store.js");
  for (const w of ["photodesk", "photoMark", "dumpOf"]) assert.equal(store.indexOf(w), -1, "js/store.js names " + w);
});

// Hotfix v90 (Mo, on his iPhone: "The close button isn't working"): the frame
// page and the one-shot view sit under the panel's head with Close in sight,
// so Close is never made inert (nor hidden from taps) while they are open.
test("Close is never made inert or untappable in the view", () => {
  const src = code(VIEW);
  assert.equal(/done\.inert\s*=\s*true/.test(src), false, "done.inert = true");
  assert.equal(/done\.(disabled|hidden)\s*=\s*true/.test(src), false);
  assert.equal(/\.pd-top[^{]*\{[^}]*pointer-events:\s*none/.test(CSS), false);
  // The overlays start under the head (top: the head's height), never over it.
  assert.match(CSS, /\.pd-fp,\.pd-look\{position:absolute;left:0;right:0;top:var\(--pd-head/);
});
