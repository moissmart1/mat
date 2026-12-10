// The flight stub (#140, the owner's pick C) and another person's code on a
// stub (#142, the owner's pick A). A flight is a stop with ticket pictures
// whose boarding pass is in the airline's app (tkLater "boarding"): its band
// says 航空券 E-ticket, not a boarding pass, with the sentence and "Day N",
// and the boarding time (Stops.boards, typed in the Ticket part) is the head's
// big figure. While another person's code is in view the band turns
// vermilion and says whose. The plan is tests/fixtures/plan.json; it is 13:20
// on Dec 12 in Japan. Names, flights and pictures are made up.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { WITH_PLAN, makeBackend, open, until, atRest, expectText, text, advance } = require("./helpers.cjs");
const { png, pngBytes } = require("./pictures.cjs");

const D12 = "2037-12-12";
const SKY = "planstop1203"; // 14:00 on Dec 12
const NOON12 = Date.parse("2037-12-12T13:20:00+09:00");
const KEY = "test-key";
const VERMILION = "rgb(184, 50, 24)";
// MAT_FLIGHT_SHOT: a folder for the picture of a flight stub on another person's code at 390.
const SHOT_DIR = process.env.MAT_FLIGHT_SHOT || "";

let n = 0;
const tid = () => "tkt9" + String(++n).padStart(8, "0");
const as = (backend, action, args, actor = "Mika") => backend.fake({ key: KEY, actor, action, args });

// A backend where Shibuya Sky's slot is a made-up flight (or a plain ticket),
// with per-person codes for `who`.
async function ticketed({ who = ["Mika", "Aron", "Tess"], flight = true, boards = "13:20", time = null, rename = null } = {}) {
  const backend = makeBackend(WITH_PLAN, { now: NOON12 });
  if (rename) backend.fake.primitives.updateWhere_("People", "name", rename[0], { name: rename[1] });
  const patch = flight
    ? { title: "Kumo Air 204 to Sapporo", detail: "Haneda T1 → New Chitose", tkRef: "KA7Q2M", tkName: "EXAMPLE/MIKA", tkPeople: "3 adults", tkLater: "boarding", boards, ...(time ? { time } : {}) }
    : { tkRef: "TEST-3001", tkName: "MIKA", tkPeople: "3 adults" };
  const r0 = await as(backend, "updateStop", { id: SKY, patch });
  assert.equal(r0.ok, true, r0.message);
  for (const [i, name] of who.entries()) {
    const r = await as(backend, "addTicket", { ticket: { id: tid(), stop: SKY, who: name, seat: "23" + "ABC"[i], page: 1, mime: "image/png", w: 300, h: 300, data: png(300, 300, 21 + i) } });
    assert.equal(r.ok, true, r.message);
  }
  return backend;
}

// A flight whose boarding pass is still to come (tkLater boarding), with no picture yet.
async function comingFlight({ boards = "13:20", time = null } = {}) {
  const backend = makeBackend(WITH_PLAN, { now: NOON12 });
  const r = await as(backend, "updateStop", { id: SKY, patch: { title: "Kumo Air 204 to Sapporo", detail: "Haneda T1 → New Chitose", tkRef: "KA7Q2M", tkName: "EXAMPLE/MIKA", tkLater: "boarding", boards, ...(time ? { time } : {}) } });
  assert.equal(r.ok, true, r.message);
  return backend;
}
const skyRow = (be) => be.fake.tables.Stops.find((s) => s.id === SKY) || {};
const pressed = (page, v) => page.getAttribute("#stTix [data-later='" + v + "']", "aria-pressed");
async function pickPicture(page) {
  await page.setInputFiles("#stTkFile", [{ name: "pass.png", mimeType: "image/png", buffer: pngBytes(300, 300, 93) }]);
  await until(() => page.evaluate(() => document.querySelectorAll("#stTix .tkp-picked .file").length === 1), "picked");
}
async function saveStop(page) {
  await page.dispatchEvent("#stSave", "click");
  await atRest(page, "#stop", { open: false, timeout: 15000, message: "the sheet closes" });
}

const row = (id) => '#rail .pg[data-date="' + D12 + '"] .r[data-id="' + id + '"]';

async function ready(page, opts) {
  const backend = await open(page, { tab: "days", ...opts });
  await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the trip loads");
  await until(() => page.evaluate((sel) => !!document.querySelector(sel), row(SKY)), "the stop draws");
  return backend;
}
async function openRow(page) {
  if (!(await page.evaluate((sel) => document.querySelector(sel).classList.contains("is-open"), row(SKY)))) await page.dispatchEvent(row(SKY) + " .r-b", "click");
  await until(() => page.evaluate((sel) => {
    const r = document.querySelector(sel);
    const d = r.querySelector(".r-more > div");
    return r.classList.contains("is-open") && d && d.clientHeight === d.scrollHeight;
  }, row(SKY)), "the stop opens");
}
async function showTicket(page) {
  await openRow(page);
  await page.dispatchEvent(row(SKY) + " .r-tk", "click");
  await until(() => page.evaluate(() => {
    const t = document.getElementById("tix");
    return !!t && !t.hidden && !!t.querySelector(".tstub");
  }), "the stub is up");
  await until(() => page.evaluate(() => [...document.querySelectorAll("#tix .stub-code")].every((c) => {
    const img = c.querySelector("img");
    return (img && img.complete && img.naturalWidth > 0) || c.querySelector(".miss");
  })), "the stub's pictures draw", 10000);
  await torn(page);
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
// Dec 12's place among the trip's days, from 1 (what the band counts).
const dayNo = (page) => page.evaluate((d) => globalThis.__matTest.store.state.days.findIndex((x) => x.date === d) + 1, D12);

// The band as drawn: its children's text, its class, its colour.
const band = (page) => page.evaluate(() => {
  const stub = document.querySelector("#tix .tstub");
  const b = stub.querySelector(".stub-band");
  return {
    parts: [...b.children].map((c) => c.textContent),
    fl: stub.classList.contains("fl-c"),
    ot: stub.classList.contains("ot-a"),
    bg: getComputedStyle(b).backgroundColor,
  };
});
const noSideways = async (page) => {
  const w = await page.evaluate(() => ({
    doc: document.scrollingElement.scrollWidth <= innerWidth,
    ov: (() => { const o = document.querySelector("#tix .ov"); return !o || o.scrollWidth <= o.clientWidth; })(),
    stub: (() => { const s = document.querySelector("#tix .tstub"); return !s || s.getBoundingClientRect().right <= innerWidth + 0.5; })(),
    band: (() => { const b = document.querySelector("#tix .stub-band"); return [...b.children].every((c) => c.getBoundingClientRect().right <= b.getBoundingClientRect().right + 0.5); })(),
  }));
  assert.deepEqual(w, { doc: true, ov: true, stub: true, band: true });
};
// Picks a person's page with their seal, and waits until the pages have slid
// there and stopped (a slide passing another page lights its seal on the way).
async function pick(page, who) {
  const i = await page.evaluate((w) => [...document.querySelectorAll("#tix .pp-pg")].findIndex((p) => p.dataset.who === w), who);
  await page.click("#tix .who3 button:nth-child(" + (i + 1) + ")");
  await settled(page, i, who + "'s page is in view, its seal on");
}
async function settled(page, i, what) {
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
  }, what);
}
const codeWidth = (page) => page.evaluate(() => {
  const img = document.querySelector("#tix .pp-pg .stub-code img");
  return img ? img.getBoundingClientRect().width : 0;
});

module.exports = [
  {
    name: "fix round 1, I1: a picture added through the ticket still to come's own Add is what was coming: No is chosen and saved with it, and the stub is a plain ticket",
    async run({ page }) {
      const be = await comingFlight();
      await ready(page, { backend: be, me: "Mika" });
      await until(() => page.evaluate(() => { const b = document.getElementById("ticketsBtn"); return !!b && !b.hidden; }), "the Tickets key");
      await page.click("#ticketsBtn");
      await until(() => page.evaluate(() => !!document.querySelector("#vTickets .pc-case #pcWin .pc-tk")), "the pass case shows");
      await page.click("#pcWin .pc-tk");
      await until(() => page.evaluate(() => !!document.querySelector("#tix .tstub.is-later")), "the ticket still to come is up");
      await page.click("#tix .stub-add");
      await atRest(page, "#stop", { message: "the stop sheet opens" });
      assert.equal(await pressed(page, "boarding"), "true");
      await pickPicture(page);
      assert.equal(await pressed(page, ""), "true", "the picture is what was coming: No");
      assert.equal(await page.isVisible("#stBoards"), false);
      await saveStop(page);
      await until(() => skyRow(be).tk_later === "" && be.fake.tables.Tickets.some((t) => t.stop === SKY && t.gone === ""), "saved with the picture");
      await page.click('#nav button[data-tab="days"]');
      await showTicket(page);
      const b = await band(page);
      assert.equal(b.fl, false, "not labelled an e-ticket");
      assert.equal(b.parts[1], "Day " + (await dayNo(page)));
      await expectText(page, "#tix .stub-k", /^切符Ticket/);
    },
  },
  {
    name: "fix round 1, I1: a picture added through the stop's Edit keeps Boarding pass: the e-ticket case",
    async run({ page }) {
      const be = await comingFlight();
      await ready(page, { backend: be, me: "Mika" });
      await openRow(page);
      await page.dispatchEvent(row(SKY) + " .r-edit", "click");
      await atRest(page, "#stop", { message: "the stop sheet opens" });
      await pickPicture(page);
      assert.equal(await pressed(page, "boarding"), "true", "kept as chosen");
      await saveStop(page);
      await until(() => skyRow(be).tk_later === "boarding" && be.fake.tables.Tickets.some((t) => t.stop === SKY && t.gone === ""), "saved, still boarding");
      await showTicket(page);
      assert.equal((await band(page)).fl, true, "the flight's e-ticket stub");
      await expectText(page, "#tix .fl-t", "搭乗 Boards13:20departs 14:00");
    },
  },
  {
    name: "#140 C: a flight's stub says E-ticket, not a boarding pass, the sentence and Day N; Boards is the big figure with departs under it",
    async run({ page }) {
      const be = await ticketed();
      // This flight departs 14:00 and it is 13:20: check-in is still open, so tick it off to see the plain stub.
      await page.addInitScript((id) => { try { localStorage.setItem("mat.checkin", JSON.stringify([id])); } catch {} }, SKY);
      await ready(page, { backend: be, me: "Mika" });
      await showTicket(page);
      const no = await dayNo(page);
      const b = await band(page);
      assert.deepEqual(b.parts, ["航空券E-ticket, not a boarding pass", "Day " + no, "Your boarding pass is in the airline app after check-in."]);
      assert.equal(b.fl, true);
      assert.equal(b.ot, false, "Mika's own code: the band as drawn");
      assert.equal(await page.evaluate(() => document.querySelectorAll("#tix .stub-k").length), 0, "no kind line");
      await expectText(page, "#tix .fl-l", "Kumo Air 204 to SapporoHaneda T1 → New Chitose");
      await expectText(page, "#tix .fl-t", "搭乗 Boards13:20departs 14:00");
      const w = await codeWidth(page);
      assert.ok(w >= 280, "the code is " + w + " px");
      await noSideways(page);
    },
  },
  {
    name: "#140 C: with no boarding time the head says Departs alone, and nothing stands in for it",
    async run({ page }) {
      const be = await ticketed({ boards: "" });
      await ready(page, { backend: be, me: "Mika" });
      await showTicket(page);
      await expectText(page, "#tix .fl-t", "出発 Departs14:00");
      assert.equal(await page.evaluate(() => document.querySelectorAll("#tix .fl-t span").length), 0, "no line under it");
    },
  },
  {
    name: "#140 C at 320: the flight's stub fits, nothing off the side",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      const be = await ticketed();
      await ready(page, { backend: be, me: "Mika" });
      await showTicket(page);
      assert.equal((await band(page)).fl, true);
      await noSideways(page);
    },
  },
  {
    name: "#140: a rail stub's band names its date and Day N (#169 B), 切符 Ticket, the time on the kind line",
    async run({ page }) {
      const be = await ticketed({ flight: false });
      await ready(page, { backend: be, me: "Mika" });
      await showTicket(page);
      const no = await dayNo(page);
      const b = await band(page);
      assert.equal(b.fl, false);
      assert.equal(b.parts[0], "12月12日(土)Sat Dec 12");
      assert.equal(b.parts[1], "Day " + no);
      await expectText(page, "#tix .stub-k", "切符Ticket14:00");
    },
  },
  {
    name: "#142 A: on your own code the band is the day's; another's code in view (seal or swipe) turns it vermilion with the name; back again it is as before",
    async run({ page }) {
      const be = await ticketed({ flight: false });
      await ready(page, { backend: be, me: "Aron" });
      await showTicket(page);
      const own = await band(page);
      assert.equal(own.ot, false);
      assert.notEqual(own.bg, VERMILION);
      // A seal tap: Mika's code.
      await pick(page, "Mika");
      await until(async () => (await band(page)).ot, "the band turns");
      const mika = await band(page);
      assert.deepEqual(mika.parts, ["MIKA’S CODE", "他人の券Not yours"]);
      assert.equal(mika.bg, VERMILION);
      await expectText(page, '#tix .pp-pg[data-who="Mika"] .stub-who small', "Mika’s code, not yours");
      // Back on his own: the band as before, the same children.
      await pick(page, "Aron");
      await until(async () => !(await band(page)).ot, "the band goes back");
      assert.deepEqual((await band(page)).parts, own.parts);
      assert.equal((await band(page)).bg, own.bg);
      // A swipe to the last page: Tess's code.
      await page.evaluate(() => {
        const pp = document.querySelector("#tix .pp");
        pp.scrollLeft = 2 * pp.clientWidth;
      });
      await settled(page, 2, "a swipe to Tess's page");
      assert.equal((await band(page)).parts[0], "TESS’S CODE", "a swipe turns it too");
      assert.equal((await band(page)).bg, VERMILION);
      await noSideways(page);
    },
  },
  {
    name: "#142 A at 320 with a 12-letter name: the name alone in the band, the rest on the right, nothing off the side",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      const be = await ticketed({ flight: false, who: ["Mika", "Aron", "Christabella"], rename: ["Tess", "Christabella"] });
      await ready(page, { backend: be, me: "Aron" });
      await showTicket(page);
      await pick(page, "Christabella");
      await until(async () => (await band(page)).ot, "the band turns");
      assert.deepEqual((await band(page)).parts, ["CHRISTABELLA", "他人の券’s code, not yours"]);
      await noSideways(page);
    },
  },
  {
    name: "#140 C with #142 A: a flight's stub on another person's code: the band vermilion with the name, the sentence kept under it",
    async run({ page }) {
      const be = await ticketed();
      // This flight departs 14:00 and it is 13:20: check-in is still open, so tick it off to see the plain stub.
      await page.addInitScript((id) => { try { localStorage.setItem("mat.checkin", JSON.stringify([id])); } catch {} }, SKY);
      await ready(page, { backend: be, me: "Mika" });
      await showTicket(page);
      await pick(page, "Aron");
      await until(async () => (await band(page)).ot, "the band turns");
      const b = await band(page);
      assert.deepEqual(b.parts, ["ARON’S CODE", "他人の券Not yours", "Your boarding pass is in the airline app after check-in."]);
      assert.equal(b.fl, true);
      assert.equal(b.bg, VERMILION);
      await expectText(page, "#tix .fl-t", "搭乗 Boards13:20departs 14:00");
      await noSideways(page);
      if (SHOT_DIR) {
        fs.mkdirSync(SHOT_DIR, { recursive: true });
        await page.evaluate(() => (document.querySelector("#tix .ov").scrollTop = 0));
        await page.screenshot({ path: path.join(SHOT_DIR, "pilot-a-140C-142A-other-390.png") });
      }
      // Back on Mika's own code: the flight's band again.
      await pick(page, "Mika");
      await until(async () => !(await band(page)).ot, "the band goes back");
      assert.equal((await band(page)).parts[0], "航空券E-ticket, not a boarding pass");
    },
  },
  // ---- #180 C: online check-in ----
  {
    name: "#180 C: while check-in is open the strip at the top says so on every tab, a tap opens the stub, whose row says it with a Checked in key; the key ticks this phone only; the stub is then as before",
    async run({ page }) {
      // Boards 15:30, departs 16:30: it is 13:20, so check-in has been open since 15:30 the day before and closes at 15:30.
      const be = await ticketed({ boards: "15:30", time: "16:30" });
      await ready(page, { backend: be, me: "Mika" });
      // The pictures are saved first (the saving line has the strip until they are all here), then check-in is said.
      await until(() => page.evaluate(() => { const n = document.getElementById("net"); return !n.hidden && n.classList.contains("is-amber") && /Check-in is open/.test(n.textContent); }), "the amber strip says check-in is open");
      assert.equal(await text(page, "#netWords"), "搭乗手続Check-in is open · Kumo Air 204 to Sapporo · airline app");
      assert.equal(await page.evaluate(() => document.getElementById("netKey").hidden), true, "no key on the strip");
      // Every tab.
      await page.click('#nav button[data-tab="money"]');
      assert.equal(await text(page, "#netWords"), "搭乗手続Check-in is open · Kumo Air 204 to Sapporo · airline app");
      await page.click('#nav button[data-tab="days"]');
      // A tap opens that flight's stub, with the row in place of the sentence.
      await page.click("#netWords");
      await until(() => page.evaluate(() => !!document.querySelector("#tix .tstub .fl-ci")), "the stub shows the check-in row");
      assert.deepEqual((await band(page)).parts.slice(2), [], "the sentence about the airline's app stands aside while the row says it");
      await expectText(page, "#tix .fl-ci", "搭乗手続Online check-in is openDo it in the airline app. Your boarding pass comes there.済Checked in");
      assert.equal(await page.getAttribute("#flCheckedIn", "aria-label"), "I have checked in for Kumo Air 204 to Sapporo");
      assert.ok((await page.evaluate(() => document.getElementById("flCheckedIn").getBoundingClientRect().height)) >= 43, "44 px to touch");
      await torn(page);
      await page.click("#flCheckedIn");
      await until(() => page.evaluate(() => !document.querySelector("#tix .fl-ci")), "the row goes");
      assert.deepEqual((await band(page)).parts.slice(2), ["Your boarding pass is in the airline app after check-in."], "exactly the stub as before");
      assert.equal(await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem("mat.checkin")))), JSON.stringify([SKY]));
      assert.equal(await page.evaluate(() => document.activeElement.parentElement.className), "oa-top", "focus on Put it back");
      await page.click("#tix .oa-top button");
      await atRest(page, "#tix", { open: false, cls: "is-open" }).catch(() => {});
      await until(() => page.evaluate(() => document.getElementById("tix").hidden), "the stub is put back");
      await until(() => page.evaluate(() => document.getElementById("net").hidden), "ticked: the strip goes");
      // Nothing went to the backend: only this phone's tick.
      assert.equal(be.requests.filter((r) => /heck/.test(r.action)).length, 0);
      // Opened again later on this phone: still ticked.
      await page.reload();
      await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the trip loads");
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => document.getElementById("net").hidden), true);
    },
  },
  {
    name: "#180 C: check-in is not said in the last 30 minutes before departure, for a flight not marked Boarding pass, or when the codes are only others'",
    async run({ page }) {
      // Boards 12:50, departs 13:40, now 13:20: check-in closed at 13:10.
      const be = await ticketed({ boards: "12:50", time: "13:40" });
      await ready(page, { backend: be, me: "Mika" });
      await page.waitForTimeout(400);
      assert.equal(await page.evaluate(() => document.getElementById("net").hidden), true, "at boarding: nothing");
      await showTicket(page);
      assert.equal(await page.evaluate(() => document.querySelectorAll("#tix .fl-ci").length), 0);
      assert.equal((await band(page)).parts.length, 3, "the stub as before");
    },
  },
  {
    name: "#180 C: a plain ticket is not a flight; another person's codes alone do not say check-in to you",
    async run({ page }) {
      const be = await ticketed({ flight: false });
      await ready(page, { backend: be, me: "Mika" });
      await page.waitForTimeout(400);
      assert.equal(await page.evaluate(() => document.getElementById("net").hidden), true);
    },
  },
  {
    name: "#180 C: the window closes with the clock: 30 minutes before departure (an airline not in the table) the strip goes by itself",
    async run({ page }) {
      const be = await ticketed({ boards: "13:50", time: "14:20" });
      await ready(page, { backend: be, me: "Mika" });
      await until(() => page.evaluate(() => /Check-in is open/.test(document.getElementById("net").textContent)), "the strip says it");
      await advance(page, be, 31 * 60000);
      await until(() => page.evaluate(() => document.getElementById("net").hidden), "13:51: past 13:50 (departure less 30 minutes), the strip goes");
    },
  },
  {
    name: "#180 C: a flight marked Boarding pass with no picture yet: the strip says it, its stub (the still-to-come paper) has the same row",
    async run({ page }) {
      const be = await comingFlight({ boards: "15:30", time: "16:30" });
      await ready(page, { backend: be, me: "Mika" });
      await until(() => page.evaluate(() => /Check-in is open/.test(document.getElementById("net").textContent)), "the strip says check-in is open");
      await page.click("#netWords");
      await until(() => page.evaluate(() => !!document.querySelector("#tix .tstub.is-later .fl-ci")), "the paper has the row");
      await expectText(page, "#tix .fl-ci", "搭乗手続Online check-in is openDo it in the airline app. Your boarding pass comes there.済Checked in");
      await page.click("#flCheckedIn");
      await until(() => page.evaluate(() => !document.querySelector("#tix .fl-ci")), "ticked");
    },
  },
  {
    name: "#180 C at 320: the strip is one line with the flight's title cut short; the stub's row fits",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      const be = await ticketed({ boards: "15:30", time: "16:30" });
      await ready(page, { backend: be, me: "Mika" });
      await until(() => page.evaluate(() => /Check-in is open/.test(document.getElementById("net").textContent)), "the strip says check-in is open");
      const r = await page.evaluate(() => {
        const n = document.getElementById("net").getBoundingClientRect();
        return { side: document.scrollingElement.scrollWidth <= innerWidth, h: Math.round(n.height), right: n.right <= innerWidth };
      });
      assert.equal(r.side, true);
      assert.ok(r.h <= 50, "one line (two would be about 64): " + r.h);
      await page.click("#netWords");
      await until(() => page.evaluate(() => !!document.querySelector("#tix .tstub .fl-ci")), "the row");
      await torn(page);
      await noSideways(page);
      assert.equal(await page.evaluate(() => { const b = document.querySelector("#tix .fl-ci button").getBoundingClientRect(); return b.right <= innerWidth; }), true);
    },
  },
  {
    name: "#140: Boards in the stop's Ticket part shows with Boarding pass, saves to Stops.boards, and the stub prints it",
    async run({ page }) {
      const be = await ticketed({ boards: "" });
      await ready(page, { backend: be, me: "Mika" });
      await openRow(page);
      await page.dispatchEvent(row(SKY) + " .r-edit", "click");
      await atRest(page, "#stop", { message: "the stop sheet opens" });
      assert.equal(await page.getAttribute("#stTix [data-later='boarding']", "aria-pressed"), "true");
      assert.equal(await page.isVisible("#stBoards"), true, "Boards shows with Boarding pass");
      await page.click("#stTix [data-later='']");
      assert.equal(await page.isVisible("#stBoards"), false, "and goes with No");
      await page.click("#stTix [data-later='boarding']");
      await page.fill("#stBoards", "13:20");
      await page.dispatchEvent("#stSave", "click");
      await atRest(page, "#stop", { open: false, timeout: 15000, message: "the sheet closes" });
      await until(() => (be.fake.tables.Stops.find((s) => s.id === SKY) || {}).boards === "13:20", "saved in Stops.boards");
      await showTicket(page);
      await expectText(page, "#tix .fl-t", "搭乗 Boards13:20departs 14:00");
      assert.equal(await text(page, "#tix .fl-t b"), "13:20");
    },
  },
];
