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
//
// createWrapped({ api, storage, online, now, later, digest, who, indexedDB }) ->
//   loaded(word)   a load answered, or null: there is none (any more). Null
//                  drops what is in memory; one that is open keeps what it has
//                  in hand until stop().
//   word()         the word of the last load, or null.
//   seen(), markSeen()  once per phone (mat.wrappedSeen).
//   start()        begin or carry on fetching; safe to call again.
//   first(what)    "video" (the default) or "cards": which comes first.
//   streams()      the video is played while it arrives: piece(n) gives each
//                  piece's bytes (null: not here), and only their lengths are
//                  checked. After whole() (this browser can't) it is handed out
//                  in one, checked, by video(); so it stays for the visit.
//   retry()        after a stop: start, with whatever came wrong fetched again;
//                  else a card's own video that would not come, once more.
//   state()        { phase: "idle"|"loading"|"stalled", why: ""|"offline"|"failed",
//                  over, video: { id, got, total, ready, have, pieces }, cards: { got, total, ready },
//                  clips: { [id]: { got, total, state: "wait"|"here"|"broken" } } }.
//                  video counts the bytes in a row from its start, towards
//                  what has to be here before it may begin (ready); have, of
//                  pieces: how many are here in a row. In one: all its bytes.
//                  cards count pictures. clips: the cards' own videos, in
//                  bytes; nothing else waits for them or fails with them.
//                  over: nothing more will come (switched off, or taken off
//                  this phone).
//   about()        { title, poster, video: { secs, w, h } } once known, or null.
//   video()        its Blob (after whole()), or null. cards(): { css, fonts, cards }, or null.
//   clip(id)       the Blob of a card's own video (a card's clip.id), or null.
//   subscribe(fn), stop() (it was closed), wipe() (the app forgets everything).
// who(): whose link this phone is on. The list was made for that person
// (their own card first), so for another it is all asked for again.
//
// api is the app's plain api: js/store.js never sees these requests. A refused
// key here changes nothing; the store's own next load deals with it. Nothing
// here throws, and nothing is logged.

export const SEEN_KEY = "mat.wrappedSeen";
export const PIECE_TIMEOUT_MS = 60000;
export const RETRIES = [2000, 5000, 10000];
export const BUSY_WAIT_MS = 5000;
export const BUSY_MAX_MS = 180000;
export const AT_ONCE = 2;
export const STEADY = 1.25; // the rest of the video has to come this much faster than it plays
const LEAST = 2; // pieces, whatever the speed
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

// Whether it opens by itself now. word: from a load answered in this visit.
export function takeoverDue({ word, seen, status, busy, demo }) {
  return !!word && !seen && status === "ready" && !busy && !demo;
}

const isObject = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const isText = (x, max) => typeof x === "string" && x.length <= max;
const isCount = (x, max) => Number.isInteger(x) && x >= 0 && x <= max;
const V = /^[0-9a-f]{12}$/;
const ID = /^[0-9a-f]{32}$/;

const titleFrom = (t) =>
  isObject(t) && /^[A-Z]{1,8}$/.test(t.word) && [t.side, t.name, t.dates].every((x) => isText(x, 40)) ? { word: t.word, side: t.side, name: t.name, dates: t.dates } : null;

// trip.wrapped as load gave it, or null when it is not one.
export function wordFrom(raw) {
  if (!isObject(raw) || raw.on !== true || !V.test(raw.v) || !isText(raw.label, 40) || !raw.label) return null;
  const title = titleFrom(raw.title);
  return title ? { on: true, v: raw.v, label: raw.label, title } : null;
}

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
    cards[i].clip = { ...own, secs: clip.secs };
  });
  const p = raw.poster;
  const poster = isObject(p) && typeof p.data === "string" && /^[A-Za-z0-9+/]+={0,2}$/.test(p.data) ? { w: p.w, h: p.h, data: p.data } : null;
  return { v: raw.v, piece: raw.piece, title, poster, video: { ...video, secs, w, h }, css, fonts, cards };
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

export function createWrapped({ api, storage, online, now = () => Date.now(), later = (fn, ms) => setTimeout(fn, ms), digest = sha256, who = () => "", indexedDB = globalThis.indexedDB }) {
  let known = null;
  let seenHere = false; // seen, on a phone that would not keep it
  let swept = false; // what an earlier try may have left has been cleared
  let order = "video";
  let pace = null; // the speed last measured in this visit, for the next opening's start
  let inOne = false; // this browser can't play the video while it arrives
  let run = null; // the one opening: from start() to stop()
  let held = null; // { who, list, assets } of the last one in this visit, for the next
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
  // run: { who, list, assets, out: Set("id:n") (asked for), running, phase, why,
  // over, dead, since (its first piece was asked for), came (bytes since then),
  // rate, begun (the video that may begin), ... }. An asset, which may outlive the run: { id, bytes, kind,
  // chars: [per piece], parts: Map(n -> its bytes, until it is whole),
  // state: "part" | "checking" | "ok" | "broken", checking (a promise), wrong, data }.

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
          tell();
        }
        continue;
      }
      let code;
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
      assets.set(a.id, old && (old.data || (sameCut && old.bytes === a.bytes)) ? old : { id: a.id, bytes: a.bytes, kind, chars: partsOf(a.bytes, list.piece), parts: new Map(), state: "part", checking: null, wrong: 0, data: null });
    };
    add("css")(list.css);
    list.fonts.forEach(add("font"));
    list.cards.forEach((c) => add("tree")(c.tree));
    add("video")(list.video);
    list.cards.forEach((c) => c.pics.forEach(add("pic")));
    list.cards.forEach((c) => c.clip && add("clip")(c.clip));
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
      a.data = a.kind === "video" || a.kind === "clip" ? new Blob([whole], { type: "video/mp4" }) : a.kind === "pic" ? new Blob([whole], { type: "image/jpeg" }) : whole;
    } else a.state = ++a.wrong > 1 ? "broken" : "part";
  }
  const again = (assets) => {
    for (const a of assets.values()) {
      if (a.state !== "broken") continue;
      a.state = "part";
      a.wrong = 0;
    }
  };

  // The pieces still to ask for: the video, the look, the pictures, the cards' own videos; or the video last.
  function pending(r) {
    const cards = [["css", "font", "tree"], ["pic"], ["clip"]];
    const kinds = order === "cards" ? [...cards, ["video"]] : [["video"], ...cards];
    const out = [];
    for (const a of kinds.flatMap((k) => ofKind(r, ...k))) {
      if (a.state !== "part") continue;
      a.chars.forEach((chars, n) => {
        if (!a.parts.has(n) && !r.out.has(a.id + ":" + n)) out.push({ id: a.id, n, chars, clip: a.kind === "clip" });
      });
    }
    return out.filter((x) => x.clip === out[0].clip); // a card's own video is asked for by itself
  }

  function pump(r) {
    if (!live(r) || !r.list || r.renewing || r.phase === "stalled") return;
    while (r.running < AT_ONCE) {
      const [want] = planRequests(pending(r), r.list.piece, WANT_MAX);
      if (!want) break;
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

  // A card's own video that will not come is no reason to stop the rest. What is here of it is kept.
  function clipsGone(assets, want) {
    for (const [id] of want) if (assets.get(id).state === "part") assets.get(id).state = "broken";
  }

  async function fetchPieces(r, want) {
    const { list, assets } = r;
    r.running++;
    if (r.since === null) r.since = now();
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
    }, assets.get(want[0][0]).kind === "clip" ? () => clipsGone(assets, want) : undefined);
    if (Array.isArray(got)) {
      const whole = new Set();
      for (const [a, n, buffer] of got) {
        a.parts.set(n, buffer);
        r.came += buffer.byteLength;
        whole.add(a);
      }
      r.rate = pace = (r.came * 1000) / (now() - r.since); // no time at all: as fast as can be
      tell();
      for (const a of whole) await check(a);
    }
    r.running--;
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

  function state() {
    const r = run;
    const list = r && r.list;
    const pics = list ? ofKind(r, "pic") : [];
    const look = list ? ofKind(r, "css", "font", "tree") : [];
    const clips = (list ? ofKind(r, "clip") : []).map((a) => {
      const got = a.data ? a.bytes : [...a.parts.values()].reduce((n, buffer) => n + buffer.byteLength, 0);
      return [a.id, { got, total: a.bytes, state: a.state === "ok" ? "here" : a.state === "broken" ? "broken" : "wait" }];
    });
    return {
      phase: r ? r.phase : "idle",
      why: r ? r.why : "",
      over: !!r && r.over,
      video: list ? videoState(r, r.assets.get(list.video.id)) : { id: "", got: 0, total: 0, ready: false, have: 0, pieces: 0 },
      cards: {
        got: pics.filter(settled).length,
        total: pics.length,
        ready: !!list && look.every(settled) && pics.every(settled) && r.assets.get(list.css.id).state === "ok" && list.cards.some((c) => r.assets.get(c.tree.id).state === "ok"),
      },
      clips: Object.fromEntries(clips),
    };
  }

  function start() {
    if (run) {
      const r = run;
      if (r.over) return;
      if (r.phase === "stalled") {
        const waiting = r.why === "offline";
        r.phase = "loading";
        r.why = "";
        tell();
        if (waiting) wake(r);
        else if (r.list) pump(r);
        else begin(r, r.was);
      }
      return;
    }
    if (!known) return;
    const name = String(who() || "");
    const was = held && held.who === name ? held : null;
    held = null;
    if (was) again(was.assets);
    run = { who: name, was, list: null, assets: new Map(), out: new Set(), running: 0, phase: "loading", why: "", over: false, dead: false, renewing: false, stales: 0, since: null, came: 0, rate: pace, begun: "", sleepers: new Set() };
    tell();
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
      order = what === "cards" ? "cards" : "video";
    },
    retry() {
      const r = run;
      const stalled = !!r && r.phase === "stalled";
      if (r) again(stalled ? r.assets : ofKind(r, "clip"));
      start();
      if (!r || stalled || !live(r)) return;
      r.phase = "loading";
      pump(r);
    },
    state,
    about() {
      if (!run || !run.list) return null;
      const { title, poster, video } = run.list;
      return { title, poster, video: { secs: video.secs, w: video.w, h: video.h } };
    },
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
        if (!data) continue;
        let tree;
        try {
          tree = JSON.parse(read.decode(data));
        } catch {
          continue;
        }
        const pics = {};
        for (const { id } of c.pics) if (assets.get(id).data) pics[id] = assets.get(id).data;
        cards.push({ id: c.id, steps: c.steps, flash: c.flash, tree, pics, clip: c.clip && { id: c.clip.id, secs: c.clip.secs } });
      }
      const fonts = list.fonts.filter((f) => assets.get(f.id).data).map(({ id, bytes, ...f }) => ({ ...f, buffer: assets.get(id).data }));
      return { css: read.decode(assets.get(list.css.id).data), fonts, cards };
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
