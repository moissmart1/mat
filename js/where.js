/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Where the phone is, for leave-by times, distances and the stamp's 現地.
//
// A position never leaves the phone: it is kept in this module's memory only,
// never in the store, localStorage, a request or a log line. What is kept in
// localStorage (mat.where) is the choice alone: "on", "off", "refused" or
// "notnow" (nothing yet: "unset"), with two small marks beside it (#138):
// mat.whereDay, the date Not now was tapped, and mat.whereOff "you" when the
// Off is the person's own, from You.
//
// createWhere({ storage, geolocation, permissions, now, doc, every, stopEvery, later }) ->
//   { state(), supported(), ask(), turnOff(), decline(date), declinedOn(), reset(),
//     current(), subscribe(fn), why(), start() }
// - state(): "unset", "on", "off", "refused" or "notnow". A phone with no
//   geolocation is always "off" (supported() false).
// - "off" is Location Off chosen in You (turnOff): it stays off for good
//   (#109). "notnow" is Not now on the Days question (decline): only declined
//   in MAT, on the day it was tapped (declinedOn(), "YYYY-MM-DD"), so it is
//   asked again on a later day (askDue). An "off" stored without the You mark
//   (plainOff) is from before #138, when Off in You and Not now both wrote a
//   plain "off" and nothing tells them apart: it reads as "off", so the Days
//   question never comes back (#109 holds for everyone who chose Off); only
//   the Compass offers its one-tap Use my location for it (fix round 1, I1 (c)).
// - ask(): only from a tap (Use it, or the You row): the phone's own prompt
//   comes with the first request. The choice is "on" at once; the phone's no
//   makes it "refused", quietly, and nothing is asked again until a person
//   taps to turn it on.
// - current(): { lat, lng, at, accuracy } when the last position is usable
//   (js/geo.js usable: at most 3 minutes old, 300 m or better), else null.
//   Nothing ever waits for it.
// - The phone is asked only while the app is on screen and the choice is on,
//   at most once every 2 minutes, with getCurrentPosition (never
//   watchPosition): coarse, a position up to 2 minutes old is fine, 8 seconds.
//   A request the phone never answers (a suspended page) is given up after
//   STUCK_MS, so it cannot block asking for the rest of the visit.
// - subscribe(fn): fn() when the choice or the position changes.
// - why(): the phone's own answer to the last refused request, { code,
//   message } (message cut to 80 characters), or null. Memory only, like a
//   position: never stored, sent or logged. Cleared by a position that comes
//   while on, and by turning it off. Only code 1 (permission denied) makes
//   the choice "refused".
// - turnOff(): the person's own Off. Answers still on their way (a position,
//   a refusal, what Settings says) are ignored from then on, even if Location
//   is turned on again before they come: none of them can change the choice,
//   keep a position or start another request (mat#109; Chicago's fix, chi#12).
//   An Off saved by another open tab of the app counts the same: the stored
//   choice is looked at again on coming back on screen, before each request
//   and before an answer is taken, and a stored "off" this tab did not write
//   is followed (never overwritten with "refused" or "on"). It writes the You
//   mark with it (mat.whereOff), so the Compass never takes it for a plain off.
// - decline(date): Not now on the Days question (#138): "notnow" on that
//   date, nothing turned off; ask() (Use it, You's row, the Compass's Use my
//   location) turns it on as from unset.
// - reset(): the trip was taken off this phone (Forget this phone, a refused
//   link): the choice goes back to "unset" in memory (nothing is written),
//   answers still on their way are ignored, and the phone is not asked until
//   ask() is called again (Chicago's reset(), chi#12).

import { usable } from "./geo.js";

const KEY = "mat.where";
export const DAY_KEY = "mat.whereDay";
export const OFF_KEY = "mat.whereOff";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// The choice as storage holds it (#138): "on", "off" (You's Off, and the
// plain "off" from before #138), "refused", "notnow" (Not now) or "unset".
export function readChoice(storage) {
  try {
    const v = storage && storage.getItem(KEY);
    return v === "on" || v === "off" || v === "refused" || v === "notnow" ? v : "unset";
  } catch {
    return "unset";
  }
}

// An "off" stored before #138, without the You mark: Off in You or the old
// Not now, which nothing tells apart. Read as "off"; the Compass alone offers
// Use my location for it.
export function plainOff(storage) {
  try {
    return !!storage && storage.getItem(KEY) === "off" && storage.getItem(OFF_KEY) !== "you";
  } catch {
    return false;
  }
}

// The date Not now was tapped, or "" (none kept: before any day).
export function readDeclined(storage) {
  try {
    const d = storage && storage.getItem(DAY_KEY);
    return typeof d === "string" && DATE_RE.test(d) ? d : "";
  } catch {
    return "";
  }
}

// Whether the Days question is due (#138): never asked yet, or Not now on a
// day before today (today: the Days clock's date). Never on the day of the
// Not now, never after You's Off, a yes or the phone's no.
export function askDue(state, declinedOn, today) {
  if (state === "unset") return true;
  if (state !== "notnow") return false;
  return typeof today === "string" && DATE_RE.test(today) && String(declinedOn || "") < today;
}
export const ASK_GAP_MS = 2 * 60 * 1000;
export const OPTIONS = { enableHighAccuracy: false, maximumAge: 120000, timeout: 8000 };
export const STUCK_MS = 15000;
const DENIED = 1;

export function createWhere({ storage, geolocation, permissions, now = () => Date.now(), doc = globalThis.document, every = (f, ms) => setInterval(f, ms), stopEvery = (h) => clearInterval(h), later = (f, ms) => setTimeout(f, ms) } = {}) {
  const geo = geolocation && typeof geolocation.getCurrentPosition === "function" ? geolocation : null;
  const fns = [];
  let pos = null; // { lat, lng, at, accuracy }: memory only
  let lastAsk = -Infinity;
  let asking = false;
  let askNo = 0; // which request `asking` is about
  let session = 0; // bumped by turnOff: answers to anything asked before it are ignored
  let timer = null;
  let reason = null; // { code, message } of the last refusal: memory only

  const read = () => readChoice(storage);
  let choice = read();
  let seen = choice; // what storage held when this tab last read or wrote it
  let declined = choice === "notnow" ? readDeclined(storage) : "";
  const drop = (k) => {
    try {
      if (storage && typeof storage.removeItem === "function") storage.removeItem(k);
    } catch {
      // nothing more can be done for it
    }
  };
  // marks: { day } with "notnow", { you } with "off". The marks go first, so
  // another tab that reads the choice reads it with its mark.
  const write = (v, { day = "", you = false } = {}) => {
    choice = v;
    declined = v === "notnow" ? day : "";
    try {
      if (storage) {
        if (v === "notnow" && day) storage.setItem(DAY_KEY, day);
        else drop(DAY_KEY);
        if (v === "off" && you) storage.setItem(OFF_KEY, "you");
        else if (v !== "off") drop(OFF_KEY);
        storage.setItem(KEY, v);
        seen = v;
      }
    } catch {
      // kept for this visit only
    }
  };
  const tell = () => {
    for (const f of fns) {
      try {
        f();
      } catch {
        // one view's fault is not another's
      }
    }
  };
  const visible = () => !doc || doc.visibilityState !== "hidden";

  // Another open tab turned it off (the choice is shared through storage):
  // that Off is the person's own, as if turnOff() had been called here, but
  // nothing is written. True when it was followed (the caller tells).
  function offElsewhere() {
    const v = read();
    if (v !== "off" || v === seen) return false;
    seen = v;
    if (choice === "off") return false;
    session++;
    asking = false;
    choice = "off";
    declined = "";
    pos = null;
    reason = null;
    if (timer) stopEvery(timer);
    timer = null;
    return true;
  }

  function request(force = false) {
    if (!geo) return;
    if (offElsewhere()) {
      tell();
      return;
    }
    if (choice !== "on" || asking || !visible()) return;
    if (!force && now() - lastAsk < ASK_GAP_MS) return;
    lastAsk = now();
    asking = true;
    const trip = session;
    const mine = ++askNo;
    const done = () => {
      if (askNo === mine) asking = false;
    };
    later(done, STUCK_MS);
    try {
      geo.getCurrentPosition(
        (p) => {
          done();
          if (offElsewhere()) return tell();
          const c = p && p.coords;
          if (trip !== session || !c || choice !== "on") return;
          const t = Number(p.timestamp);
          pos = { lat: Number(c.latitude), lng: Number(c.longitude), at: Number.isFinite(t) ? t : now(), accuracy: Number(c.accuracy) };
          reason = null;
          tell();
        },
        (e) => {
          done();
          if (offElsewhere()) return tell();
          if (trip === session && choice === "on" && e && e.code === DENIED) {
            pos = null;
            reason = { code: DENIED, message: typeof e.message === "string" ? e.message.slice(0, 80) : "" };
            write("refused");
            tell();
          }
        },
        OPTIONS,
      );
    } catch {
      done();
    }
  }

  // Only while the app is on screen.
  function tick() {
    if (timer) stopEvery(timer);
    timer = null;
    if (choice !== "on" || !visible()) return;
    request();
    if (choice !== "on") return; // followed another tab's Off
    timer = every(() => request(), ASK_GAP_MS);
  }

  // A phone that already says yes or no (Settings changed since): the choice
  // follows it without asking.
  function checkPermission() {
    if (!geo || !permissions || typeof permissions.query !== "function") return;
    try {
      const trip = session;
      Promise.resolve(permissions.query({ name: "geolocation" })).then((st) => {
        if (trip !== session) return;
        if (offElsewhere()) return tell();
        const s = st && st.state;
        if (s === "denied" && choice === "on") {
          pos = null;
          write("refused");
          tick();
          tell();
        } else if (s === "granted" && choice === "refused") {
          write("on");
          tick();
          tell();
        }
      }, () => {});
    } catch {
      // not known here
    }
  }

  // Back on screen: ask again if due, and when the phone said no, look once
  // more at what Settings says now (someone may have turned it on there).
  // Only the permission is read: a "granted" turns it on; anything else
  // leaves it refused, and the phone's own prompt never comes up by itself.
  function onShown() {
    if (visible() && offElsewhere()) tell();
    if (choice === "refused" && visible()) checkPermission();
    tick();
  }

  function start() {
    if (doc) doc.addEventListener("visibilitychange", onShown);
    checkPermission();
    tick();
  }

  return {
    supported: () => !!geo,
    state: () => (geo ? choice : "off"),
    ask() {
      if (!geo) return;
      write("on");
      tell();
      request(true);
      tick();
    },
    turnOff() {
      session++;
      asking = false; // the withdrawn request no longer blocks a later tap
      write("off", { you: true });
      pos = null;
      reason = null;
      tick();
      tell();
    },
    // Not now on the Days question (#138): declined in MAT on `date` (the Days
    // clock's), not turned off. Nothing was being asked of the phone.
    decline(date) {
      if (!geo) return;
      session++;
      asking = false;
      write("notnow", { day: typeof date === "string" && DATE_RE.test(date) ? date : "" });
      pos = null;
      reason = null;
      tick();
      tell();
    },
    declinedOn: () => (geo && choice === "notnow" ? declined : ""),
    reset() {
      session++;
      asking = false;
      choice = "unset";
      declined = "";
      pos = null;
      reason = null;
      lastAsk = -Infinity;
      tick();
      tell();
    },
    current() {
      return geo && choice === "on" && usable(pos, now()) ? { ...pos } : null;
    },
    subscribe(f) {
      fns.push(f);
    },
    why: () => (reason ? { ...reason } : null),
    start,
  };
}
