/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The tool for how load reads the Sheet (scripts/load-reads.mjs), against the
// fake backend: nothing here asks the real one.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { run } from "../scripts/load-reads.mjs";

const require = createRequire(import.meta.url);
const { createFakeBackend } = require("./fake-backend.cjs");
const SEED = require("./fixtures/seed.json");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// answers: { action: [a function of the real answer, for the first, second... ask] }.
function desk({ who = "Mika", answers = {} } = {}) {
  const fake = createFakeBackend(SEED);
  const key = who === "viewer" ? fake.viewerKey("Home") : fake.personKey(who);
  const lines = [];
  const asked = [];
  const waits = [];
  const ctx = {
    log: (s) => lines.push(s), env: { MAT_OWNER_KEY: key }, apiUrl: "made-up", sleep: async (ms) => { waits.push(ms); },
    async call(url, k, action, args) {
      asked.push(action + (args.to ? " " + args.to : ""));
      const change = (answers[action] || []).shift();
      const real = await fake({ key: k, actor: "", via: "app", action, args });
      return change ? change(real) : real;
    },
  };
  const go = async (...args) => { try { await run(args, ctx); return ""; } catch (e) { return e.message; } };
  return { fake, key, lines, asked, waits, ctx, go };
}
const data = (over) => (r) => ({ ...r, data: { ...r.data, ...over } });
const differs = (r) => ({ ...r, data: { ...r.data, tabs: r.data.tabs.map((t) => (t.tab === "Stops" ? { ...t, is: "different" } : t)) } });
const lost = () => { throw new Error("a request with a key in it"); };

test("status, on and off: on only after a check in the same run", async () => {
  const d = desk();
  assert.equal(await d.go("status"), "");
  assert.equal(await d.go("on"), "");
  assert.equal(d.fake.props.LOAD_READS, "fast");
  assert.equal(await d.go("status"), "");
  assert.equal(await d.go("off"), "");
  assert.equal(d.fake.props.LOAD_READS, "off");
  assert.deepEqual(d.asked, ["loadReads", "loadReadsCheck", "loadReads on", "loadReads", "loadReads off"]);
  assert.deepEqual(d.lines.filter((l) => l.startsWith("quick reading")), ["quick reading: off", "quick reading: on", "quick reading: on", "quick reading: off"]);
  assert.ok(d.lines.includes("Stops: same") && d.lines.includes("Nothing differs."));
});

test("check changes nothing, and names the tab and the columns that make it slower", async () => {
  const slower = (r) => data({ tabs: [{ tab: "Stays", is: "same", way: "slower", columns: ["first_night"] }] })(r);
  const d = desk({ answers: { loadReadsCheck: [slower] } });
  assert.equal(await d.go("check"), "");
  assert.equal(d.lines[0], "Stays: same, read the slower way (first_night)");
  assert.deepEqual(d.asked, ["loadReadsCheck"]);
  assert.equal("LOAD_READS" in d.fake.props, false);
});

test("on leaves the switch alone when a tab differs, when the quick way was not compared, or when the check says nothing", async () => {
  for (const [answer, said] of [[differs, /Different: Stops/], [data({ refused: true }), /was not compared/], [data({ tabs: [] }), /named no tab/], [data({ tabs: undefined }), /named no tab/]]) {
    const d = desk({ answers: { loadReadsCheck: [answer] } });
    const why = await d.go("on");
    assert.match(why, said);
    assert.match(why, /The switch was not touched\./);
    assert.deepEqual(d.asked, ["loadReadsCheck"]);
    assert.equal("LOAD_READS" in d.fake.props, false);
  }
});

test("a save while it was reading: said, and checked once more; twice is no answer, whatever the tabs say", async () => {
  const moved = (r) => data({ moved: true })(differs(r));
  const d = desk({ answers: { loadReadsCheck: [moved] } });
  assert.equal(await d.go("on"), "");
  assert.match(d.lines[0], /Somebody saved while it was reading: once more/);
  assert.deepEqual(d.asked, ["loadReadsCheck", "loadReadsCheck", "loadReads on"]);
  const twice = desk({ answers: { loadReadsCheck: [moved, data({ moved: true })] } });
  assert.match(await twice.go("on"), /saved again/);
  assert.deepEqual(twice.asked, ["loadReadsCheck", "loadReadsCheck"]);
  assert.equal("LOAD_READS" in twice.fake.props, false);
});

test("busy or no answer is asked again a few times; a refusal is not; no key in anything it says", async () => {
  const busy = () => ({ ok: false, error: "busy", message: "Busy." });
  const d = desk({ answers: { loadReads: [busy, lost] } });
  assert.equal(await d.go("off"), "");
  assert.deepEqual(d.waits, [10000, 10000]);
  const gone = desk({ answers: { loadReads: [lost, lost, lost, lost] } });
  assert.match(await gone.go("off"), /No answer .* look with status/);
  for (const who of ["Aron", "viewer"]) {
    const no = desk({ who });
    for (const cmd of ["check", "on", "off", "status"]) {
      const why = await no.go(cmd);
      assert.match(why, /The backend refused/);
      assert.equal(why.includes(no.key), false);
    }
    assert.equal(no.asked.length, 4);
    assert.equal("LOAD_READS" in no.fake.props, false);
  }
  const none = desk();
  none.ctx.env = { MAT_KEY: "test-key", MAT_CHECK_KEY: none.fake.CHECK_KEY };
  assert.match(await none.go("status"), /no MAT_OWNER_KEY/);
  assert.deepEqual(none.asked, []);
  for (const args of [[], ["toString"], ["on", "now"], ["fast"]]) assert.match(await none.go(...args), /^Say one of: check, on, off, status\.$/);
});

test("the tool itself: a wrong word stops it before anything is asked, and it takes its keys only from release-lib", () => {
  const r = spawnSync(process.execPath, [join(ROOT, "scripts", "load-reads.mjs"), "nope"], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: mkdtempSync(join(tmpdir(), "home-")) } });
  assert.equal(r.status, 1);
  assert.equal(r.stderr, "load-reads: Say one of: check, on, off, status.\n");
  const src = readFileSync(join(ROOT, "scripts", "load-reads.mjs"), "utf8");
  assert.equal(/node:fs|process\.env|fetch\(|homedir/.test(src), false);
});
