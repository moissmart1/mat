import test from "node:test";
import assert from "node:assert/strict";
import { forgetPhone, clearTrip } from "../js/forget.js";

const SCOPE = "https://host.test/mat/";

function stand() {
  const deleted = { dbs: [], caches: [], unregistered: [] };
  const indexedDB = {
    databases: async () => ["mat-tickets", "mat-plan", "mat.extra", "chi-offline", "matter", "other"].map((name) => ({ name })),
    deleteDatabase(name) {
      deleted.dbs.push(name);
      const req = {};
      setTimeout(() => req.onsuccess && req.onsuccess(), 0);
      return req;
    },
  };
  const caches = {
    keys: async () => ["mat-shell-28", "mat-fonts", "chi-shell-3", "matrix", "other"],
    delete: async (n) => deleted.caches.push(n),
  };
  const reg = (scope) => ({ scope, unregister: async () => deleted.unregistered.push(scope) });
  const serviceWorker = {
    getRegistrations: async () => [reg(SCOPE), reg("https://host.test/chi/"), reg("https://host.test/"), reg("https://host.test/mat/sub/"), reg("https://other.test/mat/")],
  };
  return { deleted, indexedDB, caches, serviceWorker };
}

test("forgetPhone removes only this app's caches, databases and worker", async () => {
  const s = stand();
  await forgetPhone({ storages: [], indexedDB: s.indexedDB, caches: s.caches, serviceWorker: s.serviceWorker, scope: SCOPE });
  assert.deepEqual(s.deleted.caches.sort(), ["mat-fonts", "mat-shell-28"]);
  assert.deepEqual(s.deleted.dbs.sort(), ["mat-plan", "mat-tickets", "mat.extra"]); // mat-plan: the plan too big for mat.cache (#133)
  assert.deepEqual(s.deleted.unregistered, [SCOPE]);
});

test("forgetPhone with no scope given unregisters no worker", async () => {
  const s = stand();
  await forgetPhone({ storages: [], serviceWorker: s.serviceWorker });
  assert.deepEqual(s.deleted.unregistered, []);
});

test("forgetPhone works on a phone without indexedDB.databases", async () => {
  const s = stand();
  await forgetPhone({ storages: [], indexedDB: { deleteDatabase: () => assert.fail("nothing to delete") }, caches: s.caches, serviceWorker: s.serviceWorker, scope: SCOPE });
  assert.deepEqual(s.deleted.caches.sort(), ["mat-fonts", "mat-shell-28"]);
  assert.deepEqual(s.deleted.unregistered, [SCOPE]);
});

test("Forget this phone and a refused key take mat.bulkBatch (Take all back's record) and mat.cacheStale (issue #126) with the rest; a refused key keeps only the queue", async () => {
  const mem = () => {
    const m = new Map([["mat.bulkBatch", "[]"], ["mat.listSkip", "[]"], ["mat.cacheStale", "7"], ["mat.key", "k"], ["mat.queue", "[1]"], ["other.app", "x"]]);
    return { m, get length() { return m.size; }, key: (i) => [...m.keys()][i], removeItem: (k) => m.delete(k), setItem: (k, v) => m.set(k, v), getItem: (k) => m.get(k) ?? null };
  };
  const forgot = mem();
  await forgetPhone({ storages: [forgot] });
  assert.deepEqual([...forgot.m.keys()], ["other.app"]);
  const refused = mem();
  clearTrip(refused, { queue: "[1]" });
  assert.deepEqual([...refused.m.keys()].sort(), ["mat.queue", "other.app"]);
});

// ---------- wave C2 (#7) ----------

// "done", or "hung" when forgetPhone has not ended after 1 s (a timer keeps
// the test alive, so a promise that never settles fails instead of passing).
const ends = (opts) => Promise.race([forgetPhone(opts).then(() => "done"), new Promise((r) => setTimeout(() => r("hung"), 1000))]);

test("C2 R1-10: a refused key keeps the small settings (sound, the how-to, which pictures are fetched); Forget this phone takes them too", async () => {
  const mem = () => {
    const m = new Map([["mat.sound", "off"], ["mat.how", "1"], ["mat.tixFetch", "open"], ["mat.wrappedSeen", "1"], ["mat.where", "on"], ["mat.key", "k"], ["mat.me", "Mika"], ["mat.cache", "{}"], ["mat.tab", "money"], ["other.app", "x"]]);
    return { m, get length() { return m.size; }, key: (i) => [...m.keys()][i], removeItem: (k) => m.delete(k), setItem: (k, v) => m.set(k, v), getItem: (k) => m.get(k) ?? null };
  };
  const refused = mem();
  clearTrip(refused, { queue: "[1]", keepSettings: true });
  assert.deepEqual([...refused.m.keys()].sort(), ["mat.how", "mat.queue", "mat.sound", "mat.tixFetch", "mat.wrappedSeen", "other.app"], "the Location choice goes (it is reset with the link)");
  const plain = mem();
  clearTrip(plain);
  assert.deepEqual([...plain.m.keys()], ["other.app"]);
  const forgot = mem();
  await forgetPhone({ storages: [forgot] });
  assert.deepEqual([...forgot.m.keys()], ["other.app"]);
});

test("C2 V-2: an IndexedDB whose list of databases never answers holds Forget up at most the listing limit; caches and the worker go first", async () => {
  const s = stand();
  const order = [];
  const caches = { keys: async () => { order.push("caches"); return ["mat-shell-28"]; }, delete: async (n) => s.deleted.caches.push(n) };
  const serviceWorker = { getRegistrations: async () => { order.push("worker"); return [{ scope: SCOPE, unregister: async () => s.deleted.unregistered.push(SCOPE) }]; } };
  const indexedDB = { databases: () => { order.push("databases"); return new Promise(() => {}); }, deleteDatabase: () => assert.fail("nothing listed") };
  assert.equal(await ends({ storages: [], indexedDB, caches, serviceWorker, scope: SCOPE, waitMs: 40 }), "done", "it ends by itself");
  assert.deepEqual(order, ["caches", "worker", "databases"]);
  assert.deepEqual(s.deleted.caches, ["mat-shell-28"]);
  assert.deepEqual(s.deleted.unregistered, [SCOPE]);
});

test("C2 V-2: a database delete that never answers holds Forget up at most the limit too", async () => {
  const indexedDB = { databases: async () => [{ name: "mat-tickets" }], deleteDatabase: () => ({}) };
  assert.equal(await ends({ storages: [], indexedDB, waitMs: 40 }), "done");
});

test("C2 V-2: the limit is 3 seconds unless given", async () => {
  const { FORGET_WAIT_MS } = await import("../js/forget.js");
  assert.equal(FORGET_WAIT_MS, 3000);
});

test("C2 fix round 1, I3: caches and the worker that never answer hold Forget up at most the limit too", async () => {
  const never = () => new Promise(() => {});
  const cases = [
    { caches: { keys: never } },
    { caches: { keys: async () => ["mat-shell-x"], delete: never } },
    { serviceWorker: { getRegistrations: never }, scope: SCOPE },
    { serviceWorker: { getRegistrations: async () => [{ scope: SCOPE, unregister: never }] }, scope: SCOPE },
  ];
  for (const [i, c] of cases.entries()) assert.equal(await ends({ storages: [], waitMs: 40, ...c }), "done", "case " + i);
});
