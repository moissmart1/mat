// Issue 88, look A: the hotel card's "For forms" part, 記入用. Under the
// driver's key, after a tear line: the stay's address in Latin letters and its
// phone, as the arrival card's two boxes, one Copy each. On the phone with no
// signal like the rest of the card; the driver's screen stays Japanese only.
// Edit stay has the two fields. The plan is tests/fixtures/plan.json over the
// seed; 13:20 on Dec 12 in Japan (Day 3). Every address and number is made up.

const assert = require("node:assert/strict");
const fs = require("fs");
const { WITH_PLAN, open, advance, until, atRest, text, expectText } = require("./helpers.cjs");

const SHOTS = require("./shots.cjs")("stayforms");
const shot = async (page, name) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: SHOTS + "/" + name + ".png" });
};

const ADDRESS = "1-1-1 Example-cho, Sample-ku, Tokyo 100-0000";
const PHONE = "03-5550-0000";

function seedWith(patch, id = "planstay0001") {
  const seed = JSON.parse(JSON.stringify(WITH_PLAN));
  Object.assign(seed.stays.find((s) => s.id === id), patch);
  return seed;
}

const tk = (date) => '#rail .pg[data-date="' + date + '"]';

async function ready(page, opts = {}) {
  const backend = await open(page, { seed: WITH_PLAN, tab: "days", ...opts });
  await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
  return backend;
}
async function openCard(page, date = "2037-12-12") {
  await page.dispatchEvent(tk(date) + " .tk-stay", "click");
  await atRest(page, "#stay", { message: "the hotel card opens" });
}
const clipboard = (page) => page.evaluate(() => navigator.clipboard.readText());
// The For forms part, box by box: [caption, value, key].
const boxes = (page) => page.evaluate(() => [...document.querySelectorAll("#stay .sy-ff .sy-box")].map((b) => [b.querySelector(".sy-cap").textContent, b.querySelector(".sy-v").textContent, b.querySelector("button").textContent]));
// Every way of writing the clipboard fails, as on a phone that refuses it.
const denyClipboard = (page) =>
  page.evaluate(() => {
    const no = () => Promise.reject(new Error("denied"));
    navigator.clipboard.write = no;
    navigator.clipboard.writeText = no;
    document.execCommand = () => false;
  });

module.exports = [
  {
    name: "both set: For forms comes after Show to driver, two boxes; each Copy puts its own text on the clipboard and says Copied ✓ for 2 s; the driver's screen has neither",
    viewport: { width: 390, height: 844 },
    async run({ page }) {
      const backend = await ready(page, { seed: seedWith({ addressEn: ADDRESS, phone: PHONE }) });
      await openCard(page);
      const order = await page.evaluate(() => [...document.querySelectorAll("#stayBody > *")].map((n) => n.className));
      assert.ok(order.indexOf("sy-ff") > order.indexOf("drv"), "after the driver's key: " + order);
      await expectText(page, "#stay .sy-ff-h", "記入用For formsWhat the arrival card asks for");
      assert.equal(await page.getAttribute("#stay .sy-ff-h b", "aria-hidden"), "true");
      assert.deepEqual(await boxes(page), [
        ["日本の連絡先 Address in Japan", "Asakusa hotel, " + ADDRESS, "Copy"],
        ["電話番号 Phone", PHONE, "Copy"],
      ]);
      for (const b of await page.$$("#stay .sy-box button")) {
        assert.equal(await b.getAttribute("type"), "button");
        assert.equal(await b.getAttribute("aria-live"), "polite");
      }
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#stay .sy-v")).userSelect), "text");
      await page.evaluate(() => document.querySelector("#stay .sy-ff").scrollIntoView({ block: "end" }));

      await page.click('#stay [data-copy="address"]');
      await expectText(page, '#stay [data-copy="address"]', "Copied ✓");
      assert.equal(await clipboard(page), "Asakusa hotel, " + ADDRESS);
      assert.equal(await page.evaluate(() => document.querySelector('#stay [data-copy="address"]').classList.contains("is-done")), true);
      assert.equal(await text(page, '#stay [data-copy="phone"]'), "Copy", "the other key is untouched");
      await shot(page, "88A-copied-390");
      await advance(page, backend, 1900);
      assert.equal(await text(page, '#stay [data-copy="address"]'), "Copied ✓");
      await advance(page, backend, 200);
      await expectText(page, '#stay [data-copy="address"]', "Copy");
      assert.equal(await page.evaluate(() => document.querySelector('#stay [data-copy="address"]').classList.contains("is-done")), false);

      await page.click('#stay [data-copy="phone"]');
      await expectText(page, '#stay [data-copy="phone"]', "Copied ✓");
      assert.equal(await clipboard(page), PHONE);

      // The driver's screen: Japanese only, no Latin address, no phone.
      await page.evaluate(() => document.querySelector("#stay .drv").scrollIntoView({ block: "center" }));
      await page.click("#stay .drv");
      await atRest(page, "#driver", { message: "the driver's screen opens" });
      const drv = await text(page, "#driver");
      for (const s of [ADDRESS, PHONE, "Example-cho", "5550"]) assert.equal(drv.includes(s), false, "the driver's screen holds " + s + ": " + drv);
    },
  },
  {
    name: "the name already in the address (in any case) is not said twice, and Copy copies exactly what the box shows",
    async run({ page }) {
      await ready(page, { seed: seedWith({ addressEn: "Asakusa Hotel, " + ADDRESS }) });
      await openCard(page);
      assert.deepEqual(await boxes(page), [["日本の連絡先 Address in Japan", "Asakusa Hotel, " + ADDRESS, "Copy"]]);
      await page.click('#stay [data-copy="address"]');
      await expectText(page, '#stay [data-copy="address"]', "Copied ✓");
      assert.equal(await clipboard(page), "Asakusa Hotel, " + ADDRESS, "exactly what the box shows");
    },
  },
  {
    name: "only a phone: one box; with neither: no For forms at all",
    async run({ page }) {
      await ready(page, { seed: seedWith({ phone: PHONE }) });
      await openCard(page);
      assert.deepEqual(await boxes(page), [["電話番号 Phone", PHONE, "Copy"]]);
      // The phone can be called from the card (#171): a key beside Map, digits only in its link.
      const call = await page.evaluate(() => {
        const a = document.querySelector("#stay .r-btns a.sy-tel");
        const no = a && a.querySelector("b.sy-telno");
        return a && { text: a.textContent, number: no && no.textContent, href: a.getAttribute("href"), target: a.target, cls: a.className, inRow: a.parentElement === document.querySelector("#stay .sy-map").parentElement };
      });
      // The number it dials is printed in the key, as typed (#179 A).
      assert.deepEqual(call, { text: "電話 Call" + PHONE, number: PHONE, href: "tel:0355500000", target: "", cls: "r-map alt sy-tel", inRow: true });
      await page.click("#stayDone");
      await atRest(page, "#stay", { open: false, message: "the card closes" });
      await page.evaluate(() => document.querySelector('#rail .pg[data-date="2037-12-13"]').scrollIntoView());
      await openCard(page, "2037-12-13");
      assert.equal(await page.evaluate(() => !!document.querySelector("#stay .sy-ff")), false, "Niseko lodge has neither");
      assert.equal(await page.evaluate(() => !!document.querySelector("#stay a.sy-tel")), false, "no phone: no Call key");
    },
  },
  {
    name: "#171 at 320 × 568: the Call key sits in the row with Map and Booking, whole on screen, nothing wider than the screen",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      await ready(page, { seed: seedWith({ addressEn: ADDRESS, phone: "+81 3-5550-0000" }) });
      await openCard(page);
      await page.evaluate(() => document.querySelector("#stay a.sy-tel").scrollIntoView({ block: "center" }));
      const fit = await page.evaluate(() => {
        const r = document.querySelector("#stay a.sy-tel").getBoundingClientRect();
        const sheet = document.getElementById("stay");
        return { href: document.querySelector("#stay a.sy-tel").getAttribute("href"), whole: r.left >= 0 && r.right <= innerWidth + 0.5 && r.height >= 40, sideways: sheet.scrollWidth > sheet.clientWidth };
      });
      assert.deepEqual(fit, { href: "tel:+81355500000", whole: true, sideways: false });
      assert.equal(await page.evaluate(() => document.querySelector("#stay a.sy-tel .sy-telno").textContent), "+81 3-5550-0000", "#179 A: the number in the key, as typed");
      await shot(page, "171-call-320");
    },
  },
  {
    name: "a phone that refuses the clipboard: the key says Not copied and the text stays there to select",
    async run({ page }) {
      const backend = await ready(page, { seed: seedWith({ addressEn: ADDRESS, phone: PHONE }) });
      await openCard(page);
      await denyClipboard(page);
      await page.evaluate(() => document.querySelector("#stay .sy-ff").scrollIntoView({ block: "end" }));
      await page.click('#stay [data-copy="phone"]');
      await expectText(page, '#stay [data-copy="phone"]', "Not copied");
      assert.equal(await page.evaluate(() => document.querySelector('#stay [data-copy="phone"]').classList.contains("is-done")), false);
      assert.equal(await page.evaluate(() => String(getSelection())), PHONE, "the number is selected, to copy by hand");
      await advance(page, backend, 2100);
      await expectText(page, '#stay [data-copy="phone"]', "Copy");
    },
  },
  {
    name: "with no signal the part is still there, from the phone's own copy of the trip",
    async run({ page }) {
      const backend = await ready(page, { seed: seedWith({ addressEn: ADDRESS, phone: PHONE }) });
      backend.failWith = "network";
      await page.reload();
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets paint from saved data");
      await openCard(page);
      assert.deepEqual((await boxes(page)).map((b) => b[1]), ["Asakusa hotel, " + ADDRESS, PHONE]);
    },
  },
  {
    name: "320 wide: nothing scrolls sideways, a long address wraps inside its box, each Copy is 44 px tall",
    viewport: { width: 320, height: 640 },
    async run({ page }) {
      const long = "Room 1204, 12-34-56 Averyverylongstreetnamewithoutanybreaks-cho, Sample-ku, Tokyo 100-0000";
      await ready(page, { seed: seedWith({ addressEn: long, phone: "+81 (3) 5550-0000" }) });
      await openCard(page);
      await page.evaluate(() => document.querySelector("#stay .sy-ff").scrollIntoView({ block: "end" }));
      const m = await page.evaluate(() => {
        const stay = document.getElementById("stay");
        const over = [...stay.querySelectorAll(".sy-ff *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.className || e.tagName);
        const keys = [...stay.querySelectorAll(".sy-box button")].map((b) => Math.round(b.getBoundingClientRect().height));
        return { doc: document.scrollingElement.scrollWidth <= innerWidth, sheet: stay.scrollWidth <= stay.clientWidth + 0.5, over, keys };
      });
      assert.deepEqual(m, { doc: true, sheet: true, over: [], keys: [44, 44] });
      await shot(page, "88A-320");
    },
  },
  {
    name: "Edit stay: Address in Latin letters and Phone; Save sends them and the card shows them",
    viewport: { width: 390, height: 844 },
    async run({ page }) {
      const backend = await ready(page);
      await page.clock.resume(); // the sheets slide
      await openCard(page);
      await page.evaluate(() => document.querySelector("#stay .r-edit").scrollIntoView({ block: "center" }));
      await page.click("#stay .r-edit");
      await atRest(page, "#staySheet", { message: "Edit stay opens" });
      assert.equal(await page.getAttribute("#syAddrEn", "placeholder"), "As you’d write it on a form");
      assert.equal(await page.getAttribute("#syPhone", "inputmode"), "tel");
      assert.equal(await page.getAttribute("#syPhone", "type"), "tel");
      assert.deepEqual(await page.evaluate(() => ["syAddrEn", "syPhone"].map((id) => document.getElementById(id).closest("label").querySelector("span").textContent)), ["Address in Latin letters", "Phone"]);
      await page.fill("#syAddrEn", ADDRESS);
      await page.fill("#syPhone", PHONE);
      await page.click("#sySave");
      await atRest(page, "#staySheet", { open: false, message: "Edit stay closes once saved" });
      const sent = backend.requests.filter((r) => r.action === "saveStay").pop();
      assert.deepEqual(sent.args.stay, { id: "planstay0001", addressEn: ADDRESS, phone: PHONE });
      assert.equal(sent.args.merge, true);
      await atRest(page, "#stay", { message: "the card opens again" });
      await until(async () => (await boxes(page)).length === 2, "the card shows For forms");
      assert.deepEqual((await boxes(page)).map((b) => b[1]), ["Asakusa hotel, " + ADDRESS, PHONE]);

      // A phone with letters: the backend's sentence, what was typed kept.
      await page.evaluate(() => document.querySelector("#stay .r-edit").scrollIntoView({ block: "center" }));
      await page.click("#stay .r-edit");
      await atRest(page, "#staySheet", { message: "Edit stay opens again" });
      assert.equal(await page.inputValue("#syPhone"), PHONE, "filled from the stay");
      await page.fill("#syPhone", "03-CALL-NOW");
      await page.click("#sySave");
      await expectText(page, "#syMsg", "A phone number has only digits, spaces, +, - and brackets.");
      assert.equal(await page.inputValue("#syPhone"), "03-CALL-NOW");
    },
  },
];
