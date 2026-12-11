// The new-day punch (effect 2B, js/views/punch.js): on the first open of a new trip day a copy of
// yesterday's ticket lies over today's, a keyhole is punched through it by the date, the Days view
// jolts once, the clipped piece falls and the copy drops off the screen. Once a day (mat.punch holds
// the date); laid over Days, nothing under it moves. Every name and time is made up.
// The page's clock is paused: the case moves it with page.clock.runFor, which runs the punch's timers
// (its CSS animations run on the real timeline). The punch is looked at just after the open has run its
// course (a zero timer), so each open is followed by run(page, 1).
// Pictures are taken only when MAT_PUNCH_SHOTS names a folder.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { WITH_PLAN, makeBackend, open, advance, until, atRest, expectText } = require("./helpers.cjs");
const { png } = require("./pictures.cjs");

const SHOTS = process.env.MAT_PUNCH_SHOTS || "";
const jp = (iso) => Date.parse(iso + "+09:00");
const D10 = "2037-12-10";
const D11 = "2037-12-11";
const D12 = "2037-12-12";
const D13 = "2037-12-13";
// 09:30 on Fri Dec 11 in Japan: Day 2.
const DAY2 = jp("2037-12-11T09:30:00");
const MIN = 60000;
const NONE = { "mat.punch": "" };
const EVENING = "planstop1102"; // Dec 11, 18:30
const DINNER = "planstop1204"; // Dec 12, 19:00 (moved to Dec 13 08:30 for #162)

// The ticket of the day in view holds its own size: the strip's fan (css/days.css, a scroll-driven
// animation) has caught up with the last jump. The fan moves with the screen's frames, not the test's
// clock, so after a return that jumps to today a run straight away can look before any frame is drawn;
// the punch then (rightly) waits for one, and a paused clock never brings it (CI 2026-12-10).
const steady = (page) => until(() => page.evaluate(() => {
  const v = document.getElementById("vDays");
  const rail = document.getElementById("rail");
  if (!v || !rail || !v.classList.contains("is-active")) return true;
  const mid = rail.getBoundingClientRect().left + rail.clientWidth / 2;
  let tk = null;
  let best = Infinity;
  for (const pg of rail.querySelectorAll(".pg")) {
    const r = pg.getBoundingClientRect();
    const off = Math.abs(r.left + r.width / 2 - mid);
    if (off < best) [best, tk] = [off, pg.querySelector(":scope > .tk")];
  }
  if (!tk || !tk.offsetWidth) return true;
  const b = tk.getBoundingClientRect();
  return Math.abs(b.width - tk.offsetWidth) <= 1 && Math.abs(b.height - tk.offsetHeight) <= 1;
}), "the ticket in view holds still (the strip's fan has caught up)");
const run = async (page, ms) => {
  await steady(page);
  await page.clock.runFor(ms);
};
const started = (page) => until(() => page.evaluate(() => !!globalThis.__matTest && globalThis.__matTest.started === true), "the start's open check has run");
async function phone(page, { seed = WITH_PLAN, nowMs = DAY2, storage = NONE, tab = "days", backend, ...more } = {}) {
  const be = backend || makeBackend(seed, { now: nowMs });
  await open(page, { backend: be, nowMs, tab, storage: { "mat.where": "off", ...storage }, ...more });
  await started(page);
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
  return be;
}
const pn = (page) => page.evaluate(() => document.querySelectorAll(".pn").length);
const mark = (page) => page.evaluate(() => localStorage.getItem("mat.punch"));
const jolted = (page) => page.evaluate(() => document.getElementById("vDays").classList.contains("is-jolt"));
// Every time #vDays gets is-jolt, counted in the page.
const watchJolt = (page) => page.evaluate(() => {
  const v = document.getElementById("vDays");
  globalThis.__jolts = 0;
  let was = v.classList.contains("is-jolt");
  new MutationObserver(() => {
    const on = v.classList.contains("is-jolt");
    if (on && !was) globalThis.__jolts++;
    was = on;
  }).observe(v, { attributes: true, attributeFilter: ["class"] });
});
const jolts = (page) => page.evaluate(() => globalThis.__jolts);
const setHidden = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);
const awayFor = async (page, be, ms) => {
  await setHidden(page, true);
  await advance(page, be, ms);
  await setHidden(page, false);
};
const onTab = (page) => page.evaluate(() => ["days", "money", "tickets", "before"].find((t) => document.querySelector('#nav button[data-tab="' + t + '"]').classList.contains("is-active")) || null);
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
// What the punch must never change: the rail, the scroll place, the tab, focus, today's ticket, the view's height.
const under = (page, date) => page.evaluate((d) => {
  const v = document.getElementById("vDays");
  const tk = document.querySelector('#rail .pg[data-date="' + d + '"] > .tk').getBoundingClientRect();
  const a = document.activeElement;
  return {
    left: document.getElementById("rail").scrollLeft,
    top: v.scrollTop,
    height: v.scrollHeight,
    tab: ["days", "money", "tickets", "before"].find((t) => document.querySelector('#nav button[data-tab="' + t + '"]').classList.contains("is-active")) || null,
    focus: a ? a.tagName + "#" + a.id + "." + a.className : null,
    ticket: [tk.left, tk.top, tk.width, tk.height].map((x) => Math.round(x * 10) / 10).join(","),
  };
}, date);
const joltGone = (page) => until(async () => !(await jolted(page)), "the jolt ends");
// The copy, against the real tickets.
const copy = (page) => page.evaluate(([y, t]) => {
  const layer = document.querySelector(".pn");
  if (!layer) return null;
  const lie = layer.querySelector(".pn-y");
  const clone = lie.querySelector(".tk");
  const real = document.querySelector('#rail .pg[data-date="' + y + '"] > .tk');
  const today = document.querySelector('#rail .pg[data-date="' + t + '"] > .tk').getBoundingClientRect();
  const v = document.getElementById("vDays").getBoundingClientRect();
  return {
    hidden: layer.getAttribute("aria-hidden") === "true" && layer.inert === true,
    band: clone.querySelector(".tk-band").textContent === real.querySelector(".tk-band").textContent,
    date: clone.querySelector(".tk-date").textContent === real.querySelector(".tk-date").textContent,
    ids: clone.querySelectorAll("[id]").length + (clone.id ? 1 : 0),
    punchDot: clone.querySelectorAll(".punch").length,
    focusable: [...clone.querySelectorAll("button, a, input, [tabindex]")].some((n) => n === document.activeElement),
    clip: clone.style.clipPath,
    left: Math.abs(parseFloat(lie.style.left) - (today.left - v.left)) < 0.6,
    width: Math.abs(parseFloat(lie.style.width) - today.width) < 0.6,
  };
}, [dayBefore(TODAY_OF.get(page)), TODAY_OF.get(page)]);
const TODAY_OF = new WeakMap();
const dayBefore = (d) => new Date(Date.parse(d + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
const fits = (page) => page.evaluate(() => {
  const out = [];
  if (document.scrollingElement.scrollWidth > innerWidth) out.push("page sideways");
  const v = document.getElementById("vDays");
  if (v.scrollWidth > v.clientWidth) out.push("Days sideways");
  const layer = document.querySelector(".pn");
  if (layer) {
    const d = v.getBoundingClientRect();
    const a = layer.getBoundingClientRect();
    if (a.left < d.left - 0.5 || a.right > d.right + 0.5) out.push("layer outside Days");
  }
  return out;
});

// Pictures: the punch's own animations are held at frame `at` (ms from the start); the rest finish.
const STARTS = { pnPress: 500, pnKick: 680, pnJolt: 680, pnFall: 680, pnDrop: 1830, pnLift: 2160 };
async function shot(page, name, at = null) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(([t, starts]) => {
    for (const a of document.getAnimations()) {
      const s = starts[a.animationName];
      if (s !== undefined && t !== null) {
        a.pause();
        a.currentTime = Math.max(0, t - s);
      } else if (a.timeline === document.timeline) a.finish();
    }
  }, [at, STARTS]);
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.screenshot({ path: path.join(SHOTS, name + ".png") });
}

const STAMP = { id: "s03", date: D12, name_ja: "試3", name_en: "Testville Charlie", place: "Place Charlie", motif: "plane", ink: "ai", shape: "round" };

async function addPic(backend, stop, who, seed) {
  const ticket = { id: "tkn" + String(seed).padStart(9, "0"), stop, who, seat: "", page: 1, mime: "image/png", w: 300, h: 300, data: png(300, 300, seed) };
  const r = await backend.fake({ key: "test-key", actor: "Mika", action: "addTicket", args: { ticket } });
  assert.equal(r.ok, true, r.message);
}

// One size: the copy sits exactly on today's ticket, nothing goes sideways mid-punch or mid-drop.
async function sized(page, name) {
  TODAY_OF.set(page, D11);
  await phone(page);
  await run(page, 1);
  const c = await copy(page);
  assert.ok(c, "the punch plays");
  assert.equal(c.left && c.width, true, "the copy's left and width are today's ticket's");
  await run(page, 899);
  assert.deepEqual(await fits(page), [], "T = 900");
  assert.equal((await copy(page)).left, true, "still over today's ticket at T = 900");
  if (name) await shot(page, name, 760);
  await run(page, 1300);
  assert.deepEqual(await fits(page), [], "T = 2200");
}

module.exports = [
  {
    name: "fresh load on Day 2: Day 1's ticket over today's, bitten through at 680 ms with one jolt, gone by 2.8 s; mat.punch holds today",
    async run({ page }) {
      TODAY_OF.set(page, D11);
      await phone(page);
      await watchJolt(page);
      await run(page, 1);
      assert.equal(await pn(page), 1, "the layer is up");
      const c = await copy(page);
      assert.deepEqual({ ...c, clip: !!c.clip }, { hidden: true, band: true, date: true, ids: 0, punchDot: 0, focusable: false, clip: false, left: true, width: true });
      assert.equal(await mark(page), D11, "written when it starts");
      await run(page, 299);
      await shot(page, "2B-390x844-0-yesterday", 300);
      await run(page, 400);
      assert.notEqual((await copy(page)).clip, "", "bitten through");
      assert.equal(await jolts(page), 1, "the view jolted");
      await run(page, 60);
      await shot(page, "2B-390x844-1-punched", 760);
      await run(page, 240);
      await shot(page, "2B-390x844-2-chad", 1000);
      await run(page, 1200);
      await shot(page, "2B-390x844-3-drop", 2200);
      await run(page, 700);
      await shot(page, "2B-390x844-4-today", null);
      assert.equal(await pn(page), 0, "gone");
      await joltGone(page);
      assert.equal(await jolts(page), 1, "once");
      assert.equal(await mark(page), D11);
    },
  },
  {
    name: "before: the app as it opens on Day 2 (mat.punch off), for the pictures",
    async run({ page }) {
      await phone(page, { storage: { "mat.punch": "off" } });
      await run(page, 3000);
      assert.equal(await pn(page), 0);
      await shot(page, "2B-before-390x844-open");
    },
  },
  {
    name: "once a day: a reload brings nothing; the next trip day it plays again",
    async run({ page }) {
      const be = await phone(page);
      await run(page, 1);
      assert.equal(await pn(page), 1);
      await run(page, 2800);
      assert.equal(await pn(page), 0);
      await page.reload();
      await started(page);
      await run(page, 1);
      assert.equal(await pn(page), 0, "not after a reload");
      assert.equal(await mark(page), D11);
      await awayFor(page, be, 24 * 60 * MIN);
      await run(page, 1);
      assert.equal(await pn(page), 1, "Dec 12: again");
      assert.equal(await mark(page), D12);
      await expectText(page, "#dayCount", /^Day 3 of 11 ?today$/);
    },
  },
  {
    name: "nothing moved: the rail, the scroll place, the tab, focus, today's ticket and the view's height are the same before, mid-moment and after",
    async run({ page }) {
      await phone(page);
      const before = await under(page, D11);
      await run(page, 1);
      assert.equal(await pn(page), 1);
      assert.deepEqual(await under(page, D11), before, "at the start");
      await run(page, 899);
      await joltGone(page);
      assert.deepEqual(await under(page, D11), before, "T = 900, after the jolt");
      await run(page, 1300);
      assert.equal(await pn(page), 1);
      assert.deepEqual(await under(page, D11), before, "T = 2200, mid-drop");
      await run(page, 700);
      assert.equal(await pn(page), 0);
      assert.deepEqual(await under(page, D11), before, "after");
    },
  },
  {
    name: "nothing moved, two panes (1440 x 900), scrolled down on today",
    viewport: { width: 1440, height: 900 },
    mobile: false,
    async run({ page }) {
      const be = await phone(page, { storage: { "mat.punch": D11 } });
      await page.evaluate(() => { document.getElementById("vDays").scrollTop = 60; });
      await page.evaluate(() => localStorage.setItem("mat.punch", ""));
      // A return after 31 minutes, the same day: an open. Measured once the open has run its course.
      await awayFor(page, be, 31 * MIN);
      const back = await under(page, D11);
      await run(page, 1);
      assert.equal(await pn(page), 1, "plays on the return");
      assert.deepEqual(await under(page, D11), back, "at the start");
      await run(page, 899);
      await joltGone(page);
      assert.deepEqual(await under(page, D11), back, "T = 900");
      await run(page, 1300);
      assert.deepEqual(await under(page, D11), back, "T = 2200");
      await run(page, 700);
      assert.deepEqual(await under(page, D11), back, "after");
    },
  },
  {
    name: "#161: a return on a new trip day opens on Days at today, and the punch plays",
    async run({ page }) {
      const at = jp("2037-12-12T23:30:00");
      const be = await phone(page, { nowMs: at, tab: "money", storage: { "mat.punch": D12 } });
      assert.equal(await onTab(page), "money");
      await awayFor(page, be, 40 * MIN);
      // 00:10 on Dec 13.
      await until(async () => (await onTab(page)) === "days", "Days shows");
      await expectText(page, "#dayCount", /^Day 4 of 11 ?today$/);
      await until(async () => (await inView(page)) === D13, "Dec 13 is in view");
      await run(page, 1);
      assert.equal(await pn(page), 1, "the punch plays");
      TODAY_OF.set(page, D13);
      const c = await copy(page);
      assert.equal(c.band && c.left && c.width, true, "Dec 12's ticket over Dec 13's");
      assert.equal(await mark(page), D13);
    },
  },
  {
    name: "a return to a new day before the screen has drawn it: the punch waits for today's ticket to stand still, then lies exactly on it",
    async run({ page }) {
      const be = await phone(page, { nowMs: jp("2037-12-12T23:30:00"), storage: { "mat.punch": D12 } });
      await awayFor(page, be, 40 * MIN);
      await until(async () => (await inView(page)) === D13, "Dec 13 is in view");
      await steady(page);
      // As the fan leaves today's ticket until the next frame is drawn: still tilted (rotate, a property
      // the fan does not animate, so it holds while the clock runs).
      const tilt = (on) => page.evaluate(([d, on]) => {
        document.querySelector('#rail .pg[data-date="' + d + '"] > .tk').style.rotate = on ? "4deg" : "";
      }, [D13, on]);
      await tilt(true);
      await page.clock.runFor(1);
      assert.equal(await pn(page), 0, "nothing laid over a ticket still turning");
      assert.equal(await mark(page), D12, "not written yet");
      await tilt(false);
      await until(async () => {
        await page.clock.runFor(17);
        return (await pn(page)) === 1;
      }, "the punch plays once today's ticket stands still");
      TODAY_OF.set(page, D13);
      const c = await copy(page);
      assert.equal(c.band && c.left && c.width, true, "Dec 12's ticket exactly over Dec 13's");
      assert.equal(await mark(page), D13);
    },
  },
  {
    name: "never mid-use: the same day after 31 minutes away, and the app left open over midnight",
    async run({ page }) {
      const be = await phone(page, { nowMs: jp("2037-12-11T23:20:00") });
      await run(page, 1);
      assert.equal(await pn(page), 1);
      await run(page, 2800);
      await awayFor(page, be, 31 * MIN);
      await run(page, 1);
      assert.equal(await pn(page), 0, "23:51, the same day: not again");
      // Left open: 00:20 on Dec 12 comes with the app on screen.
      await advance(page, be, 29 * MIN);
      await run(page, 1000);
      await expectText(page, "#dayCount", /^Day 2 of 11/);
      assert.equal(await pn(page), 0, "no punch at midnight");
      assert.equal(await mark(page), D11);
    },
  },
  {
    name: "never on Tickets or Money: no punch, no mark; a tab change is not an open",
    async run({ page }) {
      await phone(page, { tab: "money" });
      await run(page, 1);
      assert.equal(await onTab(page), "money");
      assert.equal(await pn(page), 0, "on Money");
      assert.equal(await mark(page), "");
      await page.click('#nav button[data-tab="days"]');
      await run(page, 500);
      assert.equal(await pn(page), 0, "a tab change");
      assert.equal(await mark(page), "");
    },
  },
  {
    // An open never lands on Tickets (a kept Tickets tab opens on Days, as before; js/punch.js is unit-tested
    // for it): a tab change to Tickets mid-moment, made without a tap, ends it.
    name: "a tab change to Tickets ends it at once",
    async run({ page }) {
      await phone(page);
      await run(page, 900);
      assert.equal(await pn(page), 1);
      await page.evaluate(() => document.querySelector('#nav button[data-tab="tickets"]').click());
      assert.equal(await onTab(page), "tickets");
      assert.equal(await pn(page), 0, "gone");
      assert.equal(await jolted(page), false);
      await run(page, 3000);
      assert.equal(await pn(page), 0);
    },
  },
  {
    name: "never over something up (#162): tomorrow's ticket kept up overnight: no punch, no mark; the next open plays it",
    async run({ page }) {
      const at = jp("2037-12-12T22:00:00");
      const be = makeBackend(WITH_PLAN, { now: at });
      const moved = await be.fake({ key: "test-key", actor: "Mika", action: "updateStop", args: { id: DINNER, patch: { date: D13, time: "08:30" } } });
      assert.equal(moved.ok, true, moved.message);
      await addPic(be, DINNER, "Mika", 41);
      await phone(page, { backend: be, nowMs: at, storage: { "mat.punch": D12 } });
      await until(() => page.evaluate(() => { const b = document.getElementById("ntBtn"); return !!b && b.getClientRects().length > 0; }), "the next ticket card shows");
      await page.click("#ntBtn");
      await until(() => page.evaluate(() => !!document.querySelector("#tix .tstub")), "the stub is up");
      await awayFor(page, be, 10 * 60 * MIN);
      await run(page, 1);
      // 08:00 on Dec 13: the ticket stays up; nothing plays under it, and the day is not used up.
      assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("stub-open")), true, "the ticket stays up");
      assert.equal(await pn(page), 0);
      assert.equal(await mark(page), D12, "not written");
      await page.click("#tix [data-close]");
      await until(async () => (await inView(page)) === D13, "Dec 13 is in view");
      await run(page, 500);
      assert.equal(await pn(page), 0, "putting it back is not an open");
      await awayFor(page, be, 31 * MIN);
      await run(page, 1);
      assert.equal(await pn(page), 1, "the next open plays it");
      assert.equal(await mark(page), D13);
    },
  },
  {
    name: "with the day's stamp: nothing under the stamp; Not now and the punch plays; the mark is written once",
    async run({ page }) {
      const at = jp("2037-12-12T08:20:00");
      const be = makeBackend(WITH_PLAN, { now: at });
      be.fake.tables.StampDefs.push({ ...STAMP });
      await open(page, { backend: be, own: "Mika", nowMs: at, tab: "days", pop: true, storage: { ...NONE, "mat.where": "off" } });
      await started(page);
      await page.evaluate(() => {
        globalThis.__punchWrites = 0;
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (k === "mat.punch") globalThis.__punchWrites++;
          return set.call(this, k, v);
        };
      });
      await atRest(page, "#spop", { message: "the stamp comes up" });
      await run(page, 1);
      assert.equal(await pn(page), 0, "not under the stamp");
      assert.equal(await mark(page), "", "not marked yet");
      await page.click("#spopLater");
      await run(page, 1);
      assert.equal(await pn(page), 1, "plays once the stamp is down");
      assert.equal(await mark(page), D12);
      await run(page, 2800);
      assert.equal(await pn(page), 0);
      assert.equal(await page.evaluate(() => globalThis.__punchWrites), 1, "written once");
    },
  },
  {
    name: "never on Day 1",
    async run({ page }) {
      await phone(page, { nowMs: jp("2037-12-10T15:00:00") });
      await run(page, 1);
      assert.equal(await pn(page), 0);
      assert.equal(await mark(page), "");
    },
  },
  {
    name: "never before the trip, nor in Try another day",
    async run({ page }) {
      await phone(page, { nowMs: jp("2037-11-15T12:00:00") });
      await run(page, 1);
      assert.equal(await pn(page), 0, "before the trip");
      await page.click("#youBtn");
      await atRest(page, "#you", { message: "Settings opens" });
      await page.click("#setDemo");
      const date = await page.evaluate(() => [...document.querySelectorAll("#setDemoDays button[data-date]")].find((b) => b.textContent === "Fri 11").dataset.date);
      await page.click('#setDemoDays button[data-date="' + date + '"]');
      await expectText(page, "#demo", /^Pretending it’s /);
      await run(page, 3000);
      assert.equal(await pn(page), 0, "pretending it is Day 2");
      assert.equal(await mark(page), "");
    },
  },
  {
    name: "a tap ends it at once and still lands: a stop row tapped at T = 900 opens",
    async run({ page }) {
      await phone(page);
      await run(page, 1);
      await run(page, 899);
      assert.equal(await pn(page), 1);
      const sel = '#rail .pg[data-date="' + D11 + '"] .r[data-id="' + EVENING + '"]';
      assert.equal(await page.evaluate((s) => document.querySelector(s).classList.contains("is-open"), sel), false);
      const at = await page.evaluate((s) => { const b = document.querySelector(s + " .r-b").getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, sel);
      await page.mouse.click(at.x, at.y);
      assert.equal(await pn(page), 0, "gone at once");
      assert.equal(await jolted(page), false, "no jolt left on");
      await until(() => page.evaluate((s) => document.querySelector(s).classList.contains("is-open"), sel), "the row opens");
      await run(page, 3000);
      assert.equal(await pn(page), 0, "nothing fires afterwards");
    },
  },
  {
    name: "the page going out of sight ends it",
    async run({ page }) {
      await phone(page);
      await run(page, 800);
      assert.equal(await pn(page), 1);
      await setHidden(page, true);
      assert.equal(await pn(page), 0);
      assert.equal(await jolted(page), false);
    },
  },
  {
    name: "a return with a half-typed receipt kept up on Tickets, on a new trip day: it stays on Tickets and nothing plays",
    async run({ page }) {
      const be = await phone(page, { nowMs: jp("2037-12-11T23:50:00"), storage: { "mat.punch": D11 } });
      await page.click('#nav button[data-tab="tickets"]');
      await until(async () => (await onTab(page)) === "tickets", "Tickets shows");
      await page.click("#ring");
      await atRest(page, "#reg", { message: "the register opens" });
      for (const k of ["1", "2", "0", "0"]) await page.click('#pad .key[data-k="' + k + '"]');
      await expectText(page, "#xAmt", "¥1,200");
      // 00:21 on Dec 12: a new trip day and 31 minutes away, with the receipt kept.
      await awayFor(page, be, 31 * MIN);
      await run(page, 1);
      assert.equal(await page.evaluate(() => document.getElementById("reg").classList.contains("is-open")), true, "the receipt stays up");
      assert.equal(await onTab(page), "tickets", "still on Tickets");
      assert.equal(await pn(page), 0);
      await run(page, 3000);
      assert.equal(await pn(page), 0);
      assert.equal(await mark(page), D11, "the new day is not used up");
    },
  },
  {
    name: "the no-signal strip coming mid-moment moves today's ticket: the punch ends at once",
    async run({ page }) {
      await phone(page);
      await run(page, 900);
      assert.equal(await pn(page), 1);
      // The strip's height reaches Days through --net-h on the phone (js/views/net.js).
      await page.evaluate(() => document.getElementById("phone").style.setProperty("--net-h", "44px"));
      await until(async () => (await pn(page)) === 0, "the punch ends");
      assert.equal(await jolted(page), false);
      await run(page, 3000);
      assert.equal(await pn(page), 0);
    },
  },
  {
    name: "a throw after the layer is up leaves no copy behind and no error",
    async run({ page }) {
      await phone(page);
      // The hole is measured with a range after the layer is appended (js/views/punch.js holeAt).
      await page.evaluate(() => { document.createRange = () => { throw new Error("made-up failure"); }; });
      await run(page, 1);
      assert.equal(await pn(page), 0);
      assert.equal(await mark(page), "", "nothing started, nothing written");
      await run(page, 3000);
      assert.equal(await pn(page), 0);
    },
  },
  {
    name: "arrival beats the punch: on Day 2 with both due the board plays and the punch waits for the next open",
    async run({ page }) {
      await phone(page, { storage: { ...NONE, "mat.arrived": "" } });
      await run(page, 1);
      assert.equal(await page.evaluate(() => document.querySelectorAll(".arv").length), 1, "the board");
      assert.equal(await pn(page), 0, "no punch with it");
      assert.equal(await mark(page), "", "the punch's day is not used up");
      for (let i = 0; i < 150 && (await page.evaluate(() => !!document.querySelector(".arv"))); i++) await run(page, 100);
      assert.equal(await pn(page), 0, "nor after it");
      await page.reload();
      await started(page);
      await run(page, 1);
      assert.equal(await page.evaluate(() => document.querySelectorAll(".arv").length), 0);
      assert.equal(await pn(page), 1, "the next open: the punch");
      assert.equal(await mark(page), D11);
    },
  },
  {
    name: "Reduce Motion: no layer, never a jolt, the mark is written",
    async run({ page }) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await phone(page);
      await watchJolt(page);
      await run(page, 1);
      assert.equal(await pn(page), 0);
      await run(page, 3000);
      assert.equal(await pn(page), 0);
      assert.equal(await jolts(page), 0);
      assert.equal(await mark(page), D11);
    },
  },
  {
    name: "storage that cannot be read: no punch, no error",
    async run({ page }) {
      await page.addInitScript(() => {
        const get = Storage.prototype.getItem;
        Storage.prototype.getItem = function (k) {
          if (k === "mat.punch") throw new Error("no storage");
          return get.call(this, k);
        };
      });
      await phone(page);
      await run(page, 1);
      assert.equal(await pn(page), 0);
      await run(page, 3000);
    },
  },
  {
    name: "390 x 844: the copy on today's ticket, nothing sideways",
    async run({ page }) {
      await sized(page);
    },
  },
  {
    name: "320 x 568: the copy on today's ticket, nothing sideways",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      await sized(page);
    },
  },
  {
    name: "844 x 390: the copy on today's ticket, nothing sideways",
    viewport: { width: 844, height: 390 },
    async run({ page }) {
      await sized(page, "2B-844x390-1-punched");
    },
  },
  {
    name: "1440 x 900: the layer stays inside the Days pane",
    viewport: { width: 1440, height: 900 },
    mobile: false,
    async run({ page }) {
      await sized(page);
    },
  },
];
