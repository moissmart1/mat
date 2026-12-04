// Issue 136, look C: how to get in to a self check-in stay, 入室方法 in the
// red-ruled box on the hotel card. On the arrival day it is the first thing
// in the card; on other days under the booking (or the address). Empty, it
// says the code is not in MAT, and the owner's phone alone offers Type it in,
// which opens Edit stay at Getting in. The plan is tests/fixtures/plan.json
// over the seed; 13:20 on Dec 12 in Japan (Day 3). Mika is the owner (the
// first person). Every code and place here is made up.

const assert = require("node:assert/strict");
const fs = require("fs");
const { WITH_PLAN, open, until, atRest, text, expectText } = require("./helpers.cjs");

const SHOTS = require("./shots.cjs")("entry");
const shot = async (page, name) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: SHOTS + "/" + name + ".png" });
};

const CODE = "4271 #";
const HOW = "Key box left of the door. Flat 302, 3rd floor.";
// Asakusa hotel's first night moved to today (Dec 12), so today is its arrival day.
const TONIGHT = { firstNight: "2037-12-12", lastNight: "2037-12-12" };

function seedWith(patch, id = "planstay0001") {
  const seed = JSON.parse(JSON.stringify(WITH_PLAN));
  Object.assign(seed.stays.find((s) => s.id === id), patch);
  return seed;
}

const tk = (date) => '#rail .pg[data-date="' + date + '"]';

async function ready(page, opts = {}) {
  const backend = await open(page, { seed: WITH_PLAN, tab: "days", own: "Mika", ...opts });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
  return backend;
}
async function openCard(page, date = "2037-12-12") {
  await page.evaluate((sel) => document.querySelector(sel).scrollIntoView(), tk(date));
  await page.dispatchEvent(tk(date) + " .tk-stay", "click");
  await atRest(page, "#stay", { message: "the hotel card opens" });
}
// The card's children in order, by class.
const order = (page) => page.evaluate(() => [...document.querySelectorAll("#stayBody > *")].map((n) => n.className));
// The box: { cls, head, big, how, foot, key }.
const box = (page) =>
  page.evaluate(() => {
    const b = document.querySelector("#stay .en-box");
    if (!b) return null;
    const t = (sel) => (b.querySelector(sel) ? b.querySelector(sel).textContent : null);
    return { cls: b.className, head: t(".en-k"), big: t(".en-code") ?? t(".en-none"), how: t(".en-how"), foot: t(".en-kept"), key: t(".en-type") };
  });

module.exports = [
  {
    name: "arrival day, typed in: the box is first in the card, the code large, the way in under it; kept with no signal",
    viewport: { width: 390, height: 844 },
    async run({ page }) {
      const backend = await ready(page, { seed: seedWith({ ...TONIGHT, selfCheckin: true, entry: CODE + "\n" + HOW }) });
      await openCard(page);
      assert.equal((await order(page))[0], "en-box");
      assert.deepEqual(await box(page), {
        cls: "en-box",
        head: "入室方法 How to get inSelf check-in · tonight",
        big: CODE,
        how: HOW,
        foot: "On this phone. Only people on this trip see it.",
        key: null,
      });
      assert.equal(await page.getAttribute("#stay .en-box", "role"), "group");
      assert.equal(await page.getAttribute("#stay .en-box", "aria-label"), "How to get in");
      assert.equal(await page.getAttribute("#stay .en-k span span", "aria-hidden"), "true");
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#stay .en-box")).borderTopColor), "rgb(184, 50, 24)");
      await shot(page, "136C-390");
      // With no signal: the same box, from the phone's own copy of the trip.
      backend.failWith = "network";
      await page.reload();
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets paint from saved data");
      await openCard(page);
      assert.equal((await box(page)).big, CODE);
    },
  },
  {
    name: "arrival day, empty, on the owner's phone: dashed box first, 'Entry code: not in MAT', and Type it in opens Edit stay at Getting in",
    viewport: { width: 390, height: 844 },
    async run({ page }) {
      await ready(page, { seed: seedWith({ ...TONIGHT, selfCheckin: true }) });
      await page.clock.resume(); // the sheets slide
      await openCard(page);
      assert.equal((await order(page))[0], "en-box is-none");
      assert.deepEqual(await box(page), {
        cls: "en-box is-none",
        head: "入室方法 How to get inSelf check-in · tonight",
        big: "Entry code: not in MAT",
        how: "See the host’s message in the booking app.",
        foot: "Not typed in yet.Type it in",
        key: "Type it in",
      });
      assert.equal(await page.evaluate(() => Math.round(document.querySelector("#stay .en-type").getBoundingClientRect().height)), 44);
      await shot(page, "136C-empty-390");
      await page.click("#stay .en-type");
      await atRest(page, "#staySheet", { message: "Edit stay opens" });
      await atRest(page, "#stay", { open: false, message: "the card is closed" });
      const at = await page.evaluate(() => {
        const part = document.getElementById("syEntryPart");
        const sheet = document.getElementById("staySheet").getBoundingClientRect();
        const r = part.getBoundingClientRect();
        return { hidden: part.hidden, inView: r.top >= sheet.top - 1 && r.top < sheet.bottom - 100, scrolled: document.getElementById("staySheet").scrollTop > 0 };
      });
      assert.deepEqual(at, { hidden: false, inView: true, scrolled: true });
      assert.deepEqual(await page.evaluate(() => [document.getElementById("syDesk").getAttribute("aria-pressed"), document.getElementById("sySelf").getAttribute("aria-pressed")]), ["false", "true"]);
      assert.equal(await page.isVisible("#syEntry"), true);
    },
  },
  {
    name: "a day before, empty: under the booking (or the name), 'Entry code not in MAT yet' and the first night's day",
    viewport: { width: 390, height: 844 },
    async run({ page }) {
      // Asakusa hotel: a booking, first night tomorrow. Niseko lodge: no booking, no address, from Dec 13.
      const seed = seedWith({ firstNight: "2037-12-13", lastNight: "2037-12-13", selfCheckin: true, tkRef: "TEST-0000" });
      Object.assign(seed.stays.find((s) => s.id === "planstay0002"), { firstNight: "2037-12-14", selfCheckin: true });
      await ready(page, { seed });
      await openCard(page, "2037-12-13");
      let o = await order(page);
      assert.equal(o.indexOf("en-box is-none is-low"), o.indexOf("bk-form") + 1, "right under the booking: " + o);
      assert.deepEqual(await box(page), {
        cls: "en-box is-none is-low",
        head: "入室方法 How to get inSelf check-in · from Sun Dec 13",
        big: "Entry code not in MAT yet",
        how: null,
        foot: "Not typed in yet.Type it in",
        key: "Type it in",
      });
      await shot(page, "136C-before-390");
      await page.click("#stayDone");
      await atRest(page, "#stay", { open: false, message: "the card closes" });
      await openCard(page, "2037-12-14");
      o = await order(page);
      assert.equal(o.indexOf("en-box is-none is-low"), o.indexOf("sy-name") + 1, "no booking, no address: under the name: " + o);
      assert.equal((await box(page)).head, "入室方法 How to get inSelf check-in · from Mon Dec 14");
    },
  },
  {
    name: "a stay that is not self check-in shows no box, even with an entry typed in",
    async run({ page }) {
      await ready(page, { seed: seedWith({ ...TONIGHT, selfCheckin: false, entry: CODE }) });
      await openCard(page);
      assert.equal(await box(page), null);
      assert.equal((await text(page, "#stayBody")).includes("4271"), false);
    },
  },
  {
    name: "a friend's phone: the box, but no Type it in; Edit stay has no Getting in part",
    async run({ page }) {
      await ready(page, { seed: seedWith({ ...TONIGHT, selfCheckin: true }), own: "Aron" });
      await page.clock.resume();
      await openCard(page);
      const b = await box(page);
      assert.equal(b.big, "Entry code: not in MAT");
      assert.equal(b.key, null);
      assert.equal(b.foot, "Not typed in yet.");
      await page.evaluate(() => document.querySelector("#stay .r-edit").scrollIntoView({ block: "center" }));
      await page.click("#stay .r-edit");
      await atRest(page, "#staySheet", { message: "Edit stay opens" });
      assert.equal(await page.evaluate(() => document.getElementById("syEntryPart").hidden), true);
      assert.equal(await page.isVisible("#sySelf"), false);
    },
  },
  {
    name: "the owner types it in Edit stay: Self check-in, the entry; Save sends only those; the card shows it; History never has the code",
    viewport: { width: 390, height: 844 },
    async run({ page }) {
      const backend = await ready(page, { seed: seedWith(TONIGHT) });
      await page.clock.resume();
      await openCard(page);
      assert.equal(await box(page), null, "not self check-in yet");
      await page.evaluate(() => document.querySelector("#stay .r-edit").scrollIntoView({ block: "center" }));
      await page.click("#stay .r-edit");
      await atRest(page, "#staySheet", { message: "Edit stay opens" });
      // Between the Ticket part and the address.
      const where = await page.evaluate(() => [...document.querySelectorAll("#staySheet .st > *")].map((n) => n.id || n.className));
      assert.equal(where.indexOf("syEntryPart"), where.indexOf("syTix") + 1, String(where));
      await expectText(page, "#syEntryPart .st-sec", "入室Getting inOnly people on this trip see it");
      assert.deepEqual(await page.evaluate(() => [document.getElementById("syDesk").getAttribute("aria-pressed"), document.getElementById("sySelf").getAttribute("aria-pressed")]), ["true", "false"]);
      assert.equal(await page.isVisible("#syEntry"), false, "the text box shows only with Self check-in on");
      assert.equal(await page.isVisible("#syEntryHint"), false);
      await page.evaluate(() => document.getElementById("syEntryPart").scrollIntoView({ block: "center" }));
      await page.click("#sySelf");
      assert.equal(await page.isVisible("#syEntry"), true);
      await expectText(page, "#syEntryHint", "The first line is printed large on the card. Empty, the card says the code is not in MAT yet.");
      assert.equal(await page.getAttribute("#syEntry", "maxlength"), "200");
      await page.fill("#syEntry", CODE + "\n" + HOW);
      await shot(page, "136-edit-390");
      await page.click("#sySave");
      await atRest(page, "#staySheet", { open: false, message: "Edit stay closes once saved" });
      const sent = backend.requests.filter((r) => r.action === "saveStay").pop();
      assert.deepEqual(sent.args.stay, { id: "planstay0001", selfCheckin: true, entry: CODE + "\n" + HOW });
      assert.equal(sent.args.merge, true);
      await atRest(page, "#stay", { message: "the card opens again" });
      await until(async () => ((await box(page)) || {}).big === CODE, "the card shows the code");
      assert.equal((await order(page))[0], "en-box");
      // History's words name it, never the code.
      const h = await backend.handle({ key: "test-key", actor: "Mika", action: "history", args: {} });
      assert.equal(h.data.entries[0].summary, "changed the stay Asakusa hotel: self check-in, entry");
      assert.equal(JSON.stringify(h).includes("4271"), false);

      // Front desk: saves selfCheckin false and leaves the entry as typed; the box goes.
      await page.evaluate(() => document.querySelector("#stay .r-edit").scrollIntoView({ block: "center" }));
      await page.click("#stay .r-edit");
      await atRest(page, "#staySheet", { message: "Edit stay opens again" });
      assert.equal(await page.inputValue("#syEntry"), CODE + "\n" + HOW, "filled from the stay");
      await page.evaluate(() => document.getElementById("syEntryPart").scrollIntoView({ block: "center" }));
      await page.click("#syDesk");
      assert.equal(await page.isVisible("#syEntry"), false);
      await page.click("#sySave");
      await atRest(page, "#staySheet", { open: false, message: "Edit stay closes" });
      assert.deepEqual(backend.requests.filter((r) => r.action === "saveStay").pop().args.stay, { id: "planstay0001", selfCheckin: false });
      await atRest(page, "#stay", { message: "the card opens again" });
      await until(async () => (await box(page)) === null, "the box goes");
    },
  },
  {
    name: "320 wide: nothing scrolls sideways, a long first line is printed smaller and wraps, Type it in is 44 px tall",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      const long = "Ring the bell at the side gate, then 8806 on the keypad";
      await ready(page, { seed: seedWith({ ...TONIGHT, selfCheckin: true, entry: long + "\nAverylongwordwithoutanybreaksatalltoseeitwrapinsidethebox" }) });
      await openCard(page);
      const m = await page.evaluate(() => {
        const stay = document.getElementById("stay");
        const over = [...stay.querySelectorAll(".en-box *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.className || e.tagName);
        return { doc: document.scrollingElement.scrollWidth <= innerWidth, sheet: stay.scrollWidth <= stay.clientWidth + 0.5, over, long: document.querySelector("#stay .en-code").classList.contains("is-long") };
      });
      assert.deepEqual(m, { doc: true, sheet: true, over: [], long: true });
      await shot(page, "136C-320");
    },
  },
  {
    name: "320 wide, empty, before the day: nothing scrolls sideways and Type it in is 44 px tall",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      await ready(page, { seed: seedWith({ firstNight: "2037-12-13", lastNight: "2037-12-13", selfCheckin: true, tkRef: "TEST-0000" }) });
      await openCard(page, "2037-12-13");
      await page.evaluate(() => document.querySelector("#stay .en-box").scrollIntoView({ block: "center" }));
      const m = await page.evaluate(() => {
        const stay = document.getElementById("stay");
        const over = [...stay.querySelectorAll(".en-box *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.className || e.tagName);
        return { doc: document.scrollingElement.scrollWidth <= innerWidth, sheet: stay.scrollWidth <= stay.clientWidth + 0.5, over, key: Math.round(document.querySelector("#stay .en-type").getBoundingClientRect().height) };
      });
      assert.deepEqual(m, { doc: true, sheet: true, over: [], key: 44 });
      await shot(page, "136C-before-320");
    },
  },
  {
    name: "the owner's trip check lists a self check-in stay with no entry, and its line opens Edit stay at Getting in",
    viewport: { width: 390, height: 844 },
    async run({ page }) {
      // Niseko lodge: self check-in, first night Dec 13 (tomorrow), nothing typed in.
      await ready(page, { seed: seedWith({ selfCheckin: true }, "planstay0002") });
      await page.clock.resume();
      await page.click("#youBtn");
      await atRest(page, "#you");
      await page.click("#setCheck");
      await atRest(page, "#you", { open: false });
      await atRest(page, "#check");
      const row = '#ckRows .ck-r[data-id="entry:planstay0002"]';
      await until(() => page.evaluate((sel) => !!document.querySelector(sel), row), "the entry line is listed");
      assert.equal((await text(page, row)).includes("No entry code in MAT yet"), true, await text(page, row));
      await page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: "center" }), row);
      await page.click(row);
      await atRest(page, "#check", { open: false });
      await atRest(page, "#staySheet", { message: "Edit stay opens" });
      const at = await page.evaluate(() => {
        const part = document.getElementById("syEntryPart");
        const sheet = document.getElementById("staySheet").getBoundingClientRect();
        const r = part.getBoundingClientRect();
        return { hidden: part.hidden, inView: r.top >= sheet.top - 1 && r.top < sheet.bottom - 100 };
      });
      assert.deepEqual(at, { hidden: false, inView: true });
    },
  },
  {
    name: "fix round 1 M1: at 00:20 after the arrival night the box is still first and says tonight",
    viewport: { width: 390, height: 844 },
    async run({ page }) {
      // First night Dec 11; the clock reads 00:20 on Dec 12, the night of Dec 11 still in force.
      await ready(page, { seed: seedWith({ firstNight: "2037-12-11", lastNight: "2037-12-12", selfCheckin: true, entry: CODE + "\n" + HOW }), nowMs: Date.parse("2037-12-12T00:20:00+09:00") });
      await openCard(page, "2037-12-12");
      assert.equal((await order(page))[0], "en-box");
      const b = await box(page);
      assert.deepEqual([b.cls, b.head, b.big], ["en-box", "入室方法 How to get inSelf check-in · tonight", CODE]);
    },
  },
];
