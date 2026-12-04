/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Issue 136: the words of how to get in to a self check-in stay
// (js/staywords.js entryWords). Made-up data only.
import test from "node:test";
import assert from "node:assert/strict";
import { entryWords, ENTRY_KEPT, ENTRY_NONE } from "../js/staywords.js";

// Fri Dec 11 2037 is the first night; Sun Dec 13 the last.
const FLAT = { id: "y1", name: "Example Flat", firstNight: "2037-12-11", lastNight: "2037-12-13", selfCheckin: true, entry: "4271 #\nKey box left of the door. Flat 302, 3rd floor." };

test("not self check-in (or an older backend's stay): nothing", () => {
  assert.equal(entryWords({ ...FLAT, selfCheckin: false }, "2037-12-11"), null);
  assert.equal(entryWords({ ...FLAT, selfCheckin: undefined }, "2037-12-11"), null);
  assert.equal(entryWords({ ...FLAT, selfCheckin: "yes" }, "2037-12-11"), null);
  assert.equal(entryWords(null, "2037-12-11"), null);
});

test("the first line is the code; the lines after it go under it, as typed", () => {
  const w = entryWords({ ...FLAT, entry: "4271 #\nKey box left of the door.\n\n  Flat 302, 3rd floor.  " }, "2037-12-11");
  assert.equal(w.code, "4271 #");
  assert.equal(w.how, "Key box left of the door.\nFlat 302, 3rd floor.");
  assert.equal(w.long, false);
  assert.equal(w.none, "");
  assert.equal(w.foot, ENTRY_KEPT);
  assert.equal(entryWords({ ...FLAT, entry: "\n  4271 #\nKey box" }, "2037-12-11").code, "4271 #", "a blank first line: the first with words");
  assert.equal(entryWords({ ...FLAT, entry: "4271 #" }, "2037-12-11").how, "");
  assert.equal(entryWords({ ...FLAT, entry: "4271 #\r\nKey box" }, "2037-12-11").how, "Key box");
});

test("a first line over 12 letters is printed smaller (long), so a sentence still fits", () => {
  assert.equal(entryWords({ ...FLAT, entry: "123456789012" }, "2037-12-11").long, false);
  assert.equal(entryWords({ ...FLAT, entry: "1234567890123" }, "2037-12-11").long, true);
  assert.equal(entryWords({ ...FLAT, entry: "Ring the bell at the side gate" }, "2037-12-11").long, true);
});

test("the four states by date: typed in or empty, on the arrival day or before it; and after the first night", () => {
  const typed = (d) => entryWords(FLAT, d);
  const empty = (d) => entryWords({ ...FLAT, entry: "  " }, d);
  assert.deepEqual([typed("2037-12-11").when, typed("2037-12-11").head], ["tonight", "Self check-in · tonight"]);
  assert.deepEqual([typed("2037-12-09").when, typed("2037-12-09").head], ["before", "Self check-in · from Fri Dec 11"]);
  assert.deepEqual([typed("2037-12-12").when, typed("2037-12-12").head], ["after", "Self check-in"]);
  const night = empty("2037-12-11");
  assert.deepEqual([night.when, night.head, night.none, night.how, night.foot, night.code], ["tonight", "Self check-in · tonight", "Entry code: not in MAT", "See the host’s message in the booking app.", ENTRY_NONE, ""]);
  const before = empty("2037-12-10");
  assert.deepEqual([before.when, before.head, before.none, before.how, before.foot], ["before", "Self check-in · from Fri Dec 11", "Entry code not in MAT yet", "", ENTRY_NONE]);
  const later = empty("2037-12-12");
  assert.deepEqual([later.when, later.none, later.how], ["after", "Entry code: not in MAT", "See the host’s message in the booking app."]);
  assert.equal(entryWords({ ...FLAT, entry: undefined }, "2037-12-10").none, "Entry code not in MAT yet");
});

test("no usable date (no first night, no clock): the plain head, never tonight", () => {
  assert.equal(entryWords({ ...FLAT, firstNight: "" }, "2037-12-11").when, "after");
  assert.equal(entryWords(FLAT, "").when, "after");
  assert.equal(entryWords(FLAT, undefined).head, "Self check-in");
});

test("fix round 1 M1: the night in force, as the card's: past midnight on the arrival night it is still tonight, until 04:00", () => {
  assert.equal(entryWords(FLAT, "2037-12-12", 20).when, "tonight", "00:20 the morning after the first night");
  assert.equal(entryWords(FLAT, "2037-12-12", 239).head, "Self check-in · tonight");
  assert.equal(entryWords(FLAT, "2037-12-12", 240).when, "after", "04:00: the night is over");
  assert.equal(entryWords(FLAT, "2037-12-11", 13 * 60).when, "tonight");
  assert.equal(entryWords(FLAT, "2037-12-11", 60).when, "before", "01:00 on the first night's date is still the night before");
  assert.equal(entryWords({ ...FLAT, entry: "" }, "2037-12-12", 20).none, "Entry code: not in MAT");
});
