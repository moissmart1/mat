/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Issue 102: Days.main, the owner's own line for a day in All days, typed in the
// Sheet only. Through the fake backend (the real Actions.js, Pure.js and
// Mcp.js): load carries it; a Sheet where migrate has not been run loads
// and takes day edits as before; migrate adds the column once; a day edit
// (an older phone's or the connector's) and its undo never touch it.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createFakeBackend } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");

const KEY = "test-key";
const D = "2037-12-13";

function trip(over = {}) {
  const fake = createFakeBackend({ ...PLAN, ...over }, { clock: () => "2037-12-01T00:00:00.000Z" });
  const call = (action, args = {}, actor = "Mika") => fake({ key: KEY, actor, action, args });
  call.fake = fake;
  return call;
}
const dayIn = async (call, date = D) => (await call("load")).data.days.find((d) => d.date === date);
const rowOf = (call, date = D) => call.fake.tables.Days.find((r) => r.date === date);

test("load carries a day's main line; a day without one reads \"\"", async () => {
  const call = trip({ days: { ...PLAN.days, [D]: { city: "Niseko", main: "Train north to the snow" } } });
  assert.equal((await dayIn(call)).main, "Train north to the snow");
  assert.equal((await dayIn(call, "2037-12-11")).main, "");
});

test("before migrate: the Sheet without Days.main loads, every day reads \"\", and a day edit works; migrate adds the column once", async () => {
  const call = trip({ missingColumns: ["Days.main"] });
  const l = await call("load");
  assert.equal(l.ok, true, JSON.stringify(l));
  assert.equal(l.data.days.every((d) => d.main === ""), true);
  const e = await call("setDay", { date: D, patch: { title: "North" } });
  assert.equal(e.ok, true, JSON.stringify(e));
  assert.equal((await dayIn(call)).title, "North");
  const u = await call("undo", { logId: e.data.logId });
  assert.equal(u.ok, true, JSON.stringify(u));
  const m = await call("migrate");
  assert.deepEqual(Array.from(m.data.added), ["Days.main"]);
  assert.deepEqual(Array.from((await call("migrate")).data.added), [], "the second run adds nothing");
  rowOf(call).main = "Snow";
  assert.equal((await dayIn(call)).main, "Snow");
});

test("a hand-typed main line survives a day edit and its undo, and no action writes it", async () => {
  const call = trip({ days: { ...PLAN.days, [D]: { city: "Niseko", title: "North", main: "Train north to the snow" } } });
  const e = await call("setDay", { date: D, patch: { city: "Sapporo", title: "" } });
  assert.equal(e.ok, true, JSON.stringify(e));
  assert.deepEqual([rowOf(call).city, rowOf(call).title, rowOf(call).main], ["Sapporo", "", "Train north to the snow"]);
  // Mika changes his line in the Sheet; undoing the older edit leaves it.
  rowOf(call).main = "Snow at last";
  assert.equal((await call("undo", { logId: e.data.logId })).ok, true);
  assert.deepEqual([rowOf(call).city, rowOf(call).title, rowOf(call).main], ["Niseko", "North", "Snow at last"]);
  const r = await call("setDay", { date: D, patch: { main: "Mine" } });
  assert.equal(r.error, "bad_input");
  assert.equal(rowOf(call).main, "Snow at last");
});
