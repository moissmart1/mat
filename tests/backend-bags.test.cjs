/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Bags (a flight's allowance and cut-offs on its stub), on the backend: the
// Bags tab, bagFromRow and bagsFromRows, who load sends them to, an older
// Sheet, and migrate. Through the fake backend. Every flight and number here is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../backend/Pure.js");
const { createFakeBackend } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");

const KEY = "test-key";
const row = (over = {}) => ({ flight: "ZZ204", date: "", who: "", cabin_kg: "7", cabin_pcs: "2 pieces", cabin_size: "56 × 36 × 23 cm + 1 small item", checked_kg: "20", checked_pcs: "1 piece", board: "in the 20 kg", board_note: "Oversize desk, not the belt.", drop_min: "30", checkin_min: "30", gate_min: "15", where: "Main terminal, floor 2", notes: "", checked_on: "2037-12-01", ...over });
const BAGS = [row(), row({ who: "Tess", checked_kg: "0" })];

function trip(over = {}) {
  const fake = createFakeBackend({ ...PLAN, bags: BAGS, ...over }, { clock: () => "2037-12-01T00:00:00.000Z" });
  const call = (action, args = {}, extra = {}) => fake({ key: KEY, actor: "Mika", action, args, ...extra });
  call.fake = fake;
  call.as = (name) => fake({ key: fake.personKey(name), action: "load", args: {} });
  return call;
}

test("the Bags tab: sixteen text columns in order", () => {
  assert.deepEqual(P.TABS.Bags, ["flight", "date", "who", "cabin_kg", "cabin_pcs", "cabin_size", "checked_kg", "checked_pcs", "board", "board_note", "drop_min", "checkin_min", "gate_min", "where", "notes", "checked_on"]);
  for (const h of P.TABS.Bags) assert.equal(P.isTextColumn("Bags", h), true, h);
  assert.ok(P.PLAN_TABS_.includes("Bags"), "a hand edit moves the plan's print");
  assert.equal((P.setupSeedRows().Bags || []).length, 0, "setup() seeds no bag row");
});

test("bagFromRow: a blank flight is null; the flight is in its compared form", () => {
  assert.equal(P.bagFromRow(row({ flight: "" })), null);
  assert.equal(P.bagFromRow(row({ flight: "no number" })), null);
  assert.equal(P.bagFromRow(row({ flight: "zz 0204" })).flight, "ZZ204");
  assert.equal(P.bagFromRow(row({ flight: "gk 0104" })).flight, "GK104");
});

test("bagFromRow: kg, minutes, dates and text are cleaned cell by cell", () => {
  const b = P.bagFromRow(row());
  assert.deepEqual([b.cabinKg, b.checkedKg, b.dropMin, b.checkinMin, b.gateMin], ["7", "20", 30, 30, 15]);
  assert.equal(P.bagFromRow(row({ cabin_kg: "7.5" })).cabinKg, "7.5");
  assert.equal(P.bagFromRow(row({ checked_kg: "0" })).checkedKg, "0", "0 stays 0: none on this fare");
  for (const bad of ["seven", "7.55", "-1", "1234", "7 kg"]) assert.equal(P.bagFromRow(row({ cabin_kg: bad })).cabinKg, "", bad);
  assert.equal(P.bagFromRow(row({ checked_kg: "" })).checkedKg, "", "blank = not known");
  assert.equal(P.bagFromRow(row({ drop_min: "999" })).dropMin, "");
  assert.equal(P.bagFromRow(row({ drop_min: "300" })).dropMin, 300);
  assert.equal(P.bagFromRow(row({ drop_min: "0" })).dropMin, 0);
  assert.equal(P.bagFromRow(row({ drop_min: "soon" })).dropMin, "");
  assert.equal(P.bagFromRow(row({ gate_min: "" })).gateMin, "");
  assert.equal(P.bagFromRow(row({ date: "Dec 12" })).date, "");
  assert.equal(P.bagFromRow(row({ date: "2037-12-12" })).date, "2037-12-12");
  assert.equal(P.bagFromRow(row({ checked_on: "yesterday" })).checkedOn, "");
  const long = P.bagFromRow(row({ who: "w".repeat(80), cabin_pcs: "p".repeat(200), board: "b".repeat(200), where: "x".repeat(300) }));
  assert.deepEqual([long.who.length, long.cabinPcs.length, long.board.length, long.where.length], [40, 80, 80, 140]);
});

test("bagFromRow: notes, at most four, a ! note is hot, the mark is up to four characters", () => {
  const n = P.bagFromRow(row({ notes: "!計量: Weighed at the gate.\nTip: Arrive early\nA line with no mark\nThis mark is far too long: so the whole line is text\nfifth\nsixth" })).notes;
  assert.equal(n.length, 4);
  assert.deepEqual(n[0], { mark: "計量", text: "Weighed at the gate.", hot: true });
  assert.deepEqual(n[1], { mark: "Tip", text: "Arrive early", hot: false });
  assert.deepEqual(n[2], { mark: "", text: "A line with no mark", hot: false });
  assert.deepEqual(n[3], { mark: "", text: "This mark is far too long: so the whole line is text", hot: false });
  assert.deepEqual(P.bagFromRow(row({ notes: "" })).notes, []);
  assert.equal(P.bagFromRow(row({ notes: "n: " + "t".repeat(300) })).notes[0].text.length, 140);
});

test("bagFromRow: a full-width colon marks a note too; checked_on must be a real month and day", () => {
  const n = P.bagFromRow(row({ notes: "計量：Weighed at the gate." })).notes;
  assert.deepEqual(n, [{ mark: "計量", text: "Weighed at the gate.", hot: false }]);
  assert.equal(P.bagFromRow(row({ checked_on: "2037-12-01" })).checkedOn, "2037-12-01");
  for (const bad of ["2037-13-01", "2037-00-10", "2037-12-00", "2037-12-32", "2037-99-99"]) assert.equal(P.bagFromRow(row({ checked_on: bad })).checkedOn, "", bad);
});

test("bagsFromRows: sheet order, a blank flight dropped, a cap", () => {
  const out = P.bagsFromRows([row({ flight: "ZZ1" }), row({ flight: "" }), row({ flight: "ZZ2" })]);
  assert.deepEqual(out.map((b) => b.flight), ["ZZ1", "ZZ2"]);
  const many = Array.from({ length: P.BAGS_MAX_ + 20 }, () => row());
  assert.equal(P.bagsFromRows(many).length, P.BAGS_MAX_);
  assert.deepEqual(P.bagsFromRows([]), []);
});

test("load: a person's own link has the bags", async () => {
  const d = (await trip().as("Aron")).data;
  assert.deepEqual(d.bags.map((b) => [b.flight, b.who, b.checkedKg]), [["ZZ204", "", "20"], ["ZZ204", "Tess", "0"]]);
});

test("load: no bags key for the check key, the shared key, the connector or a viewer", async () => {
  const call = trip();
  assert.equal("bags" in (await call("load")).data, false, "shared key");
  assert.equal("bags" in (await call.fake({ key: call.fake.CHECK_KEY, action: "load", args: {} })).data, false, "check key");
  const viaClaude = await call.fake.claude("load");
  assert.equal(viaClaude.ok, true);
  assert.equal("bags" in viaClaude.data, false, "connector");
  const viewer = await call.fake({ key: call.fake.viewerKey("Tess"), action: "load", args: {} });
  assert.equal(viewer.ok, true);
  assert.equal("bags" in viewer.data, false, "viewer");
  assert.equal(call.fake.tables.Log.filter((r) => /bag/i.test(r.kind || "")).length, 0, "nothing logged");
});

test("an older Sheet (no Bags tab): no key; migrate adds the tab and is safe twice", async () => {
  const call = trip({ bags: [], missingTabs: ["Bags"] });
  assert.equal("bags" in (await call.as("Mika")).data, false);
  const m = await call("migrate");
  assert.deepEqual(m.data.added, P.TABS.Bags.map((h) => "Bags." + h));
  assert.deepEqual((await call("migrate")).data.added, []);
  assert.deepEqual((await call.as("Mika")).data.bags, [], "an empty tab: an empty list");
});

test("a formula-looking cell comes out as text", async () => {
  const call = trip({ bags: [row({ where: "=1+1", board: "+81 desk" })] });
  const b = (await call.as("Mika")).data.bags[0];
  assert.deepEqual([b.where, b.board], ["=1+1", "+81 desk"]);
  assert.equal(call.fake.tables.Bags[0].where, "'=1+1", "stored escaped, as every tab");
});
