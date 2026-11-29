// 伝言 on an open stop: Copy meeting details puts the name, time and place on
// the clipboard and pins a note showing exactly that. The plan is
// tests/fixtures/plan.json over the seed; the clock is 13:20 on Dec 12 in Japan.

const assert = require("node:assert/strict");
const { WITH_PLAN, open, until, text } = require("./helpers.cjs");

const SKY = "planstop1203";
const SKY_TEXT = "Shibuya Sky\nSat Dec 12, 14:00\nMeet: Shibuya Sky\n渋谷";
const row = '.r[data-id="' + SKY + '"]';

async function ready(page) {
  const backend = await open(page, { seed: WITH_PLAN, tab: "days" });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
  const opened = await page.evaluate((sel) => document.querySelector(sel).classList.contains("is-open"), row);
  if (!opened) await page.click(row + " .r-b");
  await until(
    () => page.evaluate((sel) => {
      const r = document.querySelector(sel);
      const d = r.querySelector(".r-more > div");
      return r.classList.contains("is-open") && d.clientHeight === d.scrollHeight;
    }, row),
    "the stop opens",
  );
  return backend;
}
const tap = (page) => page.click(row + " .r-msg");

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
      assert.equal(await page.evaluate(() => [...document.querySelectorAll(".r-msg")].every((b) => b.getBoundingClientRect().height >= 43.5)), true);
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
];
