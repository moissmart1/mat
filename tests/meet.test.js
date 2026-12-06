import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { meetText } from "../js/meet.js";

const trip = { tz: "Asia/Tokyo", start: "2037-12-10" };
const day = { date: "2037-12-12" };
const sky = { title: "Shibuya Sky", date: "2037-12-12", time: "14:00", place: "Shibuya Scramble Square, floor 14 entrance" };

test("three lines: name, date and time, meeting place", () => {
  assert.equal(meetText(sky, day, trip), "Shibuya Sky\nSat Dec 12, 14:00\nMeet: Shibuya Scramble Square, floor 14 entrance");
});
test("no time reads time not set; empty title reads A stop", () => {
  assert.equal(meetText({ ...sky, time: "", title: "  " }, day, trip), "A stop\nSat Dec 12, time not set\nMeet: " + sky.place);
});
test("the detail is never the meeting place", () => {
  assert.match(meetText({ ...sky, place: "", detail: "Booking ref ABC123, 2 adults" }, day, trip), /Meet: place not set$/);
  assert.match(meetText({ ...sky, place: "https://maps.app.goo.gl/x", detail: "Klook order 4KX9QZ · show QR" }, day, trip), /Meet: place not set$/);
});
test("a link-like place falls back to the sign, then to place not set", () => {
  assert.equal(meetText({ ...sky, place: "https://maps.example/x", signJp: "渋谷" }, day, trip).split("\n").slice(2).join("|"), "Meet: 渋谷");
  assert.match(meetText({ ...sky, place: "35.6580, 139.7016" }, day, trip), /Meet: place not set$/);
  assert.match(meetText({ ...sky, place: "https://x.test", signJp: "https://x.test/#k=S" }, day, trip), /Meet: place not set$/);
});
test("hostile fields: links, keys, line breaks", () => {
  const hostile = ["maps.app.goo.gl/AbCdEf123", "google.com/maps/place/Shibuya+Sky/@35.658,139.702,17z", "moissmart1.github.io/mat/#k=SECRETKEY", "Lobby (link moissmart1.github.io/mat/#k=SECRETKEY)", "#k=SECRETKEY", "k=SECRETKEY", "Lobby, see https://x.test/#k=S", "goo.gl", "Pin 35.6580, 139.7016", "(35.6580, 139.7016)", "geo:35.658,139.7016", "www.example.test"];
  for (const h of hostile) {
    const t = meetText({ ...sky, place: h, title: h, signJp: h }, day, trip);
    assert.equal(t, "A stop\nSat Dec 12, 14:00\nMeet: place not set", h);
  }
  const lines = meetText({ ...sky, title: "Sky\nConf# 99887766", place: "Lobby\nRoom 1203, booking 5566", signJp: "渋谷\nREF1" }, day, trip);
  assert.equal(lines, "Sky\nSat Dec 12, 14:00\nMeet: Lobby\n渋谷");
  assert.equal(meetText({ ...sky, title: "https://example.test/ticket/123" }, day, trip).split("\n")[0], "A stop");
});
test("plain words that merely look odd stay", () => {
  assert.match(meetText({ ...sky, place: "Mt. Fuji 5th Station, bus stop 3" }, day, trip), /Meet: Mt\. Fuji 5th Station, bus stop 3$/);
});
test("a day in another zone names it; a Japan day does not", () => {
  const t = meetText({ ...sky, date: "2037-12-09", time: "13:25" }, { date: "2037-12-09", tz: "America/Toronto" }, trip);
  assert.equal(t.split("\n")[1], "Wed Dec 9, 13:25 (Toronto time)");
  assert.equal(meetText({ ...sky, date: "2037-12-12" }, { date: "2037-12-12", tz: "Asia/Tokyo" }, trip).includes("time)"), false);
  assert.equal(meetText(sky, { date: "2037-12-12", tz: "America/New_York" }, trip).split("\n")[1], "Sat Dec 12, 14:00 (New York time)");
});
test("nothing private is in the text", () => {
  const full = { ...sky, link: "https://example.test/secret-ticket", tkRef: "REF99887", tkName: "Mika Smith", tkPeople: "Mika, Aron", tkSeat: "Seat 12K", tkCount: 3, note: "NOTEWORDS", gettingThere: "GETTINGWORDS", mapUrl: "https://maps.example/x" };
  const t = meetText(full, { ...day, key: "PERSONALKEY" }, { ...trip, key: "PERSONALKEY" });
  for (const bad of ["secret-ticket", "REF99887", "Mika Smith", "Aron", "12K", "NOTEWORDS", "GETTINGWORDS", "maps.example", "PERSONALKEY", "http"]) assert.equal(t.includes(bad), false, bad);
  assert.equal(t.split("\n").length, 3);
});
test("it reads only the allowed fields", () => {
  const src = readFileSync(new URL("../js/meet.js", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
  const fields = new Set([...src.matchAll(/\bs\.(\w+)/g)].map((m) => m[1]));
  assert.deepEqual([...fields].sort(), ["date", "gettingThere", "place", "signJp", "time", "title"]);
});
test("markup in a title stays text", () => {
  assert.equal(meetText({ ...sky, title: "<b>Hi</b>" }, day, trip).split("\n")[0], "<b>Hi</b>");
});
test("an empty place is place not set, never the sign; the sign stands in only for a link", () => {
  assert.equal(meetText({ ...sky, place: "", signJp: "列車" }, day, trip).split("\n")[2], "Meet: place not set");
  assert.equal(meetText({ ...sky, place: "   ", signJp: "送迎" }, day, trip).split("\n")[2], "Meet: place not set");
  assert.equal(meetText({ ...sky, place: "https://x.test/y", signJp: "渋谷" }, day, trip).split("\n")[2], "Meet: 渋谷");
});
test("U+2028 and U+2029 are line breaks", () => {
  assert.equal(meetText({ ...sky, place: "Lobby\u2028Conf 99887766" }, day, trip).split("\n")[2], "Meet: Lobby");
  assert.equal(meetText({ ...sky, title: "Sky\u2029REF1" }, day, trip).split("\n")[0], "Sky");
  assert.equal(meetText({ ...sky, place: "Lobby\rRoom 5" }, day, trip).split("\n")[2], "Meet: Lobby");
});
test("be there N minutes early adds the meet-by time (#176); the words themselves are never copied", () => {
  const bus = { ...sky, title: "Airport bus", time: "07:10", place: "Hotel front door", gettingThere: "From the lobby, 2 min. Be there 20 minutes early. Ref ZX-1188" };
  assert.equal(meetText(bus, day, trip), "Airport bus\nSat Dec 12, 07:10\nMeet by 06:50\nMeet: Hotel front door");
  const t = meetText(bus, day, trip);
  for (const bad of ["lobby", "ZX-1188", "Be there", "early"]) assert.equal(t.includes(bad), false, bad);
  assert.equal(meetText({ ...bus, gettingThere: "be there 5 mins early" }, day, trip).split("\n")[2], "Meet by 07:05");
  assert.equal(meetText({ ...bus, time: "9:00", gettingThere: "Be there 45 min early" }, day, trip).split("\n")[2], "Meet by 08:15");
});
test("be there by HH:MM is the meet-by time only when it is at or before the stop's own time", () => {
  assert.equal(meetText({ ...sky, gettingThere: "Lobby: be there by 13:45." }, day, trip).split("\n")[2], "Meet by 13:45");
  assert.equal(meetText({ ...sky, gettingThere: "be there by 14:00" }, day, trip).split("\n")[2], "Meet by 14:00");
  // Fix round 1, C1: an 11:10 bus whose words say the airport by 12:00: no meet-by line.
  const bus = meetText({ ...sky, title: "Airport bus", time: "11:10", place: "Station south exit", gettingThere: "From the south exit, about 25 min. Small airport: be there by 12:00." }, day, trip);
  assert.equal(bus, "Airport bus\nSat Dec 12, 11:10\nMeet: Station south exit");
  assert.equal(meetText({ ...sky, time: "", gettingThere: "be there by 12:00" }, day, trip).includes("Meet by"), false);
});
test("no meet-by line without a time, with nothing said, or when it would fall on the day before", () => {
  assert.equal(meetText({ ...sky, time: "", gettingThere: "Be there 20 minutes early." }, day, trip).includes("Meet by"), false);
  assert.equal(meetText({ ...sky, gettingThere: "Walk 5 minutes from the station." }, day, trip).includes("Meet by"), false);
  assert.equal(meetText({ ...sky, time: "00:10", gettingThere: "Be there 20 minutes early." }, day, trip).includes("Meet by"), false);
  assert.equal(meetText({ ...sky, gettingThere: "Be there 0 minutes early." }, day, trip).includes("Meet by"), false);
  assert.equal(meetText({ ...sky, gettingThere: 42 }, day, trip).includes("Meet by"), false);
});

// ---- #152 C: whether there is a spot to send ----

import { hasSpot, spotWords } from "../js/meet.js";

test("(#152) hasSpot: a place in words, or the sign for a place that is a link; never place not set", () => {
  assert.equal(hasSpot({ place: "Hachiko exit" }), true);
  assert.equal(hasSpot({ place: "https://maps.example.test/x", signJp: "ハチ公口" }), true);
  assert.equal(hasSpot({ place: "https://maps.example.test/x" }), false);
  assert.equal(hasSpot({ place: "", signJp: "ハチ公口" }), false, "meetText says place not set then");
  assert.equal(hasSpot({ place: "  " }), false);
  assert.equal(hasSpot({}), false);
  assert.equal(hasSpot(null), false);
});

test("(#152 A) spotWords: place in words, sign for a link, nothing for a bare link, first line only", () => {
  assert.equal(spotWords({ place: "Hachiko exit" }), "Hachiko exit");
  assert.equal(spotWords({ place: "https://maps.example.test/x", signJp: "ハチ公口" }), "ハチ公口");
  assert.equal(spotWords({ place: "https://maps.example.test/x" }), "");
  assert.equal(spotWords({ place: "North gate\nsecond line" }), "North gate");
  assert.equal(spotWords({}), "");
});

test("(#152 A) spotWords: a note's meet at: line wins; no such line falls back to the place", () => {
  assert.equal(spotWords({ note: "Bring cash. Meet at: Made-up North Exit", place: "Old place" }), "Made-up North Exit");
  assert.equal(spotWords({ note: "MEET AT: Gate 4. Then walk on", place: "Old place" }), "Gate 4");
  assert.equal(spotWords({ note: "Bring cash\nmeet at: Clock tower\nlater", place: "" }), "Clock tower");
  assert.equal(spotWords({ note: "Just a note", place: "Old place" }), "Old place");
  assert.equal(spotWords({ place: "Old place" }), "Old place");
  assert.equal(spotWords({ note: "meet at: https://maps.example.test/x", place: "Old place" }), "Old place");
});
