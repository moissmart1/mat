/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The strip at the top of Days (#98 C, #99 A): the two clocks and whether it
// is a good time to call home, tonight's hotel on its key, and after the last
// day the message that the trip is over. Every name here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { clocksFor, hotelKey, overFor, stripFor, leftToSettle, arrivalFor } from "../js/board.js";
import { dec9State, seedState, et } from "./fixtures/dec9.js";

const jp = (iso) => Date.parse(iso + ":00+09:00");
const to = (iso) => Date.parse(iso + ":00-05:00");
const STAY = { id: "stay1", name: "River inn", nameJp: "川の宿", firstNight: "2037-12-10", lastNight: "2037-12-14", lat: 35.7148, lng: 139.7967, deleted: false };
const HERE = { lat: 35.7148, lng: 139.7967 - 0.0133, at: 0, accuracy: 20 }; // about 1.2 km west
const owedOf = (list, bal) => () => ({ list, bal });
const NONE = owedOf([], { Mika: 0, Aron: 0, Tess: 0 });

// ---- the clocks ----
test("on the trip at 08:20 in Tokyo: here first, home second, no call line", () => {
  const c = clocksFor(seedState(), jp("2037-12-12T08:20"));
  assert.deepEqual(c.first, { small: "東京 Tokyo · Sat", big: "08:20", home: false });
  assert.deepEqual(c.second, { small: "Toronto · Fri", big: "18:20", home: true });
  assert.equal(c.say, null);
  assert.equal(c.aria, "Tokyo, Saturday 08:20. Toronto, Friday 18:20.");
  const night = clocksFor(seedState(), jp("2037-12-12T15:10"));
  assert.deepEqual([night.first.big, night.second, night.say], ["15:10", { small: "Toronto · Sat", big: "01:10", home: true }, null]);
});

test("a day in its own zone: that place's clock first", () => {
  const s = dec9State({ days: dec9State().days.map((d) => (d.date === "2037-12-09" ? { ...d, tz: "America/Vancouver" } : d)) });
  const c = clocksFor(s, Date.parse("2037-12-09T03:00:00-08:00"));
  assert.deepEqual(c.first, { small: "Vancouver · Wed", big: "03:00", home: false });
  assert.deepEqual(c.second, { small: "Toronto · Wed", big: "06:00", home: true });
  assert.equal(c.say, null);
});

test("before the trip: home first, Tokyo second, how far ahead Japan is (13 h in Toronto's summer)", () => {
  const c = clocksFor(seedState(), to("2037-11-21T19:00"));
  assert.deepEqual(c.first, { small: "Toronto · Sat", big: "19:00", home: true });
  assert.deepEqual(c.second, { small: "東京 Tokyo · Sun", big: "09:00", home: false });
  assert.deepEqual(c.say, { l1: "Japan is", l2: "14 h ahead" });
  assert.equal(c.aria, "Toronto, Saturday 19:00. Tokyo, Sunday 09:00. Japan is 14 h ahead.");
  assert.equal(clocksFor(seedState(), Date.parse("2037-07-01T12:00:00-04:00")).say.l2, "13 h ahead");
});

test("before the trip: a half-hour difference is said as one decimal", () => {
  const s = seedState({ trip: { ...seedState().trip, tz: "Asia/Kolkata" } });
  const c = clocksFor(s, to("2037-11-21T19:00"));
  assert.deepEqual(c.second, { small: "Kolkata · Sun", big: "05:30", home: false });
  assert.deepEqual(c.say, { l1: "Kolkata is", l2: "10.5 h ahead" });
});

test("home's offset: before the trip, the evening before and Day 1 in Eastern time all show Toronto with Japan beside it; the trip's own days show here first", () => {
  const s = dec9State();
  const pre = (c) => c && [c.first.small, c.first.big, c.second.small, c.second.big, c.say && c.say.l1 + " " + c.say.l2];
  assert.deepEqual(pre(clocksFor(s, et("2037-12-07T09:00"))), ["Toronto · Mon", "09:00", "東京 Tokyo · Mon", "23:00", "Japan is 14 h ahead"], "Dec 7 09:00, Japan still on the 7th");
  assert.deepEqual(pre(clocksFor(s, et("2037-12-07T13:00"))), ["Toronto · Mon", "13:00", "東京 Tokyo · Tue", "03:00", "Japan is 14 h ahead"], "Dec 7 13:00, the Days clock already on the eve's zone");
  assert.deepEqual(pre(clocksFor(s, et("2037-12-08T00:30"))), ["Toronto · Tue", "00:30", "東京 Tokyo · Tue", "14:30", "Japan is 14 h ahead"], "Dec 8 00:30, the eve begun");
  assert.deepEqual(pre(clocksFor(s, et("2037-12-08T17:00"))), ["Toronto · Tue", "17:00", "東京 Tokyo · Wed", "07:00", "Japan is 14 h ahead"], "Dec 8 17:00");
  assert.deepEqual(pre(clocksFor(s, et("2037-12-08T20:00"))), ["Toronto · Tue", "20:00", "東京 Tokyo · Wed", "10:00", "Japan is 14 h ahead"], "the eve's bus evening");
  assert.deepEqual(pre(clocksFor(s, et("2037-12-09T07:00"))), ["Toronto · Wed", "07:00", "東京 Tokyo · Wed", "21:00", "Japan is 14 h ahead"], "Day 1, the travel day in New York");
  // The line takes the key's room: no hotel key on a home-offset trip day.
  const day1 = stripFor(dec9State({ stays: [{ ...STAY, firstNight: "2037-12-09", lastNight: "2037-12-09" }] }), et("2037-12-09T07:00"));
  assert.deepEqual([day1.kind, day1.say.l1, day1.key], ["clocks", "Japan is", null]);
  const japan = clocksFor(s, et("2037-12-09T12:50"));
  assert.deepEqual([japan.first.small.startsWith("東京 Tokyo"), japan.second.home, japan.say], [true, true, null], "Day 2 on Japan's clock: here first");
  const tokyo = clocksFor(s, jp("2037-12-10T19:00"));
  assert.deepEqual([tokyo.first.small, tokyo.first.big, tokyo.second.big, tokyo.say], ["東京 Tokyo · Thu", "19:00", "05:00", null], "Dec 10 in Tokyo");
});

test("Dec 20 in Eastern time after the return: the over message once Japan's last day is past; a return day kept on Eastern time shows Japan beside home", () => {
  assert.equal(clocksFor(dec9State(), et("2037-12-20T20:00")), null);
  assert.equal(stripFor(dec9State(), et("2037-12-20T20:00")).kind, "over");
  const back = dec9State({ days: dec9State().days.map((d) => (d.date === "2037-12-20" ? { ...d, tz: "America/New_York" } : d)) });
  // With no timed stop the day holds until Japan's midnight ending it (js/plan.js daySpan): 10:00 in Toronto.
  const c = clocksFor(back, et("2037-12-20T08:00"));
  assert.deepEqual([c.first.small, c.first.big, c.second.small, c.second.big, c.say.l2], ["Toronto · Sun", "08:00", "東京 Tokyo · Sun", "22:00", "14 h ahead"]);
});

test("no clocks: a destination on home's own offset, after the trip, not ready", () => {
  const near = seedState({ trip: { ...seedState().trip, tz: "America/New_York" } });
  assert.equal(clocksFor(near, Date.parse("2037-11-21T19:00:00-05:00")), null, "before a trip to New York");
  assert.equal(clocksFor(near, Date.parse("2037-12-12T08:20:00-05:00")), null, "on a trip to New York");
  assert.equal(clocksFor(seedState(), jp("2037-12-21T10:00")), null, "the day after the last day");
  assert.notEqual(clocksFor(seedState(), jp("2037-12-20T23:59")), null, "the last day itself");
  assert.equal(clocksFor(seedState({ status: "loading" }), jp("2037-12-12T08:20")), null);
  assert.equal(clocksFor(seedState({ trip: null }), jp("2037-12-12T08:20")), null);
  assert.equal(clocksFor(null, jp("2037-12-12T08:20")), null);
});

// ---- tonight's hotel ----
test("the hotel key: tonight's stay, with the distance when the phone has a reading and the stay a spot", () => {
  const s = seedState({ stays: [STAY] });
  const now = jp("2037-12-12T08:20");
  assert.deepEqual(hotelKey(s, now, { here: HERE }), { id: "stay1", far: "1.2 km", aria: "Compass to the hotel, 1.2 km" });
  assert.deepEqual(hotelKey(s, now, {}), { id: "stay1", far: "", aria: "Compass to the hotel" }, "no reading");
  const noSpot = seedState({ stays: [{ ...STAY, lat: "", lng: "" }] });
  assert.equal(hotelKey(noSpot, now, { here: HERE }).far, "", "no spot on the plan");
  // A pin on this phone is the spot when there is one.
  const pinned = hotelKey(noSpot, now, { here: HERE, pinOf: (id) => (id === "stay1" ? { lat: 35.7148, lng: 139.7967 } : null) });
  assert.equal(pinned.far, "1.2 km");
});

test("the hotel key: tonight's by the app's night (until 04:00), none on a night with no stay, none before or after the trip", () => {
  const s = seedState({ stays: [STAY, { ...STAY, id: "stay2", name: "Snow lodge", firstNight: "2037-12-15", lastNight: "2037-12-16" }] });
  assert.equal(hotelKey(s, jp("2037-12-14T20:00"), {}).id, "stay1");
  assert.equal(hotelKey(s, jp("2037-12-15T03:59"), {}).id, "stay1", "before 04:00: the bed you go back to");
  assert.equal(hotelKey(s, jp("2037-12-15T04:00"), {}).id, "stay2");
  assert.equal(hotelKey(s, jp("2037-12-17T20:00"), {}), null, "no stay tonight");
  assert.equal(hotelKey(s, to("2037-11-21T19:00"), {}), null, "before the trip");
  assert.equal(hotelKey(seedState({ stays: [{ ...STAY, deleted: true }] }), jp("2037-12-12T08:20"), {}), null, "deleted");
  assert.equal(hotelKey(seedState({ stays: [{ ...STAY, name: "", nameJp: "" }] }), jp("2037-12-12T08:20"), {}), null, "no name: the compass can't name it");
  assert.equal(hotelKey(seedState({ stays: [{ ...STAY, firstNight: "2037-12-20", lastNight: "2037-12-21" }] }), jp("2037-12-21T20:00"), {}), null, "after the trip");
  assert.equal(hotelKey(seedState({ stays: [{ ...STAY, name: "", nameJp: "宿" }] }), jp("2037-12-12T08:20"), {}).id, "stay1", "a Japanese name alone is enough");
});

// ---- the strip ----
test("the strip on a trip day with a hotel tonight: both clocks and the key, no call line", () => {
  const m = stripFor(seedState({ stays: [STAY] }), jp("2037-12-12T08:20"), { here: HERE, owed: NONE });
  assert.equal(m.kind, "clocks");
  assert.equal(m.say, null);
  assert.equal(m.key.far, "1.2 km");
  assert.equal(m.aria, "Tokyo, Saturday 08:20. Toronto, Friday 18:20.");
  const noStay = stripFor(seedState(), jp("2037-12-12T08:20"), { owed: NONE });
  assert.deepEqual([noStay.key, noStay.say], [null, null], "no stay: the two clocks alone");
  const before = stripFor(seedState(), to("2037-11-21T19:00"), { owed: NONE });
  assert.deepEqual([before.key, before.say], [null, { l1: "Japan is", l2: "14 h ahead" }], "before the trip: as it was");
  const day1 = stripFor(dec9State(), et("2037-12-09T07:00"), { owed: NONE });
  assert.deepEqual([day1.kind, day1.key, day1.say], ["clocks", null, { l1: "Japan is", l2: "14 h ahead" }], "Day 1 in Eastern: Toronto with Japan beside it");
  assert.equal(stripFor(seedState({ status: "loading" }), jp("2037-12-12T08:20"), { owed: NONE }), null);
});

// ---- after the last day (#99 A) ----
const PEOPLE = [{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }];
const DEC21 = jp("2037-12-21T10:00");
const over = (me, owed) => overFor(seedState({ me, people: PEOPLE }), DEC21, owed);

test("after the last day: the trip is over, and what is left for me, opening Money", () => {
  const oneOwe = owedOf([{ from: "Aron", to: "Mika", cents: 22173 }], { Mika: 22173, Aron: -22173, Tess: 0 });
  assert.deepEqual(over("Aron", oneOwe), { kind: "over", small: "全日程", big: "終了", l1: "The trip is over.", l2: "You owe Mika C$221.73 · open Money", go: "money", aria: "The trip is over. You owe Mika C$221.73. Open Money" });
  assert.equal(over("Mika", oneOwe).l2, "Aron owes you C$221.73 · open Money");
  const two = owedOf([{ from: "Aron", to: "Mika", cents: 20000 }, { from: "Tess", to: "Mika", cents: 2173 }], { Mika: 22173, Aron: -20000, Tess: -2173 });
  assert.equal(over("Mika", two).l2, "You’re owed C$221.73 in all · open Money");
  const owesTwo = owedOf([{ from: "Mika", to: "Aron", cents: 20000 }, { from: "Mika", to: "Tess", cents: 2173 }], { Mika: -22173, Aron: 20000, Tess: 2173 });
  assert.equal(over("Mika", owesTwo).l2, "You owe C$221.73 in all · open Money");
  assert.equal(over("Tess", oneOwe).l2, "1 payment still open · open Money", "nothing for me, one for the others");
  assert.equal(over("Tess", owedOf([{ from: "Aron", to: "Mika", cents: 100 }, { from: "Aron", to: "Mika", cents: 200 }], { Mika: 300, Aron: -300, Tess: 0 })).l2, "2 payments still open · open Money");
  assert.equal(over("Tess", oneOwe).aria, "The trip is over. 1 payment still open. Open Money");
});

test("after the last day, all settled: the trip is over, alone, and it opens nothing", () => {
  assert.deepEqual(over("Mika", NONE), { kind: "over", small: "全日程", big: "終了", l1: "The trip is over.", l2: "", go: null, aria: "The trip is over." });
  assert.deepEqual(overFor(seedState({ people: PEOPLE }), jp("2038-01-30T10:00"), NONE).l1, "The trip is over.", "weeks later, still");
});

test("not over: the last day itself, during and before the trip; the strip then shows the clocks", () => {
  const owe = owedOf([{ from: "Aron", to: "Mika", cents: 100 }], { Mika: 100, Aron: -100, Tess: 0 });
  assert.equal(over("Aron", owe).kind, "over");
  assert.equal(overFor(seedState({ me: "Aron", people: PEOPLE }), jp("2037-12-20T23:59"), owe), null, "Dec 20, the last day");
  assert.equal(overFor(seedState({ me: "Aron", people: PEOPLE }), to("2037-11-21T19:00"), owe), null);
  assert.equal(overFor(seedState({ status: "loading" }), DEC21, owe), null);
  assert.equal(overFor(seedState({ days: [] }), DEC21, owe), null, "no days on the plan: nothing to be over");
  assert.equal(stripFor(seedState({ me: "Aron", people: PEOPLE }), DEC21, { owed: owe }).kind, "over");
  assert.equal(stripFor(seedState({ me: "Aron", people: PEOPLE }), jp("2037-12-20T12:00"), { owed: owe }).kind, "clocks");
  // The day turns by the Days clock (Japan): 23:59 on Dec 20 in Japan is not over, 00:00 on the 21st is.
  assert.equal(overFor(seedState({ me: "Aron", people: PEOPLE }), jp("2037-12-21T00:00"), owe).kind, "over");
});

test("the money is read only when the trip is over", () => {
  let asked = 0;
  const owed = () => (asked++, { list: [], bal: {} });
  stripFor(seedState(), jp("2037-12-12T08:20"), { owed });
  assert.equal(asked, 0);
  stripFor(seedState(), DEC21, { owed });
  assert.equal(asked, 1);
});

// ---- what Money says is not settled yet (review M2) ----
test("after the last day with yen lines still waiting for a rate: no amount, no 'settled', the lines are said and it opens Money", () => {
  const oneOwe = { list: [{ from: "Aron", to: "Mika", cents: 22173 }], bal: { Mika: 22173, Aron: -22173, Tess: 0 } };
  const m = over("Aron", () => ({ ...oneOwe, held: 1 }));
  assert.deepEqual([m.l2, m.go, m.aria], ["1 line in yen not counted yet · open Money", "money", "The trip is over. 1 line in yen not counted yet. Open Money"]);
  assert.equal(over("Aron", () => ({ list: [], bal: {}, held: 2 })).l2, "2 lines in yen not counted yet · open Money", "all else settled");
});

test("after the last day with a provisional settlement: the amount says provisional; nothing open says the balance is provisional", () => {
  const oneOwe = { list: [{ from: "Aron", to: "Mika", cents: 22173 }], bal: { Mika: 22173, Aron: -22173, Tess: 0 } };
  const m = over("Aron", () => ({ ...oneOwe, provisional: true }));
  assert.deepEqual([m.l2, m.aria], ["You owe Mika C$221.73, provisional · open Money", "The trip is over. You owe Mika C$221.73, provisional. Open Money"]);
  const none = over("Aron", () => ({ list: [], bal: {}, provisional: true }));
  assert.deepEqual([none.l2, none.go], ["Provisional balance · open Money", "money"]);
});

test("leftToSettle: a payment open for anyone, or a yen line waiting for a rate", () => {
  assert.equal(leftToSettle({ list: [{ from: "Aron", to: "Mika", cents: 1 }], held: 0 }), true);
  assert.equal(leftToSettle({ list: [], held: 1 }), true);
  assert.equal(leftToSettle({ list: [], held: 0, provisional: true }), false, "provisional alone is a sync in progress, not money owed");
  assert.equal(leftToSettle({ list: [] }), false);
  assert.equal(leftToSettle(null), false);
});

// ---- the arrival board's words (effect 3B) ----
const JP = 540; // the phone's own offset on Japan time, in minutes
const TO = -300; // and on Toronto's winter time
const ARR = (s, ms, phoneOffsetMin, mark = []) => arrivalFor(s, ms, { phoneOffsetMin, mark });

test("arrival: the first day in Japan, phone on Japan time: the four words", () => {
  assert.deepEqual(ARR(seedState(), jp("2037-12-10T15:00"), JP), { date: "12.10 THU", city: "Tokyo", local: "15:00", home: "01:00" });
});

test("arrival: the first day, phone still on home time: nothing; the day after: the words (the fallback)", () => {
  assert.equal(ARR(seedState(), jp("2037-12-10T15:00"), TO), null);
  assert.deepEqual(ARR(seedState(), jp("2037-12-11T09:30"), TO), { date: "12.11 FRI", city: "Tokyo", local: "09:30", home: "19:30" });
});

test("arrival: a departure day on home time never qualifies, in either phone zone; Day 2 is the arrival day", () => {
  const s = dec9State();
  const dep = et("2037-12-09T07:00");
  assert.equal(ARR(s, dep, TO), null);
  assert.equal(ARR(s, dep, JP), null, "a phone set to Japan time at the departure airport");
  assert.equal(ARR(s, et("2037-12-08T17:00"), TO), null, "the eve");
  assert.equal(ARR(s, jp("2037-12-10T12:00"), TO), null, "arrival day, phone on home time");
  assert.equal(ARR(s, jp("2037-12-10T12:00"), JP).date, "12.10 THU");
  assert.equal(ARR(s, jp("2037-12-11T12:00"), TO).date, "12.11 FRI");
});

test("arrival: never before the trip or after the last day", () => {
  for (const off of [JP, TO]) {
    assert.equal(ARR(seedState(), to("2037-11-21T19:00"), off), null);
    assert.equal(ARR(seedState(), jp("2037-12-21T10:00"), off), null);
  }
  assert.notEqual(ARR(seedState(), jp("2037-12-20T23:00"), JP), null, "the last day itself");
});

test("arrival: a mark in the list, an unreadable list or a state not ready: nothing", () => {
  const at = jp("2037-12-10T15:00");
  assert.equal(ARR(seedState(), at, JP, ["clock"]), null);
  assert.equal(ARR(seedState(), at, JP, ["off"]), null);
  assert.equal(ARR(seedState(), at, JP, null), null);
  assert.notEqual(ARR(seedState(), at, JP, ["some other mark"]), null);
  assert.equal(ARR(seedState({ status: "loading" }), at, JP), null);
  assert.equal(ARR(null, at, JP), null);
});

test("arrival: a trip whose zone is home's own offset: nothing to arrive into", () => {
  const s = seedState({ trip: { ...seedState().trip, tz: "America/New_York" } });
  assert.equal(ARR(s, Date.parse("2037-12-12T12:00:00-05:00"), TO), null);
});
