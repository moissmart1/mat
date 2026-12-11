/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The bottom bar with the Photo Desk's key (look A, the owner's pick
// 2026-12-11): Photos takes You's place, Ring up stays in the exact middle,
// and You is reached from the 設定 You tag at the head of Days and the key
// beside History on Money. With the desk off, on a look-only link, held
// sideways and on a computer, the bar is as it was, You in it. The frames are
// made up; the people are the fixtures'.

const assert = require("node:assert/strict");
const { WITH_PLAN, NOON12, makeBackend, open, until, atRest, visible } = require("./helpers.cjs");

const KEY = "test-key";
const HOUR = 3600000;
const FIRST = Date.parse("2037-12-10T00:00:00+09:00");
const PRE = Date.parse("2037-12-08T12:00:00+09:00"); // two days before the first day
const DEC19 = Date.parse("2037-12-19T12:00:00+09:00"); // Day 10 of 11
const DEC21 = Date.parse("2037-12-21T10:00:00+09:00"); // the day after the last day
const FRAMES = [
  [1, "2037-12-12", "", "A cat on a wall"],
  [2, "2037-12-12", "yes", "The same face, every day"],
];
const PLANNER_ID = "fakePlannerSheet_bar";
const BHEAD = ["#", "Item", "Who", "Book by", "Status", "Notes", "Booking link"];
const CHEAD = ["#", "Date / time", "Agent / session", "Tab", "Cell(s)", "Item", "Old value", "New value", "Why", "Proof / source", "Verified?"];
const WIDTHS = [320, 390, 430];

// desk: the Photo Desk made and on (seed.photoDesk); list: the planner's Before list has an open item.
async function backend({ desk = true, off = false, list = false, nowMs = NOON12, stamps = false } = {}) {
  const s = JSON.parse(JSON.stringify(WITH_PLAN));
  if (desk) s.photoDesk = { frames: FRAMES, off };
  if (list) {
    s.plannerId = PLANNER_ID;
    s.plannerTabs = { "Book Now": [["Before we go: bookings"], BHEAD, [1, "Made-up snow park bus", "", "2037-12-14", "Not booked", "", ""]], "Change Log": [CHEAD] };
  }
  const be = makeBackend(s, { now: nowMs - 300000 });
  if (list) assert.equal((await be.fake({ key: KEY, actor: "Mika", action: "syncTodos", args: {} })).ok, true);
  if (stamps) {
    for (let i = 0; i < 11; i++) be.fake.tables.StampDefs.push({ id: "s" + String(i + 1).padStart(2, "0"), date: new Date(FIRST + i * 24 * HOUR + 9 * HOUR).toISOString().slice(0, 10), name_ja: "試" + (i + 1), name_en: "Testville " + i, place: "Place " + i, motif: "lamp", ink: "shu", shape: "round" });
  }
  be.now = nowMs;
  return be;
}

// Opens Mika's own link on Days; with the desk, waits for its key (or, without, for the trip).
async function phone(page, { be, nowMs = NOON12, who = "Mika", tab = "days", tips = false, storage = {}, deskKey = true } = {}) {
  await open(page, { backend: be, own: who, nowMs, tab, tips, storage });
  await page.clock.resume();
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .tk").length > 0), "the tickets draw");
  if (deskKey) await until(() => page.evaluate(() => !document.getElementById("photosBtn").hidden), "the Photos key is in the bar", 10000);
  else await page.evaluate(() => globalThis.__matTest.store.idle());
}

const shows = (page, sel) => page.evaluate((s) => {
  const e = document.querySelector(s);
  return !!e && !e.hidden && e.getClientRects().length > 0 && !e.closest("[inert]");
}, sel);
const focusId = (page) => page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.dataset.tab || document.activeElement.tagName));
const sheetOpen = (page, id) => page.evaluate((i) => document.getElementById(i).classList.contains("is-open"), id);

// The bar as drawn: the keys showing in order, how far Ring up's middle is from the bar's,
// the keys each side of it, keys under 44 x 44, keys whose words do not fit, a sideways scroll.
function measure(page) {
  return page.evaluate(() => {
    const nav = document.getElementById("nav").getBoundingClientRect();
    const ring = document.getElementById("ring");
    const r = ring.getBoundingClientRect();
    const shown = [...document.querySelectorAll("#nav button")].filter((b) => !b.hidden && b.getClientRects().length);
    const name = (b) => b.dataset.tab || b.id;
    const i = shown.indexOf(ring);
    return {
      keys: shown.map(name),
      off: Math.abs(r.left + r.width / 2 - nav.left - nav.width / 2),
      left: i,
      right: shown.length - 1 - i,
      small: shown.filter((b) => b.getBoundingClientRect().width < 44 || b.getBoundingClientRect().height < 44).map(name),
      cut: shown.filter((b) => b.scrollWidth > b.clientWidth).map(name),
      sideways: document.documentElement.scrollWidth !== document.documentElement.clientWidth,
    };
  });
}
// At each width: Ring up dead centre, as many keys on each side, every key 44 x 44 and its words whole.
async function centred(page, label, keys) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    await until(() => measure(page).then((m) => m.keys.join() === keys.join()), label + " at " + width + ": the keys " + keys.join(", "));
    const m = await measure(page);
    const say = label + " at " + width + " " + JSON.stringify(m);
    assert.ok(m.off <= 0.5, "Ring up is in the middle: " + say);
    assert.equal(m.left, m.right, "as many keys on each side: " + say);
    assert.equal(m.keys.length, 5, "four keys and Ring up: " + say);
    assert.deepEqual(m.small, [], say);
    assert.deepEqual(m.cut, [], say);
    assert.equal(m.sideways, false, say);
  }
}
// Before the list exists: four keys, Ring up last (its own case, so nobody "fixes" it).
async function fourKeys(page, label, keys) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    await until(() => measure(page).then((m) => m.keys.join() === keys.join()), label + " at " + width + ": the keys " + keys.join(", "));
    const m = await measure(page);
    const say = label + " at " + width + " " + JSON.stringify(m);
    assert.equal(m.keys[m.keys.length - 1], "ring", "Ring up is last: " + say);
    assert.equal(m.keys.length, 4, say);
    assert.deepEqual(m.small, [], say);
    assert.deepEqual(m.cut, [], say);
    assert.equal(m.sideways, false, say);
  }
}

module.exports = [
  {
    name: "Ring up is centred at 320, 390 and 430 on a trip day: the desk off, the desk on, the desk open, a two-digit Tickets badge",
    timeout: 45000,
    async run({ page, newPhone }) {
      await phone(page, { be: await backend({ desk: false }), deskKey: false });
      await centred(page, "trip day, no desk", ["days", "tickets", "ring", "money", "youBtn"]);
      const off = await newPhone();
      await phone(off, { be: await backend({ off: true }), deskKey: false });
      assert.equal(await off.evaluate(() => globalThis.__matTest.store.state.trip.photoDesk), "off");
      await centred(off, "trip day, desk switched off", ["days", "tickets", "ring", "money", "youBtn"]);
      assert.equal(await shows(off, "#youTag"), false, "no 設定 You tag with the desk off");
      const other = await newPhone();
      await phone(other, { be: await backend() });
      await centred(other, "trip day, desk on", ["days", "tickets", "ring", "money", "photosBtn"]);
      // The desk's panel up: the bar under it is laid out the same.
      await other.click("#photosBtn");
      await atRest(other, "#photoDesk");
      await centred(other, "the desk open", ["days", "tickets", "ring", "money", "photosBtn"]);
      await other.keyboard.press("Escape");
      await atRest(other, "#photoDesk", { open: false });
      // Twelve tickets still to come today (drawn as the badge draws them).
      await other.evaluate(() => {
        const n = document.getElementById("ticketsN");
        n.textContent = "12";
        n.classList.add("is-2");
        n.hidden = false;
      });
      await centred(other, "a two-digit Tickets badge", ["days", "tickets", "ring", "money", "photosBtn"]);
    },
  },
  {
    name: "before the trip, with the Before list: Ring up centred, desk on and off; before the list exists: four keys, Ring up last",
    timeout: 45000,
    async run({ page, newPhone }) {
      await phone(page, { be: await backend({ list: true, nowMs: PRE }), nowMs: PRE });
      await centred(page, "pre-trip, Before, desk on", ["days", "before", "ring", "money", "photosBtn"]);
      const off = await newPhone();
      await phone(off, { be: await backend({ desk: false, list: true, nowMs: PRE }), nowMs: PRE, deskKey: false });
      await centred(off, "pre-trip, Before, desk off", ["days", "before", "ring", "money", "youBtn"]);
      const bare = await newPhone();
      await phone(bare, { be: await backend({ nowMs: PRE }), nowMs: PRE });
      await fourKeys(bare, "pre-trip, no list, desk on", ["days", "money", "photosBtn", "ring"]);
      const bareOff = await newPhone();
      await phone(bareOff, { be: await backend({ desk: false, nowMs: PRE }), nowMs: PRE, deskKey: false });
      await fourKeys(bareOff, "pre-trip, no list, desk off", ["days", "money", "youBtn", "ring"]);
    },
  },
  {
    name: "after the trip: the bar keeps Ring up centred with Photos in You's place",
    async run({ page }) {
      await phone(page, { be: await backend({ nowMs: DEC21 }), nowMs: DEC21, tab: null });
      const m = await measure(page);
      assert.ok(m.keys.includes("photosBtn") && !m.keys.includes("youBtn"), JSON.stringify(m));
      if (m.keys[m.keys.length - 1] === "ring") await fourKeys(page, "after the trip", m.keys);
      else await centred(page, "after the trip", m.keys);
    },
  },
  {
    name: "desk on: You's old place is Photos and opens the desk; by tap and by keyboard; Close and Escape give focus back to it",
    async run({ page }) {
      await phone(page, { be: await backend() });
      assert.equal(await shows(page, "#youBtn"), false, "You has left the bar");
      assert.equal(await page.evaluate(() => document.getElementById("photosBtn").textContent), "Photos写真部");
      await page.click("#photosBtn");
      await atRest(page, "#photoDesk");
      await until(() => page.evaluate(() => !!document.querySelector('#photoDesk .pd-row[data-n="1"]')), "the frames draw");
      const lamps = () => page.evaluate(() => [...document.querySelectorAll("#nav button.is-active")].map((b) => b.dataset.tab || b.id));
      assert.deepEqual(await lamps(), ["photosBtn"], "while the desk is up its key's lamp is lit, as a tab's");
      assert.equal(await page.evaluate(() => document.getElementById("photosBtn").getAttribute("aria-expanded")), "true");
      await page.click("#pdDone");
      await atRest(page, "#photoDesk", { open: false });
      assert.deepEqual(await lamps(), ["days"], "put away, the tab showing has its lamp back");
      assert.equal(await page.evaluate(() => document.getElementById("photosBtn").getAttribute("aria-expanded")), "false");
      assert.equal(await focusId(page), "photosBtn", "Close gives focus back to Photos");
      await page.keyboard.press("Enter");
      await atRest(page, "#photoDesk");
      assert.equal(await focusId(page), "pdDone", "the panel takes focus");
      await page.keyboard.press("Escape");
      await atRest(page, "#photoDesk", { open: false });
      assert.equal(await focusId(page), "photosBtn", "Escape gives focus back to Photos");
      // The tab on screen is unchanged: Days.
      assert.equal(await page.evaluate(() => document.getElementById("vDays").classList.contains("is-active")), true);
    },
  },
  {
    name: "the 設定 You tag on Days and the key beside History on Money each open You; closing gives focus back to the one tapped",
    async run({ page }) {
      await phone(page, { be: await backend() });
      assert.equal(await shows(page, "#youTag"), true, "the tag is at the head of Days");
      assert.equal(await page.evaluate(() => document.getElementById("youTag").getAttribute("aria-label")), "You, settings");
      await page.click("#youTag");
      await atRest(page, "#you");
      await page.click("#youDone");
      await atRest(page, "#you", { open: false });
      assert.equal(await focusId(page), "youTag", "Done gives focus back to the tag");
      await page.keyboard.press("Enter");
      await atRest(page, "#you");
      await page.keyboard.press("Escape");
      await atRest(page, "#you", { open: false });
      assert.equal(await focusId(page), "youTag", "Escape too");
      await page.click('#nav [data-tab="money"]');
      await until(() => shows(page, "#youHist"), "the key beside History shows on Money");
      assert.equal(await shows(page, "#youTag"), false, "Days' tag is put away with Days");
      assert.equal(await page.evaluate(() => document.getElementById("youHist").textContent), "設定 You");
      const [h, y] = await page.evaluate(() => ["histBtn", "youHist"].map((id) => document.getElementById(id).getBoundingClientRect()));
      assert.ok(Math.abs(h.top - y.top) < 1 && y.left > h.right, "beside History: " + JSON.stringify([h, y]));
      await page.click("#youHist");
      await atRest(page, "#you");
      await page.keyboard.press("Escape");
      await atRest(page, "#you", { open: false });
      assert.equal(await focusId(page), "youHist", "focus back on the key beside History");
    },
  },
  {
    name: "what You opens gives focus back to the tag: Papers, This phone, Trip check, Links and Add tickets (the owner's phone)",
    timeout: 45000,
    async run({ page }) {
      await phone(page, { be: await backend() });
      for (const [row, sheet, done] of [["setPapers", "papers", "papersDone"], ["setPhone", "rdy", "rdyDone"], ["setCheck", "check", "ckDone"], ["setLinks", "links", "lkDone"], ["setBulk", "bulk", null]]) {
        await page.click("#youTag");
        await atRest(page, "#you");
        await until(() => shows(page, "#" + row), "You shows " + row);
        await page.evaluate((id) => document.getElementById(id).scrollIntoView({ block: "center" }), row);
        await page.click("#" + row);
        await until(() => sheetOpen(page, sheet), row + " opens its sheet");
        await page.waitForTimeout(450);
        if (done) await page.click("#" + done);
        else await page.keyboard.press("Escape");
        await until(() => sheetOpen(page, sheet).then((o) => !o), row + ": its sheet closes");
        await until(() => focusId(page).then((f) => f === "youTag"), row + ": focus back on the 設定 You tag");
      }
    },
  },
  {
    name: "the desk goes off after the load said on: opened, the panel says so, Photos leaves, You is back in the bar, the tags go, and Close gives focus to Days",
    async run({ page }) {
      const be = await backend();
      await phone(page, { be });
      assert.equal(await shows(page, "#youTag"), true);
      be.fake.props.PHOTO_DESK = "off"; // switched off by hand; this phone's last load said on
      await page.click("#photosBtn");
      await atRest(page, "#photoDesk");
      await until(() => page.evaluate(() => (document.querySelector("#pdDays .pd-empty") || {}).textContent === "The frames aren’t in yet."), "it says the frames aren't in");
      await until(() => page.evaluate(() => document.getElementById("photosBtn").hidden), "the Photos key goes");
      assert.equal(await shows(page, "#youBtn"), true, "You is back in the bar");
      assert.equal(await shows(page, "#youTag"), false, "no tag on Days");
      assert.deepEqual((await measure(page)).keys, ["days", "tickets", "ring", "money", "youBtn"]);
      await page.click("#pdDone");
      await atRest(page, "#photoDesk", { open: false });
      assert.equal(await focusId(page), "days", "focus to the Days key");
      await page.click('#nav [data-tab="money"]');
      assert.equal(await shows(page, "#youHist"), false, "no key beside History");
    },
  },
  {
    name: "no word from load (a backend before the flag): the bar as it was, though the desk itself could be opened; the word kept with the saved trip holds with no signal",
    async run({ page, newPhone }) {
      const old = await backend();
      const handle = old.handle;
      old.handle = async (body) => {
        const r = await handle(body);
        if (body && body.action === "load" && r && r.data && r.data.trip) delete r.data.trip.photoDesk;
        return r;
      };
      await phone(page, { be: old, deskKey: false });
      await until(() => page.evaluate(() => !!globalThis.__matTest.photoDesk() && globalThis.__matTest.photoDesk().reachable()), "the desk is there for this phone", 10000);
      assert.deepEqual((await measure(page)).keys, ["days", "tickets", "ring", "money", "youBtn"]);
      assert.equal(await shows(page, "#youTag"), false);
      // A phone whose last load said on opens with no signal: Photos is still in You's place.
      const other = await newPhone();
      const be = await backend();
      await phone(other, { be });
      be.failWith = "network";
      await other.reload();
      await until(() => other.evaluate(() => document.querySelectorAll("#rail .tk").length > 0), "the saved trip draws");
      await until(() => measure(other).then((m) => m.keys.join() === "days,tickets,ring,money,photosBtn"), "Photos in You's place with no signal");
      assert.equal(await shows(other, "#youTag"), true);
    },
  },
  {
    name: "a look-only link never sees Photos or the You tags",
    async run({ page }) {
      const be = await backend();
      await open(page, { backend: be, viewer: "Nana", tab: "days" });
      await page.clock.resume();
      await until(() => page.evaluate(() => globalThis.__matTest.store.state.status === "ready" && globalThis.__matTest.store.state.viewer === true), "the look-only trip opens", 10000);
      await page.evaluate(() => globalThis.__matTest.store.idle());
      for (const sel of ["#photosBtn", "#youTag", "#youHist"]) assert.equal(await shows(page, sel), false, sel);
      assert.equal(await page.evaluate(() => document.getElementById("nav").classList.contains("has-photos")), false);
    },
  },
  ...[
    { name: "held sideways (844 x 390)", viewport: { width: 844, height: 390 }, keys: ["days", "tickets", "ring", "money", "photosBtn", "youBtn"] },
    { name: "held sideways (667 x 375)", viewport: { width: 667, height: 375 }, keys: ["days", "tickets", "ring", "money", "photosBtn", "youBtn"] },
    { name: "a computer (1440 x 900)", viewport: { width: 1440, height: 900 }, mobile: false, keys: ["tickets", "ring", "photosBtn", "youBtn"] },
  ].map(({ name, viewport, mobile, keys }) => ({
    name: "the rail, " + name + ": You stays beside Photos and no You tag shows",
    viewport,
    mobile,
    async run({ page }) {
      await phone(page, { be: await backend() });
      const m = await measure(page);
      assert.deepEqual(m.keys, keys);
      // One more key in the rail: each still a 44 px target, its words whole, all inside the window.
      assert.deepEqual([m.small, m.cut, m.sideways], [[], [], false], JSON.stringify(m));
      const inside = await page.evaluate(() => [...document.querySelectorAll("#nav button")].filter((b) => b.getClientRects().length).every((b) => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
      assert.equal(inside, true, "every key inside the window");
      for (const sel of ["#youTag", "#youHist"]) assert.equal(await shows(page, sel), false, sel);
      await page.click("#youBtn");
      await atRest(page, "#you");
      await page.keyboard.press("Escape");
      await atRest(page, "#you", { open: false });
      assert.equal(await focusId(page), "youBtn");
    },
  })),
  {
    name: "the head of Days at 320 px on Day 10 of 11 with the stamp button and the 設定 You tag: nothing cut, no sideways scroll, a 44 px hit area clear of the others",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      await phone(page, { be: await backend({ nowMs: DEC19, stamps: true }), nowMs: DEC19 });
      await until(() => shows(page, "#stampBtn"), "the stamp button shows");
      await page.evaluate(() => (document.getElementById("vDays").scrollTop = 0));
      const m = await page.evaluate(() => {
        const box = (e) => e.getBoundingClientRect();
        const tag = document.getElementById("youTag");
        const hit = getComputedStyle(tag, "::after");
        const t = box(tag);
        const area = { top: t.top - parseFloat(hit.top) * -1, bottom: t.bottom + parseFloat(hit.bottom) * -1, left: t.left - parseFloat(hit.left) * -1, right: t.right + parseFloat(hit.right) * -1 };
        const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const others = ["#dayCount", ".bar-all", "#stampBtn", "#pager"].map((s) => [s, box(document.querySelector(s))]);
        const days = document.getElementById("vDays");
        const bar = document.querySelector("#vDays .bar");
        return {
          count: document.getElementById("dayCount").textContent,
          tag: [t.left, t.top, t.right, t.bottom].map(Math.round),
          area: Math.round(area.bottom - area.top),
          over: others.filter(([, r]) => meet(area, r)).map(([s]) => s),
          tagIn: t.left >= 0 && t.right <= innerWidth,
          cut: [...bar.querySelectorAll("*")].filter((e) => e.scrollWidth > e.clientWidth + 0.5 && getComputedStyle(e).overflow !== "visible").map((e) => e.id || e.className),
          out: [...bar.querySelectorAll("*")].filter((e) => { const r = box(e); return r.width > 0 && (r.left < -0.5 || r.right > innerWidth + 0.5); }).map((e) => e.id || e.className),
          sideways: document.documentElement.scrollWidth > innerWidth || days.scrollWidth > days.clientWidth,
          squares: document.querySelectorAll("#pager .sq").length,
        };
      });
      const say = JSON.stringify(m);
      assert.match(m.count, /^Day 10 of 11/, say);
      assert.equal(m.squares, 11, say);
      assert.equal(m.tagIn, true, say);
      assert.equal(m.area, 44, "a 44 px tall hit area: " + say);
      assert.deepEqual(m.over, [], "the hit area is over nothing else: " + say);
      assert.deepEqual(m.cut, [], say);
      assert.deepEqual(m.out, [], say);
      assert.equal(m.sideways, false, say);
    },
  },
  {
    name: "the first time the bar has Photos: one paper tag by the 設定 You tag, “You moved up here.”; tapping the tag ends it for good",
    async run({ page }) {
      // The Days tags this phone has already been shown (one tag at a time: they would come first).
      const seen = JSON.stringify({ squares: { n: 1, done: true }, dayCount: { n: 1, done: true } });
      await phone(page, { be: await backend(), tips: true, tab: "days", storage: { "mat.tips": seen } });
      // Days opens on the next stop: the tag waits until the head of Days is in view.
      await page.waitForTimeout(1500);
      assert.equal(await page.evaluate(() => !!document.querySelector('.tip[data-tip="youMoved"]')), false, "not while the head is scrolled away");
      await page.evaluate(() => (document.getElementById("vDays").scrollTop = 0));
      await until(() => page.evaluate(() => !!document.querySelector('.tip[data-tip="youMoved"]')), "the tag comes up", 10000);
      assert.equal(await page.evaluate(() => document.querySelector('.tip[data-tip="youMoved"] p').textContent), "ご案内You moved up here.");
      await page.click("#youTag");
      await atRest(page, "#you");
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("mat.tips")).youMoved.done), true);
      assert.equal(await page.evaluate(() => !!document.querySelector('.tip[data-tip="youMoved"]')), false);
    },
  },
];
