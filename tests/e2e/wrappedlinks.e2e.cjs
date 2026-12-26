// Who else gets the optional section: the owner's rows in Settings (js/views/you.js wrappedLinkRows), and what the
// links they turn on and off then see. Made-up content and names (tests/fixtures/wrapped/).
//
// The page's clock is paused (helpers.cjs open): `soon` moves it on. MAT_SLOW=1 slows a run on purpose (wrappedkit.cjs).

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { WITH_PLAN, makeBackend, ownKey, viewerKey, until, atRest, expectText } = require("./helpers.cjs");
const { SLOW, LONG, late, phone, soon } = require("./wrappedkit.cjs");
const { desk, load } = require("../fixtures/wrapped/fixture.cjs");

const DEC21 = Date.parse("2037-12-21T10:00:00+09:00"); // the day after the last day: the section has a tab
const ASKS = ["wrappedLinks", "wrappedLink"];

// A backend with a pack up. Mika is the owner; Aron has a link of his own, Tess has none, Nana has an at-home one.
// be.door: null, or async (body) -> an answer in place of the backend's (or it throws: no answer), for the owner's two actions.
function trip({ to = "owner", fixture = load() } = {}) {
  const be = makeBackend({ ...WITH_PLAN, wrapped: {} }, { now: DEC21 });
  be.wrapped = desk(be, fixture, { to });
  for (const name of ["Mika", "Aron"]) ownKey(be, name);
  viewerKey(be, "Nana");
  const { handle } = be;
  be.door = null;
  be.sent = []; // [key, action] of every request from a phone
  be.handle = async (body) => {
    be.sent.push([body.key, body.action]);
    if (SLOW) await late();
    const said = be.door && ASKS.includes(body.action) ? await be.door(body) : undefined;
    return said || handle(body);
  };
  // As a tap on the owner's row, from another phone of theirs.
  be.turn = async (name, on) => {
    const ask = async (action, args) => {
      const r = await be.fake({ key: be.ownKeys.Mika, action, args });
      assert.deepEqual([action, r.ok, r.message], [action, true, undefined]);
      return r.data.links;
    };
    const { kind, mark } = (await ask("wrappedLinks", {})).find((l) => l.name === name);
    await ask("wrappedLink", { kind, name, mark, on });
  };
  be.on = () => {
    const { person, viewer } = JSON.parse(be.fake.props.WRAPPED_LINKS || '{"person":{},"viewer":{}}');
    return [...Object.keys(person), ...Object.keys(viewer)];
  };
  be.asked = (action, key) => be.sent.filter((r) => r[1] === action && (!key || r[0] === key)).length;
  return be;
}
// A phone that has seen the section and fetches nothing of it by itself.
async function start(page, backend, who = { own: "Mika" }) {
  await phone(page, {
    backend, ...who, nowMs: DEC21, storage: { "mat.wrappedSeen": "1" },
    before: () => Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } }),
  });
  await started(page);
}
async function started(page) {
  await until(() => page.evaluate(() => globalThis.__matTest?.started === true), "the app has started", LONG);
  await page.evaluate(() => globalThis.__matTest.store.idle());
}
const reload = (page) => page.evaluate(() => globalThis.__matTest.store.refresh());
const settings = async (page) => {
  await page.click(await page.evaluate(() => document.getElementById("youBtn").getClientRects().length > 0) ? "#youBtn" : ".view.is-active .set-seal");
  await atRest(page, "#you", { timeout: LONG });
};
const done = async (page) => {
  await page.click("#youDone");
  await atRest(page, "#you", { open: false, timeout: LONG });
};
// What stands between the section's own row and the next row of Settings, as text.
const lines = (page) => page.evaluate(() => {
  const out = [];
  for (let n = document.getElementById("setWrapped").nextElementSibling; n && !n.id; n = n.nextElementSibling) {
    if (!n.classList.contains("set-r")) out.push(n.textContent);
    else {
      const [small, b] = [n.querySelector("small"), n.querySelector("b")];
      out.push([n.querySelector("span").firstChild.textContent, small ? small.textContent : "", b ? b.textContent : "", n.localName === "button" ? n.getAttribute("role") + " " + n.getAttribute("aria-checked") : "no button"].join("|") + (n.disabled ? "|waits" : ""));
    }
  }
  return out;
});
const says = async (page, want, message) => {
  let got;
  await until(async () => JSON.stringify((got = await lines(page))) === JSON.stringify(want), "", LONG).catch(() => assert.deepEqual(got, want, message));
};
const HEAD = ["Who else gets Paper week", "They see it the next time their app loads."];
const row = (name, sub, value, more = "") => [name, sub, value, "switch " + (value === "On")].join("|") + more;
const TESS = "Tess|No link yet|Off|no button";
const rows = (aron, nana) => [...HEAD, row("Aron", "Own link", aron), TESS, row("Nana", "At-home link", nana)];
const tapRow = (page, name) => page.click('#you button[role="switch"]:has-text("' + name + '")');
// A door that holds the owner's requests until it is opened.
function hold() {
  let open;
  const shut = new Promise((go) => (open = go));
  return { door: async () => { await shut; }, open };
}
const onShow = (page, id) => page.evaluate((id) => {
  const n = document.getElementById(id);
  return !!n && !n.hidden && n.getClientRects().length > 0;
}, id);
// No trace of the owner's rows on this phone, and it never asked for them.
async function noRows(page, backend, key) {
  assert.deepEqual(await page.evaluate(() => [document.querySelectorAll("#you [role=switch]").length, document.getElementById("you").textContent.includes("Who else gets")]), [0, false]);
  assert.deepEqual(ASKS.map((a) => backend.asked(a, key)), [0, 0]);
}

module.exports = [
  {
    name: "the owner's Settings: a row for each other link, all Off; a tap says Saving…, then On; asked for only when Settings opens",
    async run({ page }) {
      const be = trip();
      await start(page, be);
      assert.deepEqual(ASKS.map((a) => be.asked(a)), [0, 0], "nothing more at the start");
      await settings(page);
      await says(page, rows("Off", "Off"));
      const h = hold();
      be.door = h.door;
      // By the keyboard: a tap gives a button no focus in Safari.
      await page.focus('#you button[role="switch"]:has-text("Aron")');
      await page.keyboard.press("Enter");
      await says(page, [...HEAD, "Aron|Own link|Saving…|switch false|waits", TESS, row("Nana", "At-home link", "Off", "|waits")]);
      h.open();
      await says(page, rows("On", "Off"));
      assert.deepEqual(be.on(), ["Aron"]);
      assert.equal(await page.evaluate(() => document.activeElement.textContent.startsWith("Aron")), true, "the row keeps the focus");
      assert.deepEqual(ASKS.map((a) => be.asked(a)), [1, 1]);
      if (process.env.MAT_SHOTS) {
        await page.evaluate(() => document.getElementById("setWrapped").nextElementSibling.scrollIntoView({ block: "center" }));
        fs.mkdirSync(process.env.MAT_SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(process.env.MAT_SHOTS, "setting-owner.png") });
      }
      // The next opening draws what is known at once, and asks again.
      await done(page);
      await be.turn("Nana", true);
      const again = hold();
      be.door = again.door;
      await settings(page);
      assert.deepEqual(await lines(page), rows("On", "Off"));
      again.open();
      await says(page, rows("On", "On"));
      await tapRow(page, "Aron");
      await says(page, rows("Off", "On"));
      assert.deepEqual([be.on(), be.asked("wrappedLinks")], [["Nana"], 2]);
    },
  },
  {
    name: "a person let in: at their next load the tab is there and opens; taken off, it is gone at the next; their Settings has none of the rows",
    async run({ page }) {
      const be = trip();
      const aron = be.ownKeys.Aron;
      await start(page, be, { own: "Aron" });
      assert.equal(await onShow(page, "wrappedBtn"), false);
      await be.turn("Aron", true);
      await reload(page);
      await soon(page, () => document.getElementById("wrappedBtn").getClientRects().length > 0, "the Wrapped tab");
      await settings(page);
      await noRows(page, be, aron);
      await done(page);
      await page.click("#wrappedBtn");
      await soon(page, () => globalThis.__matTest.wrappedWay.standing("whole").ready, "it can play");
      await page.click('#vWrapped .ww-b[data-what="whole"]');
      await soon(page, () => !document.getElementById("wrapped").hidden, "it opens");
      await page.keyboard.press("Escape");
      await soon(page, () => document.getElementById("wrapped").hidden, "it closes");
      await be.turn("Aron", false);
      await reload(page);
      await soon(page, () => document.getElementById("ticketsBtn").getClientRects().length > 0, "Tickets is back");
      assert.deepEqual([await onShow(page, "wrappedBtn"), await page.evaluate(() => document.getElementById("vWrapped").childElementCount)], [false, 0]);
      await noRows(page, be, aron);
      // What it held is dropped: on again, the list is fetched anew.
      const asked = be.wrapped.asked("wrapped");
      await be.turn("Aron", true);
      await reload(page);
      await soon(page, () => document.getElementById("wrappedBtn").getClientRects().length > 0, "the tab again");
      await page.click("#wrappedBtn");
      await until(() => be.wrapped.asked("wrapped") === asked + 1, "the list is asked for again", LONG);
    },
  },
  {
    name: "an at-home link let in: its slip, with the cards marked for it only; taken off, the slip is gone; it has none of the rows",
    async run({ page }) {
      const be = trip();
      const nana = be.viewerKeys.Nana;
      await start(page, be, { viewer: "Nana" });
      assert.equal(await onShow(page, "wrappedSlip"), false);
      await be.turn("Nana", true);
      await reload(page);
      await soon(page, () => /cards/.test((document.querySelector("#wrappedSlip small") || {}).textContent), "the slip, with what the list says");
      const { cards } = be.wrapped.live.pack;
      const mine = cards.filter((c) => c.viewer).length;
      assert.ok(mine < cards.length, "one is kept from it");
      assert.ok((await page.evaluate(() => document.querySelector('#wrappedSlip .ww-b[data-what="whole"]').getAttribute("aria-label"))).includes(", " + mine + " cards"));
      await noRows(page, be, nana);
      await be.turn("Nana", false);
      await reload(page);
      await soon(page, () => document.getElementById("wrappedSlip").hidden, "the slip is gone");
      await noRows(page, be, nana);
      const asked = be.wrapped.asked("wrapped");
      await be.turn("Nana", true);
      await reload(page);
      await soon(page, () => /cards/.test((document.querySelector("#wrappedSlip small") || {}).textContent), "the slip again");
      assert.equal(be.wrapped.asked("wrapped"), asked + 1, "what it held was dropped: the list is fetched anew");
    },
  },
  {
    name: "a save that is refused, or gets no answer: the row is as it was and the notice says why; one saved all the same shows as On",
    async run({ page }) {
      const be = trip();
      await start(page, be);
      await settings(page);
      await says(page, rows("Off", "Off"));
      be.door = async (body) => (body.action === "wrappedLink" ? { ok: false, error: "bad_input", message: "A made-up refusal." } : undefined);
      await tapRow(page, "Aron");
      await expectText(page, "#ubarT", "A made-up refusal.", LONG);
      await says(page, rows("Off", "Off"));
      be.door = async () => { throw new Error("network"); };
      await tapRow(page, "Nana");
      await expectText(page, "#ubarT", "Can’t reach the trip sheet. Try again.", LONG);
      await says(page, rows("Off", "Off"), "as before the tap, though the list can't be had again either");
      assert.deepEqual(be.on(), []);
      be.door = async (body) => {
        if (body.action !== "wrappedLink") return undefined;
        await be.fake(body); // it got there; only the answer is lost
        throw new Error("network");
      };
      await tapRow(page, "Nana");
      await says(page, rows("Off", "On"));
      assert.deepEqual(be.on(), ["Nana"]);
    },
  },
  {
    name: "a link replaced since the list was drawn: the tap says so and turns nothing on, and the list is the new one",
    async run({ page }) {
      const be = trip();
      await start(page, be);
      await settings(page);
      await says(page, rows("Off", "Off"));
      be.fake.personKey("Aron"); // another link for him
      const h = hold();
      be.door = async (body) => (body.action === "wrappedLinks" ? h.door() : undefined);
      await tapRow(page, "Aron");
      await says(page, [...HEAD, row("Aron", "Own link", "Off", "|waits"), TESS, row("Nana", "At-home link", "Off", "|waits")], "no tap until the new list is here");
      h.open();
      await expectText(page, "#ubarT", "That link was changed somewhere else just now. Look again.", LONG);
      await says(page, rows("Off", "Off"));
      assert.deepEqual(be.on(), []);
      await tapRow(page, "Aron");
      await says(page, rows("On", "Off"));
    },
  },
  {
    name: "two taps close together: the second row waits for the first, and both end as tapped",
    async run({ page }) {
      const be = trip();
      await start(page, be);
      await settings(page);
      await says(page, rows("Off", "Off"));
      const h = hold();
      be.door = h.door;
      await page.evaluate(() => { for (const b of document.querySelectorAll("#you [role=switch]")) b.click(); });
      await says(page, [...HEAD, "Aron|Own link|Saving…|switch false|waits", TESS, row("Nana", "At-home link", "Off", "|waits")]);
      h.open();
      await says(page, rows("On", "Off"));
      assert.equal(be.asked("wrappedLink"), 1);
      await tapRow(page, "Nana");
      await says(page, rows("On", "On"));
      assert.deepEqual(be.on(), ["Aron", "Nana"]);
    },
  },
  {
    name: "open to everyone: every link says On and takes no tap; switched off, no rows, and the list is not asked for",
    async run({ page }) {
      const be = trip({ to: "all" });
      await start(page, be);
      await settings(page);
      await says(page, [HEAD[0], "Everyone has it now.", "Aron|Own link|On|no button", "Tess|No link yet||no button", "Nana|At-home link|On|no button"]);
      await done(page);
      be.wrapped.to = "off";
      await reload(page);
      await settings(page);
      assert.deepEqual([await lines(page), be.asked("wrappedLinks")], [[], 1]);
    },
  },
];
