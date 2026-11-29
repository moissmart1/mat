/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Meeting details for a stop, as plain text to paste into a chat:
// meetText(stop, day, trip) -> string. Pure: no DOM, nothing fetched.
// It reads only the stop's title, time, date, place, detail and signJp, and the
// day's zone. A link, a ticket or booking field, the notes, the getting-there
// words, the person's own link and any position never come into it.

import { dayHead } from "./format.js";
import { zoneOf } from "./plan.js";

const words = (v) => (typeof v === "string" ? v.trim() : "");
// A link or bare coordinates ("35.65, 139.70") are not a place anyone can read out.
const isWords = (v) => v !== "" && !/^(https?:|www\.)/i.test(v) && !/^[\s\d.,;+\-°NSEW]+$/i.test(v) && !/\bhttps?:\/\//i.test(v);

export function meetText(stop, day, trip) {
  const s = stop || {};
  const title = words(s.title) || "A stop";
  const date = words(s.date) || words(day && day.date);
  const time = /^\d{1,2}:\d{2}$/.test(words(s.time)) ? words(s.time) : "";
  let when = date ? dayHead(date).en : "date not set";
  when += ", " + (time || "time not set");
  const zone = zoneOf(trip, day);
  if (zone !== "Asia/Tokyo") when += " (" + zone.split("/").pop().replace(/_/g, " ") + " time)";
  const place = words(s.place);
  const detail = words(s.detail);
  const where = isWords(place) ? place : isWords(detail) ? detail : "place not set";
  const out = [title, when, "Meet: " + where];
  const sign = words(s.signJp);
  if (sign) out.push(sign);
  return out.join("\n");
}
