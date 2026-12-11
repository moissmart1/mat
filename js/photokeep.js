/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Photo Desk's keep on this phone: IndexedDB database "mat-photos", its
// own, never the ticket keep's or the plan's. Nothing of it is ever in
// the page's storage, and js/store.js never sees it.
//
// createPhotoKeep({ indexedDB, openWaitMs, now }) -> the keep:
// - stores: meta ("index": the last photos answer), out (a shot not yet
//   confirmed by the backend: { id, frame, by, at, w, h, data, thumb, tries,
//   next, state, message }, data and thumb base64 JPEG), thumbs (id ->
//   base64, at most THUMBS_MAX, oldest use first out) and full (id ->
//   base64, at most FULL_MAX_BYTES, least recently used first out).
// - A shot and its bytes are one record in one transaction: there is no
//   second place that could disagree with it. putOut resolves { ok: true }
//   only on the transaction's oncomplete; only then may the page say it is
//   safe on this phone.
// - out is never trimmed, evicted or cleared by any cap. A record leaves it
//   only in confirm (the same transaction that writes its picture to full
//   and its thumb to thumbs, after the backend has it), in dropOut (its
//   owner removed it), in wipe({ keepOut: false }) or when Forget deletes
//   the database.
// - The phone full: a failed put into out empties full (a cache only) and
//   tries once more; still failing, { ok: false, why: "full" } and nothing
//   is half written. OUT_MAX shots waiting: { ok: false, why: "outFull" }.
// - No IndexedDB, or it never opened: lasting is false and shots are kept
//   in memory for this visit only (js/photos.js says so, and refuses an add
//   with no signal).
// - Nothing here throws: every failure is caught and answered.
// The open-with-a-wait and never-hang patterns are js/tickets.js createKeep's
// (OPEN_WAIT_MS, REOPEN_PAUSE_MS), copied, not shared.

export const PHOTO_DB = "mat-photos";
export const OUT_MAX = 30;
export const FULL_MAX_BYTES = 40 * 1024 * 1024;
export const THUMBS_MAX = 400;
const OPEN_WAIT_MS = 3000;
const STORES = ["meta", "out", "thumbs", "full"];
// meta keys of the two caches' books: id -> { size, used }.
const LRU = { full: "lru:full", thumbs: "lru:thumbs" };

export function createPhotoKeep({ indexedDB = globalThis.indexedDB, openWaitMs = OPEN_WAIT_MS, now = () => Date.now() } = {}) {
  const none = !indexedDB || typeof indexedDB.open !== "function";
  let db = null;
  let lasting = false;
  let wiped = false;
  let gen = 0;
  // Memory, when nothing lasts: the same four stores.
  const mem = { meta: new Map(), out: new Map(), thumbs: new Map(), full: new Map() };

  // One transaction over `names`; fn(tx) makes its requests and returns a
  // getter for the answer. Resolves on oncomplete, rejects on error or abort.
  const run = (names, mode, fn) =>
    new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction(names, mode);
      } catch (e) {
        reject(e);
        return;
      }
      let get = null;
      tx.oncomplete = () => {
        try {
          resolve(typeof get === "function" ? get() : undefined);
        } catch (e) {
          reject(e);
        }
      };
      tx.onerror = () => reject(tx.error || new Error("IndexedDB"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB"));
      try {
        get = fn(tx);
      } catch (e) {
        try {
          tx.abort();
        } catch {
          // already over
        }
        reject(e);
      }
    });
  const req = (r, then) => {
    r.onsuccess = () => then(r.result);
  };

  function open() {
    const mine = gen;
    return (async () => {
      if (wiped || none) return;
      try {
        const opened = await new Promise((resolve, reject) => {
          let late = false;
          const timer = setTimeout(() => {
            late = true;
            reject(new Error("IndexedDB did not answer"));
          }, openWaitMs);
          let r;
          try {
            r = indexedDB.open(PHOTO_DB, 1);
          } catch (e) {
            clearTimeout(timer);
            reject(e);
            return;
          }
          r.onupgradeneeded = () => {
            const d = r.result;
            for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
          };
          r.onsuccess = () => {
            if (late) {
              try { r.result.close(); } catch { /* nothing */ }
              return;
            }
            clearTimeout(timer);
            resolve(r.result);
          };
          r.onerror = () => {
            clearTimeout(timer);
            reject(r.error || new Error("IndexedDB"));
          };
          r.onblocked = () => {
            clearTimeout(timer);
            reject(new Error("IndexedDB blocked"));
          };
        });
        if (mine !== gen || wiped) {
          try { opened.close(); } catch { /* nothing */ }
          return;
        }
        // Forget (deleteDatabase) or another version wants it: let go at once.
        opened.onversionchange = () => {
          try { opened.close(); } catch { /* nothing */ }
          if (db === opened) {
            db = null;
            lasting = false;
          }
        };
        db = opened;
        lasting = true;
      } catch {
        db = null;
        lasting = false;
      }
    })();
  }
  let ready = open();

  const memGet = (store, key) => (mem[store].has(key) ? mem[store].get(key) : null);

  async function getOne(store, key) {
    await ready;
    if (!db) return memGet(store, key);
    try {
      const v = await run([store], "readonly", (tx) => {
        let got = null;
        req(tx.objectStore(store).get(key), (x) => (got = x === undefined ? null : x));
        return () => got;
      });
      return v;
    } catch {
      return null;
    }
  }

  async function putOne(store, key, value) {
    await ready;
    if (wiped) return false;
    if (!db) {
      mem[store].set(key, value);
      return true;
    }
    try {
      await run([store], "readwrite", (tx) => {
        tx.objectStore(store).put(value, key);
      });
      return true;
    } catch {
      return false;
    }
  }

  async function clearStores(names) {
    for (const s of names) mem[s].clear();
    if (!db) return true;
    try {
      await run(names, "readwrite", (tx) => {
        for (const s of names) tx.objectStore(s).clear();
      });
      return true;
    } catch {
      return false;
    }
  }

  // A cache put (full or thumbs) with its book of sizes and last use, in one
  // transaction; past the cap, the least recently used go first.
  async function lruPut(store, key, value) {
    await ready;
    if (wiped) return false;
    const size = typeof value === "string" ? value.length : 0;
    const over = (book) => {
      const ids = Object.keys(book);
      if (store === "thumbs") return ids.length > THUMBS_MAX;
      return ids.reduce((n, id) => n + (book[id].size || 0), 0) > FULL_MAX_BYTES;
    };
    const trim = (book, drop) => {
      while (over(book)) {
        const ids = Object.keys(book).filter((id) => id !== key);
        if (!ids.length) break;
        ids.sort((a, b) => (book[a].used || 0) - (book[b].used || 0));
        delete book[ids[0]];
        drop(ids[0]);
      }
    };
    if (!db) {
      const book = memGet("meta", LRU[store]) || {};
      mem[store].set(key, value);
      book[key] = { size, used: now() };
      trim(book, (id) => mem[store].delete(id));
      mem.meta.set(LRU[store], book);
      return true;
    }
    try {
      await run([store, "meta"], "readwrite", (tx) => {
        const st = tx.objectStore(store);
        const meta = tx.objectStore("meta");
        req(meta.get(LRU[store]), (got) => {
          const book = got && typeof got === "object" ? got : {};
          st.put(value, key);
          book[key] = { size, used: now() };
          trim(book, (id) => st.delete(id));
          meta.put(book, LRU[store]);
        });
      });
      return true;
    } catch {
      return false;
    }
  }

  // A cache read that marks the entry as just used (best effort).
  async function lruGet(store, key) {
    const v = await getOne(store, key);
    if (v === null || !db) return v;
    run(["meta"], "readwrite", (tx) => {
      const meta = tx.objectStore("meta");
      req(meta.get(LRU[store]), (book) => {
        if (book && book[key]) {
          book[key].used = now();
          meta.put(book, LRU[store]);
        }
      });
    }).catch(() => {});
    return v;
  }

  return {
    get ready() {
      return ready;
    },
    get lasting() {
      return lasting;
    },
    get none() {
      return none;
    },
    getMeta: (key) => getOne("meta", key),
    putMeta: (key, value) => putOne("meta", key, value),
    // Every shot waiting here, oldest first.
    async outAll() {
      await ready;
      let list = [];
      if (!db) list = [...mem.out.values()];
      else {
        try {
          list = await run(["out"], "readonly", (tx) => {
            let got = [];
            req(tx.objectStore("out").getAll(), (x) => (got = Array.isArray(x) ? x : []));
            return () => got;
          });
        } catch {
          list = [];
        }
      }
      return list.filter((r) => r && typeof r === "object" && typeof r.id === "string").sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    },
    getOut: (id) => getOne("out", id),
    // A new shot: { ok: true } once the transaction is over; { ok: false, why: "outFull" | "full" | "wiped" }.
    async putOut(rec) {
      await ready;
      if (wiped) return { ok: false, why: "wiped" };
      const count = async () => {
        if (!db) return mem.out.size;
        return run(["out"], "readonly", (tx) => {
          let n = 0;
          req(tx.objectStore("out").count(), (x) => (n = x));
          return () => n;
        });
      };
      try {
        const had = await getOne("out", rec.id);
        if (!had && (await count()) >= OUT_MAX) return { ok: false, why: "outFull" };
      } catch {
        // could not count: the put says
      }
      if (!db) {
        mem.out.set(rec.id, rec);
        return { ok: true };
      }
      const put = () => run(["out"], "readwrite", (tx) => {
        tx.objectStore("out").put(rec, rec.id);
      });
      try {
        await put();
        return { ok: true };
      } catch {
        // The phone is out of room: full is only a cache; empty it and try once more.
        await clearStores(["full"]);
        try {
          await putOne("meta", LRU.full, {});
          await put();
          return { ok: true };
        } catch {
          return { ok: false, why: "full" };
        }
      }
    },
    // Changes a waiting shot's tries, next, state or message (never its bytes). True when kept.
    async updateOut(id, patch) {
      await ready;
      if (wiped) return false;
      if (!db) {
        const r = mem.out.get(id);
        if (!r) return false;
        mem.out.set(id, { ...r, ...patch, data: r.data, thumb: r.thumb });
        return true;
      }
      try {
        return await run(["out"], "readwrite", (tx) => {
          const st = tx.objectStore("out");
          let kept = false;
          req(st.get(id), (r) => {
            if (!r) return;
            st.put({ ...r, ...patch, data: r.data, thumb: r.thumb }, id);
            kept = true;
          });
          return () => kept;
        });
      } catch {
        return false;
      }
    },
    // The backend has it: its picture to full, its thumb to thumbs and the
    // record out of out, in one transaction. True when done.
    async confirm(id) {
      await ready;
      if (!db) {
        const r = mem.out.get(id);
        mem.out.delete(id);
        if (r) {
          mem.full.set(id, r.data);
          mem.thumbs.set(id, r.thumb);
        }
        return true;
      }
      try {
        await run(["out", "full", "thumbs", "meta"], "readwrite", (tx) => {
          const out = tx.objectStore("out");
          req(out.get(id), (r) => {
            if (!r) return;
            tx.objectStore("full").put(r.data, id);
            tx.objectStore("thumbs").put(r.thumb, id);
            const meta = tx.objectStore("meta");
            for (const [store, size] of [["full", (r.data || "").length], ["thumbs", (r.thumb || "").length]]) {
              req(meta.get(LRU[store]), (got) => {
                const book = got && typeof got === "object" ? got : {};
                book[id] = { size, used: now() };
                meta.put(book, LRU[store]);
              });
            }
            out.delete(id);
          });
        });
        return true;
      } catch {
        return false;
      }
    },
    // Its owner removed it: off the phone.
    async dropOut(id) {
      await ready;
      mem.out.delete(id);
      if (!db) return true;
      try {
        await run(["out"], "readwrite", (tx) => {
          tx.objectStore("out").delete(id);
        });
        return true;
      } catch {
        return false;
      }
    },
    getThumb: (id) => lruGet("thumbs", id),
    putThumb: (id, data) => lruPut("thumbs", id, data),
    getFull: (id) => lruGet("full", id),
    putFull: (id, data) => lruPut("full", id, data),
    // Drops a removed photo's kept copies (best effort).
    async forget(id) {
      await ready;
      mem.full.delete(id);
      mem.thumbs.delete(id);
      if (!db) return;
      try {
        await run(["full", "thumbs"], "readwrite", (tx) => {
          tx.objectStore("full").delete(id);
          tx.objectStore("thumbs").delete(id);
        });
      } catch {
        // stays until the cap takes it
      }
    },
    // A refused link (keepOut true): meta, thumbs and full emptied, the
    // person's own unsent shots kept. Forget (keepOut false): the database
    // is deleted, and not opened again.
    async wipe({ keepOut = true } = {}) {
      gen++;
      if (keepOut) {
        await ready;
        await clearStores(["meta", "thumbs", "full"]);
        return;
      }
      wiped = true;
      for (const s of STORES) mem[s].clear();
      lasting = false;
      const was = db;
      db = null;
      if (was) {
        try { was.close(); } catch { /* nothing */ }
      }
      if (!none && typeof indexedDB.deleteDatabase === "function") {
        await new Promise((done) => {
          const t = setTimeout(done, openWaitMs);
          let r;
          try {
            r = indexedDB.deleteDatabase(PHOTO_DB);
          } catch {
            clearTimeout(t);
            done();
            return;
          }
          r.onsuccess = r.onerror = r.onblocked = () => {
            clearTimeout(t);
            done();
          };
        });
      }
    },
  };
}
