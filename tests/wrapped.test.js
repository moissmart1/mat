// The optional section's logic (js/wrapped.js), no page: when it opens by
// itself, what is asked for in which order, and what each kind of trouble does.
// The backend is the real one in memory (tests/fixtures/wrapped/); the clock is a fake one.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fakePhotoIDB } from "./photo-idb.mjs";
import { AT_ONCE, BUSY_MAX_MS, BUSY_WAIT_MS, PIECE_TIMEOUT_MS, RETRIES, SEEN_KEY, STEADY, createWrapped, handheld, partsOf, planRequests, takeoverDue, toBegin, videoType, wordFrom } from "../js/wrapped.js";

const require = createRequire(import.meta.url);
const { desk, load, sha, withClip } = require("./fixtures/wrapped/fixture.cjs");
const { makeBackend, ownKey } = require("./e2e/helpers.cjs");
const SEED = require("./fixtures/seed.json");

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
// 60 turns in a row with nothing being hashed.
const settle = async () => {
  for (let i = 0; i < 60; i = hashing ? 0 : i + 1) await new Promise((r) => setImmediate(r));
};

// One phone: its storage, a clock moved by hand, and the backend. whole: its browser cannot play the video while it
// arrives, so it waits for all of it, checked.
function phone({ fixture = load(), indexedDB = fakePhotoIDB(), who = "Mika", digest = hashOf, storage, whole = true } = {}) {
  const be = makeBackend({ ...SEED, wrapped: {} });
  const w = desk(be, fixture, { to: "all" });
  const p = { w, indexedDB, who, online: true, t: 0, timers: [], waits: [], options: [], most: 0 };
  const store = new Map();
  p.storage = storage || { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) };
  let out = 0;
  const api = async (action, args, opts) => {
    p.options.push(opts);
    p.most = Math.max(p.most, ++out);
    try {
      const env = await be.handle({ key: ownKey(be, p.who), action, args });
      if (!env.ok) throw Object.assign(new Error("refused"), { code: env.error });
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
  p.wrapped = createWrapped({ api, storage: p.storage, online: () => p.online, now: () => p.t, later, who: () => p.who, digest, indexedDB });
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
  const p = phone({ whole: false });
  const waiting = [];
  p.w.gate = ({ action }) => (action === "wrappedPieces" ? new Promise((r) => waiting.push(() => r(undefined))) : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  const { bytes } = p.w.live.pack.video;
  assert.deepEqual(p.said().video, { id: p.w.live.pack.video.id, got: 0, total: bytes, ready: false, have: 0, pieces: 4 });
  // The second piece first, after 4 s: 101 kB a second, so the rest needs more than the video's 4 s.
  await p.pass(4000);
  waiting[1]();
  await settle();
  assert.deepEqual(p.said().video, { id: p.w.live.pack.video.id, got: 0, total: bytes, ready: false, have: 0, pieces: 4 });
  waiting[0]();
  await settle();
  const s = p.said().video;
  assert.deepEqual([s.got, s.have, s.ready], [810000, 2, false], "810 kB in 4 s: 648 kB would come while it plays");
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

test("it fetches everything: the video first, then the look, then the pictures, two requests at most on their way", async () => {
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
  const p = phone();
  let open;
  const gate = new Promise((r) => (open = r));
  p.w.gate = ({ n }) => (n > 2 ? gate : undefined);
  p.wrapped.loaded(wordOf(p.w.live));
  p.wrapped.start();
  await settle();
  const before = p.wants().length;
  p.wrapped.first("cards");
  p.w.gate = null;
  open();
  await settle();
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

test("nothing is kept on the phone: a database an earlier try left is deleted once a visit, none is opened, no storage is asked for", async () => {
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
  for (const word of ["persist(", "caches", "sessionStorage", ".open("]) assert.equal(src.includes(word), false, word);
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
