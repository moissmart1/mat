/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The new-day punch (effect 2B): on the first open of a new trip day,
// yesterday's ticket lies over today's, a keyhole is punched through it by the
// date, and it drops off the screen (js/views/punch.js draws it). Pure: no DOM,
// no storage, no clock of its own (callers pass the instant).
//
// punchDue(state, nowMs, { mark, tab, dayShown, busy, demo, calm }) -> boolean
//   true when the punch should play at this open: the trip is loaded and today
//   (js/plan.js tripNow) is a trip day after the first, with yesterday's day
//   directly before it; mark (mat.punch) is neither today nor "off"; Days is
//   the screen showing and the rail stands on today (dayShown, an index into
//   the trip's days); nothing is up (busy); no demo; no reduced motion (calm).
// keyhole(cx, cy) -> [[x, y], ...] (18 points)
//   the hole's edge, y down: a circle of radius 10 about (cx, cy) from 120° to
//   420° in 20° steps, then the nib's two corners 17 px under the centre.

import { tripNow } from "./plan.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const list = (v) => (Array.isArray(v) ? v : []);

// The trip's days as Days draws them (js/views/days.js render): rows with a date.
export const dayList = (s) => list(s && s.days).filter((d) => d && typeof d.date === "string" && d.date);

// The date before a YYYY-MM-DD date.
export function dayBefore(date) {
  if (!DATE_RE.test(date)) return "";
  const t = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) - 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

export function punchDue(s, nowMs, { mark = null, tab = null, dayShown = -1, busy = true, demo = true, calm = true } = {}) {
  if (!s || s.status !== "ready" || !s.trip || !s.trip.start || busy || demo || calm || tab !== "days") return false;
  const today = tripNow(s, nowMs).date;
  if (!DATE_RE.test(today) || today < s.trip.start || (s.trip.end && today > s.trip.end)) return false;
  if (mark === today || mark === "off") return false;
  const days = dayList(s);
  const i = days.findIndex((d) => d.date === today);
  if (i < 1 || days[i - 1].date !== dayBefore(today)) return false;
  return dayShown === i;
}

export function keyhole(cx, cy) {
  const p = [];
  for (let a = 120; a <= 420; a += 20) p.push([cx + 10 * Math.cos((a * Math.PI) / 180), cy + 10 * Math.sin((a * Math.PI) / 180)]);
  p.push([cx + 5, cy + 17], [cx - 5, cy + 17]);
  return p;
}
