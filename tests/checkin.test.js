import test from "node:test";
import assert from "node:assert/strict";
import { carrierOf, closeMinutes, DEFAULT_CLOSE_MIN, checkinWindow, checkinOpen, openFlights, stripWords, readDone, createCheckin, CHECKIN_KEY } from "../js/checkin.js";

// Made-up trip: a flight at 10:40 (boards 10:10) on Sun Dec 13, in Japan.
const at = (iso) => Date.parse(iso);
const BOARDS = at("2037-12-13T10:10:00+09:00");
const H = 3600000;
const flight = (more = {}) => ({ id: "f1", date: "2037-12-13", time: "10:40", boards: "10:10", title: "Kumo Air 204 to Sapporo", tkLater: "boarding", ...more });
const state = (more = {}) => ({ status: "ready", me: "Tess", people: [{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }], trip: { start: "2037-12-10", tz: "Asia/Tokyo" }, days: [{ date: "2037-12-13" }], stops: [flight()], tickets: [], ...more });

test("the window is 24 hours before boarding up to the airline's own close before departure, in the day's own zone", () => {
  const M = 60000;
  const DEP = at("2037-12-13T10:40:00+09:00");
  const ua = (more = {}) => flight({ title: "UA804 Haneda to Washington Dulles", ...more });
  const w = checkinWindow(ua(), state());
  assert.deepEqual(w, { from: BOARDS - 24 * H, to: DEP - H });
  assert.equal(checkinOpen(ua(), state(), BOARDS - 24 * H - 1), false);
  assert.equal(checkinOpen(ua(), state(), BOARDS - 24 * H), true);
  assert.equal(checkinOpen(ua(), state(), DEP - 61 * M), true, "61 minutes before departure: open");
  assert.equal(checkinOpen(ua(), state(), DEP - 60 * M), false, "60 minutes before: closed");
  assert.equal(checkinOpen(ua(), state(), DEP - 59 * M), false, "59 minutes before: closed");
  assert.equal(checkinOpen(ua(), state(), BOARDS), false, "at boarding it is long over");
  // Without Boards the departure alone.
  assert.deepEqual(checkinWindow(ua({ boards: "" }), state()), { from: DEP - 24 * H, to: DEP - H });
  // Only Boards (no departure time): departure is taken as boards + 30 minutes.
  assert.equal(checkinWindow(ua({ time: "" }), state()).to, BOARDS + 30 * M - H);
  assert.equal(checkinOpen(ua({ time: "" }), state(), BOARDS - 31 * M), true);
  assert.equal(checkinOpen(ua({ time: "" }), state(), BOARDS - 29 * M), false);
  // A flight out of Toronto counts in Toronto time.
  const s = state({ days: [{ date: "2037-12-13", tz: "America/Toronto" }] });
  const TDEP = at("2037-12-13T08:00:00-05:00");
  const t = ua({ time: "08:00", boards: "07:30" });
  assert.equal(checkinWindow(t, s).to, TDEP - H);
  assert.equal(checkinOpen(t, s, TDEP - 61 * M), true);
  assert.equal(checkinOpen(t, s, TDEP - 59 * M), false);
});

test("each airline closes at its own official time (ANA domestic 20, Jetstar Japan domestic 35, United international 60)", () => {
  const M = 60000;
  const DEP = at("2037-12-13T10:40:00+09:00");
  const edge = (title, min, more = {}) => {
    const f = flight({ title, ...more });
    assert.equal(checkinOpen(f, state(), DEP - (min + 1) * M), true, title + ": open at " + (min + 1) + " minutes");
    assert.equal(checkinOpen(f, state(), DEP - min * M), false, title + ": closed at " + min + " minutes");
    assert.equal(checkinWindow(f, state()).to, DEP - min * M);
  };
  edge("NH1181 Toyama to New Chitose", 20);
  edge("ANA NH 1181 Toyama to New Chitose", 20);
  edge("Jetstar GK104 New Chitose to Narita", 35);
  edge("UA804 Haneda to Washington Dulles", 60);
  edge("UA3453 Dulles to Toronto (United Express)", 60);
  edge("UA512 Denver to Boise, domestic", 30);
  // An airline we do not know: the default, never an earlier close than the shortest of the listed international ones.
  edge("Kumo Air 204 to Sapporo", DEFAULT_CLOSE_MIN);
  edge("ZZ2871 Somewhere", DEFAULT_CLOSE_MIN);
  assert.equal(carrierOf({ title: "Kumo Air 204 to Sapporo" }), "");
  assert.equal(carrierOf({ title: "Jetstar GK 104 New Chitose to Narita" }), "GK");
  assert.equal(carrierOf({ title: "" }), "");
  // Only Boards given: departure is boards + 30, still per airline.
  assert.equal(checkinWindow(flight({ title: "NH1181 x", time: "" }), state()).to, BOARDS + 30 * M - 20 * M);
  // Never earlier than the shortest close for the same carrier's flights marked domestic.
  assert.ok(closeMinutes({ title: "GK104" }) <= closeMinutes({ title: "UA804" }));
});

test("not a flight unless marked Boarding pass; a flight with no time: its own day and the day before", () => {
  assert.equal(checkinWindow(flight({ tkLater: "" }), state()), null);
  assert.equal(checkinWindow(flight({ tkLater: "later" }), state()), null);
  assert.equal(checkinWindow(flight({ deleted: true }), state()), null);
  assert.equal(checkinWindow({ id: "x", tkLater: "boarding" }, state()), null);
  const bare = flight({ time: "", boards: "" });
  assert.equal(checkinOpen(bare, state(), at("2037-12-12T00:00:00+09:00")), true);
  assert.equal(checkinOpen(bare, state(), at("2037-12-11T23:59:00+09:00")), false);
  assert.equal(checkinOpen(bare, state(), at("2037-12-13T23:59:00+09:00")), true);
  assert.equal(checkinOpen(bare, state(), at("2037-12-14T00:00:00+09:00")), false);
});

test("checked in: the phone's tick closes it", () => {
  assert.equal(checkinOpen(flight(), state(), BOARDS - H, ["f1"]), false);
  assert.equal(checkinOpen(flight(), state(), BOARDS - H, ["other"]), true);
});

test("openFlights: this person's, soonest first; a flight with no picture yet counts; one with codes only for others does not", () => {
  const pic = (who, id) => ({ id, stop: "f1", who, page: 1, mime: "image/png" });
  const now = BOARDS - 2 * H;
  assert.deepEqual(openFlights(state(), BOARDS + 5 * 60000), [], "inside the last 30 minutes (the default close): not offered");
  assert.deepEqual(openFlights(state(), now).map((x) => x.id), ["f1"], "still to come: everyone's");
  assert.deepEqual(openFlights(state({ tickets: [pic("Tess", "a"), pic("Mika", "b")] }), now).map((x) => x.id), ["f1"], "yours");
  assert.deepEqual(openFlights(state({ tickets: [pic("Mika", "b")] }), now), [], "only Mika's code");
  assert.deepEqual(openFlights(state({ tickets: [pic("", "a")] }), now).map((x) => x.id), ["f1"], "one for everyone");
  const later = flight({ id: "f2", date: "2037-12-14", time: "09:00", boards: "08:30" });
  assert.deepEqual(openFlights(state({ days: [{ date: "2037-12-13" }, { date: "2037-12-14" }], stops: [later, flight()] }), BOARDS - H).map((x) => x.id), ["f1", "f2"], "the soonest first");
  assert.deepEqual(openFlights(state(), now, ["f1"]), []);
});

test("stripWords: the sentence the strip prints", () => {
  assert.deepEqual(stripWords(flight()), { jp: "搭乗手続", text: "Check-in is open · Kumo Air 204 to Sapporo · airline app", title: "Kumo Air 204 to Sapporo" });
  assert.equal(stripWords(flight({ title: "" })).text, "Check-in is open · airline app");
});

test("createCheckin keeps the ticks in storage, tells listeners, and drops boarded flights when one is written", () => {
  const mem = new Map();
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  const store = { state: state({ stops: [flight(), flight({ id: "old", date: "2037-12-13", boards: "08:00", time: "08:30" })] }) };
  let now = at("2037-12-13T07:00:00+09:00");
  const c = createCheckin(storage, store, () => now);
  let heard = 0;
  c.subscribe(() => heard++);
  assert.equal(c.open(store.state.stops[0]), true);
  assert.deepEqual(c.flights().map((x) => x.id), ["old", "f1"], "the earlier boarding first");
  c.mark("old");
  c.mark("f1");
  c.mark("f1");
  assert.equal(heard, 2, "once per new tick");
  assert.equal(c.has("f1"), true);
  assert.equal(c.open(store.state.stops[0]), false);
  assert.deepEqual(readDone(storage), ["old", "f1"]);
  // A later tick drops those whose flight has boarded.
  now = BOARDS + H;
  c.mark("zzz");
  assert.deepEqual(readDone(storage), ["zzz"]);
  assert.equal(mem.has(CHECKIN_KEY), true);
  assert.deepEqual(readDone({ getItem: () => "not json" }), []);
  assert.deepEqual(readDone(null), []);
});

// A flight in its own zone (Stops.tz): check-in opens 24 hours before its own clock's time and closes 60 minutes before it.
import { stopClocks as clocksForCheckin } from "../js/plan.js";
test("check-in for a flight in its own zone counts on that zone's clock", () => {
  const trip = { start: "2037-12-10", end: "2037-12-20", tz: "Asia/Tokyo" };
  const s = { trip, days: [{ date: "2037-12-20" }], eves: [] };
  const [f] = clocksForCheckin(trip, s.days, [{ id: "f", date: "2037-12-20", time: "16:45", tz: "America/New_York", tkLater: "boarding", title: "UA2871" }]);
  const to = Date.parse("2037-12-20T16:45:00-05:00");
  assert.deepEqual(checkinWindow(f, { ...s, stops: [f] }), { from: to - 24 * 3600000, to: to - 3600000 });
});
