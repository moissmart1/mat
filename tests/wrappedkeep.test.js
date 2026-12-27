/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The optional section's locked files on the phone (js/wrappedkeep.js): fetched once, kept locked, opened in memory.
// Real locked files of a made-up pack; the browser's cache and its network are stand-ins (tests/wrapped-host.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as LIB from "../js/wrappedlock.js";
import { AGAIN_MS, FAULTS, FILE_MS, KEEP_FREE, KEEP_MAX, KEPT, SILENT_MS, createKeep } from "../js/wrappedkeep.js";
import { drawKeys, sealPack } from "../scripts/wrapped-locked-lib.mjs";
import { standCaches, standHost } from "./wrapped-host.mjs";

const require = createRequire(import.meta.url);
const P = require("../backend/Pure.js");
const { load, withClip, withExtra } = require("./fixtures/wrapped/fixture.cjs");
const BASE = "/paper-boat/";
// Some turns, for what must not happen. Never for what has to: unlocking a file is done off the main thread, and on a slow
// machine takes longer than any number of them (GitHub, 2026-12-26). That is waited for itself, with until.
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
async function until(check, what) {
  for (const end = Date.now() + 10000; !check(); ) {
    if (Date.now() > end) throw new Error("not within 10 s: " + what);
    await new Promise((r) => setTimeout(r, 2));
  }
}

const KEYS = drawKeys();
const FIXTURE = load({ change: (s) => { withClip({ pad: 3000 })(s); withExtra({ pad: 3000 })(s); } });
// Smaller than the tool would cut it, so that the pictures and styles, joined, are several files too, and some lie across two.
FIXTURE.pack.piece = 8000;
const LOCKED = await sealPack({ ...FIXTURE, keys: KEYS });
const lockOf = (keys = KEYS, more = {}) => ({ cut: LOCKED.cut, base: BASE, a: keys.a.toString("base64"), p: keys.p.toString("base64"), hid: LOCKED.hid, ...more });
const listOf = (view = "owner", pack = FIXTURE.pack) => P.wrappedFor(pack, view, "", null);

function phone({ files = LOCKED.files, caches = standCaches(), storage = null, standalone = false, base = BASE, ...more } = {}) {
  const host = standHost({ files, base });
  const p = { host, caches, online: true, waits: [] };
  // Waits of a second pass at once; the limits (3 and 20 s) never run out, unless told to.
  p.keep = createKeep({
    caches, fetch: host.fetch, origin: host.origin, storage, online: () => p.online, standalone: () => standalone,
    later: (fn, ms) => {
      p.waits.push(ms);
      return setTimeout(fn, ms === AGAIN_MS ? 0 : ms).unref();
    },
    ...more,
  });
  p.use = (v = FIXTURE.pack.v, lock = LIB.lockFrom(lockOf(), FIXTURE.pack.piece), list = listOf()) => p.keep.use(v, lock, list);
  p.isKept = (...some) => until(() => some.every((n) => p.keep.kept(FIXTURE.pack.video.id, n)), "kept: " + some);
  p.hasStored = (n) => until(() => p.stored().length === n, n + " files are stored");
  p.stored = () => [...caches.names].flatMap(([name, map]) => [...map].map(([url, body]) => [name, url, body]));
  return p;
}
const partsOf = (bytes) => Math.ceil(bytes / LOCKED.cut);
async function whole(keep, { id, bytes }) {
  const got = [];
  for (let n = 0; n < partsOf(bytes); n++) got.push(await keep.take(id, n));
  assert.ok(got.every((x) => x.ok), "all of it came");
  return { bytes: Buffer.concat(got.map((x) => Buffer.from(x.bytes))), net: got.reduce((n, x) => n + x.net, 0) };
}

test("fetched once, opened and kept: the second time, and the next visit, ask the network for nothing", async () => {
  const p = phone();
  const { video } = FIXTURE.pack;
  assert.equal(await p.use(), true);
  assert.deepEqual([p.keep.on(), p.keep.kept(video.id, 0)], [true, false]);
  const first = await p.keep.take(video.id, 0);
  assert.deepEqual(Buffer.from(first.bytes), FIXTURE.assets[video.id].subarray(0, LOCKED.cut));
  assert.equal(first.net, LOCKED.cut + LIB.TAG);
  await p.isKept(0);
  assert.deepEqual([(await p.keep.take(video.id, 0)).net, p.host.asked.length], [0, 1]);
  assert.deepEqual(p.host.options[0].credentials + p.host.options[0].cache + p.host.options[0].referrerPolicy + p.host.options[0].redirect, "omitno-storeno-referrererror");
  const next = phone({ caches: p.caches });
  await next.use();
  assert.equal(next.keep.kept(video.id, 0), true);
  assert.deepEqual(Buffer.from((await next.keep.take(video.id, 0)).bytes), FIXTURE.assets[video.id].subarray(0, LOCKED.cut));
  assert.equal(next.host.asked.length, 0);
});

test("every asset comes whole, those that lie across two files too; a file many ask for at once is fetched once; what is kept is the locked bytes", async () => {
  const p = phone();
  await p.use();
  const { at } = LIB.layout(listOf(), new Set(LOCKED.hid), LOCKED.cut);
  const across = [...at.values()].filter((x) => Math.floor(x.from / LOCKED.cut) !== Math.floor((x.from + Math.min(x.bytes, LOCKED.cut) - 1) / LOCKED.cut));
  assert.ok(across.length > 0, "the case has one that lies across two");
  const all = P.wrappedAssets(FIXTURE.pack);
  const got = await Promise.all(all.map((a) => whole(p.keep, a)));
  all.forEach((a, i) => assert.ok(got[i].bytes.equals(FIXTURE.assets[a.id]), a.id));
  assert.deepEqual([p.host.asked.length, new Set(p.host.asked).size], [LOCKED.files.size, LOCKED.files.size]);
  assert.equal(got.reduce((n, x) => n + x.net, 0), [...LOCKED.files.values()].reduce((n, b) => n + b.length, 0), "each byte that came over the line is counted once");
  await p.hasStored(LOCKED.files.size);
  const kept = p.stored();
  for (const [name, url, body] of kept) {
    assert.equal(name, KEPT + FIXTURE.pack.v);
    assert.ok(body.equals(LOCKED.files.get(url.slice(-32))));
    for (const bytes of Object.values(FIXTURE.assets)) for (let i = 0; i + 32 <= bytes.length; i += 997) assert.equal(body.includes(bytes.subarray(i, i + 32)), false);
  }
});

test("a kept file that will not open is deleted and fetched again; wrong from the host as well, and it has failed", async () => {
  const p = phone();
  const { id } = FIXTURE.pack.video;
  await p.use();
  await p.keep.take(id, 0);
  await p.isKept(0);
  const [[, url, body]] = p.stored();
  const map = p.caches.names.get(KEPT + FIXTURE.pack.v);
  const bent = Buffer.from(body);
  bent[5] ^= 1;
  map.set(url, bent);
  assert.equal((await p.keep.take(id, 0)).ok, true);
  assert.equal(p.host.asked.length, 2);
  await p.isKept(0);
  assert.ok(map.get(url).equals(body));
  map.set(url, bent);
  p.host.answer = () => bent;
  assert.deepEqual(await p.keep.take(id, 0), { ok: false, why: "failed" });
  assert.deepEqual([p.host.asked.length, map.has(url), p.keep.kept(id, 0)], [3, false, false]);
});

test("what counts as a failure, and what is asked once more; after three the host is left alone", async () => {
  const { id, bytes } = FIXTURE.pack.video;
  assert.ok(partsOf(bytes) > 5);
  const p = phone();
  await p.use();
  const asks = async (n) => {
    const before = p.host.asked.length;
    const got = await p.keep.take(id, n);
    return [got.ok || got.why, p.host.asked.length - before];
  };
  p.host.answer = (name, times) => (times === 1 ? 500 : undefined);
  assert.deepEqual(await asks(0), [true, 2], "a bad moment");
  p.host.answer = (name, times) => (times === 1 ? "network" : undefined);
  assert.deepEqual(await asks(1), [true, 2], "no answer");
  assert.equal(p.keep.off(), false);
  p.host.answer = () => 404;
  assert.deepEqual(await asks(2), ["failed", 1]);
  assert.deepEqual(await asks(2), ["failed", 0], "not asked for again, nor counted again");
  p.host.answer = (name) => LOCKED.files.get(name).subarray(1);
  assert.deepEqual(await asks(3), ["failed", 1], "of another length");
  assert.equal(p.keep.off(), false);
  p.host.answer = () => 429;
  assert.deepEqual(await asks(4), ["failed", 2]);
  assert.equal(p.keep.off(), true, FAULTS + " of them");
  p.host.answer = null;
  await p.isKept(0, 1);
  assert.deepEqual(await asks(5), ["failed", 0]);
  assert.deepEqual([await asks(0), p.keep.kept(id, 0)], [[true, 0], true], "what is kept is there all the same");
  // Kept and no longer good: gone, and the host is not asked for it.
  const map = p.caches.names.get(KEPT + FIXTURE.pack.v);
  for (const url of map.keys()) map.set(url, Buffer.alloc(9));
  assert.deepEqual([await asks(0), p.keep.kept(id, 0)], [["failed", 0], false]);
  // The clean-up is as ever.
  await p.keep.wipe();
  assert.deepEqual([[...p.caches.names.keys()], p.keep.kept(id, 1), await asks(1)], [[], false, ["failed", 0]]);
});

test("with no signal: it says so and counts nothing; what is kept is there all the same", async () => {
  const { id } = FIXTURE.pack.video;
  const p = phone();
  await p.use();
  await p.keep.take(id, 0);
  await p.isKept(0);
  p.online = false;
  assert.equal((await p.keep.take(id, 0)).ok, true);
  for (let i = 1; i < 6; i++) assert.deepEqual(await p.keep.take(id, i), { ok: false, why: "offline" });
  assert.equal(p.host.asked.length, 1);
  // It goes while a file is on its way.
  p.online = true;
  p.host.answer = () => {
    p.online = false;
    return "network";
  };
  assert.deepEqual(await p.keep.take(id, 1), { ok: false, why: "offline" });
  assert.equal(p.keep.off(), false);
  p.online = true;
  p.host.answer = null;
  assert.equal((await p.keep.take(id, 1)).ok, true);
});

test("a file that began to come and is not here within 20 s is given up, and asked for once more", async () => {
  const { id } = FIXTURE.pack.video;
  let stopped = 0;
  const p = phone({ later: (fn, ms) => setTimeout(fn, ms >= 20000 || ms === AGAIN_MS ? 5 : ms).unref() });
  const { fetch } = p.host;
  await p.use();
  p.host.answer = (name, times) => (times === 1 ? new Response(new ReadableStream({})) : undefined);
  assert.equal(typeof fetch, "function");
  const got = p.keep.take(id, 0);
  await until(() => p.host.options.length === 2, "asked for once more");
  if (p.host.options[0].signal.aborted) stopped++;
  assert.deepEqual([(await got).ok, stopped], [true, 1]);
});

// A phone whose clock moves only by pass(ms); sleep(ms) is a phone that slept: every timer that came due meanwhile runs
// once as it wakes, and what those set counts from then.
function clocked() {
  let [t, timers, rests] = [0, [], 0];
  const p = phone({
    later: (fn, ms) => {
      if (ms === AGAIN_MS) rests++;
      const timer = { at: t + ms, fn };
      timers.push(timer);
      return timer;
    },
    cancel: (timer) => (timers = timers.filter((x) => x !== timer)),
    now: () => t,
  });
  p.pass = async (ms) => {
    const end = t + ms;
    for (;;) {
      await settle();
      const [first] = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at);
      if (!first) break;
      t = Math.max(t, first.at);
      timers = timers.filter((x) => x !== first);
      first.fn();
    }
    t = end;
  };
  p.sleep = async (ms) => {
    t += ms;
    const due = timers.filter((x) => x.at <= t).sort((a, b) => a.at - b.at);
    timers = timers.filter((x) => x.at > t);
    due.forEach((x) => x.fn());
    await settle();
  };
  p.ask = (n) => {
    const x = { got: null };
    p.keep.take(FIXTURE.pack.video.id, n).then((got) => (x.got = got.ok || got.why));
    return x;
  };
  // What these came to, once each has come to something. The clock stands still meanwhile.
  p.got = async (...some) => {
    await until(() => some.every((x) => x.got !== null), "every file has come or failed");
    return some.map((x) => x.got);
  };
  p.rested = (n) => until(() => rests === n, n + " files wait for their second try");
  p.left = () => timers.length;
  return p;
}
const never = () => new Promise(() => {});

test("a host that takes the question and sends nothing: the file has failed after SILENT_MS, is not asked for again, and two of them leave the host alone", async () => {
  assert.ok(SILENT_MS <= 5000 && SILENT_MS < FILE_MS);
  const p = clocked();
  await p.use();
  p.host.answer = never;
  const two = [p.ask(0), p.ask(1)];
  await p.pass(SILENT_MS - 1);
  assert.deepEqual(two.map((x) => x.got), [null, null]);
  await p.pass(1);
  assert.deepEqual([await p.got(...two), p.host.asked.length, p.keep.off()], [["failed", "failed"], 2, true]);
  assert.ok(p.host.options.every((o) => o.signal.aborted), "nobody listens any more");
  const third = p.ask(2);
  assert.deepEqual([await p.got(third), p.host.asked.length], [["failed"], 2], "at once, and nobody is asked");
  // One alone does not: the next may come.
  const q = clocked();
  await q.use();
  q.host.answer = () => (q.host.asked.length === 1 ? never() : undefined);
  const one = q.ask(0);
  await q.pass(SILENT_MS);
  assert.deepEqual(await q.got(one), ["failed"]);
  assert.deepEqual([await q.got(q.ask(1)), q.keep.off()], [[true], false]);
});

test("silent with no signal: that is what it says, and nothing is counted", async () => {
  const p = clocked();
  await p.use();
  p.host.answer = never;
  const some = [0, 1, 2, 3].map(p.ask);
  await p.pass(1000);
  p.online = false;
  await p.pass(SILENT_MS);
  assert.deepEqual([await p.got(...some), p.keep.off()], [["offline", "offline", "offline", "offline"], false]);
});

test("slow is not silent: an answer that begins late has its 20 s, and one that waits behind another file's bytes is waited for, though never over 20 s", async () => {
  const p = clocked();
  await p.use();
  const { cut } = LOCKED;
  let line = null;
  let [first, second] = [null, null];
  p.host.answer = (name) => {
    const body = LOCKED.files.get(name);
    if (!first) return new Promise((resolve) => (first = () => resolve(new Response(new ReadableStream({ start(c) { line = { c, body }; } })))));
    return new Promise((resolve) => (second = () => resolve(new Response(body))));
  };
  const [a, b] = [p.ask(0), p.ask(1)];
  await p.pass(SILENT_MS - 500);
  first();
  // Bytes of the first every 2 s, for 14 s; the second's answer has not begun.
  const step = Math.ceil((cut + LIB.TAG) / 7);
  for (let i = 0; i < 7; i++) {
    await p.pass(2000);
    assert.deepEqual([a.got, b.got], [null, null]);
    line.c.enqueue(new Uint8Array(line.body.subarray(i * step, (i + 1) * step)));
  }
  line.c.close();
  second();
  assert.deepEqual([await p.got(a, b), p.host.asked.length], [[true, true], 2]);
  await until(() => p.left() === 0, "both are kept, and no timer is left");
  // The third never begins while a fourth goes on and on.
  let more = null;
  p.host.answer = (name) => (more ? never() : new Response(new ReadableStream({ start(c) { more = c; } })));
  p.ask(2);
  await until(() => more, "it has begun");
  const stuck = p.ask(3);
  for (let i = 0; i < 9; i++) {
    more.enqueue(new Uint8Array(1));
    await p.pass(2000);
  }
  assert.equal(stuck.got, null);
  await p.pass(FILE_MS - 18000);
  assert.deepEqual([await p.got(stuck), p.host.asked.filter((url) => url === p.host.asked[3]).length], [["failed"], 1], "and not asked for again");
});

test("the limit is 5 s and no less: a first byte after 4.5 s, and the file comes from the host", async () => {
  const p = clocked();
  await p.use();
  const go = [];
  p.host.answer = (name) => new Promise((resolve) => go.push(() => resolve(new Response(LOCKED.files.get(name)))));
  const two = [p.ask(0), p.ask(1)];
  await p.pass(4500);
  assert.deepEqual(two.map((x) => x.got), [null, null]);
  go.forEach((x) => x());
  assert.deepEqual([await p.got(...two), p.host.asked.length, p.keep.off()], [[true, true], 2, false]);
});

test("a phone that slept after 4.5 s of silence: the 5 s begin again as it wakes; one that did not sleep has had them", async () => {
  for (const [ms, slept] of [[8000, true], [500, false]]) {
    const p = clocked();
    await p.use();
    p.host.answer = never;
    const two = [p.ask(0), p.ask(1)];
    await p.pass(4500);
    await p.sleep(ms);
    if (!slept) {
      assert.deepEqual([await p.got(...two), p.keep.off()], [["failed", "failed"], true]);
      continue;
    }
    assert.deepEqual([two.map((x) => x.got), p.keep.off()], [[null, null], false]);
    await p.pass(SILENT_MS - 1);
    assert.deepEqual(two.map((x) => x.got), [null, null]);
    await p.pass(1);
    assert.deepEqual([await p.got(...two), p.host.asked.length, p.keep.off()], [["failed", "failed"], 2, true]);
  }
});

test("a phone that slept just before the last look at a file that has not begun while another comes: asked for once more, not given up", async () => {
  const p = clocked();
  await p.use();
  let line = null;
  p.host.answer = (name, times) => {
    if (times > 1) return undefined;
    return line ? never() : new Response(new ReadableStream({ start(c) { line = c; } }));
  };
  const two = [p.ask(0)];
  await until(() => line, "the first has begun");
  two.push(p.ask(1));
  // 17.5 s, a byte of the first in each look: the next look is the last.
  for (let i = 0; i < 14; i++) {
    line.enqueue(new Uint8Array(1));
    await p.pass(SILENT_MS / 4);
  }
  assert.deepEqual([two.map((x) => x.got), p.host.asked.length], [[null, null], 2]);
  await p.sleep(10000);
  await p.rested(2);
  await p.pass(AGAIN_MS);
  assert.deepEqual([await p.got(...two), p.host.asked.length, p.keep.off()], [[true, true], 4, false]);
});

test("a phone that slept with files on their way: waking is no silence", async () => {
  const p = clocked();
  await p.use();
  const go = [];
  p.host.answer = (name) => new Promise((resolve) => go.push(() => resolve(new Response(LOCKED.files.get(name)))));
  const some = [0, 1, 2].map(p.ask);
  await p.pass(1000);
  await p.sleep(15000);
  assert.deepEqual(some.map((x) => x.got), [null, null, null]);
  go.splice(0).forEach((x) => x());
  assert.deepEqual([await p.got(...some), p.keep.off()], [[true, true, true], false]);
  // Longer than a file may take: asked for once more, as ever.
  const more = [3, 4].map(p.ask);
  await p.pass(1000);
  go.length = 0;
  await p.sleep(2 * FILE_MS);
  await p.rested(2);
  await p.pass(AGAIN_MS);
  await until(() => go.length === 2, "both are asked for once more");
  assert.deepEqual(more.map((x) => x.got), [null, null]);
  go.forEach((x) => x());
  assert.deepEqual([await p.got(...more), p.keep.off()], [[true, true], false]);
});

test("nothing fails because it can't be kept: a full cache, no room, enough kept already, or a cache that is not there or never answers", async () => {
  const { video } = FIXTURE.pack;
  const plenty = { estimate: async () => ({ quota: 1e9, usage: 0 }) };
  const full = standCaches();
  full.putFails = new DOMException("full", "QuotaExceededError");
  const p = phone({ caches: full });
  await p.use();
  await whole(p.keep, video);
  await until(() => full.puts === 1, "the first is given to the cache");
  await whole(p.keep, video);
  await settle();
  assert.deepEqual([p.stored().length, full.puts], [0, 1], "not tried again in this visit");
  let looked = 0;
  const tight = phone({ storage: { estimate: async () => { looked++; return { quota: 1e9, usage: 1e9 - KEEP_FREE + 1 }; } } });
  await tight.use();
  await whole(tight.keep, video);
  await until(() => looked === partsOf(video.bytes), "the room was looked at for each");
  await settle();
  assert.equal(tight.stored().length, 0);
  const roomy = phone({ storage: plenty });
  await roomy.use();
  await whole(roomy.keep, video);
  await roomy.hasStored(partsOf(video.bytes));
  // More than KEEP_MAX: files whose sizes are only said to be large.
  const big = 40e6;
  const lib = { ...LIB, layout: () => ({ streams: new Map([["ab", { name: "ab", cls: "a", bytes: 4 * big, chunks: 4 }]]), at: new Map([["ab", { stream: "ab", from: 0, bytes: 4 * big }]]) }), open: async () => new ArrayBuffer(1) };
  const much = createKeep({ caches: standCaches(), origin: "https://app.test", online: () => p.online, lib, fetch: async () => ({ status: 200, arrayBuffer: async () => ({ byteLength: big + LIB.TAG }) }) });
  const real = globalThis.Response;
  globalThis.Response = class { arrayBuffer() { return new ArrayBuffer(0); } };
  try {
    await much.use("0123456789ab", { cut: big, base: BASE, ...KEYS, hid: new Set() }, {});
    for (let n = 0; n < 4; n++) assert.equal((await much.take("ab", n)).ok, true);
    await until(() => much.kept("ab", 0) && much.kept("ab", 1), "two are kept");
    await settle();
  } finally {
    globalThis.Response = real;
  }
  assert.deepEqual([0, 1, 2, 3].map((n) => much.kept("ab", n)), [true, true, false, false], "no more than " + KEEP_MAX);
  const none = phone({ caches: { keys: async () => { throw new Error("no"); }, open: async () => { throw new Error("no"); }, names: new Map() } });
  assert.equal(await none.use(), true);
  await whole(none.keep, video);
  const dead = standCaches();
  dead.dead = true;
  const slow = phone({ caches: dead, later: (fn, ms) => setTimeout(fn, ms / 100).unref() });
  assert.equal(await slow.use(), true);
  await whole(slow.keep, video);
});

test("a cache that is still there by name and has lost what was in it (WebKit, a private tab loaded again): fetched and kept anew, each file once", async () => {
  const { video } = FIXTURE.pack;
  const p = phone();
  await p.use();
  await whole(p.keep, video);
  await p.hasStored(partsOf(video.bytes));
  p.caches.names.get(KEPT + FIXTURE.pack.v).clear();
  const next = phone({ caches: p.caches });
  await next.use();
  assert.equal(next.keep.kept(video.id, 0), false);
  await whole(next.keep, video);
  await next.hasStored(partsOf(video.bytes));
  assert.equal(next.host.asked.length, partsOf(video.bytes));
});

test("a file longer than it should be is not read to its end, and fails; one that comes in many small pieces opens", async () => {
  const { id } = FIXTURE.pack.video;
  const p = phone();
  await p.use();
  const size = LOCKED.cut + LIB.TAG;
  let [sent, stopped] = [0, false];
  p.host.answer = () => new Response(new ReadableStream({
    pull(c) {
      sent += 1000;
      if (sent > 100 * size) c.close(); // as good as without end
      else c.enqueue(new Uint8Array(1000));
    },
    cancel() { stopped = true; },
  }));
  assert.deepEqual(await p.keep.take(id, 0), { ok: false, why: "failed" });
  assert.ok(sent <= size + 3000, sent + " bytes were read of a file of " + size);
  assert.deepEqual([stopped, p.host.options[0].signal.aborted, p.host.asked.length], [true, true, 1]);
  p.host.answer = (name) => {
    const all = LOCKED.files.get(name);
    let at = 0;
    return new Response(new ReadableStream({ pull(c) { if (at >= all.length) c.close(); else c.enqueue(new Uint8Array(all.subarray(at, (at += 700)))); } }));
  };
  const got = await p.keep.take(id, 1);
  assert.deepEqual(Buffer.from(got.bytes), FIXTURE.assets[id].subarray(LOCKED.cut, 2 * LOCKED.cut));
});

test("a cache that takes a file and never answers counts as a full one: nothing more is given to it in this visit", async () => {
  const { video } = FIXTURE.pack;
  const caches = standCaches();
  let gaveUp = 0;
  const p = phone({ caches, later: (fn, ms) => setTimeout(() => {
    if (ms === 3000) gaveUp++;
    fn();
  }, ms === 3000 ? 20 : ms).unref() });
  await p.use();
  caches.putStuck = true;
  await whole(p.keep, video);
  await until(() => gaveUp === 1, "it is waited for no more");
  caches.putStuck = false;
  await p.use(); // as after the next load: still the same visit
  await whole(p.keep, video);
  await settle();
  assert.deepEqual([caches.puts, p.stored().length, p.keep.kept(video.id, 0)], [1, 0, false]);
  // The next visit tries again.
  const next = phone({ caches });
  await next.use();
  await whole(next.keep, video);
  await next.hasStored(partsOf(video.bytes));
});

test("another pack, or other keys: what was kept of the last goes; no lock, or a wipe: no cache is left and nothing can be taken", async () => {
  const p = phone();
  const { id } = FIXTURE.pack.video;
  p.caches.names.set("mat-shell-x", new Map());
  await p.use();
  await p.keep.take(id, 0);
  await p.isKept(0);
  assert.deepEqual([...p.caches.names.keys()], ["mat-shell-x", KEPT + FIXTURE.pack.v]);
  // The same pack locked anew: other names.
  const keys = drawKeys();
  await p.use(undefined, LIB.lockFrom(lockOf(keys), FIXTURE.pack.piece));
  assert.deepEqual([p.keep.kept(id, 0), p.stored().length], [false, 0]);
  await p.use();
  await p.keep.take(id, 0);
  await p.isKept(0);
  await p.use("ba9876543210");
  assert.deepEqual([...p.caches.names.keys()], ["mat-shell-x", KEPT + "ba9876543210"]);
  for (const go of [() => p.keep.use(null), () => p.keep.wipe()]) {
    await p.use();
    await p.keep.take(id, 0);
    const late = p.keep.take(id, 1); // on its way as it goes
    await go();
    assert.equal((await late).ok, false);
    await settle();
    assert.deepEqual([[...p.caches.names.keys()], p.keep.on(), p.keep.kept(id, 0), await p.keep.take(id, 0)], [["mat-shell-x"], false, false, { ok: false, why: "failed" }]);
  }
  // Wiped while it was being made ready.
  const making = p.use();
  await p.keep.wipe();
  assert.equal(await making, false);
  assert.deepEqual([[...p.caches.names.keys()], p.keep.on()], [["mat-shell-x"], false]);
  // Dropped: only the memory of it.
  await p.use();
  await p.keep.take(id, 0);
  await p.isKept(0);
  p.keep.drop();
  assert.deepEqual([p.keep.on(), p.stored().length], [false, 1]);
});

test("the keys in use, handed on and given back: the same files open, and no key is made from a lock", async () => {
  const p = phone();
  const { id, bytes } = FIXTURE.pack.video;
  assert.equal(p.keep.inUse(), null);
  await p.use();
  const first = await whole(p.keep, { id, bytes });
  await p.hasStored(partsOf(bytes));
  const { v, cut, base, hid, bases } = p.keep.inUse();
  assert.deepEqual([v, cut, base, hid], [FIXTURE.pack.v, LOCKED.cut, BASE, [...LOCKED.hid].sort()]);
  const q = phone({ caches: p.caches, keys: () => { throw new Error("no lock to make them from"); } });
  assert.equal(await q.keep.use(v, { cut, base, hid: new Set(hid), a: null, p: null }, listOf(), bases), true);
  const again = await whole(q.keep, { id, bytes });
  assert.ok(again.bytes.equals(first.bytes));
  assert.deepEqual([again.net, q.host.asked.length], [0, 0]);
});

test("whether a lock is the one in use: not with other keys, another path, other hidden ones, another version, or one key in place of two", async () => {
  const p = phone();
  const lock = (raw) => LIB.lockFrom(raw, FIXTURE.pack.piece);
  const { v } = FIXTURE.pack;
  assert.equal(await p.keep.same(v, lock(lockOf())), false, "none in use");
  await p.use();
  assert.equal(await p.keep.same(v, lock(lockOf())), true);
  assert.equal(await p.keep.same(v, lock(lockOf(KEYS, { hid: [...LOCKED.hid].reverse() }))), true);
  const other = drawKeys();
  for (const [name, raw] of Object.entries({
    a: lockOf({ a: other.a, p: KEYS.p }), p: lockOf({ a: KEYS.a, p: other.p }), path: lockOf(KEYS, { base: "/paper-kite/" }), hid: lockOf(KEYS, { hid: [] }),
    "a look-only one": { cut: LOCKED.cut, base: BASE, a: lockOf().a },
  })) assert.equal(await p.keep.same(v, lock(raw)), false, name);
  assert.equal(await p.keep.same("ba9876543210", lock(lockOf())), false);
  assert.equal(await p.keep.same(v, null), false);
});

test("the host was left alone, and then the same version is locked anew: under other keys, or on another path, it is asked again; under the same it is not", async () => {
  const p = phone();
  const { id } = FIXTURE.pack.video;
  p.host.answer = () => 404;
  const fail = async () => { for (let n = 0; n < FAULTS; n++) await p.keep.take(id, n); assert.equal(p.keep.off(), true); };
  await p.use();
  await fail();
  await p.use();
  assert.equal(p.keep.off(), true, "the same lock");
  await p.use(undefined, LIB.lockFrom(lockOf(drawKeys()), FIXTURE.pack.piece));
  assert.equal(p.keep.off(), false, "other keys");
  await fail();
  const { a } = drawKeys();
  await p.use(undefined, LIB.lockFrom(lockOf({ a, p: KEYS.p }), FIXTURE.pack.piece));
  await fail();
  await p.use(undefined, LIB.lockFrom(lockOf({ a, p: KEYS.p }, { base: "/paper-kite/" }), FIXTURE.pack.piece));
  assert.equal(p.keep.off(), false, "another path");
});

test("no address but the host's path and 32 hex is ever asked; a path that is none never gets as far", async () => {
  const p = phone();
  await p.use();
  for (const a of P.wrappedAssets(FIXTURE.pack)) await whole(p.keep, a);
  assert.ok(p.host.asked.length > 0);
  for (const url of p.host.asked) assert.match(url, /^https:\/\/app\.test\/paper-boat\/[0-9a-f]{32}$/);
  for (const base of ["/../x/", "//evil.test/", "https://evil.test/", "/a/?k=/", "/a/b/", "/a"]) assert.equal(LIB.lockFrom(lockOf(KEYS, { base }), FIXTURE.pack.piece), null, base);
});

test("a look-only link: what it gets opens, and it never asks for a file of the other key", async () => {
  const p = phone();
  assert.ok(LOCKED.hid.length > 0);
  await p.use(undefined, LIB.lockFrom({ cut: LOCKED.cut, base: BASE, a: lockOf().a }, FIXTURE.pack.piece), listOf("viewer"));
  for (const id of LOCKED.hid) assert.equal((await p.keep.take(id, 0)).ok, false);
  assert.equal(p.host.asked.length, 0);
  const theirs = P.wrappedAssets(FIXTURE.pack).filter((a) => !LOCKED.hid.includes(a.id));
  for (const a of theirs) assert.ok((await whole(p.keep, a)).bytes.equals(FIXTURE.assets[a.id]));
  const { a: base } = await LIB.baseKeys({ a: KEYS.a, p: null });
  const { streams } = LIB.layout(listOf("viewer"), new Set(), LOCKED.cut);
  const names = new Set(await Promise.all([...streams.values()].flatMap((s) => Array.from({ length: s.chunks }, (_, n) => LIB.chunkName(base, FIXTURE.pack.v, s.name, n)))));
  assert.ok(p.host.asked.every((url) => names.has(url.slice(-32))));
  assert.ok(names.size < LOCKED.files.size);
});

test("to be left alone by the browser's clearing out is asked once, and only from the Home Screen", async () => {
  for (const [standalone, times] of [[true, 1], [false, 0]]) {
    let asked = 0;
    const p = phone({ standalone, storage: { estimate: async () => ({ quota: 1e9, usage: 0 }), persist: async () => { asked++; return true; } } });
    await p.use();
    assert.equal(asked, 0);
    await whole(p.keep, FIXTURE.pack.video);
    await p.hasStored(partsOf(FIXTURE.pack.video.bytes));
    if (times) await until(() => asked, "it is asked");
    await settle();
    assert.equal(asked, times);
  }
});

test("a browser without what it takes says so", () => {
  assert.equal(phone().keep.can(), true);
  assert.equal(createKeep({ fetch: () => {} }).can(), false);
  assert.equal(createKeep({ caches: standCaches() }).can(), false);
});
