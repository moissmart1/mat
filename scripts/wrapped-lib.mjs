// The pure half of scripts/wrapped.mjs: turns a page of cards, already walked
// in a browser, into the pack the backend takes (backend/Wrapped.js): the
// styles rewritten for a shadow root, one tree of data per card, every asset
// named by its hash. Generic: it knows nothing of what a page says, and
// whatever it stops on, it says the card and the rule, never the content.

import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { hasParts, playFault, spoken } from "./wrapped-play.mjs";

// The backend's own limits and checks, the same file the backend runs.
export const P = createRequire(import.meta.url)("../backend/Pure.js");
const L = P.WRAPPED_LIMITS;

export class Stop extends Error {}
const stop = (why) => { throw new Stop(why); };

export const assetId = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 32);

// ---- where it may write ----

// Why a path can't be written to, or "": it is inside a checkout of this
// repository (this one or a worktree), links followed.
export function repoFault(path) {
  let at = resolve(path);
  const rest = [];
  while (!existsSync(at)) {
    rest.unshift(basename(at));
    at = dirname(at);
  }
  for (let dir = join(realpathSync(at), ...rest); ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git")) && existsSync(join(dir, "backend", "Pure.js"))) return "That is inside the repository, which is public. Choose a folder outside it.";
    if (dirname(dir) === dir) return "";
  }
}

// ---- the styles ----

// Reads on from i to the first of `ends` outside comments, strings and
// brackets; -1 when there is none.
function until(text, i, ends) {
  let depth = 0;
  for (; i < text.length; i++) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "*") {
      const e = text.indexOf("*/", i + 2);
      if (e === -1) return -1;
      i = e + 1;
    } else if (c === '"' || c === "'") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
    } else if (c === "\\") i++;
    else if (depth === 0 && ends.includes(c)) return i;
    else if (c === "(" || c === "[") depth++;
    else if ((c === ")" || c === "]") && depth) depth--;
  }
  return -1;
}

// The end of the block that opens at i (its "}"), or -1.
function blockEnd(text, i) {
  for (let depth = 1, at = i + 1; ; at++) {
    at = until(text, at, "{}");
    if (at === -1) return -1;
    depth += text[at] === "{" ? 1 : -1;
    if (depth === 0) return at;
  }
}

const bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, " ").trim();
const WHOLE = /^(?::root|html|body|html\s*,\s*body)$/i;
const NAMED = /(^|[^\w.#:\-[])(html|body)(?![\w-])|:root(?![\w-])/i;
// A selector without its strings and attribute brackets, for NAMED.
const plain = (s) => bare(s).replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, "").replace(/\[[^\]]*\]/g, "");

// "a:b; c:d" -> [["a", "b"], ["c", "d"]], strings and brackets respected.
export function parseStyle(text) {
  const out = [];
  for (let i = 0; i < text.length;) {
    let e = until(text, i, ";");
    if (e === -1) e = text.length;
    const one = bare(text.slice(i, e));
    const colon = one.indexOf(":");
    if (colon > 0) {
      const key = one.slice(0, colon).trim();
      out.push([key.startsWith("--") ? key : key.toLowerCase(), one.slice(colon + 1).trim()]);
    }
    i = e + 1;
  }
  return out;
}

function fontFrom(block, n) {
  const d = Object.fromEntries(parseStyle(block));
  const url = /url\(\s*("[^"]*"|'[^']*'|[^)]*?)\s*\)/i.exec(d.src || "");
  if (!url || !d["font-family"]) stop("the styles: font " + n + " has no family or no file");
  const tidy = (v) => (v || "normal").replace(/\s+/g, " ").toLowerCase();
  const strip = (v) => v.replace(/^(["'])([\s\S]*)\1$/, "$2");
  return { family: strip(d["font-family"]), weight: tidy(d["font-weight"]), stretch: tidy(d["font-stretch"]), style: tidy(d["font-style"]), src: strip(url[1]) };
}

// The page's styles for a shadow root -> { css, fonts }. Every @font-face is
// taken out; a top-level rule for :root, html, body or html,body is for :host;
// everything else is byte for byte as it was. Any other rule that names one
// of the three would mean nothing in there: it stops.
export function rewriteCss(text) {
  let css = "";
  const fonts = [];
  let rule = 0;
  const walk = (from, to, top) => {
    for (let i = from; i < to;) {
      const e = until(text, i, "{;");
      if (e === -1 || e >= to) {
        if (top) css += text.slice(i, to);
        return;
      }
      if (top && bare(text.slice(i, e)) !== "") rule++;
      if (text[e] === ";") {
        if (top) css += text.slice(i, e + 1);
        i = e + 1;
        continue;
      }
      const end = blockEnd(text, e);
      if (end === -1 || end >= to) stop("the styles: rule " + rule + " is not closed");
      const head = text.slice(i, e);
      const sel = bare(head);
      if (/^@font-face$/i.test(sel) && top) {
        css += head.slice(0, head.search(/@font-face/i));
        fonts.push(fontFrom(text.slice(e + 1, end), fonts.length + 1));
      } else if (sel.startsWith("@")) {
        if (!/^@(-\w+-)?(keyframes|property|counter-style|page)/i.test(sel)) walk(e + 1, end, false);
        if (top) css += text.slice(i, end + 1);
      } else if (top && WHOLE.test(sel)) {
        // Only the selector changes: what stands around it stays.
        const at = head.length - head.trimStart().length;
        const lead = /^(?:\s|\/\*[\s\S]*?\*\/)*/.exec(head)[0].length;
        css += head.slice(0, Math.max(at, lead)) + ":host" + /\s*$/.exec(head)[0] + text.slice(e, end + 1);
      } else {
        if (NAMED.test(plain(sel))) stop("the styles: rule " + rule + " has a selector with html, body or :root in it, which means nothing to a card. Write it for a class.");
        if (top) css += text.slice(i, end + 1);
      }
      i = end + 1;
    }
  };
  walk(0, text.length, true);
  return { css, fonts };
}

// ---- the music ----

// The one face that is no font: the phone takes it out of the fonts and plays it (README, "Music").
const MUSIC = "wr-music";

// How an MP3 begins: an ID3 tag, or at once with a frame's sync, eleven bits set.
const isMp3 = (buf) => buf.toString("latin1", 0, 3) === "ID3" || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);

// The faces as the pack holds them. A second face of that name the phone would never load, and it cannot say
// that what it was given does not play, so both stop here.
function packFonts(faces, readFont, keep) {
  if (faces.filter((f) => f.family === MUSIC).length > 1) stop("the styles: at most one face named " + MUSIC);
  return faces.map((f) => {
    const buf = readFont(f.src);
    if (f.family === MUSIC && !isMp3(buf)) stop("the styles: the music (" + MUSIC + ") is not an MP3");
    return { ...keep(buf), family: f.family, weight: f.weight, stretch: f.stretch, style: f.style };
  });
}

// ---- the pictures ----

// The blocks of an application that only say how to draw it, by how they begin.
const APP_OK = { 0xe0: "JFIF\0", 0xe2: "ICC_PROFILE\0", 0xee: "Adobe" };

// Why a picture can't be used, or "": a JPEG, within the limit, with nothing
// in it but what it is drawn with (no Exif, XMP, caption or comment, which can
// say where, when or what), and nothing after its end.
export function pictureFault(buf, max = L.pictureBytes) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return "it is not a JPEG";
  if (buf.length > max) return "it is too big (" + buf.length + " bytes, at most " + max + ")";
  const none = "it has no end: it was cut short";
  for (let i = 2; ;) {
    if (i + 1 >= buf.length || buf[i] !== 0xff) return none;
    const m = buf[i + 1];
    if (m === 0xff) {
      i += 1;
      continue;
    }
    if (m === 0xd9) return i + 2 === buf.length ? "" : "it has something after its end: save it again";
    if (i + 4 > buf.length) return none;
    const end = i + 2 + buf.readUInt16BE(i + 2);
    if (m === 0xe1) return "it has an Exif or XMP block: save it without";
    if (m === 0xfe) return "it has a comment block: save it without";
    if (m >= 0xe0 && m <= 0xef) {
      const start = APP_OK[m];
      if (!start || buf.toString("latin1", i + 4, i + 4 + start.length) !== start) return "it has a block it is not drawn with (APP" + (m - 0xe0) + "): save it without";
    }
    i = end;
    // After a scan's head, its bytes: on to the next marker (not a stuffed ff, not a restart).
    if (m === 0xda) while (i < buf.length && !(buf[i] === 0xff && buf[i + 1] !== 0 && !(buf[i + 1] >= 0xd0 && buf[i + 1] <= 0xd7))) i++;
  }
}

// ---- the cards ----

const SIDE_KEYS = ["label", "title", "video", "videoName", "posterAt", "videoStill", "cover", "extra", "people", "cards"];
const NAME = "a name of 1 to " + L.label + " characters, on one line";
const isName = (s) => P.wrappedLine_(s, 1, L.label);

function sidecarFault(side, count) {
  if (!side || typeof side !== "object" || Object.keys(side).some((k) => !SIDE_KEYS.includes(k))) return "it has a field that is not one of " + SIDE_KEYS.join(", ");
  if (side.videoName !== undefined && !isName(side.videoName)) return "videoName is " + NAME;
  if (side.videoStill !== undefined) {
    const { at, focus = "50% 50%", ...more } = side.videoStill || {};
    if (!(Number.isFinite(at) && at >= 0) || !P.WRAPPED_FOCUS_RE_.test(focus) || Object.keys(more).length) return "videoStill: at (a time in seconds) and focus (as 50% 40%), no more";
  }
  if (side.cover !== undefined) {
    const { pic, focus = "50% 50%", ...more } = side.cover || {};
    if (typeof pic !== "string" || !/^[A-Za-z0-9_-]+$/.test(pic) || !P.WRAPPED_FOCUS_RE_.test(focus) || Object.keys(more).length) return "cover: pic (the name of a picture of a card) and focus (as 50% 40%), no more";
  }
  if (side.extra !== undefined) {
    const { file, name, still, viewer = false, ...more } = side.extra || {};
    if (typeof file !== "string" || !file || typeof viewer !== "boolean" || Object.keys(more).length) return "extra: file (the path of a video), name, and if you like still and viewer (true or false), no more";
    if (!isName(name)) return "extra: name is " + NAME;
    const { at, focus = "50% 50%", ...rest } = still === undefined ? { at: 0 } : still || {};
    if (!(Number.isFinite(at) && at >= 0) || !P.WRAPPED_FOCUS_RE_.test(focus) || Object.keys(rest).length) return "extra: still: at (a time in seconds) and focus (as 50% 40%), no more";
  }
  for (const [id, c] of Object.entries(side.cards || {})) {
    if (!/^c\d{2}$/.test(id) || Number(id.slice(1)) < 1 || Number(id.slice(1)) > count) return "cards: one of them is not a card of the page (c01 to c" + String(count).padStart(2, "0") + ")";
    if (!c || typeof c !== "object" || Object.keys(c).some((k) => !["viewer", "flash", "clip", "clipViewer", "clipName", "clipPosterAt"].includes(k))) return "cards." + id + ": only viewer, flash, clip, clipViewer, clipName and clipPosterAt";
    if (c.viewer !== undefined && typeof c.viewer !== "boolean") return "cards." + id + ": viewer is true or false";
    if (c.flash !== undefined && !(Number.isInteger(c.flash) && c.flash >= 0 && c.flash <= 40)) return "cards." + id + ": flash is a whole number, 0 to 40";
    if (c.clip !== undefined && (typeof c.clip !== "string" || !c.clip)) return "cards." + id + ": clip is the path of a video";
    if (c.clipViewer !== undefined && typeof c.clipViewer !== "boolean") return "cards." + id + ": clipViewer is true or false";
    if (c.clipName !== undefined && !isName(c.clipName)) return "cards." + id + ": clipName is " + NAME;
    if (c.clipPosterAt !== undefined && !(Number.isFinite(c.clipPosterAt) && c.clipPosterAt >= 0)) return "cards." + id + ": clipPosterAt is a time in seconds";
    if ((c.clipName !== undefined || c.clipPosterAt !== undefined) && !c.clip) return "cards." + id + ": clipName and clipPosterAt go with clip";
    if (c.clipViewer !== undefined && !c.clip) return "cards." + id + ": clipViewer goes with clip";
    if (c.clipViewer && c.viewer === false) return "cards." + id + ": clipViewer is true and viewer false: a look-only link can't have the video of a card it does not get";
  }
  return "";
}

// Why a card's places for a video are not right, or "": the slot with its
// still, Play, and at most one Done and one time line when pack.json names a
// video for it; none of them when it does not.
function placesFault(tree, named) {
  const all = [];
  const walk = (o, root) => {
    if (typeof o === "string") return;
    all.push({ o, root, act: o.a && o.a.act, names: (o.c || "").split(" ") });
    (o.k || []).forEach((k) => walk(k, false));
  };
  walk(tree, true);
  const acts = (act) => all.filter((x) => x.act === act);
  const classed = (name) => all.filter((x) => x.names.includes(name));
  const [plays, stops, slots, times] = [acts("clip"), acts("clip-stop"), classed("wv-slot"), classed("wv-time")];
  // Played in parts, it has no place of its own to be played whole (playFault looks at the parts).
  if (hasParts(tree)) return plays.length + stops.length + slots.length + times.length ? "its video is played in parts (data-part), so it has no data-act=\"clip\", wv-slot or wv-time" : "";
  if (!named) return plays.length + stops.length + slots.length + times.length ? "it has a place for a video and pack.json names none" : "";
  const hasPicture = (o) => typeof o === "object" && (o.t === "img" || (o.k || []).some(hasPicture));
  const text = (o) => (o.k || []).every((k) => typeof k === "string") && (o.k || []).join("").trim();
  if (plays.length !== 1 || plays[0].o.t !== "button" || text(plays[0].o) !== "Play") return "a video needs one button data-act=\"clip\", its text plainly Play";
  if (slots.length !== 1 || slots[0].root || !hasPicture(slots[0].o)) return "a video needs one element with the class wv-slot inside the card, with a still in it";
  if (stops.length > 1 || stops.some((x) => x.o.t !== "button")) return "at most one data-act=\"clip-stop\", and it is a button";
  if (times.length > 1) return "at most one element with the class wv-time";
  return "";
}

// Why the cards of a pack do not go together, or "". A video played in parts is never offered by itself (js/wrapped.js
// parts()): from the list alone the app takes one with a name for one that may be.
export function packFault(cards, trees) {
  const has = (o, k) => typeof o === "object" && ((!!o.a && k in o.a) || (o.k || []).some((x) => has(x, k)));
  const tally = cards.findIndex((c, i) => has(trees[i], "tally"));
  if (tally !== -1 && !trees.some((t) => has(t, "ask"))) return "card " + cards[tally].id + ": a data-tally and no card asks anything";
  const stays = cards.find((c, i) => c.who && has(trees[i], "stay"));
  if (stays) return "card " + stays.id + ": data-stay on somebody's own card, which comes first of the people's";
  const inParts = cards.filter((c, i) => c.clip && hasParts(trees[i]));
  if (!inParts.length) return "";
  const told = inParts.find((c) => c.clip.name !== undefined || c.clip.poster !== undefined);
  if (told) return "card " + told.id + ": its video is played in parts, so it has no clipName and no clipPosterAt";
  // The answers in a row, and not the one there is to watch: that is the wrong way round.
  const out = inParts.find((c) => c.clip.viewer);
  const kept = out && cards.find((c) => c.clip && !inParts.includes(c) && !c.clip.viewer);
  return kept ? "card " + out.id + ": look-only links would get its video, which is played in parts, and not the video of " + kept.id + " (clipViewer in pack.json)" : "";
}

// Whether a pack has anything that a backend and an app from before it would refuse: something to do on a card, or the
// extra video.
export const needsNew = (pack, trees) => {
  const uses = (o) => typeof o === "object" && (Object.keys(o.a || {}).some((k) => k in P.WRAPPED_DATA_FORM_) || (o.k || []).some(uses));
  return !!pack.extra || trees.some(uses);
};

// The pack of a page: { pack, assets: Map(id -> Buffer), notes }.
//   cards: each section.card as walkCards (wrapped.mjs) hands it over:
//     { t, a: { every attribute }, k: [text or element] }
//   css: the page's style text; sidecar: pack.json (see README)
//   readPicture(name), readFont(src) -> Buffer; video { bytes, secs, w, h }; poster { w, h, bytes }
//   clips: { c02: { bytes, secs, w, h, poster } }, the video of each card pack.json names one for, and its
//     still { w, h, bytes } when clipPosterAt asks for one
//   videoStill: { w, h, bytes }, when pack.json's videoStill asks for one
//   extra: { bytes, secs, w, h, still }, the video pack.json's extra names, its still as the others
export function packPage({ cards, css, sidecar, readPicture, readFont, video, poster, videoStill = null, clips = {}, extra: more = null, piece = L.pieceChars }) {
  if (!cards.length || cards.length > L.cards) stop("the page has " + cards.length + " cards (1 to " + L.cards + ")");
  const wrong = sidecarFault(sidecar, cards.length);
  if (wrong) stop("pack.json: " + wrong);
  const assets = new Map();
  const keep = (buf) => {
    const id = assetId(buf);
    assets.set(id, buf);
    return { id, bytes: buf.length };
  };
  const still = pictureFault(poster.bytes);
  if (still) stop("the still: " + still);
  const styles = rewriteCss(css);
  if (/\.wz\d/.test(styles.css)) stop("the styles: they use a class name kept for the tool (wz and a number)");
  const made = [];
  const madeClass = (text) => {
    if (!made.includes(text)) made.push(text);
    return "wz" + (made.indexOf(text) + 1);
  };

  const people = sidecar.people || {};
  const named = Object.values(sidecar.cards || {}).filter((c) => c.clip).length;
  if (named > L.clips) stop("pack.json: " + named + " cards have a video (at most " + L.clips + ")");
  const outCards = cards.map((section, i) => {
    const id = "c" + String(i + 1).padStart(2, "0");
    const no = (why) => stop("card " + id + ": " + why);
    const extra = (sidecar.cards || {})[id] || {};
    const pics = [];
    const picture = (name) => {
      const n = pics.length + 1;
      if (!/^[A-Za-z0-9_-]+$/.test(name)) no("picture " + n + " is not p/<name>.jpg");
      let buf;
      try {
        buf = readPicture(name);
      } catch {
        no("picture " + n + " is not there");
      }
      const fault = pictureFault(buf);
      if (fault) no("picture " + n + ": " + fault);
      const a = keep(buf);
      if (!pics.some((p) => p.id === a.id)) pics.push(a);
      return a.id;
    };
    let who = "";
    const node = (o, root) => {
      if (typeof o === "string") return o.length > L.text ? no("a text is too long (at most " + L.text + ")") : o;
      if (root ? o.t !== "section" : !P.WRAPPED_TAGS_.includes(o.t)) no("a tag the cards may not have");
      const out = root ? {} : { t: o.t };
      const data = {};
      const s = {};
      let cls = "";
      let styled = "";
      for (const [name, value] of Object.entries(o.a)) {
        const key = name.startsWith("data-") ? name.slice(5) : "";
        if (name === "class") cls = value.trim().replace(/\s+/g, " ");
        else if (name === "style") {
          const rest = [];
          for (const [k, v] of parseStyle(value)) {
            if (P.WRAPPED_STYLE_KEY_RE_.test(k) && P.WRAPPED_STYLE_VALUE_RE_.test(v)) s[k] = v;
            else rest.push(k + ":" + v);
          }
          if (rest.length) styled = madeClass(rest.join(";"));
        } else if (o.t === "img" && name === "src") {
          const m = /^p\/([^/]+)\.jpg$/.exec(value);
          if (!m) no("picture " + (pics.length + 1) + " is not p/<name>.jpg");
          out.pic = picture(m[1]);
        } else if (o.t === "img" && name === "alt") out.alt = value;
        else if (o.t === "button" && name === "type") continue;
        else if (o.t === "button" && name === "id" && value === "again") data.act = "again";
        else if (root && key === "who") {
          if (!Object.prototype.hasOwnProperty.call(people, value)) no("its data-who has no entry in pack.json's people");
          who = people[value];
        } else if (key === "burst") {
          const names = value.split(",").map((x) => x.trim()).filter(Boolean);
          if (names.length * 33 - 1 > P.WRAPPED_DATA_MAX_) no("a burst of " + names.length + " pictures (at most " + Math.floor((P.WRAPPED_DATA_MAX_ + 1) / 33) + ")");
          data.burst = names.map(picture).join(",");
        } else if (root && key === "clipfile") {
          // The page's own word for its video, for when it is opened by itself.
          if (!extra.clip) no("its data-clipfile names a video and pack.json names none");
        } else if (key && P.WRAPPED_DATA_.includes(key)) {
          const form = Object.prototype.hasOwnProperty.call(P.WRAPPED_DATA_FORM_, key) && P.WRAPPED_DATA_FORM_[key];
          if (form && !form.test(value)) no("a data-" + key + " that says what it may not");
          data[key] = value;
        } else if (spoken(o.a, name, value)) {
          const { label } = spoken(o.a, name, value);
          if (label !== undefined && !P.WRAPPED_DATA_FORM_.label.test(label)) no("an aria-label is one line of 1 to 120 characters");
          if (label !== undefined) data.label = label;
        }
        else no("an attribute the cards may not have");
      }
      if (o.t === "img" && !out.pic) no("a picture with no file");
      cls = (cls + " " + styled).trim();
      if (root && extra.flash !== undefined) data.flash = String(extra.flash);
      if (cls) {
        if (!P.WRAPPED_CLASS_RE_.test(cls)) no("a class name the cards may not have");
        out.c = cls;
      }
      if (Object.keys(data).length) out.a = data;
      if (Object.keys(s).length) out.s = s;
      // The link to every day is not in this version.
      const kids = o.k.filter((k) => !(typeof k === "object" && k.a.id === "every")).map((k) => node(k, false));
      if (kids.length) out.k = kids;
      return out;
    };
    const tree = node(section, true);
    const fault = P.wrappedTreeFault(tree, pics.map((p) => p.id));
    if (fault) no("it can't be drawn: " + fault);
    const whole = (v) => (/^\d{1,2}$/.test(v || "0") ? Number(v || 0) : no("its steps or flash is not a whole number"));
    const places = placesFault(tree, !!extra.clip);
    if (places) no(places);
    const undone = playFault(tree, extra.clip && clips[id] ? clips[id].secs : 0);
    if (undone && !(extra.clip && !clips[id])) no(undone);
    const out = { id, steps: whole(tree.a && tree.a.steps), flash: whole(tree.a && tree.a.flash), tree: keep(Buffer.from(JSON.stringify(tree))), pics, viewer: extra.viewer !== false, who };
    if (extra.clip) {
      const film = clips[id];
      if (!film) no("its video is not there");
      if (assets.has(assetId(film.bytes)) || film.bytes.equals(video.bytes)) no("its video is in the pack already");
      out.clip = { ...keep(film.bytes), secs: film.secs, w: film.w, h: film.h, viewer: extra.clipViewer === true };
      if (extra.clipName !== undefined) out.clip.name = extra.clipName;
      if (extra.clipPosterAt !== undefined) {
        if (!film.poster) no("the still of its video is not there");
        const bad = pictureFault(film.poster.bytes);
        if (bad) no("the still of its video: " + bad);
        out.clip.poster = { w: film.poster.w, h: film.poster.h, data: film.poster.bytes.toString("base64") };
      }
    }
    return out;
  });

  const apart = packFault(outCards, outCards.map((c) => JSON.parse(assets.get(c.tree.id).toString())));
  if (apart) stop(apart);

  // An inline style beats every class rule; four times its class does as well here.
  const sheet = styles.css + (made.length ? "\n" + made.map((text, i) => (".wz" + (i + 1)).repeat(4) + "{" + text + "}\n").join("") : "");
  const cssFault = P.wrappedCssFault(sheet);
  if (cssFault) stop("the styles: " + cssFault);

  const pack = {
    v: "", label: sidecar.label, piece,
    title: sidecar.title && { word: sidecar.title.word, side: sidecar.title.side, name: sidecar.title.name, dates: sidecar.title.dates },
    poster: { w: poster.w, h: poster.h, data: poster.bytes.toString("base64") },
    video: { ...keep(video.bytes), secs: video.secs, w: video.w, h: video.h },
    css: keep(Buffer.from(sheet)),
    fonts: packFonts(styles.fonts, readFont, keep),
    cards: outCards,
  };
  if (sidecar.videoName !== undefined) pack.videoName = sidecar.videoName;
  if (sidecar.videoStill) {
    if (!videoStill) stop("pack.json: videoStill: the still is not there");
    const bad = pictureFault(videoStill.bytes);
    if (bad) stop("pack.json: videoStill: " + bad);
    pack.videoStill = { w: videoStill.w, h: videoStill.h, data: videoStill.bytes.toString("base64"), focus: sidecar.videoStill.focus || "50% 50%" };
  }
  if (sidecar.cover) {
    let id = "";
    try {
      id = assetId(readPicture(sidecar.cover.pic));
    } catch {
      // not there: said below
    }
    const own = outCards.flatMap((c) => c.pics).find((p) => p.id === id);
    if (!own) stop("pack.json: cover: that picture is on no card");
    pack.cover = { ...own, focus: sidecar.cover.focus || "50% 50%" };
  }
  if (sidecar.extra) {
    const { name, viewer = false, still: cut } = sidecar.extra;
    if (!more) stop("pack.json: extra: its video is not there");
    const own = assetId(more.bytes);
    if (assets.has(own)) stop("pack.json: extra: its video is in the pack already");
    pack.extra = { ...keep(more.bytes), secs: more.secs, w: more.w, h: more.h, viewer, name };
    if (cut) {
      if (!more.still) stop("pack.json: extra: its still is not there");
      const bad = pictureFault(more.still.bytes);
      if (bad) stop("pack.json: extra: its still: " + bad);
      pack.extra.still = { w: more.still.w, h: more.still.h, data: more.still.bytes.toString("base64"), focus: cut.focus || "50% 50%" };
    }
  }
  pack.v = packVersion(pack);
  const said = P.validateWrappedPack(pack);
  if (!said.ok) stop("the pack is not right: " + said.message);
  const long = rowFault(pack);
  if (long) stop(long);
  return { pack, assets };
}

// Why the backend would refuse at publish, after the whole upload, a pack that is right in itself, or "": with where
// its pieces are (here the last book and row there can be) it has to fit one row.
export function rowFault(pack) {
  const at = Object.fromEntries(P.wrappedAssets(pack).map((a) => [a.id, P.wrappedPartChars(a.bytes, pack.piece).map((chars) => [L.books, L.bookRows + 1, chars])]));
  return P.wrappedPackRow(pack, at, "") ? "" : "the stills (videoStill, each clipPosterAt, and the extra video's) are together too big for the pack's row: leave one of them out, or cut it at a plainer moment";
}

// v: the first 12 hex characters of the SHA-256 of the pack's JSON without v.
export function packVersion(pack) {
  const { v, ...rest } = pack;
  return createHash("sha256").update(JSON.stringify(rest)).digest("hex").slice(0, 12);
}

export function treesOf(pack, assets) {
  return pack.cards.map((c) => JSON.parse(assets.get(c.tree.id).toString()));
}

// Why a packed folder's assets are not what its pack says, or "".
export function assetsFault(pack, read) {
  for (const { id, bytes } of P.wrappedAssets(pack)) {
    let buf;
    try {
      buf = read(id);
    } catch {
      return "asset " + id + " is not there";
    }
    if (buf.length !== bytes || assetId(buf) !== id) return "asset " + id + " is not the one the pack names";
  }
  return "";
}

// ---- pieces and requests ----

// An asset as wrappedPut takes it: [{ id, n, of, data }].
export function piecesOf(id, buf, piece = L.pieceChars) {
  const text = buf.toString("base64");
  const chars = P.wrappedPartChars(buf.length, piece);
  return chars.map((len, n) => ({ id, n, of: chars.length, data: text.substr(n * piece, len) }));
}

// The requests for these assets, in order: lists of [id, n], each at most one
// piece's characters and wantMax pairs, as the phone asks for them.
export function requestsFor(list, piece = L.pieceChars) {
  const out = [];
  let chars = 0;
  for (const { id, bytes } of list) {
    P.wrappedPartChars(bytes, piece).forEach((len, n) => {
      const last = out[out.length - 1];
      if (last && chars + len <= piece && last.length < L.wantMax) {
        last.push([id, n]);
        chars += len;
      } else {
        out.push([[id, n]]);
        chars = len;
      }
    });
  }
  return out;
}

// Whether these assets' pieces all find a book, put in one after the other as
// the backend does it; `use` is carried on.
function placeAll(list, use, piece) {
  return list.flatMap((a) => P.wrappedPartChars(a.bytes, piece)).every((len) => {
    const book = P.wrappedBookFor(use, len);
    if (!book) return false;
    use[book - 1].rows++;
    use[book - 1].chars += len;
    return true;
  });
}

// Every rule's selector and what is in it, those inside @media and the like too.
function rulesOf(text) {
  const out = [];
  for (let i = 0; i < text.length;) {
    const e = until(text, i, "{;");
    if (e === -1) break;
    if (text[e] === ";") {
      i = e + 1;
      continue;
    }
    const end = blockEnd(text, e);
    if (end === -1) break;
    const sel = bare(text.slice(i, e));
    const inside = text.slice(e + 1, end);
    if (sel.startsWith("@")) out.push(...rulesOf(inside));
    else out.push([sel, inside]);
    i = end + 1;
  }
  return out;
}

// The hidden cards whose own classes (on no card a look-only link gets) bring
// words of their own into the styles, which that link does get: their ids.
export function stylesTell(pack, assets) {
  const names = treesOf(pack, assets).map((tree) => {
    const out = new Set();
    const walk = (o) => {
      if (typeof o === "string") return;
      (o.c || "").split(" ").filter(Boolean).forEach((c) => out.add(c));
      (o.k || []).forEach(walk);
    };
    walk(tree);
    return out;
  });
  const shown = new Set(pack.cards.flatMap((c, i) => (c.viewer ? [...names[i]] : [])));
  const speaking = rulesOf(assets.get(pack.css.id).toString())
    .filter(([, inside]) => parseStyle(inside).some(([k, v]) => k === "content" && /"[^"]*[^"\s][^"]*"|'[^']*[^'\s][^']*'/.test(v)))
    .flatMap(([sel]) => [...sel.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]));
  return pack.cards.filter((c, i) => !c.viewer && speaking.some((n) => names[i].has(n) && !shown.has(n))).map((c) => c.id);
}

// What `check` prints: numbers and card ids only.
export function packSummary(pack) {
  const all = P.wrappedAssets(pack);
  const trees = pack.cards.map((c) => c.tree.id);
  const small = all.filter((a) => a.id === pack.css.id || trees.includes(a.id) || pack.fonts.some((f) => f.id === a.id));
  const film = all.filter((a) => a.id === pack.video.id);
  const more = all.filter((a) => pack.extra && a.id === pack.extra.id);
  const clips = pack.cards.filter((c) => c.clip).map((c) => ({ id: c.id, bytes: c.clip.bytes, pieces: P.wrappedPartChars(c.clip.bytes, pack.piece).length, viewer: c.clip.viewer, shown: c.viewer }));
  const theirs = all.filter((a) => pack.cards.some((c) => c.clip && c.clip.id === a.id));
  const pics = all.filter((a) => !small.includes(a) && !film.includes(a) && !theirs.includes(a) && !more.includes(a));
  const shown = new Set(pack.cards.filter((c) => c.viewer).flatMap((c) => c.pics.map((p) => p.id)));
  const hidden = new Set(pack.cards.filter((c) => !c.viewer).flatMap((c) => c.pics.map((p) => p.id)));
  // In empty books; then a second pack that differs in its video alone, one as long.
  const use = P.wrappedUse([]);
  const fits = placeAll(all, use, pack.piece);
  const [chars, full] = [use.reduce((n, x) => n + x.chars, 0), P.wrappedFullness(use)];
  return {
    v: pack.v, cards: pack.cards.length,
    viewerCards: pack.cards.filter((c) => c.viewer).map((c) => c.id), hiddenCards: pack.cards.filter((c) => !c.viewer).map((c) => c.id),
    sharedPictures: [...hidden].filter((id) => shown.has(id)).length,
    clips, pictures: pics.length, fonts: pack.fonts.length, bytes: all.reduce((n, a) => n + a.bytes, 0),
    pieces: all.reduce((n, a) => n + P.wrappedPartChars(a.bytes, pack.piece).length, 0),
    chars, full, room: L.books * L.bookChars, fits, second: fits && placeAll(film, use, pack.piece),
    // Fetched only by who taps it, so it is no part of a phone's requests.
    extra: pack.extra ? { bytes: pack.extra.bytes, secs: pack.extra.secs, pieces: requestsFor(more, pack.piece).length, viewer: pack.extra.viewer } : null,
    requests: 1 + [small, film, pics, theirs].reduce((n, list) => n + requestsFor(list, pack.piece).length, 0),
  };
}

// ---- the words the scan must know ----

// { list, left }: every card text of three words or more, every one with a
// digit and five characters or more, a sentence broken by tags as one, the
// pictures' words, the title strings, the label, the videos' names and the people's names. The
// scan looks for each anywhere in the public files, in any case, so one that
// is in the published code already (isPublic) would only stop every release:
// it is left out, and counted.
export function privateWordsOf({ pack, assets, people = {} }, isPublic = () => false) {
  const out = new Set();
  const tidy = (s) => String(s).replace(/\s+/g, " ").trim();
  const add = (s) => {
    const t = tidy(s);
    if (t.split(" ").length >= 3 || (/\d/.test(t) && t.length >= 5)) out.add(t);
  };
  const text = (o) => (typeof o === "string" ? o : o.t === "br" ? " " : (o.k || []).map(text).join(""));
  const walk = (o) => {
    if (typeof o === "string") return add(o);
    if (o.alt) add(o.alt);
    if (o.a && o.a.label) add(o.a.label);
    if ((o.k || []).some((k) => typeof k === "string" && k.trim())) add(text(o));
    (o.k || []).forEach(walk);
  };
  treesOf(pack, assets).forEach(walk);
  for (const s of [pack.label, ...Object.values(pack.title), pack.videoName, ...pack.cards.map((c) => c.clip && c.clip.name), pack.extra && pack.extra.name, ...Object.values(people)].filter(Boolean)) if (tidy(s)) out.add(tidy(s));
  const list = [...out].filter((w) => !isPublic(w));
  return { list, left: out.size - list.length };
}
