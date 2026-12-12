/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The class of bug (iPhone audit, Dec 12): a timer closed a field while the
// person was in it. The settle amount (#stampAmt) went 8 s after the last
// keystroke: the typed amount was lost and the keyboard dropped. Every timer
// in js/ that disarms (takes an armed field away) must first ask editing(),
// and editing() must hold while the field has focus or the page is hidden,
// and never only because a figure was typed (a row left armed for days).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function jsFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...jsFiles(p));
    else if (/\.m?js$/.test(e.name)) out.push(p);
  }
  return out;
}

// The text of each setTimeout/setInterval call, to its closing parenthesis.
function timerCalls(src) {
  const calls = [];
  for (const m of src.matchAll(/\bset(?:Timeout|Interval)\s*\(/g)) {
    let depth = 0;
    let i = m.index + m[0].length - 1;
    for (; i < src.length; i++) {
      if (src[i] === "(") depth++;
      else if (src[i] === ")" && --depth === 0) break;
    }
    calls.push({ at: src.slice(0, m.index).split("\n").length, body: src.slice(m.index, i + 1) });
  }
  return calls;
}

test("structure: no timer disarms a field without asking editing() first", () => {
  const bad = [];
  let seen = 0;
  for (const file of jsFiles(path.join(ROOT, "js"))) {
    const src = fs.readFileSync(file, "utf8");
    for (const c of timerCalls(src)) {
      const d = c.body.search(/\bdisarm\s*\(/);
      if (d === -1) continue;
      seen++;
      const guard = c.body.search(/\bif\s*\(\s*editing\(\)\s*\)/);
      if (guard === -1 || guard > d) bad.push(path.relative(ROOT, file) + ":" + c.at);
    }
  }
  assert.ok(seen >= 1, "the slip's arm timer is found");
  assert.deepEqual(bad, [], "a timer disarms without editing(): " + bad.join(", "));
});

test("structure: the slip's editing() holds for focus on the amount and a hidden page, never for a typed figure alone", () => {
  const src = fs.readFileSync(path.join(ROOT, "js/views/slip.js"), "utf8");
  const m = /function editing\(\) \{([\s\S]*?)\n  \}/.exec(src);
  assert.ok(m, "editing() is defined in js/views/slip.js");
  // Not a typed figure: that would hold a row armed for days (review, Dec 12).
  assert.doesNotMatch(m[1], /ui\.typed/);
  assert.match(m[1], /activeElement/);
  assert.match(m[1], /stampAmt/);
  assert.match(m[1], /visibilityState === "hidden"/);
});
