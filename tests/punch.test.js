/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The new-day punch (effect 2B): when it plays (punchDue) and the hole's edge (keyhole).
// Every name and date here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { punchDue, keyhole, dayBefore } from "../js/punch.js";
import { seedState } from "./fixtures/dec9.js";

const jp = (iso) => Date.parse(iso + ":00+09:00");
// Day 1 is Dec 10; Day 2 is Dec 11 (index 1).
const DAY2 = jp("2037-12-11T09:30");
const OK = { mark: "", tab: "days", dayShown: 1, busy: false, demo: false, calm: false };

test("Day 2 with nothing up: due", () => {
  assert.equal(punchDue(seedState(), DAY2, OK), true);
  assert.equal(punchDue(seedState(), DAY2, { ...OK, mark: "2037-12-10" }), true, "yesterday's mark");
  assert.equal(punchDue(seedState(), jp("2037-12-15T07:00"), { ...OK, dayShown: 5 }), true, "Day 6");
});

test("not due: Day 1, before the trip, after the trip", () => {
  assert.equal(punchDue(seedState(), jp("2037-12-10T15:00"), { ...OK, dayShown: 0 }), false, "Day 1");
  assert.equal(punchDue(seedState(), jp("2037-12-10T15:00"), { ...OK, dayShown: 1 }), false, "Day 1, the rail elsewhere");
  assert.equal(punchDue(seedState(), jp("2037-12-01T09:00"), { ...OK, dayShown: 0 }), false, "before");
  assert.equal(punchDue(seedState(), jp("2037-12-21T09:00"), { ...OK, dayShown: 10 }), false, "after");
});

test("not due: the mark is today, or off", () => {
  assert.equal(punchDue(seedState(), DAY2, { ...OK, mark: "2037-12-11" }), false);
  assert.equal(punchDue(seedState(), DAY2, { ...OK, mark: "off" }), false);
});

test("not due: another tab, the rail off today, something up, a demo, Reduce Motion", () => {
  for (const tab of ["money", "tickets", "before", null]) assert.equal(punchDue(seedState(), DAY2, { ...OK, tab }), false, tab);
  assert.equal(punchDue(seedState(), DAY2, { ...OK, dayShown: 0 }), false, "rail on yesterday");
  assert.equal(punchDue(seedState(), DAY2, { ...OK, dayShown: 2 }), false, "rail on tomorrow");
  assert.equal(punchDue(seedState(), DAY2, { ...OK, dayShown: -1 }), false, "no day shown");
  assert.equal(punchDue(seedState(), DAY2, { ...OK, busy: true }), false, "busy");
  assert.equal(punchDue(seedState(), DAY2, { ...OK, demo: true }), false, "demo");
  assert.equal(punchDue(seedState(), DAY2, { ...OK, calm: true }), false, "calm");
});

test("not due: the state not ready, no trip, nothing passed", () => {
  for (const status of ["loading", "offline", "nokey", "error"]) assert.equal(punchDue(seedState({ status }), DAY2, OK), false, status);
  assert.equal(punchDue(seedState({ trip: null }), DAY2, OK), false);
  assert.equal(punchDue(null, DAY2, OK), false);
  assert.equal(punchDue(seedState(), DAY2), false, "no options: busy by default");
});

test("not due: yesterday is not the day before today on the plan", () => {
  const s = seedState();
  const gap = { ...s, days: s.days.filter((d) => d.date !== "2037-12-10") };
  assert.equal(punchDue(gap, DAY2, { ...OK, dayShown: 0 }), false, "today is the first drawn day");
  const holed = { ...s, days: s.days.filter((d) => d.date !== "2037-12-12") };
  assert.equal(punchDue(holed, jp("2037-12-13T09:00"), { ...OK, dayShown: 2 }), false, "a missing day before today");
});

test("dayBefore", () => {
  assert.equal(dayBefore("2037-12-11"), "2037-12-10");
  assert.equal(dayBefore("2038-01-01"), "2037-12-31");
  assert.equal(dayBefore("2036-03-01"), "2036-02-29");
  assert.equal(dayBefore("Dec 11"), "");
});

test("keyhole: 18 points, the first at 120°, the nib 17 px under the centre", () => {
  const p = keyhole(100, 50);
  assert.equal(p.length, 18);
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  assert.ok(near(p[0][0], 100 + 10 * Math.cos((120 * Math.PI) / 180)) && near(p[0][1], 50 + 10 * Math.sin((120 * Math.PI) / 180)));
  assert.ok(near(p[0][0], 95) && near(p[0][1], 50 + 5 * Math.sqrt(3)), "120° is down-left (y down)");
  assert.ok(near(p[15][0], 105) && near(p[15][1], 50 + 5 * Math.sqrt(3)), "420° (60°) is down-right: the gap for the nib is underneath");
  for (const [x, y] of p.slice(0, 16)) assert.ok(near(Math.hypot(x - 100, y - 50), 10), "on the circle");
  assert.deepEqual(p.slice(16), [[105, 67], [95, 67]]);
});
