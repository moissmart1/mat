// The Apps Script glue (Env.js, Rate.js, Setup.js) evaluated over stand-ins
// for the Google services, to pin down the order of calls and the messages.
// Not proof that Google behaves this way: that needs the real thing.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const BACKEND = path.join(__dirname, "..", "backend");
const src = (f) => fs.readFileSync(path.join(BACKEND, f), "utf8");

function world({ props = {}, fetch } = {}) {
  const calls = [];
  const cache = new Map();
  const ctx = vm.createContext({
    calls,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => { calls.push("prop:" + k); return Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null; },
      setProperty: (k, v) => { props[k] = String(v); },
      deleteProperty: (k) => { delete props[k]; },
      getProperties: () => { calls.push("props"); return { ...props }; },
    }) },
    CacheService: { getScriptCache: () => ({
      get: (k) => (cache.has(k) ? cache.get(k) : null),
      put: (k, v, s) => { calls.push("cache.put:" + k + ":" + s); cache.set(k, v); },
      remove: (k) => cache.delete(k),
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => calls.push("release") }) },
    SpreadsheetApp: { flush: () => calls.push("flush") },
    Utilities: { formatDate: () => "2037-12-10" },
    UrlFetchApp: { fetch: (url, opts) => { calls.push("fetch:" + url); return fetch(); } },
  });
  for (const f of ["Pure.js", "Env.js", "Rate.js"]) vm.runInContext(src(f), ctx, { filename: f });
  ctx.props = props;
  return ctx;
}

const reply = (code, body) => () => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });

test("withLock_ flushes pending Sheet writes before it lets go of the lock, even when fn throws (F8)", () => {
  const w = world();
  assert.equal(w.withLock_(() => 7), 7);
  assert.deepEqual(w.calls.slice(-2), ["flush", "release"]);
  assert.throws(() => w.withLock_(() => { throw new Error("boom"); }), /boom/);
  assert.deepEqual(w.calls.slice(-2), ["flush", "release"]);
});

test("tripKey_ keeps the key in the script cache for six hours, reading Script Properties only on a miss (F12)", () => {
  const w = world({ props: { TRIP_KEY: "k1" } });
  assert.equal(w.tripKey_(), "k1");
  assert.equal(w.tripKey_(), "k1");
  assert.equal(w.tripKey_(), "k1");
  assert.equal(w.calls.filter((c) => c === "prop:TRIP_KEY").length, 1);
  assert.ok(w.calls.includes("cache.put:TRIP_KEY:21600"));
  const none = world();
  assert.equal(none.tripKey_(), null);
});

test("getRateInfo_ says live for a fetched rate, last for an earlier day's, fallback for 111 (F7)", () => {
  const live = world({ fetch: reply(200, { rates: { JPY: 108.4 } }) });
  assert.deepEqual(JSON.parse(JSON.stringify(live.getRateInfo_())), { rate: 108.4, source: "live", usd: null });
  assert.equal(live.getRate_(), 108.4);
  const last = world({ props: { RATE_LAST: "107.9" }, fetch: reply(500, {}) });
  assert.deepEqual(JSON.parse(JSON.stringify(last.getRateInfo_())), { rate: 107.9, source: "last", usd: null });
  const none = world({ fetch: () => { throw new Error("DNS error"); } });
  assert.deepEqual(JSON.parse(JSON.stringify(none.getRateInfo_())), { rate: 111, source: "fallback", usd: null });
});

// Issue #144: US dollars per Canadian dollar from the same fetch, kept as the
// yen rate is; its fallback is the last good figure, else null (never guessed).
test("#144: getRateInfo_ keeps today's US dollar figure from the same fetch, falls back to the last one, else null", () => {
  const both = world({ fetch: reply(200, { rates: { JPY: 108.4, USD: 0.7312 } }) });
  assert.deepEqual(JSON.parse(JSON.stringify(both.getRateInfo_())), { rate: 108.4, source: "live", usd: 0.7312 });
  assert.equal(both.props["RATE_USD_2037-12-10"], "0.7312");
  assert.equal(both.props.RATE_USD_LAST, "0.7312");
  assert.equal(both.calls.filter((c) => c.startsWith("fetch:")).length, 1, "one fetch for both");
  // Kept for the day: no second fetch.
  both.getRateInfo_();
  assert.equal(both.calls.filter((c) => c.startsWith("fetch:")).length, 1);

  const lastUsd = world({ props: { RATE_LAST: "107.9", RATE_USD_LAST: "0.72" }, fetch: reply(500, {}) });
  assert.deepEqual(JSON.parse(JSON.stringify(lastUsd.getRateInfo_())), { rate: 107.9, source: "last", usd: 0.72 });

  const absurd = world({ fetch: reply(200, { rates: { JPY: 108.4, USD: 72 } }) });
  assert.deepEqual(JSON.parse(JSON.stringify(absurd.getRateInfo_())), { rate: 108.4, source: "live", usd: null });
  assert.equal(absurd.props["RATE_USD_2037-12-10"], undefined);
  assert.ok(absurd.props.RATE_USD_FAIL_AT, "the US dollar waits an hour before it is asked again");
  absurd.getRateInfo_();
  assert.equal(absurd.calls.filter((c) => c.startsWith("fetch:")).length, 1);
});

test("getRateInfo_ goes by the properties load has read already: no second read, the same answer; read anew when the day has turned", () => {
  const plain = (v) => JSON.parse(JSON.stringify(v));
  for (const props of [{ "RATE_2037-12-10": "108", "RATE_USD_2037-12-10": "0.73" }, { RATE_LAST: "107", RATE_FAIL_AT: new Date().toISOString(), RATE_USD_FAIL_AT: new Date().toISOString(), RATE_USD_LAST: "0.7" }, {}]) {
    const fetch = reply(200, { rates: { JPY: 108.4, USD: 0.7312 } });
    const alone = world({ props: { ...props }, fetch });
    const w = world({ props: { ...props }, fetch });
    const read = w.getProps_(w.rateProps_());
    w.calls.length = 0;
    assert.deepEqual(plain(w.getRateInfo_(read)), plain(alone.getRateInfo_()));
    assert.equal(w.calls.includes("props"), false);
    assert.deepEqual(w.props, alone.props);
  }
  const turned = world({ props: { "RATE_2037-12-10": "108", "RATE_USD_2037-12-10": "0.73" }, fetch: () => { throw new Error("not called"); } });
  assert.deepEqual(plain(turned.getRateInfo_({ "RATE_2037-12-09": "99" })), { rate: 108, source: "live", usd: 0.73 });
});

test("#144: a fetch made for the US dollar alone never changes today's yen rate", () => {
  const w = world({ props: { "RATE_2037-12-10": "108", RATE_LAST: "108" }, fetch: reply(200, { rates: { JPY: 109.9, USD: 0.73 } }) });
  assert.deepEqual(JSON.parse(JSON.stringify(w.getRateInfo_())), { rate: 108, source: "live", usd: 0.73 });
  assert.equal(w.props["RATE_2037-12-10"], "108");
  assert.equal(w.props.RATE_LAST, "108");
  assert.equal(w.props["RATE_USD_2037-12-10"], "0.73");
  // Both kept today: no fetch at all.
  const kept = world({ props: { "RATE_2037-12-10": "108", "RATE_USD_2037-12-10": "0.73" }, fetch: () => { throw new Error("not called"); } });
  assert.deepEqual(JSON.parse(JSON.stringify(kept.getRateInfo_())), { rate: 108, source: "live", usd: 0.73 });
});

test("#144: a failure fetching only the US dollar figure leaves RATE_FAIL_AT and the yen rate alone", () => {
  const props = { "RATE_2037-12-10": "108", RATE_LAST: "108" };
  const w = world({ props, fetch: reply(500, {}) });
  assert.deepEqual(JSON.parse(JSON.stringify(w.getRateInfo_())), { rate: 108, source: "live", usd: null });
  assert.equal(Object.prototype.hasOwnProperty.call(w.props, "RATE_FAIL_AT"), false);
  assert.equal(w.props["RATE_2037-12-10"], "108");
  assert.ok(w.props.RATE_USD_FAIL_AT, "the US dollar waits an hour");
  const noYen = world({ fetch: reply(500, {}) });
  noYen.getRateInfo_();
  assert.ok(noYen.props.RATE_FAIL_AT, "no yen rate kept: the yen still waits");
});

test("a successful rate fetch deletes the last-failure mark: the property is absent, not empty", () => {
  const w = world({ props: { RATE_FAIL_AT: "2037-12-10T00:00:00.000Z" }, fetch: reply(200, { rates: { JPY: 108.4 } }) });
  w.requireLiveRate_();
  assert.equal(Object.prototype.hasOwnProperty.call(w.props, "RATE_FAIL_AT"), false);
  assert.equal(w.props["RATE_2037-12-10"], "108.4");
  // Missing reads as no failure: the next call fetches without waiting an hour.
  assert.equal(w.shouldFetchRate(undefined, w.getProp_("RATE_FAIL_AT"), "2037-12-10T00:00:01.000Z"), true);
});

test("requireLiveRate_ (run by setup) fetches once and fails loudly with the reason (F7)", () => {
  const ok = world({ fetch: reply(200, { rates: { JPY: 108.4 } }) });
  ok.requireLiveRate_();
  assert.equal(ok.props["RATE_2037-12-10"], "108.4");

  const blocked = world({ props: { RATE_FAIL_AT: new Date().toISOString() }, fetch: reply(403, {}) });
  assert.throws(() => blocked.requireLiveRate_(), (e) => e.message === "Couldn’t fetch today’s yen rate from open.er-api.com: HTTP 403. The app would fall back to 111.");
  assert.equal(blocked.calls.filter((c) => c.startsWith("fetch:")).length, 1, "tried even within the hour after a failure");

  const down = world({ fetch: () => { throw new Error("Address unavailable"); } });
  assert.throws(() => down.requireLiveRate_(), /: Address unavailable\. The app would fall back to 111\.$/);

  const odd = world({ fetch: reply(200, { rates: { JPY: 5 } }) });
  assert.throws(() => odd.requireLiveRate_(), /: an unexpected rate \(5\)\./);

  const stored = world({ props: { "RATE_2037-12-10": "108" }, fetch: () => { throw new Error("not called"); } });
  stored.requireLiveRate_();
});

test("setup() checks the rate after building the tabs", () => {
  const s = src("Setup.js");
  const body = s.slice(s.indexOf("function setup()"), s.indexOf("function seedIfEmpty_"));
  assert.match(body, /requireLiveRate_\(\);\s*\}\s*$/);
});

// ---------- the planner sheet (Task 12, R39) ----------
// Made-up id and rows. Setup.js and Env.js over stand-ins for Sheets and Logger.
const PLANNER_ID = "fakePlannerSheet_0123456789abcdefXYZ";
const PHEAD = ["payment_id", "date_paid", "payer", "description", "category", "vendor", "booking_ref", "amount", "currency", "amount_cad", "cad_is_exact", "split_between", "split_type", "status", "include_in_split", "source", "added_by", "notes"];

// cells(id, opt): what Spreadsheets.get answers for a read of cells (opt.ranges);
// by default every cell is empty.
function plannerWorld({ props = {}, get, tabs = ["Payments"], noAccess = false, update, append, cells }) {
  const logged = [];
  const asked = [];
  const ctx = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    Utilities: { formatDate: (d, tz, fmt) => { asked.push(["formatDate", tz, fmt]); return "2037-11-20 10:00"; } },
    Sheets: { Spreadsheets: {
      Values: {
        get: (...a) => { asked.push(a); return get(...a); },
        update: (...a) => { asked.push(["update", ...a]); return update ? update(...a) : {}; },
        append: (...a) => { asked.push(["append", ...a]); return append ? append(...a) : {}; },
      },
      get: (...a) => {
        asked.push(a);
        if (a[1] && a[1].ranges) return cells ? cells(...a) : { sheets: [{ data: [{}] }] };
        if (noAccess) throw new Error("no access");
        return { sheets: tabs.map((title) => ({ properties: { title } })) };
      },
    } },
    Logger: { log: (x) => logged.push(String(x)) },
  });
  for (const f of ["Pure.js", "Env.js", "Setup.js"]) vm.runInContext(src(f), ctx, { filename: f });
  return { ctx, logged, asked, props };
}

test("plannerRows_ asks the Sheets service for the whole Payments tab, unformatted, dates as shown; the id is PLANNER_ID, set by the owner", () => {
  assert.equal(plannerWorld({ props: {}, get: () => ({ values: [PHEAD] }) }).ctx.plannerId_(), null);
  const w = plannerWorld({ props: { PLANNER_ID }, get: () => ({ values: [PHEAD] }) });
  assert.equal(typeof w.ctx.setPlannerId_, "undefined", "nothing sets it from outside (linkPlanner is gone)");
  assert.deepEqual(JSON.parse(JSON.stringify(w.ctx.plannerRows_())), [PHEAD]);
  // Wave A item 8: the whole tab, so a column after R is read (was: Payments!A1:R).
  assert.deepEqual(JSON.parse(JSON.stringify(w.asked)), [[PLANNER_ID, "'Payments'", { valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "FORMATTED_STRING" }]]);
  const empty = plannerWorld({ props: { PLANNER_ID }, get: () => ({}) });
  assert.deepEqual(JSON.parse(JSON.stringify(empty.ctx.plannerRows_())), []);
  // R40 fix 6: no Payments tab (the range can't be read, but the sheet can): null.
  const noTab = plannerWorld({ props: { PLANNER_ID }, tabs: ["Budget"], get: () => { throw new Error("Unable to parse range: Payments!A1:R"); } });
  assert.equal(noTab.ctx.plannerRows_(), null);
  assert.deepEqual(JSON.parse(JSON.stringify(noTab.asked[1])), [PLANNER_ID, { fields: "sheets.properties.title" }]);
  // Any other failure still throws.
  const tabThere = plannerWorld({ props: { PLANNER_ID }, get: () => { throw new Error("quota"); } });
  assert.throws(() => tabThere.ctx.plannerRows_(), /quota/);
  const shut = plannerWorld({ props: { PLANNER_ID }, noAccess: true, get: () => { throw new Error("denied"); } });
  assert.throws(() => shut.ctx.plannerRows_());
});

// Book Now and Change Log as the planner holds them (made up), for checkPlanner.
const BOOK = [["Before we go"], ["#", "Item", "Book by", "Status"], [1, "Secret Tour", "Dec 5", ""], [2, "Hidden Inn", "", "Booked"], ["* footnote"]];
const CLOG = [["#", "Tab", "Old value", "New value"], [1, "Book Now", "Private old", "Private new"]];
// The tab a range names ('Book Now'!A1:Z, Payments!A1:R or the whole tab, 'Book Now').
const tabOf = (range) => range.replace(/!.*$/, "").replace(/^'(.*)'$/, "$1").replace(/''/g, "'");
const byRange = (payments, book = BOOK, log = CLOG) => (id, range) => {
  if (tabOf(range) === "Payments") return { values: payments };
  if (tabOf(range) === "Book Now") { if (book instanceof Error) throw book; return { values: book }; }
  if (tabOf(range) === "Change Log") { if (log instanceof Error) throw log; return { values: log }; }
  throw new Error("Unable to parse range: " + range);
};

test("checkPlanner logs the row count or the problem, never a value or the id", () => {
  const row = PHEAD.map((h) => ({ payment_id: "X7", payer: "Mika", description: "Secret Inn", amount: 24750, currency: "JPY", split_between: "Mika", split_type: "equal", include_in_split: "yes" })[h] || "");
  const tabs = ["Payments", "Book Now", "Change Log"];
  const good = plannerWorld({ props: { PLANNER_ID }, tabs, get: byRange([PHEAD, row, [], row.map((c, i) => (i === 0 ? "X8" : c))]) });
  good.ctx.checkPlanner();
  assert.deepEqual(good.logged, ["Planner: 2 payment rows, columns ok", "Book Now: 2 items, columns ok", "Book Now: 0 Status cells are formulas (the app leaves those alone).", "Change Log: found"]);

  const missing = plannerWorld({ props: { PLANNER_ID }, tabs, get: byRange([PHEAD.filter((h) => h !== "amount_cad"), row], [["#", "Item", "Book by"]], [["#", "Tab"]]) });
  missing.ctx.checkPlanner();
  assert.deepEqual(missing.logged, ["Planner: The planner’s Payments tab is missing the column amount_cad.", "Book Now: The planner’s Book Now tab has no row with the columns #, Item, Book by and Status.", "Change Log: not found"]);

  const fails = plannerWorld({ props: { PLANNER_ID }, tabs, get: () => { throw new Error("Requested entity was not found: " + PLANNER_ID); } });
  fails.ctx.checkPlanner();
  assert.deepEqual(fails.logged, ["Planner: couldn’t read its Payments tab. Check the id and that this account can open the sheet.", "Book Now: couldn’t read it.", "Change Log: couldn’t read it."]);

  const noTab = plannerWorld({ props: { PLANNER_ID }, tabs: [], get: () => { throw new Error("Unable to parse range"); } });
  noTab.ctx.checkPlanner();
  assert.deepEqual(noTab.logged, ["Planner: The planner has no Payments tab to read.", "Book Now: The planner has no Book Now tab to read.", "Change Log: not found"]);

  const none = plannerWorld({ props: {}, get: () => { throw new Error("not called"); } });
  none.ctx.checkPlanner();
  assert.deepEqual(none.logged, ["Planner: not linked yet. Set the Script Property PLANNER_ID to the planner’s spreadsheet id first."]);

  const all = [good, missing, fails, noTab, none].flatMap((w) => w.logged).join("\n");
  assert.equal(all.includes(PLANNER_ID), false);
  assert.equal(/Secret Inn|24750|X7|Secret Tour|Hidden Inn|Private/.test(all), false);
});

test("checkPlanner asks for every permission first, the full Sheets one included (R46)", () => {
  const s = src("Setup.js");
  const body = s.slice(s.indexOf("function checkPlanner()"));
  assert.ok(body.indexOf("ScriptApp.requireAllScopes") < body.indexOf("plannerId_()"));
  const manifest = JSON.parse(src("appsscript.json"));
  assert.deepEqual(manifest.oauthScopes, [
    "https://www.googleapis.com/auth/spreadsheets.currentonly",
    "https://www.googleapis.com/auth/script.external_request",
    "https://www.googleapis.com/auth/spreadsheets",
  ]);
});

test("plannerTab_ reads a whole tab, from A1, by its quoted name; null when the sheet has no such tab", () => {
  const w = plannerWorld({ props: { PLANNER_ID }, tabs: ["Book Now"], get: () => ({ values: BOOK }) });
  assert.deepEqual(JSON.parse(JSON.stringify(w.ctx.plannerTab_("Book Now"))), BOOK);
  // Wave A item 8: the whole tab, so a column after Z is read (was: 'Book Now'!A1:Z).
  assert.deepEqual(JSON.parse(JSON.stringify(w.asked)), [[PLANNER_ID, "'Book Now'", { valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "FORMATTED_STRING" }]]);
  const odd = plannerWorld({ props: { PLANNER_ID }, get: () => ({}) });
  assert.deepEqual(JSON.parse(JSON.stringify(odd.ctx.plannerTab_("Mika's tab"))), []);
  assert.equal(odd.asked[0][1], "'Mika''s tab'");
  const none = plannerWorld({ props: { PLANNER_ID }, tabs: ["Payments"], get: () => { throw new Error("Unable to parse range"); } });
  assert.equal(none.ctx.plannerTab_("Change Log"), null);
  const shut = plannerWorld({ props: { PLANNER_ID }, tabs: ["Change Log"], get: () => { throw new Error("denied"); } });
  assert.throws(() => shut.ctx.plannerTab_("Change Log"), /denied/);
});

test("the two planner writers: one cell, RAW; one row appended under the table, RAW, rows inserted; Toronto time", () => {
  const w = plannerWorld({ props: { PLANNER_ID }, get: () => ({}) });
  w.ctx.plannerSetCell_("Book Now", "E4", "Booked");
  w.ctx.plannerAppendRow_("Change Log", 2, 1, [8, "x", "", "y"]);
  assert.equal(w.ctx.torontoNow_(), "2037-11-20 10:00 ET");
  assert.deepEqual(JSON.parse(JSON.stringify(w.asked)), [
    ["update", { values: [["Booked"]] }, PLANNER_ID, "'Book Now'!E4", { valueInputOption: "RAW" }],
    ["append", { values: [[8, "x", "", "y"]] }, PLANNER_ID, "'Change Log'!B2:E2", { valueInputOption: "RAW", insertDataOption: "INSERT_ROWS" }],
    ["formatDate", "America/Toronto", "yyyy-MM-dd HH:mm"],
  ]);
  const refused = plannerWorld({ props: { PLANNER_ID }, get: () => ({}), update: () => { throw new Error("no permission"); } });
  assert.throws(() => refused.ctx.plannerSetCell_("Book Now", "E4", "Booked"), /no permission/);
});

test("withPlannerLock_ takes the document lock, never the script lock withLock_ uses; null when it can't be had (R49)", () => {
  const seen = [];
  const lock = (name, ok) => ({ tryLock: (ms) => { seen.push(name + ".tryLock:" + ms); return ok; }, releaseLock: () => seen.push(name + ".release") });
  const mk = (docOk, doc = true) => vm.createContext({
    LockService: {
      getScriptLock: () => { seen.push("script"); return lock("script", true); },
      getDocumentLock: () => (doc ? lock("doc", docOk) : null),
      getUserLock: () => lock("user", true),
    },
  });
  const w = mk(true);
  vm.runInContext(src("Env.js"), w, { filename: "Env.js" });
  assert.equal(w.withPlannerLock_(() => 5), 5);
  assert.deepEqual(seen, ["doc.tryLock:5000", "doc.release"]);
  seen.length = 0;
  const busy = mk(false);
  vm.runInContext(src("Env.js"), busy, { filename: "Env.js" });
  assert.equal(busy.withPlannerLock_(() => { throw new Error("not run"); }), null);
  assert.deepEqual(seen, ["doc.tryLock:5000"]);
  seen.length = 0;
  const unbound = mk(true, false);
  vm.runInContext(src("Env.js"), unbound, { filename: "Env.js" });
  assert.equal(unbound.withPlannerLock_(() => 1), 1);
  assert.deepEqual(seen, ["user.tryLock:5000", "user.release"]);
});

// What Spreadsheets.get answers for one cell, by what the cell holds.
const oneCell = (v) => ({ sheets: [{ data: [v === undefined ? {} : { rowData: [{ values: [v] }] }] }] });
const CELLS = {
  E4: oneCell({ userEnteredValue: { formulaValue: "=A1&B1" }, effectiveValue: { stringValue: "ab" } }),
  E5: oneCell({ effectiveValue: { stringValue: "Booked" } }), // spilled by an array formula placed elsewhere
  E6: oneCell({ userEnteredValue: { stringValue: "Booked" }, effectiveValue: { stringValue: "Booked" } }),
  E7: oneCell({}),
  E8: oneCell(),
  E9: { sheets: [{ data: [{ rowData: [{}] }] }] },
};

test("plannerCellComputed_: a formula in the cell or a value spilled into it is computed; a typed value or an empty cell is not", () => {
  const w = plannerWorld({ props: { PLANNER_ID }, get: () => ({}), cells: (id, opt) => CELLS[opt.ranges[0].replace("'Book Now'!", "")] });
  const at = (row) => w.ctx.plannerCellComputed_("Book Now", row, 4);
  assert.deepEqual([4, 5, 6, 7, 8, 9].map(at), [true, true, false, false, false, false]);
  assert.deepEqual(JSON.parse(JSON.stringify(w.asked[0])), [PLANNER_ID, { ranges: ["'Book Now'!E4"], fields: "sheets.data.rowData.values(userEnteredValue,effectiveValue)" }]);
});

test("plannerCellComputed_: a read that fails or comes back in an unexpected shape is unknown (null), neither computed nor plain", () => {
  const fails = plannerWorld({ props: { PLANNER_ID }, get: () => ({}), cells: () => { throw new Error("quota"); } });
  assert.equal(fails.ctx.plannerCellComputed_("Book Now", 4, 4), null);
  for (const odd of [null, {}, { sheets: [] }, { sheets: [{}] }, { sheets: [{ data: [] }] }, { sheets: [{ data: [{ rowData: "x" }] }] }, { sheets: [{ data: [{ rowData: [{ values: ["x"] }] }] }] }]) {
    const w = plannerWorld({ props: { PLANNER_ID }, get: () => ({}), cells: () => odd });
    assert.equal(w.ctx.plannerCellComputed_("Book Now", 4, 4), null, JSON.stringify(odd));
  }
});

test("checkPlanner counts the Status cells that are formulas or spilled, with no value in the line", () => {
  const tabs = ["Payments", "Book Now", "Change Log"];
  const mk = (held) => plannerWorld({ props: { PLANNER_ID }, tabs, get: byRange([PHEAD]), cells: (id, opt) => held[opt.ranges[0].replace("'Book Now'!", "")] || oneCell() });
  const none = mk({});
  none.ctx.checkPlanner();
  assert.ok(none.logged.includes("Book Now: 0 Status cells are formulas (the app leaves those alone)."), none.logged.join("|"));
  const two = mk({ D3: oneCell({ userEnteredValue: { formulaValue: "=1+1" }, effectiveValue: { numberValue: 2 } }), D4: oneCell({ effectiveValue: { stringValue: "Secret spill" } }) });
  two.ctx.checkPlanner();
  assert.ok(two.logged.includes("Book Now: 2 Status cells are formulas (the app leaves those alone)."), two.logged.join("|"));
  assert.equal(two.logged.join("\n").includes("=1+1"), false);
  assert.equal(two.logged.join("\n").includes("Secret spill"), false);
  const unknown = mk({ D4: { sheets: [] } });
  unknown.ctx.checkPlanner();
  assert.ok(unknown.logged.includes("Book Now: couldn’t check its Status cells for formulas."), unknown.logged.join("|"));
  assert.equal(unknown.logged.some((l) => l.includes("Status cells are formulas (")), false);
});

// A stand-in for Values.get that answers as Sheets does: a range ending in a
// column (A1:Z) gets the cells up to that column, a whole tab gets them all.
const gridGet = (rows) => (id, range) => {
  const m = /!A1:([A-Z]+)$/.exec(range);
  if (!m) return { values: rows };
  const last = m[1].split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
  return { values: rows.map((r) => r.slice(0, last)) };
};

test("wave A 8: a Book Now column placed after Z is read, and every planner read stops at 52 columns", () => {
  const pad = (n) => Array.from({ length: n }, (_, i) => "Made-up col " + (i + 1));
  // # Item Book by in A to C, then 24 other columns, then Status in column AB.
  const head = ["#", "Item", "Book by", ...pad(24), "Status"];
  const book = [head, [1, "Made-up item", "", ...pad(24).map(() => ""), "Not booked"]];
  const w = plannerWorld({ props: { PLANNER_ID }, tabs: ["Book Now"], get: gridGet(book) });
  const read = w.ctx.todosFromRows(w.ctx.plannerTab_("Book Now"), 2037);
  assert.equal(read.missing, null);
  assert.deepEqual([read.items[0].status, read.items[0].statusCol], ["Not booked", 27]);
  // Payments: a needed column after R.
  const late = [...PHEAD.filter((h) => h !== "notes"), "Made-up extra", "notes"];
  const pw = plannerWorld({ props: { PLANNER_ID }, get: gridGet([late]) });
  assert.equal(w.ctx.paymentsFromRows(pw.ctx.plannerRows_()).missing, null);
  // 60 columns come back as 52.
  const wide = plannerWorld({ props: { PLANNER_ID }, tabs: ["Book Now"], get: gridGet([pad(60), pad(55)]) });
  assert.deepEqual(JSON.parse(JSON.stringify(wide.ctx.plannerTab_("Book Now"))).map((r) => r.length), [52, 52]);
  const widePay = plannerWorld({ props: { PLANNER_ID }, get: gridGet([pad(60)]) });
  assert.equal(widePay.ctx.plannerRows_()[0].length, 52);
});

test("fix C2: checkPlanner counts payment rows within the header's columns only", () => {
  const row = PHEAD.map((h) => ({ payment_id: "X7", payer: "Mika", description: "Made-up inn", amount: 100, currency: "JPY", split_between: "Mika", split_type: "equal", include_in_split: "yes" })[h] || "");
  const boxes = [PHEAD.concat([""]), row.concat([true]), ...Array.from({ length: 5 }, () => PHEAD.map(() => "").concat([false]))];
  const w = plannerWorld({ props: { PLANNER_ID }, tabs: ["Payments", "Book Now", "Change Log"], get: byRange(boxes) });
  w.ctx.checkPlanner();
  assert.equal(w.logged[0], "Planner: 1 payment rows, columns ok");
});

// The desk answers a wrong key with 200 { ok: false }, never 401/403: any other
// status is the desk not reached, for the planner check as for tickets (#157 minor 4).
test("plannercheck treats every non-200 as no answer, like the ticket actions", () => {
  const props = { TICKET_DESK_URL: "https://script.google.com/example", TICKET_DESK_KEY: "fixture" };
  for (const code of [401, 403, 500]) {
    const w = world({ props, fetch: reply(code, { ok: false }) });
    assert.equal(w.deskPost_({ action: "plannercheck" }), null);
    assert.equal(w.deskPost_({ action: "tickets" }), null);
  }
  const refused = world({ props, fetch: reply(200, { ok: false }) });
  assert.deepEqual({ ...refused.deskPost_({ action: "plannercheck" }) }, { ok: false });
});

// ---------- each person's Claude link (issue 18) ----------

// Env.js over a Utilities stand-in that signs as Apps Script does: signed
// bytes (-128..127), from Node's own HMAC.
function hmacWorld(props = {}) {
  const crypto = require("node:crypto");
  const seen = [];
  const ctx = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null),
      setProperty: (k, v) => { props[k] = String(v); },
      deleteProperty: (k) => { delete props[k]; },
    }) },
    Utilities: {
      Charset: { UTF_8: "UTF-8-marker" },
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (value, key, charset) => {
        seen.push({ value, key, charset });
        return Array.from(crypto.createHmac("sha256", Buffer.from(key, "utf8")).update(Buffer.from(value, "utf8")).digest()).map((b) => (b > 127 ? b - 256 : b));
      },
    },
  });
  for (const f of ["Pure.js", "Env.js"]) vm.runInContext(src(f), ctx, { filename: f });
  return { ctx, seen, props };
}

test("hmacHex_ hands Utilities the text first and the secret second, in UTF-8, and reads its signed bytes", () => {
  const crypto = require("node:crypto");
  const w = hmacWorld();
  const text = JSON.stringify(["mat-claude-link", 1, "Zoë", "a".repeat(64), 0]);
  const got = w.ctx.hmacHex_("seed-ü", text);
  assert.deepEqual(w.seen, [{ value: text, key: "seed-ü", charset: "UTF-8-marker" }]);
  assert.equal(got, crypto.createHmac("sha256", Buffer.from("seed-ü", "utf8")).update(text, "utf8").digest("hex"));
  assert.match(got, /^[0-9a-f]{64}$/);
  assert.ok(Array.from(crypto.createHmac("sha256", "seed-ü").update(text, "utf8").digest()).some((b) => b > 127), "the stand-in really hands back negative bytes here");
});

test("ensureClaudeSeed_ makes 64 hex once and keeps it", () => {
  const w = hmacWorld();
  assert.equal(w.ctx.claudeSeed_(), null);
  w.ctx.ensureClaudeSeed_();
  const seed = w.props.CLAUDE_SEED;
  assert.match(seed, /^[0-9a-f]{64}$/);
  w.ctx.ensureClaudeSeed_();
  assert.equal(w.props.CLAUDE_SEED, seed);
  assert.equal(w.ctx.claudeSeed_(), seed);
  const kept = hmacWorld({ CLAUDE_SEED: "kept" });
  kept.ctx.ensureClaudeSeed_();
  assert.equal(kept.props.CLAUDE_SEED, "kept");
  const setup = src("Setup.js");
  assert.match(setup.slice(setup.indexOf("function setup()"), setup.indexOf("function seedIfEmpty_")), /ensureClaudeToken_\(\);\s*ensureClaudeSeed_\(\);/);
});

test("ensureClaudeToken_ makes nothing once CLAUDE_OLD_RETIRED is yes", () => {
  const w = hmacWorld({ CLAUDE_OLD_RETIRED: "yes" });
  w.ctx.ensureClaudeToken_();
  assert.equal("CLAUDE_TOKEN" in w.props, false);
  const before = hmacWorld();
  before.ctx.ensureClaudeToken_();
  assert.match(before.props.CLAUDE_TOKEN, /^[0-9a-f]{32}$/);
});

test("ensureClaudeToken_ also takes a hand-set YES or yes with spaces as retired (review M1)", () => {
  for (const flag of ["YES", " yes ", "Yes\n"]) {
    const w = hmacWorld({ CLAUDE_OLD_RETIRED: flag });
    w.ctx.ensureClaudeToken_();
    assert.equal("CLAUDE_TOKEN" in w.props, false, JSON.stringify(flag));
  }
  const no = hmacWorld({ CLAUDE_OLD_RETIRED: "no" });
  no.ctx.ensureClaudeToken_();
  assert.match(no.props.CLAUDE_TOKEN, /^[0-9a-f]{32}$/);
});

test("setProps_ writes several Script Properties in one setProperties call, keeping the others", () => {
  const calls = [];
  const props = { KEEP: "k" };
  const ctx = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({
      setProperties: (o, deleteAllOthers) => { calls.push([Object.keys(o), deleteAllOthers]); Object.assign(props, o); },
      setProperty: () => { throw new Error("one at a time"); },
    }) },
  });
  vm.runInContext(src("Env.js"), ctx, { filename: "Env.js" });
  ctx.setProps_({ A: "1", B: 2 });
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [[["A", "B"], false]]);
  assert.deepEqual(props, { KEEP: "k", A: "1", B: "2" });
});

test("getProps_ reads several Script Properties in one getProperties call; a missing one is null (re-review m3)", () => {
  const calls = [];
  const ctx = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => { calls.push("all"); return { A: "1", OTHER: "x" }; },
      getProperty: () => { throw new Error("one at a time"); },
    }) },
  });
  vm.runInContext(src("Env.js"), ctx, { filename: "Env.js" });
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.getProps_(["A", "B"]))), { A: "1", B: null });
  assert.deepEqual(calls, ["all"]);
});
