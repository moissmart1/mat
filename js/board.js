/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The strip at the top of Days (#98 C, #99 A; it took the departure board's
// place): two clocks under one glass and whether it is a good time to call
// home, tonight's hotel on a paper key, and after the last day the message
// that the trip is over. Pure: no DOM, no storage, no clock of its own
// (callers pass the instant). Home is Toronto (js/todos.js HOME_TZ).
//
// clocksFor(state, nowMs) -> null | { first, second, say, aria }
//   a clock: { small: "東京 Tokyo · Sat", big: "08:20", home }
//   say: { l1: "Evening at home", l2: "Good time to call", no }
// - on the trip: first is here (the Days clock's zone, js/plan.js tripNow),
//   second is home; say by the hour at home: 08 to 11 morning, 12 to 16
//   afternoon, 17 to 21 evening ("Good time to call"); 22 to 07 night
//   ("Call after 22:00", no: true), the time being the clock here when it
//   turns 08:00 at home.
// - before the trip: first is home, second the trip's zone; say "Japan is"
//   "14 h ahead" (half hours "9.5 h").
// - null: not ready, no trip, the trip over, or here at home's offset (the
//   evening before and Day 1 in Eastern time).
// hotelKey(state, nowMs, { here, pinOf }) -> null | { id, big, small, aria }
//   tonight's stay on a trip day (the compass's own rule, js/compass.js
//   tonightStay), as the compass lists stays (not deleted, named). big: how
//   far, when `here` (js/where.js current(): Location on and a usable
//   reading; nothing is asked of the phone here) and the stay has a spot
//   (pinOf(id): the pin on this phone, else the plan's); otherwise "Hotel".
// overFor(state, nowMs, owed) -> null | { kind: "over", small, big, l1, l2, go, aria }
//   the Days clock's date is after the last day on the plan (plan.js
//   tripOver). owed(): the
//   settlement as Money's slip reads it (js/views/slip.js viewerOwed), asked
//   only then. Something open: l2 says what is left for me, go "money";
//   all settled: l2 "", go null.
// stripFor(state, nowMs, { here, pinOf, owed }) -> null | the over message |
//   { kind: "clocks", first, second, say, key, aria }; with the key the
//   call line is the short one ("Good to call").

import { tripNow, tripOver, daysToGo, stayShownFor } from "./plan.js";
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

export function clocksFor(s, nowMs) {
  if (!ready(s) || tripOver(s, nowMs)) return null;
  const now = tripNow(s, nowMs);
  const home = wallOf(HOME_TZ, nowMs);
  if (wallOf(now.zone, nowMs).offset === home.offset) return null;
  if (!onTrip(s, nowMs, now)) {
    const zone = s.trip.tz || "Asia/Tokyo";
    const a = clockOf(HOME_TZ, nowMs, true);
    const b = clockOf(zone, nowMs, false);
    const ahead = (b.w.offset - home.offset) / 60;
    const say = { l1: (zone === "Asia/Tokyo" ? "Japan" : cityOf(zone)) + " is", l2: Math.abs(ahead) + " h " + (ahead < 0 ? "behind" : "ahead"), no: false };
    return { first: a.clock, second: b.clock, say, aria: a.aria + " " + b.aria + " " + say.l1 + " " + say.l2 + "." };
  }
  const a = clockOf(now.zone, nowMs, false);
  const b = clockOf(HOME_TZ, nowMs, true);
  const h = Math.floor(home.minutes / 60);
  const part = h >= 8 && h < 12 ? "Morning" : h >= 12 && h < 17 ? "Afternoon" : h >= 17 && h < 22 ? "Evening" : "";
  // Night at home: the clock here when it is 08:00 there.
  const callAt = (((8 * 60 + a.w.offset - home.offset) % 1440) + 1440) % 1440;
  const say = part ? { l1: part + " at home", l2: "Good time to call", no: false } : { l1: "Night at home", l2: "Call after " + hhmm(callAt), no: true };
  return { first: a.clock, second: b.clock, say, aria: a.aria + " " + b.aria + " " + say.l1 + ", " + say.l2.charAt(0).toLowerCase() + say.l2.slice(1) + "." };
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
  const name = str(stay.name) || str(stay.nameJp);
  return far ? { id: stay.id, big: far, small: "To the hotel", aria: "Back to the hotel, " + name + ", " + far } : { id: stay.id, big: "Hotel", small: "Compass", aria: "Back to the hotel, " + name };
}

export function overFor(s, nowMs, owed) {
  if (!ready(s) || !tripOver(s, nowMs)) return null;
  const head = { kind: "over", small: "全日程", big: "終了", l1: "The trip is over." };
  const o = owed();
  const open = list(o && o.list);
  if (!open.length) return { ...head, l2: "", go: null, aria: head.l1 };
  const st = standing(s.me, open, (o && o.bal) || {});
  const left =
    st.kind === "owe" ? (st.who ? "You owe " + st.who + " " + dollars(st.cents) : "You owe " + dollars(st.cents) + " in all")
    : st.kind === "owed" ? (st.who ? st.who + " owes you " + dollars(st.cents) : "You’re owed " + dollars(st.cents) + " in all")
    : open.length + (open.length === 1 ? " payment" : " payments") + " still open";
  return { ...head, l2: left + " · open Money", go: "money", aria: head.l1 + " " + left + ". Open Money" };
}

export function stripFor(s, nowMs, { here = null, pinOf, owed = () => null } = {}) {
  const over = overFor(s, nowMs, owed);
  if (over) return over;
  const c = clocksFor(s, nowMs);
  if (!c) return null;
  const key = hotelKey(s, nowMs, { here, pinOf });
  const say = key && !c.say.no ? { ...c.say, l2: "Good to call" } : c.say;
  return { kind: "clocks", first: c.first, second: c.second, say, key, aria: c.aria };
}
