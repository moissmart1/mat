/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Photo Desk without its screen (js/photos.js): shrinking a photo (with
// a stand-in canvas and encoder), the frame model, what an add may take,
// the backoff steps, LIMITS against the backend's PHOTO_LIMITS, and the
// contact sheet's pure rules (windows, the lead shot, the dump, the Now
// frame) and marks. The frames and pictures are made up.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { LIMITS, shrinkPhoto, deskDates, dayOrder, frameSpan, shotsOn, roomOn, framesFilled, two, backoff, BACKOFF_MS, clockMin, frameState, leadShot, dumpOf, shortLine, nowFrame, createPhotoDesk } from "../js/photos.js";
import { createPhotoKeep } from "../js/photokeep.js";
import { fakePhotoIDB } from "./photo-idb.mjs";
import { dayBig, daySmall, rollSpan, namesText } from "../js/views/photodesk.js";

const require = createRequire(import.meta.url);
const P = require("../backend/Pure.js");

test("LIMITS are the backend's PHOTO_LIMITS", () => {
  assert.deepEqual(LIMITS, { ...P.PHOTO_LIMITS });
});

// A stand-in canvas whose JPEG is `bytesPer` bytes a pixel at quality 1, scaled by quality.
function deps({ width = 4000, height = 3000, bytesPer = 0.5, fails = false, png = false } = {}) {
  const seen = [];
  return {
    seen,
    decode: async () => {
      if (fails) throw new Error("not a picture");
      return { width, height, source: {}, close() {} };
    },
    makeCanvas: (w, h) => ({ width: w, height: h, getContext: () => ({ fillStyle: "", fillRect() {}, drawImage() {} }) }),
    encode: async (canvas, mime, q) => {
      seen.push({ w: canvas.width, h: canvas.height, q });
      const size = Math.max(8, Math.round(canvas.width * canvas.height * bytesPer * q));
      const head = png ? [0x89, 0x50, 0x4e, 0x47] : [0xff, 0xd8, 0xff, 0xe0];
      const body = new Uint8Array(size);
      body.set(head);
      return new Blob([body], { type: png ? "image/png" : "image/jpeg" });
    },
  };
}

test("shrinkPhoto fits 1080 x 1350 by stepping quality first, then the sides; the thumb is 320 on its longer side", async () => {
  const d = deps({ width: 4000, height: 3000, bytesPer: 0.45 });
  const r = await shrinkPhoto(new Blob(["x"]), d);
  assert.ok(r);
  assert.equal(r.w, 1080);
  assert.equal(r.h, 810);
  assert.ok(r.data.length <= LIMITS.maxChars);
  assert.ok(r.thumb.length <= LIMITS.thumbChars);
  const main = d.seen.filter((s) => s.w > 320);
  assert.deepEqual(main.map((s) => s.q), [0.82, 0.74, 0.66], "quality stepped down at full size first");
  // A portrait: 1350 tall, not 1080 on the long side.
  const tall = await shrinkPhoto(new Blob(["x"]), deps({ width: 3000, height: 4000, bytesPer: 0.2 }));
  assert.deepEqual([tall.w, tall.h], [1013, 1350]);
  // Too heavy at every quality at full size: the sides step down by 0.85.
  const heavy = deps({ width: 1080, height: 1350, bytesPer: 0.5 });
  const h = await shrinkPhoto(new Blob(["x"]), heavy);
  assert.ok(h.w < 1080 && h.w >= Math.floor(1080 * 0.85 * 0.85) - 1);
  assert.equal(heavy.seen[4].w, Math.round(1080 * 0.85));
});

test("shrinkPhoto never makes a picture larger than it was", async () => {
  const r = await shrinkPhoto(new Blob(["x"]), deps({ width: 640, height: 480, bytesPer: 0.3 }));
  assert.deepEqual([r.w, r.h], [640, 480]);
});

test("shrinkPhoto: not a picture, a phone that cannot make a JPEG, or one that never fits -> null", async () => {
  assert.equal(await shrinkPhoto(new Blob(["x"]), deps({ fails: true })), null);
  assert.equal(await shrinkPhoto(new Blob(["x"]), deps({ png: true })), null);
  assert.equal(await shrinkPhoto(new Blob(["x"]), deps({ bytesPer: 1e9 })), null);
  assert.equal(await shrinkPhoto(new Blob(["x"]), deps({ width: 0, height: 0 })), null);
});

const FRAMES = [
  { n: 1, date: "2037-12-12", daily: false, line: "A cat on a wall" },
  { n: 2, date: "2037-12-12", daily: false, line: "Something blue" },
  { n: 3, date: "2037-12-12", daily: false, line: "A long shadow" },
  { n: 4, date: "2037-12-12", daily: true, line: "The same face" },
  { n: 5, date: "2037-12-13", daily: false, line: "A sign" },
  { n: 9, date: "2037-12-14", daily: false, line: "A door" },
];

test("the frame model: dates, today first, the span, yours first, room, frames filled", () => {
  assert.deepEqual(deskDates(FRAMES), ["2037-12-12", "2037-12-13", "2037-12-14"]);
  assert.deepEqual(dayOrder(deskDates(FRAMES), "2037-12-13"), ["2037-12-13", "2037-12-14", "2037-12-12"]);
  assert.deepEqual(dayOrder(deskDates(FRAMES), "2037-12-01"), ["2037-12-12", "2037-12-13", "2037-12-14"]);
  assert.deepEqual(dayOrder(deskDates(FRAMES), "2037-12-30"), ["2037-12-14", "2037-12-13", "2037-12-12"]);
  assert.deepEqual(dayOrder([], "2037-12-13"), []);
  assert.equal(frameSpan(FRAMES.slice(0, 4)), "01–04");
  assert.equal(frameSpan([FRAMES[5]]), "09");
  assert.equal(two(7), "07");
  const photos = [
    { id: "a", frame: 1, by: "Aron", at: "2037-12-12T01:00:00Z" },
    { id: "b", frame: 1, by: "Mika", at: "2037-12-12T03:00:00Z" },
    { id: "c", frame: 1, by: "Tess", at: "2037-12-12T00:30:00Z" },
    { id: "d", frame: 1, by: "Mika", at: "2037-12-12T02:00:00Z" },
    { id: "e", frame: 5, by: "Tess", at: "2037-12-13T02:00:00Z" },
  ];
  assert.deepEqual(shotsOn(photos, 1, "Mika").map((p) => p.id), ["d", "b", "c", "a"]);
  assert.equal(roomOn(photos, 1, "Mika"), 1);
  assert.equal(roomOn(photos, 1, "Aron"), 2);
  assert.equal(roomOn(photos.concat([{ id: "f", frame: 1, by: "Mika" }]), 1, "Mika"), 0);
  assert.equal(framesFilled(FRAMES, photos), 2);
  assert.equal(dayBig("2037-12-12"), "SAT 12 DEC");
  assert.equal(daySmall("2037-12-12"), "Sat 12 Dec");
});

test("the roll's dates and the names who shot a frame", () => {
  assert.equal(rollSpan(["2037-12-12", "2037-12-20"]), "12–20 DEC");
  assert.equal(rollSpan(["2037-11-28", "2037-12-03"]), "28 NOV–3 DEC");
  assert.equal(rollSpan(["2037-12-12"]), "12 DEC");
  assert.equal(rollSpan([]), "");
  assert.equal(namesText(["Aron"]), "Aron");
  assert.equal(namesText(["Aron", "Tess"]), "Aron and Tess");
  assert.equal(namesText(["Mika", "Aron", "Tess"]), "Mika, Aron and Tess");
});

test("the backoff steps: 15 s, 60 s, 5 min, then 10 min every time", () => {
  assert.deepEqual(BACKOFF_MS, [15000, 60000, 300000, 600000]);
  assert.deepEqual([1, 2, 3, 4, 5, 9].map(backoff), [15000, 60000, 300000, 600000, 600000, 600000]);
});

// ---- windows, stars and the dump (the contact sheet's brief, section 1) ----

const W = (n, date, from, to, daily = false) => ({ n, date, daily, line: "Frame " + n, from, to, stop: "", cue: "", tip: "" });
const at = (date, hhmm) => ({ date, minutes: clockMin(hhmm) });

test("clockMin and frameState at each edge", () => {
  assert.equal(clockMin("16:40"), 1000);
  assert.equal(clockMin("7:05"), 425);
  for (const bad of ["", "24:00", "12:60", "1640", null, undefined, 7]) assert.equal(clockMin(bad), null, String(bad));
  const f = W(1, "2037-12-12", "16:40", "17:30");
  assert.equal(frameState(f, at("2037-12-12", "16:39")), "soon");
  assert.equal(frameState(f, at("2037-12-12", "16:40")), "open");
  assert.equal(frameState(f, at("2037-12-12", "17:29")), "open");
  assert.equal(frameState(f, at("2037-12-12", "17:30")), "past");
  assert.equal(frameState(f, at("2037-12-13", "17:00")), "other");
  assert.equal(frameState(W(2, "2037-12-12", "", ""), at("2037-12-12", "09:00")), "any");
  assert.equal(frameState(W(2, "2037-12-12", "", ""), at("2037-12-13", "09:00")), "other", "another date wins over no window");
  assert.equal(frameState({ n: 3, date: "2037-12-12", daily: false, line: "Kept from before the windows" }, at("2037-12-12", "09:00")), "any", "an old kept index");
  assert.equal(frameState(f, null), "other");
});

const ph = (id, frame, by, atIso, state) => ({ id, frame, by, at: atIso, w: 10, h: 10, ...(state ? { state } : {}) });

test("leadShot: the owner's pick, else most stars, ties by earliest at, then id; only shots that are in", () => {
  const photos = [
    ph("b2", 1, "Aron", "2037-12-12T03:00:00Z"),
    ph("a1", 1, "Tess", "2037-12-12T03:00:00Z"),
    ph("c3", 1, "Mika", "2037-12-12T05:00:00Z"),
    ph("w4", 1, "Mika", "2037-12-12T01:00:00Z", "waiting"),
    ph("z9", 2, "Mika", "2037-12-12T01:00:00Z"),
  ];
  assert.equal(leadShot(1, photos, [], []).id, "a1", "no stars: earliest at, then id (the waiting one never)");
  assert.equal(leadShot(1, photos, [{ frame: 1, id: "c3", by: "Aron" }], []).id, "c3", "most stars");
  const tied = [{ frame: 1, id: "c3", by: "Aron" }, { frame: 1, id: "b2", by: "Tess" }];
  assert.equal(leadShot(1, photos, tied, []).id, "b2", "a tie on stars: the earlier");
  assert.equal(leadShot(1, photos, tied, [{ frame: 1, id: "c3" }]).id, "c3", "the pick wins");
  assert.equal(leadShot(1, photos, tied, [{ frame: 1, id: "gone" }]).id, "b2", "a pick on a shot not there is ignored");
  assert.equal(leadShot(1, photos, [{ frame: 2, id: "c3", by: "Aron" }], []).id, "a1", "a star filed under another frame is ignored");
  assert.equal(leadShot(3, photos, [], []), null);
  assert.equal(leadShot(1, [ph("w4", 1, "Mika", "t", "waiting")], [], []), null);
});

// 36 frames: 27 that are not daily (1 to 27) and nine daily ones (28 to 36), two dates.
const ROLL = Array.from({ length: 36 }, (_, i) => W(i + 1, i < 18 ? "2037-12-12" : "2037-12-13", "", "", i >= 27));
// One shot by `by` on each of the frames, a minute apart.
const shotsOnFrames = (ns, by = "Tess") => ns.map((n, i) => ph(by[0].toLowerCase() + String(n).padStart(3, "0"), n, by, "2037-12-12T" + String(1 + Math.floor(i / 60)).padStart(2, "0") + ":" + String(i % 60).padStart(2, "0") + ":00Z"));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

test("dumpOf: nothing shot, 5, 19 and 27 frames shot, the daily grid", () => {
  const none = dumpOf(ROLL, [], [], []);
  assert.equal(none.slides.length, 19);
  assert.deepEqual(none.slides.map((s) => s.n), range(1, 19), "unshot frames, lowest first");
  assert.ok(none.slides.every((s) => s.id === null));
  assert.deepEqual(none.grid.map((c) => [c.n, c.id]), range(28, 36).map((n) => [n, null]));
  assert.deepEqual([none.picked, none.filled, none.final], [0, 0, false]);
  // Five shot, late in the roll: in, the rest the lowest unshot.
  const five = dumpOf(ROLL, shotsOnFrames([20, 21, 22, 23, 24]), [], []);
  assert.deepEqual(five.slides.map((s) => s.n), range(1, 14).concat(range(20, 24)));
  assert.equal(five.filled, 5);
  const nineteen = dumpOf(ROLL, shotsOnFrames(range(5, 23)), [], []);
  assert.deepEqual(nineteen.slides.map((s) => s.n), range(5, 23));
  assert.equal(nineteen.filled, 19);
  // All 27 shot: starred frames first, then by how many people shot it, then the lowest number.
  const all = shotsOnFrames(range(1, 27)).concat(shotsOnFrames([25, 26], "Aron"));
  const stars = [{ frame: 27, id: "t027", by: "Aron" }, { frame: 24, id: "t024", by: "Mika" }];
  const full = dumpOf(ROLL, all, stars, []);
  assert.deepEqual(full.slides.map((s) => s.n), range(1, 15).concat([24, 25, 26, 27]), "two starred, two shot by two people, then 1 to 15");
  assert.equal(full.slides.find((s) => s.n === 27).id, "t027");
  // The daily grid: the lead of each daily frame; a full grid counts as one slide filled.
  const grid = dumpOf(ROLL, all.concat(shotsOnFrames(range(28, 36), "Mika")), stars, []);
  assert.equal(grid.grid.every((c) => c.id === "m0" + c.n), true);
  assert.equal(grid.filled, 20);
  assert.equal(dumpOf(ROLL, shotsOnFrames([28, 29]), [], []).grid.filter((c) => c.id).length, 2);
});

test("dumpOf: three owner picks lead; 19 picks are final and exactly the picks; a removed picked shot is not a pick", () => {
  const all = shotsOnFrames(range(1, 27));
  const picks3 = [{ frame: 25, id: "t025" }, { frame: 26, id: "t026" }, { frame: 27, id: "t027" }];
  const three = dumpOf(ROLL, all, [{ frame: 1, id: "t001", by: "Aron" }], picks3);
  assert.deepEqual(three.slides.map((s) => s.n), [1].concat(range(2, 16), [25, 26, 27]));
  assert.deepEqual([three.picked, three.final], [3, false]);
  const picks19 = range(9, 27).map((n) => ({ frame: n, id: "t0" + String(n).padStart(2, "0") }));
  const fin = dumpOf(ROLL, all, [{ frame: 1, id: "t001", by: "Aron" }], picks19.concat([{ frame: 30, id: "x" }]));
  assert.deepEqual(fin.slides.map((s) => s.n), range(9, 27), "exactly the picks, the star elsewhere aside");
  assert.deepEqual([fin.picked, fin.final], [19, true]);
  // The picked shot on frame 27 taken down (and another shot there): not a pick, not final.
  const gone = all.filter((p) => p.id !== "t027").concat([ph("a027", 27, "Aron", "2037-12-12T09:00:00Z")]);
  const after = dumpOf(ROLL, gone, [], picks19);
  assert.deepEqual([after.picked, after.final], [18, false]);
  assert.deepEqual(after.slides.map((s) => s.n), [1].concat(range(9, 26)), "frame 27 no longer picked, so it ranks with the rest");
  // Fewer frames than 19: final once every one is picked.
  const small = [W(1, "2037-12-12", "", ""), W(2, "2037-12-12", "", ""), W(3, "2037-12-12", "", "", true)];
  const sp = shotsOnFrames([1, 2, 3]);
  assert.equal(dumpOf(small, sp, [], [{ frame: 1, id: "t001" }]).final, false);
  assert.equal(dumpOf(small, sp, [], [{ frame: 1, id: "t001" }, { frame: 2, id: "t002" }]).final, true);
  assert.equal(dumpOf(small, sp, [], []).slides.length, 2);
});

test("shortLine: up to the first full stop and space", () => {
  assert.equal(shortLine("A cat on a wall. Any wall will do."), "A cat on a wall");
  assert.equal(shortLine("Something blue"), "Something blue");
  assert.equal(shortLine("St. Mark's square"), "St");
  assert.equal(shortLine("Ends with a stop."), "Ends with a stop.");
  assert.equal(shortLine(undefined), "");
});

test("nowFrame: asked, open and not shot by me, open and shot, soon, any, none", () => {
  const frames = [
    W(1, "2037-12-12", "09:00", "11:00"),
    W(2, "2037-12-12", "10:00", "12:30"),
    W(3, "2037-12-12", "12:00", "13:00"),
    W(4, "2037-12-12", "17:00", "18:00"),
    W(5, "2037-12-12", "", ""),
    W(6, "2037-12-12", "", "", true),
    W(7, "2037-12-13", "09:00", "10:00"),
  ];
  const noon = at("2037-12-12", "12:00");
  const mine = (ns) => ns.map((n) => ph("m" + n, n, "Mika", "t"));
  assert.deepEqual(nowFrame(frames, [], "Mika", noon, 7), { f: frames[6], why: "asked" });
  assert.equal(nowFrame(frames, [], "Mika", noon, 9).f.n, 2, "a number not on the list is not asked");
  assert.deepEqual(nowFrame(frames, [], "Mika", noon), { f: frames[1], why: "open" }, "open, soonest to");
  assert.deepEqual(nowFrame(frames, mine([2]), "Mika", noon), { f: frames[2], why: "open" }, "the open one I have not shot");
  assert.deepEqual(nowFrame(frames, mine([2, 3]), "Mika", noon), { f: frames[1], why: "open" }, "all open ones shot: still the open one");
  assert.deepEqual(nowFrame(frames, [ph("x", 2, "Mika", "t", "refused")], "Mika", noon).f.n, 2, "a refused shot is not a shot");
  assert.deepEqual(nowFrame(frames, [], "Mika", at("2037-12-12", "14:00")), { f: frames[3], why: "soon" });
  assert.deepEqual(nowFrame(frames, [], "Mika", at("2037-12-12", "18:00")), { f: frames[4], why: "any" });
  assert.deepEqual(nowFrame(frames, mine([5]), "Mika", at("2037-12-12", "18:00")), { f: frames[5], why: "any" });
  assert.equal(nowFrame(frames, mine([5, 6]), "Mika", at("2037-12-12", "18:00")), null);
  assert.equal(nowFrame(frames, [], "Mika", at("2037-12-20", "12:00")), null, "no frames that day");
});

// The desk with a stand-in api: marks never queue, are set at once on ok, say a refusal.
function markDesk({ online = true, answers = {}, owner = "Mika", me = "Mika" } = {}) {
  // The backend's marks, as photoMark leaves them (by is this phone's person).
  const w = { online, calls: [], stars: [], picks: [] };
  const api = async (action, args = {}) => {
    w.calls.push({ action, args });
    if (!w.online) throw Object.assign(new Error("network"), { code: "network" });
    if (answers[action]) return answers[action](args);
    if (action === "photos") return { data: { mark: "m" + w.calls.length, frames: ROLL.slice(0, 3), photos: [ph("t001", 1, "Tess", "2037-12-12T03:00:00Z")], stars: w.stars.slice(), picks: w.picks.slice(), quiet: [{ date: "2037-12-12", from: "12:00", to: "13:00", why: "Lunch" }] } };
    if (action === "photoMark") {
      if (args.kind === "star") w.stars = w.stars.filter((x) => !(x.frame === args.frame && x.by === me)).concat(args.id ? [{ frame: args.frame, id: args.id, by: me }] : []);
      else w.picks = w.picks.filter((x) => x.frame !== args.frame).concat(args.id ? [{ frame: args.frame, id: args.id }] : []);
      return { data: args };
    }
    return { data: {} };
  };
  w.keep = createPhotoKeep({ indexedDB: fakePhotoIDB() });
  w.desk = createPhotoDesk({ api, keep: w.keep, getMe: () => me, getOwner: () => owner, isOnline: () => w.online, setTimer: () => 0, clearTimer: () => {} });
  return w;
}
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

test("mark: with no signal it says so and sends nothing; on ok it is set at once; a refusal is said; model names the owner", async () => {
  const w = markDesk();
  await w.desk.start();
  await w.desk.refresh();
  const m = w.desk.model();
  assert.deepEqual([m.owner, m.isOwner, m.stars, m.picks, m.quiet.length], ["Mika", true, [], [], 1]);
  w.online = false;
  w.calls.length = 0;
  assert.deepEqual(await w.desk.mark(1, "t001", "star"), { ok: false, message: "No signal. Try again." });
  assert.deepEqual(w.calls, [], "nothing sent, nothing queued");
  w.online = true;
  assert.deepEqual(await w.desk.mark(1, "t001", "star"), { ok: true, message: "" });
  assert.deepEqual(w.calls[0], { action: "photoMark", args: { frame: 1, id: "t001", kind: "star" } });
  assert.deepEqual(w.desk.model().stars, [{ frame: 1, id: "t001", by: "Mika" }]);
  await w.desk.mark(1, "t001", "pick");
  assert.deepEqual(w.desk.model().picks, [{ frame: 1, id: "t001" }]);
  await w.desk.mark(1, "", "star");
  assert.deepEqual(w.desk.model().stars, []);
  await settle();
  assert.ok(w.calls.some((c) => c.action === "photos"), "then asks for the index again");
  // Kept for the next open, with the marks.
  const kept = await w.keep.getMeta("index");
  assert.deepEqual(kept.picks, [{ frame: 1, id: "t001" }]);
  // A friend's phone: the owner named, not this phone's; a refusal's sentence comes back.
  const f = markDesk({ me: "Aron", answers: { photoMark: () => { throw Object.assign(new Error("Only Mika picks the dump."), { code: "bad_input" }); } } });
  await f.desk.start();
  await f.desk.refresh();
  assert.deepEqual([f.desk.model().owner, f.desk.model().isOwner], ["Mika", false]);
  assert.deepEqual(await f.desk.mark(1, "t001", "pick"), { ok: false, message: "Only Mika picks the dump." });
  assert.deepEqual(f.desk.model().picks, []);
});

test("an index kept or answered before the stars (no stars, picks or quiet) reads as empty lists", async () => {
  const w = markDesk({ answers: { photos: () => ({ data: { mark: "m0", frames: ROLL.slice(0, 2), photos: [] } }) } });
  await w.keep.ready;
  await w.keep.putMeta("index", { mark: "old", frames: ROLL.slice(0, 2), photos: [], at: 1 });
  await w.desk.start();
  const m = w.desk.model();
  assert.deepEqual([m.on, m.stars, m.picks, m.quiet], [true, [], [], []]);
  await w.desk.refresh();
  assert.deepEqual([w.desk.model().stars, w.desk.model().picks, w.desk.model().quiet], [[], [], []]);
});
