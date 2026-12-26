// The real backend in memory. createFakeBackend(seed, { clock }) evaluates the
// actual backend/Pure.js, Actions.js, Money.js and Mcp.js source over
// in-memory versions of the storage primitives they use, so tests exercise
// the real action and connector code. The in-memory sheet helpers mirror backend/Sheets.js: same sanitising
// on write, only patched columns written, same return values, and cells read
// back the way Sheets hands them back (a stored "'=x" reads as "=x").
//
// seed = { expenses?, payments?, people?, days?, stops?, stays?, planner?,
// plannerId? } (see constraints R6). planner: the planner sheet's Payments tab
// as rows (row 1 its column names; null: the planner has no Payments tab);
// plannerId: PLANNER_ID in Script Properties; paymentProblems: { at, list, more }, kept as PAYMENT_PROBLEMS; todoProblems: the same, kept as TODO_PROBLEMS; missingColumns: ["Tab.column", ...]
// an older Sheet lacks until migrate (ensureColumns_) adds them; missingTabs:
// ["Tab", ...] an older Sheet lacks altogether until migrate adds them;
// meals: Meals rows in the Sheet's own column names (date, meal, rank, ...);
// bags: Bags rows in the Sheet's own column names (flight, who, cabin_kg, ...);
// trip: { key: value } patches to the Trip tab (start: "2037-12-09"); daysBefore:
// Days rows in the Sheet's column names put above the seeded days, in order
// (the 12-day trip of tests/fixtures/dec9.json);
// plannerTabs: { "Book Now": rows, "Change Log": rows } the planner's other
// tabs, as Sheets hands them back from A1 (a tab left out is not there).
// stops and stays are arrays in API shape (deleted: true marks
// one deleted), each logged as added by Mika; days is a per-date patch in the
// Sheet's own column names.
// The returned function takes a request body and resolves to the envelope.
// Options: clock (() => ISO string); test-only: lockFails (() => boolean;
// each true is a busy lock that made the caller wait 8 s: fake.lockWaitedMs()),
// keepsApostrophe (Sheets hands back a text cell's leading ' verbatim).
// Test handles: fake.tables (live rows per tab), fake.requests (every body
// received, including those the connector hands to handle_), fake.mcp(msg,
// params) (the Claude connector: mcp_, as doPost calls it for a JSON-RPC body),
// fake.claudeLinkOf(name) (test-only: that person's own connector token, or null),
// fake.beforeConnectorWrite (test-only: set it to run code just before a
// request the connector makes reaches handle_), fake.primitives (the in-memory helpers), fake.props (Script
// Properties), fake.propReads (every Script Properties key read, in order),
// fake.setRate(rate, source, usd) (today's rate and where it came from: "live",
// "last" or "fallback"; default 111, "live"; usd: US dollars per Canadian
// dollar, default null, none known), fake.planner ({ rows, fails,
// reads }: the planner's Payments tab; fails makes reading it throw, with the
// planner's id in the error's text; reads counts the reads; also tabs (the
// other tabs by name, which its writes change as Sheets would), writes (every
// write the planner received, in order: { kind: "cell", tab, cell, value } or
// { kind: "append", tab, headerRow, values }), cellFails and appendFails (make
// that kind of write throw, received as nothing; cellFails may also be a
// function (cell, value) => boolean), lockFails (the planner lock
// can't be had), calls (every planner read or write, in order: { op, tab,
// appLock, plannerLock }: whether the app's lock and the planner lock were
// held at that moment), between (test-only: a function run once, just
// before the planner lock is taken: another hand editing the planner),
// formulas and spilled ({ tab: { cell: ... } }: cells the planner computes,
// by a formula in the cell or one spilled into it) and formulaFails (the
// computed check's read fails)),
// fake.desk ({ answer(payload) -> object | null | throws, calls }: the ticket
// shelf, the newsletter desk as deskPost_ reaches it; calls lists each payload
// it was sent, key included; set: TICKET_DESK_URL and TICKET_DESK_KEY present,
// from seed.desk === true), fake.cache (the script cache: { key: value }),
// fake.tableReads
// (whole reads per tab: readTable_, or one of load's tabs), fake.geocoder ({ answer(query, region) }: the
// stand-in for Apps Script's geocoder; default finds nothing), fake.calls
// (issue 16: every storage primitive the backend called, by name, and for
// the Sheet reads and getProp_ also by tab or key, as "readTable_:People";
// a test may zero it with fake.resetCalls()).
//
// The Photo Desk (backend/Photos.js): the Sheets advanced service is played
// by an in-memory one over separate spreadsheets (fake.sheets: { books: id ->
// { title, tabs: { name: rows } } with rows arrays of cells from row 1,
// calls: every request { op, id, range }, fails: (op, id, range) => true
// makes that request throw (a 429), created: how many were made }). Appends
// land on the first empty row under the header, as Sheets' table rule does
// for these tabs. Each tab keeps its sheet id and column count (books[id].meta),
// and a batchGet whose range names a tab that is not there, or columns past
// the tab's edge, throws as Sheets does. seed.photoDesk = { frames: [[n, date,
// daily, line, from, to, stop, cue, tip], ...] (up to nine cells), quiet:
// [[date, from, to, why], ...], old: true (the index book as version 86/87
// made it: Frames of four columns, no Picks or Quiet tab) } makes the ten
// books as migrate would and turns PHOTO_DESK on (no seed: the desk is off,
// nothing made). fake.photoBooks() lists their ids (test
// only). fake.photoGate (test-only): an async function run before each
// addPhoto reaches the backend; it may hold it (a hanging upload) and, when
// it resolves "fail", the request answers as if it never got there
// (a network failure, thrown). Script-cache keys starting "photo_" or "wrap_"
// expire after the seconds they were put for (real time); others never do.
//
// The optional section (backend/Wrapped.js) keeps its books in the same
// in-memory Sheets. seed.wrapped = { switch: "off" | "owner" | "all", pack,
// assets: { id: Buffer } } makes the nine books as migrate would, stores every
// piece and the pack as an upload and a publish would, and sets WRAPPED (left
// out when switch is) and WRAPPED_LIVE; pack is what wrappedPublish takes (its
// v is worked out when it has none; no pack: books only). No seed: nothing is
// made and the section is off. seed.wrapped.lock = { a, p, base, on }: the
// pack's lock (base64 keys, the host's path), put and turned by the backend's
// own functions; without it there is none. fake.wrappedBooks() lists the books' ids (test
// only). fake.wrappedGate (test-only): as photoGate, for each wrappedPieces.
//
// Places (backend/Places.js): Google Places as UrlFetchApp reaches it, made
// up. fake.places = { answer(req) -> { code, text } (or it throws), calls }:
// each request is recorded as { url, method, headers, payload } in calls and
// answered by answer (default { code: 404, text: "{}" }). PLACES_KEY is not in
// Script Properties unless a test sets it (fake.props.PLACES_KEY).

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

const BACKEND = path.join(__dirname, "..", "backend");
const script = (name) => new vm.Script(fs.readFileSync(path.join(BACKEND, name), "utf8"), { filename: path.join(BACKEND, name) });
const PURE = script("Pure.js");
const ACTIONS = script("Actions.js");
const MONEY = script("Money.js");
const MCP = script("Mcp.js");
const KEYS = script("Keys.js");
const SETUP = script("Setup.js");
const FLIGHTS = script("Flights.js");
const PHOTOS = script("Photos.js");
const WRAPPED = script("Wrapped.js");
// Places (backend/Places.js)
const PLACES = script("Places.js");
const LOADREADS = script("LoadReads.js");

const TRIP_KEY = "test-key";
// The release check's key in tests (the real one lives outside the repo):
// the fake's CHECK_KEY_HASH is this key's hash, not CheckKey.js's.
const CHECK_KEY = "test-check-key";
const sha256 = (t) => crypto.createHash("sha256").update(String(t), "utf8").digest("hex");
const CLAUDE_TOKEN = "claude-token";
// CLAUDE_SEED in tests: every person's own connector token is worked out from it (Keys.js).
const CLAUDE_SEED = "claude-seed";
const RATE = 111;
const SHEET_URL = "https://example.test/sheet";

const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

// What Sheets hands back for a stored cell under setup()'s formatting (see
// isTextColumn in Pure.js). Which way Sheets treats a leading apostrophe in a
// plain-text cell is not yet verified, so both are modelled: by default it is
// the "treat as text" marker and is dropped; with keepsApostrophe a text cell
// hands it back verbatim. (rowToObj then undoes the escape either way.)
// A plain-text column gives back a string even when a number or boolean was
// written; any other column turns a string that looks like a number or
// TRUE/FALSE into a number or boolean.
function readCell(text, v, keepsApostrophe) {
  if (v === undefined || v === null) return "";
  if (typeof v === "string" && v.charAt(0) === "'") return text && keepsApostrophe ? v : v.slice(1);
  if (text) {
    if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
    return String(v);
  }
  if (typeof v === "string") {
    const t = v.trim();
    if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
    if (/^(true|false)$/i.test(t)) return t.toUpperCase() === "TRUE";
  }
  return v;
}

// "YYYY-MM-DD" at this ISO instant in the zone tz.
function dayIn(iso, tz) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

function createFakeBackend(seed, { clock, lockFails, keepsApostrophe = false } = {}) {
  const now = clock || (() => new Date().toISOString());
  const world = vm.createContext({});
  PURE.runInContext(world);
  const P = world;

  const tables = {};
  for (const tab of Object.keys(P.TABS)) tables[tab] = [];
  // Seeded Log rows are not writes, so REV starts at 0 even when seeded (an
  // unset REV would otherwise fall back to the Log's highest id).
  const props = { TRIP_KEY, CLAUDE_TOKEN, CLAUDE_SEED, REV: "0" };
  if (seed && seed.plannerId) props.PLANNER_ID = seed.plannerId;
  // paymentsPulledAt: when the planner's payments were last pulled (as if a phone just had).
  if (seed && seed.paymentsPulledAt) props.PAYMENTS_PULLED_AT = seed.paymentsPulledAt;
  // paymentProblems: the last pull's list as load hands it back ({ at, list, more }).
  if (seed && seed.paymentProblems) props.PAYMENT_PROBLEMS = JSON.stringify(seed.paymentProblems);
  // todoProblems: the last Book Now pull's list as load hands it back ({ at, list, more }).
  if (seed && seed.todoProblems) props.TODO_PROBLEMS = JSON.stringify(seed.todoProblems);
  const planner = {
    rows: seed && seed.planner !== undefined ? copy(seed.planner) : [], fails: false, reads: 0,
    tabs: copy((seed && seed.plannerTabs) || {}), writes: [], cellFails: false, appendFails: false,
    lockFails: false, calls: [], between: null, formulas: {}, spilled: {}, formulaFails: false,
  };
  const held = { app: false, planner: false };
  const plannerCall = (op, tab, cell) => planner.calls.push({ op, tab, ...(cell ? { cell } : {}), appLock: held.app, plannerLock: held.planner });
  const missing = new Set((seed && seed.missingColumns) || []);
  const missingTabs = new Set((seed && seed.missingTabs) || []);
  const tableReads = {};
  const sheetCalls = { hasTab: 0, hasColumn: 0, orNull: 0 };
  const propReads = [];
  const rate = { rate: RATE, source: "live", usd: null };
  const cache = {}; // the script cache, for the trip key
  let lockWaited = 0; // ms the in-memory lock has made callers wait
  // The stand-in geocoder (Env.js geocode_): answer(query, region) -> { lat, lng } | null, or throws.
  const geocoder = { answer: () => null };
  // The ticket shelf (Env.js deskPost_): answer(payload) stands in for the desk's web app.
  const desk = { answer: (body) => body.action === "plannercheck" && seed ? seed.plannerCheck || null : null, calls: [] };
  // The airports' flight feeds (Env.js flightFetch_): answer(req) -> { code, text } | null, or throws
  // (made-up answers only); calls lists each request ({ method, url, body }). Default: no answer.
  const flightFeed = { answer: () => null, calls: [] };
  if (seed && seed.desk) {
    props.TICKET_DESK_URL = "https://script.google.com/macros/s/desk-invented/exec";
    props.TICKET_DESK_KEY = "desk-key-invented-" + "5".repeat(46);
  }
  const scriptCache = {};
  const cacheEnds = {}; // "photo_" and "wrap_" keys: when each runs out (ms)
  const sheets = fakeSheets();
  // The owner's run log (Logger.log) and the executions log (console.error).
  const logged = [];
  const consoleLines = [];

  const headers = (tab) => {
    const h = P.TABS[tab];
    if (!h || missingTabs.has(tab)) throw new Error("Missing tab: " + tab + ". Run setup().");
    return h.filter((col) => !missing.has(tab + "." + col));
  };
  const cellOut = (tab, h, v) => readCell(P.isTextColumn(tab, h), v, keepsApostrophe);
  // Same path as the real readTable_: cells as Sheets hands them back, then rowToObj.
  const readRow = (tab, stored) => {
    const h = headers(tab);
    return P.rowToObj(h, h.map((col) => cellOut(tab, col, stored[col])));
  };

  // A whole tab as the real readTables_ and readTab_ hand it on, counted as read once.
  const wholeTab = (tab) => {
    const h = headers(tab);
    tableReads[tab] = (tableReads[tab] || 0) + 1;
    return { headers: h.slice(), rows: tables[tab].map((r) => h.map((col) => cellOut(tab, col, r[col]))) };
  };

  const primitives = {
    readTable_(tab) {
      headers(tab);
      tableReads[tab] = (tableReads[tab] || 0) + 1;
      return tables[tab].map((r) => readRow(tab, r));
    },
    appendObj_(tab, obj, readBack) {
      const h = headers(tab);
      const cells = P.objToRow(h, obj);
      const stored = {};
      h.forEach((col, i) => { stored[col] = cells[i]; });
      tables[tab].push(stored);
      if (readBack) return readRow(tab, stored);
    },
    updateWhere_(tab, column, value, patch) {
      if (value === "" || value === null || value === undefined) return null;
      const h = headers(tab);
      if (h.indexOf(column) === -1) return null;
      for (const stored of tables[tab]) {
        if (P.cellDate_(P.unsanitizeCell(cellOut(tab, column, stored[column]))) !== String(value)) continue;
        for (const key of Object.keys(patch)) {
          if (h.indexOf(key) === -1 || patch[key] === undefined) continue;
          stored[key] = patch[key] === null ? "" : P.sanitizeCell(patch[key]);
        }
        return readRow(tab, stored);
      }
      return null;
    },
    updateById_(tab, id, patch) {
      return primitives.updateWhere_(tab, "id", id, patch);
    },
    // Same as Sheets.js: rows written below the last as one block.
    appendObjs_(tab, objs) {
      for (const obj of objs) primitives.appendObj_(tab, obj);
    },
    // Same as Sheets.js: one column's cells from row 2 down, as Sheets hands them back.
    columnValues_(tab, column) {
      const h = headers(tab);
      if (h.indexOf(column) === -1) return [];
      return tables[tab].map((r) => readRow(tab, r)[column]);
    },
    // Same as Sheets.js: one column's cells in the given sheet rows (2 is the first row under the header).
    cellsAt_(tab, column, rowNums) {
      headers(tab);
      return rowNums.map((n) => (tables[tab][n - 2] ? readRow(tab, tables[tab][n - 2])[column] : ""));
    },
    // Places (backend/Places.js): same as Sheets.js setCellAt_, one cell
    // written as text, sanitised like updateWhere_; false when the tab lacks the column.
    setCellAt_(tab, column, rowNum, value) {
      const h = headers(tab);
      if (h.indexOf(column) === -1) return false;
      while (tables[tab].length < rowNum - 1) tables[tab].push({});
      tables[tab][rowNum - 2][column] = value === null || value === undefined ? "" : P.sanitizeCell(value);
      return true;
    },
    // Same as Sheets.js: deletes those sheet rows.
    deleteRowsAt_(tab, rowNums) {
      headers(tab);
      for (const n of [...rowNums].sort((x, y) => y - x)) tables[tab].splice(n - 2, 1);
    },
    // Adds the tabs and columns an older Sheet lacked (seed.missingTabs and
    // seed.missingColumns), in TABS order, a new tab's columns one by one.
    ensureColumns_() {
      const added = [];
      for (const tab of Object.keys(P.TABS)) for (const col of P.TABS[tab]) if (missingTabs.has(tab) || missing.has(tab + "." + col)) added.push(tab + "." + col);
      missing.clear();
      missingTabs.clear();
      return added;
    },
    hasColumn_(tab, col) {
      sheetCalls.hasColumn++;
      return headers(tab).indexOf(col) !== -1;
    },
    hasTab_(tab) {
      sheetCalls.hasTab++;
      return Boolean(P.TABS[tab]) && !missingTabs.has(tab);
    },
    // Same as Sheets.js: one lookup and one read of a tab, null when it is missing or lacks a column.
    readTableOrNull_(tab, columns) {
      sheetCalls.orNull++;
      if (!P.TABS[tab] || missingTabs.has(tab)) return null;
      const h = headers(tab);
      if (columns.some((c) => h.indexOf(c) === -1)) return null;
      tableReads[tab] = (tableReads[tab] || 0) + 1;
      return tables[tab].map((r) => readRow(tab, r));
    },
    // Same as Sheets.js: the tabs load reads, all at once ({ tab: { headers,
    // rows } }, cells as Sheets hands them back). The API refuses the whole
    // request when a tab is not there: {}, and each is then read by readTab_.
    readTables_(tabs) {
      if (tabs.some((t) => !P.TABS[t] || missingTabs.has(t) || !tables[t])) return {};
      const out = {};
      for (const tab of tabs) out[tab] = wholeTab(tab);
      return out;
    },
    // Same as Sheets.js: one whole tab, null when it is not there.
    readTab_(tab) {
      return !P.TABS[tab] || missingTabs.has(tab) ? null : wholeTab(tab);
    },
    getProp_(key) {
      propReads.push(key);
      return Object.prototype.hasOwnProperty.call(props, key) ? props[key] : null;
    },
    // Same as Env.js: the cached key, Script Properties only on a miss.
    tripKey_() {
      if (cache.TRIP_KEY) return cache.TRIP_KEY;
      const key = Object.prototype.hasOwnProperty.call(props, "TRIP_KEY") ? props.TRIP_KEY : null;
      if (key) cache.TRIP_KEY = key;
      return key;
    },
    setProp_(key, value) {
      props[key] = String(value);
    },
    delProp_(key) {
      delete props[key];
    },
    // Test-only: lockFails() returning true plays a lock that never frees up
    // (same envelope as Env.js withLock_).
    // A lock that is not freed waits its 8 seconds first (lockWaited; or
    // waitMs), as tryLock does, so the connector's retry timing can be tested.
    // calls.lockFlush: how often it ended by flushing the trip Sheet (not with propsOnly).
    withLock_(fn, waitMs, propsOnly) {
      if (lockFails && lockFails()) {
        lockWaited += typeof waitMs === "number" && waitMs > 0 ? waitMs : 8000;
        return { ok: false, error: "busy", message: "Someone else is saving right now. Try again in a moment." };
      }
      const was = held.app;
      held.app = true;
      try {
        return fn();
      } finally {
        if (propsOnly !== true) calls.lockFlush = (calls.lockFlush || 0) + 1;
        held.app = was;
      }
    },
    // Same as Env.js: the planner lock, a different lock; null when busy.
    withPlannerLock_(fn) {
      if (typeof planner.between === "function") {
        const f = planner.between;
        planner.between = null;
        f();
      }
      if (planner.lockFails) return null;
      const was = held.planner;
      held.planner = true;
      try {
        return fn();
      } finally {
        held.planner = was;
      }
    },
    geocode_: (q, region) => geocoder.answer(q, region),
    // Same as Env.js: null when the desk is not set up or its answer is not an object; never throws.
    deskPost_(payload) {
      if (!props.TICKET_DESK_URL || !props.TICKET_DESK_KEY) return null;
      const body = { ...copy(payload), k: props.TICKET_DESK_KEY };
      desk.calls.push(copy(body));
      try {
        const got = desk.answer(copy(body));
        return got && typeof got === "object" ? copy(got) : null;
      } catch {
        return null;
      }
    },
    deskReady_: () => !!props.TICKET_DESK_URL && !!props.TICKET_DESK_KEY,
    // Same as Env.js: a zone's offset from UTC in minutes at an instant; null when it can't be read.
    zoneOffsetMin_(tz, ms) {
      try {
        const p = {};
        for (const x of new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(ms))) p[x.type] = x.value;
        return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - Math.floor(ms / 60000) * 60000) / 60000);
      } catch {
        return null;
      }
    },
    // Same as Env.js: only the two feeds' own addresses; null when it could not be made; never throws.
    flightFetch_(req) {
      if (!req || (req.url.indexOf(P.FL_HND_URL_) !== 0 && req.url.indexOf(P.FL_NRT_URL_) !== 0)) return null;
      flightFeed.calls.push(copy(req));
      try {
        const got = flightFeed.answer(copy(req));
        return got && typeof got === "object" ? { code: got.code, text: String(got.text) } : null;
      } catch {
        return null;
      }
    },
    // Same as Sheets.js (issue 155): a print of the named tabs the Sheet has,
    // every stored cell, in the order given; null when none is there.
    // Test-only: a test changes fake.tables directly to play an edit made
    // outside the app (the Sheets API, a script).
    planPrint_(tabs) {
      const parts = tabs.filter((t) => P.TABS[t] && !missingTabs.has(t)).map((t) => [t, tables[t]]);
      return parts.length ? sha256(JSON.stringify(parts)) : null;
    },
    cacheGet_(key) {
      if (Object.prototype.hasOwnProperty.call(cacheEnds, key) && Date.now() >= cacheEnds[key]) {
        delete scriptCache[key];
        delete cacheEnds[key];
      }
      return Object.prototype.hasOwnProperty.call(scriptCache, key) ? scriptCache[key] : null;
    },
    cachePut_(key, value, seconds) {
      scriptCache[key] = String(value);
      if (/^(photo|wrap)_/.test(String(key)) && typeof seconds === "number") cacheEnds[key] = Date.now() + seconds * 1000;
    },
    // As the real one: a value over 100 KB is refused, and what is not there is no key of the answer.
    cacheGetAll_(keys) {
      const out = {};
      for (const key of keys) {
        const value = world.cacheGet_(key);
        if (value !== null) out[key] = value;
      }
      return out;
    },
    cachePutAll_(values, seconds) {
      for (const value of Object.values(values)) if (Buffer.byteLength(String(value)) > 100000) throw new Error("Argument too large: value");
      for (const [key, value] of Object.entries(values)) world.cachePut_(key, value, seconds);
    },
    cacheDropAll_(keys) {
      for (const key of keys) world.cacheDrop_(key);
    },
    cacheDrop_(key) {
      delete scriptCache[key];
      delete cacheEnds[key];
    },
    // Same as Env.js: here every cell is in the Sheet as soon as it is written.
    flush_() {},
    clockMs_: () => Date.now() + lockWaited,
    getRate_: () => rate.rate,
    rateProps_: () => [], // the rate is not kept in properties here
    getRateInfo_: () => ({ rate: rate.rate, source: rate.source, usd: rate.usd }),
    nowIso_: () => now(),
    sheetUrl_: () => SHEET_URL,
    // Same as Env.js: 20 letters and digits, starting with a letter.
    newId_: () => "m" + crypto.randomBytes(16).toString("hex").slice(0, 19),
    // Today in the Trip tab's zone, by this backend's clock.
    today_: () => dayIn(now(), world.tripInfo_().tz || "Asia/Tokyo"),
    claudeToken_: () => (Object.prototype.hasOwnProperty.call(props, "CLAUDE_TOKEN") && props.CLAUDE_TOKEN) || null,
    ensureClaudeToken_() {
      if (primitives.claudeToken_() || String(props.CLAUDE_OLD_RETIRED || "").trim().toLowerCase() === "yes") return;
      props.CLAUDE_TOKEN = crypto.randomBytes(16).toString("hex");
    },
    // Same as Env.js: HMAC-SHA256 in hex, and the seed of everyone's own
    // connector token (made when missing, kept when there).
    hmacHex_: (secret, text) => crypto.createHmac("sha256", String(secret)).update(String(text), "utf8").digest("hex"),
    claudeSeed_: () => (Object.prototype.hasOwnProperty.call(props, "CLAUDE_SEED") && props.CLAUDE_SEED) || null,
    // Same as Env.js: several Script Properties in one write.
    setProps_(values) {
      for (const k of Object.keys(values)) primitives.setProp_(k, values[k]);
    },
    ensureClaudeSeed_() {
      if (!primitives.claudeSeed_()) props.CLAUDE_SEED = crypto.randomBytes(32).toString("hex");
    },
    // Same as Env.js: several Script Properties in one read (recorded in
    // propReads as one entry, the keys joined by "+").
    getProps_(keys) {
      propReads.push(keys.join("+"));
      const out = {};
      for (const k of keys) out[k] = Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null;
      return out;
    },
    // Same as Env.js: PLANNER_ID, and the planner's Payments tab as the
    // Sheets API hands it back. Reading throws when it cannot read.
    plannerId_: () => (Object.prototype.hasOwnProperty.call(props, "PLANNER_ID") && props.PLANNER_ID) || null,
    // Same as Env.js: SHA-256 in hex, a new 64-hex personal key, and the
    // cached shared key forgotten.
    sha256Hex_: (t) => sha256(t),
    newPersonKey_: () => crypto.randomBytes(32).toString("hex"),
    forgetTripKey_() {
      delete cache.TRIP_KEY;
    },
    plannerRows_() {
      plannerCall("read", "Payments");
      planner.reads++;
      if (planner.fails) throw new Error("boom: Requested entity was not found: " + props.PLANNER_ID);
      return planner.rows === null ? null : copy(planner.rows);
    },
    // Same as Env.js: another planner tab from A1, null when it is not there.
    plannerTab_(tab) {
      plannerCall("read", tab);
      planner.reads++;
      if (planner.fails) throw new Error("boom: Requested entity was not found: " + props.PLANNER_ID);
      return Object.prototype.hasOwnProperty.call(planner.tabs, tab) ? copy(planner.tabs[tab]) : null;
    },
    // Same as Env.js: one cell ("E4") of a planner tab, written as given (RAW).
    plannerSetCell_(tab, cell, value) {
      plannerCall("cell", tab, cell);
      const fails = typeof planner.cellFails === "function" ? planner.cellFails(cell, value) : planner.cellFails;
      if (fails || !planner.tabs[tab]) throw new Error("boom: The caller does not have permission " + props.PLANNER_ID);
      const m = /^([A-Z]+)(\d+)$/.exec(cell);
      if (!m) throw new Error("bad cell " + cell);
      const col = m[1].split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const rows = planner.tabs[tab];
      const r = Number(m[2]) - 1;
      while (rows.length <= r) rows.push([]);
      while (rows[r].length <= col) rows[r].push("");
      rows[r][col] = value;
      // A plain value entered in the cell replaces any formula it held, as Sheets does.
      if (planner.formulas[tab]) delete planner.formulas[tab][cell];
      planner.writes.push({ kind: "cell", tab, cell, value: copy(value) });
    },
    // Same as Env.js: whether the planner computes a cell (row: the sheet's
    // row number, col: 0-based): a formula in it (planner.formulas[tab][cell]
    // = "=..."), or a value spilled into it by an array formula placed
    // elsewhere (planner.spilled[tab][cell] = true). A read that fails is
    // unknown (null), as in Env.js: the app then writes nothing and retries.
    plannerCellComputed_(tab, row, col) {
      const cell = P.colLetter(col) + row;
      plannerCall("formula", tab, cell);
      if (planner.fails || planner.formulaFails) return null;
      return Boolean((planner.formulas[tab] || {})[cell]) || Boolean((planner.spilled[tab] || {})[cell]);
    },
    // Same as Env.js: one row appended under the table whose header is
    // headerRow, as Sheets' own append with INSERT_ROWS does: a new row just
    // after the table's first run of filled rows below the header (so a blank
    // gap inside the sheet attracts it), inserted, never written over a row.
    // Like Sheets, it writes from the first non-empty cell of the header row
    // inside the given range, whatever column the range starts at.
    plannerAppendRow_(tab, headerRow, firstCol, values) {
      plannerCall("append", tab);
      if (planner.appendFails || !planner.tabs[tab]) throw new Error("boom: The caller does not have permission " + props.PLANNER_ID);
      const rows = planner.tabs[tab];
      let at = headerRow + 1;
      while (at <= rows.length && rows[at - 1] && rows[at - 1].some((c) => c !== "")) at++;
      while (rows.length < at - 1) rows.push([]);
      const head = rows[headerRow - 1] || [];
      let start = firstCol;
      while (start <= firstCol + values.length - 1 && (head[start] === undefined || head[start] === "")) start++;
      if (start > firstCol + values.length - 1) start = firstCol;
      rows.splice(at - 1, 0, new Array(start).fill("").concat(copy(values)));
      planner.writes.push({ kind: "append", tab, headerRow, values: copy(values) });
    },
    // Same as Env.js: the day at an ISO instant in a zone; "" when either cannot be read.
    dayIn_(iso, tz) {
      if (typeof iso !== "string" || !isFinite(Date.parse(iso))) return "";
      try {
        return dayIn(iso, tz);
      } catch {
        return "";
      }
    },
    // Same as Env.js: now in Toronto, "YYYY-MM-DD HH:MM ET", by this backend's clock.
    torontoNow_() {
      const parts = {};
      for (const p of new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now()))) parts[p.type] = p.value;
      return parts.year + "-" + parts.month + "-" + parts.day + " " + parts.hour + ":" + parts.minute + " ET";
    },
  };
  Object.assign(world, primitives);
  // Issue 16: every primitive the backend calls is counted (calls[name], and
  // calls["name:tab"] for the Sheet reads and getProp_), so a test can hold a
  // request to a budget of Sheet and Script Properties reads. Only calls the
  // backend makes through its global names count, not the fake's own.
  const calls = {};
  const BY_FIRST_ARG = ["readTable_", "readTab_", "readTableOrNull_", "columnValues_", "cellsAt_", "hasTab_", "hasColumn_", "getProp_"];
  for (const name of Object.keys(primitives)) {
    const f = primitives[name];
    if (typeof f !== "function") continue;
    world[name] = function (...args) {
      calls[name] = (calls[name] || 0) + 1;
      if (BY_FIRST_ARG.includes(name)) calls[name + ":" + args[0]] = (calls[name + ":" + args[0]] || 0) + 1;
      return f.apply(this, args);
    };
  }
  world.CHECK_KEY_HASH = sha256(CHECK_KEY);
  world.Sheets = sheets.api;
  world.Logger = { log: (t) => logged.push(String(t)) };
  world.console = { error: (t) => consoleLines.push(String(t)), log: (t) => consoleLines.push(String(t)), warn: (t) => consoleLines.push(String(t)) };
  // Places (backend/Places.js): UrlFetchApp as Places.js reaches Google, made up.
  const places = { answer: () => ({ code: 404, text: "{}" }), calls: [] };
  world.UrlFetchApp = {
    fetch(url, opts) {
      const o = opts || {};
      places.calls.push({ url: String(url), method: o.method, headers: copy(o.headers || {}), payload: o.payload === undefined ? undefined : String(o.payload) });
      const got = places.answer(copy({ url: String(url), method: o.method, headers: o.headers || {}, payload: o.payload }));
      const code = got && typeof got.code === "number" ? got.code : 0;
      const text = got && got.text !== undefined ? String(got.text) : "";
      return { getResponseCode: () => code, getContentText: () => text };
    },
  };
  KEYS.runInContext(world);
  SETUP.runInContext(world);
  ACTIONS.runInContext(world);
  FLIGHTS.runInContext(world);
  MONEY.runInContext(world);
  MCP.runInContext(world);
  PHOTOS.runInContext(world);
  WRAPPED.runInContext(world);
  // Places (backend/Places.js)
  PLACES.runInContext(world);
  LOADREADS.runInContext(world);
  // A request the connector hands to handle_ is recorded like one from a phone.
  const handle = world.handle_;

  seedWorld(P, primitives, tables, props, seed || {}, now);
  if (seed && seed.photoDesk) seedPhotoDesk(P, sheets, props, seed.photoDesk);
  if (seed && seed.wrapped) seedWrapped(P, sheets, props, seed.wrapped, now());
  if (seed && seed.wrapped && seed.wrapped.lock) {
    const { a, p, base, on } = seed.wrapped.lock;
    const live = P.wrappedLiveFrom(props.WRAPPED_LIVE);
    if (!live) throw new Error("seed.wrapped.lock: no pack");
    const had = new Set(Object.keys(scriptCache));
    const args = { v: live.v, a, p, base, cut: seed.wrapped.pack.piece / 4 };
    const ctx = () => ({ props, live, books: JSON.parse(props.WRAPPED_BOOKS), locks: P.wrappedLocksFrom(props.WRAPPED_LOCKS), lock: null, room: 0 });
    let said = world.wrappedLockPut_(args, ctx());
    if (said.ok && on) said = world.wrappedLockTurn_({ v: live.v, to: "on" }, ctx());
    if (!said.ok) throw new Error("seed.wrapped.lock: " + said.message);
    // As if it had been long ago: nothing of it is in the script cache or the counts.
    for (const k of Object.keys(scriptCache).filter((x) => !had.has(x))) world.cacheDrop_(k);
    for (const k of Object.keys(calls)) delete calls[k];
    sheets.calls.length = 0;
  }

  const requests = [];
  const answer = (body) => {
    let env;
    try {
      env = handle(body);
    } catch (e) {
      // Same as doPost's last-resort catch.
      env = { ok: false, error: "server", message: "Something went wrong on our side. Try again." };
    }
    return copy(env);
  };
  const fake = (request) => {
    const body = copy(request);
    requests.push(copy(body));
    if (body && body.action === "addPhoto" && typeof fake.photoGate === "function") {
      return Promise.resolve(fake.photoGate(copy(body))).then((said) => {
        if (said === "fail") throw new Error("network");
        return answer(body);
      });
    }
    if (body && body.action === "wrappedPieces" && typeof fake.wrappedGate === "function") {
      return Promise.resolve(fake.wrappedGate(copy(body))).then((said) => {
        if (said === "fail") throw new Error("network");
        return answer(body);
      });
    }
    return Promise.resolve(answer(body));
  };
  fake.photoGate = null;
  fake.wrappedGate = null;
  fake.wrappedBooks = () => {
    try {
      return JSON.parse(props.WRAPPED_BOOKS || "[]");
    } catch {
      return [];
    }
  };
  fake.sheets = sheets;
  fake.photoBooks = () => {
    try {
      return JSON.parse(props.PHOTO_BOOKS || "[]");
    } catch {
      return [];
    }
  };
  // The connector reaches the actions through handleAs_ with the holder
  // { kind: "claude" } (never with a key): such a request is recorded like
  // one from a phone, as { via: "claude", actor, action, args, holder }.
  const handleAs = world.handleAs_;
  world.handleAs_ = (holder, body) => {
    if (holder && holder.kind === "claude") {
      const seen = { holder: "claude", actor: holder.name, via: "claude", action: body.action, args: copy(body.args) };
      requests.push(copy(seen));
      // Test-only: fake.beforeConnectorWrite(body) runs between whatever the
      // connector did first and its request reaching the actions (another
      // phone's write landing in that gap).
      if (typeof fake.beforeConnectorWrite === "function") fake.beforeConnectorWrite(copy(seen));
    }
    return handleAs(holder, body);
  };
  // Test-only: a request through the connector's own path (handleAs_ as the
  // holder { kind: "claude" }, as Mcp.js makes it after its token check),
  // as `actor` (default the trip's first person). A phone's via: "claude" is
  // ignored by the backend (fix round 1).
  fake.claude = (action, args = {}, actor) => Promise.resolve(copy(world.handleAs_({ kind: "claude", name: actor || world.peopleNames_()[0] }, { action, args: copy(args) })));
  fake.mcp = (msg, params) => copy(world.mcp_(copy(msg), copy(params)));
  fake.tables = tables;
  fake.requests = requests;
  fake.primitives = primitives;
  fake.geocoder = geocoder;
  fake.calls = calls;
  fake.resetCalls = () => { for (const k of Object.keys(calls)) delete calls[k]; };
  fake.world = world; // test-only: replace a helper (e.g. make updateById_ throw)
  fake.lockWaitedMs = () => lockWaited;
  fake.lockHeld = () => held.app; // test-only: whether the app's lock is held right now
  // Test-only: what the Plan 1 backend (0a66cbd) answered to load, for a
  // phone still holding that cache: days, stops and stays as plainRow_ made
  // them (the Sheet's columns camel-cased, a Date cell as its date, an empty
  // cell ""; stops with deletedAt and no deleted; stays with no deleted_at
  // column yet), and the rest as now.
  fake.plan1Load = async () => {
    const env = await fake({ key: TRIP_KEY, action: "load", args: {} });
    requests.pop();
    const camel = (k) => k.replace(/_([a-z])/g, (m, c) => c.toUpperCase());
    const plain = (o, drop = []) => {
      const out = {};
      for (const k of Object.keys(o)) {
        if (drop.includes(k)) continue;
        const v = o[k];
        out[camel(k)] = v instanceof Date ? P.cellDate_(v) : v === null || v === undefined ? "" : v;
      }
      return out;
    };
    const rows = (tab) => primitives.readTable_(tab).filter((r) => String(r[tab === "Days" ? "date" : "id"] || "") !== "");
    return {
      rev: env.rev,
      data: {
        ...env.data,
        days: rows("Days").map((r) => plain(r)),
        stops: rows("Stops").map((r) => plain(r)),
        stays: rows("Stays").map((r) => plain(r, ["deleted_at"])),
      },
    };
  };
  fake.props = props;
  fake.logged = logged;
  fake.consoleLines = consoleLines;
  // Test-only: gives person `name` a personal key (as issueLinks would) and
  // returns it; PERSON_KEYS holds only its hash.
  fake.personKey = (name) => {
    const key = crypto.randomBytes(32).toString("hex");
    const keys = world.personKeys_();
    keys[name] = { hash: sha256(key), at: now() };
    world.setPersonKeys_(keys);
    return key;
  };
  // Test-only (issue 103): gives `name` a look-only link, written through
  // setViewerKeys_ as the owner's phone would; VIEWER_KEYS holds only its hash.
  fake.viewerKey = (name) => {
    const key = crypto.randomBytes(32).toString("hex");
    const keys = world.viewerKeys_();
    keys[name] = { hash: sha256(key), at: now() };
    world.setViewerKeys_(keys);
    return key;
  };
  // Test-only: the token person `name`'s Copy on You would give (their own
  // connector token), or null when they have none.
  fake.claudeLinkOf = (name) => world.claudeTokenFor_(name);
  fake.CHECK_KEY = CHECK_KEY;
  fake.planner = planner;
  fake.desk = desk;
  fake.flightFeed = flightFeed;
  // Places (backend/Places.js)
  fake.places = places;
  fake.cache = scriptCache;
  fake.tableReads = tableReads;
  fake.sheetCalls = sheetCalls;
  fake.propReads = propReads;
  fake.setRate = (r, source, usd) => {
    rate.rate = r;
    rate.source = source;
    if (usd !== undefined) rate.usd = usd;
  };
  return fake;
}

// Writes what setup() writes, then the seed's patches, items and Log rows.
// Not routed through handle_ (it must be able to set addedAt and the like),
// but every row goes through the same converters and sheet helpers.
function seedWorld(P, prim, tables, props, seed, now) {
  const rows = P.setupSeedRows();
  // daysBefore: Days rows (the Sheet's column names) above the seeded Dec 10 row, in order.
  for (const o of seed.daysBefore || []) prim.appendObj_("Days", o);
  for (const tab of ["Trip", "People", "Days"]) for (const o of rows[tab]) prim.appendObj_(tab, o);
  for (const [key, value] of Object.entries(seed.trip || {})) prim.updateWhere_("Trip", "key", key, { value });
  for (const [name, patch] of Object.entries(seed.people || {})) prim.updateWhere_("People", "name", name, patch);
  for (const [date, patch] of Object.entries(seed.days || {})) prim.updateWhere_("Days", "date", date, patch);

  const lastRow = (tab) => prim.readTable_(tab)[tables[tab].length - 1];
  const events = [];

  for (const given of seed.expenses || []) {
    const e = { rate: RATE, splitMode: "equal", splitVals: [], note: "", kind: "", deleted: false, ...copy(given) };
    if (e.addedBy === undefined) e.addedBy = e.paidBy;
    if (e.addedAt === undefined) e.addedAt = now();
    const row = P.expenseToRow(e);
    row.added_at = e.addedAt;
    if (e.deleted) row.deleted_at = e.addedAt;
    prim.appendObj_("Expenses", row);
    const saved = P.expenseFromRow(lastRow("Expenses"));
    const live = { ...saved, deleted: false };
    const base = { at: e.addedAt, who: e.addedBy, kind: "expense", ref: saved.id };
    events.push({ ...base, action: "add", summary: P.summarize("add", "expense", null, live), before: null, after: live });
    if (saved.deleted) events.push({ ...base, action: "delete", summary: P.summarize("delete", "expense", live, saved), before: live, after: saved });
  }

  for (const given of seed.payments || []) {
    const p = { seed: 1, rot: 0, removed: false, ...copy(given) };
    if (p.stampedBy === undefined) p.stampedBy = p.from;
    if (p.stampedAt === undefined) p.stampedAt = now();
    const row = P.paymentToRow(p);
    row.stamped_at = p.stampedAt;
    if (p.removed) row.removed_at = p.stampedAt;
    prim.appendObj_("Settlements", row);
    const saved = P.paymentFromRow(lastRow("Settlements"));
    const live = { ...saved, removed: false };
    const base = { at: p.stampedAt, who: p.stampedBy, kind: "payment", ref: saved.id };
    events.push({ ...base, action: "stamp", summary: P.summarize("stamp", "payment", null, live), before: null, after: live });
    if (saved.removed) events.push({ ...base, action: "unstamp", summary: P.summarize("unstamp", "payment", live, saved), before: live, after: saved });
  }

  for (const kind of ["stop", "stay"]) {
    const tab = kind === "stop" ? "Stops" : "Stays";
    const toRow = kind === "stop" ? P.stopToRow : P.stayToRow;
    const fromRow = kind === "stop" ? P.stopFromRow : P.stayFromRow;
    for (const given of seed[kind + "s"] || []) {
      const at = now();
      const row = toRow(given);
      row.deleted_at = given.deleted ? at : "";
      // A stop's own zone (Stops.tz) is typed in the Sheet only: no action writes it, so the seed puts it in the cell.
      if (kind === "stop" && typeof given.tz === "string") row.tz = given.tz;
      prim.appendObj_(tab, row);
      const saved = fromRow(lastRow(tab));
      const live = { ...saved, deleted: false };
      const base = { at, who: "Mika", kind, ref: saved.id };
      events.push({ ...base, action: "add", summary: P.summarize("add", kind, null, live), before: null, after: live });
      if (saved.deleted) events.push({ ...base, action: "delete", summary: P.summarize("delete", kind, live, saved), before: live, after: saved });
    }
  }

  // Meals rows in the Sheet's own column names (typed into the Sheet: no Log row).
  for (const o of seed.meals || []) prim.appendObj_("Meals", o);
  // Bags rows in the Sheet's own column names (typed into the Sheet: no Log row).
  for (const o of seed.bags || []) prim.appendObj_("Bags", o);

  // Log ids follow time order (a stable sort keeps each add before its delete).
  events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  events.forEach((ev, i) => {
    prim.appendObj_("Log", {
      id: i + 1, at: ev.at, who: ev.who, via: "app", action: ev.action, kind: ev.kind, ref: ev.ref, summary: ev.summary,
      before: ev.before ? JSON.stringify(ev.before) : "", after: JSON.stringify(ev.after), undoes: "", undone_by: "",
    });
  });
  if (events.length) props.LOGSEQ = String(events.length);
}

// The Sheets advanced service, in memory, for the Photo Desk's books
// (backend/Photos.js) and the optional section's (backend/Wrapped.js):
// create, batchUpdate, and Values.batchGet / append / update / clear /
// batchUpdate with A1 ranges. Cells keep their type as written (RAW).
function fakeSheets() {
  const books = {};
  const state = { books, calls: [], fails: null, created: 0 };
  const colNum = (letters) => letters.split("").reduce((n, c) => n * 26 + (c.charCodeAt(0) - 64), 0) - 1;
  const colName = (i) => {
    let s = "";
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  };
  const parse = (range) => {
    const m = /^([^!]+)!([A-Z]+)(\d*)(?::([A-Z]+)(\d*))?$/.exec(range);
    if (!m) throw new Error("Unable to parse range: " + range);
    const c1 = colNum(m[2]);
    const r1 = m[3] ? Number(m[3]) : 1;
    if (m[4] === undefined) return { tab: m[1], c1, r1, c2: c1, r2: m[3] ? r1 : Infinity };
    return { tab: m[1], c1, r1, c2: colNum(m[4]), r2: m[5] ? Number(m[5]) : Infinity };
  };
  // Sheets' own refusal of a range past a tab's columns.
  const edge = (id, range, p) => {
    const m = books[id].meta[p.tab];
    if (m && p.c2 !== Infinity && p.c2 >= m.columnCount) {
      throw new Error("Range ('" + p.tab + "'!" + range.split("!")[1] + ") exceeds grid limits. Max rows: 1000, max columns: " + m.columnCount);
    }
  };
  const tabOf = (id, name) => {
    const b = books[id];
    if (!b) throw new Error("Requested entity was not found.");
    if (!b.tabs[name]) throw new Error("Unable to parse range: " + name);
    return b.tabs[name];
  };
  const empty = (v) => v === undefined || v === null || v === "";
  const touch = (op, id, range) => {
    state.calls.push({ op, id, range });
    if (typeof state.fails === "function" && state.fails(op, id, range)) {
      const e = new Error("Quota exceeded for quota metric 'Read requests' (429)");
      throw e;
    }
  };
  const read = (id, range) => {
    const p = parse(range);
    const rows = tabOf(id, p.tab);
    edge(id, range, p);
    const out = [];
    const last = Math.min(p.r2, rows.length);
    for (let r = p.r1; r <= last; r++) {
      const row = rows[r - 1] || [];
      const cells = [];
      for (let c = p.c1; c <= p.c2; c++) cells.push(empty(row[c]) ? "" : row[c]);
      while (cells.length && empty(cells[cells.length - 1])) cells.pop();
      out.push(cells);
    }
    while (out.length && out[out.length - 1].length === 0) out.pop();
    return out;
  };
  const write = (id, range, values) => {
    const p = parse(range);
    const rows = tabOf(id, p.tab);
    values.forEach((vals, i) => {
      const r = p.r1 + i;
      while (rows.length < r) rows.push([]);
      vals.forEach((v, j) => {
        rows[r - 1][p.c1 + j] = v;
      });
    });
  };
  const wipe = (id, range) => {
    const p = parse(range);
    const rows = tabOf(id, p.tab);
    for (let r = p.r1; r <= Math.min(p.r2, rows.length); r++) {
      const row = rows[r - 1] || [];
      for (let c = p.c1; c <= Math.min(p.c2, row.length - 1); c++) row[c] = "";
    }
  };
  const copyCells = (v) => JSON.parse(JSON.stringify(v));
  state.api = {
    Spreadsheets: {
      create(spec) {
        touch("create", "", "");
        state.created++;
        const id = "fakebook" + crypto.randomBytes(16).toString("hex");
        const tabs = {};
        const meta = {};
        for (const s of spec.sheets || []) {
          const head = ((s.data && s.data[0] && s.data[0].rowData) || []).map((rd) => (rd.values || []).map((v) => (v.userEnteredValue ? v.userEnteredValue.stringValue : "")));
          tabs[s.properties.title] = head;
          const g = s.properties.gridProperties || {};
          meta[s.properties.title] = { sheetId: s.properties.sheetId, columnCount: g.columnCount || 26, rowCount: g.rowCount || 1000 };
        }
        books[id] = { title: spec.properties.title, tabs, meta, formats: [] };
        return { spreadsheetId: id };
      },
      // The tabs' properties (whatever `fields` asks, all of them are given).
      get(id, opts) {
        touch("get", id, (opts && opts.fields) || "");
        const b = books[id];
        if (!b) throw new Error("Requested entity was not found.");
        return { sheets: Object.keys(b.meta).map((title) => ({ properties: { sheetId: b.meta[title].sheetId, title, gridProperties: { columnCount: b.meta[title].columnCount } } })) };
      },
      // addSheet, appendDimension (COLUMNS) and repeatCell (kept in formats); others refused.
      batchUpdate(req, id) {
        touch("batchUpdate", id, "");
        const b = books[id];
        if (!b) throw new Error("Requested entity was not found.");
        const byId = (sheetId) => Object.keys(b.meta).find((t) => b.meta[t].sheetId === sheetId);
        const replies = [];
        for (const r of (req && req.requests) || []) {
          if (r.addSheet) {
            const p = r.addSheet.properties || {};
            if (b.meta[p.title]) throw new Error("A sheet with the name \"" + p.title + "\" already exists.");
            let sheetId = p.sheetId;
            if (sheetId === undefined) {
              sheetId = 1000;
              while (byId(sheetId) !== undefined) sheetId++;
            } else if (byId(sheetId) !== undefined) throw new Error("A sheet with id " + sheetId + " already exists.");
            const g = p.gridProperties || {};
            b.tabs[p.title] = [];
            b.meta[p.title] = { sheetId, columnCount: g.columnCount || 26, rowCount: g.rowCount || 1000, frozen: g.frozenRowCount || 0 };
            replies.push({ addSheet: { properties: { sheetId, title: p.title, gridProperties: { ...g } } } });
          } else if (r.appendDimension) {
            const t = byId(r.appendDimension.sheetId);
            if (t === undefined || r.appendDimension.dimension !== "COLUMNS") throw new Error("Invalid appendDimension");
            b.meta[t].columnCount += r.appendDimension.length;
            replies.push({});
          } else if (r.repeatCell) {
            const range = r.repeatCell.range || {};
            if (byId(range.sheetId) === undefined) throw new Error("No grid with id: " + range.sheetId);
            b.formats.push({ tab: byId(range.sheetId), ...range, type: r.repeatCell.cell.userEnteredFormat.numberFormat.type });
            replies.push({});
          } else throw new Error("Not played by the fake: " + Object.keys(r).join(","));
        }
        return { spreadsheetId: id, replies };
      },
      Values: {
        batchGet(id, opts) {
          touch("batchGet", id, (opts.ranges || []).join(","));
          return { spreadsheetId: id, valueRanges: opts.ranges.map((r) => {
            const values = read(id, r);
            return values.length ? { range: r, values: copyCells(values) } : { range: r };
          }) };
        },
        append(resource, id, range, opts) {
          touch("append", id, range);
          if (!opts || opts.valueInputOption !== "RAW") throw new Error("RAW only here");
          const p = parse(range);
          const rows = tabOf(id, p.tab);
          // The table from row 1 down: the first row under it with nothing in it.
          let r = 2;
          while (r <= rows.length && (rows[r - 1] || []).some((v) => !empty(v))) r++;
          const vals = copyCells(resource.values);
          // INSERT_ROWS inserts: with an empty row further up, what is below it moves down.
          if (opts.insertDataOption === "INSERT_ROWS" && r <= rows.length) rows.splice(r - 1, 0, ...vals.map(() => []));
          write(id, p.tab + "!A" + r, vals);
          const width = Math.max(...vals.map((v) => v.length));
          return { spreadsheetId: id, updates: { updatedRange: p.tab + "!A" + r + ":" + colName(width - 1) + (r + vals.length - 1), updatedRows: vals.length } };
        },
        update(resource, id, range, opts) {
          touch("update", id, range);
          if (!opts || opts.valueInputOption !== "RAW") throw new Error("RAW only here");
          write(id, range, copyCells(resource.values));
          return { spreadsheetId: id, updatedRange: range, updatedRows: resource.values.length };
        },
        clear(resource, id, range) {
          touch("clear", id, range);
          wipe(id, range);
          return { spreadsheetId: id, clearedRange: range };
        },
        // Several ranges in one request each, as the service has them.
        batchUpdate(resource, id) {
          touch("valuesBatchUpdate", id, resource.data.map((d) => d.range).join(","));
          if (resource.valueInputOption !== "RAW") throw new Error("RAW only here");
          for (const d of resource.data) write(id, d.range, copyCells(d.values));
          return { spreadsheetId: id };
        },
      },
    },
  };
  return state;
}

// The index book as versions 86 and 87 made it: Frames n | date | daily | line, no Picks or Quiet.
function oldIndexSpec(P) {
  const spec = JSON.parse(JSON.stringify(P.photoBookSpec(0)));
  spec.sheets = spec.sheets.filter((s) => s.properties.title !== "Picks" && s.properties.title !== "Quiet");
  const frames = spec.sheets.find((s) => s.properties.title === "Frames");
  frames.properties.gridProperties.columnCount = 4;
  frames.data[0].rowData[0].values = frames.data[0].rowData[0].values.slice(0, 4);
  return spec;
}

// The ten books as migrate makes them (photoSetup_), the frames (and quiet times) typed in, and the desk on.
function seedPhotoDesk(P, sheets, props, desk) {
  const ids = [];
  for (let i = 0; i <= P.PHOTO_LIMITS.books; i++) ids.push(sheets.api.Spreadsheets.create(i === 0 && desk.old ? oldIndexSpec(P) : P.photoBookSpec(i)).spreadsheetId);
  const frames = sheets.books[ids[0]].tabs.Frames;
  for (const f of desk.frames || []) frames.push(f.slice(0, desk.old ? 4 : 9));
  const quiet = sheets.books[ids[0]].tabs.Quiet;
  if (quiet) for (const q of desk.quiet || []) quiet.push(q.slice());
  props.PHOTO_BOOKS = JSON.stringify(ids);
  props.PHOTO_DESK = desk.off ? "off" : "on";
  sheets.calls.length = 0;
  sheets.created = 0;
}

// The nine books as migrate makes them (wrappedSetup_, its self-test noted as
// passed), every piece of the seed's assets, its pack live, and the switch.
function seedWrapped(P, sheets, props, given, at) {
  const ids = [];
  for (let i = 0; i <= P.WRAPPED_LIMITS.books; i++) ids.push(sheets.api.Spreadsheets.create(P.wrappedBookSpec(i)).spreadsheetId);
  const index = sheets.books[ids[0]].tabs;
  index.Probe.push(["passed", at]);
  const pack = given.pack ? copy(given.pack) : null;
  if (pack) {
    if (!pack.v) pack.v = sha256(JSON.stringify(pack)).slice(0, 12);
    const use = P.wrappedUse([]);
    const places = {};
    for (const { id, bytes } of P.wrappedAssets(pack)) {
      const buf = (given.assets || {})[id];
      if (!buf || buf.length !== bytes) throw new Error("seed.wrapped.assets lacks an asset its pack names");
      const text = Buffer.from(buf).toString("base64");
      const chars = P.wrappedPartChars(bytes, pack.piece);
      places[id] = chars.map((len, n) => {
        const book = P.wrappedBookFor(use, len);
        if (!book) throw new Error("seed.wrapped: no room");
        use[book - 1].rows++;
        use[book - 1].chars += len;
        const rows = sheets.books[ids[book]].tabs.Data;
        rows.push(Array.from(P.wrappedPieceRow(id, n, text.substr(n * pack.piece, len))));
        index.Pieces.push([id, n, chars.length, len, book, rows.length, at, ""]);
        return [book, rows.length, len];
      });
    }
    const said = P.validateWrappedPack(pack);
    if (!said.ok) throw new Error("seed.wrapped.pack: " + said.message);
    index.Packs.push(Array.from(P.wrappedPackRow(pack, places, at)));
    props.WRAPPED_LIVE = JSON.stringify({ v: pack.v, row: index.Packs.length, at, label: pack.label, title: pack.title });
  }
  props.WRAPPED_BOOKS = JSON.stringify(ids);
  if (given.switch) props.WRAPPED = given.switch;
  sheets.calls.length = 0;
  sheets.created = 0;
}

module.exports = { createFakeBackend, CHECK_KEY, sha256, readCell };
