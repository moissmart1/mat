// The uneven split panel on a Home Screen iPhone (393x852, the notch's 59 px
// above and the home bar's 34 px below, as Chromium's safe-area override sets
// them). Reported on version 77: the panel's card came out shorter than its own
// title and mode chips, so "Parts" and "Exact amounts" hung below it over the
// receipt; and the "Paid so far" reasoning stayed open under it, two sheets at
// once. The panel shows whole, and only one of the two is ever open.

const assert = require("node:assert/strict");
const fs = require("fs");
const { SEED, NOON12, open, until, atRest, visible } = require("./helpers.cjs");

const SIZE = { width: 393, height: 852 };
const INSETS = { top: 59, bottom: 34 };
const SHOTS = process.env.SPLIT_SHOTS || "";
const shot = async (page, name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: SHOTS + "/" + name + ".png" });
};

async function notch(context, page) {
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: INSETS });
}

async function ready(context, page) {
  await notch(context, page);
  await open(page, { seed: SEED, nowMs: NOON12 });
  await until(() => page.evaluate(() => document.querySelectorAll("#rc .rc-row").length > 0 || document.querySelector("#say")), "Money draws");
  await page.click("#ring");
  await atRest(page, "#reg", { message: "the register opens and stands still" });
}

async function keys(page, seq) {
  for (const k of seq.split(" ")) await page.click('#pad .key[data-k="' + k + '"]');
}

// Every part of the panel lies inside its card, and the card below the notch.
async function whole(page, label) {
  const got = await page.evaluate(() => {
    const box = (n) => {
      const r = n.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) };
    };
    const un = document.getElementById("un");
    return { un: box(un), parts: ["#unDone", ".un-top span", '#unMode [data-mode="parts"]', '#unMode [data-mode="exact"]'].map((s) => [s, box(un.querySelector(s))]) };
  });
  assert.ok(got.un.top >= INSETS.top, label + ": the panel's top is below the notch: " + JSON.stringify(got.un));
  for (const [sel, b] of got.parts) {
    assert.ok(b.top >= got.un.top && b.bottom <= got.un.bottom, label + ": " + sel + " lies inside the panel's card: " + JSON.stringify(b) + " in " + JSON.stringify(got.un));
  }
}

async function panelOpen(page) {
  await page.click("#xUneven");
  await until(() => visible(page, "#un"), "the panel opens");
  await page.waitForTimeout(300); // its roll-in
}

module.exports = [
  {
    name: "Home Screen iPhone: the uneven panel shows whole, its modes inside it, in parts and in exact amounts",
    viewport: SIZE,
    async run({ page, context }) {
      await ready(context, page);
      await panelOpen(page);
      await shot(page, "after-uneven");
      await whole(page, "parts");
      await page.click('#unMode [data-mode="exact"]');
      await whole(page, "exact");
      await keys(page, "4 5 0 0");
      await whole(page, "exact with an amount");
      await page.click("#unDone");
      await until(async () => !(await visible(page, "#un")), "Set split closes it");
    },
  },
  {
    name: "Home Screen iPhone, keyboard up (393x480): the panel is still whole under the notch, its modes inside it",
    viewport: SIZE,
    async run({ page, context }) {
      await ready(context, page);
      await panelOpen(page);
      await page.click('#unMode [data-mode="exact"]');
      await page.setViewportSize({ width: 393, height: 480 }); // the keyboard takes the bottom of the screen
      await page.waitForTimeout(300);
      await shot(page, "after-keyboard");
      await whole(page, "keyboard up");
    },
  },
  {
    name: "Home Screen iPhone: Paid so far open, then Uneven: the reasoning folds and the panel shows whole",
    viewport: SIZE,
    async run({ page, context }) {
      await ready(context, page);
      await page.click("#xTurn");
      await until(() => visible(page, "#xWhy"), "the reasoning opens");
      await page.waitForTimeout(300);
      await panelOpen(page);
      await shot(page, "after-why-then-uneven");
      assert.equal(await visible(page, "#xWhy"), false, "one sheet at a time: the reasoning folds when the panel opens");
      assert.equal(await page.getAttribute("#xTurn", "aria-expanded"), "false");
      await whole(page, "after the reasoning");
    },
  },
  {
    name: "Home Screen iPhone: Uneven open, then Paid the most so far: the panel closes and the reasoning opens alone",
    viewport: SIZE,
    async run({ page, context }) {
      await ready(context, page);
      await panelOpen(page);
      const before = await page.evaluate(() => document.getElementById("xUneven").classList.contains("is-on"));
      await page.click("#xTurn");
      await until(() => visible(page, "#xWhy"), "the reasoning opens");
      await page.waitForTimeout(300);
      await shot(page, "after-uneven-then-why");
      assert.equal(await visible(page, "#un"), false, "one sheet at a time: the panel closes when the reasoning opens");
      assert.equal(await page.evaluate(() => document.getElementById("xUneven").classList.contains("is-on")), before, "the split chosen stays as it was");
    },
  },
];
