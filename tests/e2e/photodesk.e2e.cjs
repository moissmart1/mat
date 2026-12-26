/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Photos (写真部), look A, the contact sheet, on the phone. The Now card
// follows the frames' windows on the trip's clock; today's strip, the whole
// roll and the dump draw from the index; a frame opens on its own page and
// Back gives focus to the cell it came from; a star moves a frame's lead
// shot on every phone; only the owner picks the dump, and 19 picks make it
// final; the daily frames are slide 20. And the behaviour the old look had:
// a shot added with no signal waits on the phone, outlives a reload and goes
// once signal is back; a hanging upload never holds up money; the shared
// link and a look-only link have no desk; the switch off hides it; your own
// shot can be deleted, another's cannot; the fourth shot on a frame is not
// offered; a refusal is shown with Retry and Delete; no sideways scroll at
// 393 and 320 px. The fake backend runs the real backend code. The frames,
// times and pictures are made up (2037); the people are the fixtures'.
//
// MAT_PD_SHOTS=<folder>: the last case also saves 390-wide pictures of the
// sheet, a frame page and the dump there (for Mo, brief 3.9).

const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { WITH_PLAN, NOON12, makeBackend, open, until, atRest, ownKey, viewerKey, text } = require("./helpers.cjs");
const { pngBytes } = require("./pictures.cjs");

// [n, date, daily, line, from, to, stop, cue, tip], as typed into the Frames tab (invented).
// At the test clock (13:20 on the 12th): 2 is open, 3 is to come, 1 and 4 any time.
const FRAMES = [
  [1, "2037-12-12", "", "A cat on a wall", "", ""],
  [2, "2037-12-12", "", "Something blue. Look for it at noon.", "12:00", "14:00", "", "", "while the sun is high"],
  [3, "2037-12-12", "", "A long shadow", "17:00", "19:00", "", "", "when the lamps come on"],
  [4, "2037-12-12", "yes", "The same face, every day", "", ""],
  [5, "2037-12-13", "", "A sign you cannot read", "10:00", "12:00"],
  [9, "2037-12-11", "", "A door"],
];
// 22 frames that are not daily (four a day from the 12th) and nine daily ones (one a day).
const BIG = [];
for (let i = 0; i < 22; i++) BIG.push([i + 1, "2037-12-" + (12 + Math.floor(i / 4)), "", "Invented frame number " + (i + 1)]);
for (let i = 0; i < 9; i++) BIG.push([23 + i, "2037-12-" + (12 + i), "yes", "The same face, day " + (i + 1)]);

const at = (hhmm, day = "12") => Date.parse("2037-12-" + day + "T" + hhmm + ":00+09:00");
const deskBackend = (over = {}, now = NOON12) => makeBackend({ ...WITH_PLAN, photoDesk: { frames: FRAMES, ...over } }, { now });

let n = 0;
// A made-up JPEG for the backend directly (as another phone would send it).
const jpg = (bytes = 3000) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(bytes - 4, 9)]).toString("base64");
const shot = (frame, data = jpg(), thumb = jpg(400)) => ({ id: "e2eshot" + String(++n).padStart(6, "0"), frame, w: 1080, h: 810, data, thumb });
// The backend's photo budget (30 Sheets calls a real minute) is for phones;
// seeding twenty shots straight into it spends it, so the seed gives it back.
const spare = (be) => {
  for (const k of Object.keys(be.fake.cache)) if (k.startsWith("photo_m_")) delete be.fake.cache[k];
};
const seeded = async (be, work) => {
  spare(be);
  const r = await work();
  spare(be);
  return JSON.parse(JSON.stringify(r));
};
// Each shot a minute after the last, so their order is known.
// thumb: its own small JPEG for a big pic (the backend takes a thumb of at most
// 30,000 characters; WebKit's encoder writes a 1080x1350 one well over that).
const addAs = (be, who, frame, pic, thumb = pic) => {
  be.now += 60000;
  return seeded(be, () => be.fake({ key: ownKey(be, who), action: "addPhoto", args: { photo: pic ? shot(frame, pic, thumb) : shot(frame) } }));
};
const markAs = (be, who, frame, id, kind) => seeded(be, () => be.fake({ key: ownKey(be, who), action: "photoMark", args: { frame, id, kind } }));

// A real JPEG drawn in the page (so the phone's own decoder reads it): two colours and a block.
async function jpegB64(page, [a, b] = ["#b33", "#36c"], w = 1600, h = 1200) {
  return page.evaluate(async ([a, b, w, h]) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const x = c.getContext("2d");
    x.fillStyle = a;
    x.fillRect(0, 0, w, h);
    x.fillStyle = b;
    x.fillRect(w * 0.19, h * 0.17, w * 0.44, h * 0.42);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
    const u = new Uint8Array(await blob.arrayBuffer());
    let s = "";
    for (const v of u) s += String.fromCharCode(v);
    return btoa(s);
  }, [a, b, w, h]);
}
const picture = async (page) => ({ name: "shot.jpg", mimeType: "image/jpeg", buffer: Buffer.from(await jpegB64(page), "base64") });

async function ready(page, be, who = "Mika", nowMs = NOON12) {
  await open(page, { backend: be, own: who, tab: "days", nowMs });
  await page.clock.resume();
  await until(() => page.evaluate(() => !!globalThis.__matTest.photoDesk() && globalThis.__matTest.photoDesk().reachable()), "the desk is there for this phone", 10000);
}
// Opening the desk asks for the frames; they draw once the answer is in.
async function openDesk(page, opts) {
  await page.evaluate((o) => globalThis.__matTest.openPhotoDesk(null, o), opts || null);
  await atRest(page, "#photoDesk", { timeout: 10000 }); // as long as the waits beside it: WebKit on a slow machine took over 5 s once
  await until(() => page.evaluate(() => globalThis.__matTest.photoDesk().available() && !!document.querySelector("#photoDesk .pd-roll")), "the frames are in", 10000);
}
const refresh = (page) => page.evaluate(() => globalThis.__matTest.photoDesk().refresh());
async function choose(page, selector, files) {
  const chooser = page.waitForEvent("filechooser");
  await page.click(selector);
  const c = await chooser;
  await c.setFiles(files || (await picture(page)));
  return c;
}
// Set-up taps are dispatched (the repo's rule for set-up taps): a real click first scrolls the
// roll to the tile, and in WebKit one landed on a roll still moving and opened nothing (2026-12-12).
async function openFrame(page, frame) {
  await page.dispatchEvent(`#photoDesk .pd-c[data-n="${frame}"]`, "click");
  await until(() => page.evaluate((f) => { const h = document.querySelector("#photoDesk .pd-fp .pd-band"); return !!h && h.textContent.startsWith("FRAME " + String(f).padStart(2, "0")); }, frame), "frame " + frame + " opens on its page");
}
async function openShot(page, id) {
  await page.dispatchEvent(`#photoDesk .pd-fp .pd-sq[data-id="${id}"]`, "click");
  await until(() => page.evaluate(() => !!document.querySelector("#photoDesk .pd-look .pd-lk-who") && document.querySelector("#photoDesk .pd-look .pd-lk-who").textContent !== ""), "the shot opens");
}
const sent = (be, action) => be.requests.filter((r) => r.action === action);
const tab = (be, name) => JSON.parse(JSON.stringify(be.fake.sheets.books[be.fake.photoBooks()[0]].tabs[name].slice(1)));
const indexRows = (be) => tab(be, "Index");
const pickRows = (be) => tab(be, "Picks");
const nowCard = (page) => text(page, "#photoDesk .pd-now");
const leadOf = (page, frame) => page.evaluate((f) => (document.querySelector(`#photoDesk .pd-c[data-n="${f}"]`) || { dataset: {} }).dataset.lead || null, frame);
const slides = (page) => page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-pr")].map((p) => ({ n: Number(p.dataset.n), u: (p.querySelector("u") || p.querySelector(".pd-none b") || {}).textContent || "", lead: (p.querySelector("[data-lead]") || { dataset: {} }).dataset.lead || null })));

// No page and no sheet wider than the screen, and the keys at least 44 px high.
async function fits(page) {
  return page.evaluate(() => {
    const sc = document.getElementById("pdScroll");
    const prints = document.querySelector("#photoDesk .pd-prints");
    const wide = [...document.querySelectorAll("#photoDesk .pd-scroll *")].filter((e) => !prints.contains(e) && e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.className);
    const low = [...document.querySelectorAll("#photoDesk .pd-scroll button")].filter((b) => b.getClientRects().length && !prints.contains(b) && b.getBoundingClientRect().height < 44).map((b) => b.className + " " + b.getBoundingClientRect().height);
    return { doc: document.documentElement.scrollWidth <= innerWidth, scroll: sc.scrollWidth <= sc.clientWidth, prints: prints.getBoundingClientRect().right <= innerWidth + 0.5, wide, low };
  });
}

module.exports = [
  {
    name: "opens on the Now card for the open frame: the time, FRAME 02 OF 6, its window and tip, the full line, both keys",
    async run({ page }) {
      const be = deskBackend();
      await ready(page, be);
      await openDesk(page);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-now .pd-band span")].map((s) => s.textContent)), ["NOW 13:20", "FRAME 02 OF 6"]);
      assert.equal(await text(page, "#photoDesk .pd-now-n"), "Now, until 14:00, while the sun is high");
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#photoDesk .pd-now-n")).textTransform), "uppercase");
      assert.equal(await text(page, "#photoDesk .pd-now-h"), "Something blue");
      assert.equal(await text(page, "#photoDesk .pd-now-l"), "Something blue. Look for it at noon.");
      assert.equal(await text(page, "#photoDesk .pd-now-s"), "Nobody has shot it yet.");
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-now .pd-keys button")].map((b) => b.textContent)), ["Take photo", "Choose from library"]);
      assert.equal(await text(page, "#pdN"), "0 / 6");
      assert.equal(await page.evaluate(() => document.getElementById("photoDesk").getAttribute("aria-label")), "Photos");
      assert.equal(await page.evaluate(() => !!document.querySelector("#photoDesk .pd-top .set-seal, #photoDesk [id^=seal]")), false, "no Settings seal on the panel");
    },
  },
  {
    name: "at 16:40 the card shows the 17:00 frame, Best from 17:00; at 17:00 it says Now, until 19:00",
    async run({ page }) {
      const be = deskBackend({}, at("16:40"));
      await ready(page, be, "Mika", at("16:40"));
      await openDesk(page);
      assert.equal(await text(page, "#photoDesk .pd-now .pd-band span:last-child"), "FRAME 03 OF 6");
      assert.equal(await text(page, "#photoDesk .pd-now-n"), "Best from 17:00, when the lamps come on");
      assert.equal(await text(page, '#photoDesk .pd-fr[data-n="3"] .pd-none span'), "from 17:00");
      assert.equal(await text(page, '#photoDesk .pd-fr[data-n="2"] .pd-none span'), null, "a past frame says nothing");
      await page.clock.fastForward(20 * 60000);
      await until(async () => (await text(page, "#photoDesk .pd-now-n")) === "Now, until 19:00, when the lamps come on", "the card follows the clock");
      assert.equal(await text(page, '#photoDesk .pd-fr[data-n="3"] .pd-none span'), "now, until 19:00");
      assert.equal(await text(page, "#photoDesk .pd-now .pd-band span"), "NOW 17:00");
    },
  },
  {
    name: "no window open and none to come: the any-time frame; all of today's shot by me: no Now card",
    async run({ page }) {
      const be = deskBackend({}, at("19:30"));
      await ready(page, be, "Mika", at("19:30"));
      await openDesk(page);
      assert.equal(await text(page, "#photoDesk .pd-now .pd-band span:last-child"), "FRAME 01 OF 6");
      assert.equal(await text(page, "#photoDesk .pd-now-n"), "Any time today");
      for (const f of [1, 4]) assert.equal((await addAs(be, "Mika", f)).ok, true);
      await refresh(page);
      await until(() => page.evaluate(() => !document.querySelector("#photoDesk .pd-now")), "no Now card");
    },
  },
  {
    name: "Take photo uses the camera input, Choose from library the multiple one; both land on the Now frame",
    timeout: 45000,
    async run({ page }) {
      const be = deskBackend();
      await ready(page, be);
      await openDesk(page);
      const cam = await choose(page, "#photoDesk .pd-now .pd-take");
      assert.equal(await cam.element().evaluate((i) => i.id + " " + i.getAttribute("capture") + " " + i.multiple), "pdCam environment false");
      await until(() => indexRows(be).length === 1, "the camera's shot reaches the backend", 15000);
      await until(async () => /You added 1\. You can add 2 more\./.test(await nowCard(page)), "the card counts it");
      const lib = await choose(page, "#photoDesk .pd-now .pd-lib");
      assert.equal(await lib.element().evaluate((i) => i.id + " " + i.multiple), "pdFile true");
      await until(() => indexRows(be).length === 2, "the library's shot reaches the backend", 15000);
      assert.deepEqual(indexRows(be).map((r) => [Number(r[1]), r[2]]), [[2, "Mika"], [2, "Mika"]]);
      await until(() => page.evaluate(() => globalThis.__matTest.photoDesk().model().photos.filter((p) => p.frame === 2 && p.state === "in").length === 2), "the phone has both on the Now frame");
    },
  },
  {
    name: "today's strip: four frames, seals lit for who shot, 2 shots, the Now frame marked; before the first day it is the Next strip",
    timeout: 45000,
    async run({ page, newPhone }) {
      const be = deskBackend();
      for (const who of ["Aron", "Tess"]) assert.equal((await addAs(be, who, 1)).ok, true);
      await ready(page, be);
      await openDesk(page);
      assert.match(await text(page, "#photoDesk .pd-strip .pd-h"), /^Today’s strip ?SAT 12 DEC · 1 OF 4 SHOT$/);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-big .pd-fr")].map((b) => b.dataset.n)), ["1", "2", "3", "4"]);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-strip .pd-edge span")].map((s) => s.textContent)), ["MAT 400", "▸ 01 · 02 · 03 · 04", "DAY 3"]);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#photoDesk .pd-fr[data-n="1"] .pd-who')].map((s) => s.textContent + (s.classList.contains("no") ? "-" : "+"))), ["MI-", "AR+", "TE+"]);
      assert.equal(await text(page, '#photoDesk .pd-fr[data-n="1"] .pd-more'), "2 shots");
      assert.equal(await page.evaluate(() => document.querySelector('#photoDesk .pd-fr[data-n="1"]').getAttribute("aria-label")), "Frame 01. A cat on a wall. 2 shots.");
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-big .is-up")].map((b) => b.dataset.n)), ["2"]);
      assert.match(await text(page, '#photoDesk .pd-fr[data-n="4"] .pd-ln'), /^毎日 ?The same face, every day$/);
      const early = await newPhone();
      await ready(early, be, "Aron", at("09:00", "10"));
      await openDesk(early);
      assert.match(await text(early, "#photoDesk .pd-strip .pd-h"), /^Next strip ?FRI 11 DEC · 0 OF 1 SHOT$/);
    },
  },
  {
    name: "the roll: a row a date, 済 on a full day, the counts; a cell opens the frame page and Back gives focus to the cell",
    async run({ page }) {
      const be = deskBackend();
      assert.equal((await addAs(be, "Aron", 9)).ok, true);
      await ready(page, be);
      await openDesk(page);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-roll .pd-d[data-date]")].map((d) => d.dataset.date)), ["2037-12-11", "2037-12-12", "2037-12-13"]);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-roll .pd-d[data-date]")].map((d) => !!d.querySelector(".pd-stamp"))), [true, false, false]);
      assert.match(await text(page, '#photoDesk .pd-d[data-date="2037-12-12"]'), /^12 ?TODAY$/);
      assert.match(await text(page, "#photoDesk .pd-rollsec .pd-h"), /1 OF 6 SHOT · 5 TO GO$/);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-rollsec .pd-edge span")].map((s) => s.textContent)), ["MAT 400", "ROLL 01 · 6 EXP", "11–13 DEC"]);
      assert.equal(await page.evaluate(() => document.querySelector('#photoDesk .pd-c[data-n="5"]').classList.contains("is-l")), true, "a later date is dimmer");
      await openFrame(page, 9);
      assert.equal(await text(page, "#photoDesk .pd-fp .pd-band span:last-child"), "FRI 11 DEC");
      assert.equal(await text(page, "#photoDesk .pd-fp-w"), "Any time that day");
      assert.equal(await page.evaluate(() => document.activeElement.classList.contains("pd-back")), true);
      // The 30-second redraw (the clock) keeps the focus where it was.
      await page.clock.fastForward(31000);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.k), "fp-back");
      await page.click("#photoDesk .pd-fp .pd-back");
      await until(() => page.evaluate(() => !document.querySelector("#photoDesk .pd-fp")), "the page closes");
      assert.equal(await page.evaluate(() => document.activeElement.dataset.k), "roll-9");
      // Escape too.
      await openFrame(page, 5);
      await page.keyboard.press("Escape");
      await until(() => page.evaluate(() => !document.querySelector("#photoDesk .pd-fp") && document.getElementById("photoDesk").classList.contains("is-open")), "Escape closes the page, not the panel");
      assert.equal(await page.evaluate(() => document.activeElement.dataset.k), "roll-5");
    },
  },
  {
    name: "a star: Aron stars Tess's shot, Mika's phone sees ★ 1 and the frame's picture changes; moving it and clearing it",
    timeout: 50000,
    async run({ page, newPhone }) {
      const be = deskBackend();
      const mika = await addAs(be, "Mika", 3);
      const tess = await addAs(be, "Tess", 3);
      const [mid, tid] = [mika.data.photo.id, tess.data.photo.id];
      await ready(page, be, "Aron");
      await openDesk(page);
      assert.equal(await leadOf(page, 3), mid, "the earliest leads before any star");
      await openFrame(page, 3);
      await openShot(page, tid);
      assert.equal(await text(page, "#photoDesk .pd-star"), "☆ Star");
      assert.equal(await page.evaluate(() => document.querySelector("#photoDesk .pd-pick").hidden), true, "Aron does not pick the dump");
      await page.click("#photoDesk .pd-star");
      await until(async () => (await text(page, "#photoDesk .pd-star")) === "★ Starred", "the key says Starred");
      assert.equal(await page.evaluate(() => document.querySelector("#photoDesk .pd-star").getAttribute("aria-pressed")), "true");
      assert.deepEqual(pickRows(be).map((r) => [Number(r[0]), r[1], r[2], r[3]]), [[3, tid, "Aron", "star"]]);
      const other = await newPhone();
      await ready(other, be, "Mika");
      await openDesk(other);
      assert.equal(await leadOf(other, 3), tid, "the starred shot leads on another phone");
      await openFrame(other, 3);
      assert.equal(await text(other, `#photoDesk .pd-sq[data-id="${tid}"] .pd-sq-st`), "★ 1");
      assert.equal(await other.evaluate((id) => document.querySelector(`#photoDesk .pd-sq[data-id="${id}"]`).classList.contains("is-lead"), tid), true);
      // Moved to Mika's shot.
      await page.click("#photoDesk .pd-look .pd-back");
      await openShot(page, mid);
      await page.click("#photoDesk .pd-star");
      await until(async () => (await text(page, "#photoDesk .pd-star")) === "★ Starred", "the star moved");
      await refresh(other);
      await until(async () => (await text(other, `#photoDesk .pd-sq[data-id="${mid}"] .pd-sq-st`)) === "★ 1" && (await text(other, `#photoDesk .pd-sq[data-id="${tid}"] .pd-sq-st`)) === null, "the other phone sees it move");
      // Cleared.
      await page.click("#photoDesk .pd-star");
      await until(async () => (await text(page, "#photoDesk .pd-star")) === "☆ Star", "the star is cleared");
      await refresh(other);
      await until(() => other.evaluate(() => !document.querySelector("#photoDesk .pd-sq-st")), "no stars on the other phone");
    },
  },
  {
    name: "the owner's pick: Mika picks, Aron has no Add to dump and is refused; MIKA PICKED 1; 19 picks are FINAL and the 20th is refused with its sentence",
    timeout: 50000,
    async run({ page, newPhone }) {
      const be = deskBackend({ frames: BIG });
      const ids = {};
      for (let f = 1; f <= 20; f++) ids[f] = (await addAs(be, "Aron", f)).data.photo.id;
      await ready(page, be, "Mika");
      await openDesk(page);
      await openFrame(page, 1);
      await openShot(page, ids[1]);
      assert.equal(await text(page, "#photoDesk .pd-pick"), "Add to dump");
      await page.click("#photoDesk .pd-pick");
      await until(async () => (await text(page, "#photoDesk .pd-pick")) === "Remove from dump", "the key says Remove from dump");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await until(async () => /^20 OF 20 FILLED · Mika PICKED 1$|^\d+ OF 20 FILLED · Mika PICKED 1$/.test((await text(page, "#photoDesk .pd-dn")) || ""), "the count line names the owner's picks");
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#photoDesk .pd-dn")).textTransform), "uppercase");
      // Aron: no key, and the backend refuses.
      const aron = await newPhone();
      await ready(aron, be, "Aron");
      await openDesk(aron);
      await openFrame(aron, 2);
      await openShot(aron, ids[2]);
      assert.equal(await aron.evaluate(() => document.querySelector("#photoDesk .pd-pick").hidden), true);
      const r = await markAs(be, "Aron", 2, ids[2], "pick");
      assert.equal(r.ok, false);
      assert.equal(r.message, "Only Mika picks the dump.");
      // 19 picks: final.
      for (let f = 2; f <= 19; f++) assert.equal((await markAs(be, "Mika", f, ids[f], "pick")).ok, true);
      await refresh(page);
      await until(async () => /· FINAL$/.test((await text(page, "#photoDesk .pd-dn")) || ""), "the dump is final");
      await openFrame(page, 20);
      await openShot(page, ids[20]);
      await page.click("#photoDesk .pd-pick");
      await until(async () => (await text(page, "#photoDesk .pd-lk-msg")) === "The dump is full: 19 photos and the daily grid. Remove one first.", "the 20th pick's refusal is said");
      assert.equal(await text(page, "#photoDesk .pd-pick"), "Add to dump");
    },
  },
  {
    name: "the dump with nothing picked fills by the rule: a starred frame before an unstarred one; slides numbered 01 to 19 in posting order",
    async run({ page }) {
      const be = deskBackend({ frames: BIG });
      const ids = {};
      for (let f = 1; f <= 20; f++) ids[f] = (await addAs(be, "Aron", f)).data.photo.id;
      assert.equal((await markAs(be, "Tess", 20, ids[20], "star")).ok, true);
      await ready(page, be, "Mika");
      await openDesk(page);
      const s = await slides(page);
      assert.equal(s.length, 20);
      const first19 = s.slice(0, 19);
      assert.deepEqual(first19.map((x) => x.n), [...Array.from({ length: 18 }, (_, i) => i + 1), 20], "19 is out, 20 (starred) is in, in frame order");
      assert.deepEqual(first19.map((x) => x.u), Array.from({ length: 19 }, (_, i) => String(i + 1).padStart(2, "0")));
      assert.deepEqual(first19.map((x) => x.lead), first19.map((x) => ids[x.n]));
      assert.match(await text(page, "#photoDesk .pd-dn"), /^19 OF 20 FILLED$/);
      assert.match(await text(page, "#photoDesk .pd-dump .pd-h small"), /^POSTS MON 21 DEC · 9 DAYS$/);
    },
  },
  {
    name: "the daily grid: nine daily frames, two shot: The daily grid, 2 of 9, and slide 20 shows the same two",
    async run({ page }) {
      const be = deskBackend({ frames: BIG });
      const a = (await addAs(be, "Aron", 23)).data.photo.id;
      const b = (await addAs(be, "Tess", 25)).data.photo.id;
      await ready(page, be, "Mika");
      await openDesk(page);
      assert.equal(await text(page, "#photoDesk .pd-grid-t"), "The daily grid, 2 of 9");
      const big = await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-grid .pd-g")].map((c) => c.dataset.lead || ""));
      const small = await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-pr20 .pd-g")].map((c) => c.dataset.lead || ""));
      assert.deepEqual(big, [a, "", b, "", "", "", "", "", ""]);
      assert.deepEqual(small, big);
      assert.equal(await text(page, "#photoDesk .pd-pr20 u"), "20 毎日");
      assert.equal(await page.evaluate(() => document.querySelector("#photoDesk .pd-pr20").dataset.n), "24", "slide 20 opens the first daily frame with no shot");
      assert.equal(await page.evaluate(() => document.querySelectorAll("#photoDesk .pd-grid button.pd-g").length), 9);
    },
  },
  {
    name: "openPhotoDesk(button, { frame: 5 }) shows frame 05 on the Now card, with its date and window",
    async run({ page }) {
      const be = deskBackend();
      await ready(page, be);
      await openDesk(page, { frame: 5 });
      assert.equal(await text(page, "#photoDesk .pd-now .pd-band span:last-child"), "FRAME 05 OF 6");
      assert.equal(await text(page, "#photoDesk .pd-now-n"), "Sun 13 Dec, 10:00–12:00");
      assert.equal(await page.evaluate(() => document.getElementById("pdScroll").scrollTop), 0);
      assert.equal(await page.evaluate(() => !!document.querySelector("#photoDesk .pd-fp")), false, "the frame page is not opened");
    },
  },
  {
    name: "offline: the kept frames and thumbs draw after a reload with no signal; a star says No signal. Try again.",
    timeout: 50000,
    async run({ page }) {
      const be = deskBackend();
      await ready(page, be);
      const pic = await jpegB64(page, ["#2a6", "#eee"], 320, 240);
      const id = (await addAs(be, "Aron", 1, pic)).data.photo.id;
      await openDesk(page);
      await until(() => page.evaluate((i) => !!document.querySelector(`#photoDesk .pd-c[data-lead="${i}"] img`), id), "the thumb draws", 10000);
      await page.waitForTimeout(300); // the keep writes the thumb
      be.failWith = "network";
      await page.reload();
      await page.clock.resume();
      await until(() => page.evaluate(() => !!globalThis.__matTest && !!globalThis.__matTest.photoDesk() && globalThis.__matTest.photoDesk().available()), "the kept index is read back", 15000);
      await page.evaluate(() => globalThis.__matTest.openPhotoDesk(null));
      await atRest(page, "#photoDesk");
      await until(() => page.evaluate((i) => { const im = document.querySelector(`#photoDesk .pd-c[data-lead="${i}"] img`); return !!im && im.complete && im.naturalWidth > 0; }, id), "the kept thumb draws offline", 10000);
      assert.equal(await text(page, "#photoDesk .pd-now .pd-band span:last-child"), "FRAME 02 OF 6");
      await openFrame(page, 1);
      await openShot(page, id);
      await page.click("#photoDesk .pd-star");
      await until(async () => (await text(page, "#photoDesk .pd-lk-msg")) === "Can’t reach the trip sheet. Try again.", "the star says why");
      assert.equal(await text(page, "#photoDesk .pd-star"), "☆ Star");
      assert.equal(pickRows(be).length, 0);
    },
  },
  {
    name: "an old-shape backend (no windows): the panel draws, every frame of today any time today, no error",
    async run({ page }) {
      const be = deskBackend({ old: true });
      await ready(page, be);
      await openDesk(page);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-big .pd-none span")].map((s) => s.textContent)), ["any time today", "any time today", "any time today", "any time today"]);
      assert.equal(await text(page, "#photoDesk .pd-now-n"), "Any time today");
    },
  },
  {
    name: "the prints row keeps its sideways place when a thumb lands and the sheet draws again",
    timeout: 45000,
    async run({ page }) {
      const be = deskBackend();
      await ready(page, be);
      await openDesk(page);
      const row = "#photoDesk .pd-prints";
      const x = await page.evaluate((q) => { const r = document.querySelector(q); r.scrollLeft = 252; return r.scrollLeft; }, row);
      assert.ok(x > 100, "the row scrolls: " + x);
      const pic = await jpegB64(page, ["#2a6", "#eee"], 320, 240);
      const id = (await addAs(be, "Aron", 1, pic)).data.photo.id;
      await refresh(page);
      await until(() => page.evaluate((i) => { const im = document.querySelector(`#photoDesk .pd-fr [data-lead="${i}"] img`); return !!im && im.complete && im.naturalWidth > 0; }, id), "the thumb lands", 10000);
      // Drawn again since (the slide for frame 1 now has the picture), and still where it was.
      assert.equal(await page.evaluate((i) => !!document.querySelector(`#photoDesk .pd-pr [data-lead="${i}"] img`), id), true);
      assert.equal(await page.evaluate((q) => document.querySelector(q).scrollLeft, row), x);
    },
  },
  {
    name: "hotfix v90: in the one-shot view of a landed tall photo (Home Screen inset), Close is the topmost live target and closes the panel, focus back to Photos; Back too",
    viewport: { width: 390, height: 844 },
    timeout: 45000,
    async run({ page }) {
      // A Home Screen app: standalone, and the status bar's inset at the top.
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
        const real = window.matchMedia.bind(window);
        window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { ...real(q), matches: true, media: q } : real(q));
        document.addEventListener("DOMContentLoaded", () => document.documentElement.style.setProperty("--inset-t", "47px"));
      });
      const be = deskBackend();
      await ready(page, be);
      const tallPic = await jpegB64(page, ["#2a4a6a", "#e8c070"], 1080, 1350);
      const tallThumb = await jpegB64(page, ["#2a4a6a", "#e8c070"], 256, 320);
      const added = await addAs(be, "Mika", 1, tallPic, tallThumb);
      assert.ok(added.ok && added.data, "the tall picture is taken: " + JSON.stringify(added).slice(0, 200));
      const mine = added.data.photo.id;
      // Every Close at its centre is the element a tap lands on, and is live.
      const topmost = (sel) => page.evaluate((q) => {
        const b = [...document.querySelectorAll(q)].find((x) => x.getClientRects().length);
        if (!b) return "missing";
        const r = b.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (b.closest("[inert]")) return "inert";
        return at === b || b.contains(at) ? "ok" : "covered by " + (at ? at.className || at.tagName : "nothing");
      }, sel);
      const shotOpen = async () => {
        await page.tap("#photosBtn");
        await atRest(page, "#photoDesk");
        await until(() => page.evaluate(() => !!document.querySelector("#photoDesk .pd-roll")), "the frames are in", 10000);
        await page.tap('#photoDesk .pd-c[data-n="1"]');
        await until(() => page.evaluate(() => !!document.querySelector("#photoDesk .pd-fp")), "the frame page opens");
        assert.equal(await topmost("#pdDone"), "ok", "Close on the frame page");
        await page.tap(`#photoDesk .pd-fp .pd-sq[data-id="${mine}"]`);
        await until(() => page.evaluate(() => { const im = document.querySelector("#photoDesk .pd-look .pd-lk-pic img"); return !!im && im.complete && im.naturalHeight > im.naturalWidth; }), "the tall picture draws", 10000);
        assert.match(await text(page, "#photoDesk .pd-lk-who"), /^You/);
        assert.equal(await topmost("#pdDone"), "ok", "Close in the one-shot view");
        assert.equal(await topmost("#photoDesk .pd-look .pd-back"), "ok", "Back in the one-shot view");
      };
      // Close: the whole panel goes, focus back to the key it came from.
      await shotOpen();
      await page.tap("#pdDone", { timeout: 3000 });
      await atRest(page, "#photoDesk", { open: false });
      assert.equal(await page.evaluate(() => !!document.querySelector("#photoDesk .pd-look, #photoDesk .pd-fp")), false, "the shot and the frame page are gone");
      assert.equal(await page.evaluate(() => document.activeElement.id), "photosBtn", "focus back to Photos");
      // Back: the shot goes, focus on its square; Back again, the frame page goes, focus on its cell.
      await shotOpen();
      await page.tap("#photoDesk .pd-look .pd-back", { timeout: 3000 });
      await until(() => page.evaluate(() => !document.querySelector("#photoDesk .pd-look")), "Back closes the shot");
      assert.equal(await page.evaluate(() => document.activeElement.dataset.id), mine);
      assert.equal(await topmost("#photoDesk .pd-fp .pd-back"), "ok", "Back on the frame page");
      await page.tap("#photoDesk .pd-fp .pd-back", { timeout: 3000 });
      await until(() => page.evaluate(() => !document.querySelector("#photoDesk .pd-fp")), "Back closes the frame page");
      assert.equal(await page.evaluate(() => document.activeElement.dataset.k), "roll-1");
      assert.equal(await topmost("#pdDone"), "ok", "Close on the sheet");
      // Escape from the shot: one layer at a time.
      await page.tap('#photoDesk .pd-c[data-n="1"]');
      await until(() => page.evaluate(() => !!document.querySelector("#photoDesk .pd-fp")), "the frame page opens");
      await page.tap(`#photoDesk .pd-fp .pd-sq[data-id="${mine}"]`);
      await until(() => page.evaluate(() => !!document.querySelector("#photoDesk .pd-look")), "the shot opens");
      await page.keyboard.press("Escape");
      await until(() => page.evaluate(() => !document.querySelector("#photoDesk .pd-look") && !!document.querySelector("#photoDesk .pd-fp")), "Escape closes the shot only");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await atRest(page, "#photoDesk", { open: false });
      assert.equal(await page.evaluate(() => document.activeElement.id), "photosBtn");
    },
  },
  // ---- the behaviour the old look had ----
  {
    name: "a shot added with no signal waits, outlives a reload, goes when signal is back; another phone sees it with its seal",
    timeout: 60000,
    async run({ page, newPhone }) {
      const be = deskBackend();
      await ready(page, be);
      await openDesk(page);
      be.failWith = "network";
      await page.context().setOffline(true);
      await choose(page, "#photoDesk .pd-now .pd-lib");
      await until(async () => /Waiting for signal\.Safe on this phone\./.test(await page.evaluate(() => document.querySelector("#photoDesk .pd-now").textContent)), "it says the shot waits on the phone");
      assert.equal(indexRows(be).length, 0);
      await page.context().setOffline(false);
      await page.reload();
      await page.clock.resume();
      await until(() => page.evaluate(() => !!globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the app is back", 10000);
      await until(() => page.evaluate(() => !!globalThis.__matTest.photoDesk() && globalThis.__matTest.photoDesk().model().photos.length === 1), "the kept shot is read back", 10000);
      be.failWith = null;
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await page.evaluate(() => globalThis.__matTest.store.idle());
      await refresh(page);
      await page.evaluate(() => globalThis.__matTest.photoDesk().nudge({ clearWait: true }));
      await until(() => indexRows(be).length === 1, "the shot reaches the backend", 15000);
      await until(() => page.evaluate(() => globalThis.__matTest.photoDesk().model().photos.every((p) => p.state === "in")), "the phone calls it in", 10000);
      assert.equal(indexRows(be)[0][2], "Mika");
      const other = await newPhone();
      await ready(other, be, "Aron");
      await openDesk(other);
      await until(() => other.evaluate(() => [...document.querySelectorAll('#photoDesk .pd-fr[data-n="2"] .pd-who:not(.no)')].map((s) => s.textContent).join() === "MI"), "the other phone shows Mika's seal lit");
      await until(() => other.evaluate(() => !!document.querySelector('#photoDesk .pd-fr[data-n="2"] .pd-pic img')), "its thumb draws", 10000);
    },
  },
  // iPhone audit, Dec 12: a phone that never had the frames, opened with no
  // signal, said "Getting the frames." for ever, and up to a minute after
  // the signal came back.
  {
    name: "audit 1212: never had the frames and no signal: it says so; signal back with Photos open, the frames draw at once",
    timeout: 50000,
    async run({ page }) {
      const be = deskBackend();
      // The index never reached this phone (a fresh Home Screen app): every ask for it gets no answer.
      const handle = be.handle;
      let block = true;
      be.handle = (body) => (block && body && body.action === "photos" ? Promise.reject(new Error("network")) : handle(body));
      await ready(page, be);
      assert.equal(await page.evaluate(() => globalThis.__matTest.photoDesk().available()), false, "no frames on this phone");
      be.failWith = "network";
      await page.context().setOffline(true);
      await page.evaluate(() => globalThis.__matTest.openPhotoDesk(null));
      await atRest(page, "#photoDesk");
      await until(async () => (await text(page, "#photoDesk .pd-empty")) === "No signal. The frames load when you’re back online.", "it says the frames need signal");
      block = false;
      be.failWith = null;
      await page.context().setOffline(false);
      await until(() => page.evaluate(() => !!document.querySelector("#photoDesk .pd-roll")), "the frames draw at once, not at the next minute", 8000);
    },
  },
  // iPhone audit, Dec 12: a shot added just as the signal dropped said
  // "Upload failed ... Retry" for seconds, the phone still calling itself
  // online, before "Waiting for signal.".
  {
    name: "audit 1212: a shot added as the signal drops (the phone still says online) says Waiting for the trip sheet at once, never Upload failed",
    timeout: 50000,
    async run({ page }) {
      const be = deskBackend();
      await ready(page, be);
      await openDesk(page);
      const handle = be.handle;
      let tries = 0;
      be.handle = (body) => {
        if (body && body.action === "addPhoto") tries++;
        return handle(body);
      };
      // No answer from anywhere, but no offline event: the phone has not noticed yet.
      be.failWith = "network";
      await choose(page, "#photoDesk .pd-now .pd-lib");
      await until(() => tries >= 1, "the shot's try goes and gets no answer", 10000);
      const seen = [];
      for (let i = 0; i < 25; i++) {
        seen.push(await page.evaluate(() => { const st = document.querySelector("#photoDesk .pd-now .pd-st"); return st ? st.textContent : ""; }));
        await page.waitForTimeout(150);
      }
      assert.ok(!seen.some((t) => /Upload failed/.test(t)), "never Upload failed: " + JSON.stringify([...new Set(seen)]));
      assert.ok(/Waiting for the trip sheet\.Safe on this phone\./.test(seen[seen.length - 1]), "Waiting for the trip sheet: " + JSON.stringify([...new Set(seen)]));
      assert.equal(await page.locator("#photoDesk .pd-now .pd-try").count(), 0, "no Retry while there is no signal");
    },
  },
  // Hotfix, Dec 12: Mo on Wi-Fi added a shot and it said "Waiting for signal."
  // and never went: the phone was downloading ticket pictures, and the pump
  // waited behind them (and every queued shot was called no signal).
  {
    name: "on Wi-Fi a shot goes up beside ticket pictures still downloading, and never says Waiting for signal",
    timeout: 60000,
    async run({ page }) {
      const be = deskBackend();
      // A ticket picture on the trip, whose download never answers (a slow line).
      const t = { id: "tkpd00000001", stop: "planstop1202", who: "", seat: "", page: 1, mime: "image/png", w: 60, h: 60, data: pngBytes(60, 60, 5).toString("base64") };
      const made = await be.fake({ key: "test-key", actor: "Mika", action: "addTicket", args: { ticket: t } });
      assert.equal(made.ok, true, made.message);
      const handle = be.handle;
      const downloads = [];
      be.handle = (body) => {
        if (body && body.action === "ticket") {
          downloads.push(body.args && body.args.id);
          return new Promise(() => {});
        }
        return handle(body);
      };
      await ready(page, be);
      await until(() => downloads.length >= 1, "the ticket picture is being downloaded");
      await openDesk(page);
      await choose(page, "#photoDesk .pd-now .pd-lib");
      await until(() => page.evaluate(() => globalThis.__matTest.photoDesk().model().photos.length === 1), "the shot is on the phone");
      const words = () => page.evaluate(() => document.querySelector("#photoDesk .pd-now .pd-st").textContent);
      assert.equal(sent(be, "addPhoto").length, 0, "it waits a little for the download first");
      assert.equal(await words(), "Waiting to uploadSafe on this phone.", "online: waiting its turn, not for signal");
      // The download still hangs (its 30-second limit is never reached here); the shot goes anyway.
      // Phone time moves a second per look, with real time between looks so the
      // pump's own awaits finish and it sets its next timer. A fixed burst of
      // fast-forwards could outrun the pump and leave its last timer unfired
      // (gate 0d5061d: failed once, passed on the second try).
      let skipped = 0;
      await until(async () => {
        if (sent(be, "addPhoto").length >= 1) return true;
        if (skipped < 40000) {
          await page.clock.fastForward(1000);
          skipped += 1000;
        }
        return false;
      }, "the shot is sent beside the download (within 40 s of phone time)", 20000);
      assert.equal(sent(be, "addPhoto").length, 1, "one shot sent");
      assert.ok(skipped >= 14000, "held about 15 s behind the download first, not sent at once: " + skipped);
      await until(() => indexRows(be).length === 1, "the shot reaches the backend", 10000);
      await until(() => page.evaluate(() => globalThis.__matTest.photoDesk().model().photos.every((p) => p.state === "in")), "the phone calls it in", 10000);
      assert.deepEqual(downloads, [t.id], "the one download was still hanging all along");
    },
  },
  {
    name: "a hanging upload never holds up money: an expense lands while addPhoto hangs",
    timeout: 45000,
    async run({ page }) {
      const be = deskBackend();
      let release;
      const held = new Promise((r) => (release = r));
      be.fake.photoGate = () => held;
      await ready(page, be);
      await openDesk(page);
      await choose(page, "#photoDesk .pd-now .pd-lib");
      await until(() => sent(be, "addPhoto").length === 1, "the upload is on its way");
      await page.evaluate(() => globalThis.__matTest.store.addExpense({ day: "pre", title: "Onigiri", amount: 450, currency: "JPY", paidBy: "Mika", split: ["Mika", "Aron", "Tess"], splitMode: "equal", splitVals: [], note: "", kind: "" }));
      await until(() => be.fake.tables.Expenses.some((e) => e.title === "Onigiri"), "the expense lands", 10000);
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      assert.equal(indexRows(be).length, 0, "the photo is still hanging");
      release();
      await until(() => indexRows(be).length === 1, "the photo lands after", 10000);
    },
  },
  {
    name: "the shared link: no Photos key (You stays in the bar), no photo database, and the backend refuses addPhoto",
    async run({ page }) {
      const be = deskBackend();
      await open(page, { backend: be, tab: "days" });
      await page.clock.resume();
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(await page.evaluate(() => globalThis.__matTest.photoDesk()), null);
      assert.equal(await page.evaluate(() => document.getElementById("photosBtn").hidden), true);
      assert.equal(await page.evaluate(() => document.getElementById("youBtn").getClientRects().length > 0), true, "You is in the bar");
      const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
      assert.ok(!dbs.includes("mat-photos"), JSON.stringify(dbs));
      const r = await page.evaluate(() => globalThis.MAT_FAKE_API({ key: "test-key", actor: "Mika", action: "addPhoto", args: { photo: { id: "sharedtry01", frame: 1, w: 10, h: 10, data: "/9j/AAAA", thumb: "/9j/AAAA" } } }));
      assert.equal(r.ok, false);
      assert.equal(indexRows(be).length, 0);
    },
  },
  {
    name: "a look-only link: no desk, no Photos key, no photo database, the hook does nothing, and the backend refuses addPhoto and photoMark",
    async run({ page }) {
      const be = deskBackend();
      await open(page, { backend: be, viewer: "Nana", tab: "days" });
      await page.clock.resume();
      await until(() => page.evaluate(() => globalThis.__matTest.store.state.status === "ready" && globalThis.__matTest.store.state.viewer === true), "the look-only trip opens", 10000);
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(await page.evaluate(() => globalThis.__matTest.photoDesk()), null);
      assert.equal(await page.evaluate(() => { const r = document.getElementById("photosBtn"); return r.hidden && !r.getClientRects().length && !document.getElementById("nav").classList.contains("has-photos"); }), true);
      await page.evaluate(() => globalThis.__matTest.openPhotoDesk(null, { frame: 2 }));
      assert.equal(await page.evaluate(() => document.getElementById("photoDesk").classList.contains("is-open")), false);
      const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
      assert.ok(!dbs.includes("mat-photos"), JSON.stringify(dbs));
      assert.equal(sent(be, "photos").length, 0, "never asks for the index");
      const key = viewerKey(be, "Nana");
      const r = await page.evaluate((k) => globalThis.MAT_FAKE_API({ key: k, action: "addPhoto", args: { photo: { id: "viewertry01", frame: 1, w: 10, h: 10, data: "/9j/AAAA", thumb: "/9j/AAAA" } } }), key);
      assert.equal(r.ok, false);
      assert.equal(r.message, "This is a look-only link. It can’t change anything.");
      const m = await page.evaluate((k) => globalThis.MAT_FAKE_API({ key: k, action: "photoMark", args: { frame: 1, id: "", kind: "star" } }), key);
      assert.equal(m.ok, false);
      assert.equal(indexRows(be).length, 0);
      assert.equal(pickRows(be).length, 0);
    },
  },
  {
    name: "on its own the desk sends one photos request at most, and only while nothing is up: one after the 10-second mark, none when the register was opened at second 5",
    async run({ page, newPhone }) {
      const be = deskBackend();
      await ready(page, be);
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.deepEqual(be.requests.filter((r) => /photo/i.test(r.action)).map((r) => r.action), [], "nothing before the 10-second mark");
      await page.clock.fastForward(11000);
      await until(() => sent(be, "photos").length === 1, "one quiet ask after 10 seconds");
      await page.clock.fastForward(60000);
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.deepEqual(be.requests.filter((r) => /photo/i.test(r.action)).map((r) => r.action), ["photos"], "one, and nothing else");
      // Another phone of a person who never asked: the register up at second 5 holds the ask, and it is not tried again.
      const be2 = deskBackend();
      const p2 = await newPhone();
      await ready(p2, be2, "Aron");
      await p2.evaluate(() => globalThis.__matTest.store.idle());
      await p2.clock.fastForward(5000);
      await p2.evaluate(() => globalThis.__matTest.register.open("2037-12-12"));
      await p2.clock.fastForward(60000);
      await p2.evaluate(() => globalThis.__matTest.store.idle());
      assert.deepEqual(be2.requests.filter((r) => /photo/i.test(r.action)).map((r) => r.action), [], "none while the register is up");
    },
  },
  {
    name: "the switch off: load says so, so no Photos key, Settings in the bar and the seal in the corner as ever; the hook opened by hand says the frames aren't in",
    async run({ page }) {
      const be = deskBackend({ off: true });
      await ready(page, be);
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(sent(be, "photos").length, 0, "nothing asked before it is opened");
      assert.equal(await page.evaluate(() => globalThis.__matTest.store.state.trip.photoDesk), "off", "load says off");
      assert.equal(await page.evaluate(() => document.getElementById("photosBtn").hidden), true, "no Photos key");
      assert.equal(await page.evaluate(() => document.getElementById("youBtn").getClientRects().length > 0), true, "You is in the bar");
      assert.equal(await page.evaluate(() => { const s = document.getElementById("sealDays"); return !!s && s.getClientRects().length > 0 && s.textContent.endsWith("Settings"); }), true, "the Settings seal does not depend on the desk");
      await page.evaluate(() => globalThis.__matTest.openPhotoDesk(null));
      await atRest(page, "#photoDesk");
      await until(() => sent(be, "photos").length === 1, "opening asks once");
      await until(async () => (await text(page, "#photoDesk .pd-empty")) === "The frames aren’t in yet.", "it says the frames aren't in");
      assert.equal(await page.evaluate(() => globalThis.__matTest.photoDesk().reachable()), false);
      assert.equal(await page.evaluate(() => document.getElementById("photosBtn").hidden), true);
      assert.equal(await page.evaluate(() => document.getElementById("youBtn").getClientRects().length > 0), true, "You is still in the bar");
    },
  },
  {
    name: "your own shot can be deleted (asked first); another's has no Delete and the backend refuses it",
    timeout: 45000,
    async run({ page }) {
      const be = deskBackend();
      assert.equal((await addAs(be, "Aron", 3)).ok, true);
      const mine = await addAs(be, "Mika", 3);
      await ready(page, be);
      await openDesk(page);
      await openFrame(page, 3);
      assert.equal(await page.evaluate(() => document.querySelectorAll("#photoDesk .pd-fp .pd-sq").length), 2);
      // Yours first.
      const first = await page.evaluate(() => document.querySelector("#photoDesk .pd-fp .pd-sq").dataset.id);
      assert.equal(first, mine.data.photo.id);
      await openShot(page, first);
      assert.match(await text(page, "#photoDesk .pd-lk-who"), /^You/);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-lk-keys button")].filter((b) => !b.hidden).map((b) => b.textContent)), ["☆ Star", "Add to dump", "Save photo", "Delete"]);
      await page.click("#photoDesk .pd-del");
      assert.equal(await text(page, "#photoDesk .pd-lk-ask span"), "Delete this photo for everyone?");
      await page.click("#photoDesk .pd-no");
      assert.equal(await page.evaluate(() => document.querySelector("#photoDesk .pd-lk-ask").hidden), true, "Cancel keeps it");
      await page.click("#photoDesk .pd-del");
      await page.click("#photoDesk .pd-yes");
      await until(() => indexRows(be).some((r) => r[0] === mine.data.photo.id && r[10] === "yes"), "the backend marks it removed");
      await until(() => page.evaluate(() => document.querySelectorAll("#photoDesk .pd-fp .pd-sq").length === 1), "one shot left");
      const aronsId = indexRows(be).find((r) => r[2] === "Aron")[0];
      await openShot(page, aronsId);
      assert.equal(await page.evaluate(() => document.querySelector("#photoDesk .pd-del").hidden), true);
      const r = await be.fake({ key: ownKey(be, "Mika"), action: "removePhoto", args: { id: aronsId } });
      assert.equal(r.ok, false);
    },
  },
  {
    name: "a frame with 3 of yours offers no fourth; a refusal is shown with Retry and Delete, and both work",
    timeout: 45000,
    async run({ page }) {
      const be = deskBackend();
      for (let i = 0; i < 3; i++) assert.equal((await addAs(be, "Mika", 1)).ok, true);
      assert.equal((await addAs(be, "Mika", 2)).ok, true);
      assert.equal((await addAs(be, "Mika", 2)).ok, true);
      await ready(page, be);
      await openDesk(page);
      await openFrame(page, 1);
      assert.equal(await page.evaluate(() => !!document.querySelector("#photoDesk .pd-fp .pd-take")), false, "no fourth offered");
      assert.equal(await text(page, "#photoDesk .pd-fp-s"), "You have 3 on this frame. Delete one to add another.");
      await page.click("#photoDesk .pd-fp .pd-back");
      // Frame 2 has room for one more here, but this person's other phone fills it first.
      assert.match(await text(page, "#photoDesk .pd-now-s"), /^You added 2\. You can add 1 more\.$/);
      assert.equal((await addAs(be, "Mika", 2)).ok, true);
      await choose(page, "#photoDesk .pd-now .pd-lib");
      await until(async () => /Not added: /.test(await page.evaluate(() => document.querySelector("#photoDesk .pd-now").textContent)), "the refusal is shown", 10000);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-now .pd-st-keys button")].map((b) => b.textContent)), ["Retry", "Delete"]);
      const tries = sent(be, "addPhoto").length;
      await page.click("#photoDesk .pd-now .pd-try");
      await until(() => sent(be, "addPhoto").length === tries + 1, "Retry sends it again", 10000);
      await until(async () => /Not added: /.test(await page.evaluate(() => document.querySelector("#photoDesk .pd-now").textContent)), "refused again (still full)", 10000);
      // Delete asks first (the only copy: it never landed); Cancel keeps it.
      const kept = () => page.evaluate(() => globalThis.__matTest.photoDesk().model().photos.filter((p) => p.state === "refused").length);
      await page.click("#photoDesk .pd-now .pd-rm");
      assert.equal(await text(page, "#photoDesk .pd-now .pd-st-q"), "Delete this photo?");
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-now .pd-st-keys button")].map((b) => b.textContent)), ["Delete", "Cancel"]);
      assert.equal(await page.evaluate(() => document.activeElement.classList.contains("pd-rm-no")), true, "focus on Cancel");
      assert.equal(await kept(), 1, "nothing deleted by the first tap");
      await page.click("#photoDesk .pd-now .pd-rm-no");
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-now .pd-st-keys button")].map((b) => b.textContent)), ["Retry", "Delete"]);
      assert.equal(await kept(), 1, "Cancel keeps it");
      await page.click("#photoDesk .pd-now .pd-rm");
      await page.click("#photoDesk .pd-now .pd-rm-yes");
      await until(async () => !/Not added: /.test(await page.evaluate(() => document.querySelector("#photoDesk .pd-now").textContent)), "the refused shot is taken off the phone");
      assert.equal(await page.evaluate(() => globalThis.__matTest.photoDesk().model().photos.filter((p) => p.state !== "in").length), 0);
    },
  },
  ...[393, 320].map((width) => ({
    name: "no sideways scroll at " + width + " px with a full day, a 130-letter line and three seals; every key 44 px high" + (width === 320 ? "; the Now keys stacked" : ""),
    viewport: { width, height: 760 },
    timeout: 45000,
    async run({ page }) {
      const be = deskBackend();
      const long = "Something that makes a long line of words wrap on a narrow phone, twice over, and then a little more to be sure of it all";
      assert.ok(long.length >= 120);
      be.fake.sheets.books[be.fake.photoBooks()[0]].tabs.Frames.push([6, "2037-12-12", "", long + " again", "13:00", "15:00", "", "", "a tip that is also not short at all"]);
      for (const who of ["Mika", "Aron", "Tess"]) for (let i = 0; i < 2; i++) assert.equal((await addAs(be, who, 1)).ok, true);
      await ready(page, be);
      await openDesk(page, { frame: 6 });
      assert.equal(await page.evaluate(() => document.querySelectorAll('#photoDesk .pd-fr[data-n="1"] .pd-who:not(.no)').length), 3);
      assert.deepEqual(await fits(page), { doc: true, scroll: true, prints: true, wide: [], low: [] });
      const keys = await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-now .pd-keys button")].map((b) => Math.round(b.getBoundingClientRect().top)));
      if (width === 320) assert.ok(keys[1] > keys[0], "stacked: " + keys);
      else assert.equal(keys[1], keys[0], "side by side");
      await openFrame(page, 1);
      const fp = await page.evaluate(() => { const n = document.querySelector("#photoDesk .pd-fp"); return n.scrollWidth <= n.clientWidth && [...n.querySelectorAll("*")].every((e) => e.getBoundingClientRect().right <= innerWidth + 0.5); });
      assert.equal(fp, true, "the frame page fits");
    },
  })),
  {
    name: "pictures of the sheet, a frame page and the dump at 390 px (saved only with MAT_PD_SHOTS)",
    viewport: { width: 390, height: 844 },
    timeout: 60000,
    async run({ page }) {
      const dir = process.env.MAT_PD_SHOTS;
      const frames = [
        [1, "2037-12-10", "", "A drink from a machine"], [2, "2037-12-10", "", "The first dinner"], [3, "2037-12-10", "", "A paper lantern"], [4, "2037-12-10", "yes", "The same face, every day"],
        [5, "2037-12-11", "", "The mountain from the train"], [6, "2037-12-11", "", "A blue sign you cannot read"], [7, "2037-12-11", "", "A wooden door"], [8, "2037-12-11", "yes", "The same face, every day"],
        [9, "2037-12-12", "", "Looking straight up. From the middle of the grove, no people in it.", "09:00", "11:30", "", "", "before the tour groups"], [10, "2037-12-12", "", "A gate with nobody in it", "11:00", "12:30"],
        [11, "2037-12-12", "", "The street after dark", "17:00", "19:00", "", "", "when the lamps come on"], [12, "2037-12-12", "yes", "The same face, every day"],
      ];
      for (let d = 13; d <= 18; d++) for (let k = 0; k < 4; k++) frames.push([13 + (d - 13) * 4 + k, "2037-12-" + d, k === 3 ? "yes" : "", k === 3 ? "The same face, every day" : ["The first bowl of the day", "Three glasses raised", "The city from above"][k]]);
      const be = deskBackend({ frames }, at("16:40"));
      await ready(page, be, "Mika", at("16:40"));
      const tones = [["#c8402a", "#f2d0a0"], ["#2e5e3a", "#9cc07a"], ["#1f3b6e", "#e8e2d0"], ["#6a4a2a", "#d9b08c"], ["#3a3f4a", "#c9cfd8"], ["#7a2a2a", "#e0a040"]];
      const pics = [];
      for (const t of tones) pics.push(await jpegB64(page, t, 640, 480));
      const plan = [[1, "Aron"], [2, "Tess"], [3, "Mika"], [4, "Mika"], [5, "Aron"], [6, "Tess"], [7, "Aron"], [8, "Tess"], [9, "Aron"], [9, "Mika"], [9, "Tess"], [10, "Aron"]];
      const ids = [];
      for (let i = 0; i < plan.length; i++) ids.push((await addAs(be, plan[i][1], plan[i][0], pics[i % pics.length])).data.photo.id);
      await markAs(be, "Mika", 9, ids[8], "star");
      await markAs(be, "Tess", 9, ids[8], "star");
      for (const i of [0, 1, 2]) await markAs(be, "Mika", plan[i][0], ids[i], "pick");
      await openDesk(page);
      // The whole panel at full length: the phone made tall for the picture (every thumb then in sight).
      const tall = async (sel) => {
        const h = Math.round(Math.min(4000, Math.max(844, await page.evaluate((q) => { const n = document.querySelector(q); return Math.max(...[...n.children].map((c) => c.getBoundingClientRect().bottom)) + n.scrollTop + 40; }, sel))));
        await page.setViewportSize({ width: 390, height: h });
        await page.evaluate((px) => document.querySelector(".phone").style.setProperty("height", px + "px", "important"), h);
        await until(() => page.evaluate((q) => [...document.querySelector(q).querySelectorAll("[data-lead]")].every((c) => { const im = c.querySelector("img"); return im && im.complete && im.naturalWidth > 0; }), sel), "the thumbs draw in " + sel, 15000);
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        await page.waitForTimeout(300);
      };
      await tall("#pdScroll");
      assert.equal(await text(page, "#photoDesk .pd-now .pd-band span:last-child"), "FRAME 11 OF 36");
      if (dir) fs.mkdirSync(dir, { recursive: true });
      if (dir) await page.screenshot({ path: path.join(dir, "built-1b-sheet.png") });
      await page.evaluate(() => document.querySelector('#photoDesk .pd-c[data-n="9"]').click());
      await tall("#photoDesk .pd-fp");
      if (dir) await page.screenshot({ path: path.join(dir, "built-1b-frame.png") });
      await page.keyboard.press("Escape");
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => document.querySelector(".phone").style.removeProperty("height"));
      await page.evaluate(() => { const sc = document.getElementById("pdScroll"); sc.scrollTop += document.querySelector("#photoDesk .pd-dump").getBoundingClientRect().top - sc.getBoundingClientRect().top - 8; });
      // The prints row at its end: the last empty slides and slide 20, the daily grid.
      await page.evaluate(() => { const r = document.querySelector("#photoDesk .pd-prints"); r.style.scrollSnapType = "none"; r.scrollLeft = r.scrollWidth; });
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-pr")].slice(-3).map((p) => (p.querySelector("u") || p.querySelector(".pd-none b")).textContent)), ["18", "19", "20 毎日"]);
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await page.waitForTimeout(400);
      if (dir) await page.screenshot({ path: path.join(dir, "built-1b-dump.png") });
    },
  },
];
