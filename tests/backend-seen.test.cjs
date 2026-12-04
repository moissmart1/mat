// The owner's roll call (issue 96): who has opened MAT on their own link, and
// what each phone last said about no signal. One Script Property, SEEN, kept
// by the real backend code (Pure.js seenFrom / seenAfter / rollFrom, and
// Actions.js load_) through the fake backend. Every name and date is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createFakeBackend } = require("./fake-backend.cjs");
const P = require("../backend/Pure.js");

const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "seed.json"), "utf8"));
const PLAN = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "plan.json"), "utf8"));
const SHARED = "test-key";
const NAMES = ["Mika", "Aron", "Tess"];
const T = { t: "claude-token" };
const rpc = (name, args) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });

// A backend whose clock the test moves (at.now), with links made for `linked`
// on the days given (as issueLinks would: PERSON_KEYS keeps each link's day).
function world({ linked = { Mika: "2037-11-20T09:00:00.000Z", Aron: "2037-11-22T09:00:00.000Z" }, now = "2037-11-25T10:00:00.000Z" } = {}) {
  const at = { now };
  const fake = createFakeBackend({ ...SEED, ...PLAN }, { clock: () => at.now });
  const keys = {};
  for (const [name, day] of Object.entries(linked)) {
    at.now = day;
    keys[name] = fake.personKey(name);
  }
  at.now = now;
  const load = (key, args = {}) => fake({ key, action: "load", args });
  const seen = () => (fake.props.SEEN === undefined ? undefined : JSON.parse(fake.props.SEEN));
  return { fake, keys, at, load, seen };
}

// ---------- pure ----------

test("seenFrom: unreadable, an array, a wrong shape are all empty", () => {
  for (const raw of [null, undefined, "", "not json", "[1,2]", "3", "null", '"x"', JSON.stringify([{ o: "2037-11-25" }])]) assert.deepEqual(P.seenFrom(raw), {}, String(raw));
  assert.deepEqual(
    P.seenFrom(JSON.stringify({
      Mika: { o: "2037-11-25", r: 1, d: "2037-11-26" },
      Aron: { o: "2037-11-25" },
      Tess: { o: "yesterday" },
      Zoe: "x",
      Lee: { o: "2037-11-25", r: 2, d: "2037-11-26" },
      Kim: { o: "2037-11-25", r: 1 },
      "": { o: "2037-11-25" },
      Ann: { o: "2037-11-25", r: 0, d: "2037-11-27", extra: "dropped", t: "10:00" },
    })),
    { Mika: { o: "2037-11-25", r: 1, d: "2037-11-26" }, Aron: { o: "2037-11-25" }, Lee: { o: "2037-11-25" }, Kim: { o: "2037-11-25" }, Ann: { o: "2037-11-25", r: 0, d: "2037-11-27" } },
  );
  assert.equal(Object.prototype.hasOwnProperty.call(P.seenFrom('{"__proto__":{"o":"2037-11-25"}}'), "__proto__"), false);
});

test("seenAfter: a first load writes the opened day once and never moves it", () => {
  const a = P.seenAfter({}, "Aron", "2037-11-25", undefined, NAMES);
  assert.deepEqual(a, { seen: { Aron: { o: "2037-11-25" } }, changed: true });
  const b = P.seenAfter(a.seen, "Aron", "2037-11-27", undefined, NAMES);
  assert.deepEqual(b, { seen: { Aron: { o: "2037-11-25" } }, changed: false });
  const c = P.seenAfter(b.seen, "Tess", "2037-11-27", undefined, NAMES);
  assert.deepEqual(c.seen, { Aron: { o: "2037-11-25" }, Tess: { o: "2037-11-27" } });
  assert.equal(c.changed, true);
  assert.notEqual(c.seen, b.seen, "a new object");
  assert.deepEqual(b.seen, { Aron: { o: "2037-11-25" } }, "the one given is not changed");
});

test("seenAfter: ready true or false is stored with its day only when it differs", () => {
  const a = P.seenAfter({}, "Aron", "2037-11-25", false, NAMES);
  assert.deepEqual(a, { seen: { Aron: { o: "2037-11-25", r: 0, d: "2037-11-25" } }, changed: true });
  const same = P.seenAfter(a.seen, "Aron", "2037-11-26", false, NAMES);
  assert.deepEqual(same, { seen: { Aron: { o: "2037-11-25", r: 0, d: "2037-11-25" } }, changed: false }, "the same answer a day later: its day stays");
  const yes = P.seenAfter(same.seen, "Aron", "2037-11-26", true, NAMES);
  assert.deepEqual(yes, { seen: { Aron: { o: "2037-11-25", r: 1, d: "2037-11-26" } }, changed: true });
  const no = P.seenAfter(yes.seen, "Aron", "2037-11-27", false, NAMES);
  assert.deepEqual(no.seen.Aron, { o: "2037-11-25", r: 0, d: "2037-11-27" });
  assert.equal(no.changed, true);
});

test("seenAfter: a non-boolean ready changes nothing", () => {
  const start = { Aron: { o: "2037-11-25", r: 1, d: "2037-11-25" } };
  for (const ready of [undefined, null, "true", "false", 1, 0, {}, []]) {
    assert.deepEqual(P.seenAfter(start, "Aron", "2037-11-27", ready, NAMES), { seen: start, changed: false }, JSON.stringify(ready));
  }
  assert.deepEqual(P.seenAfter({}, "Aron", "2037-11-27", "true", NAMES).seen, { Aron: { o: "2037-11-27" } }, "the open is noted, the string is not");
});

test("seenAfter: a name no longer on the trip is dropped", () => {
  const start = { Aron: { o: "2037-11-25" }, Gone: { o: "2037-11-24", r: 1, d: "2037-11-24" } };
  assert.deepEqual(P.seenAfter(start, "Aron", "2037-11-26", undefined, NAMES), { seen: { Aron: { o: "2037-11-25" } }, changed: true });
  assert.deepEqual(P.seenAfter({ Aron: { o: "2037-11-25" } }, "Aron", "2037-11-26", undefined, NAMES).changed, false, "nothing dropped: unchanged");
  assert.deepEqual(P.seenAfter({}, "Stranger", "2037-11-26", true, NAMES), { seen: {}, changed: false }, "a name not on the trip is never added");
  assert.deepEqual(P.seenAfter({}, "Aron", "not a day", true, NAMES), { seen: {}, changed: false });
});

test("rollFrom: one entry per person in trip order; a link's day only", () => {
  const seen = { Aron: { o: "2037-11-25", r: 0, d: "2037-11-26" }, Mika: { o: "2037-11-20" } };
  const keys = { Mika: { hash: "h", at: "2037-11-20T09:00:00.000Z" }, Aron: { hash: "h", at: "2037-11-22T09:00:00.000Z" }, Tess: { hash: "h", at: "" } };
  assert.deepEqual(P.rollFrom(seen, NAMES, keys), [
    { name: "Mika", opened: "2037-11-20", ready: null, said: "", linkDay: "2037-11-20" },
    { name: "Aron", opened: "2037-11-25", ready: false, said: "2037-11-26", linkDay: "2037-11-22" },
    { name: "Tess", opened: "", ready: null, said: "", linkDay: "" },
  ]);
});

// ---------- through the backend ----------

test("a person's load writes SEEN once; a second load the same day writes nothing", async () => {
  const w = world();
  const writes = [];
  const realSet = w.fake.world.setProp_;
  w.fake.world.setProp_ = (k, v) => {
    writes.push(k);
    return realSet(k, v);
  };
  const r = await w.load(w.keys.Aron);
  assert.equal(r.ok, true);
  assert.deepEqual(w.seen(), { Aron: { o: "2037-11-25" } });
  assert.deepEqual(writes, ["SEEN"]);
  w.at.now = "2037-11-25T18:00:00.000Z";
  await w.load(w.keys.Aron);
  await w.load(w.keys.Aron, {});
  assert.deepEqual(writes, ["SEEN"], "nothing more written");
  w.at.now = "2037-11-28T08:00:00.000Z";
  await w.load(w.keys.Aron);
  assert.deepEqual(w.seen(), { Aron: { o: "2037-11-25" } }, "the first day stays");
  assert.deepEqual(writes, ["SEEN"]);
});

test("the check key, the shared key and the Claude connector write nothing and are answered no roll", async () => {
  const w = world();
  const check = await w.fake({ key: w.fake.CHECK_KEY, action: "load", args: { ready: true } });
  const shared = await w.fake({ key: SHARED, actor: "Mika", action: "load", args: { ready: true } });
  const claude = await w.fake.claude("load", { ready: true }, "Mika");
  for (const [who, r] of [["check", check], ["shared", shared], ["claude", claude]]) {
    assert.equal(r.ok, true, who);
    assert.equal("roll" in r.data, false, who + ": no roll key at all");
  }
  const trip = w.fake.mcp(rpc("get_trip", {}), T);
  assert.equal(JSON.stringify(trip).includes("roll"), false, "the connector's tools hand out nothing of it");
  assert.equal(JSON.stringify(trip).includes("linkDay"), false);
  assert.equal(w.fake.props.SEEN, undefined, "SEEN was never made");
});

test("only the first person's own link is answered roll; a friend's answer has no such key", async () => {
  const w = world();
  const aron = await w.load(w.keys.Aron, { ready: true });
  assert.equal("roll" in aron.data, false);
  const mika = await w.load(w.keys.Mika);
  assert.equal(Array.isArray(mika.data.roll), true);
  assert.equal(mika.data.people[0].name, "Mika");
  // Tess first on the trip: Mika is no longer the owner, and is answered no roll.
  w.fake.tables.People.find((r) => r.name === "Tess").order = -1;
  const again = await w.load(w.keys.Mika);
  assert.equal(again.data.people[0].name, "Tess");
  assert.equal("roll" in again.data, false);
});

test("a ready flag never changes rev and adds no History entry", async () => {
  const w = world();
  const before = (await w.fake({ key: w.keys.Aron, action: "rev", args: {} })).rev;
  const logs = w.fake.tables.Log.length;
  for (const ready of [true, false, true]) {
    const r = await w.load(w.keys.Aron, { ready });
    assert.equal(r.rev, before, "load's rev");
    w.at.now = new Date(Date.parse(w.at.now) + 86400000).toISOString();
  }
  assert.equal((await w.fake({ key: w.keys.Aron, action: "rev", args: {} })).rev, before);
  assert.equal(w.fake.props.REV, "0");
  assert.equal(w.fake.tables.Log.length, logs, "no Log row");
  const hist = await w.fake({ key: w.keys.Mika, action: "history", args: {} });
  assert.equal(JSON.stringify(hist).includes("SEEN"), false);
  assert.equal(w.fake.logged.length + w.fake.consoleLines.length, 0, "nothing logged");
  assert.deepEqual(w.seen().Aron, { o: "2037-11-25", r: 1, d: "2037-11-27" });
});

// Issue 155: the only thing rev writes is the print of the plan tabs, on a
// person's key, at its first look (once a minute at most); never SEEN.
test("rev writes nothing but the plan look's print", async () => {
  const w = world();
  const writes = [];
  w.fake.world.setProp_ = (k) => writes.push(k);
  for (const key of [w.keys.Aron, w.keys.Mika, SHARED, w.fake.CHECK_KEY]) {
    const r = await w.fake({ key, actor: "Mika", action: "rev", args: { ready: true } });
    assert.equal(r.ok, true);
  }
  assert.deepEqual(writes, ["PLAN_PRINT"]);
  assert.equal(w.fake.props.SEEN, undefined);
});

test("roll gives opened, ready, said and linkDay per person in trip order; nothing else", async () => {
  const w = world();
  await w.load(w.keys.Aron, { ready: false });
  w.at.now = "2037-11-26T23:30:00.000Z";
  const mika = await w.load(w.keys.Mika, { ready: true });
  assert.deepEqual(mika.data.roll, [
    { name: "Mika", opened: "2037-11-26", ready: true, said: "2037-11-26", linkDay: "2037-11-20" },
    { name: "Aron", opened: "2037-11-25", ready: false, said: "2037-11-25", linkDay: "2037-11-22" },
    { name: "Tess", opened: "", ready: null, said: "", linkDay: "" },
  ]);
  for (const e of mika.data.roll) assert.deepEqual(Object.keys(e), ["name", "opened", "ready", "said", "linkDay"]);
  assert.equal(JSON.stringify(mika.data.roll).includes(w.keys.Mika), false);
  // What is stored: two facts a person, days only.
  assert.deepEqual(w.seen(), { Aron: { o: "2037-11-25", r: 0, d: "2037-11-25" }, Mika: { o: "2037-11-26", r: 1, d: "2037-11-26" } });
  assert.equal(/T\d|:\d\d/.test(w.fake.props.SEEN), false, "no time of day");
});

test("a broken SEEN does not fail load and is put right by the next write", async () => {
  const w = world();
  for (const broken of ["not json", "[1]", '{"Aron":"x"}', "{"]) {
    w.fake.props.SEEN = broken;
    const r = await w.load(w.keys.Mika);
    assert.equal(r.ok, true, broken);
    assert.equal(Array.isArray(r.data.roll), true);
    assert.deepEqual(JSON.parse(w.fake.props.SEEN), { Mika: { o: "2037-11-25" } }, "overwritten: " + broken);
  }
  // The write itself failing, or the lock busy: the load still answers, and the next load writes.
  w.fake.props.SEEN = "broken";
  const realSet = w.fake.world.setProp_;
  w.fake.world.setProp_ = () => {
    throw new Error("Service invoked too many times");
  };
  const failed = await w.load(w.keys.Aron, { ready: true });
  assert.equal(failed.ok, true);
  assert.equal(w.fake.props.SEEN, "broken");
  w.fake.world.setProp_ = realSet;
  const realLock = w.fake.world.withLock_;
  w.fake.world.withLock_ = () => ({ ok: false, error: "busy", message: "Someone else is saving right now. Try again in a moment." });
  const busy = await w.load(w.keys.Aron, { ready: true });
  assert.equal(busy.ok, true);
  assert.equal(w.fake.props.SEEN, "broken");
  w.fake.world.withLock_ = realLock;
  await w.load(w.keys.Aron, { ready: true });
  assert.deepEqual(JSON.parse(w.fake.props.SEEN), { Aron: { o: "2037-11-25", r: 1, d: "2037-11-25" } });
  assert.equal(w.fake.consoleLines.join("\n").includes("SEEN"), false, "nothing about SEEN is logged");
});

test("two loads at once keep both people's entries", async () => {
  const w = world({ linked: { Mika: "2037-11-20T09:00:00.000Z", Aron: "2037-11-22T09:00:00.000Z", Tess: "2037-11-23T09:00:00.000Z" } });
  // Aron's load has read SEEN (empty) and is waiting for the lock while
  // Tess's load, which read the same empty SEEN, writes first.
  const realLock = w.fake.world.withLock_;
  let once = true;
  w.fake.world.withLock_ = (fn) => {
    if (once) {
      once = false;
      w.fake.world.handle_({ key: w.keys.Tess, action: "load", args: { ready: false } });
    }
    return realLock(fn);
  };
  const r = await w.load(w.keys.Aron, { ready: true });
  assert.equal(r.ok, true);
  assert.deepEqual(w.seen(), { Tess: { o: "2037-11-25", r: 0, d: "2037-11-25" }, Aron: { o: "2037-11-25", r: 1, d: "2037-11-25" } });
  w.fake.world.withLock_ = realLock;
});

test("a friend cannot write another person's entry: the name is the key's, never the actor's", async () => {
  const w = world();
  await w.fake({ key: w.keys.Aron, actor: "Tess", action: "load", args: { ready: true, name: "Tess", who: "Tess" } });
  assert.deepEqual(Object.keys(w.seen()), ["Aron"]);
});

// ---------- the day a fact is dated: where the group is (review I1) ----------

test("seenDay: Toronto until the trip's first day begins in the trip's zone, the trip-zone day from then on", () => {
  assert.equal(P.seenDay("2037-11-27", "2037-11-28", "2037-12-10"), "2037-11-27", "before the trip: Toronto");
  assert.equal(P.seenDay("2037-12-09", "2037-12-10", "2037-12-10"), "2037-12-10", "the first day has begun in Japan");
  assert.equal(P.seenDay("2037-12-11", "2037-12-12", "2037-12-10"), "2037-12-12");
  assert.equal(P.seenDay("2037-11-27", "2037-11-28", ""), "2037-11-27", "no start: Toronto");
  assert.equal(P.seenDay("2037-11-27", "", "2037-12-10"), "2037-11-27");
});

test("a Toronto evening open after 19:00, before the trip, keeps Toronto's day; so does the link's day", async () => {
  // Fri Nov 27, 19:30 in Toronto (00:30 on Nov 28 in UTC); Aron's link made at 21:00 Toronto on Nov 21.
  const w = world({ linked: { Mika: "2037-11-20T09:00:00.000Z", Aron: "2037-11-22T02:00:00.000Z" }, now: "2037-11-28T00:30:00.000Z" });
  await w.load(w.keys.Aron, { ready: false });
  assert.deepEqual(w.seen().Aron, { o: "2037-11-27", r: 0, d: "2037-11-27" });
  const mika = await w.load(w.keys.Mika);
  assert.deepEqual(mika.data.roll[1], { name: "Aron", opened: "2037-11-27", ready: false, said: "2037-11-27", linkDay: "2037-11-21" });
  assert.equal(mika.data.roll[0].opened, "2037-11-27");
});

test("a Japan open before 09:00 during the trip gets the Japan day", async () => {
  const w = world();
  await w.load(w.keys.Aron, { ready: true });
  // Sat Dec 12, 07:30 in Japan (22:30 on Dec 11 in UTC, 17:30 in Toronto).
  w.at.now = "2037-12-11T22:30:00.000Z";
  await w.load(w.keys.Aron, { ready: false });
  assert.deepEqual(w.seen().Aron, { o: "2037-11-25", r: 0, d: "2037-12-12" });
  // A link made during the trip is dated the same way.
  const tk = w.fake.personKey("Tess");
  assert.ok(tk);
  const mika = await w.load(w.keys.Mika);
  assert.equal(mika.data.roll[0].opened, "2037-12-12");
  assert.equal(mika.data.roll[2].linkDay, "2037-12-12");
});

test("the switchover: the last minute of the Toronto day before, then the trip's first day in Japan", async () => {
  // The trip starts Thu Dec 10 in Asia/Tokyo: 00:00 there is 15:00 on Dec 9 UTC (10:00 in Toronto, Dec 9).
  const w = world({ now: "2037-12-09T14:59:00.000Z" });
  await w.load(w.keys.Aron, { ready: true });
  assert.deepEqual(w.seen().Aron, { o: "2037-12-09", r: 1, d: "2037-12-09" }, "09:59 in Toronto, 23:59 in Japan: still Toronto's Dec 9");
  w.at.now = "2037-12-09T15:00:00.000Z";
  await w.load(w.keys.Aron, { ready: false });
  assert.deepEqual(w.seen().Aron, { o: "2037-12-09", r: 0, d: "2037-12-10" }, "00:00 Dec 10 in Japan: the trip's day");
});

test("readyKept: the answer says whether the phone's ready flag is stored; a busy lock says false", async () => {
  const w = world();
  assert.equal((await w.load(w.keys.Aron, { ready: true })).data.readyKept, true, "written");
  assert.equal((await w.load(w.keys.Aron, { ready: true })).data.readyKept, true, "already there");
  assert.equal("readyKept" in (await w.load(w.keys.Aron, {})).data, false, "no flag sent: no key");
  const realLock = w.fake.world.withLock_;
  w.fake.world.withLock_ = () => ({ ok: false, error: "busy", message: "Someone else is saving right now. Try again in a moment." });
  const busy = await w.load(w.keys.Aron, { ready: false });
  assert.equal(busy.ok, true);
  assert.equal(busy.data.readyKept, false);
  w.fake.world.withLock_ = realLock;
  assert.equal((await w.load(w.keys.Aron, { ready: false })).data.readyKept, true);
  const shared = await w.fake({ key: SHARED, actor: "Mika", action: "load", args: { ready: true } });
  assert.equal("readyKept" in shared.data, false, "nothing is kept for the shared link");
});
