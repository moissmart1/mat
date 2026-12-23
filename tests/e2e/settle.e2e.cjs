// Settling up (Dec 4): no double stamp of one transfer (#164), someone owed
// money with no e-Transfer address is told (#166), and one Simplify for the
// whole trip, the owner's (#165).

const assert = require("node:assert/strict");
const P = require("../../backend/Pure.js");
const { NOON12, open, advance, until, atRest, text, expectText, visible } = require("./helpers.cjs");

// Aron owes Mika C$100.00.
const line = (o) => ({ day: "2037-12-11", currency: "CAD", rate: 111, splitMode: "equal", splitVals: [], note: "", kind: "", deleted: false, ...o });
const OWES = { expenses: [line({ id: "owesexp001", title: "Lodge", amount: 200, paidBy: "Mika", split: ["Mika", "Aron"] })], payments: [] };
// #182: Aron owes Mika C$100.00 and Tess C$100.00 (one payer, two people owed).
const TWO_OWED = { expenses: [
  line({ id: "twoexp001", title: "Lodge", amount: 200, paidBy: "Mika", split: ["Mika", "Aron"] }),
  line({ id: "twoexp002", title: "Ferry", amount: 200, paidBy: "Tess", split: ["Tess", "Aron"] }),
], payments: [] };
// #182: Aron and Tess each owe Mika C$100.00 (two payers, one person owed).
const TWO_PAYERS = { expenses: [line({ id: "twopay001", title: "Onsen", amount: 300, paidBy: "Mika", split: ["Mika", "Aron", "Tess"] })], payments: [] };
// Task 2's chain: Mika owes Aron C$10, Aron owes Tess C$10.
const CHAIN = { expenses: [
  line({ id: "chainexp001", title: "Izakaya", amount: 20, paidBy: "Aron", split: ["Mika", "Aron"] }),
  line({ id: "chainexp002", title: "Karaoke", amount: 20, paidBy: "Tess", split: ["Aron", "Tess"] }),
], payments: [] };

const openRows = (page) =>
  page.$$eval("#slip .s-row.is-open", (rows) => rows.map((r) => r.querySelector(".s-who").textContent + " " + r.querySelector(".s-amt").textContent));
const waitRows = (page, want) =>
  until(async () => JSON.stringify(await openRows(page)) === JSON.stringify(want), "slip rows " + JSON.stringify(want)).catch(async (e) => {
    throw new Error(e.message + ", got " + JSON.stringify(await openRows(page)));
  });
const spot = (key) => '#slip button.spot[data-key="' + key + '"]';
const saved = (backend) => backend.fake.primitives.readTable_("Settlements").map(P.paymentFromRow);
const person = (backend, name) => backend.fake.primitives.readTable_("People").map(P.personFromRow).find((p) => p.name === name);
const idle = (page) => page.evaluate(() => globalThis.__matTest.store.idle());

async function slipReady(page, opts) {
  const backend = await open(page, { nowMs: NOON12, ...opts });
  await until(() => page.evaluate(() => document.querySelectorAll("#slip .s-row").length > 0), "the slip draws");
  return backend;
}

// Every check and load waits until release(); count(): how many wait.
function holdLooks(backend) {
  const real = backend.handle;
  let go;
  let n = 0;
  const gate = new Promise((r) => (go = r));
  backend.handle = async (body) => {
    if (body.action !== "load" && body.action !== "rev") return real(body);
    n += 1;
    await gate;
    return real(body);
  };
  return { count: () => n, release() { backend.handle = real; go(); } };
}

// The backend answers an action in `delays` that many ms after it was asked, on the
// case's clock, or never (Infinity). pass(ms) moves that clock, the page's with it,
// and lets go what is due; release() answers all that waits.
function answersAfter(page, backend, delays) {
  const real = backend.handle;
  let held = [];
  const letGo = (due) => {
    const go = held.filter(due);
    held = held.filter((h) => !go.includes(h));
    for (const h of go) h.go();
  };
  backend.handle = async (body) => {
    const ms = delays[body.action];
    if (ms !== undefined) await new Promise((go) => held.push({ due: backend.now + ms, action: body.action, go }));
    return real(body);
  };
  return {
    waits: (action) => held.some((h) => h.action === action),
    async pass(ms) {
      await advance(page, backend, ms);
      letGo((h) => h.due <= backend.now);
    },
    release() {
      backend.handle = real;
      letGo(() => true);
    },
  };
}
// How the one stamped row looks once its hit has landed: its words, its class, and how strong its stamp and amount are.
const stampedLook = async (page) => {
  await until(() => page.evaluate(() => {
    const st = document.querySelector("#slip .s-row.is-paid .stamp");
    return !!st && st.getAnimations().every((a) => a.playState === "finished");
  }), "the stamp has landed");
  return page.evaluate(() => {
    const row = document.querySelector("#slip .s-row.is-paid");
    const op = (sel) => Number(getComputedStyle(row.querySelector(sel)).opacity);
    return { sub: row.querySelector(".s-sub").textContent, faded: row.classList.contains("is-pending"), stamp: op(".stamp"), amount: op(".s-l") };
  });
};
const SETTLED = { sub: "Paid Sat Dec 12. Nothing more to send.", faded: false, stamp: 1, amount: 1 };
const WAITS = { sub: "Will send when the trip sheet answers", faded: true, stamp: 0.55, amount: 0.55 };

async function stampIt(page, key) {
  await page.click(spot(key));
  await until(() => page.evaluate((k) => !!document.querySelector('#slip .spot.is-armed[data-key="' + k + '"]'), key), key + " is armed");
  await page.click(spot(key));
}

module.exports = [
  {
    name: "#164 Mika stamps Aron's transfer; Aron's phone, not loaded since, stamps it too: nothing saved, it says who and when",
    async run({ page, newPhone }) {
      const backend = await slipReady(page, { seed: OWES, me: "Mika" });
      const other = await newPhone();
      await slipReady(other, { backend, me: "Aron" });
      await waitRows(page, ["Aron → you C$100.00"]);
      await waitRows(other, ["You → Mika C$100.00"]);

      await stampIt(page, "Aron>Mika");
      await until(() => saved(backend).length === 1, "Mika's stamp is saved");
      await idle(page);
      // Aron's phone has not loaded since: it still shows the transfer open.
      await waitRows(other, ["You → Mika C$100.00"]);
      const before = backend.fake.tables.Settlements.length;
      await stampIt(other, "Aron>Mika");
      await expectText(other, "#ubarT", "Mika already stamped C$100.00 at 13:20");
      await idle(other);
      assert.equal(backend.fake.tables.Settlements.length, before, "nothing saved");
      assert.equal(backend.requests.filter((r) => r.action === "addPayment").length, 1, "Aron's phone sent no stamp");
      // Drawn as it is now: the one stamp, nothing left open, the balances as Mika's stamp left them.
      await waitRows(other, []);
      assert.equal(await other.locator("#slip .s-row.is-paid").count(), 1);
      await expectText(other, "#say", "You’re square.");
    },
  },
  {
    name: "#164 the second phone, settled by the load its stamp waited on, plays the seal and is filed with its stub",
    async run({ page, newPhone }) {
      const backend = await slipReady(page, { seed: OWES, me: "Mika" });
      const other = await newPhone();
      await slipReady(other, { backend, me: "Aron" });
      await waitRows(other, ["You → Mika C$100.00"]);
      await stampIt(page, "Aron>Mika");
      await until(() => saved(backend).length === 1, "Mika's stamp is saved");
      await idle(page);
      await stampIt(other, "Aron>Mika");
      await expectText(other, "#ubarT", "Mika already stamped C$100.00 at 13:20");
      await idle(other);
      await waitRows(other, []);
      await expectText(other, "#say", "You’re square.");
      // js/views/slip.js: SEAL_MS 900, then FILE_MS 3700 from the seal (one step each:
      // a timer set while the clock jumps waits for the next step).
      await advance(other, backend, 900);
      await until(() => other.evaluate(() => !!document.getElementById("bigSeal")), "the big seal comes down");
      await advance(other, backend, 3700);
      await until(() => other.evaluate(() => document.getElementById("slip").classList.contains("is-filed")), "filed");
      await expectText(other, "#slip .stub b", "Settled Sat Dec 12");
      assert.equal(await other.locator("#bigSeal, #slip .tp").count(), 0, "the big seal has gone with the receipt");
    },
  },
  {
    name: "a stamp lands on the tap while the check behind it hangs: stamped, looking settled, not sent; saved once when it answers",
    async run({ page }) {
      const backend = await slipReady(page, { seed: OWES, me: "Aron" });
      const h = holdLooks(backend);
      await stampIt(page, "Aron>Mika");
      await until(() => page.evaluate(() => !!document.querySelector("#slip .s-row.is-paid .stamp")), "stamped at once", 1000);
      assert.deepEqual(await stampedLook(page), SETTLED);
      assert.equal((await text(page, "#slip")).includes("Checking…"), false);
      await until(() => h.count() === 1, "the check is out");
      // All that is owed is stamped, but it could still be withdrawn: no seal yet.
      await advance(page, backend, 2000);
      assert.equal(await page.locator("#bigSeal").count(), 0, "no seal for a stamp not saved yet");
      assert.equal(backend.requests.some((r) => r.action === "addPayment"), false, "held until the check answers");
      h.release();
      await until(() => saved(backend).length === 1, "saved");
      await idle(page);
      assert.deepEqual(await stampedLook(page), SETTLED);
      assert.equal(saved(backend).length, 1);
      await advance(page, backend, 900);
      await until(() => page.evaluate(() => !!document.getElementById("bigSeal")), "the seal comes down once it is saved");
    },
  },
  {
    name: "a backend that takes 6 seconds: the row looks settled from the tap and does not change when it is saved",
    async run({ page }) {
      const backend = await slipReady(page, { seed: OWES, me: "Aron" });
      const slow = answersAfter(page, backend, { rev: 2000, addPayment: 4000 });
      await stampIt(page, "Aron>Mika");
      assert.deepEqual(await stampedLook(page), SETTLED, "at the tap");
      await page.evaluate(() => { document.querySelector("#slip .s-row.is-paid").sameRow = true; });
      await until(() => slow.waits("rev"), "the check is out");
      await slow.pass(2000);
      await until(() => slow.waits("addPayment"), "the stamp is out");
      await slow.pass(1000);
      assert.deepEqual(await stampedLook(page), SETTLED, "at 3 seconds");
      await slow.pass(2900);
      assert.deepEqual(await stampedLook(page), SETTLED, "at 5.9 seconds");
      assert.equal(saved(backend).length, 0, "not saved yet");
      await slow.pass(100);
      await until(() => saved(backend).length === 1, "saved at 6 seconds");
      await idle(page);
      assert.deepEqual(await stampedLook(page), SETTLED, "saved");
      assert.equal(await page.evaluate(() => document.querySelector("#slip .s-row.is-paid").sameRow), true, "the row was not drawn again");
      assert.equal(backend.requests.filter((r) => r.action === "addPayment").length, 1);
    },
  },
  {
    name: "a backend that never answers the stamp: settled at 9 seconds, says it waits from 10; answered at last, one payment and settled again",
    async run({ page }) {
      const backend = await slipReady(page, { seed: OWES, me: "Aron" });
      const slow = answersAfter(page, backend, { addPayment: Infinity });
      await stampIt(page, "Aron>Mika");
      await until(() => slow.waits("addPayment"), "the stamp is out");
      await slow.pass(9000);
      assert.deepEqual(await stampedLook(page), SETTLED, "at 9 seconds");
      await slow.pass(1000);
      await until(async () => (await stampedLook(page)).faded, "it says it waits");
      assert.deepEqual(await stampedLook(page), WAITS);
      slow.release();
      await idle(page);
      assert.deepEqual(await stampedLook(page), SETTLED, "answered");
      assert.equal(saved(backend).length, 1);
    },
  },
  {
    name: "Undo in the first seconds, the stamp still on its way: the row goes at once, and nothing is left paid",
    async run({ page }) {
      const backend = await slipReady(page, { seed: OWES, me: "Aron" });
      const slow = answersAfter(page, backend, { addPayment: Infinity });
      await stampIt(page, "Aron>Mika");
      await expectText(page, "#ubarT", "Stamped C$100.00 to Mika.");
      await page.click("#ubarU");
      await waitRows(page, ["You → Mika C$100.00"]);
      assert.equal(await page.locator("#slip .s-row.is-paid").count(), 0);
      slow.release();
      await idle(page);
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await idle(page);
      assert.equal(saved(backend).filter((p) => !p.removed).length, 0);
      await waitRows(page, ["You → Mika C$100.00"]);
    },
  },
  {
    name: "a stamp drawn at once, a match found behind it: withdrawn, never sent, only the other phone's stamp left, who and when said",
    async run({ page, newPhone }) {
      const backend = await slipReady(page, { seed: OWES, me: "Mika" });
      const other = await newPhone();
      await slipReady(other, { backend, me: "Aron" });
      await stampIt(page, "Aron>Mika");
      await until(() => saved(backend).length === 1, "Mika's stamp is saved");
      await idle(page);
      const theirs = saved(backend)[0].id;
      const h = holdLooks(backend);
      await stampIt(other, "Aron>Mika");
      await until(() => other.evaluate(() => !!document.querySelector("#slip .s-row.is-paid")), "drawn at once", 1000);
      h.release();
      await expectText(other, "#ubarT", "Mika already stamped C$100.00 at 13:20");
      await idle(other);
      assert.deepEqual(await other.$$eval("#slip .s-row.is-paid", (r) => r.map((x) => x.dataset.pid)), [theirs]);
      assert.equal(await other.locator("#slip .is-pending").count(), 0);
      assert.equal(backend.requests.filter((r) => r.action === "addPayment").length, 1, "only Mika's was ever sent");
      assert.equal(saved(backend).length, 1);
    },
  },
  {
    name: "a payment the backend refuses: taken back, both amounts said with Close, still there after 6 seconds and a reload, gone once read",
    async run({ page, newPhone }) {
      const backend = await slipReady(page, { seed: OWES, me: "Mika" });
      const other = await newPhone();
      await slipReady(other, { backend, me: "Aron" });
      // Mika records C$40.00 of it; Aron's phone, not loaded since, stamps the whole.
      await page.click(spot("Aron>Mika"));
      await until(() => page.locator("#stampAmt").count(), "armed");
      await page.fill("#stampAmt", "40");
      await page.click(spot("Aron>Mika"));
      await until(() => saved(backend).length === 1, "Mika's part is saved");
      await idle(page);
      await stampIt(other, "Aron>Mika");
      const WORDS = "C$100.00 not saved. Mika stamped C$40.00. Check what’s owed.";
      await expectText(other, "#ubarT", WORDS);
      await idle(other);
      assert.equal(saved(backend).length, 1);
      await waitRows(other, ["You → Mika C$60.00"]);
      await advance(other, backend, 10000);
      await expectText(other, "#ubarT", WORDS);
      await other.reload();
      await expectText(other, "#ubarT", WORDS);
      assert.equal(await text(other, "#ubarU"), "Close");
      await other.click("#ubarU");
      await until(async () => !(await visible(other, "#ubar")), "read: it goes");
      await other.reload();
      await until(() => other.evaluate(() => document.querySelectorAll("#slip .s-row").length > 0), "the slip draws");
      assert.equal(await visible(other, "#ubar"), false, "and does not come back");
    },
  },
  ...[{ width: 390, height: 844, most: 2 }, { width: 320, height: 568, most: 3 }].map(({ width, height, most }) => ({
    name: "the longest message about a payment, over an open sheet, " + width + " wide: " + most + " lines at most, and the sheet’s Done can be tapped",
    viewport: { width, height },
    async run({ page }) {
      const at = new Date(NOON12 - 86400000).toISOString();
      const refused = { id: "toldpay0001", kind: "refused", from: "Aron", to: "Mika", cad: 1480, over: true, others: [{ by: "Yasmina", at, cad: 1040 }] };
      const same = { id: "toldpay0002", kind: "same", by: "Yasmina", at, cad: 1480 };
      await slipReady(page, { seed: OWES, me: "Aron", storage: { "mat.told": JSON.stringify([refused, same]) } });
      for (const words of ["C$1,480.00 not saved. Yasmina stamped C$1,040.00. Check what’s owed.", /^Yasmina already stamped C\$1,480\.00 on \w+ \w+ \d+ at \d\d:\d\d$/]) {
        await page.dispatchEvent("#youBtn", "click");
        await atRest(page, "#you");
        await expectText(page, "#ubarT", words);
        const m = await page.evaluate(() => {
          const line = parseFloat(getComputedStyle(document.getElementById("ubarT")).lineHeight);
          const bar = document.getElementById("ubar").getBoundingClientRect();
          const done = document.getElementById("youDone").getBoundingClientRect();
          const hit = document.elementFromPoint(done.left + done.width / 2, done.top + done.height / 2);
          return { lines: Math.round(document.getElementById("ubarT").getBoundingClientRect().height / line), bar: bar.bottom, done: done.top, hit: hit && hit.id };
        });
        assert.ok(m.lines <= most, JSON.stringify(m));
        assert.ok(m.bar <= m.done, "the bar ends above Done: " + JSON.stringify(m));
        assert.equal(m.hit, "youDone");
        await page.click("#youDone");
        await atRest(page, "#you", { open: false });
        await expectText(page, "#ubarT", words);
        await page.click("#ubarU"); // Close: the next one
      }
      await until(async () => !(await visible(page, "#ubar")), "both read");
    },
  })),
  {
    name: "the bar with a stamp waiting: Can’t reach the trip sheet while the phone reports a connection, No signal when it does not; sent soon after an answer",
    async run({ page }) {
      const backend = await slipReady(page, { seed: OWES, me: "Aron" });
      backend.failWith = "network";
      await stampIt(page, "Aron>Mika");
      await until(() => page.evaluate(() => globalThis.__matTest.store.state.online === false), "no answer");
      await idle(page);
      await expectText(page, "#net", /^Can’t reach the trip sheet.* 1 to send\.$/);
      await expectText(page, "#slip .s-row.is-pending .s-sub", "Will send when the trip sheet answers");
      await page.context().setOffline(true);
      await expectText(page, "#net", /No signal.* 1 to send\.$/);
      await expectText(page, "#slip .s-row.is-pending .s-sub", "Will send when signal returns");
      await page.context().setOffline(false);
      await expectText(page, "#net", /^Can’t reach the trip sheet.* 1 to send\.$/);
      await idle(page);
      assert.equal(saved(backend).length, 0);
      backend.failWith = null;
      await advance(page, backend, 5000); // the first try, sooner than the usual 20 seconds
      await until(() => saved(backend).length === 1, "sent");
      await idle(page);
      await until(async () => !(await visible(page, "#net")), "the bar goes");
      assert.equal(saved(backend).length, 1);
    },
  },
  {
    name: "#164 more than is owed, typed into the stamp: said at the spot, nothing stamped or sent; within C$1.00 it stamps",
    async run({ page }) {
      const backend = await slipReady(page, { seed: OWES, me: "Aron" });
      await waitRows(page, ["You → Mika C$100.00"]);
      await page.click(spot("Aron>Mika"));
      await until(() => page.locator("#stampAmt").count(), "armed");
      await page.fill("#stampAmt", "102");
      await page.click(spot("Aron>Mika"));
      await expectText(page, '#slip .s-row[data-key="Aron>Mika"] .s-err', "That is more than you owe now (C$100.00)");
      await idle(page);
      assert.equal(backend.requests.filter((r) => r.action === "addPayment").length, 0, "nothing sent");
      assert.equal(await page.locator("#slip .s-row.is-paid").count(), 0, "nothing drawn");
      await page.fill("#stampAmt", "101");
      await page.click(spot("Aron>Mika"));
      await until(() => saved(backend).length === 1, "C$101 is stamped");
    },
  },
  {
    name: "#166 owed money with no e-Transfer address: the slip says who can't pay; its button opens the field; once saved the line goes",
    async run({ page }) {
      await slipReady(page, { seed: OWES, own: "Mika" });
      await expectText(page, "#slip .s-noaddr p", "Aron can’t pay you yet: add your e-Transfer address");
      assert.equal(await text(page, "#addAddr"), "Add your address");
      await page.click("#addAddr");
      await atRest(page, "#you", { message: "You opens" });
      await until(() => page.evaluate(() => document.activeElement && document.activeElement.id === "setMail"), "the address field has the focus");
      await page.fill("#setMail", "mika@example.test");
      await page.click("#setMailSave");
      await idle(page);
      await page.click("#youDone");
      await atRest(page, "#you", { open: false, message: "You closes" });
      await until(async () => (await page.locator("#slip .s-noaddr").count()) === 0, "the line is gone");
      assert.equal(await page.locator("#addAddr").count(), 0);
    },
  },
  {
    name: "#182 one payer owes two people: the line sits directly under the viewer's row, first or last",
    async run({ page: first, newPhone }) {
      let page = first;
      for (const own of ["Tess", "Mika"]) {
        if (own !== "Tess") page = await newPhone();
        await slipReady(page, { seed: TWO_OWED, own });
        await until(() => page.locator("#slip .s-noaddr").count(), "the line draws");
        const at = await page.evaluate(() => {
          const rows = [...document.querySelectorAll("#slip .s-row.is-open")];
          const box = document.querySelector("#slip .s-noaddr");
          const prev = box.previousElementSibling;
          return { rows: rows.map((r) => r.dataset.key), after: prev && prev.classList.contains("s-row") ? prev.dataset.key : null, n: document.querySelectorAll("#slip .s-noaddr").length };
        });
        assert.equal(at.n, 1, own + ": one line");
        assert.equal(at.after, "Aron>" + own, own + ": under the row where Aron pays them, in " + JSON.stringify(at.rows));
        assert.equal(at.rows.length, 2);
        // Mika's row comes first (the trip's order), so on Mika's phone the viewer's row is not the last: the case #182 is about.
        if (own === "Mika") assert.deepEqual(at.rows, ["Aron>Mika", "Aron>Tess"]);
        await expectText(page, "#slip .s-noaddr p", "Aron can’t pay you yet: add your e-Transfer address");
        assert.equal(await text(page, "#addAddr"), "Add your address");
      }
      await page.click("#addAddr");
      await atRest(page, "#you", { message: "You opens" });
    },
  },
  {
    name: "#182 two payers owe the viewer: each line under its own row, and each button opens the address field",
    async run({ page }) {
      await slipReady(page, { seed: TWO_PAYERS, own: "Mika" });
      await until(async () => (await page.locator("#slip .s-noaddr").count()) === 2, "two lines");
      const pairs = await page.evaluate(() =>
        [...document.querySelectorAll("#slip .s-noaddr")].map((b) => [b.previousElementSibling.dataset.key, b.querySelector("p").textContent, b.querySelector("button").textContent]),
      );
      assert.deepEqual(pairs.sort(), [
        ["Aron>Mika", "Aron can’t pay you yet: add your e-Transfer address", "Add your address"],
        ["Tess>Mika", "Tess can’t pay you yet: add your e-Transfer address", "Add your address"],
      ]);
      assert.equal(await page.locator("#slip #addAddr").count(), 1, "one id on the page");
      await page.locator("#slip button.s-addb").nth(1).click();
      await atRest(page, "#you", { message: "You opens" });
      await until(() => page.evaluate(() => document.activeElement && document.activeElement.id === "setMail"), "the address field has the focus");
    },
  },
  {
    name: "#166 the line is not there for the one who owes, nor once the address is there",
    async run({ page, newPhone }) {
      const backend = await slipReady(page, { seed: OWES, own: "Aron" });
      await waitRows(page, ["You → Mika C$100.00"]);
      assert.equal(await page.locator("#slip .s-noaddr").count(), 0, "Aron is owed nothing");
      backend.fake.tables.People.find((p) => p.name === "Mika").etransfer = "mika@example.test";
      const other = await newPhone();
      await slipReady(other, { backend, own: "Mika" });
      await waitRows(other, ["Aron → you C$100.00"]);
      assert.equal(await other.locator("#slip .s-noaddr").count(), 0, "Mika has an address");
    },
  },
  {
    name: "#165 a non-owner sees the setting in words, not the switch; the owner flips it and the other phone follows after a reload",
    async run({ page, newPhone }) {
      const backend = await slipReady(page, { seed: CHAIN, own: "Mika" });
      const other = await newPhone();
      await slipReady(other, { backend, own: "Aron" });
      // Aron's own row said off before #165: it is not read.
      backend.fake.tables.People.find((p) => p.name === "Aron").simplify = false;
      await other.reload();
      await until(() => other.evaluate(() => document.querySelectorAll("#slip .s-row").length > 0), "the slip draws again");

      await expectText(other, "#simpLine", "Simplify is on for everyone (Mika’s setting)");
      assert.equal(await other.locator("#simp").count(), 0, "no switch on Aron's phone");
      assert.equal(await page.locator("#simpLine").count(), 0, "the owner has the switch");
      await waitRows(other, ["Mika → Tess C$10.00"]);

      await page.click("#simp");
      await until(() => visible(page, "#simpAsk"), "the question");
      await page.click("#simpOff");
      await until(() => person(backend, "Mika").simplify === false, "Mika's setting is saved off");
      await waitRows(page, ["You → Aron C$10.00", "Aron → Tess C$10.00"]);

      await other.reload();
      await until(() => other.evaluate(() => document.querySelectorAll("#slip .s-row").length > 0), "the slip draws again");
      await expectText(other, "#simpLine", "Simplify is off for everyone (Mika’s setting)");
      await waitRows(other, ["Mika → you C$10.00", "You → Tess C$10.00"]);
      assert.equal(person(backend, "Aron").simplify, false, "Aron's old value stays in the Sheet");
    },
  },
];
