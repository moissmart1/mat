/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// What a phone keeps to open the optional section's locked files before the
// backend has answered: their two keys, and the list of what there is. One
// database of its own (mat-wv). Nothing in it can be read: a key is a key
// object of the browser's that can't be taken out again (extractable: false),
// and the list, the word, the lock's path and whose it all is lie in one
// record, locked under a second such key made here. Only the time is plain.
// js/wrapped.js says when it is written, asked and wiped, and has the flag
// that it may be used; the files themselves are js/wrappedkeep.js's.
//
// createVault({ indexedDB, crypto, later, cancel }) ->
//   can()         this browser has what it takes.
//   read(link)    Promise: { who, word, list, lock: { cut, base, hid: [ids] }, bases: { a, p }, at }, or null: there is
//                 none, or it is another link's, or it does not open.
//   write({ link, who, word, list, lock, bases, at })  Promise<boolean>: in the place of what was there, and read back.
//                 false: nothing is left there.
//   touch(at)     Promise: the time alone, where there is a record.
//   wipe()        Promise: emptied in one go, then deleted.
// link: the link's key; only a digest of it is kept, inside the record. at: when the backend last gave the word (ms).
//
// Nothing here rejects, throws or logs. One thing after another, and each step is
// waited for VAULT_WAIT_MS at most (IndexedDB may not answer at all in WebKit). One that has
// been given up does nothing any more, however late its answer comes: what it had begun is undone.

export const VAULT_DB = "mat-wv"; // "mat-": Forget this phone deletes it too (js/forget.js)
export const VAULT_WAIT_MS = 3000;
const STORE = "v";
const FORM = "mat-wv1";
const text = new TextEncoder();

export function createVault({ indexedDB = globalThis.indexedDB, crypto = globalThis.crypto, later = (fn, ms) => setTimeout(fn, ms), cancel = (timer) => clearTimeout(timer) } = {}) {
  let last = Promise.resolve();
  const inTurn = (work) => {
    const mine = last.then(work);
    last = mine.then(() => {}, () => {});
    return mine;
  };

  const can = () => !!(indexedDB && crypto && crypto.subtle && crypto.getRandomValues && globalThis.CryptoKey);
  const isKey = (key, name) => key instanceof globalThis.CryptoKey && key.extractable === false && key.algorithm.name === name;

  // What work(job) promises; failed when it fails or takes too long. job: { over, db, tx }.
  const step = (work, failed) => new Promise((resolve) => {
    const job = { over: false, db: null, tx: null };
    const end = (x) => {
      if (job.over) return;
      job.over = true;
      cancel(timer);
      try {
        if (job.tx) job.tx.abort();
      } catch {
        // it is through already
      }
      if (job.db) job.db.close(); // an open one would hold up a deletion
      resolve(x);
    };
    const timer = later(() => end(failed), VAULT_WAIT_MS);
    (async () => work(job))().then(end, () => end(failed));
  });
  const still = (job) => {
    if (job.over) throw new Error("given up");
  };

  // make: there may be none yet. Else none is made by looking for it.
  const connect = (job, make) => new Promise((resolve, reject) => {
    const ask = indexedDB.open(VAULT_DB, 1);
    ask.onupgradeneeded = () => {
      if (make && !job.over) ask.result.createObjectStore(STORE);
      else ask.transaction.abort();
    };
    ask.onerror = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      reject(new Error("no database"));
    };
    ask.onsuccess = () => {
      const db = ask.result;
      if (job.over) {
        db.close();
        return;
      }
      db.onversionchange = () => db.close();
      job.db = db;
      resolve();
    };
  });
  // One transaction: all of it, or nothing.
  const inOne = (job, mode, fn) => new Promise((resolve, reject) => {
    const tx = job.db.transaction(STORE, mode);
    job.tx = tx;
    tx.oncomplete = () => {
      job.tx = null;
      resolve();
    };
    tx.onerror = tx.onabort = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      job.tx = null;
      reject(new Error("not done"));
    };
    try {
      fn(tx.objectStore(STORE));
    } catch (e) {
      reject(e); // step() undoes the rest of it
    }
  });

  const digestOf = async (link) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", text.encode(FORM + "|" + link)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const locked = (iv) => ({ name: "AES-GCM", iv, additionalData: text.encode(FORM) });
  const stamp = (store, at) => store.put(at, "at");

  async function look(job, link) {
    const got = {};
    await inOne(job, "readonly", (store) => {
      for (const name of ["s", "a", "p", "w", "at"]) {
        const ask = store.get(name);
        ask.onsuccess = () => (got[name] = ask.result);
      }
    });
    still(job);
    const { s, a, p = null, w, at } = got;
    if (!isKey(s, "AES-GCM") || !isKey(a, "HKDF") || (p !== null && !isKey(p, "HKDF")) || !w || typeof at !== "number") return null;
    const { n, link: whose, who, word, list, lock } = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(locked(w.iv), s, w.sealed)));
    if (n !== 1 || whose !== (await digestOf(link)) || (!p && lock.hid.length)) return null;
    return { who, word, list, lock, bases: { a, p }, at };
  }

  async function put(job, { link, who, word, list, lock, bases: { a, p }, at }) {
    // All that takes time first: a transaction does not wait.
    const s = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const record = text.encode(JSON.stringify({ n: 1, link: await digestOf(link), who, word, list, lock }));
    const sealed = await crypto.subtle.encrypt(locked(iv), s, record);
    still(job);
    await connect(job, true);
    still(job);
    await inOne(job, "readwrite", (store) => {
      store.clear();
      store.put(s, "s");
      store.put(a, "a");
      if (p) store.put(p, "p");
      store.put({ iv, sealed }, "w");
      stamp(store, at);
    });
    still(job);
    return !!(await look(job, link));
  }

  async function erase() {
    if (!indexedDB) return;
    // Emptied first: a deletion may have to wait for another tab, or be cut short.
    await step(async (job) => {
      await connect(job, false);
      still(job);
      await inOne(job, "readwrite", (store) => store.clear());
    });
    await step(() => new Promise((resolve) => {
      const ask = indexedDB.deleteDatabase(VAULT_DB);
      ask.onsuccess = ask.onerror = ask.onblocked = resolve;
    }));
  }

  return {
    can,
    read: (link) => inTurn(() => (!can() || !link ? null : step(async (job) => {
      await connect(job, false);
      still(job);
      return look(job, link);
    }, null))),
    write: (what) => inTurn(async () => {
      const { link, bases } = what;
      if (!can() || typeof link !== "string" || !link || !bases || !isKey(bases.a, "HKDF") || (bases.p && !isKey(bases.p, "HKDF"))) return false;
      if (await step((job) => put(job, what), false)) return true;
      await erase();
      return false;
    }),
    touch: (at) => inTurn(() => (!can() ? undefined : step(async (job) => {
      await connect(job, false);
      still(job);
      await inOne(job, "readwrite", (store) => {
        const ask = store.get("w");
        ask.onsuccess = () => {
          if (ask.result) stamp(store, at);
        };
      });
    }))),
    wipe: () => inTurn(erase),
  };
}
