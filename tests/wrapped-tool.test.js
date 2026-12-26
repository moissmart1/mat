/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The tool that packs and uploads the optional section (scripts/wrapped.mjs,
// scripts/wrapped-lib.mjs): the styles, the card trees, the word list for the
// scan, where it may write. Made-up content only.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { assetId, needsNew, packPage, packSummary, parseStyle, pictureFault, privateWordsOf, repoFault, rewriteCss, stylesTell, treesOf } from "../scripts/wrapped-lib.mjs";
import { clipFault, clipsOf, encodeArgs, extraFault, extraOf, packFolder, packVideoFault, pieceArg, run, smallArg, videoFault, walkPage, writePack } from "../scripts/wrapped.mjs";
import { differenceOf, forAll } from "../scripts/wrapped-compare.mjs";
import { privateWords } from "../scripts/scan.mjs";

const require = createRequire(import.meta.url);
const P = require("../backend/Pure.js");
const { createFakeBackend } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");
const { load: fixturePack } = require("./fixtures/wrapped/fixture.cjs");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 7, 0x4a, 0x46, 0x49, 0x46, 0]);
const END = Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]);
const pic = (name) => Buffer.concat([JPG, Buffer.from([0xff, 0xda, 0, 2]), Buffer.from(name), Buffer.from([0xff, 0xd9])]);
const SIDE = { label: "Ferry, wrapped", title: { word: "FERRY", side: "made up", name: "The Ferry", dates: "2037" }, video: "/x/v.mp4", posterAt: 1, people: { m: "Mika", a: "Aron" }, cards: { c02: { viewer: false, flash: 3 } } };
// A card as the page's walk hands it over: { t, a: every attribute, k }.
const el = (t, a = {}, ...k) => ({ t, a, k });
const card = (a, ...k) => el("section", { class: "card k-one", ...a }, ...k);
const build = (cards, over = {}) => packPage({
  piece: over.piece,
  cards, css: over.css || ":root{--ink:#111}\n.fact{margin:0}\n", sidecar: { ...SIDE, cards: cards.length > 1 ? SIDE.cards : {}, ...(over.sidecar || {}) },
  readPicture: over.readPicture || ((name) => pic(name)), readFont: over.readFont || (() => Buffer.from("a made-up font")),
  video: over.video || { bytes: Buffer.alloc(5000, 1), secs: 2, w: 180, h: 320 }, clips: over.clips, videoStill: over.videoStill, extra: over.extra, poster: { w: 540, h: 960, bytes: pic("poster") },
});
const two = () => [card({ "data-steps": "1" }, el("p", { class: "fact" }, "paper ", el("b", {}, "cranes"), " on the ferry")), card({ "data-who": "a" }, el("img", { src: "p/kite.jpg", alt: "A green kite" }))];

// ---------- the styles ----------

test("the styles: the three selectors become :host, the fonts are taken out, and every other byte is as it was", () => {
  const css = "/* one */\n:root{--ink:#111;--p:\"}\"}\n@font-face{font-family:'Ferry Sans';src:url(data:font/woff2;base64,QUJD) format(\"woff2\");font-weight:100 900;font-stretch:62% 125%}\nhtml , body {margin:0}\nbody{color:var(--ink)}\n.body-text,.htmlish>p{a:b}\n@media (max-width:400px){ .fact{x:y} }\n@keyframes rise{from{opacity:0}to{opacity:1}}\n.q::after{content:\"html{\"}";
  const r = rewriteCss(css);
  assert.equal(r.css, "/* one */\n:host{--ink:#111;--p:\"}\"}\n\n:host {margin:0}\n:host{color:var(--ink)}\n.body-text,.htmlish>p{a:b}\n@media (max-width:400px){ .fact{x:y} }\n@keyframes rise{from{opacity:0}to{opacity:1}}\n.q::after{content:\"html{\"}");
  assert.deepEqual(r.fonts, [{ family: "Ferry Sans", weight: "100 900", stretch: "62% 125%", style: "normal", src: "data:font/woff2;base64,QUJD" }]);
  const plain = ".a{b:c}\r\n\t.d  >  .e { f : g }  /* end */  ";
  assert.equal(rewriteCss(plain).css, plain);
});

test("any other selector with a bare html or body, or a :root further in, stops the tool and says which rule", () => {
  for (const css of ["html .fact{a:b}", "body>.stage{a:b}", ".x,body{a:b}", "body.on{a:b}", ".fact :is(html){a:b}", "@media print{body{a:b}}", "@media print{:root{--a:1}}", ":root .x{a:b}", ":root,.x{a:b}"]) {
    assert.throws(() => rewriteCss(".ok{a:b}\n" + css), /styles: rule 2 /, css);
  }
  assert.throws(() => rewriteCss(".a{b:c"), /not closed/);
  assert.throws(() => rewriteCss("@font-face{font-family:X}"), /font 1/);
});

test("an inline style: what the card's data carries stays there; the rest becomes one generated class, stronger than any class rule", () => {
  assert.deepEqual(parseStyle("--d:.08s; object-position:40% 50%;color : red;background:url(\"a;b\");"), [["--d", ".08s"], ["object-position", "40% 50%"], ["color", "red"], ["background", "url(\"a;b\")"]]);
  const { pack, assets } = build([card({}, el("p", { style: "--d:.08s;object-position:40% 50%" }, "x"), el("p", { class: "fact", style: "--c:#e33;color:red" }, "y"), el("p", { style: "--c:#e33;color:red" }, "z"), el("p", { style: "left:3px" }, "w"))]);
  const tree = JSON.parse(assets.get(pack.cards[0].tree.id));
  assert.deepEqual(tree.k, [{ t: "p", s: { "--d": ".08s", "object-position": "40% 50%" }, k: ["x"] }, { t: "p", c: "fact wz1", k: ["y"] }, { t: "p", c: "wz1", k: ["z"] }, { t: "p", c: "wz2", k: ["w"] }]);
  assert.equal(assets.get(pack.css.id).toString(), ":host{--ink:#111}\n.fact{margin:0}\n\n.wz1.wz1.wz1.wz1{--c:#e33;color:red}\n.wz2.wz2.wz2.wz2{left:3px}\n");
  assert.throws(() => build([card({}, el("p", { style: "background:url(x)" }, "x"))]), /styles: it has url\(/);
});

// ---------- the cards ----------

test("a pack from the page: ids, order, steps, who, viewer, flash; the backend's own checks pass it", () => {
  const { pack, assets } = build(two());
  assert.equal(P.validateWrappedPack(pack).ok, true);
  assert.deepEqual(pack.cards.map((c) => [c.id, c.steps, c.flash, c.viewer, c.who, c.pics.length]), [["c01", 1, 0, true, "", 0], ["c02", 0, 3, false, "Aron", 1]]);
  assert.equal(treesOf(pack, assets)[1].a.flash, "3");
  for (const [id, buf] of assets) assert.match(id, /^[0-9a-f]{32}$/, String(buf.length));
  assert.deepEqual([...assets.keys()].sort(), P.wrappedAssets(pack).map((a) => a.id).sort());
  assert.equal(build(two()).pack.v, pack.v, "the same content is the same pack");
  assert.notEqual(build(two(), { sidecar: { label: "Ferry" } }).pack.v, pack.v);
});

test("text, white space and nesting are the page's; again becomes an act, every is dropped, a button's type is left out", () => {
  const { pack, assets } = build([card({}, "\n  ", el("p", { "data-break": "" }, "a ", el("br"), " b"), el("div", {}, el("button", { id: "again", type: "button" }, "Again"), " ", el("a", { id: "every", href: "https://example.test/" }, "Every day")))]);
  assert.deepEqual(treesOf(pack, assets)[0].k, ["\n  ", { t: "p", a: { break: "" }, k: ["a ", { t: "br" }, " b"] }, { t: "div", k: [{ t: "button", a: { act: "again" }, k: ["Again"] }, " "] }]);
});

test("a burst's names become the pictures' ids, and those pictures are the card's; more than fit in the attribute stops it", () => {
  const { pack, assets } = build([card({ "data-burst": "one,two,one" }, "x")]);
  const c = pack.cards[0];
  assert.equal(c.pics.length, 2);
  assert.equal(treesOf(pack, assets)[0].a.burst, [c.pics[0].id, c.pics[1].id, c.pics[0].id].join(","));
  assert.throws(() => build([card({ "data-burst": Array.from({ length: 13 }, (_, i) => "n" + i).join(",") }, "x")]), /card c01: .*12/);
});

test("the tool stops, saying the card and the rule and never the content", () => {
  const bad = [
    [el("script", {}, "secretword"), /tag/], [el("svg"), /tag/], [el("a", { href: "secretword" }, "x"), /tag/], [el("p", { onclick: "secretword" }, "x"), /attribute/], [el("p", { "data-secretword": "1" }, "x"), /attribute/], [el("p", { id: "secretword" }, "x"), /attribute/], [el("p", { title: "secretword" }, "x"), /attribute/],
    [el("img", { src: "https://example.test/secretword.jpg" }), /picture/], [el("img", { src: "p/../secretword.jpg" }), /picture/], [el("img", {}), /picture/], [el("img", { src: "p/secretword.jpg", srcset: "x" }), /attribute/], [el("p", { class: "a\"secretword" }, "x"), /class/], [el("p", {}, "secretword ".repeat(200)), /text/],
  ];
  for (const [node, words] of bad) assert.throws(() => build([card({}, "x"), card({}, node)]), (e) => words.test(e.message) && /card c02/.test(e.message) && !/secretword/.test(e.message), JSON.stringify(node).slice(0, 80));
  assert.throws(() => build([card({ "data-who": "secretword" }, "x")]), (e) => /card c01: .*people/.test(e.message) && !/secretword/.test(e.message));
  const exif = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 10]), Buffer.from("Exif\0\0ab"), JPG.subarray(2)]);
  for (const [buf, words] of [[exif, /Exif/], [Buffer.from("GIF89a"), /JPEG/], [Buffer.concat([JPG, END, Buffer.alloc(600000)]), /too big/]]) {
    assert.throws(() => build([card({}, el("img", { src: "p/secretword.jpg", alt: "" }))], { readPicture: () => buf }), (e) => words.test(e.message) && /card c01/.test(e.message) && !/secretword/.test(e.message));
  }
  assert.equal(pictureFault(Buffer.concat([JPG, END])), "");
  // The sidecar: a word mistyped must never leave a card open to look-only links.
  for (const cards of [{ c02: { veiwer: false } }, { c09: { viewer: false } }, { c02: { viewer: "no" } }, { c2: {} }]) assert.throws(() => build(two(), { sidecar: { cards } }), /pack\.json/);
  assert.throws(() => build(two(), { sidecar: { extra: 1 } }), /pack\.json/);
});

test("packSummary: what the owner is told: the cards look-only links get, a hidden card's picture that is on a shown one, pieces and requests", () => {
  const cards = two();
  cards[0].k.push(el("img", { src: "p/kite.jpg", alt: "" }));
  const s = packSummary(build(cards).pack);
  assert.deepEqual([s.cards, s.viewerCards, s.hiddenCards, s.sharedPictures, s.pictures, s.fonts], [2, ["c01"], ["c02"], 1, 1, 0]);
  assert.equal(s.pieces, 5);
  assert.deepEqual([s.chars, s.room, s.fits, s.second], [P.wrappedAssets(build(cards).pack).reduce((n, a) => n + Math.ceil(a.bytes / 3) * 4, 0), 8 * 13 * 1080000, true, true]);
  // Two packs' worth is what matters: 60 big pictures and the longest video fit once, and once more with another video; 130 do not.
  const big = (n) => ({ v: "0", css: { id: "s", bytes: 9 }, fonts: [], video: { id: "v", bytes: 24 * 810000 }, cards: [{ id: "c01", viewer: true, tree: { id: "t", bytes: 9 }, pics: Array.from({ length: n }, (_, i) => ({ id: "p" + i, bytes: 600000 })) }] });
  assert.deepEqual([60, 100, 130].map((n) => [packSummary(big(n)).fits, packSummary(big(n)).second]), [[true, true], [true, false], [false, false]]);
  assert.equal(s.requests, 4, "the pack; styles and trees; the video; the pictures");
});

test("check names a hidden card whose own classes bring words into the styles, by its id alone", () => {
  const css = ".fact{margin:0}.k-one::before{content:\"Shown\"}@media (max-width:400px){.k-own .tag-x::after{color:red;content:'Tess said so'}}.k-dot::after{content:\"\"}.k-late::after{content:attr(data-i)}.k-longer::after{content:\"not mine\"}";
  const cards = [card({}, "x"), el("section", { class: "card k-one k-own" }, el("p", { class: "tag-x" }, "y")), el("section", { class: "card k-one k-dot k-late k-long" }, "z"), el("section", { class: "card k-one" }, "w")];
  const hide = { c02: { viewer: false }, c03: { viewer: false }, c04: { viewer: false } };
  const a = build(cards, { css, sidecar: { cards: hide } });
  assert.deepEqual(stylesTell(a.pack, a.assets), ["c02"]);
  // On a shown card as well: not the hidden card's own.
  const b = build([card({}, el("p", { class: "tag-x k-own" }, "x")), ...cards.slice(1)], { css, sidecar: { cards: hide } });
  assert.deepEqual(stylesTell(b.pack, b.assets), []);
});

test("the music: one face named wr-music at most, and an MP3 by how it begins", () => {
  const face = (name, src) => "@font-face{font-family:\"" + name + "\";src:url(" + src + ")}\n";
  const files = (tune) => (src) => (src === "tune.mp3" ? tune : Buffer.from("a made-up font"));
  const css = face("Ferry Sans", "f.woff2") + face("wr-music", "tune.mp3") + ".fact{margin:0}\n";
  const made = (tune, styles = css) => build(two(), { css: styles, readFont: files(tune) });
  const bytes = (...head) => Buffer.concat([Buffer.from(head), Buffer.from("made-up bytes")]);
  // With a tag, or straight at a frame: it travels as it is, beside the fonts.
  for (const tune of [bytes(0x49, 0x44, 0x33, 4), bytes(0xff, 0xfb), bytes(0xff, 0xf3), bytes(0xff, 0xe2)]) {
    const { pack, assets } = made(tune);
    assert.deepEqual(pack.fonts.map((f) => f.family), ["Ferry Sans", "wr-music"]);
    assert.ok(assets.get(pack.fonts[1].id).equals(tune));
    assert.equal(P.validateWrappedPack(pack).ok, true);
  }
  for (const tune of [Buffer.from("OggS secretword"), Buffer.from("RIFF secretword"), Buffer.from("ID secretword"), bytes(0xff, 0xd8), bytes(0xff, 0x1b), bytes(0xfe, 0xfb), Buffer.from([0xff])]) {
    assert.throws(() => made(tune), (e) => /^the styles: the music \(wr-music\) is not an MP3/.test(e.message) && !/secretword|tune/.test(e.message), tune.toString("hex"));
  }
  assert.throws(() => made(bytes(0xff, 0xfb), css + face("wr-music", "tune.mp3")), /the styles: at most one face named wr-music/);
  // A font of another name is not looked into.
  assert.equal(made(Buffer.from("not sound"), face("Ferry Sans", "tune.mp3")).pack.fonts.length, 1);
});

// ---------- the word list ----------

test("the word list: texts of three words, texts with a digit of five characters, sentences broken by tags, titles, names; not what is public already", () => {
  const { pack, assets } = build([card({}, el("p", {}, "folded on the ferry"), el("p", {}, "two words"), el("p", {}, "3,214"), el("p", {}, "12 m"), el("p", {}, "We folded ", el("b", {}, "312"), " cranes"), el("img", { src: "p/a.jpg", alt: "A green kite" }), el("p", {}, "once\n   upon a  time"))]);
  const words = privateWordsOf({ pack, assets, people: SIDE.people }, (w) => w === "Mika" || w === "FERRY");
  for (const w of ["folded on the ferry", "3,214", "We folded 312 cranes", "A green kite", "once upon a time", "made up", "The Ferry", "2037", "Aron", "Ferry, wrapped"]) assert.ok(words.list.includes(w), w);
  for (const w of ["two words", "12 m", "312", "Mika", "FERRY", ""]) assert.equal(words.list.includes(w), false, w);
  assert.equal(words.left, 2);
  assert.ok(words.list.every((w) => !w.includes("\n")));
});

test("the scan reads the second list beside the first, and still says the first is missing when it is", () => {
  const dir = mkdtempSync(join(tmpdir(), "wrapped-"));
  writeFileSync(join(dir, "wrapped-private.txt"), "folded on the ferry\nab\n");
  assert.equal(privateWords(join(dir, "private.txt")), null);
  writeFileSync(join(dir, "private.txt"), "ZK47\n");
  assert.deepEqual(privateWords(join(dir, "private.txt")), ["ZK47", "folded on the ferry"]);
});

test("nothing is written inside a checkout of this repository, by whatever path", () => {
  const out = mkdtempSync(join(tmpdir(), "wrapped-"));
  assert.equal(repoFault(join(out, "new", "folder")), "");
  symlinkSync(ROOT, join(out, "link"));
  for (const p of [ROOT, join(ROOT, "tests", "x"), join(ROOT, "not-there", "yet"), join(out, "link", "out"), ROOT + "/../" + ROOT.split("/").pop() + "/x"]) assert.notEqual(repoFault(p), "", p);
  // Another checkout of it (a worktree) counts too.
  mkdirSync(join(out, "other", "backend"), { recursive: true });
  writeFileSync(join(out, "other", ".git"), "gitdir: x");
  writeFileSync(join(out, "other", "backend", "Pure.js"), "");
  assert.notEqual(repoFault(join(out, "other", "deep", "er")), "");
});

// ---------- the commands ----------

const FIX = join(ROOT, "tests", "fixtures", "wrapped", "page");

test("encode runs exactly the plan's two passes; an answer over 24 pieces, or not in plain colour, is refused", () => {
  const [one, two] = encodeArgs("in.mov", "out.mp4", "/tmp/x");
  const vf = "scale=720:1280:flags=lanczos,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv";
  const same = ["-y", "-i", "in.mov", "-vf", vf, "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-bf", "0", "-g", "48", "-b:v", "1300k", "-maxrate", "1950k", "-bufsize", "3900k"];
  assert.deepEqual(one, [...same, "-pass", "1", "-passlogfile", "/tmp/x/wr", "-an", "-f", "null", "/dev/null"]);
  assert.deepEqual(two, [...same, "-pass", "2", "-passlogfile", "/tmp/x/wr", "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000", "-movflags", "+frag_keyframe+empty_moov+default_base_moof", "-map_metadata", "-1", "-map_chapters", "-1", "out.mp4"]);
  assert.equal(videoFault({ bytes: 24 * 810000, transfer: "bt709", w: 720, h: 1280, secs: 76 }), "");
  assert.match(videoFault({ bytes: 24 * 810000 + 1, transfer: "bt709" }), /25 pieces/);
  for (const transfer of ["arib-std-b67", "smpte2084", "", undefined]) assert.match(videoFault({ bytes: 9, transfer }), /colour/);
});

test("picture and sound that do not start together are refused, by encode and by pack, whichever is first", () => {
  const is = { bytes: 900000, transfer: "bt709", tags: ["encoder"] };
  for (const starts of [[0, 0], [0, 0.021], [0.03, 0], [0], [], undefined]) assert.equal(videoFault({ ...is, starts }) + packVideoFault({ ...is, starts }), "", String(starts));
  for (const starts of [[0.083417, 0], [0, 0.0834], [-0.02, 0.02]]) {
    assert.match(videoFault({ ...is, starts }), /do not start together/);
    assert.match(packVideoFault({ ...is, starts }), /do not start together.*encode/);
  }
  assert.match(clipFault({ ...is, starts: [0.0834, 0] }), /do not start together/);
  assert.match(extraFault({ ...is, starts: [0.0834, 0] }), /do not start together/);
});

test("what encode really makes, in both sizes: picture and sound start at the same moment", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wrapped-"));
  const ff = (name, args) => spawnSync(name, args, { encoding: "utf8" });
  if (ff("ffmpeg", ["-version"]).error || ff("ffprobe", ["-version"]).error) return t.skip("no ffmpeg here");
  const from = join(dir, "in.mp4");
  assert.equal(ff("ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc=size=90x160:rate=24:duration=1", "-f", "lavfi", "-i", "sine=duration=1", "-c:v", "libx264", "-c:a", "aac", from]).status, 0);
  for (const small of [[], ["--small"]]) {
    const out = join(dir, "out.mp4");
    run(["encode", from, out, ...small], { log() {} });
    const { streams } = JSON.parse(ff("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,start_time,has_b_frames", "-of", "json", out]).stdout);
    assert.equal(streams.length, 2);
    assert.ok(Math.abs(streams[0].start_time - streams[1].start_time) <= 0.03, JSON.stringify(streams));
    assert.equal(streams.find((s) => s.codec_type === "video").has_b_frames, 0);
  }
});

// Chrome only parses the page here (a DOMParser on a blank page: nothing of it runs).
test("the fixture page, read by Chrome and packed: five cards that use every attribute, three people's, two not for look-only links", async (t) => {
  let walked;
  try {
    walked = await walkPage(FIX);
  } catch (e) {
    if (/Chromium distribution 'chrome' is not found/.test(String(e && e.message))) return t.skip("no Google Chrome here");
    throw e;
  }
  // From any commit before a card could carry a clip: the same page, the same pack.
  const { pack, assets } = packFolder(FIX, walked, { video: { bytes: Buffer.alloc(9, 1), secs: 2, w: 180, h: 320 }, poster: { w: 540, h: 960, bytes: pic("poster") } });
  assert.equal(pack.v, "deddfb88526a");
  assert.deepEqual(pack.cards.map((c) => [c.id, c.steps, c.flash, c.viewer, c.who]), [["c01", 1, 0, true, ""], ["c02", 3, 2, true, ""], ["c03", 0, 0, true, "Mika"], ["c04", 0, 0, false, "Aron"], ["c05", 1, 0, false, "Tess"]]);
  const trees = treesOf(pack, assets);
  const used = new Set();
  const walk = (o) => { if (typeof o === "object") { Object.keys(o.a || {}).forEach((k) => used.add(k)); (o.k || []).forEach(walk); } };
  trees.forEach(walk);
  assert.deepEqual([...used].sort(), P.WRAPPED_DATA_.filter((k) => !(k in P.WRAPPED_DATA_FORM_)).sort(), "those for things to do have cards of their own (tests/fixtures/wrapped/play.cjs)");
  assert.deepEqual(trees[0].k[1].k, [{ t: "img", pic: pack.cards[0].pics[0].id, alt: "A red door", s: { "object-position": "40% 50%" } }]);
  assert.ok(JSON.stringify(trees[0]).includes("ferry & counted twice"), "the browser's own reading of an entity");
  assert.equal(JSON.stringify(trees[4]).includes("Every day"), false);
  assert.ok(JSON.stringify(trees[1]).includes('"from":"-2.5"'), "a count may start below zero");
  const hidden = new Set(pack.cards.slice(3).flatMap((c) => c.pics.map((p) => p.id)));
  const shown = new Set(pack.cards.slice(0, 3).flatMap((c) => c.pics.map((p) => p.id)));
  assert.ok([...hidden].some((id) => !shown.has(id)) && [...hidden].some((id) => shown.has(id)));
  assert.equal(pack.fonts.length, 1);
  const css = assets.get(pack.css.id).toString();
  assert.ok(css.includes(":host{--ink:#1b1a17") && css.includes("\n:host{height:100%}") && css.includes(".wz1.wz1.wz1.wz1{width:44cqw;border:2px solid currentColor}"));
  // Written and read back, then the whole of `check`; nothing it prints is of the content.
  const out = join(mkdtempSync(join(tmpdir(), "wrapped-")), "out");
  writePack(out, { pack, assets });
  const lines = [];
  await run(["check", out], { log: (s) => lines.push(s) });
  const said = lines.join("\n");
  assert.match(said, /look-only links get: c01 c02 c03\b/);
  assert.match(said, /not for look-only links: c04 c05\b/);
  assert.match(said, / 0\.0 of 112\.3 million characters the books hold \(0%\)/);
  assert.match(said, /second pack that changes only the video fits beside it/);
  for (const word of ["Ferry", "FERRY", "crane", "Mika", "kite", "door", "2037"]) assert.equal(said.includes(word), false, word);
  assert.match(said, /the whole video and the whole style sheet go to look-only links too/);
  assert.equal(/words of a hidden card/.test(said), false);
  // One asset changed: refused, by its id.
  writeFileSync(join(out, "assets", pack.css.id), "x");
  await assert.rejects(run(["check", out], { log: () => {} }), new RegExp(pack.css.id));
});

test("no command writes into the repository, and an unknown one says what there is", async () => {
  const quiet = { log: () => {} };
  for (const argv of [["encode", "in.mov", join(ROOT, "out.mp4")], ["pack", FIX, join(ROOT, "out")], ["pack", FIX, FIX], ["compare", FIX, FIX, join(ROOT, "out")]]) await assert.rejects(run(argv, quiet), /repository/, argv[0]);
  await assert.rejects(run(["publsh"], quiet), /encode, pack, check, private/);
  await assert.rejects(run([], quiet), /encode, pack, check, private/);
  await assert.rejects(run(["check"], quiet), /folder/);
});

test("private writes the second list, readable by its owner only, and says how many, never which", async () => {
  const dir = join(mkdtempSync(join(tmpdir(), "wrapped-")), "out");
  writePack(dir, build(two()));
  const to = join(dir, "..", "list");
  const lines = [];
  await run(["private", dir], { log: (s) => lines.push(s), isPublic: (w) => w === "FERRY", to });
  const file = join(to, "wrapped-private.txt");
  const words = readFileSync(file, "utf8").split("\n");
  assert.ok(words.includes("paper cranes on the ferry") && words.includes("Aron") && !words.includes("FERRY"));
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(lines, ["private: " + (words.length - 1) + " texts for the scan; 1 left out, in the published code already"]);
  await assert.rejects(run(["private", dir], { log: () => {}, isPublic: () => false, to: join(ROOT, "tests") }), /repository/);
});

test("compare: what differs between two states, by the element's place and never by what is in it", () => {
  const one = () => ({ at: 1, step: 0, nodes: [{ tag: "p", box: [1, 2, 30, 40], look: ["Ferry Dot", "16px", "red", "blue"] }] });
  const but = (change) => { const s = one(); change(s); return s; };
  assert.equal(differenceOf(one(), one()), "");
  assert.equal(differenceOf(one(), but((s) => (s.nodes[0].box[2] = 30.5))), "", "half a pixel is nothing");
  assert.equal(differenceOf(one(), but((s) => (s.nodes[0].box[2] = 30.6))), "element 0: width 30.0 and 30.6");
  assert.equal(differenceOf(one(), but((s) => (s.nodes[0].box[0] = NaN))), "element 0: left 1.0 and NaN");
  assert.equal(differenceOf(one(), but((s) => (s.nodes[0].look[2] = "green"))), "element 0: colour");
  assert.equal(differenceOf(one(), but((s) => (s.nodes[0].tag = "b"))), "element 0: its kind");
  assert.match(differenceOf(one(), but((s) => s.nodes.push(s.nodes[0]))), /number of elements: 1 and 2/);
  assert.equal(differenceOf(one(), but((s) => (s.step = 1))), "the step");
  assert.equal(differenceOf(one(), null), "it is not there");
});

test("compare shows every card in the page's own order: nobody's own, none held back, another version", () => {
  const { pack } = build(two());
  const all = forAll(pack);
  assert.deepEqual(all.cards.map((c) => [c.id, c.viewer, c.who]), [["c01", true, ""], ["c02", true, ""]]);
  assert.notEqual(all.v, pack.v);
  assert.equal(P.validateWrappedPack(all).ok, true);
  assert.equal(pack.cards[1].who, "Aron", "the pack itself is as it was");
});

// ---------- the live commands, against the fake backend ----------

const KEY_OF = (fake, who) => (who === "viewer" ? fake.viewerKey("Nana") : fake.personKey(who));
// The tool's stand-in for release-lib's call: the fake backend, a clock that
// only the tool's own waits move, and a list of what was asked.
async function desk(who = "Mika") {
  const fake = createFakeBackend({ ...structuredClone(PLAN), wrapped: {} });
  fake.ms = 1e12;
  fake.world.clockMs_ = () => fake.ms;
  const w = { fake, lines: [], asked: [], lose: () => false };
  const env = { MAT_OWNER_KEY: KEY_OF(fake, who) };
  w.env = env;
  w.ctx = {
    log: (s) => w.lines.push(s), env, apiUrl: "https://example.test/exec", now: () => fake.ms, sleep: async (ms) => { fake.ms += ms; },
    call: async (url, key, action, args = {}) => {
      assert.equal(url, "https://example.test/exec");
      assert.equal(key, env.MAT_OWNER_KEY);
      w.asked.push(action);
      if (w.lose(action, w.asked)) throw new Error("fetch failed " + key);
      return JSON.parse(JSON.stringify(await fake({ key, action, args: JSON.parse(JSON.stringify(args)) })));
    },
  };
  w.run = async (...argv) => { w.lines.length = 0; w.asked.length = 0; await run(argv, w.ctx); return w.lines.join("\n"); };
  return w;
}
const folder = (cards = two(), over = { sidecar: { people: { a: "Aron" } } }) => {
  const dir = join(mkdtempSync(join(tmpdir(), "wrapped-")), "out");
  const made = build(cards, over);
  writePack(dir, made);
  return { dir, ...made };
};

test("upload, publish, switch owner, verify: every piece up once, at a pace the backend takes, and read back whole", async () => {
  const w = await desk();
  const a = folder();
  let said = await w.run("upload", a.dir);
  const count = P.wrappedAssets(a.pack).length;
  assert.equal(w.asked.filter((x) => x === "wrappedPut").length, count, "never refused as busy");
  assert.deepEqual(w.asked.slice(0, 2), ["load", "wrappedHave"]);
  assert.match(said, new RegExp(count + " of " + count));
  said = await w.run("upload", a.dir);
  assert.deepEqual(w.asked, ["load", "wrappedHave"], "run again: nothing to send");
  assert.match(await w.run("publish", a.dir), new RegExp(a.pack.v));
  await assert.rejects(w.run("verify", a.dir), /switch owner/);
  await w.run("switch", "owner");
  said = await w.run("verify", a.dir);
  assert.match(said, new RegExp("all " + count + " assets.*\\n?.*median", "s"));
  assert.equal(/extra/.test(said), false, "there is none");
  assert.match(await w.run("status"), new RegExp("switch owner.*live " + a.pack.v, "s"));
  // Nothing printed, in any of it, is of the content or the key.
  for (const word of ["Ferry", "FERRY", "cranes", "Aron", "kite", w.env.MAT_OWNER_KEY]) assert.equal(said.includes(word), false);
  // Another pack: verify says it is not the one that is up.
  const b = folder([card({}, el("p", {}, "one more"))]);
  await assert.rejects(w.run("verify", b.dir), /not the one that is up/);
  said = await w.run("upload", b.dir);
  assert.match(said, /2 of 3 assets are there; 1 piece to send/, "only what changed: the new card's tree");
  await w.run("publish", b.dir);
  assert.match(await w.run("back", a.pack.v), new RegExp(a.pack.v));
  await w.run("publish", b.dir);
  assert.match(await w.run("clean"), /cleared 0/);
});

test("pack --piece 540000: half pieces all the way, for a web app that is slow with full ones", async () => {
  const w = await desk();
  const over = { piece: 540000, sidecar: { people: { a: "Aron" } } };
  const big = { bytes: Buffer.alloc(900000, 5), secs: 2, w: 180, h: 320 };
  const a = folder(two(), { ...over, video: big });
  assert.equal(a.pack.piece, 540000);
  assert.equal(build(two()).pack.piece, 1080000, "full ones unless asked");
  await w.run("upload", a.dir);
  await w.run("publish", a.dir);
  await w.run("switch", "owner");
  assert.match(await w.run("verify", a.dir), /came back whole/);
  assert.match(await w.run("check", a.dir), /pieces of 540,000 characters/);
  assert.equal(videoFault({ bytes: 24 * 810000, transfer: "bt709" }, 540000), "");
  assert.match(videoFault({ bytes: 24 * 810000 + 1, transfer: "bt709" }, 540000), /49 pieces; at most 48/);
  assert.deepEqual(pieceArg(["a", "--piece", "540000", "b"]), { rest: ["a", "b"], piece: 540000 });
  assert.deepEqual(pieceArg(["a"]), { rest: ["a"], piece: 1080000 });
  for (const bad of [["a", "--piece"], ["--piece", "9"], ["--piece", "270000"], ["a", "--pieces", "540000"]]) assert.throws(() => pieceArg(bad), /1080000 or 540000/);
});

test("a break in the middle: an answer lost is asked again, and nothing is stored twice; busy is waited out, and not for ever", async () => {
  const w = await desk();
  const a = folder();
  w.lose = (action, asked) => action === "wrappedPut" && asked.filter((x) => x === "wrappedPut").length === 2;
  await w.run("upload", a.dir);
  const status = await w.run("status");
  assert.match(status, new RegExp("kept: " + P.wrappedAssets(a.pack).length + " pieces, 0\\.0 of 112\\.3 million characters"));
  w.lose = () => true;
  await assert.rejects(w.run("upload", a.dir), (e) => /No answer/.test(e.message) && !e.message.includes(w.env.MAT_OWNER_KEY));
  assert.ok(w.asked.length < 20);
  w.lose = () => false;
  w.ctx.call = async () => ({ ok: false, error: "busy", message: "Busy. Try again in a moment." });
  await assert.rejects(run(["status"], w.ctx), /busy/i);
});

test("the key must be the owner's own, and every who on the trip: checked before anything is sent", async () => {
  const a = folder();
  for (const who of ["Aron", "viewer"]) {
    const w = await desk(who);
    await assert.rejects(w.run("upload", a.dir), /owner's own link/);
    assert.deepEqual(w.asked, ["load"], who);
  }
  const w = await desk();
  await assert.rejects(w.run("upload", folder(two(), { sidecar: { people: { a: "Nobody" } } }).dir), (e) => /card c02/.test(e.message) && !/Nobody/.test(e.message));
  assert.deepEqual(w.asked, ["load"]);
  // The old shared key is never used in its place.
  w.ctx.env = { MAT_KEY: "test-key" };
  await assert.rejects(w.run("status"), /MAT_OWNER_KEY/);
  assert.deepEqual(w.asked, []);
});

test("switch: off and owner only; all asks nothing of the backend and says how it is done by hand", async () => {
  const w = await desk();
  const said = await w.run("switch", "all");
  assert.deepEqual(w.asked, []);
  assert.match(said, /Script Properties/);
  await assert.rejects(w.run("switch", "on"), /off or owner/);
  await assert.rejects(w.run("switch"), /off or owner/);
  assert.match(await w.run("switch", "off"), /off/);
  await assert.rejects(w.run("back", "nonsense"), /version/);
});

// ---------- a card's own video ("clip") ----------

const CLIP = readFileSync(join(ROOT, "tests", "fixtures", "wrapped", "clip.mp4"));
const film = (tail = "") => ({ bytes: Buffer.concat([CLIP, Buffer.from(tail)]), secs: 3.2, w: 180, h: 320 });
const slot = (...k) => el("div", { class: "ph wv-slot" }, ...(k.length ? k : [el("span", {}, el("img", { src: "p/still.jpg", alt: "A still" }))]));
const play = (a = {}, ...k) => el("button", { "data-act": "clip", type: "button", ...a }, ...(k.length ? k : ["Play"]));
const withClip = (...more) => [card({}, "x"), card({}, slot(), play(), ...more), card({}, "y")];
const named = (c02 = {}, rest = {}) => ({ sidecar: { cards: { c02: { clip: "secretword.mp4", ...c02 }, ...rest } }, clips: { c02: film() } });

test("a page without a clip packs to the pack it always was, to the byte", () => {
  assert.equal(build(two()).pack.v, "c524f01993aa");
  assert.equal(fixturePack().pack.v, "dadc728a9659");
  assert.equal(JSON.stringify(build(two()).pack).includes("clip"), false);
  const lines = checkLines(build(two()));
  assert.equal(lines.some((l) => /videos on cards|the video of/.test(l)), false);
});

function checkLines(made) {
  const dir = join(mkdtempSync(join(tmpdir(), "wrapped-")), "out");
  writePack(dir, made);
  const lines = [];
  run(["check", dir], { log: (s) => lines.push(s) });
  return lines;
}

test("a card with a clip: the last key of its card, an asset of its own, for look-only links only when the sidecar says so", () => {
  for (const [side, viewer] of [[{}, false], [{ clipViewer: false }, false], [{ clipViewer: true }, true]]) {
    const { pack, assets } = build(withClip(el("button", { "data-act": "clip-stop" }, "Done"), el("p", { class: "wv-time" }, "0:03")), named(side));
    const c = pack.cards[1];
    assert.equal(Object.keys(c).pop(), "clip");
    assert.deepEqual(c.clip, { id: P.wrappedAssets(pack).pop().id, bytes: CLIP.length, secs: 3.2, w: 180, h: 320, viewer });
    assert.ok(assets.get(c.clip.id).equals(CLIP));
    assert.deepEqual(pack.cards.map((x) => "clip" in x), [false, true, false]);
    assert.deepEqual(treesOf(pack, assets)[1].k[1], { t: "button", a: { act: "clip" }, k: ["Play"] });
  }
});

test("a clip and its places on the card go together, one of each; every refusal names the card and never the file", () => {
  const stopBtn = (t = "button") => el(t, { "data-act": "clip-stop" }, "Done");
  const time = el("p", { class: "wv-time" }, "0:03");
  const refuse = (cards, over, words) => assert.throws(() => build(cards, over), (e) => words.test(e.message) && !/secretword/.test(e.message), String(words));
  const only = (...k) => [card({}, "x"), card({}, ...k), card({}, "y")];
  // Named, but not drawn right.
  for (const [cards, words] of [
    [only("x"), /card c02: .*Play/], [only(slot()), /card c02: .*Play/], [only(slot(), play(), play()), /card c02: .*Play/], [only(slot(), el("span", { "data-act": "clip" }, "Play")), /card c02: .*Play/],
    [only(slot(), play({}, "secretword")), /card c02: .*Play/], [only(slot(), play({}, el("b", {}, "Play"))), /card c02: .*Play/],
    [only(play()), /card c02: .*wv-slot/], [only(slot(), slot(), play()), /card c02: .*wv-slot/], [only(slot("no still"), play()), /card c02: .*wv-slot/], [[card({}, "x"), card({ class: "card wv-slot" }, el("img", { src: "p/still.jpg" }), play()), card({}, "y")], /card c02: .*wv-slot/],
    [withClip(stopBtn(), stopBtn()), /card c02: .*clip-stop/], [withClip(stopBtn("span")), /card c02: .*clip-stop/], [withClip(time, time), /card c02: .*wv-time/],
  ]) refuse(cards, named(), words);
  // Drawn, but not named.
  for (const k of [slot(), play(), stopBtn(), time]) refuse([card({}, "x"), card({}, k)], { sidecar: { cards: {} } }, /card c02: it has a place for a video and pack\.json names none/);
  // A class that only begins like it is not one.
  assert.equal("clip" in build([card({}, el("p", { class: "wv-slots my-wv-time" }, "x"))]).pack.cards[0], false);
  // The sidecar.
  const side = (c02) => ({ ...named(), sidecar: { cards: { c02 } } });
  for (const c02 of [{ clip: "" }, { clip: 7 }, { clip: null }, { clip: "secretword.mp4", clipViewer: "yes" }, { clip: "secretword.mp4", clipViewer: true, viewer: false }, { clipViewer: true }, { clipviewer: true }]) refuse(withClip(), side(c02), /pack\.json: cards\.c02: /);
  refuse(withClip(), { ...named(), clips: {} }, /card c02: its video is not there/);
  // Three of them, or the same one twice, or the main one again.
  const all = () => [1, 2, 3].map(() => card({}, slot(), play()));
  const cards = { c01: { clip: "secretword.mp4" }, c02: { clip: "secretword.mp4" }, c03: { clip: "secretword.mp4" } };
  refuse(all(), { sidecar: { cards }, clips: { c01: film("a"), c02: film("b"), c03: film("c") } }, /at most 2/);
  refuse(all().slice(0, 2), { sidecar: { cards: { c01: cards.c01, c02: cards.c02 } }, clips: { c01: film(), c02: film() } }, /card c02: its video is in the pack already/);
  refuse(withClip(), { ...named(), video: film() }, /card c02: its video is in the pack already/);
  assert.equal(build(all().slice(0, 2), { sidecar: { cards: { c01: cards.c01, c02: cards.c02 } }, clips: { c01: film("a"), c02: film("b") } }).pack.cards.length, 2);
});

test("the files of the clips: read from the page's folder, and refused, by the card alone, when they are not what encode makes", () => {
  const good = { bytes: CLIP.length, secs: 3.2, w: 180, h: 320, transfer: "bt709", tags: ["major_brand"] };
  assert.equal(clipFault(good), "");
  assert.equal(clipFault({ ...good, bytes: 8100000 }), "");
  for (const [over, words] of [[{ transfer: "arib-std-b67" }, /colour/], [{ transfer: "" }, /colour/], [{ bytes: 8100001 }, /11 pieces; at most 10/], [{ tags: ["com.apple.quicktime.location.ISO6709"] }, /where/], [{ tags: ["com.apple.quicktime.make"] }, /what it was made/]]) {
    assert.match(clipFault({ ...good, ...over }), words);
    assert.match(clipFault({ ...good, ...over }), /Run encode on it first\.$/);
  }
  const dir = mkdtempSync(join(tmpdir(), "wrapped-"));
  writeFileSync(join(dir, "secretword.mp4"), CLIP);
  const side = (clip) => ({ cards: { c01: { viewer: false }, c12: { clip } } });
  for (const path of ["secretword.mp4", join(dir, "secretword.mp4")]) {
    const got = clipsOf(dir, side(path), () => good);
    assert.deepEqual(Object.keys(got), ["c12"]);
    assert.ok(got.c12.bytes.equals(CLIP));
    assert.deepEqual([got.c12.secs, got.c12.w, got.c12.h, "tags" in got.c12], [3.2, 180, 320, false]);
  }
  assert.deepEqual(clipsOf(dir, { cards: {} }, () => good), {});
  assert.deepEqual(clipsOf(dir, {}, () => good), {});
  assert.throws(() => clipsOf(dir, side("secretword2.mp4"), () => good), (e) => /card c12: its video is not there/.test(e.message) && !/secretword/.test(e.message));
  assert.throws(() => clipsOf(dir, side("secretword.mp4"), () => ({ ...good, transfer: "" })), (e) => /card c12: .*Run encode/.test(e.message) && !/secretword/.test(e.message));
});

test("check: which cards have a video, how big, and whether look-only links get it; ids and sizes only", () => {
  const lines = (side) => checkLines(build(withClip(), side)).join("\n");
  const none = lines(named());
  assert.match(none, /videos on cards: c02 \(0\.0 MB, 1 piece\)/);
  assert.match(none, /look-only links get the video of: no card\n +they get c02 with its still and no Play/);
  const given = lines(named({ clipViewer: true }));
  assert.match(given, /look-only links get the video of: c02\b/);
  assert.equal(/no Play/.test(given), false);
  const hidden = lines(named({ viewer: false }));
  assert.match(hidden, /look-only links get the video of: no card/);
  assert.equal(/no Play/.test(hidden), false, "they do not get that card at all");
  for (const word of ["secretword", "mp4", "Ferry", "FERRY", "still.jpg", "A still"]) assert.equal((none + given + hidden).includes(word), false, word);
  // It is no picture, and a request of its own.
  const with1 = packSummary(build(withClip(), named()).pack);
  assert.deepEqual([with1.pictures, with1.requests], [1, 5]);
  assert.deepEqual(with1.clips, [{ id: "c02", bytes: CLIP.length, pieces: 1, viewer: false, shown: true }]);
});

test("a pack with a clip goes up, and only the clip goes up again when only the clip changed", async () => {
  const w = await desk();
  const over = (tail) => ({ ...named({ clipViewer: true }), clips: { c02: film(tail) } });
  const a = folder(withClip(), over(""));
  await w.run("upload", a.dir);
  await w.run("publish", a.dir);
  await w.run("switch", "owner");
  assert.match(await w.run("verify", a.dir), /came back whole/);
  assert.match(await w.run("upload", folder(withClip(), over("another cut")).dir), /; 1 piece to send/);
});

test("encode --small: the same passes at 540 wide; the flag anywhere, and no other", () => {
  const [one, two] = encodeArgs("in.mov", "out.mp4", "/tmp/x", true);
  const [big1, big2] = encodeArgs("in.mov", "out.mp4", "/tmp/x");
  const swap = { "1300k": "620k", "1950k": "930k", "3900k": "1860k", "128k": "96k" };
  const small = (args) => args.map((a) => swap[a] || a.replace("scale=720:1280", "scale=540:960"));
  assert.deepEqual([one, two], [small(big1), small(big2)]);
  assert.ok(one.join(" ").includes("scale=540:960:flags=lanczos") && two.includes("96k") && one.includes("620k"));
  assert.deepEqual(smallArg(["a", "b", "--small"]), { rest: ["a", "b"], small: true });
  assert.deepEqual(smallArg(["a", "b"]), { rest: ["a", "b"], small: false });
  for (const bad of [["a", "b", "--tiny"], ["a", "b", "--small", "--small"]]) assert.throws(() => smallArg(bad), /only --small/);
});

// ---------- pictures and the video, refused before they are packed ----------

const seg = (marker, text) => { const b = Buffer.from(text, "latin1"); return Buffer.concat([Buffer.from([0xff, marker, (b.length + 2) >> 8, (b.length + 2) & 255]), b]); };
const jpeg = (...blocks) => Buffer.concat([Buffer.from([0xff, 0xd8]), ...blocks, Buffer.from([0xff, 0xda, 0, 2, 1, 0xff, 0, 2, 0xff, 0xd0, 3]), Buffer.from([0xff, 0xd9])]);

test("a picture may have the blocks it is drawn with and nothing that can say more; and nothing after its end", () => {
  const jfif = seg(0xe0, "JFIF\0\x01\x01\0\0\x01\0\x01\0\0");
  const icc = seg(0xe2, "ICC_PROFILE\0\x01\x01abc");
  const adobe = seg(0xee, "Adobe\0d\0\0\0\0\x01");
  assert.equal(pictureFault(jpeg(jfif, icc, adobe, seg(0xdb, "table"))), "");
  // More than one scan, as a progressive picture has.
  const two = Buffer.concat([jpeg(jfif).subarray(0, -2), seg(0xc4, "table"), Buffer.from([0xff, 0xda, 0, 2, 9, 9, 0xff, 0xd9])]);
  assert.equal(pictureFault(two), "");
  for (const [buf, words] of [
    [jpeg(jfif, seg(0xfe, "folded by hand")), /comment/], [jpeg(seg(0xe1, "Exif\0\0")), /Exif/], [jpeg(seg(0xe1, "http://ns.adobe.com/xap/1.0/\0")), /Exif or XMP/], [jpeg(seg(0xed, "Photoshop 3.0\0")), /APP13/],
    [jpeg(seg(0xe0, "JFXX\0\x10")), /APP0/], [jpeg(seg(0xe2, "MPF\0")), /APP2/], [jpeg(seg(0xee, "Other")), /APP14/], [jpeg(seg(0xe5, "x")), /APP5/], [jpeg(seg(0xef, "x")), /APP15/],
    [Buffer.concat([jpeg(jfif), Buffer.from([0])]), /after its end/], [Buffer.concat([jpeg(jfif), jpeg(jfif)]), /after its end/],
    [Buffer.concat([two.subarray(0, -2), seg(0xfe, "late"), Buffer.from([0xff, 0xd9])]), /comment/], [jpeg(jfif).subarray(0, -2), /no end/], [jpeg(jfif).subarray(0, 12), /no end/],
  ]) {
    assert.match(pictureFault(buf), words);
    assert.equal(/folded|late/.test(pictureFault(buf)), false);
  }
});

test("pack refuses a video that is not the phone's copy: HDR, or too long, or saying where it was made", () => {
  const is = { bytes: 900000, transfer: "bt709", tags: ["encoder"] };
  assert.equal(packVideoFault(is), "");
  for (const [over, words] of [[{ transfer: "arib-std-b67" }, /colour.*encode/], [{ transfer: "" }, /colour.*encode/], [{ bytes: 24 * 810000 + 1 }, /25 pieces.*encode/], [{ tags: ["com.apple.quicktime.location.ISO6709"] }, /where.*encode/]]) assert.match(packVideoFault({ ...is, ...over }), words);
});

// ---------- the videos' names, and a clip's own still ----------

const wide = (name) => ({ w: 540, h: 960, bytes: pic(name) });

test("pack.json may name the videos and say where a clip's still is cut; without them the pack is as it was", () => {
  const said = { ...named({ clipName: "Kite film", clipPosterAt: 1.5 }) };
  said.sidecar.videoName = "Paper film";
  said.clips.c02.poster = wide("own still");
  const { pack, assets } = build(withClip(), said);
  assert.equal(pack.videoName, "Paper film");
  assert.deepEqual([pack.cards[1].clip.name, pack.cards[1].clip.poster], ["Kite film", { w: 540, h: 960, data: pic("own still").toString("base64") }]);
  const { list } = privateWordsOf({ pack, assets });
  for (const word of ["Paper film", "Kite film"]) assert.ok(list.includes(word), "the scan knows it");
  const bare = build(withClip(), named()).pack;
  assert.equal("videoName" in bare || "name" in bare.cards[1].clip || "poster" in bare.cards[1].clip, false);
});

test("a name or a still that is not right is refused, by its field and card, never by what it says", () => {
  const refuse = (c02, side, words, clip = {}) => {
    const over = named(c02);
    Object.assign(over.sidecar, side);
    Object.assign(over.clips.c02, clip);
    assert.throws(() => build(withClip(), over), (e) => words.test(e.message) && !/secretword/.test(e.message), JSON.stringify([c02, side]));
  };
  for (const videoName of ["", 7, null, "secretword".repeat(5), "secretword\nsecretword"]) refuse({}, { videoName }, /pack\.json: videoName/);
  for (const clipName of ["", 7, null, "secretword".repeat(5)]) refuse({ clipName }, {}, /pack\.json: cards\.c02: clipName/);
  for (const clipPosterAt of ["1", -1, null, NaN]) refuse({ clipPosterAt }, {}, /pack\.json: cards\.c02: clipPosterAt/);
  refuse({ clip: undefined, clipName: "secretword" }, {}, /cards\.c02: clipName and clipPosterAt go with clip/);
  refuse({ clipPosterAt: 1 }, {}, /card c02: the still of its video is not there/);
  refuse({ clipPosterAt: 1 }, {}, /card c02: the still of its video: it is not a JPEG/, { poster: { w: 1, h: 1, bytes: Buffer.from("secretword") } });
});

test("stills that are each small enough and together too long for the pack's row on the backend are refused here, before anything is uploaded", () => {
  // As large as one may be: 90,000 characters.
  const big = (name) => ({ w: 540, h: 960, bytes: Buffer.concat([JPG, END.subarray(0, 4), Buffer.from(name.padEnd(67500 - JPG.length - 6, "x")), END.subarray(-2)]) });
  assert.equal(big("a").bytes.toString("base64").length, P.WRAPPED_LIMITS.posterChars);
  const over = named({ clipPosterAt: 1 });
  over.sidecar.videoStill = { at: 1 };
  const page = withClip();
  const with2 = { ...over, sidecar: { ...over.sidecar, cards: { ...over.sidecar.cards, c03: { clip: "other.mp4", clipPosterAt: 1 } } }, videoStill: big("still"), clips: { c02: { ...over.clips.c02, poster: big("one") }, c03: { bytes: Buffer.concat([CLIP, Buffer.from("other")]), secs: 3.2, w: 180, h: 320, poster: big("two") } } };
  const twice = [page[0], page[1], card({}, el("div", { class: "wv-slot" }, el("img", { src: "p/other.jpg", alt: "Another" })), el("button", { "data-act": "clip" }, "Play"))];
  // Said plainly: how much they are, how much fits, and which is how big.
  assert.throws(() => build(twice, with2), (e) => /the stills .*too big for the pack's row: leave one of them out/.test(e.message));
  with2.clips.c03.poster = wide("a small one");
  assert.ok(build(twice, with2).pack.cards[2].clip.poster, "with one of them small it fits");
});

test("a clip's still is cut only where pack.json asks for one", () => {
  const good = { bytes: CLIP.length, secs: 3.2, w: 180, h: 320, transfer: "bt709", tags: ["major_brand"] };
  const dir = mkdtempSync(join(tmpdir(), "wrapped-"));
  writeFileSync(join(dir, "secretword.mp4"), CLIP);
  const asked = [];
  const cut = (file, at, what) => {
    asked.push([file, at, what]);
    return wide("own still");
  };
  const got = clipsOf(dir, { cards: { c01: { clip: "secretword.mp4" }, c12: { clip: "secretword.mp4", clipPosterAt: 0 } } }, () => good, undefined, cut);
  assert.deepEqual([got.c01.poster, got.c12.poster.w], [undefined, 540]);
  assert.deepEqual(asked, [[join(dir, "secretword.mp4"), 0, "cards.c12: clipPosterAt"]]);
});

test("pack.json's cover: a picture that is on a card, with its focus point; anything else is refused without its name", () => {
  const cover = (l) => build(two(), { sidecar: { cover: l } });
  const { pack } = cover({ pic: "kite", focus: "50% 30%" });
  assert.deepEqual(pack.cover, { ...pack.cards[1].pics[0], focus: "50% 30%" });
  assert.equal(cover({ pic: "kite" }).pack.cover.focus, "50% 50%");
  for (const bad of [null, "kite", {}, { pic: 7 }, { pic: "../secretword" }, { pic: "kite", focus: "top" }, { pic: "kite", more: 1 }, { pic: "secretword" }]) assert.throws(() => cover(bad), (e) => /pack\.json: cover/.test(e.message) && !/secretword/.test(e.message), JSON.stringify(bad));
});

test("pack.json's videoStill: a time in the video and a focus point; the still that was cut goes in", () => {
  const still = { w: 9, h: 16, bytes: pic("still") };
  const made = (videoStill, more = { videoStill: still }) => build(two(), { sidecar: { videoStill }, ...more }).pack;
  assert.deepEqual(made({ at: 1.5, focus: "50% 30%" }).videoStill, { w: 9, h: 16, data: still.bytes.toString("base64"), focus: "50% 30%" });
  assert.equal(made({ at: 0 }).videoStill.focus, "50% 50%");
  for (const bad of [null, 3, {}, { at: -1 }, { at: "secretword" }, { at: 1, focus: "secretword" }, { at: 1, more: 1 }]) assert.throws(() => made(bad), (e) => /pack\.json: videoStill/.test(e.message) && !/secretword/.test(e.message), JSON.stringify(bad));
  assert.throws(() => made({ at: 1 }, {}), /videoStill/);
});

// ---------- the whole video more ("extra") ----------

const more = (over = {}) => ({ ...film("an earlier cut"), secs: 80, still: { w: 9, h: 16, bytes: pic("its still") }, ...over });
const besides = (extra, video = more()) => build(two(), { sidecar: { extra }, extra: video });
const EXTRA = { file: "secretword.mp4", name: "First try", still: { at: 2, focus: "50% 20%" }, viewer: true };

test("pack.json's extra: a whole video on no card, with its name, still and who gets it; without it the pack is as it was", () => {
  const { pack, assets } = besides(EXTRA);
  assert.deepEqual(pack.extra, { id: assetId(more().bytes), bytes: more().bytes.length, secs: 80, w: 180, h: 320, viewer: true, name: "First try", still: { w: 9, h: 16, data: pic("its still").toString("base64"), focus: "50% 20%" } });
  assert.ok(assets.get(pack.extra.id).equals(more().bytes));
  assert.ok(privateWordsOf({ pack, assets }).list.includes("First try"), "the scan knows its name");
  const bare = besides({ file: "a.mp4", name: "First try" }, more({ still: null })).pack.extra;
  assert.deepEqual([bare.viewer, "still" in bare], [false, false]);
  assert.equal("extra" in build(two()).pack, false);
  const refuse = (extra, words, video) => assert.throws(() => besides(extra, video), (e) => words.test(e.message) && !/secretword/.test(e.message), JSON.stringify(extra));
  for (const bad of [null, "secretword", {}, { ...EXTRA, file: "" }, { ...EXTRA, file: 7 }, { ...EXTRA, name: undefined }, { ...EXTRA, name: "" }, { ...EXTRA, name: "secretword".repeat(5) }, { ...EXTRA, viewer: "yes" }, { ...EXTRA, clip: 1 }, { ...EXTRA, still: null }, { ...EXTRA, still: { at: -1 } }, { ...EXTRA, still: { at: 1, focus: "secretword" } }, { ...EXTRA, still: { at: 1, more: 1 } }]) refuse(bad, /pack\.json: extra: /);
  refuse(EXTRA, /its video is not there/, null);
  refuse(EXTRA, /its still is not there/, more({ still: null }));
  refuse(EXTRA, /its still: it is not a JPEG/, more({ still: { w: 1, h: 1, bytes: Buffer.from("secretword") } }));
  refuse(EXTRA, /in the pack already/, more({ bytes: Buffer.alloc(5000, 1) }));
  assert.throws(() => build(withClip(), { ...named(), sidecar: { ...named().sidecar, extra: EXTRA }, extra: { ...film(), still: more().still } }), /pack\.json: extra: its video is in the pack already/);
});

test("the extra video's file: read from the page's folder, up to 15 MB and what encode makes; its still is cut only when asked for", () => {
  const good = { bytes: CLIP.length, secs: 80, w: 720, h: 1280, transfer: "bt709", tags: [] };
  assert.equal(extraFault({ ...good, bytes: 15000000 }), "");
  assert.match(extraFault({ ...good, bytes: 15400000 }), /20 pieces; at most 19 fit\. Run encode on it first\.$/);
  assert.match(extraFault({ ...good, transfer: "arib-std-b67" }), /colour/);
  const dir = mkdtempSync(join(tmpdir(), "wrapped-"));
  writeFileSync(join(dir, "secretword.mp4"), CLIP);
  const cuts = [];
  const cut = (file, at, what) => { cuts.push([at, what]); return wide("own still"); };
  const got = extraOf(dir, { extra: EXTRA }, () => good, undefined, cut);
  assert.ok(got.bytes.equals(CLIP));
  assert.deepEqual([got.secs, got.w, got.h, got.still.w, cuts], [80, 720, 1280, 540, [[2, "extra: still"]]]);
  assert.equal(extraOf(dir, { extra: { file: "secretword.mp4", name: "x" } }, () => good, undefined, cut).still, null);
  assert.deepEqual([extraOf(dir, {}, () => good), extraOf(dir, { extra: null }, () => good), cuts.length], [null, null, 1]);
  assert.throws(() => extraOf(dir, { extra: { ...EXTRA, file: "secretword2.mp4" } }, () => good), (e) => /pack\.json: extra: its video is not there/.test(e.message) && !/secretword/.test(e.message));
  assert.throws(() => extraOf(dir, { extra: EXTRA }, () => ({ ...good, transfer: "" })), (e) => /pack\.json: extra: .*Run encode/.test(e.message) && !/secretword/.test(e.message));
});

test("check: the extra video, how big and for whom; it is no part of what every phone asks for", () => {
  const plain = packSummary(build(two()).pack);
  const big = more({ bytes: Buffer.concat([CLIP, Buffer.alloc(1700000, 3)]) });
  const s = packSummary(besides(EXTRA, big).pack);
  assert.deepEqual([s.requests, s.pictures, s.pieces], [plain.requests, plain.pictures, plain.pieces + 3]);
  assert.deepEqual(s.extra, { bytes: big.bytes.length, secs: 80, pieces: 3, viewer: true });
  const said = checkLines(besides(EXTRA, big)).join("\n");
  assert.match(said, /the extra video: 1\.\d MB, 3 pieces; look-only links get it too/);
  assert.match(said, new RegExp("about " + s.requests + " requests a phone, and 3 more for who taps the extra video"));
  assert.match(checkLines(besides({ ...EXTRA, viewer: false })).join("\n"), /look-only links do not get it/);
  assert.equal(/First try|secretword/.test(said), false);
  assert.equal(/extra/.test(checkLines(build(two())).join("\n")), false);
});

test("a pack with an extra video goes up only to a backend that takes it", () => {
  const isNew = ({ pack, assets }) => needsNew(pack, treesOf(pack, assets));
  assert.deepEqual([isNew(build(two())), isNew(besides(EXTRA))], [false, true]);
});
