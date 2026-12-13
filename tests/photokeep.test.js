/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Photo Desk's keep on the phone (js/photokeep.js), over an IndexedDB
// stand-in with several stores (tests/photo-idb.mjs): a shot is safe only
// once its transaction is over; a full phone empties the full-picture cache
// and tries once, then says so with nothing half written; out survives every
// cap and a refused link; full drops the least recently used past 40 MB; 30
// waiting is the most; no IndexedDB keeps them in memory; Forget's list of
// databases names this one. Every picture is made-up text.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPhotoKeep, OUT_MAX, FULL_MAX_BYTES, THUMBS_MAX, PHOTO_DB } from "../js/photokeep.js";
import { forgetPhone } from "../js/forget.js";
import { fakePhotoIDB } from "./photo-idb.mjs";

let n = 0;
const rec = (over = {}) => ({ id: "shot" + String(++n).padStart(6, "0"), frame: 1, by: "Mika", at: "2037-12-12T0" + (n % 10) + ":00:00.000Z", w: 1080, h: 1350, data: "D".repeat(100), thumb: "T".repeat(20), tries: 0, next: 0, state: "waiting", message: "", ...over });

test("a shot is safe only once its transaction is over, bytes and line in one record", async () => {
  const idb = fakePhotoIDB();
  const keep = createPhotoKeep({ indexedDB: idb });
  await keep.ready;
  assert.equal(keep.lasting, true);
  const r = rec();
  let settled = false;
  const p = keep.putOut(r).then((x) => {
    settled = true;
    return x;
  });
  await Promise.resolve();
  assert.equal(settled, false, "not before the transaction completes");
  assert.deepEqual(await p, { ok: true });
  const kept = idb.stores.out.get(r.id);
  assert.equal(kept.data, r.data);
  assert.equal(kept.thumb, r.thumb);
  assert.equal(kept.frame, 1);
  // A second keep (the page opened again) finds it.
  const again = createPhotoKeep({ indexedDB: idb });
  assert.deepEqual((await again.outAll()).map((x) => x.id), [r.id]);
});

test("a full phone: full is emptied and the put tried once more; still full, nothing half written", async () => {
  const idb = fakePhotoIDB();
  const keep = createPhotoKeep({ indexedDB: idb });
  await keep.ready;
  await keep.putFull("old000001", "F".repeat(1000));
  let tries = 0;
  idb.failPut = (store) => store === "out" && ++tries === 1;
  const first = rec();
  assert.deepEqual(await keep.putOut(first), { ok: true });
  assert.equal(idb.stores.full.size, 0, "the cache was emptied for room");
  assert.equal(tries, 2);
  idb.failPut = (store) => store === "out";
  const second = rec();
  assert.deepEqual(await keep.putOut(second), { ok: false, why: "full" });
  assert.equal(idb.stores.out.has(second.id), false);
  assert.equal(idb.stores.out.has(first.id), true);
});

test("30 waiting is the most; the 31st is refused, a resend of one kept is not", async () => {
  const keep = createPhotoKeep({ indexedDB: fakePhotoIDB() });
  const all = [];
  for (let i = 0; i < OUT_MAX; i++) {
    const r = rec();
    all.push(r);
    assert.deepEqual(await keep.putOut(r), { ok: true });
  }
  assert.deepEqual(await keep.putOut(rec()), { ok: false, why: "outFull" });
  assert.deepEqual(await keep.putOut({ ...all[0], tries: 1 }), { ok: true });
  assert.equal((await keep.outAll()).length, OUT_MAX);
});

test("confirm moves the picture to full and the thumb to thumbs and takes the line out, in one go; updateOut never touches the bytes", async () => {
  const idb = fakePhotoIDB();
  const keep = createPhotoKeep({ indexedDB: idb });
  const r = rec();
  await keep.putOut(r);
  assert.equal(await keep.updateOut(r.id, { tries: 2, next: 99, data: "X", thumb: "Y" }), true);
  const now = await keep.getOut(r.id);
  assert.equal(now.tries, 2);
  assert.equal(now.data, r.data);
  assert.equal(now.thumb, r.thumb);
  assert.equal(await keep.confirm(r.id), true);
  assert.equal(await keep.getOut(r.id), null);
  assert.equal(await keep.getFull(r.id), r.data);
  assert.equal(await keep.getThumb(r.id), r.thumb);
});

test("out survives every cap and a refused link; the caches do not", async () => {
  const idb = fakePhotoIDB();
  const keep = createPhotoKeep({ indexedDB: idb });
  const r = rec();
  await keep.putOut(r);
  await keep.putMeta("index", { mark: "m", frames: [], photos: [], at: 1 });
  await keep.putThumb("t00000001", "T");
  await keep.putFull("f00000001", "F");
  // Filling full far past its cap never takes a waiting shot.
  const big = "B".repeat(FULL_MAX_BYTES / 4 + 1);
  for (let i = 0; i < 6; i++) await keep.putFull("big" + i + "00000", big);
  assert.ok(await keep.getOut(r.id));
  await keep.wipe({ keepOut: true });
  assert.equal(await keep.getMeta("index"), null);
  assert.equal(await keep.getThumb("t00000001"), null);
  assert.equal(await keep.getFull("f00000001"), null);
  assert.equal((await keep.getOut(r.id)).id, r.id);
  // Forget: the database is deleted, and nothing is kept after.
  await keep.wipe({ keepOut: false });
  assert.equal(idb.deleted, 1);
  assert.deepEqual(await keep.putOut(rec()), { ok: false, why: "wiped" });
});

test("full drops the least recently used past 40 MB; thumbs past 400", async () => {
  let t = 1000;
  const idb = fakePhotoIDB();
  const keep = createPhotoKeep({ indexedDB: idb, now: () => ++t });
  const quarter = "Q".repeat(FULL_MAX_BYTES / 4);
  await keep.putFull("a00000001", quarter);
  await keep.putFull("b00000001", quarter);
  await keep.putFull("c00000001", quarter);
  await keep.getFull("a00000001"); // a is used again: b is now the oldest
  await new Promise((r) => setTimeout(r, 0));
  await keep.putFull("d00000001", quarter);
  await keep.putFull("e00000001", quarter);
  assert.equal(idb.stores.full.has("b00000001"), false);
  assert.equal(idb.stores.full.has("a00000001"), true);
  assert.equal(idb.stores.full.has("e00000001"), true);
  for (let i = 0; i <= THUMBS_MAX; i++) await keep.putThumb("th" + String(i).padStart(7, "0"), "t");
  assert.equal(idb.stores.thumbs.size, THUMBS_MAX);
  assert.equal(idb.stores.thumbs.has("th0000000"), false);
});

test("no IndexedDB: kept in memory for this visit, said so (lasting false), nothing thrown", async () => {
  for (const indexedDB of [undefined, fakePhotoIDB({ fails: true })]) {
    const keep = createPhotoKeep({ indexedDB });
    await keep.ready;
    assert.equal(keep.lasting, false);
    const r = rec();
    assert.deepEqual(await keep.putOut(r), { ok: true });
    assert.equal((await keep.outAll()).length, 1);
    assert.equal(await keep.confirm(r.id), true);
    assert.equal(await keep.getFull(r.id), r.data);
  }
  // One that never answers is given up on.
  const hung = createPhotoKeep({ indexedDB: fakePhotoIDB({ hangs: true }), openWaitMs: 20 });
  await hung.ready;
  assert.equal(hung.lasting, false);
});

test("Forget this phone deletes mat-photos with the other mat-* databases", async () => {
  assert.equal(PHOTO_DB, "mat-photos");
  const deleted = [];
  const indexedDB = {
    databases: async () => [{ name: "mat-tickets" }, { name: "mat-photos" }, { name: "other-app" }],
    deleteDatabase(name) {
      deleted.push(name);
      const r = { onsuccess: null, onerror: null, onblocked: null };
      queueMicrotask(() => r.onsuccess && r.onsuccess());
      return r;
    },
  };
  await forgetPhone({ storages: [], indexedDB, waitMs: 200 });
  assert.ok(deleted.includes("mat-photos"));
  assert.ok(!deleted.includes("other-app"));
});

test("structure: the photo files never name the store's queue or cache, nor the ticket or plan keeps", () => {
  for (const f of ["js/photos.js", "js/photokeep.js", "js/views/photodesk.js"]) {
    const src = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    for (const word of ["mat.queue", "mat.cache", "mat-tickets", "mat-plan", "localStorage"]) assert.equal(src.indexOf(word), -1, f + " names " + word);
  }
  const store = readFileSync(new URL("../js/store.js", import.meta.url), "utf8");
  for (const word of ["addPhoto", "photokeep", "mat-photos", "photoDesk"]) assert.equal(store.indexOf(word), -1, "js/store.js names " + word);
  // What a load carries into the store is as it was before the desk: no photo key.
  assert.match(store, /const DATA_KEYS = \["trip", "people", "days", "stops", "stays", "expenses", "payments", "rateToday", "rateSource", "usdToday", "sheetUrl", "plannerLinked", "todos", "todosPulledAt", "paymentsPulledAt", "stampDefs", "stamps", "paymentProblems", "todoProblems", "tickets", "ticketList", "roll", "papers", "links", "flights", "flightUse", "meals", "bags"\];/);
});
