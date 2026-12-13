// Issue 155: plan edits written into the Sheet outside the app (the Sheets
// API, a script) reach open phones. While phones ask for the revision, the
// backend looks at a print of the plan tabs at most once a minute and moves
// the revision once when the plan changed at the same revision. The real
// backend code (Pure.js planLookDue / planLookStep, Actions.js lookAtPlan_)
// through the fake backend, whose planPrint_ prints its in-memory tables.
// Every name, id and date is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createFakeBackend } = require("./fake-backend.cjs");
const P = require("../backend/Pure.js");

const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "seed.json"), "utf8"));
const PLAN = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "plan.json"), "utf8"));
const SHARED = "test-key";
const START = Date.parse("2037-11-25T10:00:00.000Z");

function world() {
  const at = { ms: START };
  const fake = createFakeBackend({ ...SEED, ...PLAN }, { clock: () => new Date(at.ms).toISOString() });
  const keys = { Mika: fake.personKey("Mika"), Aron: fake.personKey("Aron") };
  const rev = async (key = keys.Aron) => {
    const r = await fake({ key, actor: "Mika", action: "rev", args: {} });
    assert.equal(r.ok, true, JSON.stringify(r));
    return r.rev;
  };
  const later = (s) => { at.ms += s * 1000; };
  // An edit written into the Sheet outside the app: no action, no revision.
  const outside = (tab, fn) => fn(fake.tables[tab]);
  const stop = (id) => fake.tables.Stops.find((r) => r.id === id);
  return { fake, keys, at, rev, later, outside, stop };
}

// ---------- pure ----------

test("planLookDue: once a minute, every ten seconds once the revision moved; a last time that can't be read, or ahead of now, is due; no clock, never", () => {
  assert.equal(P.PLAN_LOOK_GAP_MS_, 60000);
  assert.equal(P.PLAN_LOOK_MOVED_GAP_MS_, 10000);
  for (const moved of [false, true]) {
    for (const last of [null, undefined, "", "soon", "NaN"]) assert.equal(P.planLookDue(last, START, moved), true, String(last));
    assert.equal(P.planLookDue(String(START), START, moved), false);
    assert.equal(P.planLookDue(String(START + 5000), START, moved), true, "a clock set back");
    assert.equal(P.planLookDue(null, NaN, moved), false);
    assert.equal(P.planLookDue(null, undefined, moved), false);
  }
  assert.equal(P.planLookDue(String(START), START + 59999, false), false);
  assert.equal(P.planLookDue(String(START), START + 60000, false), true);
  assert.equal(P.planLookDue(String(START), START + 9999, true), false);
  assert.equal(P.planLookDue(String(START), START + 10000, true), true);
});

test("planKeptRev: the revision a kept print was taken at", () => {
  assert.equal(P.planKeptRev("12:abc"), 12);
  assert.equal(P.planKeptRev("0:abc"), 0);
  for (const kept of [null, undefined, "", "abc", "x:abc", "-1:abc", "4:", 7]) assert.equal(P.planKeptRev(kept), null, String(kept));
});

test("planLookStep: none without a print, keep at another revision or first, bump only at the same revision", () => {
  assert.equal(P.planLookStep("4:abc", 4, null), "none");
  assert.equal(P.planLookStep("4:abc", 4, ""), "none");
  for (const kept of [null, undefined, "", "abc", "x:abc", "-1:abc", "4:", 7]) assert.equal(P.planLookStep(kept, 4, "abc"), "keep", String(kept));
  assert.equal(P.planLookStep("3:abc", 4, "def"), "keep", "a write moved the revision since");
  assert.equal(P.planLookStep("3:abc", 4, "abc"), "keep");
  assert.equal(P.planLookStep("4:abc", 4, "abc"), "same");
  assert.equal(P.planLookStep("4:abc", 4, "def"), "bump");
});

test("the plan tabs: Trip, Days, Stops, Stays, Papers, Tickets, Todos, Meals, Bags, all real tabs", () => {
  assert.deepEqual(P.PLAN_TABS_, ["Trip", "Days", "Stops", "Stays", "Papers", "Tickets", "Todos", "Meals", "Bags"]);
  for (const t of P.PLAN_TABS_) assert.ok(P.TABS[t], t);
});

// ---------- through the fake backend ----------

test("an edit written outside the app moves the revision once, at the next look a minute on, and never again for it", async () => {
  const w = world();
  const r0 = await w.rev();
  assert.match(w.fake.props.PLAN_PRINT, new RegExp("^" + r0 + ":[0-9a-f]{64}$"), "the first look keeps a print, nothing moved");
  w.outside("Stops", () => { w.stop("planstop1101").title = "Senso-ji at dawn"; });
  w.later(30);
  assert.equal(await w.rev(), r0, "within the minute: no look");
  w.later(30);
  const r1 = await w.rev();
  assert.equal(r1, r0 + 1, "a minute on: moved once");
  assert.equal(w.fake.props.PLAN_PRINT.split(":")[0], String(r1), "the print is kept at the new revision");
  for (let i = 0; i < 4; i++) {
    w.later(61);
    assert.equal(await w.rev(w.keys.Mika), r1, "no loop: look " + i);
  }
  const load = await w.fake({ key: w.keys.Aron, action: "load", args: {} });
  assert.equal(load.rev, r1);
  assert.equal(load.data.stops.find((s) => s.id === "planstop1101").title, "Senso-ji at dawn");
});

test("every plan tab counts; money, People and the Log do not", async () => {
  const w = world();
  let r = await w.rev();
  const edits = {
    Trip: (rows) => { rows.push({ key: "note", value: "made up" }); },
    Days: (rows) => { rows[0].title = "A new title"; },
    Stays: (rows) => { rows.push({ id: "staymadeup01", name: "Made-up inn" }); },
    Papers: (rows) => { rows.push({ id: "papermadeup1", kind: "insurance", title: "Made up" }); },
    Tickets: (rows) => { rows.push({ id: "tkmadeup0001", stop: "planstop1101", who: "Mika", chunks: 1 }); },
    Todos: (rows) => { rows.push({ id: "99", item: "Made-up item", status: "Not booked" }); },
    Meals: (rows) => { rows.push({ date: "2037-12-12", meal: "lunch", rank: "1", name: "Made-up Soba" }); },
  };
  for (const [tab, fn] of Object.entries(edits)) {
    w.outside(tab, fn);
    w.later(60);
    const next = await w.rev();
    assert.equal(next, r + 1, tab);
    r = next;
  }
  for (const tab of ["Expenses", "Settlements", "People", "Log", "Stamps", "TicketData"]) {
    w.outside(tab, (rows) => { rows.push({ id: "x" + tab }); });
    w.later(60);
    assert.equal(await w.rev(), r, tab + " is not the plan");
  }
});

test("an app write after an outside edit moves the revision itself; the look then only keeps the print", async () => {
  const w = world();
  const r0 = await w.rev();
  w.outside("Stops", () => { w.stop("planstop1101").title = "Changed by a script"; });
  const saved = await w.fake({ key: w.keys.Aron, action: "updateStop", args: { id: "planstop1102", patch: { title: "Dinner, later" } } });
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.equal(saved.rev, r0 + 1);
  w.later(60);
  assert.equal(await w.rev(), r0 + 1, "no second move for the same change");
  assert.equal(w.fake.props.PLAN_PRINT.split(":")[0], String(r0 + 1));
  w.later(60);
  assert.equal(await w.rev(), r0 + 1);
});

test("an edit written just after an app save, once the check after the save has looked, still moves the revision", async () => {
  const w = world();
  const r0 = await w.rev();
  w.later(5);
  const saved = await w.fake({ key: w.keys.Mika, action: "updateStop", args: { id: "planstop1102", patch: { title: "Dinner, later" } } });
  assert.equal(saved.rev, r0 + 1);
  w.later(3);
  w.fake.resetCalls();
  assert.equal(await w.rev(), r0 + 1, "8 s after the last look: not yet");
  assert.equal(w.fake.calls.planPrint_, undefined);
  w.later(2);
  assert.equal(await w.rev(), r0 + 1, "10 s: the revision moved, so this check looks at once, and only keeps the print");
  assert.equal(w.fake.calls.planPrint_, 1);
  assert.equal(w.fake.props.PLAN_PRINT.split(":")[0], String(r0 + 1));
  // The phones reload for the save now; a script writes just after.
  w.later(5);
  w.outside("Stops", () => { w.stop("planstop1101").title = "Changed by a script"; });
  w.later(15);
  assert.equal(await w.rev(), r0 + 1, "within the minute: no look");
  w.later(40);
  assert.equal(await w.rev(), r0 + 2, "a minute after the last look: moved once");
});

test("an app write alone never moves the revision twice", async () => {
  const w = world();
  const r0 = await w.rev();
  for (let i = 0; i < 3; i++) {
    const saved = await w.fake({ key: w.keys.Mika, action: "updateStop", args: { id: "planstop1101", patch: { title: "Senso-ji " + i } } });
    assert.equal(saved.rev, r0 + i + 1);
    w.later(60);
    assert.equal(await w.rev(), r0 + i + 1, "write " + i);
  }
});

test("the check key, the shared key and a refused key never look: no print, no property, no move", async () => {
  const w = world();
  w.fake.resetCalls();
  const writes = [];
  const set = w.fake.world.setProp_;
  w.fake.world.setProp_ = (k, v) => { writes.push(k); return set(k, v); };
  w.outside("Stops", () => { w.stop("planstop1101").title = "Changed by a script"; });
  for (const key of [w.fake.CHECK_KEY, SHARED, "a-wrong-key"]) {
    w.later(61);
    const r = await w.fake({ key, actor: "Mika", action: "rev", args: {} });
    if (key === "a-wrong-key") assert.equal(r.error, "bad_key");
    else assert.equal(r.rev, 0, key);
  }
  assert.equal(w.fake.calls.planPrint_, undefined);
  assert.deepEqual(writes, []);
  assert.equal(w.fake.props.PLAN_PRINT, undefined);
  assert.equal(w.fake.cache.PLAN_LOOK, undefined);
  // The release check's load is still a read too.
  const load = await w.fake({ key: w.fake.CHECK_KEY, action: "load", args: {} });
  assert.equal(load.ok, true);
  assert.equal(w.fake.props.PLAN_PRINT, undefined);
});

test("many phones within the minute: one print", async () => {
  const w = world();
  w.fake.resetCalls();
  await Promise.all([w.rev(w.keys.Aron), w.rev(w.keys.Mika), w.rev(w.keys.Aron), w.rev(w.keys.Mika)]);
  w.later(20);
  await w.rev(w.keys.Mika);
  w.later(20);
  await w.rev(w.keys.Aron);
  assert.equal(w.fake.calls.planPrint_, 1);
  w.later(20);
  await w.rev(w.keys.Aron);
  assert.equal(w.fake.calls.planPrint_, 2, "the next minute");
});

test("a busy lock skips the look until the next minute; the check still answers", async () => {
  let busy = false;
  const at = { ms: START };
  const fake = createFakeBackend({ ...SEED, ...PLAN }, { clock: () => new Date(at.ms).toISOString(), lockFails: () => busy });
  const key = fake.personKey("Aron");
  const rev = async () => (await fake({ key, action: "rev", args: {} })).rev;
  const r0 = await rev();
  fake.tables.Stops[0].title = "Changed by a script";
  busy = true;
  at.ms += 60000;
  assert.equal(await rev(), r0, "busy: skipped");
  busy = false;
  at.ms += 30000;
  assert.equal(await rev(), r0, "not again within the minute");
  at.ms += 30000;
  assert.equal(await rev(), r0 + 1, "the next look moves it");
});

test("a look that fails logs one fixed sentence, never the error, and the check answers", async () => {
  const w = world();
  const r0 = await w.rev();
  w.fake.world.planPrint_ = () => { throw new Error("boom: Requested entity was not found: sheetid_made_up_123"); };
  w.later(60);
  assert.equal(await w.rev(), r0);
  assert.deepEqual(w.fake.consoleLines, ["lookAtPlan_: skipped"]);
  assert.equal(w.fake.logged.length, 0);
  assert.equal(JSON.stringify(w.fake.props).includes("sheetid_made_up"), false);
});

test("no print kept yet (the first look after a release): the look keeps one and moves nothing", async () => {
  const w = world();
  await w.rev();
  delete w.fake.props.PLAN_PRINT;
  w.outside("Stops", () => { w.stop("planstop1101").title = "Changed by a script"; });
  w.later(60);
  const r = await w.rev();
  assert.equal(r, 0);
  assert.match(w.fake.props.PLAN_PRINT, /^0:[0-9a-f]{64}$/);
});
