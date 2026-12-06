// The arithmetic behind Back to the hotel (js/compass.js).

import test from "node:test";
import assert from "node:assert/strict";

import { tonightStay, stayTarget, distanceM, bearing, headingOf, turn, pointOf, distanceText, wayText, norm, isSpot, goodDoorFix, DOOR_FIX_M } from "../js/compass.js";

const near = (a, b, tol) => assert.ok(Math.abs(a - b) < tol);

test("target prefers a local pin, then the stay coordinates, then a destination pin accepted by geo", () => {
  const stay = { lat: "1", lng: "2", place: "https://example.test/place/hotel/data=!3d3!4d4" };
  assert.deepEqual(stayTarget(stay, { lat: 5, lng: 6 }), { lat: 5, lng: 6, from: "pin" });
  assert.deepEqual(stayTarget(stay, null), { lat: 1, lng: 2, from: "stay" });
  assert.deepEqual(stayTarget({ place: stay.place }, null), { lat: 3, lng: 4, from: "place" });
  for (const place of ["https://example.test/maps/dir/@1,2", "https://example.test/@1,2", "1,2"]) {
    assert.equal(stayTarget({ place }, null), null);
  }
});

test("bearing and distance between synthetic points", () => {
  const a = {lat: 0, lng: 0}, b = {lat: 0, lng: 1};
  near(distanceM(a, b), 111195, 1);
  assert.equal(bearing(a, b), 90);
  assert.equal(distanceM(a, a), 0);
});

test("the phone's heading, iPhone and Android, upright and sideways", () => {
  assert.equal(headingOf({ webkitCompassHeading: 30 }), 30);
  assert.equal(headingOf({ webkitCompassHeading: 350 }, 90), 80, "sideways adds the screen's turn");
  assert.equal(headingOf({ webkitCompassHeading: -1 }), null, "an iPhone not calibrated yet");
  assert.equal(headingOf({ absolute: true, alpha: 90 }), 270, "Android's alpha turns the other way");
  assert.equal(headingOf({ absolute: true, alpha: 0 }, 270), 270);
  assert.equal(headingOf({ absolute: false, alpha: 90 }), null, "a relative alpha is no compass");
  assert.equal(headingOf({ alpha: null, absolute: true }), null);
  assert.equal(headingOf(null), null);
});

test("turns take the short way round", () => {
  assert.equal(turn(350, 10), 20);
  assert.equal(turn(10, 350), -20);
  assert.equal(turn(0, 180), 180);
  assert.equal(norm(-90), 270);
  assert.equal(norm(720), 0);
});

test("directions and distances in words", () => {
  assert.deepEqual(pointOf(0), { jp: "北", en: "north" });
  assert.deepEqual(pointOf(112), { jp: "東", en: "east" }, "just short of southeast");
  assert.deepEqual(pointOf(125), { jp: "南東", en: "southeast" });
  assert.deepEqual(pointOf(359), { jp: "北", en: "north" });
  assert.deepEqual(pointOf(-45), { jp: "北西", en: "northwest" });
  assert.equal(distanceText(3), "10 m");
  assert.equal(distanceText(347), "350 m");
  assert.equal(distanceText(1360), "1.4 km");
  assert.equal(distanceText(9990), "10 km");
  assert.equal(distanceText(23456), "23 km");
  assert.equal(distanceText(NaN), "");
});

test("the line under the distance", () => {
  assert.equal(wayText(25, 90), "You’re there.");
  assert.equal(wayText(120, 90, 300), "Close. The phone can only tell to about 300 m.");
  assert.equal(wayText(1360, 125, 15), "Southeast, about 22 min on foot.");
  assert.equal(wayText(80, 0, null), "North, about 1 min on foot.");
  assert.equal(wayText(40000, 270), "West, in a straight line. Take a train or a taxi.");
});

test("tonight's hotel follows the app's night rule: last night's stay until 04:00", () => {
  const a = { id: "a", firstNight: "2037-12-10", lastNight: "2037-12-11" };
  const b = { id: "b", firstNight: "2037-12-12", lastNight: "2037-12-19" };
  const stays = [a, b];
  assert.equal(tonightStay(stays, { date: "2037-12-12", minutes: 60 }).id, "a", "01:00 on the change night: still A");
  assert.equal(tonightStay(stays, { date: "2037-12-12", minutes: 240 }).id, "b", "04:00: B");
  assert.equal(tonightStay(stays, { date: "2037-12-12", minutes: 23 * 60 }).id, "b");
  assert.equal(tonightStay(stays, { date: "2037-12-20", minutes: 90 }).id, "b", "01:30 after the last night: still B");
  assert.equal(tonightStay(stays, { date: "2037-12-20", minutes: 300 }), null, "after 04:00 there is no hotel tonight");
  assert.equal(tonightStay([], { date: "2037-12-12", minutes: 60 }), null);
});

test("(#188) the door line's fix test: only a real number at most 200 m; none never passes", () => {
  assert.equal(goodDoorFix(50), true);
  assert.equal(goodDoorFix(DOOR_FIX_M), true);
  assert.equal(goodDoorFix(201), false);
  for (const v of [null, undefined, NaN, Infinity, "50", ""]) assert.equal(goodDoorFix(v), false, String(v));
});
