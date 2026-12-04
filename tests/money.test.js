import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../js/money.js";

const P = ["Mika", "Aron", "Tess"];
const E = (o) => ({ id: "e", day: "pre", title: "x", currency: "JPY", rate: 111, split: P, deleted: false, ...o });
const pay = (from, to, cad, removed = false) => ({ id: "p", from, to, cad, removed });

test("yen converts at the stored rate, dollars are exact", () => {
  assert.equal(M.cadCents(E({ amount: 1000 })), 901);
  assert.equal(M.cadCents(E({ amount: 130, currency: "CAD", rate: 999 })), 13000);
  assert.equal(M.jpyOf(E({ amount: 130, currency: "CAD", rate: 111 })), 14430);
  assert.equal(M.jpyOf(E({ amount: 1000 })), 1000);
});

test("equal shares always sum to the whole", () => {
  assert.deepEqual(M.shares(901, P), { Mika: 301, Aron: 300, Tess: 300 });
  assert.deepEqual(M.shares(86486, P), { Mika: 28829, Aron: 28829, Tess: 28828 });
  assert.deepEqual(M.shares(1001, ["Aron", "Mika"]), { Aron: 501, Mika: 500 });
});

test("parts and exact amounts always sum to the whole", () => {
  assert.deepEqual(M.sharesWeighted(1000, P, [2, 3, 3]), { Mika: 250, Aron: 375, Tess: 375 });
  assert.deepEqual(M.sharesWeighted(1001, P, [2, 3, 3]), { Mika: 250, Aron: 376, Tess: 375 });
  assert.deepEqual(M.sharesWeighted(100, ["Mika", "Aron"], [1, 2]), { Mika: 33, Aron: 67 });
  assert.deepEqual(M.expenseShares(E({ amount: 80, currency: "CAD", splitMode: "parts", splitVals: [2, 3, 3] })), { Mika: 2000, Aron: 3000, Tess: 3000 });
  assert.deepEqual(M.expenseShares(E({ amount: 100, currency: "CAD", splitMode: "exact", splitVals: [50, 30, 20] })), { Mika: 5000, Aron: 3000, Tess: 2000 });
  assert.deepEqual(M.expenseShares(E({ amount: 10000, splitMode: "exact", splitVals: [5000, 3000, 2000] })), { Mika: 4504, Aron: 2703, Tess: 1802 });
  assert.deepEqual(M.expenseShares(E({ amount: 1000 })), { Mika: 301, Aron: 300, Tess: 300 });
});

test("one fronted expense: two transfers that sum to the balance", () => {
  const bal = M.balances(P, [E({ amount: 96000, paidBy: "Mika" })], []);
  assert.deepEqual(bal, { Mika: 57657, Aron: -28829, Tess: -28828 });
  assert.deepEqual(M.transfers(bal), [
    { from: "Aron", to: "Mika", cents: 28829 },
    { from: "Tess", to: "Mika", cents: 28828 },
  ]);
});

test("payer outside the split, deleted expenses, removed payments, uneven parts", () => {
  const ex = [
    E({ amount: 300, currency: "CAD", paidBy: "Aron", split: ["Mika", "Tess"] }),
    E({ amount: 999, currency: "CAD", paidBy: "Mika", deleted: true }),
  ];
  assert.deepEqual(M.balances(P, ex, [pay("Mika", "Aron", 50, true)]), { Mika: -15000, Aron: 30000, Tess: -15000 });
  const parts = [E({ amount: 80, currency: "CAD", paidBy: "Mika", splitMode: "parts", splitVals: [2, 3, 3] })];
  assert.deepEqual(M.balances(P, parts, []), { Mika: 6000, Aron: -3000, Tess: -3000 });
});

test("a recorded payment reduces the debt; an overpayment flips it", () => {
  const ex = [E({ amount: 96000, paidBy: "Mika" })];
  assert.equal(M.balances(P, ex, [pay("Aron", "Mika", 100)]).Aron, -18829);
  const over = M.balances(P, ex, [pay("Aron", "Mika", 300)]);
  assert.deepEqual(M.transfers(over), [
    { from: "Tess", to: "Mika", cents: 27657 },
    { from: "Tess", to: "Aron", cents: 1171 },
  ]);
});

// Mika owes Aron C$10, Aron owes Tess C$10.
const chain = [
  E({ amount: 20, currency: "CAD", paidBy: "Aron", split: ["Mika", "Aron"] }),
  E({ amount: 20, currency: "CAD", paidBy: "Tess", split: ["Aron", "Tess"] }),
];

test("Simplify on routes one payment; off lists each direct debt", () => {
  assert.deepEqual(M.owedList(P, chain, [], true), [{ from: "Mika", to: "Tess", cents: 1000 }]);
  assert.deepEqual(M.owedList(P, chain, [], false), [
    { from: "Mika", to: "Aron", cents: 1000 },
    { from: "Aron", to: "Tess", cents: 1000 },
  ]);
});

test("a payment made under either setting settles both readings", () => {
  const routed = [pay("Mika", "Tess", 10)];
  assert.deepEqual(M.owedList(P, chain, routed, true), []);
  assert.deepEqual(M.owedList(P, chain, routed, false), []);
  const part = [pay("Mika", "Tess", 4)];
  assert.deepEqual(M.owedList(P, chain, part, true), [{ from: "Mika", to: "Tess", cents: 600 }]);
  assert.deepEqual(M.owedList(P, chain, part, false), [
    { from: "Mika", to: "Aron", cents: 600 },
    { from: "Aron", to: "Tess", cents: 600 },
  ]);
  const directPaid = [pay("Mika", "Aron", 10)];
  assert.deepEqual(M.owedList(P, chain, directPaid, true), [{ from: "Aron", to: "Tess", cents: 1000 }]);
  assert.deepEqual(M.owedList(P, chain, directPaid, false), [{ from: "Aron", to: "Tess", cents: 1000 }]);
});

test("standing names the other person only when there is exactly one", () => {
  const bal = { Mika: 57657, Aron: -28829, Tess: -28828 };
  const t = M.transfers(bal);
  assert.deepEqual(M.standing("Mika", t, bal), { kind: "owed", who: null, cents: 57657 });
  assert.deepEqual(M.standing("Aron", t, bal), { kind: "owe", who: "Mika", cents: 28829 });
  assert.deepEqual(M.standing("Mika", [], { Mika: 0, Aron: 0, Tess: 0 }), { kind: "square", who: null, cents: 0 });
  const ex = [chain[0], E({ amount: 20, currency: "CAD", paidBy: "Mika", split: ["Mika", "Tess"] })];
  assert.deepEqual(M.standing("Mika", M.direct(P, ex, []), M.balances(P, ex, [])), { kind: "even", who: null, cents: 0 });
});

test("the working adds up, and a routed payment names who it goes through", () => {
  const part = [pay("Mika", "Tess", 4)];
  const w = M.working("Mika", chain, part);
  assert.deepEqual(w, { paid: 0, share: 1000, sent: 400, received: 0 });
  assert.equal(w.paid - w.share + w.sent - w.received, M.balances(P, chain, part).Mika);
  const d = M.direct(P, chain, []);
  assert.equal(M.routedVia({ from: "Mika", to: "Tess", cents: 1000 }, d, P), "Aron");
  assert.equal(M.routedVia({ from: "Mika", to: "Aron", cents: 1000 }, d, P), null);
});

// ---- Extra pins for Review Focus 4 and 5 (deterministic) ----
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const netOf = (list, people) => {
  const n = Object.fromEntries(people.map((p) => [p, 0]));
  for (const t of list) { n[t.from] -= t.cents; n[t.to] += t.cents; }
  return n;
};

test("shares and weighted shares always sum to the total and are never negative", () => {
  for (const total of [1, 2, 3, 100, 1001, 86486]) {
    for (const names of [P, ["Mika", "Aron"], ["Mika"]]) {
      const s = M.shares(total, names);
      assert.equal(sum(s), total);
      assert.ok(Object.values(s).every((v) => v >= 0));
    }
    for (const w of [[1, 1, 1], [1, 2, 0], [7, 3, 5], [2, 3, 3], [1, 1000, 1]]) {
      const s = M.sharesWeighted(total, P, w);
      assert.equal(sum(s), total, `total ${total} weights ${w}`);
      assert.ok(Object.values(s).every((v) => v >= 0), `total ${total} weights ${w}`);
    }
    const two = M.sharesWeighted(total, ["Mika", "Aron"], [1, 2]);
    assert.equal(sum(two), total);
    assert.ok(Object.values(two).every((v) => v >= 0));
  }
});

test("transfers always move exactly each person's balance", () => {
  const sets = [
    { Mika: 57657, Aron: -28829, Tess: -28828 },
    { Mika: 27657, Aron: 1171, Tess: -28828 },
    { Mika: -1, Aron: 1, Tess: 0 },
    { Mika: 5, Aron: 5, Tess: -10 },
    { Mika: 0, Aron: 0, Tess: 0 },
  ];
  for (const bal of sets) {
    const t = M.transfers(bal);
    assert.deepEqual(netOf(t, P), bal);
    assert.ok(t.length <= P.length - 1);
    assert.ok(t.every((x) => x.cents > 0));
  }
  assert.deepEqual(M.transfers({ Mika: 0, Aron: 0, Tess: 0 }), []);
});

test("both Simplify readings move the same money, and are empty together exactly when square", () => {
  const cases = [
    { ex: [E({ amount: 96000, paidBy: "Mika" })], pays: [] },
    { ex: [E({ amount: 1000, paidBy: "Aron" }), E({ amount: 777, paidBy: "Tess", split: ["Mika", "Tess"] })], pays: [pay("Mika", "Aron", 3.33)] },
    { ex: chain, pays: [pay("Mika", "Tess", 10)] },
    { ex: chain, pays: [pay("Mika", "Aron", 10), pay("Aron", "Tess", 10)] },
    { ex: [E({ amount: 100, currency: "CAD", paidBy: "Mika", splitMode: "parts", splitVals: [1, 1, 1] }),
           E({ amount: 55.55, currency: "CAD", paidBy: "Tess", splitMode: "exact", splitVals: [10, 20.55, 25] })],
      pays: [pay("Aron", "Mika", 12.34), pay("Tess", "Aron", 5, true)] },
    { ex: [E({ amount: 20, currency: "CAD", paidBy: "Mika", split: ["Mika", "Aron"] }),
           E({ amount: 20, currency: "CAD", paidBy: "Aron", split: ["Aron", "Tess"] }),
           E({ amount: 20, currency: "CAD", paidBy: "Tess", split: ["Tess", "Mika"] })], pays: [] },
    { ex: [], pays: [] },
  ];
  for (const { ex, pays } of cases) {
    const bal = M.balances(P, ex, pays);
    const d = M.direct(P, ex, pays);
    const t = M.transfers(bal);
    assert.deepEqual(netOf(d, P), bal);
    assert.deepEqual(netOf(t, P), bal);
    assert.ok(d.every((x) => x.cents > 0));
    const square = Object.values(bal).every((v) => v === 0);
    assert.equal(d.length === 0, square);
    assert.equal(t.length === 0, square);
  }
});
