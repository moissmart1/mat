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
  // The words, not the clock: a busy machine (a browser run beside it) fires the 200 ms timer
  // late and starts newPage late, so the seconds may read 0.3 or @0.1. Each figure is checked
  // for its floor instead: the stalled step took at least its own limit.
  const line = steps.describe(log);
  const m = line.match(/^phone 2: newContext (\d+\.\d) s @(\d+\.\d) s, newPage (\d+\.\d) s @(\d+\.\d) s$/);
  assert.ok(m, line);
  assert.ok(Number(m[3]) >= 0.2 && Number(m[3]) < 2, "newPage took its limit: " + line);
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

// Run 51716054620: "ttp://localhost:49178/14b1... due to access control checks." was all the log had.
test("a page error is told whole: its name, its message and the line it came from", () => {
  const cut = { name: "Cannot load blob", message: "ttp://localhost:1/x due to access control checks.", stack: "Cannot load blob:http://localhost:1/x due to access control checks.\n    at weigh (http://localhost:1/js/a.js:3:9)\n    at check (http://localhost:1/js/a.js:9:9)" };
  assert.equal(steps.faultText(cut), "Cannot load blob: ttp://localhost:1/x due to access control checks. [at weigh (http://localhost:1/js/a.js:3:9)]");
  assert.equal(steps.faultText({ name: "", message: "plain" }), "plain");
});

test("a step outside any phone's record still has its limit", async () => {
  await assert.rejects(steps.step(null, "clock.install", () => new Promise(() => {}), 100), /^Error: clock\.install did not finish within 0\.1 s$/);
});

// R2 (wave 1205 fix round 2): a case's first phone is opened before the case's own 30 s
// starts. Measured on this Mac, a fresh page takes 0.2 to 0.5 s alone and up to 24 s
// (one unit-test run alongside) or 63 s (two) while other work shares the machine, and it does
// finish: a slow page, not a hang. Those three steps get their own limit, above that.
test("opening a case's first phone has a limit above the slowest page measured under load, outside the case's 30 s", () => {
  assert.ok(steps.OPEN_MS >= 90000, "OPEN_MS " + steps.OPEN_MS);
  const fs = createRequire(import.meta.url)("node:fs");
  const run = fs.readFileSync(new URL("./e2e/run.cjs", import.meta.url), "utf8");
  // newContext, routes and newPage, in runCase: the three steps of opening a phone there.
  assert.equal(run.split("steps.OPEN_MS").length - 1, 3);
  assert.equal(run.includes("steps.STEP_MS"), false);
});
