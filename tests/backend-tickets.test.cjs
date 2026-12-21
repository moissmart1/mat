/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The real ticket on a stop, on the backend: the four facts on the stop, the
// Tickets and TicketData tabs, addTicket / ticket / removeTicket, History and
// undo, the connector, and a Sheet where migrate has not been run. Through the
// fake backend (the real Actions.js, Pure.js and Mcp.js). Every picture here
// is made up on the spot: a PNG or JPEG signature followed by zeros.
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../backend/Pure.js");
const { createFakeBackend } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");

const KEY = "test-key";
const SKY = "planstop1203";
const LUNCH = "planstop1202";
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG_SIG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

// base64 of a made-up picture of about `bytes` bytes.
const png = (bytes = 300) => Buffer.concat([PNG_SIG, Buffer.alloc(Math.max(0, bytes - 8), 7)]).toString("base64");
const jpg = (bytes = 300) => Buffer.concat([JPG_SIG, Buffer.alloc(Math.max(0, bytes - 4), 9)]).toString("base64");

function trip(over = {}) {
  const fake = createFakeBackend({ ...PLAN, ...over }, { clock: () => "2037-12-01T00:00:00.000Z" });
  const call = (action, args = {}, actor = "Mika", extra = {}) => fake({ key: KEY, actor, action, args, ...extra });
  call.fake = fake;
  return call;
}
let n = 0;
const tid = () => "tkt" + String(++n).padStart(9, "0");
const pic = (over = {}) => ({ id: tid(), stop: SKY, who: "", seat: "", page: 1, mime: "image/png", w: 300, h: 300, data: png(), ...over });
const add = (call, over = {}, actor) => call("addTicket", { ticket: pic(over) }, actor);
const ticketLines = (call) => call.fake.tables.Log.filter((r) => r.kind === "ticket");

test("a stop carries the four ticket facts through updateStop, History and undo", async () => {
  const call = trip();
  const r = await call("updateStop", { id: SKY, patch: { tkRef: "REF-0001", tkName: "MIKA", tkPeople: "3 adults", tkSeat: "Car 7" } });
  assert.equal(r.ok, true);
  assert.deepEqual([r.data.stop.tkRef, r.data.stop.tkName, r.data.stop.tkPeople, r.data.stop.tkSeat], ["REF-0001", "MIKA", "3 adults", "Car 7"]);
  const load = (await call("load")).data;
  assert.equal(load.stops.find((s) => s.id === SKY).tkRef, "REF-0001");
  const h = (await call("history")).data.entries;
  assert.equal(h[0].summary, "changed Shibuya Sky: ticket");
  const u = await call("undo", { logId: h[0].id });
  assert.equal(u.ok, true);
  assert.equal(u.data.stop.tkRef, "");
  // A stop with no facts reads them as empty.
  assert.equal(load.stops.find((s) => s.id === LUNCH).tkSeat, "");
});

test("a fact over 60 letters is refused; a formula-looking one is kept as typed", async () => {
  const call = trip();
  const long = await call("updateStop", { id: SKY, patch: { tkRef: "x".repeat(61) } });
  assert.equal(long.ok, false);
  assert.equal(long.error, "bad_input");
  const f = await call("updateStop", { id: SKY, patch: { tkName: "=HYPERLINK(1)" } });
  assert.equal(f.data.stop.tkName, "=HYPERLINK(1)");
  assert.equal(call.fake.tables.Stops.find((s) => s.id === SKY).tk_name, "'=HYPERLINK(1)");
});

test("addTicket keeps the picture in chunks and the row last; load lists it without its data", async () => {
  const call = trip();
  const data = png(120000); // 160,000 base64 characters: four chunks
  const r = await add(call, { data, who: "Aron", seat: "Car 7 · 10B", w: 690, h: 1500 });
  assert.equal(r.ok, true, r.message);
  const t = r.data.ticket;
  assert.deepEqual({ ...t, at: "", id: "" }, { id: "", stop: SKY, who: "Aron", seat: "Car 7 · 10B", page: 1, mime: "image/png", w: 690, h: 1500, size: data.length, chunks: 4, by: "Mika", at: "" });
  assert.equal(call.fake.tables.TicketData.length, 4);
  assert.ok(call.fake.tables.TicketData.every((c) => c.ticket === t.id && c.data.length <= 45000));
  const load = (await call("load")).data;
  assert.deepEqual(load.tickets.map((x) => x.id), [t.id]);
  assert.equal("data" in load.tickets[0], false);
  assert.equal(JSON.stringify(load).length < 10000, true);
  const got = await call("ticket", { id: t.id });
  assert.equal(got.ok, true);
  assert.deepEqual(got.data, { id: t.id, mime: "image/png", data });
});

test("adding a picture reads the stops and tickets once and only needs ids from the History log", async () => {
  const call = trip();
  const before = { ...call.fake.tableReads };
  const r = await add(call);
  assert.equal(r.ok, true, r.message);
  const reads = (tab) => (call.fake.tableReads[tab] || 0) - (before[tab] || 0);
  assert.deepEqual([reads("Stops"), reads("Tickets"), reads("Log")], [1, 1, 0]);
  const loaded = (await call("load")).data.tickets;
  assert.deepEqual(loaded.find((t) => t.id === r.data.ticket.id), r.data.ticket);
});

test("load reads the Tickets tab but never TicketData", async () => {
  const call = trip();
  await add(call);
  const before = call.fake.tableReads.TicketData || 0;
  await call("load");
  assert.equal(call.fake.tableReads.TicketData || 0, before);
});

test("chunks are joined by number, not as text, with 11 or more", async () => {
  const call = trip();
  const fit = jpg(337500); // exactly 450,000 characters: ten chunks
  assert.equal(fit.length, 450000);
  const r = await add(call, { data: fit, mime: "image/jpeg" });
  assert.equal(r.ok, true, r.message);
  assert.equal(r.data.ticket.chunks, 10);
  // Twelve chunks by hand: shuffle the rows so text order (0, 1, 10, 11, 2 ...) differs from number order.
  const id = r.data.ticket.id;
  const rows = call.fake.tables.TicketData;
  const joined = fit;
  const small = joined.match(/.{1,40000}/g);
  assert.equal(small.length, 12);
  rows.length = 0;
  const order = [3, 11, 0, 10, 1, 2, 9, 4, 5, 8, 6, 7];
  for (const i of order) rows.push({ ticket: id, n: String(i), data: small[i] });
  call.fake.tables.Tickets[0].chunks = "12";
  const got = await call("ticket", { id });
  assert.equal(got.ok, true, got.message);
  assert.equal(got.data.data, joined);
  // A chunk missing is no picture, never a part of one.
  rows.splice(rows.findIndex((c) => c.n === "10"), 1);
  assert.equal((await call("ticket", { id })).ok, false);
});

test("a picture of 450,001 characters is refused, and nothing is written", async () => {
  const call = trip();
  const over = png(337500) + "A"; // 450,001 characters
  assert.equal(over.length, 450001);
  const r = await add(call, { data: over });
  assert.equal(r.ok, false);
  assert.equal(r.error, "bad_input");
  assert.match(r.message, /too big/);
  const four = png(337503); // 450,004 well-formed characters
  assert.equal((await add(call, { data: four })).ok, false);
  assert.equal(call.fake.tables.TicketData.length, 0);
  assert.equal(call.fake.tables.Tickets.length, 0);
});

test("an SVG, a JPEG whose bytes are not a JPEG, broken base64 and odd sizes are refused", async () => {
  const call = trip();
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString("base64");
  const bad = [
    { mime: "image/svg+xml", data: svg },
    { mime: "image/jpeg", data: svg },
    { mime: "image/jpeg", data: png() },
    { mime: "image/png", data: jpg() },
    { data: png().slice(0, -2) + "*=" },
    { data: png().slice(0, -1) },
    { w: 1501 },
    { h: 0 },
    { w: 10.5 },
    { page: 0 },
    { page: 9 },
    { who: "Nobody" },
    { seat: "s".repeat(61) },
    { stop: "nosuchstop01" },
    { id: "x" },
  ];
  for (const b of bad) {
    const r = await add(call, b);
    assert.equal(r.ok, false, JSON.stringify(Object.keys(b)) + " " + JSON.stringify(b).slice(0, 60));
  }
  assert.equal(call.fake.tables.Tickets.length, 0);
  assert.equal(call.fake.tables.TicketData.length, 0);
});

test("a picture on a removed stop is refused", async () => {
  const call = trip();
  await call("deleteStop", { id: SKY });
  const r = await add(call);
  assert.equal(r.ok, false);
  assert.equal(r.error, "not_found");
});

test("a ninth picture on one stop is refused; another stop still takes one", async () => {
  const call = trip();
  for (let i = 0; i < 8; i++) assert.equal((await add(call, { page: i + 1 })).ok, true);
  const ninth = await add(call, { page: 1 });
  assert.equal(ninth.ok, false);
  assert.match(ninth.message, /8/);
  assert.equal((await add(call, { stop: LUNCH })).ok, true);
  // A removed one makes room.
  const first = call.fake.tables.Tickets[0].id;
  await call("removeTicket", { id: first });
  assert.equal((await add(call)).ok, true);
});

test("the whole trip holds at most 120 pictures", async () => {
  const call = trip();
  const stops = PLAN.stops.map((s) => s.id);
  // 120 rows by hand (8 a stop over 15 made-up stops would need more stops).
  for (let i = 0; i < 120; i++) call.fake.tables.Tickets.push({ id: "hand" + String(i).padStart(6, "0"), stop: "elsewhere" + (i % 20), who: "", seat: "", page: "1", mime: "image/png", w: "1", h: "1", size: "4", chunks: "1", by: "Mika", at: "2037-12-01T00:00:00.000Z", gone: "" });
  const r = await add(call, { stop: stops[0] });
  assert.equal(r.ok, false);
  assert.match(r.message, /120/);
});

test("the same add sent twice is one picture and one History line; the second answers the first", async () => {
  const call = trip();
  const t = pic();
  const a = await call("addTicket", { ticket: t });
  const b = await call("addTicket", { ticket: t });
  assert.equal(a.ok && b.ok, true);
  assert.deepEqual(b.data.ticket, a.data.ticket);
  assert.equal(b.data.logId, a.data.logId);
  assert.equal(call.fake.tables.Tickets.length, 1);
  assert.equal(call.fake.tables.TicketData.length, 1);
  assert.equal(ticketLines(call).length, 1);
});

test("a failure between the chunks and the row leaves no ticket, and the next add sweeps the orphan chunks", async () => {
  const call = trip();
  const real = call.fake.world.appendObj_;
  call.fake.world.appendObj_ = (tab, obj) => {
    if (tab === "Tickets") throw new Error("boom");
    return real(tab, obj);
  };
  const t = pic({ data: png(80000) });
  const r = await call("addTicket", { ticket: t });
  assert.equal(r.ok, false);
  assert.equal(call.fake.tables.Tickets.length, 0);
  assert.ok(call.fake.tables.TicketData.length > 0); // orphans, not shown anywhere
  assert.deepEqual((await call("load")).data.tickets, []);
  assert.equal((await call("ticket", { id: t.id })).ok, false);
  call.fake.world.appendObj_ = real;
  // The same add again (the phone resends it): one ticket, exactly its own chunks.
  const again = await call("addTicket", { ticket: t });
  assert.equal(again.ok, true, again.message);
  assert.equal(call.fake.tables.TicketData.length, again.data.ticket.chunks);
  assert.equal((await call("ticket", { id: t.id })).data.data, t.data);
  // Another failed add's orphans are swept by an unrelated add.
  call.fake.world.appendObj_ = (tab, obj) => {
    if (tab === "Tickets") throw new Error("boom");
    return real(tab, obj);
  };
  await add(call, { data: png(80000) });
  call.fake.world.appendObj_ = real;
  const other = await add(call, { stop: LUNCH });
  assert.equal(other.ok, true);
  const ids = new Set(call.fake.tables.Tickets.map((x) => x.id));
  assert.ok(call.fake.tables.TicketData.every((c) => ids.has(c.ticket)));
});

test("removeTicket hides it; undo brings it back; undoing the undo hides it again", async () => {
  const call = trip();
  const t = (await add(call, { who: "Tess" })).data.ticket;
  const rm = await call("removeTicket", { id: t.id }, "Aron");
  assert.equal(rm.ok, true);
  assert.equal(rm.data.ticket.gone, true);
  assert.deepEqual((await call("load")).data.tickets, []);
  assert.equal((await call("ticket", { id: t.id })).ok, false);
  let h = (await call("history")).data.entries;
  assert.deepEqual(h.slice(0, 2).map((e) => e.who + " " + e.summary), ["Aron removed Tess’s ticket from Shibuya Sky", "Mika added Tess’s ticket to Shibuya Sky"]);
  const u = await call("undo", { logId: h[0].id });
  assert.equal(u.ok, true, u.message);
  assert.equal(u.data.ticket.gone, undefined);
  assert.equal(u.data.entry.kind, "ticket");
  assert.deepEqual((await call("load")).data.tickets.map((x) => x.id), [t.id]);
  assert.equal((await call("ticket", { id: t.id })).data.data.length > 0, true);
  h = (await call("history")).data.entries;
  const redo = await call("undo", { logId: h[0].id });
  assert.equal(redo.ok, true, redo.message);
  assert.deepEqual((await call("load")).data.tickets, []);
  // An older entry for it can no longer be undone.
  h = (await call("history")).data.entries;
  assert.equal(h.find((e) => e.action === "add").canUndo, false);
});

test("undoing an add removes the picture; its data rows stay", async () => {
  const call = trip();
  const t = (await add(call)).data.ticket;
  const u = await call("undo", { logId: (await call("history")).data.entries[0].id });
  assert.equal(u.ok, true);
  assert.deepEqual((await call("load")).data.tickets, []);
  assert.equal(call.fake.tables.TicketData.length, t.chunks);
});

test("removing twice changes nothing the second time; an unknown id is refused", async () => {
  const call = trip();
  const t = (await add(call)).data.ticket;
  await call("removeTicket", { id: t.id });
  const again = await call("removeTicket", { id: t.id });
  assert.equal(again.ok, true);
  assert.equal(again.data.logId, null);
  assert.equal((await call("removeTicket", { id: "nosuchticket" })).error, "not_found");
  assert.equal((await call("ticket", { id: "nosuchticket" })).error, "not_found");
});

test("ticket is a read: no lock, no Log line, rev unchanged", async () => {
  const call = trip();
  const t = (await add(call)).data.ticket;
  const rev = (await call("rev")).rev;
  const lines = call.fake.tables.Log.length;
  const r = await call("ticket", { id: t.id });
  assert.equal(r.rev, rev);
  assert.equal(call.fake.tables.Log.length, lines);
});

test("an un-migrated Sheet: load has no tickets, the stop has empty facts, and the ticket actions say migrate", async () => {
  const call = trip({ missingTabs: ["Tickets", "TicketData"], missingColumns: ["Stops.tk_ref", "Stops.tk_name", "Stops.tk_people", "Stops.tk_seat"] });
  const load = (await call("load")).data;
  assert.equal("tickets" in load, false);
  assert.equal(load.stops.find((s) => s.id === SKY).tkRef, "");
  for (const [action, args] of [["addTicket", { ticket: pic() }], ["removeTicket", { id: "abcdefgh1" }], ["ticket", { id: "abcdefgh1" }]]) {
    const r = await call(action, args);
    assert.equal(r.error, "needs_migrate", action);
  }
  // A stop edit without facts works as before; one with facts says migrate.
  assert.equal((await call("updateStop", { id: SKY, patch: { note: "x" } })).ok, true);
  assert.equal((await call("updateStop", { id: SKY, patch: { tkRef: "R1" } })).error, "needs_migrate");
  const m = await call("migrate");
  assert.deepEqual(m.data.added.filter((a) => /^Stops\.tk_|^Tickets\.|^TicketData\./.test(a)), [
    "Stops.tk_ref", "Stops.tk_name", "Stops.tk_people", "Stops.tk_seat",
    "Tickets.id", "Tickets.stop", "Tickets.who", "Tickets.seat", "Tickets.page", "Tickets.mime", "Tickets.w", "Tickets.h", "Tickets.size", "Tickets.chunks", "Tickets.by", "Tickets.at", "Tickets.gone", "Tickets.planner_id", "Tickets.stay", "Tickets.role", "Tickets.paper",
    "TicketData.ticket", "TicketData.n", "TicketData.data",
  ]);
  assert.deepEqual((await call("migrate")).data.added, []);
  assert.deepEqual((await call("load")).data.tickets, []);
  assert.equal((await add(call)).ok, true);
});

test("the Claude connector reads the facts with the stop but no pictures, and cannot add, remove or undo one", async () => {
  const call = trip();
  await call("updateStop", { id: SKY, patch: { tkRef: "REF-0002" } });
  const t = (await add(call)).data.ticket;
  // The connector's own path (security, 2026-11-18): a phone's via is ignored.
  const claude = call.fake.claude;
  assert.equal((await claude("addTicket", { ticket: pic() })).ok, false);
  assert.equal((await claude("removeTicket", { id: t.id })).ok, false);
  assert.equal((await claude("ticket", { id: t.id })).ok, false);
  const h = (await call("history")).data.entries;
  assert.equal((await claude("undo", { logId: h[0].id })).ok, false);
  assert.equal(call.fake.tables.Tickets.length, 1);
  assert.equal(call.fake.tables.Tickets[0].gone, "");
  // Issue 18: the old one-token link works only while the owner has their own link.
  call.fake.personKey("Mika");
  const params = { t: "claude-token", as: "Mika" };
  const list = call.fake.mcp({ jsonrpc: "2.0", id: 1, method: "tools/list" }, params);
  const getTrip = list.result.tools.find((x) => x.name === "get_trip");
  assert.match(getTrip.description, /ticket/i);
  assert.match(getTrip.description, /pictures/);
  const res = call.fake.mcp({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "get_trip", arguments: {} } }, params);
  const body = JSON.parse(res.result.content[0].text);
  assert.equal(body.stops.find((s) => s.id === SKY).tkRef, "REF-0002");
  assert.equal("tickets" in body, false);
  assert.equal(JSON.stringify(body).includes(t.id), false);
});

test("pure: the limits, the base64 check and the summaries", () => {
  assert.equal(P.TICKET_LIMITS.maxChars, 450000);
  assert.equal(P.TICKET_LIMITS.maxSide, 1500);
  assert.equal(P.TICKET_LIMITS.perStop, 8);
  assert.equal(P.TICKET_LIMITS.perTrip, 120);
  assert.equal(P.TICKET_LIMITS.chunk, 45000);
  assert.equal(P.TICKET_LIMITS.fact, 60);
  assert.equal(P.validateTicket({ ...pic(), data: png() }, ["Mika"]).ok, true);
  assert.equal(P.validateTicket({ ...pic(), mime: "image/jpeg", data: jpg() }, ["Mika"]).ok, true);
  assert.equal(P.validateTicket({ ...pic(), data: "" }, ["Mika"]).ok, false);
  assert.equal(P.summarize("add", "ticket", null, { who: "", stopTitle: "Dinner" }), "added a ticket to Dinner");
  assert.equal(P.summarize("remove", "ticket", { who: "" }, { who: "", stopTitle: "Dinner", gone: true }), "removed a ticket from Dinner");
});

// ---------- the real Sheets.js helpers, over a small pretend Spreadsheet ----------

test("Sheets.js: appendObjs_ writes one block, columnValues_ and cellsAt_ read it back, deleteRowsAt_ takes runs out; migrate adds the tabs once", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const vm = require("node:vm");
  const sheets = new Map();
  const calls = { setValues: 0, deleteRows: [] };
  const make = (name, grid) => {
    const sh = { grid, maxRows: 3, maxCols: 26 };
    sh.getLastRow = () => grid.length;
    sh.getLastColumn = () => grid.reduce((n, r) => Math.max(n, r.length), 0);
    sh.getMaxRows = () => sh.maxRows;
    sh.getMaxColumns = () => sh.maxCols;
    sh.insertRowsAfter = (_r, n) => { sh.maxRows += n; };
    sh.insertColumnsAfter = (_c, n) => { sh.maxCols += n; };
    sh.setFrozenRows = () => {};
    sh.deleteRows = (at, n) => { calls.deleteRows.push([at, n]); grid.splice(at - 1, n); };
    sh.getRange = (r, c, nr = 1, nc = 1) => {
      if (r + nr - 1 > sh.maxRows) throw new Error("past the last row");
      return {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (grid[r - 1 + i] && grid[r - 1 + i][c - 1 + j] !== undefined ? grid[r - 1 + i][c - 1 + j] : ""))),
        setValues(rows) {
          calls.setValues++;
          rows.forEach((row, i) => { while (grid.length < r + i) grid.push([]); row.forEach((v, j) => { grid[r - 1 + i][c - 1 + j] = v; }); });
          return this;
        },
        setNumberFormats() { return this; },
        setNumberFormat() { return this; },
        setValue(v) { while (grid.length < r) grid.push([]); grid[r - 1][c - 1] = v; return this; },
        setFontWeight() { return this; },
      };
    };
    sheets.set(name, sh);
    return sh;
  };
  const old = {};
  for (const [tab, headers] of Object.entries(P.TABS)) if (!/^Ticket/.test(tab)) old[tab] = [tab === "Stops" ? headers.filter((h) => !/^tk_/.test(h)) : headers.slice()];
  for (const [name, grid] of Object.entries(old)) make(name, grid);
  const ss = { getSheetByName: (n) => sheets.get(n) || null, insertSheet: (n) => make(n, []) };
  const ctx = vm.createContext({ SpreadsheetApp: { getActiveSpreadsheet: () => ss } });
  for (const f of ["Pure.js", "Sheets.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "backend", f), "utf8"), ctx, { filename: f });
  const added = Array.from(ctx.ensureColumns_());
  assert.deepEqual(added, [...["tk_ref", "tk_name", "tk_people", "tk_seat", "tk_later", "tk_how", "tk_manage"].map((h) => "Stops." + h), ...P.TABS.Tickets.map((h) => "Tickets." + h), ...P.TABS.TicketData.map((h) => "TicketData." + h)]);
  assert.deepEqual(Array.from(ctx.ensureColumns_()), []);
  assert.deepEqual(sheets.get("TicketData").grid[0], ["ticket", "n", "data"]);

  const rows = [0, 1, 2, 3, 4].map((i) => ({ ticket: i < 3 ? "aaaaaaaa" : "bbbbbbbb", n: String(i < 3 ? i : i - 3), data: i === 1 ? "+abc" : "d" + i }));
  ctx.appendObjs_("TicketData", rows);
  assert.equal(calls.setValues, 1, "one block");
  assert.deepEqual(Array.from(ctx.columnValues_("TicketData", "ticket")), ["aaaaaaaa", "aaaaaaaa", "aaaaaaaa", "bbbbbbbb", "bbbbbbbb"]);
  // A chunk starting + is kept escaped in the cell and read back as it was.
  assert.equal(sheets.get("TicketData").grid[2][2], "'+abc");
  assert.deepEqual(Array.from(ctx.cellsAt_("TicketData", "data", [2, 3, 4])), ["d0", "+abc", "d2"]);
  ctx.deleteRowsAt_("TicketData", [2, 3, 4, 6]);
  assert.deepEqual(calls.deleteRows, [[6, 1], [2, 3]]);
  assert.deepEqual(Array.from(ctx.columnValues_("TicketData", "ticket")), ["bbbbbbbb"]);
  const saved = ctx.appendObj_("Tickets", { id: "testpicture1", seat: "+5" }, true);
  assert.deepEqual([saved.id, saved.seat, saved.gone], ["testpicture1", "+5", ""]);
});

// ---------- who is calling (security, 2026-11-18) ----------

test("under a personal key the picture is the key's person's, whatever actor the phone sends", async () => {
  const call = trip();
  const key = call.fake.personKey("Aron");
  const r = await call.fake({ key, actor: "Mika", action: "addTicket", args: { ticket: pic() } });
  assert.equal(r.ok, true, r.message);
  assert.equal(r.data.ticket.by, "Aron");
  const rm = await call.fake({ key, actor: "Tess", action: "removeTicket", args: { id: r.data.ticket.id } });
  assert.equal(rm.ok, true);
  const h = (await call.fake({ key, action: "history", args: {} })).data.entries;
  assert.deepEqual(h.slice(0, 2).map((e) => e.who), ["Aron", "Aron"]);
  const u = await call.fake({ key, actor: "Mika", action: "undo", args: { logId: h[0].id } });
  assert.equal(u.ok, true);
  assert.equal(call.fake.tables.Log[call.fake.tables.Log.length - 1].who, "Aron");
});

test("the check key may not add, remove, undo or read a picture; its load has no booking ref or name", async () => {
  const call = trip();
  await call("updateStop", { id: SKY, patch: { tkRef: "REF-0009", tkName: "MIKA", tkHow: "Use the gate", tkManage: "https://example.test/manage", tkPeople: "3", tkSeat: "Car 7" } });
  const t = (await add(call)).data.ticket;
  const check = (action, args) => call.fake({ key: call.fake.CHECK_KEY, action, args });
  for (const [action, args] of [["addTicket", { ticket: pic() }], ["removeTicket", { id: t.id }], ["ticket", { id: t.id }], ["undo", { logId: 1 }]]) {
    const r = await check(action, args);
    assert.equal(r.ok, false, action);
    assert.equal(r.error, "bad_input", action);
  }
  assert.equal(call.fake.tables.Tickets.length, 1);
  assert.equal(call.fake.tables.Tickets[0].gone, "");
  const sky = (await check("load", {})).data.stops.find((s) => s.id === SKY);
  assert.deepEqual([sky.tkRef, sky.tkName, sky.tkPeople, sky.tkSeat], ["", "", "3", "Car 7"]);
  assert.deepEqual([sky.tkHow, sky.tkManage], ["", ""]);
  // A person’s load has them.
  const mine = (await call.fake({ key: call.fake.personKey("Mika"), action: "load", args: {} })).data.stops.find((s) => s.id === SKY);
  assert.deepEqual([mine.tkHow, mine.tkManage], ["Use the gate", "https://example.test/manage"]);
  assert.deepEqual([mine.tkRef, mine.tkName], ["REF-0009", "MIKA"]);
});

test("under the shared key the ticket actions work as before (until it is retired)", async () => {
  const call = trip();
  const r = await call("addTicket", { ticket: pic() }, "Tess");
  assert.equal(r.ok, true);
  assert.equal(r.data.ticket.by, "Tess");
  assert.equal((await call("ticket", { id: r.data.ticket.id })).ok, true);
});

// ---------- fix round 1 ----------

test("I5: a resend without the picture's data answers the first add (and its log id); one that never landed says so", async () => {
  const call = trip();
  const t = pic();
  const first = await call("addTicket", { ticket: t });
  const meta = { ...t };
  delete meta.data;
  const again = await call("addTicket", { ticket: meta });
  assert.equal(again.ok, true, again.message);
  assert.equal(again.data.logId, first.data.logId);
  assert.deepEqual(again.data.ticket, first.data.ticket);
  const never = await call("addTicket", { ticket: { ...meta, id: tid() } });
  assert.equal(never.ok, false);
  assert.equal(never.error, "not_found");
  assert.equal(call.fake.tables.Tickets.length, 1);
  // A bad id is still refused before anything is looked up.
  assert.equal((await call("addTicket", { ticket: { ...meta, id: "x" } })).error, "bad_input");
});

test("minor 6: pictures on a removed stop are left out of load and do not count toward the limits; putting the stop back brings them back", async () => {
  const call = trip();
  for (let i = 0; i < 8; i++) assert.equal((await add(call, { stop: LUNCH, page: i + 1 })).ok, true);
  await call("deleteStop", { id: LUNCH });
  assert.deepEqual((await call("load")).data.tickets, []);
  // The trip's 120: 112 more by hand on a live stop, then one more through the app still fits.
  for (let i = 0; i < 111; i++) call.fake.tables.Tickets.push({ id: "hand" + String(i).padStart(6, "0"), stop: SKY + "x" + (i % 20), who: "", seat: "", page: "1", mime: "image/png", w: "1", h: "1", size: "4", chunks: "1", by: "Mika", at: "2037-12-01T00:00:00.000Z", gone: "" });
  assert.equal((await add(call)).ok, true, "the removed stop's 8 do not count");
  await call("restoreStop", { id: LUNCH });
  assert.equal((await call("load")).data.tickets.filter((t) => t.stop === LUNCH).length, 8);
});

// ---------- a ticket on a stay (its booking, S2 鍵札) ----------

const STAY = "planstay0001"; // Asakusa hotel, nights of Dec 10 to 12
const STAY2 = "planstay0002";
const stayPic = (over = {}) => pic({ stop: undefined, stay: STAY, ...over });
const addStay = (call, over = {}, actor) => call("addTicket", { ticket: stayPic(over) }, actor);

test("a stay carries its booking's four facts through saveStay (merge), load, History and undo", async () => {
  const call = trip();
  const r = await call("saveStay", { stay: { id: STAY, tkRef: "TSB-4827-KQ", tkName: "M. EXAMPLE", tkPeople: "3", tkRoom: "Tatami room for 3" }, merge: true });
  assert.equal(r.ok, true, r.message);
  assert.deepEqual([r.data.stay.tkRef, r.data.stay.tkName, r.data.stay.tkPeople, r.data.stay.tkRoom], ["TSB-4827-KQ", "M. EXAMPLE", "3", "Tatami room for 3"]);
  // Only the patch is written: the name, address and nights are as they were.
  const row = call.fake.tables.Stays.find((s) => s.id === STAY);
  assert.equal(row.name, "Asakusa hotel");
  assert.equal(row.tk_room, "Tatami room for 3");
  const sy = (await call("load")).data.stays.find((s) => s.id === STAY);
  assert.equal(sy.tkRef, "TSB-4827-KQ");
  assert.equal(sy.addressJp, "東京都台東区浅草1-1-1");
  const h = (await call("history")).data.entries;
  assert.equal(h[0].summary, "changed the stay Asakusa hotel: ticket");
  assert.equal(JSON.stringify(h[0].summary).includes("TSB"), false);
  const u = await call("undo", { logId: h[0].id });
  assert.equal(u.ok, true, u.message);
  assert.deepEqual([u.data.stay.tkRef, u.data.stay.tkRoom], ["", ""]);
  // Over 60 letters is refused with the booking's sentence.
  const long = await call("saveStay", { stay: { id: STAY, tkRoom: "x".repeat(61) }, merge: true });
  assert.equal(long.error, "bad_input");
  assert.equal(long.message, "Keep each booking detail under 60 letters.");
});

test("before migrate: a stay's booking is refused with needs_migrate, never dropped; other stay edits still work", async () => {
  const call = trip({ missingColumns: ["Stays.tk_ref", "Stays.tk_name", "Stays.tk_people", "Stays.tk_room", "Tickets.stay"] });
  for (const f of ["tkRef", "tkName", "tkPeople", "tkRoom"]) {
    const r = await call("saveStay", { stay: { id: STAY, [f]: "x" }, merge: true });
    assert.equal(r.error, "needs_migrate", f);
  }
  assert.equal((await call("saveStay", { stay: { id: STAY, note: "late" }, merge: true })).ok, true);
  // A picture on a stay needs the Tickets.stay column; a stop's still goes in, and load still shows it.
  assert.equal((await addStay(call)).error, "needs_migrate");
  const onStop = await add(call);
  assert.equal(onStop.ok, true, onStop.message);
  const load = (await call("load")).data;
  assert.deepEqual(load.tickets.map((t) => t.id), [onStop.data.ticket.id]);
  assert.equal("stay" in load.tickets[0], false);
  const m = await call("migrate");
  assert.deepEqual(m.data.added, ["Stays.tk_ref", "Stays.tk_name", "Stays.tk_people", "Stays.tk_room", "Tickets.stay"]);
  assert.equal((await addStay(call)).ok, true);
  assert.equal((await call("saveStay", { stay: { id: STAY, tkRoom: "Tatami" }, merge: true })).ok, true);
});

test("addTicket on a stay: written with stay set and stop empty; History names the stay; load lists it with stay", async () => {
  const call = trip();
  const r = await addStay(call, { who: "Aron" });
  assert.equal(r.ok, true, r.message);
  assert.equal(r.data.ticket.stay, STAY);
  assert.equal(r.data.ticket.stop, "");
  const row = call.fake.tables.Tickets[0];
  assert.equal(row.stay, STAY);
  assert.equal(row.stop, "");
  const load = (await call("load")).data;
  assert.equal(load.tickets[0].stay, STAY);
  const h = (await call("history")).data.entries;
  assert.equal(h[0].summary, "added Aron’s ticket to Asakusa hotel");
  const plain = await addStay(call, { page: 2 });
  assert.equal(plain.ok, true);
  assert.equal((await call("history")).data.entries[0].summary, "added a ticket to Asakusa hotel");
  // A stop's picture never carries stay.
  const s = await add(call);
  assert.equal("stay" in s.data.ticket, false);
  // A picture naming both, or neither, is refused.
  assert.equal((await call("addTicket", { ticket: pic({ stay: STAY }) })).error, "bad_input");
  assert.equal((await call("addTicket", { ticket: pic({ stop: undefined }) })).error, "bad_input");
});

test("a stay: unknown or removed is not_found; 8 pictures at most per stay; the trip's 120 is shared with stops", async () => {
  const call = trip();
  const none = await addStay(call, { stay: "planstay9999" });
  assert.equal(none.error, "not_found");
  assert.equal(none.message, "That stay isn’t there any more.");
  for (let i = 0; i < 8; i++) assert.equal((await addStay(call, { page: i + 1 })).ok, true);
  const ninth = await addStay(call);
  assert.equal(ninth.error, "bad_input");
  assert.equal(ninth.message, "A stay can hold at most 8 ticket pictures.");
  // The stay's 8 do not use up a stop's 8, nor another stay's.
  assert.equal((await add(call)).ok, true);
  assert.equal((await addStay(call, { stay: STAY2 })).ok, true);
  // The trip's 120 counts stays too: 110 on stops by hand makes 120 in all.
  for (let i = 0; i < 110; i++) call.fake.tables.Tickets.push({ id: "hand" + String(i).padStart(6, "0"), stop: SKY + "x" + (i % 20), who: "", seat: "", page: "1", mime: "image/png", w: "1", h: "1", size: "4", chunks: "1", by: "Mika", at: "2037-12-01T00:00:00.000Z", gone: "", stay: "" });
  const full = await addStay(call, { stay: STAY2 });
  assert.equal(full.message, "The trip can hold at most 120 ticket pictures.");
  await call("deleteStay", { id: STAY2 });
  assert.equal((await addStay(call, { stay: STAY2 })).error, "not_found");
});

test("a removed stay's pictures neither show nor count; putting it back brings them back", async () => {
  const call = trip();
  for (let i = 0; i < 3; i++) assert.equal((await addStay(call, { page: i + 1 })).ok, true);
  await call("deleteStay", { id: STAY });
  assert.deepEqual((await call("load")).data.tickets, []);
  for (let i = 0; i < 117; i++) call.fake.tables.Tickets.push({ id: "hand" + String(i).padStart(6, "0"), stop: SKY + "x" + (i % 20), who: "", seat: "", page: "1", mime: "image/png", w: "1", h: "1", size: "4", chunks: "1", by: "Mika", at: "2037-12-01T00:00:00.000Z", gone: "", stay: "" });
  assert.equal((await add(call)).ok, true, "the removed stay's 3 do not count");
  await call("restoreStay", { id: STAY });
  assert.equal((await call("load")).data.tickets.filter((t) => t.stay === STAY).length, 3);
});

test("remove and undo a stay's picture: the History sentences, and the per-stay limit when one comes back", async () => {
  const call = trip();
  const t = (await addStay(call, { who: "Mika" })).data.ticket;
  const rm = await call("removeTicket", { id: t.id });
  assert.equal(rm.ok, true);
  let h = (await call("history")).data.entries;
  assert.equal(h[0].summary, "removed Mika’s ticket from Asakusa hotel");
  // Fill the stay while that one is removed; undoing the remove is then refused.
  for (let i = 0; i < 8; i++) assert.equal((await addStay(call, { page: i + 1 })).ok, true);
  const refused = await call("undo", { logId: h[0].id });
  assert.equal(refused.ok, false);
  assert.equal(refused.message, "A stay can hold at most 8 ticket pictures.");
  // Make room, then undo: it comes back on the stay, and History says so.
  const last = call.fake.tables.Tickets[call.fake.tables.Tickets.length - 1];
  assert.equal((await call("removeTicket", { id: last.id })).ok, true);
  h = (await call("history")).data.entries;
  const back = await call("undo", { logId: h.find((e) => e.ref === t.id && e.summary.startsWith("removed")).id });
  assert.equal(back.ok, true, back.message);
  assert.equal(back.data.ticket.stay, STAY);
  assert.equal(back.data.entry.summary, "undid: removed Mika’s ticket from Asakusa hotel");
});

test("the check key reads no booking ref or name on a stay; the connector cannot add a picture to a stay", async () => {
  const call = trip();
  await call("saveStay", { stay: { id: STAY, tkRef: "TSB-4827-KQ", tkName: "M. EXAMPLE", tkPeople: "3", tkRoom: "Tatami" }, merge: true });
  const sy = (await call.fake({ key: call.fake.CHECK_KEY, action: "load", args: {} })).data.stays.find((s) => s.id === STAY);
  assert.deepEqual([sy.tkRef, sy.tkName, sy.tkPeople, sy.tkRoom], ["", "", "3", "Tatami"]);
  const mine = (await call.fake({ key: call.fake.personKey("Mika"), action: "load", args: {} })).data.stays.find((s) => s.id === STAY);
  assert.deepEqual([mine.tkRef, mine.tkName], ["TSB-4827-KQ", "M. EXAMPLE"]);
  const viaClaude = await call.fake.claude("addTicket", { ticket: stayPic() });
  assert.equal(viaClaude.ok, false);
  assert.equal(call.fake.tables.Tickets.length, 0);
});

test("from the list (auto-add) on a stay: the tie is kept and a second of the same line is refused", async () => {
  const call = trip();
  const owner = (over) => call.fake({ key: call.fake.personKey("Mika"), action: "addTicket", args: { ticket: stayPic(over) } });
  const first = await owner({ from: "T014:abc" });
  assert.equal(first.ok, true, first.message);
  assert.equal(first.data.ticket.from, "T014:abc");
  assert.equal(first.data.ticket.stay, STAY);
  const twice = await owner({ from: "T014:abc" });
  assert.equal(twice.message, "That ticket from the list is already on this stop.");
});

// ---------- a picture is a ticket or a booking (version 50, 1A) ----------

test("validateTicket: role is a ticket (\"\", undefined, null) or a booking; anything else is refused; a stay's picture is never marked", () => {
  const ok = (over) => P.validateTicket({ ...pic(), ...over }, ["Mika"]);
  assert.equal(ok({}).value.role, "");
  assert.equal(ok({ role: undefined }).value.role, "");
  assert.equal(ok({ role: null }).value.role, "");
  assert.equal(ok({ role: "" }).value.role, "");
  assert.equal(ok({ role: "booking" }).value.role, "booking");
  for (const bad of ["ticket", "Booking", " booking", 1, true, {}, []]) {
    const r = ok({ role: bad });
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.equal(r.message, "That picture’s kind didn’t come through properly.");
  }
  assert.equal(ok({ stop: undefined, stay: STAY, role: "booking" }).value.role, "", "a stay's picture is its booking already");
});

test("addTicket stores a booking and load carries it; a plain picture reads as before", async () => {
  const call = trip();
  const b = await add(call, { role: "booking" });
  assert.equal(b.ok, true, b.message);
  assert.equal(b.data.ticket.role, "booking");
  const row = call.fake.tables.Tickets.find((r) => r.id === b.data.ticket.id);
  assert.equal(row.role, "booking");
  const t = await add(call, { page: 2 });
  assert.equal("role" in t.data.ticket, false, "a ticket has no role field");
  assert.equal(call.fake.tables.Tickets.find((r) => r.id === t.data.ticket.id).role, "");
  const load = (await call("load")).data;
  assert.deepEqual(load.tickets.map((x) => x.role || ""), ["booking", ""]);
  // On a stay the role is dropped.
  const st = await addStay(call, { role: "booking" });
  assert.equal(st.ok, true, st.message);
  assert.equal("role" in st.data.ticket, false);
  // A bad role is refused and nothing is written.
  const rows = call.fake.tables.Tickets.length;
  assert.equal((await add(call, { role: "receipt" })).error, "bad_input");
  assert.equal(call.fake.tables.Tickets.length, rows);
});

test("before migrate adds the role column: a booking add says needs_migrate, a plain add still works, setTicketRole says migrate", async () => {
  const call = trip({ missingColumns: ["Tickets.role"] });
  const b = await add(call, { role: "booking" });
  assert.equal(b.error, "needs_migrate");
  assert.equal(call.fake.tables.Tickets.length, 0, "nothing written");
  const t = await add(call);
  assert.equal(t.ok, true, t.message);
  assert.equal((await call("setTicketRole", { id: t.data.ticket.id, role: "booking" })).error, "needs_migrate");
  const m = await call("migrate");
  assert.deepEqual(m.data.added, ["Tickets.role"]);
  assert.equal((await add(call, { role: "booking" })).ok, true);
});

test("setTicketRole: marks a booking and back, logs an edit with its sentence, bumps rev; the same role again changes nothing", async () => {
  const call = trip();
  const t = (await add(call, { stop: LUNCH, page: 1 })).data.ticket;
  const rev = (await call("rev")).rev;
  const r = await call("setTicketRole", { id: t.id, role: "booking" }, "Aron");
  assert.equal(r.ok, true, r.message);
  assert.equal(r.data.ticket.role, "booking");
  assert.equal(typeof r.data.logId, "number");
  assert.notEqual(r.rev, rev, "rev bumped");
  assert.equal(call.fake.tables.Tickets[0].role, "booking");
  let h = (await call("history")).data.entries;
  assert.equal(h[0].who + " " + h[0].summary, "Aron made a booking: page 1, Lunch in Harajuku");
  assert.equal(h[0].action, "edit");
  const line = ticketLines(call).at(-1);
  assert.equal(JSON.parse(line.before).role, undefined);
  assert.equal(JSON.parse(line.after).role, "booking");
  // Again: nothing written, no line, rev unchanged.
  const lines = ticketLines(call).length;
  const same = await call("setTicketRole", { id: t.id, role: "booking" });
  assert.equal(same.ok, true);
  assert.equal(same.data.logId, null);
  assert.equal(same.rev, r.rev);
  assert.equal(ticketLines(call).length, lines);
  // Back to a ticket.
  const back = await call("setTicketRole", { id: t.id, role: "" });
  assert.equal(back.ok, true);
  assert.equal("role" in back.data.ticket, false);
  h = (await call("history")).data.entries;
  assert.equal(h[0].summary, "made a ticket: page 1, Lunch in Harajuku");
  assert.equal((await call("load")).data.tickets[0].role, undefined);
});

test("setTicketRole refuses: a bad role, a removed or unknown picture, a stay's picture, the connector", async () => {
  const call = trip();
  const t = (await add(call)).data.ticket;
  assert.equal((await call("setTicketRole", { id: t.id, role: "ticket" })).error, "bad_input");
  assert.equal((await call("setTicketRole", { id: "nosuchticket", role: "booking" })).error, "not_found");
  const st = (await addStay(call)).data.ticket;
  const onStay = await call("setTicketRole", { id: st.id, role: "booking" });
  assert.equal(onStay.error, "bad_input");
  assert.equal(call.fake.tables.Tickets.find((r) => r.id === st.id).role, "");
  assert.equal((await call.fake.claude("setTicketRole", { id: t.id, role: "booking" })).ok, false);
  assert.equal(call.fake.tables.Tickets.find((r) => r.id === t.id).role, "");
  await call("removeTicket", { id: t.id });
  const gone = await call("setTicketRole", { id: t.id, role: "booking" });
  assert.equal(gone.error, "not_found");
  assert.equal(gone.message, "That ticket picture isn’t there any more.");
});

test("undo of a role change puts the kind back and leaves the picture where it was; undoing that undo marks it again", async () => {
  const call = trip();
  const t = (await add(call, { stop: LUNCH })).data.ticket;
  await call("setTicketRole", { id: t.id, role: "booking" });
  let h = (await call("history")).data.entries;
  const u = await call("undo", { logId: h[0].id });
  assert.equal(u.ok, true, u.message);
  assert.equal("role" in u.data.ticket, false);
  assert.equal(u.data.ticket.gone, undefined, "not removed");
  assert.equal(call.fake.tables.Tickets[0].role, "");
  assert.equal(call.fake.tables.Tickets[0].gone, "");
  h = (await call("history")).data.entries;
  assert.equal(h[0].summary, "undid: made a booking: page 1, Lunch in Harajuku");
  const redo = await call("undo", { logId: h[0].id });
  assert.equal(redo.ok, true, redo.message);
  assert.equal(redo.data.ticket.role, "booking");
  assert.equal(call.fake.tables.Tickets[0].gone, "");
  // Undo of an add and of a remove: as before, the kind untouched.
  const t2 = (await add(call, { stop: LUNCH, page: 2, role: "booking" })).data.ticket;
  await call("removeTicket", { id: t2.id });
  h = (await call("history")).data.entries;
  const back = await call("undo", { logId: h[0].id });
  assert.equal(back.ok, true, back.message);
  assert.equal(back.data.ticket.role, "booking");
  assert.equal(back.data.ticket.gone, undefined);
  const t3 = (await add(call, { stop: LUNCH, page: 3, role: "booking" })).data.ticket;
  h = (await call("history")).data.entries;
  const unadd = await call("undo", { logId: h[0].id });
  assert.equal(unadd.ok, true);
  assert.equal(unadd.data.ticket.gone, true);
  assert.equal(unadd.data.ticket.role, "booking");
  void t3;
});

test("a booking page counts toward a stop's eight pictures as a ticket does", async () => {
  const call = trip();
  for (let i = 1; i <= 8; i++) assert.equal((await add(call, { page: i, role: i % 2 ? "booking" : "" })).ok, true);
  assert.equal((await add(call, { page: 8, role: "booking" })).error, "bad_input");
});

test("a real ticket still to come: set, cleared and loaded; History names it; a bad one refused; before migrate a value says migrate, an empty one saves", async () => {
  const call = trip();
  const r = await call("updateStop", { id: SKY, patch: { tkLater: "boarding" } });
  assert.equal(r.ok, true, r.message);
  assert.equal(r.data.stop.tkLater, "boarding");
  assert.equal(call.fake.tables.Stops.find((s) => s.id === SKY).tk_later, "boarding");
  assert.equal((await call("load")).data.stops.find((s) => s.id === SKY).tkLater, "boarding");
  assert.equal((await call("history")).data.entries[0].summary, "changed Shibuya Sky: ticket to come");
  assert.equal((await call("updateStop", { id: SKY, patch: { tkLater: "soon" } })).error, "bad_input");
  assert.equal((await call("updateStop", { id: SKY, patch: { tkLater: "" } })).data.stop.tkLater, "");
  const old = trip({ missingColumns: ["Stops.tk_later"] });
  assert.equal((await old("updateStop", { id: SKY, patch: { tkLater: "later" } })).error, "needs_migrate");
  assert.equal((await old("updateStop", { id: SKY, patch: { tkLater: "", note: "x" } })).ok, true, "empty saves as before");
  assert.deepEqual((await old("migrate")).data.added, ["Stops.tk_later"]);
  assert.equal((await old("updateStop", { id: SKY, patch: { tkLater: "later" } })).ok, true);
});

test("a boarding time (#140): saved, loaded and refused on a Sheet without Stops.boards until migrate", async () => {
  const call = trip();
  const r = await call("updateStop", { id: SKY, patch: { tkLater: "boarding", boards: "09:20" } });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.stop.boards, "09:20");
  assert.equal(call.fake.tables.Stops.find((s) => s.id === SKY).boards, "09:20");
  assert.equal((await call("load")).data.stops.find((s) => s.id === SKY).boards, "09:20");
  assert.equal((await call("updateStop", { id: SKY, patch: { boards: "soon" } })).error, "bad_input");
  assert.equal((await call("updateStop", { id: SKY, patch: { boards: "" } })).data.stop.boards, "");
  const old = trip({ missingColumns: ["Stops.boards"] });
  assert.equal((await old("updateStop", { id: SKY, patch: { boards: "09:20" } })).error, "needs_migrate");
  assert.equal((await old("updateStop", { id: SKY, patch: { tkLater: "boarding", note: "x" } })).ok, true, "without a time it saves as before");
  assert.equal((await old("load")).data.stops.find((s) => s.id === SKY).boards, "", "loads with no boarding time");
  assert.deepEqual((await old("migrate")).data.added, ["Stops.boards"]);
  assert.equal((await old("updateStop", { id: SKY, patch: { boards: "09:20" } })).ok, true);
});

// ---------- issue #94: papers for the whole trip (insurance, eSIM, rail pass, passport copy) ----------

const PAPER = "paper0000001";
const paper = (over = {}) => ({ id: PAPER, kind: "esim", title: "eSIM", note: "Scan it when we land", ...over });
const paperPic = (over = {}) => pic({ stop: undefined, paper: PAPER, ...over });
const addPaperPic = (call, over = {}, actor) => call("addTicket", { ticket: paperPic(over) }, actor);

test("#94: addPaper, updatePaper, removePaper: load sends the live ones; History's sentences; undo brings a removed one back", async () => {
  const call = trip();
  assert.deepEqual((await call("load")).data.papers, [], "the tab is there, empty");
  const a = await call("addPaper", { paper: paper() });
  assert.equal(a.ok, true, a.message);
  assert.deepEqual({ ...a.data.paper, addedAt: "" }, { id: PAPER, kind: "esim", title: "eSIM", note: "Scan it when we land", addedBy: "Mika", addedAt: "", deleted: false });
  assert.equal(call.fake.tables.Papers[0].added_by, "Mika");
  // The same id again answers the first add.
  assert.equal((await call("addPaper", { paper: paper() })).data.logId, a.data.logId);
  assert.equal(call.fake.tables.Papers.length, 1);
  const u = await call("updatePaper", { id: PAPER, patch: { note: "Needs Wi-Fi once" } });
  assert.equal(u.ok, true, u.message);
  assert.equal(u.data.paper.note, "Needs Wi-Fi once");
  assert.equal(u.data.paper.title, "eSIM", "only the patch changes");
  const rm = await call("removePaper", { id: PAPER });
  assert.equal(rm.ok, true);
  assert.equal(rm.data.paper.deleted, true);
  assert.deepEqual((await call("load")).data.papers, [], "a removed paper is not sent");
  const h = (await call("history")).data.entries;
  assert.deepEqual(h.slice(0, 3).map((e) => e.summary), ["removed a paper: eSIM", "changed a paper: eSIM", "added a paper: eSIM"]);
  const back = await call("undo", { logId: h[0].id, papers: true });
  assert.equal(back.ok, true, back.message);
  assert.equal(back.data.paper.deleted, false);
  assert.deepEqual((await call("load")).data.papers.map((p) => p.id), [PAPER]);
  // Editing a removed one, or one never added, is refused.
  await call("removePaper", { id: PAPER });
  assert.equal((await call("updatePaper", { id: PAPER, patch: { note: "x" } })).error, "bad_input");
  assert.equal((await call("updatePaper", { id: "paper9999999", patch: { note: "x" } })).error, "not_found");
});

test("#94: a paper's kind, name and note are checked; the note is one line", async () => {
  const call = trip();
  const bad = async (over, msg) => {
    const r = await call("addPaper", { paper: paper(over) });
    assert.equal(r.error, "bad_input", JSON.stringify(over));
    if (msg) assert.equal(r.message, msg);
  };
  await bad({ kind: "visa" }, "Pick what kind of paper it is.");
  await bad({ title: "  " }, "Give the paper a name.");
  await bad({ title: "x".repeat(61) }, "Keep the name under 60 letters.");
  await bad({ note: "x".repeat(141) }, "Keep the note under 140 letters.");
  await bad({ id: "a b" });
  for (const kind of ["insurance", "esim", "pass", "passport", "other"]) assert.equal((await call("addPaper", { paper: paper({ id: "paper" + kind.padEnd(8, "0"), kind }) })).ok, true, kind);
  const r = await call("addPaper", { paper: paper({ id: "paperlines01", note: "Policy 12\nCall +81 3" }) });
  assert.equal(r.data.paper.note, "Policy 12 Call +81 3");
  // A note that looks like a formula is kept as typed.
  assert.equal((await call("addPaper", { paper: paper({ id: "paperformula", note: "=1+1" }) })).data.paper.note, "=1+1");
});

test("#94: a picture on a paper: written with paper set; never a booking; exactly one of stop, stay and paper; History names the paper", async () => {
  const call = trip();
  await call("addPaper", { paper: paper() });
  const r = await addPaperPic(call, { who: "Aron", role: "booking" });
  assert.equal(r.ok, true, r.message);
  assert.deepEqual([r.data.ticket.paper, r.data.ticket.stop, "role" in r.data.ticket, "stay" in r.data.ticket], [PAPER, "", false, false]);
  assert.equal(call.fake.tables.Tickets[0].paper, PAPER);
  assert.equal((await call("load")).data.tickets[0].paper, PAPER);
  assert.equal((await call("history")).data.entries[0].summary, "added Aron’s picture to eSIM", "a paper's picture is a picture, not a ticket");
  // A stop's picture never carries paper.
  assert.equal("paper" in (await add(call)).data.ticket, false);
  // Two of the three, or a bad id, refused.
  assert.equal((await call("addTicket", { ticket: paperPic({ stop: SKY }) })).error, "bad_input");
  assert.equal((await call("addTicket", { ticket: paperPic({ stay: STAY }) })).error, "bad_input");
  assert.equal((await call("addTicket", { ticket: paperPic({ paper: "x y" }) })).error, "bad_input");
  assert.equal(P.validateTicket({ ...paperPic(), role: "booking" }, ["Mika"]).value.role, "");
  // Marking it a booking is refused.
  assert.equal((await call("setTicketRole", { id: r.data.ticket.id, role: "booking" })).error, "bad_input");
  // An unknown or removed paper is not_found.
  assert.equal((await addPaperPic(call, { paper: "paper9999999" })).message, "That paper isn’t there any more.");
});

test("#94: at most 8 pictures a paper; a removed paper's pictures neither show nor count; remove and undo of one", async () => {
  const call = trip();
  await call("addPaper", { paper: paper() });
  for (let i = 0; i < 8; i++) assert.equal((await addPaperPic(call, { page: i + 1 })).ok, true);
  const ninth = await addPaperPic(call);
  assert.equal(ninth.message, "A paper can hold at most 8 pictures.");
  assert.equal((await add(call)).ok, true, "a stop's 8 are its own");
  // Remove one and undo: History names the paper.
  const one = call.fake.tables.Tickets[0].id;
  assert.equal((await call("removeTicket", { id: one })).ok, true);
  let h = (await call("history")).data.entries;
  assert.equal(h[0].summary, "removed a picture from eSIM");
  assert.equal((await call("undo", { logId: h[0].id })).data.ticket.paper, PAPER);
  // The paper removed: its pictures go with it, and come back with it.
  await call("removePaper", { id: PAPER });
  assert.deepEqual((await call("load")).data.tickets.filter((t) => t.paper).length, 0);
  for (let i = 0; i < 111; i++) call.fake.tables.Tickets.push({ id: "hand" + String(i).padStart(6, "0"), stop: SKY + "x" + (i % 20), who: "", seat: "", page: "1", mime: "image/png", w: "1", h: "1", size: "4", chunks: "1", by: "Mika", at: "2037-12-01T00:00:00.000Z", gone: "", stay: "", paper: "" });
  assert.equal((await add(call, { stop: LUNCH })).ok, true, "the removed paper's 8 do not count toward the trip's 120");
  // Putting it back would make 121: refused, nothing changes.
  h = (await call("history")).data.entries;
  const rmLine = h.find((e) => e.summary === "removed a paper: eSIM").id;
  const over = await call("undo", { logId: rmLine, papers: true });
  assert.equal(over.ok, false);
  assert.equal(over.message, "The trip can hold at most 120 ticket pictures.");
  assert.equal(call.fake.tables.Papers[0].deleted_at !== "", true, "still removed");
  // One fewer elsewhere: exactly 120 fits.
  call.fake.tables.Tickets.find((r) => r.id === "hand000000").gone = "yes";
  assert.equal((await call("undo", { logId: rmLine, papers: true })).ok, true);
  assert.equal((await call("load")).data.tickets.filter((t) => t.paper === PAPER).length, 8);
});

test("#94: before migrate: no papers in load; addPaper and a picture on a paper say needs_migrate; migrate makes the tab and the column", async () => {
  const call = trip({ missingTabs: ["Papers"], missingColumns: ["Tickets.paper"] });
  const load = (await call("load")).data;
  assert.equal("papers" in load, false);
  assert.equal((await call("addPaper", { paper: paper() })).error, "needs_migrate");
  assert.equal((await addPaperPic(call)).error, "needs_migrate");
  assert.equal((await add(call)).ok, true, "a stop's picture still goes in");
  const m = await call("migrate");
  assert.deepEqual(m.data.added, ["Tickets.paper", ...P.TABS.Papers.map((h) => "Papers." + h)]);
  assert.equal((await call("addPaper", { paper: paper() })).ok, true);
  assert.equal((await addPaperPic(call)).ok, true);
});

test("#94: the connector cannot add, change or remove a paper; the check key may not either", async () => {
  const call = trip();
  for (const [action, args] of [["addPaper", { paper: paper() }], ["updatePaper", { id: PAPER, patch: { note: "x" } }], ["removePaper", { id: PAPER }]]) {
    assert.equal((await call.fake.claude(action, args)).ok, false, action);
    assert.equal((await call.fake({ key: call.fake.CHECK_KEY, action, args })).ok, false, action);
  }
  assert.equal((call.fake.tables.Papers || []).length, 0);
  // The check key reads a paper's name but never its note.
  await call("addPaper", { paper: paper({ note: "Policy TEST-2048" }) });
  const seen = (await call.fake({ key: call.fake.CHECK_KEY, action: "load", args: {} })).data.papers[0];
  assert.deepEqual([seen.title, seen.note], ["eSIM", ""]);
});

test("#94 fix 1: a paper typed into the Sheet with a short id can still take a picture and be changed", async () => {
  const call = trip();
  call.fake.tables.Papers.push({ id: "p1", kind: "esim", title: "eSIM", note: "", added_by: "Mika", added_at: "", deleted_at: "" });
  const r = await addPaperPic(call, { paper: "p1" });
  assert.equal(r.ok, true, r.message);
  assert.equal(r.data.ticket.paper, "p1");
  assert.equal((await call("updatePaper", { id: "p1", patch: { note: "typed" } })).ok, true);
  // Still refused: an id with odd letters.
  assert.equal((await addPaperPic(call, { paper: "p 1" })).error, "bad_input");
});

test("#94 fix 1: an old phone (no papers flag) is not offered, and cannot run, the undo of a paper's line; other lines as before", async () => {
  const call = trip();
  await call("addPaper", { paper: paper() });
  await call("updateStop", { id: SKY, patch: { note: "x" } });
  const old = (await call("history")).data.entries;
  assert.deepEqual(old.slice(0, 2).map((e) => [e.kind, e.canUndo]), [["stop", true], ["paper", false]]);
  const refused = await call("undo", { logId: old.find((e) => e.kind === "paper").id });
  assert.equal(refused.ok, false);
  assert.equal(refused.error, "bad_input");
  assert.equal(refused.message, "Open MAT again to undo that one.");
  assert.equal(call.fake.tables.Papers.length, 1, "nothing undone");
  const now = (await call("history", { papers: true })).data.entries;
  assert.equal(now.find((e) => e.kind === "paper").canUndo, true);
  assert.equal((await call("undo", { logId: now.find((e) => e.kind === "paper").id, papers: true })).ok, true);
});

test("writes wait for each ticket detail column and migrate adds both", async () => {
  const old = trip({ missingColumns: ["Stops.tk_how", "Stops.tk_manage"] });
  for (const patch of [{ tkHow: "Use the gate" }, { tkManage: "https://example.test/manage" }]) {
    assert.equal((await old("updateStop", { id: SKY, patch })).error, "needs_migrate");
  }
  assert.deepEqual((await old("migrate")).data.added, ["Stops.tk_how", "Stops.tk_manage"]);
});

test("a stale list confirmation fills only fields still empty at the backend", async () => {
  const call = trip();
  await call("updateStop", { id: SKY, patch: { tkHow: "Keep this" } });
  const r = await call("updateStop", { id: SKY, fillTicketFacts: true, patch: { tkHow: "List text", tkManage: "https://example.test/manage" } });
  assert.equal(r.data.stop.tkHow, "Keep this");
  assert.equal(r.data.stop.tkManage, "https://example.test/manage");
  assert.equal((await call("undo", { logId: r.data.logId })).ok, true);
  const stop = (await call("load")).data.stops.find((s) => s.id === SKY);
  assert.deepEqual([stop.tkHow, stop.tkManage], ["Keep this", ""]);
});

// ---------- the ride card's line (js/ride.js, 2026-12-11) ----------

test("a ride line saves, loads, and is kept when a phone saves the stop without it", async () => {
  const call = trip();
  const line = "board=ひかり 123 博多; track=24; car=7";
  const r = await call("updateStop", { id: SKY, patch: { ride: line } });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(call.fake.tables.Stops.find((s) => s.id === SKY).ride, line);
  assert.equal((await call("load")).data.stops.find((s) => s.id === SKY).ride, line);
  // An older phone sends no ride: the cell stays as it is (a time from Take from the planner, a note, a ticket fact).
  for (const patch of [{ note: "x" }, { time: "15:00" }, { title: "Shibuya Sky deck" }, { tkSeat: "Car 7" }]) {
    assert.equal((await call("updateStop", { id: SKY, patch })).ok, true);
    assert.equal(call.fake.tables.Stops.find((s) => s.id === SKY).ride, line, JSON.stringify(patch));
  }
  // Typed in the Sheet by hand: a save without it keeps it too.
  call.fake.tables.Stops.find((s) => s.id === SKY).ride = "board=こだま 700 新大阪";
  assert.equal((await call("updateStop", { id: SKY, patch: { note: "y" } })).ok, true);
  assert.equal(call.fake.tables.Stops.find((s) => s.id === SKY).ride, "board=こだま 700 新大阪");
  // A new stop with none saves as before.
  assert.equal((await call("addStop", { stop: { id: "ridestop0001", date: PLAN.stops.find((s) => s.id === SKY).date, title: "Lunch" } })).ok, true);
  assert.equal((await call("updateStop", { id: SKY, patch: { ride: "r".repeat(401) } })).error, "bad_input");
  // Undo puts the line back as it was.
  const cleared = await call("updateStop", { id: SKY, patch: { ride: "" } });
  assert.equal(call.fake.tables.Stops.find((s) => s.id === SKY).ride, "");
  assert.equal((await call("undo", { logId: cleared.data.logId })).ok, true);
  assert.equal(call.fake.tables.Stops.find((s) => s.id === SKY).ride, "board=こだま 700 新大阪");
});

test("a ride line on a Sheet without the column is refused, not dropped; migrate adds it", async () => {
  const old = trip({ missingColumns: ["Stops.ride"] });
  assert.equal((await old("updateStop", { id: SKY, patch: { ride: "board=ひかり 123 博多" } })).error, "needs_migrate");
  assert.equal((await old("addStop", { stop: { id: "ridestop0002", date: PLAN.stops.find((s) => s.id === SKY).date, title: "Train", ride: "board=ひかり 123 博多" } })).error, "needs_migrate");
  assert.equal((await old("updateStop", { id: SKY, patch: { note: "x" } })).ok, true, "without a line it saves as before");
  assert.equal((await old("load")).data.stops.find((s) => s.id === SKY).ride, "");
  assert.deepEqual((await old("migrate")).data.added, ["Stops.ride"]);
  assert.equal((await old("updateStop", { id: SKY, patch: { ride: "board=ひかり 123 博多" } })).ok, true);
});

test("the release check's key loads the ride line (it holds no booking ref)", async () => {
  const call = trip();
  await call("updateStop", { id: SKY, patch: { ride: "board=ひかり 123 博多" } });
  const check = (await call.fake({ key: call.fake.CHECK_KEY, action: "load", args: {} })).data;
  assert.equal(check.stops.find((s) => s.id === SKY).ride, "board=ひかり 123 博多");
});

test("undoing an older change that did not touch the ride line never writes an old line over one typed in the Sheet, nor does undoing that undo", async () => {
  const call = trip();
  const row = () => call.fake.tables.Stops.find((s) => s.id === SKY);
  const was = row().note;
  const note = await call("updateStop", { id: SKY, patch: { note: "Bring the pass" } });
  assert.equal(note.ok, true);
  // Typed in the Sheet afterwards: no Log row.
  row().ride = "board=こだま 700 新大阪";
  const undo = await call("undo", { logId: note.data.logId });
  assert.equal(undo.ok, true, JSON.stringify(undo));
  assert.equal(row().note, was, "the note is undone");
  assert.equal(row().ride, "board=こだま 700 新大阪", "the typed line stays");
  assert.equal((await call("undo", { logId: undo.data.logId })).ok, true);
  assert.equal(row().note, "Bring the pass", "the undo is undone");
  assert.equal(row().ride, "board=こだま 700 新大阪", "and the typed line still stays");
  // A change to the line itself is still undone.
  const set = await call("updateStop", { id: SKY, patch: { ride: "board=ひかり 123 博多" } });
  assert.equal((await call("undo", { logId: set.data.logId })).ok, true);
  assert.equal(row().ride, "board=こだま 700 新大阪");
});
