/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The ride card (js/ride.js): the typed line read key by key, who sits where,
// the change after it, the chips, and where it sits in the Tickets tab and
// the slot on Days. Every train, seat, name and date here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { parseRide, rideCard, isRide } from "../js/ride.js";
import { passCase } from "../js/passcase.js";
import { slotModel } from "../js/nextticket.js";
import { printOf } from "../js/bulkbatch.js";

const PEOPLE = ["Mika", "Aron", "Tess"];
const FULL = "board=ひかり 123 博多; en=Hikari 123 for Hakata; kind=shinkansen; from=品川 Shinagawa; to=名古屋 Nagoya; arr=10:15; track=24; car=7; seats=10A Mika, 10B Aron, 10C Tess; gate=suica; off=Arrives track 15.; walk=Down the stairs.; miss=11:00 ひかり 125";
const stop = (id, time, ride, o = {}) => ({ id, date: "2037-12-12", time, title: "Ride " + id, ride, deleted: false, tkSeat: "", ...o });

test("parseRide: the full line, every key", () => {
  assert.deepEqual(parseRide(FULL), {
    board: "ひかり 123 博多", en: "Hikari 123 for Hakata", kind: "shinkansen",
    from: { jp: "品川", en: "Shinagawa" }, to: { jp: "名古屋", en: "Nagoya" }, arr: "10:15", track: "24", car: "7",
    seats: [{ seat: "10A", who: "Mika" }, { seat: "10B", who: "Aron" }, { seat: "10C", who: "Tess" }],
    gate: "suica", fare: "", noic: false, off: "Arrives track 15.", walk: "Down the stairs.", miss: "11:00 ひかり 125",
  });
});

test("parseRide: order and spacing free, keys in any case, unknown keys ignored", () => {
  const r = parseRide("  TRACK = 3 ;board=こだま 700 新大阪;  colour = red ; Kind=BUS");
  assert.equal(r.board, "こだま 700 新大阪");
  assert.equal(r.track, "3");
  assert.equal(r.kind, "bus");
  assert.equal(r.colour, undefined);
});

test("parseRide: absent keys are empty; kind is train by default", () => {
  assert.deepEqual(parseRide("board=快速 東京"), {
    board: "快速 東京", en: "", kind: "train", from: { jp: "", en: "" }, to: { jp: "", en: "" }, arr: "", track: "", car: "", seats: [], gate: "", fare: "", noic: false, off: "", walk: "", miss: "",
  });
});

test("parseRide: a key that breaks its rule is dropped, the rest stays", () => {
  const base = "board=ひかり 123 博多; track=24";
  const cases = [
    ["en=" + "x".repeat(41), "en", ""], ["kind=plane", "kind", "train"], ["from=" + "あ".repeat(31), "from", { jp: "", en: "" }],
    ["to=" + "a".repeat(31), "to", { jp: "", en: "" }], ["arr=25:00", "arr", ""], ["arr=9:30", "arr", ""], ["car=12345", "car", ""],
    ["seats=" + "1A, ".repeat(21), "seats", []], ["gate=card", "gate", ""], ["fare=" + "¥".repeat(13), "fare", ""], ["noic=no", "noic", false],
    ["off=" + "o".repeat(91), "off", ""], ["walk=" + "w".repeat(91), "walk", ""], ["miss=" + "m".repeat(61), "miss", ""],
  ];
  for (const [bad, key, want] of cases) {
    const r = parseRide(base + "; " + bad);
    assert.deepEqual(r[key], want, bad);
    assert.equal(r.track, "24", bad);
  }
  assert.equal(parseRide("board=ひかり; track=123456789").track, "");
});

test("parseRide: no board, or a board too long, is no card; empty and non-strings are null", () => {
  for (const v of ["track=3; car=4", "board=; track=3", "board=" + "x".repeat(31), "", "   ", null, undefined, 42, {}]) assert.equal(parseRide(v), null, String(v));
  assert.ok(parseRide("board=" + "x".repeat(30)));
});

test("parseRide: a 400-letter line reads", () => {
  const line = ("board=ひかり 123 博多; off=" + "o".repeat(90) + "; walk=" + "w".repeat(90) + "; miss=" + "m".repeat(60) + "; en=" + "e".repeat(25) + "; seats=" + "1A, ".repeat(19) + "1A; x=").padEnd(400, "z");
  assert.equal([...line].length, 400);
  const r = parseRide(line);
  assert.equal(r.off.length, 90);
  assert.equal(r.seats.length, 20);
});

test("parseRide: seats must each be a seat (row number and A to E) with an optional name; one bad entry drops them all", () => {
  const seats = (v) => parseRide("board=b; track=3; seats=" + v);
  assert.deepEqual(seats("16a Mika, 16B").seats, [{ seat: "16a", who: "Mika" }, { seat: "16B", who: "" }]);
  assert.deepEqual(seats("1E, 123C Tess").seats, [{ seat: "1E", who: "" }, { seat: "123C", who: "Tess" }]);
  for (const bad of ["16A Mika 16B Aron", "Mika 16A, Aron 16B", "16F", "1234A", "A16", "16A, , 16B Aron x", "Car 7"]) {
    const r = seats(bad);
    assert.deepEqual(r.seats, [], bad);
    assert.equal(r.track, "3", bad);
  }
  // A missing comma: no seats, so the card falls back to the stop's own seat text.
  const c = rideCard(stop("a", "08:11", "board=b; seats=16A Mika 16B Aron", { tkSeat: "Car 7" }), [], "Mika", PEOPLE);
  assert.equal(c.seat.mode, "none");
});

test("parseRide: a key given twice is dropped, not guessed", () => {
  const r = parseRide("board=ひかり 123 博多; track=24; track=25; car=7");
  assert.equal(r.track, "");
  assert.equal(r.car, "7");
  assert.equal(parseRide("board=ひかり; board=こだま"), null, "two boards: no card");
});

test("parseRide: Japanese and English split at the first ASCII letter", () => {
  const r = (v) => parseRide("board=b; from=" + v).from;
  assert.deepEqual(r("東京 Tokyo"), { jp: "東京", en: "Tokyo" });
  assert.deepEqual(r("富山駅前 Toyama Station"), { jp: "富山駅前", en: "Toyama Station" });
  assert.deepEqual(r("東京"), { jp: "東京", en: "" });
  assert.deepEqual(r("Tokyo"), { jp: "", en: "Tokyo" });
});

test("rideCard: mine prints my seat; the others in trip order with their names; the band says reserved seat", () => {
  const c = rideCard(stop("a", "08:11", FULL), [], "aron", PEOPLE);
  assert.deepEqual(c.seat, { mode: "mine", mine: "10B", others: [{ seat: "10A", who: "Mika" }, { seat: "10C", who: "Tess" }], all: ["10A", "10B", "10C"] });
  assert.deepEqual(c.band, { jp: "新幹線指定券", en: "Reserved seat" });
  assert.equal(c.line, "08:11 · Track 24 · Car 7 · 10B");
  assert.equal(c.rest, "Track 24 · Car 7 · 10B");
  const t = rideCard(stop("a", "08:11", FULL), [], "Tess", PEOPLE);
  assert.equal(t.seat.mine, "10C");
  assert.deepEqual(t.seat.others.map((s) => s.who), ["Mika", "Aron"]);
});

test("rideCard: a phone whose person has no seat, or no name, sees all the seats as ours", () => {
  for (const me of ["", "Nadia"]) {
    const c = rideCard(stop("a", "08:11", FULL), [], me, [...PEOPLE, "Nadia"]);
    assert.deepEqual(c.seat, { mode: "ours", mine: "", others: [], all: ["10A", "10B", "10C"] }, me);
    assert.equal(c.line, "08:11 · Track 24 · Car 7 · 10A 10B 10C");
  }
});

test("rideCard: seats without names are ours, for 2, 3 and 4 seats; a name that is none of us is no name", () => {
  for (const seats of ["1A, 1B", "1A, 1B, 1C", "1A, 1B, 1C, 1D"]) {
    const c = rideCard(stop("a", "08:11", "board=b; seats=" + seats), [], "Mika", PEOPLE);
    assert.equal(c.seat.mode, "ours");
    assert.deepEqual(c.seat.all, seats.split(", "));
  }
  // Never filled in by trip order, and a stranger's name is not this phone's.
  const c = rideCard(stop("a", "08:11", "board=b; seats=1A Zed, 1B, 1C"), [], "Zed", PEOPLE);
  assert.equal(c.seat.mode, "ours");
});

test("rideCard: no seats is mode none, and tkSeat is never read", () => {
  const c = rideCard(stop("a", "08:11", "board=b; track=2", { tkSeat: "Car 9 · 4D" }), [], "Mika", PEOPLE);
  assert.deepEqual(c.seat, { mode: "none", mine: "", others: [], all: [] });
  assert.equal(c.line, "08:11 · Track 2");
  assert.deepEqual(rideCard(stop("a", "08:11", "board=b; kind=shinkansen"), [], "", []).band, { jp: "新幹線", en: "Shinkansen" });
});

test("rideCard: the change is the next ride 1 to 45 minutes after the arrival, the same day", () => {
  const first = stop("a", "08:11", "board=ひかり 123 博多; arr=10:15");
  const next = (time, o = {}) => stop("b", time, "board=特急 しなの 長野; to=長野 Nagano; gate=paper; fare=¥990; noic=yes; walk=Up the stairs.; miss=11:00", o);
  const c = rideCard(first, [first, next("10:30")], "", PEOPLE);
  assert.deepEqual(c.change, {
    id: "b", min: 15, time: "10:30", board: "特急 しなの 長野", to: { jp: "長野", en: "Nagano" }, walk: "Up the stairs.",
    chips: [{ text: "現金 CASH ¥990", style: "inv" }, { text: "きっぷ PAPER TICKET", style: "" }, { text: "Suica", style: "no" }], miss: "11:00",
  });
  assert.equal(rideCard(first, [first, next("11:00")], "", PEOPLE).change.min, 45);
  assert.equal(rideCard(first, [first, next("11:01")], "", PEOPLE).change, null, "46 minutes");
  assert.equal(rideCard(first, [first, next("10:15")], "", PEOPLE).change, null, "0 minutes");
  assert.equal(rideCard(first, [first, next("10:30", { deleted: true })], "", PEOPLE).change, null, "deleted");
  assert.equal(rideCard(first, [first, next("10:30", { date: "2037-12-13" })], "", PEOPLE).change, null, "another day");
  assert.equal(rideCard(first, [first, next("10:30", { ride: "" })], "", PEOPLE).change, null, "not a ride");
  // A deleted ride is skipped for the live one after it; a stop with no ride between is passed over.
  const live = stop("c", "10:40", "board=快速 長野");
  const plain = stop("p", "10:20", "");
  assert.equal(rideCard(first, [first, next("10:30", { deleted: true }), plain, live], "", PEOPLE).change.id, "c");
  const noArr = stop("a", "08:11", "board=ひかり 123 博多");
  assert.equal(rideCard(noArr, [noArr, next("08:30")], "", PEOPLE).change, null, "no arrival");
});

test("rideCard: the gate and the chips, for every gate, with and without a fare and noic", () => {
  const card = (rest) => rideCard(stop("a", "08:11", "board=b; " + rest), [], "", []);
  assert.deepEqual(card("gate=suica").gate, { kind: "suica", big: "Suica タッチ", say: "Tap your own Suica at the gate. Your seat is on it. Nothing to show, no paper." });
  assert.deepEqual(card("gate=ic").gate, { kind: "ic", big: "IC タッチ", say: "Tap any IC card. The fare comes off it." });
  assert.deepEqual(card("gate=voucher").gate, { kind: "voucher", big: "引換", say: "Show the voucher at the counter first." });
  for (const g of ["suica", "ic", "voucher"]) {
    assert.deepEqual(card("gate=" + g).chips, []);
    assert.deepEqual(card("gate=" + g + "; fare=¥100").chips, [], "a fare prints only for cash or paper");
    assert.deepEqual(card("gate=" + g + "; noic=yes").chips, [{ text: "Suica", style: "no" }]);
  }
  assert.equal(card("gate=paper").gate, null);
  assert.deepEqual(card("gate=paper").chips, [{ text: "きっぷ PAPER TICKET", style: "" }]);
  assert.deepEqual(card("gate=paper; fare=¥500; noic=yes").chips, [{ text: "現金 CASH ¥500", style: "inv" }, { text: "きっぷ PAPER TICKET", style: "" }, { text: "Suica", style: "no" }]);
  assert.equal(card("gate=cash").gate, null);
  assert.deepEqual(card("gate=cash").chips, [{ text: "現金 CASH", style: "inv" }]);
  assert.deepEqual(card("gate=cash; fare=¥300").chips, [{ text: "現金 CASH ¥300", style: "inv" }]);
  assert.deepEqual(card("noic=yes").chips, [{ text: "Suica", style: "no" }]);
  assert.equal(card("").gate, null);
});

test("a flight with a ride cell is not a ride card; a deleted stop is none", () => {
  assert.equal(rideCard(stop("a", "08:11", FULL, { tkLater: "boarding" }), [], "", PEOPLE), null);
  assert.equal(isRide(stop("a", "08:11", FULL, { tkLater: "boarding" })), false);
  assert.equal(isRide(stop("a", "08:11", FULL, { deleted: true })), false);
  assert.equal(isRide(stop("a", "08:11", FULL)), true);
  assert.equal(isRide(stop("a", "08:11", "")), false);
  assert.equal(rideCard(stop("a", "08:11", "track=4"), [], "", PEOPLE), null);
});

// ---- the Tickets tab and the slot on Days ----
const TRIP = { name: "Trip", start: "2037-12-10", end: "2037-12-20", tz: "Asia/Tokyo" };
const DAYS = Array.from({ length: 11 }, (_, i) => ({ date: "2037-12-" + (10 + i), lineJp: "線", lineEn: "Line", lineColour: "#336699" }));
const state = (stops, tickets) => ({ status: "ready", me: "Aron", people: PEOPLE.map((name) => ({ name })), trip: TRIP, days: DAYS, stops, tickets, ticketsReady: true });
const pic = (id, stopId) => ({ id, stop: stopId, who: "", seat: "", page: 1, mime: "image/png" });
const BEFORE = Date.parse("2037-12-11T10:00:00+09:00");
const DAY = Date.parse("2037-12-12T07:00:00+09:00");

test("pass case: a pictured ride keeps its place and carries its card; a stop with no ride line carries none", () => {
  const stops = [stop("a", "08:11", FULL), stop("z", "07:30", "", { title: "Museum" })];
  const c = passCase(state(stops, [pic("pa", "a"), pic("pz", "z")]), BEFORE, { have: () => true });
  assert.deepEqual([c.next.id, ...c.later.map((t) => t.id)], ["z", "a"]);
  assert.equal(c.next.ride, null);
  const a = c.later[0];
  assert.equal(a.ride.board, "ひかり 123 博多");
  assert.equal(a.ride.line, "08:11 · Track 24 · Car 7 · 10B");
  assert.equal(a.title, "Ride a");
  assert.equal(c.toCome, 2);
  // Phase 1: a ride with no picture is not (yet) a ticket in the case.
  const none = passCase(state([stop("a", "08:11", FULL)], []), BEFORE, { have: () => true });
  assert.equal(none.next, null);
});

test("slot on Days: a ride's title is the board and from → to; its line is the day and the card's line", () => {
  const s = state([stop("a", "08:11", FULL)], [pic("pa", "a")]);
  const m = slotModel(s, BEFORE, { have: () => true });
  assert.equal(m.title, "ひかり 123 博多 · Shinagawa → Nagoya");
  assert.equal(m.line, "Sat Dec 12 · 08:11 · Track 24 · Car 7 · 10B");
  assert.match(m.aria, /Hikari 123 for Hakata, Sat Dec 12 08:11, track 24, car 7, your seat 10B/);
  // Today, with a leave line: the lead then the track, car and seat.
  const t = slotModel(s, DAY, { have: () => true });
  assert.match(t.line, / · Track 24 · Car 7 · 10B$/);
  // A ride without from or to: the board alone.
  const b = slotModel(state([stop("a", "08:11", "board=快速 東京; track=2")], [pic("pa", "a")]), BEFORE, { have: () => true });
  assert.equal(b.title, "快速 東京");
  assert.equal(b.line, "Sat Dec 12 · 08:11 · Track 2");
});

test("bulk add's print: a stop with no ride line prints as before; one given a ride line since is changed (Take all back leaves it)", () => {
  const plain = { id: "s", date: "2037-12-12", time: "08:11", title: "Train" };
  assert.equal(printOf({ ...plain, ride: "" }), printOf(plain));
  assert.notEqual(printOf({ ...plain, ride: "board=ひかり 123 博多" }), printOf(plain));
});
