/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The format of the optional section's locked files (js/wrappedlock.js) and
// the pack locked in memory (scripts/wrapped-locked-lib.mjs). Made-up content.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { FORMAT, TAG, baseKeys, chunkName, layout, lockFrom, open, seal } from "../js/wrappedlock.js";
import { drawKeys, sealPack } from "../scripts/wrapped-locked-lib.mjs";

const require = createRequire(import.meta.url);
const P = require("../backend/Pure.js");
const { load, withClip, withExtra } = require("./fixtures/wrapped/fixture.cjs");

const BOTH = ["encrypt", "decrypt"];
const KEY = Uint8Array.from({ length: 32 }, (_, i) => i);
const V = "0123456789ab";
const VIDEO = "00112233445566778899aabbccddeeff";
const hex = (b) => Buffer.from(b).toString("hex");
const baseOf = async (key = KEY, usages = BOTH) => (await baseKeys({ a: key, p: null }, usages)).a;
// Two videos beside the main one, a hidden card, half pieces: many chunks, both classes.
const made = ({ pad = 700000 } = {}) => load({ change: (src) => { src.piece = 540000; withClip({ pad })(src); withExtra({ pad, viewer: false })(src); } });

test("the pinned vectors: names and chunks, to the byte", async () => {
  assert.equal(FORMAT, "mat-wl1");
  assert.equal(Buffer.from(KEY).toString("base64"), "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=");
  const base = await baseOf();
  assert.equal(await chunkName(base, V, "A", 0), "98790a2fe7a312ed5fe20de9a9fc2333");
  assert.equal(await chunkName(base, V, "A", 1), "ee9ffa8554d5bd61792385e1dcc6f37a");
  assert.equal(await chunkName(base, V, VIDEO, 7), "fbfd33810d2d210af617fb1d71aec328");
  assert.equal(hex(await seal(base, V, "A", 0, 5, Buffer.from("hello"))), "6e804d10a289fdf5cc9093a7525c5a7be8e1431ac8");
  assert.equal(hex(await seal(base, V, VIDEO, 7, 1890003, Uint8Array.of(1, 2, 3))), "d1831326d40126a53229d8f9ddc5047eb48311");
});

test("sealed, then opened: the same bytes; anything else about it wrong, and it does not open", async () => {
  const base = await baseOf();
  const plain = Buffer.from("paper cranes on the ferry");
  const sealed = Buffer.from(await seal(base, V, VIDEO, 3, 900, plain));
  assert.equal(sealed.length, plain.length + TAG);
  const back = await open(await baseOf(KEY, ["decrypt"]), V, VIDEO, 3, 900, sealed);
  assert.ok(back instanceof ArrayBuffer);
  assert.deepEqual(Buffer.from(back), plain);
  await assert.rejects(open(base, "0123456789ac", VIDEO, 3, 900, sealed), "another pack");
  await assert.rejects(open(base, V, "A", 3, 900, sealed), "another stream");
  await assert.rejects(open(base, V, VIDEO, 4, 900, sealed), "another place");
  await assert.rejects(open(base, V, VIDEO, 3, 901, sealed), "a stream of another length");
  await assert.rejects(open(await baseOf(KEY.map((b, i) => (i === 31 ? b ^ 1 : b))), V, VIDEO, 3, 900, sealed), "another key");
  await assert.rejects(open(base, V, VIDEO, 3, 900, sealed.subarray(0, -1)), "cut short");
  await assert.rejects(open(base, V, VIDEO, 3, 900, Buffer.alloc(0)));
  for (const at of [0, plain.length - 1, plain.length, sealed.length - 1]) {
    const bent = Buffer.from(sealed);
    bent[at] ^= 1;
    await assert.rejects(open(base, V, VIDEO, 3, 900, bent), "one bit at " + at);
  }
});

test("no key can be read back out, neither the two nor a stream's; the phone's can't lock anything", async (t) => {
  const { subtle } = globalThis.crypto;
  const real = subtle.deriveKey;
  const keys = [];
  subtle.deriveKey = async function (...args) { const k = await real.apply(this, args); keys.push(k); return k; };
  t.after(() => { delete subtle.deriveKey; });
  const { a, p } = await baseKeys({ a: KEY, p: drawKeys().p }, BOTH);
  await seal(a, V, "A", 0, 1, Buffer.from("x"));
  await seal(p, V, "P", 0, 1, Buffer.from("x"));
  await seal(a, V, "A", 1, 1, Buffer.from("x"));
  assert.equal(keys.length, 2, "a stream's key is made once");
  for (const k of [a, p, ...keys]) {
    assert.equal(k.extractable, false);
    for (const as of ["raw", "jwk"]) await assert.rejects(subtle.exportKey(as, k));
  }
  assert.equal((await baseKeys({ a: KEY, p: null })).p, null);
  await assert.rejects(seal((await baseKeys({ a: KEY, p: null })).a, V, "A", 0, 1, Buffer.from("x")));
});

test("a whole pack: every file once, each name its own, all others with other keys, and all of it opens to the pack", async () => {
  const { pack, assets } = made();
  const { subtle } = globalThis.crypto;
  const real = subtle.encrypt;
  const used = [];
  const keys = drawKeys();
  subtle.encrypt = function (how, key, data) { used.push([key, hex(how.iv)]); return real.call(this, how, key, data); };
  let one;
  try {
    one = await sealPack({ pack, assets, keys });
  } finally {
    delete subtle.encrypt;
  }
  for (const [i, [key, iv]] of used.entries()) assert.equal(used.some(([k, n], j) => j !== i && k === key && n === iv), false, "a number used twice under one key");
  assert.equal(used.length, one.files.size);
  assert.equal(one.cut, 135000);
  assert.deepEqual(one.hid, Array.from(P.wrappedHidden(pack)));
  const { streams, at } = layout(P.wrappedFor(pack, "owner", "Aron", null), one.hid, one.cut);
  assert.equal([...streams.values()].reduce((n, s) => n + s.chunks, 0), one.files.size);
  assert.deepEqual([...streams.values()].filter((s) => s.name.length === 32).map((s) => s.cls), ["a", "p", "p"], "the first video; a card's and the extra one, kept from look-only links");
  const bases = await baseKeys(keys);
  const whole = new Map();
  for (const s of streams.values()) {
    const parts = [];
    for (let n = 0; n < s.chunks; n++) {
      const file = one.files.get(await chunkName(bases[s.cls], pack.v, s.name, n));
      assert.equal(file.length, Math.min(one.cut, s.bytes - n * one.cut) + TAG);
      parts.push(Buffer.from(await open(bases[s.cls], pack.v, s.name, n, s.bytes, file)));
    }
    whole.set(s.name, Buffer.concat(parts));
  }
  assert.deepEqual([...at.keys()].sort(), Array.from(P.wrappedAssets(pack), (a) => a.id).sort());
  for (const [id, x] of at) assert.ok(whole.get(x.stream).subarray(x.from, x.from + x.bytes).equals(assets[id]), id);
  for (const name of one.files.keys()) assert.match(name, /^[0-9a-f]{32}$/);
  const two = await sealPack({ pack, assets: new Map(Object.entries(assets)), keys: drawKeys() });
  assert.equal(two.files.size, one.files.size);
  assert.equal([...two.files.keys()].some((n) => one.files.has(n)), false);
  await assert.rejects(sealPack({ pack, assets: { ...assets, [pack.css.id]: Buffer.from("x") }, keys }), /not whole/);
});

test("a look-only link's list and the owner's give the same shared streams; it is told nothing of the others", () => {
  for (const change of [null, withClip({ pad: 300000, viewer: true }), withClip({ pad: 300000 }), withExtra({ viewer: true }), withExtra({ viewer: false })]) {
    const { pack } = load({ change });
    const cut = pack.piece / 4;
    const hid = P.wrappedHidden(pack);
    const owner = layout(P.wrappedFor(pack, "owner", "Mika", null), hid, cut);
    const viewer = layout(P.wrappedFor(pack, "viewer", "", null), undefined, cut);
    const shared = [...owner.streams.values()].filter((s) => s.cls === "a");
    assert.deepEqual([...viewer.streams.values()].sort((x, y) => (x.name < y.name ? -1 : 1)), shared.sort((x, y) => (x.name < y.name ? -1 : 1)));
    for (const [id, x] of viewer.at) assert.deepEqual(owner.at.get(id), x);
    for (const id of hid) assert.equal(viewer.at.has(id), false);
    assert.equal(viewer.at.size + hid.length, owner.at.size);
    assert.ok(owner.streams.has("P"));
    assert.deepEqual(layout(P.wrappedFor(pack, "person", "Aron", null), new Set(hid), cut), layout(P.wrappedFor(pack, "person", "Tess", null), hid, cut), "whoever's card comes first");
  }
});

test("layout: joined in order of id, each once; no stream without a byte; the chunks counted", () => {
  const id = (c) => c.repeat(32);
  const list = {
    video: { id: id("9"), bytes: 21 }, css: { id: id("c"), bytes: 4 }, fonts: [{ id: id("b"), bytes: 3 }],
    cards: [{ tree: { id: id("a"), bytes: 2 }, pics: [{ id: id("b"), bytes: 3 }, { id: id("d"), bytes: 5 }] }],
  };
  const none = layout(list, [], 10);
  assert.deepEqual([...none.streams.values()], [{ name: id("9"), cls: "a", bytes: 21, chunks: 3 }, { name: "A", cls: "a", bytes: 14, chunks: 2 }]);
  assert.deepEqual(none.at.get(id("c")), { stream: "A", from: 5, bytes: 4 });
  const some = layout(list, [id("a"), id("d"), id("9")], 7);
  assert.deepEqual([...some.streams.values()].map((s) => [s.name[0], s.cls, s.bytes, s.chunks]), [["9", "p", 21, 3], ["A", "a", 7, 1], ["P", "p", 7, 1]]);
  assert.deepEqual(some.at.get(id("d")), { stream: "P", from: 2, bytes: 5 });
});

test("lockFrom: a good one of either kind; null for anything that is off", () => {
  const a = Buffer.from(KEY).toString("base64");
  const p = Buffer.alloc(32, 7).toString("base64");
  const id = "a".repeat(32);
  const full = { cut: 270000, base: "/made-up/", a, p, hid: [id] };
  const got = lockFrom(full, 1080000);
  assert.deepEqual(got, { cut: 270000, base: "/made-up/", a: KEY, p: new Uint8Array(32).fill(7), hid: new Set([id]) });
  const { p: _p, hid: _hid, ...look } = full;
  assert.deepEqual(lockFrom(look, 1080000), { cut: 270000, base: "/made-up/", a: KEY, p: null, hid: new Set() });
  assert.deepEqual(lockFrom({ ...full, hid: [] }, 1080000).hid, new Set());
  for (const raw of [undefined, null, "x", 1, []]) assert.equal(lockFrom(raw, 1080000), null);
  assert.equal(lockFrom(full, 540000), null);
  assert.equal(lockFrom(full, undefined), null);
  const bad = {
    cut: [undefined, 0, -1, "270000", 270001, NaN],
    base: [undefined, 1, "", "/", "made-up", "/made-up", "//made-up/", "/../", "/a/b/", "/A/", "/-a/", "/a?b/", "/a#b/", "https://example.test/", "/" + "a".repeat(40) + "/", "/made-up/\n"],
    a: [undefined, "", KEY, a.slice(1), a + "\n", a.replace("=", "A"), "-" + a.slice(1), Buffer.alloc(31).toString("base64"), Buffer.alloc(33).toString("base64")],
    p: [undefined, null, "", a, p.slice(1)],
    hid: [undefined, null, id, [1], [id.toUpperCase()], [id + "a"], ["A"]],
  };
  for (const [k, values] of Object.entries(bad)) for (const v of values) assert.equal(lockFrom({ ...full, [k]: v }, 1080000), null, k + " " + String(v));
});

test("drawKeys: 32 bytes each, never the same", () => {
  const all = [drawKeys(), drawKeys()].flatMap((k) => [k.a, k.p]);
  assert.ok(all.every((b) => b.length === 32));
  assert.equal(new Set(all.map(hex)).size, 4);
});
