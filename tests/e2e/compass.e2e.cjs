const assert = require("node:assert/strict");
const { WITH_PLAN, open, atRest, expectText, until, advance, refusedAMinuteAgo } = require("./helpers.cjs");

async function setup(page, { choice = "unset", orientation = "granted", keys = {}, ...options } = {}) {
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
  const backend = await open(page, { seed, tab: "days", storage: { "mat.where": choice, ...keys }, ...options });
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
      // Another tab's Off in You writes its mark first (#138).
      localStorage.setItem("mat.whereOff", "you");
      localStorage.setItem("mat.where", "off");
      window.dispatchEvent(new StorageEvent("storage", { key: "mat.where", newValue: "off", storageArea: localStorage }));
      gps.fix(0);
    });
    await expectText(page, "#cpMsg", "Location is off in Settings. Turn it on there to use the compass.");
    await page.click("#cpPin");
    assert.deepEqual(await page.evaluate(() => [gps.clears, gps.fixes.length]), [[0], 1]);
  },
});

// #138: each case worded plainly; Off in You and the phone's no keep a message.
const BLOCKED = {
  off: "Location is off in Settings. Turn it on there to use the compass.",
  refused: "This phone said no to Location for MAT. Location in Settings says how to allow it.",
};
for (const choice of ["off", "refused"]) cases.push({
  name: "Location " + choice + " blocks Start and Pin before either permission prompt",
  async run({ page }) {
    await setup(page, { choice });
    await enter(page);
    await page.click("#cpGo");
    await page.click("#cpPin");
    await expectText(page, "#cpMsg", BLOCKED[choice]);
    assert.equal(await page.textContent("#cpGo"), "Start", "no Use my location");
    assert.deepEqual(await page.evaluate(() => [gps.fixes.length, gps.asks]), [0, 0]);
    assert.equal(await page.evaluate(() => localStorage.getItem("mat.where")), choice, "the choice is untouched");
  },
});
// #138: only declined in MAT (Not now on the Days question, today's or the old
// plain off from before): one tap on Use my location turns Location on, as Use
// it does, and starts the compass.
for (const [label, keys] of [
  ["Not now today", { "mat.where": "notnow", "mat.whereDay": "2037-12-12" }],
  // A plain off from before #138 (Off in You or the old Not now: nothing tells them apart, fix round 1 I1 (c)).
  ["a plain off from before #138", { "mat.where": "off", "mat.whereOff": null }],
]) cases.push({
  name: "(#138) " + label + ": the Compass offers Use my location, and one tap turns Location on and starts",
  async run({ page }) {
    const backend = await setup(page, { choice: keys["mat.where"], keys });
    const before = backend.requests.length;
    await enter(page);
    await expectText(page, "#cpGo", "Use my location");
    assert.equal(await page.locator("#cpGo").isVisible(), true);
    assert.equal(await page.textContent("#cpMsg"), "", "the button in place of the line");
    assert.deepEqual(await page.evaluate(() => [gps.fixes.length, gps.asks]), [0, 0], "nothing asked before the tap");
    // Pin waits for Location too.
    await page.click("#cpPin");
    assert.equal(await page.evaluate(() => gps.fixes.length), 0);
    await page.click("#cpGo");
    assert.equal(await page.evaluate(() => localStorage.getItem("mat.where")), "on");
    assert.deepEqual(await page.evaluate(() => [localStorage.getItem("mat.whereDay"), localStorage.getItem("mat.whereOff")]), [null, null]);
    await until(() => page.evaluate(() => gps.fixes.length === 1 && gps.asks === 1), "the compass started");
    await page.evaluate(() => {
      gps.fix(0);
      const orient = new Event("deviceorientation");
      Object.defineProperty(orient, "webkitCompassHeading", { value: 45 });
      window.dispatchEvent(orient);
    });
    await expectText(page, "#cpMsg", /Approximate heading/);
    assert.equal(await page.locator("#cpGo").isVisible(), false);
    // No position went anywhere.
    assert.equal(JSON.stringify(backend.requests.slice(before)).includes("1.12345"), false);
    await page.click("#cpDone");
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
      await refusedAMinuteAgo(page);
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
    await page.locator('#rail .pg[data-date="2037-12-12"] .tk-stay').first().click();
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
cases.push({
  name: "the night lasts until 04:00: 01:00 on the change night is still the first hotel, and a run open over midnight keeps it",
  async run({ page }) {
    const backend = await setup(page, { nowMs: Date.parse("2037-12-12T23:30:00+09:00") });
    await enter(page);
    await expectText(page, "#cpEn", "Asakusa hotel");
    await page.click("#cpGo");
    // Touch the sheet now and then: the run's own 10-minute idle stop is not what is tested.
    const wait = async min => {
      for (let left = min; left > 0; left -= 8) {
        await advance(page, backend, Math.min(8, left) * 60000);
        await page.evaluate(() => document.getElementById("compass").dispatchEvent(new Event("pointerdown")));
      }
    };
    await wait(90);
    await expectText(page, "#cpEn", "Asakusa hotel");
    assert.deepEqual(await page.evaluate(() => gps.clears), [], "still running at 01:00");
    await wait(178);
    assert.deepEqual(await page.evaluate(() => gps.clears), [], "still running at 03:58");
    await wait(8);
    await expectText(page, "#cpName", "Niseko lodge");
    assert.deepEqual(await page.evaluate(() => gps.clears), [0], "the stay changed at 04:00, so the run stopped");
  },
}, {
  name: "01:30 after the last night is still that night's hotel, not No hotel tonight",
  async run({ page }) {
    await setup(page, { nowMs: Date.parse("2037-12-16T01:30:00+09:00") });
    await enter(page);
    await expectText(page, "#cpName", "Niseko lodge");
  },
}, {
  name: "Escape from a compass opened on the hotel card returns to the card, focus on its compass key",
  async run({ page }) {
    await setup(page);
    await page.locator('#rail .pg[data-date="2037-12-12"] .tk-stay').first().click();
    await atRest(page, "#stay");
    await page.click("#stay .sy-cp");
    await atRest(page, "#compass");
    await page.keyboard.press("Escape");
    await atRest(page, "#compass", { open: false });
    await atRest(page, "#stay");
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains("sy-cp")), true);
  },
}, {
  name: "the stamp pop-up never opens over the compass (the new open then puts the compass away, #161)",
  async run({ page }) {
    const backend = await setup(page, { pop: true, how: "0", own: "Aron", nowMs: Date.parse("2037-11-28T23:00:00+09:00") });
    await enter(page);
    backend.fake.tables.StampDefs.push({ id: "iss", date: "", name_ja: "発行", name_en: "Issued", place: "", motif: "crest", ink: "shu", shape: "round" });
    await page.evaluate(() => window.__matTest.store.refresh());
    await page.evaluate(() => localStorage.setItem("mat.how", "1"));
    const away = async ms => {
      await page.evaluate(h => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") }); document.dispatchEvent(new Event("visibilitychange")); }, true);
      await advance(page, backend, ms);
      await page.evaluate(h => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") }); document.dispatchEvent(new Event("visibilitychange")); }, false);
    };
    await away(31 * 60000);
    await page.evaluate(() => window.__matTest.store.idle());
    assert.equal(await page.evaluate(() => document.getElementById("spop").classList.contains("is-open")), false, "no stamp over the compass");
    // The same new open then puts the compass away (#161); the stamp waits for the next open.
    await atRest(page, "#compass", { open: false, message: "the compass is put away at the new open (#161)" });
    assert.equal(await page.evaluate(() => document.getElementById("spop").classList.contains("is-open")), false, "no stamp at this open");
    // Control: with the compass shut, the next return does bring the stamp up.
    await away(31 * 60000);
    await atRest(page, "#spop", { message: "the stamp comes up once the compass is shut" });
  },
});
// #160 C: more than 3 km from the plan's spot, the glass asks whether you are at the door.
const fixAt = (page, i, lat, lng, accuracy = 5) => page.evaluate(([i, lat, lng, accuracy]) => gps.fixes[i]({ coords: { latitude: lat, longitude: lng, accuracy } }), [i, lat, lng, accuracy]);
for (const [width, height] of [[390, 844], [320, 568]]) cases.push({
  name: "(#160 C) at " + width + ": over 3 km from the plan's spot the glass says Standing at the door? Pin it here; its tap pins; near, it is not said",
  viewport: { width, height },
  async run({ page }) {
    await setup(page);
    await enter(page);
    assert.equal(await page.locator("#cpDoor").isVisible(), false, "no position yet: nothing asked");
    await page.click("#cpGo");
    await fixAt(page, 0, 1.0008, 2.0008); // about 125 m
    await expectText(page, "#cpFar", /^[\d,]+ m$/);
    assert.equal(await page.locator("#cpDoor").isVisible(), false, "near: not asked");
    await fixAt(page, 0, 1.0405, 2, 500); // about 4.5 km, but a rough fix
    await expectText(page, "#cpFar", /km/);
    await page.clock.runFor(100);
    assert.equal(await page.locator("#cpDoor").isVisible(), false, "a fix rougher than 200 m: not asked");
    await fixAt(page, 0, 1.0405, 2); // about 4.5 km, 5 m
    await expectText(page, "#cpFar", /km/);
    await until(() => page.locator("#cpDoor").isVisible(), "the door line shows");
    assert.equal(await page.locator("#cpDoor").textContent(), "Standing at the door? Pin location");
    const fit = await page.evaluate(() => {
      const d = document.getElementById("cpDoor").getBoundingClientRect();
      const lcd = document.getElementById("cpLcd").getBoundingClientRect();
      const b = document.getElementById("cpDoorPin");
      return { inGlass: d.left >= lcd.left && d.right <= lcd.right + 0.5 && d.bottom <= lcd.bottom + 0.5, button: b.getClientRects().length, sideways: document.getElementById("compass").scrollWidth > document.getElementById("compass").clientWidth };
    });
    assert.deepEqual(fit, { inGlass: true, button: 1, sideways: false });
    await page.click("#cpDoorPin");
    await expectText(page, "#cpPin", "Pinning…");
    assert.equal(await page.locator("#cpDoor").isVisible(), false, "hidden while pinning");
    await fixAt(page, 1, 1.0405, 2);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("mat.pin.")))));
    assert.deepEqual(saved, { lat: 1.0405, lng: 2 });
    await expectText(page, "#cpPinT", "Pinned on this phone");
    await page.click("#cpGo");
    await fixAt(page, 2, 1.0405, 2.0001);
    await expectText(page, "#cpFar", /^[\d,]+ m$/);
    assert.equal(await page.locator("#cpDoor").isVisible(), false, "pinned: the distance reads from the pin, nothing asked");
  },
});
module.exports = cases;
