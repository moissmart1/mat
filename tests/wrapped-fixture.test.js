// The optional section's fixture (tests/fixtures/wrapped/): invented cards that
// between them use everything the phone's engine reads, packed by the tool and
// put up on the fake backend through the real actions.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { desk, load, sha } = require("./fixtures/wrapped/fixture.cjs");
const { makeBackend, ownKey, viewerKey } = require("./e2e/helpers.cjs");
const { withReveal, withMusic } = require("./fixtures/wrapped/play.cjs");
const SEED = require("./fixtures/seed.json");

const walk = (node, fn) => {
  if (typeof node === "string") return;
  fn(node);
  for (const k of node.k || []) walk(k, fn);
};
const treesOf = ({ pack, assets }) => pack.cards.map((c) => JSON.parse(assets[c.tree.id].toString("utf8")));

test("five cards that use every attribute the engine reads; three with a person, two kept from look-only links", () => {
  const f = load();
  assert.equal(f.pack.cards.length, 5);
  const used = new Set();
  for (const t of treesOf(f)) walk(t, (n) => Object.keys(n.a || {}).forEach((k) => used.add(k)));
  assert.deepEqual([...used].sort(), ["act", "break", "burst", "count", "dec", "flash", "from", "hero", "i", "keephero", "late", "pick", "steps"]);
  assert.deepEqual(f.pack.cards.filter((c) => c.who).map((c) => c.who), ["Aron", "Tess", "Mika"]);
  const hidden = f.pack.cards.filter((c) => !c.viewer);
  assert.equal(hidden.length, 2);
  const shown = new Set(f.pack.cards.filter((c) => c.viewer).flatMap((c) => c.pics.map((p) => p.id)));
  assert.ok(hidden.some((c) => c.pics.some((p) => !shown.has(p.id))), "a picture only a hidden card uses");
});

test("every asset is there under the first 32 hex of its own SHA-256, with its size", () => {
  const { pack, assets } = load();
  const named = [pack.video, pack.css, ...pack.fonts, ...pack.cards.flatMap((c) => [c.tree, ...c.pics])];
  for (const a of named) {
    assert.match(a.id, /^[0-9a-f]{32}$/);
    assert.equal(sha(assets[a.id]), a.id);
    assert.equal(assets[a.id].length, a.bytes);
  }
  assert.match(pack.v, /^[0-9a-f]{12}$/);
  assert.notEqual(load({ change: (s) => (s.label = "Another label") }).pack.v, pack.v, "a changed pack has another v");
});

test("the desk: what is put up comes back from the real actions, for whom the switch says, a video in several pieces", async () => {
  const be = makeBackend({ ...SEED, wrapped: {} });
  const f = load();
  const w = desk(be, f, { to: "all" });
  const ask = (key, action, args = {}) => be.handle({ key, action, args });
  const m = (await ask(ownKey(be, "Aron"), "wrapped")).data;
  assert.deepEqual([m.v, m.cards.map((c) => c.id)], [f.pack.v, ["c01", "c02", "c03", "c04", "c05"]]);
  let all = "";
  let n = 0;
  for (; ; n++) {
    const [part] = (await ask(viewerKey(be, "Nana"), "wrappedPieces", { v: m.v, want: [[m.video.id, n]] })).data.parts;
    if (!part) break;
    all += part[2];
  }
  assert.equal(n, 4);
  assert.equal(sha(Buffer.from(all, "base64")), m.video.id);
  w.to = "owner";
  assert.equal((await ask(ownKey(be, "Aron"), "wrapped")).ok, false);
  const next = load({ change: (s) => (s.label = "Another label") });
  w.publish(next);
  assert.equal((await ask(ownKey(be, "Mika"), "wrapped")).data.v, next.pack.v);
  assert.equal(w.asked("wrapped"), 3);
});

test("withReveal: every question of its two cards has one Reveal button, packed by the tool as it is written", () => {
  const asked = treesOf(load({ change: withReveal() })).map((t) => {
    const out = [];
    walk(t, (n) => n.a && n.a.ask !== undefined && out.push(n.k.filter((k) => k.a && k.a.act === "reveal").map((k) => [k.t, k.k.join("")])));
    return out;
  });
  const one = [["button", "Reveal"]];
  assert.deepEqual(asked, [[], [], [], [], [], [one, one], [one, one], [], []]);
});

test("withMusic: one more face, of the reserved family, its numbers in the styles; every link gets it, and the cards are as they were", async () => {
  const { pack, assets } = load({ change: withMusic({ beat: 480, run: ["red", "grey"] }) });
  const plain = load();
  const song = pack.fonts.at(-1);
  assert.deepEqual([pack.fonts.map((f) => f.family), song.bytes], [["Fixture Dot", "wr-music"], 6113]);
  assert.match(assets[pack.css.id].toString(), /--m-from:0.3;--m-to:2.7;--m-beat:480;--m-down:0;--m-vol:0.5/);
  assert.doesNotMatch(assets[pack.css.id].toString(), /wr-music/);
  assert.deepEqual(pack.cards.slice(1), plain.pack.cards.slice(1));
  assert.equal(treesOf({ pack, assets })[0].a.burst.split(",").length, 2);
  const be = makeBackend({ ...SEED, wrapped: {} });
  desk(be, { pack, assets }, { to: "all" });
  for (const key of [ownKey(be, "Aron"), viewerKey(be, "Nana")]) assert.deepEqual((await be.handle({ key, action: "wrapped", args: {} })).data.fonts.map((f) => f.id), pack.fonts.map((f) => f.id));
});
