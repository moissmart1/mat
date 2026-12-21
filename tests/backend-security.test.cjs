// Security release (2026-11-18): a personal key per person, a read-only check
// key, the shared key retired by the owner. Through the fake backend, which
// runs the real Pure.js, Keys.js, Actions.js, Mcp.js and Setup.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const { createFakeBackend, sha256 } = require("./fake-backend.cjs");
const P = require("../backend/Pure.js");

const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "seed.json"), "utf8"));
const PLAN = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "plan.json"), "utf8"));
const SHARED = "test-key";
const T = { t: "claude-token" };
const rpc = (name, args) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
const ramen = (id = "exp0000001", paidBy = "Mika") => ({ id, day: "2037-12-12", title: "Ramen", amount: 1200, currency: "JPY", paidBy, split: ["Mika", "Aron", "Tess"] });

// A backend with a personal key for each name given; keys[name] is the key,
// tokens[name] that person's own connector token as it was made (issue 18).
function world(names = ["Mika", "Aron", "Tess"], seed = { ...SEED, ...PLAN }) {
  const fake = createFakeBackend(seed);
  const keys = {};
  for (const n of names) keys[n] = fake.personKey(n);
  const tokens = {};
  for (const n of names) tokens[n] = fake.claudeLinkOf(n);
  const as = (key, action, args = {}, extra = {}) => fake({ key, action, args, ...extra });
  return { fake, keys, tokens, as };
}

// Every key and token the world knows, to look for in logs and replies: the
// seed and each person's own connector token too.
const secretsOf = (w) => [SHARED, "claude-token", "claude-seed", w.fake.CHECK_KEY, ...Object.values(w.keys), ...Object.values(w.tokens).filter(Boolean)];
const holdsSecret = (w, text) => secretsOf(w).some((s) => String(text).includes(s));

// ---------- pure helpers ----------

test("hexOfBytes reads Apps Script's signed bytes as their low 8 bits", () => {
  assert.equal(P.hexOfBytes([0, 1, 15, 16, 127, -128, -1]), "00010f107f80ff");
  const digest = [...crypto.createHash("sha256").update("abc").digest()].map((b) => (b > 127 ? b - 256 : b));
  assert.equal(P.hexOfBytes(digest), sha256("abc"));
});

test("personKeysFrom keeps only well-formed entries; anything else is no keys", () => {
  const h = sha256("k");
  assert.deepEqual(P.personKeysFrom(JSON.stringify({ Mika: { hash: h, at: "2037-11-18T00:00:00Z" }, Aron: { hash: "short" }, "": { hash: h }, Tess: "x" })), { Mika: { hash: h, at: "2037-11-18T00:00:00Z" } });
  for (const raw of [null, "", "not json", "[1]", "3", "null"]) assert.deepEqual(P.personKeysFrom(raw), {}, String(raw));
});

test("keyHolder: person, check, shared or null; an empty key or a retired shared key never matches", () => {
  const people = { Mika: { hash: sha256("mika-key") }, Aron: { hash: sha256("aron-key") } };
  const check = sha256("check-key");
  const who = (k, shared = "shared-key") => P.keyHolder(k, sha256(k), shared, people, check);
  assert.deepEqual(who("mika-key"), { kind: "person", name: "Mika" });
  assert.deepEqual(who("aron-key"), { kind: "person", name: "Aron" });
  assert.deepEqual(who("check-key"), { kind: "check" });
  assert.deepEqual(who("shared-key"), { kind: "shared" });
  assert.equal(who("shared-key", null), null, "no TRIP_KEY: no shared key at all");
  assert.equal(who("", ""), null);
  assert.equal(P.keyHolder("", sha256(""), "", { X: { hash: sha256("") } }, sha256("")), null, "an empty key never matches, even an empty key's hash");
  assert.equal(who("nope"), null);
  assert.equal(P.keyHolder("mika-key", "nothex", "shared-key", people, check), null);
  assert.equal(P.keyHolder(undefined, undefined, "shared-key", people, check), null);
});

test("keyHolder compares every stored hash, whatever matches first (no early exit)", () => {
  const seen = [];
  const people = {};
  for (const n of ["A", "B", "C"]) people[n] = { get hash() { seen.push(n); return sha256(n + "-key"); } };
  P.keyHolder("A-key", sha256("A-key"), "", people, sha256("c"));
  assert.deepEqual(seen, ["A", "B", "C"]);
});

test("blankSecrets hides each secret and anything shaped like a key, token or id", () => {
  const t = P.blankSecrets("boom k=abc12 and Requested entity was not found: 1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789", ["abc12"]);
  assert.equal(t, "boom k=(hidden) and Requested entity was not found: (hidden)");
  assert.equal(P.blankSecrets("Cannot read properties of undefined (reading 'id')", []), "Cannot read properties of undefined (reading 'id')");
});

// ---------- the Apps Script glue ----------

test("Env.js: sha256Hex_ uses Utilities.computeDigest (SHA-256, UTF-8); newPersonKey_ is two UUIDs, 64 hex", () => {
  const asked = [];
  const ctx = vm.createContext({
    Utilities: {
      DigestAlgorithm: { SHA_256: "SHA_256" },
      Charset: { UTF_8: "UTF_8" },
      computeDigest: (alg, text, cs) => { asked.push([alg, text, cs]); return [...crypto.createHash("sha256").update(text, "utf8").digest()].map((b) => (b > 127 ? b - 256 : b)); },
      getUuid: () => crypto.randomUUID(),
    },
  });
  for (const f of ["Pure.js", "Env.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "backend", f), "utf8"), ctx);
  assert.equal(ctx.sha256Hex_("café"), sha256("café"));
  assert.deepEqual(asked, [["SHA_256", "café", "UTF_8"]]);
  const k = ctx.newPersonKey_();
  assert.match(k, /^[0-9a-f]{64}$/);
  assert.notEqual(k, ctx.newPersonKey_());
});

test("CheckKey.js holds only the hash, as given in the brief", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "backend", "CheckKey.js"), "utf8");
  assert.match(src, /^var CHECK_KEY_HASH = "f2f89b3b2b97f6b6cbdb1ffb78d6124b8f7394a1f8ba693e6ca1c3fe358a6aea";$/m);
  const ctx = vm.createContext({});
  vm.runInContext(src, ctx);
  assert.match(ctx.CHECK_KEY_HASH, /^[0-9a-f]{64}$/);
});

test("appsscript.json asks for no new permission (the three scopes as before)", () => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "backend", "appsscript.json"), "utf8"));
  assert.deepEqual(m.oauthScopes, ["https://www.googleapis.com/auth/spreadsheets.currentonly", "https://www.googleapis.com/auth/script.external_request", "https://www.googleapis.com/auth/spreadsheets"]);
  for (const f of fs.readdirSync(path.join(__dirname, "..", "backend")).filter((f) => f.endsWith(".js"))) {
    const src = fs.readFileSync(path.join(__dirname, "..", "backend", f), "utf8");
    assert.equal(/getUi\(|newTrigger\(|ScriptApp\.newTrigger/.test(src), false, f + " has no dialog and no trigger");
  }
});

// ---------- who is calling ----------

test("each holder kind: a person is that person, the shared key as before, the check key reads only, anything else bad_key", async () => {
  const w = world();
  const mine = await w.as(w.keys.Aron, "load");
  assert.deepEqual([mine.ok, mine.data.me, mine.data.personal], [true, "Aron", true]);
  const shared = await w.as(SHARED, "load");
  assert.deepEqual([shared.ok, shared.data.me, shared.data.personal], [true, "", false]);
  const check = await w.as(w.fake.CHECK_KEY, "load");
  assert.deepEqual([check.ok, check.data.me, check.data.personal], [true, "", false]);
  assert.ok(check.data.days.length > 0, "the check key sees the days (the release check waits for them)");
  // A look-only link (issue 103): the viewer load, nobody's name, and nothing else.
  const nana = w.fake.viewerKey("Nana");
  const viewer = await w.as(nana, "load");
  assert.deepEqual([viewer.ok, viewer.data.viewer, viewer.data.me, viewer.data.personal, viewer.data.people], [true, true, "", false, []]);
  assert.ok(viewer.data.days.length > 0);
  assert.deepEqual([(await w.as(nana, "rev")).ok, (await w.as(nana, "history")).message], [true, "This is a look-only link. It can’t change anything."]);
  for (const r of [mine, shared, check]) assert.equal("viewer" in r.data, false);
  for (const key of ["", undefined, null, 42, "wrong", w.keys.Aron.slice(1), w.keys.Aron + "0", w.keys.Aron.toUpperCase(), sha256(w.keys.Aron), nana.slice(1), nana.toUpperCase(), sha256(nana)]) {
    const r = await w.as(key, "load");
    assert.deepEqual([r.ok, r.error, r.data], [false, "bad_key", undefined], String(key));
  }
});

test("with TRIP_KEY missing there is no shared key at all; personal keys and the check key still work", async () => {
  const w = world();
  delete w.fake.props.TRIP_KEY;
  w.fake.primitives.forgetTripKey_();
  for (const key of [SHARED, "", undefined]) assert.equal((await w.as(key, "load")).error, "bad_key", String(key));
  assert.equal((await w.as(w.keys.Mika, "load")).ok, true);
  assert.equal((await w.as(w.fake.CHECK_KEY, "rev")).ok, true);
});

test("another person's key makes the request theirs; body.actor is ignored under a personal key", async () => {
  const w = world();
  const r = await w.as(w.keys.Aron, "addExpense", { expense: ramen("exp0000001", "Aron") }, { actor: "Mika" });
  assert.equal(r.ok, true);
  assert.equal(r.data.expense.addedBy, "Aron");
  assert.equal(w.fake.tables.Log.at(-1).who, "Aron");
  // An old phone's queued line still names its own actor: written as the key's person.
  const old = await w.as(w.keys.Tess, "addExpense", { expense: ramen("exp0000002") }, { actor: "Mika", via: "app" });
  assert.equal(old.data.expense.addedBy, "Tess");
  // No actor at all is fine on a personal key; on the shared key it still needs one.
  assert.equal((await w.as(w.keys.Mika, "addExpense", { expense: ramen("exp0000003") })).ok, true);
  const noActor = await w.as(SHARED, "addExpense", { expense: ramen("exp0000004") });
  assert.deepEqual([noActor.ok, noActor.error], [false, "bad_input"]);
  // The shared key still takes the phone's word, as before.
  assert.equal((await w.as(SHARED, "addExpense", { expense: ramen("exp0000005") }, { actor: "Aron" })).data.expense.addedBy, "Aron");
});

test("a key whose person is no longer on the trip opens nothing", async () => {
  const w = world();
  const ghost = w.fake.personKey("Somebody");
  assert.equal((await w.as(ghost, "load")).error, "bad_key");
});

test("a cancelled link is refused on the very next request; a replaced link: the old one refused, the new one works", async () => {
  const w = world();
  assert.equal((await w.as(w.keys.Aron, "rev")).ok, true);
  w.fake.world.cancelLinkForPerson2();
  assert.equal((await w.as(w.keys.Aron, "rev")).error, "bad_key");
  assert.equal((await w.as(w.keys.Mika, "rev")).ok, true, "the others keep theirs");
  assert.deepEqual(w.fake.logged, ["Aron: link cancelled."]);

  w.fake.logged.length = 0;
  w.fake.world.newLinkForPerson3();
  assert.equal((await w.as(w.keys.Tess, "rev")).error, "bad_key", "the old link stops at once");
  const line = w.fake.logged.find((l) => l.startsWith("Tess’s link: "));
  const fresh = /#k=([0-9a-f]{64})$/.exec(line)[1];
  assert.notEqual(fresh, w.keys.Tess);
  const r = await w.as(fresh, "load");
  assert.deepEqual([r.ok, r.data.me], [true, "Tess"]);
  assert.equal(w.fake.props.PERSON_KEYS.includes(fresh), false, "only its hash is stored");
});

// ---------- only yourself ----------

test("e-Transfer: your own on your link; anyone else's refused; any change refused on the shared key", async () => {
  const w = world();
  const self = await w.as(w.keys.Aron, "setPerson", { name: "Aron", patch: { etransfer: "a@example.com" } });
  assert.equal(self.ok, true);
  const other = await w.as(w.keys.Aron, "setPerson", { name: "Mika", patch: { etransfer: "evil@example.com" } });
  assert.deepEqual([other.ok, other.error, other.message], [false, "bad_input", "You can only change your own settings."]);
  for (const actor of ["Mika", "Aron"]) {
    const shared = await w.as(SHARED, "setPerson", { name: "Aron", patch: { etransfer: "evil@example.com" } }, { actor });
    assert.deepEqual([shared.ok, shared.error, shared.message], [false, "bad_input", "Open your own link to change an e-Transfer address."], actor);
  }
  const cleared = await w.as(SHARED, "setPerson", { name: "Aron", patch: { etransfer: "" } }, { actor: "Aron" });
  assert.equal(cleared.ok, false, "clearing one is a change too");
  const people = (await w.as(SHARED, "load")).data.people;
  assert.deepEqual(people.map((p) => p.etransfer), ["", "a@example.com", ""]);
  // Simplify is the owner's, on the owner's own key only (#165, review M5): not on the shared key, whoever it says it is.
  const sharedOwner = await w.as(SHARED, "setPerson", { name: "Mika", patch: { simplify: false, etransfer: "" } }, { actor: "Mika" });
  assert.deepEqual([sharedOwner.ok, sharedOwner.message], [false, "Only Mika can change this"]);
  assert.equal((await w.as(w.keys.Mika, "setPerson", { name: "Mika", patch: { simplify: false } })).ok, true);
  // Simplify is the owner's alone (#165): anyone else's is refused, on any key.
  const notOwner = await w.as(SHARED, "setPerson", { name: "Aron", patch: { simplify: false, etransfer: "a@example.com" } }, { actor: "Aron" });
  assert.deepEqual([notOwner.ok, notOwner.error, notOwner.message], [false, "bad_input", "Only Mika can change this"]);
  // Under a personal key, nothing of another person's row: not their Simplify either.
  assert.equal((await w.as(w.keys.Mika, "setPerson", { name: "Aron", patch: { simplify: true } })).error, "bad_input");
  assert.equal(w.fake.tables.People.find((p) => p.name === "Aron").etransfer, "a@example.com");
});

test("the shared-key e-Transfer refusal holds before any personal link exists", async () => {
  const fake = createFakeBackend({ ...SEED });
  assert.equal(fake.props.PERSON_KEYS, undefined);
  const r = await fake({ key: SHARED, actor: "Mika", action: "setPerson", args: { name: "Mika", patch: { etransfer: "m@example.com" } } });
  assert.deepEqual([r.ok, r.message], [false, "Open your own link to change an e-Transfer address."]);
});

test("a picture is only ever your own; on your link the name you send must be yours", async () => {
  const JPEG = require("./fixtures/picture.json").jpeg;
  const w = world();
  assert.equal((await w.as(w.keys.Mika, "setPerson", { name: "Mika", patch: { photo: JPEG } })).ok, true);
  assert.equal((await w.as(w.keys.Aron, "setPerson", { name: "Mika", patch: { photo: "" } })).ok, false);
  const log = w.fake.tables.Log.at(-1);
  assert.equal((await w.as(w.keys.Aron, "undo", { logId: Number(log.id) })).ok, false, "nor undo someone else's");
  assert.equal(w.fake.tables.People[0].photo, JPEG);
});

test("a claim on a Before item: on your link you can't take over someone else's or undo their claim; the shared key keeps Take it over", async () => {
  const BOOK = [["#", "Item", "Book by", "Status"], [1, "JR pass", "2037-12-01", ""]];
  const w = world(["Mika", "Aron", "Tess"], { ...SEED, plannerId: "plannerid0000000000000000000x", plannerTabs: { "Book Now": BOOK, "Change Log": [["#", "Tab", "Old value", "New value"]] } });
  assert.equal((await w.as(w.keys.Mika, "syncTodos", { force: true })).ok, true);
  const mine = await w.as(w.keys.Aron, "claimTodo", { id: "1", on: true });
  assert.equal(mine.ok, true);
  const over = await w.as(w.keys.Mika, "claimTodo", { id: "1", on: true });
  assert.deepEqual([over.ok, over.message], [false, "Someone else is on this one. Ask them to hand it back first."]);
  const undo = await w.as(w.keys.Mika, "undo", { logId: mine.data.logId });
  assert.equal(undo.ok, false);
  assert.equal(w.fake.tables.Todos[0].claimed_by, "Aron");
  assert.equal((await w.as(w.keys.Aron, "undo", { logId: mine.data.logId })).ok, true, "they can undo their own");
  assert.equal((await w.as(w.keys.Aron, "claimTodo", { id: "1", on: true })).ok, true);
  const shared = await w.as(SHARED, "claimTodo", { id: "1", on: true }, { actor: "Mika" });
  assert.equal(shared.ok, true, "the shared key behaves as before");
  // Ticking off stays for everyone (a shared booking, not one person's own).
  assert.equal((await w.as(w.keys.Tess, "tickTodo", { id: "1" })).ok, true);
});

test("stamps are pressed as the key's person only, whatever the phone says", async () => {
  const at = "2030-01-05T01:00:00.000Z";
  const fake = createFakeBackend({}, { clock: () => at });
  fake.tables.StampDefs.push({ id: "d1", date: "2030-01-05", name_ja: "試験", name_en: "Testville", place: "Test Hall", motif: "lantern", ink: "shu", shape: "round" });
  const key = fake.personKey("Aron");
  const r = await fake({ key, actor: "Mika", action: "pressStamp", args: { def: "d1", at } });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual([r.data.stamp.who, fake.tables.Stamps[0].id], ["Aron", "d1|Aron"]);
  const undo = await fake({ key: fake.personKey("Mika"), action: "undo", args: { logId: r.data.logId } });
  assert.deepEqual([undo.ok, undo.message], [false, "You can only change your own stamp."]);
});

// ---------- the check key ----------

test("the check key may load, rev, history and migrate, and nothing else; its load hides e-Transfer addresses", async () => {
  const w = world();
  await w.as(w.keys.Mika, "setPerson", { name: "Mika", patch: { etransfer: "mika@example.com" } });
  const C = w.fake.CHECK_KEY;
  for (const a of ["load", "rev", "history", "migrate"]) assert.equal((await w.as(C, a)).ok, true, a);
  const before = JSON.stringify(w.fake.tables);
  const writes = ["addExpense", "updateExpense", "deleteExpense", "restoreExpense", "addPayment", "removePayment", "restorePayment", "setPerson", "addStop", "updateStop", "deleteStop", "restoreStop", "saveStay", "deleteStay", "restoreStay", "setDay", "undo", "tickTodo", "claimTodo", "pressStamp", "syncPayments", "syncTodos", "locate", "claudeLink", "linkPlanner", "nope"];
  for (const a of writes) {
    const r = await w.as(C, a, { expense: ramen("exp0000009"), name: "Mika", patch: { etransfer: "x@example.com" }, id: "seedexp001", logId: 1 }, { actor: "Mika" });
    assert.deepEqual([r.ok, r.error, r.message], [false, "bad_input", "This key can only read the trip."], a);
  }
  assert.equal(JSON.stringify(w.fake.tables), before, "nothing changed");
  const load = (await w.as(C, "load")).data;
  assert.deepEqual(load.people.map((p) => p.etransfer), ["", "", ""]);
  assert.equal(JSON.stringify(load).includes("mika@example.com"), false);
});

test("issue 135: the check key's load carries no expense title or note and no Before note or link; counts and days stay", async () => {
  const BOOK = [["#", "Item", "Book by", "Status", "Notes", "Booking link"], [1, "Night bus", "2037-12-01", "Booked", "Conf QZ7731905", "https://example.test/booking/QZ7731905"]];
  const w = world(["Mika", "Aron", "Tess"], { ...SEED, ...PLAN, plannerId: "plannerid0000000000000000000x", plannerTabs: { "Book Now": BOOK, "Change Log": [["#", "Tab", "Old value", "New value"]] } });
  assert.equal((await w.as(w.keys.Mika, "syncTodos", { force: true })).ok, true);
  const exp = { ...ramen("exp0000077"), title: "Bus QZ7731905", note: "ref QZ7731905" };
  assert.equal((await w.as(w.keys.Mika, "addExpense", { expense: exp })).ok, true);
  const mine = (await w.as(w.keys.Aron, "load")).data;
  assert.ok(JSON.stringify(mine).includes("QZ7731905"), "a person's own load is unchanged");
  assert.equal(mine.expenses.find((e) => e.id === "exp0000077").title, "Bus QZ7731905");
  assert.equal(mine.todos[0].note, "Conf QZ7731905");
  const check = (await w.as(w.fake.CHECK_KEY, "load")).data;
  assert.equal(JSON.stringify(check).includes("QZ7731905"), false);
  const e = check.expenses.find((x) => x.id === "exp0000077");
  assert.deepEqual([e.title, e.note, e.amount, e.paidBy], ["", "", 1200, "Mika"]);
  assert.deepEqual([check.todos[0].item, check.todos[0].note, check.todos[0].link], ["Night bus", "", ""]);
  assert.equal(check.expenses.length, mine.expenses.length);
  assert.ok(check.days.length > 0 && Array.isArray(check.stops), "what ship's live check waits for is still there");
  // Its History: the lines, none of their words (a sentence names the typed title).
  const mineH = (await w.as(w.keys.Aron, "history")).data.entries;
  assert.ok(JSON.stringify(mineH).includes("QZ7731905"), "a person's History still has the words");
  const h = (await w.as(w.fake.CHECK_KEY, "history")).data.entries;
  assert.equal(h.length, mineH.length);
  assert.equal(JSON.stringify(h).includes("QZ7731905"), false);
  assert.ok(h.every((x) => x.summary === "" && typeof x.id === "number"));
});

// ---------- the Claude link and the connector ----------

test("the connector keeps working after TRIP_KEY is gone, and writes as the owner", () => {
  const w = world();
  delete w.fake.props.TRIP_KEY;
  w.fake.primitives.forgetTripKey_();
  const r = w.fake.mcp(rpc("add_stop", { date: "2037-12-12", title: "Tower" }), { ...T, as: "Tess" });
  assert.notEqual(r.result.isError, true, JSON.stringify(r));
  assert.deepEqual([w.fake.tables.Log.at(-1).who, w.fake.tables.Log.at(-1).via], ["Mika", "claude"]);
  const trip = w.fake.mcp(rpc("get_trip", {}), T);
  assert.ok(JSON.parse(trip.result.content[0].text).days.length > 0);
  assert.equal(w.fake.mcp(rpc("get_trip", {}), { t: "wrong" }).error.code, -32001, "the token check is unchanged");
  // Issue 18: Tess's own token writes as Tess, whatever as says.
  const own = w.fake.mcp(rpc("add_stop", { date: "2037-12-12", title: "Tower 2" }), { t: w.tokens.Tess, as: "Mika" });
  assert.notEqual(own.result.isError, true, JSON.stringify(own));
  assert.deepEqual([w.fake.tables.Log.at(-1).who, w.fake.tables.Log.at(-1).via], ["Tess", "claude"]);
});

test("the connector cannot reach claudeLink, migrate or locate", () => {
  const w = world();
  for (const action of ["claudeLink", "migrate", "locate", "setPerson", "claimTodo"]) {
    const r = w.fake.world.handleAs_({ kind: "claude", name: "Mika" }, { action, args: {} });
    assert.equal(r.ok, false, action);
  }
});

// ---------- the owner functions ----------

test("issueLinks makes a link for each person without one, logs each once, and stores only hashes", async () => {
  const fake = createFakeBackend({ ...SEED });
  fake.props.SITE_URL = "https://example.test/mat/";
  fake.world.issueLinks();
  const lines = fake.logged.slice();
  assert.equal(lines.length, 3);
  const links = lines.map((l) => /^(\w+)’s link: https:\/\/example\.test\/mat\/#k=([0-9a-f]{64})$/.exec(l));
  assert.ok(links.every(Boolean), lines.join("\n"));
  assert.deepEqual(links.map((m) => m[1]), ["Mika", "Aron", "Tess"]);
  const stored = JSON.parse(fake.props.PERSON_KEYS);
  for (const m of links) {
    assert.equal(stored[m[1]].hash, sha256(m[2]));
    assert.equal(fake.props.PERSON_KEYS.includes(m[2]), false);
    assert.equal((await fake({ key: m[2], action: "load" })).data.me, m[1]);
  }
  fake.logged.length = 0;
  fake.world.issueLinks();
  assert.deepEqual(fake.logged.map((l) => l.replace(/\d{4}-\d{2}-\d{2}/, "D")), ["Mika: already has a link (issued D).", "Aron: already has a link (issued D).", "Tess: already has a link (issued D).", "Nobody needed a new link."]);
});

test("issueLinks without SITE_URL prints #k=<key> and says where to put it", () => {
  const fake = createFakeBackend({ ...SEED });
  fake.world.issueLinks();
  assert.match(fake.logged[0], /^Mika’s link: #k=[0-9a-f]{64}$/);
  assert.equal(fake.logged.length, 4, "three links and one hint");
  assert.match(fake.logged[3], /Put the app’s address in front of each link/);
});

test("linksStatus says who has a link and whether the shared link works; never a key", () => {
  const w = world(["Mika", "Aron"]);
  w.fake.world.linksStatus();
  assert.deepEqual(w.fake.logged.map((l) => l.replace(/\d{4}-\d{2}-\d{2}/, "D")), ["1. Mika: has a link (issued D)", "2. Aron: has a link (issued D)", "3. Tess: no link yet", "The shared link still works.", "No at-home links.", "The old Claude link (one for the whole trip) still works. Once yours is copied from the app into Claude, run retireOldClaudeLink."]);
});

test("retireSharedLink refuses while someone has no link; then deletes TRIP_KEY and its cached copy", async () => {
  const w = world(["Mika", "Aron"]);
  assert.equal((await w.as(SHARED, "rev")).ok, true); // cached now
  w.fake.world.retireSharedLink();
  assert.deepEqual(w.fake.logged, ["Not retired: Tess has no personal link yet. Run issueLinks first."]);
  assert.equal(w.fake.props.TRIP_KEY, SHARED);
  assert.equal((await w.as(SHARED, "rev")).ok, true);
  w.fake.logged.length = 0;
  w.keys.Tess = w.fake.personKey("Tess");
  for (const n of ["Mika", "Aron", "Tess"]) assert.equal((await w.as(w.keys[n], "load")).ok, true, n); // each opens their own link
  w.fake.world.retireSharedLink();
  assert.deepEqual(w.fake.logged, ["The shared link is retired: it stops working now. Personal links, the check key and the Claude link still work."]);
  assert.equal("TRIP_KEY" in w.fake.props, false);
  assert.equal((await w.as(SHARED, "rev")).error, "bad_key", "refused on the next request, despite the cache");
  for (const n of ["Mika", "Aron", "Tess"]) assert.equal((await w.as(w.keys[n], "rev")).ok, true, n);
  assert.equal((await w.as(w.fake.CHECK_KEY, "rev")).ok, true);
  w.fake.logged.length = 0;
  w.fake.world.showInvite();
  assert.match(w.fake.logged[0], /^There is no shared link any more: personal links replace it\./);
});

test("showInvite prints the shared key only while it exists, saying personal links replace it", () => {
  const fake = createFakeBackend({});
  fake.world.showInvite();
  assert.equal(fake.logged.length, 1);
  assert.match(fake.logged[0], /^Shared trip key \(personal links replace it: .*\): test-key$/);
});

test("newLinkForPerson / cancelLinkForPerson beyond the trip's people say so and change nothing", () => {
  const w = world();
  const before = w.fake.props.PERSON_KEYS;
  w.fake.world.newLinkForPerson6();
  w.fake.world.cancelLinkForPerson4();
  assert.deepEqual(w.fake.logged, ["There is no person 6 on this trip.", "There is no person 4 on this trip."]);
  assert.equal(w.fake.props.PERSON_KEYS, before);
});

// ---------- errors and logs ----------

test("a thrown error answers the plain sentence; the owner's log gets the detail with every key blanked", async () => {
  const w = world();
  w.fake.world.history_ = () => { throw new Error("boom with " + w.keys.Aron + " and test-key and claude-token"); };
  const r = await w.as(w.keys.Aron, "history");
  assert.deepEqual([r.ok, r.error, r.message], [false, "server", "Something went wrong on our side. Try again."]);
  assert.equal(w.fake.consoleLines.length, 1);
  assert.match(w.fake.consoleLines[0], /^handle_: .*boom with \(hidden\) and \(hidden\) and \(hidden\)/);
  assert.equal(holdsSecret(w, w.fake.consoleLines[0]), false);
});

test("no key or token reaches a Log row, a History sentence, a reply or the owner's run log, except the new links", async () => {
  const w = world();
  w.fake.props.PLANNER_ID = "plannerid0000000000000000000x";
  const replies = [];
  for (const k of [w.keys.Mika, w.keys.Aron, SHARED, w.fake.CHECK_KEY, "wrong"]) {
    replies.push(await w.as(k, "load"), await w.as(k, "history"), await w.as(k, "addExpense", { expense: ramen("exp" + Math.random().toString(36).slice(2, 9).padEnd(7, "0")) }, { actor: "Mika" }), await w.as(k, "claudeLink"));
  }
  // A look-only link given, used, replaced and cancelled (issue 103): its key and hash nowhere either.
  const nana = w.fake.viewerKey("Nana");
  replies.push(await w.as(nana, "load"), await w.as(nana, "history"));
  const next = crypto.randomBytes(32).toString("hex");
  const was = sha256(nana).slice(0, 12);
  replies.push(await w.as(w.keys.Mika, "setViewer", { name: "Nana", hash: sha256(next), was }), await w.as(w.keys.Mika, "links"));
  replies.push(await w.as(w.keys.Mika, "cancelViewer", { name: "Nana", was: sha256(next).slice(0, 12) }));
  w.fake.world.homeLinksStatus();
  w.fake.world.cancelHomeLinks();
  w.fake.world.linksStatus();
  w.fake.world.retireSharedLink();
  w.fake.world.cancelLinkForPerson1();
  const text = JSON.stringify([replies.filter((r) => r.data && !r.data.token), w.fake.tables, w.fake.logged, w.fake.consoleLines]);
  assert.equal(holdsSecret(w, text), false);
  for (const s of [nana, next, sha256(nana), sha256(next)]) assert.equal(text.includes(s), false);
  assert.equal(text.includes("plannerid0000000000000000000x"), false);
});

// ---------- fix round 1 (review 2026-11-18) ----------

test("I2: the shared key is read from Script Properties on every request, never from a cached copy", async () => {
  const w = world();
  assert.equal(w.fake.primitives.tripKey_(), SHARED); // a cached copy now exists
  delete w.fake.props.TRIP_KEY; // deleted by hand, cache left as it was
  assert.equal((await w.as(SHARED, "rev")).error, "bad_key", "refused at once");
  w.fake.props.TRIP_KEY = SHARED;
  assert.equal((await w.as(SHARED, "rev")).ok, true);
});

test("I3: a PERSON_KEYS that is there but not a JSON object lets nobody in and wipes nobody (the plain server sentence)", async () => {
  for (const raw of ["{bad", "[]", "null", '"x"', "3"]) {
    const w = world();
    w.fake.props.PERSON_KEYS = raw;
    const r = await w.as(w.keys.Mika, "load");
    assert.deepEqual([r.ok, r.error, r.message], [false, "server", "Something went wrong on our side. Try again."], raw);
    assert.equal((await w.as(SHARED, "load")).error, "server", "not even the shared key: nothing is decided on a broken property");
    w.fake.logged.length = 0;
    w.fake.world.linksStatus();
    assert.match(w.fake.logged[0], /^PERSON_KEYS can’t be read/, raw);
    w.fake.logged.length = 0;
    w.fake.world.issueLinks();
    assert.match(w.fake.logged[0], /^PERSON_KEYS can’t be read/);
    assert.equal(w.fake.props.PERSON_KEYS, raw, "issueLinks does not overwrite it");
  }
  const empty = world();
  empty.fake.props.PERSON_KEYS = "";
  assert.equal((await empty.as(SHARED, "rev")).ok, true, "an empty property is simply no personal keys");
});

test("minor: undoing someone else's undo can't move their claim; the connector follows the owner's own rule", async () => {
  const BOOK = [["#", "Item", "Book by", "Status"], [1, "JR pass", "2037-12-01", ""]];
  const w = world(["Mika", "Aron", "Tess"], { ...SEED, plannerId: "plannerid0000000000000000000x", plannerTabs: { "Book Now": BOOK, "Change Log": [["#", "Tab", "Old value", "New value"]] } });
  await w.as(w.keys.Mika, "syncTodos", { force: true });
  const claim = await w.as(w.keys.Aron, "claimTodo", { id: "1", on: true });
  const undo = await w.as(w.keys.Aron, "undo", { logId: claim.data.logId }); // Aron takes her own back
  assert.equal(undo.ok, true);
  const again = await w.as(w.keys.Mika, "undo", { logId: undo.data.logId }); // would put Aron back on it
  assert.equal(again.ok, false, "Mika can't put Aron's claim back");
  assert.equal(w.fake.tables.Todos[0].claimed_by, "");
  const aron2 = await w.as(w.keys.Aron, "claimTodo", { id: "1", on: true });
  const viaClaude = w.fake.world.handleAs_({ kind: "claude", name: "Mika" }, { action: "undo", args: { logId: aron2.data.logId } });
  assert.equal(viaClaude.ok, false, "the connector (the owner) can't undo Aron's claim either");
  assert.equal(w.fake.tables.Todos[0].claimed_by, "Aron");
});

test("minor: via claude from a phone is ignored; only the connector's own path sets it", async () => {
  const w = world();
  const r = await w.as(w.keys.Mika, "addExpense", { expense: ramen("exp0000071") }, { via: "claude" });
  assert.equal(r.ok, true);
  assert.equal(w.fake.tables.Log.at(-1).via, "app");
  const s = await w.as(SHARED, "addExpense", { expense: ramen("exp0000072") }, { actor: "Mika", via: "claude" });
  assert.equal(s.ok, true);
  assert.equal(w.fake.tables.Log.at(-1).via, "app");
});

test("minor: names are looked up as own properties; a name like constructor gets its link; __proto__ is refused", () => {
  const fake = createFakeBackend({ ...SEED, people: { Tess: { name: "constructor" } } });
  fake.world.issueLinks();
  assert.ok(fake.logged.some((l) => /^constructor’s link: #k=[0-9a-f]{64}$/.test(l)), fake.logged.join("\n"));
  const odd = createFakeBackend({ ...SEED, people: { Tess: { name: "__proto__" } } });
  odd.world.issueLinks();
  assert.ok(odd.logged.some((l) => l === "__proto__: no link made: that name can’t be used. Change it in the People tab."), odd.logged.join("\n"));
  odd.logged.length = 0;
  odd.world.retireSharedLink();
  assert.match(odd.logged[0], /^Not retired: __proto__ has no personal link yet/);
});

test("minor: retireSharedLink refuses when the People tab reads as empty", () => {
  const w = world();
  w.fake.tables.People.length = 0;
  w.fake.world.retireSharedLink();
  assert.deepEqual(w.fake.logged, ["Not retired: the People tab lists nobody."]);
  assert.equal(w.fake.props.TRIP_KEY, SHARED);
});

test("minor: links for names no longer on the trip are listed by linksStatus and removed by issueLinks (names only)", async () => {
  const w = world();
  const ghost = w.fake.personKey("Old name");
  w.fake.world.linksStatus();
  assert.ok(w.fake.logged.includes("Not on the trip any more, still has a link: Old name. Run issueLinks to remove it."), w.fake.logged.join("\n"));
  w.fake.logged.length = 0;
  w.fake.world.issueLinks();
  assert.ok(w.fake.logged.includes("Removed the link of someone no longer on the trip: Old name."), w.fake.logged.join("\n"));
  assert.equal(JSON.parse(w.fake.props.PERSON_KEYS)["Old name"], undefined);
  assert.equal(holdsSecret({ ...w, keys: { ...w.keys, ghost } }, w.fake.logged.join("\n")), false);
});

test("linksStatus with an empty People tab says it lists nobody and suggests nothing (issueLinks would refuse)", () => {
  const w = world();
  w.fake.personKey("Old name");
  w.fake.tables.People.length = 0;
  w.fake.logged.length = 0;
  w.fake.world.linksStatus();
  const said = w.fake.logged.join("\n");
  assert.match(said, /Still has a link: .*Old name\. The People tab lists nobody\./);
  assert.equal(/issueLinks/.test(said), false, said);
});

test("minor: once retired, setup never makes a shared key again, even with no personal keys left", async () => {
  const w = world();
  for (const n of ["Mika", "Aron", "Tess"]) await w.as(w.keys[n], "load");
  w.fake.world.retireSharedLink();
  assert.equal(w.fake.props.SHARED_RETIRED, "yes");
  const src = fs.readFileSync(path.join(__dirname, "..", "backend", "Setup.js"), "utf8");
  assert.match(src, /getProperty\("SHARED_RETIRED"\)/, "setup checks the flag");
});

test("minor: an e-mail address in an error's text is blanked in the owner's log", async () => {
  const w = world();
  w.fake.world.history_ = () => { throw new Error("no row for someone@example.com"); };
  await w.as(w.keys.Mika, "history");
  assert.equal(w.fake.consoleLines[0].includes("someone@example.com"), false, w.fake.consoleLines[0]);
});

// ---------- fix round 2 ----------

test("round 2: issueLinks with an empty or unreadable People tab refuses and changes nothing", () => {
  const w = world();
  const before = w.fake.props.PERSON_KEYS;
  w.fake.tables.People.length = 0;
  w.fake.world.issueLinks();
  assert.deepEqual(w.fake.logged, ["Not done: the People tab lists nobody. Nothing was changed."]);
  assert.equal(w.fake.props.PERSON_KEYS, before);
  w.fake.logged.length = 0;
  w.fake.world.peopleNames_ = () => { throw new Error("Missing tab: People"); };
  w.fake.world.issueLinks();
  assert.deepEqual(w.fake.logged, ["Not done: the People tab can’t be read. Nothing was changed."]);
  assert.equal(w.fake.props.PERSON_KEYS, before);
});

test("round 2: the advice for a broken PERSON_KEYS says to mend it, and that deleting it cancels every link", () => {
  const w = world();
  w.fake.props.PERSON_KEYS = "{bad";
  w.fake.world.linksStatus();
  assert.match(w.fake.logged[0], /mend the text/);
  assert.match(w.fake.logged[0], /Deleting or emptying it cancels every personal link/);
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8");
  assert.match(readme, /mend the text/);
  assert.match(readme, /cancels every personal link/);
});

test("round 2: linksStatus lists an entry that is there but unusable as unreadable, not as no link", () => {
  const w = world();
  const keys = JSON.parse(w.fake.props.PERSON_KEYS);
  keys.Aron.hash = keys.Aron.hash.slice(1); // one character short
  w.fake.props.PERSON_KEYS = JSON.stringify(keys);
  w.fake.world.linksStatus();
  assert.ok(w.fake.logged.includes("2. Aron: unreadable entry for Aron (run newLinkForPerson2 to give a new link)"), w.fake.logged.join("\n"));
  assert.ok(w.fake.logged.some((l) => /^1\. Mika: has a link/.test(l)));
});

// ---------- wave C1 (issue 7, backend part) ----------

test("C1 R1-6: retireSharedLink refuses while someone has a link but has not opened MAT on it; goes ahead once they have", async () => {
  const w = world();
  await w.as(w.keys.Mika, "load");
  w.fake.world.retireSharedLink();
  assert.deepEqual(w.fake.logged, ["Not retired: Aron and Tess haven’t opened MAT on their own link yet. Retire it once they have: until then the shared link is how they get in."]);
  assert.equal(w.fake.props.TRIP_KEY, SHARED);
  assert.equal(w.fake.props.SHARED_RETIRED, undefined, "nothing changed");
  await w.as(w.keys.Aron, "rev"); // the 20-second check is not an open
  await w.as(w.keys.Aron, "load");
  w.fake.logged.length = 0;
  w.fake.world.retireSharedLink();
  assert.deepEqual(w.fake.logged, ["Not retired: Tess hasn’t opened MAT on their own link yet. Retire it once they have: until then the shared link is how they get in."]);
  await w.as(w.keys.Tess, "load");
  w.fake.logged.length = 0;
  w.fake.world.retireSharedLink();
  assert.deepEqual(w.fake.logged, ["The shared link is retired: it stops working now. Personal links, the check key and the Claude link still work."]);
  assert.equal("TRIP_KEY" in w.fake.props, false);
});

test("C1 R1-6: once the shared link is gone, retireSharedLink still just says so", () => {
  const w = world();
  delete w.fake.props.TRIP_KEY;
  w.fake.world.retireSharedLink();
  assert.deepEqual(w.fake.logged, ["The shared link was already retired."]);
  assert.equal(w.fake.props.SHARED_RETIRED, "yes");
});

test("C1 R1-12: the check key's load carries no person's picture and no Sheet address", async () => {
  const JPEG = require("./fixtures/picture.json").jpeg;
  const w = world();
  assert.equal((await w.as(w.keys.Mika, "setPerson", { name: "Mika", patch: { photo: JPEG } })).ok, true);
  const check = (await w.as(w.fake.CHECK_KEY, "load")).data;
  assert.deepEqual(check.people.map((p) => p.photo), ["", "", ""]);
  assert.equal(check.sheetUrl, "");
  assert.equal(JSON.stringify(check).includes(JPEG), false);
  assert.ok(check.days.length > 0 && Array.isArray(check.stops), "what ship's live check waits for is still there");
  const mine = (await w.as(w.keys.Aron, "load")).data;
  assert.equal(mine.people[0].photo, JPEG, "a person's own load is unchanged");
  assert.equal(mine.sheetUrl, "", "issue 101: a friend's load carries no Sheet address");
  assert.notEqual((await w.as(w.keys.Mika, "load")).data.sheetUrl, "", "the owner's does");
  assert.equal((await w.as(SHARED, "load")).data.sheetUrl, "", "issue 101: nor does the retired shared key's");
});

test("issue 101: only the owner's own load carries the Sheet's address; nothing else differs", async () => {
  const w = world();
  const mika = (await w.as(w.keys.Mika, "load")).data;
  const aron = (await w.as(w.keys.Aron, "load")).data;
  const tess = (await w.as(w.keys.Tess, "load")).data;
  assert.equal(mika.sheetUrl, "https://example.test/sheet");
  assert.equal(aron.sheetUrl, "");
  assert.equal(tess.sheetUrl, "");
  assert.equal(JSON.stringify(aron).includes("example.test/sheet"), false);
  assert.equal(aron.plannerLinked, mika.plannerLinked, "plannerLinked still goes to everyone");
  // The owner's answer has its own extras (the roll call, the ticket list, the Links flag of #92); the rest is the same.
  const rest = (d) => { const c = { ...d }; for (const k of ["me", "sheetUrl", "roll", "ticketList", "readyKept", "links"]) delete c[k]; return c; };
  assert.deepEqual(rest(aron), rest(mika));
  const viaClaude = w.fake.mcp(rpc("get_trip", {}), { ...T, as: "Aron" });
  assert.equal(JSON.stringify(viaClaude).includes("example.test/sheet"), false, "nor does the connector on a friend's behalf");
});

test("C1 F-5: one unusable entry in PERSON_KEYS: a key that matches nothing answers the plain server sentence, not bad_key, until it is mended", async () => {
  const w = world();
  const keys = JSON.parse(w.fake.props.PERSON_KEYS);
  keys.Aron.hash = keys.Aron.hash.slice(1); // one character short
  w.fake.props.PERSON_KEYS = JSON.stringify(keys);
  for (const k of [w.keys.Aron, "wrong"]) {
    const r = await w.as(k, "rev");
    assert.deepEqual([r.ok, r.error, r.message], [false, "server", "Something went wrong on our side. Try again."], k === "wrong" ? "wrong" : "Aron");
  }
  assert.equal((await w.as(w.keys.Mika, "load")).data.me, "Mika", "the others still get in");
  assert.equal((await w.as(SHARED, "rev")).ok, true);
  assert.equal((await w.as(w.fake.CHECK_KEY, "rev")).ok, true);
  assert.equal(holdsSecret(w, w.fake.consoleLines.join("\n")), false, "the owner's log names no key");
  w.fake.world.newLinkForPerson2();
  const fresh = /#k=([0-9a-f]{64})$/.exec(w.fake.logged.at(-2) || w.fake.logged.join("\n"));
  assert.ok(fresh, w.fake.logged.join("\n"));
  assert.equal((await w.as(fresh[1], "load")).data.me, "Aron");
  assert.equal((await w.as("wrong", "rev")).error, "bad_key", "mended: a wrong key is bad_key again");
  assert.equal((await w.as(w.keys.Aron, "rev")).error, "bad_key", "the old link is refused");
});

test("C1 F-5: personKeysDamaged is true only for a readable PERSON_KEYS holding an entry personKeysFrom leaves out", () => {
  const h = sha256("k");
  assert.equal(P.personKeysDamaged(JSON.stringify({ Mika: { hash: h, at: "x" } })), false);
  assert.equal(P.personKeysDamaged(JSON.stringify({ Mika: { hash: h }, Aron: { hash: "short" } })), true);
  assert.equal(P.personKeysDamaged(JSON.stringify({ Mika: { hash: h }, Aron: "x" })), true);
  for (const raw of [null, undefined, "", "{}", "{bad", "[]", "null"]) assert.equal(P.personKeysDamaged(raw), false, String(raw));
});

test("C1 fix round 1: an unusable entry under a name no longer on the trip is listed by linksStatus and removed by issueLinks; then a replaced link is bad_key again", async () => {
  const w = world();
  const old = w.keys.Tess;
  w.fake.world.newLinkForPerson3(); // Tess's link replaced: the old one must be refused (bad_key wipes that phone)
  const keys = JSON.parse(w.fake.props.PERSON_KEYS);
  keys["Aron K"] = { hash: "abc" }; // a leftover entry, unusable, for a name not on the trip
  w.fake.props.PERSON_KEYS = JSON.stringify(keys);
  assert.equal((await w.as(old, "rev")).error, "server", "while it is there the old key is not told it is refused");
  w.fake.logged.length = 0;
  w.fake.world.linksStatus();
  assert.ok(w.fake.logged.includes("Not on the trip any more, unreadable entry: Aron K. Run issueLinks to remove it."), w.fake.logged.join("\n"));
  w.fake.logged.length = 0;
  w.fake.world.issueLinks();
  assert.ok(w.fake.logged.includes("Removed the link of someone no longer on the trip: Aron K."), w.fake.logged.join("\n"));
  assert.equal(Object.prototype.hasOwnProperty.call(JSON.parse(w.fake.props.PERSON_KEYS), "Aron K"), false);
  assert.equal((await w.as(old, "rev")).error, "bad_key", "the replaced link is refused again");
  for (const n of ["Mika", "Aron"]) assert.equal((await w.as(w.keys[n], "rev")).ok, true, n + " keeps their link");
  w.fake.logged.length = 0;
  w.fake.world.linksStatus();
  assert.equal(w.fake.logged.some((l) => /Aron K/.test(l)), false, w.fake.logged.join("\n"));
});

test("C1 fix round 1: with an empty People tab, linksStatus names an unreadable leftover and suggests nothing", () => {
  const w = world();
  const keys = JSON.parse(w.fake.props.PERSON_KEYS);
  keys["Old name"] = "x";
  w.fake.props.PERSON_KEYS = JSON.stringify(keys);
  w.fake.tables.People.length = 0;
  w.fake.logged.length = 0;
  w.fake.world.linksStatus();
  const said = w.fake.logged.join("\n");
  assert.match(said, /Unreadable entry: Old name\. The People tab lists nobody\./);
  assert.equal(/issueLinks/.test(said), false, said);
});

// ---------- a valid key is never refused by a read that came back short (2026-12-10) ----------
// A bad_key takes the trip off a friend's phone. Two reads could say bad_key
// to a valid key: PERSON_KEYS reading back empty after links were issued, and
// People reading back with no names. Both now answer the plain server sentence.

const SERVER = [false, "server", "Something went wrong on our side. Try again."];

test("personKeysLost: nobody listed once links were issued (shared key retired or gone), never while someone is listed or the shared key is there", () => {
  const h = sha256("k");
  const some = JSON.stringify({ Mika: { hash: h, at: "x" } });
  for (const raw of [null, undefined, "", "{}"]) {
    assert.equal(P.personKeysLost(raw, null, "yes"), true, String(raw) + " retired");
    assert.equal(P.personKeysLost(raw, "", null), true, String(raw) + " no shared key");
    assert.equal(P.personKeysLost(raw, "shared-key", "yes"), true, String(raw) + " retired wins");
    assert.equal(P.personKeysLost(raw, "shared-key", null), false, String(raw) + " a brand-new trip on its shared key");
  }
  assert.equal(P.personKeysLost(some, null, "yes"), false);
  assert.equal(P.personKeysLost(some, "", null), false);
});

test("PERSON_KEYS reading back empty after the shared link was retired: every friend's own key gets the server sentence, not bad_key", async () => {
  const w = world();
  for (const n of ["Mika", "Aron", "Tess"]) assert.equal((await w.as(w.keys[n], "load")).ok, true);
  w.fake.world.retireSharedLink();
  assert.equal(w.fake.props.SHARED_RETIRED, "yes");
  const kept = w.fake.props.PERSON_KEYS;
  for (const empty of [undefined, "", "{}"]) {
    if (empty === undefined) delete w.fake.props.PERSON_KEYS;
    else w.fake.props.PERSON_KEYS = empty;
    for (const n of ["Mika", "Aron", "Tess"]) {
      for (const action of ["rev", "load"]) {
        const r = await w.as(w.keys[n], action);
        assert.deepEqual([r.ok, r.error, r.message], SERVER, n + " " + action + " with PERSON_KEYS " + JSON.stringify(empty));
      }
    }
    assert.equal((await w.as("wrong", "rev")).error, "server", "nor is a wrong key told it is refused while nobody is listed");
    assert.equal((await w.as(w.fake.CHECK_KEY, "rev")).ok, true, "the check key is unchanged");
  }
  w.fake.props.PERSON_KEYS = kept;
  assert.equal((await w.as(w.keys.Aron, "load")).data.me, "Aron", "read again, the link works");
  assert.equal((await w.as("wrong", "rev")).error, "bad_key", "a genuinely unknown key is bad_key again");
});

test("PERSON_KEYS reading back empty with no TRIP_KEY (SHARED_RETIRED unread too): the server sentence; a brand-new trip on its shared key still says bad_key to a wrong key", async () => {
  const w = world();
  delete w.fake.props.TRIP_KEY;
  delete w.fake.cache.TRIP_KEY;
  delete w.fake.props.PERSON_KEYS;
  assert.deepEqual([(await w.as(w.keys.Aron, "rev")).error, (await w.as("wrong", "load")).error], ["server", "server"]);
  const fresh = createFakeBackend({ ...SEED, ...PLAN });
  assert.equal((await fresh({ key: "wrong", action: "rev", args: {} })).error, "bad_key", "no personal links yet, shared key there: a wrong key is refused as before");
});

test("a look-only link still opens while PERSON_KEYS reads back empty (issue 103 path unchanged)", async () => {
  const w = world();
  for (const n of ["Mika", "Aron", "Tess"]) await w.as(w.keys[n], "load");
  const nana = w.fake.viewerKey("Nana");
  w.fake.world.retireSharedLink();
  delete w.fake.props.PERSON_KEYS;
  const r = await w.as(nana, "load");
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.viewer, true);
});

test("People reading back with no names (short read or none): a friend's own key gets the server sentence, not bad_key; a person taken off a People tab that lists others is still bad_key", async () => {
  const w = world();
  const people = w.fake.tables.People.slice();
  w.fake.tables.People.length = 0;
  for (const action of ["rev", "load", "links"]) {
    const r = await w.as(w.keys.Aron, action);
    assert.deepEqual([r.ok, r.error, r.message], SERVER, action);
  }
  for (const row of people) w.fake.tables.People.push({ ...row, name: "" });
  assert.deepEqual([(await w.as(w.keys.Tess, "rev")).error, (await w.as(w.keys.Tess, "load")).error], ["server", "server"], "rows with blank names list nobody too");
  w.fake.tables.People.length = 0;
  for (const row of people) w.fake.tables.People.push(row);
  assert.equal((await w.as(w.keys.Aron, "load")).data.me, "Aron", "read again, the link works");
  w.fake.tables.People.find((r) => r.name === "Tess").name = "Tessa";
  assert.equal((await w.as(w.keys.Tess, "rev")).error, "bad_key", "taken off a tab that lists others: refused");
  assert.equal((await w.as(w.keys.Tess, "load")).error, "bad_key");
  assert.equal((await w.as(w.fake.CHECK_KEY, "rev")).ok, true, "the check key is unchanged");
});
