// The optional section's logic (js/wrapped.js), no page: when it opens by
// itself, what is asked for in which order, and what each kind of trouble does.
// The backend is the real one in memory (tests/fixtures/wrapped/); the clock is a fake one.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { fakePhotoIDB } from "./photo-idb.mjs";
import * as WRAPPED from "../js/wrapped.js";
import { TIMES, codeOf, makePack, run } from "./wrapped-clock.mjs";
import { AHEAD_MS, AT_ONCE, BUSY_MAX_MS, BUSY_WAIT_MS, LOOK_MS, PIECE_TIMEOUT_MS, QUIET_MS, RETRIES, SEEN_KEY, STEADY, STILL_MS, YIELD_MS, AHEAD_AT_ONCE, AHEAD_LEAST, AHEAD_MOST, HOST_AT_ONCE, OPEN, aheadPieces, createHeadStart, createTakeover, createWrapped, forgetTab, handheld, outlasts, partsOf, planRequests, stillness, takeoverDue, toBegin, videoType, wordFrom } from "../js/wrapped.js";

const require = createRequire(import.meta.url);
const { desk, load, sha, withClip, withExtra } = require("./fixtures/wrapped/fixture.cjs");
const { withPlay, withStay } = require("./fixtures/wrapped/play.cjs");
const { makeBackend, ownKey, viewerKey } = require("./e2e/helpers.cjs");
const SEED = require("./fixtures/seed.json");

const LIB = await import("../js/wrappedlock.js");
const { createKeep } = await import("../js/wrappedkeep.js");
const { standCaches, standHost } = await import("./wrapped-host.mjs");
const { VAULT_DB, createVault } = await import("../js/wrappedvault.js");
const { vaultIDB } = await import("./vault-idb.mjs");

const wordOf = ({ pack }) => ({ on: true, v: pack.v, label: pack.label, title: pack.title });
// Hashing is the one thing here done off the main thread: counted, so settle waits for it.
let hashing = 0;
const hashOf = async (buffer) => {
  hashing++;
  try {
    return Buffer.from(await crypto.subtle.digest("SHA-256", buffer)).toString("hex");
  } finally {
    hashing--;
  }
};
const counted = (fn) => async (...args) => {
  hashing++;
  try {
    return await fn(...args);
  } finally {
    hashing--;
  }
};
const LOCKS = { ...LIB, baseKeys: counted(LIB.baseKeys), chunkName: counted(LIB.chunkName), markOf: counted(LIB.markOf), open: counted(LIB.open) };
// The vault over a stand-in database, waited for as the hashing is.
const vaultOf = (idb) => { const v = createVault({ indexedDB: idb }); return { ...v, read: counted(v.read), write: counted(v.write), touch: counted(v.touch), wipe: counted(v.wipe) }; };
// 60 turns in a row with nothing being hashed.
const settle = async () => {
  for (let i = 0; i < 60; i = hashing ? 0 : i + 1) await new Promise((r) => setImmediate(r));
};

// For what has to come: until it has, however slow the machine.
async function until(check, what) {
  for (const end = Date.now() + 10000; !check(); ) {
    if (Date.now() > end) throw new Error("not within 10 s: " + what);
    await new Promise((r) => setTimeout(r, 2));
  }
}

// One phone: its storage, a clock moved by hand, and the backend. whole: its browser cannot play the video while it
// arrives, so it waits for all of it, checked. plain: a backend from before an answer held several pieces, or the
// list the first of the video: one piece a request, and which is asked for when is easy to see.
function phone({ fixture = load(), indexedDB = fakePhotoIDB(), who = "Mika", digest = hashOf, storage, whole = true, viewer = false, plain = true, keep = null, vault = null } = {}) {
  const be = makeBackend({ ...SEED, wrapped: {} });
  const w = desk(be, fixture, { to: "all" });
  const p = { w, backend: be, indexedDB, who, online: true, shown: true, busy: false, t: 0, timers: [], waits: [], options: [], most: 0 };
  const store = new Map();
  p.storage = storage || { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  let out = 0;
  const api = async (action, args, opts) => {
    p.options.push(opts);
    p.most = Math.max(p.most, ++out);
    try {
      const env = await be.handle({ key: viewer ? viewerKey(be, "Nana") : ownKey(be, p.who), action, args: plain ? { ...args, lead: undefined } : args });
      if (!env.ok) throw Object.assign(new Error("refused"), { code: env.error });
      if (plain) for (const k of ["most", "books"]) delete env.data[k];
      return { rev: env.rev, data: env.data };
    } catch (e) {
      throw e.code ? e : Object.assign(new Error("no answer"), { code: "network" });
    } finally {
      out--;
    }
  };
  const later = (fn, ms) => {
    p.waits.push(ms);
    p.timers.push({ at: p.t + ms, fn });
  };
  p.pass = async (ms) => {
    p.t += ms;
    const due = p.timers.filter((x) => x.at <= p.t);
    p.timers = p.timers.filter((x) => x.at > p.t);
    for (const x of due) x.fn();
    await settle();
  };
  p.wrapped = createWrapped({ api, storage: p.storage, online: () => p.online, now: () => p.t, later, who: () => p.who, shown: () => p.shown, busy: () => p.busy, loading: () => !!p.loading, digest, chance: () => p.chance || 0, indexedDB, keep: keep && keep(p, later), vault: vault && vaultOf(vault), link: () => p.link || "link of " + p.who });
  if (whole) p.wrapped.whole();
  p.said = () => p.wrapped.state();
  p.wants = () => w.log.filter((r) => r.action === "wrappedPieces").map((r) => r.args.want);
  return p;
}
async function started(opts) {
  const p = phone(opts);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  return p;
}
const text = async (blob) => Buffer.from(await blob.arrayBuffer());

test("handheld: a phone or a tablet, an iPad that calls itself a Mac included; not a computer", () => {
  const page = ({ points = 0, platform = "", ...media } = {}) => ({
    navigator: { maxTouchPoints: points, platform },
    matchMedia: (q) => ({ matches: q === "(pointer: " + media.pointer + ")" }),
  });
  assert.equal(handheld(page({ pointer: "coarse", points: 5, platform: "iPhone" })), true);
  assert.equal(handheld(page({ pointer: "coarse", points: 5, platform: "Linux armv81" })), true);
  assert.equal(handheld(page({ pointer: "coarse", points: 5, platform: "MacIntel" })), true, "an iPad");
  assert.equal(handheld(page({ pointer: "fine", points: 5, platform: "MacIntel" })), true, "an iPad with a trackpad");
  assert.equal(handheld(page({ pointer: "coarse", platform: "" })), true, "a phone that does not count its points");
  assert.equal(handheld(page({ pointer: "fine", platform: "MacIntel" })), false, "a Mac");
  assert.equal(handheld(page({ pointer: "fine", points: 1, platform: "MacIntel" })), false);
  assert.equal(handheld(page({ pointer: "fine", points: 10, platform: "Win32" })), false, "a laptop whose screen also takes a touch");
  assert.equal(handheld(page({ pointer: "none", platform: "Linux x86_64" })), false);
  assert.equal(handheld({}), false, "one that cannot say");
  assert.equal(handheld({ navigator: {}, matchMedia: () => { throw new Error("no"); } }), false);
});

test("takeoverDue: a fresh word, not seen, the trip ready, nothing in the way, no pretend day", () => {
  const yes = { word: { on: true }, seen: false, status: "ready", busy: false, demo: null };
  assert.equal(takeoverDue(yes), true);
  for (const no of [{ word: null }, { word: undefined }, { seen: true }, { status: "nokey" }, { status: "error" }, { busy: true }, { demo: "2037-12-12" }]) {
    assert.equal(takeoverDue({ ...yes, ...no }), false, JSON.stringify(no));
  }
});

test("wordFrom takes the word load gives and nothing else", () => {
  const word = wordOf(load());
  assert.deepEqual(wordFrom(word), word);
  for (const bad of [null, undefined, "on", {}, { ...word, on: "true" }, { ...word, v: "../x" }, { ...word, label: "" }, { ...word, label: "x".repeat(41) }, { ...word, label: 5 }, { ...word, title: null }, { ...word, title: { ...word.title, word: "paper" } }, { ...word, title: { ...word.title, word: "LONGERWORD" } }, { ...word, title: { ...word.title, dates: 3 } }]) {
    assert.equal(wordFrom(bad), null, JSON.stringify(bad));
  }
});

test("partsOf: how many pieces, and each one's characters", () => {
  assert.deepEqual(partsOf(3, 8), [4]);
  assert.deepEqual(partsOf(6, 8), [8]);
  assert.deepEqual(partsOf(7, 8), [8, 4]);
  assert.deepEqual(partsOf(810001, 1080000), [1080000, 4]);
  assert.deepEqual(partsOf(13700000, 1080000).length, 17);
  assert.deepEqual(partsOf(24 * 810000, 540000), Array(48).fill(540000));
});

test("planRequests: in the order wanted, up to so many characters and pairs, always at least one", () => {
  const p = (id, chars, n = 0) => ({ id, n, chars });
  assert.deepEqual(planRequests([p("a", 40), p("b", 40), p("c", 40)], 100, 24), [[["a", 0], ["b", 0]], [["c", 0]]]);
  assert.deepEqual(planRequests([p("a", 400), p("b", 4)], 100, 24), [[["a", 0]], [["b", 0]]]);
  assert.deepEqual(planRequests([p("a", 1), p("a", 1, 1), p("b", 1)], 100, 2), [[["a", 0], ["a", 1]], [["b", 0]]]);
  assert.deepEqual(planRequests([], 100, 24), []);
});

test("toBegin: how much of the video has to be here before it plays, at the speed so far", () => {
  const sizes = [100, 100, 100, 100, 100, 100, 100, 50]; // 750 bytes
  assert.equal(STEADY, 1.25);
  assert.equal(toBegin(sizes, 10, null), 750, "nothing measured yet: all of it");
  assert.equal(toBegin(sizes, 10, Infinity), 200, "two pieces at the least");
  assert.equal(toBegin(sizes, 10, 75), 200, "fast enough by more than the margin: (750 - 200) / 75 * 1.25 = 9.2 s");
  assert.equal(toBegin(sizes, 10, 40), 500, "the rest (320) comes in 8 of the 10 s: 430, so five pieces");
  assert.equal(toBegin(sizes, 10, 1), 750, "too slow: all of it");
  assert.equal(toBegin([100], 10, 1000), 100);
  assert.equal(toBegin([100, 20], 10, 1000), 120);
});

test("videoType: what the browser is asked, read from the start of the file", () => {
  const buffer = (b) => new Uint8Array(b).buffer;
  const file = readFileSync(new URL("fixtures/wrapped/v.mp4", import.meta.url));
  assert.equal(videoType(buffer(file)), 'video/mp4; codecs="avc1.64000d, mp4a.40.2"');
  const silent = Buffer.from(file);
  silent.write("xxxx", silent.indexOf("mp4a"));
  assert.equal(videoType(buffer(silent)), 'video/mp4; codecs="avc1.64000d"');
  assert.equal(videoType(buffer(Buffer.from("no video at all"))), "");
  assert.equal(videoType(buffer(Buffer.from("....avcC"))), "");
  assert.equal(videoType(null), "");
});

test("played while it arrives: at a good speed two pieces are enough; each piece is handed out as it came, in order", async () => {
  const p = phone({ whole: false });
  let go;
  const more = new Promise((r) => (go = r));
  p.w.gate = ({ n }) => (n > 3 ? more.then(() => undefined) : undefined); // the list and two pieces
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  const { video } = p.w.live.pack;
  const size = 405000;
  assert.equal(p.wrapped.streams(), true);
  assert.deepEqual(p.said().video, { id: p.w.live.pack.video.id, got: 2 * size, total: 2 * size, ready: true, have: 2, pieces: 4 });
  assert.equal(p.wrapped.piece(1).byteLength, size);
  assert.equal(p.wrapped.piece(2), null);
  assert.equal(await p.wrapped.video(), null, "no whole file on this way");
  go();
  await settle();
  assert.deepEqual([p.said().phase, p.said().video.have, p.said().cards.ready], ["idle", 4, true]);
  const all = Buffer.concat([0, 1, 2, 3].map((n) => Buffer.from(p.wrapped.piece(n))));
  assert.equal(sha(all), video.id);
  assert.equal(await p.wrapped.video(), null);
  // Opened again in the visit: all of it is still here.
  const n = p.w.log.length;
  p.wrapped.stop();
  assert.equal(p.wrapped.piece(0), null);
  p.wrapped.start();
  await settle();
  assert.deepEqual([p.said().video.ready, p.said().video.have, p.w.log.length], [true, 4, n]);
});

test("played while it arrives, on a slow line: it waits for what the speed so far asks for, and a later piece that comes first is not counted", async () => {
  const p = phone({ whole: false, fixture: load({ change: (s) => { s.video.secs = 8; } }) });
  const waiting = [];
  p.w.gate = ({ action }) => (action === "wrappedPieces" ? new Promise((r) => waiting.push(() => r(undefined))) : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  const { bytes } = p.w.live.pack.video;
  assert.deepEqual(p.said().video, { id: p.w.live.pack.video.id, got: 0, total: bytes, ready: false, have: 0, pieces: 4 });
  // The second piece first, after 4 s: 101 kB a second, so 648 kB come while it plays, and the rest has to be here.
  await p.pass(4000);
  waiting[1]();
  await settle();
  assert.deepEqual(p.said().video, { id: p.w.live.pack.video.id, got: 0, total: 1215000, ready: false, have: 0, pieces: 4 });
  waiting[0]();
  await settle();
  const s = p.said().video;
  assert.deepEqual([s.got, s.have, s.ready], [810000, 2, false], "what is here plays for 4 s, and an answer takes as long");
  assert.equal(s.total, 1215000);
  waiting[2]();
  await settle();
  assert.deepEqual([p.said().video.have, p.said().video.ready], [3, true]);
});

test("closed with half of it here and opened again: what was measured in this visit still counts", async () => {
  const p = phone({ whole: false });
  p.w.gate = ({ n }) => (n > 3 ? "network" : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  p.wrapped.stop();
  p.wrapped.start();
  await settle();
  assert.deepEqual([p.said().video.have, p.said().video.ready], [2, true]);
});

test("the browser will not play it as it arrives: from then on the whole file, checked, for the rest of the visit", async () => {
  const p = await started({ whole: false });
  const n = p.w.log.length;
  p.wrapped.whole();
  assert.equal(p.said().video.ready, false, "not before it is checked");
  await settle();
  assert.deepEqual([p.wrapped.streams(), p.said().video.ready, p.w.log.length], [false, true, n]);
  assert.equal(sha(await text(await p.wrapped.video())), p.w.live.pack.video.id);
  p.wrapped.stop();
  p.wrapped.start();
  await settle();
  assert.ok(await p.wrapped.video());
  assert.equal(p.w.log.length, n);
  // Wrong when it is checked: fetched once more.
  const q = phone({ whole: false });
  let bad = true;
  q.w.answered = (action, data) => {
    if (bad && action === "wrappedPieces") for (const part of data.parts) if (part[0] === q.w.live.pack.video.id && part[1] === 1) part[2] = "AAAA" + part[2].slice(4);
    return data;
  };
  q.wrapped.loaded(wordOf(q.w.live));
  q.wrapped.start();
  await settle();
  bad = false;
  q.wrapped.whole();
  await settle();
  assert.equal(q.said().video.ready, true);
  assert.equal(sha(await text(await q.wrapped.video())), q.w.live.pack.video.id);
});

test("it fetches everything: the video first, then the look, then the pictures, five requests at most on their way", async () => {
  const p = await started();
  const { pack, assets } = p.w.live;
  assert.equal(p.w.asked("wrapped"), 1);
  const order = p.wants().flat().map(([id]) => id);
  const own = [pack.css, ...pack.fonts, ...pack.cards.map((c) => c.tree)].map((a) => a.id);
  const at = (id) => order.indexOf(id);
  const pics = pack.cards.flatMap((c) => c.pics.map((x) => x.id));
  assert.equal(order.slice(0, 4).every((id) => id === pack.video.id), true, "the video before all else");
  assert.ok(Math.max(...own.map(at)) < Math.min(...pics.map(at)), "styles, font and cards before the pictures");
  assert.ok(p.most <= AT_ONCE, "at most " + AT_ONCE + ", was " + p.most);
  assert.ok(p.options.every((o) => o.timeoutMs === PIECE_TIMEOUT_MS));
  const s = p.said();
  assert.deepEqual([s.phase, s.why], ["idle", ""]);
  assert.deepEqual(s.video, { id: pack.video.id, got: pack.video.bytes, total: pack.video.bytes, ready: true, have: 4, pieces: 4 });
  assert.deepEqual(s.cards, { got: 6, total: 6, ready: true });
  const video = await p.wrapped.video();
  assert.equal(video.type, "video/mp4");
  assert.equal(sha(await text(video)), pack.video.id);
  const all = await p.wrapped.cards();
  assert.equal(all.css, assets[pack.css.id].toString());
  assert.deepEqual(all.fonts.map(({ buffer, ...f }) => [f, sha(Buffer.from(buffer))]), pack.fonts.map(({ id, bytes, ...f }) => [f, id]));
  assert.deepEqual(all.cards.map((c) => c.id), ["c01", "c04", "c02", "c03", "c05"]);
  assert.equal(all.cards[0].tree.c, "card opener");
  assert.equal(sha(await text(Object.values(all.cards[0].pics)[0])), Object.keys(all.cards[0].pics)[0]);
  assert.deepEqual([all.cards[1].steps, all.cards[1].flash], [3, 2]);
});

test("the figures move, and what the opening screen needs is known as soon as the first answer is in", async () => {
  const p = phone();
  const seen = [];
  p.wrapped.subscribe((s) => seen.push(s.video.got));
  assert.equal(p.wrapped.about(), null);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  p.wrapped.start(); // again: nothing twice
  await settle();
  assert.ok(new Set(seen).size > 3, "several figures: " + [...new Set(seen)]);
  assert.deepEqual([...seen].sort((a, b) => a - b), seen, "never back");
  assert.deepEqual(p.wrapped.about().video, { secs: 4, w: 180, h: 320 });
  assert.equal(p.w.asked("wrapped"), 1);
  const flat = p.wants().flat().map(String);
  assert.equal(new Set(flat).size, flat.length, "no piece asked for twice");
});

test("closed and opened again in the same visit it fetches nothing, with no signal either; the next visit fetches it all", async () => {
  const p = await started();
  const n = p.w.log.length;
  p.wrapped.stop();
  assert.deepEqual([p.said().video.total, await p.wrapped.video()], [0, null], "closed: nothing of it is handed out");
  p.online = false;
  p.wrapped.start();
  await settle();
  assert.equal(p.w.log.length, n);
  assert.deepEqual([p.said().phase, p.said().video.ready, p.said().cards.ready], ["idle", true, true]);
  assert.ok((await p.wrapped.video()) && (await p.wrapped.cards()));
  const next = await started();
  assert.equal(next.w.log.length, n);
});

test("closed half way and opened again it carries on where it stopped", async () => {
  const p = phone();
  p.w.gate = ({ n }) => (n > 4 ? new Promise(() => {}) : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  const { got, total } = p.said().video;
  assert.ok(got > 0 && got < total);
  p.wrapped.stop();
  p.w.gate = null;
  const before = p.wants().length;
  p.wrapped.start();
  await settle();
  assert.deepEqual([p.said().video.got, p.said().video.ready, p.said().cards.ready], [total, true, true]);
  assert.equal(p.w.asked("wrapped"), 1);
  assert.equal(p.wants().slice(before).flat().some(([id, i]) => id === p.w.live.pack.video.id && i < 3), false, "what had come is not asked for again");
});

test("under another person's link nothing of the one before is used: the cards are in that person's order", async () => {
  const p = await started();
  p.wrapped.stop();
  p.who = "Aron";
  const before = p.wants().length;
  p.wrapped.start();
  await settle();
  assert.equal(p.w.asked("wrapped"), 2);
  assert.equal(p.wants().slice(before).flat().length, p.wants().slice(0, before).flat().length);
  assert.deepEqual((await p.wrapped.cards()).cards.map((c) => c.id), ["c01", "c02", "c03", "c04", "c05"]);
});

test("first('cards') puts the pictures before the rest of the video", async () => {
  const p = phone({ fixture: load({ change: (s) => { s.video.pad = 5000000; } }) });
  const more = drip(p, 2);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  const before = p.wants().length;
  p.wrapped.first("cards");
  await more(Infinity);
  const pic = new Set(p.w.live.pack.cards.flatMap((c) => c.pics.map((x) => x.id)));
  const next = p.wants().slice(before).flat().map(([id]) => id);
  assert.equal(next[0], p.w.live.pack.css.id, "their styles first");
  assert.ok(next.findLastIndex((id) => pic.has(id)) < next.indexOf(p.w.live.pack.video.id), "the rest of the video after the last picture");
  assert.equal(p.said().video.ready, true);
});

test("a piece that fails is tried again after 2, 5 and 10 s, then it says so; Try again carries on", async () => {
  const p = phone();
  p.w.gate = ({ action, args }) => (action === "wrappedPieces" && args.want.some(([id, n]) => id === p.w.live.pack.video.id && n === 1) ? "network" : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  for (const ms of RETRIES) {
    assert.equal(p.said().phase, "loading");
    await p.pass(ms - 1);
    assert.equal(p.said().phase, "loading", "not before " + ms);
    await p.pass(1);
  }
  assert.deepEqual([p.said().phase, p.said().why], ["stalled", "failed"]);
  assert.deepEqual(p.waits, RETRIES);
  assert.equal(p.said().video.ready, false);
  p.w.gate = null;
  p.wrapped.retry();
  await settle();
  assert.deepEqual([p.said().phase, p.said().video.ready, p.said().cards.ready], ["idle", true, true]);
});

test("busy waits 5 s each time without being counted, for up to 3 minutes", async () => {
  const p = phone();
  p.w.gate = ({ action }) => (action === "wrapped" ? "busy" : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  for (let t = 0; t < BUSY_MAX_MS; t += BUSY_WAIT_MS) {
    assert.equal(p.said().phase, "loading", "at " + t);
    await p.pass(BUSY_WAIT_MS);
  }
  assert.deepEqual([p.said().phase, p.said().why], ["stalled", "failed"]);
  assert.ok(p.waits.every((ms) => ms === BUSY_WAIT_MS));
  p.w.gate = null;
  p.wrapped.retry();
  await settle();
  assert.equal(p.said().video.ready, true);
});

test("no signal says so and carries on by itself when it is back", async () => {
  const p = phone();
  p.wrapped.loaded(wordOf(p.w.live));
  p.online = false;
  p.wrapped.start();
  await settle();
  assert.deepEqual([p.said().phase, p.said().why], ["stalled", "offline"]);
  assert.equal(p.w.log.length, 0);
  p.online = true;
  p.wrapped.start(); // what the app does on the online event
  await settle();
  assert.deepEqual([p.said().phase, p.said().video.ready], ["idle", true]);
  // And without that event: it looks for itself.
  const q = phone();
  q.wrapped.loaded(wordOf(q.w.live));
  q.online = false;
  q.wrapped.start();
  await settle();
  q.online = true;
  await q.pass(5000);
  assert.equal(q.said().video.ready, true);
});

test("an asset whose hash is wrong is fetched once more, then counts as failed", async () => {
  const p = phone();
  const pic = p.w.live.pack.cards[0].pics[0].id;
  const spoil = (ids, times) => (action, data) => {
    if (action !== "wrappedPieces") return data;
    data.parts = data.parts.map(([id, n, b64]) => (ids.includes(id) && times-- > 0 ? [id, n, "A".repeat(b64.length)] : [id, n, b64]));
    return data;
  };
  p.w.answered = spoil([pic], 1);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  assert.equal(p.wants().flat().filter(([id]) => id === pic).length, 2);
  assert.ok(pic in (await p.wrapped.cards()).cards[0].pics, "right the second time");
  // A picture that stays wrong is left out; the video then gives nothing; the styles: it says so.
  const wrong = async (id) => {
    const q = phone();
    q.w.answered = spoil([id(q.w.live.pack)], 99);
    q.wrapped.loaded(wordOf(q.w.live));
    q.wrapped.start();
    await settle();
    return q;
  };
  const a = await wrong(() => pic);
  assert.equal(a.said().cards.ready, true);
  assert.equal(pic in (await a.wrapped.cards()).cards[0].pics, false);
  const b = await wrong((pack) => pack.video.id);
  assert.equal(b.said().video.ready, true);
  assert.equal(await b.wrapped.video(), null);
  const c = await wrong((pack) => pack.css.id);
  assert.deepEqual([c.said().phase, c.said().why, c.said().cards.ready], ["stalled", "failed", false]);
  assert.equal(await c.wrapped.cards(), null);
  c.w.answered = null;
  c.wrapped.retry();
  await settle();
  assert.equal(c.said().cards.ready, true);
  const d = await wrong((pack) => pack.cards[1].tree.id);
  assert.deepEqual((await d.wrapped.cards()).cards.map((x) => x.id), ["c01", "c04", "c03", "c05"], "a card that will not come is left out");
});

// ---- a card's own video ----

const CLIP = () => load({ change: withClip({ pad: 1000000 }) }); // three pieces
const clipOf = (p) => p.w.live.pack.cards[1].clip;
const ownClip = (p) => p.said().clips[clipOf(p).id];

test("a card's own video comes last of all, or before the rest of the first one once the cards are wanted; never before a picture, nor in one request with one", async () => {
  for (const order of ["video", "cards"]) {
    const p = phone({ fixture: CLIP() });
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start();
    p.wrapped.first(order);
    await settle();
    const { pack } = p.w.live;
    const pics = new Set(pack.cards.flatMap((c) => c.pics.map((x) => x.id)));
    const clip = clipOf(p).id;
    const flat = p.wants().flat().map(([id]) => id);
    assert.equal(flat.filter((id) => id === clip).length, 3);
    assert.ok(flat.findLastIndex((id) => pics.has(id)) < flat.indexOf(clip), order + ": after the last picture");
    const last = flat.lastIndexOf(pack.video.id);
    assert.ok(order === "video" ? last < flat.indexOf(clip) : last > flat.lastIndexOf(clip), order + ": its place beside the first video");
    assert.ok(p.wants().every((want) => new Set(want.map(([id]) => id === clip)).size === 1), "on its own");
    const { type } = p.wrapped.clip(clip);
    assert.deepEqual([type, sha(await text(p.wrapped.clip(clip)))], ["video/mp4", clip]);
    assert.deepEqual(ownClip(p), { got: clipOf(p).bytes, total: clipOf(p).bytes, state: "here" });
    const { cards } = await p.wrapped.cards();
    assert.deepEqual(cards.map((c) => c.clip), [null, null, { id: clip, secs: 3.2 }, null, null]);
  }
});

test("the cards and the opening screen's figures do not wait for a card's own video", async () => {
  const plain = await started();
  const p = phone({ fixture: CLIP() });
  p.w.gate = ({ args }) => ((args.want || []).some(([id, n]) => id === clipOf(p).id && n > 0) ? new Promise(() => {}) : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  const s = p.said();
  assert.deepEqual([s.phase, s.cards, s.video], ["loading", plain.said().cards, plain.said().video]);
  assert.deepEqual(ownClip(p), { got: 405000, total: clipOf(p).bytes, state: "wait" });
  assert.equal(p.wrapped.clip(clipOf(p).id), null);
  assert.deepEqual([plain.said().clips, plain.wrapped.clip("no")], [{}, null], "a pack without any");
});

test("a list whose card names a video that can't be one is a list without it", async () => {
  const { pack } = load();
  const good = { id: "a".repeat(32), bytes: 9, secs: 3, w: 1, h: 1 };
  for (const bad of [null, "x", [], {}, { ...good, id: "../x" }, { ...good, bytes: 0 }, { ...good, secs: 0 }, { ...good, secs: "3" }, { ...good, w: NaN }, { ...good, h: -1 }, { ...good, id: pack.video.id }, { ...good, id: pack.css.id }, { ...good, id: pack.cards[0].tree.id }, { ...good, id: pack.cards[4].pics[0].id }]) {
    const p = phone();
    p.w.answered = (action, data) => {
      if (action === "wrapped") data.cards[1].clip = bad;
      return data;
    };
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start();
    await settle();
    assert.deepEqual([p.said().phase, p.said().cards.ready, p.said().video.ready, p.said().clips], ["idle", true, true, {}], JSON.stringify(bad));
    assert.ok((await p.wrapped.cards()).cards.every((c) => c.clip === null));
  }
});

test("a card's own video that comes wrong: once, it is fetched again; twice, it is broken and the rest goes on; Try again fetches it, and nothing else", async () => {
  const spoiled = async (times) => {
    const p = phone({ fixture: CLIP() });
    p.w.answered = (action, data) => {
      if (action === "wrappedPieces") data.parts = data.parts.map(([id, n, b64]) => (id === clipOf(p).id && n === 0 && times-- > 0 ? [id, n, "A".repeat(b64.length)] : [id, n, b64]));
      return data;
    };
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.first("cards");
    p.wrapped.start();
    await settle();
    return p;
  };
  const once = await spoiled(1);
  assert.equal(ownClip(once).state, "here");
  const twice = await spoiled(2);
  const s = twice.said();
  assert.deepEqual([s.phase, s.why, s.cards.ready, s.video.ready], ["idle", "", true, true]);
  assert.deepEqual([ownClip(twice).state, twice.wrapped.clip(clipOf(twice).id)], ["broken", null]);
  const before = twice.wants().length;
  twice.wrapped.retry();
  await settle();
  assert.equal(ownClip(twice).state, "here");
  assert.deepEqual([...new Set(twice.wants().slice(before).flat().map(([id]) => id))], [clipOf(twice).id]);
});

test("a card's own video that will not come holds nothing up: the rest of the first one is fetched, and Try again carries on where it was", async () => {
  const p = phone({ fixture: CLIP() });
  p.w.gate = ({ args }) => ((args.want || []).some(([id, n]) => id === clipOf(p).id && n > 0) ? "server" : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.first("cards");
  p.wrapped.start();
  await settle();
  for (const ms of RETRIES) await p.pass(ms);
  const s = p.said();
  assert.deepEqual([s.phase, s.why, s.cards.ready, s.video.ready], ["idle", "", true, true]);
  assert.equal(ownClip(p).state, "broken");
  const before = p.wants().length;
  p.w.gate = null;
  p.wrapped.retry();
  p.wrapped.retry();
  await settle();
  assert.equal(ownClip(p).state, "here");
  assert.deepEqual(p.wants().slice(before).flat().map(([, n]) => n), [1, 2], "the piece that was here is kept, and nothing asked twice");
});

test("no signal on the way to a card's own video: it says so and carries on by itself; closed and opened again nothing is fetched", async () => {
  const p = phone({ fixture: CLIP() });
  p.w.gate = ({ args }) => {
    if (!(args.want || []).some(([id, n]) => id === clipOf(p).id && n > 0) || p.t) return undefined;
    p.online = false;
    return "network";
  };
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  assert.deepEqual([p.said().phase, p.said().why, ownClip(p).state, p.said().cards.ready], ["stalled", "offline", "wait", true]);
  p.online = true;
  await p.pass(5000);
  assert.deepEqual([p.said().phase, ownClip(p).state], ["idle", "here"]);
  p.wrapped.stop();
  const n = p.w.log.length;
  p.wrapped.start();
  await settle();
  assert.deepEqual([p.w.log.length, ownClip(p).state], [n, "here"]);
});

test("another version goes up while a card's own video arrives: the same one is carried on with, another is fetched and the first is gone", async () => {
  for (const [name, change, same] of [
    ["the same", (s) => (s.cards[0].tree.k[2].k = ["of ribbon, end to end."]), true],
    ["another", withClip({ pad: 1000000, tail: "second cut" }), false],
  ]) {
    const p = phone({ fixture: CLIP() });
    const first = clipOf(p).id;
    const next = load({ change: (s) => {
      if (same) withClip({ pad: 1000000 })(s);
      change(s);
    } });
    let up = false;
    p.w.gate = async ({ args }) => {
      if (up || !(args.want || []).some(([id, n]) => id === first && n === 1)) return;
      up = true;
      while (!p.said().clips[first].got) await new Promise((r) => setImmediate(r)); // its first piece is in
      await p.w.publish(next);
    };
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start();
    await settle();
    assert.equal(p.w.asked("wrapped"), 2, name);
    assert.deepEqual([p.said().phase, p.said().cards.ready, Object.keys(p.said().clips), ownClip(p).state], ["idle", true, [clipOf(p).id], "here"], name);
    assert.equal(clipOf(p).id === first, same);
    if (!same) assert.equal(p.wrapped.clip(first), null);
    assert.equal(p.wants().flat().filter(([id, n]) => id === first && n === 0).length, 1, name);
  }
});

test("another pack goes live meanwhile: it is asked for, what both share is kept, the rest dropped", async () => {
  const p = phone();
  const next = load({ change: (s) => (s.cards[0].tree.k[2].k = ["of ribbon, end to end."]) });
  const was = p.w.live.pack;
  p.w.gate = ({ n }) => {
    if (n === 4) p.w.publish(next);
  };
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  assert.equal(p.w.asked("wrapped"), 2);
  assert.deepEqual([p.said().phase, p.said().video.ready, p.said().cards.ready], ["idle", true, true]);
  assert.equal((await p.wrapped.cards()).cards[0].tree.k[2].k[0], "of ribbon, end to end.");
  assert.equal(p.wants().flat().filter(([id, i]) => id === was.video.id && i === 0).length, 1);
});

test("a pack cut to other sizes: half a video in the old pieces is no use and is fetched anew, once; what was whole is not", async () => {
  const p = phone();
  p.w.gate = ({ n }) => (n > 4 ? new Promise(() => {}) : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.first("cards");
  p.wrapped.start();
  await settle();
  assert.ok(p.said().cards.ready && p.said().video.got > 0 && !p.said().video.ready);
  p.wrapped.stop();
  p.w.gate = null;
  const next = load({ change: (s) => (s.piece = 1080000) });
  p.w.publish(next);
  p.wrapped.loaded(wordOf(next));
  const before = p.wants().length;
  p.wrapped.start();
  await settle();
  const asked = p.wants().slice(before).flat();
  assert.deepEqual(asked.filter(([id]) => id === next.pack.video.id).map(([, n]) => n), [0, 1]);
  assert.equal(asked.some(([id]) => id === next.pack.css.id), false);
  assert.equal(sha(await text(await p.wrapped.video())), next.pack.video.id);
});

test("a new pack's word never touches seen; the next opening fetches only what is new", async () => {
  const p = await started();
  p.wrapped.markSeen();
  assert.equal(p.storage.getItem(SEEN_KEY), "1");
  p.wrapped.stop();
  const next = load({ change: (s) => (s.video.tail = "second cut") });
  p.w.publish(next);
  p.wrapped.loaded(wordOf(next));
  assert.equal(p.wrapped.seen(), true);
  const before = p.wants().length;
  p.wrapped.start();
  await settle();
  assert.deepEqual([...new Set(p.wants().slice(before).flat().map(([id]) => id))], [next.pack.video.id]);
  assert.equal(sha(await text(await p.wrapped.video())), next.pack.video.id);
});

test("seen holds for the visit when the phone will not keep it", () => {
  const p = phone({ storage: { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } } });
  assert.equal(p.wrapped.seen(), false);
  p.wrapped.markSeen();
  assert.equal(p.wrapped.seen(), true);
});

test("a load with no word: it is gone from memory; what an open one has in hand stays until it is closed", async () => {
  const p = await started();
  p.wrapped.loaded(null);
  await settle();
  assert.equal(p.wrapped.word(), null);
  assert.equal(p.said().over, true);
  assert.ok(await p.wrapped.video());
  assert.ok(await p.wrapped.cards());
  p.wrapped.stop();
  assert.equal(await p.wrapped.video(), null);
  p.wrapped.start();
  await settle();
  assert.equal(p.said().phase, "idle", "nothing to start");
  // On again: from the beginning.
  const n = p.w.log.length;
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  assert.equal(p.w.log.length, 2 * n);
});

// Safari reads a Blob through an address of its own, and logs an error when the page is left while it reads
// (GitHub run 51716054620). The pieces are in memory already.
test("the pieces are put together in memory: no Blob is read for it", async (t) => {
  const read = t.mock.method(Blob.prototype, "arrayBuffer");
  const p = await started({ fixture: load({ change: withClip() }) });
  const { video, cards, clips } = p.said();
  assert.deepEqual([video.ready, cards.ready, Object.values(clips).map((c) => c.state)], [true, true, ["here"]]);
  assert.equal(read.mock.callCount(), 0);
  read.mock.restore();
  assert.equal(sha(await text(await p.wrapped.video())).slice(0, 12), p.w.live.pack.video.id.slice(0, 12), "and in their order");
});

test("the model itself keeps nothing: a database an earlier try left is deleted once a visit, none is opened, no storage is asked for", async () => {
  const stored = [];
  const p = phone({ storage: { getItem: () => null, setItem: (k) => stored.push(k) } });
  p.wrapped.loaded(null);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  p.wrapped.markSeen();
  await p.wrapped.wipe();
  assert.deepEqual([p.indexedDB.deleted, p.indexedDB.opens, stored], [1, 0, [SEEN_KEY]]);
  const src = readFileSync(new URL("../js/wrapped.js", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
  for (const word of ["persist(", "caches", "sessionStorage", ".open(", "exportKey", "wrapKey"]) assert.equal(src.includes(word), false, word);
  // One that will not answer, or is not there, stops nothing.
  for (const indexedDB of [null, { deleteDatabase: () => { throw new Error("SecurityError"); } }]) phone({ indexedDB }).wrapped.loaded(null);
});

test("the switch turned off on the way: nothing more is asked, and it says it is over", async () => {
  const p = phone();
  p.w.gate = ({ n }) => {
    if (n === 3) p.w.to = "off";
  };
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  assert.equal(p.said().over, true);
  const n = p.w.log.length;
  await p.pass(60000);
  assert.equal(p.w.log.length, n);
});

test("a backend that answers wrongly to the first question: said at once, not tried for 17 s", async () => {
  for (const code of ["server", "bad_key"]) {
    const p = phone();
    p.w.gate = () => code;
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start();
    await settle();
    assert.deepEqual([p.said().phase, p.said().why, p.wrapped.about()], ["stalled", "failed", null], code);
    assert.deepEqual(p.waits, []);
  }
  const p = phone();
  p.w.answered = (action, data) => (action === "wrapped" ? { ...data, video: { id: "x" } } : data);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  assert.deepEqual([p.said().phase, p.said().why], ["stalled", "failed"], "an answer it cannot read");
});

test("stop ends it: nothing is asked for afterwards; wipe forgets the word and all it had", async () => {
  const p = phone();
  p.w.gate = ({ n }) => (n > 3 ? "network" : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  p.wrapped.stop();
  const n = p.w.log.length;
  await p.pass(60000);
  assert.equal(p.w.log.length, n);
  await p.wrapped.wipe();
  assert.equal(p.wrapped.word(), null);
  assert.equal(p.said().phase, "idle");
});

test("a listener that throws stops nothing, and storage that throws is not seen", async () => {
  const p = phone({ storage: { getItem: () => { throw new Error("SecurityError"); }, setItem: () => {} } });
  p.wrapped.subscribe(() => {
    throw new Error("the listener's own");
  });
  assert.equal(p.wrapped.seen(), false);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  assert.equal(p.said().cards.ready, true);
});

// ---- fetched before it opens, and one video by itself ----

// Requests are held from number `free` on; let(n) lets the first n through.
function drip(p, free) {
  let most = free;
  const held = [];
  p.w.gate = ({ n }) => (n > most ? new Promise((r) => held.push([n, () => r(undefined)])) : undefined);
  return async (n) => {
    most = n;
    for (const [k, go] of held.splice(0)) if (k <= n) go(); else held.push([k, go]);
    await settle();
  };
}
const idsOf = (p, from = 0) => p.wants().slice(from).flat().map(([id]) => id);

test("the whole is ready once its video will play through: the look, the pictures and the cards' own come meanwhile; not when they have failed", async () => {
  const p = phone({ fixture: CLIP(), whole: false });
  const { pack } = p.w.live;
  const held = [];
  p.w.gate = ({ args }) => ((args.want || []).some(([id]) => id !== pack.video.id) ? new Promise((r) => held.push(r)) : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("whole");
  await settle();
  assert.deepEqual([p.said().phase, p.said().cards.ready, p.wrapped.complete()], ["loading", false, "no"]);
  const at = p.wrapped.standing();
  assert.deepEqual([at.ready, at.got >= at.total, p.wrapped.standing("video").ready, p.wrapped.standing("c02").ready], [true, true, true, false]);
  const pics = new Set(pack.cards.flatMap((c) => c.pics.map((x) => x.id)));
  p.w.gate = null;
  held.splice(0).forEach((r) => r());
  await settle();
  const order = idsOf(p);
  assert.equal(order[0], pack.video.id);
  assert.ok(order.lastIndexOf(pack.video.id) < order.indexOf(pack.css.id) && order.findLastIndex((id) => pics.has(id)) < order.indexOf(clipOf(p).id), "the video, the look and the pictures, a card's own");
  assert.equal(p.wrapped.complete(), "yes");
  const q = phone({ whole: false });
  q.w.gate = ({ args }) => ((args.want || []).some(([id]) => id === q.w.live.pack.css.id) ? "server" : undefined);
  q.wrapped.loaded(wordOf(q.w.live));
  q.wrapped.start("whole");
  await settle();
  assert.equal(q.wrapped.standing().ready, true);
  for (const ms of RETRIES) await q.pass(ms);
  assert.deepEqual([q.wrapped.standing().ready, q.wrapped.standing().why, q.wrapped.standing("video").ready], [false, "failed", true]);
});

test("one of its videos by itself: only that is fetched, the first one or a card's own, and it says when it may open", async () => {
  for (const [what, ids] of [["video", (p) => [p.w.live.pack.video.id]], ["c02", (p) => [clipOf(p).id]]]) {
    const p = phone({ fixture: CLIP() });
    p.wrapped.loaded(wordOf(p.w.live));
    assert.deepEqual(p.wrapped.standing(what), { ready: false, got: 0, total: 0, why: "", none: false });
    p.wrapped.start(what);
    await settle();
    assert.deepEqual([...new Set(idsOf(p))], ids(p), what);
    const at = p.wrapped.standing(what);
    assert.ok(at.ready && at.got === at.total && at.total > 1000000, what);
    assert.equal(p.wrapped.standing().ready, what === "video", "the cards come while it plays");
    assert.equal(p.wrapped.file(what).type, "video/mp4");
    assert.equal(p.said().phase, "idle");
    // Closed: still in memory, and said so without a request; then the whole asks only for the rest.
    p.wrapped.stop();
    const n = p.w.log.length;
    assert.deepEqual(p.wrapped.standing(what), at);
    p.wrapped.start("whole");
    await settle();
    assert.equal(p.w.asked("wrapped"), 1);
    assert.ok(p.w.log.length > n && p.wrapped.standing().ready);
    assert.equal(idsOf(p).filter((id) => id === ids(p)[0]).length, p.wants().flat().filter(([id]) => id === ids(p)[0]).map(String).filter((x, i, all) => all.indexOf(x) === i).length, "nothing twice");
  }
  const p = phone({ fixture: CLIP() });
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("c01");
  await settle();
  assert.deepEqual([p.wrapped.standing("c01").none, p.wrapped.about("c01"), p.wants()], [true, null, []], "a card without one");
  assert.deepEqual(p.wrapped.about("c02"), { title: p.w.live.pack.title, poster: null, video: { secs: 3.2, w: 180, h: 320 } });
  p.wrapped.start("c02");
  p.wrapped.start("video");
  await settle();
  assert.deepEqual([...new Set(idsOf(p))], [clipOf(p).id, p.w.live.pack.video.id], "one after the other, as they were asked for");
});

test("one video alone, with the whole under way: from then on nothing else is asked for, and nothing twice", async () => {
  const p = phone({ fixture: load({ change: (s) => { s.video.pad = 5000000; withClip({ pad: 9 * 405000 })(s); } }) });
  const more = drip(p, 1);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.first("cards");
  p.wrapped.start("whole");
  await settle();
  const before = p.wants().length;
  p.wrapped.start("video", { alone: true });
  await more(Infinity);
  assert.deepEqual([...new Set(idsOf(p, before))], [p.w.live.pack.video.id]);
  assert.deepEqual([p.said().phase, p.wrapped.standing("video").ready], ["idle", true]);
  const flat = p.wants().flat().map(String);
  assert.equal(new Set(flat).size, flat.length);
  assert.ok(flat.filter((x) => x.startsWith(clipOf(p).id)).length <= AT_ONCE, "only what was on its way");
});

test("a video by itself that will not come: it says why, and Try again fetches it", async () => {
  for (const what of ["video", "c02"]) {
    const p = phone({ fixture: CLIP() });
    p.w.gate = ({ action }) => (action === "wrappedPieces" ? "server" : undefined);
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start(what);
    await settle();
    for (const ms of RETRIES) await p.pass(ms);
    assert.deepEqual([p.wrapped.standing(what).ready, p.wrapped.standing(what).why], [false, "failed"], what);
    p.w.gate = null;
    p.wrapped.retry();
    await settle();
    assert.equal(p.wrapped.standing(what).ready, true, what);
  }
});

test("the signal goes with the video begun and its rest still to come: not ready until it is back; all of it here: ready without one", async () => {
  const p = phone({ whole: false });
  p.w.gate = ({ args }) => {
    if (p.t || !(args.want || []).some(([id, n]) => id === p.w.live.pack.video.id && n === 3)) return undefined;
    p.online = false;
    return "network";
  };
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.first("ready");
  p.wrapped.start("whole");
  await settle();
  assert.deepEqual([p.said().video.ready, p.said().cards.ready, p.said().why, p.wrapped.standing().ready, p.wrapped.standing("video").why], [true, true, "offline", false, "offline"]);
  p.online = true;
  await p.pass(5000);
  assert.equal(p.wrapped.standing().ready, true);
  p.online = false;
  assert.equal(p.wrapped.standing().ready, true);
});

test("while nobody is looking at it the app's own requests go first: no further piece until they are done; on the screen it does not wait", async () => {
  const p = phone({ fixture: load({ change: (s) => { s.video.pad = 5000000; } }) });
  const more = drip(p, 2);
  p.shown = false;
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("whole");
  await settle();
  p.busy = true;
  const n = p.w.log.length;
  await more(Infinity);
  assert.equal(p.w.log.length, n, "those that were on their way came in, and no more was asked for");
  await p.pass(10 * YIELD_MS);
  assert.deepEqual([p.w.log.length, p.said().phase], [n, "loading"]);
  p.busy = false;
  await p.pass(YIELD_MS);
  assert.ok(p.w.log.length > n);
  assert.equal(p.wrapped.standing().ready, true);
  const q = phone();
  q.busy = true;
  q.wrapped.loaded(wordOf(q.w.live));
  q.wrapped.start();
  await settle();
  assert.equal(q.said().phase, "idle", "shown: at once");
});

test("a load's word of another version, or another person, while it is only being fetched: it is fetched for that; on the screen it keeps what it has", async () => {
  const next = load({ change: (s) => (s.video.tail = "second cut") });
  for (const shown of [false, true]) {
    const p = await started();
    p.shown = shown;
    await p.w.publish(next);
    const before = p.wants().length;
    p.wrapped.loaded(wordOf(next));
    await settle();
    assert.equal(p.said().v === next.pack.v, !shown);
    assert.deepEqual([...new Set(idsOf(p, before))], shown ? [] : [next.pack.video.id]);
    assert.equal(p.said().video.ready, true);
    p.wrapped.loaded(wordOf(next));
    await settle();
    assert.equal(p.w.asked("wrapped"), shown ? 1 : 2, "once");
  }
  const p = await started();
  p.shown = false;
  p.who = "Aron";
  assert.equal(p.wrapped.standing().ready, false, "never what was fetched for another");
  p.wrapped.loaded(wordOf(p.w.live));
  await settle();
  assert.deepEqual((await p.wrapped.cards()).cards.map((c) => c.id), ["c01", "c02", "c03", "c04", "c05"]);
});

test("the speed is measured while pieces are on their way: an hour without a signal does not count", async () => {
  const totals = [];
  for (const hour of [0, 3600000]) {
    const p = phone({ whole: false, fixture: load({ change: (s) => { s.video.pad = 8000000; } }) }); // twenty pieces, 4 s
    const held = [];
    p.w.gate = ({ action }) => (action === "wrappedPieces" ? new Promise((r) => held.push(r)) : undefined);
    const come = async (as) => { for (const r of held.splice(0)) r(as); await settle(); };
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start();
    await settle();
    p.t += 2000;
    await come(); // two pieces in two seconds
    p.online = false;
    await come("network");
    p.t += hour;
    p.online = true;
    p.wrapped.start();
    await settle();
    for (let i = 0; i < 2; i++) {
      p.t += 2000;
      await come();
    }
    totals.push(p.said().video.total);
  }
  assert.equal(totals[0], totals[1]);
  assert.ok(totals[0] < 7000000, "or it would wait for all of it: " + totals);
});

test("outlasts: told busy, the video in hand has to last until the next minute of the clock, and until an answer then", () => {
  const real = { pieces: 18, secs: 80, one: 3100 };
  assert.equal(outlasts({ ...real, have: 18, at: 0 }), true, "all of it is here");
  assert.equal(outlasts({ ...real, have: 8, at: 25000 }), false, "eight pieces are 35.6 s, and the next one is 48.1 s away");
  assert.equal(outlasts({ ...real, have: 8, at: 38000 }), true);
  assert.equal(outlasts({ ...real, have: 5, at: 55000 }), true, "a new minute is near");
});

test("this minute's requests used up by somebody: it is not ready until the video in hand lasts into the next", async () => {
  const p = phone({ whole: false, fixture: load({ change: (s) => { s.video.pad = 3000000; } }) }); // eight pieces, 4 s
  const { id } = p.w.live.pack.video;
  p.w.gate = ({ args }) => ((args.want || []).some(([x, n]) => x === id && n >= 3) ? "busy" : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("whole");
  await settle();
  assert.deepEqual([p.said().video.have, p.said().video.ready, p.wrapped.standing().ready], [3, true, false]);
  p.w.gate = null;
  await p.pass(BUSY_WAIT_MS);
  assert.deepEqual([p.said().phase, p.wrapped.standing().ready], ["idle", true]);
});

test("told busy: that request rests, the others go on; each asks again after 5 to 10 s, by chance; nothing is fetched twice", async () => {
  const long = () => phone({ whole: false, fixture: load({ change: (s) => { s.video.pad = 9000000; } }) }); // 23 pieces
  const p = long();
  const { id } = p.w.live.pack.video;
  const has = (args, ...some) => (args.want || []).some(([x, n]) => x === id && some.includes(n));
  // One piece alone is refused: everything else comes while it waits.
  let no = 0;
  p.w.gate = ({ args }) => (has(args, 4) ? (no++, "busy") : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("whole");
  await settle();
  const flat = p.wants().flat().map(String);
  const all = p.w.live.pack.cards.reduce((n, c) => n + 1 + c.pics.length, 1 + p.w.live.pack.fonts.length) + p.said().video.pieces;
  assert.ok(new Set(flat).size > 23 && new Set(flat).size <= all && p.said().cards.ready, "all the rest is here");
  assert.deepEqual([p.said().phase, p.wrapped.complete(), no], ["loading", "no", 1], "and that one is left alone until its rest is over");
  p.w.gate = null;
  await p.pass(BUSY_WAIT_MS);
  assert.deepEqual([p.said().phase, p.wrapped.complete()], ["idle", "yes"]);
  const again = p.wants().flat().map(String);
  assert.deepEqual(again.filter((x, i) => again.indexOf(x) !== i), [id + ",4"]);
  // All refused: five rest, and nothing else is asked for.
  const q = long();
  let shut = false;
  q.w.gate = ({ args }) => (shut || has(args, 3) ? ((shut = true), "busy") : undefined);
  const chances = [0, 0.2, 0.4, 0.6, 0.8];
  Object.defineProperty(q, "chance", { get: () => { chances.push(chances[0]); return chances.shift(); } });
  q.wrapped.loaded(wordOf(q.w.live));
  q.wrapped.start("whole");
  await settle();
  const n = q.w.log.length;
  await q.pass(BUSY_WAIT_MS - 1);
  assert.equal(q.w.log.length, n);
  for (let i = 1; i <= AT_ONCE; i++) {
    await q.pass(i === 1 ? 1 : 0.2 * BUSY_WAIT_MS);
    assert.equal(q.w.log.length, n + i, "one after the other, not together");
  }
  shut = false;
  q.w.gate = null;
  await q.pass(2 * BUSY_WAIT_MS);
  await q.pass(2 * BUSY_WAIT_MS);
  assert.deepEqual([q.said().phase, q.wrapped.complete()], ["idle", "yes"]);
});

test("busy again and again: not given up while anything comes, however long it takes; three minutes of nothing, and it says so", async () => {
  const p = phone({ whole: false, fixture: load({ change: (s) => { s.video.pad = 9000000; } }) });
  let minute = 0;
  p.w.gate = ({ action }) => (action !== "wrappedPieces" ? undefined : Math.floor(p.t / 60000) > minute || !p.t ? ((minute = Math.floor(p.t / 60000)), undefined) : "busy"); // one a minute
  p.t = 60000;
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("whole");
  await settle();
  const from = p.t;
  while (p.t - from < 4 * BUSY_MAX_MS) {
    await p.pass(BUSY_WAIT_MS);
    assert.equal(p.said().phase, "loading", "after " + (p.t - from));
  }
  assert.ok(p.said().video.got > 5 * 405000);
  p.w.gate = null;
  await p.pass(BUSY_WAIT_MS);
  assert.equal(p.wrapped.complete(), "yes");
  const q = phone();
  q.w.gate = ({ action }) => (action === "wrappedPieces" ? "busy" : undefined);
  q.wrapped.loaded(wordOf(q.w.live));
  q.wrapped.start();
  await settle();
  for (let t = 0; t < BUSY_MAX_MS; t += BUSY_WAIT_MS) {
    assert.equal(q.said().phase, "loading", "at " + t);
    await q.pass(BUSY_WAIT_MS);
  }
  assert.deepEqual([q.said().phase, q.said().why], ["stalled", "failed"]);
  q.w.gate = null;
  q.wrapped.retry();
  await settle();
  assert.equal(q.said().video.ready, true);
});

// ---- several pieces an answer ----

const LONG = (more = 0) => load({ change: (s) => { s.piece = 540000; s.video.pad = 30 * 405000 + more; s.video.secs = 90; withClip({ pad: 900000 })(s); } });

test("an answer holds several pieces, of one kind and one book, up to what the backend says; the first of the video come with the list", async () => {
  const p = phone({ whole: false, plain: false, fixture: LONG() });
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.first("page");
  p.wrapped.start("whole");
  await settle();
  const { pack } = p.w.live;
  assert.deepEqual(p.w.log[0], { action: "wrapped", args: { lead: true } });
  const all = p.wants();
  const flat = all.flat().map(String);
  assert.equal(new Set(flat).size, flat.length, "nothing twice");
  for (const n of [0, 1]) assert.equal(flat.includes(pack.video.id + "," + n), false, "it came with the list");
  const cover = p.wrapped.parts().cover.id;
  assert.deepEqual(all[0].map(([id]) => id), [cover, pack.cards[1].tree.id], "little, beside the video");
  assert.deepEqual(all[1], [2, 3].map((n) => [pack.video.id, n]), "small ones first");
  assert.ok(Math.max(...all.map((want) => want.length)) > 2);
  const kind = (id) => (id === pack.video.id ? "video" : id === pack.cards[1].clip.id ? "own" : "cards");
  for (const want of all) assert.equal(new Set(want.map(([id]) => kind(id))).size, 1);
  assert.deepEqual([...new Set(all.slice(1).map((want) => kind(want[0][0])))], ["video", "cards", "own"]);
  assert.ok(p.most <= AT_ONCE && p.most > 2, String(p.most));
  assert.equal(p.wrapped.complete(), "yes");
  assert.equal(sha(Buffer.concat(Array.from({ length: p.said().video.pieces }, (_, n) => Buffer.from(p.wrapped.piece(n))))), pack.video.id);
  // Two books' pieces are never asked for in one request.
  const two = phone({ whole: false, plain: false });
  two.w.answered = (action, data) => {
    if (action === "wrapped") data.books[two.w.live.pack.video.id] = [1, 1, 1, 2];
    return data;
  };
  two.wrapped.loaded(wordOf(two.w.live));
  two.wrapped.start("video");
  await settle();
  assert.deepEqual(two.wants(), [2, 3].map((n) => [[two.w.live.pack.video.id, n]]));
});

test("another version goes up while several requests are on their way, a slow one among them for a video the new one has not: that one ends without a word, and the new one comes whole", async () => {
  const p = phone({ whole: false, plain: false, fixture: LONG() });
  const old = p.w.live.pack.video.id;
  const next = load({ change: (s) => { s.piece = 540000; s.video.pad = 20 * 405000; s.video.tail = "second cut"; } });
  const slow = [];
  let up = false;
  p.w.gate = async ({ args }) => {
    if (!(args.want || []).some(([id, n]) => id === old && n > 3)) return undefined;
    if (!up) {
      up = true;
      await p.w.publish(next);
      return undefined; // told that it is another version now
    }
    await new Promise((r) => slow.push(r));
    return undefined;
  };
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("whole");
  await settle();
  await settle();
  assert.ok(slow.length > 0 && p.said().v === next.pack.v, "the list is the new one's already");
  slow.splice(0).forEach((r) => r());
  await settle();
  assert.deepEqual([p.said().phase, p.said().why, p.wrapped.complete()], ["idle", "", "yes"]);
});

test("an answer with fewer pieces than were asked for, or cut short by a busy minute: the rest is asked for again, what came is not", async () => {
  for (const cut of ["fewer", "busy"]) {
    const p = phone({ whole: false, plain: false, fixture: LONG() });
    let some = 0;
    const got = [];
    p.w.answered = (action, data) => {
      if (action !== "wrappedPieces") return data;
      const parts = some++ % 2 ? data.parts : data.parts.slice(0, 1);
      got.push(...parts.map(([id, n]) => id + ":" + n));
      return { ...data, parts, ...(cut === "busy" && parts.length < data.parts.length ? { busy: true } : {}) };
    };
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start("whole");
    await settle();
    for (let i = 0; i < 6 && p.wrapped.complete() !== "yes"; i++) await p.pass(BUSY_WAIT_MS);
    assert.equal(p.wrapped.complete(), "yes", cut);
    assert.equal(new Set(got).size, got.length, "nothing came twice");
  }
});

test("what comes with the list counts: it may begin at once on a good line; what is wrong in it, or a list that does not come in time, is asked for again", async () => {
  const p = phone({ whole: false, plain: false, fixture: LONG() });
  let go;
  p.w.gate = ({ action }) => (action === "wrapped" ? new Promise((r) => (go = r)) : new Promise(() => {}));
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("whole");
  await settle();
  p.t += 1500;
  go();
  await settle();
  assert.deepEqual([p.said().video.have, p.said().video.ready, p.wrapped.standing().ready], [2, true, true]);
  const q = phone({ whole: false, plain: false });
  q.w.answered = (action, data) => {
    if (action === "wrapped") data.parts = [["f".repeat(32), 0, "AAAA"], null, [q.w.live.pack.video.id, 0, "AAAA"], [q.w.live.pack.css.id, 0, "AAAA"], ...data.parts.slice(1)];
    return data;
  };
  q.wrapped.loaded(wordOf(q.w.live));
  q.wrapped.start("whole");
  await settle();
  assert.deepEqual([q.wants().flat().filter(([id]) => id === q.w.live.pack.video.id).map(([, n]) => n), q.wrapped.complete()], [[0, 2, 3], "yes"]);
  // Anything wrong with that: at once the list alone. Every time it is asked for so, so Try again works too.
  for (const wrong of ["network", "server", "html"]) {
    const r = phone({ whole: false, plain: false });
    let shut = true;
    r.w.gate = ({ args }) => (wrong !== "html" && (args.lead || shut) ? wrong : undefined);
    if (wrong === "html") r.w.answered = (action, data) => (action === "wrapped" && (shut || r.w.log[r.w.log.length - 1].args.lead) ? { page: "<html>" } : data);
    r.wrapped.loaded(wordOf(r.w.live));
    r.wrapped.start("whole");
    await settle();
    assert.deepEqual(r.w.log.slice(0, 2).map((x) => x.args), [{ lead: true }, {}], wrong);
    for (const ms of RETRIES) await r.pass(ms);
    assert.deepEqual([r.said().phase, r.said().why], ["stalled", "failed"]);
    shut = false;
    r.wrapped.retry();
    await settle();
    assert.equal(r.wrapped.complete(), "yes", wrong);
  }
  // Busy, it is asked for the same way again; switched off, not at all.
  const b = phone({ whole: false, plain: false });
  b.w.gate = ({ n }) => (n === 1 ? "busy" : undefined);
  b.wrapped.loaded(wordOf(b.w.live));
  b.wrapped.start("whole");
  await settle();
  await b.pass(BUSY_WAIT_MS);
  assert.deepEqual(b.w.log.slice(0, 2).map((x) => x.args), [{ lead: true }, { lead: true }]);
  const off = phone({ whole: false, plain: false });
  off.w.gate = () => "bad_input";
  off.wrapped.loaded(wordOf(off.w.live));
  off.wrapped.start("whole");
  await settle();
  assert.deepEqual([off.w.log.length, off.said().over], [1, true]);
  // The list alone, or a card's own video: nothing of the first one is asked for with it.
  for (const what of ["list", "c02"]) {
    const o = phone({ plain: false, fixture: CLIP() });
    o.wrapped.loaded(wordOf(o.w.live));
    o.wrapped.start(what);
    await settle();
    assert.deepEqual(o.w.log[0].args, {});
  }
});

test("on a slow line no more is on its way than comes in 40 s, two pieces at the least; no answers: for half, and two at a time", async () => {
  const p = phone({ whole: false, plain: false, fixture: LONG() });
  const held = [];
  p.w.gate = () => new Promise((r) => held.push(r));
  const come = async (ms, as) => {
    p.t += ms;
    held.splice(0).forEach((r) => r(as));
    await settle();
  };
  const flying = () => p.wants().slice(-held.length).flat().length;
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("whole");
  await settle();
  await come(20000); // two pieces in 20 s: 40.5 kB a second, four pieces in 40 s
  assert.equal(AHEAD_MS, 40000);
  assert.deepEqual([held.length, flying()], [2, 4]);
  await come(60000, "network");
  await p.pass(RETRIES[0]);
  assert.deepEqual([held.length, flying()], [2, 2]);
  await come(5000);
  await come(2000);
  assert.ok(flying() > 2, "it goes well again");
  // On a good line, which is then gone: of the six two go on asking, each for half.
  const q = phone({ whole: false, plain: false, fixture: LONG(12 * 405000) });
  let dead = false;
  q.w.gate = ({ action }) => (dead ? "network" : action === "wrappedPieces" ? new Promise((r) => held.push(r)) : undefined);
  held.length = 0;
  q.wrapped.loaded(wordOf(q.w.live));
  q.wrapped.start("whole");
  await settle();
  assert.equal(held.length, AT_ONCE);
  dead = true;
  held.splice(0).forEach((r) => r("network"));
  await settle();
  const n = q.w.log.length;
  await q.pass(RETRIES[0]);
  assert.ok(q.w.log.length - n <= 2, String(q.w.log.length - n));
  dead = false;
  q.w.gate = null;
  await q.pass(RETRIES[1]);
  await settle();
  assert.equal(q.wrapped.complete(), "yes");
});

test("stillness: no finger on it, and nothing touched, scrolled or typed for a second and a half", () => {
  const page = new EventTarget();
  let t = 0;
  const still = stillness(page, () => t);
  const fire = (type, more = {}) => page.dispatchEvent(Object.assign(new Event(type), more));
  assert.equal(still(), true, "nothing yet");
  fire("touchstart", { touches: [{}] });
  t += 60000;
  assert.equal(still(), false, "a finger held on it");
  fire("touchend", { touches: [] });
  t += STILL_MS - 1;
  assert.equal(still(), false);
  t += 1;
  assert.equal(still(), true);
  for (const type of ["scroll", "wheel", "keydown", "input", "visibilitychange"]) {
    fire(type);
    assert.equal(still(), false, type);
    t += STILL_MS;
    assert.equal(still(), true, type);
  }
  fire("pointerdown", { pointerType: "mouse" });
  t += 60000;
  assert.equal(still(), false);
  fire("pointerup");
  t += STILL_MS;
  assert.equal(still(), true);
  // The end of a touch that was never told: gone with the app from the front.
  fire("touchstart", { touches: [{}] });
  fire("visibilitychange");
  t += STILL_MS;
  assert.equal(still(), true);
});

// A phone whose section opens by itself, with a stand-in for its screen.
function waiting(opts) {
  const p = phone(opts);
  Object.assign(p, { shown: false, calm: true, due: true, opened: [], prepared: 0, front: true, timers2: [], minutes: 0 });
  const view = {
    prepare: () => {
      p.prepared++;
      return !p.fault;
    },
    ready: () => p.drawn !== false,
    open: (o) => {
      p.shown = true;
      p.opened.push(o);
    },
    isOpen: () => p.shown,
    close: () => (p.shown = false),
  };
  p.take = createTakeover({ wrapped: p.wrapped, view, due: () => p.due && !!p.wrapped.word() && !p.wrapped.seen(), calm: () => p.calm, front: () => p.front, later: (fn, ms) => {
    const t = [fn, ms];
    p.timers2.push(t);
    return t;
  }, cancel: (t) => {
    p.timers2 = p.timers2.filter((x) => x !== t);
  } });
  p.load = async (word = wordOf(p.w.live)) => {
    p.wrapped.loaded(word);
    p.take.loaded();
    await settle();
  };
  p.look = async () => {
    const now = p.timers2.filter(([, ms]) => ms !== AGAIN_MS);
    p.timers2 = p.timers2.filter(([, ms]) => ms === AGAIN_MS);
    for (const [fn, ms] of now) {
      assert.equal(ms, LOOK_MS);
      fn();
    }
    await settle();
  };
  // How many times it is to try again after its minute; and that minute gone by.
  p.tries = () => p.timers2.filter(([, ms]) => ms === AGAIN_MS).length;
  p.minute = async () => {
    const now = p.timers2.filter(([, ms]) => ms === AGAIN_MS);
    p.timers2 = p.timers2.filter(([, ms]) => ms !== AGAIN_MS);
    for (const [fn] of now) fn();
    await settle();
  };
  return p;
}

test("it opens by itself once all is ready and drawn, not before; once in a visit", async () => {
  const p = waiting();
  const more = drip(p, 3);
  await p.load();
  await p.look();
  assert.deepEqual([p.opened, p.prepared], [[], 0]);
  p.drawn = false;
  await more(Infinity);
  assert.deepEqual([p.opened, p.prepared > 0], [[], true]);
  p.drawn = true;
  await p.look();
  assert.deepEqual(p.opened, [{ auto: true }]);
  p.shown = false;
  await p.load();
  await p.look();
  assert.deepEqual([p.opened.length, p.timers2.length], [1, 0]);
});

test("ready at a bad moment: it waits, and opens at the first good one", async () => {
  const p = waiting();
  p.calm = false;
  await p.load();
  for (let i = 0; i < 5; i++) await p.look();
  assert.deepEqual([p.opened, p.wrapped.standing().ready], [[], true]);
  p.calm = true;
  await p.look();
  assert.equal(p.opened.length, 1);
});

test("trouble on the way: nothing opens, it is not seen, and it carries on when the signal or the app is back, or at the next load", async () => {
  for (const back of ["again", "loaded"]) {
    const p = waiting();
    p.w.gate = ({ n }) => (n > 3 ? "network" : undefined);
    await p.load();
    for (const ms of RETRIES) await p.pass(ms);
    assert.deepEqual([p.said().phase, p.said().why, p.opened, p.wrapped.seen()], ["stalled", "failed", [], false]);
    await p.look();
    assert.equal(p.timers2.length - p.tries(), 0, "it does not go on looking");
    p.w.gate = null;
    const had = p.wants().length;
    p.take[back]();
    await settle();
    await p.look();
    assert.equal(p.opened.length, 1, back);
    assert.ok(p.wants().length > had);
    assert.equal(p.w.asked("wrapped"), 1, "from where it was");
  }
});

const { AGAIN_MS } = WRAPPED;
const noAnswer = async (p) => {
  for (const ms of RETRIES) await p.pass(ms);
};

test("no answers for a while, on a phone that says it has a network: a minute later it tries again by itself, one try at a time, and opens", async () => {
  const p = waiting();
  p.w.gate = ({ n }) => (n > 3 ? "network" : undefined);
  await p.load();
  await noAnswer(p);
  assert.deepEqual([p.said().phase, p.said().why, p.tries()], ["stalled", "failed", 1]);
  for (let i = 0; i < 4; i++) {
    const n = p.w.log.length;
    await p.look();
    assert.deepEqual([p.w.log.length, p.tries()], [n, 1], "nothing before its minute");
    await p.minute();
    assert.equal(p.tries(), 0, "under way");
    await noAnswer(p);
    assert.ok(p.w.log.length > n && p.w.log.length - n <= AT_ONCE * (RETRIES.length + 1), "a few requests a minute");
    assert.equal(p.tries(), 1);
  }
  p.w.gate = null;
  await p.minute();
  await p.look();
  assert.deepEqual([p.opened.length, p.tries(), p.w.asked("wrapped")], [1, 0, 1]);
  // The list itself: the same.
  const q = waiting();
  q.w.gate = () => "server";
  await q.load();
  assert.deepEqual([q.said().phase, q.tries()], ["stalled", 1]);
  q.w.gate = null;
  await q.minute();
  await q.look();
  assert.equal(q.opened.length, 1);
});

test("its try after a minute is called off when it is not on its way any more, or the app is not in front; at a moment that is not right it waits for another", async () => {
  const stalled = async () => {
    const p = waiting();
    p.w.gate = ({ n }) => (n > 3 ? "network" : undefined);
    await p.load();
    await noAnswer(p);
    assert.equal(p.tries(), 1);
    return p;
  };
  for (const [how, off] of [
    ["opened by hand", (p) => p.take.byHand()],
    ["switched off", (p) => p.load(null)],
    ["signed out, or Forget this phone", (p) => p.wrapped.wipe()],
    ["fetching stopped", (p) => p.wrapped.stop()],
    ["the app not in front", (p) => {
      p.front = false;
      p.take.away();
    }],
  ]) {
    const p = await stalled();
    const n = p.w.log.length;
    await off(p);
    assert.equal(p.tries(), 0, how);
    await p.minute();
    assert.equal(p.w.log.length, n, how);
  }
  // It stalls while the app is not in front: nothing until the app is back, and then at once.
  const p = await stalled();
  await p.minute();
  p.front = false;
  p.take.away();
  await noAnswer(p);
  assert.deepEqual([p.said().phase, p.tries()], ["stalled", 0]);
  p.front = true;
  p.w.gate = null;
  p.take.again();
  await settle();
  await p.look();
  assert.equal(p.opened.length, 1);
  // The trip is not ready just then.
  const q = await stalled();
  const n = q.w.log.length;
  q.due = false;
  await q.minute();
  assert.deepEqual([q.w.log.length, q.tries()], [n, 1]);
  q.due = true;
  q.w.gate = null;
  await q.minute();
  await q.look();
  assert.equal(q.opened.length, 1);
});

test("a card's own video with a piece that never comes: tried once more after a minute, then it opens without it; what is not what its name says is not fetched again every minute", async () => {
  const p = waiting({ fixture: CLIP(), whole: false });
  const own = clipOf(p).id;
  p.w.gate = ({ args }) => ((args.want || []).some(([x, n]) => x === own && n === 1) ? "server" : undefined);
  await p.load();
  await noAnswer(p);
  await p.look();
  assert.deepEqual([p.said().clips[own].state, p.opened, p.tries()], ["broken", [], 1]);
  await p.minute();
  await noAnswer(p);
  await p.look();
  assert.deepEqual([p.said().clips[own].state, p.opened.length, p.tries()], ["broken", 1, 0]);
  // Its button asks for it, as for any that is not here.
  p.w.gate = null;
  p.wrapped.retry();
  await settle();
  assert.equal(p.said().clips[own].state, "here");

  // The first video is another matter: without it nothing opens by itself.
  const q = waiting({ fixture: CLIP(), whole: false });
  const { id } = q.w.live.pack.video;
  q.w.gate = ({ args }) => ((args.want || []).some(([x, n]) => x === id && n === 2) ? "server" : undefined);
  await q.load();
  await noAnswer(q);
  for (let i = 0; i < 3; i++) {
    await q.minute();
    await noAnswer(q);
    await q.look();
  }
  assert.deepEqual([q.opened, q.tries()], [[], 1]);

  // The styles come, and are not what their name says: asked for twice, and not again by the minute.
  const css = waiting({ digest: async (buffer) => (buffer.byteLength === css.w.live.pack.css.bytes ? "0".repeat(64) : hashOf(buffer)) });
  await css.load();
  assert.equal(css.said().phase, "stalled");
  const n = css.w.log.length;
  await css.minute();
  await css.minute();
  assert.deepEqual([css.w.log.length, css.opened], [n, []]);
});

test("switched off, or no longer due, on the way: nothing opens and nothing more is asked", async () => {
  const p = waiting();
  p.w.gate = ({ n }) => {
    if (n === 3) p.w.to = "off";
  };
  await p.load();
  const n = p.w.log.length;
  p.take.again();
  await settle();
  await p.look();
  assert.deepEqual([p.opened, p.w.log.length], [[], n], "said no: not asked again under the same word");
  const q = waiting();
  q.calm = false;
  await q.load();
  await q.load(null);
  q.calm = true;
  await q.look();
  assert.deepEqual([q.opened, q.said().v], [[], ""], "ready, and gone at the next load");
});

// Several phones on one backend, which answers twenty requests in a minute of the clock to all of them together. A
// pack of the real one's shape: 18 pieces of video for 80 s, 11 of pictures, a card's own video of 7; each takes 3.1 s.
async function together(starts) {
  const id = (name) => sha(Buffer.from(name));
  const PIECE = 40; // characters: 30 bytes
  const of = (name, pieces) => ({ id: id(name), bytes: pieces * 30 });
  const cards = Array.from({ length: 11 }, (_, i) => ({ id: "c" + String(i + 1).padStart(2, "0"), steps: 0, flash: 0, tree: { id: id("tree" + i), bytes: 3 }, pics: [of("pic" + i, 1)] }));
  const clip = { ...of("clip", 7), secs: 29, w: 9, h: 16 };
  cards[9].clip = clip;
  const { title } = wordOf(load());
  const list = { v: id("v").slice(0, 12), piece: PIECE, title, poster: null, video: { ...of("video", 18), secs: 80, w: 9, h: 16 }, css: { id: id("css"), bytes: 3 }, fonts: [], cards };
  let t = 0;
  let events = [];
  const later = (fn, ms) => events.push({ at: t + ms, fn });
  const minutes = {};
  let refused = 0;
  const all = starts.map((start) => {
    const p = { opened: null, atOpen: null, came: new Map() };
    const api = (action, args) => new Promise((yes, no) => {
      const m = Math.floor(t / 60000);
      minutes[m] = (minutes[m] || 0) + 1;
      if (minutes[m] > 20) {
        refused++;
        later(() => no(Object.assign(new Error("busy"), { code: "busy" })), 600);
        return;
      }
      later(() => {
        if (action === "wrapped") return yes({ data: list });
        for (const [x, n] of args.want) if (x === list.video.id) p.came.set(n, t);
        const size = (x) => (x === list.css.id || cards.some((c) => c.tree.id === x) ? 4 : PIECE);
        return yes({ data: { v: list.v, parts: args.want.map(([x, n]) => [x, n, "A".repeat(size(x))]) } });
      }, 3100);
    });
    const wrapped = createWrapped({ api, storage: { getItem: () => null, setItem() {} }, online: () => true, now: () => t, later, digest: async () => null, chance: () => 0.5, indexedDB: { deleteDatabase() {} } });
    const view = { prepare: () => true, ready: () => true, isOpen: () => p.opened !== null, close() {}, open: () => {
      p.opened = t;
      p.atOpen = { pictures: wrapped.state().cards.ready, clip: wrapped.state().clips[clip.id].state };
    } };
    const take = createTakeover({ wrapped, view, due: () => true, calm: () => true, later });
    later(() => {
      wrapped.loaded({ on: true, v: list.v, label: "x", title });
      take.loaded();
    }, start * 1000);
    return p;
  });
  const ran = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  };
  while (events.length && t < 900000) {
    t = Math.min(...events.map((e) => e.at));
    const now = events.filter((e) => e.at === t);
    events = events.filter((e) => e.at !== t);
    for (const e of now) e.fn();
    await ran();
  }
  return { refused, phones: all.map((p) => {
    // Play tapped the moment it opened: how long the video then stands still, in all.
    let clock = p.opened;
    let stood = 0;
    for (let n = 0; n < 18; n++) {
      const came = p.came.get(n);
      if (came > clock) {
        stood += came - clock;
        clock = came;
      }
      clock += 80000 / 18;
    }
    return { ...p.atOpen, opened: p.opened !== null, stood };
  }) };
}

test("two or three phones at once share the backend's requests: each opens by itself, and in none of them anything then has to wait", async () => {
  for (const starts of [[0, 0], [20, 23], [45, 50], [0, 2, 4], [15, 20, 25], [40, 41, 55]]) {
    const { refused, phones } = await together(starts);
    assert.ok(refused > 0, "they do get in each other's way");
    for (const p of phones) assert.deepEqual(p, { pictures: true, clip: "here", opened: true, stood: 0 }, "started at " + starts);
  }
});

test("it opens by itself only with all of the video and the cards' own here; a card's that will not come is tried again at the next load, one that is not what its name says holds nothing up", async () => {
  const p = waiting({ fixture: CLIP(), whole: false });
  const { video, cards } = p.w.live.pack;
  let hold = [video.id, cards[1].clip.id];
  const held = [];
  p.w.gate = ({ args }) => ((args.want || []).some(([x, n]) => hold.includes(x) && (n >= 3 || x !== video.id)) ? new Promise((r) => held.push([args.want.map(([x]) => x), r])) : undefined);
  const letGo = async () => {
    held.splice(0).forEach(([ids, r]) => (ids.some((x) => hold.includes(x)) ? held.push([ids, r]) : r()));
    await settle();
    await p.look();
  };
  await p.load();
  await p.look();
  assert.deepEqual([p.said().video.have, p.said().video.ready, p.said().cards.ready, p.opened], [3, true, true, []], "the video could begin, but is not all here");
  hold = [cards[1].clip.id];
  await letGo();
  assert.deepEqual([p.said().video.have === p.said().video.pieces, p.opened], [true, []], "nor is a card's own");
  hold = [];
  await letGo();
  assert.equal(p.opened.length, 1);

  const q = waiting({ fixture: CLIP(), whole: false });
  const own = clipOf(q).id;
  q.w.gate = ({ args }) => ((args.want || []).some(([x]) => x === own) ? "server" : undefined);
  await q.load();
  for (const ms of RETRIES) await q.pass(ms);
  await q.look();
  assert.deepEqual([q.said().clips[own].state, q.opened], ["broken", []]);
  q.w.gate = null;
  await q.load();
  await q.look();
  assert.deepEqual([q.said().clips[own].state, q.opened.length], ["here", 1]);

  const wrong = waiting({ fixture: CLIP(), whole: false, digest: async (buffer) => (buffer.byteLength === clipOf(wrong).bytes ? "0".repeat(64) : hashOf(buffer)) });
  await wrong.load();
  await wrong.look();
  assert.deepEqual([wrong.said().clips[clipOf(wrong).id].state, wrong.opened.length], ["broken", 1]);
});

test("ready to begin, and then the backend says busy: somebody else uses the minute too, so it is not ready any more until it is worked out anew", async () => {
  const p = phone({ whole: false, fixture: load({ change: (s) => { s.video.pad = 3000000; } }) }); // eight pieces, 4 s
  const { id } = p.w.live.pack.video;
  let go;
  const shut = new Promise((r) => (go = r));
  p.w.gate = async ({ args }) => {
    if (!(args.want || []).some(([x, n]) => x === id && n >= 2)) return undefined;
    await shut;
    return "busy";
  };
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.first("page");
  p.wrapped.start("whole");
  await settle();
  assert.deepEqual([p.said().video.have, p.wrapped.standing("video").ready, p.wrapped.standing().ready], [2, true, true]);
  go();
  await settle();
  assert.deepEqual([p.wrapped.standing("video").ready, p.wrapped.standing().ready], [false, false]);
});

test("switched off and on again in one visit while it was being fetched: it can be fetched again; nothing is until somebody asks", async () => {
  // Off as a load says it.
  const p = phone({ whole: false });
  p.shown = false;
  const more = drip(p, 3);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.first("page");
  p.wrapped.start("whole");
  await settle();
  p.wrapped.loaded(null);
  await more(Infinity);
  const n = p.w.log.length;
  p.wrapped.loaded(wordOf(p.w.live));
  await settle();
  assert.deepEqual([p.w.log.length, p.wrapped.standing().none], [n, false], "not by itself");
  p.wrapped.start("whole");
  await settle();
  assert.equal(p.wrapped.standing().ready, true);
  // Off as an answer says it, under the page: on again, the page's fetching begins anew with the next load.
  const q = phone({ whole: false });
  q.shown = false;
  q.w.gate = ({ n: k }) => {
    if (k === 3) q.w.to = "off";
  };
  q.wrapped.loaded(wordOf(q.w.live));
  q.wrapped.first("page");
  q.wrapped.start("whole");
  await settle();
  assert.deepEqual([q.said().over, q.wrapped.standing().none], [true, true]);
  q.w.gate = null;
  q.w.to = "all";
  q.wrapped.loaded(wordOf(q.w.live));
  await settle();
  assert.equal(q.wrapped.standing().ready, true);
});

test("opened by hand meanwhile, or a screen that cannot be made: not by itself any more in this visit", async () => {
  const p = waiting();
  const more = drip(p, 3);
  await p.load();
  p.take.byHand();
  p.wrapped.start("whole");
  await more(Infinity);
  await p.look();
  assert.deepEqual([p.opened, p.said().cards.ready, p.w.asked("wrapped")], [[], true, 1]);
  const flat = p.wants().flat().map(String);
  assert.equal(new Set(flat).size, flat.length, "nothing twice");
  const q = waiting();
  q.fault = true;
  await q.load();
  const n = q.w.log.length;
  await q.load();
  assert.deepEqual([q.opened, q.prepared, q.w.log.length, q.wrapped.seen()], [[], 1, n, false]);
});

test("the list alone: what there is, with its names and stills, and not one piece; the rest carries on from it", async () => {
  const p = phone({ fixture: load({ change: (src) => { src.videoName = "Paper film"; src.videoStill = { file: "blue.jpg", focus: "50% 30%" }; withClip({ name: "Kite film", still: "red.jpg" })(src); } }), whole: false });
  p.shown = false;
  p.wrapped.loaded(wordOf(p.w.live));
  assert.equal(p.wrapped.parts(), null);
  p.wrapped.start("list");
  await settle();
  assert.deepEqual([p.w.asked("wrapped"), p.w.asked("wrappedPieces"), p.said().phase], [1, 0, "idle"]);
  const { pack } = p.w.live;
  const first = pack.cards.find((c) => c.pics.length).pics[0];
  const { focus, ...still } = pack.videoStill;
  assert.deepEqual(p.wrapped.parts(), { v: pack.v, title: pack.title, cards: pack.cards.length, poster: pack.poster, cover: { id: first.id, focus: "50% 50%", pic: null }, videos: [
    { what: "video", name: "Paper film", secs: pack.video.secs, poster: still, focus },
    { what: "c02", name: "Kite film", secs: 3.2, poster: pack.cards[1].clip.poster, focus: "50% 50%" },
  ] });
  assert.equal(p.wrapped.standing("whole").ready, false);
  p.wrapped.start("c02");
  await settle();
  assert.deepEqual([...new Set(p.wants().flat().map(([id]) => id))], [pack.cards[1].clip.id]);
  p.wrapped.start("whole");
  await settle();
  assert.equal(p.wrapped.standing("whole").ready, true);
  assert.equal(p.w.asked("wrapped"), 1);
  p.wrapped.stop();
  assert.equal(p.wrapped.parts().videos.length, 2, "closed, and still in memory");
  const said = [];
  const off = p.wrapped.subscribe(() => said.push(p.wrapped.parts() !== null));
  p.wrapped.start("list");
  off();
  assert.ok(said.length && said.every(Boolean), "begun again from memory: at no moment without it");
  p.wrapped.stop();
  p.who = "Aron";
  assert.equal(p.wrapped.parts(), null, "not this person's");
});

test("a pack with no names and no still of its own, as one made before there were any: the parts say so", async () => {
  const p = await started({ fixture: load({ change: withClip() }) });
  assert.deepEqual(p.wrapped.parts().videos.map((x) => [x.what, x.name, x.poster && x.poster.w]), [["video", "", p.w.live.pack.poster.w], ["c02", "", null]]);
});

// The list alone, and the whole: on the owner's own link and on a look-only one.
async function waysIn(fixture, viewer) {
  const got = [];
  for (const what of ["list", "whole"]) {
    const p = phone({ fixture, whole: false, viewer });
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start(what);
    await settle();
    got.push(p.wrapped.parts().videos.map((x) => x.what), p.wants().flat().length);
  }
  const [list, few, whole] = got;
  assert.deepEqual(list, whole, "the same from the list as from all of it");
  return { ways: list, few };
}
const filmed = (tail, more) => ({ file: "clip.mp4", secs: 3.2, w: 180, h: 320, pad: 0, tail, ...more });
const slotted = [{ t: "div", c: "wv-slot", k: [{ t: "img", pic: "red", alt: "" }] }, { t: "button", a: { act: "clip" }, k: ["Play"] }];

test("a video that its card plays in parts is never offered by itself, whatever the others are: the owner's link and a look-only one", async () => {
  // beside: another card's video: its name, and whether look-only links get it.
  for (const beside of [null, {}, { name: "Kite film" }, { name: "Kite film", viewer: true }, { viewer: true }]) {
    for (const viewer of [false, true]) {
      const fixture = load({ change: (src) => {
        withPlay({ viewer: true })(src);
        if (!beside) return;
        src.cards[0].tree.k.push(...slotted);
        src.cards[0].clip = filmed("another", { ...beside, viewer: true });
      }, after: (pack) => { if (beside) pack.cards[0].clip.viewer = !!beside.viewer; } }); // the tool itself refuses some of these
      const { ways } = await waysIn(fixture, viewer);
      assert.deepEqual(ways, beside && (!viewer || beside.viewer) ? ["video", "c01"] : ["video"], JSON.stringify(beside) + (viewer ? ", look-only" : ""));
    }
  }
});

test("a card's video that is not played in parts is offered from the list alone, with a name or without: its card is asked for only when it could be", async () => {
  for (const viewer of [false, true]) {
    // No steps: there can be no answer on it, so nothing is asked for.
    const still = load({ change: (src) => { src.cards[0].tree.k.push(...slotted); src.cards[0].tree.a = {}; src.cards[0].clip = filmed("another", { viewer: true }); } });
    assert.equal(still.pack.cards[0].steps, 0);
    assert.deepEqual(await waysIn(still, viewer), { ways: ["video", "c01"], few: 0 });
    // A name: never one played in parts (the tool refuses it).
    assert.deepEqual(await waysIn(load({ change: withClip({ name: "Kite film", viewer: true }) }), viewer), { ways: ["video", "c02"], few: 0 });
    // Neither: its card says what it is, and only that is fetched.
    assert.deepEqual(await waysIn(load({ change: withClip({ viewer: true }) }), viewer), { ways: ["video", "c02"], few: 1 });
  }
});

test("until its card is here, or when it will not come, a video that may be played in parts is not offered", async () => {
  const p = phone({ fixture: load({ change: withPlay() }), whole: false });
  const { tree } = p.w.live.pack.cards[6];
  p.w.gate = ({ args }) => ((args.want || []).some(([id]) => id === tree.id) ? "server" : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("list");
  await settle();
  assert.deepEqual(p.wrapped.parts().videos.map((x) => x.what), ["video"]);
});

test("a card that stays: at its own place in the pack, whoever's card comes first of the people's", async () => {
  const fixture = load({ change: withStay() });
  const names = async (p) => (await p.wrapped.cards()).cards.map((c) => c.id);
  const order = {};
  for (const who of ["Mika", "Aron", "Tess"]) order[who] = await names(await started({ fixture, who }));
  assert.deepEqual(fixture.pack.cards.map((c) => c.who), ["", "Aron", "", "Tess", "Mika", ""], "c03 is the one that stays");
  assert.deepEqual(order, { Mika: ["c01", "c05", "c03", "c02", "c04", "c06"], Aron: ["c01", "c02", "c03", "c04", "c05", "c06"], Tess: ["c01", "c04", "c03", "c02", "c05", "c06"] });
});

test("inPlace: only the ones marked to stay are moved, each to the place in its number, and a card that did not come leaves its place", () => {
  const c = (id, stay) => ({ id, tree: { c: "card", ...(stay && { a: { stay: "" } }) } });
  const ids = (list) => WRAPPED.inPlace(list).map((x) => x && x.id);
  const [c01, c02, c03, c04, c05] = [c("c01"), c("c02"), c("c03", true), c("c04"), c("c05")];
  assert.deepEqual(ids([c01, c02, c03, c04, c05]), ["c01", "c02", "c03", "c04", "c05"]);
  assert.deepEqual(ids([c01, c05, c02, c03, c04]), ["c01", "c05", "c03", "c02", "c04"], "the fifth card's person");
  assert.deepEqual(ids([c01, null, c02, c03, c04]), ["c01", null, "c03", "c02", "c04"], "theirs did not come: it is still after it");
  assert.deepEqual(ids([c01, c05, c02, c("c03", false), c04]), ["c01", "c05", "c02", "c03", "c04"], "not marked: as the list has it");
  assert.deepEqual(ids([]), []);
});

test("one of its videos asked for while the whole is on its way comes before the rest, and nothing twice", async () => {
  const p = phone({ fixture: load({ change: (src) => { src.piece = 540000; src.video.pad = 1500000; withClip({ pad: 900000 })(src); } }), whole: false });
  p.shown = false;
  p.wrapped.loaded(wordOf(p.w.live));
  let go;
  const shut = new Promise((r) => (go = r));
  p.w.gate = async ({ n }) => { if (n > 1) await shut; };
  p.wrapped.first("ready");
  p.wrapped.start("whole");
  await settle();
  const before = p.wants().length;
  p.wrapped.first("c02");
  p.wrapped.start("c02");
  go();
  await settle();
  const { pack } = p.w.live;
  const clip = pack.cards[1].clip.id;
  assert.deepEqual(p.wants().slice(before, before + 2).map((want) => want.map(([id]) => id)), [[clip], [clip]]);
  const all = p.wants().flat().map(String);
  assert.equal(new Set(all).size, all.length);
  assert.equal(p.wrapped.standing("whole").ready, true, "and the rest after it");
});

test("for the page: the cover, the video, the look and the pictures, then the cards' own", async () => {
  const p = phone({ fixture: load({ change: (src) => { src.piece = 540000; src.video.pad = 6 * 405000; src.cover = { pic: "red", focus: "40% 30%" }; withClip({ pad: 900000 })(src); } }), whole: false });
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.first("page");
  p.wrapped.start("whole");
  await settle();
  const { pack } = p.w.live;
  const all = p.wants().flat();
  assert.deepEqual(all[0], [pack.cover.id, 0]);
  assert.equal(new Set(all.map(String)).size, all.length, "nothing twice");
  const { cover, videos } = p.wrapped.parts();
  assert.deepEqual([cover.focus, cover.pic.size], ["40% 30%", pack.cover.bytes]);
  assert.deepEqual([videos[0].poster, videos[0].focus], [pack.poster, "50% 50%"], "no still of its own: the main one");
  const at = (id, n) => all.findIndex((x) => x[0] === id && x[1] === n);
  const pics = pack.cards.flatMap((c) => c.pics).filter((x) => x.id !== pack.cover.id);
  assert.ok(at(pack.video.id, 6) < at(pack.css.id, 0), "all of the video, then the look");
  assert.ok(at(pack.css.id, 0) < Math.min(...pics.map((x) => at(x.id, 0))));
  assert.ok(Math.max(...pics.map((x) => at(x.id, 0))) < at(pack.cards[1].clip.id, 0));
  assert.equal(p.wrapped.standing("whole").ready, true);
});

test("the page's cards say which videos it may offer right after the cover, before anything of the first video", async () => {
  // Two videos of which the list alone can't say it: as in a pack from before the list did.
  const p = phone({ fixture: load({ change: (src) => { src.piece = 540000; src.video.pad = 4 * 405000; withClip({ pad: 500000 })(src); } }), whole: false });
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.first("page");
  p.wrapped.start("whole");
  await settle();
  const { pack } = p.w.live;
  const order = p.wants().flat().map(([id]) => id);
  const cover = p.wrapped.parts().cover.id;
  assert.deepEqual(order.slice(0, 3), [cover, pack.cards[1].tree.id, pack.video.id]);
  assert.deepEqual(p.wants()[0].map(([id]) => id), [cover, pack.cards[1].tree.id], "in the cover's own request");
});

// ---- the extra video ----

const extra = (more = {}) => (src) => { withClip({ pad: 900000, name: "Kite film" })(src); withExtra({ pad: 2500000, ...more })(src); };
const asks = (p) => { const { id } = p.w.live.pack.extra; return p.wants().filter((want) => want.some(([x]) => x === id)).length; };

test("the extra video: told of with its name and still, last; no part of the whole, and nothing of it fetched until it is asked for", async () => {
  for (const order of ["video", "cards", "ready", "page"]) {
    const p = phone({ fixture: load({ change: extra() }), whole: false });
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.first(order);
    p.wrapped.start("whole");
    await settle();
    const { still: { focus, ...still }, name, secs } = p.w.live.pack.extra;
    assert.deepEqual(p.wrapped.parts().videos.map((x) => x.what), ["video", "c02", "extra"], order);
    assert.deepEqual(p.wrapped.parts().videos[2], { what: "extra", name, secs, poster: still, focus });
    assert.deepEqual([asks(p), p.wrapped.complete(), p.wrapped.standing("whole").ready, p.said().phase], [0, "yes", true, "idle"], order);
    assert.deepEqual([p.wrapped.standing("extra").ready, p.wrapped.standing("extra").none, p.wrapped.file("extra")], [false, false, null]);
    assert.deepEqual(Object.keys(p.said().clips), [p.w.live.pack.cards[1].clip.id], "it is no card's");
  }
});

test("the extra video asked for: whole, checked, before what else is on its way; closed and opened again it is in hand", async () => {
  const p = phone({ fixture: load({ change: extra() }), whole: false });
  p.wrapped.loaded(wordOf(p.w.live));
  let go;
  const shut = new Promise((r) => (go = r));
  p.w.gate = async ({ n }) => { if (n > 1) await shut; };
  p.wrapped.first("page");
  p.wrapped.start("whole");
  await settle();
  const before = p.wants().length;
  p.wrapped.first("extra");
  p.wrapped.start("extra");
  go();
  await settle();
  const { pack } = p.w.live;
  assert.deepEqual(p.wants().slice(before, before + 4).map((want) => want[0]), [0, 1, 2, 3].map((n) => [pack.extra.id, n]));
  const { ready, got, total } = p.wrapped.standing("extra");
  assert.deepEqual([ready, got, total], [true, pack.extra.bytes, pack.extra.bytes]);
  assert.equal(sha(await text(p.wrapped.file("extra"))), pack.extra.id);
  assert.equal(p.wrapped.file("extra").type, "video/mp4");
  assert.deepEqual(p.wrapped.about("extra").video, { secs: pack.extra.secs, w: 180, h: 320 });
  assert.equal(p.wrapped.complete(), "yes", "and the rest after it");
  const all = p.wants().flat().map(String);
  assert.equal(new Set(all).size, all.length, "nothing twice");
  const blob = p.wrapped.file("extra");
  p.wrapped.stop();
  assert.deepEqual([p.wrapped.standing("extra").ready, p.wrapped.holds(blob)], [true, true]);
  const n = p.w.log.length;
  p.wrapped.start("extra", { alone: true });
  await settle();
  assert.deepEqual([p.w.log.length, p.wrapped.file("extra") === blob], [n, true]);
});

test("the extra video let go of again: no further piece of it, and the whole goes on; asked for with nothing else on its way, it comes", async () => {
  const p = phone({ fixture: load({ change: extra() }), whole: false });
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.first("page");
  p.wrapped.start("whole");
  await settle();
  let go;
  const shut = new Promise((r) => (go = r));
  p.w.gate = async () => { await shut; };
  p.wrapped.first("extra");
  p.wrapped.start("extra");
  await settle();
  assert.equal(asks(p), AT_ONCE);
  p.wrapped.start("whole"); // the page is told once more that it shows: whoever waits, waits on
  p.wrapped.first("page");
  p.wrapped.start("whole", { alone: true });
  go();
  p.w.gate = null;
  await settle();
  assert.deepEqual([asks(p), p.wrapped.standing("extra").ready], [AT_ONCE, false]);
  p.wrapped.first("extra");
  p.wrapped.start("extra");
  p.wrapped.start("whole");
  await settle();
  const { extra: its, piece } = p.w.live.pack;
  assert.deepEqual([asks(p), p.wrapped.standing("extra").ready], [partsOf(its.bytes, piece).length, true], "what had come was kept");
});

test("an extra video that will not come, or is not what its name says, stops nothing else and says why; asked for again it is fetched again", async () => {
  const p = phone({ fixture: load({ change: extra() }), whole: false });
  const { id } = p.w.live.pack.extra;
  const its = ({ args }) => (args.want || []).some(([x]) => x === id);
  p.w.gate = (r) => (its(r) ? "server" : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("whole");
  p.wrapped.start("extra");
  await settle();
  for (const ms of RETRIES) await p.pass(ms);
  assert.deepEqual([p.wrapped.standing("extra").why, p.wrapped.complete(), p.said().phase], ["failed", "yes", "idle"]);
  p.w.gate = null;
  p.wrapped.retry();
  await settle();
  assert.equal(p.wrapped.standing("extra").ready, true);
});

test("a list whose extra video can't be one is a list without it", async () => {
  for (const spoil of [(x) => (x.id = "secretword"), (x) => (x.secs = 0), (x) => (x.bytes = -1), (x, d) => (x.id = d.video.id), (x, d) => (x.id = d.cards[0].tree.id), (x, d) => (d.extra = "x"), (x, d) => (d.extra = null)]) {
    const p = phone({ fixture: load({ change: withExtra() }), whole: false });
    p.w.answered = (action, data) => { if (action === "wrapped") spoil(data.extra, data); return data; };
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start("whole");
    await settle();
    assert.deepEqual([p.wrapped.parts().videos.map((x) => x.what), p.wrapped.standing("extra").none, p.wrapped.complete(), p.wrapped.about("extra")], [["video"], true, "yes", null], String(spoil));
  }
});

test("another version, or another person, while the extra video is on its way: it is asked for in the new one", async () => {
  const p = phone({ fixture: load({ change: extra() }), whole: false });
  p.shown = false;
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.first("extra");
  p.wrapped.start("whole");
  p.wrapped.start("extra");
  await settle();
  const next = load({ change: (src) => { extra()(src); src.extra.tail = "2222"; } });
  await p.w.publish(next);
  p.wrapped.loaded(wordOf(next));
  await settle();
  assert.deepEqual([p.said().v, p.wrapped.standing("extra").ready, sha(await text(p.wrapped.file("extra")))], [next.pack.v, true, next.pack.extra.id]);
});

// ---- how long it takes ----

test("on a clock of its own, with what a request takes on the live backend: the video plays within 8 s and all is here within 30, three phones at once are never left standing, and never more is asked of the backend than it has", async () => {
  const code = await codeOf(fileURLToPath(new URL("..", import.meta.url)));
  const made = makePack(code.P);
  const max = (list) => Math.max(...list);
  const one = await run(code, made, TIMES.even);
  assert.ok(max(one.play) <= 8 && max(one.all) <= 30 && one.stood === 0 && one.busy === 0 && one.sheets <= 20, JSON.stringify(one));
  const kept = await run(code, made, TIMES.even, { full: true });
  assert.ok(max(kept.play) <= 5 && max(kept.all) <= 20 && kept.stood === 0 && kept.sheets <= 6, JSON.stringify(kept));
  // The first minute's 30 requests are not enough for three phones that begin in the same second with nothing kept.
  const three = await run(code, made, TIMES.even, { phones: 3 });
  assert.ok(max(three.play) <= 8 && max(three.all) <= 90 && three.stood === 0, JSON.stringify(three));
  assert.ok(three.minute <= 30 && three.runs <= 15 && three.entries <= 400 + 9, JSON.stringify(three));
  // Four, their scripts not all as quick to start: only a phone's first two requests are small, or it is 131 s and the video stands still.
  const four = await run(code, made, TIMES.uneven, { phones: 4 });
  assert.ok(max(four.play) <= 8 && max(four.all) <= 90 && four.stood === 0 && four.minute <= 30, JSON.stringify(four));
  for (const r of [one, kept, three, four]) assert.deepEqual([r.twice, r.late], [0, 0]);
});

// ---- the head start ----

const early = (opts = {}) => {
  const p = phone({ whole: false, fixture: load({ change: (s) => { s.video.pad = 9000000; withClip({ pad: 900000 })(s); withExtra({ pad: 900000 })(s); } }), ...opts });
  Object.assign(p, { shown: false, due: true, calm: true, front: true, saving: false });
  p.head = createHeadStart({ wrapped: p.wrapped, due: () => p.due && !!p.wrapped.word(), calm: () => p.calm, front: () => p.front, saving: () => p.saving, later: (fn, ms) => p.timers.push({ at: p.t + ms, fn }) });
  p.load = async () => {
    p.wrapped.loaded(wordOf(p.w.live));
    p.head.loaded();
    await settle();
  };
  return p;
};

test("the head start: after a load the list and the start of the first video, no more than it takes to play at once and 4 MB at most, two requests at a time, and nothing else of it; once an app start", async () => {
  for (const plain of [true, false]) {
    const p = early({ plain });
    await p.load();
    const { pack } = p.w.live;
    assert.equal(p.w.log[0].action, "wrapped");
    assert.deepEqual([...new Set(idsOf(p))], [pack.video.id]);
    assert.deepEqual([p.most, AHEAD_AT_ONCE, p.said().phase, p.wrapped.standing("video").ready], [2, 2, "idle", true]);
    const { got, have, pieces } = p.said().video;
    assert.ok(got >= AHEAD_LEAST && got <= AHEAD_MOST && have < pieces, got + ": " + have + " of " + pieces);
    assert.equal(p.wants().flat().length, have, "and no piece of the rest");
    assert.ok(p.wrapped.parts().videos[0].poster, "and the stills");
    assert.equal(p.wrapped.seen(), false, "fetched is not seen");
    const n = p.w.log.length;
    await p.load();
    await p.pass(60000);
    p.head.again();
    await settle();
    assert.equal(p.w.log.length, n, "not at every load");
    // The tab: only the rest, at full speed, nothing twice.
    p.shown = true;
    p.wrapped.first("page");
    p.wrapped.start("whole");
    assert.equal(p.wrapped.standing("video").ready, true, "at once");
    await settle();
    assert.equal(p.wrapped.complete(), "yes");
    const flat = p.wants().flat().map(String);
    assert.equal(new Set(flat).size, flat.length);
    assert.equal(flat.some((x) => x.startsWith(pack.extra.id)), false);
    assert.equal(p.w.asked("wrapped"), 1);
  }
});

test("how much a head start fetches: 3 MB, more where the line asks for it, never over 4; all of a short one; Play then brings the rest", async () => {
  assert.deepEqual([AHEAD_LEAST, AHEAD_MOST], [3e6, 4e6]);
  const sizes = Array(30).fill(405000);
  assert.deepEqual([0, 3.5e6, 12e6].map((begin) => aheadPieces(sizes, begin)), [8, 9, 9]);
  assert.deepEqual([aheadPieces([405000, 405000, 90000], 0), aheadPieces([], 0)], [3, 0]);
  const p = early({ plain: false });
  await p.load();
  const n = p.said().video.have;
  p.wrapped.start("video", { alone: true });
  assert.equal(p.wrapped.standing("video").ready, true, "at once");
  await settle();
  assert.equal(p.said().video.have, p.said().video.pieces);
  assert.deepEqual(p.wants().flat().map(([, k]) => k).sort((a, b) => a - b), Array.from({ length: p.said().video.pieces }, (_, k) => k), "each once");
  assert.ok(n < p.said().video.pieces);
  // On a line that would need more than 4 MB first, it stops there.
  const slow = early({ plain: false });
  slow.w.gate = ({ action }) => { if (action === "wrappedPieces") slow.t += 60000; };
  await slow.load();
  const { got } = slow.said().video;
  assert.deepEqual([slow.said().phase, slow.wrapped.standing("video").ready], ["idle", false]);
  assert.ok(got > AHEAD_MOST - 405000 && got <= AHEAD_MOST, String(got));
});

test("a tap while the head start is under way takes it over: what is here and on its way counts, nothing twice, and more goes side by side", async () => {
  for (const what of ["whole", "video"]) {
    const p = early();
    const more = drip(p, 3);
    await p.load();
    assert.equal(p.w.log.length, 5, "the list, two pieces, and two on their way");
    p.wrapped.first("page");
    p.wrapped.start(what, { alone: what === "video" });
    await settle();
    assert.equal(p.w.log.length, 3 + AT_ONCE, "raised at once");
    p.front = false;
    p.head.away(); // no longer the head start's to stop
    assert.equal(p.said().phase, "loading");
    await more(Infinity);
    const flat = p.wants().flat().map(String);
    assert.equal(new Set(flat).size, flat.length);
    assert.equal(p.wrapped.standing(what).ready, true);
  }
});

test("the head start waits for a calm moment and for the app's own requests, stops while the app is not in front and goes on after; not to save data, not before it has been seen, nor when somebody was first", async () => {
  const p = early();
  p.calm = false;
  await p.load();
  await p.pass(LOOK_MS);
  assert.equal(p.w.log.length, 0);
  p.calm = true;
  const more = drip(p, 3);
  await p.pass(LOOK_MS);
  assert.equal(p.w.log.length, 5);
  p.busy = true;
  await more(4);
  const n = p.w.log.length;
  await p.pass(4 * YIELD_MS);
  assert.equal(p.w.log.length, n, "the app's go first");
  p.busy = false;
  await p.pass(YIELD_MS);
  assert.ok(p.w.log.length > n);
  p.front = false;
  p.head.away();
  const left = p.w.log.length;
  await more(Infinity);
  await p.pass(60000);
  assert.deepEqual([p.w.log.length, p.said().phase], [left, "idle"], "stopped");
  p.front = true;
  p.head.again();
  await settle();
  assert.deepEqual([p.wrapped.standing("video").ready, p.w.asked("wrapped")], [true, 1], "carried on from there");
  for (const set of [{ saving: true }, { due: false }, { front: false }]) {
    const q = Object.assign(early(), set);
    await q.load();
    await q.pass(60000);
    assert.equal(q.w.log.length, 0, JSON.stringify(set));
  }
  const first = early();
  first.wrapped.loaded(wordOf(first.w.live));
  first.wrapped.start("list");
  first.head.loaded();
  await settle();
  assert.equal(idsOf(first).includes(first.w.live.pack.video.id), false);
  // It will not come: no more is tried by itself, nothing is said, and a tap asks again.
  const bad = early();
  bad.w.gate = ({ action }) => (action === "wrappedPieces" ? "server" : undefined);
  await bad.load();
  for (const ms of RETRIES) await bad.pass(ms);
  assert.equal(bad.said().phase, "idle");
  const tries = bad.w.log.length;
  await bad.pass(60000);
  await bad.load();
  assert.equal(bad.w.log.length, tries);
  bad.w.gate = null;
  bad.wrapped.start("video");
  await settle();
  assert.equal(bad.wrapped.standing("video").ready, true);
});

test("a tap while the head start has asked for no more than the list: that is asked for anew, with the first of the video", async () => {
  const p = early({ plain: false });
  let go;
  p.w.gate = ({ n }) => (n === 1 ? new Promise((r) => (go = r)) : undefined);
  await p.load();
  p.wrapped.first("page");
  p.wrapped.start("whole");
  await settle();
  go();
  await settle();
  assert.deepEqual(p.w.log.slice(0, 2).map((r) => [r.action, r.args]), [["wrapped", {}], ["wrapped", { lead: true }]]);
  assert.equal(p.wrapped.complete(), "yes");
  const flat = p.wants().flat().map(String);
  assert.equal(new Set(flat).size, flat.length);
});

test("while nobody waits for it less of the line is taken: what comes in 12 s, not 40; a tap, and it is all of that", async () => {
  const p = phone({ whole: false, plain: false, fixture: LONG(12 * 405000) });
  p.shown = false;
  const held = [];
  p.w.gate = () => new Promise((r) => held.push(r));
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("whole", { quiet: true });
  await settle();
  const come = async (ms) => {
    p.t += ms;
    held.splice(0).forEach((r) => r());
    await settle();
  };
  const flying = () => p.wants().slice(-held.length).flat().length;
  await come(8000); // 101 kB a second: three pieces in 12 s, ten in 40
  assert.equal(QUIET_MS, 12000);
  const quiet = flying();
  assert.ok(quiet >= 2 && quiet <= 3, String(quiet));
  p.wrapped.start("whole");
  await settle();
  assert.ok(flying() > 5, String(flying()));
});

// ---- before any load has answered ----

// Its list asked for beside the start's load: held until go().
const soon = async (what = "", opts = {}) => {
  const p = phone({ whole: false, plain: false, fixture: load({ change: (s) => { s.video.pad = 6000000; } }), ...opts });
  Object.assign(p, { shown: false, loading: true, heard: 0 });
  let go;
  p.w.gate = ({ n }) => (n === 1 ? new Promise((r) => (go = r)) : undefined);
  p.go = async (as) => {
    go(as);
    await settle();
  };
  p.answer = async (word = wordOf(p.w.live)) => {
    p.loading = false;
    p.wrapped.loaded(word);
    await p.pass(YIELD_MS);
  };
  p.wrapped.soon(what, () => p.heard++);
  await settle();
  return p;
};

test("the list asked for before the load has answered: its answer gives the word, the list alone is fetched; the load's word, the same, asks nothing again", async () => {
  const p = await soon();
  assert.deepEqual([p.w.log.map((r) => [r.action, r.args]), p.wrapped.word(), p.wrapped.unwanted()], [[["wrapped", {}]], null, true]);
  p.wrapped.soon("", () => assert.fail("one at a time"));
  await p.go();
  assert.deepEqual([p.wrapped.word(), p.heard, p.w.log.length, p.said().phase], [wordOf(p.w.live), 1, 1, "idle"]);
  assert.equal(p.wrapped.parts().v, p.w.live.pack.v);
  await p.answer();
  p.wrapped.start("whole");
  await settle();
  assert.deepEqual([p.wrapped.complete(), p.w.asked("wrapped"), p.heard], ["yes", 1, 1]);
  const flat = p.wants().flat().map(String);
  assert.equal(new Set(flat).size, flat.length);
});

test("the page opened before the load has answered: it fills, and its video may play; beside the load no more than that, two requests at once; the rest after it", async () => {
  const p = await soon("whole", { fixture: LONG(12 * 405000) });
  p.wrapped.first("page");
  await p.go();
  assert.deepEqual([p.said().v, p.wrapped.standing("video").ready, p.most], [p.w.live.pack.v, true, 2]);
  const { got } = p.said().video;
  assert.ok(got >= AHEAD_LEAST && got <= AHEAD_MOST, String(got));
  const { id } = p.w.live.pack.video;
  assert.ok(p.wrapped.parts().cover.pic, "the cover is here");
  // Beside the video the cover, and the card whose own video has no name: it says whether the page may offer it.
  assert.deepEqual([...new Set(idsOf(p))].sort(), [id, p.wrapped.parts().cover.id, p.w.live.pack.cards[1].tree.id].sort(), "none of the other cards, nor the look");
  assert.equal(p.said().phase, "loading", "more is to come");
  await p.answer();
  assert.deepEqual([p.wrapped.complete(), p.w.asked("wrapped")], ["yes", 1]);
  // The load hangs, and somebody plays it: the rest comes.
  const q = await soon("whole", { fixture: LONG(12 * 405000) });
  await q.go();
  q.shown = true;
  await q.pass(YIELD_MS);
  assert.equal(q.wrapped.complete(), "yes");
});

test("the load is first, the list's answer after it: that one is used, with nothing asked twice", async () => {
  for (const what of ["", "whole"]) {
    const p = await soon(what);
    await p.answer();
    assert.deepEqual([p.wrapped.word(), p.heard], [wordOf(p.w.live), 0]);
    p.wrapped.start("whole");
    await p.go();
    assert.deepEqual([p.wrapped.complete(), p.w.asked("wrapped"), p.wrapped.word()], ["yes", 1, wordOf(p.w.live)], what);
  }
  // It had to wait to ask again: at once now.
  const p = await soon();
  await p.go("network");
  await p.answer();
  assert.deepEqual([p.w.asked("wrapped"), p.said().v], [2, p.w.live.pack.v]);
});

test("not for this phone, said before the load has answered: no word, nothing more is asked, and it is told; the load has the last word", async () => {
  for (const what of ["", "whole"]) {
    const p = await soon(what);
    await p.go("bad_input");
    await p.pass(60000);
    assert.deepEqual([p.wrapped.word(), p.heard, p.w.log.length, p.said().over, p.wrapped.parts()], [null, 1, 1, true, null]);
    await p.answer(null);
    assert.deepEqual([p.wrapped.word(), p.w.log.length], [null, 1]);
    await p.answer();
    p.wrapped.start("whole");
    await settle();
    assert.equal(p.wrapped.complete(), "yes", "on after all");
  }
  // A refused key, or no such answer: nothing is said, nothing kept, and no asking on.
  for (const as of ["bad_key", "server"]) {
    const p = await soon("");
    await p.go(as);
    await p.pass(60000);
    assert.deepEqual([p.wrapped.word(), p.heard, p.w.log.length], [null, 0, 1], as);
  }
  // The load says off after the list has come: it is all dropped.
  const p = await soon("");
  await p.go();
  await p.answer(null);
  assert.deepEqual([p.wrapped.word(), p.wrapped.parts()], [null, null]);
  // And before it: what comes is not used.
  const q = await soon("");
  await q.answer(null);
  await q.go();
  assert.deepEqual([q.wrapped.word(), q.heard, q.wrapped.parts()], [null, 0, null]);
});

test("the load names another version than the list that was here first: it is fetched for that one", async () => {
  const p = await soon("whole");
  await p.go();
  await p.w.publish(load({ change: (s) => { s.video.tail = "second cut"; } }));
  await p.answer();
  await settle();
  assert.deepEqual([p.said().v, p.wrapped.word().v, p.wrapped.complete()], [p.w.live.pack.v, p.w.live.pack.v, "yes"]);
  assert.equal(p.w.asked("wrapped"), 2);
});

test("left and come back while the list is on its way: it is not asked for again; the phone wiped: its answer is not used", async () => {
  const p = await soon("whole");
  p.wrapped.stop();
  assert.equal(p.wrapped.unwanted(), true);
  await p.go();
  assert.deepEqual([p.w.log.length, p.said().phase], [1, "idle"]);
  p.wrapped.start("whole");
  await p.answer();
  assert.deepEqual([p.wrapped.complete(), p.w.asked("wrapped")], ["yes", 1]);
  const q = await soon("whole");
  q.wrapped.wipe();
  await q.go();
  assert.deepEqual([q.wrapped.word(), q.wrapped.parts(), q.heard, q.w.log.length], [null, null, 0, 1]);
});

test("the head start beside the start's load: the list alone; its film once the load has answered, or failed, 4 MB at most; not again after, whichever is first", async () => {
  for (const loadFirst of [false, true, null]) {
    const p = await soon("");
    const head = createHeadStart({ wrapped: p.wrapped, due: () => !!p.wrapped.word(), calm: () => !p.loading, saving: () => false, later: (fn, ms) => p.timers.push({ at: p.t + ms, fn }) });
    if (loadFirst) {
      await p.answer();
      head.loaded();
    }
    p.most = 0;
    await p.go();
    head.loaded(); // as the app does when it has heard
    await settle();
    if (!loadFirst) {
      await p.pass(20000);
      assert.equal(p.w.log.length, 1, "nothing beside the load");
      if (loadFirst === null) p.loading = false; // it failed: no word of it
      else await p.answer();
      await p.pass(LOOK_MS);
    }
    const n = p.w.log.length;
    assert.deepEqual([p.wrapped.standing("video").ready, p.most, p.w.asked("wrapped")], [true, 2, 1], String(loadFirst));
    assert.ok(p.said().video.got <= AHEAD_MOST);
    head.loaded();
    await p.pass(60000);
    assert.equal(p.w.log.length, n, "no second one");
  }
});

test("on a clock of its own, with a load of 6 and of 10 s: the page is filled within 5 s and its video may play within 10, however long the load takes, which comes as soon as without; on Days the film waits for it", async () => {
  const code = await codeOf(fileURLToPath(new URL("..", import.meta.url)));
  const made = makePack(code.P);
  for (const load of [6, 10]) for (const tap of [0.5, 3, null]) for (const full of [false, true]) {
    const r = await run(code, made, TIMES.uneven, { load, tap, full });
    assert.ok(r.filled[0] <= 5 && (tap === null ? r.play[0] > r.loaded[0] : r.play[0] <= 10) && r.loaded[0] <= load + 0.2 && r.twice === 0, JSON.stringify([load, tap, full, r]));
  }
});

test("on a clock of its own: Play tapped 10 s after the app opened waits a few seconds, with it in the cache none; a tap at 20 s plays at once either way", async () => {
  const code = await codeOf(fileURLToPath(new URL("..", import.meta.url)));
  const made = makePack(code.P);
  const after = async (tap, full) => (await run(code, made, TIMES.even, { tap, full })).play[0];
  assert.deepEqual([await after(20, false), await after(20, true), await after(10, true)], [0, 0, 0]);
  assert.ok((await after(10, false)) <= 3);
  assert.ok((await after(5, false)) <= 7);
  for (const full of [false, true]) assert.equal((await run(code, made, TIMES.even, { tap: 20, full })).stood, 0, "and plays through while the rest comes");
});

// ---- with a lock: its files from their host, whatever it will not give the old way ----

const FILMS = (more = () => {}) => load({ change: (s) => {
  withClip({ pad: 3000000, viewer: true, name: "Kite film" })(s);
  withExtra({ pad: 3000000 })(s);
  more(s);
} });
// A phone whose backend has the pack locked, with the host's files up (standHost) and a cache (standCaches). lock: false:
// none is up. locked: from another phone on the same backend and host.
async function lockedPhone({ fixture = FILMS(), lock = true, caches = standCaches(), whole = false, start = true, ...opts } = {}) {
  let host = null;
  let keep = null;
  const p = phone({ fixture, whole, plain: false, ...opts, keep: (p, later) => (keep = createKeep({
    caches, origin: "https://app.test", online: () => p.online, lib: LOCKS, later, cancel: (x) => { p.timers = p.timers.filter((t) => t !== x); },
    fetch: (...a) => host.fetch(...a),
  })) });
  p.locked = lock ? await p.w.lock() : { files: new Map(), base: "/paper-boat/" };
  host = p.host = standHost(p.locked);
  Object.assign(p, { keep, caches, did: [] });
  for (const name of ["wipe", "drop", "use"]) {
    const real = keep[name];
    keep[name] = (...a) => {
      p.did.push(name + (name === "use" && !a[0] ? " none" : ""));
      return real(...a);
    };
  }
  // What each file is: [asset, part] of a video, or ["A", n] of what is joined.
  const { pack } = p.w.live;
  p.vault = opts.vault;
  p.names = new Map();
  if (lock) {
    const bases = await LIB.baseKeys(p.locked.keys);
    const { streams } = LIB.layout(P.wrappedFor(pack, "owner", "", null), new Set(P.wrappedHidden(pack)), pack.piece / 4);
    for (const s of streams.values()) for (let n = 0; n < s.chunks; n++) p.names.set(await LIB.chunkName(bases[s.cls], pack.v, s.name, n), [s.name, n]);
  }
  p.taken = () => host.asked.map((url) => p.names.get(url.slice(-32)));
  if (start) {
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start();
    await settle();
  }
  return p;
}
const P = require("../backend/Pure.js");
const bytesFrom = (p, what, n) => Buffer.concat(Array.from({ length: n }, (_, i) => Buffer.from(p.wrapped.piece(i, what))));

test("with a lock and its host up: all of it comes from there, and not one piece is asked of the Sheets", async () => {
  const p = await lockedPhone();
  const { pack, assets } = p.w.live;
  assert.deepEqual([p.said().phase, p.said().why, p.wrapped.complete(), p.w.asked("wrapped"), p.w.asked("wrappedPieces")], ["idle", "", "yes", 1, 0]);
  assert.equal(p.w.log[0].args.lock, true);
  assert.equal(p.wrapped.locked(), true);
  assert.equal(sha(bytesFrom(p, "video", p.said().video.pieces)), pack.video.id);
  assert.equal(new Set(p.host.asked).size, p.host.asked.length, "nothing twice");
  const { css, cards } = await p.wrapped.cards();
  assert.equal(css, assets[pack.css.id].toString());
  assert.deepEqual(cards.map((c) => c.id), ["c01", "c04", "c02", "c03", "c05"]);
  for (const c of cards) for (const [id, blob] of Object.entries(c.pics)) assert.equal(sha(await text(blob)), id);
  assert.equal(p.storage.getItem("mat.wrappedHost"), "1");
});

test("no lock in the answer: the same requests as a phone that knows of none, and the flag is not set", async () => {
  const p = await lockedPhone({ lock: false });
  const q = phone({ fixture: FILMS(), whole: false, plain: false });
  q.wrapped.loaded(wordOf(q.w.live));
  q.wrapped.start();
  await settle();
  const plain = (log) => log.map((r) => ({ ...r, args: { ...r.args, lock: undefined } }));
  assert.deepEqual(plain(p.w.log), plain(q.w.log));
  assert.deepEqual([p.host.asked, p.did, p.wrapped.locked(), p.wrapped.streams("c02"), p.storage.getItem("mat.wrappedHost"), p.said()], [[], ["use none"], false, false, null, q.said()]);
});

test("a file the host has not, or one that was changed there: that piece comes from the Sheets, the video is whole, and nothing is said", async () => {
  for (const said of [() => 404, (name, p) => { const b = Buffer.from(p.locked.files.get(name)); b[9] ^= 1; return b; }]) {
    const p = await lockedPhone({ start: false });
    const { video } = p.w.live.pack;
    const gone = [...p.names].find(([, [id, n]]) => id === video.id && n === 4)[0];
    p.host.answer = (name) => (name === gone ? said(name, p) : undefined);
    const whys = new Set();
    p.wrapped.subscribe((s) => whys.add(s.why));
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start();
    await settle();
    assert.deepEqual(p.wants(), [[[video.id, 1]]], "the piece that part is in");
    assert.deepEqual([[...whys], p.wrapped.complete(), p.keep.off(), sha(bytesFrom(p, "video", p.said().video.pieces))], [[""], "yes", false, video.id]);
  }
});

test("the host gives nothing: after three files it is left alone, and everything comes the old way", async () => {
  const p = await lockedPhone({ start: false });
  p.host.answer = () => "network";
  const whys = new Set();
  p.wrapped.subscribe((s) => whys.add(s.why));
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  for (let i = 0; i < 4; i++) await p.pass(1000);
  assert.equal(p.keep.off(), true);
  assert.ok(p.host.asked.length <= 8, "asked " + p.host.asked.length + " times");
  assert.deepEqual([[...whys], p.said().phase, p.wrapped.standing("whole").ready, p.wrapped.complete()], [[""], "idle", true, "yes"]);
  assert.equal(sha(bytesFrom(p, "video", p.said().video.pieces)), p.w.live.pack.video.id);
  const flat = p.wants().flat().map(String);
  assert.equal(new Set(flat).size, flat.length, "no piece twice");
});

test("the order: every video's opening, the extra one's last; the cards, the cover first; then the rest of the videos, never the extra one's unless it is asked for", async () => {
  const p = await lockedPhone({ start: false });
  const { video, cards, extra } = p.w.live.pack;
  const clip = cards.find((c) => c.clip).clip;
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.first("page");
  p.wrapped.start();
  await settle();
  const names = { [video.id]: "video", [clip.id]: "clip", [extra.id]: "extra", A: "cards", P: "cards" };
  const order = p.taken().map(([id, n]) => names[id] + (id.length > 1 ? (n < OPEN ? " opening" : " rest") : ""));
  assert.deepEqual(order.filter((x, i) => x !== order[i - 1]), ["video opening", "clip opening", "extra opening", "cards", "video rest", "clip rest"]);
  assert.equal(order.filter((x) => x === "extra opening").length, OPEN);
  assert.deepEqual([p.wrapped.standing("extra").ready, p.wrapped.standing("extra").have, p.said().phase], [true, OPEN, "idle"]);
  // Asked for: its rest too.
  p.wrapped.start("extra", { alone: true });
  await settle();
  assert.equal(p.wrapped.standing("extra").have, p.wrapped.standing("extra").pieces);
  // Another one asked for first: its opening before the others'.
  const q = await lockedPhone({ start: false });
  q.wrapped.loaded(wordOf(q.w.live));
  q.wrapped.first("extra");
  q.wrapped.start();
  await settle();
  assert.ok(q.taken().slice(0, OPEN).every(([id]) => id === q.w.live.pack.extra.id));
  // Gone on to the cards: those are what somebody waits for.
  const r = await lockedPhone({ start: false });
  r.wrapped.loaded(wordOf(r.w.live));
  r.wrapped.start("whole");
  r.wrapped.first("cards");
  await settle();
  assert.ok("AP".includes(r.taken()[0][0]));
});

test("two files at once until the first has come, then six at most", async () => {
  const p = await lockedPhone({ start: false });
  const waiting = [];
  p.host.answer = () => new Promise((r) => waiting.push(() => r(undefined)));
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  assert.equal(waiting.length, 2);
  p.t += 50;
  waiting.shift()();
  await settle();
  assert.equal(waiting.length, HOST_AT_ONCE);
  for (let i = 0; i < 5; i++) {
    p.t += 50;
    waiting.shift()();
    await settle();
    assert.equal(waiting.length, HOST_AT_ONCE);
  }
});

test("a line that is weak: fewer files at once, so that none runs out of its 20 s", async () => {
  const p = await lockedPhone({ start: false });
  const waiting = [];
  p.host.answer = () => new Promise((r) => waiting.push(() => r(undefined)));
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  p.t += 10000; // 13 kB a second
  waiting.shift()();
  await settle();
  assert.equal(waiting.length, 1);
  assert.equal(p.said().video.ready, false, "and it does not begin with what would run out");
});

test("while a video plays with little of it ahead, its parts go before everything else", async () => {
  const p = await lockedPhone({ start: false, fixture: FILMS((s) => { s.video.secs = 60; }) });
  const waiting = [];
  p.host.answer = (name) => new Promise((r) => waiting.push([p.names.get(name), () => r(undefined)]));
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  const { video } = p.w.live.pack;
  const step = async () => {
    p.t += 100;
    waiting.shift()[1]();
    await settle();
  };
  while (p.said().video.have < OPEN) await step();
  const before = waiting.length;
  p.wrapped.playing("video", 15);
  await step();
  await step();
  assert.deepEqual(waiting.slice(before - 2).map(([[id]]) => id), [video.id, video.id]);
});

test("a card's own video and the extra one: each may begin with its opening here and is given piece by piece; once whole it is a file too, checked", async () => {
  const p = await lockedPhone({ start: false });
  const { cards, extra } = p.w.live.pack;
  const clip = cards.find((c) => c.clip).clip;
  let go;
  const more = new Promise((r) => (go = r));
  p.host.answer = (name) => (p.names.get(name)[1] === OPEN ? more.then(() => undefined) : undefined); // the fifth of each never comes
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("extra");
  p.wrapped.start("c02");
  await settle();
  for (const [what, a] of [["c02", clip], ["extra", extra]]) {
    const at = p.wrapped.standing(what);
    assert.deepEqual([at.ready, at.id, at.have, p.wrapped.streams(what), p.wrapped.file(what)], [true, a.id, OPEN, true, null], what);
    assert.equal(p.wrapped.piece(0, what).byteLength, p.w.live.pack.piece / 4);
    assert.equal(p.wrapped.piece(OPEN, what), null);
  }
  go();
  p.wrapped.start("whole");
  await settle();
  for (const [what, a] of [["c02", clip], ["extra", extra]]) {
    assert.equal(sha(await text(p.wrapped.file(what))), a.id, what);
    assert.equal(sha(bytesFrom(p, what, p.wrapped.standing(what).pieces)), a.id, "and its parts are still given");
    assert.deepEqual([p.wrapped.streams(what), p.wrapped.standing(what).ready], [true, true]);
  }
  assert.equal(await text(p.wrapped.clip(clip.id)).then(sha), clip.id);
  // Closed and opened again in the visit: all of it is here.
  const n = p.host.asked.length;
  p.wrapped.stop();
  assert.deepEqual([p.wrapped.piece(0, "extra"), p.wrapped.standing("extra").ready, p.wrapped.locked()], [null, true, true]);
  p.wrapped.start();
  await settle();
  assert.deepEqual([p.host.asked.length, p.wrapped.standing("extra").have > OPEN, p.w.asked("wrapped")], [n, true, 1]);
});

test("a later visit with all of it kept: it may begin after two parts, with no speed known, and nothing is asked of the host, with no signal either", async () => {
  const p = await lockedPhone();
  p.keep.drop();
  let first = null;
  const host = p.host.asked.length;
  const again = await lockedVisit(p, (q) => q.wrapped.subscribe((s) => {
    if (s.video.ready && !first) first = s.video;
    if (s.v) q.online = false; // the signal goes once the key is here
  }));
  assert.ok(first.have >= 2 && first.got <= first.total + p.w.live.pack.piece, "with " + first.have + " parts here");
  assert.equal(first.total, (2 * p.w.live.pack.piece) / 4);
  assert.deepEqual([p.host.asked.length, again.wrapped.complete(), again.said().why], [host, "yes", ""]);
  for (const what of ["whole", "video", "c02", "extra"]) assert.equal(again.wrapped.standing(what).ready, true, what);
});
test("the host is left alone in a visit: what is on the phone still comes from it, and only what is not is asked of the Sheets", async () => {
  const p = await lockedPhone({ start: false });
  const { cards, extra } = p.w.live.pack;
  const { clip } = cards.find((c) => c.clip);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  p.wrapped.start("extra");
  await until(() => [...p.caches.names.values()].some((x) => x.size === p.locked.files.size), "every file is kept");
  const [[, map]] = p.caches.names;
  for (const url of [...map.keys()]) if (p.names.get(url.slice(-32))[0] === clip.id) map.delete(url);
  p.host.answer = () => 404;
  const before = p.wants().length;
  const again = await lockedVisit(p);
  await until(() => again.keep.off() && again.wrapped.standing("whole").ready && again.wrapped.standing("extra").have >= OPEN && again.wrapped.complete() === "yes", "all but the extra one's rest is here");
  const left = again.wrapped.standing("extra");
  assert.ok(left.ready && left.have < left.pieces, "its rest waits for a tap");
  again.wrapped.start("extra", { alone: true });
  await until(() => again.wrapped.standing("extra").have === left.pieces && again.wrapped.complete() === "yes", "all of it is here");
  for (const what of ["whole", "video", "c02", "extra"]) assert.equal(again.wrapped.standing(what).ready, true, what);
  assert.deepEqual([...new Set(p.wants().slice(before).flat().map(([id]) => id))], [clip.id]);
  assert.notEqual(clip.id, extra.id);
  // The lock turned off: gone, as ever.
  await again.keep.use(null);
  assert.deepEqual([[...p.caches.names.keys()], again.keep.kept(extra.id, 0)], [[], false]);
});
// Another start of the app on phone p: its cache and its host, the same backend.
async function lockedVisit(p, before = () => {}, { early = false } = {}) {
  const q = { w: p.w, who: "Mika", did: [], calls: [], online: true, t: 0, timers: [] };
  const later = (fn, ms) => q.timers.push({ at: q.t + ms, fn });
  q.keep = createKeep({ caches: p.caches, origin: "https://app.test", online: () => q.online, lib: LOCKS, later, cancel: () => {}, now: () => q.t, fetch: p.host.fetch });
  if (p.vault) for (const name of ["wipe", "drop", "use"]) {
    const real = q.keep[name];
    q.keep[name] = (...a) => { q.did.push(name); return real(...a); };
  }
  const api = async (action, args) => {
    q.calls.push([action, args]);
    const said = q.api ? await q.api(action, args) : undefined;
    if (typeof said === "string") throw Object.assign(new Error("refused"), { code: said });
    if (said) return { data: said };
    const env = await p.backend.handle({ key: ownKey(p.backend, "Mika"), action, args });
    if (p.vault && !env.ok) throw Object.assign(new Error("refused"), { code: env.error });
    return { data: env.data };
  };
  q.wrapped = createWrapped({ api, storage: p.storage, online: () => q.online, now: () => q.t, later, who: () => q.who, shown: () => q.shown !== false, busy: () => !!q.busy, digest: hashOf, chance: () => 0, indexedDB: fakePhotoIDB(), keep: q.keep, vault: p.vault ? vaultOf(p.vault) : null, link: () => q.link || "link of Mika" });
  q.said = () => q.wrapped.state();
  before(q);
  if (early) return q;
  q.wrapped.loaded(wordOf(p.w.live));
  q.wrapped.start();
  await settle();
  return q;
}

test("the signal goes with some of it kept: what is on the phone still comes, the rest waits with a word, and carries on when it is back", async () => {
  const p = await lockedPhone({ start: false });
  const { video } = p.w.live.pack;
  p.host.answer = (name) => {
    const [id, n] = p.names.get(name);
    return id === video.id && n === 6 ? new Promise(() => {}) : undefined;
  };
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  p.host.answer = null;
  let gone = false;
  const q = await lockedVisit(p, (q) => q.wrapped.subscribe((s) => {
    if (s.v && !gone) q.online = !(gone = true); // once
  }));
  assert.deepEqual([q.said().phase, q.said().why, q.said().video.have, q.said().cards.ready], ["stalled", "offline", 6, true]);
  assert.deepEqual([q.wrapped.standing("video").ready, q.wrapped.standing("c02").ready], [false, true], "a video whose rest is not here would run out");
  q.online = true;
  q.wrapped.start();
  await settle();
  assert.deepEqual([q.said().phase, q.wrapped.standing("video").ready, q.wrapped.complete()], ["idle", true, "yes"]);
});

test("what is kept goes with a wipe, a load without the word, an answer that it is switched off, and another link; not when it is closed", async () => {
  // In this order: the flag, the keys in memory, what opens the files, the files.
  const order = async (p, go) => {
    const log = [];
    const { removeItem } = p.storage;
    p.storage.removeItem = (k) => { if (k === "mat.wrappedVault" && p.storage.getItem(k)) log.push("flag"); return removeItem(k); };
    const del = p.caches.delete;
    p.caches.delete = (name) => { log.push(name.startsWith("mat-wl-") ? "files" : name); return del(name); };
    p.vault.log = { push: (x) => { if (x === "clear") log.push("vault"); } };
    const { wipe } = p.keep;
    p.keep.wipe = () => { log.push("keys"); return wipe(); };
    await go(p);
    await settle();
    return log.filter((x, i) => log.indexOf(x) === i);
  };
  const cases = {
    wipe: (p) => p.wrapped.wipe(), "no word": (p) => p.wrapped.loaded(null), "another link": (p) => p.wrapped.forgetKept(),
    "switched off": async (p) => {
      p.w.to = "off";
      p.wrapped.loaded({ ...wordOf(p.w.live), v: "0123456789ab" });
      p.wrapped.start();
      await settle();
    },
  };
  for (const [name, go] of Object.entries(cases)) {
    const p = await lockedPhone({ vault: vaultIDB() });
    assert.equal(p.caches.names.size, 1, name);
    assert.deepEqual([p.storage.getItem("mat.wrappedVault"), p.vault.dbs.size], ["1", 1], name);
    p.shown = false;
    p.did.length = 0;
    p.wrapped.stop();
    p.wrapped.loaded(wordOf(p.w.live));
    await settle();
    assert.deepEqual([p.did, p.caches.names.size, p.storage.getItem("mat.wrappedVault"), p.vault.dbs.size], [[], 1, "1", 1], name);
    const log = await order(p, go);
    assert.deepEqual(log.slice(0, 2), ["flag", "keys"], name);
    assert.deepEqual([...log].sort(), ["files", "flag", "keys", "vault"], name);
    assert.deepEqual([p.storage.getItem("mat.wrappedVault"), p.vault.dbs.size], [null, 0], name);
    assert.ok(p.did.includes("wipe"), name);
    assert.deepEqual([p.caches.names.size, p.keep.on()], [0, false], name);
  }
  // The lock turned off: the next answer says so.
  const p = await lockedPhone();
  await p.w.turn("off");
  const q = await lockedVisit(p);
  assert.deepEqual([p.caches.names.size, q.wrapped.locked(), q.wrapped.complete(), p.storage.getItem("mat.wrappedHost")], [0, false, "yes", null]);
});

test("a look-only link's slip, a phone that is to save data, and the app's own requests on their way: no file is taken", async () => {
  const p = await lockedPhone({ viewer: true, start: false });
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start("list");
  await settle();
  assert.deepEqual([p.wrapped.locked(), p.host.asked.length], [true, 0]);
  p.wrapped.start("video", { alone: true });
  await settle();
  assert.ok(p.taken().every(([id]) => id === p.w.live.pack.video.id));
  assert.ok(p.host.asked.length > 0);
  const q = await lockedPhone({ start: false });
  q.shown = false;
  q.wrapped.loaded(wordOf(q.w.live));
  const head = createHeadStart({ wrapped: q.wrapped, due: () => true, calm: () => true, saving: () => q.saving, later: (fn, ms) => q.timers.push({ at: q.t + ms, fn }) });
  q.saving = true;
  head.loaded();
  await settle();
  assert.equal(q.w.log.length, 0);
  q.saving = false;
  q.busy = true;
  head.loaded();
  await settle();
  await q.pass(1000);
  assert.deepEqual([q.w.asked("wrapped"), q.host.asked.length, q.said().phase], [1, 0, "loading"]);
  q.busy = false;
  await q.pass(1000);
  // The openings, and nothing else.
  assert.deepEqual([q.taken().length, q.taken().every(([, n]) => n < OPEN), q.taken().some(([id]) => "AP".includes(id)), q.said().phase], [3 * OPEN, true, false, "idle"]);
});

test("beside the start's own load: on its page the openings and the cards, from the host alone; no video's rest, and for a file the host has not got no question to the backend but for what fills the page, as ever; opening by itself, the openings only", async () => {
  for (const [quiet, missing] of [[false, false], [false, true], [true, false]]) {
    const p = await lockedPhone({ start: false });
    if (missing) p.host.answer = (name) => (p.names.get(name)[0] === "A" && p.names.get(name)[1] === 0 ? 404 : undefined);
    p.shown = false;
    p.loading = true;
    p.wrapped.loaded(wordOf(p.w.live));
    if (!quiet) p.wrapped.first("page");
    p.wrapped.start("whole", { quiet });
    await p.pass(5 * YIELD_MS);
    const films = p.taken().filter(([id]) => !"AP".includes(id));
    assert.deepEqual([films.length, films.every(([, n]) => n < OPEN), p.said().phase], [3 * OPEN, true, "loading"]);
    assert.deepEqual([p.taken().some(([id]) => "AP".includes(id)), p.wrapped.standing("cards").ready], [!quiet, !quiet && !missing]);
    const wants = p.w.log.flatMap((r) => r.args.want || []).map(([id]) => id);
    const { cover } = p.wrapped.parts();
    assert.deepEqual(wants, missing ? [cover.id] : []);
    p.loading = false;
    await p.pass(YIELD_MS);
    assert.deepEqual([p.wrapped.complete(), p.w.asked("wrappedPieces") > 0], ["yes", missing]);
  }
});

test("the list on its way alone when somebody taps: with the flag of the last answer's lock it is not asked for anew", async () => {
  const p = await lockedPhone({ start: false });
  let go;
  p.w.gate = () => new Promise((r) => (go = () => r(undefined)));
  p.wrapped.loaded(wordOf(p.w.live));
  p.storage.setItem("mat.wrappedHost", "1");
  p.wrapped.start("ahead", { quiet: true });
  await settle();
  p.wrapped.start("whole");
  await settle();
  p.w.gate = null;
  go();
  await settle();
  assert.deepEqual([p.w.asked("wrapped"), p.wrapped.complete()], [1, "yes"]);
  const kept = new Map([["mat.wrappedHost", "1"]]);
  forgetTab({ setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) });
  assert.equal(kept.size, 0);
});

test("another pack goes up locked while this one's files are gone from the host: it is fetched for the new one, from its own files", async () => {
  const p = await lockedPhone({ start: false });
  let go;
  const wait = new Promise((r) => (go = r));
  p.host.answer = (name) => ((p.names.get(name) || [])[1] >= 5 ? wait.then(() => 404) : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  await p.w.publish(FILMS((s) => { s.css.push(".more{color:red}"); }));
  const next = await p.w.lock();
  for (const [name, b] of next.files) p.host.files.set(name, b);
  p.host.answer = null;
  go();
  await settle();
  await p.pass(1000);
  assert.deepEqual([p.said().v, p.wrapped.complete(), p.keep.off(), p.wrapped.locked()], [p.w.live.pack.v, "yes", false, true]);
  assert.deepEqual([...p.caches.names.keys()], ["mat-wl-" + p.w.live.pack.v]);
});

test("nothing of the key leaves memory: not in a stored value, an address or a thrown text", async () => {
  const wrote = [];
  const flags = new Map();
  const p = await lockedPhone({ start: false, vault: vaultIDB(), storage: { getItem: (k) => flags.get(k) ?? null, setItem: (k, v) => { wrote.push(k + "=" + v); flags.set(k, v); }, removeItem: (k) => flags.delete(k) } });
  let n = 0;
  p.host.answer = () => [undefined, 404, undefined, "network", undefined][n++];
  const thrown = [];
  const { error } = console;
  console.error = (...a) => thrown.push(a.join(" "));
  try {
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start();
    await settle();
    await p.pass(1000);
  } finally {
    console.error = error;
  }
  assert.equal(p.wrapped.complete(), "yes");
  const bodies = [...p.caches.names].flatMap(([name, map]) => [Buffer.from(name), ...[...map].flat().map((x) => Buffer.from(x))]);
  let keys = 0;
  for (const [k, v] of p.vault.dbs.get(VAULT_DB)) {
    if (v instanceof CryptoKey) {
      keys++;
      for (const how of ["raw", "jwk"]) await assert.rejects(crypto.subtle.exportKey(how, v));
    } else bodies.push(Buffer.from(k), ...(k === "w" ? [Buffer.from(v.iv), Buffer.from(v.sealed)] : [Buffer.from(String(v))]));
  }
  assert.equal(keys, 3);
  assert.ok(wrote.includes("mat.wrappedVault=1") && wrote.every((x) => x.endsWith("=1")));
  const said = [...wrote, ...p.host.asked, ...thrown, JSON.stringify(p.said()), JSON.stringify(p.host.options)].map((x) => Buffer.from(x));
  for (const key of [p.locked.keys.a, p.locked.keys.p]) for (const form of [key, Buffer.from(key.toString("base64")), Buffer.from(key.toString("hex"))]) {
    for (const x of [...bodies, ...said]) assert.equal(x.includes(form), false);
  }
  assert.ok(bodies.length > 10 && wrote.length);
});

// ---- what the phone keeps opens it before the backend has answered (js/wrappedvault.js) ----

const VAULT = "mat.wrappedVault";
// A first visit with all of it fetched and kept, the extra video too; then lockedVisit(p, ..., { early: true }) is a later start.
async function vaultPhone(opts) {
  const p = await lockedPhone({ vault: vaultIDB(), ...opts });
  p.wrapped.start("extra");
  await until(() => [...p.caches.names.values()].some((x) => x.size === p.locked.files.size), "every file is kept");
  await until(() => p.storage.getItem(VAULT) === "1", "and what opens them");
  p.has = () => [p.storage.getItem(VAULT), p.vault.dbs.size];
  return p;
}
const WITH = ["1", 1];
const GONE = [null, 0];
// The later start: on its page before any load has answered.
async function onPage(p, before) {
  const q = await lockedVisit(p, before, { early: true });
  assert.equal(await q.wrapped.fromVault(), true);
  q.wrapped.start();
  await settle();
  return q;
}
const asksOf = (q, from = 0) => q.calls.slice(from).filter(([action]) => action === "wrapped").map(([, args]) => args);

test("a later visit with the vault: the page and the cards are there with nothing asked; after the load one question, and the same lock changes nothing", async () => {
  const p = await vaultPhone();
  const q = await lockedVisit(p, () => {}, { early: true });
  const host = p.host.asked.length;
  assert.equal(q.wrapped.word(), null);
  assert.equal(await q.wrapped.fromVault(), true);
  assert.deepEqual(q.wrapped.word(), wordOf(p.w.live));
  q.wrapped.start();
  await settle();
  assert.equal(q.wrapped.parts().videos.length, 3);
  for (const what of ["whole", "cards", "video", "c02", "extra"]) assert.equal(q.wrapped.standing(what).ready, true, what);
  assert.deepEqual([q.calls, p.host.asked.length], [[], host]);
  assert.equal(await q.wrapped.fromVault(), false, "once at a start");
  const { css } = await q.wrapped.cards();
  const film = q.wrapped.piece(0);
  q.did.length = 0;
  q.wrapped.loaded(wordOf(p.w.live));
  await settle();
  assert.deepEqual(q.calls, [["wrapped", { v: p.w.live.pack.v, lock: true }]]);
  assert.deepEqual([q.did, p.has()], [[], WITH]);
  assert.ok(q.wrapped.piece(0) === film && (await q.wrapped.cards()).css === css, "the very same");
  // The next loads ask nothing more, nor does closing and opening it.
  q.wrapped.loaded(wordOf(p.w.live));
  q.wrapped.stop();
  q.wrapped.start();
  await settle();
  assert.equal(q.calls.length, 1);
});

test("closed when the load answers: the lock is asked about when it is opened", async () => {
  const p = await vaultPhone();
  const q = await lockedVisit(p, () => {}, { early: true });
  await q.wrapped.fromVault();
  q.wrapped.loaded(wordOf(p.w.live));
  await settle();
  assert.equal(q.calls.length, 0);
  q.wrapped.start();
  await settle();
  assert.deepEqual(asksOf(q), [{ v: p.w.live.pack.v, lock: true }]);
});

// What the backend has changed to since. again: the vault is filled again.
const CHANGES = {
  "new keys": { does: async (p) => { await p.w.turn("off"); p.host.files = (await p.w.lock()).files; }, again: true }, // the old files are gone
  "no lock": { does: (p) => p.w.turn("off"), again: false },
  "another version": { does: async (p) => { await p.w.publish(FILMS((s) => { s.css.push(".more{color:red}"); })); const next = await p.w.lock(); for (const [name, b] of next.files) p.host.files.set(name, b); }, again: true },
};
for (const [name, { does, again }] of Object.entries(CHANGES)) for (const open of [false, true]) {
  test("the answer is not what the phone kept: " + name + (open ? ", with it on the screen: that stays until it is closed" : "") + "; the vault is emptied before the new list is asked for", async () => {
    const p = await vaultPhone();
    await does(p);
    let q = null;
    const at = []; // whether there was a vault at each question for the list
    q = await onPage(p, (x) => {
      x.shown = open;
      x.api = (action, args) => { if (action === "wrapped") at.push([!!args.v, p.storage.getItem(VAULT)]); };
    });
    const old = q.wrapped.piece(0);
    const v = q.said().v;
    q.wrapped.loaded(wordOf(p.w.live));
    if (open) {
      await until(() => p.vault.dbs.size === 0, "the vault is empty");
      await settle();
      assert.equal(p.storage.getItem(VAULT), null);
      assert.ok(q.said().v === v && q.wrapped.piece(0) === old, "what is open stays");
      q.shown = false;
      q.wrapped.stop();
      q.wrapped.start();
    }
    await until(() => q.said().v === p.w.live.pack.v && q.wrapped.complete() === "yes" && q.wrapped.locked() === again, "the new one is here");
    await settle();
    assert.ok(at.filter(([same]) => !same).every(([, flag]) => flag === null), JSON.stringify(at));
    assert.equal(sha(bytesFrom(q, "video", q.said().video.pieces)), p.w.live.pack.video.id);
    if (again) await until(() => p.storage.getItem(VAULT) === "1", "the vault is filled again");
    assert.deepEqual(p.has(), again ? WITH : GONE);
    if (!again) return assert.equal(p.caches.names.size, 0);
    const next = await onPage(p);
    assert.deepEqual([next.said().v, next.calls.length], [p.w.live.pack.v, 0]);
  });
}

test("the load gives no word: all of it goes, what is open stays until it is closed", async () => {
  for (const shown of [false, true]) {
    const p = await vaultPhone();
    const q = await onPage(p, (x) => (x.shown = shown));
    q.wrapped.loaded(null);
    assert.equal(p.storage.getItem(VAULT), null, "at once");
    await settle();
    assert.deepEqual([p.has(), p.caches.names.size, q.wrapped.word(), q.wrapped.complete()], [GONE, 0, null, shown ? "yes" : "no"]);
    q.wrapped.stop();
    q.wrapped.start();
    assert.equal(q.said().v, "");
  }
});

test("what is kept is not used, and goes: over seven days, a clock set back, another person, another link, no flag; the visit is then as any", async () => {
  const DAY = 86400000;
  const cases = {
    "seven days and a bit": (q) => (q.t += 7 * DAY + 1000), "set back two days": (q) => (q.t -= 2 * DAY), "another person": (q) => (q.who = "Tess"),
    "another link": (q) => (q.link = "link made anew for Mika"), "no flag": (q, p) => p.storage.removeItem(VAULT),
  };
  for (const [name, change] of Object.entries(cases)) {
    const p = await vaultPhone();
    const q = await lockedVisit(p, (q) => change(q, p), { early: true });
    const { opens } = p.vault;
    assert.equal(await q.wrapped.fromVault(), false, name);
    await settle();
    assert.deepEqual([p.has(), q.wrapped.word()], [GONE, null], name);
    if (name === "no flag") assert.equal(p.vault.opens, opens + 1, "wiped, never read");
    q.wrapped.loaded(wordOf(p.w.live));
    q.wrapped.start();
    await settle();
    assert.equal(asksOf(q).length, 1, name);
    assert.equal(asksOf(q)[0].v, undefined, name);
  }
  // An hour less than seven days, or a clock an hour back.
  for (const ms of [7 * DAY - 3600000, -3600000]) {
    const p = await vaultPhone();
    const q = await lockedVisit(p, (q) => (q.t += ms), { early: true });
    assert.equal(await q.wrapped.fromVault(), true, String(ms));
  }
});

test("seven days are counted from the last answer that gave the word, not from the fetching", async () => {
  const p = await vaultPhone();
  const q = await lockedVisit(p, (q) => (q.t = 6 * 86400000), { early: true });
  await q.wrapped.fromVault();
  q.wrapped.loaded(wordOf(p.w.live));
  await settle();
  const later = await lockedVisit(p, (q) => (q.t = 12 * 86400000), { early: true });
  assert.equal(await later.wrapped.fromVault(), true);
});

test("the list's answer was slow: the seven days count from when it was asked for, not from when it came", async () => {
  const [HOUR, WEEK] = [3600000, 7 * 86400000];
  const p = await lockedPhone({ vault: vaultIDB(), start: false });
  let go = null;
  const q = await lockedVisit(p, (q) => (q.api = (action) => (action === "wrapped" && !go ? new Promise((r) => (go = r)) : undefined)));
  assert.ok(go, "it is asked at 0");
  q.t = HOUR;
  go();
  await until(() => p.storage.getItem(VAULT) === "1", "it is kept");
  for (const [t, opens] of [[WEEK, true], [WEEK + HOUR / 2, false]]) {
    const later = await lockedVisit(p, (q) => (q.t = t), { early: true });
    assert.equal(await later.wrapped.fromVault(), opens, String(t));
  }
});

test("the lock was confirmed and the section closed; then a load brings another version: the vault is emptied at once", async () => {
  const p = await vaultPhone();
  const q = await onPage(p);
  q.wrapped.loaded(wordOf(p.w.live));
  await settle();
  assert.deepEqual([asksOf(q).length, p.has()], [1, WITH], "confirmed");
  q.wrapped.stop();
  await CHANGES["another version"].does(p);
  q.wrapped.loaded(wordOf(p.w.live));
  assert.equal(p.storage.getItem(VAULT), null);
  await settle();
  assert.deepEqual([asksOf(q).length, p.has()], [1, GONE], "and nothing is asked for");
});

test("where it may not be used nothing is read, and a wipe that was cut short is finished; on a phone that never had it no database is ever made", async () => {
  const p = await vaultPhone();
  const q = await lockedVisit(p, () => {}, { early: true });
  const { opens } = p.vault;
  assert.equal(await q.wrapped.fromVault(false), false);
  assert.deepEqual([p.has(), p.vault.opens], [WITH, opens]);
  p.storage.removeItem(VAULT);
  const r = await lockedVisit(p, () => {}, { early: true });
  assert.equal(await r.wrapped.fromVault(false), false);
  await settle();
  assert.deepEqual(p.has(), GONE);
  const never = phone({ vault: vaultIDB() });
  const idb = vaultIDB();
  const s = phone({ vault: idb });
  assert.equal(await s.wrapped.fromVault(true), false);
  s.wrapped.loaded(null);
  await settle();
  assert.deepEqual([idb.made, idb.dbs.size, s.w.log.length, never.w.log.length], [0, 0, 0, 0]);
});

test("the load answers while the vault is being read, or its files looked at: it is not used, and what a newer answer wrote is left alone", async () => {
  // Then what it had begun with the files may fail, too: they are the answer's by now.
  for (const word of [true, false]) for (const when of ["read", "use", "use, which fails"]) {
    const p = await vaultPhone();
    let q = null;
    let hold = null;
    q = await lockedVisit(p, (q) => {
      if (when === "read") return;
      const { use } = q.keep;
      q.keep.use = async (...a) => { const did = await use(...a); if (a[3]) await new Promise((r) => (hold = r)); return when === "use" ? did : !a[3] && did; };
    }, { early: true });
    const had = q.wrapped.fromVault();
    if (when !== "read") await until(() => hold, "it is at the files");
    q.wrapped.loaded(word ? wordOf(p.w.live) : null);
    if (hold) hold();
    assert.equal(await had, false, when);
    await settle();
    assert.deepEqual([p.has(), !!q.wrapped.word()], [word ? WITH : GONE, word], when);
    if (!word) assert.equal(q.keep.on(), false);
  }
});

test("another tab takes the flag while the vault is being read, or its files looked at: nothing is shown, and what that tab writes is not deleted", async () => {
  // The other tab may be on another link by then: what is read is not this one's, and still not this tab's to delete.
  for (const when of ["read", "read, another link's", "use"]) {
    const p = await vaultPhone();
    const q = await lockedVisit(p, (q) => {
      if (when.includes("another")) q.link = "link of Aron";
      const { use } = q.keep;
      q.keep.use = async (...a) => { const did = await use(...a); p.storage.removeItem(VAULT); return when === "use" ? did : false; };
    }, { early: true });
    const had = q.wrapped.fromVault();
    if (when !== "use") p.storage.removeItem(VAULT);
    assert.equal(await had, false, when);
    await settle();
    assert.deepEqual([q.wrapped.word(), q.keep.on(), p.vault.dbs.size], [null, false, 1], when);
  }
});

test("the question about the lock fails: nothing changes, nothing is said, and the next load asks again; refused as unknown, it is over and all goes", async () => {
  for (const code of ["network", "busy", "server"]) {
    const p = await vaultPhone();
    const q = await onPage(p, (q) => (q.api = () => code));
    const whys = new Set();
    q.wrapped.subscribe((s) => whys.add(s.phase + s.why));
    q.wrapped.loaded(wordOf(p.w.live));
    await settle();
    assert.deepEqual([[...whys], q.calls.length, p.has(), q.wrapped.complete()], [["idle"], 1, WITH, "yes"], code);
    q.api = null;
    q.wrapped.loaded(wordOf(p.w.live));
    await settle();
    q.wrapped.loaded(wordOf(p.w.live));
    await settle();
    assert.equal(q.calls.length, 2, code);
  }
  const p = await vaultPhone();
  const q = await onPage(p, (q) => (q.api = () => "bad_input"));
  q.wrapped.loaded(wordOf(p.w.live));
  await settle();
  assert.deepEqual([q.said().over, p.has(), p.caches.names.size], [true, GONE, 0]);
});

test("closed and opened again while the question about the lock is out: its answer counts for the opening that is on now", async () => {
  for (const [name, change] of [["new keys", CHANGES["new keys"].does], ["switched off", null]]) {
    const p = await vaultPhone();
    if (change) await change(p);
    let go = null;
    const q = await onPage(p, (q) => (q.api = (action, args) => (args.v && !go ? new Promise((r) => (go = () => r(change ? undefined : "bad_input"))) : undefined)));
    q.shown = false;
    q.wrapped.loaded(wordOf(p.w.live));
    await until(() => go, "it is asked");
    q.wrapped.stop();
    q.wrapped.start();
    await settle();
    go();
    if (!change) {
      await settle();
      assert.deepEqual([q.said().over, p.has()], [true, GONE], name);
      continue;
    }
    await until(() => p.storage.getItem(VAULT) === "1" && asksOf(q).length === 2 && q.wrapped.complete() === "yes", name);
    const next = await onPage(p);
    next.wrapped.loaded(wordOf(p.w.live));
    await settle();
    assert.deepEqual([asksOf(next).length, p.has()], [1, WITH], "it has the new keys");
  }
});

// A list asked for under one link, whose answer comes after another link has taken the phone.
test("an answer that was on its way when another link took the phone is never kept as that link's: the same person's new link, and two look-only links", async () => {
  for (const viewer of [false, true]) for (const told of [true, false]) {
    const p = await lockedPhone({ vault: vaultIDB(), start: false, viewer });
    if (viewer) p.who = "look-only"; // as the app names every such link
    p.link = "first link";
    let go;
    p.w.gate = ({ action }) => (action === "wrapped" ? new Promise((r) => (go = () => r(undefined))) : undefined);
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start();
    await settle();
    p.link = "second link";
    if (told) {
      p.wrapped.forgetKept(); // pasted; not told: from another tab
      assert.equal(p.said().phase, "idle", "what was under way has ended");
    }
    go();
    await settle();
    assert.deepEqual([p.storage.getItem(VAULT), p.vault.dbs.size], GONE, "viewer " + viewer + ", told " + told);
    // Under its own link the next list is kept.
    p.w.gate = null;
    p.wrapped.stop();
    if (told) p.wrapped.loaded(wordOf(p.w.live));
    else p.wrapped.forgetKept(), p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.start();
    await until(() => p.storage.getItem(VAULT) === "1", "kept as the second link's");
  }
});

test("the link is replaced while the vault is being written: no flag is set for it", async () => {
  const p = await lockedPhone({ vault: vaultIDB(), start: false });
  p.link = "first link";
  p.vault.hang = { put: true };
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await until(() => p.vault.log.includes("clear"), "it is being written");
  p.link = "second link";
  p.vault.hang = {};
  p.vault.letGo();
  await settle();
  assert.deepEqual([p.storage.getItem(VAULT), p.vault.dbs.size], GONE);
});

test("the backend refuses the key: what opens it goes at the first refusal, and an answer to what was asked before that is not kept", async () => {
  // Said by the store's own requests.
  const p = await vaultPhone();
  const q = await onPage(p);
  q.wrapped.keyRefused();
  assert.equal(p.storage.getItem(VAULT), null, "at once");
  await settle();
  assert.deepEqual(p.has(), GONE);
  assert.equal(await (await lockedVisit(p, () => {}, { early: true })).wrapped.fromVault(), false);
  // By the question about the lock, and by a request of its own.
  const p2 = await vaultPhone();
  const q2 = await onPage(p2, (q) => (q.api = () => "bad_key"));
  q2.wrapped.loaded(wordOf(p2.w.live));
  await settle();
  assert.deepEqual([q2.calls.length, p2.has()], [1, GONE]);
  const p3 = await vaultPhone();
  const q3 = await lockedVisit(p3, (q) => (q.api = () => "bad_key"), { early: true });
  q3.wrapped.loaded(wordOf(p3.w.live));
  q3.wrapped.start();
  await settle();
  assert.deepEqual(p3.has(), GONE);
  // The list was on its way.
  const p4 = await lockedPhone({ vault: vaultIDB(), start: false });
  let go;
  p4.w.gate = () => new Promise((r) => (go = () => r(undefined)));
  p4.wrapped.loaded(wordOf(p4.w.live));
  p4.wrapped.start();
  await settle();
  p4.wrapped.keyRefused();
  p4.w.gate = null;
  go();
  await settle();
  assert.deepEqual([p4.storage.getItem(VAULT), p4.vault.dbs.size, p4.wrapped.complete()], [null, 0, "yes"]);
});

test("a list that came before any load is kept too; a wipe while it is written leaves nothing", async () => {
  const p = await lockedPhone({ vault: vaultIDB(), start: false });
  p.wrapped.soon("");
  await until(() => p.storage.getItem(VAULT) === "1", "kept");
  const r = await lockedPhone({ vault: vaultIDB(), start: false });
  r.vault.hang = { put: true };
  r.wrapped.loaded(wordOf(r.w.live));
  r.wrapped.start();
  await until(() => r.vault.log.includes("clear"), "it is being written");
  r.vault.hang = {};
  const gone = r.wrapped.wipe();
  r.vault.letGo();
  await gone;
  await settle();
  assert.deepEqual([r.storage.getItem(VAULT), r.vault.dbs.size, r.caches.names.size], [null, 0, 0]);
});

// The plan's limits, from the app's first question to "the video may begin". The page is on the screen from the start,
// and beside it the start's own load is on its way for 6 s.
test("on a clock of its own, with its files on their host: it may begin seconds sooner than from the Sheets, never stands still, and a later visit waits for the key alone", async () => {
  const code = await codeOf(fileURLToPath(new URL("..", import.meta.url)));
  const made = makePack(code.P);
  const go = (times, opts = {}) => run(code, made, TIMES[times], { lock: true, load: 6, tap: 0, ...opts });
  const wait = (r, what, tap) => Math.max(0, Math.round((r.can[0][what] - tap) * 10) / 10);
  const films = ["video", "c10", "c21", "extra"];
  const say = (...x) => JSON.stringify(x);

  const good = await go("even");
  assert.ok(good.play[0] <= 3.5 && good.openings[0] <= 6 && good.all[0] <= 25, say("first visit", good));
  assert.deepEqual([good.pieces, good.twice, good.late], [0, 0, 0]);
  assert.ok(wait(good, "video", 3) <= 0.6 && films.every((what) => wait(good, what, 10) === 0), say("a tap", good.can));

  const weak = await go("weak line", { watch: true });
  assert.ok(weak.play[0] <= 5 && weak.stood === 0 && weak.pieces === 0, say("first visit, 4 Mbit/s", weak));
  assert.ok(wait(weak, "video", 3) <= 2 && wait(weak, "video", 10) === 0, say("a tap", weak.can));

  const again = await go("even", { kept: "all" });
  assert.ok(again.play[0] <= 3 && again.host === 0 && again.pieces === 0, say("later visit", again));
  assert.ok(films.every((what) => again.can[0][what] <= 3 && wait(again, what, 3) <= 0.1 && wait(again, what, 10) === 0), say("a tap", again.can));
  const uneven = await go("uneven", { kept: "all", full: true });
  assert.ok(uneven.play[0] <= 4.6 && uneven.host === 0, say("later visit, a slow start of the backend", uneven));

  const down = await go("even", { host: "down", watch: true });
  assert.ok(down.play[0] <= 9 && down.all[0] <= 35 && down.stood === 0 && down.host <= 10, say("the host down", down));
});

test("on a clock of its own, the host takes the questions and never answers: the first video begins from the Sheets within 8 s of when it would have without a host, and the host is left alone after three files at most", async () => {
  const code = await codeOf(fileURLToPath(new URL("..", import.meta.url)));
  const made = makePack(code.P);
  for (const times of ["even", "weak line"]) {
    const [without, silent] = [await run(code, made, TIMES[times], { load: 6, tap: 0, watch: true }), await run(code, made, TIMES[times], { lock: true, host: "silent", load: 6, tap: 0, watch: true })];
    assert.ok(silent.play[0] <= without.play[0] + 8 && silent.stood === 0 && silent.host <= 3, JSON.stringify([times, without.play, silent]));
  }
});

// A file is 270,000 bytes: 2.2 s at 1 Mbit/s, and one asked for beside others begins behind them.
test("on a clock of its own, a slow line that works, its first byte after 0.2 s or 1.5 s, and a good one whose first byte takes 4.5 s: every file comes from the host, none from the Sheets", async () => {
  const code = await codeOf(fileURLToPath(new URL("..", import.meta.url)));
  const made = makePack(code.P);
  // 4.5 s on a good line only: at 1 Mbit/s, behind the start's own load, that is more than 5 s of nothing.
  for (const [line, ttfb] of [[1, TIMES.even.host.ttfb], [1, [1.5]], [4, TIMES.even.host.ttfb], [4, [1.5]], [25, [4.5]]]) {
    const r = await run(code, made, { ...TIMES.even, line, host: { ...TIMES.even.host, ttfb } }, { lock: true, load: 6, tap: 0, watch: true });
    assert.ok(r.pieces === 0 && r.twice === 0 && r.host === 120, JSON.stringify([line, ttfb, r]));
  }
});

test("on a clock of its own: from 4 Mbit/s up the start's own load comes as soon with the host's files on their way as without; a line that turns weak, or a host that is down on a weak one, leaves nobody standing", async () => {
  const code = await codeOf(fileURLToPath(new URL("..", import.meta.url)));
  const made = makePack(code.P);
  for (const times of ["even", "uneven"]) for (const load of [6, 10]) {
    const r = await run(code, made, TIMES[times], { lock: true, load, tap: 0 });
    assert.ok(r.loaded[0] <= load + 0.2, JSON.stringify([times, load, r]));
  }
  // On a weak line one file more takes half a second: there the same as with the Sheets, to a tenth.
  for (const load of [6, 10]) {
    const [host, sheets] = [await run(code, made, TIMES["weak line"], { lock: true, load, tap: 0 }), await run(code, made, TIMES["weak line"], { load, tap: 0 })];
    assert.ok(host.loaded[0] <= sheets.loaded[0] + 0.1, JSON.stringify([load, host.loaded, sheets.loaded]));
  }
  for (const opts of [{ times: "line that turns weak" }, { times: "weak line", host: "down" }, { times: "weak line", kept: "openings" }]) {
    const r = await run(code, made, TIMES[opts.times], { lock: true, load: 6, tap: 0, watch: true, ...opts });
    assert.equal(r.stood, 0, JSON.stringify([opts, r]));
  }
  // Only the openings kept: they say nothing of the line, so it begins once a file has. At once on a good one.
  for (const [line, kept] of [[25, 0], [2, 0], [1, 4]]) {
    const r = await run(code, made, { ...TIMES.even, line }, { lock: true, load: 6, tap: 0, watch: true, kept: "openings" });
    assert.ok(r.stood <= kept && (line < 25 || r.play[0] <= 3.5), JSON.stringify([line, r]));
  }
  // Three at once, and nobody's host: the Sheets give all of them what they give today.
  const three = await run(code, made, TIMES.even, { lock: true, host: "down", phones: 3 });
  assert.ok(three.stood === 0 && three.minute <= 30 && Math.max(...three.all) <= 90, JSON.stringify(three));
});

// ---- music: a face of the family wr-music ----

const { withMusic, musicLast, both } = require("./fixtures/wrapped/play.cjs");
const SONG = (...more) => load({ change: both(withClip({ pad: 3000000, viewer: true }), withMusic(), ...more) });
const noFace = (src) => { src.css = src.css.filter((line) => !line.includes("wr-music")); };
const songIn = (p) => p.w.live.pack.fonts.find((f) => f.family === "wr-music").id;
const asksFor = (id) => ({ args }) => (args.want || []).some(([x]) => x === id);
async function loadedPhone(opts, before = () => {}) {
  const p = phone(opts);
  p.whys = new Set();
  p.wrapped.subscribe((s) => p.whys.add(s.why));
  p.wrapped.loaded(wordOf(p.w.live));
  before(p);
  p.wrapped.start();
  await settle();
  return p;
}
const sheets = { whole: false, plain: false };

test("music: it is handed out as bytes and is no font; a pack without says so, and of two only the first is looked at", async () => {
  const p = await loadedPhone({ fixture: SONG(), ...sheets });
  const { pack, assets } = p.w.live;
  assert.equal(p.said().music, "here");
  assert.equal(sha(Buffer.from(p.wrapped.music())), songIn(p));
  assert.deepEqual((await p.wrapped.cards()).fonts.map((f) => f.family), ["Fixture Dot"]);
  assert.equal(pack.fonts.length, 2);
  assert.equal(assets[songIn(p)].length, 6113);
  const without = await loadedPhone(sheets);
  assert.deepEqual([without.said().music, without.wrapped.music()], ["none", null]);
  // The tool refuses a second face of that name, so this pack is made past it: a phone has to hold all the same.
  const two = load({ change: both(withClip({ pad: 3000000, viewer: true }), withMusic()), after: (made, set) => {
    const more = { family: "wr-music", weight: "normal", stretch: "normal", style: "normal" };
    set(more, readFileSync(require.resolve("./fixtures/wrapped/clip.mp4")));
    made.fonts.push(more);
  } });
  const q = await loadedPhone({ fixture: two, ...sheets });
  const [, first, second] = two.pack.fonts;
  assert.equal(sha(Buffer.from(q.wrapped.music())), first.id);
  assert.deepEqual([q.w.log.filter(asksFor(second.id)).length, (await q.wrapped.cards()).fonts.length, q.said().phase], [0, 1, "idle"]);
});

test("music: up to the cards the same requests in the same order as without it, then one of its own", async () => {
  for (const [first, viewer, plain] of [["video", false, false], ["cards", false, false], ["page", false, false], ["video", true, false], ["video", false, true], ["cards", false, true]]) {
    const name = [first, viewer, plain].join();
    const wants = async (fixture) => {
      const p = phone({ fixture, whole: false, plain, viewer });
      p.wrapped.loaded(wordOf(p.w.live));
      p.wrapped.first(first);
      const videos = [p.w.live.pack.video.id, p.w.live.pack.cards.find((c) => c.clip).clip.id];
      if (first === "cards" && plain) p.w.gate = (r) => (videos.some((id) => asksFor(id)(r)) ? until(() => p.said().cards.ready, "the cards") : undefined); // looked at sooner than a video comes
      p.wrapped.start();
      await until(() => p.said().phase === "idle" && p.said().video.ready, "all of it"); // the gate looks by the clock, so no number of turns will do
      await settle();
      const say = new Map([[p.w.live.pack.css.id, "css"]]); // its numbers are in both, its face in neither
      return { p, wants: p.wants().map((want) => want.map(([id, n]) => (say.get(id) || id) + ":" + n).join()) };
    };
    const long = (src) => { if (first === "cards" && plain) src.video.pad = 12000000; }; // more than is asked for at once
    const had = await wants(SONG(long, noFace));
    const has = await wants(SONG(long));
    const song = songIn(has.p) + ":0";
    assert.deepEqual(has.wants.filter((x) => x.includes(song)), [song], name + ": once, by itself");
    assert.deepEqual(has.wants.filter((x) => x !== song), had.wants, name);
    const { cards } = has.p.w.live.pack;
    const at = (id) => has.wants.findLastIndex((x) => x.includes(id));
    assert.ok(at(song) > Math.max(...cards.filter((c) => !viewer || c.viewer).flatMap((c) => [c.tree, ...c.pics]).map((a) => at(a.id))), name + ": after the cards");
    if (first === "cards" && plain) assert.ok(at(song) < has.wants.length - 1, name + ": and before the last of the videos");
  }
});

test("music: it is not asked for while anything of the cards is still to come", async () => {
  let go;
  const more = new Promise((r) => (go = r));
  const p = await loadedPhone({ fixture: SONG(), ...sheets }, (p) => {
    const last = p.w.live.pack.cards.at(-1).pics.at(-1).id;
    p.w.gate = (r) => (asksFor(last)(r) ? more.then(() => undefined) : undefined);
  });
  assert.deepEqual([p.said().cards.ready, p.said().music, p.w.log.filter(asksFor(songIn(p))).length], [false, "wait", 0]);
  go();
  await settle();
  assert.deepEqual([p.said().cards.ready, p.said().music, p.w.log.filter(asksFor(songIn(p))).length], [true, "here", 1]);
});

test("music that never comes, is refused or is not what it should be: nothing waits, nothing is said, and in this opening it is left alone", async () => {
  const kinds = {
    held: (p) => { p.w.gate = (r) => (asksFor(songIn(p))(r) ? new Promise(() => {}) : undefined); },
    refused: (p) => { p.w.gate = (r) => (asksFor(songIn(p))(r) ? "server" : undefined); },
    "no answer": (p) => { p.w.gate = (r) => (asksFor(songIn(p))(r) ? "network" : undefined); },
    busy: (p) => { p.w.gate = (r) => (asksFor(songIn(p))(r) ? "busy" : undefined); },
    wrong: (p) => { p.w.answered = (action, data) => { if (data.parts) data.parts = data.parts.map(([id, n, b64]) => [id, n, id === songIn(p) ? "A".repeat(b64.length) : b64]); return data; }; },
  };
  for (const [kind, before] of Object.entries(kinds)) {
    const p = await loadedPhone({ fixture: SONG(), ...sheets }, before);
    assert.deepEqual([p.said().cards.ready, p.wrapped.complete(), p.wrapped.standing("cards").ready, p.wrapped.standing("whole").ready], [true, "yes", true, true], kind);
    for (let i = 0; i < 60; i++) await p.pass(kind === "busy" ? BUSY_MAX_MS / 40 : 10000);
    const n = p.w.log.filter(asksFor(songIn(p))).length;
    assert.ok(n >= 1 && (kind === "busy" || n <= RETRIES.length + 1), kind + ": asked " + n + " times");
    assert.deepEqual([p.said().music, p.said().phase, [...p.whys], p.said().over, p.wrapped.music()], kind === "held" ? ["wait", "loading", [""], false, null] : ["gone", "idle", [""], false, null], kind);
    p.wrapped.retry();
    await settle();
    assert.equal(p.w.log.filter(asksFor(songIn(p))).length, n, kind + ": Try again is not for it");
    assert.equal((await p.wrapped.cards()).cards.length, 5, kind);
  }
});

test("music that gets no answer does not slow the rest: as many requests for the cards' videos at once as before", async () => {
  const most = async (gate) => {
    const p = phone({ fixture: SONG(), ...sheets });
    p.w.gate = gate(p);
    p.wrapped.loaded(wordOf(p.w.live));
    p.wrapped.first("cards");
    p.wrapped.start();
    await settle();
    return [p.wrapped.complete(), p.w.log.filter((r) => !asksFor(songIn(p))(r)).length];
  };
  assert.deepEqual(await most((p) => (r) => (asksFor(songIn(p))(r) ? "network" : undefined)), await most(() => null));
});

test("music, with a lock: from the host, after the cards, with no question to the backend", async () => {
  const p = await lockedPhone({ fixture: SONG() });
  assert.deepEqual([p.said().music, p.w.asked("wrappedPieces"), p.said().phase], ["here", 0, "idle"]);
  assert.equal(sha(Buffer.from(p.wrapped.music())), songIn(p));
});

test("music, with a lock: a file only it needs that does not come, from the host or the backend, is as quiet", async () => {
  const fixture = load({ change: withMusic(), after: musicLast });
  const p = await lockedPhone({ fixture, start: false });
  const song = songIn(p);
  const { pack } = p.w.live;
  const cut = pack.piece / 4;
  const { streams, at } = LIB.layout(P.wrappedFor(pack, "owner", "", null), new Set(P.wrappedHidden(pack)), cut);
  const last = streams.get("A").chunks - 1;
  assert.ok(at.get(song).from < last * cut && at.get(song).from + 180000 === streams.get("A").bytes);
  p.only = [...p.names].filter(([, [name, n]]) => name === "A" && n === last).map(([file]) => file);
  p.host.answer = (name) => (p.only.includes(name) ? 404 : undefined);
  p.w.gate = (r) => (asksFor(song)(r) ? "server" : undefined);
  const whys = new Set();
  p.wrapped.subscribe((s) => whys.add(s.why));
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  assert.deepEqual([p.said().cards.ready, p.wrapped.complete()], [true, "yes"]);
  for (let i = 0; i < 8; i++) await p.pass(10000);
  assert.deepEqual([p.said().music, p.said().phase, [...whys], p.keep.off()], ["gone", "idle", [""], false]);
  assert.ok(p.wants().flat().every(([id]) => id === song), "and nothing else was asked of the backend");
});
