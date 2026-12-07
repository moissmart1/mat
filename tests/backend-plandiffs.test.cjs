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

test("the desk checker copies only recognised, well-formed values", () => {
  const bad = [{ kind: "unknown" }, { ...diffs[0], planner: "" }, { ...diffs[1], time: "24:01" }, { ...diffs[2], title: {} }, { ...diffs[5], appStops: -1 }];
  assert.deepEqual(planDiffsFrom({ ...answer, extra: "ignored", days: [
    { ...day, date: "2038-02-31" }, { ...day, eve: 1 }, { ...day, diffs: [...diffs.map(d => ({ ...d, extra: "ignored" })), ...bad] },
  ], leftOut: [date, 3, "bad"] }), { days: [day], leftOut: [date] });
  for (const value of [null, [], { ...answer, ok: false }, { ...answer, days: {} }, { ...answer, leftOut: null }]) assert.equal(planDiffsFrom(value), null);
});

test("desk days, differences, unused dates and strings are bounded", () => {
  const long = { ...day, diffs: Array(20).fill({ ...diffs[2], title: "x".repeat(200) }) };
  const got = planDiffsFrom({ ...answer, days: Array(70).fill(long), leftOut: Array(80).fill(date) });
  assert.equal(got.days.length, 60);
  assert.equal(got.days[0].diffs.length, 12);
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
  assert.deepEqual((await call(key)).data, { days: [day], leftOut: [date] });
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
