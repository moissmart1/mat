// Settling up (Dec 4): a payment is never more than is owed now (#164).

const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../backend/Pure.js");
const { createFakeBackend } = require("./fake-backend.cjs");

const KEY = "test-key";
const ALL = ["Mika", "Aron", "Tess"];

// ---- the rule, in Pure.js ----

// Aron owes C$100.00 overall, Mika is owed C$100.00.
const BAL = { Mika: 10000, Aron: -10000, Tess: 0 };

test("#164 payRoom, Simplify on: the smaller of what the payer owes and the receiver is owed", () => {
  assert.equal(P.payRoom(BAL, 0, "Aron", "Mika", true), 10000);
  assert.equal(P.payRoom({ Mika: 4000, Aron: -10000, Tess: 6000 }, 0, "Aron", "Mika", true), 4000);
  assert.equal(P.payRoom(BAL, 0, "Tess", "Mika", true), 0, "a payer who owes nothing");
  assert.equal(P.payRoom(BAL, 0, "Aron", "Tess", true), 0, "a receiver who is owed nothing");
  // Never the direct pair debt while Simplify is on (review I1).
  assert.equal(P.payRoom({ Mika: -2000, Aron: 0, Tess: 2000 }, 2000, "Mika", "Aron", true), 0);
});

test("#164 payRoom, Simplify off: what the payer owes the receiver directly", () => {
  // Mika owes Aron C$10, Aron owes Tess C$10: overall Aron is even, yet the
  // direct reading has Mika pay Aron C$10.
  assert.equal(P.payRoom({ Mika: -1000, Aron: 0, Tess: 1000 }, 1000, "Mika", "Aron", false), 1000);
  assert.equal(P.payRoom({ Mika: -1000, Aron: 0, Tess: 1000 }, 0, "Mika", "Aron", false), 0);
  // A small direct debt is the room, however much the receiver is owed overall.
  assert.equal(P.payRoom({ Mika: -5000, Aron: 5000, Tess: 0 }, 1000, "Mika", "Aron", false), 1000);
});

test("#164 overpays: exact debt, debt + C$0.99, debt + C$1.00 are taken; debt + C$1.01 is not", () => {
  assert.equal(P.overpays(100, 10000), false, "the exact debt");
  assert.equal(P.overpays(100.99, 10000), false, "+ C$0.99");
  assert.equal(P.overpays(101, 10000), false, "+ C$1.00");
  assert.equal(P.overpays(101.01, 10000), true, "+ C$1.01");
  assert.equal(P.overpays(0.99, 0), false, "a payer who owes nothing, within the slack");
  assert.equal(P.overpays(25, 0), true, "a payer who owes nothing");
});

test("#164 overpays: a yen payment counts its dollars at the rate it was stamped at", () => {
  // ¥11,100 at ¥111.00 is C$100.00; at a day's rate a cent or so off is within the slack.
  const yenPay = { cad: Math.round((11100 / 111) * 100) / 100, jpy: 11100, rate: 111 };
  assert.equal(P.overpays(yenPay.cad, 10000), false);
  const later = { cad: Math.round((11100 / 109.5) * 100) / 100, jpy: 11100, rate: 109.5 }; // C$101.37
  assert.equal(P.overpays(later.cad, 10000), true);
});

test("#164 recentStamp: the newest between the same two people, this way, in the last 24 hours", () => {
  const now = Date.parse("2037-12-12T06:00:00Z");
  const pay = (id, from, to, at, extra = {}) => ({ id, from, to, cad: 10, stampedBy: from, stampedAt: at, removed: false, ...extra });
  const list = [
    pay("p1", "Aron", "Mika", "2037-12-12T05:30:00.000Z"),
    pay("p2", "Aron", "Mika", "2037-12-12T05:00:00.000Z"),
    pay("p3", "Mika", "Aron", "2037-12-12T05:50:00.000Z"),
    pay("p4", "Aron", "Mika", "2037-12-12T05:55:00.000Z", { removed: true }),
    pay("p5", "Tess", "Mika", "2037-12-12T05:59:00.000Z"),
  ];
  assert.equal(P.recentStamp(list, "Aron", "Mika", now).id, "p1");
  assert.equal(P.recentStamp([pay("old", "Aron", "Mika", "2037-12-11T05:59:00.000Z")], "Aron", "Mika", now), null, "more than 24 hours ago");
  assert.equal(P.recentStamp(list, "Tess", "Aron", now), null);
});

test("#164 overpayRefusal: who stamped it and when, else what is owed now", () => {
  const p = { from: "Aron", to: "Mika", cad: 50 };
  const recent = { from: "Aron", to: "Mika", stampedBy: "Mika", stampedAt: "2037-12-12T05:30:00.000Z" };
  const recentFull = { ...recent, cad: 50 };
  assert.deepEqual(P.overpayRefusal(p, recentFull, 0), { message: "Mika already stamped this at 14:30", detail: { by: "Mika", at: "2037-12-12T05:30:00.000Z" } });
  assert.deepEqual(P.overpayRefusal(p, null, 1234), { message: "That is more than Aron owes now (C$12.34)", detail: { who: "Aron", owes: 1234 } });
  // A stamp that does not explain the excess is not named (review M4): C$20 of
  // C$50 stamped, then C$60 typed by mistake with C$30 left.
  assert.deepEqual(P.overpayRefusal({ ...p, cad: 60 }, { ...recent, cad: 20 }, 3000).message, "That is more than Aron owes now (C$30.00)");
  assert.equal(P.overpayRefusal({ ...p, cad: 60 }, { ...recent, cad: 30 }, 3000).message, "Mika already stamped this at 14:30");
});

test("#164 moneyLines: the lines the sums can read, as the phones keep them", () => {
  const e = (o) => ({ id: "x", day: "pre", title: "t", amount: 10, currency: "CAD", paidBy: "Mika", split: ALL, splitMode: "equal", splitVals: [], deleted: false, ...o });
  const d = {
    expenses: [e({ id: "ok" }), e({ id: "gone", deleted: true }), e({ id: "who", paidBy: "Nobody" }), e({ id: "norate", currency: "JPY", amount: 900 }), e({ id: "yen", currency: "JPY", amount: 900, rate: 111 })],
    payments: [{ id: "a", from: "Aron", to: "Mika", cad: 5 }, { id: "b", from: "Aron", to: "Mika", cad: 5, removed: true }, { id: "c", from: "Aron", to: "Nobody", cad: 5 }],
  };
  const lines = P.moneyLines(d, ALL);
  assert.deepEqual(lines.expenses.map((x) => x.id), ["ok", "yen"]);
  assert.deepEqual(lines.payments.map((x) => x.id), ["a"]);
});

test("#177 fix round 1 paidSince: a live stamp by the same payer at or after the removal, never the stamp itself", () => {
  const pay = (id, from, at, extra = {}) => ({ id, from, to: "Mika", cad: 10, stampedAt: at, removed: false, ...extra });
  const T = "2037-12-12T05:30:00.000Z";
  const list = [pay("self", "Aron", "2037-12-12T05:00:00.000Z", { removed: true }), pay("before", "Aron", "2037-12-12T05:29:59.000Z"), pay("tess", "Tess", "2037-12-12T05:40:00.000Z")];
  assert.equal(P.paidSince(list, "Aron", T, "self"), false, "earlier stamps and another payer's do not count");
  assert.equal(P.paidSince([...list, pay("same", "Aron", T)], "Aron", T, "self"), true, "the same instant counts");
  assert.equal(P.paidSince([...list, pay("gone", "Aron", "2037-12-12T05:40:00.000Z", { removed: true })], "Aron", T, "self"), false, "a removed one does not");
  assert.equal(P.paidSince([pay("self", "Aron", "2037-12-12T06:00:00.000Z")], "Aron", T, "self"), false, "never the stamp itself");
  assert.equal(P.paidSince(list, "Aron", "", "self"), true, "an unknown removal time: judged");
});

test("#177 fix round 2 paidSince by the Log: put back since the removal counts; live at the removal does not", () => {
  const pay = (id, extra = {}) => ({ id, from: "Aron", to: "Mika", cad: 100, stampedAt: "2037-12-12T05:00:00.000Z", removed: false, ...extra });
  const row = (id, ref, removed) => ({ id, kind: "payment", ref, after: { id: ref, removed } });
  // 1 stamp A, 2 stamp B, 3 remove B, 4 remove A, 5 put B back: B was not live at A's removal (4).
  const log = [row(1, "A", false), row(2, "B", false), row(3, "B", true), row(4, "A", true), row(5, "B", false)];
  assert.equal(P.paidSince([pay("A", { removed: true }), pay("B")], "Aron", "2037-12-12T06:00:00.000Z", "A", log), true);
  // Without row 3 B was live at A's removal: it does not count, whatever its stamped_at says.
  const kept = [row(1, "A", false), row(2, "B", false), row(4, "A", true)];
  assert.equal(P.paidSince([pay("A", { removed: true }), pay("B", { stampedAt: "2037-12-12T07:00:00.000Z" })], "Aron", "2037-12-12T06:00:00.000Z", "A", kept), false);
  // A payment with no Log row (typed in the Sheet) falls back to its stamped_at.
  assert.equal(P.paidSince([pay("A", { removed: true }), pay("C", { stampedAt: "2037-12-12T07:00:00.000Z" })], "Aron", "2037-12-12T06:00:00.000Z", "A", kept), true);
});

// ---- the backend refuses it, and writes nothing ----

// Aron owes Mika C$100.00.
const OWES = { expenses: [{ id: "exp0000d01", day: "2037-12-10", title: "Lodge", amount: 200, currency: "CAD", paidBy: "Mika", split: ["Mika", "Aron"] }] };
const stampOf = (over = {}) => ({ id: "pay0000001", from: "Aron", to: "Mika", cad: 100, seed: 3, rot: -2.5, ...over });

function client(seed, at = "2037-12-12T05:30:00.000Z") {
  let now = at;
  const fake = createFakeBackend(seed, { clock: () => now });
  const call = (action, args = {}, extra = {}) => fake({ key: KEY, actor: "Mika", action, args, ...extra });
  call.fake = fake;
  call.at = (iso) => { now = iso; };
  return call;
}

test("#164 backend: a second stamp of the same transfer is refused with who and when; nothing written, rev unmoved", async () => {
  const call = client(OWES);
  const first = await call("addPayment", { payment: stampOf() }, { actor: "Mika" });
  assert.equal(first.ok, true, JSON.stringify(first));
  const log = call.fake.tables.Log.length;
  const rev = (await call("rev")).rev;
  call.at("2037-12-12T05:40:00.000Z");
  const again = await call("addPayment", { payment: stampOf({ id: "pay0000002" }) }, { actor: "Aron" });
  assert.deepEqual([again.ok, again.error, again.message], [false, "overpaid", "Mika already stamped this at 14:30"]);
  assert.deepEqual(again.detail, { by: "Mika", at: "2037-12-12T05:30:00.000Z" });
  assert.equal(again.rev, rev, "rev does not move");
  assert.equal(call.fake.tables.Settlements.length, 1, "nothing written");
  assert.equal(call.fake.tables.Log.length, log, "nothing logged");
});

test("#164 backend: more than is owed, with no stamp of it lately, says what is owed now", async () => {
  const call = client(OWES);
  const r = await call("addPayment", { payment: stampOf({ cad: 101.01 }) });
  assert.deepEqual([r.ok, r.error, r.message], [false, "overpaid", "That is more than Aron owes now (C$100.00)"]);
  assert.equal(call.fake.tables.Settlements.length, 0);
  assert.equal((await call("addPayment", { payment: stampOf({ cad: 101 }) })).ok, true, "within C$1.00 is taken");
});

test("#164 backend: a yen payment at the day's rate, and a repeat of the same payment, are taken", async () => {
  const call = client(OWES);
  const yenPay = stampOf({ cad: 100.45, jpy: 11150, rate: 111 });
  assert.equal((await call("addPayment", { payment: yenPay })).ok, true);
  const again = await call("addPayment", { payment: yenPay });
  assert.equal(again.ok, true, "the same id resent is answered with the first one");
  assert.equal(call.fake.tables.Settlements.length, 1);
});

// The reviewer's case: Aron paid C$100 for Mika only, Tess paid C$80 for
// Aron only. Simplify on: Mika → Tess C$80 and Mika → Aron C$20.
const line = (o) => ({ day: "2037-12-11", currency: "CAD", rate: 111, splitMode: "equal", splitVals: [], note: "", kind: "", ...o });
const ROUTED = [
  line({ id: "routeexp01", title: "Dinner", amount: 100, paidBy: "Aron", split: ["Mika"] }),
  line({ id: "routeexp02", title: "Train", amount: 80, paidBy: "Tess", split: ["Aron"] }),
];

test("#164 backend, Simplify on: Mika → Aron C$20 stamped three times (queued on two phones): only the first is taken", async () => {
  const call = client({ expenses: ROUTED });
  const results = [];
  for (const [i, actor] of [[1, "Mika"], [2, "Aron"], [3, "Mika"]]) {
    const r = await call("addPayment", { payment: stampOf({ id: "pay000000" + i, from: "Mika", to: "Aron", cad: 20 }) }, { actor });
    results.push(r.ok ? "taken" : r.error);
  }
  assert.deepEqual(results, ["taken", "overpaid", "overpaid"]);
  assert.equal(call.fake.tables.Settlements.length, 1);
  // The other line of the plan is still taken in full.
  assert.equal((await call("addPayment", { payment: stampOf({ id: "pay0000009", from: "Mika", to: "Tess", cad: 80 }) })).ok, true);
});

// Task 2's chain: Mika owes Aron C$10, Aron owes Tess C$10.
const CHAIN = [
  line({ id: "chainexp001", title: "Izakaya", amount: 20, paidBy: "Aron", split: ["Mika", "Aron"] }),
  line({ id: "chainexp002", title: "Karaoke", amount: 20, paidBy: "Tess", split: ["Aron", "Tess"] }),
];

test("#164 backend, Simplify off (the owner's setting): a direct payment is taken though the payer's receiver is even overall", async () => {
  const call = client({ expenses: CHAIN, people: { Mika: { simplify: false } } });
  assert.equal((await call("addPayment", { payment: stampOf({ from: "Mika", to: "Aron", cad: 10 }) })).ok, true, "Mika → Aron C$10 directly");
  assert.equal((await call("addPayment", { payment: stampOf({ id: "pay0000002", from: "Aron", to: "Tess", cad: 10 }) })).ok, true, "Aron → Tess C$10 directly");
});

test("#164 backend, Simplify off: a double stamp of a direct payment is refused", async () => {
  const call = client({ expenses: CHAIN, people: { Mika: { simplify: false } } });
  assert.equal((await call("addPayment", { payment: stampOf({ from: "Mika", to: "Aron", cad: 10 }) })).ok, true);
  const twice = await call("addPayment", { payment: stampOf({ id: "pay0000002", from: "Mika", to: "Aron", cad: 10 }) }, { actor: "Aron" });
  assert.deepEqual([twice.ok, twice.error, twice.message], [false, "overpaid", "Mika already stamped this at 14:30"]);
  assert.equal(call.fake.tables.Settlements.length, 1);
});

test("#164 backend, Simplify on: the chain's direct payment is not the plan, so it is refused", async () => {
  const call = client({ expenses: CHAIN });
  const r = await call("addPayment", { payment: stampOf({ from: "Mika", to: "Aron", cad: 10 }) });
  assert.deepEqual([r.ok, r.error, r.message], [false, "overpaid", "That is more than Mika owes now (C$0.00)"]);
});

// ---- #177: a removed stamp put back gets the same check ----

// A stamp, removed: { call, logId } with the removal's Log row id.
async function removed(call, pay = stampOf()) {
  assert.equal((await call("addPayment", { payment: pay })).ok, true);
  const r = await call("removePayment", { id: pay.id });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.data.logId;
}
const isRemoved = (call, id) => P.paymentFromRow(call.fake.tables.Settlements.find((x) => x.id === id)).removed;

test("#177 backend: the undo of a removal, over the limit (the debt paid another way meanwhile), is refused with the new stamp's words; the stamp stays removed", async () => {
  const call = client(OWES);
  const logId = await removed(call);
  call.at("2037-12-12T05:40:00.000Z");
  assert.equal((await call("addPayment", { payment: stampOf({ id: "pay0000002" }) }, { actor: "Aron" })).ok, true, "paid another way");
  const log = call.fake.tables.Log.length;
  const rev = (await call("rev")).rev;
  const r = await call("undo", { logId });
  assert.deepEqual([r.ok, r.error, r.message], [false, "overpaid", "Aron already stamped this at 14:40"]);
  assert.deepEqual(r.detail, { by: "Aron", at: "2037-12-12T05:40:00.000Z" });
  assert.equal(r.rev, rev, "rev does not move");
  assert.equal(isRemoved(call, "pay0000001"), true, "the stamp stays removed");
  assert.equal(call.fake.tables.Log.length, log, "nothing logged");
  // A day later the other stamp no longer explains it: what is owed now.
  call.at("2037-12-13T06:00:00.000Z");
  const later = await call("undo", { logId });
  assert.deepEqual([later.ok, later.error, later.message], [false, "overpaid", "That is more than Aron owes now (C$0.00)"]);
  assert.equal(isRemoved(call, "pay0000001"), true);
});

test("#177 backend: restorePayment over the limit is refused the same way; nothing written", async () => {
  const call = client(OWES);
  await removed(call);
  call.at("2037-12-12T05:30:30.000Z");
  assert.equal((await call("addPayment", { payment: stampOf({ id: "pay0000002", cad: 60 }) })).ok, true, "C$60 of it paid another way");
  const r = await call("restorePayment", { id: "pay0000001" });
  assert.deepEqual([r.ok, r.error, r.message], [false, "overpaid", "Mika already stamped this at 14:30"], "that stamp explains the excess (C$60)");
  assert.equal(isRemoved(call, "pay0000001"), true);
  call.at("2037-12-13T06:00:00.000Z");
  const later = await call("restorePayment", { id: "pay0000001" });
  assert.deepEqual([later.ok, later.error, later.message], [false, "overpaid", "That is more than Aron owes now (C$40.00)"]);
  assert.equal(isRemoved(call, "pay0000001"), true);
});

test("#177 backend: a put-back within the limit works as before (nothing else paid; or within C$1.00 of what is owed)", async () => {
  const call = client(OWES);
  const logId = await removed(call);
  const r = await call("undo", { logId });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.payment.removed, false);
  assert.equal(isRemoved(call, "pay0000001"), false);
  // Removed again; C$0.50 paid another way leaves C$99.50, and C$100.00 back is within C$1.00 of it.
  const again = await call("removePayment", { id: "pay0000001" });
  assert.equal(again.ok, true);
  assert.equal((await call("addPayment", { payment: stampOf({ id: "pay0000002", cad: 0.5 }) })).ok, true);
  assert.equal((await call("restorePayment", { id: "pay0000001" })).ok, true);
  assert.equal(isRemoved(call, "pay0000001"), false);
});

test("#177 backend: the undo of the undo of a stamp puts it back, and is checked the same way", async () => {
  const call = client(OWES);
  const first = await call("addPayment", { payment: stampOf() });
  const undone = await call("undo", { logId: first.data.logId });
  assert.equal(undone.ok, true);
  assert.equal(isRemoved(call, "pay0000001"), true);
  assert.equal((await call("addPayment", { payment: stampOf({ id: "pay0000002" }) })).ok, true, "paid another way");
  const back = await call("undo", { logId: undone.data.logId });
  assert.deepEqual([back.ok, back.error], [false, "overpaid"]);
  assert.equal(isRemoved(call, "pay0000001"), true);
});

test("#177 fix round 1, Simplify off and on: a put-back with no stamp by the payer since the removal goes through, even after the owner changes the plan", async () => {
  // Simplify off: Mika → Aron C$10 directly is the plan; removed and put back, it is taken.
  const call = client({ expenses: CHAIN, people: { Mika: { simplify: false } } });
  const pay = stampOf({ from: "Mika", to: "Aron", cad: 10 });
  const logId = await removed(call, pay);
  assert.equal((await call("undo", { logId })).ok, true, "Simplify off: taken");
  // Removed again by mistake, and the owner turns Simplify on: Mika owes nothing in that plan, yet
  // nothing was paid since the removal, so the put-back only reverses the mistake and is taken.
  assert.equal((await call("removePayment", { id: pay.id })).ok, true);
  const on = await call.fake({ key: call.fake.personKey("Mika"), action: "setPerson", args: { name: "Mika", patch: { simplify: true } } });
  assert.equal(on.ok, true, JSON.stringify(on));
  assert.equal((await call("restorePayment", { id: pay.id })).ok, true, "a plan change alone never refuses a put-back");
  assert.equal(isRemoved(call, pay.id), false);
});

test("#177 fix round 1, Simplify on: a removal, then a new stamp by the same payer, then a put-back over the limit: refused", async () => {
  const call = client(OWES);
  const logId = await removed(call);
  call.at("2037-12-12T05:45:00.000Z");
  assert.equal((await call("addPayment", { payment: stampOf({ id: "pay0000002" }) }, { actor: "Aron" })).ok, true);
  const r = await call("undo", { logId });
  assert.deepEqual([r.ok, r.error, r.message], [false, "overpaid", "Aron already stamped this at 14:45"]);
  assert.equal(isRemoved(call, "pay0000001"), true);
});

test("#177 fix round 1 (review I1): a mistaken removal after the receipt was corrected (200 → 190) is put back by Undo", async () => {
  const call = client(OWES);
  assert.equal((await call("addPayment", { payment: stampOf() })).ok, true, "Aron pays the C$100 he owes");
  call.at("2037-12-12T05:35:00.000Z");
  const fix = await call("updateExpense", { id: "exp0000d01", patch: { amount: 190 } });
  assert.equal(fix.ok, true, JSON.stringify(fix));
  call.at("2037-12-12T05:40:00.000Z");
  const rm = await call("removePayment", { id: "pay0000001" });
  assert.equal(rm.ok, true);
  call.at("2037-12-12T05:41:00.000Z");
  const r = await call("undo", { logId: rm.data.logId });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(isRemoved(call, "pay0000001"), false, "the real C$100 payment is back on the ledger");
});

test("#177 fix round 1 (review I1): a later expense the other way, or a third person's under Simplify, never blocks putting a mistaken removal back", async () => {
  const later = client(OWES);
  assert.equal((await later("addPayment", { payment: stampOf() })).ok, true);
  later.at("2037-12-12T05:35:00.000Z");
  assert.equal((await later("addExpense", { expense: { id: "exp0000d02", day: "2037-12-11", title: "Dinner", amount: 120, currency: "CAD", paidBy: "Aron", split: ["Mika", "Aron"] } })).ok, true);
  const logA = (await later("removePayment", { id: "pay0000001" })).data.logId;
  assert.equal((await later("undo", { logId: logA })).ok, true, "later expense the other way");
  const third = client(OWES);
  assert.equal((await third("addPayment", { payment: stampOf() })).ok, true);
  third.at("2037-12-12T05:35:00.000Z");
  assert.equal((await third("addExpense", { expense: { id: "exp0000d03", day: "2037-12-11", title: "Ferry", amount: 300, currency: "CAD", paidBy: "Tess", split: ["Mika", "Tess"] } })).ok, true);
  assert.equal((await third("removePayment", { id: "pay0000001" })).ok, true);
  assert.equal((await third("restorePayment", { id: "pay0000001" })).ok, true, "a third person's expense under Simplify");
});

test("#177 fix round 1: a stamp since the removal by someone else as payer does not count; by the same payer to another person does", async () => {
  // Aron owes Mika C$100; Tess paid C$40 for Mika alone, so Mika owes Tess C$40.
  const seed = { expenses: [...OWES.expenses, { id: "exp0000d04", day: "2037-12-10", title: "Taxi", amount: 40, currency: "CAD", paidBy: "Tess", split: ["Mika"] }] };
  const other = client(seed);
  const logId = await removed(other, stampOf({ cad: 60 }));
  other.at("2037-12-12T05:45:00.000Z");
  assert.equal((await other("updateExpense", { id: "exp0000d01", patch: { amount: 100 } })).ok, true, "the Lodge corrected: now Aron owes C$50");
  assert.equal((await other("addPayment", { payment: stampOf({ id: "pay0000003", from: "Mika", to: "Tess", cad: 0.5 }) })).ok, true, "someone else pays");
  assert.equal((await other("undo", { logId })).ok, true, "no stamp by Aron since: taken, though C$60 is over what the sums leave room for now");
  // Removed again; then Aron stamps C$0.50 to Tess (within the slack): a stamp by the same payer, so the put-back is judged.
  other.at("2037-12-12T05:50:00.000Z");
  assert.equal((await other("removePayment", { id: "pay0000001" })).ok, true);
  other.at("2037-12-12T05:55:00.000Z");
  assert.equal((await other("addPayment", { payment: stampOf({ id: "pay0000004", from: "Aron", to: "Tess", cad: 0.5 }) })).ok, true);
  const r = await other("restorePayment", { id: "pay0000001" });
  assert.deepEqual([r.ok, r.error], [false, "overpaid"]);
  assert.equal(isRemoved(other, "pay0000001"), true);
});

// Fix round 2 (re-check R1): a stamp put back since the removal keeps its old stamped_at, yet it is
// a payment that was not live when this stamp was removed. Each case would end with two live C$100
// stamps for the C$100 Aron owes.
const liveOf = (call) => call.fake.tables.Settlements.map(P.paymentFromRow).filter((p) => !p.removed).map((p) => p.id);

test("#177 fix round 2 (R1): stamp A, remove A, stamp B, remove B, put A back, put B back (History's Undo): B is refused", async () => {
  const call = client(OWES);
  const rmA = await removed(call);
  call.at("2037-12-12T05:35:00.000Z");
  assert.equal((await call("addPayment", { payment: stampOf({ id: "pay0000002" }) }, { actor: "Aron" })).ok, true);
  call.at("2037-12-12T05:36:00.000Z");
  const rmB = await call("removePayment", { id: "pay0000002" });
  call.at("2037-12-12T05:37:00.000Z");
  assert.equal((await call("undo", { logId: rmA })).ok, true, "A back: B is removed, nothing paid since A's removal");
  call.at("2037-12-12T05:38:00.000Z");
  const b = await call("undo", { logId: rmB.data.logId });
  assert.deepEqual([b.ok, b.error], [false, "overpaid"], "A was put back since B's removal");
  assert.deepEqual(liveOf(call), ["pay0000001"], "one live C$100 stamp");
});

test("#177 fix round 2 (R1): redo: stamp A, remove A, stamp B, undo B's stamp, put A back, redo B: refused", async () => {
  const call = client(OWES);
  const rmA = await removed(call);
  call.at("2037-12-12T05:35:00.000Z");
  const sB = await call("addPayment", { payment: stampOf({ id: "pay0000002" }) }, { actor: "Aron" });
  assert.equal(sB.ok, true);
  call.at("2037-12-12T05:36:00.000Z");
  const uB = await call("undo", { logId: sB.data.logId });
  assert.equal(uB.ok, true);
  call.at("2037-12-12T05:37:00.000Z");
  assert.equal((await call("undo", { logId: rmA })).ok, true, "A back");
  call.at("2037-12-12T05:38:00.000Z");
  const redo = await call("undo", { logId: uB.data.logId });
  assert.deepEqual([redo.ok, redo.error], [false, "overpaid"]);
  assert.deepEqual(liveOf(call), ["pay0000001"]);
});

test("#177 fix round 2 (R1): the same chain by restorePayment: B is refused", async () => {
  const call = client(OWES);
  await removed(call);
  call.at("2037-12-12T05:35:00.000Z");
  assert.equal((await call("addPayment", { payment: stampOf({ id: "pay0000002" }) }, { actor: "Aron" })).ok, true);
  call.at("2037-12-12T05:36:00.000Z");
  assert.equal((await call("removePayment", { id: "pay0000002" })).ok, true);
  call.at("2037-12-12T05:37:00.000Z");
  assert.equal((await call("restorePayment", { id: "pay0000001" })).ok, true, "A back");
  call.at("2037-12-12T05:38:00.000Z");
  const b = await call("restorePayment", { id: "pay0000002" });
  assert.deepEqual([b.ok, b.error], [false, "overpaid"]);
  assert.deepEqual(liveOf(call), ["pay0000001"]);
});

test("#177 fix round 2: a stamp that was live when this one was removed, and still is, does not count; nor one stamped and removed before", async () => {
  // Aron owes Mika C$100: he stamps C$40 (A) and C$60 (B); A is removed by mistake, then put back.
  const call = client(OWES);
  assert.equal((await call("addPayment", { payment: stampOf({ cad: 40 }) })).ok, true);
  assert.equal((await call("addPayment", { payment: stampOf({ id: "pay0000002", cad: 60 }) })).ok, true);
  call.at("2037-12-12T05:40:00.000Z");
  const rmA = await call("removePayment", { id: "pay0000001" });
  call.at("2037-12-12T05:41:00.000Z");
  assert.equal((await call("updateExpense", { id: "exp0000d01", patch: { amount: 190 } })).ok, true, "the sums move: Aron owes C$95, C$60 paid");
  call.at("2037-12-12T05:42:00.000Z");
  assert.equal((await call("undo", { logId: rmA.data.logId })).ok, true, "B was live at A's removal: A only reverses the mistake");
});

// ---- #165: one Simplify for the whole trip, the owner's ----

test("#165 backend: a Simplify patch from anyone but the owner is refused; nothing written, rev unmoved", async () => {
  const fake = createFakeBackend({});
  // Each on their own link; the shared key is refused whatever actor it names (review M5).
  const as = (actor, args) => fake({ key: fake.personKey(actor), action: "setPerson", args });
  const rev = (await fake({ key: KEY, actor: "Mika", action: "rev", args: {} })).rev;
  const shared = (actor, args) => fake({ key: KEY, actor, action: "setPerson", args });
  for (const [send, actor, name] of [[as, "Aron", "Aron"], [as, "Tess", "Tess"], [as, "Aron", "Mika"], [shared, "Mika", "Mika"]]) {
    const r = await send(actor, { name, patch: { simplify: false } });
    // Another person's row on a person's own key is the older refusal, "only your own settings".
    const words = actor !== name && send === as ? "You can only change your own settings." : "Only Mika can change this";
    assert.deepEqual([r.ok, r.error, r.message], [false, "bad_input", words], actor + " on " + name);
    assert.equal(r.rev, rev);
  }
  assert.deepEqual(fake.tables.People.map((p) => p.simplify), [true, true, true], "nothing written");
  const own = await as("Mika", { name: "Mika", patch: { simplify: false } });
  assert.equal(own.ok, true);
  assert.equal(fake.tables.People[0].simplify, false);
});

test("#165 backend: an old non-owner value stays in the Sheet, unread by a load's people as before", async () => {
  const fake = createFakeBackend({});
  fake.tables.People.find((p) => p.name === "Tess").simplify = false;
  const load = await fake({ key: KEY, actor: "Mika", action: "load", args: {} });
  assert.equal(load.data.people.find((p) => p.name === "Tess").simplify, false, "kept, not cleared");
});
