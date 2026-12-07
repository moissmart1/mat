// 伝言 on an open stop: Copy meeting details puts the name, time and place on
// the clipboard and pins a note showing exactly that. The plan is
// tests/fixtures/plan.json over the seed; the clock is 13:20 on Dec 12 in Japan.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { SEED, WITH_PLAN, open, until, text } = require("./helpers.cjs");
const TWELVE = { ...SEED, ...JSON.parse(fs.readFileSync(path.join(__dirname, "..", "fixtures", "dec9.json"), "utf8")) };

const SKY = "planstop1203";
const SKY_TEXT = "Shibuya Sky\nSat Dec 12, 14:00\nMeet: Shibuya Sky\n渋谷";
const row = '.r[data-id="' + SKY + '"]';

async function ready(page, { seed = WITH_PLAN, id = SKY, tickets = 11, nowMs } = {}) {
  const rw = '.r[data-id="' + id + '"]';
  const backend = await open(page, { seed, tab: "days", ...(nowMs ? { nowMs } : {}) });
  await until(() => page.evaluate((n) => document.querySelectorAll("#rail .pg .tk").length === n, tickets), "the tickets draw");
  const opened = await page.evaluate((sel) => document.querySelector(sel).classList.contains("is-open"), rw);
  if (!opened) await page.click(rw + " .r-b");
  await until(
    () => page.evaluate((sel) => {
      const r = document.querySelector(sel);
      const d = r.querySelector(".r-more > div");
      return r.classList.contains("is-open") && d.clientHeight === d.scrollHeight;
    }, rw),
    "the stop opens",
  );
  // The day's ticket is tilted until its glide has ended (a tilted key measures taller): wait for it to lie straight.
  await until(async () => {
    await page.clock.runFor(60);
    return page.evaluate((sel) => {
      const b = document.querySelector(sel + " .r-msg, " + sel + " .r-edit");
      return Math.abs(b.getBoundingClientRect().height - b.offsetHeight) < 0.6;
    }, rw);
  }, "the ticket lies straight");
  return backend;
}
// The page's clock is faked: a frame (the note's announcement waits one) comes when it runs.
// A copy brings its note into view with a smooth scroll of the Days view, which
// runs on the browser's real clock. A tap aimed while it glides finds the key
// "not stable", and Playwright's retry scrolls the key into view itself, moving
// the strip of tickets sideways onto the day before: the stop's own ticket is
// then a neighbour, and the tap only goes back to its day, copying nothing (CI
// run 47564890835, the refused copy's case), and closing the stop while the
// strip glides back (run 47605904996: the 44 px look found no key above or
// below it). Two equal looks are not enough on their own: on a busy runner
// both can come before the glide's first frame. So a tap waits for what the
// glide is for: the strip squarely on the stop's day, the note (after a copy)
// in view above the bar and the next-ticket slot as Days puts it (js/views/days.js
// readable), and then the view and the key in the same place on two looks in a row.
const tap = async (page) => {
  let last = null;
  await until(async () => {
    const now = await page.evaluate((s) => {
      const rail = document.getElementById("rail");
      const pg = document.querySelector(s).closest(".pg");
      if (Math.abs(rail.scrollLeft - (pg.offsetLeft - rail.firstElementChild.offsetLeft)) > 1) return null;
      const v = document.getElementById("vDays").getBoundingClientRect();
      const note = document.querySelector(s + " .r-memo");
      if (note) {
        const over = (id) => {
          const n = document.getElementById(id);
          if (!n || n.hidden || !n.offsetHeight) return 0;
          const r = n.getBoundingClientRect();
          return r.left < v.right && r.right > v.left ? Math.max(0, v.bottom - r.top) : 0;
        };
        const r = note.getBoundingClientRect();
        // 3 px for the note's slight turn (its box is a little taller than the paper).
        if (r.top < v.top - 3 || r.bottom > v.bottom - Math.max(over("nav"), over("nextTicket")) - 8 + 3) return null;
      }
      const b = document.querySelector(s + " .r-msg").getBoundingClientRect();
      return [document.getElementById("vDays").scrollTop, rail.scrollLeft, b.left, b.top].join(",");
    }, row);
    const same = now !== null && now === last;
    last = now;
    return same;
  }, "the key holds still, on its day, with the note in view");
  await page.click(row + " .r-msg");
  await page.clock.runFor(60);
};

module.exports = [
  {
    name: "Copy meeting details copies three lines and the note shows the same text",
    async run({ page }) {
      await ready(page);
      assert.equal(await text(page, row + " .r-msg"), "伝言Copy meeting details");
      await tap(page);
      await until(() => page.evaluate((s) => document.querySelector(s + " .r-msg").classList.contains("is-done"), row), "the key reads Copied");
      assert.equal(await text(page, row + " .r-msg"), "Copied ✓");
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(copied, SKY_TEXT);
      assert.equal(await page.evaluate((s) => document.querySelector(s + " .r-memo pre").textContent, row), SKY_TEXT);
      for (const bad of ["example.test", "http", "Entrance is on floor 14", "Yamanote"]) assert.equal(copied.includes(bad), false, bad);
      assert.match(await text(page, row + " .r-memo small"), /Only the name, time and place\. No link, ticket or booking number\./);
      // A second tap keeps one note.
      await tap(page);
      assert.equal(await page.evaluate((s) => document.querySelectorAll(s + " .r-memo").length, row), 1);
      // 44 px to tap, the look of Edit: just above and below the key still hit it.
      const hit = await page.evaluate((s) => {
        const b = document.querySelector(s + " .r-msg");
        const r = b.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const at = (y) => document.elementFromPoint(x, y);
        const edit = document.querySelector(s + " .r-edit").getBoundingClientRect();
        const bl = at(r.bottom + 5);
        return { above: b.contains(at(r.top - 5)), below: b.contains(bl) || (bl && bl.outerHTML.slice(0, 80)), plain: r.height < 40, sameAsEdit: Math.abs(r.height - edit.height) < 1 };
      }, row);
      assert.deepEqual(hit, { above: true, below: true, plain: true, sameAsEdit: true });
      // The note stands after the caption that belongs to Directions.
      assert.equal(await page.evaluate((s) => document.querySelector(s + " .r-why").nextElementSibling.classList.contains("r-memo"), row), true);
      assert.equal(await page.evaluate((s) => document.querySelector(s + " .r-msg").hasAttribute("aria-label"), row), false);
      if (process.env.MAT_TAB_SHOTS) {
        await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "center" }), row + " .r-memo");
        await page.screenshot({ path: process.env.MAT_TAB_SHOTS + "/built-132-copied.png" });
      }
    },
  },
  {
    name: "the note goes when the stop is closed",
    async run({ page }) {
      await ready(page);
      await tap(page);
      await until(() => page.evaluate((s) => !!document.querySelector(s + " .r-memo"), row), "the note");
      await page.click(row + " .r-b");
      await until(() => page.evaluate((s) => !document.querySelector(s + " .r-memo"), row), "the note is gone");
    },
  },
  {
    name: "it still copies with the backend unreachable",
    async run({ page }) {
      const backend = await ready(page);
      backend.failWith = "network";
      await tap(page);
      await until(() => page.evaluate((s) => document.querySelector(s + " .r-msg").classList.contains("is-done"), row), "the key reads Copied");
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), SKY_TEXT);
    },
  },
  {
    name: "with the clipboard refused the note says to press and hold",
    async run({ page }) {
      await ready(page);
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", { configurable: true, get: () => ({ writeText: () => Promise.reject(new Error("no")) }) });
        document.execCommand = () => false;
      });
      await tap(page);
      await until(() => page.evaluate((s) => !!document.querySelector(s + " .r-memo"), row), "the note");
      assert.match(await text(page, row + " .r-memo-h"), /Couldn’t copy\. Press and hold the text to copy it/);
      assert.equal(await page.evaluate((s) => document.querySelector(s + " .r-msg").classList.contains("is-done"), row), false);
      assert.equal(await page.evaluate((s) => document.querySelector(s + " .r-memo pre").textContent, row), SKY_TEXT);
      assert.equal(await page.evaluate((s) => getComputedStyle(document.querySelector(s + " .r-memo pre")).userSelect, row), "text");
    },
  },
  {
    name: "320 px wide the keys wrap and the note fits",
    viewport: { width: 320, height: 700 },
    async run({ page }) {
      await ready(page);
      await tap(page);
      await until(() => page.evaluate((s) => !!document.querySelector(s + " .r-memo"), row), "the note");
      const fit = await page.evaluate((s) => {
        const m = document.querySelector(s + " .r-memo").getBoundingClientRect();
        const t = document.querySelector(s).closest(".tk").getBoundingClientRect();
        return { in: m.left >= t.left - 1 && m.right <= t.right + 1, wide: document.documentElement.scrollWidth <= 320 };
      }, row);
      assert.deepEqual(fit, { in: true, wide: true });
    },
  },
  {
    name: "an eve stop (Dec 8, New York) copies with its zone",
    async run({ page }) {
      await ready(page, { seed: TWELVE, id: "dec9stop0801", tickets: 12, nowMs: Date.parse("2037-12-08T12:00:00-05:00") });
      await page.click('.r[data-id="dec9stop0801"] .r-msg');
      await until(() => page.evaluate(() => !!document.querySelector(".r-memo")), "the note");
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(copied.split("\n")[1], "Tue Dec 8, 17:10 (New York time)");
    },
  },
  {
    name: "a click and a selection inside the note leave the stop open",
    async run({ page }) {
      await ready(page);
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", { configurable: true, get: () => ({ writeText: () => Promise.reject(new Error("no")) }) });
        document.execCommand = () => false;
      });
      await tap(page);
      await until(() => page.evaluate((s) => !!document.querySelector(s + " .r-memo"), row), "the note");
      await page.click(row + " .r-memo pre");
      const box = await page.locator(row + " .r-memo pre").boundingBox();
      await page.mouse.move(box.x + 2, box.y + 4);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 4, box.y + box.height - 4);
      await page.mouse.up();
      assert.equal(await page.evaluate((s) => document.querySelector(s).classList.contains("is-open") && !!document.querySelector(s + " .r-memo"), row), true);
      assert.notEqual(await page.evaluate(() => String(getSelection())), "");
    },
  },
  {
    name: "a copy refused right after one that worked puts the key back",
    async run({ page }) {
      await ready(page);
      await tap(page);
      await until(() => page.evaluate((s) => document.querySelector(s + " .r-msg").classList.contains("is-done"), row), "Copied");
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", { configurable: true, get: () => ({ writeText: () => Promise.reject(new Error("no")) }) });
        document.execCommand = () => false;
      });
      await tap(page);
      await until(() => page.evaluate((s) => !document.querySelector(s + " .r-msg").classList.contains("is-done"), row), "the key is back");
      assert.equal(await text(page, row + " .r-msg"), "伝言Copy meeting details");
      await until(() => page.evaluate((s) => /Couldn’t copy/.test(document.querySelector(s + " .r-memo-t").textContent), row), "the note says so");
    },
  },
  // ---- #152 C: 集合 Lost? Send the meeting spot, on the closed row of the stop the group is out for ----
  ...[[390, 844], [320, 568]].map(([width, height]) => ({
    name: "(#152 C) at " + width + ": 13:20, the Sky deck at 14:00: the Lost line on its closed row only; a tap opens the stop and copies the meeting spot",
    viewport: { width, height },
    async run({ page }) {
      await ready(page);
      await page.evaluate(() => { Object.defineProperty(navigator, "share", { configurable: true, value: undefined }); }); // the old path: copy
      await page.click(row + " .r-b"); // closed, as people find it
      await until(() => page.evaluate((s) => !document.querySelector(s).classList.contains("is-open"), row), "the stop closes");
      assert.equal(await page.locator("#rail .r-lost").count(), 1, "one line on the whole rail");
      assert.equal(await text(page, row + " .r-lost"), "集合Meet at Shibuya SkyLost? Send this to the chat");
      assert.equal(await page.getAttribute(row + " .r-lost", "aria-label"), "Meet at Shibuya Sky. Lost? Send this to the chat", "holds the visible words (voice control)");
      const look = await page.evaluate((s) => {
        const r = document.querySelector(s);
        const l = r.querySelector(".r-lost");
        const b = l.getBoundingClientRect();
        const t = r.closest(".tk").getBoundingClientRect();
        return { own: l.parentElement === r && !l.closest(".r-b"), tall: b.height >= 44, inside: b.left >= t.left - 0.5 && b.right <= t.right + 0.5, lines: l.querySelector("small").getClientRects().length <= (innerWidth === 320 ? 2 : 1), sideways: document.documentElement.scrollWidth > innerWidth };
      }, row);
      assert.deepEqual(look, { own: true, tall: true, inside: true, lines: true, sideways: false });
      if (process.env.MAT_TAB_SHOTS) await page.screenshot({ path: process.env.MAT_TAB_SHOTS + "/152-C-" + width + ".png" });
      await page.click(row + " .r-lost");
      await page.clock.runFor(60);
      await until(() => page.evaluate((s) => document.querySelector(s).classList.contains("is-open"), row), "the stop opens");
      await until(() => page.evaluate((s) => !!document.querySelector(s + " .r-memo"), row), "the note");
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), SKY_TEXT);
      assert.equal(await page.evaluate((s) => document.querySelector(s + " .r-memo pre").textContent, row), SKY_TEXT);
      // A second tap copies again and leaves the stop open.
      await page.click(row + " .r-lost");
      await page.clock.runFor(60);
      assert.equal(await page.evaluate((s) => document.querySelector(s).classList.contains("is-open"), row), true);
      assert.equal(await page.evaluate((s) => document.querySelectorAll(s + " .r-memo").length, row), 1);
    },
  })),
  {
    name: "(#152 A) with navigator.share the tap shares the meeting text and the row stays shut; a cancelled share says nothing",
    async run({ page }) {
      await ready(page);
      await page.click(row + " .r-b");
      await until(() => page.evaluate((s) => !document.querySelector(s).classList.contains("is-open"), row), "the stop closes");
      await page.evaluate(() => { window.__shared = []; navigator.share = (d) => { window.__shared.push(d); return Promise.reject(new DOMException("cancelled", "AbortError")); }; });
      await page.click(row + " .r-lost");
      await page.clock.runFor(60);
      assert.deepEqual(await page.evaluate(() => window.__shared), [{ text: SKY_TEXT }]);
      assert.equal(await page.evaluate((s) => document.querySelector(s).classList.contains("is-open") || !!document.querySelector(s + " .r-memo"), row), false, "row stays shut, nothing copied");
    },
  },
  {
    name: "(#152 A) a note's meet at: line is the spot printed on the Lost? line and shared",
    async run({ page }) {
      const seed = { ...WITH_PLAN, stops: WITH_PLAN.stops.map((x) => (x.id === SKY ? { ...x, note: "Bring cash. meet at: Made-up North Exit. Then up." } : x)) };
      await ready(page, { seed });
      await page.click(row + " .r-b");
      await until(() => page.evaluate((s) => !document.querySelector(s).classList.contains("is-open") && !!document.querySelector(s + " .r-lost"), row), "closed with the line");
      assert.equal(await text(page, row + " .r-lost"), "集合Meet at Made-up North ExitLost? Send this to the chat");
    },
  },
  {
    name: "(#152 A) a long spot keeps to two lines",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      const seed = { ...WITH_PLAN, stops: WITH_PLAN.stops.map((x) => (x.id === SKY ? { ...x, place: "The far north side of the big square beside the tall glass tower with the clock, second gate after the fountain, left of the kiosk" } : x)) };
      await ready(page, { seed });
      await until(() => page.evaluate((s) => !!document.querySelector(s + " .r-lost"), row), "the line");
      const r = await page.evaluate((s) => { const st = document.querySelector(s + " .r-lost strong"); const lh = parseFloat(getComputedStyle(st).lineHeight); return { lines: Math.round(st.getBoundingClientRect().height / lh), sideways: document.documentElement.scrollWidth > innerWidth }; }, row);
      assert.deepEqual(r, { lines: 2, sideways: false });
    },
  },
  {
    name: "(#152 C) 14:30, the Sky deck under way (#188 B: Lost? for the first hour): its row is dimmed but the Lost line is not; 12:00 (lunch, no place, next): no line at all",
    async run({ page }) {
      await open(page, { seed: WITH_PLAN, tab: "days", nowMs: Date.parse("2037-12-12T14:30:00+09:00") });
      await until(() => page.evaluate((s) => !!document.querySelector(s + " .r-lost"), row), "the Lost line on the Sky deck");
      const dim = await page.evaluate((s) => {
        const r = document.querySelector(s);
        const op = (n) => Number(getComputedStyle(n).opacity);
        // The name's own dimming: the .r-b's (ours) or the .r-n's inside it (Who paid?, #181 C, when the row also asks).
        const name = op(r.querySelector(".r-b")) * op(r.querySelector(".r-n"));
        const who = r.querySelector(".r-who");
        return { done: r.classList.contains("is-done"), row: op(r), time: op(r.querySelector(".r-t")) >= 0.3 && op(r.querySelector(".r-t")) <= 0.45, name: name >= 0.3 && name <= 0.45, lost: op(r.querySelector(".r-lost")), who: who ? op(who) * op(r.querySelector(".r-b")) : 1 };
      }, row);
      assert.deepEqual(dim, { done: true, row: 1, time: true, name: true, lost: 1, who: 1 });
      assert.equal(await page.locator("#rail .r-lost").count(), 1);
    },
  },
  {
    name: "(#152 C) 12:00: lunch at 12:30 is next and has no place: no Lost line anywhere",
    async run({ page }) {
      await open(page, { seed: WITH_PLAN, tab: "days", nowMs: Date.parse("2037-12-12T12:00:00+09:00") });
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length > 0), "the tickets draw");
      await until(() => page.evaluate(() => !!document.querySelector('.r[data-id="planstop1202"].is-next')), "lunch is next");
      assert.equal(await page.locator("#rail .r-lost").count(), 0);
    },
  },
];
