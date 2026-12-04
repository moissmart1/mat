/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Which stamp comes up when MAT is opened, without a screen. Pure: no DOM, safe
// to import in Node.
//
// dueStamp(state, nowMs, { owner, dismissedDay }) -> null | { kind, def, defs, no }
//   kind "zero": the book's issue stamp (the roll call): open, not held by this
//     person, and this person is not the owner (who calls the roll). From now
//     until the book closes, trip days included.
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
import { tripNow } from "./plan.js";

const list = (v) => (Array.isArray(v) ? v : []);

export function dueStamp(state, nowMs, { owner = false, dismissedDay = "" } = {}) {
  if (!state || state.status !== "ready" || typeof state.me !== "string" || !state.me) return null;
  const defs = usableDefs(state.stampDefs);
  const mine = new Set();
  for (const x of list(state.stamps)) if (x && x.who === state.me && !x.gone) mine.add(x.def);
  const issue = defs.find((d) => !d.date);
  if (issue && !owner && stateOf(issue, defs, mine, nowMs) === "open") return { kind: "zero", def: issue, defs, no: 0 };
  const today = tripNow(state, nowMs).date;
  const days = defs.filter((d) => d.date);
  const day = days.find((d) => d.date === today);
  if (day && today !== dismissedDay && stateOf(day, defs, mine, nowMs) === "open") return { kind: "day", def: day, defs, no: days.indexOf(day) + 1 };
  return null;
}

// A short return leaves the card alone. A new open puts a finished card away.
export function stampReturn(away, pressed) {
  if (away < 30 * 60 * 1000) return null;
  return pressed ? "days" : "check";
}

const WORDS = ["none", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
// A count in words up to twelve, else digits ("Eleven", "13").
export const countWord = (n) => (Number.isInteger(n) && n >= 1 && n <= 12 ? WORDS[n] : String(n));
