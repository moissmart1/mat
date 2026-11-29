import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { meetText } from "../js/meet.js";

const trip = { tz: "Asia/Tokyo", start: "2026-12-10" };
const day = { date: "2026-12-12" };
const sky = { title: "Shibuya Sky", date: "2026-12-12", time: "14:00", place: "Shibuya Scramble Square, floor 14 entrance" };

test("three lines: name, date and time, meeting place", () => {
  assert.equal(meetText(sky, day, trip), "Shibuya Sky\nSat Dec 12, 14:00\nMeet: Shibuya Scramble Square, floor 14 entrance");
});
test("no time reads time not set; empty title reads A stop", () => {
  assert.equal(meetText({ ...sky, time: "", title: "  " }, day, trip), "A stop\nSat Dec 12, time not set\nMeet: " + sky.place);
});
test("no place uses the detail; neither reads place not set", () => {
  assert.match(meetText({ ...sky, place: "", detail: "East gate" }, day, trip), /Meet: East gate$/);
  assert.match(meetText({ ...sky, place: "", detail: "" }, day, trip), /Meet: place not set$/);
});
test("a place that is a link or coordinates is not words", () => {
  assert.match(meetText({ ...sky, place: "https://maps.example/x", detail: "East gate" }, day, trip), /Meet: East gate$/);
  assert.match(meetText({ ...sky, place: "35.6580, 139.7016" }, day, trip), /Meet: place not set$/);
  assert.match(meetText({ ...sky, place: "maps.google.com/?q=1 https://x.test" }, day, trip), /place not set$/);
});
test("signJp is a fourth line", () => {
  assert.equal(meetText({ ...sky, signJp: "渋谷" }, day, trip).split("\n")[3], "渋谷");
});
test("a day in another zone names it; a Japan day does not", () => {
  const t = meetText({ ...sky, date: "2026-12-09", time: "13:25" }, { date: "2026-12-09", tz: "America/Toronto" }, trip);
  assert.equal(t.split("\n")[1], "Wed Dec 9, 13:25 (Toronto time)");
  assert.equal(meetText({ ...sky, date: "2026-12-12" }, { date: "2026-12-12", tz: "Asia/Tokyo" }, trip).includes("time)"), false);
  assert.equal(meetText(sky, { date: "2026-12-12", tz: "America/New_York" }, trip).split("\n")[1], "Sat Dec 12, 14:00 (New York time)");
});
test("nothing private is in the text", () => {
  const full = { ...sky, link: "https://example.test/secret-ticket", tkRef: "REF99887", tkName: "Mo Smith", tkPeople: "Mo, Ajen", tkSeat: "Seat 12K", tkCount: 3, note: "NOTEWORDS", gettingThere: "GETTINGWORDS", mapUrl: "https://maps.example/x" };
  const t = meetText(full, { ...day, key: "PERSONALKEY" }, { ...trip, key: "PERSONALKEY" });
  for (const bad of ["secret-ticket", "REF99887", "Mo Smith", "Ajen", "12K", "NOTEWORDS", "GETTINGWORDS", "maps.example", "PERSONALKEY", "http"]) assert.equal(t.includes(bad), false, bad);
  assert.equal(t.split("\n").length, 3);
});
test("it reads only the allowed fields", () => {
  const src = readFileSync(new URL("../js/meet.js", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
  const fields = new Set([...src.matchAll(/\bs\.(\w+)/g)].map((m) => m[1]));
  assert.deepEqual([...fields].sort(), ["date", "detail", "place", "signJp", "time", "title"]);
});
test("markup in a title stays text", () => {
  assert.equal(meetText({ ...sky, title: "<b>Hi</b>" }, day, trip).split("\n")[0], "<b>Hi</b>");
});
