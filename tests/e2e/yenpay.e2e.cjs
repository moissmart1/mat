// #100: stamp a payment handed over in yen. The armed amount has the
// register's $ → ¥ key; in yen the line under the box says what it stamps,
// at which rate and what stays to pay, before the second tap. The payment is
// saved with its dollars (what counts), its yen and the rate.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { NOON12, open, until, text, expectText, visible } = require("./helpers.cjs");

// Mika paid C$443.46 for Mika and Aron: Aron owes Mika C$221.73, the only open row.
const SEED = {
  expenses: [{ id: "yenpayexp01", day: "2037-12-11", title: "Lodge deposit", amount: 443.46, currency: "CAD", rate: 111, paidBy: "Mika", split: ["Mika", "Aron"], splitMode: "equal", splitVals: [], note: "", kind: "", deleted: false }],
  payments: [],
};
const ROW = '#slip .s-row[data-key="Aron>Mika"]';
const idle = (page) => page.evaluate(() => globalThis.__matTest.store.idle());

// MAT_YENPAY_SHOTS=<dir>: pictures of the slip, to check by eye.
async function shot(page, name) {
  const dir = process.env.MAT_YENPAY_SHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.evaluate(() => document.getElementById("slip").scrollIntoView({ block: "start" }));
  await page.screenshot({ path: path.join(dir, name + ".png") });
}

async function ready(page, opts = {}) {
  const backend = await open(page, { seed: SEED, nowMs: NOON12, me: "Aron", ...opts });
  await until(() => page.evaluate((r) => !!document.querySelector(r), ROW), "the slip draws Aron → Mika");
  return backend;
}

// What the armed row shows.
const armed = (page) => page.evaluate((r) => {
  const row = document.querySelector(r);
  const t = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : null);
  const input = row.querySelector("#stampAmt");
  const key = row.querySelector(".s-curk");
  const conv = row.querySelector(".s-conv");
  return {
    cur: t(row.querySelector(".s-cur")),
    value: input ? input.value : null,
    label: input ? input.getAttribute("aria-label") : null,
    mode: input ? input.inputMode : null,
    key: t(key),
    keyLabel: key ? key.getAttribute("aria-label") : null,
    conv: conv && !conv.hidden ? t(conv) : null,
    sub: t(row.querySelector(".s-sub")),
  };
}, ROW);

module.exports = [
  {
    name: "#100: the key turns the armed amount into yen and back; typed yen says what it stamps before the second tap; the stamp keeps its yen",
    async run({ page }) {
      const backend = await ready(page);
      await page.click(ROW + " .spot");
      assert.deepEqual(await armed(page), {
        cur: "C$", value: "221.73", label: "Amount sent, in dollars", mode: "decimal",
        key: "C$ → ¥", keyLabel: "Enter it in yen", conv: null, sub: "Did Mika get it? Tap again to mark paid.",
      });
      await shot(page, "100-dollars");

      // Untouched: the amount owed in yen, exactly (221.73 × 111 = 24,612.03).
      await page.click(ROW + " .s-curk");
      assert.deepEqual(await armed(page), {
        cur: "¥", value: "24,612", label: "Amount handed over, in yen", mode: "numeric",
        key: "¥ → C$", keyLabel: "Enter it in dollars",
        conv: "Stamps C$221.73¥24,612 at ¥111.00 to the dollar, today’s rate.",
        sub: "Did Mika get it? Tap again to mark paid.",
      });
      // Back and forth keeps the figure.
      await page.click(ROW + " .s-curk");
      assert.equal((await armed(page)).value, "221.73");
      await page.click(ROW + " .s-curk");
      assert.equal((await armed(page)).value, "24,612");

      // Typed as on a phone: digits only, thousands commas shown.
      await page.fill("#stampAmt", "");
      await page.locator("#stampAmt").pressSequentially("24a000");
      let a = await armed(page);
      assert.equal(a.value, "24,000");
      assert.equal(a.conv, "Stamps C$216.22¥24,000 at ¥111.00 to the dollar, today’s rate. C$5.51 stays to pay.");
      assert.equal(backend.fake.tables.Settlements.length, 0, "nothing stamped before the second tap");
      await shot(page, "100-yen");
      // A typed figure turned to dollars and back is the same yen.
      await page.click(ROW + " .s-curk");
      assert.equal((await armed(page)).value, "216.22");
      await page.click(ROW + " .s-curk");
      a = await armed(page);
      assert.equal(a.value, "24,000");

      await page.click(ROW + " .spot");
      await idle(page);
      const pays = backend.fake.tables.Settlements;
      assert.equal(pays.length, 1);
      assert.deepEqual([Number(pays[0].cad), Number(pays[0].jpy), Number(pays[0].rate)], [216.22, 24000, 111]);
      // What stays to pay, and the stamped row with its yen.
      await expectText(page, ROW + " .s-amt", "C$5.51");
      const paid = '#slip .s-row.is-paid[data-pid="' + pays[0].id + '"]';
      await expectText(page, paid + " .s-amt", "C$216.22");
      await expectText(page, paid + " .s-yen", "¥24,000 at ¥111.00");
      await expectText(page, "#say", "You owe Mika C$5.51.");
      await shot(page, "100-stamped");

      // History says the yen.
      await page.click("#histBtn");
      await until(async () => /Aron stamped Aron → Mika C\$216\.22 \(¥24,000 at ¥111\.00\)/.test((await text(page, "#hist")) || ""), "History says the yen");
    },
  },
  {
    name: "#100: no yen typed is refused as today; ¥1 stamps a cent",
    async run({ page }) {
      const backend = await ready(page);
      await page.click(ROW + " .spot");
      await page.click(ROW + " .s-curk");
      await page.fill("#stampAmt", "");
      assert.equal((await armed(page)).conv, null, "no line with nothing typed");
      await page.click(ROW + " .spot");
      await expectText(page, ROW + " .s-sub", "Enter what was sent.");
      assert.equal(backend.fake.tables.Settlements.length, 0);
      await page.locator("#stampAmt").pressSequentially("1");
      assert.equal((await armed(page)).conv, "Stamps C$0.01¥1 at ¥111.00 to the dollar, today’s rate. C$221.72 stays to pay.");
      await page.click(ROW + " .spot");
      await idle(page);
      assert.deepEqual(backend.fake.tables.Settlements.map((r) => [Number(r.cad), Number(r.jpy)]), [[0.01, 1]]);
      await expectText(page, ROW + " .s-amt", "C$221.72");
    },
  },
  {
    name: "#100: with no rate on the phone there is no key",
    async run({ page }) {
      const { makeBackend } = require("./helpers.cjs");
      const backend = makeBackend(SEED, { now: NOON12 });
      backend.fake.setRate(null, "fallback");
      await ready(page, { backend });
      await page.click(ROW + " .spot");
      const a = await armed(page);
      assert.equal(a.key, null);
      assert.equal(a.cur, "C$");
      assert.equal(a.value, "221.73");
    },
  },
  {
    name: "#100: the line never says today's rate when it is not: the stand-in rate, or an older day's (fix round 1)",
    async run({ page }) {
      const { makeBackend } = require("./helpers.cjs");
      const backend = makeBackend(SEED, { now: NOON12 });
      backend.fake.setRate(111, "fallback");
      await ready(page, { backend });
      await page.click(ROW + " .spot");
      await page.click(ROW + " .s-curk");
      await page.fill("#stampAmt", "");
      // Pasted with its decimals: read as ¥24,000.
      await page.fill("#stampAmt", "24,000.00");
      const a = await armed(page);
      assert.equal(a.value, "24,000");
      assert.equal(a.conv, "Stamps C$216.22¥24,000 at ¥111.00 to the dollar, the stand-in rate. C$5.51 stays to pay.");
    },
  },
  {
    name: "#100: with no signal the yen stamp queues with its yen and is sent once when signal returns",
    async run({ page }) {
      const backend = await ready(page);
      await page.click(ROW + " .spot");
      await page.click(ROW + " .s-curk");
      await page.fill("#stampAmt", "");
      await page.locator("#stampAmt").pressSequentially("24000");
      backend.failWith = "network";
      await page.click(ROW + " .spot");
      await until(async () => (await page.locator("#slip .s-row.is-paid .s-yen").count()) === 1, "the stamp is drawn with its yen");
      await expectText(page, "#slip .s-row.is-paid .s-yen", "¥24,000 at ¥111.00");
      const queued = await page.evaluate(() => JSON.parse(localStorage.getItem("mat.queue") || "[]"));
      assert.deepEqual(queued.map((q) => q.payment && [q.payment.cad, q.payment.jpy, q.payment.rate]), [[216.22, 24000, 111]]);
      assert.equal(backend.fake.tables.Settlements.length, 0);
      backend.failWith = null;
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await idle(page);
      await until(() => backend.fake.tables.Settlements.length === 1, "sent when signal returns");
      assert.deepEqual([Number(backend.fake.tables.Settlements[0].jpy), Number(backend.fake.tables.Settlements[0].rate)], [24000, 111]);
      await idle(page);
      assert.equal(backend.fake.tables.Settlements.length, 1, "once");
    },
  },
  ...[[320, 568], [390, 844]].map(([width, height]) => ({
    name: "#100: at " + width + " px the key " + (width < 370 ? "drops under the amount" : "sits beside the amount") + ", 40 px high, nothing clipped",
    viewport: { width, height },
    async run({ page }) {
      await ready(page);
      await page.click(ROW + " .spot");
      await page.click(ROW + " .s-curk");
      await page.fill("#stampAmt", "");
      await page.locator("#stampAmt").pressSequentially("24000");
      const box = await page.evaluate((r) => {
        const row = document.querySelector(r);
        const b = (el) => el.getBoundingClientRect();
        const left = b(row.querySelector(".s-l"));
        const input = b(row.querySelector("#stampAmt"));
        const key = b(row.querySelector(".s-curk"));
        const conv = b(row.querySelector(".s-conv"));
        const spot = b(row.querySelector(".spot"));
        const inside = (x) => x.left >= left.left - 0.5 && x.right <= left.right + 0.5;
        return {
          keyHeight: Math.round(key.height),
          below: key.top >= input.bottom - 1,
          inside: inside(input) && inside(key) && inside(conv),
          clearOfSpot: key.right <= spot.left + 0.5 && conv.right <= spot.left + 0.5,
          noSideways: document.scrollingElement.scrollWidth <= window.innerWidth,
          fits: row.querySelector("#stampAmt").scrollWidth <= row.querySelector("#stampAmt").clientWidth + 1,
        };
      }, ROW);
      assert.equal(box.keyHeight, 40);
      assert.equal(box.below, width < 370, "the key drops under the amount only on a narrow phone");
      assert.deepEqual({ ...box, keyHeight: 40, below: true }, { keyHeight: 40, below: true, inside: true, clearOfSpot: true, noSideways: true, fits: true });
      assert.ok(await visible(page, ROW + " .s-conv"));
      await shot(page, "100-" + width);
    },
  })),
];
