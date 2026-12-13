/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// A flight's bags and cut-offs (the Bags tab, typed into the Sheet by hand and read-only
// in the app). Pure: no DOM, no store. (js/bags.js is about takkyubin and is not touched.)
//
// flightNoOf(stop) -> the first flight number in the stop's title, in the backend's compared form ("GK104"), or "".
// bagsFor(bags, stop, who) -> null or { cabinKg, cabinPcs, cabinSize, checkedKg, checkedPcs, board, boardNote,
//   where, notes, checkedOn, dropMin, checkinMin, gateMin, same }. The rows of this flight (a row with a date only on
//   that day); the row for everyone overlaid cell by cell with the row whose who is this person (a blank cell falls
//   back). The cut-off minutes come from the rows for everyone only: they belong to the flight, not to a fare.
//   same: the flight has no row for a person. null: no row, or the stop is not a flight with its boarding pass in
//   the airline's app (tkLater "boarding").
// hasBags(bags, stop) -> whether the flight has any row at all (whoever it is for).
// cutoffs(row, stop) -> [{ key, jp, en, time, at }] in time order: time "HH:MM" is the stop's time minus the minutes,
//   at the same in minutes from midnight of the stop's day (negative when it falls the day before). [] without a time.
// ladderAt(cuts, nowMin, isToday) -> { next, rows }: next the index of the first cut-off not yet passed (-1 when none,
//   or not today), rows[i] "past" | "next" | "" and left[i] the words for the next one.
// nextCut(cuts, nowMinutes, isToday) -> that index. leftWord(minutes) -> "in 2 h 35 min", "in 40 min", "now".
// The cut-offs are printed times only: js/checkin.js's CLOSE_MIN and the strip are not changed by them.
import { sameName } from "./tickets.js";
import { span } from "./plan.js";

const str = (v) => (typeof v === "string" ? v.trim() : "");
const list = (v) => (Array.isArray(v) ? v : []);
const FLIGHT_RE = /(?:^|[^A-Za-z0-9])([A-Z][A-Z0-9]|[0-9][A-Z])\s?(\d{1,4})(?!\d)/;

export function flightNoOf(stop) {
  const m = FLIGHT_RE.exec(stop && typeof stop.title === "string" ? stop.title : "");
  return m ? m[1] + String(Number(m[2])) : "";
}

const CELLS = ["cabinKg", "cabinPcs", "cabinSize", "checkedKg", "checkedPcs", "board", "boardNote", "where", "checkedOn"];
const isFlight = (stop) => !!stop && !stop.deleted && stop.tkLater === "boarding";
const rowsOf = (bags, stop) => {
  const no = flightNoOf(stop);
  if (!no) return [];
  const day = str(stop.date);
  return list(bags).filter((r) => r && r.flight === no && (!r.date || r.date === day));
};

export function hasBags(bags, stop) {
  return isFlight(stop) && rowsOf(bags, stop).length > 0;
}

export function bagsFor(bags, stop, who) {
  if (!isFlight(stop)) return null;
  const rows = rowsOf(bags, stop);
  if (!rows.length) return null;
  const everyone = rows.filter((r) => !str(r.who));
  const mine = str(who) ? rows.filter((r) => str(r.who) && sameName(r.who, who)) : [];
  if (!everyone.length && !mine.length) return null;
  // A row for the stop's own date is laid over one with no date.
  const order = (a) => a.filter((r) => !r.date).concat(a.filter((r) => r.date));
  const out = {};
  for (const k of CELLS) out[k] = "";
  out.notes = [];
  for (const r of order(everyone).concat(order(mine))) {
    for (const k of CELLS) if (str(r[k]) !== "") out[k] = str(r[k]);
    if (list(r.notes).length) out.notes = list(r.notes);
  }
  for (const k of ["dropMin", "checkinMin", "gateMin"]) {
    out[k] = "";
    for (const r of order(everyone)) if (typeof r[k] === "number") out[k] = r[k];
  }
  out.same = !rows.some((r) => str(r.who));
  return out;
}

const minutesOfTime = (t) => {
  const m = /^(\d{2}):(\d{2})$/.exec(str(t));
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h > 23 || mi > 59 ? null : h * 60 + mi;
};
const hhmm = (n) => {
  const d = ((Math.round(n) % 1440) + 1440) % 1440;
  return String(Math.floor(d / 60)).padStart(2, "0") + ":" + String(d % 60).padStart(2, "0");
};
const CUTS = [
  ["drop", "dropMin", "預け締切", "Bag drop closes"],
  ["checkin", "checkinMin", "手続締切", "Check-in closes"],
  ["gate", "gateMin", "搭乗口", "Gate closes"],
];

export function cutoffs(row, stop) {
  const dep = minutesOfTime(stop && stop.time);
  if (!row || dep === null) return [];
  const out = [];
  for (const [key, cell, jp, en] of CUTS) {
    if (typeof row[cell] !== "number") continue;
    const at = dep - row[cell];
    out.push({ key, jp, en, time: hhmm(at), at });
  }
  return out.sort((a, b) => a.at - b.at);
}

export function nextCut(cuts, nowMinutes, isToday) {
  if (!isToday) return -1;
  return list(cuts).findIndex((c) => c.at > nowMinutes);
}

export function leftWord(minutes) {
  const n = Math.floor(minutes);
  return n <= 0 ? "now" : "in " + span(n);
}

export function ladderAt(cuts, nowMinutes, isToday) {
  const next = nextCut(cuts, nowMinutes, isToday);
  const rows = list(cuts).map((c, i) => (!isToday ? "" : next === -1 || i < next ? "past" : i === next ? "next" : ""));
  const left = list(cuts).map((c, i) => (i === next ? leftWord(c.at - nowMinutes) : ""));
  return { next, rows, left };
}
