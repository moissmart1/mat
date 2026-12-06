// The arrival board (effect 3B, js/views/arrival.js): on the first open in Japan a board opens over
// the top of Days, its cells flicker and lock, it holds, then it closes back to the strip. Once per
// phone (mat.arrived holds "clock"); laid over Days, nothing under it moves. Every name and time is made up.
// The page's clock is paused: the case moves it with page.clock.runFor, which runs the board's timers.
// Pictures are taken only when MAT_ARRIVAL_SHOTS names a folder.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { SEED, WITH_PLAN, makeBackend, ownKey, open, advance, until, atRest, text } = require("./helpers.cjs");

const SHOTS = process.env.MAT_ARRIVAL_SHOTS || "";
const DEC9 = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "fixtures", "dec9.json"), "utf8"));
const TWELVE = { ...SEED, ...DEC9 };
// 15:00 on Thu Dec 10 in Japan: the arrival day.
const ARRIVAL = Date.parse("2037-12-10T15:00:00+09:00");
const NEXTDAY = Date.parse("2037-12-11T09:30:00+09:00");
const DEC9_AM = Date.parse("2037-12-09T07:00:00-05:00");
const BEFORE = Date.parse("2037-11-21T19:00:00-05:00");
const DEC12 = Date.parse("2037-12-12T08:20:00+09:00");
const MIN = 60000;
const NONE = { "mat.arrived": "" };

async function shot(page, name, { lamp = false } = {}) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  // The page's own animations run on the real timeline: finish them (the lamp is held at its brightest).
  await page.evaluate((lampOn) => {
    for (const a of document.getAnimations()) {
      if (lampOn && a.animationName === "arvLamp") {
        a.pause();
        a.currentTime = 275;
      } else a.finish();
    }
  }, lamp);
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.screenshot({ path: path.join(SHOTS, name + ".png") });
}

const started = (page) => until(() => page.evaluate(() => !!globalThis.__matTest && globalThis.__matTest.started === true), "the start's open check has run");
async function phone(page, { seed = WITH_PLAN, nowMs = ARRIVAL, storage = NONE, tab = "days", count = 0, ...more } = {}) {
  const backend = makeBackend(seed, { now: nowMs });
  await open(page, { backend, nowMs, tab, storage: { "mat.where": "off", ...storage }, ...more });
  await started(page);
  if (count) await until(() => page.evaluate((n) => document.querySelectorAll("#rail .pg .tk").length === n, count), "the tickets draw");
  else await until(() => page.evaluate(() => document.querySelectorAll("#rail .tk").length > 0), "the tickets draw");
  return backend;
}
const arv = (page) => page.evaluate(() => document.querySelectorAll(".arv").length);
const mark = (page) => page.evaluate(() => localStorage.getItem("mat.arrived"));
const run = (page, ms) => page.clock.runFor(ms);
// Runs the page's clock in small steps until `check` (in the page) holds.
async function runTo(page, check, message) {
  for (let i = 0; i < 150; i++) {
    if (await page.evaluate(check)) return;
    await run(page, 100);
  }
  throw new Error(message);
}
// What the board says, group by group (the cells' hidden final words), and whether every cell has locked.
const words = (page) =>
  page.evaluate(() => {
    const t = (n) => [...n.querySelectorAll("i")].map((i) => i.textContent).join("").replace(/ /g, " ");
    const b = document.querySelector(".arv-b");
    if (!b) return null;
    const locked = [...b.querySelectorAll("u")].every((u) => u.textContent === u.previousSibling.textContent);
    return {
      row1: [...b.querySelectorAll(".arv-1 > span")].map(t),
      inv: t(b.querySelector(".arv-inv")),
      city: t(b.querySelector(".arv-city")),
      local: [t(b.querySelector(".is-local small")), t(b.querySelector(".is-local b"))],
      home: [t(b.querySelector(".is-home small")), t(b.querySelector(".is-home b"))],
      locked,
    };
  });
const under = (page) =>
  page.evaluate(() => {
    const r = (n) => { const b = n.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((x) => Math.round(x * 10) / 10).join(","); };
    const v = document.getElementById("vDays");
    const strip = [...document.querySelectorAll("#vDays .brd")].find((n) => n.getClientRects().length);
    return { strip: r(strip), left: document.getElementById("rail").scrollLeft, top: v.scrollTop, height: v.scrollHeight, ticket: r(document.querySelector("#rail .tk")) };
  });
const fits = (page) => page.evaluate(() => {
  const out = [];
  const b = document.querySelector(".arv-b");
  if (!b) return ["no board"];
  const br = b.getBoundingClientRect();
  for (const n of b.querySelectorAll(".arv-city, .arv-inv, .arv-c, .arv-1 > span")) {
    const r = n.getBoundingClientRect();
    if (r.right > br.right + 0.5 || r.left < br.left - 0.5) out.push("out " + n.className);
  }
  const row = b.querySelector(".arv-2").getBoundingClientRect();
  const city = b.querySelector(".arv-city").getBoundingClientRect();
  if (city.right > row.right + 0.5) out.push("city past its row");
  for (const n of b.querySelectorAll(".arv-city, .arv-c b, .arv-1 > span")) if (n.scrollWidth > n.clientWidth + 1) out.push("cut " + n.className);
  const t = b.querySelector(".arv-3").getBoundingClientRect();
  const a = b.querySelector(".is-local").getBoundingClientRect();
  const h = b.querySelector(".is-home").getBoundingClientRect();
  if (a.right > h.left + 0.5) out.push("clocks overlap");
  if (a.left < t.left - 0.5 || h.right > t.right + 0.5) out.push("clocks off their row");
  if (document.scrollingElement.scrollWidth > innerWidth) out.push("page sideways");
  return out;
});
const full = (page) => runTo(page, () => !!document.querySelector(".arv-b.is-full"), "the board comes to full");
const setHidden = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);

const { png } = require("./pictures.cjs");
const MOTIF = "plane";
const STAMP = { id: "s03", date: "2037-12-12", name_ja: "試3", name_en: "Testville Charlie", place: "Place Charlie", motif: MOTIF, ink: "ai", shape: "round" };

module.exports = [
  {
    name: "first open in Japan: the board opens over the strip, fills and locks, closes; mat.arrived holds clock",
    async run({ page }) {
      await phone(page);
      assert.equal(await arv(page), 1, "the board is over the strip");
      assert.equal(await page.evaluate(() => { const l = document.querySelector(".arv"); return l.getAttribute("aria-hidden") === "true" && l.inert; }), true);
      assert.equal(await mark(page), '["clock"]', "written when it starts");
      await shot(page, "3B-390x844-0-open");
      await runTo(page, () => document.querySelectorAll(".arv-city u.k").length > 0 && document.querySelectorAll(".arv-city u.k").length < 5, "the city flickers");
      await shot(page, "3B-390x844-1-flicker");
      await full(page);
      assert.deepEqual(await words(page), { row1: ["到着 ARRIVAL", "12.10 THU"], inv: "到着", city: "Tokyo", local: ["現地 Local", "15:00"], home: ["自宅 Home", "01:00"], locked: true });
      await shot(page, "3B-390x844-2-full", { lamp: true });
      await runTo(page, () => !document.querySelector(".arv"), "the board closes");
      await shot(page, "3B-390x844-3-strip");
      assert.equal(await mark(page), '["clock"]');
    },
  },
  {
    name: "the plain strip before it, for the pictures",
    async run({ page }) {
      await phone(page, { storage: { "mat.arrived": '["off"]' } });
      assert.equal(await arv(page), 0);
      await shot(page, "3B-before-390x844-days");
    },
  },
  {
    name: "once: a reload and a return after 31 minutes bring nothing",
    async run({ page }) {
      const be = await phone(page);
      await runTo(page, () => !document.querySelector(".arv"), "the board closes");
      await page.reload();
      await started(page);
      assert.equal(await arv(page), 0, "not after a reload");
      await setHidden(page, true);
      await advance(page, be, 31 * MIN);
      await setHidden(page, false);
      await run(page, 500);
      assert.equal(await arv(page), 0, "not after a return");
    },
  },
  {
    name: "nothing under it moves: the strip, the rail, the scroll place and today's ticket are the same before, during and after",
    async run({ page }) {
      const be = await phone(page, { storage: { "mat.arrived": '["off"]' } });
      const before = await under(page);
      await page.evaluate(() => localStorage.setItem("mat.arrived", ""));
      await setHidden(page, true);
      await advance(page, be, 31 * MIN);
      await setHidden(page, false);
      await until(async () => (await arv(page)) === 1, "the board plays on the return");
      assert.deepEqual(await under(page), before, "at the start");
      await runTo(page, () => document.querySelectorAll(".arv-city u.k").length > 0, "the city flickers");
      assert.deepEqual(await under(page), before, "mid-fill");
      await full(page);
      assert.deepEqual(await under(page), before, "full");
      await runTo(page, () => !document.querySelector(".arv"), "the board closes");
      assert.deepEqual(await under(page), before, "after");
    },
  },
  {
    name: "never before landing: Toronto time on the departure day and on the arrival day; the mark is not written",
    timezoneId: "America/Toronto",
    async run({ page }) {
      await phone(page, { seed: TWELVE, nowMs: DEC9_AM, count: 12 });
      assert.equal(await arv(page), 0, "at the departure airport");
      assert.equal(await mark(page), "");
      await page.reload();
      await started(page);
      assert.equal(await arv(page), 0);
    },
  },
  {
    name: "never on the arrival day while the phone is still on Toronto time",
    timezoneId: "America/Toronto",
    async run({ page }) {
      await phone(page, { seed: TWELVE, nowMs: Date.parse("2037-12-10T12:00:00+09:00"), count: 12 });
      assert.equal(await arv(page), 0);
      assert.equal(await mark(page), "");
    },
  },
  {
    name: "the fallback: a phone still on Toronto time gets it on its first open the day after the arrival day",
    timezoneId: "America/Toronto",
    async run({ page }) {
      await phone(page, { nowMs: NEXTDAY });
      assert.equal(await arv(page), 1);
      await full(page);
      assert.deepEqual((await words(page)).row1, ["到着 ARRIVAL", "12.11 FRI"]);
      assert.deepEqual((await words(page)).home, ["自宅 Home", "19:30"]);
    },
  },
  {
    name: "never on Money, never before the trip",
    async run({ page }) {
      await phone(page, { tab: "money" });
      assert.equal(await arv(page), 0, "on Money");
      assert.equal(await mark(page), "");
      await page.click('#nav button[data-tab="days"]');
      await run(page, 500);
      assert.equal(await arv(page), 0, "a tab change is not an open");
    },
  },
  {
    name: "never on Tickets: going to the Tickets tab and back is a tab change, not an open: no board, no mark",
    async run({ page }) {
      const be = makeBackend(WITH_PLAN, { now: DEC12 });
      const r = await be.fake({ key: "test-key", actor: "Mika", action: "addTicket", args: { ticket: { id: "tkt3b000001", stop: "planstop1203", who: "", seat: "", page: 1, mime: "image/png", w: 120, h: 120, data: png(120, 120, 77) } } });
      assert.equal(r.ok, true, r.message);
      await open(page, { backend: be, nowMs: DEC12, tab: "days", storage: { "mat.where": "off" } });
      await started(page);
      await page.evaluate(() => localStorage.setItem("mat.arrived", ""));
      await page.click('#nav button[data-tab="tickets"]');
      await until(() => page.evaluate(() => !!document.querySelector('#nav button[data-tab="tickets"].is-active')), "Tickets is showing");
      await run(page, 500);
      assert.equal(await arv(page), 0, "on Tickets");
      await page.click('#nav button[data-tab="days"]');
      await run(page, 500);
      assert.equal(await arv(page), 0, "back on Days");
      assert.equal(await mark(page), "");
    },
  },
  {
    name: "never mid-use: a tap before the start has settled keeps the board down and the mark unwritten",
    async run({ page }) {
      await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.dispatchEvent(new Event("pointerdown"))));
      await phone(page);
      await run(page, 500);
      assert.equal(await arv(page), 0);
      assert.equal(await mark(page), "");
    },
  },
  {
    name: "never before the trip",
    timezoneId: "America/Toronto",
    async run({ page }) {
      await phone(page, { nowMs: BEFORE });
      assert.equal(await arv(page), 0);
      assert.equal(await mark(page), "");
    },
  },
  {
    name: "with the day's stamp up: nothing under the stamp; put it down and the board plays",
    async run({ page }) {
      const be = makeBackend(WITH_PLAN, { now: DEC12 });
      be.fake.tables.StampDefs.push({ ...STAMP });
      await open(page, { backend: be, own: "Mika", nowMs: DEC12, tab: "days", pop: true, storage: { ...NONE, "mat.where": "off" } });
      await started(page);
      await atRest(page, "#spop", { message: "the stamp comes up" });
      assert.equal(await arv(page), 0, "not under the stamp");
      assert.equal(await mark(page), "", "not marked yet");
      await page.click("#spopLater");
      await until(async () => (await arv(page)) === 1, "the board plays once the stamp is down");
      assert.equal(await mark(page), '["clock"]');
    },
  },
  {
    name: "a tap ends it at once and still lands; nothing fires afterwards",
    async run({ page }) {
      await phone(page);
      await run(page, 1200);
      assert.equal(await arv(page), 1);
      const at = await page.evaluate(() => { const b = document.querySelector("#rail .tk").getBoundingClientRect(); return { x: b.left + b.width / 2, y: Math.max(b.top + 20, 330) }; });
      // The listener is in place before the tap (an unawaited evaluate could land after the click under load,
      // and its promise would then never settle).
      await page.evaluate(() => {
        globalThis.__arvHit = false;
        document.addEventListener("click", (e) => (globalThis.__arvHit = !!e.target), { once: true, capture: true });
      });
      await page.mouse.click(at.x, at.y);
      assert.equal(await page.evaluate(() => globalThis.__arvHit), true, "the tap reached the page under it");
      assert.equal(await arv(page), 0, "gone");
      await run(page, 9000);
      assert.equal(await arv(page), 0);
    },
  },
  {
    name: "the page going out of sight ends it",
    async run({ page }) {
      await phone(page);
      await run(page, 800);
      assert.equal(await arv(page), 1);
      await setHidden(page, true);
      assert.equal(await arv(page), 0);
      await run(page, 9000);
    },
  },
  {
    name: "Reduce Motion: no board, the mark is written, the strip as always",
    async run({ page }) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await phone(page);
      assert.equal(await arv(page), 0);
      assert.equal(await mark(page), '["clock"]');
    },
  },
  {
    name: "storage that cannot be read: no board, no error",
    async run({ page }) {
      await phone(page, { storage: { "mat.arrived": "{not json" } });
      assert.equal(await arv(page), 0);
    },
  },
  {
    name: "390 x 844 full: nothing cut off, nothing sideways",
    async run({ page }) {
      await phone(page);
      await full(page);
      assert.deepEqual(await fits(page), []);
    },
  },
  {
    name: "320 x 568 full: the city and both clocks fit on their rows",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      await phone(page);
      await full(page);
      assert.deepEqual(await fits(page), []);
      await shot(page, "3B-320x568-2-full", { lamp: true });
    },
  },
  {
    name: "844 x 390 full: fits",
    viewport: { width: 844, height: 390 },
    async run({ page }) {
      await phone(page);
      await full(page);
      assert.deepEqual(await fits(page), []);
      await shot(page, "3B-844x390-2-full", { lamp: true });
    },
  },
  {
    name: "1440 x 900: inside the Days pane",
    viewport: { width: 1440, height: 900 },
    mobile: false,
    async run({ page }) {
      await phone(page);
      await full(page);
      assert.deepEqual(await fits(page), []);
      const inside = await page.evaluate(() => { const d = document.getElementById("vDays").getBoundingClientRect(); const a = document.querySelector(".arv").getBoundingClientRect(); return a.left >= d.left - 0.5 && a.right <= d.right + 0.5; });
      assert.equal(inside, true);
    },
  },
];
