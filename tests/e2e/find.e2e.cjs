// Find a stop by name in All days (issue 131): typing turns the list into the
// matching stops, from the trip kept on the phone; choosing one opens its day
// with the stop open. The plan is tests/fixtures/plan.json over the seed, plus
// a lantern workshop on Dec 14 and a second stop of the same name on Dec 15.

const assert = require("node:assert/strict");
const { WITH_PLAN, makeBackend, open, until, atRest, text, expectText, NOON12 } = require("./helpers.cjs");

const SEED = {
  ...WITH_PLAN,
  daysBefore: [{ date: "2026-12-09", kind: "eve" }],
  stops: [
    ...WITH_PLAN.stops,
    { id: "findstop1401", date: "2026-12-14", time: "10:30", title: "Lantern workshop", place: "Niseko village hall", detail: "Bring gloves" },
    { id: "findstop1501", date: "2026-12-15", time: "15:00", title: "Lantern workshop", place: "Otaru canal", signJp: "ランタン教室" },
    { id: "findstopeve01", date: "2026-12-09", time: "21:00", title: "Night bus to Tokyo", place: "Shinjuku bus terminal" },
  ],
};

async function ready(page, opts = {}) {
  const backend = makeBackend(SEED, { now: NOON12 });
  await open(page, { backend, tab: "days", ...opts });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg").length === 11), "the tickets draw");
  return backend;
}

async function openList(page) {
  await page.$eval("#dayCount", (b) => b.click());
  await atRest(page, "#allDays", { message: "the list opens" });
}

const rowsShown = (page) => page.evaluate(() => [...document.querySelectorAll("#allDaysList .ad-row")].filter((r) => r.offsetParent).length);

module.exports = [
  {
    name: "with no signal, part of a name finds the stop on each day, and choosing one opens that day with the stop open",
    async run({ page }) {
      const backend = await ready(page);
      backend.failWith = "network";
      await openList(page);
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), "allDaysDone", "focus is on Done, so no keyboard comes up");
      assert.equal(await rowsShown(page), 11);
      await page.fill("#allDaysFind", "lan");
      await expectText(page, "#allDaysCount", /^2 stops match “lan”$/);
      assert.equal(await rowsShown(page), 0, "the days give way to the results");
      const hits = await page.evaluate(() => [...document.querySelectorAll("#allDaysHits .ad-hit")].map((h) => ({ id: h.dataset.id, when: h.querySelector(".ad-when").textContent, what: h.querySelector(".ad-what").textContent, mark: h.querySelector("mark") && h.querySelector("mark").textContent, h: h.getBoundingClientRect().height })));
      assert.deepEqual(hits.map((h) => h.id), ["findstop1401", "findstop1501"]);
      assert.match(hits[0].when, /Mon Dec 1410:30/);
      assert.match(hits[1].when, /Tue Dec 153:00|Tue Dec 1515:00/);
      assert.match(hits[0].what, /Lantern workshopDay 5 · Niseko village hall/);
      assert.match(hits[1].what, /Day 6 · Otaru canal/);
      assert.equal(hits[0].mark, "Lan");
      assert.ok(hits.every((h) => h.h >= 44), "touch targets are 44 px");
      assert.match(await page.$eval('#allDaysHits .ad-hit[data-id="findstop1501"]', (b) => b.getAttribute("aria-label")), /^Lantern workshop, Tuesday December 15, 15:00, day 6, Otaru canal\. Open$/);
      await page.click('#allDaysHits .ad-hit[data-id="findstop1501"]');
      await atRest(page, "#allDays", { open: false, message: "the list closes" });
      await expectText(page, "#dayCount", /^Day 6 of 11/);
      await until(() => page.evaluate(() => {
        const r = document.querySelector('#rail .pg[data-date="2026-12-15"] .r[data-id="findstop1501"]');
        const rail = document.getElementById("rail").getBoundingClientRect();
        const pg = document.querySelector('#rail .pg[data-date="2026-12-15"]').getBoundingClientRect();
        return r && r.classList.contains("is-open") && Math.abs(pg.left + pg.width / 2 - (rail.left + rail.width / 2)) < 2;
      }), "Dec 15 is in view with the stop open");
      assert.equal(await page.evaluate(() => document.querySelectorAll("#rail .r.is-open").length), 1, "one stop open on the rail");
      await until(() => page.evaluate(() => {
        const r = document.querySelector('.r[data-id="findstop1501"]').getBoundingClientRect();
        const view = document.getElementById("vDays").getBoundingClientRect();
        return r.top >= view.top && r.bottom <= view.bottom;
      }), "the stop is in sight");
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.closest(".r") && document.activeElement.closest(".r").dataset.id), "findstop1501", "focus is on the opened stop");
    },
  },
  {
    name: "a stop on the evening before is found as Day 1, and choosing it opens Day 1 with that row open",
    async run({ page }) {
      await ready(page);
      await openList(page);
      await page.fill("#allDaysFind", "night bus");
      await expectText(page, "#allDaysCount", /^1 stop matches “night bus”$/);
      assert.equal(await text(page, "#allDaysHits .ad-hit .ad-what small"), "Day 1 · The evening before · Shinjuku bus terminal · used");
      await page.click("#allDaysHits .ad-hit");
      await atRest(page, "#allDays", { open: false, message: "the list closes" });
      await expectText(page, "#dayCount", /^Day 1 of 11/);
      await until(() => page.evaluate(() => !!document.querySelector('#rail .eve .r[data-id="findstopeve01"].is-open')), "the eve row is open on Day 1");
    },
  },
  {
    name: "a place and the Japanese sign are searched, Enter and Escape work as in the receipt find; a miss says so; Clear and closing bring the eleven days back",
    async run({ page }) {
      await ready(page);
      await openList(page);
      await page.fill("#allDaysFind", "otaru");
      await expectText(page, "#allDaysCount", /^1 stop matches “otaru”$/);
      await page.fill("#allDaysFind", "ランタン");
      await expectText(page, "#allDaysCount", /^1 stop matches “ランタン”$/);
      assert.equal(await text(page, "#allDaysHits .ad-hit .ad-what small"), "Day 6 · ランタン教室 · Otaru canal");
      await page.fill("#allDaysFind", "zzqx");
      await expectText(page, "#allDaysCount", /^Nothing matches “zzqx”\. Try part of the name or the place\.$/);
      await page.fill("#allDaysFind", "z");
      assert.equal(await rowsShown(page), 11, "one character is not a search");
      await page.fill("#allDaysFind", "lan");
      assert.equal(await rowsShown(page), 0);
      assert.equal(await page.$eval("#allDaysCount", (p) => p.hidden), false, "the status line is always in the page");
      assert.ok((await page.$eval("#allDaysClear", (b) => b.getBoundingClientRect().width)) >= 44, "Clear is a 44 px target");
      await page.focus("#allDaysFind");
      await page.keyboard.press("Escape");
      assert.equal(await page.inputValue("#allDaysFind"), "", "Escape clears the field first");
      assert.equal(await page.$eval("#allDays", (e) => e.classList.contains("is-open")), true, "and the sheet stays");
      assert.equal(await rowsShown(page), 11);
      await page.fill("#allDaysFind", "lan");
      await page.keyboard.press("Enter");
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), "", "Enter puts the keyboard away");
      assert.equal(await page.inputValue("#allDaysFind"), "lan");
      await page.click("#allDaysClear");
      assert.equal(await rowsShown(page), 11, "Clear restores the days");
      assert.equal(await page.inputValue("#allDaysFind"), "");
      assert.equal(await page.$eval("#allDaysClear", (b) => b.hidden), true);
      await page.fill("#allDaysFind", "lan");
      await page.click("#allDaysDone");
      await atRest(page, "#allDays", { open: false, message: "the list closes" });
      await openList(page);
      assert.equal(await page.inputValue("#allDaysFind"), "", "the query is forgotten");
      assert.equal(await rowsShown(page), 11);
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), "allDaysDone");
    },
  },
  {
    name: "on a 320 x 568 phone the field and the first result are in sight",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      await ready(page);
      await openList(page);
      await page.fill("#allDaysFind", "lan");
      await expectText(page, "#allDaysCount", /^2 stops match/);
      const ok = await page.evaluate(() => {
        const within = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; };
        return [within(".ad-find"), within("#allDaysHits .ad-hit")];
      });
      assert.deepEqual(ok, [true, true]);
    },
  },
];
