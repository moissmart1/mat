/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The words for a stay's booking (look A, 予約票): pure, no DOM. Used by the
// hotel card (js/views/staycard.js), the Tickets tab (js/views/passcase.js),
// the day's 宿泊 line (js/views/ticket.js) and the booking held up
// (js/views/stub.js).
//
// - nightsShort(night), nightsLong(night), nightLabel(night): the night in
//   Japanese-led short form ("2 / 3泊"), in English ("Night 2 of 3") and the
//   label word ("Night" / "Nights"). One night never reads "1 / 1".
// - stayArrow(stay), stayDots(stay): the dates, "Dec 10 → Dec 13" and
//   "12.10 → 12.13", from the first night to the morning after the last.
// - stayDayNums(stay, days): the trip's day numbers, "01–03".
// - peopleWord(v): the head count as typed, "3" as "3名".
// - cardCell(stay, mark): the hotel card form's left cell.
// - entryWords(stay, today, minutes): the words of how to get in to a self
//   check-in stay (issue 136), or null when the stay is not self check-in.
// - doorNow(s, nowMs, { have, doorIn }): the arrival-night door (#183): the
//   stay whose first night this is, and how to get in, from 15:00 (or sooner
//   once the day's last ticket of this person's is used) to 04:00. null
//   otherwise, and after We're in on this phone (doorIn = that stay's id).
// night is js/plan.js nightOf's { total, n, state }.

import { dayHead } from "./format.js";
import { NIGHT_ENDS_MIN, dayBefore, tripNow, arrivalStay, nightOf } from "./plan.js";
import { passCase } from "./passcase.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const str = (v) => (typeof v === "string" ? v.trim() : "");
const two = (n) => String(n).padStart(2, "0");

const hasTotal = (night) => !!night && night.total > 0;

export function nightsShort(night) {
  if (!hasTotal(night)) return "";
  if (night.total === 1) return "1泊";
  return night.state === "on" ? night.n + " / " + night.total + "泊" : night.total + "泊";
}

export function nightsLong(night) {
  if (!hasTotal(night)) return "";
  if (night.total === 1) return "1 night";
  return night.state === "on" ? "Night " + night.n + " of " + night.total : night.total + " nights";
}

export function nightLabel(night) {
  return night && (night.state === "on" || night.total === 1) ? "Night" : "Nights";
}

const dayAfter = (date) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};

// [first night, morning after the last] as dates, or null.
function span(stay) {
  const first = str(stay && stay.firstNight);
  const last = str(stay && stay.lastNight);
  if (!DATE_RE.test(first) || !DATE_RE.test(last) || last < first) return null;
  return [first, dayAfter(last)];
}

export function stayArrow(stay) {
  const s = span(stay);
  if (!s) return "";
  const [a, b] = s.map((d) => d.split("-").map(Number));
  return MON[a[1] - 1] + " " + a[2] + " → " + MON[b[1] - 1] + " " + b[2];
}

export function stayDots(stay) {
  const s = span(stay);
  if (!s) return "";
  const [a, b] = s.map((d) => d.split("-").map(Number));
  return a[1] + "." + two(a[2]) + " → " + b[1] + "." + two(b[2]);
}

export function stayDayNums(stay, days) {
  const first = str(stay && stay.firstNight);
  const last = str(stay && stay.lastNight);
  const list = Array.isArray(days) ? days : [];
  const at = (date) => list.findIndex((d) => d && d.date === date);
  const i = DATE_RE.test(first) ? at(first) : -1;
  if (i < 0) return "";
  const j = DATE_RE.test(last) && last > first ? at(last) : -1;
  return j < 0 ? two(i + 1) : two(i + 1) + "–" + two(j + 1);
}

export function peopleWord(v) {
  const t = str(v);
  return /^\d+$/.test(t) ? t + "名" : t;
}

export function cardCell(stay, mark) {
  const ref = str(stay && stay.tkRef);
  if (ref) return { jp: "予約番号", en: "Booking no.", value: ref };
  if (mark && mark.kind === "pics") return { jp: "予約確認書", en: "Confirmation", value: mark.label };
  return { jp: "予約", en: "Booking", value: str(stay && stay.tkName) || "Booked" };
}

// How to get in to a self check-in stay (issue 136, look C), or null when it
// is not one. today, minutes: the trip clock (js/plan.js tripNow). The night
// in force is the card's own (nightOf): today's, or the day before's until
// NIGHT_ENDS_MIN, so an arrival past midnight is still "tonight" (fix round
// 1, M1). Without minutes, today's date alone. The entry's
// first line is the code, printed large (long: over 12 letters, so a sentence
// still fits); the lines after it go under it, as typed. Empty, it says the
// code is not in MAT. -> { when: "tonight" | "before" | "after", head, code,
// how, long, none, foot }; when is by the first night's date, and "tonight"
// is drawn first in the card.
export const ENTRY_KEPT = "On this phone. Only people on this trip see it.";
export const ENTRY_NONE = "Not typed in yet.";
export const ENTRY_LONG = 12;

export function entryWords(stay, today, minutes) {
  if (!stay || stay.selfCheckin !== true) return null;
  const first = str(stay.firstNight);
  const date = typeof today === "string" && DATE_RE.test(today) ? today : "";
  const day = date && typeof minutes === "number" && minutes < NIGHT_ENDS_MIN ? dayBefore(date) : date;
  const when = DATE_RE.test(first) && day === first ? "tonight" : DATE_RE.test(first) && day && day < first ? "before" : "after";
  const head = when === "tonight" ? "Self check-in · tonight" : when === "before" ? "Self check-in · from " + dayHead(first, []).en : "Self check-in";
  const lines = (typeof stay.entry === "string" ? stay.entry : "").split(/\r?\n/).map((l) => l.trim());
  if (!lines.some(Boolean)) {
    return {
      when,
      head,
      code: "",
      how: when === "before" ? "" : "See the host’s message in the booking app.",
      long: false,
      none: when === "before" ? "Entry code not in MAT yet" : "Entry code: not in MAT",
      foot: ENTRY_NONE,
    };
  }
  // A blank first line: the first line with words is the code.
  const at = lines.findIndex(Boolean);
  const big = lines[at];
  const how = lines.slice(at + 1).filter(Boolean).join("\n");
  return { when, head, code: big, how, long: [...big].length > ENTRY_LONG, none: "", foot: ENTRY_KEPT };
}

// ---- the door (#183 L2 C) ----
export const DOOR_FROM_MIN = 15 * 60;

const mineToday = (t, date) => !!t && t.date === date && !t.later && !(t.whose && t.whose.kind === "none");

// Today had at least one ticket of this person's and none is still ahead today
// (the pass case's own answer, as the stamp pop-ups reckon it).
function ticketsDone(s, nowMs, have, date) {
  let c;
  try {
    c = passCase(s, nowMs, { have });
  } catch {
    return false;
  }
  const ahead = [c.next, ...(c.today || [])].some((t) => mineToday(t, date));
  return !ahead && (c.earlier || []).some((t) => mineToday(t, date));
}

// -> { stay, entry, night } | null. entry: entryWords for a self check-in stay
// (a front-desk stay: null). Before 04:00 the night is the day before's, as
// entryWords has it. Pure: callers pass the instant and what is on this phone.
export function doorNow(s, nowMs, { have = () => false, doorIn = "" } = {}) {
  if (!s || s.status !== "ready") return null;
  const now = tripNow(s, nowMs);
  const late = now.minutes < NIGHT_ENDS_MIN;
  const stay = arrivalStay(s, late ? dayBefore(now.date) : now.date);
  if (!stay || typeof stay.id !== "string" || !stay.id) return null;
  if (doorIn && doorIn === stay.id) return null;
  if (!late && now.minutes < DOOR_FROM_MIN && !ticketsDone(s, nowMs, have, now.date)) return null;
  return { stay, entry: entryWords(stay, now.date, now.minutes), night: nightOf(stay, { today: now.date, minutes: now.minutes }) };
}
