// Issue 92: the friends' links on the owner's phone (look A). The row in You
// and the sheet, both questions, the new link's ticket, Send and Copy, a lost
// answer, what is left on the phone (nothing), and the friend's phone.
// Every key is made up, by the page or by the fake backend.
// Pictures are taken only when MAT_LINKS_SHOTS names a folder.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { WITH_PLAN, ORIGIN, makeBackend, ownKey, open, advance, until, atRest, text, expectText, visible, NOON12, refusedAMinuteAgo } = require("./helpers.cjs");

const SHOTS = process.env.MAT_LINKS_SHOTS || "";
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.screenshot({ path: path.join(SHOTS, name + ".png") });
}

// A backend on which everyone has a link and Aron has opened his.
async function linked() {
  const backend = makeBackend(WITH_PLAN, { now: NOON12 });
  for (const n of ["Mika", "Aron", "Tess"]) ownKey(backend, n);
  await backend.fake({ key: ownKey(backend, "Aron"), action: "load", args: {} });
  backend.requests.length = 0;
  return backend;
}
const ready = (page) => until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready" && document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
// share: what the page's share sheet does: "ok", "closed" (dismissed) or null (the phone has none).
async function owner(page, { backend, share = "ok" } = {}) {
  const be = backend || (await linked());
  await page.addInitScript((how) => {
    globalThis.__shared = [];
    const fn = how === null ? undefined : (data) => {
      globalThis.__shared.push({ data, tapped: navigator.userActivation ? navigator.userActivation.isActive : null });
      return how === "closed" ? Promise.reject(new DOMException("closed", "AbortError")) : Promise.resolve();
    };
    Object.defineProperty(navigator, "share", { configurable: true, writable: true, value: fn });
    globalThis.__copied = [];
    const clip = navigator.clipboard;
    if (clip) {
      const was = clip.writeText.bind(clip);
      clip.writeText = (t) => {
        globalThis.__copied.push(t);
        return was(t);
      };
    }
  }, share);
  await open(page, { seed: WITH_PLAN, backend: be, own: "Mika", tab: "days" });
  await ready(page);
  return be;
}
async function openSheet(page) {
  await page.click("#youBtn");
  await atRest(page, "#you");
  await page.click("#setLinks");
  await atRest(page, "#you", { open: false });
  await atRest(page, "#links");
  await until(() => page.evaluate(() => document.getElementById("links").dataset.view === "list"), "the links are read");
}
const rowSel = (name) => '#links .lk-row[data-name="' + name + '"]';
// A question takes no answer in its first half second (a second tap of the one before): the clock moves on first.
const tap = async (page, name, words) => {
  await page.clock.fastForward(600);
  await page.locator(rowSel(name) + " .lk-acts button", { hasText: words }).first().click();
};
const rowText = (page, name) => text(page, rowSel(name));
const buttons = (page, name) => page.evaluate((s) => [...document.querySelectorAll(s + " button")].map((b) => b.textContent), rowSel(name));
const sent = (be, action) => be.requests.filter((r) => r.action === action);
const view = (page) => page.evaluate(() => document.getElementById("links").dataset.view);
const shows = (page, v) => until(async () => (await view(page)) === v, "the sheet shows " + v);
async function toMade(page, name) {
  await tap(page, name, "New link");
  await tap(page, name, "New link");
  await tap(page, name, "Make it");
  await shows(page, "made");
}
// Everywhere this phone could hold text, as one string, with the owner's own stored key blanked.
const everything = (page, ownersKey) => page.evaluate(async (mine) => {
  const out = [document.documentElement.outerHTML, location.href, JSON.stringify(history.state), document.title];
  for (const n of document.querySelectorAll("input,textarea")) out.push(n.value);
  for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) out.push(s.key(i) + "=" + s.getItem(s.key(i)));
  for (const d of await indexedDB.databases()) {
    await new Promise((done) => {
      const r = indexedDB.open(d.name);
      r.onerror = r.onblocked = done;
      r.onsuccess = () => {
        const db = r.result;
        const names = [...db.objectStoreNames];
        if (!names.length) { db.close(); return done(); }
        const tx = db.transaction(names, "readonly");
        for (const n of names) {
          tx.objectStore(n).getAll().onsuccess = (ev) => out.push(JSON.stringify(ev.target.result));
          tx.objectStore(n).getAllKeys().onsuccess = (ev) => out.push(JSON.stringify(ev.target.result));
        }
        tx.oncomplete = tx.onerror = tx.onabort = () => { db.close(); done(); };
      };
    });
  }
  for (const name of await caches.keys()) {
    const c = await caches.open(name);
    for (const req of await c.keys()) {
      out.push(req.url);
      const res = await c.match(req);
      if (res && /text|json|script/.test(res.headers.get("content-type") || "")) out.push(await res.text());
    }
  }
  out.push(JSON.stringify(globalThis.__matTest.store.state));
  return out.join("\n").split(mine).join("(the owner's)");
}, ownersKey);
const noKey = async (page, be, label) => assert.equal(/[0-9a-f]{64}/.test(await everything(page, ownKey(be, "Mika"))), false, label);

const cases = [];

for (const who of ["Aron", null]) {
  cases.push({
    name: (who ? "a friend's phone" : "the shared link, even as Mika") + ": no Links row, no Links sheet in the page",
    async run({ page }) {
      const be = await linked();
      await open(page, { seed: WITH_PLAN, backend: be, tab: "days", ...(who ? { own: who } : { key: "test-key", me: "Mika" }) });
      await ready(page);
      await page.click("#youBtn");
      await atRest(page, "#you");
      assert.equal(await visible(page, "#setLinks"), false);
      assert.equal(await page.evaluate(() => document.querySelectorAll("#links, #lkScrim, .lk").length), 0);
      assert.equal(sent(be, "links").length, 0);
    },
  });
}

cases.push({
  name: "LINKS_PHONE off in the editor: the owner's row and sheet are not there",
  async run({ page }) {
    const be = await linked();
    be.fake.props.LINKS_PHONE = "off";
    await owner(page, { backend: be });
    await page.click("#youBtn");
    await atRest(page, "#you");
    assert.equal(await visible(page, "#setLinks"), false);
    assert.equal(await page.evaluate(() => document.querySelectorAll("#links, #lkScrim").length), 0);
  },
});

cases.push({
  name: "the owner: the row in You, the list (read at every opening), focus, Escape, the scrim and the class that holds a reload back",
  async run({ page }) {
    const be = await owner(page);
    await page.click("#youBtn");
    await atRest(page, "#you");
    assert.equal(await text(page, "#setLinks"), "合鍵LinksA new link for someone, or cancel oneOpen");
    await page.keyboard.press("Escape");
    await atRest(page, "#you", { open: false });
    await openSheet(page);
    assert.equal(await page.evaluate(() => document.activeElement.id), "lkDone");
    assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("links-open")), true);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#links .lk-rows:not(.lk-home) .lk-row")].map((r) => r.dataset.name)), ["Mika", "Aron", "Tess"]);
    assert.deepEqual(await buttons(page, "Mika"), []);
    assert.deepEqual(await buttons(page, "Aron"), ["New link", "Cancel"]);
    assert.deepEqual(await buttons(page, "Tess"), ["New link", "Cancel"]);
    assert.match(await rowText(page, "Mika"), /MikaYours\. This phone is on it\.Changed from the script editor only\./);
    assert.match(await rowText(page, "Aron"), /Made Dec 12 · opened Dec 12/);
    assert.match(await rowText(page, "Tess"), /Made Dec 12 · not opened yet/);
    assert.equal(await visible(page, rowSel("Tess") + " .lk-mk.is-wait"), true);
    await shot(page, "list");
    await noKey(page, be, "the list holds no hash and no key");
    await page.keyboard.press("Escape");
    await atRest(page, "#links", { open: false });
    assert.equal(await page.evaluate(() => document.activeElement.id), "youBtn");
    assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("links-open")), false);
    const reads = sent(be, "links").length;
    await openSheet(page);
    assert.equal(sent(be, "links").length, reads + 1, "read again");
    await page.locator("#lkScrim").click({ position: { x: 20, y: 20 } });
    await atRest(page, "#links", { open: false });
  },
});

cases.push({
  name: "the links can't be read: it says why; Try again reads them",
  async run({ page }) {
    const be = await owner(page);
    be.failWith = "network";
    await page.click("#youBtn");
    await atRest(page, "#you");
    await page.click("#setLinks");
    await atRest(page, "#links");
    await shows(page, "failed");
    assert.match(await text(page, "#lkBody"), /^Couldn’t read the links\. Couldn’t reach the trip sheet\./);
    be.failWith = null;
    await page.locator("#lkBody button", { hasText: "Try again" }).click();
    await shows(page, "list");
  },
});

cases.push({
  name: "New link and Cancel each ask twice; Keep it and Not now go back with no request sent",
  async run({ page }) {
    const be = await owner(page);
    await openSheet(page);
    const before = be.requests.length;
    await tap(page, "Aron", "New link");
    assert.match(await rowText(page, "Aron"), /Give Aron a new link\? The one they have stops working at once\.Keep itNew link/);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Keep it", "focus stands on the answer that changes nothing");
    await shot(page, "ask1");
    await tap(page, "Aron", "Keep it");
    assert.deepEqual(await buttons(page, "Aron"), ["New link", "Cancel"]);
    await tap(page, "Aron", "New link");
    await tap(page, "Aron", "New link");
    assert.match(await rowText(page, "Aron"), /Aron’s phone will sign out until they open the new one\. Make it now\?Not nowMake it/);
    await tap(page, "Aron", "Not now");
    assert.deepEqual(await buttons(page, "Aron"), ["New link", "Cancel"]);
    await tap(page, "Aron", "Cancel");
    assert.match(await rowText(page, "Aron"), /Cancel Aron’s link\? Their phone signs out\.Keep itCancel link/);
    await tap(page, "Aron", "Keep it");
    await tap(page, "Aron", "Cancel");
    await tap(page, "Aron", "Cancel link");
    assert.match(await rowText(page, "Aron"), /Aron will have no way in until you make a new link\. Cancel it now\?Not nowCancel it/);
    await tap(page, "Aron", "Not now");
    assert.deepEqual(await buttons(page, "Aron"), ["New link", "Cancel"]);
    assert.deepEqual(be.requests.slice(before).filter((r) => /Link$/.test(r.action)), []);
  },
});

cases.push({
  name: "a double tap on Make it sends one setLink, with a hash and a mark only",
  async run({ page }) {
    const be = await owner(page);
    await openSheet(page);
    await tap(page, "Aron", "New link");
    await tap(page, "Aron", "New link");
    await page.clock.fastForward(600);
    await page.evaluate((s) => {
      const b = [...document.querySelectorAll(s + " button")].find((x) => x.textContent === "Make it");
      b.click();
      b.click();
    }, rowSel("Aron"));
    await shows(page, "made");
    const reqs = sent(be, "setLink");
    assert.equal(reqs.length, 1);
    assert.deepEqual(Object.keys(reqs[0].args).sort(), ["hash", "name", "was"]);
    assert.equal(reqs[0].key, ownKey(be, "Mika"));
    assert.equal(be.fake.tables.Log.filter((r) => r.kind === "link").length, 1);
  },
});

cases.push({
  name: "while a change is on its way nothing can be tapped and nothing closes it",
  async run({ page }) {
    const be = await owner(page);
    await openSheet(page);
    let go;
    const held = new Promise((r) => (go = r));
    const handle = be.handle;
    be.handle = async (b) => {
      const env = await handle(b);
      if (b.action === "setLink") await held;
      return env;
    };
    await tap(page, "Aron", "New link");
    await tap(page, "Aron", "New link");
    await tap(page, "Aron", "Make it");
    await expectText(page, rowSel("Aron") + " .lk-acts", "Changing…");
    assert.equal(await page.evaluate(() => [...document.querySelectorAll("#links button")].every((b) => b.disabled)), true);
    await page.keyboard.press("Escape");
    await page.locator("#lkScrim").click({ position: { x: 20, y: 20 } });
    assert.equal(await page.evaluate(() => document.getElementById("links").classList.contains("is-open")), true);
    go();
    await shows(page, "made");
  },
});

cases.push({
  name: "a lost answer: unsure, the others wait; Try again sends the same three values and shows that link",
  async run({ page }) {
    const be = await owner(page);
    await openSheet(page);
    let lose = true;
    const handle = be.handle;
    be.handle = async (b) => {
      const env = await handle(b);
      if (b.action === "setLink" && lose) throw new Error("network");
      return env;
    };
    await tap(page, "Aron", "New link");
    await tap(page, "Aron", "New link");
    await tap(page, "Aron", "Make it");
    await until(async () => /No answer\. Aron’s old link may already be off\./.test(await rowText(page, "Aron")), "unsure");
    assert.equal(await page.evaluate((s) => [...document.querySelectorAll(s + " button")].every((b) => b.disabled), rowSel("Tess")), true);
    await noKey(page, be, "the key it holds is nowhere on the phone");
    await page.keyboard.press("Escape");
    assert.match(await rowText(page, "Aron"), /No answer yet\. Close anyway\? Aron may have no working link until you make another\.StayClose/);
    await shot(page, "unsure-close");
    await tap(page, "Aron", "Stay");
    // A busy lock says nothing about the try before: the key stays.
    const busyOnce = be.handle;
    be.handle = async (b) => (b.action === "setLink" ? { ok: false, error: "busy", message: "Someone else is saving right now. Try again in a moment." } : busyOnce(b));
    await tap(page, "Aron", "Try again");
    await until(async () => {
      await page.clock.fastForward(400);
      return (await text(page, "#lkSay")) === "Someone else is saving right now. Try again in a moment.";
    }, "busy is said");
    assert.match(await rowText(page, "Aron"), /No answer\. Aron’s old link may already be off\./);
    be.handle = busyOnce;
    lose = false;
    await tap(page, "Aron", "Try again");
    await shows(page, "made");
    const [a, b] = sent(be, "setLink");
    assert.deepEqual(a.args, b.args);
    assert.equal(sent(be, "setLink").length, 2);
    assert.equal(be.fake.tables.Log.filter((r) => r.kind === "link").length, 1, "changed once");
    await page.click("#lkCopy");
    await expectText(page, "#lkSay", "Copied. It stays on the clipboard until you copy something else.");
    const link = await page.evaluate(() => __copied[0].split("\n")[1]);
    assert.equal((await be.fake({ key: link.split("#k=")[1], action: "load", args: {} })).data.me, "Aron");
  },
});

cases.push({
  name: "a lost answer, Leave it: the key is dropped and the list says how things stand",
  async run({ page }) {
    const be = await owner(page);
    await openSheet(page);
    const handle = be.handle;
    be.handle = async (b) => {
      if (b.action === "setLink") throw new Error("network");
      return handle(b);
    };
    await tap(page, "Aron", "New link");
    await tap(page, "Aron", "New link");
    await tap(page, "Aron", "Make it");
    await until(async () => /No answer/.test(await rowText(page, "Aron")), "unsure");
    be.handle = handle;
    await tap(page, "Aron", "Leave it");
    await shows(page, "list");
    assert.match(await rowText(page, "Aron"), /opened Dec 12/);
    // The next one for someone else is that person's, not the one left.
    await toMade(page, "Tess");
    assert.equal(sent(be, "setLink").at(-1).args.name, "Tess");
    assert.equal((await be.fake({ key: ownKey(be, "Aron"), action: "rev" })).ok, true, "Aron's link was never touched");
  },
});

cases.push({
  name: "changed somewhere else meanwhile: the sheet says so and reads the links again",
  async run({ page }) {
    const be = await owner(page);
    await openSheet(page);
    be.fake.world.newLinkForPerson2();
    await tap(page, "Aron", "New link");
    await tap(page, "Aron", "New link");
    await tap(page, "Aron", "Make it");
    await expectText(page, "#lkSay", "That link was changed somewhere else just now. Look again.");
    await shows(page, "list");
    assert.equal(sent(be, "links").length, 2);
    // Any other refusal: said as it is, the row as before.
    be.fake.props.LINK_CHANGES = JSON.stringify(Array(12).fill(new Date(be.now).toISOString()));
    await tap(page, "Aron", "New link");
    await tap(page, "Aron", "New link");
    await tap(page, "Aron", "Make it");
    await expectText(page, "#lkSay", "That’s enough link changes for one day. Use the script editor for more.");
    assert.deepEqual(await buttons(page, "Aron"), ["New link", "Cancel"]);
  },
});

cases.push({
  name: "the new link: the ticket shows four characters; the key is nowhere else on the phone, before or after Send and Copy; the link opens as that friend on another phone",
  async run(ctx) {
    const { page } = ctx;
    const be = await owner(page);
    const length = await page.evaluate(() => history.length);
    const keysBefore = await page.evaluate(() => Object.keys(localStorage).sort());
    await openSheet(page);
    await toMade(page, "Aron");
    assert.match(await text(page, ".lk-lead"), /^Aron has a new link\. The old one stopped working at 13:20\.$/);
    assert.match(await text(page, ".lk-tk"), /乗車証Own linkJapan 2037AronMade Dec 12 · 13:20再発行The link ends…[0-9a-f]{4}$/);
    await shot(page, "made");
    await noKey(page, be, "made: nowhere");
    assert.equal(await page.evaluate(() => history.length), length);
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).sort()), keysBefore);
    assert.deepEqual(await page.evaluate(() => [__shared.length, __copied.length]), [0, 0], "nothing left the phone by itself");
    await page.click("#lkSend");
    await expectText(page, "#lkSay", "Sent on from this phone.");
    const shared = await page.evaluate(() => __shared);
    assert.equal(shared.length, 1);
    assert.deepEqual(Object.keys(shared[0].data), ["text"], "as text, never as a url");
    assert.notEqual(shared[0].tapped, false, "inside the tap");
    await page.click("#lkCopy");
    await expectText(page, "#lkSay", "Copied. It stays on the clipboard until you copy something else.");
    const copied = await page.evaluate(() => __copied);
    assert.deepEqual(copied, [shared[0].data.text]);
    const m = /^Here’s your new link for MAT\. The old one doesn’t work any more\. Open it in Safari on your phone\.\n(http:\/\/localhost:\d+\/)#k=([0-9a-f]{64})$/.exec(copied[0]);
    assert.ok(m, "the words, then the link");
    assert.equal(m[1], ORIGIN + "/");
    assert.equal((await text(page, ".lk-end .lk-dot")).slice(-4), m[2].slice(-4));
    await page.evaluate(() => (globalThis.__copied = globalThis.__shared = null));
    await noKey(page, be, "after Send and Copy: nowhere");
    // The look itself finds a key where there is one (storage, IndexedDB, the offline copy's caches).
    const planted = "ab".repeat(32);
    for (const [label, put, take] of [
      ["localStorage", (k) => localStorage.setItem("plant", k), () => localStorage.removeItem("plant")],
      ["IndexedDB", (k) => new Promise((done) => { const r = indexedDB.open("plant"); r.onupgradeneeded = () => r.result.createObjectStore("s").put(k, "k"); r.onsuccess = () => { r.result.close(); done(); }; }), () => new Promise((done) => { indexedDB.deleteDatabase("plant").onsuccess = done; })],
      ["a cache", async (k) => (await caches.open("plant")).put("/plant", new Response(k, { headers: { "content-type": "text/plain" } })), () => caches.delete("plant")],
    ]) {
      await page.evaluate(put, planted);
      assert.equal((await everything(page, ownKey(be, "Mika"))).includes(planted), true, label + " is looked in");
      await page.evaluate(take);
    }
    // No request carried it.
    assert.equal(JSON.stringify(be.requests).includes(m[2]), false);
    assert.equal(JSON.stringify(be.fake.tables).includes(m[2]), false);
    const other = await ctx.newPhone();
    await open(other, { seed: WITH_PLAN, backend: be, key: null, me: null, hash: "#k=" + m[2], tab: "days" });
    await until(() => other.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.me === "Aron"), "it opens as Aron");
    // Handed over: Done closes at once; opening again has no way back to that link.
    await page.click("#lkDone");
    await atRest(page, "#links", { open: false });
    assert.equal(await page.evaluate(() => document.querySelectorAll(".lk-tk").length), 0);
    await openSheet(page);
    assert.equal(await page.evaluate(() => document.querySelectorAll(".lk-tk, #lkSend, #lkCopy").length), 0);
    assert.match(await rowText(page, "Aron"), /Made Dec 12 · opened Dec 12/);
    await noKey(page, be, "closed: nowhere");
  },
});

cases.push({
  name: "a phone with no share sheet: Copy only; a share sheet closed without sending counts as not handed over",
  async run(ctx) {
    await owner(ctx.page, { share: null });
    await openSheet(ctx.page);
    await toMade(ctx.page, "Aron");
    assert.equal(await ctx.page.evaluate(() => !!document.getElementById("lkSend")), false);
    assert.equal(await visible(ctx.page, "#lkCopy"), true);
    const other = await ctx.newPhone();
    await owner(other, { share: "closed" });
    await openSheet(other);
    await toMade(other, "Aron");
    await other.click("#lkSend");
    await until(() => other.evaluate(() => __shared.length === 1), "asked to share");
    await other.click("#lkDone");
    await until(() => visible(other, "#lkClose"), "it asks before closing");
    assert.equal(await visible(other, "#lkSay"), false);
  },
});

cases.push({
  name: "the clipboard refused: said so, and no field of the page ever holds the link",
  async run({ page }) {
    await owner(page);
    await openSheet(page);
    await toMade(page, "Aron");
    await page.evaluate(() => {
      globalThis.__fields = 0;
      navigator.clipboard.writeText = () => Promise.reject(new Error("no"));
      const was = document.createElement.bind(document);
      document.createElement = (t, ...a) => {
        if (/^(textarea|input)$/i.test(t)) globalThis.__fields++;
        return was(t, ...a);
      };
    });
    await page.click("#lkCopy");
    await expectText(page, "#lkSay", "Couldn’t copy that.");
    assert.equal(await page.evaluate(() => globalThis.__fields), 0);
  },
});

cases.push({
  name: "not handed over: Done, Escape and the scrim ask once; Stay keeps it, Close drops it",
  async run({ page }) {
    const be = await owner(page);
    await openSheet(page);
    await toMade(page, "Aron");
    const tail = await text(page, ".lk-end .lk-dot");
    for (const go of [() => page.click("#lkDone"), () => page.keyboard.press("Escape"), () => page.locator("#lkScrim").click({ position: { x: 20, y: 20 } })]) {
      await go();
      await until(() => visible(page, "#lkClose"), "it asks");
      assert.equal(await text(page, "#lkClose .lk-q"), "Not handed over yet. Close anyway? Aron has no working link until you make another.");
      await page.locator("#lkClose button", { hasText: "Stay" }).click();
      assert.equal(await visible(page, "#lkCopy"), true);
      assert.equal(await text(page, ".lk-end .lk-dot"), tail);
    }
    await page.click("#lkDone");
    await shot(page, "close");
    await page.locator("#lkClose button", { hasText: "Close" }).click();
    await atRest(page, "#links", { open: false });
    assert.equal(await page.evaluate(() => document.querySelectorAll(".lk-tk").length), 0);
    await noKey(page, be, "closed: nowhere");
    await openSheet(page);
    assert.match(await rowText(page, "Aron"), /not opened yet/);
  },
});

cases.push({
  name: "the key goes by itself: ten minutes after it was made, when the page goes, and when the owner's link is refused",
  async run(ctx) {
    const { page } = ctx;
    const be = await owner(page);
    await openSheet(page);
    await toMade(page, "Aron");
    // Off to Messages and back: it is still there.
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await advance(page, be, 9 * 60000);
    assert.equal(await view(page), "made");
    await advance(page, be, 61000);
    await shows(page, "list");
    assert.equal(await page.evaluate(() => document.querySelectorAll(".lk-tk, #lkSend, #lkCopy").length), 0);
    await toMade(page, "Aron");
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await atRest(page, "#links", { open: false });
    assert.equal(await page.evaluate(() => document.querySelectorAll(".lk-tk, #lkSend, #lkCopy").length), 0);
    await openSheet(page);
    await toMade(page, "Tess");
    be.fake.world.cancelLinkForPerson1();
    await refusedAMinuteAgo(page);
    await page.evaluate(() => globalThis.__matTest.store.checkRev());
    await until(() => visible(page, "#gate"), "the no-key screen");
    assert.equal(await page.evaluate(() => document.querySelectorAll("#links, #lkScrim, .lk-tk").length), 0);
    assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("links-open")), false);
    assert.equal(/[0-9a-f]{64}/.test(await everything(page, "none")), false);
  },
});

cases.push({
  name: "Cancel: the row says No link and is stamped void; the friend's phone shows the refused screen and keeps its unsent line",
  async run(ctx) {
    const { page } = ctx;
    const be = await owner(page);
    const friend = await ctx.newPhone();
    await open(friend, { seed: WITH_PLAN, backend: be, own: "Aron", tab: "days" });
    await ready(friend);
    await friend.evaluate(() => {
      const api = globalThis.MAT_FAKE_API;
      globalThis.MAT_FAKE_API = async () => { throw new Error("No signal"); };
      globalThis.__back = () => (globalThis.MAT_FAKE_API = api);
      const s = globalThis.__matTest.store;
      s.addExpense({ day: "2037-12-12", title: "Kept taxi", amount: 3000, currency: "JPY", paidBy: "Aron", split: ["Mika", "Aron", "Tess"], splitMode: "equal", splitVals: [], note: "", kind: "" });
      return s.idle();
    });
    await openSheet(page);
    await tap(page, "Aron", "Cancel");
    await tap(page, "Aron", "Cancel link");
    await tap(page, "Aron", "Cancel it");
    await until(async () => /No link/.test(await rowText(page, "Aron")), "No link");
    assert.equal(await text(page, rowSel("Aron") + " .lk-mk.is-void"), "無効");
    assert.deepEqual(await buttons(page, "Aron"), ["New link"]);
    await shot(page, "cancelled");
    await refusedAMinuteAgo(friend);
    await friend.evaluate(() => {
      globalThis.__back();
      return globalThis.__matTest.store.checkRev();
    });
    await until(() => visible(friend, "#gate"), "the refused screen");
    assert.equal(await text(friend, "#gate p"), "That trip link didn’t work. Ask for the current one. The trip was taken off this phone. Your unsent line is kept: it goes out once you open your new link.");
    assert.deepEqual(await friend.evaluate(() => JSON.parse(localStorage.getItem("mat.queue")).map((q) => q.expense.title)), ["Kept taxi"]);
    assert.equal(be.fake.tables.Expenses.some((e) => e.title === "Kept taxi"), false);
    // A first link for someone with none says nothing of an old one.
    await tap(page, "Aron", "New link");
    assert.equal(/The one they have/.test(await rowText(page, "Aron")), false);
    await page.keyboard.press("Escape");
    await atRest(page, "#links", { open: false });
    await openSheet(page);
    assert.equal(await visible(page, rowSel("Aron") + " .lk-mk"), false, "opened again: no stamp for no link");
    await page.click("#lkDone");
    await atRest(page, "#links", { open: false });
    // History says who and what, with no undo.
    await page.click("#youBtn");
    await atRest(page, "#you");
    await page.click("#setHist");
    await atRest(page, "#hist");
    await until(() => page.evaluate(() => document.getElementById("hist").textContent.includes("Mika cancelled Aron’s link")), "the History line");
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#hist .tp-row")].filter((r) => r.textContent.includes("cancelled Aron’s link")).map((r) => r.querySelectorAll("button").length)), [0], "no Undo on it");
  },
});

cases.push({
  name: "the owner's phone opened from a friend's link stays the owner's and says so",
  async run({ page }) {
    const be = await owner(page);
    await page.goto("about:blank");
    await page.goto(ORIGIN + "/#k=" + ownKey(be, "Aron"));
    await ready(page);
    await expectText(page, "#ubarT", "That is Aron’s link. This phone stays on yours. To change it: You → Forget this phone.");
    assert.equal(await page.evaluate(() => localStorage.getItem("mat.key")), ownKey(be, "Mika"));
    assert.equal(await page.evaluate(() => globalThis.__matTest.store.state.me), "Mika");
    assert.equal(await page.evaluate(() => location.hash), "", "the address was cleaned");
  },
});

// 320 px wide and every letter twice the size: nothing runs out of its row or
// off the sheet, every button at least 44 px high.
for (const [w, big] of [[320, false], [320, true], [390, false], [390, true]]) {
  cases.push({
    name: w + " px wide" + (big ? ", text at 200%" : "") + ": no row clips, buttons are 44 px high or more",
    viewport: { width: w, height: 700 },
    async run({ page }) {
      await owner(page);
      await openSheet(page);
      const look = async (label) => {
        if (big) {
          await page.evaluate(() => {
            const all = [...document.querySelectorAll("#links, #links *")].filter((n) => !n.dataset.big);
            const sizes = all.map((n) => parseFloat(getComputedStyle(n).fontSize));
            all.forEach((n, i) => {
              // What is only drawn (the round stamps, the watermark) keeps its size; words double.
              if (n.closest(".lk-st, .lk-re")) return;
              n.dataset.big = "1";
              n.style.fontSize = sizes[i] * 2 + "px";
            });
          });
        }
        const bad = await page.evaluate(() => {
          const out = [];
          const sheet = document.getElementById("links");
          const box = sheet.getBoundingClientRect();
          if (sheet.scrollWidth > sheet.clientWidth + 1) out.push("the sheet scrolls sideways: " + sheet.scrollWidth + " > " + sheet.clientWidth);
          for (const n of sheet.querySelectorAll(".sheet-top > *, .lk-sec > *, .lk-who, .lk-w, .lk-w > *, .lk-acts > *, .lk-lead, .lk-k > *, .lk-tk > h2, .lk-d, .lk-end > *, .lk-go > *, .lk-foot, .lk-close > *")) {
            const r = n.getBoundingClientRect();
            if (!r.width) continue;
            if (r.left < box.left - 1 || r.right > box.right + 1) out.push("outside: " + n.className + " " + n.textContent.slice(0, 30));
            if (n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).display !== "inline") out.push("clipped: " + n.className + " " + n.textContent.slice(0, 30));
          }
          for (const b of sheet.querySelectorAll("button")) {
            const r = b.getBoundingClientRect();
            if (r.height < 43.5) out.push("small button: " + b.textContent + " " + r.height);
          }
          return out;
        });
        assert.deepEqual(bad, [], label);
        await shot(page, label + "-" + w + (big ? "-big" : ""));
      };
      await look("list");
      await tap(page, "Aron", "New link");
      await look("ask1");
      await tap(page, "Aron", "New link");
      await look("ask2");
      await tap(page, "Aron", "Make it");
      await shows(page, "made");
      await look("made");
      await page.click("#lkDone");
      await until(() => visible(page, "#lkClose"), "it asks");
      await look("close");
      await page.locator("#lkClose button", { hasText: "Close" }).click();
      await atRest(page, "#links", { open: false });
      await openSheet(page);
      await tap(page, "Aron", "Cancel");
      await tap(page, "Aron", "Cancel link");
      await tap(page, "Aron", "Cancel it");
      await until(async () => /No link/.test(await rowText(page, "Aron")), "No link");
      await look("cancelled");
    },
  });
}

cases.push({
  name: "on a computer: the sheet stands in the Days pane and its scrim covers the rail, so a tab can't close a link not handed over",
  viewport: { width: 1280, height: 800 },
  mobile: false,
  async run({ page }) {
    await owner(page);
    await openSheet(page);
    await toMade(page, "Aron");
    const over = await page.evaluate(() => {
      const r = document.getElementById("ticketsBtn").getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && hit.id === "lkScrim";
    });
    assert.equal(over, true);
    await shot(page, "computer");
    await page.locator("#lkScrim").click({ position: { x: 1000, y: 400 } });
    await until(() => visible(page, "#lkClose"), "it asks, and the link is still there");
  },
});

module.exports = cases;
