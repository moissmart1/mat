/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The ride card (2026-12-11, look A, the reserved-seat ticket): a train or
// bus ticket face drawn in type from one typed line on the stop, Stops.ride.
// Pure: no DOM, no storage, no clock.
//
// The line is key=value pairs split by ";" (keys in any case, spaces round
// keys and values trimmed, unknown keys ignored, order free). It is the only
// thing the card reads besides the stop's own date and time: never a sentence
// (gettingThere, note, tkSeat). No board= on it, no card: the stop is as before.
// A key that breaks its rule is dropped; the rest still prints.
//
// parseRide(text) -> null | { board, en, kind, from:{jp,en}, to:{jp,en}, arr,
//   track, car, seats:[{seat, who}], gate, fare, noic, off, walk, miss }
// rideCard(stop, stops, me, people) -> null | { id, date, time, kind, band,
//   board, en, from, to, arr, track, car, seat:{ mode, mine, others, all },
//   gate, chips, off, change, line, rest }
//   people: the trip's names, in trip order.
//   seat.mode: "mine" when a seat names this phone's person, "ours" when
//   there are seats but none of them is this phone's, "none" with no seats.
//   Names are never filled in by trip order.
//   line: "08:11 · Track 23 · Car 3 · 16A"; rest: the same without the time.
// isRide(stop): the stop has a ride line with a board.

import { stopsFor, minutesOf } from "./plan.js";
import { sameName } from "./tickets.js";

const KINDS = ["shinkansen", "express", "train", "bus"];
const GATES = ["suica", "ic", "paper", "cash", "voucher"];
const LIMIT = { board: 30, en: 40, from: 30, to: 30, track: 8, car: 4, seats: 80, fare: 12, off: 90, walk: 90, miss: 60 };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const len = (v) => [...v].length;

// "東京 Tokyo" -> { jp: "東京", en: "Tokyo" }: Japanese is all before the first ASCII letter.
function halves(v) {
  const i = v.search(/[A-Za-z]/);
  if (i === -1) return { jp: v.trim(), en: "" };
  return { jp: v.slice(0, i).trim(), en: v.slice(i).trim() };
}

// "16A, 16B Mika": each entry a seat (a row number, then A to E) and maybe a
// name. Any entry that is not (an empty one, a name first, a missing comma
// that leaves a second seat inside a name) drops them all: [].
const SEAT = /^\d{1,3}[A-E]$/i;
function seatList(v) {
  const out = [];
  for (const part of v.split(",").map((p) => p.trim())) {
    const words = part.split(/\s+/);
    if (!SEAT.test(words[0]) || words.slice(1).some((w) => SEAT.test(w))) return [];
    out.push({ seat: words[0], who: words.slice(1).join(" ") });
  }
  return out;
}

export function parseRide(text) {
  if (typeof text !== "string" || text.trim() === "") return null;
  const raw = {};
  const twice = new Set();
  for (const part of text.split(";")) {
    const at = part.indexOf("=");
    if (at === -1) continue;
    const key = part.slice(0, at).trim().toLowerCase();
    const value = part.slice(at + 1).trim();
    if (!key) continue;
    if (Object.hasOwn(raw, key)) twice.add(key);
    raw[key] = value;
  }
  // A key given twice is dropped: never a guess at which one was meant.
  for (const key of twice) delete raw[key];
  const fits = (k) => typeof raw[k] === "string" && raw[k] !== "" && (!LIMIT[k] || len(raw[k]) <= LIMIT[k]);
  if (!fits("board")) return null;
  const text_ = (k) => (fits(k) ? raw[k] : "");
  const kind = KINDS.includes(String(raw.kind || "").toLowerCase()) ? raw.kind.toLowerCase() : "train";
  const gate = GATES.includes(String(raw.gate || "").toLowerCase()) ? raw.gate.toLowerCase() : "";
  return {
    board: raw.board,
    en: text_("en"),
    kind,
    from: fits("from") ? halves(raw.from) : { jp: "", en: "" },
    to: fits("to") ? halves(raw.to) : { jp: "", en: "" },
    arr: TIME.test(raw.arr || "") ? raw.arr : "",
    track: text_("track"),
    car: text_("car"),
    seats: fits("seats") ? seatList(raw.seats) : [],
    gate,
    fare: text_("fare"),
    noic: String(raw.noic || "").toLowerCase() === "yes",
    off: text_("off"),
    walk: text_("walk"),
    miss: text_("miss"),
  };
}

// A flight (a boarding pass in the airline's app) is never a ride card, whatever its cell says.
const rideOf = (stop) => (stop && !stop.deleted && stop.tkLater !== "boarding" ? parseRide(stop.ride) : null);

export const isRide = (stop) => rideOf(stop) !== null;

const BAND = {
  shinkansen: { jp: "新幹線", en: "Shinkansen" },
  express: { jp: "特急券", en: "Ltd Express" },
  train: { jp: "乗車券", en: "Train" },
  bus: { jp: "バス", en: "Bus" },
};

const GATE = {
  suica: { kind: "suica", big: "Suica タッチ", say: "Tap your own Suica at the gate. Your seat is on it. Nothing to show, no paper." },
  ic: { kind: "ic", big: "IC タッチ", say: "Tap any IC card. The fare comes off it." },
  voucher: { kind: "voucher", big: "引換", say: "Show the voucher at the counter first." },
};

function chipsOf(r) {
  const out = [];
  const cashy = r.gate === "cash" || r.gate === "paper";
  if (cashy && r.fare) out.push({ text: "現金 CASH " + r.fare, style: "inv" });
  if (r.gate === "paper") out.push({ text: "きっぷ PAPER TICKET", style: "" });
  if (r.gate === "cash" && !r.fare) out.push({ text: "現金 CASH", style: "inv" });
  if (r.noic) out.push({ text: "Suica", style: "no" });
  return out;
}

// Who sits where: only what seats= says. A name is one of us only when it is
// one of the trip's people (sameName); else the seat has no name.
function seatOf(r, me, people) {
  const names = Array.isArray(people) ? people.filter((n) => typeof n === "string" && n) : [];
  const seats = r.seats.map((s) => {
    const who = s.who ? names.find((n) => sameName(n, s.who)) || "" : "";
    return { seat: s.seat, who };
  });
  const all = seats.map((s) => s.seat);
  if (!seats.length) return { mode: "none", mine: "", others: [], all };
  const mine = typeof me === "string" && me ? seats.find((s) => s.who && sameName(s.who, me)) : null;
  if (!mine) return { mode: "ours", mine: "", others: [], all };
  const rank = (s) => (s.who ? names.findIndex((n) => sameName(n, s.who)) : names.length);
  const others = seats.filter((s) => s !== mine).sort((a, b) => rank(a) - rank(b));
  return { mode: "mine", mine: mine.seat, others, all };
}

const hhmm = (v) => (typeof v === "string" && TIME.test(v.trim()) ? v.trim() : "");

export function rideCard(stop, stops, me, people) {
  const r = rideOf(stop);
  if (!r) return null;
  const seat = seatOf(r, me, people);
  const band = r.kind === "shinkansen" && r.seats.length ? { jp: "新幹線指定券", en: "Reserved seat" } : BAND[r.kind];
  const time = hhmm(stop.time);

  // The change: the next ride the same day that leaves 1 to 45 minutes after this one arrives.
  let change = null;
  const arrMin = minutesOf(r.arr);
  if (arrMin !== null && typeof stop.date === "string" && stop.date) {
    const day = stopsFor((Array.isArray(stops) ? stops : []).filter((x) => x && typeof x.id === "string"), stop.date);
    const at = day.findIndex((x) => x.id === stop.id);
    for (const next of day.slice(at + 1)) {
      const nr = rideOf(next);
      const nt = minutesOf(hhmm(next.time));
      if (!nr || nt === null) continue;
      const min = nt - arrMin;
      if (min >= 1 && min <= 45) {
        change = { id: next.id, min, time: hhmm(next.time), board: nr.board, to: nr.to, walk: nr.walk, chips: chipsOf(nr), miss: nr.miss };
        break;
      }
    }
  }

  const seatText = seat.mode === "mine" ? seat.mine : seat.all.join(" ");
  const rest = [r.track && "Track " + r.track, r.car && "Car " + r.car, seatText].filter(Boolean);
  return {
    id: stop.id,
    date: typeof stop.date === "string" ? stop.date : "",
    time,
    kind: r.kind,
    band: { ...band },
    board: r.board,
    en: r.en,
    from: r.from,
    to: r.to,
    arr: r.arr,
    track: r.track,
    car: r.car,
    seat,
    gate: GATE[r.gate] ? { ...GATE[r.gate] } : null,
    gateWord: r.gate,
    chips: chipsOf(r),
    off: r.off,
    change,
    line: [time, ...rest].filter(Boolean).join(" · "),
    rest: rest.join(" · "),
  };
}
