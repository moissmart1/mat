/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Which stamp comes up when MAT is opened (js/stamppop.js dueStamp), the day a
// stamp is dated (groupDay), and the departure stamp's drawing. Every
// definition, name and date here is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { dueStamp, countWord, stampReturn, popQuiet, arrivalNight } from "../js/stamppop.js";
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

test("a trip day: stamp zero no longer comes up (#183); the day's stamp does, for a friend and the owner", () => {
  const t = at(6, 9);
  assert.equal(id(dueStamp(S(), t)), "day:d6");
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
  assert.equal(id(dueStamp(S(), at(4, 20), { dismissedDay: "2030-01-04" })), "zero:iss", "before the trip Not now never holds stamp zero back");
});

test("a pressed card returns to Days at 30 minutes away", () => {
  const halfHour = 30 * 60 * 1000;
  assert.equal(stampReturn(halfHour - 1, true), null);
  assert.equal(stampReturn(halfHour, true), "days");
  assert.equal(stampReturn(halfHour + 1, false), "check");
});

test("a day with no definition brings nothing up (on the trip, not stamp zero either)", () => {
  const defs = [day(5), day(7), ISS];
  assert.equal(dueStamp(S({ stampDefs: defs, stamps: [press("Aron", "iss")] }), at(6, 9)), null);
  assert.equal(dueStamp(S({ stampDefs: defs }), at(6, 9)), null);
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
  assert.equal(dueStamp(S(), BEFORE, {}).no, 0);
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

// ---- #183: nothing pops up at the door (popQuiet) ----
// Jan 5 to 7: a first stay on Jan 5 (Inn One), a hotel change on Jan 6 (Lodge
// Two, two nights), the same stay on Jan 7. A ticket for all of us at 10:00 on Jan 7.
const STAYS = [
  { id: "st1", name: "Inn One", firstNight: "2030-01-05", lastNight: "2030-01-05" },
  { id: "st2", name: "Lodge Two", firstNight: "2030-01-06", lastNight: "2030-01-07" },
];
const DAYROWS = [{ date: "2030-01-05" }, { date: "2030-01-06" }, { date: "2030-01-07" }];
const tStop = (o = {}) => ({ id: "tk", date: "2030-01-07", time: "10:00", title: "Tower view", detail: "", place: "", travelMin: 0, deleted: false, tkRef: "", tkName: "", tkPeople: "", tkSeat: "", ...o });
const tPic = (o = {}) => ({ id: "p1", stop: "tk", who: "", seat: "", page: 1, mime: "image/png", ...o });
const Q = (extra = {}) => S({ days: DAYROWS, stays: STAYS, stamps: [press("Aron", "iss")], tickets: [], ticketsReady: true, ...extra });
const withTk = (pic = tPic(), stop = tStop()) => Q({ stops: [stop], tickets: [pic] });
const have = () => true;

test("#183 before the trip: stamp zero comes up and nothing is quiet", () => {
  assert.equal(id(dueStamp(S(), BEFORE)), "zero:iss");
  assert.equal(id(dueStamp(S(), at(4, 23, 59))), "zero:iss", "the last minute before the first day");
  assert.equal(popQuiet(Q(), BEFORE, have), false);
});

test("#183 trip day 1: stamp zero waits in the book, the day's comes up; the first stay makes it arrival night from noon", () => {
  assert.equal(id(dueStamp(S(), at(5, 0))), "day:d5", "from the first minute of the first day");
  assert.equal(id(dueStamp(S(), at(5, 9))), "day:d5");
  assert.equal(popQuiet(Q(), at(5, 9), have), false);
  assert.equal(popQuiet(Q(), at(5, 20), have), true, "a first stay is an arrival");
});

test("#183 the hour after a ticket: 59 minutes quiet, 61 not", () => {
  const s = withTk();
  assert.equal(popQuiet(s, at(7, 10, 59), have), true);
  assert.equal(popQuiet(s, at(7, 11, 1), have), false);
  assert.equal(popQuiet(s, at(7, 9, 59), have), true, "the hour before is the 3-hour rule's, unchanged");
  assert.equal(popQuiet(s, at(7, 6, 59), have), false, "more than 3 hours before");
});

test("#183 the hour after: only the person's own ticket, as slotModel reckons it", () => {
  assert.equal(popQuiet(withTk(tPic({ who: "Aron" })), at(7, 10, 59), have), true, "mine");
  assert.equal(popQuiet(withTk(tPic({ who: "Tess" })), at(7, 10, 59), have), false, "only Tess has a code there");
  assert.equal(popQuiet(Q({ stops: [tStop({ tkLater: true })], tickets: [] }), at(7, 10, 59), have), false, "a ticket still to come, with no picture");
  assert.equal(popQuiet(withTk(tPic(), tStop({ deleted: true })), at(7, 10, 59), have), false, "a deleted stop");
});

test("#183 a hotel-change day: quiet from 12:00 to 05:00 the next morning", () => {
  const s = Q();
  assert.equal(arrivalNight(s, at(6, 11, 59)), false);
  assert.equal(popQuiet(s, at(6, 11, 59), have), false);
  assert.equal(popQuiet(s, at(6, 12, 0), have), true);
  assert.equal(popQuiet(s, at(6, 23, 0), have), true);
  assert.equal(popQuiet(s, at(7, 4, 59), have), true);
  assert.equal(popQuiet(s, at(7, 5, 0), have), false);
});

test("#183 a day with the same stay as the night before: not arrival night", () => {
  const s = Q();
  assert.equal(popQuiet(s, at(7, 12, 0), have), false);
  assert.equal(popQuiet(s, at(7, 20, 0), have), false);
  assert.equal(popQuiet(s, at(8, 2, 0), have), false);
  // A second booking at the same hotel (its own row, the same name) is no hotel change.
  const split = Q({ stays: [STAYS[0], { ...STAYS[1], lastNight: "2030-01-06" }, { id: "st3", name: " lodge two ", firstNight: "2030-01-07", lastNight: "2030-01-07" }] });
  assert.equal(popQuiet(split, at(7, 20, 0), have), false);
  // A night with no stay (a flight) is no arrival, and nor is a date off the plan.
  assert.equal(popQuiet(Q({ stays: [STAYS[1]] }), at(5, 20, 0), have), false);
  assert.equal(popQuiet(Q({ days: [{ date: "2030-01-05" }, { date: "2030-01-07" }] }), at(6, 20, 0), have), false);
});

test("#183 popQuiet: not loaded, never quiet; a broken plan never throws", () => {
  assert.equal(popQuiet(null, at(6, 20), have), false);
  assert.equal(popQuiet(Q({ status: "loading" }), at(6, 20), have), false);
  assert.equal(popQuiet(Q({ stays: "nope", stops: null, days: null }), at(6, 20), have), false);
});

test("#183 fix round 1 (I2): the hour after a ticket on the own-clock eve holds across the hand-over to Japan time", () => {
  // Jan 4 is the eve on Toronto's clock; its last stop (a pictured ticket at 15:00 Toronto) ends the eve at 15:30,
  // when the Days clock moves to Japan: Jan 5 05:30, past 04:00, so the ticket is already "used" there.
  const eve = Q({
    eves: [{ date: "2030-01-04", tz: "America/Toronto" }],
    stays: [],
    stops: [tStop({ id: "fl", date: "2030-01-04", time: "15:00" })],
    tickets: [tPic({ stop: "fl" })],
  });
  const toronto = (h, m) => Date.parse("2030-01-04T" + String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":00-05:00");
  assert.equal(popQuiet(eve, toronto(15, 10), have), true, "still the eve");
  assert.equal(popQuiet(eve, toronto(15, 40), have), true, "Japan's Jan 5 by the Days clock, 40 minutes after the ticket");
  assert.equal(popQuiet(eve, toronto(15, 59), have), true);
  assert.equal(popQuiet(eve, toronto(16, 1), have), false, "61 minutes after");
});

test("#183 fix round 1 (I2): yesterday's ticket across midnight, judged by its instant", () => {
  // A ticket at 23:30 on Jan 6 (no stays, so no arrival night); at 00:20 on Jan 7 it is yesterday's.
  const s = Q({ stays: [], stops: [tStop({ date: "2030-01-06", time: "23:30" })], tickets: [tPic()] });
  assert.equal(popQuiet(s, at(7, 0, 20), have), true);
  assert.equal(popQuiet(s, at(7, 0, 31), have), false);
});

// ---- fix round 1, item 3: the roll call on the eve ----
// Jan 4 is the eve on Toronto's clock (its flight at 21:00 keeps it the eve until 21:30), with
// the first stay: an airport inn for the eve's night, then the lodge from Jan 5.
const EVE_STAYS = [
  { id: "inn", name: "Airport inn", firstNight: "2030-01-04", lastNight: "2030-01-04" },
  { id: "lodge", name: "Lodge", firstNight: "2030-01-05", lastNight: "2030-01-07" },
];
const tor = (d, h, m = 0) => Date.parse("2030-01-0" + d + "T" + String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":00-05:00");
const EVE = (extra = {}) => S({
  days: DAYROWS, eves: [{ date: "2030-01-04", tz: "America/Toronto" }], stays: EVE_STAYS, ticketsReady: true,
  stops: [tStop({ id: "fl", date: "2030-01-04", time: "21:00" })], tickets: [], ...extra,
});

test("#183 fix round 1: the arrival-night quiet never holds the roll call down before the trip, nor a day stamp on the eve", () => {
  const s = EVE();
  assert.equal(id(dueStamp(s, tor(4, 20))), "zero:iss", "the eve at 20:00 Toronto: the roll call is due");
  assert.equal(popQuiet(s, tor(4, 20), have, "zero"), false, "the eve's first stay does not hold the roll call down");
  assert.equal(popQuiet(s, tor(4, 20), have, "day"), false, "nor a day stamp: the quiet starts on the trip's first day");
  // Jan 5, the first day, the stay changes from the inn to the lodge: arrival night for the day stamp.
  assert.equal(popQuiet(S({ days: DAYROWS, eves: [{ date: "2030-01-04" }], stays: EVE_STAYS }), at(5, 13), have, "day"), true);
});

test("#183 fix round 1: on the eve the roll call keeps today's rules: down within 3 hours before a ticket, not in the hour after", () => {
  const before = EVE({ tickets: [tPic({ stop: "fl" })] });
  assert.equal(popQuiet(before, tor(4, 19), have, "zero"), true, "the 3-hour rule, as in version 63");
  const after = EVE({ stops: [tStop({ id: "fl", date: "2030-01-04", time: "19:30" }), tStop({ id: "late", date: "2030-01-04", time: "21:00" })], tickets: [tPic({ stop: "fl" })] });
  assert.equal(popQuiet(after, tor(4, 20), have, "zero"), false, "the hour after is a day-stamp rule");
  assert.equal(popQuiet(after, tor(4, 20), have, "day"), true);
});

test("#183 fix round 1: with no trip.start the first trip day's date is used", () => {
  const noStart = (extra = {}) => S({ trip: { tz: "Asia/Tokyo", end: "2030-01-07" }, days: DAYROWS, ...extra });
  assert.equal(id(dueStamp(noStart(), BEFORE)), "zero:iss");
  assert.equal(id(dueStamp(noStart(), at(6, 9))), "day:d6", "on the trip: the day's, never stamp zero");
  // The days arrive in any order: the earliest date is the first day.
  assert.equal(id(dueStamp(noStart({ days: [...DAYROWS].reverse() }), at(5, 0))), "day:d5");
  // An eve with a first stay and no trip.start: still not the trip, so no quiet; Jan 5 is.
  const eve = EVE({ trip: { tz: "Asia/Tokyo", end: "2030-01-07" } });
  assert.equal(popQuiet(eve, tor(4, 20), have, "day"), false);
  assert.equal(popQuiet(S({ trip: { tz: "Asia/Tokyo" }, days: DAYROWS, eves: [{ date: "2030-01-04" }], stays: EVE_STAYS }), at(5, 13), have, "day"), true);
});
