/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The meal line on each day's ticket (option B): three boxes, 朝食 昼食 夕食.
// Pure: no DOM, no store. The rows come from the Sheet's Meals tab through
// load (backend/Pure.js mealsFromRows: in order, at most two picks a meal, a
// meal with a status only its one row), read-only.

export const MEALS = ["breakfast", "lunch", "dinner"];
export const LABEL = { breakfast: ["朝食", "Breakfast"], lunch: ["昼食", "Lunch"], dinner: ["夕食", "Dinner"] };
// When a meal is over, in minutes past midnight in the trip's zone: 10:30, 15:00, 22:00.
export const ENDS = { breakfast: 630, lunch: 900, dinner: 1320 };
const STATUS = ["included", "flight", "planned"];
const WORDS = { included: "With the room", flight: "In flight", planned: "Planned" };

const str = (v) => (typeof v === "string" ? v.trim() : "");

// One pick as the phone uses it (every field a string; img only a Wikimedia Commons https address, as the backend allows).
function pickOf(m) {
  const img = str(m.img);
  return {
    name: str(m.name), nameJp: str(m.nameJp), order: str(m.order), walk: str(m.walk), note: str(m.note),
    score: str(m.score), mapsQ: str(m.mapsQ), img: /^https:\/\/upload\.wikimedia\.org\/\S+$/i.test(img) ? img : "", credit: str(m.credit), why: str(m.why),
  };
}

// The day's three meals, in order, or null when the day has no rows:
// { meal, status, time, name, picks: [...], empty? } (picks empty for a
// status meal or a meal with no row; empty: true for no row).
export function mealsFor(meals, date) {
  const rows = (Array.isArray(meals) ? meals : []).filter((m) => m && typeof m === "object" && m.date === date && MEALS.includes(m.meal));
  if (!rows.length) return null;
  return MEALS.map((meal) => {
    const mine = rows.filter((m) => m.meal === meal);
    if (!mine.length) return { meal, status: "", time: "", name: "", picks: [], empty: true };
    const st = mine.find((m) => STATUS.includes(m.status));
    if (st) return { meal, status: st.status, time: str(st.time), name: str(st.name), picks: [] };
    const picks = mine.slice().sort((a, b) => (Number(a.rank) === 2 ? 2 : 1) - (Number(b.rank) === 2 ? 2 : 1)).slice(0, 2).map(pickOf);
    return { meal, status: "", time: str(mine[0].time), name: picks[0].name, picks };
  });
}

// Which meal is next and which are over: only on today's ticket (dayState
// "today", js/plan.js; before 04:00 that is whatever dayState says), from
// the trip clock's minutes. Any other day: none next, none past.
export function mealNow(dayState, minutesNow) {
  if (dayState !== "today" || typeof minutesNow !== "number" || !isFinite(minutesNow)) return { next: null, past: [] };
  const past = MEALS.filter((m) => minutesNow >= ENDS[m]);
  return { next: MEALS.find((m) => !past.includes(m)) || null, past };
}

// "4 min" from "4 min from the station", else "".
export function walkShort(walk) {
  const m = /\d+\s*min/.exec(str(walk));
  return m ? m[0] : "";
}

// The box's two lines: { main, sub }.
export function boxWords(entry) {
  if (!entry) return { main: "", sub: "" };
  if (entry.status) return { main: WORDS[entry.status] || "", sub: str(entry.time) };
  if (!entry.picks || !entry.picks.length) return { main: "", sub: "" };
  const sub = [walkShort(entry.picks[0].walk), entry.picks.length === 2 ? "2 picks" : ""].filter(Boolean).join(" · ");
  return { main: entry.picks[0].name, sub };
}

// A pick's Google Maps search, built on the phone (no address is taken from the Sheet).
export function mapsUrl(pick) {
  const q = str(pick && pick.mapsQ) || str(pick && pick.nameJp) || str(pick && pick.name);
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
}

// The box's name for a screen reader: "Lunch, next meal: Kiri Soba, 4 min, 2 picks".
export function boxLabel(entry, isNext) {
  const w = boxWords(entry);
  return LABEL[entry.meal][1] + (isNext ? ", next meal" : "") + (w.main ? ": " + w.main : "") + (w.sub ? ", " + w.sub.split(" · ").join(", ") : "");
}
