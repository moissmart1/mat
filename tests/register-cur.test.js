// A new receipt starts in yen on a Japan day (issue #141): the rule,
// openCur(state, nowMs, { line, kept }), and yenDay(state, day) it stands on.
// A made-up trip Dec 9 to 20 in Japan: the eve (Dec 8) and the travel day
// (Dec 9) on Toronto time, Dec 15 on Seoul's own clock, the rest in Japan.

import test from "node:test";
import assert from "node:assert/strict";
import { openCur, yenDay } from "../js/views/register.js";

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

test("a Japan day starts in yen", () => {
  assert.equal(openCur(STATE, at("2037-12-12T13:20:00+09:00")), "JPY");
  assert.equal(openCur(STATE, at("2037-12-10T08:00:00+09:00")), "JPY", "Dec 10 morning in Japan, the Toronto day over");
  assert.equal(openCur(STATE, at("2037-12-20T23:00:00+09:00")), "JPY", "the last day, with no row, is in the trip's zone");
});

test("the eve starts in dollars", () => {
  assert.equal(openCur(STATE, at("2037-12-08T19:00:00-05:00")), "CAD");
});

test("the Toronto travel day starts in dollars, by the Days clock, not Japan's date", () => {
  assert.equal(openCur(STATE, at("2037-12-09T08:00:00-05:00")), "CAD");
  // 11:00 in Toronto is already Dec 10 01:00 in Japan, but the Days clock is still on Dec 9.
  assert.equal(openCur(STATE, at("2037-12-09T11:00:00-05:00")), "CAD");
  // Past the flight's grace the Days clock moves on to Dec 10 in Japan: yen.
  assert.equal(openCur(STATE, at("2037-12-09T14:00:00-05:00")), "JPY");
});

test("a day on its own clock outside Japan starts in dollars", () => {
  assert.equal(openCur(STATE, at("2037-12-15T12:00:00+09:00")), "CAD");
});

test("before the trip, after it, and with no trip: dollars", () => {
  assert.equal(openCur(STATE, at("2037-11-20T12:00:00+09:00")), "CAD");
  assert.equal(openCur(STATE, at("2037-12-22T12:00:00+09:00")), "CAD");
  assert.equal(openCur({}, at("2037-12-12T12:00:00+09:00")), "CAD");
  assert.equal(openCur({ trip: { start: "2037-12-09" } }, at("2037-12-12T12:00:00+09:00")), "CAD");
});

test("an edit keeps the line's own currency, whatever the day", () => {
  const japan = at("2037-12-12T13:20:00+09:00");
  const eve = at("2037-12-08T19:00:00-05:00");
  assert.equal(openCur(STATE, japan, { line: { currency: "CAD", amount: 12 } }), "CAD");
  assert.equal(openCur(STATE, eve, { line: { currency: "JPY", amount: 1200 } }), "JPY");
});

test("a half-typed entry keeps the currency it was typed in; an empty one follows the day", () => {
  const japan = at("2037-12-12T13:20:00+09:00");
  const eve = at("2037-12-08T19:00:00-05:00");
  assert.equal(openCur(STATE, japan, { kept: { amt: "45", cur: "CAD" } }), "CAD");
  assert.equal(openCur(STATE, eve, { kept: { amt: "450", cur: "JPY" } }), "JPY");
  assert.equal(openCur(STATE, japan, { kept: { amt: "", cur: "CAD" } }), "JPY");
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
