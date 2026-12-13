// A flight's bags and cut-offs (the Bags tab, look B: the cut-off ladder and three figures). The flight is
// Kumo Air ZZ204, made up, in Shibuya Sky's slot, departing 16:25 on Dec 12; it is 13:20 in Japan. Bags rows are
// typed into the Sheet only: a person's own link reads them. Names, numbers and flights are made up.
// MAT_BAGS_SHOT: a folder for the pictures of the stubs and the Days row at 390 and 320.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { WITH_PLAN, makeBackend, open, until, expectText, text, advance } = require("./helpers.cjs");
const { png } = require("./pictures.cjs");

const D12 = "2037-12-12";
const SKY = "planstop1203";
const NOON12 = Date.parse("2037-12-12T13:20:00+09:00");
const KEY = "test-key";
const SHOT_DIR = process.env.MAT_BAGS_SHOT || "";

let n = 0;
const tid = () => "tkb9" + String(++n).padStart(8, "0");
const as = (backend, action, args, actor = "Mika") => backend.fake({ key: KEY, actor, action, args });

const bag = (over = {}) => ({ flight: "ZZ204", date: "", who: "", cabin_kg: "7", cabin_pcs: "2 pieces", cabin_size: "56 × 36 × 23 cm + 1 small item", checked_kg: "20", checked_pcs: "1 piece", board: "", board_note: "", drop_min: "30", checkin_min: "", gate_min: "15", where: "Main terminal, floor 2", notes: "!計量: Cabin bags are weighed at the gate.", checked_on: "2037-12-01", ...over });
const ROWS = [bag(), bag({ who: "Tess", checked_kg: "0" })];

// pictures: false is a flight whose boarding pass is still to come (no picture yet).
async function flight({ bags = ROWS, pictures = true, time = "16:25", boards = "", who = ["Mika", "Aron", "Tess"], nowMs = NOON12, missingTabs } = {}) {
  const backend = makeBackend({ ...WITH_PLAN, bags, ...(missingTabs ? { missingTabs } : {}) }, { now: nowMs });
  const r0 = await as(backend, "updateStop", { id: SKY, patch: { title: "Kumo Air ZZ204 to Sapporo", detail: "Main terminal to Sapporo", tkRef: "KA7Q2M", tkName: "EXAMPLE/MIKA", tkPeople: "3 adults", tkLater: "boarding", boards, time } });
  assert.equal(r0.ok, true, r0.message);
  if (pictures) {
    for (const [i, name] of who.entries()) {
      const r = await as(backend, "addTicket", { ticket: { id: tid(), stop: SKY, who: name, seat: "23" + "ABC"[i], page: 1, mime: "image/png", w: 300, h: 300, data: png(300, 300, 21 + i) } });
      assert.equal(r.ok, true, r.message);
    }
  }
  return backend;
}

const row = '#rail .pg[data-date="' + D12 + '"] .r[data-id="' + SKY + '"]';
async function ready(page, opts) {
  const backend = await open(page, { tab: "days", own: "Mika", ...opts });
  await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the trip loads");
  await until(() => page.evaluate((sel) => !!document.querySelector(sel), row), "the stop draws");
  return backend;
}
const torn = (page) => page.evaluate(async () => {
  for (;;) {
    try {
      return await Promise.all(document.getElementById("tix").getAnimations({ subtree: true }).filter((a) => a.animationName === "tear").map((a) => a.finished));
    } catch (e) {
      if (e.name !== "AbortError") throw e;
    }
  }
});
async function showTicket(page) {
  if (!(await page.evaluate((sel) => document.querySelector(sel).classList.contains("is-open"), row))) await page.dispatchEvent(row + " .r-b", "click");
  await until(() => page.evaluate((sel) => {
    const r = document.querySelector(sel);
    const d = r.querySelector(".r-more > div");
    return r.classList.contains("is-open") && d && d.clientHeight === d.scrollHeight;
  }, row), "the stop opens");
  await page.dispatchEvent(row + " .r-tk, " + row + " .r-tk0", "click");
  await until(() => page.evaluate(() => { const t = document.getElementById("tix"); return !!t && !t.hidden && !!t.querySelector(".tstub"); }), "the stub is up");
  await until(() => page.evaluate(() => [...document.querySelectorAll("#tix .stub-code")].every((c) => {
    const img = c.querySelector("img");
    return (img && img.complete && img.naturalWidth > 0) || c.querySelector(".miss");
  })), "the stub's pictures draw", 10000);
  await torn(page);
}
// The stub of a flight still to come opens from the pass case on Tickets (no Show ticket on its row).
async function showLater(page) {
  await until(() => page.evaluate(() => { const b = document.getElementById("ticketsBtn"); return !!b && !b.hidden; }), "the Tickets key");
  await page.click("#ticketsBtn");
  await until(() => page.evaluate(() => !!document.querySelector("#vTickets .pc-case #pcWin .pc-tk")), "the pass case shows");
  await page.click("#pcWin .pc-tk");
  await until(() => page.evaluate(() => !!document.querySelector("#tix .tstub.is-later")), "the ticket still to come is up");
  await torn(page);
}
async function pick(page, who) {
  const i = await page.evaluate((w) => [...document.querySelectorAll("#tix .pp-pg")].findIndex((p) => p.dataset.who === w), who);
  await page.click("#tix .who3 button:nth-child(" + (i + 1) + ")");
  let last = null;
  await until(async () => {
    const now = await page.evaluate((k) => {
      const pp = document.querySelector("#tix .pp");
      const on = [...document.querySelectorAll("#tix .who3 .seal")].findIndex((s) => s.classList.contains("is-on"));
      return Math.abs(pp.scrollLeft - k * pp.clientWidth) < 2 && on === k ? pp.scrollLeft : null;
    }, i);
    const still = now !== null && now === last;
    last = now;
    return still;
  }, who + "'s page is in view");
}
const figs = (page) => page.evaluate(() => [...document.querySelectorAll("#tix [data-bags] .fig > div")].map((d) => d.textContent));
const ladder = (page) => page.evaluate(() => [...document.querySelectorAll("#tix .bgB-l > div")].map((d) => ({ cls: d.className, text: d.textContent })));
const NEW_CLASSES = /bgB|bg-h|bg-nt|bg-on|bg-w|data-bags|data-ladder/;

// Nothing in the block or the ladder runs past the stub's right edge, and none of it scrolls sideways inside itself.
async function fits(page) {
  const bad = await page.evaluate(() => {
    const out = [];
    const stub = document.querySelector("#tix .tstub");
    const box = stub.getBoundingClientRect();
    for (const e of stub.querySelectorAll(".bgB, .bgB *, .bgB-l, .bgB-l *, .bgB-n, [data-bags]")) {
      const r = e.getBoundingClientRect();
      if (!r.width) continue;
      if (r.right > box.right + 0.5 || r.left < box.left - 0.5) out.push("outside: " + e.className + " " + e.textContent.slice(0, 20));
      if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline") out.push("scrolls: " + e.className + " " + e.textContent.slice(0, 20));
    }
    if (document.scrollingElement.scrollWidth > innerWidth) out.push("the page scrolls sideways");
    const ov = document.querySelector("#tix .ov");
    if (ov && ov.scrollWidth > ov.clientWidth) out.push("the sheet scrolls sideways");
    return out;
  });
  assert.deepEqual(bad, []);
}
const big = (page) => page.evaluate(() => {
  const all = [...document.querySelectorAll("#tix .bgB *, #tix .bgB-l *")].filter((x) => !x.dataset.big);
  const sizes = all.map((x) => parseFloat(getComputedStyle(x).fontSize));
  all.forEach((x, i) => { x.dataset.big = "1"; x.style.fontSize = sizes[i] * 2 + "px"; });
});
async function shot(page, name, keepScroll = false) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  if (!keepScroll) await page.evaluate(() => { const o = document.querySelector("#tix .ov"); if (o) o.scrollTop = 0; });
  await page.screenshot({ path: path.join(SHOT_DIR, name + ".png") });
}
// The bottom of the stub's block, scrolled into view for a picture of it.
const blockInView = (page) => page.evaluate(() => { const b = document.querySelector("#tix .bgB"); if (b) b.scrollIntoView({ block: "end" }); });

const cases = [];

cases.push({
  name: "a flight with a Bags row: Mika's page prints 7 kg and 20 kg, Tess's own page none on this fare; swiping there and back follows",
  async run({ page }) {
    const be = await flight();
    await ready(page, { backend: be });
    await showTicket(page);
    await expectText(page, "#tix [data-bags] .bg-h", "手荷物Bags on your fare");
    // Board left out: two figures, not a dash.
    assert.deepEqual(await figs(page), ["機内Cabin7kg2 pieces. 56 × 36 × 23 cm + 1 small item", "預けChecked20kg1 piece"]);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#tix [data-bags] .bg-nt li")].map((l) => l.textContent)), ["場所Main terminal, floor 2", "計量Cabin bags are weighed at the gate."]);
    assert.equal(await page.evaluate(() => document.querySelector("#tix [data-bags] .bg-nt li.is-hot b").textContent), "計量", "a ! note is hot");
    await expectText(page, "#tix [data-bags] .bg-on", "確認 Checked Dec 1 on the airline’s page.");
    await pick(page, "Tess");
    await until(async () => (await figs(page))[1] === "預けCheckedなし Noneon this fare", "Tess's page: none on this fare");
    await expectText(page, "#tix [data-bags] .bg-h", "手荷物Bags on this fare");
    assert.equal((await figs(page))[0], "機内Cabin7kg2 pieces. 56 × 36 × 23 cm + 1 small item", "her blank cabin cells fall back to everyone's");
    // A swipe, not a seal tap.
    await pick(page, "Mika");
    await until(async () => (await figs(page))[1] === "預けChecked20kg1 piece", "back on Mika's: 20 kg again");
    await page.evaluate(() => { const pp = document.querySelector("#tix .pp"); pp.scrollLeft = 2 * pp.clientWidth; });
    await until(async () => (await figs(page))[1] === "預けCheckedなし Noneon this fare", "a swipe to Tess follows");
    await fits(page);
  },
});

cases.push({
  name: "a row for a person with a board typed shows the third figure; board only in the note still prints a cell",
  async run({ page }) {
    const be = await flight({ bags: [bag({ board: "in the 20 kg", board_note: "Oversize desk, not the belt." })] });
    await ready(page, { backend: be });
    await showTicket(page);
    const f = await figs(page);
    assert.equal(f.length, 3);
    assert.equal(f[2], "板Snowboardin the 20 kgOversize desk, not the belt.");
    assert.equal(await page.evaluate(() => document.querySelectorAll("#tix [data-bags] .fig.is-two").length), 0);
    await expectText(page, "#tix [data-bags] .bg-h", "手荷物Bags on this flight");
    await fits(page);
  },
});

for (const [label, make] of [
  ["no Bags rows", () => flight({ bags: [] })],
  ["a Sheet with no Bags tab", () => flight({ bags: [], missingTabs: ["Bags"] })],
  ["rows only for another flight", () => flight({ bags: [bag({ flight: "ZZ999" })] })],
]) {
  cases.push({
    name: label + ": the stub and the Days row are exactly as before (none of the new classes)",
    async run({ page }) {
      const be = await make();
      await ready(page, { backend: be });
      assert.equal(await page.evaluate(() => document.querySelectorAll(".bgB-d").length), 0, "no bags line on the row");
      await showTicket(page);
      assert.equal(NEW_CLASSES.test(await page.evaluate(() => document.getElementById("tix").innerHTML)), false);
      assert.equal(NEW_CLASSES.test(await page.evaluate((sel) => document.querySelector(sel).outerHTML, row)), false);
    },
  });
}

cases.push({
  name: "a flight still to come (no picture): the ladder and the allowance are on that stub too",
  async run({ page }) {
    const be = await flight({ pictures: false });
    await ready(page, { backend: be });
    await showLater(page);
    assert.equal((await ladder(page)).length, 3);
    assert.deepEqual(await figs(page), ["機内Cabin7kg2 pieces. 56 × 36 × 23 cm + 1 small item", "預けChecked20kg1 piece"]);
    await fits(page);
  },
});

cases.push({
  name: "a look-only link: no bags line on the row, none in its state",
  async run({ page }) {
    const be = await flight();
    await open(page, { backend: be, tab: "days", viewer: "Tess" });
    await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the trip loads");
    await until(() => page.evaluate((sel) => !!document.querySelector(sel), row), "the stop draws");
    assert.equal(await page.evaluate(() => document.querySelectorAll(".bgB-d").length), 0);
    assert.deepEqual(await page.evaluate(() => globalThis.__matTest.store.state.bags), []);
  },
});

cases.push({
  name: "no signal after a first load: the stub still prints the ladder and the allowance (they are in the plan this phone holds)",
  async run({ page }) {
    const be = await flight();
    await ready(page, { backend: be });
    be.failWith = "network";
    await page.context().setOffline(true);
    await showTicket(page);
    assert.equal((await ladder(page)).length, 3);
    assert.equal((await figs(page)).length, 2);
    await page.context().setOffline(false);
  },
});

for (const w of [390, 320]) {
  for (const zoom of w === 320 ? [false, true] : [false]) {
    cases.push({
      name: "at " + w + (zoom ? " with text at 200%" : "") + ": the ladder and the figures stay inside the stub, on each page and on the flight still to come",
      viewport: { width: w, height: 844 },
      async run({ page }) {
        const be = await flight();
        await ready(page, { backend: be });
        await showTicket(page);
        if (zoom) await big(page);
        await fits(page);
        await pick(page, "Tess");
        await until(async () => (await figs(page))[1] === "預けCheckedなし Noneon this fare", "Tess's page");
        if (zoom) await big(page);
        await fits(page);
        if (!zoom) {
          await pick(page, "Mika");
          await until(async () => (await figs(page))[1] === "預けChecked20kg1 piece", "Mika's page");
          await shot(page, "stub-pictures-" + w + "-top");
          await blockInView(page);
          await shot(page, "stub-pictures-" + w + "-bags", true);
        }
      },
    });
    cases.push({
      name: "at " + w + (zoom ? " with text at 200%" : "") + ": the flight still to come: ladder, allowance and notes stay inside the stub",
      viewport: { width: w, height: 844 },
      async run({ page }) {
        const be = await flight({ pictures: false, bags: [bag({ board: "in the 20 kg", board_note: "Oversize desk, not the belt.", who: "" })] });
        await ready(page, { backend: be });
        await showLater(page);
        if (zoom) await big(page);
        await fits(page);
        if (!zoom) {
          await shot(page, "stub-later-" + w + "-top");
          await blockInView(page);
          await shot(page, "stub-later-" + w + "-bags", true);
        }
      },
    });
  }
  cases.push({
    name: "at " + w + ": the Days row's bags line (picture) and the code is in the first screen with check-in showing",
    viewport: { width: w, height: 844 },
    async run({ page }) {
      const be = await flight({ boards: "15:30" });
      await ready(page, { backend: be });
      await page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: "center" }), row);
      await shot(page, "days-row-" + w);
      await showTicket(page);
      assert.equal(await page.evaluate(() => document.querySelectorAll("#tix .fl-ci").length), 1, "check-in is showing");
      const top = await page.evaluate(() => document.querySelector("#tix .pp-pg .stub-code").getBoundingClientRect().top);
      assert.ok(top > 0 && top < 844, "the code starts inside the first 844 px: " + top);
    },
  });
}

cases.push({
  name: "the ladder: first row next with its time left; a minute later passed rows are struck and the next moves on; after the last none is next",
  async run({ page }) {
    const be = await flight();
    await ready(page, { backend: be });
    await showTicket(page);
    let l = await ladder(page);
    assert.deepEqual(l.map((r) => r.text), ["15:55預け締切Bag drop closesin 2 h 35 min", "16:10搭乗口Gate closes", "16:25出発Departs"]);
    assert.deepEqual(l.map((r) => r.cls), ["is-next", "", "is-dep"]);
    // 15:56: the bag drop has closed.
    await advance(page, be, (2 * 60 + 36) * 60000);
    await until(async () => (await ladder(page))[0].cls === "is-past", "the first row is past");
    l = await ladder(page);
    assert.deepEqual(l.map((r) => r.cls), ["is-past", "is-next", "is-dep"]);
    assert.equal(l[1].text, "16:10搭乗口Gate closesin 14 min");
    // After the gate: nothing is next.
    await advance(page, be, 15 * 60000);
    await until(async () => (await ladder(page))[1].cls === "is-past", "the gate row is past");
    assert.deepEqual((await ladder(page)).map((r) => r.cls), ["is-past", "is-past", "is-dep"]);
    assert.equal(await page.evaluate(() => document.querySelectorAll("#tix .bgB-l .is-next").length), 0);
  },
});

cases.push({
  name: "the ladder the day before: no row is next and none says a time left",
  async run({ page }) {
    const be = await flight({ nowMs: Date.parse("2037-12-11T13:20:00+09:00") });
    await ready(page, { backend: be, nowMs: Date.parse("2037-12-11T13:20:00+09:00") });
    await showTicket(page);
    const l = await ladder(page);
    assert.equal(l.length, 3);
    assert.deepEqual(l.map((r) => r.cls), ["", "", "is-dep"]);
    assert.deepEqual(l.map((r) => r.text), ["15:55預け締切Bag drop closes", "16:10搭乗口Gate closes", "16:25出発Departs"]);
  },
});

cases.push({
  name: "the Days line: Mika's words",
  async run({ page }) {
    const be = await flight();
    await ready(page, { backend: be });
    await expectText(page, row + " .bgB-d", "荷 7 kg cabin, weighed · 20 kg checked · bag drop by 15:55");
  },
});

cases.push({
  name: "the Days line on Tess's own phone: no checked bag",
  async run({ page }) {
    const be = await flight();
    await ready(page, { backend: be, own: "Tess" });
    await expectText(page, row + " .bgB-d", "荷 7 kg cabin, weighed · no checked bag · bag drop by 15:55");
  },
});

cases.push({
  name: "the Days line leaves out a part with no value",
  async run({ page }) {
    const be = await flight({ bags: [bag({ cabin_kg: "", checked_kg: "", notes: "" })] });
    await ready(page, { backend: be });
    await expectText(page, row + " .bgB-d", "荷 bag drop by 15:55");
  },
});

cases.push({
  name: "no Days line on a used day",
  async run({ page }) {
    const nowMs = Date.parse("2037-12-14T09:00:00+09:00");
    const be = await flight({ nowMs });
    await ready(page, { backend: be, nowMs });
    assert.equal(await page.evaluate((sel) => document.querySelectorAll(sel).length, row), 1, "the stop's row is there");
    assert.equal(await page.evaluate(() => document.querySelectorAll(".bgB-d").length), 0);
  },
});

module.exports = cases;
