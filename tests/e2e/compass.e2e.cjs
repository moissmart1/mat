const assert = require("node:assert/strict");
const { WITH_PLAN, open, atRest, expectText, until } = require("./helpers.cjs");

async function setup(page, { choice = "unset", orientation = "granted", ...options } = {}) {
  await page.addInitScript(answer => {
    const gps = window.gps = { fixes: [], errors: [], clears: [], asks: 0 };
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
      getCurrentPosition() {},
      watchPosition(fix, error) {
        gps.fixes.push(fix);
        gps.errors.push(error);
        return gps.fixes.length - 1;
      },
      clearWatch(id) { gps.clears.push(id); },
    } });
    Object.defineProperty(window, "DeviceOrientationEvent", { configurable: true, value: {
      requestPermission: async () => { gps.asks++; return answer; },
    } });
    Object.defineProperty(navigator, "permissions", { configurable: true, value: {
      query: async () => ({state: "prompt"}),
    } });
    gps.fix = i => gps.fixes[i]({ coords: { latitude: 1.12345678, longitude: 2.23456789, accuracy: 5 } });
  }, orientation);
  const seed = structuredClone(WITH_PLAN);
  for (const stay of seed.stays) Object.assign(stay, { lat: "1", lng: "2" });
  const backend = await open(page, { seed, tab: "days", storage: { "mat.where": choice }, ...options });
  await until(() => page.evaluate(() => window.__matTest.store.state.status === "ready"), "trip ready");
  await page.evaluate(() => window.__matTest.store.idle());
  return backend;
}
async function enter(page) {
  await page.evaluate(async () => (await import("/js/app.js")).openCompass());
  await atRest(page, "#compass");
}

const cases = [
  { name: "pin and compass stay on the phone, Done clears tracking", async run({ page }) {
    const backend = await setup(page);
    const before = backend.requests.length;
    await enter(page);
    await page.click("#cpPin");
    await page.evaluate(() => gps.fix(0));
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith("mat.pin.")))));
    assert.deepEqual(saved, { lat: 1.12346, lng: 2.23457 });
    await page.click("#cpGo");
    await page.evaluate(() => {
      gps.fix(1);
      const orient = new Event("deviceorientation");
      Object.defineProperty(orient, "webkitCompassHeading", { value: 45 });
      window.dispatchEvent(orient);
    });
    await expectText(page, "#cpMsg", /Approximate heading/);
    assert.notEqual(await page.locator("#cpFace").evaluate(el => el.style.transform), "");
    await page.click("#cpDone");
    assert.deepEqual(await page.evaluate(() => gps.clears), [0, 1]);
    assert.equal(backend.requests.length, before);
  } },
  { name: "closing mid-pin ignores both queued callbacks even after reopening", async run({ page }) {
    await setup(page);
    await enter(page);
    await page.click("#cpPin");
    await page.click("#cpDone");
    await enter(page);
    await page.evaluate(() => { gps.fix(0); gps.errors[0]({ code: 1 }); });
    assert.deepEqual(await page.evaluate(() => [gps.clears, gps.fixes.length, Object.keys(localStorage).some(k => k.startsWith("mat.pin."))]), [[0], 1, false]);
    await expectText(page, "#cpMsg", /Tap Start/);
  } },
  { name: "hiding the page cancels the watch and ignores late fixes", async run({ page }) {
    await setup(page);
    await enter(page);
    await page.click("#cpGo");
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
      gps.fix(0);
    });
    assert.deepEqual(await page.evaluate(() => gps.clears), [0]);
    await expectText(page, "#cpFar", /–/);
  } },
  { name: "compass refusal leaves north up and GPS refusal clears the watch", async run({ page }) {
    await setup(page, { orientation: "denied" });
    await enter(page);
    await page.click("#cpGo");
    await expectText(page, "#cpMsg", /didn’t allow the compass/);
    await page.evaluate(() => gps.errors[0]({ code: 1 }));
    await expectText(page, "#cpMsg", /phone’s settings/);
    assert.deepEqual(await page.evaluate(() => gps.clears), [0]);
  } },
  { name: "a night after checkout has no hotel or active sensor", async run({ page }) {
    await setup(page, { nowMs: Date.UTC(2040, 0, 1) });
    await enter(page);
    await expectText(page, "#cpMsg", "No hotel tonight");
    assert.equal(await page.locator("#cpGo").isVisible(), false);
    assert.equal(await page.evaluate(() => gps.fixes.length), 0);
  } },
  { name: "tracking stops after ten minutes without user interaction", async run({ page }) {
    await setup(page);
    await enter(page);
    await page.click("#cpGo");
    await page.clock.fastForward(600001);
    assert.deepEqual(await page.evaluate(() => gps.clears), [0]);
  } },
];
cases.push({
  name: "losing the plan target stops tracking; a pin can supply a new target",
  async run({ page }) {
    const backend = await setup(page);
    await enter(page);
    await page.click("#cpGo");
    for (const row of backend.fake.tables.Stays) Object.assign(row, { lat: "", lng: "", place: "" });
    await page.evaluate(() => window.__matTest.store.refresh());
    assert.deepEqual(await page.evaluate(() => gps.clears), [0]);
    assert.equal(await page.locator("#cpGo").isVisible(), false);
    await page.click("#cpPin");
    await page.evaluate(() => gps.fix(1));
    assert.deepEqual(await page.evaluate(() => gps.clears), [0, 1]);
    assert.equal(await page.locator("#cpGo").isVisible(), true);
  },
}, {
  name: "another tab switching Location off stops an active watch",
  async run({ page }) {
    await setup(page);
    await enter(page);
    await page.click("#cpGo");
    await page.evaluate(() => {
      localStorage.setItem("mat.where", "off");
      window.dispatchEvent(new StorageEvent("storage", { key: "mat.where", newValue: "off", storageArea: localStorage }));
      gps.fix(0);
    });
    await expectText(page, "#cpMsg", /Location is off or refused/);
    await page.click("#cpPin");
    assert.deepEqual(await page.evaluate(() => [gps.clears, gps.fixes.length]), [[0], 1]);
  },
});

for (const choice of ["off", "refused"]) cases.push({
  name: "Location " + choice + " blocks Start and Pin before either permission prompt",
  async run({ page }) {
    await setup(page, { choice });
    await enter(page);
    await page.click("#cpGo");
    await page.click("#cpPin");
    await expectText(page, "#cpMsg", /Location is off or refused/);
    assert.deepEqual(await page.evaluate(() => [gps.fixes.length, gps.asks]), [0, 0]);
  },
});
for (const reason of ["Forget", "refused link"]) cases.push({
  name: reason + " removes pins and stops tracking",
  async run({ page }) {
    const backend = await setup(page);
    await enter(page);
    await page.click("#cpPin");
    await page.evaluate(() => gps.fix(0));
    await page.click("#cpGo");
    if (reason === "Forget") await page.evaluate(() => window.__matTest.store.forgot());
    else {
      backend.failWith = "bad_key";
      await page.evaluate(() => window.__matTest.store.checkRev());
    }
    assert.deepEqual(await page.evaluate(() => [gps.clears, Object.keys(localStorage).some(k => k.startsWith("mat.pin."))]), [[0, 1], false]);
  },
});
for (const [width,height] of [[320,568],[393,852],[844,390],[1440,900]]) cases.push({
  name: "hotel card opens the compass at " + width + " by " + height,
  viewport: { width, height },
  async run({ page }) {
    await setup(page);
    await page.locator('#rail .pg[data-date="2026-12-12"] .tk-stay').first().click();
    await atRest(page, "#stay");
    await page.click("#stay .sy-cp");
    await atRest(page, "#compass");
    const box = await page.locator("#compass").boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= (width >= 1000 ? width / 2 : width) + 1);
    assert.ok((await page.locator("#cpPick button").first().boundingBox()).height >= 44);
    await page.click("#cpDone");
    await atRest(page, "#stay");
  },
});
module.exports = cases;
