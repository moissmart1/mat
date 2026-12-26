// The ways in to the optional section once the trip is over (js/views/wrappedtab.js):
// its tab in the Tickets key's place, the page with its buttons, Tickets in
// Settings, and the slip on a look-only link. Made-up content (tests/fixtures/wrapped/).
//
// The page's clock is paused (helpers.cjs open): `soon` moves it on.

const assert = require("node:assert/strict");
const { NOON12, WITH_PLAN, makeBackend, open, ownKey, until, atRest } = require("./helpers.cjs");
const { desk, load, withClip, withExtra } = require("../fixtures/wrapped/fixture.cjs");
const { withPlay } = require("../fixtures/wrapped/play.cjs");

const DEC21 = Date.parse("2037-12-21T10:00:00+09:00"); // the day after the last day
const SEEN = { "mat.wrappedSeen": "1" };
const NAMED = (more = () => {}) => load({ change: (s) => {
  s.videoName = "Paper film";
  s.videoStill = { file: "violet.jpg", focus: "50% 14%" };
  s.cover = { pic: "green", focus: "50% 45%" };
  withClip({ pad: 1000000, name: "Kite film", still: "red.jpg", viewer: true })(s);
  more(s);
} });

// With a whole video more, on no card.
const TRY = (more) => NAMED(withExtra(more));

// The phone is asked to save data: nothing is fetched before the tab is opened. ahead: true: it is not (the head start).
const SAVES = () => Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } });

async function phone(page, { nowMs = DEC21, to = "owner", own = "Mika", viewer = null, fixture = NAMED(), gate = null, plain = !!gate, ahead = false, seen = true, storage = {}, seed = {}, ...opts } = {}) {
  const backend = opts.backend || makeBackend({ ...WITH_PLAN, ...seed, wrapped: {} }, { now: nowMs });
  const w = backend.wrapped || (backend.wrapped = desk(backend, fixture, { to }));
  if (gate) w.gate = gate;
  if (plain) w.plain = true; // one piece a request (fixture.cjs)
  if (!ahead) await page.addInitScript(SAVES);
  const { handle } = backend;
  backend.open = backend.open || 0; // how many questions have no answer yet
  backend.handle = async (body) => {
    backend.open++;
    try {
      return await handle(body);
    } finally {
      backend.open--;
    }
  };
  await open(page, { tab: "days", ...opts, nowMs, backend, own: viewer ? null : own, viewer, storage: { ...(seen ? SEEN : {}), ...storage } });
  await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.started === true), "the app has started");
  await page.evaluate(() => globalThis.__matTest.store.idle());
  return { backend, w };
}
const soon = (page, check, message, arg) => until(async () => {
  await page.clock.runFor(100);
  return page.evaluate(check, arg);
}, message, 15000);
const visible = (page, id) => page.evaluate((id) => {
  const n = document.getElementById(id);
  return !!n && !n.hidden && n.getClientRects().length > 0 && !n.closest("[inert]");
}, id);
const tabKey = (page) => soon(page, () => { const b = document.getElementById("wrappedBtn"); return !b.hidden && b.getClientRects().length > 0; }, "the Wrapped key is in the bar");
const toPage = async (page) => {
  await tabKey(page);
  await page.click("#wrappedBtn");
  await until(() => page.evaluate(() => document.getElementById("vWrapped").classList.contains("is-active")), "its page shows");
};
const barOf = (page) => page.evaluate(() => [...document.querySelectorAll("#nav button")].filter((b) => b.getClientRects().length).map((b) => b.dataset.tab || b.id));
const ways = (page, root = "#vWrapped") => page.evaluate((root) => [...document.querySelectorAll(root + " .ww-b")].map((b) => ({ what: b.dataset.what, name: b.getAttribute("aria-label"), busy: b.getAttribute("aria-busy"), words: [...b.querySelectorAll("b,small,.ww-go")].filter((n) => !n.hidden).map((n) => n.textContent) })), root);
const wayIs = (page, what, words, root = "#vWrapped") => soon(page, ([root, what, words]) => [...document.querySelectorAll(root + ' .ww-b[data-what="' + what + '"] :is(small,.ww-go)')].filter((n) => !n.hidden).map((n) => n.textContent).join("|") === words, what + " says " + words, [root, what, words]);
const way = (what, root = "#vWrapped") => root + ' .ww-b[data-what="' + what + '"]';
const canPlay = (page, what) => soon(page, (what) => globalThis.__matTest.wrappedWay.standing(what).ready, what + " can play", what);
const shown = (page) => page.evaluate(() => !document.getElementById("wrapped").hidden);
const opened = (page, message = "it opens") => soon(page, () => !document.getElementById("wrapped").hidden, message);
// The cards are up, one of them on; the video's page is not.
const onCards = (page) => soon(page, () => {
  const host = document.getElementById("wrapCards");
  return !!host && !document.getElementById("wrapped").hidden && !host.hidden && !!host.shadowRoot.querySelector(".card.on") && document.getElementById("wrapTake").hidden;
}, "the first card");
const film = (page) => page.evaluate(() => { const v = document.querySelector("#wrapFrame video"); return v && { muted: v.muted, paused: v.paused, at: v.currentTime }; });
const plays = (page) => until(async () => {
  await page.clock.runFor(40);
  const f = await film(page);
  return !!f && !f.paused && !f.muted && f.at > 0.2;
}, "it plays, with sound", 12000);
const out = async (page, how = "Escape") => {
  await page.keyboard.press(how);
  await until(async () => !(await shown(page)), "it closes");
  await page.clock.runFor(50);
};
const pass = (page, ms) => page.clock.runFor(ms);
const openSettings = async (page) => {
  await page.click((await visible(page, "youBtn")) ? "#youBtn" : ".view.is-active .set-seal");
  await atRest(page, "#you");
};
// A gate that holds what `held` picks until open().
function hold(held) {
  let go;
  const shut = new Promise((r) => (go = r));
  return { gate: async (r) => { if (held(r)) await shut; }, open: () => go() };
}
// Its first video in several pieces.
const LONG = () => NAMED((s) => { s.piece = 540000; s.video.pad = 3000000; });
// Hides the app, or brings it back, as the browser would.
const hide = (page, yes) => page.evaluate((yes) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (yes ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, yes);
const either = (...tests) => (r) => tests.some((test) => test(r));
const wants = (id, from = 0) => ({ args }) => (args.want || []).some(([x, n]) => x === id && n >= from);

// ---- from the start: what was kept of the last load ----

const KEPT = { "mat.wrappedTab": "1" };
const stored = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => /wrapped/i.test(k)).sort());
const kept = (page) => page.evaluate(() => localStorage.getItem("mat.wrappedTab"));
// Every time the two keys that share the second place were shown, from the start of each document.
const watchKeys = (page) => page.addInitScript(() => {
  const saw = (globalThis.__keys = { ticketsBtn: false, wrappedBtn: false, gone: false }); // gone: Wrapped, once shown, was hidden
  new MutationObserver((records) => {
    // A record of `hidden` with no old value: it was on show until this change.
    for (const r of records) if (r.type === "attributes" && r.target.id in saw && r.oldValue === null) {
      saw[r.target.id] = true;
      if (r.target.id === "wrappedBtn" && r.target.hidden) saw.gone = true;
    }
    for (const id of ["ticketsBtn", "wrappedBtn"]) {
      const b = document.getElementById(id);
      if (b && !b.hidden) saw[id] = true;
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden"], attributeOldValue: true });
});
const keys = (page) => page.evaluate(() => [globalThis.__keys.ticketsBtn, globalThis.__keys.wrappedBtn]); // [Tickets, Wrapped] ever shown
// Reloads with the loads held back, or with no answer to anything for "network"; a look at another link's trip goes through. (The
// desk's gate sees only the section's own requests, so the load is held at the backend.) Gives what lets them go.
async function again(page, backend, how = "held") {
  const { handle } = backend;
  let open;
  const shut = new Promise((r) => (open = r));
  backend.handle = async (body) => {
    if (how === "network") throw new Error("network"); // no signal: nothing gets an answer
    if (body.action === "load" && !(body.args && body.args.peek)) {
      await shut;
    }
    return handle(body);
  };
  await page.reload();
  await until(() => page.evaluate(() => !!globalThis.__matTest && !!globalThis.__matTest.store.state.trip), "the saved trip is up");
  return () => {
    backend.handle = handle;
    open();
  };
}
const started = (page) => until(() => page.evaluate(() => globalThis.__matTest.started === true), "the app has started");
const waitingLine = (page) => page.evaluate(() => [...document.querySelectorAll("#vWrapped [role=status]")].map((n) => n.textContent).join("|"));

const hint = (page) => page.evaluate(() => {
  const b = document.getElementById("wrappedBtn");
  const tag = [...b.querySelectorAll("span")].filter((n) => n.textContent === "New" && n.getClientRects().length).length;
  return [b.classList.contains("fresh"), tag, b.getAttribute("aria-label")];
});
const ON = [true, 1, "Wrapped, new"];
const OFF = [false, 0, null];
const tabSeen = (page) => page.evaluate(() => localStorage.getItem("mat.wrappedTabSeen"));

const FILM = () => NAMED((s) => { s.video.pad = 6000000; });
// What a page was fetching by itself (the head start) has all arrived: none of it is counted as the next page's.
const allCome = async ({ backend, w }) => {
  let [seen, still] = [-1, 0];
  await until(async () => {
    still = !backend.open && seen === w.log.length ? still + 1 : 0;
    seen = w.log.length;
    return still >= 10;
  }, "the page before has stopped fetching", 15000);
};

module.exports = [
  {
    name: "the hint: on the key from the first paint, gone once its page is opened, and for good: after a reload, and off and on again",
    async run({ page }) {
      // Whether the key was ever on show without its hint.
      await page.addInitScript(() => new MutationObserver(() => {
        const b = document.getElementById("wrappedBtn");
        if (b && !b.hidden && !b.classList.contains("fresh")) globalThis.__plain = true;
      }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden"] }));
      const { backend, w } = await phone(page); // the section has opened by itself: that is not the tab
      await tabKey(page);
      assert.deepEqual([await hint(page), await tabSeen(page)], [ON, null]);
      const go = await again(page, backend);
      assert.deepEqual([await hint(page), await page.evaluate(() => !!globalThis.__plain)], [ON, false], "before any answer");
      go();
      await started(page);
      await page.click("#wrappedBtn");
      assert.deepEqual([await hint(page), await tabSeen(page)], [OFF, "1"]);
      await page.click('#nav button[data-tab="days"]');
      assert.deepEqual(await hint(page), OFF);
      await page.reload();
      await started(page);
      await tabKey(page);
      assert.deepEqual(await hint(page), OFF);
      const load = () => page.evaluate(() => globalThis.__matTest.store.refresh());
      w.to = "off";
      await load();
      await until(() => visible(page, "ticketsBtn"), "switched off");
      w.to = "owner";
      await load();
      await tabKey(page);
      assert.deepEqual([await hint(page), await tabSeen(page)], [OFF, "1"]);
    },
  },
  {
    name: "the hint: the storage is asked once at most on a phone, and never on a look-only link or a computer",
    timeout: 50000, // two phones
    async run({ page, newPhone }) {
      // Every write that is about the hint's flag, the trial one too.
      const count = (p) => p.addInitScript(() => {
        const real = Storage.prototype.setItem;
        globalThis.__asked = 0;
        Storage.prototype.setItem = function (k, v) {
          if (String(k).startsWith("mat.wrappedTabSeen")) globalThis.__asked++;
          return real.call(this, k, v);
        };
      });
      const looks = async (p) => {
        for (let i = 0; i < 3; i++) await p.evaluate(() => globalThis.__matTest.store.refresh());
        await pass(p, 5000);
        return p.evaluate(() => globalThis.__asked);
      };
      await count(page);
      await phone(page);
      await tabKey(page);
      assert.equal(await looks(page), 1);
      const look = await newPhone();
      await count(look);
      await phone(look, { viewer: "Nana", to: "all" });
      assert.equal(await looks(look), 0);
    },
  },
  {
    name: "the hint: a computer's storage is never asked",
    mobile: false,
    async run({ page }) {
      await page.addInitScript(() => {
        const real = Storage.prototype.setItem;
        globalThis.__asked = 0;
        Storage.prototype.setItem = function (k, v) {
          if (String(k).startsWith("mat.wrappedTabSeen")) globalThis.__asked++;
          return real.call(this, k, v);
        };
      });
      await phone(page, { storage: KEPT });
      await page.evaluate(() => globalThis.__matTest.store.refresh());
      await pass(page, 3000);
      assert.equal(await page.evaluate(() => globalThis.__asked), 0);
    },
  },
  {
    name: "the hint: storage full as its page is opened: it does not come back once there is room",
    async run({ page }) {
      await phone(page);
      await tabKey(page);
      assert.deepEqual(await hint(page), ON);
      await page.evaluate(() => {
        globalThis.__real = Storage.prototype.setItem;
        Storage.prototype.setItem = () => {
          throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
        };
      });
      await page.click("#wrappedBtn");
      assert.deepEqual(await hint(page), OFF);
      await page.evaluate(() => (Storage.prototype.setItem = globalThis.__real));
      await page.click('#nav button[data-tab="days"]');
      await page.evaluate(() => globalThis.__matTest.store.refresh());
      assert.deepEqual([await hint(page), await tabSeen(page)], [OFF, null]);
    },
  },
  {
    name: "the hint: another link takes the phone and it is back",
    async run({ page }) {
      const { backend } = await phone(page, { own: "Aron", to: "all" });
      await tabKey(page);
      await page.click("#wrappedBtn");
      await page.click('#nav button[data-tab="days"]');
      assert.equal(await tabSeen(page), "1");
      await page.evaluate((key) => history.replaceState(null, "", "#k=" + key), ownKey(backend, "Tess"));
      await page.reload();
      await started(page);
      await tabKey(page);
      assert.deepEqual([await hint(page), await tabSeen(page)], [ON, null]);
    },
  },
  {
    name: "the hint: never on a look-only link",
    async run({ page }) {
      await phone(page, { viewer: "Nana", to: "all" });
      await pass(page, 2000);
      assert.deepEqual(await hint(page), OFF);
    },
  },
  {
    name: "the hint: never on a computer",
    mobile: false,
    async run({ page }) {
      await phone(page, { storage: KEPT });
      await pass(page, 2000);
      assert.deepEqual(await hint(page), OFF);
    },
  },
  ...[[390, 844], [360, 640], [320, 568]].map(([width, height]) => ({
    name: "the hint: the bar and every key have the same box with it and without, at " + width + " by " + height,
    viewport: { width, height },
    async run({ page }) {
      await phone(page);
      await tabKey(page);
      const boxes = () => page.evaluate(() => [document.getElementById("nav"), ...document.querySelectorAll("#nav button")].filter((n) => n.getClientRects().length).map((n) => {
        const r = n.getBoundingClientRect();
        return [n.id || n.dataset.tab, r.x, r.y, r.width, r.height];
      }));
      assert.deepEqual(await hint(page), ON);
      const before = await boxes();
      await page.evaluate(() => localStorage.setItem("mat.wrappedTabSeen", "1"));
      await page.reload();
      await started(page);
      await tabKey(page);
      assert.deepEqual(await hint(page), OFF);
      assert.deepEqual(await boxes(), before);
    },
  })),
  {
    name: "opened again with the load slow: its tab is in the bar from the start and Tickets never is; its page fills and its video can play before the load has answered",
    async run({ page }) {
      await watchKeys(page);
      const { backend, w } = await phone(page, { storage: KEPT });
      const h = hold(({ action }) => action === "wrapped");
      w.gate = h.gate;
      const go = await again(page, backend);
      assert.deepEqual(await keys(page), [false, true], "before any answer");
      assert.deepEqual(await barOf(page), ["days", "wrapped", "ring", "money", "youBtn"]);
      await page.click("#wrappedBtn");
      await until(() => page.evaluate(() => document.getElementById("vWrapped").classList.contains("is-active")), "its page shows");
      assert.equal(await waitingLine(page), "Getting ready");
      assert.equal(await visible(page, "sealWrapped"), true, "Settings is there");
      assert.equal(await page.evaluate(() => document.querySelectorAll("#vWrapped .ww-b").length), 0);
      await openSettings(page);
      assert.deepEqual([await visible(page, "setTickets"), await visible(page, "setWrapped")], [true, false]);
      await page.keyboard.press("Escape");
      h.open();
      await canPlay(page, "video");
      const filled = (await ways(page)).map((x) => x.what);
      assert.deepEqual(filled, ["video", "whole", "c02"]);
      assert.equal(await waitingLine(page), "");
      assert.equal(await page.evaluate(() => globalThis.__matTest.started === true), false, "the load is still on its way");
      assert.deepEqual(await stored(page), ["mat.wrappedSeen", "mat.wrappedTab", "mat.wrappedTabSeen"]);
      go();
      await started(page);
      await until(async () => { await pass(page, 100); return w.log.flatMap((r) => r.args.want || []).length > 4; }, "the rest comes");
      const flat = w.log.flatMap((r) => (r.args.want || []).map(String));
      assert.deepEqual([w.asked("wrapped"), new Set(flat).size, (await ways(page)).map((x) => x.what)], [1, flat.length, filled]);
      assert.deepEqual(await keys(page), [false, true]);
    },
  },
  {
    name: "the load first, the list's answer after it: the page fills once, with one list asked for",
    async run({ page }) {
      const { backend, w } = await phone(page, { storage: KEPT });
      const h = hold(({ action }) => action === "wrapped");
      w.gate = h.gate;
      const go = await again(page, backend);
      await page.click("#wrappedBtn");
      await until(() => w.asked("wrapped") === 1, "it is asked for");
      go();
      await started(page);
      h.open();
      await canPlay(page, "whole");
      assert.deepEqual([w.asked("wrapped"), await kept(page), (await ways(page)).length], [1, "1", 3]);
    },
  },
  {
    name: "switched off, and the list's answer says so before the load does: nothing shows, Days and the Tickets key, and nothing is kept; a refused key says nothing, and the load decides",
    timeout: 50000,
    async run({ page }) {
      const { backend, w } = await phone(page);
      await tabKey(page);
      w.to = "off";
      const go = await again(page, backend);
      await page.click("#wrappedBtn");
      await soon(page, () => document.getElementById("vDays").classList.contains("is-active"), "Days");
      assert.deepEqual([await visible(page, "ticketsBtn"), await visible(page, "wrappedBtn"), await kept(page)], [true, false, null]);
      assert.equal(await page.evaluate(() => document.getElementById("vWrapped").childElementCount), 0);
      assert.equal(await page.evaluate(() => globalThis.__matTest.started === true), false, "before the load");
      w.to = "owner";
      go(); // on after all
      await started(page);
      await tabKey(page);
      assert.equal(await kept(page), "1");
      w.gate = () => "bad_key";
      const on = await again(page, backend);
      await page.click("#wrappedBtn");
      await pass(page, 3000);
      assert.deepEqual([await waitingLine(page), await kept(page)], ["Getting ready", "1"]);
      w.gate = null;
      on();
      await canPlay(page, "whole");
    },
  },
  {
    name: "another version is up by the time the load answers: the page is the new one's",
    async run({ page }) {
      const { backend, w } = await phone(page, { storage: KEPT });
      const go = await again(page, backend);
      await page.click("#wrappedBtn");
      await canPlay(page, "video");
      await w.publish(NAMED((s) => { s.videoName = "Second film"; s.video.tail = "second cut"; }));
      go();
      await started(page);
      await soon(page, () => /Second film/.test(document.querySelector('#vWrapped [data-what="video"]').textContent), "the new name");
      await canPlay(page, "whole");
    },
  },
  {
    name: "opened on Days: the list alone beside the load, the start of its video once that has answered",
    async run({ page }) {
      const fixture = FILM();
      const { backend, w } = await phone(page, { fixture, ahead: true });
      await canPlay(page, "video");
      await allCome({ backend, w });
      const n = w.log.length;
      const h = hold((r) => r.action === "wrapped");
      w.gate = h.gate;
      const go = await again(page, backend);
      await until(() => w.log.length === n + 1, "the list is asked for");
      assert.deepEqual([w.log[n].action, w.log[n].args], ["wrapped", { lock: true }]);
      h.open();
      await soon(page, () => globalThis.__matTest.store.state.status === "ready" && !!globalThis.__matTest.wrapped, "the app is up");
      await pass(page, 10000);
      assert.equal(w.log.length, n + 1, "none of the film beside the load");
      go();
      await started(page);
      await canPlay(page, "video");
      await pass(page, 10000);
      const mine = w.log.slice(n);
      const asked = mine.flatMap((r) => r.args.want || []);
      assert.deepEqual([mine.filter((r) => r.action === "wrapped").length, [...new Set(asked.map(([id]) => id))]], [1, [fixture.pack.video.id]]);
      assert.equal(new Set(asked.map(String)).size, asked.length);
      assert.ok((asked.length * fixture.pack.piece * 3) / 4 <= 4e6);
    },
  },
  {
    name: "opened on Days, and the load fails: the film is not held for good",
    async run({ page }) {
      const { backend, w } = await phone(page, { fixture: FILM(), ahead: true });
      await canPlay(page, "video");
      const { handle } = backend;
      const m = w.log.length;
      backend.handle = async (body) => {
        if (body.action === "load") throw new Error("network");
        return handle(body);
      };
      await page.reload();
      await started(page);
      await canPlay(page, "video");
      assert.equal(w.log.slice(m).filter((r) => r.action === "wrapped").length, 1);
    },
  },
  ...[
    ["a look-only link", { viewer: "Nana", to: "all" }, true],
    ["a phone that never had it", {}, false],
    ["one with no signal", {}, true, (p) => p.addInitScript(() => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false }))],
  ].map(([what, how, storage, before = async () => {}]) => ({
    name: "opened on Days, " + what + ": it is not asked for beside the load",
    async run({ page }) {
      const { backend, w } = await phone(page, { fixture: FILM(), ahead: true, ...how });
      await pass(page, 3000);
      await page.evaluate((kept) => (kept ? localStorage.setItem("mat.wrappedTab", "1") : localStorage.removeItem("mat.wrappedTab")), storage);
      await before(page);
      await allCome({ backend, w });
      const was = w.log.length;
      await again(page, backend);
      await pass(page, 3000);
      assert.equal(w.log.length, was, JSON.stringify(how));
    },
  })),
  {
    name: "a computer never asks for it before the load",
    mobile: false,
    async run({ page }) {
      const { backend, w } = await phone(page, { ahead: true });
      await page.evaluate(() => localStorage.setItem("mat.wrappedTab", "1"));
      await again(page, backend);
      await pass(page, 3000);
      assert.equal(w.log.length, 0);
    },
  },
  {
    name: "a saved trip in the larger store, read late: its tab is in the bar from the first paint, never gone, and no key moves",
    async run({ page }) {
      await watchKeys(page);
      // The saved trip never fits in localStorage; while the tab's switch is on, the larger store does not open until let.
      await page.addInitScript(() => {
        const real = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (this === window.localStorage && k === "mat.cache") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
          return real.call(this, k, v);
        };
        const open = IDBFactory.prototype.open;
        IDBFactory.prototype.open = function (name, ...more) {
          if (name !== "mat-plan" || sessionStorage.getItem("e2e.holdPlan") !== "1") return open.call(this, name, ...more);
          const req = {};
          new Promise((go) => (globalThis.__openPlan = go)).then(() => {
            const r = open.call(this, name, ...more);
            for (const on of ["onupgradeneeded", "onsuccess", "onerror"]) r[on] = () => {
              if (on !== "onerror") req.result = r.result;
              if (req[on]) req[on]();
            };
          });
          return req;
        };
      });
      await phone(page);
      await tabKey(page);
      await until(() => page.evaluate(() => localStorage.getItem("mat.cacheIn") !== null), "the trip is in the larger store");
      assert.equal(await kept(page), "1");
      await page.evaluate(() => sessionStorage.setItem("e2e.holdPlan", "1"));
      await page.reload();
      await until(() => page.evaluate(() => !!globalThis.__openPlan), "the saved trip is being read");
      const bar = () => page.evaluate(() => [...document.querySelectorAll("#nav button")].filter((b) => b.getClientRects().length).map((b) => {
        const r = b.getBoundingClientRect();
        return [b.dataset.tab || b.id, Math.round(r.left), Math.round(r.width)];
      }));
      assert.equal(await page.evaluate(() => globalThis.__matTest.store.state.status), "boot");
      const before = await bar();
      assert.deepEqual(before.map(([key]) => key), ["days", "wrapped", "ring", "money", "youBtn"]);
      assert.deepEqual(await hint(page), ON, "the hint is there with the key");
      await page.evaluate(() => globalThis.__openPlan());
      await started(page);
      assert.deepEqual(await bar(), before);
      assert.deepEqual(await hint(page), ON);
      assert.deepEqual(await keys(page), [false, true]);
      assert.equal(await page.evaluate(() => globalThis.__keys.gone), false, "never taken away");
    },
  },
  {
    name: "what is kept of it is one flag, \"1\": no name, title or version of it",
    async run({ page }) {
      const { w } = await phone(page);
      await tabKey(page);
      assert.equal(await kept(page), "1");
      const all = await page.evaluate(() => JSON.stringify(localStorage));
      const { label, title } = w.live.pack;
      for (const word of [label, title.name, title.dates, w.live.pack.v].filter(Boolean)) assert.equal(all.includes(word), false, word);
    },
  },
  {
    name: "a phone that never had the section: Tickets while the load is out, and nothing is kept",
    async run({ page }) {
      await watchKeys(page);
      const { backend } = await phone(page, { own: "Aron" });
      assert.equal(await kept(page), null);
      await again(page, backend);
      assert.deepEqual(await keys(page), [true, false]);
    },
  },
  {
    name: "switched off since: its tab until the load says so, then Tickets, Days if its page was open, and Tickets from the next start",
    async run({ page }) {
      await watchKeys(page);
      const { backend, w } = await phone(page);
      await tabKey(page);
      w.to = "off";
      const go = await again(page, backend);
      await page.click("#wrappedBtn");
      go();
      await started(page);
      await until(() => page.evaluate(() => document.getElementById("vDays").classList.contains("is-active")), "Days");
      assert.deepEqual([await visible(page, "ticketsBtn"), await visible(page, "wrappedBtn"), await kept(page)], [true, false, null]);
      assert.equal(await page.evaluate(() => document.getElementById("vWrapped").childElementCount), 0);
      await again(page, backend);
      assert.deepEqual(await keys(page), [true, false]);
    },
  },
  {
    name: "no answer at the start: the tab stays, Tickets is in Settings, its page says why, and fills when an answer comes",
    async run({ page }) {
      await watchKeys(page);
      const { backend } = await phone(page);
      await tabKey(page);
      const go = await again(page, backend, "network");
      await started(page);
      assert.deepEqual([await keys(page), await kept(page)], [[false, true], "1"], "a load that failed changes nothing");
      await page.click("#wrappedBtn");
      await soon(page, () => (document.querySelector("#vWrapped [role=status]") || {}).textContent === "Can’t reach the trip sheet", "no answer");
      await page.evaluate(() => {
        Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
        globalThis.dispatchEvent(new Event("offline"));
      });
      await soon(page, () => document.querySelector("#vWrapped [role=status]").textContent === "No signal", "no signal");
      await openSettings(page);
      assert.equal(await visible(page, "setTickets"), true);
      await page.keyboard.press("Escape");
      go();
      await page.evaluate(() => {
        Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
        return globalThis.__matTest.store.refresh();
      });
      await canPlay(page, "whole");
      assert.equal((await ways(page)).length, 3);
    },
  },
  {
    name: "a look-only link has no tab of it, whatever was kept",
    async run({ page }) {
      const { backend } = await phone(page, { viewer: "Nana", to: "all", storage: KEPT });
      assert.equal(await kept(page), null, "none is kept on a look-only link, whatever it may see");
      await page.evaluate(() => localStorage.setItem("mat.wrappedTab", "1"));
      await again(page, backend);
      // What is on the screen, not every change: with a flag put here by hand (the app keeps none on such a link),
      // the key is laid for an instant before the saved trip says what the link is, in the same task.
      assert.equal(await visible(page, "wrappedBtn"), false);
    },
  },
  {
    name: "a computer keeps its Tickets key, whatever was kept, and the answer takes the flag off",
    mobile: false,
    async run({ page }) {
      await watchKeys(page);
      const { backend } = await phone(page, { storage: KEPT });
      assert.equal(await kept(page), null);
      await page.evaluate(() => localStorage.setItem("mat.wrappedTab", "1"));
      await again(page, backend);
      assert.deepEqual(await keys(page), [true, false]);
    },
  },
  {
    name: "another link takes the phone: what was kept of the last one is gone before the next load answers",
    async run({ page }) {
      const { backend } = await phone(page, { own: "Aron", to: "all" });
      await tabKey(page);
      assert.equal(await kept(page), "1");
      await page.evaluate((key) => history.replaceState(null, "", "#k=" + key), ownKey(backend, "Tess"));
      await again(page, backend);
      await soon(page, () => localStorage.getItem("mat.wrappedTab") === null && !document.getElementById("ticketsBtn").hidden, "the flag is gone and Tickets is back");
    },
  },
  {
    name: "after the trip its tab has the Tickets key's place; Tickets is in Settings and opens from there, with no key lit; nothing is fetched until the page is opened",
    async run({ page }) {
      const { w } = await phone(page);
      await tabKey(page);
      await pass(page, 3000);
      assert.equal(w.asked(), 0, "not at every open of the app");
      assert.deepEqual(await barOf(page), ["days", "wrapped", "ring", "money", "youBtn"]);
      assert.equal(await page.evaluate(() => document.getElementById("wrappedBtn").firstChild.textContent), "Wrapped");
      await page.click("#wrappedBtn");
      await until(() => page.evaluate(() => document.getElementById("wrappedBtn").getAttribute("aria-current") === "page" && !document.getElementById("vWrapped").inert), "it shows");
      await canPlay(page, "whole");
      assert.ok(w.asked("wrappedPieces") > 1);
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.tab")), "days", "not what the app opens on");
      await openSettings(page);
      assert.deepEqual([await visible(page, "setTickets"), await visible(page, "setWrapped")], [true, false]);
      await page.click("#setTickets");
      await until(() => page.evaluate(() => document.getElementById("vTickets").classList.contains("is-active")), "Tickets shows");
      const at = await page.evaluate(() => ({ lit: [...document.querySelectorAll("#nav button.is-active,#nav [aria-current]")].filter((b) => b.getClientRects().length).length, focus: document.activeElement.id, open: document.getElementById("you").classList.contains("is-open") }));
      assert.deepEqual([at.lit, at.open], [0, false]);
      assert.ok(["sealTickets", "youBtn"].includes(at.focus), at.focus);
      await page.click("#wrappedBtn");
      await until(() => page.evaluate(() => document.getElementById("vWrapped").classList.contains("is-active")), "any key leaves it");
    },
  },
  {
    name: "during the trip nothing changes: the Tickets key, its own row in Settings, no row for Tickets; nor after it for somebody who may not see it",
    async run({ page, newPhone }) {
      await phone(page, { nowMs: NOON12 });
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.wrappedTab")), null, "nothing is kept during the trip");
      const after = await newPhone();
      await phone(after, { own: "Aron" });
      for (const [p, row] of [[page, true], [after, false]]) {
        await until(() => visible(p, "ticketsBtn"), "the Tickets key");
        await pass(p, 1000);
        assert.deepEqual(await barOf(p), ["days", "tickets", "ring", "money", "youBtn"]);
        await openSettings(p);
        assert.deepEqual([await visible(p, "setTickets"), await visible(p, "setWrapped")], [false, row]);
      }
    },
  },
  {
    name: "the last day ends while somebody stands on Tickets: they stay there and only the key changes, focus with it; switched off on the page: Days, and the Tickets key is back",
    async run({ page }) {
      const { w } = await phone(page, { nowMs: Date.parse("2037-12-20T23:58:00+09:00") });
      await until(() => visible(page, "ticketsBtn"), "the Tickets key");
      await page.click("#ticketsBtn");
      await page.focus("#ticketsBtn");
      await until(async () => { await pass(page, 5000); return visible(page, "wrappedBtn"); }, "the key changes", 20000);
      assert.deepEqual(await page.evaluate(() => [document.getElementById("vTickets").classList.contains("is-active"), document.getElementById("ticketsBtn").hidden, document.activeElement.id]), [true, true, "wrappedBtn"]);
      await toPage(page);
      await page.focus("#wrappedBtn");
      w.to = "off";
      await page.evaluate(() => globalThis.__matTest.store.refresh());
      await until(() => page.evaluate(() => document.getElementById("vDays").classList.contains("is-active")), "Days");
      assert.deepEqual([await visible(page, "ticketsBtn"), await visible(page, "wrappedBtn")], [true, false]);
      assert.equal(await page.evaluate(() => document.querySelectorAll("#vWrapped .ww-b").length), 0, "nothing of it is left in the page");
    },
  },
  {
    name: "the page: its three buttons in order, with their names; each opens its own, and focus comes back to it",
    async run({ page }) {
      const { w } = await phone(page);
      await toPage(page);
      await canPlay(page, "whole");
      await canPlay(page, "c02");
      const n = w.live.pack.cards.length;
      const { label } = w.live.pack;
      assert.deepEqual((await ways(page)).map((x) => [x.what, x.name, x.busy]), [
        ["video", "Paper film, 4 seconds. Watch", null], ["whole", label + ", " + n + " cards. Open", null], ["c02", "Kite film video, 3 seconds. Watch", null],
      ]);
      assert.deepEqual((await ways(page)).map((x) => x.words), [["Paper film", "0:04", "Watch"], [label, n + " cards"], ["Kite film", "0:03"]]);
      await page.focus(way("video"));
      const order = [];
      for (let i = 0; i < 3; i++) {
        order.push(await page.evaluate(() => document.activeElement.dataset.what));
        await page.keyboard.press("Tab");
      }
      if (order[1]) assert.deepEqual(order, ["video", "whole", "c02"]); // WebKit's Tab passes buttons over
      for (const what of ["video", "c02"]) {
        await page.click(way(what));
        assert.equal(await shown(page), true, "in the tap");
        await plays(page);
        assert.equal(await page.evaluate(() => !!document.getElementById("wrapCards")), false);
        await out(page);
        assert.equal(await page.evaluate(() => document.activeElement.dataset.what), what);
      }
      await page.click(way("whole"));
      await opened(page);
      await onCards(page);
      await out(page);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.what), "whole");
      const asked = w.asked();
      await page.click(way("video"));
      await plays(page);
      assert.equal(w.asked(), asked, "from memory");
    },
  },
  {
    name: "the word is holes in the paper, with the video's still behind them; before the list is here, outlines",
    async run({ page }) {
      const h = hold(({ action }) => action === "wrapped");
      const { w } = await phone(page, { gate: h.gate });
      await toPage(page);
      const cut = () => page.evaluate(() => {
        const box = document.querySelector("#vWrapped .ww-cut");
        const [hole, line] = box.querySelectorAll("text");
        const r = line.getBoundingClientRect();
        const b = box.getBoundingClientRect();
        const sheet = box.querySelector("svg").getScreenCTM();
        const paperWide = sheet.a * box.querySelector("svg").viewBox.baseVal.width;
        return { edge: paperWide >= b.width - 0.01, outline: box.classList.contains("is-line"), masked: !!hole.closest("mask") && !!box.querySelector('g[mask="url(#wwCut)"]'), solid: line.getAttribute("fill"), src: box.querySelector(".ww-full").getAttribute("src"), wide: r.width / b.width, in: r.left >= b.left && r.right <= b.right, words: line.textContent };
      });
      const { src, ...before } = await cut();
      assert.deepEqual({ ...before, wide: before.wide > 0.8 }, { edge: true, outline: true, masked: true, solid: "none", wide: true, in: true, words: w.live.pack.title.word });
      assert.equal(src, null);
      assert.deepEqual((await ways(page)).map((x) => x.name), ["Video. Watch", w.live.pack.label + ", cards. Open"]);
      h.open();
      await canPlay(page, "video");
      const after = await cut();
      assert.ok(Math.abs(after.wide - 331 / 358) < 0.01, "the word fills the sheet: " + after.wide);
      assert.deepEqual([after.outline, after.masked, after.solid, after.src], [false, true, "none", "data:image/jpeg;base64," + w.live.pack.poster.data]);
      assert.equal(await page.evaluate(() => document.querySelector("#vWrapped .ww-full").style.clipPath), "", "all of it at full strength");
      const pics = await page.evaluate(() => [...document.querySelectorAll("#vWrapped .ww-ph img")].map((i) => [i.getAttribute("src").slice(0, 5), i.style.objectPosition, i.alt]));
      assert.deepEqual(pics.slice(0, 1).concat(pics.slice(2)), [["data:", "50% 14%", ""], ["data:", "50% 50%", ""]]);
      assert.equal(await page.evaluate(() => document.querySelector("#vWrapped .ww-lead .ww-ph img").src), "data:image/jpeg;base64," + w.live.pack.videoStill.data);
      await soon(page, () => /^blob:/.test(document.querySelector('#vWrapped [data-what="whole"] img').getAttribute("src") || ""), "the cover");
    },
  },
  {
    name: "tapped early: Getting ready, and it opens by itself with sound the moment it can; one waits at a time, a tap on the same one ends it",
    async run({ page }) {
      const fixture = NAMED();
      const { pack } = fixture;
      const h = hold(either(wants(pack.video.id), wants(pack.css.id)));
      const { w } = await phone(page, { fixture, gate: h.gate });
      await toPage(page);
      await wayIs(page, "video", "0:04|Watch");
      await page.click(way("video"));
      await wayIs(page, "video", "0:04|Getting ready");
      const [first] = await ways(page);
      assert.deepEqual([first.name, first.busy], ["Paper film, 4 seconds. Getting ready", "true"]);
      assert.equal(await page.evaluate(() => document.querySelector("#vWrapped [role=status]").textContent), "Getting ready");
      await page.click(way("whole"));
      await wayIs(page, "whole", "Getting ready");
      await wayIs(page, "video", "0:04|Watch");
      await page.click(way("whole"));
      await wayIs(page, "whole", pack.cards.length + " cards");
      assert.equal((await ways(page)).some((x) => x.busy), false);
      await page.click(way("video"));
      await pass(page, 1000);
      assert.equal(await shown(page), false);
      h.open();
      await opened(page);
      await plays(page);
      assert.equal(await page.evaluate(() => document.getElementById("wrapBig").hidden), true);
      await out(page);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.what), "video");
      await canPlay(page, "whole"); // the rest went on
      assert.equal(new Set(w.log.flatMap((r) => (r.args.want || []).map(String))).size, w.log.flatMap((r) => r.args.want || []).length, "nothing twice");
    },
  },
  {
    name: "a card's own video tapped early comes before everything else; the whole tapped early opens complete",
    async run({ page }) {
      const fixture = NAMED((s) => { s.video.pad = 3000000; });
      const { pack } = fixture;
      const clip = pack.cards[1].clip.id;
      const h = hold(wants(pack.video.id));
      const { w } = await phone(page, { fixture, gate: h.gate });
      await toPage(page);
      await wayIs(page, "c02", "0:03");
      await page.click(way("c02"));
      const from = w.log.length;
      h.open();
      await opened(page);
      await plays(page);
      assert.equal(w.log.slice(from).find((r) => r.args.want).args.want[0][0], clip, "next in line");
      await out(page);
      const h2 = hold(({ action }) => action === "wrappedPieces");
      w.gate = h2.gate;
      await page.click(way("whole"));
      if (!(await shown(page))) {
        h2.open();
        await opened(page);
      }
      await onCards(page);
    },
  },
  {
    name: "the whole opens on its first card, drawn, while every piece of its video is held back, and is never the video; after the last card Watch again leads to it",
    async run({ page }) {
      const fixture = NAMED((s) => { s.video.pad = 3000000; });
      const { pack } = fixture;
      const h = hold(wants(pack.video.id));
      const { w } = await phone(page, { fixture, gate: h.gate, plain: false });
      await toPage(page);
      // Every look of the page while it is open: is the video's own page ever in sight?
      await page.evaluate(() => {
        const at = document.getElementById("wrapped");
        globalThis.__seen = [];
        const look = () => {
          const take = document.getElementById("wrapTake");
          if (!at.hidden) globalThis.__seen.push(!!take && !take.hidden);
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      await page.click(way("whole"));
      await opened(page);
      await onCards(page);
      await pass(page, 500);
      const seen = await page.evaluate(() => globalThis.__seen);
      assert.ok(seen.length > 3 && !seen.includes(true), JSON.stringify(seen));
      const v = await page.evaluate(() => document.querySelector("#wrapFrame video").paused);
      assert.equal(v, true, "nothing plays under them");
      h.open();
      await canPlay(page, "video");
      // The last card's Watch again leads to the video, from its start, with sound.
      await page.evaluate((last) => globalThis.__matTest.wrapped.go(last, 0), pack.cards.length - 1);
      await soon(page, () => !!document.getElementById("wrapCards").shadowRoot.querySelector(".card.on [data-act=again]"), "the last card");
      await page.evaluate(() => document.getElementById("wrapCards").shadowRoot.querySelector("[data-act=again]").click());
      await plays(page);
      const flat = w.log.flatMap((r) => (r.args.want || []).map(String));
      assert.equal(new Set(flat).size, flat.length, "nothing twice");
    },
  },
  {
    name: "seen before: the start of the first video is fetched quietly once the app is at rest, 4 MB at most, and nothing else of it; its button then plays it at once, and the rest comes",
    async run({ page }) {
      const fixture = NAMED((s) => { s.video.pad = 6000000; });
      const { pack } = fixture;
      const { w } = await phone(page, { fixture, ahead: true });
      await canPlay(page, "video");
      await pass(page, 10000);
      const asked = w.log.flatMap((r) => (r.args.want || []).map(([id]) => id));
      assert.deepEqual([w.log[0].action, w.asked("wrapped"), [...new Set(asked)]], ["wrapped", 1, [pack.video.id]]);
      const bytes = (asked.length * pack.piece * 3) / 4;
      assert.ok(bytes >= 3e6 && bytes <= 4e6 && bytes < pack.video.bytes, String(bytes));
      assert.equal(await shown(page), false, "nothing opens");
      assert.deepEqual(await barOf(page).then((x) => x.includes("wrapped")), true);
      await toPage(page);
      const took = await page.evaluate(() => new Promise((done) => {
        const at = performance.timeOrigin + performance.now();
        const real = Date.now;
        document.addEventListener("playing", (e) => { if (!e.target.muted) done([document.getElementById("wrapped").hidden, real() - at]); }, true);
        document.querySelector('#vWrapped [data-what="video"]').click();
      }));
      assert.equal(took[0], false);
      await plays(page);
      await out(page);
      await canPlay(page, "c02");
      const flat = w.log.flatMap((r) => (r.args.want || []).map(String));
      assert.equal(new Set(flat).size, flat.length, "nothing twice");
    },
  },
  {
    name: "the head start stops while the app is behind another and goes on after; asked to save data, or on a look-only link, there is none",
    async run({ page, newPhone }) {
      const fixture = NAMED((s) => { s.video.pad = 6000000; });
      const its = wants(fixture.pack.video.id);
      const h = hold((r) => its(r) && r.n > 2);
      const { w } = await phone(page, { fixture, gate: h.gate, ahead: true });
      await until(async () => { await pass(page, 100); return w.log.filter(its).length >= 3; }, "it is on its way");
      await hide(page, true);
      const n = w.asked();
      h.open();
      await pass(page, 5000);
      assert.equal(w.asked(), n);
      await hide(page, false);
      await canPlay(page, "video");
      assert.equal(w.asked("wrapped"), 1);
      for (const how of [{ ahead: false }, { ahead: true, viewer: "Nana", to: "all" }]) {
        const other = await newPhone();
        const { w: none } = await phone(other, { fixture, ...how });
        await pass(other, 10000);
        assert.equal(none.log.some(its), false, JSON.stringify(how));
      }
    },
  },
  {
    name: "the wait is dropped without a word: the page left, something else opened, or the app not in front when it is ready",
    async run({ page }) {
      const fixture = NAMED();
      const { w } = await phone(page, { fixture, plain: true });
      const again = async () => {
        const h = hold(({ action }) => action === "wrappedPieces");
        w.gate = h.gate;
        await page.reload();
        await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.started === true), "the app has started");
        await toPage(page);
        await page.click(way("video"));
        await soon(page, () => !!document.querySelector('#vWrapped [aria-busy="true"]'), "it waits");
        return h;
      };
      for (const how of ["left", "sheet", "behind"]) {
        const h = await again();
        if (how === "left") await page.click('#nav button[data-tab="money"]');
        else if (how === "sheet") await openSettings(page);
        else await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); });
        h.open();
        if (how !== "left") await canPlay(page, "video"); // left, nothing more is fetched
        await pass(page, 2000);
        assert.equal(await shown(page), false, how);
        if (how === "left") await page.click("#wrappedBtn");
        assert.equal(await page.evaluate(() => document.querySelectorAll('#vWrapped [aria-busy="true"]').length), 0, how);
      }
    },
  },
  ...[["the tab is left", async (page) => page.click('#nav button[data-tab="money"]'), async (page) => page.click("#wrappedBtn")], ["the app goes behind another, or the phone is locked", (page) => hide(page, true), (page) => hide(page, false)]].map(([how, away, back]) => ({
    name: "its fetching stops when " + how + "; back on the page it goes on from there",
    async run({ page }) {
      const fixture = LONG();
      const h = hold(wants(fixture.pack.video.id, 3));
      const { w } = await phone(page, { fixture, gate: h.gate });
      await toPage(page);
      await wayIs(page, "video", "0:04|Watch");
      const held = () => w.log.flatMap((r) => (r.args.want || []).filter(([x, n]) => x === fixture.pack.video.id && n >= 3)).map(String);
      await until(async () => { await pass(page, 100); return held().length >= 2; }, "two pieces are on their way");
      await page.click(way("c02")); // somebody waits, too
      await away(page);
      const [asked, late] = [w.asked(), held()];
      h.open();
      await pass(page, 5000);
      assert.equal(w.asked(), asked, "nothing more is asked for");
      assert.equal(await shown(page), false);
      await back(page);
      await canPlay(page, "whole");
      await canPlay(page, "c02");
      assert.ok(w.asked() > asked);
      assert.deepEqual((await ways(page)).map((x) => x.busy), [null, null, null]);
      const all = w.log.flatMap((r) => r.args.want || []).map(String);
      const twice = [...new Set(all.filter((x, i) => all.indexOf(x) !== i))];
      assert.deepEqual(twice.filter((x) => !late.includes(x)), [], "only what was on its way as it stopped is asked for again");
      assert.equal(w.asked("wrapped"), 1);
    },
  })),
  {
    name: "left while it is on its way to opening by itself: it goes on, and opens",
    async run({ page }) {
      const fixture = LONG();
      const h = hold(wants(fixture.pack.video.id, 3));
      await phone(page, { fixture, gate: h.gate, seen: false });
      await toPage(page);
      await wayIs(page, "video", "0:04|Watch");
      await page.click('#nav button[data-tab="money"]');
      await pass(page, 3000);
      assert.equal(await shown(page), false);
      h.open();
      await opened(page, "by itself");
      await soon(page, () => document.querySelector("#wrapTake").dataset.mode === "first", "complete");
    },
  },
  {
    name: "switched off and on again in one visit while it was being fetched: the page comes back and its buttons work",
    async run({ page }) {
      const fixture = LONG();
      const h = hold(wants(fixture.pack.video.id, 3));
      const { w } = await phone(page, { fixture, gate: h.gate });
      await toPage(page);
      await wayIs(page, "video", "0:04|Watch");
      const load = () => page.evaluate(() => globalThis.__matTest.store.refresh());
      w.to = "off";
      await load();
      await until(() => page.evaluate(() => document.getElementById("vDays").classList.contains("is-active")), "Days");
      h.open();
      await pass(page, 1000);
      w.to = "owner";
      await load();
      await toPage(page);
      await page.click(way("video"));
      await opened(page);
      await plays(page);
      await out(page);
      await canPlay(page, "whole");
    },
  },
  {
    name: "tapped with no signal, or what will not come: it says so, a tap tries again, and then it opens",
    async run({ page }) {
      let as = "network";
      const { w } = await phone(page, { gate: ({ action }) => (action === "wrappedPieces" ? as : undefined) });
      await toPage(page);
      await page.click(way("video"));
      await until(async () => { await pass(page, 3000); return (await ways(page))[0].words.includes("Couldn’t load. Try again"); }, "it gives up", 20000);
      assert.deepEqual([(await ways(page))[0].name, (await ways(page))[0].busy], ["Paper film, 4 seconds. Couldn’t load. Try again", null]);
      as = undefined;
      await page.click(way("video"));
      await opened(page);
      await plays(page);
      await out(page);
      await page.context().setOffline(true);
      const second = w.asked();
      await page.evaluate(() => globalThis.dispatchEvent(new Event("offline")));
      await page.context().setOffline(false);
      assert.ok(w.asked() >= second);
    },
  },
  {
    name: "no signal: a waiting button says so, and goes on when it is back",
    async run({ page }) {
      const h = hold(({ action, n }) => action === "wrappedPieces" && n > 2);
      const { w } = await phone(page, { gate: h.gate });
      await toPage(page);
      await page.click(way("c02"));
      await soon(page, () => !!document.querySelector('#vWrapped [aria-busy="true"]'), "it waits");
      await page.evaluate(() => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false }));
      w.gate = null;
      h.open();
      await wayIs(page, "c02", "No signal");
      assert.equal((await ways(page))[2].busy, null);
      await page.evaluate(() => { Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true }); globalThis.dispatchEvent(new Event("online")); });
      await opened(page);
      await plays(page);
    },
  },
  {
    name: "a browser that will not start it with sound after a wait: paused on its first picture with a clear Play, never silent; Play plays it with sound",
    async run({ page }) {
      const fixture = NAMED();
      const h = hold(wants(fixture.pack.video.id));
      await page.addInitScript(() => {
        const play = HTMLMediaElement.prototype.play;
        globalThis.__let = false;
        HTMLMediaElement.prototype.play = function () {
          return globalThis.__let || this.muted ? play.call(this) : Promise.reject(new DOMException("no", "NotAllowedError"));
        };
      });
      await phone(page, { fixture, gate: h.gate });
      await toPage(page);
      await page.click(way("video"));
      h.open();
      await opened(page);
      await soon(page, () => !document.getElementById("wrapBig").hidden, "a large Play");
      await pass(page, 4000);
      const is = await page.evaluate(() => {
        const r = document.getElementById("wrapBig").getBoundingClientRect();
        const v = document.querySelector("#wrapFrame video");
        const pic = v.readyState >= 2 && getComputedStyle(v).opacity === "1" ? true : !!document.querySelector("#wrapFrame img").getAttribute("src");
        return { middle: Math.abs(r.left + r.width / 2 - innerWidth / 2) < 1, on: document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest("#wrapBig") !== null, paused: v.paused, muted: v.muted, key: document.querySelector("#wrapBar button").textContent, dim: document.getElementById("wrapBar").classList.contains("is-dim"), pic };
      });
      assert.deepEqual(is, { middle: true, on: true, paused: true, muted: false, key: "Play", dim: false, pic: true });
      await page.evaluate(() => (globalThis.__let = true));
      await page.click("#wrapBig");
      await plays(page);
      assert.equal(await page.evaluate(() => document.getElementById("wrapBig").hidden), true);
    },
  },
  {
    name: "not seen yet: it does not open by itself over somebody on its page; once they leave it does, once",
    async run({ page }) {
      await phone(page, { seen: false });
      await tabKey(page);
      await page.click("#wrappedBtn");
      await canPlay(page, "whole");
      await pass(page, 5000);
      assert.equal(await shown(page), false);
      await page.click('#nav button[data-tab="days"]');
      await opened(page, "by itself");
      await out(page);
      await page.click("#wrappedBtn");
      await pass(page, 1000);
      await page.click('#nav button[data-tab="days"]');
      await pass(page, 5000);
      assert.equal(await shown(page), false);
    },
  },
  {
    name: "another version goes up while the page shows: its names, pictures and videos take the place of the old ones, and focus stays",
    async run({ page }) {
      const { w } = await phone(page);
      await toPage(page);
      await canPlay(page, "whole");
      await page.focus(way("video"));
      const old = await page.evaluate(() => document.querySelector('#vWrapped [data-what="whole"] img').src);
      await w.publish(NAMED((s) => { s.videoName = "Second film"; s.video.tail = "second cut"; s.cards[0].tail = "x"; }));
      await page.evaluate(() => globalThis.__matTest.store.refresh());
      await soon(page, () => /^Second film/.test(document.querySelector('#vWrapped [data-what="video"]').getAttribute("aria-label")), "its name");
      await canPlay(page, "whole");
      assert.equal(await page.evaluate(() => document.activeElement.dataset.what), "video");
      await soon(page, (old) => { const i = document.querySelector('#vWrapped [data-what="whole"] img'); return i.src !== old && i.naturalWidth > 0; }, "its cover, at an address of its own", old);
      assert.equal(await page.evaluate(() => document.querySelectorAll("#vWrapped .ww-b").length), 3);
      await page.click(way("video"));
      await plays(page);
    },
  },
  {
    name: "a pack with no names, stills or cover, and one with no card's video: plain names, the video's own still, two buttons",
    async run({ page, newPhone }) {
      const { w } = await phone(page, { fixture: load({ change: withClip({ pad: 500000 }) }) });
      const bare = await newPhone();
      await phone(bare, { fixture: load() });
      const { label, poster } = w.live.pack;
      for (const [p, names] of [[page, ["Video, 4 seconds. Watch", label + ", 5 cards. Open", "Video, 3 seconds. Watch"]], [bare, ["Video, 4 seconds. Watch", label + ", 5 cards. Open"]]]) {
        await toPage(p);
        await canPlay(p, "whole");
        assert.deepEqual((await ways(p)).map((x) => x.name), names);
        const src = await p.evaluate(() => [...document.querySelectorAll("#vWrapped .ww-ph img")].map((i) => (i.hidden ? "" : i.getAttribute("src"))));
        assert.equal(src[0], "data:image/jpeg;base64," + poster.data);
        assert.match(src[1], /^blob:/, "the first card's picture");
        if (names[2]) assert.equal(src[2], "", "none of its own: the plain box");
        else assert.ok(await p.evaluate(() => { const [a, b] = [...document.querySelectorAll("#vWrapped .ww-b")].map((n) => n.getBoundingClientRect().width); return Math.abs(a - b) < 1; }), "one alone takes the line");
      }
    },
  },
  {
    name: "a video its card plays in parts is no way in: not on the owner's page, not in the slip of a look-only link that gets it",
    timeout: 50000, // two phones
    async run({ page, newPhone }) {
      const fixture = load({ change: withPlay({ viewer: true }) });
      await phone(page, { fixture });
      await toPage(page);
      await canPlay(page, "whole");
      assert.deepEqual((await ways(page)).map((x) => x.what), ["video", "whole"]);
      const look = await newPhone();
      await phone(look, { viewer: "Nana", to: "all", fixture });
      await soon(look, () => /cards/.test((document.querySelector("#wrappedSlip small") || {}).textContent), "the slip, with what the list says");
      await pass(look, 3000);
      assert.deepEqual((await ways(look, "#wrappedSlip")).map((x) => x.what), ["whole", "video"]);
    },
  },
  {
    name: "a whole video more: its own button under the two, across the line; nothing of it is fetched before a tap, then it says Getting ready, opens by itself, and is in hand",
    timeout: 50000, // videos in real time
    async run({ page }) {
      const fixture = TRY({ pad: 2500000 });
      const { id } = fixture.pack.extra;
      const h = hold(wants(id, 1));
      const { w } = await phone(page, { fixture, gate: h.gate });
      const asked = () => w.log.filter(wants(id)).length;
      await toPage(page);
      await canPlay(page, "whole");
      await until(async () => { await pass(page, 100); return page.evaluate(() => globalThis.__matTest.wrappedWay.standing("c02").ready); }, "all the rest is here");
      await pass(page, 5000);
      assert.equal(asked(), 0, "never by itself");
      const names = (await ways(page)).map((x) => [x.what, x.name]);
      assert.deepEqual(names[3], ["extra", "First try video, 3 seconds. Watch"]);
      assert.deepEqual(names.map(([what]) => what), ["video", "whole", "c02", "extra"]);
      const pic = await page.evaluate(() => { const i = document.querySelector('#vWrapped [data-what="extra"] img'); return [i.hidden, i.getAttribute("src"), i.style.objectPosition]; });
      assert.deepEqual(pic, [false, "data:image/jpeg;base64," + fixture.pack.extra.still.data, "50% 20%"]);
      await page.click(way("extra"));
      await wayIs(page, "extra", "Getting ready");
      await until(async () => { await pass(page, 100); return page.evaluate(() => Number.parseFloat(document.querySelector('#vWrapped [data-what="extra"] .ww-fill i').style.width) > 10); }, "and how far it is");
      // The same button ends the wait: then no more of it is asked for.
      await page.click(way("extra"));
      await wayIs(page, "extra", "0:03");
      h.open();
      w.gate = null;
      await pass(page, 3000);
      const before = asked();
      await pass(page, 5000);
      assert.equal(asked(), before);
      assert.equal(await page.evaluate(() => globalThis.__matTest.wrappedWay.standing("extra").ready), false);
      await page.click(way("extra"));
      await opened(page);
      await plays(page);
      assert.equal(await page.evaluate(() => [...document.querySelectorAll("#wrapped .wt-key")].some((b) => b.textContent === "Done")), true, "by itself: no cards after it");
      await out(page);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.what), "extra");
      const all = w.log.flatMap((r) => (r.args.want || []).filter(([x]) => x === id).map(String));
      assert.equal(new Set(all).size, all.length, "no piece of it twice");
      await page.click(way("extra"));
      assert.equal(await shown(page), true, "in hand: at once");
      await plays(page);
    },
  },
  {
    name: "a tap on another button while the whole video more is on its way lets go of it; one that will not come says so and a tap tries again",
    timeout: 50000, // videos in real time
    async run({ page }) {
      const fixture = TRY({ pad: 900000 });
      const its = wants(fixture.pack.extra.id);
      const { w } = await phone(page, { fixture, gate: (r) => (its(r) ? "server" : undefined) });
      await toPage(page);
      await canPlay(page, "whole");
      await page.click(way("extra"));
      await until(async () => { await pass(page, 1000); return (await ways(page))[3].words.includes("Couldn’t load. Try again"); }, "it says so", 15000);
      w.gate = null;
      const h = hold(its);
      w.gate = h.gate;
      await page.click(way("extra"));
      await wayIs(page, "extra", "Getting ready");
      const before = w.log.filter(its).length;
      await page.click(way("video"));
      await opened(page);
      await plays(page);
      h.open();
      await pass(page, 3000);
      await out(page);
      await pass(page, 3000);
      assert.equal(w.log.filter(its).length, before, "no more of it");
      assert.equal((await ways(page))[3].busy, null);
    },
  },
  {
    name: "the slip offers the whole video more only on a look-only link that may have it: then four in its line, each in its box, and only that is fetched for a tap",
    timeout: 50000, // two phones
    viewport: { width: 360, height: 640 },
    async run({ page, newPhone }) {
      const slip = "#wrappedSlip";
      const four = () => /cards/.test((document.querySelector("#wrappedSlip small") || {}).textContent);
      const fixture = TRY({ viewer: false });
      const { w: none } = await phone(page, { viewer: "Nana", to: "all", fixture });
      await soon(page, four, "the slip, with what the list says");
      assert.deepEqual((await ways(page, slip)).map((x) => x.what), ["whole", "video", "c02"]);
      assert.equal(none.log.some(wants(fixture.pack.extra.id)), false);
      const look = await newPhone();
      const { w } = await phone(look, { viewer: "Nana", to: "all", fixture: TRY() });
      const { id } = w.live.pack.extra;
      await soon(look, four, "the slip, with what the list says");
      assert.deepEqual((await ways(look, slip)).map((x) => x.what), ["whole", "video", "c02", "extra"]);
      const wrong = () => look.evaluate(() => {
        const s = document.getElementById("wrappedSlip");
        const all = [...s.querySelectorAll(".ww-b")].map((b) => b.getBoundingClientRect());
        const out = [...s.querySelectorAll("small")].filter((n) => !n.hidden).filter((n) => { const [r, b] = [n.getBoundingClientRect(), n.closest(".ww-b").getBoundingClientRect()]; return n.scrollWidth > n.clientWidth + 1 || r.right > b.right || r.bottom > b.bottom; }).map((n) => n.textContent);
        return [out, all.every((r) => Math.abs(r.top - all[0].top) < 1), s.scrollWidth > s.clientWidth, s.getBoundingClientRect().height];
      });
      assert.deepEqual(await wrong(), [[], true, false, 62]);
      const h = hold(({ action }) => action === "wrappedPieces");
      w.gate = h.gate;
      for (const what of ["whole", "extra"]) {
        await look.click(way(what, slip));
        await wayIs(look, what, "Getting ready", slip);
        assert.deepEqual(await wrong(), [[], true, false, 62], what);
        if (what === "whole") await look.click(way(what, slip));
      }
      const from = w.log.length;
      h.open();
      await opened(look);
      await plays(look);
      assert.ok(w.log.slice(from).every(wants(id)), "only that one, once it was tapped");
    },
  },
  ...[[360, 640], [390, 844], [320, 568]].map(([width, height]) => ({
    name: "layout with the whole video more, at " + width + " by " + height + ": the third small button as high as the two and as wide as the line",
    viewport: { width, height },
    async run({ page }) {
      await phone(page, { fixture: TRY() });
      await toPage(page);
      await canPlay(page, "whole");
      const at = await page.evaluate(() => {
        const v = document.getElementById("vWrapped");
        const [lead, whole, clip, more] = [...v.querySelectorAll(".ww-b")].map((b) => b.getBoundingClientRect());
        const pics = [...v.querySelectorAll(".ww-two .ww-ph")].map((n) => n.getBoundingClientRect().height);
        const nav = document.getElementById("nav").getBoundingClientRect();
        return {
          high: [whole, clip, more].map((r) => Math.round(r.height)), pics: new Set(pics).size, wide: Math.abs(more.width - lead.width) < 1 && Math.abs(more.left - lead.left) < 1, side: Math.abs(whole.top - clip.top) < 1,
          under: more.top > whole.bottom, sideways: v.scrollWidth > v.clientWidth, by: Math.round(v.scrollHeight - v.clientHeight), clear: more.bottom - (v.scrollHeight - v.clientHeight - v.scrollTop) <= nav.top,
        };
      });
      assert.equal(new Set(at.high).size, 1);
      assert.deepEqual([at.pics, at.wide, at.side, at.under, at.sideways, at.clear], [1, true, true, true, false, true]);
      const by = { 360: 280, 390: 176, 320: 338 }[width];
      assert.ok(Math.abs(at.by - by) <= 12, "it scrolls by " + at.by + ", not " + by);
    },
  })),
  ...[[360, 640], [390, 844], [320, 568]].map(([width, height]) => ({
    name: "layout at " + width + " by " + height + ": everything in its box, also while it waits",
    viewport: { width, height },
    async run({ page }) {
      const fixture = NAMED();
      const h = hold(either(wants(fixture.pack.video.id, 1), wants(fixture.pack.css.id)));
      await phone(page, { fixture, gate: h.gate });
      await toPage(page);
      await wayIs(page, "c02", "0:03");
      const look = () => page.evaluate(() => {
        const v = document.getElementById("vWrapped");
        const wrong = [];
        for (const n of v.querySelectorAll(".ww-tx > *,.ww-go,.ww-wait,.ww-when > *,.set-seal")) {
          if (n.hidden || !n.getClientRects().length) continue;
          const r = n.getBoundingClientRect();
          const box = (n.closest(".ww-cap") || v).getBoundingClientRect();
          if (r.left < box.left - 0.5 || r.right > box.right + 0.5 || (n.closest(".ww-cap") && (r.top < box.top || r.bottom > box.bottom))) wrong.push(n.textContent + " is out of its box");
          if (n.scrollWidth > n.clientWidth + 1 && n.tagName !== "SPAN") wrong.push(n.textContent + " is cut");
        }
        const [lead, whole, clip] = [...v.querySelectorAll(".ww-b")].map((b) => b.getBoundingClientRect());
        if (Math.abs(whole.top - clip.top) > 1 || Math.abs(whole.width - clip.width) > 1 || whole.top < lead.bottom) wrong.push("the two are not side by side under the large one");
        const nav = document.getElementById("nav").getBoundingClientRect();
        return { wrong, sideways: v.scrollWidth > v.clientWidth, under: Math.round(v.scrollHeight - v.clientHeight), clear: clip.bottom + (v.scrollTop - (v.scrollHeight - v.clientHeight)) <= nav.top };
      });
      const a = await look();
      assert.deepEqual([a.wrong, a.sideways, a.clear], [[], false, true]);
      if (width === 390) assert.equal(a.under, 0, "no scrolling");
      if (width === 360) assert.ok(a.under <= 95, "it scrolls by " + a.under);
      for (const what of ["video", "whole", "c02"]) {
        await page.evaluate((what) => document.querySelector('#vWrapped [data-what="' + what + '"]').click(), what);
        if (what === "c02") break;
        await soon(page, () => !!document.querySelector('#vWrapped [aria-busy="true"]'), "it waits");
        assert.deepEqual((await look()).wrong, [], what);
      }
    },
  })),
  {
    name: "the bar with the Photos key, 360 wide: every key where it was with Tickets, and as wide",
    viewport: { width: 360, height: 640 },
    async run({ page, newPhone }) {
      const seed = { photoDesk: { frames: [[1, "2037-12-12", "", "A cat on a wall"]], off: false } };
      await phone(page, { seed });
      const other = await newPhone();
      await other.setViewportSize({ width: 360, height: 640 });
      await phone(other, { seed, own: "Aron" });
      const boxes = async (p, key) => {
        await soon(p, (key) => !document.getElementById("photosBtn").hidden && !document.getElementById(key).hidden, "both keys", key);
        return p.evaluate(() => [...document.querySelectorAll("#nav button")].filter((b) => b.getClientRects().length).map((b) => {
          const r = b.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(b);
          return { key: b.dataset.tab || b.id, left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), fits: range.getBoundingClientRect().width <= r.width };
        }));
      };
      const [a, b] = [await boxes(page, "wrappedBtn"), await boxes(other, "ticketsBtn")];
      assert.deepEqual(a.map((x) => x.key), ["days", "wrapped", "ring", "money", "photosBtn"]);
      assert.deepEqual(a.map((x) => ({ ...x, key: "" })), b.map((x) => ({ ...x, key: "" })));
      assert.ok(a.every((x) => x.fits), JSON.stringify(a));
      await toPage(page);
      assert.equal(await visible(page, "sealWrapped"), true, "Settings is in the page's head");
      await openSettings(page);
      await page.keyboard.press("Escape");
      await until(() => page.evaluate(() => document.activeElement.id === "sealWrapped"), "and focus comes back to it");
    },
  },
  {
    name: "less motion: the fill does not slide",
    async run({ page }) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const fixture = NAMED();
      await phone(page, { fixture, gate: hold(wants(fixture.pack.video.id)).gate });
      await toPage(page);
      await page.click(way("video"));
      await soon(page, () => !!document.querySelector('#vWrapped [aria-busy="true"]'), "it waits");
      assert.ok(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector("#vWrapped .is-wait .ww-fill i")).transitionDuration)) < 0.001);
    },
  },
  {
    name: "a look-only link: the slip above the foot line, once it has been seen; only the list is fetched for it, the rest on a tap",
    viewport: { width: 360, height: 640 },
    async run({ page }) {
      const { w } = await phone(page, { viewer: "Nana", to: "all" });
      const slip = "#wrappedSlip";
      await soon(page, () => document.querySelectorAll("#wrappedSlip .ww-b").length === 3 && /cards/.test(document.querySelector("#wrappedSlip small").textContent), "the slip, with what the list says");
      await pass(page, 3000);
      assert.deepEqual([w.asked("wrapped"), w.asked("wrappedPieces")], [1, 0]);
      const n = (await ways(page, slip)).map((x) => [x.what, x.name]);
      const cards = w.live.pack.cards.filter((c) => c.viewer).length;
      // Behind another app a tap's fetching stops; back, there is the list again, from memory.
      const h0 = hold(({ action }) => action === "wrappedPieces");
      w.gate = h0.gate;
      await page.click(way("video", slip));
      await wayIs(page, "video", "Getting ready", slip);
      await hide(page, true);
      const before = w.asked();
      h0.open();
      await pass(page, 3000);
      await hide(page, false);
      await pass(page, 3000);
      assert.equal(w.asked(), before);
      assert.deepEqual((await ways(page, slip)).map((x) => x.busy), [null, null, null]);
      w.gate = null;
      assert.deepEqual(n, [["whole", w.live.pack.label + ", " + cards + " cards. Open"], ["video", "Paper film, 4 seconds. Play"], ["c02", "Kite film video, 3 seconds. Play"]]);
      const at = await page.evaluate(() => {
        const s = document.getElementById("wrappedSlip").getBoundingClientRect();
        const line = document.getElementById("vwLine").getBoundingClientRect();
        const out = [...document.querySelectorAll("#wrappedSlip :is(b,small)")].filter((n) => !n.hidden && n.getBoundingClientRect().right > n.closest(".ww-b").getBoundingClientRect().right).map((n) => n.textContent);
        return { over: s.bottom >= line.top && s.bottom - 7 <= line.top, wide: [s.left, innerWidth - s.right], out, group: document.getElementById("wrappedSlip").getAttribute("aria-label"), pic: document.querySelector("#wrappedSlip img").getAttribute("src").slice(0, 5), bar: document.getElementById("nav").getClientRects().length };
      });
      assert.deepEqual(at, { over: true, wide: [10, 10], out: [], group: w.live.pack.label, pic: "data:", bar: 0 });
      const h = hold(({ action }) => action === "wrappedPieces");
      w.gate = h.gate;
      await page.click(way("c02", slip));
      await wayIs(page, "c02", "Getting ready", slip);
      h.open();
      await opened(page);
      await plays(page);
      const only = new Set(w.log.flatMap((r) => (r.args.want || []).map(([id]) => id)));
      assert.deepEqual([...only], [w.live.pack.video.id, w.live.pack.cards[1].clip.id]);
      await out(page);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.what), "c02");
      await page.click(way("whole", slip));
      await opened(page, "the whole");
    },
  },
  {
    name: "turned on its side the page is a column beside the rail; on a tablet on its side it stands in the Days pane, and the Days key leads back",
    viewport: { width: 844, height: 390 },
    async run({ page, newPhone }) {
      await phone(page);
      await toPage(page);
      await wayIs(page, "c02", "0:03");
      assert.equal(await page.evaluate(() => { const v = document.getElementById("vWrapped"); return v.scrollWidth <= v.clientWidth && document.querySelector("#vWrapped .ww-lead").getBoundingClientRect().right <= document.getElementById("nav").getBoundingClientRect().left; }), true);
      const tablet = await newPhone();
      await tablet.setViewportSize({ width: 1180, height: 820 });
      await tablet.addInitScript(() => { Object.defineProperty(navigator, "platform", { get: () => "iPad" }); Object.defineProperty(navigator, "maxTouchPoints", { get: () => 5 }); });
      await phone(tablet);
      await toPage(tablet);
      assert.deepEqual([await visible(tablet, "vMoney"), await visible(tablet, "vDays")], [true, false]);
      await tablet.click('#nav button[data-tab="days"]');
      await until(() => visible(tablet, "vDays"), "Days is back");
    },
  },
];
