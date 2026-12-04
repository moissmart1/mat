// A new receipt starts in yen for a day in Japan (issue #141; fix round 1: by
// the day the receipt is for, not today): the rule, openCur(state, day,
// { line, kept }), and yenDay(state, day) it stands on. A made-up trip Dec 9
// to 20 in Japan: the eve (Dec 8) and the travel day (Dec 9) on Toronto time,
// Dec 15 on Seoul's own clock, the rest in Japan.

import test from "node:test";
import assert from "node:assert/strict";
import { openCur, yenDay } from "../js/views/register.js";
import { defaultRingDay } from "../js/time.js";
import { tripNow } from "../js/plan.js";

const STATE = {
  trip: { name: "Japan 2037", start: "2037-12-09", end: "2037-12-20", tz: "Asia/Tokyo" },
  eves: [{ date: "2037-12-08", tz: "America/Toronto" }],
  days: [
    { date: "2037-12-09", tz: "America/Toronto" },
    { date: "2037-12-10", tz: "" },
    { date: "2037-12-12", tz: "" },
    { date: "2037-12-15", tz: "Asia/Seoul" },
  ],
  // The flight out of Toronto at 13:05 holds Dec 9 on Toronto's clock until 13:35 there.
  stops: [{ id: "s1", date: "2037-12-09", time: "13:05", title: "Flight" }],
};
const at = (iso) => Date.parse(iso);
// The day Ring up opens on at this instant, as the register reckons it (the Days clock).
const ringDay = (ms) => defaultRingDay(STATE.trip, ms, tripNow(STATE, ms).date);

test("a day in Japan starts in yen", () => {
  assert.equal(openCur(STATE, "2037-12-12"), "JPY");
  assert.equal(openCur(STATE, "2037-12-10"), "JPY");
  assert.equal(openCur(STATE, "2037-12-20"), "JPY", "the last day, with no row, is in the trip's zone");
});

test("before the trip, the eve and the Toronto travel day start in dollars", () => {
  assert.equal(openCur(STATE, "pre"), "CAD");
  assert.equal(openCur(STATE, "2037-12-08"), "CAD", "the eve");
  assert.equal(openCur(STATE, "2037-12-09"), "CAD", "on Toronto time");
});

test("a day on its own clock outside Japan starts in dollars", () => {
  assert.equal(openCur(STATE, "2037-12-15"), "CAD");
});

test("no trip, or a day outside it: dollars", () => {
  assert.equal(openCur({}, "2037-12-12"), "CAD");
  assert.equal(openCur({ trip: { start: "2037-12-09" } }, "2037-12-12"), "CAD");
  assert.equal(openCur(STATE, "2037-12-21"), "CAD");
});

test("Dec 21 00:30 in Japan, after the trip: Ring up opens on Dec 20, in yen", () => {
  const ms = at("2037-12-21T00:30:00+09:00");
  assert.equal(ringDay(ms), "2037-12-20");
  assert.equal(openCur(STATE, ringDay(ms)), "JPY");
});

test("the day Ring up opens on, by the Days clock, decides; not Japan's date", () => {
  // 11:00 in Toronto is already Dec 10 01:00 in Japan, but the Days clock is still on Dec 9.
  assert.equal(openCur(STATE, ringDay(at("2037-12-09T11:00:00-05:00"))), "CAD");
  // Past the flight's grace the Days clock moves on to Dec 10 in Japan: yen.
  assert.equal(openCur(STATE, ringDay(at("2037-12-09T14:00:00-05:00"))), "JPY");
  assert.equal(openCur(STATE, ringDay(at("2037-12-08T19:00:00-05:00"))), "CAD", "the eve");
});

test("an edit keeps the line's own currency, whatever its day", () => {
  assert.equal(openCur(STATE, "2037-12-12", { line: { currency: "CAD", amount: 12 } }), "CAD");
  assert.equal(openCur(STATE, "2037-12-09", { line: { currency: "JPY", amount: 1200 } }), "JPY");
});

test("a half-typed entry keeps the currency it was typed in; an empty one follows its day", () => {
  assert.equal(openCur(STATE, "2037-12-12", { kept: { amt: "45", cur: "CAD" } }), "CAD");
  assert.equal(openCur(STATE, "2037-12-09", { kept: { amt: "450", cur: "JPY" } }), "JPY");
  assert.equal(openCur(STATE, "2037-12-12", { kept: { amt: "", cur: "CAD" } }), "JPY");
});

test("yenDay: trip days in Japan's zone only", () => {
  assert.equal(yenDay(STATE, "2037-12-12"), true);
  assert.equal(yenDay(STATE, "2037-12-11"), true, "no row: the trip's zone");
  assert.equal(yenDay(STATE, "2037-12-09"), false, "on Toronto time");
  assert.equal(yenDay(STATE, "2037-12-15"), false, "on Seoul's clock");
  assert.equal(yenDay(STATE, "2037-12-08"), false, "the eve is before the trip");
  assert.equal(yenDay(STATE, "pre"), false);
  assert.equal(yenDay(STATE, "2037-12-21"), false);
});
