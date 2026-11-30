// Two tabs of one browser (one context, so one localStorage) open on the same
// trip. #110: Forget this phone in one takes the trip off the other, with no
// reload. #111: a line taken back (Undo) in one is never sent by the other.

const assert = require("node:assert/strict");
const { WITH_PLAN, NOON12, open, until, atRest, visible, ownKey } = require("./helpers.cjs");
const { geoStub } = require("./geostub.cjs");

const STOP = "Meiji Shrine";
const stored = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("mat.")).sort());
const body = (page) => page.evaluate(() => document.body.textContent);
const draft = (title) => ({ day: "2037-12-11", title, amount: 14500, currency: "JPY", paidBy: "Mika", split: ["Mika", "Aron", "Tess"], splitMode: "equal", splitVals: [], note: "", kind: "" });

// A second tab in the same browser context, on the same backend.
async function secondTab(ctx, backend, opts = {}) {
  const page = await ctx.context.newPage();
  await open(page, { backend, seed: WITH_PLAN, tab: "days", ...opts });
  return page;
}

async function started(page, label) {
  await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready" && !!document.querySelector("#rail .pg")), label + " has the trip");
}

const addsFor = (backend, id) => backend.requests.filter((r) => r.action === "addExpense" && r.args && r.args.expense && r.args.expense.id === id).length;
const onBackend = async (backend, id) => {
  const r = await backend.handle({ key: "test-key", actor: "Aron", action: "load", args: {} });
  return r.data.expenses.filter((e) => e.id === id && !e.deleted).length;
};

// Two tabs, both without signal, tab 1 holding a line that tab 2 restored.
async function offlineWithALine(ctx) {
  const page1 = ctx.page;
  const backend = await open(page1, { seed: WITH_PLAN, nowMs: NOON12, tab: "days" });
  await started(page1, "tab 1");
  backend.failWith = "network";
  await page1.evaluate(() => globalThis.__matTest.store.checkRev());
  const token = await page1.evaluate((d) => globalThis.__matTest.store.addExpense(d), draft("Ramen"));
  const id = await page1.evaluate(() => globalThis.__matTest.store.state.lastChange.item.id);
  await page1.evaluate(() => globalThis.__matTest.store.idle());
  const page2 = await secondTab(ctx, backend, { nowMs: NOON12 });
  await until(() => page2.evaluate((i) => !!globalThis.__matTest && globalThis.__matTest.store.state.expenses.some((e) => e.id === i && e.pending), id), "tab 2 restored the line");
  return { page1, page2, backend, token, id };
}

module.exports = [
  {
    name: "Forget this phone in tab 1: tab 2 shows the signed-out screen with no reload, holds no trip, and storage stays empty after a Location event",
    async run(ctx) {
      const page1 = ctx.page;
      await geoStub(page1, { mode: "refused", permission: "prompt" });
      const backend = await open(page1, { seed: WITH_PLAN, nowMs: NOON12, tab: "days", storage: { "mat.where": "on" } });
      await started(page1, "tab 1");
      const page2 = await ctx.context.newPage();
      await geoStub(page2, { mode: "refused", permission: "prompt" });
      await open(page2, { backend, seed: WITH_PLAN, nowMs: NOON12, tab: "days" });
      await started(page2, "tab 2");
      assert.ok((await body(page2)).includes(STOP), "tab 2 shows the trip first");
      // Tab 2 keeps its own page: no reload, no navigation.
      await page2.evaluate(() => (window.__sameTab = true));

      await page1.dispatchEvent("#youBtn", "click");
      await atRest(page1, "#you", { message: "settings open" });
      await page1.dispatchEvent("#setForget", "click");
      await page1.dispatchEvent("#setForget", "click");
      await until(() => visible(page1, "#gate"), "tab 1 shows the no-key screen");

      await until(() => visible(page2, "#gate"), "tab 2 shows the no-key screen");
      assert.equal(await page2.evaluate(() => window.__sameTab === true), true, "tab 2 was not reloaded");
      await until(async () => !(await body(page2)).includes(STOP), "no stop name is left in tab 2");
      assert.equal(await page2.evaluate(() => globalThis.__matTest.store.state.trip), null);
      assert.equal(await page2.evaluate(() => globalThis.__matTest.store.state.status), "nokey");
      assert.deepEqual(await stored(page2), []);

      // A Location event in tab 2 afterwards: the phone says yes, the page comes back on screen.
      await page2.evaluate(() => {
        window.__geoSet({ mode: "granted", permission: "granted" });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page2.evaluate(() => globalThis.__matTest.store.idle());
      assert.deepEqual(await stored(page2), [], "nothing is written back");
      assert.deepEqual(await stored(page1), [], "nor in tab 1");
      assert.equal(await page2.evaluate(() => window.__geoCalls.length), 0, "the phone is not asked");
    },
  },
  {
    name: "a line taken back in tab 1 is never sent by tab 2, not on a flush and not after tab 2 reloads",
    async run(ctx) {
      const { page1, page2, backend, token, id } = await offlineWithALine(ctx);
      await page1.evaluate((t) => globalThis.__matTest.store.undo(t), token);
      await page1.evaluate(() => globalThis.__matTest.store.idle());
      await until(() => page2.evaluate((i) => !globalThis.__matTest.store.state.expenses.some((e) => e.id === i), id), "tab 2 drops the line");

      backend.failWith = null;
      await page2.evaluate(() => globalThis.__matTest.store.flush());
      await page1.evaluate(() => globalThis.__matTest.store.flush());
      await page2.reload();
      await started(page2, "tab 2 again");
      await page2.evaluate(() => globalThis.__matTest.store.flush());
      await page2.evaluate(() => globalThis.__matTest.store.idle());
      await page1.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(addsFor(backend, id), 0, "the backend was never asked to add it");
      assert.equal(await onBackend(backend, id), 0);
    },
  },
  {
    name: "a line taken back in tab 1 stays gone when tab 2 reloads while still offline",
    async run(ctx) {
      const { page1, page2, backend, token, id } = await offlineWithALine(ctx);
      await page1.evaluate((t) => globalThis.__matTest.store.undo(t), token);
      await page1.evaluate(() => globalThis.__matTest.store.idle());
      await page2.reload();
      await started(page2, "tab 2 again");
      assert.equal(await page2.evaluate((i) => globalThis.__matTest.store.state.expenses.some((e) => e.id === i), id), false, "not restored");
      backend.failWith = null;
      await page2.evaluate(() => globalThis.__matTest.store.flush());
      await page2.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(addsFor(backend, id), 0);
    },
  },
  {
    name: "a line kept in tab 1 and sent by tab 2 lands exactly once",
    async run(ctx) {
      const { page1, page2, backend, id } = await offlineWithALine(ctx);
      backend.failWith = null;
      await page2.evaluate(() => globalThis.__matTest.store.flush());
      await page2.evaluate(() => globalThis.__matTest.store.idle());
      await page1.evaluate(() => globalThis.__matTest.store.flush());
      await page1.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(await onBackend(backend, id), 1, "one line on the backend");
      const adds = (await backend.handle({ key: "test-key", actor: "Aron", action: "history", args: {} })).data.entries.filter((e) => e.kind === "expense" && e.action === "add" && (e.ref === id || (e.after && e.after.id === id)));
      assert.equal(adds.length, 1, "one add in the Log");
    },
  },
  {
    name: "tab 2 holds an unsent line, tab 1 Forgets and pastes another person's link: tab 2 reloads and never sends the old line under the new key",
    async run(ctx) {
      const { page1, page2, backend, id } = await offlineWithALine(ctx);
      await page2.evaluate(() => (window.__oldPage = true));
      const aron = ownKey(backend, "Aron");
      // Tab 1: Forget (everything mat.* goes), then another person's link is kept.
      await page1.evaluate((k) => {
        for (const key of Object.keys(localStorage)) if (key.startsWith("mat.")) localStorage.removeItem(key);
        localStorage.setItem("mat.key", k);
        localStorage.setItem("mat.me", "Aron");
      }, aron);
      backend.failWith = null;
      await until(() => page2.evaluate(() => window.__oldPage !== true).catch(() => false), "tab 2 reloaded");
      await until(() => page2.evaluate(() => !!globalThis.__matTest), "tab 2 started again");
      await page2.evaluate(() => globalThis.__matTest.store.idle()).catch(() => {});
      assert.equal(addsFor(backend, id), 0, "the old line is never sent");
      assert.equal(await onBackend(backend, id), 0);
    },
  },
];
