// Money: why the figures (#151 A). A made-up trip of nine lines in dollars, all
// split three ways: C$3,468.00 in 5 bookings before the trip, C$312.00 in 4
// receipts on it. Tess paid C$2,004.00, Mika C$1,287.00, Aron C$489.00; the
// share is C$1,260.00 each.

const assert = require("node:assert/strict");
const fs = require("node:fs");
// Pictures only when MAT_TAB_SHOTS names a folder.
const SHOTS = process.env.MAT_TAB_SHOTS || "";
async function shot(page, name, sel) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.evaluate((q) => document.querySelector(q).scrollIntoView({ block: "start" }), sel);
  await page.screenshot({ path: SHOTS + "/" + name });
}
const { NOON12, open, until, text, expectText, atRest } = require("./helpers.cjs");

const line = (id, day, amount, paidBy) => ({ id, day, title: "Line " + id, amount, currency: "CAD", rate: 111, paidBy, split: ["Mika", "Aron", "Tess"], splitMode: "equal", splitVals: [], note: "", kind: "", addedBy: paidBy, deleted: false });
const EXPENSES = [
  line("whyexp00001", "pre", 1704, "Tess"), line("whyexp00002", "pre", 102, "Tess"), line("whyexp00003", "pre", 1200, "Mika"), line("whyexp00004", "pre", 300, "Aron"), line("whyexp00005", "pre", 162, "Aron"),
  line("whyexp00006", "2037-12-10", 99, "Tess"), line("whyexp00007", "2037-12-10", 99, "Tess"), line("whyexp00008", "2037-12-11", 87, "Mika"), line("whyexp00009", "2037-12-11", 27, "Aron"),
];
const SEED = { expenses: EXPENSES, payments: [] };
const MIKA = "You paid C$1,287.00, share C$1,260.00, get back C$27.00";
const TESS = "Tess paid C$2,004.00, share C$1,260.00, gets back C$744.00";
const ARON = "Aron paid C$489.00, share C$1,260.00, owes C$771.00";

const idle = (page) => page.evaluate(() => globalThis.__matTest.store.idle());
const why = (page) => page.$$eval("#slip .cf-why p", (ps) => ps.map((p) => p.textContent));
async function ready(page, opts = {}) {
  const backend = await open(page, { seed: SEED, nowMs: NOON12, ...opts });
  await until(() => page.evaluate(() => document.querySelectorAll("#slip .cf-why p").length > 0), "the slip draws");
  return backend;
}
const waitWhy = (page, want) =>
  until(async () => JSON.stringify(await why(page)) === JSON.stringify(want), "the lines " + JSON.stringify(want)).catch(async (e) => {
    throw new Error(e.message + ", got " + JSON.stringify(await why(page)));
  });

module.exports = [
  {
    name: "#151 as Mika: the three lines, the viewer first then the trip order, and the part is headed 内訳 How it adds up",
    async run({ page }) {
      await ready(page);
      assert.deepEqual(await why(page), [MIKA, ARON, TESS]);
      await shot(page, "151-A-390.png", "#say");
      await shot(page, "151-A-390-tall.png", "#slip");
      assert.equal(await text(page, "#slip .cf-why-h"), "内訳How it adds up");
      assert.equal(await page.getAttribute("#slip .cf-why", "aria-label"), "How it adds up");
      assert.equal(await page.locator("#slip .cf-why p.is-me").count(), 1);
      // Under the transfers and above the purpose line.
      const order = await page.evaluate(() => {
        const q = (s) => document.querySelector(s).getBoundingClientRect().top;
        return q("#slip .s-row.is-open") < q("#slip .cf-why") && q("#slip .cf-why") < q("#slip .cf-but");
      });
      assert.equal(order, true);
    },
  },
  {
    name: "#151 as Tess: her line is first and says You; with no name picked everyone is by name",
    async run({ page }) {
      await ready(page, { me: "Tess" });
      assert.deepEqual(await why(page), ["You paid C$2,004.00, share C$1,260.00, get back C$744.00", "Mika paid C$1,287.00, share C$1,260.00, gets back C$27.00", ARON]);
    },
  },
  {
    name: "#151 the routed transfer says why from the two balances",
    async run({ page }) {
      await ready(page, { me: "Tess" });
      await expectText(page, '#slip .s-row[data-key="Aron>Tess"] .s-route', "Aron owes C$771.00 in all and you get back C$744.00, so Aron pays you. Fewest payments.");
      assert.equal(await page.locator('#slip .s-row[data-key="Aron>Tess"] .s-route b').count(), 2);
    },
  },
  {
    name: "#151 Before the trip and On the trip so far, near the top; See them brings the Before the trip group into view",
    async run({ page }) {
      await ready(page);
      await expectText(page, "#sayPre", "Before the trip: C$3,468.00 in 5 bookings. See them" + "On the trip so far: C$312.00 in 4 receipts.");
      const before = await page.evaluate(() => document.querySelector('#rc .rc-group[data-day="pre"]').getBoundingClientRect().top > innerHeight);
      assert.equal(before, true, "the group starts below the first screen");
      await page.click("#sayPreGo");
      await until(() => page.evaluate(() => { const r = document.querySelector('#rc .rc-group[data-day="pre"]').getBoundingClientRect(); return r.top >= -1 && r.top < innerHeight / 2; }), "Before the trip is in view");
    },
  },
  {
    name: "#151 no lines before the trip: that line is not printed; one booking says booking; after the trip it says On the trip:",
    async run({ page }) {
      await ready(page, { seed: { expenses: EXPENSES.filter((e) => e.day !== "pre"), payments: [] } });
      await until(() => page.evaluate(() => document.getElementById("sayPre").hidden), "no Before the trip line");
    },
  },
  {
    name: "#151 one booking before the trip is '1 booking'",
    async run({ page }) {
      await ready(page, { seed: { expenses: EXPENSES.filter((e) => e.day !== "pre" || e.id === "whyexp00003"), payments: [] } });
      await expectText(page, "#sayPre", "Before the trip: C$1,200.00 in 1 booking. See them" + "On the trip so far: C$312.00 in 4 receipts.");
    },
  },
  {
    name: "#151 after the trip's last day the line says On the trip:",
    async run({ page }) {
      await ready(page, { nowMs: Date.parse("2037-12-21T10:00:00+09:00") });
      await expectText(page, "#sayPre", "Before the trip: C$3,468.00 in 5 bookings. See them" + "On the trip: C$312.00 in 4 receipts.");
    },
  },
  {
    name: "#151 a stamp moves the figures: Aron's line gains 'sent', Mika's gains 'had back'",
    async run({ page }) {
      const backend = await ready(page);
      await page.click('#slip button.spot[data-key="Aron>Mika"]');
      await until(() => page.locator("#stampAmt").count(), "armed");
      await page.click('#slip button.spot[data-key="Aron>Mika"]');
      await idle(page);
      await waitWhy(page, [
        "You paid C$1,287.00, share C$1,260.00, had C$27.00 back, are even",
        "Aron paid C$489.00, share C$1,260.00, sent C$27.00, owes C$744.00",
        TESS,
      ]);
      assert.equal(backend.requests.filter((r) => r.action === "addPayment").length, 1);
    },
  },
  {
    name: "#151 a new line rung up moves the figures",
    async run({ page }) {
      await ready(page);
      await page.click("#ring");
      await atRest(page, "#reg", { message: "the register opens" });
      await page.click("#kCur");
      await expectText(page, "#xAmt", "C$0");
      await page.click('#xQuick .chip[data-q="Dinner"]');
      for (const k of ["3", "0"]) await page.click('#pad .key[data-k="' + k + '"]');
      await until(async () => !(await page.evaluate(() => document.getElementById("kGo").disabled)), "ring it up enabled");
      await page.click("#kGo");
      await idle(page);
      await waitWhy(page, [
        "You paid C$1,317.00, share C$1,270.00, get back C$47.00",
        "Aron paid C$489.00, share C$1,270.00, owes C$781.00",
        "Tess paid C$2,004.00, share C$1,270.00, gets back C$734.00",
      ]);
      await until(async () => (await text(page, "#sayPre")).includes("On the trip so far: C$342.00 in 5 receipts."), "the top line moves too");
    },
  },
  {
    name: "#151 Copy summary's text does not carry the new part",
    async run({ page }) {
      await ready(page);
      await page.click("#rcSumBtn");
      await until(() => page.evaluate(() => !document.getElementById("rcSumBody").hidden && document.querySelector(".rc-sum-t").textContent.length > 0), "the summary opens");
      const t = await text(page, ".rc-sum-t");
      assert.ok(!/内訳|How it adds up|Before the trip: /.test(t), t);
    },
  },
  {
    name: "#151 at 320 wide: no sideways scroll and no figure broken across two lines, even at C$10,000.00",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      const big = EXPENSES.concat([line("whyexp00010", "pre", 9990, "Tess")]);
      await ready(page, { seed: { expenses: big, payments: [] } });
      const fit = await page.evaluate(() => {
        const slip = document.getElementById("slip");
        const broken = [...slip.querySelectorAll(".cf-why i, .cf-why b, .s-route b, #sayPre b")].filter((n) => n.getClientRects().length > 1).map((n) => n.textContent);
        return { broken, sideways: document.documentElement.scrollWidth <= innerWidth, slip: slip.scrollWidth <= slip.clientWidth };
      });
      assert.deepEqual(fit, { broken: [], sideways: true, slip: true });
    },
  },
  {
    name: "#186 A: shares a cent apart on even splits: the 端数 line under the shares, at 390 and gone when a line is uneven",
    async run({ page }) {
      const cents = EXPENSES.concat([line("whyexp00011", "2037-12-11", 37.84, "Mika")]);
      await ready(page, { seed: { expenses: cents, payments: [] } });
      const NOTE = "端数Cents are rounded on each receipt, so shares can differ by a few cents.";
      await until(async () => (await why(page)).length === 4, "the 端数 line");
      const lines = await why(page);
      assert.equal(lines[3], NOTE, "last, under the three shares");
      assert.match(lines[0], /share C\$1,272\.62/);
      assert.equal(await page.locator("#slip .cf-why p.cf-why-n").count(), 1);
      assert.equal(await page.getAttribute("#slip .cf-why-n b", "aria-hidden"), "true");
      await shot(page, "186-A-390.png", "#slip .cf-why");
      // An uneven line: the shares differ for a real reason, no note.
      await page.evaluate(() => globalThis.__matTest.store.updateExpense("whyexp00011", { split: ["Mika", "Aron"] }));
      await idle(page);
      await until(async () => (await why(page)).length === 3, "the 端数 line goes");
    },
  },
  {
    name: "#186 A at 320 wide: the 端数 line wraps between words, nothing sideways",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      await ready(page, { seed: { expenses: EXPENSES.concat([line("whyexp00011", "2037-12-11", 37.84, "Mika")]), payments: [] } });
      await until(() => page.evaluate(() => !!document.querySelector("#slip .cf-why-n")), "the 端数 line");
      const fit = await page.evaluate(() => {
        const slip = document.getElementById("slip");
        const n = slip.querySelector(".cf-why-n");
        return { mark: n.querySelector("b").getClientRects().length, sideways: document.documentElement.scrollWidth <= innerWidth, slip: slip.scrollWidth <= slip.clientWidth, inside: n.getBoundingClientRect().right <= slip.getBoundingClientRect().right + 0.5 };
      });
      assert.deepEqual(fit, { mark: 1, sideways: true, slip: true, inside: true });
      await shot(page, "186-A-320.png", "#slip .cf-why");
    },
  },
];
