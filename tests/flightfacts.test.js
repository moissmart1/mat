// Live flight status on the phone (flight-status brief, the owner's pick C):
// what the stub prints (js/tickets.js flightFacts), the arrival board's live
// trigger (js/board.js landedFor) and the owner's trip check lines
// (js/check.js flightLines). Made-up flights only.

import test from "node:test";
import assert from "node:assert/strict";
import { flightFacts } from "../js/tickets.js";
import { landedFor } from "../js/board.js";
import { flightLines } from "../js/check.js";
import { seedState, dec9State, et } from "./fixtures/dec9.js";

const jp = (iso) => Date.parse(iso + ":00+09:00");
const DEP = { id: "s1", title: "ZZ 204 to Sapporo", time: "14:00", boards: "13:20", tkLater: "boarding" };
const ARRS = { id: "s2", title: "ZZ 12 to Tokyo", time: "10:00", boards: "09:20", tkLater: "boarding" };
const NOW = jp("2037-12-12T12:00");
const fact = (over) => ({ stopId: "s1", no: "ZZ204", dir: "dep", status: null, sched: "14:00", time: null, actual: false, late: null, terminal: null, gate: null, asOf: new Date(NOW - 60000).toISOString(), ...over });

test("no facts: nothing, so the stub is exactly as before", () => {
  assert.equal(flightFacts(DEP, undefined, NOW), null);
  assert.equal(flightFacts(DEP, [], NOW), null);
  assert.equal(flightFacts(DEP, [fact({ stopId: "other" })], NOW), null);
  assert.equal(flightFacts(DEP, [fact({ sched: null })], NOW), null, "nothing printable");
  assert.equal(flightFacts(DEP, [fact({ dir: "up", status: "ontime" })], NOW), null);
});

test("on time: the box as today, 定刻 On time printed in ink, terminal and gate", () => {
  const f = flightFacts(DEP, [fact({ status: "ontime", terminal: "1", gate: "12" })], NOW);
  assert.equal(f.box, null);
  assert.deepEqual(f.over, { text: "定刻 On time", ok: true });
  assert.deepEqual([f.terminal, f.gate], ["1", "12"]);
  assert.equal(f.asOf, "");
});

test("delayed: old departure struck, new time in vermilion with est., the old boarding time kept struck out, no new boarding time", () => {
  const f = flightFacts(DEP, [fact({ status: "delayed", time: "14:35", late: 35, terminal: "1", gate: "12" })], NOW);
  assert.deepEqual(f.box, { small: "出発 Departs", struck: "14:00", big: "14:35", isNew: true, cut: false, sub: "est.", boards: "搭乗 Boards 13:20" });
  assert.deepEqual(f.over, { text: "遅延 35 min late", ok: false });
  assert.match(f.say, /boarding time 13:20 no longer holds/);
  assert.doesNotMatch(JSON.stringify(f), /Boards 1[45]:/, "no boarding time made up");
});

test("the 15-minute rule: Delayed carries minutes only at 15 or more", () => {
  assert.equal(flightFacts(DEP, [fact({ status: "delayed", time: "14:10", late: 10 })], NOW).over.text, "遅延 Delayed");
  assert.equal(flightFacts(DEP, [fact({ status: "delayed", time: "14:15", late: 15 })], NOW).over.text, "遅延 15 min late");
  assert.equal(flightFacts(DEP, [fact({ status: "delayed", time: null, late: null })], NOW).over.text, "遅延 Delayed");
});

test("boarding, departed, cancelled", () => {
  assert.deepEqual(flightFacts(DEP, [fact({ status: "boarding" })], NOW).over, { text: "搭乗 Boarding", ok: true });
  const d = flightFacts(DEP, [fact({ status: "departed", time: "14:20", actual: true, late: 20 })], NOW);
  assert.deepEqual(d.box, { small: "出発 Departed", struck: "14:00", big: "14:20", isNew: false, cut: false, sub: "20 min late", boards: null });
  const c = flightFacts(DEP, [fact({ status: "canceled" })], NOW);
  assert.equal(c.box.cut, true);
  assert.equal(c.box.big, "13:20");
  assert.deepEqual(c.over, { text: "欠航 Cancelled", ok: false });
});

test("an arrival: estimate under the box, then Landed with the actual time and early/late at 15 or more", () => {
  const a = { stopId: "s2", no: "ZZ12", dir: "arr" };
  const est = flightFacts(ARRS, [fact({ ...a, status: "arriving", sched: "14:30", time: "14:40", late: 10, terminal: "3" })], NOW);
  assert.equal(est.box, null);
  assert.deepEqual(est.arr, { struck: "14:30", time: "14:40", est: true });
  assert.equal(est.over, null, "arriving has no word of its own");
  assert.equal(est.gate, null);
  const landed = flightFacts(ARRS, [fact({ ...a, status: "landed", sched: "14:30", time: "14:12", actual: true, late: -18, terminal: "3" })], NOW);
  assert.deepEqual(landed.box, { small: "到着 Landed", struck: null, big: "14:12", isNew: false, cut: false, sub: "18 min early", boards: null });
  assert.equal(landed.over, null);
  assert.equal(flightFacts(ARRS, [fact({ ...a, status: "landed", sched: "14:30", time: "14:20", actual: true, late: -10 })], NOW).box.sub, null);
});

test("as of: a fact older than 30 min that is not final; never on a final one", () => {
  const old = new Date(jp("2037-12-12T11:05")).toISOString();
  assert.equal(flightFacts(DEP, [fact({ status: "ontime", asOf: old })], NOW).asOf, "as of 11:05");
  assert.equal(flightFacts(DEP, [fact({ status: "canceled", asOf: old })], NOW).asOf, "");
});

test("two flights on one stop: the departure until it has left, then the arrival", () => {
  const dep = fact({ status: "ontime" });
  const arr = fact({ no: "ZZ7", dir: "arr", status: "arriving", sched: "18:00", time: "18:05" });
  assert.equal(flightFacts(DEP, [arr, dep], NOW).dir, "dep");
  assert.equal(flightFacts(DEP, [arr, { ...dep, status: "departed", time: "14:02", actual: true }], NOW).dir, "arr");
});

// ---- the arrival board's live trigger ----
const landedState = (flights, over = {}) => seedState({ flights, ...over });
const LANDED = { stopId: "s2", no: "ZZ12", dir: "arr", status: "landed", sched: "14:30", time: "14:12", actual: true, late: -18, terminal: "3", gate: null, asOf: new Date(jp("2037-12-10T14:15")).toISOString() };

test("live trigger: a reported landing prints LANDED and its time, early/late at 15 or more", () => {
  const r = landedFor(landedState([LANDED]), jp("2037-12-10T14:40"), { mark: [] });
  assert.equal(r.key, "s2:ZZ12");
  assert.equal(r.silent, false);
  assert.deepEqual([r.words.date, r.words.city, r.words.local, r.words.localLabel], ["LANDED 14:12", "Tokyo", "14:40", "現地 Local · 18 min early"]);
  const small = landedFor(landedState([{ ...LANDED, late: -10 }]), jp("2037-12-10T14:40"), { mark: [] });
  assert.equal(small.words.localLabel, "");
});

test("live trigger: once per landing, not after 12 h, not when not landed, never with off", () => {
  const at = jp("2037-12-10T14:40");
  assert.equal(landedFor(landedState([LANDED]), at, { mark: ["s2:ZZ12"] }), null);
  assert.equal(landedFor(landedState([LANDED]), at, { mark: ["off"] }), null);
  assert.equal(landedFor(landedState([LANDED]), jp("2037-12-11T02:20"), { mark: [] }), null, "more than 12 h ago");
  for (const status of ["arriving", "delayed"]) assert.equal(landedFor(landedState([{ ...LANDED, status }]), at, { mark: [] }), null, status);
  assert.equal(landedFor(landedState([{ ...LANDED, dir: "dep" }]), at, { mark: [] }), null);
  assert.equal(landedFor(landedState([]), at, { mark: [] }), null);
  // Another landing, another day: plays again.
  const second = { ...LANDED, stopId: "s9", no: "QQ300", asOf: new Date(jp("2037-12-18T11:50")).toISOString(), time: "11:42", late: 2 };
  assert.equal(landedFor(landedState([LANDED, second]), jp("2037-12-18T12:00"), { mark: ["s2:ZZ12", "clock"] }).key, "s9:QQ300");
});

test("live trigger: the phone-clock board already played for that arrival day: the mark only, no second board", () => {
  const r = landedFor(landedState([LANDED]), jp("2037-12-10T14:40"), { mark: ["clock"] });
  assert.deepEqual([r.key, r.silent, r.words], ["s2:ZZ12", true, null]);
});

// ---- the owner's trip check ----
test("trip check lines: only with flightUse (the owner's load while it is on)", () => {
  assert.deepEqual(flightLines({}), []);
  assert.deepEqual(flightLines({ flightUse: null }), []);
  assert.deepEqual(flightLines({ flightUse: { used: 37, cap: 150, problems: ["Haneda did not answer as expected at 14:05", 7, ""] } }), ["Flight lookups today: 37 of 150", "Haneda did not answer as expected at 14:05"]);
});

test("live trigger: never on a day on home time (the departure day), whatever a fact says", () => {
  const s = dec9State({ flights: [{ ...LANDED, asOf: new Date(et("2037-12-09T09:00")).toISOString(), time: "22:50" }] });
  assert.equal(landedFor(s, et("2037-12-09T09:10"), { mark: [] }), null);
});
