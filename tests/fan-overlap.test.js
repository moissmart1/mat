/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The ticket fan swings a tall ticket's edges sideways, so the current day's
// ticket must paint above its neighbours (css/days.css): the rule, structural.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../css/days.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const z = (selector) => {
  const m = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((x) => x[1].trim() === selector && /(^|;)\s*z-index\s*:/.test(x[2]));
  return m ? Number(/z-index\s*:\s*(-?\d+)/.exec(m[2])[1]) : null;
};

test("a neighbouring day's ticket paints below the current ticket", () => {
  const cur = z(".tk");
  const nb = z(".pg.is-neighbor .tk");
  assert.notEqual(cur, null, ".tk has a z-index");
  assert.notEqual(nb, null, ".pg.is-neighbor .tk has a z-index");
  assert.ok(cur > nb, "current " + cur + " above neighbour " + nb);
});

test("the current ticket stays below the sticky strip and the punch (z 5)", () => {
  assert.ok(z(".tk") < 5);
});
