// Issue 92: the Links sheet's own rules (js/views/links.js) in a stand-in page:
// when the key goes, what a lost answer leads to, what a fast second tap does.
// Every key is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { root, esc, pagehide } from "./stand-in-dom.mjs";
const { mountLinks } = await import("../js/views/links.js");

const M = (c) => c.repeat(12);
const fault = (code, message = "words of " + code) => Object.assign(new Error(message), { code });
// The hashing runs off this thread, as long as it likes on a busy machine: settle waits for it, then for what follows it.
// SLOW_HASH (ms) holds every hash back, to show that nothing here depends on how fast it is.
let hashing = 0;
const real = globalThis.crypto;
const later = globalThis.setTimeout;
const slow = Number(process.env.SLOW_HASH) || 0;
const cryptoObj = {
  getRandomValues: (a) => real.getRandomValues(a),
  subtle: {
    digest: async (...a) => {
      hashing++;
      try {
        if (slow) await new Promise((r) => later(r, slow));
        return await real.subtle.digest(...a);
      } finally {
        hashing--;
      }
    },
  },
};
const settle = async () => {
  do {
    while (hashing) await new Promise((r) => setImmediate(r));
    for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
  } while (hashing);
};

// The sheet on a page, a store under the test's hand, its own clock and timers.
function world(t) {
  root.replaceChildren();
  const w = { ms: Date.UTC(2037, 11, 3, 5, 2), reply: [], calls: [], lists: 0, marks: { Aron: M("b"), Tess: M("c"), Riko: "" }, home: [], shared: [], copied: [], timers: [] };
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  globalThis.setTimeout = (f, ms) => w.timers.push({ f, ms }) - 1;
  globalThis.clearTimeout = (i) => { if (w.timers[i]) w.timers[i].f = null; };
  t.after(() => { globalThis.setTimeout = realSet; globalThis.clearTimeout = realClear; });
  const subs = [];
  w.state = { status: "ready", personal: true, me: "Mika", links: true, people: [{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }, { name: "Riko" }], trip: { start: "2037-12-10", tz: "Asia/Tokyo" } };
  const answer = async (call) => {
    w.calls.push(call);
    const next = w.reply.shift();
    if (next instanceof Error) throw next;
    if (next && next.wait) await next.wait;
    if (next && next.fail) throw next.fail;
  };
  const store = {
    state: w.state,
    subscribe: (f) => subs.push(f),
    linksList: async () => {
      w.lists++;
      const p = (name, self = false) => ({ name, self, mark: self ? M("a") : w.marks[name], at: "2037-11-18T10:00:00Z", opened: "" });
      return { people: [p("Mika", true), p("Aron"), p("Tess"), p("Riko")], left: [], room: 12, home: w.home.map((name) => ({ name, mark: M("d"), at: "2037-12-01T10:00:00Z" })), homeRoom: 4 - w.home.length };
    },
    setViewer: async (name, hash, was) => {
      await answer(["setViewer", name, hash, was]);
      return { name, mark: hash.slice(0, 12), at: "2037-12-03T05:02:00Z" };
    },
    cancelViewer: async (name, was) => {
      await answer(["cancelViewer", name, was]);
      return { name, had: true };
    },
    setLink: async (name, hash, was) => {
      await answer(["set", name, hash, was]);
      return { name, mark: hash.slice(0, 12), at: "2037-12-03T05:02:00Z" };
    },
    cancelLink: async (name, was) => {
      await answer(["cancel", name, was]);
      return { name, had: true };
    },
  };
  w.sheet = mountLinks(root, store, { share: () => (d) => { w.shared.push(d); return Promise.resolve(); }, copy: async (x) => { w.copied.push(x); return true; }, now: () => w.ms, address: () => "https://example.test/mat/", cryptoObj });
  w.tell = () => subs.forEach((f) => f());
  const el = root.querySelector("#links");
  w.text = () => el.textContent;
  w.has = (x) => assert.ok(el.textContent.includes(x), JSON.stringify(x) + " in: " + el.textContent);
  w.not = (x) => assert.equal(el.textContent.includes(x), false, JSON.stringify(x) + " in: " + el.textContent);
  w.row = (name) => el.querySelectorAll(".lk-row").find((r) => r.dataset.name === name);
  w.tap = (words, name, wait = 600) => {
    w.ms += wait;
    const b = (name ? w.row(name) : el).querySelectorAll("button").find((x) => x.textContent === words && !x.disabled);
    assert.ok(b, "a button " + words + " in: " + el.textContent);
    b.click();
  };
  // The same for an at-home row (issue 103), the add row while it asks included.
  w.homeTap = (words, name, wait = 600) => {
    w.ms += wait;
    const r = el.querySelectorAll(".lk-row").find((x) => x.dataset.home === name);
    assert.ok(r, "an at-home row for " + name + " in: " + el.textContent);
    const b = r.querySelectorAll("button").find((x) => x.textContent === words && !x.disabled);
    assert.ok(b, "a button " + words + " in: " + r.textContent);
    b.click();
  };
  w.say = () => el.querySelector("#lkSay").textContent;
  w.made = () => !!el.querySelector(".lk-tk");
  w.make = async (name, ...reply) => {
    w.reply.push(...reply);
    w.tap("New link", name);
    w.tap("New link", name);
    w.tap("Create", name);
    await settle();
  };
  w.open = async () => { w.sheet.open(null); await settle(); };
  w.keyed = () => { // a Send still has something to send
    const n = w.copied.length;
    const b = el.querySelector("#lkCopy");
    if (b) b.click();
    return w.copied.length > n;
  };
  return w;
}

test("the key goes with the sheet: Close, the app's own close, pagehide, the trip taken off; a late answer draws nothing", async (t) => {
  const w = world(t);
  await w.open();
  await w.make("Aron");
  w.has("Aron has a new link.");
  assert.equal(/[0-9a-f]{64}/.test(w.text()), false);
  const stale = root.querySelector("#lkCopy");
  w.tap("Done");
  w.has("Not handed over yet. Close anyway? Aron has no working link until you make another.");
  w.tap("Close");
  assert.equal(w.sheet.isOpen(), false);
  stale.click();
  assert.equal(w.copied.length, 0, "a button kept from before hands nothing over");
  for (const go of [() => w.sheet.close(false), pagehide, () => { w.state.status = "nokey"; w.tell(); w.state.status = "ready"; w.tell(); }]) {
    await w.open();
    await w.make("Aron");
    assert.equal(w.made(), true);
    go();
    assert.deepEqual([w.sheet.isOpen(), w.made()], [false, false]);
    await w.open();
    assert.equal(w.made(), false);
    let release;
    await w.make("Tess", { wait: new Promise((r) => (release = r)) });
    w.has("Changing…");
    esc();
    assert.equal(w.sheet.isOpen(), true, "Escape does not close a change on its way");
    go();
    release();
    await settle();
    assert.deepEqual([w.sheet.isOpen(), w.made()], [false, false]);
  }
});

test("M5: ten minutes: the key goes and the owner is told; nothing is said when it was handed over", async (t) => {
  const w = world(t);
  await w.open();
  const due = () => w.timers.filter((x) => x.ms === 600000 && x.f).forEach((x) => x.f());
  await w.make("Aron");
  due();
  await settle();
  assert.equal(w.made(), false);
  assert.equal(w.say(), "That link is gone from this phone. Make another.");
  await w.make("Aron");
  w.tap("Copy link");
  await settle();
  due();
  await settle();
  assert.deepEqual([w.made(), w.say()], [false, ""]);
  // A timer the phone held back while asleep: a late tap hands nothing over.
  await w.make("Aron");
  w.ms += 600001;
  const n = w.copied.length;
  root.querySelector("#lkCopy").click();
  await settle();
  assert.deepEqual([w.copied.length, w.made()], [n, false]);
});

test("I3: after a lost answer, busy, a switch turned off, another fault: the key and the question stay, and the same three values go again", async (t) => {
  const w = world(t);
  await w.open();
  await w.make("Aron", fault("network"));
  w.has("No answer. Aron’s old link may already be off.");
  for (const err of [fault("busy"), fault("bad_input", "Links are changed from the script editor only."), fault("server"), fault("network"), fault("teapot")]) {
    w.reply.push(err);
    w.tap("Retry", "Aron");
    await settle();
    w.has("No answer. Aron’s old link may already be off.");
    assert.equal(w.say(), ["server", "network"].includes(err.code) ? "" : err.message);
    assert.equal(w.row("Aron").textContent.includes("Made Nov 18"), true);
  }
  w.tap("Retry", "Aron");
  await settle();
  assert.equal(w.made(), true);
  assert.equal(new Set(w.calls.map((c) => JSON.stringify(c))).size, 1, "the same three values, seven times");
  assert.equal(w.calls.length, 7);
  assert.equal(w.keyed(), true);
});

test("I3: a final answer after a lost one ends it: the key is dropped, the links are read again, the sentence said", async (t) => {
  for (const code of ["stale", "limit", "not_found"]) {
    const w = world(t);
    await w.open();
    await w.make("Aron", fault("network"));
    const lists = w.lists;
    w.reply.push(fault(code));
    w.tap("Retry", "Aron");
    await settle();
    w.not("No answer");
    assert.deepEqual([w.lists, w.say()], [lists + 1, "words of " + code]);
    await w.make("Aron");
    assert.notEqual(w.calls.at(-1)[2], w.calls[0][2], "a new key");
  }
});

test("I3: with no lost answer before it, a refusal is final at once", async (t) => {
  const w = world(t);
  await w.open();
  await w.make("Aron", fault("busy"));
  w.not("No answer");
  assert.equal(w.say(), "words of busy");
  await w.make("Aron");
  assert.equal(w.made(), true);
  assert.notEqual(w.calls[0][2], w.calls[1][2]);
});

test("I3: an unsure cancel keeps asking through busy; an answer with another mark is no answer", async (t) => {
  const w = world(t);
  await w.open();
  w.reply.push(fault("network"), fault("busy"));
  w.tap("Revoke", "Aron");
  w.tap("Revoke link", "Aron");
  w.tap("Revoke", "Aron");
  await settle();
  w.has("No answer.");
  w.tap("Retry", "Aron");
  await settle();
  w.has("No answer.");
  w.tap("Retry", "Aron");
  await settle();
  w.has("No link");
  assert.deepEqual(w.calls, Array(3).fill(["cancel", "Aron", M("b")]));
});

test("I3: Done, Escape and the scrim on an unsure new link ask first; Stay keeps the key, Close drops it", async (t) => {
  const w = world(t);
  await w.open();
  await w.make("Aron", fault("network"));
  for (const go of [() => w.tap("Done"), esc, () => root.querySelector("#lkScrim").click()]) {
    go();
    assert.equal(w.sheet.isOpen(), true);
    w.has("No answer yet. Close anyway? Aron may have no working link until you make another.");
    w.tap("Cancel", "Aron");
    w.has("No answer. Aron’s old link may already be off.");
  }
  w.tap("Done");
  w.tap("Cancel", "Aron");
  w.tap("Retry", "Aron");
  await settle();
  assert.equal(w.made(), true);
  assert.deepEqual(w.calls[0], w.calls[1]);
  w.tap("Copy link");
  await settle();
  w.tap("Done");
  await w.open();
  await w.make("Aron", fault("network"));
  w.tap("Done");
  w.tap("Close", "Aron");
  assert.equal(w.sheet.isOpen(), false);
  // An unsure cancel holds no key: it closes.
  await w.open();
  w.reply.push(fault("network"));
  w.tap("Revoke", "Tess");
  w.tap("Revoke link", "Tess");
  w.tap("Revoke", "Tess");
  await settle();
  w.tap("Done");
  assert.equal(w.sheet.isOpen(), false);
});

test("an unsure row: the others wait, and Leave it never sends its key for another person", async (t) => {
  const w = world(t);
  await w.open();
  await w.make("Aron", fault("network"));
  assert.equal(w.row("Tess").querySelectorAll("button").every((b) => b.disabled), true);
  w.tap("Cancel", "Aron");
  await settle();
  await w.make("Tess");
  assert.equal(w.calls[1][1], "Tess");
  assert.notEqual(w.calls[1][2], w.calls[0][2]);
});

test("M2: a second tap within half a second never passes a question", async (t) => {
  const w = world(t);
  await w.open();
  w.tap("Revoke", "Aron");
  w.tap("Revoke link", "Aron", 100);
  w.has("Revoke Aron’s link? Their phone signs out.");
  w.tap("Revoke link", "Aron", 500);
  w.has("Revoke it now?");
  w.tap("Revoke", "Aron", 100);
  await settle();
  w.tap("Revoke", "Aron", 300);
  await settle();
  assert.equal(w.calls.length, 0);
  w.tap("Revoke", "Aron", 200);
  w.sheet; // the request is on its way: nothing more can be tapped
  assert.equal(root.querySelector("#links").querySelectorAll("button").every((b) => b.disabled), true);
  await settle();
  assert.equal(w.calls.length, 1);
});

test("M6: what is sent says nothing of an old link to someone who had none", async (t) => {
  const w = world(t);
  await w.open();
  await w.make("Riko");
  w.not("stopped working");
  w.tap("Send to Riko");
  await settle();
  assert.match(w.shared[0].text, /^Here’s your link for MAT\. Open it in Safari on your phone\.\nhttps:\/\/example\.test\/mat\/#k=[0-9a-f]{64}$/);
  w.tap("Done");
  await w.open();
  await w.make("Aron");
  w.tap("Send to Aron");
  await settle();
  assert.match(w.shared[1].text, /^Here’s your new link for MAT\. The old one doesn’t work any more\./);
  assert.deepEqual(Object.keys(w.shared[1]), ["text"]);
});

test("M8: a question names its answers; a change on its way and the new link are told to a screen reader", async (t) => {
  const w = world(t);
  await w.open();
  w.tap("New link", "Aron");
  const acts = w.row("Aron").querySelector(".lk-acts");
  assert.deepEqual([acts.at.role, acts.at["aria-labelledby"], acts.querySelector("#lkAsk").textContent], ["group", "lkAsk", "Give Aron a new link? The one they have stops working at once."]);
  let release;
  w.reply.push({ wait: new Promise((r) => (release = r)) });
  w.tap("New link", "Aron");
  w.tap("Create", "Aron");
  await settle();
  const hear = () => root.querySelector("#lkHear").textContent;
  assert.equal(hear(), "Changing…");
  release();
  await settle();
  assert.equal(hear(), "Aron has a new link.");
});

test("issue 103: At home: its head, a row per look-only link (入, 発行済, never 未開封), the add row and its Make link", async (t) => {
  const w = world(t);
  w.home = ["Gran"];
  await w.open();
  const el = root.querySelector("#links");
  w.has("At home · sees Days only");
  w.has("An at-home link shows Days only and can change nothing.");
  const gran = el.querySelectorAll(".lk-row").find((r) => r.dataset.home === "Gran");
  assert.ok(gran, "Gran's row");
  assert.equal(gran.dataset.name, undefined, "never a person's row");
  assert.equal(gran.querySelector(".seal").textContent, "入");
  assert.match(gran.textContent, /Made Dec 1 · Days only, no money, no tickets/);
  assert.ok(gran.textContent.includes("発行済") && !gran.textContent.includes("未開封"));
  assert.deepEqual(gran.querySelectorAll("button").map((b) => b.at["aria-label"]), ["New link for Gran", "Revoke Gran’s link"]);
  w.has("Someone else at home");
  w.has("They see Days. They can change nothing.");
  const field = el.querySelector("#lkHomeName");
  assert.deepEqual([field.maxLength, field.placeholder, field.at["aria-label"], field.at.autocapitalize, field.autocomplete], [24, "Name", "Name of the person at home", "words", "off"]);
  const make = () => el.querySelector("#lkHomeMake");
  const type = (v) => { field.value = v; field.ls.input.forEach((f) => f({})); };
  assert.equal(make().disabled, true, "nothing typed");
  for (const bad of ["   ", "x".repeat(25), "aron", "MIKA", "gran"]) {
    type(bad);
    assert.equal(make().disabled, true, JSON.stringify(bad));
  }
  type("  Nana ");
  assert.equal(make().disabled, false);
});

test("issue 103: Make link goes through the friend's flow with setViewer, the at-home words; Cancel with cancelViewer", async (t) => {
  const w = world(t);
  await w.open();
  const el = root.querySelector("#links");
  w.has("Someone at home");
  const field = el.querySelector("#lkHomeName");
  field.value = "Nana";
  field.ls.input.forEach((f) => f({}));
  w.ms += 600;
  el.querySelector("#lkHomeMake").click();
  w.has("Give Nana a new link?");
  w.not("The one they have stops working");
  w.homeTap("New link", "Nana");
  w.homeTap("Create", "Nana");
  await settle();
  assert.equal(w.calls.length, 1);
  assert.deepEqual([w.calls[0][0], w.calls[0][1], w.calls[0][3]], ["setViewer", "Nana", ""]);
  assert.match(w.calls[0][2], /^[0-9a-f]{64}$/);
  w.has("Nana has a new link.");
  w.has("At-home link");
  w.tap("Send to Nana");
  await settle();
  assert.match(w.shared[0].text, /^Here’s a link to follow our trip\. It shows the plan for each day, and nothing in it can be changed by accident\. Open it on your phone\.\nhttps:\/\/example\.test\/mat\/#k=[0-9a-f]{64}$/);
  assert.equal(w.shared[0].text.includes(w.calls[0][2]), false, "the hash is never the link");
  w.tap("Done");
  // Replaced, then cancelled.
  w.home = ["Nana"];
  await w.open();
  const nana = () => el.querySelectorAll(".lk-row").find((r) => r.dataset.home === "Nana");
  w.homeTap("New link", "Nana");
  w.homeTap("New link", "Nana");
  w.homeTap("Create", "Nana");
  await settle();
  assert.deepEqual([w.calls[1][0], w.calls[1][1], w.calls[1][3]], ["setViewer", "Nana", M("d")]);
  w.tap("Copy link");
  await settle();
  assert.match(w.copied[0], /^Here’s a new link to follow our trip\. The old one doesn’t work any more\.\nhttps:/);
  w.tap("Done");
  await w.open();
  w.homeTap("Revoke", "Nana");
  w.homeTap("Revoke link", "Nana");
  w.homeTap("Revoke", "Nana");
  await settle();
  assert.deepEqual(w.calls[2], ["cancelViewer", "Nana", M("d")]);
  assert.equal(nana(), undefined, "gone from the list");
  assert.equal(w.calls.some((c) => c[0] === "set" || c[0] === "cancel"), false, "a friend's call never used");
});

test("issue 103: four at-home links: no add row, the line that says why", async (t) => {
  const w = world(t);
  w.home = ["Gran", "Nana", "Pop", "Bea"];
  await w.open();
  const el = root.querySelector("#links");
  assert.equal(el.querySelector("#lkHomeName"), null);
  w.has("Four at-home links is the most. Revoke one to add another.");
  w.not("Someone else at home");
});

test("not the owner's phone, or the flag off: nothing of it in the page", async (t) => {
  const w = world(t);
  for (const patch of [{ links: false }, { links: "true" }, { personal: false }, { me: "Aron" }, { status: "nokey" }]) {
    const was = { ...w.state };
    Object.assign(w.state, patch);
    w.tell();
    assert.equal(root.querySelector("#links"), null, JSON.stringify(patch));
    w.sheet.open(null);
    assert.equal(w.sheet.isOpen(), false);
    Object.assign(w.state, was);
    w.tell();
    assert.ok(root.querySelector("#links"));
  }
});

test("R1: the undo bar takes back or puts right what it says of held lines, only while that is what it says", async (t) => {
  const w = world(t);
  const { mountUndoBar } = await import("../js/views/ubar.js");
  const subs = [];
  let told = [];
  const state = { notice: null, heldText: null, lastChange: null };
  mountUndoBar(root, { state, subscribe: (f) => subs.push(f), clearNotice: () => { state.notice = null; }, undo() {}, toldNow: () => told, readTold: (id) => { told = told.filter((x) => x.id !== id); tell({}); } });
  const tell = (patch) => { Object.assign(state, patch); subs.forEach((f) => f(state)); };
  const bar = root.querySelector("#ubar");
  const says = () => (bar.hidden ? null : root.querySelector("#ubarT").textContent);
  tell({ notice: "2 kept, not sent", heldText: "2 kept, not sent" });
  assert.deepEqual([says(), state.notice], ["2 kept, not sent", null]);
  tell({});
  assert.equal(says(), "2 kept, not sent", "still held: it stays");
  tell({ heldText: "1 kept, not sent" });
  assert.equal(says(), "1 kept, not sent");
  tell({ heldText: null });
  assert.equal(says(), null, "sent: gone");
  // Another sentence on the bar is never touched by it.
  tell({ notice: "1 kept, not sent", heldText: "1 kept, not sent" });
  tell({ notice: "Link copied." });
  tell({ heldText: null });
  assert.equal(says(), "Link copied.");
  // A payment that did not go through comes with Close and stays past 6
  // seconds; but a line already up, an Undo most of all, has its own first.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const change = { token: "t1", kind: "expense", action: "add", item: { title: "Ramen", amount: 60, currency: "CAD", paidBy: "Aron", split: ["Aron"] }, canUndo: true };
  tell({ lastChange: change });
  const added = says();
  const button = () => [root.querySelector("#ubarU").textContent, root.querySelector("#ubarU").hidden];
  t.mock.timers.tick(4000);
  told = [{ id: "p1", text: "Not saved: one." }, { id: "p2", text: "Not saved: two." }];
  tell({});
  assert.deepEqual([says(), ...button()], [added, "Undo", false], "the Undo keeps its place");
  t.mock.timers.tick(1999);
  assert.deepEqual([says(), ...button()], [added, "Undo", false], "for its normal time");
  t.mock.timers.tick(1);
  assert.deepEqual([says(), ...button()], ["Not saved: one.", "Close", false], "the message comes after it");
  // The Undo of the very payment that was taken back undoes nothing: the message comes at once.
  const kept = told;
  told = [];
  tell({ lastChange: { ...change, token: "t2" } });
  told = kept;
  tell({ lastChange: null });
  assert.deepEqual([says(), root.querySelector("#ubarU").textContent, root.querySelector("#ubarU").hidden], ["Not saved: one.", "Close", false]);
  t.mock.timers.tick(60 * 60000);
  assert.equal(says(), "Not saved: one.");
  // Anything else the bar says has its 6 seconds, then it is back.
  tell({ notice: "Link copied." });
  assert.deepEqual([says(), root.querySelector("#ubarU").textContent], ["Link copied.", "Undo"]);
  tell({});
  assert.equal(says(), "Link copied.");
  t.mock.timers.tick(6000);
  assert.equal(says(), "Not saved: one.");
  root.querySelector("#ubarU").ls.click[0]();
  assert.equal(says(), "Not saved: two.", "read: the next one");
  root.querySelector("#ubarU").ls.click[0]();
  assert.equal(says(), null);
  assert.ok(w);
});
