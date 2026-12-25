// Settings (Task 12): the "You 設定" sheet.

const assert = require("node:assert/strict");
const { ORIGIN, SEED, NOON12, open, advance, until, atRest, text, expectText, visible } = require("./helpers.cjs");

// ---- small tools for this file ----

// A made-up planner sheet: its id and Payments tab (Task 12).
const PLANNER_ID = "fakePlannerSheet_0123456789abcdefXYZ";
// As if a phone pulled a moment ago, so opening the app does not pull on its own and Fetch is what brings payments in.
const JUST_PULLED = new Date(NOON12).toISOString();
const PHEAD = ["payment_id", "date_paid", "payer", "description", "category", "vendor", "booking_ref", "amount", "currency", "amount_cad", "cad_is_exact", "split_between", "split_type", "status", "include_in_split", "source", "added_by", "notes"];
const prow = (o) => PHEAD.map((h) => (o[h] === undefined ? "" : o[h]));
const PLANNER = [
  PHEAD,
  prow({ payment_id: "X7", date_paid: "2037-12-11", payer: "Mika", description: "Rail pass", category: "transport", vendor: "North Rail", booking_ref: "AB12", amount: 24750, currency: "JPY", amount_cad: 221.52, cad_is_exact: "yes", split_between: "Mika, Aron, Tess", split_type: "equal", include_in_split: "yes" }),
  prow({ payment_id: "Q3", date_paid: "2037-12-12", payer: "Aron", description: "Noodle bar", category: "food", vendor: "Ramen Ya", amount: 3600, currency: "JPY", split_between: "Mika, Aron", split_type: "equal", include_in_split: "yes" }),
  // Read fine but can't be brought in (a personal payment): it needs a look in the planner.
  prow({ payment_id: "P5", payer: "Mika", description: "Own souvenir", amount: 900, currency: "JPY", split_between: "Mika", split_type: "personal", include_in_split: "yes" }),
];

const isOpen = (page) => page.evaluate(() => document.getElementById("you").classList.contains("is-open"));
// Open, and risen all the way (the sheet slides up over 500 ms).
const waitYou = (page) => atRest(page, "#you", { message: "the settings sheet opens" });
const waitYouClosed = (page) => atRest(page, "#you", { open: false, message: "the settings sheet closes" });
const loads = (backend) => backend.requests.filter((r) => r.action === "load").length;
const setPersonRequests = (backend) => backend.requests.filter((r) => r.action === "setPerson").length;
const people = (backend) => backend.fake.primitives.readTable_("People");
const addressOf = (backend, name) => people(backend).find((p) => p.name === name).etransfer;
const mailValue = (page) => page.inputValue("#setMail");
const clipboard = (page) => page.evaluate(() => navigator.clipboard.readText());
const storage = (page, k) => page.evaluate((key) => localStorage.getItem(key), k);
const waitMail = (page, v) => until(async () => (await mailValue(page)) === v, "the address field reads " + JSON.stringify(v));

async function ready(page, opts = {}) {
  const backend = await open(page, { seed: SEED, nowMs: NOON12, ...opts });
  await until(() => page.evaluate(() => document.querySelectorAll("#rc .rc-row").length > 0), "the receipt draws");
  return backend;
}

async function openYou(page) {
  await page.click("#youBtn");
  await waitYou(page);
}

async function pick(page, name) {
  await page.click('#setWho [data-me="' + name + '"]');
  await until(async () => (await storage(page, "mat.me")) === name, "mat.me is " + name);
}

module.exports = [
  {
    name: "You opens the sheet, titled You 設定, a dialog with focus inside, rows in order; Done, the scrim and Escape close it and focus returns to You",
    async run({ page }) {
      await ready(page);
      assert.equal(await isOpen(page), false);
      assert.equal(await page.evaluate(() => document.getElementById("you").inert), true);
      await openYou(page);
      assert.equal(await page.getAttribute("#you", "role"), "dialog");
      assert.equal(await page.getAttribute("#you", "aria-modal"), "true");
      assert.equal(await text(page, "#you .sheet-top span"), "Settings設定");
      assert.equal(await page.evaluate(() => document.getElementById("you").contains(document.activeElement)), true, "focus moves into the sheet");
      const order = await page.evaluate(() => {
        const ids = ["setWho", "setMail", "setSound", "setHist", "setFresh", "setDemo", "setHow", "setInstall", "setInvite", "setClaude", "setPlanner", "setSheet", "setReport", "setForget"];
        const all = [...document.querySelectorAll("#you *")];
        return ids.map((id) => all.indexOf(document.getElementById(id)));
      });
      assert.ok(order.every((n) => n > 0) && order.slice().sort((a, b) => a - b).join() === order.join(), "rows are in the asked order: " + order);

      await page.click("#youDone");
      await waitYouClosed(page);
      assert.equal(await page.evaluate(() => document.activeElement.id), "youBtn", "focus returns to You");
      await openYou(page);
      await page.mouse.click(195, 60); // the dimmed table above the sheet
      await waitYouClosed(page);
      await openYou(page);
      await page.keyboard.press("Escape");
      await waitYouClosed(page);
    },
  },
  {
    name: "one overlay at a time: Settings closes the register, the line sheet and History, and each of them closes Settings",
    async run({ page }) {
      await ready(page);
      const reg = () => page.evaluate(() => globalThis.__matTest.register.isOpen());
      const lineOpen = () => page.evaluate(() => document.getElementById("line").classList.contains("is-open"));
      const histOpen = () => page.evaluate(() => document.getElementById("hist").classList.contains("is-open"));
      // The register is open: You cannot be tapped under it, so open it from code, then use You from code's door (the button).
      await page.evaluate(() => globalThis.__matTest.register.open());
      await until(reg, "register opens");
      await page.evaluate(() => document.getElementById("youBtn").click());
      await waitYou(page);
      await until(async () => !(await reg()), "the register closed");

      await page.click("#youDone");
      await waitYouClosed(page);
      await page.click("#rc .rc-row");
      await until(lineOpen, "line sheet opens");
      await page.evaluate(() => document.getElementById("youBtn").click());
      await waitYou(page);
      await until(async () => !(await lineOpen()), "the line sheet closed");

      await page.evaluate(() => document.getElementById("histBtn").click());
      await until(histOpen, "history opens");
      assert.equal(await isOpen(page), false, "History closed Settings");
      await page.evaluate(() => document.getElementById("youBtn").click());
      await waitYou(page);
      await until(async () => !(await histOpen()), "History closed");

      await page.evaluate(() => document.getElementById("ring").click());
      await until(reg, "Ring up opens the register");
      assert.equal(await isOpen(page), false, "the register closed Settings");
    },
  },
  {
    name: "on the shared link: switching person stores mat.me and #say follows; each person's address shows read-only, with the line to open your own link (security)",
    async run({ page }) {
      const backend = await ready(page, { seed: { ...SEED, people: { Mika: { etransfer: "mika@example.test" }, Aron: { etransfer: "aron@example.test" } } } });
      await expectText(page, "#say", "You’re owed C$1,343.08.");
      await openYou(page);
      assert.equal(await text(page, "#setWhoH"), "Which one are you?");
      assert.equal(await page.locator("#setWho [data-me]").count(), 3);
      assert.equal(await page.getAttribute('#setWho [data-me="Mika"]', "aria-pressed"), "true");
      await waitMail(page, "mika@example.test");
      assert.equal(await page.isDisabled("#setMail"), true, "read-only on the shared link");
      assert.equal(await page.isDisabled("#setMailSave"), true);
      assert.equal(await text(page, "#setMailS"), "Open your own link to change this.");

      await pick(page, "Aron");
      await expectText(page, "#say", "You owe Mika C$221.73.");
      assert.equal(await page.getAttribute('#setWho [data-me="Aron"]', "aria-pressed"), "true");
      assert.equal(await page.getAttribute('#setWho [data-me="Mika"]', "aria-pressed"), "false");
      await waitMail(page, "aron@example.test");
      assert.equal(await page.isDisabled("#setMail"), true);
      // Even a request made by hand is refused by the backend.
      const r = await backend.handle({ key: "test-key", actor: "Aron", action: "setPerson", args: { name: "Aron", patch: { etransfer: "x@example.test" } } });
      assert.equal(r.ok, false);
      assert.equal(addressOf(backend, "Aron"), "aron@example.test");
      assert.equal(setPersonRequests(backend), 1, "the phone sent nothing itself");
      assert.equal(await visible(page, "#setInvite"), true, "the shared link still has its invite row");
      assert.equal(await visible(page, "#setClaude"), false, "the Claude link is never on the shared link");
    },
  },
  {
    name: "on your own link: You shows only you, with no choice; your own address is editable; the backend refuses anyone else's (security)",
    async run({ page }) {
      const backend = await ready(page, { own: "Aron", seed: { ...SEED, people: { Mika: { etransfer: "mika@example.test" } } } });
      await expectText(page, "#say", "You owe Mika C$221.73.");
      await openYou(page);
      assert.equal(await text(page, "#setWhoH"), "This phone is");
      assert.equal(await page.locator("#setWho [data-me]").count(), 1);
      assert.equal(await page.getAttribute("#setWho [data-me]", "data-me"), "Aron");
      assert.equal(await page.isDisabled("#setWho [data-me]"), true, "no choice");
      assert.equal(await visible(page, "#first"), false, "and no chooser on top");
      assert.equal(await text(page, "#setMailS"), "The others see it when they owe you money");
      assert.equal(await page.isDisabled("#setMail"), false);
      await page.fill("#setMail", "aron@example.test");
      await page.click("#setMailSave");
      await until(() => addressOf(backend, "Aron") === "aron@example.test", "Aron's address saved");
      assert.equal(addressOf(backend, "Mika"), "mika@example.test", "Mika's is untouched");
      const sent = backend.requests.filter((r) => r.action === "setPerson");
      assert.equal(sent.at(-1).actor, undefined, "no name is sent on your own link");
      const other = await backend.handle({ key: backend.ownKeys.Aron, action: "setPerson", args: { name: "Mika", patch: { etransfer: "x@example.test" } } });
      assert.deepEqual([other.ok, other.message], [false, "You can only change your own settings."]);
      assert.equal(await visible(page, "#setInvite"), false, "your own link is not for inviting others");
      assert.equal(await visible(page, "#setClaude"), true, "each person on their own link has their Claude link (issue 18)");
      // A reload keeps you, from the saved trip.
      await page.reload();
      await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.personal === true), "still on the own link");
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.me")), "Aron");
    },
  },
  {
    name: "e-Transfer: the field is built for an address, an unchanged save sends nothing, a save is kept after reopening, a failed one keeps what was typed",
    async run({ page }) {
      const backend = await ready(page, { own: "Mika" });
      await openYou(page);
      const attrs = await page.$eval("#setMail", (i) => ({
        maxlength: i.getAttribute("maxlength"),
        autocapitalize: i.getAttribute("autocapitalize"),
        autocorrect: i.getAttribute("autocorrect"),
        inputmode: i.getAttribute("inputmode"),
        size: parseFloat(getComputedStyle(i).fontSize),
      }));
      assert.deepEqual({ ...attrs, size: undefined }, { maxlength: "80", autocapitalize: "none", autocorrect: "off", inputmode: "email", size: undefined });
      assert.ok(attrs.size >= 16, "at least 16 px, so iOS does not zoom");
      assert.equal(await page.isDisabled("#setMailSave"), true, "nothing to save yet");

      // An address with markup is shown as text, never as HTML.
      const odd = "<b>x</b>@example.test";
      await page.fill("#setMail", odd);
      await page.click("#setMailSave");
      await until(() => addressOf(backend, "Mika") === odd, "saved as typed");
      assert.equal(await page.locator("#you b", { hasText: "x" }).count(), 0, "no element made from the address");
      assert.equal(await mailValue(page), odd);

      // The same value again: Save is off and Enter sends nothing.
      const sent = setPersonRequests(backend);
      assert.equal(await page.isDisabled("#setMailSave"), true);
      await page.focus("#setMail");
      await page.keyboard.press("Enter");
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(setPersonRequests(backend), sent, "an unchanged address sends nothing");

      await page.click("#youDone");
      await waitYouClosed(page);
      await openYou(page);
      assert.equal(await mailValue(page), odd, "reopening shows it");

      // No signal: the typed text stays in the field and Save is still there to try again.
      backend.failWith = "network";
      await page.fill("#setMail", "new@example.test");
      await page.click("#setMailSave");
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(await mailValue(page), "new@example.test", "what was typed is kept");
      assert.equal(addressOf(backend, "Mika"), odd);
      assert.equal(await page.isDisabled("#setMailSave"), false, "Save can be tapped again");
      backend.failWith = null;
      await page.click("#setMailSave");
      await until(() => addressOf(backend, "Mika") === "new@example.test", "saved once the signal is back");
      assert.equal(await mailValue(page), "new@example.test");
    },
  },
  {
    name: "the stamp sound switch flips On and Off and mat.sound between on and off",
    async run({ page }) {
      await ready(page);
      await openYou(page);
      await expectText(page, "#setSoundV", "On");
      await page.click("#setSound");
      await expectText(page, "#setSoundV", "Off");
      assert.equal(await storage(page, "mat.sound"), "off");
      await page.click("#setSound");
      await expectText(page, "#setSoundV", "On");
      assert.equal(await storage(page, "mat.sound"), "on");
      await page.click("#setSound");
      await page.click("#youDone");
      await waitYouClosed(page);
      await openYou(page);
      await expectText(page, "#setSoundV", "Off"); // still off after reopening
    },
  },
  {
    name: "History closes Settings and opens the tape",
    async run({ page }) {
      await ready(page);
      await openYou(page);
      await page.click("#setHist");
      await waitYouClosed(page);
      await atRest(page, "#hist", { message: "the tape opens" });
      await until(() => page.evaluate(() => document.querySelectorAll("#tape .tp-row").length > 0), "entries arrive");
    },
  },
  {
    name: "Last updated reads Up to date 13:20 like the receipt, and a tap fetches once",
    async run({ page }) {
      const backend = await ready(page);
      await openYou(page);
      await expectText(page, "#setFresh", "Up to date 13:20");
      assert.equal(await text(page, "#fresh"), await text(page, "#setFresh"), "the same words as the receipt");
      const before = loads(backend);
      await page.click("#setFresh");
      await until(() => loads(backend) === before + 1, "one load");
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(loads(backend), before + 1, "only one");
      await expectText(page, "#setFresh", "Up to date ✓");
      await advance(page, backend, 2000);
      await expectText(page, "#setFresh", "Up to date 13:20");
    },
  },
  {
    name: "How this works shows the three lines from first open, and folds away again",
    async run({ page }) {
      await ready(page);
      await openYou(page);
      assert.equal(await visible(page, "#setHowLines"), false);
      assert.equal(await page.getAttribute("#setHow", "aria-expanded"), "false");
      await page.click("#setHow");
      assert.equal(await page.getAttribute("#setHow", "aria-expanded"), "true");
      const lines = await page.$$eval("#setHowLines .how-l", (els) => els.map((e) => e.textContent));
      const { HOW_LINES } = await import("../../js/views/first.js");
      assert.deepEqual(lines, HOW_LINES);
      assert.deepEqual(lines, ["Add what you paid.", "The slip says who pays whom.", "Stamp it the moment you send."]);
      await page.click("#setHow");
      assert.equal(await visible(page, "#setHowLines"), false);
    },
  },
  {
    name: "the invite link copies origin + path + #k=<key>, the bar says so, and the key is never on screen",
    async run({ page }) {
      await ready(page);
      await openYou(page);
      await page.click("#setInvite");
      await expectText(page, "#ubarT", "Link copied.");
      const expected = await page.evaluate(() => location.origin + location.pathname + "#k=test-key");
      assert.equal(await clipboard(page), expected);
      assert.equal(expected, ORIGIN + "/#k=test-key");
      assert.equal(await page.evaluate(() => document.body.innerText.includes("test-key") || document.body.innerHTML.includes("test-key")), false, "the key is not drawn anywhere");
      assert.equal(await page.evaluate(() => location.hash), "", "and not in the address bar");
    },
  },
  {
    name: "Add to Home Screen copies the link, carries the key in the address (a fragment) but never in a manifest, shows two steps; closing takes it back",
    async run({ page }) {
      await ready(page);
      await openYou(page);
      assert.ok(await visible(page, "#setInstall"));
      assert.equal(await page.evaluate(() => document.querySelector("#setInstall > span").firstChild.textContent), "Add to Home Screen");
      assert.equal(await text(page, "#setInstall small"), "Opens like an app, full screen");
      assert.equal(await visible(page, "#setInstallHow"), false, "the steps wait for the tap");
      const manifest = () => page.evaluate(() => [...document.querySelectorAll('link[rel="manifest"]')].map((l) => l.getAttribute("href")));
      assert.deepEqual(await manifest(), ["manifest.webmanifest"]);
      await page.evaluate(() => {
        globalThis.__blobs = 0;
        const make = URL.createObjectURL.bind(URL);
        URL.createObjectURL = (b) => {
          globalThis.__blobs++;
          return make(b);
        };
      });
      await page.click("#setInstall");
      await expectText(page, "#ubarT", "Link copied.");
      assert.equal(await clipboard(page), ORIGIN + "/#k=test-key");
      assert.equal(await page.evaluate(() => location.hash), "#k=test-key");
      assert.equal(await page.evaluate(() => location.search), "", "never in a query string");
      const steps = await page.$$eval("#setInstallHow > span", (els) => els.map((e) => e.textContent));
      assert.deepEqual(steps, ["1. Tap Share, then Add to Home Screen.", "2. If it asks for your trip link, paste: it’s already copied."]);
      assert.ok(await visible(page, "#setInstallHow"));
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.deepEqual(await manifest(), ["manifest.webmanifest"], "the page's own manifest, unchanged");
      assert.equal(await page.evaluate(() => globalThis.__blobs), 0, "no keyed manifest is made");
      assert.equal(await page.evaluate(() => document.body.innerText.includes("test-key")), false, "the key is not drawn");

      await page.click("#youDone");
      await waitYouClosed(page);
      assert.equal(await page.evaluate(() => location.hash), "", "the key leaves the address bar");
      await openYou(page);
      assert.equal(await visible(page, "#setInstallHow"), false, "the steps are folded away again");
    },
  },
  {
    name: "Add to Home Screen is hidden in standalone display mode",
    async run({ page }) {
      await page.addInitScript(() => {
        const real = window.matchMedia.bind(window);
        window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { ...real(q), matches: true, media: q } : real(q));
      });
      await ready(page);
      assert.equal(await page.evaluate(() => matchMedia("(display-mode: standalone)").matches), true, "standalone is emulated");
      await openYou(page);
      assert.equal(await visible(page, "#setInstall"), false);
      assert.ok(await visible(page, "#setInvite"));
    },
  },
  {
    name: "Add to Home Screen is hidden with iOS standalone",
    async run({ page }) {
      await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "standalone", { get: () => true, configurable: true }));
      await ready(page);
      await openYou(page);
      assert.equal(await visible(page, "#setInstall"), false, "hidden on an iPhone Home Screen app too");
      assert.ok(await visible(page, "#setInvite"));
    },
  },
  {
    name: "Google Sheet is a real link that opens in a new tab on the owner's own link; with no sheet address the row is hidden",
    async run({ page }) {
      const backend = await ready(page, { own: "Mika" });
      await openYou(page);
      assert.equal(await page.getAttribute("#setSheet", "href"), "https://example.test/sheet");
      assert.equal(await page.getAttribute("#setSheet", "target"), "_blank");
      assert.equal(await page.getAttribute("#setSheet", "rel"), "noopener");
      assert.equal(await page.evaluate(() => document.getElementById("setSheet").tagName), "A");
      assert.ok(await visible(page, "#setSheet"));

      // A backend that has no sheet address to give.
      const orig = backend.handle;
      backend.handle = async (body) => {
        const r = await orig.call(backend, body);
        if (r && r.ok && r.data && "sheetUrl" in r.data) r.data.sheetUrl = "";
        return r;
      };
      await page.click("#setFresh");
      await until(async () => !(await visible(page, "#setSheet")), "the row is hidden");
      assert.equal(await page.getAttribute("#setSheet", "href"), null);
    },
  },
  {
    name: "Report a problem copies who, Money, the version, the time and the five newest history sentences, never the key",
    async run({ page }) {
      const backend = await ready(page);
      await openYou(page);
      await expectText(page, "#setReportS", "Copies a short note to paste to Mika or Claude");
      await page.click("#setReport");
      await expectText(page, "#ubarT", "Copied. Paste it to Mika or Claude.");
      const note = await clipboard(page);
      const { APP_VERSION } = await import("../../js/config.js");
      assert.match(note, /^Who: Mika$/m);
      assert.match(note, /^Screen: Money$/m);
      assert.ok(note.includes("App version: " + APP_VERSION));
      assert.match(note, /^Time: Sat Dec 12, 13:20$/m);
      const entries = await backend.handle({ key: "test-key", actor: "Mika", via: "app", action: "history", args: {} });
      const newest = entries.data.entries.slice(0, 5).map((e) => e.who + " " + e.summary + (e.via === "claude" ? " (through Claude)" : ""));
      assert.equal(newest.length, 5);
      assert.deepEqual(note.split("\n").filter((l) => l.startsWith("- ")), newest.map((x) => "- " + x));
      assert.equal(note.includes("test-key"), false, "no trip key in the note");
      // What the phone says about its screen, for a layout problem that only shows on one phone.
      assert.match(note, /^This phone’s screen:$/m);
      assert.match(note, /^  screen \d+ x \d+ · inner 390 x 844$/m);
      assert.ok(note.indexOf("This phone’s screen:") < note.indexOf("What went wrong:"));
      assert.equal(await page.isDisabled("#setReport"), false);
    },
  },
  {
    name: "Report a problem with no signal says history unavailable and still copies",
    async run({ page }) {
      const backend = await ready(page);
      await openYou(page);
      backend.failWith = "network";
      await page.click("#setReport");
      await expectText(page, "#ubarT", "Copied. Paste it to Mika or Claude.");
      const note = await clipboard(page);
      assert.match(note, /^Latest changes: history unavailable$/m);
      assert.equal(note.split("\n").some((l) => l.startsWith("- ")), false);
      assert.match(note, /^Who: Mika$/m);
      backend.failWith = null;
    },
  },
  {
    name: "Report a problem says it couldn’t copy when the note cannot be built",
    async run({ page }) {
      await ready(page);
      await openYou(page);
      await page.evaluate(() => navigator.clipboard.writeText("before"));
      await page.evaluate(() => {
        globalThis.__matTest.store.loadHistory = () => Promise.reject(new Error("test"));
      });
      await page.click("#setReport");
      await expectText(page, "#ubarT", "Couldn’t copy. Try again.");
      await until(async () => !(await page.isDisabled("#setReport")), "the button comes back");
      assert.equal(await clipboard(page), "before", "nothing was copied");
    },
  },
  {
    name: "Claude link copies the connector address (the owner, on his own link)",
    async run({ page }) {
      const backend = await ready(page, { own: "Mika" });
      await openYou(page);
      assert.equal(await page.evaluate(() => document.querySelector("#setClaude > span").firstChild.textContent), "Claude link");
      assert.equal(await text(page, "#setClaude small"), "Lets your Claude add stops and expenses. Keep it to yourself.");
      assert.equal(await text(page, "#setClaude b"), "Copy");
      await page.click("#setClaude");
      await expectText(page, "#ubarT", "Claude link copied.");
      const { API_URL } = await import("../../js/config.js");
      const token = backend.fake.claudeLinkOf("Mika");
      assert.equal(await clipboard(page), API_URL + "?t=" + token);
      assert.match(await clipboard(page), /\?t=[0-9a-f]{64}$/);
      assert.equal((await clipboard(page)).includes("&as="), false, "who it is comes from the token");
      assert.equal((await clipboard(page)).includes("claude-token"), false, "not the old one-token link");
      const seen = await page.evaluate(() => [document.body.innerText, document.body.innerHTML, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), location.href].join("|"));
      assert.equal(seen.includes(token), false, "the token is not drawn, stored or in the address");
      assert.equal(backend.requests.filter((r) => r.action === "claudeLink").length, 1);
      assert.equal(await page.isDisabled("#setClaude"), false, "the row can be tapped again");

      // iPhone Safari: the clipboard is written within the tap itself, as a
      // ClipboardItem whose text arrives later, never after the reply.
      await page.evaluate(() => globalThis.__matTest.store.clearNotice());
      const inTap = await page.evaluate(() => {
        const clip = navigator.clipboard;
        const write = clip.write.bind(clip);
        globalThis.__clip = { write: 0, writeText: 0 };
        clip.write = (items) => {
          globalThis.__clip.write++;
          return write(items);
        };
        const writeText = clip.writeText.bind(clip);
        clip.writeText = (t) => {
          globalThis.__clip.writeText++;
          return writeText(t);
        };
        document.getElementById("setClaude").click();
        return globalThis.__clip.write;
      });
      assert.equal(inTap, 1, "clipboard.write is called before the tap's handler returns");
      await expectText(page, "#ubarT", "Claude link copied.");
      assert.deepEqual(await page.evaluate(() => globalThis.__clip), { write: 1, writeText: 0 });
      assert.match(await clipboard(page), /\?t=[0-9a-f]{64}$/);
      assert.equal(await clipboard(page), API_URL + "?t=" + token);
    },
  },
  {
    name: "Claude link: every personal link has the row and its own token; each tap asks again (security)",
    async run({ page, newPhone }) {
      const backend = await ready(page, { own: "Mika" });
      await openYou(page);
      await page.click("#setClaude");
      await expectText(page, "#ubarT", "Claude link copied.");
      await page.evaluate(() => globalThis.__matTest.store.clearNotice());
      await page.click("#setClaude");
      await until(async () => backend.requests.filter((r) => r.action === "claudeLink").length === 2, "the token is not kept between taps");
      const { API_URL } = await import("../../js/config.js");
      const mine = backend.fake.claudeLinkOf("Mika");
      // Aron, on their own link: the same row, the same three strings, their own token.
      const aron = await newPhone();
      await ready(aron, { backend, own: "Aron" });
      await openYou(aron);
      assert.equal(await aron.evaluate(() => document.getElementById("setClaude").hidden), false);
      assert.equal(await aron.evaluate(() => document.querySelector("#setClaude > span").firstChild.textContent), "Claude link");
      assert.equal(await text(aron, "#setClaude small"), "Lets your Claude add stops and expenses. Keep it to yourself.");
      assert.equal(await text(aron, "#setClaude b"), "Copy");
      await aron.click("#setClaude");
      await expectText(aron, "#ubarT", "Claude link copied.");
      const theirs = backend.fake.claudeLinkOf("Aron");
      assert.match(theirs, /^[0-9a-f]{64}$/);
      assert.notEqual(theirs, mine, "their own token, not Mika's");
      assert.equal(await clipboard(aron), API_URL + "?t=" + theirs);
      assert.equal(backend.requests.filter((r) => r.action === "claudeLink").length, 3);
    },
  },
  {
    name: "Claude link: the shared link and a phone with no key have no row, and ask nothing (security)",
    async run({ page: shared, newPhone }) {
      const backend = await ready(shared, { me: "Mika" });
      await openYou(shared);
      assert.equal(await shared.evaluate(() => document.getElementById("setClaude").hidden), true, "the shared link");
      const none = await newPhone();
      await open(none, { seed: SEED, nowMs: NOON12, backend, key: null });
      await expectText(none, "#gate p", "Nothing of the trip is on this phone yet. Open your MAT link from your email again, or paste it here.");
      assert.equal(await none.evaluate(() => { const r = document.getElementById("setClaude"); return !r || r.hidden; }), true, "a phone with no key");
      assert.equal(await visible(none, "#setClaude"), false);
      assert.equal(backend.requests.filter((r) => r.action === "claudeLink").length, 0, "nobody asked");
    },
  },
  {
    name: "Claude link on another person's link: a change made with it shows in History under their name, through Claude",
    async run({ page }) {
      const backend = await ready(page, { own: "Tess" });
      await openYou(page);
      await page.click("#setClaude");
      await expectText(page, "#ubarT", "Claude link copied.");
      const link = await clipboard(page);
      const t = decodeURIComponent(link.slice(link.indexOf("?t=") + 3));
      assert.equal(t, backend.fake.claudeLinkOf("Tess"));
      const r = backend.fake.mcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "add_stop", arguments: { date: "2037-12-12", title: "Tokyo Tower" } } }, { t });
      assert.notEqual(r.result.isError, true, JSON.stringify(r));
      await page.click("#youDone");
      await waitYouClosed(page);
      await page.evaluate(() => globalThis.__matTest.store.refresh());
      await page.evaluate(() => document.getElementById("histBtn").click());
      await atRest(page, "#hist", { message: "the tape opens" });
      await until(
        () => page.$$eval("#tape .tp-row .tp-s", (rows) => rows.some((x) => /^Tess added Tokyo Tower .*\(through Claude\)$/.test(x.textContent))),
        "Tess added … (through Claude) is on the tape",
      );
    },
  },
  {
    name: "Claude link: after the person's trip link is cancelled the copied link is refused",
    async run({ page }) {
      const backend = await ready(page, { own: "Aron" });
      await openYou(page);
      await page.click("#setClaude");
      await expectText(page, "#ubarT", "Claude link copied.");
      const link = await clipboard(page);
      const t = decodeURIComponent(link.slice(link.indexOf("?t=") + 3));
      const list = (tok) => backend.fake.mcp({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { t: tok });
      assert.equal(list(t).result.tools.length, 12, "it works first");
      backend.fake.world.cancelLinkForPerson2();
      assert.deepEqual(list(t).error, { code: -32001, message: "Unauthorized" });
    },
  },
  {
    name: "Claude link with no signal says so and copies nothing",
    async run({ page }) {
      const backend = await ready(page, { own: "Mika" });
      await openYou(page);
      await page.evaluate(() => navigator.clipboard.writeText("before"));
      backend.failWith = "network";
      await page.click("#setClaude");
      await expectText(page, "#ubarT", "Can’t reach the trip sheet. Try again.");
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(await clipboard(page), "before", "nothing was copied");
      await until(async () => !(await page.isDisabled("#setClaude")), "the row comes back");
    },
  },
  {
    name: "Claude link: a trip with no token yet gives the backend's sentence; closing Settings while it is on its way copies nothing",
    async run({ page }) {
      const backend = await ready(page, { own: "Mika" });
      await openYou(page);
      await page.evaluate(() => navigator.clipboard.writeText("before"));
      const seed = backend.fake.props.CLAUDE_SEED;
      delete backend.fake.props.CLAUDE_SEED;
      await page.click("#setClaude");
      await expectText(page, "#ubarT", "The Claude link isn’t set up yet. Ask Mika to run migrate.");
      assert.equal(await clipboard(page), "before");

      backend.fake.props.CLAUDE_SEED = seed;
      let release;
      let asked = 0;
      const gate = new Promise((r) => (release = r));
      const handle = backend.handle;
      backend.handle = async (body) => {
        if (body.action === "claudeLink") {
          asked++;
          await gate;
        }
        return handle(body);
      };
      await page.evaluate(() => globalThis.__matTest.store.clearNotice());
      await page.click("#setClaude");
      await until(() => asked === 1, "the token is asked for");
      await page.click("#youDone");
      await waitYouClosed(page);
      release();
      await until(async () => !(await page.isDisabled("#setClaude")), "the tap has finished");
      assert.equal(await clipboard(page), "before", "nothing was copied after Settings closed");
      assert.notEqual(await text(page, "#ubarT"), "Claude link copied.");
    },
  },
  {
    name: "Planner payments: no row while no planner sheet is linked",
    async run({ page }) {
      await ready(page);
      await openYou(page);
      assert.equal(await page.evaluate(() => document.getElementById("setPlanner").hidden), true, "the row is there, hidden");
      assert.equal(await page.isHidden("#setPlanner"), true);
    },
  },
  {
    name: "Issue 101: on a friend's own link neither Planner payments nor Google Sheet is in the sheet, and no Sheet address is on the phone; on the owner's both are, at 320 wide",
    viewport: { width: 320, height: 640 },
    async run({ page, newPhone }) {
      const seed = { ...SEED, planner: PLANNER, plannerId: PLANNER_ID, paymentsPulledAt: JUST_PULLED };
      const backend = await ready(page, { own: "Aron", seed });
      await openYou(page);
      const rowState = (p) => p.evaluate(() => ["setPlanner", "setPlannerP", "setSheet"].map((id) => {
        const n = document.getElementById(id);
        return [id, n.hidden, getComputedStyle(n).display, n.getAttribute("href")];
      }));
      assert.deepEqual(await rowState(page), [["setPlanner", true, "none", null], ["setPlannerP", true, "none", null], ["setSheet", true, "none", null]]);
      // Out of the tab order: Tab from Report a problem backwards never lands on them.
      const reachable = await page.evaluate(() => [...document.querySelectorAll("#you button, #you a[href], #you input")].filter((n) => n.offsetParent !== null).map((n) => n.id));
      assert.equal(reachable.includes("setPlanner") || reachable.includes("setSheet"), false, "neither can take focus: " + reachable);
      const ids = await page.$$eval("#you .set-r", (els) => els.filter((e) => !e.hidden).map((e) => e.id));
      // Issue 18: a friend on their own link has their Claude link too.
      assert.deepEqual(ids.slice(-4), ["setInstall", "setClaude", "setReport", "setForget"], "a friend's list ends Add to Home Screen, Claude link, Report a problem, Forget this phone");
      const onPhone = await page.evaluate(() => [document.documentElement.outerHTML, JSON.stringify({ ...localStorage }), JSON.stringify(globalThis.__matTest.store.state)].join("|"));
      assert.equal(onPhone.includes("example.test/sheet"), false, "the Sheet's address is nowhere on a friend's phone");
      const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      assert.ok(w[0] <= w[1], "no sideways scroll at 320: " + w);

      // The owner, on the same trip, has both, and both work.
      const mika = await newPhone();
      await ready(mika, { own: "Mika", backend });
      await openYou(mika);
      assert.equal(await mika.isVisible("#setPlanner"), true);
      assert.equal(await mika.isVisible("#setSheet"), true);
      assert.equal(await mika.getAttribute("#setSheet", "href"), "https://example.test/sheet");
      await mika.click("#setPlanner");
      await expectText(mika, "#setPlanner b", "Added 2");
    },
  },
  {
    name: "Planner payments: a tap brings the planner's payments onto the receipt and says so; a second tap finds nothing new; History says from the planner",
    async run({ page }) {
      const backend = await ready(page, { own: "Mika", seed: { ...SEED, planner: PLANNER, plannerId: PLANNER_ID, paymentsPulledAt: JUST_PULLED } });
      await openYou(page);
      assert.equal(await page.isVisible("#setPlanner"), true);
      assert.equal(await page.evaluate(() => document.querySelector("#setPlanner > span").firstChild.textContent), "Planner payments");
      assert.equal(await text(page, "#setPlanner small"), "Brings in what’s been paid from the planner sheet");
      assert.equal(await text(page, "#setPlanner b"), "Import");

      // While the pull runs: Fetching…, and a second tap does nothing.
      let release;
      const gate = new Promise((r) => (release = r));
      const handle = backend.handle;
      backend.handle = async (body) => {
        if (body.action === "syncPayments") await gate;
        return handle(body);
      };
      await page.click("#setPlanner");
      await expectText(page, "#setPlanner b", "Importing…");
      await page.evaluate(() => document.getElementById("setPlanner").click());
      release();
      await expectText(page, "#ubarT", "Added 2 payments from the planner. 1 payment needs a look in the planner. See Settings for which.");
      await expectText(page, "#setPlanner b", "Added 2");
      assert.equal(backend.requests.filter((r) => r.action === "syncPayments").length, 1, "one pull for two taps");
      backend.handle = handle;

      await page.click("#youDone");
      await waitYouClosed(page);
      const titles = () => page.$$eval("#rc .rc-row .rc-t", (els) => els.map((e) => e.firstChild.textContent));
      await until(async () => (await titles()).includes("Rail pass") && (await titles()).includes("Noodle bar"), "the payments are on the receipt");

      await page.evaluate(() => globalThis.__matTest.store.clearNotice());
      await openYou(page);
      await page.click("#setPlanner");
      await expectText(page, "#ubarT", "Nothing new in the planner. 1 payment needs a look in the planner. See Settings for which.");
      assert.equal(backend.fake.primitives.readTable_("Expenses").filter((e) => e.note.startsWith("X7 · ")).length, 1, "nothing added twice");

      await page.click("#youDone");
      await waitYouClosed(page);
      await page.evaluate(() => document.getElementById("histBtn").click());
      await until(
        () => page.$$eval("#tape .tp-row .tp-s", (els) => els.some((e) => e.textContent === "Mika rang up Rail pass C$221.52 (from the planner)")),
        "History says the line came from the planner",
      );
      const seen = await page.evaluate(() => [document.body.innerHTML, JSON.stringify({ ...localStorage })].join("|"));
      assert.equal(seen.includes(PLANNER_ID), false, "the planner's id is never on the phone");
    },
  },
  {
    name: "Planner payments: ten a tap; the notice says when there is more, and the next tap brings the rest",
    async run({ page }) {
      const rows = [PHEAD];
      for (let i = 1; i <= 12; i++) rows.push(prow({ payment_id: "R" + i, date_paid: "2037-12-11", payer: "Mika", description: "Ticket " + i, category: "activity", amount: 1000 + i, currency: "JPY", split_between: "Mika, Aron, Tess", split_type: "equal", include_in_split: true }));
      const backend = await ready(page, { own: "Mika", seed: { ...SEED, planner: rows, plannerId: PLANNER_ID, paymentsPulledAt: JUST_PULLED } });
      await openYou(page);
      await page.click("#setPlanner");
      await expectText(page, "#ubarT", "Added 10 payments from the planner. More to bring in: tap Import again.");
      await expectText(page, "#setPlanner b", "Added 10");
      await advance(page, backend, 4000);
      await expectText(page, "#setPlanner b", "Import");
      await page.evaluate(() => globalThis.__matTest.store.clearNotice());
      await page.click("#setPlanner");
      await expectText(page, "#ubarT", "Added 2 payments from the planner.");
      assert.equal(backend.fake.primitives.readTable_("Expenses").filter((e) => /^R\d+$/.test(e.planner_id)).length, 12);
    },
  },
  {
    name: "This phone row: with no ticket pictures on the trip it says the trip works with no signal, Ready, between Trip check and Ticket pictures",
    async run({ page }) {
      await ready(page);
      await openYou(page);
      await expectText(page, "#setPhone", "端末This phoneWorks with no signal: the tripReady");
      assert.equal(await page.evaluate(() => document.getElementById("setPhone").classList.contains("is-not")), false);
      const ids = await page.$$eval("#you .set-r", (els) => els.map((e) => e.id));
      assert.ok(ids.indexOf("setPhone") > ids.indexOf("setCheck") && ids.indexOf("setPhone") < ids.indexOf("setTix"), "its place in the list");
    },
  },
];
