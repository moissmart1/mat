/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The optional section on the backend (backend/Wrapped.js, the pure half
// in backend/Pure.js): who may get what, the switch, the pieces, publishing,
// and migrate's books and self-test. Through the fake backend (the real
// Actions.js, Pure.js and Wrapped.js). Every card, text and picture is made
// up: paper cranes on an invented ferry, a JPEG signature and filler bytes.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const P = require("../backend/Pure.js");
const { createFakeBackend } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");

const L = P.WRAPPED_LIMITS;
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const idOf = (buf) => sha(buf).slice(0, 32);

// A made-up pack: five cards, three of them somebody's own, two not for a
// look-only link, one of those with a picture no other card has.
function makePack({ salt = "", videoBytes = 5000, edit } = {}) {
  const assets = {};
  const keep = (buf) => {
    const id = idOf(buf);
    assets[id] = buf;
    return { id, bytes: buf.length };
  };
  const pic = (name, size = 900) => keep(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(name + salt), Buffer.alloc(size, 7)]));
  const shared = pic("a red door");
  const only = pic("a green kite");
  const cards = [
    { id: "c01", viewer: true, who: "", pics: [shared], steps: 1, words: "paper cranes folded on the ferry" },
    { id: "c02", viewer: true, who: "Mika", pics: [], steps: 0, words: "two of them fly" },
    { id: "c03", viewer: true, who: "Aron", pics: [], steps: 0, words: "three of them float" },
    { id: "c04", viewer: false, who: "Tess", pics: [shared], steps: 0, words: "one was a hat" },
    { id: "c05", viewer: false, who: "", pics: [only], steps: 2, words: "nobody saw the kite" },
  ].map(({ words, ...c }) => {
    const tree = { c: "card k-" + c.id, a: { steps: String(c.steps) }, k: [...c.pics.map((p) => ({ t: "img", pic: p.id, alt: "made up" })), { t: "p", c: "fact", k: [words + salt] }] };
    return { id: c.id, steps: c.steps, flash: 0, tree: keep(Buffer.from(JSON.stringify(tree))), pics: c.pics, viewer: c.viewer, who: c.who };
  });
  const pack = {
    label: "Ferry, wrapped", piece: L.pieceChars,
    title: { word: "FERRY", side: "made up", name: "The Ferry", dates: "2037" },
    poster: { w: 540, h: 960, data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(300, 5)]).toString("base64") },
    video: { ...keep(Buffer.alloc(videoBytes, "video" + salt)), secs: 2, w: 180, h: 320 },
    css: keep(Buffer.from(":host{color:#111}.fact{margin:0}/*" + salt + "*/")),
    fonts: [{ ...keep(Buffer.from("a made-up font" + salt)), family: "Ferry Sans", weight: "100 900", stretch: "62% 125%", style: "normal" }],
    cards,
  };
  if (edit) edit(pack, keep);
  pack.v = sha(JSON.stringify(pack)).slice(0, 12);
  return { pack, assets, shared, only };
}
const clone = (v) => JSON.parse(JSON.stringify(v));

// ---------- the pure half ----------

test("WRAPPED_LIMITS: a piece is 24 cells of 45,000 characters, 810,000 bytes; 13 of those a book, 8 books, 80 rows a book at most", () => {
  assert.equal(L.chunk * L.cells, L.pieceChars);
  assert.equal(L.pieceChars / 4 * 3, 810000);
  assert.deepEqual([L.books, L.bookChars / L.pieceChars, L.bookRows, L.videoPieces, L.wantMax, L.assets, L.cards, L.picsPerCard, L.fonts, L.nodes, L.depth, L.text], [8, 13, 80, 24, 24, 200, 40, 24, 4, 600, 12, 2000]);
});

test("the switch: off unless exactly owner or all; who each position opens to", () => {
  for (const raw of [null, undefined, "", "off", "on", "All", "ALL", " all", "owner ", "true", 1]) assert.equal(P.wrappedSwitch(raw), "off", String(raw));
  assert.equal(P.wrappedSwitch("owner"), "owner");
  assert.equal(P.wrappedSwitch("all"), "all");
  const views = ["owner", "person", "viewer", null, undefined, "", "claude"];
  assert.deepEqual(views.map((v) => P.wrappedOpen("off", v)), [false, false, false, false, false, false, false]);
  assert.deepEqual(views.map((v) => P.wrappedOpen("owner", v)), [true, false, false, false, false, false, false]);
  assert.deepEqual(views.map((v) => P.wrappedOpen("all", v)), [true, true, true, false, false, false, false]);
  assert.deepEqual(views.map((v) => P.wrappedOpen("on", v)), [false, false, false, false, false, false, false]);
});

test("WRAPPED_LIVE and WRAPPED_BOOKS: anything not whole reads as nothing, and neither ever throws", () => {
  const { pack } = makePack();
  const live = { v: pack.v, row: 2, at: "2037-12-12T04:00:00.000Z", label: pack.label, title: pack.title };
  assert.deepEqual(P.wrappedLiveFrom(JSON.stringify(live)), live);
  for (const raw of [null, undefined, "", "{", "[]", "null", "7", JSON.stringify({ ...live, v: "x" }), JSON.stringify({ ...live, row: 1 }), JSON.stringify({ ...live, row: "2" }),
    JSON.stringify({ ...live, label: "" }), JSON.stringify({ ...live, label: "a\nb" }), JSON.stringify({ ...live, title: null }), JSON.stringify({ ...live, title: { ...pack.title, word: "ferry" } }), JSON.stringify({ ...live, title: { ...pack.title, word: "FERRYBOAT" } })]) {
    assert.equal(P.wrappedLiveFrom(raw), null, String(raw));
  }
  assert.deepEqual(P.wrappedBooksFrom(null), []);
  assert.deepEqual(P.wrappedBooksFrom(JSON.stringify(["fakebook" + "0".repeat(20)])), ["fakebook" + "0".repeat(20)]);
  for (const raw of ["{", "{}", "[1]", '["short"]', JSON.stringify(Array(10).fill("fakebook" + "0".repeat(20)))]) assert.equal(P.wrappedBooksFrom(raw), null, raw);
});

test("a piece's row and back: 24 cells, only that piece, only whole", () => {
  const id = "a".repeat(32);
  const data = "QUJD".repeat(270000);
  assert.equal(data.length, L.pieceChars);
  const row = P.wrappedPieceRow(id, 3, data);
  assert.equal(row.length, 25);
  assert.equal(row[0], id + ":3");
  assert.ok(row.slice(1).every((c) => c.length === 45000));
  assert.equal(P.wrappedPieceFrom(row, id, 3, data.length), data);
  assert.equal(P.wrappedPieceFrom(row, id, 2, data.length), null);
  assert.equal(P.wrappedPieceFrom(row, id, 3, data.length - 4), null);
  assert.equal(P.wrappedPieceFrom([id + ":3"], id, 3, 0), null);
  assert.equal(P.wrappedPieceFrom(null, id, 3, 4), null);
  const short = P.wrappedPieceRow(id, 0, "QUJD");
  assert.equal(short.length, 25);
  assert.equal(P.wrappedPieceFrom(short.slice(0, 2), id, 0, 4), "QUJD", "Sheets drops the empty cells at the end");
});

test("the Pieces rows, where an asset is, what each book holds, and the book the next piece goes in", () => {
  const a = "a".repeat(32);
  const b = "b".repeat(32);
  const pieces = P.wrappedPiecesFrom([[a, 0, 2, L.pieceChars, 1, 2, "t", ""], [a, "1", "2", "8", "1", "3", "t"], [b, 0, 2, L.pieceChars, 2, 2, "t", ""], [b, 1, 2, 4, 2, 3, "t", "yes"], ["junk"], null, [b, 5, 2, 4, 2, 3], [b, "", 2, 4, 2, 3]]);
  assert.equal(pieces.length, 4);
  assert.deepEqual(pieces.map((p) => p.ir), [2, 3, 4, 5]);
  assert.deepEqual(P.wrappedPlaces(pieces, a), [[1, 2, L.pieceChars], [1, 3, 8]]);
  assert.deepEqual(P.wrappedPlaces(pieces, a, 810005), [[1, 2, L.pieceChars], [1, 3, 8]]);
  assert.equal(P.wrappedPlaces(pieces, a, 810003), null, "a last piece of another length");
  assert.equal(P.wrappedPlaces(pieces, a, 5), null);
  assert.equal(P.wrappedPlaces(pieces, b), null, "one of its pieces is gone");
  assert.equal(P.wrappedPlaces(pieces, "c".repeat(32)), null);
  const none = { rows: 0, chars: 0 };
  assert.deepEqual(P.wrappedUse(pieces), [{ rows: 2, chars: L.pieceChars + 8 }, { rows: 1, chars: L.pieceChars }, none, none, none, none, none, none]);
  assert.deepEqual(P.wrappedUse([]), Array(8).fill(none));
  // A book takes 13 full pieces' characters, to the last one, in 80 rows at most.
  const full = { rows: 13, chars: 13 * L.pieceChars };
  const nearly = { rows: 13, chars: 13 * L.pieceChars - 8 };
  const many = { rows: 80, chars: 320 };
  assert.equal(P.wrappedBookFor(Array(8).fill(none), L.pieceChars), 1);
  assert.equal(P.wrappedBookFor([full, nearly, none, none, none, none, none, none], 8), 2);
  assert.equal(P.wrappedBookFor([full, nearly, none, none, none, none, none, none], 12), 3);
  assert.equal(P.wrappedBookFor([many, { rows: 79, chars: 316 }, none, none, none, none, none, none], 4), 2);
  assert.equal(P.wrappedBookFor([...Array(7).fill(full), { rows: 12, chars: 12 * L.pieceChars }], L.pieceChars), 8);
  assert.equal(P.wrappedBookFor(Array(8).fill(full), 4), 0);
  assert.equal(P.wrappedBookFor(Array(8).fill(many), 4), 0);
  assert.deepEqual(P.wrappedPartChars(1), [4]);
  assert.deepEqual(P.wrappedPartChars(810000), [1080000]);
  assert.deepEqual(P.wrappedPartChars(810001), [1080000, 4]);
});

test("the books' specs: three tabs in the index book, one of 25 columns in each data book, all plain text", () => {
  const tabs = (i) => P.wrappedBookSpec(i).sheets.map((s) => [s.properties.sheetId, s.properties.title, s.data[0].rowData[0].values.map((v) => v.userEnteredValue.stringValue).join(" ")]);
  assert.deepEqual(tabs(0), [[0, "Packs", "v at ix1 ix2 ix3 ix4 ix5 ix6 poster1 poster2 poster3"], [1, "Pieces", "id n of chars book row at gone"], [2, "Probe", "probe at"]]);
  assert.equal(tabs(8)[0][2].split(" ").length, 25);
  assert.deepEqual(P.wrappedTextFormat(0).requests.map((r) => r.repeatCell.range.sheetId), [0, 1, 2]);
  assert.deepEqual(P.wrappedTextFormat(3).requests.map((r) => r.repeatCell.range.sheetId), [0]);
  const probe = P.wrappedProbeRow();
  assert.equal(probe.length, 25);
  assert.equal(probe.slice(1).join("").length, L.pieceChars);
});

test("validateWrappedPack: a good pack passes; each wrong thing is refused, and the reason never quotes it", () => {
  const { pack } = makePack();
  assert.equal(P.validateWrappedPack(pack).ok, true);
  const other = "e".repeat(32);
  const bad = [
    (p) => { p.extra = 1; }, (p) => { delete p.label; }, (p) => { p.v = "secretword"; }, (p) => { p.label = ""; }, (p) => { p.label = "secretword".repeat(5); }, (p) => { p.label = "a\u0007"; },
    (p) => { p.piece = 270000; }, (p) => { p.title.word = "secretword"; }, (p) => { p.title.word = "NINELETTE"; }, (p) => { p.title.word = ""; }, (p) => { p.title.more = ""; }, (p) => { p.title.side = 5; }, (p) => { p.title.dates = "x".repeat(41); },
    (p) => { p.poster.data = Buffer.from("GIF89a").toString("base64"); }, (p) => { p.poster.data = "/9j/" + "A".repeat(90000); }, (p) => { p.poster.w = 0; }, (p) => { p.poster.x = 1; },
    (p) => { p.video.id = "secretword"; }, (p) => { p.video.id = p.video.id.toUpperCase().replace(/\d/g, "A"); }, (p) => { p.video.bytes = 24 * 810000 + 1; }, (p) => { p.video.bytes = 0; }, (p) => { p.video.secs = 0; }, (p) => { p.video.secs = "2"; }, (p) => { p.video.w = 1.5; }, (p) => { p.video.url = "x"; },
    (p) => { p.css.bytes = 200001; }, (p) => { p.css = null; },
    (p) => { p.fonts = {}; }, (p) => { p.fonts = Array.from({ length: 5 }, (_, i) => ({ ...p.fonts[0], id: String(i).repeat(32) })); }, (p) => { p.fonts[0].bytes = 200001; }, (p) => { p.fonts[0].family = "secretword;}"; }, (p) => { p.fonts[0].weight = "url("; }, (p) => { p.fonts[0].stretch = ""; }, (p) => { p.fonts[0].style = 7; },
    (p) => { p.cards = []; }, (p) => { p.cards = Array(41).fill(p.cards[0]); }, (p) => { p.cards[1].id = "c01"; }, (p) => { p.cards[0].id = "secretword"; }, (p) => { p.cards[0].steps = -1; }, (p) => { p.cards[0].flash = "8"; }, (p) => { p.cards[0].viewer = "yes"; }, (p) => { delete p.cards[0].viewer; },
    (p) => { p.cards[0].who = null; }, (p) => { p.cards[0].who = "a\nb"; }, (p) => { p.cards[0].tree.bytes = 60001; }, (p) => { p.cards[0].pics = Array(25).fill(p.cards[0].pics[0]); }, (p) => { p.cards[0].pics[0].bytes = 600001; }, (p) => { p.cards[0].pics[0].alt = ""; },
    // The same id with two sizes.
    (p) => { p.cards[3].pics[0].bytes += 1; }, (p) => { p.cards[0].pics.push({ id: p.css.id, bytes: p.css.bytes + 1 }); },
  ];
  for (const [i, wrong] of bad.entries()) {
    const p = clone(pack);
    wrong(p);
    const r = P.validateWrappedPack(p);
    assert.equal(r.ok, false, "case " + i);
    assert.equal(/secretword/i.test(r.message), false, "case " + i);
  }
  for (const v of [null, undefined, [], "x", 7]) assert.equal(P.validateWrappedPack(v).ok, false);
  const many = clone(pack);
  many.cards = Array.from({ length: 10 }, (_, c) => ({ ...pack.cards[0], id: "c" + String(c + 10), pics: Array.from({ length: 24 }, (__, k) => ({ id: idOf(Buffer.from(c + "." + k)), bytes: 9 })) }));
  assert.equal(P.validateWrappedPack(many).message, "too many assets");
  assert.equal(P.validateWrappedPack({ ...clone(pack), css: { id: other, bytes: 9 } }).ok, true);
});

test("wrappedFor: a look-only link gets the cards marked for it in the pack's order, and no viewer or who is ever sent", () => {
  const { pack } = makePack();
  const got = P.wrappedFor(pack, "viewer", "Nana");
  assert.deepEqual(got.cards.map((c) => c.id), ["c01", "c02", "c03"]);
  assert.deepEqual(P.wrappedFor(pack, "viewer", "Aron").cards.map((c) => c.id), ["c01", "c02", "c03"], "a look-only link named as a person gets no order of its own");
  for (const view of ["owner", "person", "viewer"]) {
    const m = P.wrappedFor(pack, view, "Mika");
    assert.deepEqual(Object.keys(m).sort(), ["cards", "css", "fonts", "label", "piece", "poster", "title", "v", "video"]);
    for (const c of m.cards) assert.deepEqual(Object.keys(c).sort(), ["flash", "id", "pics", "steps", "tree"]);
    assert.equal(/"who"|"viewer"/.test(JSON.stringify(m)), false);
  }
  for (const view of [null, undefined, "", "check", "shared"]) assert.equal(P.wrappedFor(pack, view, "Mika"), null);
  // Only the word true lets a card through to a look-only link.
  const odd = clone(pack);
  odd.cards[0].viewer = 1;
  assert.deepEqual(P.wrappedFor(odd, "viewer", "").cards.map((c) => c.tree.id), [pack.cards[1].tree.id, pack.cards[2].tree.id]);
});

test("wrappedFor: each person's own card takes the first of the own cards' places; the others keep their order", () => {
  const { pack } = makePack();
  const order = (name, view = "person") => P.wrappedFor(pack, view, name).cards.map((c) => c.id).join(" ");
  assert.equal(order("Mika", "owner"), "c01 c02 c03 c04 c05");
  assert.equal(order("Aron"), "c01 c03 c02 c04 c05");
  assert.equal(order("Tess"), "c01 c04 c02 c03 c05");
  assert.equal(order("Nobody"), "c01 c02 c03 c04 c05");
  assert.equal(order(""), "c01 c02 c03 c04 c05");
  assert.deepEqual(pack.cards.map((c) => c.id), ["c01", "c02", "c03", "c04", "c05"], "the pack itself is not moved");
});

test("a look-only link's cards are numbered by place: a hidden one in the middle leaves no gap to see", async () => {
  const made = makePack({ edit: (pack) => { pack.cards[1].viewer = false; } });
  const got = P.wrappedFor(made.pack, "viewer", "");
  assert.deepEqual(got.cards.map((c) => c.id), ["c01", "c02"]);
  assert.deepEqual(got.cards.map((c) => c.tree.id), [made.pack.cards[0].tree.id, made.pack.cards[2].tree.id]);
  assert.deepEqual(P.wrappedFor(made.pack, "person", "Tess").cards.map((c) => c.id), ["c01", "c04", "c02", "c03", "c05"], "a person's keep their own");
  assert.deepEqual(made.pack.cards.map((c) => c.id), ["c01", "c02", "c03", "c04", "c05"]);
  const m = (await world("all", { pack: made }).as("viewer", "wrapped", {})).data;
  assert.deepEqual(m.cards.map((c) => c.id), ["c01", "c02"]);
});

test("wrappedAllowed: a look-only link may ask for no tree or picture that only a hidden card has", () => {
  const { pack, shared, only } = makePack();
  const viewer = P.wrappedAllowed(pack, "viewer");
  const person = P.wrappedAllowed(pack, "person");
  const tree = (id) => pack.cards.find((c) => c.id === id).tree.id;
  assert.equal(viewer[tree("c04")], undefined);
  assert.equal(viewer[tree("c05")], undefined);
  assert.equal(viewer[only.id], undefined);
  assert.equal(viewer[shared.id], true, "a picture a shown card has too");
  for (const id of [pack.video.id, pack.css.id, pack.fonts[0].id, tree("c01")]) assert.equal(viewer[id], true);
  for (const a of P.wrappedAssets(pack)) assert.equal(person[a.id], true);
  assert.deepEqual(Object.keys(P.wrappedAllowed(pack, null)), []);
});

test("a Packs row and back: the pack, its poster and where each piece is; a changed cell reads as nothing", () => {
  const { pack } = makePack();
  const at = {};
  P.wrappedAssets(pack).forEach((a, i) => { at[a.id] = [[1, i + 2, P.wrappedPartChars(a.bytes)[0]]]; });
  const row = P.wrappedPackRow(pack, at, "2037-12-12T04:00:00.000Z");
  assert.equal(row.length, 11);
  assert.ok(row.slice(2, 8).every((c) => c === "" || (c[0] === "~" && c.length <= 45000)));
  assert.equal(row.slice(2, 8).join("").includes(pack.poster.data), false);
  const back = P.wrappedPackFrom(row, pack.v);
  assert.deepEqual(back.pack, pack);
  assert.deepEqual(back.at, at);
  assert.equal(P.wrappedPackFrom(row, "0".repeat(12)), null);
  assert.equal(P.wrappedPackFrom(null, pack.v), null);
  assert.equal(P.wrappedPackFrom(row.map((c, i) => (i === 2 ? c.slice(0, -5) : c)), pack.v), null);
  assert.equal(P.wrappedPackFrom(row.map((c, i) => (i === 8 ? "" : c)), pack.v), null);
  const lost = clone(at);
  delete lost[pack.css.id];
  assert.equal(P.wrappedPackFrom(P.wrappedPackRow(pack, lost, ""), pack.v), null);
  const long = clone(pack);
  long.cards = Array.from({ length: 400 }, () => pack.cards[0]);
  long.label = "x".repeat(300000);
  assert.equal(P.wrappedPackRow(long, at, ""), null, "too long for its cells");
});

test("wrappedCssFault: every banned word, in any case, wherever it stands; the length", () => {
  assert.equal(P.wrappedCssFault(":host{--d:.08s}@media (max-width:400px){.fact{color:#111}}@keyframes rise{to{opacity:1}}"), "");
  assert.equal(P.WRAPPED_CSS_BANNED_.length, 15);
  for (const word of ["url(", "@import", "@font-face", "@namespace", "@charset", "expression(", "image-set(", "image(", "element(", "src(", "\\", "<", "javascript:", "-moz-binding", "behavior:"]) {
    for (const text of [word, ".a{b:" + word.toUpperCase() + "}", "@media print{.a{x:" + word + "x)}}", "/* " + word + " */"]) assert.notEqual(P.wrappedCssFault(text), "", text);
  }
  assert.notEqual(P.wrappedCssFault("a".repeat(200001)), "");
  assert.notEqual(P.wrappedCssFault(null), "");
});

test("wrappedTreeFault: the allowlist, the limits, and never a word of the tree in the reason", () => {
  const pic = "0f3c9a1e5b7d2c4e8a6f0b1d3e5c7a9b";
  const good = { c: "card k-two", a: { steps: "1", keephero: "", burst: pic + "," + pic }, k: [
    { t: "div", c: "ph", a: { hero: "" }, k: [{ t: "img", pic, alt: "A red door", s: { "object-position": "40% 50%" } }] },
    { t: "p", c: "fact rise", s: { "--d": ".08s" }, k: ["paper ", { t: "b", k: ["cranes"] }, { t: "br" }, "folded"] }, { t: "button", a: { act: "again" }, k: ["Again"] }] };
  assert.equal(P.wrappedTreeFault(good, [pic]), "");
  const child = (o) => ({ c: "card", k: [o] });
  let deep = "x";
  for (let i = 0; i < 12; i++) deep = { t: "div", k: [deep] };
  const bad = [
    null, "secretword", [], { t: "section" }, { t: "div" }, child(null), child(7), child([]), child({}), child({ t: "script", k: ["secretword"] }), child({ t: "a" }), child({ t: "svg" }), child({ t: "IMG", pic }), child({ t: "iframe" }), child({ t: "style" }), child({ t: "section" }),
    child({ t: "p", href: "secretword" }), child({ t: "p", onclick: "x" }), child({ t: "p", html: "<b>" }), child({ t: "p", c: "a\"b" }), child({ t: "p", c: "a".repeat(121) }), child({ t: "p", c: 4 }),
    child({ t: "p", a: { onclick: "x" } }), child({ t: "p", a: { step: "1" } }), child({ t: "p", a: { who: "secretword" } }), child({ t: "p", a: { count: 5 } }), child({ t: "p", a: { count: "1".repeat(401) } }), child({ t: "p", a: "x" }), child({ t: "p", a: { burst: "secretword" } }), child({ t: "p", a: { burst: pic + "," } }),
    child({ t: "p", s: { color: "red" } }), child({ t: "p", s: { "--D": "1" } }), child({ t: "p", s: { "--d": "url(x)" } }), child({ t: "p", s: { "--d": "" } }), child({ t: "p", s: { "--d": "a;b" } }), child({ t: "p", s: { "--d": 1 } }), child({ t: "p", s: { "--abcdefghijklmnopq": "1" } }), child({ t: "p", s: [] }),
    child({ t: "img" }), child({ t: "img", pic: "e".repeat(32) }), child({ t: "img", pic: "https://example.test/x.jpg" }), child({ t: "img", pic, alt: 4 }), child({ t: "img", pic, k: ["x"] }), child({ t: "p", pic }), child({ t: "p", alt: "x" }), child({ t: "p", k: "secretword" }), child({ t: "br", k: ["x"] }),
    child("x".repeat(2001)), child(deep), { k: Array(601).fill("x") }, JSON.parse('{"k":[{"t":"p","__proto__":{}}]}'), JSON.parse('{"k":[{"t":"p","a":{"__proto__":"x"}}]}'),
  ];
  for (const [i, tree] of bad.entries()) {
    const said = P.wrappedTreeFault(tree, [pic]);
    assert.notEqual(said, "", "case " + i);
    assert.equal(/secretword/.test(said), false, "case " + i);
  }
  let ok = "x";
  for (let i = 0; i < 11; i++) ok = { t: "div", k: [ok] };
  assert.equal(P.wrappedTreeFault(child(ok), []), "", "twelve levels");
});

test("wrappedTreeFault: an attribute that is read as a number is a plain one, in a sane range", () => {
  const on = (a) => P.wrappedTreeFault({ c: "card", k: [{ t: "p", a }] }, []);
  const good = { steps: ["0", "7", "40", ""], flash: ["8", "40", ""], i: ["0", "12", "40", ""], late: ["1", "40", ""], dec: ["0", "3", ""], count: ["0", "7", "123456789", "3120.5", "0.25", "-4", "-0.5", "40."], from: ["0", "123456789.5", "-12", "-3.5", ""] };
  const minus = ["-", "--1", "- 1", "1-", "-1234567890", "-.5", "\u22121"];
  const never = ["+1", " 1", "1 ", "1e3", "0x10", "Infinity", "NaN", "1,000", "\u0661", "one"];
  const bad = { steps: ["41", "1.5", "007", "-1", ...minus, ...never], flash: ["41", "2.5", "-1", ...minus, ...never], i: ["41", "0.5", "-1", ...minus, ...never], late: ["41", "-1", ...minus, ...never], dec: ["4", "10", "1.0", "-1", ...minus, ...never], count: ["", "1234567890", "1.1234567", ".5", "1.2.3", ...minus, ...never], from: ["1234567890", "x", ...minus, ...never] };
  for (const [name, list] of Object.entries(good)) for (const v of list) assert.equal(on({ [name]: v }), v === "40." ? "a number" : "", name + " " + v);
  for (const [name, list] of Object.entries(bad)) for (const v of list) assert.equal(on({ [name]: v }), "a number", name + " " + v);
  // The others are not numbers.
  assert.equal(on({ hero: "", keephero: "", break: "", pick: "a", act: "again" }), "");
  const { pack } = makePack();
  for (const [key, n, ok] of [["steps", 40, true], ["steps", 41, false], ["flash", 40, true], ["flash", 41, false]]) assert.equal(P.validateWrappedPack({ ...pack, cards: [{ ...pack.cards[0], [key]: n }] }).ok, ok, key + n);
});

test("wrappedTreeFault: the attributes for things to do, by their exact names and with nothing in them but what they need", () => {
  const on = (a) => P.wrappedTreeFault({ c: "card", k: [{ t: "p", a }] }, []);
  const good = [{ slide: "", on: "0", to: "1", dir: "left" }, { scrub: "", stops: "12" }, { scrub: "step", stops: "3" }, { s: "11" }, { guess: "", on: "2", min: "0", max: "2500", unit: "10", start: "612", label: "Guess the cranes" }, { "guess-out": "" }, { "guess-from": "", count: "9", from: "1", late: "3" }, { ask: "3", told: "5", right: "kite" }, { mark: "", label: "A hat" }, { "marked-count": "" }, { "last-if-marked": "" }, { part: "0.0,2.10", "part-told": "8.17,15.13" }, { tally: "" }, { "tally-right": "" }, { "tally-asked": "" }, { stay: "" }];
  for (const a of good) assert.equal(on(a), "", JSON.stringify(a));
  for (const name of ["slides", "Slide", "guessout", "guess_out", "guessOut", "asked", "parts", "part-tolds", "tally-", "marked", "last-if-mark", "stop", "clipfile", "onclick", "constructor"]) assert.equal(on({ [name]: "" }), "an attribute", name);
  const bad = [{ slide: "secretword" }, { on: "41" }, { on: "" }, { to: "-1" }, { dir: "up" }, { scrub: "steps" }, { stops: "1" }, { s: "a" }, { min: "0.5" }, { max: "1e9" }, { unit: "0" }, { start: "12345678901" }, { label: "" }, { label: "a\nb" }, { label: "x".repeat(121) }, { right: "secret word" }, { right: "x".repeat(21) }, { ask: "one" }, { told: "2 " }, { part: "1" }, { part: "1,2,3" }, { "part-told": "2,b" }, { part: "url(x)" }, { mark: "1" }, { tally: "x" }, { stay: "2" }];
  for (const a of bad) assert.equal(on(a), "what an attribute says", JSON.stringify(a).slice(0, 60));
});

test("wrappedTextOf: the text of the styles and the trees, not of anything else", () => {
  const text = "paper cranes, 折り鶴, \u{1F6A2} ’".repeat(4000);
  assert.equal(P.wrappedTextOf(Buffer.from(text).toString("base64")), text);
  for (const s of ["", "abc", "!!!!", null, Buffer.from([0xff, 0xd8, 0xff]).toString("base64")]) assert.equal(P.wrappedTextOf(s), null);
});

// ---------- migrate ----------

const HALF_HOUR = 30 * 60000;
const AT = "2037-12-12T04:00:00.000Z";
// A fake with this seed; time for the minute's budget stands still unless a test moves it.
function fakeWith(wrapped, seed = {}) {
  let made = null; // the clock is asked while the fake is being made
  const fake = createFakeBackend({ ...PLAN, ...seed, ...(wrapped ? { wrapped } : {}) }, { clock: () => new Date(Date.parse(AT) + (made ? made.ms - 1e12 : 0)).toISOString() });
  made = fake;
  fake.ms = 1e12;
  fake.world.clockMs_ = () => fake.ms;
  return fake;
}

test("migrate makes the nine books and tests them once at full size; the switch is not touched; again, nothing is written", async () => {
  const fake = fakeWith();
  const r = await fake({ key: fake.CHECK_KEY, action: "migrate" });
  assert.equal(r.ok, true);
  assert.match(r.data.wrapped, /^ready, write \d+, read \d+$/);
  const books = fake.wrappedBooks();
  assert.equal(books.length, 9);
  assert.equal(new Set(books).size, 9);
  assert.deepEqual(books.map((b) => Object.keys(fake.sheets.books[b].tabs).join(" ")), ["Packs Pieces Probe", ...Array(8).fill("Data")]);
  assert.ok(books.every((b, i) => fake.sheets.books[b].formats.length === (i === 0 ? 3 : 1)), "every tab made plain text");
  for (const p of ["WRAPPED", "WRAPPED_LIVE", "WRAPPED_PREV"]) assert.equal(p in fake.props, false, p);
  assert.ok(books.every((b) => !JSON.stringify(r).includes(b)), "the answer never carries an id");
  const probed = fake.sheets.calls.filter((c) => c.id === books[8]).map((c) => c.op);
  assert.deepEqual(probed, ["batchUpdate", "append", "batchGet", "clear"]);
  assert.ok(fake.sheets.books[books[8]].tabs.Data.slice(1).every((row) => row.every((c) => c === "")), "the test's row was cleared");
  fake.sheets.calls.length = 0;
  const again = await fake({ key: fake.CHECK_KEY, action: "migrate" });
  assert.equal(again.data.wrapped, "ready, already");
  assert.deepEqual(fake.sheets.calls.filter((c) => books.includes(c.id)).map((c) => c.op), ["batchGet"]);
  assert.deepEqual(again.data.added, []);
});

test("wrappedSetup_ never throws and says each failure; it carries on after a cut-short run; a failed test runs again next time", () => {
  const run = (fails, props = {}) => {
    const fake = fakeWith();
    Object.assign(fake.props, props);
    fake.sheets.fails = fails;
    return { fake, said: fake.world.wrappedSetup_() };
  };
  assert.equal(run((op) => op === "create").said, "failed: create");
  assert.equal(run(null, { WRAPPED_BOOKS: "garbage" }).said, "failed: create");
  assert.equal(run((op) => op === "append").said, "failed: append");
  assert.equal(run((op, id, range) => op === "batchGet" && /^Data/.test(range)).said, "failed: read");
  assert.equal(run((op) => op === "clear").said, "failed: clear");
  // A cell that comes back changed (a "=" taken as a formula).
  const changed = fakeWith();
  const get = changed.sheets.api.Spreadsheets.Values.batchGet;
  changed.sheets.api.Spreadsheets.Values.batchGet = (id, opts) => {
    const res = get(id, opts);
    if (/^Data/.test(opts.ranges[0])) res.valueRanges[0].values[0][3] = "#ERROR!";
    return res;
  };
  assert.equal(changed.world.wrappedSetup_(), "failed: read");
  changed.sheets.api.Spreadsheets.Values.batchGet = get;
  assert.match(changed.world.wrappedSetup_(), /^ready, write/, "tested again, since it had not passed");
  assert.equal(changed.world.wrappedSetup_(), "ready, already");
  // The fourth book failed: the next run carries on from the three it kept.
  const cut = fakeWith();
  let made = 0;
  cut.sheets.fails = (op) => op === "create" && ++made === 4;
  assert.equal(cut.world.wrappedSetup_(), "failed: create");
  const kept = cut.wrappedBooks();
  assert.equal(kept.length, 3);
  cut.sheets.fails = null;
  assert.match(cut.world.wrappedSetup_(), /^ready, write/);
  assert.equal(cut.wrappedBooks().length, 9);
  assert.deepEqual(cut.wrappedBooks().slice(0, 3), kept);
  // What went to the log says neither an id nor what Sheets said.
  assert.ok(cut.consoleLines.length > 0);
  assert.ok(cut.wrappedBooks().every((b) => !cut.consoleLines.join(" ").includes(b)));
});

test("a set-up that fails, or throws outright, never fails a migrate", async () => {
  const fake = fakeWith();
  fake.sheets.fails = () => true;
  const r = await fake({ key: fake.CHECK_KEY, action: "migrate" });
  assert.equal(r.ok, true);
  assert.equal(r.data.wrapped, "failed: create");
  const none = fakeWith();
  none.world.Sheets = undefined;
  const s = await none({ key: none.CHECK_KEY, action: "migrate" });
  assert.equal(s.ok, true);
  assert.equal(s.data.wrapped, "failed: create");
});

// ---------- who may get what (the matrix) ----------

const READS = ["wrapped", "wrappedPieces"];
const ADMIN = ["wrappedHave", "wrappedPut", "wrappedPublish", "wrappedSwitch", "wrappedStatus", "wrappedClean", "wrappedLive", "wrappedLockPut", "wrappedLockTurn", "wrappedLockGet", "wrappedLinks", "wrappedLink"];

// A fake with a pack up and the switch at sw; keys for everyone who could ask.
function world(sw, { pack: made = makePack(), seed, lock } = {}) {
  const fake = fakeWith({ switch: sw, pack: made.pack, assets: made.assets, lock }, seed);
  const keys = { Mika: fake.personKey("Mika"), Aron: fake.personKey("Aron"), Tess: fake.personKey("Tess"), viewer: fake.viewerKey("Nana"), shared: "test-key", check: fake.CHECK_KEY, none: "not-a-key" };
  // The connector's requests come in through its own path (Mcp.js), never with a key.
  const as = (who, action, args = {}) => (who === "claude" ? fake.claude(action, args) : fake({ key: keys[who], action, args }));
  return { fake, as, ...made };
}
const HOLDERS = ["Mika", "Aron", "Tess", "viewer", "shared", "check", "claude", "none"];
const OPEN = { off: [], owner: ["Mika"], all: ["Mika", "Aron", "Tess", "viewer"] };

test("the matrix: the switch by who asks; everywhere else, byte for byte what an unknown action gets, and load has no such key", async () => {
  for (const sw of ["off", "owner", "all", undefined, "ALL", "on"]) {
    const w = world(sw);
    const open = OPEN[sw] || [];
    for (const who of HOLDERS) {
      const at = sw + " " + who;
      const load = await w.as(who, "load");
      assert.equal(load.ok, who !== "none", at);
      const shown = load.ok ? load.data.trip.wrapped : undefined;
      if (open.includes(who)) assert.deepEqual(shown, { on: true, v: w.pack.v, label: w.pack.label, title: w.pack.title }, at);
      else {
        assert.equal(load.ok && "wrapped" in load.data.trip, false, at);
        assert.equal(/wrapped|FERRY/i.test(JSON.stringify(load)), false, at + ": no sign of it");
      }
      const unknown = JSON.stringify(await w.as(who, "noSuchThing"));
      // The live v, so an open door answers with no book read; a wrong v for the pieces.
      for (const [action, args] of [["wrapped", { v: w.pack.v }], ["wrappedPieces", { v: "0".repeat(12), want: [] }]]) {
        const r = await w.as(who, action, args);
        if (open.includes(who)) assert.equal(r.ok, true, at + " " + action);
        else assert.equal(JSON.stringify(r), unknown, at + " " + action);
        // Arguments that are not an object, too: the same answer as an unknown action's.
        if (!open.includes(who)) assert.equal(JSON.stringify(await w.as(who, action, "x")), JSON.stringify(await w.as(who, "noSuchThing", "x")), at + " " + action);
        if (!open.includes(who)) for (const odd of [{}, { v: 5 }, { want: "x" }, null]) assert.equal(JSON.stringify(await w.as(who, action, odd)), unknown, at + " " + action);
      }
    }
    assert.deepEqual(w.fake.sheets.calls, [], "none of this asked Sheets for anything");
  }
});

test("a pack that is not up: nobody gets it, whatever the switch says", async () => {
  for (const live of [undefined, "", "{", "[]", '{"v":"x"}']) {
    const w = world("all");
    if (live === undefined) delete w.fake.props.WRAPPED_LIVE;
    else w.fake.props.WRAPPED_LIVE = live;
    for (const who of ["Mika", "Aron", "viewer"]) {
      const load = await w.as(who, "load");
      assert.equal(load.ok, true);
      assert.equal("wrapped" in load.data.trip, false);
      const unknown = JSON.stringify(await w.as(who, "noSuchThing"));
      for (const a of READS) assert.equal(JSON.stringify(await w.as(who, a, { v: w.pack.v })), unknown);
    }
  }
});

test("every admin action is refused, as an unknown one is, to everyone but the owner, whatever the switch says", async () => {
  for (const sw of ["off", "all"]) {
    const w = world(sw);
    const before = JSON.stringify([w.fake.props, w.fake.sheets.books]);
    for (const who of HOLDERS.filter((h) => h !== "Mika")) {
      const unknown = JSON.stringify(await w.as(who, "noSuchThing"));
      for (const a of ADMIN) for (const args of [{}, { to: "owner" }, { v: w.pack.v }, { pack: w.pack }, { ids: [w.pack.css.id] }]) assert.equal(JSON.stringify(await w.as(who, a, args)), unknown, who + " " + a);
    }
    assert.equal(JSON.stringify([w.fake.props, w.fake.sheets.books]), before, "nothing was written");
  }
});

test("the second lock alone: wrappedAction_ refuses every holder that is not a person or a look-only link", () => {
  const w = world("all");
  const people = w.fake.world.peopleRows_();
  for (const holder of [null, undefined, {}, { kind: "shared" }, { kind: "check" }, { kind: "claude", name: "Mika" }, { kind: "toString" }]) {
    for (const a of [...READS, ...ADMIN]) {
      const r = w.fake.world.wrappedAction_(a, { v: w.pack.v }, holder, { people });
      assert.deepEqual([r.ok, r.error, r.data], [false, "bad_input", undefined], JSON.stringify(holder) + " " + a);
    }
    assert.equal(w.fake.world.wrappedView_(holder, { people }), null);
  }
  assert.equal(w.fake.world.wrappedView_({ kind: "person", name: "Mika" }, { people }), "owner");
  assert.equal(w.fake.world.wrappedView_({ kind: "person", name: "Mika" }, null), "person", "People not read: never the owner");
  assert.equal(w.fake.world.wrappedView_({ kind: "viewer", name: "Mika" }, { people }), "viewer");
});

test("the owner is the first by order in People, never what the phone says or the first row", async () => {
  const w = world("owner", { seed: { people: { Mika: { order: 3 }, Aron: { order: 1 }, Tess: { order: 2 } } } });
  assert.equal((await w.as("Aron", "wrapped", { v: w.pack.v })).ok, true);
  assert.equal((await w.as("Mika", "wrapped", { v: w.pack.v })).ok, false);
  const key = w.fake.personKey("Tess");
  const r = await w.fake({ key, actor: "Aron", action: "wrapped", args: { v: w.pack.v } });
  assert.equal(r.ok, false);
});

test("load: the switch and the pack come in its one read of the properties; a broken section never breaks it", async () => {
  const w = world("all");
  for (const [who, n] of [["Mika", 1], ["viewer", 1]]) {
    w.fake.propReads.length = 0;
    await w.as(who, "load");
    const reads = w.fake.propReads.filter((k) => /WRAPPED/.test(k));
    assert.equal(reads.length, n, who);
    assert.ok(reads[0].split("+").includes("REV") && reads[0].split("+").includes("WRAPPED") && reads[0].split("+").includes("WRAPPED_LIVE"), who);
  }
  for (const [name, f] of [["wrappedLiveFrom", () => { throw new Error("boom"); }], ["wrappedOpen", null], ["wrappedSwitch", undefined]]) {
    const b = world("all");
    b.fake.world[name] = f;
    for (const who of ["Mika", "viewer"]) {
      const load = await b.as(who, "load");
      assert.equal(load.ok, true, name);
      assert.equal("wrapped" in load.data.trip, false, name);
      const unknown = JSON.stringify(await b.as(who, "noSuchThing"));
      assert.equal(JSON.stringify(await b.as(who, "wrapped", {})), unknown, name);
    }
  }
  for (const props of [{ WRAPPED_BOOKS: "garbage" }, { WRAPPED_BOOKS: undefined }, { WRAPPED_PREV: "{" }]) {
    const b = world("all");
    Object.assign(b.fake.props, props);
    assert.equal((await b.as("Aron", "load")).ok, true);
  }
});

// ---------- wrapped and wrappedPieces ----------

const treeOf = (w, id) => w.pack.cards.find((c) => c.id === id).tree.id;
// The answer without what says how to ask for the pieces.
const listOnly = ({ most, books, ...list }) => list;
const bytesOf = (parts) => Object.fromEntries(parts.map(([id, n, data]) => [id + ":" + n, Buffer.from(data, "base64")]));

test("wrapped: each link its own cards in its own order; one Sheets read for all of them; the same v again, none", async () => {
  const w = world("all");
  const cards = async (who) => (await w.as(who, "wrapped", {})).data.cards.map((c) => c.id).join(" ");
  assert.equal(await cards("Mika"), "c01 c02 c03 c04 c05");
  assert.equal(await cards("Aron"), "c01 c03 c02 c04 c05");
  assert.equal(await cards("Tess"), "c01 c04 c02 c03 c05");
  assert.equal(await cards("viewer"), "c01 c02 c03", "the bars will show three");
  assert.deepEqual(w.fake.sheets.calls.map((c) => c.op), ["batchGet"]);
  const r = await w.as("viewer", "wrapped", { v: "0".repeat(12) });
  assert.deepEqual(listOnly(r.data), clone(P.wrappedFor(w.pack, "viewer", "")));
  assert.equal(/"who"|"viewer"/.test(JSON.stringify(r)), false);
  for (const id of [treeOf(w, "c04"), treeOf(w, "c05"), w.only.id]) assert.equal(JSON.stringify(r).includes(id), false, "a hidden card leaves no trace");
  w.fake.sheets.calls.length = 0;
  assert.deepEqual((await w.as("viewer", "wrapped", { v: w.pack.v })).data, { v: w.pack.v, same: true });
  assert.equal(w.fake.sheets.calls.length, 0);
});

test("wrappedPieces: the bytes of what was asked, in order, up to four full pieces' worth a request", async () => {
  const w = world("all", { pack: makePack({ videoBytes: 4 * 810000 + 100 }) });
  const vid = w.pack.video.id;
  const css = w.pack.css.id;
  const r = await w.as("viewer", "wrappedPieces", { v: w.pack.v, want: [[css, 0], [w.pack.fonts[0].id, 0], [treeOf(w, "c01"), 0], [vid, 4], [css, 0]] });
  assert.deepEqual(r.data.parts.map((p) => p[0]), [css, w.pack.fonts[0].id, treeOf(w, "c01"), vid]);
  const got = bytesOf(r.data.parts);
  assert.ok(got[css + ":0"].equals(w.assets[css]));
  assert.equal(got[vid + ":4"].length, 100);
  // Four full pieces; what comes after them waits for the next request, a small one too. One is enough for a phone that asks for one.
  const full = await w.as("Aron", "wrappedPieces", { v: w.pack.v, want: [[vid, 0], [vid, 1], [vid, 2], [vid, 3], [css, 0]] });
  assert.deepEqual(full.data, { v: w.pack.v, parts: full.data.parts });
  assert.deepEqual(full.data.parts.map((p) => [p[0], p[1], p[2].length]), [0, 1, 2, 3].map((n) => [vid, n, L.pieceChars]));
  assert.equal(4 * L.pieceChars, L.answerChars);
  const next = await w.as("Aron", "wrappedPieces", { v: w.pack.v, want: [[css, 0], [vid, 0], [vid, 1], [vid, 2], [vid, 3]] });
  assert.deepEqual(next.data.parts.map((p) => p[0]), [css, vid, vid, vid]);
  const whole = Buffer.concat([0, 1, 2, 3, 4].map((n) => Buffer.from(w.fake.sheets.books[w.fake.wrappedBooks()[1]].tabs.Data.find((row) => row[0] === vid + ":" + n).slice(1).join(""), "base64")));
  assert.equal(sha(whole).slice(0, 32), vid);
});

test("a look-only link is given no piece of a hidden card's tree or its only-there picture, and is not told why; a person is", async () => {
  const w = world("all");
  const hidden = [[treeOf(w, "c04"), 0], [treeOf(w, "c05"), 0], [w.only.id, 0]];
  // First a person, so the kept index is the one they were served from.
  const person = await w.as("Tess", "wrappedPieces", { v: w.pack.v, want: hidden });
  assert.deepEqual(person.data.parts.map((p) => p[0]), hidden.map((h) => h[0]));
  const viewer = await w.as("viewer", "wrappedPieces", { v: w.pack.v, want: hidden });
  assert.deepEqual(viewer.data, { v: w.pack.v, parts: [] });
  const none = await w.as("viewer", "wrappedPieces", { v: w.pack.v, want: [["f".repeat(32), 0], [w.pack.css.id, 7], ["x", 0], null, [w.pack.css.id], [w.pack.css.id, "0"], ["__proto__", 0]] });
  assert.equal(JSON.stringify(none.data), JSON.stringify(viewer.data), "as for an id that is not there");
  const mixed = await w.as("viewer", "wrappedPieces", { v: w.pack.v, want: [...hidden, [w.shared.id, 0]] });
  assert.deepEqual(mixed.data.parts.map((p) => p[0]), [w.shared.id], "a picture a shown card has too");
});

test("wrappedPieces: an old v is stale and gets nothing; a want that is no list, or too long, is refused", async () => {
  const w = world("all");
  const stale = await w.as("viewer", "wrappedPieces", { v: "0".repeat(12), want: [[treeOf(w, "c05"), 0], [w.pack.css.id, 0]] });
  assert.deepEqual(stale.data, { v: w.pack.v, stale: true, parts: [] });
  assert.equal(w.fake.sheets.calls.length, 0);
  for (const want of [undefined, "x", {}, Array(25).fill([w.pack.css.id, 0])]) {
    const r = await w.as("Aron", "wrappedPieces", { v: w.pack.v, want });
    assert.deepEqual([r.ok, r.error], [false, "bad_input"]);
  }
  assert.deepEqual((await w.as("Aron", "wrappedPieces", { v: w.pack.v, want: [] })).data.parts, []);
});

test("the pack's index is read once and then kept, whoever asks; a kept one from another row is not used", async () => {
  const w = world("all");
  noPieces(w);
  const ask = (who) => w.as(who, "wrappedPieces", { v: w.pack.v, want: [[w.pack.css.id, 0]] });
  await ask("Aron");
  assert.deepEqual(w.fake.sheets.calls.map((c) => c.range.split("!")[0]), ["Packs", "Data"]);
  await ask("viewer");
  await ask("Mika");
  assert.deepEqual(w.fake.sheets.calls.map((c) => c.range.split("!")[0]), ["Packs", "Data", "Data", "Data"]);
  const key = "wrap_ix_" + w.pack.v;
  assert.equal(w.fake.cache[key].includes(w.pack.poster.data), false);
  w.fake.cache[key] = JSON.stringify({ ...JSON.parse(w.fake.cache[key]), row: 99 });
  assert.equal((await ask("Aron")).data.parts.length, 1);
  assert.equal(w.fake.sheets.calls.filter((c) => /^Packs/.test(c.range)).length, 2);
  w.fake.cache[key] = "{";
  assert.equal((await ask("Aron")).data.parts.length, 1);
  // A cache that will not keep it (too big): read each time, still served.
  const c = world("all");
  c.fake.world.cachePut_ = () => { throw new Error("Argument too large: value"); };
  for (let i = 0; i < 2; i++) assert.equal((await c.as("Aron", "wrappedPieces", { v: c.pack.v, want: [[c.pack.css.id, 0]] })).data.parts.length, 1);
});

// ---------- pieces kept in the script cache ----------

// Nothing of a pack is ever in the cache but its index; the minute's count is.
function noPieces(w) {
  const get = w.fake.world.cacheGetAll_;
  w.fake.world.cacheGetAll_ = (keys) => (keys.some((k) => /^wrap_[pl]_/.test(k)) ? {} : get(keys));
}

const keptKeys = (w, v = w.pack.v) => Object.keys(w.fake.cache).filter((k) => k.startsWith("wrap_p_" + v + "_"));
// Every piece this holder may have, one request after another -> { answers, calls: the Sheets requests it took }.
async function getAll(w, who) {
  const from = w.fake.sheets.calls.length;
  const answers = [];
  for (const id of Object.keys(w.assets)) {
    for (let n = 0; n < Math.ceil(w.assets[id].length / 810000); n++) {
      const r = await w.as(who, "wrappedPieces", { v: w.pack.v, want: [[id, n]] });
      assert.equal(r.ok, true);
      answers.push(clone(r.data.parts));
    }
  }
  return { answers, calls: w.fake.sheets.calls.length - from };
}

test("wrappedKept: a piece's entries, the version in each; at most 400 a pack, counted in its own order, and none is over what an entry takes", () => {
  const a = "a".repeat(32);
  const b = "b".repeat(32);
  const kept = clone(P.wrappedKept({ [a]: [[1, 2, L.pieceChars], [1, 3, 8]], [b]: [[2, 2, L.keptChars + 1]] }, "0123456789ab"));
  assert.deepEqual(Object.keys(kept), [a + ":0", a + ":1", b + ":0"]);
  assert.deepEqual([kept[a + ":0"].length, kept[a + ":1"].length, kept[b + ":0"].length], [11, 1, 2]);
  assert.equal(kept[a + ":0"][10], "wrap_p_0123456789ab_" + a + "_0_10");
  assert.ok(L.keptChars + 64 < 100000);
  // A pack too long: the first 36 full pieces, then what still fits, and never more.
  const long = P.wrappedKept({ [a]: Array.from({ length: 60 }, (_, i) => [1, i + 2, L.pieceChars]), [b]: [[2, 2, 8]] }, "0123456789ab");
  assert.deepEqual([Object.keys(long).length, Object.values(long).flat().length, new Set(Object.values(long).flat()).size], [37, 397, 397]);
  assert.ok(long[a + ":35"] && !long[a + ":36"] && long[b + ":0"]);
});

test("the second phone's pieces cost no Sheets request, and are the same to the last character", async () => {
  const w = world("all", { pack: makePack({ videoBytes: 1000100 }) });
  const first = await getAll(w, "Aron");
  assert.ok(first.calls > 5);
  assert.ok(keptKeys(w).length > 11);
  assert.ok(keptKeys(w).every((k) => w.fake.cache[k].length < 100000 && k.length <= 250));
  w.fake.ms += 60000;
  for (const who of ["Tess", "Mika"]) assert.deepEqual(await getAll(w, who), { answers: first.answers, calls: 0 });
  // Some kept, some not: only those cost anything, and the order asked is kept.
  const [css, font] = [w.pack.css.id, w.pack.fonts[0].id];
  delete w.fake.cache["wrap_p_" + w.pack.v + "_" + css + "_0_0"];
  const from = w.fake.sheets.calls.length;
  const r = await w.as("viewer", "wrappedPieces", { v: w.pack.v, want: [[font, 0], [css, 0], [w.shared.id, 0]] });
  assert.deepEqual(r.data.parts.map((p) => p[0]), [font, css, w.shared.id]);
  assert.equal(w.fake.sheets.calls.length - from, 1);
});

test("the list with the video's first pieces, for a phone that asks for them: as wrappedPieces gives them; nothing is asked twice, and the list comes without them when they are not to be had", async () => {
  const w = world("all", { pack: makePack({ videoBytes: 4 * 810000 }) });
  const vid = w.pack.video.id;
  const { data } = await w.as("viewer", "wrapped", { lead: true });
  assert.deepEqual(data.parts.map((p) => [p[0], p[1]]), [0, 1].map((n) => [vid, n]));
  assert.equal(L.lead, 2);
  assert.deepEqual(clone(data.parts), clone((await w.as("Aron", "wrappedPieces", { v: w.pack.v, want: [[vid, 0], [vid, 1]] })).data.parts));
  assert.deepEqual(w.fake.sheets.calls.map((c) => c.range.split("!")[0]), ["Packs", "Data"], "the list once, the pieces in one request");
  const { parts, ...list } = data;
  assert.deepEqual(clone(list), clone((await w.as("viewer", "wrapped", {})).data), "without lead the list alone, as a phone from before it gets it");
  for (const lead of [false, 1, "true", null]) assert.equal("parts" in (await w.as("Aron", "wrapped", { lead })).data, false);
  assert.deepEqual((await w.as("Aron", "wrapped", { v: w.pack.v, lead: true })).data, { v: w.pack.v, same: true });
  // Closed to somebody: nothing, asked this way either.
  const shut = world("owner");
  for (const who of ["viewer", "Tess", "shared", "check", "claude"]) assert.equal(JSON.stringify(await shut.as(who, "wrapped", { lead: true })), JSON.stringify(await shut.as(who, "noSuchThing", { lead: true })), who);
  // A minute with room for the list and no more.
  const x = world("all");
  const minute = Math.floor(x.fake.ms / 60000);
  for (let i = 0; i < 29; i++) x.fake.world.cachePut_("wrap_m_" + minute + "_" + i, "1", 120);
  const less = (await x.as("Aron", "wrapped", { lead: true })).data;
  assert.deepEqual([less.cards.length, less.parts], [5, []]);
});

test("the list says how much an answer holds and which book each piece is in, of what this link may have and nothing else", async () => {
  const w = world("all");
  const { most, books } = (await w.as("viewer", "wrapped", {})).data;
  assert.equal(most, L.answerChars);
  assert.deepEqual(Object.keys(books).sort(), Object.keys(P.wrappedAllowed(w.pack, "viewer")).sort());
  for (const id of [treeOf(w, "c04"), treeOf(w, "c05"), w.only.id]) assert.equal(id in books, false);
  for (const [id, at] of Object.entries(books)) at.forEach((b, n) => assert.ok(w.fake.sheets.books[w.fake.wrappedBooks()[b]].tabs.Data.some((r) => r[0] === id + ":" + n), id));
});

test("some of an answer kept and the minute used up: what there is, with word that there is more; and of two books the first asked for first", async () => {
  const w = world("all", { pack: makePack({ videoBytes: 14 * 810000 }) }); // more than one book holds
  const vid = w.pack.video.id;
  const { books } = (await w.as("Aron", "wrapped", {})).data;
  const last = books[vid].length - 1;
  assert.notEqual(books[vid][0], books[vid][last]);
  const ask = (...want) => w.as("Aron", "wrappedPieces", { v: w.pack.v, want });
  await ask([vid, 0]);
  const minute = Math.floor(w.fake.ms / 60000);
  const leave = (n) => {
    Object.keys(w.fake.cache).filter((k) => k.startsWith("wrap_m_")).forEach((k) => delete w.fake.cache[k]);
    for (let i = 0; i < 30 - n; i++) w.fake.world.cachePut_("wrap_m_" + minute + "_" + i, "1", 120);
  };
  leave(0);
  assert.deepEqual(((d) => [d.parts.map((p) => p[1]), d.busy])((await ask([vid, 0], [vid, 1])).data), [[0], true]);
  assert.equal((await ask([vid, 1])).error, "busy");
  leave(1);
  assert.deepEqual(((d) => [d.parts.map((p) => p[1]), d.busy])((await ask([vid, last], [vid, 1])).data), [[last], true]);
});

test("the minute's count: requests that read it at the same moment take a place each, not the same one", () => {
  const names = Array.from({ length: 30 }, (_, i) => "m_" + i);
  assert.deepEqual(P.sheetsSlots(names, {}, 2, 0), ["m_0", "m_1"]);
  assert.deepEqual(P.sheetsSlots(names, { m_0: "1", m_2: "1" }, 2, 0), ["m_1", "m_3"]);
  assert.deepEqual(P.sheetsSlots(names, {}, 2, 0.97), ["m_29", "m_0"]);
  assert.deepEqual(P.sheetsSlots(names, Object.fromEntries(names.slice(1).map((k) => [k, "1"])), 1, 0.5), ["m_0"]);
});

// Several runs of sheetsTake_ side by side, as Apps Script has them: their calls to the cache come in any order between
// one another's. Each run is done again from its start with the answers it had, one call further each time.
function sideBySide(w, runs, chance) {
  const { world } = w.fake;
  const { cacheGetAll_: get, cachePutAll_: put, newPersonKey_: mark } = world;
  const had = Array.from({ length: runs }, () => ({ log: [], marks: [], said: null, over: false }));
  let one = null;
  let at = 0;
  const call = (fn) => (...a) => {
    const n = at++;
    if (n > one.log.length) return {};
    if (n === one.log.length) {
      one.log.push(clone(fn(...a) || {}));
      one.went = true;
    }
    return one.log[n];
  };
  const random = Math.random;
  try {
    Object.assign(world, { cacheGetAll_: call(get), cachePutAll_: call(put) });
    for (let left = had; left.length; left = had.filter((x) => !x.over)) {
      one = left[Math.floor(chance() * left.length)];
      let m = 0;
      world.newPersonKey_ = () => (one.marks[m] = one.marks[m++] || mark());
      let k = 0;
      world.__chance = () => (one.marks["c" + k] = one.marks["c" + k++] ?? chance());
      vm.runInContext("Math.random = __chance", world);
      at = 0;
      one.went = false;
      one.said = world.sheetsTake_("wrapped", 1);
      if (!one.went) one.over = true;
    }
  } finally {
    Object.assign(world, { cacheGetAll_: get, cachePutAll_: put, newPersonKey_: mark, __chance: random });
    vm.runInContext("Math.random = __chance", world);
  }
  return had.filter((x) => x.said).length;
}

test("the minute's count: fifteen runs side by side, with room for as many or for less: what they get past it by is well inside the fifteen left free", () => {
  let seed = 11;
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const room of [0, 1, 5, 15, 30]) {
    const over = [];
    for (let round = 0; round < 60; round++) {
      const w = world("all");
      const minute = Math.floor(w.fake.ms / 60000);
      for (let i = 0; i < 30 - room; i++) w.fake.world.cachePut_("wrap_m_" + minute + "_" + i, "1", 120);
      const through = sideBySide(w, 15, chance);
      if (room >= 15) assert.equal(through, 15, "nobody is refused for want of a place");
      const counted = Object.keys(w.fake.cache).filter((k) => k.startsWith("wrap_m_" + minute + "_")).length;
      assert.ok(counted <= 30);
      over.push(30 - room + through - 30);
    }
    assert.ok(Math.max(...over) <= 7, room + ": " + Math.max(...over));
    if (room === 0) assert.equal(Math.max(...over), 0);
  }
  // One after the other: exactly what there is.
  const w = world("all");
  assert.deepEqual([Array.from({ length: 40 }, () => w.fake.world.sheetsTake_("wrapped", 1)).filter(Boolean).length, w.fake.world.sheetsTake_("photos", 1)], [30, true]);
  // A cache that keeps nothing refuses nobody.
  const x = world("all");
  Object.assign(x.fake.world, { cacheGetAll_: () => ({}), cachePutAll_: () => {} });
  assert.equal(x.fake.world.sheetsTake_("wrapped", 3), true);
});

test("kept for six hours: what is up, its list too; put down it makes room at once, its index gone from the cache or not", async () => {
  assert.equal(L.keptS, 21600);
  for (const lost of [false, true]) {
    const w = world("all");
    await w.as("Aron", "wrapped", {});
    await getAll(w, "Tess");
    w.fake.ms += 5 * 3600000;
    const from = w.fake.sheets.calls.length;
    assert.equal((await w.as("Tess", "wrapped", {})).ok, true);
    const mine = () => Object.keys(w.fake.cache).filter((k) => /^wrap_[pl]_/.test(k));
    assert.ok(mine().some((k) => k.startsWith("wrap_l_")) && mine().length > 5);
    assert.equal(w.fake.sheets.calls.length, from, "the list is kept too");
    if (lost) delete w.fake.cache["wrap_ix_" + w.pack.v];
    assert.equal((await w.as("Mika", "wrappedSwitch", { to: "off" })).ok, true);
    assert.deepEqual(mine(), []);
  }
  // Even two packs' at once, should the first not have been cleared away, with their lists and the minutes' counts,
  // leave more than a hundred of the script cache's 1,000 to the rest of the app.
  assert.ok(2 * L.keptMax + 2 * (9 + 1) + 2 * 30 < 900);
  // The extra video is never kept.
  const [a, x] = ["a".repeat(32), "b".repeat(32)];
  const at = (n) => ({ [a]: Array.from({ length: 30 }, (_, i) => [1, i + 2, L.pieceChars]), [x]: Array.from({ length: n }, (_, i) => [2, i + 2, L.pieceChars]) });
  const kept = (n) => Object.keys(P.wrappedKept(at(n), "0123456789ab", { id: x })).filter((k) => k.startsWith(x)).length;
  assert.deepEqual([kept(1), kept(13)], [0, 0]);
});

test("another pack put up, or one before it again: what is kept of the one that was up goes, its index gone from the cache or not, in a minute whose requests that uses up", async () => {
  const w = world("all");
  const next = makePack({ salt: " two" });
  await getAll(w, "Tess");
  w.fake.ms += 60000;
  await upload(w, next);
  for (const [action, args, was] of [["wrappedPublish", { pack: next.pack }, w.pack.v], ["wrappedLive", { v: w.pack.v }, next.pack.v]]) {
    w.fake.ms += 60000;
    if (was !== w.pack.v) for (const [id, buf] of Object.entries(next.assets)) await w.as("Tess", "wrappedPieces", { v: was, want: P.wrappedPartChars(buf.length).map((_, n) => [id, n]) });
    assert.ok(keptKeys(w, was).length > 5, action);
    delete w.fake.cache["wrap_ix_" + was];
    w.fake.ms += 60000;
    // As many of the minute's requests as it takes, and one less: then it is refused, and nothing has changed.
    const minute = Math.floor(w.fake.ms / 60000);
    const from = w.fake.sheets.calls.length;
    const put = { ...w.fake.cache };
    const props = { ...w.fake.props };
    assert.equal((await w.as("Mika", action, args)).ok, true);
    const took = Object.keys(w.fake.cache).filter((k) => k.startsWith("wrap_m_" + minute)).length;
    assert.ok(w.fake.sheets.calls.length - from <= took);
    assert.deepEqual([keptKeys(w, was), Object.keys(w.fake.cache).filter((k) => k.startsWith("wrap_l_" + was))], [[], []], action);
    if (action === "wrappedLive") {
      Object.keys(w.fake.cache).forEach((k) => delete w.fake.cache[k]);
      Object.assign(w.fake.cache, put);
      Object.assign(w.fake.props, props);
      for (let i = 0; i < 30 - took + 1; i++) w.fake.world.cachePut_("wrap_m_" + minute + "_" + i, "1", 120);
      assert.equal((await w.as("Mika", action, args)).error, "busy");
      assert.ok(keptKeys(w, was).length > 5);
      delete w.fake.cache["wrap_m_" + minute + "_0"];
      assert.equal((await w.as("Mika", action, args)).ok, true);
      assert.deepEqual(keptKeys(w, was), []);
    }
  }
});

test("kept pieces: switched off, or open to the owner only, or a link that is refused, they are given to nobody it is closed to", async () => {
  const w = world("all");
  await getAll(w, "Tess");
  const want = { v: w.pack.v, want: [[w.pack.css.id, 0]] };
  const none = await w.as("Aron", "nosuchaction");
  // The property alone, as the owner types it: every entry is still there for its six hours, the list's too, and
  // nothing is given: the switch, the version and who asks are looked at before the cache is.
  let looked = 0;
  const { cacheGetAll_, cacheGet_ } = w.fake.world;
  const sees = (keys) => { looked += [].concat(keys).filter((k) => /^wrap_/.test(k)).length; };
  w.fake.world.cacheGetAll_ = (keys) => (sees(keys), cacheGetAll_(keys));
  w.fake.world.cacheGet_ = (key) => (sees(key), cacheGet_(key));
  for (const sw of ["off", "", "owner"]) {
    w.fake.props.WRAPPED = sw;
    for (const who of ["Aron", "viewer", "shared", "check", "claude", "none"]) {
      looked = 0;
      for (const args of [{}, { lead: true }, { v: w.pack.v }]) {
        const list = await w.as(who, "wrapped", args);
        assert.deepEqual([list.ok, "data" in list], [false, false], sw + " " + who);
      }
      assert.equal((await w.as(who, "wrappedPieces", want)).ok, false);
      assert.equal(looked, 0, "the cache is not even asked");
      const r = await w.as(who, "wrappedPieces", want);
      assert.deepEqual([r.ok, "data" in r], [false, false], sw + " " + who);
      if (who === "Aron") assert.deepEqual([r.error, r.message], [none.error, none.message]);
    }
    assert.equal((await w.as("Mika", "wrappedPieces", want)).ok, sw === "owner");
  }
  assert.ok(keptKeys(w).length > 5);
  // Open again: a link taken back is refused while its pieces are kept, the others are served.
  w.fake.props.WRAPPED = "all";
  assert.equal((await w.as("Aron", "wrappedPieces", want)).data.parts.length, 1);
  const from = w.fake.sheets.calls.length;
  const renewed = w.fake.personKey("Aron");
  const refused = await w.as("Aron", "wrappedPieces", want);
  assert.deepEqual([refused.ok, "data" in refused], [false, false]);
  assert.equal((await w.fake({ key: renewed, action: "wrappedPieces", args: want })).data.parts.length, 1);
  assert.equal(w.fake.sheets.calls.length, from);
  // Turned off through the action: what was kept is gone from the cache too.
  assert.equal((await w.as("Mika", "wrappedSwitch", { to: "off" })).ok, true);
  assert.equal(keptKeys(w).length, 0);
});

test("kept pieces: a look-only link is still given nothing of a hidden card, nor told that it is there", async () => {
  const w = world("all");
  await getAll(w, "Tess");
  const hidden = [[treeOf(w, "c04"), 0], [treeOf(w, "c05"), 0], [w.only.id, 0]];
  for (const [id] of hidden) assert.ok(keptKeys(w).some((k) => k.includes(id)), "kept");
  const from = w.fake.sheets.calls.length;
  assert.deepEqual((await w.as("viewer", "wrappedPieces", { v: w.pack.v, want: hidden })).data, { v: w.pack.v, parts: [] });
  const mixed = await w.as("viewer", "wrappedPieces", { v: w.pack.v, want: [...hidden, [w.shared.id, 0]] });
  assert.deepEqual(mixed.data.parts.map((p) => p[0]), [w.shared.id]);
  assert.equal(w.fake.sheets.calls.length, from);
});

test("kept pieces: another version up, the old one's are given to nobody and are gone; an entry of the old one left behind is never read", async () => {
  const w = world("all");
  await getAll(w, "Tess");
  const old = Object.fromEntries(keptKeys(w).map((k) => [k, w.fake.cache[k]]));
  const next = makePack({ salt: " two" });
  w.fake.ms += 60000;
  await upload(w, next);
  w.fake.ms += 60000;
  assert.equal((await w.as("Mika", "wrappedPublish", { pack: next.pack })).ok, true);
  assert.equal(keptKeys(w).length, 0);
  Object.assign(w.fake.cache, old); // one still on its way put them back
  w.fake.ms += 60000;
  const stale = await w.as("Tess", "wrappedPieces", { v: w.pack.v, want: [[w.pack.css.id, 0]] });
  assert.deepEqual(stale.data, { v: next.pack.v, stale: true, parts: [] });
  const r = await w.as("Tess", "wrappedPieces", { v: next.pack.v, want: [[next.pack.css.id, 0], [w.pack.css.id, 0]] });
  assert.deepEqual(clone(r.data.parts), [[next.pack.css.id, 0, next.assets[next.pack.css.id].toString("base64")]]);
  // Back to the first: its own again, and the second's gone.
  assert.equal((await w.as("Mika", "wrappedLive", { v: w.pack.v })).ok, true);
  assert.equal(keptKeys(w, next.pack.v).length, 0);
  assert.equal((await w.as("Tess", "wrappedPieces", { v: w.pack.v, want: [[w.pack.css.id, 0]] })).data.parts.length, 1);
});

test("kept pieces: an entry gone, cut, changed or of another piece: read from the book again, whole, and kept anew; a cache that fails changes nothing", async () => {
  // Bytes that never repeat, so that no two entries are alike.
  const bytes = Buffer.alloc(810000);
  for (let i = 0; i < bytes.length; i += 4) bytes.writeUInt32BE(i, i);
  const w = world("all", { pack: makePack({ edit: (pack, keep) => Object.assign(pack.video, keep(bytes)) }) });
  const vid = w.pack.video.id;
  const ask = () => w.as("Aron", "wrappedPieces", { v: w.pack.v, want: [[vid, 0]] });
  const right = clone((await ask()).data.parts);
  assert.equal(right[0][2].length, L.pieceChars);
  const key = (k) => "wrap_p_" + w.pack.v + "_" + vid + "_0_" + k;
  assert.ok(key(10) in w.fake.cache);
  const good = { ...w.fake.cache };
  const wrong = {
    "the first gone": () => { delete w.fake.cache[key(0)]; },
    "the last gone": () => { delete w.fake.cache[key(10)]; },
    "one cut": () => { w.fake.cache[key(4)] = good[key(4)].slice(0, -4); },
    "one character": () => { w.fake.cache[key(4)] = (good[key(4)][0] === "A" ? "B" : "A") + good[key(4)].slice(1); },
    "the print": () => { w.fake.cache[key(0)] = "0".repeat(64) + good[key(0)].slice(64); },
    "two swapped": () => { w.fake.cache[key(0)] = good[key(0)].slice(0, 64) + good[key(1)]; w.fake.cache[key(1)] = good[key(0)].slice(64); },
    "empty": () => { w.fake.cache[key(2)] = ""; },
  };
  for (const [name, harm] of Object.entries(wrong)) {
    w.fake.ms += 60000;
    harm();
    const from = w.fake.sheets.calls.length;
    const parts = clone((await ask()).data.parts);
    assert.ok(parts[0][2] === right[0][2], name);
    assert.equal(w.fake.sheets.calls.length - from, 1, name);
    assert.ok(Array.from({ length: 11 }, (_, k) => w.fake.cache[key(k)] === good[key(k)]).every(Boolean), name + ": kept anew");
    const again = w.fake.sheets.calls.length;
    await ask();
    assert.equal(w.fake.sheets.calls.length, again, name);
  }
  const gone = () => { throw new Error("cache"); };
  for (const name of ["cacheGetAll_", "cachePutAll_", "cacheDropAll_"]) {
    const x = world("all");
    x.fake.world[name] = gone;
    for (let i = 0; i < 2; i++) assert.equal((await x.as("Aron", "wrappedPieces", { v: x.pack.v, want: [[x.pack.css.id, 0]] })).data.parts.length, 1, name);
    assert.equal((await x.as("Mika", "wrappedSwitch", { to: "off" })).ok, true, name);
  }
});

test("a piece its book no longer has whole is not kept, and a busy minute still answers what is kept", async () => {
  const w = world("all");
  const css = w.pack.css.id;
  const row = w.fake.sheets.books[w.fake.wrappedBooks()[1]].tabs.Data.find((r) => r[0] === css + ":0");
  const cell = row[1];
  row[1] = cell.slice(0, -4);
  const ask = (id) => w.as("Aron", "wrappedPieces", { v: w.pack.v, want: [[id, 0]] });
  assert.deepEqual(clone((await ask(css)).data.parts), []);
  assert.equal(keptKeys(w).length, 0);
  row[1] = cell;
  assert.equal((await ask(css)).data.parts.length, 1);
  w.fake.sheets.fails = () => true;
  assert.equal((await ask(css)).data.parts.length, 1);
  assert.equal((await ask(w.shared.id)).error, "busy");
});

test("sheetsRoom: the section and the Photo Desk are 45 a minute together; 15 of them the section never gets, and the Photo Desk's own 30 stay its most", () => {
  const S = P.SHEETS_MINUTE;
  assert.deepEqual([S.all, S.photos, P.PHOTO_LIMITS.apiPerMinute], [45, 15, 30]);
  const most = (who, used) => {
    let n = 0;
    while (P.sheetsRoom(used, who, n + 1)) n++;
    return n;
  };
  // [the section's, the Photo Desk's] so far -> how many more the one and the other may make.
  for (const [w, p, section, photos] of [[0, 0, 30, 30], [30, 0, 0, 15], [30, 15, 0, 0], [20, 15, 10, 10], [0, 30, 15, 0], [15, 30, 0, 0], [10, 20, 15, 10], [29, 3, 1, 13], [0, 14, 30, 16]]) {
    assert.deepEqual([most("wrapped", { wrapped: w, photos: p }), most("photos", { wrapped: w, photos: p })], [section, photos], w + " and " + p);
  }
});

test("one count for the section and the Photo Desk, through the real actions: neither gets past what both have used, and the Photo Desk is never without", async () => {
  const both = () => world("all", { seed: { photoDesk: {} } });
  const count = (w) => w.fake.sheets.calls.length;
  // The section takes all it can: the Photo Desk still gets its 15, and not one more.
  const w = both();
  const open = (x) => {
    Object.keys(x.fake.cache).filter((k) => /^wrap_(ix|l)_/.test(k)).forEach((k) => delete x.fake.cache[k]); // so is each list
    return x.as("Aron", "wrapped", {});
  };
  const photos = (x) => {
    delete x.fake.cache.photo_index; // each look is a Sheets request
    return x.as("Tess", "photos");
  };
  const all = async (x, ask) => {
    const from = count(x);
    while ((await ask(x)).ok) assert.ok(count(x) - from < 60);
    const n = count(x) - from;
    assert.equal((await ask(x)).error, "busy");
    assert.equal(count(x) - from, n, "busy: not one more is made");
    return n;
  };
  assert.equal(await all(w, open), 30);
  assert.equal(await all(w, photos), 15);
  assert.equal(count(w), 45);
  // The trip is not part of it: read and written while both are told to wait.
  assert.equal((await w.as("Aron", "load")).ok, true);
  assert.equal((await w.as("Aron", "rev")).ok, true);
  assert.equal(count(w), 45);
  const dir = path.join(__dirname, "..", "backend");
  const asks = fs.readdirSync(dir).filter((f) => f.endsWith(".js") && fs.readFileSync(path.join(dir, f), "utf8").includes("sheetsTake_"));
  assert.deepEqual(asks.sort(), ["Photos.js", "Wrapped.js"], "nothing else asks the count for leave");
  // The next minute, the other way round.
  w.fake.ms += 60000;
  assert.equal(await all(w, photos), 30);
  assert.equal(await all(w, open), 15);
  // A clean needs 18 at once: not in a minute the Photo Desk has used most of, and nothing is touched.
  assert.equal((await w.as("Mika", "wrappedClean")).error, "busy");
  w.fake.ms += 60000;
  assert.equal((await w.as("Mika", "wrappedClean")).ok, true);
  // The count gone from the cache: it starts again, and nothing is refused.
  for (const k of Object.keys(w.fake.cache)) if (/^(wrap|photo)_m_/.test(k)) delete w.fake.cache[k];
  assert.equal((await open(w)).ok, true);
});

test("the minute's budget: the 31st Sheets read is busy and never made; the next minute it goes on; load is not held up", async () => {
  const w = world("all");
  noPieces(w);
  for (let i = 0; i < 30; i++) assert.equal((await w.as("Aron", "wrapped", {})).ok, true, "read " + (i + 1));
  assert.equal(w.fake.sheets.calls.length, 30);
  for (const [a, args] of [["wrapped", {}], ["wrappedPieces", { v: w.pack.v, want: [[w.pack.css.id, 0]] }]]) {
    const r = await w.as("viewer", a, args);
    assert.deepEqual([r.ok, r.error, r.message], [false, "busy", "Busy. Try again in a moment."]);
  }
  assert.equal(w.fake.sheets.calls.length, 30);
  assert.equal((await w.as("Aron", "load")).data.trip.wrapped.on, true);
  assert.equal((await w.as("Aron", "wrapped", { v: w.pack.v })).data.same, true);
  w.fake.ms += 60000;
  assert.equal((await w.as("viewer", "wrapped", {})).ok, true);
});

test("a Sheets error, or a pack's row that is not whole, is busy; the log has no id, no cell and nothing Sheets said", async () => {
  const w = world("all");
  const books = w.fake.wrappedBooks();
  const secret = w.pack.css.id;
  for (const said of ["Quota exceeded (429) for " + books[0], "Requested entity was not found: " + books[1], "Invalid value at 'data.values[0][1]' (LIST), \"paper cranes " + secret + "\"\n    at " + secret + " (x:1:1)"]) {
    w.fake.sheets.api.Spreadsheets.Values.batchGet = () => { throw new Error(said); };
    for (const [a, args] of [["wrapped", {}], ["wrappedPieces", { v: w.pack.v, want: [[secret, 0]] }]]) {
      const r = await w.as("Aron", a, args);
      assert.deepEqual([r.ok, r.error, r.message], [false, "busy", "Busy. Try again in a moment."]);
    }
  }
  const b = world("all");
  b.fake.sheets.books[b.fake.wrappedBooks()[0]].tabs.Packs[1][2] = '~{"pack":{"label":"paper cranes';
  assert.equal((await b.as("Aron", "wrapped", {})).error, "busy");
  delete b.fake.props.WRAPPED_BOOKS;
  assert.equal((await b.as("Aron", "wrapped", {})).error, "busy");
  const log = [...w.fake.consoleLines, ...b.fake.consoleLines].join("\n");
  assert.ok(log.length > 0);
  for (const word of [...books, secret, b.pack.css.id, "crane", "Invalid", "FERRY", "Ferry"]) assert.equal(log.includes(word), false, word);
});

test("a data row that is not that piece, or not whole, is left out of the answer", async () => {
  const w = world("all");
  const css = w.pack.css.id;
  const rows = w.fake.sheets.books[w.fake.wrappedBooks()[1]].tabs.Data;
  const row = rows.find((r) => r[0] === css + ":0");
  row[1] = row[1].slice(0, -4);
  const r = await w.as("Aron", "wrappedPieces", { v: w.pack.v, want: [[css, 0], [w.shared.id, 0]] });
  assert.deepEqual(r.data.parts.map((p) => p[0]), [w.shared.id]);
});

test("a look-only link's requests for the section are counted apart: five devices finish on one link, and load and rev never pay for them", async () => {
  const w = world("all");
  noPieces(w); // the worst there is: no piece is ever kept
  w.fake.ms = 1e12 - (1e12 % 600000); // the start of a ten-minute window, and all of it in one
  const start = w.fake.ms;
  // Each device: 30 pieces, one after the other, busy asked again after 5 s; and the app's own rev every 20 s.
  const devices = Array.from({ length: 5 }, () => ({ at: start, left: 30, rev: start }));
  const said = { ok: 0, busy: 0 };
  while (devices.some((d) => d.left)) {
    const d = devices.filter((x) => x.left).sort((a, b) => a.at - b.at)[0];
    w.fake.ms = Math.max(w.fake.ms, d.at);
    assert.ok(w.fake.ms - start < 600000, "all done in ten minutes");
    if (w.fake.ms >= d.rev) {
      assert.equal((await w.as("viewer", "rev")).ok, true);
      d.rev += 20000;
    }
    const r = await w.as("viewer", "wrappedPieces", { v: w.pack.v, want: [[w.pack.css.id, 0]] });
    if (r.ok) d.left--;
    else assert.deepEqual([r.error, r.message], ["busy", "Busy. Try again in a moment."], "never the link's own cap");
    said[r.ok ? "ok" : "busy"]++;
    d.at = w.fake.ms + (r.ok ? 500 : 5000);
  }
  assert.equal(said.ok, 150);
  assert.ok(said.ok + said.busy > 300, "more than load and rev may use between them");
  assert.equal((await w.as("viewer", "load")).ok, true);
  // It is a cap all the same, for these two actions only.
  let last = null;
  let n = said.ok + said.busy;
  for (; n < 2000; n++) {
    last = await w.as("viewer", n % 2 ? "wrapped" : "wrappedPieces", { v: w.pack.v, want: [] });
    if (!last.ok) break;
  }
  assert.deepEqual([n, last.error], [1800, "busy"]);
  assert.equal((await w.as("viewer", "rev")).ok, true);
  assert.equal((await w.as("viewer", "load")).ok, true);
  // And the other way round: a link that used up its load and rev still gets the section.
  const x = world("all");
  for (let i = 0; i < 300; i++) await x.as("viewer", "rev");
  assert.equal((await x.as("viewer", "rev")).error, "busy");
  assert.equal((await x.as("viewer", "wrapped", { v: x.pack.v })).ok, true);
});

test("the revision comes from the one properties read: REV is never asked for again", async () => {
  const w = world("all");
  for (const [who, action, args] of [["Aron", "wrapped", { v: w.pack.v }], ["viewer", "wrappedPieces", { v: w.pack.v, want: [] }], ["Mika", "wrappedStatus", {}]]) {
    w.fake.resetCalls();
    const read = w.fake.world.getProp_;
    const asked = [];
    w.fake.world.getProp_ = (name) => { asked.push(name); return read(name); };
    const r = await w.as(who, action, args);
    w.fake.world.getProp_ = read;
    assert.deepEqual([r.ok, r.rev], [true, Number(w.fake.props.REV)], action);
    assert.equal(asked.includes("REV"), false, action);
  }
});

test("the section's reads touch nothing of the trip: no lock, no rev moved, no Log row, no tab but People; the gate holds or fails one", async () => {
  const w = world("all");
  const before = JSON.stringify([w.fake.props, w.fake.tables]);
  for (const who of ["Mika", "Aron", "viewer"]) {
    w.fake.resetCalls();
    await w.as(who, "wrapped", {});
    await w.as(who, "wrappedPieces", { v: w.pack.v, want: [[w.pack.video.id, 0]] });
    const did = Object.keys(w.fake.calls);
    assert.deepEqual(did.filter((c) => /^(withLock_|appendObj_|setProp_|setProps_|updateWhere_|plannerTab_)$/.test(c)), []);
    assert.deepEqual(did.filter((c) => /^(readTable_|readTableOrNull_|columnValues_):/.test(c)), who === "viewer" ? [] : ["readTable_:People"]);
  }
  assert.equal(JSON.stringify([w.fake.props, w.fake.tables]), before);
  w.fake.wrappedGate = async () => "fail";
  await assert.rejects(w.as("Aron", "wrappedPieces", { v: w.pack.v, want: [] }));
  w.fake.wrappedGate = null;
  assert.equal((await w.as("Aron", "wrappedPieces", { v: w.pack.v, want: [] })).ok, true);
});

// ---------- the owner's actions ----------

const b64 = (buf) => buf.toString("base64");
const piecesOf = (buf, piece = L.pieceChars) => P.wrappedPartChars(buf.length, piece).map((len, n) => b64(buf).substr(n * piece, len));
// Uploads every asset of a pack as the tool does, a new minute for each request.
async function upload(w, made) {
  for (const { id } of P.wrappedAssets(made.pack)) {
    const parts = piecesOf(made.assets[id], made.pack.piece);
    for (const [n, data] of parts.entries()) {
      w.fake.ms += 60000;
      const r = await w.as("Mika", "wrappedPut", { id, n, of: parts.length, data });
      assert.deepEqual([r.ok, r.message, r.data], [true, undefined, { id, n }]);
    }
  }
  w.fake.ms += 60000;
}
// The books made, nothing up yet, the switch never set.
function empty() {
  const w = world("off");
  const fake = fakeWith({});
  const keys = { Mika: fake.personKey("Mika"), Aron: fake.personKey("Aron"), viewer: fake.viewerKey("Nana") };
  return { ...w, fake, as: (who, action, args = {}) => fake({ key: keys[who], action, args }) };
}
const tab = (w, book, name) => w.fake.sheets.books[w.fake.wrappedBooks()[book]].tabs[name];

test("an upload, a publish and the switch: then the owner's phone gets it, whole; nobody else does", async () => {
  const w = empty();
  const made = makePack({ videoBytes: 1620100 });
  const ids = P.wrappedAssets(made.pack).map((a) => a.id);
  assert.deepEqual((await w.as("Mika", "wrappedHave", { ids })).data, { have: [] });
  assert.deepEqual((await w.as("Mika", "wrappedStatus")).data, { switch: "off", live: "", prev: "", books: Array(8).fill({ rows: 0, chars: 0 }), ready: true, lock: "none" });
  await upload(w, made);
  assert.deepEqual((await w.as("Mika", "wrappedHave", { ids: [...ids, "f".repeat(32)] })).data, { have: ids });
  const said = await w.as("Mika", "wrappedPublish", { pack: made.pack });
  assert.deepEqual(said.data, { v: made.pack.v, cards: 5, viewerCards: 3, pieces: ids.length + 2 });
  assert.equal("WRAPPED" in w.fake.props, false, "a publish does not turn it on");
  assert.equal("wrapped" in (await w.as("Mika", "load")).data.trip, false);
  assert.deepEqual((await w.as("Mika", "wrappedSwitch", { to: "owner" })).data, { switch: "owner" });
  assert.equal((await w.as("Mika", "load")).data.trip.wrapped.v, made.pack.v);
  assert.equal("wrapped" in (await w.as("Aron", "load")).data.trip, false);
  w.fake.ms += 60000;
  const m = (await w.as("Mika", "wrapped", {})).data;
  assert.deepEqual(listOnly(m), clone(P.wrappedFor(made.pack, "owner", "Mika")));
  for (const { id, bytes } of P.wrappedAssets(made.pack)) {
    const got = [];
    for (let n = 0; n < P.wrappedPartChars(bytes).length; n++) {
      w.fake.ms += 60000;
      got.push(Buffer.from((await w.as("Mika", "wrappedPieces", { v: m.v, want: [[id, n]] })).data.parts[0][2], "base64"));
    }
    assert.equal(idOf(Buffer.concat(got)), id);
  }
  const st = (await w.as("Mika", "wrappedStatus")).data;
  assert.deepEqual([st.switch, st.live, st.prev, st.books.reduce((a, b) => a + b.rows, 0)], ["owner", made.pack.v, "", ids.length + 2]);
  assert.ok(w.fake.wrappedBooks().every((b) => !JSON.stringify(st).includes(b)));
});

test("wrappedSwitch: off and owner only; all is refused and the switch stays as it was", async () => {
  for (const sw of ["off", "owner", "all"]) {
    const w = world(sw);
    const r = await w.as("Mika", "wrappedSwitch", { to: "all" });
    assert.deepEqual([r.ok, r.error, r.message], [false, "bad_input", "That one is set by hand in Script Properties."]);
    for (const to of [undefined, null, "", "ALL", "all ", "on", ["all"], { toString: "all" }, 1]) assert.equal((await w.as("Mika", "wrappedSwitch", { to })).ok, false);
    assert.equal(w.fake.props.WRAPPED, sw);
    assert.equal((await w.as("Mika", "wrappedSwitch", { to: "off" })).ok, true);
    assert.equal(w.fake.props.WRAPPED, "off");
  }
});

test("structure: no backend file can set the switch to all: one line writes WRAPPED, and it writes owner or off", () => {
  const dir = path.join(__dirname, "..", "backend");
  const lines = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".js"))) {
    const src = fs.readFileSync(path.join(dir, f), "utf8").replace(/^\s*\/\/.*$/gm, "");
    for (const line of src.split("\n")) if (/(setProp_|setProperty|setProps_|setProperties|delProp_)\(/.test(line) && /WRAPPED\b(?!_)/.test(line)) lines.push(f + ": " + line.trim());
    // Nor under another name: a WRAPPED key in an object for setProps_.
    assert.equal(/\bWRAPPED\s*:/.test(src), false, f);
  }
  assert.deepEqual(lines, ['Wrapped.js: setProp_("WRAPPED", args.to === "owner" ? "owner" : "off");']);
});

test("wrappedPut refuses what is not a piece, stores the same piece once, and nothing it refuses is stored", async () => {
  const w = empty();
  const buf = Buffer.alloc(810000 + 30, 3);
  const id = idOf(buf);
  const [one, two] = piecesOf(buf);
  const good = { id, n: 0, of: 2, data: one };
  const bad = [{ id: "x" }, { id: id.toUpperCase().replace(/\d/g, "A") }, { id: undefined }, { n: -1 }, { n: 2 }, { n: "0" }, { n: 0.5 }, { of: 0 }, { of: 25 }, { of: "2" }, { data: "" }, { data: null }, { data: "!!!!" }, { data: "abc" },
    { data: one + "AAAA" }, { data: one.slice(0, -4) }, { data: two }, { data: one.slice(0, -4) + "AAA=" }];
  for (const over of bad) {
    const r = await w.as("Mika", "wrappedPut", { ...good, ...over });
    assert.deepEqual([r.ok, r.error], [false, "bad_input"], JSON.stringify(over).slice(0, 60));
  }
  assert.equal(w.fake.sheets.calls.length, 0);
  for (let i = 0; i < 2; i++) assert.deepEqual((await w.as("Mika", "wrappedPut", good)).data, { id, n: 0 });
  assert.equal(tab(w, 1, "Data").length, 2);
  assert.equal(tab(w, 0, "Pieces").length, 2);
  assert.deepEqual(tab(w, 0, "Pieces")[1].slice(0, 6), [id, 0, 2, L.pieceChars, 1, 2]);
  // One of its two pieces is not the whole asset.
  assert.deepEqual((await w.as("Mika", "wrappedHave", { ids: [id] })).data, { have: [] });
  w.fake.ms += 60000;
  await w.as("Mika", "wrappedPut", { id, n: 1, of: 2, data: two });
  assert.deepEqual((await w.as("Mika", "wrappedHave", { ids: [id] })).data, { have: [id] });
  for (const ids of [undefined, "x", ["x"], [5], Array(201).fill(id)]) assert.equal((await w.as("Mika", "wrappedHave", { ids })).error, "bad_input");
});

test("a pack may be cut in half pieces instead: both sizes beside each other, each whole by its own; the video as long either way", async () => {
  const half = 540000;
  assert.deepEqual(L.pieceSizes, [L.pieceChars, half]);
  assert.deepEqual(P.wrappedPartChars(810001, half), [half, half, 4]);
  assert.deepEqual([P.wrappedVideoPieces(L.pieceChars), P.wrappedVideoPieces(half)], [24, 48]);
  const cut = (piece, bytes = 1620100, salt = "") => makePack({ videoBytes: bytes, salt, edit: (p) => { p.piece = piece; } });
  for (const piece of [L.pieceChars, half]) {
    assert.equal(P.validateWrappedPack(cut(piece, 24 * 810000).pack).ok, true);
    assert.equal(P.validateWrappedPack(cut(piece, 24 * 810000 + 1).pack).ok, false);
  }
  for (const piece of [half - 1, 270000, 0, "540000", null, 2 * L.pieceChars]) assert.equal(P.validateWrappedPack(cut(piece).pack).message, "piece");
  const w = empty();
  const [whole, halves] = [cut(L.pieceChars), cut(half)];
  const ids = P.wrappedAssets(whole.pack).map((a) => a.id);
  await upload(w, whole);
  const vid = whole.pack.video.id;
  // The same assets: the small ones are there for both, the video only as it was cut.
  assert.deepEqual((await w.as("Mika", "wrappedHave", { ids })).data.have, ids);
  assert.deepEqual((await w.as("Mika", "wrappedHave", { ids, piece: half })).data.have, ids.filter((id) => id !== vid));
  assert.equal((await w.as("Mika", "wrappedHave", { ids, piece: 7 })).error, "bad_input");
  assert.match((await w.as("Mika", "wrappedPublish", { pack: halves.pack })).message, /not uploaded: 1/);
  const parts = piecesOf(whole.assets[vid], half);
  assert.equal(parts.length, 5);
  for (const [n, data] of parts.entries()) {
    w.fake.ms += 60000;
    assert.equal((await w.as("Mika", "wrappedPut", { id: vid, n, of: 5, data })).ok, true, String(n));
    if (n === 2) assert.equal((await w.as("Mika", "wrappedHave", { ids: [vid], piece: half })).data.have.length, 0, "not half of it");
  }
  w.fake.ms += 60000;
  assert.equal((await w.as("Mika", "wrappedPut", { id: vid, n: 0, of: 49, data: parts[0] })).error, "bad_input");
  for (const made of [whole, halves]) {
    w.fake.ms += 60000;
    assert.equal((await w.as("Mika", "wrappedPublish", { pack: made.pack })).ok, true);
    await w.as("Mika", "wrappedSwitch", { to: "owner" });
    w.fake.ms += 60000;
    const m = (await w.as("Mika", "wrapped", {})).data;
    assert.equal(m.piece, made.pack.piece);
    const got = [];
    for (let n = 0; n < P.wrappedPartChars(1620100, m.piece).length; n++) got.push((await w.as("Mika", "wrappedPieces", { v: m.v, want: [[vid, n]] })).data.parts[0][2]);
    assert.equal(idOf(Buffer.from(got.join(""), "base64")), vid);
    // An answer holds as much of either cut.
    assert.deepEqual([m.most, (await w.as("Mika", "wrappedPieces", { v: m.v, want: got.map((_, n) => [vid, n]) })).data.parts.length], [L.answerChars, got.length]);
  }
  // Both are kept (live and before it): clean takes neither cut; and back again.
  w.fake.ms += 60000;
  assert.deepEqual((await w.as("Mika", "wrappedClean")).data, { cleared: 0 });
  w.fake.ms += 60000;
  assert.equal((await w.as("Mika", "wrappedLive", { v: whole.pack.v })).ok, true);
  assert.equal((await world("owner", { pack: halves }).as("Mika", "wrappedPieces", { v: halves.pack.v, want: [[vid, 4]] })).data.parts[0][2], parts[4]);
});

// The shape of a real pack: 20 cards with small trees, 52 pictures of 60,000
// to 500,000 characters, styles, two fonts and a video of 18 full pieces.
function bigPack(video) {
  return makePack({ edit: (pack, keep) => {
    const pic = (i) => keep(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("picture " + i), Buffer.alloc(45000 + Math.round(i * 330000 / 51 / 3) * 3, i)]).subarray(0, 45000 + Math.round(i * 330000 / 51 / 3) * 3));
    const pics = Array.from({ length: 52 }, (_, i) => pic(i));
    pack.cards = Array.from({ length: 20 }, (_, i) => {
      const mine = pics.filter((x, k) => k % 20 === i);
      const tree = { c: "card", k: [...mine.map((x) => ({ t: "img", pic: x.id, alt: "made up" })), "card " + i] };
      return { id: "c" + String(i + 1).padStart(2, "0"), steps: 0, flash: 0, tree: keep(Buffer.from(JSON.stringify(tree))), pics: mine, viewer: true, who: "" };
    });
    pack.fonts.push({ ...pack.fonts[0], ...keep(Buffer.alloc(60000, "another made-up font")) });
    pack.video = { ...keep(Buffer.alloc(18 * 810000, "video " + video)), secs: 76, w: 720, h: 1280 };
  } });
}
const FULL = "ZZZZ".repeat(L.pieceChars / 4);

test("room is counted in characters: a pack of a real shape and two more videos fit side by side; a full section says how full, and hurts nothing", async () => {
  const w = empty();
  const put = async (id, n, of, data) => {
    w.fake.ms += 60000;
    return w.as("Mika", "wrappedPut", { id, n, of, data });
  };
  const send = async (made) => {
    for (const { id } of P.wrappedAssets(made.pack)) {
      const parts = piecesOf(made.assets[id]);
      for (const [n, data] of parts.entries()) assert.deepEqual(await put(id, n, parts.length, data), { ok: true, data: { id, n }, rev: w.fake.props.REV * 1 });
    }
    w.fake.ms += 60000;
    assert.equal((await w.as("Mika", "wrappedPublish", { pack: made.pack })).ok, true);
    w.fake.ms += 60000;
  };
  const status = async () => clone((await w.as("Mika", "wrappedStatus")).data);
  const sum = (s) => s.books.reduce((a, b) => [a[0] + b.rows, a[1] + b.chars], [0, 0]);
  const packs = [bigPack("one"), bigPack("two"), bigPack("three")];
  const size = P.wrappedAssets(packs[0].pack).map((a) => P.wrappedPartChars(a.bytes)).flat();
  assert.equal(size.length, 18 + 20 + 52 + 1 + 2);
  await send(packs[0]);
  assert.deepEqual(sum(await status()), [93, size.reduce((a, b) => a + b, 0)]);
  await send(packs[1]);
  await send(packs[2]);
  let s = await status();
  assert.equal(sum(s)[0], 93 + 18 + 18);
  assert.deepEqual([s.live, s.prev], [packs[2].pack.v, packs[1].pack.v]);
  // Then full-size pieces until it is full.
  let i = 0;
  let said = null;
  for (; i < 104; i++) {
    said = await put(idOf(Buffer.from("filler " + i)), 0, 1, FULL);
    if (!said.ok) break;
  }
  s = await status();
  assert.ok(s.books.every((b) => b.chars <= L.bookChars && b.chars > L.bookChars - L.pieceChars && b.rows <= L.bookRows), JSON.stringify(s.books));
  const [rows, chars] = sum(s);
  assert.deepEqual([said.error, said.message], ["bad_input", "No room left for this piece: " + (chars / 1e6).toFixed(1) + " of 112.3 million characters and " + rows + " of 640 rows are taken. Finish this upload or give it up first, never clean in the middle of one: half an hour after its last piece, clean makes room."]);
  // Refused: nothing was written, what is up is whole, and one that is there already is still answered.
  const before = tab(w, 0, "Pieces").length;
  assert.equal((await put(idOf(Buffer.from("one more")), 0, 1, FULL)).ok, false);
  assert.equal(tab(w, 0, "Pieces").length, before);
  assert.equal(s.books.reduce((a, b, k) => a + tab(w, k + 1, "Data").length - 1, 0), rows);
  assert.equal((await put(idOf(Buffer.from("filler 0")), 0, 1, FULL)).ok, true);
  w.fake.ms += 60000;
  const ids = P.wrappedAssets(packs[2].pack).map((a) => a.id);
  assert.deepEqual((await w.as("Mika", "wrappedHave", { ids })).data.have, ids);
  // A small piece still goes in the space a full one could not use.
  assert.equal((await put(idOf(Buffer.from("small")), 0, 1, "QUJD")).ok, true);
  // clean: the first video and the filler go, the two packs kept stay whole, and there is room again.
  w.fake.ms += HALF_HOUR;
  assert.deepEqual((await w.as("Mika", "wrappedClean")).data, { cleared: 18 + i + 1 });
  w.fake.ms += 60000;
  assert.equal(sum(await status())[0], 93 + 18);
  assert.equal((await put(idOf(Buffer.from("one more")), 0, 1, FULL)).ok, true);
});

test("a put is not started when the minute has no room to finish it; cut short after its bytes, it is sent again", async () => {
  const w = empty();
  const args = { id: idOf(Buffer.from("one")), n: 0, of: 1, data: b64(Buffer.from("one")) };
  for (let i = 0; i < 28; i++) await w.as("Mika", "wrappedStatus");
  w.fake.sheets.calls.length = 0;
  assert.equal((await w.as("Mika", "wrappedPut", args)).error, "busy");
  assert.deepEqual(w.fake.sheets.calls, []);
  w.fake.ms += 60000;
  w.fake.sheets.fails = (op, id, range) => op === "append" && /^Pieces/.test(range);
  assert.equal((await w.as("Mika", "wrappedPut", args)).error, "busy");
  w.fake.sheets.fails = null;
  assert.equal((await w.as("Mika", "wrappedPut", args)).ok, true);
  assert.deepEqual(clone(tab(w, 0, "Pieces").slice(1).map((r) => [r[0], r[4], r[5]])), [[args.id, 1, 3]], "the first bytes are an orphan nothing points at");
});

test("wrappedPublish refuses a pack that is not whole or not right, says which, and what is up stays up", async () => {
  const w = world("owner");
  const was = w.fake.props.WRAPPED_LIVE;
  const refuse = async (made, words, name) => {
    w.fake.ms += 60000;
    const r = await w.as("Mika", "wrappedPublish", { pack: made && made.pack });
    assert.deepEqual([r.ok, r.error], [false, "bad_input"], name);
    assert.match(r.message, words, name);
    assert.equal(w.fake.props.WRAPPED_LIVE, was, name);
    assert.equal("WRAPPED_PREV" in w.fake.props, false, name);
    assert.equal(tab(w, 0, "Packs").length, 2, name);
  };
  await refuse(null, /its fields/, "no pack");
  await refuse(makePack({ edit: (p) => { p.more = 1; } }), /its fields/, "an unknown key");
  await refuse(makePack({ salt: "2" }), /not uploaded: \d+/, "nothing of it uploaded");
  // Whole but for one piece of the video.
  const part = makePack({ salt: "3", videoBytes: 810100 });
  await upload(w, part);
  const rows = tab(w, 0, "Pieces");
  const lost = rows.find((r) => r[0] === part.pack.video.id && r[1] === 1);
  lost[7] = "yes";
  await refuse(part, /not uploaded: 1/, "a missing piece");
  // Somebody who is not on the trip.
  const who = makePack({ salt: "4", edit: (p) => { p.cards[1].who = "Nobodyatall"; } });
  await upload(w, who);
  await refuse(who, /card 2: who/, "a who not in People");
  assert.equal(JSON.stringify(w.fake.consoleLines).includes("Nobodyatall"), false);
  // The styles and the trees are read back and checked, whatever the tool said.
  let salt = 10;
  for (const word of P.WRAPPED_CSS_BANNED_) {
    const css = makePack({ salt: String(salt++), edit: (p, keep) => { p.css = keep(Buffer.from(".fact{x:" + word.toUpperCase() + "}")); } });
    await upload(w, css);
    await refuse(css, /styles/, word);
    for (const r of rows.slice(1)) if (r[4] > 1) r[7] = "yes"; // room for the next one
  }
  const trees = [{ t: "script" }, { t: "p", href: "x" }, { t: "p", a: { onclick: "x" } }, { t: "p", s: { color: "red" } }, { t: "img", pic: "e".repeat(32) }, Array(700).fill("x"), "x".repeat(2001)];
  for (const [i, bad] of trees.entries()) {
    const t = makePack({ salt: "t" + i, edit: (p, keep) => { p.cards[2].tree = keep(Buffer.from(JSON.stringify({ c: "card", k: [].concat(bad) }))); } });
    await upload(w, t);
    await refuse(t, /card 3/, "tree " + i);
    for (const r of rows.slice(1)) if (r[4] > 1) r[7] = "yes";
  }
  const notJson = makePack({ salt: "nj", edit: (p, keep) => { p.cards[2].tree = keep(Buffer.from("{secretword")); } });
  await upload(w, notJson);
  await refuse(notJson, /card 3/, "not JSON");
  assert.equal(JSON.stringify(w.fake.consoleLines).includes("secretword"), false);
});

test("a second publish keeps the first to go back to; back and forward again; a pack that is not there, or not whole any more, is refused", async () => {
  const w = world("all");
  const second = makePack({ salt: "b" });
  await upload(w, second);
  assert.equal((await w.as("Mika", "wrappedPublish", { pack: second.pack })).ok, true);
  const now = async () => {
    w.fake.ms += 60000;
    const s = (await w.as("Mika", "wrappedStatus")).data;
    return [s.live, s.prev];
  };
  assert.deepEqual(await now(), [second.pack.v, w.pack.v]);
  assert.equal((await w.as("viewer", "load")).data.trip.wrapped.v, second.pack.v);
  // The same pack again changes nothing of what there is to go back to.
  assert.equal((await w.as("Mika", "wrappedPublish", { pack: second.pack })).ok, true);
  assert.deepEqual(await now(), [second.pack.v, w.pack.v]);
  assert.deepEqual((await w.as("Mika", "wrappedLive", { v: w.pack.v })).data, { v: w.pack.v });
  assert.deepEqual(await now(), [w.pack.v, second.pack.v]);
  assert.deepEqual((await w.as("viewer", "wrapped", {})).data.v, w.pack.v);
  assert.equal((await w.as("Mika", "wrappedLive", { v: second.pack.v })).ok, true);
  assert.deepEqual(await now(), [second.pack.v, w.pack.v]);
  for (const v of ["0".repeat(12), undefined, "x", 5]) assert.equal((await w.as("Mika", "wrappedLive", { v })).ok, false);
  tab(w, 0, "Pieces").find((r) => r[0] === w.pack.css.id)[7] = "yes";
  const gone = await w.as("Mika", "wrappedLive", { v: w.pack.v });
  assert.deepEqual([gone.ok, gone.error], [false, "not_found"]);
  assert.deepEqual(await now(), [second.pack.v, w.pack.v]);
});

test("wrappedClean clears what neither the live pack nor the one before names; every other piece keeps its row, and new ones still land right", async () => {
  const w = world("all");
  const put = async (text) => {
    const buf = Buffer.from(text);
    w.fake.ms += 60000;
    assert.equal((await w.as("Mika", "wrappedPut", { id: idOf(buf), n: 0, of: 1, data: b64(buf) })).ok, true);
    return idOf(buf);
  };
  const stray = await put("a stray piece");
  const second = makePack({ salt: "b" });
  await upload(w, second);
  await w.as("Mika", "wrappedPublish", { pack: second.pack });
  w.fake.ms += 60000;
  const keep = tab(w, 0, "Pieces").slice(1).filter((r) => r[0] !== stray).map((r) => r.slice());
  assert.deepEqual((await w.as("Mika", "wrappedClean")).data, { cleared: 1 });
  assert.deepEqual((await w.as("Mika", "wrappedHave", { ids: [stray] })).data, { have: [] });
  const cells = tab(w, 1, "Data").filter((r) => r[0] === "-");
  assert.deepEqual([cells.length, cells[0].slice(1).join("")], [1, ""], "its bytes are gone, its row stays");
  assert.equal(JSON.stringify(tab(w, 1, "Data")).includes(stray), false);
  assert.deepEqual(tab(w, 0, "Pieces").slice(1).filter((r) => r[7] === ""), keep);
  // The next append goes under the last row, never into (or above) an old one.
  const next = await put("a new piece");
  for (const r of tab(w, 0, "Pieces").slice(1).filter((x) => x[7] === "")) assert.equal(tab(w, r[4], "Data")[r[5] - 1][0], r[0] + ":" + r[1]);
  assert.deepEqual((await w.as("Mika", "wrappedHave", { ids: [next] })).data, { have: [next] });
  for (const v of [second.pack.v, w.pack.v]) {
    w.fake.ms += 60000;
    assert.equal((await w.as("Mika", "wrappedLive", { v })).ok, true);
    const m = (await w.as("viewer", "wrapped", {})).data;
    assert.equal((await w.as("viewer", "wrappedPieces", { v, want: [[m.css.id, 0], [m.video.id, 0]] })).data.parts.length, 2);
  }
  w.fake.ms += HALF_HOUR;
  assert.deepEqual((await w.as("Mika", "wrappedClean")).data, { cleared: 1 });
  w.fake.ms += 60000;
  assert.deepEqual((await w.as("Mika", "wrappedClean")).data, { cleared: 0 });
});

test("wrappedClean cut short is finished by the next one; bytes no Pieces row names go too; what is empty already is not touched again", async () => {
  const w = world("all");
  const put = async (text) => {
    const buf = Buffer.from(text);
    w.fake.ms += 60000;
    return w.as("Mika", "wrappedPut", { id: idOf(buf), n: 0, of: 1, data: b64(buf) });
  };
  await put("a stray piece");
  w.fake.sheets.fails = (op, id, range) => op === "append" && /^Pieces/.test(range);
  assert.equal((await put("bytes without their row")).error, "busy");
  // The marks are written, then the emptying fails.
  w.fake.ms += HALF_HOUR;
  const book1 = w.fake.wrappedBooks()[1];
  w.fake.sheets.fails = (op, id) => op === "valuesBatchUpdate" && id === book1;
  assert.equal((await w.as("Mika", "wrappedClean")).error, "busy");
  assert.equal(tab(w, 0, "Pieces").filter((r) => r[7] === "yes").length, 1);
  const bytes = () => JSON.stringify(tab(w, 1, "Data"));
  for (const text of ["a stray piece", "bytes without their row"]) assert.ok(bytes().includes(b64(Buffer.from(text))));
  w.fake.sheets.fails = null;
  w.fake.ms += 60000;
  assert.deepEqual((await w.as("Mika", "wrappedClean")).data, { cleared: 2 });
  for (const text of ["a stray piece", "bytes without their row"]) assert.equal(bytes().includes(b64(Buffer.from(text))), false);
  w.fake.ms += 60000;
  w.fake.sheets.calls.length = 0;
  assert.deepEqual((await w.as("Mika", "wrappedClean")).data, { cleared: 0 });
  assert.ok(w.fake.sheets.calls.length && w.fake.sheets.calls.every((c) => c.op === "batchGet"));
  // What is up is whole, and the next piece lands under every row there is.
  const m = (await w.as("viewer", "wrapped", {})).data;
  assert.equal((await w.as("viewer", "wrappedPieces", { v: m.v, want: [[m.css.id, 0], [m.video.id, 0]] })).data.parts.length, 2);
  const rows = tab(w, 1, "Data").length;
  assert.equal((await put("a new piece")).ok, true);
  assert.deepEqual(clone(tab(w, 0, "Pieces").pop().slice(4, 6)), [1, rows + 1]);
});

test("wrappedClean leaves an upload alone: refused until it is published, or for half an hour after its last piece", async () => {
  const w = world("owner");
  const clean = async () => { w.fake.ms += 60000; return w.as("Mika", "wrappedClean"); };
  const refused = async (why) => {
    const before = JSON.stringify(w.fake.sheets.books);
    const r = await clean();
    assert.deepEqual([r.ok, r.error, /upload/.test(r.message)], [false, "bad_input", true], why);
    assert.equal(JSON.stringify(w.fake.sheets.books), before, why);
  };
  const made = makePack({ salt: "b" });
  await upload(w, made);
  await refused("all up, not published");
  // The mark in the cache is only the quicker of the two: the pieces' own times say it as well.
  w.fake.world.cacheDrop_("wrap_up");
  await refused("the cache let go of it");
  w.fake.ms += 60000; // a clean keeps 18 of the minute's 20 requests
  assert.equal((await w.as("Mika", "wrappedPublish", { pack: made.pack })).ok, true);
  assert.deepEqual((await clean()).data, { cleared: 0 });
  w.fake.ms += 60000;
  // A put whose second half has not landed: only the mark knows of it.
  const buf = Buffer.from("on its way");
  w.fake.sheets.fails = (op, id, range) => op === "append" && /^Pieces/.test(range);
  assert.equal((await w.as("Mika", "wrappedPut", { id: idOf(buf), n: 0, of: 1, data: b64(buf) })).error, "busy");
  w.fake.sheets.fails = null;
  await refused("a put on its way");
  w.fake.ms += HALF_HOUR;
  assert.deepEqual((await clean()).data, { cleared: 1 });
});

test("wrappedClean touches nothing when it cannot tell what the live pack, or the one before, needs", async () => {
  for (const spoil of [(w) => { w.fake.props.WRAPPED_LIVE = "{"; }, (w) => { w.fake.props.WRAPPED_PREV = "{"; }, (w) => { tab(w, 0, "Packs")[1][2] = "~{"; }]) {
    const w = world("owner");
    const buf = Buffer.from("a stray piece");
    await w.as("Mika", "wrappedPut", { id: idOf(buf), n: 0, of: 1, data: b64(buf) });
    spoil(w);
    const before = JSON.stringify(w.fake.sheets.books);
    assert.equal((await w.as("Mika", "wrappedClean")).ok, false);
    assert.equal(JSON.stringify(w.fake.sheets.books), before);
  }
});

test("before migrate has made the books the owner is told so; nothing else is written by any of it", async () => {
  const fake = fakeWith();
  const key = fake.personKey("Mika");
  const as = (action, args = {}) => fake({ key, action, args });
  assert.deepEqual((await as("wrappedStatus")).data, { switch: "off", live: "", prev: "", books: [], ready: false, lock: "none" });
  for (const a of ["wrappedHave", "wrappedPut", "wrappedPublish", "wrappedClean", "wrappedLive"]) {
    const r = await as(a, { ids: [], pack: makePack().pack, v: "0".repeat(12), id: "a".repeat(32), n: 0, of: 1, data: "QUJD" });
    assert.deepEqual([r.ok, r.error], [false, "needs_migrate"], a);
  }
  const w = world("owner");
  const rev = w.fake.props.REV;
  const log = JSON.stringify(w.fake.tables.Log);
  w.fake.resetCalls();
  await w.as("Mika", "wrappedSwitch", { to: "off" });
  await w.as("Mika", "wrappedPublish", { pack: w.pack });
  await w.as("Mika", "wrappedClean");
  assert.equal(w.fake.props.REV, rev);
  assert.equal(JSON.stringify(w.fake.tables.Log), log);
  assert.equal(w.fake.calls.withLock_, undefined);
});

test("structure: Wrapped.js takes no lock but one, for properties only, moves no rev, writes no Log, never opens the trip Sheet, no Drive or fetch; its lists are what they are", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "backend", "Wrapped.js"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  for (const word of ["LockService", "bumpRev_", "appendLog_", "SpreadsheetApp", "readTable", "peopleRows_", "DriveApp", "UrlFetchApp", "lookAtPlan_", "console."]) assert.equal(src.includes(word), false, word);
  assert.deepEqual([src.match(/withLock_\(/g).length, /function wrappedLink_\([^]*?return withLock_\([^]*?\n  \}, undefined, true\);\n\}/.test(src)], [1, true]);
  const list = (name) => JSON.parse(src.match(new RegExp("var " + name + " = (\\[[^\\]]*\\]);"))[1]);
  assert.deepEqual(list("WRAPPED_READ_ACTIONS_"), READS);
  assert.deepEqual(list("WRAPPED_ADMIN_ACTIONS_"), ADMIN);
  const actions = fs.readFileSync(path.join(__dirname, "..", "backend", "Actions.js"), "utf8");
  for (const l of actions.match(/var (CHECK|CLAUDE|VIEWER)_ACTIONS_ = \[[^\]]*\]/g)) assert.equal(/wrapped/i.test(l), false);
});

// ---------- single links the owner turns on (WRAPPED_LINKS) ----------

const MARK = "0123456789ab";
const linksText = (person = {}, viewer = {}) => JSON.stringify({ person, viewer });

test("wrappedOpen with a listed link: opens a person and a look-only link under owner, by the word true alone; nothing under off", () => {
  for (const v of ["person", "viewer"]) {
    assert.equal(P.wrappedOpen("owner", v, true), true, v);
    for (const odd of [false, undefined, null, 1, "true", {}, [true]]) assert.equal(P.wrappedOpen("owner", v, odd), false, v + " " + String(odd));
  }
  for (const v of ["owner", "person", "viewer"]) for (const sw of ["off", "on", undefined]) assert.equal(P.wrappedOpen(sw, v, true), false);
  for (const v of ["claude", "", null, undefined]) for (const sw of ["owner", "all"]) assert.equal(P.wrappedOpen(sw, v, true), false);
});

test("wrappedLinksFrom and wrappedListed: anything not whole is nobody, or that entry left out; a link is its kind, its name and its mark", () => {
  const none = JSON.stringify({ person: {}, viewer: {} });
  const good = { mark: MARK, at: "2037-12-12T04:00:00.000Z" };
  for (const raw of [null, undefined, "", "{", "[]", "null", "7", '"x"', "{}", JSON.stringify({ person: { Aron: good } }), JSON.stringify({ person: [], viewer: {} }), JSON.stringify({ person: { Aron: good }, viewer: null })]) assert.equal(JSON.stringify(P.wrappedLinksFrom(raw)), none, String(raw));
  const some = P.wrappedLinksFrom('{"viewer":{},"person":{"__proto__":' + JSON.stringify(good) + ',"":' + JSON.stringify(good) + ',"Aron":' + JSON.stringify(good) + ',"Tess":{"mark":"x","at":""},"A":{"mark":"' + MARK.toUpperCase() + '","at":""},"B":{"mark":"' + MARK + '0","at":""},"C":{"mark":"' + MARK + '"},"D":null,"E":"' + MARK + '"}}');
  assert.deepEqual(clone(some), { person: { Aron: good }, viewer: {} });
  assert.equal(P.wrappedListed(some, "person", "Aron", MARK), true);
  for (const [kind, name, mark] of [["viewer", "Aron", MARK], ["owner", "Aron", MARK], ["person", "aron", MARK], ["person", "Aron", "0".repeat(12)], ["person", "Aron", undefined], ["person", "Aron", ""], ["person", "Tess", "x"], ["person", "toString", MARK], ["person", "__proto__", MARK], ["person", undefined, MARK], ["__proto__", "Aron", MARK]]) {
    assert.equal(P.wrappedListed(some, kind, name, mark), false, [kind, name, mark].join(" "));
  }
});

// The owner's list as their phone is told it: { "person Aron": { kind, name, mark, on }, ... }.
const linksOf = async (w) => Object.fromEntries((await w.as("Mika", "wrappedLinks")).data.links.map((l) => [l.kind + " " + l.name, l]));
// The owner's tap on a row, with the mark it was shown.
async function turn(w, kind, name, on) {
  const { mark } = (await linksOf(w))[kind + " " + name];
  return w.as("Mika", "wrappedLink", { kind, name, mark, on });
}
const KIND = { Aron: ["person", "Aron"], Tess: ["person", "Tess"], viewer: ["viewer", "Nana"] };
// Whether this link gets the section: the same in its load and in both reads, and shut is what an unknown action gets.
async function has(w, who) {
  const load = await w.as(who, "load");
  assert.equal(load.ok, true);
  const shown = "wrapped" in load.data.trip;
  const unknown = JSON.stringify(await w.as(who, "noSuchThing"));
  for (const [action, args] of [["wrapped", { v: w.pack.v }], ["wrappedPieces", { v: w.pack.v, want: [] }]]) {
    const r = await w.as(who, action, args);
    assert.equal(r.ok, shown, who + " " + action);
    if (!shown) assert.equal(JSON.stringify(r), unknown, who + " " + action);
  }
  return shown;
}
const whoHas = async (w) => {
  const out = [];
  for (const who of ["Mika", "Aron", "Tess", "viewer"]) if (await has(w, who)) out.push(who);
  return out;
};

test("wrappedLinks: every other person in their order, then the look-only links, with their marks; no key, hash or id", async () => {
  const w = world("owner");
  w.fake.world.setPersonKeys_({ Mika: w.fake.world.personKeys_().Mika, Aron: w.fake.world.personKeys_().Aron });
  const r = await w.as("Mika", "wrappedLinks");
  const mark = (all, name) => JSON.parse(w.fake.props[all])[name].hash.slice(0, 12);
  assert.deepEqual(r.data, {
    switch: "owner", live: true, label: w.pack.label,
    links: [
      { kind: "person", name: "Aron", mark: mark("PERSON_KEYS", "Aron"), on: false },
      { kind: "person", name: "Tess", mark: "", on: false },
      { kind: "viewer", name: "Nana", mark: mark("VIEWER_KEYS", "Nana"), on: false },
    ],
  });
  assert.equal(/[0-9a-f]{13}/.test(JSON.stringify(r)), false);
  const down = world("off");
  delete down.fake.props.WRAPPED_LIVE;
  const none = (await down.as("Mika", "wrappedLinks")).data;
  assert.deepEqual([none.switch, none.live, none.label, none.links.length], ["off", false, "", 3]);
});

test("a look-only link and one with no key, too, are refused both actions, and write nothing", async () => {
  const w = world("owner");
  await turn(w, "viewer", "Nana", true);
  await turn(w, "person", "Aron", true);
  const { mark } = (await linksOf(w))["person Tess"];
  const before = JSON.stringify(w.fake.props);
  // Being let in gives nobody the owner's actions.
  for (const [who, error, message] of [["viewer", "bad_input", "This is a look-only link. It can’t change anything."], ["none", "bad_key", undefined], ["Aron", "bad_input", undefined], ["Tess", "bad_input", undefined], ["claude", "bad_input", undefined]]) {
    const unknown = await w.as(who, "noSuchThing");
    for (const [action, args] of [["wrappedLinks", {}], ["wrappedLink", { kind: "person", name: "Tess", mark, on: true }]]) {
      const r = await w.as(who, action, args);
      assert.equal(JSON.stringify(r), JSON.stringify(unknown), who + " " + action);
      assert.equal(r.error, error);
      if (message) assert.equal(r.message, message);
    }
  }
  assert.equal(JSON.stringify(w.fake.props), before);
});

test("a person let in gets it, whole; the others' answers are what they were before there was any list; taken off, it is shut at once", async () => {
  const w = world("owner");
  const tess = JSON.stringify(await w.as("Tess", "load"));
  const nana = JSON.stringify(await w.as("viewer", "load"));
  const said = await turn(w, "person", "Aron", true);
  assert.deepEqual(said.data.links.map((l) => l.name + " " + l.on), ["Aron true", "Tess false", "Nana false"]);
  assert.deepEqual(said.data, (await w.as("Mika", "wrappedLinks")).data);
  assert.deepEqual(await whoHas(w), ["Mika", "Aron"]);
  assert.equal(JSON.stringify(await w.as("Tess", "load")), tess);
  assert.equal(JSON.stringify(await w.as("viewer", "load")), nana);
  assert.deepEqual((await w.as("Aron", "load")).data.trip.wrapped, { on: true, v: w.pack.v, label: w.pack.label, title: w.pack.title });
  assert.deepEqual(listOnly((await w.as("Aron", "wrapped", {})).data), clone(P.wrappedFor(w.pack, "person", "Aron")));
  assert.equal((await w.as("Aron", "wrappedPieces", { v: w.pack.v, want: [[w.pack.css.id, 0]] })).data.parts.length, 1);
  assert.equal((await turn(w, "person", "Aron", false)).ok, true);
  assert.deepEqual(await whoHas(w), ["Mika"]);
});

test("a look-only link let in gets only what is marked for it, and one lock key of two; another one gets nothing", async () => {
  const w = lockedWorld("owner");
  const other = w.fake.viewerKey("Gran");
  const before = JSON.stringify(await w.fake({ key: other, action: "load", args: {} }));
  await turn(w, "viewer", "Nana", true);
  assert.deepEqual(await whoHas(w), ["Mika", "viewer"]);
  const list = (await w.as("viewer", "wrapped", { lock: true })).data;
  assert.deepEqual(list.cards.map((c) => c.id), ["c01", "c02", "c03"]);
  assert.ok(list.lock);
  assert.deepEqual(list.lock, clone(P.wrappedLockFor(P.wrappedLocksFrom(w.fake.props.WRAPPED_LOCKS)[w.pack.v], "viewer")));
  assert.equal("hid" in list.lock, false);
  const hidden = [[treeOf(w, "c04"), 0], [treeOf(w, "c05"), 0], [w.only.id, 0]];
  assert.deepEqual((await w.as("viewer", "wrappedPieces", { v: w.pack.v, want: hidden })).data.parts, []);
  assert.equal(JSON.stringify(await w.fake({ key: other, action: "load", args: {} })), before);
  assert.equal((await w.fake({ key: other, action: "wrapped", args: {} })).ok, false);
});

test("a name that is in People twice: Off turns it off", async () => {
  const w = world("owner");
  w.fake.tables.People.push({ ...w.fake.tables.People.find((r) => r.name === "Aron") });
  assert.deepEqual((await turn(w, "person", "Aron", true)).data.links.map((l) => l.name + " " + l.on), ["Aron true", "Aron true", "Tess false", "Nana false"]);
  assert.equal(await has(w, "Aron"), true);
  assert.deepEqual((await turn(w, "person", "Aron", false)).data.links.filter((l) => l.on), []);
  assert.equal(await has(w, "Aron"), false);
});

test("under all and off the list changes nothing; the owner can still read and set it", async () => {
  for (const [sw, open] of [["all", ["Mika", "Aron", "Tess", "viewer"]], ["off", []]]) {
    const w = world(sw);
    assert.equal((await turn(w, "person", "Aron", true)).ok, true);
    assert.deepEqual(await whoHas(w), open, sw);
    assert.equal((await turn(w, "person", "Aron", false)).data.switch, sw);
    assert.deepEqual(await whoHas(w), open, sw);
  }
});

test("a link that is replaced, or made again under the same name, starts off; the mark it had is stale and writes nothing", async () => {
  const w = world("owner");
  const was = await linksOf(w);
  await turn(w, "person", "Aron", true);
  await turn(w, "viewer", "Nana", true);
  assert.deepEqual(await whoHas(w), ["Mika", "Aron", "viewer"]);
  const fresh = { Aron: "a-new-made-up-key-for-aron", viewer: "a-new-made-up-key-for-nana" };
  assert.equal((await w.as("Mika", "setLink", { name: "Aron", hash: sha(fresh.Aron), was: was["person Aron"].mark })).ok, true);
  assert.equal((await w.as("Mika", "cancelViewer", { name: "Nana", was: was["viewer Nana"].mark })).ok, true);
  assert.equal((await w.as("Mika", "setViewer", { name: "Nana", hash: sha(fresh.viewer), was: "" })).ok, true);
  for (const who of ["Aron", "viewer"]) {
    const as = (action, args = {}) => w.fake({ key: fresh[who], action, args });
    const load = await as("load");
    assert.deepEqual([load.ok, "wrapped" in load.data.trip, (await as("wrapped", {})).ok], [true, false, false], who);
  }
  const before = JSON.stringify(w.fake.props);
  for (const id of ["person Aron", "viewer Nana"]) {
    assert.equal((await linksOf(w))[id].on, false, id);
    const { kind, name, mark } = was[id];
    const r = await w.as("Mika", "wrappedLink", { kind, name, mark, on: true });
    assert.deepEqual([r.ok, r.error, r.message], [false, "stale", "That link was changed somewhere else just now. Look again."]);
  }
  assert.equal(JSON.stringify(w.fake.props), before);
  // The next set drops the entries of links that are no more.
  await turn(w, "person", "Tess", true);
  const kept = JSON.parse(w.fake.props.WRAPPED_LINKS);
  assert.deepEqual([Object.keys(kept.person), Object.keys(kept.viewer)], [["Tess"], []]);
});

test("another pack published, or the one before it again, and the switch off and on: the links that are on stay on, the others off", async () => {
  const w = empty();
  const first = makePack();
  const second = makePack({ salt: " again" });
  await upload(w, first);
  await w.as("Mika", "wrappedPublish", { pack: first.pack });
  await w.as("Mika", "wrappedSwitch", { to: "owner" });
  await turn(w, "person", "Aron", true);
  const list = w.fake.props.WRAPPED_LINKS;
  const shows = async (who) => ((await w.as(who, "load")).data.trip.wrapped || {}).v;
  const check = async (v, at) => assert.deepEqual([await shows("Mika"), await shows("Aron"), await shows("viewer"), w.fake.props.WRAPPED_LINKS], [v, v, undefined, list], at);
  await check(first.pack.v, "the first");
  await upload(w, second);
  assert.equal((await w.as("Mika", "wrappedPublish", { pack: second.pack })).ok, true);
  await check(second.pack.v, "another one up");
  w.fake.ms += 60000;
  assert.equal((await w.as("Mika", "wrappedLive", { v: first.pack.v })).ok, true);
  await check(first.pack.v, "the one before it again");
  await w.as("Mika", "wrappedSwitch", { to: "off" });
  assert.deepEqual([await shows("Mika"), await shows("Aron")], [undefined, undefined]);
  await w.as("Mika", "wrappedSwitch", { to: "owner" });
  await check(first.pack.v, "off and on");
});

test("wrappedLink refuses what is no other link of the trip, and writes nothing; the 41st On in ten minutes is busy, an Off never", async () => {
  const w = world("owner");
  const good = { kind: "person", name: "Aron", mark: (await linksOf(w))["person Aron"].mark, on: true };
  const own = JSON.parse(w.fake.props.PERSON_KEYS).Mika.hash.slice(0, 12);
  const before = JSON.stringify(w.fake.props);
  for (const odd of [{ name: "Mika", mark: own }, { name: "Nobody" }, { name: "aron" }, { name: "" }, { name: "__proto__" }, { name: 5 }, { kind: "viewer" }, { kind: "viewer", name: "Gran" }, { kind: "owner" }, { kind: undefined }, { mark: "" }, { mark: "x" }, { mark: undefined }, { on: 1 }, { on: "true" }, { on: undefined }]) {
    const r = await w.as("Mika", "wrappedLink", { ...good, ...odd });
    assert.deepEqual([r.ok, r.error], [false, "bad_input"], JSON.stringify(odd));
  }
  assert.equal(JSON.stringify(w.fake.props), before);
  const down = world("owner");
  delete down.fake.props.WRAPPED_LIVE;
  assert.equal((await turn(down, "person", "Aron", true)).error, "bad_input");
  assert.equal("WRAPPED_LINKS" in down.fake.props, false);
  const at = Date.now();
  w.fake.world.clockMs_ = () => at; // one ten minutes, whenever this runs
  for (let i = 0; i < 40; i++) assert.equal((await w.as("Mika", "wrappedLink", good)).ok, true, "On " + (i + 1));
  const over = await w.as("Mika", "wrappedLink", { ...good, name: "Tess", mark: (await linksOf(w))["person Tess"].mark });
  assert.equal(over.error, "busy");
  assert.equal((await linksOf(w))["person Tess"].on, false);
  assert.equal((await w.as("Mika", "wrappedLink", { ...good, on: false })).data.links[0].on, false);
});

test("a set writes WRAPPED_LINKS alone, under the script lock and without the trip Sheet; load costs the same with a list and without", async () => {
  const w = world("owner");
  const cost = async (who) => {
    w.fake.resetCalls();
    w.fake.propReads.length = 0;
    await w.as(who, "load");
    return JSON.stringify([w.fake.calls, w.fake.propReads]);
  };
  await w.as("Aron", "load"); // the first notes that they have opened it
  const costs = [await cost("Aron"), await cost("viewer")];
  const { mark } = (await linksOf(w))["person Aron"];
  const { WRAPPED_LINKS: none, ...props } = w.fake.props;
  const tables = JSON.stringify(w.fake.tables);
  assert.equal(none, undefined);
  // The list as it stands is read inside the lock: what another tap wrote just before is kept.
  const lock = w.fake.world.withLock_;
  const tess = JSON.parse(w.fake.props.PERSON_KEYS).Tess.hash.slice(0, 12);
  w.fake.world.withLock_ = (...args) => {
    w.fake.props.WRAPPED_LINKS = linksText({ Tess: { mark: tess, at: "then" } });
    return lock(...args);
  };
  w.fake.resetCalls();
  assert.equal((await w.as("Mika", "wrappedLink", { kind: "person", name: "Aron", mark, on: true })).ok, true);
  w.fake.world.withLock_ = lock;
  const did = w.fake.calls;
  assert.deepEqual([did.withLock_, did.lockFlush, did.setProp_, did.appendObj_, did.updateWhere_], [1, undefined, 1, undefined, undefined]);
  assert.deepEqual(Object.keys(did).filter((c) => /^(readTable_|readTab_|readTableOrNull_|columnValues_):/.test(c)), ["readTable_:People"], "who asks, and no more");
  const { WRAPPED_LINKS: list, ...after } = w.fake.props;
  assert.deepEqual([after, JSON.stringify(w.fake.tables)], [props, tables], "no switch, no rev, no Log");
  assert.deepEqual([JSON.parse(list).person.Tess, JSON.parse(list).person.Aron.mark], [{ mark: tess, at: "then" }, mark]);
  assert.deepEqual([await cost("Aron"), await cost("viewer")], costs);
  // On again keeps when it was turned on.
  await turn(w, "person", "Tess", true);
  assert.equal(JSON.parse(w.fake.props.WRAPPED_LINKS).person.Tess.at, "then");
});

test("a list that is damaged, or a holder with no mark, lets nobody in and never hurts the owner's own", async () => {
  const w = world("owner");
  const mark = JSON.parse(w.fake.props.PERSON_KEYS).Aron.hash.slice(0, 12);
  for (const raw of ["{", "[]", '{"person":7}', JSON.stringify({ person: { Aron: { mark, at: "" } } }), linksText({}, { Aron: { mark, at: "" } }), linksText({ aron: { mark, at: "" } }), linksText({ Aron: { mark: "0".repeat(12), at: "" } })]) {
    w.fake.props.WRAPPED_LINKS = raw;
    assert.deepEqual(await whoHas(w), ["Mika"], raw);
  }
  w.fake.props.WRAPPED_LINKS = linksText({ Aron: { mark, at: "" } });
  assert.deepEqual(await whoHas(w), ["Mika", "Aron"]);
  const people = w.fake.world.peopleRows_();
  for (const holder of [{ kind: "person", name: "Aron" }, { kind: "claude", name: "Aron", mark }, { kind: "shared", name: "Aron", mark }, { kind: "check", mark }]) assert.equal(w.fake.world.wrappedAction_("wrapped", {}, holder, { people }).ok, false, holder.kind);
});

test("structure: one place decides who may open the section, and one line writes the list", () => {
  const dir = path.join(__dirname, "..", "backend");
  const code = fs.readdirSync(dir).filter((n) => n.endsWith(".js")).map((f) => fs.readFileSync(path.join(dir, f), "utf8").replace(/^\s*\/\/.*$/gm, "")).join("\n");
  assert.equal(code.match(/\bwrappedOpen\(/g).length, 2, "its own line and wrappedLetIn_'s");
  assert.equal(code.match(/\bwrappedLetIn_\(/g).length, 3, "its own line, load's and the reads'");
  assert.equal(code.match(/setProp_\("WRAPPED_LINKS"/g).length, 1);
  // The tool has no way to it.
  const tools = path.join(__dirname, "..", "scripts");
  for (const f of fs.readdirSync(tools).filter((n) => n.endsWith(".mjs"))) assert.equal(/wrappedLink\b|wrappedLinks\b|WRAPPED_LINKS/.test(fs.readFileSync(path.join(tools, f), "utf8")), false, f);
});

// ---------- a card's own video ("clip") ----------

const CLIP = fs.readFileSync(path.join(__dirname, "fixtures", "wrapped", "clip.mp4"));
// makePack with a clip on some cards: { c01: { viewer, bytes? } }.
const withClips = (on, opts = {}) => makePack({ ...opts, edit: (pack, keep) => {
  for (const [id, { viewer = false, bytes = CLIP }] of Object.entries(on)) pack.cards.find((c) => c.id === id).clip = { ...keep(bytes), secs: 3.2, w: 180, h: 320, viewer };
} });
const clipOf = (made, id) => made.pack.cards.find((c) => c.id === id).clip;

test("a card may name one clip: checked field by field; a card without one has no such key, and is as it was", () => {
  assert.deepEqual([L.clipPieces, L.clips], [10, 2]);
  const fault = (edit) => {
    const made = withClips({ c01: { viewer: true } });
    const pack = clone(made.pack);
    edit(pack.cards[0].clip, pack, pack.cards[0]);
    const said = P.validateWrappedPack(pack);
    return said.ok ? "" : said.message;
  };
  assert.equal(P.validateWrappedPack(makePack().pack).ok, true);
  assert.equal(fault(() => {}), "");
  assert.equal(fault((c) => { c.viewer = false; }), "");
  assert.equal(fault((c) => { c.secs = 600; c.bytes = 8100000; }), "");
  const wrong = {
    "more keys": (c) => { c.more = 1; }, "no viewer": (c) => { delete c.viewer; }, "no secs": (c) => { delete c.secs; }, "a key named like a prototype": (c, p, card) => { card.clip = JSON.parse(JSON.stringify(c).replace("{", '{"__proto__":{},')); },
    "too big": (c) => { c.bytes = 8100001; }, "no bytes": (c) => { c.bytes = 0; }, "no seconds": (c) => { c.secs = 0; }, "too long": (c) => { c.secs = 600.1; }, "secs a text": (c) => { c.secs = "3"; }, "no width": (c) => { c.w = 0; }, "height": (c) => { c.h = 4097; }, "half a pixel": (c) => { c.w = 1.5; },
    "id": (c) => { c.id = "secretword"; }, "viewer a word": (c) => { c.viewer = "yes"; }, "viewer 1": (c) => { c.viewer = 1; },
    "null": (c, p, card) => { card.clip = null; }, "a list": (c, p, card) => { card.clip = [c]; }, "a text": (c, p, card) => { card.clip = "secretword"; }, "false": (c, p, card) => { card.clip = false; },
    "for a link that does not get the card": (c, p, card) => { card.viewer = false; },
    "the video's": (c, p) => { Object.assign(c, { id: p.video.id, bytes: p.video.bytes }); }, "the styles'": (c, p) => { Object.assign(c, { id: p.css.id, bytes: p.css.bytes }); }, "a font's": (c, p) => { Object.assign(c, { id: p.fonts[0].id, bytes: p.fonts[0].bytes }); },
    "its own tree's": (c, p, card) => { Object.assign(c, card.tree); }, "another card's tree": (c, p) => { Object.assign(c, p.cards[4].tree); }, "a picture's": (c, p, card) => { Object.assign(c, card.pics[0]); }, "a hidden card's picture": (c, p) => { Object.assign(c, p.cards[4].pics[0]); },
    "another clip's": (c, p) => { p.cards[1].clip = { ...c }; },
  };
  for (const [name, edit] of Object.entries(wrong)) {
    const said = fault(edit);
    assert.match(said, /^card [12]: clip$/, name);
  }
  assert.equal(fault((c, p, card) => { card.klip = c; delete card.clip; }), "card 1: its fields");
  const at = (n) => ({ viewer: false, bytes: Buffer.from("made-up bytes " + n) });
  assert.equal(P.validateWrappedPack(withClips({ c01: at(1), c05: at(2) }).pack).ok, true);
  assert.equal(P.validateWrappedPack(withClips({ c01: at(1), c02: at(2), c05: at(3) }).pack).message, "too many clips");
});

test("who is told of a clip, and may ask for it: a look-only link only when both its card and the clip are for it", () => {
  const hex = (o) => JSON.stringify(o);
  for (const [name, card, viewer, gets] of [["card shown, clip not for it", "c01", false, false], ["card shown, clip for it", "c01", true, true], ["card hidden", "c05", false, false]]) {
    const made = withClips({ [card]: { viewer } });
    const clip = clipOf(made, card);
    const own = made.pack.cards.find((c) => c.id === card).tree.id;
    assert.equal(P.wrappedAssets(made.pack).pop().id, clip.id, "last of all");
    for (const view of ["owner", "person"]) {
      const m = P.wrappedFor(made.pack, view, "Tess");
      assert.deepEqual(m.cards.find((c) => c.tree.id === own).clip, { id: clip.id, bytes: clip.bytes, secs: 3.2, w: 180, h: 320 }, name);
      assert.equal(m.cards.filter((c) => "clip" in c).length, 1);
      assert.equal(/"viewer"/.test(hex(m)), false);
      assert.equal(P.wrappedAllowed(made.pack, view)[clip.id], true);
    }
    const m = P.wrappedFor(made.pack, "viewer", "");
    assert.deepEqual(m.cards.filter((c) => "clip" in c).map((c) => [c.tree.id, c.clip.id, Object.keys(c.clip).join(" ")]), gets ? [[own, clip.id, "id bytes secs w h"]] : [], name);
    assert.equal(hex(m).includes(clip.id), gets);
    assert.equal(/"viewer"/.test(hex(m)), false);
    assert.equal(P.wrappedAllowed(made.pack, "viewer")[clip.id], gets ? true : undefined, name);
    for (const view of [null, undefined, "", "check", "shared", "claude"]) {
      assert.equal(P.wrappedFor(made.pack, view, ""), null);
      assert.deepEqual(Object.keys(P.wrappedAllowed(made.pack, view)), []);
    }
  }
  // The fourth case cannot be stored (above); were it there all the same, the card's own flag decides.
  const odd = withClips({ c05: { viewer: true } });
  assert.equal(P.validateWrappedPack(odd.pack).ok, false);
  assert.equal(hex(P.wrappedFor(odd.pack, "viewer", "")).includes(clipOf(odd, "c05").id), false);
  assert.equal(P.wrappedAllowed(odd.pack, "viewer")[clipOf(odd, "c05").id], undefined);
  // And only the word true opens it.
  for (const v of [1, "true", {}, null]) {
    const loose = clone(withClips({ c01: { viewer: true } }).pack);
    loose.cards[0].clip.viewer = v;
    assert.equal(hex(P.wrappedFor(loose, "viewer", "")).includes(loose.cards[0].clip.id), false);
    assert.equal(P.wrappedAllowed(loose, "viewer")[loose.cards[0].clip.id], undefined);
  }
});

test("through the real answers: a look-only link asking for a clip that is not for it is told what an unknown id is told, whoever asked before", async () => {
  const long = Buffer.concat([CLIP, Buffer.alloc(900000, 7)]); // two pieces
  for (const [card, viewer, gets] of [["c01", false, false], ["c05", false, false], ["c01", true, true]]) {
    const made = withClips({ [card]: { viewer, bytes: long } });
    const clip = clipOf(made, card);
    const v = made.pack.v;
    const want = [[clip.id, 0], [clip.id, 1]];
    const unknown = [["f".repeat(32), 0], ["f".repeat(32), 1]];
    for (const first of [["viewer"], ["Tess", "viewer"], ["Mika", "Tess", "viewer"]]) {
      const w = world("all", { pack: made }); // each with an index no one has read yet
      for (const who of first.slice(0, -1)) {
        const got = [];
        for (const one of want) got.push((await w.as(who, "wrappedPieces", { v, want: [one] })).data.parts[0][2]);
        assert.equal(idOf(Buffer.from(got.join(""), "base64")), clip.id, who + " gets it whole");
      }
      const said = await w.as("viewer", "wrappedPieces", { v, want });
      if (!gets) assert.equal(JSON.stringify(said), JSON.stringify(await w.as("viewer", "wrappedPieces", { v, want: unknown })), first.join(" "));
      else assert.deepEqual(said.data.parts.map((p) => [p[0], p[1]]), want);
      const mixed = await w.as("viewer", "wrappedPieces", { v, want: [...want, [made.pack.css.id, 0]] });
      if (!gets) assert.deepEqual(mixed.data.parts.map((p) => p[0]), [made.pack.css.id]);
      for (const args of [{}, { v }, { v: "0".repeat(12) }]) assert.equal(JSON.stringify(await w.as("viewer", "wrapped", args)).includes(clip.id), gets && args.v !== v);
      assert.equal(JSON.stringify(await w.as("viewer", "load")).includes(clip.id), false);
    }
    // Closed is closed, for a clip that is for look-only links too.
    const shut = world("owner", { pack: made });
    for (const who of ["viewer", "Tess", "shared", "check", "claude"]) assert.equal(JSON.stringify(await shut.as(who, "wrappedPieces", { v, want })), JSON.stringify(await shut.as(who, "noSuchThing", { v, want })), who);
  }
});

test("a pack from before there were clips stays readable beside one with a clip: up, back, forward, and clean spares both", async () => {
  const w = empty();
  const old = makePack();
  const next = withClips({ c02: { viewer: true } });
  await upload(w, old);
  assert.equal((await w.as("Mika", "wrappedPublish", { pack: old.pack })).ok, true);
  await w.as("Mika", "wrappedSwitch", { to: "owner" });
  w.fake.ms += 60000;
  assert.equal(/clip/.test(JSON.stringify(tab(w, 0, "Packs"))), false);
  assert.equal(/clip/.test(JSON.stringify((await w.as("Mika", "wrapped", {})).data)), false);
  // The clip is the one thing not there yet.
  assert.match((await w.as("Mika", "wrappedPublish", { pack: next.pack })).message, /not uploaded: 1\b/);
  await upload(w, next);
  const said = await w.as("Mika", "wrappedPublish", { pack: next.pack });
  assert.deepEqual(said.data, { v: next.pack.v, cards: 5, viewerCards: 3, pieces: P.wrappedAssets(old.pack).length + 1 });
  const clip = clipOf(next, "c02");
  w.fake.ms += 60000;
  assert.deepEqual((await w.as("Mika", "wrappedClean")).data, { cleared: 0 });
  for (const made of [old, next, old]) {
    w.fake.ms += 60000;
    assert.equal((await w.as("Mika", "wrappedLive", { v: made.pack.v })).ok, true);
    const m = (await w.as("Mika", "wrapped", {})).data;
    assert.deepEqual(listOnly(m), clone(P.wrappedFor(made.pack, "owner", "Mika")));
    const parts = (await w.as("Mika", "wrappedPieces", { v: m.v, want: [[clip.id, 0]] })).data.parts;
    assert.deepEqual(parts.map((p) => idOf(Buffer.from(p[2], "base64"))), made === next ? [clip.id] : [], "not by a pack that does not name it");
  }
});

// ---------- the videos' names, and a clip's own still ----------

const STILL = { w: 540, h: 960, data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from("a made-up still")]).toString("base64") };
const withNames = (viewer, more = {}) => {
  const made = withClips({ c01: { viewer } });
  Object.assign(made.pack, { videoName: "Paper film" });
  Object.assign(clipOf(made, "c01"), { name: "Kite film", poster: { ...STILL }, ...more });
  return made;
};

test("the videos may have names and a clip a still of its own: each may be left out, and is checked when it is there", () => {
  const said = (edit) => {
    const { pack } = withNames(true);
    edit(pack, pack.cards[0].clip);
    const r = P.validateWrappedPack(pack);
    return r.ok ? "" : r.message;
  };
  for (const fine of [() => {}, (p) => { delete p.videoName; }, (p, c) => { delete c.name; }, (p, c) => { delete c.poster; }, (p) => { p.videoName = "x".repeat(40); }, (p, c) => { c.poster.data = "/9j/" + "A".repeat(L.posterChars - 4); }]) assert.equal(said(fine), "");
  for (const bad of ["", "x".repeat(41), "two\nlines", 7, null, undefined]) {
    assert.equal(said((p) => { p.videoName = bad; }), "videoName", String(bad));
    assert.equal(said((p, c) => { c.name = bad; }), "card 1: clip", String(bad));
  }
  for (const bad of [null, "secretword", {}, { ...STILL, more: 1 }, { ...STILL, w: 0 }, { ...STILL, h: 4097 }, { ...STILL, data: "" }, { ...STILL, data: "se?" }, { ...STILL, data: "/9j/" + "A".repeat(L.posterChars) }, { ...STILL, data: "R0lGODlh" }]) assert.equal(said((p, c) => { c.poster = bad; }), "card 1: clip");
  assert.equal(said((p) => { p.videoname = "x"; }), "its fields");
});

test("who is told of them: the clip's go only where the clip goes, and a pack without them answers as it always did", () => {
  const names = withNames(false).pack;
  const own = P.wrappedFor(names, "owner", "Mika");
  assert.deepEqual([own.videoName, own.cards[0].clip.name, own.cards[0].clip.poster], ["Paper film", "Kite film", STILL]);
  const viewer = P.wrappedFor(names, "viewer", "");
  assert.equal(viewer.videoName, "Paper film");
  assert.equal(JSON.stringify(viewer).includes("Kite film") || JSON.stringify(viewer).includes(STILL.data), false);
  const given = P.wrappedFor(withNames(true).pack, "viewer", "").cards[0].clip;
  assert.deepEqual([given.name, given.poster], ["Kite film", STILL]);
  const bare = P.wrappedFor(withClips({ c01: { viewer: true } }).pack, "owner", "Mika");
  assert.equal("videoName" in bare, false);
  assert.equal(Object.keys(bare.cards[0].clip).join(" "), "id bytes secs w h");
});

test("through the real answers: two stills as big as they may be are kept and answered whole, and stay out of the index kept for the pieces", async () => {
  const made = withClips({ c01: { viewer: true }, c02: { viewer: true, bytes: Buffer.concat([CLIP, Buffer.from("2")]) } });
  const still = (ch) => ({ w: 540, h: 960, data: "/9j/" + ch.repeat(L.posterChars - 4) });
  Object.assign(clipOf(made, "c01"), { name: "Kite film", poster: still("A") });
  Object.assign(clipOf(made, "c02"), { name: "Boat film", poster: still("B") });
  const w = world("all", { pack: made });
  const list = (await w.as("viewer", "wrapped", {})).data;
  assert.deepEqual(list.cards.filter((c) => c.clip).map((c) => [c.clip.name, c.clip.poster.data.length, c.clip.poster.data.slice(-1)]), [["Kite film", L.posterChars, "A"], ["Boat film", L.posterChars, "B"]]);
  const kept = w.fake.cache["wrap_ix_" + made.pack.v];
  assert.ok(JSON.stringify(kept).length < 20000, "the index alone");
  assert.equal((await w.as("viewer", "wrappedPieces", { v: made.pack.v, want: [[clipOf(made, "c01").id, 0]] })).data.parts.length, 1);
});

// ---------- the cover ----------

test("the cover: one of the cards' own, by its id, with a focus point; a look-only link is told of it only when it gets that picture", () => {
  const covered = (card, more = {}) => {
    const made = makePack();
    made.pack.cover = { ...made.pack.cards.find((c) => c.id === card).pics[0], focus: "50% 40%", ...more };
    return made.pack;
  };
  const said = (pack) => { const r = P.validateWrappedPack(pack); return r.ok ? "" : r.message; };
  assert.equal(said(covered("c01")), "");
  for (const bad of [{ focus: "" }, { focus: "50%" }, { focus: "50% 140%" }, { focus: "url(x) 5%" }, { focus: 5 }, { id: "f".repeat(32) }, { bytes: 7 }, { more: 1 }]) assert.equal(said(covered("c01", bad)), "cover", JSON.stringify(bad));
  for (const bad of [null, "secretword", []]) assert.equal(said({ ...makePack().pack, cover: bad }), "cover");
  assert.equal(said({ ...makePack().pack, cover: { ...makePack().pack.css, focus: "50% 40%" } }), "cover", "not the styles");
  const shown = covered("c01");
  for (const view of ["owner", "person", "viewer"]) assert.deepEqual(P.wrappedFor(shown, view, "").cover, shown.cover);
  const hidden = covered("c05");
  const its = hidden.cover.id;
  assert.equal(hidden.cards.filter((c) => c.viewer).some((c) => c.pics.some((p) => p.id === its)), false);
  assert.deepEqual(P.wrappedFor(hidden, "owner", "").cover, hidden.cover);
  assert.equal(JSON.stringify(P.wrappedFor(hidden, "viewer", "")).includes(its), false);
  assert.equal(P.wrappedAllowed(hidden, "viewer")[its], undefined);
  assert.equal("cover" in P.wrappedFor(makePack().pack, "owner", ""), false);
});

test("a still of the video's own for its large button: a small JPEG with a focus point, sent to everyone; not in the cache's copy", () => {
  const { pack } = makePack();
  const videoStill = { ...pack.poster, focus: "50% 30%" };
  assert.equal(P.validateWrappedPack({ ...pack, videoStill }).ok, true);
  for (const bad of [null, pack.poster, { ...videoStill, focus: "top" }, { ...videoStill, data: "secretword" }, { ...videoStill, more: 1 }]) assert.equal(P.validateWrappedPack({ ...pack, videoStill: bad }).message, "videoStill");
  for (const view of ["owner", "person", "viewer"]) assert.deepEqual(P.wrappedFor({ ...pack, videoStill }, view, "").videoStill, videoStill);
  assert.equal("videoStill" in P.wrappedFor(pack, "owner", ""), false);
  assert.equal("videoStill" in P.wrappedBare({ ...pack, videoStill }), false);
});

// ---------- the whole video more ("extra") ----------

const FIRST_TRY = Buffer.concat([CLIP, Buffer.from("an earlier cut")]);
const withExtra = (more = {}, bytes = FIRST_TRY) => makePack({ edit: (pack, keep) => {
  pack.extra = { ...keep(bytes), secs: 80, w: 720, h: 1280, viewer: false, name: "First try", still: { ...STILL, focus: "50% 20%" }, ...more };
} });

test("a pack may have one whole video more, on no card: checked field by field, up to 19 pieces; a pack without one is as it was", () => {
  const said = (edit) => {
    const { pack } = withExtra();
    edit(pack.extra, pack);
    const r = P.validateWrappedPack(pack);
    return r.ok ? "" : r.message;
  };
  for (const fine of [() => {}, (x) => { delete x.still; }, (x) => { x.viewer = true; }, (x) => { x.bytes = 15000000; }, (x) => { x.bytes = 15390000; }]) assert.equal(said(fine), "", String(fine));
  assert.equal(L.extraPieces, 19);
  assert.ok(P.wrappedPartChars(15000000).length <= L.extraPieces, "15 MB");
  for (const bad of [
    (x) => { delete x.name; }, (x) => { x.name = ""; }, (x) => { x.name = "x".repeat(41); }, (x) => { x.name = "two\nlines"; }, (x) => { x.more = 1; }, (x) => { delete x.viewer; }, (x) => { x.viewer = "yes"; },
    (x) => { x.bytes = 15390001; }, (x) => { x.secs = 0; }, (x) => { x.secs = 601; }, (x) => { x.w = 0; }, (x) => { x.h = 1.5; }, (x) => { x.id = "secretword"; },
    (x) => { x.still = null; }, (x) => { delete x.still.focus; }, (x) => { x.still.focus = "top"; }, (x) => { x.still.data = "secretword"; }, (x) => { x.poster = STILL; },
    (x, p) => { p.extra = null; }, (x, p) => { p.extra = [x]; }, (x, p) => { p.extra = "secretword"; },
    (x, p) => { Object.assign(x, { id: p.video.id, bytes: p.video.bytes }); }, (x, p) => { Object.assign(x, p.css); }, (x, p) => { Object.assign(x, p.cards[4].tree); }, (x, p) => { Object.assign(x, p.cards[4].pics[0]); },
    (x, p) => { p.cards[0].clip = { id: x.id, bytes: x.bytes, secs: 3, w: 180, h: 320, viewer: true }; },
  ]) assert.equal(said(bad), "extra", String(bad));
  const plain = makePack().pack;
  for (const view of ["owner", "person", "viewer"]) assert.equal("extra" in P.wrappedFor(plain, view, ""), false);
  assert.equal("extra" in P.wrappedBare(plain), false);
});

test("who is told of the extra video, and may ask for it: a look-only link only when it is marked for it, and it is told nothing else", async () => {
  for (const viewer of [false, true]) {
    const made = withExtra({ viewer }, Buffer.concat([FIRST_TRY, Buffer.alloc(900000, 7)])); // two pieces
    const { extra, v } = made.pack;
    assert.equal(P.wrappedAssets(made.pack).pop().id, extra.id, "last of all");
    assert.equal(P.wrappedBare(made.pack).extra.still, undefined, "its still is not in the cache's copy");
    for (const view of ["owner", "person", "viewer"]) {
      const gets = view !== "viewer" || viewer;
      const { viewer: own, ...shown } = extra;
      assert.deepEqual(P.wrappedFor(made.pack, view, "").extra, gets ? shown : undefined, view);
      assert.equal(P.wrappedAllowed(made.pack, view)[extra.id], gets ? true : undefined, view);
    }
    const w = world("all", { pack: made });
    const want = [[extra.id, 0], [extra.id, 1]];
    for (const who of ["Mika", "Tess"]) {
      const got = [];
      for (const one of want) got.push((await w.as(who, "wrappedPieces", { v, want: [one] })).data.parts[0][2]);
      assert.equal(idOf(Buffer.from(got.join(""), "base64")), extra.id, who);
    }
    const list = JSON.stringify(await w.as("viewer", "wrapped", {}));
    for (const word of [extra.id, "First try", STILL.data, '"extra"']) assert.equal(list.includes(word), viewer, word);
    const said = await w.as("viewer", "wrappedPieces", { v, want });
    if (viewer) assert.deepEqual(said.data.parts.map((p) => [p[0], p[1]]), want);
    else assert.equal(JSON.stringify(said), JSON.stringify(await w.as("viewer", "wrappedPieces", { v, want: [["f".repeat(32), 0], ["f".repeat(32), 1]] })));
    assert.equal(JSON.stringify(await w.as("viewer", "load")).includes(extra.id), false);
  }
  for (const v of [1, "true", {}, null]) {
    const loose = withExtra({ viewer: v }).pack;
    assert.equal("extra" in P.wrappedFor(loose, "viewer", ""), false);
    assert.equal(P.wrappedAllowed(loose, "viewer")[loose.extra.id], undefined);
  }
});

test("a pack from before there was an extra video stays readable beside one with it: up, back, and clean spares both", async () => {
  const w = empty();
  const old = withClips({ c02: { viewer: true } });
  const next = withExtra();
  await upload(w, old);
  assert.equal((await w.as("Mika", "wrappedPublish", { pack: old.pack })).ok, true);
  await w.as("Mika", "wrappedSwitch", { to: "owner" });
  w.fake.ms += 60000;
  await upload(w, next);
  assert.equal((await w.as("Mika", "wrappedPublish", { pack: next.pack })).ok, true);
  w.fake.ms += 60000;
  assert.deepEqual((await w.as("Mika", "wrappedClean")).data, { cleared: 0 });
  for (const made of [old, next]) {
    w.fake.ms += 60000;
    assert.equal((await w.as("Mika", "wrappedLive", { v: made.pack.v })).ok, true);
    const m = (await w.as("Mika", "wrapped", {})).data;
    assert.deepEqual([m.v, m.extra && m.extra.name], [made.pack.v, made === next ? "First try" : undefined]);
  }
});

// ---------- the locked files' keys (js/wrappedlock.js) ----------

const LOCK = { a: Buffer.alloc(32, 0xfb).toString("base64"), p: Buffer.alloc(32, 0xfe).toString("base64"), base: "/made-up/" };
const LOCKS = "WRAPPED_LOCKS";
// world() with a lock on its pack; on: false leaves it off.
function lockedWorld(sw, { on = true, pack = makePack() } = {}) {
  const w = world(sw, { pack, lock: { ...LOCK, on } });
  assert.equal(JSON.parse(w.fake.props[LOCKS])[w.pack.v].on, on);
  return w;
}
const cutOf = (w) => w.pack.piece / 4;
const putArgs = (w, over = {}) => ({ v: w.pack.v, ...LOCK, cut: cutOf(w), ...over });

test("the seed's lock leaves nothing behind but the property: no read, no count, nothing kept", () => {
  const w = lockedWorld("all");
  assert.deepEqual([w.fake.sheets.calls, Object.keys(w.fake.cache).filter((k) => k.startsWith("wrap_")), w.fake.calls], [[], [], world("all").fake.calls], "but for what making the links asks");
  assert.equal(LOCKS in world("all").fake.props, false);
  assert.throws(() => fakeWith({ switch: "all", pack: w.pack, assets: w.assets, lock: { ...LOCK, base: "made-up", on: true } }), /seed\.wrapped\.lock: .*\(base\)/);
});

test("asked without lock: true, the answer is what it was before there were locks, with one up and on", async () => {
  const made = makePack({ videoBytes: 1620100 });
  const plain = world("all", { pack: made });
  const w = lockedWorld("all", { pack: made });
  for (const who of ["Mika", "Aron", "viewer"]) {
    for (const args of [{}, { v: made.pack.v }, { lead: true }, { lock: false }, { lock: "true" }, { lock: 1, lead: true }, { v: made.pack.v, lock: {} }]) {
      const [a, b] = [await plain.as(who, "wrapped", args), await w.as(who, "wrapped", args)];
      assert.equal(a.ok, true);
      assert.equal(JSON.stringify(b), JSON.stringify(a), who + JSON.stringify(args));
      plain.fake.ms += 60000;
      w.fake.ms += 60000;
    }
    const want = [[made.pack.css.id, 0]];
    assert.deepEqual(await w.as(who, "wrappedPieces", { v: made.pack.v, want, lock: true }), await plain.as(who, "wrappedPieces", { v: made.pack.v, want }));
    // load carries the section's entry and no lock; both at one minute of the same clock.
    assert.deepEqual((await w.as(who, "load", { lock: true })).data.trip.wrapped, (await plain.as(who, "load")).data.trip.wrapped);
  }
});

test("asked with it: the owner and a person get both keys and what is hidden; a look-only link one key, and no sign of the rest", async () => {
  const w = lockedWorld("all", { pack: withClips({ c01: { viewer: false } }) });
  const hid = Array.from(P.wrappedHidden(w.pack));
  assert.equal(hid.length, 4, "two cards, a picture, a clip");
  const both = { cut: 270000, base: "/made-up/", a: LOCK.a, p: LOCK.p, hid };
  for (const who of ["Mika", "Aron", "viewer"]) {
    for (const args of [{ lock: true }, { lock: true, v: w.pack.v }, { lock: true, lead: true }]) {
      const r = await w.as(who, "wrapped", args);
      const { lock, ...rest } = r.data;
      assert.deepEqual(lock, who === "viewer" ? { cut: 270000, base: "/made-up/", a: LOCK.a } : both, who);
      assert.equal("parts" in rest, false, "the pieces come from the host");
      const { lock: _l, lead: _n, ...without } = args;
      assert.deepEqual(rest, (await w.as(who, "wrapped", without)).data, "and nothing else is changed");
      if (who !== "viewer") continue;
      const text = JSON.stringify(r);
      assert.equal(text.includes(LOCK.p), false);
      for (const id of hid) assert.equal(text.includes(id), false);
      assert.equal(/"hid"|"p"/.test(text), false);
    }
  }
});

test("every gate that was there still decides: whoever may not have the section is told nothing of a lock", async () => {
  for (const sw of ["off", "owner", "all"]) {
    const w = lockedWorld(sw);
    for (const who of HOLDERS.filter((h) => !OPEN[sw].includes(h))) {
      const unknown = await w.as(who, "noSuchThing");
      if (who === "none") assert.equal(unknown.error, "bad_key");
      for (const args of [{ lock: true }, { lock: true, v: w.pack.v }]) assert.equal(JSON.stringify(await w.as(who, "wrapped", args)), JSON.stringify(unknown), sw + " " + who);
    }
    for (const who of OPEN[sw]) assert.ok((await w.as(who, "wrapped", { lock: true, v: w.pack.v })).data.lock, sw + " " + who);
  }
});

test("a lock that is off, gone, damaged or another version's is no lock: the pieces come as they always did", async () => {
  const made = makePack({ videoBytes: 1620100 });
  const plain = (await world("all", { pack: made }).as("Aron", "wrapped", { lead: true })).data;
  const change = (f) => (w) => {
    const all = JSON.parse(w.fake.props[LOCKS]);
    f(all, made.pack.v);
    w.fake.props[LOCKS] = JSON.stringify(all);
  };
  const cases = {
    off: (w) => w.as("Mika", "wrappedLockTurn", { v: made.pack.v, to: "off" }),
    gone: (w) => w.as("Mika", "wrappedLockTurn", { v: made.pack.v, to: "gone" }),
    absent: (w) => { delete w.fake.props[LOCKS]; },
    unreadable: (w) => { w.fake.props[LOCKS] = "{"; },
    list: (w) => { w.fake.props[LOCKS] = "[]"; },
    another: change((all, v) => { all["0".repeat(12)] = all[v]; delete all[v]; }),
    "on, in words": change((all, v) => { all[v].on = "true"; }),
    "no key": change((all, v) => { delete all[v].p; }),
    "no path": change((all, v) => { all[v].base = "//example.test/"; }),
    "a cut nobody makes": change((all, v) => { all[v].cut = 1000; }),
    "hidden ids that are none": change((all, v) => { all[v].hid = ["x"]; }),
  };
  for (const [name, turn] of Object.entries(cases)) {
    const w = lockedWorld("all", { pack: made });
    await turn(w);
    assert.deepEqual((await w.as("Aron", "wrapped", { lead: true, lock: true })).data, plain, name);
    assert.equal((await w.as("Aron", "wrapped", { v: made.pack.v, lock: true })).data.lock, undefined, name);
  }
});

test("wrappedLockPut, Turn and Get: put turned off, turned, read by the owner, deleted; status says how it stands and nothing more", async () => {
  const w = world("owner");
  const v = w.pack.v;
  const status = async () => (await w.as("Mika", "wrappedStatus")).data;
  assert.equal((await status()).lock, "none");
  assert.deepEqual((await w.as("Mika", "wrappedLockPut", putArgs(w))).data, { v, hid: 3 });
  assert.equal((await status()).lock, "off");
  assert.equal((await w.as("Mika", "wrapped", { v, lock: true })).data.lock, undefined, "off until it is turned on");
  const other = { a: Buffer.alloc(32, 1).toString("base64"), p: Buffer.alloc(32, 2).toString("base64") };
  assert.equal((await w.as("Mika", "wrappedLockPut", putArgs(w, other))).ok, true, "while it is off another may take its place");
  assert.deepEqual((await w.as("Mika", "wrappedLockTurn", { v, to: "on" })).data, { v, lock: "on" });
  assert.deepEqual((await w.as("Mika", "wrappedLockGet", { v })).data, { v, ...LOCK, ...other, cut: 270000, on: true, hid: Array.from(P.wrappedHidden(w.pack)) });
  const st = await status();
  assert.equal(st.lock, "on");
  for (const secret of [other.a, other.p, LOCK.base]) assert.equal(JSON.stringify(st).includes(secret), false);
  const kept = w.fake.props[LOCKS];
  const no = await w.as("Mika", "wrappedLockPut", putArgs(w));
  assert.deepEqual([no.ok, no.error, no.message], [false, "bad_input", "That pack’s lock is on. Turn it off first."]);
  assert.equal(w.fake.props[LOCKS], kept);
  for (const to of [undefined, "ON", true, "none"]) assert.equal((await w.as("Mika", "wrappedLockTurn", { v, to })).error, "bad_input");
  assert.equal(w.fake.props[LOCKS], kept);
  assert.deepEqual((await w.as("Mika", "wrappedLockTurn", { v, to: "gone" })).data, { v, lock: "gone" });
  assert.equal(w.fake.props[LOCKS], "{}");
  for (const [action, args] of [["wrappedLockTurn", { v, to: "gone" }], ["wrappedLockTurn", { v, to: "on" }], ["wrappedLockGet", { v }], ["wrappedLockGet", {}], ["wrappedLockGet", { v: "__proto__" }]]) {
    const r = await w.as("Mika", action, args);
    assert.deepEqual([r.ok, r.error, r.message], [false, "not_found", "There is no lock for that pack."], action);
  }
  // Without the books it can still be turned off and deleted.
  const l = lockedWorld("owner");
  delete l.fake.props.WRAPPED_BOOKS;
  assert.equal((await l.as("Mika", "wrappedLockTurn", { v: l.pack.v, to: "off" })).ok, true);
  assert.equal((await l.as("Mika", "wrappedLockPut", putArgs(l))).error, "needs_migrate");
});

test("wrappedLockPut refuses what is not right, says which field, and never what was in it", async () => {
  const w = world("owner");
  const odd = "secretsecret";
  const cases = [
    ["v", { v: "0".repeat(12) }], ["v", { v: undefined }], ["a", { a: odd }], ["a", { a: undefined }], ["a", { a: LOCK.a.slice(0, 43) }], ["a", { a: LOCK.a + "=" }], ["p", { p: LOCK.a }], ["p", { p: odd }],
    ["base", { base: "/" + odd }], ["base", { base: "/../" }], ["base", { base: "https://example.test/x/" }], ["base", { base: "/Made/" }], ["base", { base: undefined }],
    ["cut", { cut: 135000 }], ["cut", { cut: "270000" }], ["cut", { cut: 1080000 }], ["cut", {  cut: undefined }],
  ];
  for (const [field, over] of cases) {
    const args = putArgs(w, over);
    const r = await w.as("Mika", "wrappedLockPut", args);
    assert.deepEqual([r.ok, r.error, r.message], [false, "bad_input", "That lock can’t be used (" + field + ")."]);
    for (const sent of Object.values(args)) if (typeof sent === "string" && sent.length > 2) assert.equal(JSON.stringify(r).includes(sent), false);
  }
  assert.equal(LOCKS in w.fake.props, false);
  assert.deepEqual((await w.as("Mika", "wrappedLockGet", { v: w.pack.v })).error, "not_found");
  // Half pieces: a cut of its own.
  const half = world("owner", { pack: makePack({ edit: (p) => { p.piece = 540000; } }) });
  assert.equal((await half.as("Mika", "wrappedLockPut", putArgs(half, { cut: 270000 }))).ok, false);
  assert.equal((await half.as("Mika", "wrappedLockPut", putArgs(half))).ok, true);
});

test("at most 120 hidden ids; two entries of the largest kind fit in one Script Property", async () => {
  const many = (n) => makePack({ edit: (pack, keep) => {
    const pics = Array.from({ length: n - 3 }, (_, i) => keep(Buffer.from("hidden " + i)));
    for (let i = 0; i * 24 < pics.length; i++) pack.cards.push({ ...clone(pack.cards[4]), id: "c" + (10 + i), pics: pics.slice(i * 24, i * 24 + 24) });
  } });
  const w = world("owner", { pack: many(120) });
  assert.deepEqual((await w.as("Mika", "wrappedLockPut", putArgs(w, { base: "/" + "a".repeat(39) + "/" }))).data, { v: w.pack.v, hid: 120 });
  assert.ok(w.fake.props[LOCKS].length * 2 < 9 * 1024, String(w.fake.props[LOCKS].length));
  const over = world("owner", { pack: many(121) });
  const r = await over.as("Mika", "wrappedLockPut", putArgs(over));
  assert.deepEqual([r.ok, LOCKS in over.fake.props], [false, false]);
});

test("another pack up, or one before it again: a lock is given for its own pack only, and those of packs that are neither are dropped", async () => {
  const w = lockedWorld("all");
  const v1 = w.pack.v;
  const next = async (salt) => {
    const made = makePack({ salt });
    await upload(w, made);
    assert.equal((await w.as("Mika", "wrappedPublish", { pack: made.pack })).ok, true);
    w.fake.ms += 60000;
    return made.pack.v;
  };
  const held = () => Object.keys(JSON.parse(w.fake.props[LOCKS]));
  const given = async () => (await w.as("Aron", "wrapped", { lock: true, v: JSON.parse(w.fake.props.WRAPPED_LIVE).v })).data.lock;
  const v2 = await next("two");
  assert.deepEqual([held(), await given()], [[v1], undefined], "kept for going back, not given for the new one");
  assert.equal((await w.as("Mika", "wrappedLockPut", { v: v1, ...LOCK, cut: 270000 })).ok, false, "only for the one that is up");
  const second = { a: Buffer.alloc(32, 3).toString("base64"), p: Buffer.alloc(32, 4).toString("base64") };
  assert.equal((await w.as("Mika", "wrappedLockPut", { v: v2, ...LOCK, ...second, cut: 270000 })).ok, true);
  assert.deepEqual(held().sort(), [v1, v2].sort());
  await w.as("Mika", "wrappedLockTurn", { v: v2, to: "on" });
  assert.equal((await given()).a, second.a);
  w.fake.ms += 60000;
  assert.equal((await w.as("Mika", "wrappedLive", { v: v1 })).ok, true);
  assert.equal((await given()).a, LOCK.a, "back to the first, with its own");
  w.fake.ms += 60000;
  assert.equal((await w.as("Mika", "wrappedLive", { v: v2 })).ok, true);
  const v3 = await next("three");
  assert.deepEqual([held(), await given()], [[v2], undefined], "the first is neither now");
  // One left by hand goes with the next put too.
  w.fake.props[LOCKS] = JSON.stringify({ ...JSON.parse(w.fake.props[LOCKS]), [v1]: JSON.parse(w.fake.props[LOCKS])[v2] });
  assert.equal((await w.as("Mika", "wrappedLockPut", { v: v3, ...LOCK, cut: 270000 })).ok, true);
  assert.deepEqual(held().sort(), [v2, v3].sort());
});

// `then` runs once, in the middle of a request: when it calls that function.
function during(w, name, then) {
  const was = w.fake.world[name];
  w.fake.world[name] = (...args) => {
    w.fake.world[name] = was;
    then();
    return was(...args);
  };
}

test("a lock turned off or deleted while a publish, a lock or a turn is under way stays so", async () => {
  const publish = (w) => w.as("Mika", "wrappedPublish", { pack: w.pack });
  const set = (w, f) => () => { const all = JSON.parse(w.fake.props[LOCKS]); f(all, w.pack.v); w.fake.props[LOCKS] = JSON.stringify(all); };
  const held = (w) => JSON.parse(w.fake.props[LOCKS])[w.pack.v];
  const gone = lockedWorld("all");
  during(gone, "wrappedPackRow", set(gone, (all, v) => { delete all[v]; }));
  assert.equal((await publish(gone)).ok, true);
  assert.equal(held(gone), undefined, "deleted");
  const off = lockedWorld("all");
  during(off, "wrappedPackRow", set(off, (all, v) => { all[v].on = false; }));
  assert.equal((await publish(off)).ok, true);
  assert.equal(held(off).on, false, "turned off");
  // wrappedLockPut: one turned on meanwhile is not replaced; the one before, deleted meanwhile, does not come back.
  const put = lockedWorld("all", { on: false });
  const other = { a: Buffer.alloc(32, 5).toString("base64"), p: Buffer.alloc(32, 6).toString("base64") };
  during(put, "wrappedLockEntry", set(put, (all, v) => { all[v].on = true; }));
  assert.equal((await put.as("Mika", "wrappedLockPut", putArgs(put, other))).message, "That pack’s lock is on. Turn it off first.");
  assert.deepEqual([held(put).a, held(put).on], [LOCK.a, true]);
  const prev = lockedWorld("all", { on: false });
  const v0 = "0".repeat(12);
  prev.fake.props.WRAPPED_PREV = JSON.stringify({ ...JSON.parse(prev.fake.props.WRAPPED_LIVE), v: v0 });
  set(prev, (all, v) => { all[v0] = all[v]; })();
  during(prev, "wrappedLockEntry", set(prev, (all) => { delete all[v0]; }));
  assert.equal((await prev.as("Mika", "wrappedLockPut", putArgs(prev, other))).ok, true);
  assert.deepEqual(Object.keys(JSON.parse(prev.fake.props[LOCKS])), [prev.pack.v]);
  // wrappedLockTurn, deleted after the request's first read.
  const turn = lockedWorld("all", { on: false });
  during(turn, "wrappedLockTurn_", () => { turn.fake.props[LOCKS] = "{}"; });
  assert.equal((await turn.as("Mika", "wrappedLockTurn", { v: turn.pack.v, to: "on" })).error, "not_found");
  assert.equal(turn.fake.props[LOCKS], "{}");
});

test("every lock deleted at once: by the owner alone, with no pack up, with the property damaged or absent", async () => {
  const all = { all: true, to: "gone" };
  const two = (w) => { const o = JSON.parse(w.fake.props[LOCKS]); w.fake.props[LOCKS] = JSON.stringify({ ...o, ["0".repeat(12)]: o[w.pack.v] }); };
  for (const [name, packs, spoil] of [["two packs", 2, two], ["none up", 1, (w) => { delete w.fake.props.WRAPPED_LIVE; }], ["damaged", 0, (w) => { w.fake.props[LOCKS] = w.fake.props[LOCKS].slice(0, -1); }], ["absent", 0, (w) => { delete w.fake.props[LOCKS]; }], ["no books", 1, (w) => { delete w.fake.props.WRAPPED_BOOKS; }]]) {
    const w = lockedWorld("all");
    spoil(w);
    assert.deepEqual((await w.as("Mika", "wrappedLockTurn", all)).data, { lock: "gone", packs }, name);
    assert.equal(w.fake.props[LOCKS], "{}", name);
    assert.equal((await w.as("Mika", "wrappedStatus")).data.lock, "none", name);
  }
  const w = lockedWorld("all");
  const kept = w.fake.props[LOCKS];
  for (const who of HOLDERS.filter((h) => h !== "Mika")) assert.equal(JSON.stringify(await w.as(who, "wrappedLockTurn", all)), JSON.stringify(await w.as(who, "noSuchThing")), who);
  for (const args of [{ all: true, to: "off" }, { all: true, to: "on" }, { all: true }, { all: "true", to: "gone" }, { all: false, to: "gone" }, { all: 1, to: "gone", v: w.pack.v }, { ...all, v: w.pack.v }]) assert.equal((await w.as("Mika", "wrappedLockTurn", args)).error, "bad_input", JSON.stringify(args));
  assert.equal(w.fake.props[LOCKS], kept);
});

test("hid is exactly what a look-only link may not have; a picture on a card it does get is not in it", () => {
  const packs = [makePack(), withClips({ c01: { viewer: false }, c05: { viewer: false } }), withClips({ c02: { viewer: true } }), withExtraOf(false), withExtraOf(true)];
  for (const { pack, shared, only } of packs) {
    const hid = Array.from(P.wrappedHidden(pack));
    const may = Object.keys(P.wrappedAllowed(pack, "viewer"));
    assert.deepEqual([...hid, ...may].sort(), Array.from(P.wrappedAssets(pack), (a) => a.id).sort());
    assert.equal(hid.some((id) => may.includes(id)), false);
    assert.deepEqual(hid, [...hid].sort());
    assert.equal(hid.includes(shared.id), false, "on c04 and on c01");
    assert.equal(hid.includes(only.id), true);
    assert.equal(hid.includes(pack.extra ? pack.extra.id : ""), !!pack.extra && !pack.extra.viewer);
  }
});
function withExtraOf(viewer) {
  return makePack({ edit: (pack, keep) => { pack.extra = { ...keep(Buffer.from("an earlier cut")), secs: 2, w: 180, h: 320, viewer, name: "First try" }; } });
}

test("the keys are nowhere but in WRAPPED_LOCKS and the answers that may have them: no load, status, piece, error, cache, book or log", async () => {
  const w = lockedWorld("all");
  const forms = [LOCK.a, LOCK.p, encodeURIComponent(LOCK.a), encodeURIComponent(LOCK.p), Buffer.from(LOCK.a, "base64").toString("hex"), Buffer.from(LOCK.p, "base64").toString("hex")];
  const none = (what, text) => { for (const f of forms) assert.equal(text.includes(f), false, what); };
  for (const who of HOLDERS) {
    none(who + " load", JSON.stringify(await w.as(who, "load", { lock: true })));
    none(who + " rev", JSON.stringify(await w.as(who, "rev", { lock: true })));
    none(who + " history", JSON.stringify(await w.as(who, "history", {})));
    none(who + " pieces", JSON.stringify(await w.as(who, "wrappedPieces", { v: w.pack.v, want: [[w.pack.css.id, 0]], lock: true })));
    if (who !== "Mika") for (const a of ["wrappedLockGet", "wrappedLockPut", "wrappedLockTurn"]) none(who + " " + a, JSON.stringify(await w.as(who, a, putArgs(w))));
  }
  none("status", JSON.stringify(await w.as("Mika", "wrappedStatus")));
  w.fake.ms += 60000;
  await w.as("Mika", "wrapped", { lock: true });
  // Errors with a key in the request and in the error's own words.
  const boom = () => { throw new Error("no such thing " + LOCK.a + " or " + LOCK.p); };
  await w.as("Mika", "wrappedLockTurn", { v: w.pack.v, to: "off" });
  for (const name of ["wrappedLockEntry", "nowIso_", "setProp_"]) {
    const was = w.fake.world[name];
    w.fake.world[name] = boom;
    const r = await w.as("Mika", "wrappedLockPut", putArgs(w));
    w.fake.world[name] = was;
    assert.deepEqual([r.ok, r.error], [false, "busy"], name);
    none(name, JSON.stringify(r));
  }
  w.fake.sheets.fails = () => true;
  Object.keys(w.fake.cache).filter((k) => k.startsWith("wrap_")).forEach((k) => delete w.fake.cache[k]);
  none("a failing book", JSON.stringify(await w.as("Mika", "wrappedLockPut", putArgs(w))));
  w.fake.sheets.fails = null;
  // Any other part of the backend that quotes one: blanked, the '+' and '/' in it too.
  w.fake.world.reportError_("elsewhere", new Error("it had " + LOCK.a + " and " + LOCK.p));
  assert.ok(w.fake.consoleLines.length >= 4, "there was something to look at");
  none("the log", w.fake.consoleLines.join("\n"));
  none("the cache", JSON.stringify(w.fake.cache));
  none("the books", JSON.stringify(w.fake.sheets.books));
  none("the trip Sheet", JSON.stringify(w.fake.tables));
  none("the properties", JSON.stringify({ ...w.fake.props, [LOCKS]: "" }));
  // The connector's replies go through the same list.
  assert.ok([LOCK.a, LOCK.p].every((k) => w.fake.world.secretsAnywhere_().includes(k)));
  w.fake.props[LOCKS] = "{";
  assert.ok(Array.isArray(Array.from(w.fake.world.secretsAnywhere_())), "unreadable: the rest of the list stands");
});

test("load asks for no lock: the property is read only for the section's own actions", async () => {
  const w = lockedWorld("all");
  for (const who of ["Mika", "viewer"]) {
    w.fake.propReads.length = 0;
    await w.as(who, "load");
    assert.equal(w.fake.propReads.some((k) => k.includes(LOCKS)), false, who);
  }
});
