// The cards of the optional section on the beat of its music (js/views/wrapped.js): the change of card, the run of
// pictures before the first, and when a card's words may come (--t0, --gap). Invented cards
// (tests/fixtures/wrapped/play.cjs), a beat of 600 ms, so a sixteenth of 150.
//
// The browser's Web Audio is a stand-in on the page's own clock, which is paused (helpers.cjs watchMusic).

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { until, watchMusic, musicOf } = require("./helpers.cjs");
const { load } = require("../fixtures/wrapped/fixture.cjs");
const { withPlay, withMusic, both } = require("../fixtures/wrapped/play.cjs");
const { LONG, phone, titled, onCard, toCards, pass, soon, cards, is, place, go, press, tap } = require("./wrappedkit.cjs");

const RUN = ["red", "green", "blue", "ochre", "violet", "grey"];
const song = (opts) => load({ change: both(withPlay(), withMusic(opts)) });
const nameOf = new Map(RUN.map((name) => [createHash("sha256").update(fs.readFileSync(path.join(__dirname, "../fixtures/wrapped", name + ".jpg"))).digest("hex").slice(0, 32), name]));
// Before the app: what each address of the page's own making stands for (picture).
const watching = async (page) => {
  await watchMusic(page);
  await page.addInitScript(() => {
    const real = URL.createObjectURL;
    globalThis.__blobs = new Map();
    URL.createObjectURL = (blob) => {
      const url = real.call(URL, blob);
      globalThis.__blobs.set(url, blob);
      return url;
    };
  });
};
const now = (page) => page.evaluate(() => performance.now());
// When the music began, on the page's clock: it sounds, so where it is says so.
async function began(page) {
  const s = await until(async () => { await pass(page, 10); return (await musicOf(page)).filter((x) => x.what === "start").at(-1); }, "it sounds", LONG);
  return s.at - (s.from - 0.3) * 1000;
}
const picture = async (page) => { // of the run, or "": told by its bytes
  const id = await cards(page, async (root) => {
    const b = root.querySelector(".burst");
    if (b.style.display !== "block") return "";
    const bytes = await globalThis.__blobs.get(b.src).arrayBuffer(); // the page may not fetch it (its policy)
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].slice(0, 16).map((x) => x.toString(16).padStart(2, "0")).join("");
  });
  return id && nameOf.get(id);
};
const ready = (page) => soon(page, () => globalThis.__matTest.wrapped.sound() !== null, "the music's own file and the cards are ready");
// What shows, every 50 ms for so long: [ms since `from`, a picture of the run or the card on], when it changes.
async function watch(page, from, ms) {
  const seen = [];
  for (let at = 0; ; at += 50) {
    const what = (await picture(page)) || (await is(page)).name || "";
    if (!seen.length || seen.at(-1)[1] !== what) seen.push([Math.round((await now(page)) - from), what]);
    if (at >= ms) return seen;
    await pass(page, 50);
  }
}
const close = (a, b) => assert.ok(Math.abs(a - b) <= 2, a + ", not " + b);

module.exports = [
  {
    name: "a tap: the change waits for the next sixteenth at least 50 ms away, the old card there until then",
    async run({ page }) {
      await watching(page);
      await toCards(page, { fixture: song() });
      const zero = await began(page);
      let card = "opener";
      for (const [into, next] of [[20, "glide"], [120, "strip-card"]]) {
        if ((await is(page)).name === "glide") await go(page, 1, 1);
        while (Math.round((await now(page)) - zero) % 150 !== into) await pass(page, 1);
        const at = (await now(page)) - zero;
        const wait = Math.ceil((at + 50) / 150) * 150 - at;
        assert.ok(wait >= 49 && wait < 201);
        card = (await is(page)).name;
        await tap(page);
        await pass(page, 49);
        assert.equal((await is(page)).name, card, "49 ms on");
        await pass(page, Math.floor(wait) - 51);
        assert.equal((await is(page)).name, card, "just before");
        await pass(page, 4);
        assert.equal((await is(page)).name, next, "then");
      }
    },
  },
  {
    name: "muted there is no beat: 90 ms, and the words by themselves",
    async run({ page }) {
      await watching(page);
      await toCards(page, { fixture: song() });
      await began(page);
      await press(page, ".snd");
      await tap(page);
      await pass(page, 89);
      assert.equal(await place(page), "opener 0");
      await pass(page, 1);
      const s = await is(page);
      assert.deepEqual([s.name, s.t0, s.gap], ["glide", "300ms", "340ms"]);
      await pass(page, 300 + 3 * 340 + 699);
      assert.equal((await is(page)).t0, "300ms");
      await pass(page, 1);
      assert.deepEqual([(await is(page)).t0, (await is(page)).gap], ["", ""]);
    },
  },
  {
    name: "a second tap, or one back, during the wait: the change there and then, and to no other card",
    async run({ page }) {
      await watching(page);
      await toCards(page, { fixture: song() });
      await began(page);
      await tap(page);
      await tap(page);
      assert.equal(await place(page), "glide 0");
      await pass(page, 1000);
      assert.equal(await place(page), "glide 0");
      await go(page, 0);
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowLeft");
      assert.equal(await place(page), "glide 0");
      await pass(page, 1000);
      assert.equal(await place(page), "glide 0");
    },
  },
  {
    name: "a card's words: from the next half beat at least 140 ms away, half a beat apart; no more of it once they are there",
    async run({ page }) {
      await watching(page);
      await toCards(page, { fixture: song() });
      const zero = await began(page);
      await tap(page);
      await tap(page); // at once
      const at = (await now(page)) - zero;
      const { t0, gap } = await is(page);
      close(parseFloat(t0), Math.ceil((at + 140) / 300) * 300 - at);
      assert.equal(parseFloat(gap), 300);
      await pass(page, Math.floor(parseFloat(t0)) + 3 * 300 + 698);
      assert.equal((await is(page)).t0, t0);
      await pass(page, 4);
      assert.deepEqual([(await is(page)).t0, (await is(page)).gap], ["", ""]);
    },
  },
  {
    name: "Skip: the page opens onto the first picture during the first beat; the first four stand a beat, the rest half, and the card is there on the next whole one",
    async run({ page }) {
      await watching(page);
      await phone(page, { fixture: song({ run: RUN }) });
      await titled(page);
      await ready(page);
      const poster = await page.evaluate(() => document.querySelector("#wrapFrame img").src);
      const from = await now(page);
      await page.click("#wrapSkip");
      const open = await page.evaluate(() => ({ still: document.querySelector("#wrapFrame img").src, opening: document.getElementById("wrapPaper").classList.contains("is-opening"), box: document.getElementById("wrapBox").hidden, silent: document.querySelector("#wrapFrame video").paused }));
      assert.deepEqual([open.still === poster, open.opening, open.box, open.silent], [false, true, true, true]);
      await pass(page, 579);
      assert.equal(await page.evaluate(() => document.getElementById("wrapBox").hidden), true);
      await pass(page, 1);
      await onCardsOrRun(page);
      const first = await now(page);
      assert.ok(first - from < 600, "within the first beat: " + (first - from));
      await pass(page, 600 - (first - from));
      const seen = await watch(page, from, 3200);
      assert.deepEqual(seen.map(([, what]) => what), [...RUN, "opener"]);
      seen.slice(1).forEach(([at], i) => close(at, [1200, 1800, 2400, 3000, 3300, 3600][i]));
      assert.equal((await musicOf(page)).filter((x) => x.what === "start").length, 1, "begun once");
      assert.equal(await page.evaluate(() => document.querySelector("#wrapFrame img").src), poster, "the page has its own still back");
    },
  },
  {
    name: "after the run a card's words come a beat apart",
    async run({ page }) {
      await watching(page);
      await phone(page, { fixture: song({ run: RUN }) });
      await titled(page);
      await ready(page);
      const from = await now(page);
      await page.click("#wrapSkip");
      await onCard(page, "opener");
      const at = (await now(page)) - from;
      const { t0, gap } = await is(page);
      close(at - (at % 100), 3600);
      close(parseFloat(t0), 600);
      assert.equal(parseFloat(gap), 600);
      await pass(page, 600 + 3 * 600 + 700);
      assert.equal((await is(page)).t0, "");
    },
  },
  {
    name: "with no page to open through (from the video) the first picture stands through the first beat too; a tap during the run ends it at once, on the first card",
    async run({ page }) {
      await watching(page);
      await toCards(page, { fixture: song({ run: RUN }) });
      const skip = async () => {
        await go(page, 8);
        await press(page, ".card.on [data-act=again]");
        await soon(page, () => document.querySelector("#wrapTake").dataset.mode === "play", "the video");
        const from = await now(page);
        await page.evaluate(() => [...document.querySelectorAll("#wrapBar button")].find((b) => b.textContent === "Skip").click());
        await until(() => picture(page), "the run begins", LONG);
        return from;
      };
      const seen = await watch(page, await skip(), 3700);
      assert.deepEqual(seen.map(([, what]) => what), [...RUN, "opener"]);
      seen.forEach(([at], i) => close(at, [0, 1200, 1800, 2400, 3000, 3300, 3600][i]));
      await skip();
      await pass(page, 1500);
      assert.equal(await picture(page), "green");
      await page.mouse.click(330, 500);
      assert.deepEqual([await picture(page), await place(page)], ["", "opener 0"]);
      await pass(page, 5000);
      assert.equal(await place(page), "opener 0");
    },
  },
  {
    name: "back: at once, and nothing timed",
    async run({ page }) {
      await watching(page);
      await toCards(page, { fixture: song() });
      await began(page);
      await go(page, 2);
      await tap(page, "left");
      const s = await is(page);
      assert.deepEqual([s.name, s.t0, s.gap], ["glide", "", ""]);
      // Beside it, on the same card: forward is not at once.
      await go(page, 2);
      await tap(page);
      assert.equal((await is(page)).name, "strip-card");
      await pass(page, 250);
      assert.equal((await is(page)).name, "days-card");
    },
  },
  {
    name: "less motion: no run, no wait, nothing timed; the music sounds",
    async run({ page }) {
      await watching(page);
      await phone(page, { fixture: song({ run: RUN }), calm: true });
      await titled(page);
      await ready(page);
      await page.click("#wrapSkip");
      await until(async () => (await is(page)).name === "opener", "the first card", LONG); // and no time has passed
      assert.equal(await picture(page), "");
      await tap(page);
      assert.deepEqual([(await is(page)).name, (await is(page)).t0, (await is(page)).gap], ["glide", "", ""]);
      await began(page);
    },
  },
];

async function onCardsOrRun(page) {
  await until(() => page.evaluate(() => { const b = document.getElementById("wrapBox"); return !!b && !b.hidden; }), "the cards' place shows", LONG);
}
