import test from "node:test";
import assert from "node:assert/strict";
import { findStops } from "../js/find.js";

const NOW = Date.parse("2026-12-12T13:20:00+09:00");
const days = ["2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"].map((date) => ({ date, title: "Day", lineColour: "#00A7DB" }));
const stop = (o) => ({ id: "s" + Math.random().toString(36).slice(2, 10), time: "10:00", ...o });
const state = (stops, extra = {}) => ({ trip: { start: "2026-12-11", tz: "Asia/Tokyo" }, days, stops, ...extra });

test("part of a title finds the stop, with its day, time and the match", () => {
  const r = findStops(state([stop({ id: "a1", date: "2026-12-14", time: "10:30", title: "Lantern workshop", place: "Niseko village hall" })]), "lan", NOW);
  assert.equal(r.length, 1);
  assert.equal(r[0].id, "a1");
  assert.equal(r[0].dayNo, 4);
  assert.equal(r[0].time, "10:30");
  assert.equal(r[0].sub, "Day 4 · Niseko village hall");
  assert.deepEqual(r[0].marks.title, [0, 3]);
  assert.equal(r[0].marks.sub, null);
  assert.equal(r[0].line, "#00A7DB");
});

test("part of a place finds it and marks it in the sub line", () => {
  const r = findStops(state([stop({ date: "2026-12-14", title: "Workshop", place: "Niseko village hall" })]), "village", NOW);
  assert.equal(r.length, 1);
  assert.equal(r[0].marks.title, null);
  assert.equal(r[0].sub.slice(...r[0].marks.sub), "village");
});

test("the detail and the Japanese sign are searched, Japanese as typed", () => {
  const s = state([stop({ id: "d", date: "2026-12-13", title: "A", detail: "Booked for 14:00" }), stop({ id: "j", date: "2026-12-13", title: "B", signJp: "渋谷スカイ" })]);
  assert.deepEqual(findStops(s, "booked", NOW).map((x) => x.id), ["d"]);
  assert.deepEqual(findStops(s, "渋谷", NOW).map((x) => x.id), ["j"]);
});

test("case and accents are folded", () => {
  const s = state([stop({ date: "2026-12-13", title: "Café Éclair" })]);
  assert.equal(findStops(s, "CAFE", NOW).length, 1);
  assert.equal(findStops(s, "éclair", NOW).length, 1);
  assert.equal(findStops(s, "eclair", NOW)[0].title.slice(...findStops(s, "eclair", NOW)[0].marks.title), "Éclair");
});

test("one character, or only spaces, finds nothing", () => {
  const s = state([stop({ date: "2026-12-13", title: "Lantern" })]);
  assert.deepEqual(findStops(s, "l", NOW), []);
  assert.deepEqual(findStops(s, "  ", NOW), []);
  assert.deepEqual(findStops(s, "", NOW), []);
  assert.equal(findStops(s, "  la ", NOW).length, 1);
});

test("two days with the same name both come, by date, with their dates", () => {
  const s = state([stop({ id: "late", date: "2026-12-14", title: "Ramen" }), stop({ id: "early", date: "2026-12-11", title: "Ramen" })]);
  const r = findStops(s, "ramen", NOW);
  assert.deepEqual(r.map((x) => x.id), ["early", "late"]);
  assert.deepEqual(r.map((x) => x.date), ["2026-12-11", "2026-12-14"]);
  assert.deepEqual(r.map((x) => x.dayNo), [1, 4]);
});

test("a deleted stop and a stop off the plan are left out", () => {
  const s = state([stop({ date: "2026-12-13", title: "Gone", deleted: true }), stop({ date: "2027-01-05", title: "Gone too" }), stop({ date: "2026-12-13", title: "Gone for good" })]);
  assert.deepEqual(findStops(s, "gone", NOW).map((x) => x.title), ["Gone for good"]);
});

test("an untimed stop has no time and says so; the day's order is the Days order", () => {
  const s = state([stop({ id: "n", date: "2026-12-13", time: "", title: "Buy gloves" }), stop({ id: "t", date: "2026-12-13", time: "09:00", title: "Gloves fitting" })]);
  const r = findStops(s, "gloves", NOW);
  assert.deepEqual(r.map((x) => x.id), ["t", "n"]);
  assert.equal(r[1].time, "");
  assert.match(r[1].sub, /no time set$/);
});

test("used: an earlier day, or earlier today", () => {
  const s = state([stop({ id: "e", date: "2026-12-11", title: "Walk" }), stop({ id: "m", date: "2026-12-12", time: "09:00", title: "Walk" }), stop({ id: "l", date: "2026-12-12", time: "19:00", title: "Walk" })]);
  const r = findStops(s, "walk", NOW);
  assert.deepEqual(r.map((x) => x.used), [true, true, false]);
  assert.match(r[0].sub, /used$/);
  assert.doesNotMatch(r[2].sub, /used/);
});

test("text with < stays text", () => {
  const r = findStops(state([stop({ date: "2026-12-13", title: "<b>Bold</b> move", place: "<i>x</i>" })]), "<b>", NOW);
  assert.equal(r[0].title, "<b>Bold</b> move");
  assert.deepEqual(r[0].marks.title, [0, 3]);
});

test("31 matches come back as 30", () => {
  const stops = Array.from({ length: 31 }, (_, i) => stop({ id: "m" + i, date: "2026-12-13", time: "", title: "Snack " + i }));
  assert.equal(findStops(state(stops), "snack", NOW).length, 30);
});

test("no trip yet finds nothing, without throwing", () => {
  assert.deepEqual(findStops({}, "lan", NOW), []);
  assert.deepEqual(findStops(null, "lan", NOW), []);
});
