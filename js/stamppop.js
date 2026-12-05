/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Which stamp comes up when MAT is opened, without a screen. Pure: no DOM, safe
// to import in Node.
//
// dueStamp(state, nowMs, { owner, dismissedDay }) -> null | { kind, def, defs, no }
//   kind "zero": the book's issue stamp (the roll call): open, not held by this
//     person, and this person is not the owner (who calls the roll). Only
//     before the trip (#183): once the Days clock is on or after the first trip
//     day (firstDay: trip.start, else the earliest day on the plan) it no
//     longer comes up; it waits in the book, where it can still be pressed.
//   kind "day": the stamp dated today (the Days clock's day, as the Days
//     summary reckons it): open, not held or dismissed. Everyone, the owner too.
// Zero wins; only one comes up at an open. null when the trip is not loaded,
// nobody is chosen, or neither is due. A press still queued is already in
// state.stamps (the store shows it at once), so it counts as held; a stamp
// lifted from History (gone) does not. nowMs is the real clock: the book judges
// a press by the phone's own time, never the demo clock.
// no: the stamp's number on the page head: 0 for the issue stamp, else its place
// among the day stamps, from 1.

import { stateOf, usableDefs } from "./stampbook.js";
import { tripNow, minutesOf, instantOf, zoneOf, stayFor, dayBefore } from "./plan.js";
import { slotModel } from "./nextticket.js";
import { passCase } from "./passcase.js";

const list = (v) => (Array.isArray(v) ? v : []);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// The trip's first day: trip.start, else the earliest date among the days on
// the plan (never an eve), else "".
export function firstDay(state) {
  const start = state && state.trip && typeof state.trip.start === "string" ? state.trip.start.trim() : "";
  if (DATE_RE.test(start)) return start;
  return list(state && state.days).map((d) => (d && typeof d.date === "string" ? d.date : "")).filter((d) => DATE_RE.test(d)).sort()[0] || "";
}

export function dueStamp(state, nowMs, { owner = false, dismissedDay = "" } = {}) {
  if (!state || state.status !== "ready" || typeof state.me !== "string" || !state.me) return null;
  const defs = usableDefs(state.stampDefs);
  const mine = new Set();
  for (const x of list(state.stamps)) if (x && x.who === state.me && !x.gone) mine.add(x.def);
  const today = tripNow(state, nowMs).date;
  const start = firstDay(state);
  const begun = !!start && today >= start;
  const issue = defs.find((d) => !d.date);
  if (issue && !owner && !begun && stateOf(issue, defs, mine, nowMs) === "open") return { kind: "zero", def: issue, defs, no: 0 };
  const days = defs.filter((d) => d.date);
  const day = days.find((d) => d.date === today);
  if (day && today !== dismissedDay && stateOf(day, defs, mine, nowMs) === "open") return { kind: "day", def: day, defs, no: days.indexOf(day) + 1 };
  return null;
}

// ---- when nothing pops up (#183: nothing pops up at the door) ----
//
// popQuiet(state, nowMs, have, kind) -> true while the stamp due (kind "zero",
// the roll call, or "day", as dueStamp gives it) must stay down; it waits in
// the book and is tried again at the next open. The roll call keeps the rule
// of version 63, the 3 hours before a ticket, and nothing else (fix round 1:
// the new rules are for day stamps). A day stamp has all three.
// - Before a ticket: the person's next ticket (js/nextticket.js slotModel) is
//   within POP_BEFORE_MS, or has begun and is still the next one (the owner,
//   2026-11-29). One with no time keeps it down all its day, and for a ticket
//   still unused from an earlier day.
// - After a ticket: within POP_AFTER_MS after the instant of one of the
//   person's tickets, used ones included: the same notion as slotModel (one
//   with a picture, not one still to come; one where only others have codes
//   is not theirs).
// - Arrival night: a trip day, from the first one on (firstDay; never an eve),
//   whose night's stay differs from the night before's (a first stay, or a
//   hotel change; the night before may be the eve's), from ARRIVE_FROM_MIN
//   local that day to ARRIVE_UNTIL_MIN the next morning. Two rows with the
//   same name are one stay (a second booking at the same hotel).
// Local is the Days clock (plan.js tripNow). Pure: callers pass the instant;
// have(pictureId) says whether a picture is on this phone (passCase's own).

export const POP_BEFORE_MS = 3 * 60 * 60 * 1000;
export const POP_AFTER_MS = 60 * 60 * 1000;
export const ARRIVE_FROM_MIN = 12 * 60;
export const ARRIVE_UNTIL_MIN = 5 * 60;

const rowOn = (s, date) => list(s.eves).concat(list(s.days)).find((d) => d && d.date === date) || null;
const timeOf = (s, date, time) => {
  const mins = minutesOf(time);
  return mins === null ? null : instantOf(zoneOf(s.trip, rowOn(s, date)), date, mins);
};
const stayName = (x) => (x && typeof x.name === "string" ? x.name.trim().toLowerCase() : "");

function ticketBefore(s, nowMs, have) {
  const m = slotModel(s, nowMs, { have });
  const stop = m ? list(s.stops).find((x) => x && x.id === m.id) : null;
  if (!stop) return false;
  const at = timeOf(s, stop.date, stop.time);
  if (at === null) return typeof stop.date === "string" && stop.date <= tripNow(s, nowMs).date;
  return at - nowMs <= POP_BEFORE_MS;
}

// Every ticket of the person, used ones too, by its own instant (the day's own
// zone): an eve on another clock hands over to Japan's next day 30 minutes
// after its last stop, when its ticket is already "used" there (fix round 1, I2).
function ticketAfter(s, nowMs, have) {
  const c = passCase(s, nowMs, { have });
  return [c.next, ...c.today, ...c.earlier, ...c.used].some((t) => {
    if (!t || t.later || (t.whose && t.whose.kind === "none")) return false;
    const at = timeOf(s, t.date, t.time);
    return at !== null && nowMs >= at && nowMs - at < POP_AFTER_MS;
  });
}

export function arrivalNight(s, nowMs) {
  const now = tripNow(s, nowMs);
  const date = now.minutes >= ARRIVE_FROM_MIN ? now.date : now.minutes < ARRIVE_UNTIL_MIN ? dayBefore(now.date) : "";
  const first = firstDay(s);
  if (!date || !first || date < first || !rowOn(s, date)) return false;
  const stays = list(s.stays).filter(Boolean);
  const tonight = stayFor(stays, date);
  if (!tonight) return false;
  const last = stayFor(stays, dayBefore(date));
  return !last || (last !== tonight && (!stayName(last) || stayName(last) !== stayName(tonight)));
}

export function popQuiet(state, nowMs, have = () => false, kind = "day") {
  if (!state || state.status !== "ready") return false;
  const quietly = (f) => {
    try {
      return f() === true;
    } catch {
      return false;
    }
  };
  if (quietly(() => ticketBefore(state, nowMs, have))) return true;
  if (kind !== "day") return false;
  return quietly(() => ticketAfter(state, nowMs, have)) || quietly(() => arrivalNight(state, nowMs));
}

// A short return leaves the card alone. A new open puts a finished card away.
export function stampReturn(away, pressed) {
  if (away < 30 * 60 * 1000) return null;
  return pressed ? "days" : "check";
}

const WORDS = ["none", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
// A count in words up to twelve, else digits ("Eleven", "13").
export const countWord = (n) => (Number.isInteger(n) && n >= 1 && n <= 12 ? WORDS[n] : String(n));
