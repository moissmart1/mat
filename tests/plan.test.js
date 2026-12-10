import test from "node:test";
import assert from "node:assert/strict";
import { minutesOf, nowIn, instantOf, openDayIndex, dayState, daysToGo, stopsFor, nextStopId, isPast, nextLine, stayFor, stayShownFor, NEXT_GRACE_MIN, NIGHT_ENDS_MIN, safeHref, mapsUrl, stayMapsUrl, inkFor, header, dayTotalYen, gateDate, issueLine, mainStop, dayMain, tidyLine, ticketStays, newTripDay, KEEP_TICKET_MIN, stubUsed, looksLikeFlight, paidAskId } from "../js/plan.js";

const TZ = "Asia/Tokyo";
const TRIP = { start: "2037-12-10", end: "2037-12-20", tz: TZ };
const DAYS = Array.from({ length: 11 }, (_, i) => ({ date: "2037-12-" + (10 + i) }));
const at = (iso) => Date.parse(iso);
const stop = (id, time, more = {}) => ({ id, date: "2037-12-12", time, title: id, place: "", travelMin: 0, deleted: false, ...more });

test("Japan time, whatever the phone thinks", () => {
  // 13:20 on Dec 12 in Japan is 23:20 on Dec 11 in Toronto.
  assert.deepEqual(nowIn(TZ, at("2037-12-12T13:20:00+09:00")), { date: "2037-12-12", minutes: 800 });
  assert.equal(instantOf(TZ, "2037-12-12", 800), at("2037-12-12T13:20:00+09:00"));
});
test("which day opens", () => {
  assert.equal(openDayIndex(TRIP, DAYS, at("2037-11-15T12:00:00+09:00")), 0);
  assert.equal(openDayIndex(TRIP, DAYS, at("2037-12-12T13:20:00+09:00")), 2);
  assert.equal(openDayIndex(TRIP, DAYS, at("2037-12-13T00:30:00+09:00")), 3); // just past midnight
  assert.equal(openDayIndex(TRIP, DAYS, at("2037-12-25T12:00:00+09:00")), 10);
});
test("days to go", () => {
  assert.equal(daysToGo(TRIP, at("2037-11-15T12:00:00+09:00")), 25);
  assert.equal(daysToGo(TRIP, at("2037-12-09T23:59:00+09:00")), 1);
  assert.equal(daysToGo(TRIP, at("2037-12-10T00:00:00+09:00")), 0);
});
test("a day's stops: timed in order, untimed last, deleted and bad times handled", () => {
  const all = [stop("c", "19:00"), stop("x", ""), stop("a", "09:00"), stop("gone", "10:00", { deleted: true }), stop("odd", "9:5"), stop("other", "08:00", { date: "2037-12-13" })];
  assert.deepEqual(stopsFor(all, "2037-12-12").map((s) => s.id), ["a", "c", "x", "odd"]);
});
test("next and past", () => {
  const day = [stop("a", "09:00"), stop("b", "14:00"), stop("late", "23:50"), stop("x", "")];
  assert.equal(nextStopId(day, 800), "b");
  assert.equal(nextStopId(day, 23 * 60 + 40), "late");
  // R38: a stop just started is still next (until midnight, for the last one).
  assert.equal(nextStopId(day, 23 * 60 + 55), "late");
  assert.deepEqual(day.map((s) => isPast(s, 800)), [true, false, false, false]);
});
test("the next stop's line", () => {
  assert.equal(nextLine(stop("b", "14:00", { travelMin: 30 }), 800), "Leave by 13:30, in 10 min.");
  assert.equal(nextLine(stop("b", "14:00", { travelMin: 30 }), 815), "Leave now.");
  // Minutes from an old cache made before the backend rounded them: never a fraction.
  assert.equal(nextLine(stop("b", "14:00", { travelMin: 12.5 }), 800), "Leave by 13:47, in 27 min.");
  assert.equal(nextLine(stop("b", "14:00", { travelMin: "20" }), 800), "Leave by 13:40, in 20 min.");
  assert.equal(nextLine(stop("b", "14:00", { travelMin: -10 }), 800), "Next, in 40 min.");
  assert.equal(nextLine(stop("b", "14:00"), 800), "Next, in 40 min.");
  assert.equal(nextLine(stop("b", "15:25"), 800), "Next, in 2 h 5 min.");
  assert.equal(nextLine(stop("b", "14:20"), 800), "Next, in 1 h.");
  assert.equal(nextLine(stop("b", "13:20"), 800), "Now.");
});
test("where you sleep", () => {
  const stays = [{ id: "s1", name: "Asakusa", firstNight: "2037-12-10", lastNight: "2037-12-12", deleted: false }, { id: "s2", name: "Niseko", firstNight: "2037-12-13", lastNight: "2037-12-15", deleted: false }, { id: "s0", name: "Gone", firstNight: "2037-12-10", lastNight: "2037-12-20", deleted: true }];
  assert.equal(stayFor(stays, "2037-12-12").name, "Asakusa");
  assert.equal(stayFor(stays, "2037-12-13").name, "Niseko");
  assert.equal(stayFor(stays, "2037-12-20"), null);
});
test("directions start from where the phone is: no origin, ever", () => {
  const day = [stop("Meiji Shrine", "09:00", { place: "Meiji Jingu" }), stop("Lunch", "12:30", { place: "https://maps.app.goo.gl/abc" }), stop("Sky", "14:00", { place: "Shibuya Sky" })];
  assert.equal(mapsUrl(day[0]), "https://www.google.com/maps/dir/?api=1&travelmode=transit&destination=Meiji%20Jingu");
  assert.equal(mapsUrl(day[1]), "https://maps.app.goo.gl/abc");
  assert.equal(mapsUrl(day[2]), "https://www.google.com/maps/dir/?api=1&travelmode=transit&destination=Shibuya%20Sky");
  assert.equal(mapsUrl(stop("Dinner", "19:00")), "https://www.google.com/maps/dir/?api=1&travelmode=transit&destination=Dinner");
  // An origin passed by an old caller is ignored: Maps starts from the phone.
  assert.equal(mapsUrl(day[0], "Asakusa hotel Tokyo"), "https://www.google.com/maps/dir/?api=1&travelmode=transit&destination=Meiji%20Jingu");
  for (const s of day) assert.equal(mapsUrl(s).includes("origin"), false);
  // A saved pin is the destination; a link in the place still wins; no pin keeps the text.
  const D = "https://www.google.com/maps/dir/?api=1&travelmode=transit&destination=";
  assert.equal(mapsUrl(stop("Dinner", "19:00", { lat: "35.6584421", lng: "139.7022205" })), D + "35.6584421,139.7022205");
  assert.equal(mapsUrl(stop("Dinner", "19:00", { place: "Ichiran", lat: 35.5, lng: 139.5 })), D + "35.5,139.5");
  assert.equal(mapsUrl(stop("Dinner", "19:00", { place: "https://maps.app.goo.gl/abc", lat: "35.5", lng: "139.5" })), "https://maps.app.goo.gl/abc");
  assert.equal(mapsUrl(stop("Dinner", "19:00", { lat: "", lng: "" })), D + "Dinner");
  assert.equal(mapsUrl(stop("Dinner", "19:00", { lat: "35.5" })), D + "Dinner");
  assert.equal(mapsUrl(stop("Dinner", "19:00", { lat: "35.5", lng: "139.5" })).includes("origin"), false);
  assert.equal(stayMapsUrl({ name: "Lodge", place: "", addressJp: "北海道虻田郡" }), "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("北海道虻田郡"));
});
test("links from the Sheet", () => {
  assert.equal(safeHref("https://example.test/a"), "https://example.test/a");
  for (const bad of ["javascript:alert(1)", "data:text/html,x", " https://x.test", "https://x .test", "", null, 7]) assert.equal(safeHref(bad), "");
});
test("the header copes with a sparse or hand-edited day", () => {
  assert.deepEqual(header({ date: "2037-12-13", city: "Niseko" }), { line: null, colour: null, ink: null, route: null, city: "Niseko", title: "" });
  const full = header({ date: "2037-12-12", city: "Tokyo", title: "", lineJp: "山手線", lineEn: "Yamanote Line", lineColour: "#9ACD32", fromJp: "新宿", fromEn: "Shinjuku", toJp: "渋谷", toEn: "Shibuya" });
  assert.deepEqual([full.line.jp, full.colour, full.ink, full.route.toJp], ["山手線", "#9ACD32", "#15120F", "渋谷"]);
  assert.equal(header({ date: "2037-12-12", lineJp: "山手線", lineColour: "green" }).colour, null);
  assert.equal(header({ date: "2037-12-12", fromJp: "新宿" }).route, null);
  assert.equal(inkFor("#1A1A6E"), "#FFFFFF");
});
test("the fare and the small print", () => {
  const ex = [{ day: "2037-12-11", amount: 3000, currency: "JPY", rate: 111, deleted: false }, { day: "2037-12-11", amount: 10, currency: "CAD", rate: 111, deleted: false }, { day: "2037-12-11", amount: 999, currency: "JPY", rate: 111, deleted: true }];
  assert.equal(dayTotalYen(ex, "2037-12-11"), 4110);
  assert.equal(gateDate("2037-12-11"), "12.11");
  assert.equal(issueLine("2037-12-11", 2, "MAT"), "2037.12.11 MAT発行 00002-01");
});

test("a place from the Sheet is only a link when safeHref says so", () => {
  const evil = "javascript:alert(1)";
  const spaced = "http://x y";
  const url = mapsUrl(stop("Odd", "10:00", { place: evil }));
  assert.equal(url, "https://www.google.com/maps/dir/?api=1&travelmode=transit&destination=" + encodeURIComponent(evil));
  assert.equal(mapsUrl(stop("Odd", "10:00", { place: spaced })), "https://www.google.com/maps/dir/?api=1&travelmode=transit&destination=" + encodeURIComponent(spaced));
  assert.equal(stayMapsUrl({ name: "Inn", place: evil }), "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(evil));
  assert.equal(stayMapsUrl({ name: "Inn", place: spaced }), "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(spaced));
});
test("blank or missing fields never print undefined", () => {
  assert.equal(nextLine({ id: "x", time: "" }, 800), "");
  assert.equal(nextLine({ id: "x", time: "25:00" }, 800), "");
  assert.equal(minutesOf("25:00"), null);
  assert.equal(minutesOf("14:05"), 845);
  assert.equal(minutesOf(undefined), null);
  assert.equal(mapsUrl({ id: "x" }), "");
  assert.equal(stayMapsUrl({}), "");
  assert.deepEqual(header({}), { line: null, colour: null, ink: null, route: null, city: "", title: "" });
  assert.equal(stayFor([{ id: "s", name: "No dates" }], "2037-12-12"), null);
});
test("the open day when today is inside the trip but missing from the list", () => {
  const some = [{ date: "2037-12-10" }, { date: "2037-12-14" }];
  assert.equal(openDayIndex(TRIP, some, at("2037-12-12T12:00:00+09:00")), 0);
  assert.equal(openDayIndex(TRIP, some, at("2037-12-16T12:00:00+09:00")), 1);
  assert.equal(openDayIndex(TRIP, [{ date: "2037-12-15" }], at("2037-12-12T12:00:00+09:00")), 0);
  assert.equal(dayState("2037-12-11", "2037-12-12"), "used");
  assert.equal(dayState("2037-12-12", "2037-12-12"), "today");
  assert.equal(dayState("2037-12-13", "2037-12-12"), "ahead");
});

// R38: a late stop stays "next" for a while. One day: A 14:00, B 19:00 with
// 30 minutes to get there, C untimed.
const hm = (h, m) => h * 60 + m;
const lateDay = (bTime = "19:00", bTravel = 30) => [stop("A", "14:00"), stop("B", bTime, { travelMin: bTravel }), stop("C", "")];
const lineOf = (day, minutes) => {
  const id = nextStopId(day, minutes);
  return id ? nextLine(day.find((s) => s.id === id), minutes) : "";
};
test("R38: 13:59, A is next and counts down as before", () => {
  assert.equal(NEXT_GRACE_MIN, 30);
  assert.equal(nextStopId(lateDay(), hm(13, 59)), "A");
  assert.equal(lineOf(lateDay(), hm(13, 59)), "Next, in 1 min.");
});
test("R38: 14:00, A is next and reads Now.", () => {
  assert.equal(nextStopId(lateDay(), hm(14, 0)), "A");
  assert.equal(lineOf(lateDay(), hm(14, 0)), "Now.");
});
test("R38: 14:29, A is still next and reads Now.; it is not past", () => {
  assert.equal(nextStopId(lateDay(), hm(14, 29)), "A");
  assert.equal(lineOf(lateDay(), hm(14, 29)), "Now.");
  assert.equal(isPast(lateDay()[0], hm(14, 29), "A"), false);
});
test("R38: 14:30, B is next with its leave-by, and A is past", () => {
  assert.equal(nextStopId(lateDay(), hm(14, 30)), "B");
  assert.equal(lineOf(lateDay(), hm(14, 30)), "Leave by 18:30, in 4 h.");
  assert.equal(isPast(lateDay()[0], hm(14, 30), "B"), true);
});
test("R38: a started stop with minutes to get there reads Now., not Leave now.", () => {
  assert.equal(nextLine(stop("A", "14:00", { travelMin: 30 }), hm(14, 1)), "Now.");
  assert.equal(nextLine(stop("A", "14:00", { travelMin: 30 }), hm(13, 59)), "Leave now.");
});
test("R38: the grace ends when it is time to leave for the following stop", () => {
  assert.equal(nextStopId(lateDay("14:20", 5), hm(14, 14)), "A");
  assert.equal(lineOf(lateDay("14:20", 5), hm(14, 14)), "Now.");
  assert.equal(nextStopId(lateDay("14:20", 5), hm(14, 15)), "B");
  // The following stop with no minutes to get there: its own time.
  assert.equal(nextStopId(lateDay("14:20", 0), hm(14, 19)), "A");
  assert.equal(nextStopId(lateDay("14:20", 0), hm(14, 20)), "B");
});
test("R38: the grace never holds back a stop whose leave-by has come", () => {
  assert.equal(nextStopId(lateDay("14:10", 30), hm(13, 59)), "A");
  assert.equal(nextStopId(lateDay("14:10", 30), hm(14, 0)), "B");
});
test("R38: the last timed stop of the day", () => {
  assert.equal(nextStopId(lateDay(), hm(19, 29)), "B");
  assert.equal(lineOf(lateDay(), hm(19, 29)), "Now.");
  assert.equal(nextStopId(lateDay(), hm(19, 30)), null);
});
test("R38: untimed stops are never next", () => {
  assert.equal(nextStopId([stop("C", ""), stop("D", "9:5")], hm(10, 0)), null);
  assert.equal(nextStopId(lateDay(), hm(23, 0)), null);
});
test("R38: the grace does not cross midnight", () => {
  const all = [stop("late", "23:50"), stop("bus", "", { date: "2037-12-13" })];
  // At 00:10 on Dec 13 the 23:50 stop is on yesterday's ticket, not today's.
  assert.equal(nextStopId(stopsFor(all, "2037-12-13"), hm(0, 10)), null);
  // On its own day it is next until midnight.
  assert.equal(nextStopId(stopsFor(all, "2037-12-12"), hm(23, 59)), "late");
});

// R37: before 04:00, today's ticket shows last night's stay.
const X = { id: "X", name: "Asakusa", firstNight: "2037-12-11", lastNight: "2037-12-12", deleted: false };
const Y = { id: "Y", name: "Niseko", firstNight: "2037-12-13", lastNight: "2037-12-14", deleted: false };
const DEC13 = "2037-12-13";
test("R37: 00:30 on a hotel-change day shows last night's stay; 04:00 today's", () => {
  assert.equal(NIGHT_ENDS_MIN, 240);
  assert.equal(stayShownFor([X, Y], DEC13, { today: DEC13, minutes: hm(0, 30) }).id, "X");
  assert.equal(stayShownFor([X, Y], DEC13, { today: DEC13, minutes: hm(3, 59) }).id, "X");
  assert.equal(stayShownFor([X, Y], DEC13, { today: DEC13, minutes: hm(4, 0) }).id, "Y");
});
test("R37: the same stay both nights", () => {
  const Z = { id: "Z", name: "One", firstNight: "2037-12-11", lastNight: "2037-12-14", deleted: false };
  assert.equal(stayShownFor([Z], DEC13, { today: DEC13, minutes: hm(0, 30) }).id, "Z");
});
test("R37: no stay covers last night (first day, or a gap)", () => {
  assert.equal(stayShownFor([Y], DEC13, { today: DEC13, minutes: hm(0, 30) }).id, "Y");
  assert.equal(stayShownFor([X, Y], "2037-12-11", { today: "2037-12-11", minutes: hm(0, 30) }).id, "X");
});
test("R37: a stay covers last night but none tonight", () => {
  assert.equal(stayShownFor([X], DEC13, { today: DEC13, minutes: hm(0, 30) }).id, "X");
  assert.equal(stayShownFor([X], DEC13, { today: DEC13, minutes: hm(4, 0) }), null);
});
test("R37: a deleted stay never shows", () => {
  assert.equal(stayShownFor([{ ...X, deleted: true }, Y], DEC13, { today: DEC13, minutes: hm(0, 30) }).id, "Y");
  assert.equal(stayShownFor([{ ...X, deleted: true }], DEC13, { today: DEC13, minutes: hm(0, 30) }), null);
});
test("R37: other days' tickets are unchanged", () => {
  assert.equal(stayShownFor([X, Y], "2037-12-14", { today: DEC13, minutes: hm(0, 30) }).id, "Y");
  assert.equal(stayShownFor([X, Y], "2037-12-12", { today: DEC13, minutes: hm(0, 30) }).id, "X");
  assert.equal(stayShownFor([X, Y], DEC13, { today: "2037-12-14", minutes: hm(0, 30) }).id, "Y");
  assert.equal(stayShownFor([X, Y], DEC13, {}).id, "Y");
});

// ---- where you are (location build, items 5 to 8) ----
import { hereLine, nearStops, stayDistance, inPlace, NEAR_M, PLACE_M } from "../js/plan.js";
import { metres, walkMinutes } from "../js/geo.js";

const SKYAT = { lat: 35.6584421, lng: 139.7022205 };
// A point `m` metres north of p.
const north = (p, m) => ({ lat: p.lat + m / 111195, lng: p.lng });
const skyStop = (over = {}) => stop("Shibuya Sky", "14:00", { lat: String(SKYAT.lat), lng: String(SKYAT.lng), travelMin: 30, ...over });

test("leave-by from where you are: on time, close, late", () => {
  const here = north(SKYAT, 1200);
  const m = metres(here, SKYAT);
  const walk = walkMinutes(m);
  assert.equal(walk, 20); // 1200 m * 1.3 / 80 = 19.5, up
  // 13:20; leave at 13:40 -> in 20 min.
  assert.deepEqual(hereLine(skyStop(), 800, here), { dist: "1.2 km · 20 min on foot", lead: "Leave by 13:40, in 20 min.", late: false });
  // 13:35: 5 min to spare.
  assert.deepEqual(hereLine(skyStop(), 815, here), { dist: "1.2 km · 20 min on foot", lead: "Leave now. 5 min to spare.", late: false });
  assert.equal(hereLine(skyStop(), 819, here).lead, "Leave now. 1 min to spare.");
  assert.equal(hereLine(skyStop(), 814, here).lead, "Leave by 13:40, in 6 min.");
  assert.equal(hereLine(skyStop(), 820, here).lead, "Leave now.");
  // 13:46: six minutes late, in vermilion.
  assert.deepEqual(hereLine(skyStop(), 826, here), { dist: "1.2 km · 20 min on foot", lead: "About 6 min late. Leave now.", late: true });
  // Well ahead: hours.
  assert.equal(hereLine(skyStop(), 600, here).lead, "Leave by 13:40, in 3 h 40 min.");
});

test("leave-by falls back to today's line", () => {
  const near = north(SKYAT, 500);
  assert.equal(hereLine(skyStop(), 800, null), null, "no usable position");
  assert.equal(hereLine(skyStop({ lat: "", lng: "" }), 800, near), null, "no coordinates");
  assert.equal(hereLine(skyStop({ time: "" }), 800, near), null, "no time");
  assert.equal(hereLine(skyStop(), 840, near), null, "started: Now. stands");
  assert.equal(hereLine(skyStop(), 850, near), null);
  assert.equal(hereLine(skyStop(), 800, north(SKYAT, NEAR_M + 10)), null, "over 3 km: a train, not a walk");
  assert.ok(hereLine(skyStop(), 800, north(SKYAT, NEAR_M - 10)));
  // A stop the geocoder put in another city: far, so it falls back.
  assert.equal(hereLine(skyStop({ lat: "34.6937", lng: "135.5023" }), 800, near), null);
});

test("nearest stop: distances on open stops to come, the nearest tagged, the order kept", () => {
  const here = SKYAT;
  const stops = [
    stop("Train", "09:10", { lat: "35.66", lng: "139.70" }),
    stop("Bamboo", "", { id: "bam", lat: String(north(here, 900).lat), lng: String(here.lng) }),
    stop("Tenryu", "", { id: "ten", lat: String(north(here, 650).lat), lng: String(here.lng) }),
    stop("Far", "", { id: "far", lat: String(north(here, 5000).lat), lng: String(here.lng) }),
    stop("Nowhere", "", { id: "now" }),
    stop("Dinner", "18:30", { lat: String(north(here, 100).lat), lng: String(here.lng), fixed: true }),
  ];
  const out = nearStops(stops, here);
  assert.deepEqual(Object.keys(out).sort(), ["bam", "ten"]);
  assert.deepEqual(out.ten, { dist: "650 m · 11 min on foot", near: true });
  assert.deepEqual(out.bam, { dist: "900 m · 15 min on foot", near: false });
  // One alone is not "nearest".
  assert.deepEqual(nearStops([stops[1]], here), { bam: { dist: "900 m · 15 min on foot", near: false } });
  assert.deepEqual(nearStops(stops, null), {});
  assert.deepEqual(nearStops(stops.map((s) => ({ ...s, deleted: true })), here), {});
});

test("lodging distance", () => {
  const here = SKYAT;
  assert.equal(stayDistance({ lat: String(north(here, 2400).lat), lng: String(here.lng) }, here), "2.4 km from here");
  assert.equal(stayDistance({ lat: String(north(here, 33360).lat), lng: String(here.lng) }, here), "33 km from here");
  assert.equal(stayDistance({ lat: "", lng: "" }, here), "");
  assert.equal(stayDistance({ lat: "35", lng: "139" }, null), "");
  assert.equal(stayDistance(null, here), "");
});

test("the stamp in the place: within 15 km of the day's coordinates", () => {
  const here = SKYAT;
  assert.equal(inPlace({ lat: String(north(here, PLACE_M - 50).lat), lng: String(here.lng) }, here), true);
  assert.equal(inPlace({ lat: String(north(here, PLACE_M + 50).lat), lng: String(here.lng) }, here), false);
  assert.equal(inPlace({ lat: "", lng: "" }, here), false, "a day with no coordinates");
  assert.equal(inPlace({ lat: "35", lng: "139" }, null), false, "no usable position");
  assert.equal(inPlace(null, here), false, "no such day (the issue stamp)");
});

test("(b) lodging distance: nothing beyond 50 km", () => {
  assert.equal(stayDistance({ lat: String(north(SKYAT, 49000).lat), lng: String(SKYAT.lng) }, SKYAT), "49 km from here");
  assert.equal(stayDistance({ lat: String(north(SKYAT, 49900).lat), lng: String(SKYAT.lng) }, SKYAT), "50 km from here");
  assert.equal(stayDistance({ lat: String(north(SKYAT, 51000).lat), lng: String(SKYAT.lng) }, SKYAT), "");
});

import { nightOf, staySpan } from "../js/plan.js";

test("nightOf: which night of a stay is in force, the night ending at 04:00", () => {
  const inn = { firstNight: "2037-12-10", lastNight: "2037-12-12" };
  assert.deepEqual(nightOf(inn, { today: "2037-12-09", minutes: 1200 }), { total: 3, n: 0, state: "before" });
  assert.deepEqual(nightOf(inn, { today: "2037-12-10", minutes: 120 }), { total: 3, n: 0, state: "before" }, "at 02:00 on the first day it is still the night before");
  assert.deepEqual(nightOf(inn, { today: "2037-12-10", minutes: NIGHT_ENDS_MIN }), { total: 3, n: 1, state: "on" });
  assert.deepEqual(nightOf(inn, { today: "2037-12-11", minutes: 600 }), { total: 3, n: 2, state: "on" });
  assert.deepEqual(nightOf(inn, { today: "2037-12-12", minutes: 239 }), { total: 3, n: 2, state: "on" }, "03:59 is still last night");
  assert.deepEqual(nightOf(inn, { today: "2037-12-12", minutes: 240 }), { total: 3, n: 3, state: "on" });
  assert.deepEqual(nightOf(inn, { today: "2037-12-13", minutes: 60 }), { total: 3, n: 3, state: "on" }, "01:00 on the morning after the last night");
  assert.deepEqual(nightOf(inn, { today: "2037-12-13", minutes: 600 }), { total: 3, n: 3, state: "after" });
  assert.deepEqual(nightOf(inn, { today: "2037-12-20", minutes: 600 }), { total: 3, n: 3, state: "after" });
  const one = { firstNight: "2037-12-08", lastNight: "2037-12-08" };
  assert.deepEqual(nightOf(one, { today: "2037-12-08", minutes: 1300 }), { total: 1, n: 1, state: "on" });
  assert.deepEqual(nightOf(one, { today: "2037-12-09", minutes: 100 }), { total: 1, n: 1, state: "on" });
  assert.deepEqual(nightOf(one, { today: "2037-12-09", minutes: 300 }), { total: 1, n: 1, state: "after" });
  // Across a month, and nights typed badly.
  assert.deepEqual(nightOf({ firstNight: "2037-12-30", lastNight: "2038-01-01" }, { today: "2038-01-01", minutes: 600 }), { total: 3, n: 3, state: "on" });
  assert.deepEqual(nightOf({ firstNight: "soon", lastNight: "" }, { today: "2037-12-10", minutes: 600 }), { total: 0, n: 0, state: "before" });
});

test("staySpan: the first night to the morning after the last", () => {
  assert.equal(staySpan({ firstNight: "2037-12-10", lastNight: "2037-12-12" }), "Dec 10 to 13");
  assert.equal(staySpan({ firstNight: "2037-12-08", lastNight: "2037-12-08" }), "Dec 8 to 9");
  assert.equal(staySpan({ firstNight: "2037-12-30", lastNight: "2038-01-01" }), "Dec 30 to Jan 2");
  assert.equal(staySpan({ firstNight: "2037-11-29", lastNight: "2037-11-30" }), "Nov 29 to Dec 1");
  assert.equal(staySpan({ firstNight: "", lastNight: "2037-12-12" }), "");
});

// ---- a day that keeps its own clock (T1 現地時刻, Dec 9) ----
import { zoneOf, daySpan, tripNow } from "../js/plan.js";
import { dec9State, seedState, et, ET } from "./fixtures/dec9.js";

const D9 = dec9State();
const tn = (s, ms) => {
  const n = tripNow(s, ms);
  return [n.date, n.minutes, n.zone, n.local];
};

test("zoneOf: a day's own zone when it names a real one, else the trip's", () => {
  const trip = { tz: TZ };
  assert.equal(zoneOf(trip, { tz: ET }), ET);
  assert.equal(zoneOf(trip, { tz: " America/New_York " }), ET);
  assert.equal(zoneOf(trip, { tz: "" }), TZ);
  assert.equal(zoneOf(trip, {}), TZ);
  assert.equal(zoneOf(trip, null), TZ);
  assert.equal(zoneOf(trip, { tz: "Mars/Olympus_Mons" }), TZ, "not a zone");
  assert.equal(zoneOf(trip, { tz: 5 }), TZ);
  assert.equal(zoneOf({}, { tz: "" }), TZ, "no trip zone: Japan");
  assert.equal(zoneOf({ tz: "Europe/London" }, {}), "Europe/London");
});

test("daySpan: the eve runs midnight to midnight; Day 1 ends 30 min after its last flight", () => {
  assert.deepEqual(daySpan(D9, "2037-12-08"), { begins: et("2037-12-08T00:00"), ends: et("2037-12-09T00:00") });
  assert.deepEqual(daySpan(D9, "2037-12-09"), { begins: et("2037-12-09T00:00"), ends: et("2037-12-09T12:50") });
  assert.equal(daySpan(D9, "2037-12-10"), null, "a day in the trip's zone");
  assert.equal(daySpan(D9, "2037-12-01"), null, "no such day");
  assert.equal(daySpan(seedState(), "2037-12-10"), null);
});

test("daySpan: without the 12:20 flight Day 1 ends at 10:30; with no stops at Japan's midnight (10:00)", () => {
  const no1220 = dec9State({ stops: D9.stops.filter((x) => x.id !== "dec9stop0903") });
  assert.equal(daySpan(no1220, "2037-12-09").ends, et("2037-12-09T10:30"));
  const removed = dec9State({ stops: D9.stops.map((x) => (x.id === "dec9stop0903" ? { ...x, deleted: true } : x)) });
  assert.equal(daySpan(removed, "2037-12-09").ends, et("2037-12-09T10:30"), "a removed stop does not count");
  const none = dec9State({ stops: D9.stops.filter((x) => x.date !== "2037-12-09") });
  assert.equal(daySpan(none, "2037-12-09").ends, et("2037-12-09T10:00"));
  const untimed = dec9State({ stops: [{ id: "u", date: "2037-12-09", time: "", title: "Buy snacks" }] });
  assert.equal(daySpan(untimed, "2037-12-09").ends, et("2037-12-09T10:00"), "an untimed stop does not count");
  const early = dec9State({ stops: [{ id: "e", date: "2037-12-09", time: "06:00", title: "Coffee" }] });
  assert.equal(daySpan(early, "2037-12-09").ends, et("2037-12-09T10:00"), "never before Japan's midnight");
  const late = dec9State({ stops: [{ id: "l", date: "2037-12-09", time: "23:50", title: "Red-eye" }] });
  assert.equal(daySpan(late, "2037-12-09").ends, et("2037-12-10T00:00"), "never after its own midnight");
});

test("tripNow: the worked case (Eastern, eve Dec 8, Day 1 Dec 9)", () => {
  assert.deepEqual(tn(D9, et("2037-12-07T23:00")), ["2037-12-07", 1380, ET, true], "Japan is on Dec 8, the eve has not begun");
  assert.deepEqual(tn(D9, et("2037-12-08T17:00")), ["2037-12-08", 1020, ET, true]);
  assert.deepEqual(tn(D9, et("2037-12-09T07:00")), ["2037-12-09", 420, ET, true]);
  assert.deepEqual(tn(D9, et("2037-12-09T11:45")), ["2037-12-09", 705, ET, true], "Japan's midnight passed at 10:00 and nothing moved");
  assert.deepEqual(tn(D9, et("2037-12-09T12:49")), ["2037-12-09", 769, ET, true]);
  assert.deepEqual(tn(D9, et("2037-12-09T12:50")), ["2037-12-10", 170, TZ, false]);
  assert.deepEqual(tn(D9, et("2037-12-09T20:20")), ["2037-12-10", 620, TZ, false], "in the air");
});

test("tripNow: minute by minute around each edge", () => {
  const edges = [
    // The eve begins.
    ["2037-12-07T23:59", "2037-12-07", 1439, true],
    ["2037-12-08T00:00", "2037-12-08", 0, true],
    // Eve to Day 1, both Eastern.
    ["2037-12-08T23:59", "2037-12-08", 1439, true],
    ["2037-12-09T00:00", "2037-12-09", 0, true],
    // Japan's midnight (10:00 Eastern) moves nothing.
    ["2037-12-09T09:59", "2037-12-09", 599, true],
    ["2037-12-09T10:00", "2037-12-09", 600, true],
    ["2037-12-09T10:01", "2037-12-09", 601, true],
    // Day 1 ends at 12:50.
    ["2037-12-09T12:49", "2037-12-09", 769, true],
    ["2037-12-09T12:50", "2037-12-10", 170, false],
    ["2037-12-09T12:51", "2037-12-10", 171, false],
  ];
  for (const [at, date, minutes, local] of edges) {
    const n = tripNow(D9, et(at));
    assert.deepEqual([n.date, n.minutes, n.local], [date, minutes, local], at);
  }
  // Before Japan reaches Dec 8 (10:00 Eastern on Dec 7): Japan's own clock.
  assert.deepEqual(tn(D9, et("2037-12-07T09:59")), ["2037-12-07", 1439, TZ, false]);
  assert.deepEqual(tn(D9, et("2037-12-07T10:00")), ["2037-12-07", 600, ET, true]);
});

test("tripNow: without the eve row, Dec 8 17:00 Eastern is still Dec 8", () => {
  const s = dec9State({ eves: [] });
  assert.deepEqual(tn(s, et("2037-12-08T17:00")), ["2037-12-08", 1020, ET, true]);
  assert.deepEqual(tn(s, et("2037-12-09T07:00")), ["2037-12-09", 420, ET, true]);
  assert.deepEqual(tn(s, et("2037-12-09T12:50")), ["2037-12-10", 170, TZ, false]);
});

test("tripNow: a bad tz on a row is the trip's zone", () => {
  const bad = (tz) => dec9State({ eves: D9.eves.map((d) => ({ ...d, tz })), days: D9.days.map((d) => (d.date === "2037-12-09" ? { ...d, tz } : d)) });
  for (const tz of ["Mars/Olympus_Mons", "", "not a zone", "UTC+5"]) {
    const s = bad(tz);
    for (const at of ["2037-12-08T17:00", "2037-12-09T07:00", "2037-12-09T11:45"]) {
      const ms = et(at);
      assert.deepEqual(tn(s, ms), [nowIn(TZ, ms).date, nowIn(TZ, ms).minutes, TZ, false], tz + " " + at);
    }
  }
});

test("tripNow: with no zoned day it equals nowIn(trip.tz) at every instant", () => {
  for (const s of [seedState(), seedState({ eves: [{ date: "2037-12-09", kind: "eve", tz: "" }] }), seedState({ trip: { start: "2037-12-10", end: "2037-12-20" } }), {}, null]) {
    const tz = (s && s.trip && s.trip.tz) || TZ;
    // Two whole days, every 7 minutes, across Japan's midnight and the trip's start.
    for (let ms = at("2037-12-09T00:00:00+09:00"); ms < at("2037-12-11T00:00:00+09:00"); ms += 7 * 60000) {
      const n = tripNow(s, ms);
      const want = nowIn(tz, ms);
      assert.equal(n.date, want.date);
      assert.equal(n.minutes, want.minutes);
      assert.equal(n.zone, tz);
      assert.equal(n.local, false);
    }
  }
  // A trip whose own zone is not Japan: still its own clock.
  const s = seedState({ trip: { start: "2037-12-10", end: "2037-12-20", tz: "Europe/London" } });
  assert.deepEqual(tn(s, at("2037-12-10T23:30:00Z")), ["2037-12-10", 1410, "Europe/London", false]);
});

test("openDayIndex and daysToGo take the Days clock's date when given", () => {
  const T12 = { start: "2037-12-09", end: "2037-12-20", tz: TZ };
  const days = D9.days;
  const ms = et("2037-12-09T11:45"); // Dec 10 in Japan
  assert.equal(openDayIndex(T12, days, ms), 1, "Japan's date");
  assert.equal(openDayIndex(T12, days, ms, "2037-12-09"), 0, "the clock's date");
  assert.equal(openDayIndex(T12, days, ms, "2037-12-08"), 0, "before the trip");
  assert.equal(openDayIndex(T12, days, ms, "2037-12-21"), 11, "after it");
  const eve = et("2037-12-08T17:00"); // Dec 9 in Japan
  assert.equal(daysToGo(T12, eve), 0);
  assert.equal(daysToGo(T12, eve, "2037-12-08"), 1);
  assert.equal(daysToGo({ start: "2037-12-12", tz: TZ }, eve, "2037-12-08"), 4);
  assert.equal(daysToGo(T12, eve, undefined), 0, "undefined: the trip zone's date");
});

// ---------- #102: the day's main thing, for All days ----------
const ms = (id, time, title, more = {}) => ({ id, date: "2037-12-14", time, title, deleted: false, ...more });
const pic = (stop, more = {}) => ({ id: "tkt" + stop, stop, who: "", page: 1, role: "", gone: "", ...more });

test("mainStop: a ticketed or fixed stop beats an earlier plain one; travel, meals and check-in are left out", () => {
  const plain = ms("a", "09:00", "Morning walk");
  const ticketed = ms("b", "14:00", "Shibuya Sky");
  assert.equal(mainStop([plain, ticketed], [pic("b")]).id, "b", "a ticket picture");
  assert.equal(mainStop([plain, ms("c", "15:00", "Tea house", { tkRef: "ZX81", booked: true })], []).id, "c", "a booking (its facts)");
  assert.equal(mainStop([plain, ms("d", "16:00", "Museum", { fixed: true })], []).id, "d", "fixed");
  assert.equal(mainStop([plain, ticketed], [pic("b", { gone: "yes" })]).id, "a", "a picture taken off is no ticket");
  // A fixed train is travel: left out, so the plain stop is picked.
  assert.equal(mainStop([ms("t", "08:10", "Train north", { fixed: true }), ms("w", "11:00", "Lantern workshop")], []).id, "w");
  for (const t of ["Snow park bus", "Flight ZZ 8 home", "Fly to Osaka", "Airport shuttle", "TAXI to hotel", "Ferry", "Hotel check-in", "Checkout", "Check out", "Ramen at Ichiran", "Coffee", "Breakfast", "Kyoto station", "Drive north", "Transfer"]) {
    assert.equal(mainStop([ms("x", "09:00", t, { fixed: true })], []), null, t);
  }
  // Whole words only: "Busan market" and "Trainspotting" are not travel.
  assert.equal(mainStop([ms("x", "09:00", "Busan market")], []).id, "x");
  assert.equal(mainStop([ms("x", "09:00", "Trainspotting bar")], []).id, "x");
  // Deleted or untitled stops are never picked.
  assert.equal(mainStop([ms("x", "09:00", "Gone", { deleted: true }), ms("y", "10:00", "  ")], []), null);
});

test("mainStop: else the earliest with a time, else the first; only meals: no pick", () => {
  assert.equal(mainStop([ms("l", "12:00", "Later thing"), ms("e", "09:30", "Early thing"), ms("u", "", "Untimed")], []).id, "e");
  assert.equal(mainStop([ms("u1", "", "Buy gloves"), ms("u2", "", "Look around")], []).id, "u1", "untimed only: the first");
  assert.equal(mainStop([ms("b", "08:00", "Breakfast"), ms("l", "12:30", "Lunch in Harajuku"), ms("d", "19:00", "Dinner")], []), null);
  assert.equal(mainStop([], []), null);
  assert.equal(mainStop(undefined, undefined), null);
  // The earliest ticketed one, not the first in the Sheet.
  assert.equal(mainStop([ms("p", "15:00", "Late show", { fixed: true }), ms("q", "10:00", "Early show", { fixed: true })], []).id, "q");
});

test("dayMain: Mika's line, then the picked stop with its time, then the title, then nothing", () => {
  const day = { date: "2037-12-14", city: "Niseko", title: "A slow day in the village", main: "" };
  const stops = [ms("w", "10:30", "Lantern workshop"), ms("o", "09:00", "Other day", { date: "2037-12-15", fixed: true })];
  assert.deepEqual(dayMain({ ...day, main: "  Lanterns and snow " }, stops, []), { text: "Lanterns and snow", time: "", from: "sheet" });
  assert.deepEqual(dayMain(day, stops, []), { text: "Lantern workshop", time: "10:30", from: "stop" });
  assert.deepEqual(dayMain(day, [ms("u", "", "Look around")], []), { text: "Look around", time: "", from: "stop" }, "an untimed pick has no time");
  assert.deepEqual(dayMain(day, [ms("b", "08:45", "Snow park bus", { fixed: true })], []), { text: "A slow day in the village", time: "", from: "title" });
  assert.deepEqual(dayMain({ date: "2037-12-14", city: "Niseko" }, [], []), { text: "", time: "", from: "" });
  assert.deepEqual(dayMain(undefined, undefined, undefined), { text: "", time: "", from: "" });
  // A day from an older backend (no main field) or a hand-typed number reads as not written.
  assert.equal(dayMain({ ...day, main: 7 }, stops, []).from, "stop");
});

// Fix round 1 (#102 review I1): the live trip's shape, every name made up.
// With main blank, each day must lead with a real activity, or its title
// when the day is all travel and filler; ticketed transit never beats a sight.
test("mainStop on a trip shaped like the real one: travel, arrows, flight codes, plurals and filler are passed over", () => {
  let n = 0;
  const st = (date, time, title, more = {}) => ({ id: "rt" + ++n, date, time, title, deleted: false, ...more });
  const D = (d) => "2037-12-" + String(d).padStart(2, "0");
  const stops = [
    st(D(9), "05:30", "Uber to the airport"), st(D(9), "08:15", "ZZ6157 Lakeport → Riverton", { fixed: true }), st(D(9), "13:05", "QX 9 Riverton → Capital", { fixed: true }),
    st(D(10), "15:40", "Land at Terminal 9", { fixed: true }), st(D(10), "17:00", "Monorail → the city"), st(D(10), "18:30", "Check-in at the flat"), st(D(10), "20:00", "Dinner nearby"),
    st(D(11), "08:00", "Breakfast"), st(D(11), "10:00", "Walk the old ski street"), st(D(11), "19:00", "Dinners on the hill"),
    st(D(12), "07:25", "Leave the flat → Hill line to North station", { fixed: true }), st(D(12), "11:00", "Monkey park"),
    st(D(13), "09:10", "Local train Hillside → CAPITAL with bags", { fixed: true }), st(D(13), "11:30", "Old temple walk"), st(D(13), "13:00", "Lunches by the gate"),
    st(D(14), "10:02", "Express 503 Hilltown → Bayside", { fixed: true }), st(D(14), "15:00", "Shinkansen to the coast"), st(D(14), "18:00", "Arrive Bayside"),
    st(D(15), "08:30", "Shuttles to the slopes"), st(D(15), "09:00", "Snowboard the north face", { fixed: true }),
    st(D(16), "08:00", "Morning runs at the resort"), st(D(16), "21:00", "JR rapid Harbour → Capital", { fixed: true }),
    st(D(17), "09:00", "Sleep in"), st(D(17), "11:00", "Free morning"), st(D(17), "16:00", "Christmas market"),
    st(D(18), "09:00", "Pack"), st(D(18), "13:00", "Back alleys of the old town"), st(D(18), "20:00", "Early night"),
    st(D(19), "", "Sleep in"), st(D(19), "", "Vintage shops in the west end"), st(D(19), "19:00", "Last meals together"),
    st(D(20), "07:00", "Taxis to the airport"), st(D(20), "10:45", "ZZ 804 Capital → Lakeport", { fixed: true }), st(D(20), "18:00", "Depart the airport, buses home"),
  ];
  // Tickets on the transit (the first train of Dec 12, the express on Dec 14) and on the park.
  const ids = (title) => stops.find((s) => s.title === title).id;
  const tickets = [pic(ids("Leave the flat → Hill line to North station")), pic(ids("Express 503 Hilltown → Bayside")), pic(ids("Monkey park"))];
  const titles = { 9: "Off we go", 10: "Arrive in the city", 14: "West by train", 20: "Home" };
  const got = {};
  for (let d = 9; d <= 20; d++) got[d] = dayMain({ date: D(d), title: titles[d] || "" }, stops, tickets);
  const want = {
    9: ["Off we go", "", "title"],
    10: ["Arrive in the city", "", "title"],
    11: ["Walk the old ski street", "10:00", "stop"],
    12: ["Monkey park", "11:00", "stop"],
    13: ["Old temple walk", "11:30", "stop"],
    14: ["West by train", "", "title"],
    15: ["Snowboard the north face", "09:00", "stop"],
    16: ["Morning runs at the resort", "08:00", "stop"],
    17: ["Christmas market", "16:00", "stop"],
    18: ["Back alleys of the old town", "13:00", "stop"],
    19: ["Vintage shops in the west end", "", "stop"],
    20: ["Home", "", "title"],
  };
  for (let d = 9; d <= 20; d++) assert.deepEqual([got[d].text, got[d].time, got[d].from], want[d], "Dec " + d);
});

test("mainStop: travel and filler in their other forms", () => {
  const out = ["Two trains north", "Flights home", "Buses to the slopes", "Ferries", "A meal", "Meals", "Check-ins", "Checkouts", "Depart 08:00", "Departs at 9", "Arrives late", "Leave early", "Landing", "Land",
    "Uber", "JR pass day", "Rapid to Otaru", "Shinkansen", "Transfers", "Shuttle", "Taxi", "Sleep in", "Sleeping in", "Free morning", "Free mornings", "Brunches", "Pack", "Early night",
    "Kyoto -> Osaka", "A → B", "ZZ804", "ZZ 8 home", "Q9 123 is not a code but this is AB12"];
  for (const t of out) assert.equal(mainStop([ms("x", "09:00", t, { fixed: true })], []), null, t);
  for (const t of ["Landmark tower", "Busan market", "Trainspotting bar", "Packard museum", "Free gallery", "Sleepy hollow walk", "Arrival hall art", "Day 3 museum", "Ab12 lowercase is a word"]) {
    assert.equal(mainStop([ms("x", "09:00", t)], []).id, "x", t);
  }
});

test("tidyLine: a leave line on one line", () => {
  assert.equal(tidyLine("Leave by 13:50, in 38 min."), "Leave by 13:50 · in 38 min");
  assert.equal(tidyLine("Leave now."), "Leave now");
  assert.equal(tidyLine("Now."), "Now");
  assert.equal(tidyLine("Next, in 12 min."), "In 12 min");
  assert.equal(tidyLine("Leave now. 4 min to spare."), "Leave now · 4 min to spare");
  assert.equal(tidyLine("About 5 min late. Leave now."), "About 5 min late · Leave now");
  assert.equal(tidyLine(""), "");
  assert.equal(tidyLine(undefined), "");
});

test("tripOver: after the last day on the plan by the Days clock; no days, never", async () => {
  const { tripOver } = await import("../js/plan.js");
  const s = { trip: { start: "2037-12-10", tz: "Asia/Tokyo" }, days: [{ date: "2037-12-20" }, { date: "2037-12-10" }, null, { date: 5 }] };
  assert.equal(tripOver(s, Date.parse("2037-12-20T23:59:00+09:00")), false, "the last day itself");
  assert.equal(tripOver(s, Date.parse("2037-12-21T00:00:00+09:00")), true);
  assert.equal(tripOver(s, Date.parse("2037-12-20T10:30:00-05:00")), true, "a phone on Toronto time: Japan's day has turned");
  assert.equal(tripOver({ ...s, days: [] }, Date.parse("2038-01-01T00:00:00Z")), false);
  assert.equal(tripOver(null, Date.parse("2038-01-01T00:00:00Z")), false);
});

// ---- a new open (issue #161) ----
test("#161: a ticket held up stays at a new open while its stop is today and within the next hour, or under way", () => {
  const s = { trip: TRIP, days: DAYS, stops: [stop("lunch", "12:30"), stop("sky", "14:00", { travelMin: 30 }), stop("dinner", "19:00"), stop("pass", ""), stop("tmrw", "09:00", { date: "2037-12-13" }), stop("gone", "13:30", { deleted: true })] };
  assert.equal(KEEP_TICKET_MIN, 60);
  const t = (hhmm, date = "2037-12-12") => at(date + "T" + hhmm + ":00+09:00");
  // Starts within the next 60 minutes: kept; 61 minutes ahead: put away.
  assert.equal(ticketStays(s, "sky", t("13:00")), true);
  assert.equal(ticketStays(s, "sky", t("12:59")), false);
  // Under way: still the day's next stop (R38, 30 minutes of grace).
  assert.equal(ticketStays(s, "sky", t("14:00")), true);
  assert.equal(ticketStays(s, "sky", t("14:29")), true);
  assert.equal(ticketStays(s, "sky", t("14:30")), false);
  // Over: a stop whose time is gone and is no longer next.
  assert.equal(ticketStays(s, "lunch", t("13:20")), false);
  // Not today, no time, deleted, unknown: put away.
  assert.equal(ticketStays(s, "tmrw", t("23:30")), false);
  assert.equal(ticketStays(s, "tmrw", t("08:30", "2037-12-13")), true, "tomorrow's ticket on its own morning");
  assert.equal(ticketStays(s, "pass", t("13:00")), false);
  assert.equal(ticketStays(s, "gone", t("13:20")), false);
  assert.equal(ticketStays(s, "nope", t("13:20")), false);
  assert.equal(ticketStays(null, "sky", t("13:20")), false);
});

test("#161: a return on another day of the trip than the one it went away on", () => {
  const s = { trip: TRIP, days: DAYS };
  assert.equal(newTripDay(s, "2037-12-12", at("2037-12-13T00:05:00+09:00")), true, "across midnight");
  assert.equal(newTripDay(s, "2037-12-12", at("2037-12-12T23:55:00+09:00")), false, "the same day");
  assert.equal(newTripDay(s, "2037-12-09", at("2037-12-10T00:05:00+09:00")), true, "the eve into the first day");
  assert.equal(newTripDay(s, "2037-12-08", at("2037-12-09T08:00:00+09:00")), false, "before the trip");
  assert.equal(newTripDay(s, "2037-12-20", at("2037-12-21T08:00:00+09:00")), false, "after the trip");
  assert.equal(newTripDay(s, null, at("2037-12-13T00:05:00+09:00")), false, "never seen hidden");
  assert.equal(newTripDay({}, "2037-12-12", at("2037-12-13T00:05:00+09:00")), false, "no trip");
});

// ---- #152 C: the stop the group is out for ----

import { outId, outNow, OUT_AHEAD_MIN, OUT_UNDER_WAY_MIN } from "../js/plan.js";

test("(#152) outId: the next stop within the hour, else the stop under way for three hours, one at most", () => {
  const S = [
    { id: "a", time: "09:00", title: "Temple" },
    { id: "b", time: "12:00", title: "Lunch" },
    { id: "c", time: "14:00", title: "Sky deck" },
    { id: "d", time: "", title: "Shopping" },
  ];
  const at = (h, m = 0) => {
    const minutes = h * 60 + m;
    return { state: "today", minutes, nextId: nextStopId(S, minutes), stops: S };
  };
  assert.equal(OUT_AHEAD_MIN, 60);
  assert.equal(OUT_UNDER_WAY_MIN, 180);
  assert.equal(outId(at(7, 0)), null, "07:00: Temple is two hours off, nothing under way");
  assert.equal(outId(at(8, 0)), "a", "08:00: Temple within the hour");
  assert.equal(outId(at(9, 10)), "a", "09:10: Temple started, still next");
  assert.equal(outId(at(10, 0)), "a", "10:00: Temple under way, Lunch two hours off");
  assert.equal(outId(at(11, 0)), "b", "11:00: Lunch within the hour wins");
  assert.equal(outId(at(13, 20)), "c", "13:20: the Sky deck at 14:00");
  assert.equal(outId(at(16, 59)), "c", "under way, under three hours");
  assert.equal(outId(at(17, 0)), null, "three hours after: gone");
  assert.equal(outId({ ...at(13, 20), state: "ahead" }), null, "never on another day's page");
  assert.equal(outId({ ...at(13, 20), minutes: null }), null);
  assert.equal(outNow(S[2], at(13, 20)), true);
  assert.equal(outNow(S[1], at(13, 20)), false);
  assert.equal(outNow(S[3], at(13, 20)), false, "a stop with no time never");
});

// #169 B: a stub is used from 2 hours after its stop's time (the zone of its day), or from the next day with no time.
test("stubUsed: 2 hours after the stop's time, not before", () => {
  const s = { status: "ready", trip: TRIP, days: DAYS, eves: [] };
  const st = { id: "a", date: "2037-12-12", time: "09:00" };
  assert.equal(stubUsed(s, st, at("2037-12-12T10:59:00+09:00")), false, "1 h 59 min after");
  assert.equal(stubUsed(s, st, at("2037-12-12T11:00:00+09:00")), true, "2 h after");
  assert.equal(stubUsed(s, st, at("2037-12-12T08:00:00+09:00")), false, "before");
  assert.equal(stubUsed(s, st, at("2037-12-13T08:00:00+09:00")), true, "next day");
});
test("stubUsed: no time is used from the next day; no date never", () => {
  const s = { status: "ready", trip: TRIP, days: DAYS, eves: [] };
  const pass = { id: "p", date: "2037-12-12", time: "" };
  assert.equal(stubUsed(s, pass, at("2037-12-12T23:30:00+09:00")), false, "the same day");
  assert.equal(stubUsed(s, pass, at("2037-12-13T00:10:00+09:00")), true, "the next day");
  assert.equal(stubUsed(s, { id: "n", time: "09:00" }, at("2037-12-30T12:00:00+09:00")), false);
  assert.equal(stubUsed(s, { id: "n", date: "", time: "" }, at("2037-12-30T12:00:00+09:00")), false);
});
test("stubUsed: judged in the zone of the stop's day", () => {
  const days = DAYS.map((d) => (d.date === "2037-12-12" ? { ...d, tz: "America/Toronto" } : d));
  const s = { status: "ready", trip: TRIP, days, eves: [] };
  const st = { id: "a", date: "2037-12-12", time: "09:00" }; // 09:00 Toronto is 23:00 Tokyo, +14 h
  assert.equal(stubUsed(s, st, at("2037-12-12T10:59:00-05:00")), false);
  assert.equal(stubUsed(s, st, at("2037-12-12T11:00:00-05:00")), true);
});

// #181 C: Who paid? under the stop that has just passed.
test("looksLikeFlight: words, the plane sign and a flight number as typed", () => {
  assert.equal(looksLikeFlight({ title: "Kumo Air 204 to Sapporo" }), true);
  assert.equal(looksLikeFlight({ title: "Fly out", detail: "Flight KA204, gate 12" }), true);
  assert.equal(looksLikeFlight({ title: "✈ Haneda" }), true);
  assert.equal(looksLikeFlight({ title: "Leave", detail: "KA 204 departs" }), true);
  assert.equal(looksLikeFlight({ title: "Dinner in Shibuya", detail: "Table for 3 at 1830" }), false);
  assert.equal(looksLikeFlight({ title: "Ramen at 12 Chome" }), false);
  assert.equal(looksLikeFlight({}), false);
});

test("paidAskId: the last stop that has passed, unless held, a flight, or rung up since", () => {
  const D = "2037-12-12";
  const st = (id, time, over = {}) => ({ id, date: D, time, title: "Stop " + id, ...over });
  const stops = [st("a", "10:00"), st("b", "12:00"), st("c", "13:30"), st("d", "")];
  // 13:20: the next is c; b is the last that has passed.
  assert.equal(paidAskId(stops, 13 * 60 + 20, "c"), "b");
  // 10:30 and the next is b: a.
  assert.equal(paidAskId(stops, 10 * 60 + 30, "b"), "a");
  // Nothing has passed yet, a stop with no time never counts.
  assert.equal(paidAskId(stops, 9 * 60, "a"), null);
  // Held (a ticket, a booking, one to come): paid for before.
  assert.equal(paidAskId(stops, 13 * 60 + 20, "c", { held: (x) => x.id === "b" }), null);
  // A flight.
  assert.equal(paidAskId([st("b", "12:00", { title: "Kumo Air 204" })], 13 * 60, null), null);
  // Rung up since it began: asked with the instant of 12:00 Tokyo time.
  let at = null;
  assert.equal(paidAskId(stops, 13 * 60 + 20, "c", { rungSince: (ms) => ((at = ms), true) }), null);
  assert.equal(at, Date.parse("2037-12-12T12:00:00+09:00"));
  assert.equal(paidAskId(stops, 13 * 60 + 20, "c", { rungSince: () => false }), "b");
  // Deleted stops are out.
  assert.equal(paidAskId([st("a", "10:00"), st("b", "12:00", { deleted: true })], 13 * 60, null), "a");
  // The zone is the day's own.
  assert.equal(paidAskId(stops, 13 * 60 + 20, "c", { tz: "America/Toronto", rungSince: (ms) => ((at = ms), false) }), "b");
  assert.equal(at, Date.parse("2037-12-12T12:00:00-05:00"));
});

import { oneAsk, ASK_SWAP_MIN } from "../js/plan.js";
test("(#188 B) oneAsk: Lost? for the first hour, then Who paid?; different stops keep both", () => {
  assert.equal(ASK_SWAP_MIN, 60);
  assert.deepEqual(oneAsk({ out: "a", paid: "b", sinceMin: 5 }), { out: "a", paid: "b" });
  assert.deepEqual(oneAsk({ out: "a", paid: "a", sinceMin: 0 }), { out: "a", paid: null });
  assert.deepEqual(oneAsk({ out: "a", paid: "a", sinceMin: 59 }), { out: "a", paid: null });
  assert.deepEqual(oneAsk({ out: "a", paid: "a", sinceMin: 60 }), { out: null, paid: "a" });
  assert.deepEqual(oneAsk({ out: "a", paid: "a", sinceMin: 179 }), { out: null, paid: "a" });
  assert.deepEqual(oneAsk({ out: "a", paid: null, sinceMin: 90 }), { out: "a", paid: null });
  assert.deepEqual(oneAsk({ out: null, paid: "a", sinceMin: 90 }), { out: null, paid: "a" });
});

test("paidAskId: a bag collected or left is not paid for; a bag sent is (cash)", () => {
  const AT = 800; // 13:20
  const mk = (sign) => [stop("a", "10:00", { signJp: sign }), stop("b", "15:00")];
  assert.equal(paidAskId(mk("受取"), AT, "b"), null);
  assert.equal(paidAskId(mk("預け"), AT, "b"), null);
  assert.equal(paidAskId(mk("発送"), AT, "b"), "a");
  assert.equal(paidAskId(mk(""), AT, "b"), "a");
});

// ---- the way home over the date line (Stops.tz; audit 2026-12-07, tickets #1) ----
// The last day on Japan's clock; its last three stops on Eastern time, after Japan's midnight.
import { stopClocks, stopMin, stopInstant, stopZone, tripOver } from "../js/plan.js";
const ET_TZ = "America/New_York";
const HOME_DAY = [
  { id: "h1", date: "2037-12-20", time: "12:10", title: "Leave for the airport", deleted: false },
  { id: "h2", date: "2037-12-20", time: "15:20", title: "ZZ612", deleted: false },
  { id: "h3", date: "2037-12-20", time: "14:05", tz: ET_TZ, title: "Land", deleted: false },
  { id: "h4", date: "2037-12-20", time: "16:45", tz: ET_TZ, title: "ZZ2871", deleted: false },
  { id: "h5", date: "2037-12-20", time: "18:30", tz: ET_TZ, title: "Land home", deleted: false },
];
const homeState = (stops = HOME_DAY) => ({ trip: TRIP, days: DAYS, eves: [], stops: stopClocks(TRIP, DAYS, stops) });
const etAt = (hm) => at("2037-12-20T" + hm + ":00-05:00");

test("stopClocks: a stop in its own zone is placed on its day's clock by its instant; every other stop is left as it is", () => {
  const out = stopClocks(TRIP, DAYS, HOME_DAY);
  assert.equal(out[0], HOME_DAY[0], "the same object: no zone of its own");
  assert.equal(out[1], HOME_DAY[1]);
  // 14:05 Eastern on Dec 20 is 04:05 on Dec 21 in Japan: 1440 + 245.
  assert.deepEqual(out.slice(2).map((x) => x.dayMin), [1685, 1845, 1950]);
  assert.deepEqual(out.map(stopMin), [730, 920, 1685, 1845, 1950]);
  assert.equal(HOME_DAY[2].dayMin, undefined, "the stops given are never changed");
  // Its own zone the same as its day's, a zone that is not real, no time, no date: no dayMin; a stale one taken off.
  const plain = stopClocks(TRIP, DAYS, [
    { id: "a", date: "2037-12-20", time: "10:00", tz: TZ },
    { id: "b", date: "2037-12-20", time: "10:00", tz: "Nowhere/At_All" },
    { id: "c", date: "2037-12-20", time: "", tz: ET_TZ },
    { id: "d", date: "", time: "10:00", tz: ET_TZ },
    { id: "e", date: "2037-12-20", time: "10:00", dayMin: 5 },
  ]);
  assert.deepEqual(plain.map((x) => x.dayMin), [undefined, undefined, undefined, undefined, undefined]);
  assert.equal(stopMin(plain[4]), 600);
  // On a day in its own zone (Days.tz), a stop in Japan's zone: before that day's midnight is negative.
  const zoned = stopClocks(TRIP, [{ date: "2037-12-09", tz: ET_TZ }], [{ id: "z", date: "2037-12-09", time: "09:00", tz: TZ }]);
  assert.equal(zoned[0].dayMin, -300, "09:00 in Japan is 19:00 the evening before in Eastern time");
  assert.equal(stopZone(TRIP, { date: "2037-12-09", tz: ET_TZ }, { tz: "" }), ET_TZ);
  assert.equal(stopZone(TRIP, null, { tz: ET_TZ }), ET_TZ);
});

test("stopsFor and the next stop: the Eastern stops after the flight, in the order they happen", () => {
  const s = homeState();
  const day = stopsFor(s.stops, "2037-12-20");
  assert.deepEqual(day.map((x) => x.id), ["h1", "h2", "h3", "h4", "h5"]);
  // 23:59 in Japan: the flight has gone, the landing is next, the connection not past.
  assert.equal(nextStopId(day, 1439), "h3");
  assert.equal(isPast(day[3], 1439, "h3"), false);
  // On past Japan's midnight: 15:00 Eastern is 1800; the connection next, its grace to 17:15 Eastern.
  assert.equal(nextStopId(day, 1800), "h4");
  assert.equal(nextStopId(day, 1845 + NEXT_GRACE_MIN - 1), "h4");
  assert.equal(nextStopId(day, 1845 + NEXT_GRACE_MIN), "h5");
  assert.equal(nextLine(day[3], 1800), "Next, in 45 min.");
  // A leave line prints the stop's own clock, never Japan's.
  assert.equal(nextLine({ ...day[3], travelMin: 20 }, 1800), "Leave by 16:25, in 25 min.");
  assert.equal(outId({ state: "today", minutes: 1800, nextId: "h4", stops: day }), "h4");
});

test("daySpan and tripNow: the last day holds past Japan's midnight until 30 minutes after its last Eastern stop", () => {
  const s = homeState();
  const begins = at("2037-12-20T00:00:00+09:00");
  assert.deepEqual(daySpan(s, "2037-12-20"), { begins, ends: etAt("19:00") });
  // A trip with no such stop: no span on a day in the trip's zone, as before.
  assert.equal(daySpan({ trip: TRIP, days: DAYS, stops: [] }, "2037-12-20"), null);
  assert.equal(daySpan(homeState(HOME_DAY.slice(0, 2)), "2037-12-20"), null);
  const now = (ms) => tripNow(s, ms);
  assert.deepEqual(now(at("2037-12-20T06:00:00+09:00")), { date: "2037-12-20", minutes: 360, zone: TZ, local: false });
  assert.deepEqual(now(at("2037-12-20T23:59:00+09:00")), { date: "2037-12-20", minutes: 1439, zone: TZ, local: false });
  assert.deepEqual(now(etAt("10:00")), { date: "2037-12-20", minutes: 1440, zone: TZ, local: false }, "Japan's midnight");
  assert.deepEqual(now(etAt("17:05")), { date: "2037-12-20", minutes: 1865, zone: TZ, local: false });
  assert.deepEqual(now(etAt("18:55")), { date: "2037-12-20", minutes: 1975, zone: TZ, local: false });
  assert.deepEqual(now(etAt("19:00")), { date: "2037-12-21", minutes: 540, zone: TZ, local: false }, "then Japan's own day");
  assert.equal(tripOver(s, etAt("18:55")), false);
  assert.equal(tripOver(s, etAt("19:00")), true);
  // Never into the next row's day: with a Dec 21 row the day ends at Japan's midnight, as before.
  const more = { ...s, days: DAYS.concat([{ date: "2037-12-21" }]) };
  assert.equal(daySpan(more, "2037-12-20"), null);
  assert.equal(tripNow(more, etAt("13:00")).date, "2037-12-21");
});

test("stubUsed and stopInstant: an Eastern stop is used two hours after its own time, not Japan's", () => {
  const s = homeState();
  const conn = s.stops.find((x) => x.id === "h4");
  assert.equal(stopInstant(s, conn), etAt("16:45"));
  assert.equal(stubUsed(s, conn, etAt("18:44")), false);
  assert.equal(stubUsed(s, conn, etAt("18:45")), true);
  assert.equal(stubUsed(s, conn, at("2037-12-20T18:45:00+09:00")), false, "18:45 in Japan, 04:45 Eastern: long before");
  assert.equal(ticketStays(s, "h4", etAt("16:30")), true);
});
