/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The day logic for the Days screen. Pure: no DOM, no storage, no clock of
// its own (callers pass the instant). Every field of a stop, stay or day may
// be missing or blank, because a person can type into the Sheet by hand.

import { dateIn } from "./time.js";
import { bagKind } from "./bags.js";
import { jpyOf } from "./money.js";
import { metres, walkMinutes, distanceText, point } from "./geo.js";
// A cycle (tickets.js reads tripNow from here): both sides use the other only
// inside functions, never while the module loads. Keep it so: a top-level use
// of ticketMark here (or of anything from here at tickets.js's top level)
// would throw at load in one of the two load orders.
import { ticketMark } from "./tickets.js";

const str = (v) => (typeof v === "string" ? v.trim() : "");
const list = (v) => (Array.isArray(v) ? v : []);

// "14:05" -> 845; anything that is not HH:MM (24 h) -> null.
export function minutesOf(time) {
  const m = /^(\d{2}):(\d{2})$/.exec(typeof time === "string" ? time : "");
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h > 23 || min > 59 ? null : h * 60 + min;
}

// The wall-clock fields of an instant in a zone.
function wall(tz, nowMs) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(nowMs));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { y: get("year"), mo: get("month"), d: get("day"), h: get("hour") % 24, mi: get("minute"), s: get("second") };
}

// { date, minutes }: the zone's date and minutes past midnight at this instant.
export function nowIn(tz, nowMs) {
  const w = wall(tz, nowMs);
  return { date: dateIn(tz, nowMs), minutes: w.h * 60 + w.mi };
}

// The ms instant at which the zone's wall clock reads `date` + `minutes`.
export function instantOf(tz, date, minutes) {
  const [y, mo, d] = date.split("-").map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, 0, minutes);
  const offsetAt = (ms) => {
    const w = wall(tz, ms);
    return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000;
  };
  let guess = asUtc - offsetAt(asUtc);
  guess = asUtc - offsetAt(guess); // once more, in case the zone changed offset between the two
  return guess;
}

// `today`: the Days clock's date (tripNow), when the caller has it; else the trip zone's.
export function openDayIndex(trip, days, nowMs, today = dateIn(trip.tz, nowMs)) {
  const last = Math.max(0, days.length - 1);
  if (today < trip.start) return 0;
  if (today > trip.end) return last;
  const exact = days.findIndex((d) => d.date === today);
  if (exact >= 0) return exact;
  let found = 0;
  days.forEach((d, i) => { if (d.date < today) found = i; });
  return found;
}

export function dayState(date, today) {
  return date < today ? "used" : date === today ? "today" : "ahead";
}

const dayNumber = (date) => {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};

export function daysToGo(trip, nowMs, today = dateIn(trip.tz, nowMs)) {
  return Math.max(0, dayNumber(trip.start) - dayNumber(today));
}

// ---- a day that keeps its own clock (T1 現地時刻) ----
// A Days row may name its own time zone (Days.tz, typed in the Sheet). While
// such a day is in force, "today" and "now" are that place's. A trip with no
// such row reads exactly as nowIn(trip.tz) at every instant.

const HOME_TZ = "Asia/Tokyo";
const homeOf = (trip) => (trip && typeof trip.tz === "string" && trip.tz) || HOME_TZ;
const goodZones = new Map();
const realZone = (tz) => {
  if (!goodZones.has(tz)) {
    let ok = false;
    try {
      new Intl.DateTimeFormat("en-CA", { timeZone: tz });
      ok = true;
    } catch {
      ok = false;
    }
    goodZones.set(tz, ok);
  }
  return goodZones.get(tz);
};

// The zone a day's times are in: its own (Days.tz) when it names a real zone, else the trip's.
export function zoneOf(trip, row) {
  const own = row && typeof row.tz === "string" ? row.tz.trim() : "";
  return own && realZone(own) ? own : homeOf(trip);
}

// The eves, then the days: every loaded row with a date.
const rowsOf = (s) => list(s && s.eves).concat(list(s && s.days)).filter((d) => d && typeof d.date === "string" && DATE_RE.test(d.date));

// When a day in another zone is in force: { begins, ends } in ms, or null for
// a day in the trip's zone (or no row with that date). It begins at its own
// midnight. It ends at its own next midnight when the next date's row is in
// the same zone; otherwise NEXT_GRACE_MIN after its last timed stop, never
// before Japan's midnight ending that date (exactly then with no timed stop),
// never after its own next midnight.
// A day in the trip's zone has a span only when a stop in its own zone
// (Stops.tz, stopClocks) holds it past its midnight (the way home over the
// date line): from its midnight to NEXT_GRACE_MIN after its last timed stop,
// never into the next row's day. Without such a stop: null, as before.
export function daySpan(s, date) {
  const trip = s && s.trip;
  const home = homeOf(trip);
  const rows = rowsOf(s);
  const row = rows.find((d) => d.date === date);
  if (!row) return null;
  const zone = zoneOf(trip, row);
  const next = dayAfter(date);
  const begins = instantOf(zone, date, 0);
  const own = instantOf(zone, next, 0);
  const after = rows.find((d) => d.date === next);
  let last = null;
  for (const x of list(s.stops)) {
    if (!x || x.date !== date || x.deleted) continue;
    const m = stopMin(x);
    if (m !== null && (last === null || m > last)) last = m;
  }
  if (zone === home) {
    const held = last === null ? own : begins + (last + NEXT_GRACE_MIN) * 60000;
    const ends = Math.min(held, after ? instantOf(zoneOf(trip, after), next, 0) : Infinity);
    return ends > own ? { begins, ends } : null;
  }
  if (after && zoneOf(trip, after) === zone) return { begins, ends: own };
  const japan = instantOf(home, next, 0);
  const held = last === null ? japan : Math.max(japan, instantOf(zone, date, last) + NEXT_GRACE_MIN * 60000);
  return { begins, ends: Math.min(own, held) };
}

// { date, minutes, zone, local }: the day in force at this instant, and the
// minutes past midnight there. Inside a zoned row's span, that row's zone.
// Else, when Japan's date is a zoned row's date that has not begun yet, that
// row's zone (local: true). Else the trip's zone (local: false).
export function tripNow(s, nowMs) {
  const trip = s && s.trip;
  const home = homeOf(trip);
  const zoned = rowsOf(s).filter((d) => zoneOf(trip, d) !== home);
  for (const row of zoned) {
    const span = daySpan(s, row.date);
    if (span && nowMs >= span.begins && nowMs < span.ends) {
      const zone = zoneOf(trip, row);
      return { ...nowIn(zone, nowMs), zone, local: true };
    }
  }
  // A day in the trip's zone held past its midnight by a stop in its own
  // zone (daySpan): still that day, its minutes counted on past 1440, the
  // scale its stops' dayMin is on (stopClocks).
  for (const date of heldDates(s)) {
    const row = rowsOf(s).find((d) => d.date === date);
    if (!row || zoneOf(trip, row) !== home) continue;
    const span = daySpan(s, date);
    if (span && nowMs >= instantOf(home, dayAfter(date), 0) && nowMs >= span.begins && nowMs < span.ends) {
      return { date, minutes: Math.floor((nowMs - span.begins) / 60000), zone: home, local: false };
    }
  }
  if (zoned.length) {
    const japan = dateIn(home, nowMs);
    const row = zoned.find((d) => d.date === japan);
    const span = row ? daySpan(s, row.date) : null;
    if (span && nowMs < span.begins) {
      const zone = zoneOf(trip, row);
      return { ...nowIn(zone, nowMs), zone, local: true };
    }
  }
  return { ...nowIn(home, nowMs), zone: home, local: false };
}

// ---- a stop that keeps its own clock (Stops.tz) ----
// A stop may name its own zone (Stops.tz, typed in the Sheet): its time (and
// its boarding time) is that zone's clock. The way home crosses the date line:
// the last day runs on Japan's clock, but its landing and connection are on
// Eastern time, after Japan's midnight has passed. Such a stop is placed on
// its day's clock by its instant (dayMin: minutes from its day's midnight in
// the day's zone; past 1440 after that midnight), and every rule that orders
// stops or holds them against now reads stopMin. A trip with no such stop
// reads exactly as before.

// The zone a stop's time is in: its own (Stops.tz) when it names a real zone, else its day's.
export function stopZone(trip, row, stop) {
  const own = stop && typeof stop.tz === "string" ? stop.tz.trim() : "";
  return own && realZone(own) ? own : zoneOf(trip, row);
}

// The stops, each timed stop in a zone of its own other than its day's given
// dayMin (a copy); every other stop as it is (a stale dayMin taken off).
// rows: the Days rows, the eves too. js/store.js runs it on every change.
export function stopClocks(trip, rows, stops) {
  const all = list(rows);
  return list(stops).map((x) => {
    if (!x || typeof x !== "object") return x;
    const m = minutesOf(x.time);
    const row = typeof x.date === "string" && DATE_RE.test(x.date) ? all.find((d) => d && d.date === x.date) || null : undefined;
    const day = row === undefined ? null : zoneOf(trip, row);
    const own = row === undefined ? null : stopZone(trip, row, x);
    if (m === null || own === day) {
      if (!("dayMin" in x)) return x;
      const plain = { ...x };
      delete plain.dayMin;
      return plain;
    }
    return { ...x, dayMin: Math.round((instantOf(own, x.date, m) - instantOf(day, x.date, 0)) / 60000) };
  });
}

// A stop's minutes on its day's clock: its dayMin when it keeps its own clock, else its time; null with no time.
export const stopMin = (stop) => (stop && typeof stop.dayMin === "number" && Number.isFinite(stop.dayMin) ? stop.dayMin : minutesOf(stop && stop.time));

// The ms instant of a stop's time (its own zone's clock, else its day's), or null with no time or date.
export function stopInstant(s, stop) {
  const m = stopMin(stop);
  if (m === null || !stop || typeof stop.date !== "string" || !DATE_RE.test(stop.date)) return null;
  const row = rowsOf(s).find((d) => d.date === stop.date) || null;
  return instantOf(zoneOf(s && s.trip, row), stop.date, m);
}

// The dates a stop in its own zone may hold past their midnight.
const heldDates = (s) => [...new Set(list(s && s.stops).filter((x) => x && !x.deleted && typeof x.dayMin === "number" && x.dayMin + NEXT_GRACE_MIN > 1440).map((x) => x.date))];

// A stop's time on its own clock, from minutes on its day's clock (stopMin's scale).
const ownClock = (stop, n) => {
  const shift = (stopMin(stop) ?? 0) - (minutesOf(stop && stop.time) ?? 0);
  return clock(shift ? (((n - shift) % 1440) + 1440) % 1440 : n);
};

// The trip is over (#99): the Days clock's date (tripNow) is after the last
// day on the plan. No days on the plan: never.
export function tripOver(s, nowMs) {
  const end = list(s && s.days).map((d) => (d && typeof d.date === "string" ? d.date : "")).filter(Boolean).sort().pop() || "";
  return !!end && tripNow(s, nowMs).date > end;
}

export function stopsFor(stops, date) {
  const mine = stops.filter((s) => s.date === date && !s.deleted);
  const timed = mine.filter((s) => stopMin(s) !== null).sort((a, b) => stopMin(a) - stopMin(b));
  return timed.concat(mine.filter((s) => stopMin(s) === null));
}

// A stop that has started stays the day's next stop for this long (R38).
export const NEXT_GRACE_MIN = 30;

// Whole minutes to get to a stop, even from an old cache made before the
// backend rounded them; 0 when there are none.
const travelOf = (stop) => {
  const raw = Number(stop.travelMin);
  return isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
};

// The day's next stop: the first timed stop still to come, or one that has
// started and is still in its grace (R38): NEXT_GRACE_MIN minutes after its
// time, or until it is time to leave for the following timed stop, whichever
// comes first. `dayStops` in stopsFor order.
export function nextStopId(dayStops, minutes) {
  const timed = dayStops.filter((x) => stopMin(x) !== null);
  const s = timed.find((x, i) => {
    const m = stopMin(x);
    if (m > minutes) return true;
    const after = timed[i + 1];
    const leave = after ? stopMin(after) - travelOf(after) : Infinity;
    return minutes < Math.min(m + NEXT_GRACE_MIN, leave);
  });
  return s ? s.id : null;
}

// A timed stop whose time has gone, unless it is still the next stop (R38).
export function isPast(stop, minutes, nextId = null) {
  const m = stopMin(stop);
  return m !== null && m < minutes && stop.id !== nextId;
}

// The stop the group is out for (#152 C), on today's page: the next stop
// (nextId) when it starts within OUT_AHEAD_MIN minutes (or has started and is
// still next); else the stop under way: the last timed stop that has gone
// (isPast) while nothing later has started, for OUT_UNDER_WAY_MIN minutes
// from its time. One stop at most; the next one wins. model: the Days model,
// { state, minutes, nextId, stops } (stops in stopsFor order). outNow(stop,
// model): whether it is this stop.
export const OUT_AHEAD_MIN = 60;
export const OUT_UNDER_WAY_MIN = 180;
export function outId(model) {
  const m = model || {};
  if (m.state !== "today" || typeof m.minutes !== "number") return null;
  const timed = list(m.stops).filter((x) => x && !x.deleted && typeof x.id === "string" && stopMin(x) !== null);
  const next = m.nextId ? timed.find((x) => x.id === m.nextId) : null;
  if (next && stopMin(next) - m.minutes <= OUT_AHEAD_MIN) return next.id;
  const gone = timed.filter((x) => isPast(x, m.minutes, m.nextId));
  const last = gone[gone.length - 1];
  return last && m.minutes - stopMin(last) < OUT_UNDER_WAY_MIN ? last.id : null;
}
export const outNow = (stop, model) => !!stop && typeof stop.id === "string" && outId(model) === stop.id;

// Does a stop's title or detail read like a flight? Only a guess, used to leave a flight out of "Who paid?"
// (#181 C) and to ask the owner whether it should be marked Boarding pass (#180 C): the words flight, air,
// airline(s), airways, the plane sign, or a flight number (two capitals and two to four digits, as typed).
const FLIGHT_WORDS = /\b(flight|air(lines?|ways)?)\b|✈/i;
const FLIGHT_NUMBER = /\b[A-Z]{2}\s?\d{2,4}\b/;
export const looksLikeFlight = (stop) => {
  const text = [stop && stop.title, stop && stop.detail].filter((x) => typeof x === "string").join(" ");
  return FLIGHT_WORDS.test(text) || FLIGHT_NUMBER.test(text);
};

// "Who paid?" (#181 C): the one stop on today's ticket that has just passed and may have been paid for, or null.
// It is the last timed stop whose time has gone (isPast), and only when it carries nothing that was paid for
// before (ticket, booking or a ticket still to come: `held(stop)`), is not a flight, and nothing has been
// rung up for today since it began (`rungSince(instantMs)`). stops in stopsFor order.
const NOT_PAID = new Set(["collect", "leave"]);
export function paidAskId(stops, minutes, nextId, { held = () => false, rungSince = () => false, tz = "Asia/Tokyo" } = {}) {
  let last = null;
  for (const x of stops) if (!x.deleted && !NOT_PAID.has(bagKind(x)) && isPast(x, minutes, nextId) && (!last || stopMin(x) >= stopMin(last))) last = x;
  if (!last || held(last) || looksLikeFlight(last)) return null;
  return rungSince(instantOf(tz, last.date, stopMin(last))) ? null : last.id;
}

// One ask per row (#188 B): when the stop the group is out for (Lost?) is also
// the stop Who paid? would ask about, Lost? shows for the first ASK_SWAP_MIN
// minutes from the stop's time, then Who paid? takes its place and Lost? goes.
// sinceMin: minutes since the stop's time. Different stops: both kept.
export const ASK_SWAP_MIN = 60;
export function oneAsk({ out = null, paid = null, sinceMin = 0 } = {}) {
  if (!out || !paid || out !== paid) return { out, paid };
  return sinceMin < ASK_SWAP_MIN ? { out, paid: null } : { out: null, paid };
}

// A new open (issue #161): a ticket left held up stays up while its stop is
// today (the Days clock's date, tripNow) and starts within the next
// KEEP_TICKET_MIN minutes, or has started and is still the day's next stop
// (R38: people open MAT again at the gate). A stop with no time, on another
// day, gone or not on the plan: put away.
export const KEEP_TICKET_MIN = 60;
export function ticketStays(s, stopId, nowMs) {
  const stops = list(s && s.stops);
  const stop = stops.find((x) => x && x.id === stopId && !x.deleted);
  const m = stop ? stopMin(stop) : null;
  if (m === null) return false;
  const now = tripNow(s, nowMs);
  if (stop.date !== now.date) return false;
  if (m > now.minutes) return m - now.minutes <= KEEP_TICKET_MIN;
  return nextStopId(stopsFor(stops.filter(Boolean), now.date), now.minutes) === stop.id;
}

// A return to the app on another day of the trip than the one it went into
// the background on (issue #161): the Days clock's date at nowMs is a trip day
// (trip.start to trip.end, the fresh load's own rule) and is not wasDate.
export function newTripDay(s, wasDate, nowMs) {
  const trip = s && s.trip;
  if (!trip || !trip.start || typeof wasDate !== "string" || !wasDate) return false;
  const today = tripNow(s, nowMs).date;
  return today !== wasDate && today >= trip.start && !(trip.end && today > trip.end);
}

export const span = (n) => {
  if (n < 60) return n + " min";
  const h = Math.floor(n / 60);
  const r = n % 60;
  return r ? h + " h " + r + " min" : h + " h";
};
const clock = (n) => String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");

// A leave line on one line: "Leave by 13:50, in 38 min." -> "Leave by 13:50 ·
// in 38 min". "Next, in 12 min." -> "In 12 min" (where it stands already says next).
export function tidyLine(line) {
  const t = str(line).replace(/\.$/, "").replace(/[.,] /g, " · ").replace(/^Next · /, "");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function nextLine(stop, minutes) {
  const at = stopMin(stop);
  if (at === null) return "";
  // Started and still next (R38): no countdown.
  if (minutes >= at) return "Now.";
  const travel = travelOf(stop);
  if (travel > 0) {
    const leave = Math.max(0, at - travel);
    return minutes >= leave ? "Leave now." : "Leave by " + ownClock(stop, leave) + ", in " + span(leave - minutes) + ".";
  }
  return "Next, in " + span(at - minutes) + ".";
}

// The zone's word for people: its long generic name without " Time"
// ("Eastern"); failing that, the zone id's last part with spaces.
export function zoneWord(zone) {
  try {
    const part = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "longGeneric" }).formatToParts(new Date(0)).find((p) => p.type === "timeZoneName");
    const name = part ? part.value.replace(/ Time$/, "").trim() : "";
    if (name && !/^(GMT|UTC)/.test(name)) return name;
  } catch {
    // an engine without longGeneric: the id
  }
  return String(zone || "").split("/").pop().replace(/_/g, " ");
}

// The two clocks over a hotel desk on a day in its own zone:
// { local, japan, japanDate } (local and japan in minutes past midnight).
export function zoneClocks(s, nowMs, zone) {
  const home = homeOf(s && s.trip);
  const j = nowIn(home, nowMs);
  return { local: nowIn(zone, nowMs).minutes, japan: j.minutes, japanDate: j.date };
}

// The eve whose next day is `date` (the evening before it), or null.
export function eveBefore(eves, date) {
  return list(eves).find((e) => e && typeof e.date === "string" && DATE_RE.test(e.date) && dayAfter(e.date) === date) || null;
}

// ---- where you are (js/where.js gives the position; it never leaves the phone) ----

// Past this a straight line says nothing (you would take a train): the
// leave-by and the stops' distances fall back to today's lines.
export const NEAR_M = 3000;
// The stamp is pressed "in the place" within this of the day's coordinates.
export const PLACE_M = 15000;

// Leave by, from where you are: the next stop's 現在地 line and its leave
// line from the walking minutes, or null when today's line stands (no time,
// already started, no coordinates, no usable position, or over NEAR_M).
// `here`: a usable position (js/where.js current()), or null.
// -> { dist: "1.2 km · 20 min on foot", lead, late }
export function hereLine(stop, minutes, here) {
  const at = stop ? stopMin(stop) : null;
  if (at === null || !here || minutes >= at) return null;
  const m = metres(here, stop);
  if (!Number.isFinite(m) || m > NEAR_M) return null;
  const walk = walkMinutes(m);
  const spare = at - walk - minutes;
  const dist = distanceText(m) + " · " + walk + " min on foot";
  if (spare > 5) return { dist, lead: "Leave by " + ownClock(stop, at - walk) + ", in " + span(spare) + ".", late: false };
  if (spare > 0) return { dist, lead: "Leave now. " + spare + " min to spare.", late: false };
  if (spare === 0) return { dist, lead: "Leave now.", late: false };
  return { dist, lead: "About " + span(-spare) + " late. Leave now.", late: true };
}

// A loose day: each stop still to come with no time and coordinates within
// NEAR_M gets its distance; the nearest is tagged 近い when two or more have
// one. The order never changes. -> { [id]: { dist, near } }
export function nearStops(dayStops, here) {
  const out = {};
  if (!here) return out;
  let best = null;
  for (const s of dayStops || []) {
    if (!s || s.deleted || minutesOf(s.time) !== null) continue;
    const m = metres(here, s);
    if (!Number.isFinite(m) || m > NEAR_M) continue;
    out[s.id] = { dist: distanceText(m) + " · " + walkMinutes(m) + " min on foot", near: false, m };
    if (!best || m < out[best].m) best = s.id;
  }
  const ids = Object.keys(out);
  if (ids.length > 1) out[best].near = true;
  for (const id of ids) delete out[id].m;
  return out;
}

// Past this the card says nothing of how far (another city, another day's stay).
export const STAY_FAR_M = 50000;

// "2.4 km from here" for the stay card, or "".
export function stayDistance(stay, here) {
  if (!here || !stay) return "";
  const m = metres(here, stay);
  return Number.isFinite(m) && m <= STAY_FAR_M ? distanceText(m) + " from here" : "";
}

// Whether a stamp for this day is pressed in the place: a usable position
// within PLACE_M of the day's coordinates.
export function inPlace(day, here) {
  if (!here || !day) return false;
  const m = metres(here, day);
  return Number.isFinite(m) && m <= PLACE_M;
}

export function stayFor(stays, date) {
  let best = null;
  for (const s of stays) {
    if (s.deleted || !s.firstNight || !s.lastNight) continue;
    if (s.firstNight <= date && date <= s.lastNight && (!best || s.firstNight < best.firstNight)) best = s;
  }
  return best;
}

// The stay a night begins at a new place: tonight's stay (stayFor) when last
// night's is a different one, or there was none (the first stay, a hotel
// change; the night before may be the eve's). Two rows with the same name are
// one stay (a second booking at the same hotel). null otherwise. One rule for
// the stamp pop-up's quiet hour (js/stamppop.js) and the door (staywords.js).
export function arrivalStay(s, date) {
  const stays = list(s && s.stays).filter(Boolean);
  const tonight = stayFor(stays, date);
  if (!tonight) return null;
  const last = stayFor(stays, dayBefore(date));
  const name = (x) => (x && typeof x.name === "string" ? x.name.trim().toLowerCase() : "");
  return !last || (last !== tonight && (!name(last) || name(last) !== name(tonight))) ? tonight : null;
}

// The night ends at 04:00 in the trip's zone (R37).
export const NIGHT_ENDS_MIN = 240;

// The stay a ticket shows: the night's stay (stayFor), except on today's
// ticket before NIGHT_ENDS_MIN, when it is the stay of the night just begun
// (last night's) if there is one and it differs from tonight's (R37).
// `today` and `minutes`: the Days clock in the trip's zone.
export function stayShownFor(stays, date, { today, minutes } = {}) {
  const tonight = stayFor(stays, date);
  if (date !== today || !(minutes < NIGHT_ENDS_MIN)) return tonight;
  const last = stayFor(stays, dayBefore(date));
  return last && last !== tonight ? last : tonight;
}

// Which night of a stay is in force (S2 鍵札): { total, n, state }. total:
// the nights from firstNight to lastNight. The night in force is today's, or
// the day before's until NIGHT_ENDS_MIN (the night just begun). state is
// "before" (n 0), "on" (n 1 to total) or "after" (n = total).
export function nightOf(stay, { today, minutes } = {}) {
  const first = str(stay && stay.firstNight);
  const last = str(stay && stay.lastNight);
  if (!DATE_RE.test(first) || !DATE_RE.test(last) || last < first) return { total: 0, n: 0, state: "before" };
  const total = dayNumber(last) - dayNumber(first) + 1;
  const night = typeof today === "string" && DATE_RE.test(today) ? (minutes < NIGHT_ENDS_MIN ? dayBefore(today) : today) : "";
  if (!night || night < first) return { total, n: 0, state: "before" };
  if (night > last) return { total, n: total, state: "after" };
  return { total, n: dayNumber(night) - dayNumber(first) + 1, state: "on" };
}

// A stay's dates in short, from the first night to the morning after the
// last: "Dec 10 to 13", "Dec 30 to Jan 2". "" when its nights are not dates.
export function staySpan(stay) {
  const first = str(stay && stay.firstNight);
  const last = str(stay && stay.lastNight);
  if (!DATE_RE.test(first) || !DATE_RE.test(last)) return "";
  const [, m1, d1] = first.split("-").map(Number);
  const [, m2, d2] = dayAfter(last).split("-").map(Number);
  return SHORT_MON[m1 - 1] + " " + d1 + " to " + (m1 === m2 ? "" : SHORT_MON[m2 - 1] + " ") + d2;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHORT_MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayAfter = (date) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};

export function safeHref(v) {
  return typeof v === "string" && /^https?:\/\/\S+$/i.test(v) ? v : "";
}

// A place that is text (not a link), else "".
const placeText = (v) => (safeHref(v) ? "" : str(v));

export const dayBefore = (date) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};

// Directions from here: Google Maps with no starting point, so Maps starts
// from wherever the phone is (MAT never sees that position). By train and
// bus. A place that is a link is opened as it is; else a saved pin, else the
// place or title as text.
export function mapsUrl(stop) {
  const link = safeHref(stop.place);
  if (link) return link;
  // A saved pin names the exact spot (a chain or a plain title would not).
  const pin = point(stop);
  if (pin) return "https://www.google.com/maps/dir/?api=1&travelmode=transit&destination=" + pin.lat + "," + pin.lng;
  const dest = str(stop.place) || str(stop.title);
  if (!dest) return "";
  return "https://www.google.com/maps/dir/?api=1&travelmode=transit&destination=" + encodeURIComponent(dest);
}

// A look-only link's map key (issue 103): the place on a map, never
// directions from the phone. A place that is a link as it is; else the saved
// pin; else the place or title as text; else "" (no key).
export function viewMapsUrl(stop) {
  const link = safeHref(stop.place);
  if (link) return link;
  const pin = point(stop);
  if (pin) return "https://www.google.com/maps/search/?api=1&query=" + pin.lat + "," + pin.lng;
  const q = str(stop.place) || str(stop.title);
  return q ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q) : "";
}

export function stayMapsUrl(stay) {
  const link = safeHref(stay.place);
  if (link) return link;
  const q = str(stay.place) || str(stay.addressJp) || str(stay.name);
  return q ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q) : "";
}

export function inkFor(hex) {
  if (typeof hex !== "string" || !/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
  const lin = (i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * lin(1) + 0.7152 * lin(3) + 0.0722 * lin(5);
  return lum > 0.4 ? "#15120F" : "#FFFFFF";
}

export function header(day) {
  const d = day || {};
  const jp = str(d.lineJp);
  const en = str(d.lineEn);
  const ink = inkFor(d.lineColour);
  const fromJp = str(d.fromJp), fromEn = str(d.fromEn), toJp = str(d.toJp), toEn = str(d.toEn);
  return {
    line: jp || en ? { jp, en } : null,
    colour: ink ? d.lineColour : null,
    ink,
    route: (fromJp || fromEn) && (toJp || toEn) ? { fromJp, fromEn, toJp, toEn } : null,
    city: str(d.city),
    title: str(d.title),
  };
}

// ---------- the day's main thing (#102, All days) ----------

// A stop that is getting somewhere, a meal, a check-in or filler (sleeping
// in, packing), by whole words in its title, in any case and with their
// plurals; or a route ("A → B", "A -> B"); or a flight or train code in
// capitals ("ZZ804", "ZZ 8"). Never the day's main thing (#102, review I1:
// on the real trip the brief's first list led most days with travel).
const NOT_MAIN_RE = new RegExp("\\b(?:" + [
  "trains?", "flights?", "fly", "flies", "bus(?:es)?", "shuttles?", "tax(?:i|is|ies)", "ferry", "ferries", "transfers?", "drives?",
  "airports?", "stations?", "jr", "shinkansen", "rapid", "ubers?", "lands?", "landing", "landed", "leave", "leaving",
  "arrive[sd]?", "arriving", "departs?", "departing", "check[- ]?ins?", "check[- ]?outs?", "sleep(?:ing)? in", "free mornings?",
  "pack", "packing", "early nights?", "breakfasts?", "brunch(?:es)?", "lunch(?:es)?", "dinners?", "suppers?", "meals?", "ramen", "coffees?",
].join("|") + ")\\b", "i");
const ROUTE_RE = /\u2192|->/;
const CODE_RE = /\b[A-Z]{2} ?\d{1,4}\b/;
const notMain = (title) => NOT_MAIN_RE.test(title) || ROUTE_RE.test(title) || CODE_RE.test(title);

// The day's main stop, from that day's stops (stops; tickets: the trip's
// ticket pictures): of the live, titled stops that are not travel, a meal or
// a check-in or filler (notMain), the earliest with a ticket or booking
// (ticketMark) or a fixed time; else the earliest with a time; else the
// first. null: none left. Travel is left out before tickets are looked at,
// so a ticketed train never beats a sight.
export function mainStop(stops, tickets) {
  const left = list(stops).filter((s) => s && !s.deleted && str(s.title) && !notMain(s.title));
  const timed = left.filter((s) => stopMin(s) !== null).sort((a, b) => stopMin(a) - stopMin(b));
  const ordered = timed.concat(left.filter((s) => stopMin(s) === null));
  const all = () => true;
  return ordered.find((s) => s.fixed === true || ticketMark(s, tickets, all)) || timed[0] || ordered[0] || null;
}

// What All days leads a day's row with: { text, time, from }. from "sheet":
// the owner's own line (Days.main); "stop": the main stop of the day (time its HH:MM,
// or ""); "title": the day's title; "": nothing, text "".
export function dayMain(day, stops, tickets) {
  const d = day || {};
  const own = str(d.main);
  if (own) return { text: own, time: "", from: "sheet" };
  const date = typeof d.date === "string" ? d.date : "";
  const pick = date ? mainStop(list(stops).filter((s) => s && s.date === date), tickets) : null;
  if (pick) return { text: str(pick.title), time: minutesOf(pick.time) === null ? "" : pick.time, from: "stop" };
  const title = str(d.title);
  if (title) return { text: title, time: "", from: "title" };
  return { text: "", time: "", from: "" };
}

export function dayTotalYen(expenses, date) {
  let sum = 0;
  for (const e of expenses) {
    if (e.day !== date || e.deleted) continue;
    const v = jpyOf(e);
    if (Number.isFinite(v)) sum += v;
  }
  return sum;
}

export function gateDate(date) {
  return date.slice(5).replace("-", ".");
}

export function issueLine(date, dayNumber, mark) {
  return date.replace(/-/g, ".") + " " + mark + "発行 " + String(dayNumber).padStart(5, "0") + "-01";
}

// A stop's stub is used (#169 B): the trip clock is 2 hours or more past the
// stop's date and time, in the zone of its day. A stop with no time counts as
// used from the next day; a stop with no date is never used.
export const STUB_USED_AFTER_MIN = 120;
export function stubUsed(s, stop, nowMs) {
  const date = stop && typeof stop.date === "string" && DATE_RE.test(stop.date) ? stop.date : "";
  if (!date) return false;
  const at = stopInstant(s, stop);
  if (at === null) return date < tripNow(s, nowMs).date;
  return nowMs - at >= STUB_USED_AFTER_MIN * 60000;
}
