// What `load` reads, and how: every tab it needs in two requests to the
// Sheets API (readTables_, backend/Sheets.js; tablesFor_, Actions.js), with
// exactly the answer the tab-by-tab reading gave; the built-in service when
// the API can't; and no read that holds or waits long for the write lock. All
// of that only while the Script Property LOAD_READS says "fast"; without it,
// version 107's way, call for call (LoadReads.js: the switch and its check).
//
// The real Sheets.js runs here over one made-up Sheet that both services read:
// SpreadsheetApp as getValues() gives cells (a date cell is a Date in the
// Sheet's own zone) and the API as values.batchGet documents them (trailing
// empty cells and rows left out, a date as a serial number or as shown). That
// Google does the same is not proved by this: loadReadsCheck (LoadReads.js)
// compares both on the real Sheet. Every value is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createFakeBackend, readCell } = require("./fake-backend.cjs");
const P = require("../backend/Pure.js");

const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "seed.json"), "utf8"));
const PLAN = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "plan.json"), "utf8"));
const SHEETS = fs.readFileSync(path.join(__dirname, "..", "backend", "Sheets.js"), "utf8");
const NOW = "2037-12-11T03:00:00.000Z";
const FALLBACK = "readTables_: read tab by tab";

// ---------- the made-up Sheet ----------

// A cell is a string, a number, a boolean, "" (empty), or one of these.
const date = (serial, shown) => ({ serial, shown }); // a date, a time or a duration
const error = (text) => ({ error: text });
const blankFormula = () => ({ blank: true }); // a formula that gives ""
const formula = (value) => value; // both services give what a formula works out

const ZERO = Date.UTC(1899, 11, 30);
function wallMs(ms, zone) {
  const p = {};
  for (const x of new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", era: "short", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(new Date(ms))) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}
function momentOf(serial, zone) {
  const wall = ZERO + Math.round(serial * 86400) * 1000;
  let ms = wall;
  for (let i = 0; i < 3; i++) ms += wall - wallMs(ms, zone);
  return ms;
}

// grids: { tab: rows of cells, row 1 the header }.
function madeUpSheet(grids, { zone = "Asia/Tokyo", trimsBlankFormulas = true } = {}) {
  const calls = {};
  const count = (k) => { calls[k] = (calls[k] || 0) + 1; };
  const state = { grids, calls, fails: null, asked: [], zone, makeDate: (ms) => new Date(ms), before: null };
  const used = (v) => v !== "" && v !== undefined;
  const lastRow = (g) => g.reduce((n, r, i) => (r.some(used) ? i + 1 : n), 0);
  const lastCol = (g) => g.reduce((n, r) => Math.max(n, r.reduce((m, v, i) => (used(v) ? i + 1 : m), 0)), 0);
  const builtIn = (v) => {
    if (v === undefined) return "";
    if (v === null || typeof v !== "object") return v;
    if (v.blank) return "";
    if (v.error) return v.error;
    return state.makeDate(momentOf(v.serial, zone));
  };
  const sheet = (g) => {
    const range = (r, c, nr, nc) => ({
      getValues() {
        count("getValues");
        if (nr < 1 || nc < 1) throw new Error("The number of rows in the range must be at least 1.");
        return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => builtIn((g[r - 1 + i] || [])[c - 1 + j])));
      },
    });
    return {
      getLastRow() { count("getLastRow"); return lastRow(g); },
      getLastColumn() { count("getLastColumn"); return lastCol(g); },
      getRange: (r, c, nr = 1, nc = 1) => range(r, c, nr, nc),
      getDataRange() { count("getDataRange"); return range(1, 1, Math.max(1, lastRow(g)), Math.max(1, lastCol(g))); },
    };
  };
  state.SpreadsheetApp = {
    getActiveSpreadsheet: () => ({
      getId: () => "made-up-sheet",
      getSheetByName(n) { count("getSheetByName"); return grids[n] ? sheet(grids[n]) : null; },
    }),
    flush() { count("flush"); },
  };
  const col = (letters) => letters.split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  state.Sheets = { Spreadsheets: { Values: { batchGet(id, opts) {
    count("batchGet");
    state.asked.push(opts);
    assert.equal(id, "made-up-sheet");
    assert.equal(opts.valueRenderOption, "UNFORMATTED_VALUE");
    if (state.before) state.before(calls.batchGet);
    if (state.fails && state.fails(calls.batchGet)) throw new Error("Quota exceeded for made-up-sheet (429)");
    const api = (v) => {
      if (v === undefined) return "";
      if (v === null || typeof v !== "object") return v;
      if (v.blank) return trimsBlankFormulas ? "" : { keep: true };
      if (v.error) return v.error;
      return opts.dateTimeRenderOption === "FORMATTED_STRING" ? v.shown : v.serial;
    };
    return { valueRanges: opts.ranges.map((r) => {
      const m = /^'((?:[^']|'')+)'(?:!([A-Z]+)(\d+):([A-Z]+)(\d+))?$/.exec(r);
      const g = m && grids[m[1].replace(/''/g, "'")];
      if (!g) throw new Error("Unable to parse range: " + r);
      const [r1, r2, c1, c2] = m[2] ? [+m[3], +m[5], col(m[2]), col(m[4])] : [1, g.length, 0, Infinity];
      const values = g.slice(r1 - 1, r2).map((row) => {
        const cells = Array.from(row, api).slice(c1, c2 === Infinity ? undefined : c2 + 1);
        while (cells.length && cells[cells.length - 1] === "") cells.pop();
        return cells.map((v) => (v && v.keep ? "" : v));
      });
      while (values.length && values[values.length - 1].length === 0) values.pop();
      return values.length ? { range: r, majorDimension: "ROWS", values: JSON.parse(JSON.stringify(values)) } : { range: r, majorDimension: "ROWS" };
    }) };
  } } } };
  // What reached the Sheet: a tab found, its last row or column, cells read, a request to the API.
  state.total = () => Object.values(calls).reduce((a, b) => a + b, 0);
  state.reset = () => { for (const k of Object.keys(calls)) delete calls[k]; state.asked.length = 0; };
  return state;
}

// ---------- a trip with every tab filled ----------

const blankRow = (tab, o) => P.TABS[tab].map((h) => (o[h] === undefined ? "" : o[h]));
const MORE = {
  Papers: [{ id: "paper0000001", kind: "insurance", title: "Made-up cover", note: "007", added_by: "Mika", added_at: "2037-11-20T10:00:00.000Z" }, { id: "paper0000002", kind: "pass", title: "Gone", deleted_at: "2037-11-21T10:00:00.000Z" }],
  Meals: [{ date: "2037-12-11", meal: "lunch", rank: "1", time: "12:30", name: "Made-up Soba", order: "Cold soba", score: "4.4" }, { date: "2037-12-11", meal: "dinner", status: "planned", name: "Together" }],
  Bags: [{ flight: "XX 123", who: "", cabin_kg: "7", checked_kg: "23", drop_min: "60", notes: "!Kg: weighed\nplain", checked_on: "2037-12-01" }],
  Todos: [{ id: "1", item: "Made-up item", book_by: "2037-11-30", status: "Not booked" }, { id: "2", item: "Gone item", gone: "yes" }],
  StampDefs: [{ id: "stampdef0001", date: "2037-12-11", name_ja: "\u6d45\u8349", name_en: "Asakusa", motif: "lantern", ink: "shu", shape: "round" }],
  Stamps: [{ id: "stampdef0001|Mika", def: "stampdef0001", who: "Mika", at: "2037-12-11T01:00:00.000Z", seed: 4294967295 }],
  Tickets: [{ id: "ticket000001", stop: "planstop1101", who: "Mika", page: "1", mime: "image/jpeg", w: "800", h: "600", size: "1234", chunks: "2", by: "Mika", at: "2037-11-20T10:00:00.000Z" }, { id: "ticket000002", paper: "paper0000002", chunks: "1", by: "Mika" }, { id: "ticket000003", stop: "planstop1101", chunks: "1", gone: "yes" }],
};

// The fake backend with the real Sheets.js over a made-up Sheet holding the
// same rows. change(grids, set) puts odd cells in; set(tab, row, column, cell):
// row 2 is the first under the header.
function world({ change, zone, trimsBlankFormulas, scriptZone = "Asia/Tokyo" } = {}) {
  const at = { now: NOW };
  const fake = createFakeBackend({ ...SEED, ...PLAN, plannerId: "fakePlanner_made_up", desk: true }, { clock: () => at.now });
  const grids = {};
  for (const tab of Object.keys(P.TABS)) {
    const h = P.TABS[tab];
    grids[tab] = [h.slice(), ...fake.tables[tab].map((r) => h.map((c) => readCell(P.isTextColumn(tab, c), r[c]))), ...(MORE[tab] || []).map((o) => blankRow(tab, o))];
  }
  const set = (tab, row, column, cell) => {
    while (grids[tab].length < row) grids[tab].push(P.TABS[tab].map(() => ""));
    grids[tab][row - 1][grids[tab][0].indexOf(column)] = cell;
  };
  if (change) change(grids, set);
  const sheet = madeUpSheet(grids, { zone, trimsBlankFormulas });
  const w = fake.world;
  w.SpreadsheetApp = sheet.SpreadsheetApp;
  w.Sheets = sheet.Sheets;
  w.Session = { getScriptTimeZone: () => scriptZone };
  w.Utilities = { formatDate(d, tz, how) {
    const iso = new Date(wallMs(d.getTime(), tz)).toISOString();
    return how === "HH:mm:ss" ? iso.slice(11, 19) : iso.slice(0, 10);
  } };
  vm.runInContext(SHEETS, w, { filename: "Sheets.js" });
  sheet.makeDate = vm.runInContext("(function (ms) { return new Date(ms); })", w);
  const keys = { owner: fake.personKey("Mika"), member: fake.personKey("Aron"), viewer: fake.viewerKey("Home"), check: fake.CHECK_KEY, shared: "test-key" };
  // old: with the switch not there, version 107's way.
  const load = async (who, old) => {
    if (old) delete fake.props.LOAD_READS;
    else fake.props.LOAD_READS = "fast";
    for (const k of Object.keys(fake.cache)) if (k.startsWith("load_m_")) delete fake.cache[k];
    return who === "claude" ? await fake.claude("load", {}, "Mika") : await fake({ key: keys[who], actor: "Mika", action: "load", args: {} });
  };
  return { fake, w, sheet, grids, keys, load, at };
}

// Cells with their kind, so that 1 and "1", or a Date and its text, never pass for the same.
const kinds = (rows) => rows && Array.from(rows, (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Object.prototype.toString.call(v) === "[object Date]" ? "Date " + v.getTime() : typeof v + " " + String(v)])));

async function sameEverywhere(w, why) {
  for (const k of Object.keys(w.fake.cache)) delete w.fake.cache[k];
  const t = w.w.tablesFor_(w.w.LOAD_TABS_, { LOAD_READS: "fast" });
  for (const tab of w.w.LOAD_TABS_) {
    if (!w.grids[tab]) {
      assert.throws(() => w.w.readTable_(tab), { message: "Missing tab: " + tab + ". Run setup()." });
      assert.throws(() => t.rows(tab), { message: "Missing tab: " + tab + ". Run setup()." });
      assert.equal(t.rowsOrNull(tab, []), null);
      continue;
    }
    const old = kinds(w.w.readTable_(tab));
    const now = kinds(t.rows(tab));
    // Rows at the end with nothing in them but a formula that gives "": the API may leave them out.
    while (now.length < old.length && Object.values(old[old.length - 1]).every((v) => v === "string ")) old.pop();
    assert.deepEqual(now, old, why + ": the cells of " + tab);
  }
  for (const who of ["owner", "member", "viewer", "check", "shared", "claude"]) {
    await w.load(who, true); // the first load notes SEEN
    const old = await w.load(who, true);
    const now = await w.load(who, false);
    assert.equal(old.ok, true, why + ": " + JSON.stringify(old).slice(0, 200));
    assert.deepEqual(now, old, why + ": load as " + who);
  }
}

// ---------- the same answer ----------

test("load answers exactly what tab by tab reading answers: owner, member, look-only, check, shared key, connector", async () => {
  const w = world();
  await sameEverywhere(w, "the full plan");
  const d = (await w.load("owner")).data;
  assert.ok(d.stops.length > 3 && d.expenses.length > 3 && d.papers.length === 1 && d.meals.length === 2 && d.bags.length === 1 && d.todos.length === 1 && d.stamps.length === 1 && d.tickets.length === 1, "every tab has something to compare");
  assert.equal(d.ticketList, true);
  assert.deepEqual(w.fake.consoleLines, []);
});

const ODD = {
  "a date typed as a date, in a text column": (g, set) => { set("Stops", 2, "date", date(50385, "12/11/2037")); set("Stays", 2, "first_night", date(50384, "10 Dec")); set("Days", 3, "date", date(50385, "Fri")); set("Trip", 2, "value", date(50383, "2037-12-09")); },
  "a date in a number column": (g, set) => { set("Expenses", 2, "amount", date(50405, "1/2")); set("Stops", 2, "travel_min", date(50405.5, "1/2 12:00")); },
  "a date that shows as a bare number": (g, set) => { set("Expenses", 2, "amount", date(50405, "50405")); },
  "times": (g, set) => { set("Stops", 2, "time", date(0.3958333333333333, "9:30")); set("Stops", 3, "time", 0.5); set("Stops", 4, "boards", date(0, "0:00")); set("Meals", 2, "time", date(0.999988425925926, "23:59:59")); },
  "times over midnight": (g, set) => { set("Stops", 2, "time", date(1.0625, "25:30")); set("Stops", 3, "time", 1.0625); set("Stops", 4, "time", "25:30"); },
  "a date with a time": (g, set) => { set("Stamps", 2, "at", date(50385.42, "2037-12-11 10:04:48")); set("Expenses", 2, "added_at", date(50385.999, "x")); set("Settlements", 2, "stamped_at", date(50385.001, "x")); },
  "blanks": (g, set) => { g.Stops.splice(2, 0, P.TABS.Stops.map(() => "")); g.Expenses.splice(1, 0, P.TABS.Expenses.map(() => "")); g.Trip.splice(1, 0, ["", ""]); set("Stays", 2, "name", ""); set("Expenses", 3, "amount", ""); set("People", 2, "order", ""); },
  "short rows, and rows of the API's own length": (g) => { g.Stops[1].length = 4; g.Expenses[1].length = 6; g.Days[1].length = 1; },
  "leading zeros and numbers as text": (g, set) => { set("Stops", 2, "tk_ref", "0012"); set("Stays", 2, "phone", "0312345678"); set("Papers", 2, "note", "007"); set("Todos", 2, "id", "01"); set("Expenses", 2, "amount", "0100"); },
  "numbers in text columns": (g, set) => { set("Stops", 2, "lat", 35.7147651); set("Stops", 2, "lng", 139.7966553); set("Todos", 2, "id", 1); set("Bags", 2, "cabin_kg", 7); set("Tickets", 2, "chunks", 2); set("Meals", 2, "rank", 2); },
  "numbers of every size": (g, set) => { set("Expenses", 2, "amount", 0.1 + 0.2); set("Expenses", 3, "amount", -1234.5); set("Expenses", 2, "rate", 1e-7); set("Settlements", 2, "seed", 4294967295); set("Settlements", 2, "cad", 1e21); },
  "formulas": (g, set) => { set("Expenses", 2, "amount", formula(1200)); set("Stops", 2, "title", formula("Worked out")); set("Stops", 3, "fixed", formula(true)); set("Stops", 3, "note", blankFormula()); set("Days", 2, "title", blankFormula()); },
  "a formula that gives nothing, below the last row": (g, set) => { for (const t of ["Stops", "Expenses", "Meals", "Bags", "Trip", "People", "Stamps", "Days"]) { g[t].push(P.TABS[t].map(() => ""), P.TABS[t].map((h, i) => (i === 1 ? blankFormula() : ""))); } },
  "error cells": (g, set) => { set("Stops", 2, "note", error("#N/A")); set("Expenses", 2, "amount", error("#DIV/0!")); set("Stays", 2, "link", error("#REF!")); set("Trip", 3, "value", error("#ERROR!")); set("Days", 2, "title", error("Loading...")); },
  "yes, no and ticked boxes": (g, set) => { set("Stops", 2, "fixed", true); set("Stops", 3, "fixed", false); set("Stops", 2, "booked", "TRUE"); set("People", 2, "simplify", "false"); set("Stays", 2, "self_checkin", true); },
  "text that looks like something else": (g, set) => { set("Stops", 2, "title", "'=SUM(A1)"); set("Stops", 3, "title", "#1 ramen, wow!"); set("Stops", 2, "note", " two\nlines\t"); set("Expenses", 2, "title", "=not a formula"); set("Expenses", 3, "title", "2037-12-11"); set("People", 2, "initials", "1/2"); },
  "more columns than the app knows, one with no name, and columns moved": (g) => { g.Stops[0].push("mine", ""); g.Stops[1].push("x", 5); g.Days.forEach((r) => r.reverse()); g.Expenses.forEach((r, i) => r.unshift(i ? date(50385, "x") : "my own date")); },
  "a header that is a number or a date": (g) => { g.Stops[0].push(2037); g.Stays[0].push(date(50385, "Dec 11")); },
  "a tab with its header only": (g) => { for (const t of ["Stops", "Expenses", "Settlements", "Meals", "Bags", "Papers", "Tickets", "Stamps", "Todos"]) g[t].length = 1; },
  "a tab with nothing in it at all": (g) => { for (const t of ["Meals", "Bags", "Papers", "Tickets", "Todos", "StampDefs", "Expenses"]) g[t] = []; },
  "an older Sheet: tabs not there": (g) => { for (const t of ["Meals", "Bags", "Papers", "Tickets", "Todos", "StampDefs", "Stamps"]) delete g[t]; },
  "an older Sheet: columns not there": (g) => { for (const [t, c] of [["Tickets", "planner_id"], ["Bags", "cabin_kg"], ["Meals", "name"], ["Papers", "deleted_at"], ["Stamps", "gone"], ["Stops", "ride"]]) { const i = g[t][0].indexOf(c); g[t].forEach((r) => r.splice(i, 1)); } },
};
for (const [name, change] of Object.entries(ODD)) {
  test("odd cells, the same answer: " + name, async () => {
    for (const zone of ["Asia/Tokyo", "America/Toronto", "Europe/London"]) {
      await sameEverywhere(world({ change, zone }), name + " (the Sheet in " + zone + ")");
    }
    await sameEverywhere(world({ change, trimsBlankFormulas: false }), name + " (the API keeps blank formulas)");
  });
}

test("odd cells: the ones that matter are really there, and a date never reaches the phone as a number", async () => {
  const dates = world({ change: ODD["a date typed as a date, in a text column"], zone: "America/Toronto" });
  const d = (await dates.load("owner")).data;
  // Midnight in the Sheet's own zone, read in the script's: the same day in Tokyo.
  assert.equal(d.trip[dates.grids.Trip[1][0]], "2037-12-09");
  assert.ok(d.stops.some((s) => s.date === "2037-12-11"));
  assert.equal(JSON.stringify(d).includes("5038"), false, "no serial number anywhere");
  const errors = (await world({ change: ODD["error cells"] }).load("owner")).data;
  assert.equal(errors.stops[0].note, "#N/A");
});

const ROUNDS = Number(process.env.LOADFAST_ROUNDS) || 25;
test("cells of every kind at random: the same rows and the same load", async () => {
  let seed = 20371211;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const odd = () => pick(["", "", "0", "007", "x y", "'=x", "TRUE", true, false, 0, 1, 12.5, 50385, 0.4, date(50385, "Dec 11"), date(0.4, "9:36"), date(1.2, "28:48"), date(50385.4, "50385.4"), error("#N/A"), error("#VALUE!"), blankFormula(), "2037-12-11"]);
  for (let round = 0; round < ROUNDS; round++) {
    const w = world({ zone: pick(["Asia/Tokyo", "America/Toronto", "UTC"]), trimsBlankFormulas: rnd() < 0.5, change: (g) => {
      for (const tab of Object.keys(g)) {
        // People keeps its names, so that the keys still open the trip; some tabs stay clean.
        const from = tab === "People" ? 1 : 0;
        if (rnd() < 0.4) continue;
        for (let n = Math.floor(rnd() * 5); n >= 0; n--) if (g[tab].length > 1) pick(g[tab].slice(1))[from + Math.floor(rnd() * (g[tab][0].length - from))] = odd();
      }
    } });
    await sameEverywhere(w, "round " + round);
  }
});

// ---------- what it costs ----------

// Version 107, counted the same way on the same Sheet (a tab found, its last
// row, its last column, its header, its rows): 74 for a friend's load, 78 for
// the owner's (the Tickets header once more), 20 for a look-only link's.
const OLD_COST = [78, 74, 20];
test("Sheet calls a load: 2, and 20 to 78 tab by tab", async () => {
  const w = world();
  await w.load("owner");
  await w.load("member");
  const cost = async (who, old) => { w.sheet.reset(); await w.load(who, old); return w.sheet.total(); };
  assert.deepEqual([await cost("owner", true), await cost("member", true), await cost("viewer", true)], OLD_COST);
  for (const who of ["owner", "member", "shared", "check", "claude", "viewer"]) {
    assert.equal(await cost(who), 2, who);
    assert.deepEqual(w.sheet.calls, { batchGet: 2 }, who + ": no tab looked up, nothing flushed");
  }
  assert.deepEqual(w.sheet.asked.map((o) => o.dateTimeRenderOption), ["SERIAL_NUMBER", "FORMATTED_STRING"]);
  assert.deepEqual(Array.from(w.sheet.asked[0].ranges), ["'Trip'", "'Days'", "'Stops'", "'Stays'"], "a look-only link's load asks for its four tabs only");
  await w.load("owner");
  assert.ok(w.sheet.asked[3].ranges.every((r) => /^'(People|Stamps|Stops|Expenses|Settlements)'![A-Z]+2:[A-Z]+\d+$/.test(r)), "the second request: only the columns with numbers in them: " + w.sheet.asked[3].ranges);
  // One tab with a date in it is read by the built-in service; the others stay as they are.
  const one = world({ change: (g, set) => set("Stops", 2, "date", date(50385, "Dec 11")) });
  await one.load("owner");
  one.sheet.reset();
  await one.load("owner");
  assert.deepEqual(one.sheet.calls, { batchGet: 2, getSheetByName: 1, getDataRange: 1, getValues: 1 });
});

test("the owner's load with flights on: one read of the Script Properties, the same flight count", async () => {
  const w = world();
  w.fake.props.FLIGHT_ON = "1";
  w.fake.props.FLIGHT_DAY_CAP = "40";
  w.fake.props["FLIGHT_USED_2037-12-11"] = "7";
  w.fake.props.FLIGHT_PROBLEMS = JSON.stringify([{ text: "Made-up problem." }]);
  await w.load("owner");
  w.fake.resetCalls();
  const d = (await w.load("owner")).data;
  assert.equal(w.fake.calls.getProps_, 1);
  assert.deepEqual(d.flightUse, { used: 7, cap: 40, problems: ["Made-up problem."] });
});

test("the API refuses or half answers: tab by tab, the same answer, one fixed sentence and never the error's text", async () => {
  for (const [name, fails, calls] of [
    ["the first request", () => true, { batchGet: 1, getSheetByName: 14, getDataRange: 14, getValues: 14 }],
    ["the second request", (n) => n === 2, { batchGet: 2, getSheetByName: 4, getDataRange: 4, getValues: 4 }],
  ]) {
    const w = world();
    await w.load("owner");
    const old = await w.load("owner", true);
    w.sheet.reset();
    w.sheet.fails = fails;
    assert.deepEqual(await w.load("owner"), old, name);
    assert.deepEqual(w.sheet.calls, calls, name);
    assert.deepEqual(w.fake.consoleLines, [FALLBACK]);
  }
  const short = world();
  const old = await short.load("member", true);
  const real = short.w.Sheets.Spreadsheets.Values.batchGet;
  for (const answer of [() => null, () => ({}), (id, o) => ({ valueRanges: real(id, o).valueRanges.slice(1) }), (id, o) => ({ valueRanges: o.ranges.map(() => ({})) }), (id, o) => ({ valueRanges: o.ranges.map(() => ({ values: "x" })) })]) {
    short.w.Sheets.Spreadsheets.Values.batchGet = answer;
    assert.deepEqual((await short.load("member")).data.stops, old.data.stops);
  }
});

test("the quick way reads the revision before any tab, so a load is never newer by its number than by its rows", async () => {
  const w = world();
  for (const who of ["owner", "viewer"]) {
    await w.load(who);
    const rev = Number(w.fake.props.REV);
    w.sheet.reset();
    w.sheet.before = (n) => { if (n === 1) w.fake.props.REV = String(rev + 1); };
    assert.equal((await w.load(who)).rev, rev, who);
    w.sheet.before = null;
  }
});

test("a tab that changes between the two requests is read again, whole", async () => {
  const w = world();
  await w.load("owner");
  w.sheet.reset();
  w.sheet.before = (n) => { if (n === 2) w.grids.Expenses.splice(1, 1); };
  const got = await w.load("owner");
  w.sheet.before = null;
  assert.deepEqual(got.data.expenses, (await w.load("owner", true)).data.expenses);
});

test("load takes at most 8 of the minute's Sheets requests; over that it reads by the built-in service", async () => {
  const w = world();
  w.fake.props.LOAD_READS = "fast";
  const asks = () => w.fake({ key: w.keys.member, action: "load", args: {} });
  let ms = 1000 * 60000;
  w.w.clockMs_ = () => ms;
  const first = await asks();
  for (let i = 0; i < 6; i++) assert.deepEqual((await asks()).data, first.data);
  assert.equal(w.sheet.calls.batchGet, P.LOAD_SHEETS_MINUTE);
  assert.ok(P.LOAD_SHEETS_MINUTE + P.SHEETS_MINUTE.all < 60, "some are left for the planner");
  ms += 60000;
  await asks();
  assert.equal(w.sheet.calls.batchGet, P.LOAD_SHEETS_MINUTE + 2, "the next minute");
  w.w.cacheGet_ = () => { throw new Error("no cache"); };
  assert.equal((await asks()).ok, true);
});

// Phones whose loads ask for room side by side, as Apps Script has them: their
// calls to the cache come in the order next() says (the next phone's, of n
// still at it). Each load is run again from its start with the answers it had, one call
// further each time. -> how many Sheets requests they were let make.
function phonesSideBySide(phones, loads, next) {
  const fake = createFakeBackend({ ...SEED, ...PLAN }, { clock: () => NOW });
  const { world } = fake;
  world.clockMs_ = () => Date.parse(NOW);
  const all = Array.from({ length: phones }, () => ({ left: loads, log: [], chances: [], marks: [] }));
  let one = null;
  let at = 0;
  let went = false;
  let inside = false;
  let requests = 0;
  let seed = 7;
  world.__chance = () => { const k = one.c++; if (one.chances[k] === undefined) one.chances[k] = (seed = (seed * 16807) % 2147483647) / 2147483647; return one.chances[k]; };
  vm.runInContext("Math.random = function () { return __chance(); }", world);
  let marks = 0;
  world.newPersonKey_ = () => { const k = one.m++; return (one.marks[k] = one.marks[k] || "mark" + marks++); };
  for (const name of ["cacheGet_", "cachePut_", "cacheGetAll_", "cachePutAll_"]) {
    const real = world[name];
    world[name] = (...a) => {
      if (inside) return real(...a); // the fake's own
      const n = at++;
      if (went) return {}; // one real call a turn; the rest of this run is thrown away
      if (n === one.log.length) {
        inside = true;
        one.log.push(real(...a));
        inside = false;
        went = true;
      }
      return one.log[n];
    };
  }
  for (let still = all; still.length; still = all.filter((x) => x.left)) {
    one = still[next(still.length)];
    [at, went, one.c, one.m] = [0, false, 0, 0];
    const said = world.tablesRoom_();
    if (went) continue;
    if (said) requests += 2;
    Object.assign(one, { left: one.left - 1, log: [], chances: [], marks: [] });
  }
  return requests;
}

test("four phones loading side by side, ten times each in one minute: a place for each load, and the minute's 8 hold", () => {
  assert.equal(phonesSideBySide(1, 10, () => 0), P.LOAD_SHEETS_MINUTE, "one phone alone");
  // In step: all four look, then all four write, and so on.
  let turn = 0;
  assert.equal(phonesSideBySide(4, 10, (n) => turn++ % n), P.LOAD_SHEETS_MINUTE, "in step");
  // In any order: a load that looked before and writes after another has
  // checked its place may still slip through; never more than what is left free.
  let seed = 5;
  const chance = (n) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n);
  const made = Array.from({ length: 300 }, () => phonesSideBySide(4, 10, chance));
  assert.ok(Math.min(...made) >= P.LOAD_SHEETS_MINUTE, "no place is left unused");
  assert.ok(Math.max(...made) + P.SHEETS_MINUTE.all < 60, "at most " + Math.max(...made));
});

// ---------- the pure half ----------

test("gridTable, numberSpans, sameNumbers", () => {
  assert.deepEqual(P.gridTable([["a", "", "b"], [], ["x", 1], ["", true, "", "far"]]), { headers: ["a", "", "b", ""], rows: [["", "", "", ""], ["x", 1, "", ""], ["", true, "", "far"]] });
  for (const bad of [undefined, null, "x", [], [[]], [["", ""], ["x"]], [["a", 5], ["x"]], [["a"], "row"], [["a"], [{}]], [["a"], ["#N/A"]], [["a"], ["#NAME?"]], [["a"], ["#DIV/0!"]], [["a"], ["Loading..."]]]) assert.equal(P.gridTable(bad), null, JSON.stringify(bad));
  assert.ok(P.gridTable([["a"], ["#2FB6E8"], ["#1 ramen, wow!"], ["Loading bay"]]), "ordinary text");
  const t = P.gridTable([["a", "b", "c", "d", "e"], [1, "x", "", "", 2], ["", "", "", 3, ""]]);
  assert.deepEqual(P.numberSpans(t), [{ from: 0, to: 0 }, { from: 3, to: 4 }]);
  assert.equal(P.sameNumbers(t, 3, 4, [["", 2], [3]]), true);
  for (const again of [null, [], [["", 2]], [["", "2"], [3]], [["", 2], [4]], [["", 2], "3"]]) assert.equal(P.sameNumbers(t, 3, 4, again), false, JSON.stringify(again));
});

// ---------- the lock ----------

test("noteSeen_: a save under way holds a load up for half a second at most, and the next load notes it", async () => {
  let busy = true;
  const fake = createFakeBackend({ ...SEED, ...PLAN }, { clock: () => NOW, lockFails: () => busy });
  fake.props.LOAD_READS = "fast";
  const key = fake.personKey("Aron");
  const load = async () => fake({ key, action: "load", args: { ready: true } });
  const first = await load();
  assert.equal(first.ok, true);
  assert.equal(first.data.readyKept, false);
  assert.equal(fake.lockWaitedMs(), 500);
  assert.equal(fake.props.SEEN, undefined);
  assert.deepEqual(fake.consoleLines, []);
  busy = false;
  assert.equal((await load()).data.readyKept, true);
  assert.match(fake.props.SEEN, /Aron/);
  fake.resetCalls();
  await load();
  assert.equal(fake.calls.withLock_, undefined, "nothing new to note: no lock at all");
});

test("a load never flushes: what it notes is a property, not a cell", () => {
  const log = [];
  const ctx = vm.createContext({ LockService: { getScriptLock: () => ({ tryLock: (ms) => { log.push("try " + ms); return true; }, releaseLock: () => log.push("release") }) }, SpreadsheetApp: { flush: () => log.push("flush") } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "backend", "Env.js"), "utf8"), ctx);
  ctx.withLock_(() => 1, 500, true);
  assert.throws(() => ctx.withLock_(() => { throw new Error("boom"); }, 500, true), /boom/);
  assert.deepEqual(log.splice(0), ["try 500", "release", "try 500", "release"]);
  ctx.withLock_(() => 1);
  assert.deepEqual(log, ["try 8000", "flush", "release"], "a save as before");
  const src = fs.readFileSync(path.join(__dirname, "..", "backend", "Actions.js"), "utf8");
  assert.equal((src.match(/READ_LOCK_MS_, true\)|fast \? READ_LOCK_MS_ : undefined, fast === true\)/g) || []).length, 2, "the roll call's note and the plan look, nothing else");
  assert.equal(/flush\(/.test(src), false);
});

// The real bumpRev_ and withLock_, over stand-ins that write down the order.
function order({ flushFails = false } = {}) {
  const log = [];
  let rev = "7";
  const ctx = vm.createContext({
    LockService: { getScriptLock: () => ({ tryLock: () => { log.push("lock"); return true; }, releaseLock: () => log.push("unlock") }) },
    SpreadsheetApp: { flush() { log.push("flush"); if (flushFails) throw new Error("no"); } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => rev, setProperty(k, v) { log.push(k + " " + v); rev = v; } }) },
  });
  for (const f of ["Pure.js", "Env.js", "Actions.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "backend", f), "utf8"), ctx, { filename: f });
  return { ctx, log };
}

test("a save's cells are in the Sheet before its revision is said: one flush more a revision", () => {
  const o = order();
  assert.equal(o.ctx.withLock_(() => { o.log.push("cells"); return o.ctx.bumpRev_(); }), 8);
  assert.deepEqual(o.log, ["lock", "cells", "flush", "REV 8", "flush", "unlock"]);
  // Sheets fails to write: the revision moves all the same (what did land is
  // fetched by the phones) and the save fails, as when the last flush fails.
  const bad = order({ flushFails: true });
  assert.throws(() => bad.ctx.withLock_(() => bad.ctx.bumpRev_()), /no/);
  assert.deepEqual(bad.log, ["lock", "flush", "REV 8", "flush", "unlock"]);
});

test("every kind of save: one flush for its one revision, after its last cell and before the revision", async () => {
  const fake = createFakeBackend({ ...SEED, ...PLAN }, { clock: () => NOW });
  const key = fake.personKey("Mika");
  const seen = [];
  const cells = () => JSON.stringify(fake.tables);
  fake.world.flush_ = () => { seen.push({ rev: Number(fake.props.REV), cells: cells(), held: fake.lockHeld() }); };
  const save = async (action, args) => {
    seen.length = 0;
    const rev = Number(fake.props.REV);
    const r = await fake({ key, actor: "Mika", action, args });
    assert.equal(r.ok, true, action + ": " + JSON.stringify(r).slice(0, 200));
    assert.equal(r.rev, rev + 1, action);
    assert.equal(seen.length, 1, action + ": one more");
    assert.equal(seen[0].rev, rev, action + ": the revision was still the old one");
    assert.equal(seen[0].held, true, action);
    assert.ok(seen[0].cells === cells(), action + ": no cell written after it");
    return r.data;
  };
  await save("addStop", { stop: { id: "madeupstop01", date: "2037-12-11", title: "Made-up stop" } });
  const { logId } = await save("updateStop", { id: "madeupstop01", patch: { title: "Another" } });
  await save("undo", { logId });
  await save("deleteStop", { id: "madeupstop01" });
  await save("saveStay", { stay: { id: "madeupstay01", name: "Made-up inn", firstNight: "2037-12-16", lastNight: "2037-12-17" } });
  await save("deleteStay", { id: "madeupstay01" });
  await save("setDay", { date: "2037-12-11", patch: { title: "Made up" } });
  await save("addExpense", { expense: { id: "madeupexp01", day: "2037-12-11", title: "Made-up soba", amount: 1200, currency: "JPY", paidBy: "Mika", split: ["Mika", "Aron"], splitMode: "equal", splitVals: null, note: "", kind: "" } });
  await save("updateExpense", { id: "madeupexp01", patch: { title: "Made-up udon" } });
  await save("deleteExpense", { id: "madeupexp01" });
  await save("setPerson", { name: "Mika", patch: { etransfer: "mika@example.test" } });
  // Reading moves nothing, so it flushes nothing.
  seen.length = 0;
  for (const action of ["load", "rev", "history"]) await fake({ key, actor: "Mika", action, args: {} });
  assert.equal(seen.length, 0);
});

function looker(opts = {}) {
  const at = { ms: Date.parse(NOW) };
  const fake = createFakeBackend({ ...SEED, ...PLAN }, { clock: () => new Date(at.ms).toISOString(), ...opts });
  fake.props.LOAD_READS = "fast";
  const key = fake.personKey("Aron");
  const real = fake.world.planPrint_;
  const held = [];
  const during = { run: null };
  fake.world.planPrint_ = (tabs) => {
    held.push(fake.lockHeld());
    const print = real(tabs);
    if (during.run) during.run();
    during.run = null;
    return print;
  };
  const rev = async (later = 60) => { at.ms += later * 1000; return (await fake({ key, action: "rev", args: {} })).rev; };
  const edit = (title) => { fake.tables.Stops[0].title = title; };
  return { fake, key, rev, edit, held, during };
}

test("the plan look reads outside the lock, and takes it only when there is something to write", async () => {
  const w = looker();
  const r0 = await w.rev();
  w.fake.resetCalls();
  assert.equal(await w.rev(), r0);
  assert.equal(w.fake.calls.withLock_, undefined, "nothing changed: no lock");
  w.edit("Changed by hand");
  assert.equal(await w.rev(), r0 + 1);
  assert.equal(w.fake.calls.withLock_, 1);
  assert.deepEqual(w.held, [false, false, false], "never held while the tabs are read");
});

test("the plan look: a save, or another look, while it was reading: it writes nothing, and the change still arrives once", async () => {
  const w = looker();
  const r0 = await w.rev();
  // A save lands while the tabs are read: its own revision tells the phones.
  w.edit("Changed by hand");
  w.during.run = () => { w.fake.props.REV = String(r0 + 1); };
  const kept = w.fake.props.PLAN_PRINT;
  assert.equal(await w.rev(), r0 + 1, "the save's revision, not one more");
  assert.equal(w.fake.props.PLAN_PRINT, kept, "a print that may be of neither revision is not kept");
  assert.equal(await w.rev(10), r0 + 1, "ten seconds on: looked again, kept");
  assert.equal(w.fake.props.PLAN_PRINT.split(":")[0], String(r0 + 1));
  assert.equal(await w.rev(), r0 + 1);
  // Two looks side by side see the same edit: one moves the revision, the other finds that and stops.
  w.edit("Changed again");
  let other;
  w.during.run = () => { delete w.fake.cache.PLAN_LOOK; other = w.fake.world.lookAtPlan_(); };
  assert.equal(await w.rev(), r0 + 2);
  assert.equal(other, r0 + 2);
  assert.equal(await w.rev(), r0 + 2, "moved once");
});

test("the plan look finds the lock busy: half a second, nothing written, the next look does it", async () => {
  let busy = false;
  const w = looker({ lockFails: () => busy });
  const r0 = await w.rev();
  w.edit("Changed by hand");
  busy = true;
  assert.equal(await w.rev(), r0);
  assert.equal(w.fake.lockWaitedMs(), 500);
  busy = false;
  assert.equal(await w.rev(), r0 + 1);
});

// ---------- the switch ----------

test("the switch: only \"fast\" is the quick way; absent or anything else is version 107's, call for call", async () => {
  const w = world();
  w.fake.props.FLIGHT_ON = "1";
  await w.load("owner");
  await w.load("member");
  for (const k of Object.keys(w.fake.cache)) delete w.fake.cache[k];
  const said = {};
  for (const value of [undefined, "", "off", "on", "FAST", "fast ", "true"]) {
    if (value === undefined) delete w.fake.props.LOAD_READS;
    else w.fake.props.LOAD_READS = value;
    const cost = [];
    for (const who of ["owner", "member", "viewer"]) {
      w.sheet.reset();
      w.fake.resetCalls();
      const r = await w.fake({ key: w.keys[who], actor: "Mika", action: "load", args: {} });
      cost.push(w.sheet.total());
      assert.equal(w.sheet.calls.batchGet, undefined);
      assert.equal(w.sheet.calls.getDataRange, undefined);
      // The owner's flight count is a read of its own, as it was.
      assert.equal(w.fake.calls.getProps_, who === "owner" ? 2 : 1, String(value) + " " + who);
      said[who] = said[who] || r;
      assert.deepEqual(r, said[who]);
    }
    assert.deepEqual(cost, OLD_COST, String(value));
  }
  assert.equal(Object.keys(w.fake.cache).some((k) => k.startsWith("load_m_")), false, "nothing counted");
  for (const who of ["owner", "member", "viewer"]) assert.deepEqual(await w.load(who), said[who], "and the quick way says the same");
});

test("the switch off: the roll call and the plan look take the lock as version 107 did", async () => {
  for (const value of [undefined, "off"]) {
    let busy = true;
    const fake = createFakeBackend({ ...SEED, ...PLAN }, { clock: () => NOW, lockFails: () => busy });
    if (value) fake.props.LOAD_READS = value;
    const key = fake.personKey("Aron");
    await fake({ key, action: "load", args: { ready: true } });
    assert.equal(fake.lockWaitedMs(), 8000);
    await fake({ key, action: "rev", args: {} });
    assert.equal(fake.lockWaitedMs(), 9000);
    busy = false;
    delete fake.cache.PLAN_LOOK;
    const real = fake.world.planPrint_;
    let held = null;
    fake.world.planPrint_ = (tabs) => { held = fake.lockHeld(); return real(tabs); };
    await fake({ key, action: "rev", args: {} });
    assert.equal(held, true);
  }
});

const HOLDERS = ["member", "viewer", "shared", "check", "claude", "none"];
const askAs = (w, who, action, args) => (who === "claude" ? w.fake.claude(action, args, "Mika") : w.fake({ key: who === "none" ? "no-such-key" : w.keys[who], actor: "Mika", action, args }));

test("the switch and its check are the owner's own key's alone: everyone else gets, byte for byte, what an unknown action gets, and nothing is read or set", async () => {
  const w = world();
  const said = {};
  for (const who of HOLDERS) {
    for (const [action, args] of [["loadReads", {}], ["loadReads", { to: "on" }], ["loadReads", { to: "off" }], ["loadReadsCheck", {}], ["loadReads", "x"], ["loadReadsCheck", null]]) {
      const unknown = JSON.stringify(await askAs(w, who, "noSuchThing", args));
      w.sheet.reset();
      const r = await askAs(w, who, action, args);
      assert.equal(r.ok, false);
      assert.equal(JSON.stringify(r), unknown, who + " " + action);
      assert.equal(w.sheet.calls.batchGet, undefined);
      assert.ok((w.sheet.calls.getSheetByName || 0) <= 4, "People, and no more");
      assert.equal("LOAD_READS" in w.fake.props, false);
    }
    said[who] = await askAs(w, who, "loadReadsCheck", {});
  }
  assert.deepEqual(HOLDERS.map((who) => said[who].error), ["bad_input", "bad_input", "bad_input", "bad_input", "bad_input", "bad_key"]);
  const refused = w.w.wrappedView_;
  w.w.wrappedView_ = () => { throw new Error("boom"); };
  assert.equal((await askAs(w, "owner", "loadReads", { to: "on" })).ok, false);
  w.w.wrappedView_ = refused;
  assert.equal("LOAD_READS" in w.fake.props, false);
  const list = (name) => Array.from(require("node:vm").runInContext(name, w.w));
  for (const a of list("LOAD_READS_ACTIONS_")) for (const l of ["CHECK_ACTIONS_", "CLAUDE_ACTIONS_", "VIEWER_ACTIONS_"]) assert.equal(list(l).includes(a), false);
  assert.equal(/loadReads|LOAD_READS/.test(fs.readFileSync(path.join(__dirname, "..", "backend", "Mcp.js"), "utf8")), false, "no tool of the connector");
});

test("loadReads: the owner turns it on and off and is told how it stands; nothing else moves", async () => {
  const w = world();
  const rev = Number(w.fake.props.REV);
  const others = () => JSON.stringify([{ ...w.fake.props, LOAD_READS: null, SEEN: null }, w.fake.tables]);
  const before = others();
  const ask = async (args) => { w.fake.resetCalls(); const r = await askAs(w, "owner", "loadReads", args); assert.equal(w.fake.calls.withLock_, undefined); assert.equal(w.fake.calls.appendObj_, undefined); return r; };
  assert.deepEqual(await ask({}), { ok: true, data: { reads: "off" }, rev });
  assert.deepEqual(await ask({ to: "on" }), { ok: true, data: { reads: "on" }, rev });
  assert.equal(w.fake.props.LOAD_READS, "fast");
  assert.deepEqual((await ask({})).data, { reads: "on" });
  w.sheet.reset();
  await askAs(w, "member", "load", {});
  assert.equal(w.sheet.calls.batchGet, 2, "the very next load");
  for (const to of ["fast", "", null, true, 1, ["on"], {}]) assert.equal((await ask({ to })).error, "bad_input");
  assert.equal(w.fake.props.LOAD_READS, "fast");
  assert.deepEqual((await ask({ to: "off" })).data, { reads: "off" });
  assert.equal(w.fake.props.LOAD_READS, "off");
  assert.ok(others() === before, "no cell, no other property");
});

test("loadReadsCheck: each tab the same or different, the columns that make it slower, the times; never a cell, a row or a key; nothing written", async () => {
  for (const sw of [undefined, "fast"]) {
    const w = world({ change: (g, set) => { set("Stays", 2, "first_night", date(50384, "10 Dec")); set("Stops", 3, "note", error("#N/A")); delete g.Bags; } });
    if (sw) w.fake.props.LOAD_READS = sw;
    const kept = JSON.stringify([w.fake.props, w.grids]);
    w.fake.resetCalls();
    const r = await askAs(w, "owner", "loadReadsCheck", {});
    // A tab this Sheet lacks: Google refuses the whole request, so the quick way was not compared.
    assert.equal(r.data.refused, true);
    assert.ok(r.data.tabs.every((t) => t.is === "same" && t.way === "slower"));
    w.grids.Bags = [P.TABS.Bags.slice()];
    const { data } = await askAs(w, "owner", "loadReadsCheck", {});
    assert.deepEqual(Object.keys(data).sort(), ["moved", "ms", "reads", "refused", "tabs"]);
    assert.deepEqual([data.moved, data.refused, data.reads], [false, false, sw ? "on" : "off"]);
    assert.deepEqual(data.tabs.map((t) => t.tab), Array.from(w.w.LOAD_TABS_));
    for (const t of data.tabs) assert.deepEqual(t, { tab: t.tab, is: "same", way: /^(Stays|Stops)$/.test(t.tab) ? "slower" : "fast", columns: t.tab === "Stays" ? ["first_night"] : t.tab === "Stops" ? ["note"] : [] });
    assert.ok(Object.values(data.ms).every((n) => typeof n === "number"));
    for (const c of ["withLock_", "setProp_", "setProps_", "appendObj_"]) assert.equal(w.fake.calls[c], undefined, c);
    assert.equal(w.sheet.calls.flush, undefined);
    w.grids.Bags = undefined;
    assert.equal(JSON.stringify([w.fake.props, w.grids]), kept);
  }
});

test("loadReadsCheck finds any difference in either quick way, in kind too, and says only which tab", async () => {
  const w = world();
  const real = { readTables_: w.w.readTables_, readTab_: w.w.readTab_ };
  const spoil = {
    "a word for a number": (t) => { t.rows[0][3] = String(t.rows[0][3]); },
    "another value": (t) => { t.rows[0][1] = "secret words"; },
    "a row less": (t) => { t.rows.pop(); },
    "a row more": (t) => { t.rows.push(t.rows[0]); },
    "a column less": (t) => { t.headers.pop(); t.rows.forEach((r) => r.pop()); },
    "a column by another name": (t) => { t.headers[1] = "secret words"; },
  };
  for (const [name, fn] of Object.entries(spoil)) {
    for (const way of ["readTables_", "readTab_"]) {
      w.w[way] = way === "readTables_" ? (tabs, told) => { const t = real.readTables_(tabs, told); fn(t.Expenses); return t; } : (tab) => { const t = real.readTab_(tab); if (tab === "Expenses") fn(t); return t; };
      for (const k of Object.keys(w.fake.cache)) delete w.fake.cache[k];
      const r = await askAs(w, "owner", "loadReadsCheck", {});
      w.w[way] = real[way];
      assert.deepEqual(r.data.tabs.filter((t) => t.is !== "same").map((t) => t.tab), ["Expenses"], name + ", " + way);
      const said = JSON.stringify(r) + w.fake.logged.join() + w.fake.consoleLines.join();
      for (const secret of ["secret words", w.keys.owner, "made-up-sheet", ...w.grids.Stops.slice(1).map((x) => x[3])]) assert.equal(said.includes(secret), false);
    }
  }
});

test("loadReadsCheck says when the revision moved while it read, and when Google refused or the minute was used up", async () => {
  const w = world();
  w.sheet.before = (n) => { if (n === 1) w.fake.props.REV = String(Number(w.fake.props.REV) + 1); };
  const r = await askAs(w, "owner", "loadReadsCheck", {});
  assert.equal(r.data.moved, true);
  assert.equal(r.rev, Number(w.fake.props.REV));
  w.sheet.before = null;
  assert.equal((await askAs(w, "owner", "loadReadsCheck", {})).data.moved, false);
  for (const fails of [() => true, (n) => n % 2 === 0]) {
    const f = world();
    f.sheet.fails = fails;
    const got = (await askAs(f, "owner", "loadReadsCheck", {})).data;
    assert.equal(got.refused, true);
    assert.ok(got.tabs.every((t) => t.is === "same"));
  }
  const full = world();
  full.w.tablesRoom_ = () => false;
  assert.equal((await askAs(full, "owner", "loadReadsCheck", {})).data.refused, true);
  assert.equal(full.sheet.calls.batchGet, undefined);
});

test("sameRows and slowColumns", () => {
  const d = (ms) => new Date(ms);
  assert.equal(P.sameRows(null, null), true);
  assert.equal(P.sameRows(null, []), false);
  assert.equal(P.sameRows([], null), false);
  assert.equal(P.sameRows([{ a: "x", b: 1 }, { a: "", b: "" }], [{ a: "x", b: 1 }]), true, "an empty row at the end");
  assert.equal(P.sameRows([{ a: "" }, { a: "x" }], [{ a: "x" }]), false, "but not above another");
  assert.equal(P.sameRows([{ a: "x" }], [{ a: "x" }, { a: "" }]), false);
  assert.equal(P.sameRows([{ a: d(5) }], [{ a: d(5) }]), true);
  for (const [a, b] of [[1, "1"], [d(5), 5], [d(5), d(6)], [true, "TRUE"], ["", 0], ["x", "x "]]) assert.equal(P.sameRows([{ a }], [{ a: b }]), false, String(a));
  assert.equal(P.sameRows([{ a: 1 }], [{ b: 1 }]), false);
  assert.deepEqual(P.slowColumns("Days", [{ date: d(5), title: "#N/A", mine: d(5) }, { date: "x" }]), ["date", "title"], "a column somebody added by hand is not named");
  assert.deepEqual(P.slowColumns("Days", null), []);
});
