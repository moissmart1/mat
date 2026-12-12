import test from "node:test";
import assert from "node:assert/strict";
import { localDay } from "../js/format.js";
import { missing, ownerOf, rollRow, rollStamps, shortDay, stampDay, ROLL_NOTE, staleWords, arrivalDays, checkinCloses, clockMinutes, arrivalAt, pinGap, notePhones, phoneKey } from "../js/check.js";

// Made-up trip: Thu Dec 10 to Sun Dec 20, in Japan; the eve is Wed Dec 9.
const DAYS = Array.from({ length: 11 }, (_, i) => ({ date: "2037-12-" + String(10 + i).padStart(2, "0") }));
const EVES = [{ date: "2037-12-09", kind: "eve" }];
const NOW = Date.parse("2037-12-05T10:00:00+09:00");
const AT = (date, time = "10:00") => Date.parse(date + "T" + time + ":00+09:00");
const full = (id, first, last, more = {}) => ({ id, name: "Stay " + id, nameJp: "宿", addressJp: "住所", tkRef: "R1", firstNight: first, lastNight: last, ...more });
// Stays that cover every night from Dec 9 to Dec 19: nothing to report from the stays.
const COVER = [full("sA", "2037-12-09", "2037-12-14"), full("sB", "2037-12-15", "2037-12-19")];
const T = (id, where, extra = {}) => ({ id, ...where, who: "", page: 1, mime: "image/png", ...extra });
const st = (more = {}) => ({
  status: "ready",
  ticketsReady: true,
  personal: true,
  me: "Mika",
  people: [{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }],
  trip: { start: "2037-12-10", tz: "Asia/Tokyo" },
  eves: EVES,
  days: DAYS,
  stops: [],
  stays: COVER,
  tickets: [],
  ...more,
});
const ids = (s, now = NOW) => missing(s, now).map((l) => l.id);
const stop = (id, more = {}) => ({ id, date: "2037-12-12", time: "10:00", title: "Stop " + id, place: "Somewhere", ...more });

test("not the owner: ownerOf is false on a friend's link, on the shared link, with nobody chosen", () => {
  assert.equal(ownerOf(st()), true);
  assert.equal(ownerOf(st({ me: "mika " })), true, "names match as the backend matches them");
  assert.equal(ownerOf(st({ me: "Aron" })), false);
  assert.equal(ownerOf(st({ personal: false })), false);
  assert.equal(ownerOf(st({ me: null })), false);
  assert.equal(ownerOf(st({ people: [] })), false);
  assert.equal(ownerOf(null), false);
});

test("a night with no stay is one line; a run of nights is one line dated its first night", () => {
  const one = missing(st({ stays: [full("sA", "2037-12-09", "2037-12-12"), full("sB", "2037-12-14", "2037-12-19")] }), NOW);
  assert.deepEqual(one.map((l) => [l.id, l.date, l.title]), [["night:2037-12-13", "2037-12-13", "No stay for this night"]]);
  assert.equal(one[0].label, "宿泊 Stay");
  assert.deepEqual(one[0].open, { type: "day", date: "2037-12-13" });
  const run = missing(st({ stays: [full("sA", "2037-12-09", "2037-12-11"), full("sB", "2037-12-15", "2037-12-19")] }), NOW);
  assert.deepEqual(run.map((l) => [l.id, l.title]), [["night:2037-12-12", "No stay for 3 nights"]]);
  const two = missing(st({ stays: [full("sA", "2037-12-10", "2037-12-11"), full("sB", "2037-12-13", "2037-12-14"), full("sC", "2037-12-16", "2037-12-19")] }), NOW);
  assert.deepEqual(two.map((l) => l.id), ["night:2037-12-09", "night:2037-12-12", "night:2037-12-15"]);
});

test("the reason names the stays either side: Between, After, Before, No stays yet", () => {
  const why = (stays) => missing(st({ stays }), NOW).filter((l) => l.kind === "night").map((l) => l.why);
  assert.deepEqual(why([full("sA", "2037-12-09", "2037-12-12", { name: "Asakusa hotel" }), full("sB", "2037-12-14", "2037-12-19", { name: "Niseko lodge" })]), ["Between Asakusa hotel and Niseko lodge"]);
  assert.deepEqual(why([full("sA", "2037-12-09", "2037-12-12", { name: "Asakusa hotel" })]), ["After Asakusa hotel"]);
  assert.deepEqual(why([full("sB", "2037-12-14", "2037-12-19", { name: "Niseko lodge" })]), ["Before Niseko lodge"]);
  assert.deepEqual(why([]), ["No stays yet"]);
  assert.deepEqual(why([full("sA", "2037-12-09", "2037-12-12", { name: "", nameJp: "浅草" }), full("sB", "2037-12-14", "2037-12-19")]), ["Between 浅草 and Stay sB"]);
});

test("eve rows count as nights; the last day has no night", () => {
  assert.deepEqual(ids(st({ stays: [full("sA", "2037-12-10", "2037-12-19")] })), ["night:2037-12-09"], "the eve's night");
  assert.deepEqual(ids(st({ stays: [full("sA", "2037-12-09", "2037-12-18")] })), ["night:2037-12-19"], "the night before the last day");
  assert.deepEqual(ids(st({ stays: [full("sA", "2037-12-09", "2037-12-19")] })), [], "Dec 20 has no night");
  assert.deepEqual(ids(st({ eves: [], stays: [full("sA", "2037-12-10", "2037-12-19")] })), []);
});

test("a stay with a Japanese name or an address is not missing either", () => {
  const stays = (extra) => [full("sA", "2037-12-09", "2037-12-14", extra), COVER[1]];
  const jp = (extra) => ids(st({ stays: stays(extra) })).filter((i) => i.startsWith("stay-jp"));
  assert.deepEqual(jp({ nameJp: "", addressJp: "" }), ["stay-jp:sA"]);
  assert.deepEqual(jp({ nameJp: "  ", addressJp: undefined }), ["stay-jp:sA"]);
  assert.deepEqual(jp({ nameJp: "", addressJp: "住所" }), []);
  assert.deepEqual(jp({ nameJp: "宿", addressJp: "" }), []);
  const line = missing(st({ stays: stays({ nameJp: "", addressJp: "", name: "Asakusa hotel" }) }), NOW)[0];
  assert.equal(line.title, "Asakusa hotel, 6 nights");
  assert.equal(line.why, "No Japanese name or address: nothing to show a driver");
  assert.deepEqual(line.open, { type: "stay", id: "sA" });
  assert.equal(line.date, "2037-12-09");
});

test("a stay with a booking ref, or a picture, has its booking; a link alone does not", () => {
  const book = (extra, more = {}) => ids(st({ stays: [full("sA", "2037-12-09", "2037-12-14", { tkRef: "", ...extra }), COVER[1]], ...more })).filter((i) => i.startsWith("stay-booking"));
  assert.deepEqual(book({}), ["stay-booking:sA"]);
  assert.deepEqual(book({ link: "https://example.test/b" }), ["stay-booking:sA"], "a link alone is no use with no signal");
  assert.deepEqual(book({ tkRef: "ABC123" }), []);
  assert.deepEqual(book({}, { tickets: [T("p1", { stay: "sA" })] }), []);
  assert.deepEqual(book({}, { tickets: [T("p1", { stay: "sA" }, { gone: true })] }), ["stay-booking:sA"]);
  assert.deepEqual(book({}, { tickets: [T("p1", { stay: "sA" })], ticketsReady: false }), ["stay-booking:sA"], "before migrate pictures count as none");
  const line = missing(st({ stays: [full("sA", "2037-12-09", "2037-12-10", { tkRef: "" }), full("sB", "2037-12-11", "2037-12-19")] }), NOW)[0];
  assert.equal(line.title, "Stay sA, 2 nights");
  assert.equal(line.why, "No booking number or page");
  assert.deepEqual(line.open, { type: "stay-edit", id: "sA" });
});

test("a fixed-time stop with no picture and no facts is missing a ticket; a reference alone is enough", () => {
  const fixed = (more = {}, extra = {}) => st({ stops: [stop("x1", { fixed: true, ...more })], ...extra });
  const line = missing(fixed(), NOW)[0];
  assert.deepEqual([line.id, line.kind, line.title, line.why, line.label], ["ticket:x1", "ticket", "Stop x1, 10:00", "Fixed time, no ticket or reference", "券 Ticket"]);
  assert.deepEqual(line.open, { type: "stop", id: "x1" });
  assert.deepEqual(ids(fixed({ tkRef: "R-77" })), []);
  assert.deepEqual(ids(fixed({}, { tickets: [T("p1", { stop: "x1" })] })), []);
  // A booking alone (its pages, version 50) is not "no ticket" either.
  assert.deepEqual(ids(fixed({}, { tickets: [T("b1", { stop: "x1", role: "booking" })] })), []);
  assert.deepEqual(ids(fixed({}, { tickets: [T("b1", { stop: "x1", role: "booking", gone: true })] })), ["ticket:x1"], "a removed one is nothing");
  assert.deepEqual(ids(fixed({ tkLater: "boarding" })), [], "a boarding pass at check-in is known: not missing");
  assert.deepEqual(ids(fixed({ fixed: false })), []);
  assert.equal(missing(fixed({ time: "" }), NOW)[0].title, "Stop x1");
});

test("codes for some: names the holders and the others in trip order; a picture for everyone clears it", () => {
  const s = (tickets, people) => st({ stops: [stop("c1")], tickets, ...(people ? { people } : {}) });
  const why = (state) => missing(state, NOW).filter((l) => l.kind === "codes").map((l) => l.why);
  assert.deepEqual(why(s([T("a", { stop: "c1" }, { who: "Mika" })])), ["A code for Mika, none for Aron and Tess"]);
  assert.deepEqual(why(s([T("a", { stop: "c1" }, { who: "Tess" }), T("b", { stop: "c1" }, { who: "Mika" })])), ["Codes for Mika and Tess, none for Aron"]);
  assert.deepEqual(why(s([T("a", { stop: "c1" }, { who: "Mika" }), T("b", { stop: "c1" }, { who: "Aron" })], [{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }, { name: "Kenji" }])), ["Codes for Mika and Aron, none for Tess and Kenji"]);
  assert.deepEqual(why(s([T("a", { stop: "c1" }, { who: "Mika" }), T("b", { stop: "c1" }, { who: "Aron" }), T("c", { stop: "c1" }, { who: "tess" })])), [], "all three hold one (any case)");
  assert.deepEqual(why(s([T("a", { stop: "c1" }, { who: "Mika" }), T("b", { stop: "c1" }, { who: "" })])), [], "one for everyone");
  assert.deepEqual(why(s([T("a", { stop: "c1" }, { who: "" })])), [], "a plain picture is not per person");
  assert.equal(missing(s([T("a", { stop: "c1" }, { who: "Mika" })]), NOW).find((l) => l.kind === "codes").label, "券 Ticket");
});

test("a stop with a place, a Maps link as its place, or a position has its place", () => {
  const place = (more) => ids(st({ stops: [stop("p1", { place: "", fixed: true, tkRef: "R", ...more })] })).filter((i) => i.startsWith("place"));
  assert.deepEqual(place({}), ["place:p1"]);
  assert.deepEqual(place({ place: "  " }), ["place:p1"]);
  assert.deepEqual(place({ place: "Meiji Jingu" }), []);
  assert.deepEqual(place({ place: "https://maps.example.test/x" }), []);
  assert.deepEqual(place({ lat: 35.67, lng: 139.7 }), []);
  assert.deepEqual(place({ lat: "35.67", lng: "139.7" }), []);
  assert.deepEqual(place({ lat: 35.67 }), ["place:p1"], "half a position is none");
  assert.deepEqual(place({ lat: "", lng: "" }), ["place:p1"]);
  const line = missing(st({ stops: [stop("p1", { place: "", fixed: true, tkRef: "R" })] }), NOW)[0];
  assert.equal(line.why, "No place: Directions has only the name to go on");
  assert.equal(line.label, "行先 Place");
});

test("nothing dated before today counts; a stay that began before today is dated today", () => {
  const stays = [full("sA", "2037-12-09", "2037-12-14", { nameJp: "", addressJp: "" }), full("sB", "2037-12-15", "2037-12-19")];
  const base = (more) => st({ stays, stops: [stop("old", { date: "2037-12-11", place: "", fixed: true, tkRef: "R" }), stop("new", { date: "2037-12-13", place: "", fixed: true, tkRef: "R" })], ...more });
  assert.deepEqual(ids(base(), NOW), ["stay-jp:sA", "place:old", "place:new"], "before the trip: all of it");
  const mid = AT("2037-12-12");
  assert.deepEqual(missing(base(), mid).map((l) => [l.id, l.date]), [["stay-jp:sA", "2037-12-12"], ["place:new", "2037-12-13"]]);
  assert.deepEqual(ids(base(), AT("2037-12-15")), [], "the stay's last night has passed");
  assert.deepEqual(ids(base(), AT("2037-12-14")), ["stay-jp:sA"], "its last night is tonight");
  // Nights: only from today on.
  const gap = st({ stays: [full("sA", "2037-12-09", "2037-12-10"), full("sB", "2037-12-15", "2037-12-19")] });
  assert.deepEqual(ids(gap, AT("2037-12-13")), ["night:2037-12-13"]);
  assert.deepEqual(ids(gap, AT("2037-12-21")), [], "after the trip nothing is ahead");
});

test("deleted stops and stays, and stops off the plan, give nothing", () => {
  const s = st({
    stays: [...COVER, full("dead", "2037-12-12", "2037-12-13", { deleted: true, nameJp: "", addressJp: "", tkRef: "" })],
    stops: [stop("d1", { deleted: true, place: "", fixed: true, tkRef: "R" }), null, { id: "", date: "2037-12-12" }, { date: "2037-12-12", title: "No id" }, stop("ok1")],
  });
  assert.deepEqual(ids(s), []);
  const gone = st({ stays: [full("sA", "2037-12-09", "2037-12-19", { deleted: true })] });
  assert.equal(missing(gone, NOW).filter((l) => l.kind === "night").length, 1, "a deleted stay covers no night");
});

test("order: by date, stays first, then stops by time, untimed last", () => {
  const s = st({
    stays: [full("sA", "2037-12-09", "2037-12-12", { nameJp: "", addressJp: "", tkRef: "" }), full("sB", "2037-12-14", "2037-12-19")],
    stops: [
      stop("z", { date: "2037-12-12", time: "", title: "Untimed", place: "", fixed: true, tkRef: "R" }),
      stop("y", { date: "2037-12-12", time: "15:00", title: "Late", place: "", fixed: true, tkRef: "R" }),
      stop("x", { date: "2037-12-12", time: "09:00", title: "Early", place: "", fixed: true, tkRef: "R" }),
      stop("w", { date: "2037-12-10", time: "09:00", title: "First day", place: "", fixed: true, tkRef: "R" }),
      stop("v", { date: "2037-12-12", time: "09:00", title: "Another early", place: "", fixed: true, tkRef: "R" }),
    ],
  });
  assert.deepEqual(ids(s), ["stay-jp:sA", "stay-booking:sA", "place:w", "place:v", "place:x", "place:y", "place:z", "night:2037-12-13"]);
});

test("one stop can give two lines; ids are stable", () => {
  const s = st({ stops: [stop("two", { fixed: true, place: "" })] });
  assert.deepEqual(ids(s), ["ticket:two", "place:two"], "kind order 4 then 6");
  const again = ids(st({ stops: [stop("two", { fixed: true, place: "", title: "Renamed" })] }), AT("2037-12-06"));
  assert.deepEqual(again, ["ticket:two", "place:two"], "a rename and a later day keep the ids");
  assert.deepEqual(ids(st({ stays: [full("sA", "2037-12-09", "2037-12-12"), full("sB", "2037-12-14", "2037-12-19")] })), ["night:2037-12-13"]);
});

test("a state with nothing loaded gives nothing and does not throw", () => {
  assert.deepEqual(missing(null, NOW), []);
  assert.deepEqual(missing({}, NOW), []);
  assert.deepEqual(missing({ trip: null, days: "x", stops: {}, stays: null }, NOW), []);
});

// ---------- the roll call (issue 96) ----------

const R = (name, more = {}) => ({ name, opened: "2037-11-25", ready: null, said: "", linkDay: "2037-11-22", ...more });

const ST = (day) => ({ who: "x", seed: 7, at: "2037-11-28T14:00:00.000Z", day });

test("the row states, with the book's first stamp", () => {
  const words = (r) => r.lines.map((l) => (l.not ? "!" : "") + l.text);
  // The owner (this phone): his stamp if he has pressed it, else the empty ring; the ready box from this phone's own answer now.
  const me = rollRow(R("Mika", { ready: false, said: "2037-11-24" }), { owner: true, ownReady: true, stamp: ST("2037-11-28") });
  assert.deepEqual([words(me), me.stamped, me.stampedLabel, me.ready, me.readyLabel], [["This phone"], "11.28", "Stamped Nov 28", "ok", "Ready"]);
  const bare = rollRow(R("Mika"), { owner: true });
  assert.deepEqual([words(bare), bare.stamped, bare.stampedLabel], [["This phone"], "", "No stamp yet"]);
  assert.deepEqual([rollRow(R("Mika"), { owner: true, ownReady: false }).ready, rollRow(R("Mika"), { owner: true, ownReady: false }).readyLabel], ["no", "Not ready"]);
  assert.deepEqual([rollRow(R("Mika"), { owner: true }).ready, rollRow(R("Mika"), { owner: true }).readyLabel], ["no", "Nothing said yet"]);
  // Not opened, no stamp, with a link: as before.
  const shut = rollRow(R("Tess", { opened: "" }));
  assert.deepEqual([words(shut), shut.stamped, shut.stampedLabel, shut.ready, shut.readyLabel], [["!Not opened yet", "Link made Nov 22"], "", "No stamp yet", "no", "Nothing said yet"]);
  // Not opened, no link.
  const none = rollRow(R("Tess", { opened: "", linkDay: "" }));
  assert.deepEqual([words(none), none.stamped, none.ready], [["!No link yet"], "", "no"]);
  // Opened, no stamp: the missing stamp first, then what the phone said.
  assert.deepEqual(words(rollRow(R("Aron"))), ["!No stamp yet", "Opened Nov 25"]);
  assert.deepEqual(words(rollRow(R("Aron", { ready: true, said: "2037-11-26" }))), ["!No stamp yet", "Opened Nov 25 · ready for no signal"]);
  assert.deepEqual(words(rollRow(R("Aron", { ready: false, said: "2037-11-26" }))), ["!No stamp yet", "Opened Nov 25 · phone not ready"]);
  const open = rollRow(R("Aron", { ready: true }));
  assert.deepEqual([open.stamped, open.stampedLabel, open.ready, open.readyLabel], ["", "No stamp yet", "ok", "Ready"]);
  // Stamped: ready, not ready, nothing said.
  const yes = rollRow(R("Aron", { ready: true, said: "2037-11-26" }), { stamp: ST("2037-11-28") });
  assert.deepEqual([words(yes), yes.stamped, yes.stampedLabel, yes.ready, yes.readyLabel], [["Stamped Nov 28 · ready for no signal"], "11.28", "Stamped Nov 28", "ok", "Ready"]);
  const no = rollRow(R("Aron", { ready: false, said: "2037-11-27" }), { stamp: ST("2037-11-28") });
  assert.deepEqual([words(no), no.ready, no.readyLabel], [["Stamped Nov 28", "!Phone not ready yet, said Nov 27"], "no", "Not ready"]);
  assert.deepEqual(words(rollRow(R("Aron", { ready: false }), { stamp: ST("2037-11-28") })), ["Stamped Nov 28", "!Phone not ready yet"]);
  const quiet = rollRow(R("Aron"), { stamp: ST("2037-11-28") });
  assert.deepEqual([words(quiet), quiet.ready, quiet.readyLabel], [["Stamped Nov 28", "Nothing said about no signal yet"], "no", "Nothing said yet"]);
  // Stamped but the roll has no opened day for them: stamped wins.
  assert.deepEqual(words(rollRow(R("Aron", { opened: "", ready: true }), { stamp: ST("2037-11-28") })), ["Stamped Nov 28 · ready for no signal"]);
  // A stamp with no usable day shows nobody stamped.
  assert.equal(rollRow(R("Aron"), { stamp: { ...ST("soon") } }).stamped, "");
  // A book with no issue row: nobody is shown stamped, and the words are as they were.
  const old = rollRow(R("Aron", { ready: false, said: "2037-11-26" }), { book: false });
  assert.deepEqual([words(old), old.stamped, old.stampedLabel], [["!Not ready yet, said Nov 26"], "", "No stamp yet"]);
  assert.deepEqual(words(rollRow(R("Aron"), { book: false })), ["Opened Nov 25", "Nothing said about no signal yet"]);
  assert.deepEqual(words(rollRow(R("Aron", { ready: true, said: "2037-11-26" }), { book: false })), ["Ready for no signal, said Nov 26"]);
});

test("rollStamps: who has pressed the book's first stamp, and the day it was pressed", () => {
  const ISS = { id: "iss", date: "", name_ja: "発行", name_en: "Issued", motif: "crest", ink: "shu", shape: "round" };
  const D1 = { id: "d1", date: "2030-01-05", name_ja: "一", name_en: "One", motif: "lamp", ink: "ai", shape: "round" };
  const press = (who, def, at, extra = {}) => ({ def, who, at, seed: 5, ...extra });
  const s = { trip: { tz: "Asia/Tokyo", start: "2030-01-05" }, stampDefs: [D1, ISS], stamps: [
    press("Aron", "iss", "2030-01-02T15:00:00.000Z"),
    press("Tess", "iss", "2030-01-04T15:00:00.000Z"),
    press("Mika", "iss", "2030-01-02T15:00:00.000Z", { gone: true }),
    press("Aron", "d1", "2030-01-05T01:00:00.000Z"),
  ] };
  const got = rollStamps(s);
  assert.deepEqual([...got.keys()], ["Aron", "Tess"], "a day stamp and a lifted one are not stamp zero");
  // The day by the phone's own date (#175), as the person's own book draws it.
  assert.equal(got.get("Aron").day, localDay(Date.parse("2030-01-02T15:00:00.000Z")));
  assert.equal(got.get("Tess").day, localDay(Date.parse("2030-01-04T15:00:00.000Z")));
  assert.equal(got.get("Aron").seed, 5);
  assert.equal(rollStamps({ ...s, stampDefs: [D1] }).size, 0, "no issue row: nobody");
  assert.equal(rollStamps({ stamps: s.stamps }).size, 0);
  assert.equal(rollStamps(null).size, 0);
  // Never Japan's day when the phone's own day is still the one before.
  const t = (at) => rollStamps({ ...s, stamps: [press("Aron", "iss", at)] }).get("Aron").day;
  assert.equal(t("2030-01-04T15:00:00.000Z"), localDay(Date.parse("2030-01-04T15:00:00.000Z")));
});

test("the roll call's note", () => {
  assert.equal(ROLL_NOTE, "Each person presses the book’s stamp once. Each phone also says whether it is ready for no signal.");
});

test("dates from the date string alone: Nov 25 and 11.25", () => {
  assert.equal(shortDay("2037-11-25"), "Nov 25");
  assert.equal(shortDay("2037-12-01"), "Dec 1");
  assert.equal(shortDay("2038-01-09"), "Jan 9");
  assert.equal(stampDay("2037-11-05"), "11.05");
  assert.equal(shortDay(""), "");
  assert.equal(stampDay("soon"), "");
});

// ---- the owner's 2026-11-28 ruling: four false alarms gone (made-up data) ----
const ZONED = (eves, days) => ({ eves, days });
const abroad = [{ date: "2037-12-08", tz: "America/Toronto" }, { date: "2037-12-09", tz: "America/New_York" }];

test("a stay whose first night is outside Japan needs no Japanese; one in Japan still does", () => {
  const away = { id: "sX", name: "Airport Inn", tkRef: "R", firstNight: "2037-12-08", lastNight: "2037-12-08" };
  const mk = (stay) => st({ ...ZONED(abroad, DAYS), stays: [stay, full("sB", "2037-12-09", "2037-12-19")] });
  assert.deepEqual(ids(mk(away)).filter((i) => i.startsWith("stay-jp")), []);
  assert.deepEqual(ids(mk({ ...away, firstNight: "2037-12-11", lastNight: "2037-12-12" })).filter((i) => i.startsWith("stay-jp")), ["stay-jp:sX"]);
});

test("a night on a long-haul flight needs no stay; same-offset neighbours still do", () => {
  const eves = [{ date: "2037-12-08", tz: "America/Toronto" }, { date: "2037-12-09", tz: "America/New_York" }];
  const stays = [full("sA", "2037-12-10", "2037-12-19")];
  const nights = (e) => ids(st({ eves: e, stays })).filter((i) => i.startsWith("night"));
  assert.deepEqual(nights(eves), ["night:2037-12-08"], "Dec 9 flies to Japan; Dec 8 to Dec 9 is the same offset");
  const home = [{ date: "2037-12-08", tz: "America/Toronto" }, { date: "2037-12-09", tz: "America/New_York" }, { date: "2037-12-10" }];
  assert.deepEqual(nights(home).includes("night:2037-12-09"), false);
});

test("a free ride or entry needs no ticket; a paid fixed stop still does", () => {
  const t = (detail) => ids(st({ stops: [stop("f1", { fixed: true, detail })] })).filter((i) => i.startsWith("ticket"));
  for (const d of ["Free · about 5-10 min", "free for guests", "¥0", "CA$0 each", "$0"]) assert.deepEqual(t(d), [], d);
  for (const d of ["Admission ¥3,000, free cancellation", "≈ ¥1,000 · free Wi-Fi", "$12 · free refills", "CA$15, free for kids", "Free cancellation, ¥1,200–1,800"]) assert.deepEqual(t(d), ["ticket:f1"], d);
  for (const d of ["paid · ¥8,250 each", "≈ ¥720", "duty-free shop", "freedom pass", "¥0.50", ""]) assert.deepEqual(t(d), ["ticket:f1"], d);
});

test("only a fixed-time stop needs a place; a fixed one with none still does", () => {
  const p = (more) => ids(st({ stops: [stop("q1", { place: "", ...more })] })).filter((i) => i.startsWith("place"));
  assert.deepEqual(p({}), []);
  assert.deepEqual(p({ fixed: false }), []);
  assert.deepEqual(p({ fixed: true }), ["place:q1"]);
});

// ---- #137: a note that still says not confirmed, today or tomorrow (made-up data) ----

test("(#137) the stale words, in any case, as whole words, from the note or the detail", () => {
  const w = (note, detail = "") => staleWords({ note, detail });
  assert.equal(w("Aron’s booking is not confirmed yet."), "not confirmed");
  assert.equal(w("NOT CONFIRMED"), "NOT CONFIRMED", "quoted as the note has it");
  assert.equal(w("Not  confirmed\nyet"), "Not confirmed", "spaces made single");
  assert.equal(w("Seat unconfirmed"), "unconfirmed");
  assert.equal(w("Seats not picked"), "not picked");
  assert.equal(w("Dinner not booked"), "not booked");
  assert.equal(w("Time to confirm with the host"), "to confirm");
  assert.equal(w("Platform TBC."), "TBC");
  assert.equal(w("platform (tbc)"), "tbc");
  assert.equal(w("", "Pickup time TBC"), "TBC", "the detail too");
  assert.equal(w("Booked, all confirmed", "¥3,000"), "");
  assert.equal(w("Confirmed"), "");
  assert.equal(w("not yet"), "");
  // Whole words only: these are not matched.
  assert.equal(w("Notconfirmedly"), "", "no space: not the words");
  assert.equal(w("unconfirmedly"), "", "part of a longer word");
  assert.equal(w("TBCX"), "");
  assert.equal(w("to confirmation"), "");
  assert.equal(staleWords(null), "");
  assert.equal(staleWords({ note: 5 }), "");
});

test("(#137) a stop today or tomorrow with a stale note is one line, worded and opening the stop", () => {
  const stops = [
    stop("n1", { date: "2037-12-05", time: "09:30", title: "Flight to Tokyo", note: "Aron’s booking is not confirmed yet." }),
    stop("n2", { date: "2037-12-06", time: "", title: "Dinner", detail: "Table TBC", note: "" }),
    stop("n3", { date: "2037-12-07", time: "10:00", title: "Too far ahead", note: "not confirmed" }),
    stop("n4", { date: "2037-12-04", time: "10:00", title: "Yesterday", note: "not confirmed" }),
    stop("n5", { date: "2037-12-05", time: "11:00", title: "Gone", note: "not confirmed", deleted: true }),
    stop("n6", { date: "2037-12-05", time: "12:00", title: "Fine", note: "All booked" }),
  ];
  const lines = missing(st({ stops }), NOW).filter((l) => l.kind === "note");
  assert.deepEqual(lines.map((l) => l.id), ["note:n1", "note:n2"]);
  assert.deepEqual(lines[0], {
    id: "note:n1",
    kind: "note",
    date: "2037-12-05",
    time: "09:30",
    label: "備考 Note",
    title: "Flight to Tokyo, 09:30",
    why: "The note still says ‘not confirmed’. Still true?",
    open: { type: "stop", id: "n1" },
  });
  assert.equal(lines[1].title, "Dinner");
  assert.equal(lines[1].why, "The note still says ‘TBC’. Still true?");
});

test("(#137) the window's edges: today from 00:00 and tomorrow to its end, by the trip's own day", () => {
  const one = (date) => st({ stops: [stop("e1", { date, note: "not booked" })] });
  const has = (date, at) => missing(one(date), Date.parse(at)).some((l) => l.id === "note:e1");
  assert.equal(has("2037-12-05", "2037-12-05T00:00:00+09:00"), true, "today, just after midnight");
  assert.equal(has("2037-12-06", "2037-12-05T00:00:00+09:00"), true, "tomorrow");
  assert.equal(has("2037-12-07", "2037-12-05T23:59:00+09:00"), false, "the day after tomorrow, a minute before midnight");
  assert.equal(has("2037-12-07", "2037-12-06T00:00:00+09:00"), true, "and from midnight it is tomorrow's");
  assert.equal(has("2037-12-05", "2037-12-06T00:00:00+09:00"), false, "yesterday's is gone");
});

// ---- #139: no arrival papers (made-up data) ----

const ARRIVE = [{ date: "2037-12-09", tz: "America/Toronto" }];
const pp = (id, more = {}) => ({ id, kind: "other", title: "Paper " + id, note: "", ...more });
const pic = (id, paper, who) => ({ id, paper, stop: "", who, page: 1, mime: "image/png" });
const papersAt = (at, more = {}) => missing(st({ eves: ARRIVE, papersReady: true, ...more }), typeof at === "number" ? at : at.includes("T") ? Date.parse(at + ":00+09:00") : AT(at)).filter((l) => l.kind === "papers");

test("(#139) the arrival days: a day in Japan right after a row in another zone; none for a trip all in Japan", () => {
  assert.deepEqual(arrivalDays(st({ eves: ARRIVE })), ["2037-12-10"]);
  assert.deepEqual(arrivalDays(st()), [], "no zones: the trip's own (Japan) every day");
  assert.deepEqual(arrivalDays(st({ eves: abroad })), ["2037-12-10"], "two days abroad first");
  // A side trip out and back: the day back counts as an arrival too.
  const days = DAYS.map((d) => (d.date === "2037-12-14" ? { ...d, tz: "Asia/Seoul" } : d));
  assert.deepEqual(arrivalDays(st({ eves: ARRIVE, days })), ["2037-12-10", "2037-12-15"]);
  // A trip home zone outside Japan, with the days in Japan by their own zone.
  const away = { trip: { start: "2037-12-10", tz: "America/Toronto" }, eves: [{ date: "2037-12-09" }], days: DAYS.map((d) => ({ ...d, tz: "Asia/Tokyo" })) };
  assert.deepEqual(arrivalDays(away), ["2037-12-10"]);
  assert.deepEqual(arrivalDays(null), []);
});

test("(#139, fix round 1 M6) Japan's zone however it is spelt: \"Japan\" or asia/tokyo is not abroad", () => {
  const spelt = (tz) => DAYS.map((d) => (d.date === "2037-12-12" ? { ...d, tz } : d));
  for (const tz of ["Japan", "japan", "Asia/Tokyo", "asia/tokyo", " Asia/Tokyo "]) assert.deepEqual(arrivalDays(st({ days: spelt(tz) })), [], tz + ": no false arrival day on Dec 13");
  // An eve spelt "Japan" before the trip's Japan days: no arrival at all.
  assert.deepEqual(arrivalDays(st({ eves: [{ date: "2037-12-09", tz: "Japan" }] })), []);
  // A trip whose home zone is spelt "Japan": its days are Japan's; a Toronto eve still makes Dec 10 the arrival.
  assert.deepEqual(arrivalDays(st({ trip: { start: "2037-12-10", tz: "Japan" }, eves: ARRIVE })), ["2037-12-10"]);
  // Another zone is still abroad, and a zone that is no zone falls back to the trip's.
  assert.deepEqual(arrivalDays(st({ days: spelt("Asia/Seoul") })), ["2037-12-13"]);
  assert.deepEqual(arrivalDays(st({ days: spelt("Nowhere/Atall") })), []);
});

test("(#139, fix round 1 I2) only a paper of kind other is an arrival paper: insurance, eSIM, rail pass and passport copy never hide the line", () => {
  const at = "2037-12-08";
  const title = (kind) => (papersAt(at, { papers: [pp("p1", { kind })], tickets: [pic("t1", "p1", "Aron")] })[0] || { title: "" }).title;
  for (const kind of ["insurance", "esim", "pass", "passport"]) assert.equal(title(kind), "No arrival documents in MAT for Mika, Aron and Tess", kind + " is never the arrival form");
  assert.equal(title("other"), "No arrival documents in MAT for Mika and Tess");
  assert.equal(title("arrival"), "No arrival documents in MAT for Mika and Tess", "a kind this phone does not know is read as other, as Papers shows it");
  assert.equal(title(undefined), "No arrival documents in MAT for Mika and Tess", "no kind: other");
  // Each person's eSIM QR in Papers, nobody's arrival QR: the line still names everyone.
  const esims = papersAt(at, { papers: [pp("e1", { kind: "esim" })], tickets: [pic("t1", "e1", "Mika"), pic("t2", "e1", "Aron"), pic("t3", "e1", "Tess")] });
  assert.equal(esims.length, 1);
  assert.equal(esims[0].title, "No arrival documents in MAT for Mika, Aron and Tess");
});

test("(#139) from 3 days before the arrival day to the day itself: one line naming everyone missing, opening Papers", () => {
  const got = papersAt("2037-12-07");
  assert.deepEqual(got, [
    {
      id: "papers:2037-12-10",
      kind: "papers",
      date: "2037-12-10",
      time: "",
      label: "書類 Documents",
      title: "No arrival documents in MAT for Mika, Aron and Tess",
      why: "The arrival form QR can go in Documents.",
      open: { type: "papers" },
    },
  ]);
  assert.equal(papersAt("2037-12-06T23:59").length, 0, "4 days before: not yet");
  assert.equal(papersAt("2037-12-07T00:00").length, 1, "3 days before, from midnight");
  assert.equal(papersAt("2037-12-10T23:59").length, 1, "the day itself, to its end");
  assert.equal(papersAt("2037-12-11T00:00").length, 0, "the day after: gone");
  // The eve is Toronto's day while it lasts: Dec 9 evening there is still within the window.
  assert.equal(papersAt(Date.parse("2037-12-09T20:00:00-05:00")).length, 1);
  assert.equal(papersAt("2037-12-08", { eves: [] }).length, 0, "a trip all in Japan has no arrival day");
});

test("(#139) a person with their own paper picture is not named; a picture for everyone, a gone one or a deleted paper does not count", () => {
  const at = "2037-12-08";
  const names = (papers, tickets) => (papersAt(at, { papers, tickets })[0] || { title: "" }).title;
  assert.equal(names([pp("p1")], [pic("t1", "p1", "Aron")]), "No arrival documents in MAT for Mika and Tess");
  assert.equal(names([pp("p1")], [pic("t1", "p1", "aron "), pic("t2", "p1", "Tess")]), "No arrival documents in MAT for Mika", "names match as elsewhere");
  assert.equal(names([pp("p1"), pp("p2")], [pic("t1", "p1", "Aron"), pic("t2", "p2", "Tess"), pic("t3", "p2", "Mika")]), "", "everyone has one: no line");
  assert.equal(names([pp("p1")], [pic("t1", "p1", "")]), "No arrival documents in MAT for Mika, Aron and Tess", "a picture for everyone is nobody's own QR");
  assert.equal(names([pp("p1")], [{ ...pic("t1", "p1", "Aron"), gone: true }]), "No arrival documents in MAT for Mika, Aron and Tess", "a gone picture");
  assert.equal(names([pp("p1", { deleted: true })], [pic("t1", "p1", "Aron")]), "No arrival documents in MAT for Mika, Aron and Tess", "a deleted paper");
  assert.equal(names([], [{ id: "t1", stop: "s1", who: "Aron", page: 1 }]), "No arrival documents in MAT for Mika, Aron and Tess", "a stop's ticket is not a paper");
  // Not known until the tickets and the papers are loaded: no line (fix round 1, M7).
  assert.equal(papersAt(at, { ticketsReady: false }).length, 0);
  assert.equal(papersAt(at, { papersReady: false }).length, 0);
  assert.equal(papersAt(at, { papersReady: undefined }).length, 0);
});

test("(#139) the papers line comes first on its day, before the day's stays and stops", () => {
  const lines = missing(st({ eves: ARRIVE, papersReady: true, stays: [full("sA", "2037-12-09", "2037-12-09"), full("sB", "2037-12-11", "2037-12-19")], stops: [stop("x1", { date: "2037-12-10", fixed: true, place: "" })] }), AT("2037-12-08"));
  assert.deepEqual(lines.filter((l) => l.date === "2037-12-10").map((l) => l.kind), ["papers", "night", "ticket", "place"]);
});

// ---- #136: a self check-in stay with no entry ----

test("(#136) a self check-in stay with no entry: listed from 2 days before its first night, opening Edit stay at Getting in", () => {
  const flat = full("sB", "2037-12-15", "2037-12-19", { selfCheckin: true });
  const s = st({ stays: [COVER[0], flat] });
  const line = (now) => missing(s, now).find((l) => l.kind === "entry");
  assert.equal(line(AT("2037-12-12")), undefined, "3 days before: not yet");
  const l = line(AT("2037-12-13"));
  assert.deepEqual(l, { id: "entry:sB", kind: "entry", date: "2037-12-15", time: "", label: "入室 Entry", title: "Stay sB, 5 nights", why: "No entry code in MAT yet", open: { type: "stay-edit", id: "sB", to: "entry" } });
  assert.ok(line(AT("2037-12-14")));
  assert.ok(line(AT("2037-12-15")), "on the arrival day itself");
  assert.equal(line(AT("2037-12-16")), undefined, "after the first night: no longer");
});

test("(#136) no line when the entry is typed in, when the stay is not self check-in, or when it is removed", () => {
  const at = AT("2037-12-14");
  const has = (flat) => missing(st({ stays: [COVER[0], flat] }), at).some((l) => l.kind === "entry");
  assert.equal(has(full("sB", "2037-12-15", "2037-12-19", { selfCheckin: true, entry: "4271 #" })), false);
  assert.equal(has(full("sB", "2037-12-15", "2037-12-19", { selfCheckin: true, entry: "   " })), true, "spaces alone are empty");
  assert.equal(has(full("sB", "2037-12-15", "2037-12-19", { selfCheckin: false })), false);
  assert.equal(has(full("sB", "2037-12-15", "2037-12-19", { entry: "" })), false, "an older backend: no selfCheckin");
  assert.equal(has(full("sB", "2037-12-15", "2037-12-19", { selfCheckin: true, deleted: true })), false);
});

test("(#136) the entry line sits with its day's stay lines, after the booking line", () => {
  const flat = full("sB", "2037-12-15", "2037-12-19", { selfCheckin: true, tkRef: "" });
  const lines = missing(st({ stays: [COVER[0], flat], stops: [stop("x1", { date: "2037-12-15", fixed: true, place: "" })] }), AT("2037-12-14")).filter((l) => l.date === "2037-12-15");
  assert.deepEqual(lines.map((l) => l.kind), ["stay-booking", "entry", "ticket", "place"]);
});

// ---- #178: a stay that reads like self check-in but is not ticked ----

test("(#178) the words that read like self check-in, in the note or the name, any case", () => {
  const at = AT("2037-12-13");
  const has = (more) => missing(st({ stays: [COVER[0], full("sB", "2037-12-15", "2037-12-19", more)] }), at).some((l) => l.kind === "selfcheck");
  for (const note of ["No front desk after 20:00", "no reception on site", "Self check-in only", "self-check-in", "Self checkin", "Keypad at the side door", "Key box by the gate", "keybox", "Lockbox code by mail", "lock box", "Door code sent the day before", "Entry code by mail", "PIN code at the gate", "Unstaffed building"]) {
    assert.equal(has({ note }), true, note);
  }
  assert.equal(has({ name: "Hill Keybox House" }), true, "the name too");
  assert.equal(has({ note: "Front desk open 24 hours" }), false);
  assert.equal(has({ note: "" }), false);
});

test("(#178) the line: Entry label, the stay's title, opening Edit stay at Getting in", () => {
  const lines = missing(st({ stays: [COVER[0], full("sB", "2037-12-15", "2037-12-19", { note: "No front desk. Keypad." })] }), AT("2037-12-11"));
  const l = lines.find((x) => x.kind === "selfcheck");
  assert.deepEqual(l, { id: "selfcheck:sB", kind: "selfcheck", date: "2037-12-15", time: "", label: "入室 Entry", title: "Stay sB, 5 nights", why: "Looks like self check-in: tick it so the entry code has a place.", open: { type: "stay-edit", id: "sB", to: "entry" } });
});

test("(#178) no line when ticked, too far off, already past, or removed", () => {
  const has = (more, now) => missing(st({ stays: [COVER[0], full("sB", "2037-12-15", "2037-12-19", { note: "Keypad entry", ...more })] }), now).some((l) => l.kind === "selfcheck");
  assert.equal(has({ selfCheckin: true, entry: "1234" }, AT("2037-12-13")), false, "ticked");
  assert.equal(has({ selfCheckin: true }, AT("2037-12-13")), false, "ticked: the entry line says the rest");
  assert.equal(has({}, AT("2037-12-10")), false, "5 days before: too far off");
  assert.equal(has({}, AT("2037-12-11")), true, "4 days before");
  assert.equal(has({}, AT("2037-12-15")), true, "the first night itself");
  assert.equal(has({}, AT("2037-12-16")), false, "already past its first night");
  assert.equal(has({ deleted: true }, AT("2037-12-13")), false);
});

test("(#178) the line sits with its day's stay lines, after entry and booking", () => {
  const lines = missing(st({ stays: [COVER[0], full("sB", "2037-12-15", "2037-12-19", { note: "door code", tkRef: "" })], stops: [stop("x1", { date: "2037-12-15", time: "09:00", fixed: true, place: "" })] }), AT("2037-12-14")).filter((l) => l.date === "2037-12-15");
  assert.deepEqual(lines.map((l) => l.kind), ["stay-booking", "selfcheck", "ticket", "place"]);
});

// ---- #159: arriving after check-in closes ----

test("(#159) when check-in closes, by the note", () => {
  assert.equal(checkinCloses("Check-in closes 18:00. No front desk after."), 18 * 60);
  assert.equal(checkinCloses("check in closes at 18.00"), 18 * 60);
  assert.equal(checkinCloses("Check-in 15:00-18:00"), 18 * 60, "a range: the second time");
  assert.equal(checkinCloses("Check-in: 3pm to 6pm"), 18 * 60);
  assert.equal(checkinCloses("Check-in 15:00 – 18:30"), 18 * 60 + 30);
  assert.equal(checkinCloses("Check-in until 6pm"), 18 * 60);
  assert.equal(checkinCloses("Check-in by 6 pm please"), 18 * 60);
  assert.equal(checkinCloses("Check-in no later than 6:30pm"), 18 * 60 + 30);
  assert.equal(checkinCloses("Check-in from 15:00, latest 21:00"), 21 * 60);
  assert.equal(checkinCloses("Check-in from 15:00 until 18:00"), 18 * 60);
  assert.equal(checkinCloses("Check-in 15:00 ~ 18:00, closes 20:00"), 18 * 60, "the first match counts");
  assert.equal(checkinCloses("Check-in 15:00. Check-out by 10:00"), null, "a check-out time is never the close");
  assert.equal(checkinCloses("Quiet street, breakfast until 10:00"), null, "no check-in words");
  assert.equal(checkinCloses("Check-in from 15:00"), null, "an opening time alone");
  assert.equal(checkinCloses(""), null);
  assert.equal(checkinCloses(undefined), null);
  assert.equal(clockMinutes("12am"), 0);
  assert.equal(clockMinutes("12 pm"), 12 * 60);
  assert.equal(clockMinutes("25:00"), null);
});

const LODGE = { lat: 42.8, lng: 140.7 };
const lateStay = (more = {}) => full("sB", "2037-12-15", "2037-12-19", { name: "Pine Lodge", note: "No front desk. Check-in closes 18:00.", ...LODGE, ...more });
const lateIds = (stops, more, now = AT("2037-12-13")) => missing(st({ stays: [COVER[0], lateStay(more)], stops }), now).filter((l) => l.kind === "late");
const bus = (time, more = {}) => stop("b1", { date: "2037-12-15", time, title: "Airport bus to Pine Lodge", travelMin: 150, ...more });

test("(#159) an arrival after check-in closes: the line, opening the hotel card", () => {
  const lines = lateIds([bus("16:00")]);
  assert.deepEqual(lines, [{ id: "late:sB", kind: "late", date: "2037-12-15", time: "", label: "宿泊 Stay", title: "Pine Lodge, 5 nights", why: "Arrival 18:30 is after check-in closes at 18:00: contact the property.", open: { type: "stay", id: "sB" } }]);
  assert.equal(lateIds([bus("15:00")]).length, 0, "arriving 17:30: in time");
  assert.equal(lateIds([bus("15:30")]).length, 0, "arriving 18:00 exactly: in time");
});

test("(#159) the range, 6pm, no close words, no arrival stop", () => {
  const checkIn = (time) => stop("c1", { date: "2037-12-15", time, title: "Check in" });
  assert.equal(lateIds([checkIn("18:30")], { note: "Check-in 15:00-18:00" }).length, 1);
  assert.equal(lateIds([checkIn("18:30")], { note: "Self check-in until 6pm" }).length, 1);
  assert.equal(lateIds([checkIn("17:30")], { note: "Self check-in until 6pm" }).length, 0);
  assert.equal(lateIds([checkIn("23:00")], { note: "Keypad entry, any time" }).length, 0, "no close words: no line");
  assert.equal(lateIds([stop("x1", { date: "2037-12-15", time: "20:00", title: "Museum", lat: 35.0, lng: 135.7 })]).length, 0, "no arrival stop found: no line");
  assert.equal(lateIds([]).length, 0);
});

test("(#159) a dinner at 19:00 elsewhere is not the arrival; the stop by the stay's pin is", () => {
  const dinner = stop("d1", { date: "2037-12-15", time: "19:00", title: "Dinner at the market", lat: 42.83, lng: 140.75 });
  assert.equal(lateIds([dinner]).length, 0, "the dinner is 5 km off and does not name the stay");
  const near = stop("n1", { date: "2037-12-15", time: "18:40", title: "Drop the bags", lat: 42.8005, lng: 140.7005 });
  assert.equal(lateIds([dinner, near]).length, 1, "within 1 km of the pin");
  const s = st({ stays: [COVER[0], lateStay()], stops: [stop("a1", { date: "2037-12-15", time: "09:00", title: "Arrive at the airport" }), bus("16:00")] });
  assert.equal(arrivalAt(s, lateStay()), 18 * 60 + 30, "the stop naming the stay beats an earlier 'arrive' elsewhere");
  assert.equal(arrivalAt(st({ stops: [stop("c1", { date: "2037-12-15", time: "17:00", title: "Pinery tour" })] }), lateStay({ lat: "", lng: "" })), null, "a name inside another word is not the stay's");
});

test("(#159) only from 4 days before the first night, and while the night is ahead", () => {
  assert.equal(lateIds([bus("16:00")], {}, AT("2037-12-10")).length, 0, "5 days before");
  assert.equal(lateIds([bus("16:00")], {}, AT("2037-12-11")).length, 1, "4 days before");
  assert.equal(lateIds([bus("16:00")], {}, AT("2037-12-15")).length, 1, "the day itself");
  assert.equal(lateIds([bus("16:00")], {}, AT("2037-12-16")).length, 0, "past");
  assert.equal(lateIds([bus("16:00", { travelMin: 0 })]).length, 0, "a leg with no minutes arrives at its time");
});

test("(#159, fix round 1 I2) the window stops at a sentence or part; by a date is no time; a close after midnight is the next day", () => {
  assert.equal(checkinCloses("Check-in 15:00 / out 10:00 - 11:00"), null, "past a slash");
  assert.equal(checkinCloses("Self check-in, code sent by 15:00"), null, "by, not straight after check-in");
  assert.equal(checkinCloses("Check-in after 16:00; pay by 12.12"), null, "past a semicolon, and 12.12 is a date");
  assert.equal(checkinCloses("Check-in 15:00〜22:00"), 22 * 60, "a wave dash");
  assert.equal(checkinCloses("Check-in 15:00～22:00"), 22 * 60, "a full-width tilde");
  assert.equal(checkinCloses("Checkin 16:00, breakfast 7:00-9:00"), 24 * 60 + 9 * 60, "a close before the opening: next day");
  assert.equal(checkinCloses("Check-in until 2am"), 26 * 60, "before 06:00: next day");
  assert.equal(checkinCloses("Check-in 3pm to 12am"), 24 * 60);
  assert.equal(checkinCloses("Check-in 16:00-0:00"), 24 * 60);
  assert.equal(checkinCloses("Check-in until midnight"), 24 * 60);
  assert.equal(checkinCloses("Check-in 15:00-24:00"), 24 * 60);
  assert.equal(checkinCloses("Check-in from 3 p.m. until 6 p.m."), 18 * 60, "the dots of p.m. are not a full stop");
  const evening = (note) => lateIds([stop("c1", { date: "2037-12-15", time: "21:30", title: "Check in at Pine Lodge" })], { note }).length;
  for (const note of ["Checkin 16:00, breakfast 7:00-9:00", "Check-in 15:00 / out 10:00 - 11:00", "Self check-in, code sent by 15:00", "Check-in after 16:00; pay by 12.12", "Check-in until 2am", "Check-in 3pm to 12am", "Check-in 16:00-0:00", "Check-in until midnight"]) {
    assert.equal(evening(note), 0, note);
  }
  assert.equal(evening("Check-in 15:00〜21:00"), 1, "the wave dash range still flags 21:30");
});

test("(#159, fix round 1 I3) the arrival: the stay's own stop that says check-in or arrive, else the stay's last stop of the day", () => {
  const bags = stop("g1", { date: "2037-12-15", time: "08:00", title: "Drop the bags", lat: 42.8003, lng: 140.7003 });
  const dinner = stop("d1", { date: "2037-12-15", time: "17:00", title: "Dinner at the market", lat: 42.83, lng: 140.75 });
  const arrive = stop("a1", { date: "2037-12-15", time: "19:00", title: "Arrive at Pine Lodge" });
  assert.equal(lateIds([bags, dinner, arrive]).length, 1, "the morning bag drop does not hide the 19:00 arrival");
  assert.equal(arrivalAt(st(), { ...lateStay(), id: "sB" }) === null, true);
  const s1 = st({ stops: [bags, dinner, arrive] });
  assert.equal(arrivalAt(s1, lateStay()), 19 * 60);
  const s2 = st({ stops: [bags, dinner, bus("16:00")] });
  assert.equal(arrivalAt(s2, lateStay()), 18 * 60 + 30, "none says arrive: the stay's last stop, the bus");
  assert.equal(lateIds([bags, dinner, bus("16:00")]).length, 1);
  const s3 = st({ stops: [stop("a2", { date: "2037-12-15", time: "09:00", title: "Arrive at the airport" }), stop("c2", { date: "2037-12-15", time: "18:45", title: "Check in" })] });
  assert.equal(arrivalAt(s3, lateStay({ lat: "", lng: "" })), 18 * 60 + 45, "none of the stay's own: the last that says check-in or arrive");
});

// ---- #160 part 1: the stay's pin far from that night's stops ----

const pinStay = (more = {}) => full("sB", "2037-12-15", "2037-12-19", { name: "Pine Lodge", lat: 42.8, lng: 140.7, ...more });
const pinLines = (stops, more, now = AT("2037-12-13")) => missing(st({ stays: [COVER[0], pinStay(more)], stops }), now).filter((l) => l.kind === "pin");
// 0.06 degrees of latitude is about 6.7 km; 0.0081 about 900 m.
const pinAt = (id, date, lat, more = {}) => stop(id, { date, time: "", title: "Stop " + id, lat, lng: 140.7, ...more });

test("(#160) a pin 6.7 km from the night's stops: the line, opening the hotel card", () => {
  const lines = pinLines([pinAt("p1", "2037-12-15", 42.86), pinAt("p2", "2037-12-16", 42.9)]);
  assert.deepEqual(lines, [{ id: "pin:sB", kind: "pin", date: "2037-12-15", time: "", label: "宿泊 Stay", title: "Pine Lodge, 5 nights", why: "The saved pin is 6.7 km from this night’s stops. Right place?", open: { type: "stay", id: "sB" } }]);
});

test("(#160) no line at 900 m, with no pin, or with no stops that have a position", () => {
  assert.equal(pinLines([pinAt("p1", "2037-12-15", 42.8081)]).length, 0, "900 m");
  assert.equal(pinLines([pinAt("p1", "2037-12-15", 42.9), pinAt("p2", "2037-12-16", 42.8081)]).length, 0, "the nearest counts, the next day's too");
  assert.equal(pinLines([pinAt("p1", "2037-12-15", 42.86)], { lat: "", lng: "" }).length, 0, "no pin");
  assert.equal(pinLines([stop("p1", { date: "2037-12-15" })]).length, 0, "no stop with a position");
  assert.equal(pinLines([pinAt("p1", "2037-12-17", 42.86)]).length, 0, "a later day's stop is not this night's");
  assert.equal(pinLines([pinAt("p1", "2037-12-15", 42.86, { deleted: true })]).length, 0, "a removed stop");
  assert.ok(Number.isNaN(pinGap(st(), pinStay())));
});

test("(#160) any stay still ahead, dated today once it has begun", () => {
  assert.equal(pinLines([pinAt("p1", "2037-12-15", 42.86)], {}, AT("2037-12-01")).length, 1, "far ahead");
  assert.equal(pinLines([pinAt("p1", "2037-12-15", 42.86)], {}, AT("2037-12-17"))[0].date, "2037-12-17");
  assert.equal(pinLines([pinAt("p1", "2037-12-15", 42.86)], {}, AT("2037-12-20")).length, 0, "the stay is over");
});

// ---- #179 part: the note gives another phone number ----

const phoneLines = (more, now = AT("2037-12-13")) => missing(st({ stays: [COVER[0], full("sB", "2037-12-15", "2037-12-19", { name: "Pine Lodge", phone: "+81 3-1234-5678", ...more })] }), now).filter((l) => l.kind === "phone");

test("(#179) the numbers in a note, read the same way as the phone field", () => {
  assert.equal(phoneKey("+81 3-1234-5678"), "0312345678");
  assert.equal(phoneKey("03 1234 5678"), "0312345678");
  assert.equal(phoneKey("+81 (0)3 1234 5678"), "0312345678");
  assert.equal(phoneKey("+1 (604) 555-0100"), "6045550100");
  assert.deepEqual(notePhones("Call 090.1111.2222 or (03) 9999-0000. Ref 123456789. Code 4271."), ["09011112222", "0399990000"]);
  assert.deepEqual(notePhones("Booking 2037121512, room 0412"), [], "a booking number with no +, 0 or ( in front; a short number");
});

test("(#179) another number in the note: the line, opening Edit stay", () => {
  assert.deepEqual(phoneLines({ note: "Late arrival? Call the owner on 090-1111-2222." }), [{ id: "phone:sB", kind: "phone", date: "2037-12-15", time: "", label: "宿泊 Stay", title: "Pine Lodge, 5 nights", why: "The note gives another phone number than Call. Which is right?", open: { type: "stay-edit", id: "sB" } }]);
});

test("(#179) no line for the same number written another way, no number, no phone, or out of its days", () => {
  assert.equal(phoneLines({ note: "Phone 03 1234 5678 before 18:00" }).length, 0, "the same number");
  assert.equal(phoneLines({ note: "Call 090-1111-2222 or 03 1234 5678" }).length, 0, "one of the note's numbers is Call's");
  assert.equal(phoneLines({ note: "Quiet after 22:00" }).length, 0, "no number");
  assert.equal(phoneLines({ note: "Booking 2037121512" }).length, 0, "a booking number");
  assert.equal(phoneLines({ phone: "", note: "Call 090-1111-2222" }).length, 0, "no phone field: Call is not there");
  assert.equal(phoneLines({ note: "Call 090-1111-2222" }, AT("2037-12-10")).length, 0, "5 days before");
  assert.equal(phoneLines({ note: "Call 090-1111-2222" }, AT("2037-12-11")).length, 1, "4 days before");
  assert.equal(phoneLines({ note: "Call 090-1111-2222" }, AT("2037-12-18"))[0].date, "2037-12-18", "during the stay too");
});

// ---- fix round 1 minors: #178 negation, #179 extension, 0081, runs ----

test("(#178, fix round 1) not when negated just before, nor a code for the wifi, a safe or luggage", () => {
  const has = (note) => missing(st({ stays: [COVER[0], full("sB", "2037-12-15", "2037-12-19", { note })] }), AT("2037-12-13")).some((l) => l.kind === "selfcheck");
  assert.equal(has("No self check-in, front desk 24 hours"), false);
  assert.equal(has("There is not a keypad"), false);
  assert.equal(has("PIN code for the wifi is on the fridge"), false);
  assert.equal(has("Wifi PIN code on the fridge"), false);
  assert.equal(has("Keypad for the safe"), false);
  assert.equal(has("Lockbox for luggage after checkout"), false);
  assert.equal(has("No front desk"), true, "the phrase itself says no");
  assert.equal(has("PIN code for the wifi. Door code by mail"), true, "another phrase still counts");
  assert.equal(has("Self check-in only"), true);
});

test("(#179, fix round 1) Call's extension left off, 0081 as +81, and no run starting inside a time or price", () => {
  assert.equal(phoneKey("03-1234-5678 ext 12"), "0312345678");
  assert.equal(phoneKey("+81 3 1234 5678 x12"), "0312345678");
  assert.equal(phoneKey("03-1234-5678 内線 5"), "0312345678");
  assert.equal(phoneKey("0081 3 1234 5678"), "0312345678");
  assert.deepEqual(notePhones("Desk until 18:00 03 1234 5678"), ["0312345678"], "not glued to the time before it");
  assert.deepEqual(notePhones("Deposit ¥3,000 090-1111-2222"), ["09011112222"], "nor to a price");
  assert.deepEqual(notePhones("Call 090-1111-2222 18:00 latest"), ["09011112222"], "nor runs on into a time after it");
  assert.deepEqual(notePhones("Tel:03-1234-5678"), ["0312345678"], "after a word and a colon");
  const lines = (phone, note) => missing(st({ stays: [COVER[0], full("sB", "2037-12-15", "2037-12-19", { phone, note })] }), AT("2037-12-13")).filter((l) => l.kind === "phone").length;
  assert.equal(lines("03-1234-5678 ext 12", "Call 03 1234 5678 after 18:00"), 0);
  assert.equal(lines("+81 3-1234-5678", "Phone 0081 3 1234 5678"), 0);
});

// #180 C: a flight not marked Boarding pass.
test("flightmark: ticket pictures on a stop that looks like a flight and is not marked Boarding pass", () => {
  const pic = [T("p1", { stop: "f1" })];
  const mk = (more = {}, tickets = pic) => st({ stops: [stop("f1", { title: "Kumo Air 204 to Sapporo", fixed: true, ...more })], tickets });
  const l = missing(mk(), NOW).filter((x) => x.kind === "flightmark");
  assert.deepEqual(l.map((x) => [x.id, x.label, x.title, x.why, x.open]), [["flightmark:f1", "航空券 Flight", "Kumo Air 204 to Sapporo, 10:00", "Looks like a flight, not marked Boarding pass", { type: "stop", id: "f1", at: "ticket" }]]);
  const kinds = (s) => missing(s, NOW).map((x) => x.kind);
  assert.equal(kinds(mk({ tkLater: "boarding" })).includes("flightmark"), false, "marked");
  assert.equal(kinds(mk({}, [])).includes("flightmark"), false, "no ticket picture");
  assert.equal(kinds(mk({ title: "Dinner in Shibuya" })).includes("flightmark"), false, "not a flight");
  assert.equal(kinds(mk({ title: "Leave", detail: "KA 204 departs", date: "2037-12-04" })).includes("flightmark"), false, "before today");
  assert.equal(kinds(mk({ title: "Fly out", detail: "KA204" })).includes("flightmark"), true, "a flight number in the detail");
  // The last timed stop of a long-haul night's day (Toronto, then Tokyo the next day).
  const night = st({
    days: DAYS.map((d) => (d.date === "2037-12-10" ? { ...d, tz: "America/Toronto" } : d)),
    stops: [stop("g1", { date: "2037-12-10", time: "09:00", title: "Lunch" }), stop("g2", { date: "2037-12-10", time: "14:00", title: "Leave for the airport" })],
    tickets: [T("q1", { stop: "g2" }), T("q2", { stop: "g1" })],
  });
  assert.deepEqual(missing(night, NOW).filter((x) => x.kind === "flightmark").map((x) => x.id), ["flightmark:g2"]);
});

// ---- #188: small follow-ups from the version 65 review ----

test("(#188) a 'no' in the sentence before never hides self check-in in the next", () => {
  const has = (note) => missing(st({ stays: [COVER[0], full("sB", "2037-12-15", "2037-12-19", { note })] }), AT("2037-12-13")).some((l) => l.kind === "selfcheck");
  assert.equal(has("No lift. Self check-in"), true);
  assert.equal(has("No lift; keypad on the door"), true);
  assert.equal(has("No lift\nDoor code by mail"), true);
  assert.equal(has("No self check-in. Lift to floor 3"), false, "still negated in its own sentence");
  assert.equal(has("Not a keypad"), false);
  assert.equal(has("WiFi: hotel.guest pin code 1234"), false, "a dot inside a word ends no sentence; still the wifi's code");
  assert.equal(has("Wi-Fi pass abc. PIN code 1234"), false, "the wifi exception still looks across the dot");
});

test("(#188) 'Check in by 18.00' closes at 18:00; a dotted date is still never a time", () => {
  assert.equal(checkinCloses("Check in by 18.00"), 18 * 60);
  assert.equal(checkinCloses("Check-in by 9.00 pm"), 21 * 60, "with pm after it");
  assert.equal(checkinCloses("Check-in after 16:00; pay by 12.12"), null);
  assert.equal(checkinCloses("Check-in by 12.15"), null, "12.15 may be a date");
  assert.equal(checkinCloses("Check-in by 18.005"), null);
});

test("(#188) 'TEL.03-1234-5678' is a phone; 'No.0312345678' is not", () => {
  assert.deepEqual(notePhones("TEL.03-1234-5678"), ["0312345678"]);
  assert.deepEqual(notePhones("Phone.090-1111-2222"), ["09011112222"]);
  assert.deepEqual(notePhones("PH.090-1111-2222 PHONE.03-1234-5678"), ["09011112222", "0312345678"]);
  assert.deepEqual(notePhones("Booking No.0312345678"), [], "a booking number after No. is not a phone");
  assert.deepEqual(notePhones("Hotel.0312345678"), [], "nor after any other word and a dot");
  const lines = (phone, note) => missing(st({ stays: [COVER[0], full("sB", "2037-12-15", "2037-12-19", { phone, note })] }), AT("2037-12-13")).filter((l) => l.kind === "phone").length;
  assert.equal(lines("03-9999-0000", "TEL.03-1234-5678"), 1, "a mismatch there is caught");
});
