import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createApi } from "../js/api.js";
import { createStore, noAnswerMeans, confirmDelay, RETURN_GRACE_MS, KEY_DOUBT_MS, KEY_DOUBTED } from "../js/store.js";
import { balances, direct } from "../js/money.js";

const require = createRequire(import.meta.url);
const { createFakeBackend } = require("./fake-backend.cjs");
const SEED = require("./fixtures/seed.json");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KEY = "test-key";
const URL = "https://example.test/exec";
const NOW = Date.UTC(2037, 11, 11, 3);
const ALL = ["Mika", "Aron", "Tess"];
const UNDO_FAILED = "Couldn’t undo that. Try again from History.";
const STALE = "That was changed again since. Undo the newer change first.";

// ---------- helpers ----------

function memStorage(init = {}) {
  const map = new Map(Object.entries(init));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
}

// A refusal of a key that opened the trip on this phone is believed only when
// it comes a minute or more after the first (KEY_DOUBTED, 2026-12-10). Cases
// about what a believed refusal does start from a first one a minute ago.
const firstRefusedAgo = (storage, at = NOW) => storage.setItem("mat.keyDoubt", String(at - KEY_DOUBT_MS));

// One phone: a store on its own (or a shared) storage, talking to a fake
// backend through createApi with a controllable network.
//   net.offline        every request fails like a dropped connection
//   net.failing        actions that fail like a dropped connection
//   net.override(body) return an envelope to answer instead of the backend
//   net.hold(action)   the next response for that action waits for release()
//   net.lose           actions that reach the backend but whose reply is lost
//   net.garble         actions that reach the backend but get a non-envelope reply
//   net.knownOffline   the phone itself says it has no network: nothing is sent
//   timeoutMs          how long the api waits for a reply (the app's own 30 s by default)
// Aron owes Mika C$1,500: room for the stamps these cases make (#164: a
// payment is never more than is owed now).
const OWES = { expenses: [{ id: "exp00009", day: "pre", title: "Lodge", amount: 3000, currency: "CAD", paidBy: "Mika", split: ["Mika", "Aron"] }] };

function phone({ seed, fake, storage, me = "Mika", durableStorage = true, nowMs = NOW, clock, timeoutMs, ticketData, isHidden, getReady, reloadPage, onWait, planKeep, later } = {}) {
  fake = fake || createFakeBackend(seed);
  storage = storage || memStorage({ "mat.key": KEY, "mat.me": me });
  const net = { offline: false, knownOffline: false, failing: new Set(), lose: new Set(), garble: new Set(), override: null, holds: [], sent: [] };
  net.hold = (action) => {
    let release;
    const promise = new Promise((r) => { release = r; });
    net.holds.push({ action, promise, used: false });
    return release;
  };
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    net.sent.push(body);
    if (net.offline || net.failing.has(body.action)) throw new TypeError("Failed to fetch");
    let env = net.override ? net.override(body) : null;
    if (!env) env = await fake(body);
    if (net.lose.has(body.action)) throw new TypeError("Load failed");
    if (net.garble.has(body.action)) return { ok: false, status: 502, text: async () => "<html>Bad gateway</html>" };
    const hold = net.holds.find((h) => h.action === body.action && !h.used);
    if (hold) {
      hold.used = true;
      await hold.promise;
    }
    return { ok: true, status: 200, text: async () => JSON.stringify(env) };
  };
  const api = createApi({ url: URL, getKey: () => storage.getItem("mat.key"), getActor: () => storage.getItem("mat.me"), fetchImpl, isOnline: () => !net.knownOffline, ...(timeoutMs ? { timeoutMs } : {}) });
  const waits = [];
  const store = createStore({ api, storage, durableStorage, now: clock || (() => nowMs), wait: async (ms) => { waits.push(ms); if (onWait) await onWait(ms); }, ...(ticketData ? { ticketData } : {}), ...(isHidden ? { isHidden } : {}), ...(getReady ? { getReady } : {}), ...(reloadPage ? { reloadPage } : {}), ...(planKeep ? { planKeep } : {}), hasNetwork: () => !net.knownOffline, ...(later ? { later } : {}) });
  return { fake, storage, net, api, store, waits };
}

// Straight to the backend, as another phone would.
async function backend(fake, action = "load", args = {}, actor = "Aron") {
  const r = await fake({ key: KEY, actor, action, args });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.data;
}

const until = async (f) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 5)); };
const sent = (fake, action) => fake.requests.filter((r) => r.action === action).length;
const queueOf = (storage) => JSON.parse(storage.getItem("mat.queue") || "[]");
const byId = (list, id) => list.find((x) => x.id === id);

function draft(over = {}) {
  return { day: "2037-12-11", title: "Dinner", amount: 14500, currency: "JPY", paidBy: "Mika", split: ALL.slice(), splitMode: "equal", splitVals: [], note: "", kind: "", ...over };
}

// The id of the line a write token made.
function idOf(store) {
  return store.state.lastChange.item.id;
}

// ---------- api ----------

test("api posts { key, actor, via, action, args } as text/plain and resolves { rev, data }", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, rev: 7, data: { hello: 1 } }) };
  };
  let actor = "Mika";
  const api = createApi({ url: URL, getKey: () => "sekret-key", getActor: () => actor, fetchImpl });
  actor = "Aron"; // read at call time
  const r = await api("load", { a: 1 });
  assert.deepEqual(r, { rev: 7, data: { hello: 1 } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, URL);
  assert.equal(calls[0].url.includes("sekret"), false);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers["Content-Type"], "text/plain;charset=utf-8");
  assert.deepEqual(JSON.parse(calls[0].init.body), { key: "sekret-key", actor: "Aron", via: "app", action: "load", args: { a: 1 } });
});

test("api rejects with the backend's error code, network when fetch fails, server on a bad reply, and never shows the key", async () => {
  const reply = (text) => async () => ({ ok: true, status: 200, text: async () => text });
  const make = (fetchImpl) => createApi({ url: URL, getKey: () => "sekret-key", getActor: () => "Mika", fetchImpl });
  const cases = [
    [reply(JSON.stringify({ ok: false, error: "stale", message: "Too late." })), "stale"],
    [async () => { throw new TypeError("Failed to fetch"); }, "network"],
    [reply("<html>oops</html>"), "server"],
    [reply(JSON.stringify({ rev: 1, data: {} })), "server"],
    [reply(JSON.stringify({ ok: "yes" })), "server"],
  ];
  for (const [fetchImpl, code] of cases) {
    const err = await make(fetchImpl)("load").then(() => null, (e) => e);
    assert.ok(err instanceof Error, code);
    assert.equal(err.code, code);
    assert.equal(String(err.message).includes("sekret"), false);
    assert.equal(String(err.stack).includes("sekret"), false);
  }
});

test("api: one request can carry a shorter timeout (the confirming rev's 8 s)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signal = null;
  const never = (url, init) => { signal = init.signal; return new Promise(() => {}); };
  const api = createApi({ url: URL, getKey: () => "k", getActor: () => "Mika", fetchImpl: never, timeoutMs: 30000 });
  const request = api("rev", {}, { timeoutMs: 8000 }).then(() => null, (e) => e);
  t.mock.timers.tick(7999);
  assert.equal(signal.aborted, false, "not before its own timeout");
  t.mock.timers.tick(1);
  const err = await request;
  assert.equal(err.code, "network");
  assert.ok(signal.aborted, "aborted at 8 s, not 30 s");
});

test("api gives up after its timeout: a request that never settles is a network failure", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signal = null;
  const never = (url, init) => { signal = init.signal; return new Promise(() => {}); }; // ignores the signal, never settles
  const api = createApi({ url: URL, getKey: () => "sekret-key", getActor: () => "Mika", fetchImpl: never, timeoutMs: 20 });
  const request = api("rev").then(() => null, (e) => e);
  t.mock.timers.tick(19);
  assert.equal(signal.aborted, false, "the request gets its full timeout");
  t.mock.timers.tick(1);
  const err = await request;
  assert.ok(err instanceof Error);
  assert.equal(err.code, "network");
  assert.ok(signal && signal.aborted, "the request was aborted");
  assert.equal(String(err.message).includes("sekret"), false);

  // A body that never finishes counts the same.
  let reading = false;
  const slowBody = async () => ({
    text() {
      reading = true;
      return new Promise(() => {});
    },
  });
  const body = createApi({ url: URL, getKey: () => KEY, getActor: () => "Mika", fetchImpl: slowBody, timeoutMs: 20 })("rev").then(() => null, (e) => e);
  await Promise.resolve(); // fetch answered, but reading its body is still pending
  assert.equal(reading, true);
  t.mock.timers.tick(20);
  assert.equal((await body).code, "network");
});

test("api waits 30 seconds by default before giving up", async () => {
  const { API_TIMEOUT_MS } = await import("../js/api.js");
  assert.equal(API_TIMEOUT_MS, 30000);
});

test("api uses MAT_FAKE_API in place of fetch, and a rejection from it is a network failure", async () => {
  const bodies = [];
  let fetched = 0;
  const api = createApi({ url: URL, getKey: () => KEY, getActor: () => "Mika", fetchImpl: async () => { fetched++; } });
  try {
    globalThis.MAT_FAKE_API = async (body) => { bodies.push(body); return { ok: true, rev: 3, data: { x: 1 } }; };
    assert.deepEqual(await api("rev", {}), { rev: 3, data: { x: 1 } });
    assert.deepEqual(bodies, [{ key: KEY, actor: "Mika", via: "app", action: "rev", args: {} }]);
    globalThis.MAT_FAKE_API = () => Promise.reject(new Error("bridge down"));
    const err = await api("rev", {}).then(() => null, (e) => e);
    assert.equal(err.code, "network");
    assert.equal(fetched, 0);
  } finally {
    delete globalThis.MAT_FAKE_API;
  }
});

// ---------- boot ----------

test("Boot paints from cache first", async () => {
  const p = phone({ seed: SEED });
  const empty = await backend(createFakeBackend());
  const cached = { id: "cached0001", ...draft({ title: "Cached" }), rate: 111, addedBy: "Mika", addedAt: "2037-12-11T01:00:00.000Z", deleted: false };
  p.storage.setItem("mat.cache", JSON.stringify({ data: { ...empty, expenses: [cached] }, rev: 0, loadedAt: 1000 }));
  const release = p.net.hold("load");
  const seen = [];
  p.store.subscribe((s) => seen.push({ ids: s.expenses.map((e) => e.id), loadedAt: s.loadedAt }));
  const booting = p.store.boot();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(seen.length >= 1);
  assert.deepEqual(seen[0].ids, ["cached0001"]);
  assert.equal(seen[0].loadedAt, 1000);
  assert.equal(p.store.state.status, "ready");
  release();
  await booting;
  const server = await backend(p.fake);
  assert.deepEqual(p.store.state.expenses, server.expenses);
  assert.deepEqual(p.store.state.people, server.people);
  assert.equal(p.store.state.status, "ready");
  assert.equal(p.store.state.loadedAt, NOW);
  assert.equal(p.store.state.online, true);
  assert.equal(p.store.state.me, "Mika");
  const cache = JSON.parse(p.storage.getItem("mat.cache"));
  assert.equal(cache.loadedAt, NOW);
  assert.equal(cache.data.expenses.length, 9);
});

test("No key", async () => {
  const p = phone({ storage: memStorage({ "mat.me": "Mika" }) });
  await p.store.boot();
  assert.equal(p.store.state.status, "nokey");
  assert.equal(p.net.sent.length, 0);
  assert.equal(p.fake.requests.length, 0);
});

test("Wrong key", async () => {
  const p = phone({ storage: memStorage({ "mat.key": "not-the-key", "mat.me": "Mika" }) });
  await p.store.boot();
  assert.equal(p.store.state.status, "nokey");
});

// Issue #85: a link pasted on the no-key screen with no signal. The key is
// kept (status stays "nokey", linkKept says so), and the next check that gets
// through opens the trip; a wrong key is refused then, as with signal.
test("a pasted key with no signal is kept (linkKept) and the next check opens the trip", async () => {
  const storage = memStorage({ "mat.me": "Mika" });
  const p = phone({ seed: SEED, storage });
  await p.store.boot();
  assert.deepEqual([p.store.state.status, p.store.state.linkKept], ["nokey", false], "no key: nothing kept");
  storage.setItem("mat.key", KEY); // what app.js onKey does, then boot
  p.net.offline = true;
  await p.store.boot();
  const s = p.store.state;
  assert.deepEqual([s.status, s.linkKept, s.keyRefused, s.online, s.loadedAt], ["nokey", true, false, false, null]);
  assert.equal(storage.getItem("mat.key"), KEY, "the key stays stored");
  await p.store.checkRev(); // still no signal: still kept
  assert.deepEqual([s.status, s.linkKept], ["nokey", true]);
  p.net.offline = false;
  await p.store.checkRev();
  await p.store.idle();
  assert.deepEqual([s.status, s.linkKept, s.online, s.loadedAt], ["ready", false, true, NOW]);
  assert.equal(s.expenses.length, 9);
  assert.equal(s.me, "Mika");
  assert.ok(storage.getItem("mat.cache"), "the trip is saved for the next open");
});

test("a pasted key kept with no signal is refused when signal returns, as with signal", async () => {
  const storage = memStorage({ "mat.me": "Mika" });
  const p = phone({ seed: SEED, storage });
  await p.store.boot();
  storage.setItem("mat.key", "not-the-key");
  p.net.offline = true;
  await p.store.boot();
  assert.deepEqual([p.store.state.status, p.store.state.linkKept], ["nokey", true]);
  p.net.offline = false;
  await p.store.checkRev();
  await p.store.idle();
  const s = p.store.state;
  assert.deepEqual([s.status, s.linkKept, s.keyRefused, s.cleared], ["nokey", false, true, null]);
  assert.equal(storage.getItem("mat.key"), null, "the refused key comes off");

  // With signal at the paste: refused at once, never kept.
  const q = phone({ seed: SEED, storage: memStorage({ "mat.me": "Mika" }) });
  await q.store.boot();
  q.storage.setItem("mat.key", "not-the-key");
  await q.store.boot();
  assert.deepEqual([q.store.state.status, q.store.state.linkKept, q.store.state.keyRefused], ["nokey", false, true]);
});

test("a kept link: a relaunch with signal opens; Forget this phone and a new paste start clean", async () => {
  const storage = memStorage({ "mat.me": "Mika" });
  const p = phone({ seed: SEED, storage });
  await p.store.boot();
  storage.setItem("mat.key", KEY);
  p.net.offline = true;
  await p.store.boot();
  assert.equal(p.store.state.linkKept, true);
  // Relaunch (a new page on the same storage) with signal back.
  const again = phone({ seed: SEED, fake: p.fake, storage });
  await again.store.boot();
  assert.deepEqual([again.store.state.status, again.store.state.linkKept, again.store.state.expenses.length], ["ready", false, 9]);
  // Forget this phone while a link is kept: the plain no-key screen.
  p.store.forgot();
  assert.deepEqual([p.store.state.status, p.store.state.linkKept, p.store.state.keyRefused], ["nokey", false, false]);
  // A boot that is still loading says nothing is kept yet.
  storage.setItem("mat.key", KEY);
  p.net.offline = true;
  await p.store.boot();
  assert.equal(p.store.state.linkKept, true);
  p.net.offline = false;
  const release = p.net.hold("load");
  const booting = p.store.boot();
  assert.equal(p.store.state.linkKept, false, "a new boot starts from nothing kept");
  release();
  await booting;
  assert.deepEqual([p.store.state.status, p.store.state.linkKept], ["ready", false]);
});

test("a relaunch still without signal, key stored and no trip ever loaded: still kept; the next check opens it", async () => {
  const storage = memStorage({ "mat.me": "Mika" });
  const p = phone({ seed: SEED, storage });
  await p.store.boot();
  storage.setItem("mat.key", KEY);
  p.net.offline = true;
  await p.store.boot();
  assert.equal(p.store.state.linkKept, true);
  // The app closed and opened again, still with no signal.
  const again = phone({ seed: SEED, fake: p.fake, storage });
  again.net.offline = true;
  await again.store.boot();
  const s = again.store.state;
  assert.deepEqual([s.status, s.linkKept, s.keyRefused, s.loadedAt], ["nokey", true, false, null]);
  await again.store.checkRev();
  assert.deepEqual([s.status, s.linkKept], ["nokey", true], "a check with no signal leaves it kept");
  again.net.offline = false;
  await again.store.checkRev();
  await again.store.idle();
  assert.deepEqual([s.status, s.linkKept, s.expenses.length], ["ready", false, 9]);
});

test("a relaunch with no signal and a saved trip is unchanged: the trip shows, nothing kept", async () => {
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const p = phone({ seed: SEED, storage });
  await p.store.boot();
  const again = phone({ seed: SEED, fake: p.fake, storage });
  again.net.offline = true;
  await again.store.boot();
  assert.deepEqual([again.store.state.status, again.store.state.linkKept, again.store.state.expenses.length], ["ready", false, 9]);
});

test("a refused key is never kept, on a relaunch either", async () => {
  const storage = memStorage({ "mat.key": "not-the-key", "mat.me": "Mika" });
  const p = phone({ seed: SEED, storage });
  await p.store.boot();
  assert.deepEqual([p.store.state.status, p.store.state.keyRefused, p.store.state.linkKept], ["nokey", true, false]);
  assert.equal(storage.getItem("mat.key"), null);
  const again = phone({ seed: SEED, fake: p.fake, storage });
  again.net.offline = true;
  await again.store.boot();
  assert.deepEqual([again.store.state.status, again.store.state.linkKept], ["nokey", false], "no key: the plain no-key screen");
  assert.equal(again.net.sent.length, 0);
});

// Round 3 of issue #85 (review M1, M6, M2/M4).
test("linkChecking: on while a key with no trip waits for its first load, off when it answers either way", async () => {
  const storage = memStorage({ "mat.me": "Mika" });
  const p = phone({ seed: SEED, storage });
  await p.store.boot();
  assert.equal(p.store.state.linkChecking, false, "no key: nothing to check");
  storage.setItem("mat.key", KEY);
  const release = p.net.hold("load");
  const booting = p.store.boot();
  await until(() => p.store.state.linkChecking);
  assert.deepEqual([p.store.state.status, p.store.state.linkChecking, p.store.state.linkKept], ["nokey", true, false]);
  release();
  await booting;
  assert.deepEqual([p.store.state.status, p.store.state.linkChecking], ["ready", false]);
  // A phone with a saved trip never checks: it shows the trip at once.
  const again = phone({ seed: SEED, fake: p.fake, storage });
  const held = again.net.hold("load");
  const b2 = again.store.boot();
  await until(() => again.net.sent.length > 0);
  assert.deepEqual([again.store.state.status, again.store.state.linkChecking], ["ready", false]);
  held();
  await b2;
  // No answer: checking ends, the link is kept (no signal).
  const q = phone({ seed: SEED, storage: memStorage({ "mat.key": KEY, "mat.me": "Mika" }) });
  q.net.offline = true;
  await q.store.boot();
  assert.deepEqual([q.store.state.linkChecking, q.store.state.linkKept, q.store.state.linkFault], [false, true, "signal"]);
});

test("linkFault: the trip sheet answering badly is 'sheet' (the phone has signal); no answer is 'signal'; a load clears it", async () => {
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const p = phone({ seed: SEED, storage });
  p.net.garble.add("load");
  await p.store.boot();
  const s = p.store.state;
  assert.deepEqual([s.status, s.linkKept, s.linkFault, s.online], ["nokey", true, "sheet", true]);
  p.net.garble.delete("load");
  p.net.offline = true;
  await p.store.checkRev();
  assert.deepEqual([s.linkKept, s.linkFault], [true, "signal"], "now no answer at all");
  p.net.offline = false;
  p.net.garble.add("rev");
  await p.store.checkRev();
  assert.deepEqual([s.linkKept, s.linkFault], [true, "sheet"]);
  p.net.garble.delete("rev");
  await p.store.checkRev();
  assert.deepEqual([s.status, s.linkKept, s.linkFault], ["ready", false, null]);
});

test("a new key pasted while the last one's load still waits: the old answer, refusal or trip, never touches the new one", async () => {
  // The old (wrong) key's load is refused after the new key was pasted.
  const storage = memStorage({ "mat.me": "Mika" });
  const p = phone({ seed: SEED, storage });
  await p.store.boot();
  storage.setItem("mat.key", "not-the-key");
  const releaseOld = p.net.hold("load");
  const first = p.store.boot();
  await until(() => p.net.sent.length === 1);
  storage.setItem("mat.key", KEY); // "Use a different link", then Open
  await p.store.boot();
  assert.deepEqual([p.store.state.status, p.store.state.expenses.length], ["ready", 9]);
  releaseOld();
  await first;
  await p.store.idle();
  const s = p.store.state;
  assert.deepEqual([s.status, s.keyRefused, s.linkKept, s.expenses.length], ["ready", false, false, 9], "the late refusal was the old key's");
  assert.equal(storage.getItem("mat.key"), KEY, "the new key stays");

  // The old key's load answers with a trip after a new key was pasted (and is still waiting): not opened.
  const fake = createFakeBackend(SEED);
  const st = memStorage({ "mat.me": "Mika", "mat.key": KEY });
  const q = phone({ fake, storage: st });
  const holdFirst = q.net.hold("load");
  const b1 = q.store.boot();
  await until(() => q.net.sent.length === 1);
  st.setItem("mat.key", "another-key");
  q.net.offline = true;
  await q.store.boot();
  assert.deepEqual([q.store.state.status, q.store.state.linkKept], ["nokey", true]);
  holdFirst();
  await b1;
  assert.deepEqual([q.store.state.status, q.store.state.linkKept, q.store.state.expenses.length], ["nokey", true, 0], "the first key's trip is not opened under the second");
  assert.equal(st.getItem("mat.cache"), null);
});

// Round 3 review, I1: the address key of an earlier boot never replaces a link pasted after it.
test("an address key whose load still hangs when another link is pasted: the pasted key stays, nothing opens as the address key, the old boot stops", async () => {
  const fake = createFakeBackend(SEED);
  const aron = fake.personKey("Aron"); // in the address (#k=)
  const tess = fake.personKey("Tess"); // pasted with "Use a different link"
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" }); // a key kept earlier, no trip
  const p = phone({ fake, storage });
  const releaseAddress = p.net.hold("load");
  const first = p.store.boot({ candidate: aron });
  await until(() => p.net.sent.length === 1);
  assert.equal(p.store.state.linkChecking, true);
  storage.setItem("mat.key", tess);
  await p.store.boot();
  assert.deepEqual([p.store.state.status, p.store.state.me], ["ready", "Tess"]);
  releaseAddress(); // the address key's answer arrives now
  await first;
  await p.store.idle();
  const s = p.store.state;
  assert.equal(storage.getItem("mat.key"), tess, "the pasted key stays");
  assert.deepEqual([s.status, s.me, s.personal, s.linkKept, s.linkChecking, s.keyRefused], ["ready", "Tess", true, false, false, false]);
  assert.equal(JSON.parse(storage.getItem("mat.cache")).data.me, "Tess", "the saved trip is the pasted link's");
  assert.deepEqual(p.net.sent.filter((b) => b.action === "load").map((b) => b.key), [aron, tess], "the old boot sends no load of its own");
  assert.equal(p.net.sent.filter((b) => b.action !== "load").length, 0, "nor anything else");
  assert.equal(s.notice, null);
});

// Round 3 review, N1: a late refusal of an earlier boot's key does not say the sheet isn't answering.
test("a late refusal from an earlier boot's key leaves a kept link's 'no signal' as it was", async () => {
  const storage = memStorage({ "mat.me": "Mika" });
  const p = phone({ seed: SEED, storage });
  await p.store.boot();
  storage.setItem("mat.key", "not-the-key");
  const releaseRev = p.net.hold("rev");
  p.net.offline = true;
  await p.store.boot();
  assert.deepEqual([p.store.state.linkKept, p.store.state.linkFault], [true, "signal"]);
  p.net.offline = false;
  const checking = p.store.checkRev(); // its rev goes out under the wrong key and hangs
  await until(() => p.net.sent.some((b) => b.action === "rev"));
  storage.setItem("mat.key", KEY);
  p.net.offline = true;
  await p.store.boot(); // a new link, still no signal
  assert.deepEqual([p.store.state.linkKept, p.store.state.linkFault], [true, "signal"]);
  releaseRev(); // the old key's refusal arrives
  await checking;
  const s = p.store.state;
  assert.deepEqual([s.status, s.linkKept, s.linkFault, s.keyRefused], ["nokey", true, "signal", false]);
  assert.equal(storage.getItem("mat.key"), KEY);
});

test("me is null when mat.me is missing or not one of the people, and setMe stores it", async () => {
  const a = phone({ storage: memStorage({ "mat.key": KEY }) });
  await a.store.boot();
  assert.equal(a.store.state.me, null);
  a.store.setMe("Aron");
  assert.equal(a.store.state.me, "Aron");
  assert.equal(a.storage.getItem("mat.me"), "Aron");

  const b = phone({ storage: memStorage({ "mat.key": KEY, "mat.me": "Zed" }) });
  await b.store.boot();
  assert.equal(b.store.state.me, null);
});

test("corrupt JSON in mat.cache and mat.queue is treated as absent", async () => {
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika", "mat.cache": "{not json", "mat.queue": "[oops" });
  const p = phone({ seed: SEED, storage });
  await p.store.boot();
  assert.equal(p.store.state.status, "ready");
  assert.equal(p.store.state.expenses.length, 9);
  assert.equal(sent(p.fake, "addExpense"), 0);
  // valid JSON of the wrong shape is ignored too
  const q = phone({ seed: SEED, storage: memStorage({ "mat.key": KEY, "mat.cache": "42", "mat.queue": "{\"a\":1}" }) });
  await q.store.boot();
  assert.equal(q.store.state.expenses.length, 9);
});

test("storage that throws never breaks the store", async () => {
  const fake = createFakeBackend(SEED);
  const writesThrow = { getItem: (k) => ({ "mat.key": KEY, "mat.me": "Mika" }[k] ?? null), setItem: () => { throw new Error("QuotaExceededError"); } };
  const p = phone({ fake, storage: writesThrow });
  await p.store.boot();
  assert.equal(p.store.state.status, "ready");
  p.store.addExpense(draft());
  p.store.markSeen();
  p.store.setMe("Aron");
  await p.store.idle();
  assert.equal((await backend(fake)).expenses.length, 10);

  const allThrow = { getItem: () => { throw new Error("SecurityError"); }, setItem: () => { throw new Error("SecurityError"); } };
  const q = phone({ fake, storage: allThrow });
  await q.store.boot();
  assert.equal(q.store.state.status, "nokey");
});

test("a failed load keeps the cached loadedAt and goes offline; the next good call comes back online", async () => {
  const first = phone({ seed: SEED });
  await first.store.boot();
  const p = phone({ fake: first.fake, storage: first.storage });
  p.storage.setItem("mat.cache", JSON.stringify({ ...JSON.parse(p.storage.getItem("mat.cache")), loadedAt: 1234 }));
  p.net.offline = true;
  await p.store.boot();
  assert.equal(p.store.state.status, "ready");
  assert.equal(p.store.state.online, false);
  assert.equal(p.store.state.loadedAt, 1234);
  assert.equal(p.store.state.expenses.length, 9);
  p.net.offline = false;
  await p.store.checkRev();
  assert.equal(p.store.state.online, true);
});

test("a request that fails while the page is hidden does not mark the phone offline; back on screen it asks again and is online", async () => {
  let hidden = false;
  const p = phone({ seed: SEED, isHidden: () => hidden });
  await p.store.boot();
  assert.equal(p.store.state.online, true);
  hidden = true;
  p.store.pageHidden();
  p.net.failing.add("rev");
  await p.store.checkRev();
  assert.equal(p.store.state.online, true, "cut off in the background is not no signal");
  hidden = false;
  p.net.failing.delete("rev");
  const before = sent(p.fake, "rev");
  await p.store.checkRev(); // what the app does at once on visible
  assert.equal(sent(p.fake, "rev"), before + 1);
  assert.equal(p.store.state.online, true);
});

test("a request that was running when the page went hidden, and fails after it is back, is not no signal either", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  const release = p.net.hold("rev");
  p.net.failing.add("rev");
  const pending = p.store.checkRev();
  p.store.pageHidden(); // the page went to the background mid-request
  release();
  await pending;
  assert.equal(p.store.state.online, true);
});

test("a request that fails while the page is visible still marks the phone offline", async () => {
  const p = phone({ seed: SEED, isHidden: () => false });
  await p.store.boot();
  p.net.failing.add("rev");
  await p.store.checkRev();
  assert.equal(p.store.state.online, false);
  p.net.failing.delete("rev");
  await p.store.checkRev();
  assert.equal(p.store.state.online, true);
});

test("the first check after coming back is retried once before it counts: fails once then answers -> never offline", async () => {
  const p = phone({ seed: SEED, isHidden: () => false });
  await p.store.boot();
  p.store.pageHidden();
  p.store.pageShown();
  let failsLeft = 1;
  p.net.failing = { has: (a) => a === "rev" && failsLeft-- > 0 };
  const seen = [];
  p.store.subscribe(() => seen.push(p.store.state.online));
  await p.store.checkRev();
  assert.equal(p.store.state.online, true);
  assert.equal(seen.includes(false), false, "never marked offline");
  assert.ok(p.waits.includes(1500));
});

test("the first check after coming back fails twice -> No signal; later failures are not retried", async () => {
  const p = phone({ seed: SEED, isHidden: () => false });
  await p.store.boot();
  p.store.pageHidden();
  p.store.pageShown();
  p.net.failing.add("rev");
  await p.store.checkRev();
  // Both tries in the first seconds back: one more ask once they are over, which fails too.
  await until(() => p.store.state.online === false);
  assert.equal(p.store.state.online, false);
  assert.ok(p.waits.includes(RETURN_GRACE_MS), "the confirming ask waited out the first seconds back");
  p.waits.length = 0;
  await p.store.checkRev();
  assert.equal(p.waits.includes(1500), false, "only the first check after return retries");
});

// ---------- No signal only when sure (2026-12-06: "No signal" on good Wi-Fi) ----------

test("noAnswerMeans: off only when the phone says it has no network, or for the confirming ask", () => {
  assert.equal(noAnswerMeans({}), "ask");
  assert.equal(noAnswerMeans({ notSent: false, confirming: false }), "ask");
  assert.equal(noAnswerMeans({ notSent: true }), "off");
  assert.equal(noAnswerMeans({ confirming: true }), "off");
  assert.equal(noAnswerMeans({ notSent: true, confirming: true }), "off");
});

test("confirmDelay: what is left of the first 3 seconds back on screen, else 0", () => {
  assert.equal(RETURN_GRACE_MS, 3000);
  assert.equal(confirmDelay(1000, -Infinity), 0, "never shown again since the start: no wait");
  assert.equal(confirmDelay(1000, 1000), 3000);
  assert.equal(confirmDelay(2500, 1000), 1500);
  assert.equal(confirmDelay(4000, 1000), 0);
  assert.equal(confirmDelay(9000, 1000), 0);
  assert.equal(confirmDelay(500, 1000), 3000, "a clock that went back never waits longer than the grace");
});

// Fails the first `n` requests for `action` like a dropped connection.
const failFirst = (p, action, n = 1) => {
  let left = n;
  p.net.failing = { has: (a) => a === action && left-- > 0 };
};

test("one request with no answer while the trip sheet answers the confirming ask: never offline", async () => {
  const p = phone({ seed: SEED, isHidden: () => false });
  await p.store.boot();
  const seen = [];
  p.store.subscribe(() => seen.push(p.store.state.online));
  failFirst(p, "load");
  const revs = sent(p.fake, "rev");
  const ok = await p.store.refresh();
  assert.equal(ok, false, "the load itself did not go through");
  assert.equal(sent(p.fake, "rev"), revs + 1, "one confirming rev");
  assert.equal(p.store.state.online, true);
  assert.equal(seen.includes(false), false, "never drawn as no signal");
  assert.equal(p.waits.length, 0, "no waiting outside the first seconds back");
});

test("a write its sheet waits on, with no reply, says so at once; the confirming ask runs beside it", async () => {
  const p = phone({ seed: SEED, isHidden: () => false });
  await p.store.boot();
  const release = p.net.hold("rev");
  p.net.failing.add("addStop");
  let unsure = false;
  p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" }, { quiet: true, id: "stopWAIT0099", onUnsure: () => { unsure = true; } });
  await until(() => unsure);
  assert.equal(unsure, true, "the sheet hears it is unsure while the confirming ask is still out");
  assert.ok(sent(p.fake, "rev") >= 1, "the confirming ask is out");
  release();
  await p.store.idle();
  assert.equal(p.store.state.online, true);
});

test("a write with no reply waits for the confirming ask: the next write knows there is no signal and stays on the phone", async () => {
  const p = phone({ seed: SEED, isHidden: () => false });
  await p.store.boot();
  p.net.offline = true;
  p.store.addExpense(draft());
  await p.store.idle();
  assert.equal(p.store.state.online, false);
  const adds = () => p.net.sent.filter((b) => b.action === "addExpense").length;
  const before = adds();
  p.store.addExpense(draft({ title: "Lunch" }));
  await p.store.idle();
  assert.equal(adds(), before, "the second line is kept, not sent");
});

test("a reply slower than the time-out, the confirming ask answers: never offline", async () => {
  const p = phone({ seed: SEED, isHidden: () => false, timeoutMs: 20 });
  await p.store.boot();
  const release = p.net.hold("syncTodos");
  const r = await p.store.syncTodos({ quiet: true });
  release();
  assert.equal(r.ok, false);
  assert.equal(r.code, "network");
  assert.equal(p.store.state.online, true);
});

test("really no signal (the confirming ask fails too): offline before the caller goes on", async () => {
  const p = phone({ seed: SEED, isHidden: () => false });
  await p.store.boot();
  p.net.offline = true;
  const revs = p.net.sent.filter((b) => b.action === "rev").length;
  await p.store.refresh();
  assert.equal(p.store.state.online, false);
  assert.equal(p.net.sent.filter((b) => b.action === "rev").length, revs + 1, "asked once more, then said");
  // Once offline, a failure asks nothing more.
  await p.store.refresh();
  assert.equal(p.net.sent.filter((b) => b.action === "rev").length, revs + 1);
  p.net.offline = false;
  await p.store.checkRev();
  assert.equal(p.store.state.online, true);
});

test("the phone says it has no network (Airplane Mode): offline at once, with no confirming ask, back on screen too", async () => {
  const p = phone({ seed: SEED, isHidden: () => false });
  await p.store.boot();
  p.net.knownOffline = true;
  const before = p.net.sent.length;
  await p.store.refresh();
  assert.equal(p.store.state.online, false);
  assert.equal(p.net.sent.length, before, "nothing sent");
  p.net.knownOffline = false;
  await p.store.checkRev();
  assert.equal(p.store.state.online, true);
  // Back on screen: the first check's quiet try counts when the phone says so.
  p.store.pageHidden();
  p.store.pageShown();
  p.net.knownOffline = true;
  await p.store.checkRev();
  assert.equal(p.store.state.online, false);
  assert.equal(p.waits.includes(RETURN_GRACE_MS), false, "no waiting for the first seconds");
});

test("back on screen: the requests sent at once fail, the next answer comes: never offline", async () => {
  let t = NOW;
  const p = phone({ seed: SEED, isHidden: () => false, clock: () => t, onWait: async (ms) => { t += ms; } });
  await p.store.boot();
  p.store.pageHidden();
  t += 11 * 60000;
  p.store.pageShown();
  const seen = [];
  p.store.subscribe(() => seen.push(p.store.state.online));
  // What the app sends at once back on screen: the check, and another call
  // (the planner's payments on a real phone); both fail once, as a phone's
  // first requests do while its connection wakes.
  let todoFails = 1;
  let revFails = 1;
  p.net.failing = { has: (a) => (a === "syncTodos" && todoFails-- > 0) || (a === "rev" && revFails-- > 0) };
  const [r] = await Promise.all([p.store.syncTodos({ quiet: true }), p.store.checkRev()]);
  assert.equal(r.ok, false, "the other call did not go through");
  await until(() => p.waits.includes(RETURN_GRACE_MS));
  await new Promise((res) => setTimeout(res, 20));
  assert.equal(p.store.state.online, true);
  assert.equal(seen.includes(false), false, "never drawn as no signal");
});

test("back on screen, really no signal: offline once the first seconds are over", async () => {
  let t = NOW;
  const p = phone({ seed: SEED, isHidden: () => false, clock: () => t, onWait: async (ms) => { t += ms; } });
  await p.store.boot();
  p.store.pageHidden();
  t += 5 * 60000;
  p.store.pageShown();
  p.net.offline = true;
  await p.store.checkRev(); // quiet try, 1.5 s, second try: both fail
  await until(() => p.store.state.online === false);
  assert.equal(p.store.state.online, false);
  assert.deepEqual(p.waits.slice(-2), [1500, RETURN_GRACE_MS - 1500], "the confirming ask waited only the rest of the first 3 seconds");
});

test("the confirming ask is not sent when the page went hidden meanwhile", async () => {
  let hidden = false;
  let t = NOW;
  const p = phone({ seed: SEED, isHidden: () => hidden, clock: () => t, onWait: async (ms) => { t += ms; if (ms === RETURN_GRACE_MS) { hidden = true; p.store.pageHidden(); } } });
  await p.store.boot();
  p.store.pageHidden();
  p.store.pageShown();
  p.net.offline = true;
  const revs = p.net.sent.filter((b) => b.action === "rev").length;
  await p.store.refresh();
  await until(() => p.waits.includes(RETURN_GRACE_MS));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(p.net.sent.filter((b) => b.action === "rev").length, revs, "no confirming rev once hidden");
  assert.equal(p.store.state.online, true);
});

test("with no cache and no signal, boot keeps the key and waits (issue #85: nokey, linkKept)", async () => {
  const p = phone({ seed: SEED });
  p.net.offline = true;
  await p.store.boot();
  assert.deepEqual([p.store.state.status, p.store.state.linkKept, p.store.state.keyRefused], ["nokey", true, false]);
  assert.equal(p.store.state.online, false);
  assert.equal(p.storage.getItem("mat.key"), KEY);
});

// ---------- writes ----------

test("Optimistic add", async () => {
  const p = phone();
  await p.store.boot();
  const t = p.store.addExpense(draft());
  assert.equal(typeof t, "string");
  const id = idOf(p.store);
  const line = byId(p.store.state.expenses, id);
  assert.equal(line.pending, true);
  assert.equal(line.title, "Dinner");
  assert.equal(line.rate, p.store.state.rateToday);
  assert.equal(line.rate, 111);
  assert.deepEqual(p.store.state.lastChange, { token: t, action: "add", kind: "expense", item: p.store.state.lastChange.item, canUndo: true });
  await p.store.idle();
  const server = byId((await backend(p.fake)).expenses, id);
  assert.deepEqual(byId(p.store.state.expenses, id), server);
  assert.equal("pending" in byId(p.store.state.expenses, id), false);
  assert.equal(server.addedBy, "Mika");
});

test("an edit made while the add is in flight reaches the backend after it", async () => {
  const p = phone();
  await p.store.boot();
  p.store.addExpense(draft());
  const id = idOf(p.store);
  p.store.updateExpense(id, { amount: 15000 });
  assert.equal(byId(p.store.state.expenses, id).amount, 15000);
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, id).amount, 15000);
  assert.equal(byId(p.store.state.expenses, id).amount, 15000);
  const h = await backend(p.fake, "history", { ref: id });
  assert.deepEqual(h.entries.map((e) => e.action), ["edit", "add"]);
});

test("lastChange carries the item as changed, the old copy for an edit, and canUndo", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  const t = p.store.updateExpense("seedexp006", { title: "Dinner" });
  const lc = p.store.state.lastChange;
  assert.equal(lc.token, t);
  assert.equal(lc.action, "edit");
  assert.equal(lc.kind, "expense");
  assert.equal(lc.item.title, "Dinner");
  assert.equal(lc.before.title, "Shibuya dinner");
  assert.equal(lc.canUndo, true);
  await p.store.idle();
  for (const [fn, arg, action] of [["deleteExpense", "seedexp006", "delete"], ["restoreExpense", "seedexp006", "restore"]]) {
    p.store[fn](arg);
    assert.equal(p.store.state.lastChange.action, action);
    assert.equal(p.store.state.lastChange.canUndo, true);
    await p.store.idle();
  }
  const pt = p.store.addPayment({ from: "Aron", to: "Mika", cad: 25 });
  assert.equal(p.store.state.lastChange.action, "stamp");
  assert.equal(p.store.state.lastChange.kind, "payment");
  await p.store.idle();
  const pid = idOf(p.store);
  p.store.removePayment(pid);
  assert.equal(p.store.state.lastChange.action, "unstamp");
  await p.store.idle();
  p.store.restorePayment(pid);
  assert.equal(p.store.state.lastChange.action, "restamp");
  await p.store.idle();
  assert.equal(typeof pt, "string");
});

test("addPayment makes an id, a whole seed from 1 to 999999 and a rot from -13 to 7 with one decimal", async () => {
  const p = phone({ seed: OWES });
  await p.store.boot();
  for (let i = 0; i < 40; i++) {
    p.store.addPayment({ from: "Aron", to: "Mika", cad: 1 + i });
    const pay = p.store.state.lastChange.item;
    assert.match(pay.id, /^[A-Za-z0-9]{20}$/);
    assert.ok(Number.isInteger(pay.seed) && pay.seed >= 1 && pay.seed <= 999999, String(pay.seed));
    assert.ok(pay.rot >= -13 && pay.rot <= 7, String(pay.rot));
    assert.equal(Math.round(pay.rot * 10) / 10, pay.rot);
  }
  await p.store.idle();
  assert.equal((await backend(p.fake)).payments.length, 40);
});

test("Offline queue survives a reload", async () => {
  const one = phone();
  await one.store.boot();
  one.net.offline = true;
  one.store.addExpense(draft());
  const id = idOf(one.store);
  await one.store.idle();
  assert.equal(byId(one.store.state.expenses, id).pending, true);
  assert.equal(one.store.state.online, false);
  assert.deepEqual(queueOf(one.storage).map((q) => q.expense.id), [id]);

  // reload: a new store on the same storage, still without signal
  const two = phone({ fake: one.fake, storage: one.storage });
  two.net.offline = true;
  await two.store.boot();
  assert.equal(byId(two.store.state.expenses, id).pending, true);
  assert.equal(byId(two.store.state.expenses, id).title, "Dinner");

  two.net.offline = false;
  await Promise.all([two.store.flush(), two.store.flush()]);
  await two.store.flush();
  await two.store.idle();
  assert.equal(sent(one.fake, "addExpense"), 1);
  const server = await backend(one.fake);
  assert.equal(server.expenses.filter((e) => e.id === id).length, 1);
  assert.equal("pending" in byId(two.store.state.expenses, id), false);
  assert.deepEqual(queueOf(two.storage), []);

  // a third load of the page sends nothing more
  const three = phone({ fake: one.fake, storage: one.storage });
  await three.store.boot();
  await three.store.idle();
  assert.equal(sent(one.fake, "addExpense"), 1);
});

test("An unsent expense warns until its queue can be saved, even offline", async () => {
  const p = phone();
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();

  const save = p.storage.setItem;
  p.storage.setItem = (key, value) => {
    if (key === "mat.queue") throw new Error("QuotaExceededError");
    save(key, value);
  };
  p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal(p.store.state.queueStorageFailed, true);
  assert.equal(byId(p.store.state.expenses, id).pending, true);
  assert.deepEqual(queueOf(p.storage), []);

  p.storage.setItem = save;
  await p.store.checkRev();
  assert.equal(p.store.state.online, false);
  assert.equal(p.store.state.queueStorageFailed, false);
  assert.deepEqual(queueOf(p.storage).map((q) => q.expense.id), [id]);
});

test("The in-memory fallback warns even when it accepts a queue write", async () => {
  const p = phone({ durableStorage: false });
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();

  p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  assert.deepEqual(queueOf(p.storage).map((q) => q.expense.id), [id]);
  assert.equal(p.store.state.queueStorageFailed, true);

  assert.equal(p.store.discard(id), true);
  assert.equal(p.store.state.queueStorageFailed, false);
});

test("An expense can sync and clear the warning while queue storage still fails", async () => {
  const p = phone();
  await p.store.boot();
  p.net.offline = true;
  const save = p.storage.setItem;
  p.storage.setItem = (key, value) => {
    if (key === "mat.queue") throw new Error("QuotaExceededError");
    save(key, value);
  };

  p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal(p.store.state.queueStorageFailed, true);

  p.net.offline = false;
  await p.store.flush();
  await p.store.idle();
  assert.equal(p.store.state.queueStorageFailed, false);
  assert.equal((await backend(p.fake)).expenses.filter((e) => e.id === id).length, 1);
});

test("Undoing a queued line means it is never sent", async () => {
  const p = phone();
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev(); // the phone now knows it has no signal
  assert.equal(p.store.state.online, false);
  const t = p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, id).pending, true);
  assert.deepEqual(queueOf(p.storage).map((q) => [q.expense.id, q.sent]), [[id, false]]);
  await p.store.undo(t);
  assert.equal(byId(p.store.state.expenses, id), undefined);
  assert.deepEqual(queueOf(p.storage), []);
  p.net.offline = false;
  await p.store.flush();
  await p.store.checkRev();
  await p.store.idle();
  // a reload sends nothing either
  const again = phone({ fake: p.fake, storage: p.storage });
  await again.store.boot();
  await again.store.idle();
  assert.equal(p.net.sent.filter((b) => b.action === "addExpense").length + again.net.sent.filter((b) => b.action === "addExpense").length, 0);
  assert.equal(sent(p.fake, "addExpense"), 0);
  assert.equal(sent(p.fake, "undo"), 0);
  assert.deepEqual((await backend(p.fake)).expenses, []);
  assert.deepEqual((await backend(p.fake, "history")).entries, []);
});

test("a line undone after flush() has picked it is skipped and the lines after it still go", async () => {
  const p = phone();
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  p.store.addExpense(draft({ title: "First" }));
  const first = idOf(p.store);
  const t2 = p.store.addExpense(draft({ title: "Second" }));
  const second = idOf(p.store);
  p.store.addExpense(draft({ title: "Third" }));
  const third = idOf(p.store);
  await p.store.idle();
  p.net.offline = false;
  const flushing = p.store.flush(); // First is on its way; Second and Third are picked
  p.store.undo(t2);
  await flushing;
  await p.store.idle();
  const server = (await backend(p.fake)).expenses;
  assert.deepEqual(server.map((e) => e.id).sort(), [first, third].sort());
  assert.equal(p.fake.requests.filter((r) => r.action === "addExpense" && r.args.expense.id === second).length, 0);
  assert.equal(sent(p.fake, "undo"), 0);
  assert.deepEqual(queueOf(p.storage), []);
  assert.equal(byId(p.store.state.expenses, second), undefined);
  assert.equal("pending" in byId(p.store.state.expenses, third), false);
});

test("a queued line looks the same after a reload: its time and rate are kept", async () => {
  const one = phone();
  await one.store.boot();
  one.net.offline = true;
  one.store.addExpense(draft());
  const id = idOf(one.store);
  await one.store.idle();
  const shown = byId(one.store.state.expenses, id);
  assert.equal(shown.addedAt, new Date(NOW).toISOString());
  assert.equal(shown.rate, 111);
  // the next day the cached rate has moved on
  const cache = JSON.parse(one.storage.getItem("mat.cache"));
  cache.data.rateToday = 120;
  one.storage.setItem("mat.cache", JSON.stringify(cache));
  const two = phone({ fake: one.fake, storage: one.storage, nowMs: NOW + 86400000 });
  two.net.offline = true;
  await two.store.boot();
  assert.equal(two.store.state.rateToday, 120);
  const again = byId(two.store.state.expenses, id);
  assert.equal(again.addedAt, new Date(NOW).toISOString());
  assert.equal(again.rate, 111);
  assert.equal(again.addedBy, "Mika");
  assert.equal(again.pending, true);
});

test("the queue goes out on any contact: a later checkRev sends it exactly once", async () => {
  const one = phone();
  await one.store.boot();
  one.net.offline = true;
  one.store.addExpense(draft());
  const id = idOf(one.store);
  await one.store.idle();
  const two = phone({ fake: one.fake, storage: one.storage });
  two.net.offline = true;
  await two.store.boot();
  assert.equal(byId(two.store.state.expenses, id).pending, true);
  two.net.offline = false;
  await two.store.checkRev(); // rev unchanged, still proof of contact
  await two.store.idle();
  await two.store.checkRev();
  await two.store.refresh();
  await two.store.idle();
  assert.equal(sent(one.fake, "addExpense"), 1);
  assert.equal("pending" in byId(two.store.state.expenses, id), false);
  assert.deepEqual(queueOf(two.storage), []);
});

// ---------- two open tabs on one storage (#108) ----------

// Lines added in the backend, by id: how many rows and how many "add" Log entries.
async function addsOf(fake, ids) {
  const server = (await backend(fake)).expenses;
  const log = (await backend(fake, "history")).entries.filter((e) => e.kind === "expense" && e.action === "add");
  return ids.map((id) => [server.filter((e) => e.id === id).length, log.filter((e) => e.ref === id || (e.after && e.after.id === id)).length]);
}
const sentFor = (fake, id) => fake.requests.filter((r) => r.action === "addExpense" && r.args.expense.id === id).length;

test("two open tabs each queue a line with no signal: a reload has both and sends each once (#108)", async () => {
  const one = phone();
  await one.store.boot();
  const two = phone({ fake: one.fake, storage: one.storage });
  await two.store.boot();
  one.net.offline = true;
  two.net.offline = true;
  await one.store.checkRev();
  await two.store.checkRev();
  one.store.addExpense(draft({ title: "A" }));
  const a = idOf(one.store);
  two.store.addExpense(draft({ title: "B" }));
  const b = idOf(two.store);
  await one.store.idle();
  await two.store.idle();
  assert.deepEqual(queueOf(one.storage).map((q) => q.expense.id), [a, b]);

  // a fresh instance, still without signal, has both
  const three = phone({ fake: one.fake, storage: one.storage });
  three.net.offline = true;
  await three.store.boot();
  assert.equal(byId(three.store.state.expenses, a).pending, true);
  assert.equal(byId(three.store.state.expenses, b).pending, true);

  three.net.offline = false;
  await three.store.flush();
  await three.store.idle();
  assert.equal(sentFor(one.fake, a), 1);
  assert.equal(sentFor(one.fake, b), 1);
  assert.deepEqual(await addsOf(one.fake, [a, b]), [[1, 1], [1, 1]]);
  assert.deepEqual(queueOf(one.storage), []);

  // and the next reload sends nothing more
  const four = phone({ fake: one.fake, storage: one.storage });
  await four.store.boot();
  await four.store.idle();
  assert.equal(sent(one.fake, "addExpense"), 2);
});

test("one tab's line is acknowledged while another tab queues a new one: the new one is kept (#108)", async () => {
  const one = phone();
  await one.store.boot();
  const two = phone({ fake: one.fake, storage: one.storage });
  await two.store.boot();
  two.net.offline = true;
  await two.store.checkRev();

  const release = one.net.hold("addExpense");
  one.store.addExpense(draft({ title: "A" }));
  const a = idOf(one.store);
  await until(() => one.net.sent.some((r) => r.action === "addExpense"));
  // while A's reply is on its way, the other tab rings up B with no signal
  two.store.addExpense(draft({ title: "B" }));
  const b = idOf(two.store);
  await two.store.idle();
  assert.deepEqual(queueOf(one.storage).map((q) => q.expense.id), [a, b]);
  release();
  await one.store.idle();
  // A is acknowledged and gone from the saved queue; B is still there
  assert.deepEqual(queueOf(one.storage).map((q) => q.expense.id), [b]);
  assert.equal("pending" in byId(one.store.state.expenses, a), false);

  // a reload without signal still has B waiting (and A as a saved line)
  const three = phone({ fake: one.fake, storage: one.storage });
  three.net.offline = true;
  await three.store.boot();
  assert.equal(byId(three.store.state.expenses, b).pending, true);
  assert.equal(three.store.outbox().waiting, 1);
  three.net.offline = false;
  await three.store.flush();
  await three.store.idle();
  assert.equal(sentFor(one.fake, a), 1);
  assert.equal(sentFor(one.fake, b), 1);
  assert.deepEqual(await addsOf(one.fake, [a, b]), [[1, 1], [1, 1]]);
  assert.deepEqual(queueOf(one.storage), []);
});

test("a tab that removes its own line never takes another tab's line with it (#108)", async () => {
  const one = phone();
  await one.store.boot();
  const two = phone({ fake: one.fake, storage: one.storage });
  await two.store.boot();
  one.net.offline = true;
  two.net.offline = true;
  await one.store.checkRev();
  await two.store.checkRev();
  const t = one.store.addExpense(draft({ title: "A" }));
  const a = idOf(one.store);
  two.store.addExpense(draft({ title: "B" }));
  const b = idOf(two.store);
  await one.store.idle();
  await two.store.idle();
  // Undo in the first tab: A provably never left, so it is forgotten; B stays.
  await one.store.undo(t);
  assert.deepEqual(queueOf(one.storage).map((q) => q.expense.id), [b]);
  // The second tab writes again (a retry, say): A does not come back.
  two.store.addExpense(draft({ title: "C" }));
  const c = idOf(two.store);
  await two.store.idle();
  assert.deepEqual(queueOf(one.storage).map((q) => q.expense.id), [b, c]);
});

test("two tabs flushing at once: every line lands once, even one both tabs restored from the saved queue (#108)", async () => {
  const zero = phone();
  await zero.store.boot();
  zero.net.offline = true;
  zero.store.addExpense(draft({ title: "X" }));
  const x = idOf(zero.store);
  await zero.store.idle();

  // two tabs open on that storage, both still without signal: both restore X
  const one = phone({ fake: zero.fake, storage: zero.storage });
  const two = phone({ fake: zero.fake, storage: zero.storage });
  one.net.offline = true;
  two.net.offline = true;
  await one.store.boot();
  await two.store.boot();
  one.store.addExpense(draft({ title: "A" }));
  const a = idOf(one.store);
  two.store.addExpense(draft({ title: "B" }));
  const b = idOf(two.store);
  await one.store.idle();
  await two.store.idle();
  assert.deepEqual(queueOf(zero.storage).map((q) => q.expense.id).sort(), [x, a, b].sort());

  one.net.offline = false;
  two.net.offline = false;
  await Promise.all([one.store.flush(), two.store.flush()]);
  await Promise.all([one.store.idle(), two.store.idle()]);
  // A and B are sent by their own tab only; X may go from both, and the
  // backend (same id, under its lock) keeps the first one.
  assert.equal(sentFor(zero.fake, a), 1);
  assert.equal(sentFor(zero.fake, b), 1);
  assert.ok(sentFor(zero.fake, x) <= 2);
  assert.deepEqual(await addsOf(zero.fake, [x, a, b]), [[1, 1], [1, 1], [1, 1]]);
  assert.deepEqual(queueOf(zero.storage), []);
  for (const p of [one, two]) for (const id of [x, a, b]) assert.equal("pending" in (byId(p.store.state.expenses, id) || {}), false);

  const after = sent(zero.fake, "addExpense");
  const three = phone({ fake: zero.fake, storage: zero.storage });
  await three.store.boot();
  await three.store.idle();
  assert.equal(sent(zero.fake, "addExpense"), after);
});

test("a tab whose line another tab wrote over from a stale read puts it back when told the queue changed (#108)", async () => {
  const one = phone();
  await one.store.boot();
  // The second tab reads mat.queue as it was before the first tab's last write
  // (another process's view of localStorage can lag a moment).
  let stale = null;
  const shared = one.storage;
  const lagging = { ...shared, getItem: (k) => (k === "mat.queue" && stale !== null ? stale : shared.getItem(k)), setItem: (k, v) => shared.setItem(k, v) };
  Object.defineProperty(lagging, "length", { get: () => shared.length });
  const two = phone({ fake: one.fake, storage: lagging });
  await two.store.boot();
  one.net.offline = true;
  two.net.offline = true;
  await one.store.checkRev();
  await two.store.checkRev();
  stale = shared.getItem("mat.queue") || "[]";
  one.store.addExpense(draft({ title: "A" }));
  const a = idOf(one.store);
  two.store.addExpense(draft({ title: "B" }));
  const b = idOf(two.store);
  await one.store.idle();
  await two.store.idle();
  stale = null;
  assert.deepEqual(queueOf(shared).map((q) => q.expense.id), [b]); // A was written over
  // the storage event in the first tab: A goes back, B stays
  one.store.queueChanged();
  assert.deepEqual(queueOf(shared).map((q) => q.expense.id), [b, a]);
  // the second tab, told in turn, finds its own line there and writes nothing
  let writes = 0;
  const set = shared.setItem;
  shared.setItem = (k, v) => { if (k === "mat.queue") writes++; set(k, v); };
  two.store.queueChanged();
  one.store.queueChanged();
  assert.equal(writes, 0);
  shared.setItem = set;
});

test("two tabs holding the same saved line in different states never answer each other's queue events (#108)", async () => {
  const zero = phone();
  await zero.store.boot();
  zero.net.offline = true;
  await zero.store.checkRev();
  zero.store.addExpense(draft({ title: "X" }));
  await zero.store.idle();
  const one = phone({ fake: zero.fake, storage: zero.storage });
  const two = phone({ fake: zero.fake, storage: zero.storage });
  one.net.offline = true;
  two.net.offline = true;
  await one.store.boot();
  await two.store.boot();
  // another tab's copy of X differs (sent, say): present all the same
  const q = queueOf(zero.storage);
  q[0].sent = !q[0].sent;
  zero.storage.setItem("mat.queue", JSON.stringify(q));
  let writes = 0;
  const set = zero.storage.setItem;
  zero.storage.setItem = (k, v) => { if (k === "mat.queue") writes++; set(k, v); };
  for (let i = 0; i < 3; i++) {
    one.store.queueChanged();
    two.store.queueChanged();
  }
  assert.equal(writes, 0);
  zero.storage.setItem = set;
});

test("Forget in one tab: the other tab's queue event puts nothing back (#108)", async () => {
  const one = phone();
  await one.store.boot();
  const two = phone({ fake: one.fake, storage: one.storage });
  await two.store.boot();
  two.net.offline = true;
  await two.store.checkRev();
  two.store.addExpense(draft());
  await two.store.idle();
  assert.equal(queueOf(one.storage).length, 1);
  one.store.forgot();
  assert.equal(one.storage.getItem("mat.queue"), null);
  two.store.queueChanged();
  assert.equal(one.storage.getItem("mat.queue"), null);
});

// Two tabs as a browser holds localStorage: each tab has its own copy, and
// each change one tab makes reaches the other later, one key at a time, with
// its storage event ({ key, newValue }). mat.queue comes first in key order
// (clearTrip removes keys in that order; the browser's order is not ours).
function twoCopies() {
  const init = { "mat.queue": "[]", "mat.key": KEY, "mat.me": "Mika" };
  const copies = { a: memStorage(init), b: memStorage(init) };
  const pending = { a: [], b: [] };
  for (const [name, other] of [["a", "b"], ["b", "a"]]) {
    const c = copies[name];
    const set = c.setItem;
    const remove = c.removeItem;
    c.setItem = (k, v) => { set(k, v); pending[other].push({ key: k, newValue: String(v) }); };
    c.removeItem = (k) => { remove(k); pending[other].push({ key: k, newValue: null }); };
  }
  // Hands `to` the other tab's changes, in order, each followed by its event.
  const deliver = (to, store) => {
    while (pending[to].length) {
      const ev = pending[to].shift();
      if (ev.newValue === null) copies[to].map.delete(ev.key);
      else copies[to].map.set(ev.key, ev.newValue);
      if (store) store.storageEvent(ev);
    }
  };
  return { ...copies, deliver };
}

async function twoTabsEachWithALine() {
  const c = twoCopies();
  const one = phone({ storage: c.a });
  await one.store.boot();
  c.deliver("b", null);
  const two = phone({ fake: one.fake, storage: c.b });
  await two.store.boot();
  c.deliver("a", one.store);
  one.net.offline = true;
  two.net.offline = true;
  await one.store.checkRev();
  await two.store.checkRev();
  one.store.addExpense(draft({ title: "A" }));
  const a = idOf(one.store);
  await one.store.idle();
  c.deliver("b", two.store);
  two.store.addExpense(draft({ title: "B" }));
  const b = idOf(two.store);
  await two.store.idle();
  c.deliver("a", one.store);
  assert.deepEqual(queueOf(c.a).map((q) => q.expense.id), [a, b]);
  assert.deepEqual(queueOf(c.b).map((q) => q.expense.id), [a, b]);
  assert.equal([...c.a.map.keys()][0], "mat.queue");
  return { c, one, two, a, b };
}

test("a refused key in one tab, cleared key by key with mat.queue first: the other tab writes nothing back and no line is lost (#108 review I1)", async () => {
  const { c, one, two, a, b } = await twoTabsEachWithALine();
  one.net.offline = false;
  one.net.override = () => ({ ok: false, error: "bad_key", message: "That link no longer works." });
  firstRefusedAgo(c.a);
  await one.store.checkRev();
  await one.store.idle();
  assert.deepEqual(one.store.state.cleared, { kept: 2 });
  assert.deepEqual(queueOf(c.a).map((q) => q.expense.id), [a, b]);
  // the second tab hears each removal, then the kept lines, one at a time
  c.deliver("b", two.store);
  await two.store.idle();
  c.deliver("a", one.store);
  for (const copy of [c.a, c.b]) {
    assert.deepEqual(queueOf(copy).map((q) => q.expense.id), [a, b]);
    assert.equal(copy.getItem("mat.key"), null);
    assert.equal(copy.getItem("mat.cache"), null);
  }
});

test("Forget in one tab, cleared key by key with mat.queue first: the other tab writes no line back (#108 review I1)", async () => {
  const { c, one, two } = await twoTabsEachWithALine();
  one.store.forgot();
  assert.equal(c.a.getItem("mat.queue"), null);
  c.deliver("b", two.store);
  await two.store.idle();
  c.deliver("a", one.store);
  for (const copy of [c.a, c.b]) assert.deepEqual([...copy.map.keys()].filter((k) => k.startsWith("mat.")), []);
});

test("an unreadable or foreign-shaped saved queue entry from another tab is never sent, and is left out once this tab writes (#108)", async () => {
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const one = phone({ storage });
  await one.store.boot();
  one.net.offline = true;
  await one.store.checkRev();
  storage.setItem("mat.queue", JSON.stringify([{ stop: { id: "s1" } }, 5, null]));
  one.store.addExpense(draft());
  const id = idOf(one.store);
  await one.store.idle();
  assert.deepEqual(queueOf(storage).map((q) => q.expense.id), [id]);
});

test("an undone add whose reply was lost is finished on the next contact: add then undo", async () => {
  const p = phone();
  await p.store.boot();
  p.net.lose.add("addExpense"); // reaches the backend, the reply never comes back
  const t = p.store.addExpense(draft());
  const id = idOf(p.store);
  p.store.undo(t);
  await p.store.idle();
  assert.equal(p.store.state.expenses.find((e) => e.id === id && !e.deleted), undefined);
  assert.equal(byId((await backend(p.fake)).expenses, id).deleted, false); // live on the backend for now
  assert.deepEqual(queueOf(p.storage).map((q) => [q.undo, q.args.expense.id]), [[true, id]]);
  // One lost reply while the trip sheet answers the confirming ask is not no signal (2026-12-06).
  assert.equal(p.store.state.online, true);
  p.net.lose.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, id).deleted, true);
  assert.deepEqual((await backend(p.fake, "history")).entries.map((e) => e.action), ["undo", "add"]);
  assert.deepEqual(byId(p.store.state.expenses, id), byId((await backend(p.fake)).expenses, id));
  assert.deepEqual(queueOf(p.storage), []);
  assert.equal(p.store.state.notice, null);
  await p.store.refresh();
  assert.equal(byId(p.store.state.expenses, id).deleted, true);
});

test("an undone add whose request never arrived ends the same way: add then undo", async () => {
  const p = phone();
  await p.store.boot();
  p.net.failing.add("addExpense");
  const t = p.store.addExpense(draft());
  const id = idOf(p.store);
  p.store.undo(t);
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, id), undefined);
  assert.equal(queueOf(p.storage)[0].undo, true);
  p.net.failing.clear();
  await p.store.flush();
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, id).deleted, true);
  assert.deepEqual((await backend(p.fake, "history")).entries.map((e) => e.action), ["undo", "add"]);
  assert.deepEqual(queueOf(p.storage), []);
});

test("an undo whose own reply was lost is finished without a second undo", async () => {
  const p = phone();
  await p.store.boot();
  const t = p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  p.net.lose.add("undo");
  p.store.undo(t);
  await p.store.idle();
  assert.equal(p.store.state.expenses.find((e) => e.id === id && !e.deleted), undefined);
  assert.equal(queueOf(p.storage)[0].undo, true);
  p.net.lose.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, id).deleted, true);
  assert.deepEqual((await backend(p.fake, "history")).entries.map((e) => e.action), ["undo", "add"]);
  assert.equal(byId(p.store.state.expenses, id).deleted, true);
  assert.equal(p.store.state.notice, null);
  assert.deepEqual(queueOf(p.storage), []);
});

test("a reload between an undo and its add's reply still ends with the line undone", async () => {
  const one = phone();
  await one.store.boot();
  one.net.hold("addExpense"); // the backend has it, the reply never arrives before the reload
  const t = one.store.addExpense(draft());
  const id = idOf(one.store);
  one.store.undo(t);
  assert.deepEqual(queueOf(one.storage).map((q) => [q.undo, q.args.expense.id]), [[true, id]]);

  const two = phone({ fake: one.fake, storage: one.storage });
  await two.store.boot();
  await two.store.idle();
  assert.equal(byId((await backend(two.fake)).expenses, id).deleted, true);
  assert.deepEqual((await backend(two.fake, "history")).entries.map((e) => e.action), ["undo", "add"]);
  assert.equal(byId(two.store.state.expenses, id).deleted, true);
  assert.equal("pending" in byId(two.store.state.expenses, id), false);
  assert.deepEqual(queueOf(two.storage), []);
});

test("a reload while an undone add waits offline finishes it on the next contact", async () => {
  const one = phone();
  await one.store.boot();
  one.net.lose.add("addExpense");
  const t = one.store.addExpense(draft());
  const id = idOf(one.store);
  one.store.undo(t);
  await one.store.idle();
  const two = phone({ fake: one.fake, storage: one.storage });
  two.net.offline = true;
  await two.store.boot();
  assert.equal(two.store.state.expenses.find((e) => e.id === id && !e.deleted), undefined);
  two.net.offline = false;
  await two.store.checkRev();
  await two.store.idle();
  assert.equal(byId((await backend(two.fake)).expenses, id).deleted, true);
  assert.deepEqual((await backend(two.fake, "history")).entries.map((e) => e.action), ["undo", "add"]);
  assert.deepEqual(queueOf(two.storage), []);
});

test("an undone add whose reply came back garbled is finished on the next contact: add then undo", async () => {
  const p = phone();
  await p.store.boot();
  p.net.garble.add("addExpense"); // the backend saved it, the reply is an error page
  const t = p.store.addExpense(draft());
  const id = idOf(p.store);
  p.store.undo(t);
  await p.store.idle();
  assert.equal(p.store.state.expenses.find((e) => e.id === id && !e.deleted), undefined);
  assert.deepEqual(queueOf(p.storage).map((q) => [q.undo, q.args.expense.id]), [[true, id]]);
  assert.equal(p.store.state.settlementProvisional, true, "the add and undo are still being reconciled");
  p.net.garble.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, id).deleted, true);
  assert.deepEqual((await backend(p.fake, "history")).entries.map((e) => e.action), ["undo", "add"]);
  await p.store.refresh();
  assert.equal(byId(p.store.state.expenses, id).deleted, true);
  assert.equal(p.store.state.notice, null);
  assert.deepEqual(queueOf(p.storage), []);
  assert.equal(p.store.state.settlementProvisional, false);
});

test("an add whose reply came back garbled stays queued and is resent once, not marked failed", async () => {
  const p = phone();
  await p.store.boot();
  p.net.garble.add("addExpense");
  p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  const line = byId(p.store.state.expenses, id);
  assert.equal(line.pending, true);
  assert.equal("failed" in line, false);
  assert.deepEqual(queueOf(p.storage).map((q) => [q.expense.id, q.failed, q.sent]), [[id, false, true]]);
  p.net.garble.clear();
  await p.store.checkRev();
  await p.store.idle();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(sent(p.fake, "addExpense"), 2); // the garbled one and one resend
  const server = (await backend(p.fake)).expenses;
  assert.equal(server.filter((e) => e.id === id).length, 1);
  assert.deepEqual((await backend(p.fake, "history")).entries.map((e) => e.action), ["add"]);
  assert.deepEqual(byId(p.store.state.expenses, id), byId(server, id));
  assert.deepEqual(queueOf(p.storage), []);
});

test("an undo whose reply came back garbled is finished without a second undo", async () => {
  const p = phone();
  await p.store.boot();
  const t = p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  p.net.garble.add("undo");
  p.store.undo(t);
  await p.store.idle();
  assert.equal(p.store.state.expenses.find((e) => e.id === id && !e.deleted), undefined);
  assert.equal(p.store.state.settlementProvisional, true);
  p.net.garble.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, id).deleted, true);
  assert.deepEqual((await backend(p.fake, "history")).entries.map((e) => e.action), ["undo", "add"]);
  assert.equal(p.store.state.notice, null);
  assert.deepEqual(queueOf(p.storage), []);
  assert.equal(p.store.state.settlementProvisional, false);
});

test("an undone add that the backend refuses is dropped with nothing more sent", async () => {
  const p = phone();
  await p.store.boot();
  p.net.override = (body) => (body.action === "addExpense" ? { ok: false, error: "bad_input", message: "Pick a day." } : null);
  const t = p.store.addExpense(draft());
  const id = idOf(p.store);
  p.store.undo(t);
  await p.store.idle();
  p.net.override = null;
  await p.store.checkRev();
  await p.store.flush();
  await p.store.idle();
  assert.equal(p.net.sent.filter((b) => b.action === "addExpense").length, 1);
  assert.equal(p.net.sent.filter((b) => b.action === "undo").length, 0);
  assert.equal(byId(p.store.state.expenses, id), undefined);
  assert.deepEqual(queueOf(p.storage), []);
});

test("an undone stamp whose reply was lost is finished the same way", async () => {
  const p = phone({ seed: OWES });
  await p.store.boot();
  p.net.lose.add("addPayment");
  const t = p.store.addPayment({ from: "Aron", to: "Mika", cad: 25 });
  const id = idOf(p.store);
  p.store.undo(t);
  await p.store.idle();
  p.net.lose.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).payments, id).removed, true);
  assert.deepEqual((await backend(p.fake, "history")).entries.map((e) => e.action), ["undo", "stamp", "add"], "after the seeded line");
});

test("Undo right after a write", async () => {
  const p = phone();
  await p.store.boot();
  const t = p.store.addExpense(draft());
  const id = idOf(p.store);
  assert.deepEqual(queueOf(p.storage).map((q) => q.expense.id), [id]); // kept until the backend has it
  p.store.undo(t);
  // its request is out, so the undo is kept until the backend confirms it
  assert.deepEqual(queueOf(p.storage).map((q) => [q.undo, q.args.expense.id]), [[true, id]]);
  assert.equal(p.store.state.expenses.find((e) => e.id === id && !e.deleted), undefined);
  assert.equal(p.store.state.lastChange.action, "undo");
  assert.equal(p.store.state.lastChange.canUndo, false);
  await p.store.idle();
  const server = byId((await backend(p.fake)).expenses, id);
  assert.equal(server.deleted, true);
  const h = await backend(p.fake, "history");
  assert.deepEqual(h.entries.map((e) => e.action), ["undo", "add"]);
  assert.deepEqual(byId(p.store.state.expenses, id), server);
  assert.deepEqual(queueOf(p.storage), []);
});

test("Undo of an edit and of a delete", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  const t1 = p.store.updateExpense("seedexp004", { amount: 4500 });
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, "seedexp004").amount, 4500);
  p.store.undo(t1);
  assert.equal(byId(p.store.state.expenses, "seedexp004").amount, 4200);
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, "seedexp004").amount, 4200);
  assert.equal(byId(p.store.state.expenses, "seedexp004").amount, 4200);

  const t2 = p.store.deleteExpense("seedexp006");
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, true);
  p.store.undo(t2);
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, false);
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, "seedexp006").deleted, false);
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, false);
});

test("Undo of a stamp", async () => {
  const p = phone({ seed: OWES });
  await p.store.boot();
  const t = p.store.addPayment({ from: "Aron", to: "Mika", cad: 25 });
  const id = idOf(p.store);
  await p.store.idle();
  p.store.undo(t);
  assert.equal(byId(p.store.state.payments, id).removed, true);
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).payments, id).removed, true);
  assert.equal(byId(p.store.state.payments, id).removed, true);
});

test("undo of an unknown or already undone token does nothing", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  const t = p.store.deleteExpense("seedexp006");
  await p.store.idle();
  await p.store.undo("no-such-token");
  await p.store.undo(t);
  await p.store.undo(t);
  await p.store.idle();
  assert.equal(sent(p.fake, "undo"), 1);
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, false);
});

test("A failed undo puts things back", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  const t = p.store.updateExpense("seedexp004", { amount: 4500 });
  await p.store.idle();
  p.net.failing.add("undo");
  p.store.undo(t);
  assert.equal(byId(p.store.state.expenses, "seedexp004").amount, 4200);
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, "seedexp004").amount, 4500);
  // A failed fetch may have left the phone: no reply, so the fate is unknown.
  assert.equal(p.store.state.notice, UNCONFIRMED);
  // Only the undo failed; the confirming ask answered: not no signal (2026-12-06).
  assert.equal(p.store.state.online, true);
  assert.equal(byId((await backend(p.fake)).expenses, "seedexp004").amount, 4500);
});

test("an undo from the bar whose reply is lost says it is checking, and the next contact shows it undone", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  const t = p.store.updateExpense("seedexp004", { amount: 4500 });
  await p.store.idle();
  p.net.lose.add("undo");
  p.store.undo(t);
  await p.store.idle();
  assert.equal(p.store.state.notice, "Couldn’t confirm that. Checking…");
  p.net.lose.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, "seedexp004").amount, 4200, "the undo landed");
  assert.equal(byId(p.store.state.expenses, "seedexp004").amount, 4200, "the screen shows what the backend holds");
});

test("Stale undo from history", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.store.updateExpense("seedexp004", { amount: 4500 });
  p.store.updateExpense("seedexp004", { amount: 4600 });
  await p.store.idle();
  await p.store.loadHistory();
  const edits = p.store.state.history.entries.filter((e) => e.ref === "seedexp004" && e.action === "edit");
  assert.equal(edits.length, 2);
  const older = edits[edits.length - 1];
  const before = JSON.parse(JSON.stringify(p.store.state.expenses));
  await p.store.undoEntry(older.id);
  assert.equal(p.store.state.notice, STALE);
  assert.deepEqual(p.store.state.expenses, before);
  assert.equal(byId((await backend(p.fake)).expenses, "seedexp004").amount, 4600);
});

test("a stale undo bar shows the notice and then what the backend has", async () => {
  const a = phone({ seed: SEED });
  const b = phone({ seed: SEED, fake: a.fake, storage: memStorage({ "mat.key": KEY, "mat.me": "Aron" }) });
  await a.store.boot();
  await b.store.boot();
  await a.store.loadHistory();
  const t = a.store.updateExpense("seedexp004", { amount: 4500 });
  await a.store.idle();
  await b.store.refresh();
  b.store.updateExpense("seedexp004", { amount: 4600 });
  await b.store.idle();
  await a.store.undo(t);
  await a.store.idle();
  assert.equal(a.store.state.notice, STALE);
  const server = await backend(a.fake);
  assert.deepEqual(a.store.state.expenses, server.expenses);
  assert.equal(byId(a.store.state.expenses, "seedexp004").amount, 4600);
  const top = a.store.state.history.entries[0];
  assert.equal(top.ref, "seedexp004");
  assert.equal(top.who, "Aron");
  assert.equal(top.action, "edit");
});

test("a stale undo from history shows the notice, then the backend's data and a fresh tape", async () => {
  const a = phone({ seed: SEED });
  const b = phone({ seed: SEED, fake: a.fake, storage: memStorage({ "mat.key": KEY, "mat.me": "Aron" }) });
  await a.store.boot();
  await b.store.boot();
  a.store.updateExpense("seedexp004", { amount: 4500 });
  await a.store.idle();
  await a.store.loadHistory();
  const mine = a.store.state.history.entries[0];
  assert.equal(mine.canUndo, true);
  await b.store.refresh();
  b.store.updateExpense("seedexp004", { amount: 4600 });
  await b.store.idle();
  const ok = await a.store.undoEntry(mine.id);
  assert.equal(ok, false);
  assert.equal(a.store.state.notice, STALE);
  assert.deepEqual(a.store.state.expenses, (await backend(a.fake)).expenses);
  assert.equal(a.store.state.history.entries[0].who, "Aron");
  assert.equal(a.store.state.history.entries.find((e) => e.id === mine.id).canUndo, false);
});

test("undoEntry undoes a history entry and updates the tape", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  await p.store.loadHistory();
  const del = p.store.state.history.entries.find((e) => e.ref === "seedexp005" && e.action === "delete");
  assert.equal(del.canUndo, true);
  await p.store.undoEntry(del.id);
  assert.equal(byId(p.store.state.expenses, "seedexp005").deleted, false);
  assert.equal(p.store.state.lastChange.action, "undo");
  assert.equal(p.store.state.lastChange.canUndo, false);
  const top = p.store.state.history.entries[0];
  assert.equal(top.action, "undo");
  assert.equal(top.undoes, del.id);
  assert.equal(top.canUndo, true);
  const was = p.store.state.history.entries.find((e) => e.id === del.id);
  assert.equal(was.undoneBy, top.id);
  assert.equal(was.canUndo, false);
});

test("after an undo from History the tape is loaded again from the first page", async () => {
  const a = phone({ seed: SEED });
  const b = phone({ seed: SEED, fake: a.fake, storage: memStorage({ "mat.key": KEY, "mat.me": "Aron" }) });
  await a.store.boot();
  await b.store.boot();
  await a.store.loadHistory();
  const del = a.store.state.history.entries.find((e) => e.ref === "seedexp005" && e.action === "delete");
  b.store.updateExpense("seedexp004", { amount: 4500 }); // another phone, after the tape was loaded
  await b.store.idle();
  const before = sent(a.fake, "history");
  await a.store.undoEntry(del.id);
  assert.equal(sent(a.fake, "history"), before + 1);
  const top = a.store.state.history.entries.slice(0, 2).map((e) => e.action + ":" + e.ref);
  assert.deepEqual(top, ["undo:seedexp005", "edit:seedexp004"]);
  assert.equal(a.store.state.history.entries.find((e) => e.id === del.id).undoneBy, a.store.state.history.entries.find((e) => e.action === "undo").id);
});

test("two overlapping first-page loads: the older request answering last never replaces the newer", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  const releaseA = p.net.hold("history");
  const a = p.store.loadHistory(); // reaches the backend now: sees ten entries
  await until(() => sent(p.fake, "history") === 1);
  await backend(p.fake, "updateExpense", { id: "seedexp004", patch: { amount: 4500 } });
  const releaseB = p.net.hold("history");
  const b = p.store.loadHistory(); // sees eleven
  await until(() => sent(p.fake, "history") === 2);
  releaseB();
  assert.equal((await b).entries.length, 11, "each load resolves with what it fetched");
  assert.equal(p.store.state.history.entries.length, 11);
  releaseA();
  const gotA = await a;
  assert.equal(gotA.entries.length, 10, "the older load still resolves with its own answer");
  assert.equal(gotA.error, null);
  assert.equal(p.store.state.history.entries.length, 11, "the older answer is dropped");
  assert.equal(p.store.state.history.entries[0].action, "edit");
  assert.equal(p.store.state.history.loading, false);
});

test("an older-page append is ignored when a first-page load started after it", async () => {
  const expenses = [];
  for (let i = 0; i < 205; i++) expenses.push({ id: "bulk" + String(i).padStart(6, "0"), day: "pre", title: "Line " + i, amount: 100, currency: "JPY", paidBy: "Mika", split: ALL.slice(), addedAt: new Date(Date.UTC(2037, 10, 1) + i * 1000).toISOString() });
  const p = phone({ seed: { expenses, payments: [] } });
  await p.store.boot();
  await p.store.loadHistory();
  assert.equal(p.store.state.history.entries.length, 200);
  const release = p.net.hold("history");
  const older = p.store.loadHistory({ older: true });
  await until(() => sent(p.fake, "history") === 2);
  await p.store.loadHistory(); // first page again, started after
  assert.equal(p.store.state.history.entries.length, 200);
  release();
  await older;
  assert.equal(p.store.state.history.entries.length, 200, "the append is not added to the new first page");
  assert.equal(p.store.state.history.more, true);
});

test("a failed History load says why: no connection, or any other trouble", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.failing.add("history");
  assert.deepEqual(await p.store.loadHistory(), { entries: [], more: false, error: "network" });
  assert.equal(p.store.state.history.error, "network");
  p.net.failing.clear();
  p.net.override = (body) => (body.action === "history" ? { ok: false, error: "server", message: "Boom" } : null);
  await p.store.loadHistory();
  assert.equal(p.store.state.history.error, "server");
  p.net.override = null;
  await p.store.loadHistory();
  assert.equal(p.store.state.history.error, null);
  assert.equal(p.store.state.history.entries.length, 10);
});

test("Busy is retried", async () => {
  const p = phone();
  await p.store.boot();
  let busy = 1;
  p.net.override = (body) => (body.action === "addExpense" && busy-- > 0 ? { ok: false, error: "busy", message: "Someone else is saving right now." } : null);
  p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal((await backend(p.fake)).expenses.length, 1);
  const line = byId(p.store.state.expenses, id);
  assert.equal("failed" in line, false);
  assert.equal("pending" in line, false);
  assert.deepEqual(p.waits, [400]);
});

test("busy that never clears is tried four times and the line is marked failed", async () => {
  const p = phone();
  await p.store.boot();
  p.net.override = (body) => (body.action === "addExpense" ? { ok: false, error: "busy", message: "Someone else is saving right now." } : null);
  p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal(p.net.sent.filter((b) => b.action === "addExpense").length, 4);
  assert.deepEqual(p.waits, [400, 400, 400]);
  assert.equal(byId(p.store.state.expenses, id).failed, true);
});

test("A refused write is marked, not dropped", async () => {
  const p = phone();
  await p.store.boot();
  p.net.override = (body) => (body.action === "addExpense" ? { ok: false, error: "bad_input", message: "Pick a day." } : null);
  p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  const line = byId(p.store.state.expenses, id);
  assert.equal(line.failed, true);
  assert.equal("pending" in line, false);
  assert.equal(line.title, "Dinner");
  assert.deepEqual(queueOf(p.storage).map((q) => [q.expense.id, q.failed]), [[id, true]]);
  // a failed line is not resent by flush
  p.net.override = null;
  await p.store.flush();
  assert.equal((await backend(p.fake)).expenses.length, 0);
});

test("retry resends a failed line with the same id", async () => {
  const p = phone();
  await p.store.boot();
  p.net.override = (body) => (body.action === "addExpense" ? { ok: false, error: "bad_input", message: "Pick a day." } : null);
  p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, id).failed, true);
  p.net.override = null;
  p.store.retry(id);
  const line = byId(p.store.state.expenses, id);
  assert.equal(line.pending, true);
  assert.equal("failed" in line, false);
  await p.store.idle();
  const server = (await backend(p.fake)).expenses;
  assert.deepEqual(server.map((e) => e.id), [id]);
  assert.deepEqual(byId(p.store.state.expenses, id), server[0]);
  assert.deepEqual(queueOf(p.storage), []);
});

test("a refused edit is rolled back and its message shown", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.store.updateExpense("seedexp004", { splitMode: "exact", splitVals: [1, 2, 3] });
  await p.store.idle();
  const line = byId(p.store.state.expenses, "seedexp004");
  assert.equal(line.splitMode, "equal");
  assert.equal("pending" in line, false);
  assert.equal(typeof p.store.state.notice, "string");
});

test("Delete and restore roll back offline", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.offline = true;
  p.store.deleteExpense("seedexp006");
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, true);
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, false);
  assert.equal(p.store.state.online, false);
  p.store.restoreExpense("seedexp005");
  assert.equal(byId(p.store.state.expenses, "seedexp005").deleted, false);
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, "seedexp005").deleted, true);
  assert.deepEqual(queueOf(p.storage), []);
});

// ---------- reading ----------

test("checkRev only reloads on change", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  assert.equal(sent(p.fake, "load"), 1);
  await p.store.checkRev();
  await p.store.checkRev();
  assert.equal(sent(p.fake, "load"), 1);
  await backend(p.fake, "addExpense", { expense: { id: "other00001", ...draft({ title: "Their lunch", paidBy: "Aron" }) } });
  await p.store.checkRev();
  assert.equal(sent(p.fake, "load"), 2);
  assert.equal(byId(p.store.state.expenses, "other00001").title, "Their lunch");
});

test("checkRev reloads when the rev goes down too", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  await backend(p.fake, "addExpense", { expense: { id: "other00001", ...draft() } });
  await p.store.checkRev();
  assert.equal(p.store.state.rev, 1);
  p.fake.props.REV = "0"; // settings reset on the backend
  await p.store.checkRev();
  assert.equal(sent(p.fake, "load"), 3);
  assert.equal(p.store.state.rev, 0);
});

test("own writes do not make checkRev reload, another phone's do", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.store.deleteExpense("seedexp006");
  await p.store.idle();
  await p.store.checkRev();
  assert.equal(sent(p.fake, "load"), 1);
  await backend(p.fake, "deleteExpense", { id: "seedexp004" });
  p.store.deleteExpense("seedexp003");
  await p.store.idle();
  await p.store.checkRev();
  assert.equal(sent(p.fake, "load"), 2);
  assert.equal(byId(p.store.state.expenses, "seedexp004").deleted, true);
});

test("a load sent before a write settled does not wipe the write", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  const release = p.net.hold("load");
  const refreshing = p.store.refresh(); // backend answers now, reply held
  await new Promise((r) => setTimeout(r, 0));
  p.store.addExpense(draft());
  const id = idOf(p.store);
  p.store.deleteExpense("seedexp006");
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, id).title, "Dinner");
  release();
  await refreshing;
  const line = byId(p.store.state.expenses, id);
  assert.ok(line, "the new line survives the older load");
  assert.equal("pending" in line, false);
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, true);
  // and the next load agrees with it
  await p.store.refresh();
  assert.equal(byId(p.store.state.expenses, id).title, "Dinner");
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, true);
});

test("an older load landing after a newer one is ignored", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  const release = p.net.hold("load");
  const first = p.store.refresh();
  await new Promise((r) => setTimeout(r, 0));
  await backend(p.fake, "addExpense", { expense: { id: "other00001", ...draft({ title: "Their lunch" }) } });
  await p.store.refresh();
  assert.equal(byId(p.store.state.expenses, "other00001").title, "Their lunch");
  release();
  await first;
  assert.equal(byId(p.store.state.expenses, "other00001").title, "Their lunch");
  assert.equal(p.store.state.rev, 1);
});

test("refresh keeps lines that are still pending", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.failing.add("addExpense");
  p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  await p.store.refresh();
  assert.equal(byId(p.store.state.expenses, id).pending, true);
  assert.equal(p.store.state.expenses.length, 10);
});

test("Person settings", async () => {
  // Simplify is the owner's, on the owner's own link (#165).
  const fake = createFakeBackend();
  const one = phone({ fake, storage: memStorage({ "mat.key": fake.personKey("Mika"), "mat.me": "Mika" }) });
  const two = phone({ fake: one.fake, storage: memStorage({ "mat.key": KEY, "mat.me": "Aron" }) });
  await one.store.boot();
  await two.store.boot();
  const saving = one.store.setPerson("Mika", { simplify: false });
  assert.equal(one.store.state.people.find((x) => x.name === "Mika").simplify, false);
  await saving;
  assert.equal((await backend(one.fake)).people.find((x) => x.name === "Mika").simplify, false);
  assert.equal(one.store.state.people.find((x) => x.name === "Mika").simplify, false);
  assert.equal(two.store.state.people.find((x) => x.name === "Mika").simplify, true);
  await two.store.refresh();
  assert.equal(two.store.state.people.find((x) => x.name === "Mika").simplify, false);
});

test("a person setting with no signal is rolled back", async () => {
  const p = phone();
  await p.store.boot();
  p.net.offline = true;
  const saving = p.store.setPerson("Mika", { simplify: false });
  assert.equal(p.store.state.people.find((x) => x.name === "Mika").simplify, false);
  await saving;
  assert.equal(p.store.state.people.find((x) => x.name === "Mika").simplify, true);
  assert.equal(p.store.state.online, false);
});

test("History", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  const states = [];
  p.store.subscribe((s) => states.push(s.history.loading));
  await p.store.loadHistory();
  assert.equal(states[0], true);
  const h = p.store.state.history;
  assert.equal(h.loading, false);
  assert.equal(h.entries.length, 10);
  assert.equal(h.more, false);
  const ids = h.entries.map((e) => e.id);
  assert.deepEqual(ids, ids.slice().sort((a, b) => b - a));
  const five = await p.store.historyFor("seedexp005");
  assert.equal(five.length, 2);
  assert.deepEqual(five.map((e) => e.action), ["delete", "add"]);
  assert.ok(five.every((e) => e.ref === "seedexp005"));
});

test("loadHistory({ older: true }) appends the next page", async () => {
  const expenses = [];
  for (let i = 0; i < 205; i++) expenses.push({ id: "bulk" + String(i).padStart(6, "0"), day: "pre", title: "Line " + i, amount: 100, currency: "JPY", paidBy: "Mika", split: ALL.slice(), addedAt: new Date(Date.UTC(2037, 10, 1) + i * 1000).toISOString() });
  const p = phone({ seed: { expenses } });
  await p.store.boot();
  await p.store.loadHistory();
  assert.equal(p.store.state.history.entries.length, 200);
  assert.equal(p.store.state.history.more, true);
  await p.store.loadHistory({ older: true });
  assert.equal(p.store.state.history.entries.length, 205);
  assert.equal(p.store.state.history.more, false);
  assert.equal(new Set(p.store.state.history.entries.map((e) => e.id)).size, 205);
  assert.equal(p.store.state.history.firstPageError, null);
});

test("a failed first-page refresh stays marked through Show older and clears on a fresh first page", async () => {
  const expenses = [];
  for (let i = 0; i < 205; i++) expenses.push({ id: "bulk" + String(i).padStart(6, "0"), day: "pre", title: "Line " + i, amount: 100, currency: "JPY", paidBy: "Mika", split: ALL.slice(), addedAt: new Date(Date.UTC(2037, 10, 1) + i * 1000).toISOString() });
  const p = phone({ seed: { expenses } });
  await p.store.boot();
  await p.store.loadHistory();
  assert.equal(p.store.state.history.firstPageError, null);
  p.net.failing.add("history");
  await p.store.loadHistory();
  assert.equal(p.store.state.history.entries.length, 200, "the entries already loaded are kept");
  assert.equal(p.store.state.history.firstPageError, "network");
  p.net.failing.delete("history");
  await p.store.loadHistory({ older: true });
  assert.equal(p.store.state.history.entries.length, 205);
  assert.equal(p.store.state.history.firstPageError, "network", "an older page cannot refresh the newest entries");
  await p.store.loadHistory();
  assert.equal(p.store.state.history.firstPageError, null);
});

test("historyFor rejects with network when there is no signal", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.offline = true;
  const err = await p.store.historyFor("seedexp005").then(() => null, (e) => e);
  assert.equal(err.code, "network");
  assert.equal(p.store.state.online, false);
});

test("Seen", async () => {
  const p = phone();
  await p.store.boot();
  assert.equal(p.store.state.seenAt, null);
  p.store.markSeen();
  assert.equal(p.store.state.seenAt, NOW);
  assert.equal(p.storage.getItem("mat.seen"), String(NOW));
  const again = phone({ fake: p.fake, storage: p.storage });
  await again.store.boot();
  assert.equal(again.store.state.seenAt, NOW);
});

test("notify sets a notice and tells subscribers; clearNotice clears it", async () => {
  const p = phone();
  await p.store.boot();
  const notices = [];
  const off = p.store.subscribe((s) => notices.push(s.notice));
  p.store.notify("Link copied.");
  assert.equal(p.store.state.notice, "Link copied.");
  p.store.clearNotice();
  assert.equal(p.store.state.notice, null);
  assert.deepEqual(notices, ["Link copied.", null]);
  off();
  p.store.notify("again");
  assert.equal(notices.length, 2);
});

// ---------- discard ----------

test("discard of a queued line that never left the phone sends nothing, ever", async () => {
  const p = phone();
  await p.store.boot();
  p.net.offline = true;
  await p.store.refresh(); // the failed load is what tells the store there is no signal
  p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, id).pending, true);
  assert.equal(p.net.sent.filter((b) => b.action === "addExpense").length, 0, "it never left the phone");
  const before = p.net.sent.filter((b) => b.action === "addExpense").length;
  assert.equal(p.store.discard(id), true);
  assert.equal(byId(p.store.state.expenses, id), undefined);
  assert.deepEqual(queueOf(p.storage), []);
  p.net.offline = false;
  await p.store.refresh();
  await p.store.idle();
  assert.equal(sent(p.fake, "addExpense"), 0, "no add reached the backend");
  assert.equal(p.net.sent.filter((b) => b.action === "addExpense").length, before, "none sent after it either");
  assert.equal(byId(p.store.state.expenses, id), undefined);
});

test("discard of a line the backend refused removes it and leaves nothing on the backend", async () => {
  const p = phone();
  await p.store.boot();
  p.net.override = (body) => (body.action === "addExpense" ? { ok: false, error: "bad_input", message: "Pick a day." } : null);
  p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, id).failed, true);
  assert.equal(p.store.discard(id), true);
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, id), undefined);
  assert.deepEqual(queueOf(p.storage), []);
  p.net.override = null;
  await p.store.refresh();
  assert.equal(byId(p.store.state.expenses, id), undefined);
  assert.equal(byId((await backend(p.fake)).expenses, id), undefined);
});

test("discard of a line whose reply was lost is resolved as add then undo on the next contact", async () => {
  const p = phone();
  await p.store.boot();
  p.net.lose.add("addExpense");
  p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, id).deleted, false, "it did reach the backend");
  p.net.lose.clear();
  assert.equal(p.store.discard(id), true);
  const goneFromReceipt = () => { const l = byId(p.store.state.expenses, id); return !l || l.deleted === true; };
  assert.equal(goneFromReceipt(), true, "gone from the receipt at once");
  await p.store.idle();
  await p.store.refresh();
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, id).deleted, true);
  assert.equal(goneFromReceipt(), true, "gone from the receipt");
});

test("discard does nothing for a confirmed line", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  const line = p.store.state.expenses[0];
  assert.equal(p.store.discard(line.id), false);
  assert.equal(p.store.discard("nosuchid1"), false);
  p.store.addExpense(draft());
  const id = idOf(p.store);
  assert.equal(p.store.unsaved(id), true, "still on its way");
  await p.store.idle();
  assert.equal(p.store.unsaved(id), false);
  p.store.updateExpense(id, { note: "x" });
  assert.equal(p.store.unsaved(id), false, "an edit of a confirmed line is not an unsaved line");
  assert.equal(p.store.discard(id), false, "a line the backend has confirmed");
  assert.equal(byId(p.store.state.expenses, id).deleted, false);
});

test("discard says Undone. on the undo bar instead of leaving a dead Undo", async () => {
  const p = phone();
  await p.store.boot();
  p.net.override = (body) => (body.action === "addExpense" ? { ok: false, error: "bad_input", message: "Pick a day." } : null);
  p.store.addExpense(draft());
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal(p.store.state.lastChange.action, "add");
  assert.equal(p.store.discard(id), true);
  const lc = p.store.state.lastChange;
  assert.equal(lc.action, "undo");
  assert.equal(lc.canUndo, false);
  assert.equal(lc.item.id, id);
});

test("discard while the add is in flight: the backend ends with it deleted, add and undo in its history, and none on the phone", async () => {
  const p = phone();
  await p.store.boot();
  const release = p.net.hold("addExpense"); // the backend takes the add; the reply waits
  p.store.addExpense(draft());
  const id = idOf(p.store);
  await until(() => p.net.sent.some((b) => b.action === "addExpense"));
  assert.equal(p.store.discard(id), true);
  release();
  await p.store.idle();
  const data = await backend(p.fake);
  assert.equal(byId(data.expenses, id).deleted, true);
  const h = await backend(p.fake, "history", { ref: id });
  const actions = h.entries.map((e) => e.action);
  assert.ok(actions.includes("add") && actions.includes("undo"), "history: " + actions);
  const l = byId(p.store.state.expenses, id);
  assert.equal(!l || l.deleted === true, true);
  assert.deepEqual(queueOf(p.storage), []);
});

// ---------- boundaries ----------

test("js modules reach the outside world only through their arguments", () => {
  const src = fs.readFileSync(path.join(HERE, "..", "js", "store.js"), "utf8");
  for (const word of ["window", "document", "localStorage", "navigator"]) {
    assert.equal(new RegExp("\\b" + word + "\\b").test(src), false, "store.js mentions " + word);
  }
  for (const f of ["store.js", "api.js", "time.js"]) {
    const s = fs.readFileSync(path.join(HERE, "..", "js", f), "utf8");
    assert.equal(/from\s+["'][^"']*(backend|tests)\//.test(s), false, f + " imports backend/ or tests/");
  }
});

test("outbox counts lines not yet on the backend: sending or waiting, never refused ones", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  assert.deepEqual(p.store.outbox(), { unsent: 0, waiting: 0 });
  const draft = (title) => ({ day: "2037-12-11", title, amount: 500, currency: "JPY", paidBy: "Mika", split: ALL.slice() });

  const release = p.net.hold("addExpense");
  p.store.addExpense(draft("Sending"));
  assert.deepEqual(p.store.outbox(), { unsent: 1, waiting: 0 }, "in flight: to send, not waiting");
  release();
  await p.store.idle();
  assert.deepEqual(p.store.outbox(), { unsent: 0, waiting: 0 });

  p.net.offline = true;
  await p.store.checkRev();
  p.store.addExpense(draft("One"));
  p.store.addExpense(draft("Two"));
  await p.store.idle();
  assert.deepEqual(p.store.outbox(), { unsent: 2, waiting: 2 });

  p.net.offline = false;
  p.net.override = (body) => (body.action === "addExpense" ? { ok: false, error: "bad_input", message: "No" } : null);
  await p.store.flush();
  await p.store.idle();
  assert.deepEqual(p.store.outbox(), { unsent: 0, waiting: 0 }, "refused lines are not counted");
});

// ---------- fix wave: a write whose reply is lost (F1, F2, F11) ----------

const UNCONFIRMED = "Couldn’t confirm that. Checking…";
const NOT_SAVED = "No signal. That wasn’t saved.";
const LODGE = { expenses: [{ id: "exp00001", day: "pre", title: "Lodge", amount: 300, currency: "CAD", paidBy: "Mika", split: ["Mika", "Aron"] }] };

test("a stamp whose reply is lost stays on the slip and is resent with the same id: one payment, and a later stamp makes a second", async () => {
  const p = phone({ seed: OWES, me: "Aron" });
  await p.store.boot();
  p.net.lose.add("addPayment");
  p.store.addPayment({ from: "Aron", to: "Mika", cad: 150 });
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal(p.fake.tables.Settlements.length, 1, "it reached the backend");
  assert.notEqual(p.store.state.notice, NOT_SAVED, "never told it was not saved");
  const shown = p.store.state.payments;
  assert.deepEqual(shown.map((x) => [x.id, x.pending]), [[id, true]], "still on the slip, drawn as pending");

  p.net.lose.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(p.fake.tables.Settlements.length, 1, "the resend is answered with the first one");
  assert.deepEqual(p.net.sent.filter((b) => b.action === "addPayment").map((b) => b.args.payment.id), [id, id]);
  assert.deepEqual(p.store.state.payments.map((x) => [x.id, "pending" in x]), [[id, false]]);

  p.store.addPayment({ from: "Aron", to: "Mika", cad: 10 });
  await p.store.idle();
  assert.equal(p.fake.tables.Settlements.length, 2, "a second, not a third");
  assert.equal(p.store.state.payments.length, 2);
});

test("a second stamp while one is of unknown fate: each tap is one payment with its own id", async () => {
  const p = phone({ seed: LODGE, me: "Aron" });
  await p.store.boot();
  p.net.lose.add("addPayment");
  p.store.addPayment({ from: "Aron", to: "Mika", cad: 100 });
  await p.store.idle();
  p.net.lose.clear();
  p.net.offline = true;
  p.store.addPayment({ from: "Aron", to: "Mika", cad: 50 });
  await p.store.idle();
  assert.equal(p.store.state.payments.length, 2);
  p.net.offline = false;
  await p.store.checkRev();
  await p.store.idle();
  assert.deepEqual(p.fake.tables.Settlements.map((r) => Number(r.cad)).sort((a, b) => a - b), [50, 100]);
  assert.equal(new Set(p.fake.tables.Settlements.map((r) => r.id)).size, 2);
  assert.equal(p.store.state.payments.filter((x) => !x.pending).length, 2);
});

test("a delete whose reply is lost: not called unsaved, shown deleted after contact, and Undo really restores it", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.lose.add("deleteExpense");
  const t = p.store.deleteExpense("seedexp006");
  await p.store.idle();
  assert.equal(p.store.state.notice, UNCONFIRMED);
  p.net.lose.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, true, "the backend has it deleted, so the phone shows that");
  await p.store.undo(t);
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, "seedexp006").deleted, false, "really restored");
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, false);
  assert.equal(p.store.state.lastChange.action, "undo");
  assert.deepEqual((await backend(p.fake, "history", { ref: "seedexp006" })).entries.map((e) => e.action).slice(0, 2), ["undo", "delete"]);
});

test("the next contact of any kind brings the backend's view after an unconfirmed write", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.lose.add("deleteExpense");
  p.store.deleteExpense("seedexp006");
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, false, "rolled back meanwhile");
  p.net.lose.clear();
  const loads = sent(p.fake, "load");
  p.store.updateExpense("seedexp004", { note: "x" }); // a write is contact too
  await p.store.idle();
  assert.equal(sent(p.fake, "load"), loads + 1);
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, true);
});

test("a delete repeated after a lost reply, then Undo: never Undone. while nothing happens", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.lose.add("deleteExpense");
  p.store.deleteExpense("seedexp006");
  await p.store.idle();
  p.net.lose.clear();
  const t = p.store.deleteExpense("seedexp006"); // the backend already has it: no log id
  await p.store.idle();
  await p.store.undo(t);
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, "seedexp006").deleted, false);
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, false);
  assert.equal(p.store.state.lastChange.action, "undo");
});

test("Undo of an unconfirmed change that another phone has changed since says it could not", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.lose.add("updateExpense");
  const t = p.store.updateExpense("seedexp004", { title: "Ramen bar" });
  await p.store.idle();
  assert.equal(p.store.state.notice, UNCONFIRMED);
  assert.equal(byId(p.store.state.expenses, "seedexp004").title, "Ramen", "rolled back meanwhile");
  p.net.lose.clear();
  await backend(p.fake, "updateExpense", { id: "seedexp004", patch: { amount: 5000 } });
  p.store.clearNotice();
  await p.store.undo(t);
  await p.store.idle();
  assert.equal(p.store.state.notice, UNDO_FAILED);
  const server = byId((await backend(p.fake)).expenses, "seedexp004");
  assert.deepEqual([server.title, server.amount], ["Ramen bar", 5000], "nothing overwritten");
  assert.deepEqual([byId(p.store.state.expenses, "seedexp004").title, byId(p.store.state.expenses, "seedexp004").amount], ["Ramen bar", 5000]);
  assert.equal(sent(p.fake, "undo"), 0);
});

test("an edit whose reply is lost: shown after contact, and Undo takes it back", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.lose.add("updateExpense");
  const t = p.store.updateExpense("seedexp004", { amount: 4500 });
  await p.store.idle();
  assert.equal(p.store.state.notice, UNCONFIRMED);
  assert.equal(byId(p.store.state.expenses, "seedexp004").amount, 4200);
  p.net.lose.clear();
  p.store.clearNotice();
  // Undo before any contact: it waits for the backend's answer, then undoes.
  await p.store.undo(t);
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, "seedexp004").amount, 4200);
  assert.equal(byId(p.store.state.expenses, "seedexp004").amount, 4200);
  assert.equal(p.store.state.lastChange.action, "undo");
  assert.equal(p.store.state.notice, null);
});

test("Undo of an unconfirmed change with still no signal waits, and finishes on the next contact", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.lose.add("deleteExpense");
  const t = p.store.deleteExpense("seedexp006");
  await p.store.idle();
  p.net.lose.clear();
  p.net.offline = true;
  const before = p.store.state.lastChange.token;
  await p.store.undo(t);
  await p.store.idle();
  assert.equal(p.store.state.lastChange.token, before, "no Undone. while nothing has happened");
  p.net.offline = false;
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, "seedexp006").deleted, false);
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, false);
  assert.equal(p.store.state.lastChange.action, "undo");
});

test("an unconfirmed change that never landed: Undo leaves it as it was and sends no undo", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.failing.add("deleteExpense"); // fails before reaching the backend, but the phone cannot know that
  const t = p.store.deleteExpense("seedexp006");
  await p.store.idle();
  assert.equal(p.store.state.notice, UNCONFIRMED);
  p.net.failing.clear();
  await p.store.undo(t);
  await p.store.idle();
  assert.equal(sent(p.fake, "undo"), 0);
  assert.equal(byId((await backend(p.fake)).expenses, "seedexp006").deleted, false);
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, false);
});

test("a person setting whose reply is lost says it is checking and shows the backend after contact", async () => {
  const fake = createFakeBackend();
  const p = phone({ fake, storage: memStorage({ "mat.key": fake.personKey("Mika"), "mat.me": "Mika" }) });
  await p.store.boot();
  p.net.lose.add("setPerson");
  await p.store.setPerson("Mika", { simplify: false });
  assert.equal(p.store.state.notice, UNCONFIRMED);
  assert.equal(p.store.state.people.find((x) => x.name === "Mika").simplify, true, "rolled back meanwhile");
  p.net.lose.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(p.store.state.people.find((x) => x.name === "Mika").simplify, false);
});

test("when the phone itself knows it has no network, a change is not sent and is said not saved", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.knownOffline = true;
  const before = p.net.sent.length;
  p.store.deleteExpense("seedexp006");
  await p.store.idle();
  assert.equal(p.store.state.notice, NOT_SAVED);
  assert.equal(p.net.sent.length, before, "nothing left the phone");
  assert.equal(byId(p.store.state.expenses, "seedexp006").deleted, false);
  await p.store.setPerson("Mika", { simplify: false });
  assert.equal(p.store.state.notice, NOT_SAVED);
});

test("a line rung up while the phone knows it is offline is kept and provably never left: undo forgets it", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.knownOffline = true;
  const t = p.store.addExpense(draft());
  await p.store.idle();
  assert.equal(p.store.outbox().waiting, 1);
  p.store.undo(t);
  p.net.knownOffline = false;
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(sent(p.fake, "addExpense"), 0);
  assert.deepEqual(queueOf(p.storage), []);
});

test("rev is not stepped for a resent add: another phone's line written in between is shown (E3)", async () => {
  const fake = createFakeBackend({});
  let adds = 0;
  const wrapped = async (body) => {
    if (body.action === "addExpense" && ++adds === 2) {
      await fake({ key: KEY, actor: "Aron", via: "app", action: "addExpense", args: { expense: { id: "bbbbbbbb1", day: "pre", title: "B line", amount: 5, currency: "CAD", paidBy: "Aron", split: ALL } } });
    }
    return fake(body);
  };
  wrapped.tables = fake.tables;
  wrapped.requests = fake.requests;
  wrapped.props = fake.props;
  const a = phone({ fake: wrapped });
  await a.store.boot();
  a.net.lose.add("addExpense");
  a.store.addExpense({ day: "pre", title: "A1", amount: 10, currency: "CAD", paidBy: "Mika", split: ALL, note: "", kind: "" });
  await a.store.idle();
  a.net.lose.clear();
  await a.store.checkRev();
  await a.store.idle();
  await a.store.checkRev();
  await a.store.idle();
  assert.deepEqual(fake.tables.Expenses.map((r) => r.title).sort(), ["A1", "B line"]);
  assert.deepEqual(a.store.state.expenses.map((e) => e.title).sort(), ["A1", "B line"]);
  assert.equal(a.store.state.rev, Number(fake.props.REV));
});

test("a queued line is credited to whoever rang it up, even after the phone switches person", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.offline = true;
  p.store.addExpense(draft({ title: "Mika's taxi" }));
  const id = idOf(p.store);
  await p.store.idle();
  p.store.setMe("Aron");
  p.net.offline = false;
  await p.store.checkRev();
  await p.store.idle();
  const row = p.fake.tables.Expenses.find((r) => r.id === id);
  assert.equal(row.added_by, "Mika");
  const log = p.fake.tables.Log.find((r) => r.ref === id && r.action === "add");
  assert.equal(log.who, "Mika");
});

test("a queued line restored from mat.queue after a reload is still credited to whoever rang it up", async () => {
  const first = phone({ seed: SEED });
  await first.store.boot();
  first.net.offline = true;
  first.store.addExpense(draft({ title: "Mika's taxi" }));
  const id = idOf(first.store);
  await first.store.idle();
  first.storage.setItem("mat.me", "Aron");
  const p = phone({ fake: first.fake, storage: first.storage });
  await p.store.boot();
  await p.store.idle();
  assert.equal(p.fake.tables.Expenses.find((r) => r.id === id).added_by, "Mika");
});

test("api sends a per-request actor when given one, and the phone's own otherwise", async () => {
  const bodies = [];
  const fetchImpl = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, rev: 1, data: {} }) };
  };
  const api = createApi({ url: URL, getKey: () => "k", getActor: () => "Aron", fetchImpl });
  await api("addExpense", {}, { actor: "Mika" });
  await api("load", {});
  assert.deepEqual(bodies.map((b) => b.actor), ["Mika", "Aron"]);
});

test("api refuses to send when the phone says it is offline, marked as never sent", async () => {
  let calls = 0;
  const api = createApi({ url: URL, getKey: () => "k", getActor: () => "Mika", fetchImpl: async () => { calls++; }, isOnline: () => false });
  const err = await api("load").then(() => null, (e) => e);
  assert.equal(err.code, "network");
  assert.equal(err.notSent, true);
  assert.equal(calls, 0);
});

// ---------- fix wave: a bad row in the Sheet (F3) ----------

const draw = (s) => {
  // what the slip does with the state: money.js is strict and throws on an unknown name
  if (!s.trip) return;
  const names = s.people.map((x) => x.name);
  direct(names, s.expenses.filter((e) => !e.deleted), s.payments);
  const bal = balances(names, s.expenses, s.payments);
  for (const n of names) if (!Number.isFinite(bal[n])) throw new Error("NaN balance for " + n);
};

test("emit: a subscriber that throws does not stop the others or the store", async () => {
  const p = phone({ seed: SEED });
  let others = 0;
  p.store.subscribe(() => { throw new Error("a broken view"); });
  p.store.subscribe(() => { others++; });
  await p.store.boot();
  assert.ok(others >= 2);
  assert.equal(p.store.state.status, "ready");
  assert.equal(sent(p.fake, "load"), 1);
});

test("a mistyped name in a split is set aside, and a phone reopened after the Sheet is fixed loads (H1, H2)", async () => {
  const fake = createFakeBackend(LODGE);
  fake.tables.Expenses[0].split = "Mika,Aron,Tessa";
  const a = phone({ fake });
  a.store.subscribe(draw);
  await a.store.boot();
  assert.deepEqual(a.store.state.expenses, []);
  assert.deepEqual(a.store.state.setAside, [{ kind: "expense", id: "exp00001", title: "Lodge", reason: "name" }]);

  fake.tables.Expenses[0].split = "Mika,Aron,Tess";
  const b = phone({ fake, storage: a.storage });
  b.store.subscribe(draw);
  const loads = sent(fake, "load");
  await b.store.boot();
  assert.equal(sent(fake, "load"), loads + 1, "the reopened phone loads");
  assert.deepEqual(b.store.state.expenses.map((e) => e.id), ["exp00001"]);
  assert.deepEqual(b.store.state.setAside, []);
});

test("even if painting the cache throws, boot still loads", async () => {
  const first = phone({ seed: SEED });
  await first.store.boot();
  const p = phone({ fake: first.fake, storage: first.storage });
  let calls = 0;
  p.store.subscribe(() => { if (++calls === 1) throw new Error("first paint"); });
  const loads = sent(p.fake, "load");
  await p.store.boot();
  assert.equal(sent(p.fake, "load"), loads + 1);
});

test("a mistyped payer is set aside, not counted as owing nobody (H3)", async () => {
  const fake = createFakeBackend(LODGE);
  fake.tables.Expenses[0].paid_by = "mika";
  const p = phone({ fake });
  p.store.subscribe(draw);
  await p.store.boot();
  assert.deepEqual(p.store.state.expenses, []);
  assert.deepEqual(p.store.state.setAside.map((x) => [x.id, x.reason]), [["exp00001", "name"]]);
});

test("a yen line with a blank rate is held out of the maths (H4, #119); a bad yen amount and a bad payment are set aside", async () => {
  const fake = createFakeBackend({
    expenses: [{ id: "exp00002", day: "pre", title: "Taxi", amount: 3000, currency: "JPY", paidBy: "Mika", split: ALL }, { id: "exp00003", day: "pre", title: "Fine", amount: 30, currency: "CAD", paidBy: "Mika", split: ALL }, { id: "exp00004", day: "pre", title: "Bus", amount: 500, currency: "JPY", paidBy: "Mika", split: ALL }],
    payments: [{ id: "pay000001", from: "Aron", to: "Mika", cad: 5, seed: 1, rot: 0 }, { id: "pay000002", from: "Aron", to: "Mika", cad: 5, seed: 1, rot: 0 }],
  });
  fake.tables.Expenses[0].rate = "";
  fake.tables.Expenses[2].amount = "";
  fake.tables.Expenses[2].rate = "";
  fake.tables.Settlements[1].to = "Mikael";
  const p = phone({ fake });
  p.store.subscribe(draw);
  await p.store.boot();
  assert.deepEqual(p.store.state.expenses.map((e) => e.id), ["exp00003"]);
  assert.deepEqual(p.store.state.noRate.map((e) => [e.id, e.amount, e.currency]), [["exp00002", 3000, "JPY"]]);
  assert.deepEqual(p.store.state.payments.map((x) => x.id), ["pay000001"]);
  assert.deepEqual(p.store.state.setAside, [
    { kind: "expense", id: "exp00004", title: "Bus", reason: "amount" },
    { kind: "payment", id: "pay000002", title: "Aron → Mikael", reason: "name" },
  ]);
  for (const v of Object.values(balances(ALL, p.store.state.expenses, p.store.state.payments))) assert.ok(Number.isFinite(v));
});

// ---------- #119: a yen line saved with no rate ----------

const HELD_SEED = {
  expenses: [
    { id: "exp00011", day: "2037-12-11", title: "Dinner", amount: 11100, currency: "JPY", rate: 111, paidBy: "Mika", split: ALL },
    { id: "exp00012", day: "2037-12-11", title: "Onsen entry", amount: 3000, currency: "JPY", rate: 111, paidBy: "Aron", split: ALL },
  ],
  payments: [{ id: "pay000011", from: "Tess", to: "Mika", cad: 10, seed: 1, rot: 0 }],
};

for (const [label, cell] of [["blank", ""], ["zero", 0], ["missing", undefined]]) {
  test("#119: a yen line whose rate is " + label + " is held: not in expenses, not set aside, balances as without it", async () => {
    const fake = createFakeBackend(HELD_SEED);
    if (cell === undefined) delete fake.tables.Expenses[1].rate;
    else fake.tables.Expenses[1].rate = cell;
    const p = phone({ fake });
    p.store.subscribe(draw);
    await p.store.boot();
    const s = p.store.state;
    assert.deepEqual(s.expenses.map((e) => e.id), ["exp00011"]);
    assert.deepEqual(s.noRate.map((e) => e.id), ["exp00012"]);
    assert.equal(s.noRate[0].title, "Onsen entry");
    assert.equal(s.noRate[0].paidBy, "Aron");
    assert.deepEqual(s.setAside, []);
    // Exactly the balances of the trip without that line.
    const without = phone({ seed: { ...HELD_SEED, expenses: [HELD_SEED.expenses[0]] } });
    await without.store.boot();
    const names = s.people.map((x) => x.name);
    assert.deepEqual(balances(names, s.expenses, s.payments), balances(names, without.store.state.expenses, without.store.state.payments));
    assert.deepEqual(balances(names, s.expenses, s.payments), { Mika: 5666, Aron: -3333, Tess: -2333 });
  });
}

test("#119: a deleted yen line with no rate is not held", async () => {
  const fake = createFakeBackend(HELD_SEED);
  fake.tables.Expenses[1].rate = "";
  fake.tables.Expenses[1].deleted_at = "2037-12-11T05:00:00.000Z";
  const p = phone({ fake });
  await p.store.boot();
  assert.deepEqual(p.store.state.noRate, []);
  assert.deepEqual(p.store.state.expenses.map((e) => e.id), ["exp00011"]);
});

test("#119: saving a held line on the phone gives it today's rate: counted at once, then as the backend saved it, logged as a rate change", async () => {
  const fake = createFakeBackend(HELD_SEED);
  fake.tables.Expenses[1].rate = "";
  const p = phone({ fake });
  p.store.subscribe(draw);
  await p.store.boot();
  assert.equal(p.store.state.rateToday, 111);
  p.store.updateExpense("exp00012", {});
  // Shown counted before the reply: in expenses, at today's rate, out of noRate.
  assert.deepEqual(p.store.state.noRate, []);
  assert.equal(byId(p.store.state.expenses, "exp00012").rate, 111);
  await p.store.idle();
  const server = byId((await backend(fake)).expenses, "exp00012");
  assert.equal(server.rate, 111);
  assert.equal(byId(p.store.state.expenses, "exp00012").rate, 111);
  assert.deepEqual(p.store.state.noRate, []);
  // ¥3,000 at 111 = C$27.03 (2702.7 rounds up), 901 cents each.
  const names = p.store.state.people.map((x) => x.name);
  assert.deepEqual(balances(names, p.store.state.expenses, p.store.state.payments), { Mika: 4765, Aron: -1531, Tess: -3234 });
  const h = await backend(fake, "history", { ref: "exp00012" });
  assert.equal(h.entries[0].action, "edit");
  assert.match(h.entries[0].summary, /^changed Onsen entry: rate$/);
});

test("#119: an edit of a held line's note gives it the rate too; a held line edited to dollars takes one too, so its yen shows", async () => {
  const fake = createFakeBackend(HELD_SEED);
  fake.tables.Expenses[1].rate = "";
  fake.tables.Expenses[0].rate = "";
  const p = phone({ fake });
  await p.store.boot();
  assert.deepEqual(p.store.state.noRate.map((e) => e.id), ["exp00011", "exp00012"]);
  p.store.updateExpense("exp00012", { note: "cash" });
  p.store.updateExpense("exp00011", { currency: "CAD", amount: 100 });
  await p.store.idle();
  const rows = (await backend(fake)).expenses;
  assert.equal(byId(rows, "exp00012").rate, 111);
  assert.equal(byId(rows, "exp00012").note, "cash");
  assert.equal(byId(rows, "exp00011").rate, 111, "as an add gives every line a rate: its yen is ¥11,100, not ¥0");
  assert.deepEqual(p.store.state.noRate, []);
  assert.deepEqual(p.store.state.expenses.map((e) => e.id).sort(), ["exp00011", "exp00012"]);
});

test("#119: a phone with no rate of its own still sends the save; the line stays held until the backend answers with a rate", async () => {
  const fake = createFakeBackend(HELD_SEED);
  fake.tables.Expenses[1].rate = "";
  const p = phone({ fake });
  await p.store.boot();
  p.store.state.rateToday = null;
  p.store.updateExpense("exp00012", { note: "cash" });
  assert.deepEqual(p.store.state.noRate.map((e) => [e.id, e.note]), [["exp00012", "cash"]]);
  await p.store.idle();
  assert.deepEqual(p.store.state.noRate, []);
  assert.equal(byId(p.store.state.expenses, "exp00012").rate, 111);
});

test("an edit undone while its request is out, whose reply is then lost, is settled against the backend", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.lose.add("updateExpense");
  const t = p.store.updateExpense("seedexp004", { amount: 4500 });
  p.store.undo(t);
  await p.store.idle();
  p.net.lose.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).expenses, "seedexp004").amount, 4200, "the backend ends undone");
  const line = byId(p.store.state.expenses, "seedexp004");
  assert.equal(line.amount, 4200);
  assert.equal("pending" in line, false, "nothing left pending on the phone");
});

// ---------- fix-wave follow-up (N1, N2, N6) ----------

const livePayments = (fake) => fake.tables.Settlements.filter((r) => !r.removed_at);

for (const mode of ["failing", "lose"]) {
  const how = mode === "failing" ? "never arrived" : "arrived but its reply was lost";
  test("removing a stamp whose request " + how + " leaves no live payment, now or after contact (N1)", async () => {
    const p = phone({ seed: LODGE, me: "Aron" });
    await p.store.boot();
    p.net[mode].add("addPayment");
    p.store.addPayment({ from: "Aron", to: "Mika", cad: 150 });
    const id = idOf(p.store);
    await p.store.idle();
    p.net[mode].clear();
    p.store.removePayment(id);
    await p.store.idle();
    assert.equal(p.store.state.notice, null, "no refusal shown");
    assert.equal(p.store.state.payments.filter((x) => !x.removed).length, 0, "gone from the slip");
    await p.store.checkRev();
    await p.store.idle();
    await p.store.checkRev();
    await p.store.idle();
    assert.deepEqual(livePayments(p.fake), [], "the backend has no live payment");
    assert.equal(p.store.state.payments.filter((x) => !x.removed).length, 0);
    const adds = p.fake.requests.filter((r) => r.action === "addPayment").length;
    await p.store.checkRev();
    await p.store.idle();
    assert.equal(p.fake.requests.filter((r) => r.action === "addPayment").length, adds, "a later contact creates nothing");
  });

  test("the bar's Undo on a stamp whose request " + how + " leaves no live payment (N1)", async () => {
    const p = phone({ seed: LODGE, me: "Aron" });
    await p.store.boot();
    p.net[mode].add("addPayment");
    const t = p.store.addPayment({ from: "Aron", to: "Mika", cad: 150 });
    await p.store.idle();
    p.net[mode].clear();
    await p.store.undo(t);
    await p.store.checkRev();
    await p.store.idle();
    assert.deepEqual(livePayments(p.fake), []);
    assert.equal(p.store.state.payments.filter((x) => !x.removed).length, 0);
  });

  test("deleteExpense on a line whose add " + how + " leaves no live line (N1)", async () => {
    const p = phone({ seed: SEED });
    await p.store.boot();
    p.net[mode].add("addExpense");
    p.store.addExpense(draft({ title: "Gone" }));
    const id = idOf(p.store);
    await p.store.idle();
    p.net[mode].clear();
    p.store.deleteExpense(id);
    await p.store.idle();
    await p.store.checkRev();
    await p.store.idle();
    const server = byId((await backend(p.fake)).expenses, id);
    assert.ok(!server || server.deleted, "not live on the backend");
    const shown = byId(p.store.state.expenses, id);
    assert.ok(!shown || shown.deleted, "not live on the phone");
    assert.equal(sent(p.fake, "deleteExpense"), 0, "never sent as a delete of a line the backend may not have");
  });
}

test("a stamp of unknown fate counts in the outbox, survives a reload in mat.queue, and is sent once (N2)", async () => {
  const p = phone({ seed: LODGE, me: "Aron" });
  await p.store.boot();
  p.net.lose.add("addPayment");
  p.store.addPayment({ from: "Aron", to: "Mika", cad: 150 });
  const id = idOf(p.store);
  await p.store.idle();
  assert.deepEqual(p.store.outbox(), { unsent: 1, waiting: 1 });
  assert.deepEqual(queueOf(p.storage).map((q) => q.payment && q.payment.id), [id]);
  p.net.lose.clear();

  const q = phone({ fake: p.fake, storage: p.storage, me: "Aron" });
  q.store.setMe("Mika"); // credited to whoever stamped it, not the phone's person now
  await q.store.boot();
  await q.store.idle();
  assert.equal(p.fake.tables.Settlements.length, 1, "one payment, not two");
  assert.equal(p.fake.tables.Settlements[0].stamped_by, "Aron");
  assert.deepEqual(q.store.state.payments.map((x) => [x.id, "pending" in x]), [[id, false]]);
  assert.deepEqual(queueOf(q.storage), []);
  assert.deepEqual(q.store.outbox(), { unsent: 0, waiting: 0 });
});

test("a stamp that never left, restored after a reload, is sent once (N2)", async () => {
  const p = phone({ seed: LODGE, me: "Aron" });
  await p.store.boot();
  p.net.knownOffline = true;
  p.store.addPayment({ from: "Aron", to: "Mika", cad: 150 });
  await p.store.idle();
  assert.equal(queueOf(p.storage)[0].sent, false);
  const q = phone({ fake: p.fake, storage: p.storage, me: "Aron" });
  await q.store.boot();
  await q.store.idle();
  assert.equal(p.fake.tables.Settlements.length, 1);
});

test("#100: a stamp in yen sends cad, jpy and rate; shown at once with its yen; no signal, it is kept with its yen and sent once after a reload", async () => {
  const p = phone({ seed: OWES, me: "Aron" });
  await p.store.boot();
  p.net.knownOffline = true;
  p.store.addPayment({ from: "Aron", to: "Mika", cad: 216.22, jpy: 24000, rate: 111 });
  const shown = p.store.state.payments[0];
  assert.deepEqual([shown.cad, shown.jpy, shown.rate, shown.pending], [216.22, 24000, 111, true]);
  await p.store.idle();
  assert.deepEqual([queueOf(p.storage)[0].payment.jpy, queueOf(p.storage)[0].payment.rate], [24000, 111]);
  const q = phone({ fake: p.fake, storage: p.storage, me: "Aron" });
  await q.store.boot();
  await q.store.idle();
  assert.equal(p.fake.tables.Settlements.length, 1);
  const row = p.fake.tables.Settlements[0];
  assert.deepEqual([Number(row.cad), Number(row.jpy), Number(row.rate)], [216.22, 24000, 111]);
  assert.deepEqual(q.store.state.payments.map((x) => [x.cad, x.jpy, x.rate, "pending" in x]), [[216.22, 24000, 111, false]]);
  // Balances read cad only: as a plain C$216.22 stamp.
  const names = q.store.state.people.map((x) => x.name);
  const plain = q.store.state.payments.map((x) => ({ from: x.from, to: x.to, cad: x.cad }));
  assert.deepEqual(balances(names, q.store.state.expenses, q.store.state.payments), balances(names, q.store.state.expenses, plain));
});

test("#100: yen without a rate (or a rate without yen) is not sent: the stamp goes as dollars only", async () => {
  const p = phone({ seed: LODGE, me: "Aron" });
  await p.store.boot();
  p.store.addPayment({ from: "Aron", to: "Mika", cad: 25, jpy: 2775 });
  p.store.addPayment({ from: "Aron", to: "Mika", cad: 30, rate: 111 });
  await p.store.idle();
  const sentPays = p.net.sent.filter((b) => b.action === "addPayment").map((b) => b.args.payment);
  assert.deepEqual(sentPays.map((x) => ["jpy" in x, "rate" in x]), [[false, false], [false, false]]);
  assert.equal(p.fake.tables.Settlements.length, 2);
});

test("an undo from History whose reply is lost says it is checking and reloads on the next contact (N6)", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.store.updateExpense("seedexp004", { amount: 4500 });
  await p.store.idle();
  await p.store.loadHistory();
  const entry = p.store.state.history.entries.find((e) => e.ref === "seedexp004" && e.action === "edit");
  p.net.lose.add("undo");
  await p.store.undoEntry(entry.id);
  assert.equal(p.store.state.notice, UNCONFIRMED);
  p.net.lose.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, "seedexp004").amount, 4200, "the backend's undone line is shown");
});

// ---------- stops (Plan 2, Task 7) ----------

const SKY = { id: "stopAAAA0001", date: "2037-12-12", title: "Shibuya Sky", time: "14:00" };
const stopOf = (store, id) => byId(store.state.stops, id);
const stopRows = (fake) => fake.tables.Stops.length;

test("a stop: added, shown at once, confirmed, undone", async () => {
  const { store, fake } = phone({ seed: {} });
  await store.boot();
  const token = store.addStop({ date: "2037-12-12", title: "Shibuya Sky", time: "14:00" });
  assert.equal(store.state.stops.at(-1).pending, true);
  await store.idle();
  assert.equal(store.state.stops.at(-1).pending, undefined);
  assert.equal(fake.tables.Stops.length, 1);
  assert.deepEqual([store.state.lastChange.kind, store.state.lastChange.action], ["stop", "add"]);
  await store.undo(token);
  await store.idle();
  assert.equal(store.state.stops.at(-1).deleted, true);
  assert.equal(fake.tables.Stops.length, 1);
});

test("issue #126: a newer plan that cannot be saved keeps the older offline copy and says so until a save works; then the newer one is kept", async () => {
  const p = phone({ seed: { stops: [SKY] } });
  await p.store.boot();
  assert.equal(p.store.state.cacheStorageFailed, false);
  const cached = () => JSON.parse(p.storage.getItem("mat.cache")).data.stops.find((x) => x.id === SKY.id).time;
  assert.equal(cached(), "14:00");
  // Another phone moves the stop; this phone's storage is full for mat.cache.
  assert.equal((await p.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  const save = p.storage.setItem;
  p.storage.setItem = (key, value) => {
    if (key === "mat.cache") throw new Error("QuotaExceededError");
    save(key, value);
  };
  let told = 0;
  p.store.subscribe(() => told++);
  await p.store.checkRev();
  assert.equal(stopOf(p.store, SKY.id).time, "15:30", "the phone shows the newer plan");
  assert.equal(cached(), "14:00", "the older offline copy is kept");
  assert.equal(p.store.state.cacheStorageFailed, true, "and the phone knows it is out of date");
  // Still full: the check tries again and it stays so.
  await p.store.checkRev();
  assert.equal(p.store.state.cacheStorageFailed, true);
  // Storage works again: the next check saves the newer plan with no load needed, and says so.
  p.storage.setItem = save;
  const before = told;
  const loads = p.net.sent.filter((b) => b.action === "load").length;
  await p.store.checkRev();
  assert.equal(p.store.state.cacheStorageFailed, false);
  assert.equal(cached(), "15:30");
  assert.equal(p.net.sent.filter((b) => b.action === "load").length, loads, "no load was needed");
  assert.ok(told > before, "the views are told");
  // Reopened with no signal: the newer plan.
  const again = phone({ fake: p.fake, storage: p.storage });
  again.net.offline = true;
  await again.store.boot();
  assert.equal(stopOf(again.store, SKY.id).time, "15:30");
  assert.equal(again.store.state.cacheStorageFailed, false);
});

// Issue #126 review: the store's own helpers for these cases.
const cacheFull = (storage) => {
  const save = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === "mat.cache") throw new Error("QuotaExceededError");
    save(key, value);
  };
  return () => (storage.setItem = save);
};
const cachedStop = (storage, id) => {
  const c = JSON.parse(storage.getItem("mat.cache"));
  return { rev: c.rev, time: c.data.stops.find((x) => x.id === id).time };
};

test("issue #126 review I1: closed while the newer plan cannot be saved, reopened with no signal: the older copy, still said to be out of date; the mark goes only once a plan at least as new is saved", async () => {
  const p = phone({ seed: { stops: [SKY] } });
  await p.store.boot();
  assert.equal(p.storage.getItem("mat.cacheStale"), null);
  assert.equal((await p.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  const allow = cacheFull(p.storage);
  await p.store.checkRev();
  const failedRev = p.store.state.rev;
  assert.equal(stopOf(p.store, SKY.id).time, "15:30");
  assert.equal(p.storage.getItem("mat.cacheStale"), String(failedRev), "the failed revision is marked");
  const old = cachedStop(p.storage, SKY.id);
  assert.equal(old.time, "14:00");
  assert.ok(old.rev < failedRev);

  // Closed; opened again with no signal (storage still full).
  const off = phone({ fake: p.fake, storage: p.storage });
  off.net.offline = true;
  await off.store.boot();
  assert.equal(off.store.state.status, "ready");
  assert.equal(stopOf(off.store, SKY.id).time, "14:00", "the older copy is what this phone has");
  assert.equal(off.store.state.cacheStorageFailed, true, "and it says so");
  // Its checks never save the older copy as if it were the newer one, even once storage works.
  allow();
  await off.store.checkRev();
  await off.store.checkRev();
  assert.equal(off.store.state.cacheStorageFailed, true);
  assert.equal(p.storage.getItem("mat.cacheStale"), String(failedRev));
  assert.deepEqual(cachedStop(p.storage, SKY.id), old);

  // Signal back: the load brings the newer plan, it is saved, and the mark goes.
  off.net.offline = false;
  await off.store.checkRev();
  await off.store.idle();
  assert.equal(stopOf(off.store, SKY.id).time, "15:30");
  assert.equal(off.store.state.cacheStorageFailed, false);
  assert.equal(p.storage.getItem("mat.cacheStale"), null);
  assert.equal(cachedStop(p.storage, SKY.id).time, "15:30");
  const again = phone({ fake: p.fake, storage: p.storage });
  again.net.offline = true;
  await again.store.boot();
  assert.equal(again.store.state.cacheStorageFailed, false);
  assert.equal(stopOf(again.store, SKY.id).time, "15:30");
});

test("issue #126 review M1: two tabs: the retry never writes an older plan over a newer one the other tab saved", async () => {
  const a = phone({ seed: { stops: [SKY] } });
  await a.store.boot();
  // Tab A sees 15:30 and cannot save it.
  assert.equal((await a.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  const allow = cacheFull(a.storage);
  await a.store.checkRev();
  assert.equal(a.store.state.cacheStorageFailed, true);
  // Storage works again; tab B, on the same storage, loads 16:00 and saves it.
  allow();
  assert.equal((await a.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "16:00" } } })).ok, true);
  const b = phone({ fake: a.fake, storage: a.storage });
  await b.store.boot();
  await b.store.idle();
  assert.equal(cachedStop(a.storage, SKY.id).time, "16:00");
  assert.equal(a.storage.getItem("mat.cacheStale"), null, "B's save is newer than the one that failed");
  // Tab A's next check, with no signal: it does not put its 15:30 back.
  a.net.offline = true;
  await a.store.checkRev();
  assert.equal(cachedStop(a.storage, SKY.id).time, "16:00", "the newer plan stays");
  assert.equal(a.store.state.cacheStorageFailed, false, "the offline copy is newer than what failed here");
});

test("issue #126 review: a refused key takes the out-of-date mark with the trip", async () => {
  const p = phone({ seed: { stops: [SKY] } });
  await p.store.boot();
  assert.equal((await p.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  cacheFull(p.storage);
  await p.store.checkRev();
  assert.notEqual(p.storage.getItem("mat.cacheStale"), null);
  p.net.override = () => ({ ok: false, error: "bad_key", message: "test" });
  firstRefusedAgo(p.storage);
  await p.store.checkRev();
  assert.equal(p.store.state.keyRefused, true);
  assert.equal(p.store.state.cacheStorageFailed, false);
  assert.equal(p.storage.getItem("mat.cacheStale"), null);
});

// ---------- issue #133: a plan too big for localStorage is kept whole in IndexedDB ----------

// Enough of js/plankeep.js for the store: one record, in memory. Shared by
// two stores it is the phone's one database. fails: every put refused (full
// too); slow: puts wait for release(); silent: get answers null (IndexedDB
// did not answer in time, which the real keep turns into null).
function fakePlanKeep() {
  // rec: { rev, text } (js/plankeep.js keeps the revision beside the text).
  // A put asked while slow is true waits for release(); a drop asked while
  // holdDrop is true waits for releaseDrops(). put(text, rev) never replaces
  // a newer record ("newer"); drop(upTo) never deletes one newer than upTo.
  const k = {
    rec: null, puts: 0, drops: 0, wipes: [], restarts: 0, fails: false, silent: false, wiped: false, slow: false, waiting: [], holdDrop: false, dropWaiting: [],
    get text() { return k.rec ? k.rec.text : null; },
    release() { for (const r of k.waiting.splice(0)) r(); },
    releaseDrops() { for (const r of k.dropWaiting.splice(0)) r(); },
    async get() { return k.silent || k.wiped ? null : k.text; },
    async put(t, rev) {
      k.puts++;
      if (k.slow) await new Promise((r) => k.waiting.push(r));
      if (k.fails || k.wiped) return false;
      if (k.rec && typeof k.rec.rev === "number" && typeof rev === "number" && k.rec.rev > rev) return "newer";
      k.rec = { rev, text: t };
      return true;
    },
    async drop(upTo = Infinity) {
      k.drops++;
      if (k.holdDrop) await new Promise((r) => k.dropWaiting.push(r));
      if (k.wiped || !k.rec) return;
      if (typeof k.rec.rev === "number" && k.rec.rev > upTo) return;
      k.rec = null;
    },
    async wipe({ memoryOnly = false } = {}) { k.wipes.push(memoryOnly); k.wiped = true; if (!memoryOnly) k.rec = null; },
    restart() { k.restarts++; k.wiped = false; },
  };
  return k;
}
const keptPlan = (pk, id) => {
  const c = JSON.parse(pk.text);
  return { rev: c.rev, time: c.data.stops.find((x) => x.id === id).time };
};
const marker = (storage) => JSON.parse(storage.getItem("mat.cacheIn"));

test("issue #133: the plan does not fit in localStorage: kept whole in IndexedDB, a small mark says so, the older localStorage copy goes; ready, and it opens with no signal after a restart", async () => {
  const pk = fakePlanKeep();
  const p = phone({ seed: { stops: [SKY] }, planKeep: pk });
  await p.store.boot();
  await p.store.idle();
  assert.equal(pk.puts, 0, "a plan that fits never touches IndexedDB");
  assert.equal(p.storage.getItem("mat.cacheIn"), null);
  assert.equal((await p.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  cacheFull(p.storage);
  let told = 0;
  p.store.subscribe(() => told++);
  await p.store.checkRev();
  await p.store.idle();
  const rev = p.store.state.rev;
  assert.deepEqual(keptPlan(pk, SKY.id), { rev, time: "15:30" });
  assert.deepEqual(marker(p.storage), { in: "idb", rev });
  assert.equal(p.storage.getItem("mat.cache"), null, "the stale localStorage copy is removed");
  assert.equal(p.storage.getItem("mat.cacheStale"), null);
  assert.equal(p.store.state.cacheStorageFailed, false, "ready: the newest plan is saved");
  assert.ok(told > 0);
  // Restarted with no signal (localStorage still full): the plan from IndexedDB.
  const off = phone({ fake: p.fake, storage: p.storage, planKeep: pk });
  off.net.offline = true;
  await off.store.boot();
  assert.equal(off.store.state.status, "ready");
  assert.equal(stopOf(off.store, SKY.id).time, "15:30");
  assert.equal(off.store.state.rev, rev);
  assert.equal(off.store.state.cacheStorageFailed, false);
  // Its checks with no signal leave the plan where it is.
  await off.store.checkRev();
  await off.store.idle();
  assert.deepEqual(keptPlan(pk, SKY.id), { rev, time: "15:30" });
});

test("issue #133: a later save that fits localStorage again goes back there; the mark and the IndexedDB copy go", async () => {
  const pk = fakePlanKeep();
  const p = phone({ seed: { stops: [SKY] }, planKeep: pk });
  await p.store.boot();
  assert.equal((await p.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  const allow = cacheFull(p.storage);
  await p.store.checkRev();
  await p.store.idle();
  assert.notEqual(pk.text, null);
  allow();
  assert.equal((await p.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "16:00" } } })).ok, true);
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(cachedStop(p.storage, SKY.id).time, "16:00");
  assert.equal(p.storage.getItem("mat.cacheIn"), null);
  assert.equal(pk.text, null, "the IndexedDB copy is removed");
  assert.equal(p.store.state.cacheStorageFailed, false);
  const off = phone({ fake: p.fake, storage: p.storage, planKeep: pk });
  off.net.offline = true;
  await off.store.boot();
  assert.equal(stopOf(off.store, SKY.id).time, "16:00");
});

test("issue #133: after a restart from the IndexedDB copy, a save that fits again removes it", async () => {
  const pk = fakePlanKeep();
  const p = phone({ seed: { stops: [SKY] }, planKeep: pk });
  await p.store.boot();
  assert.equal((await p.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  const allow = cacheFull(p.storage);
  await p.store.checkRev();
  await p.store.idle();
  assert.notEqual(pk.text, null);
  allow();
  const again = phone({ fake: p.fake, storage: p.storage, planKeep: pk });
  await again.store.boot();
  await again.store.idle();
  assert.equal(cachedStop(p.storage, SKY.id).time, "15:30");
  assert.equal(p.storage.getItem("mat.cacheIn"), null);
  assert.equal(pk.text, null);
});

test("issue #133: neither localStorage nor IndexedDB can take the plan: the older copy stays, honestly not ready (#126), and the mark is kept", async () => {
  const pk = fakePlanKeep();
  pk.fails = true;
  const p = phone({ seed: { stops: [SKY] }, planKeep: pk });
  await p.store.boot();
  assert.equal((await p.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  cacheFull(p.storage);
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(p.store.state.cacheStorageFailed, true);
  assert.equal(cachedStop(p.storage, SKY.id).time, "14:00", "the older copy is kept");
  assert.equal(p.storage.getItem("mat.cacheIn"), null);
  assert.equal(p.storage.getItem("mat.cacheStale"), String(p.store.state.rev));
  // IndexedDB takes it on a later check: ready.
  pk.fails = false;
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(p.store.state.cacheStorageFailed, false);
  assert.equal(keptPlan(pk, SKY.id).time, "15:30");
  assert.equal(p.storage.getItem("mat.cacheStale"), null);
  assert.equal(p.storage.getItem("mat.cache"), null);
});

test("issue #133: at a start with no signal, IndexedDB not answering: as today, no plan (or an older one, honestly not ready)", async () => {
  const pk = fakePlanKeep();
  const p = phone({ seed: { stops: [SKY] }, planKeep: pk });
  await p.store.boot();
  assert.equal((await p.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  cacheFull(p.storage);
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(p.storage.getItem("mat.cache"), null);
  pk.silent = true;
  const off = phone({ fake: p.fake, storage: p.storage, planKeep: pk });
  off.net.offline = true;
  await off.store.boot();
  assert.equal(off.store.state.status, "nokey", "no plan to show");
  assert.deepEqual(off.store.state.stops, []);
  assert.equal(off.storage.getItem("mat.cacheIn") !== null, true, "nothing is written or removed for it");
  // An older localStorage copy beside a newer mark: shown, and said to be older.
  const older = JSON.stringify({ data: JSON.parse(pk.text).data, rev: marker(p.storage).rev - 1, loadedAt: NOW });
  p.storage.map.set("mat.cache", older);
  const off2 = phone({ fake: p.fake, storage: p.storage, planKeep: pk });
  off2.net.offline = true;
  await off2.store.boot();
  assert.equal(off2.store.state.status, "ready");
  assert.equal(off2.store.state.cacheStorageFailed, true);
});

test("issue #133: a save to IndexedDB still on its way when a newer plan fits localStorage changes nothing after it; its copy is removed", async () => {
  const pk = fakePlanKeep();
  const p = phone({ seed: { stops: [SKY] }, planKeep: pk });
  await p.store.boot();
  assert.equal((await p.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  const allow = cacheFull(p.storage);
  pk.slow = true;
  await p.store.checkRev();
  allow();
  pk.slow = false;
  assert.equal((await p.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "16:00" } } })).ok, true);
  await p.store.checkRev();
  pk.release();
  await p.store.idle();
  assert.equal(cachedStop(p.storage, SKY.id).time, "16:00", "the newer localStorage copy stays");
  assert.equal(p.storage.getItem("mat.cacheIn"), null, "no mark for the older save");
  assert.equal(pk.text, null, "its copy is removed");
  assert.equal(p.store.state.cacheStorageFailed, false);
});

test("issue #133: a refused key and Forget delete the IndexedDB plan with the mark; nothing of the plan is left", async () => {
  for (const how of ["refused", "forget"]) {
    const pk = fakePlanKeep();
    const p = phone({ seed: { stops: [SKY] }, planKeep: pk });
    await p.store.boot();
    assert.equal((await p.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
    cacheFull(p.storage);
    await p.store.checkRev();
    await p.store.idle();
    assert.notEqual(pk.text, null);
    const before = pk.wipes.length;
    if (how === "refused") {
      p.net.override = () => ({ ok: false, error: "bad_key", message: "test" });
      firstRefusedAgo(p.storage);
      await p.store.checkRev();
      assert.equal(p.store.state.keyRefused, true);
    } else p.store.forgot();
    await p.store.idle();
    assert.deepEqual(pk.wipes.slice(before), [false], how);
    assert.equal(pk.text, null, how);
    assert.equal(p.storage.getItem("mat.cacheIn"), null, how);
    assert.equal(p.storage.getItem("mat.cache"), null, how);
  }
});

test("issue #133: a wipe while the save to IndexedDB is on its way: no mark is written after it", async () => {
  const pk = fakePlanKeep();
  const p = phone({ seed: { stops: [SKY] }, planKeep: pk });
  await p.store.boot();
  assert.equal((await p.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  cacheFull(p.storage);
  pk.slow = true;
  await p.store.checkRev();
  p.store.forgot();
  pk.release();
  await p.store.idle();
  assert.equal(p.storage.getItem("mat.cacheIn"), null);
  assert.equal(pk.text, null);
});

test("issue #133: two tabs: a wipe heard from another tab is memory only (the plan keep's connection closed, nothing deleted by this tab); a start with the plan in IndexedDB picks it up from the mark", async () => {
  const c = twoCopies();
  const pk = fakePlanKeep();
  const one = phone({ storage: c.a, seed: { stops: [SKY] }, planKeep: pk });
  await one.store.boot();
  assert.equal((await one.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  cacheFull(c.a);
  await one.store.checkRev();
  await one.store.idle();
  assert.equal(keptPlan(pk, SKY.id).time, "15:30");
  c.deliver("b", null);
  // Tab 2 opens (no signal) on the same storage: the plan from IndexedDB.
  const two = phone({ fake: one.fake, storage: c.b, planKeep: pk });
  two.net.offline = true;
  await two.store.boot();
  assert.equal(stopOf(two.store, SKY.id).time, "15:30");
  // Tab 1 forgets; tab 2 hears it.
  one.store.forgot();
  await one.store.idle();
  const before = pk.wipes.length;
  c.deliver("b", two.store);
  await two.store.idle();
  assert.equal(two.store.state.status, "nokey");
  assert.deepEqual(pk.wipes.slice(before), [true], "tab 2 only lets go");
  assert.deepEqual([...c.b.map.keys()].filter((k) => k.startsWith("mat.")), []);
});

test("issue #133: two tabs: a newer plan the other tab saved in IndexedDB clears this tab's out-of-date state when the mark changes", async () => {
  const c = twoCopies();
  const pk = fakePlanKeep();
  const one = phone({ storage: c.a, seed: { stops: [SKY] }, planKeep: pk });
  await one.store.boot();
  c.deliver("b", null);
  const two = phone({ fake: one.fake, storage: c.b, planKeep: pk });
  await two.store.boot();
  c.deliver("a", one.store);
  assert.equal((await one.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  cacheFull(c.a);
  cacheFull(c.b);
  // Tab 2 cannot save anywhere (IndexedDB refusing for now).
  pk.fails = true;
  await two.store.checkRev();
  await two.store.idle();
  assert.equal(two.store.state.cacheStorageFailed, true);
  // IndexedDB works again; tab 1 loads a newer plan and keeps it there.
  pk.fails = false;
  assert.equal((await one.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "16:00" } } })).ok, true);
  await one.store.checkRev();
  await one.store.idle();
  assert.equal(keptPlan(pk, SKY.id).time, "16:00");
  const puts = pk.puts;
  let told = 0;
  two.store.subscribe(() => told++);
  c.deliver("b", two.store);
  await two.store.idle();
  assert.equal(two.store.state.cacheStorageFailed, false, "what is saved is newer than what failed here");
  assert.ok(told > 0);
  assert.equal(pk.puts, puts, "nothing written over it");
  assert.equal(keptPlan(pk, SKY.id).time, "16:00");
});

test("issue #133: a start with no key, and a new start, use the plan keep as the ticket keep does", async () => {
  const pk = fakePlanKeep();
  const storage = memStorage({});
  const p = phone({ storage, planKeep: pk });
  await p.store.boot();
  assert.equal(p.store.state.status, "nokey");
  storage.setItem("mat.key", KEY);
  await p.store.boot();
  assert.ok(pk.restarts >= 1, "a start with a key makes it usable again");
});

// #133 fix round 1: the reviewer's cases (issue133-review.md).
async function stopAt(fake, time) {
  assert.equal((await fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time } } })).ok, true);
}

test("issue #133 review I1: two tabs, the older tab's IndexedDB save lands last: it never replaces the newer plan or lowers the mark; a restart with no signal opens the newer plan", async () => {
  const pk = fakePlanKeep();
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const one = phone({ seed: { stops: [SKY] }, storage, planKeep: pk });
  await one.store.boot();
  const two = phone({ fake: one.fake, storage, planKeep: pk });
  await two.store.boot();
  cacheFull(storage);
  await stopAt(one.fake, "15:30");
  pk.slow = true;
  await two.store.checkRev(); // tab 2 loads 15:30; its save to IndexedDB is slow
  pk.slow = false;
  const older = two.store.state.rev;
  await stopAt(one.fake, "16:00");
  await one.store.checkRev();
  await one.store.idle();
  const newer = one.store.state.rev;
  assert.ok(newer > older);
  assert.deepEqual(marker(storage), { in: "idb", rev: newer });
  pk.release(); // tab 2's older save lands now
  await two.store.idle();
  await one.store.idle();
  assert.deepEqual(keptPlan(pk, SKY.id), { rev: newer, time: "16:00" }, "the newer plan stays");
  assert.deepEqual(marker(storage), { in: "idb", rev: newer }, "the mark never goes down");
  assert.equal(one.store.state.cacheStorageFailed, false);
  const off = phone({ fake: one.fake, storage, planKeep: pk });
  off.net.offline = true;
  await off.store.boot();
  assert.equal(stopOf(off.store, SKY.id).time, "16:00");
  assert.equal(off.store.state.cacheStorageFailed, false);
});

test("issue #133 review I1: another tab's mark lower than the plan this tab shows says this tab's plan is not the saved one", async () => {
  const c = twoCopies();
  const pk = fakePlanKeep();
  const one = phone({ storage: c.a, seed: { stops: [SKY] }, planKeep: pk });
  await one.store.boot();
  c.deliver("b", null);
  const two = phone({ fake: one.fake, storage: c.b, planKeep: pk });
  await two.store.boot();
  c.deliver("a", one.store);
  await stopAt(one.fake, "15:30");
  await two.store.checkRev();
  await two.store.idle();
  c.deliver("a", one.store);
  assert.equal(two.store.state.cacheStorageFailed, false);
  // A mark at an older revision arrives (another tab that had not loaded yet).
  c.a.setItem("mat.cacheIn", JSON.stringify({ in: "idb", rev: two.store.state.rev - 1 }));
  c.deliver("b", two.store);
  assert.equal(two.store.state.cacheStorageFailed, true);
});

test("issue #133 review I1: a tab whose load brings an older plan never saves it over a newer one another tab kept in IndexedDB, even where it fits", async () => {
  const pk = fakePlanKeep();
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const one = phone({ seed: { stops: [SKY] }, storage, planKeep: pk });
  await one.store.boot();
  const two = phone({ fake: one.fake, storage, planKeep: pk });
  await two.store.boot();
  await stopAt(one.fake, "15:30");
  // Tab 2's load of 15:30 is answered late.
  const late = two.net.hold("load");
  const loading = two.store.refresh();
  await until(() => two.net.sent.some((b) => b.action === "load" && two.net.holds.some((h) => h.used)));
  // Meanwhile tab 1 loads 16:00, which does not fit: kept in IndexedDB.
  const allow = cacheFull(storage);
  await stopAt(one.fake, "16:00");
  await one.store.checkRev();
  await one.store.idle();
  const newer = one.store.state.rev;
  allow(); // tab 2's plan would fit
  late();
  await loading;
  await two.store.idle();
  assert.ok(two.store.state.rev < newer);
  assert.deepEqual(marker(storage), { in: "idb", rev: newer }, "the mark stays");
  assert.equal(storage.getItem("mat.cache"), null, "the older plan is not saved");
  assert.equal(keptPlan(pk, SKY.id).time, "16:00");
});

test("issue #133 review I2: two tabs at one revision, one fits localStorage again while the other's IndexedDB save lands: the plan stays saved somewhere, and Ready is never said over nothing", async () => {
  const pk = fakePlanKeep();
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const one = phone({ seed: { stops: [SKY] }, storage, planKeep: pk });
  await one.store.boot();
  const two = phone({ fake: one.fake, storage, planKeep: pk });
  await two.store.boot();
  const allow = cacheFull(storage);
  await stopAt(one.fake, "15:30");
  await one.store.checkRev();
  await one.store.idle();
  const rev = one.store.state.rev;
  assert.deepEqual(marker(storage), { in: "idb", rev });
  pk.slow = true;
  await two.store.checkRev(); // the same revision; its IndexedDB save is slow
  pk.slow = false;
  assert.equal(two.store.state.rev, rev);
  // Tab 1 fits localStorage again (a load at the same revision): the mark goes, its drop waits.
  allow();
  pk.holdDrop = true;
  await one.store.refresh();
  assert.equal(storage.getItem("mat.cacheIn"), null);
  cacheFull(storage);
  pk.release(); // tab 2's save lands
  await new Promise((r) => setTimeout(r, 0));
  pk.holdDrop = false;
  pk.releaseDrops();
  await two.store.idle();
  await one.store.idle();
  const mark = storage.getItem("mat.cacheIn");
  const local = storage.getItem("mat.cache");
  assert.ok(local !== null || (mark !== null && pk.text !== null), "the plan is saved in one place or the other");
  if (mark !== null) assert.equal(JSON.parse(pk.text).rev, JSON.parse(mark).rev, "a mark points at the plan it names");
  const off = phone({ fake: one.fake, storage, planKeep: pk });
  off.net.offline = true;
  await off.store.boot();
  assert.equal(off.store.state.status, "ready");
  assert.equal(stopOf(off.store, SKY.id).time, "15:30");
});

test("issue #133 review I2: a drop asked when the plan fitted never deletes a plan another tab marked since", async () => {
  const pk = fakePlanKeep();
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const one = phone({ seed: { stops: [SKY] }, storage, planKeep: pk });
  await one.store.boot();
  const two = phone({ fake: one.fake, storage, planKeep: pk });
  await two.store.boot();
  const allow = cacheFull(storage);
  await stopAt(one.fake, "15:30");
  await one.store.checkRev();
  await one.store.idle();
  // Tab 1 fits again; its drop waits.
  allow();
  pk.holdDrop = true;
  await one.store.refresh();
  // Tab 2 loads a newer plan that does not fit: kept in IndexedDB and marked.
  cacheFull(storage);
  await stopAt(one.fake, "16:00");
  await two.store.checkRev();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(marker(storage).rev, two.store.state.rev);
  pk.holdDrop = false;
  pk.releaseDrops();
  await one.store.idle();
  await two.store.idle();
  assert.equal(keptPlan(pk, SKY.id).time, "16:00", "tab 1's drop leaves it");
  const off = phone({ fake: one.fake, storage, planKeep: pk });
  off.net.offline = true;
  await off.store.boot();
  assert.equal(stopOf(off.store, SKY.id).time, "16:00");
});

test("issue #133 review M1: a record older than the mark opens honestly as older", async () => {
  const pk = fakePlanKeep();
  const p = phone({ seed: { stops: [SKY] }, planKeep: pk });
  await p.store.boot();
  const plain = p.storage.getItem("mat.cache");
  await stopAt(p.fake, "15:30");
  cacheFull(p.storage);
  await p.store.checkRev();
  await p.store.idle();
  const rev = p.store.state.rev;
  assert.deepEqual(marker(p.storage), { in: "idb", rev });
  pk.rec = { rev: JSON.parse(plain).rev, text: plain }; // the older plan, under the newer mark
  const off = phone({ fake: p.fake, storage: p.storage, planKeep: pk });
  off.net.offline = true;
  await off.store.boot();
  assert.equal(off.store.state.status, "ready");
  assert.equal(stopOf(off.store, SKY.id).time, "14:00");
  assert.equal(off.store.state.cacheStorageFailed, true, "not ready: the newest plan is not what opened");
});

test("issue #133 review M3: a start with a key and nothing saved, and nothing tried, deletes a plan database left behind; one with a save under way does not", async () => {
  const pk = fakePlanKeep();
  pk.rec = { rev: 3, text: "{}" }; // left behind by a tab that wrote after a Forget elsewhere
  const p = phone({ seed: { stops: [SKY] }, planKeep: pk, storage: memStorage({ "mat.key": KEY, "mat.me": "Mika" }) });
  p.net.offline = true;
  await p.store.boot();
  assert.deepEqual(pk.wipes, [false]);
  assert.equal(pk.text, null);
  assert.equal(pk.wiped, false, "usable again for this start");
  // Another tab's first save is on its way (its failed-save mark is there): left alone.
  const pk2 = fakePlanKeep();
  const q = phone({ seed: { stops: [SKY] }, planKeep: pk2, storage: memStorage({ "mat.key": KEY, "mat.me": "Mika", "mat.cacheStale": "3" }) });
  q.net.offline = true;
  await q.store.boot();
  assert.deepEqual(pk2.wipes, []);
});

test("issue #133 review M4: an address link for another person, whose plan cannot be saved anywhere: the previous person's saved plan is not left to open in either place", async () => {
  for (const where of ["mat.cache", "IndexedDB"]) {
    const pk = fakePlanKeep();
    const fake = createFakeBackend({ ...SEED, stops: [SKY] });
    const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
    const p = phone({ fake, storage, planKeep: pk });
    if (where === "IndexedDB") cacheFull(storage);
    await p.store.boot();
    await p.store.idle();
    assert.ok(storage.getItem("mat.cache") !== null || storage.getItem("mat.cacheIn") !== null, where);
    // Aron's own link arrives in the address; nothing can be saved now.
    cacheFull(storage);
    pk.fails = true;
    const aron = fake.personKey("Aron");
    const q = phone({ fake, storage, planKeep: pk });
    await q.store.boot({ candidate: aron });
    await q.store.idle();
    assert.equal(storage.getItem("mat.key"), aron, where);
    assert.equal(q.store.state.me, "Aron", where);
    assert.equal(storage.getItem("mat.cache"), null, where + ": no previous plan in mat.cache");
    assert.equal(storage.getItem("mat.cacheIn"), null, where + ": no mark to the previous plan");
    const off = phone({ fake, storage, planKeep: pk });
    off.net.offline = true;
    await off.store.boot();
    assert.notEqual(off.store.state.me, "Mika", where + ": never opened as the previous person");
    assert.equal(off.store.state.status, "nokey", where);
  }
});

test("a stop added with no Japanese holds both as \"\" at once (STOP_BLANK, #95)", async () => {
  const { store } = phone({ seed: {} });
  await store.boot();
  store.addStop({ date: "2037-12-12", title: "Shibuya Sky" });
  const shown = store.state.stops.at(-1);
  assert.deepEqual([shown.nameJp, shown.addressJp], ["", ""]);
  await store.idle();
  const saved = store.state.stops.at(-1);
  assert.deepEqual([saved.nameJp, saved.addressJp, saved.pending], ["", "", undefined]);
});

test("a stop edit the phone knows never left is rolled back and said not saved; nothing is queued", async () => {
  const { store, net, storage } = phone({ seed: { stops: [SKY] } });
  await store.boot();
  net.knownOffline = true;
  store.updateStop(SKY.id, { time: "15:30" });
  await store.idle();
  assert.equal(store.state.stops[0].time, "14:00");
  assert.equal(store.state.notice, "No signal. That wasn’t saved.");
  assert.deepEqual(JSON.parse(storage.getItem("mat.queue") || "[]"), []);
});

test("a stop add whose reply is lost is not sent twice, and the next contact shows the truth", async () => {
  const { store, fake, net } = phone({ seed: {} });
  await store.boot();
  net.lose.add("addStop"); // the backend saves it; the reply never arrives
  store.addStop({ date: "2037-12-12", title: "Shibuya Sky" });
  await store.idle();
  assert.equal(store.state.notice, "Couldn’t confirm that. Checking…");
  net.lose.clear();
  await store.checkRev();
  await store.idle();
  assert.equal(store.state.stops.filter((s) => s.title === "Shibuya Sky" && !s.deleted).length, 1);
  assert.equal(fake.tables.Stops.length, 1);
  assert.equal(net.sent.filter((b) => b.action === "addStop").length, 1);
});

test("undo from History works on a stop and a day header", async () => {
  const { store, fake } = phone({ seed: { stops: [SKY] } });
  await store.boot();
  await backend(fake, "updateStop", { id: SKY.id, patch: { time: "15:30" } });
  await backend(fake, "setDay", { date: "2037-12-12", patch: { city: "Tokyo" } });
  await store.refresh();
  await store.loadHistory();
  const [day, stop] = store.state.history.entries;
  assert.equal(await store.undoEntry(stop.id), true);
  assert.equal(store.state.stops[0].time, "14:00");
  assert.equal(await store.undoEntry(day.id), true);
  assert.equal(store.state.days.find((d) => d.date === "2037-12-12").city, "");
});

test("a stop add whose reply is lost, then Undo: the backend ends with it removed, sent once, nothing queued", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  p.net.lose.add("addStop");
  const t = p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" });
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal(p.store.state.notice, UNCONFIRMED);
  assert.equal(stopOf(p.store, id).deleted, false, "the backend's truth is shown at once (it did land)");
  assert.deepEqual(queueOf(p.storage), [], "a stop add is never kept in mat.queue");
  p.net.lose.clear();
  p.store.clearNotice();
  await p.store.undo(t);
  await p.store.idle();
  assert.equal(stopRows(p.fake), 1);
  assert.equal(byId((await backend(p.fake)).stops, id).deleted, true);
  assert.equal(stopOf(p.store, id).deleted, true);
  assert.equal(sent(p.fake, "addStop"), 1, "never sent twice");
  assert.equal(sent(p.fake, "undo"), 1);
  assert.deepEqual([p.store.state.lastChange.kind, p.store.state.lastChange.action], ["stop", "undo"]);
  assert.equal(p.store.state.notice, null);
  assert.deepEqual(queueOf(p.storage), []);
});

test("a stop add whose reply is lost, then Undo with still no signal: it waits and finishes on the next contact", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  p.net.lose.add("addStop");
  const t = p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" });
  const id = idOf(p.store);
  await p.store.idle();
  p.net.lose.clear();
  p.net.offline = true;
  const before = p.store.state.lastChange.token;
  await p.store.undo(t);
  await p.store.idle();
  assert.equal(p.store.state.lastChange.token, before, "no Undone. while nothing has happened");
  assert.deepEqual(queueOf(p.storage), []);
  p.net.offline = false;
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).stops, id).deleted, true);
  assert.equal(stopOf(p.store, id).deleted, true);
  assert.equal(sent(p.fake, "addStop"), 1);
  assert.equal(p.store.state.lastChange.action, "undo");
});

test("a stop add that never reached the backend, then Undo: nothing is sent and it is gone", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  p.net.failing.add("addStop"); // dropped before the backend; the phone cannot know that
  const t = p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" });
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal(p.store.state.notice, UNCONFIRMED);
  p.net.failing.clear();
  p.store.clearNotice();
  await p.store.undo(t);
  await p.store.idle();
  assert.equal(stopRows(p.fake), 0);
  assert.equal(sent(p.fake, "undo"), 0);
  assert.equal(stopOf(p.store, id), undefined);
  assert.equal(p.store.state.lastChange.action, "undo");
  assert.equal(p.store.state.notice, null);
});

test("Undo of a stop add while it is still on its way: one stop on the backend, removed", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  const release = p.net.hold("addStop");
  const t = p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" });
  const id = idOf(p.store);
  const undone = p.store.undo(t);
  assert.equal(stopOf(p.store, id).deleted, true, "shown gone at once");
  release();
  await undone;
  await p.store.idle();
  assert.equal(stopRows(p.fake), 1);
  assert.equal(byId((await backend(p.fake)).stops, id).deleted, true);
  assert.equal(stopOf(p.store, id).deleted, true);
  assert.equal(sent(p.fake, "addStop"), 1);
});

test("a stop edit whose reply is lost: shown after contact, and Undo takes it back", async () => {
  const p = phone({ seed: { stops: [SKY] } });
  await p.store.boot();
  p.net.lose.add("updateStop");
  const t = p.store.updateStop(SKY.id, { time: "15:30", travelMin: 20 });
  await p.store.idle();
  assert.equal(p.store.state.notice, UNCONFIRMED);
  assert.equal(stopOf(p.store, SKY.id).time, "15:30", "the backend's truth is shown at once (it did land)");
  assert.deepEqual(queueOf(p.storage), []);
  p.net.lose.clear();
  p.store.clearNotice();
  await p.store.undo(t);
  await p.store.idle();
  const server = byId((await backend(p.fake)).stops, SKY.id);
  assert.deepEqual([server.time, server.travelMin], ["14:00", 0]);
  assert.deepEqual([stopOf(p.store, SKY.id).time, stopOf(p.store, SKY.id).travelMin], ["14:00", 0]);
  assert.equal(sent(p.fake, "updateStop"), 1);
  assert.equal(p.store.state.lastChange.action, "undo");
  assert.equal(p.store.state.notice, null);
});

test("a stop removed, undone from the bar, removed again and put back", async () => {
  const p = phone({ seed: { stops: [SKY] } });
  await p.store.boot();
  const t = p.store.deleteStop(SKY.id);
  assert.equal(stopOf(p.store, SKY.id).deleted, true, "shown removed at once");
  await p.store.idle();
  assert.deepEqual([p.store.state.lastChange.kind, p.store.state.lastChange.action], ["stop", "delete"]);
  assert.equal(byId((await backend(p.fake)).stops, SKY.id).deleted, true);
  await p.store.undo(t);
  await p.store.idle();
  assert.equal(byId((await backend(p.fake)).stops, SKY.id).deleted, false);
  assert.equal(stopOf(p.store, SKY.id).deleted, false);
  p.store.deleteStop(SKY.id);
  await p.store.idle();
  p.store.restoreStop(SKY.id);
  assert.equal(stopOf(p.store, SKY.id).deleted, false, "shown back at once");
  await p.store.idle();
  assert.deepEqual([p.store.state.lastChange.kind, p.store.state.lastChange.action], ["stop", "restore"]);
  assert.equal(byId((await backend(p.fake)).stops, SKY.id).deleted, false);
  assert.equal(stopRows(p.fake), 1);
  assert.deepEqual(queueOf(p.storage), []);
});

test("a stop removed and put back from History", async () => {
  const p = phone({ seed: { stops: [SKY] } });
  await p.store.boot();
  p.store.deleteStop(SKY.id);
  await p.store.idle();
  await p.store.loadHistory();
  const top = p.store.state.history.entries[0];
  assert.deepEqual([top.kind, top.action, top.canUndo], ["stop", "delete", true]);
  assert.equal(await p.store.undoEntry(top.id), true);
  assert.equal(stopOf(p.store, SKY.id).deleted, false);
  assert.deepEqual([p.store.state.lastChange.kind, p.store.state.lastChange.action], ["stop", "undo"]);
  assert.equal(byId((await backend(p.fake)).stops, SKY.id).deleted, false);
});

test("stop writes while the phone knows it has no signal: nothing sent, nothing queued, said not saved", async () => {
  const p = phone({ seed: { stops: [SKY] } });
  await p.store.boot();
  p.net.knownOffline = true;
  const before = p.net.sent.length;
  p.store.addStop({ date: "2037-12-12", title: "Tower Records" });
  await p.store.idle();
  assert.equal(p.store.state.notice, NOT_SAVED);
  assert.equal(p.store.state.stops.some((s) => s.title === "Tower Records"), false);
  p.store.clearNotice();
  p.store.deleteStop(SKY.id);
  await p.store.idle();
  assert.equal(p.store.state.notice, NOT_SAVED);
  assert.equal(stopOf(p.store, SKY.id).deleted, false);
  assert.equal(p.net.sent.length, before, "nothing left the phone");
  assert.deepEqual(queueOf(p.storage), []);
  assert.deepEqual(p.store.outbox(), { unsent: 0, waiting: 0 });
  // signal back: nothing is sent on contact either
  p.net.knownOffline = false;
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(sent(p.fake, "addStop") + sent(p.fake, "deleteStop"), 0);
  assert.equal(stopRows(p.fake), 1);
});

test("a stop in a saved queue from before a reload is never sent; the expense beside it still is", async () => {
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const stop = { id: "stopBBBB0001", date: "2037-12-12", title: "Tower Records", time: "", detail: "", gettingThere: "", travelMin: 0, fixed: false, place: "", signJp: "", booked: false, link: "", photo: "", note: "" };
  const expense = { id: "expQQQQ0001", ...draft() };
  storage.setItem("mat.queue", JSON.stringify([
    { stop, sent: true },
    { undo: true, kind: "stop", args: { stop }, logId: 1, actor: "Mika" },
    { expense, addedAt: "2037-12-11T03:00:00.000Z", rate: 111, addedBy: "Mika", failed: false, sent: false },
  ]));
  const p = phone({ seed: { stops: [SKY] }, storage });
  await p.store.boot();
  await p.store.idle();
  assert.equal(sent(p.fake, "addStop"), 0);
  assert.equal(sent(p.fake, "undo"), 0);
  assert.equal(sent(p.fake, "addExpense"), 1);
  assert.deepEqual(p.store.state.stops.map((s) => [s.id, s.deleted]), [[SKY.id, false]]);
  assert.equal(stopOf(p.store, SKY.id).deleted, false, "the logged add the queue named is not undone");
  assert.deepEqual(queueOf(p.storage), []);
});

test("a cache from before the plan existed still paints, and the load fills in the stops", async () => {
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const p0 = phone({ seed: { stops: [SKY] } });
  const data = (await backend(p0.fake)).valueOf();
  const old = { ...data };
  delete old.stops;
  delete old.stays;
  delete old.days;
  storage.setItem("mat.cache", JSON.stringify({ data: old, rev: 0, loadedAt: 1 }));
  const p = phone({ fake: p0.fake, storage });
  const hold = p.net.hold("load");
  const booting = p.store.boot();
  await until(() => p.store.state.status === "ready");
  assert.deepEqual(p.store.state.stops, []);
  hold();
  await booting;
  assert.equal(stopOf(p.store, SKY.id).title, "Shibuya Sky");
});

test("a cache in the real Plan 1 shape paints Days and the same money before the load lands (M4)", async () => {
  const plan = require("./fixtures/plan.json");
  const seedAll = { ...SEED, ...plan };
  const p0 = phone({ seed: seedAll });
  const old = await p0.fake.plan1Load();
  assert.equal("deleted" in old.data.stops[0], false, "Plan 1 stops have deletedAt, not deleted");
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  storage.setItem("mat.cache", JSON.stringify({ data: old.data, rev: old.rev, loadedAt: 1 }));
  const p = phone({ fake: p0.fake, storage });
  const hold = p.net.hold("load");
  const booting = p.store.boot();
  await until(() => p.store.state.status === "ready");
  const painted = p.store.state;
  assert.equal(painted.days.length, 11);
  assert.deepEqual(painted.stops.map((x) => x.title), plan.stops.map((x) => x.title));
  assert.equal(painted.stays[0].name, plan.stays[0].name);
  const money = (st) => JSON.stringify([balances(st.people.map((x) => x.name), st.expenses, st.payments), st.expenses.length, st.payments.length, st.setAside]);
  const before = money(painted);
  hold();
  await booting;
  await p.store.idle();
  assert.equal(money(p.store.state), before, "Money is the same once the load lands");
  assert.equal(p.store.state.stops.every((x) => x.deleted === false), true);
});

test("a stop write with no reply asks the backend at once, so the truth is back before anyone types it again", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  p.net.lose.add("addStop");
  p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" });
  const id = idOf(p.store);
  await p.store.idle();
  assert.equal(p.store.state.notice, UNCONFIRMED);
  assert.equal(stopOf(p.store, id).title, "Shibuya Sky", "shown again from the backend, without waiting for the 20-second check");
  assert.equal(sent(p.fake, "addStop"), 1, "the write itself is not sent again");
  assert.equal(sent(p.fake, "load"), 2, "one reload");
});

test("an expense edit with no reply still waits for the next contact (unchanged by the stop rule)", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.lose.add("updateExpense");
  p.store.updateExpense("seedexp004", { amount: 4500 });
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, "seedexp004").amount, 4200);
  assert.equal(sent(p.fake, "load"), 1, "only the boot load");
  assert.equal(sent(p.fake, "rev"), 1, "and the one confirming ask (no reply is not no signal on its own, 2026-12-06)");
});

// ---------- stop writes the stop sheet waits on (R36) ----------

// A write the caller waits on: it says nothing on the undo bar until it is
// saved, and store.outcome(token) says how it ended.
const QUIET = { quiet: true };
const dropDay = (fake, date) => {
  const i = fake.tables.Days.findIndex((r) => String(r.date).slice(0, 10) === date || (r.date instanceof Date && r.date.toISOString().slice(0, 10) === date));
  assert.ok(i >= 0, "the day is in the fake's Days tab");
  fake.tables.Days.splice(i, 1);
};

test("R36: a waited-on stop add says nothing until the reply, then is saved and on the bar", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  const release = p.net.hold("addStop");
  const t = p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" }, { ...QUIET, id: "stopWAIT0001" });
  let out = null;
  p.store.outcome(t).then((o) => { out = o; });
  await until(() => p.net.sent.some((b) => b.action === "addStop"));
  assert.equal(out, null, "no outcome before the reply");
  assert.equal(p.store.state.lastChange, null, "nothing on the bar while it waits");
  release();
  await until(() => out);
  assert.equal(out.saved, true);
  assert.equal(out.item.id, "stopWAIT0001");
  assert.deepEqual([p.store.state.lastChange.action, p.store.state.lastChange.kind, p.store.state.lastChange.canUndo], ["add", "stop", true]);
  assert.equal(p.store.state.lastChange.token, t);
  assert.equal(stopRows(p.fake), 1);
});

test("R36: a waited-on stop add refused by the backend comes back with its reason; no notice, nothing stored", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  dropDay(p.fake, "2037-12-12");
  const t = p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" }, { ...QUIET, id: "stopWAIT0002" });
  const out = await p.store.outcome(t);
  await p.store.idle();
  assert.deepEqual(out, { saved: false, reason: "refused", message: "Pick a day of the trip." });
  assert.equal(p.store.state.notice, null);
  assert.equal(p.store.state.lastChange, null);
  assert.equal(stopRows(p.fake), 0);
  assert.equal(stopOf(p.store, "stopWAIT0002"), undefined);
});

test("R36: a waited-on stop add with no reply that did land: unsure first, then saved; one stop", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  p.net.lose.add("addStop");
  let unsureAt = null;
  const t = p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" }, { ...QUIET, id: "stopWAIT0003", onUnsure: () => { unsureAt = sent(p.fake, "load"); } });
  const out = await p.store.outcome(t);
  await p.store.idle();
  assert.equal(unsureAt, 1, "told it is unsure before the check");
  assert.equal(out.saved, true);
  assert.equal(out.item.title, "Shibuya Sky");
  assert.equal(p.store.state.notice, null);
  assert.equal(p.store.state.lastChange.action, "add");
  assert.equal(stopOf(p.store, "stopWAIT0003").title, "Shibuya Sky");
  assert.equal(stopRows(p.fake), 1);
  assert.equal(sent(p.fake, "addStop"), 1);
});

test("R36: a waited-on stop add that never landed is not saved; a retry with the same id makes exactly one stop", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  p.net.failing.add("addStop");
  const first = await p.store.outcome(p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" }, { ...QUIET, id: "stopWAIT0004" }));
  assert.deepEqual(first, { saved: false, reason: "notLanded" });
  assert.equal(p.store.state.notice, null);
  assert.equal(stopOf(p.store, "stopWAIT0004"), undefined);
  p.net.failing.clear();
  const again = await p.store.outcome(p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" }, { ...QUIET, id: "stopWAIT0004" }));
  await p.store.idle();
  assert.equal(again.saved, true);
  assert.equal(stopRows(p.fake), 1);
});

test("R36: a retry after 'not saved' when the first add landed late still makes one stop, and says what the backend has", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  p.net.failing.add("addStop");
  const first = await p.store.outcome(p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" }, { ...QUIET, id: "stopWAIT0005" }));
  assert.equal(first.reason, "notLanded");
  // The first request reaches the backend after the check.
  await backend(p.fake, "addStop", { stop: { id: "stopWAIT0005", date: "2037-12-12", title: "Shibuya Sky" } }, "Mika");
  p.net.failing.clear();
  const again = await p.store.outcome(p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky deck" }, { ...QUIET, id: "stopWAIT0005" }));
  await p.store.idle();
  assert.equal(again.saved, true);
  assert.equal(again.item.title, "Shibuya Sky", "the backend's own row, so the caller can see what differs");
  assert.equal(stopRows(p.fake), 1);
});

test("R36: a waited-on stop add the phone knows never left is not sent; no notice", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  p.net.knownOffline = true;
  const out = await p.store.outcome(p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" }, { ...QUIET, id: "stopWAIT0006" }));
  assert.deepEqual(out, { saved: false, reason: "notSent" });
  assert.equal(p.store.state.notice, null);
  assert.equal(sent(p.fake, "addStop"), 0);
});

test("R36: when the check itself cannot reach the backend, the outcome waits for the next contact", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  p.net.lose.add("addStop");
  p.net.failing.add("rev");
  p.net.failing.add("load");
  let out = null;
  let unsure = false;
  p.store.outcome(p.store.addStop({ date: "2037-12-12", title: "Shibuya Sky" }, { ...QUIET, id: "stopWAIT0007", onUnsure: () => { unsure = true; } })).then((o) => { out = o; });
  await p.store.idle();
  assert.equal(unsure, true);
  assert.equal(out, null, "still unknown");
  p.net.failing.clear();
  p.net.lose.clear();
  await p.store.checkRev();
  await until(() => out);
  assert.equal(out.saved, true);
  assert.equal(stopRows(p.fake), 1);
});

test("R36: a waited-on stop edit with no reply: landed is saved, not landed is not saved, and a retry saves it", async () => {
  const p = phone({ seed: { stops: [SKY] } });
  await p.store.boot();
  p.net.lose.add("updateStop");
  const landed = await p.store.outcome(p.store.updateStop(SKY.id, { time: "15:30" }, QUIET));
  assert.equal(landed.saved, true);
  assert.equal(landed.item.time, "15:30");
  assert.equal(p.store.state.notice, null);
  assert.equal(p.store.state.lastChange.action, "edit");
  p.net.lose.clear();
  p.net.failing.add("updateStop");
  const lost = await p.store.outcome(p.store.updateStop(SKY.id, { time: "16:00" }, QUIET));
  assert.deepEqual(lost, { saved: false, reason: "notLanded" });
  assert.equal(stopOf(p.store, SKY.id).time, "15:30", "the ticket shows what the backend has");
  p.net.failing.clear();
  const again = await p.store.outcome(p.store.updateStop(SKY.id, { time: "16:00" }, QUIET));
  await p.store.idle();
  assert.equal(again.saved, true);
  assert.equal(byId((await backend(p.fake)).stops, SKY.id).time, "16:00");
  assert.equal(stopRows(p.fake), 1);
});

test("R36: a waited-on stop edit refused by the backend comes back with its reason", async () => {
  const p = phone({ seed: { stops: [SKY] } });
  await p.store.boot();
  dropDay(p.fake, "2037-12-12");
  const out = await p.store.outcome(p.store.updateStop(SKY.id, { title: "Sky deck" }, QUIET));
  assert.deepEqual(out, { saved: false, reason: "refused", message: "Pick a day of the trip." });
  assert.equal(p.store.state.notice, null);
  assert.equal(stopOf(p.store, SKY.id).title, "Shibuya Sky");
});

// ---------- payments from the planner sheet (Task 12, R39) ----------
// Made-up planner rows and id.

const PLANNER_ID = "fakePlannerSheet_0123456789abcdefXYZ";
const PHEAD = ["payment_id", "date_paid", "payer", "description", "category", "vendor", "booking_ref", "amount", "currency", "amount_cad", "cad_is_exact", "split_between", "split_type", "status", "include_in_split", "source", "added_by", "notes"];
const prow = (o) => PHEAD.map((h) => (o[h] === undefined ? "" : o[h]));
const PX7 = { payment_id: "X7", date_paid: "2037-12-11", payer: "Mika", description: "Rail pass", category: "transport", vendor: "North Rail", booking_ref: "AB12", amount: 24750, currency: "JPY", amount_cad: 221.52, cad_is_exact: "yes", split_between: "Mika, Aron, Tess", split_type: "equal", include_in_split: "yes" };
const PQ3 = { ...PX7, payment_id: "Q3", description: "Noodle bar", amount_cad: "", amount: 3600, vendor: "Ramen Ya", booking_ref: "" };

test("syncPayments pulls, reloads so the lines are there, says what came in, and resolves with the counts", async () => {
  const p = phone({ seed: { ...SEED, planner: [PHEAD, prow(PX7), prow(PQ3), prow({ ...PX7, payment_id: "P5", split_type: "personal" })], plannerId: PLANNER_ID } });
  await p.store.boot();
  assert.equal(p.store.state.plannerLinked, true);
  const before = p.store.state.expenses.length;
  const r = await p.store.syncPayments();
  assert.deepEqual(r, { added: 2, changed: 0, same: 0, removed: 0, notCounted: [], problems: [{ id: "P5", message: "Only payments split equally can be brought in.", row: 4, what: "Rail pass" }], more: false, capped: false });
  assert.equal(p.store.state.notice, "Added 2 payments from the planner. 1 payment needs a look in the planner. See Settings for which.");
  assert.deepEqual(p.store.state.paymentProblems.list, [{ id: "P5", message: "Only payments split equally can be brought in.", row: 4, what: "Rail pass" }], "the list comes in with the reload");
  assert.equal(p.store.state.expenses.length, before + 2);
  assert.ok(p.store.state.expenses.some((e) => e.title === "Rail pass" && e.amount === 221.52 && !e.pending));
  assert.equal(p.net.sent.filter((b) => b.action === "syncPayments").length, 1);
  assert.equal(p.net.sent.filter((b) => b.action === "syncPayments")[0].actor, "Mika");
  assert.equal(JSON.stringify(p.storage.map.get("mat.cache")).includes(PLANNER_ID), false);

  await p.store.syncPayments();
  assert.equal(p.store.state.notice, "Nothing new in the planner. 1 payment needs a look in the planner. See Settings for which.");
});

test("syncPayments: each sentence it says", async () => {
  const cases = [
    [{ added: 0, changed: 0 }, "Nothing new in the planner."],
    [{ added: 1, changed: 0 }, "Added 1 payment from the planner."],
    [{ added: 3, changed: 0 }, "Added 3 payments from the planner."],
    [{ added: 0, changed: 1 }, "Changed 1 payment to match the planner."],
    [{ added: 0, changed: 4 }, "Changed 4 payments to match the planner."],
    [{ added: 2, changed: 1 }, "Added 2 and changed 1 to match the planner."],
    [{ added: 1, changed: 0, problems: [{ id: "", message: "x" }] }, "Added 1 payment from the planner. 1 payment needs a look in the planner. See Settings for which."],
    [{ added: 0, changed: 0, problems: [{ id: "a", message: "x" }, { id: "b", message: "y" }] }, "Nothing new in the planner. 2 payments need a look in the planner. See Settings for which."],
    [{ added: 10, changed: 0, more: true }, "Added 10 payments from the planner. More to bring in: tap Import again."],
    [{ added: 0, changed: 0, capped: true }, "Nothing new in the planner. Only the first 300 payments were read."],
    [{ added: 7, changed: 3, problems: [{ id: "a", message: "x" }], capped: true, more: true }, "Added 7 and changed 3 to match the planner. 1 payment needs a look in the planner. See Settings for which. Only the first 300 payments were read. More to bring in: tap Import again."],
  ];
  for (const [counts, said] of cases) {
    const p = phone({ seed: SEED });
    await p.store.boot();
    const data = { added: 0, changed: 0, same: 0, removed: 0, notCounted: [], problems: [], more: false, capped: false, ...counts };
    p.net.override = (b) => (b.action === "syncPayments" ? { ok: true, rev: 0, data } : null);
    const loads = p.net.sent.filter((b) => b.action === "load").length;
    assert.deepEqual(await p.store.syncPayments(), data);
    assert.equal(p.store.state.notice, said, JSON.stringify(counts));
    assert.equal(p.net.sent.filter((b) => b.action === "load").length, loads + 1, "it reloads");
  }
});

test("syncPayments with the phone known offline sends nothing and says No signal; a refusal shows the backend's sentence", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  assert.equal(p.store.state.plannerLinked, false);
  p.net.knownOffline = true;
  const sent = p.net.sent.length;
  assert.equal(await p.store.syncPayments(), null);
  assert.equal(p.net.sent.length, sent, "nothing sent");
  assert.equal(p.store.state.notice, "No signal. Try again.");

  p.net.knownOffline = false;
  assert.equal(await p.store.syncPayments(), null);
  assert.equal(p.store.state.notice, "No planner sheet is linked yet. Ask Mika to link it.");

  p.net.override = (b) => (b.action === "syncPayments" ? { ok: false, error: "planner_unreadable", message: "Couldn’t read the planner sheet. Ask Mika to check its permission." } : null);
  assert.equal(await p.store.syncPayments(), null);
  assert.equal(p.store.state.notice, "Couldn’t read the planner sheet. Ask Mika to check its permission.");

  // R40 fix 6: a tab the backend can't use is a refusal with its own sentence, not "nothing new".
  p.net.override = (b) => (b.action === "syncPayments" ? { ok: false, error: "planner_columns", message: "The planner’s Payments tab is missing the column amount_cad." } : null);
  assert.equal(await p.store.syncPayments(), null);
  assert.equal(p.store.state.notice, "The planner’s Payments tab is missing the column amount_cad.");
});

test("syncPayments with no reply says it couldn't confirm and the next contact reloads", async () => {
  const p = phone({ seed: { ...SEED, planner: [PHEAD, prow(PX7)], plannerId: PLANNER_ID } });
  await p.store.boot();
  p.net.lose.add("syncPayments");
  assert.equal(await p.store.syncPayments(), null);
  assert.equal(p.store.state.notice, "Couldn’t confirm that. Checking…");
  await p.store.checkRev();
  await p.store.idle();
  assert.ok(p.store.state.expenses.some((e) => e.title === "Rail pass"), "what landed shows after the next contact");
});

// ---------- "Before we go" (Task 20): the planner's Book Now list ----------

const BHEAD = ["#", "Item", "Book by", "Status", "Notes", "Booking link"];
const brow = (o) => BHEAD.map((h) => (o[h] === undefined ? "" : o[h]));
const CHEAD = ["#", "Date / time", "Agent / session", "Tab", "Cell(s)", "Item", "Old value", "New value", "Why", "Proof / source", "Verified?"];
function bookSeed(n = 3, over = {}) {
  const rows = [BHEAD];
  for (let i = 1; i <= n; i++) rows.push(brow({ "#": i, Item: "Made-up booking " + i, "Book by": "2037-12-0" + ((i % 9) + 1), Status: "Not booked" }));
  return { ...SEED, plannerId: PLANNER_ID, plannerTabs: { "Book Now": rows, "Change Log": [CHEAD] }, ...over };
}

test("syncTodos puts the list into state and asks again while the backend says more remain, at most 4 calls", async () => {
  const p = phone({ seed: bookSeed(17) });
  await p.store.boot();
  assert.deepEqual(p.store.state.todos, []);
  assert.equal(p.store.state.todosPulledAt, "");
  const r = await p.store.syncTodos();
  const calls = p.net.sent.filter((b) => b.action === "syncTodos");
  assert.deepEqual(calls.map((b) => b.args), [{ force: false }, { force: true }], "15 rows, then the 2 left");
  assert.equal(r.ok, true);
  assert.equal(r.more, false);
  assert.equal(p.store.state.todos.length, 17);
  assert.ok(p.store.state.todosPulledAt);
  assert.equal(r.pulledAt, p.store.state.todosPulledAt);
  assert.equal(JSON.parse(p.storage.map.get("mat.cache")).data.todos.length, 17, "kept in the cache");

  // A backend that always says more: four calls, then it stops and says so.
  p.net.override = (b) => (b.action === "syncTodos" ? { ok: true, rev: 0, data: { todos: [], pulledAt: "", more: true, problems: [] } } : null);
  const before = p.net.sent.length;
  const again = await p.store.syncTodos({ force: true });
  assert.equal(p.net.sent.length - before, 4);
  assert.equal(again.more, true);
  assert.ok(p.store.state.todosPulledAt, "an unfinished pull leaves the last fetched time");
});

test("syncTodos: quiet says nothing when it fails; otherwise the usual notice; never queued", async () => {
  const p = phone({ seed: bookSeed(2) });
  await p.store.boot();
  p.net.knownOffline = true;
  let r = await p.store.syncTodos({ quiet: true });
  assert.equal(r.ok, false);
  assert.equal(p.store.state.notice, null);
  r = await p.store.syncTodos();
  assert.equal(p.store.state.notice, "No signal. Try again.");
  p.net.knownOffline = false;
  p.store.clearNotice();
  p.net.override = (b) => (b.action === "syncTodos" ? { ok: false, error: "planner_unreadable", message: "Couldn’t read the planner sheet." } : null);
  r = await p.store.syncTodos();
  assert.equal(r.ok, false);
  assert.equal(r.message, "Couldn’t read the planner sheet.");
  assert.equal(p.store.state.notice, "Couldn’t read the planner sheet.");
});

test("tickTodo shows the tick at once, keeps what the backend saved, and Undo puts it back", async () => {
  const p = phone({ seed: bookSeed(2) });
  await p.store.boot();
  await p.store.syncTodos();
  const token = p.store.tickTodo("1");
  let t = byId(p.store.state.todos, "1");
  assert.equal(t.tickedBy, "Mika");
  assert.equal(t.done, true);
  assert.equal(t.pending, true);
  assert.equal(p.store.state.lastChange.kind, "todo");
  assert.equal(p.store.state.lastChange.action, "tick");
  await p.store.idle();
  t = byId(p.store.state.todos, "1");
  assert.equal(t.pending, undefined);
  assert.equal(t.status, "Booked", "the planner took it");
  assert.deepEqual(p.net.sent.filter((b) => b.action === "tickTodo").map((b) => b.args), [{ id: "1", item: "Made-up booking 1" }], "the item as shown goes with the #");

  await p.store.undo(token);
  await p.store.idle();
  t = byId(p.store.state.todos, "1");
  assert.equal(t.tickedBy, "");
  assert.equal(t.done, false);
});

test("tickTodo refused rolls back with the backend's sentence; offline it says not saved", async () => {
  const p = phone({ seed: bookSeed(2) });
  await p.store.boot();
  await p.store.syncTodos();
  await backend(p.fake, "tickTodo", { id: "2" }, "Aron"); // another phone ticked it first
  p.store.tickTodo("2");
  await p.store.idle();
  assert.equal(p.store.state.notice, "That one is already done.");
  assert.equal(byId(p.store.state.todos, "2").tickedBy, "", "rolled back to what this phone knew");

  p.store.clearNotice();
  p.net.knownOffline = true;
  p.store.tickTodo("1");
  await p.store.idle();
  assert.equal(p.store.state.notice, "No signal. That wasn’t saved.");
  assert.equal(byId(p.store.state.todos, "1").tickedBy, "");
  assert.equal(p.fake.tables.Todos.find((r) => r.id === "1").ticked_by, "");
});

// Issue #78: a tick on a list drawn before a pull put another item under that #.
test("issue 78: a tick on a stale list is refused, nothing is ticked or written, the phone says so plainly and fetches the list again", async () => {
  const at = { ms: NOW };
  const fake = createFakeBackend(bookSeed(3), { clock: () => new Date(at.ms).toISOString() });
  const p = phone({ fake, clock: () => at.ms });
  await p.store.boot();
  await p.store.syncTodos();
  // Mika renumbers his planner; another phone's pull brings it in. This phone has not looked since.
  fake.planner.tabs["Book Now"][2][1] = "Made-up renumbered item";
  at.ms += 60 * 1000;
  await backend(fake, "syncTodos", { force: true }, "Aron");
  assert.equal(fake.tables.Todos.find((r) => r.id === "2").item, "Made-up renumbered item", "the backend has the new item");
  assert.equal(byId(p.store.state.todos, "2").item, "Made-up booking 2", "the stale list");
  const loads = p.net.sent.filter((b) => b.action === "load").length;
  p.store.tickTodo("2");
  await p.store.idle();
  assert.deepEqual(p.net.sent.filter((b) => b.action === "tickTodo").map((b) => b.args), [{ id: "2", item: "Made-up booking 2" }]);
  assert.equal(p.store.state.notice, "That number is another item in the planner now, so nothing was ticked. Check the list again.");
  assert.equal(fake.tables.Todos.find((r) => r.id === "2").ticked_by, "", "nothing ticked");
  assert.deepEqual(fake.planner.writes, [], "nothing written to the planner");
  assert.ok(p.net.sent.filter((b) => b.action === "load").length > loads, "the list is fetched again");
  const t = byId(p.store.state.todos, "2");
  assert.deepEqual([t.item, t.tickedBy, t.done, t.pending], ["Made-up renumbered item", "", false, undefined], "redrawn with the item under #2 now, open");
  // Ticked again from the fresh list, it goes through.
  p.store.clearNotice();
  p.store.tickTodo("2");
  await p.store.idle();
  assert.equal(p.store.state.notice, null);
  assert.equal(fake.tables.Todos.find((r) => r.id === "2").ticked_by, "Mika");
  assert.equal(fake.tables.Todos.find((r) => r.id === "2").ticked_item, "Made-up renumbered item");
});

test("claimTodo: I’ll do it, take it over, hand it back, each with its own words on the undo bar", async () => {
  const p = phone({ seed: bookSeed(2) });
  await p.store.boot();
  await p.store.syncTodos();
  p.store.claimTodo("1", true);
  assert.equal(byId(p.store.state.todos, "1").claimedBy, "Mika");
  assert.equal(p.store.state.lastChange.action, "claim");
  await p.store.idle();
  p.store.claimTodo("1", false);
  assert.equal(byId(p.store.state.todos, "1").claimedBy, "");
  assert.equal(p.store.state.lastChange.action, "unclaim");
  await p.store.idle();
  await backend(p.fake, "claimTodo", { id: "2", on: true }, "Aron");
  await p.store.refresh();
  p.store.claimTodo("2", true);
  assert.equal(p.store.state.lastChange.action, "takeover");
  await p.store.idle();
  assert.equal(byId(p.store.state.todos, "2").claimedBy, "Mika");
  assert.deepEqual(p.net.sent.filter((b) => b.action === "claimTodo").map((b) => b.args), [{ id: "1", on: true }, { id: "1", on: false }, { id: "2", on: true }]);
});

test("syncTodos: when a later call of a long pull fails, what the earlier one brought in is kept, and the failure is said", async () => {
  const p = phone({ seed: bookSeed(2) });
  await p.store.boot();
  let calls = 0;
  p.net.override = (b) => {
    if (b.action !== "syncTodos") return null;
    calls += 1;
    p.net.failing.add("syncTodos"); // the next one has no signal
    return { ok: true, rev: 0, data: { todos: [{ id: "9", item: "Made-up first part", bookBy: "", status: "", note: "", link: "", claimedBy: "", tickedBy: "", tickedAt: "", done: false }], pulledAt: "", more: true, problems: [] } };
  };
  const r = await p.store.syncTodos({ force: true });
  assert.equal(calls, 1);
  assert.equal(r.ok, false);
  assert.deepEqual(p.store.state.todos.map((t) => t.id), ["9"], "the first answer is kept");
  assert.equal(p.store.state.notice, "Couldn’t confirm that. Checking…");
});

// ---------- payments pulled on their own (the owner, 2026-11-17) ----------
// autoPayments(): while the app is open, at most once every 10 minutes per
// phone, the planner's payments are asked for with { auto: true }. Quiet:
// it says something only when lines came in or changed.

const autoPhone = (over = {}) => {
  const at = { ms: NOW };
  const fake = createFakeBackend({ ...SEED, planner: [PHEAD, prow(PX7)], plannerId: PLANNER_ID, ...over }, { clock: () => new Date(at.ms).toISOString() });
  return { at, ...phone({ fake, clock: () => at.ms }) };
};
const autoCalls = (p) => p.net.sent.filter((b) => b.action === "syncPayments");

test("autoPayments: brings new planner payments in, says so, and the lines are on the receipt", async () => {
  const p = autoPhone();
  await p.store.boot();
  const r = await p.store.autoPayments();
  assert.equal(r.added, 1);
  assert.deepEqual(autoCalls(p).map((b) => b.args), [{ auto: true }]);
  assert.equal(p.store.state.notice, "Added 1 payment from the planner.");
  assert.ok(p.store.state.expenses.some((e) => e.title === "Rail pass"));
  assert.equal(p.store.state.paymentsPulledAt, new Date(NOW).toISOString(), "load carries when it last pulled");
});

test("paymentProblems arrives in state from load, and is empty when the backend has none", async () => {
  const none = phone({ seed: SEED });
  await none.store.boot();
  assert.deepEqual(none.store.state.paymentProblems, { at: "", list: [], more: 0 });
  const seeded = { at: "2037-12-12T01:00:00.000Z", list: [{ id: "Q1", message: "Why.", row: 9, what: "Thing" }], more: 2 };
  const p = phone({ seed: { ...SEED, paymentProblems: seeded } });
  await p.store.boot();
  assert.deepEqual(p.store.state.paymentProblems, seeded);
});

test("autoPayments: a pull with only problems raises no notice, but the list is brought up to date", async () => {
  const p = autoPhone({ planner: [PHEAD, prow({ ...PX7, split_type: "personal" })] });
  await p.store.boot();
  assert.deepEqual(p.store.state.paymentProblems.list, []);
  const loads = p.net.sent.filter((b) => b.action === "load").length;
  const r = await p.store.autoPayments();
  assert.equal(r.added, 0);
  assert.equal(r.problems.length, 1);
  assert.equal(p.store.state.notice, null, "no notice");
  assert.equal(p.net.sent.filter((b) => b.action === "load").length, loads + 1, "it reloads to get the list");
  assert.deepEqual(p.store.state.paymentProblems.list.map((x) => [x.id, x.row, x.what]), [["X7", 2, "Rail pass"]]);
  // The same problem on the next pull is not news: no reload.
  p.at.ms += 10 * 60 * 1000;
  const again = p.net.sent.filter((b) => b.action === "load").length;
  await p.store.autoPayments();
  assert.equal(p.net.sent.filter((b) => b.action === "load").length, again);
  assert.equal(p.store.state.notice, null);
});

test("autoPayments: sooner than 10 minutes after a pull sends nothing; at 10 minutes it asks again", async () => {
  const p = autoPhone();
  await p.store.boot();
  await p.store.autoPayments();
  p.at.ms += 9 * 60 * 1000;
  assert.equal(await p.store.autoPayments(), null);
  assert.equal(autoCalls(p).length, 1);
  p.at.ms += 60 * 1000;
  await p.store.autoPayments();
  assert.equal(autoCalls(p).length, 2);
});

test("autoPayments: nothing new is said nowhere and does not reload", async () => {
  const p = autoPhone({ planner: [PHEAD] });
  await p.store.boot();
  const loads = p.net.sent.filter((b) => b.action === "load").length;
  p.store.clearNotice && p.store.clearNotice();
  const before = p.store.state.notice;
  await p.store.autoPayments();
  assert.equal(autoCalls(p).length, 1);
  assert.equal(p.store.state.notice, before, "no notice");
  assert.equal(p.net.sent.filter((b) => b.action === "load").length, loads, "no reload");
});

test("autoPayments: another phone pulled a minute ago (load says so): this one waits", async () => {
  const p = autoPhone();
  await backend(p.fake, "syncPayments", {});
  p.at.ms += 60 * 1000;
  await p.store.boot();
  assert.equal(await p.store.autoPayments(), null);
  assert.equal(autoCalls(p).length, 0);
});

test("autoPayments: no planner linked, offline, or a refusal: nothing said", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  assert.equal(await p.store.autoPayments(), null);
  assert.equal(p.net.sent.filter((b) => b.action === "syncPayments").length, 0, "not linked: nothing sent");

  const q = autoPhone();
  await q.store.boot();
  const before = q.store.state.notice;
  q.net.knownOffline = true;
  assert.equal(await q.store.autoPayments(), null);
  assert.equal(autoCalls(q).length, 0, "offline: nothing sent");
  q.net.knownOffline = false;
  q.net.override = (b) => (b.action === "syncPayments" ? { ok: false, error: "planner_unreadable", message: "Couldn’t read the planner sheet." } : null);
  assert.equal(await q.store.autoPayments(), null);
  assert.equal(q.store.state.notice, before, "a refusal is not said");
});

test("autoPayments: one at a time", async () => {
  const p = autoPhone();
  await p.store.boot();
  const release = p.net.hold("syncPayments");
  const first = p.store.autoPayments();
  assert.equal(await p.store.autoPayments(), null, "a second call while one runs sends nothing");
  release();
  await first;
  assert.equal(autoCalls(p).length, 1);
});

test("autoPayments: never replaces a notice already showing (review, 2026-11-17)", async () => {
  const p = autoPhone();
  await p.store.boot();
  p.store.notify("No signal. That wasn’t saved.");
  const r = await p.store.autoPayments();
  assert.equal(r.added, 1);
  assert.equal(p.store.state.notice, "No signal. That wasn’t saved.");
  assert.ok(p.store.state.expenses.some((e) => e.title === "Rail pass"), "the line still came in");
});

// ---------- busy(): nothing may be dropped by a reload (review, 2026-11-17) ----------

test("busy: true while an edit is on its way, false once it has landed", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  assert.equal(p.store.busy(), false);
  const release = p.net.hold("updateExpense");
  const id = p.store.state.expenses[0].id;
  const saving = p.store.updateExpense(id, { note: "window seat" });
  assert.equal(p.store.busy(), true, "an edit is sending: the outbox does not count it, busy does");
  assert.equal(p.store.outbox().unsent, 0);
  release();
  await saving;
  await new Promise((r) => setImmediate(r)); // the chain lets go a tick after the write settles
  assert.equal(p.store.busy(), false);
});

test("loadHistory: a first-page load clears an error left by an earlier fetch", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  p.net.failing.add("history");
  await p.store.loadHistory();
  assert.equal(p.store.state.history.error, "network");
  p.net.failing.delete("history");
  const release = p.net.hold("history");
  const loading = p.store.loadHistory();
  assert.deepEqual([p.store.state.history.loading, p.store.state.history.error], [true, null], "no old error over a fresh load");
  release();
  await loading;
  assert.equal(p.store.state.history.error, null);
});

// ---------- the stamp book ----------

const SDEFS = [
  { id: "d1", date: "2030-01-05", name_ja: "試験", name_en: "Testville", place: "Test Hall", motif: "lantern", ink: "shu", shape: "round" },
  { id: "d2", date: "2030-01-06", name_ja: "二", name_en: "Second", place: "Second Place", motif: "tower", ink: "ai", shape: "square" },
  { id: "iss", date: "", name_ja: "発行", name_en: "Issued", place: "", motif: "crest", ink: "shu", shape: "round" },
];
// 10:00 in Japan on Jan 5 2030, inside d1's window.
const IN_D1 = Date.UTC(2030, 0, 5, 1);
const HOUR = 3600000;
const CLOSED_LINE = "That stamp’s day has closed.";

// One phone on a backend whose clock is the phone's (until clock.ms is moved).
function stampPhone({ ms = IN_D1, defs = SDEFS, fake, storage, me = "Mika", missingTabs } = {}) {
  const clock = { ms };
  const f = fake || createFakeBackend(missingTabs ? { missingTabs } : {}, { clock: () => new Date(clock.ms).toISOString() });
  if (!missingTabs && !fake) for (const d of defs) f.tables.StampDefs.push({ ...d });
  const p = phone({ fake: f, storage, me, clock: () => clock.ms });
  p.clock = clock;
  return p;
}
const mineOf = (p) => p.store.state.stamps.filter((s) => s.who === "Mika");

test("a press shows at once, flagged pending, and is the backend's stamp once it answers", async () => {
  const p = stampPhone();
  await p.store.boot();
  assert.deepEqual(p.store.state.stampDefs.map((d) => d.id), ["d1", "d2", "iss"]);
  const release = p.net.hold("pressStamp");
  const token = p.store.pressStamp("d1");
  assert.ok(token, "a token comes back");
  const now = mineOf(p);
  assert.equal(now.length, 1);
  assert.deepEqual([now[0].def, now[0].who, now[0].at, now[0].pending], ["d1", "Mika", new Date(IN_D1).toISOString(), true]);
  assert.ok(now[0].seed >= 1 && now[0].seed <= 4294967295);
  assert.equal(p.store.state.lastChange, null, "no undo bar line: a press is lifted from History");
  release();
  await p.store.idle();
  const after = mineOf(p);
  assert.deepEqual(after.map((s) => [s.def, "pending" in s]), [["d1", false]]);
  assert.equal(p.fake.tables.Stamps.length, 1);
  assert.equal(after[0].seed, p.fake.tables.Stamps[0].seed, "the backend's own stamp");
});

test("the seed the phone drew is the one that stays: the ink does not change when the answer lands", async () => {
  const p = stampPhone();
  await p.store.boot();
  p.store.pressStamp("d1");
  const local = mineOf(p)[0].seed;
  await p.store.idle();
  assert.equal(mineOf(p)[0].seed, local);
});

test("the backend's answer replaces whatever the phone showed (a different seed from the backend wins)", async () => {
  const p = stampPhone();
  await p.store.boot();
  p.net.override = (body) => (body.action === "pressStamp" ? { ok: true, rev: 99, data: { stamp: { def: "d1", who: "Mika", at: body.args.at, seed: 424242 }, logId: 5 } } : null);
  p.store.pressStamp("d1");
  await p.store.idle();
  assert.deepEqual(mineOf(p).map((s) => [s.seed, "pending" in s]), [[424242, false]]);
});

test("busy is true while a press is on its way, so the app does not reload under it; false when it has landed", async () => {
  const p = stampPhone();
  await p.store.boot();
  assert.equal(p.store.busy(), false);
  const release = p.net.hold("pressStamp");
  p.store.pressStamp("d1");
  assert.equal(p.store.busy(), true);
  assert.equal(p.store.outbox().unsent, 1, "and it counts as something still to send");
  release();
  await p.store.idle();
  await new Promise((r) => setImmediate(r));
  assert.equal(p.store.busy(), false);
  assert.equal(p.store.outbox().unsent, 0);
});

test("two fast taps are one press and one request", async () => {
  const p = stampPhone();
  await p.store.boot();
  const release = p.net.hold("pressStamp");
  assert.ok(p.store.pressStamp("d1"));
  assert.equal(p.store.pressStamp("d1"), null);
  release();
  await p.store.idle();
  assert.equal(p.store.pressStamp("d1"), null, "and not again once it is shown");
  assert.equal(p.net.sent.filter((b) => b.action === "pressStamp").length, 1);
  assert.equal(p.fake.tables.Stamps.length, 1);
});

test("nothing to press: an unknown stamp, or no one chosen yet", async () => {
  const p = stampPhone();
  await p.store.boot();
  assert.equal(p.store.pressStamp("nope"), null);
  const q = stampPhone({ me: null, fake: p.fake });
  await q.store.boot();
  assert.equal(q.store.pressStamp("d1"), null);
  assert.equal(p.net.sent.filter((b) => b.action === "pressStamp").length, 0);
});

test("a press made with no signal is kept on the phone, survives a reload, and is sent with the same time and seed when signal returns", async () => {
  const p = stampPhone();
  await p.store.boot();
  p.net.offline = true;
  p.store.pressStamp("d1");
  await p.store.idle();
  const first = mineOf(p)[0];
  assert.equal(first.pending, true, "still shown, not rolled back");
  assert.equal(p.fake.tables.Stamps.length, 0);
  assert.equal(p.store.outbox().waiting, 1);
  const kept = queueOf(p.storage);
  assert.equal(kept.length, 1);
  assert.deepEqual(Object.keys(kept[0].stamp).sort(), ["at", "def", "seed"]);
  assert.equal(JSON.stringify(kept).includes(KEY), false, "no key in the queue");

  // the phone is closed and opened again, still with no signal
  const again = stampPhone({ fake: p.fake, storage: p.storage });
  again.clock.ms = p.clock.ms + 5000;
  again.net.offline = true;
  await again.store.boot();
  assert.deepEqual(mineOf(again).map((s) => [s.def, s.seed, s.pending]), [["d1", first.seed, true]], "back on the book after a reload");

  // signal returns: it goes, as it was pressed
  again.net.offline = false;
  await again.store.checkRev();
  await again.store.flush();
  await again.store.idle();
  assert.equal(p.fake.tables.Stamps.length, 1);
  assert.deepEqual([p.fake.tables.Stamps[0].at, p.fake.tables.Stamps[0].seed], [first.at, first.seed]);
  assert.deepEqual(mineOf(again).map((s) => "pending" in s), [false]);
  assert.deepEqual(queueOf(again.storage), []);
});

test("a press arriving after its window closed is accepted when it was pressed inside it, and keeps the time it was pressed", async () => {
  const p = stampPhone();
  await p.store.boot();
  p.net.offline = true;
  p.store.pressStamp("d1");
  await p.store.idle();
  p.clock.ms = IN_D1 + 30 * HOUR; // d1 closed 8 hours ago
  p.net.offline = false;
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(p.fake.tables.Stamps.length, 1);
  assert.equal(p.fake.tables.Stamps[0].at, new Date(IN_D1).toISOString());
  assert.deepEqual(mineOf(p).map((s) => "pending" in s), [false]);
});

test("a reply lost: the press stays shown and is resent with the same def; one stamp, never two", async () => {
  const p = stampPhone();
  await p.store.boot();
  p.net.lose.add("pressStamp");
  p.store.pressStamp("d1");
  await p.store.idle();
  assert.equal(p.fake.tables.Stamps.length, 1, "it reached the backend");
  assert.deepEqual(mineOf(p).map((s) => s.pending), [true]);
  p.net.lose.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(p.fake.tables.Stamps.length, 1);
  assert.equal(p.fake.tables.Log.filter((r) => r.kind === "stamp").length, 1, "one History line");
  assert.deepEqual(p.net.sent.filter((b) => b.action === "pressStamp").map((b) => b.args.def), ["d1", "d1"]);
  assert.deepEqual(mineOf(p).map((s) => "pending" in s), [false]);
});

test("a press the backend refuses as closed is taken back and its line is said", async () => {
  const p = stampPhone();
  await p.store.boot();
  p.clock.ms = IN_D1 + 40 * HOUR; // the phone's clock says d1 is long closed
  const token = p.store.pressStamp("d1");
  assert.ok(token);
  await p.store.idle();
  assert.deepEqual(mineOf(p), []);
  assert.equal(p.store.state.notice, CLOSED_LINE);
  assert.equal(p.fake.tables.Stamps.length, 0);
  assert.deepEqual(queueOf(p.storage), [], "nothing left to resend");
});

test("a press for a day that is not open, or from a clock ahead of the backend's, is taken back with its own line", async () => {
  const p = stampPhone();
  await p.store.boot();
  p.store.pressStamp("d2"); // d2 opens tomorrow
  await p.store.idle();
  assert.deepEqual(mineOf(p), []);
  assert.equal(p.store.state.notice, "That stamp isn’t open yet.");
  p.store.clearNotice();
  // the phone's clock an hour ahead of the backend's
  const skew = createFakeBackend({}, { clock: () => new Date(IN_D1).toISOString() });
  for (const d of SDEFS) skew.tables.StampDefs.push({ ...d });
  const late = phone({ fake: skew, clock: () => IN_D1 + HOUR });
  await late.store.boot();
  late.store.pressStamp("d1");
  await late.store.idle();
  assert.deepEqual(late.store.state.stamps, []);
  assert.match(late.store.state.notice, /clock is ahead/);
});

test("a press still queued 48 hours and one second after it was made is dropped with a line; at exactly 48 hours it is kept", async () => {
  const p = stampPhone();
  await p.store.boot();
  p.net.offline = true;
  p.store.pressStamp("d1");
  await p.store.idle();
  assert.equal(queueOf(p.storage).length, 1);
  p.clock.ms = IN_D1 + 48 * HOUR;
  await p.store.flush();
  assert.equal(mineOf(p).length, 1, "exactly 48 hours: kept");
  assert.equal(p.store.state.notice, null);
  p.clock.ms = IN_D1 + 48 * HOUR + 1000;
  await p.store.flush();
  assert.deepEqual(mineOf(p), []);
  assert.equal(p.store.state.notice, CLOSED_LINE);
  assert.deepEqual(queueOf(p.storage), []);
  assert.equal(p.store.outbox().unsent, 0);
  // and when the signal comes back, nothing is sent
  p.net.offline = false;
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(p.fake.tables.Stamps.length, 0);
});

test("a queued press that is 48 hours old when the app opens is dropped at once", async () => {
  const p = stampPhone();
  await p.store.boot();
  p.net.offline = true;
  p.store.pressStamp("d1");
  await p.store.idle();
  const later = stampPhone({ fake: p.fake, storage: p.storage, ms: IN_D1 + 49 * HOUR });
  later.net.offline = true;
  await later.store.boot();
  assert.deepEqual(later.store.state.stamps.filter((s) => s.who === "Mika"), []);
  assert.equal(later.store.state.notice, CLOSED_LINE);
});

test("lifting a press from History lifts it here; pressing it again inside the window works, after the window it does not", async () => {
  const p = stampPhone();
  await p.store.boot();
  p.store.pressStamp("d1");
  await p.store.idle();
  await p.store.loadHistory();
  const line = p.store.state.history.entries.find((e) => e.kind === "stamp");
  assert.equal(line.summary, "stamped Jan 5");
  assert.equal(await p.store.undoEntry(line.id), true);
  assert.deepEqual(mineOf(p).filter((s) => !s.gone), [], "the ring is empty");
  assert.equal(p.fake.tables.Stamps[0].gone, "yes");
  // inside the window it can be pressed again
  assert.ok(p.store.pressStamp("d1"));
  await p.store.idle();
  assert.deepEqual(mineOf(p).filter((s) => !s.gone).map((s) => "pending" in s), [false]);
  assert.equal(p.fake.tables.Stamps[0].gone, "");
  // lift it, and let the window close
  await p.store.loadHistory();
  const again = p.store.state.history.entries.find((e) => e.kind === "stamp" && e.action === "press" && e.canUndo);
  assert.equal(await p.store.undoEntry(again.id), true);
  p.clock.ms = IN_D1 + 20 * HOUR;
  assert.ok(p.store.pressStamp("d1"), "the phone tries");
  await p.store.idle();
  assert.deepEqual(mineOf(p).filter((s) => !s.gone), []);
  assert.equal(p.store.state.notice, CLOSED_LINE);
  assert.equal(p.fake.tables.Stamps[0].gone, "yes");
});

test("a sheet where migrate has not been run: no definitions, no stamps, nothing to press, everything else as before", async () => {
  const p = stampPhone({ missingTabs: ["StampDefs", "Stamps"] });
  await p.store.boot();
  assert.equal(p.store.state.status, "ready");
  assert.deepEqual([p.store.state.stampDefs, p.store.state.stamps], [[], []]);
  assert.equal(p.store.state.people.length, 3);
  assert.equal(p.store.pressStamp("d1"), null);
  assert.equal(p.net.sent.filter((b) => b.action === "pressStamp").length, 0);
});

test("a cache saved before the book existed opens with an empty book", async () => {
  const p = stampPhone();
  await p.store.boot();
  const cache = JSON.parse(p.storage.getItem("mat.cache"));
  delete cache.data.stampDefs;
  delete cache.data.stamps;
  p.storage.setItem("mat.cache", JSON.stringify(cache));
  const q = stampPhone({ fake: p.fake, storage: p.storage });
  q.net.offline = true;
  await q.store.boot();
  assert.deepEqual([q.store.state.stampDefs, q.store.state.stamps], [[], []]);
  assert.equal(q.store.state.status, "ready");
});

test("everyone's stamps come with a load; another phone's press arrives on the next check", async () => {
  const p = stampPhone();
  await p.store.boot();
  const aron = await p.fake({ key: KEY, actor: "Aron", action: "pressStamp", args: { def: "d1", at: new Date(IN_D1).toISOString() } });
  assert.equal(aron.ok, true);
  await p.store.checkRev();
  assert.deepEqual(p.store.state.stamps.map((s) => [s.def, s.who]), [["d1", "Aron"]]);
});

// ---------- wave A: the Before list ----------

const NOTODOPROBS = { at: "", list: [], more: 0 };
// A Book Now tab where #1 is there twice (rows 2 and 4 of the tab).
const twiceSeed = () => {
  const s = bookSeed(2);
  s.plannerTabs["Book Now"].push(brow({ "#": 1, Item: "Made-up repeat", Status: "" }));
  return s;
};

test("wave A 1: todoProblems comes from load (empty shape before any pull) and is kept in the cache", async () => {
  const none = phone({ seed: bookSeed(2) });
  assert.deepEqual(none.store.state.todoProblems, NOTODOPROBS, "initial state");
  await none.store.boot();
  assert.deepEqual(none.store.state.todoProblems, NOTODOPROBS);
  const seeded = { at: "2037-12-11T02:00:00.000Z", list: [{ id: "4", message: "Made-up reason.", row: 7, what: "Made-up item" }], more: 1 };
  const p = phone({ seed: { ...bookSeed(2), todoProblems: seeded } });
  await p.store.boot();
  assert.deepEqual(p.store.state.todoProblems, seeded);
  assert.deepEqual(JSON.parse(p.storage.map.get("mat.cache")).data.todoProblems, seeded);
});

test("wave A 1: a real pull brings its problems in at once; a stored answer leaves them alone", async () => {
  const at = { ms: NOW };
  const fake = createFakeBackend(twiceSeed(), { clock: () => new Date(at.ms).toISOString() });
  const p = phone({ fake, clock: () => at.ms });
  await p.store.boot();
  await p.store.syncTodos();
  assert.deepEqual(p.store.state.todoProblems.list, [{ id: "1", message: "That number is in the Book Now tab twice.", row: 4, what: "Made-up repeat" }]);
  assert.equal(p.store.state.todoProblems.more, 0);
  // The planner is put right; within 10 minutes the backend answers its stored list.
  fake.planner.tabs["Book Now"].pop();
  at.ms += 60 * 1000;
  const r = await p.store.syncTodos();
  assert.equal(r.stored, true);
  assert.equal(p.store.state.todoProblems.list.length, 1, "left alone");
  const forced = await p.store.syncTodos({ force: true });
  assert.equal(forced.stored, false);
  assert.deepEqual(p.store.state.todoProblems.list, [], "a real pull with none clears them");
});

test("wave A 2: syncTodos says when the backend answered with its stored list", async () => {
  const p = phone({ seed: bookSeed(2) });
  await p.store.boot();
  const first = await p.store.syncTodos({ force: true });
  assert.equal(first.stored, false);
  const again = await p.store.syncTodos({ force: true });
  assert.deepEqual([again.ok, again.stored, again.pulledAt], [true, true, first.pulledAt]);
});

test("wave A 3: a tick whose reply comes after the phone stopped waiting: one tick, one History line, one planner write, and the phone shows the tick", async () => {
  const p = phone({ seed: bookSeed(2), timeoutMs: 40 });
  await p.store.boot();
  await p.store.syncTodos();
  const release = p.net.hold("tickTodo"); // the backend finishes; its reply is late
  p.store.tickTodo("1");
  await until(() => p.store.state.notice);
  assert.equal(p.store.state.notice, "Couldn’t confirm that. Checking…");
  await p.store.idle();
  const t = byId(p.store.state.todos, "1");
  assert.deepEqual([t.tickedBy, t.done, t.status, !!t.pending], ["Mika", true, "Booked", false], "the phone shows the tick the backend has");
  release();
  // A second tap (a re-send) changes nothing on the backend.
  const ticks = () => p.fake.tables.Log.filter((r) => r.kind === "todo" && r.action === "tick").length;
  assert.equal(ticks(), 1);
  assert.equal(p.fake.planner.writes.filter((w) => w.kind === "cell").length, 1);
  assert.equal(p.store.tickTodo("1") === null || isDoneShown(p, "1"), true);
  await p.store.idle();
  assert.equal(ticks(), 1, "one History line");
  assert.equal(p.fake.planner.writes.filter((w) => w.kind === "cell").length, 1, "no second planner write");
  assert.equal(byId(p.store.state.todos, "1").tickedBy, "Mika");
});

test("wave A 3: a re-send while the first tick's reply is still out: refused as done, and the phone still ends up showing the tick", async (t) => {
  const p = phone({ seed: bookSeed(2), timeoutMs: 40 });
  await p.store.boot();
  await p.store.syncTodos();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const release = p.net.hold("tickTodo");
  p.store.tickTodo("1");
  p.store.tickTodo("1"); // a second tap, sent once the first has given up
  await new Promise(setImmediate); // let the first request reach the backend and hold its reply
  assert.equal(p.net.holds[0].used, true);
  t.mock.timers.tick(40);
  await p.store.idle();
  release();
  assert.equal(p.fake.tables.Log.filter((r) => r.kind === "todo" && r.action === "tick").length, 1);
  assert.equal(p.fake.planner.writes.filter((w) => w.kind === "cell").length, 1);
  assert.equal(p.net.sent.filter((b) => b.action === "tickTodo").length, 2);
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(byId(p.store.state.todos, "1").tickedBy, "Mika");
});

const isDoneShown = (p, id) => { const t = byId(p.store.state.todos, id); return !!t && t.done === true; };

test("wave A 5: undoing a tick says what became of the planner: put back, still to put back, or left as it was changed", async () => {
  const { changeText } = await import("../js/format.js");
  // Written, then put back: just Undone.
  const a = phone({ seed: bookSeed(2) });
  await a.store.boot();
  await a.store.syncTodos();
  const ta = a.store.tickTodo("1");
  await a.store.idle();
  await a.store.undo(ta);
  await a.store.idle();
  assert.equal(changeText(a.store.state.lastChange), "Undone.");
  // Written, then the planner refuses the put-back: pending.
  const b = phone({ seed: bookSeed(2) });
  await b.store.boot();
  await b.store.syncTodos();
  const tb = b.store.tickTodo("1");
  await b.store.idle();
  b.fake.planner.cellFails = true;
  await b.store.undo(tb);
  await b.store.idle();
  assert.equal(changeText(b.store.state.lastChange), "Undone. The planner couldn’t be changed back, so it may still say Booked.");
  // Written, then someone changed the planner's Status: kept.
  const c = phone({ seed: bookSeed(2) });
  await c.store.boot();
  await c.store.syncTodos();
  const tc = c.store.tickTodo("1");
  await c.store.idle();
  c.fake.planner.tabs["Book Now"][1][3] = "Booked (made-up ref)";
  await c.store.undo(tc);
  await c.store.idle();
  assert.equal(changeText(c.store.state.lastChange), "Undone. The planner’s Status was changed there since, so it was left as it is.");
  // Never written (the planner was down for the tick): its "kept" means nothing to do there.
  const d = phone({ seed: bookSeed(2) });
  await d.store.boot();
  await d.store.syncTodos();
  d.fake.planner.cellFails = true;
  const td = d.store.tickTodo("1");
  await d.store.idle();
  await d.store.undo(td);
  await d.store.idle();
  assert.equal(changeText(d.store.state.lastChange), "Undone.");
});

test("wave A 5: an undo from History says the same", async () => {
  const { changeText } = await import("../js/format.js");
  const p = phone({ seed: bookSeed(2) });
  await p.store.boot();
  await p.store.syncTodos();
  p.store.tickTodo("1");
  await p.store.idle();
  await p.store.loadHistory();
  const tick = p.store.state.history.entries.find((e) => e.kind === "todo" && e.action === "tick");
  p.fake.planner.cellFails = true;
  await p.store.undoEntry(tick.id);
  await p.store.idle();
  assert.equal(changeText(p.store.state.lastChange), "Undone. The planner couldn’t be changed back, so it may still say Booked.");
});

test("fix minor a: an undo whose put-back can't find the item (its # holds another one now) says nothing that promises a later put-back", async () => {
  const { changeText } = await import("../js/format.js");
  const p = phone({ seed: bookSeed(2) });
  await p.store.boot();
  await p.store.syncTodos();
  const t = p.store.tickTodo("1");
  await p.store.idle();
  p.fake.planner.tabs["Book Now"][1][1] = "Made-up other booking";
  await p.store.undo(t);
  await p.store.idle();
  const said = changeText(p.store.state.lastChange);
  assert.equal(said, "Undone. The planner couldn’t be changed back, so it may still say Booked.");
  assert.equal(/\byet\b|next|later|will/.test(said), false);
});

test("fix minor b: after a pull cut short (more), the problems carry this fetch's time and messages cut to 160 as the backend keeps them", async () => {
  const at = { ms: NOW };
  const p = phone({ seed: bookSeed(2), clock: () => at.ms });
  await p.store.boot();
  await p.store.syncTodos();
  const old = p.store.state.todosPulledAt;
  at.ms += 5 * 60 * 1000;
  const long = "Made-up reason " + "word ".repeat(60);
  p.net.override = (b) => (b.action === "syncTodos" ? { ok: true, rev: 0, data: { todos: [], pulledAt: "", more: true, problems: [{ id: "4", message: long, row: 9, what: "Made-up item" }] } } : null);
  await p.store.syncTodos({ force: true });
  const tp = p.store.state.todoProblems;
  assert.equal(p.store.state.todosPulledAt, old, "an unfinished pull keeps the last fetched time");
  assert.equal(tp.at, new Date(at.ms).toISOString(), "the problems carry this fetch's time");
  assert.ok(tp.list[0].message.length <= 160);
  assert.ok(tp.list[0].message.endsWith("…"));
  assert.equal(tp.list[0].message.includes("  "), false);
});

// ---------- security (2026-11-18): who you are, a refused key ----------

test("a phone on its own link is that person: me from the backend, kept in mat.me, and no choice", async () => {
  const fake = createFakeBackend(SEED);
  const key = fake.personKey("Aron");
  const p = phone({ fake, storage: memStorage({ "mat.key": key, "mat.me": "Mika" }) });
  await p.store.boot();
  assert.deepEqual([p.store.state.me, p.store.state.personal], ["Aron", true]);
  assert.equal(p.storage.getItem("mat.me"), "Aron");
  p.store.setMe("Tess");
  assert.equal(p.store.state.me, "Aron", "the choice cannot be changed");
  // Offline from the saved trip, still that person.
  const again = phone({ fake, storage: p.storage });
  again.net.offline = true;
  await again.store.boot();
  assert.deepEqual([again.store.state.me, again.store.state.personal], ["Aron", true]);
});

test("on the shared link nothing changes: personal is false and the choice is the phone's", async () => {
  const p = phone({ me: "Mika" });
  await p.store.boot();
  assert.deepEqual([p.store.state.me, p.store.state.personal], ["Mika", false]);
  p.store.setMe("Aron");
  assert.equal(p.store.state.me, "Aron");
});

test("a refused key takes the trip off the phone, keeps only this person's own unsent lines, and sends nothing more", async () => {
  const fake = createFakeBackend(SEED);
  const key = fake.personKey("Aron");
  const storage = memStorage({ "mat.key": key, "mat.tab": "money", "mat.how": "1", "other.app": "x" });
  const p = phone({ fake, storage });
  await p.store.boot();
  assert.equal(p.store.state.status, "ready");
  assert.ok(storage.getItem("mat.cache"));
  // One line of Aron's waits without signal; an older one rung up as Mika is in the queue too.
  p.net.offline = true;
  p.store.addExpense(draft({ paidBy: "Aron", title: "Mine" }));
  await p.store.idle();
  const q = queueOf(storage);
  q.push({ expense: { ...q[0].expense, id: "exp9999999", title: "Not mine" }, addedAt: q[0].addedAt, rate: q[0].rate, addedBy: "Mika", failed: false, sent: false });
  storage.setItem("mat.queue", JSON.stringify(q));
  // The owner replaces Aron's link; the phone comes back.
  fake.world.newLinkForPerson2();
  p.net.offline = false;
  firstRefusedAgo(storage);
  await p.store.checkRev();
  await p.store.idle();
  const s = p.store.state;
  assert.deepEqual([s.status, s.keyRefused, s.me, s.personal, s.cleared], ["nokey", true, null, false, { kept: 1 }]);
  assert.deepEqual([s.expenses.length, s.people.length, s.days.length, s.trip], [0, 0, 0, null]);
  assert.deepEqual([...storage.map.keys()].sort(), ["mat.how", "mat.queue", "other.app"], "every other mat.* key is gone; the how-to seen stays (C2 R1-10)");
  assert.deepEqual(queueOf(storage).map((x) => x.expense.title), ["Mine", "Not mine"], "the other person's held line is kept too (wave C2 fix round 2), never sent under another link");
  const before = p.net.sent.length;
  await p.store.checkRev();
  await p.store.flush();
  p.store.markSeen();
  assert.equal(p.net.sent.length, before, "nothing more goes out with the refused key");
  assert.deepEqual([...storage.map.keys()].sort(), ["mat.how", "mat.queue", "other.app"], "and nothing more is written");
  // A fresh phone on the same storage shows nothing of the trip until a link is given.
  const next = phone({ fake, storage });
  await next.store.boot();
  assert.deepEqual([next.store.state.status, next.store.state.expenses.length], ["nokey", 0]);
});

test("an old phone's queued line, after its key was replaced, goes out on the new link as that person", async () => {
  const fake = createFakeBackend(SEED);
  const oldKey = fake.personKey("Aron");
  const storage = memStorage({ "mat.key": oldKey });
  const p = phone({ fake, storage });
  await p.store.boot();
  p.net.offline = true;
  p.store.addExpense(draft({ paidBy: "Aron", title: "Kept line" }));
  await p.store.idle();
  fake.world.newLinkForPerson2();
  const fresh = /#k=([0-9a-f]{64})$/.exec(fake.logged.find((l) => l.startsWith("Aron’s link")))[1];
  p.net.offline = false;
  firstRefusedAgo(storage);
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(p.store.state.status, "nokey");
  storage.setItem("mat.key", fresh); // the new link opened (first.js onKey keeps it and boots)
  await p.store.boot();
  await p.store.idle();
  assert.equal(p.store.state.status, "ready");
  const line = fake.tables.Expenses.find((e) => e.title === "Kept line");
  assert.ok(line, "sent once the new link opened");
  assert.equal(line.added_by, "Aron");
  assert.deepEqual(queueOf(storage), []);
});

test("a network failure or busy never takes the trip off", async () => {
  const p = phone();
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  p.net.offline = false;
  p.net.override = (b) => (b.action === "rev" ? { ok: false, error: "busy", message: "busy" } : null);
  await p.store.checkRev();
  assert.equal(p.store.state.status, "ready");
  assert.ok(p.storage.getItem("mat.cache"));
  assert.ok(p.storage.getItem("mat.key"));
});

test("forgot() clears everything, keeps no queue, and shows the plain no-key screen", async () => {
  const p = phone();
  await p.store.boot();
  p.net.offline = true;
  p.store.addExpense(draft());
  await p.store.idle();
  p.store.forgot();
  assert.deepEqual([p.store.state.status, p.store.state.keyRefused, p.store.state.cleared, p.store.state.expenses.length], ["nokey", false, null, 0]);
  assert.deepEqual([...p.storage.map.keys()], []);
});

test("forgot() takes the small settings at once too (only a refusal keeps them)", async () => {
  const p = phone();
  await p.store.boot();
  p.storage.setItem("mat.how", "1");
  p.storage.setItem("mat.sound", "off");
  p.store.forgot();
  assert.deepEqual([...p.storage.map.keys()], []);
});

test("a wrong key on an empty phone says nothing was taken off", async () => {
  const p = phone({ storage: memStorage({ "mat.key": "wrong-key-123" }) });
  await p.store.boot();
  assert.deepEqual([p.store.state.status, p.store.state.keyRefused, p.store.state.cleared], ["nokey", true, null]);
});

// ---------- 2026-12-10: one refusal never signs out a phone whose key opened the trip ----------

const BAD_KEY = () => ({ ok: false, error: "bad_key", message: "test" });

test("a key that opened the trip here: the first refusal keeps the saved trip and its waiting line, says so, and asks again a minute on; only one a minute after the first takes it off", async () => {
  const at = { ms: NOW };
  const p = phone({ clock: () => at.ms });
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  p.store.addExpense(draft({ title: "Kept" }));
  await p.store.idle();
  p.net.offline = false;
  p.net.override = BAD_KEY;
  await p.store.checkRev();
  await p.store.idle();
  const s = p.store.state;
  assert.deepEqual([s.status, s.keyRefused, s.cleared, s.notice], ["ready", false, null, KEY_DOUBTED]);
  assert.equal(s.notice, "The trip didn’t recognise this phone just now; trying again.");
  assert.ok(s.expenses.length > 0, "the trip stays drawn");
  assert.ok(p.storage.getItem("mat.cache"), "the saved trip stays");
  assert.equal(p.storage.getItem("mat.key"), KEY);
  assert.equal(p.storage.getItem("mat.keyDoubt"), String(NOW));
  assert.deepEqual(queueOf(p.storage).map((q) => q.expense.title), ["Kept"]);
  await until(() => p.waits.includes(KEY_DOUBT_MS));
  assert.ok(p.waits.includes(KEY_DOUBT_MS), "it asks again a minute on");
  // Within the minute: a load, a check and a write are refused too, and the trip stays.
  at.ms += KEY_DOUBT_MS - 1;
  await p.store.refresh();
  await p.store.checkRev();
  await p.store.flush();
  await p.store.idle();
  assert.deepEqual([p.store.state.status, p.store.state.keyRefused], ["ready", false]);
  assert.equal(p.storage.getItem("mat.keyDoubt"), String(NOW), "the minute runs from the first refusal");
  assert.deepEqual(queueOf(p.storage).map((q) => q.expense.title), ["Kept"]);
  // A minute after the first: believed, as before (the person's own line is kept).
  at.ms += 1;
  await p.store.checkRev();
  await p.store.idle();
  assert.deepEqual([p.store.state.status, p.store.state.keyRefused, p.store.state.cleared], ["nokey", true, { kept: 1 }]);
  assert.equal(p.storage.getItem("mat.cache"), null);
  assert.equal(p.storage.getItem("mat.key"), null);
  assert.equal(p.storage.getItem("mat.keyDoubt"), null);
  assert.deepEqual(queueOf(p.storage).map((q) => q.expense.title), ["Kept"]);
});

test("a doubted refusal: a reload within the minute keeps the minute; any answer ends the doubt, and a later refusal starts a fresh minute", async () => {
  const at = { ms: NOW };
  const p = phone({ clock: () => at.ms });
  await p.store.boot();
  p.net.override = BAD_KEY;
  await p.store.checkRev();
  assert.equal(p.store.state.status, "ready");
  // Reopened half a minute later, still refused: the saved trip opens and stays.
  at.ms += 30000;
  const q = phone({ fake: p.fake, storage: p.storage, clock: () => at.ms });
  q.net.override = BAD_KEY;
  await q.store.boot();
  await q.store.idle();
  assert.deepEqual([q.store.state.status, q.store.state.keyRefused], ["ready", false]);
  assert.ok(q.store.state.people.length > 0, "the saved trip is drawn");
  // A minute after the first (not after the reload): taken off.
  at.ms += 30000;
  await q.store.checkRev();
  assert.deepEqual([q.store.state.status, q.store.state.keyRefused], ["nokey", true]);
  // An answer in between ends the doubt.
  const r = phone({ clock: () => at.ms });
  await r.store.boot();
  r.net.override = BAD_KEY;
  await r.store.checkRev();
  assert.equal(r.storage.getItem("mat.keyDoubt"), String(at.ms));
  r.net.override = null;
  await r.store.checkRev();
  assert.equal(r.storage.getItem("mat.keyDoubt"), null, "the key opened something: no doubt left");
  at.ms += 5 * KEY_DOUBT_MS;
  r.net.override = BAD_KEY;
  await r.store.checkRev();
  assert.deepEqual([r.store.state.status, r.store.state.keyRefused, r.store.state.notice], ["ready", false, KEY_DOUBTED], "a first refusal again, not the second");
});

test("a key that never opened the trip here (no saved trip: pasted, or fresh from the address) is still refused at once", async () => {
  // A key stored with nothing saved yet, as a pasted link or the address leaves it.
  const p = phone({ storage: memStorage({ "mat.key": "a-pasted-key-123" }) });
  p.net.override = BAD_KEY;
  await p.store.boot();
  assert.deepEqual([p.store.state.status, p.store.state.keyRefused], ["nokey", true]);
  assert.equal(p.storage.getItem("mat.key"), null);
  assert.equal(p.storage.getItem("mat.keyDoubt"), null);
  // An address key on a phone with its own trip: refused once, dropped at once, the phone stays (as before).
  const q = phone();
  await q.store.boot();
  await q.store.boot({ candidate: "made-up-key-123" });
  await q.store.idle();
  assert.equal(q.store.state.notice, "That link didn’t work. This phone stays on the link it already had.");
  assert.equal(q.storage.getItem("mat.key"), KEY);
  assert.equal(q.storage.getItem("mat.keyDoubt"), null);
});

test("while a refusal is doubted nothing is written: waiting lines, a flush (the online event), new lines and edits stay on the phone, only load and rev ask; the bar keeps saying why; Forget still takes everything at once", async () => {
  const p = phone();
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  p.store.addExpense(draft({ title: "Waiting" }));
  await p.store.idle();
  p.net.offline = false;
  p.net.override = BAD_KEY;
  await p.store.checkRev();
  await p.store.idle();
  const from = p.net.sent.length;
  await p.store.flush(); // what the online event does
  p.store.addExpense(draft({ title: "Typed in the minute" }));
  const edited = p.store.setPerson("Mika", { etransfer: "mika.new@example.test" });
  await edited;
  await p.store.idle();
  await p.store.refresh();
  await p.store.idle();
  const asked = p.net.sent.slice(from).map((b) => b.action);
  assert.deepEqual(asked.filter((a) => a !== "load" && a !== "rev"), [], "no write left the phone: " + asked.join(","));
  assert.ok(asked.includes("load"), "the phone still asks");
  assert.equal(p.store.state.notice, KEY_DOUBTED, "the edit's failure keeps the doubt notice");
  assert.deepEqual(queueOf(p.storage).map((q) => q.expense.title).sort(), ["Typed in the minute", "Waiting"]);
  assert.equal(p.store.state.status, "ready");
  // The trip answers again: the doubt ends and the waiting lines go out.
  p.net.override = null;
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(p.storage.getItem("mat.keyDoubt"), null);
  assert.deepEqual(p.fake.tables.Expenses.filter((e) => e.title === "Waiting" || e.title === "Typed in the minute").length, 2);
  p.store.forgot();
  assert.deepEqual([p.store.state.status, p.store.state.keyRefused, p.store.state.cleared], ["nokey", false, null]);
  assert.deepEqual([...p.storage.map.keys()], []);
});

test("a doubted refusal ends when an address key is taken (the new key opened the trip)", async () => {
  const fake = createFakeBackend(SEED);
  const mine = fake.personKey("Mika");
  const p = phone({ fake, storage: memStorage({ "mat.key": KEY, "mat.me": "Mika" }) });
  await p.store.boot();
  // The old key refused; the address key's own load answers, the load after it does not.
  p.net.override = (b) => (b.key === KEY ? BAD_KEY() : b.key === mine && !(b.args && b.args.peek) ? { ok: false, error: "server", message: "x" } : null);
  await p.store.checkRev();
  assert.equal(p.storage.getItem("mat.keyDoubt"), String(NOW));
  await p.store.boot({ candidate: mine });
  await p.store.idle();
  assert.equal(p.storage.getItem("mat.key"), mine);
  assert.equal(p.storage.getItem("mat.keyDoubt"), null, "taken: no doubt left over from the old key");
});

test("two tabs: an answer in one ends the doubt for the other, so a refusal there much later is a first one again", async () => {
  const at = { ms: NOW };
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  // Tab A's own ask a minute on is not due yet (its wait never ends here).
  const a = phone({ storage, clock: () => at.ms, onWait: (ms) => (ms === KEY_DOUBT_MS ? new Promise(() => {}) : undefined) });
  await a.store.boot();
  const b = phone({ fake: a.fake, storage, clock: () => at.ms });
  await b.store.boot();
  a.net.override = BAD_KEY;
  await a.store.checkRev();
  assert.equal(storage.getItem("mat.keyDoubt"), String(NOW));
  await b.store.checkRev(); // tab B is answered
  assert.equal(storage.getItem("mat.keyDoubt"), null);
  at.ms += 2 * KEY_DOUBT_MS;
  await a.store.checkRev();
  await a.store.idle();
  assert.deepEqual([a.store.state.status, a.store.state.keyRefused, a.store.state.notice], ["ready", false, KEY_DOUBTED], "a first refusal, not the second");
});

// ---------- security fix round 1: a key in the address, refusals in a row, late replies ----------

// A phone whose stored key is `stored`, opened from an address carrying `candidate`.
async function opened(fake, stored, candidate, extra = {}) {
  const storage = memStorage({ "mat.key": stored, ...extra });
  const p = phone({ fake, storage });
  await p.store.boot();
  await p.store.idle();
  const before = p.net.sent.length;
  await p.store.boot({ candidate });
  await p.store.idle();
  return { ...p, before };
}

test("C1: a phone on its own link opened from the shared link (accepted) stays on its own link; the stored key is unchanged", async () => {
  const fake = createFakeBackend(SEED);
  const mine = fake.personKey("Aron");
  const p = await opened(fake, mine, KEY);
  assert.equal(p.storage.getItem("mat.key"), mine);
  assert.deepEqual([p.store.state.status, p.store.state.personal, p.store.state.me], ["ready", true, "Aron"]);
  assert.ok(p.storage.getItem("mat.cache"));
});

// retireSharedLink waits until everyone has opened MAT on their own link
// (SEEN): note the seed's three people as having done so, then retire.
const retireShared = (fake) => {
  fake.props.SEEN = JSON.stringify({ Mika: { o: "2037-12-01" }, Aron: { o: "2037-12-01" }, Tess: { o: "2037-12-01" } });
  fake.world.retireSharedLink();
  assert.equal(fake.props.TRIP_KEY, undefined, "the shared link is retired");
};

test("C1: a phone on its own link opened from a retired or made-up link: no wipe, still its own link, and it says the link didn't work", async () => {
  for (const make of [(fake) => { for (const n of ["Mika", "Tess"]) fake.personKey(n); retireShared(fake); return KEY; }, () => "made-up-key-123"]) {
    const fake = createFakeBackend(SEED);
    const mine = fake.personKey("Aron");
    const storage = memStorage({ "mat.key": mine });
    const p = phone({ fake, storage });
    await p.store.boot();
    const candidate = make(fake);
    await p.store.boot({ candidate });
    await p.store.idle();
    assert.equal(storage.getItem("mat.key"), mine);
    assert.deepEqual([p.store.state.status, p.store.state.personal, p.store.state.me, p.store.state.keyRefused], ["ready", true, "Aron", false]);
    assert.ok(storage.getItem("mat.cache"), "nothing was wiped");
    assert.equal(p.store.state.notice, "That link didn’t work. This phone stays on the link it already had.");
  }
});

test("C1: a phone on the shared link opened from its own person's link switches to it", async () => {
  const fake = createFakeBackend(SEED);
  const mine = fake.personKey("Tess");
  const p = await opened(fake, KEY, mine, { "mat.me": "Mika" });
  assert.equal(p.storage.getItem("mat.key"), mine);
  assert.deepEqual([p.store.state.personal, p.store.state.me], [true, "Tess"]);
});

test("C1: a personal link opened on a phone already on a personal link replaces it (the newer link this phone was given)", async () => {
  const fake = createFakeBackend(SEED);
  const mine = fake.personKey("Aron");
  const theirs = fake.personKey("Mika");
  const p = await opened(fake, mine, theirs);
  // A personal link replaces the stored one: it is the newer link this person was sent.
  assert.equal(p.storage.getItem("mat.key"), theirs);
  assert.equal(p.store.state.me, "Mika");
});

test("C1: the address key offline is not stored and the phone carries on with its own", async () => {
  const fake = createFakeBackend(SEED);
  const mine = fake.personKey("Aron");
  const storage = memStorage({ "mat.key": mine });
  const p = phone({ fake, storage });
  await p.store.boot();
  p.net.offline = true;
  await p.store.boot({ candidate: KEY });
  assert.equal(storage.getItem("mat.key"), mine);
  assert.equal(p.store.state.status, "ready");
});

test("C2: the unsent line a refusal kept survives a second refusal (and any number), until a key is accepted", async () => {
  const fake = createFakeBackend(SEED);
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const p = phone({ fake, storage });
  await p.store.boot();
  p.net.offline = true;
  p.store.addExpense(draft({ title: "Kept" }));
  await p.store.idle();
  for (const n of ["Mika", "Aron", "Tess"]) fake.personKey(n);
  retireShared(fake);
  p.net.offline = false;
  firstRefusedAgo(storage);
  await p.store.checkRev();
  assert.deepEqual(p.store.state.cleared, { kept: 1 });
  for (let i = 0; i < 3; i++) {
    storage.setItem("mat.key", KEY); // the old link opened again
    const again = phone({ fake, storage });
    await again.store.boot();
    assert.equal(again.store.state.status, "nokey");
    assert.deepEqual(queueOf(storage).map((q) => q.expense.title), ["Kept"], "refusal " + (i + 2));
    assert.deepEqual(again.store.state.cleared, { kept: 1 });
  }
});

test("I1: a reply already on its way when the trip is taken off is dropped, never drawn", async () => {
  const fake = createFakeBackend(SEED);
  const mine = fake.personKey("Aron");
  const p = phone({ fake, storage: memStorage({ "mat.key": mine }) });
  await p.store.boot();
  const release = p.net.hold("load");
  const loading = p.store.refresh();
  await until(() => p.net.sent.filter((b) => b.action === "load").length === 2);
  fake.world.cancelLinkForPerson2();
  firstRefusedAgo(p.storage);
  await p.store.checkRev(); // a quicker rev is refused: the trip comes off
  assert.equal(p.store.state.status, "nokey");
  release();
  await loading;
  await p.store.idle();
  assert.deepEqual([p.store.state.status, p.store.state.expenses.length, p.store.state.people.length], ["nokey", 0, 0]);
});

test("I1: a load in flight at Forget this phone is dropped too", async () => {
  const p = phone();
  await p.store.boot();
  const release = p.net.hold("load");
  const loading = p.store.refresh();
  await until(() => p.net.sent.filter((b) => b.action === "load").length === 2);
  p.store.forgot();
  release();
  await loading;
  assert.deepEqual([p.store.state.status, p.store.state.expenses.length, p.store.state.keyRefused], ["nokey", 0, false]);
  assert.deepEqual([...p.storage.map.keys()], []);
});

test("unsentCount: what Forget this phone would lose", async () => {
  const p = phone();
  await p.store.boot();
  assert.equal(p.store.unsentCount(), 0);
  p.net.offline = true;
  p.store.addExpense(draft({ title: "a" }));
  p.store.addExpense(draft({ title: "b" }));
  await p.store.idle();
  assert.equal(p.store.unsentCount(), 2);
});

test("I3: a broken PERSON_KEYS (the plain server sentence) never takes the trip off a phone", async () => {
  const fake = createFakeBackend(SEED);
  const mine = fake.personKey("Aron");
  const storage = memStorage({ "mat.key": mine });
  const p = phone({ fake, storage });
  await p.store.boot();
  fake.props.PERSON_KEYS = "{broken";
  await p.store.checkRev();
  await p.store.refresh();
  await p.store.idle();
  assert.deepEqual([p.store.state.status, p.store.state.keyRefused, p.store.state.me], ["ready", false, "Aron"]);
  assert.equal(storage.getItem("mat.key"), mine);
  assert.ok(storage.getItem("mat.cache"));
});

test("round 2: an address key that is taken becomes the saved trip at once, so a failed next load can't let the shared link replace it", async () => {
  const fake = createFakeBackend(SEED);
  const mine = fake.personKey("Tess");
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const p = phone({ fake, storage });
  await p.store.boot();
  // Opened from Tess's own link: the try (a load with that key) answers;
  // the load after it fails.
  let withMine = 0;
  p.net.override = (b) => (b.action === "load" && b.key === mine && ++withMine > 1 ? { ok: false, error: "server", message: "x" } : null);
  const boot = p.store.boot({ candidate: mine });
  await boot;
  await p.store.idle();
  assert.equal(storage.getItem("mat.key"), mine);
  assert.equal(JSON.parse(storage.getItem("mat.cache")).data.personal, true, "the saved trip says personal at once");
  assert.deepEqual([p.store.state.personal, p.store.state.me], [true, "Tess"]);
  // Opened again from the old shared link: the personal key stays.
  p.net.override = null;
  const again = phone({ fake, storage });
  await again.store.boot({ candidate: KEY });
  await again.store.idle();
  assert.equal(storage.getItem("mat.key"), mine);
  assert.equal(again.store.state.me, "Tess");
});

for (const failure of ["memory-only", "queue write", "wipe write"]) {
  test("refused link protects unsent changes after a " + failure + " failure", async () => {
    const fake = createFakeBackend(SEED);
    const storage = memStorage({ "mat.key": fake.personKey("Aron") });
    const p = phone({ fake, storage, durableStorage: failure !== "memory-only" });
    await p.store.boot();
    const save = storage.setItem;
    let rejectQueue = failure === "queue write";
    storage.setItem = (key, value) => {
      if (rejectQueue && key === "mat.queue") throw new Error("storage unavailable");
      save(key, value);
    };
    p.net.offline = true;
    await p.store.checkRev();
    p.store.addExpense(draft({ title: "Kept until reconnected", paidBy: "Aron" }));
    const id = idOf(p.store);
    await p.store.idle();
    rejectQueue ||= failure === "wipe write";
    fake.world.newLinkForPerson2();
    p.net.offline = false;
    firstRefusedAgo(storage);
    await p.store.checkRev();
    await p.store.idle();
    await p.store.checkRev();
    assert.equal(p.store.state.queueStorageFailed, true);
    assert.deepEqual(p.store.state.cleared, { kept: 1 });
    assert.equal(p.store.state.expenses.length, 0);
    storage.setItem("mat.key", fake.personKey("Aron"));
    await p.store.boot();
    await p.store.idle();
    assert.equal(p.store.state.queueStorageFailed, false);
    assert.equal((await backend(fake)).expenses.filter(e => e.id === id).length, 1);
  });
}

test("settlement is provisional during a queued retry through acknowledgement, and ordinary sends stay quiet", async () => {
  const p = phone();
  await p.store.boot();
  const release = p.net.hold("addExpense");
  p.store.addExpense(draft());
  assert.equal(p.store.state.settlementProvisional, false);
  release();
  await p.store.idle();

  p.net.offline = true;
  await p.store.checkRev();
  p.store.addExpense(draft());
  await p.store.idle();
  assert.equal(p.store.state.settlementProvisional, true);
  p.net.offline = false;
  const ack = p.net.hold("addExpense");
  await p.store.checkRev();
  await p.store.checkRev();
  assert.equal(p.store.state.settlementProvisional, true);
  ack();
  await p.store.idle();
  assert.equal(p.store.state.settlementProvisional, false);
});

test("undoing a payment after a garbled reply stays provisional until the undo is acknowledged", async () => {
  const p = phone();
  await p.store.boot();
  p.net.garble.add("addPayment");
  const token = p.store.addPayment({ from: "Aron", to: "Mika", cad: 25 });
  await p.store.idle();
  assert.equal(p.store.state.online, true);
  assert.equal(p.store.state.settlementProvisional, true);
  await p.store.undo(token);
  assert.equal(p.store.state.settlementProvisional, true);
  p.net.garble.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(p.store.state.settlementProvisional, false);
});

// ---------- a stay's booking (S2 鍵札): saveStay, addStay, a picture on a stay ----------

const INN = { id: "stayINN00001", name: "Tsubame-so Guest House", nameJp: "つばめ荘", addressJp: "東京都台東区 つばめ町 1-2-3", firstNight: "2037-12-10", lastNight: "2037-12-12" };
const stayOf = (store, id) => byId(store.state.stays, id);

test("saveStay sends merge: true and only the patch; shown at once, saved, on the bar once saved", async () => {
  const p = phone({ seed: { stays: [INN] } });
  await p.store.boot();
  // Someone typed a note in the Sheet since this phone loaded: it is kept.
  p.fake.tables.Stays.find((r) => r.id === INN.id).note = "typed in the Sheet";
  const t = p.store.saveStay(INN.id, { tkRef: "TSB-4827-KQ", tkRoom: "Tatami room for 3" }, QUIET);
  assert.equal(stayOf(p.store, INN.id).tkRef, "TSB-4827-KQ", "shown at once");
  const out = await p.store.outcome(t);
  await p.store.idle();
  assert.equal(out.saved, true);
  const body = p.net.sent.find((b) => b.action === "saveStay");
  assert.deepEqual(body.args, { stay: { id: INN.id, tkRef: "TSB-4827-KQ", tkRoom: "Tatami room for 3" }, merge: true });
  const row = p.fake.tables.Stays.find((r) => r.id === INN.id);
  assert.deepEqual([row.tk_ref, row.tk_room, row.note, row.name], ["TSB-4827-KQ", "Tatami room for 3", "typed in the Sheet", INN.name]);
  assert.deepEqual([p.store.state.lastChange.kind, p.store.state.lastChange.action], ["stay", "edit"]);
  assert.deepEqual(queueOf(p.storage), []);
});

test("saveStay is not queued with no signal: rolled back, said not sent; nothing in mat.queue", async () => {
  const p = phone({ seed: { stays: [INN] } });
  await p.store.boot();
  p.net.knownOffline = true;
  const out = await p.store.outcome(p.store.saveStay(INN.id, { tkRef: "TSB-4827-KQ" }, QUIET));
  await p.store.idle();
  assert.deepEqual(out, { saved: false, reason: "notSent" });
  assert.equal(stayOf(p.store, INN.id).tkRef, "");
  assert.deepEqual(queueOf(p.storage), []);
  assert.equal(p.net.sent.filter((b) => b.action === "saveStay").length, 0);
});

test("saveStay refused by the backend rolls back with its sentence", async () => {
  const p = phone({ seed: { stays: [INN] } });
  await p.store.boot();
  const out = await p.store.outcome(p.store.saveStay(INN.id, { tkRef: "x".repeat(61) }, QUIET));
  await p.store.idle();
  assert.deepEqual(out, { saved: false, reason: "refused", message: "Keep each booking detail under 60 letters." });
  assert.equal(stayOf(p.store, INN.id).tkRef, "");
});

test("saveStay with no reply: unsure, then the truth from the next load", async () => {
  const p = phone({ seed: { stays: [INN] } });
  await p.store.boot();
  p.net.lose.add("saveStay");
  let unsure = false;
  const out = await p.store.outcome(p.store.saveStay(INN.id, { tkName: "M. EXAMPLE" }, { ...QUIET, onUnsure: () => { unsure = true; } }));
  await p.store.idle();
  assert.equal(unsure, true);
  assert.equal(out.saved, true, "it did land");
  assert.equal(stayOf(p.store, INN.id).tkName, "M. EXAMPLE");
});

test("addStay adds a bare stay through saveStay { stay }; refused, it is gone", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  const t = p.store.addStay({ name: "Lakeside Airport Inn", firstNight: "2037-12-10", lastNight: "2037-12-10" }, { ...QUIET, id: "stayNEW00001" });
  assert.equal(stayOf(p.store, "stayNEW00001").pending, true);
  const out = await p.store.outcome(t);
  await p.store.idle();
  assert.equal(out.saved, true);
  assert.deepEqual(p.net.sent.find((b) => b.action === "saveStay").args, { stay: { name: "Lakeside Airport Inn", firstNight: "2037-12-10", lastNight: "2037-12-10", id: "stayNEW00001" } });
  assert.equal(p.fake.tables.Stays.length, 1);
  const bad = await p.store.outcome(p.store.addStay({ name: "", firstNight: "2037-12-10", lastNight: "2037-12-10" }, { ...QUIET, id: "stayNEW00002" }));
  await p.store.idle();
  assert.equal(bad.saved, false);
  assert.equal(stayOf(p.store, "stayNEW00002"), undefined);
});

test("a stay's picture waits on the phone with its stay, survives mat.queue and a reload, and goes up on the stay", async () => {
  const kept = new Map();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");
  const p = phone({ seed: { stays: [INN] }, ticketData: async (id) => kept.get(id) || null });
  await p.store.boot();
  p.net.knownOffline = true;
  const token = p.store.addTicket({ stay: INN.id, who: "", seat: "", page: 1, mime: "image/png", w: 10, h: 10, data: png });
  const id = p.store.state.tickets[0].id;
  kept.set(id, png);
  assert.equal(p.store.state.tickets[0].stay, INN.id);
  assert.equal(p.store.state.tickets[0].stop, "");
  const out = await p.store.ticketOutcome(token);
  assert.equal(out.reason, "queued");
  const q = queueOf(p.storage);
  assert.equal(q[0].ticket.stay, INN.id);
  assert.equal(q[0].ticket.stop, "");
  assert.equal(JSON.stringify(q).includes(png), false);
  // Closed and opened again, with signal: sent with its stay.
  const again = phone({ fake: p.fake, storage: p.storage, ticketData: async (i) => kept.get(i) || null });
  await again.store.boot();
  assert.equal(again.store.state.tickets.find((t) => t.id === id).stay, INN.id, "the reloaded queue still says its stay");
  await again.store.idle();
  const row = again.fake.tables.Tickets.find((r) => r.id === id);
  assert.deepEqual([row.stay, row.stop], [INN.id, ""]);
  assert.deepEqual(queueOf(again.storage), []);
});

// ---------- the eve kept apart from the days (Dec 9 brief) ----------

const DEC9 = require("./fixtures/dec9.json");

test("derive keeps the eve apart: state.eves, in order; state.days the rest; the cache as loaded", async () => {
  const p = phone({ seed: DEC9 });
  assert.deepEqual(p.store.state.eves, [], "eves starts empty");
  await p.store.boot();
  const s = p.store.state;
  assert.deepEqual(s.eves.map((d) => [d.date, d.kind, d.tz]), [["2037-12-08", "eve", "America/New_York"]]);
  assert.equal(s.days.length, 12, "Dec 9 to 20");
  assert.deepEqual([s.days[0].date, s.days[0].tz, s.days[0].kind], ["2037-12-09", "America/New_York", ""]);
  assert.ok(s.days.every((d) => d.kind !== "eve"));
  const cache = JSON.parse(p.storage.getItem("mat.cache"));
  assert.deepEqual(cache.data.days.map((d) => d.date).slice(0, 3), ["2037-12-08", "2037-12-09", "2037-12-10"], "the cache keeps every row as loaded");
  assert.equal(cache.data.days.length, 13);
  assert.equal("eves" in cache.data, false);
  // A phone that boots from that cache with no signal splits it the same way.
  const q = phone({ fake: p.fake, storage: p.storage });
  q.net.offline = true;
  await q.store.boot();
  assert.deepEqual([q.store.state.eves.length, q.store.state.days.length, q.store.state.days[0].date], [1, 12, "2037-12-09"]);
});

test("a trip with no eve has eves [] and its days as loaded", async () => {
  const p = phone({ seed: SEED });
  await p.store.boot();
  assert.deepEqual(p.store.state.eves, []);
  assert.equal(p.store.state.days.length, 11);
});

test("the eve is emptied with the days when the trip comes off the phone", async () => {
  const p = phone({ seed: DEC9 });
  await p.store.boot();
  assert.equal(p.store.state.eves.length, 1);
  p.store.forgot();
  assert.deepEqual([p.store.state.status, p.store.state.eves, p.store.state.days], ["nokey", [], []]);
});

// ---------- signal back: an old failure is not news; what waits goes at once ----------

// A store whose api answers each request only when the test says so.
function heldPhone() {
  const calls = [];
  const api = (action, args) => new Promise((resolve, reject) => calls.push({ action, args, resolve, reject }));
  const net = () => Object.assign(new Error("Couldn’t reach the trip sheet."), { code: "network" });
  const store = createStore({ api, storage: memStorage({ "mat.key": KEY, "mat.me": "Mika" }), now: () => NOW, wait: async () => {} });
  const ok = (data = { entries: [], more: false }) => ({ ok: true, rev: 0, data });
  return { store, calls, net, ok };
}

test("a request that started before the latest answer and then fails for lack of signal does not mark the phone offline", async () => {
  const p = heldPhone();
  const older = p.store.loadHistory(); // starts first
  const newer = p.store.historyFor("x"); // starts second
  assert.equal(p.calls.length, 2);
  p.calls[1].resolve(p.ok()); // the newer one answers: signal
  await newer;
  assert.equal(p.store.state.online, true);
  p.calls[0].reject(p.net()); // the older one's failure lands late
  await older;
  assert.equal(p.store.state.online, true, "old news: the phone has signal");
  // A request that starts after that answer and fails, and the confirming ask fails too: no signal.
  const after = p.store.loadHistory();
  p.calls[2].reject(p.net());
  await until(() => p.calls.length === 4);
  assert.equal(p.calls[3].action, "rev", "one confirming ask");
  p.calls[3].reject(p.net());
  await after;
  assert.equal(p.store.state.online, false);
});

test("two requests that fail with no answer between them share one confirming ask; it fails too: the phone is offline", async () => {
  const p = heldPhone();
  const a = p.store.loadHistory();
  const b = p.store.historyFor("x");
  p.calls[0].reject(p.net());
  p.calls[1].reject(p.net());
  await until(() => p.calls.length === 3);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(p.calls.length, 3, "one confirming ask for both");
  assert.equal(p.calls[2].action, "rev");
  p.calls[2].reject(p.net());
  await a;
  await b.catch(() => {});
  assert.equal(p.store.state.online, false);
});

test("when signal comes back through any answer, a picture waiting on the phone is sent at once", async () => {
  const p = phone({ seed: { stays: [INN] } });
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  assert.equal(p.store.state.online, false);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");
  const token = p.store.addTicket({ stay: INN.id, who: "", seat: "", page: 1, mime: "image/png", w: 10, h: 10, data: png });
  assert.equal((await p.store.ticketOutcome(token)).reason, "queued");
  await p.store.idle();
  assert.equal(p.fake.tables.Tickets.length, 0);
  // Signal back, and the first answer is History's (not a check): the picture goes up without waiting for the next check.
  p.net.offline = false;
  await p.store.loadHistory();
  await p.store.idle();
  assert.equal(p.store.state.online, true);
  assert.equal(p.fake.tables.Tickets.length, 1);
  assert.equal(p.store.outbox().unsent, 0);
});

test("the hidden-page rule still holds alongside: a failure while hidden is not no signal", async () => {
  let hidden = false;
  const p = phone({ seed: SEED, isHidden: () => hidden });
  await p.store.boot();
  hidden = true;
  p.net.offline = true;
  await p.store.checkRev();
  assert.equal(p.store.state.online, true);
});

// ---------- issue 96: the ready answer each load sends, and the owner's roll call ----------

// A phone on person `who`'s own link, its ready answer in `said.answer` and its clock in `said.t`.
function readyPhone({ fake, who = "Mika", storage } = {}) {
  fake = fake || createFakeBackend(SEED);
  const key = fake.personKey(who);
  const said = { answer: null, t: NOW };
  const p = phone({ fake, storage: storage || memStorage({ "mat.key": key }), clock: () => said.t, getReady: () => said.answer });
  return { ...p, key, said, loads: () => p.net.sent.filter((b) => b.action === "load") };
}

test("load sends ready when the phone has an answer, and nothing when it has none", async () => {
  const p = readyPhone();
  await p.store.boot();
  assert.deepEqual(p.loads().map((b) => b.args), [{}], "nothing to say yet");
  p.said.answer = true;
  await p.store.refresh();
  p.said.answer = false;
  await p.store.refresh();
  // After another phone's change, the load the 20-second check makes carries it too.
  await p.fake({ key: KEY, actor: "Aron", action: "addExpense", args: { expense: { id: "exp0000r96", day: "2037-12-11", title: "Made-up tea", amount: 900, currency: "JPY", paidBy: "Aron", split: ALL } } });
  p.said.answer = true;
  await p.store.checkRev();
  // Anything but true or false is nothing.
  p.said.answer = "yes";
  await p.store.refresh();
  assert.deepEqual(p.loads().map((b) => b.args), [{}, { ready: true }, { ready: false }, { ready: true }, {}]);
  assert.equal(p.net.sent.filter((b) => b.action === "rev").every((b) => JSON.stringify(b.args) === "{}"), true, "the 20-second check sends nothing of it");
  // Nothing of it in the address: every request is a POST body (createApi), and the key is not in it twice.
  assert.equal(p.net.sent.every((b) => !("ready" in b)), true, "only in args");
});

test("the candidate-key load sends no flag", async () => {
  const fake = createFakeBackend(SEED);
  const aron = fake.personKey("Aron");
  const p = readyPhone({ fake, who: "Tess" });
  p.said.answer = true;
  await p.store.boot({ candidate: aron });
  const loads = p.loads();
  assert.equal(loads[0].key, aron, "the address key is tried first");
  assert.deepEqual(loads[0].args, { peek: true }, "and says nothing but that it only looks");
  // Taken (a personal key): the ordinary loads after it are this phone's, and say it.
  assert.equal(p.storage.getItem("mat.key"), aron);
  // No trip on this phone yet: the stored key is asked first whether it is the owner's (issue 92), which says nothing either.
  assert.deepEqual(loads.slice(1).map((b) => [b.key, b.args]), [[p.key, { peek: true }], [aron, { ready: true }]]);
});

test("roll is kept on the owner's phone and null on a friend's", async () => {
  const fake = createFakeBackend(SEED);
  const aron = readyPhone({ fake, who: "Aron" });
  await aron.store.boot();
  assert.equal(aron.store.state.roll, null);
  assert.equal("roll" in JSON.parse(aron.storage.getItem("mat.cache")).data, false);
  const mika = readyPhone({ fake, who: "Mika" });
  await mika.store.boot();
  assert.deepEqual(mika.store.state.roll.map((e) => [e.name, e.opened !== ""]), [["Mika", true], ["Aron", true], ["Tess", false]]);
  assert.deepEqual(JSON.parse(mika.storage.getItem("mat.cache")).data.roll, mika.store.state.roll, "in the saved copy");
  // Opened again with no signal: the saved copy's roll call.
  const again = phone({ fake, storage: mika.storage, nowMs: NOW });
  again.net.offline = true;
  await again.store.boot();
  assert.deepEqual(again.store.state.roll, mika.store.state.roll);
  // The shared link: none.
  const shared = phone({ fake });
  await shared.store.boot();
  assert.equal(shared.store.state.roll, null);
  // An old saved copy with no roll call: null, not undefined.
  const old = memStorage({ "mat.key": mika.key, "mat.cache": JSON.stringify({ data: { ...JSON.parse(mika.storage.getItem("mat.cache")).data, roll: undefined }, rev: 0, loadedAt: NOW }) });
  const oldPhone = phone({ fake, storage: old });
  oldPhone.net.offline = true;
  await oldPhone.store.boot();
  assert.equal(oldPhone.store.state.roll, null);
});

test("a changed answer held 30 s makes one load, not two, and none with no signal", async () => {
  const p = readyPhone({ who: "Aron" });
  await p.store.boot();
  const n0 = p.loads().length;
  p.said.answer = true;
  assert.equal(p.store.readyTick(), 30000, "it must hold 30 s first");
  p.said.t += 29999;
  assert.equal(p.store.readyTick(), 1);
  assert.equal(p.loads().length, n0);
  p.said.t += 1;
  assert.equal(p.store.readyTick(), null);
  assert.equal(p.store.readyTick(), null, "a second call while it runs");
  await p.store.idle();
  assert.equal(p.loads().length, n0 + 1, "one load, not two");
  assert.deepEqual(p.loads().at(-1).args, { ready: true });
  p.said.t += 60000;
  assert.equal(p.store.readyTick(), null);
  await p.store.idle();
  assert.equal(p.loads().length, n0 + 1, "said: nothing more");
  // The answer flips back within 30 s and returns: nothing to say.
  p.said.answer = false;
  p.store.readyTick();
  p.said.t += 10000;
  p.said.answer = true;
  p.store.readyTick();
  p.said.t += 40000;
  p.store.readyTick();
  await p.store.idle();
  assert.equal(p.loads().length, n0 + 1);
  // No signal: held, but nothing goes; with signal back, the next call sends it.
  p.said.answer = false;
  p.store.readyTick();
  p.net.offline = true;
  await p.store.checkRev();
  assert.equal(p.store.state.online, false);
  p.said.t += 30000;
  assert.equal(p.store.readyTick(), null);
  await p.store.idle();
  assert.equal(p.loads().length, n0 + 1, "none with no signal");
  p.net.offline = false;
  await p.store.checkRev();
  p.store.readyTick();
  await p.store.idle();
  assert.equal(p.loads().length, n0 + 2);
  assert.deepEqual(p.loads().at(-1).args, { ready: false });
  // Hidden, or while saving: it waits.
  const hidden = { on: true };
  const qSaid = { answer: null };
  const q = phone({ fake: p.fake, storage: memStorage({ "mat.key": p.fake.personKey("Tess") }), clock: () => p.said.t, getReady: () => qSaid.answer, isHidden: () => hidden.on });
  await q.store.boot();
  const qLoads = () => q.net.sent.filter((b) => b.action === "load").length;
  qSaid.answer = true;
  q.store.readyTick();
  p.said.t += 30000;
  q.store.readyTick();
  await q.store.idle();
  assert.equal(qLoads(), 1, "hidden: nothing");
  hidden.on = false;
  // While saving (a write in flight): nothing either.
  const release = q.net.hold("addExpense");
  q.store.addExpense({ id: "exp0000s96", day: "2037-12-11", title: "Made-up snack", amount: 300, currency: "JPY", paidBy: "Tess", split: ALL });
  q.store.readyTick();
  assert.equal(qLoads(), 1, "while saving: nothing");
  release();
  await q.store.idle();
  q.store.readyTick();
  await q.store.idle();
  assert.equal(qLoads(), 2);
  assert.equal(q.storage.getItem("mat.readySaid"), "1");
});

test("readySaid is set only after the load answered ok; Forget and a refused key clear it and roll", async () => {
  const fake = createFakeBackend(SEED);
  const p = readyPhone({ fake, who: "Mika" });
  p.said.answer = true;
  p.net.failing.add("load");
  await p.store.boot();
  assert.equal(p.storage.getItem("mat.readySaid"), null, "no answer: not said");
  p.net.failing.delete("load");
  p.net.override = (body) => (body.action === "load" ? { ok: false, error: "busy", message: "Someone else is saving right now. Try again in a moment." } : null);
  await p.store.refresh();
  assert.equal(p.storage.getItem("mat.readySaid"), null, "refused as busy: not said");
  p.net.override = null;
  await p.store.refresh();
  assert.equal(p.storage.getItem("mat.readySaid"), "1");
  p.said.answer = false;
  await p.store.refresh();
  assert.equal(p.storage.getItem("mat.readySaid"), "0");
  p.said.answer = null;
  await p.store.refresh();
  assert.equal(p.storage.getItem("mat.readySaid"), "0", "a load with nothing to say leaves it");
  assert.equal(Array.isArray(p.store.state.roll), true);
  p.store.forgot();
  assert.equal(p.store.state.roll, null);
  assert.equal(p.storage.getItem("mat.readySaid"), null);
  // A refused key.
  const q = readyPhone({ fake, who: "Mika" });
  q.said.answer = true;
  await q.store.boot();
  assert.equal(q.storage.getItem("mat.readySaid"), "1");
  assert.equal(Array.isArray(q.store.state.roll), true);
  q.net.override = () => ({ ok: false, error: "bad_key", message: "test" });
  firstRefusedAgo(q.storage);
  await q.store.checkRev();
  assert.equal(q.store.state.keyRefused, true);
  assert.equal(q.store.state.roll, null);
  assert.equal(q.storage.getItem("mat.readySaid"), null);
  // A new link taken from the address: what the old one said is dropped.
  const r = readyPhone({ fake, who: "Mika" });
  r.said.answer = true;
  await r.store.boot();
  assert.equal(r.storage.getItem("mat.readySaid"), "1");
  r.said.answer = null;
  await r.store.boot({ candidate: fake.personKey("Mika") });
  assert.equal(r.storage.getItem("mat.readySaid"), null);
});

test("a phone whose storage refuses mat.readySaid says its answer once, not every 30 s (review M2)", async () => {
  const fake = createFakeBackend(SEED);
  const key = fake.personKey("Aron");
  const base = memStorage({ "mat.key": key });
  const storage = { getItem: base.getItem, removeItem: base.removeItem, key: base.key, get length() { return base.length; }, setItem: (k, v) => { if (k === "mat.readySaid") throw new Error("QuotaExceededError"); base.setItem(k, v); } };
  const said = { answer: null, t: NOW };
  const p = phone({ fake, storage, clock: () => said.t, getReady: () => said.answer });
  await p.store.boot();
  const loads = () => p.net.sent.filter((b) => b.action === "load").length;
  said.answer = true;
  p.store.readyTick();
  for (let i = 0; i < 6; i++) {
    said.t += 31000;
    p.store.readyTick();
    await p.store.idle();
  }
  assert.equal(loads(), 2, "the boot load and one ready load, no more");
  assert.equal(storage.getItem("mat.readySaid"), null);
  assert.equal(JSON.parse(fake.props.SEEN).Aron.r, 1);
});

test("a ready answer the backend could not keep (readyKept false) is said again after 30 s; an old backend's silence counts as kept (review M1)", async () => {
  const fake = createFakeBackend(SEED);
  const key = fake.personKey("Aron");
  const said = { answer: null, t: NOW };
  const p = phone({ fake, storage: memStorage({ "mat.key": key }), clock: () => said.t, getReady: () => said.answer });
  await p.store.boot();
  const loads = () => p.net.sent.filter((b) => b.action === "load").length;
  const realLock = fake.world.withLock_;
  fake.world.withLock_ = () => ({ ok: false, error: "busy", message: "Someone else is saving right now. Try again in a moment." });
  said.answer = true;
  p.store.readyTick();
  said.t += 30000;
  p.store.readyTick();
  await p.store.idle();
  assert.equal(loads(), 2);
  assert.equal(p.storage.getItem("mat.readySaid"), null, "not kept: not said");

  said.t += 10000;
  assert.equal(p.store.readyTick(), 20000, "tried again 30 s after the last try");
  said.t += 20000;
  p.store.readyTick();
  await p.store.idle();
  assert.equal(loads(), 3);
  for (const wait of [60000, 120000, 240000, 480000, 960000, 960000]) {
    assert.equal(p.store.readyTick(), wait, "the retry delay doubles up to sixteen minutes");
    said.t += wait;
    p.store.readyTick();
    await p.store.idle();
  }
  assert.equal(loads(), 9);
  said.t += 960000;
  fake.world.withLock_ = realLock;
  p.store.readyTick();
  await p.store.idle();
  assert.equal(loads(), 10);
  assert.equal(p.storage.getItem("mat.readySaid"), "1");
  // An old backend (no readyKept in its answer): taken as kept.
  const oldAnswer = (await fake({ key, action: "load", args: {} })).data;
  assert.equal("readyKept" in oldAnswer, false);
  const old = phone({ fake, storage: memStorage({ "mat.key": key }), clock: () => said.t, getReady: () => false });
  old.net.override = (body) => (body.action === "load" ? { ok: true, rev: 0, data: JSON.parse(JSON.stringify(oldAnswer)) } : null);
  await old.store.boot();
  assert.equal(old.storage.getItem("mat.readySaid"), "0");
});

// ---------- a line taken back in one tab is never sent by another (#111) ----------

async function twoTabsWithOneLine() {
  const c = twoCopies();
  const one = phone({ storage: c.a });
  await one.store.boot();
  c.deliver("b", null);
  const two = phone({ fake: one.fake, storage: c.b });
  await two.store.boot();
  c.deliver("a", one.store);
  one.net.offline = true;
  two.net.offline = true;
  await one.store.checkRev();
  await two.store.checkRev();
  const tokenA = one.store.addExpense(draft({ title: "A" }));
  const a = idOf(one.store);
  await one.store.idle();
  c.deliver("b", null);
  // the second tab opens late: it restores A from the saved queue
  const late = phone({ fake: one.fake, storage: c.b });
  late.net.offline = true;
  await late.store.boot();
  assert.equal(byId(late.store.state.expenses, a).pending, true);
  return { c, one, two: late, a, tokenA };
}

test("a line taken back in tab 1 is dropped by tab 2 when its queue event arrives, and never sent (#111)", async () => {
  const { c, one, two, a, tokenA } = await twoTabsWithOneLine();
  await one.store.undo(tokenA);
  await one.store.idle();
  c.deliver("b", two.store);
  await two.store.idle();
  assert.equal(byId(two.store.state.expenses, a), undefined, "tab 2 no longer shows it");
  two.net.offline = false;
  await two.store.flush();
  await two.store.idle();
  one.net.offline = false;
  await one.store.flush();
  await one.store.idle();
  assert.equal(sentFor(one.fake, a), 0);
  assert.deepEqual((await backend(one.fake)).expenses.filter((e) => e.id === a), []);
});

test("a line taken back in tab 1 is never sent by tab 2 even with no queue event (a tab asleep): it checks the saved queue before sending (#111)", async () => {
  const { c, one, two, a, tokenA } = await twoTabsWithOneLine();
  await one.store.undo(tokenA);
  c.deliver("b", null); // the write reaches the storage, the event never reaches the store
  two.net.offline = false;
  await two.store.flush();
  await two.store.idle();
  assert.equal(sentFor(one.fake, a), 0);
});

test("a line taken back in tab 1 stays gone when tab 2 reloads, and when tab 2 writes its queue again (#111)", async () => {
  const { c, one, two, a, tokenA } = await twoTabsWithOneLine();
  await one.store.undo(tokenA);
  c.deliver("b", null);
  // tab 2 saves its queue before it has heard of the take-back
  two.store.addExpense(draft({ title: "B" }));
  const b = idOf(two.store);
  await two.store.idle();
  c.deliver("a", null);
  const again = phone({ fake: one.fake, storage: c.b });
  again.net.offline = true;
  await again.store.boot();
  assert.equal(byId(again.store.state.expenses, a), undefined);
  assert.equal(byId(again.store.state.expenses, b).pending, true);
  again.net.offline = false;
  await again.store.flush();
  await again.store.idle();
  assert.equal(sentFor(one.fake, a), 0);
  assert.equal(sentFor(one.fake, b), 1);
});

test("a line kept in tab 1 and sent by tab 2 arrives exactly once, and its tab 2 copy of a line not taken back is never dropped (#111)", async () => {
  const { c, one, two, a } = await twoTabsWithOneLine();
  one.net.offline = false;
  two.net.offline = false;
  await Promise.all([one.store.flush(), two.store.flush()]);
  await one.store.idle();
  await two.store.idle();
  // both tabs may send it (the same id: the backend takes it once)
  assert.deepEqual(await addsOf(one.fake, [a]), [[1, 1]]);
});

test("a line taken back in tab 1 that tab 2 already has on its way is undone on the backend by tab 2 (#111)", async () => {
  const { c, one, two, a, tokenA } = await twoTabsWithOneLine();
  two.net.offline = false;
  const release = two.net.hold("addExpense");
  const flushing = two.store.flush();
  await until(() => two.net.sent.some((r) => r.action === "addExpense"));
  await one.store.undo(tokenA);
  c.deliver("b", two.store);
  release();
  await flushing;
  await two.store.idle();
  const line = (await backend(one.fake)).expenses.find((e) => e.id === a);
  assert.ok(!line || line.deleted === true, "the line is gone from the backend: " + JSON.stringify(line));
  assert.deepEqual(queueOf(c.b), []);
});

test("a note of a taken-back line outlives 14 days while a saved queue holds its line; otherwise it goes when old; never more than 50 (#111 fix round 1, M1)", async () => {
  let t = NOW;
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const p = phone({ storage, clock: () => t });
  await p.store.boot();
  p.net.offline = true;
  await p.store.checkRev();
  for (let i = 0; i < 70; i++) {
    const tok = p.store.addExpense(draft({ title: "L" + i }));
    await p.store.undo(tok);
  }
  await p.store.idle();
  const taken = () => JSON.parse(storage.getItem("mat.taken") || "{}");
  assert.equal(Object.keys(taken()).length, 50);
  assert.deepEqual(queueOf(storage), []);
  // old, and held by no saved queue: dropped at the next take-back
  t += 15 * 24 * 3600 * 1000;
  const tok = p.store.addExpense(draft({ title: "later" }));
  await p.store.undo(tok);
  await p.store.idle();
  assert.equal(Object.keys(taken()).length, 1, "only the new one is left");
  // old, but a saved queue (another copy's) still holds the line: kept
  const keep = "expense:heldlongago01";
  storage.setItem("mat.taken", JSON.stringify({ ...taken(), [keep]: t - 20 * 24 * 3600 * 1000 }));
  storage.setItem("mat.queue", JSON.stringify([{ expense: { id: "heldlongago01", title: "x" }, sent: false }]));
  const tok2 = p.store.addExpense(draft({ title: "again" }));
  await p.store.undo(tok2);
  await p.store.idle();
  assert.ok(keep in taken(), "kept while a saved queue holds it");
});

test("a copy that has not heard of a take-back does not write the line back into the saved queue (#111 fix round 1, M1)", async () => {
  const { c, one, two, a, tokenA } = await twoTabsWithOneLine();
  await one.store.undo(tokenA);
  c.deliver("b", null); // tab 2's storage has the note, its store has not heard
  two.store.addExpense(draft({ title: "B" }));
  await two.store.idle();
  assert.ok(!queueOf(c.b).some((q) => q.expense && q.expense.id === a), "not written back");
});

test("a ticket picture being read when the take-back arrives is not sent (#111 fix round 1, I2)", async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]).toString("base64");
  const c = twoCopies();
  const one = phone({ seed: { stays: [INN] }, storage: c.a });
  await one.store.boot();
  c.deliver("b", null);
  one.net.offline = true;
  await one.store.checkRev();
  const token = one.store.addTicket({ stay: INN.id, who: "", seat: "", page: 1, mime: "image/png", w: 10, h: 10, data: png });
  const id = one.store.state.tickets[0].id;
  await one.store.idle();
  c.deliver("b", null);
  let release;
  const gate = new Promise((r) => { release = r; });
  const two = phone({ fake: one.fake, storage: c.b, ticketData: async () => { await gate; return png; } });
  two.net.offline = true;
  await two.store.boot();
  assert.ok(two.store.state.tickets.some((t) => t.id === id));
  two.net.offline = false;
  const flushing = two.store.flush();
  await new Promise((r) => setTimeout(r, 20)); // tab 2 is reading the picture
  await one.store.undo(token);
  c.deliver("b", two.store);
  release();
  await flushing;
  await two.store.idle();
  assert.equal(two.net.sent.filter((b) => b.action === "addTicket").length, 0);
  assert.equal(one.fake.tables.Tickets.filter((r) => r.id === id).length, 0);
});

test("a wipe takes the notes with it (#111)", async () => {
  const { c, one, tokenA } = await twoTabsWithOneLine();
  await one.store.undo(tokenA);
  assert.ok(c.a.getItem("mat.taken"));
  one.store.forgot();
  assert.equal(c.a.getItem("mat.taken"), null);
});

// ---------- a wipe in another tab takes the trip off this one (#110) ----------

async function twoTabsOnATrip() {
  const c = twoCopies();
  const one = phone({ storage: c.a });
  await one.store.boot();
  c.deliver("b", null);
  const two = phone({ fake: one.fake, storage: c.b });
  await two.store.boot();
  c.deliver("a", one.store);
  assert.equal(two.store.state.status, "ready");
  return { c, one, two };
}
const matKeys = (s) => [...s.map.keys()].filter((k) => k.startsWith("mat."));

test("Forget in tab 1: tab 2 hears mat.key go and takes the trip off itself, to the no-key screen, with nothing written back (#110)", async () => {
  const { c, one, two } = await twoTabsOnATrip();
  assert.ok(two.store.state.people.length > 0);
  one.store.forgot();
  c.deliver("b", two.store);
  await two.store.idle();
  assert.equal(two.store.state.status, "nokey");
  assert.deepEqual(two.store.state.people, []);
  assert.equal(two.store.state.trip, null);
  assert.equal(two.store.state.me, null);
  assert.equal(two.store.state.cleared, null);
  assert.deepEqual(matKeys(c.b), []);
  // later activity in tab 2 writes nothing into the emptied storage
  two.store.queueChanged();
  two.store.storageEvent({ key: "mat.queue", newValue: "[]" });
  two.store.markSeen();
  await two.store.checkRev().catch(() => {});
  await two.store.idle();
  assert.deepEqual(matKeys(c.b), []);
  assert.deepEqual(matKeys(c.a), []);
});

test("localStorage.clear() in another tab (key null) takes the trip off this tab too (#110)", async () => {
  const { c, two } = await twoTabsOnATrip();
  c.b.map.clear();
  two.store.storageEvent({ key: null, newValue: null });
  await two.store.idle();
  assert.equal(two.store.state.status, "nokey");
  assert.deepEqual(two.store.state.people, []);
  assert.deepEqual(matKeys(c.b), []);
});

test("a mat.key removal event while a key is stored again changes nothing (#110)", async () => {
  const { c, two } = await twoTabsOnATrip();
  two.store.storageEvent({ key: "mat.key", newValue: null });
  assert.equal(two.store.state.status, "ready");
  assert.ok(two.store.state.people.length > 0);
  assert.equal(c.b.getItem("mat.key"), KEY);
});

test("a key changed to another person's in another tab: this tab drops its trip and unsent line from memory, sends nothing, writes nothing, and reloads (#110, coordinator ruling)", async () => {
  const { c, two } = await twoTabsOnATrip();
  two.net.offline = true;
  await two.store.checkRev();
  two.store.addExpense(draft({ title: "Old person's line" }));
  await two.store.idle();
  // tab 1 forgets and pastes another person's link
  c.b.map.set("mat.key", "another");
  c.b.map.set("mat.me", "Aron");
  two.net.offline = false;
  two.store.storageEvent({ key: "mat.key", newValue: "another" });
  assert.equal(two.store.state.status, "nokey");
  assert.equal(two.store.state.people.length, 0);
  assert.equal(two.store.outbox().waiting, 0);
  await two.store.flush();
  await two.store.idle();
  assert.equal(two.net.sent.filter((b) => b.action === "addExpense").length, 0, "the old line is never sent");
  assert.equal(c.b.getItem("mat.key"), "another");
  assert.equal(JSON.stringify([...c.b.map.entries()]).includes("another"), true);
});

test("the key changed in another tab reloads this one (#110)", async () => {
  const c = twoCopies();
  let reloads = 0;
  const one = phone({ storage: c.a, seed: SEED });
  await one.store.boot();
  const storage = c.b;
  const api = createApi({ url: URL, getKey: () => storage.getItem("mat.key"), getActor: () => "Mika", fetchImpl: async (u, init) => ({ ok: true, status: 200, text: async () => JSON.stringify(await one.fake(JSON.parse(init.body))) }) });
  const store = createStore({ api, storage, now: () => NOW, wait: async () => {}, reloadPage: () => { reloads++; } });
  await store.boot();
  storage.setItem("mat.key", "another");
  store.storageEvent({ key: "mat.key", newValue: "another" });
  assert.equal(reloads, 1);
  // the same key again is nothing
  const s2 = createStore({ api, storage: memStorage({ "mat.key": KEY, "mat.me": "Mika" }), now: () => NOW, wait: async () => {}, reloadPage: () => { reloads++; } });
  await s2.boot();
  s2.storageEvent({ key: "mat.key", newValue: KEY });
  assert.equal(reloads, 1);
});

test("the key gone in another tab and then another one stored, heard as two events: this tab signs out, sends nothing, and reloads at the second", async () => {
  const c = twoCopies();
  let reloads = 0;
  const one = phone({ storage: c.a, seed: SEED });
  await one.store.boot();
  const storage = c.b;
  const sent = [];
  const api = createApi({ url: URL, getKey: () => storage.getItem("mat.key"), getActor: () => "Mika", fetchImpl: async (u, init) => { sent.push(JSON.parse(init.body).action); return { ok: true, status: 200, text: async () => JSON.stringify(await one.fake(JSON.parse(init.body))) }; } });
  const store = createStore({ api, storage, now: () => NOW, wait: async () => {}, reloadPage: () => { reloads++; } });
  await store.boot();
  // Another key heard first while signed in elsewhere is covered above; here the removal is heard on its own.
  storage.removeItem("mat.key");
  store.storageEvent({ key: "mat.key", newValue: null });
  assert.equal(store.state.status, "nokey");
  assert.equal(reloads, 0, "signed out, not reloaded");
  store.storageEvent({ key: "mat.key", newValue: null });
  assert.equal(reloads, 0, "still no key: nothing");
  const n = sent.length;
  storage.setItem("mat.key", "another");
  await store.flush();
  await store.idle();
  assert.equal(sent.length, n, "nothing is sent while signed out, whatever key is stored");
  store.storageEvent({ key: "mat.key", newValue: "another" });
  assert.equal(reloads, 1, "reloaded at the second event");
  store.storageEvent({ key: "mat.key", newValue: "another" });
  assert.equal(reloads, 1, "once");
  // A tab whose own link was refused keeps its screen: another tab's key is not a reason to reload it.
  let other = 0;
  const bad = memStorage({ "mat.key": "wrong", "mat.me": "Mika" });
  const p = phone({ storage: bad, seed: SEED, reloadPage: () => { other++; } });
  await p.store.boot();
  assert.equal(p.store.state.status, "nokey");
  bad.setItem("mat.key", "another");
  p.store.storageEvent({ key: "mat.key", newValue: "another" });
  assert.equal(other, 0);
});

test("a refused key in tab 1 that kept lines: tab 2 ends on the plain signed-out screen and leaves the kept lines in storage as they are (#110 fix round 1, I1)", async () => {
  const { c, one, two, a, b } = await twoTabsEachWithALine();
  one.net.offline = false;
  one.net.override = () => ({ ok: false, error: "bad_key", message: "That link no longer works." });
  firstRefusedAgo(c.a);
  await one.store.checkRev();
  await one.store.idle();
  c.deliver("b", two.store);
  await two.store.idle();
  assert.equal(two.store.state.status, "nokey");
  assert.equal(two.store.state.cleared, null);
  assert.equal(two.store.state.keyRefused, false);
  c.deliver("a", one.store);
  for (const copy of [c.a, c.b]) assert.deepEqual(queueOf(copy).map((q) => q.expense.id), [a, b]);
  assert.equal(c.b.getItem("mat.key"), null);
});

test("Forget in tab 1 with mat.key removed BEFORE mat.queue: tab 2 hears only the key go and writes nothing, ends signed out (#110 fix round 1, I1)", async () => {
  const init = { "mat.key": KEY, "mat.me": "Mika", "mat.queue": "[]" };
  const copies = { a: memStorage(init), b: memStorage(init) };
  const toB = [];
  const toA = [];
  const hook = (c, out) => {
    const set = c.setItem;
    const remove = c.removeItem;
    c.setItem = (k, v) => { set(k, v); out.push({ key: k, newValue: String(v) }); };
    c.removeItem = (k) => { remove(k); out.push({ key: k, newValue: null }); };
  };
  hook(copies.a, toB);
  hook(copies.b, toA);
  const apply = (to, ev) => (ev.newValue === null ? copies[to].map.delete(ev.key) : copies[to].map.set(ev.key, ev.newValue));
  const one = phone({ storage: copies.a });
  await one.store.boot();
  toB.splice(0).forEach((e) => apply("b", e));
  const two = phone({ fake: one.fake, storage: copies.b });
  await two.store.boot();
  toA.splice(0);
  two.net.offline = true;
  await two.store.checkRev();
  two.store.addExpense(draft({ title: "Ramen" }));
  await two.store.idle();
  toA.splice(0).forEach((e) => apply("a", e));
  toB.splice(0);
  assert.equal(queueOf(copies.b).length, 1);
  // Forget in tab 1: the key goes first, then the rest
  one.store.forgot();
  const events = toB.splice(0);
  const keyAt = events.findIndex((e) => e.key === "mat.key" && e.newValue === null);
  const queueAt = events.findIndex((e) => e.key === "mat.queue" && e.newValue === null);
  assert.ok(keyAt >= 0 && queueAt > keyAt, "the key is removed before the queue: " + JSON.stringify(events.map((e) => e.key)));
  // tab 2 applies and hears only the first removal
  for (const e of events.slice(0, keyAt + 1)) apply("b", e);
  two.store.storageEvent(events[keyAt]);
  await two.store.idle();
  assert.deepEqual(toA, [], "tab 2 wrote nothing into the storage");
  assert.equal(two.store.state.status, "nokey");
  assert.equal(two.store.state.cleared, null);
  for (const e of events.slice(keyAt + 1)) { apply("b", e); two.store.storageEvent(e); }
  await two.store.idle();
  assert.deepEqual(toA, []);
  assert.deepEqual(matKeys(copies.b), []);
  assert.deepEqual(matKeys(copies.a), []);
});

// ---------- wave C2 (#7): the phone side of the security minor items ----------

const HELD = (n, who) => (n === 1 ? "1 line" : n + " lines") + " by " + who + (n === 1 ? " is" : " are") + " kept on this phone, not sent. Settings → Sign out drops " + (n === 1 ? "it." : "them.");
const notices = (p) => {
  const seen = [];
  p.store.subscribe((s) => { if (s.notice && seen.at(-1) !== s.notice) seen.push(s.notice); });
  return seen;
};
const addedByOf = async (fake, title) => (await backend(fake)).expenses.filter((e) => e.title === title).map((e) => e.addedBy);
// A phone on `key` that adds the lines `titles` with no signal (as `who`).
async function offlineLines(fake, storage, who, titles) {
  const p = phone({ fake, storage });
  await p.store.boot();
  p.net.offline = true;
  for (const title of titles) p.store.addExpense(draft({ paidBy: who, title }));
  await p.store.idle();
  p.net.offline = false;
  return p;
}

test("C2 F-2 (fix round 1): another person's link opens at once; the other person's line is held on the phone, never sent, and the bar says so once", async () => {
  const fake = createFakeBackend(SEED);
  const aron = fake.personKey("Aron");
  // Not Mika: the owner's phone does not take a friend's link (issue 92, tests/links.test.js).
  const tess = fake.personKey("Tess");
  const storage = memStorage({ "mat.key": aron });
  const p = await offlineLines(fake, storage, "Aron", ["Aron's ramen"]);
  const said = notices(p);
  const sentBefore = p.net.sent.length;
  await p.store.boot({ candidate: tess });
  await p.store.idle();
  await p.store.checkRev();
  await p.store.flush();
  await p.store.idle();
  assert.equal(storage.getItem("mat.key"), tess, "the link opens at once");
  assert.deepEqual([p.store.state.me, p.store.state.personal, p.store.state.status], ["Tess", true, "ready"]);
  assert.deepEqual(await addedByOf(fake, "Aron's ramen"), [], "never written as Tess");
  assert.equal(p.net.sent.slice(sentBefore).some((b) => b.action === "addExpense"), false, "never even sent");
  assert.deepEqual(queueOf(storage).map((q) => q.expense.title), ["Aron's ramen"], "kept on the phone");
  assert.deepEqual(p.store.state.held, { n: 1, who: "Aron" });
  assert.deepEqual(said, [HELD(1, "Aron")], "said once");
  assert.deepEqual([p.store.outbox().unsent, p.store.outbox().waiting, p.store.unsentCount()], [0, 0, 1], "not counted as on its way; Forget still counts it");
  // Tess's own new line goes out as Tess.
  p.store.addExpense(draft({ paidBy: "Tess", title: "Tess's tea" }));
  await p.store.idle();
  assert.deepEqual(await addedByOf(fake, "Tess's tea"), ["Tess"]);
  assert.deepEqual(await addedByOf(fake, "Aron's ramen"), []);
  // Aron's own link opened here again: the held line goes out, as Aron.
  await p.store.boot({ candidate: aron });
  await p.store.idle();
  assert.equal(storage.getItem("mat.key"), aron);
  assert.deepEqual(await addedByOf(fake, "Aron's ramen"), ["Aron"]);
  assert.equal(p.store.state.held, null);
  assert.deepEqual(queueOf(storage), []);
});

test("C2 fix round 1, I1: a refused phone's kept line is held under the next person's link, and goes out when its own person's new link is opened", async () => {
  const fake = createFakeBackend(SEED);
  const storage = memStorage({ "mat.key": fake.personKey("Aron") });
  const p = await offlineLines(fake, storage, "Aron", ["Aron line"]);
  fake.world.newLinkForPerson2(); // Aron's link is replaced: this phone is refused
  firstRefusedAgo(storage);
  await p.store.checkRev();
  await p.store.idle();
  assert.deepEqual(p.store.state.cleared, { kept: 1 });
  // Tess's link is put on this phone (pasted, or opened from the address on a phone with no key).
  storage.setItem("mat.key", fake.personKey("Tess"));
  const q = phone({ fake, storage });
  const said = notices(q);
  await q.store.boot();
  await q.store.idle();
  await q.store.checkRev();
  await q.store.idle();
  assert.equal(q.store.state.me, "Tess");
  assert.deepEqual(await addedByOf(fake, "Aron line"), [], "never written as Tess");
  assert.equal(q.net.sent.some((b) => b.action === "addExpense"), false);
  assert.deepEqual(q.store.state.held, { n: 1, who: "Aron" });
  assert.deepEqual(said, [HELD(1, "Aron")]);
  // Aron's new link (from the owner) opened on this phone: it goes out as Aron.
  const fresh = fake.personKey("Aron");
  const r = phone({ fake, storage });
  await r.store.boot({ candidate: fresh });
  await r.store.idle();
  assert.deepEqual(await addedByOf(fake, "Aron line"), ["Aron"]);
  assert.deepEqual(queueOf(storage), []);
});

test("C2 fix round 1, I2: two tabs on Aron, another person's link taken in one: neither Aron line is ever written as Mika, in either tab or after a reload", async () => {
  const fake = createFakeBackend(SEED);
  const aron = fake.personKey("Aron");
  const mika = fake.personKey("Mika");
  const storage = memStorage({ "mat.key": aron });
  const a = await offlineLines(fake, storage, "Aron", ["L1"]);
  // Tab B, on the same storage and still Aron, adds L2 with no signal; tab A hears it.
  const b = phone({ fake, storage });
  b.net.offline = true;
  await b.store.boot();
  b.store.addExpense(draft({ paidBy: "Aron", title: "L2" }));
  await b.store.idle();
  a.store.storageEvent({ key: "mat.queue", newValue: storage.getItem("mat.queue") });
  // Mika's link comes in on tab A.
  await a.store.boot({ candidate: mika });
  await a.store.idle();
  assert.equal(storage.getItem("mat.key"), mika);
  // Tab B hears the key change (it reloads in the app); and every tab starts again on this storage.
  b.store.storageEvent({ key: "mat.key", newValue: mika });
  b.net.offline = false;
  await a.store.checkRev();
  await a.store.flush();
  await a.store.idle();
  for (let i = 0; i < 2; i++) {
    const again = phone({ fake, storage });
    await again.store.boot();
    await again.store.flush();
    await again.store.idle();
    assert.deepEqual(again.store.state.held, { n: 2, who: "Aron" }, "start " + (i + 1));
  }
  assert.deepEqual([...(await addedByOf(fake, "L1")), ...(await addedByOf(fake, "L2"))], [], "never written as Mika");
  assert.deepEqual(queueOf(storage).map((q) => q.expense.title).sort(), ["L1", "L2"]);
});

test("C2 fix round 1: the held line is said once per start (and when it changes); You's row keeps it (state.held) after a later notice", async () => {
  const fake = createFakeBackend(SEED);
  const aron = fake.personKey("Aron");
  const storage = memStorage({ "mat.key": aron });
  const p = await offlineLines(fake, storage, "Aron", ["One", "Two"]);
  const said = notices(p);
  await p.store.boot({ candidate: fake.personKey("Tess") });
  await p.store.idle();
  assert.deepEqual(said, [HELD(2, "Aron")]);
  p.store.clearNotice();
  p.store.notify("Something else.");
  p.store.clearNotice();
  await p.store.checkRev();
  await p.store.idle();
  assert.deepEqual(said, [HELD(2, "Aron"), "Something else."], "not said again while unchanged");
  assert.deepEqual(p.store.state.held, { n: 2, who: "Aron" }, "still there for You's row");
  // Said again at the next start.
  const again = phone({ fake, storage });
  const saidAgain = notices(again);
  await again.store.boot();
  await again.store.idle();
  assert.deepEqual(saidAgain, [HELD(2, "Aron")]);
});

test("C2 F-2: the same person's new link switches at once with their unsent line (it goes out as them)", async () => {
  const fake = createFakeBackend(SEED);
  const old = fake.personKey("Aron");
  const storage = memStorage({ "mat.key": old });
  const p = await offlineLines(fake, storage, "Aron", ["Kept"]);
  const fresh = fake.personKey("Aron"); // the owner replaced Aron's link
  const said = notices(p);
  await p.store.boot({ candidate: fresh });
  await p.store.idle();
  assert.equal(storage.getItem("mat.key"), fresh);
  assert.deepEqual(await addedByOf(fake, "Kept"), ["Aron"]);
  assert.deepEqual(said, []);
});

test("C2 F-2: Forget this phone drops held lines with everything else; nothing is sent after it", async () => {
  const fake = createFakeBackend(SEED);
  const storage = memStorage({ "mat.key": fake.personKey("Aron") });
  const p = await offlineLines(fake, storage, "Aron", ["Lost"]);
  await p.store.boot({ candidate: fake.personKey("Mika") });
  await p.store.idle();
  assert.deepEqual(p.store.state.held, { n: 1, who: "Aron" });
  p.store.forgot();
  const before = p.net.sent.length;
  await p.store.checkRev();
  await p.store.flush();
  await p.store.idle();
  assert.equal(p.net.sent.length, before);
  assert.deepEqual([...storage.map.keys()], []);
  assert.deepEqual([p.store.state.status, p.store.state.held], ["nokey", null]);
});

test("C2 F-7: the release check's key in the address never replaces a stored shared key (only a person's own link does)", async () => {
  const fake = createFakeBackend(SEED);
  const p = await opened(fake, KEY, fake.CHECK_KEY, { "mat.me": "Mika" });
  assert.equal(p.storage.getItem("mat.key"), KEY);
  assert.deepEqual([p.store.state.status, p.store.state.me, p.store.state.personal], ["ready", "Mika", false]);
});

test("C2 F-8: an address key that could not be checked (no signal, a server error) says so in one line; the phone stays on its own link", async () => {
  const fake = createFakeBackend(SEED);
  const aron = fake.personKey("Aron");
  const mika = fake.personKey("Mika");
  const storage = memStorage({ "mat.key": aron });
  const p = phone({ fake, storage });
  await p.store.boot();
  p.net.override = (b) => (b.key === mika ? { ok: false, error: "server", message: "x" } : null);
  await p.store.boot({ candidate: mika });
  await p.store.idle();
  assert.equal(storage.getItem("mat.key"), aron);
  assert.equal(p.store.state.notice, "That link couldn’t be checked just now. Open it again in a few minutes.");
  p.net.override = null;
  p.store.clearNotice();
  p.net.offline = true;
  await p.store.boot({ candidate: mika });
  assert.equal(storage.getItem("mat.key"), aron);
  assert.equal(p.store.state.notice, "That link couldn’t be checked just now. Open it again once you have signal.");
});

test("C2 V-5: a refusal that drops an unsent ticket picture says so, with the count", async () => {
  const fake = createFakeBackend({ ...SEED, stays: [INN] });
  const key = fake.personKey("Aron");
  const storage = memStorage({ "mat.key": key });
  const p = phone({ fake, storage });
  await p.store.boot();
  p.net.knownOffline = true;
  p.store.addExpense(draft({ paidBy: "Aron", title: "Mine" }));
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");
  for (const page of [1, 2]) p.store.addTicket({ stay: INN.id, who: "", seat: "", page, mime: "image/png", w: 10, h: 10, data: png });
  await p.store.idle();
  fake.world.newLinkForPerson2();
  p.net.knownOffline = false;
  firstRefusedAgo(storage);
  await p.store.checkRev();
  await p.store.idle();
  assert.deepEqual(p.store.state.cleared, { kept: 1, pictures: 2 });
  assert.equal(queueOf(storage).some((q) => q.ticket), false, "the pictures still come off the phone");
});

test("C2 V-7: a link pasted with no signal after Forget this phone is kept, and the next check opens the trip", async () => {
  const fake = createFakeBackend(SEED);
  const storage = memStorage({ "mat.key": KEY, "mat.me": "Mika" });
  const p = phone({ fake, storage });
  await p.store.boot();
  p.store.forgot();
  assert.equal(p.store.state.status, "nokey");
  storage.setItem("mat.key", KEY); // what app.js onKey does, then boot
  p.net.offline = true;
  await p.store.boot();
  assert.deepEqual([p.store.state.status, p.store.state.linkKept, p.store.state.keyRefused], ["nokey", true, false]);
  p.net.offline = false;
  await p.store.checkRev();
  await p.store.idle();
  assert.deepEqual([p.store.state.status, p.store.state.linkKept], ["ready", false]);
});

// ---------- wave C2 fix round 2: a tab speaks only under its own key ----------

test("C2 fix round 2, R1-I1 probe 1: another tab stored Mika's link first; this tab (Aron) sending its line on signal sends nothing, drops its memory and reloads; the line stays held", async () => {
  const fake = createFakeBackend(SEED);
  const aron = fake.personKey("Aron");
  const mika = fake.personKey("Mika");
  const storage = memStorage({ "mat.key": aron });
  let reloads = 0;
  const b = phone({ fake, storage, reloadPage: () => reloads++ });
  await b.store.boot();
  b.net.offline = true;
  b.store.addExpense(draft({ paidBy: "Aron", title: "B line" }));
  await b.store.idle();
  // Tab A opens Mika's address link: mat.key is Mika's now.
  const a = phone({ fake, storage });
  await a.store.boot({ candidate: mika });
  await a.store.idle();
  assert.equal(storage.getItem("mat.key"), mika);
  // Tab B gets signal and sends before its storage event has run.
  b.net.offline = false;
  const sentBefore = b.net.sent.length;
  await b.store.flush();
  await b.store.idle();
  assert.equal(b.net.sent.length, sentBefore, "nothing sent under any key");
  assert.deepEqual(await addedByOf(fake, "B line"), [], "never written as Mika");
  assert.deepEqual([reloads, b.store.state.status, b.store.state.expenses.length], [1, "nokey", 0], "the key-changed path: memory dropped, the page reloads");
  assert.deepEqual(queueOf(storage).map((q) => q.expense.title), ["B line"]);
  // After the reload it is Mika's tab, and the line is held.
  const again = phone({ fake, storage });
  await again.store.boot();
  await again.store.flush();
  await again.store.idle();
  assert.deepEqual(again.store.state.held, { n: 1, who: "Aron" });
  assert.deepEqual(await addedByOf(fake, "B line"), []);
});

test("C2 fix round 2, R1-I1 probe 2: a write answered busy, the stored key changed before the retry: the retry is not sent; the line is not written as the new key's person", async () => {
  const fake = createFakeBackend(SEED);
  const aron = fake.personKey("Aron");
  const mika = fake.personKey("Mika");
  const storage = memStorage({ "mat.key": aron });
  let reloads = 0;
  const p = phone({ fake, storage, reloadPage: () => reloads++ });
  await p.store.boot();
  let busy = 0;
  p.net.override = (body) => {
    if (body.action !== "addExpense" || busy++) return null;
    storage.setItem("mat.key", mika); // another tab stores Mika's link while this one waits to retry
    return { ok: false, error: "busy", message: "Busy." };
  };
  p.store.addExpense(draft({ paidBy: "Aron", title: "Busy line" }));
  await p.store.idle();
  assert.equal(p.net.sent.filter((b) => b.action === "addExpense").length, 1, "the retry is not sent");
  assert.deepEqual(await addedByOf(fake, "Busy line"), []);
  assert.equal(reloads, 1);
  assert.deepEqual(queueOf(storage).map((q) => q.expense.title), ["Busy line"], "kept for Aron's link");
});

test("C2 fix round 2: every request carries the tab's own key, never one read from storage at send time", async () => {
  const fake = createFakeBackend(SEED);
  const aron = fake.personKey("Aron");
  const storage = memStorage({ "mat.key": aron });
  const p = phone({ fake, storage });
  await p.store.boot();
  p.store.addExpense(draft({ paidBy: "Aron", title: "Own" }));
  await p.store.checkRev();
  await p.store.idle();
  assert.ok(p.net.sent.length >= 3);
  assert.equal(p.net.sent.every((b) => b.key === aron), true);
  assert.deepEqual(await addedByOf(fake, "Own"), ["Aron"]);
});

test("C2 fix round 2 (re-review m1): a refusal keeps another person's held lines as well as the person's own; neither goes out under another link", async () => {
  const fake = createFakeBackend(SEED);
  const storage = memStorage({ "mat.key": fake.personKey("Aron") });
  const p = await offlineLines(fake, storage, "Aron", ["Aron held"]);
  const tess = fake.personKey("Tess");
  await p.store.boot({ candidate: tess });
  await p.store.idle();
  p.net.offline = true;
  p.store.addExpense(draft({ paidBy: "Tess", title: "Tess own" }));
  await p.store.idle();
  p.net.offline = false;
  assert.deepEqual(p.store.state.held, { n: 1, who: "Aron" });
  fake.personKey("Tess"); // Tess's link replaced: this phone is refused
  firstRefusedAgo(storage);
  await p.store.checkRev();
  await p.store.idle();
  assert.deepEqual(p.store.state.cleared, { kept: 1 }, "the screen speaks of the person's own line");
  assert.deepEqual(queueOf(storage).map((q) => q.expense.title).sort(), ["Aron held", "Tess own"]);
  // Mika's link here: neither goes out.
  storage.setItem("mat.key", fake.personKey("Mika"));
  const q = phone({ fake, storage });
  await q.store.boot();
  await q.store.idle();
  assert.deepEqual(q.store.state.held, { n: 2, who: null });
  assert.deepEqual([...(await addedByOf(fake, "Aron held")), ...(await addedByOf(fake, "Tess own"))], []);
});

test("C2 fix round 2 (re-review m2): an address link is taken with its person before the key is stored, even from a load without the trip's lists", async () => {
  const fake = createFakeBackend(SEED);
  const storage = memStorage({ "mat.key": fake.personKey("Aron") });
  const p = await offlineLines(fake, storage, "Aron", ["Aron line"]);
  const mika = fake.personKey("Mika");
  let first = true;
  p.net.override = (b) => (b.key === mika && b.action === "load" && first ? ((first = false), { ok: true, rev: 1, data: { personal: true, me: "Mika" } }) : null);
  p.net.hold("load")(); // the address link's own load answers at once
  const release = p.net.hold("load"); // the load after it waits
  const booting = p.store.boot({ candidate: mika });
  await until(() => p.net.sent.filter((b) => b.action === "load" && b.key === mika).length === 2);
  // The key is stored and the next load has not answered: the phone is already Mika, never Aron on Mika's key.
  assert.equal(storage.getItem("mat.key"), mika);
  assert.deepEqual([p.store.state.personal, p.store.state.me], [true, "Mika"]);
  release();
  await booting;
  await p.store.idle();
  assert.equal(p.store.state.me, "Mika");
  assert.deepEqual(await addedByOf(fake, "Aron line"), [], "never sent as Mika");
});

test("C2 re-review 2, m3: a busy retry that wakes after a refusal and a new link: the old line is not sent under the new key; it is kept and held", async () => {
  const fake = createFakeBackend(SEED);
  const storage = memStorage({ "mat.key": fake.personKey("Aron") });
  const mika = fake.personKey("Mika");
  let p = null;
  let fired = false;
  p = phone({
    fake, storage,
    // During the busy delay: Aron's link is replaced (this phone is refused), then Mika's link is pasted.
    onWait: async () => {
      if (fired) return;
      fired = true;
      fake.personKey("Aron");
      await p.store.checkRev();
      storage.setItem("mat.key", mika);
      await p.store.boot();
    },
  });
  await p.store.boot();
  let busy = 0;
  p.net.override = (b) => (b.action === "addExpense" && !busy++ ? { ok: false, error: "busy", message: "Busy." } : null);
  p.store.addExpense(draft({ paidBy: "Aron", title: "Retry line" }));
  await p.store.idle();
  assert.equal(fired, true);
  assert.deepEqual(await addedByOf(fake, "Retry line"), [], "never written as Mika");
  assert.deepEqual(queueOf(storage).map((q) => q.expense.title), ["Retry line"], "kept on the phone");
  assert.deepEqual([p.store.state.me, p.store.state.held], ["Mika", { n: 1, who: "Aron" }]);
});

test("#119 fix round 1: undoing the edit that gave a held line its rate takes the rate off again; balances as before the edit", async () => {
  const fake = createFakeBackend(HELD_SEED);
  fake.tables.Expenses[1].rate = "";
  const p = phone({ fake });
  p.store.subscribe(draw);
  await p.store.boot();
  const names = p.store.state.people.map((x) => x.name);
  const before = balances(names, p.store.state.expenses, p.store.state.payments);
  const t = p.store.updateExpense("exp00012", { amount: 4000 });
  await p.store.idle();
  assert.equal(byId(p.store.state.expenses, "exp00012").rate, 111);
  p.store.undo(t);
  // Held again at once, and after the backend's answer.
  assert.deepEqual(p.store.state.noRate.map((e) => [e.id, e.amount]), [["exp00012", 3000]]);
  await p.store.idle();
  await p.store.refresh();
  assert.deepEqual(p.store.state.noRate.map((e) => [e.id, e.amount]), [["exp00012", 3000]]);
  assert.equal(byId(p.store.state.expenses, "exp00012"), undefined);
  assert.ok(!(Number(fake.tables.Expenses[1].rate) > 0), "the rate cell is blank again");
  assert.deepEqual(balances(names, p.store.state.expenses, p.store.state.payments), before);
});

// ---------- issue #94: papers for the whole trip ----------

test("#94: addPaper, updatePaper and removePaper: shown at once, sent, on the bar; undo from the bar brings it back; papersReady from the load", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  assert.equal(p.store.state.papersReady, true);
  assert.deepEqual(p.store.state.papers, []);
  const t = p.store.addPaper({ kind: "esim", title: "eSIM", note: "Scan it when we land" }, { id: "paperESIM001", ...QUIET });
  assert.equal(byId(p.store.state.papers, "paperESIM001").title, "eSIM", "shown at once");
  const out = await p.store.outcome(t);
  await p.store.idle();
  assert.equal(out.saved, true);
  assert.deepEqual(p.net.sent.find((b) => b.action === "addPaper").args, { paper: { kind: "esim", title: "eSIM", note: "Scan it when we land", id: "paperESIM001" } });
  assert.equal(byId(p.store.state.papers, "paperESIM001").addedBy, "Mika");
  await p.store.outcome(p.store.updatePaper("paperESIM001", { note: "Needs Wi-Fi once" }, QUIET));
  await p.store.idle();
  assert.deepEqual(p.net.sent.find((b) => b.action === "updatePaper").args, { id: "paperESIM001", patch: { note: "Needs Wi-Fi once" } });
  assert.equal(p.fake.tables.Papers[0].note, "Needs Wi-Fi once");
  const rm = p.store.removePaper("paperESIM001");
  await p.store.idle();
  assert.deepEqual([p.store.state.lastChange.kind, p.store.state.lastChange.action], ["paper", "delete"]);
  await p.store.refresh();
  assert.equal(byId(p.store.state.papers, "paperESIM001"), undefined, "a removed paper is not loaded");
  await p.store.undo(rm);
  await p.store.idle();
  await p.store.refresh();
  assert.equal(byId(p.store.state.papers, "paperESIM001").deleted, false, "back from the bar");
  assert.deepEqual(queueOf(p.storage), []);
});

test("#94: a paper is not queued with no signal; a paper's picture waits on the phone with its paper and goes up on it", async () => {
  const kept = new Map();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");
  const p = phone({ seed: {}, ticketData: async (id) => kept.get(id) || null });
  await p.store.boot();
  await p.store.outcome(p.store.addPaper({ kind: "pass", title: "Rail pass", note: "" }, { id: "paperPASS001", ...QUIET }));
  p.net.knownOffline = true;
  assert.deepEqual(await p.store.outcome(p.store.addPaper({ kind: "other", title: "Visa", note: "" }, { id: "paperVISA001", ...QUIET })), { saved: false, reason: "notSent" });
  assert.equal(byId(p.store.state.papers, "paperVISA001"), undefined);
  const token = p.store.addTicket({ paper: "paperPASS001", who: "Aron", seat: "", page: 1, mime: "image/png", w: 10, h: 10, data: png, role: "booking" });
  const id = p.store.state.tickets[0].id;
  kept.set(id, png);
  assert.deepEqual([p.store.state.tickets[0].paper, p.store.state.tickets[0].stop, p.store.state.tickets[0].role], ["paperPASS001", "", undefined]);
  assert.equal((await p.store.ticketOutcome(token)).reason, "queued");
  assert.equal(queueOf(p.storage)[0].ticket.paper, "paperPASS001");
  p.net.knownOffline = false;
  await p.store.flush();
  await p.store.idle();
  const row = p.fake.tables.Tickets.find((r) => r.id === id);
  assert.deepEqual([row.paper, row.stop, row.stay], ["paperPASS001", "", ""]);
});

test("#94 fix 1: this phone tells the backend it knows papers on every History read and undo, so a paper's line can be undone here", async () => {
  const p = phone({ seed: {} });
  await p.store.boot();
  await p.store.outcome(p.store.addPaper({ kind: "esim", title: "eSIM", note: "" }, { id: "paperESIM001", ...QUIET }));
  await p.store.idle();
  const rm = p.store.removePaper("paperESIM001");
  await p.store.idle();
  await p.store.undo(rm);
  await p.store.idle();
  await p.store.loadHistory();
  const sent = p.net.sent.filter((b) => b.action === "undo" || b.action === "history");
  assert.ok(sent.length >= 2);
  assert.ok(sent.every((b) => b.args.papers === true), JSON.stringify(sent.map((b) => b.args)));
  assert.equal(p.fake.tables.Papers[0].deleted_at, "", "the undo landed");
  const line = p.store.state.history.entries.find((e) => e.kind === "paper" && e.summary === "added a paper: eSIM");
  assert.ok(line);
});

// ---- #164: no double stamp of one transfer ----

// What is said of a payment that did not go through, until it is read (the bar's Close).
const saidOf = (p) => p.store.toldNow().map((t) => t.text).join(" | ");

test("#164 stampFresh: a transfer stamped on another phone since this one loaded is not stamped again; it says who and when", async () => {
  const a = phone({ seed: OWES, me: "Mika" });
  await a.store.boot();
  const b = phone({ fake: a.fake, me: "Aron" });
  await b.store.boot();
  a.store.addPayment({ from: "Aron", to: "Mika", cad: 1500 });
  await a.store.idle();
  const sent = b.net.sent.length;
  b.store.stampFresh({ from: "Aron", to: "Mika", cad: 1500 });
  await b.store.idle();
  assert.match(saidOf(b), SAID);
  assert.deepEqual(b.net.sent.slice(sent).map((x) => x.action), ["rev", "load"], "the trip had moved: a load, and no stamp sent");
  assert.equal(a.fake.tables.Settlements.length, 1);
  assert.equal(b.store.state.payments.length, 1, "the slip shows the one stamp");
});

test("#164 stampFresh: nothing new between the two: a small check, no load, then the stamp", async () => {
  const p = phone({ seed: OWES, me: "Aron" });
  await p.store.boot();
  const sent = p.net.sent.length;
  const token = await p.store.stampFresh({ from: "Aron", to: "Mika", cad: 100 });
  assert.equal(typeof token, "string");
  await p.store.idle();
  assert.deepEqual(p.net.sent.slice(sent).map((x) => x.action), ["rev", "addPayment"]);
  assert.equal(p.fake.tables.Settlements.length, 1);
});

test("#164 stampFresh with no signal stamps as before; the queued stamp, refused when it is sent, leaves the queue and is said once", async () => {
  const a = phone({ seed: OWES, me: "Mika" });
  await a.store.boot();
  const b = phone({ fake: a.fake, me: "Aron" });
  await b.store.boot();
  b.net.knownOffline = true;
  const token = await b.store.stampFresh({ from: "Aron", to: "Mika", cad: 1500 });
  assert.equal(typeof token, "string", "stamped on the phone");
  assert.equal(b.store.state.payments.length, 1);
  assert.equal(b.store.state.payments[0].pending, true);
  // Meanwhile Mika's phone stamps the same transfer.
  a.store.addPayment({ from: "Aron", to: "Mika", cad: 1500 });
  await a.store.idle();
  b.net.knownOffline = false;
  await b.store.flush();
  await b.store.idle();
  assert.match(saidOf(b), SAID);
  assert.equal(a.fake.tables.Settlements.length, 1, "nothing written");
  b.store.readTold(b.store.toldNow()[0].id);
  const tries = b.net.sent.filter((x) => x.action === "addPayment").length;
  await b.store.flush();
  await b.store.checkRev();
  await b.store.idle();
  assert.equal(b.net.sent.filter((x) => x.action === "addPayment").length, tries, "never sent again");
  assert.equal(saidOf(b), "", "said once");
  assert.equal(b.store.state.payments.filter((x) => !x.removed).length, 1, "only Mika's stamp on the slip");
});

// ---- the stamp lands on the tap; the check runs behind it, before it is sent ----

const PAY = { from: "Aron", to: "Mika", cad: 100 };
const payRows = (fake) => (fake.tables.Settlements || []).map((r) => ({ id: r.id, live: !r.removed_at, by: r.stamped_by }));
const liveRows = (fake) => payRows(fake).filter((r) => r.live);
const pays = (p) => p.net.sent.filter((x) => x.action === "addPayment");
// Mika's phone stamps part of what Aron owes: with C$1,500 owed the backend's own net would take a second one.
async function otherStamps(fake, cad = 100) {
  const a = phone({ fake, me: "Mika" });
  await a.store.boot();
  a.store.addPayment({ from: "Aron", to: "Mika", cad });
  await a.store.idle();
}
async function twoPhones(over = {}) {
  const b = phone({ seed: OWES, me: "Aron", ...over });
  await b.store.boot();
  return b;
}
const reopen = (p, over = {}) => phone({ fake: p.fake, storage: p.storage, me: "Aron", ...over });
// (The fake backend dates by the real clock, the phone by a made-up one: the day may be said.)
const SAID = /^Mika already stamped C\$1(?:00|,500)\.00 (?:on \w+ \w+ \d+ )?at \d\d:\d\d$/;

test("the stamp is drawn and kept in the same tick as the tap, and sent only once the check behind it has answered", async () => {
  const p = await twoPhones();
  const release = p.net.hold("rev");
  const token = p.store.stampFresh(PAY);
  assert.equal(typeof token, "string", "a token at once, not a promise");
  assert.deepEqual(p.store.state.payments.map((x) => [x.cad, x.pending]), [[100, true]]);
  assert.equal(p.store.state.lastChange.token, token, "with its Undo on the bar");
  assert.equal(queueOf(p.storage)[0].sent, false, "kept on the phone, said to be unsent");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(pays(p).length, 0, "held while the check is out, however slow");
  release();
  await p.store.idle();
  assert.equal(pays(p).length, 1);
  assert.equal(liveRows(p.fake).length, 1);
  assert.deepEqual(queueOf(p.storage), []);
});

test("a match found behind the drawn stamp withdraws it: never sent, never drawn beside the other, and the bar says who and when", async () => {
  const p = await twoPhones();
  await otherStamps(p.fake);
  let most = 0;
  p.store.subscribe((s) => { most = Math.max(most, s.payments.filter((x) => !x.removed).length); });
  p.store.stampFresh(PAY);
  assert.equal(p.store.state.payments.length, 1, "drawn at once");
  await p.store.idle();
  assert.match(saidOf(p), SAID);
  assert.equal(p.store.state.lastChange, null, "no Undo left for a stamp that is gone");
  assert.equal(pays(p).length, 0);
  assert.equal(liveRows(p.fake).length, 1);
  assert.equal(most, 1, "one stamp on the slip at every draw");
  assert.deepEqual(queueOf(p.storage), []);
});

test("no answer to the check: the stamp waits unsent, and the same part payment made meanwhile on another phone still stops it", async () => {
  const p = await twoPhones();
  p.net.offline = true;
  p.store.stampFresh(PAY);
  await p.store.idle();
  assert.equal(pays(p).length, 0, "never sent unchecked");
  assert.deepEqual(p.store.outbox(), { unsent: 1, waiting: 1 });
  await otherStamps(p.fake);
  p.net.offline = false;
  await p.store.flush(); // the page's online event sends before it checks
  await p.store.idle();
  assert.match(saidOf(p), SAID);
  assert.equal(liveRows(p.fake).length, 1, "the backend's net would have taken it: C$1,400 is still owed");
  assert.deepEqual(queueOf(p.storage), []);
});

test("no answer to the check and nobody else's stamp: sent once at the next answer", async () => {
  const p = await twoPhones();
  p.net.offline = true;
  p.store.stampFresh(PAY);
  await p.store.idle();
  p.net.offline = false;
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(liveRows(p.fake).length, 1);
  assert.equal(pays(p).length, 1);
});

test("the app closed or reloaded during the check: the stamp is kept, still checked, then sent once", async () => {
  const p = await twoPhones();
  p.net.hold("rev"); // never answers: the page goes
  p.store.stampFresh({ ...PAY, jpy: 11100, rate: 111 });
  const again = reopen(p);
  await again.store.boot();
  await again.store.idle();
  assert.equal(liveRows(p.fake).length, 1);
  assert.deepEqual(again.store.state.payments.map((x) => [x.cad, x.jpy, x.rate, x.pending]), [[100, 11100, 111, undefined]]);
  assert.deepEqual(queueOf(p.storage), []);
});

test("the app closed during the check, another phone stamps, then it opens again: withdrawn, with the words", async () => {
  const p = await twoPhones();
  p.net.hold("rev");
  p.store.stampFresh(PAY);
  await otherStamps(p.fake);
  const again = reopen(p);
  await again.store.boot();
  await again.store.idle();
  assert.match(saidOf(again), SAID);
  assert.equal(pays(again).length, 0);
  assert.equal(liveRows(p.fake).length, 1);
  assert.deepEqual(queueOf(p.storage), []);
});

test("Undo during the check: nothing is ever sent", async () => {
  const p = await twoPhones();
  const release = p.net.hold("rev");
  const token = p.store.stampFresh(PAY);
  p.store.undo(token);
  assert.equal(p.store.state.payments.length, 0);
  release();
  await p.store.idle();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(pays(p).length, 0);
  assert.equal(payRows(p.fake).length, 0);
  assert.equal(saidOf(p), "");
});

test("two part payments from one phone, one straight after the other, do not withdraw each other", async () => {
  const p = await twoPhones();
  p.net.failing.add("rev");
  p.store.stampFresh(PAY);
  await p.store.idle();
  p.net.failing.clear();
  p.store.stampFresh({ ...PAY, cad: 50 });
  await p.store.idle();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(liveRows(p.fake).length, 2);
  assert.equal(saidOf(p), "");
});

test("a stamp undone, then stamped again while the undo is still on its way: the new one is saved", async () => {
  const p = await twoPhones();
  const first = p.store.stampFresh(PAY);
  await p.store.idle();
  const release = p.net.hold("undo");
  p.store.undo(first);
  p.store.stampFresh(PAY);
  await until(() => pays(p).length === 2);
  release();
  await p.store.idle();
  assert.equal(liveRows(p.fake).length, 1);
  assert.equal(saidOf(p), "");
});

test("a match that lands while the page is hidden: the stamp stays, unsent, and is withdrawn with its words once the page is back", async () => {
  let hidden = false;
  const p = await twoPhones({ isHidden: () => hidden });
  await otherStamps(p.fake);
  const release = p.net.hold("load");
  p.store.stampFresh(PAY);
  hidden = true;
  p.store.pageHidden();
  release();
  await p.store.idle();
  assert.equal(saidOf(p), "", "nobody would see it");
  assert.equal(pays(p).length, 0);
  assert.equal(queueOf(p.storage).length, 1, "still kept");
  hidden = false;
  p.store.pageShown();
  await p.store.checkRev();
  await p.store.idle();
  assert.match(saidOf(p), SAID);
  assert.equal(pays(p).length, 0);
  assert.equal(liveRows(p.fake).length, 1);
});

test("a stamp whose reply was lost is on the backend: settled by the same id, not withdrawn for a later stamp", async () => {
  const p = await twoPhones();
  p.net.lose.add("addPayment");
  p.store.stampFresh(PAY);
  await p.store.idle();
  await otherStamps(p.fake, 50);
  p.net.lose.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(liveRows(p.fake).length, 2, "both are real payments");
  assert.equal(new Set(pays(p).map((x) => x.args.payment.id)).size, 1, "one id throughout");
  assert.equal(saidOf(p), "");
  assert.deepEqual(queueOf(p.storage), []);
});

test("a stamp whose request failed on the way, stamped by another phone before the retry: one live payment, and the words", async () => {
  const p = await twoPhones();
  p.net.failing.add("addPayment");
  p.store.stampFresh(PAY);
  await p.store.idle();
  await otherStamps(p.fake);
  p.net.failing.clear();
  await p.store.checkRev();
  await p.store.idle();
  assert.match(saidOf(p), SAID);
  assert.deepEqual(liveRows(p.fake).map((r) => r.by), ["Mika"]);
  assert.deepEqual(queueOf(p.storage), []);
});

test("why the check before a stamp stays: the backend alone takes the same payment twice when what is owed leaves room for both", async () => {
  const pay = (fake, id, cad, who) => backend(fake, "addPayment", { payment: { id, from: "Aron", to: "Mika", cad, seed: 5, rot: 1 } }, who);
  for (const simplify of [true, false]) {
    // A part payment, C$1,500 owed: stamped by both, C$200 counted for the C$100 handed over.
    const part = createFakeBackend(OWES);
    part.tables.People.find((x) => x.name === "Mika").simplify = simplify; // the owner's, as in the Sheet
    await pay(part, "samepay0001", 100, "Mika");
    await pay(part, "samepay0002", 100, "Aron");
    assert.equal(liveRows(part).length, 2, "simplify " + simplify);
    // The whole of it, and as much again bought since: room for a second one.
    const whole = createFakeBackend(OWES);
    whole.tables.People.find((x) => x.name === "Mika").simplify = simplify; // the owner's, as in the Sheet
    await pay(whole, "samepay0001", 1500, "Mika");
    await backend(whole, "addExpense", { expense: draft({ id: "sinceexp001", title: "Skis", amount: 3000, currency: "CAD", paidBy: "Mika", split: ["Mika", "Aron"] }) }, "Mika");
    await pay(whole, "samepay0002", 1500, "Aron");
    assert.equal(liveRows(whole).length, 2, "simplify " + simplify);
  }
});

test("two phones stamp the whole of it at the same moment, both checks clean: the backend takes one, the other is told", async () => {
  const p = await twoPhones();
  const a = phone({ fake: p.fake, me: "Mika" });
  await a.store.boot();
  const goA = a.net.hold("addPayment");
  const goB = p.net.hold("rev");
  a.store.stampFresh({ ...PAY, cad: 1500 });
  p.store.stampFresh({ ...PAY, cad: 1500 });
  await new Promise((r) => setTimeout(r, 10));
  goA();
  await a.store.idle();
  goB();
  await p.store.idle();
  assert.equal(saidOf(p), "C$1,500.00 not saved. Mika stamped C$1,500.00. Check what’s owed.");
  assert.equal(liveRows(p.fake).length, 1);
});

// ---- trying again soon while something waits ----

// The store's own timers, run by hand: later.due is the one waiting, { ms, go }.
function handTimers() {
  const later = (fn, ms) => {
    if (ms > 20000) return () => {}; // a stamp's 60 seconds: simTimers below
    const t = { ms, go: () => { later.due = null; fn(); } };
    later.due = t;
    return () => { if (later.due === t) later.due = null; };
  };
  later.due = null;
  return later;
}

test("a waiting stamp is tried again after 5, 10 and 20 seconds, then left to the usual look; the answer sends it once", async () => {
  const later = handTimers();
  const p = await twoPhones({ later });
  p.net.offline = true;
  p.store.stampFresh(PAY);
  await p.store.idle();
  const seen = [];
  while (later.due && seen.length < 9) {
    seen.push(later.due.ms);
    later.due.go();
    await p.store.idle();
  }
  assert.deepEqual(seen, [5000, 10000, 20000]);
  p.net.offline = false;
  await p.store.checkRev(); // the usual look
  await p.store.idle();
  assert.equal(liveRows(p.fake).length, 1);
  assert.equal(later.due, null, "nothing waits any more");
});

test("a try that is answered sends what waits and ends the tries; a payment whose reply was lost is saved once", async () => {
  const later = handTimers();
  const p = await twoPhones({ later });
  p.net.lose.add("addPayment");
  p.store.stampFresh(PAY);
  await p.store.idle();
  p.net.lose.clear();
  assert.equal(later.due.ms, 5000);
  later.due.go();
  await p.store.idle();
  assert.equal(payRows(p.fake).length, 1);
  assert.deepEqual(p.store.outbox(), { unsent: 0, waiting: 0 });
  assert.equal(later.due, null);
});

test("no tries while the page is hidden or the phone has no network; coming back starts again from 5 seconds", async () => {
  const later = handTimers();
  let hidden = false;
  const p = await twoPhones({ later, isHidden: () => hidden });
  p.net.offline = true;
  p.store.stampFresh(PAY);
  await p.store.idle();
  later.due.go();
  await p.store.idle();
  assert.equal(later.due.ms, 10000);
  hidden = true;
  p.store.pageHidden();
  assert.equal(later.due, null, "hidden: stopped");
  hidden = false;
  p.store.pageShown();
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(later.due.ms, 5000);
  p.net.knownOffline = true;
  p.store.networkChanged();
  assert.equal(later.due, null, "no network: stopped");
  p.net.knownOffline = false;
  p.store.networkChanged();
  assert.equal(later.due.ms, 5000);
});

test("nothing waiting: no tries of its own", async () => {
  const later = handTimers();
  const p = await twoPhones({ later });
  p.net.offline = true;
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(later.due, null);
});

// ---- review of 8c5f418 ----

// A phone in made-up time: later, wait and the clock are one line of events,
// run by go(ms) in order. The backend answers as slow[action] says (ms, or
// Infinity: never, and the request gives up at 30 seconds, as the app's does).
function simPhone({ fake, storage, time = { t: NOW }, isHidden = () => false } = {}) {
  let list = [];
  const at = (ms, fn) => {
    const e = { t: time.t + ms, fn };
    list.push(e);
    return () => { list = list.filter((x) => x !== e); };
  };
  const slow = {};
  const down = new Set();
  const calls = [];
  const api = (action, args, opts) => new Promise((ok, no) => {
    calls.push({ action, args, at: time.t });
    const fail = () => no(Object.assign(new Error("No answer"), { code: "network", notSent: false }));
    const ms = slow[action] || 1;
    if (down.has(action) || ms >= 30000) return void at(down.has(action) ? 1 : 30000, fail);
    // The backend answers as it was half way: a write lands then, and a load reads then.
    at(ms / 2, async () => {
      const env = await fake({ key: KEY, actor: (opts && opts.actor) || "Aron", action, args });
      at(ms / 2, () => (env.ok ? ok({ rev: env.rev, data: env.data }) : no(Object.assign(new Error(env.message), { code: env.error, detail: env.detail }))));
    });
  });
  const store = createStore({ api, storage, durableStorage: true, now: () => time.t, wait: (ms) => new Promise((r) => at(ms, r)), later: (fn, ms) => at(ms, fn), isHidden, hasNetwork: () => true });
  const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); await new Promise((r) => setImmediate(r)); };
  // The app's own look, every 20 seconds, one at a time (js/app.js check).
  let looking = false;
  const look = () => {
    if (!isHidden() && !looking && store.state.status === "ready") {
      looking = true;
      store.checkRev().finally(() => { looking = false; });
    }
  };
  const tick = () => { look(); at(20000, tick); };
  return {
    fake, storage, store, slow, down, calls, time, at, look, settle,
    open() { store.boot(); at(20000, tick); },
    returned() { looking = false; store.pageShown(); look(); },
    async go(ms, done = () => false) {
      const end = time.t + ms;
      await settle();
      while (!done()) {
        const next = list.reduce((m, e) => (!m || e.t < m.t ? e : m), null);
        if (!next || next.t > end) break;
        list = list.filter((e) => e !== next);
        time.t = Math.max(time.t, next.t);
        next.fn();
        await settle();
      }
      if (!done()) time.t = Math.max(time.t, end);
    },
    close() { list = []; },
  };
}
const aronStorage = () => memStorage({ "mat.key": KEY, "mat.me": "Aron" });
const sentTimes = (p, action) => p.calls.filter((c) => c.action === action).map((c) => c.at - NOW);
const mikaBuys = (fake, id, cad = 10) => backend(fake, "addExpense", { expense: draft({ id, title: "Tea", amount: cad, currency: "CAD", paidBy: "Mika", split: ["Mika"] }) }, "Mika");
const ramen = (over = {}) => draft({ title: "Ramen", amount: 60, currency: "CAD", paidBy: "Aron", split: ["Aron", "Mika"], ...over });

// ---- a stamp waiting only for its turn is on its way: nothing says otherwise until it is late ----

// What the page says of what is not saved: the strip's count, the Provisional lines, and each stamp's row.
const said = (p) => ({
  strip: p.store.outbox().waiting > 0 ? p.store.outbox().unsent + " to send" : "",
  provisional: p.store.state.settlementProvisional,
  rows: p.store.state.payments.filter((x) => !x.removed).map((x) => (x.waiting ? "waits" : x.pending ? "on its way" : "saved")).join(", "),
});
const calmly = (rows) => ({ strip: "", provisional: false, rows });
// Every word the page says from now on, one entry for each change.
function hears(p) {
  const list = [];
  p.store.subscribe(() => {
    const now = said(p);
    if (JSON.stringify(now) !== JSON.stringify(list.at(-1))) list.push(now);
  });
  return list;
}
// Every request, and every change of mat.queue, with its time: what is sent, when, and what is kept.
function trace(p) {
  const out = [];
  const at = () => (p.time.t - NOW) / 1000 + " ";
  const entry = (q) => {
    const x = q.payment || q.expense;
    const keys = Object.keys(q).filter((k) => !["payment", "expense", "stampedAt", "stampedBy", "known", "addedAt", "addedBy", "rate", "failed", "sent"].includes(k));
    return (q.payment ? "stamp " + x.cad : "line " + x.amount) + (q.sent ? " sent" : "") + (keys.length ? " " + keys.sort().join(" ") : "");
  };
  const { setItem } = p.storage;
  p.storage.setItem = (k, v) => {
    setItem(k, v);
    if (k !== "mat.queue") return;
    const row = "kept [" + JSON.parse(v).map(entry).join(", ") + "]";
    if (out.filter((x) => x.includes(" kept ")).at(-1)?.split(" ").slice(1).join(" ") !== row) out.push(at() + row);
  };
  const { push } = p.calls;
  p.calls.push = (c) => {
    out.push(at() + c.action + (c.args && c.args.payment ? " " + c.args.payment.cad : c.args && c.args.expense ? " " + c.args.expense.amount : ""));
    return push.call(p.calls, c);
  };
  return out;
}
const aronOpen = async () => {
  const p = simPhone({ fake: createFakeBackend(OWES), storage: aronStorage() });
  p.open();
  await p.go(1000);
  return p;
};

test("A: another phone saved something this one has not loaded: nothing says the stamp waits while its load comes", async () => {
  const p = await aronOpen();
  await mikaBuys(p.fake, "movedexp001");
  Object.assign(p.slow, { rev: 2000, load: 3000, addPayment: 2000 });
  const seen = hears(p);
  p.store.stampFresh(PAY);
  assert.deepEqual(said(p), calmly("on its way"), "at the tap");
  await p.go(9000);
  assert.deepEqual(seen, [calmly("on its way"), calmly("saved")]);
  assert.equal(p.store.state.expenses.length, 2, "and the other phone's line is here");
});

test("B: two payments a second apart, and a line after them: nothing says they wait while each has its turn", async () => {
  const p = await aronOpen();
  Object.assign(p.slow, { rev: 1000, addPayment: 2000, addExpense: 1000 });
  const seen = hears(p);
  p.store.stampFresh(PAY);
  await p.go(1000);
  p.store.stampFresh({ ...PAY, cad: 50 });
  assert.deepEqual(said(p), calmly("on its way, on its way"));
  p.store.addExpense(ramen());
  assert.deepEqual(said(p), calmly("on its way, on its way"), "the line waits for its turn behind them");
  await p.go(9000);
  assert.deepEqual([...new Set(seen.map((s) => s.strip + s.provisional))], ["false"], JSON.stringify(seen));
  assert.deepEqual(said(p), calmly("saved, saved"));
});

test("back from a locked phone after 10 seconds with no answer yet: the row, the strip and Provisional say it waits at once", async () => {
  const p = await aronOpen();
  p.slow.rev = Infinity;
  p.store.stampFresh(PAY);
  await p.go(2000);
  assert.deepEqual(said(p), calmly("on its way"));
  p.time.t += 60000; // asleep: the clock runs, no timer does
  const seen = hears(p);
  p.returned();
  assert.deepEqual(said(p), { strip: "1 to send", provisional: true, rows: "waits" });
  assert.equal(seen.length, 1, "and the page is told");
});

test("a refusal doubted: a line behind a stamp then undone is said to wait", async () => {
  const real = createFakeBackend(OWES);
  let refuse = false;
  const p = simPhone({ fake: async (body) => (refuse ? { ok: false, error: "bad_key", message: "test" } : real(body)), storage: aronStorage() });
  p.open();
  await p.go(1000);
  refuse = true;
  p.store.checkRev().catch(() => {});
  await p.go(100);
  assert.equal(p.store.state.notice, KEY_DOUBTED);
  p.slow.rev = 5000;
  const token = p.store.stampFresh(PAY);
  p.store.addExpense(ramen());
  p.store.undo(token);
  await p.go(6000);
  assert.deepEqual(said(p), { strip: "1 to send", provisional: true, rows: "" });
});

// The traces below were recorded from the store as it was before those words changed (07c7f70), and hold for it too.
test("only the words changed: what is sent, when, and what is kept on the phone, in A, in B, and with a load that never comes", async () => {
  const a = await aronOpen();
  await mikaBuys(a.fake, "movedexp001");
  Object.assign(a.slow, { rev: 2000, load: 3000, addPayment: 2000 });
  const didA = trace(a);
  a.store.stampFresh(PAY);
  await a.go(9000);
  assert.deepEqual(didA, [
    "1 kept [stamp 100]",
    "1 rev",
    "3 kept [stamp 100 movedAt]",
    "3 load",
    "6 kept [stamp 100 sent triedAt]",
    "6 addPayment 100",
    "8 kept []",
  ]);

  const b = await aronOpen();
  Object.assign(b.slow, { rev: 1000, addPayment: 2000, addExpense: 1000 });
  const didB = trace(b);
  b.store.stampFresh(PAY);
  await b.go(1000);
  b.store.stampFresh({ ...PAY, cad: 50 });
  b.store.addExpense(ramen());
  await b.go(9000);
  assert.deepEqual(didB, [
    "1 kept [stamp 100]",
    "1 rev",
    "2 kept [stamp 100 sent triedAt]",
    "2 addPayment 100",
    "2 kept [stamp 100 sent triedAt, stamp 50]",
    "2 kept [stamp 100 sent triedAt, stamp 50, line 60]",
    "4 kept [stamp 50, line 60]",
    "4 rev",
    "5 kept [stamp 50 sent triedAt, line 60]",
    "5 addPayment 50",
    "7 kept [line 60]",
    "7 kept [line 60 sent]",
    "7 addExpense 60",
    "8 kept []",
  ]);

  const c = await aronOpen();
  await mikaBuys(c.fake, "movedexp001");
  c.slow.load = Infinity;
  const didC = trace(c);
  c.store.stampFresh(PAY);
  await c.go(70000);
  assert.deepEqual(didC, [
    "1 kept [stamp 100]",
    "1 rev",
    "1.001 kept [stamp 100 movedAt]",
    "1.001 load",
    "20 rev",
    "31.001 rev",
    "31.002 load",
    "40 rev",
    "61.001 rev",
    "61.002 kept [stamp 100 sent movedAt triedAt]",
    "61.002 addPayment 100",
    "61.003 kept []",
  ]);
});

for (const [what, slow, moved] of [["its load never comes", { load: Infinity }, true], ["the stamp itself gets no answer", { addPayment: 29000 }, false]]) {
  test("late, " + what + ": strip, Provisional and row all turn at 10 seconds, together, and turn back together", async () => {
    const p = await aronOpen();
    if (moved) await mikaBuys(p.fake, "movedexp001");
    Object.assign(p.slow, slow);
    const seen = hears(p);
    p.store.stampFresh(PAY);
    await p.go(9999);
    assert.deepEqual(said(p), calmly("on its way"), "9.999 s");
    await p.go(1);
    assert.deepEqual(said(p), { strip: "1 to send", provisional: true, rows: "waits" }, "10 s");
    p.store.stampFresh({ ...PAY, cad: 50 });
    assert.deepEqual(said(p), { strip: "2 to send", provisional: true, rows: "waits, waits" }, "one behind it waits as well");
    p.slow.load = 1;
    await p.go(90000, () => p.store.outbox().unsent === 0);
    await p.go(1000);
    assert.deepEqual(said(p), calmly("saved, saved"));
    for (const s of seen) assert.equal(s.provisional === true && s.strip !== "", s.rows.includes("waits"), "never one without the others: " + JSON.stringify(s));
  });
}

test("no signal, or a try that failed: strip, Provisional and row say so at once, together, and until the stamp is saved", async () => {
  const p = await twoPhones();
  p.net.offline = true;
  p.store.stampFresh(PAY);
  await p.store.idle();
  assert.deepEqual(said(p), { strip: "1 to send", provisional: true, rows: "waits" });
  p.net.offline = false;
  const seen = hears(p);
  await p.store.checkRev();
  await p.store.idle();
  assert.deepEqual([seen[0], seen.at(-1)], [{ strip: "1 to send", provisional: true, rows: "waits" }, calmly("saved")]);
  assert.equal(seen.length, 2, "straight from the one to the other: " + JSON.stringify(seen));
});

test("re-review 2: loads hang while small requests answer, and the trip has moved: the stamp goes 60 seconds after that was first said, once", async () => {
  const p = simPhone({ fake: createFakeBackend(OWES), storage: aronStorage() });
  p.open();
  await p.go(1000);
  await mikaBuys(p.fake, "movedexp001");
  p.slow.load = Infinity;
  p.store.stampFresh(PAY);
  await p.go(300000, () => liveRows(p.fake).length > 0);
  const took = p.time.t - NOW - 1000;
  assert.ok(took >= 60000 && took <= 61000, "saved after " + took);
  await p.go(120000);
  assert.equal(sentTimes(p, "addPayment").length, 1);
  assert.deepEqual(queueOf(p.storage), []);
});

test("re-review 2: visits of 15 to 25 seconds, the page hidden before any load answers: the 60 seconds run on between them", async () => {
  let hidden = false;
  const p = simPhone({ fake: createFakeBackend(OWES), storage: aronStorage(), isHidden: () => hidden });
  p.open();
  await p.go(1000);
  await mikaBuys(p.fake, "movedexp001");
  p.slow.load = Infinity;
  p.store.stampFresh(PAY);
  let visits = 1;
  const landed = () => liveRows(p.fake).length > 0;
  for (; visits <= 40; visits++) {
    await p.go(15000 + (visits % 3) * 5000, landed);
    if (landed()) break;
    hidden = true;
    p.store.pageHidden();
    await p.go(40000);
    hidden = false;
    p.returned();
  }
  assert.equal(visits, 2, "20 seconds, 40 hidden, and it goes as the page comes back");
  assert.equal(sentTimes(p, "addPayment").length, 1);
});

test("re-review 2: the app closed and opened again each time, no load ever answering: the time is kept, and the stamp goes at the opening's check", async () => {
  const fake = createFakeBackend(OWES);
  const storage = aronStorage();
  const time = { t: NOW };
  let p = simPhone({ fake, storage, time });
  p.open();
  await p.go(1000);
  await mikaBuys(fake, "movedexp001");
  p.slow.load = Infinity;
  p.store.stampFresh(PAY);
  await p.go(15000);
  assert.equal(queueOf(storage)[0].movedAt, NOW + 1001);
  let opened = 0;
  while (!liveRows(fake).length && opened < 40) {
    p.close();
    time.t += 20000;
    p = simPhone({ fake, storage, time });
    p.slow.load = Infinity;
    p.open();
    opened += 1;
    await p.go(15000);
  }
  assert.equal(opened, 2);
  assert.equal(liveRows(fake).length, 1);
  assert.deepEqual(queueOf(storage), []);
});

// Aron's stamp of C$100 waits with its load unanswered; the app is closed (or
// put away) at 10 seconds and Mika records what is given meanwhile. again():
// the app opened again (or back in front), its loads as slow as said.
async function putAway({ closed = true, cad = 100 } = {}) {
  const fake = createFakeBackend(OWES);
  const storage = aronStorage();
  const time = { t: NOW };
  let hidden = false;
  let p = simPhone({ fake, storage, time, isHidden: () => hidden });
  p.open();
  await p.go(1000);
  await mikaBuys(fake, "movedexp001");
  p.slow.load = Infinity;
  p.store.stampFresh(PAY);
  await p.go(10000);
  const away = () => {
    if (closed) return p.close();
    hidden = true;
    p.store.pageHidden();
  };
  away();
  if (cad) await otherStamps(fake, cad);
  const again = async (load, gap = 120000, down = []) => {
    if (closed) {
      time.t += gap;
      p = simPhone({ fake, storage, time, isHidden: () => hidden });
      p.slow.load = load;
      for (const a of down) p.down.add(a);
      p.open();
    } else {
      await p.go(gap);
      hidden = false;
      p.slow.load = load;
      p.returned();
    }
    return p;
  };
  return { fake, storage, again, away };
}

test("the grace: the same part payment recorded by somebody else while the app was closed, or behind another, is matched on opening, not saved twice", async () => {
  for (const closed of [true, false]) {
    const w = await putAway({ closed });
    const p = await w.again(3000);
    await p.go(30000);
    assert.deepEqual(liveRows(w.fake).map((r) => r.by), ["Mika"], closed ? "closed" : "hidden");
    assert.equal(sentTimes(p, "addPayment").length, 0);
    assert.match(saidOf(p), SAID);
    assert.deepEqual(queueOf(w.storage), []);
  }
});

test("the grace: the load answers and nothing matches: the stamp goes at once; no answer in 5 seconds: it goes then, and only one such wait an opening", async () => {
  for (const [load, from, to] of [[3000, 3000, 3100], [Infinity, 5000, 5100]]) {
    const w = await putAway({ cad: 40 });
    const p = await w.again(load);
    const t = p.time.t;
    await p.go(60000, () => liveRows(w.fake).length === 2);
    const took = p.time.t - t;
    assert.ok(took >= from && took <= to, "after " + took);
    await p.go(60000);
    assert.equal(sentTimes(p, "addPayment").length, 1);
  }
  // Its request fails: the next tries of this opening do not wait 5 seconds again.
  const w = await putAway({ cad: 0 });
  const p = await w.again(Infinity);
  p.down.add("addPayment");
  await p.go(6000);
  assert.equal(sentTimes(p, "addPayment").length, 1);
  p.down.clear();
  const t = p.time.t;
  await p.go(60000, () => liveRows(w.fake).length === 1);
  const answered = p.calls.filter((c) => c.action === "rev" && c.at > t)[0].at;
  assert.ok(p.time.t - answered < 100, "at the next answer");
});

test("the grace: openings of 2 seconds, each over before a load can answer: after three the stamp goes at the fourth's first answer, once", async () => {
  for (const closed of [true, false]) {
    const w = await putAway({ closed, cad: 0 });
    let n = 0;
    let p;
    while (n < 40 && !liveRows(w.fake).length) {
      n += 1;
      p = await w.again(Infinity, 20000 * (n === 1 ? 6 : 1));
      await p.go(2000);
      w.away();
    }
    assert.equal(n, 4, closed ? "closed" : "hidden");
    assert.equal(p.fake.requests.filter((r) => r.action === "addPayment").length, 1);
    assert.deepEqual(queueOf(w.storage), []);
  }
});

test("the grace: an opening with no answer at all does not count as one of the three", async () => {
  const w = await putAway();
  for (let i = 0; i < 6; i++) {
    const off = await w.again(1, i ? 20000 : 120000, ["rev", "load", "addPayment"]);
    await off.go(2000);
    w.away();
  }
  const p = await w.again(3000);
  await p.go(10000);
  assert.deepEqual(liveRows(w.fake).map((r) => r.by), ["Mika"]);
  assert.match(saidOf(p), SAID);
});

test("re-review 2: somebody writes every 3 seconds and a load takes 8: the stamp goes at 60 seconds all the same", async () => {
  const p = simPhone({ fake: createFakeBackend(OWES), storage: aronStorage() });
  p.open();
  await p.go(1000);
  let n = 0;
  const write = async () => { p.at(3000, write); await mikaBuys(p.fake, "writes" + String(++n).padStart(5, "0")); };
  await write();
  p.slow.load = 8000;
  p.store.stampFresh(PAY);
  await p.go(300000, () => liveRows(p.fake).length > 0);
  const took = p.time.t - NOW - 1000;
  assert.ok(took <= 61000, "saved after " + took);
});

test("re-review 2: a phone clock set back: at most another 60 seconds", async () => {
  const p = simPhone({ fake: createFakeBackend(OWES), storage: aronStorage() });
  p.open();
  await p.go(1000);
  await mikaBuys(p.fake, "movedexp001");
  p.slow.load = Infinity;
  p.store.stampFresh(PAY);
  await p.go(30000);
  // The page is opened again, its clock an hour back.
  p.close();
  const back = NOW - 3600000;
  const q = simPhone({ fake: p.fake, storage: p.storage, time: { t: back } });
  q.slow.load = Infinity;
  q.open();
  await q.go(300000, () => liveRows(p.fake).length > 0);
  assert.equal(liveRows(p.fake).length, 1);
  assert.ok(q.time.t - back <= 61000, "after " + (q.time.t - back));
});

test("re-review 2: sent by its time, with the same payment there already: refused by the backend when it is more than is owed, and said", async () => {
  const p = simPhone({ fake: createFakeBackend(OWES), storage: aronStorage() });
  p.open();
  await p.go(1000);
  await otherStamps(p.fake, 1500);
  p.slow.load = Infinity;
  p.store.stampFresh({ ...PAY, cad: 1500 });
  await p.go(90000);
  assert.equal(liveRows(p.fake).length, 1);
  assert.equal(saidOf(p), "C$1,500.00 not saved. Mika stamped first. Check what’s owed.", "the amount is not known yet");
  p.slow.load = 1;
  await p.go(60000);
  assert.equal(saidOf(p), "C$1,500.00 not saved. Mika stamped C$1,500.00. Check what’s owed.", "and it is, once a load answers");
});

test("re-review 1: a stamp then an expense that lowers what is owed, with no signal, and somebody else writes: the stamp goes first, then the line", async () => {
  const p = await twoPhones();
  p.net.offline = true;
  p.store.stampFresh({ ...PAY, cad: 1500 });
  await p.store.idle();
  p.store.addExpense(ramen());
  await p.store.idle();
  await mikaBuys(p.fake, "movedexp001");
  p.net.offline = false;
  const release = p.net.hold("load"); // the stamp's load is slow
  p.store.flush();
  await until(() => p.net.sent.some((x) => x.action === "load"));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(p.net.sent.filter((x) => x.action === "addExpense").length, 0, "the line waits for the stamp");
  release();
  await p.store.idle();
  assert.equal(liveRows(p.fake).length, 1, "the payment is in");
  assert.equal(saidOf(p), "");
  assert.deepEqual(p.net.sent.filter((x) => /^add/.test(x.action)).map((x) => x.action), ["addPayment", "addExpense"]);
  assert.deepEqual(queueOf(p.storage), []);
});

test("re-review 1: the same with loads that hang: at the time limit the stamp first, then the lines in order", async () => {
  const p = simPhone({ fake: createFakeBackend(OWES), storage: aronStorage() });
  p.open();
  await p.go(1000);
  for (const a of ["rev", "addExpense", "load", "addPayment"]) p.down.add(a);
  p.store.stampFresh({ ...PAY, cad: 1500 });
  await p.go(1000);
  p.store.addExpense(ramen({ title: "Ramen" }));
  p.store.addExpense(ramen({ title: "Gyoza" }));
  await p.go(1000);
  await mikaBuys(p.fake, "movedexp001");
  p.down.clear();
  p.slow.load = Infinity;
  const tries = p.calls.length;
  await p.go(300000, () => sent(p.fake, "addExpense") === 3);
  assert.deepEqual(p.calls.slice(tries).filter((c) => /^add/.test(c.action)).map((c) => (c.args.expense ? c.args.expense.title : "stamp")), ["stamp", "Ramen", "Gyoza"]);
  assert.equal(liveRows(p.fake).length, 1);
  assert.equal(saidOf(p), "");
});

test("review of 79f7442, 1: after a long wait with no signal the first payment request is dropped: the expense made after it still waits, and the payment is saved", async () => {
  const p = simPhone({ fake: createFakeBackend(OWES), storage: aronStorage() });
  p.open();
  await p.go(1000);
  await mikaBuys(p.fake, "movedexp001");
  p.slow.load = Infinity;
  p.store.stampFresh({ ...PAY, cad: 1500 });
  await p.go(2000); // the trip has moved; the load is still out
  for (const a of ["rev", "load", "addPayment", "addExpense"]) p.down.add(a);
  p.store.addExpense(ramen());
  await p.go(120000);
  p.slow.load = 1;
  for (const a of ["rev", "load", "addExpense"]) p.down.delete(a);
  const n = p.calls.length;
  const adds = () => p.calls.slice(n).filter((c) => /^add/.test(c.action)).map((c) => c.action);
  await p.go(60000, () => adds().length > 0);
  await p.go(2); // that one request gets no reply
  p.down.clear();
  await p.go(60000);
  assert.deepEqual(adds(), ["addPayment", "addPayment", "addExpense"]);
  assert.equal(liveRows(p.fake).length, 1, "the payment is in");
  assert.equal(saidOf(p), "");
  assert.deepEqual(queueOf(p.storage), []);
});

test("review of 79f7442, 2: a queue left by version 99, a payment and an expense after it: the first payment request dropped, the expense still waits, for 60 seconds at most", async () => {
  for (const dead of [false, true]) {
    const fake = createFakeBackend(OWES);
    const storage = aronStorage();
    const old = simPhone({ fake, storage });
    old.open();
    await old.go(1000);
    for (const a of ["rev", "load", "addPayment", "addExpense"]) old.down.add(a);
    old.store.stampFresh({ ...PAY, cad: 1500 });
    await old.go(1000);
    old.store.addExpense(ramen());
    await old.go(1000);
    old.close();
    // Version 99 kept these of a payment, and nothing else.
    const queue = queueOf(storage).map((q) => (q.payment ? { payment: q.payment, stampedAt: q.stampedAt, stampedBy: q.stampedBy, sent: q.sent } : q));
    assert.deepEqual(queue.map((q) => Object.keys(q)[0]), ["payment", "expense"]);
    storage.setItem("mat.queue", JSON.stringify(queue));
    const p = simPhone({ fake, storage, time: { t: NOW + 120000 } });
    p.down.add("addPayment");
    p.open();
    const adds = () => p.calls.filter((c) => /^add/.test(c.action)).map((c) => c.action);
    await p.go(60000, () => adds().length > 0);
    await p.go(2);
    if (dead) {
      await p.go(50000);
      assert.equal(sent(fake, "addExpense"), 0);
      await p.go(50000);
      assert.equal(sent(fake, "addExpense"), 1, "past 60 seconds the line goes");
      continue;
    }
    p.down.clear();
    await p.go(60000);
    assert.deepEqual(adds(), ["addPayment", "addPayment", "addExpense"]);
    assert.equal(liveRows(fake).length, 1, "the payment is in");
    assert.equal(saidOf(p), "");
    assert.deepEqual(queueOf(storage), []);
  }
});

test("re-review 1: a money line made before the stamp, and what is not money, never wait for it", async () => {
  const p = simPhone({ fake: createFakeBackend(OWES), storage: aronStorage() });
  p.open();
  await p.go(1000);
  p.down.add("addExpense");
  p.store.addExpense(ramen({ title: "Before" }));
  await p.go(500);
  await mikaBuys(p.fake, "movedexp001");
  p.slow.load = Infinity;
  p.store.stampFresh(PAY);
  p.store.addExpense(ramen({ title: "After" }));
  p.down.clear();
  const edit = p.store.updateExpense("exp00009", { note: "Two nights" });
  await p.go(50000);
  const lines = p.calls.filter((c) => c.action === "addExpense").map((c) => c.args.expense.title);
  assert.deepEqual([...new Set(lines)], ["Before"]);
  assert.ok(sent(p.fake, "addExpense") === 2, "Mika's and the one before");
  assert.ok(edit && sent(p.fake, "updateExpense") === 1);
  assert.equal(liveRows(p.fake).length, 0, "the stamp still waits");
  await p.go(30000);
  assert.equal(liveRows(p.fake).length, 1);
  assert.equal(sent(p.fake, "addExpense"), 3);
});

test("re-review 1: with signal, a line added while the stamp is still being checked goes right after it; one undone lets it go", async () => {
  for (const undo of [false, true]) {
    const p = await twoPhones();
    const release = p.net.hold("rev");
    const token = p.store.stampFresh({ ...PAY, cad: 1500 });
    p.store.addExpense(ramen());
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(p.net.sent.filter((x) => x.action === "addExpense").length, 0);
    if (undo) p.store.undo(token);
    release();
    await p.store.idle();
    assert.deepEqual(p.net.sent.filter((x) => /^add/.test(x.action)).map((x) => x.action), undo ? ["addExpense"] : ["addPayment", "addExpense"]);
    assert.deepEqual(queueOf(p.storage), []);
  }
});

test("re-review 1: a line waiting for a stamp can be edited or deleted meanwhile, a reload included", async () => {
  const p = simPhone({ fake: createFakeBackend(OWES), storage: aronStorage() });
  p.open();
  await p.go(1000);
  await mikaBuys(p.fake, "movedexp001");
  p.slow.load = Infinity;
  p.store.stampFresh(PAY);
  p.store.addExpense(ramen());
  const id = idOf(p.store);
  p.store.addExpense(ramen({ title: "Gyoza" }));
  const gone = idOf(p.store);
  await p.go(3000);
  p.store.updateExpense(id, { note: "Extra egg", amount: 62 });
  p.store.deleteExpense(gone);
  await p.go(1000);
  assert.equal(p.store.state.notice, null);
  assert.deepEqual(byId(p.store.state.expenses, id).note, "Extra egg");
  p.close();
  const q = simPhone({ fake: p.fake, storage: p.storage, time: p.time });
  q.open();
  await q.go(5000);
  assert.deepEqual(p.fake.tables.Expenses.filter((r) => r.paid_by === "Aron").map((r) => [r.title, r.note, Number(r.amount)]), [["Ramen", "Extra egg", 62]]);
  assert.equal(sent(p.fake, "updateExpense"), 0);
  assert.equal(liveRows(p.fake).length, 1);
});

test("re-review 2: a line ahead that gets no answer while the checks do neither holds the stamp nor is sent again and again", async () => {
  const p = simPhone({ fake: createFakeBackend(OWES), storage: aronStorage() });
  p.open();
  await p.go(1000);
  p.down.add("addExpense");
  p.store.addExpense(ramen());
  await p.go(500);
  await mikaBuys(p.fake, "movedexp001");
  p.slow.load = Infinity;
  p.store.stampFresh(PAY);
  await p.go(100000);
  assert.equal(liveRows(p.fake).length, 1);
  assert.ok(sentTimes(p, "addExpense").length < 20, "tried " + sentTimes(p, "addExpense").length + " times in 100 seconds");
  p.down.clear();
  await p.go(30000);
  assert.equal(sent(p.fake, "addExpense"), 2);
  assert.deepEqual(queueOf(p.storage), []);
});

test("re-review 7: a stamp answered busy again and again stays queued, is not said to be lost, and is saved once when there is room", async () => {
  const p = await twoPhones();
  p.net.override = (b) => (b.action === "addPayment" ? { ok: false, error: "busy", message: "Busy" } : null);
  p.store.stampFresh(PAY);
  await p.store.idle();
  assert.equal(pays(p).length, 4);
  assert.equal(saidOf(p), "");
  assert.deepEqual(p.store.state.payments.map((x) => [x.cad, !!x.pending]), [[100, true]]);
  assert.equal(queueOf(p.storage).length, 1);
  p.net.override = null;
  await p.store.checkRev();
  await p.store.idle();
  assert.equal(liveRows(p.fake).length, 1);
  assert.deepEqual(queueOf(p.storage), []);
});

test("re-review 7: busy past the time limit, the lines after the stamp no longer wait", async () => {
  const p = simPhone({ fake: createFakeBackend(OWES), storage: aronStorage() });
  const real = p.fake;
  p.open();
  await p.go(1000);
  p.slow.addPayment = Infinity; // it never answers
  p.store.stampFresh(PAY);
  p.store.addExpense(ramen());
  await p.go(55000);
  assert.equal(sent(real, "addExpense"), 0);
  await p.go(60000);
  assert.equal(sent(real, "addExpense"), 1);
  assert.equal(queueOf(p.storage).length, 1, "the stamp is still kept");
});

test("review 2: a stamp undone while it is not ready is not sent, and what follows still goes", async () => {
  const p = await twoPhones();
  await backend(p.fake, "addExpense", { expense: draft({ id: "movedexp001", split: ["Mika"] }) }, "Mika");
  const release = p.net.hold("load");
  const token = p.store.stampFresh(PAY);
  await until(() => p.net.sent.some((x) => x.action === "rev"));
  p.store.undo(token);
  p.store.addExpense(draft({ title: "Ramen", paidBy: "Aron", split: ["Aron"] }));
  release();
  await p.store.idle();
  assert.equal(pays(p).length, 0);
  assert.equal(sent(p.fake, "addExpense"), 2);
});

test("review 3: a payment of another amount between the two does not stop this one: both are saved", async () => {
  const p = await twoPhones();
  p.net.offline = true;
  p.store.stampFresh({ ...PAY, cad: 50 });
  await p.store.idle();
  await otherStamps(p.fake, 40);
  p.net.offline = false;
  await p.store.flush();
  await p.store.idle();
  assert.equal(liveRows(p.fake).length, 2);
  assert.equal(saidOf(p), "");
  assert.deepEqual(p.store.state.payments.map((x) => x.cad).sort(), [40, 50]);
});

test("re-review 3: the same payment typed twice is one: within C$1.00 in dollars, each in yen at its own rate; further apart they are two", async () => {
  const YEN = { cad: 50, jpy: 5550, rate: 111 };
  for (const [mine, theirs, saved] of [
    [{ cad: 50 }, { cad: 50.25 }, 1],
    [{ cad: 50 }, { cad: 51 }, 1],
    [{ cad: 50 }, { cad: 51.01 }, 2],
    [{ cad: 50 }, YEN, 1],
    [YEN, { cad: 50.4 }, 1],
    [YEN, { cad: 50.91, jpy: 5600, rate: 110 }, 1],
    [YEN, { cad: 60, jpy: 6660, rate: 111 }, 2],
  ]) {
    const p = await twoPhones();
    p.net.offline = true;
    p.store.stampFresh({ ...PAY, ...mine });
    await p.store.idle();
    const a = phone({ fake: p.fake, me: "Mika" });
    await a.store.boot();
    a.store.addPayment({ ...PAY, ...theirs });
    await a.store.idle();
    p.net.offline = false;
    await p.store.flush();
    await p.store.idle();
    const what = JSON.stringify([mine, theirs]);
    assert.equal(liveRows(p.fake).length, saved, what);
    if (saved === 1) assert.ok(saidOf(p).startsWith("Mika already stamped " + (theirs.jpy ? "¥" + theirs.jpy.toLocaleString("en-US") : "C$" + theirs.cad.toFixed(2)) + " "), saidOf(p));
    else assert.equal(saidOf(p), "");
  }
});

test("review 3: refused as more than is owed: taken back, both amounts and who said, kept through a reload until it is read", async () => {
  const p = await twoPhones();
  p.net.offline = true;
  p.store.stampFresh({ ...PAY, cad: 1480 });
  await p.store.idle();
  await otherStamps(p.fake, 40);
  p.net.offline = false;
  await p.store.flush();
  await p.store.idle();
  const WORDS = /^C\$1,480\.00 not saved\. Mika stamped C\$40\.00\. Check what’s owed\.$/;
  assert.match(saidOf(p), WORDS);
  assert.deepEqual(p.store.state.payments.map((x) => x.cad), [40]);
  assert.deepEqual(queueOf(p.storage), []);
  const again = reopen(p);
  await again.store.boot();
  await again.store.idle();
  assert.match(saidOf(again), WORDS, "closing the app does not lose it");
  again.store.readTold(again.store.toldNow()[0].id);
  p.store.storageEvent({ key: "mat.told", newValue: null });
  assert.equal(saidOf(p), "", "read in one tab: gone in the other");
  assert.equal(saidOf(again), "");
  assert.equal(p.storage.getItem("mat.told"), null);
});

test("review 3: any other refusal of a payment is said until it is read too", async () => {
  const p = await twoPhones();
  p.net.override = (b) => (b.action === "addPayment" ? { ok: false, error: "bad_input", message: "That can’t be saved" } : null);
  p.store.stampFresh(PAY);
  await p.store.idle();
  assert.equal(saidOf(p), "C$100.00 not saved. Stamp it again.");
  assert.equal(p.store.state.notice, "That can’t be saved", "why, once");
  assert.equal(p.store.state.payments.length, 0);
});

test("review 5: a stamp says it is sending on its first try, and that it waits from the first that gets no answer, during the next tries too", async () => {
  const p = await twoPhones();
  const one = () => p.store.state.payments.map((x) => [!!x.pending, !!x.waiting]);
  p.net.offline = true;
  p.store.stampFresh(PAY);
  assert.deepEqual(one(), [[true, false]]);
  await p.store.idle();
  assert.deepEqual(one(), [[true, true]]);
  p.net.offline = false;
  const release = p.net.hold("rev");
  p.store.flush();
  await until(() => p.net.sent.length && p.net.holds[0].used);
  assert.deepEqual(one(), [[true, true]], "still waiting while it is tried again");
  release();
  await p.store.idle();
  assert.deepEqual(one(), [[false, false]]);
});

test("hasNetwork is the phone's own word, whatever the trip sheet does", async () => {
  const p = await twoPhones();
  p.net.offline = true;
  await p.store.checkRev();
  assert.deepEqual([p.store.state.online, p.store.state.hasNetwork], [false, true]);
  p.net.knownOffline = true;
  assert.deepEqual([p.store.state.online, p.store.state.hasNetwork], [false, false]);
});

// ---------- #146: Up to date means last checked ----------

test("(#146) a load sets checkedAt with loadedAt, and saves it with the trip", async () => {
  let t = NOW;
  const p = phone({ clock: () => t });
  await p.store.boot();
  assert.equal(p.store.state.loadedAt, NOW);
  assert.equal(p.store.state.checkedAt, NOW);
  assert.equal(JSON.parse(p.storage.getItem("mat.cache")).checkedAt, NOW);
});

test("(#146) a rev check that finds nothing new moves checkedAt, not loadedAt", async () => {
  let t = NOW;
  const p = phone({ clock: () => t });
  await p.store.boot();
  t = NOW + 5 * 60000;
  const loads = sent(p.fake, "load");
  await p.store.checkRev();
  assert.equal(sent(p.fake, "load"), loads, "nothing reloaded");
  assert.equal(p.store.state.loadedAt, NOW);
  assert.equal(p.store.state.checkedAt, NOW + 5 * 60000);
});

test("(#146) a rev check that finds a newer rev reloads: both move", async () => {
  let t = NOW;
  const p = phone({ clock: () => t });
  await p.store.boot();
  const other = phone({ fake: p.fake, me: "Aron" });
  await other.store.boot();
  other.store.addExpense(draft({ paidBy: "Aron" }));
  await other.store.idle();
  t = NOW + 7 * 60000;
  await p.store.checkRev();
  assert.equal(p.store.state.loadedAt, NOW + 7 * 60000);
  assert.equal(p.store.state.checkedAt, NOW + 7 * 60000);
});

test("(#146) our own write moving rev on by one moves checkedAt; by two (someone else wrote between) it does not", async () => {
  let t = NOW;
  const p = phone({ clock: () => t });
  await p.store.boot();
  t = NOW + 60000;
  p.store.addExpense(draft());
  await p.store.idle();
  assert.equal(p.store.state.checkedAt, NOW + 60000, "by one");
  assert.equal(p.store.state.loadedAt, NOW);

  const other = phone({ fake: p.fake, me: "Aron" });
  await other.store.boot();
  other.store.addExpense(draft({ paidBy: "Aron" }));
  await other.store.idle();
  t = NOW + 120000;
  p.store.addExpense(draft({ title: "Lunch" }));
  await p.store.idle();
  assert.equal(p.store.state.checkedAt, NOW + 60000, "by two: not moved");
});

test("(#146) a failed check never moves checkedAt", async () => {
  let t = NOW;
  const p = phone({ clock: () => t, isHidden: () => false });
  await p.store.boot();
  t = NOW + 60000;
  p.net.failing.add("rev");
  await p.store.checkRev();
  assert.equal(p.store.state.online, false);
  assert.equal(p.store.state.checkedAt, NOW);
  p.net.offline = true;
  await p.store.checkRev();
  assert.equal(p.store.state.checkedAt, NOW);
});

test("(#146) a saved trip with no checkedAt opens with the load's time; with one, with that", async () => {
  const first = phone();
  await first.store.boot();
  const kept = JSON.parse(first.storage.getItem("mat.cache"));
  const open = async (cache) => {
    const p = phone({ fake: first.fake, storage: first.storage });
    p.storage.setItem("mat.cache", JSON.stringify(cache));
    p.net.offline = true;
    await p.store.boot();
    return [p.store.state.loadedAt, p.store.state.checkedAt];
  };
  const { checkedAt, ...old } = kept;
  assert.deepEqual(await open({ ...old, loadedAt: 1000 }), [1000, 1000]);
  assert.deepEqual(await open({ ...kept, loadedAt: 1000, checkedAt: 5000 }), [1000, 5000]);
  assert.deepEqual(await open({ ...kept, loadedAt: 1000, checkedAt: "x" }), [1000, 1000]);
});

// ---------- meals (the meal line): read-only rows from the Meals tab ----------

const MEAL_ROWS = [
  { date: "2037-12-12", meal: "lunch", rank: "1", name: "Kiri Soba", name_jp: "霧そば", walk: "4 min from the station" },
  { date: "2037-12-12", meal: "dinner", status: "included", time: "18:30", name: "At the inn" },
];
const mealPhone = (over = {}) => {
  const fake = over.fake || createFakeBackend({ stops: [SKY], meals: MEAL_ROWS });
  return phone({ fake, storage: over.storage || memStorage({ "mat.key": fake.personKey("Mika"), "mat.me": "Mika" }), ...(over.planKeep ? { planKeep: over.planKeep } : {}) });
};

test("meals: a load on a person's own link puts them in state; a load without the key gives []", async () => {
  const p = mealPhone();
  await p.store.boot();
  assert.deepEqual(p.store.state.meals.map((m) => [m.meal, m.name]), [["lunch", "Kiri Soba"], ["dinner", "At the inn"]]);
  // The shared key's load has no meals key (an old backend or cache the same).
  const shared = phone({ seed: { meals: MEAL_ROWS } });
  await shared.store.boot();
  assert.deepEqual(shared.store.state.meals, []);
});

test("meals: a restart with no signal still has them, from localStorage and from the plan keep (#133)", async () => {
  const p = mealPhone();
  await p.store.boot();
  await p.store.idle();
  const off = mealPhone({ fake: p.fake, storage: p.storage });
  off.net.offline = true;
  await off.store.boot();
  assert.equal(off.store.state.status, "ready");
  assert.equal(off.store.state.meals.length, 2, "from localStorage");

  const pk = fakePlanKeep();
  const q = mealPhone({ planKeep: pk });
  await q.store.boot();
  assert.equal((await q.fake({ key: KEY, actor: "Aron", action: "updateStop", args: { id: SKY.id, patch: { time: "15:30" } } })).ok, true);
  cacheFull(q.storage);
  await q.store.checkRev();
  await q.store.idle();
  assert.notEqual(pk.text, null, "kept in IndexedDB");
  assert.equal(JSON.parse(pk.text).data.meals.length, 2);
  const off2 = mealPhone({ fake: q.fake, storage: q.storage, planKeep: pk });
  off2.net.offline = true;
  await off2.store.boot();
  assert.equal(off2.store.state.status, "ready");
  assert.equal(off2.store.state.meals.length, 2, "from the plan keep");
});

test("meals: Forget this phone leaves none, in state or kept", async () => {
  const p = mealPhone();
  await p.store.boot();
  await p.store.idle();
  p.store.forgot();
  await p.store.idle();
  assert.deepEqual(p.store.state.meals, []);
  assert.equal(p.storage.getItem("mat.cache"), null);
});
