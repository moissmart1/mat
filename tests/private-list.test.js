/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// scripts/private.mjs: the private list the release scan checks against
// holds each ticket's booking reference and name on the booking (tickets,
// fix round 1, I4). Made-up data only.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, chmodSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { privateStrings, loadProblem, readExtra, mergeExtra, CHECK_BLANKED, EXTRA_NAME } from "../scripts/private.mjs";

const trip = {
  people: [{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }],
  stops: [
    { id: "s1", tkRef: "TEST-4401", tkName: "MADE UP PERSON" },
    { id: "s2", tkRef: "R2D2", tkName: "TESS" },
    { id: "s3", tkRef: "", tkName: "" },
    { id: "s4" },
  ],
};

test("I4: booking references and names on bookings are on the private list", () => {
  const out = privateStrings(trip, {});
  assert.ok(out.has("TEST-4401"));
  assert.ok(out.has("R2D2"), "a short ref of four characters too");
  assert.ok(out.has("MADE UP PERSON"));
});

test("I4: a name on a booking that is only a trip person's first name is not listed (it is in the public code)", () => {
  const out = privateStrings(trip, {});
  assert.equal([...out].some((s) => s.toLowerCase() === "tess"), false);
  assert.equal(out.has(""), false);
});

test("a stay's booking reference, name on the booking and room are on the private list", () => {
  const out = privateStrings({ people: trip.people, stays: [{ id: "y1", tkRef: "TSB-4827-KQ", tkName: "M. EXAMPLE", tkRoom: "Room 204 east" }, { id: "y2", tkRef: "", tkName: "Aron" }, { id: "y3" }] }, {});
  assert.ok(out.has("TSB-4827-KQ"));
  assert.ok(out.has("M. EXAMPLE"));
  assert.ok(out.has("Room 204 east"));
  assert.equal([...out].some((s) => s.toLowerCase() === "aron"), false);
});

test("#88: a stay's address for forms and its phone are on the private list", () => {
  const out = privateStrings({ people: trip.people, stays: [{ id: "y1", name: "Example Inn", addressEn: "9-9-9 Example-cho, Sample-ku", phone: "03-5550-0000" }, { id: "y2", addressEn: "", phone: "" }] }, {});
  assert.ok(out.has("9-9-9 Example-cho, Sample-ku"));
  assert.ok(out.has("03-5550-0000"));
  assert.equal(out.has(""), false);
});

test("#101: a load with no Sheet address (not the owner's key) is refused, so the Sheet's id is never quietly left off the list", () => {
  assert.match(loadProblem({ ok: true, data: { sheetUrl: "" } }), /not the owner’s/);
  assert.match(loadProblem({ ok: true, data: {} }), /not the owner’s/);
  assert.match(loadProblem({ ok: false, error: "bad_key" }), /did not answer \(bad_key\)/);
  assert.match(loadProblem(null), /did not answer \(no answer\)/);
  assert.equal(loadProblem({ ok: true, data: { sheetUrl: "https://example.test/spreadsheets/d/" + "a".repeat(30) + "/edit" } }), "");
});

test("#136, fix round 1 I2: a stay's entry: its first line from 6 letters and every run of 6+ digits in any line; a 4 or 5 digit code is not listed", () => {
  const out = privateStrings({ people: trip.people, stays: [
    { id: "y1", entry: "4271 #\nKey box left of the door." },
    { id: "y2", entry: "Gate 482913 then\nside door 730215" },
    { id: "y3", entry: "8806" },
    { id: "y4", entry: "Key box\n55012" },
    { id: "y5", entry: "" },
    { id: "y6" },
  ] }, {});
  assert.ok(out.has("4271 #"), "a first line of 6");
  assert.equal(out.has("4271"), false, "4 digits alone are not scanned for");
  assert.equal(out.has("Key box left of the door."), false, "lines after the first are not listed");
  assert.ok(out.has("Gate 482913 then"));
  assert.ok(out.has("482913"));
  assert.ok(out.has("730215"), "digits on a later line too");
  assert.equal(out.has("8806"), false);
  assert.equal(out.has("Key box"), false, "fix round 2 R2: words alone are no code");
  assert.equal(out.has("55012"), false, "5 digits are not scanned for");
  assert.equal(out.has(""), false);
});

test("#136, fix round 2 R2: a first line of words only is never listed, however long; one with a digit is", () => {
  const out = privateStrings({ people: trip.people, stays: [{ id: "y1", entry: "Lockbox by the gate\nCode in the app" }, { id: "y2", entry: "Box 12 #\nthen up" }] }, {});
  assert.equal(out.has("Lockbox by the gate"), false);
  assert.ok(out.has("Box 12 #"));
});

test("meals: every pick's name, Japanese name and Maps words are on the private list", () => {
  const out = privateStrings({ people: trip.people, meals: [
    { date: "2037-12-12", meal: "lunch", status: "", name: "Kiri Soba", nameJp: "霧そば屋本店", mapsQ: "霧そば 原宿" },
    { date: "2037-12-12", meal: "dinner", status: "", name: "Yakitori Sumika", nameJp: "焼鳥 すみか", mapsQ: "" },
    { date: "2037-12-14", meal: "dinner", status: "planned", name: "Crab at the made-up market", nameJp: "", mapsQ: "" },
    { date: "2037-12-14", meal: "breakfast", status: "included", name: "Ryokan", nameJp: "", mapsQ: "" },
  ] }, {});
  for (const s of ["Kiri Soba", "霧そば屋本店", "霧そば 原宿", "Yakitori Sumika", "焼鳥 すみか", "Crab at the made-up market"]) assert.ok(out.has(s), s);
  assert.equal(out.has("Ryokan"), false, "a no-pick meal's short words are not a place");
});

test("meals: add's floor leaves out a Japanese name of two or three characters (too short to scan for)", () => {
  const out = privateStrings({ people: trip.people, meals: [{ date: "2037-12-12", meal: "lunch", name: "Kirishima", nameJp: "霧や", mapsQ: "" }, { date: "2037-12-12", meal: "dinner", name: "Sumika", nameJp: "すみか", mapsQ: "" }] }, {});
  assert.equal(out.has("霧や"), false);
  assert.equal(out.has("すみか"), false);
  assert.ok(out.has("Kirishima"));
  assert.ok(out.has("Sumika"), "a Latin name of six letters is listed");
});

// ---- the local private file (private-extra.json): what the check key's load blanks ----

const MADE_UP_ID = "Z".repeat(12) + "made-up_id-0000000";
const extraFile = (body, mode = 0o600) => {
  const dir = mkdtempSync(join(tmpdir(), "mat-extra-"));
  const file = join(dir, EXTRA_NAME);
  if (body !== undefined) {
    writeFileSync(file, typeof body === "string" ? body : JSON.stringify(body));
    chmodSync(file, mode);
  }
  return { file, done: () => rmSync(dir, { recursive: true, force: true }) };
};

test("private-extra: an absent file says where it goes and what it must hold", () => {
  const f = extraFile(undefined);
  try {
    const r = readExtra(f.file);
    assert.equal(r.absent, true);
    assert.ok(r.problem.includes(f.file));
    assert.match(r.problem, /mode 600/);
    assert.match(r.problem, /sheetId and people are required/);
  } finally { f.done(); }
});

test("private-extra: a file others can read is refused; 600 and 400 are taken", () => {
  for (const mode of [0o644, 0o640, 0o604, 0o660]) {
    const f = extraFile({ sheetId: MADE_UP_ID, people: [] }, mode);
    try {
      const r = readExtra(f.file);
      assert.equal(r.extra, undefined, mode.toString(8));
      assert.match(r.problem, new RegExp("mode " + mode.toString(8)));
      assert.match(r.problem, /chmod 600/);
    } finally { f.done(); }
  }
  for (const mode of [0o600, 0o400]) {
    const f = extraFile({ sheetId: MADE_UP_ID, people: [] }, mode);
    try { assert.ok(readExtra(f.file).extra, mode.toString(8)); } finally { f.done(); }
  }
});

test("private-extra: bad JSON, a list, no sheetId, a short sheetId, no people, a section that is no list: each refused by name, no value said", () => {
  const cases = [
    ["{ not json", /not valid JSON/],
    [[1, 2], /one JSON object/],
    [{ people: [] }, /sheetId/],
    [{ sheetId: "short-made-up", people: [] }, /sheetId/],
    [{ sheetId: MADE_UP_ID }, /people/],
    [{ sheetId: MADE_UP_ID, people: [], stays: { id: "y1" } }, /stays \(must be a list of objects\)/],
    [{ sheetId: MADE_UP_ID, people: ["Mika"] }, /people \(must be a list of objects\)/],
  ];
  for (const [body, re] of cases) {
    const f = extraFile(body);
    try {
      const r = readExtra(f.file);
      assert.equal(r.extra, undefined);
      assert.match(r.problem, re);
      assert.equal(r.problem.includes("short-made-up"), false, "never says a value");
    } finally { f.done(); }
  }
});

// A check key's load, blanked as backend/Actions.js load_ blanks it.
const checkLoad = () => ({
  sheetUrl: "",
  people: [{ name: "Mika", etransfer: "", photo: "" }, { name: "Aron", etransfer: "", photo: "" }],
  stops: [{ id: "s1", tkRef: "", tkName: "", link: "https://example.test/made-up-stop-link" }],
  stays: [{ id: "y1", name: "Example Inn Made Up", tkRef: "", tkName: "", tkRoom: "Room 9 made up", entry: "" }],
  todos: [{ id: "t1", link: "" }],
});

test("private-extra: the file fills what the check key's load blanked, and the list holds it", () => {
  const extra = {
    sheetId: MADE_UP_ID,
    people: [{ name: "mika", etransfer: "mika@example.test", photo: "https://example.test/made-up-photo-of-mika" }, { name: "Aron", etransfer: "" }],
    stops: [{ id: "s1", tkRef: "TEST-9001", tkName: "MADE UP BOOKER" }],
    stays: [{ id: "y1", tkRef: "STAY-7788", tkName: "A. EXAMPLE", entry: "Gate 918273 then left" }],
    todos: [{ id: "t1", link: "https://example.test/made-up-booking" }],
    meals: [{ name: "Made Up Soba House", nameJp: "架空そば本店", mapsQ: "架空そば 駅前", status: "" }],
  };
  const load = checkLoad();
  const { data, gaps, missing, uncovered } = mergeExtra(load, extra);
  assert.equal(load.people[0].etransfer, "", "the load is not changed");
  assert.deepEqual(gaps, []);
  assert.deepEqual(missing, []);
  assert.deepEqual(uncovered, []);
  const out = privateStrings(data, {});
  for (const s of [MADE_UP_ID, "mika@example.test", "https://example.test/made-up-photo-of-mika", "TEST-9001", "MADE UP BOOKER", "STAY-7788", "A. EXAMPLE", "Gate 918273 then left", "918273", "https://example.test/made-up-booking", "https://example.test/made-up-stop-link", "Example Inn Made Up", "Room 9 made up"]) assert.ok(out.has(s), s);
  assert.equal(data.people.length, 2, "people match by name, any case: none added");
});

test("private-extra: what the load has is kept; an item with no match in the load is added", () => {
  const load = checkLoad();
  load.stays[0].tkRef = "FROM-LOAD-1";
  const { data } = mergeExtra(load, { sheetId: MADE_UP_ID, people: [{ name: "Tess", etransfer: "tess@example.test" }], stays: [{ id: "y1", tkRef: "FROM-FILE-1" }, { id: "y9", tkRef: "GONE-STAY-42" }] });
  assert.equal(data.stays[0].tkRef, "FROM-LOAD-1");
  const out = privateStrings(data, {});
  assert.ok(out.has("GONE-STAY-42"));
  assert.ok(out.has("tess@example.test"));
  assert.equal(out.has("FROM-FILE-1"), false);
});

test("private-extra: the check key's load has no meals: with none in the file either, meals is missing (the build stops); with them, the list holds them", () => {
  const without = mergeExtra(checkLoad(), { sheetId: MADE_UP_ID, people: [] });
  assert.deepEqual(without.missing, ["meals"]);
  assert.ok(without.gaps.includes("meals' names"));
  const withMeals = mergeExtra(checkLoad(), { sheetId: MADE_UP_ID, people: [], meals: [
    { name: "Kiri Made-Up Ramen", nameJp: "霧らーめん架空店", mapsQ: "霧らーめん 架空", status: "" },
    { name: "Ryokan", nameJp: "", mapsQ: "", status: "included" },
    { name: "Planned crab dinner made up", status: "planned" },
  ] });
  assert.deepEqual(withMeals.missing, []);
  const out = privateStrings(withMeals.data, {});
  for (const s of ["Kiri Made-Up Ramen", "霧らーめん架空店", "霧らーめん 架空", "Planned crab dinner made up"]) assert.ok(out.has(s), s);
  assert.equal(out.has("Ryokan"), false, "a no-pick meal keeps the 8-letter floor");
});

test("meals: a meal on a flight has the app's own words, never a place: its name is not listed, however long", () => {
  const out = privateStrings({ people: [], meals: [{ date: "2037-12-20", meal: "lunch", status: "flight", name: "On the made-up plane", nameJp: "", mapsQ: "" }] }, {});
  assert.equal(out.has("On the made-up plane"), false);
});

test("private-extra: a section in neither the load nor the file is missing; one in the load is not", () => {
  const load = checkLoad();
  delete load.todos;
  delete load.stays;
  assert.deepEqual(mergeExtra(load, { sheetId: MADE_UP_ID, people: [], meals: [] }).missing, ["stays", "todos"]);
  assert.deepEqual(mergeExtra(load, { sheetId: MADE_UP_ID, people: [], meals: [], stays: [], todos: [] }).missing, []);
  assert.deepEqual(mergeExtra({ ...checkLoad(), meals: [] }, { sheetId: MADE_UP_ID, people: [] }).missing, [], "an owner load with meals needs none in the file");
});

test("private-extra: each stay and each booked stop of the load that the file does not name is listed as uncovered", () => {
  const load = {
    people: [],
    stops: [
      { id: "s1", booked: true },
      { id: "s2", booked: false, tkPeople: "Mika, Aron" },
      { id: "s3", booked: false, tkSeat: "Car 9 seat 9A" },
      { id: "s4", booked: false },
      { id: "s5", booked: true, deleted: true },
    ],
    stays: [{ id: "y1" }, { id: "y2" }, { id: "y3", deleted: true }],
    todos: [],
    meals: [],
  };
  const { uncovered } = mergeExtra(load, { sheetId: MADE_UP_ID, people: [], stops: [{ id: "s2", tkRef: "" }], stays: [{ id: "y2", tkRef: "MADE-UP-1" }] });
  assert.deepEqual(uncovered.sort(), ["booked stop s1", "booked stop s3", "stay y1"]);
});

test("private-extra: the backend sends meals only to a person's own link (so the check key's load has none)", () => {
  const src = readFileSync(new URL("../backend/Actions.js", import.meta.url), "utf8");
  assert.match(src, /holder\.kind === "person"\) data\.meals = /);
  assert.ok(CHECK_BLANKED.meals.name && CHECK_BLANKED.meals.nameJp && CHECK_BLANKED.meals.mapsQ);
});

test("private-extra: Before items' booking links with no id are added and listed; a link under 12 letters is not; the gap goes", () => {
  const extra = { sheetId: MADE_UP_ID, people: [], todos: [{ link: "https://booking.example.test/made-up/stay?in=2037-12-12" }, { link: "https://x.t" }] };
  const { data, gaps } = mergeExtra(checkLoad(), extra);
  const out = privateStrings(data, {});
  assert.ok(out.has("https://booking.example.test/made-up/stay?in=2037-12-12"));
  assert.equal(out.has("https://x.t"), false);
  assert.equal(gaps.includes("Before items' booking links"), false);
});

test("private-extra: the Sheet's address from the owner's load is kept over the file's id", () => {
  const load = { ...checkLoad(), sheetUrl: "https://example.test/spreadsheets/d/" + "b".repeat(30) + "/edit" };
  const { data } = mergeExtra(load, { sheetId: MADE_UP_ID, people: [] });
  assert.equal(data.sheetUrl, load.sheetUrl);
});

test("private-extra: every field the check key blanks that the file carries for no item is named as a gap", () => {
  const { gaps } = mergeExtra(checkLoad(), { sheetId: MADE_UP_ID, people: [{ name: "Mika", etransfer: "m@example.test" }], stays: [{ id: "y1", tkRef: "X-1", tkName: "" }] });
  const all = Object.values(CHECK_BLANKED).flatMap((o) => Object.values(o));
  const want = all.filter((w) => !["e-Transfer addresses", "stays' booking references", "stays' names on bookings"].includes(w));
  assert.deepEqual([...gaps].sort(), want.sort());
  assert.ok(gaps.includes("stays' entry (how to get in)"));
  assert.ok(gaps.includes("stops' booking references"));
});

test("private-extra: CHECK_BLANKED covers every field the backend's load blanks under the check key that the list reads", () => {
  const src = readFileSync(new URL("../backend/Actions.js", import.meta.url), "utf8");
  const at = src.indexOf("function load_(");
  const load = src.slice(at, at + 6000);
  for (const [section, field] of [["people", "etransfer"], ["people", "photo"], ["stops", "tkRef"], ["stops", "tkName"], ["stays", "tkRef"], ["stays", "tkName"], ["stays", "entry"], ["todos", "link"]]) {
    assert.ok(new RegExp("\\." + field + ' = ""').test(load), "the backend blanks " + field);
    assert.ok(CHECK_BLANKED[section][field], section + "." + field);
  }
});

test("a booking link that is only a site's front page is not private; a deeper one is", () => {
  const out = [...privateStrings({ todos: [
    { id: "t1", link: "https://www.example-air.com/" },
    { id: "t2", link: "https://www.example-air.com" },
    { id: "t3", link: "https://www.example-air.com/manage?pnr=ZZ9QX7" },
  ] }, {})];
  assert.ok(!out.includes("https://www.example-air.com/"));
  assert.ok(!out.includes("https://www.example-air.com"));
  assert.ok(out.includes("https://www.example-air.com/manage?pnr=ZZ9QX7"));
});
