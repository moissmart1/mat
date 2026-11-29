/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Meeting details for a stop, as plain text to paste into a chat:
// meetText(stop, day, trip) -> string. Pure: no DOM, nothing fetched.
// It reads only the stop's title, time, date, place, detail and signJp, and the
// day's zone. A link, a ticket or booking field, the notes, the getting-there
// words, the person's own link and any position never come into it.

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
  // The sign stands in only for a place that is a link; an empty place is "place not set".
  if (isWords(place)) out.push("Meet: " + place);
  else if (place !== "" && sign) out.push("Meet: " + sign);
  else out.push("Meet: place not set");
  if (sign && isWords(place)) out.push(sign);
  return out.join("\n");
}
