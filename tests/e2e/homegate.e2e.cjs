// #58 (option 2): the no-key gate in the Home Screen app says why opening the link again does not help, and what to do.
// In Safari the gate keeps its own words. Set MAT_GATE_SHOT to a file path to save the 390 px picture.

const assert = require("node:assert/strict");
const { SEED, NOON12, open, until, expectText, visible } = require("./helpers.cjs");

const HOME = "The Home Screen app keeps its own sign-in. Find the email or message with your MAT link, press and hold the link or its button, choose Copy Link, then paste it here.";
const SAFARI = "Nothing of the trip is on this phone yet. Open your MAT link from your email again, or paste it here.";

module.exports = [
  {
    name: "#58: the Home Screen app's gate tells how to copy the link, and keeps the paste box",
    async run({ page }) {
      await page.addInitScript(() => {
        const real = window.matchMedia.bind(window);
        window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { ...real(q), matches: true, media: q } : real(q));
      });
      await open(page, { seed: SEED, nowMs: NOON12, key: null });
      await until(() => visible(page, "#gate"), "the gate shows");
      assert.equal(await page.evaluate(() => matchMedia("(display-mode: standalone)").matches), true, "standalone is emulated");
      await expectText(page, "#gate p", HOME);
      assert.ok(await visible(page, "#keyPaste"), "the paste box stays");
      assert.ok(await visible(page, "#keyGo"));
      if (process.env.MAT_GATE_SHOT) await page.screenshot({ path: process.env.MAT_GATE_SHOT });
    },
  },
  {
    name: "#58: in Safari the gate keeps its old words",
    async run({ page }) {
      await open(page, { seed: SEED, nowMs: NOON12, key: null });
      await until(() => visible(page, "#gate"), "the gate shows");
      await expectText(page, "#gate p", SAFARI);
      assert.equal(await page.evaluate(() => document.getElementById("gate").innerText.includes("Home Screen app keeps")), false);
      assert.ok(await visible(page, "#keyPaste"));
    },
  },
];
