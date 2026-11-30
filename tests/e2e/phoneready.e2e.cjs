// Is this phone ready for no signal (issue 84, look A: the departure board
// says it; version 50, 2A: nothing at the top of Days unless something is
// wrong). The strip at the top, on every tab; the board's face one and two
// days before; the sheet "This phone"; and the never-loaded screen (調整中).
// There is no small line on Days any more: the foot (#vDays .rdy) shows only
// with the board's face, and its data-kind says the model's kind even while
// it is hidden, so these tests can follow what is said.
//
// Rule 4 (the app opens with no signal) is "a registration with an active
// worker and a mat-shell- cache". The runner blocks workers, so helpers.cjs
// open() gives every page a stand-in by default: MAT_TEST_SHELL = true, read
// by js/views/ready.js only beside the fake backend (MAT_FAKE_API). The cases
// here that test those states pass shell: false: "no worker yet" (Setting up)
// and the two that let the real worker register (serviceWorkers: "allow").
//
// Every name, place, item and picture here is made up (tests/e2e/pictures.cjs).
// Pictures of each state go to MAT_READY_SHOTS when it is set.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { WITH_PLAN, makeBackend, open, advance, until, atRest, text, expectText, visible } = require("./helpers.cjs");
const { png } = require("./pictures.cjs");

const KEY = "test-key";
const PLANNER_ID = "fakePlannerSheet_0123456789abcdefXYZ";
const BHEAD = ["#", "Item", "Who", "Book by", "Status", "Notes", "Booking link"];
const brow = (o) => BHEAD.map((h) => (o[h] === undefined ? "" : o[h]));
const CHEAD = ["#", "Date / time", "Agent / session", "Tab", "Cell(s)", "Item", "Old value", "New value", "Why", "Proof / source", "Verified?"];
const ITEMS = [{ "#": 1, Item: "Made-up pocket wifi", "Book by": "2026-12-01", Status: "Not booked" }];
const withPlanner = (items = ITEMS) => ({ ...WITH_PLAN, plannerId: PLANNER_ID, plannerTabs: { "Book Now": [["Before we go: bookings"], BHEAD, ...items.map(brow)], "Change Log": [CHEAD] } });

// 10:00 on Sun Nov 22 in Japan: 18 days before the trip (Thu Dec 10).
const WEEKS = Date.parse("2026-11-22T10:00:00+09:00");
// 10:00 on Tue Dec 8 in Japan: two days before.
const TWO = Date.parse("2026-12-08T10:00:00+09:00");
// 10:00 on Wed Dec 9: one day before. Mon Dec 7: three days before.
const ONE = Date.parse("2026-12-09T10:00:00+09:00");
const THREE = Date.parse("2026-12-07T10:00:00+09:00");
// 13:20 on Sat Dec 12: on the trip, the next stop Shibuya Sky at 14:00.
const DAY12 = Date.parse("2026-12-12T13:20:00+09:00");
const MIN = 60000;
const GREEN = "rgb(111, 224, 138)";
const AMBER = "rgb(255, 176, 74)";
const RED = "rgb(255, 106, 77)";

const SKY = "planstop1203";
const MEIJI = "planstop1201";
const LUNCH = "planstop1202";
const SENSO = "planstop1101";
const SHIBUYA = "planstop1102";
const DINNER = "planstop1204";
const INN = "planstay0001";
const LODGE = "planstay0002";

const SHOTS = process.env.MAT_READY_SHOTS || "";
async function shot(page, name) {
  if (!SHOTS) return;
  // The board's lines have finished filling in (a CSS animation).
  await until(() => page.evaluate(() => [...document.querySelectorAll(".led-wipe")].every((n) => !n.getClientRects().length)), "the board has filled in");
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + ".jpg"), type: "jpeg", quality: 88 });
}

let n = 0;
const tid = () => "tkt" + String(++n).padStart(9, "0");
const as = (backend, action, args, actor = "Ajen") => backend.fake({ key: KEY, actor, action, args });
async function addPic(backend, where, who = "", page = 1, seed = 1) {
  const ticket = { id: tid(), ...where, who, seat: "", page, mime: "image/png", w: 120, h: 120, data: png(120, 120, seed) };
  const r = await as(backend, "addTicket", { ticket });
  assert.equal(r.ok, true, r.message);
  return r.data.ticket.id;
}
// Twelve pictures, all still ahead before the trip: Shibuya Sky's three
// codes, one each for Meiji Shrine, Senso-ji, dinner in Shibuya and dinner,
// lunch's two pages, the Asakusa hotel's two booking pages and the lodge's one.
async function twelve(backend, { later = false } = {}) {
  const ids = [];
  if (later) return [await addPic(backend, { stay: INN }, "", 2, 28), await addPic(backend, { stop: SKY }, "Trenton", 1, 13), await addPic(backend, { stay: LODGE }, "", 1, 29)];
  for (const [i, who] of ["Mo", "Ajen", "Trenton"].entries()) ids.push(await addPic(backend, { stop: SKY }, who, 1, 11 + i));
  ids.push(await addPic(backend, { stop: MEIJI }, "", 1, 21));
  ids.push(await addPic(backend, { stop: SENSO }, "", 1, 22));
  ids.push(await addPic(backend, { stop: SHIBUYA }, "", 1, 23));
  ids.push(await addPic(backend, { stop: DINNER }, "", 1, 24));
  ids.push(await addPic(backend, { stop: LUNCH }, "", 1, 25));
  ids.push(await addPic(backend, { stop: LUNCH }, "", 2, 26));
  ids.push(await addPic(backend, { stay: INN }, "", 1, 27));
  ids.push(await addPic(backend, { stay: INN }, "", 2, 28));
  ids.push(await addPic(backend, { stay: LODGE }, "", 1, 29));
  return ids;
}
// Nine of the twelve (the three twelve({ later: true }) adds are left out).
async function nine(backend) {
  for (const [i, who] of ["Mo", "Ajen"].entries()) await addPic(backend, { stop: SKY }, who, 1, 11 + i);
  await addPic(backend, { stop: MEIJI }, "", 1, 21);
  await addPic(backend, { stop: SENSO }, "", 1, 22);
  await addPic(backend, { stop: SHIBUYA }, "", 1, 23);
  await addPic(backend, { stop: DINNER }, "", 1, 24);
  await addPic(backend, { stop: LUNCH }, "", 1, 25);
  await addPic(backend, { stop: LUNCH }, "", 2, 26);
  await addPic(backend, { stay: INN }, "", 1, 27);
}

// A backend at `nowMs`, its planner list pulled (so "Book next" shows before the trip).
async function backendAt(nowMs, { planner = true } = {}) {
  const backend = makeBackend(planner ? withPlanner() : WITH_PLAN, { now: nowMs });
  if (planner) {
    backend.now = nowMs - 5 * MIN;
    assert.equal((await as(backend, "syncTodos", {}, "Mo")).ok, true);
    backend.now = nowMs;
  }
  return backend;
}

// The ticket reads held back until released: hold(backend) -> { release(), asked }.
function hold(backend, { refuse = () => false } = {}) {
  const real = backend.handle;
  let open = null;
  const gate = new Promise((r) => (open = r));
  const asked = [];
  backend.handle = async (body) => {
    if (body.action === "ticket") {
      asked.push(body.args.id);
      await gate;
      if (refuse(body.args.id)) return { ok: false, error: "notFound", message: "test" };
    }
    return real(body);
  };
  return { release: () => open(), asked, restore: () => (backend.handle = real) };
}

// Every kind said since the page started, in order (window.__kinds), and
// whether the strip at the top ever showed (window.__strip).
const recordKinds = (page) =>
  page.addInitScript(() => {
    window.__kinds = [];
    window.__strip = 0;
    new MutationObserver(() => {
      const l = document.querySelector("#vDays .rdy");
      const k = l ? l.dataset.kind : "";
      if (k && window.__kinds[window.__kinds.length - 1] !== k) window.__kinds.push(k);
      const net = document.getElementById("net");
      if (net && !net.hidden) window.__strip++;
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-kind", "hidden"] });
  });
const kinds = (page) => page.evaluate(() => window.__kinds.slice());

// Opens Days; shell: the stand-in for the offline shell (see the head of this file), false for the real answer.
async function openDays(page, { backend, nowMs, storage = {}, shell = true }) {
  await open(page, { backend, nowMs, tab: "days", storage, shell });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .tk").length > 0), "the tickets draw");
}

// What is said (the model's kind), whether or not anything shows on Days.
const lineKind = (page) => page.evaluate(() => {
  const l = document.querySelector("#vDays .rdy");
  return l && l.dataset.kind ? l.dataset.kind : null;
});
const waitKind = (page, kind, timeout = 10000) => until(async () => (await lineKind(page)) === kind, "the line says " + kind + " (it says " + "…)", timeout).catch(async (e) => {
  throw new Error("the line says " + (await lineKind(page)) + ", not " + kind);
});
const colorOf = (page, sel) => page.evaluate((s) => {
  const n = document.querySelector(s);
  return n ? getComputedStyle(n).color : null;
}, sel);
const height = (page, sel) => page.evaluate((s) => {
  const n = document.querySelector(s);
  return n ? Math.round(n.getBoundingClientRect().height) : null;
}, sel);

// The sheet has come to rest, up or down (the shared atRest helper).
const sheetAtRest = (page, up = true) => atRest(page, "#rdy", { open: up });
const sheetRows = (page) => page.evaluate(() => [...document.querySelectorAll("#rdy .rdy-rows > *")].map((r) => r.innerText.replace(/\s+/g, " ").trim()));

// The sheet "This phone", opened as the strip's words or the board's sentence open it.
const openSheet = async (page) => {
  await page.evaluate(() => globalThis.__matTest.ready.open(document.getElementById("youBtn")));
  await sheetAtRest(page);
};
// Nothing stands at the top of Days: no foot, no trip check line, no strip; the board (if any) has no foot.
const calmTop = (page) => page.evaluate(() => {
  const l = document.querySelector("#vDays .rdy");
  const brd = document.querySelector("#vDays .brd");
  return {
    line: !!l && !l.hidden && l.getClientRects().length > 0,
    check: !!document.getElementById("ckLine"),
    strip: !document.getElementById("net").hidden,
    foot: !!brd && brd.classList.contains("has-foot"),
  };
});
const CALM = { line: false, check: false, strip: false, foot: false };
// The amber strip is up, on whichever tab shows.
const amberStrip = (page) => page.evaluate(() => {
  const n = document.getElementById("net");
  return !n.hidden && n.classList.contains("is-amber");
});

// Nine pictures kept, then the phone set to "Only when I open one" and three more added by another phone.
async function nineThenThree(page, nowMs) {
  const backend = await backendAt(nowMs);
  await nine(backend);
  await openDays(page, { backend, nowMs });
  await waitKind(page, "ready");
  await page.evaluate(() => localStorage.setItem("mat.tixFetch", "open"));
  await twelve(backend, { later: true });
  await page.evaluate(() => globalThis.__matTest.store.checkRev());
  await waitKind(page, "missing");
  return backend;
}

// The backend refuses the ticket reads of `ids` (the picture was removed, or comes back broken) until restored.
function refuse(backend, ids) {
  const real = backend.handle;
  backend.handle = async (body) => (body.action === "ticket" && ids.includes(body.args.id) ? { ok: false, error: "notFound", message: "test" } : real(body));
  return () => (backend.handle = real);
}
// No signal: every call fails as if the network were gone, and the store finds out.
async function noSignal(page, backend) {
  backend.failWith = "network";
  await page.evaluate(() => globalThis.__matTest.store.checkRev().catch(() => {}));
  await until(() => page.evaluate(() => globalThis.__matTest.store.state.online === false), "the phone knows it has no signal");
}
// WCAG contrast of two "rgb(r, g, b)" colours.
function contrast(a, b) {
  const lum = (c) => {
    const [r, g, bl] = c.match(/\d+/g).slice(0, 3).map((v) => {
      const x = Number(v) / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const noSideways = (page) => page.evaluate(() => {
  const over = [...document.querySelectorAll("#vDays .rdy, #vDays .rdy *, #vDays .brd, #net, #net *")].filter((n) => n.getClientRects().length && n.getBoundingClientRect().right > innerWidth + 0.5);
  return document.scrollingElement.scrollWidth <= innerWidth && document.getElementById("vDays").scrollWidth <= document.getElementById("vDays").clientWidth + 0.5 && over.length === 0;
});
// What a tap 20 px above and below the middle of `sel` lands on is still `sel` (44 px to touch).
const touch44 = (page, sel) => page.evaluate((s) => {
  const n = document.querySelector(s);
  const r = n.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  return [y - 20, y + 20].every((yy) => {
    const hit = document.elementFromPoint(x, yy);
    return !!hit && (hit === n || n.contains(hit));
  });
}, sel);
const boardLines = (page) => page.evaluate(() => {
  const q = (s) => {
    const n = document.querySelector("#vDays .brd " + s);
    return n && !n.hidden ? n.textContent : null;
  };
  return { small: q(".led-big small"), big: q(".led-big b"), l1: q(".led-1"), l2: q(".led-2") };
});

// Opens with the real worker, waits for green, Forgets this phone, then pastes the link back
// (beforePaste runs just before). From the paste on, each time the line turns green the page looks
// at once whether the worker is active and its offline copy really kept (window.__greens).
async function forgetThenPaste(page, beforePaste = () => {}) {
  const backend = await backendAt(WEEKS);
  await twelve(backend);
  await openDays(page, { backend, nowMs: WEEKS, shell: false });
  await until(() => page.evaluate(() => !!navigator.serviceWorker.controller), "the worker takes the page", 20000);
  await waitKind(page, "ready");
  await page.click("#youBtn");
  await atRest(page, "#you");
  await page.dispatchEvent("#setForget", "click");
  await page.dispatchEvent("#setForget", "click");
  await until(() => visible(page, "#gateGlass"), "the never-loaded screen", 10000);
  await atRest(page, "#you", { open: false, message: "Settings closed" });
  assert.deepEqual(await page.evaluate(async () => ({ regs: (await navigator.serviceWorker.getRegistrations()).length, shell: (await caches.keys()).some((n) => n.startsWith("mat-shell-")) })), { regs: 0, shell: false });
  await page.evaluate(() => {
    window.__greens = [];
    const l = document.querySelector("#vDays .rdy");
    let was = null;
    new MutationObserver(async () => {
      const k = l.dataset.kind || null;
      if (k === was) return;
      was = k;
      if (k !== "ready") return;
      const regs = await navigator.serviceWorker.getRegistrations();
      const kept = async (f) => !!(await caches.match(new URL(f, location.href).href));
      const shell = (await kept("./")) && (await kept("js/app.js")) && (await kept("icons/icon-512.png"));
      window.__greens.push({ active: regs.length === 1 && !!regs[0].active, shell });
    }).observe(l, { attributes: true, attributeFilter: ["data-kind", "hidden"] });
  });
  beforePaste();
  await page.fill("#keyPaste", "http://localhost:" + process.env.MAT_PORT + "/#k=" + KEY);
  await page.click("#keyGo");
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .tk").length > 0), "the trip is back", 10000);
  assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), true, "the page keeps its old controller all along: not proof of anything");
  return backend;
}

module.exports = [
  {
    name: "all well before the trip: nothing at the top of Days (no line, no trip check line, no strip, no foot under Book next), nothing flashes on a reload; the sheet still reads right",
    async run({ page }) {
      const backend = await backendAt(WEEKS);
      await twelve(backend);
      await recordKinds(page);
      await openDays(page, { backend, nowMs: WEEKS });
      await waitKind(page, "ready");
      // A reload, every picture kept: nothing said until IndexedDB has answered, then ready; the strip never shows.
      await page.reload();
      await waitKind(page, "ready");
      assert.deepEqual(await kinds(page), ["ready"], "nothing said before IndexedDB answered");
      assert.equal(await page.evaluate(() => window.__strip), 0, "the strip never showed");
      assert.equal(await visible(page, "#vDays .brd"), true, "the board shows Book next");
      assert.deepEqual(await calmTop(page), CALM);
      await shot(page, "calm-before");

      await openSheet(page);
      assert.equal(await page.evaluate(() => document.activeElement.id), "rdyDone");
      assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("rdy-open")), true);
      assert.equal(await text(page, "#rdy .sheet-top span"), "端末This phone");
      assert.equal(await text(page, "#rdyVerdict"), "Ready for no signal.");
      assert.deepEqual(await sheetRows(page), [
        "The trip on this phone",
        "Tickets all 12 pictures on this phone",
        "Here in Safari. Safari can clear a site it has not seen for a week, so open MAT now and then. The Home Screen app keeps its own copy: open it once with signal too.",
      ]);
      assert.equal(await visible(page, "#rdyGo"), false, "no key when ready");
      await page.keyboard.press("Escape");
      await sheetAtRest(page, false);
      assert.equal(await page.evaluate(() => document.activeElement.id), "youBtn", "focus back on what opened it");
      // The scrim closes it too.
      await openSheet(page);
      await page.mouse.click(200, 40);
      await sheetAtRest(page, false);
      assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("rdy-open")), false);
    },
  },
  {
    name: "all well on a trip day: nothing at the top of Days under the next stop's board, and no strip on Money",
    async run({ page }) {
      const backend = await backendAt(DAY12, { planner: false });
      await twelve(backend);
      await openDays(page, { backend, nowMs: DAY12 });
      await waitKind(page, "ready");
      assert.equal(await visible(page, "#vDays .brd"), true, "the board shows the next stop");
      assert.deepEqual(await calmTop(page), CALM);
      await shot(page, "calm-trip");
      await page.click('#nav button[data-tab="money"]');
      assert.equal(await visible(page, "#net"), false, "no strip on Money");
    },
  },
  {
    name: "three pictures missing weeks before: nothing at the top (the trip is weeks away); the sheet lists them, says the setting and has the key",
    async run({ page }) {
      await nineThenThree(page, WEEKS);
      assert.deepEqual(await calmTop(page), CALM);
      await openSheet(page);
      assert.equal(await text(page, "#rdyVerdict"), "Not ready for no signal yet.");
      assert.deepEqual(await sheetRows(page), [
        "The trip on this phone",
        "Tickets Thu Dec 10 · Asakusa hotel, booking Sat Dec 12 · Shibuya Sky Sun Dec 13 · Niseko lodge, booking 9 of 12 pictures on this phone",
        "Here in Safari. Safari can clear a site it has not seen for a week, so open MAT now and then. The Home Screen app keeps its own copy: open it once with signal too.",
        "Ticket pictures are set to “Only when I open one”. Change it in You, Ticket pictures.",
      ]);
      assert.equal(await text(page, "#rdyGo"), "取込Fetch now");
      await shot(page, "sheet-missing");
      // The key in the sheet fetches; the sheet redraws while open.
      await page.click("#rdyGo");
      await until(async () => (await text(page, "#rdyVerdict")) === "Ready for no signal.", "the sheet says ready");
      assert.equal(await visible(page, "#rdyGo"), false);
      await page.click("#rdyDone");
      await sheetAtRest(page, false);
      await waitKind(page, "ready");
    },
  },
  {
    name: "pictures missing on a trip day (a picture refused): the amber strip at the very top of Days and on Money, with its key; its words open the sheet; the 20-second check changes nothing; Try again fetches, then the strip goes",
    async run({ page }) {
      const backend = await backendAt(DAY12, { planner: false });
      const ids = await twelve(backend);
      const back = refuse(backend, [ids[0]]);
      await openDays(page, { backend, nowMs: DAY12 });
      await waitKind(page, "failed");
      await page.evaluate(() => document.getElementById("vDays").scrollTo(0, 0));
      await until(() => amberStrip(page), "the amber strip shows at scroll 0");
      assert.equal(await text(page, "#netWords"), "1 picture could not be fetched");
      assert.equal(await text(page, "#netKey"), "取込Try again");
      assert.equal(await page.getAttribute("#netKey", "aria-label"), "Try again: fetch 1 ticket picture");
      assert.equal(await colorOf(page, "#net"), AMBER);
      assert.deepEqual(await calmTop(page), { ...CALM, strip: true }, "the strip alone: no line on Days");
      assert.ok(await touch44(page, "#netKey"), "the key is 44 px to touch");
      await shot(page, "trip-strip-amber");
      // Its words open the sheet; Done gives focus back to them.
      await page.click("#netWords");
      await sheetAtRest(page);
      assert.equal(await text(page, "#rdyVerdict"), "Not ready for no signal yet.");
      await page.click("#rdyDone");
      await sheetAtRest(page, false);
      assert.equal(await page.evaluate(() => document.activeElement.id), "netWords");
      // On Money it says the same.
      await page.click('#nav button[data-tab="money"]');
      assert.equal(await amberStrip(page), true, "on Money the strip says it");
      assert.equal(await text(page, "#netWords"), "1 picture could not be fetched");
      await page.click('#nav button[data-tab="days"]');
      // The 20-second store check: the refused one is backing off, nothing is asked, and the strip and its focus stay as they are.
      await page.focus("#netKey");
      await page.evaluate(() => {
        const l = document.querySelector("#vDays .rdy");
        window.__kinds = [l.dataset.kind];
        window.__say = 0;
        window.__hid = 0;
        new MutationObserver(() => {
          const k = l.dataset.kind;
          if (window.__kinds[window.__kinds.length - 1] !== k) window.__kinds.push(k);
        }).observe(l, { attributes: true, attributeFilter: ["data-kind"] });
        new MutationObserver(() => window.__say++).observe(document.getElementById("rdySay"), { childList: true, characterData: true, subtree: true });
        new MutationObserver(() => document.getElementById("net").hidden && window.__hid++).observe(document.getElementById("net"), { attributes: true, attributeFilter: ["hidden"] });
      });
      const asked = backend.requests.filter((b) => b.action === "ticket").length;
      for (let i = 0; i < 3; i++) await advance(page, backend, 20000);
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await advance(page, backend, 100);
      assert.equal(backend.requests.filter((b) => b.action === "ticket").length, asked, "nothing asked while it backs off");
      assert.deepEqual(await kinds(page), ["failed"], "no fetching and back");
      assert.equal(await page.evaluate(() => window.__say), 0, "nothing said again");
      assert.equal(await page.evaluate(() => window.__hid), 0, "the strip never went");
      assert.equal(await page.evaluate(() => document.activeElement.id), "netKey", "focus stays on Try again");
      // Try again, the read held: the strip says it is fetching; released: it goes.
      back();
      const h = hold(backend);
      await page.click("#netKey");
      await until(async () => (await text(page, "#netWords")) === "Fetching 1 of 1 · Keep MAT open", "the strip says it is fetching");
      assert.equal(await page.evaluate(() => document.querySelector("#rdySay").textContent), "Fetching 1 ticket picture");
      h.release();
      h.restore();
      await waitKind(page, "ready");
      await until(async () => !(await visible(page, "#net")), "fetched: the strip goes");
      assert.equal(await page.evaluate(() => document.querySelector("#rdySay").textContent), "Ready for no signal");
      assert.deepEqual(await calmTop(page), CALM);
    },
  },
  {
    name: "“Only when I open one” on a trip day: no strip and nothing at the top (the person chose it); nothing fetches by itself; the You row says the setting",
    async run({ page }) {
      const backend = await backendAt(DAY12, { planner: false });
      await twelve(backend);
      await openDays(page, { backend, nowMs: DAY12, storage: { "mat.tixFetch": "open" } });
      await waitKind(page, "missing");
      await advance(page, backend, 2 * MIN);
      assert.equal(backend.requests.filter((b) => b.action === "ticket").length, 0, "nothing fetched by itself");
      assert.deepEqual(await calmTop(page), CALM);
      await page.click('#nav button[data-tab="money"]');
      assert.equal(await visible(page, "#net"), false, "no strip on Money either");
      await page.click("#youBtn");
      await expectText(page, "#setTixV", /Only when I open one/);
    },
  },
  {
    name: "two days before, not ready (“Only when I open one”): the board's face with the red line and no ×, no strip, a board closed today is back, the paper key fetches; then Book next with no foot",
    async run({ page }) {
      const backend = await backendAt(TWO);
      await nine(backend);
      await twelve(backend, { later: true });
      // A fresh phone set to "Only when I open one": all twelve missing; the board was closed earlier today.
      await openDays(page, { backend, nowMs: TWO, storage: { "mat.tixFetch": "open", "mat.board": "2026-12-08" } });
      await until(async () => (await boardLines(page)).l1 === "12 pictures not on this phone", "the board's face");
      assert.deepEqual(await boardLines(page), { small: "出発まで", big: "2日", l1: "12 pictures not on this phone", l2: "Set to “Only when I open one”" });
      assert.equal(await colorOf(page, "#vDays .brd .led-2"), RED);
      assert.ok(contrast(RED, "rgb(9, 8, 7)") >= 4.5, "the red line passes 4.5:1 on the board's black: " + contrast(RED, "rgb(9, 8, 7)").toFixed(2));
      assert.equal(await visible(page, "#vDays .brd-x"), false, "no ×");
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.board")), "2026-12-08", "nothing written to mat.board");
      assert.equal(await text(page, "#vDays .rdy .rdy-note"), "Each needs signal once. Fetch them now, on Wi‑Fi, and this phone works with no signal.");
      assert.equal(await text(page, "#rdyBigKey"), "取込Fetch all 12 now");
      assert.equal(await height(page, "#rdyBigKey"), 48);
      assert.deepEqual(await calmTop(page), { line: true, check: false, strip: false, foot: true }, "the face and its foot; no strip for “Only when I open one”");
      await shot(page, "two-days");
      // The sentence under the glass opens the sheet (fix round I4); Done gives focus back to it.
      assert.equal(await page.getAttribute("#rdyNote", "aria-label"), "Each needs signal once. Fetch them now, on Wi‑Fi, and this phone works with no signal. Details");
      await page.click("#rdyNote");
      await sheetAtRest(page);
      assert.equal(await text(page, "#rdyVerdict"), "Not ready for no signal yet.");
      assert.equal(await text(page, "#rdyGo"), "取込Fetch all 12 now");
      await page.click("#rdyDone");
      await sheetAtRest(page, false);
      assert.equal(await page.evaluate(() => document.activeElement.id), "rdyNote");

      const h = hold(backend);
      await page.click("#rdyBigKey");
      await until(async () => (await boardLines(page)).l1 === "Fetching 1 of 12", "the board says it is fetching");
      assert.equal((await boardLines(page)).l2, "Keep MAT open");
      assert.equal(await text(page, "#rdyBigKey"), "取込Fetching 1 of 12");
      assert.equal(await page.getAttribute("#rdyBigKey", "aria-disabled"), "true");
      assert.equal(await page.evaluate(() => document.activeElement.id), "rdyBigKey", "focus stays on the key");
      assert.equal(await visible(page, "#net"), false, "still no strip while it fetches");
      await shot(page, "two-days-fetching");
      // A second tap while it runs does nothing (dispatched: Playwright will not click an aria-disabled button).
      const askedBefore = h.asked.length;
      await page.dispatchEvent("#rdyBigKey", "click");
      assert.equal(h.asked.length, askedBefore, "no second pass");
      assert.equal((await boardLines(page)).l1, "Fetching 1 of 12");
      h.release();
      h.restore();
      await waitKind(page, "ready");
      assert.equal(await page.evaluate(() => document.querySelector("#rdySay").textContent), "Ready for no signal");
      // The board was closed today: it goes again, and nothing is left standing in its place.
      await until(async () => !(await visible(page, "#vDays .brd")), "the board closed for today again");
      assert.deepEqual(await calmTop(page), CALM);
      // Not closed: Book next is back, with no foot under it.
      await page.evaluate(() => localStorage.removeItem("mat.board"));
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await advance(page, backend, MIN);
      await until(async () => (await boardLines(page)).l1 === "Book next: Made-up pocket wifi", "Book next is back");
      assert.equal(await visible(page, "#vDays .brd-x"), true, "the × is back with it");
      assert.equal(await colorOf(page, "#vDays .brd .led-2"), GREEN);
      assert.deepEqual(await calmTop(page), CALM);
    },
  },
  {
    name: "two days before, every picture refused (On Wi‑Fi and mobile): the board's face and its paper key, and the amber strip too; Try again brings them and both go",
    async run({ page }) {
      const backend = await backendAt(TWO);
      const ids = await twelve(backend);
      const back = refuse(backend, ids);
      await openDays(page, { backend, nowMs: TWO });
      await waitKind(page, "failed");
      await until(async () => (await boardLines(page)).l1 === "12 pictures could not be fetched", "the board's face");
      assert.equal((await boardLines(page)).l2, "Try again on Wi‑Fi");
      assert.equal(await text(page, "#rdyBigKey"), "取込Try again");
      await until(() => amberStrip(page), "the amber strip");
      assert.equal(await text(page, "#netWords"), "12 pictures could not be fetched");
      assert.equal(await text(page, "#netKey"), "取込Try again");
      assert.deepEqual(await calmTop(page), { line: true, check: false, strip: true, foot: true });
      await shot(page, "two-days-strip");
      back();
      await page.click("#rdyBigKey");
      await waitKind(page, "ready");
      await until(async () => !(await visible(page, "#net")), "the strip goes");
      assert.equal(await visible(page, "#vDays .rdy"), false, "the face goes");
    },
  },
  {
    name: "three days before, not ready: Book next keeps the board, no face, no strip, nothing at the top",
    async run({ page }) {
      const backend = await backendAt(THREE);
      await twelve(backend);
      await openDays(page, { backend, nowMs: THREE, storage: { "mat.tixFetch": "open" } });
      await waitKind(page, "missing");
      assert.equal((await boardLines(page)).l1, "Book next: Made-up pocket wifi");
      assert.equal(await visible(page, "#rdyBigKey"), false);
      assert.equal(await visible(page, "#vDays .brd-x"), true);
      assert.deepEqual(await calmTop(page), CALM, "no strip earlier than two days before");
    },
  },
  {
    name: "two days before, the paper key meets a refused picture: could not be fetched; refused again it stays so; Try again works once it answers",
    async run({ page }) {
      const backend = await backendAt(TWO);
      const ids = await twelve(backend);
      await openDays(page, { backend, nowMs: TWO, storage: { "mat.tixFetch": "open" } });
      await waitKind(page, "missing");
      // Eleven reach the phone; the twelfth is refused.
      const back = refuse(backend, [ids[0]]);
      await page.click("#rdyBigKey");
      await waitKind(page, "failed");
      await until(async () => (await boardLines(page)).l1 === "1 picture could not be fetched", "the board says so");
      assert.equal(await text(page, "#rdyBigKey"), "取込Try again");
      assert.equal(await page.evaluate(() => document.querySelector("#rdySay").textContent), "1 picture could not be fetched");
      // Refused again: still failed, no toast, no alert, no sheet opened by itself.
      await page.click("#rdyBigKey");
      await waitKind(page, "failed");
      await atRest(page, "#rdy", { open: false });
      back();
      await page.click("#rdyBigKey");
      await waitKind(page, "ready");
    },
  },
  {
    name: "no signal, ready: the green strip on Days and on Money, no red ring; no signal with pictures missing: the red-ring sentence, in either setting",
    async run({ page }) {
      const backend = await backendAt(DAY12, { planner: false });
      await twelve(backend);
      await openDays(page, { backend, nowMs: DAY12 });
      await waitKind(page, "ready");
      await noSignal(page, backend);
      await waitKind(page, "ready-off");
      await expectText(page, "#net", "圏外No signal · everything is on this phone");
      assert.equal(await page.evaluate(() => document.getElementById("net").classList.contains("is-led")), true);
      const ring = await page.evaluate(() => {
        const b = getComputedStyle(document.getElementById("net"), "::before");
        return { border: b.borderTopWidth, bg: b.backgroundColor };
      });
      assert.deepEqual(ring, { border: "0px", bg: GREEN }, "a green lamp, not the red ring");
      assert.deepEqual(await calmTop(page), { ...CALM, strip: true }, "the strip alone: no line on Days");
      await shot(page, "nosignal-ready-strip");
      await page.click('#nav button[data-tab="money"]');
      await expectText(page, "#net", "圏外No signal · everything is on this phone");
      await page.click('#nav button[data-tab="days"]');

      // Signal back; another phone adds three pictures; this phone is set to fetch only when one is opened... then no signal.
      backend.failWith = null;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await until(() => page.evaluate(() => globalThis.__matTest.store.state.online !== false), "signal is back");
      await page.evaluate(() => localStorage.setItem("mat.tixFetch", "open"));
      await addPic(backend, { stop: SKY }, "Mo", 2, 41);
      await addPic(backend, { stop: SKY }, "Ajen", 2, 42);
      await addPic(backend, { stop: DINNER }, "", 2, 43);
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await waitKind(page, "missing");
      await noSignal(page, backend);
      await waitKind(page, "wait");
      await expectText(page, "#net", "No signal. 3 ticket pictures are not on this phone.");
      assert.equal(await page.evaluate(() => document.getElementById("net").classList.contains("is-led")), false, "the red ring as today");
      assert.equal(await visible(page, "#netKey"), false, "no key with no signal");
      await page.evaluate(() => localStorage.setItem("mat.tixFetch", "all"));
      await advance(page, backend, MIN);
      await expectText(page, "#net", "No signal. 3 ticket pictures are not on this phone.");
      await page.evaluate(() => document.getElementById("vDays").scrollTo(0, 0));
      await shot(page, "nosignal-missing-strip");
    },
  },
  {
    name: "issue #126: the newer plan can't be saved (mat.cache full, and IndexedDB refuses it too: #133): the phone shows 15:30 but is not ready, the amber strip says this phone holds an older plan; writes allowed again, ready by itself; reopened with no signal, 15:30 survives",
    async run({ page }) {
      const backend = await backendAt(DAY12, { planner: false });
      await twelve(backend);
      // Writes of mat.cache throw a quota error while the tab's switch is on (kept across reloads).
      await page.addInitScript(() => {
        const real = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (this === window.localStorage && k === "mat.cache" && window.sessionStorage.getItem("e2e.cacheFull") === "1") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
          return real.call(this, k, v);
        };
        // IndexedDB cannot take the plan either (issue #133: only then is it not ready).
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...a) {
          if (this.name === "plan" && window.sessionStorage.getItem("e2e.cacheFull") === "1") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
          return put.apply(this, a);
        };
      });
      const sky = '#rail .r[data-id="' + SKY + '"] .r-t';
      const cachedTime = () => page.evaluate((id) => JSON.parse(localStorage.getItem("mat.cache")).data.stops.find((x) => x.id === id).time, SKY);
      await openDays(page, { backend, nowMs: DAY12 });
      await waitKind(page, "ready");
      await expectText(page, sky, "14:00");
      // Another phone moves the stop; this phone's storage is full for mat.cache; a refresh.
      assert.equal((await as(backend, "updateStop", { id: SKY, patch: { time: "15:30" } }, "Mo")).ok, true);
      await page.evaluate(() => sessionStorage.setItem("e2e.cacheFull", "1"));
      await page.reload();
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .tk").length > 0), "the tickets draw");
      await expectText(page, sky, "15:30");
      assert.equal(await cachedTime(), "14:00", "the older offline copy is kept");
      await waitKind(page, "nokeep");
      await until(() => amberStrip(page), "the amber strip");
      await expectText(page, "#netWords", "This phone holds an older plan");
      assert.equal(await visible(page, "#netKey"), false, "no key");
      await openSheet(page);
      const rows = await sheetRows(page);
      assert.ok(rows.some((r) => r.includes("an older plan on this phone")), rows.join(" | "));
      await expectText(page, "#rdyVerdict", "Not ready for no signal yet.");
      assert.ok((await text(page, "#rdy")).includes("The newest plan couldn’t be saved on this phone"), "the sheet says why");
      await page.click("#rdyDone");
      await sheetAtRest(page, false);
      // Still full: the 20-second check tries again, and it stays so.
      await advance(page, backend, 21000);
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(await lineKind(page), "nokeep");
      // Writes allowed again: the next check keeps the newer plan, and the phone is ready by itself.
      await page.evaluate(() => sessionStorage.removeItem("e2e.cacheFull"));
      await advance(page, backend, 21000);
      await waitKind(page, "ready");
      assert.equal(await cachedTime(), "15:30");
      assert.equal(await amberStrip(page), false, "the strip goes");
      // Closed and reopened with the backend offline: 15:30, everything on this phone.
      backend.failWith = "network";
      await page.reload();
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .tk").length > 0), "the tickets draw");
      await until(() => page.evaluate(() => globalThis.__matTest.store.state.online === false), "the phone knows it has no signal", 10000);
      await expectText(page, sky, "15:30");
      await waitKind(page, "ready-off");
      await expectText(page, "#net", "圏外No signal · everything is on this phone");
    },
  },
  {
    name: "issue #126 review I1: the newer plan can't be saved (in either place, #133), MAT is closed, then opened with no signal: the older 14:00, and the strip says this phone holds an older plan (never the green line); signal and storage back: 15:30, ready",
    async run({ page }) {
      const backend = await backendAt(DAY12, { planner: false });
      await twelve(backend);
      await page.addInitScript(() => {
        const real = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (this === window.localStorage && k === "mat.cache" && window.sessionStorage.getItem("e2e.cacheFull") === "1") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
          return real.call(this, k, v);
        };
        // IndexedDB cannot take the plan either (issue #133: only then is it not ready).
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...a) {
          if (this.name === "plan" && window.sessionStorage.getItem("e2e.cacheFull") === "1") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
          return put.apply(this, a);
        };
      });
      const sky = '#rail .r[data-id="' + SKY + '"] .r-t';
      const tixDrawn = () => until(() => page.evaluate(() => document.querySelectorAll("#rail .tk").length > 0), "the tickets draw");
      await openDays(page, { backend, nowMs: DAY12 });
      await waitKind(page, "ready");
      // The stop moves to 15:30; this phone cannot save it; a refresh shows it, not ready.
      assert.equal((await as(backend, "updateStop", { id: SKY, patch: { time: "15:30" } }, "Mo")).ok, true);
      await page.evaluate(() => sessionStorage.setItem("e2e.cacheFull", "1"));
      await page.reload();
      await tixDrawn();
      await expectText(page, sky, "15:30");
      await waitKind(page, "nokeep");
      assert.notEqual(await page.evaluate(() => localStorage.getItem("mat.cacheStale")), null, "the failed revision is marked");
      // Closed, and opened again with no signal (storage still full).
      backend.failWith = "network";
      await page.reload();
      await tixDrawn();
      await until(() => page.evaluate(() => globalThis.__matTest.store.state.online === false), "the phone knows it has no signal", 10000);
      await expectText(page, sky, "14:00");
      await waitKind(page, "nokeep");
      await expectText(page, "#net", "No signal. This phone holds an older plan.");
      assert.equal(await page.evaluate(() => document.getElementById("net").classList.contains("is-led")), false, "never the green line");
      // The 20-second check changes nothing while there is no signal.
      await advance(page, backend, 21000);
      assert.equal(await lineKind(page), "nokeep");
      await openSheet(page);
      await expectText(page, "#rdyVerdict", "Not ready for no signal yet.");
      assert.ok((await sheetRows(page)).some((r) => r.includes("an older plan on this phone")));
      await page.click("#rdyDone");
      await sheetAtRest(page, false);
      // Signal and storage back: the newer plan, saved; ready, and the mark gone.
      await page.evaluate(() => sessionStorage.removeItem("e2e.cacheFull"));
      backend.failWith = null;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await expectText(page, sky, "15:30");
      await waitKind(page, "ready");
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.cacheStale")), null);
    },
  },
  {
    name: "issue #133: the plan doesn't fit in localStorage: kept whole in IndexedDB, Ready (no amber strip); after a restart with no signal it opens with the newest plan; once it fits again it goes back and the IndexedDB copy goes; Forget leaves nothing of it",
    async run({ page }) {
      const backend = await backendAt(DAY12, { planner: false });
      await twelve(backend);
      // Writes of mat.cache throw a quota error while the tab's switch is on (kept across reloads); IndexedDB works.
      await page.addInitScript(() => {
        const real = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (this === window.localStorage && k === "mat.cache" && window.sessionStorage.getItem("e2e.cacheFull") === "1") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
          return real.call(this, k, v);
        };
      });
      const sky = '#rail .r[data-id="' + SKY + '"] .r-t';
      const tixDrawn = () => until(() => page.evaluate(() => document.querySelectorAll("#rail .tk").length > 0), "the tickets draw");
      // The plan IndexedDB holds (its stop's time), or null; never makes the database when there is none.
      const idbTime = () => page.evaluate(async (id) => {
        const names = (await indexedDB.databases()).map((d) => d.name);
        if (!names.includes("mat-plan")) return null;
        return new Promise((res) => {
          const r = indexedDB.open("mat-plan");
          r.onerror = () => res(null);
          r.onsuccess = () => {
            const db = r.result;
            if (!db.objectStoreNames.contains("plan")) {
              db.close();
              res(null);
              return;
            }
            const g = db.transaction("plan").objectStore("plan").get("plan");
            g.onsuccess = () => {
              db.close();
              res(g.result && typeof g.result.text === "string" ? JSON.parse(g.result.text).data.stops.find((x) => x.id === id).time : null);
            };
            g.onerror = () => {
              db.close();
              res(null);
            };
          };
        });
      }, SKY);
      const local = () => page.evaluate(() => ({ cache: localStorage.getItem("mat.cache") !== null, mark: JSON.parse(localStorage.getItem("mat.cacheIn")), stale: localStorage.getItem("mat.cacheStale") }));
      await openDays(page, { backend, nowMs: DAY12 });
      await waitKind(page, "ready");
      await expectText(page, sky, "14:00");
      assert.equal(await idbTime(), null, "a plan that fits never goes to IndexedDB");
      // Another phone moves the stop; this phone's localStorage cannot take the plan; a refresh.
      assert.equal((await as(backend, "updateStop", { id: SKY, patch: { time: "15:30" } }, "Mo")).ok, true);
      await page.evaluate(() => sessionStorage.setItem("e2e.cacheFull", "1"));
      await page.reload();
      await tixDrawn();
      await expectText(page, sky, "15:30");
      await until(async () => (await local()).mark !== null, "the mark says the plan is in IndexedDB");
      const rev = await page.evaluate(() => globalThis.__matTest.store.state.rev);
      assert.deepEqual(await local(), { cache: false, mark: { in: "idb", rev }, stale: null }, "the older localStorage copy is gone");
      assert.equal(await idbTime(), "15:30");
      await waitKind(page, "ready");
      assert.equal(await amberStrip(page), false, "no amber strip");
      await openSheet(page);
      await expectText(page, "#rdyVerdict", "Ready for no signal.");
      await page.click("#rdyDone");
      await sheetAtRest(page, false);
      // Closed, and opened again with no signal: the newest plan, everything on this phone.
      backend.failWith = "network";
      await page.reload();
      await tixDrawn();
      await until(() => page.evaluate(() => globalThis.__matTest.store.state.online === false), "the phone knows it has no signal", 10000);
      await expectText(page, sky, "15:30");
      await waitKind(page, "ready-off");
      await expectText(page, "#net", "圏外No signal · everything is on this phone");
      // Signal back and localStorage has room again: the next save (a newer plan) goes back there, the mark and the IndexedDB copy go.
      await page.evaluate(() => sessionStorage.removeItem("e2e.cacheFull"));
      backend.failWith = null;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      assert.equal((await as(backend, "updateStop", { id: SKY, patch: { time: "15:45" } }, "Mo")).ok, true);
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await expectText(page, sky, "15:45");
      await until(async () => (await local()).cache, "the plan is back in localStorage");
      assert.equal(await page.evaluate((id) => JSON.parse(localStorage.getItem("mat.cache")).data.stops.find((x) => x.id === id).time, SKY), "15:45");
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal((await local()).mark, null);
      assert.equal(await idbTime(), null, "the IndexedDB copy is removed");
      await waitKind(page, "ready");
      // Full again, kept in IndexedDB again; then Forget this phone: nothing of the plan is left.
      assert.equal((await as(backend, "updateStop", { id: SKY, patch: { time: "16:00" } }, "Mo")).ok, true);
      await page.evaluate(() => sessionStorage.setItem("e2e.cacheFull", "1"));
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await until(async () => (await idbTime()) === "16:00", "kept in IndexedDB again");
      await page.click("#youBtn");
      await atRest(page, "#you");
      await page.dispatchEvent("#setForget", "click");
      await page.dispatchEvent("#setForget", "click");
      await until(() => visible(page, "#gate"), "the no-key screen shows");
      await atRest(page, "#you", { open: false, message: "Settings closed" });
      assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("mat."))), []);
      assert.deepEqual(await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).filter((n) => n === "mat-plan")), [], "the plan's database is deleted");
    },
  },
  {
    name: "the × closes the board; nothing is left standing in its place",
    async run({ page }) {
      const backend = await backendAt(WEEKS);
      await twelve(backend);
      await openDays(page, { backend, nowMs: WEEKS });
      await waitKind(page, "ready");
      await page.click("#vDays .brd-x");
      await until(async () => !(await visible(page, "#vDays .brd")), "the board folds away");
      assert.deepEqual(await calmTop(page), CALM);
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.board")), "2026-11-22");
      assert.deepEqual(await page.evaluate(() => [...document.getElementById("vDays").children].filter((n) => !n.hidden).map((n) => n.className.split(" ")[0])), ["bar", "rail"]);
    },
  },
  {
    name: "no worker yet: setting up, and nothing said on Days or in the strip",
    async run({ page }) {
      const backend = await backendAt(WEEKS);
      await twelve(backend);
      await openDays(page, { backend, nowMs: WEEKS, shell: false });
      await waitKind(page, "setup");
      assert.deepEqual(await calmTop(page), CALM);
    },
  },
  {
    name: "a first visit with the real worker: ready once the worker takes the page",
    serviceWorkers: "allow",
    async run({ page }) {
      const backend = await backendAt(WEEKS);
      await twelve(backend);
      await openDays(page, { backend, nowMs: WEEKS, shell: false });
      await until(() => page.evaluate(() => !!navigator.serviceWorker.controller), "the worker takes the page", 20000);
      await waitKind(page, "ready");
    },
  },
  {
    name: "Forget this phone, then a pasted link: ready only once the worker is back and its offline copy kept again (fix round C1)",
    serviceWorkers: "allow",
    async run({ page }) {
      const backend = await forgetThenPaste(page);
      await waitKind(page, "ready", 20000);
      await until(() => page.evaluate(() => window.__greens.length > 0), "the look at green has answered");
      assert.deepEqual(await page.evaluate(() => window.__greens), [{ active: true, shell: true }], "ready only once the worker is back and its offline copy is kept again");
      void backend;
    },
  },
  {
    name: "Forget this phone, then a pasted link on weak signal: a shell file does not come, so not ready; retries back off (1, 2, 4 minutes); once the file comes the copy is kept, then ready (fix round C1)",
    serviceWorkers: "allow",
    async run({ page, context }) {
      // One shell file cannot be fetched while the worker refills its copy.
      let blocked = false;
      let aborted = 0;
      await context.route("**/icons/icon-512.png", (route) => {
        if (!blocked) return route.continue();
        aborted++;
        return route.abort();
      });
      const backend = await forgetThenPaste(page, () => (blocked = true));
      await until(() => aborted > 0, "the refill asked for the blocked file", 20000);
      await waitKind(page, "setup", 20000);
      // The failed refill leaves no empty copy behind.
      await until(() => page.evaluate(async () => !(await caches.keys()).some((n) => n.startsWith("mat-shell-"))), "no empty mat-shell- cache is left", 10000);
      const failures = () => page.evaluate(() => globalThis.__matTest.ready.refillState().failures);
      await until(async () => (await failures()) === 1, "the failed refill is counted");
      assert.equal(await lineKind(page), "setup", "not ready while the copy is not kept");
      assert.deepEqual(await page.evaluate(() => window.__greens), []);
      // Roaming: the tries back off. The first comes a minute later, the next two minutes after that.
      await advance(page, backend, 60000);
      await until(async () => aborted >= 2 && (await failures()) === 2, "the first retry, a minute later, fails too", 10000);
      await advance(page, backend, 60000);
      await until(() => page.evaluate(() => globalThis.__matTest.ready.refillState().wait === 1), "a minute of the two-minute wait has passed");
      assert.equal(aborted, 2, "no try a minute later");
      await advance(page, backend, 60000);
      await until(async () => aborted >= 3 && (await failures()) === 3, "the next try, two minutes after the last", 10000);
      assert.equal(await lineKind(page), "setup");
      // The file answers again: after the four-minute wait the copy is kept, and the phone is ready.
      blocked = false;
      for (let m = 0; m < 3; m++) await advance(page, backend, 60000);
      assert.equal(await lineKind(page), "setup", "still waiting out the back-off");
      await advance(page, backend, 60000);
      await until(async () => (await lineKind(page)) === "ready", "ready after the back-off's try", 15000);
      assert.deepEqual(await page.evaluate(() => globalThis.__matTest.ready.refillState()), { failures: 0, wait: 0, stopped: false }, "reset by the success");
      await until(() => page.evaluate(() => window.__greens.length > 0), "the look at green has answered");
      assert.deepEqual(await page.evaluate(() => window.__greens), [{ active: true, shell: true }]);
    },
  },
  {
    name: "never loaded, the Home Screen app: the board's glass reads 調整中 over the paper",
    async run({ page }) {
      await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true, configurable: true }));
      await open(page, { nowMs: WEEKS, key: null });
      await until(() => visible(page, "#gateGlass"), "the glass shows");
      assert.equal(await text(page, "#gateGlass"), "調整中Not set up yetNeeds your link and signal, once");
      assert.equal(await page.getAttribute("#gateGlass b", "aria-hidden"), "true");
      assert.equal(await text(page, "#gate p"), "Nothing of the trip is in this app yet. The Home Screen app keeps its own copy, apart from Safari. Find the email with your own MAT link, press and hold the link, tap Copy Link, then paste it here.");
      assert.equal(await text(page, "#gateNote"), "With signal it fetches the trip and every ticket picture, once. No signal? Paste anyway: it keeps the link and opens by itself when signal is back.");
      assert.equal(await page.evaluate(() => document.body.innerText.includes("opens by itself")), true); // true since issue 85
      assert.equal(await height(page, "#gateGlass"), 60);
      await shot(page, "gate-home");
    },
  },
  {
    name: "never loaded, Safari: the glass and Safari's paper; a refused key has no glass",
    async run({ page }) {
      const backend = await open(page, { nowMs: WEEKS, key: null });
      await until(() => visible(page, "#gateGlass"), "the glass shows");
      assert.equal(await text(page, "#gate p"), "Nothing of the trip is on this phone yet. Open your MAT link from your email again, or paste it here.");
      await shot(page, "gate-safari");
      await page.fill("#keyPaste", "wrong-key-0000");
      await page.click("#keyGo");
      await expectText(page, "#gate p", "That trip link didn’t work. Ask for the current one.");
      assert.equal(await visible(page, "#gateGlass"), false);
      assert.equal(await visible(page, "#gateNote"), false);
      void backend;
    },
  },
  {
    name: "320 px, a trip day with a picture refused: the amber strip fits, its key 44 px to touch, nothing off the side",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      const backend = await backendAt(DAY12, { planner: false });
      const ids = await twelve(backend);
      refuse(backend, [ids[0]]);
      await openDays(page, { backend, nowMs: DAY12 });
      await waitKind(page, "failed");
      await until(() => amberStrip(page), "the amber strip");
      assert.ok(await noSideways(page), "nothing off the side");
      assert.ok(await touch44(page, "#netKey"), "the key is 44 px to touch");
      await shot(page, "strip-320");
    },
  },
  {
    name: "320 px, two days before: the board's face and the paper key fit",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      const backend = await backendAt(TWO);
      await twelve(backend);
      await openDays(page, { backend, nowMs: TWO, storage: { "mat.tixFetch": "open" } });
      await until(async () => (await boardLines(page)).l1 === "12 pictures not on this phone", "the board's face");
      assert.ok(await noSideways(page), "nothing off the side");
      await shot(page, "two-days-320");
      await page.click("#rdyBigKey");
      await waitKind(page, "ready");
      assert.ok(await noSideways(page));
      assert.deepEqual(await calmTop(page), CALM);
    },
  },
  {
    name: "sideways, a trip day with a picture refused: the amber strip, its key 44 px to touch, nothing off the side",
    viewport: { width: 844, height: 390 },
    async run({ page }) {
      const backend = await backendAt(DAY12, { planner: false });
      const ids = await twelve(backend);
      refuse(backend, [ids[0]]);
      await openDays(page, { backend, nowMs: DAY12 });
      await waitKind(page, "failed");
      await until(() => amberStrip(page), "the amber strip");
      assert.ok(await touch44(page, "#netKey"));
      assert.ok(await noSideways(page));
      await shot(page, "sideways");
    },
  },
  {
    name: "two panes on a computer: the board's face is in the Days pane under the board; its sheet opens in that pane",
    viewport: { width: 1440, height: 900 },
    mobile: false,
    async run({ page }) {
      const backend = await backendAt(TWO);
      await twelve(backend);
      await openDays(page, { backend, nowMs: TWO, storage: { "mat.tixFetch": "open" } });
      await until(async () => (await boardLines(page)).l1 === "12 pictures not on this phone", "the board's face");
      const box = await page.evaluate(() => {
        const r = (s) => document.querySelector(s).getBoundingClientRect();
        return { line: r("#vDays .rdy"), brd: r("#vDays .brd"), days: r("#vDays") };
      });
      assert.ok(box.line.left >= box.days.left && box.line.right <= box.days.right, "inside the Days pane");
      assert.ok(Math.abs(box.line.top - box.brd.bottom) < 1.5, "right under the board");
      assert.ok(await noSideways(page));
      await shot(page, "wide");
      await page.click("#rdyNote");
      await sheetAtRest(page);
      const sh = await page.evaluate(() => document.getElementById("rdy").getBoundingClientRect().right);
      assert.ok(sh <= box.days.right + 1, "the sheet stands over the Days pane");
    },
  },
  {
    name: "You row This phone, ready: reads Ready with the green lamp (no is-not); a tap closes You and opens the sheet with focus on Done, which gives focus back to the You key; the sheet says what the strip's way in says",
    async run({ page }) {
      const backend = await backendAt(WEEKS);
      await twelve(backend);
      await openDays(page, { backend, nowMs: WEEKS });
      await waitKind(page, "ready");
      await openSheet(page);
      const fromStrip = [await text(page, "#rdyVerdict"), await sheetRows(page)];
      await page.click("#rdyDone");
      await sheetAtRest(page, false);

      await page.click("#youBtn");
      await atRest(page, "#you");
      assert.equal(await visible(page, "#setPhone"), true);
      assert.equal(await text(page, "#setPhone"), "端末This phoneWorks with no signal: the trip and all 12 ticketsReady");
      assert.equal(await page.evaluate(() => document.getElementById("setPhone").classList.contains("is-not")), false);
      assert.ok(await touch44(page, "#setPhone"), "44 px to touch");
      await shot(page, "you-row-ready");
      await page.click("#setPhone");
      await atRest(page, "#you", { open: false, message: "You closes" });
      await sheetAtRest(page);
      assert.equal(await page.evaluate(() => document.activeElement.id), "rdyDone");
      assert.deepEqual([await text(page, "#rdyVerdict"), await sheetRows(page)], fromStrip, "the sheet opened from You says the same");
      await page.click("#rdyDone");
      await sheetAtRest(page, false);
      assert.equal(await page.evaluate(() => document.activeElement.id), "youBtn");
    },
  },
  {
    name: "You row This phone, pictures to fetch (“Only when I open one”): reads 3 to fetch in amber with is-not; Fetch now in the sheet, and You opened again reads Ready; the row follows a change while You is open",
    async run({ page }) {
      const backend = await nineThenThree(page, WEEKS);
      await page.click("#youBtn");
      await atRest(page, "#you");
      assert.equal(await text(page, "#setPhone"), "端末This phone3 pictures are not on this phone yet3 to fetch");
      assert.equal(await page.evaluate(() => document.getElementById("setPhone").classList.contains("is-not")), true);
      assert.equal(await colorOf(page, "#setPhoneV"), AMBER);
      await shot(page, "you-row-missing");
      const reads = () => backend.requests.filter((b) => b.action === "ticket").length;
      const before = reads();
      await page.click("#setPhone");
      await atRest(page, "#you", { open: false, message: "You closes" });
      await sheetAtRest(page);
      assert.equal(reads(), before, "the row fetched nothing");
      await page.click("#rdyGo");
      await until(async () => (await text(page, "#rdyVerdict")) === "Ready for no signal.", "the sheet says ready");
      await page.click("#rdyDone");
      await sheetAtRest(page, false);
      await page.click("#youBtn");
      await atRest(page, "#you");
      await expectText(page, "#setPhoneV", "Ready");
      assert.equal(await page.evaluate(() => document.getElementById("setPhone").classList.contains("is-not")), false);
      assert.notEqual(await colorOf(page, "#setPhoneV"), AMBER, "no longer amber");

      // While You stays open: another picture arrives, and the row changes without closing You.
      await addPic(backend, { stop: MEIJI }, "", 2, 61);
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await expectText(page, "#setPhoneV", /to fetch/);
      assert.equal(await page.evaluate(() => document.getElementById("you").classList.contains("is-open")), true, "You stayed open");
    },
  },
  {
    name: "You row This phone: no row before the trip has loaded (no key)",
    async run({ page }) {
      await open(page, { nowMs: WEEKS, key: null });
      await until(() => visible(page, "#gateGlass"), "the glass shows");
      assert.equal(await page.evaluate(() => document.getElementById("setPhone").hidden), true);
    },
  },
  {
    name: "320 px, You row This phone with pictures to fetch: label and value do not overlap, nothing off the side, 44 px to touch",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      await nineThenThree(page, WEEKS);
      await page.click("#youBtn");
      await atRest(page, "#you");
      await page.evaluate(() => document.getElementById("setPhone").scrollIntoView({ block: "center" }));
      const r = await page.evaluate(() => {
        const box = (s) => document.querySelector(s).getBoundingClientRect();
        const row = box("#setPhone");
        const label = box("#setPhone .set-bulk-l");
        const small = box("#setPhoneS");
        const value = box("#setPhoneV");
        const apart = (a, b) => a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
        return { overlap: !apart(label, value) || !apart(small, value), inside: value.right <= row.right + 0.5 && small.right <= row.right + 0.5 && row.right <= innerWidth + 0.5, h: row.height };
      });
      assert.equal(r.overlap, false, "label and value apart");
      assert.equal(r.inside, true, "nothing off the side");
      assert.ok(r.h >= 44, "44 px to touch");
      await shot(page, "you-row-320");
    },
  },
];
