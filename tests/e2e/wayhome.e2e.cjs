// The way home over the date line (audit 2026-12-07, tickets finding #1): the
// last day runs on Japan's clock, but its last three stops are in another
// zone (Stops.tz, typed in the Sheet): a landing, a connection and the last
// landing, on Eastern time, after Japan's midnight has already passed. From
// the morning in Japan to seven in the evening at home, for each of
// the three: the right leg is the next ticket, nothing is used early, Days
// stays on the last day, and the Eastern stops print their own clock times.
// Invented places, flights and codes throughout (tests/fixtures/wayhome.json).

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { SEED, makeBackend, open, until, text, visible } = require("./helpers.cjs");
const { png } = require("./pictures.cjs");

const WAYHOME = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "fixtures", "wayhome.json"), "utf8"));
const jst = (iso) => Date.parse(iso + ":00+09:00");
const et = (iso) => Date.parse(iso + ":00-05:00");

const MUSEUM = "wayhstop1901";
const LEAVE = "wayhstop2001";
const CHECKIN = "wayhstop2002";
const LONG = "wayhstop2003"; // ZZ612, 15:20 Japan
const LAND1 = "wayhstop2004"; // 14:05 Eastern
const SHORT = "wayhstop2005"; // ZZ2871, 16:45 Eastern
const LAND2 = "wayhstop2006"; // 18:30 Eastern
const LAST = '#rail .pg[data-date="2037-12-20"]';
const PEOPLE = ["Mika", "Aron", "Tess"];

// Each of the three has a code of their own on both flights; the museum's is for all of us.
async function backendAt(nowMs) {
  const backend = makeBackend({ ...SEED, ...WAYHOME }, { now: nowMs });
  let n = 0;
  const add = async (stop, who, seat) => {
    const r = await backend.fake({ key: "test-key", actor: "Mika", action: "addTicket", args: { ticket: { id: "wayhtkt" + String(++n).padStart(5, "0"), stop, who, seat, page: 1, mime: "image/png", w: 120, h: 120, data: png(120, 120, 20 + n) } } });
    assert.equal(r.ok, true, r.message);
  };
  await add(MUSEUM, "", "");
  for (const [i, who] of PEOPLE.entries()) {
    await add(LONG, who, "41" + "ABC"[i]);
    await add(SHORT, who, "9" + "DEF"[i]);
  }
  return backend;
}

// The day whose ticket sits in the middle of the rail.
const inView = (page) =>
  page.evaluate(() => {
    const rail = document.getElementById("rail").getBoundingClientRect();
    const mid = rail.left + rail.width / 2;
    let best = null;
    for (const pg of document.querySelectorAll("#rail .pg")) {
      const r = pg.getBoundingClientRect();
      const off = Math.abs(r.left + r.width / 2 - mid);
      if (!best || off < best.off) best = { date: pg.dataset.date, off };
    }
    return best && best.off < 2 ? best.date : null;
  });

// What the person sees: the slot's title (null when it is not up), the last day's rows in order with their
// time and whether each is done or next, and the pass case's pockets.
const slotTitle = (page) => page.evaluate(() => {
  const n = document.getElementById("nextTicket");
  if (!n || n.hidden || getComputedStyle(n).visibility !== "visible" || !n.getBoundingClientRect().height) return null;
  const t = n.querySelector(".ntk-tt");
  return t ? t.textContent.replace(/\s+/g, " ").trim() : null;
});
const slotLine = (page) => text(page, "#nextTicket .ntk-ln");
const rows = (page) => page.evaluate((sel) => [...document.querySelectorAll(sel + " .r[data-id]")].map((r) => ({
  id: r.dataset.id,
  time: r.querySelector(".r-t").textContent.trim(),
  done: r.classList.contains("is-done"),
  next: r.classList.contains("is-next"),
})), LAST);
const pockets = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll(".pc-slots")].map((p) => [p.dataset.pocket, [...p.querySelectorAll(".pc-pk")].map((b) => b.dataset.id)])));

const ORDER = [LEAVE, CHECKIN, LONG, LAND1, SHORT, LAND2];
const TIMES = ["12:10", "13:05", "15:20", "14:05", "16:45", "18:30"];

// moments: [name, nowMs, expect]: next (the slot's title, null: no slot), done (the rows done), nextRow (the row marked next),
// earlier / used (the pass case's pockets, ids in any order), line (a part of the slot's second line).
const LONG_T = "ZZ612 HTA → RVT";
const SHORT_T = "ZZ2871 RVT → LKP";
const MOMENTS = [
  ["Dec 20 06:00 Japan", jst("2037-12-20T06:00"), { next: LONG_T, done: [], nextRow: LEAVE, earlier: [], used: [MUSEUM] }],
  ["Dec 20 15:00 Japan", jst("2037-12-20T15:00"), { next: LONG_T, done: [LEAVE, CHECKIN], nextRow: LONG, earlier: [], used: [MUSEUM], line: "20 min" }],
  ["Dec 20 23:59 Japan", jst("2037-12-20T23:59"), { next: SHORT_T, done: [LEAVE, CHECKIN, LONG], nextRow: LAND1, earlier: [LONG], used: [MUSEUM], line: "6 h 46 min" }],
  ["Dec 20 10:00 Eastern (Japan's midnight)", et("2037-12-20T10:00"), { next: SHORT_T, done: [LEAVE, CHECKIN, LONG], nextRow: LAND1, earlier: [LONG], used: [MUSEUM], line: "6 h 45 min" }],
  ["Dec 20 13:00 Eastern", et("2037-12-20T13:00"), { next: SHORT_T, done: [LEAVE, CHECKIN, LONG], nextRow: LAND1, earlier: [LONG], used: [MUSEUM], line: "3 h 45 min" }],
  ["Dec 20 14:05 Eastern (landed)", et("2037-12-20T14:05"), { next: SHORT_T, done: [LEAVE, CHECKIN, LONG], nextRow: LAND1, earlier: [LONG], used: [MUSEUM], line: "2 h 40 min" }],
  ["Dec 20 15:00 Eastern", et("2037-12-20T15:00"), { next: SHORT_T, done: [LEAVE, CHECKIN, LONG, LAND1], nextRow: SHORT, earlier: [LONG], used: [MUSEUM], line: "1 h 45 min" }],
  ["Dec 20 16:35 Eastern", et("2037-12-20T16:35"), { next: SHORT_T, done: [LEAVE, CHECKIN, LONG, LAND1], nextRow: SHORT, earlier: [LONG], used: [MUSEUM], line: "10 min" }],
  ["Dec 20 17:05 Eastern (boarded, still in its grace)", et("2037-12-20T17:05"), { next: SHORT_T, done: [LEAVE, CHECKIN, LONG, LAND1], nextRow: SHORT, earlier: [LONG], used: [MUSEUM] }],
  ["Dec 20 18:55 Eastern (landed home)", et("2037-12-20T18:55"), { next: null, done: [LEAVE, CHECKIN, LONG, LAND1, SHORT], nextRow: LAND2, earlier: [SHORT, LONG], used: [MUSEUM] }],
];

async function check(page, who, [name, nowMs, want]) {
  const backend = await backendAt(nowMs);
  await open(page, { backend, nowMs, tab: "days", own: who, storage: { "mat.where": "off" } });
  const say = who + " at " + name + ": ";
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), say + "the eleven tickets draw", 15000);
  // Days stays on the last day (not the trip over, not an empty day after it).
  await until(async () => /^Day 11 of 11 ?today$/.test((await text(page, "#dayCount")) || ""), say + "Day 11 of 11 today (" + (await text(page, "#dayCount")) + ")");
  await until(async () => (await inView(page)) === "2037-12-20", say + "the last day is in view");
  // The pictures reach the phone (the slot shows only a ticket with a picture).
  await until(() => page.evaluate((ids) => ids.every((id) => document.querySelector('#rail .r[data-id="' + id + '"] .tk-mark b:not(.is-dash)')), [LONG, SHORT]), say + "the codes reach this phone", 10000);
  // The rows: in the order they happen, each at its own clock's time, nothing done early.
  const r = await rows(page);
  assert.deepEqual(r.map((x) => x.id), ORDER, say + "the rows in the order they happen");
  assert.deepEqual(r.map((x) => x.time), TIMES, say + "each row prints its own clock's time");
  assert.deepEqual(r.filter((x) => x.done).map((x) => x.id), want.done, say + "the rows done");
  assert.deepEqual(r.filter((x) => x.next).map((x) => x.id), [want.nextRow], say + "the row marked next");
  // Your next ticket: the right leg.
  if (want.next) {
    await until(async () => (await slotTitle(page)) === want.next, say + "the slot shows " + want.next + " (" + (await slotTitle(page)) + ")");
    if (want.line) assert.match((await slotLine(page)) || "", new RegExp(want.line.replace(/ /g, "\\s") + "$"), say + "the slot's line");
  } else assert.equal(await slotTitle(page), null, say + "no slot once both flights are flown");
  // The pass case: nothing in the back pocket but the day before's, the earlier pocket only what has gone.
  await until(() => visible(page, "#ticketsBtn"), say + "the Tickets key is in the bar");
  await page.click("#ticketsBtn");
  await until(() => page.evaluate(() => document.getElementById("vTickets").classList.contains("is-active") && !!document.querySelector("#vTickets .pc-case")), say + "the pass case shows");
  const p = await pockets(page);
  assert.deepEqual((p.used || []).slice().sort(), want.used.slice().sort(), say + "the back pocket");
  assert.deepEqual((p.earlier || []).slice().sort(), want.earlier.slice().sort(), say + "earlier today");
  if (want.next) assert.equal(await text(page, "#pcWin .pc-title"), want.next, say + "the window");
}

module.exports = MOMENTS.map((m) => ({
  name: "the way home, " + m[0] + ": the right leg next for Mika, Aron and Tess, nothing used early, Days on Dec 20, own clock times",
  async run({ page, newPhone }) {
    for (const [i, who] of PEOPLE.entries()) await check(i === 0 ? page : await newPhone(), who, m);
  },
}));
