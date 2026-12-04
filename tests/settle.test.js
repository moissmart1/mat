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
