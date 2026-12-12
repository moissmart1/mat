/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// js/meals.js: the meal line's pure part. Made-up places only.
import test from "node:test";
import assert from "node:assert/strict";
import { MEALS, LABEL, ENDS, mealsFor, mealNow, walkShort, boxWords, mapsUrl, boxLabel } from "../js/meals.js";

const D = "2037-12-12";
const pick = (over = {}) => ({ date: D, meal: "lunch", rank: 1, status: "", time: "", name: "Kiri Soba", nameJp: "霧そば", order: "Ten-zaru", walk: "4 min from the station", note: "Cash only", score: "3.6", mapsQ: "", img: "", credit: "", why: "", ...over });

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
  // A non-https photo is dropped on the phone too.
  assert.equal(mealsFor([pick({ img: "http://upload.wikimedia.org/x.jpg" })], D)[1].picks[0].img, "");
  assert.equal(mealsFor([pick({ img: "https://example.com/x.jpg" })], D)[1].picks[0].img, "", "only Wikimedia Commons photos");
  assert.equal(mealsFor([pick({ img: "https://upload.wikimedia.org/x.jpg" })], D)[1].picks[0].img, "https://upload.wikimedia.org/x.jpg");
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
