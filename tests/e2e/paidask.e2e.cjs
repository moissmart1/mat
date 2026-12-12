// Who paid? (#181 C): under the stop on today's ticket that has just passed, for everyone, every day. One row at
// most. It goes when the next stop passes (it moves down), when anything is rung up for today after that stop's
// time, and at the end of the day. A stop with a ticket, a flight and another day's page never carry it.
// Made-up stops, as in nextstop.e2e.cjs: Dec 12 has ten, 06:00 to 17:00; at 13:20 the next is the 8th (13:30),
// so the last past one is the 7th (12:00).

const assert = require("node:assert/strict");
const { WITH_PLAN, open, advance, until, atRest, expectText } = require("./helpers.cjs");

const D11 = "2037-12-11";
const D12 = "2037-12-12";
const AT_1320 = Date.parse("2037-12-12T13:20:00+09:00");
const TIMES = ["06:00", "07:00", "08:00", "09:00", "10:00", "11:00", "12:00", "13:30", "15:00", "17:00"];
const stopsOf = (over = {}) =>
  TIMES.map((time, i) => ({
    id: "tenstop" + String(i + 1).padStart(5, "0"),
    date: D12,
    time,
    title: "Stop " + (i + 1),
    detail: "A line of detail for stop " + (i + 1),
    travelMin: 10,
    ...(over[i] || {}),
  }));
const seedOf = (over) => ({ ...WITH_PLAN, stops: [...WITH_PLAN.stops.filter((s) => s.date !== D12), ...stopsOf(over)] });
const ID = (n) => "tenstop" + String(n).padStart(5, "0");

async function ready(page, { over, ...opts } = {}) {
  const backend = await open(page, { seed: seedOf(over), tab: "days", nowMs: AT_1320, ...opts });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
  return backend;
}
// The rows carrying the question, as stop numbers.
const asked = (page) => page.evaluate(() => [...document.querySelectorAll("#rail .r-who")].map((b) => b.closest(".r").dataset.id));
const regOpen = (page) => page.evaluate(() => document.getElementById("reg").classList.contains("is-open"));

module.exports = [
  {
    name: "Who paid? stands under the last stop that has passed, once, at full strength on a dimmed row; the organiser and a friend both see it",
    async run({ page, newPhone }) {
      const backend = await ready(page);
      assert.deepEqual(await asked(page), [ID(7)]);
      const r = await page.evaluate(() => {
        const row = document.querySelector('.r[data-id="tenstop00007"]');
        const b = row.querySelector(".r-who");
        const box = b.getBoundingClientRect();
        return { text: b.innerText.replace(/\s+/g, " ").trim(), row: getComputedStyle(row).opacity, name: getComputedStyle(row.querySelector(".r-n")).opacity, h: Math.round(box.height), done: row.classList.contains("is-done"), other: getComputedStyle(document.querySelector('.r[data-id="tenstop00006"]')).opacity };
      });
      assert.equal(r.text, "支払 Who paid? Add expense");
      assert.equal(r.done, true, "the row is a past one");
      assert.equal(r.row, "1", "the ask prints at full strength");
      assert.equal(r.name, "0.45", "its own name stays dim");
      assert.equal(r.other, "0.4", "other past rows stay dim");
      assert.ok(r.h >= 44 - 1, "44 px to touch: " + r.h);
      // A friend on their own link sees it too.
      const friend = await newPhone();
      await open(friend, { backend, seed: seedOf(), tab: "days", nowMs: AT_1320, own: "Aron" });
      await until(() => friend.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the friend's tickets draw");
      assert.deepEqual(await asked(friend), [ID(7)]);
    },
  },
  {
    name: "Who paid? opens the register on that stop's day with the stop's name; Done leaves nothing behind; ringing something up takes the question away",
    async run({ page }) {
      const backend = await ready(page);
      await page.click(".r-who");
      await atRest(page, "#reg", { message: "the register opens" });
      assert.equal(await page.inputValue("#xWhat"), "Stop 7");
      await expectText(page, "#xDay", "Sat 12");
      await page.click("#regDone");
      await atRest(page, "#reg", { open: false, message: "the register closes" });
      await page.click("#ring");
      await atRest(page, "#reg", { message: "the register opens again" });
      assert.equal(await page.inputValue("#xWhat"), "", "a name nobody kept is not left behind");
      await page.click("#regDone");
      await atRest(page, "#reg", { open: false });
      // Tapped again, rung up with the name as it came.
      await page.click('#nav button[data-tab="days"]');
      await page.click(".r-who");
      await atRest(page, "#reg", { message: "the register opens" });
      for (const k of "9 0 0".split(" ")) await page.click('#pad .key[data-k="' + k + '"]');
      await page.click("#kGo");
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(backend.requests.filter((b) => b.action === "addExpense").length, 1);
      assert.equal(backend.requests.filter((b) => b.action === "addExpense")[0].args.expense.title, "Stop 7");
      await until(async () => (await asked(page)).length === 0, "rung up for today after that stop: the question is gone");
    },
  },
  {
    name: "Who paid? moves to the next stop when it passes, and is gone once the day is over",
    async run({ page }) {
      const backend = await ready(page);
      assert.deepEqual(await asked(page), [ID(7)]);
      // 13:30 starts: the 8th stays the next stop through its 30 minutes of grace (R38), then it has passed.
      await advance(page, backend, 25 * 60000);
      assert.deepEqual(await asked(page), [ID(7)], "13:45: the 8th is still the next stop");
      await advance(page, backend, 20 * 60000);
      await until(async () => (await asked(page)).join() === ID(8), "14:05: the 8th has passed");
      await advance(page, backend, 12 * 3600000 + 30 * 60000);
      await until(async () => (await asked(page)).length === 0, "the next day: nothing");
    },
  },
  {
    name: "Who paid? is not drawn under a stop with a ticket still to come",
    async run({ page }) {
      await ready(page, { over: { 6: { tkLater: "later" } } });
      assert.deepEqual(await asked(page), [], "a ticket still to come: already paid for");
    },
  },
  {
    name: "Who paid? is not drawn under a flight",
    async run({ page }) {
      await ready(page, { over: { 6: { title: "Kumo Air 204 to Sapporo" } } });
      assert.deepEqual(await asked(page), []);
    },
  },
  {
    name: "Who paid? once something was rung up for today after the stop began, it is not drawn on a fresh open",
    async run({ page }) {
      const backend = await ready(page);
      assert.deepEqual(await asked(page), [ID(7)]);
      const r = await backend.fake({ key: "test-key", actor: "Aron", action: "addExpense", args: { expense: { id: "paidask00001", day: D12, title: "Made-up lunch", amount: 900, currency: "JPY", paidBy: "Aron", split: ["Mika", "Aron", "Tess"], splitMode: "equal", splitVals: [] } } });
      assert.equal(r.ok, true, r.message);
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await until(async () => (await asked(page)).length === 0, "someone rang something up: the question goes for everyone");
    },
  },
  {
    name: "(#188 B) a dinner with a spot and nothing after it: at +40 min only Lost?, at +70 min only Who paid?; with no spot Who paid? shows from the start",
    async run({ page }) {
      // Stops 8 to 10 are on the day before: stop 7 (12:00) is the day's last.
      const over = { 6: { place: "Made-up corner gate" }, 7: { date: D11 }, 8: { date: D11 }, 9: { date: D11 } };
      const one = () => page.evaluate(() => ({ lost: [...document.querySelectorAll("#rail .r-lost")].map((b) => b.closest(".r").dataset.id), who: [...document.querySelectorAll("#rail .r-who")].map((b) => b.closest(".r").dataset.id) }));
      const backend = await open(page, { seed: seedOf(over), tab: "days", nowMs: Date.parse("2037-12-12T12:40:00+09:00") });
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
      assert.deepEqual(await one(), { lost: [ID(7)], who: [] }, "+40: Lost? only");
      await advance(page, backend, 30 * 60000);
      await until(async () => JSON.stringify(await one()) === JSON.stringify({ lost: [], who: [ID(7)] }), "+70: Who paid? only");
    },
  },
  {
    name: "(#188 B) a stop with no spot shows Who paid? from the start, no Lost?",
    async run({ page }) {
      const over = { 7: { date: D11 }, 8: { date: D11 }, 9: { date: D11 } };
      await open(page, { seed: seedOf(over), tab: "days", nowMs: Date.parse("2037-12-12T12:40:00+09:00") });
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
      assert.deepEqual(await asked(page), [ID(7)]);
      assert.equal(await page.locator("#rail .r-lost").count(), 0);
    },
  },
  {
    name: "Who paid? 320 px: the row's words fit, nothing off the side",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      await ready(page);
      const r = await page.evaluate(() => {
        const b = document.querySelector(".r-who").getBoundingClientRect();
        const tk = document.querySelector(".r-who").closest(".tk").getBoundingClientRect();
        return { inside: b.right <= tk.right + 0.5 && b.right <= innerWidth, side: document.scrollingElement.scrollWidth <= innerWidth };
      });
      assert.deepEqual(r, { inside: true, side: true });
    },
  },
];
