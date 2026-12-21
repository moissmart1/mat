/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Meals (the meal line on each day's ticket), on the backend: the Meals tab,
// mealFromRow and mealsFromRows, who load sends them to, an older Sheet, and
// migrate. Through the fake backend (the real Actions.js and Pure.js). Every
// place here is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../backend/Pure.js");
const { createFakeBackend } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");

const KEY = "test-key";
const row = (over = {}) => ({ date: "2037-12-12", meal: "lunch", rank: "1", status: "", time: "", name: "Kiri Soba", name_jp: "霧そば", order: "Ten-zaru", walk: "4 min from the station", note: "Cash only", score: "3.6", maps_q: "霧そば 駅前", img: "", credit: "", why: "", ...over });
const MEALS = [
  row(),
  row({ rank: "2", name: "Tonkatsu Maru", name_jp: "とんかつ まる" }),
  row({ meal: "dinner", status: "included", time: "18:30", name: "At the inn", rank: "" }),
  row({ meal: "breakfast", name: "Kissa Hinode", name_jp: "喫茶 ひので" }),
];

function trip(over = {}) {
  const fake = createFakeBackend({ ...PLAN, meals: MEALS, ...over }, { clock: () => "2037-12-01T00:00:00.000Z" });
  const call = (action, args = {}, extra = {}) => fake({ key: KEY, actor: "Mika", action, args, ...extra });
  call.fake = fake;
  call.as = (name) => fake({ key: fake.personKey(name), action: "load", args: {} });
  return call;
}

test("the Meals tab: sixteen text columns in order", () => {
  assert.deepEqual(P.TABS.Meals, ["date", "meal", "rank", "status", "time", "name", "name_jp", "order", "walk", "note", "score", "maps_q", "img", "credit", "why", "place_id"]);
  for (const h of P.TABS.Meals) assert.equal(P.isTextColumn("Meals", h), true, h);
  assert.ok(P.PLAN_TABS_.includes("Meals"), "a hand edit moves the plan's print");
  const seeded = P.setupSeedRows();
  assert.equal((seeded.Meals || []).length, 0, "setup() seeds no meal");
});

test("mealFromRow: a bad date or meal is null; rank, status, time; text trimmed and cut", () => {
  assert.equal(P.mealFromRow(row({ date: "Dec 12" })), null);
  assert.equal(P.mealFromRow(row({ date: "" })), null);
  assert.equal(P.mealFromRow(row({ meal: "brunch" })), null);
  const m = P.mealFromRow(row({ meal: " Lunch ", rank: "2", time: "8:05", name: "  Kiri Soba  " }));
  assert.deepEqual([m.meal, m.rank, m.time, m.name, m.nameJp, m.mapsQ], ["lunch", 2, "08:05", "Kiri Soba", "霧そば", "霧そば 駅前"]);
  for (const r of ["", "1", "3", "x", "0"]) assert.equal(P.mealFromRow(row({ rank: r })).rank, 1, r);
  for (const st of ["included", "flight", "planned"]) assert.equal(P.mealFromRow(row({ status: " " + st.toUpperCase() })).status, st);
  assert.equal(P.mealFromRow(row({ status: "booked" })).status, "");
  assert.equal(P.mealFromRow(row({ time: "lunchtime" })).time, "");
  const long = P.mealFromRow(row({ name: "x".repeat(400), name_jp: "あ".repeat(100), maps_q: "q".repeat(300), note: "n".repeat(200), credit: "c".repeat(200) }));
  assert.deepEqual([long.name.length, long.nameJp.length, long.mapsQ.length, long.note.length, long.credit.length], [P.MEAL_MAX_, 60, 120, 160, 160]);
  // A hand-typed date cell (a Date) still reads as the day.
  assert.equal(P.mealFromRow(row({ date: new Date("2037-12-12T00:00:00Z") })).date, "2037-12-12");
});

test("mealFromRow: a photo only from Commons over https, with its credit", () => {
  const ok = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Made_up.jpg/640px-Made_up.jpg";
  assert.equal(P.mealFromRow(row({ img: ok, credit: "Photo: Someone, CC BY-SA 4.0" })).img, ok);
  assert.equal(P.mealFromRow(row({ img: ok })).credit, "");
  for (const bad of ["http://upload.wikimedia.org/x.jpg", "https://example.test/x.jpg", "javascript:alert(1)", "https://upload.wikimedia.org.evil.test/x.jpg", "https://upload.wikimedia.org/a b.jpg", ok + "x".repeat(500)]) {
    assert.equal(P.mealFromRow(row({ img: bad })).img, "", bad);
  }
});

test("mealsFromRows: by date, meal and rank; two picks a meal; a status row wins; a cap", () => {
  const out = P.mealsFromRows([
    row({ date: "2037-12-13", meal: "dinner", name: "Later Day" }),
    row({ meal: "dinner", rank: "2", name: "Second Dinner" }),
    row({ meal: "dinner", rank: "1", name: "First Dinner" }),
    row({ meal: "dinner", rank: "2", name: "Third Dinner" }),
    row({ meal: "breakfast", name: "Breakfast One" }),
    row({ meal: "lunch", name: "Lunch Pick" }),
    row({ meal: "lunch", status: "flight", name: "In the air" }),
    row({ meal: "nope" }),
  ]);
  assert.deepEqual(out.map((m) => [m.date, m.meal, m.name]), [
    ["2037-12-12", "breakfast", "Breakfast One"],
    ["2037-12-12", "lunch", "In the air"],
    ["2037-12-12", "dinner", "First Dinner"],
    ["2037-12-12", "dinner", "Second Dinner"],
    ["2037-12-13", "dinner", "Later Day"],
  ]);
  const many = [];
  for (let d = 1; d <= 28; d++) for (const meal of ["breakfast", "lunch", "dinner"]) for (const rank of ["1", "2"]) many.push(row({ date: "2037-12-" + String(d).padStart(2, "0"), meal, rank }));
  assert.equal(P.mealsFromRows(many).length, P.MEALS_MAX_);
  assert.deepEqual(P.mealsFromRows([]), []);
});

test("load: a person's own link has the meals, in order", async () => {
  const call = trip();
  const d = (await call.as("Aron")).data;
  assert.deepEqual(d.meals.map((m) => [m.meal, m.rank, m.name]), [["breakfast", 1, "Kissa Hinode"], ["lunch", 1, "Kiri Soba"], ["lunch", 2, "Tonkatsu Maru"], ["dinner", 1, "At the inn"]]);
  assert.deepEqual([d.meals[3].status, d.meals[3].time], ["included", "18:30"]);
});

test("load: no meals key for the check key, the shared key or the connector", async () => {
  const call = trip();
  assert.equal("meals" in (await call("load")).data, false, "shared key");
  assert.equal("meals" in (await call.fake({ key: call.fake.CHECK_KEY, action: "load", args: {} })).data, false, "check key");
  const viaClaude = await call.fake.claude("load");
  assert.equal(viaClaude.ok, true);
  assert.equal("meals" in viaClaude.data, false, "connector");
  // Nothing written, nothing logged.
  assert.equal(call.fake.tables.Log.filter((r) => /meal/i.test(r.kind || "")).length, 0);
});

test("an older Sheet (no Meals tab): no key; migrate adds the tab with its headers and is safe to run twice", async () => {
  const call = trip({ meals: [], missingTabs: ["Meals"] });
  assert.equal("meals" in (await call.as("Mika")).data, false);
  const m = await call("migrate");
  assert.deepEqual(m.data.added, P.TABS.Meals.map((h) => "Meals." + h));
  const again = await call("migrate");
  assert.deepEqual(again.data.added, []);
  assert.deepEqual((await call.as("Mika")).data.meals, [], "an empty tab: an empty list");
});

test("a formula-looking cell comes out as text", async () => {
  const call = trip({ meals: [row({ name: "=1+1", note: "+81 call ahead" })] });
  const m = (await call.as("Mika")).data.meals[0];
  assert.deepEqual([m.name, m.note], ["=1+1", "+81 call ahead"]);
  assert.equal(call.fake.tables.Meals[0].name, "'=1+1", "stored escaped, as every tab");
});

test("why: read, trimmed, cut at 240; a missing why is empty", () => {
  assert.equal(P.MEAL_WHY_MAX_, 240);
  assert.equal(P.mealFromRow(row({ why: "  Locals queue here at noon  " })).why, "Locals queue here at noon");
  assert.equal(P.mealFromRow(row({ why: "w".repeat(400) })).why.length, 240);
  assert.equal(P.mealFromRow(row({ why: undefined })).why, "");
  const { why, ...noWhy } = row();
  assert.equal(P.mealFromRow(noWhy).why, "");
});

test("migrate: the Meals tab gets sixteen headers ending in place_id, twice is safe", async () => {
  const call = trip({ meals: [], missingTabs: ["Meals"] });
  const m = await call("migrate");
  assert.equal(m.data.added.filter((a) => a.startsWith("Meals.")).length, 16);
  assert.equal(P.TABS.Meals.length, 16);
  assert.equal(P.TABS.Meals[14], "why");
  assert.equal(P.TABS.Meals[15], "place_id");
  assert.equal(m.data.added[m.data.added.length - 1], "Meals.place_id");
  assert.deepEqual((await call("migrate")).data.added, []);
  // A Sheet that has the tab but not the column (version 98's): migrate adds just that one.
  const old = trip({ missingColumns: ["Meals.place_id"] });
  assert.deepEqual((await old("migrate")).data.added, ["Meals.place_id"]);
  assert.deepEqual((await old.as("Mika")).data.meals.map((x) => x.placeId), ["", "", "", ""]);
});

test("mealFromRow: placeId only for a well-formed id, trimmed", () => {
  const id = "ChIJmadeupKiriSoba0000000001";
  assert.equal(P.mealFromRow(row({ place_id: id })).placeId, id);
  assert.equal(P.mealFromRow(row({ place_id: "  " + id + "  " })).placeId, id);
  assert.equal(P.mealFromRow(row({ place_id: "ChIJ-made_up-12" })).placeId, "ChIJ-made_up-12");
  for (const bad of ["", "short", "has space in it", "places/" + id, "https://maps.google.com/?q=" + id, "x".repeat(301), "=HYPERLINK(1)"]) {
    assert.equal(P.mealFromRow(row({ place_id: bad })).placeId, "", bad);
  }
  const { place_id, ...old } = row();
  assert.equal(P.mealFromRow(old).placeId, "", "an older row without place_id");
});
