// The optional section's tool (README, "An optional extra section"): packs a
// page of cards and its video, and puts the pack up on the live backend.
//
//   node scripts/wrapped.mjs encode <in> <out>     the phone's copy of the video;
//                                                  --small makes it 540 wide
//   node scripts/wrapped.mjs pack <pageDir> [out]  the pack, from index.html, p/*.jpg and pack.json;
//                                                  --piece 540000 cuts it in half pieces
//   node scripts/wrapped.mjs check <packDir>       checked again, and what look-only links get
//   node scripts/wrapped.mjs private <packDir>     its words, for the scan
//   node scripts/wrapped.mjs compare <pageDir> <packDir> [out]  the page by itself against
//                                                  the pack in the app, in pictures too
//   node scripts/wrapped.mjs upload <packDir>      what the books do not have yet; again after a break
//   node scripts/wrapped.mjs publish <packDir>     puts it up (it opens for nobody by that)
//   node scripts/wrapped.mjs switch off | owner    (all is done by hand: it says how)
//   node scripts/wrapped.mjs verify <packDir>      reads it all back as the owner's phone does
//   node scripts/wrapped.mjs status | back <version> | clean
//
// After those, the same pack as locked files on a host (scripts/wrapped-locked.mjs;
// README, "Locked files on a host"); [out] is where they are made, by default
// ~/.config/mat/wrapped-locked/<version>/:
//
//   node scripts/wrapped.mjs lock-rehearse               all of it with made-up bytes, on the real host
//   node scripts/wrapped.mjs lock <packDir> [out]        new keys, in the backend only; the files
//   node scripts/wrapped.mjs lock-check <packDir> [out]  every file is locked, and nothing else is there
//   node scripts/wrapped.mjs lock-put <packDir> [out]    checks again, then replaces all the host has
//   node scripts/wrapped.mjs lock-verify <packDir> [out] reads it all back from the host
//   node scripts/wrapped.mjs lock-on <packDir> [out]     verifies, then gives phones the key
//   node scripts/wrapped.mjs lock-off                    phones read the books again
//   node scripts/wrapped.mjs lock-down [out]             the keys deleted, the host emptied
//
// <pageDir> holds index.html (the cards as .stage > section.card, the styles in
// the page), the pictures as p/<name>.jpg, and pack.json: label, title { word,
// side, name, dates }, video (a path), posterAt (seconds), people (data-who ->
// a name in People), videoName (what the video is called) and cards: { "c04": { "viewer": false, "flash": 0 } }.
// A card may have a video of its own: "clip" (a path, a file encode made) and
// "clipViewer" (look-only links get it too; false when left out). On the page
// that card has one element with the class wv-slot (a still in it), one
// <button data-act="clip">Play</button>, and may have one
// <button data-act="clip-stop"> and one element with the class wv-time.
// "clipName" is what it is called and "clipPosterAt" (seconds) where its small
// still is cut. For the Wrapped tab: "videoStill": { "at": seconds, "focus":
// "50% 40%" } is the still on the video's large button (else the one at
// posterAt), and "cover": { "pic": "name", "focus": "50% 40%" } the picture on
// the small button of the whole, one that is on a card (else the first card's);
// focus is where each is held when its box cuts it. "extra": { "file": a path,
// "name": what it is called, "still": { "at", "focus" }, "viewer": true } is one
// whole video more, on no card: an earlier cut, say. All of these may be left out.
// What there is to do on a card is said by data attributes (README, "Things to do
// on a card"); pack and check stop on a card whose attributes do not go together.
// Music, if any, is one @font-face named wr-music whose file is an MP3 beside the
// page, its loop and beat custom properties of the styles (README, "Music").
//
// Generic, so it may be public: everything it packs is private and stays
// outside the repository (~/.config/mat/wrapped/ unless told otherwise; it
// refuses a folder inside a checkout). It prints ids, counts, sizes and times
// only: never a key, a text, a label or a file name from the content. The key
// is the owner's own (MAT_OWNER_KEY, ~/.config/mat/env), in the POST body.

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PRIVATE_DIR, ROOT, call, liveStamp, privateEnv, readConfig, withoutKeys, writtenBackendStamp } from "./release-lib.mjs";
import { P, Stop, assetId, assetsFault, needsNew, packPage, packSummary, packVersion, packFault, piecesOf, privateWordsOf, repoFault, requestsFor, rowFault, stylesTell, treesOf } from "./wrapped-lib.mjs";
import { LOCKED } from "./wrapped-locked.mjs";
import { hasParts, kindsOf, playFault } from "./wrapped-play.mjs";

const L = P.WRAPPED_LIMITS;
const stop = (why) => { throw new Stop(why); };
const mb = (n) => (n / 1e6).toFixed(1) + " MB";
const plural = (n, one) => n + " " + one + (n === 1 ? "" : "s");

function outside(path) {
  const fault = repoFault(path);
  if (fault) stop(fault);
  return path;
}

// ---- the video ----

const VF = "scale=720:1280:flags=lanczos,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv";

// The two ffmpeg passes. setparams: a clip that has been through the look to
// plain colour can keep its HDR tags. -map_metadata -1: no place, no device.
// -bf 0: no frame that is shown before one that comes after it in the file.
// With them the picture starts at 0.08 s and the sound at 0, and a file in
// fragments does not say so (no edit list): voices would come before lips.
// small: 540 wide and under half the size, for a card's own video.
export function encodeArgs(input, output, tmp, small = false) {
  const [vf, rate, max, buffer, sound] = small ? [VF.replace("720:1280", "540:960"), "620k", "930k", "1860k", "96k"] : [VF, "1300k", "1950k", "3900k", "128k"];
  const same = ["-y", "-i", input, "-vf", vf, "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-bf", "0", "-g", "48", "-b:v", rate, "-maxrate", max, "-bufsize", buffer];
  const log = join(tmp, "wr");
  return [
    [...same, "-pass", "1", "-passlogfile", log, "-an", "-f", "null", "/dev/null"],
    [...same, "-pass", "2", "-passlogfile", log, "-c:a", "aac", "-b:a", sound, "-ac", "2", "-ar", "48000", "-movflags", "+frag_keyframe+empty_moov+default_base_moof", "-map_metadata", "-1", "-map_chapters", "-1", output],
  ];
}

// Why the phone's copy can't be used, or "".
const APART = 0.03; // s
export function videoFault({ bytes, transfer, starts = [] }, piece = L.pieceChars, full = L.videoPieces) {
  const pieces = P.wrappedPartChars(bytes, piece).length;
  const most = full * L.pieceChars / piece;
  if (pieces > most) return "The video is " + mb(bytes) + ", " + pieces + " pieces; at most " + most + " fit.";
  if (starts.length && Math.max(...starts) - Math.min(...starts) > APART) return "The video's picture and sound do not start together (" + (Math.max(...starts) - Math.min(...starts)).toFixed(3) + " s apart).";
  if (transfer !== "bt709") return "The video's colour is not plain (bt709): a phone would show it wrong.";
  return "";
}

function tool(name, args) {
  const r = spawnSync(name, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) stop(name + (r.error ? " could not be run" : " failed") + ".");
  return r.stdout;
}

function probe(file) {
  const got = JSON.parse(tool("ffprobe", ["-v", "error", "-show_entries", "format=duration,size:format_tags:stream=codec_type,width,height,color_transfer,start_time", "-of", "json", file]));
  const v = (got.streams || []).find((s) => s.codec_type === "video") || stop("There is no picture in that video.");
  return { bytes: Number(got.format.size), secs: Math.round(Number(got.format.duration) * 10) / 10, w: v.width, h: v.height, transfer: v.color_transfer || "", starts: got.streams.map((s) => Number(s.start_time)).filter(Number.isFinite), tags: Object.keys(got.format.tags || {}) };
}

export function smallArg(args) {
  const rest = args.filter((a) => a !== "--small");
  if (args.length - rest.length > 1 || rest.some((a) => a.startsWith("--"))) stop("After the two files only --small, once.");
  return { rest, small: rest.length < args.length };
}

function encode(args, { log }) {
  const { rest: [input, output], small } = smallArg(args);
  if (!input || !output) stop("Say the video to read and the file to write.");
  outside(resolve(output));
  if (!existsSync(input)) stop("That video is not there.");
  const was = probe(input);
  if (/arib-std-b67|smpte2084/.test(was.transfer)) log("The source is tagged HDR. If it has not been through the look to plain colour yet, stop: this does not do it.");
  const tmp = mkdtempSync(join(tmpdir(), "wrapped-"));
  try {
    const made = join(tmp, "out.mp4");
    for (const pass of encodeArgs(input, made, tmp, small)) tool("ffmpeg", pass);
    const is = probe(made);
    const fault = videoFault(is);
    if (fault) stop(fault + " Nothing was written.");
    copyFileSync(made, output);
    log("video: " + is.w + " x " + is.h + ", " + is.secs + " s, " + mb(is.bytes) + ", " + plural(P.wrappedPartChars(is.bytes).length, "piece"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// ---- the pack ----

// Run by Chrome on a blank page: the page's text read into a document of its
// own, where no script runs and nothing loads. Every attribute and text as
// the browser reads them; comments left out.
export function walkCards(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const walk = (el) => ({
    t: el.localName, a: Object.fromEntries([...el.attributes].map((a) => [a.name, a.value])),
    k: [...el.childNodes].filter((n) => n.nodeType === 1 || n.nodeType === 3).map((n) => (n.nodeType === 3 ? n.data : walk(n))),
  });
  return {
    cards: [...doc.querySelectorAll(".stage > section.card")].map(walk),
    css: [...doc.querySelectorAll("style")].map((s) => s.textContent).join("\n"),
    sheets: doc.querySelectorAll('link[rel~="stylesheet"]').length,
  };
}

export async function walkPage(pageDir) {
  const { chromium } = await import("playwright-core");
  const html = readFileSync(join(pageDir, "index.html"), "utf8");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage();
    return await page.evaluate(walkCards, html);
  } finally {
    await browser.close();
  }
}

function readSidecar(pageDir) {
  try {
    return JSON.parse(readFileSync(join(pageDir, "pack.json"), "utf8"));
  } catch {
    return stop("There is no pack.json beside the page, or it is not JSON.");
  }
}

export function packFolder(pageDir, walked, media) {
  if (walked.sheets) stop("The page has a style sheet in a file of its own: put its text in the page.");
  return packPage({
    ...walked, ...media, sidecar: readSidecar(pageDir),
    readPicture: (name) => readFileSync(join(pageDir, "p", name + ".jpg")),
    readFont: (src) => {
      const inline = /^data:[^,]*;base64,(.*)$/s.exec(src);
      if (inline) return Buffer.from(inline[1], "base64");
      if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(src)) stop("The styles: a font is not a file beside the page.");
      try {
        return readFileSync(join(pageDir, src));
      } catch {
        return stop("The styles: a font's file is not there.");
      }
    },
  });
}

export function writePack(outDir, { pack, assets }) {
  mkdirSync(join(outDir, "assets"), { recursive: true, mode: 0o700 });
  for (const [id, buf] of assets) writeFileSync(join(outDir, "assets", id), buf, { mode: 0o600 });
  writeFileSync(join(outDir, "pack.json"), JSON.stringify(pack), { mode: 0o600 });
}

// The still: 540 wide, as good as fits in its cells.
function posterOf(video, at, what = "posterAt") {
  for (const q of [3, 5, 7, 10, 14, 19, 25, 31]) {
    const tmp = mkdtempSync(join(tmpdir(), "wrapped-"));
    try {
      const file = join(tmp, "poster.jpg");
      tool("ffmpeg", ["-y", "-ss", String(at), "-i", video, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", String(q), "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:v", "+bitexact", file]);
      if (!existsSync(file)) stop("pack.json: " + what + " is past the end of the video.");
      const bytes = readFileSync(file);
      const { w, h } = probe(file);
      if (Math.ceil(bytes.length / 3) * 4 <= L.posterChars) return { w, h, bytes };
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  return stop("The still does not fit in " + L.posterChars + " characters.");
}

// Why pack can't take this video, or "": it has to be what encode makes.
export function packVideoFault(is, piece, full) {
  const fault = is.tags.some((t) => /location|make|model/i.test(t)) ? "The video says where or with what it was made." : videoFault(is, piece, full);
  return fault && fault + " Run encode on it first.";
}

// The same for a card's own video, which is shorter.
export const clipFault = (is, piece) => packVideoFault(is, piece, L.clipPieces);

// And for the whole one beside the first.
export const extraFault = (is, piece) => packVideoFault(is, piece, L.extraPieces);

// The video pack.json's extra names: { bytes, secs, w, h, still }, or null. What is wrong with the entry itself packPage says.
export function extraOf(pageDir, side, look = probe, piece, cut = posterOf) {
  const { file: name, still } = side.extra || {};
  if (typeof name !== "string" || !name) return null;
  const file = isAbsolute(name) ? name : join(pageDir, name);
  if (!existsSync(file)) stop("pack.json: extra: its video is not there.");
  const is = look(file);
  const fault = extraFault(is, piece);
  if (fault) stop("pack.json: extra: " + fault);
  return { bytes: readFileSync(file), secs: is.secs, w: is.w, h: is.h, still: still && Number.isFinite(still.at) && still.at >= 0 ? cut(file, still.at, "extra: still") : null };
}

// The videos pack.json names for cards: { c02: { bytes, secs, w, h, poster } }. What is
// wrong with an entry itself packPage says.
export function clipsOf(pageDir, side, look = probe, piece, cut = posterOf) {
  const out = {};
  for (const [id, c] of Object.entries(side.cards || {})) {
    if (!/^c\d{2}$/.test(id) || !c || typeof c.clip !== "string" || !c.clip) continue;
    const file = isAbsolute(c.clip) ? c.clip : join(pageDir, c.clip);
    if (!existsSync(file)) stop("card " + id + ": its video is not there.");
    const is = look(file);
    const fault = clipFault(is, piece);
    if (fault) stop("card " + id + ": " + fault);
    out[id] = { bytes: readFileSync(file), secs: is.secs, w: is.w, h: is.h };
    if (Number.isFinite(c.clipPosterAt) && c.clipPosterAt >= 0) out[id].poster = cut(file, c.clipPosterAt, "cards." + id + ": clipPosterAt");
  }
  return out;
}

function mediaOf(pageDir, piece) {
  const side = readSidecar(pageDir);
  if (typeof side.video !== "string" || typeof side.posterAt !== "number" || !(side.posterAt >= 0)) stop("pack.json: it needs video (a path) and posterAt (seconds).");
  const file = isAbsolute(side.video) ? side.video : join(pageDir, side.video);
  if (!existsSync(file)) stop("pack.json: the video is not there.");
  const is = probe(file);
  const fault = packVideoFault(is, piece);
  if (fault) stop(fault);
  const { secs, w, h } = is;
  const own = side.videoStill;
  const videoStill = own && Number.isFinite(own.at) && own.at >= 0 ? posterOf(file, own.at, "videoStill") : null;
  return { video: { bytes: readFileSync(file), secs, w, h }, poster: posterOf(file, side.posterAt), videoStill, clips: clipsOf(pageDir, side, probe, piece), extra: extraOf(pageDir, side, probe, piece) };
}

// `--piece 540000`: half pieces, when full ones prove slow on the live web app.
export function pieceArg(args) {
  const rest = args.slice();
  let piece = L.pieceChars;
  const at = rest.findIndex((a) => a.startsWith("--"));
  if (at !== -1) {
    const [name, n] = rest.splice(at, 2);
    piece = Number(n);
    if (name !== "--piece" || !L.pieceSizes.includes(piece)) stop("After the folders only --piece " + L.pieceSizes.join(" or ") + ".");
  }
  return { rest, piece };
}

async function pack(args, ctx) {
  const { rest: [pageDir, out = join(PRIVATE_DIR, "wrapped")], piece } = pieceArg(args);
  if (!pageDir) stop("Say the folder of the page.");
  outside(resolve(out));
  if (resolve(out) === resolve(pageDir)) stop("Write the pack to a folder of its own, not over the page.");
  if (!existsSync(join(pageDir, "index.html"))) stop("There is no index.html in that folder.");
  const made = packFolder(pageDir, await walkPage(pageDir), { ...mediaOf(pageDir, piece), piece });
  writePack(out, made);
  ctx.log("packed " + made.pack.v);
  return check([out], ctx);
}

// A packed folder, checked again from the files as they are.
export function readPack(dir) {
  if (!dir) stop("Say the folder of the pack.");
  const read = (id) => readFileSync(join(dir, "assets", id));
  let made;
  try {
    made = JSON.parse(readFileSync(join(dir, "pack.json"), "utf8"));
  } catch {
    stop("There is no pack in that folder.");
  }
  const said = P.validateWrappedPack(made);
  if (!said.ok) stop("The pack is not right: " + said.message);
  const long = rowFault(made);
  if (long) stop("The pack is not right: " + long);
  if (packVersion(made) !== made.v) stop("The pack was changed after it was packed: pack it again.");
  const lost = assetsFault(made, read);
  if (lost) stop(lost);
  const css = P.wrappedCssFault(read(made.css.id).toString());
  if (css) stop("The styles: " + css);
  const trees = made.cards.map((c) => JSON.parse(read(c.tree.id).toString()));
  for (const [i, c] of made.cards.entries()) {
    const fault = P.wrappedTreeFault(trees[i], c.pics.map((p) => p.id)) || playFault(trees[i], c.clip ? c.clip.secs : 0);
    if (fault) stop("card " + c.id + ": " + fault);
  }
  const apart = packFault(made.cards, trees);
  if (apart) stop(apart);
  return { pack: made, assets: new Map(P.wrappedAssets(made).map((a) => [a.id, read(a.id)])) };
}

function check([dir], { log }) {
  const { pack: made, assets } = readPack(dir);
  const s = packSummary(made);
  log("pack " + s.v + ": " + plural(s.cards, "card") + ", " + plural(s.pictures, "picture") + ", " + plural(s.fonts, "font") + ", " + mb(s.bytes));
  log("  look-only links get: " + (s.viewerCards.join(" ") || "no card"));
  log("  not for look-only links: " + (s.hiddenCards.join(" ") || "none"));
  if (s.sharedPictures) log("  " + plural(s.sharedPictures, "picture") + " of those is on a card they do get as well, so they can have it");
  log("  the whole video and the whole style sheet go to look-only links too");
  if (s.clips.length) {
    log("  videos on cards: " + s.clips.map((c) => c.id + " (" + mb(c.bytes) + ", " + plural(c.pieces, "piece") + ")").join(" "));
    log("  look-only links get the video of: " + (s.clips.filter((c) => c.viewer).map((c) => c.id).join(" ") || "no card"));
    const still = s.clips.filter((c) => c.shown && !c.viewer).map((c) => c.id);
    if (still.length) log("  they get " + still.join(" and ") + " with its still and no Play");
  }
  const trees = treesOf(made, assets);
  const todo = made.cards.map((c, i) => [c.id, kindsOf(trees[i])]).filter(([, kinds]) => kinds.length);
  if (todo.length) log("  things to do: " + todo.map(([id, kinds]) => id + " (" + kinds.join(", ") + ")").join(" "));
  if (s.extra) log("  the extra video: " + mb(s.extra.bytes) + ", " + plural(s.extra.pieces, "piece") + "; look-only links " + (s.extra.viewer ? "get it too" : "do not get it"));
  if (needsNew(made, trees)) log("  the app and the backend that take them have to be live before this is uploaded");
  const parted = made.cards.filter((c, i) => c.clip && hasParts(trees[i])).map((c) => c.id);
  if (parted.length) log("  played in parts, and never offered by itself: the video of " + parted.join(" and "));
  const tell = stylesTell(made, assets);
  if (tell.length) log("  the style sheet has words of a hidden card in it (content: \"...\"): " + tell.join(" "));
  if (!s.fits) log("  " + s.pieces + " pieces: too much, it does not fit in the books even when they are empty");
  else {
    log("  " + s.pieces + " pieces" + (made.piece === L.pieceChars ? "" : " of " + made.piece.toLocaleString("en-US") + " characters") + ", " + s.full + " the books hold (" + Math.round(100 * s.chars / s.room) + "%)");
    log("  a second pack that changes only the video " + (s.second ? "fits beside it" : "does not fit beside it"));
  }
  log("  about " + s.requests + " requests a phone" + (s.extra ? ", and " + s.extra.pieces + " more for who taps the extra video" : ""));
}

// Whether the published code has these words already (then they are no
// secret, and the scan would stop every release on them). Read from
// origin/main, never this branch: a word that slipped in here is still caught.
function published(word) {
  const r = spawnSync("git", ["grep", "-q", "-i", "-I", "-F", "-f", "-", "origin/main"], { cwd: ROOT, input: word + "\n", stdio: ["pipe", "ignore", "ignore"] });
  if (r.status !== 0 && r.status !== 1) stop("Could not read origin/main: run git fetch, then this again.");
  return r.status === 0;
}

function privateList([dir], { log, isPublic = published, to = PRIVATE_DIR }) {
  const { pack: made, assets } = readPack(dir);
  const { list, left } = privateWordsOf({ pack: made, assets, people: Object.fromEntries(made.cards.map((c) => [c.id, c.who])) }, isPublic);
  const file = join(outside(resolve(to)), "wrapped-private.txt");
  mkdirSync(to, { recursive: true, mode: 0o700 });
  writeFileSync(file, list.join("\n") + "\n", { mode: 0o600 });
  log("private: " + list.length + " texts for the scan" + (left ? "; " + left + " left out, in the published code already" : ""));
}

// The page as it is against the pack in the app, on this Mac alone: a server of
// its own and the backend in memory.
async function compare([pageDir, packDir, out = join(PRIVATE_DIR, "wrapped-compare")], { log }) {
  if (!pageDir || !packDir) stop("Say the folder of the page and the folder of the pack.");
  outside(resolve(out));
  if (!existsSync(join(pageDir, "index.html"))) stop("There is no index.html in that folder.");
  const { compareFolders } = await import("./wrapped-compare.mjs");
  await compareFolders(resolve(pageDir), readPack(packDir), resolve(out), log);
}

// ---- the live backend ----

// A put is three of the Sheets requests the section may make in a minute (SHEETS_MINUTE in backend/Pure.js).
const PUT_EVERY_MS = 10000;
const WAIT_MS = 10000;
const TRIES = 13;
// Asked again when the answer was lost: the same question twice does no harm.
const AGAIN = ["load", "wrapped", "wrappedPieces", "wrappedHave", "wrappedPut", "wrappedStatus", "wrappedLockPut", "wrappedLockTurn", "wrappedLockGet"];

// One question, answered or stopped: busy is waited out, for two minutes at most.
async function ask(ctx, action, args = {}) {
  const key = ctx.env.MAT_OWNER_KEY;
  if (!key) stop("There is no MAT_OWNER_KEY: the owner's own key, in " + join("~", ".config", "mat", "env") + ".");
  for (let i = 1; ; i++) {
    let r = null;
    const from = ctx.now();
    try {
      r = await ctx.call(ctx.apiUrl, key, action, args);
    } catch {
      // Its text can quote the request: left out.
    }
    if (r && r.ok === true) return { data: r.data, ms: ctx.now() - from };
    if (r && r.error !== "busy") return { error: r.error || "no answer", message: String(r.message || "") };
    if (!r && !AGAIN.includes(action)) stop("No answer from the backend to " + action + ". It may have been done all the same: look with status.");
    if (i >= TRIES) stop(r ? "The backend is still busy after two minutes. Run this again later." : "No answer from the backend.");
    await ctx.sleep(WAIT_MS);
  }
}

async function must(ctx, action, args) {
  const r = await ask(ctx, action, args);
  if (r.error) stop(action + ": " + r.error + ". " + r.message);
  return r;
}

// A pack with things to do, or with the extra video, goes up only to a backend that takes them: this checkout's own (Stamp.js). One from before
// refuses it, at the very end; and a phone still on the app from before leaves those cards out.
async function takesIt(ctx, made, assets) {
  if (!needsNew(made, treesOf(made, assets))) return;
  const [live, own] = [await ctx.liveStamp(ctx.apiUrl), writtenBackendStamp()];
  if (!live || live !== own) stop("The live backend (" + (live || "no answer") + ") is not the one of this checkout (" + own + "), which takes what is new in this pack. Release first, then this. Nothing was sent.");
}

async function upload([dir], ctx) {
  const { pack: made, assets } = readPack(dir);
  await takesIt(ctx, made, assets);
  // peek: a look, not the owner opening the app.
  const { data } = await must(ctx, "load", { peek: true });
  const names = (data.people || []).map((p) => p.name);
  if (data.personal !== true || !names.length || data.me !== names[0]) stop("That key is not the owner's own link. Nothing was sent.");
  for (const c of made.cards) if (c.who && !names.includes(c.who)) stop("card " + c.id + ": its who is nobody on the trip. Nothing was sent.");
  const ids = [...assets.keys()];
  const have = (await must(ctx, "wrappedHave", { ids, piece: made.piece })).data.have;
  const todo = ids.filter((id) => !have.includes(id)).flatMap((id) => piecesOf(id, assets.get(id), made.piece));
  ctx.log("upload: " + have.length + " of " + ids.length + " assets are there; " + plural(todo.length, "piece") + " to send" + (todo.length ? ", about " + Math.ceil(todo.length * PUT_EVERY_MS / 60000) + " min or more" : ""));
  let next = 0;
  for (const [i, piece] of todo.entries()) {
    if (ctx.now() < next) await ctx.sleep(next - ctx.now());
    next = ctx.now() + PUT_EVERY_MS;
    const { ms } = await must(ctx, "wrappedPut", piece);
    ctx.log("  " + (i + 1) + " of " + todo.length + ", " + ms + " ms");
  }
  ctx.log("uploaded: " + ids.length + " of " + ids.length + " assets");
}

async function publish([dir], ctx) {
  const { pack: made, assets } = readPack(dir);
  await takesIt(ctx, made, assets);
  const { data } = await must(ctx, "wrappedPublish", { pack: made });
  ctx.log("published " + data.v + ": " + plural(data.cards, "card") + ", " + data.viewerCards + " for look-only links, " + plural(data.pieces, "piece") + ". The switch is as it was.");
}

async function verify([dir], ctx) {
  const { pack: made, assets } = readPack(dir);
  const first = await ask(ctx, "wrapped");
  if (first.error) stop("The section is not open to this key. Publish first, then switch owner, then this.");
  if (first.data.v !== made.v) stop("This pack is not the one that is up (" + first.data.v + ").");
  if (first.data.cards.length !== made.cards.length) stop("The backend sent " + first.data.cards.length + " cards of " + made.cards.length + ".");
  const got = new Map();
  const isExtra = (a) => !!made.extra && a.id === made.extra.id;
  const all = P.wrappedAssets(made);
  const times = [first.ms, ...await fetchAll(ctx, made, all.filter((a) => !isExtra(a)), got)];
  const more = made.extra ? await fetchAll(ctx, made, all.filter(isExtra), got) : null; // no part of what a phone fetches by itself
  for (const [id, buf] of assets) {
    const text = piecesOf(id, buf, made.piece).map((p) => got.get(id + ":" + p.n)).join("");
    if (assetId(Buffer.from(text, "base64")) !== id) stop("asset " + id + " came back different.");
  }
  ctx.log("verified " + made.v + ": all " + assets.size + " assets came back whole");
  ctx.log("  " + timesLine(times));
  if (more) ctx.log("  the extra video apart: " + timesLine(more));
}
function timesLine(times) {
  times.sort((a, b) => a - b);
  return times.length + " requests, median " + times[Math.floor(times.length / 2)] + " ms, slowest " + times[times.length - 1] + " ms";
}
// Some of its assets, piece by piece into got; what each request took (ms).
async function fetchAll(ctx, made, some, got) {
  const times = [];
  for (const request of requestsFor(some, made.piece)) {
    for (let want = request; want.length;) {
      const { data, ms } = await must(ctx, "wrappedPieces", { v: made.v, want });
      if (data.stale) stop("Another pack was put up meanwhile.");
      if (!data.parts.length) stop("asset " + want[0][0] + ", piece " + want[0][1] + ": the backend does not send it.");
      times.push(ms);
      for (const [id, n, text] of data.parts) got.set(id + ":" + n, text);
      want = want.filter(([id, n]) => !got.has(id + ":" + n));
    }
  }
  return times;
}

async function turn([to], ctx) {
  if (to === "all") {
    ctx.log("Only the owner can open it to everyone, by hand: script.google.com, the app's project, Project Settings, Script Properties, the row WRAPPED, type all, Save.");
    ctx.log("To close it again, the same row: off.");
    return;
  }
  if (to !== "off" && to !== "owner") stop("Say switch off or owner.");
  ctx.log("switch " + (await must(ctx, "wrappedSwitch", { to })).data.switch);
}

async function status(args, ctx) {
  const s = (await must(ctx, "wrappedStatus")).data;
  ctx.log("switch " + s.switch + (s.ready ? "" : "; the books are not made: run migrate"));
  ctx.log("live " + (s.live || "none") + ", before it " + (s.prev || "none"));
  if (s.ready) ctx.log("kept: " + plural(s.books.reduce((n, b) => n + b.rows, 0), "piece") + ", " + P.wrappedFullness(s.books));
}

async function back([v], ctx) {
  if (!/^[0-9a-f]{12}$/.test(v || "")) stop("Say the version to go back to (status prints it).");
  ctx.log("up now: " + (await must(ctx, "wrappedLive", { v })).data.v);
}

async function clean(args, ctx) {
  ctx.log("cleared " + (await must(ctx, "wrappedClean")).data.cleared + " pieces that neither the live pack nor the one before it uses");
}

// ---- which command ----

const COMMANDS = { encode, pack, check, private: privateList, compare, upload, publish, switch: turn, verify, status, back, clean,
  ...Object.fromEntries(Object.entries(LOCKED).map(([name, fn]) => [name, (args, ctx) => fn(args, { ...ctx, ask, must, readPack })])) };

// ctx: { log, env, apiUrl, call, liveStamp, now, sleep }; in tests, stand-ins for the
// network, the clock and git.
export async function run([name, ...args], ctx) {
  if (!Object.prototype.hasOwnProperty.call(COMMANDS, name || "")) stop("Say one of: " + Object.keys(COMMANDS).join(", ") + ".");
  return COMMANDS[name](args, ctx);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ctx = { log: (s) => console.log(s), env: privateEnv(), apiUrl: readConfig().apiUrl, call, liveStamp, now: Date.now, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
  run(process.argv.slice(2), ctx).catch((e) => {
    // Another kind of error could quote a file's name or its text: its kind only.
    console.error("wrapped: " + (e instanceof Stop ? withoutKeys(e.message, privateEnv()) : "it stopped on an error (" + ((e && (e.code || e.name)) || "unknown") + ")"));
    process.exitCode = 1;
  });
}
