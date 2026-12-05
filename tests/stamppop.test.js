/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Which stamp comes up when MAT is opened (js/stamppop.js dueStamp), the day a
// stamp is dated (groupDay), and the departure stamp's drawing. Every
// definition, name and date here is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { dueStamp, countWord, stampReturn } from "../js/stamppop.js";
import { bookStampSVG, groupDay, departureDay } from "../js/stampbook.js";

const day = (n, extra = {}) => ({ id: "d" + n, date: "2030-01-" + String(n).padStart(2, "0"), name_ja: "日" + n, name_en: "Day " + n, place: "Place " + n, motif: "lantern", ink: "ai", shape: "round", ...extra });
const ISS = { id: "iss", date: "", name_ja: "発行", name_en: "Issued", place: "", motif: "crest", ink: "shu", shape: "round" };
const DEFS = [day(5), day(6), day(7), ISS];
const at = (d, h, m = 0) => Date.parse("2030-01-" + String(d).padStart(2, "0") + "T" + String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":00+09:00");
const BEFORE = at(2, 12);
const S = (extra = {}) => ({
  status: "ready", me: "Aron", personal: true, trip: { tz: "Asia/Tokyo", start: "2030-01-05", end: "2030-01-07" },
  people: [{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }], days: [], eves: [], stops: [],
  stampDefs: DEFS, stamps: [], ...extra,
});
const press = (who, def, extra = {}) => ({ def, who, at: "2030-01-02T03:00:00.000Z", seed: 7, ...extra });
const id = (r) => (r ? r.kind + ":" + r.def.id : null);

test("a friend before the trip: stamp zero until pressed", () => {
  assert.equal(id(dueStamp(S(), BEFORE)), "zero:iss");
  assert.equal(dueStamp(S(), BEFORE).no, 0);
  assert.equal(dueStamp(S({ stamps: [press("Aron", "iss")] }), BEFORE), null);
  assert.equal(id(dueStamp(S({ stamps: [press("Tess", "iss")] }), BEFORE)), "zero:iss", "another person's press is not mine");
});

test("the owner is never asked for stamp zero", () => {
  assert.equal(dueStamp(S({ me: "Mika" }), BEFORE, { owner: true }), null);
});

test("a trip day: stamp zero still first for a friend, the day's stamp for the owner", () => {
  const t = at(6, 9);
  assert.equal(id(dueStamp(S(), t)), "zero:iss");
  assert.equal(id(dueStamp(S({ me: "Mika" }), t, { owner: true })), "day:d6");
  assert.equal(dueStamp(S({ me: "Mika" }), t, { owner: true }).no, 2);
});

test("stamp zero pressed, the day's not: the day's; both pressed: nothing", () => {
  const t = at(6, 9);
  assert.equal(id(dueStamp(S({ stamps: [press("Aron", "iss")] }), t)), "day:d6");
  assert.equal(dueStamp(S({ stamps: [press("Aron", "iss"), press("Aron", "d6")] }), t), null);
});

test("Not now skips just that trip day and leaves the roll call due", () => {
  const options = { dismissedDay: "2030-01-06" };
  const held = S({ stamps: [press("Aron", "iss")] });
  assert.equal(dueStamp(held, at(6, 20), options), null);
  assert.equal(id(dueStamp(held, at(7, 9), options)), "day:d7");
  assert.equal(id(dueStamp(S(), at(6, 20), options)), "zero:iss");
});

test("a pressed card returns to Days at 30 minutes away", () => {
  const halfHour = 30 * 60 * 1000;
  assert.equal(stampReturn(halfHour - 1, true), null);
  assert.equal(stampReturn(halfHour, true), "days");
  assert.equal(stampReturn(halfHour + 1, false), "check");
});

test("a day with no definition brings nothing up (stamp zero still does, if due)", () => {
  const defs = [day(5), day(7), ISS];
  assert.equal(dueStamp(S({ stampDefs: defs, stamps: [press("Aron", "iss")] }), at(6, 9)), null);
  assert.equal(id(dueStamp(S({ stampDefs: defs }), at(6, 9))), "zero:iss");
});

test("no issue row: the day only; no definitions: nothing", () => {
  assert.equal(id(dueStamp(S({ stampDefs: [day(5), day(6)] }), at(5, 9))), "day:d5");
  assert.equal(dueStamp(S({ stampDefs: [day(5), day(6)] }), BEFORE), null);
  assert.equal(dueStamp(S({ stampDefs: [] }), at(5, 9)), null);
  assert.equal(dueStamp(S({ stampDefs: undefined }), at(5, 9)), null);
});

test("a press still queued counts as held; a lifted one does not", () => {
  assert.equal(dueStamp(S({ stamps: [press("Aron", "iss", { pending: true })] }), BEFORE), null);
  assert.equal(id(dueStamp(S({ stamps: [press("Aron", "iss", { gone: true })] }), BEFORE)), "zero:iss");
});

test("01:30 Japan time the next night: yesterday's is still open, today's comes up", () => {
  const t = at(6, 1, 30);
  const got = dueStamp(S({ stamps: [press("Aron", "iss")] }), t);
  assert.equal(id(got), "day:d6");
  assert.equal(id(dueStamp(S({ stamps: [press("Aron", "iss"), press("Aron", "d6")] }), t)), null, "yesterday's is not offered");
});

test("after the book closes: nothing", () => {
  assert.equal(dueStamp(S(), at(8, 4)), null);
  assert.equal(dueStamp(S({ me: "Mika" }), at(8, 4), { owner: true }), null);
});

test("nobody chosen, not loaded: nothing", () => {
  assert.equal(dueStamp(S({ me: "" }), BEFORE), null);
  assert.equal(dueStamp(S({ me: undefined }), BEFORE), null);
  assert.equal(dueStamp(S({ status: "loading" }), BEFORE), null);
  assert.equal(dueStamp(null, BEFORE), null);
});

test("the day follows tripNow: a day with its own zone", () => {
  // Jan 6 is in Toronto's zone (Days.tz): it begins at Toronto's midnight (14:00 on Jan 5 in Japan).
  const days = [{ date: "2030-01-05", tz: "" }, { date: "2030-01-06", tz: "America/Toronto" }, { date: "2030-01-07", tz: "America/Toronto" }];
  const st = S({ days, stamps: [press("Aron", "iss")] });
  const t = Date.parse("2030-01-06T12:00:00-05:00"); // Toronto noon of Jan 6 = Japan 02:00 of Jan 7
  assert.equal(id(dueStamp(st, t)), "day:d6", "the Days clock says Jan 6, though it is Jan 7 in Japan");
});

test("no: the number on the page head, from 1 among the day stamps", () => {
  assert.equal(dueStamp(S(), at(5, 9), {}).no, 0);
  assert.equal(dueStamp(S({ stamps: [press("Aron", "iss")] }), at(5, 9)).no, 1);
  assert.equal(dueStamp(S({ stamps: [press("Aron", "iss")] }), at(7, 9)).no, 3);
});

test("countWord: words up to twelve, then digits", () => {
  assert.deepEqual([1, 2, 11, 12, 13, 0].map(countWord), ["One", "Two", "Eleven", "Twelve", "13", "0"]);
});

test("groupDay: Toronto's day until the trip's first day has begun there, the trip zone's day after", () => {
  const s = { trip: { tz: "Asia/Tokyo", start: "2030-01-05" } };
  // 2030-01-04 20:00 in Toronto is 2030-01-05 10:00 in Japan: the trip has begun, so Japan's day.
  assert.equal(groupDay(s, Date.parse("2030-01-04T20:00:00-05:00")), "2030-01-05");
  // 2030-01-04 08:00 in Toronto is 2030-01-04 22:00 in Japan: not begun, so Toronto's day.
  assert.equal(groupDay(s, Date.parse("2030-01-04T08:00:00-05:00")), "2030-01-04");
  // Just before Japan's first midnight (Jan 4 23:59 Japan = Jan 4 09:59 Toronto).
  assert.equal(groupDay(s, Date.parse("2030-01-04T23:59:00+09:00")), "2030-01-04");
  assert.equal(groupDay(s, Date.parse("2030-01-05T00:00:00+09:00")), "2030-01-05");
  assert.equal(groupDay(s, "2030-01-04T15:00:00.000Z"), "2030-01-05");
  assert.equal(groupDay({ trip: { tz: "Asia/Tokyo" } }, Date.parse("2030-01-05T00:30:00+09:00")), "2030-01-04", "a trip with no start: Toronto's day");
  assert.equal(groupDay(s, "not a time"), "");
  assert.equal(groupDay(null, Date.parse("2030-01-05T00:30:00+09:00")), "2030-01-04");
});

test("the departure stamp: the issue stamp of a person who pressed it carries their name and the day, escaped", () => {
  const svg = bookStampSVG(7, ISS, DEFS, { name: "Aron", day: "2030-01-02" });
  assert.match(svg, /ARON ・ 01\.02 ・ ALL ABOARD/);
  assert.match(svg, /JAPAN 2030 ★ MAT/);
  assert.match(svg, /出発/);
  assert.match(svg, /01\.05 → 01\.07/);
  assert.match(svg, /^<svg class="bk-st" viewBox="0 0 200 200"/);
  const odd = bookStampSVG(7, ISS, DEFS, { name: "<img src=x onerror=1>", day: "2030-01-02" });
  assert.doesNotMatch(odd, /<img/);
  assert.match(odd, /&lt;IMG/);
  // Without a person it is the plain issue stamp; a day stamp ignores `by`.
  assert.doesNotMatch(bookStampSVG(7, ISS, DEFS), /ALL ABOARD/);
  assert.doesNotMatch(bookStampSVG(7, day(5), DEFS, { name: "Aron", day: "2030-01-02" }), /ALL ABOARD/);
  // Worn by the seed: the same on every phone, different for another seed.
  assert.equal(svg, bookStampSVG(7, ISS, DEFS, { name: "Aron", day: "2030-01-02" }));
  assert.notEqual(svg, bookStampSVG(8, ISS, DEFS, { name: "Aron", day: "2030-01-02" }));
  // No day stamps in the book: no year, no span; no name or no valid day: those parts left out.
  const bare = bookStampSVG(7, ISS, [ISS], { name: "", day: "nope" });
  assert.match(bare, /JAPAN ★ MAT/);
  assert.match(bare, /ALL ABOARD/);
  assert.doesNotMatch(bare, /→/);
});

test("departureDay: the phone's own date at the press (#175), never Japan's day ahead", () => {
  const was = process.env.TZ;
  process.env.TZ = "America/Toronto";
  try {
    // Jan 4 15:00 in Toronto is Jan 5 05:00 in Japan: the phone says Jan 4.
    assert.equal(departureDay(Date.parse("2030-01-04T15:00:00-05:00")), "2030-01-04");
    assert.equal(departureDay("2030-01-04T20:00:00.000Z"), "2030-01-04");
    assert.equal(departureDay("2030-01-05T05:00:00.000Z"), "2030-01-05");
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
  assert.equal(departureDay("not a time"), "");
  assert.equal(departureDay(undefined), "");
});
