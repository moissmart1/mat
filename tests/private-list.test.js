/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// scripts/private.mjs: the private list the release scan checks against
// holds each ticket's booking reference and name on the booking (tickets,
// fix round 1, I4). Made-up data only.
import test from "node:test";
import assert from "node:assert/strict";
import { privateStrings, loadProblem } from "../scripts/private.mjs";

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
