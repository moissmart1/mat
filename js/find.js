/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Finding a stop by part of its name or place, from the trip the phone holds
// (so it works with no signal). Pure: no DOM, no storage, no clock of its own.
//
// findStops(state, query, nowMs)
//   -> [{ id, date, time, title, sub, dayNo, line, used, marks }]
// A match is the query (trimmed, two characters or more, case and accents
// folded) inside the title, place, detail or Japanese sign of a stop that is
// not deleted and sits on a day of the plan. Results run by date, then in the
// Days screen's order, at most MAX_HITS of them (30 results means 30 or more).
// marks: { title, sub }, each null or the [start, end) of the match in that
// text, so the view can underline it with text nodes and a <mark> element;
// markup is never built from a stop's text.

import { stopsFor, tripNow, minutesOf, header } from "./plan.js";

export const MAX_HITS = 30;

// One character at a time, so a position in the folded text is a position in
// the original: accents off, case off, width variants folded.
function fold(text) {
  let out = "";
  const at = []; // at[i]: where in the original the folded character i came from
  let i = 0;
  for (const ch of String(text == null ? "" : text)) {
    const f = ch.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
    for (let k = 0; k < f.length; k++) at.push(i);
    out += f;
    i += ch.length;
  }
  at.push(i);
  return { out, at };
}

// [start, end) of the first match of needle in text (original positions), or null.
function spot(text, needle) {
  const h = fold(text);
  const k = h.out.indexOf(needle);
  if (k < 0) return null;
  const end = k + needle.length;
  return [h.at[k], h.at[end] !== undefined ? h.at[end] : String(text).length];
}

const str = (v) => (typeof v === "string" ? v.trim() : "");

export function findStops(state, query, nowMs) {
  const s = state || {};
  const needle = fold(String(query == null ? "" : query).trim()).out;
  if ([...needle].length < 2) return [];
  const days = (Array.isArray(s.days) ? s.days : []).filter((d) => d && typeof d.date === "string" && d.date);
  const stops = (Array.isArray(s.stops) ? s.stops : []).filter((x) => x && typeof x.id === "string" && x.id && typeof x.date === "string");
  const now = tripNow(s, nowMs);
  const order = days.map((d, i) => ({ day: d, no: i + 1 })).sort((a, b) => (a.day.date < b.day.date ? -1 : a.day.date > b.day.date ? 1 : 0));
  const hits = [];
  for (const { day, no } of order) {
    for (const stop of stopsFor(stops, day.date)) {
      const title = str(stop.title);
      const place = str(stop.place);
      const detail = str(stop.detail);
      const sign = str(stop.signJp);
      const inTitle = spot(title, needle);
      const inPlace = place ? spot(place, needle) : null;
      const inDetail = detail ? spot(detail, needle) : null;
      const inSign = sign ? spot(sign, needle) : null;
      if (!inTitle && !inPlace && !inDetail && !inSign) continue;
      const m = minutesOf(stop.time);
      const used = day.date < now.date || (day.date === now.date && m !== null && m < now.minutes);
      const lead = "Day " + no;
      const where = place || detail;
      let sub = lead;
      let subMark = null;
      if (where) {
        sub += " · " + where;
        const w = place ? inPlace : inDetail;
        if (w) subMark = [lead.length + 3 + w[0], lead.length + 3 + w[1]];
      }
      if (used) sub += " · used";
      if (m === null) sub += " · no time set";
      hits.push({
        id: stop.id,
        date: day.date,
        time: m === null ? "" : stop.time,
        title,
        sub,
        dayNo: no,
        line: header(day).colour || "",
        used,
        marks: { title: inTitle, sub: subMark },
      });
      if (hits.length >= MAX_HITS) return hits;
    }
  }
  return hits;
}
