/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// An IndexedDB stand-in for the optional section's vault (js/wrappedvault.js). It holds values as they are (key objects
// too), makes a database only when its upgrade is not aborted, and a transaction is all or nothing.
//
// vaultIDB() -> { open, deleteDatabase, dbs: Map name -> Map key -> value, made (how many databases were ever made),
//   opens, deleted, log: ["clear" | "delete"], hang: { open, clear, put, del } (true: that one never answers; letGo() lets all
//   that hang go on), failPut (value -> an error to throw, or null) }
export function vaultIDB() {
  const me = { dbs: new Map(), made: 0, opens: 0, deleted: 0, live: 0, log: [], hang: {}, failPut: () => null };
  const waiting = [];
  me.letGo = () => waiting.splice(0).forEach((fn) => fn());
  const soon = (fn) => setImmediate(fn);
  const transaction = (name, values) => (store, mode = "readonly") => {
    const draft = new Map(values);
    const tx = { oncomplete: null, onabort: null, onerror: null, error: null };
    let pending = 0;
    let over = false;
    const settle = () => soon(() => {
      if (over || pending) return;
      over = true;
      if (mode === "readwrite") {
        values.clear();
        for (const [k, v] of draft) values.set(k, v);
        me.dbs.set(name, values); // one that lands after a deletion is there again
      }
      if (tx.oncomplete) tx.oncomplete();
    });
    tx.abort = () => {
      if (over) throw new DOMException("over", "InvalidStateError");
      over = true;
      soon(() => tx.onabort && tx.onabort());
    };
    const ask = (run, hangs) => {
      if (over) throw new DOMException("over", "TransactionInactiveError");
      const r = { onsuccess: null, result: undefined };
      pending++;
      const go = () => {
        if (over) return;
        r.result = run();
        if (r.onsuccess) r.onsuccess();
        pending--;
        settle();
      };
      if (hangs) waiting.push(go);
      else soon(go);
      return r;
    };
    const writes = () => { if (mode !== "readwrite") throw new DOMException("read only", "ReadOnlyError"); };
    tx.objectStore = () => ({
      get: (k) => ask(() => draft.get(k)),
      put(v, k) {
        writes();
        const no = me.failPut(v);
        if (no) throw no;
        return ask(() => draft.set(k, v), me.hang.put);
      },
      clear() {
        writes();
        return ask(() => {
          draft.clear();
          me.log.push("clear");
        }, me.hang.clear);
      },
    });
    settle();
    return tx;
  };
  me.open = (name) => {
    me.opens++;
    const r = { onsuccess: null, onerror: null, onupgradeneeded: null, result: null, transaction: null };
    const go = () => {
      const give = () => {
        me.live++;
        let shut = false;
        r.result = { transaction: transaction(name, me.dbs.get(name)), close() { if (!shut) me.live--; shut = true; }, onversionchange: null };
        r.onsuccess();
      };
      if (me.dbs.has(name)) return give();
      let aborted = false;
      let store = false;
      r.result = { createObjectStore: () => (store = true) };
      r.transaction = { abort: () => (aborted = true) };
      r.onupgradeneeded();
      if (aborted || !store) return r.onerror({ preventDefault() {} });
      me.made++;
      me.dbs.set(name, new Map());
      return give();
    };
    if (me.hang.open) waiting.push(go);
    else soon(go);
    return r;
  };
  me.deleteDatabase = (name) => {
    me.deleted++;
    const r = { onsuccess: null, onerror: null, onblocked: null };
    if (!me.hang.del) soon(() => {
      me.dbs.delete(name);
      me.log.push("delete");
      if (r.onsuccess) r.onsuccess();
    });
    return r;
  };
  return me;
}
