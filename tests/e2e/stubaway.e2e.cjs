// A ticket left on screen (issue #142, behaviour only): after 30 minutes or
// more away (the stamp's "new open" rule, js/app.js), a stub left on another
// person's code goes back to this phone's own code on the same ticket, or is
// put away when there is none; under 30 minutes nothing changes. And while
// the stub covers the bottom bar, a tap where the bar is puts the stub away
// and does nothing else; the next tap reaches the bar. The plan is
// tests/fixtures/plan.json; it is 13:20 on Dec 12 in Japan. Every picture is
// drawn by the test (tests/e2e/pictures.cjs); names and data are made up.

const assert = require("node:assert/strict");
const { WITH_PLAN, makeBackend, open, advance, until, atRest, expectText } = require("./helpers.cjs");
const { png } = require("./pictures.cjs");

const D12 = "2037-12-12";
const SKY = "planstop1203"; // 14:00: per-person codes
const NOON12 = Date.parse("2037-12-12T13:20:00+09:00");
const MIN = 60000;
const KEY = "test-key";

let n = 0;
const tid = () => "tkt8" + String(++n).padStart(8, "0");
const as = (backend, action, args, actor = "Mika") => backend.fake({ key: KEY, actor, action, args });

// A backend with per-person codes on Shibuya Sky for `who`.
async function ticketed(who) {
  const backend = makeBackend(WITH_PLAN, { now: NOON12 });
  await as(backend, "updateStop", { id: SKY, patch: { tkRef: "TEST-3001", tkName: "MIKA", tkPeople: "3 adults" } });
  for (const [i, name] of who.entries()) {
    const r = await as(backend, "addTicket", { ticket: { id: tid(), stop: SKY, who: name, seat: "Car 7 · 10" + "ABC"[i], page: 1, mime: "image/png", w: 300, h: 300, data: png(300, 300, 11 + i) } });
    assert.equal(r.ok, true, r.message);
  }
  return backend;
}

const row = (id) => '#rail .pg[data-date="' + D12 + '"] .r[data-id="' + id + '"]';

async function ready(page, opts) {
  const backend = await open(page, { tab: "days", ...opts });
  await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the trip loads");
  await until(() => page.evaluate((sel) => !!document.querySelector(sel), row(SKY)), "Shibuya Sky draws");
  return backend;
}

// Opens the stop, then Show ticket, and waits for the stub's pictures and its tear.
async function showTicket(page) {
  if (!(await page.evaluate((sel) => document.querySelector(sel).classList.contains("is-open"), row(SKY)))) await page.dispatchEvent(row(SKY) + " .r-b", "click");
  await until(() => page.evaluate((sel) => {
    const r = document.querySelector(sel);
    const d = r.querySelector(".r-more > div");
    return r.classList.contains("is-open") && d && d.clientHeight === d.scrollHeight;
  }, row(SKY)), "the stop opens");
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

// The per-person page in view: whose it is, by the ringed seal and by where the pages are scrolled to.
const inView = (page) => page.evaluate(() => {
  const pp = document.querySelector("#tix .pp");
  const pages = [...document.querySelectorAll("#tix .pp-pg")].map((p) => p.dataset.who);
  const at = Math.round(pp.scrollLeft / Math.max(1, pp.clientWidth));
  const on = [...document.querySelectorAll("#tix .who3 .seal")].findIndex((s) => s.classList.contains("is-on"));
  return { scrolled: pages[at], ringed: pages[on] };
});
const waitInView = (page, who, what) => until(async () => {
  const v = await inView(page);
  return v.scrolled === who && v.ringed === who;
}, what);
const stubUp = (page) => page.evaluate(() => !document.getElementById("tix").hidden);

// Picks a person's page with their seal and waits for it.
async function pick(page, who) {
  const i = await page.evaluate((w) => [...document.querySelectorAll("#tix .pp-pg")].findIndex((p) => p.dataset.who === w), who);
  await page.click("#tix .who3 button:nth-child(" + (i + 1) + ")");
  await waitInView(page, who, who + "'s page is in view");
}

const setHidden = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);
// Away for `ms` of the page's clock (and the backend's), then back.
const awayFor = async (page, be, ms) => {
  await setHidden(page, true);
  await advance(page, be, ms);
  await setHidden(page, false);
};
const idle = (page) => page.evaluate(() => globalThis.__matTest.store.idle());

// The middle of a bottom-bar button, and whether the stub is what a tap there reaches.
const middle = (page, sel) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, sel);
const coveredAt = (page, p) => page.evaluate(({ x, y }) => {
  const hit = document.elementFromPoint(x, y);
  return !!hit && !!hit.closest("#tix");
}, p);

module.exports = [
  {
    name: "Aron left on Mika's code: 29 minutes away changes nothing; 31 minutes away brings back his own code on the same ticket",
    async run({ page }) {
      const be = await ticketed(["Mika", "Aron", "Tess"]);
      await ready(page, { backend: be, me: "Aron" });
      await showTicket(page);
      await waitInView(page, "Aron", "the stub opens on Aron's own code");
      await pick(page, "Mika");
      await expectText(page, "#tix .pp-pg[data-who=\"Mika\"] .stub-who small", "Mika’s code, not yours");

      await awayFor(page, be, 29 * MIN);
      await idle(page);
      assert.equal(await stubUp(page), true, "under 30 minutes the stub stays up");
      assert.deepEqual(await inView(page), { scrolled: "Mika", ringed: "Mika" }, "under 30 minutes Mika's code stays in view");

      await awayFor(page, be, 31 * MIN);
      await waitInView(page, "Aron", "after 31 minutes Aron's own code is back in view");
      assert.equal(await stubUp(page), true, "the same ticket stays up");
      const same = await page.evaluate((id) => document.querySelector("#tix .stub-t").textContent === globalThis.__matTest.store.state.stops.find((s) => s.id === id).title, SKY);
      assert.equal(same, true, "the stub is still Shibuya Sky's");
      await expectText(page, "#tix .facts", /座席SeatCar 7 · 10B/);
    },
  },
  {
    name: "Aron on his own code: 31 minutes away leaves it as it is",
    async run({ page }) {
      const be = await ticketed(["Mika", "Aron", "Tess"]);
      await ready(page, { backend: be, me: "Aron" });
      await showTicket(page);
      await waitInView(page, "Aron", "the stub opens on Aron's own code");
      await awayFor(page, be, 31 * MIN);
      await idle(page);
      assert.equal(await stubUp(page), true);
      assert.deepEqual(await inView(page), { scrolled: "Aron", ringed: "Aron" });
    },
  },
  {
    name: "Aron with no code of his own on the ticket: 29 minutes away keeps Mika's up; 31 minutes away puts the stub away",
    async run({ page }) {
      const be = await ticketed(["Mika", "Tess"]);
      await ready(page, { backend: be, me: "Aron" });
      await showTicket(page);
      await waitInView(page, "Mika", "the stub opens on Mika's code");
      await awayFor(page, be, 29 * MIN);
      await idle(page);
      assert.equal(await stubUp(page), true, "under 30 minutes the stub stays up");
      await awayFor(page, be, 31 * MIN);
      await until(async () => !(await stubUp(page)), "after 31 minutes the stub is put away");
      assert.equal(await page.evaluate(() => document.getElementById("phone").classList.contains("stub-open")), false);
    },
  },
  {
    name: "Aron shown Mika's code alone on a ticket (no seals): 31 minutes away puts the stub away",
    async run({ page }) {
      const be = await ticketed(["Mika"]);
      await ready(page, { backend: be, me: "Aron" });
      await showTicket(page);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#tix .pp-pg")].map((p) => p.dataset.who)), ["Mika"]);
      await expectText(page, "#tix .stub-who small", "Mika’s code, not yours");
      await awayFor(page, be, 31 * MIN);
      await until(async () => !(await stubUp(page)), "after 31 minutes the stub is put away");
    },
  },
  {
    name: "the covered bottom bar: a tap on Ring up puts the stub away and opens nothing; the next tap opens the register",
    async run({ page }) {
      const be = await ticketed(["Mika", "Aron", "Tess"]);
      await ready(page, { backend: be, me: "Aron" });
      await showTicket(page);
      const ring = await middle(page, "#ring");
      assert.equal(await coveredAt(page, ring), true, "the stub covers Ring up");
      await page.mouse.click(ring.x, ring.y);
      await until(async () => !(await stubUp(page)), "the tap puts the stub away");
      await idle(page);
      assert.equal(await page.evaluate(() => document.getElementById("reg").classList.contains("is-open")), false, "the register did not open");
      assert.equal(await page.evaluate(() => document.querySelector("#vDays").classList.contains("is-active")), true, "still on Days");
      await page.mouse.click(ring.x, ring.y);
      await atRest(page, "#reg", { message: "the next tap opens the register" });
    },
  },
  {
    name: "the covered bottom bar at 320: a seal of the stub's own drawn over the bar does what it says, and the stub stays",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      const be = await ticketed(["Mika", "Aron", "Tess"]);
      await ready(page, { backend: be, me: "Aron" });
      await showTicket(page);
      // Scroll the stub so Tess's seal sits where the bar is under it.
      const at = await page.evaluate(() => {
        const ov = document.querySelector("#tix .ov");
        const seal = document.querySelector("#tix .who3 button:nth-child(3)");
        const nav = document.getElementById("nav").getBoundingClientRect();
        ov.scrollTop += seal.getBoundingClientRect().top + seal.offsetHeight / 2 - (nav.top + nav.height / 2);
        const r = seal.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        return { x, y, overBar: y >= nav.top && y < nav.bottom, hit: !!document.elementFromPoint(x, y).closest(".who3 button:nth-child(3)") };
      });
      assert.deepEqual([at.overBar, at.hit], [true, true], "Tess's seal is over the bar and takes the tap");
      await page.mouse.click(at.x, at.y);
      await waitInView(page, "Tess", "the seal shows Tess's code");
      assert.equal(await stubUp(page), true, "the stub stays up");
    },
  },
  {
    name: "the covered bottom bar at 320: a thumb on the code drawn over the bar leaves the stub up (fix round 1, M4)",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      const be = await ticketed(["Mika", "Aron", "Tess"]);
      await ready(page, { backend: be, me: "Aron" });
      await showTicket(page);
      // On a 568 px screen the lower part of Aron's code lies where the bar is under it: a point in that overlap.
      const at = await page.evaluate(() => {
        const code = document.querySelector('#tix .pp-pg[data-who="Aron"] .stub-code').getBoundingClientRect();
        const nav = document.getElementById("nav").getBoundingClientRect();
        const x = code.left + code.width / 2, y = (nav.top + Math.min(code.bottom, nav.bottom)) / 2;
        return { x, y, onCode: code.bottom > nav.top + 8 && !!document.elementFromPoint(x, y).closest(".stub-code") };
      });
      assert.equal(at.onCode, true, "the code is over the bar there");
      await page.mouse.click(at.x, at.y);
      await idle(page);
      assert.equal(await stubUp(page), true, "the stub stays up");
    },
  },
  {
    name: "the covered bottom bar: a tap on Money puts the stub away and stays on Days; the next tap goes to Money",
    async run({ page }) {
      const be = await ticketed(["Mika", "Aron", "Tess"]);
      await ready(page, { backend: be, me: "Aron" });
      await showTicket(page);
      const money = await middle(page, '#nav button[data-tab="money"]');
      assert.equal(await coveredAt(page, money), true, "the stub covers Money");
      await page.mouse.click(money.x, money.y);
      await until(async () => !(await stubUp(page)), "the tap puts the stub away");
      await idle(page);
      assert.equal(await page.evaluate(() => document.querySelector("#vDays").classList.contains("is-active")), true, "still on Days");
      // A tap on the stub itself, above the bar, still does what it did: nothing here.
      await showTicket(page);
      const head = await middle(page, "#tix .stub-h");
      await page.mouse.click(head.x, head.y);
      await idle(page);
      assert.equal(await stubUp(page), true, "a tap on the stub above the bar leaves it up");
      await page.mouse.click(money.x, money.y);
      await until(async () => !(await stubUp(page)), "the tap on the bar puts it away");
      await page.mouse.click(money.x, money.y);
      await until(() => page.evaluate(() => document.querySelector("#vMoney").classList.contains("is-active")), "the next tap goes to Money");
    },
  },
];
