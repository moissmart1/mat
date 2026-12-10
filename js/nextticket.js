/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Your next ticket, standing in the slot above the bar on Days (issue #83,
// option C, the owner's pick on 2026-11-21): the words for it. Pure: no DOM, no
// storage, no clock of its own (callers pass the instant).
//
// The ticket is yours (fix round, the coordinator's rule after the owner's "Aron
// should never be lost"): the first ticket not yet used, in the pass case's
// order (js/passcase.js), where you have a code of your own, or there is one
// for all of us (a booking is never a ticket: version 50). A stop before it where others
// have codes and you have none is said in one line in place of the label
// ("No code for you at Shibuya Sky · Sat"), so you find out before the gate.
// With no such ticket of yours at all, the slot holds the next ticket as the
// pass case's window does (a stop where you have none says so). A used ticket
// is never in it; it works before the trip too.
//
// slotModel(state, nowMs, { have, here }) -> null, or
//   { id, whose, label: { jp, en }, tag, title, line, lineWhose, aria, colour, ink, warn }
// - null: no trip key, the tickets not loaded, no ticket at all, every one
//   used (the trip over too).
// - whose: js/tickets.js whoseOf ({ kind, seat, holders, count }).
// - label: the small line over the title (jp is decoration, not read out).
// - tag: "こんど" on the trip when the ticket is the day's next stop (the
//   Tickets tab's window, as Days marks it), else "".
// - title: the stop's title ("Ticket" when it has none).
// - line: the second line: another day "Sat Dec 12 · 14:00 · Car 7 · 10B";
//   today, the leave line when there is one (the case's own words), else
//   "14:00 · seat" ("Today · seat" with no time); whose none says "none for
//   you yet" in place of the seat.
// - warn: null, or { id, title, when, text } for the earlier stop where you
//   have no code: text "No code for you at <title> · <when>", when its
//   weekday and day of the month as the pockets print it ("Mon 14"), or
//   today its time ("14:00", "today" with none).
// - lineWhose: while warned, whose your ticket is in words ("Yours", "All of
//   us"), and line then starts with it ("Yours · Tue Dec 15 ·
//   18:00"), since the warning stands in the label's place; else "".
// - aria: the button's label, whose in words, then the warning.
// - colour, ink: the day's line colour and the ink on it (the band).
// - A ride (js/ride.js, the ticket's ride): title is the board's words and
//   "from → to"; line is the day (another day) then the card's line
//   ("Sat Dec 12 · 08:11 · Track 23 · Car 3 · 16A"), or today the card's line,
//   or the leave line followed by the track, car and seat.

import { passCase } from "./passcase.js";
import { dayHead } from "./format.js";
import { tripNow, nextLine, hereLine, minutesOf, tidyLine } from "./plan.js";

export const LABELS = {
  mine: { jp: "あなたの切符", en: "Your next ticket" },
  all: { jp: "全員", en: "Next ticket · all of us" },
  none: { jp: "つぎの切符", en: "Next ticket" },
};
const ARIA = {
  mine: "Show your ticket: ",
  all: "Show the ticket for all of us: ",
  none: "Show ticket: ",
};
export const NONE_YET = "none for you yet";
// Whose the ticket is, in words, at the start of the second line while a warning has the label's place.
const WHOSE_WORD = { mine: "Yours", all: "All of us" };

const join = (parts, by) => parts.filter(Boolean).join(by);

export function slotModel(s, nowMs, { have = () => false, here = null } = {}) {
  if (!s || s.status !== "ready") return null;
  const c = passCase(s, nowMs, { have, here });
  // Only what has a picture (issue #125: a ticket still to come, in an app or
  // collected there, stands in the case's window but never here).
  const ahead = [c.next, ...c.today, ...c.later].filter((x) => x && !x.later);
  if (!ahead.length) return null;
  // Yours: the first not yet used that is not a stop where only others have codes.
  const at = ahead.findIndex((x) => !x.whose || x.whose.kind !== "none");
  const t = at === -1 ? ahead[0] : ahead[at];
  const skipped = at > 0 ? ahead[0] : null;
  // Its leave line, when it is today's and not the window's (the case's own rule).
  let lead = t.lead;
  if (t !== c.next && t.date === c.date && t.time) {
    const stop = (Array.isArray(s.stops) ? s.stops : []).find((x) => x && x.id === t.id);
    const now = tripNow(s, nowMs);
    if (stop && minutesOf(stop.time) !== null) {
      const h = here ? hereLine(stop, now.minutes, here) : null;
      const raw = h ? h.lead : nextLine(stop, now.minutes);
      lead = raw ? tidyLine(raw) : null;
    }
  }
  const whose = t.whose || { kind: "all", seat: t.seat, holders: [], count: 0 };
  const kind = LABELS[whose.kind] ? whose.kind : "all";
  const today = t.date === c.date;
  // A ride (js/ride.js): the board's own words and its line, in place of the title and the seat.
  const r = t.ride;
  const route = r && (r.from.en || r.from.jp) && (r.to.en || r.to.jp) ? " · " + (r.from.en || r.from.jp) + " → " + (r.to.en || r.to.jp) : "";
  const title = r ? r.board + route : t.title || "Ticket";
  const seat = kind === "none" ? NONE_YET : whose.seat;

  let line;
  let when;
  if (r) {
    when = !today ? join([dayHead(t.date, []).en, t.time], " ") : lead || t.time || "today";
    line = !today ? join([dayHead(t.date, []).en, r.line], " · ") : lead ? join([lead, r.rest], " · ") : r.line || "Today";
  } else if (!today) {
    when = join([dayHead(t.date, []).en, t.time], " ");
    line = join([dayHead(t.date, []).en, t.time, seat], " · ");
  } else if (lead) {
    when = lead;
    line = join([lead, kind === "none" ? NONE_YET : ""], " · ");
  } else {
    when = t.time || "today";
    line = join([t.time || "Today", seat], " · ");
  }
  let warn = null;
  if (skipped) {
    const wt = skipped.title || "Ticket";
    const [wd, , dn] = dayHead(skipped.date, []).en.split(" ");
    const wwhen = skipped.date === c.date ? skipped.time || "today" : wd + " " + dn;
    warn = { id: skipped.id, title: wt, when: wwhen, text: "No code for you at " + wt + " · " + wwhen };
  }
  const lineWhose = warn ? WHOSE_WORD[kind] || "" : "";
  const said = r ? [r.track && "track " + r.track, r.car && "car " + r.car, r.seat.mode === "mine" ? "your seat " + r.seat.mine : r.seat.all.length ? "seats " + r.seat.all.join(", ") : ""] : [kind === "none" ? "no code for you yet" : whose.seat];
  const aria = ARIA[kind] + join([r ? r.en || r.board : title, when, ...said], ", ") +
    (skipped ? ". No code for you at " + warn.title + ", " + (skipped.date === c.date ? "today" + (skipped.time ? " " + skipped.time : "") : join([dayHead(skipped.date, []).en, skipped.time], " ")) : "");

  return {
    id: t.id,
    whose: { ...whose, kind },
    label: { ...LABELS[kind] },
    tag: c.on && today && t === ahead[0] ? "こんど" : "",
    title,
    line: lineWhose ? join([lineWhose, line], " · ") : line,
    lineWhose,
    aria,
    colour: t.colour || "",
    ink: t.ink || "",
    warn,
  };
}
