/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// An IndexedDB stand-in for the Photo Desk's keep (js/photokeep.js): several
// object stores, transactions over more than one, requests made inside
// another's onsuccess, oncomplete only once every request has answered, and
// an abort that puts every store of the transaction back as it was (a
// failed put leaves nothing half written). Built on the ticket keep's
// stand-in (tests/tickets.test.js fakeIndexedDB), which has one store only.
//
// fakePhotoIDB({ hangs, fails }) -> { open, deleteDatabase, stores, failPut,
// opens, deleted }: failPut(store, key, value) -> true makes that put fail
// with a QuotaExceededError and the transaction abort.

export function fakePhotoIDB({ hangs = false, fails = false } = {}) {
  const stores = {};
  const state = { stores, failPut: null, opens: 0, deleted: 0 };
  const clone = (v) => (v === undefined ? undefined : structuredClone(v));

  function transaction(names, mode) {
    const list = [].concat(names);
    for (const n of list) if (!stores[n]) throw new Error("NotFoundError: " + n);
    const snapshot = list.map((n) => [n, new Map(stores[n])]);
    const t = { oncomplete: null, onerror: null, onabort: null, error: null };
    let ops = 0;
    let over = false;
    const settle = () =>
      queueMicrotask(() =>
        queueMicrotask(() => {
          if (over || ops !== 0) return;
          over = true;
          if (t.oncomplete) t.oncomplete();
        }),
      );
    const abort = (e) => {
      if (over) return;
      over = true;
      t.error = e;
      for (const [n, m] of snapshot) stores[n] = m;
      queueMicrotask(() => t.onabort && t.onabort());
    };
    t.abort = () => abort(new Error("AbortError"));
    const request = (run) => {
      const r = { result: undefined, error: null, onsuccess: null, onerror: null };
      ops++;
      queueMicrotask(() => {
        if (over) return;
        try {
          r.result = run();
        } catch (e) {
          ops--;
          r.error = e;
          if (r.onerror) r.onerror({ target: r });
          abort(e);
          return;
        }
        if (r.onsuccess) r.onsuccess({ target: r });
        ops--;
        settle();
      });
      return r;
    };
    t.objectStore = (name) => {
      if (!list.includes(name)) throw new Error("NotFoundError: " + name);
      const store = () => stores[name];
      const write = (fn) => {
        if (mode !== "readwrite") throw new Error("ReadOnlyError");
        return request(fn);
      };
      return {
        get: (k) => request(() => clone(store().get(k))),
        getAll: () => request(() => [...store().values()].map(clone)),
        getAllKeys: () => request(() => [...store().keys()]),
        count: () => request(() => store().size),
        put: (v, k) => write(() => {
          if (state.failPut && state.failPut(name, k, v)) {
            const e = new Error("The quota has been exceeded.");
            e.name = "QuotaExceededError";
            throw e;
          }
          store().set(k, clone(v));
          return k;
        }),
        delete: (k) => write(() => {
          store().delete(k);
        }),
        clear: () => write(() => {
          store().clear();
        }),
      };
    };
    settle();
    return t;
  }

  const db = {
    objectStoreNames: { contains: (n) => Object.prototype.hasOwnProperty.call(stores, n) },
    createObjectStore(n) {
      stores[n] = new Map();
    },
    transaction,
    close() {
      this.closed = (this.closed || 0) + 1;
    },
    onversionchange: null,
  };
  state.db = db;
  state.open = () => {
    state.opens++;
    const r = { result: db, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
    if (hangs) return r;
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
  };
  state.deleteDatabase = () => {
    state.deleted++;
    for (const n of Object.keys(stores)) delete stores[n];
    const r = { onsuccess: null, onerror: null, onblocked: null };
    queueMicrotask(() => r.onsuccess && r.onsuccess());
    return r;
  };
  return state;
}
