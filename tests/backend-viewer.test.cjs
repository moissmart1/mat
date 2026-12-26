// Issue 103: a look-only link for someone at home. Through the fake backend
// (the real Pure.js, Keys.js, Actions.js, Setup.js, Flights.js). Every key,
// name and value here is made up; the person at home is "Nana" or "Gran".
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { createFakeBackend, sha256 } = require("./fake-backend.cjs");
const P = require("../backend/Pure.js");

const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "seed.json"), "utf8"));
const PLAN = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "plan.json"), "utf8"));
const SHARED = "test-key";
const T0 = Date.parse("2037-12-01T09:00:00.000Z");
const HEX64 = /[0-9a-f]{64}/;
const VIEW_ONLY = "This is a look-only link. It can’t change anything.";
const newKey = () => crypto.randomBytes(32).toString("hex");
const ramen = (paidBy = "Mika", split = ["Mika", "Aron", "Tess"]) => ({ id: "exp" + crypto.randomBytes(4).toString("hex"), day: "2037-12-12", title: "Ramen", amount: 1200, currency: "JPY", paidBy, split });

// The keys of a viewer's load (brief 2.3), sorted.
const VIEWER_DATA_KEYS = ["days", "expenses", "flights", "me", "paymentProblems", "payments", "paymentsPulledAt", "people", "personal", "plannerLinked", "rateSource", "rateToday", "sheetUrl", "stampDefs", "stamps", "stays", "stops", "todoProblems", "todos", "todosPulledAt", "trip", "usdToday", "viewer"];
const STOP_KEPT = ["id", "date", "time", "title", "detail", "place", "signJp", "fixed", "booked", "photo", "lat", "lng", "travelMin", "boards", "tz"];
const STAY_KEPT = ["id", "name", "firstNight", "lastNight"];

// A world with a personal key for each name given, on a clock a test can move.
function world(names = ["Mika", "Aron", "Tess"], opts = {}) {
  const t = { ms: T0 };
  const fake = createFakeBackend({ ...SEED, ...PLAN, ...(opts.seed || {}) }, { clock: () => new Date(t.ms).toISOString() });
  const keys = {};
  for (const n of names) keys[n] = fake.personKey(n);
  const as = (key, action, args = {}, extra = {}) => fake({ key, action, args, ...extra });
  const mika = (action, args) => as(keys.Mika, action, args);
  const home = (name) => {
    const e = JSON.parse(fake.props.VIEWER_KEYS || "{}")[name];
    return e ? String(e.hash).slice(0, 12) : "";
  };
  // Everything a request may change: every property and every table.
  const snap = () => JSON.stringify([fake.props, fake.tables]);
  return { t, fake, keys, as, mika, home, snap };
}

// Every private cell holds its own marker text (PRIV-...), every secret property one too.
function markWorld(w) {
  const add = (tab, obj) => w.fake.primitives.appendObj_(tab, obj);
  const m = (s) => "PRIV-" + s;
  const mika = w.fake.tables.People.find((r) => r.name === "Mika");
  Object.assign(mika, { initials: m("person-initials"), etransfer: m("person-etransfer"), photo: "https://example.test/" + m("person-photo") });
  add("Stops", {
    id: "markstop0001", date: "2037-12-12", time: "16:00", title: "Tower view", detail: "Top deck", place: "Tower", sign_jp: "塔",
    getting_there: m("stop-getting_there"), note: m("stop-note"), link: "https://example.test/" + m("stop-link"), tk_ref: m("stop-tk_ref"),
    tk_name: m("stop-tk_name"), tk_people: m("stop-tk_people"), tk_seat: m("stop-tk_seat"), tk_how: m("stop-tk_how"),
    tk_manage: "https://example.test/" + m("stop-tk_manage"), tk_later: "later", name_jp: m("stop-name_jp"), address_jp: m("stop-address_jp"),
    // Version 85: a ride line names seats and people (Stops.ride, v84); never sent to a viewer.
    ride: "board=Car 7; seats=7-12A Mika, 7-12B " + m("stop-ride"),
  });
  add("Stops", { id: "markstop0002", date: "2037-12-12", time: "17:00", title: m("removed-stop"), deleted_at: "2037-11-30T00:00:00Z" });
  add("Stays", {
    id: "markstay0001", name: "Lodge by the hill", first_night: "2037-12-16", last_night: "2037-12-17",
    name_jp: m("stay-name_jp"), address_jp: m("stay-address_jp"), address_en: m("stay-address_en"), phone: m("stay-phone"), place: m("stay-place"),
    link: "https://example.test/" + m("stay-link"), photo: "https://example.test/" + m("stay-photo"), note: m("stay-note"), lat: 43.1, lng: 141.2,
    tk_ref: m("stay-tk_ref"), tk_name: m("stay-tk_name"), tk_people: m("stay-tk_people"), tk_room: m("stay-tk_room"), self_checkin: "yes", entry: m("stay-entry"),
  });
  add("Stays", { id: "markstay0002", name: m("removed-stay"), first_night: "2037-12-18", last_night: "2037-12-18", deleted_at: "2037-11-30T00:00:00Z" });
  add("Expenses", { id: "markexp0001", day: "2037-12-12", title: m("expense-title"), amount: 500, currency: "JPY", rate: 111, paid_by: "Mika", split: "Mika,Aron", split_mode: "equal", note: m("expense-note"), added_by: "Mika", added_at: "2037-12-01T00:00:00Z" });
  add("Settlements", { id: "markpay0001", from: "Aron", to: "Mika", cad: 12, stamped_by: "Aron", stamped_at: "2037-12-01T00:00:00Z", seed: 1, rot: 0 });
  add("Todos", { id: "T900", item: m("todo-title"), note: m("todo-note"), link: "https://example.test/" + m("todo-link"), who: m("todo-who") });
  add("Papers", { id: "markpaper001", kind: "other", title: m("paper-title"), note: m("paper-note"), added_by: "Mika", added_at: "2037-12-01T00:00:00Z" });
  add("Tickets", { id: "marktk000001", stop: "markstop0001", who: "Mika", seat: m("ticket-seat"), page: 1, mime: "image/png", w: 10, h: 10, size: 10, chunks: 1, by: "Mika", at: "2037-12-01T00:00:00Z" });
  add("Meals", { date: "2037-12-12", meal: "dinner", rank: 1, name: m("meal-name"), note: m("meal-note") });
  add("StampDefs", { id: "markdef001", date: "2037-12-12", name_ja: "印", name_en: m("stampdef-name"), place: m("stampdef-place") });
  add("Stamps", { id: "markst0001", def: "markdef001", who: "Mika", at: "2037-12-12T03:00:00Z", seed: 1 });
  add("Trip", { key: m("trip-extra-key"), value: m("trip-extra-value") });
  Object.assign(w.fake.props, {
    PLANNER_ID: m("planner-id"), TICKET_DESK_URL: "https://script.google.com/macros/s/" + m("desk") + "/exec", TICKET_DESK_KEY: m("desk-key"),
    CLAUDE_TOKEN: m("claude-token"), SITE_URL: "https://example.test/" + m("site"),
    SEEN: JSON.stringify({ Mika: { o: "2037-12-01", d: "2037-12-01" } }),
  });
}

// ---------- 1. pure ----------

test("viewerOf: the matching name or null, every entry compared", () => {
  const a = sha256("a"), b = sha256("b");
  const viewers = { Nana: { hash: a, at: "" }, Gran: { hash: b, at: "" } };
  assert.equal(P.viewerOf(b, viewers), "Gran");
  assert.equal(P.viewerOf(sha256("c"), viewers), null);
  for (const bad of ["", null, a.slice(1), a.toUpperCase(), 3]) assert.equal(P.viewerOf(bad, viewers), null, String(bad));
  // No early exit: every stored hash is looked at, whatever matches first.
  let reads = 0;
  const counted = {};
  for (const [n, e] of Object.entries(viewers)) Object.defineProperty(counted, n, { enumerable: true, get: () => { reads++; return e; } });
  P.viewerOf(a, counted);
  assert.equal(reads, 2);
});

test("viewerNameOk: short, trimmed, no control character, nobody on the trip", () => {
  for (const good of ["Nana", "Gran", "A", "x".repeat(24), "Nana Lee", "おばあちゃん"]) assert.equal(P.viewerNameOk(good, ["Mika", "Aron"]), true, good);
  for (const bad of ["", "x".repeat(25), "__proto__", "Na\nna", "Na na", "Na\u0007na", " Nana", "Nana ", "mika", "ARON", null, 3]) assert.equal(P.viewerNameOk(bad, ["Mika", "Aron"]), false, JSON.stringify(bad));
});

test("viewerStop, viewerStay, viewerTrip keep exactly their lists; every other key blank", () => {
  const stop = P.stopFromRow({ id: "s1", date: "2037-12-12", time: "10:00", title: "T", detail: "D", place: "P", sign_jp: "S", fixed: true, booked: true, photo: "https://example.test/p", lat: 1, lng: 2, travel_min: 5, boards: "09:30", tz: "America/New_York", getting_there: "G", note: "N", link: "https://example.test/l", tk_ref: "R", tk_name: "N", tk_people: "P", tk_seat: "S", tk_how: "H", tk_manage: "https://example.test/m", tk_later: "later", name_jp: "J", address_jp: "A", ride: "board=x; seats=1A Mo" });
  assert.equal(stop.ride, "board=x; seats=1A Mo");
  const v = P.viewerStop(stop);
  // Version 85: the ride line (names and seats) is never a viewer's.
  assert.equal(v.ride, "");
  assert.equal(STOP_KEPT.includes("ride"), false);
  const blank = P.stopFromRow({});
  assert.deepEqual(Object.keys(v).sort(), Object.keys(blank).sort());
  for (const k of Object.keys(blank)) assert.deepEqual(v[k], STOP_KEPT.includes(k) ? stop[k] : blank[k], k);
  const stay = P.stayFromRow({ id: "y1", name: "N", first_night: "2037-12-10", last_night: "2037-12-11", name_jp: "J", address_jp: "A", address_en: "E", phone: "1", place: "P", link: "https://example.test/l", photo: "https://example.test/p", note: "N", lat: 1, lng: 2, tk_ref: "R", tk_name: "N", tk_people: "P", tk_room: "R", self_checkin: "yes", entry: "E" });
  const vs = P.viewerStay(stay);
  const blankStay = P.stayFromRow({});
  assert.deepEqual(Object.keys(vs).sort(), Object.keys(blankStay).sort());
  for (const k of Object.keys(blankStay)) assert.deepEqual(vs[k], STAY_KEPT.includes(k) ? stay[k] : blankStay[k], k);
  assert.equal(vs.selfCheckin, false);
  assert.deepEqual(P.viewerTrip({ name: "N", start: "S", end: "E", tz: "Z", home: "CAD", extra: "X" }), { name: "N", start: "S", end: "E", tz: "Z" });
});

// ---------- 2. no private field ----------

test("a viewer's load holds no private field, no person, no key, no Sheet address; exactly the keys of 2.3", async () => {
  const w = world();
  markWorld(w);
  const nana = w.fake.viewerKey("Nana");
  // The markers are really there: the owner's own load carries them.
  const own = JSON.stringify(await w.mika("load"));
  for (const m of ["PRIV-stop-note", "PRIV-stay-entry", "PRIV-expense-title", "PRIV-person-etransfer", "PRIV-meal-name", "PRIV-paper-note", "PRIV-stop-tk_ref", "PRIV-stop-ride"]) assert.ok(own.includes(m), m);
  const r = await w.as(nana, "load");
  assert.equal(r.ok, true);
  const text = JSON.stringify(r);
  for (const hit of text.match(/PRIV-[a-z_-]+/g) || []) assert.fail("marker in the viewer's load: " + hit);
  for (const name of ["Mika", "Aron", "Tess"]) assert.equal(text.includes(name), false, name);
  assert.equal(HEX64.test(text), false);
  assert.equal(/script\.google\.com|docs\.google\.com/.test(text), false);
  assert.deepEqual(Object.keys(r.data).sort(), VIEWER_DATA_KEYS);
  const d = r.data;
  assert.deepEqual([d.viewer, d.me, d.personal, d.rateToday, d.rateSource, d.usdToday, d.sheetUrl, d.plannerLinked], [true, "", false, null, "fallback", null, "", false]);
  for (const k of ["people", "expenses", "payments", "todos", "stamps", "stampDefs", "flights"]) assert.deepEqual(d[k], [], k);
  assert.deepEqual(d.paymentProblems, { at: "", list: [], more: 0 });
  assert.deepEqual(d.trip, { name: "Japan 2037", start: "2037-12-10", end: "2037-12-20", tz: "Asia/Tokyo" });
  const blankStop = P.stopFromRow({});
  for (const st of d.stops) {
    assert.deepEqual(Object.keys(st).sort(), Object.keys(blankStop).sort());
    for (const k of Object.keys(blankStop)) if (!STOP_KEPT.includes(k)) assert.deepEqual(st[k], blankStop[k], st.id + " " + k);
  }
  const blankStay = P.stayFromRow({});
  for (const sy of d.stays) {
    assert.deepEqual(Object.keys(sy).sort(), Object.keys(blankStay).sort());
    for (const k of Object.keys(blankStay)) if (!STAY_KEPT.includes(k)) assert.deepEqual(sy[k], blankStay[k], sy.id + " " + k);
  }
  assert.equal(d.stops.some((s) => s.id === "markstop0002"), false, "a removed stop is not sent");
  assert.equal(d.stays.some((s) => s.id === "markstay0002"), false, "a removed stay is not sent");
  assert.ok(d.stops.some((s) => s.id === "markstop0001" && s.title === "Tower view" && s.detail === "Top deck"));
  assert.equal(d.stops.find((s) => s.id === "markstop0001").ride, "", "a ride line is not sent");
  // The days are as a friend's load sends them (the eve included).
  const friend = await w.as(w.keys.Aron, "load");
  assert.deepEqual(d.days, friend.data.days);
});

// ---------- 3. a read, and only of the plan ----------

test("the viewer's load and rev read only Trip, Days, Stops and Stays, take no lock, change nothing, note no SEEN", async () => {
  const w = world();
  const nana = w.fake.viewerKey("Nana");
  w.fake.props.REV = "5";
  const before = w.snap();
  let looked = 0;
  const look = w.fake.world.lookAtPlan_;
  w.fake.world.lookAtPlan_ = (...a) => { looked++; return look(...a); };
  for (const k of Object.keys(w.fake.tableReads)) delete w.fake.tableReads[k];
  w.fake.resetCalls();
  const load = await w.as(nana, "load");
  const rev = await w.as(nana, "rev");
  assert.deepEqual([load.ok, load.rev, rev.ok, rev.rev], [true, 5, true, 5]);
  assert.deepEqual(Object.keys(w.fake.tableReads).sort(), ["Days", "Stays", "Stops", "Trip"]);
  assert.equal(w.fake.calls.withLock_, undefined);
  assert.equal(w.fake.calls.setProp_, undefined);
  assert.equal(w.fake.calls.appendObj_, undefined);
  assert.equal(looked, 0);
  assert.equal(w.snap(), before);
  assert.equal("Nana" in JSON.parse(w.fake.props.SEEN || "{}"), false);
});

// ---------- 4. every other action refused ----------

test("under a viewer key every other action, known or not, is bad_input viewOnly and changes nothing", async () => {
  const w = world();
  const nana = w.fake.viewerKey("Nana");
  const src = fs.readFileSync(path.join(__dirname, "..", "backend", "Actions.js"), "utf8");
  const start = src.indexOf("function dispatch_(");
  const body = src.slice(start, src.indexOf("\n}\n", start));
  const found = new Set([...body.matchAll(/action === "(\w+)"/g), ...body.matchAll(/case "(\w+)":/g)].map((m) => m[1]));
  // The structural check: the list is read from dispatch_ itself, so an action added there is tried here.
  for (const known of ["load", "rev", "history", "ticket", "migrate", "locate", "claudeLink", "listTickets", "listTicketFile", "links", "setLink", "cancelLink", "setViewer", "cancelViewer", "addExpense", "syncPayments", "syncTodos", "undo", "pressStamp", "addTicket", "planDiffs"]) assert.ok(found.has(known), known + " found in dispatch_");
  const all = [...new Set([...found, "history", "ticket", "migrate", "locate", "setViewer", "cancelViewer", "makeMeTheOwner", "__proto__",
    // The optional section's (Wrapped.js; dispatch_ names them by list), its switch off here: no sign of it.
    "wrapped", "wrappedPieces", "wrappedHave", "wrappedPut", "wrappedPublish", "wrappedSwitch", "wrappedStatus", "wrappedClean", "wrappedLive", "wrappedLinks", "wrappedLink"])].filter((a) => a !== "load" && a !== "rev");
  const args = {
    addExpense: { expense: ramen() }, updateExpense: { id: "seedexp001", patch: { title: "x" } }, deleteExpense: { id: "seedexp001" },
    addStop: { stop: { date: "2037-12-12", title: "x" } }, deleteStop: { id: "planstop1101" }, setDay: { date: "2037-12-12", patch: { title: "x" } },
    setLink: { name: "Aron", hash: sha256(newKey()), was: sha256(w.keys.Aron).slice(0, 12) }, cancelLink: { name: "Aron", was: sha256(w.keys.Aron).slice(0, 12) },
    setViewer: { name: "Gran", hash: sha256(newKey()), was: "" }, cancelViewer: { name: "Nana", was: w.home("Nana") },
    setPerson: { name: "Mika", patch: { etransfer: "x" } }, undo: { logId: 1 }, history: {}, ticket: { id: "x" },
  };
  const before = w.snap();
  assert.ok(all.length >= 30, "found " + all.length);
  for (const action of all) {
    for (const extra of [{}, { actor: "Mika" }]) {
      const r = await w.as(nana, action, args[action] || {}, extra);
      assert.deepEqual([r.ok, r.error, r.message], [false, "bad_input", VIEW_ONLY], action);
    }
  }
  assert.equal(w.snap(), before);
});

// ---------- 5. who may give one ----------

test("links, setViewer, cancelViewer: only the owner on their own key, and not while LINKS_PHONE is off", async () => {
  const w = world();
  const nana = w.fake.viewerKey("Nana");
  const good = () => ({ links: {}, setViewer: { name: "Gran", hash: sha256(newKey()), was: "" }, cancelViewer: { name: "Nana", was: w.home("Nana") } });
  const before = w.snap();
  for (const [key, extra] of [[w.keys.Aron, {}], [w.keys.Tess, { actor: "Mika" }], [w.fake.CHECK_KEY, { actor: "Mika" }], [SHARED, { actor: "Mika" }], [nana, { actor: "Mika" }]]) {
    for (const a of ["links", "setViewer", "cancelViewer"]) {
      const r = await w.as(key, a, good()[a], extra);
      assert.deepEqual([r.ok, r.error], [false, "bad_input"], a);
    }
  }
  assert.equal(w.snap(), before);
  w.fake.props.LINKS_PHONE = "off";
  const off = w.snap();
  for (const a of ["links", "setViewer", "cancelViewer"]) assert.equal((await w.mika(a, good()[a])).message, "Links are changed from the script editor only.", a);
  assert.equal(w.snap(), off);
});

// ---------- 6. setViewer ----------

test("setViewer: adds one (Log line, LINK_CHANGES, hash only), same hash again, stale was, bad names", async () => {
  const w = world();
  const key = newKey();
  const r = await w.mika("setViewer", { name: "Nana", hash: sha256(key), was: "" });
  assert.deepEqual(r.data, { name: "Nana", mark: sha256(key).slice(0, 12), at: "2037-12-01T09:00:00.000Z" });
  assert.deepEqual(JSON.parse(w.fake.props.VIEWER_KEYS), { Nana: { hash: sha256(key), at: "2037-12-01T09:00:00.000Z" } });
  assert.equal(w.fake.props.VIEWER_KEYS.includes(key), false);
  assert.equal(JSON.parse(w.fake.props.LINK_CHANGES).length, 1);
  const line = w.fake.tables.Log.filter((x) => x.kind === "link");
  assert.deepEqual(line.map((x) => [x.who, x.action, x.ref, x.summary]), [["Mika", "new", "Nana", "gave Nana a look-only link"]]);
  assert.equal((await w.as(key, "load")).data.viewer, true);
  const again = await w.mika("setViewer", { name: "Nana", hash: sha256(key), was: "whatever" });
  assert.equal(again.data.already, true);
  assert.equal((await w.mika("setViewer", { name: "Nana", hash: sha256(newKey()), was: "" })).error, "stale");
  for (const name of ["", "x".repeat(25), "__proto__", "Na\nna", " Nana", "mika", "TESS"]) {
    const bad = await w.mika("setViewer", { name, hash: sha256(newKey()), was: "" });
    assert.deepEqual([bad.error, bad.message], ["bad_input", "That name can’t be used. Use a short name nobody on the trip has."], JSON.stringify(name));
  }
  for (const a of [{ name: "Gran", hash: "x", was: "" }, { name: "Gran", hash: sha256(newKey()) }, { name: "Gran", hash: sha256(newKey()).toUpperCase(), was: "" }]) {
    assert.equal((await w.mika("setViewer", a)).error, "bad_input");
  }
});

test("setViewer: at most four; the fifth is limit; the day's cap counts friends' and viewers' links together", async () => {
  const w = world();
  for (const n of ["Nana", "Gran", "Opa", "Oma"]) assert.equal((await w.mika("setViewer", { name: n, hash: sha256(newKey()), was: "" })).ok, true, n);
  const fifth = await w.mika("setViewer", { name: "Aunt", hash: sha256(newKey()), was: "" });
  assert.deepEqual([fifth.error, fifth.message], ["limit", "That’s enough at-home links. Cancel one first."]);
  // A replacement is no new viewer: still allowed.
  assert.equal((await w.mika("setViewer", { name: "Nana", hash: sha256(newKey()), was: w.home("Nana") })).ok, true);
  const links = await w.mika("links");
  assert.deepEqual([links.data.home.map((h) => h.name), links.data.homeRoom], [["Nana", "Gran", "Opa", "Oma"], 0]);
  // A fresh trip: four friends' new links and eight more in the day make 12; the 13th, a viewer's, is refused.
  const c = world();
  for (let i = 0; i < 4; i++) assert.equal((await c.mika("setLink", { name: "Aron", hash: sha256(newKey()), was: JSON.parse(c.fake.props.PERSON_KEYS).Aron.hash.slice(0, 12) })).ok, true);
  c.fake.props.LINK_CHANGES = JSON.stringify(JSON.parse(c.fake.props.LINK_CHANGES).concat(Array(8).fill("2037-12-01T08:00:00.000Z")));
  const over = await c.mika("setViewer", { name: "Nana", hash: sha256(newKey()), was: "" });
  assert.deepEqual([over.error, over.message], ["limit", "That’s enough link changes for one day. Use the script editor for more."]);
});

test("setViewer refuses a hash that opens anything else; setLink refuses a viewer's hash", async () => {
  const w = world([ "Mika", "Aron", "Tess"], { seed: { desk: true } });
  const nana = w.fake.viewerKey("Nana");
  const taken = [sha256(w.keys.Aron), sha256(w.keys.Mika), sha256(nana), sha256(w.fake.CHECK_KEY), sha256(SHARED), sha256("claude-token"), sha256(w.fake.props.TICKET_DESK_KEY)];
  const before = w.snap();
  for (const hash of taken) assert.equal((await w.mika("setViewer", { name: "Gran", hash, was: "" })).error, "bad_input", hash);
  assert.equal(w.snap(), before);
  const r = await w.mika("setLink", { name: "Aron", hash: sha256(nana), was: sha256(w.keys.Aron).slice(0, 12) });
  assert.equal(r.error, "bad_input");
  assert.equal(w.snap(), before);
});

// ---------- 7. cancel and replace ----------

test("cancel and replace: the old key is bad_key at once; the new one loads; a spent hash never comes back", async () => {
  const w = world();
  const old = w.fake.viewerKey("Nana");
  assert.equal((await w.as(old, "load")).ok, true);
  const next = newKey();
  assert.equal((await w.mika("setViewer", { name: "Nana", hash: sha256(next), was: w.home("Nana") })).ok, true);
  assert.equal((await w.as(old, "rev")).error, "bad_key");
  assert.equal((await w.as(next, "load")).data.viewer, true);
  // The old hash is spent: setting it again (a late request) is refused.
  const late = await w.mika("setViewer", { name: "Nana", hash: sha256(old), was: w.home("Nana") });
  assert.equal(late.error, "stale");
  assert.equal((await w.as(old, "rev")).error, "bad_key");
  const c = await w.mika("cancelViewer", { name: "Nana", was: w.home("Nana") });
  assert.deepEqual(c.data, { name: "Nana", had: true });
  assert.equal((await w.as(next, "load")).error, "bad_key");
  assert.deepEqual(w.fake.tables.Log.filter((x) => x.kind === "link").map((x) => x.summary), ["gave Nana a look-only link", "cancelled Nana’s look-only link"]);
  assert.equal((await w.mika("setViewer", { name: "Gran", hash: sha256(next), was: "" })).error, "stale", "the cancelled hash is spent too");
  assert.deepEqual((await w.mika("cancelViewer", { name: "Gran", was: "" })).data, { name: "Gran", had: false });
  const stale = w.fake.viewerKey("Opa");
  assert.equal((await w.mika("cancelViewer", { name: "Opa", was: "aaaaaaaaaaaa" })).error, "stale");
  assert.equal((await w.as(stale, "rev")).ok, true);
});

// ---------- 8. not a person ----------

test("a viewer is not a person: links lists it under home only; no load, roll or split ever has it", async () => {
  const w = world();
  await w.as(w.keys.Aron, "load");
  const aron = await w.as(w.keys.Aron, "load");
  const check = await w.as(w.fake.CHECK_KEY, "load");
  const nana = w.fake.viewerKey("Nana");
  await w.as(nana, "load");
  const links = await w.mika("links");
  assert.deepEqual(links.data.home.map((h) => [h.name, h.mark]), [["Nana", sha256(nana).slice(0, 12)]]);
  assert.equal(links.data.homeRoom, 3);
  assert.equal(links.data.people.some((p) => p.name === "Nana") || links.data.left.some((p) => p.name === "Nana"), false);
  const owner = await w.mika("load");
  assert.equal(JSON.stringify([owner.data.people, owner.data.roll]).includes("Nana"), false);
  assert.deepEqual((await w.as(w.keys.Aron, "load")).data, aron.data);
  assert.deepEqual((await w.as(w.fake.CHECK_KEY, "load")).data, check.data);
  assert.equal("viewer" in aron.data, false);
  const stored = w.fake.props.VIEWER_KEYS;
  w.fake.world.issueLinks();
  assert.equal(w.fake.props.VIEWER_KEYS, stored);
  assert.equal(w.fake.logged.some((l) => l.includes("Nana")), false);
  for (const n of ["Mika", "Aron", "Tess"]) await w.as(w.keys[n], "load");
  w.fake.logged.length = 0;
  w.fake.world.retireSharedLink();
  assert.match(w.fake.logged[0], /^The shared link is retired/);
  for (const e of [ramen("Nana"), ramen("Mika", ["Mika", "Nana"])]) assert.equal((await w.mika("addExpense", { expense: e })).ok, false);
});

// ---------- 9. damage ----------

test("a broken VIEWER_KEYS keeps no friend out; a person's damaged entry keeps no viewer out", async () => {
  const w = world();
  const nana = w.fake.viewerKey("Nana");
  w.fake.props.VIEWER_KEYS = "not json";
  for (const n of ["Mika", "Aron", "Tess"]) assert.equal((await w.as(w.keys[n], "load")).ok, true, n);
  assert.equal((await w.as(nana, "load")).error, "bad_key");
  const v = world();
  const gran = v.fake.viewerKey("Gran");
  const keys = JSON.parse(v.fake.props.PERSON_KEYS);
  keys.Tess.hash = keys.Tess.hash.slice(1);
  v.fake.props.PERSON_KEYS = JSON.stringify(keys);
  assert.equal((await v.as(gran, "load")).data.viewer, true);
  assert.equal((await v.as("made-up-key", "load")).error, "server");
});

// ---------- 10. a person later given the same name ----------

test("a person later added with the viewer's name: each key still opens its own", async () => {
  const w = world();
  const viewer = w.fake.viewerKey("Nana");
  w.fake.primitives.appendObj_("People", { name: "Nana", initials: "NA", order: 4 });
  const person = w.fake.personKey("Nana");
  assert.equal((await w.as(viewer, "load")).data.viewer, true);
  const own = await w.as(person, "load");
  assert.deepEqual([own.data.me, own.data.personal, "viewer" in own.data], ["Nana", true, false]);
});

// ---------- 11. rate cap ----------

test("rate cap: 300 a link in ten minutes, the 301st busy, the next window answers; others unaffected", async () => {
  const w = world();
  let ms = Date.UTC(2037, 11, 1, 9, 0);
  w.fake.world.clockMs_ = () => ms;
  const nana = w.fake.viewerKey("Nana");
  const gran = w.fake.viewerKey("Gran");
  for (let i = 0; i < 300; i++) assert.equal((await w.as(nana, "rev")).ok, true, String(i));
  const over = await w.as(nana, "rev");
  assert.deepEqual([over.error, over.message], ["busy", "Too many looks just now. It opens again in a few minutes."]);
  assert.equal((await w.as(gran, "rev")).ok, true);
  for (let i = 0; i < 400; i++) assert.equal((await w.as(w.keys.Aron, "rev")).ok, true);
  assert.equal(Object.keys(w.fake.cache).some((k) => k.startsWith("VW_" + sha256(w.keys.Aron).slice(0, 12))), false);
  ms += 600000;
  assert.equal((await w.as(nana, "rev")).ok, true);
  const put = w.fake.world.cachePut_;
  w.fake.world.cachePut_ = () => { throw new Error("cache full"); };
  ms += 600000;
  for (let i = 0; i < 305; i++) assert.equal((await w.as(nana, "rev")).ok, true);
  w.fake.world.cachePut_ = put;
});

// ---------- 12. flights ----------

test("flights: with FLIGHT_ON the viewer gets what a friend gets; otherwise none; never flightUse", async () => {
  const w = world(["Mika", "Aron", "Tess"], { seed: { stops: [...PLAN.stops, { id: "flightstop01", date: "2037-12-12", time: "10:00", title: "Flight ZZ12", tkLater: "boarding" }] } });
  const nana = w.fake.viewerKey("Nana");
  w.fake.props.FLIGHTS_STATE = JSON.stringify({ "flightstop01|ZZ12": { f: { status: "on time", sched: "10:00", time: "10:05", terminal: "2", gate: "61", asOf: "2037-12-12T00:00:00Z" } } });
  w.fake.props.FLIGHTS_MAP = JSON.stringify({ "ZZ12|2037-12-12": { ap: "HND", dir: "D" } });
  assert.deepEqual((await w.as(nana, "load")).data.flights, []);
  w.fake.props.FLIGHT_ON = "1";
  const friend = await w.as(w.keys.Aron, "load");
  const viewer = await w.as(nana, "load");
  assert.equal(friend.data.flights.length, 1);
  assert.deepEqual(viewer.data.flights, friend.data.flights);
  assert.equal("flightUse" in viewer.data, false);
});

// ---------- 13. setup ----------

test("homeLinksStatus and cancelHomeLinks log names only; after it every viewer key is bad_key", async () => {
  const w = world();
  const keys = [w.fake.viewerKey("Nana"), w.fake.viewerKey("Gran")];
  w.fake.world.homeLinksStatus();
  assert.deepEqual(w.fake.logged.map((l) => l.replace(/\d{4}-\d{2}-\d{2}/, "D")), ["Nana: at-home link (made D).", "Gran: at-home link (made D)."]);
  w.fake.world.cancelHomeLinks();
  assert.equal(w.fake.logged.at(-1), "At-home links cancelled: Nana, Gran.");
  w.fake.world.homeLinksStatus();
  assert.equal(w.fake.logged.at(-1), "No at-home links.");
  assert.equal(HEX64.test(w.fake.logged.join("\n")), false);
  for (const k of keys) assert.equal((await w.as(k, "rev")).error, "bad_key");
});
