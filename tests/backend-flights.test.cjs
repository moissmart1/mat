// Live flight status from the two airports' own feeds (backend/Flights.js,
// the pure parts in backend/Pure.js), through the fake backend with the
// feeds injected (fake.flightFeed). Every answer here is made up, in the
// shape the probe found (key names only); no real flight, airport time or
// trip detail. Airlines ZZ and QQ, flight numbers and times are invented.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createFakeBackend, CHECK_KEY } = require("./fake-backend.cjs");
const P = require("../backend/Pure.js");

const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "seed.json"), "utf8"));
const KEY = "test-key";
// A made-up flight into Tokyo (Dec 10, from a stop dated Dec 9) and a made-up departure (Dec 20 at 12:50).
const IN = { id: "flstop0001", date: "2037-12-09", time: "13:00", title: "ZZ 0012 to Tokyo", detail: "Window seats", tkLater: "boarding" };
const OUT = { id: "flstop0002", date: "2037-12-20", time: "12:50", title: "QQ 300 home", detail: "", tkLater: "boarding" };
const jst = (s) => Date.parse(s + "+09:00");

// Haneda's answer: { count, date, flightlists: [...] }.
function hnd(items) {
  return { code: 200, text: JSON.stringify({ count: items.length, date: "x", flightlists: items }) };
}
function hndItem({ nos = ["ZZ 012"], on = "14:30", change = "", text = "", category = "", term = "3", day = "20371210", gate = null } = {}) {
  return {
    flightType: 2, direction: 2, area_name: "Somewhere", via_area_name: "",
    airlines: nos.map((n) => ({ airline: "Made-up Air", icon_url: "", link_url: "", flightNumber: n })),
    date: { key: day, display_date: "", change_date: day },
    on_time: on, change_time: change, terminal: { terminal: term, hm_facility_id: "" },
    status: { color: "", text, category, reason: "" },
    options: gate ? [{ type: "gate", title: "Gate", items: [{ text: gate }] }] : [],
  };
}
// Narita's answer: { flights: { data, hasPrevPage, hasNextPage } }; status is an object.
function nrt(items) {
  return { code: 200, text: JSON.stringify({ flights: { data: items, hasPrevPage: false, hasNextPage: false } }) };
}
function nrtItem({ code = "QQ0300", sched = "12:50", change = "", word = "ON TIME", term = "T1", gate = "", changeGate = "", share = [], date = "2037-12-20" } = {}) {
  return {
    flightCode: code, displayFlightCode: code, airline: { "2LetterCode": code.slice(0, 2), "3LetterCode": "QQQ", name: "Made-up", image: "", permalink: "" },
    domInter: "I", date, scheduledTime: sched, changeScheduledTime: change, airport: {}, terminalKey: "", displayTerminal: term,
    gate: gate ? [{ gateNo: gate, changeGateNo: changeGate, gatePOI: "" }] : [], status: { statusCode: "1", status: word, statusColor: "", statusFrame: "" },
    checkInCounterOrArrivalLobby: "", codeShare: share.map((n) => ({ codeShareNo: n, image: "", name: "", letterCode: n.slice(0, 2) })),
  };
}

// Dec 9 is a day on home time (Toronto): the stop IN leaves at 13:00 there, 03:00 on Dec 10 in Japan.
const DEC9_ROW = { date: "2037-12-09", tz: "America/Toronto", city: "Home", title: "Fly out" };
function world({ on = true, stops = [IN], start = jst("2037-12-09T22:00:00") } = {}) {
  const at = { ms: start };
  const fake = createFakeBackend({ ...SEED, stops, daysBefore: [DEC9_ROW], trip: { start: "2037-12-09" } }, { clock: () => new Date(at.ms).toISOString() });
  if (on) fake.props.FLIGHT_ON = "1";
  const mika = fake.personKey("Mika");
  const aron = fake.personKey("Aron");
  // Answers by airport + direction + domestic/intl + date: a function of the request.
  const book = {};
  fake.flightFeed.answer = (req) => {
    const k = req.method === "post" ? (() => { const b = JSON.parse(req.body); return "HND" + (b.arrivalType === 1 ? "D" : "A") + (b.flightType === 1 ? "D" : "I") + b.searchDt; })()
      : (() => { const u = new URL(req.url); return "NRT" + u.searchParams.get("flightDepArr") + u.searchParams.get("domInter") + u.searchParams.get("date").replace(/-/g, ""); })();
    const a = book[k];
    if (typeof a === "function") return a(req);
    return a === undefined ? hnd([]) && (k.startsWith("HND") ? hnd([]) : nrt([])) : a;
  };
  const check = async (key = mika) => {
    const r = await fake({ key, actor: "Mika", action: "rev", args: {} });
    assert.equal(r.ok, true, JSON.stringify(r));
    return r.rev;
  };
  // A minute on (and the plan look's own once-a-minute gap), then a check.
  const tick = async (min = 1, key) => {
    at.ms += min * 60000;
    return check(key);
  };
  const load = async (key = mika) => {
    const r = await fake({ key, actor: "Mika", action: "load", args: {} });
    assert.equal(r.ok, true, JSON.stringify(r));
    return r.data;
  };
  const calls = () => fake.flightFeed.calls;
  return { fake, at, book, check, tick, load, calls, mika, aron };
}

// ---------- pure ----------

test("flightNumbers: every number on the stop, spaced or zero-padded, once; a clock time is not one", () => {
  assert.deepEqual(P.flightNumbers("ZZ 0012 then ZZ12 / 9W 405", "T3 12:50, gate 109"), ["ZZ12", "9W405"]);
  assert.deepEqual(P.flightNumbers("Walk to the station", ""), []);
  assert.deepEqual(P.flightNumbers("QQ300", "connects to ZZ 7"), ["QQ300", "ZZ7"]);
  assert.equal(P.flightNoKey("ZZ 0012"), "ZZ12");
  assert.equal(P.flightNoKey("zz012"), "ZZ12");
  assert.equal(P.flightNoKey("012", "ZZ"), "ZZ12");
  assert.equal(P.flightNoKey("012", "Made-up Air"), "");
  assert.equal(P.flightNoKey(12), "");
});

test("request shapes: Haneda a plain JSON POST, Narita a GET with the airline's code; nothing else", () => {
  const h = P.flightRequest({ ap: "HND", dir: "A", dom: "I", date: "2037-12-10" }, "ZZ12");
  assert.deepEqual(Object.keys(h).sort(), ["body", "method", "url"]);
  assert.equal(h.method, "post");
  assert.equal(h.url, P.FL_HND_URL_);
  assert.deepEqual(JSON.parse(h.body), { flightType: 2, arrivalType: 2, searchDt: "20371210", airportCodes: [], airlineCodes: [], flightNumber: "", status: [] });
  const hd = P.flightRequest({ ap: "HND", dir: "D", dom: "D", date: "2037-12-20" }, "ZZ12");
  assert.equal(JSON.parse(hd.body).flightType, 1);
  assert.equal(JSON.parse(hd.body).arrivalType, 1);
  const n = P.flightRequest({ ap: "NRT", dir: "A", dom: "D", date: "2037-12-18" }, "QQ300");
  assert.equal(n.method, "get");
  assert.equal(n.body, null);
  assert.equal(n.url, P.FL_NRT_URL_ + "?locale=en&domInter=D&flightDepArr=A&date=2037-12-18&page=0&time=00:00&size=100&keyword=QQ");
});

test("discovery asks: the brief's order, at most 12", () => {
  const asks = P.flightAsks("2037-12-09");
  assert.ok(asks.length <= P.FL_ASKS_MAX_ && P.FL_ASKS_MAX_ === 12);
  assert.deepEqual(asks.map((a) => a.ap + a.dir + a.dom + a.date.slice(8)), ["HNDAI09", "HNDAI10", "HNDDI09", "NRTAI09", "NRTAI10", "NRTAD09", "NRTAD10", "NRTDI09", "NRTDD09", "HNDAD09", "HNDDD09"]);
});

test("status words: exact words only, case-blind; Baggage Available and IN TERMINAL are landed; anything else is no word", () => {
  const want = { "On Time": "ontime", DELAYED: "delayed", Boarding: "boarding", Departed: "departed", Arriving: "arriving", Arrived: "landed", "Baggage Available": "landed", "IN TERMINAL": "landed", Canceled: "canceled", CANCELLED: "canceled",
    CUSTOMS: "landed", "FINAL CALL": "boarding", "Final boarding call": "boarding", "GATE CLOSE": "boarding",
    "CHECK IN": "", "Check-in": "", "GO TO GATE": "", "NEW TIME": "", "BY BUS": "", "CODE SHARE": "" };
  for (const [w, v] of Object.entries(want)) assert.equal(P.flightWord(w), v, w);
  assert.equal(P.flightWord(""), "");
  assert.equal(P.flightWord(undefined), "");
  for (const w of ["Delayed a bit", "Diverted", 7, {}]) assert.equal(P.flightWord(w), null, String(w));
  for (const w of ["Scheduled", "SCHEDULED", "scheduled"]) assert.equal(P.flightWord(w), "", w + ": blank, not unknown");
});

test("times: HH:MM, HHMM and dated forms; estimate against actual; late across midnight", () => {
  assert.deepEqual(P.flightTimeOf("14:05"), { date: "", min: 845 });
  assert.deepEqual(P.flightTimeOf("0905"), { date: "", min: 545 });
  assert.deepEqual(P.flightTimeOf("2037-12-10T14:05:00+09:00"), { date: "2037-12-10", min: 845 });
  assert.deepEqual(P.flightTimeOf("2037/12/10 14:05"), { date: "2037-12-10", min: 845 });
  assert.deepEqual(P.flightTimeOf("14:05", "20371210"), { date: "2037-12-10", min: 845, fill: true });
  for (const v of ["", "soon", "25:00", null, {}]) assert.equal(P.flightTimeOf(v), null, String(v));
  const ask = { ap: "HND", dir: "A", dom: "I", date: "2037-12-10" };
  const est = P.flightFactsFrom({ sched: P.flightTimeOf("14:30"), changed: P.flightTimeOf("15:05"), word: "Delayed", terminal: "3", gate: "" }, ask, "x");
  assert.equal(est.actual, false);
  assert.equal(est.late, 35);
  assert.equal(est.status, "delayed");
  const act = P.flightFactsFrom({ sched: P.flightTimeOf("14:30"), changed: P.flightTimeOf("14:12"), word: "Baggage Available", terminal: "3", gate: "" }, ask, "x");
  assert.equal(act.actual, true);
  assert.equal(act.status, "landed");
  assert.equal(act.late, -18);
  const night = P.flightFactsFrom({ sched: P.flightTimeOf("2037-12-10 23:50"), changed: P.flightTimeOf("2037-12-11 00:20"), word: "Delayed", terminal: "", gate: "" }, ask, "x");
  assert.equal(night.late, 30);
  // Review #2: Narita gives one date for both times: a delay across midnight is the short way round.
  const nl = P.flightsFromAnswer("NRT", nrt([nrtItem({ sched: "23:50", change: "00:20", word: "DELAYED", date: "2037-12-20" })]).text);
  const nf = P.flightFactsFrom(nl[0], { ap: "NRT", dir: "D", dom: "I", date: "2037-12-20" }, "x");
  assert.equal(nf.late, 30);
  assert.equal(nf.expMs - nf.schedMs, 30 * 60000);
  const early = P.flightsFromAnswer("NRT", nrt([nrtItem({ sched: "00:10", change: "23:55", word: "", date: "2037-12-20" })]).text);
  assert.equal(P.flightFactsFrom(early[0], { ap: "NRT", dir: "A", dom: "I", date: "2037-12-20" }, "x").late, -15);
  // An arrival is never given a gate.
  assert.equal(P.flightFactsFrom({ sched: P.flightTimeOf("14:30"), changed: null, word: "", terminal: "", gate: "12" }, ask, "x").gate, null);
});

test("matching: operating number or codeshare, spaced or padded; none, two, or a departure off the stop's time give nothing", () => {
  const A = { ap: "HND", dir: "A", dom: "I", date: "2037-12-10" };
  const LEFT = jst("2037-12-10T03:00:00");
  const list = P.flightsFromAnswer("HND", hnd([hndItem({ nos: ["ZZ 012", "QQ0999"] }), hndItem({ nos: ["ZZ 013"] })]).text);
  assert.equal(P.flightMatch(list, "ZZ12", A, "", LEFT).ok, true);
  assert.equal(P.flightMatch(list, "QQ999", A, "", LEFT).ok, true, "by codeshare");
  assert.deepEqual(P.flightMatch(list, "ZZ14", A, "", LEFT), { ok: false, why: "none" });
  const two = P.flightsFromAnswer("HND", hnd([hndItem(), hndItem()]).text);
  assert.deepEqual(P.flightMatch(two, "ZZ12", A, "", LEFT), { ok: false, why: "two" });
  // Review #1: an arrival must land after the stop left, and within 22 h of it.
  assert.deepEqual(P.flightMatch(list, "ZZ12", A, "", jst("2037-12-10T15:00:00")), { ok: false, why: "time" }, "landed before it left");
  assert.deepEqual(P.flightMatch(list, "ZZ12", A, "", jst("2037-12-09T12:00:00")), { ok: false, why: "time" }, "more than 22 h");
  assert.deepEqual(P.flightMatch(list, "ZZ12", A, ""), { ok: false, why: "time" }, "no stop moment");
  const D = { ap: "NRT", dir: "D", dom: "I", date: "2037-12-20" };
  // Narita: each row is an operating flight with its codeshare numbers listed; "CODE SHARE" is only
  // its word while it has no status yet (made-up flights shaped like the real ones).
  const n = P.flightsFromAnswer("NRT", nrt([nrtItem({ share: ["ZZ0077", "ZZ0078"], word: "CODE SHARE" }), nrtItem({ code: "QQ0301", sched: "15:00", share: ["ZZ0079"], word: "CODE SHARE" })]).text);
  assert.equal(n[0].share, false);
  assert.equal(n[0].word, "", "CODE SHARE reads as blank");
  assert.equal(P.flightMatch(n, "QQ300", D, "12:50").ok, true);
  assert.equal(P.flightMatch(n, "QQ300", D, "13:05").ok, true, "15 min off: within 20");
  assert.deepEqual(P.flightMatch(n, "QQ300", D, "13:20"), { ok: false, why: "time" });
  assert.deepEqual(P.flightMatch(n, "QQ300", D, ""), { ok: false, why: "time" });
  assert.equal(P.flightMatch(n, "ZZ77", D, "12:50").flight, n[0], "a codeshare number matches its operating row");
  assert.equal(P.flightMatch(n, "ZZ79", D, "15:00").flight, n[1]);
  const facts = P.flightFactsFrom(P.flightMatch(n, "ZZ77", D, "12:50").flight, D, "x");
  assert.deepEqual([facts.status, facts.unknown], [null, false], "no status yet: no word, not unknown");
  // A changed gate (changeGateNo) wins over the gate.
  const g = P.flightsFromAnswer("NRT", nrt([nrtItem({ gate: "12", changeGate: "15" }), nrtItem({ code: "QQ0302", gate: "21" })]).text);
  assert.deepEqual([g[0].gate, g[1].gate], ["15", "21"]);
});

test("Haneda: Gate Closed is boarding; an unknown text falls back to the category; only both unknown is unknown", () => {
  assert.equal(P.flightWord("Gate Closed"), "boarding");
  const row = (text, category) => ({ ...hndItem(), status: { color: "", text, category, reason: "" } });
  const read = (text, category) => {
    const f = P.flightsFromAnswer("HND", hnd([row(text, category)]).text)[0];
    const x = P.flightFactsFrom(f, { ap: "HND", dir: "A", dom: "I", date: "2037-12-10" }, "x");
    return [x.status, x.unknown];
  };
  assert.deepEqual(read("Held at origin", "delayed"), ["delayed", false], "an English text not listed");
  assert.deepEqual(read("天候調査", "delayed"), ["delayed", false], "a delay reason in Japanese");
  assert.deepEqual(read("機材到着遅れ", "canceled"), ["canceled", false]);
  assert.deepEqual(read("到着済み", "arrived"), ["landed", false]);
  assert.deepEqual(read("出発済み", "departed"), ["departed", false]);
  assert.deepEqual(read("案内中", ""), [null, false], "blank category: no word, not unknown");
  assert.deepEqual(read("Arriving", "delayed"), ["arriving", false], "a known text wins");
  assert.deepEqual(read("Diverted", "diverted"), [null, true], "both unknown");
  assert.deepEqual(read("Diverted", 3), [null, true]);
});

test("malformed answers read as nothing: HTML, empty, no list, wrong types", () => {
  for (const text of ["<html>busy</html>", "", "null", "[]", "{}", '{"flightlists":{}}', '{"flightlists":[1]}']) assert.equal(P.flightsFromAnswer("HND", text), null, text);
  for (const text of ['{"flights":[]}', '{"flights":{"data":"x"}}', '{"flights":{"data":[null]}}']) assert.equal(P.flightsFromAnswer("NRT", text), null, text);
  // Missing fields inside an item: read, but no time means no match.
  const bare = P.flightsFromAnswer("HND", JSON.stringify({ flightlists: [{ airlines: [{ flightNumber: "ZZ 012" }] }] }));
  assert.deepEqual(P.flightMatch(bare, "ZZ12", { ap: "HND", dir: "A" }), { ok: false, why: "time" });
});

test("windows and spacing: arrivals 14 h before to 4 h after, departures 6 h to 1 h; 30, 10, 5 min", () => {
  const e = jst("2037-12-10T14:30:00");
  assert.deepEqual(P.flightWindow("A", e), { from: e - 14 * 3600000, to: e + 4 * 3600000 });
  assert.deepEqual(P.flightWindow("D", e), { from: e - 6 * 3600000, to: e + 3600000 });
  assert.equal(P.flightGapMs(e - 4 * 3600000, e), 30 * 60000);
  assert.equal(P.flightGapMs(e - 2 * 3600000, e), 10 * 60000);
  assert.equal(P.flightGapMs(e - 30 * 60000, e), 5 * 60000);
});

// ---------- through the fake backend ----------

test("FLIGHT_ON absent: no fetch, and load sends an empty list and no flightUse", async () => {
  const w = world({ on: false });
  for (let i = 0; i < 5; i++) await w.tick(30);
  assert.equal(w.calls().length, 0);
  const d = await w.load();
  assert.deepEqual(d.flights, []);
  assert.equal("flightUse" in d, false);
});

test("the check key, the connector and load never fetch", async () => {
  const w = world();
  for (let i = 0; i < 3; i++) {
    w.at.ms += 30 * 60000;
    const r = await w.fake({ key: CHECK_KEY, action: "rev", args: {} });
    assert.equal(r.ok, true);
    const l = await w.fake({ key: CHECK_KEY, action: "load", args: {} });
    assert.deepEqual(l.data.flights, []);
    await w.load();
    await w.fake.claude("load", {});
  }
  assert.equal(w.calls().length, 0);
});

test("discovery: one request a look, in order, stops at the first single match, kept and never asked again", async () => {
  const w = world();
  w.book.HNDAI20371210 = hnd([hndItem({ on: "14:30", change: "14:40", text: "" })]);
  await w.check();
  assert.equal(w.calls().length, 1, "one request a look");
  for (let i = 0; i < 4; i++) await w.tick(1);
  const asked = w.calls().map((c) => (c.method === "post" ? JSON.parse(c.body).searchDt : "nrt"));
  assert.deepEqual(asked.slice(0, 2), ["20371209", "20371210"], "Haneda arrivals, the stop's day then the next; found there");
  assert.deepEqual(JSON.parse(w.fake.props.FLIGHTS_MAP)["ZZ12|2037-12-09"].ap, "HND");
  const d = await w.load();
  assert.equal(d.flights.length, 1);
  assert.deepEqual(d.flights[0], { stopId: IN.id, no: "ZZ12", dir: "arr", status: null, sched: "14:30", time: "14:40", actual: false, late: 10, terminal: "3", gate: null, asOf: d.flights[0].asOf });
});

test("discovery that finds nothing: at most 12 requests, then none, one trip check line; never asked again", async () => {
  const w = world();
  for (let i = 0; i < 30; i++) await w.tick(1);
  assert.ok(w.calls().length <= 12 && w.calls().length === P.flightAsks(IN.date, true).length, String(w.calls().length));
  assert.equal(JSON.parse(w.fake.props.FLIGHTS_MAP)["ZZ12|2037-12-09"], "none");
  const n = w.calls().length;
  for (let i = 0; i < 10; i++) await w.tick(30);
  assert.equal(w.calls().length, n, "never asked again");
  const d = await w.load();
  assert.deepEqual(d.flights, []);
  assert.deepEqual(d.flightUse.problems, ["No single match for one flight on Dec 9"]);
});

test("two matches give nothing new and a line in the trip check", async () => {
  const w = world();
  w.book.HNDAI20371210 = hnd([hndItem(), hndItem()]);
  for (let i = 0; i < 3; i++) await w.tick(1);
  assert.equal(JSON.parse(w.fake.props.FLIGHTS_MAP)["ZZ12|2037-12-09"], "none");
  assert.deepEqual((await w.load()).flights, []);
});

test("a departure whose scheduled time disagrees with the stop's own is not matched", async () => {
  const w = world({ stops: [OUT], start: jst("2037-12-20T08:00:00") });
  w.book.HNDDI20371220 = hnd([hndItem({ nos: ["QQ 300"], on: "13:30", day: "20371220" })]);
  for (let i = 0; i < 15; i++) await w.tick(1);
  assert.equal(JSON.parse(w.fake.props.FLIGHTS_MAP)["QQ300|2037-12-20"], "none");
});

test("a found departure: status, new time, terminal and gate; a changed fact moves the revision, an unchanged one does not", async () => {
  const w = world({ stops: [OUT], start: jst("2037-12-20T08:00:00") });
  let item = hndItem({ nos: ["QQ 300"], on: "12:50", day: "20371220", text: "", gate: "109" });
  w.book.HNDDI20371220 = () => hnd([item]);
  const r0 = await w.check();
  await w.tick(1);
  await w.tick(1);
  const r1 = await w.tick(1);
  const facts = (await w.load()).flights[0];
  assert.equal(facts.dir, "dep");
  assert.equal(facts.gate, "109");
  assert.ok(r1 > r0, "the first facts moved the revision");
  const n = w.calls().length;
  const r2 = await w.tick(30);
  assert.equal(w.calls().length, n + 1);
  assert.equal(r2, r1, "the same facts: the revision stays");
  item = hndItem({ nos: ["QQ 300"], on: "12:50", change: "13:25", day: "20371220", text: "Delayed", gate: "109" });
  const r3 = await w.tick(30);
  assert.equal(r3, r2 + 1);
  const f = (await w.load()).flights[0];
  assert.deepEqual([f.status, f.sched, f.time, f.late, f.actual], ["delayed", "12:50", "13:25", 35, false]);
});

test("final states stop the fetching: landed (Baggage Available), departed, canceled", async () => {
  for (const word of ["Baggage Available", "Arrived", "Canceled"]) {
    const w = world();
    w.book.HNDAI20371210 = hnd([hndItem({ on: "14:30", change: "14:12", text: word, day: "20371210" })]);
    for (let i = 0; i < 3; i++) await w.tick(1);
    const n = w.calls().length;
    for (let i = 0; i < 10; i++) await w.tick(30);
    assert.equal(w.calls().length, n, word);
    const f = (await w.load()).flights[0];
    assert.equal(f.status, word === "Canceled" ? "canceled" : "landed");
    assert.equal(f.actual, word !== "Canceled");
  }
});

test("outside its window a found leg is not looked at; spacing follows the expected time", async () => {
  const w = world({ start: jst("2037-12-09T22:00:00") });
  w.book.HNDAI20371210 = hnd([hndItem({ on: "23:30", day: "20371210" })]);
  for (let i = 0; i < 2; i++) await w.tick(1);
  const n = w.calls().length;
  // Expected 23:30: the window opens at 09:30; 10 min later it is not yet open.
  for (let i = 0; i < 5; i++) await w.tick(10);
  assert.equal(w.calls().length, n, "before the window");
  w.at.ms = jst("2037-12-10T10:00:00");
  await w.tick(1);
  assert.equal(w.calls().length, n + 1, "inside it");
  await w.tick(10);
  assert.equal(w.calls().length, n + 1, "30 min apart while more than 3 h away");
  await w.tick(25);
  assert.equal(w.calls().length, n + 2);
  w.at.ms = jst("2037-12-11T04:00:00");
  await w.tick(1);
  const m = w.calls().length;
  await w.tick(60);
  assert.equal(w.calls().length, m, "after 4 h past the expected time: never again");
});

test("the 5-failure rest, the day cap and the leg cap", async () => {
  const w = world();
  w.book.HNDAI20371209 = w.book.HNDAI20371210 = { code: 503, text: "<html>busy</html>" };
  for (let i = 0; i < 5; i++) await w.tick(1);
  assert.equal(w.calls().length, 5);
  assert.ok(Number(w.fake.props.FLIGHT_PAUSE_HND) > w.at.ms, "Haneda rests");
  for (let i = 0; i < 10; i++) await w.tick(10);
  assert.equal(w.calls().length, 5, "no request while it rests");
  const d = await w.load();
  assert.equal(d.flightUse.used, 5);
  assert.equal(d.flightUse.cap, 150);
  assert.match(d.flightUse.problems[0], /^Haneda did not answer as expected at \d\d:\d\d$/);
  assert.deepEqual(d.flights, [], "nothing stored");

  const c = world();
  c.fake.props.FLIGHT_DAY_CAP = "3";
  for (let i = 0; i < 10; i++) await c.tick(1);
  assert.equal(c.calls().length, 3, "the day cap");

  const l = world();
  l.book.HNDAI20371210 = hnd([hndItem({ on: "14:30", day: "20371210" })]);
  l.fake.props.FLIGHT_DAY_CAP = "1000";
  l.at.ms = jst("2037-12-10T13:50:00");
  for (let i = 0; i < 200; i++) await l.tick(5);
  assert.ok(l.calls().length <= P.FL_LEG_CAP_ + 1, String(l.calls().length));
});

test("nothing fetched reaches the Sheet, the Log or the executions log", async () => {
  const w = world();
  const before = JSON.stringify(w.fake.tables);
  w.book.HNDAI20371210 = hnd([hndItem({ on: "14:30", change: "14:12", text: "Arrived", day: "20371210" })]);
  for (let i = 0; i < 4; i++) await w.tick(1);
  w.book.HNDAI20371210 = { code: 200, text: "<html>secret ZZ 012</html>" };
  assert.equal(JSON.stringify(w.fake.tables), before);
  assert.equal(w.fake.consoleLines.filter((l) => /ZZ|012|14:/.test(l)).length, 0);
  assert.equal(w.fake.logged.length, 0);
});

test("a friend's phone gets the facts, not flightUse; the owner gets both", async () => {
  const w = world();
  w.book.HNDAI20371210 = hnd([hndItem({ text: "Arriving", on: "14:30", day: "20371210" })]);
  for (let i = 0; i < 3; i++) await w.tick(1);
  const friend = await w.fake({ key: w.aron, actor: "Aron", action: "load", args: {} });
  assert.equal(friend.data.flights.length, 1);
  assert.equal("flightUse" in friend.data, false);
  const own = await w.load();
  assert.equal(own.flights[0].status, "arriving");
  assert.equal(own.flightUse.used, 2, "its day's list, then the next day's");
});

test("an unknown status word: the times show, the word does not, one trip check line", async () => {
  const w = world();
  w.book.HNDAI20371210 = hnd([hndItem({ text: "Diverted", category: "diverted", on: "14:30", change: "15:00", day: "20371210" })]);
  for (let i = 0; i < 3; i++) await w.tick(1);
  const d = await w.load();
  assert.equal(d.flights[0].status, null);
  assert.equal(d.flights[0].time, "15:00");
  assert.deepEqual(d.flightUse.problems, ["Unknown status word from Haneda"]);
});

// ---------- review fixes ----------

test("review #1: a daily flight answered on both dates: the one that lands before the stop left (the day before's) is never ours, never final", async () => {
  const w = world();
  // Dec 9's list: yesterday's departure of the same number, already landed. Dec 10's: ours, on its way.
  w.book.HNDAI20371209 = hnd([hndItem({ on: "14:30", change: "14:12", text: "Arrived", day: "20371209" })]);
  w.book.HNDAI20371210 = hnd([hndItem({ on: "14:30", change: "14:40", text: "Arriving", day: "20371210" })]);
  for (let i = 0; i < 4; i++) await w.tick(1);
  const found = JSON.parse(w.fake.props.FLIGHTS_MAP)["ZZ12|2037-12-09"];
  assert.equal(found.date, "2037-12-10");
  const st = JSON.parse(w.fake.props.FLIGHTS_STATE)[IN.id + "|ZZ12"];
  assert.equal(st.fin, false);
  const f = (await w.load()).flights[0];
  assert.deepEqual([f.status, f.time, f.actual], ["arriving", "14:40", false]);
  // Only the day before's in the feed: nothing shown, never landed.
  const v = world();
  v.book.HNDAI20371209 = hnd([hndItem({ on: "14:30", change: "14:12", text: "Arrived", day: "20371209" })]);
  for (let i = 0; i < 12; i++) await v.tick(1);
  assert.deepEqual((await v.load()).flights, []);
  assert.equal(v.fake.props.FLIGHTS_STATE, undefined);
});

test("review #1: a stop on a day abroad asks no departures from Japan", () => {
  assert.deepEqual(P.flightAsks("2037-12-09", true).map((a) => a.dir), ["A", "A", "A", "A", "A", "A", "A"]);
  const legs = P.flightLegs([IN], { "2037-12-09": { tz: "America/Toronto", off: -300 } });
  assert.equal(legs[0].abroad, true);
  assert.equal(legs[0].startMs, jst("2037-12-10T03:00:00"));
  assert.equal(P.flightLegs([IN])[0].abroad, false);
});

const NRT_STOP = { id: "flstop0003", date: "2037-12-18", time: "10:00", title: "ZZ 77 to Tokyo", detail: "", tkLater: "boarding" };
const NRT_ARR = (over) => nrtItem({ code: "QQ0300", sched: "11:30", change: "11:42", word: "ARRIVING", date: "2037-12-18", ...over });

test("review #3: Narita's next page is asked before giving up; a cut-off Haneda list never gives a permanent none", async () => {
  const w = world({ stops: [{ ...NRT_STOP, title: "QQ 300 to Tokyo" }], start: jst("2037-12-18T05:00:00") });
  w.book.NRTAD20371218 = (req) => {
    const page = new URL(req.url).searchParams.get("page");
    return page === "0"
      ? { code: 200, text: JSON.stringify({ flights: { data: [nrtItem({ code: "QQ0001", date: "2037-12-18" })], hasPrevPage: false, hasNextPage: true } }) }
      : nrt([NRT_ARR()]);
  };
  for (let i = 0; i < 10; i++) await w.tick(1);
  const found = JSON.parse(w.fake.props.FLIGHTS_MAP)["QQ300|2037-12-18"];
  assert.equal(found.page, 1);
  assert.equal((await w.load()).flights[0].time, "11:42");

  const c = world();
  const cut = (req) => ({ code: 200, text: JSON.stringify({ count: 500, date: "x", flightlists: [hndItem({ nos: ["ZZ 999"] })] }) });
  c.book.HNDAI20371209 = cut;
  c.book.HNDAI20371210 = cut;
  for (let i = 0; i < 15; i++) await c.tick(1);
  const prog = JSON.parse(c.fake.props.FLIGHTS_MAP)["ZZ12|2037-12-09"];
  assert.notEqual(prog, "none");
  assert.ok(prog.wait > c.at.ms, "the asks begin again later");
  const n = c.calls().length;
  await c.tick(61);
  await c.tick(1);
  assert.ok(c.calls().length > n, "asked again after the hour");
});

test("re-review: a number no feed lists, with cut-off lists, begins again twice at most, then none and one trip check line", async () => {
  const w = world();
  const cut = () => ({ code: 200, text: JSON.stringify({ count: 500, date: "x", flightlists: [hndItem({ nos: ["ZZ 999"] })] }) });
  w.book.HNDAI20371209 = cut;
  w.book.HNDAI20371210 = cut;
  const per = P.flightAsks(IN.date, true).length;
  for (let i = 0; i < 80; i++) await w.tick(5);
  assert.equal(JSON.parse(w.fake.props.FLIGHTS_MAP)["ZZ12|2037-12-09"], "none");
  assert.equal(w.calls().length, 3 * per, "the first round and two restarts, no more");
  for (let i = 0; i < 6; i++) await w.tick(61);
  assert.equal(w.calls().length, 3 * per);
  assert.deepEqual((await w.load()).flightUse.problems, ["No single match for one flight on Dec 9"]);
});

test("Narita: a booking under a codeshare number matches the operating row that lists it, even while its word is CODE SHARE", async () => {
  const w = world({ stops: [NRT_STOP], start: jst("2037-12-18T05:00:00") });
  // Asked by the booking's airline code, Narita lists the operating flight with the codeshare numbers on it.
  w.book.NRTAD20371218 = () => nrt([NRT_ARR({ share: ["ZZ0077"], word: "CODE SHARE", change: "" })]);
  for (let i = 0; i < 12; i++) await w.tick(1);
  const found = JSON.parse(w.fake.props.FLIGHTS_MAP)["ZZ77|2037-12-18"];
  assert.equal(found.ap, "NRT");
  assert.equal(found.via, undefined);
  let d = await w.load();
  assert.deepEqual([d.flights[0].no, d.flights[0].status, d.flights[0].sched, d.flights[0].terminal], ["ZZ77", null, "11:30", "T1"]);
  assert.deepEqual(d.flightUse.problems, [], "no status yet is not an unknown word");
  // Its status comes in later: shown.
  w.book.NRTAD20371218 = () => nrt([NRT_ARR({ share: ["ZZ0077"], word: "ARRIVING" })]);
  w.at.ms = jst("2037-12-18T09:00:00");
  await w.tick(1);
  d = await w.load();
  assert.deepEqual([d.flights[0].status, d.flights[0].time], ["arriving", "11:42"]);
});

test("review #5: the next-due mark is set before the request, so a hanging feed can't hold the checks", async () => {
  const w = world();
  const seen = [];
  w.book.HNDAI20371209 = () => {
    seen.push(Number(w.fake.cache.FLIGHT_NEXT) > w.at.ms);
    return hnd([]);
  };
  await w.tick(1);
  assert.deepEqual(seen, [true]);
});

// ---------- the guard ----------

test("guard: neither feed's host is written anywhere under tests/, and no fixture holds a flight", () => {
  const hosts = ["tokyo-" + "haneda.com", "narita-" + "airport.jp"];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const file of walk(__dirname)) {
    const text = fs.readFileSync(file, "latin1");
    for (const h of hosts) assert.equal(text.includes(h), false, path.relative(__dirname, file) + " names " + h);
  }
  const fx = walk(path.join(__dirname, "fixtures")).filter((f) => f.endsWith(".json")).map((f) => fs.readFileSync(f, "utf8")).join("\n");
  assert.equal(/flightlists|flightCode|changeScheduledTime/.test(fx), false);
});
