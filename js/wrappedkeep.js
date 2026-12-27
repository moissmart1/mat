/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The optional section's locked files on the phone: fetched from their host,
// kept locked in the browser's cache (mat-wl-<version>), opened in memory.
// js/wrapped.js asks for parts; the format is js/wrappedlock.js.
//
// The keys are only ever CryptoKey objects in here, which can't be read back
// out. Nothing of the lock is written by this file: no storage, cache, address
// or error has any of it but the host's path in a kept file's address. inUse()
// hands the key objects on, to be kept as they are (js/wrappedvault.js).
//
// createKeep({ caches, fetch, origin, storage, online, standalone, lib, keys, later, cancel, now }) ->
//   can()                this browser has what it takes.
//   use(v, lock, list, bases)  Promise<boolean>: this pack's files from here on. What
//                        was kept of another version, or under other keys, goes.
//                        bases: its two keys as inUse() gave them, in place of the lock's.
//   use(null)            there is no lock for what is up: all of it goes.
//   on()                 a lock is in use.
//   inUse()              { v, cut, base, hid: [ids], bases: { a, p } } of it, or null.
//   same(v, lock)        Promise<boolean>: this is the lock in use.
//   kept(id, n)          now: every file that part n of an asset needs is on the
//                        phone. A part is lock.cut bytes of the asset.
//   take(id, n)          Promise<{ ok: true, bytes, net: bytes that came over the
//                        network } | { ok: false, why: "offline" | "failed" }>.
//                        Never rejects. A file is fetched once, however many ask.
//   off()                FAULTS files could not be had, or two of which nothing
//                        came: the host is left alone for the rest of the visit.
//                        What is kept can be taken all the same; every other
//                        take fails at once.
//   drop()               keys and layout out of memory; the files stay.
//   wipe()               drop(), and the files go too.
// lib: js/wrappedlock.js. keys(lock) gives its two base keys.
//
// Nothing fails because it could not be kept: with no cache, no room or a
// full one, or one that does not answer, the bytes are used from memory.
// A clean-up can be cut short (the page closed, a cache that does not answer):
// js/app.js wipes again at a start without a link and when one is taken on,
// and use() deletes whatever is not its own.

import * as LIB from "./wrappedlock.js";

export const KEPT = "mat-wl-";
export const KEEP_MAX = 96e6; // bytes in all
export const KEEP_FREE = 50e6; // with less room than this on the phone nothing is stored
export const FILE_MS = 20000; // how long one file may take
// And how long the host may send nothing at all, of this file or another, before the file's answer has begun: it is then
// not asked again for that file. Nor when others come all the while and this one has not begun by its last look, just
// before FILE_MS. In looks: a look that comes far too late says that the phone slept, and the count starts again.
export const SILENT_MS = 5000;
const LOOKS = 4;
export const AGAIN_MS = 1000; // no answer, or a bad moment: once more after this
export const FAULTS = 3;
const CACHE_MS = 3000; // a cache that does not answer (WebKit, now and then) is as none
const FILE = /^[0-9a-f]{32}$/;

export function createKeep({ caches, fetch, origin, storage = null, online, standalone = () => false, lib = LIB, keys = lib.baseKeys, later = (fn, ms) => setTimeout(fn, ms), cancel = (timer) => clearTimeout(timer), now = () => Date.now() }) {
  let cur = null; // the pack in use, see use()
  let turn = 0; // goes up with every use and drop: what was begun before counts for nothing
  let faults = 0;
  let faultsOf = "";
  let full = false; // storing has failed: not again in this visit
  let signs = 0; // goes up with everything that comes from the host
  let asked = false; // to be left alone by the browser's own clearing out

  const FAILED = { ok: false, why: "failed" };
  const OFFLINE = { ok: false, why: "offline" };
  const nap = (ms) => new Promise((resolve) => later(resolve, ms));
  // What ask() promises; null when it fails, or ms have passed.
  const within = (ask, ms = CACHE_MS, late = () => {}) => new Promise((resolve) => {
    const timer = later(() => {
      late();
      resolve(null);
    }, ms);
    const end = (x) => {
      cancel(timer);
      resolve(x);
    };
    (async () => ask())().then(end, () => end(null));
  });
  const off = () => faults >= FAULTS;

  // Deletes what is kept, but for the cache of that name.
  async function sweep(but = "") {
    const names = (await within(() => caches.keys())) || [];
    await Promise.all(names.filter((name) => name.startsWith(KEPT) && name !== but).map((name) => within(() => caches.delete(name))));
  }

  function drop() {
    turn++;
    cur = null;
  }
  async function wipe() {
    drop();
    await sweep();
  }

  async function use(v, lock, list, bases = null) {
    drop();
    const mine = turn;
    if (!v || !lock) {
      await sweep();
      return false;
    }
    const { streams, at } = lib.layout(list, lock.hid, lock.cut);
    const got = bases || (await keys(lock));
    // Another pack, or the same one locked anew: its files were not asked for yet.
    const whose = [v, lock.base, await lib.markOf(got.a, v), got.p && (await lib.markOf(got.p, v))].join("|");
    const files = new Map(); // "stream:n" -> { stream, n, name, url, size, kept, needs: the parts it is still wanted for }
    await Promise.all([...streams.values()].filter((s) => got[s.cls]).flatMap((s) => Array.from({ length: s.chunks }, async (_, n) => {
      const name = await lib.chunkName(got[s.cls], v, s.name, n);
      if (!FILE.test(name)) throw new Error("no name");
      files.set(s.name + ":" + n, { stream: s, n, base: got[s.cls], name, url: origin + lock.base + name, size: Math.min(lock.cut, s.bytes - n * lock.cut) + lib.TAG, kept: false, needs: new Set() });
    })));
    const c = { v, cut: lock.cut, base: lock.base, hid: [...lock.hid].sort(), bases: got, at, files, cache: null, sum: 0, held: new Map(), bad: new Set(), last: Promise.resolve() };
    // What is joined with others stays in memory until each has had its bytes; a video's file is one part, and whoever asked holds it.
    for (const [id, place] of at) {
      if (place.stream === id) continue;
      for (let n = 0; n * c.cut < place.bytes; n++) for (const key of keysOf(c, id, n)) files.get(key)?.needs.add(id + ":" + n);
    }
    if (mine !== turn) return false;
    const name = KEPT + v;
    await sweep(name);
    if (mine !== turn) return false;
    c.cache = await within(() => caches.open(name));
    if (c.cache) await look(c);
    if (mine !== turn) {
      if (!cur || cur.v !== v) await sweep(cur ? KEPT + cur.v : ""); // wiped while it was being opened
      return false;
    }
    if (faultsOf !== whose) faults = 0;
    faultsOf = whose;
    cur = c;
    return true;
  }
  const inUse = () => cur && { v: cur.v, cut: cur.cut, base: cur.base, hid: cur.hid, bases: cur.bases };
  async function same(v, lock) {
    const c = cur;
    try {
      if (!c || c.v !== v || c.cut !== lock.cut || c.base !== lock.base || c.hid.join() !== [...lock.hid].sort().join()) return false;
      const fresh = await keys(lock);
      for (const cls of ["a", "p"]) {
        if (!fresh[cls] !== !c.bases[cls]) return false;
        if (fresh[cls] && (await lib.markOf(fresh[cls], v)) !== (await lib.markOf(c.bases[cls], v))) return false;
      }
      return c === cur;
    } catch {
      return false;
    }
  }
  // Which files are on the phone. Any that are none of this pack's under these keys go.
  async function look(c) {
    const mine = new Map([...c.files.values()].map((f) => [f.url, f]));
    for (const request of (await within(() => c.cache.keys())) || []) {
      const f = mine.get(request.url);
      if (f) {
        f.kept = true;
        c.sum += f.size;
      } else await within(() => c.cache.delete(request));
    }
  }

  // The files part n of an asset lies in: one, or two of them.
  function keysOf(c, id, n) {
    const { stream, from, bytes } = c.at.get(id);
    const [start, end] = [from + n * c.cut, from + Math.min((n + 1) * c.cut, bytes)];
    if (!(n >= 0 && start < end)) return [];
    const out = [];
    for (let k = Math.floor(start / c.cut); k * c.cut < end; k++) out.push(stream + ":" + k);
    return out;
  }
  const filesOf = (c, id, n) => {
    const some = c.at.has(id) ? keysOf(c, id, n).map((key) => c.files.get(key)) : [];
    return some.length && some.every(Boolean) ? some : null;
  };

  function kept(id, n) {
    if (!cur) return false;
    const some = filesOf(cur, id, n);
    return !!some && some.every((f) => f.kept);
  }

  async function take(id, n) {
    const c = cur;
    try {
      const some = c && filesOf(c, id, n);
      if (!some) return FAILED;
      const got = await Promise.all(some.map((f) => bring(c, f)));
      if (c !== cur) return FAILED;
      const bad = got.find((x) => !x.ok);
      if (bad) return { ok: false, why: bad.why };
      const net = got.reduce((sum, x) => sum + x.net, 0);
      const { stream, from, bytes } = c.at.get(id);
      if (stream === id) return { ok: true, bytes: got[0].plain, net };
      const start = from + n * c.cut;
      const out = new Uint8Array(Math.min(c.cut, bytes - n * c.cut));
      some.forEach((f, i) => {
        const at = f.n * c.cut; // where this file begins in the stream
        const piece = new Uint8Array(got[i].plain).subarray(Math.max(0, start - at), start + out.length - at);
        out.set(piece, Math.max(0, at - start));
        f.needs.delete(id + ":" + n);
        if (!f.needs.size) c.held.delete(f);
      });
      return { ok: true, bytes: out.buffer, net };
    } catch {
      return FAILED;
    }
  }

  // One file, opened: { ok: true, plain, net } or why not. Asked for while it is on its way: the same one, whose
  // bytes over the network the first who asked has counted.
  async function bring(c, f) {
    const there = c.held.get(f);
    if (there) {
      const got = await there;
      return got.ok ? { ...got, net: 0 } : got;
    }
    if (c.bad.has(f)) return FAILED;
    const way = have(c, f).catch(() => FAILED);
    c.held.set(f, way);
    const got = await way;
    if (!got.ok || !f.needs.size) c.held.delete(f);
    return got;
  }

  async function have(c, f) {
    const open = (sealed) => lib.open(f.base, c.v, f.stream.name, f.n, f.stream.bytes, sealed).catch(() => null);
    let wrong = 0; // how often it would not open
    if (f.kept) {
      const sealed = await stored(c, f);
      const plain = sealed && (await open(sealed));
      if (plain) return { ok: true, plain, net: 0 };
      if (sealed) wrong++;
      if (c !== cur) return FAILED;
      f.kept = false;
      c.sum -= f.size;
      await within(() => c.cache.delete(f.url));
    }
    let net = 0;
    for (let tries = 0; ; ) {
      if (c !== cur || off()) return FAILED;
      if (!online()) return OFFLINE;
      const got = await get(f);
      if (c !== cur) return FAILED;
      if (got.sealed) {
        net += got.sealed.byteLength;
        const plain = await open(got.sealed);
        if (plain) {
          c.last = c.last.then(() => store(c, f, got.sealed)).catch(() => {});
          return { ok: true, plain, net };
        }
        if (++wrong < 2) continue;
      } else {
        if (!online()) return OFFLINE;
        if (got.again && !tries++) {
          await nap(AGAIN_MS);
          continue;
        }
      }
      if (c !== cur) return FAILED;
      c.bad.add(f);
      faults += got.silent ? 2 : 1; // the first two are asked for together: a host that sends nothing costs SILENT_MS once
      return FAILED;
    }
  }

  // From the host: { sealed }, or { again: whether a second try may help }.
  async function get(f) {
    const stop = new AbortController();
    let begun = false; // its answer has, or there will be none
    let silent = false;
    let giveUp;
    const silence = new Promise((resolve) => (giveUp = resolve));
    const [step, most] = [SILENT_MS / LOOKS, (FILE_MS / SILENT_MS) * LOOKS - 1];
    let [timer, seen, looks, left, last] = [null, signs, 0, most, now()];
    const look = () => {
      if (begun) return;
      const slept = now() - last > 2 * step;
      last = now();
      looks = signs === seen && !slept ? looks + 1 : 0;
      left = slept ? most : left - 1;
      seen = signs;
      if (looks < LOOKS && left > 0) {
        timer = later(look, step);
        return;
      }
      silent = true;
      giveUp();
      stop.abort();
    };
    timer = later(look, step);
    const answer = async () => {
      try {
        return await fetch(f.url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", signal: stop.signal });
      } finally {
        begun = true;
        cancel(timer);
      }
    };
    const got = await Promise.race([silence, within(async () => {
      const res = await answer();
      signs++;
      if (res.status !== 200) return { again: res.status >= 500 || res.status === 429 };
      const sealed = await inFull(res, f.size, stop);
      return sealed ? { sealed } : { again: false };
    }, FILE_MS, () => stop.abort())]);
    return silent ? { again: false, silent } : got || { again: true };
  }
  // Its bytes when there are just so many. Longer than that: not read on.
  async function inFull(res, size, stop) {
    if (!res.body || !res.body.getReader) {
      const all = await res.arrayBuffer();
      return all.byteLength === size ? all : null;
    }
    const reader = res.body.getReader();
    const out = new Uint8Array(size);
    let at = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return at === size ? out.buffer : null;
      signs++;
      if (at + value.byteLength > size) {
        stop.abort();
        reader.cancel().catch(() => {});
        return null;
      }
      out.set(value, at);
      at += value.byteLength;
    }
  }
  async function stored(c, f) {
    const res = await within(() => c.cache.match(f.url));
    return res ? within(() => res.arrayBuffer()) : null;
  }

  // Locked, as it came. One after another.
  async function store(c, f, sealed) {
    if (c !== cur || !c.cache || full || f.kept || c.sum + f.size > KEEP_MAX) return;
    if (storage && storage.estimate) {
      const { quota, usage } = (await within(() => storage.estimate())) || {};
      if (Number.isFinite(quota) && quota - (usage || 0) < KEEP_FREE) return;
      if (c !== cur) return;
    }
    // One that does not answer would hold up those after it for good.
    const done = await within(async () => {
      await c.cache.put(f.url, new Response(sealed));
      return true;
    });
    if (!done) {
      if (c === cur) full = true;
      return;
    }
    f.kept = true;
    c.sum += f.size;
    // Not in a browser's tab: Firefox would ask the person.
    if (asked || !standalone() || !storage || !storage.persist) return;
    asked = true;
    within(() => storage.persist());
  }

  return {
    can: () => !!(caches && fetch && globalThis.crypto && globalThis.crypto.subtle && globalThis.AbortController),
    use, inUse, same, kept, take, off, drop, wipe,
    on: () => cur !== null,
  };
}
