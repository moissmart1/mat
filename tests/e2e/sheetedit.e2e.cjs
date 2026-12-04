// Issue 155: a plan edit written into the Sheet outside the app (the Sheets
// API, a script: here, a change to the fake backend's tables with no action
// and no revision) reaches an open phone through its 20-second checks, once
// the backend's once-a-minute look at the plan tabs has moved the revision,
// and moves it only once.

const assert = require("node:assert/strict");
const { WITH_PLAN, open, advance, until } = require("./helpers.cjs");

const POLL_MS = 20000;
const MEIJI = "planstop1201"; // a stop on the open day (Dec 12)

const stopTitle = (page, id) => page.evaluate((i) => (globalThis.__matTest.store.state.stops.find((s) => s.id === i) || {}).title, id);
const phoneRev = (page) => page.evaluate(() => globalThis.__matTest.store.state.rev);
const count = (backend, action) => backend.requests.filter((r) => r.action === action).length;

// One 20-second check, waited for until its answer is in.
async function oneCheck(page, backend) {
  const before = count(backend, "rev");
  await advance(page, backend, POLL_MS);
  await until(() => count(backend, "rev") > before, "the phone checks");
  await page.evaluate(() => globalThis.__matTest.store.idle());
}

module.exports = [
  {
    name: "a plan edit written into the Sheet outside the app shows on an open phone within a minute and a half, and moves the revision once",
    async run({ page }) {
      const backend = await open(page, { seed: WITH_PLAN, own: "Aron", tab: "days" });
      await until(() => page.evaluate(() => document.body.innerText.includes("Meiji Shrine")), "the day's plan is on the phone");
      // A minute of checks first: the phone settles and a look keeps a print.
      for (let i = 0; i < 3; i++) await oneCheck(page, backend);
      assert.ok(backend.fake.props.PLAN_PRINT, "a check's look has kept a print");
      const rev0 = Number(backend.fake.props.REV);
      assert.equal(await phoneRev(page), rev0);
      const lastLook = Number(backend.fake.cache.PLAN_LOOK);

      backend.fake.tables.Stops.find((r) => r.id === MEIJI).title = "Meiji Shrine at dawn";
      const editedAt = backend.now;
      let checks = 0;
      while ((await phoneRev(page)) === rev0) {
        assert.ok(checks < 4, "the revision moved within four checks");
        await oneCheck(page, backend);
        checks += 1;
        // Never before a minute has passed since the last look.
        if (backend.now < lastLook + 60000) assert.equal(Number(backend.fake.props.REV), rev0, "no look within the minute");
      }
      assert.ok(backend.now - editedAt <= 90000, "within a minute and a half: " + (backend.now - editedAt) + " ms");
      assert.equal(await phoneRev(page), rev0 + 1, "the revision moved once");
      await until(async () => (await stopTitle(page, MEIJI)) === "Meiji Shrine at dawn", "the phone has the edit");
      await until(() => page.evaluate(() => document.body.innerText.includes("Meiji Shrine at dawn")), "the Days page shows it");

      // No loop: minutes later the revision has not moved again.
      for (let i = 0; i < 9; i++) await oneCheck(page, backend);
      assert.equal(Number(backend.fake.props.REV), rev0 + 1);
      assert.equal(await phoneRev(page), rev0 + 1);
    },
  },
];
