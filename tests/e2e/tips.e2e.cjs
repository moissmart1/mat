// The paper tags (#97, look B): each beside its thing the first time that thing comes up.

const assert = require("node:assert/strict");
const { SEED, WITH_PLAN, NOON12, makeBackend, open, advance, until, atRest, visible } = require("./helpers.cjs");

const DAY12 = Date.parse("2037-12-12T13:20:00+09:00");
const SQUARES = "Tap a square to jump to that day.";
const NOSIGNAL = "No signal is fine. Everything is on this phone, and what you add is sent when it’s back.";
const FIND_STOP = "Type part of a name or place to find a stop on any day.";
const DAY_COUNT = "Tap the day number to see every day in a list, and search them.";
const FIND_ITEM = "Type part of an item here to find what we paid for it.";

const tipsOf = (page) => page.evaluate(() => [...document.querySelectorAll(".tip")].map((t) => t.querySelector("p").textContent.replace("ご案内", "")));
const kept = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("mat.tips") || "null"));
const days = async (page, o = {}) => {
  const backend = await open(page, { seed: WITH_PLAN, tab: "days", nowMs: DAY12, tips: true, ...o });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg").length === 11), "the tickets draw");
  return backend;
};
// Past the 1.5 s the squares tag waits after the tickets are drawn.
const wait = async (page, backend, ms = 2000) => {
  await advance(page, backend, ms);
};
// Days opens on today's next stop, the squares scrolled away: put them in view first.
const top = (page) => page.evaluate(() => { document.getElementById("vDays").scrollTop = 0; window.scrollTo(0, 0); });
const tag = async (page, backend, text) => {
  await top(page);
  // The view's own looks (an observer's) come in real time, the tag's wait on the page's clock: move that on a little at a time.
  await until(async () => {
    await wait(page, backend, 600);
    return (await tipsOf(page)).includes(text);
  }, "the tag " + JSON.stringify(text) + " shows (now " + JSON.stringify(await tipsOf(page)) + ")", 8000);
};
// As tag(), without putting Days' squares in view (the Money cases).
const soon = (page, backend, text) =>
  until(async () => {
    await wait(page, backend, 600);
    return (await tipsOf(page)).includes(text);
  }, "the tag " + JSON.stringify(text) + " shows", 8000);
const inPhone = (page) =>
  page.evaluate(() => {
    const r = document.querySelector(".tip").getBoundingClientRect();
    const p = document.getElementById("phone").getBoundingClientRect();
    return r.top >= p.top && r.bottom <= p.bottom && r.left >= p.left && r.right <= p.right;
  });
const none = async (page, backend, ms = 2500) => {
  await wait(page, backend, ms);
  assert.deepEqual(await tipsOf(page), [], "no tag");
};
// Offline with the shell kept and no picture missing: the green line.
async function noSignal(page, backend) {
  backend.failWith = "network";
  // The tag says "No signal", so the phone itself has none here (js/app.js noSignalNow).
  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    window.dispatchEvent(new Event("offline"));
  });
  await page.evaluate(() => globalThis.__matTest.store.checkRev().catch(() => {}));
  await until(() => page.evaluate(() => globalThis.__matTest.store.state.online === false), "the phone knows it has no signal");
}

module.exports = [
  {
    name: "a new phone: no how-this-works sheet, then the squares tag beside the squares, Got it ends it for good",
    async run({ page }) {
      const backend = await days(page, { me: null, how: null, key: null, hash: "#k=test-key" });
      await until(() => visible(page, "#first"), "#first shows");
      await page.click('#first [data-me="Aron"]');
      await until(() => page.evaluate(() => localStorage.getItem("mat.me") === "Aron"), "mat.me stored");
      assert.equal(await visible(page, "#how"), false, "the how-this-works sheet never opens by itself");
      assert.equal(await page.locator("#how").count(), 0);
      await tag(page, backend, SQUARES);
      const info = await page.evaluate(() => {
        const t = document.querySelector(".tip");
        const p = document.getElementById("pager").getBoundingClientRect();
        const r = t.getBoundingClientRect();
        return { role: t.getAttribute("role"), jp: t.querySelector("p b").textContent, hidden: t.querySelector("p b").getAttribute("aria-hidden"), below: r.top >= p.bottom, button: t.querySelector("button").textContent, h: t.querySelector("button").getBoundingClientRect().height, dim: document.querySelectorAll(".veil:not([hidden]), .scrim:not([hidden])").length };
      });
      assert.deepEqual(info, { role: "status", jp: "ご案内", hidden: "true", below: true, button: "Got it", h: info.h, dim: 0 });
      assert.ok(info.h >= 44, "44 px to touch: " + info.h);
      assert.deepEqual(await kept(page), { squares: { n: 1, done: false } });
      await page.click(".tip button");
      assert.deepEqual(await tipsOf(page), []);
      assert.equal((await kept(page)).squares.done, true);
      // One at a time: the day-number tag takes its turn next, beside the counter.
      await soon(page, backend, DAY_COUNT);
      assert.deepEqual(await tipsOf(page), [DAY_COUNT]);
      assert.equal(await page.evaluate(() => document.querySelector(".tip").getBoundingClientRect().top >= document.getElementById("dayCount").getBoundingClientRect().bottom), true, "under the counter");
      assert.equal(await inPhone(page), true);
      await page.click(".tip button");
      assert.equal((await kept(page)).dayCount.done, true);
      await page.reload();
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg").length === 11), "the tickets draw again");
      await none(page, backend);
    },
  },
  {
    name: "the squares tag waits while the squares are scrolled out of view (Days opens on today's next stop), and comes when they are in view",
    async run({ page }) {
      const backend = await days(page);
      await wait(page, backend, 3000);
      assert.equal(await page.evaluate(() => document.getElementById("pager").getBoundingClientRect().bottom < 0 || document.getElementById("vDays").scrollTop > 0), true, "the squares are scrolled away");
      assert.deepEqual(await tipsOf(page), []);
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.tips")), null, "not counted");
      await tag(page, backend, SQUARES);
    },
  },
  {
    name: "a tap on a square ends the squares tag for good, and the app worked under it",
    async run({ page }) {
      const backend = await days(page);
      await tag(page, backend, SQUARES);
      await page.click("#pager .sq:nth-child(6)");
      await until(async () => (await tipsOf(page)).length === 0, "the tag goes");
      assert.equal((await kept(page)).squares.done, true);
      // A square is not the counter: the day-number tag still comes, once, and the app worked under it.
      await soon(page, backend, DAY_COUNT);
      await page.click("#dayCount");
      await atRest(page, "#allDays", { message: "All days opens" });
      assert.equal((await kept(page)).dayCount.done, true, "a tap on the counter ends it");
      await page.click("#allDaysDone");
      await atRest(page, "#allDays", { open: false });
      await page.reload();
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg").length === 11), "the tickets draw again");
      await none(page, backend);
    },
  },
  {
    name: "a tag only looked past comes once more, then never",
    async run({ page }) {
      const backend = await days(page);
      await tag(page, backend, SQUARES);
      await page.reload();
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg").length === 11), "the tickets draw again");
      await tag(page, backend, SQUARES);
      assert.deepEqual(await kept(page), { squares: { n: 2, done: false } });
      await page.reload();
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg").length === 11), "the tickets draw a third time");
      // The squares are spent: the day-number tag takes the turn, then nothing.
      await tag(page, backend, DAY_COUNT);
      await page.click(".tip button");
      await page.reload();
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg").length === 11), "the tickets draw a fourth time");
      await none(page, backend);
    },
  },
  {
    name: "the day counter's tap counts as using the squares; All days then brings the Find tag, and typing ends it",
    async run({ page }) {
      const backend = await days(page);
      await tag(page, backend, SQUARES);
      await page.click("#dayCount");
      await atRest(page, "#allDays", { message: "All days opens" });
      assert.equal((await kept(page)).squares.done, true, "the counter tap used the squares");
      await advance(page, backend, 600);
      await until(async () => (await tipsOf(page)).includes(FIND_STOP), "the Find tag shows: " + JSON.stringify(await tipsOf(page)));
      assert.equal((await tipsOf(page)).length, 1, "one at a time");
      assert.equal(await page.evaluate(() => !!document.querySelector("#allDays .tip")), true, "drawn inside the sheet's dialog, where a screen reader reaches it");
      const under = await page.evaluate(() => document.querySelector(".tip").getBoundingClientRect().top >= document.getElementById("allDaysFind").getBoundingClientRect().bottom);
      assert.equal(under, true, "under the Find field");
      await page.fill("#allDaysFind", "s");
      await until(async () => (await tipsOf(page)).length === 0, "typing ends the tag");
      assert.equal((await kept(page)).findStop.done, true);
      await page.click("#allDaysDone");
      await page.click("#dayCount");
      await advance(page, backend, 700);
      await none(page, backend, 100);
    },
  },
  {
    name: "closing All days takes its tag with it, not ended: it comes again at the next open",
    async run({ page }) {
      const backend = await days(page, { storage: { "mat.tips": JSON.stringify({ squares: { n: 1, done: true }, dayCount: { n: 1, done: true } }) } });
      await page.click("#dayCount");
      await atRest(page, "#allDays");
      await advance(page, backend, 600);
      await until(async () => (await tipsOf(page)).includes(FIND_STOP), "the Find tag shows");
      await page.click("#allDaysDone");
      await until(async () => (await tipsOf(page)).length === 0, "the tag goes with the sheet");
      assert.deepEqual((await kept(page)).findStop, { n: 1, done: false });
      await atRest(page, "#allDays", { open: false });
      await page.click("#dayCount");
      await atRest(page, "#allDays");
      await advance(page, backend, 600);
      await until(async () => (await tipsOf(page)).includes(FIND_STOP), "and again");
    },
  },
  {
    name: "going offline with everything kept: the no-signal tag, once per moment, Got it ends it; never with pictures missing",
    async run({ page }) {
      const backend = await days(page, { storage: { "mat.tips": JSON.stringify({ squares: { n: 1, done: true }, dayCount: { n: 1, done: true } }) } });
      await noSignal(page, backend);
      await until(() => page.evaluate(() => /everything is on this phone/.test(document.getElementById("net").textContent)), "the green line says so");
      await until(async () => (await tipsOf(page)).includes(NOSIGNAL), "the no-signal tag shows: " + JSON.stringify(await tipsOf(page)));
      assert.equal((await tipsOf(page)).length, 1);
      assert.deepEqual((await kept(page)).nosignal, { n: 1, done: false });
      await page.click(".tip button");
      assert.deepEqual(await tipsOf(page), []);
      assert.equal((await kept(page)).nosignal.done, true);
    },
  },
  {
    name: "no tag with no signal when this phone is not ready for it (no offline shell: the line is not the green one)",
    async run({ page }) {
      const backend = await days(page, { shell: false, storage: { "mat.tips": JSON.stringify({ squares: { n: 1, done: true }, dayCount: { n: 1, done: true } }) } });
      await noSignal(page, backend);
      await none(page, backend);
      assert.equal(await page.evaluate(() => /everything is on this phone/.test(document.getElementById("net").textContent)), false);
    },
  },
  {
    name: "Money: the Find tag shows above the Find line once it has scrolled into view, typing ends it",
    async run({ page }) {
      const backend = await open(page, { seed: SEED, nowMs: NOON12, tips: true, storage: { "mat.tips": JSON.stringify({ squares: { n: 1, done: true }, dayCount: { n: 1, done: true } }) } });
      await until(() => page.evaluate(() => document.querySelectorAll("#rc .rc-row").length >= 6), "the receipt draws");
      await advance(page, backend, 2000);
      await page.evaluate(() => document.getElementById("rcFind").scrollIntoView({ block: "center" }));
      await soon(page, backend, FIND_ITEM);
      const above = await page.evaluate(() => document.querySelector(".tip").getBoundingClientRect().bottom <= document.getElementById("rcQuery").getBoundingClientRect().top);
      assert.equal(above, true, "above the Find line");
      assert.equal(await inPhone(page), true, "inside the phone");
      await page.fill("#rcQuery", "ra");
      await until(async () => (await tipsOf(page)).length === 0, "typing ends the tag");
      assert.equal((await kept(page)).findItem.done, true);
    },
  },
  {
    name: "Money: a receipt that grows to six lines with the Find line already in view brings the tag (no scroll, no tab change)",
    async run({ page }) {
      const backend = await open(page, { seed: { ...SEED, expenses: SEED.expenses.slice(0, 3) }, nowMs: NOON12, tips: true, storage: { "mat.tips": JSON.stringify({ squares: { n: 1, done: true }, dayCount: { n: 1, done: true } }) } });
      await until(() => page.evaluate(() => document.querySelectorAll("#rc .rc-row").length > 0), "the receipt draws");
      assert.equal(await page.evaluate(() => document.querySelectorAll("#rc .rc-row").length < 6), true, "fewer than six lines");
      await page.evaluate(() => document.getElementById("rcFind").scrollIntoView({ block: "center" }));
      await wait(page, backend, 3000);
      assert.deepEqual(await tipsOf(page), [], "too few lines: no tag");
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.tips")) === null || (await kept(page)).findItem === undefined, true, "not counted");
      await page.evaluate(() => {
        for (const t of ["Onigiri", "Tea", "Taxi"]) globalThis.__matTest.store.addExpense({ day: "pre", title: t, amount: 450, currency: "JPY", paidBy: "Mika", split: ["Mika", "Aron", "Tess"], splitMode: "equal", splitVals: [], note: "", kind: "" });
      });
      await until(() => page.evaluate(() => document.querySelectorAll("#rc .rc-row").length >= 6), "six lines");
      await page.evaluate(() => document.getElementById("rcFind").scrollIntoView({ block: "center" }));
      await soon(page, backend, FIND_ITEM);
      assert.equal(await inPhone(page), true);
    },
  },
  {
    name: "Money: the Find line scrolled back up to the top of the screen: the tag flips under the line, inside the phone, and is counted once seen",
    async run({ page }) {
      const backend = await open(page, { seed: SEED, nowMs: NOON12, tips: true, storage: { "mat.tips": JSON.stringify({ squares: { n: 1, done: true }, dayCount: { n: 1, done: true } }) } });
      await until(() => page.evaluate(() => document.querySelectorAll("#rc .rc-row").length >= 6), "the receipt draws");
      await page.evaluate(() => {
        const f = document.getElementById("rcFind");
        const v = document.getElementById("vMoney");
        v.scrollTop += f.getBoundingClientRect().top - v.getBoundingClientRect().top - 4;
      });
      await soon(page, backend, FIND_ITEM);
      const under = await page.evaluate(() => document.querySelector(".tip").getBoundingClientRect().top >= document.getElementById("rcQuery").getBoundingClientRect().bottom);
      assert.equal(under, true, "under the line, since above it there is no room");
      assert.equal(await inPhone(page), true, "inside the phone");
      assert.deepEqual((await kept(page)).findItem, { n: 1, done: false });
    },
  },
  {
    name: "never over the gate, and never two at once",
    async run({ page }) {
      const backend = await open(page, { seed: WITH_PLAN, tab: "days", nowMs: DAY12, tips: true, key: null, me: null });
      await until(() => visible(page, "#gate"), "the gate shows");
      await advance(page, backend, 3000);
      assert.deepEqual(await tipsOf(page), []);
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.tips")), null, "nothing counted");
    },
  },
  {
    name: "never over Papers (You > Papers, before and over the Add form): the squares tag comes when it has closed",
    async run({ page }) {
      const backend = await days(page);
      await top(page);
      await page.dispatchEvent("#youBtn", "click");
      await until(() => visible(page, "#setPapers"), "You shows the Papers row");
      await page.click("#setPapers");
      await atRest(page, "#papers", { message: "Papers is open" });
      await none(page, backend, 4000);
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await none(page, backend, 4000);
      await page.click("#papersAdd");
      await atRest(page, "#paperSheet", { message: "the form is open" });
      await none(page, backend, 4000);
      await page.click("#ppDone");
      await atRest(page, "#paperSheet", { open: false });
      await page.click("#papersDone");
      await atRest(page, "#papers", { open: false });
      assert.equal(await kept(page), null, "no showing was used up");
      await tag(page, backend, SQUARES);
    },
  },
  {
    name: "a second tag waits: with the squares tag up, going offline brings no second one",
    async run({ page }) {
      const backend = await days(page);
      await tag(page, backend, SQUARES);
      await noSignal(page, backend);
      await advance(page, backend, 1000);
      assert.deepEqual(await tipsOf(page), [SQUARES], "one tag at a time");
      assert.equal((await kept(page)).nosignal, undefined, "the other is not counted");
    },
  },
  {
    name: "You > Show the tips again clears what was kept, and the tag comes again",
    async run({ page }) {
      const backend = await days(page, { storage: { "mat.tips": JSON.stringify({ squares: { n: 1, done: true }, dayCount: { n: 1, done: true }, findStop: { n: 2, done: false } }) } });
      await none(page, backend);
      await page.click("#youBtn");
      await atRest(page, "#you");
      assert.equal(await page.evaluate(() => document.querySelector("#setTips span").firstChild.textContent), "Show the tips again");
      assert.equal(await page.evaluate(() => document.getElementById("setTips").previousElementSibling.id), "setHowLines", "under How this works");
      await page.click("#setTips");
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.tips")), null);
      await page.click("#youDone");
      await atRest(page, "#you", { open: false });
      await page.reload();
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg").length === 11), "the tickets draw again");
      await tag(page, backend, SQUARES);
    },
  },
  {
    name: "320 px: the tag stays inside the phone and nothing scrolls sideways",
    viewport: { width: 320, height: 640 },
    async run({ page }) {
      const backend = await days(page);
      await tag(page, backend, SQUARES);
      const box = await page.evaluate(() => {
        const r = document.querySelector(".tip").getBoundingClientRect();
        const p = document.getElementById("phone").getBoundingClientRect();
        return { in: r.left >= p.left + 4 && r.right <= p.right - 4, side: document.scrollingElement.scrollWidth <= innerWidth };
      });
      assert.deepEqual(box, { in: true, side: true });
    },
  },
  {
    name: "keyboard: Tab reaches Got it, Escape from there ends the tag; no focus is taken; Escape elsewhere does not end it",
    async run({ page }) {
      const backend = await days(page);
      await tag(page, backend, SQUARES);
      assert.equal(await page.evaluate(() => !!document.activeElement.closest(".tip")), false, "no focus taken");
      await page.keyboard.press("Escape");
      assert.deepEqual(await tipsOf(page), [SQUARES], "Escape with the focus elsewhere leaves it");
      assert.equal((await kept(page)).squares.done, false);
      let reached = false;
      for (let i = 0; i < 6 && !reached; i++) {
        await page.keyboard.press("Shift+Tab");
        reached = await page.evaluate(() => !!document.activeElement.closest(".tip"));
      }
      assert.equal(reached, true, "Shift+Tab from the start of the page reaches Got it (the last thing in the phone)");
      await page.keyboard.press("Escape");
      await until(async () => (await tipsOf(page)).length === 0, "Escape from the tag closes it");
      assert.equal((await kept(page)).squares.done, true);
    },
  },
  {
    name: "the Escape that closes All days closes its tag but does not end it",
    async run({ page }) {
      const backend = await days(page, { storage: { "mat.tips": JSON.stringify({ squares: { n: 1, done: true }, dayCount: { n: 1, done: true } }) } });
      await page.click("#dayCount");
      await atRest(page, "#allDays");
      await advance(page, backend, 600);
      await until(async () => (await tipsOf(page)).includes(FIND_STOP), "the Find tag shows");
      await page.keyboard.press("Escape");
      await atRest(page, "#allDays", { open: false });
      await until(async () => (await tipsOf(page)).length === 0, "the tag goes with the sheet");
      assert.deepEqual((await kept(page)).findStop, { n: 1, done: false });
    },
  },
  {
    name: "the squares tag does not arrive mid-scroll: it waits until the page has been still",
    async run({ page }) {
      const backend = await days(page);
      await top(page);
      for (let i = 0; i < 6; i++) {
        await page.evaluate((y) => { document.getElementById("vDays").scrollTop = y; document.dispatchEvent(new Event("scroll")); }, i % 2);
        await advance(page, backend, 400);
      }
      assert.deepEqual(await tipsOf(page), [], "scrolling every 400 ms: nothing comes");
      await tag(page, backend, SQUARES);
    },
  },
];
