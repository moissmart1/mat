/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Issue 88, fix round 1 (M1): the For forms address box says the stay's name
// once. It is left out only when the address already holds the name as a
// whole part between commas, never when the name is a piece of a longer word
// or part. Made-up places only.
import test from "node:test";
import assert from "node:assert/strict";
import { formsAddress, telHref } from "../js/views/staycard.js";

test("the name as a whole comma part of the address (any case) is not said twice", () => {
  assert.equal(formsAddress({ name: "Asakusa hotel", addressEn: "Asakusa Hotel, 1-1-1 Example-cho, Tokyo" }), "Asakusa Hotel, 1-1-1 Example-cho, Tokyo");
  assert.equal(formsAddress({ name: "Example Inn", addressEn: "Room 3, example inn , 2-2 Sample" }), "Room 3, example inn , 2-2 Sample");
});

test("a name that is only part of a word or a part (an area name) is still put first", () => {
  assert.equal(formsAddress({ name: "Gion", addressEn: "12 Gion-machi, Higashiyama-ku, Kyoto" }), "Gion, 12 Gion-machi, Higashiyama-ku, Kyoto");
  assert.equal(formsAddress({ name: "Sample", addressEn: "1-1 Sample Street, Tokyo" }), "Sample, 1-1 Sample Street, Tokyo");
});

test("no address: nothing; no name: the address alone", () => {
  assert.equal(formsAddress({ name: "Example Inn", addressEn: "  " }), "");
  assert.equal(formsAddress({ name: "", addressEn: "1-1 Sample" }), "1-1 Sample");
  assert.equal(formsAddress({ name: "Example Inn", addressEn: "1-1 Sample" }), "Example Inn, 1-1 Sample");
});

test("telHref: a stay's phone as a tel: link, digits and a leading + only (#171)", () => {
  assert.equal(telHref("+81 3-0000-1234"), "tel:+81300001234");
  assert.equal(telHref(" 03 (0000) 1234 "), "tel:0300001234");
  // An extension and anything after it are left off (fix round 1, M4); a "(0)" after the country code goes.
  assert.equal(telHref("Front desk: 075-000-1111 ext. 2"), "tel:0750001111");
  assert.equal(telHref("075-000-1111 Ext 2, ask for the night desk"), "tel:0750001111");
  assert.equal(telHref("075-000-1111 extension 12"), "tel:0750001111");
  assert.equal(telHref("075-000-1111 x2"), "tel:0750001111");
  assert.equal(telHref("+81 (0)3-0000-1234"), "tel:+81300001234");
  assert.equal(telHref("1-800-555-0100"), "tel:18005550100");
  assert.equal(telHref("javascript:alert(1)"), "");
  assert.equal(telHref("12345"), "");
  assert.equal(telHref(""), "");
  assert.equal(telHref(undefined), "");
  for (const v of ["+81 3-0000-1234", "<b>0300001234</b>", "03\n0000 1234#k=X"]) assert.match(telHref(v), /^tel:\+?\d+$/);
});
