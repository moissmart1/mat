// The paper tags (#97, look B): each beside its thing the first time that thing comes up.

const assert = require("node:assert/strict");
const { SEED, WITH_PLAN, NOON12, makeBackend, open, advance, until, atRest, visible } = require("./helpers.cjs");

const DAY12 = Date.parse("2026-12-12T13:20:00+09:00");
const SQUARES = "Tap a square to jump to that day.";
const NOSIGNAL = "No signal is fine. Everything is on this phone, and what you add is sent when it’s back.";
const FIND_STOP = "Type part of a name or place to find a stop on any day.";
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
const none = async (page, backend, ms = 2500) => {
  await wait(page, backend, ms);
  assert.deepEqual(await tipsOf(page), [], "no tag");
};
// Offline with the shell kept and no picture missing: the green line.
async function noSignal(page, backend) {
  backend.failWith = "network";
  await page.evaluate(() => globalThis.__matTest.store.checkRev().catch(() => {}));
  await until(() => page.evaluate(() => globalThis.__matTest.store.state.online === false), "the phone knows it has no signal");
}

module.exports = [
  {
    name: "a new phone: no how-this-works sheet, then the squares tag beside the squares, Got it ends it for good",
    async run({ page }) {
      const backend = await days(page, { me: null, how: null, key: null, hash: "#k=test-key" });
      await until(() => visible(page, "#first"), "#first shows");
      await page.click('#first [data-me="Ajen"]');
      await until(() => page.evaluate(() => localStorage.getItem("mat.me") === "Ajen"), "mat.me stored");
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
      assert.deepEqual(await kept(page), { squares: { n: 1, done: true } });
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
      const backend = await days(page, { storage: { "mat.tips": JSON.stringify({ squares: { n: 1, done: true } }) } });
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
      const backend = await days(page, { storage: { "mat.tips": JSON.stringify({ squares: { n: 1, done: true } }) } });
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
      const backend = await days(page, { shell: false, storage: { "mat.tips": JSON.stringify({ squares: { n: 1, done: true } }) } });
      await noSignal(page, backend);
      await none(page, backend);
      assert.equal(await page.evaluate(() => /everything is on this phone/.test(document.getElementById("net").textContent)), false);
    },
  },
  {
    name: "Money: the Find tag shows above the Find line once it has scrolled into view, typing ends it",
    async run({ page }) {
      const backend = await open(page, { seed: SEED, nowMs: NOON12, tips: true, storage: { "mat.tips": JSON.stringify({ squares: { n: 1, done: true } }) } });
      await until(() => page.evaluate(() => document.querySelectorAll("#rc .rc-row").length >= 6), "the receipt draws");
      await advance(page, backend, 2000);
      await page.evaluate(() => document.getElementById("rcFind").scrollIntoView({ block: "center" }));
      await until(async () => (await tipsOf(page)).includes(FIND_ITEM), "the tag shows: " + JSON.stringify(await tipsOf(page)));
      const above = await page.evaluate(() => document.querySelector(".tip").getBoundingClientRect().bottom <= document.getElementById("rcQuery").getBoundingClientRect().top);
      assert.equal(above, true, "above the Find line");
      await page.fill("#rcQuery", "ra");
      await until(async () => (await tipsOf(page)).length === 0, "typing ends the tag");
      assert.equal((await kept(page)).findItem.done, true);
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
      const backend = await days(page, { storage: { "mat.tips": JSON.stringify({ squares: { n: 1, done: true }, findStop: { n: 2, done: false } }) } });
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
    name: "keyboard: Got it is reachable by Tab and Escape ends the tag; no focus is taken",
    async run({ page }) {
      const backend = await days(page);
      await tag(page, backend, SQUARES);
      assert.equal(await page.evaluate(() => !!document.activeElement.closest(".tip")), false, "no focus taken");
      assert.equal(await page.evaluate(() => document.querySelector(".tip button").tabIndex >= 0), true);
      await page.keyboard.press("Escape");
      await until(async () => (await tipsOf(page)).length === 0, "Escape closes it");
      assert.equal((await kept(page)).squares.done, true);
    },
  },
];
