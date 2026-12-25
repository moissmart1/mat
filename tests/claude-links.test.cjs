// A Claude link for each person (issue 18): every person with a personal
// trip link has their own connector token, worked out from CLAUDE_SEED and
// the stored hash of their key, never stored. Writes through it are theirs,
// and it stops with their trip link. The old one-token link (CLAUDE_TOKEN)
// keeps acting as the owner until retireOldClaudeLink. Pure helpers from
// backend/Pure.js; the rest through the fake backend, which runs the real
// Pure.js, Keys.js, Setup.js, Actions.js and Mcp.js. Every token, key and
// seed here is made up in the test.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createFakeBackend, sha256 } = require("./fake-backend.cjs");
const P = require("../backend/Pure.js");

const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "seed.json"), "utf8"));
const PLAN = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "plan.json"), "utf8"));
const SHARED = "test-key";
const OLD = "claude-token"; // the fake's CLAUDE_TOKEN (the old one-token link)
const SEEDPROP = "claude-seed"; // the fake's CLAUDE_SEED
const NAMES = ["Mika", "Aron", "Tess"];
const HEX64 = /^[0-9a-f]{64}$/;
const UNAUTHORIZED = { code: -32001, message: "Unauthorized" };
const INTERNAL = { code: -32603, message: "Internal error" };
const SERVER = "Something went wrong on our side. Try again.";
const TURNS_LINE = "CLAUDE_TURNS can’t be trusted: it can’t be read, or it doesn’t match CLAUDE_TURNS_FLOOR (newClaudeLinkForPerson writes both, the same). No one’s own Claude link works until it is mended, so no replaced Claude link can come back. In Project Settings → Script Properties, make the two list the same names, each with a whole number from 1, CLAUDE_TURNS never lower; where they differ, keep the higher number for each person (if one of them still reads right and is never lower, copy it over the other). Never delete or empty either one on its own. If neither can be mended: run newLinkForPersonN for each person whose Claude link was ever replaced (their new trip link ends every earlier Claude link of theirs), and only then set both to {}.";

const rpc = (method, params, id = 1) => ({ jsonrpc: "2.0", id, method, params });
const tool = (name, args = {}) => rpc("tools/call", { name, arguments: args });
const body = (r) => JSON.parse(r.result.content[0].text);
// migrate also answers the Photo Desk set-up (backend/Photos.js): left out here.
const noDesk = (d) => { const { photoDesk, wrapped, ...rest } = d || {}; return rest; };

// A backend with a personal key for each name given; keys[name] is the key.
function world(names = NAMES, seed = { ...SEED, ...PLAN }, opts) {
  const fake = createFakeBackend(seed, opts);
  const keys = {};
  for (const n of names) keys[n] = fake.personKey(n);
  const as = (key, action, args = {}, extra = {}) => fake({ key, action, args, ...extra });
  // Each person's own connector token, as their Copy would give it.
  const tokens = () => Object.fromEntries(names.map((n) => [n, fake.claudeLinkOf(n)]));
  const mcp = (t, msg, extra = {}) => fake.mcp(msg, { t, ...extra });
  return { fake, keys, as, tokens, mcp };
}

const writeOk = (w, t, name, args, extra) => {
  const r = w.mcp(t, tool(name, args), extra);
  assert.ok(r.result, JSON.stringify(r));
  assert.notEqual(r.result.isError, true, r.result.content[0].text);
  return body(r);
};
const refusedText = (w, t, name, args, extra) => {
  const r = w.mcp(t, tool(name, args), extra);
  assert.equal(r.result && r.result.isError, true, JSON.stringify(r));
  return r.result.content[0].text;
};

// ---------- pure helpers (backend/Pure.js) ----------

const A = "a".repeat(64);
const B = "b".repeat(64);
const C = "c".repeat(64);
const L = "0123456789abcdef0123456789abcdef"; // an old-style 32-hex token

test("claudeHolder: a person's own token names them; the old token names the owner as legacy; anything else is nobody", () => {
  const own = [{ name: "Mika", token: A }, { name: "Aron", token: B }];
  const plain = (x) => (x === null ? null : JSON.parse(JSON.stringify(x)));
  assert.deepEqual(plain(P.claudeHolder(A, own, L, "Mika")), { kind: "claude", name: "Mika" });
  assert.deepEqual(plain(P.claudeHolder(B, own, L, "Mika")), { kind: "claude", name: "Aron" });
  assert.deepEqual(plain(P.claudeHolder(L, own, L, "Mika")), { kind: "claude", name: "Mika", legacy: true });
  for (const given of ["", 1, undefined, null, [A], { t: A }, C, "b".repeat(63) + "c", B.slice(0, 63), B + "b", B.toUpperCase(), " " + B, L.slice(0, 31), L.toUpperCase()]) {
    assert.equal(P.claudeHolder(given, own, L, "Mika"), null, JSON.stringify(given));
  }
  // An entry whose token is not a non-empty string is skipped: it never matches.
  const broken = [{ name: "Mika", token: "" }, { name: "Aron", token: null }, { name: "Tess", token: 7 }, null, { name: "Ana", token: C }];
  assert.equal(P.claudeHolder("", broken, null, "Mika"), null);
  assert.equal(P.claudeHolder("null", broken, null, "Mika"), null);
  assert.equal(P.claudeHolder("7", broken, null, "Mika"), null);
  assert.deepEqual(plain(P.claudeHolder(C, broken, null, "Mika")), { kind: "claude", name: "Ana" });
  assert.equal(P.claudeHolder(A, undefined, null, "Mika"), null, "no own list");
  assert.equal(P.claudeHolder(A, [], null, "Mika"), null);
});

test("claudeHolder: a person's own token wins when it equals the old one; with legacy null or no owner the old token opens nothing", () => {
  const plain = (x) => (x === null ? null : JSON.parse(JSON.stringify(x)));
  assert.deepEqual(plain(P.claudeHolder(A, [{ name: "Aron", token: A }], A, "Mika")), { kind: "claude", name: "Aron" });
  assert.equal(P.claudeHolder(L, [{ name: "Aron", token: B }], null, "Mika"), null);
  assert.equal(P.claudeHolder(L, [{ name: "Aron", token: B }], "", "Mika"), null);
  for (const owner of [null, undefined, "", 3]) assert.equal(P.claudeHolder(L, [], L, owner), null, String(owner));
  // Two entries with the same token (never made, but): the first listed.
  assert.deepEqual(plain(P.claudeHolder(A, [{ name: "Mika", token: A }, { name: "Aron", token: A }], null, "Mika")), { kind: "claude", name: "Mika" });
});

test("claudeHolder compares every token, whatever matches first (no early exit)", () => {
  const seen = [];
  const own = [A, B, C].map((token, i) => ({ name: "P" + i, get token() { seen.push(i); return token; } }));
  P.claudeHolder(A, own, L, "Mika");
  assert.deepEqual(seen.filter((x, i, all) => all.indexOf(x) === i), [0, 1, 2], "every entry is read even after the first matched");
});

// Fix round 1 (review I2): CLAUDE_TURNS is trusted only when it is exactly
// what newClaudeLinkForPerson writes and agrees with CLAUDE_TURNS_FLOOR (the
// copy written beside it): the same names, each a whole number from 1, never
// lower than the floor. Anything else is null (nobody's own link works), so a
// replaced Claude link can never come back by a lost or mistyped value.
test("claudeTurnsRead trusts CLAUDE_TURNS only when it is whole numbers from 1 and agrees with CLAUDE_TURNS_FLOOR; anything else is null", () => {
  const plain = (x) => (x === null ? null : JSON.parse(JSON.stringify(x)));
  const T1 = '{"Aron":2,"Mika":1}';
  assert.deepEqual(plain(P.claudeTurnsRead(T1, T1)), { Aron: 2, Mika: 1 });
  assert.deepEqual(plain(P.claudeTurnsRead('{"Aron":5,"Mika":1}', T1)), { Aron: 5, Mika: 1 }, "raised by hand above the floor: a new link, never an old one");
  assert.deepEqual(plain(P.claudeTurnsRead('{"Aron":12000000}', '{"Aron":12000000}')), { Aron: 12000000 }, "no upper cap");
  for (const none of [null, undefined, ""]) {
    assert.deepEqual(plain(P.claudeTurnsRead(none, none)), {}, "no replacement yet: " + String(none));
    assert.deepEqual(plain(P.claudeTurnsRead("{}", none)), {});
  }
  // Every value the review probed, in CLAUDE_TURNS, with the floor { Aron: 1 }.
  const FLOOR = '{"Aron":1}';
  for (const bad of ['{"Aron":"1"}', '{"Aron":1.5}', '{"Aron":0}', '{"Aron":-1}', '{"Aron":null}', '{"Aron":true}', '{"Aron":{"n":1}}', '{"Aron":1e400}', '{"aron":1}', '{"Aron ":1}', "{}", "", null, undefined, "{bad", "[]", "null", '"x"', "3", '{"Aron":1,"Mika":1}', '{"Aron":1,"":1}', '{"__proto__":1,"Aron":1}', '{"Aron":9007199254740993}']) {
    assert.equal(P.claudeTurnsRead(bad, FLOOR), null, String(bad));
  }
  // And in the floor, with CLAUDE_TURNS { Aron: 1 }.
  for (const bad of ['{"Aron":"1"}', '{"Aron":0}', '{"aron":1}', "{}", "", null, "{bad", '{"Aron":2}', '{"Aron":1,"Mika":1}']) {
    assert.equal(P.claudeTurnsRead(FLOOR, bad), null, "floor " + String(bad));
  }
  assert.equal(P.claudeTurnsRead(3, 3), null, "not text");
  const kept = P.claudeTurnsRead('{"constructor":3}', '{"constructor":3}');
  assert.deepEqual(Object.keys(kept), ["constructor"]);
  assert.equal(kept.constructor, 3);
});

// ---------- claudeLink: each person's own token ----------

test("claudeLink gives each person their own token on their own key: 64 hex, different for each, the same on a second ask, never the old token, the seed or their key", async () => {
  const w = world();
  const logRows = w.fake.tables.Log.length;
  const got = {};
  for (const n of NAMES) {
    const r = await w.as(w.keys[n], "claudeLink");
    assert.deepEqual([r.ok, Object.keys(r.data)], [true, ["token"]], n);
    assert.match(r.data.token, HEX64, n);
    got[n] = r.data.token;
    assert.equal((await w.as(w.keys[n], "claudeLink")).data.token, r.data.token, n + ": the same on a second ask");
    assert.notEqual(r.data.token, OLD);
    assert.notEqual(r.data.token, SEEDPROP);
    for (const k of Object.values(w.keys)) {
      assert.notEqual(r.data.token, k);
      assert.notEqual(r.data.token, sha256(k));
    }
  }
  assert.equal(new Set(Object.values(got)).size, 3, "different for each");
  assert.deepEqual(got, w.tokens());
  assert.equal(w.fake.tables.Log.length, logRows, "not a write");
  assert.equal(JSON.stringify(w.fake.props).includes(got.Aron), false, "no token is stored");
  assert.equal(JSON.stringify(w.fake.tables).includes(got.Aron), false);
});

test("claudeLink is refused on the shared key (the new sentence), the check key and a wrong key, and none of those replies holds a token", async () => {
  const w = world();
  const tokens = Object.values(w.tokens()).concat(OLD, SEEDPROP);
  const shared = await w.as(SHARED, "claudeLink", {}, { actor: "Mika" });
  assert.deepEqual([shared.ok, shared.error, shared.message, shared.data], [false, "bad_input", "Open your own link to copy your Claude link.", undefined]);
  const check = await w.as(w.fake.CHECK_KEY, "claudeLink");
  assert.deepEqual([check.ok, check.error, check.message, check.data], [false, "bad_input", "This key can only read the trip.", undefined]);
  const wrong = await w.as("wrong", "claudeLink");
  assert.equal(wrong.error, "bad_key");
  const text = JSON.stringify([shared, check, wrong]);
  for (const t of tokens) assert.equal(text.includes(t), false);
});

test("claudeLink with no CLAUDE_SEED answers the not-set-up sentence; migrate makes the seed (64 hex), keeps one that is there, and never answers with it", async () => {
  const w = world();
  const keep = await w.as(SHARED, "migrate");
  assert.deepEqual(noDesk(keep.data), { added: [], stamp: "" });
  assert.equal(w.fake.props.CLAUDE_SEED, SEEDPROP, "one that is there is kept");
  delete w.fake.props.CLAUDE_SEED;
  const none = await w.as(w.keys.Aron, "claudeLink");
  assert.deepEqual([none.ok, none.error, none.message], [false, "not_found", "The Claude link isn’t set up yet. Ask Mika to run migrate."]);
  assert.equal("CLAUDE_SEED" in w.fake.props, false, "asking does not make one");
  assert.equal(w.mcp(OLD, rpc("tools/list")).result.tools.length, 12, "the old link works without a seed");
  const made = await w.as(w.fake.CHECK_KEY, "migrate");
  assert.deepEqual(noDesk(made.data), { added: [], stamp: "" });
  assert.match(w.fake.props.CLAUDE_SEED, HEX64);
  assert.equal(JSON.stringify(made).includes(w.fake.props.CLAUDE_SEED), false);
  const seed = w.fake.props.CLAUDE_SEED;
  await w.as(SHARED, "migrate");
  assert.equal(w.fake.props.CLAUDE_SEED, seed, "a second migrate keeps it");
  const r = await w.as(w.keys.Aron, "claudeLink");
  assert.match(r.data.token, HEX64);
  assert.equal(w.mcp(r.data.token, rpc("tools/list")).result.tools.length, 12);
});

// ---------- the connector on a person's own link ----------

test("a write through a person's own link is recorded as them, via claude, whatever as says or even when as names no one", () => {
  const w = world();
  const { Aron } = w.tokens();
  for (const extra of [{ as: "Mika" }, { as: "nobody" }, {}, { as: "Tess" }, { as: " " }]) {
    writeOk(w, Aron, "add_stop", { date: "2037-12-12", title: "Tea " + JSON.stringify(extra) }, extra);
    const log = w.fake.tables.Log.at(-1);
    assert.deepEqual([log.who, log.via], ["Aron", "claude"], JSON.stringify(extra));
  }
  const e = writeOk(w, Aron, "add_expense", { title: "Ramen", amount: 1200, currency: "JPY", paid_by: "Mika" }, { as: "Mika" });
  assert.deepEqual([e.expense.paidBy, e.expense.addedBy, w.fake.tables.Log.at(-1).who], ["Mika", "Aron", "Aron"], "Aron rang up what Mika paid");
  const seen = w.fake.requests.filter((r) => r.via === "claude");
  assert.ok(seen.length >= 6 && seen.every((r) => r.key === undefined && r.holder === "claude" && r.actor === "Aron"));
  const h = writeOk(w, w.tokens().Tess, "get_history", {});
  assert.match(h.entries[0].sentence, /^Aron rang up Ramen .* \(through Claude\)$/);
  // Undo through the same link is Aron's too.
  writeOk(w, Aron, "undo", { log_id: e.log_id }, { as: "Mika" });
  assert.deepEqual([w.fake.tables.Log.at(-1).who, w.fake.tables.Log.at(-1).via], ["Aron", "claude"]);
});

test("reads through a person's own link work, get_trip says you, and no reply holds any token, the seed, a key or an e-Transfer address", async () => {
  const w = world();
  await w.as(w.keys.Mika, "setPerson", { name: "Mika", patch: { etransfer: "mo@example.com" } });
  await w.as(w.keys.Aron, "setPerson", { name: "Aron", patch: { etransfer: "+1 416 555 0100" } });
  const tokens = w.tokens();
  const replies = [];
  const r = (x) => { replies.push(JSON.stringify(x)); return x; };
  for (const n of NAMES) {
    const trip = r(w.mcp(tokens[n], tool("get_trip")));
    const t = body(trip);
    assert.equal(Object.keys(t)[0], "you");
    assert.equal(t.you, n);
    assert.equal(t.days.length > 0, true);
  }
  assert.equal(body(w.mcp(tokens.Aron, tool("get_trip"), { as: "Mika" })).you, "Aron", "as changes nothing");
  r(w.mcp(tokens.Aron, tool("get_history", { limit: 200 })));
  r(w.mcp(tokens.Aron, tool("explain_debt", { from: "Aron", to: "Mika" })));
  r(w.mcp(tokens.Aron, rpc("tools/list")));
  r(w.mcp(tokens.Aron, rpc("ping")));
  r(w.mcp(tokens.Aron, rpc("initialize", {})));
  const all = replies.join("");
  for (const s of [...Object.values(tokens), OLD, SEEDPROP, SHARED, w.fake.CHECK_KEY, ...Object.values(w.keys), "mo@example.com", "555 0100"]) {
    assert.equal(all.includes(s), false, "a reply holds " + s.slice(0, 6));
  }
  const desc = w.mcp(tokens.Aron, rpc("tools/list")).result.tools[0].description;
  assert.match(desc, /you is the person this link belongs to: changes made through it are recorded as them\.$/);
});

// Review I1 (claude-links-2): the owner's phone (issue 92, Settings → Links) is how links are
// usually cancelled or replaced: setLink_ and cancelLink_ in Actions.js.
const phoneMark = (w, name) => {
  const e = JSON.parse(w.fake.props.PERSON_KEYS)[name];
  return e ? String(e.hash).slice(0, 12) : "";
};

test("a trip link cancelled from the owner's phone stops that person's Claude link on the next request, and nobody else's (review I1)", async () => {
  const w = world();
  const before = w.tokens();
  const logBefore = w.fake.tables.Log.length;
  const r = await w.as(w.keys.Mika, "cancelLink", { name: "Aron", was: phoneMark(w, "Aron") });
  assert.deepEqual([r.ok, r.data && r.data.had], [true, true], JSON.stringify(r));
  // The very next request with Aron's copied link: refused on every method.
  assert.deepEqual(w.mcp(before.Aron, rpc("tools/list")).error, UNAUTHORIZED);
  assert.deepEqual(w.mcp(before.Aron, rpc("ping")).error, UNAUTHORIZED);
  assert.deepEqual(w.mcp(before.Aron, tool("add_stop", { date: "2037-12-12", title: "x" })).error, UNAUTHORIZED);
  assert.equal(w.fake.claudeLinkOf("Aron"), null);
  // The others' links still work, and still write as themselves.
  for (const n of ["Mika", "Tess"]) assert.equal(w.mcp(before[n], rpc("tools/list")).result.tools.length, 12, n);
  writeOk(w, before.Tess, "add_stop", { date: "2037-12-12", title: "Still here" });
  assert.equal(w.fake.tables.Log.at(-1).who, "Tess");
  // Only the cancel's own line and Tess's stop were written: nothing for the refused calls.
  assert.deepEqual(JSON.parse(JSON.stringify(w.fake.tables.Log.slice(logBefore).map((x) => [x.kind, x.who]))), [["link", "Mika"], ["stop", "Tess"]]);
});

test("a trip link replaced from the owner's phone stops the old Claude link; the new link's copied Claude link works (review I1)", async () => {
  const w = world();
  const before = w.tokens();
  const logBefore = w.fake.tables.Log.length;
  const fresh = require("node:crypto").randomBytes(32).toString("hex");
  const r = await w.as(w.keys.Mika, "setLink", { name: "Tess", hash: sha256(fresh), was: phoneMark(w, "Tess") });
  assert.equal(r.ok, true, JSON.stringify(r));
  // Tess's old Claude link: refused on the next request.
  assert.deepEqual(w.mcp(before.Tess, rpc("tools/list")).error, UNAUTHORIZED);
  assert.deepEqual(w.mcp(before.Tess, rpc("ping")).error, UNAUTHORIZED);
  assert.deepEqual(w.mcp(before.Tess, tool("add_stop", { date: "2037-12-12", title: "x" })).error, UNAUTHORIZED);
  // Her old trip link is refused too; on the new one, Copy gives a new token that works as Tess.
  assert.equal((await w.as(w.keys.Tess, "claudeLink")).error, "bad_key");
  const copied = await w.as(fresh, "claudeLink");
  assert.equal(copied.ok, true, JSON.stringify(copied));
  assert.match(copied.data.token, HEX64);
  assert.notEqual(copied.data.token, before.Tess);
  assert.equal(copied.data.token, w.fake.claudeLinkOf("Tess"));
  writeOk(w, copied.data.token, "add_stop", { date: "2037-12-12", title: "New link" }, { as: "Mika" });
  assert.equal(w.fake.tables.Log.at(-1).who, "Tess");
  // The others are untouched.
  for (const n of ["Mika", "Aron"]) assert.equal(w.fake.claudeLinkOf(n), before[n], n);
  assert.deepEqual(JSON.parse(JSON.stringify(w.fake.tables.Log.slice(logBefore).map((x) => [x.kind, x.who]))), [["link", "Mika"], ["stop", "Tess"]]);
  // No token or the seed was ever logged.
  const logged = JSON.stringify([w.fake.logged, w.fake.consoleLines || []]);
  for (const t of [before.Tess, copied.data.token, SEEDPROP]) assert.equal(logged.includes(t), false);
});

test("cancelling a person's trip link stops their Claude link on the next request, and nobody else's", () => {
  const w = world();
  const tokens = w.tokens();
  assert.equal(w.mcp(tokens.Aron, rpc("tools/list")).result.tools.length, 12);
  const before = JSON.stringify(w.fake.tables);
  w.fake.world.cancelLinkForPerson2();
  for (const msg of [rpc("tools/list"), tool("get_trip"), tool("add_stop", { date: "2037-12-12", title: "x" }), rpc("ping")]) {
    assert.deepEqual(w.mcp(tokens.Aron, msg).error, UNAUTHORIZED, msg.method);
  }
  assert.equal(JSON.stringify(w.fake.tables), before, "nothing was written");
  assert.equal(w.fake.claudeLinkOf("Aron"), null);
  for (const n of ["Mika", "Tess"]) {
    assert.equal(w.mcp(tokens[n], rpc("tools/list")).result.tools.length, 12, n);
    assert.equal(w.fake.claudeLinkOf(n), tokens[n], n + "'s token is unchanged");
  }
  assert.equal(w.mcp(OLD, rpc("tools/list")).result.tools.length, 12, "the old token still works while Mika has their link");
});

test("a new trip link gives a new Claude link: the old one is refused, the new one works", async () => {
  const w = world();
  const old = w.tokens();
  w.fake.logged.length = 0;
  w.fake.world.newLinkForPerson2();
  const line = w.fake.logged.find((l) => /^Aron’s link: /.test(l));
  const key = line.slice(line.indexOf("#k=") + 3);
  assert.match(key, HEX64);
  assert.deepEqual(w.mcp(old.Aron, rpc("tools/list")).error, UNAUTHORIZED);
  assert.equal((await w.as(w.keys.Aron, "claudeLink")).error, "bad_key", "the old trip key is refused too");
  const fresh = (await w.as(key, "claudeLink")).data.token;
  assert.match(fresh, HEX64);
  assert.notEqual(fresh, old.Aron);
  writeOk(w, fresh, "add_stop", { date: "2037-12-12", title: "Again" });
  assert.equal(w.fake.tables.Log.at(-1).who, "Aron");
  assert.equal(w.mcp(old.Mika, rpc("ping")).result !== undefined, true, "Mika's is untouched");
});

test("renaming or removing the person in the People tab refuses their Claude link at once; putting the name back makes it work again", () => {
  const w = world();
  const tokens = w.tokens();
  const row = w.fake.tables.People.find((p) => p.name === "Aron");
  for (const other of ["Aron B", "aron", " Aron", ""]) {
    row.name = other;
    assert.deepEqual(w.mcp(tokens.Aron, rpc("tools/list")).error, UNAUTHORIZED, JSON.stringify(other));
    assert.equal(w.mcp(tokens.Mika, rpc("tools/list")).result.tools.length, 12);
  }
  row.name = "Aron";
  assert.equal(w.mcp(tokens.Aron, rpc("tools/list")).result.tools.length, 12, "the name back: it works again");
  const at = w.fake.tables.People.indexOf(row);
  w.fake.tables.People.splice(at, 1);
  assert.deepEqual(w.mcp(tokens.Aron, rpc("ping")).error, UNAUTHORIZED, "removed");
  assert.equal(w.mcp(tokens.Tess, rpc("ping")).result !== undefined, true);
  w.fake.tables.People.splice(at, 0, row);
  assert.deepEqual(w.mcp(tokens.Aron, rpc("ping")).result, {});
  writeOk(w, tokens.Aron, "add_stop", { date: "2037-12-12", title: "Back" });
  assert.equal(w.fake.tables.Log.at(-1).who, "Aron");
});

// ---------- the owner functions ----------

test("newClaudeLinkForPerson2 replaces only Aron's Claude link: the old one is refused, their trip link still opens the trip, the others are untouched, and the log line holds no token", async () => {
  const w = world();
  const old = w.tokens();
  w.fake.logged.length = 0;
  w.fake.world.newClaudeLinkForPerson2();
  assert.deepEqual(w.fake.logged, ["Aron’s Claude link no longer works. They copy a new one in the app: Settings → Claude link."]);
  assert.deepEqual(JSON.parse(w.fake.props.CLAUDE_TURNS), { Aron: 1 });
  assert.deepEqual(JSON.parse(w.fake.props.CLAUDE_TURNS_FLOOR), { Aron: 1 }, "the floor is written beside it");
  assert.deepEqual(w.mcp(old.Aron, rpc("tools/list")).error, UNAUTHORIZED);
  assert.equal((await w.as(w.keys.Aron, "load")).ok, true, "the trip link and phone are untouched");
  const fresh = (await w.as(w.keys.Aron, "claudeLink")).data.token;
  assert.notEqual(fresh, old.Aron);
  assert.equal(w.mcp(fresh, rpc("tools/list")).result.tools.length, 12);
  for (const n of ["Mika", "Tess"]) assert.equal(w.fake.claudeLinkOf(n), old[n], n);
  assert.equal(w.mcp(OLD, rpc("tools/list")).result.tools.length, 12, "the old link is untouched");
  w.fake.world.newClaudeLinkForPerson2();
  assert.deepEqual(JSON.parse(w.fake.props.CLAUDE_TURNS), { Aron: 2 });
  assert.deepEqual(JSON.parse(w.fake.props.CLAUDE_TURNS_FLOOR), { Aron: 2 });
  assert.deepEqual(w.mcp(fresh, rpc("ping")).error, UNAUTHORIZED);
  const third = w.fake.claudeLinkOf("Aron");
  assert.equal(new Set([old.Aron, fresh, third]).size, 3);
  const text = JSON.stringify([w.fake.logged, w.fake.consoleLines]);
  for (const t of [old.Aron, fresh, third, SEEDPROP]) assert.equal(text.includes(t), false);
});

test("newClaudeLinkForPersonN says so and changes nothing for a place with no person, a person with no link, and an unreadable CLAUDE_TURNS", () => {
  const w = world(["Mika", "Aron"]);
  const props = () => JSON.stringify(w.fake.props);
  const before = props();
  const say = (fn) => {
    w.fake.logged.length = 0;
    w.fake.world[fn]();
    return w.fake.logged.slice();
  };
  assert.deepEqual(say("newClaudeLinkForPerson5"), ["There is no person 5 on this trip."]);
  assert.deepEqual(say("newClaudeLinkForPerson3"), ["Tess has no personal link, so no Claude link either. Run issueLinks first."]);
  assert.equal(props(), before);
  w.fake.props.CLAUDE_TURNS = "{bad";
  const broken = props();
  assert.deepEqual(say("newClaudeLinkForPerson1"), [TURNS_LINE]);
  assert.equal(props(), broken, "it is not overwritten");
  delete w.fake.props.CLAUDE_TURNS;
  w.fake.props.PERSON_KEYS = "[]";
  assert.match(say("newClaudeLinkForPerson1")[0], /^PERSON_KEYS can’t be read/);
  assert.equal("CLAUDE_TURNS" in w.fake.props, false);
  // Busy: the lock can't be had.
  const busy = world(NAMES, { ...SEED, ...PLAN }, { lockFails: () => true });
  busy.fake.world.newClaudeLinkForPerson2();
  assert.deepEqual(busy.fake.logged, ["The app is busy saving. Run it again in a moment."]);
  assert.equal("CLAUDE_TURNS" in busy.fake.props, false);
  // All six exist.
  for (let n = 1; n <= 6; n++) assert.equal(typeof w.fake.world["newClaudeLinkForPerson" + n], "function");
});

test("an unreadable CLAUDE_TURNS or PERSON_KEYS: the connector answers Internal error to every token, claudeLink answers the plain server sentence, nothing is logged with a secret in it, and the app's own requests on a personal key still work when only CLAUDE_TURNS is broken", async () => {
  for (const [prop, raw] of [["CLAUDE_TURNS", "{bad"], ["CLAUDE_TURNS", "[]"], ["CLAUDE_TURNS", "null"], ["PERSON_KEYS", "{bad"], ["PERSON_KEYS", "[1]"]]) {
    const w = world();
    const tokens = w.tokens();
    w.fake.props[prop] = raw;
    for (const t of [...Object.values(tokens), OLD, "made-up"]) {
      for (const msg of [rpc("tools/list"), tool("get_trip"), rpc("ping")]) {
        assert.deepEqual(w.mcp(t, msg).error, INTERNAL, prop + " " + raw + " " + msg.method);
      }
    }
    const link = await w.as(w.keys.Aron, "claudeLink");
    assert.deepEqual([link.ok, link.error, link.message], [false, "server", SERVER], prop);
    if (prop === "CLAUDE_TURNS") {
      assert.equal((await w.as(w.keys.Aron, "load")).ok, true, "the app keeps working");
      assert.equal((await w.as(w.keys.Mika, "addStop", { stop: { id: "newstop00001", date: "2037-12-12", title: "Tea" } })).ok, true);
    } else {
      assert.equal((await w.as(w.keys.Aron, "load")).error, "server", "nobody in, nobody cleared");
    }
    const text = JSON.stringify([w.fake.logged, w.fake.consoleLines]);
    for (const s of [...Object.values(tokens), OLD, SEEDPROP, ...Object.values(w.keys)]) assert.equal(text.includes(s), false, prop);
    assert.equal(w.fake.props[prop], raw, "left as it was");
  }
});

test("a replaced Claude link never comes back when CLAUDE_TURNS or CLAUDE_TURNS_FLOOR is lost or mistyped (review I2)", async () => {
  const cases = [
    ["CLAUDE_TURNS", '{"Aron":"1"}'], ["CLAUDE_TURNS", '{"Aron":1.5}'], ["CLAUDE_TURNS", '{"Aron":0}'], ["CLAUDE_TURNS", '{"Aron":null}'],
    ["CLAUDE_TURNS", '{"aron":1}'], ["CLAUDE_TURNS", "{}"], ["CLAUDE_TURNS", ""], ["CLAUDE_TURNS", undefined], ["CLAUDE_TURNS", '{"Aron":1,"Mika":1}'],
    ["CLAUDE_TURNS_FLOOR", undefined], ["CLAUDE_TURNS_FLOOR", "{}"], ["CLAUDE_TURNS_FLOOR", '{"Aron":2}'], ["CLAUDE_TURNS_FLOOR", '{"aron":1}'],
  ];
  for (const [prop, raw] of cases) {
    const w = world();
    const first = w.tokens();
    w.fake.world.newClaudeLinkForPerson2();
    const current = w.fake.claudeLinkOf("Aron");
    if (raw === undefined) delete w.fake.props[prop];
    else w.fake.props[prop] = raw;
    const say = prop + " " + String(raw);
    for (const t of [first.Aron, current, first.Mika, first.Tess, OLD]) {
      const r = w.mcp(t, rpc("tools/list"));
      assert.equal(r.result, undefined, say + ": nobody in");
      assert.deepEqual(r.error, INTERNAL, say);
    }
    const link = await w.as(w.keys.Aron, "claudeLink");
    assert.deepEqual([link.ok, link.error], [false, "server"], say + ": not bad_key, so no phone clears itself");
    assert.equal((await w.as(w.keys.Aron, "load")).ok, true, say + ": the app keeps working");
    w.fake.logged.length = 0;
    w.fake.world.newClaudeLinkForPerson2();
    assert.deepEqual(w.fake.logged, [TURNS_LINE], say + ": the owner function refuses too, and says how to mend it");
    w.fake.logged.length = 0;
    w.fake.world.linksStatus();
    assert.equal(w.fake.logged.at(-1), TURNS_LINE, say + ": linksStatus says so");
  }
  // 1000001 is no longer dropped to 0: it is just a later turn, a new token.
  const w = world();
  const first = w.tokens();
  w.fake.world.newClaudeLinkForPerson2();
  const current = w.fake.claudeLinkOf("Aron");
  w.fake.props.CLAUDE_TURNS = '{"Aron":1000001}';
  for (const t of [first.Aron, current]) assert.deepEqual(w.mcp(t, rpc("ping")).error, UNAUTHORIZED);
  const later = w.fake.claudeLinkOf("Aron");
  assert.equal(new Set([first.Aron, current, later]).size, 3);
  assert.deepEqual(w.mcp(later, rpc("ping")).result, {});
});

test("mending CLAUDE_TURNS brings back only the current links; the reset route (new trip links first, then both {}) never brings back a replaced one", async () => {
  const w = world();
  const first = w.tokens();
  w.fake.world.newClaudeLinkForPerson2();
  const current = w.fake.claudeLinkOf("Aron");
  w.fake.props.CLAUDE_TURNS = '{"Aron":1'; // punctuation broken by hand
  assert.deepEqual(w.mcp(current, rpc("ping")).error, INTERNAL);
  w.fake.props.CLAUDE_TURNS = '{ "Aron" : 1 }'; // mended
  assert.deepEqual(w.mcp(current, rpc("ping")).result, {});
  assert.deepEqual(w.mcp(first.Aron, rpc("ping")).error, UNAUTHORIZED);
  // Neither can be mended: new trip link for Aron first, then both {}.
  w.fake.props.CLAUDE_TURNS = "{bad";
  w.fake.world.newLinkForPerson2();
  const line = w.fake.logged.find((l) => /^Aron’s link: /.test(l));
  const key = line.slice(line.indexOf("#k=") + 3);
  w.fake.props.CLAUDE_TURNS = "{}";
  w.fake.props.CLAUDE_TURNS_FLOOR = "{}";
  for (const t of [first.Aron, current]) assert.deepEqual(w.mcp(t, rpc("ping")).error, UNAUTHORIZED, "no replaced link comes back");
  assert.equal(w.mcp(first.Mika, rpc("ping")).result !== undefined, true, "the others' links work again");
  const fresh = (await w.as(key, "claudeLink")).data.token;
  assert.deepEqual(w.mcp(fresh, rpc("ping")).result, {});
  assert.equal(new Set([first.Aron, current, fresh]).size, 3);
});

test("CLAUDE_TURNS and CLAUDE_TURNS_FLOOR are read together in one read, never one at a time (re-review m3)", () => {
  const w = world();
  w.fake.world.newClaudeLinkForPerson2();
  const current = w.fake.claudeLinkOf("Aron");
  w.fake.propReads.length = 0;
  assert.deepEqual(w.mcp(current, tool("get_trip")).error, undefined);
  w.fake.world.newClaudeLinkForPerson2();
  w.fake.world.linksStatus();
  const reads = w.fake.propReads.slice();
  assert.ok(reads.includes("CLAUDE_TURNS+CLAUDE_TURNS_FLOOR"), reads.join(","));
  assert.equal(reads.includes("CLAUDE_TURNS"), false, "never CLAUDE_TURNS alone");
  assert.equal(reads.includes("CLAUDE_TURNS_FLOOR"), false, "never the floor alone");
});

test("CLAUDE_OLD_RETIRED set by hand as YES or with spaces still keeps migrate from making the old token again (review M1)", async () => {
  for (const flag of ["YES", " yes ", "Yes"]) {
    const w = world();
    delete w.fake.props.CLAUDE_TOKEN;
    w.fake.props.CLAUDE_OLD_RETIRED = flag;
    await w.as(SHARED, "migrate");
    assert.equal("CLAUDE_TOKEN" in w.fake.props, false, JSON.stringify(flag));
  }
});

// ---------- the old one-token link ----------

test("the old token still works as the owner, exactly as before: as naming another person still writes as the owner, as naming no one refuses writes (R35)", () => {
  const w = world();
  for (const extra of [{ as: "Aron" }, { as: " tess " }, {}, { as: "Mika" }]) {
    writeOk(w, OLD, "add_stop", { date: "2037-12-12", title: "Old " + JSON.stringify(extra) }, extra);
    assert.deepEqual([w.fake.tables.Log.at(-1).who, w.fake.tables.Log.at(-1).via], ["Mika", "claude"], JSON.stringify(extra));
  }
  const rows = w.fake.tables.Log.length;
  const r = w.mcp(OLD, tool("add_stop", { date: "2037-12-12", title: "x" }), { as: "nobody" });
  assert.deepEqual(r.error, { code: -32602, message: "Invalid params: the name in this link (as) isn’t one of the people on this trip." });
  assert.equal(w.fake.tables.Log.length, rows);
  assert.ok(writeOk(w, OLD, "get_trip", {}, { as: "nobody" }).days.length > 0, "reads still work");
  assert.equal(writeOk(w, OLD, "get_trip", {}, { as: "Mika" }).you, "Mika");
  assert.equal(writeOk(w, OLD, "get_trip", {}).you, "Mika");
  // Fix round 1 (review I1): you is the link's holder, the owner, whoever as names.
  assert.equal(writeOk(w, OLD, "get_trip", {}, { as: "Aron" }).you, "Mika");
  assert.equal(writeOk(w, OLD, "get_trip", {}, { as: " tess " }).you, "Mika");
  assert.equal(writeOk(w, OLD, "get_trip", {}, { as: "nobody" }).you, "Mika");
});

test("the old token is refused once the owner's trip link is cancelled, and works again when they have a new one", () => {
  const w = world();
  const tokens = w.tokens();
  w.fake.world.cancelLinkForPerson1();
  for (const msg of [rpc("tools/list"), tool("get_trip"), rpc("ping")]) assert.deepEqual(w.mcp(OLD, msg, { as: "Mika" }).error, UNAUTHORIZED, msg.method);
  assert.equal(w.mcp(tokens.Aron, rpc("tools/list")).result.tools.length, 12, "the others' own links still work");
  w.fake.world.newLinkForPerson1();
  assert.equal(w.mcp(OLD, rpc("tools/list"), { as: "Mika" }).result.tools.length, 12);
  // A trip where nobody has a personal link: the old token opens nothing.
  const none = world([]);
  assert.deepEqual(none.mcp(OLD, rpc("tools/list")).error, UNAUTHORIZED);
  // Only the first person's link counts.
  const notOwner = world(["Aron", "Tess"]);
  assert.deepEqual(notOwner.mcp(OLD, rpc("tools/list")).error, UNAUTHORIZED);
});

test("retireOldClaudeLink deletes the old token: it is refused, each person's own link still works, migrate does not bring it back, and a second run says it was already retired", async () => {
  const w = world();
  const tokens = w.tokens();
  w.fake.logged.length = 0;
  w.fake.world.retireOldClaudeLink();
  assert.deepEqual(w.fake.logged, ["The old Claude link is retired: it stops working now. Each person’s own Claude link still works."]);
  assert.equal("CLAUDE_TOKEN" in w.fake.props, false);
  assert.equal(w.fake.props.CLAUDE_OLD_RETIRED, "yes");
  assert.deepEqual(w.mcp(OLD, rpc("tools/list"), { as: "Mika" }).error, UNAUTHORIZED);
  for (const n of NAMES) assert.equal(w.mcp(tokens[n], rpc("tools/list")).result.tools.length, 12, n);
  await w.as(SHARED, "migrate");
  await w.as(w.fake.CHECK_KEY, "migrate");
  assert.equal("CLAUDE_TOKEN" in w.fake.props, false, "migrate does not bring it back");
  w.fake.logged.length = 0;
  w.fake.world.retireOldClaudeLink();
  assert.deepEqual(w.fake.logged, ["The old Claude link was already retired."]);
  assert.equal(JSON.stringify(w.fake.logged).includes(OLD), false);
});

test("retireOldClaudeLink refuses while there is no seed", () => {
  const w = world();
  delete w.fake.props.CLAUDE_SEED;
  w.fake.world.retireOldClaudeLink();
  assert.deepEqual(w.fake.logged, ["Not retired: run migrate first, then copy your own Claude link in the app."]);
  assert.equal(w.fake.props.CLAUDE_TOKEN, OLD);
  assert.equal("CLAUDE_OLD_RETIRED" in w.fake.props, false);
  assert.equal(w.mcp(OLD, rpc("tools/list")).result.tools.length, 12);
});

test("linksStatus says whether the old Claude link still works, and never a token", () => {
  const w = world();
  const tokens = w.tokens();
  w.fake.world.linksStatus();
  assert.equal(w.fake.logged.at(-1), "The old Claude link (one for the whole trip) still works. Once yours is copied from the app into Claude, run retireOldClaudeLink.");
  assert.equal(w.fake.logged.at(-2), "No at-home links.");
  assert.equal(w.fake.logged.at(-3), "The shared link still works.");
  w.fake.world.retireOldClaudeLink();
  w.fake.logged.length = 0;
  w.fake.world.linksStatus();
  assert.equal(w.fake.logged.at(-1), "The old Claude link is retired.");
  const text = JSON.stringify(w.fake.logged);
  for (const s of [...Object.values(tokens), OLD, SEEDPROP]) assert.equal(text.includes(s), false);
});

// ---------- keys and tokens are kept apart ----------

test("a connector token is not a trip key and a trip key is not a connector token", async () => {
  const w = world();
  const { Aron } = w.tokens();
  for (const key of [Aron, sha256(Aron), OLD, SEEDPROP, sha256(w.keys.Aron)]) {
    assert.equal((await w.as(key, "load")).error, "bad_key", key.slice(0, 6));
  }
  for (const t of [w.keys.Aron, sha256(w.keys.Aron), SHARED, w.fake.CHECK_KEY, SEEDPROP, sha256(Aron)]) {
    assert.deepEqual(w.mcp(t, rpc("tools/list")).error, UNAUTHORIZED, t.slice(0, 6));
  }
});

test("a look-only (viewer) link never gets a Claude link, and no connector token is ever worked out for a viewer (v85)", async () => {
  const w = world();
  const before = w.tokens();
  const nana = w.fake.viewerKey("Nana");
  // The viewer's own key: claudeLink is refused before anything is read, and the reply holds no token.
  const asked = await w.as(nana, "claudeLink");
  assert.deepEqual([asked.ok, asked.error, asked.message, asked.data], [false, "bad_input", "This is a look-only link. It can’t change anything.", undefined]);
  // Nor with a name or an actor that says otherwise.
  const posing = await w.as(nana, "claudeLink", { name: "Mika" }, { actor: "Mika" });
  assert.deepEqual([posing.ok, posing.error, posing.data], [false, "bad_input", undefined]);
  const replies = JSON.stringify([asked, posing]);
  for (const t of [...Object.values(before), OLD, SEEDPROP]) assert.equal(replies.includes(t), false);
  // No token exists for the viewer's name, and the list of tokens is still only the people's.
  assert.equal(w.fake.claudeLinkOf("Nana"), null);
  assert.deepEqual(JSON.parse(JSON.stringify(w.fake.world.claudeTokens_().map((x) => x.name))), NAMES);
  assert.deepEqual(w.tokens(), before, "a viewer changes nobody's token");
  // The viewer's key, or its hash, is not a connector token.
  for (const t of [nana, sha256(nana)]) assert.deepEqual(w.mcp(t, rpc("tools/list")).error, UNAUTHORIZED, t.slice(0, 6));
  // A person's own link with as naming the viewer still writes as that person.
  writeOk(w, before.Aron, "add_stop", { date: "2037-12-12", title: "Tea" }, { as: "Nana" });
  assert.equal(w.fake.tables.Log.at(-1).who, "Aron");
  // A VIEWER_KEYS entry typed by hand under a person's name: still a viewer, still refused,
  // and that person's token is still worked out from their own PERSON_KEYS entry only.
  const raw = JSON.parse(w.fake.props.VIEWER_KEYS);
  const posed = "f".repeat(64);
  raw.Aron = { hash: sha256(posed), at: raw.Nana.at };
  w.fake.props.VIEWER_KEYS = JSON.stringify(raw);
  const named = await w.as(posed, "claudeLink");
  assert.deepEqual([named.ok, named.error, named.data], [false, "bad_input", undefined]);
  assert.equal(w.fake.claudeLinkOf("Aron"), before.Aron);
  assert.deepEqual(w.mcp(posed, rpc("tools/list")).error, UNAUTHORIZED);
  // The source: the tokens are worked out from People and PERSON_KEYS only, never VIEWER_KEYS.
  const keysJs = fs.readFileSync(path.join(__dirname, "..", "backend", "Keys.js"), "utf8");
  const tokensFn = keysJs.slice(keysJs.indexOf("function claudeTokens_("), keysJs.indexOf("function claudeTokenFor_("));
  assert.match(tokensFn, /personKeys_\(\)/);
  assert.equal(/viewer/i.test(tokensFn), false);
});

test("the connector on a person's own link obeys the app's rules for that person", async () => {
  const JPEG = require("./fixtures/picture.json").jpeg;
  const BOOK = [["#", "Item", "Book by", "Status"], [1, "JR pass", "2037-12-01", ""], [2, "Tea class", "2037-12-02", ""]];
  const w = world(NAMES, { ...SEED, ...PLAN, plannerId: "plannerid0000000000000000000x", plannerTabs: { "Book Now": BOOK, "Change Log": [["#", "Tab", "Old value", "New value"]] } });
  const { Aron } = w.tokens();
  // Mika's picture: Aron's link cannot undo it.
  const pic = await w.as(w.keys.Mika, "setPerson", { name: "Mika", patch: { photo: JPEG } });
  assert.equal(pic.ok, true);
  const picLog = (await w.as(w.keys.Mika, "history")).data.entries[0];
  assert.equal(picLog.summary, "set a picture");
  assert.equal(refusedText(w, Aron, "undo", { log_id: picLog.id }), "You can only change your own picture.");
  // Mika's claim on a Before item: Aron's link cannot undo it.
  await w.as(w.keys.Mika, "syncTodos", { force: true });
  const claim = await w.as(w.keys.Mika, "claimTodo", { id: "1", on: true });
  assert.equal(claim.ok, true);
  assert.equal(refusedText(w, Aron, "undo", { log_id: claim.data.logId }), "Someone else is on this one. Ask them to hand it back first.");
  assert.equal(w.fake.tables.Todos.find((t) => String(t.id) === "1").claimed_by, "Mika");
  // A tick, asked as the connector for Aron: refused, the planner is not written.
  const writes = w.fake.planner.writes.length;
  const tick = await w.fake.claude("tickTodo", { id: "2" }, "Aron");
  assert.deepEqual([tick.ok, tick.message], [false, "Tick this one in the app."]);
  assert.equal(w.fake.planner.writes.length, writes);
  for (const action of ["claudeLink", "migrate", "locate", "setPerson", "claimTodo", "ticket", "addTicket", "addPayment", "listTickets"]) {
    const r = w.fake.world.handleAs_({ kind: "claude", name: "Aron" }, { action, args: {} });
    assert.equal(r.ok, false, action);
    assert.equal(JSON.stringify(r).includes(Aron), false);
  }
});

test("sync_payments through a person's own link brings the planner's payments in and never writes to the planner", () => {
  const PHEAD = ["payment_id", "date_paid", "payer", "description", "category", "vendor", "booking_ref", "amount", "currency", "amount_cad", "cad_is_exact", "split_between", "split_type", "status", "include_in_split", "source", "added_by", "notes"];
  const prow = (o) => PHEAD.map((h) => (o[h] === undefined ? "" : o[h]));
  const PX7 = { payment_id: "X7", date_paid: "2037-12-11", payer: "Mika", description: "Rail pass", category: "transport", vendor: "North Rail", booking_ref: "AB12", amount: 24750, currency: "JPY", amount_cad: 221.52, cad_is_exact: "yes", split_between: "Mika, Aron, Tess", split_type: "equal", include_in_split: "yes" };
  const w = world(NAMES, { planner: [PHEAD, prow(PX7)], plannerId: "fakePlannerSheet_0123456789abcdefXYZ" });
  const r = writeOk(w, w.tokens().Tess, "sync_payments", {});
  assert.equal(r.added, 1);
  assert.deepEqual(w.fake.tables.Log.map((l) => [l.who, l.via]), [["Mika", "planner"]], "credited to who paid");
  assert.deepEqual(w.fake.planner.writes, [], "the planner saw no write");
  assert.equal(w.fake.planner.calls.some((c) => c.op !== "read"), false);
});

test("an action that throws while a person's token is in play: the owner's log line holds no token and no seed", () => {
  const w = world();
  const tokens = w.tokens();
  w.fake.world.history_ = () => { throw new Error("boom with " + tokens.Aron + " and " + SEEDPROP + " and " + tokens.Mika + " and " + OLD); };
  assert.equal(refusedText(w, tokens.Aron, "get_history", {}), SERVER);
  assert.equal(w.fake.consoleLines.length, 1);
  assert.match(w.fake.consoleLines[0], /^handle_: .*boom with \(hidden\) and \(hidden\) and \(hidden\) and \(hidden\)/);
  for (const s of [...Object.values(tokens), SEEDPROP, OLD]) assert.equal(w.fake.consoleLines[0].includes(s), false);
});

test("no token is ever written: Mcp.js and Keys.js never log, and no Setup.js function logs a token or the seed", async () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, "..", "backend", f), "utf8");
  for (const f of ["Mcp.js", "Keys.js"]) assert.equal(/\b(console|Logger)\s*\./.test(src(f)), false, f);
  assert.equal(/Logger\.log\([^)]*(CLAUDE_|claudeSeed_|claudeToken|hmacHex_)/.test(src("Setup.js")), false);
  const w = world();
  const seen = new Set([OLD, SEEDPROP]);
  const note = () => { for (const t of Object.values(w.tokens())) if (t) seen.add(t); };
  note();
  for (let n = 1; n <= 6; n++) {
    w.fake.world["newClaudeLinkForPerson" + n]();
    note();
  }
  for (const n of NAMES) await w.as(w.keys[n], "claudeLink");
  w.fake.world.linksStatus();
  w.fake.world.retireOldClaudeLink();
  w.fake.world.retireOldClaudeLink();
  w.fake.world.linksStatus();
  w.fake.world.cancelLinkForPerson3();
  w.fake.world.newClaudeLinkForPerson3();
  delete w.fake.props.CLAUDE_SEED;
  w.fake.world.retireOldClaudeLink();
  const text = JSON.stringify([w.fake.logged, w.fake.consoleLines, w.fake.tables]);
  assert.ok(seen.size >= 2 + 3 + 3, "tokens before and after each replacement");
  for (const s of seen) assert.equal(text.includes(s), false, s.slice(0, 6));
});
