const assert = require("node:assert/strict");
const { makeBackend, open, NOON12, until, expectText } = require("./helpers.cjs");

const date = "2037-12-12";
const stops = [
  { id: "samplegate01", date, title: "Copper kite booth", time: "14:00" },
  { id: "sampletent02", date, title: "Green tent", time: "12:00" },
  { id: "samplegate03", date: "2037-12-13", title: "Copper kite booth", time: "14:00" },
];
const diffs = [
  { kind: "time", title: "Copper kite booth", planner: "15:30", app: "14:00" },
  { kind: "renamed", time: "12:00", planner: "Gold tent", app: "Green tent" },
];
const trip = () => makeBackend({ stops, desk: true, plannerCheck: { ok: true, days: [{ date, eve: false, diffs }], leftOut: [] } }, { now: NOON12 });
const stopTime = '.pg[data-date="' + date + '"] .r[data-id="samplegate01"] .r-t';
const panel = "#plannerReview";

async function boot(page, backend, n) {
  await open(page, { backend, own: backend.fake.tables.People[n].name, tab: "days", nowMs: NOON12 });
  await page.clock.resume();
  await page.locator(stopTime).waitFor({ state: "attached" });
}
async function review(page) {
  await page.locator("#youBtn").dispatchEvent("click");
  await page.locator("#setPlanTake").click();
  await page.locator(panel + " .sl-q").first().waitFor();
}

const cases = [[393, 852], [320, 568], [844, 390], [1440, 900]].map(([width, height]) => ({
  name: "the planner and app values appear side by side at " + width,
  viewport: { width, height }, mobile: width < 1000,
  async run({ page }) {
    const backend = trip();
    await boot(page, backend, 0);
    await review(page);
    const rows = page.locator(panel + " .sl-q");
    assert.deepEqual(await rows.first().locator(".sl-c b").allTextContents(), ["15:30", "14:00"]);
    assert.deepEqual(await rows.nth(1).locator(".sl-c b").allTextContents(), ["Gold tent", "Green tent"]);
    const [a, b] = await Promise.all([0, 1].map(i => rows.first().locator(".sl-c").nth(i).boundingBox()));
    assert.ok(a.width && a.y === b.y && a.x + a.width <= b.x + 1);
    assert.equal(await page.locator(panel).evaluate(e => e.scrollWidth <= e.clientWidth + 1), true);
  },
}));

cases.push({
  name: "take one change, leave another, refresh the traveller and undo the edit from History",
  async run({ page, newPhone }) {
    const backend = trip();
    const other = await newPhone();
    await boot(other, backend, 1);
    await other.locator("#youBtn").dispatchEvent("click");
    assert.ok(await other.locator("#setPlanTake").isHidden());
    assert.equal(await other.evaluate(async () => {
      try { await globalThis.__matTest.store.planDiffs(); } catch (e) { return e.code; }
    }), "bad_input");
    await other.locator("#youDone").dispatchEvent("click");
    await boot(page, backend, 0);
    await review(page);
    const row = page.locator(panel + " .sl-q");
    await row.nth(1).getByText("Leave it").click();
    assert.equal(await row.count(), 1);
    const showLeft = page.getByRole("switch", { name: /Show the ones left/ });
    await showLeft.click();
    await row.nth(1).getByText("Left on this phone").waitFor();
    await row.first().getByText("Take it").click();
    await row.first().getByText("Taken", { exact: true }).waitFor();
    assert.equal(backend.requests.filter(r => r.action === "updateStop").length, 1);
    await page.locator("#youDone").dispatchEvent("click");
    await expectText(page, stopTime, "15:30");
    await other.evaluate(() => globalThis.__matTest.store.refresh());
    await expectText(other, stopTime, "15:30");
    await expectText(other, '.r[data-id="samplegate03"] .r-t', "14:00");
    backend.failWith = "network";
    await other.reload();
    await expectText(other, stopTime, "15:30");
    backend.failWith = null;
    await page.locator("#histBtn").dispatchEvent("click");
    const edit = page.locator("#tape .tp-row").filter({ hasText: /Copper kite booth/ }).first();
    await edit.locator(".tp-undo").click();
    await until(() => backend.fake.tables.Stops.find(s => s.id === stops[0].id).time === "14:00", "History restores the old time");
    assert.equal(backend.fake.tables.Stops.find(s => s.id === stops[1].id).title, "Green tent");
    await page.reload();
    await review(page);
    assert.equal(await row.count(), 1, "the other difference stays left on this phone");
  },
});
module.exports = cases;
