/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// js/autoadd.js: comparing the planner's list and the desk's files with the
// trip's pictures by their tie. Everything is made up: people A, B and C,
// invented lines, handles and prints.
import test from "node:test";
import assert from "node:assert/strict";
import { listPlan, detailKey, byHand, noticeText, tieOf, tidKey, firstId, readSkip, writeSkip, SKIP_MAX } from "../js/autoadd.js";
import { createApi, API_TIMEOUT_MS } from "../js/api.js";

const DAYS = Array.from({ length: 11 }, (_, i) => ({ date: "2037-12-" + String(10 + i).padStart(2, "0") }));
const STOPS = [
  { id: "s-aq", date: "2037-12-15", time: "13:00", title: "Sakuragawa Aquarium" },
  { id: "s-mu", date: "2037-12-11", time: "10:00", title: "Aonami Museum" },
  { id: "s-tr", date: "2037-12-12", time: "09:00", title: "Kitamine train" },
];
const R = (o) => ({ status: "active", traveler: "ALL", type: "activity", start_time: "", ...o });
const ROWS = [
  R({ ticket_id: "T001", start_date: "2037-12-15", start_time: "13:00", title: "Aquarium" }),
  R({ ticket_id: "T002", start_date: "2037-12-11", start_time: "10:00", title: "Museum" }),
  R({ ticket_id: "T003", start_date: "2037-12-12", start_time: "09:00", title: "Train", traveler: "B" }),
  R({ ticket_id: "T004", start_date: "2037-12-12", status: "cancelled" }),
  R({ ticket_id: "T005", start_date: "2037-11-30", title: "Before the trip" }),
  R({ ticket_id: "T006", start_date: "2037-12-15", title: "No file" }),
];
const F = (n, name, print, mime = "image/png") => ({ h: String(n).repeat(32).slice(0, 32), name, mime, size: 300, print, at: "" });
const FILES = [
  F(1, "T001 Aquarium.png", "aaaaaaaaaaa1"),
  F(2, "T002 Museum.pdf", "bbbbbbbbbbb2", "application/pdf"),
  F(3, "T003 B train.jpg", "ccccccccccc3", "image/jpeg"),
  F(4, "T004 old.png", "ddddddddddd4"),
  F(5, "T005 before.png", "eeeeeeeeeee5"),
  F(6, "receipt.png", "fffffffffff6"),
];
const tk = (id, stop, from, o = {}) => ({ id, stop, who: "", by: "A", page: 1, mime: "image/png", w: 10, h: 10, size: 1, from, ...o });
const state = (tickets = []) => ({ days: DAYS, stops: STOPS, people: [{ name: "A" }, { name: "B" }, { name: "C" }], tickets });

test("tieOf: the id's letters and digits, a colon, the print", () => {
  assert.equal(tieOf("T007", "0123456789ab"), "T007:0123456789ab");
  assert.equal(tieOf("T-7 x", "0123456789abcdef"), "T7x:0123456789ab");
  assert.equal(tidKey("T-007"), "T007");
  assert.match(tieOf("T" + "9".repeat(40), "a".repeat(12)), /^[A-Za-z0-9:]{1,40}$/);
  assert.equal(firstId("T003 T001 both.png", ROWS), "T003");
  assert.equal(firstId("receipt.png", ROWS), "");
});

test("new: lines with a file and no picture on the trip; cancelled, outside the trip's days, no file and unlisted files are left alone", () => {
  const p = listPlan({ rows: ROWS, files: FILES, state: state() });
  assert.deepEqual(p.fresh.map((f) => [f.tid, f.file.name, f.tie]), [
    ["T001", "T001 Aquarium.png", "T001:aaaaaaaaaaa1"],
    ["T002", "T002 Museum.pdf", "T002:bbbbbbbbbbb2"],
    ["T003", "T003 B train.jpg", "T003:ccccccccccc3"],
  ]);
  assert.deepEqual(p.changed, []);
  assert.deepEqual(p.cancelled, []);
  assert.deepEqual(p.quiet, { unlisted: 1, outside: 1, skipped: 0, noFile: 1 });
});

test("already there: a line whose picture is tied with the same print is nothing to do", () => {
  const p = listPlan({ rows: ROWS, files: FILES, state: state([tk("x1", "s-aq", "T001:aaaaaaaaaaa1"), tk("x2", "s-mu", "T002:bbbbbbbbbbb2"), tk("x3", "s-mu", "T002:bbbbbbbbbbb2", { page: 2 })]) });
  assert.deepEqual(p.fresh.map((f) => f.tid), ["T003"]);
  assert.deepEqual(p.changed, []);
  // A removed picture does not count: its line is new again.
  const q = listPlan({ rows: ROWS, files: FILES, state: state([tk("x1", "s-aq", "T001:aaaaaaaaaaa1", { gone: true })]) });
  assert.ok(q.fresh.some((f) => f.tid === "T001"));
});

test("changed: the same line with another file: the new one to add where the old ones are, the old ones to take off", () => {
  const p = listPlan({ rows: ROWS, files: FILES, state: state([tk("x1", "s-aq", "T001:000000000000", { who: "" }), tk("x2", "s-aq", "T001:000000000000", { page: 2 })]) });
  assert.equal(p.changed.length, 1);
  const c = p.changed[0];
  assert.equal(c.key, "chg:T001");
  assert.equal(c.stop, "s-aq");
  assert.equal(c.who, "");
  assert.deepEqual(c.add.map((a) => [a.file.name, a.tie]), [["T001 Aquarium.png", "T001:aaaaaaaaaaa1"]]);
  assert.deepEqual(c.drop.map((t) => t.id), ["x1", "x2"]);
  assert.equal(p.fresh.some((f) => f.tid === "T001"), false);
  // A second file for the line, the first still there: only the new one, nothing to take off.
  const two = listPlan({ rows: ROWS, files: FILES.concat([F(7, "T001 page two.png", "777777777777")]), state: state([tk("x1", "s-aq", "T001:aaaaaaaaaaa1")]) });
  assert.deepEqual(two.changed.map((x) => [x.add.map((a) => a.file.name), x.drop.length]), [[["T001 page two.png"], 0]]);
});

test("cancelled, gone from the list, or no file any more, with pictures still on: asked about, never taken off by itself", () => {
  const tickets = [tk("c1", "s-tr", "T004:ddddddddddd4"), tk("g1", "s-mu", "T099:111111111111"), tk("n1", "s-aq", "T006:222222222222")];
  const p = listPlan({ rows: ROWS, files: FILES, state: state(tickets) });
  assert.deepEqual(p.cancelled.map((c) => [c.key, c.tid, c.why, c.tickets.map((t) => t.id)]), [
    ["off:T004", "T004", "cancelled", ["c1"]],
    ["off:T006", "T006", "nofile", ["n1"]],
    ["off:T099", "T099", "gone", ["g1"]],
  ]);
  assert.equal(p.cancelled[0].status, "cancelled");
});

test("left out before on this phone: a skipped tie is not new again; a kept picture is not asked about again", () => {
  const skip = new Set(["T001:aaaaaaaaaaa1", "keep:T004:ddddddddddd4"]);
  const p = listPlan({ rows: ROWS, files: FILES, state: state([tk("c1", "s-tr", "T004:ddddddddddd4")]), skip });
  assert.equal(p.fresh.some((f) => f.tid === "T001"), false);
  assert.equal(p.quiet.skipped, 1);
  assert.deepEqual(p.cancelled, []);
  // Changed, with the new file left out and the old one kept: nothing to ask.
  const q = listPlan({ rows: ROWS, files: FILES, state: state([tk("x1", "s-aq", "T001:000000000000")]), skip: new Set(["T001:aaaaaaaaaaa1", "keep:T001:000000000000"]) });
  assert.deepEqual(q.changed, []);
});

test("byHand: a stop with a picture added by hand (no tie) for the same person or for everyone gets nothing from the list", () => {
  const hand = [{ id: "h1", stop: "s-aq", who: "", from: undefined }, { id: "h2", stop: "s-tr", who: "C" }, { id: "h3", stop: "s-mu", who: "", from: "T002:x", gone: false }, { id: "h4", stop: "s-mu", who: "", gone: true }];
  const items = [{ stop: "s-aq", who: "B" }, { stop: "s-tr", who: "B" }, { stop: "s-tr", who: "" }, { stop: "s-tr", who: "C" }, { stop: "s-mu", who: "" }];
  const r = byHand(items, hand);
  assert.deepEqual(r.out, [{ stop: "s-aq", who: "B" }, { stop: "s-tr", who: "" }, { stop: "s-tr", who: "C" }]);
  assert.deepEqual(r.keep, [{ stop: "s-tr", who: "B" }, { stop: "s-mu", who: "" }]);
});

test("noticeText and the skip list", () => {
  assert.equal(noticeText({ fresh: 4 }), "4 new tickets from the list");
  assert.equal(noticeText({ fresh: 1 }), "1 new ticket from the list");
  assert.equal(noticeText({ fresh: 2, other: 1 }), "2 new tickets from the list, 1 changed");
  assert.equal(noticeText({ other: 1 }), "1 ticket changed in the list");
  assert.equal(noticeText({}), "");
  assert.deepEqual([...readSkip(writeSkip(new Set(["a", "b"])))], ["a", "b"]);
  assert.deepEqual([...readSkip("not json")], []);
  assert.deepEqual([...readSkip('[1, "ok", "' + "x".repeat(61) + '"]')], ["ok"]);
  const many = new Set(Array.from({ length: SKIP_MAX + 5 }, (_, i) => "t" + i));
  const kept = readSkip(writeSkip(many));
  assert.equal(kept.size, SKIP_MAX);
  assert.equal(kept.has("t0"), false, "the oldest go first");
});

test("a file from the desk that takes too long: the phone's request gives up at its limit (30 seconds) as no signal, the key only in the body", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  assert.equal(API_TIMEOUT_MS, 30000);
  const seen = [];
  const api = createApi({ url: "https://backend.example.test/exec", getKey: () => "key-invented-0123456789", getActor: () => "A", isOnline: () => true,
    fetchImpl: (url, init) => { seen.push({ url, body: init.body }); return new Promise(() => {}); } });
  const request = api("listTicketFile", { handle: "a".repeat(32) });
  t.mock.timers.tick(API_TIMEOUT_MS);
  await assert.rejects(request, (e) => e.code === "network");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url.includes("key-invented"), false, "never in the address");
  assert.equal(JSON.parse(seen[0].body).key, "key-invented-0123456789");
});

test("a tie on a picture the owner did not add is not trusted (fix round 1, I1): the line is still new, nothing is moved onto that stop", () => {
  const forged = tk("f1", "s-tr", "T001:000000000000", { by: "B", who: "B" });
  const p = listPlan({ rows: ROWS, files: FILES, state: state([forged]) });
  assert.deepEqual(p.changed, []);
  assert.deepEqual(p.cancelled, []);
  assert.equal(p.fresh.some((f) => f.tid === "T001"), true, "T001 is new, as if the tie were not there");
  // The same picture by the owner (the first person, A) is a real tie.
  const real = listPlan({ rows: ROWS, files: FILES, state: state([{ ...forged, by: "A" }]) });
  assert.equal(real.changed.length, 1);
  assert.equal(real.changed[0].stop, "s-tr");
  // A tie for a line that is not on the list, from someone else: no "gone" card either.
  assert.deepEqual(listPlan({ rows: ROWS, files: FILES, state: state([tk("g1", "s-mu", "T099:111111111111", { by: "C" })]) }).cancelled, []);
});

// ---------- a stay's booking (S2 鍵札) ----------

const LL = (o) => R({ type: "lodging", ...o });
test("listPlan: a lodging line is never counted outside the trip's days; a changed line carries its stay. byHand looks at the stay", () => {
  const rows = [LL({ ticket_id: "T030", start_date: "2037-12-08", title: "Lakeside Airport Inn" }), R({ ticket_id: "T031", start_date: "2037-12-05", title: "Before" })];
  const files = [{ name: "T030 airport-inn.pdf", mime: "application/pdf", h: "h1", print: "aaaa" }, { name: "T031 x.png", mime: "image/png", h: "h2", print: "bbbb" }];
  const plan = listPlan({ rows, files, state: { days: DAYS, people: [{ name: "Mika" }], tickets: [] } });
  assert.deepEqual(plan.fresh.map((f) => f.tid), ["T030"]);
  assert.equal(plan.quiet.outside, 1);
  const tickets = [{ id: "k1", stop: "", stay: "y-tsb", who: "", from: "T014:aaaa", by: "Mika" }];
  const changed = listPlan({ rows: [LL({ ticket_id: "T014", start_date: "2037-12-10" })], files: [{ name: "T014 new.pdf", mime: "application/pdf", h: "h3", print: "cccc" }], state: { days: DAYS, people: [{ name: "Mika" }], tickets } });
  assert.equal(changed.changed[0].stay, "y-tsb");
  const hand = byHand([{ stay: "y-tsb", who: "" }, { stay: "y-riv", who: "" }, { newStay: { name: "x" }, who: "" }], [{ id: "h", stop: "", stay: "y-tsb", who: "" }]);
  assert.deepEqual(hand.out.map((i) => i.stay), ["y-tsb"]);
  assert.equal(hand.keep.length, 2);
  // A stop filled by hand is not a stay's.
  assert.equal(byHand([{ stop: "s-fl", who: "" }], [{ id: "h", stop: "", stay: "y-tsb", who: "" }]).keep.length, 1);
});

// Issue 124: the evening before the first day (前夜, Days.kind "eve", kept in
// state.eves by the store) takes tickets as a day does.
test("listPlan: a line dated on the eve is offered like any day's; a date before the eve is still outside", () => {
  const EVES = [{ date: "2037-12-09", kind: "eve" }];
  const STOPS_EVE = STOPS.concat([{ id: "s-bus", date: "2037-12-09", time: "21:00", title: "Night bus" }]);
  const rows = [
    R({ ticket_id: "T020", start_date: "2037-12-09", start_time: "21:00", title: "Night bus" }),
    R({ ticket_id: "T021", start_date: "2037-12-08", title: "Two nights before" }),
    R({ ticket_id: "T022", start_date: "2037-12-09", title: "Eve, no file yet" }),
  ];
  const files = [F(1, "T020 bus.pdf", "aaaaaaaaaaa1", "application/pdf"), F(2, "T021 early.png", "bbbbbbbbbbb2")];
  const st = { days: DAYS, eves: EVES, stops: STOPS_EVE, people: [{ name: "A" }], tickets: [] };
  const p = listPlan({ rows, files, state: st });
  assert.deepEqual(p.fresh.map((f) => [f.tid, f.tie]), [["T020", "T020:aaaaaaaaaaa1"]]);
  assert.deepEqual(p.quiet, { unlisted: 0, outside: 1, skipped: 0, noFile: 1 });
  // With no eve on the trip the same line is outside, as before.
  const none = listPlan({ rows, files, state: { ...st, eves: [] } });
  assert.deepEqual(none.fresh, []);
  assert.deepEqual(none.quiet, { unlisted: 0, outside: 2, skipped: 0, noFile: 0 });
});

test("changed (issue 125): a line whose pictures are on several stops lists every place, for the same person, with the seat that was there", () => {
  const rows = [R({ ticket_id: "T003", start_date: "2037-12-12", start_time: "09:00", title: "Train", traveler: "B" })];
  const tickets = [tk("a", "s-tr", "T003:ccccccccccc3", { who: "B", seat: "1A" }), tk("b", "s-aq", "T003:ccccccccccc3", { who: "B", seat: "2B" }), tk("c", "s-aq", "T003:ccccccccccc3", { who: "B", seat: "2B", page: 2 })];
  const p = listPlan({ rows, files: [F(3, "T003 B train.jpg", "newnewnewnew")], state: state(tickets) });
  assert.equal(p.changed.length, 1);
  assert.deepEqual(p.changed[0].places, [{ stop: "s-tr", who: "B", seat: "1A" }, { stop: "s-aq", who: "B", seat: "2B" }]);
  assert.equal(p.changed[0].drop.length, 3);
});

// ---------- the key page of a connection's file (issue 125 follow-up) ----------

const FSTOPS = [
  { id: "s-f1", date: "2037-12-10", time: "10:00", title: "QX101 Alpha → Bravo" },
  { id: "s-f2", date: "2037-12-10", time: "12:20", title: "QX202 Bravo → Charlie" },
];
const conn2 = R({ ticket_id: "T010", type: "flight", start_date: "2037-12-10", start_time: "10:00", end_date: "2037-12-11", title: "QX101 + QX202 Alpha → Bravo → Charlie", traveler: "ALL" });
const kstate = (tickets) => ({ days: DAYS, stops: FSTOPS, people: [{ name: "A" }, { name: "B" }], tickets });
const whole = (n, o = {}) => Array.from({ length: n }, (_, i) => tk("w" + i + (o.stop || ""), "s-f1", "T010:ccccccccccc3", { page: i + 1, ...o }));

test("key page: a connection's file already on the trip whole (8 pages on the first leg, for all) is offered to be replaced: every picture off, the first page on each leg", () => {
  const p = listPlan({ rows: [conn2], files: [F(3, "T010 eticket.pdf", "ccccccccccc3", "application/pdf")], state: kstate(whole(8)) });
  assert.equal(p.changed.length, 1);
  const c = p.changed[0];
  assert.equal(c.keyPage, true);
  assert.equal(c.reset, true);
  assert.equal(c.drop.length, 8);
  assert.deepEqual(c.add.map((a) => a.tie), ["T010:ccccccccccc3"]);
  assert.deepEqual(c.places.map((x) => [x.stop, x.who]), [["s-f1", ""], ["s-f2", ""]]);
});

test("key page: each person's own whole file gets the same, for that person, on every leg", () => {
  const t = whole(5, { who: "A" }).concat(whole(3, { who: "B" }).map((x, i) => ({ ...x, id: "q" + i })));
  const p = listPlan({ rows: [conn2], files: [F(3, "T010 eticket.pdf", "ccccccccccc3", "application/pdf")], state: kstate(t) });
  assert.deepEqual(p.changed[0].places.map((x) => [x.stop, x.who]), [["s-f1", "A"], ["s-f1", "B"], ["s-f2", "A"], ["s-f2", "B"]]);
  assert.equal(p.changed[0].drop.length, 8);
});

test("key page: a file already first-page-only on the trip is nothing to do; a one-leg line with its whole file is left alone", () => {
  const first = [tk("a", "s-f1", "T010:ccccccccccc3", { page: 1 }), tk("b", "s-f2", "T010:ccccccccccc3", { page: 1 })];
  assert.deepEqual(listPlan({ rows: [conn2], files: [F(3, "T010 eticket.pdf", "ccccccccccc3", "application/pdf")], state: kstate(first) }).changed, []);
  const one = R({ ticket_id: "T010", type: "flight", start_date: "2037-12-10", title: "QX101 Alpha → Bravo" });
  assert.deepEqual(listPlan({ rows: [one], files: [F(3, "T010 eticket.pdf", "ccccccccccc3", "application/pdf")], state: kstate(whole(8)) }).changed, []);
});

test("key page: a changed file (a new print) on a connection is a key-page card, not a reset", () => {
  const first = [tk("a", "s-f1", "T010:ccccccccccc3", { page: 1 }), tk("b", "s-f2", "T010:ccccccccccc3", { page: 1 })];
  const p = listPlan({ rows: [conn2], files: [F(3, "T010 eticket.pdf", "newnewnewnew", "application/pdf")], state: kstate(first) });
  assert.equal(p.changed[0].keyPage, true);
  assert.ok(!p.changed[0].reset);
  assert.equal(p.changed[0].drop.length, 2);
});

test("key page: a line that is not a connection is never marked", () => {
  const p = listPlan({ rows: ROWS, files: FILES.map((f) => (f.h[0] === "3" ? { ...f, print: "zzzzzzzzzzz9" } : f)), state: state([tk("x3", "s-tr", "T003:ccccccccccc3", { who: "B" })]) });
  assert.ok(!p.changed[0].keyPage);
});

test("placed list pictures offer missing instructions once per live stop", () => {
  const rows = [{ ticket_id: "T1", how_to_use: "Use the gate", manage_url: "https://example.test/manage" }];
  const pic = { stop: "s", from: "T1:aaaaaaaaaaaa", by: "A" };
  const state = { people: [{ name: "A" }], tickets: [pic, pic, { ...pic, stop: "other", by: "B" }],
    stops: [{ id: "s", tkHow: "Keep" }, { id: "other" }] };
  assert.deepEqual(listPlan({ rows, state }).details, { s: { tkManage: rows[0].manage_url } });
  state.stops[0].deleted = true;
  assert.deepEqual(listPlan({ rows, state }).details, {});
});

test("placed personal pictures need agreement before offering a shared field", () => {
  const rows = ["A", "B"].map((who, i) => ({ ticket_id: "T" + i, traveler: who, how_to_use: "Gate", manage_url: "https://example.test/" + who }));
  const tickets = rows.map(r => ({ stop: "s", who: r.traveler, from: r.ticket_id + ":aaaaaaaaaaaa" }));
  const offer = pics => listPlan({ rows, state: { tickets: pics, stops: [{ id: "s" }] } }).details;
  assert.deepEqual(offer([tickets[0], tickets[0]]), {});
  rows.push({ ...rows[0], ticket_id: "T-0", traveler: "", manage_url: "https://example.test/other" });
  assert.deepEqual(offer(tickets), {}, "two rows shorten to the same tie");
  rows.pop();
  assert.deepEqual(offer(tickets), { s: { tkHow: "Gate" } });
  rows[1].manage_url = rows[0].manage_url;
  assert.deepEqual(offer(tickets), { s: { tkHow: "Gate", tkManage: rows[0].manage_url } });
});

test("a saved skip covers only the offered stop and values", () => {
  const rows = [{ ticket_id: "T1", how_to_use: "Gate", manage_url: "https://example.test/gate" }];
  const state = { stops: [{ id: "s" }, { id: "t" }], tickets: ["s", "t"].map(stop => ({ stop, from: "T1:aaaaaaaaaaaa" })) };
  const initial = listPlan({ rows, state }).details;
  const saved = writeSkip(new Set([detailKey("s", initial.s)]));
  assert.ok(!saved.includes(rows[0].manage_url));
  const review = () => listPlan({ rows, state, skip: readSkip(saved) }).details;
  assert.deepEqual(review(), { t: initial.t });
  rows[0].how_to_use = "Ramp";
  assert.equal(review().s.tkHow, "Ramp");
  rows[0].how_to_use = "Gate";
  rows[0].manage_url += "/new";
  assert.equal(review().s.tkManage, rows[0].manage_url);
});
