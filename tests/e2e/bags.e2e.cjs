// Bags sent ahead, step 1 (display only): a stop whose Sign is 発送, 受取 or 預け is a bag line; the evening
// before a morning send says "Pack tonight"; the days between say "On its way". Made-up trip over the plan
// fixture: Aron's bag goes Dec 12 09:30 (front desk), comes Dec 14 19:00 (lodge desk).

const assert = require("node:assert/strict");
const { WITH_PLAN, open, until, atRest } = require("./helpers.cjs");

const D = (n) => "2037-12-" + n;
const at = (d, hm) => Date.parse(`${d}T${hm}:00+09:00`);
const BAGS = [
  { id: "bagstop000001", date: D(12), time: "09:30", title: "Aron's board bag", detail: "Front desk, before 10:00. Cash.", signJp: "発送", travelMin: 0 },
  { id: "bagstop000002", date: D(14), time: "19:00", title: "Aron's board bag", detail: "Niseko lodge front desk. Open until 21:00.", signJp: "受取", travelMin: 0 },
  { id: "bagstop000003", date: D(14), time: "20:00", title: "Dinner in the village", detail: "", travelMin: 0 },
];
const seed = () => ({ ...WITH_PLAN, stops: [...WITH_PLAN.stops, ...BAGS.map((b) => ({ ...b }))] });

async function ready(page, nowMs, opts = {}) {
  const backend = await open(page, { seed: seed(), tab: "days", nowMs, ...opts });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
  return backend;
}
const pg = (d) => '#rail .pg[data-date="' + d + '"]';
const read = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((n) => n.innerText.replace(/\s+/g, " ").trim()), sel);
const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

module.exports = [
  {
    name: "the send reads Send Aron's board bag with 発送 Bags out; the arrival reads Collect with 受取 and no Who paid?",
    async run({ page }) {
      await ready(page, at(D(14), "19:40"));
      assert.deepEqual(await read(page, pg(D(12)) + ' .r[data-id="bagstop000001"] .r-n'), ["Send Aron's board bag"]);
      assert.deepEqual(await read(page, pg(D(12)) + ' .r[data-id="bagstop000001"] .r-fx.bag'), ["発送 Bags out"]);
      assert.deepEqual(await read(page, pg(D(12)) + ' .r[data-id="bagstop000001"] .r-j'), [""]);
      assert.deepEqual(await read(page, pg(D(14)) + ' .r[data-id="bagstop000002"] .r-n'), ["Collect Aron's board bag"]);
      assert.deepEqual(await read(page, pg(D(14)) + ' .r[data-id="bagstop000002"] .r-fx.bag'), ["受取 Bags in"]);
      // The arrival has passed (19:40, dinner is next) and nothing was paid: no Who paid? on it.
      assert.equal(await page.locator(pg(D(14)) + " .r-who").count(), 0);
      assert.equal(await page.evaluate(() => document.querySelectorAll("#rail .r-who").length), 0);
    },
  },
  {
    name: "the evening before shows Pack tonight with the time and the day back, not dimmed at 23:00, and not openable",
    async run({ page }) {
      await ready(page, at(D(11), "23:00"));
      const rows = await read(page, pg(D(11)) + " .r.is-pack");
      assert.equal(rows.length, 1);
      assert.match(rows[0], /^今夜 Pack tonight 荷造 Aron's board bag goes tomorrow, 09:30 It is back on \w{3} Dec 14\. Keep an overnight bag with you\.$/);
      const st = await page.evaluate((sel) => {
        const r = document.querySelector(sel);
        return { op: getComputedStyle(r).opacity, id: r.dataset.id || "", role: r.getAttribute("role") || "", cur: getComputedStyle(r).cursor };
      }, pg(D(11)) + " .r.is-pack");
      assert.equal(st.op, "1");
      assert.equal(st.id, "");
      assert.equal(st.role, "");
      assert.equal(st.cur, "default");
      // A tap on it opens nothing and breaks nothing.
      await page.click(pg(D(11)) + " .r.is-pack .r-n");
      assert.equal(await page.evaluate(() => document.querySelectorAll("#rail .r.is-open").length), 0);
      // Only the day before: none on the 10th or the 12th.
      assert.equal(await page.locator(pg(D(12)) + " .r.is-pack").count(), 0);
      assert.equal(await page.locator(pg("2037-12-10") + " .r.is-pack").count(), 0);
    },
  },
  {
    name: "the day between shows one On its way line; none on the send day or the arrival day",
    async run({ page }) {
      await ready(page, at(D(13), "10:10"));
      const lines = await read(page, pg(D(13)) + " .tk-bagline");
      assert.equal(lines.length, 1);
      assert.match(lines[0], /^輸送中 On its way: Aron's board bag\. Niseko lodge front desk, \w{3} Dec 14\.$/);
      assert.equal(await page.locator(pg(D(12)) + " .tk-bagline").count(), 0);
      assert.equal(await page.locator(pg(D(14)) + " .tk-bagline").count(), 0);
      assert.equal(await page.locator("#rail .tk-bagline").count(), 1);
    },
  },
  {
    name: "a used day shows no pack row and no On its way line",
    async run({ page }) {
      await ready(page, at(D(15), "12:00"));
      assert.equal(await page.evaluate(() => document.querySelectorAll("#rail .r.is-pack, #rail .tk-bagline").length), 0);
      // The marks on the bag rows themselves stay (they are stops).
      assert.deepEqual(await read(page, pg(D(12)) + ' .r[data-id="bagstop000001"] .r-fx.bag'), ["発送 Bags out"]);
    },
  },
  {
    name: "changing the sign to 渋谷 makes the send an ordinary stop again, and the evening before and the day between lose their lines",
    async run({ page }) {
      await ready(page, at(D(11), "23:00"));
      assert.equal(await page.locator("#rail .tk-bagline").count(), 1);
      assert.equal(await page.locator("#rail .r.is-pack").count(), 1);
      const row = pg(D(12)) + ' .r[data-id="bagstop000001"]';
      await page.locator(row + " .r-b").dispatchEvent("click");
      await until(() => page.evaluate((s) => document.querySelector(s).classList.contains("is-open"), row), "the stop opens");
      await until(() => page.evaluate((s) => { const r = document.querySelector(s); const d = r.querySelector(".r-more > div"); return !d || d.clientHeight === d.scrollHeight; }, row), "it has slid open");
      await page.locator(row + " .r-edit").dispatchEvent("click");
      await atRest(page, "#stop");
      await page.fill("#stSign", "渋谷");
      await page.click("#stSave");
      await atRest(page, "#stop", { open: false });
      await until(() => page.evaluate((s) => document.querySelector(s + " .r-n").innerText.trim() === "Aron's board bag", row), "now an ordinary stop");
      assert.equal(await page.locator(row + " .r-fx.bag").count(), 0);
      assert.deepEqual(await read(page, row + " .r-j"), ["渋谷"]);
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .tk-bagline, #rail .r.is-pack").length === 0), "the lines go");
    },
  },
  {
    name: "320 px: the mark wraps, the box does not, nothing scrolls sideways",
    viewport: { width: 320, height: 640 },
    async run({ page }) {
      await ready(page, at(D(11), "23:00"));
      assert.equal(await noSideways(page), true);
      const box = await page.evaluate((sel) => {
        const b = document.querySelector(sel + " .r.is-pack .r-fx.bag b");
        const r = b.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height) };
      }, pg(D(11)));
      assert.ok(box.h < 24, "the box stays one line: " + JSON.stringify(box));
    },
  },
];
