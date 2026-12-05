/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Meeting details for a stop, as plain text to paste into a chat:
// meetText(stop, day, trip) -> string. Pure: no DOM, nothing fetched.
// It reads only the stop's title, time, date, place, detail and signJp, and the
// day's zone; from the getting-there words, only a meet-by time (#176): "Be
// there 20 minutes early" or "be there by 12:00" gives "Meet by 13:40" (the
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
// "be there by HH:MM" as it is; "" when neither is said, or it would fall on
// the day before.
function meetBy(said, time) {
  const g = typeof said === "string" ? said : "";
  const early = EARLY.exec(g);
  const t = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (early && t) {
    const at = Number(t[1]) * 60 + Number(t[2]) - Number(early[1]);
    if (Number(early[1]) > 0 && at >= 0 && at < 1440) return hhmm(at);
  }
  const by = BY.exec(g);
  if (by && Number(by[1]) < 24 && Number(by[2]) < 60) return hhmm(Number(by[1]) * 60 + Number(by[2]));
  return "";
}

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
  if (isWords(place)) out.push("Meet: " + place);
  else if (place !== "" && sign) out.push("Meet: " + sign);
  else out.push("Meet: place not set");
  if (sign && isWords(place)) out.push(sign);
  return out.join("\n");
}
