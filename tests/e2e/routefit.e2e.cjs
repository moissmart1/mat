const assert = require("node:assert/strict");
const { SEED, open } = require("./helpers.cjs");
const fixture = require("../fixtures/dec9.json");

module.exports = [{
  name: "both station names fit on one line on either side of the arrow at 320 px",
  viewport: { width: 320, height: 640 },
  async run({ page }) {
    await open(page, { seed: { ...SEED, ...fixture }, tab: "days",
      nowMs: Date.parse("2026-12-09T07:00:00-05:00"), storage: { "mat.where": "off" } });
    const route = page.locator('#rail .pg[data-date="2026-12-09"] .tk-route');
    await route.waitFor();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const names = await route.evaluate(el => {
      const arrow = el.querySelector(".arr").getBoundingClientRect();
      return [...el.querySelectorAll(".stn b")].map((name, i) => {
        const range = document.createRange();
        range.selectNodeContents(name);
        const rect = range.getBoundingClientRect();
        return { text: name.textContent, lines: range.getClientRects().length,
          clear: i === 0 ? rect.right <= arrow.left : rect.left >= arrow.right,
          complete: name.scrollWidth <= name.clientWidth + 1 };
      });
    });
    assert.deepEqual(names, ["レイクポート", "東京"].map(text => ({ text, lines: 1, clear: true, complete: true })));
  },
}];
