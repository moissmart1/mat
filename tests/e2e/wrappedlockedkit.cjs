// Shared by wrappedlocked and wrappedinstant (*.e2e.cjs): a phone whose optional section comes from locked files on a
// host, and what is on it. The host is served from memory under a made-up path; the content is made up (tests/fixtures/wrapped/).
//
// The page's clock is paused (helpers.cjs open): `soon` moves it on.

const { WITH_PLAN, makeBackend, open, ownKey, until } = require("./helpers.cjs");
const { LONG } = require("./wrappedkit.cjs");
const { desk, load, withClip, withExtra } = require("../fixtures/wrapped/fixture.cjs");

const DEC21 = Date.parse("2037-12-21T10:00:00+09:00"); // the day after the last day
const BASE = "/paper-boat/";
const PIECE = 540000; // a file is a quarter of it: every video is in more of them than its opening
const FILMS = () => load({ change: (s) => {
  s.piece = PIECE;
  s.videoName = "Paper film";
  s.videoStill = { file: "violet.jpg", focus: "50% 14%" };
  s.cover = { pic: "green", focus: "50% 45%" };
  s.video.pad = 1500000;
  withClip({ pad: 900000, name: "Kite film", still: "red.jpg", viewer: true })(s);
  withExtra({ pad: 900000 })(s);
} });

// A phone after the trip that has seen the section. The host: host.answer(name) -> undefined for the file, or other
// bytes; host.log: every address asked. What a browser would write to its console about (which fails a case) is made in
// the page instead: __host "none": every file 404; "cut": no network, for those on their way too; __asked counts.
async function phone(page, { backend = null, lock = true, gate = null, answer = () => undefined, none = false, own = "Mika", viewer = null, to = "all", ...opts } = {}) {
  const be = backend || makeBackend({ ...WITH_PLAN, wrapped: {} }, { now: DEC21 });
  const w = be.wrapped || (be.wrapped = desk(be, FILMS(), { to }));
  if (lock && !be.host) {
    const { keys, files } = await w.lock({ base: BASE });
    be.host = { keys, files, answer, log: [] };
  }
  w.gate = gate;
  const { host } = be;
  if (host) await page.route("**" + BASE + "*", async (route) => {
    const url = new URL(route.request().url());
    host.log.push(url.href);
    const name = url.pathname.slice(BASE.length);
    const said = await host.answer(name);
    const body = Buffer.isBuffer(said) ? said : host.files.get(name);
    await route.fulfill({ status: 200, contentType: "application/octet-stream", body }).catch(() => {}); // the page has gone on
  });
  await page.addInitScript(([base, none]) => {
    globalThis.__host = none ? "none" : "";
    globalThis.__asked = 0;
    const real = fetch.bind(globalThis);
    globalThis.fetch = (url, options) => {
      if (!String(url).includes(base)) return real(url, options);
      globalThis.__asked++;
      if (globalThis.__host === "none") return Promise.resolve(new Response("", { status: 404 }));
      const cut = new Promise((_, reject) => {
        const no = () => reject(new TypeError("Failed to fetch"));
        if (globalThis.__host === "cut") no();
        else addEventListener("cut", no, { once: true });
      });
      return Promise.race([cut, real(url, options)]);
    };
    // What was asked to play, in the task of a tap or not, and whether the page ever said that somebody has to wait.
    globalThis.__plays = [];
    let tapped = null;
    addEventListener("click", (e) => {
      tapped = e;
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => (tapped = null);
      port2.postMessage(0);
    }, true);
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function () {
      globalThis.__plays.push({ v: this, inTap: !!tapped, muted: this.muted });
      return play.call(this);
    };
    globalThis.__waited = false;
    new MutationObserver(() => {
      if (document.querySelector('.ww-b[aria-busy="true"]')) globalThis.__waited = true;
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-busy"] });
  }, [BASE, none]);
  await open(page, { tab: "days", nowMs: DEC21, ...opts, backend: be, own: viewer ? null : own, viewer, storage: { "mat.wrappedSeen": "1" } });
  await started(page);
  return { backend: be, w, host };
}
const started = async (page) => {
  await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.started === true), "the app has started");
  await page.evaluate(() => globalThis.__matTest.store.idle());
};
const soon = (page, check, message, arg) => until(async () => {
  await page.clock.runFor(100);
  return page.evaluate(check, arg);
}, message, LONG);
const toPage = async (page) => {
  await soon(page, () => { const b = document.getElementById("wrappedBtn"); return !b.hidden && b.getClientRects().length > 0; }, "the Wrapped key is in the bar");
  await page.click("#wrappedBtn");
  await until(() => page.evaluate(() => document.getElementById("vWrapped").classList.contains("is-active")), "its page shows");
};
const way = (what, root = "#vWrapped") => root + ' .ww-b[data-what="' + what + '"]';
const words = (page, what) => page.evaluate((at) => [...document.querySelectorAll(at + " :is(small,.ww-go)")].filter((n) => !n.hidden).map((n) => n.textContent).join("|"), way(what));
const opened = (page, message = "it opens") => soon(page, () => !document.getElementById("wrapped").hidden, message);
const plays = (page, message = "it plays, with sound") => until(async () => {
  await page.clock.runFor(40);
  return page.evaluate(() => { const v = document.querySelector("#wrapFrame video"); return !!v && !v.paused && !v.muted && v.currentTime > 0.2; });
}, message, 12000);
const ends = (page) => soon(page, () => document.querySelector("#wrapTake")?.dataset.mode === "first" || !!document.querySelector("#wrapFrame video")?.ended, "it plays to its end");
const out = async (page) => {
  await page.keyboard.press("Escape");
  await until(() => page.evaluate(() => document.getElementById("wrapped").hidden), "it closes");
  await page.clock.runFor(50);
};
const made = (page) => page.evaluate(() => globalThis.__matTest.wrapped.made().map(({ what, fed }) => [what, fed]));
const threeMade = (page) => soon(page, () => {
  const all = globalThis.__matTest.wrapped.made();
  return all.length === 3 && all.every((x) => x.fed === 4 && x.video.readyState >= 1);
}, "three players are ready, each with its opening");
// All the parts of these videos are here. Until the list has come standing() says neither have nor pieces, and the two are
// then the same: counted as here, the signal was cut before anything had come (GitHub, 2026-12-26, run 51927196587).
const areHere = (page, whats, message) => soon(page, (whats) => whats.every((what) => { const s = globalThis.__matTest.wrappedWay.standing(what); return s.pieces > 0 && s.have === s.pieces; }), message, whats);
const allHere = (page) => areHere(page, ["video", "c02", "extra"], "all of its videos are here");
const kept = (page) => page.evaluate(async () => {
  const out = [];
  for (const name of await caches.keys()) if (name.startsWith("mat-wl-")) out.push((await (await caches.open(name)).keys()).length);
  return out;
});
// Only their names: kept() opens each, and one that is deleted just before it does would be made anew, empty, by the test.
const cachesLeft = (page) => page.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith("mat-wl-")));
const wholeKept = (page, host) => until(async () => { await page.clock.runFor(100); return (await kept(page))[0] === host.files.size; }, "every file is on the phone", LONG);
// What was asked for is on the phone, and nothing more is asked. Before a page is left: WebKit tells of an error in a
// page that goes while its cache is storing a file, whatever the page does about it.
const atEase = (page, host) => until(async () => {
  const was = host.log.length;
  await page.clock.runFor(1000);
  return (await kept(page))[0] === was && host.log.length === was;
}, "all that was asked for is on the phone", LONG);
// The page fetched everything, the extra video too.
const getAll = async (page, host) => {
  await toPage(page);
  await page.evaluate(() => globalThis.__matTest.wrappedWay.fetch("extra"));
  await allHere(page);
  await wholeKept(page, host);
};
const offline = (page, yes) => page.evaluate((yes) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => !yes });
  globalThis.dispatchEvent(new Event(yes ? "offline" : "online"));
}, yes);
// Taps a video's button, and it plays.
const watch = async (page, what) => {
  await page.click(way(what));
  await opened(page, what + " opens");
  await plays(page, what + " plays");
};

// The name of a video's file on the host, by its number.
async function namesOf(host, w) {
  const { baseKeys, chunkName } = await import("../../js/wrappedlock.js");
  const { a } = await baseKeys({ a: new Uint8Array(host.keys.a), p: null });
  return (id, n) => chunkName(a, w.live.pack.v, id, n);
}

// ---- what opens them, kept on the phone (js/wrappedvault.js) ----

// [its flag, whether its database is there].
const vaultLeft = (page) => page.evaluate(async () => [localStorage.getItem("mat.wrappedVault"), (await indexedDB.databases()).some((d) => d.name === "mat-wv")]);
// One left behind, as by a wipe that was cut short.
const leaveVault = (page, flag) => page.evaluate(async (flag) => {
  const db = await new Promise((resolve, reject) => {
    const r = indexedDB.open("mat-wv", 1);
    r.onupgradeneeded = () => r.result.objectStoreNames.contains("v") || r.result.createObjectStore("v");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  await new Promise((resolve, reject) => {
    const t = db.transaction("v", "readwrite");
    t.objectStore("v").put(5, "at");
    t.oncomplete = resolve;
    t.onabort = () => reject(t.error);
  });
  db.close();
  if (flag) localStorage.setItem("mat.wrappedVault", "1");
}, flag);
// All that is on the phone, as text, one entry each: { data, keys: of each key object, where it lies, whether it says it can be
// taken out, and how the tries to take it out ended }.
const stored = (page) => page.evaluate(async () => {
  const text = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return s; };
  const [out, keys] = [[], []];
  for (const store of [localStorage, sessionStorage]) for (let i = 0; i < store.length; i++) out.push("storage " + store.key(i) + " " + store.getItem(store.key(i)));
  const walk = async (x, where) => {
    if (x instanceof Blob) return text(new Uint8Array(await x.arrayBuffer()));
    if (x instanceof ArrayBuffer) return text(new Uint8Array(x));
    if (ArrayBuffer.isView(x)) return text(new Uint8Array(x.buffer, x.byteOffset, x.byteLength));
    if (x instanceof CryptoKey) {
      const tries = await Promise.all(["raw", "jwk"].map((how) => crypto.subtle.exportKey(how, x).then(() => "out", () => "refused")));
      keys.push([where, x.extractable, ...tries]);
      return "a key object " + JSON.stringify([x.type, x.algorithm, x.usages]);
    }
    if (x && typeof x === "object") return (await Promise.all(Object.entries(x).map(async ([k, v]) => k + " " + (await walk(v, where))))).join(" ");
    return String(x);
  };
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open(name); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    for (const s of db.objectStoreNames) {
      for (const all of ["getAllKeys", "getAll"]) {
        const some = await new Promise((resolve, reject) => { const r = db.transaction(s).objectStore(s)[all](); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
        for (const x of some) out.push("database " + name + " " + (await walk(x, name)));
      }
    }
    db.close();
  }
  for (const name of await caches.keys()) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      const r = await cache.match(request);
      out.push(name + " " + request.url + " " + JSON.stringify([...r.headers]) + " " + text(new Uint8Array(await r.arrayBuffer())));
    }
  }
  out.push("page " + document.documentElement.outerHTML, "address " + location.href, ...performance.getEntriesByType("resource").map((x) => "address " + x.name));
  return { data: out, keys };
});
// What may stand nowhere, and what may stand nowhere the section keeps things itself: { keys, words }. The words are on the
// page and in the trip, and a kept file's address has the host's path and its cache the version (look()): those are left out there.
const marksOf = ({ w, host, link, who }) => ({
  keys: Object.values(host.keys).flatMap((key) => [key.toString("base64"), key.toString("hex"), key.toString("base64url"), key.toString("latin1")]),
  words: [w.live.pack.label, ...["word", "side", "name", "dates"].map((x) => w.live.pack.title[x]), "Paper film", w.live.pack.v, w.live.pack.video.id, BASE, link, who].filter(Boolean),
});

module.exports = { BASE, DEC21, FILMS, LONG, allHere, areHere, atEase, cachesLeft, ends, getAll, kept, leaveVault, made, marksOf, namesOf, offline, opened, out, phone, plays, soon, started, stored, threeMade, toPage, vaultLeft, watch, way, wholeKept, words };
