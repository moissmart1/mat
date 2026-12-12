// The owner's trip check (issue 86): the row in You with its count, the sheet
// it opens, and what each row opens. Owner's phone only: the first person, on
// their own link. Since version 50 (2A) there is no line on Days: only the
// strip (#98 C) stands at the top of Days.
// The plan is tests/fixtures/plan.json over the seed; the clock is 13:20 on
// Sat Dec 12 in Japan (the trip: Dec 10 to 20). Every name and place is made
// up. On that day the plan is missing 8 things:
//   Dec 12  Asakusa hotel: no booking          (stay-booking:planstay0001)
//   Dec 12  Lunch in Harajuku, 12:30: no place (place:planstop1202)
//   Dec 12  Shibuya Sky, 14:00: no ticket      (ticket:planstop1203)
//   Dec 12  Dinner, 19:00: no place            (place:planstop1204)
//   Dec 12  Buy gloves: no place               (place:planstop1205)
//   Dec 13  Niseko lodge: no Japanese name     (stay-jp:planstay0002)
//   Dec 13  Niseko lodge: no booking           (stay-booking:planstay0002)
//   Dec 16  four nights with no stay           (night:2037-12-16)
// Pictures of the built screens are taken only when MAT_CHECK_SHOTS names a
// folder (390 x 844 and 320 x 700 at device scale 2, invented data).
//
// The roll call (issue 96): the owner's sheet also shows who has pressed the
// book's first stamp (stamp zero, version 51) and whose phone said it is ready
// for no signal. The cases of part 1 open the others' links first (everyoneOpened);
// none of them looks at the roll call, so they need no stamp.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { WITH_PLAN: SHARED_PLAN, NOON12, makeBackend, ownKey, open, advance, until, atRest, text, expectText, visible } = require("./helpers.cjs");
const { png } = require("./pictures.cjs");

// Since 2026-11-28 only a fixed-time stop is asked for a place: the three
// place-less stops of the shared plan are made fixed here (each with a
// reference, so none of them also asks for a ticket).
// Mika, owed money on the seed, has an e-Transfer address, so the list has
// no "owed with no address" line (#166) but in the case about it.
const WITH_PLAN = { ...SHARED_PLAN, people: { Mika: { etransfer: "mika@example.test" } }, stops: SHARED_PLAN.stops.map((x) => (["planstop1202", "planstop1204", "planstop1205"].includes(x.id) ? { ...x, fixed: true, tkRef: "MADE-UP-0" } : x)) };

const KEY = "test-key";
const D12 = "2037-12-12";
const SKY = "planstop1203";
const LUNCH = "planstop1202";
const INN = "planstay0001";
const LODGE = "planstay0002";
const EIGHT = ["stay-booking:" + INN, "place:" + LUNCH, "ticket:" + SKY, "place:planstop1204", "place:planstop1205", "stay-jp:" + LODGE, "stay-booking:" + LODGE, "night:2037-12-16"];

const SHOTS = process.env.MAT_CHECK_SHOTS || "";
// A picture at device scale 2 of the viewport the case runs in.
const scaled = new WeakMap(); // page -> its protocol session, with the override on
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  // Once per page, at the page's own size, and left on (clearing it would size the page to the window).
  if (!scaled.has(page)) {
    const session = await page.context().newCDPSession(page);
    scaled.set(page, session);
    const size = page.viewportSize();
    await session.send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: 2, mobile: true });
  }
  const cdp = scaled.get(page);
  await page.evaluate(() => document.fonts && document.fonts.ready);
  // Through the protocol, so the picture is at the override's device scale (page.screenshot would be at 1).
  const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 90 });
  fs.writeFileSync(path.join(SHOTS, name + ".jpg"), Buffer.from(data, "base64"));
}

const asOwner = { seed: WITH_PLAN, own: "Mika", tab: "days" };

// A backend on which Aron and Tess have each opened MAT once on their own
// link (as a phone's first load would): nobody needs a nudge.
async function everyoneOpened(seed = WITH_PLAN, nowMs = NOON12) {
  const backend = makeBackend(seed, { now: nowMs });
  for (const name of ["Aron", "Tess"]) {
    const r = await backend.fake({ key: ownKey(backend, name), action: "load", args: {} });
    assert.equal(r.ok, true, r.message);
  }
  return backend;
}

// The owner's phone on the plan; the tickets have drawn.
async function owner(page, over = {}) {
  const backend = await open(page, { ...asOwner, backend: over.backend || (await everyoneOpened(over.seed || WITH_PLAN)), ...over });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
  return backend;
}
// "This phone" has decided what it says (its sheet carries the kind even while closed).
const thisPhone = (page) => until(() => page.evaluate(() => { const n = document.getElementById("rdy"); return !!n && !!n.dataset.kind; }), "This phone has decided");
const rowIds = (page) => page.evaluate(() => [...document.querySelectorAll("#ckRows .ck-r")].map((r) => r.dataset.id));
const focusId = (page) => page.evaluate(() => document.activeElement && document.activeElement.id);
// The way in: You, Trip check.
const openSheet = async (page) => {
  await page.click("#youBtn");
  await atRest(page, "#you");
  await page.click("#setCheck");
  await atRest(page, "#you", { open: false });
  await atRest(page, "#check");
};
// What You's row says (You is opened and closed again).
const youCount = async (page) => {
  await page.click("#youBtn");
  await atRest(page, "#you");
  const v = await text(page, "#setCheckV");
  await page.click("#youDone");
  await atRest(page, "#you", { open: false });
  return v;
};
const waitCount = (page, want) => until(async () => (await youCount(page)) === want, "You's row says " + want);
// Nothing of the trip check on Days.
const noLine = (page) => page.evaluate(() => !document.getElementById("ckLine") && document.querySelectorAll("#vDays .ck-line").length === 0);
const closeSheet = async (page) => {
  await page.click("#ckDone");
  await atRest(page, "#check", { open: false });
};
const isOpen = (page, id) => page.evaluate((i) => { const el = document.getElementById(i); return !!el && el.classList.contains("is-open"); }, id);
const tk = (date) => '#rail .pg[data-date="' + date + '"]';

const cases = [];

cases.push({
  name: "the owner's phone: no line on Days, only the strip; You's row says 8 missing",
  async run({ page }) {
    await owner(page);
    await thisPhone(page);
    assert.equal(await noLine(page), true, "no trip check line on Days");
    assert.deepEqual(await page.evaluate(() => [...document.querySelector("#vDays").children].filter((n) => !n.hidden).map((n) => (n.classList.contains("brd-wrap") ? "strip" : n.id === "rail" ? "rail" : n.className.split(" ")[0]))), ["bar", "strip", "rail"]);
    assert.equal(await youCount(page), "8 missing");
  },
});

// A friend on their own link; Mika on the shared link (not a personal one): one phone each, on the owner's trip.
for (const who of ["Aron", null]) {
  cases.push({
    name: (who ? "a friend's phone (" + who + ")" : "the shared link, even as Mika") + ": none of the trip check, not a word of it",
    async run({ page }) {
      const backend = await everyoneOpened(WITH_PLAN);
      await open(page, { seed: WITH_PLAN, backend, tab: "days", ...(who ? { own: who } : { key: KEY, me: "Mika" }) });
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
      await thisPhone(page);
      assert.equal(await page.evaluate(() => ["ckLine", "check", "ckScrim", "ckRows"].map((id) => document.getElementById(id))).then((n) => n.every((x) => x === null)), true, "nothing of it in the page");
      // .ck is also the reservation pad's paper: the booking sheet, the papers sheet and a meal's slip (#meal) wear it.
      assert.equal(await page.evaluate(() => document.querySelectorAll(".ck-line, .ck:not(#bks):not(#papers):not(#meal)").length), 0);
      assert.equal(await page.evaluate(() => /Trip check|点検/.test(document.body.innerText)), false, "no word of it");
    },
  });
}

cases.push({
  name: "You's Trip check opens the sheet; Done, Escape and the scrim close it; focus goes back to the You key",
  async run({ page }) {
    await owner(page);
    await openSheet(page);
    assert.equal(await focusId(page), "ckDone", "focus moves into the sheet");
    assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("check-open")), true);
    assert.equal(await page.getAttribute("#check", "role"), "dialog");
    assert.equal(await page.getAttribute("#check", "aria-modal"), "true");
    assert.equal(await page.getAttribute("#check", "aria-label"), "Trip check");
    assert.equal(await page.evaluate(() => document.getElementById("check").inert), false);
    await expectText(page, "#check .sheet-top", "点検表Trip checkDone");
    await expectText(page, "#ckMissT", "Still missing: 8");
    await expectText(page, "#ckMissH em", "by date · tap to fix");
    assert.deepEqual(await rowIds(page), EIGHT);
    await expectText(page, "#check .ck-foot", "Read from the trip as this phone holds it. A stay’s nights, Japanese name and address are typed in the Google Sheet, on the Stays tab.Open the Sheet ↗");
    assert.equal(await page.getAttribute("#ckSheet", "href"), "https://example.test/sheet");
    assert.equal(await page.getAttribute("#ckSheet", "target"), "_blank");
    assert.equal(await page.getAttribute("#ckSheet", "rel"), "noopener");
    // Tab order: Done, the rows in order, the link.
    const order = [];
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("Tab");
      order.push(await page.evaluate(() => { const a = document.activeElement; return a.id || a.dataset.id || a.tagName; }));
    }
    assert.deepEqual(order.slice(0, 9), [...EIGHT, "ckSheet"], "rows in order, then the link");
    // Done.
    await page.click("#ckDone");
    await atRest(page, "#check", { open: false });
    assert.equal(await focusId(page), "youBtn", "Done gives focus back to the You key");
    assert.equal(await page.evaluate(() => document.getElementById("check").inert), true);
    assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("check-open")), false);
    // Escape.
    await openSheet(page);
    await page.keyboard.press("Escape");
    await atRest(page, "#check", { open: false });
    assert.equal(await focusId(page), "youBtn", "Escape too");
    // The scrim.
    await openSheet(page);
    await page.mouse.click(195, 40);
    await atRest(page, "#check", { open: false });
    assert.equal(await focusId(page), "youBtn", "and the scrim");
  },
});

cases.push({
  name: "each kind of row opens its thing: the stop sheet, Edit stay, the hotel card, the day",
  async run({ page }) {
    await owner(page);
    const tap = async (id) => {
      await openSheet(page);
      await page.click('#ckRows .ck-r[data-id="' + id + '"]');
      await atRest(page, "#check", { open: false });
      assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("check-open")), false);
    };
    // A ticket (and a place): the stop sheet, on that stop.
    await tap("ticket:" + SKY);
    await atRest(page, "#stop");
    assert.equal(await page.inputValue("#stWhat"), "Shibuya Sky");
    await page.click("#stDone");
    await atRest(page, "#stop", { open: false });
    await tap("place:" + LUNCH);
    await atRest(page, "#stop");
    assert.equal(await page.inputValue("#stWhat"), "Lunch in Harajuku");
    await page.click("#stDone");
    await atRest(page, "#stop", { open: false });
    // A booking: Edit stay.
    await tap("stay-booking:" + INN);
    await atRest(page, "#staySheet");
    await expectText(page, "#syDay b", "Asakusa hotel");
    assert.equal(await page.evaluate(() => document.getElementById("stay").classList.contains("is-open")), false);
    await page.click("#syDone");
    await atRest(page, "#staySheet", { open: false });
    // After Edit stay closes the hotel card opens, as it does today.
    await atRest(page, "#stay");
    await page.click("#stayDone");
    await atRest(page, "#stay", { open: false });
    // A Japanese name: the hotel card.
    await tap("stay-jp:" + LODGE);
    await atRest(page, "#stay");
    await expectText(page, "#stay .sy-name", "Niseko lodge");
    await page.click("#stayDone");
    await atRest(page, "#stay", { open: false });
    // Nights with no stay: that day, on Days.
    await tap("night:2037-12-16");
    await until(() => page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return r.left >= -1 && r.left < 60; }, tk("2037-12-16")), "Dec 16's ticket is the one in view");
    assert.deepEqual(await page.evaluate(() => ["stop", "staySheet", "stay", "check"].map((id) => document.getElementById(id).classList.contains("is-open"))), [false, false, false, false]);
  },
});

cases.push({
  name: "filling in a place takes its row away and lowers the count in You",
  async run({ page }) {
    await owner(page);
    await openSheet(page);
    await page.click('#ckRows .ck-r[data-id="place:' + LUNCH + '"]');
    await atRest(page, "#check", { open: false });
    await atRest(page, "#stop");
    await page.fill("#stPlace", "Takeshita Street cafe");
    await page.click("#stSave");
    await atRest(page, "#stop", { open: false });
    await waitCount(page, "7 missing");
    await openSheet(page);
    await expectText(page, "#ckMissT", "Still missing: 7");
    assert.deepEqual(await rowIds(page), EIGHT.filter((id) => id !== "place:" + LUNCH));
  },
});

cases.push({
  name: "the sheet redraws while open and keeps a row that has not changed; focus stays",
  async run({ page }) {
    const backend = await owner(page);
    await openSheet(page);
    await page.focus('#ckRows .ck-r[data-id="ticket:' + SKY + '"]');
    await page.evaluate(() => { document.querySelector('#ckRows .ck-r[data-id="ticket:planstop1203"]').dataset.mark = "kept"; document.querySelector('#ckRows .ck-r[data-id="stay-jp:planstay0002"]').dataset.mark = "kept"; });
    // Someone fills in lunch's place on another phone: the next check of the trip takes its row away.
    const r = await backend.fake({ key: KEY, actor: "Aron", via: "app", action: "updateStop", args: { id: LUNCH, patch: { place: "Cafe Made-up" } } });
    assert.equal(r.ok, true, r.message);
    await advance(page, backend, 25000);
    await expectText(page, "#ckMissT", "Still missing: 7");
    assert.deepEqual(await rowIds(page), EIGHT.filter((id) => id !== "place:" + LUNCH));
    assert.equal(await page.evaluate(() => document.querySelector('#ckRows .ck-r[data-id="ticket:planstop1203"]').dataset.mark), "kept", "the row is the same node");
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.dataset.id), "ticket:" + SKY, "focus stays on it");
    // The row that held focus is the one that goes: focus goes to Done.
    const r2 = await backend.fake({ key: KEY, actor: "Aron", via: "app", action: "updateStop", args: { id: SKY, patch: { tkRef: "MADE-UP-1" } } });
    assert.equal(r2.ok, true, r2.message);
    await advance(page, backend, 25000);
    await expectText(page, "#ckMissT", "Still missing: 6");
    assert.equal(await focusId(page), "ckDone");
  },
});

cases.push({
  name: "nothing missing: no line; You's row says Open; the sheet says nothing is missing",
  async run({ page }) {
    const seed = {
      ...WITH_PLAN,
      stops: WITH_PLAN.stops.map((s) => ({ ...s, place: s.place || "Somewhere", tkRef: s.fixed ? "MADE-UP-1" : s.tkRef })),
      // Every stay named in Japanese and booked, and one for the nights from Dec 16 on, so no night is bare.
      stays: [...WITH_PLAN.stays, { id: "planstay0003", name: "Kyoto inn", firstNight: "2037-12-16", lastNight: "2037-12-19" }].map((s) => ({ ...s, nameJp: s.nameJp || "宿", addressJp: s.addressJp || "住所", tkRef: "R-1" })),
    };
    await open(page, { backend: await everyoneOpened(seed), own: "Mika", tab: "days" });
    await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
    await thisPhone(page);
    assert.equal(await noLine(page), true, "no line");
    await page.click("#youBtn");
    await atRest(page, "#you");
    assert.equal(await visible(page, "#setCheck"), true);
    await expectText(page, "#setCheckV", "Open");
    await page.click("#setCheck");
    await atRest(page, "#check");
    await expectText(page, "#ckMissT", "Still missing: nothing");
    assert.equal(await visible(page, "#ckNone"), true);
    await expectText(page, "#ckNone", "Nothing is missing from today on.");
    assert.equal(await visible(page, "#ckRows"), false);
    assert.equal(await visible(page, "#ckMissH em"), false);
    await shot(page, "1-empty");
  },
});

cases.push({
  name: "You, Trip check opens the sheet",
  async run({ page }) {
    await owner(page, { tab: "money" });
    await page.click("#youBtn");
    await atRest(page, "#you");
    assert.equal(await visible(page, "#setCheck"), true);
    await expectText(page, "#setCheck", "点検Trip checkWhat the trip is still missing, and who has opened8 missing");
    await page.evaluate(() => document.getElementById("setCheck").scrollIntoView({ block: "center" }));
    await shot(page, "1-you-row");
    await page.click("#setCheck");
    await atRest(page, "#you", { open: false });
    await atRest(page, "#check");
    await expectText(page, "#ckMissT", "Still missing: 8");
    assert.equal(await page.evaluate(() => document.getElementById("you").classList.contains("is-open")), false, "only one sheet is up");
    await page.click("#ckDone");
    await atRest(page, "#check", { open: false });
    assert.equal(await focusId(page), "youBtn", "focus back on the You key");
  },
});

cases.push({
  name: "You's row is only on the owner's phone",
  async run(ctx) {
    const backend = await owner(ctx.page);
    const other = await ctx.newPhone();
    await open(other, { seed: WITH_PLAN, backend, tab: "days", own: "Aron" });
    await until(() => other.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
    await other.click("#youBtn");
    await atRest(other, "#you");
    assert.equal(await visible(other, "#setCheck"), false);
  },
});

cases.push({
  name: "at 320 px nothing is wider than the sheet and every row is 44 px or more",
  viewport: { width: 320, height: 568 },
  async run({ page }) {
    await owner(page);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await openSheet(page);
    const m = await page.evaluate(() => {
      const s = document.getElementById("check");
      const over = [...s.querySelectorAll("*")].filter((n) => n.getClientRects().length && n.getBoundingClientRect().right > s.getBoundingClientRect().right + 0.5).map((n) => n.className || n.tagName);
      return { fits: s.scrollWidth <= s.clientWidth, over, rows: [...s.querySelectorAll(".ck-r")].map((r) => r.getBoundingClientRect().height), done: document.getElementById("ckDone").getBoundingClientRect().height, link: document.getElementById("ckSheet").getBoundingClientRect().height };
    });
    assert.equal(m.fits, true, "scrollWidth <= clientWidth");
    assert.deepEqual(m.over, []);
    assert.equal(m.rows.length, 8);
    assert.ok(m.rows.every((h) => h >= 44), "every row 44 px or more: " + m.rows);
    assert.ok(m.done >= 44, "Done is 44 px");
    assert.ok(m.link >= 44, "the Sheet link is 44 px or more: " + m.link);
  },
});

// The pictures of the built screens: only when MAT_CHECK_SHOTS names a folder (otherwise these cases are not in the list).
if (SHOTS) {
  const atTop = async (page) => {
    await page.evaluate(() => { document.getElementById("vDays").scrollTop = 0; });
    await until(() => page.evaluate(() => document.getElementById("vDays").scrollTop === 0), "Days is at its top");
  };
  cases.push({
    name: "pictures at 390 px: the top of Days and the sheet",
    async run({ page }) {
      await owner(page);
      await thisPhone(page);
      await atTop(page);
      await shot(page, "1-days-top");
      await openSheet(page);
      await shot(page, "1-sheet");
    },
  });
  cases.push({
    name: "pictures at 320 px: the top of Days and the sheet",
    viewport: { width: 320, height: 700 },
    async run({ page }) {
      await owner(page);
      await thisPhone(page);
      await atTop(page);
      await shot(page, "1-days-top-320");
      await openSheet(page);
      await shot(page, "1-sheet-320");
    },
  });
}

cases.push({
  name: "a new release waits while the sheet is open",
  async run({ page }) {
    const backend = await owner(page);
    await openSheet(page);
    await page.evaluate(() => { window.__notReloaded = true; });
    const answered = await page.evaluate(() => new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => resolve(true);
      navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "mat-new-version" }, ports: [ch.port2] }));
      setTimeout(() => resolve(false), 500);
    }));
    assert.equal(answered, true, "the page answers");
    // Raced against a navigation, so a wrong reload fails here instead of hanging the call.
    const navigated = new Promise((resolve) => page.once("framenavigated", () => resolve("reloaded")));
    const moved = await Promise.race([advance(page, backend, 10000).then(() => "waited"), navigated]);
    assert.equal(moved, "waited", "not while the sheet is open");
    assert.equal(await page.evaluate(() => window.__notReloaded !== true).catch(() => true), false, "not while the sheet is open");
    await page.click("#ckDone");
    await atRest(page, "#check", { open: false });
    // Not awaited: the reload it sets off happens inside this call, which then never answers.
    page.clock.fastForward(4000).catch(() => {});
    await until(() => page.evaluate(() => window.__notReloaded !== true).catch(() => true), "then it reloads");
  },
});

cases.push({
  name: "the trip's day turns over: what is behind us goes",
  async run({ page }) {
    const backend = await owner(page);
    assert.equal(await youCount(page), "8 missing");
    // Midnight into Sun Dec 13: Dec 12's stops and Asakusa hotel are behind us; 3 things are left that day-or-later, and the night run.
    await advance(page, backend, 11 * 3600 * 1000);
    await waitCount(page, "3 missing");
    await openSheet(page);
    assert.deepEqual(await rowIds(page), ["stay-jp:" + LODGE, "stay-booking:" + LODGE, "night:2037-12-16"]);
  },
});

// ---------- the roll call (issue 96) ----------

// 10:00 on Sun Nov 22 in Toronto: before the trip a link is dated by the Toronto calendar (review I1).
const LINK_DAY = Date.parse("2037-11-22T10:00:00-05:00");
// Each row of the roll call as [name, words under the name, stamp cell's label, the stamp ("stamp <its text>", or "empty <the ring's letter>"), ready cell's label, ready box].
const rollRows = (page) => page.evaluate(() => [...document.querySelectorAll("#ckRoll .ck-p")].map((r) => {
  const cells = r.querySelectorAll(".ck-st");
  const svg = cells[0].querySelector(".ck-mk svg");
  return [
    r.querySelector(".ck-n b").textContent,
    [...r.querySelectorAll(".ck-n small")].map((n) => (n.classList.contains("is-not") ? "!" : "") + n.textContent).join(" / "),
    cells[0].getAttribute("aria-label"),
    svg ? "stamp " + [...svg.querySelectorAll("textPath")].map((t) => t.textContent).join(" | ") : cells[0].querySelector(".ck-no") ? "empty " + cells[0].querySelector(".ck-no").textContent : "?",
    cells[1].getAttribute("aria-label"),
    cells[1].querySelector(".ck-ok") ? "済" : cells[1].querySelector(".ck-no") ? "empty" : "?",
  ];
}));
// The book of the roll-call cases: the issue stamp (stamp zero) and two day stamps, invented.
const ISSUE = { id: "iss", date: "", name_ja: "発行", name_en: "Issued", place: "", motif: "crest", ink: "shu", shape: "round" };
const BOOK = [ISSUE, { id: "s01", date: "2037-12-10", name_ja: "試一", name_en: "Testville", place: "Place One", motif: "lamp", ink: "ai", shape: "round" }, { id: "s11", date: "2037-12-20", name_ja: "試十", name_en: "Testtown", place: "Place Two", motif: "tower", ink: "matsu", shape: "round" }];
const seedBook = (backend) => { for (const d of BOOK) backend.fake.tables.StampDefs.push({ ...d }); };
// Stamp zero pressed by `who` on their own link (through the backend: as their phone's press would arrive).
const pressZero = async (backend, who, at = NOON12) => {
  const r = await backend.fake({ key: ownKey(backend, who), action: "pressStamp", args: { def: "iss", at: new Date(at).toISOString(), seed: 4000 + who.length } });
  assert.equal(r.ok, true, r.message);
};
const SPOP_SHOTS = process.env.MAT_SPOP_SHOTS || "";
const shotPng = async (page, name) => {
  if (!SPOP_SHOTS) return;
  fs.mkdirSync(SPOP_SHOTS, { recursive: true });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.screenshot({ path: path.join(SPOP_SHOTS, "built-" + name + ".png") });
};
// What "This phone" says on a page (its model's kind, on its sheet even while closed).
const kindOf = (page) => page.evaluate(() => { const n = document.getElementById("rdy"); return n && n.dataset.kind ? n.dataset.kind : null; });
const seen = (backend) => JSON.parse(backend.fake.props.SEEN || "{}");
// Mika's phone loads again (as after a change of rev, or Fetch): the roll call is what that load answered.
const mikaLoads = (page) => page.evaluate(() => globalThis.__matTest.store.refresh());
let picN = 0;
async function addPic(backend, where) {
  const ticket = { id: "tkt96" + String(++picN).padStart(5, "0"), ...where, who: "", seat: "", page: 1, mime: "image/png", w: 120, h: 120, data: png(120, 120, 40 + picN) };
  const r = await backend.fake({ key: KEY, actor: "Mika", action: "addTicket", args: { ticket } });
  assert.equal(r.ok, true, r.message);
}

cases.push({
  name: "Aron opens: Mika's sheet stamps Aron's opened day after Mika's next load",
  async run(ctx) {
    const { page } = ctx;
    const backend = makeBackend(WITH_PLAN, { now: NOON12 });
    seedBook(backend);
    ownKey(backend, "Aron");
    await open(page, { ...asOwner, backend });
    await thisPhone(page);
    await openSheet(page);
    assert.equal(await visible(page, "#ckRoll"), true);
    assert.equal(await page.getAttribute("#ckRoll", "role"), "table");
    assert.equal(await page.getAttribute("#ckRoll", "aria-label"), "Check-in");
    await expectText(page, "#ckRoll .ck-rh", "点呼Check-in出発Stamp圏外Ready");
    assert.equal(await page.getAttribute("#ckRoll .ck-rh [role=columnheader]:nth-child(2)", "aria-label"), "Stamp");
    // The roll call sits above the missing list, the note under its last person.
    assert.deepEqual(await page.evaluate(() => [...document.getElementById("check").children].map((n) => n.id || n.className)), ["sheet-top", "ckRoll", "ckRollNote", "ckMissH", "ckRows", "ckNone", "ck-foot"]);
    await expectText(page, "#ckRollNote", "Each person presses the book’s stamp once. Each phone also says whether it is ready for no signal.");
    assert.deepEqual(await rollRows(page), [
      ["Mika", "This phone", "No stamp yet", "empty 出", "Ready", "済"],
      ["Aron", "!Not opened yet / Link made Dec 12", "No stamp yet", "empty 出", "Nothing said yet", "empty"],
      ["Tess", "!No link yet", "No stamp yet", "empty 出", "Nothing said yet", "empty"],
    ]);
    // The owner's seal is on (red); rows are not buttons: nothing in the roll call takes focus.
    assert.equal(await page.evaluate(() => document.querySelector("#ckRoll .ck-p .seal").classList.contains("is-on")), true);
    assert.equal(await page.evaluate(() => document.querySelectorAll("#ckRoll button, #ckRoll a, #ckRoll [tabindex]").length), 0);
    // Aron opens MAT on his own link.
    const aron = await ctx.newPhone();
    await open(aron, { backend, own: "Aron", tab: "days" });
    await until(() => seen(backend).Aron, "Aron's load is noted");
    assert.deepEqual(Object.keys(seen(backend).Aron), ["o"]);
    // Mika's sheet is as it was until Mika's phone loads again (no rev bump, so no phone reloads for it).
    assert.equal((await rollRows(page))[1][1], "!Not opened yet / Link made Dec 12");
    await mikaLoads(page);
    await until(async () => (await rollRows(page))[1][2] === "No stamp yet" && (await rollRows(page))[1][1] !== "!Not opened yet / Link made Dec 12", "Aron's row says he opened");
    assert.deepEqual((await rollRows(page))[1], ["Aron", "!No stamp yet / Opened Dec 12", "No stamp yet", "empty 出", "Nothing said yet", "empty"]);
    // Aron presses the book's first stamp: his own stamp, drawn small, in his cell after Mika's next load (Mika's own cell stays an empty ring).
    await pressZero(backend, "Aron");
    await mikaLoads(page);
    await until(async () => (await rollRows(page))[1][2] === "Stamped Dec 12", "Aron's row is stamped");
    assert.deepEqual((await rollRows(page))[1], ["Aron", "Stamped Dec 12 / Nothing said about no signal yet", "Stamped Dec 12", "stamp JAPAN 2037 ★ MAT | ARON ・ 12.12 ・ ALL ABOARD", "Nothing said yet", "empty"]);
    assert.deepEqual((await rollRows(page))[2], ["Tess", "!No link yet", "No stamp yet", "empty 出", "Nothing said yet", "empty"], "Tess: the empty ring");
    assert.deepEqual((await rollRows(page))[0], ["Mika", "This phone", "No stamp yet", "empty 出", "Ready", "済"], "the owner is never counted missing");
    const box = await page.evaluate(() => { const c = getComputedStyle(document.querySelector("#ckRoll .ck-p:nth-child(2) .ck-mk svg")); return [c.width, c.height]; });
    assert.deepEqual(box, ["48px", "48px"], "48 px box (the tilt is not counted)");
    assert.equal(await page.evaluate(() => document.querySelectorAll("#ckRoll .ck-ds").length), 0, "the round Opened date stamp is gone");
    assert.equal(await noLine(page), true, "no line on Days names anyone");
    await page.evaluate(() => { document.getElementById("check").scrollTop = 0; });
    await shotPng(page, "roll");
  },
});

cases.push({
  name: "Aron's phone says ready: Mika sees 済; says not ready: the circle is empty and his row says so",
  async run(ctx) {
    const { page } = ctx;
    const backend = makeBackend(WITH_PLAN, { now: NOON12 });
    seedBook(backend);
    await backend.fake({ key: ownKey(backend, "Tess"), action: "load", args: {} });
    // Aron's phone fetches pictures only when he opens one: a picture added later is not on it.
    const aron = await ctx.newPhone();
    await open(aron, { backend, own: "Aron", tab: "days", storage: { "mat.tixFetch": "open" } });
    await until(async () => (await kindOf(aron)) === "ready", "Aron's phone is ready (no pictures yet)");
    // Held 30 s: one load of its own says so.
    await advance(aron, backend, 31000);
    await until(() => seen(backend).Aron && seen(backend).Aron.r === 1, "Aron's phone said ready");
    assert.equal(await aron.evaluate(() => localStorage.getItem("mat.readySaid")), "1");
    await open(page, { ...asOwner, backend });
    await thisPhone(page);
    await openSheet(page);
    // Opened and ready, no stamp yet.
    assert.deepEqual((await rollRows(page))[1], ["Aron", "!No stamp yet / Opened Dec 12 · ready for no signal", "No stamp yet", "empty 出", "Ready", "済"]);
    await closeSheet(page);
    await pressZero(backend, "Aron");
    await mikaLoads(page);
    await openSheet(page);
    await until(async () => (await rollRows(page))[1][2] === "Stamped Dec 12", "Aron is stamped");
    assert.deepEqual((await rollRows(page))[1], ["Aron", "Stamped Dec 12 · ready for no signal", "Stamped Dec 12", "stamp JAPAN 2037 ★ MAT | ARON ・ 12.12 ・ ALL ABOARD", "Ready", "済"]);
    await closeSheet(page);
    // A picture is added that Aron's phone does not fetch by itself: not ready.
    await addPic(backend, { stay: LODGE });
    await advance(aron, backend, 21000);
    await until(async () => (await kindOf(aron)) === "missing", "Aron's phone is missing a picture");
    await advance(aron, backend, 31000);
    await until(() => seen(backend).Aron.r === 0, "Aron's phone said not ready");
    await mikaLoads(page);
    await openSheet(page);
    await until(async () => (await rollRows(page))[1][5] === "empty", "Aron's ready box is empty");
    assert.deepEqual((await rollRows(page))[1], ["Aron", "Stamped Dec 12 / !Phone not ready yet, said Dec 12", "Stamped Dec 12", "stamp JAPAN 2037 ★ MAT | ARON ・ 12.12 ・ ALL ABOARD", "Not ready", "empty"]);
    await shot(page, "2-sheet");
  },
});

cases.push({
  name: "a person who has not opened shows the day the link was made",
  async run({ page }) {
    const backend = makeBackend(WITH_PLAN, { now: NOON12 });
    seedBook(backend);
    await backend.fake({ key: ownKey(backend, "Aron"), action: "load", args: { ready: true } });
    backend.now = LINK_DAY;
    ownKey(backend, "Tess");
    backend.now = NOON12;
    await open(page, { ...asOwner, backend });
    await thisPhone(page);
    await openSheet(page);
    assert.deepEqual((await rollRows(page))[2], ["Tess", "!Not opened yet / Link made Nov 22", "No stamp yet", "empty 出", "Nothing said yet", "empty"]);
    // Its words are bold black, not red (the red is kept for the stamps and the margin rule).
    const ink = await page.evaluate(() => { const n = document.querySelector("#ckRoll .ck-p:nth-child(3) small.is-not"); const c = getComputedStyle(n); return [c.fontWeight, c.color]; });
    assert.deepEqual(ink, ["900", await page.evaluate(() => getComputedStyle(document.querySelector("#ckRoll .ck-n b")).color)]);
  },
});

cases.push({
  name: "nothing missing and two not opened: no line on Days; You's row says Open and its sheet has the roll call",
  async run({ page }) {
    const seed = {
      ...WITH_PLAN,
      stops: WITH_PLAN.stops.map((s) => ({ ...s, place: s.place || "Somewhere", tkRef: s.fixed ? "MADE-UP-1" : s.tkRef })),
      stays: [...WITH_PLAN.stays, { id: "planstay0003", name: "Kyoto inn", firstNight: "2037-12-16", lastNight: "2037-12-19" }].map((s) => ({ ...s, nameJp: s.nameJp || "宿", addressJp: s.addressJp || "住所", tkRef: "R-1" })),
    };
    const backend = makeBackend(seed, { now: NOON12 });
    await open(page, { backend, own: "Mika", tab: "days" });
    await thisPhone(page);
    assert.equal(await noLine(page), true, "no line, even with people to nudge");
    assert.equal(await youCount(page), "Open");
    await openSheet(page);
    await expectText(page, "#ckMissT", "Still missing: nothing");
    assert.equal(await visible(page, "#ckRoll"), true);
    // A book with no issue stamp: nobody is shown stamped, the ring says 印, the words are as they were.
    assert.deepEqual(await rollRows(page), [
      ["Mika", "This phone", "No stamp yet", "empty 印", "Ready", "済"],
      ["Aron", "!No link yet", "No stamp yet", "empty 印", "Nothing said yet", "empty"],
      ["Tess", "!No link yet", "No stamp yet", "empty 印", "Nothing said yet", "empty"],
    ]);
    await expectText(page, "#ckRoll .ck-rh", "点呼Check-in点呼Stamp圏外Ready");
    await closeSheet(page);
    await page.click("#youBtn");
    await atRest(page, "#you");
    await expectText(page, "#setCheckS", "What the trip is still missing, and who has opened");
  },
});

cases.push({
  name: "a friend's phone has no roll call anywhere and its This phone sheet carries the note",
  async run(ctx) {
    const { page } = ctx;
    const backend = await everyoneOpened();
    const aron = page;
    await open(aron, { backend, own: "Aron", tab: "days" });
    await thisPhone(aron);
    assert.equal(await aron.evaluate(() => globalThis.__matTest.store.state.roll), null);
    assert.equal(await aron.evaluate(() => JSON.parse(localStorage.getItem("mat.cache")).data.roll === undefined), true, "not in the saved copy");
    assert.equal(await aron.evaluate(() => document.querySelectorAll("#ckRoll, .ck-roll, .ck-rf, #check").length), 0);
    assert.equal(await aron.evaluate(() => /点呼/.test(document.body.innerText)), false, "no check-in: its 点呼 sits beside every one of its words");
    assert.equal(await aron.evaluate(() => document.querySelectorAll('[aria-label="Check-in"]').length), 0, "nothing named Check-in");
    // Opened as the strip's words open it (all is well here, so they do not show).
    await aron.evaluate(() => globalThis.__matTest.ready.open());
    await atRest(aron, "#rdy");
    const notes = await aron.evaluate(() => [...document.querySelectorAll("#rdy .rdy-note-r")].map((n) => n.textContent));
    assert.equal(notes.at(-1), "Mika can see that you have opened MAT and whether this phone is ready for no signal. Nothing else.");
    await shot(aron, "2-friend-line");
    await aron.click("#rdyDone");
    await atRest(aron, "#rdy", { open: false });
  },
});

// The owner's and the shared link's notes, in a case of their own: fewer phones
// per case. The friend's case timed out once (2026-11-28, run 4 of the booking
// build) and passed on the retry; the cause was not proven (each phone opens in
// about a second, so slowness alone does not explain 30 s: something waited).
// open() now names the step that runs out (tests/e2e/helpers.cjs) and the
// runner keeps the whole first failure (first-failures.log).
cases.push({
  name: "the owner's This phone sheet says it the other way; the shared link's says nothing and has no roll call",
  async run(ctx) {
    const backend = await everyoneOpened();
    const mika = ctx.page;
    await open(mika, { backend, own: "Mika", tab: "days" });
    await thisPhone(mika);
    await mika.evaluate(() => globalThis.__matTest.ready.open());
    await atRest(mika, "#rdy");
    assert.equal(await mika.evaluate(() => [...document.querySelectorAll("#rdy .rdy-note-r")].at(-1).textContent), "The others’ phones tell you that they have opened MAT and whether they are ready for no signal. Nothing else.");
    const shared = await ctx.newPhone();
    await open(shared, { backend, key: KEY, me: "Mika", tab: "days" });
    await thisPhone(shared);
    await shared.evaluate(() => globalThis.__matTest.ready.open());
    await atRest(shared, "#rdy");
    assert.equal(await shared.evaluate(() => [...document.querySelectorAll("#rdy .rdy-note-r")].some((n) => /can see|tell you/.test(n.textContent))), false);
    assert.equal(await shared.evaluate(() => globalThis.__matTest.store.state.roll), null);
  },
});

cases.push({
  name: "the roll call at 320 px: nothing wider than the sheet",
  viewport: { width: 320, height: 700 },
  async run({ page }) {
    const backend = makeBackend(WITH_PLAN, { now: NOON12 });
    seedBook(backend);
    await backend.fake({ key: ownKey(backend, "Aron"), action: "load", args: { ready: false } });
    await pressZero(backend, "Aron");
    backend.now = LINK_DAY;
    ownKey(backend, "Tess");
    backend.now = NOON12;
    await open(page, { ...asOwner, backend });
    await thisPhone(page);
    await openSheet(page);
    assert.equal((await rollRows(page))[1][2], "Stamped Dec 12");
    const m = await page.evaluate(() => {
      const s = document.getElementById("check");
      const right = s.getBoundingClientRect().right;
      const over = [...s.querySelectorAll("#ckRoll *, #ckRollNote")].filter((n) => n.getClientRects().length && n.getBoundingClientRect().right > right + 0.5).map((n) => n.className || n.tagName);
      return { fits: s.scrollWidth <= s.clientWidth, over, rows: [...s.querySelectorAll("#ckRoll .ck-p")].map((r) => r.getBoundingClientRect().height), boxes: [...s.querySelectorAll("#ckRoll .ck-mk, #ckRoll .ck-ok, #ckRoll .ck-no")].map((b) => Math.round(b.getBoundingClientRect().width)) };
    });
    assert.equal(m.fits, true, "scrollWidth <= clientWidth");
    assert.deepEqual(m.over, []);
    assert.equal(m.rows.length, 3);
    assert.ok(m.boxes.every((w) => w >= 44 && w <= 54), "every stamp whole in its column: " + m.boxes);
    await shot(page, "2-sheet-320");
  },
});

// #137 and #139 (made-up data): Dec 11 is put in Seoul, so Dec 12 (today) is
// an arrival day in Japan with nobody's arrival papers in MAT; tonight's
// dinner still says its table is not confirmed.
cases.push({
  name: "(#137, #139) a stale note and no arrival papers: two more lines on the owner's sheet, each opening its thing",
  async run({ page }) {
    const seed = JSON.parse(JSON.stringify(WITH_PLAN));
    seed.days = { ...seed.days, "2037-12-11": { ...seed.days["2037-12-11"], tz: "Asia/Seoul" } };
    seed.stops = seed.stops.map((x) => (x.id === "planstop1204" ? { ...x, note: "Table for 3, not confirmed yet" } : x));
    await owner(page, { seed });
    await thisPhone(page);
    await waitCount(page, "10 missing");
    await openSheet(page);
    const ids = await rowIds(page);
    assert.deepEqual(ids.slice(0, 2), ["papers:2037-12-12", "stay-booking:" + INN], "the papers line first on its day");
    assert.ok(ids.includes("note:planstop1204"), ids.join());
    const words = (id) => page.evaluate((i) => document.querySelector('#ckRows .ck-r[data-id="' + i + '"] .ck-b').textContent, id);
    assert.equal(await words("papers:2037-12-12"), "書類 DocumentsNo arrival documents in MAT for Mika, Aron and TessThe arrival form QR can go in Documents.");
    assert.equal(await words("note:planstop1204"), "備考 NoteDinner, 19:00The note still says ‘not confirmed’. Still true?");
    // The papers line opens Papers; the note's, the stop.
    await page.click('#ckRows .ck-r[data-id="papers:2037-12-12"]');
    await atRest(page, "#check", { open: false });
    await atRest(page, "#papers", { message: "the papers sheet opens" });
    await page.click("#papersDone");
    await atRest(page, "#papers", { open: false });
    await openSheet(page);
    await page.click('#ckRows .ck-r[data-id="note:planstop1204"]');
    await atRest(page, "#check", { open: false });
    await atRest(page, "#stop");
    assert.equal(await page.inputValue("#stWhat"), "Dinner");
  },
});

// #166: someone owed money with no e-Transfer address is on the owner's list.
cases.push({
  name: "#166 the owner owed money with no e-Transfer address: a line on the list; its tap opens You at the address field",
  async run({ page }) {
    const seed = { ...WITH_PLAN, people: {} };
    await owner(page, { seed });
    await openSheet(page);
    await until(async () => (await rowIds(page)).includes("etransfer:Mika"), "the line is on the list");
    const row = '#ckRows .ck-r[data-id="etransfer:Mika"]';
    assert.match(await text(page, row), /Mika is owed C\$1,343\.08 and has no e-Transfer address/);
    await page.click(row);
    await atRest(page, "#you", { message: "You opens" });
    await until(async () => (await focusId(page)) === "setMail", "the address field has the focus");
  },
});

// #180 C: a stop with ticket pictures that looks like a flight but is not marked Boarding pass.
cases.push({
  name: "#180 C a flight not marked Boarding pass: a line on the owner's list, its words exact; its tap opens the stop at its Ticket part; marked, the line goes",
  async run({ page }) {
    const backend = await everyoneOpened();
    const up = await backend.fake({ key: KEY, actor: "Mika", action: "updateStop", args: { id: SKY, patch: { title: "Kumo Air 204 to Sapporo", fixed: true } } });
    assert.equal(up.ok, true, up.message);
    await addPic(backend, { stop: SKY });
    await owner(page, { backend });
    await openSheet(page);
    const id = "flightmark:" + SKY;
    await until(async () => (await rowIds(page)).includes(id), "the line is on the list");
    const row = '#ckRows .ck-r[data-id="' + id + '"] .ck-b';
    assert.equal(await text(page, row), "航空券 FlightKumo Air 204 to Sapporo, 14:00Looks like a flight, not marked Boarding pass");
    await page.click('#ckRows .ck-r[data-id="' + id + '"]');
    await atRest(page, "#check", { open: false });
    await atRest(page, "#stop");
    assert.equal(await page.inputValue("#stWhat"), "Kumo Air 204 to Sapporo");
    await page.click("#stTix [data-later='boarding']");
    await page.dispatchEvent("#stSave", "click");
    await atRest(page, "#stop", { open: false, timeout: 15000 });
    await openSheet(page);
    await until(async () => !(await rowIds(page)).includes(id), "marked: the line goes");
  },
});

module.exports = cases;
