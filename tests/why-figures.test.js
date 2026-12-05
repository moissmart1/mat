// Money: why the figures (#151). "paid / share / gets back" from the app's own
// settlement maths, and the Before the trip count. Made-up trip: Mika, Aron,
// Tess; nine lines in dollars, all split three ways.

import test from "node:test";
import assert from "node:assert/strict";
import { balances } from "../js/money.js";
import { working } from "../js/money.js";
import { whyWords, whyLines, beforeTrip, centsNote, CENTS_NOTE } from "../js/views/working.js";

const PEOPLE = ["Mika", "Aron", "Tess"];
const line = (id, day, amount, paidBy, over = {}) => ({ id, day, title: id, amount, currency: "CAD", rate: 111, paidBy, split: PEOPLE, splitMode: "equal", splitVals: [], deleted: false, ...over });
const LINES = [
  line("a", "pre", 1704, "Tess"), line("b", "pre", 102, "Tess"), line("c", "pre", 1200, "Mika"), line("d", "pre", 300, "Aron"), line("e", "pre", 162, "Aron"),
  line("f", "2037-12-10", 99, "Tess"), line("g", "2037-12-10", 99, "Tess"), line("h", "2037-12-11", 87, "Mika"), line("i", "2037-12-11", 27, "Aron"),
];
const flat = (parts) => parts.map((p) => (typeof p === "string" ? p : p.b !== undefined ? p.b : p.i)).join("");
const pay = (from, to, cad, over = {}) => ({ id: from + to + cad, from, to, cad, removed: false, ...over });
const words = (name, me, live = LINES, payments = []) => {
  const bal = balances(PEOPLE, live, payments);
  return flat(whyWords(name, working(name, live, payments), bal[name], me));
};

test("#151 whyWords: ahead, behind, even, the viewer", () => {
  assert.equal(words("Tess", "Mika"), "Tess paid C$2,004.00, share C$1,260.00, gets back C$744.00");
  assert.equal(words("Aron", "Mika"), "Aron paid C$489.00, share C$1,260.00, owes C$771.00");
  assert.equal(words("Mika", "Mika"), "You paid C$1,287.00, share C$1,260.00, get back C$27.00");
  assert.equal(words("Aron", "Aron"), "You paid C$489.00, share C$1,260.00, owe C$771.00");
  const even = [line("x", "pre", 30, "Mika")];
  assert.equal(words("Mika", "Tess", even), "Mika paid C$30.00, share C$10.00, gets back C$20.00");
  const sq = [line("x", "pre", 30, "Mika", { split: ["Mika"] })];
  assert.equal(words("Mika", "Mika", sq), "You paid C$30.00, share C$30.00, are even");
  assert.equal(words("Aron", "Tess", sq), "Aron paid C$0.00, share C$0.00, is even");
});

test("#151 whyWords: a stamped payment sent, and one received", () => {
  const p = [pay("Aron", "Tess", 300)];
  assert.equal(words("Aron", "Mika", LINES, p), "Aron paid C$489.00, share C$1,260.00, sent C$300.00, owes C$471.00");
  assert.equal(words("Tess", "Mika", LINES, p), "Tess paid C$2,004.00, share C$1,260.00, had C$300.00 back, gets back C$444.00");
  assert.equal(words("Aron", "Aron", LINES, [pay("Aron", "Tess", 771)]), "You paid C$489.00, share C$1,260.00, sent C$771.00, are even");
  // A removed stamp is not counted.
  assert.equal(words("Aron", "Mika", LINES, [pay("Aron", "Tess", 300, { removed: true })]), "Aron paid C$489.00, share C$1,260.00, owes C$771.00");
});

test("#151 the last figure is the settlement's own: paid - share + sent - received equals balances(), for everyone, in every case", () => {
  const yen = line("y", "2037-12-12", 14500, "Aron", { currency: "JPY", split: ["Mika", "Tess"] });
  const parts = line("p", "2037-12-12", 80, "Mika", { splitMode: "parts", splitVals: [2, 3, 3] });
  const exact = line("q", "2037-12-12", 50.01, "Tess", { splitMode: "exact", splitVals: [10, 20, 20.01] });
  const gone = line("r", "2037-12-12", 999, "Tess", { deleted: true });
  for (const live of [LINES, [...LINES, yen, parts, exact], [...LINES, yen, parts, exact, gone]]) {
    for (const payments of [[], [pay("Aron", "Tess", 300.07), pay("Mika", "Aron", 12.5), pay("Tess", "Mika", 1, { removed: true })]]) {
      const bal = balances(PEOPLE, live, payments);
      let net = 0;
      for (const n of PEOPLE) {
        const w = working(n, live, payments);
        assert.equal(w.paid - w.share + w.sent - w.received, bal[n], n);
        net += bal[n];
        const text = flat(whyWords(n, w, bal[n], "Nobody"));
        const fig = (c) => "C$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
        assert.ok(text.includes("paid " + fig(w.paid) + ", share " + fig(w.share)), text);
        if (bal[n] > 0) assert.ok(text.endsWith("gets back " + fig(bal[n])), text);
        if (bal[n] < 0) assert.ok(text.endsWith("owes " + fig(-bal[n])), text);
        if (bal[n] === 0) assert.ok(text.endsWith("is even"), text);
      }
      assert.equal(net, 0, "the balances net to nothing");
    }
  }
});

test("#151 whyLines: the viewer first, then the trip's order; nobody picked: by name", () => {
  const bal = balances(PEOPLE, LINES, []);
  assert.deepEqual(whyLines(PEOPLE, "Aron", bal, LINES, []).map((l) => [l.name, l.me]), [["Aron", true], ["Mika", false], ["Tess", false]]);
  assert.deepEqual(whyLines(PEOPLE, "", bal, LINES, []).map((l) => l.me), [false, false, false]);
  assert.ok(flat(whyLines(PEOPLE, "", bal, LINES, [])[0].parts).startsWith("Mika paid"));
});

test("#151 the lines add up to the settlement: what each is owed or owes is the slip's own balance", () => {
  const bal = balances(PEOPLE, LINES, []);
  assert.deepEqual(bal, { Mika: 2700, Aron: -77100, Tess: 74400 });
});

test("#151 beforeTrip: count and sum of the counted lines, none, one, many", () => {
  assert.deepEqual(beforeTrip(LINES), { pre: { n: 5, cents: 346800 }, trip: { n: 4, cents: 31200 } });
  assert.deepEqual(beforeTrip(LINES.filter((e) => e.day !== "pre")).pre, { n: 0, cents: 0 });
  assert.deepEqual(beforeTrip([LINES[0]]).pre, { n: 1, cents: 170400 });
  // A yen line is counted in dollars at its own rate; a held one (no rate) is not in `live`, so not here.
  const yen = line("y", "pre", 11100, "Aron", { currency: "JPY", rate: 111 });
  assert.deepEqual(beforeTrip([yen]).pre, { n: 1, cents: 10000 });
});

// ---- #186 A: the 端数 line when shares differ only by rounding ----

test("#186 centsNote: every line even among everyone, shares a cent or two apart: the line", () => {
  const live = [line("bus", "2037-12-10", 37.84, "Mika"), line("tea", "2037-12-10", 12, "Aron")];
  const sh = PEOPLE.map((n) => working(n, live, []).share);
  assert.deepEqual(sh, [1662, 1661, 1661], "a C$37.84 bus in three is 12.62, 12.61, 12.61; tea C$4.00 each");
  assert.equal(centsNote(PEOPLE, live, []), true);
  assert.equal(CENTS_NOTE, "Cents are rounded on each receipt, so shares can differ by a few cents.");
});

test("#186 centsNote: no line when the shares are equal, a line is uneven or for fewer people, or there is one line", () => {
  assert.equal(centsNote(PEOPLE, LINES, []), false, "all even and all equal");
  const bus = line("bus", "2037-12-10", 37.84, "Mika");
  assert.equal(centsNote(PEOPLE, [bus, line("p", "2037-12-10", 30, "Aron", { splitMode: "parts", splitVals: [2, 1, 1] })], []), false, "parts");
  assert.equal(centsNote(PEOPLE, [bus, line("x", "2037-12-10", 30, "Aron", { splitMode: "exact", splitVals: [10, 10, 10] })], []), false, "exact");
  assert.equal(centsNote(PEOPLE, [bus, line("t", "2037-12-10", 30, "Aron", { split: ["Mika", "Aron"] })], []), false, "a line for two of three");
  assert.equal(centsNote(PEOPLE, [bus], []), false, "one line alone");
  assert.equal(centsNote(PEOPLE, [bus, line("d", "2037-12-10", 30, "Aron", { deleted: true })], []), false, "a removed line does not count");
  assert.equal(centsNote(["Mika"], [bus, bus], []), false, "one person");
  assert.equal(centsNote(PEOPLE, [], []), false);
});
