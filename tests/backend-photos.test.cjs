/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Photo Desk on the backend (backend/Photos.js, the pure half in
// backend/Pure.js): who may ask, the switch, addPhoto / photos / photoThumbs /
// photo / removePhoto over the in-memory photo books, the limits, the
// minute's budget, a Sheets error answered busy, and migrate's set-up and
// self-test. Through the fake backend (the real Actions.js, Pure.js and
// Photos.js). Every frame and picture is made up: a JPEG signature and
// filler bytes; the frames are invented words.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const P = require("../backend/Pure.js");
const { createFakeBackend } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");

const JPG_SIG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const jpg = (bytes = 3000) => Buffer.concat([JPG_SIG, Buffer.alloc(Math.max(0, bytes - 4), 9)]).toString("base64");
const FRAMES = [
  [1, "2037-12-12", "", "A cat on a wall"],
  [2, "2037-12-12", "", "Something blue"],
  [3, "2037-12-12", "", "A long shadow"],
  [4, "2037-12-12", "yes", "The same face, every day"],
  [5, "2037-12-13", "", "A sign you cannot read"],
];

let n = 0;
const pid = () => "pho" + String(++n).padStart(9, "0");
const shot = (over = {}) => ({ id: pid(), frame: 1, w: 1080, h: 1350, data: jpg(), thumb: jpg(400), ...over });

function desk({ frames = FRAMES, on = true, seed = {} } = {}) {
  const fake = createFakeBackend({ ...PLAN, ...seed, ...(on ? { photoDesk: { frames } } : {}) }, { clock: () => "2037-12-12T04:00:00.000Z" });
  const keys = { Mika: fake.personKey("Mika"), Aron: fake.personKey("Aron"), Tess: fake.personKey("Tess") };
  const as = (who, action, args = {}) => fake({ key: keys[who], action, args });
  return { fake, keys, as };
}
const add = (d, who, over) => d.as(who, "addPhoto", { photo: shot(over) });
const indexRows = (d) => d.fake.sheets.books[d.fake.photoBooks()[0]].tabs.Index.slice(1);

test("PHOTO_LIMITS: 1080 by 1350, 360,000 characters in 45,000-character chunks, a 320 px thumb of 30,000, 3 a frame", () => {
  const L = P.PHOTO_LIMITS;
  assert.deepEqual([L.maxW, L.maxH, L.maxChars, L.chunk, L.chunks, L.thumbSide, L.thumbChars, L.perFrame, L.perTrip, L.rowsMax, L.perPerson, L.bookRows, L.books, L.thumbsPerCall, L.fullPerCall, L.apiPerMinute],
    [1080, 1350, 360000, 45000, 8, 320, 30000, 3, 330, 360, 150, 40, 9, 8, 3, 30]);
  assert.equal(L.chunk * L.chunks, L.maxChars);
  assert.ok(L.bookRows * L.books >= L.rowsMax);
});

test("validatePhoto refuses each wrong thing", () => {
  const ok = shot();
  assert.equal(P.validatePhoto(ok).ok, true);
  const bad = (over) => P.validatePhoto({ ...ok, ...over }).message;
  for (const over of [{ frame: 0 }, { frame: 100 }, { frame: 1.5 }, { frame: "1" }, { w: 0 }, { w: 1081 }, { h: 1351 }, { h: 2.5 },
    { data: "" }, { data: 7 }, { data: "abc" }, { data: "!!!!" }, { data: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64") },
    { thumb: "" }, { thumb: Buffer.from("GIF89a").toString("base64") }]) {
    assert.equal(bad(over), P.DESK_PHOTO_BAD_, JSON.stringify(over));
  }
  assert.equal(bad({ data: "A".repeat(360004) }), P.DESK_PHOTO_BIG_);
  assert.equal(bad({ thumb: "A".repeat(30004) }), P.DESK_PHOTO_BIG_);
  assert.equal(P.validatePhoto(null).ok, false);
});

test("the pure pieces: the data book by index rows, data rows, reading them back, an append's row, frames and rows", () => {
  assert.equal(P.photoBookFor(0), 1);
  assert.equal(P.photoBookFor(39), 1);
  assert.equal(P.photoBookFor(40), 2);
  assert.equal(P.photoBookFor(359), 9);
  assert.equal(P.photoBookFor(400), 9);
  const data = "A".repeat(100000);
  const row = P.photoDataRow("pho000000001", data);
  assert.equal(row.length, 9);
  assert.deepEqual(row.slice(1).map((c) => c.length), [45000, 45000, 10000, 0, 0, 0, 0, 0]);
  assert.equal(P.photoFromData(row, "pho000000001", 3, 100000), data);
  assert.equal(P.photoFromData(row, "pho000000002", 3, 100000), null);
  assert.equal(P.photoFromData(row, "pho000000001", 3, 99999), null);
  assert.equal(P.photoFromData(null, "pho000000001", 3, 100000), null);
  assert.equal(P.photoAppendedRow({ updates: { updatedRange: "Data!A7:I7", updatedRows: 1 } }), 7);
  assert.equal(P.photoAppendedRow({ updates: { updatedRange: "'Data'!A7:I7", updatedRows: 1 } }), 7);
  assert.equal(P.photoAppendedRow({ updates: { updatedRange: "Data!B7:I7", updatedRows: 1 } }), null);
  assert.equal(P.photoAppendedRow({ updates: { updatedRange: "Data!A7:I8", updatedRows: 2 } }), null);
  assert.equal(P.photoAppendedRow({}), null);
  const frames = P.photoFramesFrom([[2, "2037-12-12", "", " Two "], ["1", 49654, "Yes", "One"], [2, "2037-12-12", "", "Again"], [0, "2037-12-12", "", "No"], [3, "", "", "No date"], [4, "2037-12-13", "", ""]]);
  assert.deepEqual(frames, [{ n: 1, date: "2035-12-11", daily: true, line: "One", from: "", to: "", stop: "", cue: "", tip: "" }, { n: 2, date: "2037-12-12", daily: false, line: "Two", from: "", to: "", stop: "", cue: "", tip: "" }]);
  const rows = P.photoRowsFrom([["a1234567", 1, "Mika", "t", 10, 20, 8, 1, 1, 2, ""], ["a1234567", 2], ["b1234567", 1, "Aron", "t", 10, 20, 8, 1, 1, 3, "YES"]]);
  assert.equal(rows.total, 3);
  assert.deepEqual(rows.rows.map((r) => [r.id, r.frame, r.gone, r.ir]), [["a1234567", 1, false, 2], ["b1234567", 1, true, 4]]);
  assert.deepEqual(P.photosLive(rows.rows), [{ id: "a1234567", frame: 1, by: "Mika", at: "t", w: 10, h: 20 }]);
  assert.deepEqual(P.photoBooksFrom(""), []);
  assert.equal(P.photoBooksFrom("not json"), null);
  assert.equal(P.photoBooksFrom(JSON.stringify(["short"])), null);
});

test("load says whether the bar shows the desk: trip.photoDesk on a person's own key only, from the switch alone", async () => {
  const on = desk();
  const before = on.fake.sheets.calls.length;
  const mine = await on.as("Mika", "load");
  assert.equal(mine.ok, true);
  assert.equal(mine.data.trip.photoDesk, "on");
  assert.equal(on.fake.sheets.calls.length, before, "no photo book is read for it");
  on.fake.props.PHOTO_DESK = "off";
  assert.equal((await on.as("Aron", "load")).data.trip.photoDesk, "off", "switched off");
  delete on.fake.props.PHOTO_DESK;
  assert.equal((await on.as("Aron", "load")).data.trip.photoDesk, "off", "never switched on");
  const none = desk({ on: false });
  assert.equal((await none.as("Tess", "load")).data.trip.photoDesk, "off", "no desk made");
  // Nobody but a person on their own link is told anything of it.
  on.fake.props.PHOTO_DESK = "on";
  const shared = await on.fake({ key: "test-key", actor: "Mika", action: "load", args: {} });
  assert.equal("photoDesk" in shared.data.trip, false, "the shared key");
  const check = await on.fake({ key: on.fake.CHECK_KEY, action: "load", args: {} });
  assert.equal("photoDesk" in check.data.trip, false, "the check key");
  const viewer = await on.fake({ key: on.fake.viewerKey("Gran"), action: "load", args: {} });
  assert.equal(viewer.ok, true);
  assert.equal(viewer.data.viewer, true);
  assert.equal("photoDesk" in viewer.data.trip, false, "a look-only link");
  assert.equal(JSON.stringify(viewer.data).indexOf("photoDesk"), -1);
});

test("who may ask: a person on their own link only; the shared key, the check key, the connector and a look-only viewer are refused", async () => {
  const d = desk();
  const before = d.fake.sheets.calls.length;
  for (const action of ["photos", "photoThumbs", "photo", "addPhoto", "removePhoto", "photoMark"]) {
    const shared = await d.fake({ key: "test-key", actor: "Mika", action, args: { photo: shot(), ids: ["pho000000001"], id: "pho000000001", frame: 1, kind: "pick" } });
    assert.equal(shared.ok, false, action);
    assert.equal(shared.error, "bad_input");
    const check = await d.fake({ key: d.fake.CHECK_KEY, action, args: {} });
    assert.equal(check.ok, false);
    assert.equal(check.error, "bad_input");
    const claude = await d.fake.claude(action, { photo: shot() });
    assert.equal(claude.ok, false);
    // The second lock: a holder that is not a person, past every earlier list (issue 103's viewer).
    const viewer = d.fake.world.handleAs_({ kind: "viewer", name: "Gran", mark: "x" }, { action, args: { photo: shot() } });
    assert.equal(viewer.ok, false);
    assert.equal(viewer.error, "bad_input");
  }
  assert.equal(d.fake.sheets.calls.length, before, "no Sheets request for any refusal");
  const own = await d.as("Mika", "photos");
  assert.equal(own.ok, true);
});

test("the switch: PHOTO_DESK anything but on answers photo_off, and nothing is asked of Sheets", async () => {
  const d = desk();
  for (const value of ["off", "", "On", null]) {
    if (value === null) delete d.fake.props.PHOTO_DESK;
    else d.fake.props.PHOTO_DESK = value;
    const calls = d.fake.sheets.calls.length;
    const r = await add(d, "Mika");
    assert.equal(r.ok, false);
    assert.equal(r.error, "photo_off");
    assert.equal(r.message, "The Photo Desk isn’t open.");
    assert.equal(d.fake.sheets.calls.length, calls);
  }
  // No books at all (migrate never ran): off as well.
  const none = desk({ on: false });
  const r = await none.as("Mika", "photos");
  assert.equal(r.error, "photo_off");
});

test("an add: bytes to data book 1, then the index row; photos lists it with no thumb, book or row; a resend answers the first", async () => {
  const d = desk();
  const p = shot({ frame: 2, w: 1080, h: 720 });
  const r = await d.as("Mika", "addPhoto", { photo: p });
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.data.photo, { id: p.id, frame: 2, by: "Mika", at: "2037-12-12T04:00:00.000Z", w: 1080, h: 720 });
  const books = d.fake.photoBooks();
  const data = d.fake.sheets.books[books[1]].tabs.Data;
  assert.equal(data.length, 2);
  assert.equal(data[1][0], p.id);
  assert.equal(data[1].slice(1, 9).join(""), p.data);
  const idx = indexRows(d);
  assert.deepEqual(idx[0].slice(0, 11), [p.id, 2, "Mika", "2037-12-12T04:00:00.000Z", 1080, 720, p.data.length, 1, 1, 2, ""]);
  assert.equal(idx[0][11], p.thumb);
  const list = await d.as("Aron", "photos");
  assert.deepEqual(list.data.photos, [{ id: p.id, frame: 2, by: "Mika", at: "2037-12-12T04:00:00.000Z", w: 1080, h: 720 }]);
  assert.deepEqual(list.data.frames[0], { n: 1, date: "2037-12-12", daily: false, line: "A cat on a wall", from: "", to: "", stop: "", cue: "", tip: "" });
  assert.equal(list.data.frames[3].daily, true);
  assert.equal(JSON.stringify(list).indexOf(books[0]), -1, "no book id goes to a phone");
  assert.equal(JSON.stringify(list).indexOf(p.thumb), -1);
  // The same id again: the first answer, nothing written twice.
  const again = await d.as("Mika", "addPhoto", { photo: p });
  assert.deepEqual(again.data.photo, r.data.photo);
  assert.equal(indexRows(d).length, 1);
  // Bytes lost on the phone: it can still learn the id landed.
  const asked = await d.as("Mika", "addPhoto", { photo: { id: p.id } });
  assert.equal(asked.ok, true);
  // Never landed, no bytes: say so.
  const never = await d.as("Mika", "addPhoto", { photo: { id: pid() } });
  assert.equal(never.error, "not_found");
  assert.equal(never.message, "That photo never reached the Photo Desk. Add it again.");
  // Another person's id: refused.
  const theirs = await d.as("Aron", "addPhoto", { photo: { ...p } });
  assert.equal(theirs.error, "bad_input");
  assert.equal(theirs.message, "That photo couldn’t be used. Try another.");
  // A bad id is refused first.
  assert.equal((await d.as("Mika", "addPhoto", { photo: { ...shot(), id: "x" } })).error, "bad_input");
});

test("photos with the same mark answers same; a new shot changes the mark", async () => {
  const d = desk();
  const first = await d.as("Mika", "photos", {});
  const same = await d.as("Mika", "photos", { mark: first.data.mark });
  assert.deepEqual(same.data, { mark: first.data.mark, same: true });
  await add(d, "Aron");
  const after = await d.as("Mika", "photos", { mark: first.data.mark });
  assert.notEqual(after.data.mark, first.data.mark);
  assert.equal(after.data.photos.length, 1);
});

test("the index is read fresh on an add and from the 20-second cache otherwise; adds and removes drop it", async () => {
  const d = desk();
  const reads = () => d.fake.sheets.calls.filter((c) => c.op === "batchGet" && c.range.indexOf("Frames") !== -1).length;
  await d.as("Mika", "photos");
  await d.as("Aron", "photos");
  assert.equal(reads(), 1);
  const p = shot();
  await d.as("Mika", "addPhoto", { photo: p });
  assert.equal(reads(), 2, "an add reads the index itself");
  await d.as("Mika", "photos");
  assert.equal(reads(), 3, "the add dropped the cache");
  await d.as("Mika", "addPhoto", { photo: p }); // a resend: fresh again
  assert.equal(reads(), 4);
  await d.as("Mika", "removePhoto", { id: p.id });
  await d.as("Tess", "photos");
  assert.ok(reads() >= 5);
  const list = await d.as("Tess", "photos");
  assert.deepEqual(list.data.photos, []);
});

test("limits: 3 a person a frame, the frame must be on the list, the trip and person caps", async () => {
  const d = desk();
  for (let i = 0; i < 3; i++) assert.equal((await add(d, "Mika", { frame: 1 })).ok, true);
  const fourth = await add(d, "Mika", { frame: 1 });
  assert.equal(fourth.error, "bad_input");
  assert.equal(fourth.message, "You have 3 shots on that frame. Remove one to add another.");
  assert.equal((await add(d, "Aron", { frame: 1 })).ok, true, "another person's count is their own");
  assert.equal((await add(d, "Mika", { frame: 2 })).ok, true);
  const noFrame = await add(d, "Mika", { frame: 9 });
  assert.equal(noFrame.message, "That frame isn’t on the list.");
  // A removed shot frees its place on the frame.
  const first = indexRows(d)[0][0];
  await d.as("Mika", "removePhoto", { id: first });
  assert.equal((await add(d, "Mika", { frame: 1 })).ok, true);
  // The trip's caps, by rows typed straight into the index (made-up rows).
  const t = desk();
  const tab = t.fake.sheets.books[t.fake.photoBooks()[0]].tabs.Index;
  for (let i = 0; i < 360; i++) tab.push(["fil" + String(i).padStart(9, "0"), 5, "Tess", "t", 1, 1, 8, 1, 9, 2, i < 40 ? "" : "yes"]);
  const full = await add(t, "Mika", { frame: 2 });
  assert.equal(full.message, "The Photo Desk is full.");
  const p = desk();
  const ptab = p.fake.sheets.books[p.fake.photoBooks()[0]].tabs.Index;
  for (let i = 0; i < 150; i++) ptab.push(["fil" + String(i).padStart(9, "0"), 5, "Mika", "t", 1, 1, 8, 1, 4, 2, "yes"]);
  assert.equal((await add(p, "Mika")).message, "The Photo Desk is full.");
  assert.equal((await add(p, "Aron")).ok, true);
});

test("the data book is 1 + floor(index rows / 40), removed rows counted", async () => {
  const d = desk();
  const tab = d.fake.sheets.books[d.fake.photoBooks()[0]].tabs.Index;
  for (let i = 0; i < 85; i++) tab.push(["fil" + String(i).padStart(9, "0"), 5, "Tess", "t", 1, 1, 8, 1, 1, 2, "yes"]);
  const r = await add(d, "Mika");
  assert.equal(r.ok, true);
  const row = indexRows(d)[85];
  assert.equal(row[8], 3);
  assert.equal(d.fake.sheets.books[d.fake.photoBooks()[3]].tabs.Data[1][0], r.data.photo.id);
});

test("an orphan data row (its index row never written) is ignored, and the resend lands", async () => {
  const d = desk();
  const p = shot();
  // The commit fails once: the bytes are in, the index row is not.
  d.fake.sheets.fails = (op, id) => op === "append" && id === d.fake.photoBooks()[0];
  const first = await d.as("Mika", "addPhoto", { photo: p });
  assert.equal(first.error, "busy");
  assert.equal(indexRows(d).length, 0);
  assert.equal(d.fake.sheets.books[d.fake.photoBooks()[1]].tabs.Data.length, 2);
  d.fake.sheets.fails = null;
  assert.deepEqual((await d.as("Mika", "photos")).data.photos, []);
  const again = await d.as("Mika", "addPhoto", { photo: p });
  assert.equal(again.ok, true);
  assert.equal(indexRows(d)[0][9], 3, "the index points at the resend's own row");
  const full = await d.as("Aron", "photo", { ids: [p.id] });
  assert.equal(full.data.photos[p.id], p.data);
});

test("a Sheets error, or the minute's budget spent, answers busy and never throws", async () => {
  const d = desk();
  d.fake.sheets.fails = () => true;
  const r = await d.as("Mika", "photos");
  assert.equal(r.ok, false);
  assert.equal(r.error, "busy");
  assert.equal(typeof r.rev, "number");
  d.fake.sheets.fails = null;
  // Spend the minute: 30 requests by photo code, then busy without asking Sheets.
  const e = desk();
  const minute = "photo_m_" + Math.floor(Date.now() / 60000);
  e.fake.cache[minute] = "30";
  const calls = e.fake.sheets.calls.length;
  const spent = await add(e, "Mika");
  assert.equal(spent.error, "busy");
  assert.equal(e.fake.sheets.calls.length, calls);
  delete e.fake.cache[minute];
  assert.equal((await add(e, "Mika")).ok, true);
  assert.equal(Number(e.fake.cache["photo_m_" + Math.floor(Date.now() / 60000)]) >= 3, true);
});

test("thumbs: 1 to 8 ids, only live ones; photo: 1 to 3, a size mismatch is not given", async () => {
  const d = desk();
  const a = shot();
  const b = shot({ frame: 2 });
  await d.as("Mika", "addPhoto", { photo: a });
  await d.as("Aron", "addPhoto", { photo: b });
  const th = await d.as("Tess", "photoThumbs", { ids: [a.id, b.id, "pho999999999"] });
  assert.deepEqual(th.data.thumbs, { [a.id]: a.thumb, [b.id]: b.thumb });
  assert.equal((await d.as("Tess", "photoThumbs", { ids: [] })).error, "bad_input");
  assert.equal((await d.as("Tess", "photoThumbs", { ids: Array.from({ length: 9 }, pid) })).error, "bad_input");
  const full = await d.as("Tess", "photo", { ids: [a.id, b.id] });
  assert.deepEqual(full.data.photos, { [a.id]: a.data, [b.id]: b.data });
  assert.equal((await d.as("Tess", "photo", { ids: [a.id, b.id, a.id, pid()] })).error, "bad_input");
  // A data row cut short: not given; one asked alone: photoGone.
  const data = d.fake.sheets.books[d.fake.photoBooks()[1]].tabs.Data;
  data[1][1] = data[1][1].slice(0, -4);
  const cut = await d.as("Tess", "photo", { ids: [a.id] });
  assert.equal(cut.error, "not_found");
  assert.equal(cut.message, "That photo isn’t there any more.");
  await d.as("Aron", "removePhoto", { id: b.id });
  const gone = await d.as("Tess", "photoThumbs", { ids: [b.id] });
  assert.deepEqual(gone.data.thumbs, {});
});

test("remove: own only, gone kept as yes (rows never deleted), already gone is ok, unknown is gone", async () => {
  const d = desk();
  const p = shot();
  await d.as("Mika", "addPhoto", { photo: p });
  const theirs = await d.as("Aron", "removePhoto", { id: p.id });
  assert.equal(theirs.error, "bad_input");
  assert.equal(theirs.message, "You can only remove your own photo.");
  const mine = await d.as("Mika", "removePhoto", { id: p.id });
  assert.deepEqual(mine.data, { id: p.id });
  assert.equal(indexRows(d).length, 1);
  assert.equal(indexRows(d)[0][10], "yes");
  assert.equal((await d.as("Mika", "removePhoto", { id: p.id })).ok, true);
  assert.equal((await d.as("Mika", "removePhoto", { id: pid() })).message, "That photo isn’t there any more.");
  // A removed photo's add, resent: gone, not added again.
  const resend = await d.as("Mika", "addPhoto", { photo: p });
  assert.equal(resend.error, "not_found");
  assert.equal(resend.message, "That photo isn’t there any more.");
});

test("photo calls never touch the trip: no lock, no rev moved, no Log line, no trip Sheet read beyond the names column", async () => {
  const d = desk();
  const rev = d.fake.props.REV;
  const log = d.fake.tables.Log.length;
  d.fake.resetCalls();
  const p = shot();
  await d.as("Mika", "addPhoto", { photo: p });
  await d.as("Aron", "photos");
  await d.as("Aron", "photoThumbs", { ids: [p.id] });
  await d.as("Aron", "photo", { ids: [p.id] });
  await d.as("Tess", "photoMark", { frame: 1, id: p.id, kind: "star" });
  await d.as("Mika", "removePhoto", { id: p.id });
  assert.equal(d.fake.props.REV, rev);
  assert.equal(d.fake.tables.Log.length, log);
  const called = Object.keys(d.fake.calls);
  for (const name of ["withLock_", "appendObj_", "appendObjs_", "updateById_", "updateWhere_", "readTable_", "getRate_", "setProp_"]) {
    assert.equal(called.includes(name), false, name + " was called");
  }
  assert.deepEqual(called.filter((k) => k.startsWith("columnValues_:")), ["columnValues_:People"]);
});

test("migrate makes the ten books, runs the self-test and turns the desk on; again, it makes nothing new", async () => {
  const fake = createFakeBackend({ ...PLAN }, { clock: () => "2037-12-12T04:00:00.000Z" });
  const r = await fake({ key: fake.CHECK_KEY, action: "migrate" });
  assert.equal(r.ok, true);
  assert.match(r.data.photoDesk, /^on, write \d+, read \d+; tabs ok$/);
  assert.equal(fake.props.PHOTO_DESK, "on");
  const books = fake.photoBooks();
  assert.equal(books.length, 10);
  assert.equal(fake.sheets.books[books[0]].title, "MAT photo desk index");
  assert.equal(fake.sheets.books[books[9]].title, "MAT photo desk 9");
  assert.deepEqual([...fake.sheets.books[books[0]].tabs.Index[0]], ["id", "frame", "by", "at", "w", "h", "size", "chunks", "book", "row", "gone", "thumb"]);
  assert.equal(JSON.stringify(r).indexOf(books[0]), -1, "the answer never carries an id");
  // The probe rows were cleared.
  assert.ok(fake.sheets.books[books[9]].tabs.Data.slice(1).every((row) => row.every((c) => c === "")));
  fake.sheets.calls.length = 0;
  const again = await fake({ key: fake.CHECK_KEY, action: "migrate" });
  // Already on: no self-test again, nothing written in the books.
  assert.equal(again.data.photoDesk, "on, already; tabs ok");
  assert.deepEqual(fake.sheets.calls.filter((c) => c.op !== "batchGet" && c.op !== "get"), []);
  // (The other nine are the optional section's, Wrapped.js.)
  assert.equal(fake.sheets.created - fake.wrappedBooks().length, 10);
  // The trip Sheet gains no tab and no column.
  assert.deepEqual(again.data.added, []);
});

test("photoSetup_ never throws and says each failure; a failed self-test leaves the desk as it was", async () => {
  const run = (fails, props = {}) => {
    const fake = createFakeBackend({ ...PLAN }, { clock: () => "2037-12-12T04:00:00.000Z" });
    Object.assign(fake.props, props);
    fake.sheets.fails = fails;
    return { fake, said: fake.world.photoSetup_() };
  };
  assert.equal(run(null, { PHOTO_DESK: "off" }).said, "off");
  const create = run((op) => op === "create");
  assert.equal(create.said, "failed: create");
  assert.equal(create.fake.props.PHOTO_DESK, undefined);
  assert.equal(run(null, { PHOTO_BOOKS: "garbage" }).said, "failed: create");
  assert.equal(run((op) => op === "append").said, "failed: append; tabs ok");
  // (The grow's own read of the Frames header fails too.)
  assert.equal(run((op) => op === "batchGet").said, "failed: read; failed: grow");
  assert.equal(run((op) => op === "clear").said, "failed: clear; tabs ok");
  // A cell that comes back changed (a "=" taken as a formula): failed: read.
  const changed = createFakeBackend({ ...PLAN }, { clock: () => "2037-12-12T04:00:00.000Z" });
  const realGet = changed.sheets.api.Spreadsheets.Values.batchGet;
  changed.sheets.api.Spreadsheets.Values.batchGet = (id, opts) => {
    const res = realGet(id, opts);
    if (res.valueRanges[0].values) res.valueRanges[0].values[0][3] = "#ERROR!";
    return res;
  };
  assert.equal(changed.world.photoSetup_(), "failed: read; tabs ok");
  assert.equal(changed.props.PHOTO_DESK, undefined);
  // Slow: over 20 seconds in all.
  const slow = createFakeBackend({ ...PLAN }, { clock: () => "2037-12-12T04:00:00.000Z" });
  let t = 0;
  slow.world.clockMs_ = () => (t += 8000);
  assert.equal(slow.world.photoSetup_(), "failed: slow; tabs ok");
  assert.equal(slow.props.PHOTO_DESK, undefined);
  // A migrate cut short (the third book failed) carries on next time from what it kept.
  const cut = createFakeBackend({ ...PLAN }, { clock: () => "2037-12-12T04:00:00.000Z" });
  let made = 0;
  cut.sheets.fails = (op) => op === "create" && ++made === 3;
  assert.equal(cut.world.photoSetup_(), "failed: create");
  assert.equal(cut.photoBooks().length, 2);
  cut.sheets.fails = null;
  assert.match(cut.world.photoSetup_(), /^on/);
  assert.equal(cut.photoBooks().length, 10);
  // Typed by the owner as something else: the test runs, the switch is left alone.
  const typed = run(null, { PHOTO_DESK: "later" });
  assert.equal(typed.fake.props.PHOTO_DESK, "later");
});

// ---- the contact sheet's data (1a): windows, stars, picks, quiet times, the old shape ----

const CLEAR = { from: "", to: "", stop: "", cue: "", tip: "" };

test("photoFramesFrom reads the window, stop, cue and tip; each is \"\" when blank or not valid; a four-column row is a frame", () => {
  const tip81 = "t".repeat(81);
  const frames = P.photoFramesFrom([
    [1, "2037-12-12", "", "A cat on a wall", "16:40", "17:30", "stp000000001", "16:35", "Low sun"],
    [2, "2037-12-12", "", "Something blue", 0.5, 13.25 / 24, "", 7 / 24, ""],
    [3, "2037-12-12", "", "A long shadow", "17:00", "17:00", "x", "25:00", tip81],
    [4, "2037-12-12", "yes", "The same face", "18:00", "09:00", "stp 0000001", "9:05", "t".repeat(80)],
    [5, "2037-12-13", "", "A sign you cannot read"],
    [6, "2037-12-13", "", "A door", "7:5", "", "", "", ""],
    [7, "2037-12-13", "", "A bowl", "6:00", "07:15:00", "", "", ""],
  ]);
  assert.deepEqual(frames[0], { n: 1, date: "2037-12-12", daily: false, line: "A cat on a wall", from: "16:40", to: "17:30", stop: "stp000000001", cue: "16:35", tip: "Low sun" });
  assert.deepEqual([frames[1].from, frames[1].to, frames[1].cue], ["12:00", "13:15", "07:00"], "time-typed cells, as fractions of a day");
  assert.deepEqual([frames[2].from, frames[2].to, frames[2].stop, frames[2].cue, frames[2].tip], ["", "", "", "", ""], "to <= from drops both; a bad stop, cue and an 81-letter tip are blank");
  assert.deepEqual([frames[3].from, frames[3].to, frames[3].stop, frames[3].cue, frames[3].tip.length], ["", "", "", "09:05", 80]);
  assert.deepEqual(frames[4], { n: 5, date: "2037-12-13", daily: false, line: "A sign you cannot read", ...CLEAR });
  assert.deepEqual([frames[5].from, frames[5].to], ["", ""], "a from without a to");
  assert.deepEqual([frames[6].from, frames[6].to], ["06:00", "07:15"], "H:MM and a formatted time's seconds");
  assert.deepEqual(["", "12", "12:60", "-1:00", 1, -0.1, 0.99999, null, "1:00 PM"].map(P.photoClock_), ["", "", "", "", "", "", "", "", ""]);
  assert.equal(P.photoClock_(0), "00:00");
  assert.equal(P.photoClock_("23:59"), "23:59");
});

test("photoMarksFrom: the last row wins, a cleared star, a removed shot or another frame's shot counts for nothing, total counts every row", () => {
  const live = [{ id: "pho000000001", frame: 1 }, { id: "pho000000002", frame: 1 }, { id: "pho000000003", frame: 2 }];
  const m = P.photoMarksFrom([
    [1, "pho000000001", "Aron", "star", "t1"],
    [1, "pho000000002", "Aron", "star", "t2"], // moved: this one wins
    [1, "pho000000001", "Tess", "star", "t3"],
    [2, "pho000000003", "Tess", "star", "t4"],
    [2, "", "Tess", "star", "t5"], // cleared
    [1, "pho000000009", "Mika", "star", "t6"], // a removed shot
    [2, "pho000000001", "Mika", "star", "t7"], // a shot on another frame
    [1, "pho000000001", "Mika", "pick", "t8"],
    [1, "pho000000002", "Mika", "pick", "t9"], // the pick moved
    [2, "pho000000003", "Mika", "pick", "t10"],
    [2, "", "Mika", "pick", "t11"], // and cleared
    [3, "pho000000003", "Mika", "pick", "t12"], // another frame's shot
    [1, "pho000000001", "Mika", "like", "t13"], // not a kind
    [],
    ["x", "pho000000001", "Mika", "star", "t14"], // not a frame
  ], live);
  assert.deepEqual(m.stars, [{ frame: 1, id: "pho000000002", by: "Aron" }, { frame: 1, id: "pho000000001", by: "Tess" }]);
  assert.deepEqual(m.picks, [{ frame: 1, id: "pho000000002" }]);
  assert.equal(m.total, 15);
  assert.deepEqual(P.photoMarksFrom(undefined, live), { stars: [], picks: [], total: 0 });
});

test("photoQuietFrom: rows that fail are left out, and at most 60 are kept", () => {
  const q = P.photoQuietFrom([
    ["2037-12-12", "12:00", "13:30", "Lunch"],
    ["2037-12-12", "13:30", "13:00", "Backwards"],
    ["", "12:00", "13:00", "No date"],
    ["2037-12-13", "9:00", "", "No end"],
    ["2037-12-13", "09:00", "10:00", "w".repeat(21)],
    [49654, 0.25, 0.5],
  ]);
  assert.deepEqual(q, [{ date: "2037-12-12", from: "12:00", to: "13:30", why: "Lunch" }, { date: "2035-12-11", from: "06:00", to: "12:00", why: "" }]);
  const many = Array.from({ length: 61 }, (_, i) => ["2037-12-12", "10:00", "11:00", "Row " + (i + 1)]);
  const kept = P.photoQuietFrom(many);
  assert.equal(kept.length, 60);
  assert.equal(kept[59].why, "Row 60");
});

test("photoPickRoom: a daily frame always, a frame already picked always, else fewer than 19 picks on frames that are not daily", () => {
  const frames = Array.from({ length: 21 }, (_, i) => ({ n: i + 1, daily: false })).concat([{ n: 22, daily: true }]);
  const picks = (k) => Array.from({ length: k }, (_, i) => ({ frame: i + 1, id: "p" + i }));
  assert.equal(P.photoPickRoom(frames, picks(18), 20), true);
  assert.equal(P.photoPickRoom(frames, picks(19), 20), false);
  assert.equal(P.photoPickRoom(frames, picks(19), 22), true, "daily");
  assert.equal(P.photoPickRoom(frames, picks(19), 5), true, "replacing");
  assert.equal(P.photoPickRoom(frames, picks(18).concat([{ frame: 22, id: "d" }]), 20), true, "a daily pick does not count");
  assert.equal(P.PHOTO_LIMITS.marksMax, 2000);
  assert.equal(P.PHOTO_LIMITS.dumpPicks, 19);
});

test("the index book's spec: Frames has nine columns, Picks and Quiet are tabs 3 and 4, all plain text", () => {
  const spec = P.photoBookSpec(0);
  const head = (t) => spec.sheets.find((s) => s.properties.title === t);
  assert.deepEqual(head("Frames").data[0].rowData[0].values.map((v) => v.userEnteredValue.stringValue), ["n", "date", "daily", "line", "from", "to", "stop", "cue", "tip"]);
  assert.deepEqual([head("Picks").properties.sheetId, head("Quiet").properties.sheetId], [3, 4]);
  assert.deepEqual(head("Picks").data[0].rowData[0].values.map((v) => v.userEnteredValue.stringValue), ["frame", "id", "by", "kind", "at"]);
  assert.deepEqual(head("Quiet").data[0].rowData[0].values.map((v) => v.userEnteredValue.stringValue), ["date", "from", "to", "why"]);
  assert.deepEqual(P.photoTextFormat(0).requests.map((r) => r.repeatCell.range.sheetId), [0, 1, 2, 3, 4]);
});

const picksTab = (d) => d.fake.sheets.books[d.fake.photoBooks()[0]].tabs.Picks;
const mark = (d, who, frame, id, kind = "star") => d.as(who, "photoMark", { frame, id, kind });

test("photos answers the windows, the stars, the picks and the quiet times", async () => {
  const d = desk({ frames: [[1, "2037-12-12", "", "A cat on a wall", "16:40", "17:30", "", "16:35", "Low sun"], ...FRAMES.slice(1)], seed: {} });
  d.fake.sheets.books[d.fake.photoBooks()[0]].tabs.Quiet.push(["2037-12-12", "12:00", "13:00", "Lunch"]);
  const r = await d.as("Aron", "photos");
  assert.deepEqual(r.data.frames[0], { n: 1, date: "2037-12-12", daily: false, line: "A cat on a wall", from: "16:40", to: "17:30", stop: "", cue: "16:35", tip: "Low sun" });
  assert.deepEqual(r.data.stars, []);
  assert.deepEqual(r.data.picks, []);
  assert.deepEqual(r.data.quiet, [{ date: "2037-12-12", from: "12:00", to: "13:00", why: "Lunch" }]);
});

test("photoMark star: appended, listed, the mark changes; moving it, clearing it; another person's star on the same shot is kept", async () => {
  const d = desk();
  const a = shot({ frame: 1 });
  const b = shot({ frame: 1 });
  await d.as("Tess", "addPhoto", { photo: a });
  await d.as("Mika", "addPhoto", { photo: b });
  const before = await d.as("Aron", "photos");
  const r = await mark(d, "Aron", 1, a.id);
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.data, { frame: 1, id: a.id, kind: "star" });
  assert.deepEqual(picksTab(d)[1], [1, a.id, "Aron", "star", "2037-12-12T04:00:00.000Z"]);
  const after = await d.as("Mika", "photos", { mark: before.data.mark });
  assert.notEqual(after.data.mark, before.data.mark, "the mark changes");
  assert.deepEqual(after.data.stars, [{ frame: 1, id: a.id, by: "Aron" }]);
  // Tess stars the same shot: both kept.
  await mark(d, "Tess", 1, a.id);
  assert.deepEqual((await d.as("Mika", "photos")).data.stars, [{ frame: 1, id: a.id, by: "Aron" }, { frame: 1, id: a.id, by: "Tess" }]);
  // Aron moves his star to the other shot on the frame.
  await mark(d, "Aron", 1, b.id);
  assert.deepEqual((await d.as("Mika", "photos")).data.stars, [{ frame: 1, id: b.id, by: "Aron" }, { frame: 1, id: a.id, by: "Tess" }]);
  // And clears it.
  assert.equal((await mark(d, "Aron", 1, "")).ok, true);
  assert.deepEqual((await d.as("Mika", "photos")).data.stars, [{ frame: 1, id: a.id, by: "Tess" }]);
  // The star's shot taken down: its star counts for nothing.
  await d.as("Tess", "removePhoto", { id: a.id });
  assert.deepEqual((await d.as("Mika", "photos")).data.stars, []);
  assert.equal(picksTab(d).length, 5, "rows are only ever appended");
});

test("photoMark refuses in order: a bad request, a frame not on the list, a shot not there or on another frame, the marks full", async () => {
  const d = desk();
  const a = shot({ frame: 1 });
  await d.as("Tess", "addPhoto", { photo: a });
  for (const args of [{ frame: 1, id: a.id, kind: "like" }, { frame: 1, id: "x", kind: "star" }, { frame: 0, id: a.id, kind: "star" }, { frame: 1.5, id: a.id, kind: "star" },
    { frame: "1", id: a.id, kind: "star" }, { frame: 1, id: 7, kind: "star" }, { frame: 1, kind: "star" }]) {
    const r = await d.as("Aron", "photoMark", args);
    assert.equal(r.error, "bad_input", JSON.stringify(args));
    assert.equal(r.message, "That request didn’t come through properly.", JSON.stringify(args));
  }
  const noFrame = await mark(d, "Aron", 9, a.id);
  assert.deepEqual([noFrame.error, noFrame.message], ["bad_input", "That frame isn’t on the list."]);
  const other = await mark(d, "Aron", 2, a.id);
  assert.deepEqual([other.error, other.message], ["not_found", "That photo isn’t there any more."]);
  const unknown = await mark(d, "Aron", 1, pid());
  assert.equal(unknown.error, "not_found");
  // The marks' cap: 2,000 rows (cleared ones counted).
  const tab = picksTab(d);
  for (let i = 0; i < 2000; i++) tab.push([1, "", "Tess", "star", "t"]);
  const full = await mark(d, "Aron", 1, a.id);
  assert.deepEqual([full.error, full.message], ["bad_input", "No more changes can be saved."]);
  assert.equal(tab.length, 2001);
});

// 21 frames that are not daily and one daily one, each with a shot by Tess typed straight into the index.
function dumpDesk() {
  const frames = Array.from({ length: 21 }, (_, i) => [i + 1, "2037-12-12", "", "Frame " + (i + 1)]).concat([[22, "2037-12-12", "yes", "Every day"]]);
  const d = desk({ frames });
  const tab = d.fake.sheets.books[d.fake.photoBooks()[0]].tabs.Index;
  const ids = {};
  for (let n = 1; n <= 22; n++) {
    ids[n] = "dmp" + String(n).padStart(9, "0");
    tab.push([ids[n], n, "Tess", "2037-12-12T03:00:00.000Z", 10, 10, 8, 1, 1, 2, ""]);
  }
  return { d, ids };
}

test("photoMark pick: a friend is refused with the owner's name; the owner's is kept; the 20th is refused; a daily pick and a replacement pass at 19", async () => {
  const { d, ids } = dumpDesk();
  const friend = await mark(d, "Aron", 1, ids[1], "pick");
  assert.deepEqual([friend.error, friend.message], ["bad_input", "Only Mika picks the dump."]);
  assert.equal(picksTab(d).length, 1, "nothing written");
  const own = await mark(d, "Mika", 1, ids[1], "pick");
  assert.equal(own.ok, true, own.message);
  assert.deepEqual((await d.as("Aron", "photos")).data.picks, [{ frame: 1, id: ids[1] }]);
  // 18 more picks typed in: 19 on frames that are not daily.
  for (let n = 2; n <= 19; n++) picksTab(d).push([n, ids[n], "Mika", "pick", "t"]);
  const twentieth = await mark(d, "Mika", 20, ids[20], "pick");
  assert.deepEqual([twentieth.error, twentieth.message], ["bad_input", "The dump is full: 19 photos and the daily grid. Remove one first."]);
  assert.equal((await mark(d, "Mika", 22, ids[22], "pick")).ok, true, "the daily frame's cell");
  // Replacing a frame's pick (here by the same shot) and clearing one pass at 19.
  assert.equal((await mark(d, "Mika", 5, ids[5], "pick")).ok, true);
  assert.equal((await mark(d, "Mika", 5, "", "pick")).ok, true);
  assert.equal((await mark(d, "Mika", 20, ids[20], "pick")).ok, true, "room again once one is cleared");
  const picks = (await d.as("Tess", "photos")).data.picks;
  assert.equal(picks.filter((p) => p.frame !== 22).length, 19);
  assert.equal(picks.some((p) => p.frame === 5), false);
  // Clearing needs no room and no shot.
  assert.equal((await mark(d, "Aron", 2, "", "pick")).message, "Only Mika picks the dump.");
});

test("only a pick reads the whole People tab; a star, photos and addPhoto read the names column alone", async () => {
  const d = desk();
  const a = shot({ frame: 1 });
  d.fake.resetCalls();
  await d.as("Aron", "addPhoto", { photo: a });
  await d.as("Aron", "photos");
  await mark(d, "Tess", 1, a.id);
  await mark(d, "Tess", 1, a.id, "like");
  let called = Object.keys(d.fake.calls);
  assert.equal(called.includes("readTable_:People"), false, called.join());
  assert.deepEqual(called.filter((k) => k.startsWith("columnValues_:")), ["columnValues_:People"]);
  d.fake.resetCalls();
  await mark(d, "Mika", 1, a.id, "pick");
  called = Object.keys(d.fake.calls);
  assert.equal(called.includes("readTable_:People"), true);
  assert.equal(called.includes("columnValues_:People"), false);
});

test("the old shape (an index book from version 86/87): photos answers with empty windows, two reads once then one; photoMark is busy; addPhoto works", async () => {
  const o = createFakeBackend({ ...PLAN, photoDesk: { frames: FRAMES, old: true } }, { clock: () => "2037-12-12T04:00:00.000Z" });
  const as = (who, action, args = {}) => o({ key: o.personKey(who), action, args });
  assert.equal(o.sheets.books[o.photoBooks()[0]].tabs.Picks, undefined);
  const reads = () => o.sheets.calls.filter((c) => c.op === "batchGet").length;
  const first = await as("Aron", "photos");
  assert.equal(first.ok, true, first.message);
  assert.deepEqual(first.data.frames[0], { n: 1, date: "2037-12-12", daily: false, line: "A cat on a wall", ...CLEAR });
  assert.deepEqual([first.data.stars, first.data.picks, first.data.quiet], [[], [], []]);
  assert.equal(reads(), 2, "the new shape refused, then the old");
  assert.equal(o.cache.photo_old_shape, "1");
  delete o.cache.photo_index;
  await as("Aron", "photos");
  assert.equal(reads(), 3, "straight to the old shape");
  const p = shot({ frame: 2 });
  const added = await as("Aron", "addPhoto", { photo: p });
  assert.equal(added.ok, true, added.message);
  const busy = await as("Mika", "photoMark", { frame: 2, id: p.id, kind: "star" });
  assert.deepEqual([busy.error, busy.message], ["busy", "Busy. Try again in a moment."], "a mark is never queued: no 'tries again by itself'");
  delete o.cache.photo_old_shape;
  delete o.cache.photo_index;
  assert.equal((await as("Mika", "photoMark", { frame: 2, id: p.id, kind: "pick" })).error, "busy", "found again without the key");
  assert.equal(o.cache.photo_old_shape, "1");
});

test("a refusal that is not about the shape (a 429) is busy: no old-shape read, nothing remembered or kept; a mark's busy says try again", async () => {
  const d = desk();
  const reads = () => d.fake.sheets.calls.filter((c) => c.op === "batchGet").length;
  let once = true;
  d.fake.sheets.fails = (op, id, range) => op === "batchGet" && range.indexOf("Picks") !== -1 && once && !(once = false);
  const r = await d.as("Aron", "photos");
  assert.deepEqual([r.ok, r.error, r.message], [false, "busy", "The Photo Desk is busy just now. It tries again by itself."]);
  assert.equal(reads(), 1, "the old shape is never read for it");
  assert.equal(d.fake.cache.photo_old_shape, undefined);
  assert.equal(d.fake.cache.photo_index, undefined);
  // The next asks read the new shape and go on as usual.
  const again = await d.as("Aron", "photos");
  assert.deepEqual(again.data.stars, []);
  const p = shot();
  await d.as("Aron", "addPhoto", { photo: p });
  assert.equal((await mark(d, "Tess", 1, p.id)).ok, true, "marks go on");
  // A 429 on a mark's own read: its busy sentence says to try again.
  d.fake.sheets.fails = (op) => op === "batchGet";
  const m = await mark(d, "Tess", 1, "");
  assert.deepEqual([m.error, m.message], ["busy", "Busy. Try again in a moment."]);
  assert.equal(d.fake.cache.photo_old_shape, undefined);
  delete d.fake.cache.photo_index;
  assert.equal((await d.as("Aron", "photos")).error, "busy");
});

test("photoGrow_ (migrate): an old index book gains the columns, both tabs and the headers, and no frame row; again, it changes nothing", async () => {
  const fake = createFakeBackend({ ...PLAN, photoDesk: { frames: FRAMES, old: true } }, { clock: () => "2037-12-12T04:00:00.000Z" });
  const idx = () => fake.sheets.books[fake.photoBooks()[0]];
  const rowsBefore = JSON.stringify(idx().tabs.Frames.slice(1));
  // A phone asked before migrate: the old shape is remembered.
  await fake({ key: fake.personKey("Aron"), action: "photos", args: {} });
  assert.equal(fake.cache.photo_old_shape, "1");
  const r = await fake({ key: fake.CHECK_KEY, action: "migrate" });
  assert.equal(r.data.photoDesk, "on, already; tabs added");
  assert.equal(JSON.stringify(r).indexOf(fake.photoBooks()[0]), -1, "no id in the answer");
  const b = idx();
  assert.equal(b.meta.Frames.columnCount, 9);
  assert.deepEqual(b.tabs.Frames[0], ["n", "date", "daily", "line", "from", "to", "stop", "cue", "tip"]);
  assert.equal(JSON.stringify(b.tabs.Frames.slice(1)), rowsBefore, "no frame row written");
  assert.deepEqual(b.tabs.Picks, [["frame", "id", "by", "kind", "at"]]);
  assert.deepEqual(b.tabs.Quiet, [["date", "from", "to", "why"]]);
  assert.deepEqual([b.meta.Picks.sheetId, b.meta.Quiet.sheetId, b.meta.Picks.columnCount, b.meta.Quiet.columnCount, b.meta.Picks.frozen], [3, 4, 5, 4, 1]);
  assert.deepEqual(b.formats.map((f) => [f.tab, f.startColumnIndex, f.endColumnIndex, f.type]), [["Frames", 4, 9, "TEXT"], ["Picks", undefined, undefined, "TEXT"], ["Quiet", undefined, undefined, "TEXT"]]);
  assert.equal(fake.cache.photo_old_shape, undefined, "the old shape forgotten");
  // The session pastes the windows in: phones see them, and marks are written.
  b.tabs.Frames[1].push("16:40", "17:30");
  const list = await fake({ key: fake.personKey("Aron"), action: "photos", args: {} });
  assert.equal(list.data.frames[0].from, "16:40");
  const p = shot({ frame: 1 });
  await fake({ key: fake.personKey("Aron"), action: "addPhoto", args: { photo: p } });
  assert.equal((await fake({ key: fake.personKey("Tess"), action: "photoMark", args: { frame: 1, id: p.id, kind: "star" } })).ok, true);
  // Again: nothing written.
  fake.sheets.calls.length = 0;
  const again = await fake({ key: fake.CHECK_KEY, action: "migrate" });
  assert.equal(again.data.photoDesk, "on, already; tabs ok");
  assert.deepEqual(fake.sheets.calls.filter((c) => c.op !== "batchGet" && c.op !== "get"), []);
});

test("photoGrow_: a run cut short after the tabs were added is finished by the next (formats and headers wherever a header is blank)", () => {
  const fake = createFakeBackend({ ...PLAN, photoDesk: { frames: FRAMES, old: true } }, { clock: () => "2037-12-12T04:00:00.000Z" });
  const b = fake.sheets.books[fake.photoBooks()[0]];
  // The first run: the columns and both tabs added, then every later request refused.
  let updates = 0;
  fake.sheets.fails = (op) => op === "batchUpdate" && ++updates > 1;
  assert.equal(fake.world.photoGrow_(fake.photoBooks()), "; failed: grow");
  assert.deepEqual([b.meta.Frames.columnCount, b.tabs.Picks, b.tabs.Quiet, b.formats], [9, [], [], []], "added, but no format and no header");
  fake.sheets.fails = null;
  assert.equal(fake.world.photoGrow_(fake.photoBooks()), "; tabs added");
  assert.deepEqual(b.tabs.Picks, [["frame", "id", "by", "kind", "at"]]);
  assert.deepEqual(b.tabs.Quiet, [["date", "from", "to", "why"]]);
  assert.deepEqual(b.tabs.Frames[0], ["n", "date", "daily", "line", "from", "to", "stop", "cue", "tip"]);
  assert.deepEqual(b.formats.map((f) => [f.tab, f.startColumnIndex, f.type]), [["Frames", 4, "TEXT"], ["Picks", undefined, "TEXT"], ["Quiet", undefined, "TEXT"]]);
  // Only one header left blank (Quiet's, wiped by hand): only that one is done again.
  b.tabs.Quiet[0] = [];
  b.formats.length = 0;
  fake.sheets.calls.length = 0;
  assert.equal(fake.world.photoGrow_(fake.photoBooks()), "; tabs added");
  assert.deepEqual(b.formats.map((f) => f.tab), ["Quiet"]);
  assert.deepEqual(fake.sheets.calls.filter((c) => c.op === "update").map((c) => c.range), ["Quiet!A1:D1"]);
  assert.equal(fake.world.photoGrow_(fake.photoBooks()), "; tabs ok");
});

test("photoGrow_: a header that has anything is kept; a taken sheet id lets Sheets choose; a Sheets error says failed: grow and the desk stays on", async () => {
  const fake = createFakeBackend({ ...PLAN, photoDesk: { frames: FRAMES, old: true } }, { clock: () => "2037-12-12T04:00:00.000Z" });
  const b = fake.sheets.books[fake.photoBooks()[0]];
  // Someone added a tab with id 3 and a note in Frames' sixth column header.
  b.tabs.Notes = [];
  b.meta.Notes = { sheetId: 3, columnCount: 2 };
  b.meta.Frames.columnCount = 6;
  b.tabs.Frames[0][5] = "mine";
  assert.equal(fake.world.photoGrow_(fake.photoBooks()), "; tabs added");
  assert.notEqual(b.meta.Picks.sheetId, 3);
  assert.equal(b.meta.Quiet.sheetId, 4);
  assert.equal(b.meta.Frames.columnCount, 9);
  assert.equal(b.tabs.Frames[0][5], "mine", "E1:I1 not blank: left alone");
  assert.equal(b.tabs.Frames[0][4], undefined);
  // A Sheets error: failed: grow, never thrown, the desk stays on.
  const bad = createFakeBackend({ ...PLAN, photoDesk: { frames: FRAMES, old: true } }, { clock: () => "2037-12-12T04:00:00.000Z" });
  bad.sheets.fails = (op) => op === "batchUpdate";
  const r = await bad({ key: bad.CHECK_KEY, action: "migrate" });
  assert.equal(r.ok, true);
  assert.equal(r.data.photoDesk, "on, already; failed: grow");
  assert.equal(bad.props.PHOTO_DESK, "on");
  bad.sheets.fails = null;
  assert.equal((await bad({ key: bad.personKey("Aron"), action: "photos", args: {} })).ok, true, "the old shape still answers");
  const noGet = createFakeBackend({ ...PLAN, photoDesk: { frames: FRAMES, old: true } }, { clock: () => "2037-12-12T04:00:00.000Z" });
  noGet.sheets.fails = (op) => op === "get";
  assert.equal(noGet.world.photoGrow_(noGet.photoBooks()), "; failed: grow");
});

// ---- structural: each fails if someone later breaks the rule ----

const read = (...p) => fs.readFileSync(path.join(__dirname, "..", ...p), "utf8");

test("structure: the manifest's scopes are exactly today's three", () => {
  const m = JSON.parse(read("backend", "appsscript.json"));
  assert.deepEqual(m.oauthScopes, [
    "https://www.googleapis.com/auth/spreadsheets.currentonly",
    "https://www.googleapis.com/auth/script.external_request",
    "https://www.googleapis.com/auth/spreadsheets",
  ]);
});

test("structure: Photos.js takes no lock, moves no rev, writes no Log, never opens the trip Sheet, no Drive or fetch", () => {
  const src = read("backend", "Photos.js").replace(/\/\/.*$/gm, "");
  for (const word of ["LockService", "withLock_(", "bumpRev_", "appendLog_", "getActiveSpreadsheet", "SpreadsheetApp", "sheet_(", "readTable", "DriveApp", "UrlFetchApp", "logAction", "lookAtPlan_"]) {
    assert.equal(src.indexOf(word), -1, word);
  }
});

test("structure: load names no photo function, and no photo action is on the check or connector list", () => {
  const actions = read("backend", "Actions.js");
  const body = (name) => {
    const at = actions.indexOf("function " + name + "(");
    assert.ok(at !== -1, name);
    const next = actions.indexOf("\nfunction ", at + 10);
    return actions.slice(at, next);
  };
  // (A person's own picture, People.photo, is not the desk: only the desk's names count.)
  const desk = /PHOTO_|photo(Action|Index|Setup|sList|Thumbs|Full|Budget|Call|Forget|Books|Rows|Frames|sLive|Public|Mark|Marks|Quiet|PickRoom|Grow|NeedsPeople)|addPhoto|removePhoto/;
  for (const name of ["load_", "rev_", "lookAtPlan_"]) assert.equal(desk.test(body(name)), false, name);
  // The one word load gives of the desk (the bar's key) comes from the switch alone: deskShown_ reads
  // the property load already read and nothing else, and load calls nothing else of the desk.
  const shown = body("deskShown_").replace(/\/\/.*$/gm, "");
  assert.match(shown, /props\.PHOTO_DESK === "on"/);
  assert.equal(/getProp|Sheets|photo[A-Z]|Cache|PHOTO_BOOKS/.test(shown.replace(/^function deskShown_\(/, "")), false, shown);
  assert.match(actions, /var LOAD_PROPS_ = \[[^\]]*"PHOTO_DESK"\]/, "read in load's one getProperties");
  if (actions.indexOf("function viewerLoad_(") !== -1) assert.equal(desk.test(body("viewerLoad_")), false);
  const lists = actions.match(/var (CHECK|CLAUDE|VIEWER)_ACTIONS_ = \[[^\]]*\]/g).join(" ");
  for (const a of ["photos", "photoThumbs", "photo", "addPhoto", "removePhoto", "photoMark"]) assert.equal(lists.indexOf('"' + a + '"'), -1, a);
  // A look-only link: load and rev, nothing else, and no photo action ever (issue 103).
  const viewer = actions.match(/var VIEWER_ACTIONS_ = (\[[^\]]*\]);/);
  assert.ok(viewer, "VIEWER_ACTIONS_ is there");
  assert.deepEqual(JSON.parse(viewer[1]), ["load", "rev"]);
  const photoList = read("backend", "Photos.js").match(/var PHOTO_ACTIONS_ = (\[[^\]]*\]);/);
  assert.deepEqual(JSON.parse(photoList[1]), ["photos", "photoThumbs", "photo", "addPhoto", "removePhoto", "photoMark"]);
  for (const a of JSON.parse(photoList[1])) assert.equal(JSON.parse(viewer[1]).includes(a), false, a);
  // The viewer refusal comes before the desk's line in dispatch_.
  const d = body("dispatch_");
  assert.ok(d.indexOf("VIEWER_ACTIONS_") !== -1 && d.indexOf("VIEWER_ACTIONS_") < d.indexOf("PHOTO_ACTIONS_"));
});
