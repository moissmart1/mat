// #119: a yen line saved with no rate (a hand-typed row, say) is on the
// receipt in yen with 保留, left out of every dollar figure, and said so under
// its day, under the total, at the top of Money and in the copied summary.
// Saving it on a phone gives it today's rate and it counts from then on.

const assert = require("node:assert/strict");
const { SEED, NOON12, open, until, atRest, text, expectText, visible } = require("./helpers.cjs");

const ONSEN = {
  id: "seedexp010", day: "2037-12-11", title: "Onsen entry", amount: 3000, currency: "JPY", rate: "",
  paidBy: "Aron", split: ["Mika", "Aron", "Tess"], splitMode: "equal", splitVals: [], note: "", kind: "", addedBy: "Aron", deleted: false,
  addedAt: "2037-12-11T10:00:00.000Z",
};
const withHeld = () => {
  const seed = JSON.parse(JSON.stringify(SEED));
  seed.expenses.push(JSON.parse(JSON.stringify(ONSEN)));
  return seed;
};
// MAT_HELD_SHOTS=<dir>: pictures of the held line, to check by eye.
const shot = async (page, name, selector) => {
  const dir = process.env.MAT_HELD_SHOTS;
  if (!dir) return;
  require("node:fs").mkdirSync(dir, { recursive: true });
  await page.locator(selector).first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: require("node:path").join(dir, name + ".png") });
};
const rowCount = (page) => page.evaluate(() => document.querySelectorAll("#rc .rc-row").length);
const waitRows = (page, n) => until(async () => (await rowCount(page)) === n, "expected " + n + " receipt rows");
const dec11 = '#rc .rc-group[data-day="2037-12-11"]';

// What the receipt shows of the trip's figures.
const figures = (page) => page.evaluate((g) => {
  const t = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : null);
  const group = document.querySelector(g);
  const subs = [...document.querySelectorAll("#rc .rc-tot ~ .rc-sub")];
  return {
    no: t(document.querySelector("#rc .rc-no")),
    daySub: t(group.querySelector(".rc-sub")),
    dayHeld: t(group.querySelector(".rc-held")),
    heldAfterSub: !!group.querySelector(".rc-sub + .rc-held"),
    total: t(document.querySelector("#rc .rc-tot b")),
    inDollars: t(subs[0]),
    totHeld: t(document.querySelector("#rc .rc-tot ~ .rc-held")),
    totHeldBeforeEach: !!document.querySelector("#rc .rc-tot ~ .rc-sub + .rc-held + .rc-sub"),
    each: t(subs[1]),
    say: t(document.getElementById("sayP")),
    aside: document.getElementById("asideNote").hidden,
  };
}, dec11);

module.exports = [
  {
    name: "#119: a yen line with no rate shows in its day in yen with 保留; dollar figures are the counted lines'; the held line is said under the day, the total and at the top",
    async run({ page }) {
      await open(page, { seed: withHeld(), nowMs: NOON12 });
      await waitRows(page, 9);
      const row = page.locator(dec11 + " .rc-row.is-hold");
      assert.equal(await row.count(), 1);
      assert.equal(await row.getAttribute("aria-label"), "Onsen entry, ¥3,000, held: no rate yet, not in the dollar totals");
      assert.equal(await row.locator(".rc-hold").getAttribute("aria-hidden"), "true");
      assert.equal((await row.locator(".rc-why").textContent()).trim(), "保留No rate yet. Not in the dollar totals");
      assert.equal((await row.locator(".rc-amt").textContent()).trim(), "¥3,000");
      // In its place by time added: the newest line of Dec 11, so first.
      assert.equal(await page.evaluate((g) => document.querySelector(g + " .rc-row").classList.contains("is-hold"), dec11), true);

      const f = await figures(page);
      assert.deepEqual(f, {
        no: "レシート No.0009",
        // Dec 11's counted lines: C$130.63 + C$67.57 + C$32.43 + C$16.22; yen with the held ¥3,000.
        daySub: "小計 subtotalC$246.85¥30,400",
        dayHeld: "保留1 line in yen not counted yet¥3,000",
        heldAfterSub: true,
        total: "¥441,340",
        inDollars: "in dollarsC$3,949.01",
        totHeld: "保留1 line in yen not counted yet¥3,000",
        totHeldBeforeEach: true,
        // Mika's own share (#173): a third of each counted line he is in (the cent left over by a
        // three-way split falls to the first name, him), never Aron and Tess's taxi, never the held yen.
        // Held yen is not in it: the receipt's 保留 mark says so (fix round 1, M1).
        each: "保留あなたの分 your shareC$1,305.57",
        say: "The trip so far is C$3,949.01, about ¥438,340, across 8 receipts. 1 more in yen is not counted yet.",
        aside: true,
      });
      await shot(page, "119-day", dec11 + " .rc-held");
      await shot(page, "119-total", "#rc .rc-f");
      // Numbers in the heavy gothic, the mark in the seal face.
      const look = await page.evaluate((g) => {
        const b = document.querySelector(g + " .rc-held b");
        const mark = document.querySelector(g + " .rc-held .rc-hold");
        return { weight: getComputedStyle(b).fontWeight, font: getComputedStyle(b).fontFamily, mark: getComputedStyle(mark).fontFamily };
      }, dec11);
      assert.equal(look.weight, "900");
      assert.match(look.font, /Zen Kaku Gothic New/);
      assert.match(look.mark, /Zen Antique/);

      // Find matches the held line too.
      await page.fill("#rcQuery", "onsen");
      await waitRows(page, 1);
      await expectText(page, "#rcFindN", "Showing 1 of 9 items");
      assert.equal(await page.locator("#rc .rc-row.is-hold").count(), 1);
      await page.fill("#rcQuery", "");
      await waitRows(page, 9);
    },
  },
  {
    name: "#173: the receipt's foot gives the viewer's own share: Aron's takes in his half of the taxi Mika was not in",
    async run({ page }) {
      await open(page, { seed: withHeld(), nowMs: NOON12, me: "Aron" });
      await waitRows(page, 9);
      const f = await figures(page);
      // A third of each three-way line (Aron gets the second cent of a remainder of two) and half the taxi, first named.
      assert.equal(f.each, "保留あなたの分 your shareC$1,321.73");
      assert.equal(await page.getAttribute("#rc .rc-tot ~ .rc-held + .rc-sub", "aria-label"), "Your share C$1,321.73, 1 line in yen not counted yet");
      assert.equal(f.inDollars, "in dollarsC$3,949.01", "the trip's dollars are unchanged");
    },
  },
  {
    name: "#173: with nothing held, the same share and no 保留 mark",
    async run({ page }) {
      await open(page, { seed: SEED, nowMs: NOON12, me: "Aron" });
      await waitRows(page, 8);
      assert.equal((await figures(page)).each, "あなたの分 your shareC$1,321.73");
      assert.equal(await page.evaluate(() => document.querySelector("#rc .rc-tot ~ .rc-sub ~ .rc-sub").hasAttribute("aria-label")), false);
    },
  },
  {
    name: "#119: the copied summary says the held line after Last loaded and lists it in yen with no split; balances as without it",
    async run({ page }) {
      await open(page, { seed: withHeld(), nowMs: NOON12 });
      await waitRows(page, 9);
      await page.click("#rcSumBtn");
      await page.click("#rcSumCopy");
      await expectText(page, "#rcSumCopy", "Copied.");
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(copied, await page.locator("#rcSumText").textContent());
      const lines = copied.split("\n");
      const at = lines.findIndex((l) => l.startsWith("Last loaded "));
      assert.equal(lines[at + 1], "Not counted yet: 1 line in yen with no rate (¥3,000). The dollar figures below leave it out.");
      const i = lines.indexOf("Fri Dec 11 · Onsen entry · Aron paid ¥3,000 (not counted yet, no rate)");
      assert.ok(i > 0, copied);
      assert.ok(!lines[i + 1].startsWith("  Split"), "no split line under it");
      assert.doesNotMatch(copied, /NaN|undefined|can’t be read/);

      // Balances and transfers: the same as a trip without the line.
      // Balances and transfers: the same as the trip without the line, built
      // by the app's own summary code on this page's state with no held line
      // (no second phone: nothing here waits on a clock, fix round 1).
      const other = await page.evaluate(async () => {
        const m = await import("/js/views/money.js");
        const s = globalThis.__matTest.store.state;
        return m.summaryText(m.settlementSummary({ ...s, noRate: [] }, Date.now()));
      });
      const tail = (t) => t.slice(t.indexOf("\nRecorded payments"));
      assert.ok(tail(other).length > 20);
      assert.equal(tail(copied), tail(other));
      assert.doesNotMatch(other, /Onsen/);
    },
  },
  {
    name: "#119: the held line opens; Edit then Save gives it today's rate and it counts everywhere",
    async run({ page }) {
      const backend = await open(page, { seed: withHeld(), nowMs: NOON12 });
      await waitRows(page, 9);
      await page.click(dec11 + " .rc-row.is-hold");
      await atRest(page, "#line");
      assert.match(await text(page, "#lineBody .ln-a"), /^¥3,000 ?No rate yet\. Not in the dollar totals$/);
      await expectText(page, "#lnShare", "Your share counts once it has a rate. Edit, then Save, gives it today’s rate.");
      assert.doesNotMatch(await text(page, "#lineBody"), /NaN|undefined/);
      await page.click("#lnEdit");
      await atRest(page, "#line", { open: false });
      await atRest(page, "#reg");
      await expectText(page, "#regTitle", "Change this line");
      await expectText(page, "#xConv", "≈ C$27.03 · C$9.01 each");
      await page.click("#kGo");
      await atRest(page, "#reg", { open: false, message: "the register closes after Save" });
      await page.evaluate(() => globalThis.__matTest.store.idle());
      await until(async () => (await page.locator("#rc .rc-row.is-hold").count()) === 0, "the line is no longer held");
      const row = backend.fake.tables.Expenses.find((r) => r.id === "seedexp010");
      assert.equal(Number(row.rate), 111);
      const f = await figures(page);
      assert.equal(f.daySub, "小計 subtotalC$273.88¥30,400", "C$246.85 + C$27.03");
      assert.equal(f.dayHeld, null);
      assert.equal(f.totHeld, null);
      assert.equal(f.inDollars, "in dollarsC$3,976.04");
      assert.equal(f.total, "¥441,340");
      assert.equal(f.say, "The trip so far is C$3,976.04, about ¥441,340, across 9 receipts.");
      assert.equal(f.no, "レシート No.0009");
    },
  },
  ...[[320, 568], [390, 844]].map(([width, height]) => ({
    name: "#119: at " + width + " px the held line wraps under its label and nothing is clipped",
    viewport: { width, height },
    async run({ page }) {
      await open(page, { seed: withHeld(), nowMs: NOON12 });
      await waitRows(page, 9);
      const box = await page.evaluate((g) => {
        const r = (el) => el.getBoundingClientRect();
        const rc = r(document.getElementById("rc"));
        const row = document.querySelector(g + " .rc-row.is-hold");
        const why = r(row.querySelector(".rc-why"));
        const amt = r(row.querySelector(".rc-amt"));
        const held = [...document.querySelectorAll("#rc .rc-held")].map((h) => [r(h.querySelector("span")), r(h.querySelector("b"))]);
        const inside = (b) => b.left >= rc.left - 0.5 && b.right <= rc.right + 0.5;
        return {
          whyBeforeAmt: why.right <= amt.left + 0.5,
          amtInside: inside(amt),
          heldInside: held.every(([s, b]) => inside(s) && inside(b)),
          noOverlap: held.every(([s, b]) => s.bottom <= b.top + 0.5 || s.right <= b.left + 0.5),
          noSideways: document.scrollingElement.scrollWidth <= window.innerWidth,
          rcSideways: document.getElementById("rc").scrollWidth <= document.getElementById("rc").clientWidth,
        };
      }, dec11);
      assert.deepEqual(box, { whyBeforeAmt: true, amtInside: true, heldInside: true, noOverlap: true, noSideways: true, rcSideways: true });
      assert.ok(await visible(page, dec11 + " .rc-held"));
      await shot(page, "119-" + width, dec11 + " .rc-row.is-hold");
    },
  })),
];
