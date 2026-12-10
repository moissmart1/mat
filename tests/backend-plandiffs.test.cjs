const test = require("node:test");
const assert = require("node:assert/strict");
const { planDiffsFrom } = require("../backend/Pure.js");
const { createFakeBackend, CHECK_KEY } = require("./fake-backend.cjs");
const date = "2038-03-04";
const diffs = [
  { kind: "time", title: "Gate", planner: "09:00", app: "10:00" },
  { kind: "renamed", time: "09:00", planner: "Gate", app: "Tent" },
  { kind: "planner", title: "Tent", time: "" }, { kind: "app", title: "Gate", time: "" },
  { kind: "stay", planner: "", app: "Tent" }, { kind: "noday", appStops: 0 },
];
const day = { date, eve: false, diffs };
const answer = { ok: true, days: [day], leftOut: [date] };
const shown = { ...day, more: 0 };

test("the desk checker copies only recognised, well-formed values", () => {
  const bad = [{ kind: "unknown" }, { ...diffs[0], planner: "" }, { ...diffs[1], time: "24:01" }, { ...diffs[2], title: {} }, { ...diffs[5], appStops: -1 }];
  assert.deepEqual(planDiffsFrom({ ...answer, extra: "ignored", days: [
    { ...day, date: "2038-02-31" }, { ...day, eve: 1 }, { ...day, diffs: [...diffs.map(d => ({ ...d, extra: "ignored" })), ...bad] },
  ], leftOut: [date, 3, "bad"] }), { days: [shown], leftOut: [date] });
  for (const value of [null, [], { ...answer, ok: false }, { ...answer, days: {} }, { ...answer, leftOut: null }]) assert.equal(planDiffsFrom(value), null);
});

test("desk days, differences, unused dates and strings are bounded", () => {
  const long = { ...day, diffs: Array(20).fill({ ...diffs[2], title: "x".repeat(200) }) };
  const got = planDiffsFrom({ ...answer, days: Array(70).fill(long), leftOut: Array(80).fill(date) });
  assert.equal(got.days.length, 60);
  assert.equal(got.days[0].diffs.length, 12);
  assert.equal(got.days[0].more, 8);
  assert.equal(got.days[0].diffs[0].title.length, 120);
  assert.ok(got.leftOut.length <= 60);
});

test("only the owner reads the desk, with a cache, a force gap and no History change", async () => {
  let ms = Date.parse(date);
  const fake = createFakeBackend({ desk: true, plannerCheck: answer }, { clock: () => new Date(ms).toISOString() });
  const [owner, other] = fake.tables.People;
  const call = (key, force = false) => fake({ key, action: "planDiffs", args: { force } });
  for (const key of [CHECK_KEY, "test-key", fake.personKey(other.name)]) assert.equal((await call(key)).ok, false);
  assert.equal((await fake.claude("planDiffs")).ok, false);
  assert.equal(fake.desk.calls.length, 0);
  const key = fake.personKey(owner.name);
  const logs = fake.tables.Log.length;
  assert.deepEqual((await call(key)).data, { days: [shown], leftOut: [date] });
  await call(key, true);
  ms += 31000;
  await call(key);
  assert.deepEqual(fake.desk.calls.map(x => x.action), ["plannercheck"]);
  await call(key, true);
  assert.equal(fake.desk.calls.length, 2);
  assert.equal(fake.tables.Log.length, logs);
});

test("desk failures return plain errors", async () => {
  for (const [enabled, answer, code] of [[false, null, "no_desk"], [true, null, "desk_unreachable"], [true, { ok: false, why: "private" }, "desk_refused"], [true, { ok: true }, "desk_invalid"]]) {
    const fake = createFakeBackend({ desk: enabled, plannerCheck: answer });
    const r = await fake({ key: fake.personKey(fake.tables.People[0].name), action: "planDiffs" });
    assert.equal(r.error, code);
    assert.ok(!r.message.includes("private"));
    if (enabled) {
      const retry = await fake({ key: fake.personKey(fake.tables.People[0].name), action: "planDiffs", args: { force: true } });
      assert.equal(retry.error, "too_soon");
      assert.equal(fake.desk.calls.length, 1);
    }
  }
});

test("a report that cannot be cached never revives the previous desk answer", async () => {
  let ms = Date.parse(date);
  const fake = createFakeBackend({ desk: true, plannerCheck: answer }, { clock: () => new Date(ms).toISOString() });
  const call = (force) => fake({ key: fake.personKey(fake.tables.People[0].name), action: "planDiffs", args: { force } });
  assert.equal((await call(false)).data.days.length, 1);
  Object.freeze(fake.cache);
  ms += 31000;
  fake.desk.answer = () => ({ ok: true, days: [], leftOut: [] });
  assert.deepEqual((await call(true)).data.days, []);
  assert.equal((await call(false)).error, "too_soon");
});

// #157 minor 3: the stale check is the backend's too, under its lock.
const { stopWasOk } = require("../backend/Pure.js");
test("stopWasOk: no was passes; the same stop, or the same stop with the patch already on it, passes", () => {
  const cur = { date: "2037-12-12", time: "14:00", title: "Copper kite booth" };
  const was = { ...cur };
  assert.equal(stopWasOk(undefined, cur, {}), true);
  assert.equal(stopWasOk(was, cur, { time: "15:30" }), true);
  assert.equal(stopWasOk({ ...was, time: "13:00" }, cur, { time: "14:00" }), true, "a retry of a landed edit");
  assert.equal(stopWasOk({ ...was, time: "13:00" }, cur, null), false);
  assert.equal(stopWasOk({ ...was, title: "Copper kite" }, cur, { time: "15:30" }), false);
  assert.equal(stopWasOk({ ...was, time: "" }, { ...cur, time: undefined }, null), true);
  for (const bad of [null, "x", { date: "2037-12-12", time: 14, title: "x" }, { date: "2037-12-12", title: "x" }]) assert.equal(stopWasOk(bad, cur, {}), null);
});

test("a stop changed after the phone looked is refused as stale, not overwritten; the same look saves", async () => {
  const stop = { id: "samplegate01", date: "2037-12-12", title: "Copper kite booth", time: "14:00" };
  const fake = createFakeBackend({ stops: [stop, { ...stop, id: "sampletent02", title: "Green tent", time: "12:00" }] });
  const key = fake.personKey(fake.tables.People[0].name);
  const write = (action, args) => fake({ key, action, args });
  const was = { date: stop.date, time: "13:00", title: stop.title };
  const logs = fake.tables.Log.length;
  const stale = await write("updateStop", { id: stop.id, patch: { time: "15:30" }, was });
  assert.equal(stale.error, "stale");
  assert.equal(fake.tables.Stops.find(s => s.id === stop.id).time, "14:00");
  assert.equal((await write("deleteStop", { id: stop.id, was })).error, "stale");
  assert.equal(fake.tables.Log.length, logs, "nothing written");
  assert.equal((await write("updateStop", { id: stop.id, patch: { time: "15:30" }, was: { ...was, time: "14:00" } })).ok, true);
  assert.equal(fake.tables.Stops.find(s => s.id === stop.id).time, "15:30");
  const again = await write("updateStop", { id: stop.id, patch: { time: "15:30" }, was: { ...was, time: "14:00" } });
  assert.equal(again.ok, true, "a retry of the landed edit");
  assert.equal(again.data.logId, null);
  assert.equal((await write("updateStop", { id: stop.id, patch: { time: "16:00" }, was: "bad" })).error, "bad_input");
  const tent = { date: stop.date, time: "12:00", title: "Green tent" };
  assert.equal((await write("deleteStop", { id: "sampletent02", was: tent })).ok, true);
  assert.equal((await write("deleteStop", { id: "sampletent02", was: tent })).ok, true, "already removed: the retry agrees");
  assert.equal((await write("deleteStop", { id: stop.id })).ok, true, "without was, as before");
});
