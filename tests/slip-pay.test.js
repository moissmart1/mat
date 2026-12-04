// The 振込先 field's words (#89). Every name and address here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { payWords, footLine, stampRate, yenDigits, yenCents, centsYen, rateText, convWords, paidYenText, rateWords } from "../js/views/slip.js";

test("payWords: an address gives the address and its sub-line", () => {
  assert.deepEqual(payWords("Mika", "mika@example.com"), { address: "mika@example.com", sub: "Mika’s e-Transfer address" });
  assert.deepEqual(payWords("Mika", "  mika@example.com "), { address: "mika@example.com", sub: "Mika’s e-Transfer address" });
});

test("payWords: no address (empty, spaces or missing) gives the sentence", () => {
  const none = { none: "Mika hasn’t added an e-Transfer address yet. Ask Mika how to pay." };
  assert.deepEqual(payWords("Mika", ""), none);
  assert.deepEqual(payWords("Mika", "   "), none);
  assert.deepEqual(payWords("Mika", undefined), none);
});

test("footLine: send first when you have something to pay, else as before", () => {
  assert.equal(footLine(true), "Send it from your bank, then stamp 済 here. What’s left is always what’s shown here.");
  assert.equal(footLine(false), "Stamp it the moment you send. What’s left is always what’s shown here.");
});

// ---------- #100: a payment handed over in yen ----------

test("stampRate: today's rate to two places; none with no rate (never guessed)", () => {
  assert.equal(stampRate(111), 111);
  assert.equal(stampRate(113.4567), 113.46);
  assert.equal(stampRate(108.125), 108.13);
  for (const none of [null, undefined, 0, -111, NaN, "", "abc"]) assert.equal(stampRate(none), null, String(none));
});

test("yenDigits: digits only, no commas, no leading zeros, at most 9", () => {
  assert.equal(yenDigits("24,000"), "24000");
  assert.equal(yenDigits("¥ 24 000"), "24000");
  // Yen has no decimals: a pasted figure with a point reads to the point (fix round 1).
  for (const pasted of ["24,000.00", "24,000", "¥24,000", "24000.50", "¥ 24,000.-"]) assert.equal(yenDigits(pasted), "24000", pasted);
  assert.equal(yenDigits(".50"), "");
  assert.equal(yenDigits("0024"), "24");
  assert.equal(yenDigits("0"), "");
  assert.equal(yenDigits(""), "");
  assert.equal(yenDigits("1234567890123"), "123456789");
});

test("yen to cents and back: Math.round((yen / rate) * 100), whole yen the other way", () => {
  assert.equal(yenCents(24000, 111), 21622, "¥24,000 at 111 = C$216.22");
  assert.equal(yenCents(1, 111), 1, "¥1 at 111 = C$0.01");
  assert.equal(yenCents(24000, 113.46), 21153);
  assert.equal(yenCents(5, 111), 5);
  assert.equal(centsYen(22173, 111), 24612, "C$221.73 at 111 = ¥24,612.03, whole yen");
  assert.equal(centsYen(21622, 111), 24000);
  assert.equal(centsYen(1, 111), 1);
  // Dollars to yen and back gives the same cents whenever a yen is worth less
  // than a cent (a rate of 100 or more, as the yen has been for years). Below
  // that a yen can skip a cent, and the slip's key keeps the figure itself.
  for (const rate of [111, 108.13, 100, 120.99]) {
    for (let c = 1; c <= 50000; c += 37) assert.equal(yenCents(centsYen(c, rate), rate), c, c + " at " + rate);
  }
});

test("convWords: what it stamps, at which rate, and what stays to pay", () => {
  assert.deepEqual(convWords("24000", 111, 22173), { stamps: "C$216.22", small: "¥24,000 at ¥111.00 to the dollar, today’s rate. C$5.51 stays to pay." });
  // Exactly what is owed, or more: nothing stays to pay.
  assert.deepEqual(convWords("24612", 111, 22173), { stamps: "C$221.73", small: "¥24,612 at ¥111.00 to the dollar, today’s rate." });
  assert.deepEqual(convWords("30000", 111, 22173), { stamps: "C$270.27", small: "¥30,000 at ¥111.00 to the dollar, today’s rate." });
  assert.deepEqual(convWords("1", 111, 22173), { stamps: "C$0.01", small: "¥1 at ¥111.00 to the dollar, today’s rate. C$221.72 stays to pay." });
  assert.equal(convWords("", 111, 22173), null);
  assert.equal(convWords("0", 111, 22173), null);
  assert.equal(convWords("24000", null, 22173), null);
  assert.equal(rateText(113.46), "¥113.46");
});

test("paidYenText: a stamped payment's yen and rate, or nothing for dollars", () => {
  assert.equal(paidYenText({ cad: 216.22, jpy: 24000, rate: 111 }), "¥24,000 at ¥111.00");
  assert.equal(paidYenText({ cad: 25 }), "");
  assert.equal(paidYenText({ cad: 25, jpy: 0, rate: 0 }), "");
  assert.equal(paidYenText(null), "");
});

test("rateWords: the line never says today's rate when it is not (fix round 1)", () => {
  const noon11 = Date.parse("2037-12-11T12:00:00+09:00");
  const noon12 = Date.parse("2037-12-12T12:00:00+09:00");
  assert.equal(rateWords("live", noon12, noon12 + 3600000), "today’s rate");
  // Japan's day, whatever the phone's: 23:30 on the 11th and 00:30 on the 12th are two days.
  assert.equal(rateWords("live", Date.parse("2037-12-11T23:30:00+09:00"), Date.parse("2037-12-12T00:30:00+09:00")), "the rate of Fri Dec 11");
  assert.equal(rateWords("live", noon11, noon12), "the rate of Fri Dec 11");
  assert.equal(rateWords("fallback", noon12, noon12), "the stand-in rate");
  assert.equal(rateWords("last", noon12, noon12), "the last rate fetched");
  assert.equal(rateWords("live", null, noon12), "the last rate fetched");
  assert.equal(rateWords(null, noon12, noon12), "the last rate fetched");
  assert.equal(convWords("24000", 111, 22173, "the stand-in rate").small, "¥24,000 at ¥111.00 to the dollar, the stand-in rate. C$5.51 stays to pay.");
});
