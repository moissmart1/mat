const assert = require("node:assert/strict");
const { SEED, PLAN, NOON12, makeBackend, ownKey, open, until } = require("./helpers.cjs");
const { pngBytes } = require("./pictures.cjs");

const stop = "planstop1203";
const how = "Show <b>this</b> at the gate.";
const url = "https://example.test/manage";
const owner = SEED.expenses[0].paidBy;
const print = "aaaaaaaaaaaa";

async function start(page, filled, { picture = true, later = "" } = {}) {
  const backend = makeBackend({ ...SEED, ...PLAN, desk: true, plannerId: "made-up-planner-0000000000000000",
    plannerTabs: { Tickets: [["ticket_id", "start_date", "how_to_use", "manage_url"], ["T001", "2037-12-12", how, url]] },
  }, { now: NOON12 });
  backend.fake.desk.answer = () => ({ ok: true, files: [{ h: "a".repeat(32), name: "T001 Gate.png", mime: "image/png", size: 300, print, at: "" }], list: true });
  const call = (action, args) => backend.fake({ key: ownKey(backend, owner), action, args });
  const ticket = { id: "samplepic001", stop, who: "", seat: "", page: 1, mime: "image/png", w: 60, h: 60,
    data: pngBytes(60, 60, 9).toString("base64"), from: "T001:" + print };
  if (picture) assert.equal((await call("addTicket", { ticket })).ok, true);
  if (filled) assert.equal((await call("updateStop", { id: stop, patch: { tkHow: how, tkManage: url, tkLater: later } })).ok, true);
  await open(page, { backend, nowMs: NOON12, own: owner, tab: "days" });
  await page.clock.resume();
  return backend;
}

async function show(page) {
  const row = page.locator('#rail .pg[data-date="2037-12-12"] .r[data-id="' + stop + '"]');
  if (!await row.evaluate((r) => r.classList.contains("is-open"))) await row.locator(".r-b").dispatchEvent("click");
  await row.locator(".r-tk").dispatchEvent("click");
  await page.locator("#tix .tstub").waitFor();
}

const cases = [[393, 852], [320, 568], [844, 390], [1440, 900]].map(([width, height]) => ({
  name: "stub instructions and manage link at " + width,
  viewport: { width, height }, mobile: width < 1000,
  async run({ page }) {
    const backend = await start(page, true);
    if (width === 320) {
      await until(() => page.evaluate(() => (localStorage.getItem("mat.cache") || "").includes("https://example.test/manage")), "the plan is kept");
      backend.handle = async () => { throw new Error("No signal"); };
      await page.reload();
    }
    await show(page);
    const stub = page.locator("#tix .tstub");
    assert.equal(await stub.getByText("How to use", { exact: true }).count(), 1);
    assert.equal(await stub.getByText(how, { exact: true }).count(), 1);
    const link = stub.getByRole("link", { name: "Manage booking ↗" });
    assert.deepEqual(await link.evaluate((a) => [a.getAttribute("href"), a.target, a.rel]), [url, "_blank", "noopener noreferrer"]);
    assert.equal(await stub.evaluate((s) => s.scrollWidth <= s.clientWidth + 1), true);
  },
}));

cases.push({
  name: "the owner reviews a placed picture, confirms the stop edit, and undoes it from History",
  async run({ page }) {
    const backend = await start(page, false);
    await show(page);
    const stub = page.locator("#tix .tstub");
    assert.equal(await stub.getByText("How to use", { exact: true }).count(), 0);
    assert.equal(await stub.getByRole("link", { name: "Manage booking ↗" }).count(), 0);
    await page.locator("#tix [data-close]").dispatchEvent("click");
    await page.locator("#youBtn").dispatchEvent("click");
    await page.locator("#setBulk").dispatchEvent("click");
    const offer = page.locator('#bulk [data-cell^="details:' + stop + '"]');
    await offer.waitFor();
    await offer.click();
    assert.equal(await page.locator("#bulkPunch").innerText(), "Save my choices");
    await offer.click();
    assert.equal(backend.requests.filter((r) => r.action === "updateStop").length, 0);
    await page.locator("#bulkPunch").click();
    await page.locator("#bulk .ba-done-h").waitFor();
    const saved = () => backend.fake.tables.Stops.find((s) => s.id === stop);
    assert.deepEqual([saved().tk_how, saved().tk_manage], [how, url]);
    assert.equal(backend.requests.filter((r) => r.action === "updateStop").length, 1);
    await page.locator("#bulkTop").dispatchEvent("click");
    await page.locator("#histBtn").dispatchEvent("click");
    await page.locator("#tape .tp-row").first().locator(".tp-undo").click();
    await until(() => !saved().tk_how && !saved().tk_manage, "Undo clears both facts");
    assert.equal(backend.fake.tables.Tickets.filter((t) => !t.gone).length, 1);
  },
});
cases.push({
  name: "a confirmed leave survives reopening until the planner details change",
  async run({ page }) {
    const backend = await start(page, false);
    const offer = page.locator('#bulk [data-cell^="details:"]');
    async function review() {
      await page.locator("#youBtn").dispatchEvent("click");
      await page.locator("#setBulk").dispatchEvent("click");
      await page.locator("#bulkPunch").waitFor();
    }
    await review();
    await offer.click();
    await page.locator("#bulkPunch").click();
    await until(() => page.evaluate(() => !!localStorage.getItem("mat.listSkip")), "the choice is kept");
    await page.reload();
    await review();
    assert.equal(await offer.count(), 0);
    assert.equal(backend.requests.filter(r => r.action === "updateStop").length, 0);
    backend.fake.planner.tabs.Tickets[1][2] = "Use the next gate";
    await page.reload();
    await review();
    await offer.waitFor();
  },
});

cases.push({
  name: "a text-only booking and a ticket still to come both show their instructions and manage link",
  async run({ page }) {
    await start(page, true, { picture: false, later: "pickup" });
    const row = page.locator('#rail .r[data-id="' + stop + '"]');
    await row.locator(".r-b").dispatchEvent("click");
    await row.locator(".r-bk").dispatchEvent("click");
    const check = async (selector) => {
      const box = page.locator(selector);
      await box.getByText("How to use", { exact: true }).waitFor();
      assert.equal(await box.getByText(how, { exact: true }).count(), 1);
      const link = box.getByRole("link", { name: "Manage booking ↗" });
      assert.deepEqual(await link.evaluate(a => [a.href, a.target, a.rel]), [url, "_blank", "noopener noreferrer"]);
    };
    await check("#bks");
    await page.locator("#bksDone").dispatchEvent("click");
    await page.locator("#ticketsBtn").click();
    await page.locator("#pcWin .pc-tk").click();
    await check("#tix .is-later");
  },
});
module.exports = cases;
