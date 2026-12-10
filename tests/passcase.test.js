/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Tickets tab's pass case (定期入れ): which ticket is in the window, what
// stands in each pocket, the counts, and when the Tickets key takes Before's
// place. Every stop, picture and reference here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyWindowWords, passCase, tripStarted } from "../js/passcase.js";

const TZ = "Asia/Tokyo";
const TRIP = { name: "Trip", start: "2037-12-10", end: "2037-12-20", tz: TZ };
const DAYS = Array.from({ length: 11 }, (_, i) => ({ date: "2037-12-" + (10 + i), lineJp: "線", lineEn: "Line", lineColour: "#336699" }));
const at = (iso) => Date.parse(iso);
const stop = (id, date, time, o = {}) => ({ id, date, time, title: "Stop " + id, detail: "", place: "", travelMin: 0, deleted: false, tkRef: "", tkName: "", tkPeople: "", tkSeat: "", ...o });
const pic = (id, stopId, o = {}) => ({ id, stop: stopId, who: "", seat: "", page: 1, mime: "image/png", ...o });
const state = (o = {}) => ({ status: "ready", me: "Mika", trip: TRIP, days: DAYS, stops: [], tickets: [], ticketsReady: true, ...o });
// 13:20 on Dec 12 in Japan: Day 3.
const NOON = at("2037-12-12T13:20:00+09:00");
const ids = (list) => list.map((x) => x.id);

// A day with every kind: two used today, the next, two more today, two later, one the day before.
function full() {
  return state({
    stops: [
      stop("y1", "2037-12-11", "18:30", { tkRef: "TEST-0001" }),
      stop("a", "2037-12-12", "09:00"),
      stop("b", "2037-12-12", "12:30"),
      stop("c", "2037-12-12", "14:00", { travelMin: 30, tkSeat: "Car 3 · 7A" }),
      stop("plain", "2037-12-12", "15:00"),
      stop("d", "2037-12-12", "17:00"),
      stop("e", "2037-12-12", "19:00", { tkRef: "TEST-0412" }),
      stop("f", "2037-12-13", "10:08"),
      stop("g", "2037-12-15", "", { tkRef: "TEST-1500" }),
      stop("gone", "2037-12-13", "11:00", { deleted: true, tkRef: "TEST-9" }),
      // A booking is not a ticket (version 50): its pages alone, or a number alone.
      stop("bk", "2037-12-12", "16:00"),
      stop("num", "2037-12-12", "16:30", { tkRef: "TEST-1630" }),
    ],
    tickets: [
      pic("pa", "a"),
      pic("pb1", "b", { page: 1 }),
      pic("pb2", "b", { page: 2 }),
      pic("pc1", "c", { who: "Aron", page: 1 }),
      pic("pc2", "c", { who: "Mika", page: 1 }),
      pic("pc3", "c", { who: "Tess", page: 1 }),
      pic("pd", "d", { mime: "image/jpeg" }),
      pic("pf", "f"),
      pic("pgone", "gone"),
      pic("old", "f", { gone: true }),
      pic("py1", "y1"),
      pic("pe", "e"),
      pic("pg", "g"),
      pic("pbk1", "bk", { role: "booking" }),
      pic("pbk2", "bk", { role: "booking", page: 2 }),
    ],
  });
}
const KEPT = new Set(["pa", "pb1", "pb2", "pc1", "pc2", "pc3", "pf"]);
const have = (id) => KEPT.has(id);

test("the window holds the next ticket not yet used; it is the day's next stop once its time has come and gone within the grace", () => {
  const c = passCase(full(), NOON, { have });
  assert.equal(c.on, true);
  assert.equal(c.date, "2037-12-12");
  assert.equal(c.next.id, "c");
  // 14:10: Sky started ten minutes ago and is still the day's next stop (R38): still in the window.
  assert.equal(passCase(full(), at("2037-12-12T14:10:00+09:00"), { have }).next.id, "c");
  // 14:31: over; the next is d.
  assert.equal(passCase(full(), at("2037-12-12T14:31:00+09:00"), { have }).next.id, "d");
});

test("the pockets: today after the window, later days soonest first, used most recent first; a removed stop is never in the case", () => {
  const c = passCase(full(), NOON, { have });
  assert.deepEqual(ids(c.today), ["d", "e"]);
  assert.deepEqual(ids(c.later), ["f", "g"]);
  assert.deepEqual(ids(c.earlier), ["b", "a"], "today's past tickets stay in Earlier today");
  assert.deepEqual(ids(c.used), ["y1"], "Used holds earlier days only");
  assert.ok(![c.next, ...c.today, ...c.later, ...c.earlier, ...c.used].some((x) => x.id === "gone" || x.id === "plain" || x.id === "bk" || x.id === "num"));
});

test("the counts: to come is every ticket not used, today left counts the window's when it is today's", () => {
  const c = passCase(full(), NOON, { have });
  assert.equal(c.toCome, 5); // c, d, e, f, g
  assert.equal(c.todayLeft, 3); // c, d, e
  // Evening: only later days remain; the window holds f and today has none left.
  const eve = passCase(full(), at("2037-12-12T21:00:00+09:00"), { have });
  assert.equal(eve.next.id, "f");
  assert.equal(eve.todayLeft, 0);
  assert.equal(eve.toCome, 2);
  assert.deepEqual(ids(eve.later), ["g"], "the window's ticket is not in a pocket as well");
  assert.deepEqual(ids(eve.earlier), ["e", "d", "c", "b", "a"]);
  assert.deepEqual(ids(eve.used), ["y1"]);
});

test("#130: earlier today keeps today's past tickets with minutes ago; the next ticket is unchanged; the next morning they are used", () => {
  const st = state({
    stops: [stop("m", "2037-12-12", "09:00"), stop("n", "2037-12-12", "14:00"), stop("o", "2037-12-12", "19:00"), stop("y", "2037-12-11", "10:00")],
    tickets: [pic("pm", "m"), pic("pn", "n"), pic("po", "o"), pic("py", "y")],
  });
  const c = passCase(st, at("2037-12-12T14:31:00+09:00"), { have });
  assert.equal(c.next.id, "o");
  assert.deepEqual(ids(c.earlier), ["n", "m"]);
  assert.deepEqual(c.earlier.map((x) => x.ago), [31, 331]);
  assert.deepEqual(ids(c.used), ["y"]);
  assert.deepEqual([c.toCome, c.todayLeft], [1, 1]);
  const grace = passCase(st, at("2037-12-12T14:01:00+09:00"), { have });
  assert.equal(grace.next.id, "n", "at 14:01 the 14:00 ticket is still next (isPast's grace)");
  const early = passCase(st, at("2037-12-12T13:50:00+09:00"), { have });
  assert.equal(early.next.id, "n");
  const morning = passCase(st, at("2037-12-13T08:00:00+09:00"), { have });
  assert.deepEqual(ids(morning.earlier), []);
  assert.deepEqual(ids(morning.used), ["o", "n", "m", "y"]);
});

test("the two kinds of status: pictures on this phone, pictures still to fetch", () => {
  const c = passCase(full(), NOON, { have });
  assert.deepEqual(c.next.status, { kind: "have", label: "3 codes", ref: "" });
  const d = c.today.find((x) => x.id === "d");
  assert.deepEqual(d.status, { kind: "needs", label: "1 code", ref: "" });
  const e = c.today.find((x) => x.id === "e");
  assert.deepEqual(e.status, { kind: "needs", label: "1 code", ref: "" });
  assert.deepEqual(c.earlier.find((x) => x.id === "b").status, { kind: "have", label: "2 pages", ref: "" });
  // One of three still to fetch: the stop needs signal once.
  const part = passCase(full(), NOON, { have: (id) => id !== "pc3" && KEPT.has(id) });
  assert.equal(part.next.status.kind, "needs");
});

test("a ticket's fields: time, title, detail, seat, the day's number and line, the first picture only when it is on this phone", () => {
  const c = passCase(full(), NOON, { have });
  const n = c.next;
  assert.equal(n.time, "14:00");
  assert.equal(n.title, "Stop c");
  assert.equal(n.seat, "Car 3 · 7A");
  assert.equal(n.day, 3);
  assert.deepEqual(n.line, { jp: "線", en: "Line" });
  assert.equal(n.colour, "#336699");
  // This phone's person's code first (Mika), as the stub opens on it.
  assert.equal(n.first, "pc2");
  assert.equal(c.today.find((x) => x.id === "d").first, null, "not on this phone: no picture");
  assert.equal(c.today.find((x) => x.id === "e").first, null, "not on this phone either");
});

test("every ticket says whose it is (window, today, later, used): mine with my seat, all, none with the holders", () => {
  const people = [{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }];
  const base = full();
  base.people = people;
  base.tickets = base.tickets.map((t) => (t.who ? { ...t, seat: t.who === "Mika" ? "Car 3 · 7B" : "" } : t));
  // Mika: his own code on c, one code for all on a / d / e / f / g / y1, pages on b.
  const c = passCase(base, NOON, { have });
  const all = [c.next, ...c.today, ...c.later, ...c.earlier, ...c.used];
  assert.ok(all.every((t) => t.whose && typeof t.whose.kind === "string"), "every ticket has whose");
  assert.deepEqual(c.next.whose, { kind: "mine", seat: "Car 3 · 7B", holders: ["Mika", "Aron", "Tess"], count: 3 });
  assert.deepEqual(c.today.find((x) => x.id === "d").whose, { kind: "all", seat: "", holders: [], count: 0 });
  assert.deepEqual(c.today.find((x) => x.id === "e").whose, { kind: "all", seat: "", holders: [], count: 0 });
  assert.equal(c.later.find((x) => x.id === "f").whose.kind, "all");
  assert.equal(c.earlier.find((x) => x.id === "b").whose.kind, "all", "pages are for all of us");
  assert.equal(c.used.find((x) => x.id === "y1").whose.kind, "all");
  // Someone with no code of their own on c: none, and who has theirs.
  const zed = passCase({ ...base, me: "Zed", people: [...people, { name: "Zed" }] }, NOON, { have });
  assert.deepEqual(zed.next.whose, { kind: "none", seat: "", holders: ["Mika", "Aron", "Tess"], count: 3 });
  // Nobody chosen: nobody's.
  assert.equal(passCase({ ...base, me: null }, NOON, { have }).next.whose.kind, "none");
  // My code with no seat on it: the booking line's by lineSeatFor (#170): the group's line when it names none of us.
  const noSeat = passCase({ ...base, tickets: full().tickets }, NOON, { have });
  assert.equal(noSeat.next.whose.seat, "Car 3 · 7A, all of us");
  const underMe = { ...base, tickets: full().tickets, stops: base.stops.map((x) => (x.id === "c" ? { ...x, tkName: "MIKA" } : x)) };
  assert.equal(passCase(underMe, NOON, { have }).next.whose.seat, "Car 3 · 7A");
  const underAron = { ...underMe, stops: base.stops.map((x) => (x.id === "c" ? { ...x, tkName: "ARON" } : x)) };
  assert.equal(passCase(underAron, NOON, { have }).next.whose.seat, "", "the organiser's seat is not mine");
});

test("the window's lead line comes from the existing leave-by: travel minutes, or where you are; none for a later day", () => {
  const c = passCase(full(), NOON, { have });
  assert.equal(c.next.lead, "Leave by 13:30 · in 10 min");
  const started = passCase(full(), at("2037-12-12T14:05:00+09:00"), { have });
  assert.equal(started.next.lead, "Now");
  const eve = passCase(full(), at("2037-12-12T21:00:00+09:00"), { have });
  assert.equal(eve.next.lead, null);
  assert.equal(c.today[0].lead, null, "only the window has a lead line");
});

test("a ticket carries its line's ink beside the colour; a stop outside the trip's days has day 0", () => {
  const c = passCase(full(), NOON, { have });
  assert.equal(c.next.colour, "#336699");
  assert.equal(typeof c.next.ink, "string");
  assert.ok(c.next.day >= 1);
});

test("empty: no ticket on any stop, or tickets not loaded yet", () => {
  const none = passCase(state({ stops: [stop("a", "2037-12-12", "09:00")] }), NOON, { have });
  assert.equal(none.empty, true);
  assert.equal(none.next, null);
  assert.deepEqual([none.toCome, none.todayLeft, none.today.length, none.later.length, none.used.length], [0, 0, 0, 0, 0]);
  const notReady = passCase({ ...full(), ticketsReady: false }, NOON, { have });
  assert.equal(notReady.empty, true);
});

test("all used (after the last ticket): no window, everything in the back pocket, not empty", () => {
  const c = passCase(full(), at("2037-12-21T09:00:00+09:00"), { have });
  assert.equal(c.next, null);
  assert.equal(c.empty, false);
  assert.equal(c.toCome, 0);
  assert.deepEqual(ids(c.used), ["g", "f", "e", "d", "c", "b", "a", "y1"]);
});

test("the day-1 switch: off before the trip's first day in its own zone, on from 00:00 that day, and after the trip", () => {
  assert.equal(tripStarted(full(), at("2037-12-09T23:59:00+09:00")), false);
  assert.equal(tripStarted(full(), at("2037-12-10T00:00:00+09:00")), true);
  assert.equal(tripStarted(full(), at("2037-12-25T12:00:00+09:00")), true);
  // 23:30 on Dec 9 in Toronto is already Dec 10 in Japan: the trip's zone decides.
  assert.equal(tripStarted(full(), at("2037-12-09T23:30:00-05:00")), true);
  assert.equal(passCase(full(), at("2037-12-09T23:59:00+09:00"), { have }).on, false);
  // Not loaded, no trip, no start: off.
  assert.equal(tripStarted({ status: "loading" }, NOON), false);
  assert.equal(tripStarted(state({ trip: { name: "x" } }), NOON), false);
  assert.equal(tripStarted(null, NOON), false);
});

test("an untimed stop today is never used before the day is over; it stands after the timed ones", () => {
  const s = full();
  s.stops.push(stop("h", "2037-12-12", "", { tkRef: "TEST-77" }));
  s.tickets.push(pic("ph", "h"));
  const c = passCase(s, at("2037-12-12T23:00:00+09:00"), { have });
  assert.equal(c.next.id, "h");
  assert.equal(c.next.time, "");
  assert.equal(c.todayLeft, 1);
});

test("a blank or odd row from the Sheet does not break it", () => {
  const s = full();
  s.stops.push(null, { id: "", date: "2037-12-12" }, { id: "x" }, stop("odd", "2037-12-12", "25:99", { tkRef: "TEST-5" }));
  s.tickets.push(null, { id: "nostop" }, pic("podd", "odd"));
  const c = passCase(s, NOON, { have });
  assert.equal(c.next.id, "c");
  assert.ok(c.today.some((x) => x.id === "odd"), "an odd time is treated as no time");
});

// ---------- a ticket or a booking (version 50, 1A) ----------

test("a booking is not a ticket: a stop with only booking pages, or only a number, has no pocket, is never the window and is not counted; a stop with both is one ticket", () => {
  const s = state({
    stops: [stop("bk", "2037-12-12", "14:00"), stop("num", "2037-12-12", "15:00", { tkRef: "TEST-1500" }), stop("both", "2037-12-12", "16:00", { tkRef: "TEST-3001" })],
    tickets: [pic("b1", "bk", { role: "booking" }), pic("n1", "both", { who: "Mika" }), pic("n2", "both", { role: "booking", page: 2 })],
  });
  const c = passCase(s, NOON, { have: () => true });
  assert.equal(c.next.id, "both", "the window passes over the two bookings");
  assert.deepEqual([c.toCome, c.todayLeft, c.today.length, c.later.length, c.used.length], [1, 1, 0, 0, 0], "the pill counts one");
  assert.deepEqual(c.next.status, { kind: "have", label: "1 code", ref: "" }, "the booking page is not counted as a code");
  assert.equal(c.next.first, "n1", "the first picture is the ticket, not the booking page");
  // A real ticket still to come (a boarding pass at check-in) has its place in the case (issue #125).
  const later = passCase(state({ stops: [stop("fl", "2037-12-12", "19:00", { tkLater: "boarding" })] }), NOON, { have: () => true });
  assert.equal(later.empty, false, "its place is there");
  assert.equal(later.next.id, "fl");
  // Only bookings: nothing in the case.
  const only = passCase(state({ stops: [stop("bk", "2037-12-12", "14:00"), stop("num", "2037-12-12", "15:00", { tkRef: "TEST-1500" })], tickets: [pic("b1", "bk", { role: "booking" })] }), NOON, { have: () => true });
  assert.equal(only.empty, true);
  assert.equal(only.next, null);
  assert.equal(only.todayLeft, 0);
});

test("issue #127: the window's picture is the one the stub opens on: yours, else the code for everyone, never another's or a booking page, in any upload order", () => {
  const tk = [pic("bk", "mix", { role: "booking" }), pic("mika", "mix", { who: "Mika", seat: "Counter 1" }), pic("all", "mix"), pic("ar", "mix", { who: "Aron", seat: "Counter 2" })];
  const people = [{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }];
  for (const tickets of [tk, tk.slice().reverse()]) {
    const base = { stops: [stop("mix", "2037-12-12", "18:00", { tkSeat: "Counter 1–3" })], people };
    const tess = passCase(state({ ...base, me: "Tess", tickets }), NOON, { have: () => true }).next;
    assert.equal(tess.first, "all", "no code of yours: the code for everyone");
    assert.equal(tess.whose.kind, "all");
    assert.equal(tess.whose.seat, tess.seat, "the seat under it is the stop's");
    assert.equal(passCase(state({ ...base, me: "Aron", tickets }), NOON, { have: () => true }).next.first, "ar", "your own code");
    const noAll = tickets.filter((t) => t.id !== "all");
    assert.equal(passCase(state({ ...base, me: "Tess", tickets: noAll }), NOON, { have: () => true }).next.first, "mika", "none for you: the first holder in trip order");
  }
});

// ---------- the hook: tonight's stay, when it has a booking (S2 鍵札) ----------

const INN = { id: "inn00001", name: "Tsubame-so Guest House", nameJp: "つばめ荘", firstNight: "2037-12-11", lastNight: "2037-12-13", deleted: false, tkRef: "TSB-4827-KQ", tkName: "", tkPeople: "", tkRoom: "" };
const stayPic = (id, o = {}) => ({ id, stop: "", stay: "inn00001", who: "", seat: "", page: 1, mime: "image/png", ...o });

test("the hook: tonight's stay with its booking, its night; nothing else in the case changes", () => {
  const plain = passCase({ ...full(), stays: [{ ...INN, tkRef: "" }] }, NOON, { have });
  assert.equal(plain.hook, null, "a stay with no booking hangs nothing");
  const withPics = { ...full(), stays: [INN] };
  withPics.tickets = [...withPics.tickets, stayPic("k1"), stayPic("k2", { page: 2 })];
  const c = passCase(withPics, NOON, { have: (id) => have(id) || id === "k1" });
  assert.deepEqual(c.hook, { id: "inn00001", name: "Tsubame-so Guest House", ref: "TSB-4827-KQ", n: 2, total: 3, state: "on", mark: { kind: "pics", label: "2 pages", saved: false } });
  // The same state with and without the stay's pictures: the window, pockets and counts are the same.
  const without = passCase({ ...full(), stays: [INN] }, NOON, { have });
  const strip = (x) => ({ ...x, hook: null });
  assert.deepEqual(strip(c), strip(without));
  assert.deepEqual(strip(c), strip(passCase(full(), NOON, { have })));
  // Facts alone hang it too.
  assert.deepEqual(without.hook.mark, { kind: "ref", label: "Reference", saved: true });
});

test("the hook shows with no stop ticket at all, on the night and at 01:00 the morning after the last, not the day after", () => {
  const s = state({ stops: [stop("a", "2037-12-12", "09:00")], stays: [INN], tickets: [stayPic("k1")] });
  const night2 = passCase(s, NOON, { have });
  assert.equal(night2.empty, true);
  assert.deepEqual([night2.hook.n, night2.hook.total, night2.hook.state], [2, 3, "on"]);
  const late = passCase(s, at("2037-12-14T01:00:00+09:00"), { have });
  assert.deepEqual([late.hook.id, late.hook.n, late.hook.state], ["inn00001", 3, "on"]);
  assert.equal(passCase(s, at("2037-12-14T09:00:00+09:00"), { have }).hook, null);
  assert.equal(passCase(s, at("2037-12-10T20:00:00+09:00"), { have }).hook, null, "not before its first night");
  // A removed stay hangs nothing; nor before migrate.
  assert.equal(passCase({ ...s, stays: [{ ...INN, deleted: true }] }, NOON, { have }).hook, null);
  assert.equal(passCase({ ...s, ticketsReady: false }, NOON, { have }).hook, null);
});

// ---- a day in its own zone and the eve (Dec 9, T1 現地時刻) ----
import { dec9State, seedState, et } from "./fixtures/dec9.js";
// The eve's train and the two flights with a ticket picture each (a number alone is a booking, not a ticket).
const dec9 = (over = {}) => dec9State({ tickets: ["dec9stop0801", "dec9stop0902", "dec9stop0903"].map((id, i) => pic("d9t" + i, id)), ...over });

test("Dec 9 in its own zone: a boarding pass is not Used at 10:01 Eastern (Japan's midnight has passed)", () => {
  const c = passCase(dec9(), et("2037-12-09T10:01"));
  assert.equal(c.date, "2037-12-09");
  assert.equal(c.next.id, "dec9stop0902", "the first flight is still in the window");
  assert.deepEqual(ids(c.today), ["dec9stop0903"]);
  assert.deepEqual(ids(c.used), ["dec9stop0801"], "only the eve's train");
});

test("Dec 9 at 11:45 Eastern: the first flight is Used, the second in the window; at 12:50 both are Used", () => {
  const c = passCase(dec9(), et("2037-12-09T11:45"));
  assert.equal(c.next.id, "dec9stop0903");
  assert.equal(c.next.lead, "In 35 min");
  assert.deepEqual(ids(c.earlier), ["dec9stop0902"]);
  assert.deepEqual(ids(c.used), ["dec9stop0801"]);
  const after = passCase(dec9(), et("2037-12-09T12:50"));
  assert.equal(after.date, "2037-12-10");
  assert.equal(after.next, null);
  assert.deepEqual(ids(after.earlier), ["dec9stop0903", "dec9stop0902"], "the 12:20 flight still shows in Earlier today");
  assert.deepEqual(ids(after.used), ["dec9stop0801"]);
});

test("the eve's tickets stand by date, with no day number; on the eve the train is in the window", () => {
  const c = passCase(dec9(), et("2037-12-08T17:00"));
  assert.equal(c.date, "2037-12-08");
  assert.equal(c.on, true);
  assert.deepEqual([c.next.id, c.next.day, c.next.lead], ["dec9stop0801", 0, "In 10 min"]);
  assert.deepEqual(ids(c.later), ["dec9stop0902", "dec9stop0903"]);
  assert.equal(passCase(dec9(), et("2037-12-09T07:00")).later.length, 0);
  assert.equal(passCase(dec9(), et("2037-12-09T07:00")).today[0].day, 1, "Dec 9 is Day 1");
});

test("tripStarted from the eve when there is one, by the Days clock; else from the first day", () => {
  assert.equal(tripStarted(dec9State(), et("2037-12-07T23:59")), false, "Dec 8 in Japan, still Dec 7 in Eastern");
  assert.equal(tripStarted(dec9State(), et("2037-12-08T00:00")), true, "the eve has begun");
  assert.equal(tripStarted(dec9State({ eves: [] }), et("2037-12-08T17:00")), false, "no eve: from Dec 9");
  assert.equal(tripStarted(dec9State({ eves: [] }), et("2037-12-09T00:00")), true);
  // The 11-day trip, unchanged: from Dec 10 in Japan.
  assert.equal(tripStarted(seedState(), at("2037-12-09T23:59:00+09:00")), false);
  assert.equal(tripStarted(seedState(), at("2037-12-10T00:00:00+09:00")), true);
});

test("#130: yesterday's tickets stay Earlier until 04:00 local, then go to Used; ago counts across midnight", () => {
  const st = state({ stops: [stop("late", "2037-12-12", "23:00"), stop("old", "2037-12-11", "10:00")], tickets: [pic("pl", "late"), pic("po", "old")] });
  const at2330 = passCase(st, at("2037-12-12T23:31:00+09:00"), { have });
  assert.deepEqual(ids(at2330.earlier), ["late"]);
  const mid = passCase(st, at("2037-12-13T00:05:00+09:00"), { have });
  assert.deepEqual(ids(mid.earlier), ["late"], "not struck through at 00:05");
  assert.equal(mid.earlier[0].ago, 65);
  assert.deepEqual(ids(mid.used), ["old"], "the day before that is used");
  assert.deepEqual(ids(passCase(st, at("2037-12-13T03:59:00+09:00"), { have }).earlier), ["late"]);
  const four = passCase(st, at("2037-12-13T04:00:00+09:00"), { have });
  assert.deepEqual(ids(four.earlier), []);
  assert.deepEqual(ids(four.used), ["late", "old"]);
  assert.equal(four.earlier.length + four.used.length, 2);
  assert.deepEqual([mid.toCome, mid.todayLeft], [0, 0]);
});

test("#130: the empty window points at the pocket that holds tickets", () => {
  const only = state({ stops: [stop("m", "2037-12-12", "09:00")], tickets: [pic("pm", "m")] });
  const today = passCase(only, at("2037-12-12T14:00:00+09:00"), { have });
  assert.equal(today.next, null);
  assert.deepEqual([today.earlier.length, today.used.length], [1, 0]);
  assert.equal(emptyWindowWords(today), "Today's earlier ones are in the pocket below.");
  const days = passCase(only, at("2037-12-13T14:00:00+09:00"), { have });
  assert.deepEqual([days.earlier.length, days.used.length], [0, 1]);
  assert.equal(emptyWindowWords(days), "Earlier days are in the back pocket below.");
  const both = passCase(state({ stops: [stop("m", "2037-12-12", "09:00"), stop("y", "2037-12-11", "09:00")], tickets: [pic("pm", "m"), pic("py", "y")] }), at("2037-12-12T14:00:00+09:00"), { have });
  assert.equal(both.next, null);
  assert.deepEqual([both.earlier.length, both.used.length], [1, 1]);
  assert.equal(emptyWindowWords(both), "The earlier ones are in the pockets below.");
});

// ---- issue #125: a ticket with no picture (its real one is in an app, or collected there) ----

const FLY = at("2037-12-13T06:30:00+09:00");
function flightMorning(o = {}) {
  return state({
    me: "Aron",
    people: [{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }],
    stops: [
      stop("fl", "2037-12-13", "08:10", { title: "Flight ZZ 204 to Sapporo", tkRef: "TEST-Q7RM", tkName: "ARON T", tkLater: "boarding", ...o }),
      stop("sky", "2037-12-12", "14:00"),
      stop("bk", "2037-12-13", "12:00", { tkRef: "TEST-BK01" }),
    ],
    tickets: [pic("psky", "sky", { who: "Aron" })],
  });
}

test("#125: a stop whose boarding pass is in the airline's app is the next ticket, counted to come and today, with its reference and name", () => {
  const c = passCase(flightMorning(), FLY, { have: () => true });
  assert.equal(c.next.id, "fl");
  assert.equal(c.next.later, "boarding");
  assert.deepEqual(c.next.status, { kind: "later", label: "", ref: "" });
  assert.equal(c.next.first, null);
  assert.equal(c.next.ref, "TEST-Q7RM");
  assert.equal(c.next.name, "ARON T");
  assert.deepEqual([c.toCome, c.todayLeft], [1, 1]);
  assert.equal(c.next.whose.kind, "mine", "booked under this phone's person");
  assert.ok(c.next.lead, "the window's leave line as for any ticket");
  assert.ok(![c.next, ...c.today, ...c.later, ...c.earlier, ...c.used].some((x) => x.id === "bk"), "a booking alone is still absent");
  assert.equal(c.used[0].later, "", "an ordinary ticket is not one to come");
});

test("#125: each kind, and whose: under another of us it is for all of us; no name is yours", () => {
  for (const k of ["boarding", "pickup", "later"]) assert.equal(passCase(flightMorning({ tkLater: k }), FLY, { have: () => true }).next.later, k);
  assert.equal(passCase(flightMorning({ tkName: "MIKA K" }), FLY, { have: () => true }).next.whose.kind, "all");
  // The booking line's seat by the one rule (#170): under another of us, not printed for Aron;
  // under his name, his; under no name, the group's line, never his own seat (fix round 1, I2).
  assert.equal(passCase(flightMorning({ tkName: "MIKA K", tkSeat: "14C" }), FLY, { have: () => true }).next.whose.seat, "");
  assert.equal(passCase(flightMorning({ tkSeat: "14C" }), FLY, { have: () => true }).next.whose.seat, "14C");
  const noName = passCase(flightMorning({ tkName: "", tkSeat: "Mika 50K" }), FLY, { have: () => true }).next.whose;
  assert.deepEqual([noName.kind, noName.seat], ["mine", "Mika 50K, all of us"]);
  assert.equal(passCase(flightMorning({ tkName: "" }), FLY, { have: () => true }).next.whose.kind, "mine");
  // An odd value is not one to come: the stop is a booking alone again.
  assert.equal(passCase(flightMorning({ tkLater: "soon" }), FLY, { have: () => true }).next, null);
});

test("#125: once a ticket picture is added it is an ordinary ticket; past its time it goes to earlier, the next day to used", () => {
  const s = flightMorning();
  s.tickets.push(pic("pfl", "fl", { who: "Aron" }));
  const c = passCase(s, FLY, { have: () => true });
  assert.equal(c.next.later, "");
  assert.equal(c.next.status.kind, "have");
  assert.equal(c.next.first, "pfl");
  const past = passCase(flightMorning(), at("2037-12-13T09:00:00+09:00"), { have: () => true });
  assert.equal(past.next, null);
  assert.deepEqual(ids(past.earlier), ["fl"]);
  assert.equal(past.earlier[0].later, "boarding");
  const next = passCase(flightMorning(), at("2037-12-14T09:00:00+09:00"), { have: () => true });
  assert.deepEqual(ids(next.used), ["fl", "sky"]);
  assert.equal(next.toCome, 0);
});

// ---- issue #94: papers for the whole trip ----

const paperOf = (id, kind, title, o = {}) => ({ id, kind, title, note: "", addedBy: "Mika", addedAt: "", deleted: false, ...o });

test("#94: papers are listed in the order added, with their kanji, note, status, first picture and whose; never counted, never next", () => {
  const s = full();
  s.people = [{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }];
  s.papers = [paperOf("pp-ins01", "insurance", "Travel insurance", { note: "Policy TEST-1" }), paperOf("pp-esim1", "esim", "eSIM"), paperOf("pp-none1", "passport", "Passport copy"), paperOf("pp-gone1", "pass", "Rail pass", { deleted: true })];
  s.tickets.push(pic("pi1", "", { paper: "pp-ins01", page: 1 }), pic("pi2", "", { paper: "pp-ins01", page: 2 }), pic("pe1", "", { paper: "pp-esim1", who: "Mika" }), pic("pg1", "", { paper: "pp-gone1" }));
  const c = passCase(s, NOON, { have: (id) => id !== "pi2" && (KEPT.has(id) || id.startsWith("p")) });
  assert.deepEqual(c.papers.map((p) => [p.id, p.kind, p.jp, p.title, p.note]), [
    ["pp-ins01", "insurance", "保険", "Travel insurance", "Policy TEST-1"],
    ["pp-esim1", "esim", "通信", "eSIM", ""],
    ["pp-none1", "passport", "旅券", "Passport copy", ""],
  ]);
  assert.deepEqual(c.papers[0].status, { kind: "needs", label: "2 pages", ref: "" });
  assert.equal(c.papers[0].first, "pi1");
  assert.equal(c.papers[0].whose.kind, "all");
  assert.deepEqual(c.papers[1].status, { kind: "have", label: "1 code", ref: "" });
  assert.equal(c.papers[1].whose.kind, "mine");
  assert.equal(c.papers[2].status, null, "no picture yet");
  assert.equal(c.papers[2].whose, null);
  // The counts and the window are the tickets' alone.
  const bare = passCase(full(), NOON, { have });
  assert.deepEqual([c.toCome, c.todayLeft, c.next.id], [bare.toCome, bare.todayLeft, bare.next.id]);
  assert.equal(passCase({ ...s, papers: [] }, NOON, { have }).papers.length, 0);
  const jp = passCase(state({ papers: ["pass", "other"].map((k, i) => paperOf("pp-kind0" + i, k, k)) }), NOON, { have }).papers.map((p) => p.jp);
  assert.deepEqual(jp, ["周遊券", "書類"]);
});

test("#94: with a paper and no ticket the case is not empty; before the trip the Tickets tab stays off (fix 1: Before keeps its key; papers are in You)", () => {
  const before = at("2037-11-30T12:00:00+09:00");
  const s = state({ papers: [paperOf("pp-esim1", "esim", "eSIM")] });
  const c = passCase(s, before, { have });
  assert.deepEqual([c.on, c.empty, c.next, c.toCome, c.papers.length], [false, false, null, 0, 1]);
  assert.equal(passCase(s, at("2037-12-10T00:05:00+09:00"), { have }).on, true, "on from the first day as always");
});

// The way home over the date line (Stops.tz): the connection in Eastern time stays next, never used early.
import { stopClocks } from "../js/plan.js";
test("the way home: the Eastern connection is next through Japan's midnight and in the window until its grace is over", () => {
  const ET_TZ = "America/New_York";
  const stops = stopClocks(TRIP, DAYS, [
    stop("m", "2037-12-19", "10:00"),
    stop("l", "2037-12-20", "15:20"),
    stop("c", "2037-12-20", "16:45", { tz: ET_TZ }),
    stop("h", "2037-12-20", "18:30", { tz: ET_TZ }),
  ]);
  const tickets = [pic("p1", "m"), pic("p2", "l", { who: "Mika" }), pic("p3", "c", { who: "Mika" })];
  const s = state({ stops, tickets });
  const et = (hm) => at("2037-12-20T" + hm + ":00-05:00");
  const look = (ms) => {
    const c = passCase(s, ms);
    return { date: c.date, next: c.next && c.next.id, earlier: ids(c.earlier), used: ids(c.used) };
  };
  assert.deepEqual(look(at("2037-12-20T15:00:00+09:00")), { date: "2037-12-20", next: "l", earlier: [], used: ["m"] });
  assert.deepEqual(look(at("2037-12-20T23:59:00+09:00")), { date: "2037-12-20", next: "c", earlier: ["l"], used: ["m"] });
  for (const hm of ["10:00", "13:00", "14:05", "15:00", "16:35", "17:05"]) assert.deepEqual(look(et(hm)), { date: "2037-12-20", next: "c", earlier: ["l"], used: ["m"] }, hm);
  assert.deepEqual(look(et("18:55")), { date: "2037-12-20", next: null, earlier: ["c", "l"], used: ["m"] });
  assert.equal(passCase(s, et("16:35")).next.lead, "In 10 min");
  assert.equal(passCase(s, et("18:55")).earlier[0].ago, 130, "16:45 to 18:55 Eastern");
});
