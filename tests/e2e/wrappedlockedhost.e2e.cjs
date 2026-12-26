// How long the optional section waits for the host of its locked files (js/wrappedkeep.js SILENT_MS): one that takes the
// question and sends nothing is given up after seconds, one that is only slow to begin is waited for. Made-up content
// (tests/fixtures/wrapped/), locked as the owner's tool does it and served from memory under a made-up path; the rest of
// what the host may do is in wrappedlocked.e2e.cjs.
//
// The page's clock is paused (helpers.cjs open): `soon` moves it on, and every time here is that clock's.

const assert = require("node:assert/strict");
const { WITH_PLAN, makeBackend, open, until } = require("./helpers.cjs");
const { desk, load, withClip, withExtra } = require("../fixtures/wrapped/fixture.cjs");

const DEC21 = Date.parse("2037-12-21T10:00:00+09:00"); // the day after the last day
const BASE = "/paper-boat/";
const FILMS = () => load({ change: (s) => {
  s.piece = 540000; // a file is a quarter of it: every video is in more of them than its opening
  s.videoName = "Paper film";
  s.video.pad = 1500000;
  withClip({ pad: 900000, name: "Kite film", still: "red.jpg", viewer: true })(s);
  withExtra({ pad: 900000 })(s);
} });

// A phone after the trip that has seen the section. silent: the host takes every question and never answers.
// and host.silent turns that on later. late: each answer begins so many ms after its question. log: every address the host was asked.
async function phone(page, { silent = false, late = 0 }) {
  const be = makeBackend({ ...WITH_PLAN, wrapped: {} }, { now: DEC21 });
  const w = (be.wrapped = desk(be, FILMS(), { to: "all" }));
  const { keys, files } = await w.lock({ base: BASE });
  const log = [];
  const host = { silent, keys, files };
  await page.route("**" + BASE + "*", async (route) => {
    const url = new URL(route.request().url());
    log.push(url.href);
    if (host.silent) return;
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
  await toPage(page);
  return { w, log, host };
}
async function toPage(page) {
  await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.started === true), "the app has started");
  await page.evaluate(() => globalThis.__matTest.store.idle());
  await soon(page, () => { const b = document.getElementById("wrappedBtn"); return !b.hidden && b.getClientRects().length > 0; }, "the Wrapped key is in the bar");
  await page.click("#wrappedBtn");
  await soon(page, () => /Paper film/.test(document.querySelector('#vWrapped .ww-b[data-what="video"]')?.getAttribute("aria-label")), "its list is here");
}
const soon = (page, check, message, arg) => until(async () => {
  await page.clock.runFor(100);
  return page.evaluate(check, arg);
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
  {
    name: "the host goes silent and is left alone in the middle of a visit: a video kept on the phone still plays from it, and none of its pieces is asked of the Sheets",
    keeps: true,
    async run({ page }) {
      const { w, log, host } = await phone(page, {});
      await page.evaluate(() => globalThis.__matTest.wrappedWay.fetch("extra"));
      const stored = () => page.evaluate(async () => {
        let n = 0;
        for (const name of await caches.keys()) if (name.startsWith("mat-wl-")) n += (await (await caches.open(name)).keys()).length;
        return n;
      });
      await until(async () => { await page.clock.runFor(100); return (await stored()) === host.files.size; }, "every file is on the phone", 15000);
      // One video's files are lost, so that the next visit asks the host for something.
      const { pack } = w.live;
      const { clip } = pack.cards.find((c) => c.clip);
      const { baseKeys, chunkName } = await import("../../js/wrappedlock.js");
      const { a } = await baseKeys({ a: new Uint8Array(host.keys.a), p: null });
      const lost = await Promise.all(Array.from({ length: Math.ceil(clip.bytes / (pack.piece / 4)) }, (_, n) => chunkName(a, pack.v, clip.id, n)));
      assert.equal(await page.evaluate(async (lost) => {
        let n = 0;
        for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) if (lost.some((x) => r.url.endsWith(x)) && (await (await caches.open(name)).delete(r))) n++;
        return n;
      }, lost), lost.length);
      host.silent = true;
      const asked = log.length;
      await page.reload();
      await toPage(page);
      await soon(page, () => { const s = globalThis.__matTest.wrappedWay.standing("c02"); return s.ready && s.have === s.pieces; }, "the lost one is here, from the Sheets");
      const files = log.length - asked;
      assert.ok(files >= 2 && files <= 3, files + " files were asked for");
      assert.equal(await page.evaluate(() => { const s = globalThis.__matTest.wrappedWay.standing("extra"); return s.have < s.pieces; }), true, "its rest is still to come");
      await watch(page, "extra");
      await soon(page, () => { const s = globalThis.__matTest.wrappedWay.standing("extra"); return s.have === s.pieces; }, "all of it is here");
      await out(page);
      await watch(page, "video");
      const wants = new Set(w.log.flatMap((r) => r.args.want || []).map(([id]) => id));
      assert.deepEqual([[...wants], log.length - asked], [[clip.id], files], "only the lost one, and the host no more");
    },
  },
];
