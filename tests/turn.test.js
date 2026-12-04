import test from "node:test";
import assert from "node:assert/strict";
import { paidMost, shareCard, lineNames, reasonText, GAP_CENTS } from "../js/turn.js";
import { balances } from "../js/money.js";
import { dollars } from "../js/format.js";

const P = ["Mika", "Aron", "Tess"];
const E = (o) => ({ id: "e", day: "pre", title: "x", currency: "CAD", rate: 111, split: P, deleted: false, ...o });
const pay = (from, to, cad, removed = false) => ({ id: "p", from, to, cad, removed });

test("no lines yet: hidden, even with payments", () => {
  assert.equal(paidMost(P, [], []), null);
  assert.equal(paidMost(P, [E({ amount: 900, paidBy: "Mika", deleted: true })], [pay("Aron", "Mika", 50)]), null);
});

test("names whoever is furthest ahead of their share, same figure as balances()", () => {
  const ex = [E({ amount: 300, paidBy: "Mika" }), E({ amount: 60, paidBy: "Aron" })];
  const r = paidMost(P, ex, []);
  assert.deepEqual(r.names, ["Mika"]);
  assert.deepEqual(r.rows.map((x) => x.name), ["Mika", "Aron", "Tess"]);
  const bal = balances(P, ex, []);
  for (const row of r.rows) assert.equal(row.ahead, bal[row.name]);
  assert.deepEqual(r.rows[0], { name: "Mika", paid: 30000, share: 12000, sent: 0, received: 0, put: 30000, ahead: 18000, sentTo: [], backFrom: [] });
});

test("exactly C$40.00 from even is within: hidden; one cent more shows", () => {
  // Mika pays C$120 for all three: Mika +C$80, the others -C$40 each.
  assert.equal(GAP_CENTS, 4000);
  // Mika +C$40.00, Aron -C$40.00, Tess even.
  const at = [E({ amount: 80, paidBy: "Mika", split: ["Mika", "Aron"] })];
  assert.equal(paidMost(P, at, []), null);
  const over = [E({ amount: 80.02, paidBy: "Mika", split: ["Mika", "Aron"] })];
  assert.deepEqual(paidMost(P, over, []).names, ["Mika"]);
});

test("someone behind by more than C$40 shows the line even when nobody is that far ahead", () => {
  // Aron -C$59.99, Mika +C$30.00, Tess +C$29.99.
  const ex = [E({ amount: 30, paidBy: "Mika", split: ["Aron"] }), E({ amount: 29.99, paidBy: "Tess", split: ["Aron"] })];
  const r = paidMost(P, ex, []);
  assert.ok(r);
  assert.deepEqual(r.names, ["Mika"]);
});

test("a tie names both, in the trip's order", () => {
  const ex = [E({ amount: 60, paidBy: "Tess", split: ["Aron"] }), E({ amount: 60, paidBy: "Mika", split: ["Aron"] })];
  const r = paidMost(P, ex, []);
  assert.deepEqual(r.names, ["Mika", "Tess"]);
  assert.deepEqual(r.rows.map((x) => x.name), ["Mika", "Tess", "Aron"]);
});

test("one person: always even, so hidden", () => {
  assert.equal(paidMost(["Mika"], [E({ amount: 500, paidBy: "Mika", split: ["Mika"] })], []), null);
});

test("payments between people count: sent adds, received takes away", () => {
  const ex = [E({ amount: 300, paidBy: "Mika" })]; // Mika +200, Aron -100, Tess -100
  const r = paidMost(P, ex, [pay("Aron", "Mika", 100), pay("Tess", "Mika", 50), pay("Tess", "Mika", 999, true)]);
  const by = Object.fromEntries(r.rows.map((x) => [x.name, x]));
  assert.equal(by.Mika.put, 30000 - 15000);
  assert.equal(by.Mika.ahead, 5000);
  assert.equal(by.Aron.ahead, 0);
  assert.equal(by.Tess.ahead, -5000);
  assert.deepEqual(by.Mika.backFrom, ["Aron", "Tess"]);
  // Everyone now within C$40.00 of even: hidden.
  assert.equal(paidMost(P, ex, [pay("Aron", "Mika", 100), pay("Tess", "Mika", 60)]), null);
  // Payments alone can make someone the one furthest ahead.
  const r2 = paidMost(P, [E({ amount: 30, paidBy: "Mika" })], [pay("Tess", "Aron", 100)]);
  assert.deepEqual(r2.names, ["Tess"]);
  assert.deepEqual(r2.rows[0].sentTo, ["Aron"]);
  assert.deepEqual(r2.rows.find((x) => x.name === "Aron").backFrom, ["Tess"]);
});

test("the line says you for the viewer", () => {
  const r = { names: ["Mika", "Tess"], rows: [] };
  assert.deepEqual(lineNames(r, "Mika"), ["you", "Tess"]);
  assert.deepEqual(lineNames(null, "Mika"), []);
});

test("the reasoning's words", () => {
  const row = (o) => ({ name: "Aron", paid: 21200, share: 64000, sent: 0, received: 0, put: 21200, ahead: 0, sentTo: [], backFrom: [], ...o });
  assert.deepEqual(reasonText(row(), "Mika", true, dollars), { head: "Aron has paid C$212.00 of a C$640.00 share", sub: "" });
  assert.deepEqual(reasonText(row({ name: "Mika" }), "Mika", true, dollars), { head: "You have paid C$212.00 of a C$640.00 share", sub: "" });
  assert.deepEqual(
    reasonText(row({ name: "Tess", paid: 56800, sent: 7200, put: 64000, sentTo: ["Mika"] }), "Mika", false, dollars),
    { head: "Tess: C$640.00 of C$640.00", sub: "C$568.00 for the group, C$72.00 sent to you" },
  );
  assert.deepEqual(
    reasonText(row({ name: "Mika", paid: 114000, received: 7200, put: 106800, backFrom: ["Tess"] }), "Mika", false, dollars),
    { head: "You: C$1,068.00 of C$640.00", sub: "C$1,140.00 for the group, C$72.00 back from Tess" },
  );
  assert.equal(reasonText(row({ sent: 500, sentTo: ["Mika", "Tess"] }), "Mika", false, dollars).sub, "C$212.00 for the group, C$5.00 sent");
});

test("the share card: tenths of a share, a half box, and +n past ten", () => {
  assert.deepEqual(shareCard(21200, 64000), { full: 3, half: 1, more: 0 });
  assert.deepEqual(shareCard(64000, 64000), { full: 10, half: 0, more: 0 });
  assert.deepEqual(shareCard(106800, 64000), { full: 10, half: 0, more: 7 });
  assert.deepEqual(shareCard(-500, 64000), { full: 0, half: 0, more: 0 });
  assert.equal(shareCard(100, 0), null);
});
