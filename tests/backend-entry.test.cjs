/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Issue 136: a self check-in stay and how to get in (the entry: a door code
// first, then the way in) on the backend: saveStay, load, History and undo,
// the release check's key, the connector, and a Sheet where migrate has not
// been run. Through the fake backend (the real Actions.js, Pure.js and
// Mcp.js). The entry is private: it is never in History's words, the check
// key's load, the connector or a log line. Every code here is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createFakeBackend } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");

const KEY = "test-key";
const STAY = "planstay0001"; // Asakusa hotel
const CODE = "4271 #";
const ENTRY = CODE + "\nKey box left of the door. Flat 302, 3rd floor.";
const T = { t: "claude-token" };
const rpc = (name, args) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });

function trip(over = {}) {
  const fake = createFakeBackend({ ...PLAN, ...over }, { clock: () => "2037-12-01T00:00:00.000Z" });
  const call = (action, args = {}, actor = "Mika") => fake({ key: KEY, actor, action, args });
  call.fake = fake;
  return call;
}
const stayIn = async (call, id = STAY) => (await call("load")).data.stays.find((s) => s.id === id);
const rowOf = (call, id = STAY) => call.fake.tables.Stays.find((r) => r.id === id);
const setEntry = (call) => call("saveStay", { stay: { id: STAY, selfCheckin: true, entry: ENTRY }, merge: true });
// Nothing the fake logged (Logger, console.error) holds the code.
const logs = (call) => JSON.stringify(call.fake.logged || []);

test("saveStay carries self check-in and the entry, line breaks kept; load shows them; History names them, never the code; undo takes them back", async () => {
  const call = trip();
  const r = await call("saveStay", { stay: { id: STAY, selfCheckin: true, entry: "  " + CODE + "\r\nKey box left of the door. Flat 302, 3rd floor. " }, merge: true });
  assert.equal(r.ok, true, r.message);
  assert.deepEqual([r.data.stay.selfCheckin, r.data.stay.entry], [true, ENTRY]);
  assert.deepEqual([rowOf(call).self_checkin, rowOf(call).entry], ["yes", ENTRY]);
  const s = await stayIn(call);
  assert.deepEqual([s.selfCheckin, s.entry], [true, ENTRY]);
  const h = (await call("history")).data.entries;
  assert.equal(h[0].summary, "changed the stay Asakusa hotel: self check-in, entry");
  assert.equal(JSON.stringify(h).includes("4271"), false, "History's words never hold the code");
  assert.equal((await call("undo", { logId: h[0].id })).ok, true);
  const gone = await stayIn(call);
  assert.deepEqual([gone.selfCheckin, gone.entry], [false, ""]);
  // The entry alone: "entry"; its undo puts the one before back.
  await setEntry(call);
  assert.equal((await call("saveStay", { stay: { id: STAY, entry: "9907" }, merge: true })).ok, true);
  const h2 = (await call("history")).data.entries;
  assert.equal(h2[0].summary, "changed the stay Asakusa hotel: entry");
  assert.equal((await call("undo", { logId: h2[0].id })).data.stay.entry, ENTRY);
  assert.equal(JSON.stringify((await call("history")).data.entries).includes("9907"), false);
  assert.equal(logs(call).includes("4271"), false);
});

test("Front desk (selfCheckin false) leaves the entry as typed; a stay without them loads as not self check-in", async () => {
  const call = trip();
  await setEntry(call);
  assert.equal((await call("saveStay", { stay: { id: STAY, selfCheckin: false }, merge: true })).ok, true);
  const s = await stayIn(call);
  assert.deepEqual([s.selfCheckin, s.entry], [false, ENTRY]);
  assert.equal(rowOf(call).self_checkin, "");
  assert.equal((await call("history")).data.entries[0].summary, "changed the stay Asakusa hotel: self check-in");
  const plain = await stayIn(call, "planstay0002");
  assert.deepEqual([plain.selfCheckin, plain.entry], [false, ""]);
});

test("typed in the Sheet: yes or TRUE (any case) is self check-in; anything else is not", async () => {
  const call = trip();
  for (const [cell, want] of [["yes", true], ["YES ", true], [true, true], ["TRUE", true], ["no", false], ["", false], ["x", false]]) {
    rowOf(call).self_checkin = cell;
    assert.equal((await stayIn(call)).selfCheckin, want, JSON.stringify(cell));
  }
});

test("an older phone's save (the fields left out) keeps them; an entry over 200 or a selfCheckin that is not true or false is refused and changes nothing", async () => {
  const call = trip();
  await setEntry(call);
  assert.equal((await call("saveStay", { stay: { id: STAY, note: "Late check-in" }, merge: true }, "Aron")).ok, true);
  let s = await stayIn(call);
  assert.deepEqual([s.selfCheckin, s.entry, s.note], [true, ENTRY, "Late check-in"]);
  const long = await call("saveStay", { stay: { id: STAY, entry: "x".repeat(201) }, merge: true });
  assert.deepEqual([long.ok, long.error, long.message], [false, "bad_input", "Keep the entry under 200 letters."]);
  assert.equal((await call("saveStay", { stay: { id: STAY, entry: "x".repeat(200) }, merge: true })).ok, true);
  const bad = await call("saveStay", { stay: { id: STAY, selfCheckin: "yes" }, merge: true });
  assert.equal(bad.ok, false);
  s = await stayIn(call);
  assert.deepEqual([s.selfCheckin, s.entry], [true, "x".repeat(200)]);
});

test("a long entry typed by hand in the Sheet never blocks another edit; it is checked only when changed", async () => {
  const call = trip();
  rowOf(call).self_checkin = "yes";
  rowOf(call).entry = "y".repeat(230);
  const note = await call("saveStay", { stay: { id: STAY, note: "early" }, merge: true });
  assert.equal(note.ok, true, note.message);
  assert.equal(rowOf(call).entry.length, 230);
  const changed = await call("saveStay", { stay: { id: STAY, entry: "z".repeat(230) }, merge: true });
  assert.equal(changed.message, "Keep the entry under 200 letters.");
});

test("the release check's key: its load carries no entry (as no booking ref), and still says self check-in", async () => {
  const call = trip();
  await setEntry(call);
  const check = (await call.fake({ key: call.fake.CHECK_KEY, action: "load", args: {} })).data;
  const s = check.stays.find((x) => x.id === STAY);
  assert.deepEqual([s.entry, s.selfCheckin], ["", true]);
  assert.equal(JSON.stringify(check).includes("4271"), false);
  assert.equal(JSON.stringify(check).includes("Key box"), false);
  // Its History is the words alone.
  const h = (await call.fake({ key: call.fake.CHECK_KEY, action: "history", args: {} })).data.entries;
  assert.equal(JSON.stringify(h).includes("4271"), false);
});

test("the connector never gets the entry: not in get_trip, not in save_stay's or undo's answer; its saves keep it", async () => {
  const call = trip();
  await setEntry(call);
  // Issue 18: the old one-token link works only while the owner has their own link.
  call.fake.personKey("Mika");
  const got = JSON.parse(call.fake.mcp(rpc("get_trip", {}), T).result.content[0].text);
  const s = got.stays.find((x) => x.id === STAY);
  assert.equal("entry" in s, false);
  assert.equal(JSON.stringify(got).includes("4271"), false);
  const saved = call.fake.mcp(rpc("save_stay", { id: STAY, note: "Late check-in" }), T);
  assert.equal(saved.result.isError, undefined, JSON.stringify(saved));
  const text = saved.result.content[0].text;
  assert.equal(text.includes("4271"), false);
  assert.equal("entry" in JSON.parse(text).stay, false);
  // The connector's save kept the entry.
  assert.equal((await stayIn(call)).entry, ENTRY);
  const logId = JSON.parse(text).log_id;
  const undone = call.fake.mcp(rpc("undo", { log_id: logId }), T);
  assert.equal(undone.result.isError, undefined, JSON.stringify(undone));
  assert.equal(undone.result.content[0].text.includes("4271"), false);
  // A field the connector has no word for is not taken.
  call.fake.mcp(rpc("save_stay", { id: STAY, entry: "0000" }), T);
  assert.equal((await stayIn(call)).entry, ENTRY);
  // Undoing the owner's own entry edit through the connector answers without it.
  const mine = (await call("history")).data.entries.find((e) => e.summary.endsWith("self check-in, entry"));
  const u2 = call.fake.mcp(rpc("undo", { log_id: mine.id }), T);
  assert.equal(u2.result.content[0].text.includes("4271"), false);
  assert.equal(logs(call).includes("4271"), false);
});

test("before migrate: a save carrying either is refused with needs_migrate, never dropped; one without them works; migrate adds both columns", async () => {
  const call = trip({ missingColumns: ["Stays.self_checkin", "Stays.entry"] });
  for (const patch of [{ selfCheckin: true }, { entry: CODE }]) {
    const r = await call("saveStay", { stay: { id: STAY, ...patch }, merge: true });
    assert.equal(r.error, "needs_migrate", JSON.stringify(patch));
  }
  const add = await call("saveStay", { stay: { id: "stayNEW00009", name: "Example Flat", firstNight: "2037-12-16", lastNight: "2037-12-16", selfCheckin: true } });
  assert.equal(add.error, "needs_migrate");
  // Today's saves (no such fields, or both empty and off) still work, and load reads them as off and empty.
  assert.equal((await call("saveStay", { stay: { id: STAY, note: "late" }, merge: true })).ok, true);
  assert.equal((await call("saveStay", { stay: { id: STAY, selfCheckin: false, entry: "" }, merge: true })).ok, true);
  const s = await stayIn(call);
  assert.deepEqual([s.selfCheckin, s.entry, s.note], [false, "", "late"]);
  const m = await call("migrate");
  assert.deepEqual(m.data.added, ["Stays.self_checkin", "Stays.entry"]);
  assert.equal((await setEntry(call)).ok, true);
  const after = await stayIn(call);
  assert.deepEqual([after.selfCheckin, after.entry], [true, ENTRY]);
});

// Fix round 1, I1: an undo writes self check-in and the entry back only when
// that change itself changed them.
test("fix round 1 I1: a code typed in the Sheet by hand survives the undo of an older, unrelated change to the stay", async () => {
  const call = trip();
  assert.equal((await call("saveStay", { stay: { id: STAY, note: "Late check-in" }, merge: true }, "Aron")).ok, true);
  // The owner types it into the Sheet: no Log row, so the note change is still the newest.
  rowOf(call).self_checkin = "yes";
  rowOf(call).entry = ENTRY;
  const h = (await call("history")).data.entries;
  assert.equal(h[0].summary, "changed the stay Asakusa hotel");
  const u = await call("undo", { logId: h[0].id });
  assert.equal(u.ok, true, u.message);
  assert.deepEqual([rowOf(call).note, rowOf(call).self_checkin, rowOf(call).entry], ["", "yes", ENTRY]);
  const s = await stayIn(call);
  assert.deepEqual([s.selfCheckin, s.entry], [true, ENTRY]);
  // The connector's undo too.
  assert.equal((await call("saveStay", { stay: { id: STAY, note: "early" }, merge: true }, "Aron")).ok, true);
  rowOf(call).entry = "5830 #";
  const logId = (await call("history")).data.entries[0].id;
  // Issue 18: the old one-token link works only while the owner has their own link.
  call.fake.personKey("Mika");
  const r = call.fake.mcp(rpc("undo", { log_id: logId }), T);
  assert.equal(r.result.isError, undefined, JSON.stringify(r));
  assert.deepEqual([rowOf(call).note, rowOf(call).entry], ["", "5830 #"]);
});

test("fix round 1 I1: the undo of a change that did set them still takes them back", async () => {
  const call = trip();
  await setEntry(call);
  rowOf(call).note = "typed by hand";
  const h = (await call("history")).data.entries;
  assert.equal((await call("undo", { logId: h[0].id })).ok, true);
  assert.deepEqual([rowOf(call).self_checkin, rowOf(call).entry], ["", ""]);
});

// Fix round 1, M2: a whole stay (no merge) for one already there keeps them when it leaves them out.
test("fix round 1 M2: a whole-stay save of an existing stay that leaves them out keeps them; one that carries them sets them", async () => {
  const call = trip();
  await setEntry(call);
  const s = await stayIn(call);
  const whole = { id: STAY, name: s.name, nameJp: s.nameJp, addressJp: s.addressJp, firstNight: s.firstNight, lastNight: s.lastNight, place: s.place, link: s.link, note: "whole" };
  const r = await call("saveStay", { stay: whole });
  assert.equal(r.ok, true, r.message);
  let now = await stayIn(call);
  assert.deepEqual([now.selfCheckin, now.entry, now.note], [true, ENTRY, "whole"]);
  assert.equal((await call("saveStay", { stay: { ...whole, selfCheckin: false, entry: "" } })).ok, true);
  now = await stayIn(call);
  assert.deepEqual([now.selfCheckin, now.entry], [false, ""]);
});

// Fix round 2, R1: one tap further: undoing the undo keeps the hand-typed code too.
test("fix round 2 R1: note edit, code typed in the Sheet, Undo, Undo again: the note comes back and the code stays", async () => {
  const call = trip();
  assert.equal((await call("saveStay", { stay: { id: STAY, note: "Late check-in" }, merge: true }, "Aron")).ok, true);
  rowOf(call).self_checkin = "yes";
  rowOf(call).entry = ENTRY;
  const first = (await call("history")).data.entries[0];
  const u1 = await call("undo", { logId: first.id }, "Aron");
  assert.equal(u1.ok, true, u1.message);
  assert.deepEqual([rowOf(call).note, rowOf(call).self_checkin, rowOf(call).entry], ["", "yes", ENTRY]);
  const u2 = await call("undo", { logId: u1.data.logId }, "Aron");
  assert.equal(u2.ok, true, u2.message);
  assert.deepEqual([rowOf(call).note, rowOf(call).self_checkin, rowOf(call).entry], ["Late check-in", "yes", ENTRY]);
  // And once more, back to no note: the code still stays.
  const u3 = await call("undo", { logId: u2.data.logId }, "Aron");
  assert.equal(u3.ok, true, u3.message);
  assert.deepEqual([rowOf(call).note, rowOf(call).self_checkin, rowOf(call).entry], ["", "yes", ENTRY]);
  const s = await stayIn(call);
  assert.deepEqual([s.selfCheckin, s.entry], [true, ENTRY]);
});

test("fix round 2 R1: an entry change, its undo and the undo of that undo still take it away and put it back", async () => {
  const call = trip();
  await setEntry(call);
  const h = (await call("history")).data.entries[0];
  const u1 = await call("undo", { logId: h.id });
  assert.deepEqual([rowOf(call).self_checkin, rowOf(call).entry], ["", ""]);
  const u2 = await call("undo", { logId: u1.data.logId });
  assert.equal(u2.ok, true, u2.message);
  assert.deepEqual([rowOf(call).self_checkin, rowOf(call).entry], ["yes", ENTRY]);
});

