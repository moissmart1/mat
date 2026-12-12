// The day counter looks tappable (issue #190 B, option A): a boxed "全日程 All days ▼"
// beside the number, short ("全日程 ▼") at 320 px.
// The plan is tests/fixtures/plan.json (Dec 10 to 20), eleven days. Every name is made up.

const assert = require("node:assert/strict");
const { WITH_PLAN, NOON12, makeBackend, open, until, atRest } = require("./helpers.cjs");

const DEFS = ["Aa", "Bb", "Cc"].map((n, i) => ({ id: "d0" + (i + 1), date: "2037-12-1" + i, name_ja: "試" + (i + 1), name_en: "Test " + n, place: "Place " + n, motif: "crest", ink: "shu", shape: "round" }));
const DAY = 24 * 3600 * 1000;

async function ready(page, { nowMs = NOON12, defs = DEFS } = {}) {
  const backend = makeBackend(WITH_PLAN, { now: nowMs });
  for (const d of defs) backend.fake.tables.StampDefs.push({ ...d });
  await open(page, { backend, nowMs, tab: "days" });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg").length === 11), "the tickets draw");
  return backend;
}

// The mark and the number on one line, the mark inside the phone and clear of the ring, the words as wanted.
async function measure(page) {
  return page.evaluate(() => {
    const c = document.getElementById("dayCount");
    const n = c.querySelector(".bar-n");
    const wordEl = c.querySelector("i");
    const m = c.querySelector(".bar-all");
    const r = (e) => e.getBoundingClientRect();
    const ring = document.getElementById("stampBtn");
    const w = getComputedStyle(m, "::before").content.replace(/"/g, "");
    return {
      text: c.textContent,
      words: w,
      after: !wordEl || (r(wordEl).left < r(m).left || r(wordEl).top < r(m).top), // the mark follows the word
      mark: m.getAttribute("aria-hidden"),
      popup: c.getAttribute("aria-haspopup"),
      sameLine: Math.abs((r(wordEl || n).top + r(wordEl || n).bottom) / 2 - (r(m).top + r(m).bottom) / 2) < 3,
      inside: r(m).left >= 0 && r(m).right <= innerWidth,
      // Beside the ring on one line, or (with the Settings seal at the corner, look C) the ring on the squares' line: never over it.
      clearOfRing: ring.hidden ? true : [c, m].every((e) => { const a = r(e), b = r(ring); return a.right <= b.left + 0.5 || a.bottom <= b.top + 0.5 || b.right <= a.left + 0.5 || b.bottom <= a.top + 0.5; }),
      // The squares never sit under the counter: on a line of their own, or beside it.
      clearOfSquares: r(document.getElementById("pager")).top >= r(c).bottom - 1 || r(document.getElementById("pager")).left >= r(c).right,
      high: Math.round(r(m).height),
      side: document.documentElement.scrollWidth <= innerWidth,
    };
  });
}

const cases = [];
for (const [w, h] of [[390, 844], [320, 568]]) {
  for (const [label, offset, re] of [["today", 0, /^Day 3 of 11 ?today$/], ["tomorrow", -DAY * 3, /^Day 1 of 11 ?tomorrow$/], ["in 12 days", -DAY * 14, /^Day 1 of 11 ?in 12 days$/]]) {
    cases.push({
      name: "the mark beside the number with the stamp ring, " + label + ", at " + w,
      viewport: { width: w, height: h },
      async run({ page }) {
        await ready(page, { nowMs: NOON12 + offset });
        await until(() => page.evaluate(() => !document.getElementById("stampBtn").hidden), "the ring shows");
        const m = await measure(page);
        assert.match(m.text, re, "the counter's text is unchanged: " + m.text);
        assert.equal(m.words, w <= 350 ? "全日程" : "全日程 All days", JSON.stringify(m));
        assert.equal(m.mark, "true");
        assert.equal(m.after, true, "the mark follows the word: " + JSON.stringify(m));
        assert.equal(m.popup, "dialog");
        assert.equal(m.sameLine, true, JSON.stringify(m));
        assert.equal(m.inside && m.clearOfRing && m.clearOfSquares && m.side, true, JSON.stringify(m));
        assert.equal(m.high, 22);
      },
    });
  }
  cases.push({
    name: "without the stamp ring the mark and the squares each have a line, at " + w,
    viewport: { width: w, height: h },
    async run({ page }) {
      await ready(page, { defs: [] });
      const m = await measure(page);
      assert.equal(m.words, w <= 350 ? "全日程" : "全日程 All days", JSON.stringify(m));
      assert.equal(m.sameLine && m.inside && m.clearOfSquares && m.side, true, JSON.stringify(m));
    },
  });
}

module.exports = [
  ...cases,
  {
    name: "a tap on the counter or its mark still opens All days",
    async run({ page }) {
      await ready(page);
      await page.click("#dayCount .bar-all");
      await atRest(page, "#allDays", { message: "All days opens" });
    },
  },
];
