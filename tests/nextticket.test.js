/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Your next ticket in the slot above the bar (js/nextticket.js slotModel):
// which ticket, and every word on it, for each whose. Every stop, seat,
// picture and reference here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { slotModel, LABELS } from "../js/nextticket.js";
import { passCase } from "../js/passcase.js";

const TZ = "Asia/Tokyo";
const TRIP = { name: "Trip", start: "2037-12-10", end: "2037-12-20", tz: TZ };
const DAYS = Array.from({ length: 11 }, (_, i) => ({ date: "2037-12-" + (10 + i), lineJp: "線", lineEn: "Line", lineColour: "#9ACD32" }));
const PEOPLE = [{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }];
const at = (iso) => Date.parse(iso);
const stop = (id, date, time, o = {}) => ({ id, date, time, title: "Shibuya Sky", detail: "", place: "", travelMin: 0, deleted: false, tkRef: "", tkName: "", tkPeople: "", tkSeat: "", ...o });
const pic = (id, stopId, o = {}) => ({ id, stop: stopId, who: "", seat: "", page: 1, mime: "image/png", ...o });
const state = (o = {}) => ({ status: "ready", me: "Aron", people: PEOPLE, trip: TRIP, days: DAYS, stops: [], tickets: [], ticketsReady: true, ...o });
const have = () => true;
// 13:20 on Sat Dec 12 in Japan (Day 3); and three weeks before the trip.
const NOON = at("2037-12-12T13:20:00+09:00");
const BEFORE = at("2037-11-21T10:00:00+09:00");

// Shibuya Sky at 14:00, 30 min to get there, with three per-person codes.
const sky = (o = {}, pics = null) =>
  state({
    stops: [stop("sky", "2037-12-12", "14:00", { travelMin: 30, tkSeat: "Car 7 · 10A–C", ...o })],
    tickets: pics || [pic("m", "sky", { who: "Mika", seat: "Car 7 · 10A" }), pic("a", "sky", { who: "Aron", seat: "Car 7 · 10B" }), pic("t", "sky", { who: "Tess", seat: "Car 7 · 10C" })],
  });

test("the labels: whose in words, the Japanese apart", () => {
  assert.deepEqual(LABELS, {
    mine: { jp: "あなたの切符", en: "Your next ticket" },
    all: { jp: "全員", en: "Next ticket · all of us" },
    none: { jp: "つぎの切符", en: "Next ticket" },
  });
});

test("mine, another day (before the trip): the date, time and my seat; no tag", () => {
  const m = slotModel(sky(), BEFORE, { have });
  assert.equal(m.id, "sky");
  assert.equal(m.whose.kind, "mine");
  assert.deepEqual(m.label, LABELS.mine);
  assert.equal(m.tag, "");
  assert.equal(m.title, "Shibuya Sky");
  assert.equal(m.line, "Sat Dec 12 · 14:00 · Car 7 · 10B");
  assert.equal(m.aria, "Show your ticket: Shibuya Sky, Sat Dec 12 14:00, Car 7 · 10B");
  assert.equal(m.colour, "#9ACD32");
  assert.equal(typeof m.ink, "string");
});

test("mine, today with a leave line: こんど, the lead as the case prints it, nothing else", () => {
  const m = slotModel(sky(), NOON, { have });
  assert.equal(m.tag, "こんど");
  assert.equal(m.line, "Leave by 13:30 · in 10 min");
  assert.equal(m.line, passCase(sky(), NOON, { have }).next.lead, "one source with the pass case");
  assert.equal(m.aria, "Show your ticket: Shibuya Sky, Leave by 13:30 · in 10 min, Car 7 · 10B");
});

test("today with no leave line (no time): Today and the seat", () => {
  const m = slotModel(sky({ time: "" }), NOON, { have });
  assert.equal(m.tag, "こんど");
  assert.equal(m.line, "Today · Car 7 · 10B");
  assert.equal(m.aria, "Show your ticket: Shibuya Sky, today, Car 7 · 10B");
});

test("no seat anywhere: the line and the label end at the time; no time on another day: the date alone", () => {
  const bare = [pic("m", "sky", { who: "Mika" }), pic("a", "sky", { who: "Aron" })];
  const m = slotModel(sky({ tkSeat: "" }, bare), BEFORE, { have });
  assert.equal(m.line, "Sat Dec 12 · 14:00");
  assert.equal(m.aria, "Show your ticket: Shibuya Sky, Sat Dec 12 14:00");
  const untimed = slotModel(sky({ tkSeat: "", time: "" }, bare), BEFORE, { have });
  assert.equal(untimed.line, "Sat Dec 12");
  assert.equal(untimed.aria, "Show your ticket: Shibuya Sky, Sat Dec 12");
  // My own picture has no seat: the booking line's by lineSeatFor (#170): a line naming none of us is the group's.
  assert.equal(slotModel(sky({}, bare), BEFORE, { have }).line, "Sat Dec 12 · 14:00 · Car 7 · 10A–C, all of us");
  assert.equal(slotModel(sky({ tkName: "MIKA" }, bare), BEFORE, { have }).line, "Sat Dec 12 · 14:00", "Mika's seat is not mine");
  assert.equal(slotModel(sky({ tkName: "ARON" }, bare), BEFORE, { have }).line, "Sat Dec 12 · 14:00 · Car 7 · 10A–C");
  // Today, no time and no seat: Today.
  assert.equal(slotModel(sky({ tkSeat: "", time: "" }, bare), NOON, { have }).line, "Today");
});

test("all of us: one code for everyone, with the stop's seat", () => {
  const m = slotModel(sky({}, [pic("o", "sky")]), BEFORE, { have });
  assert.equal(m.whose.kind, "all");
  assert.deepEqual(m.label, LABELS.all);
  assert.equal(m.line, "Sat Dec 12 · 14:00 · Car 7 · 10A–C");
  assert.equal(m.aria, "Show the ticket for all of us: Shibuya Sky, Sat Dec 12 14:00, Car 7 · 10A–C");
  const today = slotModel(sky({}, [pic("o", "sky")]), NOON, { have });
  assert.equal(today.line, "Leave by 13:30 · in 10 min");
  assert.equal(today.aria, "Show the ticket for all of us: Shibuya Sky, Leave by 13:30 · in 10 min, Car 7 · 10A–C");
});

test("a booking is never your next ticket: a number alone, or booking pages alone, leave the slot empty; beside a ticket it changes nothing", () => {
  assert.equal(slotModel(sky({ tkRef: "TEST-0412", tkSeat: "Table 4" }, []), BEFORE, { have }), null, "a number alone");
  assert.equal(slotModel(sky({}, [pic("b1", "sky", { role: "booking" }), pic("b2", "sky", { role: "booking", page: 2 })]), BEFORE, { have }), null, "booking pages alone");
  const both = slotModel(sky({ tkRef: "TEST-3001" }, [...sky().tickets, pic("b1", "sky", { role: "booking", page: 2 })]), BEFORE, { have });
  const plain = slotModel(sky({ tkRef: "TEST-3001" }), BEFORE, { have });
  assert.deepEqual(both, plain);
  assert.equal(both.whose.kind, "mine");
});

test("none for you yet: others have codes, you have none; shown on purpose", () => {
  const two = [pic("m", "sky", { who: "Mika", seat: "Car 7 · 10A" }), pic("t", "sky", { who: "Tess", seat: "Car 7 · 10C" })];
  const m = slotModel(sky({}, two), BEFORE, { have });
  assert.equal(m.whose.kind, "none");
  assert.deepEqual(m.whose.holders, ["Mika", "Tess"]);
  assert.deepEqual(m.label, LABELS.none);
  assert.equal(m.line, "Sat Dec 12 · 14:00 · none for you yet");
  assert.equal(m.aria, "Show ticket: Shibuya Sky, Sat Dec 12 14:00, no code for you yet");
  const today = slotModel(sky({}, two), NOON, { have });
  assert.equal(today.line, "Leave by 13:30 · in 10 min · none for you yet");
  assert.equal(today.aria, "Show ticket: Shibuya Sky, Leave by 13:30 · in 10 min, no code for you yet");
  assert.equal(slotModel(sky({ time: "" }, two), NOON, { have }).line, "Today · none for you yet");
  // Nobody chosen on this phone: nobody's.
  assert.equal(slotModel({ ...sky(), me: null }, BEFORE, { have }).whose.kind, "none");
});

test("yours first: a stop where only others have codes is passed over for your next one, and said in the label's place", () => {
  const s = state({
    stops: [stop("sky", "2037-12-12", "14:00", { travelMin: 30 }), stop("tea", "2037-12-12", "17:00", { title: "Tea ceremony", tkSeat: "Mat 2" }), stop("nara", "2037-12-13", "10:08", { title: "Limited express to Nara" })],
    tickets: [pic("m", "sky", { who: "Mika" }), pic("t", "sky", { who: "Tess" }), pic("o", "tea"), pic("n", "nara", { who: "Aron", seat: "Car 5 · 3B" })],
  });
  const m = slotModel(s, BEFORE, { have });
  assert.equal(m.id, "tea");
  assert.equal(m.whose.kind, "all");
  assert.deepEqual(m.label, LABELS.all, "the label words stay in the model");
  // Another day: the weekday and the day of the month, as the pockets print it (never a bare "Sat", which on a Saturday reads as today).
  assert.deepEqual(m.warn, { id: "sky", title: "Shibuya Sky", when: "Sat 12", text: "No code for you at Shibuya Sky · Sat 12" });
  // The label's place is taken: the second line starts with whose it is.
  assert.equal(m.lineWhose, "All of us");
  assert.equal(m.line, "All of us · Sat Dec 12 · 17:00 · Mat 2");
  assert.equal(m.aria, "Show the ticket for all of us: Tea ceremony, Sat Dec 12 17:00, Mat 2. No code for you at Shibuya Sky, Sat Dec 12 14:00");
  // On the day: its own leave line (it is not the case's window), the warning by the time.
  const day = slotModel(s, NOON, { have });
  assert.equal(day.id, "tea");
  assert.equal(day.tag, "", "こんど stays on the day's next stop (Sky), as Days and the Tickets window have it");
  assert.equal(day.line, "All of us · In 3 h 40 min");
  assert.equal(day.warn.text, "No code for you at Shibuya Sky · 14:00");
  assert.equal(day.aria, "Show the ticket for all of us: Tea ceremony, In 3 h 40 min, Mat 2. No code for you at Shibuya Sky, today 14:00");
  // Past Sky: no warning.
  const later = slotModel(s, at("2037-12-12T14:31:00+09:00"), { have });
  assert.deepEqual([later.id, later.warn, later.lineWhose, later.tag], ["tea", null, "", "こんど"], "past Sky: no warning, the label is back, and tea is the day's next stop");
  // The tea ceremony with no ticket at all: your own code on the next day, the same warning.
  const own = slotModel({ ...s, stops: s.stops.map((x) => (x.id === "tea" ? { ...x, tkSeat: "" } : x)), tickets: s.tickets.filter((t) => t.id !== "o") }, BEFORE, { have });
  assert.deepEqual([own.id, own.whose.kind, own.warn.text, own.line], ["nara", "mine", "No code for you at Shibuya Sky · Sat 12", "Yours · Sun Dec 13 · 10:08 · Car 5 · 3B"]);
  // A number alone after the skipped stop is a booking, not a ticket: your own code on the next day.
  const ref = slotModel({ ...s, tickets: s.tickets.filter((t) => t.id !== "o") }, BEFORE, { have });
  assert.deepEqual([ref.id, ref.whose.kind], ["nara", "mine"]);
  // None of yours at all: the next ticket, none for you yet, as before.
  const only = slotModel({ ...s, stops: s.stops.map((x) => ({ ...x, tkSeat: "" })), tickets: s.tickets.filter((t) => t.stop === "sky") }, BEFORE, { have });
  assert.deepEqual([only.id, only.whose.kind, only.warn], ["sky", "none", null]);
});

test("your name matches trimmed and in any case, as the backend matches it", () => {
  const m = slotModel({ ...sky(), me: " aron" }, BEFORE, { have });
  assert.equal(m.whose.kind, "mine");
  assert.equal(m.line, "Sat Dec 12 · 14:00 · Car 7 · 10B");
});

test("no title: Ticket", () => {
  assert.equal(slotModel(sky({ title: "" }), BEFORE, { have }).title, "Ticket");
});

test("the slot moves on: past the stop, the next ticket; all used, none; nothing at all, none", () => {
  const s = state({
    stops: [stop("sky", "2037-12-12", "14:00", { tkRef: "TEST-1" }), stop("tea", "2037-12-12", "17:00", { title: "Tea ceremony" }), stop("nara", "2037-12-13", "10:08", { title: "Limited express to Nara" })],
    tickets: [pic("k", "sky"), pic("o", "tea"), pic("n", "nara", { who: "Aron" })],
  });
  assert.equal(slotModel(s, NOON, { have }).id, "sky");
  assert.equal(slotModel(s, at("2037-12-12T14:31:00+09:00"), { have }).id, "tea");
  const later = slotModel(s, at("2037-12-12T19:00:00+09:00"), { have });
  assert.equal(later.id, "nara");
  assert.equal(later.tag, "", "not today's: no tag");
  assert.equal(later.line, "Sun Dec 13 · 10:08");
  assert.equal(slotModel(s, at("2037-12-13T12:00:00+09:00"), { have }), null, "every ticket used");
  assert.equal(slotModel(s, at("2037-12-22T12:00:00+09:00"), { have }), null, "after the trip");
  assert.equal(slotModel(state({ stops: [stop("a", "2037-12-12", "09:00")] }), BEFORE, { have }), null, "no ticket at all");
  assert.equal(slotModel({ ...s, ticketsReady: false }, BEFORE, { have }), null, "tickets not loaded");
  assert.equal(slotModel({ status: "nokey" }, BEFORE, { have }), null, "no trip key");
  assert.equal(slotModel(null, BEFORE, { have }), null);
});

test("#125: a ticket still to come (no picture, in the airline's app) is never the slot; the ticket after it is, as before", () => {
  const s = state({
    stops: [stop("fl", "2037-12-12", "13:50", { title: "Flight", tkLater: "boarding", tkRef: "TEST-FL01" }), stop("sky", "2037-12-12", "14:00", { travelMin: 30 })],
    tickets: [pic("a", "sky", { who: "Aron" })],
  });
  assert.equal(passCase(s, NOON, { have }).next.id, "fl", "the case's window holds the flight");
  const m = slotModel(s, NOON, { have });
  assert.equal(m.id, "sky");
  assert.equal(m.tag, "こんど", "marked as the first ticket with a picture, as before #125");
  assert.equal(slotModel(state({ stops: [stop("fl", "2037-12-12", "15:00", { tkLater: "pickup" })] }), NOON, { have }), null);
});
