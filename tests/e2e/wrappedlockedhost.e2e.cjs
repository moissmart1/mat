// How long the optional section waits for the host of its locked files (js/wrappedkeep.js SILENT_MS): one that takes the
// question and sends nothing is given up after seconds, one that is only slow to begin is waited for. Made-up content
// (tests/fixtures/wrapped/), locked as the owner's tool does it and served from memory under a made-up path; the rest of
// what the host may do is in wrappedlocked.e2e.cjs.
//
// The page's clock is paused (helpers.cjs open): `soon` moves it on, and every time here is that clock's.

const assert = require("node:assert/strict");
const { WITH_PLAN, makeBackend, open, until } = require("./helpers.cjs");
const { desk, load, withClip } = require("../fixtures/wrapped/fixture.cjs");

const DEC21 = Date.parse("2037-12-21T10:00:00+09:00"); // the day after the last day
const BASE = "/paper-boat/";
const FILMS = () => load({ change: (s) => {
  s.piece = 540000; // a file is a quarter of it: every video is in more of them than its opening
  s.videoName = "Paper film";
  s.video.pad = 1500000;
  withClip({ pad: 900000, name: "Kite film", still: "red.jpg", viewer: true })(s);
} });

// A phone after the trip that has seen the section. silent: the host takes every question and never answers.
// late: each answer begins so many ms after its question. log: every address the host was asked.
async function phone(page, { silent = false, late = 0 }) {
  const be = makeBackend({ ...WITH_PLAN, wrapped: {} }, { now: DEC21 });
  const w = (be.wrapped = desk(be, FILMS(), { to: "all" }));
  const { files } = await w.lock({ base: BASE });
  const log = [];
  await page.route("**" + BASE + "*", async (route) => {
    const url = new URL(route.request().url());
    log.push(url.href);
    if (silent) return;
    await route.fulfill({ status: 200, contentType: "application/octet-stream", body: files.get(url.pathname.slice(BASE.length)) }).catch(() => {}); // the page has gone on
  });
  await page.addInitScript(([base, late]) => {
    globalThis.__first = null; // when the host was first asked
    const real = fetch.bind(globalThis);
    globalThis.fetch = (url, options) => {
      if (!String(url).includes(base)) return real(url, options);
      globalThis.__first ??= Date.now();
      if (!late) return real(url, options);
      // On the page's paused clock, so `soon` moves it, not real time.
      return new Promise((resolve, reject) => setTimeout(() => real(url, options).then(resolve, reject), late));
    };
  }, [BASE, late]);
  await open(page, { tab: "days", nowMs: DEC21, backend: be, own: "Mika", storage: { "mat.wrappedSeen": "1" } });
  await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.started === true), "the app has started");
  await page.evaluate(() => globalThis.__matTest.store.idle());
  await soon(page, () => { const b = document.getElementById("wrappedBtn"); return !b.hidden && b.getClientRects().length > 0; }, "the Wrapped key is in the bar");
  await page.click("#wrappedBtn");
  await soon(page, () => /Paper film/.test(document.querySelector('#vWrapped .ww-b[data-what="video"]')?.getAttribute("aria-label")), "its list is here");
  return { w, log };
}
const soon = (page, check, message) => until(async () => {
  await page.clock.runFor(100);
  return page.evaluate(check);
}, message, 15000);
// Taps a video, and it plays. -> when it opened, in ms after the host was first asked.
async function watch(page, what) {
  await page.click('#vWrapped .ww-b[data-what="' + what + '"]');
  await soon(page, () => !document.getElementById("wrapped").hidden, what + " opens");
  const after = await page.evaluate(() => Date.now() - globalThis.__first);
  await until(async () => {
    await page.clock.runFor(40);
    return page.evaluate(() => { const v = document.querySelector("#wrapFrame video"); return !!v && !v.paused && !v.muted && v.currentTime > 0.2; });
  }, what + " plays, with sound", 12000);
  return after;
}
const out = async (page) => {
  await page.keyboard.press("Escape");
  await until(() => page.evaluate(() => document.getElementById("wrapped").hidden), "it closes");
};

module.exports = [
  {
    name: "the host takes the question and never answers: the first video plays from the Sheets within 8 s, no file is asked for twice, and after three files at most the host is left alone",
    async run({ page }) {
      const { w, log } = await phone(page, { silent: true });
      const after = await watch(page, "video");
      assert.ok(after <= 8000, "it opened " + after + " ms after the host was first asked");
      assert.ok(w.asked("wrappedPieces") > 0, "from the Sheets");
      await out(page);
      await watch(page, "c02");
      await out(page);
      await soon(page, () => ["whole", "video", "c02"].every((what) => { const s = globalThis.__matTest.wrappedWay.standing(what); return s.ready && s.have === s.pieces; }), "all of it is here");
      // The first two together, and one more as the first of them is given up.
      assert.ok(log.length <= 3, log.length + " files were asked for");
      assert.equal(new Set(log).size, log.length, "none of them twice");
    },
  },
  {
    name: "a host whose answers begin after 1.5 s: every file comes from it, and nothing is asked of the Sheets",
    async run({ page }) {
      const { w, log } = await phone(page, { late: 1500 });
      const after = await watch(page, "video");
      assert.ok(after >= 1500, "it was waited for: " + after + " ms");
      await out(page);
      await soon(page, () => ["whole", "video", "c02"].every((what) => { const s = globalThis.__matTest.wrappedWay.standing(what); return s.ready && s.have === s.pieces; }), "all of it is here");
      assert.deepEqual([w.asked("wrappedPieces"), new Set(log).size === log.length], [0, true]);
    },
  },
];
