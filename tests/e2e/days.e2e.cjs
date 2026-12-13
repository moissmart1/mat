// Days: a rail of eleven day tickets, the day counter and the squares.
// The plan is tests/fixtures/plan.json over the seed; the clock is 13:20 on
// Dec 12 in Japan, Day 3.

const assert = require("node:assert/strict");
const { WITH_PLAN, NOON12, makeBackend, open, advance, until, atRest, text, expectText } = require("./helpers.cjs");

async function ready(page, opts = {}) {
  const backend = await open(page, { seed: WITH_PLAN, tab: "days", ...opts });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg").length === 11), "the tickets draw");
  return backend;
}

const tk = (date) => '#rail .pg[data-date="' + date + '"]';

// The date of the ticket the rail is showing (its middle nearest the rail's),
// once it sits squarely in view.
function inView(page) {
  return page.evaluate(() => {
    const rail = document.getElementById("rail").getBoundingClientRect();
    const mid = rail.left + rail.width / 2;
    let best = null;
    for (const pg of document.querySelectorAll("#rail .pg")) {
      const r = pg.getBoundingClientRect();
      const off = Math.abs(r.left + r.width / 2 - mid);
      if (!best || off < best.off) best = { date: pg.dataset.date, off, left: r.left };
    }
    return best && best.off < 2 && best.left >= rail.left && best.left < rail.right ? best.date : null;
  });
}

// The stop names, without the こんど tag the next stop carries.
const rowTitles = (page, date) => page.evaluate((sel) => [...document.querySelectorAll(sel + " .r[data-id] .r-n")].map((n) => n.lastChild.textContent), tk(date));
const rowText = (page, id) => text(page, '.r[data-id="' + id + '"]');

// Changing day keeps the reader's place (the owner, 2026-11-28): two long days,
// Dec 12 (Day 3, today) with ten stops and Dec 13 (Day 4) with nine, both
// taller than the screen, Dec 12 the taller.
const hhmm = (min) => String(Math.floor(min / 60)).padStart(2, "0") + ":" + String(min % 60).padStart(2, "0");
const stopsOn = (date, n, tag, every = 60) => Array.from({ length: n }, (_, i) => ({
  id: tag + "stop" + String(i + 1).padStart(5, "0"),
  date,
  time: hhmm(6 * 60 + 15 + i * every),
  title: "Stop " + (i + 1),
  detail: "A line of detail for stop " + (i + 1),
  gettingThere: "Take the Yamanote line two stops, then walk five minutes.",
  travelMin: 10,
}));
// A long day, a short one, a long one: Dec 12 (ten stops), Dec 13 (two), Dec 14 (ten).
const LONG_SHORT_LONG = { ...WITH_PLAN, stops: [...WITH_PLAN.stops.filter((s) => !["2037-12-12", "2037-12-13", "2037-12-14"].includes(s.date)), ...stopsOn("2037-12-12", 10, "ten"), ...stopsOn("2037-12-13", 2, "two"), ...stopsOn("2037-12-14", 10, "tnx")] };
// Today, then two longer days: Dec 12 (ten stops), Dec 14 and Dec 15 (twenty each).
const THEN_LONGER = { ...WITH_PLAN, stops: [...WITH_PLAN.stops.filter((s) => !["2037-12-12", "2037-12-14", "2037-12-15"].includes(s.date)), ...stopsOn("2037-12-12", 10, "ten"), ...stopsOn("2037-12-14", 20, "twa", 40), ...stopsOn("2037-12-15", 20, "twb", 40)] };
const TWO_LONG = { ...WITH_PLAN, stops: [...WITH_PLAN.stops.filter((s) => s.date !== "2037-12-12" && s.date !== "2037-12-13"), ...stopsOn("2037-12-12", 10, "ten"), ...stopsOn("2037-12-13", 9, "nine")] };
// How far the Days view is scrolled, and how far a day's page ends above the
// view's bottom edge (the same for every day scrolled as far as it goes).
const place = (page, date) => page.evaluate((sel) => {
  const v = document.getElementById("vDays");
  const pg = document.querySelector(sel);
  return { top: v.scrollTop, gap: Math.round(v.getBoundingClientRect().bottom - pg.getBoundingClientRect().bottom) };
}, tk(date));
// The rail's scrollend held back from Days from now on (a glide that has
// arrived but not yet told of its rest), and every rail.scrollTo counted.
const holdRest = (page) => page.evaluate(() => {
  const rail = document.getElementById("rail");
  Object.assign(globalThis, { __holding: true, __held: 0, __scrolls: 0 });
  window.addEventListener("scrollend", (ev) => {
    if (!globalThis.__holding || ev.target !== rail) return;
    ev.stopPropagation();
    globalThis.__held++;
  }, true);
  const scroll = rail.scrollTo.bind(rail);
  rail.scrollTo = (...a) => {
    globalThis.__scrolls++;
    return scroll(...a);
  };
});
// A second tap (repeat) on the day being glided to, landing after the glide
// reached it but before its scrollend (#123 review, 2026-11-29). The held
// rest is then sent only if the repeat left the glide alone: a scroll issued
// again to where the rail already stands sends no scrollend at all in
// Chromium. Returns how many scrolls the repeat issued.
async function lateRepeat(page, date, repeat) {
  await until(async () => (await inView(page)) === date && (await page.evaluate(() => globalThis.__held > 0)), "the glide reaches " + date);
  const before = await page.evaluate(() => globalThis.__scrolls);
  await repeat();
  return page.evaluate((before) => {
    globalThis.__holding = false;
    const issued = globalThis.__scrolls - before;
    if (!issued) document.getElementById("rail").dispatchEvent(new Event("scrollend"));
    return issued;
  }, before);
}
// The rail moved to a day by a plain scroll (not a jump): the counter follows.
async function railFollows(page, i) {
  await page.evaluate((i) => {
    const rail = document.getElementById("rail");
    const pg = rail.firstElementChild;
    rail.scrollTo({ left: i * (pg.offsetWidth + (parseFloat(getComputedStyle(rail).columnGap) || 0)), behavior: "auto" });
  }, i);
  await expectText(page, "#dayCount", new RegExp("^Day " + (i + 1) + " of 11"));
  await page.waitForTimeout(400); // not pulled back to the earlier day afterwards
  await expectText(page, "#dayCount", new RegExp("^Day " + (i + 1) + " of 11"));
}
const toBottom = (page) => page.evaluate(() => { const v = document.getElementById("vDays"); v.scrollTop = v.scrollHeight; });
// From now on, the highest the view goes (the least scrollTop).
const watchTop = (page) => page.evaluate(() => {
  const v = document.getElementById("vDays");
  globalThis.__least = v.scrollTop;
  v.addEventListener("scroll", () => (globalThis.__least = Math.min(globalThis.__least, v.scrollTop)));
});
// A tap on a square where the view is (Playwright's own click would first
// scroll the view up to the squares).
const tapSquare = (page, i) => page.$eval('#pager .sq[data-i="' + i + '"]', (b) => b.click());
// Playwright's mobile WebKit has no way to make a native touch scroll: the
// swipe here is Chrome's own (CDP Input.synthesizeScrollGesture), and mobile
// WebKit refuses mouse.wheel too. The cases that swipe run in Chrome only.
const NO_TOUCH_SWIPE = "Playwright's mobile WebKit cannot make a native touch swipe (CDP is Chrome's; mouse.wheel is refused in mobile WebKit)";
// A touch swipe of six tenths of the rail, the finger held still before it
// lifts (as in "swiping moves one day"): "next" or "back" one day, at rest.
async function swipe(page, way) {
  const rail = await page.locator("#rail").boundingBox();
  const y = Math.max(rail.y, 0) + 40;
  await page.evaluate(() => {
    globalThis.__railRest = false;
    document.getElementById("rail").addEventListener("scrollend", () => (globalThis.__railRest = true), { once: true });
  });
  const touch = await page.context().newCDPSession(page);
  const next = way === "next";
  await touch.send("Input.synthesizeScrollGesture", { x: rail.x + rail.width * (next ? 0.8 : 0.2), y, xDistance: rail.width * (next ? -0.6 : 0.6), yDistance: 0, gestureSourceType: "touch", preventFling: true });
  await until(() => page.evaluate(() => globalThis.__railRest), "the rail comes to rest");
  await touch.detach();
}
// The view has stopped moving up and down.
const settled = (page) => until(async () => {
  const a = await page.evaluate(() => document.getElementById("vDays").scrollTop);
  await page.waitForTimeout(120);
  return a === (await page.evaluate(() => document.getElementById("vDays").scrollTop));
}, "the view stops moving");
// How far down the view goes on a day, as Days reckons it: that day's end as
// far from the bottom edge as the tallest day's.
const endOf = (page, date) => page.evaluate((sel) => {
  const v = document.getElementById("vDays");
  const rail = document.getElementById("rail");
  const pg = document.querySelector(sel);
  const under = Math.max(0, rail.getBoundingClientRect().bottom - parseFloat(getComputedStyle(rail).paddingBottom) - pg.getBoundingClientRect().bottom);
  return Math.max(0, v.scrollHeight - v.clientHeight - under);
}, tk(date));
// A glide of the rail one day on (way 1) or back (-1) that stops part way,
// past half way and short of the day, as an iPhone's can when a quick swipe
// catches the last one's glide (the owner's recording, 2026-11-28). The stand-in: a
// place written to the rail mid-glide stops the glide there (in Safari that
// alone leaves it between two days, unsnapped and with no scrollend); here
// the rail's snapping is also turned off for the rest of the case, so Chrome
// cannot snap it either and only Days can put it back on a day.
// The glide is stopped on its first frame and put three quarters of the way:
// waiting for a frame that lands past half way and short of the day lost the
// race on a busy runner, whose frames came too far apart (CI run 47605904996:
// the first one past half way was already at 0.99).
// Returns how far it got, in days.
const stopPartWay = (page, way) => page.evaluate((way) => new Promise((done) => {
  const rail = document.getElementById("rail");
  const s = rail.firstElementChild.offsetWidth + (parseFloat(getComputedStyle(rail).columnGap) || 0);
  const from = rail.scrollLeft;
  const on = () => {
    rail.removeEventListener("scroll", on);
    rail.style.scrollSnapType = "none";
    rail.scrollLeft = from + way * 0.75 * s;
    done((rail.scrollLeft - from) / s);
  };
  rail.addEventListener("scroll", on);
  rail.scrollTo({ left: from + way * s, behavior: "smooth" });
}), way);
// Where the rail stands, in days from the first (for a failure's message).
const railAt = (page) => page.evaluate(() => {
  const rail = document.getElementById("rail");
  const s = rail.firstElementChild.offsetWidth + (parseFloat(getComputedStyle(rail).columnGap) || 0);
  return { day: Math.round((rail.scrollLeft / s) * 1000) / 1000, count: document.getElementById("dayCount").textContent };
});
// The rail has not moved for 150 ms of real time (a glide under way has finished).
const railStill = (page) => until(async () => {
  const a = await page.evaluate(() => document.getElementById("rail").scrollLeft);
  await page.waitForTimeout(150);
  return a === (await page.evaluate(() => document.getElementById("rail").scrollLeft));
}, "the rail stands still");
// After a move through the days: the rail on that day and the view come to
// rest where they should. The view's glide starts with a frame of its own,
// which a slow machine draws well after the rail's scrollend (CI 2026-11-28:
// read at the old place before it began), so the place is waited for, then
// the view must be still.
async function landsOn(page, date, ok, what) {
  await until(async () => (await inView(page)) === date, date + " is in view");
  let last;
  await until(async () => ok((last = await place(page, date))), what).catch(() => {
    throw new Error(what + ": " + JSON.stringify(last));
  });
  await settled(page);
  return place(page, date);
}

module.exports = [
  {
    name: "eleven tickets, opening on today",
    async run({ page }) {
      await ready(page);
      assert.equal(await page.evaluate(() => document.querySelectorAll("#rail .pg").length), 11);
      await expectText(page, "#dayCount", /^Day 3 of 11/);
      const cur = await page.evaluate(() => [...document.querySelectorAll("#pager .sq")].map((b) => b.classList.contains("is-cur")));
      assert.equal(cur.length, 11);
      assert.deepEqual(cur.map((c, i) => (c ? i : -1)).filter((i) => i >= 0), [2]);
      await until(async () => (await inView(page)) === "2037-12-12", "the Dec 12 ticket is in view");
    },
  },
  {
    name: "a full header",
    async run({ page }) {
      await ready(page);
      const t = tk("2037-12-12");
      await expectText(page, t + " .tk-band", /山手線\s*Yamanote Line/);
      await expectText(page, t + " .num", "D 03");
      assert.equal(await page.evaluate((sel) => getComputedStyle(document.querySelector(sel + " .tk")).getPropertyValue("--line").trim(), t), "#9ACD32");
      const route = await text(page, t + " .tk-route");
      for (const s of ["新宿", "Shinjuku", "渋谷", "Shibuya"]) assert.ok(route.includes(s), "the route reads " + s + ": " + route);
      assert.equal(await page.evaluate((sel) => !!document.querySelector(sel + " .tk-route .arr"), t), true, "the arrow");
      const date = await text(page, t + " .tk-date");
      for (const s of ["12月12日(土)", "Sat Dec 12", "当日限り有効"]) assert.ok(date.includes(s), "the date row reads " + s + ": " + date);
      await expectText(page, t + " .tk-foot", /^2037\.12\.12 MAT発行 00003-01\s*Good for this day only$/);
    },
  },
  {
    name: "a day title prints when there is one",
    async run({ page }) {
      await ready(page);
      await expectText(page, tk("2037-12-11") + " .tk-title", "Temples, then the view");
      assert.equal(await page.evaluate((sel) => document.querySelector(sel + " .tk-title"), tk("2037-12-12")), null);
    },
  },
  {
    name: "a sparse day still prints",
    async run({ page }) {
      await ready(page);
      const d13 = tk("2037-12-13");
      await expectText(page, d13 + " .tk-band", /^Niseko\s*D 04$/);
      await expectText(page, d13 + " .tk-route", "Niseko");
      assert.equal(await page.evaluate((sel) => !!document.querySelector(sel + " .arr"), d13), false, "no arrow");
      const d14 = tk("2037-12-14");
      await expectText(page, d14 + " .tk-band", "D 05");
      await expectText(page, d14 + " .tk-route", "Japan 2037");
      for (const t of [d13, d14]) {
        const all = await text(page, t);
        assert.equal(/undefined|null|NaN/.test(all), false, t + ": " + all);
        await expectText(page, t + " .rows", "Nothing planned yet.");
        // The neutral band: the key colour (--key-hi), whatever it is.
        const band = await page.evaluate((sel) => {
          const css = (el, p) => getComputedStyle(el).getPropertyValue(p).trim();
          return { line: css(document.querySelector(sel + " .tk"), "--line"), keyHi: css(document.documentElement, "--key-hi") };
        }, t);
        assert.equal(band.line, band.keyHi, t + ": a neutral band");
      }
    },
  },
  {
    name: "stops in order, the untimed one last",
    async run({ page }) {
      await ready(page);
      assert.deepEqual(await rowTitles(page, "2037-12-12"), ["Meiji Shrine", "Lunch in Harajuku", "Shibuya Sky", "Dinner", "Buy gloves"]);
      await expectText(page, '.r[data-id="planstop1203"] .r-t', "14:00");
      await expectText(page, '.r[data-id="planstop1203"] .r-j', "渋谷");
      // On today's ticket the next stop's leave-by line comes first.
      await expectText(page, '.r[data-id="planstop1203"] .r-s', /^(Leave by 13:30, in 10 min\. )?Booked for 14:00$/);
      await expectText(page, '.r[data-id="planstop1205"] .r-t', "—");
      assert.equal(/undefined/.test(await rowText(page, "planstop1205")), false);
    },
  },
  {
    name: "an interrupted square jump still settles on the requested day",
    async run({ page }) {
      await ready(page);
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await page.evaluate(() => {
        const rail = document.getElementById("rail");
        const scroll = rail.scrollTo.bind(rail);
        // Model the browser ending the first glide while still on the previous day.
        rail.scrollTo = () => {
          rail.scrollTo = scroll;
          queueMicrotask(() => {
            rail.dispatchEvent(new Event("scroll"));
            rail.dispatchEvent(new Event("scrollend"));
          });
        };
        document.querySelector("#pager .sq:nth-child(6)").click();
      });
      await until(async () => (await inView(page)) === "2037-12-15", "the chosen day comes into view");
      await expectText(page, "#dayCount", /^Day 6 of 11/);
    },
  },
  {
    name: "a double-click on a square keeps the counter on the chosen day for the whole glide (#114)",
    async run({ page }) {
      await ready(page);
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await page.evaluate(() => {
        const rail = document.getElementById("rail");
        globalThis.__counts = [];
        rail.addEventListener("scroll", () => globalThis.__counts.push(document.querySelector("#dayCount span").textContent));
      });
      // The second click is sent from the first scroll event past a tenth of the way, never after a fixed time: a slow runner draws the glide's frames late.
      const second = await page.evaluate(() => new Promise((done) => {
        const rail = document.getElementById("rail");
        const far = 5 * (rail.firstElementChild.offsetWidth + (parseFloat(getComputedStyle(rail).columnGap) || 0));
        const on = () => {
          if (rail.scrollLeft < far * 0.1) return;
          rail.removeEventListener("scroll", on);
          const at = rail.scrollLeft;
          document.querySelector('#pager .sq[data-i="5"]').click();
          done(at);
        };
        rail.addEventListener("scroll", on);
        document.querySelector('#pager .sq[data-i="5"]').click();
      }));
      await until(async () => (await inView(page)) === "2037-12-15", "the chosen day comes into view");
      const glide = await page.evaluate(() => {
        const rail = document.getElementById("rail");
        const pg = rail.firstElementChild;
        return { far: 5 * (pg.offsetWidth + (parseFloat(getComputedStyle(rail).columnGap) || 0)), counts: [...new Set(globalThis.__counts)] };
      });
      assert.ok(second < glide.far - 10, "the second click came mid-glide");
      assert.deepEqual(glide.counts, ["Day 6 of 11"]);
      await page.waitForTimeout(300);
      await railFollows(page, 7);
    },
  },
  {
    name: "a second tap on the square as its glide arrives leaves the rail free (#123)",
    async run({ page }) {
      await ready(page);
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await holdRest(page);
      await tapSquare(page, 3);
      const issued = await lateRepeat(page, "2037-12-13", () => tapSquare(page, 3));
      await expectText(page, "#dayCount", /^Day 4 of 11/);
      await railFollows(page, 7);
      assert.equal(issued, 0, "the second tap leaves the running glide alone");
    },
  },
  {
    name: "the right arrow at the last day as its glide arrives leaves the rail free (#123)",
    viewport: { width: 1440, height: 900 },
    mobile: false,
    async run({ page }) {
      await ready(page);
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await holdRest(page);
      await tapSquare(page, 10);
      const issued = await lateRepeat(page, "2037-12-20", () => page.keyboard.press("ArrowRight"));
      await expectText(page, "#dayCount", /^Day 11 of 11/);
      await railFollows(page, 6);
      assert.equal(issued, 0, "the arrow leaves the running glide alone");
    },
  },
  {
    name: "the squares jump",
    async run({ page }) {
      await ready(page);
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await page.click("#pager .sq:nth-child(6)");
      await expectText(page, "#dayCount", /^Day 6 of 11/);
      await until(async () => (await inView(page)) === "2037-12-15", "the Dec 15 ticket is in view");
      assert.equal(await page.evaluate(() => document.querySelector("#pager .sq:nth-child(6)").classList.contains("is-cur")), true);
    },
  },
  {
    name: "a mouse click on either exposed ticket centres it, including the first and last days",
    viewport: { width: 1440, height: 900 },
    mobile: false,
    async run({ page }) {
      await ready(page);
      const centred = (date) => until(async () => (await inView(page)) === date, date + " is centred");
      const clickEdge = async (date, side, day) => {
        const point = await page.evaluate(({ selector, side }) => {
          const paper = document.querySelector(selector + " .tk");
          const rail = document.getElementById("rail").getBoundingClientRect();
          const pane = document.getElementById("vDays").getBoundingClientRect();
          const x = side === "left" ? rail.left + 4 : rail.right - 4;
          // Click inside the exposed paper, clear of its moving, tilted tip.
          const strip = [];
          for (let y = Math.max(rail.top, pane.top) + 8; y < Math.min(rail.bottom, pane.bottom); y += 4) {
            if (paper.contains(document.elementFromPoint(x, y))) strip.push(y);
          }
          if (strip.length) return { x, y: strip[Math.floor(strip.length / 2)] };
        }, { selector: tk(date), side });
        assert.ok(point, "a strip of " + date + " is visible on the " + side);
        await page.mouse.click(point.x, point.y);
        await centred(date);
        await expectText(page, "#dayCount span", "Day " + day + " of 11");
        assert.equal(await page.getAttribute("#pager [aria-current=date]", "data-i"), String(day - 1));
      };
      await centred("2037-12-12");
      await clickEdge("2037-12-11", "left", 2);
      await clickEdge("2037-12-10", "left", 1);
      await clickEdge("2037-12-11", "right", 2);
      await page.click("#pager .sq:nth-child(10)");
      await centred("2037-12-19");
      await clickEdge("2037-12-20", "right", 11);
      await clickEdge("2037-12-19", "left", 10);
      await page.click(tk("2037-12-19") + " .tk-add");
      await atRest(page, "#stop", { message: "the selected ticket opens its stop editor" });
    },
  },
  {
    name: "swiping moves one day",
    skip: { webkit: NO_TOUCH_SWIPE },
    async run({ page }) {
      await ready(page);
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      const rail = await page.locator("#rail").boundingBox();
      const y = Math.max(rail.y, 0) + 40;
      // The rail's scrollend: the swipe and its snap have finished.
      await page.evaluate(() => {
        globalThis.__railRest = false;
        document.getElementById("rail").addEventListener("scrollend", () => (globalThis.__railRest = true), { once: true });
      });
      // A touch drag of six tenths of the rail, the finger held still before
      // it lifts (Chrome's own synthetic gesture, preventFling), so the rail
      // only snaps to the nearest ticket. A release with any speed left is a
      // fling, and how far a fling carries depends on the browser and on when
      // it receives each touch: CI's Chrome 151 flung to Dec 14 twice
      // (2026-11-21, unstamped and then stamped 16 ms apart), and here the same
      // fast drag lands on Dec 14 every time without preventFling, on Dec 13
      // every time with it.
      const touch = await page.context().newCDPSession(page);
      await touch.send("Input.synthesizeScrollGesture", { x: rail.x + rail.width * 0.8, y, xDistance: -rail.width * 0.6, yDistance: 0, gestureSourceType: "touch", preventFling: true });
      await until(() => page.evaluate(() => globalThis.__railRest), "the rail comes to rest");
      assert.equal(await inView(page), "2037-12-13", "the Dec 13 ticket is in view");
      await expectText(page, "#dayCount", /^Day 4 of 11/);
    },
  },
  {
    name: "scrolled to the bottom of a long day, a swipe lands at the bottom of the next day, never at the top",
    skip: { webkit: NO_TOUCH_SWIPE },
    async run({ page }) {
      await ready(page, { seed: TWO_LONG });
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await toBottom(page);
      await settled(page);
      const was = await place(page, "2037-12-12");
      assert.ok(was.top > 0, "the long day scrolls");
      await watchTop(page);
      const rail = await page.locator("#rail").boundingBox();
      const y = Math.max(rail.y, 0) + 40;
      await page.evaluate(() => {
        globalThis.__railRest = false;
        document.getElementById("rail").addEventListener("scrollend", () => (globalThis.__railRest = true), { once: true });
      });
      const touch = await page.context().newCDPSession(page);
      await touch.send("Input.synthesizeScrollGesture", { x: rail.x + rail.width * 0.8, y, xDistance: -rail.width * 0.6, yDistance: 0, gestureSourceType: "touch", preventFling: true });
      await until(() => page.evaluate(() => globalThis.__railRest), "the rail comes to rest");
      await expectText(page, "#dayCount", /^Day 4 of 11/);
      const now = await landsOn(page, "2037-12-13", (p) => Math.abs(p.gap - was.gap) <= 1, "Day 4 ends where Day 3 ended (" + was.gap + ")");
      assert.ok(now.top > 0, "not sent back to the top: " + JSON.stringify(now));
      const least = await page.evaluate(() => globalThis.__least);
      assert.ok(least >= now.top - 1, "no jump to the top and back on the way: least " + least + ", landed " + now.top);
    },
  },
  {
    name: "the squares keep the place: the bottom of a long day to the bottom of the next, and the top stays the top",
    async run({ page }) {
      await ready(page, { seed: TWO_LONG });
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await toBottom(page);
      await settled(page);
      const was = await place(page, "2037-12-12");
      await watchTop(page);
      await tapSquare(page, 3);
      const now = await landsOn(page, "2037-12-13", (p) => Math.abs(p.gap - was.gap) <= 1, "Day 4 ends where Day 3 ended (" + was.gap + ")");
      assert.ok(now.top > 0, "not sent back to the top: " + JSON.stringify(now));
      assert.ok((await page.evaluate(() => globalThis.__least)) >= now.top - 1, "no jump to the top and back on the way");
      // At the top of Day 4, a square back to today stays at the top (its
      // next stop, far down the ticket, is not pulled into view).
      await page.evaluate(() => { document.getElementById("vDays").scrollTop = 0; });
      await page.click('#pager .sq[data-i="2"]');
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view again");
      await settled(page);
      assert.equal(await page.evaluate(() => document.getElementById("vDays").scrollTop), 0, "still at the top");
      // Half way down today, a square to the shorter day keeps the same place.
      await page.evaluate(() => { document.getElementById("vDays").scrollTop = 150; });
      await tapSquare(page, 3);
      await until(async () => (await inView(page)) === "2037-12-13", "Day 4 is in view again");
      await settled(page);
      const kept = await page.evaluate(() => ({ top: document.getElementById("vDays").scrollTop, most: document.getElementById("vDays").scrollHeight - document.getElementById("vDays").clientHeight }));
      assert.equal(kept.top, 150, "the same place: " + JSON.stringify(kept));
    },
  },
  {
    name: "from the end of a long day, through a short day, to the end of the next long day",
    skip: { webkit: NO_TOUCH_SWIPE },
    async run({ page }) {
      await ready(page, { seed: LONG_SHORT_LONG });
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await toBottom(page);
      await settled(page);
      const was = await place(page, "2037-12-12");
      assert.ok(was.top > 0, "the long day scrolls");
      await watchTop(page);
      await swipe(page, "next");
      await expectText(page, "#dayCount", /^Day 4 of 11/);
      const shortEnd = await endOf(page, "2037-12-13");
      const short = await landsOn(page, "2037-12-13", (p) => Math.abs(p.top - shortEnd) <= 1, "at the short day's end (" + shortEnd + ")");
      assert.ok(short.top < was.top, "the short day's end is higher up: " + JSON.stringify({ was, short }));
      await swipe(page, "next");
      await expectText(page, "#dayCount", /^Day 5 of 11/);
      const now = await landsOn(page, "2037-12-14", (p) => Math.abs(p.gap - was.gap) <= 1, "Day 5 ends where Day 3 ended (" + was.gap + ")");
      assert.ok(now.top > short.top, "down again for the long day: " + JSON.stringify({ short, now }));
      assert.ok((await page.evaluate(() => globalThis.__least)) >= short.top - 1, "never higher than the short day's end on the way");
    },
  },
  {
    name: "a glide stopped between two days comes to rest on the nearer one, then keeps the place (the owner's recording, 2026-11-28)",
    async run({ page }) {
      await ready(page, { seed: LONG_SHORT_LONG });
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await toBottom(page);
      await settled(page);
      const at = await stopPartWay(page, 1);
      assert.ok(at > 0.5 && at < 1, "stopped past half way to Dec 13: " + at);
      // The phone then says the rail is at rest (in the recording the view
      // then glided to the top, the rail still between Dec 10 and Dec 11).
      await page.$eval("#rail", (r) => r.dispatchEvent(new Event("scrollend")));
      // The nearer day, squarely, and the reader at the end of it.
      const shortEnd = await endOf(page, "2037-12-13");
      await landsOn(page, "2037-12-13", (p) => Math.abs(p.top - shortEnd) <= 1, "at the short day's end (" + shortEnd + ")");
      await expectText(page, "#dayCount", /^Day 4 of 11/);
    },
  },
  {
    name: "a finger's glide stopped between two days with no scrollend (Safari) still comes to rest on a day",
    async run({ page }) {
      await ready(page, { seed: LONG_SHORT_LONG });
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      // Safari sends no scrollend for a glide stopped part way: none at all here.
      await page.evaluate(() => window.addEventListener("scrollend", (ev) => ev.stopPropagation(), true));
      // A finger touched the rail and lifted (the rail then knows it is swiped by touch).
      await page.$eval("#rail", (r) => { r.dispatchEvent(new Event("touchstart")); r.dispatchEvent(new Event("touchend")); });
      const at = await stopPartWay(page, -1);
      assert.ok(at < -0.5 && at > -1, "stopped past half way to Dec 11: " + at);
      // The rail's stillness is its rest (150 ms on the page's clock). On a phone that
      // means 150 ms with no movement; the page's clock is moved on only once the rail
      // has stood still in real time too. Moved on regardless, it fired the rest again
      // and again while the glide to the day was still under way, each time aiming it
      // anew, and on GitHub's slow WebKit the glide never got there (v93 gate, 2026-12-12).
      await until(async () => {
        await railStill(page);
        await page.clock.runFor(200);
        return (await inView(page)) === "2037-12-11";
      }, "Dec 11 is squarely in view").catch(async (e) => {
        throw new Error(e.message + ": " + JSON.stringify(await railAt(page)));
      });
      await expectText(page, "#dayCount", /^Day 2 of 11/);
    },
  },
  {
    // The gate's flake (2026-12-12, release af6be96): the stillness rest fired
    // before the scroll event of the rail's last move was delivered, so Days
    // still took the rail to be on Dec 12 and glided back there, the farther day.
    name: "a rest that comes before the rail's last move is told of still goes to the nearer day",
    async run({ page }) {
      await ready(page, { seed: LONG_SHORT_LONG });
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.evaluate(() => window.addEventListener("scrollend", (ev) => ev.stopPropagation(), true));
      await page.$eval("#rail", (r) => { r.dispatchEvent(new Event("touchstart")); r.dispatchEvent(new Event("touchend")); });
      const at = await page.evaluate(() => {
        const rail = document.getElementById("rail");
        const s = rail.firstElementChild.offsetWidth + (parseFloat(getComputedStyle(rail).columnGap) || 0);
        const from = rail.scrollLeft;
        // A scroll on Dec 12 starts the stillness wait ...
        rail.dispatchEvent(new Event("scroll"));
        // ... then the rail moves three quarters of the way to Dec 11, and the
        // scroll event of that move has not reached Days when the wait ends.
        globalThis.__unheard = 0;
        const hold = (ev) => {
          if (ev.target !== rail) return;
          ev.stopPropagation();
          globalThis.__unheard++;
          window.removeEventListener("scroll", hold, true);
        };
        window.addEventListener("scroll", hold, true);
        rail.style.scrollSnapType = "none";
        rail.scrollLeft = from - 0.75 * s;
        return (rail.scrollLeft - from) / s;
      });
      assert.ok(at < -0.5 && at > -1, "past half way to Dec 11: " + at);
      await until(() => page.evaluate(() => globalThis.__unheard === 1), "the move's scroll event is held back");
      // The wait ends (150 ms on the page's clock); with reduced motion the
      // rail is put on the day at once, so this one rest decides which.
      await page.clock.runFor(200);
      await until(async () => (await inView(page)) === "2037-12-11", "Dec 11 is squarely in view");
      await expectText(page, "#dayCount", /^Day 2 of 11/);
    },
  },
  {
    // Live bug (iPhone, 2026-12-12): the scroll-driven fan rotates a neighbouring
    // tall ticket, swinging its edge over the current ticket, and the later
    // neighbour painted on top, covering text and Edit on the right.
    name: "the current ticket's edges are never covered by a neighbouring ticket",
    async run({ page }) {
      await ready(page, { seed: LONG_SHORT_LONG });
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await settled(page);
      // Make both pages far taller than the screen so the fan's sideways swing is large.
      await page.evaluate(() => {
        for (const d of ["2037-12-12", "2037-12-13"]) {
          const pad = document.createElement("div");
          pad.style.height = "4000px";
          document.querySelector('#rail .pg[data-date="' + d + '"] .tk').appendChild(pad);
        }
      });
      await settled(page);
      const out = await page.evaluate(() => {
        const v = document.getElementById("vDays");
        const pg = document.querySelector('#rail .pg[data-date="2037-12-12"]');
        const r = pg.querySelector(".tk").getBoundingClientRect();
        const top = r.top + v.scrollTop;
        const res = [];
        // Scroll to a place well above, then well below, the ticket's vertical centre.
        for (const frac of [0.15, 0.85]) {
          v.scrollTop = Math.round(top + r.height * frac - v.clientHeight / 2);
          const vr = v.getBoundingClientRect();
          const t = pg.querySelector(".tk").getBoundingClientRect();
          const y = Math.min(Math.max(t.top, vr.top) + 200, vr.bottom - 100);
          for (const x of [t.right - 12, t.left + 12]) {
            const hit = document.elementFromPoint(x, y);
            res.push({ frac, x: Math.round(x), y: Math.round(y), inside: !!hit && !!hit.closest('#rail .pg[data-date="2037-12-12"]') });
          }
        }
        return res;
      });
      await settled(page);
      for (const h of out) assert.ok(h.inside, "the current ticket is on top at " + JSON.stringify(h));
    },
  },
  {
    name: "a place half way down a long day comes back after a short day",
    skip: { webkit: NO_TOUCH_SWIPE },
    async run({ page }) {
      await ready(page, { seed: LONG_SHORT_LONG });
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      const half = await page.evaluate(() => {
        const v = document.getElementById("vDays");
        v.scrollTop = Math.round((v.scrollHeight - v.clientHeight) / 2);
        return v.scrollTop;
      });
      await settled(page);
      assert.ok(half > 0);
      await swipe(page, "next");
      await expectText(page, "#dayCount", /^Day 4 of 11/);
      const shortEnd = await endOf(page, "2037-12-13");
      assert.ok(shortEnd < half, "the short day cannot go that far down: " + shortEnd);
      await landsOn(page, "2037-12-13", (p) => Math.abs(p.top - shortEnd) <= 1, "at the short day's end (" + shortEnd + ")");
      await swipe(page, "back");
      await expectText(page, "#dayCount", /^Day 3 of 11/);
      const back = await landsOn(page, "2037-12-12", (p) => p.top === half, "back where the reader was (" + half + ")");
      assert.equal(back.top, half);
    },
  },
  {
    name: "a day opened from the list where the view already is: that is the place a swipe keeps, not the end",
    skip: { webkit: NO_TOUCH_SWIPE },
    async run({ page }) {
      await ready(page, { seed: THEN_LONGER });
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      // To the end of today (the longer days go further down).
      await page.evaluate(() => {
        const v = document.getElementById("vDays");
        const rail = document.getElementById("rail");
        const pg = document.querySelector('#rail .pg[data-date="2037-12-12"]');
        const under = rail.getBoundingClientRect().bottom - parseFloat(getComputedStyle(rail).paddingBottom) - pg.getBoundingClientRect().bottom;
        v.scrollTop = v.scrollHeight - v.clientHeight - under;
      });
      await settled(page);
      const end = await place(page, "2037-12-12");
      assert.ok(end.top > 0, "today scrolls");
      // The counter is tapped where it is (Playwright's click would scroll the view up to it).
      await page.$eval("#dayCount", (b) => b.click());
      await atRest(page, "#allDays", { message: "the list opens" });
      await page.click('#allDays .ad-row[data-i="4"]');
      await until(async () => (await inView(page)) === "2037-12-14", "Day 5 is in view");
      await settled(page);
      const there = await place(page, "2037-12-14");
      assert.equal(there.top, end.top, "the longer day did not need to move the view: " + JSON.stringify({ end, there }));
      assert.ok(there.gap < end.gap - 2, "part way down Day 5, not at its end: " + JSON.stringify({ end, there }));
      await swipe(page, "next");
      await expectText(page, "#dayCount", /^Day 6 of 11/);
      await settled(page);
      const now = await place(page, "2037-12-15");
      assert.equal(now.top, there.top, "the place is kept, not Day 6's end: " + JSON.stringify({ there, now }));
    },
  },
  {
    name: "a day picked from the list still goes there: today's next stop on screen",
    async run({ page }) {
      await ready(page, { seed: TWO_LONG });
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await page.click('#pager .sq[data-i="3"]');
      await until(async () => (await inView(page)) === "2037-12-13", "Day 4 is in view");
      await page.evaluate(() => { document.getElementById("vDays").scrollTop = 0; });
      await page.click("#dayCount");
      await atRest(page, "#allDays", { message: "the list opens" });
      await page.click('#allDays .ad-row[data-i="2"]');
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await settled(page);
      assert.ok((await page.evaluate(() => document.getElementById("vDays").scrollTop)) > 0, "the view went down to the next stop");
    },
  },
  {
    name: "another phone’s stop appears, and the day in view stays",
    async run({ page }) {
      const backend = await ready(page);
      await until(async () => (await inView(page)) === "2037-12-12", "today is in view");
      await page.click("#pager .sq:nth-child(6)");
      await until(async () => (await inView(page)) === "2037-12-15", "Day 6 is in view");
      const env = await backend.handle({ key: "test-key", actor: "Aron", via: "app", action: "addStop", args: { stop: { id: "aronstop0001", date: "2037-12-12", time: "16:00", title: "Tower Records" } } });
      assert.equal(env.ok, true, JSON.stringify(env));
      await advance(page, backend, 20000);
      await until(() => page.evaluate((sel) => document.querySelectorAll(sel + " .r[data-id]").length === 6, tk("2037-12-12")), "the new stop is on the Dec 12 ticket");
      await expectText(page, "#dayCount", /^Day 6 of 11/);
      assert.equal(await inView(page), "2037-12-15");
    },
  },
  {
    name: "no sideways scroll of the page",
    async run({ page }) {
      await ready(page);
      const flat = () => page.evaluate(() => {
        const s = document.scrollingElement;
        return s.scrollWidth === s.clientWidth;
      });
      assert.equal(await flat(), true, "on Days");
      await page.click('[data-tab="money"]');
      await until(() => page.evaluate(() => document.getElementById("vMoney").classList.contains("is-active")), "Money shows");
      assert.equal(await flat(), true, "on Money");
    },
  },
  {
    name: "a phone holding the Plan 1 cache: Days paints from it without error, and Money is the same once the load lands (M4)",
    async run({ page }) {
      const backend = makeBackend(WITH_PLAN, { now: NOON12 });
      const old = await backend.fake.plan1Load();
      // The load waits, so the first paint is the Plan 1 cache alone.
      const real = backend.handle;
      let release;
      const gate = new Promise((r) => (release = r));
      backend.handle = async (body) => {
        if (body.action === "load") await gate;
        return real(body);
      };
      await open(page, { backend, tab: "days", storage: { "mat.cache": JSON.stringify({ data: old.data, rev: old.rev, loadedAt: NOON12 }) } });
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw from the cache");
      await expectText(page, "#dayCount", /^Day 3 of 11/);
      assert.ok((await text(page, tk("2037-12-12"))).includes("Shibuya Sky"), "the cached stops are on the ticket");
      assert.ok((await text(page, tk("2037-12-11") + " .tk-stay")).includes("Asakusa hotel"), "the cached stay is on its night");
      await page.click('#nav button[data-tab="money"]');
      const money = () => page.evaluate(() => ["say", "slip", "rc", "asideNote"].map((id) => (document.getElementById(id) || { textContent: "" }).textContent.replace(/\s+/g, " ").trim()));
      const before = await money();
      assert.ok(before[2].length > 0, "the receipt prints");
      release();
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(backend.requests.filter((r) => r.action === "load").length, 1, "the load landed");
      assert.deepEqual(await money(), before);
    },
  },
];
