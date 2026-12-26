/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The optional section: whether there is one, when it opens by itself, and
// fetching what it shows. No page here (js/views/wrapped.js draws it).
//
// Its content is private and never in this repository. The backend gives a
// phone that may see it a word with each load (trip.wrapped: { on, v, label,
// title }), then a list of what there is (the action "wrapped") and the bytes
// in pieces ("wrappedPieces"). Everything is named by the hash of its bytes,
// so a new version fetches only what changed.
//
// Nothing of it is kept on the phone: it is in memory for this visit only, so
// opening it again in the visit fetches nothing and a reload fetches it all.
// That is a courtesy, not a lock: a web page cannot stop a screen recording.
// (Beside it, one flag says that there is a section; see tabKept below.)
//
// createWrapped({ api, storage, online, now, later, digest, who, shown, busy, indexedDB }) ->
//   loaded(word)   a load answered, or null: there is none (any more). Null
//                  drops what is in memory; one that is open keeps what it has
//                  in hand until stop(). Not open, and the word is of another
//                  version or for another person, or an answer had said it was
//                  switched off: it is fetched for that.
//   word()         the word of the last load, or null.
//   seen(), markSeen()  once per phone (mat.wrappedSeen).
//   start(what, { alone })  begin fetching: "whole" (the default), or one of
//                  its videos by itself: "video", the first one, a card's id,
//                  that card's own, or "extra", the whole one more a pack may
//                  have, which is no part of the whole and is fetched for nothing
//                  else; or "list": only what there is, with the
//                  stills. Under way already: what is not wanted yet
//                  comes after the rest. alone: nothing else is asked for any
//                  more. With no what, one under way carries on as it was, its
//                  speed measured anew. Safe to call again.
//   first(what)    the order of the whole: "video" (the default) first, "cards"
//                  first, or "ready": what lets it open with nothing to wait
//                  for (the look, the pictures, the video, the cards' videos), or
//                  "page": for the page with its three buttons (the cover, as
//                  much of the video as lets it begin, the look, the pictures,
//                  the rest of the video, the cards' videos); or a card's id:
//                  that card's own video first, then as for the page; "extra" the same.
//   standing(what) { ready, got, total, why: ""|"offline"|"failed", none } of the
//                  whole or one of its videos. ready: it may open now and nothing in it has to
//                  wait. got, of total: bytes. none: there is no such thing, or
//                  no more of it will come. Fetches nothing; true of what is
//                  still in memory from the last opening too.
//   complete()     whether all of it is here, the last piece of every video too: "yes", "no" (it is on its way), or
//                  "lost": a card's own video would not come (retry() asks for it once more). One that came and is not
//                  what its name says will never be right, and one that would not come twice is done without: neither holds
//                  anything up. Then nothing of it can have to wait.
//   file(what)     the Blob of "video" (after whole()), of a card's own or of "extra", or null.
//   holds(blob)    whether that Blob is still in hand: in use, or kept for later in the visit.
//   streams()      the video is played while it arrives: piece(n) gives each
//                  piece's bytes (null: not here), and only their lengths are
//                  checked. After whole() (this browser can't) it is handed out
//                  in one, checked, by video(); so it stays for the visit.
//   retry()        after a stop: start, with whatever came wrong fetched again;
//                  else a card's own video that would not come, once more.
//                  { wrong: false }: not what came and was not what its
//                  name says.
//   state()        { v: the version of the list in hand, or "", phase: "idle"|"loading"|"stalled", why: ""|"offline"|"failed",
//                  over, video: { id, got, total, ready, have, pieces }, cards: { got, total, ready },
//                  clips: { [id]: { got, total, state: "wait"|"here"|"broken" } } }.
//                  video counts the bytes in a row from its start, towards
//                  what has to be here before it may begin (ready); have, of
//                  pieces: how many are here in a row. In one: all its bytes.
//                  cards count pictures. clips: the cards' own videos, in
//                  bytes; nothing else waits for them or fails with them.
//                  over: nothing more will come (switched off, or taken off
//                  this phone).
//   about(what)    { title, poster, video: { secs, w, h } } once known, or null.
//                  For a card's id or "extra": that video's; poster null where it has none.
//   parts()        for a way in: { v, title, poster, cards: how many, cover: { id,
//                  focus, pic: its Blob once here } or null (a picture for the
//                  whole), videos: [{ what, name, secs, poster, focus }] }: the
//                  first video, every card's own and the extra one, what as in start(), name "" and poster null where the pack has none.
//                  One that its card plays in parts (data-part: the answers to its questions) is never among them. Its
//                  card says so; from the list alone, one with a name or on a card with no steps is not, and for any
//                  other "list" fetches the card too, and it is left out until that is here.
//                  Null until the list is known; true of what is in memory too.
//   video()        its Blob (after whole()), or null. cards(): { css, fonts, cards }, or null.
//   clip(id)       the Blob of a card's own video (a card's clip.id), or null.
//   subscribe(fn), stop() (it was closed), wipe() (the app forgets everything).
// who(): whose link this phone is on. The list was made for that person
// (their own card first), so for another it is all asked for again.
// shown(): it is on the screen. busy(): the app has requests of its own on
// their way. While it is not shown those go first: no further piece is asked
// for until they are done (the two at most that are on their way come in).
//
// tabKept(storage), keepTab(storage, on), tabToKeep(...), tabDue(...): the one thing of the
// section that stays on the phone, a flag that the last load gave this phone
// the section (mat.wrappedTab, "1"), so its tab is in the bar from the start.
//
// createTakeover (below): it opens by itself, once all is ready and the
// moment is calm. stillness: whether the phone is being touched.
//
// api is the app's plain api: js/store.js never sees these requests. A refused
// key here changes nothing; the store's own next load deals with it. Nothing
// here throws, and nothing is logged.

export const SEEN_KEY = "mat.wrappedSeen";
export const TAB_KEY = "mat.wrappedTab";
export const PIECE_TIMEOUT_MS = 60000;
export const RETRIES = [2000, 5000, 10000];
export const BUSY_WAIT_MS = 5000;
export const BUSY_MAX_MS = 180000;
export const AT_ONCE = 2;
export const STEADY = 1.25; // the rest of the video has to come this much faster than it plays
const LEAST = 2; // pieces, whatever the speed
export const A_MINUTE = 18; // requests a phone counts on in a minute of the clock: on the careful side (backend/Pure.js SHEETS_MINUTE gives this section 15 to 30, and a kept piece costs none)
export const YIELD_MS = 250; // the app's own requests are on their way: how often it looks whether they are done
export const AGAIN_MS = 60000; // on its way to opening by itself, and it has stopped: how long until it tries again
export const LOOK_MS = 500; // on its way to opening by itself: how often it looks whether it may
export const STILL_MS = 1500; // nothing touched for so long: longer than between two taps of one task, or than a scroll glides on between its events
const WANT_MAX = 24; // pieces asked for in one request (backend/Pure.js WRAPPED_LIMITS.wantMax)
const OFFLINE_LOOK_MS = 3000; // with no signal: how often it looks, beside the online event
const STALE_MAX = 5; // a new pack found this often in one go: something is wrong
const OLD_DB = "mat-wrapped"; // a database an earlier try kept it in: deleted

// Phones and tablets only: whether this device is one. Its main pointer is a
// finger; or it is an iPad, which calls itself a Mac (no Mac has a touch
// screen) and has a fine pointer once a trackpad is on it. A laptop whose
// screen also takes a touch is a computer.
export function handheld({ navigator, matchMedia }) {
  try {
    return matchMedia("(pointer: coarse)").matches || (/^(Mac|iPad)/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  } catch {
    return false;
  }
}

// Never anything of the section itself: no label, title or version.
export function tabKept(storage) {
  try {
    return storage.getItem(TAB_KEY) === "1";
  } catch {
    return false;
  }
}
export function keepTab(storage, on) {
  try {
    if (on) storage.setItem(TAB_KEY, "1");
    else storage.removeItem(TAB_KEY);
  } catch {
    // nowhere to keep it: the bar waits for the load
  }
}

// Whether to keep the flag after a load that answered: only after the trip, so that a phone still on it never shows
// the tab while its saved trip is being read. A look-only link keeps none: it has no tabs.
export const tabToKeep = ({ viewer, over, word }) => !viewer && !!over && !!word;

// Whether the section's tab has its place in the bar. Once a load has answered since this start (answered), only
// its word counts; until then, what was kept of the last one, on a phone or a tablet. Never on a look-only link,
// which has no tabs, or before the trip is over. unread: the saved trip is not read yet, so whether it is over can't
// be told; the flag, kept only after a trip, stands for it.
export function tabDue({ viewer, unread = false, over, answered, word, kept, handheld }) {
  if (viewer || !(unread || over)) return false;
  return answered ? !!word : !!(kept && handheld);
}

// Whether it opens by itself now. word: from a load answered in this visit.
export function takeoverDue({ word, seen, status, busy, demo }) {
  return !!word && !seen && status === "ready" && !busy && !demo;
}

// The cards in the order they are shown. The list has a person's own card first of the people's, which moves the ones
// between; a card marked to stay (its tree's "stay") is put back at the place it has in the pack, by its number.
// cards: [{ id, tree } or null, for one whose tree did not come], as the list has them.
export function inPlace(cards) {
  const stays = (c) => !!c && isObject(c.tree) && isObject(c.tree.a) && c.tree.a.stay !== undefined && CARD.test(c.id);
  const out = cards.filter((c) => !stays(c));
  const place = (c) => Number(c.id.slice(1)) - 1;
  for (const c of cards.filter(stays).sort((a, b) => place(a) - place(b))) out.splice(Math.max(0, place(c)), 0, c);
  return out;
}

// Whether a card plays its video in parts, by its tree.
export function inParts(tree) {
  return isObject(tree) && ((isObject(tree.a) && tree.a.part !== undefined) || (Array.isArray(tree.k) && tree.k.some(inParts)));
}

const isObject = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const isText = (x, max) => typeof x === "string" && x.length <= max;
const isCount = (x, max) => Number.isInteger(x) && x >= 0 && x <= max;
const V = /^[0-9a-f]{12}$/;
const ID = /^[0-9a-f]{32}$/;
const CARD = /^c\d{2}$/;

const titleFrom = (t) =>
  isObject(t) && /^[A-Z]{1,8}$/.test(t.word) && [t.side, t.name, t.dates].every((x) => isText(x, 40)) ? { word: t.word, side: t.side, name: t.name, dates: t.dates } : null;

// trip.wrapped as load gave it, or null when it is not one.
export function wordFrom(raw) {
  if (!isObject(raw) || raw.on !== true || !V.test(raw.v) || !isText(raw.label, 40) || !raw.label) return null;
  const title = titleFrom(raw.title);
  return title ? { on: true, v: raw.v, label: raw.label, title } : null;
}

const stillOf = (p) => (isObject(p) && typeof p.data === "string" && /^[A-Za-z0-9+/]+={0,2}$/.test(p.data) ? { w: p.w, h: p.h, data: p.data } : null);
const nameOf = (x) => (isText(x, 40) ? x : ""); // "": the pack has none, or is from before there were any
const MIDDLE = "50% 50%"; // where a picture is held when its box cuts it: across, down
const focusOf = (o) => (/^\d{1,3}% \d{1,3}%$/.test(o.focus) ? o.focus : MIDDLE);
// The answer to "wrapped", checked; null when it cannot be used.
function listFrom(raw) {
  const asset = (a) => (isObject(a) && ID.test(a.id) && isCount(a.bytes, 40e6) && a.bytes > 0 ? { id: a.id, bytes: a.bytes } : null);
  if (!isObject(raw) || !V.test(raw.v) || !isCount(raw.piece, 4e6) || raw.piece < 4 || raw.piece % 4) return null;
  const title = titleFrom(raw.title);
  const video = asset(raw.video);
  const css = asset(raw.css);
  if (!title || !video || !css || !Array.isArray(raw.fonts) || !Array.isArray(raw.cards) || !raw.cards.length) return null;
  const { secs, w, h } = raw.video;
  if (![secs, w, h].every((x) => Number.isFinite(x) && x > 0)) return null;
  const fonts = raw.fonts.map((f) => asset(f) && { ...asset(f), family: String(f.family), weight: String(f.weight), stretch: String(f.stretch), style: String(f.style) });
  const cards = raw.cards.map((c) => {
    if (!isObject(c) || !asset(c.tree) || !Array.isArray(c.pics) || !c.pics.every(asset)) return null;
    return { id: String(c.id), steps: isCount(c.steps, 40) ? c.steps : 0, flash: isCount(c.flash, 40) ? c.flash : 0, tree: asset(c.tree), pics: c.pics.map(asset), clip: null };
  });
  if (fonts.includes(null) || cards.includes(null)) return null;
  // A card's own video: one that can't be used is as none, and it is nothing else in the list.
  const taken = new Set([video, css, ...fonts, ...cards.flatMap((c) => [c.tree, ...c.pics])].map((a) => a.id));
  raw.cards.forEach(({ clip }, i) => {
    const own = asset(clip);
    if (!own || taken.has(own.id) || ![clip.secs, clip.w, clip.h].every((x) => Number.isFinite(x) && x > 0)) return;
    taken.add(own.id);
    cards[i].clip = { ...own, secs: clip.secs, w: clip.w, h: clip.h, name: nameOf(clip.name), poster: stillOf(clip.poster) };
  });
  const { extra: more } = raw;
  const film = asset(more);
  const extra = film && !taken.has(film.id) && [more.secs, more.w, more.h].every((x) => Number.isFinite(x) && x > 0)
    ? { ...film, secs: more.secs, w: more.w, h: more.h, name: nameOf(more.name), poster: stillOf(more.still), focus: isObject(more.still) ? focusOf(more.still) : MIDDLE } : null;
  // The cover is a picture of the cards' own; with none named, the first there is.
  const pics = cards.flatMap((c) => c.pics);
  const named = isObject(raw.cover) && pics.find((p) => p.id === raw.cover.id);
  const cover = named ? { id: named.id, focus: focusOf(raw.cover) } : pics.length ? { id: pics[0].id, focus: MIDDLE } : null;
  const own = stillOf(raw.videoStill);
  const videoStill = own ? { poster: own, focus: focusOf(raw.videoStill) } : { poster: stillOf(raw.poster), focus: MIDDLE };
  return { v: raw.v, piece: raw.piece, title, cover, videoStill, poster: stillOf(raw.poster), video: { ...video, secs, w, h, name: nameOf(raw.videoName) }, css, fonts, cards, extra };
}

// How bytes are cut: the base64 characters of each piece.
export function partsOf(bytes, pieceChars) {
  const chars = Math.ceil(bytes / 3) * 4;
  const out = [];
  for (let at = 0; at < chars; at += pieceChars) out.push(Math.min(pieceChars, chars - at));
  return out;
}

// pending: [{ id, n, chars }] in the order wanted -> requests, each a list of
// [id, n] of at most maxChars and maxPairs (one piece at least).
export function planRequests(pending, maxChars, maxPairs) {
  const out = [];
  let chars = 0;
  for (const p of pending) {
    const last = out[out.length - 1];
    if (last && last.length < maxPairs && chars + p.chars <= maxChars) {
      last.push([p.id, p.n]);
      chars += p.chars;
    } else {
      out.push([[p.id, p.n]]);
      chars = p.chars;
    }
  }
  return out;
}

// How many bytes of the video have to be here before it begins, so that it
// plays through at the speed measured so far. sizes: its pieces' bytes; rate:
// bytes a second, null before the first piece.
export function toBegin(sizes, secs, rate) {
  const total = sizes.reduce((sum, n) => sum + n, 0);
  const need = rate === null ? total : total - (rate * secs) / STEADY;
  let sum = 0;
  for (let i = 0; i < sizes.length; i++) {
    sum += sizes[i];
    if (i + 1 >= LEAST && sum >= need) return sum;
  }
  return total;
}

// Whether the video plays on past the end of this minute's requests, should they run out before all of it is
// here: the backend then answers "busy" until the next minute. have, of pieces: here or on their way; secs: how
// long all of it is; used: requests made in this minute, at: how far into it, one: what a piece takes (ms).
export function outlasts({ have, pieces, secs, used, at, one }) {
  const room = Math.max(0, A_MINUTE - used);
  return pieces - have <= room || ((have + room) * secs * 1000) / pieces >= 60000 - at + BUSY_WAIT_MS + one;
}

// The video's type with its codecs, for the browser's question whether it can
// play it: from the "avcC" box, near the start of the first piece. "": not known.
export function videoType(buffer) {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 65536));
  const find = (name) => bytes.findIndex((_, i) => [...name].every((ch, k) => bytes[i + k] === ch.charCodeAt(0)));
  const at = find("avcC");
  if (at < 0 || at + 8 > bytes.length) return "";
  const level = [...bytes.subarray(at + 5, at + 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return 'video/mp4; codecs="avc1.' + level + (find("mp4a") < 0 ? "" : ", mp4a.40.2") + '"';
}

function bytesOf(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

// In memory, not through a Blob: Safari reads one through an address of its own, and logs "Cannot load blob:" when
// the page is left while it reads.
function joined(buffers) {
  const out = new Uint8Array(buffers.reduce((n, b) => n + b.byteLength, 0));
  let at = 0;
  for (const b of buffers) {
    out.set(new Uint8Array(b), at);
    at += b.byteLength;
  }
  return out.buffer;
}

// The SHA-256 of a buffer in hex, or null where the browser has none to give.
async function sha256(buffer) {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) return null;
  return [...new Uint8Array(await subtle.digest("SHA-256", buffer))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function createWrapped({ api, storage, online, now = () => Date.now(), later = (fn, ms) => setTimeout(fn, ms), digest = sha256, who = () => "", shown = () => false, busy = () => false, indexedDB = globalThis.indexedDB }) {
  let known = null;
  let seenHere = false; // seen, on a phone that would not keep it
  let swept = false; // what an earlier try may have left has been cleared
  let order = "video";
  let pace = null; // the speed last measured in this visit, for the next opening's start
  let inOne = false; // this browser can't play the video while it arrives
  let run = null; // the one opening: from start() to stop()
  let held = null; // { who, list, assets } of the last one in this visit, for the next
  let minute = { n: 0, used: 0, full: false }; // the clock's minute, the requests made in it, and whether it said busy
  const subs = new Set();
  const tell = () => {
    for (const fn of [...subs]) {
      try {
        fn(state());
      } catch {
        // the listener's own trouble
      }
    }
  };

  // ---- one opening ----
  // run: { who, wants: what start() was asked for, list, assets, out: Set("id:n") (asked for), running,
  // phase, why, over, dead, yielding (it waits for the app's own requests), speed (being measured), rate,
  // begun (the video that may begin), lasts (and will not run out of requests), shared (the backend has said busy: others
  // use its minute too), ... }. An asset, which may outlive the run: { id, bytes, kind,
  // chars: [per piece], parts: Map(n -> its bytes, until it is whole),
  // state: "part" | "checking" | "ok" | "broken", checking (a promise), wrong, gone (a card's own: how often it would
  // not come), data }.

  const OWN = ["clip", "extra"]; // the kinds fetched by themselves, whole and checked: nothing else fails with them
  const live = (r) => r === run && !r.dead && !r.over;
  const settled = (a) => a.state === "ok" || a.state === "broken";
  const ofKind = (r, ...kinds) => [...r.assets.values()].filter((a) => kinds.includes(a.kind));
  const pieceBytes = (r, a, n) => (n < a.chars.length - 1 ? (r.list.piece / 4) * 3 : a.bytes - ((r.list.piece / 4) * 3) * n);

  function sleep(r, ms) {
    return new Promise((resolve) => {
      r.sleepers.add(resolve);
      later(() => {
        r.sleepers.delete(resolve);
        resolve();
      }, ms);
    });
  }
  function wake(r) {
    for (const resolve of r.sleepers) resolve();
    r.sleepers.clear();
  }
  function stall(r, why) {
    if (!live(r)) return;
    r.phase = "stalled";
    r.why = why;
    tell();
  }
  function end(r) {
    r.over = true;
    r.phase = "idle";
    r.why = "";
    wake(r);
    tell();
  }

  // The speed: bytes that came, in the time (ms) that any piece was on its way. Measured anew after a time with
  // no signal or not in front; a piece asked for before that says nothing of it.
  const measure = () => ({ came: 0, spent: 0, on: 0, since: 0 });
  function count(full = false) {
    const n = Math.floor(now() / 60000);
    if (minute.n !== n) minute = { n, used: 0, full: false };
    if (full) Object.assign(minute, { used: A_MINUTE, full });
    else minute.used++;
  }

  // One question until it is answered; take(data) reads the answer and throws
  // on one it cannot use. Null: given up (giveUp; run says why), or the run is over.
  async function ask(r, action, args, take, giveUp = () => stall(r, "failed")) {
    let tries = 0;
    let busySince = null;
    for (;;) {
      if (!live(r)) return null;
      if (!online()) {
        stall(r, "offline");
        await sleep(r, OFFLINE_LOOK_MS);
        if (live(r) && online() && r.why === "offline") {
          r.phase = "loading";
          r.why = "";
          r.speed = measure();
          tell();
        }
        continue;
      }
      let code;
      count();
      try {
        const { data } = await api(action, args, { timeoutMs: PIECE_TIMEOUT_MS });
        if (!live(r)) return null;
        return take(data);
      } catch (e) {
        code = (e && e.code) || "server";
      }
      if (!live(r)) return null;
      if (code === "bad_input") {
        end(r); // what an unknown action gets: it has been switched off
        return null;
      }
      if (code === "busy") {
        count(true); // whoever used it up
        Object.assign(r, { lasts: "", shared: true }); // what was worked out counted on all of it
        if (busySince === null) busySince = now();
        if (now() - busySince >= BUSY_MAX_MS) {
          giveUp();
          return null;
        }
        await sleep(r, BUSY_WAIT_MS);
        continue;
      }
      if (!online()) continue;
      // The first question answered wrongly is not worth 17 seconds of waiting; no answer is.
      if (tries >= RETRIES.length || (action === "wrapped" && code !== "network")) {
        giveUp();
        return null;
      }
      await sleep(r, RETRIES[tries++]);
    }
  }

  const unusable = () => Object.assign(new Error("unusable"), { code: "server" });

  // The list: the last opening's when it is the word's own, else asked for.
  async function begin(r, was) {
    try {
      if (was && was.list.v === known.v) await use(r, was.list, was);
      else await renew(r, was);
    } catch {
      stall(r, "failed");
    }
  }
  async function renew(r, was) {
    const old = was && was.list.v ? was.list : null;
    const list = await ask(r, "wrapped", old ? { v: old.v } : {}, (data) => {
      if (old && isObject(data) && data.same === true && data.v === old.v) return old;
      const got = listFrom(data);
      if (!got) throw unusable();
      return got;
    });
    if (list && live(r)) await use(r, list, was);
  }

  // The list is known: what is here already, what is still to come.
  async function use(r, list, was) {
    const sameCut = !!was && was.list.piece === list.piece; // pieces cut to another size are no use
    const assets = new Map();
    const add = (kind) => (a) => {
      if (assets.has(a.id)) return;
      const old = was && was.assets.get(a.id);
      assets.set(a.id, old && (old.data || (sameCut && old.bytes === a.bytes)) ? old : { id: a.id, bytes: a.bytes, kind, chars: partsOf(a.bytes, list.piece), parts: new Map(), state: "part", checking: null, wrong: 0, gone: 0, data: null });
    };
    add("css")(list.css);
    list.fonts.forEach(add("font"));
    list.cards.forEach((c) => add("tree")(c.tree));
    add("video")(list.video);
    list.cards.forEach((c) => c.pics.forEach(add("pic")));
    list.cards.forEach((c) => c.clip && add("clip")(c.clip));
    if (list.extra) add("extra")(list.extra);
    r.list = list;
    r.was = null;
    r.assets = assets;
    r.renewing = false;
    tell();
    await Promise.all([...assets.values()].map(check)); // one it has all of since before it was closed
    pump(r);
  }

  // Whole: is it what its name says? Wrong once: fetched again. Wrong twice: broken.
  // A video played while it arrives is not looked at as a whole.
  function check(a) {
    if (a.kind === "video" && !inOne) return null;
    if (a.state !== "part" || a.parts.size < a.chars.length) return a.checking;
    a.state = "checking";
    a.checking = weigh(a).finally(() => (a.checking = null));
    return a.checking;
  }
  async function weigh(a) {
    const whole = joined(a.chars.map((_, n) => a.parts.get(n)));
    let hash = null;
    try {
      hash = await digest(whole);
    } catch {
      hash = null;
    }
    a.parts.clear();
    if (hash === null || String(hash).startsWith(a.id)) {
      a.state = "ok";
      a.data = ["video", ...OWN].includes(a.kind) ? new Blob([whole], { type: "video/mp4" }) : a.kind === "pic" ? new Blob([whole], { type: "image/jpeg" }) : whole;
    } else a.state = ++a.wrong > 1 ? "broken" : "part";
  }
  const again = (assets, wrong = true) => {
    for (const a of assets.values()) {
      if (a.state !== "broken" || (!wrong && a.wrong > 1)) continue;
      a.state = "part";
      a.wrong = 0;
    }
  };

  // Where one of its videos is in the list: "video", a card's id, or "extra".
  function refOf(list, what) {
    const card = list.cards.find((c) => c.id === what);
    return what === "video" || what === "extra" ? list[what] : card ? card.clip : null;
  }
  function videoOf(r, what) {
    const ref = refOf(r.list, what);
    return (ref && r.assets.get(ref.id)) || null;
  }
  // What is wanted, in order. The whole: the video, the look, the pictures, the cards' own videos (first()).
  const LOOK = ["css", "font", "tree"];
  const ORDERS = { video: [["video"], LOOK, ["pic"], ["clip"]], cards: [LOOK, ["pic"], ["clip"], ["video"]], ready: [LOOK, ["pic"], ["video"], ["clip"]], page: [["video"], LOOK, ["pic"], ["clip"]] };
  // For the page the cover is first of all, and what says which videos it may offer. Another video may be first instead:
  // that one, then as for the page. The extra one is in the whole only then: when it was asked for.
  const inOrder = (r) => {
    const own = ORDERS[order] ? null : videoOf(r, order);
    const { cover } = r.list;
    return [own || [], own || order === "page" ? [(cover && r.assets.get(cover.id)) || [], unsure(r)] : [], (ORDERS[order] || ORDERS.page).flatMap((k) => ofKind(r, ...k))].flat(2);
  };
  const wanted = (r) => new Set(r.wants.flatMap((what) => (what === "whole" ? inOrder(r) : what === "list" ? unsure(r) : videoOf(r, what) || [])));

  // Whether a card's video may be offered by itself: true, false (its card plays it in parts), or null: its card is not
  // here to say. One in parts has no name (scripts/wrapped-lib.mjs), and its answers are at steps of its card.
  function byItself(r, c) {
    const a = r.assets.get(c.tree.id);
    if (a && a.data) {
      if (a.inParts === undefined) {
        try {
          a.inParts = inParts(JSON.parse(new TextDecoder().decode(a.data)));
        } catch {
          a.inParts = true; // it can't say, and no card of it is shown
        }
      }
      return !a.inParts;
    }
    return c.clip.name || !c.steps ? true : null;
  }
  const unsure = (r) => r.list.cards.filter((c) => c.clip && byItself(r, c) === null).map((c) => r.assets.get(c.tree.id));
  function want(r, what, alone) {
    const more = (x) => x === "extra"; // no part of the whole
    const has = r.wants.includes(what) || (r.wants.includes("whole") && !more(what));
    const next = alone ? [what] : what === "whole" ? [what, ...r.wants.filter(more)] : has ? r.wants : [...r.wants, what];
    if (next.join() !== r.wants.join()) r.wants = next;
  }

  const paged = (r) => !inOne && r.wants.includes("whole") && !["video", "cards", "ready"].includes(order);

  // The pieces still to ask for.
  function pending(r) {
    const out = [];
    // The page's order: of the video no more than lets it begin, until the rest of what the whole needs is asked for.
    const split = paged(r);
    const rest = [];
    for (const a of wanted(r)) {
      if (a.state !== "part") continue;
      if (OWN.includes(a.kind) && a !== videoOf(r, order)) out.push(...rest.splice(0));
      const begins = split && a.kind === "video" ? toBegin(a.chars.map((_, n) => pieceBytes(r, a, n)), r.list.video.secs, r.rate) : 0;
      let sum = 0;
      a.chars.forEach((chars, n) => {
        const later = begins > 0 && sum >= begins;
        sum += pieceBytes(r, a, n);
        if (!a.parts.has(n) && !r.out.has(a.id + ":" + n)) (later ? rest : out).push({ id: a.id, n, chars, own: OWN.includes(a.kind) ? a.kind : "" });
      });
    }
    out.push(...rest);
    return out.filter((x) => x.own === out[0].own); // a card's own video is asked for by itself, and the extra one
  }

  function pump(r) {
    if (!live(r) || !r.list || r.renewing || r.phase === "stalled") return;
    while (r.running < AT_ONCE) {
      const [want] = planRequests(pending(r), r.list.piece, WANT_MAX);
      if (!want) break;
      if (!shown() && busy()) {
        if (!r.yielding) later(() => {
          r.yielding = false;
          pump(r);
        }, YIELD_MS);
        r.yielding = true;
        return;
      }
      fetchPieces(r, want).catch(() => stall(r, "failed"));
    }
    if (!r.running && ![...r.assets.values()].some((a) => a.state === "checking")) {
      r.phase = "idle";
      if (ofKind(r, "css").some((a) => a.state === "broken")) {
        stall(r, "failed"); // no cards without their styles
        return;
      }
    }
    tell();
  }

  // A card's own video, or the extra one, that will not come is no reason to stop the rest. What is here of it is kept.
  function ownGone(assets, want) {
    for (const [id] of want) {
      const a = assets.get(id);
      if (a.state !== "part") continue;
      a.state = "broken";
      a.gone++;
    }
  }

  async function fetchPieces(r, want) {
    const { list, assets, speed } = r;
    r.running++;
    if (!speed.on++) speed.since = now();
    for (const [id, n] of want) r.out.add(id + ":" + n);
    const got = await ask(r, "wrappedPieces", { v: list.v, want }, (data) => {
      if (!isObject(data)) throw unusable();
      if (data.stale === true || data.v !== list.v) return "stale";
      const parts = [];
      for (const p of Array.isArray(data.parts) ? data.parts : []) {
        const [id, n, b64] = Array.isArray(p) ? p : [];
        const a = want.some(([i, m]) => i === id && m === n) ? assets.get(id) : null;
        if (!a || typeof b64 !== "string" || b64.length !== a.chars[n]) continue;
        try {
          parts.push([a, n, bytesOf(b64)]);
        } catch {
          // not base64: as if it had not come
        }
      }
      if (!parts.length) throw unusable();
      return parts;
    }, OWN.includes(assets.get(want[0][0]).kind) ? () => ownGone(assets, want) : undefined);
    if (Array.isArray(got)) {
      const whole = new Set();
      for (const [a, n, buffer] of got) {
        a.parts.set(n, buffer);
        speed.came += buffer.byteLength;
        whole.add(a);
      }
      if (speed === r.speed) r.rate = pace = (speed.came * 1000) / (speed.spent + now() - speed.since); // no time at all: as fast as can be
      tell();
      for (const a of whole) await check(a);
    }
    r.running--;
    if (!--speed.on) speed.spent += now() - speed.since;
    for (const [id, n] of want) r.out.delete(id + ":" + n);
    if (got === "stale" && live(r) && r.list === list && !r.renewing) {
      if (++r.stales > STALE_MAX) {
        stall(r, "failed");
        return;
      }
      r.renewing = true;
      await renew(r, { list: { piece: list.piece }, assets });
      if (live(r)) r.renewing = false;
      return;
    }
    pump(r);
  }

  // ---- what the page asks ----

  function videoState(r, a) {
    const sizes = a.chars.map((_, n) => pieceBytes(r, a, n));
    const pieces = sizes.length;
    const sum = (some) => some.reduce((n, size) => n + size, 0);
    let have = 0;
    while (have < pieces && (a.data || a.parts.has(have))) have++;
    if (inOne) return { id: a.id, got: settled(a) ? a.bytes : sum(sizes.filter((_, n) => a.parts.has(n))), total: a.bytes, ready: settled(a), have, pieces };
    const got = sum(sizes.slice(0, have));
    const total = toBegin(sizes, r.list.video.secs, r.rate);
    if (got >= total) r.begun = a.id;
    return { id: a.id, got, total, ready: r.begun === a.id, have, pieces };
  }

  // How many bytes of something are here.
  const here = (a) => (a.data ? a.bytes : [...a.parts.values()].reduce((n, buffer) => n + buffer.byteLength, 0));
  const cardsReady = (r) => ofKind(r, ...LOOK, "pic").every(settled) && r.assets.get(r.list.css.id).state === "ok" && r.list.cards.some((c) => r.assets.get(c.tree.id).state === "ok");

  // The video may begin (videoState), and this minute's requests will not leave it standing.
  function plays(r, a, v) {
    // One that has begun, and whose rest does not come, has to wait.
    if (!v.ready || ((r.over || r.phase === "stalled") && v.have < v.pieces)) return false;
    if (r.lasts === a.id) return true;
    const { used, full } = minute.n === Math.floor(now() / 60000) ? minute : { used: 0, full: false };
    // Told busy, those asked for come no sooner than any other; and the last ones asked for may be past what the minute allows.
    const sure = full ? 0 : Math.max(0, A_MINUTE - used + r.running);
    const coming = Math.min(sure, a.chars.filter((_, n) => n >= v.have && !a.parts.has(n) && r.out.has(a.id + ":" + n)).length);
    const one = r.rate ? (pieceBytes(r, a, 0) * AT_ONCE * 1000) / r.rate : 0;
    if (!outlasts({ have: v.have + coming, pieces: v.pieces, secs: r.list.video.secs, used, at: now() % 60000, one })) return false;
    // Not kept while pictures are to come before the rest of it: they use the same minute. Nor once others do.
    if (!r.shared && (!paged(r) || cardsReady(r))) r.lasts = a.id;
    return true;
  }

  // Closed, and its last opening is still in memory and good.
  const kept = () => (!run && known && held && held.list && held.list.v === known.v ? held : null);

  function parts() {
    const r = run || kept();
    if (!r || !r.list || r.who !== String(who() || "")) return null;
    const { v, title, cards, poster, cover, video, videoStill, extra } = r.list;
    const one = (what, { name, secs }, still) => ({ what, name, secs, ...still });
    return {
      v, title, poster, cards: cards.length, cover: cover && { ...cover, pic: r.assets.get(cover.id).data },
      videos: [one("video", video, videoStill), ...cards.filter((c) => c.clip && byItself(r, c)).map((c) => one(c.id, c.clip, { poster: c.clip.poster, focus: MIDDLE })), ...(extra ? [one("extra", extra, { poster: extra.poster, focus: extra.focus })] : [])],
    };
  }

  function standing(what = "whole") {
    const name = String(who() || "");
    // Closed, and still in memory: as if it were just begun.
    const left = kept() && { ...held, wants: [], out: new Set(), running: 0, phase: "idle", why: "", over: false, rate: pace, begun: "", lasts: "" };
    const r = run || left;
    const none = { ready: false, got: 0, total: 0, why: "", none: !!r && r.over };
    if (!r || r.who !== name) return none;
    const why = r.phase === "stalled" ? r.why : "";
    if (!r.list) return { ...none, why };
    if (what === "whole") {
      const v = videoState(r, r.assets.get(r.list.video.id));
      const rest = ofKind(r, ...LOOK, "pic");
      const ready = cardsReady(r) && plays(r, r.assets.get(r.list.video.id), v);
      const sum = (size) => rest.reduce((n, a) => n + size(a), 0);
      return { ready, got: v.got + sum(here), total: v.total + sum((a) => a.bytes), why: ready ? "" : why, none: !ready && r.over };
    }
    const a = videoOf(r, what);
    if (!a) return { ...none, none: true };
    if (a.state === "broken") return { ...none, total: a.bytes, why: "failed" };
    const v = what === "video" ? videoState(r, a) : { got: here(a), total: a.bytes, ready: a.state === "ok", have: 0, pieces: 0 };
    const ready = what === "video" ? plays(r, a, v) : v.ready;
    return { ready, got: v.got, total: v.total, why: ready ? "" : why, none: !ready && r.over };
  }

  function complete() {
    const r = run;
    if (!r || !r.list) return "no";
    const video = r.assets.get(r.list.video.id);
    const clips = ofKind(r, "clip").filter((a) => a.state !== "ok" && a.wrong < 2 && a.gone < 2);
    if (clips.some((a) => a.state === "broken")) return "lost";
    return cardsReady(r) && !clips.length && (settled(video) || video.parts.size === video.chars.length) ? "yes" : "no";
  }

  function state() {
    const r = run;
    const list = r && r.list;
    const pics = list ? ofKind(r, "pic") : [];
    const clips = (list ? ofKind(r, "clip") : []).map((a) => [a.id, { got: here(a), total: a.bytes, state: a.state === "ok" ? "here" : a.state === "broken" ? "broken" : "wait" }]);
    return {
      v: list ? list.v : "",
      phase: r ? r.phase : "idle",
      why: r ? r.why : "",
      over: !!r && r.over,
      video: list ? videoState(r, r.assets.get(list.video.id)) : { id: "", got: 0, total: 0, ready: false, have: 0, pieces: 0 },
      cards: {
        got: pics.filter(settled).length,
        total: pics.length,
        ready: !!list && cardsReady(r),
      },
      clips: Object.fromEntries(clips),
    };
  }

  function start(what, { alone = false } = {}) {
    if (run) {
      const r = run;
      if (r.over) return;
      const before = r.wants;
      if (what) want(r, what, alone);
      else r.speed = measure();
      if (r.phase === "stalled") {
        const waiting = r.why === "offline";
        r.phase = "loading";
        r.why = "";
        tell();
        if (waiting) wake(r);
        else if (r.list) pump(r);
        else begin(r, r.was);
      } else if (r.wants !== before && r.list) {
        r.phase = "loading";
        pump(r);
      }
      return;
    }
    if (!known) return;
    const name = String(who() || "");
    const was = held && held.who === name ? held : null;
    held = null;
    if (was) again(was.assets);
    run = { who: name, wants: [what || "whole"], was, list: null, assets: new Map(), out: new Set(), running: 0, phase: "loading", why: "", over: false, dead: false, renewing: false, yielding: false, stales: 0, speed: measure(), rate: pace, begun: "", lasts: "", shared: false, sleepers: new Set() };
    if (!was || was.list.v !== known.v) tell(); // else begin() has the list in hand at once, and says so
    begin(run, was);
  }

  function stop() {
    const r = run;
    if (!r) return;
    r.dead = true;
    run = null;
    held = !known || r.over ? null : r.list ? { who: r.who, list: r.list, assets: r.assets } : r.was;
    order = "video";
    wake(r);
    tell();
  }

  function sweep() {
    if (swept) return;
    swept = true;
    try {
      indexedDB.deleteDatabase(OLD_DB);
    } catch {
      // no database here to delete
    }
  }

  return {
    loaded(raw) {
      known = wordFrom(raw);
      sweep();
      if (!known) {
        held = null;
        if (run && !run.over) end(run);
        if (!shown()) stop(); // on again, it can be begun again
      } else if (run && !shown() && (run.over || run.who !== String(who() || "") || (run.list && run.list.v !== known.v))) {
        // Fetched for another person, or of another version, or it had been switched off, and nobody is looking at it:
        // for this one.
        const { wants } = run;
        const was = order;
        stop();
        order = was;
        start(wants[0]);
        for (const what of wants.slice(1)) start(what);
      }
      tell();
    },
    word: () => known,
    seen() {
      if (seenHere) return true;
      try {
        return storage.getItem(SEEN_KEY) === "1";
      } catch {
        return false;
      }
    },
    markSeen() {
      try {
        storage.setItem(SEEN_KEY, "1");
      } catch {
        seenHere = true;
      }
    },
    start,
    first(what) {
      order = Object.prototype.hasOwnProperty.call(ORDERS, what) || what === "extra" || CARD.test(what) ? what : "video";
    },
    retry({ wrong = true } = {}) {
      const r = run;
      const stalled = !!r && r.phase === "stalled";
      if (r) again(stalled ? r.assets : new Map(ofKind(r, "video", ...OWN).map((a) => [a.id, a])), wrong);
      start();
      if (!r || stalled || !live(r)) return;
      r.phase = "loading";
      pump(r);
    },
    state,
    standing,
    complete,
    parts,
    about(what = "video") {
      if (!run || !run.list) return null;
      const { title, poster } = run.list;
      const video = refOf(run.list, what);
      return video && { title, poster: what === "video" ? poster : video.poster, video: { secs: video.secs, w: video.w, h: video.h } };
    },
    file(what) {
      const a = run && run.list && videoOf(run, what);
      return (a && a.data) || null;
    },
    holds: (blob) => [run, run && run.was, held].some((r) => r && r.assets && [...r.assets.values()].some((a) => a.data === blob)),
    streams: () => !inOne,
    piece(n) {
      return (run && run.list && run.assets.get(run.list.video.id).parts.get(n)) || null;
    },
    whole() {
      if (inOne) return;
      inOne = true;
      const r = run;
      if (r && r.list) Promise.resolve(check(r.assets.get(r.list.video.id))).then(() => pump(r));
      tell();
    },
    async video() {
      if (!run || !run.list) return null;
      return run.assets.get(run.list.video.id).data;
    },
    async cards() {
      if (!state().cards.ready) return null;
      const { list, assets } = run;
      const read = new TextDecoder();
      const cards = [];
      for (const c of list.cards) {
        const { data } = assets.get(c.tree.id);
        let tree = null;
        try {
          tree = data && JSON.parse(read.decode(data));
        } catch {
          // as one that did not come
        }
        if (!tree) {
          cards.push(null);
          continue;
        }
        const pics = {};
        for (const { id } of c.pics) if (assets.get(id).data) pics[id] = assets.get(id).data;
        cards.push({ id: c.id, steps: c.steps, flash: c.flash, tree, pics, clip: c.clip && { id: c.clip.id, secs: c.clip.secs } });
      }
      const fonts = list.fonts.filter((f) => assets.get(f.id).data).map(({ id, bytes, ...f }) => ({ ...f, buffer: assets.get(id).data }));
      return { css: read.decode(assets.get(list.css.id).data), fonts, cards: inPlace(cards).filter(Boolean) };
    },
    clip(id) {
      const a = run && run.assets.get(id);
      return a && a.kind === "clip" ? a.data : null;
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    stop,
    wipe() {
      known = null;
      stop();
      held = null;
      tell();
    },
  };
}

// Whether nothing on `target` (the window) has been touched, scrolled or typed at for STILL_MS, and no finger is
// on it: stillness(...) -> () => boolean. A finger is counted from the touches the browser names, so one whose end
// was not told (its element had gone) is put right by the next.
export function stillness(target, now = () => performance.now()) {
  let last = -Infinity;
  let fingers = 0;
  let mouse = false;
  const hear = (types, fn = () => {}) => {
    for (const type of types) {
      target.addEventListener(type, (e) => {
        last = now();
        fn(e);
      }, { capture: true, passive: true });
    }
  };
  hear(["touchstart", "touchmove", "touchend", "touchcancel"], (e) => (fingers = e.touches ? e.touches.length : 0));
  hear(["pointerdown"], (e) => (mouse = e.pointerType !== "touch"));
  hear(["pointerup", "pointercancel"], () => (mouse = false));
  hear(["scroll", "wheel", "keydown", "input"]);
  // Gone from the front, or back: whatever was held is let go, and the reader looks first.
  hear(["visibilitychange", "pageshow"], () => {
    fingers = 0;
    mouse = false;
  });
  return () => !fingers && !mouse && now() - last >= STILL_MS;
}

// It opens by itself: fetched with nothing on the screen, made ready out of sight, opened when all of it is here
// and the moment is calm. All: other phones use the backend's minute too, so what is still to come may have to
// wait. Of any trouble on the way nothing is said, and it has not been seen: it carries on at the next load, when
// the signal or the app is back, or a minute after it stopped; else at the next visit. A card's own video that would
// not come twice is done without: its card says so (Try again).
//
// createTakeover({ wrapped, view, due, calm, front, later, cancel }) ->
//   loaded()  a load answered (after wrapped.loaded).
//   again()   the signal or the app is back.
//   byHand()  somebody opens it: it does not open by itself any more in this visit.
//   away()    the app is not in front any more: it does not try again until again().
//   going()   it is on its way.
// view: { prepare(), ready(), open({ auto }), isOpen(), close() } of js/views/wrapped.js. due(): it may open by itself, were
// nothing in the way; calm(): nothing is; front(): the app is in front. Once in a visit at most, a fault included.
export function createTakeover({ wrapped, view, due, calm, front = () => true, later = (fn, ms) => setTimeout(fn, ms), cancel = (timer) => clearTimeout(timer) }) {
  const { prepare, ready: made, open, isOpen, close } = view;
  let took = false;
  let on = false; // it is on its way
  let refused = null; // the word under which it was switched off on the way
  let waiting = false;
  let minute = null; // the timer of its next try, while it has stopped

  function rest() {
    if (minute !== null) cancel(minute);
    minute = null;
  }
  // It has stopped, or a card's own video would not come: once more in a minute, by one timer. With no signal the
  // fetching looks for it itself. What came and was wrong is left as it is until the next load.
  function mind() {
    const { phase, why } = wrapped.state();
    const stopped = (phase === "stalled" && why !== "offline") || wrapped.complete() === "lost";
    if (!on || !stopped || !front()) {
      rest();
      return;
    }
    if (minute !== null) return;
    minute = later(() => {
      minute = null;
      if (on && due()) go({ wrong: false });
      else mind();
    }, AGAIN_MS);
  }
  function drop() {
    on = false;
    rest();
    close();
    wrapped.stop();
  }
  function go({ wrong = true } = {}) {
    if (took || isOpen()) return;
    const word = wrapped.word();
    if (!due() || word === refused) {
      if (on) drop();
      return;
    }
    if (!on) wrapped.first("ready"); // on its way already: the page may have asked for another order since
    on = true;
    if (wrapped.state().phase === "stalled" || wrapped.complete() === "lost") wrapped.retry({ wrong });
    wrapped.start("whole");
    look();
  }
  function look() {
    if (!on || took) return;
    mind();
    const ready = !!wrapped.state().v && wrapped.standing().ready && wrapped.complete() === "yes"; // under way, not only left from before
    if (ready) {
      if (!prepare()) {
        took = true;
        drop();
        return;
      }
      if (made() && due() && calm()) {
        took = true;
        on = false;
        rest();
        open({ auto: true });
        return;
      }
    }
    // Time alone may bring the moment: a sheet closed, a finger lifted.
    if (waiting || (!ready && wrapped.state().phase !== "loading")) return;
    waiting = true;
    later(() => {
      waiting = false;
      look();
    }, LOOK_MS);
  }
  wrapped.subscribe((s) => {
    if (!on) return;
    if (s.over || !wrapped.word()) {
      refused = wrapped.word();
      drop();
    } else look();
  });
  return {
    loaded: () => go(),
    again: () => go(),
    away: rest,
    byHand() {
      took = true;
      on = false;
      rest();
    },
    going: () => on,
  };
}
