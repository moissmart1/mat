// Issue 92: links changed from the owner's phone, the phone's side: the key
// made there (js/linkkey.js), the store's three plain calls, the owner's phone
// never turned into a friend's, and a friend's phone after its link changes.
// Through the fake backend; every key is made up. The sheet itself is in
// tests/e2e/links.e2e.cjs.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { newLinkKey, hashOfKey, linkFor, tailOf } from "../js/linkkey.js";
import { copyText } from "../js/clip.js";
import { createApi } from "../js/api.js";
import { createStore, KEY_DOUBT_MS } from "../js/store.js";

const require = createRequire(import.meta.url);
const { createFakeBackend, sha256 } = require("./fake-backend.cjs");
const SEED = require("./fixtures/seed.json");
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const HEX64 = /[0-9a-f]{64}/;

function memStorage(init = {}) {
  const map = new Map(Object.entries(init));
  const writes = [];
  return {
    map, writes,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { writes.push([k, String(v)]); map.set(k, String(v)); },
    removeItem: (k) => { writes.push([k, null]); map.delete(k); },
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
}

// One phone on `storage`, its network under the test's hand.
function phone(fake, storage, { planKeep } = {}) {
  const net = { offline: false, lose: new Set(), busy: 0, sent: [] };
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    net.sent.push(body);
    if (net.offline) throw new TypeError("Failed to fetch");
    let env = await fake(body);
    if (net.busy > 0 && body.action === "setLink") {
      net.busy--;
      env = { ok: false, error: "busy", message: "Someone else is saving right now." };
    }
    if (net.lose.has(body.action)) throw new TypeError("Load failed");
    return { ok: true, status: 200, text: async () => JSON.stringify(env) };
  };
  const api = createApi({ url: "https://example.test/exec", getKey: () => storage.getItem("mat.key"), getActor: () => storage.getItem("mat.me"), fetchImpl, isOnline: () => true });
  const store = createStore({ api, storage, now: () => Date.UTC(2037, 11, 11, 3), wait: async () => {}, ...(planKeep ? { planKeep } : {}) });
  return { store, net, storage };
}
// A refusal of a key that opened the trip here is believed only a minute or
// more after the first (KEY_DOUBTED, 2026-12-10): these cases start from a first one a minute ago.
const firstRefusedAgo = (storage) => storage.setItem("mat.keyDoubt", String(Date.UTC(2037, 11, 11, 3) - KEY_DOUBT_MS));
async function trip() {
  const fake = createFakeBackend(SEED);
  const keys = {};
  for (const n of ["Mika", "Aron", "Tess"]) keys[n] = fake.personKey(n);
  return { fake, keys, mark: (n) => (JSON.parse(fake.props.PERSON_KEYS)[n] || { hash: "" }).hash.slice(0, 12) };
}
async function on(w, name, opts) {
  const p = phone(w.fake, memStorage({ "mat.key": w.keys[name] }), opts);
  await p.store.boot();
  await p.store.idle();
  return p;
}

// ---------- the key ----------

test("newLinkKey: 64 lowercase hex, never twice, in newPersonKey_'s shape", () => {
  const made = new Set(Array.from({ length: 50 }, () => newLinkKey()));
  assert.equal(made.size, 50);
  for (const k of made) assert.match(k, /^[0-9a-f]{64}$/);
  const bytes = Uint8Array.from({ length: 32 }, (_, i) => i);
  assert.equal(newLinkKey({ getRandomValues: (a) => { assert.equal(a.length, 32); a.set(bytes); return a; } }), Buffer.from(bytes).toString("hex"));
});

test("newLinkKey: no getRandomValues, no key; Math.random is never asked", () => {
  const was = Math.random;
  Math.random = () => { throw new Error("Math.random was asked"); };
  try {
    for (const none of [null, {}, { getRandomValues: "x" }, { subtle: {} }]) assert.throws(() => newLinkKey(none), /no randomness/);
    assert.match(newLinkKey(), /^[0-9a-f]{64}$/);
  } finally {
    Math.random = was;
  }
});

test("hashOfKey is the backend's SHA-256 of the same text; with no subtle it rejects", async () => {
  for (const t of ["made-up", newLinkKey(), "café"]) {
    assert.equal(await hashOfKey(t), crypto.createHash("sha256").update(t, "utf8").digest("hex"));
    assert.equal(await hashOfKey(t), sha256(t));
  }
  for (const none of [null, {}, { subtle: {} }, { getRandomValues() {} }]) await assert.rejects(hashOfKey("made-up", none), /no SHA-256/);
});

test("linkFor: exactly base#k=key; a base with a query or a fragment is refused, without naming the key", () => {
  assert.equal(linkFor("https://example.test/mat/", "abcd"), "https://example.test/mat/#k=abcd");
  for (const base of ["https://example.test/?a=1", "https://example.test/#x", "", null, undefined, 3]) {
    assert.throws(() => linkFor(base, "made-up-key"), (e) => !e.message.includes("made-up-key"));
  }
  assert.equal(tailOf("0123456789abcdef7f3a"), "7f3a");
});

test("copyText noField: no field of the page ever holds the text", async () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const made = [];
  globalThis.document = { createElement: (t) => { made.push(t); return {}; } };
  try {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
    assert.equal(await copyText("a link", { noField: true }), false);
    const got = [];
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText: async (t) => { got.push(t); } } } });
    assert.equal(await copyText("a link", { noField: true }), true);
    assert.deepEqual(got, ["a link"]);
    assert.deepEqual(made, []);
  } finally {
    delete globalThis.document;
    if (had) Object.defineProperty(globalThis, "navigator", had);
    else delete globalThis.navigator;
  }
});

// What must not be in the sheet's source: the ways a key could leave it unseen.
test("js/views/links.js and linkkey.js: no storage, no address, no history, no console, no field, no link, no innerHTML but the fixed markup", () => {
  for (const f of ["js/views/links.js", "js/linkkey.js"]) {
    const src = fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
    for (const bad of [/localStorage|sessionStorage|indexedDB|caches\./, /history\.(push|replace)State/, /console\./, /Math\.random/, /createElement\("(a|input|textarea)"/, /el\("(a|textarea)"/, /\.href\s*=/, /<a |<input|<textarea/, /["'`]mat\./]) assert.equal(bad.test(src), false, f + " " + bad);
    // One field only (issue 103): the at-home person's name, filled from the name typed, never from a key.
    assert.equal((src.match(/el\("input"/g) || []).length, f.endsWith("links.js") ? 1 : 0, f + " fields");
    assert.deepEqual(src.match(/\.value\s*=[^=].*/g) || [], f.endsWith("links.js") ? [".value = typed;"] : [], f + " field values");
    assert.equal((src.match(/innerHTML/g) || []).length, f.endsWith("links.js") ? 1 : 0, f);
    assert.equal(/location\.(hash|search|href|assign|replace)/.test(src), false, f);
  }
});

// ---------- the store ----------

test("linksList, setLink, cancelLink: the store sees a hash only, writes nothing, adds no op, keeps nothing", async () => {
  const w = await trip();
  const puts = [];
  const planKeep = { restart() {}, wipe: async () => {}, get: async () => null, put: async (...a) => { puts.push(a); return true; }, drop: async () => {} };
  const p = await on(w, "Mika", { planKeep });
  const before = JSON.stringify([...p.storage.map]);
  const state = JSON.stringify(p.store.state);
  p.storage.writes.length = 0;
  puts.length = 0;
  let told = 0;
  p.store.subscribe(() => told++);
  const key = newLinkKey();
  const hash = await hashOfKey(key);
  const list = await p.store.linksList();
  assert.deepEqual(list.people.map((x) => x.name), ["Mika", "Aron", "Tess"]);
  const was = list.people[1].mark;
  assert.equal((await p.store.setLink("Aron", hash, was)).mark, hash.slice(0, 12));
  assert.equal((await p.store.setLink("Aron", hash, was)).already, true);
  assert.deepEqual(await p.store.cancelLink("Tess", list.people[2].mark), { name: "Tess", had: true });
  await p.store.idle();
  assert.deepEqual(p.storage.writes, []);
  assert.deepEqual(puts, []);
  assert.equal(JSON.stringify([...p.storage.map]), before);
  assert.equal(JSON.stringify(p.store.state), state);
  assert.equal(told, 0);
  assert.deepEqual([p.store.outbox().unsent, p.store.unsentCount(), p.store.state.lastChange], [0, 0, null]);
  const sent = p.net.sent.filter((b) => ["links", "setLink", "cancelLink"].includes(b.action));
  assert.deepEqual(sent.map((b) => b.args), [{}, { name: "Aron", hash, was }, { name: "Aron", hash, was }, { name: "Tess", was: list.people[2].mark }]);
  assert.equal(JSON.stringify(p.net.sent).includes(key), false, "the new key was never sent");
});

test("with no signal they reject and nothing is queued or sent later", async () => {
  const w = await trip();
  const p = await on(w, "Mika");
  p.net.offline = true;
  const hash = sha256(newLinkKey());
  for (const go of [() => p.store.linksList(), () => p.store.setLink("Aron", hash, w.mark("Aron")), () => p.store.cancelLink("Aron", w.mark("Aron"))]) {
    await assert.rejects(go(), (e) => e.code === "network");
  }
  assert.deepEqual(JSON.parse(p.storage.getItem("mat.queue") || "[]"), []);
  assert.equal(p.store.unsentCount(), 0);
  p.net.offline = false;
  p.net.sent.length = 0;
  await p.store.checkRev();
  await p.store.flush();
  await p.store.idle();
  assert.deepEqual(p.net.sent.filter((b) => /ink/.test(b.action)), []);
});

test("a lost reply: the same three values again answer ok and the key works; a busy lock is tried again", async () => {
  const w = await trip();
  const p = await on(w, "Mika");
  const key = newLinkKey();
  const hash = await hashOfKey(key);
  const was = w.mark("Aron");
  p.net.lose.add("setLink");
  await assert.rejects(p.store.setLink("Aron", hash, was), (e) => e.code === "network");
  p.net.lose.clear();
  p.net.busy = 2;
  const again = await p.store.setLink("Aron", hash, was);
  assert.deepEqual([again.already, again.mark], [true, hash.slice(0, 12)]);
  assert.equal((await w.fake({ key, action: "load", args: {} })).data.me, "Aron");
  assert.equal(w.fake.tables.Log.filter((r) => r.kind === "link").length, 1);
});

test("state.links: true only when the load says exactly true; false after a wipe, from an old backend, for a friend", async () => {
  const w = await trip();
  const p = await on(w, "Mika");
  assert.equal(p.store.state.links, true);
  for (const v of ["true", 1, {}, null, undefined]) {
    const q = phone(async (body) => {
      const env = await w.fake(body);
      if (body.action === "load") { if (v === undefined) delete env.data.links; else env.data.links = v; }
      return env;
    }, memStorage({ "mat.key": w.keys.Mika }));
    await q.store.boot();
    assert.equal(q.store.state.links, false, String(v));
  }
  assert.equal((await on(w, "Aron")).store.state.links, false);
  w.fake.world.cancelLinkForPerson1();
  firstRefusedAgo(p.storage);
  await p.store.checkRev();
  assert.deepEqual([p.store.state.status, p.store.state.links], ["nokey", false]);
});

// ---------- the owner's phone stays the owner's ----------

async function openedWith(w, name, candidate) {
  const p = await on(w, name);
  await p.store.boot({ candidate });
  await p.store.idle();
  return p;
}

test("the owner's phone, a friend's valid link opened: key, person and trip unchanged, and it says so", async () => {
  const w = await trip();
  const p = await openedWith(w, "Mika", w.keys.Aron);
  const s = p.store.state;
  assert.equal(p.storage.getItem("mat.key"), w.keys.Mika);
  assert.equal(p.storage.getItem("mat.me"), "Mika");
  assert.deepEqual([s.status, s.me, s.personal, s.links], ["ready", "Mika", true, true]);
  assert.equal(s.notice, "That is Aron’s link. This phone stays on yours. To change it: You → Forget this phone.");
  assert.equal(JSON.parse(p.storage.getItem("mat.cache")).data.me, "Mika", "the saved trip is still the owner's");
  assert.equal(p.storage.writes.some(([, v]) => v !== null && v.includes(w.keys.Aron)), false, "the friend's key was never stored");
  // Every request after it is the owner's.
  p.net.sent.length = 0;
  await p.store.checkRev();
  assert.deepEqual(p.net.sent.map((b) => b.key), [w.keys.Mika]);
});

test("the owner's unsent line still goes out as the owner after a friend's link was opened", async () => {
  const w = await trip();
  const p = await on(w, "Mika");
  p.net.offline = true;
  p.store.addExpense({ day: "2037-12-11", title: "Made-up ramen", amount: 900, currency: "JPY", paidBy: "Mika", split: ["Mika", "Aron", "Tess"], splitMode: "equal", splitVals: [], note: "", kind: "" });
  await p.store.idle();
  p.net.offline = false;
  await p.store.boot({ candidate: w.keys.Tess });
  await p.store.idle();
  assert.equal(w.fake.tables.Expenses.find((e) => e.title === "Made-up ramen").added_by, "Mika");
});

test("the owner's own new link is taken as today; a friend's phone still switches to another friend's, or the owner's", async () => {
  const w = await trip();
  const fresh = newLinkKey();
  const p = await on(w, "Mika");
  const keys = JSON.parse(w.fake.props.PERSON_KEYS);
  keys.Mika.hash = sha256(fresh);
  w.fake.props.PERSON_KEYS = JSON.stringify(keys);
  await p.store.boot({ candidate: fresh });
  await p.store.idle();
  assert.equal(p.storage.getItem("mat.key"), fresh);
  assert.deepEqual([p.store.state.status, p.store.state.me], ["ready", "Mika"]);
  for (const [from, to] of [["Aron", "Tess"], ["Tess", "Aron"]]) {
    const q = await openedWith(w, from, w.keys[to]);
    assert.equal(q.storage.getItem("mat.key"), w.keys[to]);
    assert.equal(q.store.state.me, to);
    assert.equal(q.store.state.notice, null);
  }
  w.keys.Mika = fresh;
  const r = await openedWith(w, "Aron", fresh);
  assert.equal(r.storage.getItem("mat.key"), fresh);
  assert.equal(r.store.state.me, "Mika");
});

// Adds a line with no signal, as whoever the phone is.
async function offlineLine(p, title, who) {
  p.net.offline = true;
  p.store.addExpense({ day: "2037-12-11", title, amount: 900, currency: "JPY", paidBy: who, split: ["Mika", "Aron", "Tess"], splitMode: "equal", splitVals: [], note: "", kind: "" });
  await p.store.idle();
  p.net.offline = false;
}
const byLine = (w, title) => (w.fake.tables.Expenses.find((e) => e.title === title) || {}).added_by;

test("I1: Aron's phone lent to Mika with Aron's unsent line: Aron's own link takes it back and the line goes out as Aron", async () => {
  const w = await trip();
  const p = await on(w, "Aron");
  await offlineLine(p, "Aron's ramen", "Aron");
  await p.store.boot({ candidate: w.keys.Mika });
  await p.store.idle();
  assert.equal(p.store.state.me, "Mika");
  assert.deepEqual(p.store.state.held, { n: 1, who: "Aron" });
  assert.equal(byLine(w, "Aron's ramen"), undefined, "never written as Mika");
  // Tess's link is no way off it: none of the lines are his.
  await p.store.boot({ candidate: w.keys.Tess });
  await p.store.idle();
  assert.deepEqual([p.store.state.me, p.storage.getItem("mat.key")], ["Mika", w.keys.Mika]);
  await p.store.boot({ candidate: w.keys.Aron });
  await p.store.idle();
  assert.deepEqual([p.store.state.me, p.storage.getItem("mat.key")], ["Aron", w.keys.Aron]);
  assert.equal(byLine(w, "Aron's ramen"), "Aron");
  assert.deepEqual([p.store.state.held, JSON.parse(p.storage.getItem("mat.queue"))], [null, []]);
});

const KEPT = (n, who) => (n === 1 ? "1 line" : n + " lines") + " by " + who + (n === 1 ? " is" : " are") + " kept on this phone, not sent. You → Forget this phone drops " + (n === 1 ? "it." : "them.");

test("R1: the sentence that lines are kept, not sent, goes when they are sent, not before, and counts only what is left", async () => {
  const w = await trip();
  const p = await on(w, "Aron");
  await offlineLine(p, "Aron one", "Aron");
  await offlineLine(p, "Aron two", "Aron");
  await p.store.boot({ candidate: w.keys.Mika });
  await p.store.idle();
  assert.deepEqual([p.store.state.notice, p.store.state.heldText], [KEPT(2, "Aron"), KEPT(2, "Aron")]);
  // Still held: every check, load, change and another friend's link leave it.
  await p.store.checkRev();
  await p.store.refresh();
  await p.store.flush();
  await p.store.idle();
  assert.deepEqual([p.store.state.notice, p.store.state.heldText, p.store.state.held], [KEPT(2, "Aron"), KEPT(2, "Aron"), { n: 2, who: "Aron" }]);
  // Aron's link is taken but the adds get no answer: no longer held, still not sent.
  const seen = [];
  p.store.subscribe((s) => seen.push(s.heldText));
  p.net.lose.add("addExpense");
  const real = w.fake.world.addExpense_;
  w.fake.world.addExpense_ = () => { throw new Error("boom"); };
  await p.store.boot({ candidate: w.keys.Aron });
  await p.store.idle();
  assert.equal(p.store.state.me, "Aron");
  assert.equal(byLine(w, "Aron one"), undefined);
  assert.equal(p.store.state.heldText, KEPT(2, "Aron"), "waiting is not sent");
  // Now they go out: the sentence counts down with them and is gone with the last.
  w.fake.world.addExpense_ = real;
  p.net.lose.clear();
  await p.store.checkRev();
  await p.store.flush();
  await p.store.idle();
  assert.deepEqual([byLine(w, "Aron one"), byLine(w, "Aron two")], ["Aron", "Aron"]);
  assert.deepEqual([p.store.state.notice, p.store.state.heldText, p.store.state.held], [null, null, null]);
  assert.ok(seen.includes(KEPT(1, "Aron")), "put right after the first: " + JSON.stringify([...new Set(seen)]));
});

test("R1: one person's lines sent while another's are now held: the sentence is the other's", async () => {
  const w = await trip();
  const p = await on(w, "Aron");
  await offlineLine(p, "Aron's ramen", "Aron");
  await p.store.boot({ candidate: w.keys.Mika });
  await p.store.idle();
  await offlineLine(p, "Mika's tea", "Mika");
  assert.equal(p.store.state.notice, KEPT(1, "Aron"));
  await p.store.boot({ candidate: w.keys.Aron });
  await p.store.idle();
  assert.equal(byLine(w, "Aron's ramen"), "Aron");
  assert.deepEqual([p.store.state.notice, p.store.state.heldText, p.store.state.held], [KEPT(1, "Mika"), KEPT(1, "Mika"), { n: 1, who: "Mika" }]);
});

test("I1: the owner's own phone holding a friend's line and his own: the friend's link sends the friend's, the owner's own link comes back and sends his", async () => {
  const w = await trip();
  // Aron's line was written here, then Mika opened his own link and wrote one with no signal.
  const p = await on(w, "Aron");
  await offlineLine(p, "Aron's ramen", "Aron");
  await p.store.boot({ candidate: w.keys.Mika });
  await p.store.idle();
  await offlineLine(p, "Mika's tea", "Mika");
  await p.store.boot({ candidate: w.keys.Aron });
  await p.store.idle();
  assert.equal(byLine(w, "Aron's ramen"), "Aron");
  assert.equal(byLine(w, "Mika's tea"), p.store.state.me === "Aron" ? undefined : "Mika", "never as Aron");
  assert.deepEqual(p.store.state.held, { n: 1, who: "Mika" });
  await p.store.boot({ candidate: w.keys.Mika });
  await p.store.idle();
  assert.deepEqual([p.store.state.me, p.storage.getItem("mat.key")], ["Mika", w.keys.Mika], "the owner's own link is always taken");
  assert.equal(byLine(w, "Mika's tea"), "Mika");
  // Nothing of a friend's is held now: a friend's link is not taken.
  await p.store.boot({ candidate: w.keys.Aron });
  await p.store.idle();
  assert.equal(p.store.state.me, "Mika");
});

test("I1: an unsent ticket picture by the candidate's person counts as theirs too", async () => {
  const w = await trip();
  const p = phone(w.fake, memStorage({ "mat.key": w.keys.Mika }));
  p.storage.setItem("mat.queue", JSON.stringify([{ ticket: { id: "ticketpic0001", stop: "planstop1203", mime: "image/png", name: "made-up.png" }, by: "Aron", at: "2037-12-10T00:00:00.000Z", size: 10, sent: false, kept: true }]));
  await p.store.boot();
  await p.store.idle();
  assert.equal(p.store.state.me, "Mika");
  await p.store.boot({ candidate: w.keys.Aron });
  await p.store.idle();
  assert.equal(p.store.state.me, "Aron");
});

// A phone with a stored key and no trip it can read: nothing saved, or a plan
// in IndexedDB that does not answer (the mark is there, the plan is not).
for (const kind of ["nothing saved", "a silent IndexedDB"]) {
  const blank = (w, key) => {
    const planKeep = { restart() {}, wipe: async () => {}, get: async () => null, put: async () => true, drop: async () => {} };
    const init = { "mat.key": key, ...(kind === "nothing saved" ? {} : { "mat.cacheIn": JSON.stringify({ in: "idb", rev: 3 }), "mat.me": "Mika" }) };
    return phone(w.fake, memStorage(init), { planKeep });
  };
  test("M1, " + kind + ": the owner's key is never replaced by a friend's link", async () => {
    const w = await trip();
    const p = blank(w, w.keys.Mika);
    await p.store.boot({ candidate: w.keys.Aron });
    await p.store.idle();
    assert.equal(p.storage.getItem("mat.key"), w.keys.Mika);
    assert.deepEqual([p.store.state.status, p.store.state.me], ["ready", "Mika"]);
    assert.equal(p.store.state.notice, "That is Aron’s link. This phone stays on yours. To change it: You → Forget this phone.");
  });
  test("M1, " + kind + ": a friend's phone, a refused stored key and the owner's own link are taken as before; no answer takes nothing", async () => {
    const w = await trip();
    for (const [stored, candidate, me] of [[w.keys.Aron, w.keys.Tess, "Tess"], ["made-up-dead", w.keys.Aron, "Aron"], [w.keys.Aron, w.keys.Mika, "Mika"]]) {
      const p = blank(w, stored);
      await p.store.boot({ candidate });
      await p.store.idle();
      assert.deepEqual([p.storage.getItem("mat.key"), p.store.state.me], [candidate, me]);
    }
    for (const [how, said] of [["network", "That link couldn’t be checked just now. Open it again once you have signal."], ["server", "That link couldn’t be checked just now. Open it again in a few minutes."]]) {
      const fake = async (body) => {
        if (body.key === w.keys.Mika && how === "network") throw new TypeError("no signal");
        return body.key === w.keys.Mika ? { ok: false, error: "server", message: "x" } : w.fake(body);
      };
      const p = blank({ fake }, w.keys.Mika);
      await p.store.boot({ candidate: w.keys.Aron });
      await p.store.idle();
      assert.equal(p.storage.getItem("mat.key"), w.keys.Mika, how);
      assert.equal(p.store.state.notice, said);
    }
  });
}

test("M4: a friend's link refused on the owner's phone does not count as that friend opening it; one taken does", async () => {
  const w = await trip();
  await openedWith(w, "Mika", w.keys.Aron);
  assert.equal(JSON.parse(w.fake.props.SEEN).Aron, undefined);
  await openedWith(w, "Tess", w.keys.Aron);
  assert.match(JSON.parse(w.fake.props.SEEN).Aron.o, /^2\d{3}-/);
});

test("a refused friend's link on the owner's phone says what it said before", async () => {
  const w = await trip();
  const p = await openedWith(w, "Mika", "made-up-key");
  assert.equal(p.storage.getItem("mat.key"), w.keys.Mika);
  assert.equal(p.store.state.notice, "That link didn’t work. This phone stays on the link it already had.");
});

test("Forget this phone still lets another person's link open on purpose", async () => {
  const w = await trip();
  const p = await on(w, "Mika");
  p.store.forgot();
  p.storage.setItem("mat.key", w.keys.Aron);
  const q = phone(w.fake, p.storage);
  await q.store.boot();
  assert.equal(q.store.state.me, "Aron");
});

// ---------- a friend's phone when its link changes ----------

for (const how of ["setLink", "cancelLink"]) {
  test("a friend's phone after the owner's " + how + ": the trip comes off, its unsent line is kept, and goes out as them on the new link", async () => {
    const w = await trip();
    const owner = await on(w, "Mika");
    const p = await on(w, "Aron");
    p.net.offline = true;
    p.store.addExpense({ day: "2037-12-11", title: "Kept ramen", amount: 900, currency: "JPY", paidBy: "Aron", split: ["Mika", "Aron", "Tess"], splitMode: "equal", splitVals: [], note: "", kind: "" });
    await p.store.idle();
    const key = newLinkKey();
    const hash = await hashOfKey(key);
    if (how === "setLink") await owner.store.setLink("Aron", hash, w.mark("Aron"));
    else await owner.store.cancelLink("Aron", w.mark("Aron"));
    p.net.offline = false;
    firstRefusedAgo(p.storage);
    await p.store.checkRev();
    await p.store.idle();
    assert.deepEqual([p.store.state.status, p.store.state.keyRefused, p.store.state.trip], ["nokey", true, null]);
    assert.deepEqual(p.store.state.cleared, { kept: 1 });
    assert.equal(p.storage.getItem("mat.key"), null);
    assert.deepEqual(JSON.parse(p.storage.getItem("mat.queue")).map((q) => [q.expense.title, q.addedBy]), [["Kept ramen", "Aron"]]);
    assert.equal(w.fake.tables.Expenses.some((e) => e.title === "Kept ramen"), false);
    if (how === "cancelLink") await owner.store.setLink("Aron", hash, "");
    p.storage.setItem("mat.key", key);
    const q = phone(w.fake, p.storage);
    await q.store.boot();
    await q.store.idle();
    assert.equal(w.fake.tables.Expenses.find((e) => e.title === "Kept ramen").added_by, "Aron");
    assert.deepEqual(JSON.parse(p.storage.getItem("mat.queue")), []);
  });
}

test("the fixtures here hold no 64-hex run of their own", () => {
  assert.equal(HEX64.test(JSON.stringify(SEED)), false);
});
