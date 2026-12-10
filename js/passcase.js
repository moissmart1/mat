/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Tickets tab (定期入れ, the pass case): which ticket stands in the
// window, what stands in each pocket, and the counts. Pure: no DOM, no
// storage, no clock of its own (callers pass the instant). It reads only what
// the phone already holds: the stops, the ticket rows and which pictures are
// kept on this phone (have). Nothing new is stored.
//
// A ticket is a stop with ticket pictures (js/tickets.js ticketMark). A stop
// with only a booking (its pages, or the facts alone: kind "bk") is not a
// ticket (version 50, 1A): no pocket, not the window, not counted. A stop
// whose real ticket is still to come (tkLater: a boarding pass in the
// airline's app, a ticket collected there, one not come yet) and that has no
// ticket picture is listed as a ticket (issue #125): later is its kind,
// status { kind: "later" }, first null; it counts, can be next, and moves to
// earlier and used by the same rules. A ticket is
// over when its stop is over by the Days screen's own rule: an earlier day, or
// today and past by isPast with the day's next stop (R38) kept. An over ticket
// is "earlier" while it is today's, or yesterday's before NIGHT_ENDS_MIN (04:00
// local, the hour a hotel night turns; issue #130): the app cannot know whether
// anyone showed it, so it stays at full strength with how long ago. It is "used"
// (the back pocket) only once that has passed: earlier days. Untimed stops
// stand after the timed ones of their day (stopsFor) and are over only once
// their day is over.
//
// passCase(state, nowMs, { have, here }) ->
//   { on, date, next, today, later, earlier, used, toCome, todayLeft, empty, hook, papers }
// - on: the trip has begun (tripStarted: from the eve when there is one): the
//   Tickets key is in the bar in Before's place. A paper never brings it
//   earlier (issue #94 fix round 1: papers are in You before the trip).
// - date: today by the Days clock (plan.js tripNow: a day in its own zone
//   is that place's). An eve's tickets stand by date as any other (day 0).
// - next: the next ticket not yet used (soonest first), or null.
// - today / later: the other tickets not yet used, today's and later days',
//   soonest first (the window's is in neither).
// - earlier: the tickets whose time has gone today (and yesterday's until
//   04:00 local), most recent first, each with ago (null when untimed). Still
//   shown, not used.
// - used: the tickets of earlier days, most recent first.
// - toCome: every ticket not yet used (the window's too).
// - todayLeft: today's not yet used (the window's too, when it is today's):
//   the key's badge.
// - empty: no stop has a ticket and there is no paper (or the tickets are not loaded yet).
// - tickets: true when some stop has a ticket (absent otherwise).
// - papers: the papers for the whole trip (issue #94), in the order added:
//   { id, kind, jp (保険 通信 周遊券 旅券 書類), title, note, status (as a
//   ticket's, null with no picture yet), first, whose (null with none) }.
//   Never in toCome, todayLeft or the badge; never next or used.
// Each ticket: { id, date, time, title, detail, seat, day, line, colour,
//   status: { kind: "have" | "needs" | "later", label, ref }, first, lead,
//   whose, ago, later, ref, name, ride }
// - ride: a ticket's ride card (js/ride.js rideCard) when its stop has a ride
//   line, else null. It changes no order, pocket or count.
// - later: "boarding" | "pickup" | "later" for a ticket still to come, else "".
// - ref, name: the stop's booking reference and the name it is under.
// - booking: a ticket still to come that also has a booking to show (its
//   pages or facts, js/tickets.js bookingOf), else false.
// - first: the first picture's id (the stub's first: this phone's person's
//   own, else the one for everyone; js/tickets.js openOrder) when it is on
//   this phone, else null.
// - ago: an earlier ticket's minutes since its time (counted across midnight
//   for yesterday's), else null.
// - lead: the window's only: the leave line, on one line (plan.js tidyLine), for
//   today's next stop (travel minutes, or where the phone is), else null.
// - whose: whose it is for this phone's person (js/tickets.js whoseOf):
//   { kind: "mine" | "all" | "none", seat, holders, count }.
// - hook: the stay shown tonight (stayShownFor, so before 04:00 last night's)
//   when it has a booking (stayMark), as { id, name, ref, n, total, state,
//   mark } (nightOf), else null. It changes nothing else: a stay's pictures
//   are never in the window, a pocket or a count.

import { tripNow, stopsFor, nextStopId, isPast, minutesOf, stopMin, nextLine, hereLine, header, stayShownFor, nightOf, dayBefore, NIGHT_ENDS_MIN, tidyLine } from "./plan.js";
import { ticketMark, stayMark, detailShown, whoseOf, openOrder, sameName, lineSeatFor, paperPictures, paperMark, paperWhose } from "./tickets.js";
import { rideCard } from "./ride.js";

const str = (v) => (typeof v === "string" ? v.trim() : "");
const list = (v) => (Array.isArray(v) ? v : []);
// The trip has begun by the Days clock (tripNow): from the evening before
// the first day when there is one (state.eves), else from the first day
// (and the trip is loaded).
export function tripStarted(s, nowMs) {
  if (!s || s.status !== "ready" || !s.trip || typeof s.trip.start !== "string" || !s.trip.start) return false;
  const eve = list(s.eves).find((d) => d && typeof d.date === "string" && d.date);
  return tripNow(s, nowMs).date >= (eve ? eve.date : s.trip.start);
}

// The status line of a ticket, from its 券 mark.
function statusOf(mark) {
  return { kind: mark.saved ? "have" : "needs", label: mark.label, ref: "" };
}

// The first picture: the one the stub opens on (js/tickets.js openOrder:
// this phone's person's own, else the one for everyone, issue #127).
function firstPicture(pics, me, people, have) {
  const first = openOrder(pics, me, people, have)[0];
  return first && have(first.id) ? first.id : null;
}

// Whose a ticket still to come is (no picture to say it): all of us when the
// booking is under another of us (the name's first word is one of the
// people's), else yours (under your name, or no name: each has their own
// boarding pass in the app).
function laterWhose(stop, me, people) {
  const first = str(stop.tkName).split(/\s+/)[0];
  const other = first && !sameName(first, me) && people.some((n) => sameName(n, first));
  // The booking line's seat by the one rule (lineSeatFor, #170): the holder's on theirs only;
  // a line naming none of us is the group's, said so; never one person's seat as another's.
  return { kind: other ? "all" : "mine", seat: lineSeatFor(stop, me, people), holders: [], count: 0 };
}

// A paper's kind in the case's kanji (issue #94).
export const PAPER_JP = { insurance: "保険", esim: "通信", pass: "周遊券", passport: "旅券", other: "書類" };
const livePapers = (s) => (s && s.status === "ready" ? list(s.papers).filter((p) => p && typeof p.id === "string" && p.id && !p.deleted) : []);

export function passCase(s, nowMs, { have = () => false, here = null } = {}) {
  const now = tripNow(s, nowMs);
  const papers = livePapers(s);
  // The Tickets tab is there from the trip's start (the eve when there is one). Before it,
  // papers are reached from You (fix round 1, the owner 2026-11-30): Before keeps its key.
  const out = { on: tripStarted(s, nowMs), date: now.date, next: null, today: [], later: [], earlier: [], used: [], toCome: 0, todayLeft: 0, empty: true, hook: null, papers: [] };
  if (!s || s.status !== "ready" || s.ticketsReady !== true) return out;

  const days = list(s.days).filter((d) => d && typeof d.date === "string");
  const stops = list(s.stops).filter((x) => x && typeof x.id === "string" && x.id && typeof x.date === "string" && x.date && !x.deleted);
  const tickets = list(s.tickets).filter((t) => t && typeof t.id === "string" && t.id);
  const people = list(s.people).map((p) => (p && typeof p.name === "string" ? p.name : "")).filter(Boolean);
  const me = typeof s.me === "string" ? s.me : "";

  // The hook: tonight's stay, when it has a booking (before the case's own tickets, so it shows with none).
  const clock = { today: now.date, minutes: now.minutes };
  const stay = stayShownFor(list(s.stays).filter((x) => x && typeof x.id === "string" && x.id), now.date, clock);
  const stayM = stay ? stayMark(stay, tickets, have) : null;
  if (stayM) {
    const night = nightOf(stay, clock);
    out.hook = { id: stay.id, name: str(stay.name) || str(stay.nameJp), ref: str(stay.tkRef), n: night.n, total: night.total, state: night.state, mark: stayM };
  }
  // The papers for the whole trip, in the order added: never counted, never next or used.
  out.papers = papers.map((p) => {
    const mark = paperMark(p, tickets, have);
    return {
      id: p.id,
      kind: PAPER_JP[p.kind] ? p.kind : "other",
      jp: PAPER_JP[p.kind] || PAPER_JP.other,
      title: str(p.title),
      note: str(p.note),
      status: mark ? statusOf(mark) : null,
      first: mark ? firstPicture(paperPictures(p, tickets, have), me, people, have) : null,
      whose: paperWhose(p, tickets, me, people),
    };
  });
  if (out.papers.length) out.empty = false;
  const dates = [...new Set(stops.map((x) => x.date))].sort();

  // Every ticket, in the order of the trip: by day, then the Days screen's order.
  const all = [];
  for (const date of dates) {
    const dayStops = stopsFor(stops, date);
    const nextId = date === now.date ? nextStopId(dayStops, now.minutes) : null;
    const di = days.findIndex((d) => d.date === date);
    const h = header(di >= 0 ? days[di] : { date });
    for (const stop of dayStops) {
      const mark = ticketMark(stop, tickets, have);
      // A booking alone is not a ticket; a real ticket still to come has its place (issue #125).
      if (!mark || (mark.kind === "bk" && !mark.later)) continue;
      const later = mark.kind === "bk" ? mark.later : "";
      const pics = tickets.filter((p) => p.stop === stop.id);
      const used = date < now.date || (date === now.date && isPast(stop, now.minutes, nextId));
      // Yesterday's stay earlier until the night turns (04:00 local).
      const lastNight = date === dayBefore(now.date) && now.minutes < NIGHT_ENDS_MIN;
      const earlier = used && (date === now.date || lastNight);
      all.push({
        used,
        earlier,
        stop,
        t: {
          id: stop.id,
          date,
          time: minutesOf(stop.time) === null ? "" : stop.time,
          title: str(stop.title),
          detail: detailShown(stop, later ? null : whoseOf(stop, pics, me, people), now.date),
          seat: str(stop.tkSeat),
          day: di >= 0 ? di + 1 : 0,
          line: h.line,
          colour: h.colour,
          ink: h.ink,
          status: later ? { kind: "later", label: "", ref: "" } : statusOf(mark),
          first: later ? null : firstPicture(pics, me, people, have),
          lead: null,
          whose: later ? laterWhose(stop, me, people) : whoseOf(stop, pics, me, people),
          later,
          ref: str(stop.tkRef),
          name: str(stop.tkName),
          booking: !!later && !!mark.bk,
          ago: earlier && stopMin(stop) !== null ? Math.max(0, now.minutes + (date === now.date ? 0 : 1440) - stopMin(stop)) : null,
          // A train or bus with a ride line (js/ride.js): its card, drawn in type; else null.
          ride: later ? null : rideCard(stop, dayStops, me, people),
        },
      });
    }
  }
  if (!all.length) return out;
  out.empty = false;
  out.tickets = true;

  const ahead = all.filter((x) => !x.used);
  out.earlier = all.filter((x) => x.earlier).reverse().map((x) => x.t);
  out.used = all.filter((x) => x.used && !x.earlier).reverse().map((x) => x.t);
  out.toCome = ahead.length;
  out.todayLeft = ahead.filter((x) => x.t.date === now.date).length;
  if (ahead.length) {
    const first = ahead[0];
    if (first.t.date === now.date && first.t.time) {
      const h = here ? hereLine(first.stop, now.minutes, here) : null;
      const line = h ? h.lead : nextLine(first.stop, now.minutes);
      first.t.lead = line ? tidyLine(line) : null;
    }
    out.next = first.t;
    for (const x of ahead.slice(1)) (x.t.date === now.date ? out.today : out.later).push(x.t);
  }
  return out;
}

// The empty window's second line: it points at the pocket(s) that hold tickets.
export function emptyWindowWords(c) {
  if (c.earlier.length && c.used.length) return "The earlier ones are in the pockets below.";
  if (c.earlier.length) return "Today's earlier ones are in the pocket below.";
  return "Earlier days are in the back pocket below.";
}
