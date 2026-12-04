import { test } from "node:test";
import assert from "node:assert/strict";
import { createWhere, ASK_GAP_MS, OPTIONS, askDue, readChoice, readDeclined, plainOff } from "../js/where.js";

const NOW = Date.parse("2037-12-15T13:20:00+09:00");

function mem(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}
// A stand-in phone: each request waits until the test answers it.
function phone() {
  const calls = [];
  return {
    calls,
    watched: 0,
    getCurrentPosition(ok, no, opts) {
      calls.push({ ok, no, opts });
    },
    watchPosition() {
      this.watched++;
    },
    give(i, lat, lng, accuracy = 30, at = NOW) {
      calls[i].ok({ coords: { latitude: lat, longitude: lng, accuracy }, timestamp: at });
    },
    refuse(i) {
      calls[i].no({ code: 1 });
    },
  };
}
// No real timers in a unit test.
const T = { every: () => 1, stopEvery: () => {}, later: () => {} };
function doc(state = "visible") {
  const fns = [];
  return { visibilityState: state, addEventListener: (t, f) => fns.push(f), fire() { for (const f of fns) f(); } };
}

test("unset at first; nothing is asked until a tap; only the choice is stored", () => {
  const s = mem();
  const g = phone();
  let t = NOW;
  const w = createWhere({ ...T, storage: s, geolocation: g, now: () => t, doc: doc() });
  w.start();
  assert.equal(w.state(), "unset");
  assert.equal(g.calls.length, 0, "never asked by itself");
  w.ask();
  assert.equal(w.state(), "on");
  assert.equal(s.getItem("mat.where"), "on");
  assert.equal(g.calls.length, 1);
  assert.deepEqual(g.calls[0].opts, { enableHighAccuracy: false, maximumAge: 120000, timeout: 8000 });
  assert.deepEqual(OPTIONS, g.calls[0].opts);
  assert.equal(w.current(), null, "nothing waits: no position yet");
  g.give(0, 35.0037, 135.7788, 40);
  assert.deepEqual(w.current(), { lat: 35.0037, lng: 135.7788, at: NOW, accuracy: 40 });
  // Only the choice is kept on the phone.
  assert.deepEqual([...s.m.keys()], ["mat.where"]);
  assert.equal([...s.m.values()].join().includes("35.0037"), false);
  assert.equal(g.watched, 0, "never watchPosition");
});

test("stale, rough or from the phone's no: as if off", () => {
  const g = phone();
  let t = NOW;
  const w = createWhere({ ...T, storage: mem(), geolocation: g, now: () => t, doc: doc() });
  w.ask();
  g.give(0, 35, 135, 301);
  assert.equal(w.current(), null, "rough");
  t = NOW + 3 * 60000 + 1000;
  w.ask();
  g.give(1, 35, 135, 50, NOW);
  assert.equal(w.current(), null, "already older than 3 minutes when it came");
  t += 1;
  w.ask();
  g.refuse(2);
  assert.equal(w.state(), "refused");
  assert.equal(w.current(), null);
});

test("asked at most once every 2 minutes, only while on screen", () => {
  const g = phone();
  let t = NOW;
  const d = doc();
  const w = createWhere({ ...T, storage: mem({ "mat.where": "on" }), geolocation: g, now: () => t, doc: d });
  w.start();
  assert.equal(g.calls.length, 1, "on: asked when the app starts on screen");
  g.give(0, 35, 135);
  d.fire();
  assert.equal(g.calls.length, 1, "not again within 2 minutes");
  t += ASK_GAP_MS;
  d.visibilityState = "hidden";
  d.fire();
  assert.equal(g.calls.length, 1, "never while hidden");
  d.visibilityState = "visible";
  d.fire();
  assert.equal(g.calls.length, 2, "back on screen after 2 minutes: asked");
});

test("refused stays quiet: nothing is asked again until a person taps", () => {
  const g = phone();
  const d = doc();
  let t = NOW;
  const w = createWhere({ ...T, storage: mem({ "mat.where": "refused" }), geolocation: g, now: () => t, doc: d });
  w.start();
  t += 10 * ASK_GAP_MS;
  d.fire();
  assert.equal(g.calls.length, 0);
  assert.equal(w.state(), "refused");
  w.ask();
  assert.equal(g.calls.length, 1, "a tap asks again");
});

test("turning it off forgets the position and asks no more", () => {
  const g = phone();
  const d = doc();
  let t = NOW;
  const s = mem();
  const w = createWhere({ ...T, storage: s, geolocation: g, now: () => t, doc: d });
  let told = 0;
  w.subscribe(() => told++);
  w.ask();
  g.give(0, 35, 135);
  assert.ok(w.current());
  w.turnOff();
  assert.equal(w.state(), "off");
  assert.equal(s.getItem("mat.where"), "off");
  assert.equal(w.current(), null);
  t += 10 * ASK_GAP_MS;
  d.fire();
  assert.equal(g.calls.length, 1);
  assert.ok(told >= 3);
});

test("a phone with no geolocation is off and asks nothing; storage that throws is survived", () => {
  const w = createWhere({ ...T, storage: mem(), geolocation: undefined, doc: doc() });
  w.start();
  w.ask();
  assert.equal(w.supported(), false);
  assert.equal(w.state(), "off");
  assert.equal(w.current(), null);
  const bad = { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); } };
  const g = phone();
  const w2 = createWhere({ ...T, storage: bad, geolocation: g, now: () => NOW, doc: doc() });
  assert.equal(w2.state(), "unset");
  w2.ask();
  assert.equal(w2.state(), "on", "kept for this visit");
});

test("the phone's own permission, when it can be read, brings the choice in line", async () => {
  const g = phone();
  const perm = (state) => ({ query: () => Promise.resolve({ state }) });
  const w = createWhere({ ...T, storage: mem({ "mat.where": "refused" }), geolocation: g, permissions: perm("granted"), now: () => NOW, doc: doc() });
  w.start();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(w.state(), "on", "allowed since in Settings");
  const w2 = createWhere({ ...T, storage: mem({ "mat.where": "on" }), geolocation: phone(), permissions: perm("denied"), now: () => NOW, doc: doc() });
  w2.start();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(w2.state(), "refused");
});

test("(a) a request the phone never answers stops blocking after 15 seconds", () => {
  const g = phone();
  const d = doc();
  let t = NOW;
  const timers = [];
  const w = createWhere({ ...T, later: (f, ms) => timers.push({ f, ms }), storage: mem({ "mat.where": "on" }), geolocation: g, now: () => t, doc: d });
  w.start();
  assert.equal(g.calls.length, 1);
  t += ASK_GAP_MS;
  d.fire();
  assert.equal(g.calls.length, 1, "still waiting on the first");
  assert.equal(timers.at(-1).ms, 15000);
  timers.at(-1).f();
  d.fire();
  assert.equal(g.calls.length, 2, "asked again once the stuck one is given up");
  // A late answer to the given-up request is still taken.
  g.give(0, 35, 135, 40, t);
  assert.ok(w.current());
});

// ---- the Location row after a refusal (found on a real iPhone, 2026-11-18) ----

test("refused, then allowed in Settings: coming back to the app turns it on and a position is asked for", async () => {
  const g = phone();
  const d = doc();
  let state = "denied";
  let queries = 0;
  const permissions = { query: () => { queries++; return Promise.resolve({ state }); } };
  const w = createWhere({ ...T, storage: mem({ "mat.where": "refused" }), geolocation: g, permissions, now: () => NOW, doc: d });
  w.start();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(w.state(), "refused");
  assert.equal(g.calls.length, 0);
  d.visibilityState = "hidden";
  d.fire();
  state = "granted"; // turned on in iPhone Settings meanwhile
  d.visibilityState = "visible";
  d.fire();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(queries, 2, "looked again only on coming back on screen");
  assert.equal(w.state(), "on");
  assert.equal(g.calls.length, 1, "a position is asked for");
});

for (const [what, permissions] of [
  ["prompt", { query: () => Promise.resolve({ state: "prompt" }) }],
  ["denied", { query: () => Promise.resolve({ state: "denied" }) }],
  ["no permissions API", undefined],
  ["a query that fails", { query: () => Promise.reject(new Error("no")) }],
]) {
  test("refused, back on screen with " + what + ": stays refused, quietly, and the phone is never asked", async () => {
    const g = phone();
    const d = doc();
    let told = 0;
    const w = createWhere({ ...T, storage: mem({ "mat.where": "refused" }), geolocation: g, permissions, now: () => NOW, doc: d });
    w.subscribe(() => told++);
    w.start();
    for (const v of ["hidden", "visible", "hidden", "visible"]) {
      d.visibilityState = v;
      d.fire();
    }
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(w.state(), "refused");
    assert.equal(g.calls.length, 0, "getCurrentPosition is not called");
    assert.equal(told, 0, "nothing to tell anyone");
  });
}

test("why(): the phone's answer to a refusal, cut to 80, memory only; cleared by a position and by turning off", () => {
  const s = mem();
  const g = phone();
  let t = NOW;
  const w = createWhere({ ...T, storage: s, geolocation: g, now: () => t, doc: doc() });
  assert.equal(w.why(), null);
  w.ask();
  g.calls[0].no({ code: 1, message: "User denied <b>Geolocation</b> " + "x".repeat(100) });
  assert.equal(w.state(), "refused");
  assert.deepEqual(w.why(), { code: 1, message: ("User denied <b>Geolocation</b> " + "x".repeat(100)).slice(0, 80) });
  assert.equal(w.why().message.length, 80);
  assert.equal([...s.m.values()].join().includes("denied"), false, "never stored");
  t += ASK_GAP_MS;
  w.ask();
  g.give(1, 35, 135);
  assert.equal(w.why(), null, "cleared by a position");
  t += ASK_GAP_MS;
  w.ask();
  g.calls[2].no({ code: 1 });
  assert.deepEqual(w.why(), { code: 1, message: "" });
  w.turnOff();
  assert.equal(w.why(), null, "cleared by turning off");
  // Another error (a timeout) neither refuses nor sets it.
  w.ask();
  g.calls[3].no({ code: 3, message: "Timeout expired" });
  assert.equal(w.state(), "on");
  assert.equal(w.why(), null);
});

// ---- an explicit Off is the person's own (mat#109) ----

const settle = () => new Promise((r) => setTimeout(r, 0));

test("(mat#109) Off while a request is pending: its late refusal keeps Off, and three minutes later, allowed in Settings, nothing turns it on or asks", async () => {
  const g = phone();
  const d = doc();
  const s = mem();
  let t = NOW;
  let state = "prompt";
  let queries = 0;
  const permissions = { query: () => { queries++; return Promise.resolve({ state }); } };
  const w = createWhere({ ...T, storage: s, geolocation: g, permissions, now: () => t, doc: d });
  let told = 0;
  w.subscribe(() => told++);
  w.start();
  await settle();
  w.ask();
  assert.equal(g.calls.length, 1, "the tap asks the phone");
  w.turnOff();
  assert.equal(w.state(), "off");
  const toldAtOff = told;
  // The phone's prompt is answered no after the person already turned it off.
  g.calls[0].no({ code: 1, message: "User denied Geolocation" });
  assert.equal(w.state(), "off", "still the person's Off");
  assert.equal(s.getItem("mat.where"), "off");
  assert.equal(w.why(), null, "no refusal reason kept for a request the person withdrew");
  assert.equal(told, toldAtOff, "nothing to tell anyone");
  // Three minutes later Settings says yes and the app comes back on screen.
  state = "granted";
  t += 3 * 60000;
  d.visibilityState = "hidden";
  d.fire();
  d.visibilityState = "visible";
  d.fire();
  await settle();
  assert.equal(w.state(), "off");
  assert.equal(s.getItem("mat.where"), "off");
  assert.equal(g.calls.length, 1, "no second request without a tap");
  assert.equal(queries, 1, "the permission is not even looked at again while off");
  // A fresh start of the app (the choice read back from storage) stays off too.
  const w2 = createWhere({ ...T, storage: s, geolocation: g, permissions, now: () => t, doc: doc() });
  w2.start();
  await settle();
  assert.equal(w2.state(), "off");
  assert.equal(g.calls.length, 1);
});

test("late success after Off: the position is neither kept nor used, nor stored, even once Location is turned on again", () => {
  const g = phone();
  const d = doc();
  const s = mem();
  let t = NOW;
  const w = createWhere({ ...T, storage: s, geolocation: g, now: () => t, doc: d });
  let told = 0;
  w.subscribe(() => told++);
  w.ask();
  w.turnOff();
  const toldAtOff = told;
  g.give(0, 35.0037, 135.7788, 20);
  assert.equal(w.current(), null);
  assert.equal(w.state(), "off");
  assert.equal(told, toldAtOff, "nothing to tell anyone");
  assert.deepEqual([...s.m.entries()], [["mat.where", "off"], ["mat.whereOff", "you"]], "only the choice is stored, with its You mark (#138)");
  // Back on: the answer to the withdrawn request is still not used.
  w.ask();
  assert.equal(w.state(), "on");
  assert.equal(g.calls.length, 2, "turning it on again asks at once, not after the withdrawn one");
  assert.equal(w.current(), null, "the late position was never kept");
  g.give(0, 35.0037, 135.7788, 20);
  assert.equal(w.current(), null, "a second late answer to the withdrawn request is ignored too");
  g.give(1, 34.9858, 135.7588, 20);
  assert.deepEqual(w.current(), { lat: 34.9858, lng: 135.7588, at: NOW, accuracy: 20 });
});

test("Off, then on again: a late refusal of the withdrawn request does not refuse the new choice", () => {
  const g = phone();
  const s = mem();
  const w = createWhere({ ...T, storage: s, geolocation: g, now: () => NOW, doc: doc() });
  w.ask();
  w.turnOff();
  w.ask();
  assert.equal(g.calls.length, 2);
  g.refuse(0);
  assert.equal(w.state(), "on");
  assert.equal(s.getItem("mat.where"), "on");
  assert.equal(w.why(), null);
  g.refuse(1);
  assert.equal(w.state(), "refused", "the phone's answer to the live request still counts");
});

test("Off while the permission is being looked at: a 'granted' that comes after does not turn it on", async () => {
  const g = phone();
  const d = doc();
  let answer;
  const permissions = { query: () => new Promise((r) => { answer = r; }) };
  const w = createWhere({ ...T, storage: mem({ "mat.where": "refused" }), geolocation: g, permissions, now: () => NOW, doc: d });
  w.start();
  w.turnOff();
  answer({ state: "granted" });
  await settle();
  assert.equal(w.state(), "off");
  assert.equal(g.calls.length, 0);
});

test("a person who never chose: Use it, the phone says no, later allowed in Settings: back on screen it is on and a position is asked for", async () => {
  const g = phone();
  const d = doc();
  const s = mem();
  let t = NOW;
  let state = "prompt";
  const permissions = { query: () => Promise.resolve({ state }) };
  const w = createWhere({ ...T, storage: s, geolocation: g, permissions, now: () => t, doc: d });
  w.start();
  await settle();
  assert.equal(w.state(), "unset");
  w.ask();
  g.refuse(0);
  assert.equal(w.state(), "refused", "a refusal while on still refuses");
  assert.equal(s.getItem("mat.where"), "refused");
  state = "granted";
  t += 3 * 60000;
  d.visibilityState = "hidden";
  d.fire();
  d.visibilityState = "visible";
  d.fire();
  await settle();
  assert.equal(w.state(), "on");
  assert.equal(s.getItem("mat.where"), "on");
  assert.equal(g.calls.length, 2, "a position is asked for");
  g.give(1, 35, 135);
  assert.ok(w.current());
});

// ---- the trip taken off this phone: reset() (review of mat#109, Important 1) ----

test("reset(): Location on, a request pending, the trip taken off: unset, no position, late answers ignored, nothing asked or written", async () => {
  const g = phone();
  const d = doc();
  const s = mem({ "mat.where": "on" });
  let t = NOW;
  let state = "granted";
  const permissions = { query: () => Promise.resolve({ state }) };
  const w = createWhere({ ...T, storage: s, geolocation: g, permissions, now: () => t, doc: d });
  w.start();
  await settle();
  assert.equal(g.calls.length, 1);
  g.give(0, 35, 135);
  assert.ok(w.current());
  t += ASK_GAP_MS;
  d.fire();
  assert.equal(g.calls.length, 2, "a second request on its way");
  let told = 0;
  w.subscribe(() => told++);
  w.reset();
  s.m.clear(); // Forget this phone empties storage after the reset
  assert.equal(w.state(), "unset");
  assert.equal(w.current(), null, "the last position is gone");
  assert.equal(w.why(), null);
  assert.equal(told, 1);
  g.refuse(1);
  g.give(1, 35, 135);
  assert.equal(w.state(), "unset");
  assert.equal(w.current(), null);
  assert.equal(s.getItem("mat.where"), null, "nothing written back into the emptied storage");
  t += 10 * ASK_GAP_MS;
  for (const v of ["hidden", "visible"]) {
    d.visibilityState = v;
    d.fire();
  }
  await settle();
  assert.equal(g.calls.length, 2, "the phone is not asked again");
  assert.equal(w.state(), "unset", "Settings allowing it does not turn it on");
  assert.equal(s.m.size, 0);
  // A new link, and a tap: it works again.
  w.ask();
  assert.equal(w.state(), "on");
  assert.equal(g.calls.length, 3);
  g.give(2, 34.98, 135.75, 30, t);
  assert.equal(w.current().lat, 34.98);
});

test("reset() while refused: a Settings read on its way cannot turn it on", async () => {
  const g = phone();
  let answer;
  const permissions = { query: () => new Promise((r) => { answer = r; }) };
  const s = mem({ "mat.where": "refused" });
  const w = createWhere({ ...T, storage: s, geolocation: g, permissions, now: () => NOW, doc: doc() });
  w.start();
  w.reset();
  s.m.clear();
  answer({ state: "granted" });
  await settle();
  assert.equal(w.state(), "unset");
  assert.equal(g.calls.length, 0);
  assert.equal(s.getItem("mat.where"), null);
});

// ---- another open tab turns it off (review of mat#109, Important 2) ----

// Two tabs of the app share one storage, each with its own module.
function twoTabs(init = { "mat.where": "on" }) {
  const s = mem(init);
  const ga = phone();
  const gb = phone();
  const da = doc();
  const db = doc();
  let t = NOW;
  let state = "granted";
  const permissions = { query: () => Promise.resolve({ state }) };
  const clock = { get t() { return t; }, set t(v) { t = v; }, set perm(v) { state = v; } };
  const a = createWhere({ ...T, storage: s, geolocation: ga, permissions, now: () => t, doc: da });
  const b = createWhere({ ...T, storage: s, geolocation: gb, permissions, now: () => t, doc: db });
  return { s, a, b, ga, gb, da, db, clock };
}
const backOnScreen = (d) => {
  d.visibilityState = "hidden";
  d.fire();
  d.visibilityState = "visible";
  d.fire();
};

test("Off in one tab: the other follows when it comes back on screen, asks nothing, and its position goes", async () => {
  const { s, a, b, ga, gb, db, clock } = twoTabs();
  a.start();
  b.start();
  await settle();
  assert.equal(gb.calls.length, 1);
  gb.give(0, 35, 135);
  assert.ok(b.current());
  let told = 0;
  b.subscribe(() => told++);
  a.turnOff();
  assert.equal(s.getItem("mat.where"), "off");
  clock.t += ASK_GAP_MS;
  backOnScreen(db);
  await settle();
  assert.equal(b.state(), "off");
  assert.equal(b.current(), null);
  assert.equal(gb.calls.length, 1, "B does not ask");
  assert.ok(told >= 1, "B's screens are told");
  assert.equal(s.getItem("mat.where"), "off");
  assert.equal(ga.calls.length, 1);
});

test("Off in one tab while the other's request is on its way: its refusal does not write refused over Off, and Settings later does not turn it on", async () => {
  const { s, a, b, gb, db, clock } = twoTabs();
  a.start();
  b.start();
  await settle();
  a.turnOff();
  gb.calls[0].no({ code: 1, message: "User denied Geolocation" });
  assert.equal(s.getItem("mat.where"), "off", "never overwritten with refused");
  assert.equal(b.state(), "off");
  assert.equal(b.why(), null);
  clock.perm = "granted";
  clock.t += 3 * 60000;
  backOnScreen(db);
  await settle();
  assert.equal(b.state(), "off");
  assert.equal(s.getItem("mat.where"), "off");
  assert.equal(gb.calls.length, 1, "no second request without a tap");
  // The next load reads off too.
  const c = createWhere({ ...T, storage: s, geolocation: phone(), permissions: { query: () => Promise.resolve({ state: "granted" }) }, now: () => clock.t, doc: doc() });
  c.start();
  await settle();
  assert.equal(c.state(), "off");
});

test("Off in one tab while the other's request is on its way: its late position is not taken", () => {
  const { a, b, gb } = twoTabs();
  a.start();
  b.start();
  a.turnOff();
  gb.give(0, 35, 135);
  assert.equal(b.current(), null);
  assert.equal(b.state(), "off");
});

test("Off in one tab: the other, on screen the whole time, follows it at its two-minute ask instead of asking", () => {
  const s = mem({ "mat.where": "on" });
  const gb = phone();
  let t = NOW;
  const ticks = [];
  const stopped = [];
  const b = createWhere({ ...T, every: (f) => (ticks.push(f), ticks.length), stopEvery: (h) => stopped.push(h), storage: s, geolocation: gb, now: () => t, doc: doc() });
  const a = createWhere({ ...T, storage: s, geolocation: phone(), now: () => t, doc: doc() });
  b.start();
  assert.equal(gb.calls.length, 1);
  gb.give(0, 35, 135);
  a.turnOff();
  t += ASK_GAP_MS;
  ticks.at(-1)(); // B's interval comes round
  assert.equal(gb.calls.length, 1, "B does not ask");
  assert.equal(b.state(), "off");
  assert.equal(b.current(), null);
  assert.ok(stopped.includes(ticks.length), "B's interval is stopped");
  assert.equal(s.getItem("mat.where"), "off");
});

test("Off in one tab, Settings allowing it, the other tab refused: it follows Off and is not turned on", async () => {
  const { s, a, b, gb, db, clock } = twoTabs({ "mat.where": "refused" });
  b.start();
  await settle();
  // B read "refused" and Settings says granted: start() turned it on. Make it refused again first.
  assert.equal(b.state(), "on");
  gb.refuse(0);
  assert.equal(b.state(), "refused");
  a.turnOff();
  assert.equal(s.getItem("mat.where"), "off");
  clock.perm = "granted";
  backOnScreen(db);
  await settle();
  assert.equal(b.state(), "off");
  assert.equal(s.getItem("mat.where"), "off");
  assert.equal(gb.calls.length, 1);
});

test("a tab whose writes fail is not turned off by an old stored Off", () => {
  // getItem works, setItem throws (a full storage): the old "off" stays in storage.
  const m = new Map([["mat.where", "off"]]);
  const s = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem() { throw new Error("full"); } };
  const g = phone();
  const d = doc();
  let t = NOW;
  const w = createWhere({ ...T, storage: s, geolocation: g, now: () => t, doc: d });
  w.start();
  w.ask();
  assert.equal(w.state(), "on", "kept for this visit");
  assert.equal(g.calls.length, 1);
  g.give(0, 35, 135);
  assert.ok(w.current(), "its own position is taken");
  t += ASK_GAP_MS;
  backOnScreen(d);
  assert.equal(w.state(), "on");
  assert.equal(g.calls.length, 2);
});

// ---- Not now means not today (#138) ----

test("(#138) askDue: unset is due; Not now is due only on a later day; Off, on and refused never", () => {
  assert.equal(askDue("unset", "", "2037-12-12"), true);
  assert.equal(askDue("notnow", "2037-12-12", "2037-12-12"), false, "not again the same day");
  assert.equal(askDue("notnow", "2037-12-12", "2037-12-13"), true, "the next day");
  assert.equal(askDue("notnow", "2037-12-09", "2037-12-15"), true, "any later day");
  assert.equal(askDue("notnow", "2037-12-13", "2037-12-12"), false, "a date ahead of today (a clock put back): not due");
  assert.equal(askDue("notnow", "", "2037-12-12"), true, "the old Not now: declined before any day");
  assert.equal(askDue("notnow", "2037-12-12", ""), false, "no today known: not asked");
  for (const st of ["off", "on", "refused"]) assert.equal(askDue(st, "", "2037-12-12"), false, st);
});

test("(#138) Not now is kept as the day it was tapped, asks nothing of the phone, and is not Off", () => {
  const s = mem();
  const g = phone();
  const w = createWhere({ ...T, storage: s, geolocation: g, now: () => NOW, doc: doc() });
  w.start();
  let told = 0;
  w.subscribe(() => told++);
  w.decline("2037-12-12");
  assert.equal(w.state(), "notnow");
  assert.equal(w.declinedOn(), "2037-12-12");
  assert.equal(s.getItem("mat.where"), "notnow");
  assert.equal(s.getItem("mat.whereDay"), "2037-12-12");
  assert.equal(s.getItem("mat.whereOff"), null, "never the You mark");
  assert.equal(g.calls.length, 0, "nothing asked of the phone");
  assert.equal(w.current(), null);
  assert.ok(told >= 1);
  // The next load reads the same.
  const w2 = createWhere({ ...T, storage: s, geolocation: phone(), now: () => NOW, doc: doc() });
  assert.equal(w2.state(), "notnow");
  assert.equal(w2.declinedOn(), "2037-12-12");
  // Use it on a later day: on, and the day goes.
  w2.ask();
  assert.equal(w2.state(), "on");
  assert.equal(w2.declinedOn(), "");
  assert.equal(s.getItem("mat.whereDay"), null);
  // A date that is not one is kept as no date (before any day).
  const w3 = createWhere({ ...T, storage: mem(), geolocation: phone(), now: () => NOW, doc: doc() });
  w3.decline("12/12");
  assert.equal(w3.state(), "notnow");
  assert.equal(w3.declinedOn(), "");
});

test("(#138) Off in You stays off for good: it carries the You mark, and Not now never turns it into one", () => {
  const s = mem();
  const w = createWhere({ ...T, storage: s, geolocation: phone(), now: () => NOW, doc: doc() });
  w.ask();
  w.turnOff();
  assert.equal(w.state(), "off");
  assert.equal(w.declinedOn(), "");
  assert.equal(s.getItem("mat.where"), "off");
  assert.equal(s.getItem("mat.whereOff"), "you");
  assert.equal(readChoice(s), "off");
  assert.equal(askDue(w.state(), w.declinedOn(), "2037-12-20"), false, "never asked again");
  const again = createWhere({ ...T, storage: s, geolocation: phone(), now: () => NOW, doc: doc() });
  assert.equal(again.state(), "off", "the next load too");
  // Turned on again from You, then Not now: the You mark goes with the Off.
  again.ask();
  assert.equal(s.getItem("mat.whereOff"), null);
  again.decline("2037-12-14");
  assert.equal(readChoice(s), "notnow");
});

test("(#138, fix round 1 I1) upgrade: a plain off from before #138 (Off in You or the old Not now: nothing tells them apart) reads as off and is never asked again", () => {
  const s = mem({ "mat.where": "off" });
  const g = phone();
  const w = createWhere({ ...T, storage: s, geolocation: g, now: () => NOW, doc: doc() });
  w.start();
  assert.equal(w.state(), "off");
  assert.equal(w.declinedOn(), "");
  assert.equal(askDue(w.state(), w.declinedOn(), "2037-12-12"), false, "the Days question never comes back (#109)");
  assert.equal(askDue(w.state(), w.declinedOn(), "2037-12-31"), false);
  assert.equal(g.calls.length, 0);
  assert.equal(w.current(), null);
  // Only the Compass tells it apart, to offer its one tap.
  assert.equal(plainOff(s), true);
  assert.equal(plainOff(mem({ "mat.where": "off", "mat.whereOff": "you" })), false, "Off in You from this version");
  assert.equal(plainOff(mem({ "mat.where": "notnow" })), false);
  assert.equal(plainOff(mem({ "mat.where": "on" })), false);
  assert.equal(plainOff(null), false);
  // Turned on (that one tap, or You), then off in You: from then on it carries the mark.
  w.ask();
  w.turnOff();
  assert.equal(plainOff(s), false);
  assert.equal(readChoice(s), "off");
  assert.equal(readChoice(mem({ "mat.where": "off", "mat.whereOff": "other" })), "off");
  assert.equal(readChoice(mem({ "mat.where": "nonsense" })), "unset");
  assert.equal(readDeclined(mem({ "mat.whereDay": "soon" })), "");
});

test("(#138) a stored Not now from another tab is not an Off to follow; a You Off from another tab still is", async () => {
  const { s, a, b, db, clock } = twoTabs({ "mat.where": "on" });
  a.start();
  b.start();
  await settle();
  a.decline("2037-12-12");
  clock.t += ASK_GAP_MS;
  backOnScreen(db);
  await settle();
  assert.equal(b.state(), "on", "a Not now in another tab is not followed as an Off");
  a.ask();
  a.turnOff();
  backOnScreen(db);
  await settle();
  assert.equal(b.state(), "off");
  assert.equal(s.getItem("mat.whereOff"), "you");
});

test("(#138) a phone with no location: decline does nothing, declinedOn is empty", () => {
  const s = mem();
  const w = createWhere({ ...T, storage: s, geolocation: null, now: () => NOW, doc: doc() });
  w.decline("2037-12-12");
  assert.equal(w.state(), "off");
  assert.equal(w.declinedOn(), "");
  assert.equal(s.getItem("mat.where"), null);
});
