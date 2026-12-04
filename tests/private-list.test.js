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

test("#136: a stay's entry (the door code) is on the private list: its first line, the digits in it, and each long line after it", () => {
  const out = privateStrings({ people: trip.people, stays: [{ id: "y1", entry: "4271 #\nKey box left of the door.\nDoor" }, { id: "y2", entry: "" }, { id: "y3" }, { id: "y4", entry: "8806" }] }, {});
  assert.ok(out.has("4271 #"));
  assert.ok(out.has("4271"), "the code alone");
  assert.ok(out.has("Key box left of the door."));
  assert.equal(out.has("Door"), false, "a short common word would stop every release");
  assert.ok(out.has("8806"));
  assert.equal(out.has(""), false);
});
