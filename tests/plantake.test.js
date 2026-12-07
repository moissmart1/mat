import test from "node:test";
import assert from "node:assert/strict";
import { proposal, diffKey } from "../js/plantake.js";

const date = "2038-03-04";
const stop = { date, id: "stop-test", title: "Café · Gate", time: "09:00" };
const state = { days: [{ date }], stops: [stop, { ...stop, date: "2038-03-05" }, { ...stop, deleted: true }] };
const time = { kind: "time", title: "Cafe gate", app: "09:00", planner: "10:30" };
const rename = { kind: "renamed", time: "09:00", app: "cafe-gate", planner: "Tent" };
const line = { time: "", title: "Tent", kind: "planner" };

test("match the day, loose title and time and propose only the relevant fields", () => {
  assert.deepEqual(proposal(date, time, state), { action: "updateStop", id: stop.id, patch: { time: "10:30" } });
  assert.deepEqual(proposal(date, rename, state), { action: "updateStop", id: stop.id, patch: { title: "Tent" } });
  assert.deepEqual(proposal(date, line, state), { action: "addStop", patch: { date, time: "", title: "Tent" } });
  assert.deepEqual(proposal(date, { ...line, kind: "app", ...{ time: stop.time, title: stop.title } }, state), { action: "deleteStop", id: stop.id });
});

test("stale, ambiguous, already agreed, and uneditable differences have no action", () => {
  for (const [diff, stops] of [[time, []], [time, [stop, { ...stop, id: "second" }]], [time, [{ ...stop, time: time.planner }]],
    [rename, [{ ...stop, title: rename.planner }]], [line, [{ ...stop, title: line.title, time: "" }]],
    [{ kind: "stay", app: "", planner: "Tent" }, []], [{ kind: "noday", appStops: 1 }, []]]) {
    assert.ok(proposal(date, diff, { ...state, stops }).reason);
  }
  assert.ok(proposal("2038-03-06", line, state).reason);
  assert.ok(proposal(date, { ...line, title: "x".repeat(81) }, state).reason);
});

test("Leave keys are independent of property order and include both values, kind and day", () => {
  assert.equal(diffKey(date, time), diffKey(date, { planner: time.planner, title: time.title, kind: time.kind, app: time.app }));
  for (const other of [{ ...time, planner: "10:31" }, { ...time, app: "08:59" }, rename]) assert.notEqual(diffKey(date, time), diffKey(date, other));
  assert.notEqual(diffKey(date, time), diffKey("2038-03-05", time));
});

test("punctuation-only titles must match exactly to remove a stop", () => {
  const app = { kind: "app", title: "!!!", time: stop.time };
  const live = { ...state, stops: [{ ...stop, title: "???" }] };
  assert.ok(proposal(date, app, live).reason);
  assert.equal(proposal(date, { ...app, title: "???" }, live).action, "deleteStop");
});
