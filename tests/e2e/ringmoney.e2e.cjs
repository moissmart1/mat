// Ring up's money fixes from the Dec 3 pilot: what the line under the amount
// says (#143), C$ and US$ (#144, with #141's yen-first rule still holding),
// a chip on a typed name (#147), "Already rung up" (#148), the seals' on or
// off for a screen reader (#149 part), and "¥60 or C$60?" for a small yen
// amount. The seed trip (made-up names), Dec 10 to 20 in Japan, at noon Dec 12.

const assert = require("node:assert/strict");
const P = require("../../backend/Pure.js");
const { SEED, NOON12, makeBackend, open, advance, until, atRest, text, expectText, visible } = require("./helpers.cjs");

const saved = (backend) => backend.fake.primitives.readTable_("Expenses").map(P.expenseFromRow).filter((e) => !e.deleted);
const titled = (backend, title) => saved(backend).filter((e) => e.title === title);
const idle = (page) => page.evaluate(() => globalThis.__matTest.store.idle());
const seal = (group, name) => "#" + group + ' .seal[data-p="' + name + '"]';
const pressed = (page, group) => page.evaluate((g) => [...document.querySelectorAll("#" + g + " .seal")].map((b) => b.dataset.p + ":" + b.getAttribute("aria-pressed")), group);
const GUARD = 400; // the question's keys ignore taps this long

async function keys(page, seq) {
  for (const k of seq.split(" ")) await page.click('#pad .key[data-k="' + k + '"]');
}

// The seed at noon Dec 12; usd: US$ per C$ from the backend's load (null: none known).
async function ready(page, { usd = null } = {}) {
  const backend = makeBackend(SEED, { now: NOON12 });
  backend.fake.setRate(111, "live", usd);
  await open(page, { backend, nowMs: NOON12 });
  await until(() => page.evaluate(() => document.querySelectorAll("#rc .rc-row").length === 8), "the receipt");
  return backend;
}

async function ringOpen(page) {
  await page.click("#ring");
  await atRest(page, "#reg", { message: "the register opens" });
}

async function stepTo(page, label) {
  for (let i = 0; i < 4 && (await text(page, "#xDay")) !== label; i++) await page.click("#dPrev");
  await expectText(page, "#xDay", label);
}

async function ringUp(page, title) {
  await page.fill("#xWhat", title);
  await until(() => page.evaluate(() => !document.getElementById("kGo").disabled), "Ring it up is ready");
  await page.click("#kGo");
}

const dupShows = (page) => visible(page, "#xDup");
const askShows = (page) => visible(page, "#xAsk");

module.exports = [
  {
    name: "#143: the line under the amount says the total in C$ and each share in C$; one person, the total only",
    async run({ page }) {
      await ready(page);
      await ringOpen(page);
      await expectText(page, "#xAmt", "¥0");
      await keys(page, "9 6 0 0");
      // ¥9,600 at 111: C$86.49 (8648.6 cents), 2883 cents each as the money page splits it.
      await expectText(page, "#xConv", "≈ C$86.49 · C$28.83 each");
      await page.click(seal("xSplit", "Aron"));
      await expectText(page, "#xConv", "≈ C$86.49 · C$43.24–43.25 each");
      await page.click(seal("xSplit", "Tess"));
      await expectText(page, "#xConv", "≈ C$86.49");
    },
  },
  {
    name: "#144: C$ on the key and the amount; US$ offered on any day, only with a rate; saved as C$ with the original in the note",
    async run({ page }) {
      const backend = await ready(page, { usd: 0.73 });
      await ringOpen(page);
      // #141 still: a day in Japan opens in yen (never US$), and US$ is a stop on the key (#144: Dec 20 at Dulles).
      await expectText(page, "#xDay", "Sat 12");
      await expectText(page, "#xAmt", "¥0");
      await expectText(page, "#kCur", "¥ → C$");
      await page.click("#kCur");
      await expectText(page, "#kCur", "C$ → US$");
      await page.click("#kCur");
      await expectText(page, "#xAmt", "US$0");
      await page.click("#kCur");
      await expectText(page, "#xAmt", "¥0");
      // Before the trip: C$ first (never US$), then US$, then ¥.
      await page.click("#regDone");
      await atRest(page, "#reg", { open: false });
      await ringOpen(page);
      await stepTo(page, "Before");
      await expectText(page, "#xAmt", "C$0");
      await expectText(page, "#kCur", "C$ → US$");
      await page.click("#kCur");
      await expectText(page, "#xAmt", "US$0");
      await expectText(page, "#kCur", "US$ → ¥");
      await keys(page, "4 1 . 8 5");
      // 4185 / 0.73 = 5732.9 cents.
      await expectText(page, "#xConv", "≈ C$57.33 · C$19.11 each");
      await ringUp(page, "Sandwiches");
      await idle(page);
      const [line] = titled(backend, "Sandwiches");
      assert.deepEqual([line.currency, line.amount, line.note, line.day], ["CAD", 57.33, "US$41.85 → C$57.33", "pre"]);
      const row = '#rc .rc-row[data-id="' + line.id + '"]';
      await expectText(page, row + " .rc-amt", "C$57.33");
      await expectText(page, row + " .rc-note", "US$41.85 → C$57.33");
      // The next entry starts in C$ again, by its day.
      await expectText(page, "#xAmt", "C$0");
    },
  },
  {
    name: "#144: with no US dollar rate known, US$ is never offered",
    async run({ page }) {
      await ready(page);
      await ringOpen(page);
      await stepTo(page, "Before");
      await expectText(page, "#kCur", "C$ → ¥");
      await page.click("#kCur");
      await expectText(page, "#xAmt", "¥0");
      await expectText(page, "#kCur", "¥ → C$");
    },
  },
  {
    name: "#147: a chip on a typed name sets only the kind; on an empty name (or a chip's word) it fills it",
    async run({ page }) {
      const backend = await ready(page);
      await ringOpen(page);
      await page.fill("#xWhat", "ramen");
      await page.click('#xQuick .chip[data-q="Dinner"]');
      assert.equal(await page.inputValue("#xWhat"), "ramen");
      assert.equal(await page.evaluate(() => document.querySelector('#xQuick .chip[data-q="Dinner"]').classList.contains("is-on")), true);
      await keys(page, "1 1 0 0");
      await page.click("#kGo");
      await idle(page);
      const [r] = titled(backend, "ramen");
      assert.equal(r.kind, "food");
      // Empty: the chip's word; another chip replaces a chip's word.
      await page.click('#xQuick .chip[data-q="Taxi"]');
      assert.equal(await page.inputValue("#xWhat"), "Taxi");
      await page.click('#xQuick .chip[data-q="Train"]');
      assert.equal(await page.inputValue("#xWhat"), "Train");
    },
  },
  {
    name: "#148: the same amount on the same day asks once; Don't saves nothing; Add it saves; never twice for one receipt",
    async run({ page }) {
      const backend = await ready(page);
      const before = saved(backend).length;
      await ringOpen(page);
      await stepTo(page, "Thu 10");
      await keys(page, "7 7 4 0");
      await ringUp(page, "Train");
      await until(() => dupShows(page), "the question shows");
      await expectText(page, "#xDupQ", "Already rung up: Skyliner ¥7,740 by Tess. Add another?");
      assert.equal(await visible(page, "#pad"), false, "the keys are put away");
      await advance(page, backend, GUARD);
      await page.click("#dupNo");
      await idle(page);
      assert.equal(saved(backend).length, before, "Don't saves nothing");
      await expectText(page, "#xAmt", "¥0");
      assert.equal(await visible(page, "#pad"), true);

      // Again, then Escape (back to the keys): the next Ring it up adds without asking again.
      await advance(page, backend, GUARD);
      await keys(page, "7 7 4 0");
      await ringUp(page, "Train");
      await until(() => dupShows(page), "asked for the new receipt");
      await page.keyboard.press("Escape");
      await until(async () => !(await dupShows(page)), "back to the keys");
      await expectText(page, "#xAmt", "¥7,740");
      await advance(page, backend, GUARD);
      await page.click("#kGo");
      await idle(page);
      assert.equal(titled(backend, "Train").length, 1, "added, asked once");

      // A deleted line does not count (the seed's Konbini snacks ¥1,200 is deleted).
      await keys(page, "1 2 0 0");
      await ringUp(page, "Snacks");
      await idle(page);
      assert.equal(await dupShows(page), false);
      assert.equal(titled(backend, "Snacks").length, 1);

      // A line just rung up on this phone counts too; Add it adds it.
      await keys(page, "1 2 0 0");
      await ringUp(page, "Snacks again");
      await until(() => dupShows(page), "the question shows");
      await expectText(page, "#xDupQ", "Already rung up: Snacks ¥1,200 by you. Add another?");
      await advance(page, backend, GUARD);
      await page.click("#dupAdd");
      await idle(page);
      assert.equal(titled(backend, "Snacks again").length, 1);
    },
  },
  {
    name: "#148: a line queued on this phone without signal counts",
    async run({ page }) {
      const backend = await ready(page);
      await ringOpen(page);
      backend.failWith = "network"; // no signal: the line stays queued on this phone
      await keys(page, "7 7 7");
      await ringUp(page, "Gum");
      await until(() => page.evaluate(() => globalThis.__matTest.store.state.expenses.some((e) => e.title === "Gum")), "the line is on the phone");
      await keys(page, "7 7 7");
      await ringUp(page, "Gum");
      await until(() => dupShows(page), "the question shows");
      await expectText(page, "#xDupQ", "Already rung up: Gum ¥777 by you. Add another?");
      assert.equal(titled(backend, "Gum").length, 0, "nothing reached the backend");
      assert.equal(await page.evaluate(() => globalThis.__matTest.store.state.expenses.find((e) => e.title === "Gum").pending), true, "queued");
    },
  },
  {
    name: "#149: payer and split seals say on or off (aria-pressed)",
    async run({ page }) {
      await ready(page);
      await ringOpen(page);
      assert.deepEqual(await pressed(page, "xPayer"), ["Mika:true", "Aron:false", "Tess:false"]);
      assert.deepEqual(await pressed(page, "xSplit"), ["Mika:true", "Aron:true", "Tess:true"]);
      await page.click(seal("xSplit", "Aron"));
      await page.click(seal("xPayer", "Tess"));
      await until(async () => (await pressed(page, "xSplit")).join() === "Mika:true,Aron:false,Tess:true", "Aron off");
      assert.deepEqual(await pressed(page, "xPayer"), ["Mika:false", "Aron:false", "Tess:true"]);
    },
  },
  {
    name: "small yen: ¥60 on a Japan day asks '¥60 or C$60?' once; C$ saves C$60; ¥450 never asks",
    async run({ page }) {
      const backend = await ready(page);
      await ringOpen(page);
      await expectText(page, "#xAmt", "¥0");
      await keys(page, "6 0");
      await ringUp(page, "Taxi home");
      await until(() => askShows(page), "the question shows");
      await expectText(page, "#xConv", "¥60 or C$60?");
      await advance(page, backend, GUARD);
      await page.click("#askCad");
      await idle(page);
      const [taxi] = titled(backend, "Taxi home");
      assert.deepEqual([taxi.currency, taxi.amount], ["CAD", 60]);

      await advance(page, backend, GUARD);
      await expectText(page, "#xAmt", "¥0");
      await keys(page, "4 5 0");
      await ringUp(page, "Coffee to go");
      await idle(page);
      assert.equal(await askShows(page), false, "¥450 never asks");
      const [coffee] = titled(backend, "Coffee to go");
      assert.deepEqual([coffee.currency, coffee.amount], ["JPY", 450]);

      // Back to the keys: the next Ring it up saves in yen, not asked twice.
      await keys(page, "8 0");
      await ringUp(page, "Candy");
      await until(() => askShows(page), "asked");
      await advance(page, backend, GUARD);
      await page.click("#askBack");
      await until(async () => !(await askShows(page)), "back to the keys");
      await advance(page, backend, GUARD);
      await page.click("#kGo");
      await idle(page);
      const [candy] = titled(backend, "Candy");
      assert.deepEqual([candy.currency, candy.amount], ["JPY", 80]);
    },
  },
];
