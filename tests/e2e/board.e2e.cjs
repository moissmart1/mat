// The strip at the top of Days (#98 C, #99 A; it took the departure board's
// place): two clocks under the board's old glass (here amber, home green) and
// tonight's hotel on a paper key that opens the compass (the owner's pick C: the
// needle, "1.2 km · Hotel" over 方位 Compass); before the trip "Japan is 14 h
// ahead"; after
// the last day 全日程 終了 and what is left to settle, a tap opening Money.
// Nothing on it moves or closes. Held at 390x844, 320x568 and with Reduce
// Motion and in the computer's two panes. Every name, place and amount here is made up (the seed's).

const assert = require("node:assert/strict");
const { SEED, WITH_PLAN, makeBackend, open, advance, until, atRest, text, visible } = require("./helpers.cjs");
const { geoStub } = require("./geostub.cjs");
const fs = require("node:fs");
// The 12-day trip whose evening before (Dec 8) and Day 1 (Dec 9) run on Eastern time (tests/fixtures/dec9.json).
const DEC9 = JSON.parse(fs.readFileSync(require("node:path").join(__dirname, "..", "fixtures", "dec9.json"), "utf8"));
// 13:12 on Mon Dec 7 in Toronto: already the eve's date in Japan, so the Days clock has moved to the eve's zone.
const TWO_OUT = Date.parse("2037-12-07T13:12:00-05:00");

// 08:20 on Sat Dec 12 in Japan: 18:20 on Fri Dec 11 in Toronto.
const AM = Date.parse("2037-12-12T08:20:00+09:00");
// 20:00 on Thu Dec 17 in Japan (06:00 in Toronto): no stay that night.
const NOSTAY = Date.parse("2037-12-17T20:00:00+09:00");
// 19:00 on Sat Nov 21 in Toronto: before the trip.
const BEFORE = Date.parse("2037-11-21T19:00:00-05:00");
// 10:00 on Mon Dec 21 in Japan: the day after the last day.
const AFTER = Date.parse("2037-12-21T10:00:00+09:00");
const AMBER = "rgb(255, 176, 74)";
const GREEN = "rgb(111, 224, 138)";
// The hotel's spot, and one about 1.2 km west of it.
const HOTEL = { lat: 35.7148, lng: 139.7967 };
const NEAR = { lat: 35.7148, lng: 139.7834 };

const seedWith = (more = {}) => {
  const s = structuredClone(WITH_PLAN);
  for (const stay of s.stays) if (stay.id === "planstay0001") Object.assign(stay, { lat: String(HOTEL.lat), lng: String(HOTEL.lng) });
  return { ...s, ...more };
};

// Opens Days at `nowMs`; Location off unless `where` is given.
async function ready(page, { nowMs = AM, seed = seedWith(), where = "off", storage = {}, tab = "days", me = "Mika" } = {}) {
  const backend = makeBackend(seed, { now: nowMs });
  await open(page, { backend, nowMs, tab, me, storage: { "mat.where": where, ...storage } });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .tk").length > 0), "the tickets draw");
  return backend;
}
const up = (page) => page.evaluate(() => { const w = document.querySelector("#vDays .brd-wrap"); return !!w && !w.hidden; });
// What the strip says: its two clocks, the line beside them (before the trip) and the key, as words, and whether the key has its needle.
const strip = (page) =>
  page.evaluate(() => {
    const w = document.querySelector("#vDays .brd-wrap");
    if (!w || w.hidden) return null;
    const t = (n) => (n && !n.hidden && n.getClientRects().length ? n.textContent : null);
    const key = w.querySelector(".clk-key");
    return {
      clocks: [...w.querySelectorAll(".clk-c")].map((c) => [c.querySelector("small").textContent, c.querySelector("b").textContent]),
      say: [t(w.querySelector(".clk-say span")), t(w.querySelector(".clk-say b"))],
      key: key && !key.hidden ? [key.querySelector("b").innerText, key.querySelector("small").innerText, !!key.querySelector(".clk-rose svg .n")] : null,
    };
  });
async function expectStrip(page, want) {
  let got;
  try {
    await until(async () => JSON.stringify((got = await strip(page))) === JSON.stringify(want), "");
  } catch {
    assert.deepEqual(got, want);
  }
}
// Every part of the strip inside the strip, none over another, the key's words not cut short, nothing off the side.
const fits = (page) =>
  page.evaluate(() => {
    const b = document.querySelector("#vDays .brd").getBoundingClientRect();
    const parts = [...document.querySelectorAll("#vDays .brd .clk-c, #vDays .brd .clk-say, #vDays .brd .clk-key, #vDays .brd .clk-c small, #vDays .brd .clk-c b, #vDays .brd .clk-key b, #vDays .brd .clk-key small")].filter((n) => n.getClientRects().length);
    const out = parts.filter((n) => { const r = n.getBoundingClientRect(); return r.left < b.left - 0.5 || r.right > b.right + 0.5 || r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5; }).map((n) => n.className || n.tagName);
    const top = [...document.querySelectorAll("#vDays .brd .clk-c, #vDays .brd .clk-say, #vDays .brd .clk-key")].filter((n) => n.getClientRects().length).map((n) => n.getBoundingClientRect());
    for (let i = 1; i < top.length; i++) if (top[i].left < top[i - 1].right - 0.5) out.push("overlap " + i);
    // A label or a time wider than its clock would run under the next part.
    for (const c of document.querySelectorAll("#vDays .brd .clk-c")) for (const n of c.children) if (n.scrollWidth > c.clientWidth + 0.5 && n.getBoundingClientRect().right > c.getBoundingClientRect().right + 0.5) out.push("wide " + n.textContent);
    const k = document.querySelector("#vDays .brd .clk-key");
    if (k && !k.hidden) {
      for (const n of k.querySelectorAll("b, small")) if (n.scrollWidth > n.clientWidth + 0.5) out.push("cut " + n.innerText);
      const kr = k.getBoundingClientRect();
      for (const n of k.querySelectorAll(".clk-rose, b, small")) { const r = n.getBoundingClientRect(); if (r.right > kr.right + 0.5) out.push("out of the key " + n.className); }
    }
    if (document.scrollingElement.scrollWidth > innerWidth) out.push("page sideways");
    return out;
  });

module.exports = [
  {
    name: "a trip day at 08:20 with a hotel tonight: Tokyo and Toronto under one glass and the hotel's key (needle, Hotel, 方位 Compass), no call line; one button only, no ×; Location off: no distance and nothing asks where the phone is",
    async run({ page }) {
      await geoStub(page, { lat: NEAR.lat, lng: NEAR.lng, permission: "granted" });
      await ready(page);
      await expectStrip(page, { clocks: [["東京 Tokyo · Sat", "08:20"], ["Toronto · Fri", "18:20"]], say: [null, null], key: ["Hotel", "方位Compass", true] });
      const a11y = await page.evaluate(() => {
        const g = document.querySelector("#vDays .brd.clk");
        return { role: g.getAttribute("role"), label: document.getElementById("brdSay").textContent, buttons: [...g.querySelectorAll("button")].map((b) => b.id), key: document.getElementById("brdKey").getAttribute("aria-label"), hidden: [...g.querySelectorAll(".clk-c, .clk-sep, .clk-say")].every((n) => n.getAttribute("aria-hidden") === "true") };
      });
      assert.deepEqual(a11y, { role: "group", label: "Tokyo, Saturday 08:20. Toronto, Friday 18:20.", buttons: ["brdKey"], key: "Compass to the hotel", hidden: true });
      assert.equal(await page.$("#vDays .brd-x"), null, "no ×");
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#vDays .clk-c:not(.is-home) b")).color), AMBER, "here in amber");
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#vDays .clk-c.is-home b")).color), GREEN, "home in green");
      assert.equal(await page.evaluate(() => Math.round(document.querySelector("#vDays .brd").getBoundingClientRect().height)), 56);
      assert.deepEqual(await fits(page), []);
      assert.equal(await page.evaluate(() => window.__geoCalls.length + window.__geoWatch), 0, "Location off: Days never asks where the phone is");
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.board")), null, "nothing kept");
    },
  },
  {
    name: "the strip changes on the minute, and only its words: nothing is redrawn, nothing moves",
    async run({ page }) {
      const backend = await ready(page);
      await expectStrip(page, { clocks: [["東京 Tokyo · Sat", "08:20"], ["Toronto · Fri", "18:20"]], say: [null, null], key: ["Hotel", "方位Compass", true] });
      await page.evaluate(() => { document.querySelector("#vDays .brd").__kept = true; document.getElementById("brdKey").__kept = true; });
      await advance(page, backend, 60000);
      await expectStrip(page, { clocks: [["東京 Tokyo · Sat", "08:21"], ["Toronto · Fri", "18:21"]], say: [null, null], key: ["Hotel", "方位Compass", true] });
      assert.equal(await page.evaluate(() => document.querySelector("#vDays .brd").__kept === true && document.getElementById("brdKey").__kept === true), true, "the same strip and key");
      assert.equal(await page.evaluate(() => document.getAnimations().filter((a) => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest("#vDays .brd-wrap")).length), 0, "nothing on it moves");
    },
  },
  {
    name: "Location on with a reading near the hotel: the key says 1.2 km · Hotel over 方位 Compass",
    async run({ page }) {
      await geoStub(page, { lat: NEAR.lat, lng: NEAR.lng, accuracy: 25, permission: "granted" });
      await ready(page, { where: "on" });
      await expectStrip(page, { clocks: [["東京 Tokyo · Sat", "08:20"], ["Toronto · Fri", "18:20"]], say: [null, null], key: ["1.2 km · Hotel", "方位Compass", true] });
      assert.equal(await page.getAttribute("#brdKey", "aria-label"), "Compass to the hotel, 1.2 km");
      assert.deepEqual(await fits(page), []);
    },
  },
  {
    name: "a tap on the hotel's key opens the compass on tonight's stay; Done gives focus back to the key",
    async run({ page }) {
      await ready(page);
      await until(() => visible(page, "#brdKey"), "the key shows");
      await page.click("#brdKey");
      await atRest(page, "#compass");
      assert.equal(await text(page, "#cpName"), "浅草ホテル");
      await page.click("#cpDone");
      await atRest(page, "#compass", { open: false });
      assert.equal(await page.evaluate(() => document.activeElement.id), "brdKey");
    },
  },
  {
    name: "a night with no stay: no key (the compass has no hotel to point at), the two clocks alone",
    async run({ page }) {
      await ready(page, { nowMs: NOSTAY });
      await expectStrip(page, { clocks: [["東京 Tokyo · Thu", "20:00"], ["Toronto · Thu", "06:00"]], say: [null, null], key: null });
      assert.deepEqual(await fits(page), []);
    },
  },
  {
    name: "before the trip: Toronto first, then Tokyo, Japan is 14 h ahead; no key",
    timezoneId: "America/Toronto",
    async run({ page }) {
      await ready(page, { nowMs: BEFORE });
      await expectStrip(page, { clocks: [["Toronto · Sat", "19:00"], ["東京 Tokyo · Sun", "09:00"]], say: ["Japan is", "14 h ahead"], key: null });
      assert.equal(await text(page, "#brdSay"), "Toronto, Saturday 19:00. Tokyo, Sunday 09:00. Japan is 14 h ahead.");
      assert.deepEqual(await fits(page), []);
    },
  },
  {
    name: "two days out at 13:12 in Toronto, the evening before still to come: the clocks before the trip, not a bare top of Days",
    timezoneId: "America/Toronto",
    async run({ page }) {
      await ready(page, { nowMs: TWO_OUT, seed: { ...SEED, ...DEC9 } });
      await expectStrip(page, { clocks: [["Toronto · Mon", "13:12"], ["東京 Tokyo · Tue", "03:12"]], say: ["Japan is", "14 h ahead"], key: null });
      assert.deepEqual(await fits(page), []);
    },
  },
  {
    name: "the evening before at 17:00 in Toronto: Toronto with Japan beside it, 14 h ahead, no key",
    timezoneId: "America/Toronto",
    async run({ page }) {
      await ready(page, { nowMs: Date.parse("2037-12-08T17:00:00-05:00"), seed: { ...SEED, ...DEC9 } });
      await expectStrip(page, { clocks: [["Toronto · Tue", "17:00"], ["東京 Tokyo · Wed", "07:00"]], say: ["Japan is", "14 h ahead"], key: null });
      assert.deepEqual(await fits(page), []);
    },
  },
  {
    name: "320 px with the key and a reading: the clocks and the key (needle, 1.2 km, Compass) fit, nothing is cut off",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      await geoStub(page, { lat: NEAR.lat, lng: NEAR.lng, accuracy: 25, permission: "granted" });
      await ready(page, { where: "on" });
      await expectStrip(page, { clocks: [["東京 Tokyo · Sat", "08:20"], ["Toronto · Fri", "18:20"]], say: [null, null], key: ["1.2 km", "Compass", true] });
      assert.deepEqual(await fits(page), []);
      const key = await page.evaluate(() => { const r = document.getElementById("brdKey").getBoundingClientRect(); return r.height; });
      assert.ok(key >= 42, "the key is 42 px tall, its touch area more");
    },
  },
  {
    name: "320 px with the key and no reading: Hotel over Compass fit",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      await ready(page);
      await expectStrip(page, { clocks: [["東京 Tokyo · Sat", "08:20"], ["Toronto · Fri", "18:20"]], say: [null, null], key: ["Hotel", "Compass", true] });
      assert.deepEqual(await fits(page), []);
    },
  },
  {
    name: "320 px before the trip: the clocks and 14 h ahead fit",
    viewport: { width: 320, height: 568 },
    timezoneId: "America/Toronto",
    async run({ page }) {
      await ready(page, { nowMs: BEFORE });
      await expectStrip(page, { clocks: [["Toronto · Sat", "19:00"], ["東京 Tokyo · Sun", "09:00"]], say: [null, "14 h ahead"], key: null });
      assert.deepEqual(await fits(page), []);
    },
  },
  {
    name: "two panes on a computer: the strip and its key inside the Days pane, nothing cut off",
    viewport: { width: 1440, height: 900 },
    mobile: false,
    async run({ page }) {
      await geoStub(page, { lat: NEAR.lat, lng: NEAR.lng, accuracy: 25, permission: "granted" });
      await ready(page, { where: "on" });
      await expectStrip(page, { clocks: [["東京 Tokyo · Sat", "08:20"], ["Toronto · Fri", "18:20"]], say: [null, null], key: ["1.2 km · Hotel", "方位Compass", true] });
      assert.deepEqual(await fits(page), []);
      const box = await page.evaluate(() => { const d = document.getElementById("vDays").getBoundingClientRect(); const k = document.getElementById("brdKey").getBoundingClientRect(); return { inside: k.left >= d.left && k.right <= d.right, w: Math.round(k.width) }; });
      assert.equal(box.inside, true, "inside the Days pane");
    },
  },
  {
    name: "Reduce Motion: the same strip, the same size",
    async run({ page }) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await ready(page);
      await expectStrip(page, { clocks: [["東京 Tokyo · Sat", "08:20"], ["Toronto · Fri", "18:20"]], say: [null, null], key: ["Hotel", "方位Compass", true] });
      assert.equal(await page.evaluate(() => Math.round(document.querySelector("#vDays .brd").getBoundingClientRect().height)), 56);
      assert.deepEqual(await fits(page), []);
    },
  },
  {
    name: "#99 after the last day with money open: 全日程 終了, what is left for me; the strip is a button that opens Money",
    async run({ page }) {
      await ready(page, { nowMs: AFTER, tab: "days", me: "Aron" });
      // It opened on Money (what is left to settle); Days still says it.
      await page.click('#nav button[data-tab="days"]');
      await until(() => up(page), "the strip shows");
      const s = await page.evaluate(() => {
        const b = document.querySelector("#vDays .brd.is-over");
        return { tag: b.tagName, small: b.querySelector(".led-big small").textContent, big: b.querySelector(".led-big b").textContent, l1: b.querySelector(".led-1").textContent, l2: b.querySelector(".led-2").textContent, aria: b.getAttribute("aria-label"), clocks: document.querySelectorAll("#vDays .clk-c").length };
      });
      assert.deepEqual(s, { tag: "BUTTON", small: "全日程", big: "終了", l1: "The trip is over.", l2: "You owe Mika C$221.73 · open Money", aria: "The trip is over. You owe Mika C$221.73. Open Money", clocks: 0 });
      await page.click("#brdOver");
      await until(() => page.evaluate(() => document.getElementById("vMoney").classList.contains("is-active") && !document.getElementById("vDays").classList.contains("is-active")), "Money shows");
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.tab")), "days", "Money for what is left is not kept as the choice");
    },
  },
  {
    name: "#99 after the last day, all settled: The trip is over alone, plain words; the app opens on Days",
    async run({ page }) {
      await ready(page, { nowMs: AFTER, seed: seedWith({ expenses: [], payments: [] }), tab: "days" });
      await until(() => up(page), "the strip shows");
      assert.equal(await page.evaluate(() => document.getElementById("vDays").classList.contains("is-active")), true, "on Days");
      const s = await page.evaluate(() => {
        const b = document.querySelector("#vDays .brd.is-over");
        return { tag: b.tagName, l1: b.querySelector(".led-1").textContent, l2: b.querySelector(".led-2").hidden, buttons: b.querySelectorAll("button").length };
      });
      assert.deepEqual(s, { tag: "DIV", l1: "The trip is over.", l2: true, buttons: 0 });
    },
  },
  {
    name: "#99 the last day itself: the clocks, not the end",
    async run({ page }) {
      await ready(page, { nowMs: Date.parse("2037-12-20T12:00:00+09:00") });
      await expectStrip(page, { clocks: [["東京 Tokyo · Sun", "12:00"], ["Toronto · Sat", "22:00"]], say: [null, null], key: null });
      assert.equal(await page.$("#vDays .brd.is-over"), null);
    },
  },
];
