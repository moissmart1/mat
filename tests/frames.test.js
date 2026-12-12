/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Each frame on the card where it happens, and the prompt slip at an open
// (js/frames.js): cardFrames, dueFrame, gateNear, heldStops, and the rules the
// files must keep (no place named in the code, dueFrame asked only by
// js/app.js). Every frame, stop, ticket and quiet row here is invented (2037).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cardFrames, dueFrame, gateNear, heldStops, LEAD_MIN, GATE_BEFORE_MS, GATE_AFTER_MS } from "../js/frames.js";

const D = "2037-12-12";
const f = (n, o = {}) => ({ n, date: D, daily: false, line: "Invented frame " + n + ". More words.", from: "", to: "", stop: "", cue: "", tip: "", ...o });
const M = (frames, o = {}) => ({ on: true, frames, photos: [], quiet: [], me: "Mika", ...o });
const now = (h, m = 0, date = D) => ({ date, minutes: h * 60 + m });
const shot = (frame, state = "in", by = "Mika") => ({ id: "s" + frame + state + by, frame, by, at: "2037-12-12T03:00:00.000Z", state });

// ---- cardFrames ----

test("cardFrames: listed from 30 minutes before from, not 31; until one minute before to, not at to", () => {
  const m = M([f(2, { from: "12:00", to: "13:30", stop: "stopa0000001" })]);
  assert.equal(LEAD_MIN, 30);
  assert.deepEqual(cardFrames(m, now(11, 30)), { stopa0000001: [{ n: 2, text: "Invented frame 2", when: "from 12:00", done: false }] });
  assert.deepEqual(cardFrames(m, now(11, 29)), {});
  assert.deepEqual(cardFrames(m, now(13, 29)).stopa0000001[0].when, "until 13:30");
  assert.deepEqual(cardFrames(m, now(13, 30)), {});
  assert.equal(cardFrames(m, now(12, 0)).stopa0000001[0].when, "until 13:30");
});

test("cardFrames: another date is not listed; no window is listed all day with no when; no stop is not listed", () => {
  const m = M([f(1, { stop: "stopa0000001" }), f(2, { stop: "stopa0000002", date: "2037-12-13", from: "12:00", to: "13:00" }), f(3, { from: "12:00", to: "13:00" })]);
  assert.deepEqual(cardFrames(m, now(0, 0)), { stopa0000001: [{ n: 1, text: "Invented frame 1", when: "", done: false }] });
  assert.deepEqual(cardFrames(m, now(23, 59)), { stopa0000001: [{ n: 1, text: "Invented frame 1", when: "", done: false }] });
});

test("cardFrames: done with a waiting shot of mine; not with someone else's or a refused one", () => {
  const fr = [f(4, { stop: "stopa0000001" })];
  assert.equal(cardFrames(M(fr, { photos: [shot(4, "waiting")] }), now(9)).stopa0000001[0].done, true);
  assert.equal(cardFrames(M(fr, { photos: [shot(4, "in")] }), now(9)).stopa0000001[0].done, true);
  assert.equal(cardFrames(M(fr, { photos: [shot(4, "in", "Aron")] }), now(9)).stopa0000001[0].done, false);
  assert.equal(cardFrames(M(fr, { photos: [shot(4, "refused")] }), now(9)).stopa0000001[0].done, false);
});

test("cardFrames: five frames on one stop give four, lowest number first; the desk off gives {}", () => {
  const fr = [9, 3, 7, 1, 5].map((n) => f(n, { stop: "stopa0000001" }));
  assert.deepEqual(cardFrames(M(fr), now(9)).stopa0000001.map((x) => x.n), [1, 3, 5, 7]);
  assert.deepEqual(cardFrames(M(fr, { on: false }), now(9)), {});
  assert.deepEqual(cardFrames(null, now(9)), {});
});

test("cardFrames: a kept index from before the windows (no from, to or stop) gives nothing", () => {
  assert.deepEqual(cardFrames(M([{ n: 1, date: D, daily: false, line: "Old frame" }]), now(9)), {});
});

// ---- dueFrame ----

const OPEN = (o = {}) => f(6, { from: "12:00", to: "13:30", tip: "before anyone touches it", ...o });

test("dueFrame 1: the desk on and the frame's own date", () => {
  assert.equal(dueFrame(M([OPEN()]), now(12, 4)).n, 6);
  assert.equal(dueFrame(M([OPEN()], { on: false }), now(12, 4)), null);
  assert.equal(dueFrame(M([OPEN({ date: "2037-12-13" })]), now(12, 4)), null);
});

test("dueFrame 2: inside its window only; a frame with no window never prompts", () => {
  assert.equal(dueFrame(M([OPEN()]), now(11, 59)), null);
  assert.equal(dueFrame(M([OPEN()]), now(12, 0)).n, 6);
  assert.equal(dueFrame(M([OPEN()]), now(13, 29)).n, 6);
  assert.equal(dueFrame(M([OPEN()]), now(13, 30)), null);
  assert.equal(dueFrame(M([f(1)]), now(12, 0)), null);
});

test("dueFrame 3: none when I have a shot on it, in, waiting or refused; another person's does not count", () => {
  for (const st of ["in", "waiting", "sending", "refused"]) assert.equal(dueFrame(M([OPEN()], { photos: [shot(6, st)] }), now(12, 4)), null, st);
  assert.equal(dueFrame(M([OPEN()], { photos: [shot(6, "in", "Aron")] }), now(12, 4)).n, 6);
});

test("dueFrame 4: Not now holds that frame for today", () => {
  assert.equal(dueFrame(M([OPEN()]), now(12, 4), { saidNo: [6] }), null);
  assert.equal(dueFrame(M([OPEN()]), now(12, 4), { saidNo: [7] }).n, 6);
});

test("dueFrame 5: a frame on a held stop is skipped and the next one is returned", () => {
  const fr = [OPEN({ stop: "stopride0001", to: "12:30" }), f(8, { from: "12:00", to: "14:00" })];
  assert.equal(dueFrame(M(fr), now(12, 4)).n, 6);
  assert.equal(dueFrame(M(fr), now(12, 4), { held: new Set(["stopride0001"]) }).n, 8);
  assert.equal(dueFrame(M(fr), now(12, 4), { held: ["stopride0001"] }).n, 8);
});

test("dueFrame: the soonest to wins, then the lowest number", () => {
  const fr = [f(3, { from: "11:00", to: "14:00" }), f(9, { from: "12:00", to: "13:00" }), f(5, { from: "12:00", to: "13:00" })];
  assert.equal(dueFrame(M(fr), now(12, 10)).n, 5);
  assert.equal(dueFrame(M(fr), now(13, 10)).n, 3);
});

test("dueFrame: a quiet row silences from its first minute, not at its to; another date's does not", () => {
  const q = [{ date: D, from: "12:00", to: "12:45", why: "invented" }];
  assert.equal(dueFrame(M([OPEN()], { quiet: q }), now(12, 0)), null);
  assert.equal(dueFrame(M([OPEN()], { quiet: q }), now(12, 44)), null);
  assert.equal(dueFrame(M([OPEN()], { quiet: q }), now(12, 45)).n, 6);
  assert.equal(dueFrame(M([OPEN()], { quiet: [{ ...q[0], date: "2037-12-13" }] }), now(12, 10)).n, 6);
  assert.equal(dueFrame(M([OPEN()]), now(12, 10), { quiet: q }), null, "ctx.quiet is read when given");
});

test("dueFrame: at a ticket gate, none", () => {
  assert.equal(dueFrame(M([OPEN()]), now(12, 4), { ticketNear: true }), null);
});

test("dueFrame: three seen today silences a fourth, but not one of the three", () => {
  assert.equal(dueFrame(M([OPEN()]), now(12, 4), { seenToday: [1, 2, 3] }), null);
  assert.equal(dueFrame(M([OPEN()]), now(12, 4), { seenToday: [1, 2, 6] }).n, 6);
  assert.equal(dueFrame(M([OPEN()]), now(12, 4), { seenToday: [1, 2] }).n, 6);
});

// ---- gateNear and heldStops ----

const tz = "Asia/Tokyo";
const at = (h, m = 0) => Date.parse(D + "T" + String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":00+09:00");
const tStop = (o = {}) => ({ id: "tkstop00001", date: D, time: "14:00", title: "Invented tower", detail: "", place: "", travelMin: 0, deleted: false, tkRef: "", tkName: "", tkPeople: "", tkSeat: "", ...o });
const tPic = (o = {}) => ({ id: "p1", stop: "tkstop00001", who: "", seat: "", page: 1, mime: "image/png", ...o });
const S = (o = {}) => ({
  status: "ready", me: "Aron", personal: true, trip: { tz, start: D, end: "2037-12-14" },
  people: [{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }], days: [{ date: D }, { date: "2037-12-13" }], eves: [], stays: [],
  stops: [tStop()], tickets: [tPic()], ticketsReady: true, ...o,
});
const have = () => true;

test("gateNear: 20 minutes before a ticket true, 21 false; 9 minutes after true, 10 false", () => {
  assert.equal(GATE_BEFORE_MS, 20 * 60000);
  assert.equal(GATE_AFTER_MS, 10 * 60000);
  assert.equal(gateNear(S(), at(13, 40), have), true);
  assert.equal(gateNear(S(), at(13, 39), have), false);
  assert.equal(gateNear(S(), at(14, 9), have), true);
  assert.equal(gateNear(S(), at(14, 10), have), false);
});

test("gateNear: a ticket with no time is never near; another person's ticket is not mine", () => {
  assert.equal(gateNear(S({ stops: [tStop({ time: "" })] }), at(13, 50), have), false);
  assert.equal(gateNear(S({ tickets: [tPic({ who: "Tess" })] }), at(13, 50), have), false);
  assert.equal(gateNear(S({ tickets: [tPic({ who: "Aron" })] }), at(13, 50), have), true);
  assert.equal(gateNear(null, at(13, 50), have), false);
  assert.equal(gateNear(S({ stops: null, tickets: "x" }), at(13, 50), have), false, "a broken plan never throws");
});

test("heldStops: today's stop with a ticket of mine, and a ride with no picture; not another person's, not another day's", () => {
  const ride = { id: "rdstop00001", date: D, time: "16:00", title: "Invented train", ride: "board=はやて 503 川辺; en=Hayate 503; kind=shinkansen; from=港 Minato; to=川辺 Kawabe" };
  const later = tStop({ id: "tkstop00002", date: "2037-12-13" });
  const s = S({ stops: [tStop(), ride, later], tickets: [tPic(), tPic({ id: "p2", stop: "tkstop00002" })] });
  assert.deepEqual([...heldStops(s, at(9), have)].sort(), ["rdstop00001", "tkstop00001"]);
  assert.deepEqual([...heldStops(S({ tickets: [tPic({ who: "Tess" })] }), at(9), have)], []);
});

// ---- the rules the files keep ----

const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("js/frames.js imports nothing from the store and touches no DOM", () => {
  // The code without its comments (they may name what it does not touch).
  const src = read("js/frames.js").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(src, /from\s+["']\.\/store\.js["']/);
  assert.doesNotMatch(src, /\bdocument\b|\bwindow\b|localStorage|\bDate\.now\(/);
});

test("the quiet rule is data: no place in js/frames.js, nor in the frame lines' code", () => {
  const words = /\b(onsen|ski|skiing|club)\b/i;
  assert.doesNotMatch(read("js/frames.js"), words);
  for (const p of ["js/views/days.js", "js/views/ticket.js", "js/views/stub.js"]) {
    const lines = read(p).split("\n").filter((l) => /frame|fr-slip|r-fr|oa-fr/i.test(l));
    for (const l of lines) assert.doesNotMatch(l, words, p + ": " + l);
  }
});

test("dueFrame is asked only by js/app.js (at an open), never from a view's tick or subscribe", () => {
  const files = ["js/app.js", "js/frames.js", "js/views/days.js", "js/views/ticket.js", "js/views/stub.js", "js/views/photodesk.js", "js/photos.js"];
  const users = files.filter((p) => read(p).includes("dueFrame"));
  assert.deepEqual(users.sort(), ["js/app.js", "js/frames.js"]);
});

test("Forget and a refused link take this phone's frame marks (mat.frameNo, mat.frameSeen) with the trip", async () => {
  const { clearTrip } = await import("../js/forget.js");
  const kept = new Map([["mat.frameNo", '{"date":"2037-12-12","ns":[6]}'], ["mat.frameSeen", '{"date":"2037-12-12","ns":[6]}'], ["other", "x"]]);
  const st = { get length() { return kept.size; }, key: (i) => [...kept.keys()][i], removeItem: (k) => kept.delete(k), setItem: (k, v) => kept.set(k, v) };
  clearTrip(st, { keepSettings: true });
  assert.deepEqual([...kept.keys()], ["other"]);
});
