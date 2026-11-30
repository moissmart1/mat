// The plan kept in IndexedDB when it does not fit in localStorage (issue #133).
import test from "node:test";
import assert from "node:assert/strict";
import { createPlanKeep } from "../js/plankeep.js";

// Enough of IndexedDB for js/plankeep.js: databases by name, one object store each.
//   hangs: open never answers (a known WebKit fault); fails: open errors;
//   full: every put aborts with a quota error.
function fakeIndexedDB({ hangs = false, fails = false, full = false } = {}) {
  const dbs = new Map(); // name -> Map
  const idb = { dbs, opens: 0, deleted: [], hangs, fails, full, conns: [] };
  const conn = (name) => {
    const c = {
      closed: false,
      onversionchange: null,
      objectStoreNames: { contains: () => true },
      createObjectStore() {},
      close() { c.closed = true; },
      transaction() {
        if (c.closed) throw new Error("InvalidStateError");
        const data = dbs.get(name);
        const t = { oncomplete: null, onerror: null, onabort: null, error: null, aborted: false, completed: false };
        // Complete once every request asked (also from a request's onsuccess) has settled.
        let pending = 0;
        const settle = () => queueMicrotask(() => {
          if (pending === 0 && !t.aborted && !t.completed) {
            t.completed = true;
            if (t.oncomplete) t.oncomplete();
          }
        });
        const treq = (run) => {
          pending++;
          const r = { result: undefined, error: null, onsuccess: null, onerror: null };
          queueMicrotask(() => {
            try {
              r.result = run();
              if (r.onsuccess) r.onsuccess({ target: r });
            } catch (e) {
              r.error = e;
              if (r.onerror) r.onerror({ target: r });
            }
            pending--;
            settle();
          });
          return r;
        };
        t.abort = () => { t.aborted = true; if (t.onabort) t.onabort(); };
        t.objectStore = () => ({
          get: (k) => treq(() => data.get(k)),
          put: (v, k) => {
            if (idb.full) {
              queueMicrotask(() => { t.error = new Error("QuotaExceededError"); t.aborted = true; if (t.onabort) t.onabort(); });
              return treq(() => { throw new Error("QuotaExceededError"); });
            }
            return treq(() => { data.set(k, v); return k; });
          },
          delete: (k) => treq(() => { data.delete(k); }),
        });
        return t;
      },
    };
    idb.conns.push(c);
    return c;
  };
  idb.open = (name) => {
    idb.opens++;
    const r = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
    if (idb.hangs) return r;
    // Requests are taken in order: a delete asked after this open comes after it.
    const fresh = !idb.fails && !dbs.has(name);
    if (fresh) dbs.set(name, new Map());
    queueMicrotask(() => {
      if (idb.fails) {
        r.error = new Error("SecurityError");
        if (r.onerror) r.onerror({ target: r });
        return;
      }
      r.result = conn(name);
      if (fresh && r.onupgradeneeded) r.onupgradeneeded({ target: r });
      if (r.onsuccess) r.onsuccess({ target: r });
    });
    return r;
  };
  idb.deleteDatabase = (name) => {
    idb.deleted.push(name);
    const r = { onsuccess: null, onerror: null, onblocked: null };
    for (const c of idb.conns) if (!c.closed && c.onversionchange) c.onversionchange();
    dbs.delete(name);
    queueMicrotask(() => r.onsuccess && r.onsuccess());
    return r;
  };
  return idb;
}

test("plan keep: put then get gives the whole text back, in a database named mat-plan; drop removes it", async () => {
  const idb = fakeIndexedDB();
  const pk = createPlanKeep({ indexedDB: idb });
  const big = JSON.stringify({ data: { stops: ["x".repeat(200000)] }, rev: 7 });
  assert.equal(await pk.put(big), true);
  assert.deepEqual([...idb.dbs.keys()], ["mat-plan"]);
  assert.equal(await pk.get(), big);
  // Another start (a new keep on the same IndexedDB) reads it too.
  assert.equal(await createPlanKeep({ indexedDB: idb }).get(), big);
  await pk.drop();
  assert.equal(await pk.get(), null);
});

test("plan keep: nothing is opened until it is needed (a plan that fits never makes a database)", async () => {
  const idb = fakeIndexedDB();
  createPlanKeep({ indexedDB: idb });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(idb.opens, 0);
  assert.equal(idb.dbs.size, 0);
});

test("plan keep: IndexedDB not answering: get answers null and put false within the time limit", async () => {
  const idb = fakeIndexedDB({ hangs: true });
  const pk = createPlanKeep({ indexedDB: idb, waitMs: 20, writeWaitMs: 30 });
  const t0 = Date.now();
  assert.equal(await pk.get(), null);
  assert.equal(await pk.put("{}"), false);
  assert.ok(Date.now() - t0 < 1000);
});

test("plan keep: an open that fails, a full IndexedDB, and no IndexedDB at all: put false, get null, never a throw", async () => {
  const failing = createPlanKeep({ indexedDB: fakeIndexedDB({ fails: true }) });
  assert.equal(await failing.put("{}"), false);
  assert.equal(await failing.get(), null);
  const full = createPlanKeep({ indexedDB: fakeIndexedDB({ full: true }) });
  assert.equal(await full.put("{}"), false);
  const none = createPlanKeep({ indexedDB: null });
  assert.equal(none.none, true);
  assert.equal(await none.put("{}"), false);
  assert.equal(await none.get(), null);
  await none.drop();
  await none.wipe();
});

test("plan keep: wipe deletes the database and refuses everything until restart; memoryOnly only lets go", async () => {
  const idb = fakeIndexedDB();
  const pk = createPlanKeep({ indexedDB: idb });
  assert.equal(await pk.put("{\"rev\":1}"), true);
  await pk.wipe();
  assert.deepEqual(idb.deleted, ["mat-plan"]);
  assert.equal(idb.dbs.size, 0);
  assert.equal(await pk.put("{}"), false, "refused while wiped");
  assert.equal(await pk.get(), null);
  assert.equal(idb.dbs.size, 0, "nothing opened again after the wipe");
  pk.restart();
  assert.equal(await pk.put("{\"rev\":2}"), true);
  assert.equal(await pk.get(), "{\"rev\":2}");
  // Heard from another tab: the connection closed, nothing deleted by this one.
  const conns = idb.conns.length;
  await pk.wipe({ memoryOnly: true });
  assert.deepEqual(idb.deleted, ["mat-plan"]);
  assert.equal(idb.dbs.get("mat-plan").get("plan").text, "{\"rev\":2}");
  assert.ok(idb.conns.slice(0, conns).every((c) => c.closed));
});

test("plan keep: a put on its way when the wipe comes is not counted as kept", async () => {
  const idb = fakeIndexedDB();
  const pk = createPlanKeep({ indexedDB: idb });
  const on = pk.put("{\"rev\":3}");
  await pk.wipe();
  assert.equal(await on, false);
  assert.equal(idb.dbs.size, 0);
});

test("plan keep: the database deleted elsewhere (Forget in another tab): the connection is let go, the next put opens again", async () => {
  const idb = fakeIndexedDB();
  const pk = createPlanKeep({ indexedDB: idb });
  assert.equal(await pk.put("{\"rev\":1}"), true);
  idb.deleteDatabase("mat-plan");
  assert.equal(idb.conns[0].closed, true);
  assert.equal(await pk.put("{\"rev\":2}"), true);
  assert.equal(idb.opens, 2);
});

test("plan keep (review I1, I2): a put never replaces a newer revision; a drop never deletes one newer than the plan that fitted", async () => {
  const idb = fakeIndexedDB();
  const pk = createPlanKeep({ indexedDB: idb });
  assert.equal(await pk.put("five", 5), true);
  assert.equal(await pk.put("four", 4), "newer", "an older plan is not put over it");
  assert.equal(await pk.get(), "five");
  assert.equal(await pk.put("five again", 5), true, "the same revision may be written again");
  assert.equal(await pk.put("six", 6), true);
  await pk.drop(5);
  assert.equal(await pk.get(), "six", "kept: newer than the plan that fitted");
  await pk.drop(6);
  assert.equal(await pk.get(), null);
  await pk.drop(6); // nothing there: fine
  assert.deepEqual(idb.dbs.get("mat-plan").get("plan"), undefined);
});
