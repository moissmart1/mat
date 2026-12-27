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
// Nothing of it that can be read is kept on the phone: it is in memory for
// this visit only, so opening it again in the visit fetches nothing.
// That is a courtesy, not a lock: a web page cannot stop a screen recording.
// (Beside it, one flag says that there is a section; see tabKept below.)
//
// With a lock in the list's answer the bytes come from a host as locked files
// instead (keep: js/wrappedkeep.js, the format: js/wrappedlock.js), and those
// may stay on the phone, locked, and with them the key and the list, in a form that the app can use and not read out
// (vault: js/wrappedvault.js). So at a start all of it is there before the backend has answered (fromVault), until an
// answer says otherwise. Every video is then held in parts, played while it
// arrives, and its opening (OPEN parts) comes before the rest of any. What the host will not give comes as pieces, in the
// old way; after a few such faults all of it. Without a lock nothing is different from before there were any.
//
// Music: a face of the reserved family MUSIC in the list is no font but the piece that plays under the cards. It is
// fetched by itself and only once the cards are here, and nothing waits for it, fails with it or says anything of it:
// refused or wrong it is left alone for this opening. A second such face is not looked at.
//
// createWrapped({ api, storage, online, now, later, digest, chance, who, shown, busy, loading, indexedDB, keep, vault, link }) ->
//   loaded(word)   a load answered, or null: there is none (any more). Null
//                  drops what is in memory; one that is open keeps what it has
//                  in hand until stop(). Not open, and the word is of another
//                  version or for another person, or an answer had said it was
//                  switched off: it is fetched for that.
//   soon(what, heard)  before any load has answered: asks the backend for the list, whose answer then gives the word. what:
//                  "whole", or nothing: the list alone, until something is started. The backend checks as for a
//                  load; the word of a load, whenever it comes, takes this one's place. heard(): there is a word now, or
//                  over is true: this phone may not have it. Of any other trouble nothing is said.
//   unwanted()     under way for soon() alone: nobody has started anything.
//   fromVault(may)  Promise<boolean>, once at a start, before any load has answered: the word and the list as the phone
//                  keeps them. True: they are here, and start() asks nobody. Only with the flag VAULT_KEY, on the link and
//                  for the person they were kept for, and VAULT_MS at most after the last answer that gave the word. The first
//                  load that answers has the last word: with none all of it goes, and beside the same version it asks
//                  once whether the lock is still the same (recheck). Also with may false, which reads nothing, it finishes a wipe that was cut short.
//   keyRefused()   the backend refused the phone's key, believed or not: what is kept to open it with goes at once.
//   word()         the word of the last load, or of soon()'s answer or the vault's before it, or null.
//   seen(), markSeen()  once per phone (mat.wrappedSeen).
//   start(what, { alone, quiet })  begin fetching: "whole" (the default), or one of
//                  its videos by itself: "video", the first one, a card's id,
//                  that card's own, or "extra", the whole one more a pack may
//                  have, which is no part of the whole and is fetched for nothing
//                  else; "ahead": of the first one what it takes to play at once
//                  (aheadPieces), quietly, before anybody asks (createHeadStart):
//                  AHEAD_AT_ONCE requests on their way, until something else is asked for; or "list": only what there is, with the
//                  stills. Under way already: what is not wanted yet
//                  comes after the rest. alone: nothing else is asked for any
//                  more. quiet: nobody waits for it, so less of the line is taken
//                  (QUIET_MS), until somebody starts something. With no what, one under way carries on as it was, its
//                  speed measured anew. Safe to call again.
//   first(what)    the order of the whole: "video" (the default): the video, the
//                  look and the pictures, the music, the cards' videos; "cards": the
//                  video last; "page": the cover before all; or a card's id:
//                  that card's own video first, then as for the page; "extra" the same.
//   standing(what) { ready, got, total, why: ""|"offline"|"failed", none } of the
//                  whole, of "cards" (all but the videos) or of one of its videos. ready: it may open now and its video plays
//                  through; the cards come meanwhile. got, of total: bytes. none: there is no such thing, or
//                  no more of it will come. Fetches nothing; true of what is
//                  still in memory from the last opening too.
//   complete()     whether all of it is here, the last piece of every video too: "yes", "no" (it is on its way), or
//                  "lost": a card's own video would not come (retry() asks for it once more). One that came and is not
//                  what its name says will never be right, and one that would not come twice is done without: neither holds
//                  anything up. Then nothing of it can have to wait.
//   file(what)     the Blob of "video" (after whole()), of a card's own or of "extra", or null.
//   holds(blob)    whether that Blob is still in hand: in use, or kept for later in the visit.
//   streams(what)  that video ("video" when not said) is played while it arrives: piece(n, what) gives each
//                  piece's bytes (null: not here), and only their lengths are
//                  checked. With a lock any of them, a piece is a part, and standing(what) says id, have and pieces too. After whole() (this browser can't) it is handed out
//                  in one, checked, by video(); so it stays for the visit.
//   retry()        after a stop: start, with whatever came wrong fetched again;
//                  else a card's own video that would not come, once more.
//                  { wrong: false }: not what came and was not what its
//                  name says.
//   state()        { v: the version of the list in hand, or "", phase: "idle"|"loading"|"stalled", why: ""|"offline"|"failed",
//                  over, video: { id, got, total, ready, have, pieces }, cards: { got, total, ready },
//                  clips: { [id]: { got, total, state: "wait"|"here"|"broken" } },
//                  music: "none" (the pack has none)|"wait"|"here"|"gone" }.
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
//   music()        the bytes of its music (an ArrayBuffer), or null.
//   locked()       its files come from their host.
//   playing(what, secs)  what plays, and where it is: what it needs next comes first when little is ahead. null: nothing.
//   forgetKept()   another link has the phone: what is kept locked on it goes, and what is under way for the last one ends.
//   subscribe(fn), stop() (it was closed; stop("ahead"): only while no more than that is wanted), wipe() (the app forgets everything; a promise of what it keeps on the phone being gone).
// link(): the key of the link this phone is on. who(): whose it is. The list was made for that person
// (their own card first), so for another it is all asked for again.
// shown(): it is on the screen. busy(): the app has requests of its own on
// their way. While it is not shown those go first: no further piece is asked
// for until they are done (those that are on their way come in). loading(): the start's own load is on its way, which
// busy() leaves out: then two requests at once (one, while quiet), and only what it takes to fill the page and play (pending),
// until it is on the screen.
//
// The first answer is the list with the video's first pieces (lead). After it several requests go side by side
// (AT_ONCE), each with as much as one answer holds, out of one book (planRequests), and never more at once than
// the line so far brings in AHEAD_MS. The backend alone counts what a minute allows, in requests to Sheets: it says
// "busy" when they are used up. Then that one request waits, and the others go on (refused).
//
// createHeadStart (below): once it has been seen, the first video is fetched before it is asked for.
//
// tabKept(storage), keepTab(storage, on), tabToKeep(...), tabDue(...), and for its hint tabUnseen, markTabSeen,
// hintDue, forgetTab: the one thing of the
// section that stays on the phone in the clear, beside such flags for its lock and its vault: a flag that the last load gave this phone
// the section (mat.wrappedTab, "1"), so its tab is in the bar from the start.
//
// createTakeover (below): it opens by itself, once all is ready and the
// moment is calm. stillness: whether the phone is being touched.
//
// api is the app's plain api: js/store.js never sees these requests. A refused
// key here changes nothing; the store's own next load deals with it. Nothing
// here throws, and nothing is logged.

import { lockFrom } from "./wrappedlock.js";

export const MUSIC = "wr-music"; // the family its face has
export const SEEN_KEY = "mat.wrappedSeen";
export const TAB_KEY = "mat.wrappedTab";
export const TAB_SEEN_KEY = "mat.wrappedTabSeen";
export const PIECE_TIMEOUT_MS = 60000;
export const RETRIES = [2000, 5000, 10000];
// Told "busy", one waits this long, and up to as long again by chance, so that phones told so together don't ask
// together. Nothing at all for BUSY_MAX_MS: it is given up.
export const BUSY_WAIT_MS = 5000;
export const BUSY_MAX_MS = 180000;
// Requests on their way at once. Most of what one takes is the script's own start, and side by side they cost no more
// time than one. An account runs 30 scripts at once (Google's quota page, "Simultaneous executions per user"), and all
// of the app's run as its owner: three phones at once take half of them, a fourth's 5 still leave 10 to everything else.
// A sixth saves a second in 26 (tests/wrapped-minutes.mjs).
export const AT_ONCE = 5;
// Of a head start: the app is in use meanwhile.
export const AHEAD_AT_ONCE = 2;
// And of the video's bytes this much, or more where the line asks for it, but never over AHEAD_MOST: it is fetched at
// every app start, on phone data too, and an iPhone does not say that it is to save data.
export const AHEAD_LEAST = 3e6;
export const AHEAD_MOST = 4e6;
// No more is on its way than comes in this time at the speed so far (two pieces at the least): well inside
// PIECE_TIMEOUT_MS, so that a slow line never loses all of it at once.
export const AHEAD_MS = 40000;
// While nobody waits for it (quiet): the app may want the line.
export const QUIET_MS = 12000;
export const STEADY = 1.25; // the rest of the video has to come this much faster than it plays
const SPARE = 1.1; // and what is here has to play this much longer than an answer takes
const LEAST = 2; // pieces, whatever the speed
// With a lock a Sheets piece is held in thirds, its parts: each is one locked file of the host's (js/wrappedkeep.js).
export const PER = 3;
export const OPEN = 4; // parts: a video's opening, about 1 MB
export const HOST_AT_ONCE = 6; // files on their way at once; LEAST until the first has arrived
const HOST_S = 10; // and no more than come in so many seconds at the speed so far: each is given up after 20
// Beside the start's own load, which shares the line, no more than comes in so many seconds. That load still comes later
// on a slow line (tests/wrapped-clock.mjs, a load of 6 s): at 2 Mbit/s by 1 s while a video plays, which needs what it
// asks for, and at 1 Mbit/s by 1.5 s either way, the first two files being asked for before the speed is known.
const HOLD_S = 0.3;
const RUNS_OUT_S = 20; // less than this ahead of a video that plays: its parts go before everything else
export const HOST_KEY = "mat.wrappedHost"; // a flag: the last answer brought a lock ("1"), and nothing more
export const VAULT_KEY = "mat.wrappedVault"; // a flag: what the vault holds may be used ("1"). Set last, taken first
export const VAULT_MS = 7 * 86400000; // and for so long after the last answer that gave the word, by the phone's own clock
const CLOCK_BACK_MS = 86400000; // a clock set back by more than this: it can't say how long ago that was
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

// The tab's hint ("New"), until its page has been the active tab once on this phone. Not SEEN_KEY: the section
// opening by itself sets that one, and nobody has touched the tab. A storage that reads and will not write: no
// hint, rather than one that never goes.
export function tabUnseen(storage) {
  try {
    if (storage.getItem(TAB_SEEN_KEY) === "1") return false;
    const probe = TAB_SEEN_KEY + ".probe";
    storage.setItem(probe, "1");
    storage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}
export function markTabSeen(storage) {
  try {
    storage.setItem(TAB_SEEN_KEY, "1");
  } catch {
    // nowhere to keep it: tabUnseen says no there
  }
}
// The phone is wiped, or another link holds it: both of the tab's flags go, and those of the lock and the vault.
export function forgetTab(storage) {
  keepTab(storage, false);
  for (const key of [TAB_SEEN_KEY, HOST_KEY, VAULT_KEY]) {
    try {
      storage.removeItem(key);
    } catch {
      // nothing more can be done
    }
  }
}
// Whether the key wears its hint. tab: the key is in the bar; active: its page is the tab.
export function hintDue({ tab, active, viewer, handheld, unseen }) {
  return !!(tab && !active && !viewer && handheld && unseen);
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
// The vault keeps what this returns, and a later version of the app reads a list that an older one wrote without checking its
// shape again. So when the shape changes, FORM in js/wrappedvault.js must change too: what was kept before is then of no use.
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
  // How many characters one answer holds, and each piece's book: pieces of one book are asked for together. From a
  // backend that says neither, one piece at a time.
  const most = isCount(raw.most, 40e6) && raw.most > raw.piece ? raw.most : raw.piece;
  const books = isObject(raw.books) ? raw.books : {};
  return { v: raw.v, piece: raw.piece, most, books, title, cover, videoStill, poster: stillOf(raw.poster), video: { ...video, secs, w, h, name: nameOf(raw.videoName) }, css, fonts, cards, extra };
}

// How bytes are cut: the base64 characters of each piece.
export function partsOf(bytes, pieceChars) {
  const chars = Math.ceil(bytes / 3) * 4;
  const out = [];
  for (let at = 0; at < chars; at += pieceChars) out.push(Math.min(pieceChars, chars - at));
  return out;
}

// pending: [{ id, n, chars, group }] in the order wanted -> requests, each a list of
// [id, n] of at most maxChars and maxPairs (one piece at least), and of one group.
export function planRequests(pending, maxChars, maxPairs) {
  const out = [];
  const open = new Map(); // group -> its last request
  for (const p of pending) {
    const last = open.get(p.group);
    if (last && last.want.length < maxPairs && last.chars + p.chars <= maxChars) {
      last.want.push([p.id, p.n]);
      last.chars += p.chars;
    } else {
      const next = { want: [[p.id, p.n]], chars: p.chars };
      open.set(p.group, next);
      out.push(next.want);
    }
  }
  return out;
}

// How many bytes of the video have to be here before it begins, so that it
// plays through at the speed measured so far, and past the time the next
// answer takes (one, ms). sizes: its pieces' bytes; rate: bytes a second, null before the first piece.
export function toBegin(sizes, secs, rate, one = 0) {
  const total = sizes.reduce((sum, n) => sum + n, 0);
  const need = rate === null ? total : total - (rate * secs) / STEADY;
  let sum = 0;
  for (let i = 0; i < sizes.length; i++) {
    sum += sizes[i];
    if (i + 1 >= LEAST && sum >= need && (sum * secs * 1000) / total >= one * SPARE) return sum;
  }
  return total;
}

// How many of the video's pieces a head start fetches: as many as it takes to begin (toBegin's bytes), and to play on
// while the rest is asked for.
export function aheadPieces(sizes, begin) {
  let sum = 0;
  let n = 0;
  while (n < sizes.length && sum < Math.max(AHEAD_LEAST, begin) && sum + sizes[n] <= AHEAD_MOST) sum += sizes[n++];
  return n;
}

// Told "busy": whether the video plays on until the next minute of the clock, when the backend has requests to give
// again. have, of pieces: here; secs: how long all of it is; at: how far into the minute, one: what a request takes (ms).
export function outlasts({ have, pieces, secs, at, one }) {
  return have >= pieces || (have * secs * 1000) / pieces >= 60000 - at + 2 * BUSY_WAIT_MS + one;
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
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64).buffer; // newer browsers: many times as fast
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

export function createWrapped({ api, storage, online, now = () => Date.now(), later = (fn, ms) => setTimeout(fn, ms), digest = sha256, chance = Math.random, who = () => "", shown = () => false, busy = () => false, loading = () => false, indexedDB = globalThis.indexedDB, keep = null, vault = null, link = () => "" }) {
  let known = null;
  let seenHere = false; // seen, on a phone that would not keep it
  let swept = false; // what an earlier try may have left has been cleared
  let order = "video";
  let pace = null; // the speed last measured in this visit, for the next opening's start
  let inOne = false; // this browser can't play the video while it arrives
  let run = null; // the one opening: from start() to stop()
  let held = null; // { who, list, assets, lock } of the last one in this visit, for the next
  let vaulted = null; // { who, list }: from the vault, and no answer of this visit has said yet that its lock still stands
  let vaultV = ""; // the version the vault holds, as far as this visit knows
  let vaultTurn = 0; // goes up with every write and wipe: a read or write begun before counts for nothing
  let answered = false; // a load has, in this visit
  let asking = false; // recheck() is
  let tried = false; // fromVault() was asked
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
  // run: { who, link (the key it was begun under), refused (keyRefused since), stale (its lock is not the backend's any more), quiet, soon (begun by soon(): heard, else null), bare (the list is asked for alone), wants: what start() was asked for, list, assets, out: Set("id:n") (asked for), running,
  // flying (the bytes on their way), phase, why, over, dead, yielding (it waits for the app's own requests), speed (being
  // measured), rate, one (ms the last answer took), begun (the videos that may begin), lasts (and will not run out of
  // requests), shared (the backend has said busy: others use its minute too), busies (how often), tight
  // (not since then has one asked later been answered), busySince (since when nothing came after one, or null), resting
  // (how many wait after one), held (Set("id:n"): what those asked for), wary (the last request got no answer), answers (with pieces, so far), lock (the answer
  // brought one, so all is held in thirds of a piece), taking and near (files of the host's on their way, and of the phone's own), files (Set("id:part"): both), old
  // (Set("id:piece"): what the host would not give, so the Sheets have to), line (a file has come over the line), at ({ what, secs }: what plays, and where), ... }.
  // An asset, which may outlive the run: { id, bytes, kind, secs (a video's),
  // chars: [per piece], per (parts in a piece), sizes: [per part], parts: Map(n -> its bytes, until it is whole; of a card's own or the extra one with a lock, for the visit),
  // state: "part" | "checking" | "ok" | "broken", checking (a promise), wrong, gone (a card's own: how often it would
  // not come), data }.

  const OWN = ["clip", "extra"]; // the kinds fetched by themselves, whole and checked: nothing else fails with them
  const byIt = (a) => a.kind === "music" || OWN.includes(a.kind); // in requests of its own, and given up alone
  const live = (r) => r === run && !r.dead && !r.over;
  const settled = (a) => a.state === "ok" || a.state === "broken";
  const ofKind = (r, ...kinds) => [...r.assets.values()].filter((a) => kinds.includes(a.kind));
  const sum = (some) => some.reduce((n, size) => n + size, 0);
  const pieceBytes = (a, n) => sum(a.sizes.slice(n * a.per, (n + 1) * a.per));
  const pieceOf = (a, part) => a.id + ":" + Math.floor(part / a.per);
  // The host's files are used: there is a lock for what is up, and it has not failed too often.
  const hosted = (r) => locked(r) && !keep.off();
  // The files kept on the phone are used, whether the host is or not.
  const locked = (r) => r.lock && keep.on();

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
    dropKept();
    r.over = true;
    r.phase = "idle";
    r.why = "";
    wake(r);
    tell();
  }

  // The speed: bytes that came, in the time (ms) that any piece was on its way. Measured anew after a time with
  // no signal or not in front; a piece asked for before that says nothing of it.
  const measure = () => ({ came: 0, spent: 0, on: 0, since: 0 });
  const setOff = (speed) => {
    if (!speed.on++) speed.since = now();
  };
  function arrived(r, speed, bytes, since) {
    speed.came += bytes;
    r.one = now() - since;
    if (speed === r.speed) r.rate = pace = speedOf(speed);
  }
  const speedOf = (speed) => (speed.came * 1000) / (speed.spent + (speed.on ? now() - speed.since : 0)); // no time at all: as fast as can be
  const landed = (speed) => {
    if (!--speed.on) speed.spent += now() - speed.since;
  };

  // No signal: it says so, and looks again after a while.
  async function noSignal(r) {
    stall(r, "offline");
    await sleep(r, OFFLINE_LOOK_MS);
    if (live(r) && online() && r.why === "offline") {
      r.phase = "loading";
      r.why = "";
      r.speed = measure();
      tell();
    }
  }

  const busyWait = () => BUSY_WAIT_MS * (1 + chance());

  // One question until it is answered; take(data, since) reads the answer to what was
  // asked at since, and throws on one it cannot use. Null: given up (giveUp; run says why), given back, or the run is over.
  // back(code): of an answer that is none, true: it is not to be asked again from here; "again": at once.
  async function ask(r, action, args, take, giveUp = () => stall(r, "failed"), back = () => false) {
    let tries = 0;
    let busySince = null;
    for (;;) {
      if (!live(r)) return null;
      if (!online()) {
        await noSignal(r);
        continue;
      }
      let code;
      const since = now();
      try {
        const { data } = await api(action, args, { timeoutMs: PIECE_TIMEOUT_MS });
        if (!live(r)) return null;
        return take(data, since);
      } catch (e) {
        code = (e && e.code) || "server";
      }
      if (code === "bad_key" && r.link === ownLink()) keyRefused();
      if (!live(r)) return null;
      if (code === "bad_input") {
        end(r); // what an unknown action gets: it has been switched off
        return null;
      }
      const what = online() && back(code);
      if (what === "again") continue;
      if (what) return null;
      if (code === "busy") {
        if (busySince === null) busySince = now();
        if (now() - busySince >= BUSY_MAX_MS) {
          giveUp();
          return null;
        }
        await sleep(r, busyWait());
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

  // ---- the lock ----

  // Whatever of it is on the phone goes: the vault's flag, the keys in memory, what the vault holds, the files. The first
  // two in this very task. Cut short after that, the next start finds no flag, reads nothing and finishes it. (A browser may
  // write its flags to the disk late: killed just then, the app can come back with the flag. Then it is as if there had been no
  // answer yet, until the next one, or VAULT_MS.)
  function dropKept() {
    const gone = [unvault()];
    if (keep) {
      try {
        gone.push(Promise.resolve(keep.wipe()).catch(() => {}));
      } catch {
        // nothing more can be done
      }
    }
    return Promise.all(gone).then(() => {});
  }
  // Another link has the phone: what the last one was given, or is still being given, is not this one's.
  function forgetKept() {
    const had = vaulted || run;
    dropKept();
    held = null;
    if (!had) return;
    known = null;
    letGo();
    tell();
  }

  // ---- the vault ----

  function ownLink() {
    try {
      return String(link() || "");
    } catch {
      return "";
    }
  }
  function vaultOn() {
    try {
      return storage.getItem(VAULT_KEY) === "1";
    } catch {
      return false;
    }
  }
  // Whether the flag is now as asked.
  function flagVault(on) {
    try {
      if (on) storage.setItem(VAULT_KEY, "1");
      else storage.removeItem(VAULT_KEY);
    } catch {
      // what it says now counts
    }
    return vaultOn() === on;
  }
  // The flag first, before anything that can be cut short.
  function unvault() {
    vaultTurn++;
    vaulted = null;
    vaultV = "";
    flagVault(false);
    try {
      return vault ? Promise.resolve(vault.wipe()).catch(() => {}) : Promise.resolve();
    } catch {
      return Promise.resolve();
    }
  }
  function keyRefused() {
    if (run) run.refused = true; // an answer to what it had asked before is not written either
    unvault();
  }
  async function fromVault(may = true) {
    if (tried || !vault || !keep) return false;
    tried = true;
    if (!vaultOn()) {
      unvault();
      return false;
    }
    if (!may || known || run || answered) return false;
    const mine = vaultTurn;
    const late = () => mine !== vaultTurn || answered || !!known || !!run;
    const got = await Promise.resolve(vault.read(ownLink())).catch(() => null);
    // Another tab may have taken the flag meanwhile: it wipes, or writes anew.
    if (late() || !vaultOn()) return false;
    const word = stillGood(got);
    if (!word) {
      unvault();
      return false;
    }
    const { list, lock, bases } = got;
    const used = await (async () => keep.use(list.v, { cut: lock.cut, base: lock.base, hid: new Set(lock.hid), a: null, p: null }, list, bases))().catch(() => false);
    if (late()) return false;
    if (!vaultOn()) {
      keep.drop();
      return false;
    }
    if (used !== true) {
      unvault();
      return false;
    }
    known = word;
    vaulted = { who: got.who, list };
    vaultV = list.v;
    tell();
    return true;
  }
  // Its word, when what the vault gave may be used.
  function stillGood(got) {
    try {
      const word = wordFrom(got.word);
      const age = now() - got.at;
      return word && got.list.v === word.v && got.who === String(who() || "") && got.lock.cut === got.list.piece / 4 && age <= VAULT_MS && age >= -CLOCK_BACK_MS ? word : null;
    } catch {
      return null;
    }
  }
  // A list has come from the backend, with its lock: that is what the next start opens with. since: when it was asked for.
  function toVault(r, since) {
    const use = keep && keep.inUse && keep.inUse();
    const mayStill = () => known && known.v === r.list.v && !r.refused && r.link && r.link === ownLink();
    if (!vault || !vault.can() || !live(r) || r.lock !== true || !use || use.v !== r.list.v || r.who !== String(who() || "") || !mayStill()) return;
    const mine = ++vaultTurn;
    const { v } = r.list;
    vaulted = null;
    vaultV = "";
    flagVault(false); // while it is written there is none
    Promise.resolve(vault.write({ link: r.link, who: r.who, word: known, list: r.list, lock: { cut: use.cut, base: use.base, hid: use.hid }, bases: use.bases, at: since })).catch(() => false).then((done) => {
      if (mine !== vaultTurn) return;
      if (done && mayStill() && flagVault(true)) vaultV = v;
      else unvault();
    });
  }
  // What the vault gave is in use, and a load has answered with its version. That says nothing of the lock, which may be a new
  // one: asked once. Trouble with it changes nothing and is not told; the next load or opening asks again.
  async function recheck() {
    if (asking || !vaulted) return;
    asking = true;
    const { list } = vaulted;
    const from = ownLink();
    let data = null;
    let code = "";
    try {
      ({ data } = await api("wrapped", { v: list.v, lock: true }, { timeoutMs: PIECE_TIMEOUT_MS }));
    } catch (e) {
      code = (e && e.code) || "server";
    }
    asking = false;
    const mine = () => !!vaulted && vaulted.list === list;
    // Closed and opened again meanwhile, it is another run with the same list: that one counts.
    const using = () => (run && run.list === list && live(run) ? run : null);
    if (code === "bad_key" && from === ownLink()) keyRefused();
    if (!mine()) return; // gone meanwhile
    if (code === "bad_input") {
      held = null;
      if (using()) end(run);
      else dropKept();
      return;
    }
    if (code || !isObject(data)) return;
    const lock = data.same === true && data.v === list.v ? lockFrom(data.lock, list.piece) : null;
    const same = !!lock && (await keep.same(list.v, lock));
    if (!mine()) return;
    if (same) {
      vaulted = null;
      return;
    }
    unvault();
    const r = using();
    if (!r) held = null;
    else if (shown()) r.stale = true; // stays as it is until it is closed
    else {
      const { wants, quiet } = r;
      const was = order;
      letGo();
      held = null;
      order = was;
      for (const what of wants) start(what, { quiet });
    }
  }
  function lockKnown() {
    try {
      return !!keep && storage.getItem(HOST_KEY) === "1";
    } catch {
      return false;
    }
  }
  // Whether the lock an answer brought (raw) opens the host's files: a promise. With none, what was kept under one goes,
  // and nothing waits for that: false, at once.
  function unlock(list, raw) {
    const lock = lockFrom(raw, list.piece);
    try {
      if (lock) storage.setItem(HOST_KEY, "1");
      else storage.removeItem(HOST_KEY);
    } catch {
      // nowhere to keep it
    }
    const used = (async () => (await keep.use(...(lock ? [list.v, lock, list] : [null]))) === true)().catch(() => false); // not to be used: the old way
    return lock ? used : false;
  }

  // The list: the last opening's when it is the word's own, else asked for.
  async function begin(r, was) {
    try {
      if (was && was.list.v === known.v) {
        r.lock = !!was.lock;
        await use(r, was.list, was);
        if (vaulted && answered) recheck();
      } else await renew(r, was);
    } catch {
      stall(r, "failed");
    }
  }
  async function renew(r, was) {
    const old = was && was.list.v ? was.list : null;
    // The first of the video with the list, when it is the video that is wanted and nothing is here yet.
    const args = old ? { v: old.v } : !was && (r.wants.includes("whole") || r.wants.includes("video")) ? { lead: true } : {};
    if (keep && keep.can()) args.lock = true;
    r.bare = !old && !args.lead;
    const speed = args.lead ? r.speed : null; // the list alone says little of the line
    let since = 0; // when it was asked
    let asked = 0; // the same, whatever the answer was
    let parts = [];
    let lock = null;
    let word = null;
    if (speed) setOff(speed);
    const list = await ask(r, "wrapped", args, (data, at) => {
      lock = args.lock && isObject(data) ? data.lock : null;
      asked = at;
      if (old && isObject(data) && data.same === true && data.v === old.v) return old;
      const got = listFrom(data);
      word = got && wordFrom({ ...data, on: true });
      if (!got || (!known && !word)) throw unusable();
      ({ parts } = data);
      since = at;
      return got;
    }, undefined, (code) => {
      if (code === "busy" || code === "bad_key" || !args.lead) return false;
      delete args.lead; // whatever was wrong with it: once more, for the list alone
      r.speed = measure();
      return "again";
    });
    const first = !known; // no load has answered yet
    if (first && word && live(r)) known = word;
    if (keep && list && live(r)) {
      const opens = unlock(list, lock);
      r.lock = opens && (await opens);
      if (r.lock && speed === r.speed) r.speed = measure(); // no piece came with it, so it says nothing of the line
    }
    if (list && live(r)) await use(r, list, was, (assets) => {
      const got = piecesOf(parts, assets, (id) => id === list.video.id);
      for (const x of got) put(...x);
      if (got.length) arrived(r, speed, got.reduce((sum, [, , buffer]) => sum + buffer.byteLength, 0), since);
    });
    if (list) toVault(r, asked);
    if (speed) landed(speed);
    if (first && r.soon && run === r && (known || r.over)) r.soon();
  }
  // An answer's pieces that are what was asked for: [asset, n, bytes].
  function piecesOf(parts, assets, wants) {
    const out = [];
    for (const p of Array.isArray(parts) ? parts : []) {
      const [id, n, b64] = Array.isArray(p) ? p : [];
      const a = wants(id, n) ? assets.get(id) : null;
      if (!a || typeof b64 !== "string" || b64.length !== a.chars[n]) continue;
      try {
        out.push([a, n, bytesOf(b64)]);
      } catch {
        // not base64: as if it had not come
      }
    }
    return out;
  }

  // A piece is here: the parts it holds.
  function put(a, n, buffer) {
    if (a.per === 1) a.parts.set(n, buffer);
    else for (let i = n * a.per, at = 0; i < Math.min((n + 1) * a.per, a.sizes.length); at += a.sizes[i++]) {
      if (!a.parts.has(i)) a.parts.set(i, buffer.slice(at, at + a.sizes[i]));
    }
  }

  // The list is known: what is here already, what is still to come.
  async function use(r, list, was, lead = () => {}) {
    const per = r.lock ? PER : 1;
    const whole = ((list.piece / 4) * 3) / per; // bytes of a part
    const sameCut = !!was && was.list.piece === list.piece; // pieces cut to another size are no use
    const assets = new Map();
    const add = (kind) => (a) => {
      if (assets.has(a.id)) return;
      const old = was && was.assets.get(a.id);
      assets.set(a.id, old && (old.data || (sameCut && old.per === per && old.bytes === a.bytes)) ? old : { id: a.id, bytes: a.bytes, kind, secs: a.secs || 0, chars: partsOf(a.bytes, list.piece), per, sizes: Array.from({ length: Math.ceil(a.bytes / whole) }, (_, n) => Math.min(whole, a.bytes - n * whole)), parts: new Map(), state: "part", checking: null, wrong: 0, gone: 0, data: null });
    };
    add("css")(list.css);
    list.fonts.filter((f) => f.family !== MUSIC).forEach(add("font"));
    list.cards.forEach((c) => add("tree")(c.tree));
    add("video")(list.video);
    list.cards.forEach((c) => c.pics.forEach(add("pic")));
    list.cards.forEach((c) => c.clip && add("clip")(c.clip));
    if (list.extra) add("extra")(list.extra);
    list.fonts.filter((f) => f.family === MUSIC).slice(0, 1).forEach(add("music"));
    lead(assets);
    r.list = list;
    r.was = null;
    r.assets = assets;
    r.old = new Set();
    r.renewing = false;
    tell();
    await Promise.all([...assets.values()].map(check)); // one it has all of since before it was closed
    pump(r);
  }

  // Whole: is it what its name says? Wrong once: fetched again. Wrong twice: broken.
  // A video played while it arrives is not looked at as a whole.
  function check(a) {
    if (a.kind === "video" && !inOne) return null;
    if (a.state !== "part" || a.parts.size < a.sizes.length) return a.checking;
    a.state = "checking";
    a.checking = weigh(a).finally(() => (a.checking = null));
    return a.checking;
  }
  async function weigh(a) {
    const whole = joined(a.sizes.map((_, n) => a.parts.get(n)));
    let hash = null;
    try {
      hash = await digest(whole);
    } catch {
      hash = null;
    }
    const good = hash === null || String(hash).startsWith(a.id);
    // One that plays piece by piece is given its parts again whenever it is opened, or the browser has dropped some.
    if (!good || a.per === 1 || !OWN.includes(a.kind)) a.parts.clear();
    if (good) {
      a.state = "ok";
      a.data = ["video", ...OWN].includes(a.kind) ? new Blob([whole], { type: "video/mp4" }) : a.kind === "pic" ? new Blob([whole], { type: "image/jpeg" }) : whole;
    } else a.state = ++a.wrong > 1 ? "broken" : "part";
  }
  const again = (some, wrong = true) => {
    for (const a of some) {
      if (a.state !== "broken" || (!wrong && a.wrong > 1)) continue;
      a.state = "part";
      a.wrong = 0;
    }
  };

  // Where one of its videos is in the list: "video", a card's id, or "extra".
  function refOf(list, what) {
    const card = list.cards.find((c) => c.id === what);
    return what === "ahead" ? list.video : what === "video" || what === "extra" ? list[what] : card ? card.clip : null;
  }
  function videoOf(r, what) {
    const ref = refOf(r.list, what);
    return (ref && r.assets.get(ref.id)) || null;
  }
  // What is wanted, in order: [name, assets], where a request is never of two names (planRequests). The whole: the
  // video, the look and the pictures, the cards' own videos (first()).
  const LOOK = ["css", "font", "tree"];
  const ORDERS = { video: ["video", "cards", "music", "clip"], cards: ["cards", "music", "clip", "video"] };
  const songOf = (r) => (cardsReady(r) ? ofKind(r, "music") : []); // never before the cards
  // For the page the cover is first of all, and what says which videos it may offer: little, and in a request of its own
  // beside the video's. Another video may be first instead: that one, then as for the page. The extra one is in the
  // whole only then: when it was asked for.
  const inOrder = (r) => {
    const { cover } = r.list;
    const some = { video: ["video"], cards: [...LOOK, "pic"], clip: ["clip"] };
    const rest = (ORDERS[order] || ORDERS.video).map((name) => [name, name === "music" ? songOf(r) : some[name].flatMap((kind) => ofKind(r, kind))]);
    return ORDERS[order] ? rest : [[order, [videoOf(r, order)]], ["page", [cover && r.assets.get(cover.id), ...unsure(r)]], ...rest];
  };
  const wanted = (r) => r.wants.flatMap((what) => (what === "whole" ? inOrder(r) : [[what, what === "list" ? unsure(r) : [videoOf(r, what)]]]));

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

  const holds = () => loading() && !shown();
  const early = (r) => r.wants.every((x) => x === "ahead");
  // With a lock, the same as rows, [{ name, a, most (of its parts), late: no question to the backend for it beside the
  // start's own load, held: nor a file from the host, need: it has to come for something to begin or go on }]. First every
  // video's opening, the one asked for before the others and the extra one's last; then the cards; then the rest of
  // the videos, the extra one's only when it is asked for. Of the one asked for as much as it takes to begin counts as its opening. Somebody who has gone on to
  // the cards waits for those.
  function openings(r) {
    const rows = [];
    const { list, wants } = r;
    const add = (name, some, most = Infinity, late = false, held = late, need = false) => some.forEach((a) => a && rows.push({ name, a, most, late, held, need }));
    const own = ofKind(r, "clip");
    const first = videoOf(r, "video");
    const lead = (!ORDERS[order] && videoOf(r, order)) || first;
    const opening = (a, waits) => add("video", [a], waits && !early(r) ? Math.max(OPEN, toStart(r, a)) : OPEN, false, false, waits);
    if (r.at && RUNS_OUT_S > secsAhead(r)) add("video", [videoOf(r, r.at.what)], Infinity, false, false, true);
    for (const what of wants) {
      if (what === "list") add("cards", unsure(r));
      else if (what === "whole" || what === "ahead") {
        const cards = () => {
          add("cards", [list.cover && r.assets.get(list.cover.id), ...unsure(r)], Infinity, r.quiet);
          add("cards", [...LOOK, "pic"].flatMap((kind) => ofKind(r, kind)), Infinity, true, r.quiet); // the page's own button opens them
          add("music", songOf(r), Infinity, true, r.quiet);
        };
        const last = what === "whole" && order === "cards";
        if (last) cards();
        for (const a of new Set([lead, first, ...own, videoOf(r, "extra")])) if (a) opening(a, a === lead && !last);
        if (what === "ahead") continue;
        if (!last) cards();
        add("video", last ? [...own, first] : [first, ...own], Infinity, true);
      } else if (videoOf(r, what)) {
        opening(videoOf(r, what), true);
        add("video", [videoOf(r, what)], Infinity, true);
      }
    }
    return rows;
  }
  // How many seconds of what plays are here beyond where it is.
  function secsAhead(r) {
    const a = videoOf(r, r.at.what);
    return !a || a.data ? Infinity : (inRow(a) * a.secs) / a.sizes.length - r.at.secs;
  }
  // hold: the start's own load is on its way (loading()) and nothing of this is on the screen: of the first video no more than it takes to play, and none of
  // the cards, so that the load comes as soon as without (from the Sheets; for the host's files see HOLD_S).
  const rows = (r, hold) => hosted(r) ? openings(r) : wanted(r).flatMap(([name, some]) => some.filter(Boolean).map((a) => ({
    name, a, late: ["cards", "music", "clip"].includes(name),
    most: a.kind === "video" && (hold || early(r)) ? aheadPieces(a.sizes, toBegin(a.sizes, a.secs, r.rate, r.one)) : Infinity,
  })));
  // The pieces still to ask for; not those just refused, until their rest is over. Of the host's, only what it would not give;
  // once it is left alone, not what the phone has kept (files() takes that).
  function pending(r, hold = holds()) {
    const out = [];
    const had = new Set();
    const host = hosted(r);
    const onPhone = (a, i) => locked(r) && keep.kept(a.id, i);
    for (const { name, a, most, late } of rows(r, hold)) {
      if (a.state !== "part" || (hold && late)) continue;
      const books = r.list.books[a.id];
      a.chars.forEach((chars, n) => {
        const key = a.id + ":" + n;
        if (n * a.per >= most || had.has(key) || r.out.has(key) || r.held.has(key) || (host && !r.old.has(key))) return;
        if (a.sizes.slice(n * a.per, (n + 1) * a.per).every((_, i) => a.parts.has(n * a.per + i) || (!r.old.has(key) && onPhone(a, n * a.per + i)))) return;
        had.add(key);
        out.push({ id: a.id, n, chars, group: (byIt(a) ? a.id : name) + ":" + (Array.isArray(books) ? books[n] : "") });
      });
    }
    return out;
  }
  // The files still to take, in order: { a, n (the part), held, need }. With the host left alone, all that pending() may leave to the phone.
  function files(r) {
    const out = [];
    const had = new Set();
    for (const { a, most, held, need } of hosted(r) ? openings(r) : [...openings(r), ...rows(r, false)]) {
      if (a.state !== "part") continue;
      for (let n = 0; n < Math.min(most, a.sizes.length); n++) {
        const key = a.id + ":" + n;
        if (had.has(key) || a.parts.has(n) || r.files.has(key) || r.old.has(pieceOf(a, n))) continue;
        had.add(key);
        out.push({ a, n, held, need });
      }
    }
    return out;
  }
  // The next request, or null when there is nothing to ask for, or enough is on its way.
  function next(r) {
    if (r.running + r.resting >= (holds() && r.quiet ? 1 : r.wary ? 2 : holds() || r.wants.every((x) => x === "ahead") ? AHEAD_AT_ONCE : AT_ONCE)) return null;
    const { piece, most } = r.list;
    // In characters. Before any answer nothing is known of the line: two requests of up to two pieces.
    const room = r.rate === null ? 2 * Math.min(most, LEAST * piece) : Math.max(LEAST * piece, (r.rate * (r.quiet && !shown() ? QUIET_MS : AHEAD_MS) * 4) / 3000);
    // The first two small: how long a large one takes is not known yet, and what is here may play already.
    const [want] = planRequests(pending(r), Math.min(most, r.answers || r.running >= 2 ? most : LEAST * piece, Math.max(piece, room / 2)), WANT_MAX);
    if (!want) return null;
    // The host has just been given up: the little the page needs does not hold up the second request for the video.
    const over = r.lock && r.line === null && r.rate === null ? piece : 0;
    return !r.running || r.flying + sizeOf(r, want) <= ((room + over) / 4) * 3 ? want : null;
  }
  const sizeOf = (r, want) => want.reduce((sum, [id, n]) => sum + pieceBytes(r.assets.get(id), n), 0);

  // In a while it looks again.
  function lookAgain(r) {
    if (r.yielding) return;
    r.yielding = true;
    later(() => {
      r.yielding = false;
      pump(r);
    }, YIELD_MS);
  }

  // How many files may be on their way over the line at once.
  function atOnce(r) {
    if (!r.line) return LEAST;
    const most = early(r) || (r.quiet && !shown()) ? AHEAD_AT_ONCE : HOST_AT_ONCE;
    if (r.rate === null) return most;
    const fits = (secs) => Math.floor((r.rate * secs) / (((r.list.piece / 4) * 3) / PER));
    const some = Math.max(1, Math.min(most, fits(HOST_S)));
    return loading() ? Math.min(some, fits(HOLD_S) < 1 ? 1 : Math.max(LEAST, fits(HOLD_S))) : some; // the start's own load shares the line
  }
  // Takes what it may of the host's files. Those the phone has kept ask nobody anything, so they wait for nothing.
  // True: some have to wait, and nothing that is on its way will say when.
  function takeFiles(r) {
    const still = r.phase === "stalled" || !hosted(r);
    // A line that takes long over one file: the start's own load would feel each of them.
    const slow = loading() && r.rate !== null && r.rate * HOLD_S < ((r.list.piece / 4) * 3) / PER;
    let waits = false;
    for (const { a, n, held, need } of files(r)) {
      if (keep.kept(a.id, n)) {
        if (r.near < HOST_AT_ONCE) take(r, a, n, true).catch(() => stall(r, "failed"));
      } else if (!still) {
        if ((held && holds()) || (!need && slow) || (!shown() && busy())) waits = true;
        else if (r.taking < atOnce(r)) take(r, a, n, false).catch(() => stall(r, "failed"));
      }
    }
    return waits;
  }
  // One file. near: it is on the phone, so it says nothing of the line.
  async function take(r, a, n, near) {
    const key = a.id + ":" + n;
    const count = near ? "near" : "taking";
    const { assets } = r;
    r.files.add(key);
    r[count]++;
    let got;
    for (;;) {
      const { speed } = r;
      const since = now();
      if (!near) setOff(speed);
      got = await keep.take(a.id, n);
      if (got.ok && !near && got.net) {
        r.line = true;
        arrived(r, speed, got.net, since);
      }
      if (!near) landed(speed);
      if (got.ok || got.why !== "offline" || !live(r)) break;
      await noSignal(r);
      if (!live(r)) break;
    }
    r.files.delete(key);
    r[count]--;
    if (got.ok && got.bytes.byteLength === a.sizes[n]) {
      if (a.state === "part") a.parts.set(n, got.bytes);
    } else if (r.assets === assets && live(r)) {
      r.old.add(pieceOf(a, n));
      // Nothing has come from there yet, and maybe nothing will: what it takes to begin is asked for in one go.
      if (!r.line && ["video", ...OWN].includes(a.kind) && n < OPEN) for (let i = 0; i < Math.min(OPEN, a.sizes.length); i++) if (!a.parts.has(i)) r.old.add(pieceOf(a, i));
      if (keep.off() && r.line !== null) Object.assign(r, { line: null, speed: r.sheets, rate: r.sheets.came ? speedOf(r.sheets) : null }); // the Sheets' own speed, from here on
    }
    pump(r);
    if (!check(a)) return;
    await check(a);
    pump(r);
  }

  function pump(r) {
    if (!live(r) || !r.list || r.renewing) return;
    const waits = locked(r) && takeFiles(r);
    if (r.phase === "stalled") return;
    for (;;) {
      const want = next(r);
      if (!want) break;
      if (!shown() && busy()) {
        lookAgain(r);
        return;
      }
      fetchPieces(r, want).catch(() => stall(r, "failed"));
    }
    const held = waits || (holds() && pending(r, false).length > 0);
    if (held) lookAgain(r);
    if (!held && !r.running && !r.resting && !r.taking && !r.near && ![...r.assets.values()].some((a) => a.state === "checking")) {
      r.phase = "idle";
      if (ofKind(r, "css").some((a) => a.state === "broken")) {
        stall(r, "failed"); // no cards without their styles
        return;
      }
    }
    tell();
  }

  // A card's own video, the extra one, or the music, that will not come is no reason to stop the rest. What is here of it is kept.
  function ownGone(assets, want) {
    for (const [id] of want) {
      const a = assets.get(id);
      if (a.state !== "part") continue;
      a.state = "broken";
      a.gone++;
    }
  }

  // Told "busy": this one rests a while, the others go on with the rest.
  function refused(r, want, giveUp) {
    Object.assign(r, { lasts: new Set(), shared: true, tight: true, busies: r.busies + 1 });
    if (r.busySince === null) r.busySince = now();
    if (now() - r.busySince >= BUSY_MAX_MS) {
      r.busySince = null;
      giveUp();
      return;
    }
    r.resting++;
    const names = want.map(([id, n]) => id + ":" + n);
    names.forEach((x) => r.held.add(x));
    sleep(r, busyWait()).then(() => {
      names.forEach((x) => r.held.delete(x));
      r.resting--;
      pump(r);
    });
  }

  async function fetchPieces(r, want) {
    const { list, assets, busies } = r;
    const speeds = new Set([r.sheets, r.speed]); // with a lock the files of the host are in the second as well
    const own = { assets }; // another version may be known by the time it ends
    const release = (some) => {
      r.flying -= sizeOf(own, some);
      for (const [id, n] of some) r.out.delete(id + ":" + n);
    };
    const first = assets.get(want[0][0]);
    const giveUp = byIt(first) ? () => ownGone(assets, want) : () => stall(r, "failed");
    // No answer: this one asks again, for half; of several that get none, two go on asking.
    const back = (code) => {
      if (code === "busy") {
        refused(r, want, giveUp);
        return true;
      }
      if (first.kind === "music") return false; // the others are not asked for more slowly because of it
      if (r.wary && r.running > 2) return true;
      if (!r.wary) Object.assign(r, { wary: true, speed: measure(), rate: r.rate && r.rate / 2 });
      release(want.splice(Math.ceil(want.length / 2)));
      return false;
    };
    r.running++;
    r.flying += sizeOf(r, want);
    speeds.forEach(setOff);
    for (const [id, n] of want) r.out.add(id + ":" + n);
    const got = await ask(r, "wrappedPieces", { v: list.v, want }, (data, since) => {
      if (!isObject(data)) throw unusable();
      if (data.stale === true || data.v !== list.v) return "stale";
      const parts = piecesOf(data.parts, assets, (id, n) => want.some(([i, m]) => i === id && m === n));
      if (!parts.length) throw unusable();
      return { parts, since, busy: data.busy === true };
    }, giveUp, back);
    const whole = new Set();
    if (got && got.parts) {
      for (const [a, n, buffer] of got.parts) {
        put(a, n, buffer);
        whole.add(a);
      }
      const came = got.parts.reduce((sum, [, , buffer]) => sum + buffer.byteLength, 0);
      for (const speed of speeds) arrived(r, speed, came, got.since);
      Object.assign(r, { answers: r.answers + 1, wary: false, busySince: null });
      if (r.busies === busies) r.tight = false; // asked since then
      if (got.busy) refused(r, want, giveUp);
    }
    r.running--;
    speeds.forEach(landed);
    release(want);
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
    pump(r); // at once: what came is looked at meanwhile
    if (!whole.size) return;
    await Promise.all([...whole].map(check));
    pump(r);
  }

  // ---- what the page asks ----

  // How many of its parts are here in a row from the start.
  function inRow(a) {
    let have = 0;
    while (have < a.sizes.length && (a.data || a.parts.has(have))) have++;
    return have;
  }
  // All that is not here is kept on the phone: nothing has to be waited for.
  const near = (r, a) => locked(r) && a.sizes.every((_, n) => a.parts.has(n) || keep.kept(a.id, n));
  // How many bytes of a video have to be here before it begins. Until the speed of the host is known: its opening, and a
  // part more than is here, since what was kept says nothing of the line, and on a slow one the rest would not keep up.
  // The extra one, whose rest waits for a tap, begins with its opening when nothing else is left to tell the speed.
  function toHave(r, a) {
    const { sizes, secs } = a;
    if (near(r, a)) return sum(sizes.slice(0, LEAST));
    if (!hosted(r) || r.rate !== null) return toBegin(sizes, secs, r.rate, r.one);
    const alone = a.kind === "extra" && [...r.assets.values()].every((x) => x === a || x.kind === "music" || settled(x) || near(r, x));
    return sum(sizes.slice(0, alone ? OPEN : Math.max(OPEN, inRow(a)) + 1));
  }
  // The same in parts.
  function toStart(r, a) {
    const bytes = toHave(r, a);
    let n = 0;
    for (let got = 0; got < bytes; n++) got += a.sizes[n];
    return n;
  }
  // Whether it is played while it arrives: the first video, and with a lock every one. Not one whose parts are not here any more, only the whole.
  const streamed = (r, a) => !inOne && (a.kind === "video" || (r.lock && !(a.data && !a.parts.size)));

  function videoState(r, a) {
    const { sizes } = a;
    const pieces = sizes.length;
    const have = inRow(a);
    if (inOne) return { id: a.id, got: settled(a) ? a.bytes : sum(sizes.filter((_, n) => a.parts.has(n))), total: a.bytes, ready: settled(a), have, pieces };
    const got = sum(sizes.slice(0, have));
    const total = toHave(r, a);
    if (got >= total) r.begun.add(a.id);
    return { id: a.id, got, total, ready: r.begun.has(a.id), have, pieces };
  }

  // How many bytes of something are here.
  const here = (a) => (a.data ? a.bytes : [...a.parts.values()].reduce((n, buffer) => n + buffer.byteLength, 0));
  const cardsReady = (r) => ofKind(r, ...LOOK, "pic").every(settled) && r.assets.get(r.list.css.id).state === "ok" && r.list.cards.some((c) => r.assets.get(c.tree.id).state === "ok");

  // The video may begin (videoState), and a minute whose requests are used up will not leave it standing.
  function plays(r, a, v) {
    // One that has begun, and whose rest does not come, has to wait.
    if (!v.ready || ((r.over || r.phase === "stalled") && v.have < v.pieces && !near(r, a))) return false;
    if (r.lasts.has(a.id)) return true;
    if (r.tight && !outlasts({ have: v.have, pieces: v.pieces, secs: a.secs, at: now() % 60000, one: r.one })) return false;
    if (!r.shared) r.lasts.add(a.id); // not kept once others use the minute too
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
    const left = kept() && { ...held, wants: [], out: new Set(), phase: "idle", why: "", over: false, rate: pace, one: 0, begun: new Set(), lasts: new Set(), tight: false };
    const r = run || left;
    const none = { ready: false, got: 0, total: 0, why: "", none: !!r && r.over };
    if (!r || r.who !== name) return none;
    const why = r.phase === "stalled" ? r.why : "";
    if (!r.list) return { ...none, why };
    if (what === "whole") {
      const v = videoState(r, r.assets.get(r.list.video.id));
      // The cards come while it plays; ones that will not come are said before it, not after.
      const ready = plays(r, r.assets.get(r.list.video.id), v) && (cardsReady(r) || !(r.over || why));
      return { ready, got: v.got, total: v.total, why: ready ? "" : why, none: !ready && r.over };
    }
    if (what === "cards") {
      const all = ofKind(r, ...LOOK, "pic");
      const ready = cardsReady(r);
      return { ready, got: all.reduce((n, a) => n + here(a), 0), total: all.reduce((n, a) => n + a.bytes, 0), why: ready ? "" : why, none: !ready && r.over };
    }
    const a = videoOf(r, what);
    if (!a) return { ...none, none: true };
    const early = what === "video" || streamed(r, a);
    const v = early ? videoState(r, a) : { got: here(a), total: a.bytes, ready: a.state === "ok" };
    const more = r.lock && early ? { id: v.id, have: v.have, pieces: v.pieces } : {};
    if (a.state === "broken") return { ...none, ...more, total: a.bytes, why: "failed" };
    const ready = early ? plays(r, a, v) : v.ready;
    return { ready, got: v.got, total: v.total, why: ready ? "" : why, none: !ready && r.over, ...more };
  }

  function complete() {
    const r = run;
    if (!r || !r.list) return "no";
    const video = r.assets.get(r.list.video.id);
    const clips = ofKind(r, "clip").filter((a) => a.state !== "ok" && a.wrong < 2 && a.gone < 2);
    if (clips.some((a) => a.state === "broken")) return "lost";
    return cardsReady(r) && !clips.length && (settled(video) || video.parts.size === video.sizes.length) ? "yes" : "no";
  }

  function state() {
    const r = run;
    const list = r && r.list;
    const pics = list ? ofKind(r, "pic") : [];
    const [song] = list ? ofKind(r, "music") : [];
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
      music: !song ? "none" : song.state === "ok" ? "here" : song.state === "broken" ? "gone" : "wait",
    };
  }

  function start(what, { alone = false, quiet = false } = {}) {
    if (run) {
      const r = run;
      if (r.over) return;
      const louder = !!what && !quiet && r.quiet;
      if (louder) {
        r.quiet = false;
        if (r.bare && !r.list && !r.soon && what !== "list" && !lockKnown()) {
          // Only the list is on its way, asked for alone: anew, with the first of the video. That saves a round trip.
          const was = order;
          letGo();
          order = was;
          start(what, { alone });
          return;
        }
      }
      const before = r.wants;
      if (quiet && !before.length) r.quiet = true;
      if (what) want(r, what, alone);
      else r.speed = measure();
      if (r.phase === "stalled") {
        const waiting = r.why === "offline";
        r.phase = "loading";
        r.why = "";
        tell();
        if (waiting || r.list) wake(r); // those that rest or wait to ask again: now
        if (waiting) return;
        if (r.list) pump(r);
        else begin(r, r.was);
      } else if ((louder || r.wants !== before) && r.list) {
        r.phase = "loading";
        pump(r);
      }
      return;
    }
    if (!known) return;
    const name = String(who() || "");
    const was = held && held.who === name ? held : vaulted && vaulted.who === name ? { who: name, list: vaulted.list, assets: new Map(), lock: true } : null;
    held = null;
    if (was) again(was.assets.values());
    launch(name, [what || "whole"], { quiet, was });
  }
  function soon(what, heard = () => {}) {
    if (run || known) return;
    launch(String(who() || ""), what ? [what] : [], { heard });
  }
  const unwanted = () => !!run && !run.over && !run.wants.length;
  function launch(name, wants, { quiet = false, was = null, heard = null }) {
    run = { who: name, link: ownLink(), refused: false, stale: false, quiet, soon: heard, bare: false, wants, was, list: null, assets: new Map(), out: new Set(), running: 0, flying: 0, phase: "loading", why: "", over: false, dead: false, renewing: false, yielding: false, stales: 0, speed: measure(), sheets: measure(), rate: pace, one: 0, begun: new Set(), lasts: new Set(), lock: false, taking: 0, near: 0, files: new Set(), old: new Set(), line: pace !== null, at: null, shared: false, busySince: null, busies: 0, tight: false, resting: 0, answers: 0, held: new Set(), wary: false, sleepers: new Set() };
    if (!was || was.list.v !== known.v) tell(); // else begin() has the list in hand at once, and says so
    begin(run, was);
  }

  function stop(only) {
    const r = run;
    if (!r || (only && r.wants.some((x) => x !== only))) return;
    if (r.soon && !r.list && !r.over && r.phase === "loading") {
      r.wants = []; // the list it is asking for may come: it is not asked for twice
      order = "video";
      tell();
      return;
    }
    letGo();
  }
  function letGo() {
    const r = run;
    if (!r) return;
    r.dead = true;
    run = null;
    held = !known || r.over || r.stale ? null : r.list ? { who: r.who, list: r.list, assets: r.assets, lock: r.lock } : r.was;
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
      answered = true;
      sweep();
      if (known && vaultV && vaultV !== known.v) unvault(); // the new one is written when its list comes
      if (!known) {
        dropKept();
        held = null;
        if (run && !run.over) end(run);
        if (!shown()) letGo(); // on again, it can be begun again
      } else if (run && !shown() && (run.over || run.who !== String(who() || "") || (run.list && run.list.v !== known.v))) {
        // Fetched for another person, or of another version, or it had been switched off, and nobody is looking at it:
        // for this one.
        const { wants, quiet } = run;
        const was = order;
        letGo();
        order = was;
        for (const what of wants) start(what, { quiet });
      } else if (run && run.soon && !run.list) wake(run); // there is an answer to be had: it asks again now
      if (vaulted && run && live(run) && run.list === vaulted.list) recheck();
      if (known && vaultV === known.v) vault.touch(now());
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
    soon,
    fromVault,
    keyRefused,
    unwanted,
    first(what) {
      order = ["cards", "page", "extra"].includes(what) || CARD.test(what) ? what : "video";
    },
    retry({ wrong = true } = {}) {
      const r = run;
      const stalled = !!r && r.phase === "stalled";
      if (r) again(stalled ? [...r.assets.values()].filter((a) => a.kind !== "music") : ofKind(r, "video", ...OWN), wrong);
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
    streams(what = "video") {
      const r = run || kept();
      if (what === "video" || !r || !r.list) return !inOne && what === "video";
      const a = videoOf(r, what);
      return !!a && streamed(r, a);
    },
    piece(n, what = "video") {
      const a = run && run.list && videoOf(run, what);
      return (a && a.parts.get(n)) || null;
    },
    locked() {
      const r = run || kept();
      return !!r && !!r.lock;
    },
    playing(what, secs = 0) {
      if (run) run.at = what ? { what, secs } : null;
    },
    forgetKept,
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
      const fonts = list.fonts.filter((f) => f.family !== MUSIC && assets.get(f.id).data).map(({ id, bytes, ...f }) => ({ ...f, buffer: assets.get(id).data }));
      return { css: read.decode(assets.get(list.css.id).data), fonts, cards: inPlace(cards).filter(Boolean) };
    },
    clip(id) {
      const a = run && run.assets.get(id);
      return a && a.kind === "clip" ? a.data : null;
    },
    music() {
      const [a] = run && run.list ? ofKind(run, "music") : [];
      return (a && a.data) || null;
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    stop,
    wipe() {
      known = null;
      const gone = dropKept();
      letGo();
      held = null;
      tell();
      return gone;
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

// The head start: on a phone where the section has been seen, the list, the stills and the start of the first
// video (aheadPieces: 3 to 4 MB) are fetched before anybody asks, with nothing on the screen, so that Play plays at
// once; the rest comes when it is asked for. After a load that gave the word (loaded()), or once the
// list asked for beside the first load has come, once the app has no request of its own on its way (that first
// load too) and the moment is calm; once an app start. It yields to the app's requests
// as all of it does while it is not shown, and stops while the app is not in front (away(), again()). The tab, or a tap on
// one of its buttons, takes over what is here and on its way. Not where the phone is asked to save data. Nothing opens.
export function createHeadStart({ wrapped, due, calm, front = () => true, saving = () => !!globalThis.navigator?.connection?.saveData, later = (fn, ms) => setTimeout(fn, ms) }) {
  let begun = false;
  let on = false; // under way
  let left = false; // and stopped, the app not in front
  let waiting = false;
  function look() {
    if (begun || waiting || !due() || saving() || !front()) return; // the next load, or the app in front again, asks anew
    if (calm()) {
      begun = true;
      if ((wrapped.state().phase !== "idle" && !wrapped.unwanted()) || wrapped.standing("video").ready) return; // somebody was first
      on = true;
      wrapped.start("ahead", { quiet: true });
      return;
    }
    waiting = true;
    later(() => {
      waiting = false;
      look();
    }, LOOK_MS);
  }
  wrapped.subscribe((s) => {
    if (!on || left || (s.phase !== "idle" && !(s.phase === "stalled" && s.why === "failed"))) return;
    on = false; // all that it fetches, or as far as it came
    if (s.phase === "stalled") wrapped.stop("ahead");
  });
  return {
    loaded: look,
    away() {
      if (!on) return;
      left = true;
      wrapped.stop("ahead");
      if (wrapped.state().phase !== "idle" && !wrapped.unwanted()) on = left = false; // more was asked for: no longer this one's
    },
    again() {
      if (!left) {
        look();
        return;
      }
      left = false;
      if (due() && !saving() && (wrapped.state().phase === "idle" || wrapped.unwanted())) wrapped.start("ahead", { quiet: true });
      else on = false;
    },
  };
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
    if (!on) wrapped.first("video"); // on its way already: the page may have asked for another order since
    on = true;
    if (wrapped.state().phase === "stalled" || wrapped.complete() === "lost") wrapped.retry({ wrong });
    wrapped.start("whole", { quiet: true });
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
