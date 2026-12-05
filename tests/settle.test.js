// Settling up (Dec 4): the payer a receipt opens with and the ring-up note's
// words (#163).

import test from "node:test";
import assert from "node:assert/strict";
import { openPayer } from "../js/views/register.js";
import { changeText, ringWords } from "../js/format.js";

const NAMES = ["Mika", "Aron", "Tess"];

// ---- #163: a new receipt starts with this phone's own person as payer ----

test("#163 openPayer: nothing typed opens on this phone's person, whoever was picked before", () => {
  assert.equal(openPayer({ amt: "", payer: "Aron" }, "Mika", NAMES), "Mika");
  assert.equal(openPayer({ amt: "", payer: "Mika" }, "Mika", NAMES), "Mika");
  assert.equal(openPayer({ amt: "", payer: "" }, "Tess", NAMES), "Tess");
});

test("#163 openPayer: a half-typed entry keeps its payer while that person is on the trip", () => {
  assert.equal(openPayer({ amt: "12", payer: "Aron" }, "Mika", NAMES), "Aron");
  assert.equal(openPayer({ amt: "12", payer: "Gone" }, "Mika", NAMES), "Mika");
  assert.equal(openPayer(null, "Mika", NAMES), "Mika");
  // A title typed with no amount is half typed too (review M7).
  assert.equal(openPayer({ amt: "", payer: "Aron" }, "Mika", NAMES, "Gift"), "Aron");
  assert.equal(openPayer({ amt: "", payer: "Aron" }, "Mika", NAMES, "   "), "Mika");
});

test("#163 ringWords: nothing when this phone's person paid for everyone", () => {
  assert.equal(ringWords({ paidBy: "Mika", split: NAMES, splitMode: "equal" }, "Mika", NAMES), "");
  assert.equal(ringWords({ paidBy: "Mika", split: ["Tess", "Aron", "Mika"], splitMode: "parts" }, "Mika", NAMES), "");
});

test("#163 ringWords: another payer, a partial split, both: the words line's words without its 'not' part", () => {
  assert.equal(ringWords({ paidBy: "Aron", split: NAMES, splitMode: "equal" }, "Mika", NAMES), "Aron paid · split Mika, Aron, Tess");
  assert.equal(ringWords({ paidBy: "Mika", split: ["Mika", "Tess"], splitMode: "equal" }, "Mika", NAMES), "Mika paid · split Mika, Tess");
  assert.equal(ringWords({ paidBy: "Aron", split: ["Mika"], splitMode: "equal" }, "Mika", NAMES), "Aron paid · for Mika only");
  assert.equal(ringWords({ paidBy: "Aron", split: ["Aron", "Tess"], splitMode: "exact" }, "Mika", NAMES), "Aron paid · split unevenly: Aron, Tess");
});

test("#163 changeText: the ring-up note says the payer and split only when they are not the usual", () => {
  const gift = { title: "Gift", amount: 3300, currency: "JPY", paidBy: "Aron", split: ["Mika"], splitMode: "equal" };
  const who = { me: "Mika", names: NAMES };
  assert.equal(changeText({ action: "add", kind: "expense", item: gift }, who), "Rang up Gift ¥3,300 · Aron paid · for Mika only.");
  const own = { ...gift, paidBy: "Mika", split: NAMES };
  assert.equal(changeText({ action: "add", kind: "expense", item: own }, who), "Rang up Gift ¥3,300.");
  // Without the people (an older caller): the plain note, as before.
  assert.equal(changeText({ action: "add", kind: "expense", item: gift }), "Rang up Gift ¥3,300.");
  // Only a ring-up says it: a change keeps its own words.
  assert.equal(changeText({ action: "edit", kind: "expense", item: gift }, who), "Changed Gift.");
});

// ---- #166: someone owed money with no e-Transfer address is told ----

import { cantPayText, cantPay, simpLine, viewerOwed, overText } from "../js/views/slip.js";
import { owedNoAddress, missing } from "../js/check.js";
import { tripSimplify } from "../js/money.js";

test("#166 cantPayText: one name, two names, three", () => {
  assert.equal(cantPayText(["Aron"]), "Aron can’t pay you yet: add your e-Transfer address");
  assert.equal(cantPayText(["Aron", "Tess"]), "Aron and Tess can’t pay you yet: add your e-Transfer address");
  assert.equal(cantPayText(["Aron", "Tess", "Jo"]), "Aron, Tess and Jo can’t pay you yet: add your e-Transfer address");
  assert.equal(cantPayText([]), "");
});

const people = (over = {}) => ["Mika", "Aron", "Tess"].map((name) => ({ name, initials: name.slice(0, 2).toUpperCase(), etransfer: "", simplify: true, ...(over[name] || {}) }));
const tr = (from, to, cents) => ({ from, to, cents, key: from + ">" + to });

test("#166 cantPay: who owes the viewer, in the trip's order, only while the viewer has no address", () => {
  const v = { me: "Mika", people: people(), address: { Mika: "", Aron: "", Tess: "" }, open: [tr("Tess", "Mika", 500), tr("Aron", "Mika", 200), tr("Tess", "Aron", 100)] };
  assert.deepEqual(cantPay(v), ["Aron", "Tess"]);
  assert.deepEqual(cantPay({ ...v, address: { ...v.address, Mika: "m@example.com" } }), []);
  assert.deepEqual(cantPay({ ...v, me: "Tess" }), [], "Tess is owed nothing");
  assert.deepEqual(cantPay({ ...v, me: null }), []);
});

// Mika paid C$90 for the three of them: Aron and Tess owe her C$30 each.
const STATE = (over = {}) => ({
  trip: { name: "Japan 2037", start: "2037-12-10", end: "2037-12-20", tz: "Asia/Tokyo" },
  days: [{ date: "2037-12-12" }], eves: [], stops: [], stays: [],
  people: people(over.people),
  me: "Mika", personal: true,
  expenses: [{ id: "e1", day: "2037-12-12", title: "Dinner", amount: 90, currency: "CAD", paidBy: "Mika", split: ["Mika", "Aron", "Tess"], splitMode: "equal", splitVals: [], deleted: false }],
  payments: [],
  ...over.state,
});

test("#166 owedNoAddress: everyone owed with no address (spaces count as none), and what they are owed", () => {
  assert.deepEqual(owedNoAddress(STATE()), [{ name: "Mika", cents: 6000 }]);
  assert.deepEqual(owedNoAddress(STATE({ people: { Mika: { etransfer: "  " } } })), [{ name: "Mika", cents: 6000 }]);
  assert.deepEqual(owedNoAddress(STATE({ people: { Mika: { etransfer: "m@example.com" } } })), []);
});

test("#166 the owner's trip check lists anyone owed money with no address", () => {
  const now = Date.parse("2037-12-12T03:00:00Z");
  const lines = missing(STATE(), now).filter((l) => l.kind === "etransfer");
  assert.deepEqual(lines.map((l) => [l.title, l.date, l.open.type]), [["Mika is owed C$60.00 and has no e-Transfer address", "2037-12-12", "you-mail"]]);
  // Aron paid instead: he is owed and has no address; a tap opens Money.
  const aron = STATE({ state: { expenses: [{ ...STATE().expenses[0], paidBy: "Aron" }] }, people: { Mika: { etransfer: "m@example.com" } } });
  const l2 = missing(aron, now).filter((l) => l.kind === "etransfer");
  assert.deepEqual(l2.map((l) => [l.title, l.why, l.open.type]), [["Aron is owed C$60.00 and has no e-Transfer address", "Only Aron can add it, in You on their phone.", "money"]]);
});

// ---- #165: one Simplify for the whole trip, the owner's ----

test("#165 tripSimplify: the owner's value, whatever anyone else's row says", () => {
  assert.equal(tripSimplify(people({ Aron: { simplify: false }, Tess: { simplify: false } })), true);
  assert.equal(tripSimplify(people({ Mika: { simplify: false } })), false);
  assert.equal(tripSimplify([]), true);
});

test("#165 viewerOwed: the plan uses the owner's value when a non-owner's own row says off", () => {
  // Task 2's chain: Mika owes Aron C$10, Aron owes Tess C$10.
  const line = (o) => ({ day: "2037-12-11", currency: "CAD", rate: 111, splitMode: "equal", splitVals: [], deleted: false, ...o });
  const expenses = [
    line({ id: "c1", title: "Izakaya", amount: 20, paidBy: "Aron", split: ["Mika", "Aron"] }),
    line({ id: "c2", title: "Karaoke", amount: 20, paidBy: "Tess", split: ["Aron", "Tess"] }),
  ];
  const aronOff = { me: "Aron", people: people({ Aron: { simplify: false } }), expenses, payments: [] };
  const v = viewerOwed(aronOff);
  assert.equal(v.simplify, true);
  assert.deepEqual(v.list.map((t) => [t.from, t.to, t.cents]), [["Mika", "Tess", 1000]]);
  const ownerOff = viewerOwed({ ...aronOff, people: people({ Mika: { simplify: false } }) });
  assert.equal(ownerOff.simplify, false);
  assert.deepEqual(ownerOff.list.map((t) => [t.from, t.to, t.cents]), [["Mika", "Aron", 1000], ["Aron", "Tess", 1000]]);
});

test("#165 simpLine: the setting in words, with the owner's name", () => {
  assert.equal(simpLine(true, "Mika"), "Simplify is on for everyone (Mika’s setting)");
  assert.equal(simpLine(false, "Mika"), "Simplify is off for everyone (Mika’s setting)");
});

// ---- fix round 1: the slip refuses an amount the backend would (review M3) ----

test("#164 overText, Simplify on: the smaller of what the payer owes and the receiver is owed, C$1.00 over allowed", () => {
  const v = { me: "Mika", simplify: true, bal: { Mika: -4820, Aron: 4820, Tess: 0 } };
  const t = { from: "Mika", to: "Aron", cents: 4820 };
  assert.equal(overText(v, t, 4820), "");
  assert.equal(overText(v, t, 4920), "", "+ C$1.00");
  assert.equal(overText(v, t, 5000), "That is more than you owe now (C$48.20)");
  assert.equal(overText({ ...v, me: "Aron" }, t, 5000), "That is more than Mika owes now (C$48.20)");
});

test("#164 overText, Simplify off: the direct transfer itself", () => {
  const v = { me: "Mika", simplify: false, bal: { Mika: -1000, Aron: 0, Tess: 1000 } };
  assert.equal(overText(v, { from: "Mika", to: "Aron", cents: 1000 }, 1000), "");
  assert.equal(overText(v, { from: "Mika", to: "Aron", cents: 1000 }, 1200), "That is more than you owe now (C$10.00)");
});
