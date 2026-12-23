/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Photo Desk (写真部) without its screen: the limits, shrinking a photo
// on the phone, the frame model, and the upload queue.
//
// - LIMITS: the backend's own (backend/Pure.js PHOTO_LIMITS; a test holds
//   them equal).
// - shrinkPhoto(file, deps) -> { w, h, data, thumb } or null: drawn the right
//   way up on a white ground, at most 1080 wide and 1350 tall (what Instagram
//   posts; never larger than it was), JPEG at 0.82, 0.74, 0.66, 0.58, then
//   the sides times 0.85 and the qualities again, until the base64 is at most
//   LIMITS.maxChars; the thumb at most 320 on its longer side, 0.6 then 0.45.
//   null when it never fits or will not decode. Re-encoding drops the
//   camera's own data (place, time, device): nothing of it reaches the books.
// - The frame model (deskDates, dayOrder, frameSpan, shotsOn, roomOn,
//   framesFilled, two): pure, for the view.
// - Windows, stars and the dump (clockMin, frameState, leadShot, dumpOf,
//   shortLine, nowFrame): pure, by the best-20 rule (the contact sheet's
//   brief, section 1).
// - createPhotoDesk({ api, keep, getMe, getOwner, isViewer, isOnline, isBusy,
//   isHeld, isVisible, lastContact, now, onBadKey, locks }) -> the desk:
//   start(), model(), available(), reachable(), add(frame, files),
//   remove(id), retry(id), mark(frame, id, kind), thumb(id), loadThumbs(ids),
//   full(id), refresh(), quietAsk(), nudge({ clearWait }), noSignal(),
//   indexAge(), onChange(fn), stop(). `keep`
//   is js/photokeep.js's. quietAsk(): the one ask outside the panel (the frame
//   lines and the prompt reach a phone that never opened Photos): only when
//   started, not stopped, not a viewer, online, visible, not busy and the index
//   is QUIET_ASK_MS old or more; the refresh's promise, else null.
//
// Kept apart from everything else: the desk has its own keep (mat-photos)
// and its own one-at-a-time chain. It never enters the store's unsent queue or its
// ops, never calls a store method that writes and never sets the store's
// notice. A shot waits while isBusy() (the store has anything waiting or on
// its way, or ticket pictures are being fetched), but only while isHeld()
// (money, a tick, a load or a check actually on its way) or for at most
// BACKGROUND_WAIT_MS: background work never holds a shot for ever (hotfix,
// Dec 12). Money, ticks and loads always go first. A look-only viewer's
// phone never starts it (js/app.js does not even make the keep).
//
// A waiting shot in model() says why (why): "offline" (no signal, or its own
// last try got no answer and nothing has answered since: the only
// time the view says "Waiting for signal."), "noanswer" (the same while the
// phone itself reports a connection: "Waiting for the trip sheet."), "queued" (online, its turn has
// not come) or "failed" (it went and did not land: message says why, Retry
// sends it now; it also tries again by itself).

import { newId } from "./time.js";
import { offWord } from "./format.js";
import { letGoUrls } from "./tickets.js";

export const LIMITS = {
  maxW: 1080, maxH: 1350, maxChars: 360000, chunk: 45000, chunks: 8, thumbSide: 320, thumbChars: 30000,
  perFrame: 3, perTrip: 330, rowsMax: 360, perPerson: 150, bookRows: 40, books: 9,
  thumbsPerCall: 8, fullPerCall: 3, apiPerMinute: 30, marksMax: 2000, dumpPicks: 19,
};

// An upload may take this long (the app's 30-second default is too short for 290 KB at the edge of coverage).
export const UPLOAD_TIMEOUT_MS = 120000;
// A shot that did not go waits 15 s, then 60 s, 5 min, then 10 min every time.
export const BACKOFF_MS = [15000, 60000, 300000, 600000];
// The index is asked every minute while the desk is open, and on return after 10 minutes.
export const INDEX_EVERY_MS = 60000;
export const INDEX_STALE_MS = 10 * 60000;
// Outside the panel the index is asked at most this often, at an open (quietAsk).
export const QUIET_ASK_MS = 3 * 60 * 60 * 1000;
// While money, a tick or a load is on its way, the pump looks again this often.
const BUSY_LOOK_MS = 4000;
// Background work alone (ticket pictures downloading, a line waiting for its
// next contact: busy but not held) holds a waiting shot at most this long
// while online and visible; then it goes beside it (hotfix, Dec 12: a shot
// sat behind a phone's ticket pictures and said "Waiting for signal." on Wi-Fi).
export const BACKGROUND_WAIT_MS = 15000;
// The store's requests that are background work for the pump (js/app.js
// counts them apart): ticket picture downloads and the planner list's reads.
export const PHOTO_BACKGROUND_ACTIONS = new Set(["ticket", "listTickets", "listTicketFile"]);

export const SAY = {
  phoneFull: "This phone is out of room, so that photo wasn’t added. It is still in your camera roll.",
  outFull: "30 photos are waiting for signal. They are safe here. Add more once some have gone.",
  noKeep: "This browser can’t keep photos for later. Add it when you have signal.",
  bad: "That photo couldn’t be used. Try another.",
  noSignal: "No signal. Try again.",
  noAnswer: "Can’t reach the trip sheet. Try again.",
  sendingNow: "That one is sending right now. Try again in a moment.",
  // Why a shot that went did not land (it tries again by itself; Retry sends it now).
  noReach: "Couldn’t reach the Photo Desk.",
  failed: "Something went wrong. It tries again by itself.",
};

export const backoff = (tries) => BACKOFF_MS[Math.min(BACKOFF_MS.length - 1, Math.max(0, tries - 1))];

// ---------- the frame model ----------

export const two = (n) => String(n).padStart(2, "0");

// The dates that have frames, in order.
export function deskDates(frames) {
  return [...new Set((frames || []).map((f) => f.date))].sort();
}

// The days as the panel lists them, today first: the day `today` (or the
// next one with frames; after the last, the last), then the later ones, then
// the earlier ones going back.
export function dayOrder(dates, today) {
  if (!dates.length) return [];
  let at = dates.findIndex((d) => d >= today);
  if (at === -1) at = dates.length - 1;
  return [...dates.slice(at), ...dates.slice(0, at).reverse()];
}

// "01–04": the numbers of a day's frames.
export function frameSpan(frames) {
  const ns = frames.map((f) => f.n).sort((a, b) => a - b);
  if (!ns.length) return "";
  return ns.length === 1 ? two(ns[0]) : two(ns[0]) + "–" + two(ns[ns.length - 1]);
}

// A frame's shots: yours first, then by time.
export function shotsOn(photos, frame, me) {
  const on = (photos || []).filter((p) => p.frame === frame);
  const mine = on.filter((p) => p.by === me).sort(byAt);
  const rest = on.filter((p) => p.by !== me).sort(byAt);
  return mine.concat(rest);
}
const byAt = (a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);

// How many more shots `me` may add to a frame (waiting ones counted).
export function roomOn(photos, frame, me) {
  return Math.max(0, LIMITS.perFrame - (photos || []).filter((p) => p.frame === frame && p.by === me).length);
}

// Frames with at least one shot from anyone.
export function framesFilled(frames, photos) {
  const have = new Set((photos || []).map((p) => p.frame));
  return (frames || []).filter((f) => have.has(f.n)).length;
}

// ---------- windows, stars and the dump ----------

// "HH:MM" (or "H:MM") -> minutes past midnight, or null.
export function clockMin(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(typeof t === "string" ? t.trim() : "");
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

// Where a frame stands at nowDay ({ date, minutes }, js/plan.js tripNow):
// "other" not the frame's date (nor any date known); "any" its date, no
// window; "soon" before its from; "open" from <= minutes < to; "past" after.
export function frameState(f, nowDay) {
  if (!f || !nowDay || f.date !== nowDay.date) return "other";
  const from = clockMin(f.from);
  const to = clockMin(f.to);
  if (from === null || to === null || to <= from) return "any";
  const at = Number(nowDay.minutes);
  if (at < from) return "soon";
  if (at < to) return "open";
  return "past";
}

const isIn = (p) => !!p && (p.state === undefined || p.state === "in");
const byAtThenId = (a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const starsOn = (stars, n, id) => (stars || []).filter((s) => s && s.frame === n && s.id === id).length;

// The frame's lead shot (its cell everywhere), among the shots that are in:
// the owner's pick; else the most stars, ties by earliest at, then id. null
// when it has none. A star or pick on a shot that is not there is ignored.
export function leadShot(n, photos, stars, picks) {
  const live = (photos || []).filter((p) => isIn(p) && p.frame === n);
  if (!live.length) return null;
  const pick = (picks || []).find((p) => p && p.frame === n);
  if (pick) {
    const picked = live.find((p) => p.id === pick.id);
    if (picked) return picked;
  }
  const ranked = live.slice().sort((a, b) => starsOn(stars, n, b.id) - starsOn(stars, n, a.id) || byAtThenId(a, b));
  return ranked[0];
}

// The dump as it will post: { slides: [{ n, id }] (the 19, in frame order),
// grid: [{ n, date, id }] (the first nine daily frames), picked (the owner's
// picks on frames that are not daily), filled, final }. id null when empty.
// Until the owner has picked 19 the 19 are: frames with a lead shot, picked
// first, then by stars on the lead, then by how many people shot it, then
// by number; then unshot frames, lowest first. Daily frames never take one.
export function dumpOf(frames, photos, stars, picks) {
  const all = (frames || []).slice().sort((a, b) => a.n - b.n);
  const plain = all.filter((f) => !f.daily);
  const daily = all.filter((f) => f.daily);
  const room = LIMITS.dumpPicks;
  const rows = plain.map((f) => {
    const lead = leadShot(f.n, photos, stars, picks);
    const pick = (picks || []).find((p) => p && p.frame === f.n);
    const picked = !!lead && !!pick && lead.id === pick.id;
    const people = new Set((photos || []).filter((p) => isIn(p) && p.frame === f.n).map((p) => p.by)).size;
    return { f, lead, picked, stars: lead ? starsOn(stars, f.n, lead.id) : 0, people };
  });
  const picked = rows.filter((r) => r.picked).length;
  const shot = rows.filter((r) => r.lead).sort((a, b) => (b.picked - a.picked) || (b.stars - a.stars) || (b.people - a.people) || (a.f.n - b.f.n));
  const unshot = rows.filter((r) => !r.lead);
  const chosen = shot.concat(unshot).slice(0, room);
  const slides = chosen.sort((a, b) => a.f.n - b.f.n).map((r) => ({ n: r.f.n, id: r.lead ? r.lead.id : null }));
  const grid = daily.slice(0, 9).map((f) => {
    const lead = leadShot(f.n, photos, stars, picks);
    return { n: f.n, date: f.date, id: lead ? lead.id : null };
  });
  const gridFull = grid.length > 0 && grid.every((c) => c.id !== null);
  return {
    slides,
    grid,
    picked,
    filled: slides.filter((s) => s.id !== null).length + (gridFull ? 1 : 0),
    final: picked >= Math.min(room, plain.length),
  };
}

// A frame's line up to its first ". " (without the full stop); the whole line when there is none.
export function shortLine(line) {
  const s = typeof line === "string" ? line : "";
  const at = s.indexOf(". ");
  return at === -1 ? s : s.slice(0, at);
}

// The frame the Now card shows: { f, why } or null. `asked` (a frame number
// on the list) wins: "asked". Else among today's frames: an open one I have
// no shot on (soonest to, then lowest n), "open"; else an open one I have
// shot, "open"; else the soon one with the earliest from, "soon"; else an
// any-time one I have no shot on (lowest n), "any"; else null.
export function nowFrame(frames, photos, me, nowDay, asked) {
  const list = (frames || []).slice().sort((a, b) => a.n - b.n);
  if (asked !== undefined && asked !== null) {
    const f = list.find((x) => x.n === asked);
    if (f) return { f, why: "asked" };
  }
  const mine = (f) => (photos || []).some((p) => p && p.frame === f.n && p.by === me && p.state !== "refused");
  const today = list.filter((f) => nowDay && f.date === nowDay.date);
  const inState = (st) => today.filter((f) => frameState(f, nowDay) === st);
  const open = inState("open").sort((a, b) => clockMin(a.to) - clockMin(b.to) || a.n - b.n);
  const fresh = open.find((f) => !mine(f));
  if (fresh) return { f: fresh, why: "open" };
  if (open.length) return { f: open[0], why: "open" };
  const soon = inState("soon").sort((a, b) => clockMin(a.from) - clockMin(b.from) || a.n - b.n);
  if (soon.length) return { f: soon[0], why: "soon" };
  const any = inState("any").find((f) => !mine(f));
  if (any) return { f: any, why: "any" };
  return null;
}

// ---------- shrinking ----------

async function decodeInBrowser(blob) {
  if (typeof createImageBitmap === "function") {
    const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
    return { width: bmp.width, height: bmp.height, source: bmp, close: () => bmp.close && bmp.close() };
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight, source: img, close: () => {} };
  } finally {
    setTimeout(() => letGoUrls([url]), 0); // decoded (or refused): nothing is reading it now
  }
}

const browserDeps = {
  decode: decodeInBrowser,
  makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  },
  encode: (canvas, mime, q) => new Promise((resolve) => canvas.toBlob((b) => resolve(b || null), mime, q)),
};

export async function toBase64(blob) {
  const b = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}

async function isJpeg(blob) {
  try {
    const h = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
    return h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff;
  } catch {
    return false;
  }
}

// The largest JPEG of img inside maxW x maxH whose base64 is at most maxChars, or null.
async function fit(img, maxW, maxH, maxChars, qualities, deps) {
  let scale = Math.min(1, maxW / img.width, maxH / img.height);
  for (let round = 0; round < 10; round++) {
    const w = Math.max(1, Math.min(maxW, Math.round(img.width * scale)));
    const h = Math.max(1, Math.min(maxH, Math.round(img.height * scale)));
    const canvas = deps.makeCanvas(w, h);
    try {
      const ctx = canvas.getContext("2d");
      // A JPEG has no see-through parts: what was see-through is paper-white, not black.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img.source, 0, 0, w, h);
      for (const q of qualities) {
        const blob = await deps.encode(canvas, "image/jpeg", q);
        if (!blob) continue;
        // A phone that cannot make a JPEG makes nothing the desk can keep.
        if (!(await isJpeg(blob))) return null;
        if (4 * Math.ceil(blob.size / 3) <= maxChars) return { w, h, data: await toBase64(blob) };
      }
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
    scale *= 0.85;
    if (Math.max(w, h) < 64) break;
  }
  return null;
}

export async function shrinkPhoto(file, deps = browserDeps) {
  let img;
  try {
    img = await deps.decode(file);
  } catch {
    return null;
  }
  try {
    if (!img || !(img.width > 0 && img.height > 0)) return null;
    const main = await fit(img, LIMITS.maxW, LIMITS.maxH, LIMITS.maxChars, [0.82, 0.74, 0.66, 0.58], deps);
    if (!main) return null;
    const thumb = await fit(img, LIMITS.thumbSide, LIMITS.thumbSide, LIMITS.thumbChars, [0.6, 0.45], deps);
    if (!thumb) return null;
    return { w: main.w, h: main.h, data: main.data, thumb: thumb.data };
  } catch {
    return null;
  } finally {
    try {
      if (img && img.close) img.close();
    } catch {
      // nothing
    }
  }
}

// ---------- the desk ----------

// The stars, picks and quiet times of an answer or a kept index: [] each
// when missing (a backend or a kept index from before them).
const arr = (v) => (Array.isArray(v) ? v : []);
const marksOf = (d) => ({ stars: arr(d && d.stars), picks: arr(d && d.picks), quiet: arr(d && d.quiet) });

const asUrl = (b64) => (typeof b64 === "string" && b64 ? "data:image/jpeg;base64," + b64 : null);

export function createPhotoDesk({
  api,
  keep,
  getMe = () => null,
  // The trip's owner (its first person by order), a name or null: only the owner picks the dump.
  getOwner = () => null,
  isViewer = () => false,
  isOnline = () => true,
  isBusy = () => false,
  // The part of isBusy that always holds a shot: money, a tick, a load or a
  // check on its way. Background work (busy but not held) holds it at most
  // BACKGROUND_WAIT_MS. Default: everything busy holds (the old rule).
  isHeld = null,
  isVisible = () => true,
  // When the app last heard the backend (the store's checks), in ms or 0:
  // a request that got no answer counts as no signal until an answer since.
  lastContact = () => 0,
  // Whether the phone itself reports a connection: then no answer is the trip
  // sheet not answering, never "No signal" (js/format.js offWord).
  hasNetwork = () => false,
  now = () => Date.now(),
  onBadKey = () => {},
  locks = globalThis.navigator && globalThis.navigator.locks,
  shrink = shrinkPhoto,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (t) => clearTimeout(t),
} = {}) {
  let started = false;
  let stopped = false;
  let off = false;
  let asked = false; // a photos answer (or photo_off) came this visit
  let index = { mark: "", frames: [], photos: [], stars: [], picks: [], quiet: [], at: 0 };
  const out = new Map(); // id -> a shot not yet confirmed (as kept)
  const urls = new Map(); // id -> thumb data address
  let sending = null;
  let pumping = false;
  let pumpTimer = null;
  let wasOnline = null; // the signal as nudge last saw it
  let heldSince = 0; // when background work first held a due shot (0: not held now)
  let asking = null; // the photos request in flight
  // No signal, as the desk itself last met it (iPhone audit, Dec 12). A
  // phone that has just lost signal still says online for a few seconds;
  // the desk's own request that got no answer is the first to know.
  // answers: how many of its requests have answered this visit; lost: when
  // one last got none, { n: answers then, at: the time } or null.
  let answers = 0;
  let lost = null;
  let thumbing = false;
  const thumbWant = [];
  const subs = new Set();

  const tell = () => {
    for (const fn of [...subs]) {
      try {
        fn();
      } catch {
        // one view's trouble
      }
    }
  };
  const me = () => {
    try {
      return getMe() || null;
    } catch {
      return null;
    }
  };
  const viewer = () => {
    try {
      return isViewer() === true;
    } catch {
      return true;
    }
  };
  const safe = (f, fallback) => {
    try {
      return f();
    } catch {
      return fallback;
    }
  };

  function available() {
    return started && !stopped && !off && !viewer() && index.frames.length > 0;
  }

  // Whether the way in (the Photos key in the bottom bar) is shown: the frames
  // are known, or this visit hasn't asked yet (opening the desk asks). Once
  // this visit's answer says off or no frames, it hides until the next visit.
  function reachable() {
    return started && !stopped && !off && !viewer() && (index.frames.length > 0 || !asked);
  }

  const owner = () => {
    try {
      const o = getOwner();
      return typeof o === "string" && o.trim() ? o : null;
    } catch {
      return null;
    }
  };
  const nameKey = (n) => (typeof n === "string" ? n.trim().toLowerCase() : "");

  // Whether to say no signal: the phone says so, or a request got no answer
  // at `at` and nothing has answered since (the desk or the store's checks).
  // Never from a refusal or a server error: those are said as they are.
  function noSignal(l = lost) {
    if (!safe(isOnline, false)) return true;
    if (!l) return false;
    return answers === l.n && !(Number(safe(lastContact, 0)) > l.at);
  }
  const reach = () => safe(hasNetwork, false) === true;
  const sayOff = () => (reach() ? SAY.noAnswer : SAY.noSignal);
  const heard = () => {
    answers++;
  };
  const unheard = () => {
    lost = { n: answers, at: now() };
  };

  // What the view draws: the frames, every shot (the backend's, then this
  // person's own not yet confirmed) each with its state, the stars, the
  // owner's picks, the quiet times, and who the owner is.
  function model() {
    const boss = owner();
    const who = me();
    const isOwner = !!boss && !!who && nameKey(boss) === nameKey(who);
    if (!available()) return { on: false, frames: [], photos: [], stars: [], picks: [], quiet: [], me: who, owner: boss, isOwner };
    const known = new Set(index.photos.map((p) => p.id));
    const photos = index.photos.map((p) => ({ ...p, state: "in" }));
    for (const r of out.values()) {
      if (r.by !== who || known.has(r.id)) continue;
      const state = r.state === "refused" ? "refused" : sending === r.id ? "sending" : "waiting";
      // Why it waits: never "offline" while the phone is online (hotfix, Dec 12),
      // unless its own last try got no answer and nothing has answered since:
      // that is no signal too, said at once (iPhone audit, Dec 12).
      const why = state !== "waiting" ? "" : noSignal(r.lost || null) ? (reach() ? "noanswer" : "offline") : (r.tries || 0) > 0 ? "failed" : "queued";
      photos.push({ id: r.id, frame: r.frame, by: r.by, at: r.at, w: r.w, h: r.h, state, why, message: r.message || "", memory: !keep.lasting });
    }
    return { on: true, frames: index.frames.slice(), photos, stars: index.stars.slice(), picks: index.picks.slice(), quiet: index.quiet.slice(), me: who, owner: boss, isOwner };
  }

  async function start() {
    if (started || stopped || viewer()) return;
    started = true;
    try {
      await keep.ready;
      const kept = await keep.getMeta("index");
      if (kept && Array.isArray(kept.frames) && Array.isArray(kept.photos)) index = { mark: String(kept.mark || ""), frames: kept.frames, photos: kept.photos, ...marksOf(kept), at: Number(kept.at) || 0 };
      for (const r of await keep.outAll()) {
        // One the backend already has (its keep move failed last time): never sent again.
        if (r.state === "landed") {
          keep.dropOut(r.id).catch(() => false);
          continue;
        }
        out.set(r.id, { ...r, lost: null }); // a mark of the last visit's no answer means nothing now
        if (!urls.has(r.id) && r.thumb) urls.set(r.id, asUrl(r.thumb));
      }
    } catch {
      // the keep's trouble: it starts empty
    }
    tell();
    // Nothing is asked here: the index is asked for while the desk is open
    // (js/views/photodesk.js), and at most once in 3 hours at an open
    // (quietAsk, js/app.js). The pump sends only your waiting shots.
    pump();
  }

  // Money, a tick, a load or a check on its way (the pump's own rule): the
  // index is not asked beside it; it is asked again BUSY_LOOK_MS later.
  const held = () => (typeof isHeld === "function" ? safe(isHeld, true) : safe(isBusy, true));
  let askTimer = null;

  // Asks for the index (photos { mark }). One at a time; never offline; never
  // beside money, a tick or a load (review, Dec 12): then once more soon.
  function refresh() {
    if (!started || stopped || viewer()) return Promise.resolve();
    if (asking) return asking;
    if (!safe(isOnline, false)) return Promise.resolve();
    if (held()) {
      if (!askTimer)
        askTimer = setTimer(() => {
          askTimer = null;
          refresh();
        }, BUSY_LOOK_MS);
      return Promise.resolve();
    }
    const mine = (async () => {
      try {
        const r = await api("photos", { mark: index.mark });
        heard();
        const d = (r && r.data) || {};
        const wasOff = off;
        off = false;
        asked = true;
        if (d.same === true && d.mark === index.mark) index = { ...index, at: now() };
        else if (Array.isArray(d.frames) && Array.isArray(d.photos)) {
          index = { mark: String(d.mark || ""), frames: d.frames, photos: d.photos, ...marksOf(d), at: now() };
          // A confirmed shot another tab sent: no longer waiting here.
          for (const p of index.photos) {
            if (!out.has(p.id) || sending === p.id) continue;
            out.delete(p.id);
            keep.dropOut(p.id).catch(() => false);
          }
        }
        keep.putMeta("index", index).catch(() => {});
        if (wasOff) pump();
      } catch (err) {
        const code = err && err.code;
        if (code === "network") unheard();
        else heard();
        if (code === "photo_off") {
          off = true;
          asked = true;
        } else if (code === "bad_key") halt();
      } finally {
        tell();
      }
    })();
    asking = mine.finally(() => {
      asking = null;
    });
    return asking;
  }

  // The one ask outside the panel, at an open (js/app.js decides when).
  function quietAsk() {
    if (!started || stopped || viewer()) return null;
    if (!safe(isOnline, false) || !safe(isVisible, false) || safe(isBusy, true)) return null;
    if (index.at && now() - index.at < QUIET_ASK_MS) return null;
    return refresh();
  }

  function halt() {
    stopped = true;
    clearTimer(pumpTimer);
    pumpTimer = null;
    clearTimer(askTimer);
    askTimer = null;
    try {
      onBadKey();
    } catch {
      // the store's own handling runs on its next contact
    }
  }

  function canPump() {
    return started && !stopped && !off && !viewer() && safe(isOnline, false) && safe(isVisible, false) && !safe(isBusy, true);
  }

  // Busy, but only with background work, and it has held a due shot for
  // BACKGROUND_WAIT_MS: the shot goes beside it.
  function waitedEnough() {
    if (!started || stopped || off || viewer() || !safe(isOnline, false) || !safe(isVisible, false)) return false;
    if (typeof isHeld === "function" ? safe(isHeld, true) : true) {
      heldSince = 0;
      return false;
    }
    if (!heldSince) heldSince = now();
    return now() - heldSince >= BACKGROUND_WAIT_MS;
  }

  function later(ms) {
    clearTimer(pumpTimer);
    pumpTimer = setTimer(() => {
      pumpTimer = null;
      pump();
    }, Math.max(0, ms));
  }

  // The one pump: one shot in flight, oldest first, never beside the store's own traffic.
  async function pump() {
    if (pumping || stopped || !started) return;
    const who = me();
    const waiting = [...out.values()].filter((r) => r.by === who && r.state !== "refused").sort(byAt);
    if (!waiting.length) return;
    const t = now();
    const due = waiting.filter((r) => (r.next || 0) <= t);
    if (!canPump()) {
      // Offline or hidden: the online and visible events nudge it. Busy: look
      // again soon; background work alone holds a due shot only so long.
      const busyOnly = started && !stopped && !off && !viewer() && safe(isOnline, false) && safe(isVisible, false);
      if (!busyOnly) {
        heldSince = 0;
        return;
      }
      if (!due.length || !waitedEnough()) {
        later(due.length ? BUSY_LOOK_MS : Math.min(BUSY_LOOK_MS, Math.min(...waiting.map((r) => r.next || 0)) - t));
        return;
      }
    } else if (!due.length) {
      heldSince = 0;
      later(Math.min(...waiting.map((r) => r.next || 0)) - t);
      return;
    }
    heldSince = 0;
    pumping = true;
    let sent = false;
    try {
      sent = await withPumpLock(() => sendOne(due[0]));
    } finally {
      pumping = false;
    }
    if (stopped) return;
    if (sent === false) later(BUSY_LOOK_MS); // another tab holds the pump
    else later(0);
  }

  // Two open tabs never both send: a Web Lock when the browser has them.
  // Without, both may; the backend answers the first for both.
  async function withPumpLock(fn) {
    if (!locks || typeof locks.request !== "function") {
      await fn();
      return true;
    }
    let got = false;
    try {
      await locks.request("mat-photo-pump", { ifAvailable: true }, async (lock) => {
        if (!lock) return;
        got = true;
        await fn();
      });
    } catch {
      if (!got) {
        await fn();
        return true;
      }
    }
    return got;
  }

  // The backend has it: off the waiting list. If the keep can't move it to
  // the caches, it is only dropped; if that fails too it is marked landed,
  // so it is never sent again (the next index answer drops it).
  async function settleLanded(id) {
    out.delete(id);
    if (await keep.confirm(id).catch(() => false)) return;
    if (await keep.dropOut(id).catch(() => false)) return;
    await keep.updateOut(id, { state: "landed" }).catch(() => false);
  }

  async function sendOne(rec) {
    // Marked as sending before the keep is read again, so a Remove tapped
    // meanwhile is told it is on its way, never removed under the upload.
    sending = rec.id;
    // Read again from the keep: another tab may have confirmed or removed it.
    let kept = null;
    try {
      kept = keep.lasting ? await keep.getOut(rec.id) : out.get(rec.id);
    } catch {
      kept = null;
    }
    if (!kept || kept.state === "landed") {
      sending = null;
      if (kept) await settleLanded(kept.id);
      else out.delete(rec.id);
      tell();
      return;
    }
    tell();
    let patch = null;
    try {
      const r = await api("addPhoto", { photo: { id: kept.id, frame: kept.frame, w: kept.w, h: kept.h, data: kept.data, thumb: kept.thumb } }, { timeoutMs: UPLOAD_TIMEOUT_MS });
      heard();
      const photo = r && r.data && r.data.photo;
      // Into the index first, so the shot never leaves the desk while the
      // keep moves it (model() shows the index's copy, not the waiting one).
      if (photo && typeof photo.id === "string" && !index.photos.some((p) => p.id === photo.id)) {
        index = { ...index, mark: "", photos: index.photos.concat([{ id: photo.id, frame: photo.frame, by: photo.by, at: photo.at, w: photo.w, h: photo.h }]) };
        keep.putMeta("index", index).catch(() => {});
      }
      // Off the waiting list only now, in the keep's one transaction.
      await settleLanded(kept.id);
    } catch (err) {
      const code = err && err.code;
      if (code === "network") unheard();
      else heard();
      if (code === "bad_key") halt();
      else if (code === "photo_off") off = true; // stays waiting; the next photos answer opens it again
      else if (code === "bad_input" || code === "not_found") patch = { state: "refused", message: typeof err.message === "string" ? err.message : SAY.bad };
      else {
        // Kept, with why it did not land (the view shows it with Retry).
        const tries = (kept.tries || 0) + 1;
        const message = code === "network" ? SAY.noReach : typeof (err && err.message) === "string" && err.message ? err.message : SAY.failed;
        // lost: no answer at all, so it says Waiting for signal until something answers.
        patch = { state: "waiting", tries, next: now() + backoff(tries), message, lost: code === "network" ? lost : null };
      }
    } finally {
      sending = null;
    }
    if (patch) {
      const cur = out.get(rec.id);
      if (cur) out.set(rec.id, { ...cur, ...patch });
      await keep.updateOut(rec.id, patch).catch(() => false);
    }
    tell();
  }

  // Adds the picked files to a frame, as many as it still has room for.
  // -> { added, skipped, message } (message: what the page says, or "").
  async function add(frame, files) {
    const list = Array.from(files || []);
    if (!available()) return { added: 0, skipped: list.length, message: "" };
    const who = me();
    if (!who) return { added: 0, skipped: list.length, message: "" };
    if (!index.frames.some((f) => f.n === frame)) return { added: 0, skipped: list.length, message: "" };
    await keep.ready;
    if (!keep.lasting && !safe(isOnline, false)) return { added: 0, skipped: list.length, message: SAY.noKeep };
    const room = roomOn(model().photos, frame, who);
    const take = list.slice(0, room);
    let added = 0;
    let message = "";
    for (const file of take) {
      const shot = await shrink(file);
      if (!shot) {
        message = SAY.bad;
        continue;
      }
      const rec = { id: newId(), frame, by: who, at: new Date(now()).toISOString(), w: shot.w, h: shot.h, data: shot.data, thumb: shot.thumb, tries: 0, next: 0, state: "waiting", message: "" };
      const put = await keep.putOut(rec);
      if (!put || !put.ok) {
        message = put && put.why === "outFull" ? SAY.outFull : SAY.phoneFull;
        break;
      }
      out.set(rec.id, rec);
      urls.set(rec.id, asUrl(rec.thumb));
      added++;
      tell();
      pump();
    }
    return { added, skipped: list.length - take.length, message };
  }

  // A star (anyone, one shot a frame) or the owner's pick into the dump;
  // id "" clears it. Never queued: with no signal it says so and sends
  // nothing. -> { ok, message }.
  async function mark(frame, id, kind) {
    if (!available() || !me()) return { ok: false, message: "" };
    if (!safe(isOnline, false)) return { ok: false, message: sayOff() };
    try {
      await api("photoMark", { frame, id, kind });
    } catch (err) {
      const code = err && err.code;
      if (code === "bad_key") {
        halt();
        return { ok: false, message: "" };
      }
      if (code === "photo_off") {
        off = true;
        tell();
      }
      return { ok: false, message: code === "network" ? sayOff() : (err && err.message) || sayOff() };
    }
    const who = me();
    let { stars, picks } = index;
    if (kind === "star") {
      stars = stars.filter((x) => !(x.frame === frame && x.by === who));
      if (id) stars = stars.concat([{ frame, id, by: who }]).sort((a, b) => a.frame - b.frame || (a.by < b.by ? -1 : a.by > b.by ? 1 : 0));
    } else {
      picks = picks.filter((x) => x.frame !== frame);
      if (id) picks = picks.concat([{ frame, id }]).sort((a, b) => a.frame - b.frame);
    }
    index = { ...index, mark: "", stars, picks };
    keep.putMeta("index", index).catch(() => {});
    tell();
    refresh();
    return { ok: true, message: "" };
  }

  // Takes your own shot down: a waiting one off this phone (and off the
  // backend if it may have landed); a confirmed one off the desk.
  // -> { ok, message }.
  async function remove(id) {
    const who = me();
    const rec = out.get(id);
    if (rec) {
      if (rec.by !== who) return { ok: false, message: "" };
      if (sending === id) return { ok: false, message: SAY.sendingNow };
      await keep.dropOut(id);
      out.delete(id);
      urls.delete(id);
      tell();
      // A reply that never came may have hidden a landing: take it down there too (best effort).
      if (rec.tries > 0 && safe(isOnline, false)) api("removePhoto", { id }).catch(() => {});
      return { ok: true, message: "" };
    }
    const p = index.photos.find((x) => x.id === id);
    if (!p || p.by !== who) return { ok: false, message: "" };
    if (!safe(isOnline, false)) return { ok: false, message: sayOff() };
    try {
      await api("removePhoto", { id });
    } catch (err) {
      if (!(err && err.code === "not_found")) {
        if (err && err.code === "photo_off") off = true;
        tell();
        return { ok: false, message: err && err.code === "network" ? sayOff() : (err && err.message) || sayOff() };
      }
    }
    index = { ...index, mark: "", photos: index.photos.filter((x) => x.id !== id) };
    keep.putMeta("index", index).catch(() => {});
    keep.forget(id).catch(() => {});
    urls.delete(id);
    tell();
    return { ok: true, message: "" };
  }

  // A refused shot, or one that went and did not land: sent again now.
  async function retry(id) {
    const rec = out.get(id);
    if (!rec || !(rec.state === "refused" || (rec.state === "waiting" && (rec.tries || 0) > 0))) return;
    const patch = { state: "waiting", tries: 0, next: 0, message: "", lost: null };
    out.set(id, { ...rec, ...patch });
    await keep.updateOut(id, patch).catch(() => false);
    tell();
    pump();
  }

  // A thumb's data address, when this phone has it now (or null).
  const thumb = (id) => urls.get(id) || null;

  // Fetches thumbs this phone lacks: from the keep first, then the backend,
  // 8 at a time, one request at a time, only with signal and never beside the
  // store's own traffic. The view asks only while the panel is open.
  function loadThumbs(ids) {
    for (const id of ids || []) if (!urls.has(id) && !thumbWant.includes(id)) thumbWant.push(id);
    drainThumbs();
  }
  async function drainThumbs() {
    if (thumbing || !started || stopped) return;
    thumbing = true;
    try {
      while (thumbWant.length) {
        const batch = thumbWant.splice(0, LIMITS.thumbsPerCall);
        const ask = [];
        for (const id of batch) {
          const k = await keep.getThumb(id).catch(() => null);
          if (k) urls.set(id, asUrl(k));
          else ask.push(id);
        }
        if (ask.length) {
          if (!safe(isOnline, false) || safe(isBusy, true)) {
            // Asked again on the next draw (the view calls loadThumbs again).
            break;
          }
          try {
            const r = await api("photoThumbs", { ids: ask });
            const got = (r && r.data && r.data.thumbs) || {};
            for (const id of ask) {
              if (typeof got[id] !== "string") continue;
              urls.set(id, asUrl(got[id]));
              keep.putThumb(id, got[id]).catch(() => {});
            }
          } catch (err) {
            if (err && err.code === "bad_key") halt();
            break;
          }
        }
        tell();
      }
    } finally {
      thumbWant.length = 0;
      thumbing = false;
    }
  }

  // The full picture's data address: from this phone, else fetched (signal
  // needed). -> { url } or { url: null, message }.
  async function full(id) {
    const rec = out.get(id);
    if (rec && rec.data) return { url: asUrl(rec.data) };
    const k = await keep.getFull(id).catch(() => null);
    if (k) return { url: asUrl(k) };
    if (!safe(isOnline, false)) return { url: null, message: offWord({ hasNetwork: reach() }) + ". This one isn’t on this phone yet." };
    try {
      const r = await api("photo", { ids: [id] });
      const data = r && r.data && r.data.photos && r.data.photos[id];
      if (typeof data !== "string") return { url: null, message: "That photo isn’t there any more." };
      keep.putFull(id, data).catch(() => {});
      return { url: asUrl(data) };
    } catch (err) {
      if (err && err.code === "bad_key") halt();
      return { url: null, message: err && err.code === "network" ? offWord({ hasNetwork: reach() }) + ". This one isn’t on this phone yet." : (err && err.message) || sayOff() };
    }
  }

  // The online event or the page coming back: a shot waiting out its pause goes now (once).
  function nudge({ clearWait = false } = {}) {
    if (clearWait) {
      for (const [id, r] of out) if (r.state !== "refused" && (r.next || 0) > now()) out.set(id, { ...r, next: 0 });
    }
    // Signal came or went: a waiting shot's words follow (offline or not).
    const on = safe(isOnline, false) + "|" + reach();
    if (on !== wasOnline) {
      wasOnline = on;
      if (out.size) tell();
    }
    pump();
  }

  return {
    start,
    model,
    available,
    reachable,
    add,
    remove,
    retry,
    mark,
    thumb,
    loadThumbs,
    full,
    refresh,
    quietAsk,
    nudge,
    // No signal as far as the desk knows: the phone says so, or its last
    // request got no answer and nothing has answered since.
    noSignal: () => noSignal() && !reach(),
    // The same while the phone itself reports a connection: the trip sheet does not answer.
    noAnswer: () => noSignal() && reach(),
    // How long ago the index last answered (Infinity: never in this visit).
    indexAge: () => (index.at ? now() - index.at : Infinity),
    // Waiting shots kept only in memory (no IndexedDB): a reload would lose them.
    holdsInMemory: () => !keep.lasting && out.size > 0,
    started: () => started,
    onChange(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    stop() {
      stopped = true;
      clearTimer(pumpTimer);
      pumpTimer = null;
      clearTimer(askTimer);
      askTimer = null;
      tell();
    },
  };
}
