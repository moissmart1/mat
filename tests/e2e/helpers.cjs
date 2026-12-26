// Shared tools for the click-through tests (*.e2e.cjs), run by run.cjs.
//
// The fake backend lives in Node (ruling R3): tests/fake-backend.cjs runs the
// real backend action code over in-memory tables, and the page reaches it
// through a function bridged in with page.exposeFunction. So data survives a
// reload, two pages can share one backend, and tests can look at the tables
// or act as "another phone" by calling backend.handle(...) directly.

const fs = require("fs");
const path = require("path");
const { createFakeBackend } = require("../fake-backend.cjs");
const steps = require("./steps.cjs");

// MAT_PORT picks the port (default 4173). Two checkouts testing at once need two ports:
// on one port the second run would be served the first one's files.
const PORT = Number(process.env.MAT_PORT) || 4173;
const ORIGIN = "http://localhost:" + PORT;
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "fixtures", "seed.json"), "utf8"));
// A small plan (days, stops, stays) to lay over the seed: WITH_PLAN.
const PLAN = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "fixtures", "plan.json"), "utf8"));
const WITH_PLAN = { ...SEED, ...PLAN };
// 2037-12-12 13:20 in Japan.
const NOON12 = Date.parse("2037-12-12T13:20:00+09:00");
// When seed items without an addedAt / stampedAt were made: before the trip,
// so they are never "new" to a viewer who has looked since.
const SEEDED_AT = "2037-11-20T00:00:00.000Z";

const copy = (v) => JSON.parse(JSON.stringify(v));

// "YYYY-MM-DD" in Japan at this instant.
const japanDate = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

// backend = { handle(body) -> Promise<envelope>, fake, requests, failWith, now }.
// failWith: null (normal), "network" (handle rejects, so the page's call
// fails as if there were no signal), or any other string (handle resolves
// { ok: false, error: <that string>, message: "test" }).
// now: the backend's clock in ms (starts at `now`, default the real time).
// Every write is dated backend.now; it only moves when a test moves it, so
// use advance(page, backend, ms) to move it together with the page's clock.
// Seed items with no addedAt / stampedAt are dated SEEDED_AT instead.
// An explicit `clock` (() => ISO string) replaces backend.now for writes.
function makeBackend(seed, { clock, now = Date.now() } = {}) {
  let seeding = true;
  const backend = {
    fake: null,
    requests: null,
    failWith: null,
    now,
    async handle(body) {
      if (backend.failWith === "network") throw new Error("network");
      if (backend.failWith) return { ok: false, error: backend.failWith, message: "test" };
      return backend.fake(body);
    },
  };
  const writeTime = clock || (() => new Date(backend.now).toISOString());
  backend.fake = createFakeBackend(copy(seed || {}), { clock: () => (seeding ? SEEDED_AT : writeTime()) });
  backend.requests = backend.fake.requests;
  seeding = false;
  return backend;
}

// Opens the app on `page` against a fake backend and returns that backend.
// - seed / backend: build a backend from `seed`, or use the one given (pass
//   the same backend to two pages to share it).
// - key, me, how: put into localStorage as mat.key / mat.me / mat.how; null
//   leaves it unset. how defaults to "1" (the how-this-works lines already
//   seen), so only first-open tests see them.
// - storage: more localStorage keys. Every key is only written when not set
//   already, so a reload keeps whatever the app stored. "mat.where": "off"
//   means Location Off chosen in You, so its You mark (mat.whereOff "you",
//   #138) goes with it; pass "mat.whereOff": null for the old Not now's plain
//   off (asked again on its next day).
// - hash: appended to the address (for example "#k=test-key").
// - own: a person's name: the phone opens on that person's own link (a
//   personal key made on the backend, kept as backend.ownKeys[name], so two
//   pages on one backend share it) in place of the shared key; me is then
//   theirs (security, 2026-11-18).
// - mat.arrived is seeded as ["off"] (the arrival board never plays, js/app.js moments); a case about it passes "mat.arrived": "" in storage.
// - mat.punch is seeded as "off" (the new-day punch never plays, js/app.js moments); a case about it passes "mat.punch": "" in storage.
// - mat.readyOnce is set by default (a phone that has been ready once, #184 B: no notice at the head of Days); pass null in storage for a first open.
// - tab: the screen the app last showed, put into localStorage as mat.tab,
//   with mat.tabDay the Japan date of nowMs (as if it was shown today), so
//   the app opens on it. Default "money"; "days" for the Days screen; null
//   writes neither (the app then decides, from whatever `storage` holds).
// Time: the page's clock is installed and paused at nowMs, and a backend
// built here starts its clock (backend.now) at nowMs too. Neither moves on
// its own: call advance(page, backend, ms) to move both together, so the
// backend never dates a write ahead of (or behind) what the page shows.
// - shell: true (the default) tells the page it can open with no signal, as an
//   installed phone can (MAT_TEST_SHELL, read by js/views/ready.js only beside
//   the fake backend): the line "This phone" (issue 84) then reads as on a
//   real phone (green when every picture is kept) instead of "Setting up",
//   since the runner blocks the service worker. false: the real answer (no
//   worker: Setting up), for the cases that test those states.
// - tips: false (the default) keeps the paper tags (#97, js/views/tips.js) from coming up
//   (MAT_TEST_NOTIPS, read by js/app.js only beside the fake backend), so no other case meets them;
//   tips.e2e.cjs passes tips: true.
// - pop: false (the default) keeps the stamp that comes up on open (stamp zero, each day's stamp)
//   from coming up (MAT_TEST_NOPOP, read by js/app.js only beside the fake backend);
//   true turns it on, for the cases that are about it.
// - viewer: a name: the phone opens on that name's look-only link (issue 103, viewerKey below), no mat.me.
async function open(page, { seed = SEED, key = "test-key", me = "Mika", how = "1", nowMs = NOON12, storage = {}, backend, hash = "", tab = "money", own = null, viewer = null, shell = true, pop = false, tips = false } = {}) {
  const be = backend || makeBackend(seed, { now: nowMs });
  if (own) {
    key = ownKey(be, own);
    me = own;
  }
  if (viewer) {
    key = viewerKey(be, viewer);
    me = null;
  }

  const log = steps.logOf(page);
  // Each step is written down for the failure message (tests/e2e/steps.cjs) and has a limit of its own.
  const step = (name, work, ms = steps.STEP_MS) => steps.step(log, name, work, ms);
  if (shell) await step("init", () => page.addInitScript(() => (globalThis.MAT_TEST_SHELL = true)));
  // The stamp that comes up on open (js/app.js popBusy, only beside the fake backend) is off by default,
  // so no other case meets it; stamppop.e2e.cjs passes pop: true.
  if (!pop) await step("init", () => page.addInitScript(() => (globalThis.MAT_TEST_NOPOP = true)));
  if (!tips) await step("init", () => page.addInitScript(() => (globalThis.MAT_TEST_NOTIPS = true)));
  await step("exposeFunction", () => page.exposeFunction("__matBridge", async (body) => {
    try {
      return { env: await be.handle(body) };
    } catch {
      return { network: true };
    }
  }));
  await step("init", () => page.addInitScript(() => {
    globalThis.MAT_FAKE_API = async (body) => {
      const r = await globalThis.__matBridge(body);
      if (!r || r.network) throw new Error("No signal");
      return r.env;
    };
  }));

  const kept = { "mat.key": key, "mat.me": me, "mat.how": how, "mat.tab": tab, "mat.tabDay": tab === null ? null : japanDate(nowMs), "mat.readyOnce": "1", "mat.arrived": '["off"]', "mat.punch": "off" };
  const youOff = storage["mat.where"] === "off" && !("mat.whereOff" in storage) ? { "mat.whereOff": "you" } : {};
  const entries = Object.entries({ ...kept, ...youOff, ...storage })
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => [k, String(v)]);
  // Seeded once per tab (a sessionStorage mark): a reload after the app took
  // the trip off the phone (a refused key, Forget this phone) must not put
  // the key back.
  const mark = "e2e.seeded." + ++seedCount;
  await step("init", () => page.addInitScript(([pairs, mark]) => {
    try {
      if (sessionStorage.getItem(mark) !== null) return;
      sessionStorage.setItem(mark, "1");
    } catch {
      // no session storage: seed as before
    }
    try {
      for (const [k, v] of pairs) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
    } catch {
      // about:blank and the like have no storage
    }
  }, [entries, mark]));

  // Install a minute early, then pause at nowMs: install starts the clock
  // running in real time, so installing at nowMs itself lets a slow machine
  // tick past nowMs before pauseAt and Playwright throws "Cannot fast-forward
  // to the past". The margin makes the order impossible to reverse.
  await step("clock.install", () => page.clock.install({ time: nowMs - 60000 }));
  await step("clock.pauseAt", () => page.clock.pauseAt(nowMs));
  // Each step has a limit of its own and says which one ran out (review I5,
  // 2026-11-29): a load that hangs would otherwise end as the case's own
  // 30-second time-out, with nothing to say where it stopped.
  try {
    await step("goto", () => page.goto(ORIGIN + "/" + hash, { timeout: GOTO_MS }), 0);
  } catch (e) {
    throw new Error("the app did not load within " + GOTO_MS / 1000 + " s: " + e.message.split("\n")[0]);
  }
  // Initial geometry is measured with the faces the page has requested.
  await step("fonts.ready", () => stepLimit(facesIn(page), FONTS_MS, "the fonts did not settle within " + FONTS_MS / 1000 + " s"), 0);
  // MAT_E2E_STEPS: the page's own times since its navigation began (first paint, the app's first draw).
  if (log && process.env.MAT_E2E_STEPS) {
    const t = await page.evaluate(() => {
      if (!globalThis.__matPaint) return null;
      const [paints, navs] = globalThis.__matPaint();
      const paint = paints.find((e) => e.name === "first-contentful-paint");
      const nav = navs[0];
      return { fcp: paint ? Math.round(paint.startTime) : null, dcl: nav ? Math.round(nav.domContentLoadedEventEnd) : null, load: nav ? Math.round(nav.loadEventEnd) : null };
    }).catch(() => null);
    if (t) log.steps.push({ name: "page: fcp " + t.fcp + " ms, DOM ready " + t.dcl + " ms, load " + t.load + " ms", at: Date.now() - log.t0, ms: 0, mark: true });
  }
  return be;
}
// The faces the page asked for are in. Chrome now and then never keeps document.fonts.ready though every face is
// in: after 3 s, its own word for that ("loaded", twice in a row) counts too. Nothing is looked at once it is kept.
function facesIn(page) {
  return new Promise((resolve, reject) => {
    let done = false;
    const end = (how) => (x) => { done = true; how(x); };
    page.evaluate(() => document.fonts.ready.then(() => true)).then(end(resolve), end(reject));
    (async () => {
      await new Promise((r) => setTimeout(r, 3000));
      for (let seen = 0; !done && !page.isClosed(); ) {
        seen = await page.evaluate(() => document.fonts.status === "loaded").catch(() => false) ? seen + 1 : 0;
        if (seen > 1) return end(resolve)(true);
        await new Promise((r) => setTimeout(r, 100));
      }
    })();
  });
}
const GOTO_MS = 15000;
const FONTS_MS = 10000;
// A promise, or an error naming the step once ms have passed (Node's own timer, whatever the page's clock does).
function stepLimit(promise, ms, message) {
  let t;
  return Promise.race([promise, new Promise((_, reject) => (t = setTimeout(() => reject(new Error(message)), ms)))]).finally(() => clearTimeout(t));
}

let seedCount = 0;

// Person `name`'s own key on this backend (made once, as issueLinks would).
function ownKey(backend, name) {
  backend.ownKeys = backend.ownKeys || {};
  if (!backend.ownKeys[name]) backend.ownKeys[name] = backend.fake.personKey(name);
  return backend.ownKeys[name];
}

// `name`'s look-only link on this backend (issue 103; made once, as the owner's phone would).
function viewerKey(backend, name) {
  backend.viewerKeys = backend.viewerKeys || {};
  if (!backend.viewerKeys[name]) backend.viewerKeys[name] = backend.fake.viewerKey(name);
  return backend.viewerKeys[name];
}

// The first refusal of a key that opened the trip on this phone is doubted
// for a minute (2026-12-10, KEY_DOUBTED in js/store.js); a case about what a
// believed refusal does starts from a first one a minute ago, on the page's
// clock, so the next refusal is believed at once.
async function refusedAMinuteAgo(page) {
  await page.evaluate(() => localStorage.setItem("mat.keyDoubt", String(Date.now() - 60000)));
}

// Moves the page's clock (running any timers due) and the backend's clock
// forward together by `ms`.
async function advance(page, backend, ms) {
  await page.clock.fastForward(ms);
  backend.now += ms;
}

// Polls `check` (sync or async, run in Node) until it returns something
// truthy, and returns that. Throws Error(message) after `timeout` ms.
// Uses Node's own timers, so it works whatever the page's clock is doing.
async function until(check, message, timeout = 5000) {
  const end = Date.now() + timeout;
  let last;
  for (;;) {
    try {
      const v = await check();
      if (v) return v;
    } catch (e) {
      last = e;
    }
    if (Date.now() > end) throw new Error(message + (last ? " (" + last.message + ")" : ""));
    await new Promise((r) => setTimeout(r, 40));
  }
}

// Waits until a sheet or panel (any element that slides in and out on a class)
// has come to rest: its class says open (or shut, with open: false), nothing
// on it or inside it is still running a finite transition or animation on
// the page's own timeline, and its box is the same on two looks in a row.
// Waiting for the class alone is not enough: the class goes on as the slide
// starts, and a tap aimed then lands where the control was, not where it is
// (the hotel card's Done was 415 px below where it comes to rest, under the
// screen; CI 2026-11-21, and the register's keys in line.e2e before that).
// Infinite animations and scroll-driven ones (the Days rail's fan) never end
// and are not the slide, so they are left out.
// An element that is not there at all counts as shut. message: what the
// failure says (default: the selector opens or closes and comes to rest).
async function atRest(page, selector, { open: isOpen = true, cls = "is-open", timeout = 5000, message } = {}) {
  let last = null;
  await until(async () => {
    const now = await page.evaluate(([sel, cls, isOpen]) => {
      const el = document.querySelector(sel);
      if (!el) return isOpen ? null : "gone";
      if (el.classList.contains(cls) !== isOpen) return null;
      const moving = el.getAnimations({ subtree: true }).some((a) => a.playState === "running" && a.timeline === document.timeline && a.effect && a.effect.getTiming().iterations !== Infinity);
      if (moving) return null;
      const b = el.getBoundingClientRect();
      return [b.left, b.top, b.width, b.height].join(",");
    }, [selector, cls, isOpen]);
    const same = now !== null && now === last;
    last = now;
    return same;
  }, (message || selector + (isOpen ? " opens" : " closes")) + " (and comes to rest)", timeout);
}

// Waits until the strip of tickets (#rail) stands on `day` (1-based): the
// counter says that day and the strip has glided all the way onto its ticket.
// A square or an arrow starts a smooth glide, and the counter changes before
// it ends. A click aimed at the arriving ticket during the glide races it:
// Playwright passes the moment the target holds still for one frame and
// scrolls it into view itself, and a scroll of the strip in the glide's first
// half can cut the glide short and snap the strip back to the day it left. The
// click then lands on a neighbour, which only selects that day (stay.e2e, CI
// 2026-11-28, run 46118348947). A test that means to race the glide does so
// on purpose, in one page.evaluate (stay.e2e's "a click on the day a square
// is gliding to").
async function railOn(page, day, timeout = 5000) {
  await until(() => page.evaluate((d) => {
    const rail = document.getElementById("rail");
    const count = document.getElementById("dayCount");
    const pages = rail ? rail.querySelectorAll(".pg") : [];
    if (!pages[d - 1] || pages.length < 2 || !count || !count.textContent.startsWith("Day " + d + " ")) return false;
    const step = pages[1].offsetLeft - pages[0].offsetLeft;
    return step > 0 && Math.abs(rail.scrollLeft - (d - 1) * step) <= 1;
  }, day), "the strip comes to rest on day " + day, timeout);
}

// The trimmed textContent of the first match, or null when there is none.
function text(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    return el ? el.textContent.replace(/\s+/g, " ").trim() : null;
  }, selector);
}

// Waits for `selector`'s text to equal `expected` (a string) or match it (a RegExp).
async function expectText(page, selector, expected, timeout) {
  let got;
  const ok = (t) => (expected instanceof RegExp ? expected.test(t || "") : t === expected);
  try {
    await until(async () => ok((got = await text(page, selector))), "", timeout);
  } catch {
    throw new Error(selector + ": expected " + JSON.stringify(String(expected)) + ", got " + JSON.stringify(got));
  }
}

// Whether the first match is present and drawn (not hidden, has a size).
function visible(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el || el.closest("[hidden]")) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  }, selector);
}

// The key that moves focus to the next control. Safari's Tab skips buttons and
// links unless "Press Tab to highlight each item" is on; Option-Tab reaches them,
// as a Safari keyboard user presses it. Chrome's Tab reaches them by itself.
const tabKey = (page) => (page.context().browser().browserType().name() === "webkit" ? "Alt+Tab" : "Tab");

// Why a video did not play, for the message of a case that failed: every play() asked for and how it went (a refusal's
// name), what each player said (its error's code), and the taps that reached the page. Before the page is opened, and
// after whatever else changes play().
const watchPlays = (page) => page.addInitScript(() => {
  const did = (globalThis.__plays = []);
  const say = (what, v, more = "") => did.push([Math.round(performance.now()), what, v ? "at " + v.currentTime.toFixed(2) + (v.paused ? " paused" : "") + (v.seeking ? " seeking" : "") + " ready " + v.readyState : "", more].filter(Boolean).join(" "));
  for (const type of ["pointerdown", "click"]) window.addEventListener(type, (e) => { const n = e.composedPath()[0]; say(type + " on " + (n.localName || "page") + " " + (n.dataset ? n.dataset.act || n.dataset.pick || "" : "")); }, true);
  const [play, known] = [HTMLMediaElement.prototype.play, new WeakSet()];
  HTMLMediaElement.prototype.play = function () {
    if (!known.has(this)) {
      known.add(this);
      for (const type of ["loadedmetadata", "seeked", "playing", "waiting", "stalled", "pause", "ended"]) this.addEventListener(type, () => say(type, this));
      this.addEventListener("error", () => say("error", this, "code " + (this.error ? this.error.code : "none")));
    }
    say("play()", this);
    const p = play.call(this);
    if (p) p.then(() => say("it began", this), (e) => say("REFUSED", this, e.name));
    return p;
  };
});

// A stand-in for the browser's Web Audio, from before the app, whose clock is the page's (paused): no sound to be heard,
// and `globalThis.__music` says what was done, each { at (ms of the page), what, ... }: "made", "resumed", "suspended",
// "closed", "read" (a file), "start" (from, loop, to: s), "stop", "gain" (to, ms: how long it takes), and inTap where a
// tap made it. unread: it can't read the file.
const watchMusic = (page, { unread = false } = {}) => page.addInitScript((unread) => {
  const did = (globalThis.__music = []);
  let tapped = false;
  addEventListener("click", () => {
    tapped = true;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => (tapped = false);
    port2.postMessage(0);
  }, true);
  const say = (what, more = {}) => did.push({ at: Math.round(performance.now()), what, ...more });
  class Music {
    constructor() {
      say("made", { inTap: tapped });
      Object.assign(this, { state: "suspended", was: 0, since: performance.now(), destination: {} });
    }
    get currentTime() { return this.was + (this.state === "running" ? (performance.now() - this.since) / 1000 : 0); }
    async turn(state) {
      if (this.state === "closed") throw new Error("closed");
      Object.assign(this, { was: this.currentTime, since: performance.now(), state });
    }
    resume() { say("resumed", { inTap: tapped }); return this.turn("running"); }
    suspend() { say("suspended"); return this.turn("suspended"); }
    close() { say("closed"); return this.turn("closed"); }
    createGain() {
      const gain = { value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime: (to, t) => { gain.value = to; say("gain", { to, ms: Math.round((t - this.currentTime) * 1000) }); } };
      return { gain, connect() {} };
    }
    createBufferSource() {
      return { connect() {}, disconnect() {}, start(when, from) { say("start", { from, loop: [this.loop, this.loopStart, this.loopEnd] }); }, stop: () => say("stop") };
    }
    async decodeAudioData(file) {
      say("read", { bytes: file.byteLength });
      if (unread) throw new Error("not music");
      return { duration: 3 };
    }
  }
  globalThis.AudioContext = Music;
}, unread);
const musicOf = (page) => page.evaluate(() => globalThis.__music);
async function telling(page, run) {
  try {
    return await run();
  } catch (e) {
    e.message += "\n  what the videos and the taps did: " + (await page.evaluate(() => (globalThis.__plays || []).slice(-40).join("; ")).catch(() => "the page is gone"));
    throw e;
  }
}

module.exports = { watchPlays, watchMusic, musicOf, telling, tabKey, PORT, ORIGIN, SEED, PLAN, WITH_PLAN, NOON12, SEEDED_AT, makeBackend, open, ownKey, viewerKey, advance, refusedAMinuteAgo, until, atRest, railOn, text, expectText, visible };
