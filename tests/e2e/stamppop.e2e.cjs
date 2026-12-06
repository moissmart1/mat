// The stamp that comes up when MAT is opened (version 51, look C): stamp zero,
// the book's first stamp and the answer to Mika's roll call, until it is pressed;
// on a trip day, that day's stamp the same way. Eleven day stamps (Dec 10 to 20)
// and the issue stamp, every name invented. The fake backend runs the real
// backend code, so a press is a row in its Stamps tab.
//
// Nov 28 23:00 in Japan is Nov 28 09:00 in Toronto: before the trip, a stamp
// pressed then is dated Nov 28. Dec 12 08:20 in Japan is the trip's third day.
// Pictures are taken only when MAT_SPOP_SHOTS names a folder (390 x 844, as
// built-*.png).

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { WITH_PLAN, makeBackend, ownKey, open, advance, until, atRest, text, expectText, visible } = require("./helpers.cjs");
const { png } = require("./pictures.cjs");
const { geoStub, HERE } = require("./geostub.cjs");

const HOUR = 3600000;
const MIN = 60000;
const FIRST = Date.parse("2037-12-10T00:00:00+09:00");
const NOV28 = Date.parse("2037-11-28T23:00:00+09:00");
const DEC12 = Date.parse("2037-12-12T08:20:00+09:00");
const MOTIF = ["record", "sake", "tower", "lamp", "books", "snow", "mountain", "lantern", "onsen", "temple", "plane"];
const INK = ["ai", "shu", "matsu"];
const NAME = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliet", "Kilo"];
const DEFS = [
  ...MOTIF.map((motif, i) => ({
    id: "s" + String(i + 1).padStart(2, "0"),
    date: new Date(FIRST + i * 24 * HOUR + 9 * HOUR).toISOString().slice(0, 10),
    name_ja: "試" + (i + 1),
    name_en: "Testville " + NAME[i],
    place: "Place " + NAME[i],
    motif,
    ink: INK[i % 3],
    shape: i % 4 === 3 ? "square" : "round",
  })),
  { id: "iss", date: "", name_ja: "発行", name_en: "Issued", place: "", motif: "crest", ink: "shu", shape: "round" },
];
const TODAY = "s03"; // Dec 12

const SHOTS = process.env.MAT_SPOP_SHOTS || "";
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  // The landing's animation runs on the real timeline: finish it, then let the wet ink dry on the page's clock.
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
  await page.clock.fastForward(900);
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.screenshot({ path: path.join(SHOTS, "built-" + name + ".png") });
}

function backendWith({ defs = DEFS, nowMs = NOV28, seed = WITH_PLAN } = {}) {
  const be = makeBackend(seed, { now: nowMs });
  for (const d of defs) be.fake.tables.StampDefs.push({ ...d });
  return be;
}

// The page is opened as `who` on their own link, with the pop-up on, and the start has settled.
async function phone(page, be, { who = "Aron", nowMs = NOV28, how = "1", storage = {}, tab = "days" } = {}) {
  await open(page, { backend: be, own: who, nowMs, tab, how, storage, pop: true });
  await until(() => page.evaluate(() => globalThis.__matTest.store.state.status === "ready"), "the trip loads");
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .tk").length > 0), "the tickets draw");
  await idle(page);
}
const idle = (page) => page.evaluate(() => globalThis.__matTest.store.idle());
// Nothing came up: the start's open check has run (app.js sets __matTest.started beside the fake backend), and no stamp is up.
const quiet = async (page) => {
  await until(() => page.evaluate(() => !!globalThis.__matTest && globalThis.__matTest.started === true), "the start's open check has run");
  await idle(page);
  assert.equal(await page.evaluate(() => document.getElementById("spop").classList.contains("is-open")), false, "no stamp comes up");
};
const up = (page) => atRest(page, "#spop", { message: "the stamp comes up" });
const shut = (page) => atRest(page, "#spop", { open: false, message: "the stamp goes down" });
const isUp = (page) => page.evaluate(() => document.getElementById("spop").classList.contains("is-open"));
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
const presses = (be) => be.requests.filter((r) => r.action === "pressStamp");
const stampsDrawn = (page) => page.locator("#spopWell .bk-st").count();
const pressAs = (be, who, def, at, extra = {}) => be.fake({ key: ownKey(be, who), action: "pressStamp", args: { def, at: new Date(at).toISOString(), seed: 4242, ...extra } });
const aronStamps = (be) => be.fake.tables.Stamps.filter((r) => r.who === "Aron");
const focusId = (page) => page.evaluate(() => document.activeElement && document.activeElement.id);
// A backend with a picture ticket on Shibuya Sky (Dec 12, 14:00), so the Tickets tab and the next-ticket slot exist.
async function withTicket(nowMs, { untimed = false } = {}) {
  const seed = untimed ? { ...WITH_PLAN, stops: WITH_PLAN.stops.map((x) => (x.id === "planstop1203" ? { ...x, time: "" } : x)) } : WITH_PLAN;
  const be = backendWith({ nowMs, seed });
  const ticket = { id: "tkt51000001", stop: "planstop1203", who: "", seat: "", page: 1, mime: "image/png", w: 120, h: 120, data: png(120, 120, 77) };
  const r = await be.fake({ key: "test-key", actor: "Mika", action: "addTicket", args: { ticket } });
  assert.equal(r.ok, true, r.message);
  return be;
}
const sayText = (page) => text(page, "#spopSay");

module.exports = [
  {
    name: "Aron, Nov 28: stamp zero is up with focus on the ring; Not now closes it; a reload, or 31 minutes away, brings it back; a tab change and 5 minutes away do not",
    async run({ page }) {
      const be = backendWith();
      await phone(page, be);
      await up(page);
      assert.equal(await focusId(page), "spop", "focus is on the dialog, so no ring is drawn round the press button");
      assert.equal(await page.getAttribute("#spop", "aria-label"), "Roll call");
      assert.equal(await text(page, ".rcc-top"), "点呼Roll callNot now");
      assert.equal(await text(page, "#spopNo"), "No. 0 · before we go");
      assert.equal(await text(page, "#spopPress"), "出発PRESSDeparture stamp");
      assert.equal(await text(page, "#spopCap"), "The first stamp in your bookPress it and Mika knows you’re in.");
      await expectText(page, "#spopSay", "Mika is checking that everyone has MAT working before the trip.This phone is ready for no signal.");
      assert.equal(await page.locator("#spopSay .lamp").count(), 1, "the lamp");
      assert.equal(await visible(page, "#spopToday"), false, "no Today row on stamp zero");
      const sizes = await page.evaluate(() => ["spopPress", "spopLater"].map((i) => { const r = document.getElementById(i).getBoundingClientRect(); return [r.width, r.height]; }));
      for (const [w, h] of sizes) assert.ok(w >= 44 && h >= 44, "a 44 px target: " + w + " x " + h);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await shot(page, "open");
      // Not now: down until the next open; nothing is stored, nothing sent.
      await page.click("#spopLater");
      await shut(page);
      assert.equal(presses(be).length, 0);
      assert.equal(await page.evaluate(() => document.getElementById("spop").inert), true);
      // A tab change is not an open.
      await page.click('#nav button[data-tab="money"]');
      await page.click('#nav button[data-tab="days"]');
      await quiet(page);
      // Five minutes away is not an open either.
      await awayFor(page, be, 5 * MIN);
      await quiet(page);
      // 31 minutes is.
      await awayFor(page, be, 31 * MIN);
      await up(page);
      assert.equal(await focusId(page), "spop", "focus is on the dialog, so no ring is drawn round the press button");
      // Escape closes it, as does the scrim.
      await page.keyboard.press("Escape");
      await shut(page);
      await page.reload();
      await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the trip loads again");
      await up(page);
      await page.click("#spopScrim", { position: { x: 20, y: 20 } });
      await shut(page);
      assert.equal(aronStamps(be).length, 0, "nothing was pressed");
    },
  },
  {
    name: "the press: the departure stamp is drawn with the name and the day, the words change, the Stamps tab has the row, the book shows it held (1 of 12); Done closes it; a reload brings nothing",
    async run({ page }) {
      const be = backendWith();
      await phone(page, be);
      await up(page);
      await page.click("#spopPress");
      await until(() => stampsDrawn(page).then((n) => n === 1), "the stamp is drawn");
      await idle(page);
      assert.equal(await page.locator("#spopPress").count(), 0, "the ring is gone");
      const drawn = await page.evaluate(() => document.querySelector("#spopWell svg").textContent);
      assert.match(drawn, /ARON/);
      assert.match(drawn, /11\.28/);
      assert.match(drawn, /出発/);
      assert.match(drawn, /JAPAN 2037/);
      assert.equal(await text(page, "#spopCap"), "Stamped Nov 28The first stamp in your book. Eleven more wait in Japan.");
      await expectText(page, "#spopSay", "You’re in, Aron. Mika’s roll call shows your stamp, and this won’t come up again.This phone is ready for no signal.");
      assert.equal(await text(page, ".rcc-top button"), "Done");
      assert.equal(await text(page, ".rcc-done"), "Done");
      assert.equal(await focusId(page), "");
      assert.equal(await page.evaluate(() => document.activeElement.className), "rcc-done");
      assert.equal(await isUp(page), true, "it never closes by itself");
      assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("spopWell")).getPropertyValue("--rot") !== ""), true, "the stamp's own tilt");
      assert.equal(await page.evaluate(() => document.querySelector(".rcc-done").getBoundingClientRect().height >= 44), true);
      await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
      const fit = await page.evaluate(() => { const w = document.getElementById("spopWell").getBoundingClientRect(); const r = document.querySelector("#spopWell svg").getBoundingClientRect(); return { dx: Math.max(w.left - r.left, r.right - w.right), dy: Math.max(w.top - r.top, r.bottom - w.bottom), w: w.width }; });
      assert.ok(fit.dx <= fit.w * 0.12 && fit.dy <= fit.w * 0.12, "the landed stamp is within its well (a tilt may overhang a little): " + JSON.stringify(fit));
      await shot(page, "press");
      const rows = aronStamps(be);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].def, "iss");
      assert.equal(presses(be).length, 1);
      assert.deepEqual(Object.keys(presses(be)[0].args).sort(), ["at", "def", "seed"], "no position, no here");
      await page.click(".rcc-done");
      await shut(page);
      // The book shows it held.
      await page.click("#stampBtn");
      await atRest(page, "#book", { message: "the book opens" });
      assert.equal(await text(page, "#bookN"), "1 of 12");
      assert.equal(await page.locator('#bookGrid .bk-cell[data-def="iss"].is-have').count(), 1);
      assert.match(await page.evaluate(() => document.querySelector('#bookGrid .bk-cell[data-def="iss"] svg').textContent), /ARON/, "the book draws the same departure stamp");
      await page.click("#bookDone");
      await atRest(page, "#book", { open: false });
      // A reload: pressed once, never again; nor after 31 minutes away.
      await page.reload();
      await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the trip loads again");
      await quiet(page);
      await awayFor(page, be, 31 * MIN);
      await quiet(page);
    },
  },
  {
    name: "a press with no signal lands at once and is queued; the words say Mika sees it later; a reload brings nothing; with signal back the row arrives",
    async run({ page }) {
      const be = backendWith();
      await phone(page, be);
      await up(page);
      be.failWith = "network";
      await page.click("#spopPress");
      await until(() => stampsDrawn(page).then((n) => n === 1), "shown at once");
      await idle(page);
      await expectText(page, "#spopSay", "You’re in, Aron. Mika sees it when this phone next has signal.This phone is ready for no signal.");
      assert.equal(be.fake.tables.Stamps.length, 0);
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("mat.queue")).length), 1);
      await page.click(".rcc-done");
      await shut(page);
      await page.reload();
      await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the kept trip shows with no signal");
      await quiet(page);
      be.failWith = null;
      await page.evaluate(() => globalThis.__matTest.store.flush());
      await idle(page);
      assert.equal(aronStamps(be).length, 1);
      await quiet(page);
    },
  },
  {
    name: "Mika's link on Nov 28: nothing comes up (he calls the roll)",
    async run({ page }) {
      const be = backendWith();
      await phone(page, be, { who: "Mika" });
      await quiet(page);
      await awayFor(page, be, 31 * MIN);
      await quiet(page);
    },
  },
  {
    name: "Mika's link on Dec 12: today's stamp comes up, stamp zero never",
    async run({ page }) {
      const be = backendWith({ nowMs: DEC12 });
      await pressAs(be, "Tess", TODAY, DEC12 - 20 * MIN);
      await phone(page, be, { who: "Mika", nowMs: DEC12 });
      await up(page);
      assert.equal(await page.getAttribute("#spop", "aria-label"), "Today’s stamp");
      assert.equal(await page.evaluate(() => document.getElementById("spop").classList.contains("is-day")), true);
      assert.equal(await text(page, ".rcc-top"), "今日Today’s stampNot now");
      assert.equal(await text(page, "#spopNo"), "No. 3 · Sat Dec 12");
      assert.equal(await text(page, "#spopPress"), "12PRESSPlace Charlie");
      assert.equal(await page.getAttribute("#spopPress", "aria-label"), "Press the stamp for Dec 12");
      assert.equal(await text(page, "#spopCap"), "Dec 12 · Place CharlieToday’s stamp. It closes tonight.");
      assert.equal(await text(page, "#spopSay"), "One stamp a day, pressed on the day, in the place.");
      assert.equal(await page.locator("#spopSay .lamp").count(), 0, "no ready line on a day's stamp");
      assert.equal(await text(page, "#spopTH"), "今日 Today");
      const who = await page.evaluate(() => [...document.querySelectorAll("#spopWho .bk-p")].map((p) => p.querySelector("b").textContent + "|" + p.querySelector("span i").textContent));
      assert.deepEqual(who, ["You|not yet", "Aron|not yet", "Tess|08:00"]);
      await shot(page, "day");
      await page.click("#spopPress");
      await until(() => stampsDrawn(page).then((n) => n === 1), "the stamp is drawn");
      await idle(page);
      assert.equal(await text(page, "#spopCap"), "Place Charlie · pressed 08:20" + "1 of 12 in your book.");
      const mika = await page.evaluate(() => document.querySelector("#spopWho .bk-p b").parentElement.querySelector("i").textContent);
      assert.equal(mika, "08:20");
      assert.equal(await page.locator("#spopWell .chop").count(), 0, "no position: no chop");
      assert.deepEqual(Object.keys(presses(be)[0].args).sort(), ["at", "def", "seed"]);
      await page.click(".rcc-done");
      await shut(page);
      await quiet(page);
    },
  },
  {
    name: "a phone at home on Toronto time presses the departure stamp the afternoon before: dated by the phone's own day, not Japan's next one (#175)",
    timezoneId: "America/Toronto",
    async run({ page }) {
      // Dec 8 15:00 in Toronto is Dec 9 05:00 in Japan, still before the trip's first day (stamp zero comes up only then, #183).
      const AT_HOME = Date.parse("2037-12-08T15:00:00-05:00");
      const be = backendWith({ nowMs: AT_HOME });
      await phone(page, be, { nowMs: AT_HOME });
      await up(page);
      assert.equal(await page.getAttribute("#spop", "aria-label"), "Roll call");
      await page.click("#spopPress");
      await until(() => stampsDrawn(page).then((n) => n === 1), "the stamp is drawn");
      await idle(page);
      assert.match(await page.evaluate(() => document.querySelector("#spopWell svg").textContent), /ARON ・ 12\.08 ・/);
      assert.equal(await text(page, "#spopCap"), "Stamped Dec 8The first stamp in your book. Eleven more wait in Japan.");
      await page.click(".rcc-done");
      await shut(page);
    },
  },
  {
    name: "Aron on Dec 12, stamp zero never pressed: today's stamp comes up, never stamp zero (#183); stamp zero waits in the book, where a press still lands",
    async run({ page }) {
      const be = backendWith({ nowMs: DEC12 });
      await pressAs(be, "Mika", TODAY, DEC12 - 18 * MIN);
      await phone(page, be, { nowMs: DEC12 });
      await up(page);
      assert.equal(await page.getAttribute("#spop", "aria-label"), "Today’s stamp");
      const who = await page.evaluate(() => [...document.querySelectorAll("#spopWho .bk-p")].map((p) => p.querySelector("b").textContent + "|" + p.querySelector("span i").textContent));
      assert.deepEqual(who, ["Mika|08:02", "You|not yet", "Tess|not yet"]);
      await page.click("#spopLater");
      await shut(page);
      assert.equal(aronStamps(be).length, 0, "Not now pressed nothing");
      // Today's was put off, and on the trip stamp zero does not come up at an open.
      await awayFor(page, be, 31 * MIN);
      await quiet(page);
      // It waits in the book, where it can still be pressed.
      await page.click("#stampBtn");
      await atRest(page, "#book", { message: "the book opens" });
      await page.click('#bookGrid .bk-cell[data-def="iss"]');
      await until(() => aronStamps(be).some((r) => r.def === "iss"), "the book's press of stamp zero lands");
      assert.equal(await isUp(page), false);
    },
  },
  {
    name: "Not now leaves today's stamp in its row across opens; tomorrow's stamp comes up",
    async run({ page }) {
      const be = backendWith({ nowMs: DEC12 });
      await phone(page, be, { who: "Mika", nowMs: DEC12 });
      await up(page);
      await page.click("#spopLater");
      await shut(page);
      await awayFor(page, be, 30 * MIN);
      await quiet(page);
      await page.reload();
      await quiet(page);
      await page.getByRole("button", { name: /Today’s stamp is open/ }).click();
      await atRest(page, "#book");
      assert.equal(await page.locator('#bookGrid .bk-cell[data-def="' + TODAY + '"].is-have').count(), 0);
      await page.click("#bookDone");
      await awayFor(page, be, 24 * HOUR);
      await up(page);
      assert.equal(await page.getAttribute("#spopPress", "aria-label"), "Press the stamp for Dec 13");
      assert.equal(presses(be).length, 0);
    },
  },
  {
    name: "a pressed roll call left over Money stays on a short return; at 30 minutes it opens on Days",
    async run({ page }) {
      // Before the trip (#183: stamp zero comes up only then): Dec 9 at 08:20, the next day's stamp a day later.
      const be = backendWith({ nowMs: DEC12 - 3 * 24 * HOUR });
      await phone(page, be, { nowMs: DEC12 - 3 * 24 * HOUR, tab: "money" });
      await up(page);
      await page.click("#spopPress");
      await idle(page);
      await awayFor(page, be, 29 * MIN);
      assert.equal(await visible(page, ".rcc-done"), true);
      await awayFor(page, be, 30 * MIN);
      await quiet(page);
      assert.equal(await page.getAttribute('#nav button[data-tab="days"]', "aria-current"), "page");
      assert.deepEqual(aronStamps(be).map((r) => r.def), ["iss"]);
      await awayFor(page, be, 24 * HOUR);
      await up(page);
      assert.equal(await page.getAttribute("#spopPress", "aria-label"), "Press the stamp for Dec 10");
    },
  },
  {
    name: "the day's stamp pressed with the phone in the place draws the chop and sends here: true; elsewhere, neither",
    async run({ page }) {
      const seed = JSON.parse(JSON.stringify(WITH_PLAN));
      Object.assign(seed.days["2037-12-12"], { lat: String(HERE.lat - 9000 / 111195), lng: "135.7700" });
      const be = backendWith({ nowMs: DEC12, seed });
      await pressAs(be, "Aron", "iss", DEC12 - HOUR);
      await geoStub(page, {});
      await phone(page, be, { nowMs: DEC12, storage: { "mat.where": "on" }, who: "Aron" });
      await up(page);
      await until(() => page.evaluate(() => window.__geoCalls.length > 0), "the phone was asked");
      await idle(page);
      await page.click("#spopPress");
      await until(() => page.locator("#spopWell .chop").count().then((n) => n === 1), "the chop is on the stamp");
      await idle(page);
      const req = presses(be).at(-1);
      assert.deepEqual(Object.keys(req.args).sort(), ["at", "def", "here", "seed"]);
      assert.equal(req.args.here, true);
      assert.equal(be.fake.tables.Stamps.find((r) => r.def === TODAY).here, "yes");
      assert.equal(await text(page, "#spopCap"), "Place Charlie · pressed 08:20" + "Pressed in Place Charlie. 2 of 12 in your book.");
      assert.equal(JSON.stringify(be.requests).includes(String(HERE.lat).slice(0, 7)), false, "where never leaves the phone");
      await shot(page, "day-press");
    },
  },
  {
    name: "the day's stamp pressed elsewhere: no chop, nothing but the press sent",
    async run({ page }) {
      const seed = JSON.parse(JSON.stringify(WITH_PLAN));
      Object.assign(seed.days["2037-12-12"], { lat: "35.0", lng: "139.0" });
      const be = backendWith({ nowMs: DEC12, seed });
      await pressAs(be, "Aron", "iss", DEC12 - HOUR);
      await geoStub(page, {});
      await phone(page, be, { nowMs: DEC12, storage: { "mat.where": "on" } });
      await up(page);
      await until(() => page.evaluate(() => window.__geoCalls.length > 0), "the phone was asked");
      await idle(page);
      await page.click("#spopPress");
      await until(() => stampsDrawn(page).then((n) => n === 1), "the stamp is drawn");
      await idle(page);
      assert.equal(await page.locator("#spopWell .chop").count(), 0);
      assert.deepEqual(Object.keys(presses(be).at(-1).args).sort(), ["at", "def", "seed"]);
      assert.equal(await text(page, "#spopCap"), "Place Charlie · pressed 08:20" + "2 of 12 in your book.");
    },
  },
  {
    name: "a day with no stamp in the book brings nothing up (stamp zero pressed): Dec 12's row dropped",
    async run({ page }) {
      const be = backendWith({ nowMs: DEC12, defs: DEFS.filter((d) => d.id !== TODAY) });
      await pressAs(be, "Aron", "iss", DEC12 - HOUR);
      await phone(page, be, { nowMs: DEC12 });
      await quiet(page);
      await awayFor(page, be, 31 * MIN);
      await quiet(page);
    },
  },
  {
    name: "pressed on another phone while this one shows the ring: this one closes itself at its next look",
    async run({ page, newPhone }) {
      const be = backendWith();
      await phone(page, be);
      await up(page);
      const other = await newPhone();
      await open(other, { backend: be, own: "Aron", nowMs: NOV28, tab: "days", pop: true });
      await up(other);
      await other.click("#spopPress");
      await until(() => be.fake.tables.Stamps.length === 1, "the other phone's press lands");
      assert.equal(await isUp(page), true, "not yet looked");
      await advance(page, be, 21000);
      await shut(page);
      assert.equal(aronStamps(be).length, 1, "one press only");
    },
  },
  {
    name: "never over something else: You open at a return; it comes at the next open (the how-this-works sheet no longer opens by itself, #97)",
    async run({ page }) {
      const be = backendWith();
      await phone(page, be, { how: null });
      await up(page);
      await page.click("#spopLater");
      await shut(page);
      await quiet(page);
      // You open: a return after 31 minutes brings nothing (that new open then puts You away, #161).
      await page.click("#youBtn");
      await atRest(page, "#you", { message: "You opens" });
      await awayFor(page, be, 31 * MIN);
      await quiet(page);
      await atRest(page, "#you", { open: false, message: "You is put away at the new open (#161)" });
      // The next open, with nothing up.
      await awayFor(page, be, 31 * MIN);
      await up(page);
    },
  },
  {
    name: "a press from the pop-up and a press in the book leave the same row in Stamps",
    async run({ page, newPhone }) {
      const be = backendWith();
      await phone(page, be);
      await up(page);
      await page.click("#spopPress");
      await until(() => be.fake.tables.Stamps.length === 1, "the pop-up's press lands");
      const other = await newPhone();
      const be2 = backendWith();
      await open(other, { backend: be2, own: "Aron", nowMs: NOV28, tab: "days" });
      await until(() => other.evaluate(() => document.querySelectorAll("#rail .tk").length > 0), "the tickets draw");
      await other.click("#stampBtn");
      await atRest(other, "#book", { message: "the book opens" });
      await other.click('#bookGrid .bk-cell[data-def="iss"]');
      await until(() => be2.fake.tables.Stamps.length === 1, "the book's press lands");
      const [a, b] = [be.fake.tables.Stamps[0], be2.fake.tables.Stamps[0]];
      assert.deepEqual(Object.keys(a), Object.keys(b));
      for (const k of Object.keys(a)) if (!["at", "seed", "id"].includes(k)) assert.equal(a[k], b[k], k);
      assert.deepEqual(Object.keys(presses(be)[0].args).sort(), Object.keys(presses(be2)[0].args).sort());
    },
  },
  {
    name: "a name holding markup shows as text on both stamps",
    async run({ page }) {
      const odd = DEFS.map((d) => (d.id === "iss" ? { ...d, name_en: "<img src=x onerror=window.__pwn=1>", name_ja: "<b>x</b>" } : d.id === TODAY ? { ...d, place: "<i>p</i>", name_en: "<img src=y onerror=window.__pwn=1>" } : d));
      // Stamp zero before the trip (#183), Dec 12's stamp three days later.
      const be = backendWith({ defs: odd, nowMs: DEC12 - 3 * 24 * HOUR });
      await phone(page, be, { nowMs: DEC12 - 3 * 24 * HOUR });
      await up(page);
      assert.equal(await text(page, "#spopPress"), "出発PRESSDeparture stamp", "stamp zero's words are fixed, whatever the Sheet row says");
      assert.equal(await page.getAttribute("#spopPress", "aria-label"), "Press the departure stamp");
      await page.click("#spopPress");
      await until(() => stampsDrawn(page).then((n) => n === 1), "the stamp is drawn");
      await page.click(".rcc-done");
      await shut(page);
      await awayFor(page, be, 3 * 24 * HOUR);
      await up(page);
      assert.equal(await text(page, "#spopCap"), "Dec 12 · <i>p</i>Today’s stamp. It closes tonight.");
      await page.click("#spopPress");
      await until(() => stampsDrawn(page).then((n) => n === 1), "the day's stamp is drawn");
      assert.equal(await page.evaluate(() => document.querySelectorAll("#spop img, #spop i > i, #spop b > b").length), 0);
      assert.equal(await page.evaluate(() => window.__pwn === undefined), true);
    },
  },
  {
    name: "never mid-use: a slow first load, the person taps a tab meanwhile; this open shows nothing",
    async run({ page }) {
      const be = backendWith();
      await phone(page, be);
      await up(page);
      await page.click("#spopLater");
      await shut(page);
      // Hold the next load: the kept trip shows at once, the load waits.
      const real = be.handle;
      let release;
      const gate = new Promise((r) => (release = r));
      be.handle = async (body) => {
        if (body && body.action === "load") await gate;
        return real(body);
      };
      await page.reload();
      await until(() => page.evaluate(() => !!globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the kept trip shows while the load waits");
      assert.equal(await page.evaluate(() => globalThis.__matTest.started === true), false, "the start has not settled");
      await page.click('#nav button[data-tab="money"]');
      release();
      await quiet(page);
      // The next open, with no touch before it, does come.
      await awayFor(page, be, 31 * MIN);
      await up(page);
    },
  },
  {
    name: "never mid-use, control: the same slow load with nobody touching brings the stamp when the start settles",
    async run({ page }) {
      const be = backendWith();
      await phone(page, be);
      await up(page);
      await page.click("#spopLater");
      await shut(page);
      const real = be.handle;
      let release;
      const gate = new Promise((r) => (release = r));
      be.handle = async (body) => {
        if (body && body.action === "load") await gate;
        return real(body);
      };
      await page.reload();
      await until(() => page.evaluate(() => !!globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the kept trip shows while the load waits");
      release();
      await up(page);
    },
  },
  {
    name: "never over the tickets: the Tickets tab showing at a 31-minute return, nothing; back on Days at the next, the stamp",
    async run({ page }) {
      // Dec 11 at 23:50: Not now puts off Dec 11's stamp; the returns are on Dec 12, whose stamp is due
      // (on the trip stamp zero no longer comes up, #183, so the day's stamp is what is tried).
      const late = Date.parse("2037-12-11T23:50:00+09:00");
      const be = await withTicket(late);
      await phone(page, be, { who: "Aron", nowMs: late });
      await up(page);
      await page.click("#spopLater");
      await shut(page);
      await until(() => visible(page, "#ticketsBtn"), "the Tickets key shows");
      await page.click("#ticketsBtn");
      await awayFor(page, be, 31 * MIN);
      await quiet(page);
      await page.click('#nav button[data-tab="days"]');
      await awayFor(page, be, 31 * MIN);
      await up(page);
      assert.equal(await page.getAttribute("#spopPress", "aria-label"), "Press the stamp for Dec 12");
    },
  },
  {
    name: "never over the next ticket: a ticket 2 hours away, nothing; the same ticket 5 hours away, the stamp",
    async run({ page, newPhone }) {
      const noon = Date.parse("2037-12-12T12:00:00+09:00"); // Shibuya Sky is at 14:00
      const be = await withTicket(noon);
      await phone(page, be, { who: "Mika", nowMs: noon });
      await quiet(page);
      assert.equal(await page.evaluate(() => document.querySelectorAll(".ntk").length > 0 && getComputedStyle(document.querySelector(".ntk")).display !== "none"), true, "the next-ticket slot is showing the ticket");
      await awayFor(page, be, 31 * MIN);
      await quiet(page);
      const early = await newPhone();
      const be2 = await withTicket(DEC12);
      await phone(early, be2, { who: "Mika", nowMs: DEC12 });
      await up(early);
    },
  },
  {
    name: "never over the next ticket: a day pass with no time keeps the stamp down all that day; a timed ticket past its time that is still the next one does too",
    async run({ page, newPhone }) {
      const pass = await withTicket(DEC12, { untimed: true });
      await phone(page, pass, { who: "Mika", nowMs: DEC12 });
      await quiet(page);
      assert.equal(await page.evaluate(() => document.querySelectorAll(".ntk").length > 0 && getComputedStyle(document.querySelector(".ntk")).display !== "none"), true, "the slot shows the day pass");
      await awayFor(page, pass, 31 * MIN);
      await quiet(page);
      // 14:20: Shibuya Sky (14:00) is 20 minutes past its time and still the next ticket (a started stop stays next for 30 minutes).
      const late = Date.parse("2037-12-12T14:20:00+09:00");
      const be = await withTicket(late);
      const p2 = await newPhone();
      await phone(p2, be, { who: "Mika", nowMs: late });
      await quiet(p2);
      assert.equal(await p2.evaluate(() => document.querySelectorAll(".ntk").length > 0 && getComputedStyle(document.querySelector(".ntk")).display !== "none"), true, "the slot still shows the ticket past its time");
    },
  },
  {
    name: "arrival night (#183): Dec 13 at 20:00, the night the stay changes, Aron has never pressed stamp zero: nothing comes up; the stamps wait in the book",
    async run({ page }) {
      const nine = Date.parse("2037-12-13T20:00:00+09:00");
      const be = backendWith({ nowMs: nine });
      await phone(page, be, { nowMs: nine });
      await quiet(page);
      await awayFor(page, be, 31 * MIN);
      await quiet(page);
      assert.equal(aronStamps(be).length, 0);
      // 05:00 the next morning the quiet is over: Dec 14's stamp comes up (stamp zero never, on the trip).
      await awayFor(page, be, 9 * HOUR);
      await up(page);
      assert.equal(await page.getAttribute("#spopPress", "aria-label"), "Press the stamp for Dec 14");
    },
  },
  {
    name: "arrival night, control: Dec 12 at 20:00, the same stay as the night before: today's stamp comes up",
    async run({ page }) {
      const nine = Date.parse("2037-12-12T20:00:00+09:00");
      const be = backendWith({ nowMs: nine });
      await phone(page, be, { nowMs: nine });
      await up(page);
      assert.equal(await page.getAttribute("#spopPress", "aria-label"), "Press the stamp for Dec 12");
    },
  },
  {
    name: "the hour after a ticket (#183): Shibuya Sky at 14:00; at 15:00 less a minute nothing, at 15:01 today's stamp",
    async run({ page, newPhone }) {
      const just = Date.parse("2037-12-12T14:59:00+09:00");
      const be = await withTicket(just);
      await phone(page, be, { who: "Mika", nowMs: just });
      await quiet(page);
      const later = Date.parse("2037-12-12T15:01:00+09:00");
      const be2 = await withTicket(later);
      const p2 = await newPhone();
      await phone(p2, be2, { who: "Mika", nowMs: later });
      await up(p2);
    },
  },
  {
    // The question for the owner (#183): on arrival night, after the day's last ticket, is the stay's
    // way in (door code, address, Show to driver) on the first screen of Days, with no scrolling?
    // Since L2 C the answer is yes (the door slip); the picture is saved when MAT_ARRIVAL_SHOT names a file.
    name: "arrival night after the last ticket, 390 x 844: what the first screen of Days shows",
    viewport: { width: 390, height: 844 },
    async run({ page }) {
      const nine = Date.parse("2037-12-13T20:00:00+09:00");
      const seed = JSON.parse(JSON.stringify(WITH_PLAN));
      Object.assign(seed.stays.find((x) => x.id === "planstay0002"), { nameJp: "ニセコロッジ", addressJp: "北海道虻田郡ニセコ町1-1", selfCheckin: true, entry: "4271 #\nKey box left of the door." });
      seed.stops.push({ id: "planstop1301", date: "2037-12-13", time: "15:00", title: "Train to Testville", detail: "", travelMin: 20, fixed: true, place: "Testville station" });
      const be = backendWith({ nowMs: nine, seed });
      const r = await be.fake({ key: "test-key", actor: "Mika", action: "addTicket", args: { ticket: { id: "tkt51000013", stop: "planstop1301", who: "", seat: "", page: 1, mime: "image/png", w: 120, h: 120, data: png(120, 120, 33) } } });
      assert.equal(r.ok, true, r.message);
      await phone(page, be, { nowMs: nine });
      await quiet(page);
      const seen = await page.evaluate(() => {
        const inView = (n) => {
          if (!n) return false;
          const b = n.getBoundingClientRect();
          return b.width > 0 && b.height > 0 && b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth;
        };
        const pg = document.querySelector('#rail .pg[data-date="2037-12-13"]');
        return {
          stayRow: inView(pg && pg.querySelector(".tk-stay")),
          entryBox: inView(document.querySelector(".en-box")),
          door: inView(document.querySelector(".door-slip:not([hidden]) .door-k1")) && inView(document.querySelector(".door-slip:not([hidden]) .door-k2")) && inView(document.querySelector(".door-slip:not([hidden]) .door-ad")),
          scrollY: Math.round(scrollY),
        };
      });
      assert.equal(seen.scrollY, 0, "no scrolling");
      // L2 C (#183): the slip at the head of Days holds the code, the address, Show to driver and Map on the first screen.
      assert.equal(seen.entryBox, true, "the code is in view");
      assert.equal(seen.door, true, "the address, Show to driver and Map are in view");
      if (process.env.MAT_ARRIVAL_SHOT) {
        await page.evaluate(() => document.fonts && document.fonts.ready);
        await page.screenshot({ path: process.env.MAT_ARRIVAL_SHOT });
        fs.writeFileSync(process.env.MAT_ARRIVAL_SHOT + ".json", JSON.stringify(seen) + "\n");
      }
    },
  },
  {
    name: "a small phone (320 x 568): the ring and PRESS are in sight without scrolling, Done after the press is reachable, nothing wider than the screen",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      const be = backendWith();
      await phone(page, be);
      await up(page);
      const m = await page.evaluate(() => {
        const r = document.getElementById("spopPress").getBoundingClientRect();
        const p = document.getElementById("spop");
        return { top: r.top, bottom: r.bottom, w: r.width, sw: p.scrollWidth, cw: p.clientWidth, vw: document.documentElement.scrollWidth <= innerWidth, vh: innerHeight };
      });
      assert.ok(m.top >= 0 && m.bottom <= m.vh, "the ring is in sight: " + JSON.stringify(m));
      assert.ok(m.sw <= m.cw, "nothing wider than the panel");
      assert.equal(m.vw, true);
      await page.click("#spopPress");
      await until(() => stampsDrawn(page).then((n) => n === 1), "the stamp is drawn");
      await page.locator(".rcc-done").scrollIntoViewIfNeeded();
      const done = await page.evaluate(() => { const r = document.querySelector(".rcc-done").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: r.height, vh: innerHeight }; });
      assert.ok(done.bottom <= done.vh + 0.5 && done.h >= 44, "Done is reachable: " + JSON.stringify(done));
    },
  },
];
