/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// js/tickets.js (the limits, what a file is, shrinking a picture, the
// IndexedDB keep, fetching what this phone lacks) and the store's ticket
// writes. Pictures are made up here: a signature and some bytes. The canvas
// and IndexedDB are small fakes.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { LIMITS, sniff, shrink, createKeep, keptOrLate, readKept, fetchMissing, toBase64, fromBase64, ticketKinds, ticketMark, whoseOf, lineSeatFor, bookingHolder, openOrder, sameName, isBooking, bookingOf, fetchMode, setFetchMode, fetchesAll, pruneKeep, fetchOrder, aheadPictures, isFetching, paperMark, paperPictures, distinctPictures, pictureNumbers, byPageThenId, letGoUrls } from "../js/tickets.js";
import { createApi } from "../js/api.js";
import { createStore, KEY_DOUBT_MS } from "../js/store.js";
import { changeText } from "../js/format.js";

const require = createRequire(import.meta.url);
const { createFakeBackend } = require("./fake-backend.cjs");
const P = require("../backend/Pure.js");
const PLAN = require("./fixtures/plan.json");

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPG = [0xff, 0xd8, 0xff, 0xe0];
const bytes = (head, n) => {
  const b = new Uint8Array(n);
  b.set(head);
  return b;
};
const blobOf = (head, n, type = "") => new Blob([bytes(head, n)], { type });

// ---------- the limits are the backend's ----------

test("the phone's limits are the backend's", () => {
  assert.deepEqual(LIMITS, P.TICKET_LIMITS);
});

// ---------- what a file is ----------

test("sniff reads the first bytes, never the name or the type the phone gives", async () => {
  assert.equal(await sniff(blobOf(PNG, 20, "image/jpeg")), "image/png");
  assert.equal(await sniff(blobOf(JPG, 20, "")), "image/jpeg");
  assert.equal(await sniff(new Blob(["%PDF-1.7\n..."])), "application/pdf");
  assert.equal(await sniff(new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], { type: "image/png" })), null);
  assert.equal(await sniff(new Blob(["GIF89a"])), null);
  assert.equal(await sniff(new Blob([])), null);
});

// ---------- shrinking ----------

// A fake canvas world: decode gives the picture's size; encode makes a blob
// whose size the test controls (size(w, h, mime, quality) in bytes).
function canvasWorld(size) {
  const log = [];
  return {
    log,
    deps: {
      decode: async (blob) => ({ width: blob.w || 3000, height: blob.h || 2000, source: "pic" }),
      makeCanvas: (w, h) => ({ width: w, height: h, getContext: () => ({ fillRect() {}, drawImage(src, x, y, dw, dh) { log.push(["draw", dw, dh]); }, set fillStyle(v) {} }) }),
      encode: async (canvas, mime, q) => {
        log.push(["encode", mime, q, canvas.width, canvas.height]);
        return blobOf(mime === "image/png" ? PNG : JPG, size(canvas.width, canvas.height, mime, q), mime);
      },
    },
  };
}
const file = (head, w, h) => Object.assign(blobOf(head, 64), { w, h });

test("shrink: at most 1,500 on the longer side, never larger than it was, JPEG at 0.9", async () => {
  const w = canvasWorld(() => 50000);
  const big = await shrink(file(JPG, 3000, 2000), w.deps);
  assert.deepEqual([big.mime, big.w, big.h], ["image/jpeg", 1500, 1000]);
  assert.equal(big.data, toBase64Sync(await big.blob.arrayBuffer()));
  assert.deepEqual(w.log.find((l) => l[0] === "encode"), ["encode", "image/jpeg", 0.9, 1500, 1000]);
  const small = await shrink(file(JPG, 800, 600), w.deps);
  assert.deepEqual([small.w, small.h], [800, 600]);
  const tall = await shrink(file(JPG, 1179, 2556), w.deps);
  assert.deepEqual([tall.w, tall.h], [692, 1500]);
});

test("shrink: a PNG stays a PNG only when that is smaller than the JPEG", async () => {
  const smallerPng = canvasWorld((cw, ch, mime) => (mime === "image/png" ? 9000 : 30000));
  assert.equal((await shrink(file(PNG, 600, 600), smallerPng.deps)).mime, "image/png");
  const smallerJpg = canvasWorld((cw, ch, mime) => (mime === "image/png" ? 90000 : 30000));
  assert.equal((await shrink(file(PNG, 600, 600), smallerJpg.deps)).mime, "image/jpeg");
  // A JPEG is never tried as a PNG.
  const w = canvasWorld(() => 30000);
  await shrink(file(JPG, 600, 600), w.deps);
  assert.equal(w.log.some((l) => l[1] === "image/png"), false);
});

test("shrink: too big at first, it tries lower quality, then smaller, until it fits", async () => {
  // 450,000 characters is 337,500 bytes.
  const w = canvasWorld((cw, ch, mime, q) => Math.round(cw * ch * q * 0.4));
  const r = await shrink(file(JPG, 3000, 2000), w.deps);
  assert.ok(r.data.length <= LIMITS.maxChars, String(r.data.length));
  assert.ok(r.w <= 1500 && r.h <= 1000);
  const tries = w.log.filter((l) => l[0] === "encode");
  assert.ok(tries.length > 1);
  // Never past a sensible floor: a picture that cannot fit says so.
  const never = canvasWorld(() => 400000);
  await assert.rejects(shrink(file(JPG, 3000, 2000), never.deps), /too big/);
});

test("shrink refuses an SVG or anything else that is not a JPEG or PNG, with a sentence", async () => {
  const w = canvasWorld(() => 1000);
  await assert.rejects(shrink(new Blob(["<svg/>"], { type: "image/svg+xml" }), w.deps), /photo, a screenshot or a PDF/);
  await assert.rejects(shrink(new Blob(["GIF89a......"]), w.deps), /photo, a screenshot or a PDF/);
  assert.equal(w.log.length, 0);
});

// ---------- base64 ----------

function toBase64Sync(buf) {
  return Buffer.from(buf).toString("base64");
}

test("toBase64 and fromBase64 carry the bytes both ways, and fromBase64 checks the signature against the type", async () => {
  const b = bytes(PNG, 70000);
  b[69999] = 5;
  const s = await toBase64(new Blob([b]));
  assert.equal(s, toBase64Sync(b));
  const back = fromBase64(s, "image/png");
  assert.equal(back.type, "image/png");
  assert.deepEqual(new Uint8Array(await back.arrayBuffer()), b);
  assert.equal(fromBase64(s, "image/jpeg"), null);
  assert.equal(fromBase64("!!!", "image/png"), null);
  assert.equal(fromBase64(Buffer.from("<svg/>").toString("base64"), "image/svg+xml"), null);
});

// ---------- the keep (IndexedDB) ----------

// Enough of IndexedDB for js/tickets.js: one database, one object store.
function fakeIndexedDB({ fails = false, fullAfter = Infinity, hangs = false } = {}) {
  const data = new Map();
  const req = (run) => {
    const r = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      try {
        r.result = run();
        if (r.onsuccess) r.onsuccess({ target: r });
      } catch (e) {
        r.error = e;
        if (r.onerror) r.onerror({ target: r });
      }
    });
    return r;
  };
  const tx = () => {
    const t = { oncomplete: null, onerror: null, onabort: null, error: null };
    const done = () => queueMicrotask(() => queueMicrotask(() => t.oncomplete && t.oncomplete()));
    t.objectStore = () => ({
      get: (k) => { done(); return req(() => data.get(k)); },
      put: (v, k) => {
        if (data.size >= fullAfter) {
          queueMicrotask(() => { t.error = new Error("QuotaExceededError"); if (t.onabort) t.onabort(); });
          return req(() => { throw new Error("QuotaExceededError"); });
        }
        done();
        return req(() => { data.set(k, v); return k; });
      },
      delete: (k) => { done(); return req(() => { data.delete(k); }); },
      getAllKeys: () => { done(); return req(() => [...data.keys()]); },
    });
    return t;
  };
  const db = { objectStoreNames: { contains: () => true }, createObjectStore() {}, transaction: tx, close() { this.closed++; }, closed: 0, onversionchange: null };
  return {
    data,
    db,
    opens: 0,
    exists: false,
    deleted: 0,
    deleteDatabase() {
      const r = { onsuccess: null, onerror: null, onblocked: null };
      this.deleted++;
      this.exists = false;
      data.clear();
      queueMicrotask(() => r.onsuccess && r.onsuccess());
      return r;
    },
    open() {
      this.opens++;
      this.exists = true;
      const r = { result: db, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
      if (hangs) return r; // a known WebKit fault: never success, error or blocked
      queueMicrotask(() => {
        if (fails) {
          r.error = new Error("SecurityError");
          if (r.onerror) r.onerror({ target: r });
          return;
        }
        if (r.onupgradeneeded) r.onupgradeneeded({ target: r });
        if (r.onsuccess) r.onsuccess({ target: r });
      });
      return r;
    },
  };
}

test("the keep: put, have, get, drop; what was kept before is known at start", async () => {
  const idb = fakeIndexedDB();
  const keep = createKeep({ indexedDB: idb });
  await keep.ready;
  assert.equal(keep.lasting, true);
  assert.equal(keep.have("a"), false);
  const seen = [];
  keep.subscribe(() => seen.push(1));
  assert.equal(await keep.put("a", blobOf(PNG, 10, "image/png")), true);
  assert.equal(keep.have("a"), true);
  assert.equal((await keep.get("a")).size, 10);
  assert.equal(seen.length, 1);
  const again = createKeep({ indexedDB: idb });
  // A view drawn before the keep has read what it holds is told once it has.
  let told = 0;
  again.subscribe(() => told++);
  assert.equal(again.have("a"), false);
  await again.ready;
  assert.equal(again.have("a"), true);
  assert.equal(told, 1);
  await again.drop("a");
  assert.equal(again.have("a"), false);
  assert.equal(await again.get("a"), null);
});

test("the keep with no IndexedDB (private mode, blocked): kept in memory for this visit, never thrown", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB({ fails: true }) });
  await keep.ready;
  assert.equal(keep.lasting, false);
  assert.equal(await keep.put("a", blobOf(PNG, 10)), true);
  assert.equal(keep.have("a"), true);
  const none = createKeep({ indexedDB: undefined });
  await none.ready;
  assert.equal(none.lasting, false);
  assert.equal(await none.get("zz"), null);
});

test("the keep when the phone is full: put says false, nothing is thrown", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB({ fullAfter: 0 }) });
  await keep.ready;
  assert.equal(await keep.put("a", blobOf(PNG, 10)), false);
  assert.equal(keep.have("a"), false);
});

// ---------- fetching what this phone lacks ----------

function fakeStore({ tickets, stops, online = true, busy = () => false, answer }) {
  const calls = { now: 0, max: 0, ids: [] };
  const store = {
    state: { ticketsReady: true, online, tickets, stops, trip: { tz: "Asia/Tokyo" } },
    busy,
    async fetchTicket(id) {
      calls.now++;
      calls.max = Math.max(calls.max, calls.now);
      calls.ids.push(id);
      await new Promise((r) => setTimeout(r, 2));
      calls.now--;
      return answer(id);
    },
  };
  return { store, calls };
}
const pngData = Buffer.from(bytes(PNG, 40)).toString("base64");
const T = (id, stop, extra = {}) => ({ id, stop, who: "", seat: "", page: 1, mime: "image/png", w: 10, h: 10, size: pngData.length, chunks: 1, by: "Mika", at: "", ...extra });
const STOPS = [
  { id: "past0001", date: "2037-12-10", time: "09:00" },
  { id: "soon0001", date: "2037-12-12", time: "15:00" },
  { id: "late0001", date: "2037-12-14", time: "08:00" },
  { id: "soon0002", date: "2037-12-12", time: "10:00" },
];
const NOW12 = Date.parse("2037-12-12T09:00:00+09:00");

test("fetchMissing: one at a time, never two in flight, upcoming stops first (soonest first), then past ones", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB() });
  await keep.ready;
  const { store, calls } = fakeStore({
    tickets: [T("t1", "past0001"), T("t2", "late0001"), T("t3", "soon0001"), T("t4", "soon0002"), T("t5", "soon0001", { pending: true })],
    stops: STOPS,
    answer: (id) => ({ id, mime: "image/png", data: pngData }),
  });
  const a = fetchMissing(store, keep, { now: () => NOW12 });
  const b = fetchMissing(store, keep, { now: () => NOW12 });
  assert.equal(a, b, "a second call joins the first");
  await a;
  assert.equal(calls.max, 1);
  assert.deepEqual(calls.ids, ["t4", "t3", "t2", "t1"]);
  assert.equal(keep.have("t1") && keep.have("t4"), true);
  assert.equal(keep.have("t5"), false, "an unsent one of this phone's own is not asked for");
  // Nothing more to fetch: no request.
  await fetchMissing(store, keep, { now: () => NOW12 });
  assert.equal(calls.ids.length, 4);
});

test("fetchMissing stops when the signal goes, and does not start without it or while the store is saving", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB() });
  await keep.ready;
  let n = 0;
  const { store, calls } = fakeStore({
    // Three different pictures (not copies of one: those are fetched once).
    tickets: [T("t1", "soon0001"), T("t2", "soon0001", { page: 2 }), T("t3", "soon0001", { page: 3 })],
    stops: STOPS,
    answer: (id) => {
      if (++n === 2) {
        store.state.online = false;
        const e = new Error("Couldn’t reach the trip sheet.");
        e.code = "network";
        throw e;
      }
      return { id, mime: "image/png", data: pngData };
    },
  });
  await fetchMissing(store, keep, { now: () => NOW12 });
  assert.equal(calls.ids.length, 2);
  assert.equal(keep.have("t1"), true);
  await fetchMissing(store, keep, { now: () => NOW12 });
  assert.equal(calls.ids.length, 2, "offline: not tried");
  store.state.online = true;
  let saving = true;
  store.busy = () => saving;
  await fetchMissing(store, keep, { now: () => NOW12 });
  assert.equal(calls.ids.length, 2, "busy: not tried");
  saving = false;
  await fetchMissing(store, keep, { now: () => NOW12 });
  // t2 had no answer: it comes after the one not yet asked (hotfix, Dec 8).
  assert.deepEqual(calls.ids.slice(2), ["t3", "t2"]);
});

test("fetchMissing keeps nothing whose bytes are not what its type says, and tries the rest", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB() });
  await keep.ready;
  const { store } = fakeStore({
    tickets: [T("t1", "soon0002"), T("t2", "soon0001")],
    stops: STOPS,
    answer: (id) => (id === "t1" ? { id, mime: "image/png", data: Buffer.from("<svg/>").toString("base64") } : { id, mime: "image/png", data: pngData }),
  });
  await fetchMissing(store, keep, { now: () => NOW12 });
  assert.equal(keep.have("t1"), false);
  assert.equal(keep.have("t2"), true);
  // The broken one is not asked for again at once (every redraw would), only after a while.
  const asked = [];
  const real = store.fetchTicket;
  store.fetchTicket = (id) => { asked.push(id); return real(id); };
  await fetchMissing(store, keep, { now: () => NOW12 + 1000 });
  assert.deepEqual(asked, []);
  await fetchMissing(store, keep, { now: () => NOW12 + 11 * 60 * 1000 });
  assert.deepEqual(asked, ["t1"]);
});

test("fetchMissing does nothing before migrate, or when nothing lasts (private mode): the stub fetches on its own then", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB() });
  await keep.ready;
  const { store, calls } = fakeStore({ tickets: [T("t1", "soon0001")], stops: STOPS, answer: (id) => ({ id, mime: "image/png", data: pngData }) });
  store.state.ticketsReady = false;
  await fetchMissing(store, keep, { now: () => NOW12 });
  assert.equal(calls.ids.length, 0);
  store.state.ticketsReady = true;
  const brief = createKeep({ indexedDB: undefined });
  await brief.ready;
  await fetchMissing(store, brief, { now: () => NOW12 });
  assert.equal(calls.ids.length, 0);
});

test("aheadPictures: the stay you are in, then from today on; never past, deleted, pending or failed ones (issue 84)", () => {
  const s = {
    trip: { tz: "Asia/Tokyo" },
    stops: [...STOPS, { id: "gone0001", date: "2037-12-13", time: "09:00", deleted: true }],
    stays: [{ id: "inn00001", firstNight: "2037-12-10", lastNight: "2037-12-12" }],
    tickets: [T("t1", "past0001"), T("t2", "late0001"), T("t3", "soon0001"), T("t4", "soon0002"), T("t5", "soon0001", { pending: true }), T("t6", "gone0001"), T("t7", "soon0001", { failed: true }), { ...T("i1", null), stop: undefined, stay: "inn00001" }],
  };
  assert.deepEqual(aheadPictures(s, NOW12).map((t) => t.id), ["i1", "t4", "t3", "t2"]);
  // fetchOrder is the same groups with the past ones after them.
  assert.deepEqual(fetchOrder(s, NOW12).map((t) => t.id), ["i1", "t4", "t3", "t2", "t1"]);
});

test("fetchMissing with force forgets the back-off first; isFetching says a pass runs", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB() });
  await keep.ready;
  let broken = true;
  const { store, calls } = fakeStore({
    tickets: [T("t1", "soon0001")],
    stops: STOPS,
    answer: (id) => (broken ? { id, mime: "image/png", data: Buffer.from("<svg/>").toString("base64") } : { id, mime: "image/png", data: pngData }),
  });
  assert.equal(isFetching(store), false);
  const p = fetchMissing(store, keep, { now: () => NOW12 });
  assert.equal(isFetching(store), true);
  await p;
  assert.equal(isFetching(store), false);
  assert.equal(keep.have("t1"), false);
  broken = false;
  await fetchMissing(store, keep, { now: () => NOW12 + 1000 });
  assert.equal(calls.ids.length, 1, "backing off: not asked again at once");
  await fetchMissing(store, keep, { now: () => NOW12 + 2000, force: true });
  assert.equal(calls.ids.length, 2, "force: asked again");
  assert.equal(keep.have("t1"), true);
});

test("fetchMissing onFirst: called once, just before the first request; never by a pass that asks nothing (fix round I2)", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB() });
  await keep.ready;
  let broken = true;
  const { store, calls } = fakeStore({
    tickets: [T("t1", "soon0001"), T("t2", "soon0002")],
    stops: STOPS,
    answer: (id) => (broken ? { id, mime: "image/png", data: Buffer.from("<svg/>").toString("base64") } : { id, mime: "image/png", data: pngData }),
  });
  let first = 0;
  await fetchMissing(store, keep, { now: () => NOW12, onFirst: () => first++ });
  assert.equal(first, 1, "once for two requests");
  assert.equal(calls.ids.length, 2);
  broken = false;
  await fetchMissing(store, keep, { now: () => NOW12 + 1000, onFirst: () => first++ });
  assert.equal(first, 1, "both backing off: nothing asked, no call");
  assert.equal(calls.ids.length, 2);
});

// ---------- hotfix Dec 8: order, no answer, copies ----------

const netErr = () => {
  const e = new Error("Couldn’t reach the trip sheet.");
  e.code = "network";
  return e;
};

test("hotfix Dec 8 fetchOrder: mine and all of us's still ahead first (soonest first), then everyone else's still ahead, then past; aheadPictures the same without past", () => {
  const s = {
    me: "Mika",
    trip: { tz: "Asia/Tokyo" },
    stops: STOPS,
    stays: [{ id: "inn00001", firstNight: "2037-12-10", lastNight: "2037-12-12" }],
    tickets: [
      T("pastMine", "past0001", { who: "Mika" }),
      T("lateAron", "late0001", { who: "Aron" }),
      T("soonAron", "soon0002", { who: "Aron" }),
      T("lateMine", "late0001", { who: "mika " }),
      T("soonAll", "soon0001"),
      T("soonTess", "soon0001", { who: "Tess" }),
      T("pastAron", "past0001", { who: "Aron", page: 2 }),
      { ...T("inn", null), stop: undefined, stay: "inn00001" },
    ],
  };
  const ids = fetchOrder(s, NOW12).map((t) => t.id);
  assert.deepEqual(ids.slice(0, 3), ["inn", "soonAll", "lateMine"], "mine and all of us first, soonest first");
  assert.deepEqual(ids.slice(3, 6), ["soonAron", "soonTess", "lateAron"], "then the others' still ahead, soonest first: every phone keeps everyone's");
  assert.deepEqual(new Set(ids.slice(6)), new Set(["pastAron", "pastMine"]), "past days last");
  assert.deepEqual(aheadPictures(s, NOW12).map((t) => t.id), ids.slice(0, 6), "ready counts every picture still ahead, everyone's");
  // No person on this phone: all of us first, then the named ones.
  assert.deepEqual(fetchOrder({ ...s, me: null }, NOW12).map((t) => t.id).slice(0, 2), ["inn", "soonAll"]);
});

test("hotfix Dec 8 fetchMissing: a picture with no answer does not stop the pass; it is asked again after the rest, and is never a reason to go offline here", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB() });
  await keep.ready;
  let slowOnce = 2; // t4 gets no answer twice, then comes
  const { store, calls } = fakeStore({
    tickets: [T("t1", "past0001"), T("t2", "late0001"), T("t3", "soon0001"), T("t4", "soon0002")],
    stops: STOPS,
    answer: (id) => {
      if (id === "t4" && slowOnce-- > 0) throw netErr();
      return { id, mime: "image/png", data: pngData };
    },
  });
  await fetchMissing(store, keep, { now: () => NOW12 });
  assert.deepEqual(calls.ids, ["t4", "t3", "t2", "t1", "t4"], "the rest came, then t4 once more at the end of the pass");
  assert.equal(store.state.online, true, "tickets.js never sets offline");
  assert.equal(keep.have("t3") && keep.have("t2") && keep.have("t1"), true);
  assert.equal(keep.have("t4"), false);
  // The next pass asks for it again (no ten-minute back-off for no answer).
  await fetchMissing(store, keep, { now: () => NOW12 + 20000 });
  assert.deepEqual(calls.ids.slice(5), ["t4"]);
  assert.equal(keep.have("t4"), true);
});

test("hotfix Dec 8 fetchMissing: no answer three times in a row ends the pass; the next pass starts with the ones not yet asked", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB() });
  await keep.ready;
  let dead = true;
  const ts = ["a", "b", "c", "d", "e"].map((x, i) => T("t" + x, "late0001", { page: i + 1 }));
  const { store, calls } = fakeStore({
    tickets: ts,
    stops: STOPS,
    answer: (id) => {
      if (dead) throw netErr();
      return { id, mime: "image/png", data: pngData };
    },
  });
  await fetchMissing(store, keep, { now: () => NOW12 });
  assert.deepEqual(calls.ids, ["ta", "tb", "tc"]);
  dead = false;
  await fetchMissing(store, keep, { now: () => NOW12 + 20000 });
  assert.deepEqual(calls.ids.slice(3), ["td", "te", "ta", "tb", "tc"], "the ones that had no answer come after the rest");
  assert.equal(ts.every((t) => keep.have(t.id)), true);
});

test("hotfix Dec 8 fetchMissing: the same picture under two ids (a connection's first page on each leg) is fetched once and kept under both; different pages are not", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB() });
  await keep.ready;
  const { store, calls } = fakeStore({
    tickets: [
      T("leg1", "soon0002", { who: "Mika", from: "TID1:abcd1234" }),
      T("leg2", "soon0001", { who: "Mika", from: "TID1:abcd1234" }),
      T("leg2p2", "soon0001", { who: "Mika", from: "TID1:abcd1234", page: 2 }),
      T("aron2", "soon0001", { who: "Aron", from: "TID1:abcd1234" }),
      T("nosize", "late0001", { who: "Mika", from: "TID1:abcd1234", size: 0 }),
      T("nosize2", "late0001", { who: "Mika", from: "TID1:abcd1234", size: 0, page: 1 }),
    ],
    stops: STOPS,
    answer: (id) => ({ id, mime: "image/png", data: pngData }),
  });
  store.state.me = "Mika";
  await fetchMissing(store, keep, { now: () => NOW12 });
  assert.deepEqual(calls.ids, ["leg1", "leg2p2", "nosize", "nosize2", "aron2"]);
  assert.equal(["leg1", "leg2", "leg2p2", "aron2", "nosize", "nosize2"].every((id) => keep.have(id)), true);
});

// ---------- what a stop's tickets look like ----------

test("ticketKinds and ticketMark: per-person codes, one code, pages, a booking, or nothing", () => {
  const people = ["Mika", "Aron", "Tess"];
  const has = () => true;
  const none = () => false;
  assert.equal(ticketMark({ id: "s" }, [], has), null, "no facts and no pictures: nothing");
  // A number alone is a booking (version 50: the old "ref" kind is gone from stops).
  assert.deepEqual(ticketMark({ id: "s", tkRef: "R1" }, [], has), { kind: "bk", label: "", saved: true, bk: { n: 0, saved: true, ref: "R1", name: "" }, later: "" });
  const three = people.map((who, i) => T("p" + i, "s", { who }));
  assert.deepEqual(ticketMark({ id: "s" }, three, has), { kind: "pp", label: "3 codes", saved: true, bk: null, later: "" });
  assert.deepEqual(ticketMark({ id: "s" }, three, (id) => id !== "p1"), { kind: "pp", label: "3 codes", saved: false, bk: null, later: "" });
  assert.deepEqual(ticketMark({ id: "s" }, [T("o", "s")], none), { kind: "one", label: "1 code", saved: false, bk: null, later: "" });
  assert.deepEqual(ticketMark({ id: "s" }, [T("a", "s", { page: 1 }), T("b", "s", { page: 2 })], has), { kind: "pages", label: "2 pages", saved: true, bk: null, later: "" });
  assert.equal(ticketKinds([T("a", "s", { gone: true })]).kind, null);
  // Only this stop's, and never a removed one.
  assert.equal(ticketMark({ id: "s" }, [T("x", "other")], has), null);
});

test("openOrder (issue #127): mine first, then the code for everyone, then the others in trip order; pages by page; never a booking page or by upload order", () => {
  const people = ["Mika", "Aron", "Tess"];
  const pics = [
    T("bk", "s", { role: "booking" }),
    T("m", "s", { who: "Mika", seat: "Counter 1" }),
    T("all", "s", { who: "" }),
    T("a2", "s", { who: "Aron", page: 2 }),
    T("a1", "s", { who: "Aron", page: 1 }),
    T("t", "s", { who: "Tess" }),
    T("z", "s", { who: "Zed" }),
    T("g", "s", { who: "Aron", gone: true }),
  ];
  const ids = (l) => l.map((t) => t.id);
  for (const list of [pics, pics.slice().reverse()]) {
    assert.deepEqual(ids(openOrder(list, "Aron", people)), ["a1", "a2", "all", "m", "t", "z"], "mine, everyone's, then trip order");
    assert.deepEqual(ids(openOrder(list, "  aron ", people)), ["a1", "a2", "all", "m", "t", "z"], "names match trimmed, in any case");
    // No code of mine: the code for everyone first (what "Show the ticket for all of us" says).
    assert.deepEqual(ids(openOrder(list, "Ken", people)), ["all", "m", "a1", "a2", "t", "z"]);
    assert.deepEqual(ids(openOrder(list, "", people)), ["all", "m", "a1", "a2", "t", "z"], "nobody chosen: nobody's");
  }
  // Only others' codes: trip order; a booking page alone opens nothing.
  assert.deepEqual(ids(openOrder([T("t", "s", { who: "Tess" }), T("m", "s", { who: "Mika" }), T("bk", "s", { role: "booking" })], "Aron", people)), ["m", "t"]);
  assert.deepEqual(openOrder([T("bk", "s", { role: "booking" })], "Aron", people), []);
  // Pages of one PDF for everyone: by page.
  assert.deepEqual(ids(openOrder([T("p2", "s", { page: 2 }), T("bk", "s", { role: "booking", page: 1 }), T("p1", "s", { page: 1 })], "Aron", people)), ["p1", "p2"]);
});

test("whoseOf: mine (my first picture's seat by page, else the booking line's when it is under my name, else none), all, none; holders in trip order", () => {
  const people = ["Mika", "Aron", "Tess"];
  const stop = { id: "s", tkSeat: "Car 7 · 10A–C" };
  // Per-person, one mine: my first page's seat.
  const pp = [T("t", "s", { who: "Tess", seat: "Car 7 · 10C" }), T("a2", "s", { who: "Aron", seat: "Car 9 · 1A", page: 2 }), T("a1", "s", { who: "Aron", seat: "Car 7 · 10B", page: 1 }), T("m", "s", { who: "Mika", seat: "Car 7 · 10A" })];
  assert.deepEqual(whoseOf(stop, pp, "Aron", people), { kind: "mine", seat: "Car 7 · 10B", holders: ["Mika", "Aron", "Tess"], count: 3 });
  // My picture has no seat: the booking line's by lineSeatFor (#170): the group's when it names
  // none of us, said so; mine when it is under my name; never another's.
  const noSeat = [T("a", "s", { who: "Aron" }), T("m", "s", { who: "Mika", seat: "Car 7 · 10A" })];
  assert.equal(whoseOf(stop, noSeat, "Aron", people).seat, "Car 7 · 10A–C, all of us", "a booking under no name: the group's line");
  assert.equal(whoseOf({ ...stop, tkName: "ARON T" }, noSeat, "Aron", people).seat, "Car 7 · 10A–C");
  assert.equal(whoseOf({ ...stop, tkName: "MIKA K" }, noSeat, "Aron", people).seat, "", "the organiser's seat is never on my code");
  assert.equal(whoseOf({ ...stop, tkName: "SMART/MIKA" }, noSeat, "Aron", people).seat, "", "an airline-form name is still the holder's");
  assert.equal(whoseOf({ ...stop, tkName: "K/ARON" }, noSeat, "Aron", people).seat, "Car 7 · 10A–C");
  assert.equal(whoseOf({ ...stop, tkName: "ZED Q" }, noSeat, "Aron", people).seat, "Car 7 · 10A–C, all of us", "a name that is none of us: the group's line");
  assert.equal(whoseOf({ id: "s" }, noSeat, "Aron", people).seat, "");
  assert.equal(whoseOf({ id: "s", tkSeat: "  " }, noSeat, "Aron", people).seat, "");
  // Per-person, none mine, one for everyone: all, with the stop's seat.
  const withAll = [T("m", "s", { who: "Mika" }), T("e", "s", { who: "" })];
  assert.deepEqual(whoseOf(stop, withAll, "Aron", people), { kind: "all", seat: "Car 7 · 10A–C", holders: ["Mika"], count: 1 });
  // Per-person, none mine, none for everyone: none, no seat.
  const others = [T("t", "s", { who: "Tess" }), T("m", "s", { who: "Mika" })];
  assert.deepEqual(whoseOf(stop, others, "Aron", people), { kind: "none", seat: "", holders: ["Mika", "Tess"], count: 2 });
  // One code, or pages: all of us.
  assert.deepEqual(whoseOf(stop, [T("o", "s")], "Aron", people), { kind: "all", seat: "Car 7 · 10A–C", holders: [], count: 0 });
  assert.equal(whoseOf(stop, [T("p1", "s", { page: 1 }), T("p2", "s", { page: 2 })], "Aron", people).kind, "all");
  // Facts only (a booking): nothing is whose; nothing at all: null.
  assert.equal(whoseOf({ id: "s", tkRef: "TEST-1", tkSeat: "Table 4" }, [], "Aron", people), null);
  assert.equal(whoseOf({ id: "s" }, [], "Aron", people), null);
  assert.equal(whoseOf(null, pp, "Aron", people), null);
  // Only this stop's live pictures count.
  assert.equal(whoseOf(stop, [T("x", "other", { who: "Aron" }), T("g", "s", { who: "Aron", gone: true }), ...others], "Aron", people).kind, "none");
  // Nobody chosen (a shared link): nobody's.
  assert.equal(whoseOf(stop, pp, "", people).kind, "none");
  assert.equal(whoseOf(stop, pp, null, people).kind, "none");
  assert.equal(whoseOf(stop, withAll, "", people).kind, "all");
  // Names match trimmed and in any case (as the backend matches a name); a holder is counted once.
  assert.equal(sameName(" Aron ", "aron"), true);
  assert.equal(sameName("", ""), false);
  assert.equal(sameName(null, "Aron"), false);
  assert.deepEqual(whoseOf(stop, [T("a", "s", { who: "aron ", seat: "Car 7 · 10B" }), T("m", "s", { who: "Mika" })], "Aron", people), { kind: "mine", seat: "Car 7 · 10B", holders: ["Mika", "aron "], count: 2 });
  assert.deepEqual(whoseOf(stop, [T("a", "s", { who: "Aron" }), T("b", "s", { who: "ARON", page: 2 })], "Mika", people).holders, ["Aron"]);
  // A holder not among the people stands after them, by name.
  assert.deepEqual(whoseOf(stop, [T("z", "s", { who: "Zed" }), T("b", "s", { who: "Bea" }), T("t", "s", { who: "Tess" })], "Mika", people).holders, ["Tess", "Bea", "Zed"]);
});

// ---------- a ticket or a booking (version 50, 1A) ----------

test("isBooking: only a stop's picture marked booking; a stay's never", () => {
  assert.equal(isBooking(T("a", "s", { role: "booking" })), true);
  assert.equal(isBooking(T("a", "s")), false);
  assert.equal(isBooking(T("a", "s", { role: "" })), false);
  assert.equal(isBooking({ id: "a", stay: "y", role: "booking" }), false);
  assert.equal(isBooking(null), false);
});

test("ticketKinds counts only tickets: booking pages are not codes", () => {
  const list = [T("b1", "s", { role: "booking" }), T("b2", "s", { role: "booking", page: 2 }), T("t", "s", { who: "Mika" })];
  assert.deepEqual([ticketKinds(list).kind, ticketKinds(list).label, ticketKinds(list).list.map((t) => t.id)], ["pp", "1 code", ["t"]]);
  assert.equal(ticketKinds([T("b1", "s", { role: "booking" })]).kind, null);
});

test("bookingOf: pictures only, facts only, ticket and booking, ticket and facts (none), nothing (none)", () => {
  const has = () => true;
  const pages = [T("b2", "s", { role: "booking", page: 2 }), T("b1", "s", { role: "booking", page: 1 })];
  assert.deepEqual(bookingOf({ id: "s" }, pages, has), { n: 2, saved: true, ref: "", name: "" });
  assert.deepEqual(bookingOf({ id: "s" }, pages, (id) => id !== "b2"), { n: 2, saved: false, ref: "", name: "" });
  assert.deepEqual(bookingOf({ id: "s", tkRef: " TEST-1230 ", tkName: "SAM " }, [], has), { n: 0, saved: true, ref: "TEST-1230", name: "SAM" });
  assert.deepEqual(bookingOf({ id: "s", tkRef: "TEST-3001" }, [T("t", "s"), T("b", "s", { role: "booking", page: 2 })], has), { n: 1, saved: true, ref: "TEST-3001", name: "" });
  assert.equal(bookingOf({ id: "s", tkRef: "TEST-3001" }, [T("t", "s")], has), null, "a ticket with facts: the facts are on the stub");
  assert.equal(bookingOf({ id: "s" }, [], has), null);
  assert.equal(bookingOf({ id: "s" }, [T("t", "s")], has), null);
  // Only this stop's live pages.
  assert.equal(bookingOf({ id: "s" }, [T("b", "other", { role: "booking" }), T("g", "s", { role: "booking", gone: true })], has), null);
  assert.equal(bookingOf(null, pages, has), null);
});

test("ticketMark: a booking alone is kind bk (with and without pages, saved or not); with a ticket it rides along", () => {
  const has = () => true;
  const none = () => false;
  assert.deepEqual(ticketMark({ id: "s" }, [T("b1", "s", { role: "booking" })], has), { kind: "bk", label: "1 page", saved: true, bk: { n: 1, saved: true, ref: "", name: "" }, later: "" });
  assert.deepEqual(ticketMark({ id: "s", tkRef: "R" }, [T("b1", "s", { role: "booking" }), T("b2", "s", { role: "booking", page: 2 })], none), { kind: "bk", label: "2 pages", saved: false, bk: { n: 2, saved: false, ref: "R", name: "" }, later: "" });
  assert.deepEqual(ticketMark({ id: "s", tkRef: "TEST6K" }, [], none), { kind: "bk", label: "", saved: true, bk: { n: 0, saved: true, ref: "TEST6K", name: "" }, later: "" });
  const both = ticketMark({ id: "s", tkRef: "TEST-3001" }, [T("t", "s", { who: "Mika" }), T("b", "s", { role: "booking", page: 2 })], (id) => id === "t");
  assert.deepEqual(both, { kind: "pp", label: "1 code", saved: true, bk: { n: 1, saved: false, ref: "TEST-3001", name: "" }, later: "" }, "the ticket's saved is its own pictures'");
});

test("whoseOf: a booking beside per-person codes changes nothing; a booking alone or facts alone is nobody's", () => {
  const people = ["Mika", "Aron", "Tess"];
  const pp = [T("m", "s", { who: "Mika" }), T("a", "s", { who: "Aron" })];
  const plain = whoseOf({ id: "s" }, pp, "Aron", people);
  assert.deepEqual(whoseOf({ id: "s" }, [...pp, T("b", "s", { role: "booking", page: 2 })], "Aron", people), plain);
  // A booking page for everyone is not "a code for all of us".
  assert.equal(whoseOf({ id: "s" }, [T("m", "s", { who: "Mika" }), T("b", "s", { role: "booking" })], "Aron", people).kind, "none");
  assert.equal(whoseOf({ id: "s" }, [T("b", "s", { role: "booking" })], "Aron", people), null);
  assert.equal(whoseOf({ id: "s", tkRef: "R" }, [], "Aron", people), null);
});

test("ticketMark: a real ticket still to come, alone or with a booking; gone once a ticket picture exists; only the three values", () => {
  const has = () => true;
  assert.deepEqual(ticketMark({ id: "s", tkLater: "boarding" }, [], has), { kind: "bk", label: "", saved: true, bk: null, later: "boarding" }, "alone: still a mark, so the trip check does not call it ticketless");
  assert.deepEqual(ticketMark({ id: "s", tkLater: "boarding", tkRef: "TEST6K" }, [T("b", "s", { role: "booking" })], has), { kind: "bk", label: "1 page", saved: true, bk: { n: 1, saved: true, ref: "TEST6K", name: "" }, later: "boarding" });
  assert.deepEqual(ticketMark({ id: "s", tkLater: "pickup", tkRef: "R" }, [], has).later, "pickup");
  const withTicket = ticketMark({ id: "s", tkLater: "boarding" }, [T("t", "s")], has);
  assert.deepEqual([withTicket.kind, withTicket.later], ["one", ""], "a ticket picture: read as any ticketed stop, tkLater ignored");
  assert.equal(ticketMark({ id: "s", tkLater: "soon" }, [], has), null);
  assert.equal(ticketMark({ id: "s", tkLater: "" }, [], has), null);
});

// ---------- the store ----------

const KEY = "test-key";
function memStorage(init = {}) {
  const map = new Map(Object.entries(init));
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, String(v)); } };
}
function phone({ fake, storage, ticketData = async () => null, afterLoad } = {}) {
  fake = fake || createFakeBackend({ ...PLAN });
  storage = storage || memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const net = { offline: false, sent: [], override: null, lose: new Set() };
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    net.sent.push(body);
    if (net.offline) throw new TypeError("Failed to fetch");
    const env = (net.override && net.override(body)) || (await fake(body));
    if (net.lose.has(body.action)) throw new TypeError("Load failed");
    return { ok: true, status: 200, text: async () => JSON.stringify(env) };
  };
  const api = createApi({ url: "https://example.test/exec", getKey: () => storage.getItem("mat.key"), getActor: () => storage.getItem("mat.me"), fetchImpl });
  const store = createStore({ api, storage, now: () => NOW12, wait: async () => {}, ticketData, afterLoad });
  return { fake, storage, net, store };
}
const picture = (over = {}) => ({ stop: "planstop1203", who: "", seat: "", page: 1, mime: "image/png", w: 10, h: 10, data: pngData, ...over });

test("store: tickets and ticketsReady come from load; before migrate there are none and ticketsReady is false", async () => {
  const p = phone();
  await p.store.boot();
  assert.equal(p.store.state.ticketsReady, true);
  assert.deepEqual(p.store.state.tickets, []);
  const old = phone({ fake: createFakeBackend({ ...PLAN, missingTabs: ["Tickets", "TicketData"] }) });
  await old.store.boot();
  assert.equal(old.store.state.ticketsReady, false);
  assert.deepEqual(old.store.state.tickets, []);
});

test("store: afterLoad runs after every load that answered, never after one that did not", async () => {
  let n = 0;
  const p = phone({ afterLoad: () => { n++; } });
  await p.store.boot();
  assert.equal(n, 1);
  p.net.offline = true;
  await p.store.refresh();
  assert.equal(n, 1);
  p.net.offline = false;
  await p.store.refresh();
  assert.equal(n, 2);
});

test("store: addTicket shows it at once, sends it, and says how it went", async () => {
  const p = phone();
  await p.store.boot();
  const token = p.store.addTicket(picture({ who: "Aron" }));
  const id = p.store.state.tickets[0].id;
  assert.equal(p.store.state.tickets[0].pending, true);
  assert.equal(p.store.busy(), true);
  const out = await p.store.ticketOutcome(token);
  assert.equal(out.saved, true);
  await p.store.idle();
  assert.equal(p.store.state.tickets[0].pending, undefined);
  assert.equal(p.fake.tables.Tickets[0].id, id);
  assert.equal(p.fake.tables.Tickets[0].who, "Aron");
});

test("store: with no signal a picture waits on the phone; mat.queue never holds its data; it is sent later from the keep", async () => {
  const kept = new Map();
  const p = phone({ ticketData: async (id) => kept.get(id) || null });
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev(); // the phone learns there is no signal
  const token = p.store.addTicket(picture());
  const id = p.store.state.tickets[0].id;
  kept.set(id, pngData);
  const out = await p.store.ticketOutcome(token);
  assert.equal(out.saved, false);
  assert.equal(out.reason, "queued");
  const q = p.storage.getItem("mat.queue");
  assert.ok(q.includes(id));
  assert.equal(q.includes(pngData), false);
  // The app is closed and opened again, with signal: the queue sends it, data from the keep.
  const again = phone({ fake: p.fake, storage: p.storage, ticketData: async (i) => kept.get(i) || null });
  await again.store.boot();
  await again.store.idle();
  assert.equal(again.fake.tables.Tickets.length, 1);
  assert.equal((await again.fake({ key: KEY, action: "ticket", args: { id } })).data.data, pngData);
  assert.equal(JSON.parse(again.storage.getItem("mat.queue")).length, 0);
});

test("store: a queued picture whose data the phone lost is dropped with a sentence, not sent empty", async () => {
  const p = phone();
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  p.store.addTicket(picture());
  const again = phone({ fake: p.fake, storage: p.storage, ticketData: async () => null });
  await again.store.boot();
  await again.store.idle();
  assert.equal(again.fake.tables.Tickets.length, 0);
  assert.equal(again.net.sent.some((b) => b.action === "addTicket"), false);
  assert.match(again.store.state.notice || "", /picture/);
  assert.deepEqual(again.store.state.tickets, []);
});

// An IndexedDB whose open can be made to hang (a slow start, or one that never opens), counting opens.
function hangable(idb = fakeIndexedDB()) {
  const realOpen = idb.open.bind(idb);
  const h = { idb, hang: false, opens: 0 };
  idb.open = (...args) => {
    h.opens++;
    return h.hang ? { result: null, error: null, onsuccess: null, onerror: null, onblocked: null, onupgradeneeded: null } : realOpen(...args);
  };
  return h;
}
const dinner = { day: "2037-12-11", title: "Dinner", amount: 14500, currency: "JPY", paidBy: "Mika", split: ["Mika", "Aron", "Tess"], splitMode: "equal", splitVals: [], note: "", kind: "" };
// The add as the views make it: into the keep first, the store told once it is in a lasting keep.
async function addKept(p, keep) {
  const id = "pic" + Math.random().toString(36).slice(2, 10);
  const put = keep.put(id, new Blob([Buffer.from(pngData, "base64")], { type: "image/png" }));
  const token = p.store.addTicket(picture({ id }), { kept: put.then((ok) => ok === true && keep.lasting) });
  assert.equal((await p.store.ticketOutcome(token)).reason, "queued");
  await put;
  await new Promise((r) => setTimeout(r, 0));
  return id;
}
const queued = (storage) => JSON.parse(storage.getItem("mat.queue") || "[]").filter((q) => q.ticket);

test("store: a waiting picture that reached a lasting keep is not lost when the keep does not open at the next start: it waits, the rest still go, and it goes up once the keep answers", async () => {
  const disk = hangable();
  const first = createKeep({ indexedDB: disk.idb });
  await first.ready;
  const p = phone({ ticketData: readKept(first) });
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  const id = await addKept(p, first);
  assert.deepEqual(queued(p.storage).map((q) => [q.ticket.id, q.kept]), [[id, true]], "noted as kept in mat.queue");
  p.store.addExpense(dinner);
  // The next start: signal, but the keep's open never answers.
  disk.hang = true;
  let t = 0;
  const keep = createKeep({ indexedDB: disk.idb, openWaitMs: 20, now: () => t });
  const again = phone({ fake: p.fake, storage: p.storage, ticketData: readKept(keep) });
  await again.store.boot();
  await again.store.idle();
  assert.equal(again.fake.tables.Tickets.length, 0, "not sent without its data");
  assert.equal(again.net.sent.some((b) => b.action === "addTicket"), false);
  assert.equal(again.store.state.notice, null, "not said to be lost");
  assert.ok(again.store.state.tickets.some((x) => x.id === id && x.pending), "still waiting on the screen");
  assert.equal(queued(again.storage).length, 1, "still in mat.queue");
  assert.ok(again.fake.tables.Expenses.some((e) => e.title === "Dinner"), "the line queued after it still went up");
  // The keep answers again (past the reopen pause): the next contact sends it with its picture.
  disk.hang = false;
  t += 61000;
  await again.store.checkRev();
  await again.store.idle();
  assert.equal(again.fake.tables.Tickets.length, 1);
  assert.equal((await again.fake({ key: KEY, action: "ticket", args: { id } })).data.data, pngData);
  assert.equal(queued(again.storage).length, 0);
});

test("store: a waiting picture that only ever was in memory (an IndexedDB that never opens) is said lost once at the next start, not left waiting", async () => {
  const disk = hangable();
  disk.hang = true;
  const first = createKeep({ indexedDB: disk.idb, openWaitMs: 20 });
  await first.ready;
  assert.equal(first.lasting, false);
  const p = phone({ ticketData: readKept(first) });
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  const id = await addKept(p, first);
  assert.deepEqual(queued(p.storage).map((q) => [q.ticket.id, q.kept]), [[id, false]], "noted as not kept");
  const keep = createKeep({ indexedDB: disk.idb, openWaitMs: 20 });
  const again = phone({ fake: p.fake, storage: p.storage, ticketData: readKept(keep) });
  await again.store.boot();
  await again.store.idle();
  assert.match(again.store.state.notice || "", /lost on this phone/);
  assert.equal(again.store.outbox().unsent, 0);
  assert.equal(queued(again.storage).length, 0);
  assert.equal(again.net.sent.some((b) => b.action === "addTicket"), false);
  // Once only.
  again.store.clearNotice();
  await again.store.checkRev();
  await again.store.idle();
  assert.equal(again.store.state.notice, null);
});

test("store: a waiting picture queued before kept was noted (no kept in mat.queue) is read as kept: it waits for a keep that does not open", async () => {
  const disk = hangable();
  const first = createKeep({ indexedDB: disk.idb });
  await first.ready;
  const p = phone({ ticketData: readKept(first) });
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  const id = await addKept(p, first);
  const old = JSON.parse(p.storage.getItem("mat.queue")).map((q) => {
    const c = { ...q };
    delete c.kept;
    return c;
  });
  p.storage.setItem("mat.queue", JSON.stringify(old));
  disk.hang = true;
  const keep = createKeep({ indexedDB: disk.idb, openWaitMs: 20 });
  const again = phone({ fake: p.fake, storage: p.storage, ticketData: readKept(keep) });
  await again.store.boot();
  await again.store.idle();
  assert.equal(again.store.state.notice, null);
  assert.ok(again.store.state.tickets.some((x) => x.id === id && x.pending));
  assert.equal(queued(again.storage).length, 1);
});

test("readKept (the app's ticketData): the data from a working keep; null when it does not have it; an open that answered late is tried again; still not open, it rejects; no IndexedDB at all, null", async () => {
  const disk = hangable();
  const first = createKeep({ indexedDB: disk.idb });
  await first.ready;
  assert.equal(await first.put("a", new Blob([Buffer.from(pngData, "base64")], { type: "image/png" })), true);
  assert.equal(await readKept(first)("a"), pngData);
  assert.equal(await readKept(first)("zz"), null, "a working keep without it: lost");
  // A slow start: the first open does not answer in time, the reopen does.
  disk.hang = true;
  const late = createKeep({ indexedDB: disk.idb, openWaitMs: 20 });
  await late.ready;
  assert.equal(late.lasting, false);
  disk.hang = false;
  assert.equal(await readKept(late)("a"), pngData);
  assert.equal(late.lasting, true);
  // An open that never answers: rejects (the picture may be in it).
  disk.hang = true;
  const hung = createKeep({ indexedDB: disk.idb, openWaitMs: 20 });
  await assert.rejects(readKept(hung)("a"), /not open/);
  // No IndexedDB at all: nothing can be kept, so it is missing.
  const none = createKeep({ indexedDB: undefined });
  assert.equal(none.none, true);
  assert.equal(await readKept(none)("a"), null);
});

test("keep.reopen: after one that did not open, none for a minute, so waiting pictures do not each wait 3 s nor pile up open requests; then it tries again", async () => {
  const disk = hangable();
  disk.hang = true;
  let t = 1000;
  const keep = createKeep({ indexedDB: disk.idb, openWaitMs: 20, now: () => t });
  await keep.ready;
  assert.equal(disk.opens, 1);
  const read = readKept(keep);
  for (const id of ["a", "b", "c"]) await assert.rejects(read(id));
  assert.equal(disk.opens, 2, "one reopen for three pictures");
  t += 59000;
  await assert.rejects(read("a"));
  assert.equal(disk.opens, 2, "still within the pause");
  t += 2000;
  disk.hang = false;
  assert.equal(await read("a"), null, "tried again after the pause; open, and it does not have it");
  assert.equal(disk.opens, 3);
  assert.equal(keep.lasting, true);
});

test("store: a refused picture says the backend's reason through its outcome and is gone from the screen", async () => {
  const p = phone();
  await p.store.boot();
  const token = p.store.addTicket(picture({ mime: "image/jpeg" })); // PNG bytes called a JPEG
  const out = await p.store.ticketOutcome(token);
  assert.deepEqual([out.saved, out.reason], [false, "refused"]);
  assert.match(out.message, /couldn’t be used/);
  await p.store.idle();
  assert.deepEqual(p.store.state.tickets, []);
  assert.equal(p.store.state.notice, null);
});

test("store: removeTicket goes at once with Undo on the bar; Undo brings it back", async () => {
  const p = phone();
  await p.store.boot();
  const t = await p.store.ticketOutcome(p.store.addTicket(picture()));
  await p.store.idle();
  const id = t.item.id;
  const token = p.store.removeTicket(id);
  assert.equal(p.store.state.tickets.find((x) => x.id === id).gone, true);
  await p.store.idle();
  assert.equal(p.fake.tables.Tickets[0].gone, "yes");
  assert.equal(p.store.state.lastChange.kind, "ticket");
  await p.store.undo(token);
  await p.store.idle();
  assert.equal(p.fake.tables.Tickets[0].gone, "");
  assert.notEqual(p.store.state.tickets.find((x) => x.id === id).gone, true);
});

test("store: a picture added as a booking page is sent so, and survives the queue and a reload; a stay's is never marked", async () => {
  const kept = new Map();
  const p = phone({ ticketData: async (id) => kept.get(id) || null });
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  const token = p.store.addTicket(picture({ role: "booking" }));
  const id = p.store.state.tickets[0].id;
  kept.set(id, pngData);
  assert.equal(p.store.state.tickets[0].role, "booking", "shown at once as a booking");
  assert.equal((await p.store.ticketOutcome(token)).reason, "queued");
  assert.equal(JSON.parse(p.storage.getItem("mat.queue"))[0].ticket.role, "booking", "the queue keeps the kind");
  const again = phone({ fake: p.fake, storage: p.storage, ticketData: async (i) => kept.get(i) || null });
  await again.store.boot();
  assert.equal(again.store.state.tickets.find((t) => t.id === id).role, "booking", "after a reload, before it is sent");
  await again.store.idle();
  assert.equal(again.fake.tables.Tickets[0].role, "booking");
  assert.equal(again.store.state.tickets.find((t) => t.id === id).role, "booking");
  // On a stay: no role sent.
  const sent = again.net.sent.length;
  await again.store.ticketOutcome(again.store.addTicket(picture({ stop: "", stay: "planstay0001", role: "booking" })));
  const add = again.net.sent.slice(sent).find((b) => b.action === "addTicket");
  assert.equal("role" in add.args.ticket, false);
});

test("store: setTicketRole is shown at once, sent as an edit with its line on the bar, and Undo puts it back", async () => {
  const p = phone();
  await p.store.boot();
  const t = await p.store.ticketOutcome(p.store.addTicket(picture()));
  await p.store.idle();
  const id = t.item.id;
  const token = p.store.setTicketRole(id, "booking");
  assert.equal(p.store.state.tickets.find((x) => x.id === id).role, "booking", "optimistic");
  assert.equal(p.store.state.lastChange.kind, "ticket");
  assert.equal(p.store.state.lastChange.action, "edit");
  assert.equal(changeText(p.store.state.lastChange), "Made a booking.");
  await p.store.idle();
  assert.deepEqual(p.net.sent.filter((b) => b.action === "setTicketRole").map((b) => b.args), [{ id, role: "booking" }]);
  assert.equal(p.fake.tables.Tickets[0].role, "booking");
  assert.equal(p.store.state.tickets.find((x) => x.id === id).role, "booking");
  await p.store.undo(token);
  await p.store.idle();
  assert.equal(p.fake.tables.Tickets[0].role, "");
  assert.notEqual(p.store.state.tickets.find((x) => x.id === id).role, "booking");
  assert.equal(p.fake.tables.Tickets[0].gone, "", "undo leaves it on the stop");
  // Back to a ticket, and with no signal it is rolled back like any edit.
  await p.store.idle();
  p.store.setTicketRole(id, "");
  await p.store.idle();
  assert.equal(changeText({ kind: "ticket", action: "edit", item: { role: "" } }), "Made a ticket.");
  p.net.offline = true;
  p.store.setTicketRole(id, "booking");
  await p.store.idle();
  assert.notEqual(p.store.state.tickets.find((x) => x.id === id).role, "booking", "not saved: shown as it was");
  assert.equal(p.fake.tables.Tickets[0].role, "");
});

test("store: Undo of Made a booking shows a ticket at once, before the backend answers (review I2)", async () => {
  const p = phone();
  await p.store.boot();
  const t = await p.store.ticketOutcome(p.store.addTicket(picture()));
  await p.store.idle();
  const id = t.item.id;
  const token = p.store.setTicketRole(id, "booking");
  await p.store.idle();
  assert.equal(p.store.state.tickets.find((x) => x.id === id).role, "booking");
  const undoing = p.store.undo(token); // not awaited: the reply has not come yet
  assert.notEqual(p.store.state.tickets.find((x) => x.id === id).role, "booking", "a ticket again while Undo is in flight");
  await undoing;
  await p.store.idle();
  assert.equal(p.fake.tables.Tickets[0].role, "");
});

test("store: a lost reply on a role change, either way, then Undo: it landed, so Undo undoes it (review I6)", async () => {
  for (const [from, to] of [["", "booking"], ["booking", ""]]) {
    const p = phone();
    await p.store.boot();
    const t = await p.store.ticketOutcome(p.store.addTicket(picture(from ? { role: from } : {})));
    await p.store.idle();
    const id = t.item.id;
    p.net.lose.add("setTicketRole");
    const token = p.store.setTicketRole(id, to);
    await p.store.idle();
    p.net.lose.delete("setTicketRole");
    assert.equal(p.fake.tables.Tickets[0].role, to, "the write landed");
    await p.store.undo(token);
    await p.store.idle();
    assert.doesNotMatch(p.store.state.notice || "", /undo/i, "Undo is not said to have failed");
    assert.equal(p.fake.tables.Tickets[0].role, from, "undone on the backend (" + JSON.stringify(from) + " → " + JSON.stringify(to) + ")");
  }
});

test("store: setTicketRole on a picture whose add is still waiting sends nothing (review M1)", async () => {
  const p = phone();
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  p.store.addTicket(picture());
  const id = p.store.state.tickets[0].id;
  assert.equal(p.store.setTicketRole(id, "booking"), null);
  assert.notEqual(p.store.state.tickets[0].role, "booking");
  assert.equal(p.net.sent.some((b) => b.action === "setTicketRole"), false);
});

test("store: fetchTicket asks the backend for one picture's data", async () => {
  const p = phone();
  await p.store.boot();
  const t = await p.store.ticketOutcome(p.store.addTicket(picture()));
  const got = await p.store.fetchTicket(t.item.id);
  assert.deepEqual(got, { id: t.item.id, mime: "image/png", data: pngData });
});

test("the undo bar's words for a ticket picture", () => {
  assert.equal(changeText({ kind: "ticket", action: "add", item: {} }), "Added a ticket picture.");
  assert.equal(changeText({ kind: "ticket", action: "remove", item: {} }), "Removed a ticket picture.");
  assert.equal(changeText({ kind: "ticket", action: "undo", item: {} }), "Undone.");
});

test("pdf.js is not in the offline shell, and is the pinned build with its licence beside it", async () => {
  const fs = await import("node:fs");
  const sw = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  assert.equal(/vendor\//.test(sw.match(/const SHELL = \[([\s\S]*?)\];/)[1]), false);
  assert.match(sw, /"js\/tickets.js"/);
  for (const f of ["pdf.min.mjs", "pdf.worker.min.mjs", "LICENSE"]) assert.ok(fs.existsSync(new URL("../vendor/pdfjs/" + f, import.meta.url)), f);
  assert.match(fs.readFileSync(new URL("../vendor/pdfjs/LICENSE", import.meta.url), "utf8"), /Apache License/);
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(JSON.stringify(pkg).includes("pdfjs"), false, "not a dependency");
});

// ---------- the merge with version 28: a refused key and Forget take every picture off ----------

test("keep.wipe: every picture off the phone, the database deleted; a put begun before it never lands; usable after", async () => {
  const idb = fakeIndexedDB();
  const keep = createKeep({ indexedDB: idb });
  await keep.ready;
  await keep.put("a", blobOf(PNG, 10, "image/png"));
  const before = keep.gen;
  let told = 0;
  keep.subscribe(() => told++);
  await keep.wipe();
  assert.equal(keep.have("a"), false);
  assert.equal(await keep.get("a"), null);
  assert.equal(idb.deleted, 1);
  assert.equal(idb.data.size, 0);
  assert.ok(told >= 1);
  assert.equal(await keep.put("late", blobOf(PNG, 10), { gen: before }), false, "a reply from before the wipe is not kept");
  assert.equal(keep.have("late"), false);
  // C2 V-3: nothing is kept while wiped, not even in memory; a new link (restart) makes it usable again.
  assert.equal(await keep.put("b", blobOf(PNG, 10)), false, "refused while wiped");
  assert.equal(keep.have("b"), false);
  await keep.restart();
  assert.equal(await keep.put("b", blobOf(PNG, 10)), true);
  assert.equal(keep.have("b"), true);
});

test("C2 V-3: a keep wiped with no IndexedDB at all (memory only) refuses a put until restart", async () => {
  const keep = createKeep({ indexedDB: null });
  await keep.ready;
  assert.equal(await keep.put("a", blobOf(PNG, 10)), true);
  await keep.wipe({ memoryOnly: true });
  assert.equal(await keep.put("b", blobOf(PNG, 10)), false);
  assert.deepEqual(keep.ids(), []);
  keep.restart();
  assert.equal(await keep.put("c", blobOf(PNG, 10)), true);
});

test("a fetch on its way when the phone is wiped keeps nothing", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB() });
  await keep.ready;
  let release;
  const gate = new Promise((r) => { release = r; });
  const { store } = fakeStore({ tickets: [T("t1", "soon0001")], stops: STOPS, answer: async (id) => { await gate; return { id, mime: "image/png", data: pngData }; } });
  const run = fetchMissing(store, keep, { now: () => NOW12 });
  await new Promise((r) => setTimeout(r, 5));
  await keep.wipe();
  release();
  await run;
  assert.equal(keep.have("t1"), false);
});

test("I3 (merged here): an IndexedDB that never answers is given up on; pictures are kept in memory", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB({ hangs: true }), openWaitMs: 30 });
  const t0 = Date.now();
  await keep.ready;
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(keep.lasting, false);
  assert.equal(await keep.put("a", blobOf(PNG, 10)), true);
  assert.equal(keep.have("a"), true);
  await keep.wipe();
  assert.equal(keep.have("a"), false);
});

test("store: a refused key takes every waiting picture out of mat.queue, and keeps the person's own lines", async () => {
  const p = phone();
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  p.store.addTicket(picture());
  p.store.addExpense({ day: "2037-12-12", title: "Tea", amount: 500, currency: "JPY", paidBy: "Mika", split: ["Mika", "Aron", "Tess"] });
  const q0 = JSON.parse(p.storage.getItem("mat.queue"));
  assert.equal(q0.length, 2);
  p.fake.props.TRIP_KEY = "another-key";
  p.net.offline = false;
  // A refusal is believed a minute after the first (KEY_DOUBTED): the first came a minute ago.
  p.storage.setItem("mat.keyDoubt", String(NOW12 - KEY_DOUBT_MS));
  await p.store.checkRev();
  assert.equal(p.store.state.status, "nokey");
  const q = JSON.parse(p.storage.getItem("mat.queue") || "[]");
  assert.equal(q.some((e) => e.ticket), false, "no picture is kept");
  assert.equal(q.some((e) => e.expense), true, "the person's own line is kept");
  assert.deepEqual(p.store.state.tickets, []);
});

test("the You setting: every picture by default, only when opened on a choice; anything odd reads as the default", () => {
  const mem = memStorage();
  assert.equal(fetchMode(mem), "all");
  assert.equal(fetchesAll(mem), true);
  setFetchMode("open", mem);
  assert.equal(mem.getItem("mat.tixFetch"), "open");
  assert.equal(fetchesAll(mem), false);
  mem.setItem("mat.tixFetch", "sometimes");
  assert.equal(fetchMode(mem), "all");
  const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(fetchMode(broken), "all");
  setFetchMode("open", broken);
});

// ---------- fix round 1 (phone) ----------
test("I1: a waiting picture that meets a busy trip sheet stays waiting, and goes up on the next try", async () => {
  const kept = new Map();
  const p = phone({ ticketData: async (id) => kept.get(id) || null });
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  const token = p.store.addTicket(picture());
  const id = p.store.state.tickets[0].id;
  kept.set(id, pngData);
  assert.equal((await p.store.ticketOutcome(token)).reason, "queued");
  p.net.offline = false;
  p.net.override = (body) => (body.action === "addTicket" ? { ok: false, error: "busy", message: "Someone else is saving right now. Try again in a moment." } : null);
  await p.store.flush();
  await p.store.idle();
  assert.equal(p.store.state.tickets.length, 1, "still on the screen");
  assert.equal(p.store.state.tickets[0].pending, true);
  assert.ok(p.storage.getItem("mat.queue").includes(id), "still waiting on the phone");
  assert.equal(p.fake.tables.Tickets.length, 0);
  p.net.override = null;
  await p.store.flush();
  await p.store.idle();
  assert.equal(p.fake.tables.Tickets.length, 1);
  assert.equal(p.store.state.tickets[0].pending, undefined);
});
test("I2: a full phone does not fetch the same picture again at once (it backs off as for a broken one)", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB({ fullAfter: 0 }) });
  await keep.ready;
  const { store, calls } = fakeStore({ tickets: [T("t1", "soon0001")], stops: STOPS, answer: (id) => ({ id, mime: "image/png", data: pngData }) });
  await fetchMissing(store, keep, { now: () => NOW12 });
  assert.equal(calls.ids.length, 1);
  await fetchMissing(store, keep, { now: () => NOW12 + 20000 });
  await fetchMissing(store, keep, { now: () => NOW12 + 40000 });
  assert.equal(calls.ids.length, 1, "not again every 20 seconds");
  await fetchMissing(store, keep, { now: () => NOW12 + 11 * 60 * 1000 });
  assert.equal(calls.ids.length, 2);
});
test("I5: a picture whose reply was lost, with its data gone from the phone, is resent without data and found landed", async () => {
  const p = phone({ ticketData: async () => null });
  await p.store.boot();
  p.net.lose.add("addTicket");
  const token = p.store.addTicket(picture());
  const id = p.store.state.tickets[0].id;
  assert.equal((await p.store.ticketOutcome(token)).reason, "queued");
  assert.equal(p.fake.tables.Tickets.length, 1, "it did land");
  // The app is opened again: the data is no longer in memory, and not in the keep either.
  p.net.lose.clear();
  const again = phone({ fake: p.fake, storage: p.storage, ticketData: async () => null });
  await again.store.boot();
  await again.store.idle();
  const sent = again.net.sent.filter((b) => b.action === "addTicket");
  assert.equal(sent.length, 1);
  assert.equal("data" in sent[0].args.ticket, false, "resent without data");
  assert.equal(again.store.state.notice, null, "not said lost: it is on the trip");
  assert.deepEqual(again.store.state.tickets.map((t) => t.id), [id]);
  assert.equal(JSON.parse(again.storage.getItem("mat.queue")).length, 0);
});
test("I5: undoing a picture whose reply was lost, with its data gone, still undoes it on the trip sheet", async () => {
  const p = phone({ ticketData: async () => null });
  await p.store.boot();
  p.net.lose.add("addTicket");
  const token = p.store.addTicket(picture());
  await p.store.ticketOutcome(token);
  assert.equal(p.fake.tables.Tickets.length, 1);
  // Undo before any reply came: the add must be resent (no data here) and then undone.
  const again = phone({ fake: p.fake, storage: p.storage, ticketData: async () => null });
  p.net.lose.clear();
  await p.store.undo(token);
  await p.store.idle();
  await again.store.boot();
  await again.store.idle();
  assert.equal(p.fake.tables.Tickets[0].gone, "yes", "the picture taken back is gone from the stop");
});
test("I5: a waiting picture that never left, with its data gone, is dropped with a sentence", async () => {
  const p = phone({ ticketData: async () => null });
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  p.store.addTicket(picture());
  const again = phone({ fake: p.fake, storage: p.storage, ticketData: async () => null });
  await again.store.boot();
  await again.store.idle();
  assert.equal(again.net.sent.some((b) => b.action === "addTicket"), false);
  assert.match(again.store.state.notice || "", /lost on this phone/);
});
test("minor 12: an undo refused by the trip sheet shows its own reason", async () => {
  const p = phone();
  await p.store.boot();
  const t = await p.store.ticketOutcome(p.store.addTicket(picture()));
  await p.store.idle();
  const token = p.store.removeTicket(t.item.id);
  await p.store.idle();
  p.net.override = (body) => (body.action === "undo" ? { ok: false, error: "bad_input", message: "A stop can hold at most 8 ticket pictures." } : null);
  await p.store.undo(token);
  await p.store.idle();
  assert.equal(p.store.state.notice, "A stop can hold at most 8 ticket pictures.");
});

test("minor 4: after a load, pictures no longer on the trip (removed, refused) come off the phone; those shown stay", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB() });
  await keep.ready;
  for (const id of ["live", "gone", "refused", "mine"]) await keep.put(id, blobOf(PNG, 10));
  const s = { ticketsReady: true, tickets: [T("live", "soon0001"), T("gone", "soon0001", { gone: true }), T("mine", "soon0001", { pending: true })] };
  await pruneKeep({ state: s }, keep);
  assert.deepEqual(keep.ids().sort(), ["live", "mine"]);
  // Before migrate (or a load that did not say), nothing is taken off.
  await pruneKeep({ state: { ticketsReady: false, tickets: [] } }, keep);
  assert.deepEqual(keep.ids().sort(), ["live", "mine"]);
});

test("minor 6: a picture whose stop is removed or not on the plan is not fetched", () => {
  const s = { trip: { tz: "Asia/Tokyo" }, stops: [...STOPS, { id: "gone0001", date: "2037-12-12", time: "11:00", deleted: true }], tickets: [T("a", "soon0001"), T("b", "gone0001"), T("c", "nowhere1")] };
  assert.deepEqual(fetchOrder(s, NOW12).map((t) => t.id), ["a"]);
});


test("N1: after a wipe no database exists and none is opened again in that visit; a new link opens it afresh", async () => {
  const idb = fakeIndexedDB();
  const keep = createKeep({ indexedDB: idb });
  await keep.ready;
  await keep.put("a", blobOf(PNG, 10, "image/png"));
  assert.equal(idb.exists, true);
  assert.equal(idb.opens, 1);
  await keep.wipe();
  await keep.wipe(); // a refused key and Forget can both wipe
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(idb.exists, false, "Forget's delete is not undone by an empty database");
  assert.equal(idb.opens, 1, "not opened again");
  assert.equal(idb.db.closed >= 1, true, "the open connection was closed before the delete");
  assert.equal(keep.have("a"), false);
  await keep.restart();
  assert.equal(idb.opens, 2);
  assert.equal(keep.lasting, true);
  assert.equal(await keep.put("b", blobOf(PNG, 10, "image/png")), true);
});

test("N1: a connection told of a version change (a deletion by someone else) closes itself", async () => {
  const idb = fakeIndexedDB();
  const keep = createKeep({ indexedDB: idb });
  await keep.ready;
  assert.equal(typeof idb.db.onversionchange, "function");
  idb.db.onversionchange();
  assert.equal(idb.db.closed, 1);
  assert.equal(keep.lasting, false);
});

test("N2: switching to Only when I open one stops a running pass at the next picture", async () => {
  const keep = createKeep({ indexedDB: fakeIndexedDB() });
  await keep.ready;
  const mem = memStorage();
  let n = 0;
  const { store, calls } = fakeStore({
    tickets: [T("t1", "soon0002"), T("t2", "soon0001"), T("t3", "late0001"), T("t4", "past0001")],
    stops: STOPS,
    answer: (id) => {
      if (++n === 2) setFetchMode("open", mem); // the person changes the setting while the pass runs
      return { id, mime: "image/png", data: pngData };
    },
  });
  await fetchMissing(store, keep, { now: () => NOW12, allowed: () => fetchesAll(mem) });
  assert.deepEqual(calls.ids, ["t1", "t2"], "no third picture is asked for");
  assert.equal(keep.have("t3"), false);
  // Without the option the pass is unchanged.
  const { store: other, calls: c2 } = fakeStore({ tickets: [T("t9", "soon0002")], stops: STOPS, answer: (id) => ({ id, mime: "image/png", data: pngData }) });
  await fetchMissing(other, keep, { now: () => NOW12 });
  assert.equal(c2.ids.length, 1);
});

test("N4: a picture that meets a busy trip sheet says so, and does not blame the signal", async () => {
  const kept = new Map();
  const p = phone({ ticketData: async (id) => kept.get(id) || null });
  await p.store.boot();
  p.net.override = (body) => (body.action === "addTicket" ? { ok: false, error: "busy", message: "Someone else is saving right now. Try again in a moment." } : null);
  const token = p.store.addTicket(picture());
  const out = await p.store.ticketOutcome(token);
  assert.equal(out.reason, "queued");
  assert.equal(out.busy, true);
  // And with no signal it is not marked busy.
  const q = phone();
  await q.store.boot();
  q.net.offline = true;
  await q.store.checkRev();
  const off = await q.store.ticketOutcome(q.store.addTicket(picture()));
  assert.equal(off.reason, "queued");
  assert.equal(off.busy, undefined);
  const { waitingSentence } = await import("../js/views/ticketpart.js");
  assert.equal(waitingSentence({ waiting: 1, busy: 1 }), "The trip sheet is busy. It will go up in a moment.");
  assert.equal(waitingSentence({ waiting: 2, busy: 1 }), "Saved on this phone. It goes up in a moment, or when there is signal.");
  assert.equal(waitingSentence({ waiting: 1, busy: 0 }), "Saved on this phone. It goes up when there is signal.");
  // Not kept on this phone (keptOrLate false): never "Saved on this phone".
  assert.equal(waitingSentence({ waiting: 1, busy: 0, unkept: true }), "Keep MAT open until it goes up.");
  assert.equal(waitingSentence({ waiting: 2, busy: 1, unkept: true }), "Keep MAT open until it goes up.");
  assert.equal(waitingSentence({ waiting: 1, busy: 1, unkept: true }), "The trip sheet is busy. It will go up in a moment. Keep MAT open until it goes up.");
});

// ---------- a stay's booking (S2 鍵札) ----------

import { stayMark, stayPictures } from "../js/tickets.js";

const S = (id, stay, extra = {}) => T(id, "", { stay, ...extra });

test("stayMark: pages on a stay, the facts alone, or nothing; only the stay's own live pictures", () => {
  const inn = { id: "inn00001" };
  const has = () => true;
  assert.equal(stayMark(inn, [], has), null);
  assert.equal(stayMark(null, [], has), null);
  assert.deepEqual(stayMark({ ...inn, tkRef: "TSB-4827-KQ" }, [], has), { kind: "ref", label: "Reference", saved: true });
  assert.deepEqual(stayMark({ ...inn, tkRoom: "Tatami" }, [], has), { kind: "ref", label: "Reference", saved: true });
  assert.deepEqual(stayMark({ ...inn, tkRef: "  " }, [], has), null);
  assert.deepEqual(stayMark(inn, [S("a", "inn00001")], has), { kind: "pics", label: "1 page", saved: true });
  assert.deepEqual(stayMark(inn, [S("a", "inn00001"), S("b", "inn00001", { page: 2 })], (id) => id === "a"), { kind: "pics", label: "2 pages", saved: false });
  // Another stay's, a stop's, a removed one: not this stay's.
  assert.equal(stayMark(inn, [S("x", "other001"), T("y", "inn00001"), S("z", "inn00001", { gone: true })], has), null);
  // A stop's mark never counts a stay's picture.
  assert.equal(ticketMark({ id: "soon0001" }, [S("a", "inn00001")], has), null);
  // In order of person, then page.
  assert.deepEqual(stayPictures(inn, [S("b", "inn00001", { who: "Mika", page: 2 }), S("c", "inn00001", { who: "Aron" }), S("a", "inn00001", { who: "Mika", page: 1 })]).map((t) => t.id), ["c", "a", "b"]);
});

test("fetchOrder: a stay's pictures at its first night, 15:00; first of all while you are in it; never a removed stay's", () => {
  const stays = [
    { id: "inn00001", firstNight: "2037-12-12", lastNight: "2037-12-13" },
    { id: "inn00002", firstNight: "2037-12-14", lastNight: "2037-12-15" },
    { id: "inn00003", firstNight: "2037-12-09", lastNight: "2037-12-10" },
    { id: "gone0001", firstNight: "2037-12-12", lastNight: "2037-12-13", deleted: true },
  ];
  const s = { trip: { tz: "Asia/Tokyo" }, stops: STOPS, stays, tickets: [T("t1", "soon0002"), S("y2", "inn00002"), S("y1", "inn00001"), T("t2", "late0001"), S("y3", "inn00003"), S("yg", "gone0001"), S("yn", "nowhere1")] };
  // Dec 12, 09:00: in the first stay (its first night is today): its picture first, then by time (Dec 14 08:00 before 15:00), then the past.
  assert.deepEqual(fetchOrder(s, NOW12).map((t) => t.id), ["y1", "t1", "t2", "y2", "y3"]);
  // Dec 11: the morning after the third stay's last night: it is first, then the rest in time order.
  const dec11 = Date.parse("2037-12-11T09:00:00+09:00");
  assert.deepEqual(fetchOrder(s, dec11).map((t) => t.id), ["y3", "t1", "y1", "t2", "y2"]);
  // Dec 14, the morning after the first stay's last night: still first; the second stay begins tonight, so first too.
  const dec14 = Date.parse("2037-12-14T07:00:00+09:00");
  assert.deepEqual(fetchOrder(s, dec14).map((t) => t.id), ["y1", "y2", "t2", "t1", "y3"]);
});

test("fetchOrder: today is the Days clock's day (Dec 9 in its own zone after Japan's midnight)", async () => {
  const { dec9State, et } = await import("./fixtures/dec9.js");
  // Two stays: the airport inn (Dec 8) and one from Dec 10. At 11:45 Eastern on Dec 9
  // it is Dec 10 in Japan, but still Dec 9 by the Days clock: the inn is the stay you are in.
  const s = dec9State({
    stays: [{ id: "dec9stay0801", firstNight: "2037-12-08", lastNight: "2037-12-08" }, { id: "laterstay01", firstNight: "2037-12-10", lastNight: "2037-12-12" }],
    tickets: [{ id: "inn", stay: "dec9stay0801" }, { id: "later", stay: "laterstay01" }, { id: "fl", stop: "dec9stop0903" }],
  });
  assert.deepEqual(fetchOrder(s, et("2037-12-09T11:45")).map((t) => t.id), ["inn", "fl", "later"]);
});

test("keptOrLate: true once every waiting picture's put kept it in a lasting keep; false when a write failed, the cap was hit, or the keep is memory only", async () => {
  const lasting = { lasting: true };
  // Waits for a put still writing.
  let doneA;
  const a = new Promise((r) => { doneA = r; });
  let over = null;
  const waiting = keptOrLate(lasting, [a, Promise.resolve(true)], 10000).then((v) => { over = v; });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(over, null, "a put still writing is waited for");
  doneA(true);
  await waiting;
  assert.equal(over, true);
  assert.equal(await keptOrLate(lasting, []), true, "nothing waiting");
  // A write that failed (quota, IndexedDB error, a wipe: put resolves false), or threw.
  assert.equal(await keptOrLate(lasting, [Promise.resolve(true), Promise.resolve(false)], 10000), false);
  assert.equal(await keptOrLate(lasting, [Promise.reject(new Error("IndexedDB"))], 10000), false);
  // The cap: a put that never answers is given up on, as not kept.
  const t0 = Date.now();
  assert.equal(await keptOrLate(lasting, [new Promise(() => {})], 50), false);
  assert.ok(Date.now() - t0 < 1000);
  // Only the memory keep (IndexedDB missing or its open never answered): put says true, but closing MAT loses it.
  assert.equal(await keptOrLate({ lasting: false }, [Promise.resolve(true)], 10000), false);
  // The real keep in memory only (no IndexedDB): the same.
  const mem = createKeep({ indexedDB: null });
  const put = mem.put("pic1", new Blob(["x"], { type: "image/png" }));
  assert.equal(await put, true);
  assert.equal(await keptOrLate(mem, [put], 10000), false);
});

// ---------- issue #94: papers for the whole trip ----------

test("#94 fetchOrder: a live paper's pictures come after today's tickets and before tomorrow's, and count as ahead; a removed paper's never", () => {
  const P = (id, paper, extra = {}) => T(id, "", { paper, ...extra });
  const papers = [{ id: "paper0001", kind: "esim", title: "eSIM" }, { id: "paper0002", kind: "pass", title: "Rail pass", deleted: true }];
  const s = { trip: { tz: "Asia/Tokyo" }, stops: STOPS, stays: [], papers, tickets: [T("t1", "past0001"), P("p1", "paper0001"), T("t2", "late0001"), T("t3", "soon0001"), P("pg", "paper0002"), P("pn", "nowhere1")] };
  assert.deepEqual(fetchOrder(s, NOW12).map((t) => t.id), ["t3", "p1", "t2", "t1"]);
  assert.deepEqual(aheadPictures(s, NOW12).map((t) => t.id), ["t3", "p1", "t2"]);
  // After the trip, still ahead: a paper is for the whole trip.
  assert.deepEqual(aheadPictures(s, Date.parse("2037-12-30T09:00:00+09:00")).map((t) => t.id), ["p1"]);
});

test("#94 paperMark and paperPictures: the paper's own live pictures, its label and whether all are on this phone", () => {
  const P = (id, paper, extra = {}) => T(id, "", { paper, ...extra });
  const esim = { id: "paper0001" };
  const tix = [P("a", "paper0001", { who: "Aron" }), P("b", "paper0002"), P("c", "paper0001", { gone: true }), T("d", "paper0001")];
  assert.deepEqual(paperPictures(esim, tix).map((t) => t.id), ["a"]);
  assert.deepEqual(paperMark(esim, tix, () => true), { label: "1 code", saved: true });
  assert.deepEqual(paperMark(esim, tix, () => false), { label: "1 code", saved: false });
  assert.deepEqual(paperMark({ id: "paper0003" }, [P("x", "paper0003", { page: 1 }), P("y", "paper0003", { page: 2 })], () => true), { label: "2 pages", saved: true });
  assert.equal(paperMark({ id: "paper0009" }, tix, () => true), null);
  // A paper's picture is never a booking page, whatever its role says.
  assert.equal(isBooking(P("z", "paper0001", { role: "booking" })), false);
});

test("lineSeatFor: a named holder's seat is on their code only; a line naming none of us is the group's, said so (#170)", () => {
  const people = ["Mika", "Aron", "Tess"];
  const stop = { id: "s", tkName: "Mika K", tkSeat: " 14C " };
  assert.equal(lineSeatFor(stop, "Mika", people), "14C");
  assert.equal(lineSeatFor(stop, " mika ", people), "14C");
  assert.equal(lineSeatFor(stop, "Aron", people), "");
  assert.equal(lineSeatFor({ ...stop, tkName: "" }, "Aron", people), "14C, all of us");
  assert.equal(lineSeatFor({ ...stop, tkName: "" }, "Mika", people), "14C, all of us", "never shown as one person's own seat");
  assert.equal(lineSeatFor({ ...stop, tkName: "", tkSeat: "Car 6, 15-A/B/C" }, "Tess", people), "Car 6, 15-A/B/C, all of us");
  assert.equal(lineSeatFor({ ...stop, tkSeat: "" }, "Mika", people), "");
  assert.equal(lineSeatFor(null, "Mika", people), "");
  assert.equal(bookingHolder({ tkName: "SMART/MIKA" }, people), "Mika");
  assert.equal(bookingHolder({ tkName: "Zed Q" }, people), "");
  assert.equal(bookingHolder({}, people), "");
});

// ---- #150: the same picture added twice is shown once ----

const twin = (id, more = {}) => ({ id, stop: "s1", who: "", page: 1, mime: "image/jpeg", w: 900, h: 1200, size: 120000, at: "2037-12-01T10:00:00.000Z", ...more });

test("(#150) two identical rows show once: the one added last", () => {
  const a = twin("tk0001");
  const b = twin("tk0002", { at: "2037-12-02T10:00:00.000Z" });
  assert.deepEqual(distinctPictures([a, b]).map((t) => t.id), ["tk0002"]);
  assert.deepEqual(distinctPictures([b, a]).map((t) => t.id), ["tk0002"], "whatever the order");
  const c = twin("tk0003");
  assert.deepEqual(distinctPictures([c, a]).map((t) => t.id), ["tk0003"], "the same time: the highest id");
  assert.equal(ticketKinds([a, b]).kind, "one", "counted once: one code, not two pages");
  assert.equal(ticketMark({ id: "s1" }, [a, b], () => true).label, "1 code");
  assert.deepEqual(distinctPictures([twin("tk0001", { who: "Mika" }), twin("tk0002", { who: " mika " })]).length, 1, "names match as the backend matches them");
});

test("(#150) same page but another size, another person, another page or target: both shown", () => {
  assert.equal(distinctPictures([twin("tk0001"), twin("tk0002", { size: 120001 })]).length, 2, "another size");
  assert.equal(distinctPictures([twin("tk0001", { who: "Mika" }), twin("tk0002", { who: "Aron" })]).length, 2, "another person");
  assert.equal(distinctPictures([twin("tk0001", { who: "Mika" }), twin("tk0002")]).length, 2, "one person's and everyone's");
  assert.equal(distinctPictures([twin("tk0001"), twin("tk0002", { page: 2 })]).length, 2, "another page");
  assert.equal(distinctPictures([twin("tk0001"), twin("tk0002", { stop: "s2" })]).length, 2, "another stop");
  assert.equal(distinctPictures([twin("tk0001"), twin("tk0002", { role: "booking" })]).length, 2, "a booking page and a ticket");
  assert.equal(distinctPictures([twin("tk0001", { size: "" }), twin("tk0002", { size: "" })]).length, 2, "no size: never called the same");
});

test("(#150) a removed row never wins and is never shown", () => {
  const a = twin("tk0001");
  const gone = twin("tk0002", { at: "2037-12-03T10:00:00.000Z", gone: true });
  assert.deepEqual(distinctPictures([a, gone]).map((t) => t.id), ["tk0001"]);
});

test("(#150) a stay's and a paper's pictures, and a stop's booking pages, show a twin once", () => {
  const st1 = (id, at) => twin(id, { stop: "", stay: "y1", at });
  assert.deepEqual(stayPictures({ id: "y1" }, [st1("tk0001", "2037-12-01"), st1("tk0002", "2037-12-02")]).map((t) => t.id), ["tk0002"]);
  const pa = (id, at) => twin(id, { stop: "", paper: "p1", who: "Tess", at });
  assert.deepEqual(paperPictures({ id: "p1" }, [pa("tk0001", "2037-12-01"), pa("tk0002", "2037-12-02")]).map((t) => t.id), ["tk0002"]);
  const bk = (id) => twin(id, { role: "booking" });
  assert.equal(bookingOf({ id: "s1" }, [bk("tk0001"), bk("tk0002")], () => true).n, 1);
});

test("(#150, fix round 1 I1) among twins the one this phone has wins, then the newest", () => {
  const old = twin("tk0001");
  const fresh = twin("tk0002", { at: "2037-12-02T10:00:00.000Z" });
  const onlyOld = (id) => id === "tk0001";
  assert.deepEqual(distinctPictures([old, fresh], onlyOld).map((t) => t.id), ["tk0001"], "with no signal the copy kept here opens");
  assert.deepEqual(distinctPictures([old, fresh], () => true).map((t) => t.id), ["tk0002"], "both here: the newest");
  assert.deepEqual(distinctPictures([old, fresh], () => false).map((t) => t.id), ["tk0002"], "neither: the newest");
  assert.deepEqual(distinctPictures([old, fresh]).map((t) => t.id), ["tk0002"], "no have given: the newest");
  assert.equal(ticketMark({ id: "s1" }, [old, fresh], onlyOld).saved, true, "the 券 mark says it is on this phone");
  assert.deepEqual(openOrder([old, fresh], "", [], onlyOld).map((t) => t.id), ["tk0001"]);
  const st1 = (id, at) => twin(id, { stop: "", stay: "y1", at });
  assert.deepEqual(stayPictures({ id: "y1" }, [st1("tk0003", "2037-12-01"), st1("tk0004", "2037-12-02")], (id) => id === "tk0003").map((t) => t.id), ["tk0003"]);
  assert.equal(paperMark({ id: "p1" }, [twin("tk0005", { stop: "", paper: "p1" }), twin("tk0006", { stop: "", paper: "p1", at: "2037-12-09" })], (id) => id === "tk0005").saved, true);
});

// #185: no booking words on a stop that is already held.
import { heldDetail, detailShown } from "../js/tickets.js";
test("heldDetail drops booking-status segments, keeps the rest in order", () => {
  assert.equal(heldDetail("Rapid Niseko Liner · To book · 2h10"), "Rapid Niseko Liner · 2h10");
  assert.equal(heldDetail("Book by Dec 1 | Window seat"), "Window seat");
  assert.equal(heldDetail("Book online at the site · Not booked yet · To buy at station · Car 6"), "Car 6");
  assert.equal(heldDetail("To book"), "");
  assert.equal(heldDetail("  not booked  "), "");
  assert.equal(heldDetail("Booked · Platform 3"), "Booked · Platform 3", "Booked is not a to-do");
  assert.equal(heldDetail("Notebooked"), "Notebooked");
  assert.equal(heldDetail("Go to book fair"), "Go to book fair");
  assert.equal(heldDetail(""), "");
  assert.equal(heldDetail(undefined), "");
});
test("detailShown: dropped when held (mine or all) or the date is today or earlier", () => {
  const stop = { date: "2037-12-12", detail: "Express · To book" };
  assert.equal(detailShown(stop, null, "2037-12-10"), "Express · To book");
  assert.equal(detailShown(stop, { kind: "none" }, "2037-12-10"), "Express · To book");
  assert.equal(detailShown(stop, { kind: "mine" }, "2037-12-10"), "Express");
  assert.equal(detailShown(stop, { kind: "all" }, "2037-12-10"), "Express");
  assert.equal(detailShown(stop, null, "2037-12-12"), "Express");
  assert.equal(detailShown(stop, null, "2037-12-13"), "Express");
  assert.equal(detailShown({ date: "2037-12-12", detail: "To book" }, null, "2037-12-12"), "");
  assert.equal(detailShown({ date: "2037-12-12" }, null, "2037-12-12"), "");
});

// #150: pictures numbered in sequence within a place, a person and a kind.
test("pictureNumbers: two page-1 pictures for one person are 1 of 2 and 2 of 2; pages 1, 1, 2 are 1, 2, 3 of 3", () => {
  const p = (id, o = {}) => ({ id, stop: "s1", who: "Tess", page: 1, mime: "image/png", w: 100, h: 100, size: 0, at: "2026-12-01T10:00:00Z", ...o });
  const two = pictureNumbers([p("tk0002"), p("tk0001")]);
  assert.deepEqual([two.get("tk0001"), two.get("tk0002")], [{ n: 1, of: 2 }, { n: 2, of: 2 }], "the same page and time: by id");
  const three = pictureNumbers([p("tk0003", { page: 2 }), p("tk0002", { at: "2026-12-01T11:00:00Z" }), p("tk0001")]);
  assert.deepEqual(["tk0001", "tk0002", "tk0003"].map((id) => three.get(id)), [{ n: 1, of: 3 }, { n: 2, of: 3 }, { n: 3, of: 3 }], "by page, then at, then id");
  assert.deepEqual(pictureNumbers([p("tk0001", { page: 5 })]).get("tk0001"), { n: 1, of: 1 });
});

test("pictureNumbers: another person, all of us, a booking page, another place is its own group; a gone row is not counted; copies count once", () => {
  const p = (id, o = {}) => ({ id, stop: "s1", who: "Tess", page: 1, mime: "image/png", w: 100, h: 100, size: 0, at: "2026-12-01T10:00:00Z", ...o });
  const n = pictureNumbers([p("a"), p("b", { who: " tess " }), p("c", { who: "Mika" }), p("d", { who: "" }), p("e", { who: "", role: "booking" }), p("f", { stop: "s2" }), p("g", { who: "", stop: "", stay: "y1" }), p("h", { who: "Tess", gone: true })]);
  assert.deepEqual([n.get("a"), n.get("b")], [{ n: 1, of: 2 }, { n: 2, of: 2 }], "names match as the backend matches them");
  for (const id of ["c", "d", "e", "f", "g"]) assert.deepEqual(n.get(id), { n: 1, of: 1 }, id);
  assert.equal(n.has("h"), false, "a gone row has no number");
  const copy = (id) => p(id, { size: 4096, at: "2026-12-01T10:0" + id.slice(-1) + ":00Z" });
  const c = pictureNumbers([copy("tk1"), copy("tk2"), p("tk3", { page: 2 })]);
  assert.equal(c.has("tk1"), false, "the older identical copy is left out");
  assert.deepEqual([c.get("tk2"), c.get("tk3")], [{ n: 1, of: 2 }, { n: 2, of: 2 }], "identical copies count once");
  assert.deepEqual(pictureNumbers([copy("tk1"), copy("tk2")], null, { copies: true }).get("tk1"), { n: 1, of: 2 }, "the Edit sheet lists every row");
});

test("#150 one order: ids opposite to at, openOrder and stayPictures read 1, 2 of 2 as given", () => {
  const p = (id, at, o = {}) => ({ id, stop: "s1", who: "Tess", page: 1, mime: "image/png", w: 100, h: 100, size: 0, at, ...o });
  const list = [p("tk0002", "2026-12-01T09:00:00Z"), p("tk0001", "2026-12-01T10:00:00Z")];
  const nums = pictureNumbers(list);
  const shown = openOrder(list, "Tess", [{ name: "Tess" }], null);
  assert.deepEqual(shown.map((t) => t.id), ["tk0001", "tk0002"], "page, then id");
  assert.deepEqual(shown.map((t) => nums.get(t.id).n), [1, 2]);
  const stay = (o) => ({ ...p(o.id, o.at), stop: "", stay: "y1" });
  const tix = [stay({ id: "tk0002", at: "2026-12-01T09:00:00Z" }), stay({ id: "tk0001", at: "2026-12-01T10:00:00Z" })];
  const sp = stayPictures({ id: "y1" }, tix, null);
  assert.deepEqual(sp.map((t) => t.id), ["tk0001", "tk0002"]);
  assert.deepEqual(sp.map((t) => pictureNumbers(tix).get(t.id).n), [1, 2]);
  const pp = paperPictures({ id: "pa1" }, tix.map((t) => ({ ...t, stay: "", paper: "pa1" })), null);
  assert.deepEqual(pp.map((t) => t.id), ["tk0001", "tk0002"]);
  assert.deepEqual([...list].sort(byPageThenId).map((t) => t.id), ["tk0001", "tk0002"]);
});

test("letGoUrls: an address an <img> is still loading is let go only when that load ends (WebKit logged the failed load)", () => {
  const img = (src, complete) => {
    const on = {};
    return { src, complete, on, addEventListener: (type, fn) => (on[type] = fn) };
  };
  const done = img("blob:a", true);
  const loading = img("blob:b", false);
  const twice = [img("blob:c", false), img("blob:c", false)];
  const gone = [];
  letGoUrls(["blob:a", "blob:b", "blob:c", "blob:d"], [done, loading, ...twice], (u) => gone.push(u));
  assert.deepEqual(gone, ["blob:a", "blob:d"], "nothing reading a and d: let go at once");
  loading.on.load();
  assert.deepEqual(gone, ["blob:a", "blob:d", "blob:b"], "b once its load ended");
  twice[0].on.error();
  assert.equal(gone.includes("blob:c"), false, "c is still being read by the second picture");
  twice[1].on.load();
  assert.deepEqual(gone, ["blob:a", "blob:d", "blob:b", "blob:c"]);
});
