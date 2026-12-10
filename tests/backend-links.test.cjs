// Issue 92: links changed from the owner's phone. The phone makes the key and
// sends only its SHA-256. Through the fake backend (the real Pure.js, Keys.js,
// Actions.js, Mcp.js and Setup.js); every key here is made up.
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
const ACTIONS = ["links", "setLink", "cancelLink"];
const newKey = () => crypto.randomBytes(32).toString("hex");

// A backend with a personal key for each name given, on a clock a test can move.
function world(names = ["Mika", "Aron", "Tess"], opts = {}) {
  const t = { ms: T0, busy: false };
  const fake = createFakeBackend({ ...SEED, ...PLAN, ...(opts.seed || {}) }, { clock: () => new Date(t.ms).toISOString(), lockFails: () => t.busy });
  const keys = {};
  for (const n of names) keys[n] = fake.personKey(n);
  const as = (key, action, args = {}, extra = {}) => fake({ key, action, args, ...extra });
  const mika = (action, args) => as(keys.Mika, action, args);
  const mark = (name) => {
    const e = JSON.parse(fake.props.PERSON_KEYS)[name];
    return e ? String(e.hash).slice(0, 12) : "";
  };
  // Everything a link change may touch, as it stands.
  const snap = () => JSON.stringify([fake.props.PERSON_KEYS, fake.props.SEEN, fake.props.LINK_CHANGES, fake.props.LINK_SPENT, fake.props.LOGSEQ, fake.props.REV, fake.tables.Log]);
  const linkLog = () => fake.tables.Log.filter((r) => r.kind === "link");
  return { t, fake, keys, as, mika, mark, snap, linkLog };
}
// The arguments each action would need to succeed for Aron.
const good = (w) => ({ links: {}, setLink: { name: "Aron", hash: sha256(newKey()), was: w.mark("Aron") }, cancelLink: { name: "Aron", was: w.mark("Aron") } });

// ---------- helpers ----------

test("linkMark, linkHashOk, linkChangesKept", () => {
  const h = sha256("made-up");
  assert.equal(P.linkMark(undefined), "");
  assert.equal(P.linkMark({ hash: h, at: "x" }), h.slice(0, 12));
  for (const bad of [null, "x", 3, [], {}, { hash: h.slice(1) }, { hash: h.toUpperCase() }, { hash: 4 }]) assert.equal(P.linkMark(bad), "x", JSON.stringify(bad));
  assert.equal(P.linkHashOk(h), true);
  for (const bad of [h.toUpperCase(), h.slice(1), h + "0", "g".repeat(64), 4, {}, [h], null, undefined, h + "\n"]) assert.equal(P.linkHashOk(bad), false, String(bad));
  const at = "2037-12-02T09:00:00.000Z";
  assert.deepEqual(P.linkChangesKept(JSON.stringify(["2037-12-01T09:00:00.000Z", "2037-12-01T09:00:00.001Z", "2037-12-02T08:59:00.000Z", "no", 3, null]), at), ["2037-12-01T09:00:00.001Z", "2037-12-02T08:59:00.000Z"]);
  for (const raw of [null, undefined, "", "not json", "{}", "3", "null"]) assert.deepEqual(P.linkChangesKept(raw, at), [], String(raw));
});

// ---------- who may ----------

test("a friend's own key: every action refused, nothing changed, with or without actor: Mika", async () => {
  const w = world();
  for (const extra of [{}, { actor: "Mika" }, { actor: "Mika", via: "app" }]) {
    for (const name of ["Aron", "Tess"]) {
      const before = w.snap();
      for (const a of ACTIONS) {
        const r = await w.as(w.keys[name], a, good(w)[a], extra);
        assert.deepEqual([r.ok, r.error, r.message, r.data], [false, "bad_input", "Only Mika can change links.", undefined], name + " " + a);
        // Nor for a third person.
        const other = await w.as(w.keys[name], a, { ...good(w)[a], name: "Tess", was: w.mark("Tess") }, extra);
        assert.equal(other.error, "bad_input");
      }
      assert.equal(w.snap(), before);
    }
  }
});

test("the shared key, as Mika: refused, nothing changed", async () => {
  const w = world();
  const before = w.snap();
  for (const a of ACTIONS) {
    const r = await w.as(SHARED, a, good(w)[a], { actor: "Mika" });
    assert.deepEqual([r.ok, r.error, r.message], [false, "bad_input", "Only Mika can change links."], a);
  }
  assert.equal(w.snap(), before);
});

test("the check key and the connector: no way to any of the three", async () => {
  const w = world();
  const before = w.snap();
  for (const a of ACTIONS) {
    const r = await w.as(w.fake.CHECK_KEY, a, good(w)[a], { actor: "Mika" });
    assert.deepEqual([r.ok, r.error, r.message], [false, "bad_input", "This key can only read the trip."], a);
    const c = await w.fake.claude(a, good(w)[a]);
    assert.deepEqual([c.ok, c.error], [false, "bad_input"], a + " through the connector");
    // As a phone's request, the connector's token is no key at all.
    assert.equal((await w.as("claude-token", a, good(w)[a])).error, "bad_key");
    const rpc = w.fake.mcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: a, arguments: good(w)[a] } }, { t: "claude-token" });
    assert.ok(rpc.error || (rpc.result && rpc.result.isError), a + " is no tool");
    const raw = w.fake.mcp({ jsonrpc: "2.0", id: 2, method: a, params: good(w)[a], action: a, args: good(w)[a], key: w.keys.Mika }, { t: "claude-token" });
    assert.ok(raw.error, a + " is no method");
  }
  const list = w.fake.mcp({ jsonrpc: "2.0", id: 3, method: "tools/list" }, { t: "claude-token" });
  assert.equal(list.result.tools.some((t) => /link/i.test(t.name)), false);
  // Every tool, called with a link's arguments, leaves the links alone.
  for (const t of list.result.tools) w.fake.mcp({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: t.name, arguments: { ...good(w).setLink, action: "setLink", actor: "Mika", as: "Mika" } } }, { t: "claude-token" });
  assert.equal(w.fake.props.PERSON_KEYS, JSON.parse(before)[0]);
  assert.equal(w.fake.props.LINK_CHANGES, undefined);
  assert.equal(w.linkLog().length, 0);
});

test("a key whose name was taken off the People tab: bad_key, nothing changed", async () => {
  const w = world();
  w.fake.tables.People.find((r) => r.name === "Mika").name = "Mikael";
  const before = w.snap();
  for (const a of ACTIONS) assert.equal((await w.mika(a, good(w)[a])).error, "bad_key", a);
  assert.equal(w.snap(), before);
});

test("the owner is the People tab's first person: a friend put first may, Mika then may not (threat 9)", async () => {
  const w = world();
  w.fake.tables.People.find((r) => r.name === "Aron").order = 0;
  assert.equal((await w.as(w.keys.Aron, "links")).ok, true);
  assert.equal((await w.as(w.keys.Aron, "load")).data.links, true);
  for (const a of ACTIONS) {
    const r = await w.mika(a, { ...good(w)[a], name: "Tess", was: w.mark("Tess") });
    assert.deepEqual([r.error, r.message], ["bad_input", "Only Aron can change links."], a);
  }
  assert.equal("links" in (await w.mika("load")).data, false);
});

test("LINKS_PHONE off: the owner is refused too and load has no links; anything else is on", async () => {
  const w = world();
  w.fake.props.LINKS_PHONE = "off";
  const before = w.snap();
  for (const a of ACTIONS) {
    const r = await w.mika(a, good(w)[a]);
    assert.deepEqual([r.ok, r.error, r.message], [false, "bad_input", "Links are changed from the script editor only."], a);
  }
  assert.equal(w.snap(), before);
  assert.equal("links" in (await w.mika("load")).data, false);
  for (const v of ["on", "", "OFF", "no", undefined]) {
    if (v === undefined) delete w.fake.props.LINKS_PHONE;
    else w.fake.props.LINKS_PHONE = v;
    assert.equal((await w.mika("links")).ok, true, String(v));
    assert.equal((await w.mika("load")).data.links, true, String(v));
  }
});

test("load: links is true for the owner only; nobody else has the key", async () => {
  const w = world();
  assert.equal((await w.mika("load")).data.links, true);
  for (const key of [w.keys.Aron, w.keys.Tess, w.fake.CHECK_KEY, SHARED]) assert.equal("links" in (await w.as(key, "load", {}, { actor: "Mika" })).data, false);
  assert.equal("links" in (await w.fake.claude("load")).data, false);
});

// ---------- arguments ----------

test("setLink and cancelLink: a name that is no friend on the trip is refused, nothing changed", async () => {
  const w = world();
  const before = w.snap();
  const own = { name: "Mika", hash: sha256(newKey()), was: w.mark("Mika") };
  for (const a of ["setLink", "cancelLink"]) {
    const r = await w.mika(a, own);
    assert.deepEqual([r.error, r.message], ["bad_input", "Your own link is changed from the script editor."], a);
  }
  for (const name of ["", "__proto__", "constructor", "toString", 3, {}, ["Aron"], null, undefined, "Nobody", "aron", " Aron"]) {
    for (const a of ["setLink", "cancelLink"]) {
      const r = await w.mika(a, { name, hash: sha256(newKey()), was: "" });
      assert.equal(r.ok, false, a + " " + String(name));
      assert.ok(r.error === "bad_input" || r.error === "not_found", a + " " + String(name) + " " + r.error);
    }
  }
  assert.equal((await w.mika("setLink", { name: "Nobody", hash: sha256(newKey()), was: "" })).error, "not_found");
  assert.equal(w.snap(), before);
});

test("setLink: a hash that is not one, or that already opens something, is refused, nothing changed", async () => {
  const w = world(undefined, { seed: { desk: true } });
  const before = w.snap();
  const h = sha256(newKey());
  const stored = JSON.parse(w.fake.props.PERSON_KEYS);
  const bad = [
    h.toUpperCase(), h.slice(1), h + "0", "g" + h.slice(1), 64, {}, [h], null, undefined, "",
    stored.Mika.hash, stored.Tess.hash, sha256(w.fake.CHECK_KEY), sha256(SHARED), sha256("claude-token"), sha256(w.fake.props.TICKET_DESK_KEY),
  ];
  for (const hash of bad) {
    const r = await w.mika("setLink", { name: "Aron", hash, was: w.mark("Aron") });
    assert.deepEqual([r.ok, r.error, r.message], [false, "bad_input", "That request didn’t come through properly."], String(hash));
  }
  assert.equal(w.snap(), before);
  // With the properties gone, their (empty) keys' hashes stop nothing and match nothing.
  for (const p of ["TRIP_KEY", "CLAUDE_TOKEN", "TICKET_DESK_KEY"]) delete w.fake.props[p];
  assert.equal((await w.mika("setLink", { name: "Aron", hash: h, was: w.mark("Aron") })).ok, true);
});

test("was missing or not a string is refused, nothing changed", async () => {
  const w = world();
  const before = w.snap();
  for (const was of [undefined, null, 3, {}, [w.mark("Aron")]]) {
    assert.equal((await w.mika("setLink", { name: "Aron", hash: sha256(newKey()), was })).error, "bad_input");
    assert.equal((await w.mika("cancelLink", { name: "Aron", was })).error, "bad_input");
  }
  for (const args of [null, [], "x", 3]) assert.equal((await w.mika("setLink", args)).ok, false);
  assert.equal(w.snap(), before);
});

// ---------- behaviour ----------

test("links: who has one, its mark and day, whether it was opened; nothing in full", async () => {
  const w = world(["Mika", "Aron"]);
  await w.as(w.keys.Aron, "load");
  const r = await w.mika("links");
  assert.deepEqual(r.data, {
    people: [
      { name: "Mika", self: true, mark: w.mark("Mika"), at: "2037-12-01T09:00:00.000Z", opened: "" },
      { name: "Aron", self: false, mark: w.mark("Aron"), at: "2037-12-01T09:00:00.000Z", opened: "2037-12-01" },
      { name: "Tess", self: false, mark: "", at: "", opened: "" },
    ],
    left: [], room: 12, home: [], homeRoom: 4,
  });
  assert.equal(HEX64.test(JSON.stringify(r)), false);
});

test("setLink: the old key stops on the next request, the new one is that person, everyone else keeps theirs", async () => {
  const w = world();
  const tess = JSON.parse(w.fake.props.PERSON_KEYS).Tess;
  const rev = (await w.mika("rev")).rev;
  const key = newKey();
  const r = await w.mika("setLink", { name: "Aron", hash: sha256(key), was: w.mark("Aron") });
  assert.deepEqual(r.data, { name: "Aron", mark: sha256(key).slice(0, 12), at: "2037-12-01T09:00:00.000Z" });
  assert.equal(r.rev, rev, "nothing the other phones show has changed: no new rev");
  assert.equal((await w.as(w.keys.Aron, "rev")).error, "bad_key");
  const load = await w.as(key, "load");
  assert.deepEqual([load.data.me, load.data.personal], ["Aron", true]);
  assert.equal((await w.as(w.keys.Tess, "rev")).ok, true);
  assert.equal((await w.mika("rev")).ok, true);
  const stored = JSON.parse(w.fake.props.PERSON_KEYS);
  assert.deepEqual(stored.Tess, tess);
  for (const e of Object.values(stored)) assert.deepEqual(Object.keys(e), ["hash", "at"]);
  assert.equal(w.fake.props.PERSON_KEYS.includes(key), false);
});

test("someone with no link gets a first one with was \"\"", async () => {
  const w = world(["Mika", "Aron"]);
  const key = newKey();
  assert.equal((await w.mika("setLink", { name: "Tess", hash: sha256(key), was: "" })).ok, true);
  assert.equal((await w.as(key, "load")).data.me, "Tess");
});

test("the same request again (a second tap, a lost reply): already, nothing written, counted once", async () => {
  const w = world();
  const key = newKey();
  const args = { name: "Aron", hash: sha256(key), was: w.mark("Aron") };
  await w.mika("setLink", args); // its answer is lost
  assert.equal((await w.as(key, "load")).ok, true, "opened on the new link meanwhile");
  w.t.ms += 60000;
  const before = w.snap();
  const again = await w.mika("setLink", args);
  assert.deepEqual(again.data, { name: "Aron", mark: args.hash.slice(0, 12), at: "2037-12-01T09:00:00.000Z", already: true });
  assert.equal(w.snap(), before, "no write, no Log line, no count, opened kept");
  assert.equal(w.linkLog().length, 1);
  assert.equal(JSON.parse(w.fake.props.LINK_CHANGES).length, 1);
  assert.equal((await w.as(key, "load")).data.me, "Aron");
});

test("replay: an older request after a newer change is stale; a wrong mark and a racing second hash too", async () => {
  const w = world();
  const k1 = newKey();
  const k2 = newKey();
  const first = { name: "Aron", hash: sha256(k1), was: w.mark("Aron") };
  await w.mika("setLink", first);
  // Two different hashes planned on the same state (two tabs): the second is refused.
  const race = await w.mika("setLink", { name: "Aron", hash: sha256(newKey()), was: first.was });
  assert.deepEqual([race.error, race.message], ["stale", "That link was changed somewhere else just now. Look again."]);
  await w.mika("setLink", { name: "Aron", hash: sha256(k2), was: w.mark("Aron") });
  assert.equal((await w.mika("setLink", first)).error, "stale");
  for (const was of ["", "x", "000000000000", w.mark("Tess"), sha256(k2)]) assert.equal((await w.mika("setLink", { name: "Aron", hash: sha256(newKey()), was })).error, "stale", was);
  for (const was of ["", "x", first.was]) assert.equal((await w.mika("cancelLink", { name: "Aron", was })).error, "stale", was);
  assert.equal((await w.as(k2, "load")).data.me, "Aron");
  assert.equal((await w.as(k1, "rev")).error, "bad_key");
  assert.equal(w.linkLog().length, 2);
});

test("cancelLink: refused from the next request; again says had none; a new link can follow", async () => {
  const w = world();
  const was = w.mark("Aron");
  const r = await w.mika("cancelLink", { name: "Aron", was });
  assert.deepEqual(r.data, { name: "Aron", had: true });
  assert.equal((await w.as(w.keys.Aron, "rev")).error, "bad_key");
  const before = w.snap();
  assert.deepEqual((await w.mika("cancelLink", { name: "Aron", was })).data, { name: "Aron", had: false });
  assert.equal(w.snap(), before, "no second Log line, no count");
  const key = newKey();
  assert.equal((await w.mika("setLink", { name: "Aron", hash: sha256(key), was: "" })).ok, true);
  assert.equal((await w.as(key, "load")).data.me, "Aron");
});

test("a damaged entry: said so, New link mends it; another person's damaged entry is left as it is", async () => {
  const w = world();
  const obj = JSON.parse(w.fake.props.PERSON_KEYS);
  obj.Aron.hash = obj.Aron.hash.slice(0, 50);
  obj.Tess.hash = obj.Tess.hash.slice(0, 40);
  w.fake.props.PERSON_KEYS = JSON.stringify(obj);
  assert.equal((await w.as(w.keys.Aron, "rev")).error, "server");
  const list = (await w.mika("links")).data.people;
  assert.deepEqual(list.map((p) => p.mark), [w.mark("Mika"), "x", "x"]);
  const key = newKey();
  assert.equal((await w.mika("setLink", { name: "Aron", hash: sha256(key), was: "x" })).ok, true);
  // Tess's is still damaged: his key may be his, so nobody's phone is cleared by it.
  assert.equal(JSON.parse(w.fake.props.PERSON_KEYS).Tess.hash, obj.Tess.hash);
  assert.equal((await w.as(w.keys.Tess, "rev")).error, "server");
  assert.equal((await w.mika("cancelLink", { name: "Tess", was: "x" })).data.had, true);
  assert.equal((await w.as(w.keys.Tess, "rev")).error, "bad_key");
  assert.equal((await w.as("a-wrong-key", "rev")).error, "bad_key");
  assert.equal((await w.as(key, "load")).data.me, "Aron");
});

test("PERSON_KEYS not readable: everyone, the owner too, gets server; its text is untouched", async () => {
  const w = world();
  for (const raw of ["not json", "[]", "null", "{\"Mika\":"]) {
    w.fake.props.PERSON_KEYS = raw;
    for (const a of ACTIONS) assert.equal((await w.mika(a, { name: "Aron", hash: sha256(newKey()), was: "" })).error, "server", raw);
    assert.equal(w.fake.props.PERSON_KEYS, raw);
  }
});

test("a busy lock: busy, nothing changed; links needs no lock", async () => {
  const w = world();
  const before = w.snap();
  w.t.busy = true;
  for (const a of ["setLink", "cancelLink"]) assert.equal((await w.mika(a, good(w)[a])).error, "busy");
  assert.equal(w.snap(), before);
  assert.equal((await w.mika("links")).ok, true);
});

test("the editor's issueLinks after a setLink: already has a link, changes nothing", async () => {
  const w = world();
  await w.mika("setLink", { name: "Aron", hash: sha256(newKey()), was: w.mark("Aron") });
  const before = w.fake.props.PERSON_KEYS;
  w.fake.logged.length = 0;
  w.fake.world.issueLinks();
  assert.equal(w.fake.props.PERSON_KEYS, before);
  assert.ok(w.fake.logged.some((l) => l === "Aron: already has a link (issued 2037-12-01)."));
  // And a change planned before the editor replaced the link is refused.
  const was = w.mark("Aron");
  w.fake.world.newLinkForPerson2();
  assert.equal((await w.mika("setLink", { name: "Aron", hash: sha256(newKey()), was })).error, "stale");
});

test("twelve new links in 24 hours, then no more until the day has passed; a cancel is neither counted nor stopped", async () => {
  const w = world();
  for (let i = 0; i < 12; i++) {
    const r = await w.mika("setLink", { name: "Aron", hash: sha256(newKey()), was: w.mark("Aron") });
    assert.equal(r.ok, true, "link " + (i + 1) + " " + r.message);
    if (i % 3 === 2) assert.equal((await w.mika("cancelLink", { name: "Aron", was: w.mark("Aron") })).data.had, true);
    w.t.ms += 60000;
  }
  assert.equal((await w.mika("links")).data.room, 0);
  assert.equal(JSON.parse(w.fake.props.LINK_CHANGES).length, 12, "cancels are not counted");
  const before = w.snap();
  const set = { name: "Aron", hash: sha256(newKey()), was: "" };
  const r = await w.mika("setLink", set);
  assert.deepEqual([r.error, r.message], ["limit", "That’s enough link changes for one day. Use the script editor for more."]);
  assert.equal(w.snap(), before);
  // A cancel still goes through, and the key is off at once.
  assert.deepEqual((await w.mika("cancelLink", { name: "Tess", was: w.mark("Tess") })).data, { name: "Tess", had: true });
  assert.equal((await w.as(w.keys.Tess, "rev")).error, "bad_key");
  assert.equal(JSON.parse(w.fake.props.LINK_CHANGES).length, 12);
  w.t.ms = T0 + 24 * 3600000 - 1;
  assert.equal((await w.mika("setLink", set)).error, "limit");
  w.t.ms = T0 + 24 * 3600000;
  assert.equal((await w.mika("setLink", set)).ok, true, "the first one is a day old");
  assert.equal((await w.mika("setLink", set)).data.already, true);
  assert.equal((await w.mika("setLink", { ...set, hash: sha256(newKey()), was: w.mark("Aron") })).error, "limit", "already did not count, and there is no more room");
});

// ---------- review fix round 1 ----------

test("I2: a late first request never brings a cancelled or replaced link back, for anyone, however it was taken off", async () => {
  const w = world(["Mika", "Tess"]);
  const first = { name: "Aron", hash: sha256(newKey()), was: "" };
  const spent = async (args, how) => {
    const before = w.snap();
    const r = await w.mika("setLink", args);
    assert.deepEqual([r.ok, r.error, r.message], [false, "stale", "That link was changed somewhere else just now. Look again."], how);
    assert.equal(w.snap(), before, how);
  };
  await w.mika("setLink", first);
  await w.mika("cancelLink", { name: "Aron", was: w.mark("Aron") });
  await spent(first, "cancelled, the mark \"\" again");
  await spent({ ...first, name: "Tess", was: w.mark("Tess") }, "nor for another person");
  const second = { name: "Aron", hash: sha256(newKey()), was: "" };
  await w.mika("setLink", second);
  await w.mika("setLink", { name: "Aron", hash: sha256(newKey()), was: w.mark("Aron") });
  await w.mika("cancelLink", { name: "Aron", was: w.mark("Aron") });
  await spent(second, "replaced, then cancelled");
  // From the script editor, the same.
  const third = { name: "Aron", hash: sha256(newKey()), was: "" };
  await w.mika("setLink", third);
  w.fake.world.cancelLinkForPerson2();
  await spent(third, "cancelled in the editor");
  // Through a damaged entry ("x" both times).
  const obj = JSON.parse(w.fake.props.PERSON_KEYS);
  obj.Aron = { hash: "cut" };
  w.fake.props.PERSON_KEYS = JSON.stringify(obj);
  const fourth = { name: "Aron", hash: sha256(newKey()), was: "x" };
  await w.mika("setLink", fourth);
  await w.mika("cancelLink", { name: "Aron", was: w.mark("Aron") });
  const again = JSON.parse(w.fake.props.PERSON_KEYS);
  again.Aron = { hash: "cut" };
  w.fake.props.PERSON_KEYS = JSON.stringify(again);
  await spent(fourth, "damaged again");
  assert.equal(HEX64.test(w.fake.props.LINK_SPENT), false, "marks only");
});

test("I2: LINK_SPENT is bounded: the newest 60 of the last 14 days; a full one still fits a property", async () => {
  const w = world();
  const at = new Date(T0).toISOString();
  const old = (n, ms) => ({ a: new Date(T0 - ms).toISOString(), m: sha256("made-up-" + n).slice(0, 12) });
  w.fake.props.LINK_SPENT = JSON.stringify([old("a", 14 * 86400000), ...Array.from({ length: 60 }, (_, i) => old(i, 86400000))]);
  await w.mika("setLink", { name: "Aron", hash: sha256(newKey()), was: w.mark("Aron") });
  const list = JSON.parse(w.fake.props.LINK_SPENT);
  assert.equal(list.length, 60);
  assert.deepEqual(list.at(-1), { a: at, m: sha256(w.keys.Aron).slice(0, 12) }, "the newest is kept");
  assert.equal(list[0].m, old(1, 0).m, "at the bound the oldest goes");
  assert.ok(w.fake.props.LINK_SPENT.length < 4000);
  assert.equal(P.linkSpentWith(null, [], at).length, 0);
  assert.deepEqual(P.linkSpentFrom(""), []);
});

test("I2: LINK_SPENT that can't be read: no new link (said, nothing changed, the list as it was); Cancel and the editor still work", async () => {
  for (const raw of ["not json", "{}", "null", "[1]", '[{"a":"x","m":"000000000000"}]', '[{"a":"2037-12-01T09:00:00.000Z","m":"short"}]']) {
    const w = world();
    w.fake.props.LINK_SPENT = raw;
    assert.equal(P.linkSpentFrom(raw), null);
    const before = w.snap();
    const r = await w.mika("setLink", { name: "Aron", hash: sha256(newKey()), was: w.mark("Aron") });
    assert.deepEqual([r.error, r.message], ["bad_input", "The list of old links can’t be read. Use the script editor."], raw);
    assert.equal(w.snap(), before);
    assert.equal((await w.mika("cancelLink", { name: "Aron", was: w.mark("Aron") })).data.had, true);
    assert.equal((await w.as(w.keys.Aron, "rev")).error, "bad_key");
    w.fake.logged.length = 0;
    w.fake.world.newLinkForPerson3();
    assert.equal((await w.as(w.keys.Tess, "rev")).error, "bad_key");
    assert.equal(w.fake.props.LINK_SPENT, raw, "never written over");
  }
});

test("M3: a change never lands without its History line: a failed Log write changes nothing, and trying again makes one change and one line", async () => {
  const w = world();
  const real = w.fake.world.appendLog_;
  const args = { name: "Aron", hash: sha256(newKey()), was: w.mark("Aron") };
  for (const [action, a] of [["setLink", args], ["cancelLink", { name: "Tess", was: w.mark("Tess") }]]) {
    const before = w.fake.props.PERSON_KEYS;
    w.fake.world.appendLog_ = () => { throw new Error("boom"); };
    assert.equal((await w.mika(action, a)).error, "server");
    assert.equal(w.fake.props.PERSON_KEYS, before, action);
    w.fake.world.appendLog_ = real;
    assert.equal((await w.mika(action, a)).ok, true);
  }
  assert.deepEqual(w.linkLog().map((r) => r.summary), ["gave Aron a new link", "cancelled Tess’s link"]);
  // The other way round (the link can't be written): a line too many, never one too few.
  const set = w.fake.world.setPersonKeys_;
  w.fake.world.setPersonKeys_ = () => { throw new Error("boom"); };
  await w.mika("setLink", { name: "Aron", hash: sha256(newKey()), was: w.mark("Aron") });
  w.fake.world.setPersonKeys_ = set;
  assert.equal(w.linkLog().length, 3);
});

test("M4: opened means opened on the link they have: after the editor's new link; an older record; a load that was on its way on the old one", async () => {
  const w = world();
  for (const n of ["Aron", "Tess"]) await w.as(w.keys[n], "load");
  const opened = async (n) => (await w.mika("links")).data.people.find((p) => p.name === n).opened;
  w.fake.world.newLinkForPerson2();
  assert.equal(await opened("Aron"), "", "the editor's new link is not opened yet");
  assert.equal(await opened("Tess"), "2037-12-01", "nobody else's record went");
  // A record from before this release, older than the link.
  w.fake.props.SEEN = JSON.stringify({ Aron: { o: "2037-11-20" }, Tess: { o: "2037-12-01" } });
  assert.equal(await opened("Aron"), "");
  // A load let in on the old link, whose note is written after setLink.
  const w2 = world();
  const was = w2.mark("Aron");
  const real = w2.fake.world.stampBook_;
  let once = true;
  w2.fake.world.stampBook_ = (...a) => {
    if (once) {
      once = false;
      w2.fake.world.handle_({ key: w2.keys.Mika, action: "setLink", args: { name: "Aron", hash: sha256(newKey()), was } });
    }
    return real(...a);
  };
  const r = await w2.as(w2.keys.Aron, "load", { ready: true });
  assert.deepEqual([r.ok, r.data.readyKept], [true, false]);
  assert.equal(w2.linkLog().length, 1, "the link was changed while it loaded");
  assert.equal((await w2.mika("links")).data.people[1].opened, "");
});

test("M4: a load that only looks (peek) notes nothing; the next load does", async () => {
  const w = world();
  const peek = await w.as(w.keys.Aron, "load", { peek: true });
  assert.deepEqual([peek.ok, peek.data.me, "readyKept" in peek.data], [true, "Aron", false]);
  assert.equal(w.fake.props.SEEN, undefined);
  await w.as(w.keys.Aron, "load", { peek: "true" });
  assert.equal(JSON.parse(w.fake.props.SEEN).Aron.o, "2037-12-01");
});

test("a link left over from someone no longer on the trip: listed, can be cancelled, never set", async () => {
  const w = world();
  w.fake.personKey("Riko");
  const left = (await w.mika("links")).data.left;
  assert.deepEqual(left, [{ name: "Riko", mark: w.mark("Riko") }]);
  assert.equal((await w.mika("setLink", { name: "Riko", hash: sha256(newKey()), was: left[0].mark })).error, "not_found");
  assert.equal((await w.mika("cancelLink", { name: "Riko", was: "" })).error, "stale");
  assert.deepEqual((await w.mika("cancelLink", { name: "Riko", was: left[0].mark })).data, { name: "Riko", had: true });
  assert.deepEqual((await w.mika("links")).data.left, []);
  assert.equal((await w.mika("cancelLink", { name: "Riko", was: "" })).error, "not_found");
  // A hand-made "__proto__" entry is an entry like another.
  w.fake.props.PERSON_KEYS = w.fake.props.PERSON_KEYS.replace(/^\{/, '{"__proto__":{"hash":"x"},');
  assert.deepEqual((await w.mika("links")).data.left, [{ name: "__proto__", mark: "x" }]);
  assert.equal((await w.mika("cancelLink", { name: "__proto__", was: "x" })).data.had, true);
  assert.equal(w.fake.props.PERSON_KEYS.includes("__proto__"), false);
  assert.equal((await w.mika("rev")).ok, true);
});

test("opened means opened on the new link: setLink and cancelLink drop that person's SEEN, nobody else's", async () => {
  const w = world();
  for (const n of ["Mika", "Aron", "Tess"]) await w.as(w.keys[n], "load", { ready: true });
  const seen = async (n) => (await w.mika("links")).data.people.find((p) => p.name === n).opened;
  assert.equal(await seen("Aron"), "2037-12-01");
  const key = newKey();
  w.t.ms += 3 * 86400000;
  await w.mika("setLink", { name: "Aron", hash: sha256(key), was: w.mark("Aron") });
  assert.equal(await seen("Aron"), "");
  assert.equal(await seen("Tess"), "2037-12-01");
  assert.equal((await w.as(w.keys.Aron, "load", { ready: true })).error, "bad_key");
  assert.equal(await seen("Aron"), "", "the old link opens nothing");
  await w.as(key, "load");
  assert.equal(await seen("Aron"), "2037-12-04");
  await w.mika("cancelLink", { name: "Tess", was: w.mark("Tess") });
  assert.equal(await seen("Tess"), "");
});

test("History: one line each, no snapshot, cannot be undone, an old phone reads it", async () => {
  const w = world();
  await w.mika("setLink", { name: "Aron", hash: sha256(newKey()), was: w.mark("Aron") });
  await w.mika("cancelLink", { name: "Tess", was: w.mark("Tess") });
  const rows = w.linkLog();
  assert.deepEqual(rows.map((r) => [r.who, r.via, r.action, r.kind, r.ref, r.summary, r.before, r.after]), [
    ["Mika", "app", "new", "link", "Aron", "gave Aron a new link", "", ""],
    ["Mika", "app", "cancel", "link", "Tess", "cancelled Tess’s link", "", ""],
  ]);
  for (const args of [undefined, {}, { papers: true }]) {
    const h = await w.as(w.keys.Mika, "history", args);
    assert.equal(h.ok, true);
    const got = h.data.entries.filter((e) => e.kind === "link");
    assert.deepEqual(got.map((e) => [e.canUndo, "before" in e, "after" in e]), [[false, false, false], [false, false, false]]);
    const undone = await w.mika("undo", { logId: got[0].id });
    assert.deepEqual([undone.ok, undone.error, undone.message], [false, "stale", "That change can’t be undone."]);
  }
});

test("nothing secret anywhere: no reply, log, cache, Log row or other property holds 64 hex or a key", async () => {
  const w = world();
  const replies = [];
  const made = [];
  const go = async (key, action, args) => { const r = await w.as(key, action, args); replies.push(r); return r; };
  for (const name of ["Aron", "Tess"]) {
    const key = newKey();
    made.push(key);
    const args = { name, hash: sha256(key), was: w.mark(name) };
    await go(w.keys.Mika, "setLink", args);
    await go(w.keys.Mika, "setLink", args);
    await go(w.keys.Mika, "setLink", { ...args, hash: sha256(newKey()) });
    await go(key, "load", { ready: false });
    await go(w.keys[name], "load");
    await go(w.keys[name], "setLink", args);
  }
  await go(w.keys.Mika, "links");
  await go(w.keys.Mika, "cancelLink", { name: "Tess", was: w.mark("Tess") });
  await go(w.keys.Mika, "cancelLink", { name: "Tess", was: "" });
  w.fake.world.setPersonKeys_ = () => { throw new Error("boom " + sha256("made-up")); };
  await go(w.keys.Mika, "setLink", { name: "Tess", hash: sha256(newKey()), was: "" });
  await go(w.keys.Mika, "history", {});
  const props = { ...w.fake.props };
  delete props.PERSON_KEYS;
  const all = [JSON.stringify(replies), w.fake.logged.join("\n"), w.fake.consoleLines.join("\n"), JSON.stringify(w.fake.cache), JSON.stringify(w.fake.tables), JSON.stringify(props)];
  for (const text of all) {
    assert.equal(HEX64.test(text), false);
    for (const k of [...made, ...Object.values(w.keys)]) assert.equal(text.includes(k), false);
  }
  assert.ok(w.fake.consoleLines.length > 0, "the fault was reported, with its hash blanked");
  // The backend was never sent a new key but as that person's own, to open the trip.
  for (const body of w.fake.requests.filter((b) => ACTIONS.includes(b.action))) {
    for (const k of made) assert.equal(JSON.stringify(body.args).includes(k), false);
    assert.ok(Object.values(w.keys).includes(body.key));
  }
});

test("a person's own name and their key's person are the same test: an actor never makes the owner someone else", async () => {
  const w = world();
  const r = await w.as(w.keys.Mika, "cancelLink", { name: "Mika", was: w.mark("Mika") }, { actor: "Aron" });
  assert.equal(r.message, "Your own link is changed from the script editor.");
});

test("no new permission: appsscript.json is as it was", () => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "backend", "appsscript.json"), "utf8"));
  assert.deepEqual(m, {
    timeZone: "Asia/Tokyo",
    runtimeVersion: "V8",
    webapp: { executeAs: "USER_DEPLOYING", access: "ANYONE_ANONYMOUS" },
    oauthScopes: ["https://www.googleapis.com/auth/spreadsheets.currentonly", "https://www.googleapis.com/auth/script.external_request", "https://www.googleapis.com/auth/spreadsheets"],
    dependencies: { enabledAdvancedServices: [{ userSymbol: "Sheets", version: "v4", serviceId: "sheets" }] },
  });
});
