// The optional section over the whole app (js/wrapped.js, js/views/wrapped.js):
// it opens by itself once, the video arrives in pieces and plays with sound, the
// cards follow, and whatever goes wrong the app is there. Its content is
// tests/fixtures/wrapped/ (invented), put up on the real backend in memory.
//
// It opens by itself only once nothing in it has to wait; what the opening screen
// does while things are still coming is seen by opening it by hand (byHand).
//
// The page's clock is paused (helpers.cjs open), so what waits on a timer or a
// frame is moved on by `soon`; the video itself runs in real time.

const assert = require("node:assert/strict");
const { NOON12, WITH_PLAN, makeBackend, open, until, advance, atRest, refusedAMinuteAgo, watchPlays, telling } = require("./helpers.cjs");
const { desk, load, withClip } = require("../fixtures/wrapped/fixture.cjs");

const TAKE = "#wrapTake";

// A phone on its own link, the section on at `to`. gate: the desk's (fixture.cjs), which then answers one piece a request.
async function phone(page, { to = "owner", own = "Mika", viewer = null, fixture = load(), gate = null, plain = !!gate, answered = null, ...opts } = {}) {
  const backend = opts.backend || makeBackend({ ...WITH_PLAN, wrapped: {} }, { now: NOON12 });
  const w = backend.wrapped || (backend.wrapped = desk(backend, fixture, { to }));
  if (gate) w.gate = gate;
  if (plain) w.plain = true;
  if (answered) w.answered = answered;
  // What the player did, and where it stood: it was once read at 0 with the cards on (GitHub, 2026-12-24: a piece
  // given to the browser twice), so a failure says all of it.
  await page.addInitScript(() => {
    // Every press and tap that reached the page, and what it met: one that was lost on the way can be told from one
    // the cards did nothing with.
    window.__taps = [];
    for (const type of ["pointerdown", "pointerup", "pointercancel", "click"]) {
      window.addEventListener(type, (e) => window.__taps.push([type, Math.round(e.clientX), Math.round(e.clientY), Math.round(performance.now()), String(e.composedPath()[0].className || e.composedPath()[0].tagName)].join("|")), true);
    }
    // No head start (its own cases: wrappedtab.e2e.cjs): what a visit asks for is then what is tapped.
    Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } });
    window.__film = [];
    for (const type of ["ended", "error", "emptied", "seeking", "waiting", "playing"]) {
      window.addEventListener(type, (e) => {
        const v = e.target;
        if (v instanceof HTMLVideoElement) window.__film.push([type, Number(v.currentTime.toFixed(2)), v.error ? v.error.code + " " + v.error.message : ""].join("|"));
      }, true);
    }
  });
  await open(page, { ...opts, backend, own: viewer ? null : own, viewer });
  return { backend, w };
}
// Waits for `check` in the page, moving the page's own clock on a little each time it looks.
const soon = (page, check, message, { arg, step = 100, timeout = 10000 } = {}) =>
  until(async () => {
    await page.clock.runFor(step);
    return page.evaluate(check, arg);
  }, message, timeout);
const mode = (page, m, message = "the opening screen is at " + m) => soon(page, (want) => !document.getElementById("wrapped").hidden && document.querySelector("#wrapTake")?.dataset.mode === want, message, { arg: m }); // on the screen, not only made ready
const showing = (page) => page.evaluate(() => {
  const host = document.getElementById("wrapped");
  const phone = document.getElementById("phone");
  const all = [!host.hidden, phone.inert, phone.classList.contains("wrapped-open")];
  if (new Set(all).size !== 1) throw new Error("half open: shown " + all[0] + ", inert " + all[1] + ", class " + all[2]);
  return all[0];
});
const opens = (page, message = "it opens by itself") => until(async () => {
  await page.clock.runFor(100);
  return showing(page);
}, message, 10000);
const closed = (page, message = "it closes") => until(async () => !(await showing(page)), message);
// The app's first load is in and what it sets off has run.
const settled = (page) => until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.started === true), "the app has started");
const works = async (page) => {
  assert.equal(await showing(page), false);
  await page.click("#youBtn");
  await until(() => page.evaluate(() => document.getElementById("phone").classList.contains("you-open")), "the app answers a tap");
};
const film = (page) => page.evaluate(() => {
  const v = document.querySelector("#wrapFrame video");
  return { muted: v.muted, paused: v.paused, at: v.currentTime, ended: v.ended };
});
// The times it stood at when it ended, and everything it did (for the message).
const ends = async (page) => {
  const did = await page.evaluate(() => window.__film);
  return { at: did.filter((x) => x.startsWith("ended|")).map((x) => Number(x.split("|")[1])), did: did.join(", ") };
};
// Waits for the video, the page's own clock going along with it (the player looks after it once a second).
const runs = (page, check, message) => until(async () => {
  await page.clock.runFor(40);
  return check(await film(page));
}, message, 10000);
// The browser has the first video's picture, the page's clock standing meanwhile. Play wakes after 1.5 s of that clock
// even where the browser has not opened the video (OPEN_ANYWAY_MS), and one here is less than one real second: on a
// slow GitHub Mac Play was pressed on nothing, and the ten seconds for playing to its end were over before it had a
// picture (2026-12-26, run 51927196587: 0:00, and only the still; the same with its first piece taken in 8 s late).
const opensFilm = (page) => until(() => page.evaluate(() => document.querySelector("#wrapFrame video").readyState >= 2), "the browser has opened the video", 25000);
// It has played all there is and says so. The clock no faster than the video, which plays in real time: on that clock a
// piece is given up for good (17 s of tries), and with it this moment, for the cards.
const ranOut = (page, message = "it has run out") => soon(page, () => document.querySelector("#wrapBar .wt-clock").firstChild.textContent === "Getting the video", message, { step: 40 });
// A key of the player's: its bar is brought back first, as a tap on the picture does.
const press = async (page, n) => {
  await page.evaluate(() => document.getElementById("wrapFrame").click());
  await page.click("#wrapBar button:nth-of-type(" + n + ")");
};
const words = (page) => page.evaluate(() => Object.fromEntries([["line", ".wt-load .wt-line"], ["num", "#wrapNum"], ["note", "#wrapNote"]].map(([k, q]) => [k, document.querySelector(q).textContent])));
// The cards: in a shadow root of their own. `cards(page, fn, arg)` runs fn(root, arg) in the page.
const cards = (page, fn, arg) => page.evaluate("(" + fn + ")(document.getElementById('wrapCards').shadowRoot, " + (JSON.stringify(arg) || "undefined") + ")");
const on = (page) => page.evaluate(() => {
  const host = document.getElementById("wrapCards");
  const card = host && !host.closest("[hidden]") && host.shadowRoot && host.shadowRoot.querySelector(".card.on");
  return card ? card.className.replace(/ ?\b(card|on)\b ?/g, "") : null;
});
const onCard = (page, name) => soon(page, (want) => !!document.getElementById("wrapCards")?.shadowRoot?.querySelector(".card.on." + want), "the card " + name + " is on", { arg: name });
// Where the clear button over the cards' X is not where the X is: [] when it is.
const wayOut = (page) => page.evaluate(() => {
  const [x, out] = [document.getElementById("wrapCards").shadowRoot.querySelector(".x"), document.getElementById("wrapOut")].map((n) => n && n.getBoundingClientRect());
  return !out ? ["there is none"] : ["left", "top", "width", "height"].filter((k) => !x.width || Math.abs(x[k] - out[k]) > 0.5);
});
const go = (page, i, step = 0) => page.evaluate(([i, step]) => globalThis.__matTest.wrapped.go(i, step), [i, step]);
const at = (page) => page.evaluate(() => globalThis.__matTest.wrapped.state());
// Everything the page has set moving for `ms` has run.
const pass = (page, ms) => page.clock.runFor(ms);
const right = (page) => page.mouse.click(300, 500);
const left = (page) => page.mouse.click(40, 500);
// Straight to the cards of a fresh phone.
async function toCards(page, opts) {
  const got = await phone(page, opts);
  await mode(page, "first");
  await page.click("#wrapSkip");
  await onCard(page, "opener");
  await pass(page, 1000);
  return got;
}
// Whether it was seen, and where on the phone anything of it is stored: its name, its version, its pieces' ids.
const held = (page, w) => page.evaluate(async (marks) => {
  const found = [];
  // Its bytes as text, wherever they lie in it.
  const latin = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return s; };
  const textOf = (x) => {
    if (x instanceof ArrayBuffer) return latin(new Uint8Array(x));
    if (ArrayBuffer.isView(x)) return latin(new Uint8Array(x.buffer, x.byteOffset, x.byteLength));
    if (x && typeof x === "object") return Object.entries(x).map(([k, v]) => k + " " + textOf(v)).join(" ");
    return String(x);
  };
  const look = (where, value) => {
    const text = textOf(value);
    if (marks.some((m) => text.includes(m))) found.push(where);
  };
  for (const [name, store] of [["localStorage", localStorage], ["sessionStorage", sessionStorage]]) {
    for (let i = 0; i < store.length; i++) look(name + " " + store.key(i), store.getItem(store.key(i)));
  }
  for (const { name } of await indexedDB.databases()) {
    if (name === "mat-wrapped") found.push("database mat-wrapped");
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open(name);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    for (const store of db.objectStoreNames) {
      const [keys, values] = await Promise.all(["getAllKeys", "getAll"].map((all) => new Promise((resolve, reject) => {
        const r = db.transaction(store).objectStore(store)[all]();
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      })));
      look("database " + name + "/" + store, [keys, values]);
    }
    db.close();
  }
  for (const name of await caches.keys()) {
    look("cache " + name, (await (await caches.open(name)).keys()).map((r) => r.url));
  }
  return { seen: localStorage.getItem("mat.wrappedSeen"), found };
}, [w.live.pack.label, w.live.pack.v, w.live.pack.video.id, w.live.pack.css.id]);
const again = async (page) => {
  await page.reload();
  await settled(page);
  await pass(page, 500);
};
// Seen before (`seen` in open's storage), so nothing is fetched until it is opened from its row.
const SEEN = { storage: { "mat.wrappedSeen": "1" } };
async function byHand(page, opts) {
  const got = await phone(page, { ...SEEN, ...opts });
  await settled(page);
  await openRow(page);
  return got;
}
const settingsRow = (page) => page.evaluate(() => {
  const row = document.getElementById("setWrapped");
  return row.hidden ? null : document.getElementById("setWrappedL").textContent;
});
const openRow = async (page) => {
  await page.click("#youBtn");
  await atRest(page, "#you");
  await page.click("#setWrapped");
  await until(() => showing(page), "its row opens it");
};
// What a new version's worker sends (update.e2e.cjs).
const announce = (page) => page.evaluate(() => new Promise((resolve) => {
  const ch = new MessageChannel();
  ch.port1.onmessage = () => resolve(true);
  navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "mat-new-version" }, ports: [ch.port2] }));
}));
// A gate that lets `free` requests through and holds the rest until open(), then answers them `as` (a fault's
// name, or nothing: as usual).
function hold(free, as) {
  let go;
  const shut = new Promise((r) => (go = r));
  const gate = async ({ n }) => {
    if (n <= free) return undefined;
    await shut;
    return as;
  };
  return { gate, open: () => go() };
}

// The same, let through one at a time: let(n) answers the first n.
function drip(free) {
  let most = free;
  const held = [];
  const gate = ({ n }) => (n > most ? new Promise((r) => held.push([n, () => r(undefined)])) : undefined);
  return { gate, let: (n) => {
    most = n;
    for (const [k, go] of held.splice(0)) if (k <= n) go(); else held.push([k, go]);
  } };
}
// What the page makes addresses of, and the buffers the video goes into.
const watchVideo = (page, { without = [], refuse = false, nudge = false, drop = 0 } = {}) => page.addInitScript(({ without, refuse, nudge, drop }) => {
  // An iPhone has the managed kind only.
  if (without.includes("MediaSource") && !without.includes("ManagedMediaSource") && !globalThis.ManagedMediaSource) without = [];
  const kinds = ["MediaSource", "ManagedMediaSource"].map((name) => globalThis[name]).filter(Boolean);
  for (const name of without) delete globalThis[name];
  globalThis.__made = [];
  globalThis.__buffers = [];
  const make = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (x) => {
    globalThis.__made.push(x instanceof Blob ? x.type : x.constructor.name);
    return make(x);
  };
  const done = new Set();
  for (const kind of kinds) {
    let on = kind.prototype;
    while (on && !Object.hasOwn(on, "addSourceBuffer")) on = Object.getPrototypeOf(on);
    if (!on || done.has(on)) continue;
    done.add(on);
    const add = on.addSourceBuffer;
    on.addSourceBuffer = function (...args) {
      const b = add.apply(this, args);
      globalThis.__buffers.push(b);
      // The buffer is free again, and has not yet said so: the player is asked for more just then.
      if (nudge) b.addEventListener("update", () => this.dispatchEvent(new Event("startstreaming")));
      // The browser lets go of the source while it takes in piece number `drop`, and its updateend never comes.
      const append = b.appendBuffer;
      let given = 0;
      if (drop) {
        b.addEventListener("updateend", (e) => { if (given >= drop) e.stopImmediatePropagation(); });
        b.appendBuffer = function (bytes) {
          append.call(this, bytes);
          if (++given !== drop) return;
          const v = document.querySelector("#wrapFrame video");
          v.removeAttribute("src");
          v.load();
        };
      }
      if (refuse) b.appendBuffer = () => { throw new DOMException("no", "InvalidStateError"); };
      return b;
    };
  }
}, { without, refuse, nudge, drop });
// Hides the app, or brings it back, as the browser would.
const hide = (page, yes) => page.evaluate((yes) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (yes ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, yes);

// ---- a card's own video: the folder card's (fixture.cjs withClip) ----
const CLIP = (more) => load({ change: withClip({ pad: 1000000, ...more }) }); // three pieces
const asksClip = ({ pack }, from = 0) => ({ args }) => (args.want || []).some(([id, n]) => id === pack.cards[1].clip.id && n >= from);
// The addresses made for such videos.
const watchClips = (page) => page.addInitScript(() => {
  globalThis.__clips = [];
  const make = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (x) => {
    const url = make(x);
    if (x instanceof Blob && x.type === "video/mp4") globalThis.__clips.push({ url });
    return url;
  };
});
const clip = (page) => page.evaluate(() => {
  const root = document.getElementById("wrapCards").shadowRoot;
  const card = root.querySelector(".card.on");
  const [v, b, time] = ["video", "[data-act=clip]", ".wv-time"].map((q) => card.querySelector(q));
  const { at, step } = globalThis.__matTest.wrapped.state();
  return {
    at, step, state: card.dataset.clip || "", videos: root.querySelectorAll("video").length, inSlot: !!v && v.parentNode.classList.contains("wv-slot"),
    words: b && b.textContent, name: b && b.getAttribute("aria-label"), asleep: b && b.disabled, time: time && time.textContent, bar: Number.parseFloat(root.querySelectorAll(".segs b")[at].style.width),
    now: v && v.currentTime, muted: v && v.muted, paused: v && v.paused, got: card.style.getPropertyValue("--got"),
  };
});
const clipIs = (page, state) => until(async () => {
  await page.clock.runFor(100);
  return (await clip(page)).state === state;
}, "the card's own video is at " + state, 15000);
const clipRuns = (page, from = 0) => until(async () => (await clip(page)).now > from + 0.2, "it plays", 10000);
const middleOf = (page, q) => cards(page, (root, q) => { const r = root.querySelector(".card.on " + q).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, q);
const tapClip = async (page, act = "clip") => page.mouse.click(...(await middleOf(page, "[data-act=" + act + "]")));
// Every address made for a video in one piece, and every one let go.
const watchFiles = (page) => page.addInitScript(() => {
  const [make, drop] = [URL.createObjectURL.bind(URL), URL.revokeObjectURL.bind(URL)];
  globalThis.__files = [];
  globalThis.__gone = [];
  URL.createObjectURL = (b) => {
    const url = make(b);
    if (b.type === "video/mp4") globalThis.__files.push(url);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    globalThis.__gone.push(url);
    drop(url);
  };
});
const files = (page) => page.evaluate(() => globalThis.__files.map((x) => (globalThis.__gone.includes(x) ? "gone" : "kept")));
// Put down: no player has its address any more. However often it was played there was only the one, kept as long as
// the file is in hand ("a video's file has one address").
const letGo = (page) => soon(page, () => {
  const players = [document, document.getElementById("wrapCards")?.shadowRoot].flatMap((root) => (root ? [...root.querySelectorAll("video")] : []));
  return globalThis.__clips.length === 1 && !players.some((v) => v.getAttribute("src") === globalThis.__clips[0].url);
}, "it is put down, and had one address");

// What the screen was at the moment it appeared, each time, and every state the opening screen has been in.
const watchOpening = (page) => page.addInitScript(() => {
  globalThis.__opened = [];
  globalThis.__modes = [];
  document.addEventListener("DOMContentLoaded", () => new MutationObserver((list) => {
    const take = document.getElementById("wrapTake");
    if (take) globalThis.__modes.push(take.dataset.mode);
    if (!list.some((m) => m.attributeName === "hidden" && m.target.id === "wrapped" && !m.target.hidden)) return;
    const v = document.querySelector("#wrapFrame video");
    globalThis.__opened.push({ mode: take.dataset.mode, play: !document.getElementById("wrapPlay").disabled, cards: !!document.getElementById("wrapCards"), ink: take.classList.contains("has-ink"), sound: !v.muted });
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["hidden", "data-mode"] }));
});
// Run in the page: whether it is all here (js/wrapped.js standing).
const ready = () => globalThis.__matTest.wrappedWay.standing("whole").ready;
// It is under way, with nothing on the screen: the page's own clock goes along (it waits for the app's requests).
const fetching = (page, w) => until(async () => {
  await page.clock.runFor(100);
  return w.asked("wrappedPieces") > 1;
}, "it is being fetched");
const eight = () => load({ change: (s) => { s.video.pad = 3000000; } }); // eight pieces, half a second in each
const eightMore = (tail) => load({ change: (s) => { s.video.pad = 3000000; s.video.tail = tail; s.video.file = "v.mp4"; } }); // another version of it
const videoPieces = (w) => w.log.flatMap((r) => (r.args.want || []).filter(([id]) => id === w.live.pack.video.id)).length;

// Opened from its row to the first card, with `css` among the content's own styles, before the player's -> where the X is.
async function openedWith(page, css) {
  await openRow(page);
  await mode(page, "first");
  await page.click("#wrapSkip");
  await onCard(page, "opener");
  await pass(page, 1000);
  const x = await cards(page, (root) => { const r = root.querySelector(".x").getBoundingClientRect(); return { left: r.left, middle: [r.left + r.width / 2, r.top + r.height / 2] }; });
  await cards(page, (root, css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    root.adoptedStyleSheets = [root.adoptedStyleSheets[0], sheet, ...root.adoptedStyleSheets.slice(1)];
  }, css || "p{}");
  await go(page, 0);
  return x;
}

module.exports = [
  {
    name: "opened by hand it covers the app at once, the figures move, and Play wakes",
    async run({ page }) {
      const h = hold(2);
      const { w } = await byHand(page, { gate: h.gate });
      await until(async () => /^0\.4 of 0\.8 MB$/.test((await words(page)).num), "the figures are there");
      const { line, note } = await words(page);
      assert.deepEqual([line, note], ["Getting the video", ""]);
      const at = () => page.evaluate(() => Number(document.querySelector("#wrapInk line").getAttribute("y1")));
      const before = await at();
      assert.equal(await page.evaluate(() => document.getElementById("wrapPlay").disabled), true);
      const box = await page.evaluate(() => {
        const r = document.getElementById("wrapped").getBoundingClientRect();
        const on = document.elementFromPoint(innerWidth / 2, innerHeight - 10);
        return { whole: r.width === innerWidth && r.height === innerHeight, over: document.getElementById("wrapped").contains(on), inside: document.getElementById("wrapped").contains(document.activeElement), label: document.getElementById("wrapped").getAttribute("aria-label") };
      });
      assert.deepEqual(box, { whole: true, over: true, inside: true, label: w.live.pack.label });
      h.open();
      await mode(page, "first");
      assert.ok((await at()) > before, "the ink came down");
      assert.equal(await page.evaluate(() => document.getElementById("wrapPlay").disabled), false);
      assert.equal(await page.evaluate(() => document.querySelector("#wrapPaper mask .wt-word").textContent), w.live.pack.title.word);
      await soon(page, () => {
        const v = document.querySelector("#wrapFrame video");
        return !v.paused && v.muted && v.currentTime > 0;
      }, "the silent video runs in the letters");
    },
  },
  {
    name: "Play: the page opens into the video, with sound, and it runs to its end",
    async run({ page }) {
      await phone(page);
      await mode(page, "first");
      await page.click("#wrapPlay");
      await mode(page, "play");
      await runs(page, (f) => f.at > 0.2, "the video runs");
      assert.equal((await film(page)).muted, false);
      await press(page, 1);
      await until(async () => (await film(page)).paused, "Pause");
      await press(page, 2);
      assert.equal((await film(page)).muted, true);
      await press(page, 1);
      await onCard(page, "opener");
      assert.equal(await cards(page, (root) => root.querySelectorAll(".segs i").length), 5);
      assert.equal((await film(page)).paused, true);
    },
  },
  {
    name: "the cards: every state by its number, counts, late lines, the pick, the way back, Watch again",
    async run({ page }) {
      await toCards(page);
      // The owner's own card comes first of the people's: opener, stepper, folder, chooser, closer.
      assert.deepEqual(await at(page), { at: 0, step: 0, n: 5 });
      assert.equal(await cards(page, (root) => root.querySelector(".opener .n").textContent), "12.5 km");
      assert.equal(await cards(page, (root) => root.querySelector("[role=status]").textContent), "Card 1 of 5");
      await right(page);
      assert.equal(await on(page), "stepper");
      const shown = () => cards(page, (root) => [...root.querySelectorAll(".card.on [data-i]")].map((n) => (n.classList.contains("shown") ? "1" : "0") + (n.classList.contains("cur") ? "*" : "")).join(" "));
      assert.equal(await shown(), "1 0 0 0");
      await right(page);
      assert.equal(await shown(), "1 1* 0 0");
      await right(page);
      await right(page);
      assert.equal(await shown(), "1 1 1 1*");
      await left(page);
      assert.equal(await shown(), "1 1 1* 0");
      await go(page, 2);
      const late = () => cards(page, (root) => { const n = root.querySelector(".card.on [data-late]"); return [n.textContent, n.querySelectorAll("br").length]; });
      assert.deepEqual([await on(page), await late()], ["folder", ["200", 0]]);
      await go(page, 2, 1);
      assert.deepEqual(await late(), ["1,234", 1]);
      await left(page);
      await left(page);
      assert.equal(await on(page), "stepper", "back from the first step is the card before");
      // The pick: a tap on a face shows the answer; a tap after it is a plain tap.
      await go(page, 3);
      const face = async (i) => {
        const b = await cards(page, (root, i) => { const r = root.querySelectorAll(".card.on .face")[i].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, i);
        await page.mouse.click(...b);
      };
      assert.equal(await cards(page, (root) => root.querySelector(".chooser .fact").textContent), "Who folded the <b>whale</b>?", "text stays text");
      await face(0);
      assert.deepEqual([await on(page), (await at(page)).step], ["chooser", 1]);
      assert.deepEqual(await cards(page, (root) => [...root.querySelectorAll(".card.on .face")].map((f) => f.classList.contains("picked"))), [true, false]);
      await face(1);
      // A tap is a tap again: on to the last card, its quick pictures first; a tap past it does nothing.
      assert.equal(await cards(page, (root) => root.querySelector(".burst").style.display), "block");
      await right(page);
      await onCard(page, "closer");
      await right(page);
      assert.deepEqual(await at(page), { at: 4, step: 0, n: 5 });
      assert.deepEqual(await cards(page, (root) => [...root.querySelectorAll(".closer button")].map((b) => b.textContent)), ["Watch again"], "a button for something that is not there is left out");
      // Watch again: from the start, with sound; then the cards from the first.
      await page.evaluate(() => document.getElementById("wrapCards").shadowRoot.querySelector("[data-act=again]").scrollIntoView());
      const again = await cards(page, (root) => { const r = root.querySelector("[data-act=again]").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
      await page.mouse.click(...again);
      await mode(page, "play");
      await runs(page, (f) => f.at > 0.1, "it plays");
      assert.equal((await film(page)).muted, false);
      await press(page, 3);
      await onCard(page, "opener");
      // The keys.
      await page.keyboard.press("ArrowRight");
      assert.equal(await on(page), "stepper");
      await page.keyboard.press("Space");
      assert.equal((await at(page)).step, 1);
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      assert.equal(await on(page), "opener");
      // The cards' own X.
      const x = await cards(page, (root) => { const r = root.querySelector(".x").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
      await page.mouse.click(...x);
      await closed(page);
      await works(page);
    },
  },
  {
    name: "a count runs up and a picture grows into the next card's place",
    async run({ page }) {
      await phone(page);
      await mode(page, "first");
      await page.click("#wrapSkip");
      await until(async () => (await on(page)) === "opener", "the first card is on");
      const n = () => cards(page, (root) => Number.parseFloat(root.querySelector(".opener [data-count]").textContent));
      await pass(page, 200);
      const early = await n();
      assert.ok(early >= 3 && early < 12.5, "on its way: " + early);
      await pass(page, 1000);
      assert.equal(await n(), 12.5);
      const ghost = await cards(page, (root) => {
        root.querySelector(".stage").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 300, clientY: 500, detail: 1 }));
        return !!root.querySelector(".ghost img");
      });
      assert.equal(ghost, true);
      await until(() => cards(page, (root) => !root.querySelector(".ghost")), "and it is put down");
    },
  },
  {
    name: "the video plays while it arrives: Play wakes before the last piece; when it runs out it says so, and goes on by itself two pieces later",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      const d = drip(3); // the list and two pieces
      const { w } = await byHand(page, { fixture: eight(), gate: d.gate });
      await mode(page, "first");
      assert.ok(videoPieces(w) < 8, "not all of it has been asked for");
      await opensFilm(page);
      await page.click("#wrapPlay");
      await mode(page, "play");
      const clock = () => page.evaluate(() => document.querySelector("#wrapBar .wt-clock").firstChild.textContent);
      await soon(page, () => document.querySelector("#wrapBar .wt-clock").firstChild.textContent === "Getting the video", "it has run out");
      const { at: place, paused } = await film(page);
      assert.ok(place > 0.5 && place < 2.5, "where the second piece ends: " + place);
      assert.equal(paused, false, "it is not the reader's pause");
      const bar = await page.evaluate(() => {
        const r = document.getElementById("wrapBar").getBoundingClientRect();
        const keys = [...document.querySelectorAll("#wrapBar button")].map((b) => b.getBoundingClientRect());
        const words = document.querySelector("#wrapBar .wt-clock").getBoundingClientRect();
        return { in: r.left >= 0 && r.right <= innerWidth && keys.every((k) => k.right <= innerWidth), apart: words.right <= keys[0].left, lines: Math.round(words.height / 16) };
      });
      assert.deepEqual(bar, { in: true, apart: true, lines: 2 });
      await until(() => page.evaluate(() => getComputedStyle(document.getElementById("wrapBar")).opacity === "1"), "the keys are back, had they faded");
      // One more is not enough.
      d.let(4);
      await until(() => videoPieces(w) >= 5, "the next is on its way");
      await pass(page, 500);
      assert.equal(await clock(), "Getting the video");
      d.let(5);
      await runs(page, (f) => f.at > place + 0.3, "it goes on");
      assert.match(await clock(), /^\d:\d\d$/);
      d.let(Infinity);
      await onCard(page, "opener");
      const { at: end, did } = await ends(page);
      assert.ok(end.length === 1 && end[0] > 3.9, "to its end, once: " + did);
    },
  },
  {
    name: "Safari now and then does not say that the video has run out: it is noticed within a second or two all the same",
    async run({ page }) {
      await page.addInitScript(() => window.addEventListener("waiting", (e) => e.stopImmediatePropagation(), true));
      const d = drip(3);
      await byHand(page, { fixture: eight(), gate: d.gate });
      await mode(page, "first");
      await opensFilm(page);
      await page.click("#wrapPlay");
      await mode(page, "play");
      await soon(page, () => document.querySelector("#wrapBar .wt-clock").firstChild.textContent === "Getting the video", "it says so");
      d.let(Infinity);
      await onCard(page, "opener");
      const { at: end, did } = await ends(page);
      assert.equal(end.length, 1, "it went on, to its end: " + did);
    },
  },
  {
    name: "a piece that lands just as the one before is taken in: none is given to the browser twice, and it plays to its end",
    async run({ page }) {
      await watchVideo(page, { nudge: true });
      await phone(page, { fixture: eight() });
      await mode(page, "first");
      await page.click("#wrapPlay");
      await mode(page, "play");
      await onCard(page, "opener");
      const { at: end, did } = await ends(page);
      assert.equal(end.length, 1, "to its end: " + did);
      assert.equal(await page.evaluate(() => globalThis.__made.includes("video/mp4")), false, "and never as a whole file instead");
    },
  },
  {
    name: "the browser lets go of the video in the middle of a piece and never says that it is done with it: the whole file instead",
    async run({ page }) {
      await watchVideo(page, { drop: 2 });
      await phone(page, { fixture: eight() });
      await soon(page, () => globalThis.__made.includes("video/mp4") && !document.getElementById("wrapPlay").disabled, "Play wakes on the whole file");
      assert.equal(await page.evaluate(() => globalThis.__buffers.length), 1);
      await mode(page, "first");
      await page.click("#wrapPlay");
      await mode(page, "play");
      await runs(page, (f) => f.at > 0.3, "it plays");
    },
  },
  {
    name: "Skip and the X work while it has run out; a piece that fails for good then leads to the cards",
    timeout: 50000, // videos played for real on more than one phone: 20 to 30 s on a slow GitHub Mac (run 51833655570)
    async run({ page, newPhone }) {
      const fixture = eight();
      const id = fixture.pack.video.id;
      const gate = ({ action, args }) => (action === "wrappedPieces" && args.want.some(([a, n]) => a === id && n > 1) ? "network" : undefined);
      const { backend } = await byHand(page, { fixture, gate });
      const out = async (p) => {
        await mode(p, "first");
        await opensFilm(p);
        await p.click("#wrapPlay");
        await mode(p, "play");
      };
      await out(page);
      await soon(page, () => !!document.getElementById("wrapCards")?.shadowRoot?.querySelector(".card.on.opener"), "the cards, by themselves", { step: 500, timeout: 15000 });
      const second = await newPhone();
      await byHand(second, { backend });
      await out(second);
      await ranOut(second);
      await press(second, 3);
      await soon(second, () => document.getElementById("wrapTake").dataset.mode === "wait" || !!document.getElementById("wrapCards")?.shadowRoot?.querySelector(".card.on"), "Skip leads on", { step: 500 });
      await second.keyboard.press("Escape");
      await closed(second);
      await openRow(second);
      await out(second);
      await ranOut(second, "it has run out again");
      await second.click("#wrapX");
      await closed(second);
      await works(second);
    },
  },
  {
    name: "another version goes up while the video arrives, before Play: it starts over with the new one, never pieces of both",
    async run({ page }) {
      const d = drip(3);
      await watchVideo(page);
      const { w } = await byHand(page, { fixture: eight(), gate: d.gate });
      await mode(page, "first");
      await w.publish(eightMore("second cut"));
      d.let(Infinity);
      await until(() => w.asked("wrapped") === 2, "it asks what there is now");
      await until(async () => (await page.evaluate(() => globalThis.__matTest.wrapped.video())).id === w.live.pack.video.id, "the player has the new one");
      await mode(page, "first");
      await page.click("#wrapPlay");
      await onCard(page, "opener");
      const { at: end, did } = await ends(page);
      assert.equal(end.length, 1, "it played to its end: " + did);
      assert.equal(await page.evaluate(() => globalThis.__made.includes("video/mp4")), false, "and never as a whole file: the first was put down, not lost");
    },
  },
  {
    name: "another version goes up while the video plays and still arrives: the cards follow, never pieces of both",
    async run({ page }) {
      const d = drip(3);
      await watchVideo(page);
      const { w } = await byHand(page, { fixture: eight(), gate: d.gate });
      await mode(page, "first");
      await page.click("#wrapPlay");
      await mode(page, "play");
      await w.publish(eightMore("second cut"));
      d.let(Infinity);
      await onCard(page, "opener");
      assert.deepEqual((await ends(page)).at, [], "the cards, not a mixture");
    },
  },
  {
    name: "Watch again plays what is here, on an iPhone's own kind of buffer too; what the browser has dropped it gets again, and nothing is fetched",
    async run({ page }) {
      await watchVideo(page, { without: ["MediaSource"] });
      const { w } = await phone(page);
      await mode(page, "first");
      const kind = await page.evaluate(() => [globalThis.__made[0], globalThis.ManagedMediaSource ? "ManagedMediaSource" : "MediaSource"]);
      assert.equal(kind[0], kind[1]);
      await page.click("#wrapPlay");
      await mode(page, "play");
      await onCard(page, "opener");
      const asked = w.asked();
      const watch = async () => {
        await go(page, 4);
        await cards(page, (root) => root.querySelector("[data-act=again]").click());
        await mode(page, "play");
        await runs(page, (f) => f.at > 0.3 && f.at < 3 && !f.ended, "it plays from the start");
      };
      await watch();
      await press(page, 3);
      await onCard(page, "opener");
      await page.evaluate(() => new Promise((resolve) => {
        const [b] = globalThis.__buffers;
        b.addEventListener("updateend", resolve, { once: true });
        b.remove(0, 3);
      }));
      assert.ok(await page.evaluate(() => { const { buffered } = globalThis.__buffers[0]; return !buffered.length || buffered.start(0) > 1; }), "the browser has dropped the first of it");
      await watch();
      await onCard(page, "opener");
      assert.equal(w.asked(), asked);
      const kinds = await page.evaluate(() => [globalThis.__buffers.length, globalThis.__made.includes("video/mp4")]);
      assert.deepEqual(kinds, [1, false], "one buffer, and never the whole file");
    },
  },
  {
    name: "the browser lets go of the first video while the cards show: Watch again gets it back from what is here, as it arrived or as one file, and nothing is fetched",
    timeout: 50000, // videos played for real on more than one phone: 20 to 30 s on a slow GitHub Mac (run 51833655570)
    async run({ page, newPhone }) {
      const { backend, w } = await phone(page);
      const second = await newPhone();
      await watchVideo(second, { without: ["MediaSource", "ManagedMediaSource"] });
      await phone(second, { backend });
      for (const p of [page, second]) {
        await mode(p, "first");
        await p.click("#wrapPlay");
        await mode(p, "play");
        await runs(p, (f) => f.at > 0.3, "it plays");
        await press(p, 3);
        await onCard(p, "opener");
        const asked = w.asked();
        await p.evaluate((whole) => {
          const v = document.querySelector("#wrapFrame video");
          if (whole) v.dispatchEvent(new Event("error"));
          else {
            v.removeAttribute("src");
            v.load();
          }
        }, p === second);
        await pass(p, 3000);
        assert.equal(await on(p), "opener", "the cards stay");
        assert.equal((await film(p)).paused, true);
        await go(p, 4);
        await cards(p, (root) => root.querySelector("[data-act=again]").click());
        await mode(p, "first");
        await p.click("#wrapPlay");
        await mode(p, "play");
        await runs(p, (f) => f.at > 0.3 && !f.paused && !f.muted, "it plays again");
        await onCard(p, "opener");
        assert.equal(w.asked(), asked);
      }
    },
  },
  {
    name: "a browser that cannot play it as it arrives, or will not take it: the whole file, then the same",
    timeout: 50000, // videos played for real on more than one phone: 20 to 30 s on a slow GitHub Mac (run 51833655570)
    async run({ page, newPhone }) {
      await watchVideo(page, { without: ["MediaSource", "ManagedMediaSource"] });
      const h = hold(4);
      const { backend, w } = await byHand(page, { gate: h.gate });
      await until(async () => /^1\.2 of 1\.6 MB$/.test((await words(page)).num), "it counts to the whole of it");
      h.open();
      w.gate = null;
      const second = await newPhone();
      await watchVideo(second, { refuse: true });
      await phone(second, { backend });
      for (const p of [page, second]) {
        await mode(p, "first");
        await until(() => p.evaluate(() => !document.getElementById("wrapPlay").disabled && globalThis.__made.includes("video/mp4")), "Play wakes on the whole file");
        await p.click("#wrapPlay");
        await mode(p, "play");
        await runs(p, (f) => f.at > 0.3, "it plays");
        await onCard(p, "opener");
      }
    },
  },
  {
    name: "Skip before the pictures are in: they come first, and the cards open by themselves",
    async run({ page }) {
      const h = hold(2);
      const { w } = await byHand(page, { fixture: eight(), gate: h.gate });
      await until(async () => (await words(page)).num !== "", "it has begun");
      await page.click("#wrapSkip");
      const said = await words(page);
      assert.deepEqual([said.line, said.num], ["Getting the pictures", "0 of 6"]);
      h.open();
      await onCard(page, "opener");
      const order = w.log.filter((r) => r.action === "wrappedPieces").flatMap((r) => r.args.want.map(([id]) => id));
      const pic = w.live.pack.cards[0].pics[0].id;
      assert.ok(order.indexOf(pic) < order.lastIndexOf(w.live.pack.video.id), "pictures before the rest of the video");
      // Watch again with the video not here yet, or here by now: either way it plays from there.
      await go(page, 4);
      await cards(page, (root) => root.querySelector("[data-act=again]").click());
      await soon(page, () => ["load", "first", "play"].includes(document.getElementById("wrapTake").dataset.mode) && !document.getElementById("wrapTake").hidden, "the video's page is back");
    },
  },
  ...[["", () => load()], [", one of them with a video of its own", () => CLIP()]].map(([kind, fixture]) => ({
    name: "one at a time" + kind + ": only the card on the screen is in the page, with its own words and pictures, on every card and step",
    async run({ page }) {
      // Every state the page passes through: how many there are, and how many picture addresses.
      await page.addInitScript(() => {
        globalThis.__most = 0;
        const attach = Element.prototype.attachShadow;
        Element.prototype.attachShadow = function (...args) {
          const root = attach.apply(this, args);
          new MutationObserver(() => {
            globalThis.__most = Math.max(globalThis.__most, root.querySelectorAll(".card").length);
          }).observe(root, { childList: true, subtree: true });
          return root;
        };
      });
      const { w } = await byHand(page, { fixture: fixture() });
      const { pack, assets } = w.live;
      const words = (tree) => (tree.k || []).flatMap((k) => (typeof k === "string" ? [k.trim()] : words(k))).filter((t) => t.length > 5);
      const all = Object.fromEntries(pack.cards.map((c) => {
        const tree = JSON.parse(assets[c.tree.id].toString());
        return [tree.c.replace(/ ?\bcard\b ?/, ""), words(tree)];
      }));
      const inPage = () => page.evaluate(() => {
        const root = document.getElementById("wrapCards")?.shadowRoot;
        if (!root) return { cards: 0, stray: 0, text: "" };
        const out = [...root.querySelectorAll("img")].filter((n) => n.hasAttribute("src") && !n.closest(".card.on, .ghost"));
        return { cards: root.querySelectorAll(".card").length, stray: out.length + root.querySelectorAll("video").length, text: root.querySelector(".stage").textContent };
      });
      const alone = async (name) => {
        const { cards: n, stray, text } = await inPage();
        assert.deepEqual([n, stray], [name ? 1 : 0, 0], name || "none is on");
        for (const [other, lines] of Object.entries(all)) {
          for (const line of lines) if (other !== name && !(all[name] || []).includes(line)) assert.ok(!text.includes(line), other + " is not there while " + (name || "none") + " is on");
        }
      };
      await mode(page, "first");
      await pass(page, 1000);
      await until(() => page.evaluate(() => !!document.getElementById("wrapCards")), "they are ready beforehand");
      await alone(null);
      await page.click("#wrapSkip");
      await onCard(page, "opener");
      const { n } = await at(page);
      assert.equal(n, 5);
      // On through every card and step, by taps, and back again.
      const visited = [];
      const settle = async () => {
        await pass(page, 1000);
        await until(() => cards(page, (root) => !root.querySelector(".ghost") && root.querySelector(".burst").style.display !== "block"), "nothing is moving");
      };
      for (let k = 0; k < 40; k++) {
        await settle();
        const name = await on(page);
        await alone(name);
        const { at: i, step } = await at(page);
        visited.push(name + " " + step);
        if (name === "closer") break;
        await right(page);
        assert.ok((await inPage()).cards <= 1, "during the change after " + name + " " + step + ", card " + i);
      }
      assert.deepEqual(visited.map((v) => v.split(" ")[0]).filter((v, i, list) => list.indexOf(v) === i), ["opener", "stepper", "folder", "chooser", "closer"]);
      await left(page);
      await settle();
      await alone("chooser");
      // A page saved from the browser's own menu has the one card in it.
      if (page.context().browser().browserType().name() === "chromium") {
        const cdp = await page.context().newCDPSession(page);
        const saved = (await cdp.send("Page.captureSnapshot", { format: "mhtml" })).data.replace(/=\r?\n/g, "");
        assert.ok(saved.includes("Who folded the"), "the one on the screen");
        assert.ok(!saved.includes("That is all the paper") && !saved.includes("Folded so far"), "and no other");
      }
      for (let i = 0; i < 2; i++) await right(page); // its answer, then on
      await onCard(page, "closer");
      await settle();
      const b = await cards(page, (root) => { const r = root.querySelector("[data-act=again]").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
      await page.mouse.click(...b);
      await mode(page, "play");
      await alone(null);
      await press(page, 3);
      await onCard(page, "opener");
      await settle();
      await alone("opener");
      assert.equal(await page.evaluate(() => globalThis.__most), 1, "never two");
    },
  })),
  {
    name: "whatever the content's styles do, a tap at the X leads out: a card over it, the X gone, no taps, a cover",
    async run({ page }) {
      await phone(page);
      await mode(page, "first");
      await page.click("#wrapX");
      await closed(page);
      for (const css of [
        ".card{z-index:99}",
        ".x{display:none!important}",
        ".top{pointer-events:none}",
        ".card.on::before{content:'';position:fixed;inset:0;z-index:999}",
      ]) {
        const x = await openedWith(page, css);
        await page.mouse.click(...x.middle);
        assert.equal(await showing(page), false, css);
      }
    },
  },
  {
    name: "whatever the content's styles do, a tap at the X leads out: the whole of it raised, the X moved away",
    async run({ page }) {
      await phone(page);
      await mode(page, "first");
      await page.click("#wrapX");
      await closed(page);
      for (const css of [
        ":host{z-index:99!important;pointer-events:none!important}",
        ":host{z-index:99!important}",
        ".x{transform:translate(-3000px,0)}",
      ]) {
        const x = await openedWith(page, css);
        await page.mouse.click(...x.middle);
        assert.equal(await showing(page), false, css);
      }
    },
  },
  {
    name: "the way out lies on the X on every card and step; beside it a tap is the card's own",
    async run({ page }) {
      await phone(page);
      await mode(page, "first");
      await page.click("#wrapX");
      await closed(page);
      // As it is meant to look: on the X on every card and step, and only there.
      const x = await openedWith(page, "");
      const { n } = await at(page);
      for (let i = 0; i < n; i++) {
        await go(page, i);
        await pass(page, 500);
        assert.deepEqual(await wayOut(page), [], "card " + i);
      }
      await go(page, 0);
      await page.mouse.click(x.left - 4, x.middle[1]);
      assert.equal(await on(page), "stepper", "a tap beside it goes on");
      await page.mouse.click(389, x.middle[1]);
      assert.equal((await at(page)).step, 1, "and at the edge of the screen");
      const words = await page.evaluate(() => { const b = document.getElementById("wrapOut"); return [b.tabIndex, b.getAttribute("aria-hidden"), b.textContent, getComputedStyle(b).backgroundColor]; });
      assert.deepEqual(words, [-1, "true", "", "rgba(0, 0, 0, 0)"]);
      // The X itself, as a screen reader or a key presses it.
      await cards(page, (root) => root.querySelector(".x").click());
      assert.equal(await showing(page), false);
      await works(page);
    },
  },
  {
    name: "a card's own video comes last: the cards can be gone through meanwhile, the card says so, and Play wakes by itself",
    async run({ page }) {
      let open;
      const shut = new Promise((r) => (open = r));
      const fixture = CLIP();
      const late = asksClip(fixture, 1);
      await byHand(page, { fixture, gate: (r) => (late(r) ? shut : undefined) });
      await mode(page, "first");
      await page.click("#wrapSkip");
      await onCard(page, "opener");
      await go(page, 2);
      await soon(page, () => Number(document.getElementById("wrapCards").shadowRoot.querySelector(".card.on").style.getPropertyValue("--got")) > 0, "a part of it is here");
      const is = await clip(page);
      assert.deepEqual([is.state, is.words, is.name, is.asleep, is.time, is.videos], ["wait", "Play", "Play", true, "Getting the video", 0]);
      assert.ok(Number(is.got) > 0.3 && Number(is.got) < 0.5, is.got);
      await tapClip(page);
      assert.deepEqual([(await clip(page)).at, (await clip(page)).step], [2, 0], "a tap on it does nothing yet");
      await right(page);
      assert.equal((await clip(page)).step, 1);
      await right(page);
      assert.equal(await on(page), "chooser");
      await go(page, 2);
      open();
      await clipIs(page, "before");
      const now = await clip(page);
      assert.deepEqual([now.words, now.asleep, now.time, now.got, now.videos], ["Play", false, "0:03, with sound", "", 0]);
    },
  },
  {
    name: "a card's own video plays in its place, with sound; Pause, Done, a tap on and a tap back; the X stays in reach",
    async run({ page }) {
      await watchClips(page);
      await toCards(page, { fixture: CLIP() });
      await go(page, 2);
      await clipIs(page, "before");
      const rest = (await clip(page)).bar;
      await tapClip(page);
      await clipRuns(page);
      const is = await clip(page);
      assert.deepEqual([is.state, is.videos, is.inSlot, is.muted, is.paused, is.words, is.name], ["playing", 1, true, false, false, "Pause", "Pause"]);
      assert.match(is.time, /^0:0[0-3] \/ 0:03$/);
      await until(async () => { const { bar, now } = await clip(page); return Math.abs(bar - (100 * now) / 3.17) < 15 && bar > 0; }, "its bar goes along");
      assert.equal((await film(page)).paused, true, "one sound at a time");
      // A headset's Play may reach the first video, under the cards.
      const { at: stood } = await film(page);
      await page.evaluate(() => document.querySelector("#wrapFrame video").play().catch(() => {}));
      await until(async () => (await film(page)).paused, "it is stopped again");
      const first = await film(page);
      assert.ok(!first.ended && Math.abs(first.at - stood) < 0.5, "at once, not at its end: from " + stood + " to " + first.at);
      // Nothing to take away, and the clear button lies over it.
      const it = await cards(page, (root) => { const v = root.querySelector("video"); const c = getComputedStyle(v); return [v.controls, v.disablePictureInPicture, v.disableRemotePlayback, v.playsInline, v.getAttribute("controlslist"), v.getAttribute("x-webkit-airplay"), c.pointerEvents, c.objectFit]; });
      assert.deepEqual(it, [false, true, true, true, "nodownload noplaybackrate noremoteplayback", "deny", "none", "cover"]);
      assert.deepEqual(await wayOut(page), []);
      const x = await cards(page, (root) => { const r = root.querySelector(".x").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
      assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, x), "wrapOut");
      await tapClip(page);
      await until(async () => (await clip(page)).state === "paused", "Pause");
      const held = await clip(page);
      assert.deepEqual([held.words, held.paused, held.videos], ["Play", true, 1]);
      await tapClip(page);
      await clipRuns(page, held.now);
      await tapClip(page, "clip-stop");
      const done = await clip(page);
      assert.deepEqual([done.state, done.videos, done.at, done.step, done.words, done.time, done.bar], ["before", 0, 2, 0, "Play", "0:03, with sound", rest]);
      await tapClip(page);
      await clipRuns(page);
      await left(page);
      const back = await clip(page);
      assert.deepEqual([back.state, back.videos, back.at, back.step], ["before", 0, 2, 0], "back leaves it and stays");
      await tapClip(page);
      await clipRuns(page);
      await right(page);
      const next = await clip(page);
      assert.deepEqual([next.state, next.videos, next.at, next.step], ["before", 0, 2, 1], "on goes on, as a tap does");
      await tapClip(page);
      await clipRuns(page);
      await right(page);
      assert.deepEqual([await on(page), await cards(page, (root) => root.querySelectorAll("video").length)], ["chooser", 0]);
      await letGo(page);
      await go(page, 2);
      assert.equal((await clip(page)).state, "before", "it starts over");
      // Out by the X while it plays.
      await tapClip(page);
      await clipRuns(page);
      await page.mouse.click(...x);
      await closed(page);
      assert.equal(await page.evaluate(() => document.querySelectorAll("video").length), 0);
      await letGo(page);
      await works(page);
    },
  },
  {
    name: "Back or Escape while a card's own video plays: it closes, and nothing goes on playing",
    async run({ page }) {
      await watchClips(page);
      await toCards(page, { fixture: CLIP() });
      for (const out of ["Back", "Escape"]) {
        await go(page, 2);
        await clipIs(page, "before");
        await tapClip(page);
        await clipRuns(page);
        await page.evaluate(() => { globalThis.__playing = document.getElementById("wrapCards").shadowRoot.querySelector("video"); });
        if (out === "Back") await page.evaluate(() => globalThis.history.back());
        else await page.keyboard.press("Escape");
        await closed(page, out + " closes it");
        assert.deepEqual(await page.evaluate(() => [globalThis.__playing.paused, globalThis.__playing.hasAttribute("src"), document.querySelectorAll("video").length]), [true, false, 0], out);
        await letGo(page);
        if (out === "Escape") break;
        await openRow(page);
        await mode(page, "first");
        await page.click("#wrapSkip");
        await onCard(page, "opener");
      }
      await works(page);
    },
  },
  {
    name: "the first video's Watch again while a card's own plays: that one goes, and only the first is heard",
    async run({ page }) {
      await watchClips(page);
      const fixture = load({ change: (s) => { withClip({ pad: 1000000 })(s); s.cards[1].tree.k[2].k.push({ t: "button", a: { act: "again" }, k: ["Once more"] }); } });
      await toCards(page, { fixture });
      await go(page, 2);
      await clipIs(page, "before");
      await tapClip(page);
      await clipRuns(page);
      await page.evaluate(() => { globalThis.__playing = document.getElementById("wrapCards").shadowRoot.querySelector("video"); });
      await tapClip(page, "again");
      await mode(page, "play");
      await runs(page, (f) => f.at > 0.3 && !f.paused, "the first plays");
      assert.deepEqual(await page.evaluate(() => [globalThis.__playing.paused, globalThis.__playing.isConnected]), [true, false]);
      await onCard(page, "opener");
      await letGo(page);
      await go(page, 2);
      assert.equal((await clip(page)).state, "before", "it starts over");
    },
  },
  {
    name: "another version goes up while a card's own video plays: it plays on to its end; it is not in the new one, so then the card is a plain one",
    async run({ page }) {
      // Long: the new one has to be known before it ends, on a busy machine too.
      const make = (tail) => load({ change: (s) => { withClip({ pad: 1000000, tail, long: true })(s); Object.assign(s.video, { pad: 4000000, tail }); } });
      const fixture = make("first cut");
      const { id } = fixture.pack.video;
      // The first video's later pieces wait for Skip; those after that, asked for behind the cards, for the new version.
      const [skipped, up] = [0, 1].map(() => { const x = {}; x.done = new Promise((r) => (x.open = r)); return x; });
      let next = skipped;
      const { w } = await byHand(page, { fixture, gate: ({ args }) => ((args.want || []).some(([x, n]) => x === id && n >= 3) ? next.done : undefined) });
      await mode(page, "first");
      await page.click("#wrapSkip");
      next = up;
      skipped.open();
      await onCard(page, "opener");
      await go(page, 2);
      await clipIs(page, "before");
      await tapClip(page);
      await clipRuns(page);
      await w.publish(make("second cut"));
      up.open();
      await until(async () => { await page.clock.runFor(100); return w.asked("wrapped") === 2 && (await page.evaluate(() => globalThis.__matTest.wrapped.video())).id === w.live.pack.video.id; }, "the new one is known");
      const is = await clip(page);
      assert.deepEqual([is.state, is.videos, is.at], ["playing", 1, 2], "it plays on");
      await cards(page, (root) => { root.querySelector(".card.on video").currentTime = 14.5; });
      await until(async () => { await page.clock.runFor(100); return (await clip(page)).videos === 0; }, "to its end", 15000);
      const end = await clip(page);
      assert.deepEqual([end.state, end.words, end.time, end.at, end.step], ["", null, null, 2, 1]);
      await page.evaluate(() => (window.__taps = []));
      await right(page);
      const now = await on(page);
      assert.equal(now, "chooser", "the tap, and what it met: " + JSON.stringify({ taps: await page.evaluate(() => window.__taps), film: await page.evaluate(() => window.__film.slice(-8)), before: end, after: await clip(page) }));
    },
  },
  {
    name: "a card's own video to its end: the next step shows and it can be watched again from the start; away from it and back it starts over",
    async run({ page }) {
      await watchClips(page);
      const { w } = await toCards(page, { fixture: CLIP() });
      await go(page, 2);
      await clipIs(page, "before");
      const asked = w.asked();
      await tapClip(page);
      await clipIs(page, "ended");
      const end = await clip(page);
      assert.deepEqual([end.words, end.name, end.videos, end.at, end.step, end.time], ["Watch again", "Watch again", 0, 2, 1, "0:03, with sound"]);
      await letGo(page);
      await tapClip(page);
      await until(async () => { const { now, state } = await clip(page); return state === "playing" && now > 0 && now < 2; }, "from the start");
      await clipIs(page, "ended");
      assert.equal((await clip(page)).step, 1, "and no step beyond");
      await right(page);
      assert.equal(await on(page), "chooser");
      await left(page);
      const again = await clip(page);
      assert.deepEqual([again.state, again.words, again.step], ["before", "Play", 0]);
      assert.equal(w.asked(), asked, "nothing is fetched for it");
    },
  },
  {
    name: "while the app is not in front a card's own video is held; back, it waits at the same place",
    async run({ page }) {
      await toCards(page, { fixture: CLIP() });
      await go(page, 2);
      await clipIs(page, "before");
      await tapClip(page);
      await clipRuns(page);
      await hide(page, true);
      await until(async () => (await clip(page)).state === "paused", "held");
      const { now } = await clip(page);
      await cards(page, (root) => { root.querySelector("video").play().catch(() => {}); });
      await until(async () => (await clip(page)).paused, "the lock screen's Play does not start it unseen");
      await hide(page, false);
      const is = await clip(page);
      assert.deepEqual([is.state, is.paused, is.videos, Math.abs(is.now - now) < 0.2], ["paused", true, 1, true]);
      await tapClip(page);
      await clipRuns(page, is.now);
    },
  },
  {
    name: "a card's own video that says it plays and stands still: after a while its still and Play are back; held for as long, it stays held",
    timeout: 50000, // videos in real time
    async run({ page }) {
      await page.addInitScript(() => {
        const play = HTMLMediaElement.prototype.play;
        globalThis.__stuck = false;
        HTMLMediaElement.prototype.play = function () {
          return globalThis.__stuck ? new Promise(() => {}) : play.call(this);
        };
      });
      await toCards(page, { fixture: CLIP({ long: true }) });
      await go(page, 2);
      await clipIs(page, "before");
      await page.evaluate(() => { globalThis.__stuck = true; });
      await tapClip(page);
      await page.clock.runFor(11000);
      assert.deepEqual([(await clip(page)).state, (await clip(page)).videos], ["playing", 1], "before it has moved at all it is given a while");
      await page.clock.runFor(2000);
      const back = await clip(page);
      assert.deepEqual([back.state, back.videos, back.words, back.time, back.at, back.step], ["before", 0, "Play", "0:03, with sound", 2, 0]);
      await page.evaluate(() => { globalThis.__stuck = false; });
      await tapClip(page);
      await clipRuns(page);
      await tapClip(page);
      await until(async () => (await clip(page)).state === "paused", "held");
      await page.clock.runFor(20000);
      assert.deepEqual([(await clip(page)).state, (await clip(page)).videos], ["paused", 1], "held before a frame of the page went by: nothing is wrong with one that is held");
      const { now } = await clip(page);
      await tapClip(page);
      await clipRuns(page, now);
      await cards(page, (root) => {
        const v = root.querySelector("video");
        const at = v.currentTime;
        Object.defineProperty(v, "currentTime", { configurable: true, get: () => at, set() {} });
      });
      await page.clock.runFor(5000);
      assert.equal((await clip(page)).state, "playing");
      await page.clock.runFor(2000);
      assert.deepEqual([(await clip(page)).state, (await clip(page)).videos], ["before", 0]);
    },
  },
  {
    name: "a look-only link has a card's own video only when it is marked for it: else its still, no button, and no request names it",
    async run({ page, newPhone }) {
      for (const [p, viewer] of [[page, false], [await newPhone(), true]]) {
        const { w } = await phone(p, { to: "all", viewer: "Nana", tab: "days", fixture: CLIP({ viewer }) });
        await mode(p, "first");
        await p.click("#wrapSkip");
        await onCard(p, "opener");
        await go(p, 1);
        assert.equal(await on(p), "folder");
        if (viewer) await clipIs(p, "before");
        const buttons = await cards(p, (root) => [...root.querySelectorAll(".card.on [data-act]")].map((b) => b.dataset.act));
        assert.deepEqual(buttons, viewer ? ["clip", "clip-stop"] : []);
        assert.equal(await cards(p, (root) => root.querySelector(".card.on .wv-slot img").naturalWidth > 0), true, "the still is there");
        const { id } = w.live.pack.cards[1].clip;
        await until(() => p.evaluate(() => globalThis.__matTest.wrapped.clips()), "all that it gets is here");
        assert.equal(w.log.some((r) => (r.args.want || []).some(([x]) => x === id)), viewer);
        assert.equal((await clip(p)).time, viewer ? "0:03, with sound" : null, "no word of a video beside a plain still");
        if (!viewer) assert.equal((await clip(p)).state, "");
      }
    },
  },
  {
    name: "a card's own video that will not come: Try again on its button, and then it does; the cards were there all along",
    async run({ page }) {
      const fixture = CLIP();
      const its = asksClip(fixture);
      const { w } = await byHand(page, { fixture, gate: (r) => (its(r) ? "server" : undefined) });
      await mode(page, "first");
      await page.click("#wrapSkip");
      await onCard(page, "opener");
      await go(page, 2);
      await soon(page, () => document.getElementById("wrapCards").shadowRoot.querySelector(".card.on").dataset.clip === "failed", "it says so", { step: 1000, timeout: 15000 });
      const is = await clip(page);
      assert.deepEqual([is.words, is.name, is.asleep, is.time, is.videos], ["Try again", "Try again", false, "Couldn’t get the video.", 0]);
      w.gate = null;
      await tapClip(page);
      await clipIs(page, "before");
      assert.deepEqual([(await clip(page)).at, (await clip(page)).time], [2, "0:03, with sound"]);
      await tapClip(page);
      await clipRuns(page);
    },
  },
  {
    name: "a card's own video the browser will not play, or a list that has none for the card: the card with its still, nothing said",
    timeout: 50000, // videos played for real on more than one phone: 20 to 30 s on a slow GitHub Mac (run 51833655570)
    async run({ page, newPhone }) {
      // Sound refused, only for the ones on cards.
      await page.addInitScript(() => {
        const play = HTMLMediaElement.prototype.play;
        globalThis.__no = true;
        HTMLMediaElement.prototype.play = function () {
          return globalThis.__no && this.closest(".card") ? Promise.reject(new DOMException("no", "NotAllowedError")) : play.call(this);
        };
      });
      await watchClips(page);
      await toCards(page, { fixture: CLIP() });
      await go(page, 2);
      await clipIs(page, "before");
      await tapClip(page);
      await letGo(page);
      const is = await clip(page);
      assert.deepEqual([is.state, is.videos, is.words, is.at], ["before", 0, "Play", 2]);
      await page.evaluate(() => { globalThis.__no = false; });
      await tapClip(page);
      await clipRuns(page);
      // Bytes that are no video.
      const bad = await newPhone();
      await toCards(bad, { fixture: load({ change: (s) => { withClip()(s); s.cards[1].clip.file = "red.jpg"; } }) });
      await go(bad, 2);
      await clipIs(bad, "before");
      await tapClip(bad);
      await until(async () => { const b = await clip(bad); return b.videos === 0 && b.state === "before"; }, "it is put away");
      // A button, and no video for it in the list.
      const none = await newPhone();
      await phone(none, { fixture: CLIP(), answered: (action, data) => {
        if (action === "wrapped") for (const c of data.cards || []) delete c.clip;
        return data;
      } });
      await mode(none, "first");
      await none.click("#wrapSkip");
      await onCard(none, "opener");
      await go(none, 2);
      const has = await cards(none, (root) => [root.querySelectorAll(".card.on [data-act]").length, root.querySelector(".card.on .wv-slot img").naturalWidth > 0, root.querySelectorAll(".card.on .wv-time").length]);
      assert.deepEqual([has, (await clip(none)).state], [[0, true, 0], ""]);
    },
  },
  {
    name: "less motion: nothing counts up, bursts, flashes or grows",
    async run({ page }) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript(() => {
        globalThis.__moves = 0;
        const animate = Element.prototype.animate;
        Element.prototype.animate = function (...args) {
          if (this.getRootNode() instanceof ShadowRoot) globalThis.__moves++;
          return animate.apply(this, args);
        };
      });
      await phone(page);
      await mode(page, "first");
      await page.click("#wrapPlay");
      assert.equal(await page.evaluate(() => document.getElementById("wrapTake").dataset.mode), "play", "at once");
      await press(page, 3);
      await until(async () => (await on(page)) === "opener", "the first card is on");
      assert.equal(await cards(page, (root) => root.querySelector(".opener [data-count]").textContent), "12.5");
      for (let i = 0; i < 4; i++) await right(page); // through the stepper
      for (let i = 0; i < 2; i++) await right(page); // the folder
      assert.equal(await on(page), "folder");
      assert.equal(await cards(page, (root) => root.querySelector(".folder [data-late]").textContent), "1,234");
      await right(page);
      await right(page);
      await right(page);
      assert.equal(await on(page), "closer", "no quick pictures before it");
      assert.equal(await page.evaluate(() => globalThis.__moves), 0);
    },
  },
  {
    name: "a style sheet it will not take, and a card it will not draw",
    async run({ page, newPhone }) {
      // A card with a tag that is not on the list: left out, its bar too.
      const { backend, w } = await toCards(page, { fixture: load({ after: (pack, swap, assets) => {
        const { tree } = pack.cards[1];
        const node = JSON.parse(assets[tree.id].toString());
        node.k.push({ t: "iframe" });
        swap(tree, Buffer.from(JSON.stringify(node)));
      } }) });
      assert.deepEqual(await at(page), { at: 0, step: 0, n: 4 });
      assert.equal(await cards(page, (root) => root.querySelectorAll(".segs i").length), 4);
      // Styles that would fetch: no cards; it closes and says nothing.
      w.publish(load({ after: (pack, swap, assets) => swap(pack.css, Buffer.concat([assets[pack.css.id], Buffer.from("\n.card{background:url(x.png)}")])) }));
      const second = await newPhone();
      await phone(second, { backend });
      await mode(second, "first");
      await second.click("#wrapSkip");
      await closed(second);
      await works(second);
    },
  },
  ...[
    { width: 393, height: 852 },
    { width: 320, height: 568 },
    { width: 844, height: 390 },
    { width: 1180, height: 820 },
  ].map((viewport) => ({
    name: "layout at " + viewport.width + " by " + viewport.height + ": all of it on the screen, the stage as its styles say",
    viewport,
    async run({ page }) {
      const outside = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((n) => n.getClientRects().length).map((n) => [n.id || n.className || n.textContent, n.getBoundingClientRect()]).filter(([, r]) => r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5).map(([n, r]) => n + " " + [r.left, r.top, r.right, r.bottom].map(Math.round)), sel);
      // A line of words is as wide as its words, a button as its box.
      const crossing = () => page.evaluate(() => {
        const ink = (n) => {
          const { left, right, top, bottom, width, height } = n.getBoundingClientRect();
          if (n.matches("button")) return { left, right, top, bottom, width, height };
          const range = document.createRange();
          range.selectNodeContents(n);
          const words = range.getBoundingClientRect();
          return { left: words.left, right: words.right, top, bottom, width: words.width, height };
        };
        const seen = [...document.querySelectorAll("#wrapCol > *, #wrapCol .wt-load > *, #wrapX")].filter((n) => n.getClientRects().length && getComputedStyle(n).display !== "contents" && !n.matches(".wt-gap, .wt-rule, .wt-load"));
        const boxes = seen.map((n) => [n.id || n.className || n.tagName, ink(n)]).filter(([, r]) => r.width && r.height);
        const hits = [];
        boxes.forEach(([a, r], i) => boxes.slice(i + 1).forEach(([b, q]) => {
          if (r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) hits.push(a + " / " + b);
        }));
        return hits;
      });
      const parts = "#wrapCol > *, #wrapX, #wrapBar, #wrapCol button";
      const h = hold(2, "network");
      const { w } = await byHand(page, { gate: h.gate });
      await until(async () => (await words(page)).num !== "", "it has begun");
      assert.deepEqual([await outside(parts), await crossing()], [[], []], "loading");
      h.open();
      await soon(page, () => document.getElementById("wrapRetry").getClientRects().length > 0, "it is stuck", { step: 1000 });
      assert.deepEqual([await outside(parts), await crossing()], [[], []], "stuck");
      w.gate = null;
      await page.click("#wrapRetry");
      await mode(page, "first");
      assert.deepEqual([await outside(parts), await crossing()], [[], []], "ready");
      await page.click("#wrapPlay");
      await mode(page, "play");
      assert.deepEqual(await outside("#wrapX, #wrapBar, #wrapBar button"), [], "playing");
      assert.ok(await page.evaluate(() => document.querySelector("#wrapBar .wt-clock").getBoundingClientRect().height < 24), "the time on one line");
      await press(page, 3);
      await onCard(page, "opener");
      const stage = await cards(page, (root) => { const r = root.querySelector(".stage").getBoundingClientRect(); return [r.width, r.height, r.left]; });
      const width = Math.min(430, viewport.width);
      assert.deepEqual(stage, [width, viewport.height, (viewport.width - width) / 2]);
      assert.deepEqual(await wayOut(page), [], "the way out lies on the X, and nowhere else");
    },
  })),
  {
    name: "at 1440 by 900 on a computer there is nothing of it: no page, no row, no key, no request; an iPad has it",
    viewport: { width: 1440, height: 900 },
    mobile: false,
    async run({ page, newPhone }) {
      const { w, backend } = await phone(page, { to: "all" });
      const look = await newPhone();
      await phone(look, { backend, viewer: "Nana", tab: "days" });
      await look.evaluate(() => localStorage.setItem("mat.wrappedSeen", "1"));
      await again(look);
      for (const p of [page, look]) {
        await settled(p);
        await pass(p, 2000);
        assert.equal(await showing(p), false);
        assert.equal(await settingsRow(p), null);
        assert.equal(await p.evaluate(() => document.getElementById("wrappedSlip").getClientRects().length), 0);
      }
      assert.equal(w.asked(), 0);
      await works(page);
      // An iPad says it is a Mac, one whose screen takes five fingers.
      const pad = await newPhone();
      await pad.addInitScript(() => Object.defineProperties(Navigator.prototype, { maxTouchPoints: { get: () => 5 }, platform: { get: () => "MacIntel" } }));
      await phone(pad, { backend });
      await opens(pad);
      await mode(pad, "first");
      await pad.click("#wrapX");
      await closed(pad);
      assert.equal(await settingsRow(pad), w.live.pack.label);
    },
  },
  {
    name: "a piece that will not come: it says so, Try again works, Skip and the X work throughout",
    async run({ page, newPhone }) {
      let broken = true;
      const bad = (pack) => ({ action, args }) => (broken && action === "wrappedPieces" && args.want.some(([id, n]) => id === pack.video.id && n > 0) ? "network" : undefined);
      const fixture = load();
      const { w, backend } = await byHand(page, { fixture, gate: bad(fixture.pack) });
      await soon(page, () => document.querySelector(".wt-load .wt-line").textContent === "Couldn’t get the video.", "it says so", { step: 1000 });
      assert.equal(await page.evaluate(() => document.getElementById("wrapPlay").disabled), true);
      broken = false;
      await page.click("#wrapRetry");
      await mode(page, "first");
      // Another phone: the X while it is still loading; the app is there.
      broken = true;
      const second = await newPhone();
      await byHand(second, { backend });
      await second.click("#wrapX");
      await closed(second);
      await works(second);
      // A third: Skip while it loads leads towards the cards, and Skip once stuck leads to the app.
      w.gate = ({ action }) => (action === "wrappedPieces" ? "network" : undefined);
      const third = await newPhone();
      await byHand(third, { backend });
      await until(() => third.evaluate(() => document.querySelector("#wrapNum").textContent !== ""), "the list is in");
      await third.click("#wrapSkip");
      assert.deepEqual([await third.evaluate(() => document.getElementById("wrapTake").dataset.mode), (await words(third)).num], ["wait", "0 of 6"]);
      await soon(third, () => document.querySelector(".wt-load .wt-line").textContent === "Couldn’t get the pictures.", "it says so", { step: 1000 });
      await third.click("#wrapSkip");
      await closed(third);
      await works(third);
    },
  },
  {
    name: "no signal on the way, opened by hand: it says so and carries on when it is back",
    async run({ page, context }) {
      const h = hold(2);
      await byHand(page, { fixture: eight(), gate: h.gate });
      await until(async () => (await words(page)).num !== "", "it has begun");
      await context.setOffline(true);
      h.open();
      await soon(page, () => document.querySelector(".wt-load .wt-line").textContent === "No signal.", "it says so");
      assert.equal((await words(page)).note, "It carries on when you’re back.");
      await context.setOffline(false);
      await mode(page, "first");
    },
  },
  {
    name: "with no signal when the app opens there is nothing of it: the saved trip does not mention it",
    async run({ page }) {
      const { backend, w } = await phone(page, { gate: () => "server" });
      await until(() => w.asked("wrapped") > 0, "the first visit had the word");
      await closed(page);
      await settled(page);
      assert.equal(await settingsRow(page), w.live.pack.label);
      w.gate = null;
      backend.failWith = "network";
      await page.reload();
      await settled(page);
      await advance(page, backend, 5000);
      assert.equal(await settingsRow(page), null);
      await works(page);
    },
  },
  {
    name: "a backend that answers wrongly: nothing opens and the app works",
    async run({ page }) {
      const { w, backend } = await phone(page, { gate: () => "server" });
      await until(() => w.asked("wrapped") > 0, "it asked");
      await closed(page, "it is gone at once");
      // Not 30 s: then the app loads once more of its own accord (it says that it is ready for no signal), and a load
      // may ask again.
      await advance(page, backend, 25000);
      await pass(page, 1000);
      assert.deepEqual(w.log.map((r) => [r.action, r.args]), [["wrapped", { lead: true, lock: true }], ["wrapped", { lock: true }]], "once more, for the list alone, and then not again");
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.wrappedSeen")), null, "a fault is not having seen it");
      await works(page);
    },
  },
  {
    name: "nothing of it is stored on the phone, while it is open or after; a database left by an earlier try is deleted",
    async run({ page }) {
      await page.addInitScript(() => {
        if (sessionStorage.getItem("left")) return;
        sessionStorage.setItem("left", "1");
        indexedDB.open("mat-wrapped").onsuccess = (e) => e.target.result.close();
      });
      const { w } = await toCards(page);
      assert.deepEqual(await held(page, w), { seen: "1", found: [] });
      await page.keyboard.press("Escape");
      await closed(page);
      await again(page);
      assert.deepEqual(await held(page, w), { seen: "1", found: [] });
    },
  },
  {
    name: "once: after the X it does not open again; the Settings row has its name and opens it; twice in a visit fetches once",
    async run({ page }) {
      const { w } = await phone(page);
      const pieces = () => w.log.filter((r) => r.action === "wrappedPieces").flatMap((r) => r.args.want).length;
      const { piece } = w.live.pack;
      const all = Object.values(w.live.assets).reduce((sum, b) => sum + Math.ceil((Math.ceil(b.length / 3) * 4) / piece), 0) - 2; // the video's first come with the list
      await mode(page, "first");
      await until(() => pieces() === all, "all of it has been asked for, each piece once");
      await page.click("#wrapX");
      await closed(page);
      await again(page);
      assert.equal(await showing(page), false);
      assert.equal(await settingsRow(page), w.live.pack.label);
      await openRow(page);
      await mode(page, "first");
      await until(() => pieces() === 2 * all, "a new visit fetches all of it");
      await page.click("#wrapX");
      await closed(page);
      assert.equal(await page.evaluate(() => document.activeElement.id), "youBtn", "focus is back at Settings");
      const asked = w.asked();
      await openRow(page);
      await mode(page, "first");
      await page.click("#wrapSkip");
      await onCard(page, "opener");
      assert.equal(w.asked(), asked, "opened again in the same visit, nothing is fetched");
    },
  },
  {
    name: "a new version of it is no reason to open again; the Settings row has its new name",
    async run({ page }) {
      const { w } = await phone(page);
      await mode(page, "first");
      await page.click("#wrapX");
      await closed(page);
      w.publish(load({ change: (s) => { s.video.tail = "second cut"; s.label = "Paper week, longer"; } }));
      await again(page);
      assert.equal(await showing(page), false);
      assert.equal(await settingsRow(page), "Paper week, longer");
      await openRow(page);
      await mode(page, "first");
    },
  },
  {
    name: "a fault is not having seen it: the next visit opens it",
    async run({ page }) {
      const { w } = await phone(page, { gate: () => "server" });
      await until(() => w.asked("wrapped") > 0, "it asked");
      await closed(page);
      w.gate = null;
      await again(page);
      await opens(page);
    },
  },
  {
    name: "a page that dies while it plays does not open it again by itself; the Settings row does",
    async run({ page }) {
      await phone(page);
      await mode(page, "first");
      await again(page);
      await opens(page); // not begun: as if never opened
      await mode(page, "first");
      await page.click("#wrapPlay");
      await mode(page, "play");
      await runs(page, (f) => f.at > 0, "it plays");
      await again(page);
      await pass(page, 2000);
      assert.equal(await showing(page), false);
      await openRow(page);
      await mode(page, "first");
      await page.click("#wrapX");
      await closed(page);
      await works(page);
    },
  },
  {
    name: "for the owner only: another person and a look-only link see nothing of it and ask nothing",
    async run({ page, newPhone }) {
      const { w, backend } = await phone(page, { own: "Aron" });
      const look = await newPhone();
      await phone(look, { backend, viewer: "Nana", tab: "days" });
      for (const p of [page, look]) {
        await settled(p);
        await pass(p, 2000);
        assert.equal(await showing(p), false);
        assert.equal(await settingsRow(p), null);
        assert.equal(await p.evaluate(() => document.getElementById("wrappedSlip").getClientRects().length), 0);
        assert.deepEqual(await held(p, w), { seen: null, found: [] });
      }
      assert.equal(w.asked(), 0);
    },
  },
  {
    name: "a look-only link, once it is on for all: fewer cards, and the way back in a slip above the foot line",
    async run({ page }) {
      const { w } = await phone(page, { to: "all", viewer: "Nana", tab: "days" });
      await opens(page);
      assert.equal(await page.evaluate(() => document.getElementById("wrappedSlip").hidden), true, "not before it has been seen");
      await mode(page, "first");
      await page.click("#wrapSkip");
      await onCard(page, "opener");
      assert.equal((await at(page)).n, 3);
      await pass(page, 1000);
      await right(page);
      assert.equal(await on(page), "folder", "the order it was made in");
      await page.keyboard.press("Escape");
      await closed(page);
      const key = await page.evaluate(() => {
        const b = document.querySelector('#wrappedSlip [data-what="whole"]');
        const r = b.getBoundingClientRect();
        return { words: b.querySelector("b").textContent, high: r.height >= 44, in: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };
      });
      assert.deepEqual(key, { words: w.live.pack.label, high: true, in: true });
      await again(page);
      assert.equal(await showing(page), false);
      await page.click('#wrappedSlip [data-what="whole"]');
      await opens(page);
      // Its own button leads to the cards (the video has one beside it): closed by their X.
      await onCard(page, "opener");
      assert.equal(await page.evaluate(() => document.getElementById("wrapTake").hidden), true);
      await page.click("#wrapOut");
      await closed(page);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.what), "whole");
    },
  },
  {
    name: "another person, once it is on for all: their own card comes first of the people's",
    async run({ page }) {
      await toCards(page, { to: "all", own: "Tess" });
      assert.equal((await at(page)).n, 5);
      const names = [];
      for (let i = 0; i < 5; i++) {
        await go(page, i);
        names.push(await on(page));
      }
      assert.deepEqual(names, ["opener", "chooser", "folder", "stepper", "closer"]);
    },
  },
  {
    name: "a new version of the app while it is open: no reload until it is closed, then one",
    async run({ page }) {
      await phone(page);
      await mode(page, "first");
      await page.evaluate(() => { window.__notReloaded = true; });
      const reloaded = () => page.evaluate(() => window.__notReloaded !== true).catch(() => true);
      assert.equal(await announce(page), true);
      await pass(page, 10000);
      await page.click("#wrapPlay");
      await mode(page, "play");
      await pass(page, 10000);
      assert.equal(await reloaded(), false);
      await page.click("#wrapX");
      await closed(page);
      // Not awaited: the reload it sets off happens inside this call, which then never answers.
      page.clock.fastForward(4000).catch(() => {});
      await until(reloaded, "then it reloads");
      await settled(page);
      assert.equal(await showing(page), false);
    },
  },
  {
    name: "Back closes it and leaves the app where it was; Escape does; focus stays inside while it is open",
    async run({ page }) {
      await phone(page);
      await mode(page, "first");
      const url = page.url();
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press("Tab");
        assert.equal(await page.evaluate(() => { const a = document.activeElement; return a === document.body || document.getElementById("wrapped").contains(a); }), true, "tab " + i);
      }
      await page.evaluate(() => globalThis.history.back());
      await closed(page, "Back closes it");
      assert.deepEqual([page.url(), await page.evaluate(() => localStorage.getItem("mat.wrappedSeen"))], [url, "1"]);
      await openRow(page);
      assert.equal(await page.evaluate(() => globalThis.history.state.matWrapped), 1);
      await page.keyboard.press("Escape");
      await closed(page, "Escape closes it");
      await until(() => page.evaluate(() => !globalThis.history.state || !globalThis.history.state.matWrapped), "its state is off the history");
      // Shut and opened again before the browser has answered: it stays, and Back still closes it.
      await page.evaluate(() => {
        const { wrappedView } = globalThis.__matTest;
        wrappedView.open();
        wrappedView.close();
        wrappedView.open();
      });
      await until(() => page.evaluate(() => !!globalThis.history.state && globalThis.history.state.matWrapped === 1), "its state is there");
      await pass(page, 500);
      assert.equal(await showing(page), true);
      await page.evaluate(() => globalThis.history.back());
      await closed(page, "Back closes it again");
      await works(page);
    },
  },
  {
    name: "switched off: the next load drops what was in memory, with no reload; on again it is fetched anew",
    async run({ page }) {
      const { w } = await toCards(page);
      await page.keyboard.press("Escape");
      await closed(page);
      w.to = "off";
      await page.evaluate(() => globalThis.__matTest.store.refresh());
      await page.click("#youBtn");
      await atRest(page, "#you");
      assert.equal(await settingsRow(page), null);
      const asked = w.asked("wrapped");
      w.to = "owner";
      await page.evaluate(() => globalThis.__matTest.store.refresh());
      await page.keyboard.press("Escape");
      await until(() => page.evaluate(() => !document.getElementById("phone").classList.contains("you-open")), "Settings is shut");
      await openRow(page);
      await mode(page, "first");
      assert.equal(w.asked("wrapped"), asked + 1);
    },
  },
  {
    name: "Forget this phone takes it with everything else; a refused link closes it, and it stays seen",
    async run({ page, newPhone }) {
      const { backend, w } = await toCards(page);
      await page.keyboard.press("Escape");
      await closed(page);
      assert.equal((await held(page, w)).seen, "1");
      await page.click("#youBtn");
      await atRest(page, "#you");
      await page.dispatchEvent("#setForget", "click");
      await page.dispatchEvent("#setForget", "click");
      await until(() => page.evaluate(() => !document.getElementById("gate").hidden), "the phone is forgotten");
      await until(async () => { const h = await held(page, w); return h.seen === null && !h.found.length; }, "with it");
      // Another phone, its link refused while the cards are open.
      const second = await newPhone();
      await toCards(second, { backend });
      await refusedAMinuteAgo(second);
      backend.failWith = "bad_key";
      await second.evaluate(() => globalThis.__matTest.store.checkRev());
      await until(() => second.evaluate(() => !document.getElementById("gate").hidden), "the trip is off this phone");
      assert.equal(await showing(second), false);
      const { label } = backend.wrapped.live.pack;
      assert.equal(await second.evaluate((t) => document.documentElement.outerHTML.includes(t), label), false, "its name is nowhere in the page");
      assert.deepEqual(await held(second, w), { seen: "1", found: [] }, "having seen it stays");
    },
  },
  {
    name: "nothing in it to take away: no menu, selection, copy, drag, casting, picture in picture or print; every tap still works",
    async run({ page }) {
      const title = await (async () => {
        await phone(page);
        return page.title();
      })();
      await page.evaluate(() => {
        globalThis.__let = [];
        for (const type of ["contextmenu", "copy", "selectstart", "dragstart"]) window.addEventListener(type, (e) => e.defaultPrevented || globalThis.__let.push(type));
      });
      // Real ones, with the mouse and the keys; and one of each sent to `node`.
      const tryAll = async (x, y, node) => {
        await page.mouse.click(x, y, { button: "right" });
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 60, y + 40, { steps: 4 });
        await page.mouse.up();
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.press("ControlOrMeta+c");
        const refused = await page.evaluate("[" + node + "].map((n) => ['contextmenu', 'copy', 'cut', 'selectstart', 'dragstart'].filter((type) => n.dispatchEvent(new Event(type, { bubbles: true, cancelable: true, composed: type !== 'selectstart' }))))[0]");
        assert.deepEqual(refused, [], node);
        assert.deepEqual(await page.evaluate(() => [String(getSelection()), globalThis.__let]), ["", []], node);
      };
      const styles = (node) => page.evaluate("[" + node + "].map((n) => { const s = getComputedStyle(n); return [s.userSelect || s.webkitUserSelect, s.pointerEvents]; })[0]");
      await mode(page, "first");
      await tryAll(320, 500, "document.querySelector('#wrapCol h3')");
      assert.deepEqual(await styles("document.querySelector('#wrapCol h3')"), ["none", "auto"]);
      assert.deepEqual(await styles("document.querySelector('#wrapFrame video')"), ["none", "none"]);
      assert.deepEqual(await styles("document.querySelector('#wrapFrame img')"), ["none", "none"]);
      const video = await page.evaluate(() => {
        const v = document.querySelector("#wrapFrame video");
        return [v.disablePictureInPicture, v.disableRemotePlayback, v.getAttribute("x-webkit-airplay"), v.getAttribute("controlslist"), v.controls, v.title];
      });
      assert.deepEqual(video, [true, true, "deny", "nodownload noplaybackrate noremoteplayback", false, ""]);
      await page.click("#wrapPlay");
      await mode(page, "play");
      await runs(page, (f) => f.at > 0, "it plays");
      const outside = () => page.evaluate(() => [document.title, navigator.mediaSession ? navigator.mediaSession.metadata : null]);
      assert.deepEqual(await outside(), [title, null]);
      await press(page, 3);
      await onCard(page, "opener");
      await pass(page, 1000);
      const pic = "document.getElementById('wrapCards').shadowRoot.querySelector('.card.on img')";
      const was = await at(page);
      await tryAll(20, 400, pic); // the left third of the first card: a tap there leads nowhere
      assert.deepEqual(await at(page), was);
      assert.deepEqual(await styles(pic), ["none", "none"]);
      // A tap on a picture is still a tap on its card, and a face that is a picture in a button still answers.
      const middle = (node) => page.evaluate("[" + node + "].map((n) => { const r = n.getBoundingClientRect(); return [r.right - r.width / 4, r.top + r.height / 2]; })[0]");
      await page.mouse.click(...(await middle(pic)));
      assert.equal(await on(page), "stepper");
      await go(page, 3);
      await page.mouse.click(...(await middle("document.getElementById('wrapCards').shadowRoot.querySelector('.card.on .face')")));
      assert.deepEqual([await on(page), (await at(page)).step], ["chooser", 1]);
      assert.deepEqual(await outside(), [title, null]);
      // On paper: the app without it.
      await page.emulateMedia({ media: "print" });
      assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("wrapped")).display), "none");
      await page.emulateMedia({ media: "screen" });
      await page.keyboard.press("Escape");
      await closed(page);
      // Closed: the app's own words can be held down and copied again.
      assert.equal(await page.evaluate(() => document.body.dispatchEvent(new Event("contextmenu", { bubbles: true, cancelable: true }))), true);
    },
  },
  {
    name: "while the app is not in front: a plain page over it and nothing plays; back, the video waits at the same place",
    async run({ page }) {
      const away = (yes) => page.evaluate((yes) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (yes ? "hidden" : "visible") });
        document.dispatchEvent(new Event("visibilitychange"));
      }, yes);
      const covered = () => page.evaluate(() => {
        const n = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
        const r = n.getBoundingClientRect();
        return n.id === "wrapCover" && n.textContent === "" && getComputedStyle(n).backgroundImage === "none" && r.width === innerWidth && r.height === innerHeight;
      });
      await phone(page);
      await mode(page, "first");
      await soon(page, () => !document.querySelector("#wrapFrame video").paused, "the silent video runs");
      await away(true);
      assert.deepEqual([await covered(), (await film(page)).paused], [true, true]);
      await away(false);
      assert.equal(await covered(), false);
      await until(async () => !(await film(page)).paused, "the silent one goes on");
      await page.click("#wrapPlay");
      await mode(page, "play");
      await runs(page, (f) => f.at > 0.2, "it plays");
      await away(true);
      const { at: place, paused } = await film(page);
      assert.deepEqual([await covered(), paused], [true, true]);
      // Play from the lock screen's own keys does not start it unseen.
      await page.evaluate(() => document.querySelector("#wrapFrame video").play().catch(() => {}));
      await until(async () => (await film(page)).paused, "it stays still");
      await away(false);
      const now = await film(page);
      assert.deepEqual([await covered(), now.paused, now.muted, Math.abs(now.at - place) < 0.2], [false, true, false, true]);
      assert.equal(await page.evaluate(() => document.querySelector("#wrapBar button").textContent), "Play");
      await press(page, 1);
      await onCard(page, "opener");
      await away(true);
      assert.equal(await covered(), true, "the cards too");
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow")));
      assert.equal(await covered(), true);
      await away(false);
      assert.deepEqual([await covered(), await on(page)], [false, "opener"]);
    },
  },
  {
    name: "closed while the browser still reads the video or a picture: no address is let go under it (Safari logs an error)",
    async run({ page }) {
      await page.addInitScript(() => {
        globalThis.__early = [];
        globalThis.__let = 0;
        const imgs = [];
        const make = Document.prototype.createElement;
        Document.prototype.createElement = function (...args) {
          const n = make.apply(this, args);
          if (n.localName === "img") imgs.push(n);
          return n;
        };
        const revoke = URL.revokeObjectURL.bind(URL);
        URL.revokeObjectURL = (url) => {
          globalThis.__let++;
          for (const v of document.querySelectorAll("video")) if (v.src === url) globalThis.__early.push("video");
          for (const i of imgs) if (i.src === url && !i.complete) globalThis.__early.push("img");
          revoke(url);
        };
      });
      await toCards(page);
      // A tap on to the next card, its picture on the way there, and out at once.
      await right(page);
      await page.keyboard.press("Escape");
      await closed(page);
      await pass(page, 100);
      assert.ok((await page.evaluate(() => globalThis.__let)) > 1, "they are let go");
      assert.deepEqual(await page.evaluate(() => globalThis.__early), []);
    },
  },
  {
    name: "each part broken in turn: the app is never held up, and what can still be shown is",
    timeout: 50000, // videos played for real on more than one phone: 20 to 30 s on a slow GitHub Mac (run 51833655570)
    async run({ newPhone, page }) {
      const breaks = async (p, how, opts) => {
        if (how) await p.addInitScript(how);
        await phone(p, opts);
        return p;
      };
      // Styles the browser will not make: Skip leads to the app.
      await breaks(page, () => { CSSStyleSheet.prototype.replaceSync = () => { throw new Error("no"); }; });
      await mode(page, "first");
      await page.click("#wrapSkip");
      await closed(page);
      await works(page);
      // A video no browser can open: the cards, by themselves.
      const film = await breaks(await newPhone(), null, { fixture: load({ change: (s) => { s.video.file = "red.jpg"; } }) });
      await onCard(film, "opener");
      // Sound refused: the player waits with Play on its key, and Skip works.
      const mute = await breaks(await newPhone(), () => {
        HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException("no", "NotAllowedError"));
      });
      await mode(mute, "first");
      await mute.click("#wrapPlay");
      await mode(mute, "play");
      assert.equal(await mute.evaluate(() => document.querySelector("#wrapBar button").textContent), "Play");
      await press(mute, 3);
      await onCard(mute, "opener");
      // No database at all: from memory.
      const bare = await breaks(await newPhone(), () => Object.defineProperty(globalThis, "indexedDB", { value: undefined }));
      await mode(bare, "first");
      await bare.click("#wrapSkip");
      await onCard(bare, "opener");
      await bare.keyboard.press("Escape");
      await closed(bare);
      await works(bare);
    },
  },
  // ---- it opens by itself ----
  {
    name: "it opens by itself only once nothing has to wait: until then nothing is on the screen and the app is as ever; then Play is lit, and Skip leads straight to the cards",
    async run({ page }) {
      await watchOpening(page);
      const d = drip(3);
      const { w } = await phone(page, { gate: d.gate, fixture: CLIP() });
      await settled(page);
      await fetching(page, w);
      await pass(page, 5000);
      const quiet = () => page.evaluate(() => [document.getElementById("wrapped").hidden, document.getElementById("phone").inert, !!globalThis.history.state?.matWrapped, document.getElementById("wrapped").contains(document.activeElement), localStorage.getItem("mat.wrappedSeen")]);
      assert.deepEqual(await quiet(), [true, false, false, false, null]);
      await page.click("#youBtn");
      await atRest(page, "#you");
      await page.keyboard.press("Escape");
      await until(() => page.evaluate(() => !document.getElementById("phone").classList.contains("you-open")), "the app is used meanwhile");
      assert.equal((await page.evaluate(() => globalThis.__opened)).length, 0);
      d.let(Infinity);
      await opens(page);
      const [first, ...more] = await page.evaluate(() => globalThis.__opened);
      assert.deepEqual([first, more], [{ mode: "first", play: true, cards: true, ink: false, sound: false }, []], "complete as it appears");
      await page.click("#wrapSkip");
      assert.notEqual(await page.evaluate(() => document.getElementById("wrapTake").dataset.mode), "wait");
      await onCard(page, "opener");
      const flat = w.log.flatMap((r) => (r.args.want || []).map(String));
      assert.equal(new Set(flat).size, flat.length, "nothing twice");
      assert.equal(await page.evaluate(() => globalThis.__modes.includes("wait")), false, "it never said it was getting anything");
    },
  },
  {
    name: "ready while a sheet is open, or a finger is on the page: it waits until that is over and a moment has passed",
    async run({ page, newPhone }) {
      const d = drip(3);
      const { backend } = await phone(page, { gate: d.gate });
      await settled(page);
      await page.click("#youBtn");
      await atRest(page, "#you");
      d.let(Infinity);
      await soon(page, ready, "all of it is ready");
      await pass(page, 5000);
      assert.equal(await showing(page), false, "not over Settings");
      await page.keyboard.press("Escape");
      await opens(page);
      const second = await newPhone();
      backend.wrapped.gate = null;
      await phone(second, { backend });
      const touch = (type, n) => second.evaluate(([type, n]) => document.getElementById("rail").dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { touches: Array(n).fill({}) })), [type, n]);
      await touch("touchstart", 1);
      await soon(second, ready, "all of it is ready");
      await pass(second, 5000);
      assert.equal(await showing(second), false, "not under a finger");
      await touch("touchend", 0);
      await pass(second, 1400);
      assert.equal(await showing(second), false, "nor at once");
      await second.evaluate(() => document.getElementById("rail").dispatchEvent(new Event("scroll")));
      await pass(second, 1400);
      assert.equal(await showing(second), false, "nor while the page glides on");
      await opens(second);
    },
  },
  {
    name: "ready while the app is not in front: it waits; and an app whose own moment is on is left alone",
    async run({ page }) {
      const d = drip(3);
      await phone(page, { gate: d.gate });
      await settled(page);
      await hide(page, true);
      d.let(Infinity);
      await soon(page, ready, "all of it is ready");
      await pass(page, 5000);
      assert.equal(await showing(page), false);
      await hide(page, false);
      await pass(page, 1000);
      assert.equal(await showing(page), false, "the reader looks first");
      await opens(page);
    },
  },
  {
    name: "the signal goes on the way: nothing is said and it is not seen; back, it carries on and opens",
    async run({ page, context }) {
      const h = hold(3);
      const { w } = await phone(page, { fixture: eight(), gate: h.gate });
      await settled(page);
      await fetching(page, w);
      await context.setOffline(true);
      h.open();
      await pass(page, 20000);
      assert.equal(await showing(page), false);
      assert.deepEqual(await page.evaluate(() => [localStorage.getItem("mat.wrappedSeen"), document.getElementById("phone").inert]), [null, false]);
      await context.setOffline(false);
      await opens(page);
      assert.equal(await page.evaluate(() => document.getElementById("wrapPlay").disabled), false);
      assert.equal(w.asked("wrapped"), 1);
    },
  },
  {
    name: "no answers for a while, though the phone says it has a network: a minute later it goes on by itself, and opens",
    async run({ page }) {
      const { w } = await phone(page, { fixture: eight(), gate: ({ n }) => (n > 3 ? "network" : undefined) });
      await settled(page);
      // Half a minute in the app loads once more of its own accord (it says that it is ready for no signal), and that
      // begins it again. After that there is nothing but its own minute.
      const go = async (secs) => { for (let i = 0; i < secs; i++) { await pass(page, 1000); await page.evaluate(() => 0); } };
      await go(55);
      assert.equal((await page.evaluate(() => globalThis.__matTest.wrappedWay.standing("whole"))).why, "failed");
      w.gate = null;
      const asked = w.asked();
      await go(30);
      assert.deepEqual([w.asked(), await showing(page)], [asked, false], "it has stopped");
      await go(40);
      await opens(page);
      assert.equal(w.asked("wrapped"), 1);
    },
  },
  {
    name: "a card's own video with a piece that never comes: after a second try it opens without it, and the card says Try again",
    timeout: 60000, // its own waits add up to 35 s
    async run({ page }) {
      const fixture = CLIP();
      const { id } = fixture.pack.cards[1].clip;
      const its = ({ args }) => (args.want || []).some(([x, n]) => x === id && n === 1);
      await watchPlays(page);
      const { w } = await phone(page, { fixture, gate: (r) => (its(r) ? "server" : undefined) });
      await settled(page);
      const tries = () => w.log.filter(its).length;
      await until(async () => { await pass(page, 1000); return tries() === 4; }, "it would not come", 15000);
      await pass(page, 5000);
      assert.deepEqual([tries(), await showing(page)], [4, false]);
      await until(async () => { await pass(page, 1000); return showing(page); }, "it opens without it", 15000);
      assert.equal(tries(), 8);
      await mode(page, "first");
      await page.click("#wrapSkip");
      await onCard(page, "opener");
      await go(page, 2);
      const is = await clip(page);
      assert.deepEqual([is.state, is.words, is.time], ["failed", "Try again", "Couldn’t get the video."]);
      await telling(page, async () => {
        w.gate = null;
        await tapClip(page);
        await clipIs(page, "before");
        await tapClip(page);
        await clipRuns(page);
      });
    },
  },
  {
    name: "the app is closed, or reloads for a new version, before it is ready: neither waits for it, it is not seen, and the next visit opens it",
    async run({ page }) {
      const h = hold(3);
      const { w } = await phone(page, { gate: h.gate });
      await settled(page);
      await fetching(page, w);
      await page.evaluate(() => { window.__notReloaded = true; });
      const answered = announce(page).catch(() => true);
      page.clock.fastForward(4000).catch(() => {});
      await until(() => page.evaluate(() => window.__notReloaded !== true).catch(() => true), "a new version is not held up");
      await answered;
      await settled(page);
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.wrappedSeen")), null);
      w.gate = null;
      h.open();
      await opens(page);
    },
  },
  {
    name: "switched off on the way, or once it is ready and waits: nothing opens, and nothing of it is left in the page",
    async run({ page, newPhone }) {
      const h = hold(3);
      const { backend, w } = await phone(page, { gate: h.gate });
      await settled(page);
      await fetching(page, w);
      w.to = "off";
      h.open();
      await pass(page, 5000);
      assert.equal(await showing(page), false);
      w.gate = null;
      w.to = "owner";
      const second = await newPhone();
      await phone(second, { backend });
      await settled(second);
      await second.click("#youBtn");
      await atRest(second, "#you");
      await soon(second, ready, "ready, behind Settings");
      await soon(second, () => document.getElementById("wrapped").childElementCount > 0, "and drawn");
      w.to = "off";
      await second.evaluate(() => globalThis.__matTest.store.refresh());
      await second.keyboard.press("Escape");
      await pass(second, 5000);
      assert.equal(await showing(second), false);
      assert.deepEqual(await second.evaluate(() => [document.getElementById("wrapped").childElementCount, localStorage.getItem("mat.wrappedSeen")]), [0, null]);
      await works(second);
    },
  },
  {
    name: "another version goes up while it waits for a good moment: that one opens, never the first",
    async run({ page }) {
      const { w } = await phone(page);
      await settled(page);
      await page.click("#youBtn");
      await atRest(page, "#you");
      await soon(page, ready, "ready, behind Settings");
      await soon(page, () => document.getElementById("wrapped").childElementCount > 0, "and drawn");
      await w.publish(load({ change: (s) => { s.video.tail = "second cut"; s.title.name = "Another name"; s.cards[0].tree.k[2].k = ["of ribbon, end to end."]; } }));
      await page.evaluate(() => globalThis.__matTest.store.refresh());
      await until(() => w.asked("wrapped") === 2, "it asks for the new one");
      await page.keyboard.press("Escape");
      await opens(page);
      assert.equal(await page.evaluate(() => document.querySelector("#wrapCol h3").textContent), "Another name");
      assert.equal((await page.evaluate(() => globalThis.__matTest.wrapped.video())).id, w.live.pack.video.id);
      await page.click("#wrapSkip");
      await onCard(page, "opener");
      assert.ok((await cards(page, (root) => root.querySelector(".card.on").textContent)).includes("of ribbon, end to end."));
    },
  },
  {
    name: "opened by hand on the way, or once it is ready: at once, with what is here, and nothing is fetched twice; it does not open again by itself",
    async run({ page, newPhone }) {
      const d = drip(3);
      const { backend, w } = await phone(page, { gate: d.gate });
      await settled(page);
      await fetching(page, w);
      await openRow(page);
      assert.equal(await page.evaluate(() => document.getElementById("wrapTake").dataset.mode), "load");
      d.let(Infinity);
      await mode(page, "first");
      await page.click("#wrapSkip");
      await onCard(page, "opener");
      const twice = (log) => { const all = log.flatMap((r) => (r.args.want || []).map(String)); return all.length - new Set(all).size; };
      assert.deepEqual([twice(w.log), w.asked("wrapped")], [0, 1]);
      await page.keyboard.press("Escape");
      await closed(page);
      await pass(page, 5000);
      assert.equal(await showing(page), false);
      // Ready, behind Settings: its row opens what is drawn.
      const second = await newPhone();
      w.gate = null;
      const from = w.log.length;
      await phone(second, { backend });
      await settled(second);
      await second.click("#youBtn");
      await atRest(second, "#you");
      await soon(second, ready, "ready, behind Settings");
      await soon(second, () => document.getElementById("wrapped").childElementCount > 0 && !document.getElementById("wrapPlay").disabled, "and drawn");
      await second.click("#setWrapped");
      assert.deepEqual([await showing(second), await second.evaluate(() => document.getElementById("wrapTake").dataset.mode)], [true, "first"]);
      await second.click("#wrapSkip");
      await onCard(second, "opener");
      assert.equal(twice(w.log.slice(from)), 0);
      await second.keyboard.press("Escape");
      await closed(second);
      assert.equal(await second.evaluate(() => document.activeElement.id), "youBtn");
    },
  },
  {
    name: "a browser that cannot play it as it arrives: it opens by itself with the whole video here",
    async run({ page }) {
      await watchVideo(page, { without: ["MediaSource", "ManagedMediaSource"] });
      await watchOpening(page);
      let last;
      const shut = new Promise((r) => (last = r));
      const fixture = load();
      const { id } = fixture.pack.video;
      const { w } = await phone(page, { fixture, gate: ({ args }) => ((args.want || []).some(([x, n]) => x === id && n === 3) ? shut : undefined) });
      await until(async () => { await page.clock.runFor(100); return videoPieces(w) === 4; }, "the last piece is on its way");
      await pass(page, 5000);
      assert.equal(await showing(page), false, "two pieces are not enough here");
      last();
      await opens(page);
      assert.deepEqual(await page.evaluate(() => [globalThis.__opened[0].play, globalThis.__made.includes("video/mp4")]), [true, true]);
      await page.click("#wrapPlay");
      await mode(page, "play");
      await runs(page, (f) => f.at > 0.3, "it plays");
    },
  },
  {
    name: "a look-only link: it opens by itself in the same way, with nothing on the screen before",
    async run({ page }) {
      await watchOpening(page);
      const h = hold(3);
      const { w } = await phone(page, { to: "all", viewer: "Nana", tab: "days", gate: h.gate });
      await settled(page);
      await fetching(page, w);
      await pass(page, 5000);
      assert.equal(await showing(page), false);
      h.open();
      await opens(page);
      assert.deepEqual(await page.evaluate(() => globalThis.__opened), [{ mode: "first", play: true, cards: true, ink: false, sound: false }]);
    },
  },
  {
    name: "the app's own requests go first: while one is on its way nothing more of it is asked for",
    async run({ page }) {
      const d = drip(3);
      const { backend, w } = await phone(page, { fixture: eight(), gate: d.gate });
      await settled(page);
      await fetching(page, w);
      let go;
      const shut = new Promise((r) => (go = r));
      const { handle } = backend;
      let out = 0;
      backend.handle = async (body) => {
        if (body.action === "load" || body.action === "rev") {
          out++;
          await shut;
        }
        return handle(body);
      };
      page.evaluate(() => { globalThis.__matTest.store.refresh(); });
      await until(() => out > 0, "the app asks for the trip");
      const n = w.asked();
      await page.mouse.move(195, 300);
      await page.mouse.down(); // what is here could open by now: held, so that it does not
      d.let(Infinity);
      await pass(page, 5000);
      assert.equal(w.asked(), n);
      await page.mouse.up();
      go();
      await opens(page);
      assert.ok(w.asked() > n);
    },
  },
  // ---- one of its videos by itself (its ways in: wrappedtab.e2e.cjs) ----
  ...[["video", 4], ["c02", 3.17]].map(([what, secs]) => ({
    name: "one video by itself (" + what + "): fetched alone; a tap plays it at once with sound; at the end Watch again or Done; the X, Back and Escape lead back",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      const { w } = await phone(page, { ...SEEN, fixture: CLIP() });
      await settled(page);
      await pass(page, 2000);
      assert.equal(w.asked(), 0);
      const standing = () => page.evaluate((what) => globalThis.__matTest.wrappedWay.standing(what), what);
      assert.equal((await standing()).ready, false);
      await page.evaluate((what) => globalThis.__matTest.wrappedWay.fetch(what), what);
      await until(async () => (await standing()).ready, "it is ready");
      const { pack } = w.live;
      const id = what === "video" ? pack.video.id : pack.cards[1].clip.id;
      const only = () => [...new Set(w.log.flatMap((r) => (r.args.want || []).map(([x]) => x)))];
      assert.deepEqual([only(), await showing(page)], [[id], false]);
      // A way in of the test's own, so that the tap is a real one.
      await page.evaluate((what) => {
        const b = document.createElement("button");
        b.id = "way";
        b.style.cssText = "position:fixed;left:0;top:0;width:60px;height:60px;z-index:900";
        b.addEventListener("click", () => {
          globalThis.__matTest.wrappedWay.open(what, b);
          globalThis.__tap = [document.getElementById("wrapTake").dataset.mode, document.querySelector("#wrapFrame video").muted];
        });
        document.body.append(b);
      }, what);
      await page.click("#way");
      assert.deepEqual(await page.evaluate(() => globalThis.__tap), ["play", false], "in the tap itself");
      await runs(page, (f) => f.at > 0.3 && !f.paused && !f.muted, "it plays");
      const keys = () => page.evaluate(() => {
        const box = document.getElementById("wrapBar").getBoundingClientRect();
        const all = [...document.querySelectorAll("#wrapBar button")].map((b) => b.getBoundingClientRect());
        const time = document.querySelector("#wrapBar .wt-clock").getBoundingClientRect();
        return { words: [...document.querySelectorAll("#wrapBar button")].map((b) => b.textContent), in: box.left >= 0 && box.right <= innerWidth && all.every((r) => r.left >= 0 && r.right <= innerWidth), apart: time.right <= all[0].left + 0.5 };
      });
      assert.deepEqual(await keys(), { words: ["Pause", "Mute", "Done"], in: true, apart: true });
      const it = await page.evaluate(() => { const v = document.querySelector("#wrapFrame video"); return [v.controls, v.disablePictureInPicture, v.disableRemotePlayback, v.getAttribute("controlslist"), v.getAttribute("x-webkit-airplay")]; });
      assert.deepEqual(it, [false, true, true, "nodownload noplaybackrate noremoteplayback", "deny"]);
      await hide(page, true);
      assert.deepEqual([await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2).id), (await film(page)).paused], ["wrapCover", true]);
      await hide(page, false);
      await press(page, 1);
      await soon(page, () => document.querySelector("#wrapBar button").textContent === "Watch again", "its end");
      assert.deepEqual([await showing(page), await page.evaluate(() => !!document.getElementById("wrapCards")), await keys()], [true, false, { words: ["Watch again", "Mute", "Done"], in: true, apart: true }]);
      assert.ok(Math.abs((await film(page)).at - secs) < 0.5);
      await press(page, 1);
      await runs(page, (f) => f.at > 0.2 && f.at < 2 && !f.paused, "again from the start");
      await press(page, 3);
      await closed(page, "Done");
      assert.equal(await page.evaluate(() => document.activeElement.id), "way");
      const asked = w.asked();
      for (const out of ["x", "Back", "Escape"]) {
        assert.equal((await standing()).ready, true, "still in memory");
        await page.click("#way");
        await runs(page, (f) => f.at > 0.1, "it plays");
        if (out === "x") await page.click("#wrapX");
        else if (out === "Back") await page.evaluate(() => globalThis.history.back());
        else await page.keyboard.press("Escape");
        await closed(page, out);
        await until(() => page.evaluate(() => !globalThis.history.state || !globalThis.history.state.matWrapped), "its state is off the history");
      }
      assert.deepEqual([w.asked(), only()], [asked, [id]], "and nothing else was ever asked for");
      await works(page);
    },
  })),
  ...["ended", "pause"].map((told) => ({
    name: "one video by itself, Watch again: " + (told === "ended" ? "an end" : "only a stop") + " told late, before it has moved, does not leave it on the first picture; its own end does, and so does Pause",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      await phone(page, { ...SEEN, fixture: CLIP() });
      await settled(page);
      await page.evaluate(() => globalThis.__matTest.wrappedWay.fetch("video"));
      await until(async () => (await page.evaluate(() => globalThis.__matTest.wrappedWay.standing("video"))).ready, "it is ready");
      await page.evaluate(() => {
        const b = document.createElement("button");
        b.id = "way";
        b.style.cssText = "position:fixed;left:0;top:0;width:60px;height:60px;z-index:900";
        b.addEventListener("click", () => globalThis.__matTest.wrappedWay.open("video", b));
        document.body.append(b);
      });
      await page.click("#way");
      const label = () => page.evaluate(() => document.querySelector("#wrapBar button").textContent);
      await runs(page, (f) => f.ended, "its end");
      await until(async () => (await label()) === "Watch again", "Watch again");
      // The next play is told of the end (or the stop) at once, as Safari's engine does now and then.
      await page.evaluate((told) => {
        const v = document.querySelector("#wrapFrame video");
        const { play } = v;
        globalThis.__late = 0;
        v.play = function () {
          const p = play.call(v);
          if (globalThis.__late++ === 0) {
            v.pause();
            if (told === "ended") v.dispatchEvent(new Event("ended"));
          }
          return p;
        };
      }, told);
      await press(page, 1);
      await runs(page, (f) => f.at > 0.2 && f.at < 2 && !f.paused, "again from the start");
      assert.equal(await label(), "Pause");
      assert.equal(await page.evaluate(() => globalThis.__late), 2, "begun once more, not over and over");
      await runs(page, (f) => f.ended, "its own end");
      await until(async () => (await label()) === "Watch again", "Watch again at its own end");
      assert.equal(await page.evaluate(() => globalThis.__late), 2);
      // Pause right after Watch again stays a pause.
      await page.evaluate(() => {
        const key = () => document.querySelector("#wrapBar button");
        key().click();
        key().click();
      });
      await until(async () => (await label()) === "Play", "paused at once");
      await page.clock.runFor(1500);
      assert.deepEqual([(await film(page)).paused, await label(), await page.evaluate(() => globalThis.__late)], [true, "Play", 3]);
    },
  })),
  {
    name: "one video by itself, asked for before it is here: its page says so, Try again works, then Play; it is not having seen the whole",
    async run({ page, newPhone }) {
      const fixture = CLIP();
      const { pack } = fixture;
      const { backend, w } = await phone(page, { fixture, gate: ({ action }) => (action === "wrappedPieces" ? "network" : undefined) });
      const second = await newPhone();
      await phone(second, { backend });
      for (const [p, what] of [[page, "video"], [second, "c02"]]) {
        w.gate = ({ action }) => (action === "wrappedPieces" ? "network" : undefined);
        await settled(p);
        await p.evaluate((what) => globalThis.__matTest.wrappedWay.open(what), what);
        assert.equal(await showing(p), true);
        await soon(p, () => document.querySelector(".wt-load .wt-line").textContent === "Couldn’t get the video.", "it says so", { step: 1000 });
        w.gate = null;
        await p.click("#wrapRetry");
        await mode(p, "first");
        await p.click("#wrapPlay");
        await mode(p, "play");
        await runs(p, (f) => f.at > 0.3 && !f.muted, "it plays");
        await p.click("#wrapX");
        await closed(p);
        await pass(p, 5000);
        assert.deepEqual([await showing(p), await p.evaluate(() => localStorage.getItem("mat.wrappedSeen"))], [false, null], "nor does the whole open over it");
      }
      // A card that has none: nothing opens.
      await page.evaluate(() => globalThis.__matTest.wrappedWay.open("c01"));
      await closed(page);
      assert.ok(pack.cards[0].clip === undefined || pack.cards[0].clip === null);
      await works(page);
    },
  },
  {
    // Safari goes on asking for a file for a moment after its player was put down; an address let go by then is an
    // error in its log ("WebKitBlobResource error 1"). No clock knows when that moment is over.
    name: "a video's file has one address for as long as it is in hand, by itself and on its card; switched off, it is let go",
    async run({ page }) {
      await watchFiles(page);
      const { w } = await phone(page, { ...SEEN, fixture: CLIP() });
      await settled(page);
      for (const round of [0, 1]) {
        await page.evaluate(() => globalThis.__matTest.wrappedWay.open("c02"));
        if (!round) {
          await mode(page, "first");
          await page.click("#wrapPlay");
        }
        await runs(page, (f) => f.at > 0.1 && !f.paused, "it plays");
        await page.click("#wrapX");
        await closed(page);
        await pass(page, 5000);
        assert.deepEqual(await files(page), ["kept"], "watched " + (round + 1) + " times");
      }
      await openRow(page);
      await mode(page, "first");
      await page.click("#wrapSkip");
      await onCard(page, "opener");
      await go(page, 2);
      await clipIs(page, "before");
      await tapClip(page);
      await clipRuns(page);
      await right(page);
      await pass(page, 5000);
      assert.deepEqual(await files(page), ["kept"], "and on its card");
      await page.keyboard.press("Escape");
      await closed(page);
      w.to = "off";
      await page.evaluate(() => globalThis.__matTest.store.refresh());
      await soon(page, () => globalThis.__gone.includes(globalThis.__files[0]), "it is let go");
    },
  },
  {
    name: "another version of the pack: the old one's video lets its address go, the new one's keeps its own",
    async run({ page }) {
      await watchFiles(page);
      const { w } = await phone(page, { ...SEEN, fixture: CLIP({ tail: "first cut" }) });
      await settled(page);
      const watch = async () => {
        await page.evaluate(() => globalThis.__matTest.wrappedWay.open("c02"));
        await mode(page, "first");
        await page.click("#wrapPlay");
        await runs(page, (f) => f.at > 0.1 && !f.paused, "it plays");
      };
      await watch();
      await page.click("#wrapX");
      await closed(page);
      await w.publish(CLIP({ tail: "second cut" }));
      await page.evaluate(() => globalThis.__matTest.store.refresh());
      await watch();
      await pass(page, 3000);
      assert.deepEqual(await files(page), ["gone", "kept"]);
      const f = await film(page);
      assert.equal(f.paused && !f.ended, false, "it plays on");
    },
  },
  {
    name: "one video by itself that cannot be played as it arrives, or runs out for good: the whole file, or its page with Try again; never the cards",
    async run({ page, newPhone }) {
      await watchVideo(page, { drop: 3 });
      const { backend, w } = await phone(page, { ...SEEN, fixture: eight() });
      await settled(page);
      await page.evaluate(() => globalThis.__matTest.wrappedWay.open("video"));
      await soon(page, () => globalThis.__made.includes("video/mp4") && !document.getElementById("wrapPlay").disabled, "Play wakes on the whole file");
      await page.click("#wrapPlay");
      await runs(page, (f) => f.at > 0.3, "it plays");
      const second = await newPhone();
      const { id } = w.live.pack.video;
      w.gate = ({ args }) => ((args.want || []).some(([x, n]) => x === id && n > 1) ? "network" : undefined);
      await phone(second, { ...SEEN, backend });
      await settled(second);
      await second.evaluate(() => globalThis.__matTest.wrappedWay.open("video"));
      await mode(second, "first");
      await second.click("#wrapPlay");
      await soon(second, () => document.getElementById("wrapTake").dataset.mode === "load" && !document.getElementById("wrapRetry").hidden, "it says that no more comes", { step: 500, timeout: 15000 });
      w.gate = null;
      await second.click("#wrapRetry");
      await mode(second, "first");
      await second.click("#wrapPlay");
      await soon(second, () => document.querySelector("#wrapBar button").textContent === "Watch again", "to its end", { timeout: 15000 });
      assert.equal(await second.evaluate(() => !!document.getElementById("wrapCards")), false);
    },
  },
];
