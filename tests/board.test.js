/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The strip at the top of Days (#98 C, #99 A): the two clocks and whether it
// is a good time to call home, tonight's hotel on its key, and after the last
// day the message that the trip is over. Every name here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { clocksFor, hotelKey, overFor, stripFor } from "../js/board.js";
import { dec9State, seedState, et } from "./fixtures/dec9.js";

const jp = (iso) => Date.parse(iso + ":00+09:00");
const to = (iso) => Date.parse(iso + ":00-05:00");
const STAY = { id: "stay1", name: "River inn", nameJp: "川の宿", firstNight: "2026-12-10", lastNight: "2026-12-14", lat: 35.7148, lng: 139.7967, deleted: false };
const HERE = { lat: 35.7148, lng: 139.7967 - 0.0133, at: 0, accuracy: 20 }; // about 1.2 km west
const owedOf = (list, bal) => () => ({ list, bal });
const NONE = owedOf([], { Mo: 0, Ajen: 0, Trenton: 0 });

// ---- the clocks ----
test("on the trip at 08:20 in Tokyo: here first, home second, evening at home, a good time to call", () => {
  const c = clocksFor(seedState(), jp("2026-12-12T08:20"));
  assert.deepEqual(c.first, { small: "東京 Tokyo · Sat", big: "08:20", home: false });
  assert.deepEqual(c.second, { small: "Toronto · Fri", big: "18:20", home: true });
  assert.deepEqual(c.say, { l1: "Evening at home", l2: "Good time to call", no: false });
  assert.equal(c.aria, "Tokyo, Saturday 08:20. Toronto, Friday 18:20. Evening at home, good time to call.");
});

test("on the trip: morning, afternoon and evening at home are good times; night says when to call", () => {
  const say = (toronto) => clocksFor(seedState(), to(toronto)).say;
  assert.deepEqual(say("2026-12-11T08:00"), { l1: "Morning at home", l2: "Good time to call", no: false });
  assert.deepEqual(say("2026-12-11T11:59"), { l1: "Morning at home", l2: "Good time to call", no: false });
  assert.deepEqual(say("2026-12-11T12:00"), { l1: "Afternoon at home", l2: "Good time to call", no: false });
  assert.deepEqual(say("2026-12-11T16:59"), { l1: "Afternoon at home", l2: "Good time to call", no: false });
  assert.deepEqual(say("2026-12-11T17:00"), { l1: "Evening at home", l2: "Good time to call", no: false });
  assert.deepEqual(say("2026-12-11T21:59"), { l1: "Evening at home", l2: "Good time to call", no: false });
  assert.deepEqual(say("2026-12-11T22:00"), { l1: "Night at home", l2: "Call after 22:00", no: true });
  assert.deepEqual(say("2026-12-12T07:59"), { l1: "Night at home", l2: "Call after 22:00", no: true });
});

test("15:10 in Tokyo is 01:10 in Toronto: night at home, call after 22:00 (08:00 at home, on the clock here)", () => {
  const c = clocksFor(seedState(), jp("2026-12-12T15:10"));
  assert.deepEqual(c.first, { small: "東京 Tokyo · Sat", big: "15:10", home: false });
  assert.deepEqual(c.second, { small: "Toronto · Sat", big: "01:10", home: true });
  assert.deepEqual(c.say, { l1: "Night at home", l2: "Call after 22:00", no: true });
  assert.equal(c.aria, "Tokyo, Saturday 15:10. Toronto, Saturday 01:10. Night at home, call after 22:00.");
});

test("a day in its own zone: that place's clock, and the call-after time from the two clocks, never a fixed 22:00", () => {
  const s = dec9State({ days: dec9State().days.map((d) => (d.date === "2026-12-09" ? { ...d, tz: "America/Vancouver" } : d)) });
  // 03:00 in Vancouver is 06:00 in Toronto; 08:00 in Toronto is 05:00 in Vancouver.
  const c = clocksFor(s, Date.parse("2026-12-09T03:00:00-08:00"));
  assert.deepEqual(c.first, { small: "Vancouver · Wed", big: "03:00", home: false });
  assert.deepEqual(c.second, { small: "Toronto · Wed", big: "06:00", home: true });
  assert.deepEqual(c.say, { l1: "Night at home", l2: "Call after 05:00", no: true });
});

test("before the trip: home first, Tokyo second, how far ahead Japan is (13 h in Toronto's summer)", () => {
  const c = clocksFor(seedState(), to("2026-11-21T19:00"));
  assert.deepEqual(c.first, { small: "Toronto · Sat", big: "19:00", home: true });
  assert.deepEqual(c.second, { small: "東京 Tokyo · Sun", big: "09:00", home: false });
  assert.deepEqual(c.say, { l1: "Japan is", l2: "14 h ahead", no: false });
  assert.equal(c.aria, "Toronto, Saturday 19:00. Tokyo, Sunday 09:00. Japan is 14 h ahead.");
  assert.equal(clocksFor(seedState(), Date.parse("2026-07-01T12:00:00-04:00")).say.l2, "13 h ahead");
});

test("before the trip: a half-hour difference is said as one decimal", () => {
  const s = seedState({ trip: { ...seedState().trip, tz: "Asia/Kolkata" } });
  const c = clocksFor(s, to("2026-11-21T19:00"));
  assert.deepEqual(c.second, { small: "Kolkata · Sun", big: "05:30", home: false });
  assert.deepEqual(c.say, { l1: "Kolkata is", l2: "10.5 h ahead", no: false });
});

test("no clocks: the evening before and Day 1 in Eastern time, after the trip, not ready", () => {
  assert.equal(clocksFor(dec9State(), et("2026-12-08T17:00")), null, "the eve, on Toronto's clock");
  assert.equal(clocksFor(dec9State(), et("2026-12-09T07:00")), null, "Day 1 in New York: the same offset as home");
  assert.notEqual(clocksFor(dec9State(), et("2026-12-09T12:50")), null, "Day 2 on Japan's clock");
  assert.equal(clocksFor(seedState(), jp("2026-12-21T10:00")), null, "the day after the last day");
  assert.notEqual(clocksFor(seedState(), jp("2026-12-20T23:59")), null, "the last day itself");
  assert.equal(clocksFor(seedState({ status: "loading" }), jp("2026-12-12T08:20")), null);
  assert.equal(clocksFor(seedState({ trip: null }), jp("2026-12-12T08:20")), null);
  assert.equal(clocksFor(null, jp("2026-12-12T08:20")), null);
});

// ---- tonight's hotel ----
test("the hotel key: tonight's stay, with the distance when the phone has a reading and the stay a spot", () => {
  const s = seedState({ stays: [STAY] });
  const now = jp("2026-12-12T08:20");
  assert.deepEqual(hotelKey(s, now, { here: HERE }), { id: "stay1", big: "1.2 km", small: "To the hotel", aria: "Back to the hotel, River inn, 1.2 km" });
  assert.deepEqual(hotelKey(s, now, {}), { id: "stay1", big: "Hotel", small: "Compass", aria: "Back to the hotel, River inn" }, "no reading");
  const noSpot = seedState({ stays: [{ ...STAY, lat: "", lng: "" }] });
  assert.equal(hotelKey(noSpot, now, { here: HERE }).big, "Hotel", "no spot on the plan");
  // A pin on this phone is the spot when there is one.
  const pinned = hotelKey(noSpot, now, { here: HERE, pinOf: (id) => (id === "stay1" ? { lat: 35.7148, lng: 139.7967 } : null) });
  assert.equal(pinned.big, "1.2 km");
});

test("the hotel key: tonight's by the app's night (until 04:00), none on a night with no stay, none before or after the trip", () => {
  const s = seedState({ stays: [STAY, { ...STAY, id: "stay2", name: "Snow lodge", firstNight: "2026-12-15", lastNight: "2026-12-16" }] });
  assert.equal(hotelKey(s, jp("2026-12-14T20:00"), {}).id, "stay1");
  assert.equal(hotelKey(s, jp("2026-12-15T03:59"), {}).id, "stay1", "before 04:00: the bed you go back to");
  assert.equal(hotelKey(s, jp("2026-12-15T04:00"), {}).id, "stay2");
  assert.equal(hotelKey(s, jp("2026-12-17T20:00"), {}), null, "no stay tonight");
  assert.equal(hotelKey(s, to("2026-11-21T19:00"), {}), null, "before the trip");
  assert.equal(hotelKey(seedState({ stays: [{ ...STAY, deleted: true }] }), jp("2026-12-12T08:20"), {}), null, "deleted");
  assert.equal(hotelKey(seedState({ stays: [{ ...STAY, name: "", nameJp: "" }] }), jp("2026-12-12T08:20"), {}), null, "no name: the compass can't name it");
  assert.equal(hotelKey(seedState({ stays: [{ ...STAY, firstNight: "2026-12-20", lastNight: "2026-12-21" }] }), jp("2026-12-21T20:00"), {}), null, "after the trip");
  assert.equal(hotelKey(seedState({ stays: [{ ...STAY, name: "", nameJp: "宿" }] }), jp("2026-12-12T08:20"), {}).aria, "Back to the hotel, 宿");
});

// ---- the strip ----
test("the strip on a trip day with a hotel tonight: both clocks, the short call line, the key", () => {
  const m = stripFor(seedState({ stays: [STAY] }), jp("2026-12-12T08:20"), { here: HERE, owed: NONE });
  assert.equal(m.kind, "clocks");
  assert.deepEqual(m.say, { l1: "Evening at home", l2: "Good to call", no: false });
  assert.equal(m.key.big, "1.2 km");
  assert.equal(m.aria, "Tokyo, Saturday 08:20. Toronto, Friday 18:20. Evening at home, good time to call.");
  const night = stripFor(seedState({ stays: [STAY] }), jp("2026-12-12T15:10"), { owed: NONE });
  assert.equal(night.say.l2, "Call after 22:00", "the night line is short already");
  const noStay = stripFor(seedState(), jp("2026-12-12T08:20"), { owed: NONE });
  assert.deepEqual([noStay.key, noStay.say.l2], [null, "Good time to call"], "no stay: no key, the whole line");
  assert.equal(stripFor(seedState(), to("2026-11-21T19:00"), { owed: NONE }).key, null, "before the trip: no key");
  assert.equal(stripFor(dec9State(), et("2026-12-09T07:00"), { owed: NONE }), null, "Day 1 in Eastern: nothing");
  assert.equal(stripFor(seedState({ status: "loading" }), jp("2026-12-12T08:20"), { owed: NONE }), null);
});

// ---- after the last day (#99 A) ----
const PEOPLE = [{ name: "Mo" }, { name: "Ajen" }, { name: "Trenton" }];
const DEC21 = jp("2026-12-21T10:00");
const over = (me, owed) => overFor(seedState({ me, people: PEOPLE }), DEC21, owed);

test("after the last day: the trip is over, and what is left for me, opening Money", () => {
  const oneOwe = owedOf([{ from: "Ajen", to: "Mo", cents: 22173 }], { Mo: 22173, Ajen: -22173, Trenton: 0 });
  assert.deepEqual(over("Ajen", oneOwe), { kind: "over", small: "全日程", big: "終了", l1: "The trip is over.", l2: "You owe Mo $221.73 · open Money", go: "money", aria: "The trip is over. You owe Mo $221.73. Open Money" });
  assert.equal(over("Mo", oneOwe).l2, "Ajen owes you $221.73 · open Money");
  const two = owedOf([{ from: "Ajen", to: "Mo", cents: 20000 }, { from: "Trenton", to: "Mo", cents: 2173 }], { Mo: 22173, Ajen: -20000, Trenton: -2173 });
  assert.equal(over("Mo", two).l2, "You’re owed $221.73 in all · open Money");
  const owesTwo = owedOf([{ from: "Mo", to: "Ajen", cents: 20000 }, { from: "Mo", to: "Trenton", cents: 2173 }], { Mo: -22173, Ajen: 20000, Trenton: 2173 });
  assert.equal(over("Mo", owesTwo).l2, "You owe $221.73 in all · open Money");
  assert.equal(over("Trenton", oneOwe).l2, "1 payment still open · open Money", "nothing for me, one for the others");
  assert.equal(over("Trenton", owedOf([{ from: "Ajen", to: "Mo", cents: 100 }, { from: "Ajen", to: "Mo", cents: 200 }], { Mo: 300, Ajen: -300, Trenton: 0 })).l2, "2 payments still open · open Money");
  assert.equal(over("Trenton", oneOwe).aria, "The trip is over. 1 payment still open. Open Money");
});

test("after the last day, all settled: the trip is over, alone, and it opens nothing", () => {
  assert.deepEqual(over("Mo", NONE), { kind: "over", small: "全日程", big: "終了", l1: "The trip is over.", l2: "", go: null, aria: "The trip is over." });
  assert.deepEqual(overFor(seedState({ people: PEOPLE }), jp("2027-01-30T10:00"), NONE).l1, "The trip is over.", "weeks later, still");
});

test("not over: the last day itself, during and before the trip; the strip then shows the clocks", () => {
  const owe = owedOf([{ from: "Ajen", to: "Mo", cents: 100 }], { Mo: 100, Ajen: -100, Trenton: 0 });
  assert.equal(over("Ajen", owe).kind, "over");
  assert.equal(overFor(seedState({ me: "Ajen", people: PEOPLE }), jp("2026-12-20T23:59"), owe), null, "Dec 20, the last day");
  assert.equal(overFor(seedState({ me: "Ajen", people: PEOPLE }), to("2026-11-21T19:00"), owe), null);
  assert.equal(overFor(seedState({ status: "loading" }), DEC21, owe), null);
  assert.equal(overFor(seedState({ days: [] }), DEC21, owe), null, "no days on the plan: nothing to be over");
  assert.equal(stripFor(seedState({ me: "Ajen", people: PEOPLE }), DEC21, { owed: owe }).kind, "over");
  assert.equal(stripFor(seedState({ me: "Ajen", people: PEOPLE }), jp("2026-12-20T12:00"), { owed: owe }).kind, "clocks");
  // The day turns by the Days clock (Japan): 23:59 on Dec 20 in Japan is not over, 00:00 on the 21st is.
  assert.equal(overFor(seedState({ me: "Ajen", people: PEOPLE }), jp("2026-12-21T00:00"), owe).kind, "over");
});

test("the money is read only when the trip is over", () => {
  let asked = 0;
  const owed = () => (asked++, { list: [], bal: {} });
  stripFor(seedState(), jp("2026-12-12T08:20"), { owed });
  assert.equal(asked, 0);
  stripFor(seedState(), DEC21, { owed });
  assert.equal(asked, 1);
});
