/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The back-to-top circle shows only while scrolling (js/views/totop.js): the rule, pure.

import test from "node:test";
import assert from "node:assert/strict";
import { THRESHOLD, IDLE_MS, wanted } from "../js/views/totop.js";

test("it hides 1.5 s after the last scroll", () => assert.equal(IDLE_MS, 1500));

test("shown only past the threshold, and only while scrolling or held", () => {
  const past = THRESHOLD + 1;
  assert.equal(wanted({ top: past, scrolling: true, held: false }), true);
  assert.equal(wanted({ top: past, scrolling: false, held: false }), false, "idle: gone");
  assert.equal(wanted({ top: past, scrolling: false, held: true }), true, "a finger or focus on it keeps it");
  assert.equal(wanted({ top: THRESHOLD, scrolling: true, held: true }), false, "never at the top");
});
