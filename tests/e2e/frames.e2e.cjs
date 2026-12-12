/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Each photo frame on the card where it happens, and the one prompt slip at
// an open (frame-on-cards brief): the line on the Days stop row and under the
// ticket taken out (ride card and stub), from 30 minutes before its window to
// its close; a tap opens Photos on that frame. The slip at the top of Days at
// an open inside a window: never mid-use, never on another tab, never over a
// sheet, never at a ticket gate, never in a quiet row, never a fourth in a
// day, never on a look-only or shared link; Not now holds that frame for the
// day. A phone that never opened Photos asks once, quietly, 10 seconds after
// the start. Every frame, train, ticket and quiet row is made up (2037).
//
// MAT_FC_SHOTS=<folder>: the line, the slip and the ride card's line are
// also saved there as 390-wide pictures (for Mo, brief 7).

const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { WITH_PLAN, makeBackend, open, until, atRest, advance, ownKey, text } = require("./helpers.cjs");
const { pngBytes } = require("./pictures.cjs");

const D = "2037-12-12";
const at = (hhmm) => Date.parse(D + "T" + hhmm + ":00+09:00");
const MIN = 60000;
const LUNCH = "planstop1202"; // 12:30, a plain stop
const SKY = "planstop1203"; // 14:00, a ticket when the case adds one
const RIDE = "planride0101"; // 15:00, a ride with a picture
const RIDE_LINE = "board=はやて 503 川辺; en=Hayate 503 for Kawabe; kind=shinkansen; from=港 Minato; to=川辺 Kawabe; arr=15:45; track=12; car=7; seats=4A Mika, 4B Aron";

// [n, date, daily, line, from, to, stop, cue, tip], as typed into the Frames tab.
const F2 = [2, D, "", "The first bowl, from above. Before anyone touches it.", "12:00", "13:30", LUNCH, "", "before anyone touches it"];
const F4 = [4, D, "yes", "The same face, every day", "13:00", "19:00", "", "", "same order, same straight face"];
const F6 = [6, D, "", "The nose of the train coming in", "14:30", "15:10", RIDE, "", ""];
const F7 = [7, D, "", "The view from the top", "13:30", "14:30", SKY, "", ""];
const ALL = [F2, F4, F6, F7];

function seed(door = false) {
  const s = JSON.parse(JSON.stringify(WITH_PLAN));
  // Arrival night on Dec 13 (the door slip's own fixture, tests/e2e/door.e2e.cjs): a code to get in.
  if (door) Object.assign(s.stays.find((x) => x.id === "planstay0002"), { nameJp: "ニセコロッジ", addressJp: "北海道虻田郡ニセコ町1-1", selfCheckin: true, entry: "4271 #\nKey box left of the door." });
  s.stops.push({ id: RIDE, date: D, time: "15:00", title: "Train to Kawabe", ride: RIDE_LINE });
  return s;
}
let n = 0;
// A day stamp for Dec 12 (and the issue stamp, held), when a case wants the stamp at the same open.
const STAMP_DEFS = [
  { id: "sfr12", date: D, name_ja: "試", name_en: "Testville", place: "Place", motif: "lantern", ink: "ai", shape: "round" },
];
async function backend({ nowMs, frames = ALL, quiet = [], ticket = false, stamp = false, door = false } = {}) {
  const be = makeBackend({ ...seed(door), photoDesk: { frames, quiet } }, { now: nowMs });
  if (stamp) for (const d of STAMP_DEFS) be.fake.tables.StampDefs.push({ ...d });
  const add = async (stop) => {
    const t = { id: "tkfr" + String(++n).padStart(8, "0"), stop, who: "", seat: "", page: 1, mime: "image/png", w: 60, h: 60, data: pngBytes(60, 60, 5).toString("base64") };
    const r = await be.fake({ key: "test-key", actor: "Mika", action: "addTicket", args: { ticket: t } });
    assert.equal(r.ok, true, r.message);
  };
  await add(RIDE);
  if (ticket) await add(SKY);
  be.pictures = ticket ? 2 : 1;
  return be;
}
// A shot of `who` on `frame`, straight into the backend (another phone's, or this person's from before).
const jpg = (bytes) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(bytes - 4, 9)]).toString("base64");
async function shotOn(be, who, frame) {
  for (const k of Object.keys(be.fake.cache)) if (k.startsWith("photo_m_")) delete be.fake.cache[k];
  const photo = { id: "frshot" + String(++n).padStart(6, "0"), frame, w: 1080, h: 810, data: jpg(3000), thumb: jpg(400) };
  const r = await be.fake({ key: ownKey(be, who), action: "addPhoto", args: { photo } });
  assert.equal(r.ok, true, r.message);
}

async function phone(page, be, { nowMs, tab = "days", storage = {}, own = "Mika", viewer = null } = {}) {
  await open(page, { backend: be, own: viewer ? null : own, viewer, tab, nowMs, storage, pop: true });
  await page.clock.resume();
  await started(page);
}
const started = (page) => until(() => page.evaluate(() => !!globalThis.__matTest && globalThis.__matTest.started === true), "the start's open has run", 10000);
const sent = (be, action) => be.requests.filter((r) => r.action === action);
// The quiet ask, 10 seconds after the start: its answer is in.
// The ticket pictures are fetched first (money, ticks and tickets go before any photo request): the
// clock is moved on only once they are on the phone, as on a real phone 10 seconds after the start.
async function asked(page, be, k = 1) {
  await until(() => sent(be, "ticket").length >= be.pictures, "the ticket pictures are asked for");
  await until(() => page.evaluate(() => { const m = globalThis.__matTest.ready.model(); return !!m && m.kind === "ready"; }), "every ticket picture is on the phone", 10000);
  await page.evaluate(() => globalThis.__matTest.store.idle());
  await advance(page, be, 11000);
  try {
    await until(() => sent(be, "photos").length === k, "the quiet ask has gone (" + k + ")");
  } catch (e) {
    const dbg = await page.evaluate(() => ({ open: [...document.querySelectorAll(".is-open")].map((x) => x.id || x.className), phone: document.getElementById("phone").className, busy: globalThis.__matTest.store.busy(), out: globalThis.__matTest.store.outbox(), desk: !!globalThis.__matTest.photoDesk(), tab: [...document.querySelectorAll("#nav .is-active")].map((b) => b.dataset.tab) }));
    throw new Error(e.message + " DEBUG " + JSON.stringify(dbg) + " " + JSON.stringify(be.requests.map((r) => r.action)));
  }
}
const slipUp = (page) => page.evaluate(() => { const s = document.querySelector("#vDays .fr-slip"); return !!s && !s.hidden && s.getClientRects().length > 0; });
const band = (page) => page.evaluate(() => [...document.querySelectorAll("#vDays .fr-slip .fr-band span")].map((s) => s.textContent));
const lineOf = (page, id) => text(page, '#rail .r[data-id="' + id + '"] .r-fr');
const setHidden = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);
const awayFor = async (page, be, ms) => {
  await setHidden(page, true);
  await advance(page, be, ms);
  await setHidden(page, false);
};
const deskOpen = (page) => atRest(page, "#photoDesk");
const nowHead = (page) => text(page, "#photoDesk .pd-now-h");
// Nothing comes for a while: two Days ticks pass.
const twoTicks = (page, be) => advance(page, be, 31000);
// Opens a stop's row and takes its ticket out.
async function showTicket(page, id) {
  const row = page.locator('#rail .pg[data-date="' + D + '"] .r[data-id="' + id + '"]');
  await row.waitFor({ state: "attached" });
  if (!await row.evaluate((r) => r.classList.contains("is-open"))) await row.locator(".r-b").dispatchEvent("click");
  await row.locator(".r-tk").dispatchEvent("click");
  await page.locator("#tix .ov").waitFor();
}
async function shot(page, name) {
  const dir = process.env.MAT_FC_SHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, name) });
}

module.exports = [
  {
    name: "a phone that never opened Photos: one quiet ask 10 s after the start, then the line on its stop and the slip; a second open within 3 hours asks nothing",
    async run({ page }) {
      const be = await backend({ nowMs: at("13:20") });
      await phone(page, be, { nowMs: at("13:20") });
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(sent(be, "photos").length, 0, "nothing before the 10-second mark");
      assert.equal(await page.locator("#rail .r-fr").count(), 0);
      await asked(page, be);
      await until(async () => (await lineOf(page, LUNCH)) === "写真Frame 02 · The first bowl, from above · until 13:30", "the line on the lunch stop");
      assert.equal(await page.locator('#rail .r[data-id="' + LUNCH + '"] .r-fr').getAttribute("aria-label"), "Frame 02. The first bowl, from above. until 13:30. Open Photos.");
      await until(() => slipUp(page), "the slip comes up once the frames are in, nothing touched");
      assert.deepEqual(await band(page), ["FRAME 02 OF 4", "UNTIL 13:30"]);
      assert.equal(await text(page, "#vDays .fr-slip .fr-h"), "The first bowl, from above");
      assert.equal(await text(page, "#vDays .fr-slip .fr-s"), "Before anyone touches it.");
      assert.deepEqual(await page.locator("#vDays .fr-slip button").allTextContents(), ["Add photo", "Not now"]);
      assert.equal(await page.locator("#vDays .fr-slip").getAttribute("aria-label"), "Photo frame 02");
      assert.equal(await page.evaluate(() => document.querySelector(".fr-slip").nextElementSibling === document.querySelector(".here-slip") && document.querySelector(".door-slip").nextElementSibling === document.querySelector(".fr-slip")), true, "after the door's place, before the rail");
      // Each on the stop it belongs to, from 30 minutes before its window: the tower's (13:30) is listed, the ride's (14:30) not yet.
      assert.equal(await page.locator('#rail .r[data-id="' + RIDE + '"] .r-fr').count(), 0);
      assert.equal(await lineOf(page, SKY), "写真Frame 07 · The view from the top · from 13:30");
      if (process.env.MAT_FC_SHOTS) await page.evaluate(() => (document.getElementById("vDays").scrollTop = 0));
      await shot(page, "built-cards-slip.png");
      await page.locator('#rail .r[data-id="' + LUNCH + '"] .r-fr').scrollIntoViewIfNeeded();
      await shot(page, "built-cards-line.png");
      // A tap on the line: Photos on that frame; Close gives focus back to the line.
      await page.locator('#rail .r[data-id="' + LUNCH + '"] .r-fr').click();
      await deskOpen(page);
      assert.equal(await nowHead(page), "The first bowl, from above");
      await page.click("#pdDone");
      await atRest(page, "#photoDesk", { open: false });
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains("r-fr") && document.activeElement.dataset.frame), "2");
      // A reload within 3 hours: the kept frames draw the line and the slip at the start; no quiet ask.
      const before = sent(be, "photos").length; // the first, and the panel's own while it was open
      await page.reload();
      await started(page);
      await until(() => slipUp(page), "the slip at the start, from the kept frames");
      assert.equal(await lineOf(page, LUNCH), "写真Frame 02 · The first bowl, from above · until 13:30");
      await advance(page, be, 11000);
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(sent(be, "photos").length, before, "no quiet ask within 3 hours");
    },
  },
  {
    name: "a shot of mine: its line reads added and is dim; the next open frame (a daily one) has the slip; Add photo opens Photos on it; a shot landing takes the slip away",
    async run({ page }) {
      const be = await backend({ nowMs: at("13:20") });
      await shotOn(be, "Mika", 2);
      await phone(page, be, { nowMs: at("13:20") });
      await asked(page, be);
      await until(async () => (await lineOf(page, LUNCH)) === "写真Frame 02 · The first bowl, from above · added", "the line says added");
      // Lunch has passed (its row dim): the added line is as dim as the row.
      assert.equal(await page.locator('#rail .r[data-id="' + LUNCH + '"] .r-fr').evaluate((b) => b.classList.contains("is-done") && Number(getComputedStyle(b).opacity) < 1), true);
      await until(() => slipUp(page), "the daily frame's slip");
      assert.deepEqual(await band(page), ["FRAME 04 OF 4", "UNTIL 19:00"]);
      assert.equal(await text(page, "#vDays .fr-slip .fr-h"), "毎日The same face, every day");
      assert.equal(await text(page, "#vDays .fr-slip .fr-s"), "Same order, same straight face.");
      await page.click("#vDays .fr-slip .fr-add");
      await deskOpen(page);
      assert.match(await nowHead(page), /The same face, every day$/);
      await page.click("#pdDone");
      await atRest(page, "#photoDesk", { open: false });
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains("fr-add")), true, "Close gives focus back to Add photo");
      assert.equal(await slipUp(page), true, "Add photo leaves the slip until a shot lands");
      await shotOn(be, "Mika", 4);
      await page.evaluate(() => globalThis.__matTest.photoDesk().refresh());
      await until(async () => !(await slipUp(page)), "the slip goes when my shot is on its frame");
    },
  },
  {
    name: "never mid-use: opened before the window, the clock moving into it brings no slip; 6 minutes away, it comes; the line moves from 'from' to 'until' on the tick",
    async run({ page }) {
      const be = await backend({ nowMs: at("11:50"), frames: [F2] });
      await phone(page, be, { nowMs: at("11:50") });
      await asked(page, be);
      await until(async () => (await lineOf(page, LUNCH)) === "写真Frame 02 · The first bowl, from above · from 12:00", "listed 30 minutes before, from 12:00");
      assert.equal(await slipUp(page), false);
      await advance(page, be, 11 * MIN);
      await twoTicks(page, be);
      await until(async () => (await lineOf(page, LUNCH)) === "写真Frame 02 · The first bowl, from above · until 13:30", "the tick moves the line on");
      assert.equal(await slipUp(page), false, "nothing comes up while the app is in use");
      await awayFor(page, be, 6 * MIN);
      await until(() => slipUp(page), "6 minutes away is an open: the slip");
      // The window closes: the slip is taken down on the tick, never swapped for another; the line goes.
      await advance(page, be, 90 * MIN);
      await twoTicks(page, be);
      await until(async () => !(await slipUp(page)), "the window closed: the slip goes");
      assert.equal(await page.locator("#rail .r-fr").count(), 0, "and the line");
    },
  },
  {
    name: "Not now puts it away for today, focus on the day counter; a reload inside the window does not bring it back; the line stays",
    async run({ page }) {
      const be = await backend({ nowMs: at("13:20"), frames: [F2] });
      await phone(page, be, { nowMs: at("13:20") });
      await asked(page, be);
      await until(() => slipUp(page), "the slip");
      await page.click("#vDays .fr-slip .fr-no");
      assert.equal(await slipUp(page), false);
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), "dayCount");
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("mat.frameNo"))), { date: D, ns: [2] });
      await page.reload();
      await started(page);
      await until(async () => (await lineOf(page, LUNCH)) === "写真Frame 02 · The first bowl, from above · until 13:30", "the line is still there");
      await awayFor(page, be, 6 * MIN);
      await twoTicks(page, be);
      assert.equal(await slipUp(page), false, "not that frame again today");
    },
  },
  {
    name: "quiet rows: a row covering now keeps the slip down at the open; the line on the card is still there",
    async run({ page }) {
      const be = await backend({ nowMs: at("13:20"), quiet: [[D, "13:00", "13:45", "invented"]] });
      await phone(page, be, { nowMs: at("13:20") });
      await asked(page, be);
      await until(async () => (await lineOf(page, LUNCH)) === "写真Frame 02 · The first bowl, from above · until 13:30", "the line");
      await twoTicks(page, be);
      assert.equal(await slipUp(page), false);
    },
  },
  {
    name: "three slips seen today: a fourth frame's window raises none",
    async run({ page }) {
      const be = await backend({ nowMs: at("13:20") });
      await phone(page, be, { nowMs: at("13:20"), storage: { "mat.frameSeen": JSON.stringify({ date: D, ns: [11, 12, 13] }) } });
      await asked(page, be);
      await until(async () => (await lineOf(page, LUNCH)) !== null, "the line");
      await twoTicks(page, be);
      assert.equal(await slipUp(page), false);
    },
  },
  {
    name: "at a gate: the next ticket in 15 minutes, no slip; in 25, the slip; a frame on a ticket's stop never raises it, and its line is on the stub; a tap there opens Photos on it",
    async run({ page, newPhone }) {
      const be = await backend({ nowMs: at("13:45"), ticket: true });
      await phone(page, be, { nowMs: at("13:45") });
      await asked(page, be);
      await until(async () => (await lineOf(page, SKY)) === "写真Frame 07 · The view from the top · until 14:30", "the line on the ticket's stop");
      await twoTicks(page, be);
      assert.equal(await slipUp(page), false, "15 minutes before a ticket: no slip");
      const be2 = await backend({ nowMs: at("13:35"), ticket: true });
      const p2 = await newPhone();
      await phone(p2, be2, { nowMs: at("13:35") });
      await asked(p2, be2);
      await until(() => slipUp(p2), "25 minutes before: the slip");
      assert.deepEqual(await band(p2), ["FRAME 04 OF 4", "UNTIL 19:00"], "frame 07 is open but on the ticket's stop: the next one");
      await showTicket(p2, SKY);
      await until(async () => (await text(p2, "#tix .oa-fr .r-fr")) === "写真Frame 07 · The view from the top · until 14:30", "the line under the stub");
      await p2.click("#tix .oa-fr .r-fr");
      await deskOpen(p2);
      assert.equal(await p2.evaluate(() => document.getElementById("tix").hidden), true, "the stub is put away");
      assert.equal(await nowHead(p2), "The view from the top");
    },
  },
  {
    name: "the ride card taken out shows the line under the card, and moves with the clock in place; a tap closes the ticket and opens Photos on that frame",
    async run({ page }) {
      const be = await backend({ nowMs: at("14:05") });
      await phone(page, be, { nowMs: at("14:05") });
      await asked(page, be);
      await until(async () => (await lineOf(page, RIDE)) === "写真Frame 06 · The nose of the train coming in · from 14:30", "the line on the ride's row");
      await showTicket(page, RIDE);
      await page.locator("#tix .rd").waitFor();
      assert.equal(await text(page, "#tix .oa-fr .r-fr"), "写真Frame 06 · The nose of the train coming in · from 14:30");
      assert.equal(await page.evaluate(() => { const f = document.querySelector("#tix .oa-fr"); return !!f && f.previousElementSibling === document.querySelector("#tix .rd"); }), true, "under the card");
      await shot(page, "built-cards-ride.png");
      const face = await page.locator("#tix .rd").elementHandle();
      await advance(page, be, 26 * MIN);
      await advance(page, be, 16000);
      await until(async () => (await text(page, "#tix .oa-fr .r-fr")) === "写真Frame 06 · The nose of the train coming in · until 15:10", "the line moves on while the ticket is up");
      assert.equal(await face.evaluate((n) => n.isConnected), true, "the card itself is not drawn again");
      await page.click("#tix .oa-fr .r-fr");
      await deskOpen(page);
      assert.equal(await page.evaluate(() => document.getElementById("tix").hidden), true);
      assert.equal(await nowHead(page), "The nose of the train coming in");
    },
  },
  {
    name: "on Tickets at the open: no slip, and going to Days afterwards raises none",
    async run({ page }) {
      const be = await backend({ nowMs: at("11:50"), frames: [F2], ticket: true });
      await phone(page, be, { nowMs: at("11:50") });
      await asked(page, be);
      await page.click('#nav button[data-tab="tickets"]');
      await until(() => page.evaluate(() => document.getElementById("vTickets").classList.contains("is-active")), "Tickets shows");
      // Back after 12 minutes, inside frame 02's window, on Tickets: an open, but not on Days.
      await awayFor(page, be, 12 * MIN);
      assert.equal(await page.evaluate(() => document.getElementById("vTickets").classList.contains("is-active")), true, "still on Tickets");
      await page.click('#nav button[data-tab="days"]');
      await twoTicks(page, be);
      await until(async () => (await lineOf(page, LUNCH)) !== null, "the line is on Days");
      assert.equal(await slipUp(page), false);
    },
  },
  {
    name: "a sheet up at the open (the stop sheet): no slip, and none when it closes",
    async run({ page }) {
      const be = await backend({ nowMs: at("11:50"), frames: [F2] });
      await phone(page, be, { nowMs: at("11:50") });
      await asked(page, be);
      const row = page.locator('#rail .r[data-id="' + LUNCH + '"]');
      if (!await row.evaluate((r) => r.classList.contains("is-open"))) await row.locator(".r-b").click();
      await row.locator(".r-edit").click();
      await atRest(page, "#stop");
      await awayFor(page, be, 12 * MIN);
      assert.equal(await page.evaluate(() => document.getElementById("stop").classList.contains("is-open")), true, "the sheet is still up");
      assert.equal(await slipUp(page), false);
      await page.click("#stDone");
      await atRest(page, "#stop", { open: false });
      await twoTicks(page, be);
      assert.equal(await slipUp(page), false, "closing a sheet is not an open");
    },
  },
  {
    name: "a stamp due at the same open: the stamp comes up first, the slip only once it is put down",
    async run({ page }) {
      const F8 = [8, D, "", "A paper lantern, close", "10:30", "11:30", "", "", ""];
      const be = await backend({ nowMs: at("11:00"), frames: [F8], stamp: true });
      await phone(page, be, { nowMs: at("11:00") });
      await atRest(page, "#spop", { message: "the day's stamp comes up" });
      await asked(page, be);
      await twoTicks(page, be);
      assert.equal(await slipUp(page), false, "not while the stamp is up");
      await page.click("#spopLater");
      await atRest(page, "#spop", { open: false });
      await until(() => slipUp(page), "the slip once the stamp is put down");
      assert.deepEqual(await band(page), ["FRAME 08 OF 1", "UNTIL 11:30"]);
    },
  },
  {
    name: "a return after 30+ minutes on a new trip day inside a window: the punch plays first, the slip is neither shown nor counted under it, and comes once it is gone",
    async run({ page }) {
      const F9 = [9, D, "", "The first light on the street", "00:00", "02:00", "", "", ""];
      const late = Date.parse("2037-12-11T23:50:00+09:00");
      const be = await backend({ nowMs: late, frames: [F9] });
      await phone(page, be, { nowMs: late, storage: { "mat.punch": "2037-12-11" } });
      await asked(page, be);
      assert.equal(await slipUp(page), false, "Dec 11: no window open yet");
      // 00:21 on Dec 12: a new trip day and 31 minutes away.
      await awayFor(page, be, 31 * MIN);
      const seen = () => page.evaluate(() => localStorage.getItem("mat.frameSeen"));
      assert.equal(await slipUp(page), false, "nothing drawn while the punch is still to be looked at");
      assert.equal(await seen(), null, "and nothing counted");
      await until(() => page.evaluate(() => document.querySelectorAll(".pn").length === 1), "the punch plays");
      assert.equal(await slipUp(page), false, "no slip under the punch");
      assert.equal(await seen(), null, "not counted while the punch plays");
      await until(() => page.evaluate(() => document.querySelectorAll(".pn").length === 0), "the punch is gone", 10000);
      await until(() => slipUp(page), "the slip once the punch is over");
      assert.deepEqual(await band(page), ["FRAME 09 OF 1", "UNTIL 02:00"]);
      assert.deepEqual(JSON.parse(await seen()), { date: D, ns: [9] }, "counted once it showed");
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.punch")), D);
    },
  },
  {
    name: "the door slip showing (arrival night): no frame slip, at the start or on a return",
    async run({ page }) {
      const F9 = [9, "2037-12-13", "", "The first snow on the roof", "19:30", "21:30", "", "", ""];
      const night = Date.parse("2037-12-13T20:00:00+09:00");
      const be = await backend({ nowMs: night, frames: [F9], door: true });
      await phone(page, be, { nowMs: night });
      await until(() => page.evaluate(() => !!document.querySelector(".door-slip:not([hidden])")), "the door is drawn");
      await asked(page, be);
      await awayFor(page, be, 6 * MIN);
      await twoTicks(page, be);
      assert.equal(await slipUp(page), false);
      // We're in puts the door away: the next open has the frame.
      await page.click(".door-slip .door-in");
      await until(() => page.evaluate(() => !document.querySelector(".door-slip:not([hidden])")), "the door goes");
      await awayFor(page, be, 6 * MIN);
      await until(() => slipUp(page), "the slip once the door is put away");
    },
  },
  {
    name: "look-only link and the shared link: no line, no slip, no photos request",
    async run({ page, newPhone }) {
      const be = await backend({ nowMs: at("13:20") });
      await phone(page, be, { nowMs: at("13:20"), viewer: "Aron" });
      await advance(page, be, 11000);
      await twoTicks(page, be);
      assert.equal(await page.locator("#rail .r-fr").count(), 0);
      assert.equal(await slipUp(page), false);
      const p2 = await newPhone();
      await phone(p2, be, { nowMs: at("13:20"), own: null });
      await advance(p2, be, 11000);
      await twoTicks(p2, be);
      assert.equal(await p2.locator("#rail .r-fr").count(), 0);
      assert.equal(await slipUp(p2), false);
      assert.equal(sent(be, "photos").length, 0);
    },
  },
  {
    name: "offline from the kept frames: the line and the slip",
    async run({ page }) {
      const be = await backend({ nowMs: at("11:00"), frames: [F2] });
      await phone(page, be, { nowMs: at("11:00") });
      await asked(page, be);
      be.handle = async () => {
        throw new Error("No signal");
      };
      await setHidden(page, true);
      await advance(page, be, 65 * MIN);
      await page.reload();
      await started(page);
      await until(() => slipUp(page), "the slip from the kept frames");
      assert.equal(await lineOf(page, LUNCH), "写真Frame 02 · The first bowl, from above · until 13:30");
    },
  },
  ...[[393, 852], [320, 568]].map(([w, h]) => ({
    name: "no sideways scroll at " + w + " px with the slip up and a 130-letter line; both keys at least 44 px high" + (w < 350 ? "; the keys stack" : ""),
    viewport: { width: w, height: h },
    async run({ page }) {
      const long = "A long invented frame line that goes on and on about the light on the water and the boats that wait under the old bridge at sunset";
      assert.equal(long.length, 130);
      const be = await backend({ nowMs: at("13:20"), frames: [[2, D, "", long, "12:00", "13:30", LUNCH, "", "an invented tip that is also not short at all"]] });
      await phone(page, be, { nowMs: at("13:20") });
      await asked(page, be);
      await until(() => slipUp(page), "the slip");
      const m = await page.evaluate(() => {
        const keys = [...document.querySelectorAll(".fr-slip .k")].map((k) => k.getBoundingClientRect());
        const fr = document.querySelector("#rail .r-fr").getBoundingClientRect();
        return { doc: document.documentElement.scrollWidth <= innerWidth, days: document.getElementById("vDays").scrollWidth <= document.getElementById("vDays").clientWidth, slip: document.querySelector(".fr-slip").getBoundingClientRect().right <= innerWidth, line: fr.right <= innerWidth && fr.height >= 44, keys: keys.map((k) => k.height), stacked: keys[1].top > keys[0].top };
      });
      assert.equal(m.doc, true);
      assert.equal(m.days, true);
      assert.equal(m.slip, true);
      assert.equal(m.line, true);
      for (const kh of m.keys) assert.ok(kh >= 44, "key " + kh);
      assert.equal(m.stacked, w < 350);
    },
  })),
];
