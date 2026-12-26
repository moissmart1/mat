// Reveal, on a card of the optional section that asks something (js/views/wrappedplay.js): the answer shows by picking
// or by that button, and a tap that would have shown it only makes the button flash. The cards are invented
// (tests/fixtures/wrapped/play.cjs withReveal): "faces" asks at 0 (told at 1) and at 2 (told at 4), "lines" at 0 and,
// with a button the styles hide, at 2.

const assert = require("node:assert/strict");
const { until } = require("./helpers.cjs");
const { load } = require("../fixtures/wrapped/fixture.cjs");
const { withReveal } = require("../fixtures/wrapped/play.cjs");
const { LONG, toCards, pass, cards, is, place, go, press, tap } = require("./wrappedkit.cjs");

const [FACES, LINES, CLOSER] = [5, 6, 8];
const REVEAL = ".card.on .cur [data-act=reveal]";
const start = (page, opts) => toCards(page, { fixture: load({ change: withReveal() }), ...opts });
const nudged = async (page) => (await is(page)).nudged;
const tally = (page) => cards(page, (root) => { const n = root.querySelector("[data-tally]"); return n.getClientRects().length ? n.textContent : ""; });
const FORWARD = {
  "a tap at the right edge": (page) => page.mouse.click(385, 700),
  "Arrow Right": (page) => page.keyboard.press("ArrowRight"),
  Space: (page) => page.keyboard.press("Space"),
  "the hidden Next": (page) => cards(page, (root) => [...root.querySelectorAll(".wr-sr")].find((n) => n.textContent === "Next").click()),
};

module.exports = [
  {
    name: "while a question is open no way forward shows its answer: nothing is picked, and Reveal flashes for 480 ms",
    async run({ page }) {
      await start(page);
      await go(page, FACES);
      for (const [what, on] of Object.entries(FORWARD)) {
        await on(page);
        const s = await is(page);
        assert.deepEqual([s.name, s.step, s.state, s.picked, s.right, s.nudged], ["faces-card", 0, "asked", "", "", 1], what);
        await pass(page, 470);
        assert.equal(await nudged(page), 1, what + ": still");
        await pass(page, 20);
        assert.equal(await nudged(page), 0, what + ": no more");
      }
      // Tapped again while it flashes, it flashes its whole time anew.
      await tap(page);
      await pass(page, 300);
      await tap(page);
      await pass(page, 300);
      assert.equal(await nudged(page), 1);
      await pass(page, 200);
      assert.equal(await nudged(page), 0);
      await go(page, CLOSER);
      assert.equal(await tally(page), "", "nothing was guessed");
    },
  },
  {
    name: "a part that plays while it is asked goes on playing through such a tap",
    async run({ page }) {
      await start(page);
      await go(page, LINES);
      await press(page, ".card.on .cur [data-act=part]");
      await until(async () => { await pass(page, 40); return (await is(page)).video.at > 1.1; }, "it plays", LONG);
      await tap(page);
      const s = await is(page);
      assert.deepEqual([s.step, s.snd, s.video.paused, s.nudged], [0, "playing", false, 1]);
    },
  },
  {
    name: "Reveal by finger, by Enter and by Space: the answer, nothing picked, and the tally counts nothing for it",
    async run({ page }) {
      await start(page);
      for (const by of ["finger", "Enter", "Space"]) {
        await go(page, FACES);
        if (by === "finger") await press(page, REVEAL);
        else {
          await cards(page, (root, q) => root.querySelector(q).focus(), REVEAL);
          await page.keyboard.press(by);
        }
        const s = await is(page);
        assert.deepEqual([s.name, s.step, s.state, s.right, s.picked, s.nudged], ["faces-card", 1, "told", "crane", "", 0], by);
      }
      await go(page, CLOSER);
      assert.equal(await tally(page), "");
    },
  },
  {
    name: "a pick still answers and is counted, beside a question that was revealed",
    async run({ page }) {
      await start(page);
      await go(page, FACES);
      await press(page, ".card.on [data-pick=hat]");
      let s = await is(page);
      assert.deepEqual([s.step, s.state, s.right, s.picked], [1, "told", "crane", "hat"]);
      await tap(page);
      await press(page, REVEAL);
      s = await is(page);
      assert.deepEqual([s.step, s.state, s.right, s.picked], [4, "told", "kite", ""]);
      await go(page, CLOSER);
      assert.equal(await tally(page), "0 of 1 guessed right");
    },
  },
  {
    name: "a question answered two steps on: taps go through its steps up to the last before the answer, and the next is held",
    async run({ page }) {
      await start(page);
      await go(page, FACES, 2);
      assert.deepEqual([(await is(page)).step, (await is(page)).zoom], [2, "0"]);
      await tap(page);
      assert.deepEqual([(await is(page)).step, (await is(page)).zoom, await nudged(page)], [3, "1", 0]);
      await tap(page);
      assert.deepEqual([(await is(page)).step, (await is(page)).state, await nudged(page)], [3, "asked", 1]);
      await press(page, REVEAL);
      assert.deepEqual([(await is(page)).step, (await is(page)).state, await nudged(page)], [4, "told", 0], "and the flash is gone with it");
    },
  },
  {
    name: "back from an open question, by the left third and by Arrow Left",
    async run({ page }) {
      await start(page);
      for (const back of [() => tap(page, "left"), () => page.keyboard.press("ArrowLeft")]) {
        await go(page, FACES, 2);
        await tap(page);
        await tap(page);
        assert.equal(await nudged(page), 1); // held here, so that what follows is the way back from it
        await back();
        assert.deepEqual([await place(page), await nudged(page)], ["faces-card 2", 0]);
        await back();
        assert.equal(await place(page), "faces-card 1");
        await go(page, FACES);
        await tap(page);
        await back();
        await pass(page, 1000);
        assert.equal(await place(page), "scale 0");
      }
    },
  },
  {
    name: "after the answer a tap goes on, and Reveal is not there any more",
    async run({ page }) {
      await start(page);
      await go(page, FACES);
      assert.equal((await is(page)).reveal, 1);
      await press(page, REVEAL);
      assert.equal((await is(page)).reveal, 0);
      await tap(page);
      assert.deepEqual([(await is(page)).step, (await is(page)).state, (await is(page)).reveal], [2, "asked", 1]);
    },
  },
  {
    name: "a Reveal button that the styles hide holds nobody: a tap shows the answer",
    async run({ page }) {
      await start(page);
      await go(page, LINES, 2);
      const s = await is(page);
      assert.deepEqual([s.step, s.state, s.reveal, await cards(page, (root) => root.querySelectorAll(".card.on .cur [data-act=reveal]").length)], [2, "asked", 0, 1]);
      await tap(page);
      assert.deepEqual([(await is(page)).step, (await is(page)).state], [3, "told"]);
    },
  },
  {
    name: "the way in for the tests and for compare goes to any step, past every question, and nothing flashes",
    async run({ page }) {
      await start(page);
      for (const [i, last] of [[FACES, 5], [LINES, 4]]) {
        for (let step = 0; step <= last; step++) {
          await page.evaluate(([i, step]) => globalThis.__matTest.wrapped.go(i, step), [i, step]);
          const s = await is(page);
          assert.deepEqual([s.at, s.step, s.nudged], [i, step, 0]);
        }
      }
      // And it is there: the same step by a tap is held.
      await go(page, FACES);
      await tap(page);
      assert.deepEqual([(await is(page)).step, await nudged(page)], [0, 1]);
    },
  },
  {
    name: "to a screen reader it is a button named Reveal, in the tab order only while it shows; with less motion the same rule",
    async run({ page }) {
      await start(page, { calm: true });
      await go(page, FACES);
      assert.equal(await page.getByRole("button", { name: "Reveal", exact: true }).count(), 1);
      await tap(page);
      assert.deepEqual([(await is(page)).step, await nudged(page)], [0, 1]);
      await press(page, REVEAL);
      assert.equal((await is(page)).step, 1);
      assert.equal(await page.getByRole("button", { name: "Reveal", exact: true }).count(), 0);
    },
  },
];
