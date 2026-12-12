import test from "node:test";
import assert from "node:assert/strict";
import { TIPS, KEY, MAX_SHOWN, parseKept, due, shown, finish } from "../js/tips.js";

test("the four tags and their words (the draft wordings, the owner's pick B, 2026-11-30)", () => {
  assert.deepEqual(Object.keys(TIPS), ["squares", "dayCount", "nosignal", "findStop", "findItem"]);
  assert.equal(TIPS.squares.text, "Tap a square to jump to that day.");
  assert.equal(TIPS.nosignal.text, "No signal is fine. Everything is on this phone, and what you add is sent when it’s back.");
  assert.equal(TIPS.findStop.text, "Type part of a name or place to find a stop on any day.");
  assert.equal(TIPS.dayCount.text, "Tap the day number to see every day in a list, and search them.");
  assert.equal(TIPS.findItem.text, "Type part of an item here to find what we paid for it.");
  for (const [id, t] of Object.entries(TIPS)) assert.equal(t.id, id);
  assert.equal(KEY, "mat.tips");
});

test("version 87's “You moved up here.” is retired (look C): its kept mark is read as nothing, it is never due, the rest is kept", () => {
  assert.equal("youMoved" in TIPS, false);
  const kept = parseKept(JSON.stringify({ youMoved: { n: 1, done: true }, squares: { n: 1, done: false } }));
  assert.deepEqual(kept, { squares: { n: 1, done: false } });
  assert.equal(due("youMoved", kept), false);
  assert.equal(due("youMoved", parseKept(JSON.stringify({ youMoved: { n: 0, done: false } }))), false);
});

test("a tag is due until it is done, and a tag only looked past comes twice, then never", () => {
  let kept = {};
  assert.equal(due("squares", kept), true);
  kept = shown("squares", kept);
  assert.deepEqual(kept, { squares: { n: 1, done: false } });
  assert.equal(due("squares", kept), true, "looked past once: once more");
  kept = shown("squares", kept);
  assert.equal(MAX_SHOWN, 2);
  assert.equal(due("squares", kept), false, "twice: never");
  assert.equal(due("nosignal", kept), true, "the others are untouched");
});

test("finish marks a tag done for good; the others are left alone; nothing is changed in place", () => {
  const kept = { squares: { n: 1, done: false } };
  const after = finish("squares", kept);
  assert.equal(due("squares", after), false);
  assert.deepEqual(after, { squares: { n: 1, done: true } });
  assert.deepEqual(kept, { squares: { n: 1, done: false } });
  assert.deepEqual(finish("findItem", {}), { findItem: { n: 0, done: true } });
  assert.equal(due("findItem", finish("findItem", {})), false);
});

test("an unknown tag is never due", () => {
  assert.equal(due("nope", {}), false);
});

test("parseKept reads what was stored and shrugs at anything else", () => {
  assert.deepEqual(parseKept(JSON.stringify({ squares: { n: 1, done: true } })), { squares: { n: 1, done: true } });
  for (const bad of [null, undefined, "", "x", "[]", "null", "5", '{"squares":5}', '{"squares":{"n":"a"}}']) {
    assert.deepEqual(parseKept(bad), {}, String(bad));
  }
  assert.deepEqual(parseKept('{"squares":{"n":2,"done":false},"x":1,"nosignal":{"n":1,"done":true}}'), { squares: { n: 2, done: false }, nosignal: { n: 1, done: true } });
});

test("Forget this phone and Show the tips again: mat.tips is one of the small settings", async () => {
  const { SETTINGS } = await import("../js/forget.js");
  assert.ok(SETTINGS.includes("mat.tips"));
});

test("the first-open sheet no longer opens by itself (no read of mat.how in app.js or first.js)", async () => {
  const fs = await import("node:fs");
  for (const f of ["../js/app.js", "../js/views/first.js"]) {
    const src = fs.readFileSync(new URL(f, import.meta.url), "utf8");
    assert.equal(/getItem\("mat\.how"\)|get\("mat\.how"\)/.test(src), false, f);
  }
});
