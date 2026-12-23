// The slip's stamp lands on the tap and looks settled from then on, while an
// ordinary send is on its way; only one that is late, or a phone with no
// signal, says it waits. The settled seal waits until the stamp is saved,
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

// net: off, requests fail; none, the phone itself reports no network.
async function slipOf(fake = createFakeBackend(OWES), kept = new Map([["mat.key", KEY], ["mat.me", "Aron"]]), net = { off: false, none: false }) {
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
  const held = new Map(); // action -> promise its next answers wait for
  const hold = (action) => { let go; held.set(action, new Promise((r) => { go = r; })); return () => { held.delete(action); go(); }; };
  const sent = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push(body.action);
    if (net.off) throw new TypeError("Failed to fetch");
    const env = await fake(body);
    await held.get(body.action);
    return { ok: true, status: 200, text: async () => JSON.stringify(env) };
  };
  const store = createStore({ api: createApi({ url: "https://example.test/exec", getKey: () => KEY, getActor: () => "Aron", fetchImpl }), storage, now: () => NOW + (net.slept || 0), hasNetwork: () => !net.none });
  await store.boot();
  const slip = new E("div");
  const say = new E("span");
  const heard = []; // what the live region is given, each time it changes
  mountSlip(slip, store, { say });
  store.subscribe(() => { if (say.textContent !== (heard.at(-1) ?? "")) heard.push(say.textContent); });
  const spot = () => slip.querySelector('button.spot[data-key="Aron>Mika"]');
  const stamp = () => { slip.tap(spot()); slip.tap(spot()); };
  return { fake, store, slip, spot, stamp, hold, sent, net, kept, heard };
}
const paid = (slip) => slip.querySelectorAll(".s-row.is-paid");
const turns = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
// The one stamped row as a saved one looks: full strength, "Paid <day>.", nothing about sending.
function looksSettled(slip, why) {
  assert.equal(paid(slip).length, 1, why);
  const row = paid(slip)[0];
  assert.equal(row.cls.has("is-pending"), false, why + ": not faded");
  assert.match(row.querySelector(".s-sub").textContent, /^Paid \w+ \w+ \d+\. Nothing more to send\.$/, why);
  assert.equal(row.querySelector("button.spot").at["aria-label"], "Paid. Undo paid?", why);
}
function looksWaiting(slip, words, why) {
  assert.equal(paid(slip).length, 1, why);
  const row = paid(slip)[0];
  assert.equal(row.cls.has("is-pending"), true, why + ": faded");
  assert.equal(row.querySelector(".s-sub").textContent, words, why);
  assert.equal(row.querySelector("button.spot").at["aria-label"], words + (words.endsWith("…") ? "" : ".") + " Undo paid?", why + ": the button says the same");
}
const NO_ANSWER = "Will send when the trip sheet answers";
const NO_SIGNAL = "Will send when signal returns";
const HEARD = "C$1,500.00 to Mika. ";

test("the second tap turns the row into the stamped row at once, looking settled, while the check behind it has not answered", async () => {
  const s = await slipOf();
  const go = s.hold("rev");
  s.stamp();
  assert.equal(paid(s.slip).length, 1, "stamped in the tap's own turn");
  const row = paid(s.slip)[0];
  looksSettled(s.slip, "from the tap");
  assert.equal(row.querySelectorAll(".stamp.hit").length, 1, "coming down");
  assert.doesNotMatch(s.slip.textContent, /Checking/);
  assert.equal(s.slip.querySelectorAll(".s-row.is-open").length, 0);
  await nap(20);
  assert.equal(s.sent.includes("addPayment"), false, "not sent before the check has answered");
  go();
  await s.store.idle();
  looksSettled(s.slip, "saved");
  assert.equal(s.fake.tables.Settlements.length, 1);
});

for (const action of ["rev", "addPayment"]) {
  test("no answer to " + action + ": the row looks settled for 10 seconds, then says it waits; the answer settles it, one payment", async (t) => {
    const s = await slipOf();
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const go = s.hold(action);
    s.stamp();
    await turns();
    t.mock.timers.tick(9999);
    await turns();
    looksSettled(s.slip, "9.999 s");
    t.mock.timers.tick(1);
    looksWaiting(s.slip, NO_ANSWER, "10 s");
    s.store.markSeen(); // drawn again: nothing more to say
    assert.deepEqual(s.heard, [HEARD + NO_ANSWER + "."], "said once");
    go();
    await s.store.idle();
    looksSettled(s.slip, "answered");
    t.mock.timers.tick(20000);
    looksSettled(s.slip, "and stays so");
    assert.deepEqual(s.heard, [HEARD + NO_ANSWER + ".", ""], "and emptied, not read");
    assert.equal(s.fake.tables.Settlements.length, 1);
    assert.equal(s.sent.filter((a) => a === "addPayment").length, 1);
  });
}

test("the page asleep past the 10 seconds, its timers with it: the next look says the stamp waits", async (t) => {
  const s = await slipOf();
  t.mock.timers.enable({ apis: ["setTimeout"] }); // no timer of the page runs
  s.hold("addPayment");
  s.stamp();
  await turns();
  looksSettled(s.slip, "on its way");
  s.net.slept = 60000;
  s.store.networkChanged(); // any word of the store's own
  looksWaiting(s.slip, NO_ANSWER, "a minute later");
});

test("a phone with no signal: the row says it waits from the tap; back in signal, it is sent once and settles", async () => {
  const s = await slipOf();
  s.net.none = s.net.off = true;
  s.stamp();
  looksWaiting(s.slip, NO_SIGNAL, "from the tap");
  await s.store.idle();
  looksWaiting(s.slip, NO_SIGNAL, "still");
  s.net.none = s.net.off = false;
  s.store.networkChanged();
  looksWaiting(s.slip, NO_ANSWER, "signal, no answer yet");
  await s.store.checkRev();
  await s.store.idle();
  looksSettled(s.slip, "sent");
  assert.equal(s.fake.tables.Settlements.length, 1);
});

test("signal lost while a stamp is on its way: it says so at once, and does not look settled again until it is saved", async () => {
  const s = await slipOf();
  const go = s.hold("addPayment");
  s.stamp();
  await turns();
  looksSettled(s.slip, "on its way");
  s.net.none = true;
  s.store.networkChanged();
  looksWaiting(s.slip, NO_SIGNAL, "lost");
  s.net.none = false;
  s.store.networkChanged();
  looksWaiting(s.slip, NO_ANSWER, "back, still not saved");
  assert.deepEqual(s.heard, [HEARD + NO_SIGNAL + "."], "said once, not again for each change of its words");
  go();
  await s.store.idle();
  looksSettled(s.slip, "saved");
});

test("a reload while the stamp is on its way: the row says it waits, as before, and one payment is saved", async () => {
  const s = await slipOf();
  s.hold("addPayment"); // this page never hears
  s.stamp();
  await turns();
  const again = await slipOf(s.fake, s.kept, { off: true, none: false }); // opened again, no answer yet
  looksWaiting(again.slip, NO_ANSWER, "opened again");
  assert.deepEqual(again.heard, [], "it was so when the app opened: no change to say");
  again.net.off = false;
  await again.store.checkRev();
  await again.store.idle();
  looksSettled(again.slip, "saved");
  assert.equal(s.fake.tables.Settlements.length, 1);
});

test("Undo of a saved payment takes the row off at once; put back, the row says Saving… until it is saved, as it is not kept on the phone", async () => {
  const s = await slipOf();
  s.stamp();
  await s.store.idle();
  const pid = paid(s.slip)[0].dataset.pid;
  let go = s.hold("removePayment");
  s.slip.tap(paid(s.slip)[0]);
  s.slip.tap(s.slip.querySelector("[data-rm]"));
  assert.equal(paid(s.slip).length, 0, "gone with the tap");
  assert.ok(s.spot(), "and the transfer is open again");
  go();
  await s.store.idle();
  go = s.hold("undo");
  s.store.undo(s.store.state.lastChange.token); // the bar's Undo
  looksWaiting(s.slip, "Saving…", "put back");
  assert.equal(paid(s.slip)[0].dataset.pid, pid);
  assert.equal(s.kept.get("mat.queue") ?? "[]", "[]", "nothing on the phone would send it after a close");
  await turns();
  looksWaiting(s.slip, "Saving…", "until it is saved");
  go();
  await s.store.idle();
  looksSettled(s.slip, "saved");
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

test("review 5: with no answer the row says what a waiting line on the receipt says", async () => {
  const s = await slipOf();
  s.net.off = true;
  s.stamp();
  looksSettled(s.slip, "its first try");
  await s.store.idle();
  looksWaiting(s.slip, NO_ANSWER, "the try got no answer");
  s.net.off = false;
  await s.store.checkRev();
  await s.store.idle();
  looksSettled(s.slip, "sent");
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
