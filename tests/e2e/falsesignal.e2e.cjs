// "No signal" on good Wi-Fi (the owner, 2026-12-06: "every single time").
// A phone back from the background sends several requests at once (the check,
// the planner's payments, the owner's ticket list); on a real phone the first
// of them often fail at once while the connection wakes. One request that got
// no answer must not say No signal on its own: the store asks once more, and
// in the first seconds back on screen only after they are over. A phone that
// says it has no network (Airplane Mode) still shows it at once, and a phone
// that really has no signal still shows it within seconds.
//
// Every name and place here is made up (the shared seed).

const assert = require("node:assert/strict");
const { SEED, open, advance, until } = require("./helpers.cjs");

const PLANNER_ID = "fakePlannerSheet_0123456789abcdefXYZ";
// Planner linked: every phone also asks for the planner's payments, at most every 10 minutes.
const LINKED = { ...SEED, plannerId: PLANNER_ID };
const MIN = 60000;

const state = (page) => page.evaluate(() => ({ online: globalThis.__matTest.store.state.online, status: globalThis.__matTest.store.state.status }));
const online = async (page) => (await state(page)).online;
const idle = (page) => page.evaluate(() => globalThis.__matTest.store.idle());
// Counts every draw made while the phone thinks it has no signal (each one would show the strip).
const watchOff = (page) => page.evaluate(() => {
  window.__offDraws = 0;
  window.__wentOff = false;
  globalThis.__matTest.store.subscribe(() => {
    if (globalThis.__matTest.store.state.online === false) {
      window.__offDraws++;
      window.__wentOff = true;
    }
  });
});
const wentOff = (page) => page.evaluate(() => window.__wentOff === true);
const strip = (page) => page.evaluate(() => {
  const n = document.getElementById("net");
  return !!n && n.getClientRects().length > 0 && /No signal|Can’t reach the trip sheet/.test(n.textContent || "");
});
const stripSays = (page) => page.evaluate(() => document.getElementById("net").textContent || "");
const setHidden = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);
// A moment of real time for the page to act on what just happened.
const settle = (page) => page.waitForTimeout(300);
// What the phone says of its network (navigator.onLine): false is Airplane Mode.
const phoneOnline = (page, on) => page.evaluate((v) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => v }), on);
const actions = (backend) => backend.requests.map((r) => r.action);

// The trip open and settled on Days, with signal.
async function ready(page, seed = LINKED) {
  const backend = await open(page, { seed, tab: "days" });
  await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready" && globalThis.__matTest.started === true), "the trip loads");
  await idle(page);
  assert.equal(await online(page), true);
  return backend;
}

// Every request fails like a dropped connection while fails() says so; the rest answer.
function flaky(backend, fails) {
  const real = backend.handle;
  const failed = [];
  backend.handle = async (body) => {
    if (fails(body)) {
      failed.push(body.action);
      throw new Error("network");
    }
    return real(body);
  };
  return failed;
}

// Away for `ms` (the page hidden, its clock moving), then back on screen.
async function away(page, backend, ms) {
  await setHidden(page, true);
  await advance(page, backend, ms);
  await setHidden(page, false);
}

module.exports = [
  {
    name: "back after 11 minutes, the requests sent at once fail and the next ones answer: never No signal",
    async run({ page }) {
      const backend = await ready(page);
      await watchOff(page);
      await setHidden(page, true);
      await advance(page, backend, 11 * MIN);
      // Everything sent at once on the return fails (the connection waking).
      // (A flag, not backend.now: advance() moves backend.now only after the page's timers have run.)
      let waking = true;
      const failed = flaky(backend, () => waking);
      await setHidden(page, false);
      await until(() => failed.includes("rev") && failed.includes("syncPayments"), "the check and the payments go out at once and fail");
      await settle(page);
      assert.equal(await online(page), true, "one failed burst is not no signal");
      const revs = actions(backend).filter((a) => a === "rev").length;
      waking = false;
      await advance(page, backend, 1500); // the check asks again, and is answered
      await until(() => actions(backend).filter((a) => a === "rev").length > revs, "the check's second try answers");
      await advance(page, backend, 2000); // past the first seconds back
      await idle(page);
      assert.equal(await online(page), true);
      assert.equal(await wentOff(page), false, "never drawn as no signal");
      assert.equal(await strip(page), false);
    },
  },
  {
    name: "back on screen, the connection takes 2 seconds to wake (both tries of the check fail): never No signal",
    async run({ page }) {
      const backend = await ready(page, SEED);
      await watchOff(page);
      await setHidden(page, true);
      await advance(page, backend, 5 * MIN);
      let waking = true;
      const failed = flaky(backend, () => waking);
      await setHidden(page, false);
      await until(() => failed.filter((a) => a === "rev").length === 1, "the first check fails");
      await advance(page, backend, 1500);
      await until(() => failed.filter((a) => a === "rev").length === 2, "its second try fails too");
      await settle(page); // (not idle(): a later ask may be waiting on the paused clock)
      assert.equal(await online(page), true, "not no signal in the first seconds back");
      waking = false;
      await advance(page, backend, 1600); // the first seconds are over: one more ask, which answers
      await idle(page);
      assert.equal(await online(page), true);
      assert.equal(await wentOff(page), false, "never drawn as no signal");
      assert.equal(await strip(page), false);
    },
  },
  {
    name: "a load that gets no answer for 30 seconds while the check answers: never No signal",
    async run({ page }) {
      const backend = await ready(page, SEED);
      await watchOff(page);
      // Another phone changes the trip: the next check sees a new rev and loads.
      const r = await backend.fake({ key: "test-key", actor: "Aron", action: "addExpense", args: { expense: { id: "exp0000a0001", day: "pre", title: "Made-up snack", amount: 300, currency: "JPY", paidBy: "Aron", split: ["Aron"], splitMode: "equal", splitVals: [], note: "", kind: "" } } });
      assert.equal(r.ok, true, r.message);
      let fail = null;
      const real = backend.handle;
      backend.handle = (body) => (body.action === "load" && !fail ? new Promise((_, reject) => (fail = () => reject(new Error("network")))) : real(body));
      await advance(page, backend, 20000); // the 20-second check: new rev, a load that hangs
      await until(() => !!fail, "the load goes out and hangs");
      fail(); // what the api's 30-second time-out does
      await idle(page);
      assert.equal(await online(page), true, "a slow reply is not no signal when the trip sheet answers");
      assert.equal(await wentOff(page), false);
    },
  },
  {
    name: "really no signal on screen (every request fails): the strip shows at once, and never calls it No signal while the phone reports a connection",
    async run({ page }) {
      const backend = await ready(page, SEED);
      backend.failWith = "network";
      await advance(page, backend, 20000);
      await until(async () => (await online(page)) === false, "no signal");
      await until(() => strip(page), "the strip shows");
      assert.match(await stripSays(page), /^Can’t reach the trip sheet/);
      backend.failWith = null;
      await advance(page, backend, 20000);
      await until(async () => (await online(page)) === true, "signal back");
    },
  },
  {
    name: "really no signal back on screen: the strip shows once the first seconds are over",
    async run({ page }) {
      const backend = await ready(page, SEED);
      await setHidden(page, true);
      await advance(page, backend, 5 * MIN);
      backend.failWith = "network";
      await setHidden(page, false);
      await advance(page, backend, 1500); // the check's second try
      await settle(page); // (not idle(): a later ask may be waiting on the paused clock)
      assert.equal(await online(page), true, "not yet: the first seconds back");
      await advance(page, backend, 1600);
      await until(async () => (await online(page)) === false, "no signal once confirmed");
      await until(() => strip(page), "the strip shows");
      assert.match(await stripSays(page), /^Can’t reach the trip sheet/);
    },
  },
  {
    name: "Airplane Mode (the phone says it has no network): No signal at once, back on screen too",
    async run({ page }) {
      const backend = await ready(page, SEED);
      await setHidden(page, true);
      await advance(page, backend, 5 * MIN);
      await phoneOnline(page, false);
      await setHidden(page, false);
      await until(async () => (await online(page)) === false, "no signal at once, with no waiting");
      await until(async () => /No signal/.test(await stripSays(page)), "the strip says No signal");
      await phoneOnline(page, true);
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await advance(page, backend, 1500); // the check back on screen still waits for its second try
      await until(async () => (await online(page)) === true, "signal back");
    },
  },
];
