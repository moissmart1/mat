/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// What there is to do on a card (scripts/wrapped-play.mjs), as the tool packs
// and checks it: which attributes go together, what a screen reader is told, and
// that such a pack goes up only to a backend that takes it. Made-up cards only.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { packPage, privateWordsOf, treesOf } from "../scripts/wrapped-lib.mjs";
import { run, writePack } from "../scripts/wrapped.mjs";
import { kindsOf, playFault } from "../scripts/wrapped-play.mjs";
import { writtenBackendStamp } from "../scripts/release-lib.mjs";

const require = createRequire(import.meta.url);
const P = require("../backend/Pure.js");
const { load } = require("./fixtures/wrapped/fixture.cjs");
const { withPlay } = require("./fixtures/wrapped/play.cjs");
const { createFakeBackend } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");
const pic = (name) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 7, 0x4a, 0x46, 0x49, 0x46, 0, 0xff, 0xda, 0, 2]), Buffer.from(name), Buffer.from([0xff, 0xd9])]);
const el = (t, a = {}, ...k) => ({ t, a, k });
const card = (a, ...k) => el("section", { class: "card", ...a }, ...k);
const film = (secs = 9) => ({ bytes: Buffer.alloc(900, 7), secs, w: 180, h: 320 });
const build = (cards, { side = {}, clips } = {}) => packPage({
  cards, css: ".fact{margin:0}", sidecar: { label: "Ferry, wrapped", title: { word: "FERRY", side: "made up", name: "The Ferry", dates: "2037" }, people: { m: "Mika" }, cards: side },
  readPicture: pic, readFont: () => Buffer.from("x"), video: { bytes: Buffer.alloc(5000, 1), secs: 2, w: 180, h: 320 }, clips, poster: { w: 540, h: 960, bytes: pic("poster") },
});
const inParts = { side: { c01: { clip: "secretword.mp4" } }, clips: { c01: film() } };

// The cards of play.cjs as trees, to be spoilt one thing at a time.
const good = () => {
  const { pack, assets } = load({ change: withPlay() });
  const trees = pack.cards.map((c) => JSON.parse(assets[c.tree.id]));
  return Object.fromEntries(["opener", "glide", "strip", "days", "scale", "faces", "lines", "list", "closer"].map((name, i) => [name, { tree: trees[i], secs: pack.cards[i].clip ? pack.cards[i].clip.secs : 0 }]));
};
const all = (tree) => (typeof tree === "string" ? [] : [tree, ...(tree.k || []).flatMap(all)]);
const first = (tree, k, v) => all(tree).find((o) => o.a && k in o.a && (v === undefined || o.a[k] === v));

test("cards with one of each thing to do: the tool, its check and the backend take them", () => {
  const cards = good();
  for (const [name, { tree, secs }] of Object.entries(cards)) assert.equal(playFault(tree, secs), "", name);
  assert.deepEqual(Object.fromEntries(Object.entries(cards).map(([name, { tree }]) => [name, kindsOf(tree).join(", ")])), {
    opener: "", glide: "slide", strip: "scrub", days: "scrub", scale: "guess", faces: "2 ask", lines: "2 ask, 2 part", list: "3 mark", closer: "tally",
  });
  const used = new Set(Object.values(cards).flatMap(({ tree }) => all(tree)).flatMap((o) => Object.keys(o.a || {})));
  assert.deepEqual(Object.keys(P.WRAPPED_DATA_FORM_).filter((k) => !used.has(k)), ["stay"], "every one of them is used here; stay is in withStay()");
});

test("attributes that do not go together: each is refused with its rule, and never with what the card says", () => {
  const cases = [
    // [card, what is done to it, the reason]
    ["glide", (t) => delete first(t, "slide").a.on, /data-slide needs data-on/],
    ["glide", (t) => (first(t, "slide").a.to = "2"), /past the card's last/],
    ["glide", (t) => (first(t, "slide").a.to = "0"), /goes nowhere/],
    ["glide", (t) => delete first(t, "slide").a.slide, /data-on with no data-slide or data-guess/],
    ["glide", (t) => first(t, "slide").k.push({ t: "button", a: { act: "again" }, k: ["x"] }), /button inside something to drag/],
    ["glide", (t) => first(t, "slide").k.push({ t: "i", a: { slide: "", on: "0", to: "1" } }), /one thing to drag in another/],
    ["glide", (t) => (first(t, "slide").a.scrub = ""), /one thing to drag in another/],
    ["glide", (t) => (t.a.slide = ""), /data-slide goes on something in the card/],
    ["strip", (t) => delete first(t, "scrub").a.stops, /data-scrub needs data-stops/],
    ["days", (t) => delete first(t, "scrub").a.stops, /data-scrub needs data-stops/],
    ["strip", (t) => (first(t, "scrub").a.stops = "4"), /a stop with no data-s/],
    ["strip", (t) => (first(t, "scrub").a.stops = "2"), /data-s past the last stop/],
    ["strip", (t) => delete first(t, "scrub").a.scrub, /with no data-scrub/],
    ["days", (t) => (first(t, "scrub").a.stops = "4"), /more stops than the card has steps/],
    ["scale", (t) => delete first(t, "guess").a.unit, /data-guess needs data-unit/],
    ["scale", (t) => delete first(t, "guess").a.label, /data-guess needs an aria-label/],
    ["scale", (t) => (t.a.steps = "1"), /no step after it for the answer/],
    ["scale", (t) => (first(t, "guess").a.min = "1000"), /its scale is empty/],
    ["scale", (t) => (first(t, "guess").a.start = "1001"), /starts outside its scale/],
    ["scale", (t) => t.k.push({ ...first(t, "guess") }), /two of data-guess/],
    ["scale", (t) => delete first(t, "guess-from").a.late, /data-guess-from needs/],
    ["faces", (t) => (first(t, "ask").a.right = "secretword"), /none of the card's choices/],
    ["faces", (t) => delete first(t, "ask").a.right, /data-ask needs data-right/],
    ["faces", (t) => all(t).filter((o) => o.a && "pick" in o.a).forEach((o) => delete o.a.pick), /none of the card's choices/],
    ["faces", (t) => (first(t, "ask", "2").a.told = "2"), /answered before it is asked/],
    ["faces", (t) => (first(t, "ask", "2").a.told = "6"), /past the card's last step/],
    ["faces", (t) => (first(t, "ask", "2").a.ask = "1"), /begins before the one before it/],
    ["faces", (t) => (first(t, "pick", "hat").a.pick = "kite"), /the same key/],
    ["faces", (t) => (first(t, "pick", "hat").t = "p"), /a choice is a button/],
    ["faces", (t) => (first(t, "pick", "hat").a.pick = "secret word"), /a choice is a button with a key/],
    ["lines", (t) => (first(t, "part").a.part = "2,2"), /ends before it begins/],
    ["lines", (t) => (first(t, "part-told").a["part-told"] = "15,15.9"), /data-part-told past the end of the video/],
    ["lines", (t) => delete first(t, "part-told").a.part, /data-part-told with no data-part/],
    ["lines", (t) => (first(t, "act").a.act = "again"), /needs one button/],
    ["lines", (t) => (all(t).find((o) => o.c === "vp").c = "vps"), /with the class vp/],
    ["lines", (t) => t.k.push({ t: "button", a: { act: "part" } }), /outside a data-part/],
    ["list", (t) => delete first(t, "mark").a.label, /data-mark needs an aria-label/],
    ["list", (t) => (first(t, "mark").t = "p"), /button in the row/],
    ["list", (t) => t.k.push({ t: "button", a: { mark: "", label: "secretword" } }), /button in the row/],
    ["list", (t) => (first(t, "marked-count").a["last-if-marked"] = ""), /goes on the card itself/],
    ["list", (t) => delete t.a.steps, /with no steps/],
    ["list", (t) => all(t).filter((o) => o.a && "mark" in o.a).forEach((o) => delete o.a), /on a card with no data-mark/],
    ["closer", (t) => delete first(t, "tally").a.tally, /outside a data-tally/],
    ["closer", (t) => (first(t, "tally").a.stay = ""), /goes on the card itself/],
  ];
  for (const [name, spoil, words] of cases) {
    const { tree, secs } = good()[name];
    spoil(tree);
    const said = playFault(tree, secs);
    assert.match(said, words, name + " " + spoil);
    assert.doesNotMatch(said, /secret/);
  }
  assert.match(playFault(good().lines.tree, 0), /names no video/);
});

test("pack stops on them and names the card; check too, on a pack that was changed afterwards", async () => {
  assert.throws(() => build([card({ "data-steps": "1" }, el("div", { "data-slide": "", "data-on": "0", "data-to": "3" }))]), /card c01: a data-slide goes to a step past/);
  assert.throws(() => build([card({}, el("div", { "data-slide": "secretword" }))]), (e) => /card c01: a data-slide that says what it may not/.test(e.message) && !/secretword/.test(e.message));
  assert.throws(() => build([card({}, el("div", { "data-slides": "" }))]), /card c01: an attribute the cards may not have/);
  const spoilt = load({ change: withPlay(), after: (pack, put, assets) => {
    const c = pack.cards[1];
    const tree = JSON.parse(assets[c.tree.id]);
    delete assets[c.tree.id];
    tree.k[0].a.to = "0";
    put(c.tree, Buffer.from(JSON.stringify(tree)));
  } });
  const dir = join(mkdtempSync(join(tmpdir(), "wrapped-")), "out");
  writePack(dir, { pack: spoilt.pack, assets: new Map(Object.entries(spoilt.assets)) });
  await assert.rejects(async () => run(["check", dir], { log: () => {} }), /card c02: a data-slide goes nowhere/);
});

test("what the page has for a screen reader: the words go along, the rest the player sets itself", () => {
  const { pack, assets } = build([
    card({ "data-steps": "1" }, el("div", { "data-guess": "", "data-on": "0", "data-min": "0", "data-max": "9", "data-unit": "1", "data-start": "3", role: "slider", tabindex: "0", "aria-label": "Guess the cranes", "aria-valuemin": "0", "aria-valuemax": "9", "aria-valuenow": "3" })),
    card({}, el("ul", {}, el("li", {}, el("button", { "data-mark": "", type: "button", "aria-label": "A paper hat", "aria-pressed": "false" })))),
  ]);
  const [one, two] = treesOf(pack, assets);
  assert.deepEqual(one.k[0].a, { guess: "", on: "0", min: "0", max: "9", unit: "1", start: "3", label: "Guess the cranes" });
  assert.deepEqual(two.k[0].k[0].k[0].a, { mark: "", label: "A paper hat" });
  const words = JSON.stringify(privateWordsOf({ pack, assets }));
  assert.ok(/cranes/i.test(words) && /paper hat/i.test(words), "and the scan knows them: " + words);
  const asked = card({ "data-steps": "1" }, el("p", { "data-ask": "0", "data-right": "a" }, "Who?"), el("button", { "data-pick": "a" }, "A"), el("button", { "data-pick": "b" }, "B"), el("p", { "data-tally": "", hidden: "" }, "x"));
  const with3 = build([asked]);
  assert.deepEqual(treesOf(with3.pack, with3.assets)[0].k[3], { t: "p", a: { tally: "" }, k: ["x"] });
  // Only on those, only so, and never anything else.
  for (const a of [{ role: "slider" }, { "aria-label": "secretword" }, { hidden: "" }, { "data-guess": "", role: "button" }, { "data-mark": "", "aria-pressed": "true" }, { "data-mark": "", role: "slider" }, { "data-guess": "", tabindex: "1" }, { "data-guess": "", onclick: "x" }, { "data-mark": "", "aria-label": "two\nlines" }]) {
    assert.throws(() => build([card({ "data-steps": "1" }, el("ul", {}, el("li", {}, el("button", a))))]), (e) => /^card c01: (an attribute the cards may not have|an aria-label is)/.test(e.message) && !/secretword/.test(e.message), JSON.stringify(a));
  }
});

test("Reveal: a button that says Reveal, on a card with a question, and not inside something to drag", () => {
  const reveal = (t = "button", ...k) => ({ t, c: "rv", a: { act: "reveal" }, k: k.length ? k : ["Reveal"] });
  const asked = (...k) => card({ "data-steps": "1" }, el("p", { "data-ask": "0", "data-right": "a" }, "Who folded?"), el("button", { "data-pick": "a" }, "A"), el("button", { "data-pick": "b" }, "B"), ...k);
  const made = build([asked(el("button", { "data-act": "reveal", type: "button", class: "rv" }, "Reveal"))]);
  assert.deepEqual(treesOf(made.pack, made.assets)[0].k[3], reveal());
  // In the question itself, and one on each of two questions: as the pages have it.
  const faces = good().faces.tree;
  first(faces, "ask").k.push(reveal("button", " Reveal\n"));
  first(faces, "ask", "2").k.push(reveal());
  assert.equal(playFault(faces), "");

  const cases = [
    ["faces", (t) => first(t, "ask").k.push(reveal("p")), /data-act="reveal" is a button/],
    ["faces", (t) => first(t, "ask").k.push(reveal("button", "secretword")), /its text plainly Reveal/],
    ["faces", (t) => first(t, "ask").k.push(reveal("button", { t: "b", k: ["Reveal"] })), /its text plainly Reveal/],
    ["faces", (t) => first(t, "ask").k.push({ t: "button", a: { act: "reveal" } }), /its text plainly Reveal/],
    ["opener", (t) => t.k.push(reveal()), /data-act="reveal" on a card with no data-ask/],
    ["faces", (t) => t.k.push({ t: "div", a: { slide: "", on: "0", to: "1" }, k: [reveal()] }), /data-act="reveal" inside something to drag/],
    ["faces", (t) => (t.a.act = "reveal"), /data-act="reveal" is a button/],
  ];
  for (const [name, spoil, words] of cases) {
    const { tree, secs } = good()[name];
    spoil(tree);
    const said = playFault(tree, secs);
    assert.match(said, words, name + " " + spoil);
    assert.doesNotMatch(said, /secret/);
  }
  assert.throws(() => build([card({}, el("button", { "data-act": "reveal" }, "Reveal"))]), /card c01: a data-act="reveal" on a card with no data-ask/);
});

test("a video played in parts: no place to play it whole, no name of its own, and look-only links never get it alone", () => {
  const round = (...k) => card({ "data-steps": "1", "data-clipfile": "secretword.mp4" }, el("div", { "data-ask": "0", "data-right": "a", "data-part": "0,2" }, el("div", { class: "vp" }, el("img", { src: "p/kite.jpg", alt: "" })), el("button", { "data-act": "part" }, "Play")), el("button", { "data-pick": "a" }, "A"), el("button", { "data-pick": "b" }, "B"), ...k);
  const { pack, assets } = build([round()], inParts);
  assert.equal(pack.cards[0].clip.secs, 9);
  assert.equal(JSON.stringify(treesOf(pack, assets)).includes("clipfile"), false, "the page's own word for its file stays behind");
  const refuse = (cards, over, words) => assert.throws(() => build(cards, over), (e) => words.test(e.message) && !/secretword/.test(e.message), String(words));
  refuse([round()], {}, /names none/);
  refuse([round(el("div", { class: "wv-slot" }, el("img", { src: "p/kite.jpg", alt: "" })))], inParts, /played in parts/);
  refuse([round(el("button", { "data-act": "clip" }, "Play"))], inParts, /played in parts/);
  refuse([round()], { side: { c01: { clip: "a.mp4", clipName: "secretword" } }, clips: inParts.clips }, /c01: its video is played in parts, so it has no clipName/);
  const whole = card({}, el("div", { class: "wv-slot" }, el("img", { src: "p/kite.jpg", alt: "" })), el("button", { "data-act": "clip" }, "Play"));
  const both = (parts, other) => ({ side: { c01: { clip: "a.mp4", ...parts }, c02: { clip: "b.mp4", ...other } }, clips: { c01: film(), c02: { ...film(), bytes: Buffer.alloc(901, 8) } } });
  assert.equal(build([round(), whole], both()).pack.cards.length, 2, "the other one needs no name");
  // Look-only links: not the one in parts without the other.
  refuse([round(), whole], both({ clipViewer: true }), /card c01: look-only links would get its video, which is played in parts, and not the video of c02/);
  for (const [p, o] of [[{ clipViewer: true }, { clipViewer: true }], [{}, { clipViewer: true }]]) assert.equal(build([round(), whole], both(p, o)).pack.cards.length, 2);
  assert.equal(build([round()], { side: { c01: { clip: "a.mp4", clipViewer: true } }, clips: inParts.clips }).pack.cards.length, 1);
});

test("cards that do not go together: a tally with no question in the whole pack, and a person's own card that would stay", () => {
  const tally = card({}, el("p", { "data-tally": "" }, "x"));
  assert.throws(() => build([tally]), /card c01: a data-tally and no card asks anything/);
  assert.throws(() => build([card({ "data-who": "m", "data-stay": "" }, "x")]), /card c01: data-stay on somebody's own card/);
});

test("check says what there is to do on each card, and that the release comes first", () => {
  const lines = (fixture) => {
    const dir = join(mkdtempSync(join(tmpdir(), "wrapped-")), "out");
    writePack(dir, { pack: fixture.pack, assets: new Map(Object.entries(fixture.assets)) });
    const said = [];
    run(["check", dir], { log: (s) => said.push(s) });
    return said.join("\n");
  };
  const said = lines(load({ change: withPlay() }));
  assert.match(said, /things to do: c02 \(slide\) c03 \(scrub\) c04 \(scrub\) c05 \(guess\) c06 \(2 ask\) c07 \(2 ask, 2 part\) c08 \(3 mark\) c09 \(tally\)/);
  assert.match(said, /have to be live before this is uploaded/);
  assert.doesNotMatch(said, /crane|kite|boat/);
  assert.doesNotMatch(lines(load()), /things to do|have to be live/);
});

test("upload and publish: a pack with things to do is not sent to a backend from before them", async () => {
  const fake = createFakeBackend({ ...structuredClone(PLAN), wrapped: {} });
  let now = 1e12;
  fake.world.clockMs_ = () => now;
  const asked = [];
  const ctx = (live) => ({
    log: () => {}, env: { MAT_OWNER_KEY: fake.personKey("Mika") }, apiUrl: "https://example.test/exec", now: () => now, sleep: async (ms) => { now += ms; },
    liveStamp: async () => live,
    call: async (url, key, action, args = {}) => {
      asked.push(action);
      return JSON.parse(JSON.stringify(await fake({ key, action, args: JSON.parse(JSON.stringify(args)) })));
    },
  });
  const put = (fixture) => {
    const dir = join(mkdtempSync(join(tmpdir(), "wrapped-")), "out");
    writePack(dir, { pack: fixture.pack, assets: new Map(Object.entries(fixture.assets)) });
    return dir;
  };
  const dir = put(load({ change: withPlay() }));
  for (const live of ["", "0123456789"]) for (const what of ["upload", "publish"]) await assert.rejects(run([what, dir], ctx(live)), /Release first, then this\. Nothing was sent\./);
  assert.deepEqual(asked, []);
  await run(["upload", dir], ctx(writtenBackendStamp()));
  await run(["publish", dir], ctx(writtenBackendStamp()));
  assert.ok(asked.includes("wrappedPublish"));
  // One with nothing to do goes up as ever, and asks for no stamp.
  const plain = put(load());
  await run(["upload", plain], { ...ctx(""), liveStamp: undefined });
});
