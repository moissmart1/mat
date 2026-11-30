/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The saved plan, when it does not fit in localStorage (issue #133, the owner
// 2026-11-29: "full plan"). The store tries mat.cache first, as always; only
// when that write fails does the whole plan go here, and localStorage keeps a
// small mark saying so (js/store.js, mat.cacheIn).
//
// createPlanKeep({ indexedDB, name, waitMs, writeWaitMs }) -> the plan keep:
//   database "mat-plan" (Forget this phone deletes every mat-* database, so
//   it goes with the ticket pictures' "mat-tickets"), one record { rev, text }:
//   - get() -> the plan's saved text, or null (none, or IndexedDB did not
//     answer within waitMs: OPEN_WAIT_MS, the ticket keep's own limit).
//   - put(text, rev) -> true once it is written; "newer" when the record
//     already holds a newer revision (another tab's: left as it is, review
//     I1); false when it could not be written (full, refused, no IndexedDB,
//     wiped, or no answer within writeWaitMs). The look and the write are one
//     transaction, so two tabs never put an older plan over a newer one.
//   - drop(upTo): the record deleted, unless it holds a revision newer than
//     upTo (another tab kept a newer plan since: review I2). One transaction.
//   - wipe({ memoryOnly }): the database deleted (a refused key, Forget this
//     phone, a start with no key), the connection closed and anything on its
//     way refused, until restart(). memoryOnly (a wipe heard from another
//     tab, which did the deleting): the connection is closed, nothing deleted.
//   - restart(): usable again (a new start with a key).
// The database is opened only when it is first needed: a phone whose plan
// fits in localStorage never makes one. Never throws.

import { OPEN_WAIT_MS } from "./tickets.js";

export const PLAN_WRITE_WAIT_MS = 15000;
const STORE = "plan";
const ID = "plan";

// p, or `fallback` once ms have passed without it settling (or when it rejects).
function within(p, ms, fallback) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    Promise.resolve(p).then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(fallback);
      },
    );
  });
}

export function createPlanKeep({ indexedDB = globalThis.indexedDB, name = "mat-plan", waitMs = OPEN_WAIT_MS, writeWaitMs = PLAN_WRITE_WAIT_MS } = {}) {
  const none = !indexedDB || typeof indexedDB.open !== "function";
  let db = null;
  let opening = null;
  let wiped = false;
  // One per wipe: a request begun before a wipe never lands after it.
  let gen = 0;

  function open() {
    if (db) return Promise.resolve(db);
    if (opening) return opening;
    const mine = gen;
    const p = new Promise((resolve) => {
      let r;
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        resolve(null);
      }, waitMs);
      const fail = () => {
        clearTimeout(timer);
        resolve(null);
      };
      try {
        r = indexedDB.open(name, 1);
      } catch {
        fail();
        return;
      }
      r.onupgradeneeded = () => {
        try {
          const d = r.result;
          if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
        } catch {
          // the open fails below
        }
      };
      r.onsuccess = () => {
        const opened = r.result;
        // Answered after the wait was over, or after a wipe: not used.
        if (late || mine !== gen || wiped) {
          try { opened.close(); } catch { /* nothing */ }
          fail();
          return;
        }
        // Another tab or a deletion wants the database: let go of it at once.
        opened.onversionchange = () => {
          try { opened.close(); } catch { /* nothing */ }
          if (db === opened) db = null;
        };
        db = opened;
        clearTimeout(timer);
        resolve(opened);
      };
      r.onerror = fail;
      r.onblocked = fail;
    });
    opening = p;
    p.then(() => {
      if (opening === p) opening = null;
    });
    return p;
  }

  // One request in its own transaction; for a write, done when the transaction is.
  function run(d, mode, fn) {
    return new Promise((resolve, reject) => {
      let tx;
      let req;
      try {
        tx = d.transaction(STORE, mode);
        req = fn(tx.objectStore(STORE));
      } catch (e) {
        reject(e);
        return;
      }
      let result;
      req.onsuccess = () => {
        result = req.result;
        if (mode === "readonly") resolve(result);
      };
      req.onerror = () => reject(req.error || new Error("IndexedDB"));
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error("IndexedDB"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB"));
    });
  }

  // Looks at the record and decides, in one readwrite transaction: decide(record, store) -> the answer.
  function decideTx(d, decide) {
    return new Promise((resolve, reject) => {
      let tx;
      let out;
      try {
        tx = d.transaction(STORE, "readwrite");
        const st = tx.objectStore(STORE);
        const g = st.get(ID);
        g.onsuccess = () => {
          try {
            out = decide(g.result, st);
          } catch (e) {
            try { tx.abort(); } catch { /* nothing */ }
            reject(e);
          }
        };
        g.onerror = () => reject(g.error || new Error("IndexedDB"));
      } catch (e) {
        reject(e);
        return;
      }
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => reject(tx.error || new Error("IndexedDB"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB"));
    });
  }
  const revOf = (rec) => (rec && typeof rec === "object" && typeof rec.rev === "number" ? rec.rev : null);

  return {
    get none() {
      return none;
    },
    get() {
      if (none || wiped) return Promise.resolve(null);
      const at = gen;
      return within((async () => {
        const d = await open();
        if (!d || at !== gen) return null;
        const v = await run(d, "readonly", (st) => st.get(ID));
        return at === gen && v && typeof v === "object" && typeof v.text === "string" ? v.text : null;
      })(), waitMs, null);
    },
    put(text, rev = null) {
      if (none || wiped || typeof text !== "string") return Promise.resolve(false);
      const at = gen;
      return within((async () => {
        const d = await open();
        if (!d || wiped || at !== gen) return false;
        const out = await decideTx(d, (rec, st) => {
          const had = revOf(rec);
          if (had !== null && typeof rev === "number" && had > rev) return "newer";
          st.put({ rev: typeof rev === "number" ? rev : null, text }, ID);
          return true;
        });
        return !wiped && at === gen ? out : false;
      })(), writeWaitMs, false);
    },
    drop(upTo = Infinity) {
      if (none || wiped) return Promise.resolve();
      const at = gen;
      return within((async () => {
        const d = await open();
        if (!d || at !== gen) return;
        await decideTx(d, (rec, st) => {
          const had = revOf(rec);
          if (rec === undefined || (had !== null && had > upTo)) return;
          st.delete(ID);
        });
      })(), waitMs, undefined);
    },
    wipe({ memoryOnly = false } = {}) {
      gen++;
      wiped = true;
      opening = null;
      const was = db;
      db = null;
      if (was) {
        try { was.close(); } catch { /* nothing */ }
      }
      if (memoryOnly || none || typeof indexedDB.deleteDatabase !== "function") return Promise.resolve();
      return within(new Promise((done) => {
        let req;
        try {
          req = indexedDB.deleteDatabase(name);
        } catch {
          done();
          return;
        }
        req.onsuccess = req.onerror = req.onblocked = () => done();
      }), waitMs, undefined);
    },
    restart() {
      wiped = false;
    },
  };
}
