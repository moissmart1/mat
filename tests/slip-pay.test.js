// The 振込先 field's words (#89). Every name and address here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { payWords, footLine, stampRate, yenDigits, yenCents, centsYen, rateText, convWords, paidYenText } from "../js/views/slip.js";

test("payWords: an address gives the address and its sub-line", () => {
  assert.deepEqual(payWords("Mo", "mo@example.com"), { address: "mo@example.com", sub: "Mo’s e-Transfer address" });
  assert.deepEqual(payWords("Mo", "  mo@example.com "), { address: "mo@example.com", sub: "Mo’s e-Transfer address" });
});

test("payWords: no address (empty, spaces or missing) gives the sentence", () => {
  const none = { none: "Mo hasn’t added an e-Transfer address yet. Ask Mo how to pay." };
  assert.deepEqual(payWords("Mo", ""), none);
  assert.deepEqual(payWords("Mo", "   "), none);
  assert.deepEqual(payWords("Mo", undefined), none);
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
  assert.equal(yenDigits("24000.50"), "2400050", "no decimals in yen: the point is dropped, as the box drops it");
  assert.equal(yenDigits("0024"), "24");
  assert.equal(yenDigits("0"), "");
  assert.equal(yenDigits(""), "");
  assert.equal(yenDigits("1234567890123"), "123456789");
});

test("yen to cents and back: Math.round((yen / rate) * 100), whole yen the other way", () => {
  assert.equal(yenCents(24000, 111), 21622, "¥24,000 at 111 = $216.22");
  assert.equal(yenCents(1, 111), 1, "¥1 at 111 = $0.01");
  assert.equal(yenCents(24000, 113.46), 21153);
  assert.equal(yenCents(5, 111), 5);
  assert.equal(centsYen(22173, 111), 24612, "$221.73 at 111 = ¥24,612.03, whole yen");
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
  assert.deepEqual(convWords("24000", 111, 22173), { stamps: "$216.22", small: "¥24,000 at ¥111.00 to the dollar, today’s rate. $5.51 stays to pay." });
  // Exactly what is owed, or more: nothing stays to pay.
  assert.deepEqual(convWords("24612", 111, 22173), { stamps: "$221.73", small: "¥24,612 at ¥111.00 to the dollar, today’s rate." });
  assert.deepEqual(convWords("30000", 111, 22173), { stamps: "$270.27", small: "¥30,000 at ¥111.00 to the dollar, today’s rate." });
  assert.deepEqual(convWords("1", 111, 22173), { stamps: "$0.01", small: "¥1 at ¥111.00 to the dollar, today’s rate. $221.72 stays to pay." });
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
