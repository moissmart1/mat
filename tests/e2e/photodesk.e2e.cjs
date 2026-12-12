/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Photo Desk (写真部) on the phone: a shot added with no signal waits
// on the phone, outlives a reload and goes once signal is back, and another
// phone then sees it with its seal; a hanging upload never holds up money;
// the shared link has no desk, no photo database and is refused by the
// backend; the switch off hides it; your own shot can be removed, another's
// cannot; the fourth shot on a frame is not offered and a refusal is shown
// and removable; no sideways scroll at 393 and 320 px. The fake backend
// runs the real backend code. The frames and pictures are made up; the
// people are the fixtures'.

const assert = require("node:assert/strict");
const { WITH_PLAN, NOON12, makeBackend, open, until, atRest } = require("./helpers.cjs");

// [n, date, daily, line], as typed into the Frames tab (invented).
const FRAMES = [
  [1, "2037-12-12", "", "A cat on a wall"],
  [2, "2037-12-12", "", "Something blue"],
  [3, "2037-12-12", "", "A long shadow"],
  [4, "2037-12-12", "yes", "The same face, every day"],
  [5, "2037-12-13", "", "A sign you cannot read"],
  [9, "2037-12-11", "", "A door"],
];

const deskBackend = (over = {}) => makeBackend({ ...WITH_PLAN, photoDesk: { frames: FRAMES, ...over } }, { now: NOON12 });

let n = 0;
// A made-up JPEG for the backend directly (as another phone would send it).
const jpg = (bytes = 3000) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(bytes - 4, 9)]).toString("base64");
const shot = (frame) => ({ id: "e2eshot" + String(++n).padStart(6, "0"), frame, w: 1080, h: 810, data: jpg(), thumb: jpg(400) });
const addAs = (be, who, frame) => be.fake({ key: require("./helpers.cjs").ownKey(be, who), action: "addPhoto", args: { photo: shot(frame) } });

// A real JPEG, drawn in the page (so the phone's own decoder reads it).
async function picture(page) {
  const b64 = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 1600;
    c.height = 1200;
    const x = c.getContext("2d");
    x.fillStyle = "#b33";
    x.fillRect(0, 0, 1600, 1200);
    x.fillStyle = "#36c";
    x.fillRect(300, 200, 700, 500);
    const b = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
    const a = new Uint8Array(await b.arrayBuffer());
    let s = "";
    for (const v of a) s += String.fromCharCode(v);
    return btoa(s);
  });
  return { name: "shot.jpg", mimeType: "image/jpeg", buffer: Buffer.from(b64, "base64") };
}

async function ready(page, be, who = "Mika") {
  await open(page, { backend: be, own: who, tab: "days" });
  await page.clock.resume();
  await until(() => page.evaluate(() => !!globalThis.__matTest.photoDesk() && globalThis.__matTest.photoDesk().reachable()), "the desk is there for this phone", 10000);
}
// Opening the desk asks for the frames; they draw once the answer is in.
async function openDesk(page) {
  await page.evaluate(() => globalThis.__matTest.openPhotoDesk(null));
  await atRest(page, "#photoDesk");
  await until(() => page.evaluate(() => globalThis.__matTest.photoDesk().available()), "the frames are in", 10000);
}
async function addTo(page, frame) {
  const chooser = page.waitForEvent("filechooser");
  await page.click(`#photoDesk .pd-row[data-n="${frame}"] .pd-add`);
  await (await chooser).setFiles(await picture(page));
}
const sent = (be, action) => be.requests.filter((r) => r.action === action);
const rowText = (page, frame) => page.evaluate((f) => (document.querySelector(`#photoDesk .pd-row[data-n="${f}"]`) || {}).textContent || "", frame);
const squares = (page, frame) => page.evaluate((f) => document.querySelectorAll(`#photoDesk .pd-row[data-n="${f}"] .pd-sq`).length, frame);
const indexRows = (be) => be.fake.sheets.books[be.fake.photoBooks()[0]].tabs.Index.slice(1);

module.exports = [
  {
    name: "days listed today first; a shot added with no signal waits, outlives a reload, goes when signal is back; another phone sees it with its seal",
    timeout: 60000,
    async run({ page, newPhone }) {
      const be = deskBackend();
      await ready(page, be);
      await openDesk(page);
      const days = await page.evaluate(() => [...document.querySelectorAll("#photoDesk .pd-day")].map((d) => d.dataset.date));
      assert.deepEqual(days, ["2037-12-12", "2037-12-13", "2037-12-11"]);
      assert.match(await page.evaluate(() => document.querySelector("#photoDesk .pd-day .pd-dh").textContent), /Today/);
      assert.match(await rowText(page, 4), /毎日/);
      // No signal.
      be.failWith = "network";
      await page.context().setOffline(true);
      await addTo(page, 1);
      await until(async () => /Waiting for signal\.Safe on this phone\./.test(await rowText(page, 1)), "it says the shot waits on the phone");
      assert.equal(await squares(page, 1), 1);
      assert.equal(await page.evaluate(() => document.querySelector('#photoDesk .pd-row[data-n="1"] .pd-sq').classList.contains("is-wait")), true);
      assert.equal(indexRows(be).length, 0);
      // A reload with no signal still: the shot is still there.
      await page.context().setOffline(false);
      await page.reload();
      await page.clock.resume();
      await until(() => page.evaluate(() => !!globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the app is back", 10000);
      await until(() => page.evaluate(() => !!globalThis.__matTest.photoDesk() && globalThis.__matTest.photoDesk().model().photos.length === 1), "the kept shot is read back", 10000);
      // Signal back: it goes.
      be.failWith = null;
      // The store hears the signal is back (its own check; on a phone the online event or the next look does it).
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      await page.evaluate(() => globalThis.__matTest.store.idle());
      await page.evaluate(() => globalThis.__matTest.photoDesk().refresh());
      await page.evaluate(() => globalThis.__matTest.photoDesk().nudge({ clearWait: true }));
      await until(() => indexRows(be).length === 1, "the shot reaches the backend", 15000);
      await until(() => page.evaluate(() => globalThis.__matTest.photoDesk().model().photos.every((p) => p.state === "in")), "the phone calls it in", 10000);
      assert.equal(indexRows(be)[0][2], "Mika");
      // Another phone sees it, with its seal.
      const other = await newPhone();
      await ready(other, be, "Aron");
      await openDesk(other);
      await until(() => squares(other, 1).then((k) => k === 1), "the other phone shows the shot");
      assert.equal(await other.evaluate(() => !!document.querySelector('#photoDesk .pd-row[data-n="1"] .pd-sq .pd-seal')), true);
      await until(() => other.evaluate(() => !!document.querySelector('#photoDesk .pd-row[data-n="1"] .pd-sq img')), "its thumb draws", 10000);
    },
  },
  {
    name: "a hanging upload never holds up money: an expense lands while addPhoto hangs",
    timeout: 45000,
    async run({ page }) {
      const be = deskBackend();
      let release;
      const held = new Promise((r) => (release = r));
      be.fake.photoGate = () => held;
      await ready(page, be);
      await openDesk(page);
      await addTo(page, 2);
      await until(() => sent(be, "addPhoto").length === 1, "the upload is on its way");
      await page.evaluate(() => globalThis.__matTest.store.addExpense({ day: "pre", title: "Onigiri", amount: 450, currency: "JPY", paidBy: "Mika", split: ["Mika", "Aron", "Tess"], splitMode: "equal", splitVals: [], note: "", kind: "" }));
      await until(() => be.fake.tables.Expenses.some((e) => e.title === "Onigiri"), "the expense lands", 10000);
      await page.evaluate(() => globalThis.__matTest.store.checkRev());
      assert.equal(indexRows(be).length, 0, "the photo is still hanging");
      release();
      await until(() => indexRows(be).length === 1, "the photo lands after", 10000);
    },
  },
  {
    name: "the shared link: no Photos key (You stays in the bar), no photo database, and the backend refuses addPhoto",
    async run({ page }) {
      const be = deskBackend();
      await open(page, { backend: be, tab: "days" });
      await page.clock.resume();
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(await page.evaluate(() => globalThis.__matTest.photoDesk()), null);
      assert.equal(await page.evaluate(() => document.getElementById("photosBtn").hidden), true);
      assert.equal(await page.evaluate(() => document.getElementById("youBtn").getClientRects().length > 0), true, "You is in the bar");
      const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
      assert.ok(!dbs.includes("mat-photos"), JSON.stringify(dbs));
      const r = await page.evaluate(() => globalThis.MAT_FAKE_API({ key: "test-key", actor: "Mika", action: "addPhoto", args: { photo: { id: "sharedtry01", frame: 1, w: 10, h: 10, data: "/9j/AAAA", thumb: "/9j/AAAA" } } }));
      assert.equal(r.ok, false);
      assert.equal(indexRows(be).length, 0);
    },
  },
  {
    name: "a look-only link: no desk, no Photos key, no photo database, the hook does nothing, and the backend refuses addPhoto",
    async run({ page }) {
      const be = deskBackend();
      await open(page, { backend: be, viewer: "Nana", tab: "days" });
      await page.clock.resume();
      await until(() => page.evaluate(() => globalThis.__matTest.store.state.status === "ready" && globalThis.__matTest.store.state.viewer === true), "the look-only trip opens", 10000);
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(await page.evaluate(() => globalThis.__matTest.photoDesk()), null);
      assert.equal(await page.evaluate(() => { const r = document.getElementById("photosBtn"); return r.hidden && !r.getClientRects().length && !document.getElementById("nav").classList.contains("has-photos"); }), true);
      await page.evaluate(() => globalThis.__matTest.openPhotoDesk(null));
      assert.equal(await page.evaluate(() => document.getElementById("photoDesk").classList.contains("is-open")), false);
      const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
      assert.ok(!dbs.includes("mat-photos"), JSON.stringify(dbs));
      assert.equal(sent(be, "photos").length, 0, "never asks for the index");
      const key = require("./helpers.cjs").viewerKey(be, "Nana");
      const r = await page.evaluate((k) => globalThis.MAT_FAKE_API({ key: k, action: "addPhoto", args: { photo: { id: "viewertry01", frame: 1, w: 10, h: 10, data: "/9j/AAAA", thumb: "/9j/AAAA" } } }), key);
      assert.equal(r.ok, false);
      assert.equal(r.message, "This is a look-only link. It can’t change anything.");
      assert.equal(indexRows(be).length, 0);
    },
  },
  {
    name: "on its own the desk sends nothing: a minute after the start, nothing photo has gone to the backend",
    async run({ page }) {
      const be = deskBackend();
      await ready(page, be);
      await page.evaluate(() => globalThis.__matTest.store.idle());
      await page.clock.fastForward(60000);
      await page.evaluate(() => globalThis.__matTest.store.idle());
      const photoCalls = be.requests.filter((r) => /photo/i.test(r.action)).map((r) => r.action);
      assert.deepEqual(photoCalls, []);
    },
  },
  {
    name: "the switch off: load says so, so no Photos key, Settings in the bar and the seal in the corner as ever; the hook opened by hand says the frames aren't in",
    async run({ page }) {
      const be = deskBackend({ off: true });
      await ready(page, be);
      await page.evaluate(() => globalThis.__matTest.store.idle());
      assert.equal(sent(be, "photos").length, 0, "nothing asked before it is opened");
      assert.equal(await page.evaluate(() => globalThis.__matTest.store.state.trip.photoDesk), "off", "load says off");
      assert.equal(await page.evaluate(() => document.getElementById("photosBtn").hidden), true, "no Photos key");
      assert.equal(await page.evaluate(() => document.getElementById("youBtn").getClientRects().length > 0), true, "You is in the bar");
      assert.equal(await page.evaluate(() => { const s = document.getElementById("sealDays"); return !!s && s.getClientRects().length > 0 && s.textContent.endsWith("Settings"); }), true, "the Settings seal does not depend on the desk");
      await page.evaluate(() => globalThis.__matTest.openPhotoDesk(null));
      await atRest(page, "#photoDesk");
      await until(() => sent(be, "photos").length === 1, "opening asks once");
      await until(() => page.evaluate(() => document.querySelector("#pdDays .pd-empty") && document.querySelector("#pdDays .pd-empty").textContent === "The frames aren’t in yet."), "it says the frames aren't in");
      assert.equal(await page.evaluate(() => globalThis.__matTest.photoDesk().reachable()), false);
      assert.equal(await page.evaluate(() => document.getElementById("photosBtn").hidden), true);
      assert.equal(await page.evaluate(() => document.getElementById("youBtn").getClientRects().length > 0), true, "You is still in the bar");
    },
  },
  {
    name: "your own shot can be removed; another's has no Remove and the backend refuses it",
    timeout: 45000,
    async run({ page }) {
      const be = deskBackend();
      assert.equal((await addAs(be, "Aron", 3)).ok, true);
      const mine = await addAs(be, "Mika", 3);
      assert.equal(mine.ok, true);
      await ready(page, be);
      await openDesk(page);
      await until(() => squares(page, 3).then((k) => k === 2), "both shots show");
      // Yours first.
      await page.click('#photoDesk .pd-row[data-n="3"] .pd-sq >> nth=0');
      await until(() => page.evaluate(() => !!document.querySelector("#photoDesk .pd-look")), "the shot opens");
      assert.match(await page.evaluate(() => document.querySelector("#photoDesk .pd-lk-who").textContent), /^You/);
      await page.click("#photoDesk .pd-del");
      await page.click("#photoDesk .pd-yes");
      await until(() => indexRows(be).some((r) => r[0] === mine.data.photo.id && r[10] === "yes"), "the backend marks it removed");
      await until(() => squares(page, 3).then((k) => k === 1), "one shot left");
      // Aron's: no Remove.
      await page.click('#photoDesk .pd-row[data-n="3"] .pd-sq');
      await until(() => page.evaluate(() => !!document.querySelector("#photoDesk .pd-look")), "Aron's shot opens");
      assert.equal(await page.evaluate(() => document.querySelector("#photoDesk .pd-del").hidden), true);
      const aronsId = indexRows(be).find((r) => r[2] === "Aron")[0];
      const r = await be.fake({ key: require("./helpers.cjs").ownKey(be, "Mika"), action: "removePhoto", args: { id: aronsId } });
      assert.equal(r.ok, false);
    },
  },
  {
    name: "a frame with 3 of yours offers no fourth; a refusal is shown and can be removed",
    timeout: 45000,
    async run({ page }) {
      const be = deskBackend();
      for (let i = 0; i < 3; i++) assert.equal((await addAs(be, "Mika", 1)).ok, true);
      assert.equal((await addAs(be, "Mika", 2)).ok, true);
      assert.equal((await addAs(be, "Mika", 2)).ok, true);
      await ready(page, be);
      await openDesk(page);
      await until(() => squares(page, 1).then((k) => k >= 1), "frame 1 draws");
      assert.equal(await page.evaluate(() => !!document.querySelector('#photoDesk .pd-row[data-n="1"] .pd-add')), false, "no fourth offered");
      // Frame 2 has room for one more here, but this person's other phone fills it first.
      assert.equal(await page.evaluate(() => !!document.querySelector('#photoDesk .pd-row[data-n="2"] .pd-add')), true);
      assert.equal((await addAs(be, "Mika", 2)).ok, true);
      await addTo(page, 2);
      await until(async () => /Not added: /.test(await rowText(page, 2)), "the refusal is shown", 10000);
      assert.match(await rowText(page, 2), /Try again/);
      await page.click('#photoDesk .pd-row[data-n="2"] .pd-rm');
      await until(async () => !/Not added: /.test(await rowText(page, 2)), "the refused shot is taken off the phone");
      assert.equal(await page.evaluate(() => globalThis.__matTest.photoDesk().model().photos.filter((p) => p.state !== "in").length), 0);
    },
  },
  ...[393, 320].map((width) => ({
    name: "no sideways scroll at " + width + " px, with a full frame and a long line",
    viewport: { width, height: 760 },
    timeout: 45000,
    async run({ page }) {
      const be = deskBackend();
      be.fake.sheets.books[be.fake.photoBooks()[0]].tabs.Frames.push([6, "2037-12-12", "", "Something that makes a long line of words wrap on a narrow phone, twice over"]);
      for (const who of ["Mika", "Aron", "Tess"]) for (let i = 0; i < 2; i++) assert.equal((await addAs(be, who, 1)).ok, true);
      await ready(page, be);
      await openDesk(page);
      await until(() => squares(page, 1).then((k) => k >= 1), "frame 1 draws");
      const fit = await page.evaluate(() => {
        const sc = document.getElementById("pdScroll");
        const bad = [...document.querySelectorAll("#photoDesk .pd-row, #photoDesk .pd-strip > *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.className);
        return { doc: document.documentElement.scrollWidth <= innerWidth, scroll: sc.scrollWidth <= sc.clientWidth, bad };
      });
      assert.deepEqual(fit, { doc: true, scroll: true, bad: [] });
    },
  })),
];
