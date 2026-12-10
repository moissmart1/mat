/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Online check-in (#180 C): when the airline's check-in is open for a flight, the stub and the strip at the top
// of the phone say so. Pure but for createCheckin's storage: no DOM, no clock of its own (callers pass the instant).
//
// A flight is a stop with tkLater "boarding" (js/tickets.js isFlightStub: nothing is guessed from the title).
// Check-in is said to be open from 24 hours before boarding (stop.boards, else stop.time) until the airline's own
// online check-in close, in the day's own zone, so a flight out of Toronto counts in Toronto time. The close is
// minutes before the flight departs (stop.time), per airline, by the carrier code in the title ("NH1181", "GK 104",
// "UA804"); CLOSE_MIN below. A line saying "closed" when it is not would cost trust, so every number is the airline's
// own and an airline we do not know gets the later of the common closes (DEFAULT_CLOSE_MIN). When the only time is
// stop.boards, departure is taken as boards + 30 minutes. The words say "is open", never when it closes.
// A flight with no time at all: its own day and the day before.
// Sources (read 2026-12-10):
//   ANA (NH), Japan domestic: 20 minutes before departure (international 60). "Japan Domestic Flights 20 minutes before
//     departure" https://www.ana.co.jp/en/jp/guide/boarding-procedures/checkin/online-checkin/
//   Jetstar Japan (GK), Japan domestic: "online check-in opens 48 hours before your scheduled flight departs and closes
//     35 minutes before your scheduled flight departs" https://www.jetstar.com/jp/en/help/can-i-check-in-online
//     (GK international: two hours; this trip has none.)
//   United (UA), flights marked international: "Check in at least 60 minutes before departure"; domestic: 30 minutes
//     without bags, 45 with. Haneda and Dulles have no special limit. https://www.united.com/en/us/fly/travel/airport/airport-process.html
//     UA3453 (Dulles to Toronto) is operated by Republic as United Express and is international: 60.
//     A United title or detail saying "domestic" uses 30 (the later close); anything else is taken as international.
// "Checked in" is only this phone's own tick (mat.checkin, a list of stop ids, no backend, works with no signal).
//
// checkinWindow(stop, s) -> { from, to } in ms, or null (not a flight)
// checkinOpen(stop, s, nowMs, done) -> true inside the window while the stop is not in done
// openFlights(s, nowMs, done) -> this person's flights with check-in open, the soonest to board first. Theirs:
//   a flight with a ticket picture of their own or for everyone, or with no picture yet (still to come).
// stripWords(stop) -> the strip's words: "Check-in is open · Kumo Air 204 · airline app"
// readDone(storage), createCheckin(storage, store, now) -> { open(stop), mark(id), has(id), flights(), subscribe(fn) }

import { stopZone, instantOf, minutesOf, dayBefore } from "./plan.js";
import { whoseOf, isBooking } from "./tickets.js";

export const CHECKIN_KEY = "mat.checkin";
export const CHECKIN_MS = 24 * 3600000;
export const BOARDS_BEFORE_DEPARTURE_MS = 30 * 60000;
// Minutes before departure at which each airline's online check-in closes: { dom, intl }.
export const CLOSE_MIN = { NH: { dom: 20, intl: 60 }, GK: { dom: 35, intl: 120 }, UA: { dom: 30, intl: 60 } };
// NH and GK flights on this trip are Japan domestic, so they use dom; UA uses intl unless marked domestic.
const UA_DOMESTIC_RE = /\bdomestic\b/i;
export const DEFAULT_CLOSE_MIN = 30;

// The two-letter carrier code in the title: "NH1181 Toyama to New Chitose", "Jetstar GK 104", "UA804".
export function carrierOf(stop) {
  const t = stop && typeof stop.title === "string" ? stop.title : "";
  const m = /(?:^|[^A-Za-z0-9])([A-Z][A-Z0-9]|[0-9][A-Z])\s?\d{1,4}(?!\d)/.exec(t);
  return m ? m[1] : "";
}

// Minutes before departure at which this flight's check-in closes.
export function closeMinutes(stop) {
  const c = CLOSE_MIN[carrierOf(stop)];
  if (!c) return DEFAULT_CLOSE_MIN;
  if (carrierOf(stop) === "UA") return UA_DOMESTIC_RE.test((stop.title || "") + " " + (stop.detail || "")) ? c.dom : c.intl;
  return c.dom;
}
export const WORDS = { jp: "搭乗手続", open: "Online check-in is open", how: "Do it in the airline app. Your boarding pass comes there.", strip: "Check-in is open", app: "airline app" };

const list = (v) => (Array.isArray(v) ? v : []);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function checkinWindow(stop, s) {
  if (!stop || stop.deleted || stop.tkLater !== "boarding" || typeof stop.date !== "string" || !DATE_RE.test(stop.date)) return null;
  const day = list(s && s.days).concat(list(s && s.eves)).find((d) => d && d.date === stop.date);
  // A flight in its own zone (Stops.tz): its times are that zone's clock.
  const tz = stopZone(s && s.trip ? s.trip : {}, day, stop);
  const dep = minutesOf(stop.time);
  const brd = minutesOf(stop.boards);
  const m = brd !== null ? brd : dep;
  if (m !== null) {
    const anchor = instantOf(tz, stop.date, m);
    const depAt = dep !== null ? instantOf(tz, stop.date, dep) : anchor + BOARDS_BEFORE_DEPARTURE_MS;
    const to = depAt - closeMinutes(stop) * 60000;
    return { from: anchor - CHECKIN_MS, to };
  }
  return { from: instantOf(tz, dayBefore(stop.date), 0), to: instantOf(tz, stop.date, 24 * 60) };
}

export function checkinOpen(stop, s, nowMs, done = []) {
  const w = checkinWindow(stop, s);
  return !!w && !list(done).includes(stop.id) && nowMs >= w.from && nowMs < w.to;
}

export function openFlights(s, nowMs, done = []) {
  const names = list(s && s.people).map((p) => (p && typeof p.name === "string" ? p.name : "")).filter(Boolean);
  const out = [];
  for (const stop of list(s && s.stops)) {
    if (!stop || !checkinOpen(stop, s, nowMs, done)) continue;
    const pics = list(s.tickets).filter((t) => t && t.stop === stop.id && !t.gone && !isBooking(t));
    const w = whoseOf(stop, pics, s.me, names);
    if (w && w.kind === "none") continue;
    out.push({ stop, to: checkinWindow(stop, s).to });
  }
  return out.sort((a, b) => a.to - b.to).map((x) => x.stop);
}

export function stripWords(stop) {
  const title = stop && typeof stop.title === "string" ? stop.title.trim() : "";
  return { jp: WORDS.jp, text: [WORDS.strip, title, WORDS.app].filter(Boolean).join(" · "), title };
}

export function readDone(storage) {
  try {
    const raw = storage ? storage.getItem(CHECKIN_KEY) : null;
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

// The ticks of this phone, kept in storage and told to whoever listens. Ids of flights already boarded (or gone) are dropped when one is written.
export function createCheckin(storage, store, now = () => Date.now()) {
  let done = readDone(storage);
  const subs = new Set();
  const has = (id) => done.includes(id);
  return {
    has,
    open: (stop) => checkinOpen(stop, store.state, now(), done),
    flights: () => openFlights(store.state, now(), done),
    mark(id) {
      if (typeof id !== "string" || !id || has(id)) return;
      const s = store.state;
      const at = now();
      const live = list(s && s.stops).filter((x) => x && !x.deleted && x.tkLater === "boarding");
      const keep = done.filter((x) => live.some((st) => st.id === x && ((checkinWindow(st, s) || { to: 0 }).to > at)));
      done = keep.concat(id);
      try {
        if (storage) storage.setItem(CHECKIN_KEY, JSON.stringify(done));
      } catch {
        // private mode: the tick lasts until the app is closed
      }
      for (const f of subs) f();
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}
