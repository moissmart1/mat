// Tickets from the planner's list by themselves (auto-add, js/autoadd.js and
// the list mode of js/views/bulkadd.js): the owner's phone looks at the list
// and the ticket folder (listTickets), shows "N new tickets from the list" in
// You, fetches only what needs something after he opens it (listTicketFile,
// up to two at a time) and adds through the same addTicket path, each picture with
// its tie, after 入鋏. Everything is made up: the list's lines, the files
// (tests/e2e/pictures.cjs), the desk (a stand-in answering in Node), the
// people are the test trip's own. 13:20 on Dec 12.

const assert = require("node:assert/strict");
const { SEED, PLAN, makeBackend, open, ownKey, until, atRest, text, expectText, visible, refusedAMinuteAgo } = require("./helpers.cjs");
const { pngBytes, pdfBytes } = require("./pictures.cjs");

const NOON12 = Date.parse("2037-12-12T13:20:00+09:00");
const SENSO = "planstop1101";
const MEIJI = "planstop1201";
const SKY = "planstop1203";
const TRIP = { ...SEED, ...PLAN };

const HEAD = ["ticket_id", "start_date", "start_time", "type", "title", "provider", "confirmation", "traveler", "seat", "holder", "file_url", "notes", "status"];
const line = (o) => HEAD.map((h) => (o[h] === undefined ? "" : o[h]));
const LINES = [
  line({ ticket_id: "T001", start_date: "2037-12-12", start_time: "14:00", type: "activity", title: "Shibuya Sky deck", confirmation: "QZ48810", traveler: "ALL", holder: "A PERSON", status: "active", notes: "never on the phone" }),
  line({ ticket_id: "T005", start_date: "2037-12-12", start_time: "09:00", type: "activity", title: "Garden entry", traveler: "Mika", seat: "1A", status: "active" }),
  line({ ticket_id: "T008", start_date: "2037-12-11", start_time: "10:00", type: "activity", title: "Temple walk", traveler: "ALL", status: "active" }),
  line({ ticket_id: "T009", start_date: "2037-12-15", start_time: "10:00", type: "train", title: "No file yet", status: "active" }),
  line({ ticket_id: "T010", start_date: "2037-12-12", start_time: "14:00", title: "Old booking", status: "cancelled" }),
  line({ ticket_id: "T019", start_date: "2037-12-16", start_time: "19:30", title: "Lantern boat", status: "active" }),
  line({ ticket_id: "T030", start_date: "2037-11-30", start_time: "08:00", title: "Before Japan", status: "active" }),
];
const b64 = (buf) => buf.toString("base64");
const H = (n) => String(n).padStart(2, "0").repeat(16); // 32 hex characters
const desk = (list) => {
  const files = list.map((f) => ({ h: f.h, name: f.name, mime: f.mime, size: Math.ceil(f.data.length * 0.75), print: f.print, at: "2037-11-18T10:00:00.000Z" }));
  const byH = new Map(list.map((f) => [f.h, f]));
  return (body) => {
    if (body.action === "tickets") return { ok: true, files, skipped: 0, list: true };
    const f = byH.get(body.h);
    if (!f) return { ok: false, why: "not found" };
    if (f.fail) return f.fail === "throw" ? (() => { throw new Error("desk down"); })() : { ok: false, why: f.fail };
    return { ok: true, h: f.h, name: f.name, mime: f.mime, data: f.data };
  };
};
const FOLDER = () => [
  { h: H(1), name: "T001 Sky order.png", mime: "image/png", print: "aaaaaaaaaaa1", data: b64(pngBytes(360, 360, 11)) },
  { h: H(5), name: "T005 Mika.png", mime: "image/png", print: "aaaaaaaaaaa5", data: b64(pngBytes(300, 300, 15)) },
  { h: H(8), name: "T008 Temple.pdf", mime: "application/pdf", print: "aaaaaaaaaaa8", data: b64(pdfBytes(2)) },
  { h: H(10), name: "T010 old.png", mime: "image/png", print: "aaaaaaaaaa10", data: b64(pngBytes(300, 300, 20)) },
  { h: H(19), name: "T019 Lantern boat.png", mime: "image/png", print: "aaaaaaaaaa19", data: b64(pngBytes(300, 300, 19)) },
  { h: H(30), name: "T030 before.png", mime: "image/png", print: "aaaaaaaaaa30", data: b64(pngBytes(300, 300, 30)) },
  { h: H(40), name: "receipt.png", mime: "image/png", print: "aaaaaaaaaa40", data: b64(pngBytes(300, 300, 40)) },
];
const smallPng = b64(pngBytes(60, 60, 9));
const handPic = (id, stop, from) => ({ id, stop, who: "", seat: "", page: 1, mime: "image/png", w: 60, h: 60, data: smallPng, ...(from ? { from } : {}) });

// A trip whose planner has the Tickets list and whose desk answers with `folder`; returns the backend.
function tripWith({ lines = LINES, folder = FOLDER(), trip = TRIP } = {}) {
  const backend = makeBackend({ ...trip, plannerId: "planner-invented-0000000000000000", plannerTabs: { Tickets: [HEAD, ...lines] }, desk: true }, { now: NOON12 });
  backend.fake.desk.answer = desk(folder);
  return backend;
}
const as = (backend, who, action, args) => backend.fake({ key: ownKey(backend, who), action, args });
const calls = (backend, action) => backend.requests.filter((b) => b.action === action);
const deskCalls = (backend, action) => backend.fake.desk.calls.filter((c) => c.action === action);

async function ready(page, backend, who = "Mika") {
  await open(page, { backend, nowMs: NOON12, own: who });
  await until(() => page.evaluate(() => document.querySelectorAll("#rc .rc-row").length > 0 || document.querySelectorAll("#rail .pg").length > 0), "the app draws");
  await page.clock.resume();
}
const sheetUp = (page, id) => page.evaluate((id) => {
  const s = document.getElementById(id);
  return !!s && s.classList.contains("is-open") && Math.abs(s.getBoundingClientRect().bottom - innerHeight) < 1;
}, id);
async function openYou(page) {
  await page.dispatchEvent("#youBtn", "click");
  await until(() => sheetUp(page, "you"), "You opens");
}
const listSorted = (page) => until(() => page.evaluate(() => {
  return !!document.querySelector("#bulk .sl") && !document.querySelector("#bulk .ba-prog") && !!document.getElementById("bulkPunch");
}), "the list's slip is up", 20000);
const added = (page) => until(() => page.evaluate(() => !!document.querySelector("#bulk .ba-done-h")), "added", 30000);

const cases = [];

cases.push({
  name: "the owner's phone: the notice in You, only the files that need something fetched after Check, sure ones bundled, a card left out, 入鋏 adds each with its tie",
  async run({ page }) {
    const backend = tripWith();
    // A stop someone filled by hand: Senso-ji (T008's) has a picture with no tie.
    assert.equal((await as(backend, "Tess", "addTicket", { ticket: handPic("handpic00001", SENSO) })).ok, true);
    const addsBefore = calls(backend, "addTicket").length;
    const logged = [];
    page.on("console", (m) => logged.push(m.text()));
    await ready(page, backend);
    await until(() => calls(backend, "listTickets").length === 1, "the phone looks at the list at start");
    assert.deepEqual(calls(backend, "listTickets")[0].args, { force: false });
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await expectText(page, "#setListNt", "検札3 new tickets from the listCheck ›");
    assert.equal(deskCalls(backend, "ticketFile").length, 0, "no file is fetched before the notice is opened");
    assert.equal(calls(backend, "addTicket").length, addsBefore);

    await page.dispatchEvent("#setListNt", "click");
    await until(() => sheetUp(page, "bulk"), "the sheet opens");
    await listSorted(page);
    // Requested in order: T001, T005, T019; not T008 (its stop was filled by hand), T010 (cancelled), T030 (before the trip), receipt.png (not on the list).
    assert.deepEqual(deskCalls(backend, "ticketFile").map((c) => c.h), [H(1), H(5), H(19)]);
    await expectText(page, "#bulk .sheet-top i", "一括");
    await expectText(page, "#bulk .sl-h", "Will add · 2 ticketson 2 stops");
    await expectText(page, "#bulk .sl-q .sl-qt b", "Lantern boat: Day 7 has no stop for it");
    const asides = await page.evaluate(() => [...document.querySelectorAll("#bulk .sl-notes > span")].map((a) => a.textContent.replace(/\s+/g, " ").trim()));
    assert.ok(asides.includes("1 stop was filled by hand; the list’s tickets for them are left out"), JSON.stringify(asides));
    assert.ok(asides.includes("On the list: 1 line has no file yet, 1 is outside the trip’s days, 1 file in the folder isn’t on the list"), JSON.stringify(asides));
    assert.equal(calls(backend, "addTicket").length, addsBefore, "nothing is added before Add");

    // The odd one left out: remembered on this phone (its tie only), once Add is pressed.
    await page.click("#bulk .sl-q [data-out]");
    assert.equal(await page.evaluate(() => localStorage.getItem("mat.listSkip")), null);
    await expectText(page, "#bulkPunch", "Add 2 ticketsUndo from History");
    await page.click("#bulkPunch");
    await added(page);
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem("mat.listSkip"))), ["T019:aaaaaaaaaa19"]);
    const adds = calls(backend, "addTicket").slice(addsBefore).map((b) => b.args.ticket);
    assert.deepEqual(adds.map((t) => [t.stop, t.who, t.page, t.from]), [
      [MEIJI, "Mika", 1, "T005:aaaaaaaaaaa5"],
      [SKY, "", 1, "T001:aaaaaaaaaaa1"],
    ]);
    assert.deepEqual(backend.fake.tables.Tickets.filter((r) => r.planner_id).map((r) => [r.stop, r.planner_id]), [[MEIJI, "T005:aaaaaaaaaaa5"], [SKY, "T001:aaaaaaaaaaa1"]]);
    // Facts only where empty: Sky's reference and the name on the booking from T001's line; Mika's seat on his own picture.
    assert.equal(adds[0].seat, "1A");
    const sky = backend.fake.tables.Stops.find((s) => s.id === SKY);
    assert.equal(sky.tk_ref, "QZ48810");
    // Nothing new any more: the notice goes.
    await page.dispatchEvent("#bulkTop", "click");
    await openYou(page);
    await until(() => page.evaluate(() => document.getElementById("setListNt").hidden), "the notice is gone");
    for (const l of logged) for (const w of ["T001", "T005", "Sky order", "QZ48810", "A PERSON", H(1)]) assert.equal(l.includes(w), false, "console: " + l);
    // The lines the phone got never held the planner's notes or file links.
    const got = await page.evaluate(async () => JSON.stringify(await globalThis.__matTest.store.listTickets({ force: false })));
    for (const never of ["never on the phone", "drive.google.com"]) assert.equal(got.includes(never), false, never);
  },
});

cases.push({
  name: "two file reads overlap, preserve list order, and stay bounded when the first response is late",
  async run({ page }) {
    const backend = tripWith({ lines: LINES.slice(0, 3), folder: FOLDER().slice(0, 3) });
    const handle = backend.handle;
    const started = [];
    let release;
    const first = new Promise((resolve) => { release = resolve; });
    let secondDone = false;
    backend.handle = async (body) => {
      if (body.action !== "listTicketFile") return handle(body);
      started.push(body.args.handle);
      if (body.args.handle === H(1)) await first;
      const result = await handle(body);
      if (body.args.handle === H(5)) secondDone = true;
      return result;
    };
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await page.dispatchEvent("#setListNt", "click");
    try {
      await until(() => secondDone, "the second read finishes while the first is held");
      assert.deepEqual(started, [H(1), H(5)]);
      assert.equal(calls(backend, "addTicket").length, 0);
    } finally {
      release();
    }
    await listSorted(page);
    assert.deepEqual(started, [H(1), H(5), H(8)]);
    await page.dispatchEvent("#bulkPunch", "click");
    await added(page);
    assert.deepEqual(calls(backend, "addTicket").map((b) => [b.args.ticket.stop, b.args.ticket.page]), [
      [SENSO, 1], [SENSO, 2], [MEIJI, 1], [SKY, 1],
    ]);
  },
});

cases.push({
  name: "a later PDF render failure keeps the first page out of the upload",
  async run({ page }) {
    const file = { ...FOLDER()[0], name: "T001 Sky order.pdf", mime: "application/pdf", data: b64(pdfBytes(2)) };
    const backend = tripWith({ lines: [LINES[0]], folder: [file] });
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await page.dispatchEvent("#setListNt", "click");
    await listSorted(page);
    await page.evaluate(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(...args) {
        if (args[0] === "2d") throw new Error("render unavailable");
        return getContext.apply(this, args);
      };
    });
    await page.click("#bulkPunch");
    await added(page);
    assert.equal(calls(backend, "addTicket").length, 0);
    assert.match(await text(page, "#bulk"), /PDF couldn’t be read/);
  },
});

cases.push({
  name: "a reviewed single-page PDF uploads its prepared picture without encoding it again",
  async run({ page }) {
    const file = { ...FOLDER()[0], name: "T001 Sky order.pdf", mime: "application/pdf", data: b64(pdfBytes(1)) };
    const backend = tripWith({ lines: [LINES[0]], folder: [file] });
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await page.dispatchEvent("#setListNt", "click");
    await listSorted(page);
    await page.evaluate(() => {
      globalThis.testEncodes = 0;
      const encode = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (...args) {
        globalThis.testEncodes += 1;
        return encode.apply(this, args);
      };
    });
    await page.dispatchEvent("#bulkPunch", "click");
    await added(page);
    assert.equal(calls(backend, "addTicket").length, 1);
    assert.equal(await page.evaluate(() => globalThis.testEncodes), 0);
  },
});

cases.push({
  name: "two phones of the owner: the second's 入鋏 of a ticket the first already added is refused as already there, never a second picture",
  async run({ page }) {
    const backend = tripWith({ lines: [LINES[0]], folder: [FOLDER()[0]] });
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await page.dispatchEvent("#setListNt", "click");
    await listSorted(page);
    // Meanwhile the owner's computer adds the same line (another id, the same tie, page and person).
    const other = await as(backend, "Mika", "addTicket", { ticket: { ...handPic("otherphone01", SKY, "T001:aaaaaaaaaaa1"), data: smallPng } });
    assert.equal(other.ok, true);
    await page.click("#bulkPunch");
    await added(page);
    assert.equal(backend.fake.tables.Tickets.filter((r) => r.stop === SKY && r.gone !== "yes").length, 1, "one picture of T001, not two");
    await expectText(page, "#bulk .ba-done-h", "No ticket was added.");
    assert.match(await text(page, "#bulk .ba-next.is-flat"), /That ticket from the list is already on this stop\./);
  },
});

cases.push({
  name: "a changed line and a cancelled one are cards: replace (old ones off first when the stop would pass 8) and take off, both undoable",
  async run({ page }) {
    const lines = [LINES[0], line({ ticket_id: "T010", start_date: "2037-12-12", start_time: "12:30", title: "Lunch voucher", status: "cancelled" })];
    const backend = tripWith({ lines, folder: [FOLDER()[0]] });
    // T001's picture on the trip came from an older file; Sky also holds 7 pictures added by hand.
    assert.equal((await as(backend, "Mika", "addTicket", { ticket: handPic("oldtie000001", SKY, "T001:000000000000") })).ok, true);
    for (let i = 0; i < 7; i++) assert.equal((await as(backend, "Aron", "addTicket", { ticket: { ...handPic("handsky0000" + i, SKY), page: i + 2 } })).ok, true);
    // T010's picture is on Lunch; the line is now cancelled in the list.
    assert.equal((await as(backend, "Mika", "addTicket", { ticket: handPic("oldtie000010", "planstop1202", "T010:bbbbbbbbbbbb") })).ok, true);
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await expectText(page, "#setListNt", "検札2 tickets changed in the listCheck ›");
    await page.dispatchEvent("#setListNt", "click");
    await listSorted(page);
    assert.deepEqual(deskCalls(backend, "ticketFile").map((c) => c.h), [H(1)]);
    await expectText(page, '#bulk [data-card="chg:T001"] .sl-qt b', "Shibuya Sky deck: the list has a newer file");
    await expectText(page, '#bulk [data-lchoice="chg:T001|first"]', "Take the old pictures off, then add the new filethe stop holds 8 pictures; the old ones can be put back from History");
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#bulk [data-card="chg:T001"] [data-lchoice]')].map((b) => b.dataset.lchoice)), ["chg:T001|first", "chg:T001|keep"]);
    await page.click('#bulk [data-lchoice="chg:T001|first"]');
    await expectText(page, '#bulk [data-card="off:T010"] .sl-qt b', "Lunch voucher: cancelled in the list");
    await page.click('#bulk [data-lchoice="off:T010|off"]');
    await expectText(page, "#bulkPunch", "Add 1 ticket, take 1 picture offUndo from History");
    const before = backend.requests.length;
    await page.click("#bulkPunch");
    await added(page);
    const seq = backend.requests.slice(before).filter((b) => b.action === "addTicket" || b.action === "removeTicket").map((b) => b.action + ":" + (b.args.id || b.args.ticket.from));
    assert.deepEqual(seq, ["removeTicket:oldtie000001", "removeTicket:oldtie000010", "addTicket:T001:aaaaaaaaaaa1"], "the old ones off first, then the new");
    const rows = backend.fake.tables.Tickets;
    assert.equal(rows.find((r) => r.id === "oldtie000001").gone, "yes");
    assert.equal(rows.find((r) => r.id === "oldtie000010").gone, "yes");
    assert.equal(rows.filter((r) => r.planner_id === "T001:aaaaaaaaaaa1" && r.gone !== "yes").length, 1);
    await expectText(page, "#bulk .ba-done-s", "2 old pictures taken off. History puts them back.");
    // Undoable from History: each removal is a History line.
    const hist = (await as(backend, "Mika", "history", {})).data.entries.filter((e) => e.kind === "ticket" && e.action === "remove");
    assert.equal(hist.length, 2);
  },
});

cases.push({
  name: "a slow or failing desk: a file that gets no reply (the phone's 30 seconds) or can't be reached is said and the rest go on",
  async run({ page }) {
    const folder = FOLDER().slice(0, 2);
    folder[0].fail = "failed";
    const backend = tripWith({ lines: LINES.slice(0, 2), folder });
    const real = backend.handle;
    // T005's file: no reply in time (the phone's request gives up: no signal).
    backend.handle = async (body) => {
      if (body.action === "listTicketFile" && body.args && body.args.handle === H(5)) throw new Error("timed out");
      return real(body);
    };
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await page.dispatchEvent("#setListNt", "click");
    await until(() => page.evaluate(() => !document.querySelector("#bulk .ba-prog")), "fetching ends", 20000);
    const asides = await page.evaluate(() => [...document.querySelectorAll("#bulk .sl-notes > span")].map((a) => a.textContent.replace(/\s+/g, " ").trim()));
    assert.ok(asides.some((a) => a === "2 files couldn’t be fetched: T001 Sky order.png (The list’s ticket files can’t be reached right now. Try again later.), T005 Mika.png (the trip sheet didn’t answer: Check the list again later)"), JSON.stringify(asides));
    assert.equal(await page.evaluate(() => document.getElementById("bulkPunch").disabled), true);
    // The look itself failing (the desk unreachable): the notice says so instead of failing quietly.
    backend.fake.desk.answer = () => null;
    backend.now += 60 * 1000; // past the backend's 30 seconds between two forced looks
    await page.dispatchEvent("#bulkTop", "click");
    await openYou(page);
    await page.dispatchEvent("#setBulk", "click");
    await until(() => sheetUp(page, "bulk"), "Add tickets opens");
    await listSorted(page);
    await page.click("#bulkByHand");
    await page.click("#bulkCheckList");
    await until(() => calls(backend, "listTickets").some((b) => b.args.force === true), "a forced look");
    await expectText(page, "#bulk .ba-vh[role=status]", "The list’s ticket files can’t be reached right now. Try again later.");
    await page.dispatchEvent("#bulkTop", "click");
    await openYou(page);
    await expectText(page, "#setListNt", "検札The list’s ticket files can’t be reached right now. Try again later.Check ›");
  },
});

for (const how of ["Forget this phone", "a refused key"]) {
  cases.push({
    name: "auto-add: " + how + " clears what the notice and the list's review hold",
    async run({ page }) {
      const backend = tripWith();
      await ready(page, backend);
      await openYou(page);
      await until(() => visible(page, "#setListNt"), "the notice shows");
      await page.dispatchEvent("#setListNt", "click");
      await listSorted(page);
      await page.click("#bulk .sl-q [data-out]");
      await page.click("#bulkPunch");
      await added(page);
      assert.ok(await page.evaluate(() => localStorage.getItem("mat.listSkip")));
      assert.ok(await page.evaluate(() => localStorage.getItem("mat.bulkBatch")));
      await page.keyboard.press("Escape");
      await atRest(page, "#bulk", { open: false, message: "closed" });
      if (how === "a refused key") {
        backend.failWith = "bad_key";
        await refusedAMinuteAgo(page);
        await page.evaluate(() => globalThis.__matTest.store.checkRev());
      } else {
        await openYou(page);
        await page.dispatchEvent("#setForget", "click");
        await page.dispatchEvent("#setForget", "click");
      }
      await until(() => visible(page, "#gate"), "the no-key screen shows", 10000);
      const t = await page.evaluate(() => document.getElementById("bulk").textContent + document.getElementById("you").textContent);
      for (const w of ["T001", "T005", "T019", "Sky order", "Lantern", "new tickets from the list"]) assert.equal(t.includes(w), false, w + " is still there");
      assert.equal(await page.evaluate(() => document.getElementById("setListNt").hidden), true);
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.listSkip")), null);
      assert.equal(await page.evaluate(() => localStorage.getItem("mat.bulkBatch")), null);
      // Nothing more is asked of the list once the trip is off the phone.
      const n = calls(backend, "listTickets").length;
      await page.clock.fastForward(11 * 60 * 1000);
      assert.equal(calls(backend, "listTickets").length, n);
    },
  });
}

cases.push({
  name: "not the owner: no notice, no look at the list, no Check line; the owner's looks are 10 minutes apart, and forced only by Check the list now",
  async run({ page, newPhone }) {
    const backend = tripWith();
    await ready(page, backend, "Aron");
    await page.dispatchEvent("#youBtn", "click");
    await until(() => sheetUp(page, "you"), "You opens");
    await page.dispatchEvent("#setBulk", "click");
    await until(() => sheetUp(page, "bulk"), "Add tickets opens");
    assert.equal(await page.evaluate(() => !!document.getElementById("bulkCheckList")), false);
    assert.equal(await page.evaluate(() => document.getElementById("setListNt").hidden), true);
    assert.equal(calls(backend, "listTickets").length, 0);
    // A request made anyway is refused by the backend.
    assert.equal((await as(backend, "Aron", "listTickets", {})).message, "Only Mika can bring in tickets from the list.");

    const mika = await newPhone();
    const mikaKey = ownKey(backend, "Mika");
    const looks = () => backend.requests.filter((b) => b.action === "listTickets" && b.key === mikaKey);
    await ready(mika, backend, "Mika");
    await until(() => looks().length === 1, "Mika's phone looks at start");
    await mika.clock.fastForward(5 * 60 * 1000);
    assert.equal(looks().length, 1, "not again within 10 minutes");
    await mika.clock.fastForward(6 * 60 * 1000);
    await until(() => looks().length === 2, "again after 10 minutes");
    assert.equal(looks()[1].args.force, false);
    await mika.dispatchEvent("#youBtn", "click");
    await until(() => sheetUp(mika, "you"), "You opens");
    await mika.dispatchEvent("#setBulk", "click");
    await until(() => sheetUp(mika, "bulk"), "Add tickets opens");
    await listSorted(mika);
    await mika.click("#bulkByHand");
    await mika.click("#bulkCheckList");
    await until(() => looks().length === 3, "Check the list now looks at once");
    assert.equal(looks()[2].args.force, true);
    await listSorted(mika);
  },
});

cases.push({
  name: "issue 124: a line dated on the eve (前夜) is offered and goes on the eve's stop; never Day 0",
  async run({ page }) {
    // The evening before Day 1 (Days.kind "eve") with a stop on it; invented.
    const BUS = "planstop0901";
    const trip = { ...TRIP, daysBefore: [{ date: "2037-12-09", kind: "eve" }], stops: [...TRIP.stops, { id: BUS, date: "2037-12-09", time: "21:00", title: "Night bus to the coast" }] };
    const lines = [
      line({ ticket_id: "T040", start_date: "2037-12-09", start_time: "21:00", type: "bus", title: "Night bus", traveler: "ALL", status: "active" }),
      line({ ticket_id: "T041", start_date: "2037-12-08", start_time: "21:00", type: "bus", title: "Before the eve", traveler: "ALL", status: "active" }),
    ];
    const folder = [
      { h: H(41), name: "T040 bus.pdf", mime: "application/pdf", print: "aaaaaaaaaa41", data: b64(pdfBytes(1)) },
      { h: H(42), name: "T041 early.png", mime: "image/png", print: "aaaaaaaaaa42", data: b64(pngBytes(300, 300, 42)) },
    ];
    const backend = tripWith({ lines, folder, trip });
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await expectText(page, "#setListNt", "検札1 new ticket from the listCheck ›");
    await page.dispatchEvent("#setListNt", "click");
    await until(() => sheetUp(page, "bulk"), "the sheet opens");
    await listSorted(page);
    // Only the eve's line is fetched; the one before the eve stays outside.
    assert.deepEqual(deskCalls(backend, "ticketFile").map((c) => c.h), [H(41)]);
    const asides = await page.evaluate(() => [...document.querySelectorAll("#bulk .sl-notes > span")].map((a) => a.textContent.replace(/\s+/g, " ").trim()));
    assert.ok(asides.some((a) => a.includes("1 is outside the trip’s days")), JSON.stringify(asides));
    const words = await page.evaluate(() => document.getElementById("bulk").textContent);
    assert.doesNotMatch(words, /Day 0|D0\b|Day -1/);
    await page.click("#bulkPunch");
    await added(page);
    assert.deepEqual(calls(backend, "addTicket").map((b) => [b.args.ticket.stop, b.args.ticket.page, b.args.ticket.from]), [[BUS, 1, "T040:aaaaaaaaaa41"]]);
  },
});

cases.push({
  name: "issue 125: one person's file naming an outbound and a return line, each a connection, goes on all four legs' stops, with its tie, and each person's own file is theirs",
  async run({ page }) {
    const LEG1 = "planstop1301";
    const LEG2 = "planstop1302";
    const BACK1 = "planstop1401";
    const BACK2 = "planstop1402";
    const trip = { ...TRIP, stops: [...TRIP.stops, { id: LEG1, date: "2037-12-13", time: "07:00", title: "QX101 Alpha to Bravo" }, { id: LEG2, date: "2037-12-13", time: "07:50", title: "QX202 Bravo to Charlie" }, { id: BACK1, date: "2037-12-14", time: "05:00", title: "QX303 Charlie to Bravo" }, { id: BACK2, date: "2037-12-14", time: "", title: "QX404 Bravo to Alpha" }] };
    const lines = [
      line({ ticket_id: "T050", start_date: "2037-12-13", start_time: "07:00", type: "flight", title: "QX101 + QX202 Alpha to Bravo to Charlie", traveler: "Mika", seat: "4A / 9C", status: "active" }),
      line({ ticket_id: "T051", start_date: "2037-12-14", start_time: "05:00", type: "flight", title: "QX303 + QX404 Charlie to Bravo to Alpha", traveler: "Mika", seat: "5A / 6C", status: "active" }),
    ];
    const folder = [{ h: H(50), name: "T050 T051 Mika.png", mime: "image/png", print: "aaaaaaaaaa50", data: b64(pngBytes(300, 300, 50)) }];
    const backend = tripWith({ lines, folder, trip });
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await page.dispatchEvent("#setListNt", "click");
    await until(() => sheetUp(page, "bulk"), "the sheet opens");
    await listSorted(page);
    assert.deepEqual(deskCalls(backend, "ticketFile").map((c) => c.h), [H(50)], "the file is fetched once for both legs");
    await expectText(page, "#bulk .sl-h", "Will add · 4 ticketson 4 stops");
    await page.click("#bulkPunch");
    await added(page);
    const adds = calls(backend, "addTicket").map((b) => b.args.ticket);
    assert.deepEqual(adds.map((t) => [t.stop, t.who, t.page, t.seat, t.from]), [
      [LEG1, "Mika", 1, "4A", "T050:aaaaaaaaaa50"],
      [LEG2, "Mika", 1, "9C", "T050:aaaaaaaaaa50"],
      [BACK1, "Mika", 1, "5A", "T050:aaaaaaaaaa50"],
      [BACK2, "Mika", 1, "6C", "T050:aaaaaaaaaa50"],
    ]);
    assert.equal(backend.fake.tables.Tickets.filter((r) => r.planner_id === "T050:aaaaaaaaaa50").length, 4, "the backend takes the same tie on every leg");
  },
});

cases.push({
  name: "issue 125: a connection's file changes in the list: the new file goes back on every leg it was on, for the same person with each leg's seat, and the old ones come off",
  async run({ page }) {
    const LEG1 = "planstop1301";
    const LEG2 = "planstop1302";
    const trip = { ...TRIP, stops: [...TRIP.stops, { id: LEG1, date: "2037-12-13", time: "07:00", title: "QX101 Alpha to Bravo" }, { id: LEG2, date: "2037-12-13", time: "07:50", title: "QX202 Bravo to Charlie" }] };
    const lines = [line({ ticket_id: "T050", start_date: "2037-12-13", start_time: "07:00", type: "flight", title: "QX101 + QX202 Alpha to Bravo to Charlie", traveler: "Mika", seat: "4A / 9C", status: "active" })];
    const folder = [{ h: H(50), name: "T050 Mika.png", mime: "image/png", print: "aaaaaaaaaa50", data: b64(pngBytes(300, 300, 50)) }];
    const backend = tripWith({ lines, folder, trip });
    // The older file's pictures are on both legs, tied, for Mika.
    for (const [id, stop, seat] of [["oldleg0000001", LEG1, "4A"], ["oldleg0000002", LEG2, "9C"]]) {
      assert.equal((await as(backend, "Mika", "addTicket", { ticket: { ...handPic(id, stop, "T050:000000000000"), who: "Mika", seat } })).ok, true);
    }
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await expectText(page, "#setListNt", "検札1 ticket changed in the listCheck ›");
    await page.dispatchEvent("#setListNt", "click");
    await listSorted(page);
    await page.click('#bulk [data-lchoice="chg:T050|replace"]');
    const before = backend.requests.length;
    await page.click("#bulkPunch");
    await added(page);
    const seq = backend.requests.slice(before).filter((b) => b.action === "addTicket" || b.action === "removeTicket");
    const adds = seq.filter((b) => b.action === "addTicket").map((b) => [b.args.ticket.stop, b.args.ticket.who, b.args.ticket.seat, b.args.ticket.from]);
    assert.deepEqual(adds, [[LEG1, "Mika", "4A", "T050:aaaaaaaaaa50"], [LEG2, "Mika", "9C", "T050:aaaaaaaaaa50"]]);
    const rows = backend.fake.tables.Tickets;
    assert.deepEqual(rows.filter((r) => r.gone !== "yes").map((r) => [r.stop, r.planner_id]).sort(), [[LEG1, "T050:aaaaaaaaaa50"], [LEG2, "T050:aaaaaaaaaa50"]], "both legs hold the new one, no duplicates");
    assert.equal(rows.filter((r) => r.gone === "yes").length, 2);
  },
});

const KEY_LEGS = () => {
  const ids = ["planstop1301", "planstop1302", "planstop1401", "planstop1402"];
  return { ids, trip: { ...TRIP, stops: [...TRIP.stops, { id: ids[0], date: "2037-12-13", time: "07:00", title: "QX101 Alpha to Bravo" }, { id: ids[1], date: "2037-12-13", time: "07:50", title: "QX202 Bravo to Charlie" }, { id: ids[2], date: "2037-12-14", time: "05:00", title: "QX303 Charlie to Bravo" }, { id: ids[3], date: "2037-12-14", time: "", title: "QX404 Bravo to Alpha" }] } };
};
const keyLines = (who, a, b) => [
  line({ ticket_id: a, start_date: "2037-12-13", start_time: "07:00", type: "flight", title: "QX101 + QX202 Alpha to Bravo to Charlie", traveler: who, seat: "4A / 9C", status: "active" }),
  line({ ticket_id: b, start_date: "2037-12-14", start_time: "05:00", type: "flight", title: "QX303 + QX404 Charlie to Bravo to Alpha", traveler: who, seat: "5A / 6C", status: "active" }),
];

cases.push({
  name: "key page: two people, a 2-page outbound file and a 7-page return file each: only page 1 of each goes on every leg, 8 pictures in all, said on the review",
  async run({ page }) {
    const { ids, trip } = KEY_LEGS();
    const lines = [...keyLines("Mika", "T050", "T051"), ...keyLines("Tess", "T052", "T053")];
    const folder = [
      { h: H(50), name: "T050 Mika out.pdf", mime: "application/pdf", print: "aaaaaaaaaa50", data: b64(pdfBytes(2)) },
      { h: H(51), name: "T051 Mika back.pdf", mime: "application/pdf", print: "aaaaaaaaaa51", data: b64(pdfBytes(7)) },
      { h: H(52), name: "T052 Tess out.pdf", mime: "application/pdf", print: "aaaaaaaaaa52", data: b64(pdfBytes(2)) },
      { h: H(53), name: "T053 Tess back.pdf", mime: "application/pdf", print: "aaaaaaaaaa53", data: b64(pdfBytes(7)) },
    ];
    const backend = tripWith({ lines, folder, trip });
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await page.dispatchEvent("#setListNt", "click");
    await until(() => sheetUp(page, "bulk"), "the sheet opens");
    await listSorted(page);
    await expectText(page, "#bulk .sl-h", "Will add · 8 ticketson 4 stops");
    const tiles = await page.evaluate(() => document.getElementById("bulk").textContent);
    assert.match(tiles, /first page of each file/);
    await page.click("#bulkPunch");
    await added(page);
    const adds = calls(backend, "addTicket").map((b) => b.args.ticket);
    assert.equal(adds.length, 8);
    assert.ok(adds.every((t) => t.page === 1), JSON.stringify(adds.map((t) => t.page)));
    assert.deepEqual([...new Set(adds.map((t) => t.stop))].sort(), [...ids].sort());
    assert.deepEqual(["Mika", "Tess"].map((w) => adds.filter((t) => t.who === w).length), [4, 4]);
    assert.equal(backend.fake.tables.Tickets.length, 8);
  },
});

cases.push({
  name: "key page: a connection's file already on the trip whole (8 pages, first leg, for all) is offered to be replaced by its first page on each leg, one 入鋏",
  async run({ page }) {
    const { ids, trip } = KEY_LEGS();
    const lines = [keyLines("ALL", "T050", "T051")[0]];
    const folder = [{ h: H(50), name: "T050 all.pdf", mime: "application/pdf", print: "aaaaaaaaaa50", data: b64(pdfBytes(8)) }];
    const backend = tripWith({ lines, folder, trip });
    for (let i = 1; i <= 8; i++) {
      assert.equal((await as(backend, "Mika", "addTicket", { ticket: { ...handPic("whole00000000" + i, ids[0], "T050:aaaaaaaaaa50"), page: i } })).ok, true);
    }
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await expectText(page, "#setListNt", "検札1 ticket changed in the listCheck ›");
    await page.dispatchEvent("#setListNt", "click");
    await listSorted(page);
    const said = await page.evaluate(() => document.getElementById("bulk").textContent);
    assert.match(said, /the whole file is on the trip.*Keep only the first page of each file, on each leg/);
    await page.click('#bulk [data-lchoice="chg:T050|first"]');
    await page.click("#bulkPunch");
    await added(page);
    const rows = backend.fake.tables.Tickets;
    assert.deepEqual(rows.filter((r) => r.gone !== "yes").map((r) => [r.stop, Number(r.page)]).sort(), [[ids[0], 1], [ids[1], 1]].sort());
    assert.equal(rows.filter((r) => r.gone === "yes").length, 8);
  },
});

const threeLines = () => [...keyLines("Mika", "T050", "T051"), ...keyLines("Tess", "T052", "T053"), ...keyLines("Aron", "T054", "T055")];
const threeFolder = (failMika) => [
  { h: H(50), name: "T050 T051 Mika eTicket.pdf", mime: "application/pdf", print: "aaaaaaaaaa50", data: b64(pdfBytes(5)), ...(failMika ? { fail: "gone" } : {}) },
  { h: H(52), name: "T052 T053 Tess booking.pdf", mime: "application/pdf", print: "aaaaaaaaaa52", data: b64(pdfBytes(7)) },
  { h: H(54), name: "T054 T055 Aron.pdf", mime: "application/pdf", print: "aaaaaaaaaa54", data: b64(pdfBytes(2)) },
];
async function oldWhole(backend, stop) {
  // Real shape: Mika's 5 pages and Tess's 3 on the first leg, all tied and for all of us (8 in all).
  for (let i = 1; i <= 8; i++) {
    const t = i <= 5 ? ["T050", "aaaaaaaaaa50", i] : ["T052", "aaaaaaaaaa52", i - 5];
    assert.equal((await as(backend, "Mika", "addTicket", { ticket: { ...handPic("whole0000000" + i, stop, t[0] + ":" + t[1]), page: t[2] } })).ok, true);
  }
}

cases.push({
  name: "key page, real shape: three people, the old 8 pages for all on the first leg, outbound-and-return files: one press puts each person's page 1 on all four legs, no full card, the old 8 off",
  async run({ page }) {
    const { ids, trip } = KEY_LEGS();
    const backend = tripWith({ lines: threeLines(), folder: threeFolder(false), trip });
    await oldWhole(backend, ids[0]);
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await page.dispatchEvent("#setListNt", "click");
    await listSorted(page);
    const said = await page.evaluate(() => document.getElementById("bulk").textContent);
    assert.doesNotMatch(said, /is full/, said);
    // The count line: 8 on the trip now, 8 - 8 old + 12 new = 12 after; the same once the reset is answered.
    assert.match(said, /Pictures: 8 now, 12 after/, said);
    await page.click('#bulk [data-lchoice="chg:T050|first"]');
    await page.click('#bulk [data-lchoice="chg:T052|first"]');
    assert.match(await page.evaluate(() => document.getElementById("bulk").textContent), /Pictures: 8 now, 12 after/);
    await page.click("#bulkPunch");
    await added(page);
    const rows = backend.fake.tables.Tickets;
    const live = rows.filter((r) => r.gone !== "yes");
    assert.equal(live.length, 12, JSON.stringify(live.map((r) => [r.stop, r.who, r.page])));
    assert.ok(live.every((r) => Number(r.page) === 1));
    for (const w of ["Mika", "Tess", "Aron"]) assert.deepEqual(live.filter((r) => r.who === w).map((r) => r.stop).sort(), [...ids].sort(), w);
    assert.equal(rows.filter((r) => r.gone === "yes").length, 8);
  },
});

cases.push({
  name: "key page: a whole file whose desk fetch fails is no card at all: nothing is taken off with nothing put back",
  async run({ page }) {
    const { ids, trip } = KEY_LEGS();
    const backend = tripWith({ lines: threeLines().slice(0, 2), folder: threeFolder(true).slice(0, 1), trip });
    for (let i = 1; i <= 5; i++) assert.equal((await as(backend, "Mika", "addTicket", { ticket: { ...handPic("whole0000000" + i, ids[0], "T050:aaaaaaaaaa50"), page: i } })).ok, true);
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    await page.dispatchEvent("#setListNt", "click");
    await until(() => sheetUp(page, "bulk"), "the sheet opens");
    await until(() => deskCalls(backend, "ticketFile").length >= 1, "the file is asked for");
    await until(() => page.evaluate(() => !document.querySelector("#bulk .ba-prog")), "the fetch is over", 20000);
    const said = await page.evaluate(() => document.getElementById("bulk").textContent);
    assert.doesNotMatch(said, /take its|gone from the list|whole file|Keep only the first page/i, said);
    assert.equal(calls(backend, "removeTicket").length, 0);
  },
});

cases.push({
  name: "320 px: the notice and the list's review fit with no sideways scroll",
  viewport: { width: 320, height: 568 },
  async run({ page }) {
    const backend = tripWith();
    await ready(page, backend);
    await openYou(page);
    await until(() => visible(page, "#setListNt"), "the notice shows");
    const fits = () => page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth && [...document.querySelectorAll("#you *, #bulk *")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > innerWidth + 0.5).length === 0);
    assert.equal(await fits(), true);
    await page.dispatchEvent("#setListNt", "click");
    await listSorted(page);
    assert.equal(await fits(), true);
  },
});

module.exports = cases;
