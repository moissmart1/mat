// The optional section's page before the backend has answered: from the locked files on the phone and what the phone keeps
// to open them (js/wrappedvault.js), and what each answer then does to that. Made-up content (tests/fixtures/wrapped/).
//
// A start's load waits until the case lets it go (restart). The page's clock is paused: `soon` moves it on. MAT_SLOW=1
// slows a run on purpose (wrappedkit.cjs).

const assert = require("node:assert/strict");
const { ORIGIN, WITH_PLAN, atRest, makeBackend, ownKey, refusedAMinuteAgo, until, viewerKey } = require("./helpers.cjs");
const { slowed } = require("./wrappedkit.cjs");
const { BASE, DEC21, FILMS, LONG, areHere, atEase, cachesLeft, getAll, kept, marksOf, namesOf, opened, out, phone: lockedPhone, soon, started, stored, toPage, vaultLeft, watch, way } = require("./wrappedlockedkit.cjs");
const { desk, load } = require("../fixtures/wrapped/fixture.cjs");

const HOUR = 3600000;
const KEPT = ["1", true];
const GONE = [null, false];

// A phone after the trip, as in wrappedlockedkit. Its backend: hold(): from here on a load waits, until the function it gives is
// called; cut: true, no answer at all.
async function phone(page, { to = "all", backend = null, ...opts } = {}) {
  const be = backend || makeBackend({ ...WITH_PLAN, wrapped: {} }, { now: DEC21 });
  const w = be.wrapped || (be.wrapped = desk(be, FILMS(), { to }));
  if (!be.hold) {
    const { handle } = be;
    let wait = null;
    be.hold = () => {
      let go;
      wait = new Promise((done) => (go = done));
      return () => { wait = null; go(); };
    };
    be.handle = async (body) => {
      if (body.action === "load" && wait) await wait;
      if (be.cut) throw new Error("no signal");
      return handle(body);
    };
  }
  await slowed(page, w);
  return lockedPhone(page, { ...opts, backend: be, gate: w.gate, to });
}
const isKept = (page, message = "what opens it is kept") => until(async () => { await page.clock.runFor(100); return JSON.stringify(await vaultLeft(page)) === JSON.stringify(KEPT); }, message, LONG);
const isGone = (page, message = "what opened it is gone") => until(async () => { await page.clock.runFor(100); return JSON.stringify(await vaultLeft(page)) === JSON.stringify(GONE); }, message, LONG);
// What was asked for of the files that are up now is on the phone, and nothing more is asked. Before a page is left, as atEase
// says, which counts from the first file ever asked for.
const atEaseNow = (page, host) => until(async () => {
  const ask = () => new Set(host.log.map((url) => url.slice(-32)).filter((name) => host.files.has(name))).size;
  const was = [ask(), host.log.length];
  await page.clock.runFor(1000);
  return (await kept(page))[0] === was[0] && ask() === was[0] && host.log.length === was[1];
}, "all that was asked for is on the phone", LONG);
// The first visit: all of it fetched, and kept.
async function visited(page, opts) {
  const got = await phone(page, opts);
  await getAll(page, got.host);
  await isKept(page);
  await atEase(page, got.host);
  return got;
}
const isUp = (page) => until(() => page.evaluate(() => !!globalThis.__matTest && globalThis.__matTest.store.state.status !== "boot"), "the app is up", LONG);
// Another start, its load held. -> what lets the load go, and waits until the app has done with it.
async function restart(page, backend, go = () => page.reload()) {
  const free = backend.hold();
  await go();
  await isUp(page);
  return async () => {
    free();
    await started(page);
  };
}
const filled = (page, name = "Paper film") => soon(page, (name) => {
  const b = document.querySelector('#vWrapped .ww-b[data-what="video"]');
  return !!b && b.getAttribute("aria-label").includes(name) && [...document.querySelectorAll("#vWrapped img")].some((n) => n.naturalWidth > 0);
}, "its page is filled", name);
const waits = (page) => soon(page, () => /Getting ready/.test(document.querySelector("#vWrapped .ww-when [role=status]")?.textContent), "it is waiting for the answer");
const firstCard = async (page) => {
  await soon(page, () => ["cards", "video"].every((what) => globalThis.__matTest.wrappedWay.standing(what).ready), "the cards may open");
  await page.click(way("whole"));
  await opened(page);
  await soon(page, () => !!globalThis.__matTest.wrapped.state(), "the first card");
};
const nowhere = (page) => page.evaluate(() => {
  const at = document.getElementById("vWrapped");
  return { page: at.classList.contains("is-active"), drawn: at.querySelectorAll(".ww-b").length, slip: document.getElementById("wrappedSlip").hidden, open: !document.getElementById("wrapped").hidden };
});
const isOff = (page) => soon(page, () => document.getElementById("wrappedBtn").hidden && !document.getElementById("vWrapped").classList.contains("is-active"), "its key and its page are gone");
const OTHER = () => {
  const { pack } = FILMS();
  const next = load({ change: (s) => {
    s.piece = pack.piece;
    s.videoName = "Second film";
    s.videoStill = { file: "red.jpg", focus: "50% 14%" };
    s.video.pad = 1500000;
  } });
  assert.notEqual(next.pack.v, pack.v);
  return next;
};
// Another pack up and locked; the host has its files alone.
async function another({ w, host }) {
  await w.publish(OTHER());
  host.files = (await w.lock({ base: BASE })).files;
}
async function lockedAnew({ w, host }) {
  await w.turn("off");
  const { files, keys } = await w.lock({ base: BASE });
  Object.assign(host, { files, keys });
}
// A link turned off or on by the owner, as in Settings.
async function turnLink(be, name, on) {
  const ask = async (action, args) => {
    const r = await be.fake({ key: ownKey(be, "Mika"), action, args });
    assert.equal(r.ok, true, r.message);
    return r.data.links;
  };
  const { kind, mark } = (await ask("wrappedLinks", {})).find((l) => l.name === name);
  await ask("wrappedLink", { kind, name, mark, on });
}
const forget = (page, urls) => page.evaluate(async (names) => {
  let n = 0;
  for (const name of await caches.keys()) {
    if (!name.startsWith("mat-wl-")) continue;
    const cache = await caches.open(name);
    for (const r of await cache.keys()) if (names.includes(r.url.slice(-32)) && (await cache.delete(r))) n++;
  }
  return n;
}, urls);
const allNames = async ({ w, host }, { id, bytes }) => {
  const nameOf = await namesOf(host, w);
  return Promise.all(Array.from({ length: Math.ceil(bytes / (w.live.pack.piece / 4)) }, (_, n) => nameOf(id, n)));
};

module.exports = [
  {
    name: "a second start with its load held: the key, the page, the first card and the video, with nothing asked of anybody; then one question, and the page is the very same",
    keeps: true,
    async run({ page }) {
      // How long it takes, by the real clock: from the database's opening until the kept files are known.
      await page.addInitScript(() => {
        const now = performance.now.bind(performance);
        const took = (globalThis.__took = {});
        const { open } = IDBFactory.prototype;
        IDBFactory.prototype.open = function (name, ...a) { if (name === "mat-wv" && !took.from) took.from = now(); return open.call(this, name, ...a); };
        const { keys } = Cache.prototype;
        Cache.prototype.keys = async function (...a) { const all = await keys.apply(this, a); if (!took.to) Object.assign(took, { to: now(), files: all.length }); return all; };
      });
      const { backend, w, host } = await visited(page);
      const [files, asked] = [host.log.length, w.asked()];
      const go = await restart(page, backend);
      await toPage(page);
      await filled(page);
      await firstCard(page);
      await out(page);
      await page.evaluate(() => (globalThis.__waited = false)); // the cards are drawn at the tap, always, and say so
      await watch(page, "video");
      await out(page);
      assert.deepEqual([w.asked(), host.log.length, await page.evaluate(() => globalThis.__waited)], [asked, files, false]);
      const took = await page.evaluate(() => globalThis.__took);
      console.log("      (" + took.files + " files: " + Math.round(took.to - took.from) + " ms)");
      await page.evaluate(() => (globalThis.__node = document.querySelector('#vWrapped .ww-b[data-what="video"]')));
      await go();
      await until(() => w.asked() === asked + 1, "one question");
      await page.clock.runFor(3000);
      const { action, args } = w.log.at(-1);
      assert.deepEqual([w.asked(), action, args, host.log.length], [asked + 1, "wrapped", { v: w.live.pack.v, lock: true }, files]);
      assert.equal(await page.evaluate(() => globalThis.__node.isConnected && globalThis.__node === document.querySelector('#vWrapped .ww-b[data-what="video"]')), true, "the same node");
      assert.deepEqual(await vaultLeft(page), KEPT);
      assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => /wrapped/i.test(k)).sort().map((k) => k + "=" + localStorage.getItem(k))), ["mat.wrappedHost=1", "mat.wrappedSeen=1", "mat.wrappedTab=1", "mat.wrappedTabSeen=1", "mat.wrappedVault=1"]);
    },
  },
  {
    name: "one video's files are not on the phone: the page and the cards at once, and that video from the host, all with the load held",
    keeps: true,
    async run({ page }) {
      const got = await visited(page);
      const { backend, w, host } = got;
      const names = await allNames(got, w.live.pack.cards.find((c) => c.clip).clip);
      assert.equal(await forget(page, names), names.length);
      const [files, asked] = [host.log.length, w.asked()];
      await restart(page, backend);
      await toPage(page);
      await filled(page);
      await firstCard(page);
      await out(page);
      await soon(page, () => globalThis.__matTest.wrappedWay.standing("c02").ready, "it can play");
      await watch(page, "c02");
      const since = host.log.slice(files).map((url) => url.slice(-32));
      assert.ok(since.length > 0 && since.every((name) => names.includes(name)), "only what is missing");
      assert.equal(w.asked(), asked);
    },
  },
  ...[
    ["the switch is off", "Mika", async ({ w }) => { w.to = "off"; }],
    ["its link was turned off", "Aron", async ({ backend }) => turnLink(backend, "Aron", false)],
    ["its key is refused", "Aron", async ({ backend, page }) => { await refusedAMinuteAgo(page); backend.fake.world.cancelLinkForPerson2(); }],
  ].map(([how, own, does]) => ({
    name: "the answer says none, " + how + ": the page was up until then; after it nothing of it is on the phone",
    keeps: true,
    async run({ page }) {
      const be = makeBackend({ ...WITH_PLAN, wrapped: {} }, { now: DEC21 });
      const byLink = how.includes("turned off");
      be.wrapped = desk(be, null, { to: byLink ? "owner" : "all" });
      await be.wrapped.publish(FILMS());
      if (byLink) {
        ownKey(be, own);
        await turnLink(be, own, true);
      }
      const got = await visited(page, { backend: be, own });
      const go = await restart(page, got.backend);
      await toPage(page);
      await filled(page);
      await does({ ...got, page });
      await go();
      if (how.includes("refused")) await until(() => page.evaluate(() => !document.getElementById("gate").hidden), "the trip is off this phone", LONG);
      else {
        await isOff(page);
        assert.equal(await page.evaluate(() => document.getElementById("ticketsBtn").hidden), false, "Tickets is back");
      }
      await isGone(page);
      await until(async () => { await page.clock.runFor(100); return (await cachesLeft(page)).length === 0; }, "no file of it is left", LONG);
      assert.deepEqual([(await nowhere(page)).drawn, (await nowhere(page)).open], [0, false]);
    },
  })),
  {
    name: "the key is refused once and the app closed within the minute that the refusal is doubted: with no signal then nothing of it opens, and what opened it is gone",
    keeps: true,
    async run({ page }) {
      const { backend } = await visited(page, { own: "Aron" });
      const go = await restart(page, backend);
      await toPage(page);
      await filled(page);
      backend.fake.world.cancelLinkForPerson2();
      await go();
      await isGone(page);
      assert.equal(await page.evaluate(() => globalThis.__matTest.store.state.status), "ready", "it is only doubted");
      backend.cut = true;
      await page.reload();
      await started(page);
      await toPage(page);
      await page.clock.runFor(3000);
      assert.deepEqual([(await nowhere(page)).drawn, await vaultLeft(page)], [0, GONE]);
    },
  },
  {
    name: "the answer brings another version: it is on the page, the old files are gone, and the next start opens with it",
    keeps: true,
    async run({ page }) {
      const got = await visited(page);
      const { backend, w, host } = got;
      const go = await restart(page, backend);
      await toPage(page);
      await filled(page);
      await another(got);
      await go();
      await filled(page, "Second film");
      await areHere(page, ["video"], "its video is here");
      await isKept(page);
      // Of what both have nothing is fetched again: that is in memory, and comes from the host at the next start.
      await until(async () => { await page.clock.runFor(100); return (await cachesLeft(page)).join() === "mat-wl-" + w.live.pack.v && (await kept(page))[0] > 0; }, "its files alone are kept", LONG);
      await atEaseNow(page, host);
      const asked = w.asked();
      await restart(page, backend);
      await toPage(page);
      await filled(page, "Second film");
      assert.equal(w.asked(), asked);
    },
  },
  {
    name: "the same version locked anew, with files missing on the phone and the old ones gone from the host: after the answer all of it comes from the host again, and the next start opens with the new keys",
    keeps: true,
    async run({ page }) {
      const got = await visited(page);
      const { backend, w, host } = got;
      const { extra, cards } = w.live.pack;
      await forget(page, [...(await allNames(got, extra)), ...(await allNames(got, cards.find((c) => c.clip).clip))]);
      const go = await restart(page, backend);
      await lockedAnew(got);
      const from = host.log.length;
      await toPage(page);
      await filled(page);
      await soon(page, () => ["cards", "video"].every((what) => globalThis.__matTest.wrappedWay.standing(what).ready), "what is kept can be opened");
      await until(async () => { await page.clock.runFor(100); return host.log.length >= from + 3; }, "the host is asked for what is missing, and has it no more", LONG);
      const news = () => host.log.filter((url) => host.files.has(url.slice(-32))).length;
      assert.equal(news(), 0);
      await go();
      await isKept(page);
      await areHere(page, ["video", "c02"], "all of it is here");
      await until(async () => { await page.clock.runFor(100); return news() > 0 && (await kept(page))[0] === news(); }, "from the host", LONG);
      await until(async () => { await page.clock.runFor(1000); return news() >= host.files.size - (await allNames(got, extra)).length; }, "every file but the extra one's", LONG);
      await atEaseNow(page, host);
      const asked = w.asked();
      await restart(page, backend);
      await toPage(page);
      await filled(page);
      await firstCard(page);
      assert.equal(w.asked(), asked);
    },
  },
  {
    name: "the lock was turned off: after the answer no flag, nothing that opens files and no file, and the page fills from the backend",
    keeps: true,
    async run({ page }) {
      const { backend, w } = await visited(page);
      const go = await restart(page, backend);
      await toPage(page);
      await filled(page);
      await w.turn("off");
      await go();
      await until(async () => { await page.clock.runFor(100); return w.asked("wrappedPieces") > 0 && (await cachesLeft(page)).length === 0; }, "from the backend", LONG);
      await filled(page);
      await soon(page, () => globalThis.__matTest.wrappedWay.standing("cards").ready, "its cards are here");
      assert.deepEqual([await vaultLeft(page), await cachesLeft(page)], [GONE, []]);
    },
  },
  ...[["another version", another], ["none", async ({ w }) => { w.to = "off"; }]].map(([what, does]) => ({
    name: "the answer is " + what + " while a card is open: the card stays; closed, that is what the page shows",
    keeps: true,
    async run({ page }) {
      const got = await visited(page);
      const go = await restart(page, got.backend);
      await toPage(page);
      await filled(page);
      await firstCard(page);
      await does(got);
      await go();
      await isGone(page);
      await page.clock.runFor(2000);
      const { open } = await nowhere(page);
      assert.deepEqual([open, await page.evaluate(() => !!globalThis.__matTest.wrapped.state())], [true, true], "still open");
      await out(page);
      if (what === "none") await isOff(page);
      else await filled(page, "Second film");
    },
  })),
  ...Object.entries({
    "has no databases": () => Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined }),
    "keeps no key object": () => {
      const { put } = IDBObjectStore.prototype;
      IDBObjectStore.prototype.put = function (v, ...a) {
        if (v instanceof CryptoKey) throw new DOMException("no", "DataCloneError");
        return put.call(this, v, ...a);
      };
    },
    "never opens that database": () => {
      const { open } = IDBFactory.prototype;
      IDBFactory.prototype.open = function (name, ...a) { return name === "mat-wv" ? {} : open.call(this, name, ...a); };
    },
  }).map(([how, broken]) => ({
    name: "a browser that " + how + ": the second start is as it always was, Getting ready until the answer, and one question for the list",
    keeps: true,
    async run({ page }) {
      await page.addInitScript(broken);
      const { backend, w, host } = await phone(page);
      await getAll(page, host);
      await atEase(page, host);
      await page.clock.runFor(10000); // what never answers has been given up
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.wrappedVault")), null);
      let list;
      const answer = new Promise((done) => (list = done));
      const { gate } = w;
      w.gate = async (r) => { if (r.action === "wrapped") await answer; return gate ? gate(r) : undefined; };
      const asked = w.asked("wrapped");
      const go = await restart(page, backend);
      await toPage(page);
      await waits(page);
      list();
      await filled(page);
      await go();
      await page.clock.runFor(1000);
      assert.equal(w.asked("wrapped"), asked + 1);
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.wrappedVault")), null);
    },
  })),
  {
    name: "a wipe that was cut short once its flag was gone: the next start shows nothing kept and finishes it, before its load has answered",
    keeps: true,
    async run({ page }) {
      const { backend, w } = await visited(page);
      w.gate = () => new Promise(() => {}); // the list does not come either
      await page.evaluate(() => localStorage.removeItem("mat.wrappedVault"));
      await restart(page, backend);
      await toPage(page);
      await waits(page);
      await isGone(page);
      assert.equal((await nowhere(page)).drawn, 0);
    },
  },
  {
    name: "a wipe whose database never answers: its flag goes with the answer, and the next start shows nothing kept and finishes it",
    keeps: true,
    async run({ page }) {
      await page.addInitScript(() => {
        if (sessionStorage.getItem("e2e.stuck") !== "1") return;
        IDBObjectStore.prototype.clear = function () { this.get("x"); return {}; };
        const { deleteDatabase } = IDBFactory.prototype;
        IDBFactory.prototype.deleteDatabase = function (name) { return name === "mat-wv" ? {} : deleteDatabase.call(this, name); };
      });
      const { backend, w } = await visited(page);
      await page.evaluate(() => sessionStorage.setItem("e2e.stuck", "1"));
      const go = await restart(page, backend);
      await toPage(page);
      await filled(page);
      w.to = "off";
      await go();
      assert.deepEqual(await vaultLeft(page), [null, true], "the flag is gone, the rest is stuck");
      w.gate = () => new Promise(() => {});
      await page.evaluate(() => { sessionStorage.removeItem("e2e.stuck"); localStorage.setItem("mat.wrappedTab", "1"); }); // as if closed before that too
      await restart(page, backend);
      await toPage(page);
      await waits(page);
      await isGone(page);
      assert.equal((await nowhere(page)).drawn, 0);
    },
  },
  {
    name: "after a start from what is kept: nothing on the phone can be read, and no key object can be taken out",
    keeps: true,
    async run({ page }) {
      const got = await visited(page);
      const { backend, w, host } = got;
      const go = await restart(page, backend);
      await toPage(page);
      await filled(page);
      await go();
      await isKept(page);
      const { data, keys } = await stored(page);
      const marks = marksOf({ w, host, link: ownKey(backend, "Mika"), who: "Mika" });
      for (const mark of marks.keys) assert.equal([...data, ...host.log].findIndex((x) => x.includes(mark)), -1, "a key was found");
      assert.deepEqual(keys, [1, 2, 3].map(() => ["mat-wv", false, "refused", "refused"]));
      const own = data.filter((x) => x.startsWith("database mat-wv ") || x.startsWith("storage mat.wrapped"));
      assert.ok(own.length >= 10);
      for (const mark of marks.words) assert.equal(own.findIndex((x) => x.includes(mark)), -1, mark);
    },
  },
  ...[
    ["from the address, on a phone signed out", { own: "Aron" }, async (page, be) => {
      await page.evaluate(() => { for (const k of ["mat.key", "mat.cache", "mat.me"]) localStorage.removeItem(k); });
      return restart(page, be, async () => { await page.evaluate((key) => history.replaceState(null, "", "#k=" + key), ownKey(be, "Tess")); await page.reload(); });
    }],
    ["from the address, in the place of the one there", { own: "Aron" }, async (page, be) => restart(page, be, async () => {
      await page.evaluate((key) => history.replaceState(null, "", "#k=" + key), ownKey(be, "Tess"));
      await page.reload();
    }), true],
    ["pasted", { own: "Aron" }, async (page, be) => {
      await page.click(".view.is-active .set-seal, #youBtn");
      await atRest(page, "#you");
      await page.dispatchEvent("#setForget", "click");
      await page.dispatchEvent("#setForget", "click");
      await until(() => page.evaluate(() => !!document.getElementById("keyPaste")?.getClientRects().length), "it asks for a link", LONG);
      await isGone(page);
      const free = be.hold();
      await page.fill("#keyPaste", ORIGIN + "/#k=" + ownKey(be, "Tess"));
      await page.keyboard.press("Enter");
      return async () => { free(); await started(page); };
    }],
    ["of another at home, on a look-only phone", { viewer: "Nana" }, async (page, be) => {
      const key = viewerKey(be, "Oma");
      await page.evaluate(() => { for (const k of ["mat.key", "mat.cache"]) localStorage.removeItem(k); });
      return restart(page, be, async () => { await page.evaluate((key) => history.replaceState(null, "", "#k=" + key), key); await page.reload(); });
    }],
  ].map(([how, who, does, checked]) => ({
    name: "another link takes the phone, " + how + ": what opened the last one's is gone, and nothing of it is shown while the load is out",
    keeps: true,
    async run({ page }) {
      const { backend, w, host } = await phone(page, who);
      if (who.own) {
        await toPage(page);
        await filled(page);
      }
      await isKept(page);
      if (who.own) await atEase(page, host);
      w.gate = () => new Promise(() => {});
      const asked = w.asked();
      const go = await does(page, backend);
      // One that takes another's place is checked first, by a load of its own; until then the phone is the last one's.
      if (checked) await go();
      await isGone(page);
      await page.clock.runFor(2000);
      if (!checked) assert.equal(w.asked(), asked, "nothing is asked before the load has answered");
      const { drawn, open, slip } = await nowhere(page);
      assert.deepEqual([drawn, open, slip], [0, false, true]);
    },
  })),
  ...[["eight days later", 8 * 24 * HOUR, false], ["an hour less than seven days later", 7 * 24 * HOUR - HOUR, true]].map(([when, ms, opens]) => ({
    name: "the next start is " + when + ": " + (opens ? "it opens" : "nothing kept is shown, and it is gone"),
    keeps: true,
    async run({ page }) {
      const { backend, w, host } = await phone(page);
      await toPage(page);
      await filled(page);
      await isKept(page);
      await atEase(page, host);
      w.gate = () => new Promise(() => {});
      await restart(page, backend, async () => {
        await page.goto("about:blank");
        await page.clock.pauseAt(DEC21 + ms);
        await page.goto(ORIGIN + "/");
      });
      await toPage(page);
      if (opens) return filled(page);
      await waits(page);
      await isGone(page);
      return assert.equal((await nowhere(page)).drawn, 0);
    },
  })),
  {
    name: "no signal at the second start: the page, the cards and the videos on the phone open, and nothing is asked",
    keeps: true,
    async run({ page }) {
      await page.addInitScript(() => {
        if (sessionStorage.getItem("e2e.off") === "1") Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
      });
      const { backend, w, host } = await visited(page);
      const [files, asked] = [host.log.length, w.asked()];
      backend.cut = true;
      await page.evaluate(() => sessionStorage.setItem("e2e.off", "1"));
      await page.reload();
      await started(page);
      await toPage(page);
      await filled(page);
      await firstCard(page);
      await out(page);
      for (const what of ["video", "extra"]) {
        await soon(page, (what) => globalThis.__matTest.wrappedWay.standing(what).ready, what + " can play", what);
        await watch(page, what);
        await out(page);
      }
      assert.deepEqual([w.asked(), host.log.length, await vaultLeft(page)], [asked, files, KEPT]);
    },
  },
  {
    name: "a look-only link: its slip is there before the answer, its video plays from the phone, and it has one key, not two",
    keeps: true,
    async run({ page }) {
      const { backend, w, host } = await phone(page, { viewer: "Nana" });
      const c02 = way("c02", "#wrappedSlip");
      const slip = () => soon(page, (at) => !document.getElementById("wrappedSlip").hidden && !!document.querySelector(at), "the slip", c02);
      const play = async () => {
        await page.click(c02);
        await opened(page);
        await soon(page, () => { const v = document.querySelector("#wrapFrame video"); return !!v && v.currentTime > 0.2; }, "it plays");
      };
      await slip();
      await play();
      await areHere(page, ["c02"], "all of it is here");
      await out(page);
      await isKept(page);
      await atEase(page, host);
      const { keys, data } = await stored(page);
      assert.deepEqual([keys.length, data.includes("database mat-wv p")], [2, false]);
      const [files, asked] = [host.log.length, w.asked()];
      await restart(page, backend);
      await slip();
      await play();
      assert.deepEqual([w.asked(), host.log.length], [asked, files]);
    },
  },
];
