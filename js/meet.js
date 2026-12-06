/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Meeting details for a stop, as plain text to paste into a chat:
// meetText(stop, day, trip) -> string. Pure: no DOM, nothing fetched.
// It reads only the stop's title, time, date, place, detail and signJp, and the
// day's zone; from the getting-there words, only a meet-by time (#176): "Be
// there 20 minutes early" or "be there by 13:40" gives "Meet by 13:40" (the
// number or the time alone is read; none of the words is copied). A link, a
// ticket or booking field, the notes, the rest of the getting-there words, the
// person's own link and any position never come into it.

import { dayHead } from "./format.js";
import { zoneOf } from "./plan.js";

// Only the first line of a field, trimmed (a Sheet cell may hold line breaks).
const words = (v) => (typeof v === "string" ? v.trim().split(/[\n\r\u2028\u2029]/)[0].trim() : "");
// Anything that could carry a link, a key or a position is not words: a scheme,
// www., a domain-like token (x.y/path, goo.gl, maps.app, github.io), a key
// fragment (#k= or k=), or a pair of coordinates.
const LINK = /[a-z][a-z0-9+.-]*:\/\/|(^|[\s(])(https?:|www\.|geo:)|[a-z0-9-]+\.[a-z]{2,}\/|\b(goo\.gl|maps\.app|github\.io)\b|(^|[#?&\s(])k=|-?\d{1,3}\.\d{3,}\s*[,;]\s*-?\d{1,3}\.\d{3,}/i;
const BARE = /^[\s\d.,;+\-°NSEW]+$/i;
const isWords = (v) => v !== "" && !LINK.test(v) && !BARE.test(v);

// "HH:MM" from minutes past midnight.
const hhmm = (n) => String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
const EARLY = /\bbe there (\d{1,3}) ?(?:minutes?|mins?) early\b/i;
const BY = /\bbe there by (\d{1,2}):(\d{2})\b/i;

// The meet-by time (#176): the stop's time less "Be there N minutes early", or
// "be there by HH:MM" when that is at or before the stop's own time (a later
// one is about somewhere further on, an airport after the bus, never the
// meeting: fix round 1, C1); "" when neither is said, with no stop time, or
// when it would fall on the day before.
function meetBy(said, time) {
  const g = typeof said === "string" ? said : "";
  const t = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!t) return "";
  const at = Number(t[1]) * 60 + Number(t[2]);
  const early = EARLY.exec(g);
  if (early) {
    const by = at - Number(early[1]);
    if (Number(early[1]) > 0 && by >= 0 && by < 1440) return hhmm(by);
  }
  const by = BY.exec(g);
  if (by && Number(by[1]) < 24 && Number(by[2]) < 60) {
    const m = Number(by[1]) * 60 + Number(by[2]);
    if (m <= at) return hhmm(m);
  }
  return "";
}

// Whether meetText gives a place to meet (#152 C): the saved place in words,
// or the sign standing in for a place that is a link; not "place not set".
// A "meet at: <spot>" line in the stop's note (any case), to the end of the line or sentence.
const NOTE_SPOT = /meet at:[ \t]*(.+?)(?:\.(?:\s|$)|[\n\r\u2028\u2029]|$)/i;
const noteSpot = (stop) => {
  const m = NOTE_SPOT.exec(stop && typeof stop.note === "string" ? stop.note : "");
  const v = m ? m[1].trim() : "";
  return isWords(v) ? v : "";
};

// The same words meetText prints for the place (first line only), or "": the note's
// "meet at:" first, else the saved place, else the sign for a place that is a link.
export function spotWords(stop) {
  const s = stop || {};
  const ns = noteSpot(s);
  if (ns) return ns;
  const place = words(s.place);
  if (isWords(place)) return place;
  const sign = words(s.signJp);
  return place !== "" && isWords(sign) ? sign : "";
}
export const hasSpot = (stop) => spotWords(stop) !== "";

export function meetText(stop, day, trip) {
  const s = stop || {};
  const t = words(s.title);
  const title = isWords(t) ? t : "A stop";
  const date = words(s.date) || words(day && day.date);
  const time = /^\d{1,2}:\d{2}$/.test(words(s.time)) ? words(s.time) : "";
  let when = date ? dayHead(date).en : "date not set";
  when += ", " + (time || "time not set");
  const zone = zoneOf(trip, day);
  if (zone !== "Asia/Tokyo") when += " (" + zone.split("/").pop().replace(/_/g, " ") + " time)";
  const place = words(s.place);
  const sign = isWords(words(s.signJp)) ? words(s.signJp) : "";
  // The saved place when it is words, else what the sign says, else nothing.
  const out = [title, when];
  const by = meetBy(s.gettingThere, time);
  if (by) out.push("Meet by " + by);
  // The sign stands in only for a place that is a link; an empty place is "place not set".
  const ns = noteSpot(s);
  if (ns) out.push("Meet: " + ns);
  else if (isWords(place)) out.push("Meet: " + place);
  else if (place !== "" && sign) out.push("Meet: " + sign);
  else out.push("Meet: place not set");
  if (sign && (ns || isWords(place))) out.push(sign);
  return out.join("\n");
}
