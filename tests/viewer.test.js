// Issue 103: the look-only link, the phone's side (js/store.js): state.viewer
// from a load and from the saved trip, nothing but load and rev ever sent, the
// address-key candidate rules, and the map key's address (js/plan.js
// viewMapsUrl). Through the fake backend; every key and name is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createApi } from "../js/api.js";
import { createStore } from "../js/store.js";
import { viewMapsUrl } from "../js/plan.js";

const require = createRequire(import.meta.url);
const { createFakeBackend } = require("./fake-backend.cjs");
const SEED = require("./fixtures/seed.json");

const VIEW_ONLY = "This is a look-only link. It can’t change anything.";
const LOOK_ONLY_NOTICE = "That is a look-only link. This phone stays on its own link.";

function memStorage(init = {}) {
  const map = new Map(Object.entries(init));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
}

// One phone on `storage`; every request it sends is in net.sent.
function phone(fake, storage) {
  const net = { offline: false, sent: [] };
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    net.sent.push(body);
    if (net.offline) throw new TypeError("Failed to fetch");
    const env = await fake(body);
    return { ok: true, status: 200, text: async () => JSON.stringify(env) };
  };
  const api = createApi({ url: "https://example.test/exec", getKey: () => storage.getItem("mat.key"), getActor: () => storage.getItem("mat.me"), fetchImpl, isOnline: () => true });
  const store = createStore({ api, storage, now: () => Date.UTC(2037, 11, 11, 3), wait: async () => {} });
  return { store, net, storage };
}
function trip() {
  const fake = createFakeBackend(SEED);
  return { fake, mika: fake.personKey("Mika"), nana: fake.viewerKey("Nana") };
}
async function opened(w, key, { candidate } = {}) {
  const p = phone(w.fake, memStorage({ "mat.key": key }));
  await p.store.boot(candidate ? { candidate } : {});
  await p.store.idle();
  return p;
}
const actions = (p) => p.net.sent.map((b) => b.action);

test("a look-only link's phone: state.viewer from its load, and from the saved trip with no signal", async () => {
  const w = trip();
  const p = await opened(w, w.nana);
  assert.equal(p.store.state.status, "ready");
  assert.equal(p.store.state.viewer, true);
  assert.deepEqual(p.store.state.people, []);
  assert.ok(p.store.state.trip && p.store.state.trip.start, "the trip is there");
  const again = phone(w.fake, p.storage);
  again.net.offline = true;
  await again.store.boot();
  assert.equal(again.store.state.viewer, true, "from the saved trip, before any answer");
  // A friend's phone is never one.
  const f = await opened(w, w.mika);
  assert.equal(f.store.state.viewer, false);
});

test("nothing but load and rev leaves a look-only phone: every other call is refused here, unsent", async () => {
  const w = trip();
  const p = await opened(w, w.nana);
  const n = p.net.sent.length;
  for (const go of [() => p.store.setLink("Aron", "a".repeat(64), ""), () => p.store.cancelLink("Aron", ""), () => p.store.setViewer("Gran", "b".repeat(64), ""), () => p.store.cancelViewer("Gran", ""), () => p.store.claudeToken()]) {
    await assert.rejects(go(), (err) => err.message === VIEW_ONLY && err.code === "bad_input");
  }
  assert.equal(await p.store.autoPayments(), null);
  assert.equal(await p.store.syncPayments(), null);
  assert.deepEqual(await p.store.syncTodos({ force: true }), { ok: false, code: "bad_input", message: VIEW_ONLY });
  assert.equal(await p.store.loadHistory(), null);
  assert.deepEqual(await p.store.historyFor("x"), []);
  assert.equal(await p.store.fetchTicket("t1"), null);
  assert.equal(await p.store.listTickets({ force: true }), null);
  assert.equal(await p.store.listTicketFile("h1"), null);
  assert.equal(await p.store.linksList(), null);
  p.store.setMe("Mika");
  assert.equal(p.store.state.me, null, "a look-only link is nobody");
  assert.equal(p.net.sent.length, n, "nothing reached the api");
  await p.store.checkRev();
  await p.store.refresh();
  await p.store.idle();
  assert.deepEqual([...new Set(actions(p))].sort(), ["load", "rev"]);
});

test("a look-only link in the address of a phone on its own link: not stored, the phone says why", async () => {
  const w = trip();
  const p = await opened(w, w.mika, { candidate: w.nana });
  assert.equal(p.storage.getItem("mat.key"), w.mika);
  assert.equal(p.store.state.viewer, false);
  assert.equal(p.store.state.me, "Mika");
  assert.equal(p.store.state.notice, LOOK_ONLY_NOTICE);
});

test("a look-only phone given a personal link becomes that person; given a new look-only link, takes it", async () => {
  const w = trip();
  const p = await opened(w, w.nana, { candidate: w.mika });
  assert.equal(p.storage.getItem("mat.key"), w.mika);
  assert.equal(p.store.state.viewer, false);
  assert.equal(p.store.state.me, "Mika");
  // Nana's link replaced: her phone opened with the new one takes it.
  const v = await opened(w, w.nana);
  const fresh = w.fake.viewerKey("Nana");
  const again = phone(w.fake, v.storage);
  await again.store.boot({ candidate: fresh });
  await again.store.idle();
  assert.equal(again.storage.getItem("mat.key"), fresh);
  assert.equal(again.store.state.viewer, true);
});

test("viewMapsUrl: the place on a map, never directions from the phone", () => {
  assert.equal(viewMapsUrl({ place: "https://maps.example.test/p/1", lat: 35.1, lng: 139.2 }), "https://maps.example.test/p/1");
  assert.equal(viewMapsUrl({ place: "Somewhere", lat: 35.1, lng: 139.2, title: "T" }), "https://www.google.com/maps/search/?api=1&query=35.1,139.2");
  assert.equal(viewMapsUrl({ place: "Kumo Garden", title: "T" }), "https://www.google.com/maps/search/?api=1&query=Kumo%20Garden");
  assert.equal(viewMapsUrl({ title: "Tea & cake" }), "https://www.google.com/maps/search/?api=1&query=Tea%20%26%20cake");
  assert.equal(viewMapsUrl({ place: "javascript:alert(1)" }), "https://www.google.com/maps/search/?api=1&query=javascript%3Aalert(1)");
  assert.equal(viewMapsUrl({}), "");
  for (const u of [viewMapsUrl({ lat: 1, lng: 2 }), viewMapsUrl({ title: "x" })]) assert.equal(u.includes("/dir/"), false);
});
