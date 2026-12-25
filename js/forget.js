/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Taking the trip off this phone (security, 2026-11-18).
//
// clearTrip(storage, { queue, keepSettings }): removes every mat.* key from a
//   storage (localStorage, sessionStorage, or anything with length / key(i) /
//   removeItem): the saved trip (mat.cache, which holds the pictures too),
//   the key, who you are, the unsent queue and every small setting. queue,
//   when given, is written back as mat.queue afterwards (a refused key keeps
//   the person's own unsent lines). keepSettings (a refused key, wave C2):
//   the small settings that say nothing of the trip stay (SETTINGS: sound,
//   the how-to seen, the tips seen, the optional section seen, which pictures are fetched). The Location choice is not
//   one of them: a refused link resets it (js/where.js reset, #109), so the
//   phone is not asked under the next link until someone turns it on.
//   Never throws.
// forgetPhone({ storages, indexedDB, caches, serviceWorker, scope, waitMs }):
//   clearTrip on each storage, then deletes only this app's own things: caches
//   named mat-*, the service worker registrations whose scope is exactly
//   `scope` (this app's base URL, with the trailing slash), then IndexedDB
//   databases named mat-* or mat.* (the ticket pictures' mat-tickets, and
//   mat-plan, the plan when it did not fit in mat.cache: issue #133). A sibling app on the same host (another
//   path) keeps its databases, caches and worker. No scope: no worker is
//   touched. Each step is best effort: resolves when all have been tried.
//   Every step is waited on at most waitMs (FORGET_WAIT_MS): IndexedDB can
//   fail to answer at all (a known WebKit fault), and so can the caches or
//   the worker, so Forget always ends within a few times that (wave C2, and
//   its fix round 1, I3).

const PREFIX = "mat.";
export const SETTINGS = ["mat.sound", "mat.how", "mat.tixFetch", "mat.tips", "mat.wrappedSeen"];
export const FORGET_WAIT_MS = 3000;

function keysOf(storage) {
  const out = [];
  try {
    const n = storage.length;
    for (let i = 0; i < n; i++) {
      const k = storage.key(i);
      if (typeof k === "string") out.push(k);
    }
  } catch {
    // a storage that will not list its keys: nothing to remove
  }
  return out;
}

export function clearTrip(storage, { queue = null, keepSettings = false } = {}) {
  if (!storage) return;
  for (const k of keysOf(storage)) {
    if (!k.startsWith(PREFIX)) continue;
    if (keepSettings && SETTINGS.includes(k)) continue;
    try {
      storage.removeItem(k);
    } catch {
      // nothing more can be done for this one
    }
  }
  if (queue !== null) {
    try {
      storage.setItem("mat.queue", queue);
    } catch {
      // it could not be kept
    }
  }
}

const isOurs = (name) => typeof name === "string" && (name.startsWith("mat-") || name.startsWith("mat."));

// p, or null once ms have passed without it settling (or when it rejects).
function within(p, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    Promise.resolve(p).then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(null);
      },
    );
  });
}

export async function forgetPhone({ storages = [], indexedDB = null, caches = null, serviceWorker = null, scope = null, waitMs = FORGET_WAIT_MS } = {}) {
  for (const s of storages) clearTrip(s);
  const tries = [];
  try {
    if (caches && typeof caches.keys === "function") for (const name of (await within(caches.keys(), waitMs)) || []) if (typeof name === "string" && name.startsWith("mat-")) tries.push(within(caches.delete(name), waitMs));
  } catch {
    // no caches here
  }
  try {
    if (serviceWorker && typeof serviceWorker.getRegistrations === "function") {
      for (const r of (await within(serviceWorker.getRegistrations(), waitMs)) || []) if (scope && r && r.scope === scope) tries.push(within(r.unregister(), waitMs));
    }
  } catch {
    // no worker here
  }
  try {
    if (indexedDB && typeof indexedDB.databases === "function") {
      const dbs = await within(indexedDB.databases(), waitMs);
      for (const db of dbs || []) if (db && isOurs(db.name)) tries.push(within(new Promise((done) => {
        const req = indexedDB.deleteDatabase(db.name);
        req.onsuccess = req.onerror = req.onblocked = () => done();
      }), waitMs));
    }
  } catch {
    // no list of databases on this phone
  }
  await Promise.all(tries);
}
