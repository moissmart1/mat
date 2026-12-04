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

test("#164 payRoom: the smaller of what the payer owes and the receiver is owed", () => {
  assert.equal(P.payRoom(BAL, 0, "Aron", "Mika"), 10000);
  assert.equal(P.payRoom({ Mika: 4000, Aron: -10000, Tess: 6000 }, 0, "Aron", "Mika"), 4000);
  assert.equal(P.payRoom(BAL, 0, "Tess", "Mika"), 0, "a payer who owes nothing");
  assert.equal(P.payRoom(BAL, 0, "Aron", "Tess"), 0, "a receiver who is owed nothing");
});

test("#164 payRoom: what the payer owes the receiver directly, when more (Simplify off)", () => {
  // Mika owes Aron C$10, Aron owes Tess C$10: overall Aron is even, yet the
  // direct reading has Mika pay Aron C$10.
  assert.equal(P.payRoom({ Mika: -1000, Aron: 0, Tess: 1000 }, 1000, "Mika", "Aron"), 1000);
  assert.equal(P.payRoom({ Mika: -1000, Aron: 0, Tess: 1000 }, 0, "Mika", "Aron"), 0);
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
  assert.deepEqual(P.overpayRefusal(p, recent, 0), { message: "Mika already stamped this at 14:30", detail: { by: "Mika", at: "2037-12-12T05:30:00.000Z" } });
  assert.deepEqual(P.overpayRefusal(p, null, 1234), { message: "That is more than Aron owes now (C$12.34)", detail: { who: "Aron", owes: 1234 } });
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

test("#164 backend: with Simplify off, a direct payment between two people is taken though the payer is even overall", async () => {
  const line = (o) => ({ day: "2037-12-11", currency: "CAD", rate: 111, splitMode: "equal", splitVals: [], note: "", kind: "", ...o });
  const call = client({ expenses: [
    line({ id: "chainexp001", title: "Izakaya", amount: 20, paidBy: "Aron", split: ["Mika", "Aron"] }),
    line({ id: "chainexp002", title: "Karaoke", amount: 20, paidBy: "Tess", split: ["Aron", "Tess"] }),
  ] });
  assert.equal((await call("addPayment", { payment: stampOf({ from: "Mika", to: "Aron", cad: 10 }) })).ok, true, "Mika → Aron C$10 directly");
  const twice = await call("addPayment", { payment: stampOf({ id: "pay0000002", from: "Mika", to: "Aron", cad: 10 }) });
  assert.equal(twice.error, "overpaid", "but not twice");
});

// ---- #165: one Simplify for the whole trip, the owner's ----

test("#165 backend: a Simplify patch from anyone but the owner is refused; nothing written, rev unmoved", async () => {
  const fake = createFakeBackend({});
  const as = (actor, args) => fake({ key: KEY, actor, action: "setPerson", args });
  const rev = (await fake({ key: KEY, actor: "Mika", action: "rev", args: {} })).rev;
  for (const [actor, name] of [["Aron", "Aron"], ["Tess", "Tess"], ["Aron", "Mika"]]) {
    const r = await as(actor, { name, patch: { simplify: false } });
    assert.deepEqual([r.ok, r.error, r.message], [false, "bad_input", "Only Mika can change this"], actor + " on " + name);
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
