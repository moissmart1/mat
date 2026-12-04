// Who paid, on a new receipt (#163): each new receipt starts with this
// phone's own person as payer; only a half-typed entry put away with Done
// keeps the payer picked for it. The ring-up note says the payer and the
// split whenever they are not this person paying for everyone.

const assert = require("node:assert/strict");
const P = require("../../backend/Pure.js");
const { SEED, NOON12, open, until, atRest, text, expectText } = require("./helpers.cjs");

const waitOpen = (page) => atRest(page, "#reg", { message: "the register opens" });
const waitClosed = (page) => atRest(page, "#reg", { open: false, message: "the register closes" });
const seal = (group, name) => "#" + group + ' .seal[data-p="' + name + '"]';
const pressed = (page, sel) => page.getAttribute(sel, "aria-pressed");
const payer = (page) => page.$$eval("#xPayer .seal", (els) => (els.find((b) => b.getAttribute("aria-pressed") === "true") || {}).dataset?.p || null);
const waitPayer = (page, name) => until(async () => (await payer(page)) === name, "the payer is " + name);
const saved = (backend) => backend.fake.primitives.readTable_("Expenses").map(P.expenseFromRow);

async function keys(page, seq) {
  for (const k of seq.split(" ")) await page.click('#pad .key[data-k="' + k + '"]');
}
async function ready(page) {
  const backend = await open(page, { seed: SEED, nowMs: NOON12 });
  await until(() => page.evaluate(() => document.querySelectorAll("#rc .rc-row").length === 8), "the receipt draws");
  return backend;
}
async function ringOpen(page) {
  await page.click("#ring");
  await waitOpen(page);
}
async function ringUp(page, title, seq) {
  await page.fill("#xWhat", title);
  await keys(page, seq);
  await until(() => page.evaluate(() => !document.getElementById("kGo").disabled), "Ring it up is ready");
  await page.click("#kGo");
}

module.exports = [
  {
    name: "#163 another payer rung up: the next receipt starts with this phone's person, and the note said who paid",
    async run({ page }) {
      const backend = await ready(page);
      await ringOpen(page);
      await waitPayer(page, "Mika");
      await page.click(seal("xPayer", "Aron"));
      await waitPayer(page, "Aron");
      await ringUp(page, "Gift", "3 3 1 7");
      await expectText(page, "#ubarT", "Rang up Gift ¥3,317 · Aron paid · split Mika, Aron, Tess.");
      assert.equal(await page.isVisible("#ubarU"), true, "the note keeps its Undo");
      await waitPayer(page, "Mika");
      await until(() => saved(backend).some((e) => e.title === "Gift" && e.paidBy === "Aron"), "the line is saved as Aron's");
      // The split starts as everyone again, as before.
      for (const n of ["Mika", "Aron", "Tess"]) assert.equal(await pressed(page, seal("xSplit", n)), "true", n + " in the split");
    },
  },
  {
    name: "#163 another payer, Done with nothing typed, opened again: this phone's person",
    async run({ page }) {
      await ready(page);
      await ringOpen(page);
      await page.click(seal("xPayer", "Tess"));
      await waitPayer(page, "Tess");
      await page.click("#regDone");
      await waitClosed(page);
      await ringOpen(page);
      await waitPayer(page, "Mika");
    },
  },
  {
    name: "#163 half typed with another payer, Done, opened again: the payer is kept with the amount",
    async run({ page }) {
      await ready(page);
      await ringOpen(page);
      await page.click(seal("xPayer", "Aron"));
      await keys(page, "1 2 4 0");
      await page.click("#regDone");
      await waitClosed(page);
      await ringOpen(page);
      await expectText(page, "#xAmt", "¥1,240");
      await waitPayer(page, "Aron");
    },
  },
  {
    name: "#163 the ring-up note: a split for one person, and this phone's person paying for everyone says nothing more",
    async run({ page }) {
      await ready(page);
      await ringOpen(page);
      await page.click(seal("xSplit", "Aron"));
      await page.click(seal("xSplit", "Tess"));
      await expectText(page, "#xSay", "Mika paid · for Mika only · not Aron, Tess");
      await ringUp(page, "Socks", "8 7 3");
      await expectText(page, "#ubarT", "Rang up Socks ¥873 · Mika paid · for Mika only.");
      await ringUp(page, "Tea", "6 4 1");
      await expectText(page, "#ubarT", "Rang up Tea ¥641.");
      assert.equal(await text(page, "#xSay"), "Mika paid · split Mika, Aron, Tess");
    },
  },
];
