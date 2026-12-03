import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const steps = createRequire(import.meta.url)("./e2e/steps.cjs");

// Issue 107: a phone that stalls while opening says which step it stopped in.
test("a step of opening a phone that stalls fails by its own limit and names itself", async () => {
  const log = steps.begin("phone 2");
  assert.equal(await steps.step(log, "newContext", () => 7, 1000), 7);
  const started = Date.now();
  await assert.rejects(steps.step(log, "newPage", () => new Promise(() => {}), 200), /^Error: phone 2: newPage did not finish within 0\.2 s$/);
  assert.ok(Date.now() - started < 2000, "failed by the step's limit, not later");
  const line = steps.describe(log);
  assert.match(line, /^phone 2: newContext 0\.0 s @0\.0 s, newPage 0\.2 s @0\.0 s$/);
});

test("the timeline names a step still running, and sums the answered off-host requests", () => {
  const log = { label: "phone 1", t0: 1000, steps: [
    { name: "goto", at: 500, ms: null },
    { name: "route fonts.gstatic.com/a", at: 600, ms: 20 },
    { name: "route fonts.gstatic.com/b", at: 600, ms: 40 },
    { name: "route fonts.googleapis.com/css2", at: 600, ms: null },
    { name: "DOM ready", at: 700, ms: 0, mark: true },
  ] };
  assert.equal(
    steps.describe(log, 13000),
    "phone 1: goto STILL RUNNING 11.5 s @0.5 s, route fonts.googleapis.com/css2 STILL RUNNING 11.4 s @0.6 s, [DOM ready @0.7 s], 2 off-host requests answered (slowest 0.0 s)",
  );
});

test("a step outside any phone's record still has its limit", async () => {
  await assert.rejects(steps.step(null, "clock.install", () => new Promise(() => {}), 100), /^Error: clock\.install did not finish within 0\.1 s$/);
});
