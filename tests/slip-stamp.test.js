// The slip's stamp lands on the tap (it used to say "Checking…" until the
// whole trip had loaded), and the settled seal waits until the stamp is saved,
// since one that is not can still be withdrawn (#164). And the bar at the top:
// "No signal" only when the phone itself says so. Drawn into the small
// stand-in page of stand-in-dom.mjs; how it looks is in tests/e2e/settle.e2e.cjs.
// Every name and amount here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { N } from "./stand-in-dom.mjs";
import { createApi } from "../js/api.js";
import { createStore } from "../js/store.js";
import { mountSlip } from "../js/views/slip.js";
import { mountNet } from "../js/views/net.js";
import { settlementSummary, summaryText } from "../js/views/money.js";

const { createFakeBackend } = createRequire(import.meta.url)("./fake-backend.cjs");

// ---- the stand-in's nodes, with the selectors these two views use ----
const matches = (n, sel) =>
  sel.split(",").some((one) => {
    const parts = one.trim().replace(/\s+>\s+/g, " ").split(/\s+/);
    const hit = (x, p) => {
      const tag = /^[a-z]+/i.exec(p);
      if (tag && x.tag !== tag[0]) return false;
      for (const c of p.matchAll(/\.([\w-]+)/g)) if (!x.cls.has(c[1])) return false;
      for (const i of p.matchAll(/#([\w-]+)/g)) if (x.id !== i[1]) return false;
      for (const a of p.matchAll(/\[data-(\w+)(?:="([^"]*)")?\]/g)) if (x.dataset[a[1]] === undefined || (a[2] !== undefined && x.dataset[a[1]] !== a[2])) return false;
      return true;
    };
    if (!hit(n, parts.at(-1))) return false;
    let up = n.parent;
    for (const p of parts.slice(0, -1).reverse()) {
      while (up && !hit(up, p)) up = up.parent;
      if (!up) return false;
      up = up.parent;
    }
    return true;
  });
class E extends N {
  constructor(tag) {
    super(tag);
    this.classList.contains = (c) => this.cls.has(c);
  }
  querySelectorAll(sel) { return this.all((n) => matches(n, sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  closest(sel) { let n = this; while (n && !matches(n, sel)) n = n.parent; return n; }
  prepend(...x) { const rest = this.ch; this.ch = []; this.append(...x, ...rest); }
  tap(target) { for (const f of this.ls.click || []) f({ target }); }
}
document.createElement = (t) => new E(t);

const KEY = "test-key";
const NOW = Date.UTC(2037, 11, 11, 3);
const OWES = { expenses: [{ id: "exp00009", day: "pre", title: "Lodge", amount: 3000, currency: "CAD", paidBy: "Mika", split: ["Mika", "Aron"] }] };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

async function slipOf(fake = createFakeBackend(OWES)) {
  const kept = new Map([["mat.key", KEY], ["mat.me", "Aron"]]);
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
  const held = new Map(); // action -> promise its next answers wait for
  const hold = (action) => { let go; held.set(action, new Promise((r) => { go = r; })); return () => { held.delete(action); go(); }; };
  const sent = [];
  const net = { off: false };
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push(body.action);
    if (net.off) throw new TypeError("Failed to fetch");
    const env = await fake(body);
    await held.get(body.action);
    return { ok: true, status: 200, text: async () => JSON.stringify(env) };
  };
  const store = createStore({ api: createApi({ url: "https://example.test/exec", getKey: () => KEY, getActor: () => "Aron", fetchImpl }), storage, now: () => NOW });
  await store.boot();
  const slip = new E("div");
  mountSlip(slip, store);
  const spot = () => slip.querySelector('button.spot[data-key="Aron>Mika"]');
  const stamp = () => { slip.tap(spot()); slip.tap(spot()); };
  return { fake, store, slip, spot, stamp, hold, sent, net };
}
const paid = (slip) => slip.querySelectorAll(".s-row.is-paid");

test("the second tap turns the row into the stamped row at once, sending, while the check behind it has not answered", async () => {
  const s = await slipOf();
  const go = s.hold("rev");
  s.stamp();
  assert.equal(paid(s.slip).length, 1, "stamped in the tap's own turn");
  const row = paid(s.slip)[0];
  assert.ok(row.cls.has("is-pending"), "the look a stamp on its way has");
  assert.match(row.textContent, /Sending…/);
  assert.equal(row.querySelectorAll(".stamp.hit").length, 1, "coming down");
  assert.doesNotMatch(s.slip.textContent, /Checking/);
  assert.equal(s.slip.querySelectorAll(".s-row.is-open").length, 0);
  await nap(20);
  assert.equal(s.sent.includes("addPayment"), false, "not sent before the check has answered");
  go();
  await s.store.idle();
  assert.equal(paid(s.slip)[0].cls.has("is-pending"), false);
  assert.equal(s.fake.tables.Settlements.length, 1);
});

test("a second tap on the spot after a stamp makes no second payment", async () => {
  const s = await slipOf();
  const go = s.hold("rev");
  const old = s.spot();
  s.stamp();
  s.slip.tap(old); // the finger lands again on what was there
  go();
  await s.store.idle();
  assert.equal(s.fake.tables.Settlements.length, 1);
});

test("the settled seal waits until the last stamp is saved, then comes down", async () => {
  const s = await slipOf();
  const go = s.hold("addPayment");
  s.stamp();
  await nap(1000);
  assert.equal(s.slip.querySelectorAll("#bigSeal").length, 0, "nothing while it could still be withdrawn");
  assert.equal(s.slip.cls.has("is-filed"), false);
  go();
  await s.store.idle();
  await nap(1000);
  assert.equal(s.slip.querySelectorAll("#bigSeal").length, 1, "the seal, for a stamp that is saved");
});

test("review 5: with no answer the row says what a waiting line on the receipt says, not Sending…", async () => {
  const s = await slipOf();
  s.net.off = true;
  s.stamp();
  assert.match(paid(s.slip)[0].textContent, /Sending…/, "its first try");
  await s.store.idle();
  assert.match(paid(s.slip)[0].textContent, /Will send when the trip sheet answers/);
  assert.doesNotMatch(paid(s.slip)[0].textContent, /Sending…/);
  s.net.off = false;
  await s.store.checkRev();
  await s.store.idle();
  assert.doesNotMatch(paid(s.slip)[0].textContent, /Will send|Sending/);
});

test("review 6: the copied summary says Provisional from the tap until the stamp is saved", async () => {
  const s = await slipOf();
  const go = s.hold("rev");
  s.stamp();
  const text = () => summaryText(settlementSummary(s.store.state, NOW));
  assert.match(text(), /All settled/);
  assert.match(text(), /Provisional\. Some changes haven’t synced\./);
  go();
  await s.store.idle();
  assert.match(text(), /All settled/);
  assert.doesNotMatch(text(), /Provisional/);
});

test("a stamp withdrawn leaves the slip as the other phone's stamp made it, with no seal pressed for this one", async () => {
  const s = await slipOf();
  await s.fake({ key: KEY, actor: "Mika", action: "addPayment", args: { payment: { id: "otherpay0001", from: "Aron", to: "Mika", cad: 1500, seed: 5, rot: 1 } } });
  await s.fake({ key: KEY, actor: "Mika", action: "addExpense", args: { expense: { id: "exp00010", day: "pre", title: "Skis", amount: 200, currency: "CAD", paidBy: "Mika", split: ["Mika", "Aron"], splitMode: "equal", splitVals: [], note: "", kind: "" } } });
  s.stamp(); // all of the C$1,500 it still shows
  assert.equal(s.slip.querySelectorAll(".s-row.is-open").length, 0);
  await s.store.idle();
  await nap(1000);
  assert.deepEqual(paid(s.slip).map((r) => r.dataset.pid), ["otherpay0001"]);
  assert.equal(s.slip.querySelectorAll(".s-row.is-open").length, 1, "the rest is open again");
  assert.equal(s.slip.querySelectorAll("#bigSeal").length, 0);
});

// ---- the bar ----

function bar(state, { unsent = 0, model = null } = {}) {
  const root = new E("div");
  const ready = model ? { model: () => model, decided: () => true, subscribe() {}, onFetch() {}, onOpen() {} } : null;
  mountNet(root, { state: { loadedAt: 1, queueStorageFailed: false, ...state }, outbox: () => ({ unsent, waiting: unsent }), subscribe() {} }, { ready });
  const strip = root.querySelector("#net");
  return strip.hidden ? null : strip.textContent;
}

test("the bar says No signal only when the phone itself has no network", () => {
  assert.equal(bar({ online: false, hasNetwork: true }), "Can’t reach the trip sheet. Showing what this phone last saw.");
  assert.equal(bar({ online: false, hasNetwork: true }, { unsent: 1 }), "Can’t reach the trip sheet. Showing what this phone last saw. 1 to send.");
  assert.equal(bar({ online: false, hasNetwork: true, loadedAt: null }), "Can’t reach the trip sheet.");
  assert.equal(bar({ online: false, hasNetwork: false }), "No signal. Showing what this phone last saw.");
  assert.equal(bar({ online: false, hasNetwork: false, loadedAt: null }), "No signal.");
  assert.equal(bar({ online: true, hasNetwork: true }), null);
  assert.equal(bar({ online: false, hasNetwork: true }, { model: { kind: "nokeep", why: "cache", l1: "This phone holds an older plan" } }), "Can’t reach the trip sheet. This phone holds an older plan.");
  assert.match(bar({ online: false, hasNetwork: true, queueStorageFailed: true }), /^Can’t reach the trip sheet\. Couldn’t save unsent changes/);
});
