import test from "node:test";
import assert from "node:assert/strict";
import { proposal, diffKey, moreLine, sameTitle } from "../js/plantake.js";

const date = "2038-03-04";
const stop = { date, id: "stop-test", title: "Café · Gate", time: "09:00" };
const state = { days: [{ date }], stops: [stop, { ...stop, date: "2038-03-05" }, { ...stop, deleted: true }] };
const time = { kind: "time", title: "Cafe gate", app: "09:00", planner: "10:30" };
const rename = { kind: "renamed", time: "09:00", app: "cafe-gate", planner: "Tent" };
const line = { time: "", title: "Tent", kind: "planner" };
const was = { date, time: stop.time, title: stop.title };

test("match the day, loose title and time and propose only the relevant fields", () => {
  assert.deepEqual(proposal(date, time, state), { action: "updateStop", id: stop.id, patch: { time: "10:30" }, was });
  assert.deepEqual(proposal(date, rename, state), { action: "updateStop", id: stop.id, patch: { title: "Tent" }, was });
  assert.deepEqual(proposal(date, line, state), { action: "addStop", patch: { date, time: "", title: "Tent" } });
  assert.deepEqual(proposal(date, { ...line, kind: "app", ...{ time: stop.time, title: stop.title } }, state), { action: "deleteStop", id: stop.id, was });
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

// #157 minor 2: the desk's title rules (mat-daily Compare.js sameTitleCp_).
test("titles match as the desk matches them", () => {
  for (const [a, b] of [["Zenko-ji", "Zenkoji"], ["Zenko-ji", "Zenko-ji temple"], ["Tea & cake", "tea and cake"],
    ["[BOOK] Gate", "Gate"], ["Ōsaka castle", "osaka castle"], ["Shinjuku → Kyoto", "Shinjuku Kyoto"], ["Long walk…", "Long walk"]]) {
    assert.ok(sameTitle(a, b), a + " / " + b);
  }
  for (const [a, b] of [["Zenko-ji", "Zenko-ji cancelled"], ["Zenko-ji", "Zenko-ji (maybe)"], ["Gate?", "Gate"], ["Zenko", "Zenko ji"], ["!!!", "!!!"]]) {
    assert.ok(!sameTitle(a, b), a + " / " + b);
  }
});

test("a desk difference finds its app stop by the desk's rules", () => {
  const temple = { date, id: "stop-temple", title: "[BOOK] Zenko-ji temple", time: "09:00" };
  const live = { days: [{ date }], stops: [temple] };
  // The desk prints the planner's title for a moved time; the app's own title cleaned.
  assert.equal(proposal(date, { kind: "time", title: "Zenko-ji", app: "09:00", planner: "10:00" }, live).action, "updateStop");
  assert.equal(proposal(date, { kind: "app", title: "Zenko-ji temple", time: "09:00" }, live).action, "deleteStop");
  assert.equal(proposal(date, { kind: "renamed", time: "09:00", app: "Zenko-ji temple", planner: "Tent" }, live).action, "updateStop");
  // Removal and rename name that stop exactly, never by its first words.
  assert.ok(proposal(date, { kind: "app", title: "Zenko-ji", time: "09:00" }, live).reason);
  // A planner line the app already holds (as the desk pairs an untimed line with any time).
  assert.equal(proposal(date, { kind: "planner", title: "Zenko-ji", time: "" }, live).reason, "The app already agrees.");
  assert.equal(proposal(date, { kind: "time", title: "Zenko-ji", app: "08:00", planner: "09:00" }, live).reason, "The app already agrees.");
});

test("a day cut at twelve says how many more", () => {
  assert.equal(moreLine(3), "And 3 more on this day. Check again after these.");
  for (const n of [0, -1, undefined, "3", 1.5]) assert.equal(moreLine(n), "");
});
