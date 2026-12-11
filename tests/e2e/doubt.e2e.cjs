// 2026-12-10: one refusal (bad_key) never signs out a phone whose key has
// opened the trip there. The first keeps the saved trip and says so on the
// bar; the phone asks again a minute on; only a refusal at least a minute
// after the first takes the trip off (js/store.js, KEY_DOUBTED). The page's
// clock is the fake one (advance).

const assert = require("node:assert/strict");
const { WITH_PLAN, NOON12, open, advance, until, text, expectText, visible } = require("./helpers.cjs");

const STOP = "Meiji Shrine";
const DOUBTED = "The trip didn’t recognise this phone just now; trying again.";
const drawn = (page) => page.evaluate((t) => document.body.innerText.includes(t), STOP);
const kept = (page) => page.evaluate(() => [localStorage.getItem("mat.key") !== null, localStorage.getItem("mat.cache") !== null]);
const state = (page) => page.evaluate(() => [globalThis.__matTest.store.state.status, globalThis.__matTest.store.state.keyRefused]);

async function ready(page) {
  const backend = await open(page, { seed: WITH_PLAN, nowMs: NOON12, tab: "days", own: "Aron" });
  await until(() => drawn(page), "the trip is drawn");
  return backend;
}

module.exports = [
  {
    name: "a phone with a saved trip: one refusal keeps the trip and says so; a second a minute later takes it off",
    async run({ page }) {
      const backend = await ready(page);
      backend.failWith = "bad_key";
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await expectText(page, "#ubarT", DOUBTED);
      assert.deepEqual(await state(page), ["ready", false]);
      assert.equal(await visible(page, "#gate"), false, "no no-key screen");
      assert.equal(await drawn(page), true, "the trip stays drawn");
      assert.deepEqual(await kept(page), [true, true], "the key and the saved trip stay");
      // Half a minute on, the app's own checks refused too: still there.
      await advance(page, backend, 30000);
      assert.deepEqual(await state(page), ["ready", false]);
      assert.equal(await visible(page, "#gate"), false);
      assert.equal(await drawn(page), true);
      // A minute after the first: the phone asks again, is refused again, and the trip comes off.
      await advance(page, backend, 30000);
      await until(() => visible(page, "#gate"), "the no-key screen shows");
      assert.deepEqual(await state(page), ["nokey", true]);
      assert.equal(await text(page, "#gate p"), "That trip link didn’t work. Ask for the current one. The trip was taken off this phone.");
      assert.deepEqual(await kept(page), [false, false]);
      await until(async () => !(await drawn(page)), "nothing of the trip is drawn");
    },
  },
  {
    name: "a doubted refusal the trip then answers: the doubt ends and nothing is taken off a minute later",
    async run({ page }) {
      const backend = await ready(page);
      backend.failWith = "bad_key";
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await expectText(page, "#ubarT", DOUBTED);
      assert.notEqual(await page.evaluate(() => localStorage.getItem("mat.keyDoubt")), null);
      backend.failWith = null;
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.keyDoubt")), null, "the answer ended the doubt");
      await advance(page, backend, 61000);
      assert.deepEqual(await state(page), ["ready", false]);
      assert.equal(await visible(page, "#gate"), false);
      assert.equal(await drawn(page), true);
    },
  },
];
