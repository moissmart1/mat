/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The arrival-night door (#183 L2 C): js/staywords.js doorNow, and the one
// arrival rule it shares with the stamp pop-ups (js/plan.js arrivalStay).
// Every name, date and code here is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { doorNow, DOOR_FROM_MIN } from "../js/staywords.js";
import { arrivalStay } from "../js/plan.js";

const at = (d, h, m = 0) => Date.parse("2030-01-" + String(d).padStart(2, "0") + "T" + String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":00+09:00");
const have = () => true;
// Jan 5: a first stay (Inn One, front desk, one night). Jan 6 to 8: Lodge Two, self check-in with a code.
const STAYS = [
  { id: "st1", name: "Inn One", nameJp: "宿一", addressJp: "どこかの町 1-2", firstNight: "2030-01-05", lastNight: "2030-01-05" },
  { id: "st2", name: "Lodge Two", firstNight: "2030-01-06", lastNight: "2030-01-08", selfCheckin: true, entry: "4821#\nKey box by the side door." },
];
const S = (extra = {}) => ({
  status: "ready", me: "Aron", trip: { tz: "Asia/Tokyo", start: "2030-01-05", end: "2030-01-08" },
  people: [{ name: "Mika" }, { name: "Aron" }], days: [{ date: "2030-01-05" }, { date: "2030-01-06" }, { date: "2030-01-07" }, { date: "2030-01-08" }],
  eves: [], stops: [], tickets: [], ticketsReady: true, stays: STAYS, ...extra,
});
const stop = (o = {}) => ({ id: "tk", date: "2030-01-06", time: "10:00", title: "Made-up train", detail: "", place: "", travelMin: 0, deleted: false, tkRef: "", tkName: "", tkPeople: "", tkSeat: "", ...o });
const pic = (o = {}) => ({ id: "p1", stop: "tk", who: "", seat: "", page: 1, mime: "image/png", ...o });
const id = (d) => (d ? d.stay.id : null);

test("arrivalStay: a first stay and a hotel change are arrivals; the same stay and a repeat of its name are not", () => {
  assert.equal(arrivalStay(S(), "2030-01-05").id, "st1");
  assert.equal(arrivalStay(S(), "2030-01-06").id, "st2");
  assert.equal(arrivalStay(S(), "2030-01-07"), null, "the second night");
  assert.equal(arrivalStay(S(), "2030-01-09"), null, "no stay that night");
  const split = S({ stays: [STAYS[0], { ...STAYS[1], lastNight: "2030-01-06" }, { id: "st3", name: " lodge two ", firstNight: "2030-01-07", lastNight: "2030-01-08" }] });
  assert.equal(arrivalStay(split, "2030-01-07"), null, "a second booking at the same hotel");
  assert.equal(arrivalStay(null, "2030-01-06"), null);
});

test("doorNow: 15:00 on the first night, with the code; a ticket still ahead keeps it down until 15:00", () => {
  const s = S({ stops: [stop({ time: "16:30" })], tickets: [pic()] });
  assert.equal(DOOR_FROM_MIN, 900);
  assert.equal(doorNow(s, at(6, 14, 59), { have }), null, "a ticket ahead today, before 15:00");
  const d = doorNow(s, at(6, 15, 0), { have });
  assert.equal(id(d), "st2");
  assert.equal(d.entry.code, "4821#");
  assert.equal(d.entry.when, "tonight");
  assert.deepEqual([d.night.n, d.night.total], [1, 3]);
  assert.equal(id(doorNow(s, at(6, 22, 0), { have })), "st2", "still shown after the ticket's own hour");
});

test("doorNow: sooner, from the moment the day's last ticket of this person's is used", () => {
  const s = S({ stops: [stop({ time: "10:00" })], tickets: [pic()] });
  assert.equal(doorNow(s, at(6, 9, 59), { have }), null, "the ticket is still ahead");
  assert.equal(doorNow(s, at(6, 10, 1), { have }), null, "a stop stays the next one for a while after its time (the pass case's own notion)");
  assert.equal(id(doorNow(s, at(6, 12, 0), { have })), "st2", "used: the door comes");
  const two = S({ stops: [stop({ time: "10:00" }), stop({ id: "tk2", time: "13:00" })], tickets: [pic(), pic({ id: "p2", stop: "tk2" })] });
  assert.equal(doorNow(two, at(6, 12, 0), { have }), null, "a second ticket is still ahead");
  assert.equal(id(doorNow(two, at(6, 14, 30), { have })), "st2");
  assert.equal(doorNow(S(), at(6, 11, 0), { have }), null, "no ticket today at all: 15:00");
  const others = S({ stops: [stop({ time: "10:00" })], tickets: [pic({ who: "Mika" })] });
  assert.equal(doorNow(others, at(6, 12, 0), { have }), null, "only Mika has a code there: not this person's ticket");
});

test("doorNow: stops at 04:00; 03:59 is still the night", () => {
  const s = S();
  assert.equal(id(doorNow(s, at(7, 3, 59), { have })), "st2");
  assert.equal(doorNow(s, at(7, 4, 0), { have }), null);
  assert.equal(doorNow(s, at(7, 15, 0), { have }), null, "the second night is no arrival");
});

test("doorNow: We're in on this phone puts it away for that stay only", () => {
  const s = S();
  assert.equal(doorNow(s, at(6, 20, 0), { have, doorIn: "st2" }), null);
  assert.equal(id(doorNow(s, at(6, 20, 0), { have, doorIn: "st1" })), "st2", "a key kept for another stay does not hide this one");
});

test("doorNow: a front-desk stay gets the slip without the code", () => {
  const d = doorNow(S(), at(5, 16, 0), { have });
  assert.equal(id(d), "st1");
  assert.equal(d.entry, null);
});

test("doorNow: the eve's stay counts (the door is not the pop-up's trip-day rule)", () => {
  const s = S({ eves: [{ date: "2030-01-04" }], stays: [{ id: "inn", name: "Airport inn", firstNight: "2030-01-04", lastNight: "2030-01-04" }, ...STAYS] });
  assert.equal(id(doorNow(s, at(4, 16, 0), { have })), "inn");
});

test("doorNow: not loaded or broken, never a door and never a throw", () => {
  assert.equal(doorNow(null, at(6, 20), { have }), null);
  assert.equal(doorNow(S({ status: "loading" }), at(6, 20), { have }), null);
  assert.equal(doorNow(S({ stays: "nope", stops: null, days: null }), at(6, 20), { have }), null);
  assert.equal(doorNow(S({ stays: [{ name: "No id", firstNight: "2030-01-06", lastNight: "2030-01-06" }] }), at(6, 20), { have }), null, "a stay with no id cannot be opened");
});
