// All days says the main thing each day (issue 102, option B): each row leads
// with the day's main thing, the date and city under it. The line is the owner's own
// (Days.main, typed in the Sheet), else the day's main stop with its time
// (js/plan.js mainStop), else the day's title, else the date. The plan is
// tests/fixtures/plan.json over the seed; the clock is 13:20 on Dec 12 in
// Japan, Day 3. Every name here is made up.

const assert = require("node:assert/strict");
const { WITH_PLAN, makeBackend, open, advance, until, atRest, text, expectText, NOON12 } = require("./helpers.cjs");

const LONG = "Supercalifragilisticexpialidociouslylongvillagelanternmakingworkshop and more";
const SEED = {
  ...WITH_PLAN,
  days: {
    ...WITH_PLAN.days,
    "2037-12-10": { city: "Tokyo", title: "Arrive", main: "Land, first ramen" },
    "2037-12-13": { city: "Niseko", title: "North by train" },
    "2037-12-14": { city: "Niseko" },
  },
  stops: [
    ...WITH_PLAN.stops,
    { id: "mainstop1301", date: "2037-12-13", time: "08:10", title: "Train north", fixed: true },
    { id: "mainstop1302", date: "2037-12-13", time: "12:30", title: "Lunch at the lodge" },
  ],
};

async function ready(page, opts = {}) {
  const backend = opts.backend || makeBackend(opts.seed || SEED, { now: NOON12 });
  await open(page, { backend, tab: "days" });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg").length === 11), "the tickets draw");
  return backend;
}

async function openList(page) {
  await page.$eval("#dayCount", (b) => b.click());
  await atRest(page, "#allDays", { message: "the list opens" });
}

const row = (date) => '#allDaysList .ad-row[data-i="' + (Number(date.slice(-2)) - 10) + '"]';
// A row's parts: its big line (and the time in it), the line under it, its state, its spoken name.
const parts = (page, date) => page.$eval(row(date), (r) => ({
  hd: r.querySelector(".ad-hd").textContent,
  time: (r.querySelector(".ad-hd small") || {}).textContent || "",
  sub: (r.querySelector(".ad-sub") || {}).textContent || "",
  st: (r.querySelector(".ad-st") || {}).textContent || "",
  label: r.getAttribute("aria-label"),
  b: r.classList.contains("is-b"),
}));
const bumpRev = (backend) => { backend.fake.props.REV = String(Number(backend.fake.props.REV || 0) + 1); };

module.exports = [
  {
    name: "each row leads with the day's main thing: Mika's line, the picked stop and its time, the title, else the date",
    async run({ page }) {
      await ready(page);
      await openList(page);
      // Mika's line, over the title.
      assert.deepEqual(await parts(page, "2037-12-10"), { hd: "Land, first ramen", time: "", sub: "Thu Dec 10 · Tokyo", st: "used", label: "Day 1, Thursday December 10, Tokyo. Land, first ramen. Used.", b: true });
      // No line: the first plain timed stop (dinner is a meal), with its time.
      assert.deepEqual(await parts(page, "2037-12-11"), { hd: "Senso-ji10:00", time: "10:00", sub: "Fri Dec 11 · Tokyo", st: "used", label: "Day 2, Friday December 11, Tokyo. Senso-ji, 10:00. Used.", b: true });
      // The fixed stop beats the earlier plain one.
      assert.deepEqual(await parts(page, "2037-12-12"), { hd: "Shibuya Sky14:00", time: "14:00", sub: "Sat Dec 12 · Tokyo", st: "today", label: "Day 3, Saturday December 12, Tokyo. Shibuya Sky, 14:00. Today.", b: true });
      assert.equal(await page.$eval(row("2037-12-12"), (r) => r.getAttribute("aria-current")), "date");
      // A train and a lunch only: the day's title, no time.
      assert.deepEqual(await parts(page, "2037-12-13"), { hd: "North by train", time: "", sub: "Sun Dec 13 · Niseko", st: "", label: "Day 4, Sunday December 13, Niseko. North by train.", b: true });
      // Nothing at all: the date is the big line, the city under it.
      assert.deepEqual(await parts(page, "2037-12-14"), { hd: "Mon Dec 14", time: "", sub: "Niseko", st: "", label: "Day 5, Monday December 14, Niseko.", b: true });
      const look = await page.$eval(row("2037-12-11"), (r) => {
        const px = (el) => parseFloat(getComputedStyle(el).fontSize);
        return { hd: px(r.querySelector(".ad-hd")), time: px(r.querySelector(".ad-hd small")), sub: px(r.querySelector(".ad-sub")), weight: getComputedStyle(r.querySelector(".ad-hd")).fontWeight, hdTop: r.querySelector(".ad-hd").getBoundingClientRect().top, subTop: r.querySelector(".ad-sub").getBoundingClientRect().top };
      });
      assert.deepEqual([look.hd, look.time, look.sub, look.weight], [17.5, 13, 13, "900"]);
      assert.ok(look.hdTop < look.subTop, "the main thing is above the date");
      const rows = await page.$$eval("#allDaysList .ad-row", (rs) => rs.map((r) => r.textContent));
      assert.equal(rows.length, 11);
      assert.equal(rows.some((r) => /undefined|null/.test(r)), false, rows.join(" | "));
    },
  },
  {
    name: "Mika's line typed in the Sheet, and a new stop, redraw the open list; clearing the line brings the pick back",
    async run({ page }) {
      const backend = await ready(page);
      await openList(page);
      const Days = backend.fake.tables.Days;
      Days.find((d) => d.date === "2037-12-11").main = "Temples, then the view";
      bumpRev(backend);
      await advance(page, backend, 20000);
      await expectText(page, row("2037-12-11") + " .ad-hd", "Temples, then the view");
      const add = await backend.handle({ key: "test-key", actor: "Aron", via: "app", action: "addStop", args: { stop: { id: "mainstop1401", date: "2037-12-14", time: "10:30", title: "Lantern workshop" } } });
      assert.equal(add.ok, true, JSON.stringify(add));
      await advance(page, backend, 20000);
      await expectText(page, row("2037-12-14") + " .ad-hd", "Lantern workshop10:30");
      assert.equal(await text(page, row("2037-12-14") + " .ad-sub"), "Mon Dec 14 · Niseko");
      Days.find((d) => d.date === "2037-12-11").main = "";
      bumpRev(backend);
      await advance(page, backend, 20000);
      await expectText(page, row("2037-12-11") + " .ad-hd", "Senso-ji10:00");
    },
  },
  {
    name: "a tap still goes to the day",
    async run({ page }) {
      await ready(page);
      await openList(page);
      await page.click(row("2037-12-13"));
      await atRest(page, "#allDays", { open: false, message: "the list closes" });
      await expectText(page, "#dayCount", /^Day 4 of 11/);
    },
  },
  {
    name: "a Sheet before migrate (no main column): the list draws from the plan",
    async run({ page }) {
      await ready(page, { seed: { ...WITH_PLAN, missingColumns: ["Days.main"] } });
      await openList(page);
      assert.equal((await parts(page, "2037-12-11")).hd, "Senso-ji10:00");
      assert.equal((await parts(page, "2037-12-10")).hd, "Thu Dec 10");
      assert.equal(await page.$$eval("#allDaysList .ad-row", (rs) => rs.length), 11);
    },
  },
  {
    name: "at 320 px a long line wraps and is never cut",
    viewport: { width: 320, height: 640 },
    async run({ page }) {
      await ready(page, { seed: { ...SEED, days: { ...SEED.days, "2037-12-12": { ...WITH_PLAN.days["2037-12-12"], main: LONG } } } });
      await openList(page);
      const r = await page.$eval(row("2037-12-12"), (b) => {
        const hd = b.querySelector(".ad-hd");
        const st = b.querySelector(".ad-st");
        const box = b.getBoundingClientRect(), h = hd.getBoundingClientRect(), s = st.getBoundingClientRect();
        return { text: hd.textContent, lines: Math.round(h.height / parseFloat(getComputedStyle(hd).lineHeight)), hdRight: h.right, stLeft: s.left, rowRight: box.right, over: b.scrollWidth - b.clientWidth, page: document.documentElement.scrollWidth - innerWidth, clip: getComputedStyle(hd).textOverflow };
      });
      assert.equal(r.text, LONG);
      assert.ok(r.lines >= 2, "it wraps: " + JSON.stringify(r));
      assert.ok(r.hdRight <= r.stLeft + 0.5, "clear of today: " + JSON.stringify(r));
      assert.ok(r.over <= 0 && r.page <= 0, "nothing sticks out: " + JSON.stringify(r));
      assert.notEqual(r.clip, "ellipsis");
    },
  },
];
