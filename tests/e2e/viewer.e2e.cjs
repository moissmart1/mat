// Issue 103: the look-only link (the at-home link). A viewer's phone shows
// Days and nothing else (look A: the line at the foot), sends only load and
// rev, never holds a private word; the owner gives and cancels one from Links;
// the owner's own phone and a friend's are as before. Every key is made up,
// by the page or by the fake backend; the at-home person is "Nana".
// Pictures are taken only when MAT_VIEWER_SHOTS names a folder.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { WITH_PLAN, ORIGIN, NOON12, makeBackend, ownKey, viewerKey, open, advance, until, atRest, text, expectText, visible } = require("./helpers.cjs");

const SHOTS = process.env.MAT_VIEWER_SHOTS || "";
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.screenshot({ path: path.join(SHOTS, name + ".png") });
}

// The plan with a private word in every private cell a phone could be sent (made-up words, PRIV-...).
const P = (s) => "PRIV-" + s;
const MARKED = JSON.parse(JSON.stringify(WITH_PLAN));
MARKED.people = { Mika: { etransfer: P("person-etransfer") + "@example.test" }, Aron: { email: P("person-email") + "@example.test" } };
MARKED.stops = MARKED.stops.map((s) => ({ ...s, gettingThere: P("stop-getting"), note: P("stop-note"), link: "https://example.test/" + P("stop-link"), tkRef: P("stop-tk_ref"), tkName: P("stop-tk_name"), tkSeat: P("stop-tk_seat"), tkHow: P("stop-tk_how"), tkManage: P("stop-tk_manage"), nameJp: P("stop-name_jp"), addressJp: P("stop-address_jp") }));
MARKED.stops.push({ id: "planstop1299", date: "2037-12-12", time: "16:00", title: P("removed-stop"), deleted: true });
MARKED.stays = MARKED.stays.map((s) => ({ ...s, nameJp: P("stay-name_jp"), addressJp: P("stay-address_jp"), addressEn: P("stay-address_en"), phone: P("stay-phone"), link: "https://example.test/" + P("stay-link"), note: P("stay-note"), tkRef: P("stay-tk_ref"), entry: P("stay-entry") }));
MARKED.expenses = MARKED.expenses.map((e) => ({ ...e, title: P("expense-title"), note: P("expense-note") }));

const ready = (page) => until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready" && document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
// A viewer's phone; tips and the stamp pop-up are left on, so they would come up if anything let them.
async function viewer(page, { backend, nowMs = NOON12, storage = {} } = {}) {
  const be = backend || makeBackend(MARKED, { now: nowMs });
  await open(page, { seed: MARKED, backend: be, viewer: "Nana", nowMs, tab: "money", pop: true, tips: true, storage: { "mat.readyOnce": null, ...storage } });
  await ready(page);
  return be;
}
// Everything this page holds, as one string: the page, its storage, its saved plan.
const everything = (page) => page.evaluate(async () => {
  const out = [document.documentElement.outerHTML, location.href];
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
        for (const n of names) tx.objectStore(n).getAll().onsuccess = (ev) => out.push(JSON.stringify(ev.target.result));
        tx.oncomplete = tx.onerror = tx.onabort = () => { db.close(); done(); };
      };
    });
  }
  out.push(JSON.stringify(globalThis.__matTest.store.state));
  return out.join("\n");
});
const NEVER = ["#ring", "#youBtn", '#nav [data-tab="money"]', '#nav [data-tab="before"]', '#nav [data-tab="tickets"]', ".r-who", ".r-hereoff", ".r-lost", ".tk-add", ".r-edit", ".r-msg", ".r-map.alt", ".dst", ".r-tk", ".r-tk0", ".r-bk", ".tk-stampline", ".door-slip", "#brdKey", "#stampBtn", ".here-slip", ".tip", "#spop.is-open", ".arv", ".pn"];
async function nothingOf(page, label) {
  for (const sel of NEVER) assert.equal(await visible(page, sel), false, label + ": " + sel + " shows");
}
const fromKey = (be, key) => be.requests.filter((r) => r.key === key).map((r) => r.action);
const LOOK_ONLY = "That is a look-only link. This phone stays on its own link.";

const cases = [];

cases.push({
  name: "a viewer's phone opens on Days: 11 tickets, the clocks, the look-only line; nothing else, nowhere a private word",
  async run({ page }) {
    const be = await viewer(page);
    assert.equal(await page.evaluate(() => document.getElementById("vDays").classList.contains("is-active")), true, "Days, though Money was kept");
    assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("is-viewer")), true);
    assert.equal(await visible(page, '[data-kind="clocks"]'), true, "the clocks");
    assert.equal(await visible(page, "#nav"), false, "no bar");
    assert.equal(await visible(page, "#vwLine"), true);
    assert.equal(await text(page, "#vwLine .vw-mk"), "入場券");
    assert.equal(await text(page, "#vwLine .vw-w"), "Look-only link");
    await expectText(page, "#vwFresh", /^Up to date \d\d:\d\d$/);
    await page.clock.runFor(3000);
    await nothingOf(page, "on open");
    const all = await everything(page);
    for (const hit of all.match(/PRIV-[a-z_-]+/g) || []) assert.fail("a private word on the phone: " + hit);
    for (const name of ["Mika", "Aron", "Tess"]) assert.equal(all.includes(name), false, name + " is on the phone");
    assert.equal(all.includes("Niseko lodge 288"), false);
    assert.deepEqual([...new Set(fromKey(be, viewerKey(be, "Nana")))].sort(), ["load"]);
    await shot(page, "viewer-390");
  },
});

cases.push({
  name: "tapping: a stop opens with 地図 Map ↗ to a map search; the stay row is print; the day counter opens All days and Find",
  async run({ page }) {
    await viewer(page);
    const isOpen = (id) => page.evaluate((i) => document.querySelector('#rail .r[data-id="' + i + '"]').classList.contains("is-open"), id);
    // The next stop stands open by itself; a tap on another opens that one, a tap on the next brings it back.
    await page.click('#rail .r[data-id="planstop1201"] .r-b');
    await until(() => isOpen("planstop1201"), "a stop opens on a tap");
    assert.match(await page.getAttribute('#rail .r[data-id="planstop1201"] .r-map', "href"), /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Meiji%20Jingu$/);
    await page.click('#rail .r[data-id="planstop1203"] .r-b');
    await until(() => isOpen("planstop1203"), "the stop opens");
    await until(() => visible(page, '#rail .r[data-id="planstop1203"] .r-map'), "its map key");
    assert.equal(await text(page, '#rail .r[data-id="planstop1203"] .r-map'), "地図 Map ↗");
    assert.match(await page.getAttribute('#rail .r[data-id="planstop1203"] .r-map', "href"), /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Shibuya%20Sky$/);
    assert.match(await text(page, '#rail .r[data-id="planstop1203"]'), /Booked for 14:00/);
    await nothingOf(page, "a stop open");
    const stay = await page.evaluate(() => [...document.querySelectorAll("#rail .tk-stay")].map((n) => [n.tagName, n.dataset.stay || "", n.tabIndex]));
    assert.ok(stay.length > 0);
    for (const s of stay) assert.deepEqual(s, ["DIV", "", -1]);
    await page.locator("#rail .tk-stay").first().click({ force: true });
    await page.clock.runFor(800);
    assert.equal(await page.evaluate(() => document.querySelectorAll(".sheet.is-open").length), 0, "nothing opened");
    await page.click("#dayCount");
    await atRest(page, "#allDays");
    await page.fill("#allDaysFind", "Meiji");
    await until(() => page.evaluate(() => document.querySelectorAll("#allDaysHits .ad-hit").length === 1), "one hit");
    await page.click("#allDaysHits .ad-hit");
    await atRest(page, "#allDays", { open: false });
    await expectText(page, "#dayCount", /^Day 3 of 11/);
    assert.equal(await page.evaluate(() => [...document.querySelectorAll(".sheet.is-open input, .sheet.is-open textarea")].length), 0, "no sheet with a field");
  },
});

const setHidden = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);

cases.push({
  name: "ten minutes, hidden and shown again, and the arrival day: only load and rev go out, and no moment plays",
  async run(ctx) {
    const { page } = ctx;
    const be = await viewer(page);
    for (let i = 0; i < 10; i++) await advance(page, be, 60000);
    await setHidden(page, true);
    await advance(page, be, 120000);
    await setHidden(page, false);
    await advance(page, be, 60000);
    assert.deepEqual([...new Set(fromKey(be, viewerKey(be, "Nana")))].sort(), ["load", "rev"]);
    assert.equal(be.requests.every((r) => r.key === viewerKey(be, "Nana")), true, "nothing under another key");
    await nothingOf(page, "after ten minutes");
    // The first day in Japan, nothing marked as played: no arrival board, no punch, no stamp.
    const other = await viewerOn(await ctx.newPhone(), Date.parse("2037-12-10T15:00:00+09:00"));
    await other.page.clock.runFor(5000);
    await nothingOf(other.page, "the arrival day");
    assert.deepEqual([...new Set(fromKey(other.be, viewerKey(other.be, "Nana")))].sort().filter((a) => a !== "rev"), ["load"]);
  },
});
async function viewerOn(p, nowMs) {
  const be = makeBackend(MARKED, { now: nowMs });
  await open(p, { seed: MARKED, backend: be, viewer: "Nana", nowMs, tab: "days", pop: true, tips: true, storage: { "mat.arrived": "", "mat.punch": "", "mat.readyOnce": null } });
  await until(() => p.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready" && document.querySelectorAll("#rail .tk").length > 0), "the tickets draw");
  return { page: p, be };
}

// The owner's phone with Links, its share and copy caught.
async function owner(page, backend) {
  await page.addInitScript(() => {
    globalThis.__copied = [];
    Object.defineProperty(navigator, "share", { configurable: true, writable: true, value: undefined });
    const clip = navigator.clipboard;
    if (clip) {
      const was = clip.writeText.bind(clip);
      clip.writeText = (t) => {
        globalThis.__copied.push(t);
        return was(t);
      };
    }
  });
  for (const n of ["Mika", "Aron", "Tess"]) ownKey(backend, n);
  await open(page, { seed: MARKED, backend, own: "Mika", tab: "days" });
  await ready(page);
}
async function openLinks(page) {
  await page.click("#youBtn");
  await atRest(page, "#you");
  await page.click("#setLinks");
  await atRest(page, "#you", { open: false });
  await atRest(page, "#links");
  await until(() => page.evaluate(() => document.getElementById("links").dataset.view === "list"), "the links are read");
}
const homeTap = async (page, name, words) => {
  await page.clock.fastForward(600);
  await page.locator('#links .lk-row[data-home="' + name + '"] .lk-acts button', { hasText: words }).first().click();
};

cases.push({
  name: "the owner gives Nana a look-only link, her phone opens on it, the owner cancels it and her phone is taken off",
  async run(ctx) {
    const { page } = ctx;
    const be = makeBackend(MARKED, { now: NOON12 });
    await owner(page, be);
    await openLinks(page);
    assert.match(await text(page, "#links"), /At home · sees Days only/);
    await page.evaluate(() => document.getElementById("lkHomeName").scrollIntoView({ block: "center" }));
    await shot(page, "at-home-section");
    assert.equal(await page.isDisabled("#lkHomeMake"), true);
    await page.fill("#lkHomeName", "Nana");
    assert.equal(await page.isDisabled("#lkHomeMake"), false);
    await page.clock.fastForward(600);
    await page.click("#lkHomeMake");
    await homeTap(page, "Nana", "New link");
    await homeTap(page, "Nana", "Make it");
    await until(() => page.evaluate(() => document.getElementById("links").dataset.view === "made"), "the new link");
    assert.match(await text(page, "#links"), /Nana has a new link\./);
    await page.click("#lkCopy");
    const copied = await until(() => page.evaluate(() => globalThis.__copied[0]), "copied");
    assert.match(copied, /^Here’s a link to follow our trip\. It shows the plan for each day, and nothing in it can be changed by accident\. Open it on your phone\.\nhttp/);
    const m = /#k=([0-9a-f]{64})$/.exec(copied);
    assert.ok(m, "the link");
    assert.equal(JSON.stringify(be.requests).includes(m[1]), false, "only the hash went out");
    const nana = await ctx.newPhone();
    await open(nana, { seed: MARKED, backend: be, key: null, me: null, hash: "#k=" + m[1], tab: "days" });
    await ready(nana);
    assert.equal(await nana.evaluate(() => globalThis.__matTest.store.state.viewer), true);
    assert.equal(await visible(nana, "#vwLine"), true);
    // Listed, then cancelled.
    await page.click("#lkDone");
    await atRest(page, "#links", { open: false });
    await openLinks(page);
    assert.match(await text(page, '#links .lk-row[data-home="Nana"]'), /NanaMade Dec 12 · Days only, no money, no tickets/);
    await homeTap(page, "Nana", "Cancel");
    await homeTap(page, "Nana", "Cancel link");
    await homeTap(page, "Nana", "Cancel it");
    await until(() => page.evaluate(() => !document.querySelector('#links .lk-row[data-home="Nana"]')), "Nana's row goes");
    await nana.evaluate(() => globalThis.__matTest.store.checkRev());
    await until(() => visible(nana, "#gate"), "the refused screen");
    assert.match(await text(nana, "#gate p"), /^That trip link didn’t work\. Ask for the current one\. The trip was taken off this phone\./);
    assert.equal(await nana.evaluate(() => localStorage.getItem("mat.cache")), null, "no trip kept");
  },
});

cases.push({
  name: "the owner's own phone opened with a look-only link stays the owner's and says so",
  async run({ page }) {
    const be = makeBackend(MARKED, { now: NOON12 });
    await owner(page, be);
    const nanaKey = viewerKey(be, "Nana");
    await page.goto("about:blank");
    await page.goto(ORIGIN + "/#k=" + nanaKey);
    await ready(page);
    await expectText(page, "#ubarT", LOOK_ONLY);
    assert.equal(await page.evaluate(() => localStorage.getItem("mat.key")), ownKey(be, "Mika"));
    assert.equal(await page.evaluate(() => globalThis.__matTest.store.state.viewer), false);
    for (const sel of ["#ring", "#youBtn", '#nav [data-tab="money"]', '#nav [data-tab="days"]']) assert.equal(await visible(page, sel), true, sel);
    assert.equal(await visible(page, "#vwLine"), false);
  },
});

// Version 85: ride lines (Stops.ride, v84) name seats and people; a viewer's load never carries one.
const RIDES = JSON.parse(JSON.stringify(MARKED));
RIDES.stops.push({ id: "planride0001", date: "2037-12-12", time: "15:00", title: "Train to Nagoya", ride: "board=ひかり 123 博多; en=Hikari 123 for Hakata; kind=shinkansen; from=品川 Shinagawa; to=名古屋 Nagoya; arr=16:10; track=24; car=7; seats=11A Mika, 11B Aron, 11C Tess; gate=suica; off=" + P("stop-ride") });
RIDES.stops.push({ id: "planride0003", date: "2037-12-13", time: "10:00", title: "Train to Osaka", ride: "board=こだま 700 新大阪; kind=shinkansen; from=京都 Kyoto; to=新大阪 Shin-Osaka; arr=10:30; track=5; seats=12D, 12E; gate=suica" });

cases.push({
  name: "ride stops on the plan: the viewer's Days draw them as plain stops; no ride card, no seat, no ride line anywhere on the phone",
  async run({ page }) {
    const be = await viewer(page, { backend: makeBackend(RIDES, { now: NOON12 }) });
    const row = '#rail .pg[data-date="2037-12-12"] .r[data-id="planride0001"]';
    await page.locator(row).waitFor({ state: "attached" });
    assert.match(await text(page, row), /Train to Nagoya/);
    assert.equal(await page.locator('#rail .r[data-id="planride0003"]').count(), 1, "the Dec 13 ride is on its day");
    await page.click(row + " .r-b");
    await until(() => page.evaluate((r) => document.querySelector(r).classList.contains("is-open"), row), "the ride stop opens");
    await page.clock.runFor(800);
    await nothingOf(page, "a ride stop open");
    assert.equal(await page.locator(".rd, [data-ride-open], [data-ride-email], .pc-tk.is-ride").count(), 0, "no ride card");
    assert.deepEqual(await page.evaluate(() => globalThis.__matTest.store.state.stops.filter((s) => s.ride !== "").map((s) => s.id)), [], "every stop's ride is blank");
    const all = await everything(page);
    for (const hit of all.match(/PRIV-[a-z_-]+/g) || []) assert.fail("a private word on the phone: " + hit);
    for (const word of ["Mika", "Aron", "Tess", "11A", "11B", "12D", "seats=", "ひかり 123", "こだま 700", "Hikari"]) assert.equal(all.includes(word), false, word + " is on the phone");
    assert.deepEqual([...new Set(fromKey(be, viewerKey(be, "Nana")))].sort(), ["load"]);
  },
});

cases.push({
  name: "a computer: no Money pane beside Days",
  viewport: { width: 1280, height: 800 },
  mobile: false,
  async run({ page }) {
    await viewer(page);
    assert.equal(await visible(page, "#vMoney"), false);
    assert.equal(await visible(page, "#vDays"), true);
    assert.equal(await visible(page, "#vwLine"), true);
    await nothingOf(page, "wide");
    await shot(page, "viewer-1280");
  },
});

cases.push({
  name: "a friend's phone on the same backend is as before: the bar, Edit and Add a stop",
  async run({ page }) {
    const be = makeBackend(MARKED, { now: NOON12 });
    viewerKey(be, "Nana");
    await open(page, { seed: MARKED, backend: be, own: "Aron", tab: "days" });
    await ready(page);
    assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("is-viewer")), false);
    for (const sel of ["#nav", "#ring", "#youBtn", '#nav [data-tab="money"]', '#nav [data-tab="days"]']) assert.equal(await visible(page, sel), true, sel);
    assert.equal(await visible(page, "#vwLine"), false);
    assert.ok(await page.evaluate(() => document.querySelectorAll("#rail .tk-add").length > 0), "Add a stop");
    await page.click('#rail .r[data-id="planstop1203"] .r-b');
    await until(() => visible(page, '#rail .r[data-id="planstop1203"] .r-edit'), "Edit");
  },
});

module.exports = cases;
