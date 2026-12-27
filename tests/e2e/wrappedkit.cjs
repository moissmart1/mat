// Shared by wrappedreveal, wrappedmusic, wrappedbeat, wrappedlinks and wrappedinstant (*.e2e.cjs): the way to the cards of the optional section, and
// what is on them. The cards are invented (tests/fixtures/wrapped/).
//
// The page's clock is paused (helpers.cjs open): `pass` and `soon` move it on.
//
// MAT_SLOW=1 slows a run on purpose, for a case that only passes at full speed: every file of the app and every backend
// answer comes SLOW_MS late, and in Chrome the processor is CPU times as slow.

const { NOON12, WITH_PLAN, atRest, makeBackend, open, until, watchPlays } = require("./helpers.cjs");
const { desk } = require("../fixtures/wrapped/fixture.cjs");

const SLOW = process.env.MAT_SLOW === "1";
const SLOW_MS = 250;
const CPU = 6;
const LONG = SLOW ? 25000 : 15000; // what `until` waits at most
const late = () => new Promise((done) => setTimeout(done, SLOW_MS));
async function slowed(page, w) {
  if (!SLOW) return;
  const { gate } = w;
  w.gate = async (r) => {
    await late();
    return gate ? gate(r) : undefined;
  };
  await page.route(/^http:\/\/localhost:\d+\//, async (route) => {
    await late();
    await route.fallback().catch(() => {}); // the page has gone on
  });
  if (page.context().browser()?.browserType().name() !== "chromium") return;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
}

const pass = (page, ms) => page.clock.runFor(ms);
const soon = (page, check, message, arg, step = 100) => until(async () => {
  await page.clock.runFor(step);
  return page.evaluate(check, arg);
}, message, LONG);

// A fresh phone with the section up. before: runs in the page before the app. byHand: seen before, and opened from its
// row in Settings, with nothing fetched before; else it opens by itself. onDesk(w): before anything is
// asked.
async function phone(page, { own = "Mika", viewer = null, fixture, gate = null, before = null, byHand = false, calm = false, onDesk = null, backend = null, ...opts } = {}) {
  const be = backend || makeBackend({ ...WITH_PLAN, wrapped: {} }, { now: opts.nowMs || NOON12 });
  const w = be.wrapped || (be.wrapped = desk(be, fixture, { to: "all" }));
  if (onDesk) onDesk(w);
  w.gate = gate;
  await slowed(page, w);
  if (calm) await page.emulateMedia({ reducedMotion: "reduce" });
  if (byHand) await page.addInitScript(() => Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } }));
  if (before) await page.addInitScript(before);
  await watchPlays(page);
  await open(page, { tab: "days", ...opts, backend: be, own: viewer ? null : own, viewer, storage: { ...(byHand && { "mat.wrappedSeen": "1" }), ...opts.storage } });
  if (byHand) {
    await until(() => page.evaluate(() => globalThis.__matTest?.started === true), "the app has started", LONG);
    await page.click("#youBtn");
    await atRest(page, "#you");
    await page.click("#setWrapped");
    await until(() => page.evaluate(() => !document.getElementById("wrapped").hidden), "its row opens it", LONG);
  }
  return { w, backend: be };
}
const titled = (page) => soon(page, () => !document.getElementById("wrapped").hidden && document.querySelector("#wrapTake")?.dataset.mode === "first", "the opening screen");
const onCard = (page, name) => until(async () => {
  await page.clock.runFor(100);
  return (await is(page)).name === name;
}, "the card " + name, LONG);
// To its first card, by Skip.
async function toCards(page, opts) {
  const got = await phone(page, opts);
  await titled(page);
  await page.click("#wrapSkip");
  await onCard(page, "opener");
  if (opts && opts.still) return got; // the moment it came
  await pass(page, 1000);
  return got;
}

// fn(root, arg) in the page: root is the cards' own (a shadow root).
const cards = (page, fn, arg) => page.evaluate("(" + fn + ")(document.getElementById('wrapCards').shadowRoot, " + (JSON.stringify(arg) || "undefined") + ")");
const is = (page) => page.evaluate(() => {
  const root = document.getElementById("wrapCards")?.shadowRoot;
  const card = root && root.querySelector(".card.on");
  if (!card) return {};
  const { at, step } = globalThis.__matTest.wrapped.state();
  const v = root.querySelector("video");
  return {
    at, step, name: card.className.split(" ").filter((c) => !["card", "on"].includes(c))[0],
    state: ["asked", "told"].filter((c) => card.classList.contains(c)).join(), zoom: card.dataset.zoom,
    right: [...card.querySelectorAll("[data-pick].right")].map((n) => n.dataset.pick).join(), picked: [...card.querySelectorAll("[data-pick].picked")].map((n) => n.dataset.pick).join(),
    snd: (card.querySelector("[data-ask].cur") || { dataset: {} }).dataset.snd || "",
    reveal: [...card.querySelectorAll("[data-act=reveal]")].filter((n) => n.getClientRects().length).length,
    nudged: card.querySelectorAll(".nudge").length, t0: card.style.getPropertyValue("--t0"), gap: card.style.getPropertyValue("--gap"),
    video: v && { at: v.currentTime, paused: v.paused, muted: v.muted },
  };
});
const place = async (page) => { const s = await is(page); return s.name + " " + s.step; };
const go = async (page, i, step = 0) => {
  await page.evaluate(([i, step]) => globalThis.__matTest.wrapped.go(i, step), [i, step]);
  await pass(page, 1000);
};
const middle = (page, q) => cards(page, (root, q) => { const r = root.querySelector(q).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, q);
const press = async (page, q) => page.mouse.click(...(await middle(page, q)));
// A tap where there is nothing but the card, on its right or its left.
async function tap(page, side = "right") {
  const spot = await cards(page, (root, side) => {
    for (let y = 780; y > 100; y -= 10) {
      const x = side === "right" ? 330 : 30;
      const met = root.elementFromPoint(x, y);
      if (met && met.getRootNode() === root && !met.closest("button,[data-slide],[data-scrub],[data-guess]")) return [x, y];
    }
    return null;
  }, side);
  await page.mouse.click(...spot);
}

// late: what a slow backend answer waits, for a file that passes on more of them than the section's own reads.
module.exports = { SLOW, LONG, late, slowed, phone, titled, onCard, toCards, pass, soon, cards, is, place, go, middle, press, tap };
