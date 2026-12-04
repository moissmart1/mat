// MAT opens on today (issues #161 and #162, behaviour only). A new open is a
// return after 30 minutes or more away (the stamp's rule, js/app.js), or a
// return on another trip day. It puts away what was left up: a ticket whose
// stop is over or not today, an enlarged page, a booking sheet, a stay card,
// History, an untouched Ring up pad; then Days shows. A ticket whose stop is
// today and starts within the next hour or is under way stays up, and so
// does a receipt with anything typed. Under 30 minutes on the same day
// nothing changes. #162: a ticket kept up across midnight, then put back,
// shows today. The plan is tests/fixtures/plan.json (Shibuya Sky at 14:00 on
// Dec 12, Japan time). Every picture is drawn by the test
// (tests/e2e/pictures.cjs); names and data are made up.

const assert = require("node:assert/strict");
const { WITH_PLAN, makeBackend, ownKey, open, advance, until, atRest, expectText } = require("./helpers.cjs");
const { png } = require("./pictures.cjs");

const D12 = "2037-12-12";
const D13 = "2037-12-13";
const LUNCH = "planstop1202"; // 12:30
const SKY = "planstop1203"; // 14:00
const DINNER = "planstop1204"; // 19:00 (moved to Dec 13 08:30 for #162)
const MIN = 60000;
const KEY = "test-key";
const jp = (iso) => Date.parse(iso + "+09:00");

let n = 0;
const tid = () => "tkn" + String(++n).padStart(9, "0");
const as = (backend, action, args) => backend.fake({ key: KEY, actor: "Mika", action, args });
async function addPic(backend, stop, who, seed, role = "") {
  const ticket = { id: tid(), stop, who, seat: "", page: 1, mime: "image/png", w: 300, h: 300, data: png(300, 300, seed) };
  if (role) ticket.role = role;
  const r = await as(backend, "addTicket", { ticket });
  assert.equal(r.ok, true, r.message);
}

// Mika's own code on Shibuya Sky, and a booking page at lunch.
async function ticketed(nowMs) {
  const backend = makeBackend(WITH_PLAN, { now: nowMs });
  await addPic(backend, SKY, "Mika", 11);
  await addPic(backend, LUNCH, "", 61, "booking");
  return backend;
}

async function ready(page, nowMs, backend, tab = "days") {
  await open(page, { backend, nowMs, tab });
  await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the trip loads");
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
}

const row = (date, id) => '#rail .pg[data-date="' + date + '"] .r[data-id="' + id + '"]';
async function openRow(page, id) {
  const sel = row(D12, id);
  if (!(await page.evaluate((s) => document.querySelector(s).classList.contains("is-open"), sel))) await page.dispatchEvent(sel + " .r-b", "click");
  await until(() => page.evaluate((s) => {
    const r = document.querySelector(s);
    const d = r.querySelector(".r-more > div");
    return r.classList.contains("is-open") && d && d.clientHeight === d.scrollHeight;
  }, sel), "the stop opens");
}
const stubUp = (page) => page.evaluate(() => !document.getElementById("tix").hidden && document.getElementById("phone").classList.contains("stub-open"));
async function showSky(page) {
  await openRow(page, SKY);
  await page.dispatchEvent(row(D12, SKY) + " .r-tk", "click");
  await until(() => page.evaluate(() => !!document.querySelector("#tix .tstub")) , "the stub is up");
}

const setHidden = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);
// Away for `ms` of the page's clock (and the backend's), then back.
const awayFor = async (page, be, ms) => {
  await setHidden(page, true);
  await advance(page, be, ms);
  await setHidden(page, false);
};
const idle = (page) => page.evaluate(() => globalThis.__matTest.store.idle());
const onTab = (page) => page.evaluate(() => ["days", "money", "tickets", "before"].find((t) => document.querySelector('#nav button[data-tab="' + t + '"]').classList.contains("is-active")) || null);
const regOpen = (page) => page.evaluate(() => document.getElementById("reg").classList.contains("is-open"));

// The rail's day in view, once it sits squarely there.
const inView = (page) => page.evaluate(() => {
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

module.exports = [
  {
    name: "29 minutes away changes nothing; a ticket 40 minutes ahead at the return stays up after 31 minutes away",
    async run({ page }) {
      const at = jp("2037-12-12T12:20:00");
      const be = await ticketed(at);
      await ready(page, at, be);
      await showSky(page);
      await awayFor(page, be, 29 * MIN);
      await idle(page);
      assert.equal(await stubUp(page), true, "under 30 minutes the stub stays up");
      await awayFor(page, be, 31 * MIN);
      await idle(page);
      // 13:20: Sky (14:00) starts within the hour.
      assert.equal(await stubUp(page), true, "the ticket stays up");
    },
  },
  {
    name: "a ticket more than an hour ahead is put away at a new open, and Days shows",
    async run({ page }) {
      const at = jp("2037-12-12T11:50:00");
      const be = await ticketed(at);
      await ready(page, at, be);
      await showSky(page);
      await awayFor(page, be, 31 * MIN);
      // 12:21: Sky is 99 minutes ahead.
      await until(async () => !(await stubUp(page)), "the stub is put away");
      assert.equal(await onTab(page), "days");
      assert.equal(await inView(page), D12, "today is in view");
    },
  },
  {
    name: "a ticket under way stays up at a new open; once its stop is over the next new open puts it away",
    async run({ page }) {
      const at = jp("2037-12-12T13:40:00");
      const be = await ticketed(at);
      await ready(page, at, be);
      await showSky(page);
      await awayFor(page, be, 31 * MIN);
      await idle(page);
      // 14:11: Sky started 11 minutes ago and is still the day's next stop.
      assert.equal(await stubUp(page), true, "under way: the ticket stays up");
      await awayFor(page, be, 31 * MIN);
      // 14:42: Sky is over.
      await until(async () => !(await stubUp(page)), "over: the stub is put away");
      assert.equal(await onTab(page), "days");
    },
  },
  {
    name: "Ring up: an untouched pad is put away and Days shows; a half-typed receipt and a title alone stay up as typed; under 30 minutes nothing changes",
    async run({ page }) {
      const at = jp("2037-12-12T13:20:00");
      const be = await ticketed(at);
      await ready(page, at, be, "money");
      assert.equal(await onTab(page), "money");
      await page.click("#ring");
      await atRest(page, "#reg", { message: "the register opens" });
      await awayFor(page, be, 29 * MIN);
      await idle(page);
      assert.equal(await regOpen(page), true, "under 30 minutes the pad stays");
      await awayFor(page, be, 31 * MIN);
      await atRest(page, "#reg", { open: false, message: "the untouched pad is put away" });
      assert.equal(await onTab(page), "days", "Days shows");
      // Half typed: the digits stay, and so does the register.
      await page.click("#ring");
      await atRest(page, "#reg", { message: "the register opens again" });
      for (const k of ["1", "2", "0", "0"]) await page.click('#pad .key[data-k="' + k + '"]');
      await expectText(page, "#xAmt", "¥1,200");
      await awayFor(page, be, 31 * MIN);
      await idle(page);
      assert.equal(await regOpen(page), true, "a half-typed receipt stays up");
      await expectText(page, "#xAmt", "¥1,200");
      // A title alone counts as typed.
      for (let i = 0; i < 4; i++) await page.click('#pad .key[data-k="del"]');
      await expectText(page, "#xAmt", "¥0");
      await page.fill("#xWhat", "Gyoza");
      await awayFor(page, be, 31 * MIN);
      await idle(page);
      assert.equal(await regOpen(page), true, "a receipt with a title typed stays up");
      assert.equal(await page.inputValue("#xWhat"), "Gyoza");
    },
  },
  {
    name: "a booking sheet with a page enlarged, a stay card and History are each put away at a new open, and Days shows",
    async run({ page }) {
      const at = jp("2037-12-12T13:20:00");
      const be = await ticketed(at);
      await ready(page, at, be);
      // The booking sheet, and one of its pages enlarged over it.
      await openRow(page, LUNCH);
      await page.click(row(D12, LUNCH) + " .r-bk");
      await atRest(page, "#bks", { message: "the booking sheet opens" });
      await until(() => page.evaluate(() => [...document.querySelectorAll("#bks .bks-pages img")].some((i) => i.complete && i.naturalWidth > 0)), "its page draws", 10000);
      await page.click("#bks .bks-pages .can-zoom >> nth=0");
      await until(() => stubUp(page), "the page is enlarged");
      await awayFor(page, be, 31 * MIN);
      await until(async () => !(await stubUp(page)), "the enlarged page is put away");
      await atRest(page, "#bks", { open: false, message: "the booking sheet is put away" });
      assert.equal(await onTab(page), "days");
      // The stay card.
      await page.dispatchEvent('#rail .pg[data-date="' + D12 + '"] .tk-stay', "click");
      await atRest(page, "#stay", { message: "the hotel card opens" });
      await awayFor(page, be, 31 * MIN);
      await atRest(page, "#stay", { open: false, message: "the hotel card is put away" });
      // History, opened from You on Money.
      await page.click('#nav button[data-tab="money"]');
      await page.click("#youBtn");
      await atRest(page, "#you", { message: "You opens" });
      await page.click("#setHist");
      await atRest(page, "#hist", { message: "History opens" });
      await awayFor(page, be, 31 * MIN);
      await atRest(page, "#hist", { open: false, message: "History is put away" });
      assert.equal(await onTab(page), "days", "Days shows");
    },
  },
  {
    name: "on a new trip day a return opens on Days at today, also after under 30 minutes away; the same day, under 30 minutes, Money stays",
    async run({ page }) {
      const at = jp("2037-12-12T23:30:00");
      const be = await ticketed(at);
      await ready(page, at, be, "money");
      assert.equal(await onTab(page), "money");
      await awayFor(page, be, 20 * MIN);
      await idle(page);
      assert.equal(await onTab(page), "money", "23:50, the same day: Money stays");
      await awayFor(page, be, 20 * MIN);
      // 00:10 on Dec 13.
      await until(async () => (await onTab(page)) === "days", "Days shows");
      await expectText(page, "#dayCount", /^Day 4 of 11 ?today$/);
      await until(async () => (await inView(page)) === D13, "Dec 13 is in view");
    },
  },
  {
    name: "#162: tomorrow's ticket left up overnight, back in the morning within its hour: it stays up over yesterday; Put it back glides to today",
    async run({ page }) {
      const at = jp("2037-12-12T22:00:00");
      const be = makeBackend(WITH_PLAN, { now: at });
      const moved = await as(be, "updateStop", { id: DINNER, patch: { date: D13, time: "08:30" } });
      assert.equal(moved.ok, true, moved.message);
      await addPic(be, DINNER, "Mika", 41);
      await ready(page, at, be);
      await expectText(page, "#dayCount", /^Day 3 of 11 ?today$/);
      // The next ticket card on Days: tomorrow's 08:30.
      await until(() => page.evaluate(() => { const b = document.getElementById("ntBtn"); return !!b && b.getClientRects().length > 0; }), "the next ticket card shows");
      await page.click("#ntBtn");
      await until(() => page.evaluate(() => !!document.querySelector("#tix .tstub")), "the stub is up");
      await awayFor(page, be, 10 * 60 * MIN);
      await idle(page);
      // 08:00 on Dec 13: the ticket is within its hour, so it stays; the rail stays where it was under it.
      assert.equal(await stubUp(page), true, "the ticket stays up");
      assert.equal(await inView(page), D12, "under the ticket, the rail has not moved");
      await page.click("#tix [data-close]");
      await until(async () => !(await stubUp(page)), "Put it back");
      await until(async () => (await inView(page)) === D13, "Dec 13 is in view");
      await expectText(page, "#dayCount", /^Day 4 of 11 ?today$/);
    },
  },
  {
    name: "Ring up: a pad where only the payer, the split or the day was chosen counts as touched and stays up, unchanged",
    async run({ page }) {
      const at = jp("2037-12-12T13:20:00");
      const be = await ticketed(at);
      await ready(page, at, be, "money");
      const openPad = async () => {
        await page.click("#ring");
        await atRest(page, "#reg", { message: "the register opens" });
      };
      const away = async () => {
        await awayFor(page, be, 31 * MIN);
        await idle(page);
      };
      const isOn = (sel) => page.evaluate((s) => document.querySelector(s).classList.contains("is-on") || document.querySelector(s).getAttribute("aria-pressed") === "true", sel);
      // The payer alone.
      await openPad();
      await page.click('#xPayer .seal[data-p="Aron"]');
      await away();
      assert.equal(await regOpen(page), true, "a pad with a payer chosen stays");
      assert.equal(await isOn('#xPayer .seal[data-p="Aron"]'), true, "the payer is as chosen");
      // The day alone: it stays on the day chosen (not reset to today).
      const day = await page.evaluate(() => document.getElementById("xDay").textContent);
      await page.click("#dPrev");
      const before = await page.evaluate(() => document.getElementById("xDay").textContent);
      assert.notEqual(before, day, "the day moved");
      await away();
      assert.equal(await regOpen(page), true, "a pad with a day chosen stays");
      assert.equal(await page.evaluate(() => document.getElementById("xDay").textContent), before, "its day is not reset");
    },
  },
  {
    name: "Ring up: a pad where only the split was changed stays up",
    async run({ page }) {
      const at = jp("2037-12-12T13:20:00");
      const be = await ticketed(at);
      await ready(page, at, be, "money");
      await page.click("#ring");
      await atRest(page, "#reg", { message: "the register opens" });
      await page.click('#xSplit .seal[data-p="Tess"]');
      await awayFor(page, be, 31 * MIN);
      await idle(page);
      assert.equal(await regOpen(page), true, "a pad with the split changed stays");
    },
  },
  {
    name: "the Links sheet is never put away: a link just made is still up after a return on a new trip day",
    async run({ page }) {
      const at = jp("2037-12-12T23:55:00");
      const be = makeBackend(WITH_PLAN, { now: at });
      for (const n of ["Mika", "Aron", "Tess"]) ownKey(be, n);
      await open(page, { backend: be, nowMs: at, own: "Mika", tab: "days" });
      await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the trip loads");
      await page.click("#youBtn");
      await atRest(page, "#you");
      await page.click("#setLinks");
      await atRest(page, "#you", { open: false });
      await atRest(page, "#links");
      const view = () => page.evaluate(() => document.getElementById("links").dataset.view);
      await until(async () => (await view()) === "list", "the links are read");
      const tap = async () => {
        await page.clock.fastForward(600);
        await page.locator('#links .lk-row[data-name="Aron"] .lk-acts button', { hasText: /New link|Make it/ }).first().click();
      };
      await tap();
      await tap();
      await tap();
      await until(async () => (await view()) === "made", "the new link is made");
      await awayFor(page, be, 9 * MIN); // past midnight: Dec 13, a new trip day
      await idle(page);
      assert.equal(await page.evaluate(() => document.getElementById("links").classList.contains("is-open")), true, "the Links sheet stays up");
      assert.equal(await view(), "made", "the new link is still held");
    },
  },
];
