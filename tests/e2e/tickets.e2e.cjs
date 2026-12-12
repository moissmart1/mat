// The real ticket on a stop, shown: the 券 box and 切符 Show ticket on the day
// ticket, and the stub torn off and held up (js/views/stub.js), at the four
// sizes the owner uses (a phone 393 x 852, a small phone 320 x 568, a phone sideways
// 844 x 390, a computer 1440 x 900). The plan is tests/fixtures/plan.json;
// it is 13:20 on Dec 12 in Japan. Every picture is drawn by the test
// (tests/e2e/pictures.cjs); nothing in them is real.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const { WITH_PLAN, makeBackend, open, advance, until, atRest, text, expectText, refusedAMinuteAgo } = require("./helpers.cjs");
const { png } = require("./pictures.cjs");

const SHOTS = require("./shots.cjs")("tickets");
const D12 = "2037-12-12";
const SKY = "planstop1203"; // 14:00, the next stop: three per-person codes
const MEIJI = "planstop1201"; // 09:00: one code for all three
const LUNCH = "planstop1202"; // 12:30: a PDF's two pages
const DINNER = "planstop1204"; // 19:00: a number alone: a booking (version 50), its slip, never a stub
const NOON12 = Date.parse("2037-12-12T13:20:00+09:00");
const KEY = "test-key";
const JPEG = require("../fixtures/picture.json").jpeg;

const SIZES = [
  { tag: "393", viewport: { width: 393, height: 852 } },
  { tag: "320", viewport: { width: 320, height: 568 } },
  { tag: "844", viewport: { width: 844, height: 390 } },
  { tag: "1440", viewport: { width: 1440, height: 900 }, mobile: false },
];

let n = 0;
const tid = () => "tkt" + String(++n).padStart(9, "0");
const as = (backend, action, args, actor = "Aron") => backend.fake({ key: KEY, actor, action, args });

// A backend with the four kinds of ticket on Dec 12, added from "another phone".
async function ticketed() {
  const backend = makeBackend(WITH_PLAN, { now: NOON12 });
  const add = async (stop, who, seat, page, data, mime = "image/png", w = 300, h = 300) => {
    const r = await as(backend, "addTicket", { ticket: { id: tid(), stop, who, seat, page, mime, w, h, data } });
    assert.equal(r.ok, true, r.message);
    return r.data.ticket;
  };
  await as(backend, "updateStop", { id: SKY, patch: { tkRef: "TEST-3001", tkName: "MIKA", tkPeople: "3 adults" } });
  await add(SKY, "Mika", "Car 7 · 10A", 1, png(300, 300, 11));
  await add(SKY, "Aron", "Car 7 · 10B", 1, png(300, 300, 23));
  await add(SKY, "Tess", "Car 7 · 10C", 1, png(300, 300, 37));
  await as(backend, "updateStop", { id: MEIJI, patch: { tkRef: "TEST-1101", tkName: "ARON", tkPeople: "3", tkSeat: "Group 4" } });
  await add(MEIJI, "", "", 1, png(300, 300, 51));
  await as(backend, "updateStop", { id: LUNCH, patch: { tkRef: "TEST-1230", tkName: "TESS" } });
  await add(LUNCH, "", "", 1, png(300, 424, 61), "image/png", 300, 424);
  await add(LUNCH, "", "", 2, png(300, 424, 62), "image/png", 300, 424);
  await as(backend, "updateStop", { id: DINNER, patch: { tkRef: "0412", tkName: "MIKA", tkPeople: "3" } });
  return backend;
}

async function ready(page, opts) {
  const backend = await open(page, { tab: "days", ...opts });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
  return backend;
}
const row = (id) => '#rail .pg[data-date="' + D12 + '"] .r[data-id="' + id + '"]';
const solid = (page, id) => page.evaluate((sel) => {
  const b = document.querySelector(sel + " .tk-mark b");
  return !!b && !b.classList.contains("is-dash");
}, row(id));
// Every picture of the day reached this phone's keep.
const allKept = (page) => until(async () => (await Promise.all([SKY, MEIJI, LUNCH].map((id) => solid(page, id)))).every(Boolean), "every picture is on this phone", 10000);

// Opens a stop (a dispatched click: a real one on a row still sliding open
// is retried with scrolls that move the strip) and waits for it to finish opening.
async function openRow(page, id) {
  const isOpen = await page.evaluate((sel) => document.querySelector(sel).classList.contains("is-open"), row(id));
  if (!isOpen) await page.dispatchEvent(row(id) + " .r-b", "click");
  await until(() => page.evaluate((sel) => {
    const r = document.querySelector(sel);
    const d = r.querySelector(".r-more > div");
    return r.classList.contains("is-open") && d && d.clientHeight === d.scrollHeight;
  }, row(id)), "the stop opens");
}
async function showTicket(page, id) {
  await openRow(page, id);
  await page.dispatchEvent(row(id) + " .r-tk", "click");
  await until(() => page.evaluate(() => {
    const t = document.getElementById("tix");
    return !!t && !t.hidden && !!t.querySelector(".tstub");
  }), "the stub is up");
  // Its pictures drawn (or their places said).
  await until(() => page.evaluate(() => [...document.querySelectorAll("#tix .stub-code")].every((c) => {
    const img = c.querySelector("img");
    return (img && img.complete && img.naturalWidth > 0) || c.querySelector(".miss");
  })), "the stub's pictures draw");
  await torn(page);
}
// The tear has finished (measuring or shooting mid-flight sees it scaled and tilted).
// A redraw (a picture arriving) replaces the stub and cancels the old one's
// tear (AbortError): wait on the tear of the stub that is up now.
const torn = (page) => page.evaluate(async () => {
  for (;;) {
    try {
      return await Promise.all(document.getElementById("tix").getAnimations({ subtree: true }).filter((a) => a.animationName === "tear").map((a) => a.finished));
    } catch (e) {
      if (e.name !== "AbortError") throw e;
    }
  }
});
const shot = async (page, name) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: SHOTS + "/" + name + ".png" });
};
const SHOT_DIR = process.env.MAT_TAB_SHOTS || "";
const shotTo = async (page, name) => {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: SHOT_DIR + "/" + name + ".png" });
};
const noSideways = async (page) => {
  const w = await page.evaluate(() => ({
    doc: document.scrollingElement.scrollWidth <= innerWidth,
    ov: (() => { const o = document.querySelector("#tix .ov"); return !o || o.scrollWidth <= o.clientWidth; })(),
    stub: (() => { const s = document.querySelector("#tix .tstub"); return !s || s.getBoundingClientRect().right <= innerWidth + 0.5; })(),
  }));
  assert.deepEqual(w, { doc: true, ov: true, stub: true });
};
// An enlarged page fits the screen's width (#167): the whole code in view, nothing sideways; it can still be pinched.
const zoomFits = async (page) => {
  await until(() => page.evaluate(() => { const i = document.querySelector("#tix .zoom img"); return !!i && i.complete && i.naturalWidth > 0; }), "the enlarged page has drawn");
  const f = await page.evaluate(() => {
    const z = document.querySelector("#tix .zoom");
    const zr = z.getBoundingClientRect();
    const r = z.querySelector("img").getBoundingClientRect();
    return {
      // Inside the layer both ways (sideways, by its height: fix round 1, M3); object-fit draws the page within this box.
      inside: r.left >= zr.left - 0.5 && r.right <= zr.right + 0.5 && r.right <= innerWidth + 0.5 && r.bottom <= Math.min(zr.bottom, innerHeight) + 0.5 && getComputedStyle(z.querySelector("img")).objectFit === "contain",
      full: Math.abs(r.width - z.clientWidth) <= 1,
      sideways: z.scrollWidth > z.clientWidth,
      // pan-x pan-y pinch-zoom is read back as "manipulation".
      pinch: /pinch-zoom|manipulation|^auto$/.test(getComputedStyle(z).touchAction),
    };
  });
  assert.deepEqual(f, { inside: true, full: true, sideways: false, pinch: true });
};
const closeStub = async (page) => {
  await page.click("#tix [data-close]");
  await until(() => page.evaluate(() => document.getElementById("tix").hidden), "the stub goes");
};

const cases = [];
for (const size of SIZES) {
  const base = { viewport: size.viewport, ...(size.mobile === false ? { mobile: false } : {}) };

  cases.push({
    name: size.tag + ": three per-person codes, mine first; the seals and the facts follow; Put it back",
    ...base,
    async run({ page }) {
      const backend = await ticketed();
      // Mika has chosen a picture; Aron and Tess have not.
      backend.fake.primitives.updateWhere_("People", "name", "Mika", { photo: JPEG });
      await ready(page, { backend, me: "Aron" });
      await allKept(page);
      // Aron's own code (whose, issue #83): his seat, then 1 of 3 on the key.
      await expectText(page, row(SKY) + " .tk-mark", "券 ARYours · Car 7 · 10B");
      await openRow(page, SKY);
      await expectText(page, row(SKY) + " .r-tk", "切符Show ticketYours · 1 of 3");
      // The booking link stays, beside it, quieter.
      assert.equal(await text(page, row(SKY) + " .r-map.alt"), "Ticket or booking ↗");
      await shot(page, "day-" + size.tag);
      await showTicket(page, SKY);
      assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("stub-open")), true);
      // Opens on this phone's person (Aron), then the others in trip order.
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#tix .pp-pg")].map((p) => p.dataset.who)), ["Aron", "Mika", "Tess"]);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#tix .who3 button")].map((b) => b.textContent)), ["AYou", "Mika", "TTess"]);
      // Mika's seal is his picture; the others keep their letter.
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#tix .who3 .seal")].map((s) => [s.classList.contains("has-pic"), !!s.querySelector("img"), s.classList.contains("is-on")])), [[false, false, true], [true, true, false], [false, false, false]]);
      // A picture arriving while the stub is open redraws the seal (Aron's, from another phone).
      backend.fake.primitives.updateWhere_("People", "name", "Aron", { photo: JPEG });
      await page.evaluate(() => globalThis.__matTest.store.refresh());
      await until(() => page.evaluate(() => !!document.querySelector("#tix .who3 button:nth-child(1) .seal img")), "Aron's picture redraws his seal");
      assert.equal(await page.evaluate(() => document.querySelector("#tix .who3 button:nth-child(1) .seal").classList.contains("is-on")), true);
      assert.equal(await text(page, "#tix .who3 button:nth-child(1)"), "You");
      if (size.tag === "393" || size.tag === "320") await shotTo(page, "switch" + (size.tag === "320" ? "-320" : ""));
      await expectText(page, "#tix .pp-pg .stub-who", "ARONあなたの券 Your codeCar 7 · 10B");
      await expectText(page, "#tix .facts", /予約番号Booking refTEST-3001.*名義Name on bookingMIKA.*人数People3 adults.*座席SeatCar 7 · 10B/);
      await expectText(page, "#tix .kept", "保存済On this phone. Works with no signal.");
      await expectText(page, "#tix .oa-top span", "手元 Out of the case");
      // The code on pure white, at least 280 px on a 393 phone.
      const code = await page.evaluate(() => {
        const box = document.querySelector("#tix .pp-pg .stub-code");
        const img = box.querySelector("img");
        return { w: img.getBoundingClientRect().width, bg: getComputedStyle(box).backgroundColor };
      });
      assert.equal(code.bg, "rgb(255, 255, 255)");
      if (size.tag === "393") assert.ok(code.w >= 280, "the code is " + code.w + " px");
      await noSideways(page);
      await shot(page, "stub-3codes-" + size.tag);
      // The third seal: Tess's page, and his seat in the facts.
      await page.click("#tix .who3 button:nth-child(3)");
      await until(async () => /10C/.test(await text(page, "#tix .facts")), "the facts follow the seal");
      await until(() => page.evaluate(() => {
        const pp = document.querySelector("#tix .pp");
        return Math.abs(pp.scrollLeft - 2 * pp.clientWidth) < 2;
      }), "the pages slide to Tess's");
      assert.equal(await page.evaluate(() => document.querySelector("#tix .who3 button:nth-child(3) .seal").classList.contains("is-on")), true);
      await shot(page, "stub-3codes-tess-" + size.tag);
      await closeStub(page);
      assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("stub-open")), false);
      // Focus is back on Show ticket.
      assert.equal(await page.evaluate((sel) => document.activeElement === document.querySelector(sel + " .r-tk"), row(SKY)), true);
    },
  });

  cases.push({
    name: size.tag + ": one code for all three, tap to enlarge; Escape puts it back",
    ...base,
    async run({ page }) {
      const backend = await ticketed();
      await ready(page, { backend });
      await allKept(page);
      await expectText(page, row(MEIJI) + " .tk-mark", "券 全One code for all of us");
      await showTicket(page, MEIJI);
      await expectText(page, "#tix .stub-who", "3名 · ALL THREEGroup 4");
      assert.equal(await page.evaluate(() => document.querySelectorAll("#tix .who3").length), 0);
      await expectText(page, "#tix .facts", /座席SeatGroup 4/);
      await noSideways(page);
      await shot(page, "stub-1code-" + size.tag);
      await page.click("#tix .stub-code.can-zoom");
      await until(() => page.evaluate(() => !!document.querySelector("#tix .zoom img")), "it is enlarged");
      await zoomFits(page);
      await shot(page, "stub-1code-zoom-" + size.tag);
      await page.keyboard.press("Escape");
      await until(() => page.evaluate(() => !document.querySelector("#tix .zoom") && !document.getElementById("tix").hidden), "Escape takes the enlarged picture away first");
      await page.keyboard.press("Escape");
      await until(() => page.evaluate(() => document.getElementById("tix").hidden), "Escape puts it back");
    },
  });

  cases.push({
    name: size.tag + ": a PDF's pages one under another; a tap on the dark puts it back",
    ...base,
    async run({ page }) {
      const backend = await ticketed();
      await ready(page, { backend });
      await allKept(page);
      await expectText(page, row(LUNCH) + " .tk-mark", "券 全2 pages for all of us");
      await showTicket(page, LUNCH);
      await expectText(page, "#tix .stub-who", "E-TICKETTap to enlarge");
      assert.equal(await page.evaluate(() => document.querySelectorAll("#tix .stub-code.is-page img").length), 2);
      const below = await page.evaluate(() => {
        const [a, b] = [...document.querySelectorAll("#tix .stub-code.is-page")].map((x) => x.getBoundingClientRect());
        return b.top >= a.bottom;
      });
      assert.equal(below, true);
      await noSideways(page);
      await shot(page, "stub-pdf-" + size.tag);
      await page.locator("#tix .stub-code.is-page").nth(1).click();
      await until(() => page.evaluate(() => !!document.querySelector("#tix .zoom img")), "the page is enlarged");
      await zoomFits(page);
      await shot(page, "stub-pdf-zoom-" + size.tag);
      await page.click("#tix .zoom-x");
      await until(() => page.evaluate(() => !document.querySelector("#tix .zoom")), "Back");
      await page.dispatchEvent("#tix .ov", "click");
      await until(() => page.evaluate(() => document.getElementById("tix").hidden), "the dark puts it back");
    },
  });

  cases.push({
    name: size.tag + ": a number alone, no picture: a booking; its slip opens the booking sheet, not the stub",
    ...base,
    async run({ page }) {
      const backend = await ticketed();
      await ready(page, { backend });
      await expectText(page, row(DINNER) + " .tk-mark", "予 Booking · 0412");
      await openRow(page, DINNER);
      assert.equal(await page.evaluate((s) => document.querySelectorAll(s + " .r-tk").length, row(DINNER)), 0, "no Show ticket");
      await page.dispatchEvent(row(DINNER) + " .r-bk", "click");
      await atRest(page, "#bks", { message: "the booking sheet opens" });
      assert.equal(await page.evaluate(() => document.getElementById("tix").hidden), true, "no stub");
      await expectText(page, "#bks .bks-say", "MIKA の名前で、19:00に予約しています。We have a booking for 3 at 19:00 under MIKA.");
      await expectText(page, "#bks .bks-kept", "文字Text only, always on this phone.");
      await noSideways(page);
      await shot(page, "booking-ref-" + size.tag);
      await page.click("#bksDone");
      await atRest(page, "#bks", { open: false });
    },
  });

  cases.push({
    name: size.tag + ": after one fetch it opens with no signal",
    ...base,
    async run({ page }) {
      const backend = await ticketed();
      await ready(page, { backend });
      await allKept(page);
      backend.failWith = "network";
      await page.reload();
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw from the cache");
      await until(() => solid(page, SKY), "the box is solid with no signal");
      await showTicket(page, SKY);
      assert.equal(await page.evaluate(() => [...document.querySelectorAll("#tix .stub-code img")].every((i) => i.naturalWidth > 0)), true);
      assert.equal(await page.evaluate(() => [...document.querySelectorAll("#tix img")].every((i) => i.src.startsWith("blob:"))), true);
      await expectText(page, "#tix .kept", "保存済On this phone. Works with no signal.");
      await shot(page, "stub-nosignal-" + size.tag);
    },
  });

  cases.push({
    name: size.tag + ": a picture not on this phone yet needs signal once, then saves",
    ...base,
    async run({ page }) {
      const backend = await ticketed();
      // Every ticket read fails as if there were no signal, and so does the
      // check (one failed read is no signal only once a check fails too, 2026-12-06).
      let block = true;
      const real = backend.handle.bind(backend);
      backend.handle = async (body) => {
        if (block && (body.action === "ticket" || body.action === "rev")) throw new Error("network");
        return real(body);
      };
      await ready(page, { backend });
      await until(() => page.evaluate((sel) => !!document.querySelector(sel + " .tk-mark b.is-dash"), row(MEIJI)), "the box is dashed");
      await expectText(page, row(MEIJI) + " .tk-mark", "券 全All of us · needs signal once");
      await shot(page, "day-needs-signal-" + size.tag);
      await showTicket(page, MEIJI);
      await expectText(page, "#tix .miss", /The picture is not on this phone yet\..*Until then, show the booking ref below/);
      await expectText(page, "#tix .kept", "未保存Not on this phone yet. Needs signal once.");
      assert.equal(await page.evaluate(() => document.querySelector("#tix .kept b").classList.contains("is-dash")), true);
      await expectText(page, "#tix .facts", /TEST-1101/);
      await noSideways(page);
      await shot(page, "stub-needs-signal-" + size.tag);
      // Signal comes back: the next check finds it, and the stub saves the picture.
      block = false;
      await advance(page, backend, 21000);
      await until(() => page.evaluate(() => {
        const img = document.querySelector("#tix .stub-code img");
        return !!img && img.naturalWidth > 0;
      }), "the picture saves and shows", 10000);
      await expectText(page, "#tix .kept", "保存済On this phone. Works with no signal.");
      await until(() => solid(page, MEIJI), "the box turns solid");
    },
  });
}

cases.push({
  name: "while the stub is up, a new release waits; it reloads once the stub is put back",
  async run({ page }) {
    const backend = await ticketed();
    await ready(page, { backend });
    await allKept(page);
    await showTicket(page, SKY);
    // The updater's own rule (js/app.js safeToReload): any "-open" on #phone holds a reload.
    assert.equal(await page.evaluate(() => /(^|\s)[a-z]+-open(\s|$)/.test(document.getElementById("phone").className)), true);
    await closeStub(page);
    assert.equal(await page.evaluate(() => /(^|\s)[a-z]+-open(\s|$)/.test(document.getElementById("phone").className)), false);
  },
});

cases.push({
  name: "no ticket anywhere (or before migrate): no box, no Show ticket, the stop as it was",
  async run({ page, newPhone }) {
    const backend = makeBackend({ ...WITH_PLAN, missingTabs: ["Tickets", "TicketData"], missingColumns: ["Stops.tk_ref", "Stops.tk_name", "Stops.tk_people", "Stops.tk_seat"] }, { now: NOON12 });
    await ready(page, { backend });
    await openRow(page, SKY);
    assert.equal(await page.evaluate(() => document.querySelectorAll("#rail .tk-mark, #rail .r-tk").length), 0);
    assert.equal(await page.evaluate(() => document.getElementById("tix").hidden), true);
    assert.equal(backend.requests.some((b) => b.action === "ticket"), false);
    assert.equal(await page.evaluate(() => document.getElementById("setTix").hidden), true, "no Ticket pictures row in You");
    const fresh = makeBackend(WITH_PLAN, { now: NOON12 });
    const other = await newPhone();
    await ready(other, { backend: fresh });
    await openRow(other, SKY);
    assert.equal(await other.evaluate(() => document.querySelectorAll("#rail .tk-mark, #rail .r-tk").length), 0);
  },
});

cases.push({
  name: "another phone removes a picture while the stub is up: it goes from the stub",
  async run({ page }) {
    const backend = await ticketed();
    await ready(page, { backend });
    await allKept(page);
    await showTicket(page, SKY);
    const t = backend.fake.tables.Tickets.find((x) => x.who === "Tess");
    await as(backend, "removeTicket", { id: t.id }, "Mika");
    await advance(page, backend, 21000);
    await until(() => page.evaluate(() => document.querySelectorAll("#tix .pp-pg").length === 2), "the stub shows two codes");
    await expectText(page, row(SKY) + " .tk-mark", "券 MIYours · Car 7 · 10A");
  },
});

cases.push({
  name: "You: Ticket pictures says how it fetches, and one tap changes it (kept on the phone)",
  async run({ page }) {
    const backend = await ticketed();
    await ready(page, { backend });
    await page.dispatchEvent("#youBtn", "click");
    await atRest(page, "#you", { message: "You opens" });
    await page.evaluate(() => document.getElementById("setTix").scrollIntoView({ block: "center" }));
    await expectText(page, "#setTix", "Ticket picturesEvery phone keeps every ticket, so they open with no signal. Up to about 50 MB in all.On Wi‑Fi and mobile");
    await shot(page, "you-tix-all-393");
    await page.dispatchEvent("#setTix", "click");
    await expectText(page, "#setTixV", "Only when I open one");
    await expectText(page, "#setTixS", "Downloaded when you open one. Each needs signal once.");
    assert.equal(await page.evaluate(() => localStorage.getItem("mat.tixFetch")), "open");
    await shot(page, "you-tix-open-393");
    await page.dispatchEvent("#setTix", "click");
    await expectText(page, "#setTixV", "On Wi‑Fi and mobile");
    assert.equal(await page.evaluate(() => localStorage.getItem("mat.tixFetch")), "all");
  },
});

cases.push({
  name: "Only when I open one: nothing is fetched in the background; Show ticket fetches its own, and only those",
  async run({ page }) {
    const backend = await ticketed();
    await ready(page, { backend, storage: { "mat.tixFetch": "open" } });
    await advance(page, backend, 21000);
    await until(() => page.evaluate((sel) => !!document.querySelector(sel + " .tk-mark b.is-dash"), row(SKY)), "the box is dashed");
    assert.equal(backend.requests.filter((b) => b.action === "ticket").length, 0, "nothing in the background");
    await showTicket(page, SKY);
    await until(() => page.evaluate(() => [...document.querySelectorAll("#tix .stub-code img")].length === 3), "the stub fetches its three codes", 10000);
    const asked = backend.requests.filter((b) => b.action === "ticket").map((b) => b.args.id);
    const sky = backend.fake.tables.Tickets.filter((t) => t.stop === SKY).map((t) => t.id);
    assert.deepEqual(asked.sort(), sky.sort());
    await closeStub(page);
    await until(() => solid(page, SKY), "its box turns solid");
    assert.equal(await page.evaluate((sel) => !!document.querySelector(sel + " .tk-mark b.is-dash"), row(MEIJI)), true, "the others still need signal once");
  },
});

// What the phone's picture keep holds (opening it makes an empty one if it is gone).
const keptIds = (page) => page.evaluate(() => new Promise((resolve) => {
  const r = indexedDB.open("mat-tickets", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("pics");
  r.onsuccess = () => {
    const db = r.result;
    const q = db.transaction("pics", "readonly").objectStore("pics").getAllKeys();
    q.onsuccess = () => { db.close(); resolve(q.result.length); };
    q.onerror = () => { db.close(); resolve(-1); };
  };
  r.onerror = () => resolve(-1);
}));

cases.push({
  name: "version 28: a refused key takes every ticket picture off the phone",
  async run({ page }) {
    const backend = await ticketed();
    await ready(page, { backend, own: "Aron" });
    await allKept(page);
    assert.equal(await keptIds(page), 6);
    backend.fake.world.cancelLinkForPerson2(); // Aron
    await refusedAMinuteAgo(page);
    await page.evaluate(() => globalThis.__matTest.store.checkRev());
    await until(() => page.evaluate(() => { const g = document.getElementById("gate"); return !!g && !g.hidden; }), "the no-key screen shows");
    await until(async () => (await keptIds(page)) === 0, "no picture is left on the phone");
    // No picture is drawn anywhere. (The Days rail under the no-key screen is
    // left as it was drawn: version 28's own behaviour, reported, not changed here.)
    assert.equal(await page.evaluate(() => document.querySelectorAll("img[src^='blob:']").length), 0);
    assert.equal(await page.evaluate(() => document.getElementById("tix").hidden), true);
  },
});

cases.push({
  name: "version 28: Forget this phone takes every ticket picture off, with the stub up",
  async run({ page }) {
    const backend = await ticketed();
    await ready(page, { backend, own: "Mika" });
    await allKept(page);
    await showTicket(page, SKY);
    await page.keyboard.press("Escape");
    await page.dispatchEvent("#youBtn", "click");
    await atRest(page, "#you", { message: "You opens" });
    await page.dispatchEvent("#setForget", "click");
    await page.dispatchEvent("#setForget", "click");
    await until(() => page.evaluate(() => { const g = document.getElementById("gate"); return !!g && !g.hidden; }), "the no-key screen shows");
    await until(async () => (await keptIds(page)) === 0, "no picture is left on the phone");
    assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("mat.")).length), 0);
  },
});

// Issue #170: the booking line's seat is the person's the booking is under (Mika's here, and this
// phone is his): never on Aron's code; each page's own seat stands in its head; an e-ticket's seat is at the top.
cases.push({
  name: "#170: the organiser's seat from the booking line is only on his own page; the seat sits at the top of an e-ticket",
  viewport: { width: 393, height: 852 },
  async run({ page }) {
    const backend = makeBackend(WITH_PLAN, { now: NOON12 });
    const add = async (stop, who, seat, pg) => {
      const r = await as(backend, "addTicket", { ticket: { id: tid(), stop, who, seat, page: pg, mime: "image/png", w: 300, h: 300, data: png(300, 300, 40 + pg + who.length) } });
      assert.equal(r.ok, true, r.message);
    };
    await as(backend, "updateStop", { id: SKY, patch: { tkRef: "TEST-3001", tkName: "MIKA", tkSeat: "Car 7 · 10A" } });
    await add(SKY, "Mika", "", 1);
    await add(SKY, "Aron", "", 1);
    await add(SKY, "Tess", "Car 7 · 10C", 1);
    await as(backend, "updateStop", { id: LUNCH, patch: { tkRef: "TEST-1230", tkSeat: "Car 3 · 5D" } });
    await add(LUNCH, "", "", 1);
    await add(LUNCH, "", "", 2);
    await ready(page, { backend });
    await showTicket(page, SKY);
    const pages = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#tix .pp-pg")].map((p) => [p.dataset.who, p.querySelector(".stub-who > span:last-child").textContent])));
    assert.deepEqual(await pages(), { Aron: "", Mika: "Car 7 · 10A", Tess: "Car 7 · 10C" }, "each page's head has its own seat only");
    // This phone is Mika's: the booking is under his name, so its seat is his, in the facts too.
    await expectText(page, "#tix .facts", /座席SeatCar 7 · 10A/);
    await page.click("#tix .who3 button:nth-child(2)");
    await until(async () => !/座席/.test(await text(page, "#tix .facts")), "Aron's page: no seat that is not his");
    await page.click("#tix .who3 button:nth-child(3)");
    await until(async () => /座席SeatCar 7 · 10C/.test(await text(page, "#tix .facts")), "Tess's own seat in the facts");
    await closeStub(page);
    await showTicket(page, LUNCH);
    await expectText(page, "#tix .stub-who", "E-TICKETCar 3 · 5D");
    await expectText(page, "#tix .facts", /座席SeatCar 3 · 5D/);
    await noSideways(page);
  },
});

// Fix round 1 (I1): a booking line that names none of us is the group's: on every person's page,
// head and facts, said to be all of ours; never anyone's own seat, never lost.
cases.push({
  name: "#170 fix round 1: a seat line naming nobody stands on every person's page as the group's seats",
  viewport: { width: 393, height: 852 },
  async run({ page }) {
    const backend = makeBackend(WITH_PLAN, { now: NOON12 });
    for (const who of ["Mika", "Aron", "Tess"]) {
      const r = await as(backend, "addTicket", { ticket: { id: tid(), stop: SKY, who, seat: "", page: 1, mime: "image/png", w: 300, h: 300, data: png(300, 300, 60 + who.length) } });
      assert.equal(r.ok, true, r.message);
    }
    await as(backend, "updateStop", { id: SKY, patch: { tkRef: "TEST-3001", tkName: "", tkSeat: "Car 6, 15-A/B/C" } });
    await ready(page, { backend });
    await showTicket(page, SKY);
    const heads = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#tix .pp-pg")].map((p) => [p.dataset.who, p.querySelector(".stub-who > span:last-child").textContent])));
    const all = "Car 6, 15-A/B/C, all of us";
    assert.deepEqual(heads, { Mika: all, Aron: all, Tess: all });
    await expectText(page, "#tix .facts", /座席SeatCar 6, 15-A\/B\/C, all of us/);
    await page.click("#tix .who3 button:nth-child(2)");
    await until(async () => (await text(page, "#tix .facts")).includes("座席SeatCar 6, 15-A/B/C, all of us"), "the facts keep the group's seats on Aron's page");
    await noSideways(page);
  },
});

// #169 B and #185: the stub says it is out of the case, then used 2 hours after the stop's time;
// a held or past stop shows no booking words.
cases.push({
  name: "#169 B, #185: Used after the stop's time, the band is the stub's date; booking words go from a held or past stop",
  viewport: { width: 393, height: 852 },
  async run({ page }) {
    const backend = await ticketed();
    await as(backend, "updateStop", { id: MEIJI, patch: { detail: "Express · To book" } });
    await as(backend, "updateStop", { id: SKY, patch: { detail: "Window seat | Book by Dec 1" } });
    await as(backend, "updateStop", { id: DINNER, patch: { detail: "To book" } });
    const second = await as(backend, "addTicket", { ticket: { id: tid(), stop: SKY, who: "Aron", seat: "", page: 2, mime: "image/png", w: 300, h: 300, data: png(300, 300, 77) } });
    assert.equal(second.ok, true, second.message);
    await ready(page, { backend, me: "Aron" });
    await allKept(page);
    const sub = (id) => page.evaluate((sel) => { const s = document.querySelector(sel + " .r-s"); return s ? s.textContent : null; }, row(id));
    assert.equal(await sub(MEIJI), "Express", "held and past: the words go");
    const skySub = await sub(SKY);
    assert.ok(skySub.endsWith("Window seat") && !/Book by/.test(skySub), "held (three codes, one is mine): the words go: " + skySub);
    assert.equal(await sub(DINNER), null, "a past stop with nothing left shows no detail line");
    await showTicket(page, MEIJI);
    await expectText(page, "#tix .oa-top span", "使用済 Used · Sat Dec 12");
    await expectText(page, "#tix .stub-band", /^12月12日\(土\)Sat Dec 12Day \d+$/);
    await expectText(page, "#tix .stub-w", "Express");
    await closeStub(page);
    await showTicket(page, SKY);
    await expectText(page, "#tix .oa-top span", "手元 Out of the case");
    await expectText(page, "#tix .stub-w", "Window seat");
    // #187: with two pages for one person, each enlarges by the person's name as written.
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#tix .pp-pg[data-who="Aron"] .stub-code.can-zoom')].map((b) => b.getAttribute("aria-label"))), ["Enlarge Aron’s code, 1 of 2", "Enlarge Aron’s code, 2 of 2"]);
  },
});

// #150: two pictures of one person that both say page 1 (two documents, not copies) are told apart.
cases.push({
  name: "#150: two page-1 pictures for one person are numbered 1 of 2 and 2 of 2 in the labels",
  viewport: { width: 393, height: 852 },
  async run({ page }) {
    const backend = await ticketed();
    const second = await as(backend, "addTicket", { ticket: { id: tid(), stop: SKY, who: "Aron", seat: "", page: 1, mime: "image/png", w: 200, h: 340, data: png(200, 340, 55) } });
    assert.equal(second.ok, true, second.message);
    await ready(page, { backend, me: "Aron" });
    await allKept(page);
    await showTicket(page, SKY);
    const got = await page.evaluate(() => [...document.querySelectorAll('#tix .pp-pg[data-who="Aron"] .stub-code.can-zoom')].map((b) => [b.getAttribute("aria-label"), b.querySelector("img").alt]));
    assert.equal(got.length, 2);
    assert.notEqual(got[0][0], got[1][0], "the spoken labels differ");
    assert.deepEqual(got.map((g) => g[0]), ["Enlarge Aron’s code, 1 of 2", "Enlarge Aron’s code, 2 of 2"], "as shown, top to bottom");
    assert.deepEqual(got.map((g) => g[1]), ["Aron’s code, 1 of 2", "Aron’s code, 2 of 2"], "as shown, top to bottom");
  },
});

module.exports = cases;
