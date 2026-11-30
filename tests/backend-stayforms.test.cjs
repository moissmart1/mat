/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Issue 88: a stay's address in Latin letters and its phone, "For forms",
// on the backend: saveStay, load, History and undo, the connector, and a
// Sheet where migrate has not been run. Through the fake backend (the real
// Actions.js, Pure.js and Mcp.js). Every address and number here is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createFakeBackend } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");

const KEY = "test-key";
const STAY = "planstay0001"; // Asakusa hotel
const ADDRESS = "1-1-1 Example-cho, Sample-ku, Tokyo 100-0000";
const PHONE = "03-5550-0000";

function trip(over = {}) {
  const fake = createFakeBackend({ ...PLAN, ...over }, { clock: () => "2026-12-01T00:00:00.000Z" });
  const call = (action, args = {}, actor = "Mo") => fake({ key: KEY, actor, action, args });
  call.fake = fake;
  return call;
}
const stayIn = async (call, id = STAY) => (await call("load")).data.stays.find((s) => s.id === id);
const rowOf = (call, id = STAY) => call.fake.tables.Stays.find((r) => r.id === id);

test("saveStay carries the address for forms and the phone; load shows them; History names them; undo takes them back", async () => {
  const call = trip();
  const r = await call("saveStay", { stay: { id: STAY, addressEn: " " + ADDRESS + " ", phone: PHONE }, merge: true });
  assert.equal(r.ok, true, r.message);
  assert.deepEqual([r.data.stay.addressEn, r.data.stay.phone], [ADDRESS, PHONE]);
  assert.deepEqual([rowOf(call).address_en, rowOf(call).phone], [ADDRESS, PHONE]);
  const s = await stayIn(call);
  assert.deepEqual([s.addressEn, s.phone], [ADDRESS, PHONE]);
  const h = (await call("history")).data.entries;
  assert.equal(h[0].summary, "changed the stay Asakusa hotel: address for forms, phone");
  assert.equal((await call("undo", { logId: h[0].id })).ok, true);
  const back = await stayIn(call);
  assert.deepEqual([back.addressEn, back.phone], ["", ""]);
});

test("a new stay can carry them; a stay without them loads with both empty", async () => {
  const call = trip();
  const id = "stayNEW00001";
  const r = await call("saveStay", { stay: { id, name: "Example Inn", firstNight: "2026-12-16", lastNight: "2026-12-17", phone: "+81 3 5550 0000" } });
  assert.equal(r.ok, true, r.message);
  assert.equal((await stayIn(call, id)).phone, "+81 3 5550 0000");
  const plain = await stayIn(call, "planstay0002");
  assert.deepEqual([plain.addressEn, plain.phone], ["", ""]);
});

test("an older phone's save (the fields left out) keeps them; \"\" clears them", async () => {
  const call = trip();
  await call("saveStay", { stay: { id: STAY, addressEn: ADDRESS, phone: PHONE }, merge: true });
  assert.equal((await call("saveStay", { stay: { id: STAY, note: "Late check-in" }, merge: true })).ok, true);
  let s = await stayIn(call);
  assert.deepEqual([s.addressEn, s.phone, s.note], [ADDRESS, PHONE, "Late check-in"]);
  assert.equal((await call("saveStay", { stay: { id: STAY, phone: "" }, merge: true })).ok, true);
  s = await stayIn(call);
  assert.deepEqual([s.addressEn, s.phone], [ADDRESS, ""]);
});

test("a phone with letters or over 24, or an address over 160, is refused and changes nothing", async () => {
  const call = trip();
  const cases = [
    [{ phone: "03-5550-CALL" }, "A phone number has only digits, spaces, +, - and brackets."],
    [{ phone: "0".repeat(25) }, "Keep the phone number under 24 letters."],
    [{ addressEn: "x".repeat(161) }, "Keep the address for forms under 160 letters."],
  ];
  for (const [patch, message] of cases) {
    const r = await call("saveStay", { stay: { id: STAY, ...patch }, merge: true });
    assert.deepEqual([r.ok, r.error, r.message], [false, "bad_input", message]);
  }
  assert.deepEqual([rowOf(call).address_en, rowOf(call).phone], ["", ""]);
});

test("before migrate: a save carrying either is refused with needs_migrate, never dropped; one without them works; migrate adds both columns", async () => {
  const call = trip({ missingColumns: ["Stays.address_en", "Stays.phone"] });
  for (const patch of [{ addressEn: ADDRESS }, { phone: PHONE }]) {
    const r = await call("saveStay", { stay: { id: STAY, ...patch }, merge: true });
    assert.equal(r.error, "needs_migrate", JSON.stringify(patch));
  }
  // A new stay too.
  const add = await call("saveStay", { stay: { id: "stayNEW00002", name: "Example Inn", firstNight: "2026-12-16", lastNight: "2026-12-16", phone: PHONE } });
  assert.equal(add.error, "needs_migrate");
  // Today's saves (no such fields, or both empty) still work, and load reads them as empty.
  assert.equal((await call("saveStay", { stay: { id: STAY, note: "late" }, merge: true })).ok, true);
  assert.equal((await call("saveStay", { stay: { id: STAY, addressEn: "", phone: "" }, merge: true })).ok, true);
  const s = await stayIn(call);
  assert.deepEqual([s.addressEn, s.phone, s.note], ["", "", "late"]);
  const m = await call("migrate");
  assert.deepEqual(m.data.added, ["Stays.address_en", "Stays.phone"]);
  assert.equal((await call("saveStay", { stay: { id: STAY, addressEn: ADDRESS, phone: PHONE }, merge: true })).ok, true);
  const after = await stayIn(call);
  assert.deepEqual([after.addressEn, after.phone], [ADDRESS, PHONE]);
});

test("the connector's save_stay takes address_en and phone, and get_trip shows them", async () => {
  const call = trip();
  const rpc = (name, args) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  const r = call.fake.mcp(rpc("save_stay", { id: STAY, address_en: ADDRESS, phone: PHONE }), { t: "claude-token" });
  assert.equal(r.result.isError, undefined, JSON.stringify(r));
  const trip_ = JSON.parse(call.fake.mcp(rpc("get_trip", {}), { t: "claude-token" }).result.content[0].text);
  const s = trip_.stays.find((x) => x.id === STAY);
  assert.deepEqual([s.addressEn, s.phone], [ADDRESS, PHONE]);
});
