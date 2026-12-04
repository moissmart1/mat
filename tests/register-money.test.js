// Ring up's money fixes from the Dec 3 pilot, rule by rule (pure, no DOM):
// the line under the amount (#143), C$ and US$ (#144), "Already rung up"
// (#148), and the small-yen question. A made-up trip Dec 9 to 20 in Japan
// whose Dec 9 is a travel day on Eastern time.

import test from "node:test";
import assert from "node:assert/strict";
import { convHint, dupOf, dupText, nextCur, usdOffered, usdNote, smallYenAsk, SMALL_YEN, openCur, yenAsk, SIGN } from "../js/views/register.js";
import { shares, expenseShares } from "../js/money.js";
import { dollars, usd } from "../js/format.js";

const TRIP = { name: "Japan 2037", start: "2037-12-09", end: "2037-12-20", tz: "Asia/Tokyo" };
const DAYS = [{ date: "2037-12-09", tz: "America/New_York" }, { date: "2037-12-10", tz: "" }, { date: "2037-12-20", tz: "" }];
const STATE = { trip: TRIP, days: DAYS, usdToday: 0.7312, expenses: [], noRate: [] };
const THREE = ["Mika", "Aron", "Tess"];

// ---- #143 ----

test("#143: the hint says what each figure is: the total in C$, then each share in C$", () => {
  assert.equal(convHint({ units: 9600, cur: "JPY", rate: 113, split: THREE, mode: "equal" }), "≈ C$84.96 · C$28.32 each");
});

test("#143: one person (or nobody) in the split: the converted total only", () => {
  assert.equal(convHint({ units: 9600, cur: "JPY", rate: 113, split: ["Mika"], mode: "equal" }), "≈ C$84.96");
  assert.equal(convHint({ units: 9600, cur: "JPY", rate: 113, split: [], mode: "equal" }), "≈ C$84.96");
});

test("#143: a C$ entry: the total in yen, each share in C$", () => {
  assert.equal(convHint({ units: 6000, cur: "CAD", rate: 113, split: THREE, mode: "equal" }), "≈ ¥6,780 · C$20.00 each");
  assert.equal(convHint({ units: 6000, cur: "CAD", rate: null, split: THREE, mode: "equal" }), "C$20.00 each");
});

test("#143: 'each' is rounded as the money page splits the saved line, so it is what the settlement counts", () => {
  for (const [units, cur] of [[9600, "JPY"], [10000, "JPY"], [8497, "CAD"], [1, "CAD"], [123457, "JPY"]]) {
    const amount = cur === "JPY" ? units : units / 100;
    const real = Object.values(expenseShares({ amount, currency: cur, rate: 113, split: THREE, splitMode: "equal", splitVals: [] }));
    const hint = convHint({ units, cur, rate: 113, split: THREE, mode: "equal" });
    const lo = Math.min(...real);
    const hi = Math.max(...real);
    assert.ok(hint.endsWith((lo === hi ? dollars(lo) : dollars(lo) + "–" + dollars(hi).slice(2)) + " each"), hint);
  }
  // Cents that do not divide: say both.
  assert.equal(convHint({ units: 8497, cur: "CAD", rate: null, split: THREE, mode: "equal" }), "C$28.32–28.33 each");
  assert.deepEqual(Object.values(shares(8497, THREE)), [2833, 2832, 2832]);
});

test("#143: nothing typed says nothing; an uneven split says uneven", () => {
  assert.equal(convHint({ units: 0, cur: "JPY", rate: 113, split: THREE, mode: "equal" }), "");
  assert.equal(convHint({ units: 9600, cur: "JPY", rate: 113, split: THREE, mode: "parts" }), "uneven");
});

// ---- #144 ----

test("#144: the dollar is C$ everywhere; US$ figures read US$", () => {
  assert.equal(dollars(5730), "C$57.30");
  assert.equal(usd(4185), "US$41.85");
  assert.deepEqual(SIGN, { JPY: "¥", CAD: "C$", USD: "US$" });
});

test("#144: US$ is offered on a day not in Japan's zone, only with a US dollar rate known", () => {
  assert.equal(usdOffered(STATE, "2037-12-09"), true, "the travel day on Eastern time");
  assert.equal(usdOffered(STATE, "pre"), true, "before the trip");
  assert.equal(usdOffered(STATE, "2037-12-10"), false, "a day in Japan");
  for (const usdToday of [null, undefined, 0, -1, "x"]) assert.equal(usdOffered({ ...STATE, usdToday }, "2037-12-09"), false, String(usdToday));
});

test("#144: the key goes C$ → US$ → ¥ → C$ where US$ is offered, else C$ ↔ ¥", () => {
  assert.deepEqual(["CAD", "USD", "JPY"].map((c) => nextCur(c, true)), ["USD", "JPY", "CAD"]);
  assert.deepEqual(["CAD", "JPY"].map((c) => nextCur(c, false)), ["JPY", "CAD"]);
  assert.equal(nextCur("USD", false), "JPY", "US$ chosen, then stepped onto a day in Japan");
});

test("#144: a US$ amount's hint is in C$ at the US dollar rate; the note keeps the original", () => {
  assert.equal(convHint({ units: 4185, cur: "USD", rate: 113, usdRate: 0.7312, split: THREE, mode: "equal" }), "≈ C$57.23 · C$19.07–19.08 each"); // 4185 / 0.7312 = 5723.4 cents
  assert.equal(convHint({ units: 4185, cur: "USD", rate: 113, usdRate: null, split: THREE, mode: "equal" }), "", "no rate: nothing guessed");
  assert.equal(usdNote(4185, 5724), "US$41.85 → C$57.24");
});

test("#144 with #141: a new entry still starts by its day: yen in Japan, C$ elsewhere, never US$", () => {
  assert.equal(openCur(STATE, "2037-12-10"), "JPY");
  assert.equal(openCur(STATE, "2037-12-20"), "JPY");
  assert.equal(openCur(STATE, "2037-12-09"), "CAD");
  assert.equal(openCur(STATE, "pre"), "CAD");
});

test("#144: #90's question is never asked of a US$ entry", () => {
  assert.equal(yenAsk({ amt: "12000", cur: "USD", curTouched: false, day: "2037-12-10", split: THREE, exact: {} }, STATE), false);
});

// ---- #148 ----

const line = (over) => ({ id: "x1", day: "2037-12-09", title: "Sandwiches", amount: 57.24, currency: "CAD", paidBy: "Mika", addedBy: "Mika", deleted: false, ...over });

test("#148: the same amount and currency on the same day, by anyone, is found; queued and held lines too", () => {
  const st = { ...STATE, expenses: [line({ addedBy: "Aron" })] };
  assert.equal(dupOf(st, { day: "2037-12-09", amount: 57.24, currency: "CAD" }).id, "x1");
  const queued = { ...STATE, expenses: [line({ pending: true })] };
  assert.ok(dupOf(queued, { day: "2037-12-09", amount: 57.24, currency: "CAD" }), "a line queued on this phone");
  const held = { ...STATE, noRate: [line({ currency: "JPY", amount: 9600, day: "2037-12-10" })] };
  assert.ok(dupOf(held, { day: "2037-12-10", amount: 9600, currency: "JPY" }), "a yen line with no rate yet");
});

test("#148: another day, amount or currency, or a deleted line, is not the same", () => {
  const st = { ...STATE, expenses: [line(), line({ id: "x2", deleted: true, amount: 10 })] };
  assert.equal(dupOf(st, { day: "2037-12-10", amount: 57.24, currency: "CAD" }), null);
  assert.equal(dupOf(st, { day: "2037-12-09", amount: 57.25, currency: "CAD" }), null);
  assert.equal(dupOf(st, { day: "2037-12-09", amount: 57.24, currency: "JPY" }), null);
  assert.equal(dupOf(st, { day: "2037-12-09", amount: 10, currency: "CAD" }), null);
});

test("#148: the question names the line, its amount and who rang it up", () => {
  assert.equal(dupText(line(), "Aron"), "Already rung up: Sandwiches C$57.24 by Mika. Add another?");
  assert.equal(dupText(line(), "Mika"), "Already rung up: Sandwiches C$57.24 by you. Add another?");
  assert.equal(dupText(line({ currency: "JPY", amount: 9600, title: "Taxi", addedBy: "" , paidBy: "Tess" }), "Mika"), "Already rung up: Taxi ¥9,600 by Tess. Add another?");
});

// ---- the small-yen question ----

const yenDraft = (over = {}) => ({ amt: "60", cur: "JPY", curTouched: false, day: "2037-12-20", editId: null, orig: null, split: THREE, mode: null, parts: {}, exact: {}, ...over });

test("small yen: ¥1 to ¥199 typed in yen never chosen asks once", () => {
  assert.equal(SMALL_YEN, 200);
  for (const amt of ["1", "60", "199"]) assert.equal(smallYenAsk(yenDraft({ amt })), true, amt);
});

test("small yen: ordinary yen amounts (¥450 coffee, ¥200) never ask", () => {
  for (const amt of ["200", "450", "9600", ""]) assert.equal(smallYenAsk(yenDraft({ amt })), false, amt);
});

test("small yen: not when yen was chosen with the key, not twice, not for dollars", () => {
  assert.equal(smallYenAsk(yenDraft({ curTouched: true })), false);
  assert.equal(smallYenAsk(yenDraft({ smallAsked: true })), false);
  assert.equal(smallYenAsk(yenDraft({ cur: "CAD" })), false);
});

test("small yen: a line being changed asks only when its amount changed", () => {
  const orig = { amount: 60, currency: "JPY" };
  assert.equal(smallYenAsk(yenDraft({ editId: "x1", orig })), false);
  assert.equal(smallYenAsk(yenDraft({ editId: "x1", orig, amt: "80" })), true);
});
