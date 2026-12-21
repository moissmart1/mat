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

// A Google place id, as the backend passes it (Meals.place_id).
const PLACE_ID = /^[A-Za-z0-9_-]{10,300}$/;

// One pick as the phone uses it (every field a string). No picture address
// comes from the Sheet: a pick's photo is asked for by its place id when its
// slip opens (photoOf below, js/views/mealsheet.js).
function pickOf(m) {
  return {
    name: str(m.name), nameJp: str(m.nameJp), order: str(m.order), walk: str(m.walk), note: str(m.note),
    score: str(m.score), mapsQ: str(m.mapsQ), why: str(m.why),
    placeId: PLACE_ID.test(str(m.placeId)) ? str(m.placeId) : "",
  };
}

// A picture address from Google Places, as the backend hands it over: https,
// the image host of Google's own example and nothing else, a path, no query.
const PHOTO_SRC = /^https:\/\/lh3\.googleusercontent\.com\/[A-Za-z0-9_\-/=.~%+,:@]{1,1500}$/;
const PHOTO_AUTHOR = /^https:\/\/(?:maps|www)\.google\.com\/maps\/contrib\/\d{1,30}(?:\/[A-Za-z0-9_/-]{0,100})?$/;
const PHOTO_PAGE = /^https:\/\/(?:www\.google\.com|maps\.google\.com|maps\.app\.goo\.gl)\/[^\s"<>\\]{1,1500}$/;

// One photo of the backend's answer (backend/Places.js mealPhoto_) as the slip uses it: { src, by: [{ name, link }], page },
// or null for anything but a usable photo (state not "ok", an address not on
// the image host, …). by: at most 2, a name cut at 80, a link that is not a
// Google Maps contributor page made "". page: "" unless it is a Google Maps address.
export function photoOf(raw) {
  if (!raw || typeof raw !== "object" || raw.state !== "ok") return null;
  if (typeof raw.src !== "string" || !PHOTO_SRC.test(raw.src) || !Array.isArray(raw.by)) return null;
  const by = [];
  for (const a of raw.by) {
    if (by.length === 2) break;
    if (!a || typeof a !== "object") continue;
    const name = str(a.name).slice(0, 80);
    if (!name) continue;
    by.push({ name, link: typeof a.link === "string" && PHOTO_AUTHOR.test(a.link) ? a.link : "" });
  }
  return { src: raw.src, by, page: typeof raw.page === "string" && PHOTO_PAGE.test(raw.page) ? raw.page : "" };
}

// "Photo: Aya K." / "Photo: Aya K., Ben T." / "" when nobody is named.
export function photoCredit(by) {
  const names = (Array.isArray(by) ? by : []).map((a) => str(a && a.name)).filter(Boolean);
  return names.length ? "Photo: " + names.join(", ") : "";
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

// A pick's Google Maps search, built on the phone (no address is taken from
// the Sheet). With a place id Google opens that exact place, using the words
// only if it cannot find the id.
export function mapsUrl(pick) {
  const q = str(pick && pick.mapsQ) || str(pick && pick.nameJp) || str(pick && pick.name);
  const id = str(pick && pick.placeId);
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q) + (PLACE_ID.test(id) ? "&query_place_id=" + encodeURIComponent(id) : "");
}

// The box's name for a screen reader: "Lunch, next meal: Kiri Soba, 4 min, 2 picks".
export function boxLabel(entry, isNext) {
  const w = boxWords(entry);
  return LABEL[entry.meal][1] + (isNext ? ", next meal" : "") + (w.main ? ": " + w.main : "") + (w.sub ? ", " + w.sub.split(" · ").join(", ") : "");
}
