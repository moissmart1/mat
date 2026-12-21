/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// js/meals.js: the meal line's pure part. Made-up places only.
import test from "node:test";
import assert from "node:assert/strict";
import { MEALS, LABEL, ENDS, mealsFor, mealNow, walkShort, boxWords, mapsUrl, boxLabel, photoOf, photoCredit } from "../js/meals.js";

const D = "2037-12-12";
const pick = (over = {}) => ({ date: D, meal: "lunch", rank: 1, status: "", time: "", name: "Kiri Soba", nameJp: "霧そば", order: "Ten-zaru", walk: "4 min from the station", note: "Cash only", score: "3.6", mapsQ: "", why: "", ...over });

test("the three meals, their words and when each is over", () => {
  assert.deepEqual(MEALS, ["breakfast", "lunch", "dinner"]);
  assert.deepEqual(LABEL.lunch, ["昼食", "Lunch"]);
  assert.deepEqual(ENDS, { breakfast: 630, lunch: 900, dinner: 1320 });
});

test("mealsFor: null for a day with no rows; three entries in order; picks, status, empty", () => {
  assert.equal(mealsFor([], D), null);
  assert.equal(mealsFor([pick({ date: "2037-12-13" })], D), null);
  assert.equal(mealsFor(undefined, D), null);
  const out = mealsFor([
    pick({ meal: "dinner", status: "included", time: "18:30", name: "At the inn" }),
    pick({ rank: 2, name: "Tonkatsu Maru" }),
    pick(),
  ], D);
  assert.deepEqual(out.map((e) => e.meal), MEALS);
  assert.deepEqual(out[0], { meal: "breakfast", status: "", time: "", name: "", picks: [], empty: true });
  assert.deepEqual(out[1].picks.map((p) => p.name), ["Kiri Soba", "Tonkatsu Maru"], "rank 1 first");
  assert.equal(out[1].name, "Kiri Soba");
  assert.deepEqual([out[2].status, out[2].time, out[2].picks], ["included", "18:30", []]);
});

const ID = "ChIJmadeupKiriSoba0000000001";

test("pickOf has no img or credit; placeId only when well formed", () => {
  const p = mealsFor([pick({ img: "https://upload.wikimedia.org/x.jpg", credit: "Someone, CC0", placeId: ID })], D)[1].picks[0];
  assert.equal("img" in p, false);
  assert.equal("credit" in p, false);
  assert.equal(p.placeId, ID);
  for (const bad of [undefined, "", "short", "has a space here", "places/" + ID, "x".repeat(301), 12345678901]) {
    assert.equal(mealsFor([pick({ placeId: bad })], D)[1].picks[0].placeId, "", String(bad));
  }
});

test("mealNow: only today; 10:29 breakfast, 10:30 lunch; 22:00 all past; other days nothing", () => {
  assert.deepEqual(mealNow("used", 700), { next: null, past: [] }, "a day before today");
  assert.deepEqual(mealNow("ahead", 700), { next: null, past: [] });
  assert.deepEqual(mealNow("today", 629), { next: "breakfast", past: [] });
  assert.deepEqual(mealNow("today", 630), { next: "lunch", past: ["breakfast"] });
  assert.deepEqual(mealNow("today", 700), { next: "lunch", past: ["breakfast"] });
  assert.deepEqual(mealNow("today", 900), { next: "dinner", past: ["breakfast", "lunch"] });
  assert.deepEqual(mealNow("today", 1320), { next: null, past: ["breakfast", "lunch", "dinner"] });
  assert.deepEqual(mealNow("today", 120), { next: "breakfast", past: [] }, "02:00, still today's ticket by dayState");
  assert.deepEqual(mealNow("today", null), { next: null, past: [] });
});

test("a status meal can be next", () => {
  const day = mealsFor([pick({ meal: "breakfast", status: "included", time: "07:30", name: "" })], D);
  assert.equal(mealNow("today", 400).next, day[0].meal);
  assert.deepEqual(boxWords(day[0]), { main: "With the room", sub: "07:30" });
});

test("walkShort", () => {
  assert.equal(walkShort("4 min from Kumo Stn"), "4 min");
  assert.equal(walkShort("About 1 min from the gate"), "1 min");
  assert.equal(walkShort("12min walk"), "12min");
  assert.equal(walkShort("Across the road"), "");
  assert.equal(walkShort(undefined), "");
});

test("boxWords: picks, the three statuses, an empty meal", () => {
  const two = mealsFor([pick(), pick({ rank: 2, name: "Tonkatsu Maru" })], D)[1];
  assert.deepEqual(boxWords(two), { main: "Kiri Soba", sub: "4 min · 2 picks" });
  const one = mealsFor([pick({ walk: "Next door" })], D)[1];
  assert.deepEqual(boxWords(one), { main: "Kiri Soba", sub: "" });
  for (const [status, main] of [["included", "With the room"], ["flight", "In flight"], ["planned", "Planned"]]) {
    assert.deepEqual(boxWords({ meal: "dinner", status, time: "", picks: [] }), { main, sub: "" });
  }
  assert.deepEqual(boxWords({ meal: "lunch", status: "", time: "", picks: [], empty: true }), { main: "", sub: "" });
});

test("mapsUrl: the Maps words, else the Japanese name, else the name; Japanese encoded", () => {
  const base = "https://www.google.com/maps/search/?api=1&query=";
  assert.equal(mapsUrl({ mapsQ: "霧そば 駅前", nameJp: "x", name: "y" }), base + encodeURIComponent("霧そば 駅前"));
  assert.equal(mapsUrl({ mapsQ: "", nameJp: "霧そば", name: "Kiri Soba" }), base + "%E9%9C%A7%E3%81%9D%E3%81%B0");
  assert.equal(mapsUrl({ mapsQ: " ", nameJp: "", name: "Kiri Soba & Co" }), base + "Kiri%20Soba%20%26%20Co");
});

test("mapsUrl with a place id: the words, then query_place_id", () => {
  const base = "https://www.google.com/maps/search/?api=1&query=";
  assert.equal(mapsUrl({ mapsQ: "霧そば 駅前", placeId: ID }), base + encodeURIComponent("霧そば 駅前") + "&query_place_id=" + ID);
  assert.equal(mapsUrl({ mapsQ: "", nameJp: "", name: "Kiri Soba", placeId: "" }), base + "Kiri%20Soba", "no id: as before");
  assert.equal(mapsUrl({ name: "Kiri Soba", placeId: "bad id&x=1" }), base + "Kiri%20Soba", "a bad id is left out");
});

const SRC = "https://lh3.googleusercontent.com/place-photos/madeup-0001=s800";
const LINK = "https://maps.google.com/maps/contrib/101234567890123456789";
const PAGE = "https://www.google.com/maps/place//data=!3m4!1e2!3m2!1sMadeUp!2e10";
const ok = (over = {}) => ({ id: ID, state: "ok", src: SRC, by: [{ name: "Aya K.", link: LINK }], page: PAGE, ...over });

test("photoOf: a usable photo; anything off its image host, not ok, or a by that is not a list is null; two authors at most; a bad author link or page is dropped", () => {
  assert.deepEqual(photoOf(ok()), { src: SRC, by: [{ name: "Aya K.", link: LINK }], page: PAGE });
  for (const bad of [
    "http://lh3.googleusercontent.com/a",
    "https://lh3.googleusercontent.com.evil.example/a",
    "https://evil.example/lh3.googleusercontent.com/a",
    "https://lh5.googleusercontent.com/a",
    "https://lh3.googleusercontent.com/a?x=1",
    "https://lh3.googleusercontent.com/a#x",
    "https://lh3.googleusercontent.com/a b",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
    "//lh3.googleusercontent.com/a",
    "https://lh3.googleusercontent.com/" + "a".repeat(1600),
    7,
  ]) {
    assert.equal(photoOf(ok({ src: bad })), null, String(bad));
  }
  for (const state of ["none", "cap", "error", "", undefined]) assert.equal(photoOf(ok({ state })), null, String(state));
  for (const by of [undefined, null, "Aya", { name: "Aya" }]) assert.equal(photoOf(ok({ by })), null, JSON.stringify(by));
  assert.equal(photoOf(null), null);
  assert.equal(photoOf("ok"), null);
  const three = photoOf(ok({ by: [{ name: " Aya K. ", link: LINK }, { name: "Ben T.", link: "https://evil.example/maps/contrib/1" }, { name: "Cy D.", link: LINK }] }));
  assert.deepEqual(three.by, [{ name: "Aya K.", link: LINK }, { name: "Ben T.", link: "" }], "cut to two; a bad link kept as a name with no link");
  assert.deepEqual(photoOf(ok({ by: [{ name: "", link: LINK }, null, { name: "Ben T." }] })).by, [{ name: "Ben T.", link: "" }]);
  assert.equal(photoOf(ok({ by: [{ name: "x".repeat(200), link: "javascript:alert(1)" }] })).by[0].name.length, 80);
  for (const page of ["https://evil.example/maps", "javascript:alert(1)", "https://www.google.com.evil.example/x", 7, undefined]) assert.equal(photoOf(ok({ page })).page, "", String(page));
  assert.equal(photoOf(ok({ page: "https://maps.app.goo.gl/MadeUp" })).page, "https://maps.app.goo.gl/MadeUp");
});

test("photoCredit", () => {
  assert.equal(photoCredit([{ name: "Aya K.", link: LINK }]), "Photo: Aya K.");
  assert.equal(photoCredit([{ name: "Aya K.", link: "" }, { name: "Ben T.", link: LINK }]), "Photo: Aya K., Ben T.");
  assert.equal(photoCredit([]), "");
  assert.equal(photoCredit(undefined), "");
});

test("boxLabel: what a screen reader hears", () => {
  const two = mealsFor([pick(), pick({ rank: 2, name: "Tonkatsu Maru" })], D)[1];
  assert.equal(boxLabel(two, true), "Lunch, next meal: Kiri Soba, 4 min, 2 picks");
  assert.equal(boxLabel(two, false), "Lunch: Kiri Soba, 4 min, 2 picks");
});

test("mealsFor carries why through to the pick, trimmed; blank when unset", () => {
  assert.equal(mealsFor([pick({ why: "  Locals queue here  " })], D)[1].picks[0].why, "Locals queue here");
  assert.equal(mealsFor([pick()], D)[1].picks[0].why, "");
  const { why, ...old } = pick();
  assert.equal(mealsFor([old], D)[1].picks[0].why, "", "an older row without why");
});
