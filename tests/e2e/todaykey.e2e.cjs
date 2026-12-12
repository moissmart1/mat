// The Today key on Days (Mo, 2026-12-12, look A): a white "Today" key after the 全日程 mark, only while another day is in view.
// The plan is tests/fixtures/plan.json (Dec 10 to 20), eleven days; today is Day 3. Every name is made up.

const assert = require("node:assert/strict");
const { WITH_PLAN, NOON12, makeBackend, open, until, railOn, expectText } = require("./helpers.cjs");

const DEFS = ["Aa", "Bb", "Cc"].map((n, i) => ({ id: "d0" + (i + 1), date: "2037-12-1" + i, name_ja: "試" + (i + 1), name_en: "Test " + n, place: "Place " + n, motif: "crest", ink: "shu", shape: "round" }));
const DAY = 24 * 3600 * 1000;

async function ready(page, { nowMs = NOON12, defs = DEFS, query } = {}) {
  const backend = makeBackend(WITH_PLAN, { now: nowMs });
  for (const d of defs) backend.fake.tables.StampDefs.push({ ...d });
  await open(page, { backend, nowMs, tab: "days" });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg").length === 11), "the tickets draw");
  return backend;
}
const pagerAt = (page) => page.evaluate(() => document.getElementById("pager").getBoundingClientRect().top - document.querySelector("#vDays .bar").getBoundingClientRect().top);
const tapSquare = (page, i) => page.$eval('#pager .sq[data-i="' + i + '"]', (b) => b.click());
const keyState = (page) => page.evaluate(() => {
  const k = document.getElementById("todayKey");
  return k ? { hidden: k.hidden, text: k.textContent, dir: k.dataset.dir || null } : null;
});

const cases = [];
for (const [w, h] of [[390, 844], [320, 568]]) {
  cases.push({
    name: "one tap on the Today key comes back to today, at " + w,
    viewport: { width: w, height: h },
    async run({ page }) {
      await ready(page);
      await tapSquare(page, 4);
      await railOn(page, 5);
      const k = await keyState(page);
      assert.ok(k, "#todayKey exists");
      assert.deepEqual(k, { hidden: false, text: "Today", dir: "back" });
      await page.click("#todayKey");
      await railOn(page, 3);
      assert.match(await page.$eval("#dayCount", (c) => c.textContent), /^Day 3 of 11 ?today$/);
      assert.equal((await keyState(page)).hidden, true);
    },
  });
  for (const [day, defs, label] of [[5, DEFS, "Day 5 with the ring"], [1, DEFS, "Day 1 with the ring"], [5, [], "Day 5 without the ring"], [1, [], "Day 1 without the ring"]]) {
    cases.push({
      name: "the Today key fits: " + label + ", at " + w,
      viewport: { width: w, height: h },
      async run({ page }) {
        await ready(page, { defs });
        const top0 = await pagerAt(page);
        await tapSquare(page, day - 1);
        await railOn(page, day);
        const m = await page.evaluate(() => {
          const r = (e) => e.getBoundingClientRect();
          const k = document.getElementById("todayKey");
          const sp = k.querySelector("span");
          const all = document.querySelector("#dayCount .bar-all");
          const seal = document.querySelector("#vDays .set-seal");
          const ring = document.getElementById("stampBtn");
          const kr = r(k), sr = r(sp), ar = r(all);
          const hit = (a, b) => !(a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5);
          return {
            w: kr.width, h: kr.height, spanH: Math.round(sr.height),
            centres: Math.abs((sr.top + sr.bottom) / 2 - (ar.top + ar.bottom) / 2),
            rightOfMark: sr.left >= ar.right - 0.5,
            leftOfSeal: !seal || sr.right <= r(seal).left + 0.5,
            keyClearOfSeal: !seal || !hit(kr, r(seal)),
            keyClearOfCounter: !hit(kr, r(document.getElementById("dayCount"))),
            keyClearOfRing: ring.hidden || !hit(sr, r(ring)), // the visible key; its clear ground may meet the ring's by a few pixels
            above: kr.bottom <= r(document.getElementById("pager")).top + 4,
            side: document.documentElement.scrollWidth <= innerWidth,
            oneLine: sr.height < 30 && sr.width > 0 && Math.round(sr.width) >= 40,
          };
        });
        assert.ok(m.w >= 44 && m.h >= 44, "hit area " + JSON.stringify(m));
        assert.equal(m.spanH, 22, JSON.stringify(m));
        assert.ok(m.centres <= 1.5, "same line as the mark " + JSON.stringify(m));
        assert.equal(m.rightOfMark && m.leftOfSeal && m.keyClearOfSeal && m.keyClearOfCounter && m.keyClearOfRing && m.above && m.side && m.oneLine, true, JSON.stringify(m));
        const top1 = await pagerAt(page);
        assert.ok(Math.abs(top1 - top0) <= 1, "the squares' line has not moved " + top1 + " vs " + top0);
      },
    });
  }
}
module.exports = [
  ...cases,
  {
    name: "the Today key points on from a used day",
    async run({ page }) {
      await ready(page);
      await tapSquare(page, 0);
      await railOn(page, 1);
      assert.equal((await keyState(page)).dir, "on");
      assert.match(await page.$eval("#dayCount", (c) => c.textContent), /^Day 1 of 11 ?used$/);
      await page.click("#todayKey");
      await railOn(page, 3);
    },
  },
  {
    name: "the Today key is hidden on today",
    async run({ page }) {
      await ready(page);
      assert.ok(await keyState(page), "#todayKey exists");
      assert.equal((await keyState(page)).hidden, true);
      const c = await page.$eval("#dayCount", (e) => [e.classList.contains("with-key"), e.classList.contains("has-word")]);
      assert.deepEqual(c, [false, false]);
    },
  },
  ...[["before the trip", -14 * DAY], ["after the trip", 14 * DAY]].map(([label, off]) => ({
    name: "no day is today " + label + ": the key stays hidden",
    async run({ page }) {
      await ready(page, { nowMs: NOON12 + off });
      await tapSquare(page, 6);
      await railOn(page, 7);
      assert.ok(await keyState(page), "#todayKey exists");
      assert.equal((await keyState(page)).hidden, true);
    },
  })),
  {
    name: "the key glides like a tap on today's square",
    async run({ page }) {
      await ready(page);
      const place = () => page.evaluate(() => {
        const rail = document.getElementById("rail");
        const pages = rail.querySelectorAll(".pg");
        return rail.scrollLeft / (pages[1].offsetLeft - pages[0].offsetLeft);
      });
      await tapSquare(page, 8);
      await railOn(page, 9);
      // The clock is held, so no frame has drawn yet: a glide is still on the old day, a jump is already on the new one.
      await page.click("#todayKey");
      const afterKey = await place();
      await railOn(page, 3);
      await tapSquare(page, 8);
      await railOn(page, 9);
      await tapSquare(page, 2);
      const afterSquare = await place();
      await railOn(page, 3);
      // Both start a glide (neither jumps): a frame or two in, the strip is still close to day 9, not on day 3.
      assert.ok(afterKey > 6 && afterSquare > 6, "the key and the square both glide: " + afterKey + " vs " + afterSquare);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await tapSquare(page, 8);
      await railOn(page, 9);
      await page.click("#todayKey");
      assert.ok(Math.abs((await place()) - 2) < 0.05, "with reduced motion the key jumps in the same frame: " + (await place()));
    },
  },
  {
    name: "the key's focus goes to the counter when it hides",
    async run({ page }) {
      await ready(page);
      await tapSquare(page, 4);
      await railOn(page, 5);
      // Safari's Tab skips buttons, so the key is focused directly (its place in the tab order is its place in the head).
      await page.focus("#todayKey");
      assert.equal(await page.evaluate(() => document.activeElement.id), "todayKey");
      await page.keyboard.press("Enter");
      await railOn(page, 3);
      assert.equal(await page.evaluate(() => document.activeElement.id), "dayCount");
    },
  },
  {
    name: "a swipe back to today by hand hides the key",
    async run({ page }) {
      await ready(page);
      await tapSquare(page, 4);
      await railOn(page, 5);
      assert.equal((await keyState(page)).hidden, false);
      await page.waitForTimeout(600); // the jump's own hold on the strip has let go
      await page.evaluate(() => {
        const rail = document.getElementById("rail");
        const pages = rail.querySelectorAll(".pg");
        rail.scrollTo({ left: 2 * (pages[1].offsetLeft - pages[0].offsetLeft), behavior: "auto" });
      });
      await expectText(page, "#dayCount", /^Day 3 of 11/);
      await until(async () => (await keyState(page)).hidden === true, "the key hides when the strip rests on today");
    },
  },
  {
    name: "a glide across today while the key shows and hides still comes to rest squarely on the right day",
    async run({ page }) {
      await ready(page);
      const glideTo = (day) => page.evaluate((d) => {
        const rail = document.getElementById("rail");
        const pages = rail.querySelectorAll(".pg");
        rail.scrollTo({ left: (d - 1) * (pages[1].offsetLeft - pages[0].offsetLeft), behavior: "smooth" });
      }, day);
      // Today (day 3) is crossed both ways, and landed on, by glides of the strip itself.
      for (const [day, want] of [[1, "on"], [5, "back"], [2, "on"], [3, null], [4, "back"], [3, null], [1, "on"]]) {
        await glideTo(day);
        await railOn(page, day, 8000);
        await until(async () => { const k = await keyState(page); return want ? !k.hidden && k.dir === want : k.hidden; }, "the key is right on day " + day);
        await page.waitForTimeout(250);
        await railOn(page, day, 3000); // and it stays squarely there, not re-aimed by a reflow
      }
    },
  },
];
