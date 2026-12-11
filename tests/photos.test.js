/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Photo Desk without its screen (js/photos.js): shrinking a photo (with
// a stand-in canvas and encoder), the frame model, what an add may take,
// the backoff steps, and LIMITS against the backend's PHOTO_LIMITS. The
// frames and pictures are made up.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { LIMITS, shrinkPhoto, deskDates, dayOrder, frameSpan, shotsOn, roomOn, framesFilled, two, backoff, BACKOFF_MS } from "../js/photos.js";
import { stripWidth, dayBig, daySmall } from "../js/views/photodesk.js";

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

test("the strip's width: four squares, +N, the add box and the count", () => {
  assert.equal(stripWidth(4, false, false, false), 4 * 50 + 3 * 12);
  assert.equal(stripWidth(1, true, true, true), 50 + 56 + 86 + 64);
});

test("the backoff steps: 15 s, 60 s, 5 min, then 10 min every time", () => {
  assert.deepEqual(BACKOFF_MS, [15000, 60000, 300000, 600000]);
  assert.deepEqual([1, 2, 3, 4, 5, 9].map(backoff), [15000, 60000, 300000, 600000, 600000, 600000]);
});
