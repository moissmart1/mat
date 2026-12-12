/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Each photo frame on the card where it happens, and the one prompt slip at
// an open (2026-12-11, frame-on-cards brief). Pure: no DOM, no storage, no
// clock of its own (callers pass the trip's clock, never Date.now()).
//
// - cardFrames(model, nowDay) -> { [stopId]: [{ n, text, when, done }] }: the
//   frame lines on today's stop rows and on a stop's ticket taken out. model
//   is the desk's model() (js/photos.js); nowDay is js/plan.js tripNow. A frame
//   is listed on its stop (Frames column G) on its date, from LEAD_MIN before
//   its window opens until it closes, or all day when it has no window. At
//   most four a stop, lowest number first. done: I have a shot on it (in,
//   sending or waiting). when: "" with no window, "from 12:00" before it opens,
//   "until 13:30" inside.
// - dueFrame(model, nowDay, ctx) -> a frame or null: the frame the slip at the
//   top of Days names when the app is opened (asked only at an open, js/app.js).
//   ctx = { quiet, ticketNear, held, seenToday, saidNo }: quiet the quiet rows
//   (the desk's own when not given), ticketNear js/frames.js gateNear, held
//   today's stops with a ticket of mine or a ride (heldStops: the line is on
//   the ticket itself), seenToday and saidNo today's frame numbers whose slip
//   came up and that Not now was tapped on. Never in a quiet row, never at a
//   ticket gate, never a fourth frame in a day; the frame must be open (a
//   window, from <= now < to), have no shot of mine (refused ones count), not
//   be said no to today, and not sit on a held stop. The soonest to wins, then
//   the lowest number.
// - gateNear(state, nowMs, have): my next ticket (js/nextticket.js slotModel)
//   is GATE_BEFORE_MS away or less, or began less than GATE_AFTER_MS ago; or
//   any of my tickets today began less than GATE_AFTER_MS ago (js/passcase.js).
//   A ticket with no time is never near; a stop where only others have codes
//   is not mine.
// - heldStops(state, nowMs, have) -> Set of today's stop ids that have a
//   ticket of mine (one still to come included) or are a ride (js/ride.js).
// The quiet rows are data (the Quiet tab): no place is named here.

import { clockMin, shortLine, two } from "./photos.js";
import { slotModel } from "./nextticket.js";
import { passCase } from "./passcase.js";
import { stopInstant, tripNow } from "./plan.js";
import { isRide } from "./ride.js";

export const LEAD_MIN = 30;
export const PER_STOP = 4;
export const PER_DAY = 3;
export const GATE_BEFORE_MS = 20 * 60000;
export const GATE_AFTER_MS = 10 * 60000;

const list = (v) => (Array.isArray(v) ? v : []);
const hhmm = (min) => two(Math.floor(min / 60)) + ":" + two(min % 60);

// A frame's window in minutes, or null (none, or one that does not make sense).
function windowOf(f) {
  const from = clockMin(f.from);
  const to = clockMin(f.to);
  return from === null || to === null || to <= from ? null : { from, to };
}

// My shots on frame n: refused ones only when asked for.
const mineOn = (model, n, refused) => list(model.photos).some((p) => p && p.frame === n && p.by === model.me && (refused || p.state !== "refused"));

const usable = (f) => !!f && Number.isInteger(f.n) && typeof f.date === "string" && typeof f.line === "string";

export function cardFrames(model, nowDay) {
  if (!model || model.on !== true || !nowDay || typeof nowDay.date !== "string") return {};
  const at = Number(nowDay.minutes);
  const out = {};
  const frames = list(model.frames).filter((f) => usable(f) && typeof f.stop === "string" && f.stop && f.date === nowDay.date).sort((a, b) => a.n - b.n);
  for (const f of frames) {
    const w = windowOf(f);
    if (w && !(at >= w.from - LEAD_MIN && at < w.to)) continue;
    const row = out[f.stop] || (out[f.stop] = []);
    if (row.length >= PER_STOP) continue;
    row.push({ n: f.n, text: shortLine(f.line), when: !w ? "" : at < w.from ? "from " + hhmm(w.from) : "until " + hhmm(w.to), done: mineOn(model, f.n, false) });
  }
  return out;
}

// Whether a quiet row covers now: its date, from its first minute up to (not at) its to.
export function inQuiet(rows, nowDay) {
  const at = Number(nowDay.minutes);
  return list(rows).some((q) => {
    if (!q || q.date !== nowDay.date) return false;
    const w = windowOf(q);
    return !!w && at >= w.from && at < w.to;
  });
}

export function dueFrame(model, nowDay, ctx = {}) {
  if (!model || model.on !== true || !nowDay || typeof nowDay.date !== "string") return null;
  const quiet = Array.isArray(ctx.quiet) ? ctx.quiet : list(model.quiet);
  if (inQuiet(quiet, nowDay)) return null;
  if (ctx.ticketNear === true) return null;
  const held = ctx.held instanceof Set ? ctx.held : new Set(list(ctx.held));
  const seen = [...new Set(list(ctx.seenToday))];
  const no = new Set(list(ctx.saidNo));
  const at = Number(nowDay.minutes);
  const open = list(model.frames)
    .filter((f) => usable(f) && f.date === nowDay.date)
    .map((f) => ({ f, w: windowOf(f) }))
    .filter(({ f, w }) => w && at >= w.from && at < w.to && !mineOn(model, f.n, true) && !no.has(f.n) && !(f.stop && held.has(f.stop)))
    .filter(({ f }) => seen.length < PER_DAY || seen.includes(f.n))
    .sort((a, b) => a.w.to - b.w.to || a.f.n - b.f.n);
  return open.length ? open[0].f : null;
}

// A stop's instant (its own zone's clock, else its day's), by its id.
const timeOf = (s, id) => stopInstant(s, list(s.stops).find((x) => x && x.id === id) || null);
const mine = (t) => !!t && !(t.whose && t.whose.kind === "none");

export function gateNear(s, nowMs, have = () => false) {
  try {
    if (!s || s.status !== "ready") return false;
    const m = slotModel(s, nowMs, { have });
    if (m && mine(m)) {
      const at = timeOf(s, m.id);
      if (at !== null && nowMs >= at - GATE_BEFORE_MS && nowMs < at + GATE_AFTER_MS) return true;
    }
    const c = passCase(s, nowMs, { have });
    return [c.next, ...c.today, ...c.earlier, ...c.used].some((t) => {
      if (!t || t.later || !mine(t) || t.date !== c.date) return false;
      const at = timeOf(s, t.id);
      return at !== null && nowMs >= at && nowMs - at < GATE_AFTER_MS;
    });
  } catch {
    return false;
  }
}

export function heldStops(s, nowMs, have = () => false) {
  const out = new Set();
  try {
    if (!s || s.status !== "ready") return out;
    const today = tripNow(s, nowMs).date;
    for (const st of list(s.stops)) if (st && st.date === today && typeof st.id === "string" && !st.deleted && isRide(st)) out.add(st.id);
    const c = passCase(s, nowMs, { have });
    for (const t of [c.next, ...c.today, ...c.earlier, ...c.used]) if (t && t.date === c.date && (t.ride || mine(t))) out.add(t.id);
  } catch {
    // what is known so far
  }
  return out;
}
