/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The strip at the top of Days (#98 C, #99 A; it took the departure board's
// place): two clocks under one glass, tonight's hotel on a paper key that
// opens the compass, and after the last day the message that the trip is
// over. Pure: no DOM, no storage, no clock of its own
// (callers pass the instant). Home is Toronto (js/todos.js HOME_TZ).
//
// clocksFor(state, nowMs) -> null | { first, second, say, aria }
//   a clock: { small: "東京 Tokyo · Sat", big: "08:20", home }
//   say: { l1: "Japan is", l2: "14 h ahead" } before the trip, else null
// - on the trip: first is here (the Days clock's zone, js/plan.js tripNow),
//   second is home; no line beside them (the owner, 2026-11-30: the key takes its room).
// - before the trip: first is home, second the trip's zone; say "Japan is"
//   "14 h ahead" (half hours "9.5 h").
// - a day on home's offset during the trip (the evening before, Day 1 in
//   Eastern time): as before the trip, home first, the destination beside it
//   and the line, no key. The destination: the zone most trip days run on.
// - null: not ready, no trip, the trip over, or the destination itself on
//   home's offset.
// hotelKey(state, nowMs, { here, pinOf }) -> null | { id, far, aria }
//   tonight's stay on a trip day (the compass's own rule, js/compass.js
//   tonightStay), as the compass lists stays (not deleted, named). far: how
//   far ("1.2 km"), when `here` (js/where.js current(): Location on and a
//   usable reading; nothing is asked of the phone here) and the stay has a
//   spot (pinOf(id): the pin on this phone, else the plan's); otherwise "".
// overFor(state, nowMs, owed) -> null | { kind: "over", small, big, l1, l2, go, aria }
//   the Days clock's date is after the last day on the plan (plan.js
//   tripOver). owed(): what is left to settle as Money reads it
//   (js/views/slip.js settleState: viewerOwed's { list, bal, provisional }
//   and held, the yen lines still waiting for a rate), asked only then.
//   Worded as Money words it: yen lines held, "1 line in yen not counted
//   yet" (no amount, it is not firm); else something open, what is left for
//   me (", provisional" while the settlement is); else provisional,
//   "Provisional balance"; each with go "money". All settled: l2 "", go null.
// leftToSettle(o) -> whether a payment is open for anyone or a yen line is
//   held (the app opens on Money after the trip while it is, js/app.js).
// stripFor(state, nowMs, { here, pinOf, owed }) -> null | the over message |
//   { kind: "clocks", first, second, say, key, aria }.
// arrivalFor(state, nowMs, { phoneOffsetMin, mark }) -> null | { date, city, local, home }
//   what the arrival board prints (js/views/arrival.js) at the first open in the
//   trip's zone: "12.10 THU", "Tokyo", the time there and the time at home. mark: the
//   list in mat.arrived; "clock" (already shown) or "off" means never. Only on a day
//   that runs in the trip's zone, from the first such day to the last (a departure day on
//   home time never qualifies). Either the phone's own clock reads that zone's time, or
//   (a phone still on home time) it is a day after the arrival day.

import { tripNow, tripOver, daysToGo, stayShownFor, zoneOf } from "./plan.js";
import { HOME_TZ } from "./todos.js";
import { stayTarget, distanceM, distanceText } from "./compass.js";
import { standing } from "./money.js";
import { dollars } from "./format.js";

const str = (v) => (typeof v === "string" ? v.trim() : "");
const list = (v) => (Array.isArray(v) ? v : []);
const two = (n) => String(n).padStart(2, "0");
const hhmm = (min) => two(Math.floor(min / 60)) + ":" + two(min % 60);

// The wall clock in a zone: minutes past midnight, the weekday, and the offset from UTC in minutes.
function wallOf(zone, ms) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", weekday: "long", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(ms));
  const get = (type) => parts.find((p) => p.type === type).value;
  const n = (type) => Number(get(type));
  const minutes = (n("hour") % 24) * 60 + n("minute");
  const offset = Math.round((Date.UTC(n("year"), n("month") - 1, n("day"), n("hour") % 24, n("minute")) - Math.floor(ms / 60000) * 60000) / 60000);
  return { minutes, day: get("weekday"), offset };
}

// The place a zone names: Tokyo with its kanji; any other, the city in the zone's id.
const cityOf = (zone) => String(zone || "").split("/").pop().replace(/_/g, " ");
const markOf = (zone) => (zone === "Asia/Tokyo" ? "東京 " : "") + cityOf(zone);

function clockOf(zone, ms, home) {
  const w = wallOf(zone, ms);
  return { clock: { small: markOf(zone) + " · " + w.day.slice(0, 3), big: hhmm(w.minutes), home }, aria: cityOf(zone) + ", " + w.day + " " + hhmm(w.minutes) + ".", w };
}

const ready = (s) => !!(s && s.status === "ready" && s.trip && s.trip.start);
const onTrip = (s, nowMs, now) => daysToGo({ ...s.trip, tz: s.trip.tz || "Asia/Tokyo" }, nowMs, now.date) <= 0;

// The trip's destination: the zone most of its days run on (a day on its own clock aside), else the trip's.
function destOf(s) {
  const count = new Map();
  for (const d of list(s.days)) if (d && typeof d.date === "string") count.set(zoneOf(s.trip, d), (count.get(zoneOf(s.trip, d)) || 0) + 1);
  let best = s.trip.tz || "Asia/Tokyo";
  let most = 0;
  for (const [zone, n] of count) if (n > most) [best, most] = [zone, n];
  return best;
}

export function clocksFor(s, nowMs) {
  if (!ready(s) || tripOver(s, nowMs)) return null;
  const now = tripNow(s, nowMs);
  const home = wallOf(HOME_TZ, nowMs);
  // On the trip, away from home's offset: here first, home second.
  if (wallOf(now.zone, nowMs).offset !== home.offset && onTrip(s, nowMs, now)) {
    const a = clockOf(now.zone, nowMs, false);
    const b = clockOf(HOME_TZ, nowMs, true);
    return { first: a.clock, second: b.clock, say: null, aria: a.aria + " " + b.aria };
  }
  // Before the trip, and any day on home's offset (the evening before, Day 1 in Eastern time, a
  // return day at home): home first, the destination beside it, how far ahead it is. Nothing only
  // when the destination itself is on home's offset (no other clock to show).
  const zone = destOf(s);
  const a = clockOf(HOME_TZ, nowMs, true);
  const b = clockOf(zone, nowMs, false);
  if (b.w.offset === home.offset) return null;
  const ahead = (b.w.offset - home.offset) / 60;
  const say = { l1: (zone === "Asia/Tokyo" ? "Japan" : cityOf(zone)) + " is", l2: Math.abs(ahead) + " h " + (ahead < 0 ? "behind" : "ahead") };
  return { first: a.clock, second: b.clock, say, aria: a.aria + " " + b.aria + " " + say.l1 + " " + say.l2 + "." };
}

export function hotelKey(s, nowMs, { here = null, pinOf = () => null } = {}) {
  if (!ready(s) || tripOver(s, nowMs)) return null;
  const now = tripNow(s, nowMs);
  if (!onTrip(s, nowMs, now)) return null;
  const stays = list(s.stays).filter((x) => x && x.id && !x.deleted && (str(x.name) || str(x.nameJp)));
  const stay = stayShownFor(stays, now.date, { today: now.date, minutes: now.minutes });
  if (!stay) return null;
  const spot = stayTarget(stay, pinOf(stay.id));
  const far = here && spot ? distanceText(distanceM(here, spot)) : "";
  return { id: stay.id, far, aria: "Compass to the hotel" + (far ? ", " + far : "") };
}

export function overFor(s, nowMs, owed) {
  if (!ready(s) || !tripOver(s, nowMs)) return null;
  const head = { kind: "over", small: "全日程", big: "終了", l1: "The trip is over." };
  const o = owed() || {};
  const open = list(o.list);
  const held = o.held > 0 ? o.held : 0;
  let left = "";
  if (held) left = (held === 1 ? "1 line" : held + " lines") + " in yen not counted yet";
  else if (open.length) {
    const st = standing(s.me, open, o.bal || {});
    left =
      st.kind === "owe" ? (st.who ? "You owe " + st.who + " " + dollars(st.cents) : "You owe " + dollars(st.cents) + " in all")
      : st.kind === "owed" ? (st.who ? st.who + " owes you " + dollars(st.cents) : "You’re owed " + dollars(st.cents) + " in all")
      : open.length + (open.length === 1 ? " payment" : " payments") + " still open";
    if (o.provisional) left += ", provisional";
  } else if (o.provisional) left = "Provisional balance";
  if (!left) return { ...head, l2: "", go: null, aria: head.l1 };
  return { ...head, l2: left + " · open Money", go: "money", aria: head.l1 + " " + left + ". Open Money" };
}

export const leftToSettle = (o) => !!o && (list(o.list).length > 0 || o.held > 0);

export function stripFor(s, nowMs, { here = null, pinOf, owed = () => null } = {}) {
  const over = overFor(s, nowMs, owed);
  if (over) return over;
  const c = clocksFor(s, nowMs);
  if (!c) return null;
  // The line beside the clocks takes the key's room (a home-offset day on the trip has both).
  return { kind: "clocks", first: c.first, second: c.second, say: c.say, key: c.say ? null : hotelKey(s, nowMs, { here, pinOf }), aria: c.aria };
}

export function arrivalFor(s, nowMs, { phoneOffsetMin, mark } = {}) {
  if (!ready(s) || tripOver(s, nowMs) || !Array.isArray(mark) || mark.includes("clock") || mark.includes("off")) return null;
  const zone = s.trip.tz || "Asia/Tokyo";
  const arrival = list(s.days).filter((d) => d && typeof d.date === "string" && zoneOf(s.trip, d) === zone).map((d) => d.date).sort()[0];
  const now = tripNow(s, nowMs);
  if (!arrival || now.zone !== zone || now.date < arrival || (s.trip.end && now.date > s.trip.end)) return null;
  const here = wallOf(zone, nowMs);
  const home = wallOf(HOME_TZ, nowMs);
  if (here.offset === home.offset) return null;
  if (!(phoneOffsetMin === here.offset || now.date > arrival)) return null;
  return { date: now.date.slice(5).replace("-", ".") + " " + here.day.slice(0, 3).toUpperCase(), city: cityOf(zone), local: hhmm(here.minutes), home: hhmm(home.minutes) };
}

// The arrival board's live trigger (flight status, arrival-3b-brief.md): a
// landing in the trip's zone that the airport has reported (state.flights,
// an arrival with status "landed" and its actual time). mark: the list in
// mat.arrived. -> null, or { key: "<stopId>:<no>", silent, words }:
//   silent: the phone-clock board has already played for this arrival day
//     (mark has "clock") and the landing is on that day: the caller writes
//     the key without playing (never both for one arrival);
//   words: what the board prints: date "LANDED 14:12", city, local and home
//     now, localLabel "現地 Local · 18 min early" when 15 min or more off.
// Only a landing no more than 12 hours ago, not in mark; never with "off".
// The landing's date is the airport's day of the fact (asOf), the day
// before when the time is later than the fact's own clock.
const LANDED_MAX_MS = 12 * 60 * 60 * 1000;
export function landedFor(s, nowMs, { mark } = {}) {
  if (!ready(s) || !Array.isArray(mark) || mark.includes("off")) return null;
  const zone = (s.trip && s.trip.tz) || "Asia/Tokyo";
  const arrival = list(s.days).filter((d) => d && typeof d.date === "string" && zoneOf(s.trip, d) === zone).map((d) => d.date).sort()[0];
  // Never on a day that runs on another zone (the departure day at home), whatever a fact says (review #1).
  if (tripNow(s, nowMs).zone !== zone) return null;
  for (const f of list(s.flights)) {
    if (!f || f.dir !== "arr" || f.status !== "landed" || f.actual !== true || typeof f.time !== "string" || !/^\d{2}:\d{2}$/.test(f.time)) continue;
    const key = str(f.stopId) + ":" + str(f.no);
    if (!str(f.stopId) || !str(f.no) || mark.includes(key)) continue;
    const asOf = typeof f.asOf === "string" ? Date.parse(f.asOf) : NaN;
    if (!isFinite(asOf)) continue;
    const seen = wallOf(zone, asOf);
    const min = Number(f.time.slice(0, 2)) * 60 + Number(f.time.slice(3));
    const landedMs = asOf - (seen.minutes - min) * 60000 - (min > seen.minutes ? 86400000 : 0);
    if (nowMs - landedMs > LANDED_MAX_MS || landedMs - nowMs > 5 * 60000) continue;
    const landedDay = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(landedMs));
    if (mark.includes("clock") && landedDay === arrival) return { key, silent: true, words: null };
    const here = wallOf(zone, nowMs);
    const home = wallOf(HOME_TZ, nowMs);
    const late = typeof f.late === "number" && isFinite(f.late) ? Math.round(f.late) : null;
    return {
      key, silent: false,
      words: {
        date: "LANDED " + f.time, city: cityOf(zone), local: hhmm(here.minutes), home: hhmm(home.minutes),
        localLabel: late !== null && Math.abs(late) >= 15 ? "現地 Local · " + Math.abs(late) + " min " + (late < 0 ? "early" : "late") : "",
        landedDay,
      },
    };
  }
  return null;
}
