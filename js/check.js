/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The owner's trip check (issue 86): what the trip is still missing. Pure: no
// DOM, no storage, no clock of its own (the caller gives the time).
//
// missing(state, nowMs) -> lines, each
//   { id, kind, date, time, label, title, why, open }
// Only what is still ahead counts (nothing dated before today, the trip's
// own zone, as js/ready.js reckons it). The kinds:
//   night         a night with no stay (a run of them is one line); not a
//                 night on a long-haul flight (the next day's zone is 3 hours
//                 or more away from this day's, by UTC offset)
//   stay-jp       a stay with neither a Japanese name nor an address; only
//                 when its first night falls on a day in Japan's zone
//   stay-booking  a stay with no booking number and no picture
//   ticket        a fixed-time stop with no picture and no facts; not when
//                 its cost line says free (the word, or an amount of 0)
//   flightmark    (#180 C) a stop from today on with ticket pictures that looks like a flight (its title or detail
//                 says flight, air, a plane sign or a flight number as typed, or it is the last timed stop of a
//                 day with a long-haul night) and is not marked Boarding pass; why "Looks like a flight, not
//                 marked Boarding pass"; a tap opens the stop at its Ticket part, where the mark is set. A guess
//                 is fine: it only asks the owner
//   codes         a stop with per-person codes, some people holding none
//   place         a fixed-time stop with no place and no position
//   note          (#137) a stop today or tomorrow whose note or detail still
//                 says "not confirmed", "unconfirmed", "not picked", "not
//                 booked", "to confirm" or "TBC" (any case, as whole words:
//                 "Notconfirmedly" and "unconfirmedly" are not matched);
//                 the why quotes the words as the note has them
//   papers        (#139) an international arrival day (a day in Japan's zone
//                 right after a row in another zone; "Japan" and any spelling
//                 of Asia/Tokyo are the same zone), from 3 days before it to
//                 the day itself, while some trip person has no arrival paper
//                 of their own in Papers: a picture with their name on a paper
//                 of kind "other" (the only kind an arrival form can be filed
//                 under; an insurance card, eSIM, rail pass or passport copy
//                 never is). A picture for everyone does not count (the
//                 arrival QR is each person's own). Papers are for the whole
//                 trip (they carry no day). One line for the day, naming
//                 everyone missing; only once the tickets and papers are loaded
//   etransfer     (#166) someone owed money on the slip with no e-Transfer
//                 address: nobody can pay them; dated today; a tap opens
//                 Money, or You at the address when it is the owner's own
//   entry         (#136) a self check-in stay whose first night is today or
//                 in the next 2 days, with nothing typed in how to get in;
//                 a tap opens Edit stay at Getting in
//   selfcheck     (#178) a stay not marked self check-in whose note or name
//                 reads like one ("no front desk", "keypad", "door code"...),
//                 first night today or in the next 4 days; a tap opens Edit
//                 stay at Getting in
//   late          (#159) a stay whose note gives the time check-in closes
//                 ("check-in closes 18:00", "until 6pm", "15:00-18:00"), with
//                 the arrival there on the first night after it; first night
//                 today or in the next 4 days; a tap opens the hotel card.
//                 The arrival: the first timed stop that names the stay or is
//                 within 1 km of its pin, else the first that says check-in
//                 or arrive; a travel leg (bus, train, a route) with minutes
//                 to get there arrives that many minutes after its time
//   pin           (#160) a stay whose pin is more than 3 km from the nearest
//                 stop with a position on its first night or the day after;
//                 any stay still ahead; a tap opens the hotel card (the pin
//                 comes from the planner: the card's Map shows where it is)
//   phone         (#179) a stay whose note gives a phone number and none of
//                 them is the one Call dials (numbers starting +, 0 or "(",
//                 9 digits or more; +81 read as 0, +1 dropped); from 4 days
//                 before the first night to the last; a tap opens Edit stay
// open says what a tap opens: { type: "day", date } | { type: "stay", id } |
// { type: "stay-edit", id, to? } | { type: "stop", id } | { type: "papers" } |
// { type: "money" } | { type: "you-mail" }.
// ownerOf(state): this phone is on the first person's own link.
//
// The roll call (issue 96), from state.roll (the owner's load only):
// rollRow(entry, { owner, ownReady, stamp, book }): one person's row, as words.
// The second column is the person's stamp of the book's issue stamp (stamp
// zero, version 51): rollStamps(state) -> Map(name -> { who, seed, at, day }),
// day dated where the group is (groupDay, the backend's seenDay rule).
// shortDay(date): "Nov 25"; stampDay(date): "11.25" (the date string alone).

import { tripNow, stayFor, nightOf, minutesOf, zoneOf, instantOf, looksLikeFlight, stopsFor } from "./plan.js";
import { ticketKinds, ticketMark, whoseOf, stayPictures, paperPictures, sameName } from "./tickets.js";
import { point, metres, distanceText } from "./geo.js";
import { departureDay, groupDay, usableDefs } from "./stampbook.js";
import { owedList, tripSimplify } from "./money.js";
import { dollars } from "./format.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v) => (typeof v === "string" ? v.trim() : "");
const list = (v) => (Array.isArray(v) ? v : []);

const dayPlus = (date, n) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

export function ownerOf(s) {
  if (!s || s.personal !== true || typeof s.me !== "string" || !s.me) return false;
  const first = list(s.people)[0];
  return !!first && sameName(first.name, s.me);
}

const JAPAN_ZONE = "Asia/Tokyo";
// The zone of a date's row (eves and days); the trip's own when there is none.
const zoneOn = (s, date) => zoneOf(s.trip, list(s.eves).concat(list(s.days)).find((d) => d && d.date === date));
// A zone's offset from UTC, in minutes, around noon of that date.
const offsetMin = (zone, date) => {
  const noon = Date.parse(date + "T12:00:00Z");
  return Math.round((noon - instantOf(zone, date, 720)) / 60000);
};
// Crossing an ocean overnight: day d and day d+1 sit 3 hours or more apart.
const flightNight = (s, date) => Math.abs(offsetMin(zoneOn(s, dayPlus(date, 1)), date) - offsetMin(zoneOn(s, date), date)) >= 180;
// A cost line that says free: the whole word, or an amount of exactly 0.
const FREE_RE = /(?<![\w-])free(?![\w-])|[¥$]\s?0(?![\d,.]*\d)/i;
// Any amount above zero: a ¥, ￥ or $ sign (CA$15 too) before a number, or a number before 円 or yen.
const PAID_RE = /[¥￥$]\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s?(?:円|yen\b)/gi;
// Free only when the cost line says the thing itself is free and carries no paid amount ("free cancellation" beside ¥3,000 is not free).
const isFree = (detail) => {
  if (!FREE_RE.test(detail)) return false;
  for (const m of detail.matchAll(PAID_RE)) if (Number((m[1] || m[2]).replace(/,/g, "")) > 0) return false;
  return true;
};

const STAY_LABEL = "宿泊 Stay";
const TICKET_LABEL = "券 Ticket";
const FLIGHT_LABEL = "航空券 Flight";
const PLACE_LABEL = "行先 Place";
const NOTE_LABEL = "備考 Note";
const PAPERS_LABEL = "書類 Documents";
const ENTRY_LABEL = "入室 Entry";
const PAY_LABEL = "振込先 e-Transfer";
// The order of one date's lines: the day's papers and stays', then the stops'.
const RANK = { papers: 0, night: 1, "stay-jp": 2, "stay-booking": 3, entry: 4, ticket: 5, codes: 6, place: 7, note: 8, etransfer: 9 };
// How far ahead a self check-in stay with no entry is listed (#136): its first night today or in the next 2 days.
const ENTRY_AHEAD = 2;
// The stay kinds added in simfix 3 (#178, #159, #160, #179): after entry.
const SIMFIX3_RANK = { selfcheck: 4.1, late: 4.2, pin: 4.3, phone: 4.4 };
Object.assign(RANK, SIMFIX3_RANK);

// A note that may have gone stale (#137): whole words, any case, any spacing.
const STALE_RE = /(?<![\p{L}\p{N}])(?:not\s+confirmed|unconfirmed|not\s+picked|not\s+booked|to\s+confirm|tbc)(?![\p{L}\p{N}])/iu;
// The words a stop's note or detail still says, as written (spaces made single), or "".
export function staleWords(stop) {
  for (const v of [stop && stop.note, stop && stop.detail]) {
    const m = typeof v === "string" ? v.match(STALE_RE) : null;
    if (m) return m[0].replace(/\s+/g, " ");
  }
  return "";
}

// Japan's zone however the Sheet spells it: "Asia/Tokyo" in any case, its
// alias "Japan", or any id the engine resolves to Asia/Tokyo (fix round 1, M6).
const JAPAN_NAMES = ["asia/tokyo", "japan"];
const inJapan = (zone) => {
  const z = String(zone || "").trim();
  if (JAPAN_NAMES.includes(z.toLowerCase())) return true;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: z }).resolvedOptions().timeZone === JAPAN_ZONE;
  } catch {
    return false;
  }
};
// The paper kinds that are never the arrival form (js/views/papersheet.js);
// "other", and a kind this phone does not know, can be (fix round 1, I2).
const NOT_ARRIVAL = ["insurance", "esim", "pass", "passport"];

// The international arrival days (#139): each row in Japan's zone whose row
// before it (eves and days, by date) is in another zone.
export function arrivalDays(s) {
  const rows = list(s && s.eves)
    .concat(list(s && s.days))
    .filter((d) => d && typeof d.date === "string" && DATE_RE.test(d.date))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].date === rows[i - 1].date) continue;
    if (inJapan(zoneOf(s.trip, rows[i])) && !inJapan(zoneOf(s.trip, rows[i - 1]))) out.push(rows[i].date);
  }
  return out;
}
const PAPERS_AHEAD = 3;

// "A", "A and B", "A, B and C".
const nameList = (names) => (names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1]);
const nameOf = (stay) => (stay ? str(stay.name) || str(stay.nameJp) : "");

// The last timed stop of its day (a long-haul flight leaves at the end of it).
const lastTimed = (s, stop) => {
  const day = stopsFor(list(s.stops).filter((x) => x && typeof x.id === "string"), stop.date).filter((x) => minutesOf(x.time) !== null);
  return day.length > 0 && day[day.length - 1].id === stop.id;
};

export function missing(s, nowMs) {
  if (!s || typeof s !== "object") return [];
  const today = tripNow(s, nowMs).date;
  const out = [];
  const people = list(s.people).map((p) => (p && typeof p.name === "string" ? p.name.trim() : "")).filter(Boolean);
  const tickets = list(s.tickets);
  const stays = list(s.stays).filter((x) => x && typeof x === "object");

  // 1. Nights with no stay: every date from the first row (the eves too) to
  // the day before the last row, from today on.
  const dates = list(s.eves)
    .concat(list(s.days))
    .map((d) => (d && typeof d.date === "string" ? d.date : ""))
    .filter((d) => DATE_RE.test(d))
    .sort();
  if (dates.length > 1) {
    const last = dates[dates.length - 1];
    const bare = [];
    for (let d = dates[0]; d < last; d = dayPlus(d, 1)) if (d >= today && !stayFor(stays, d) && !flightNight(s, d)) bare.push(d);
    for (let i = 0; i < bare.length; ) {
      let j = i;
      while (j + 1 < bare.length && bare[j + 1] === dayPlus(bare[j], 1)) j += 1;
      const run = bare.slice(i, j + 1);
      i = j + 1;
      const before = nameOf(stayFor(stays, dayPlus(run[0], -1)));
      const after = nameOf(stayFor(stays, dayPlus(run[run.length - 1], 1)));
      out.push({
        id: "night:" + run[0],
        kind: "night",
        date: run[0],
        time: "",
        label: STAY_LABEL,
        title: run.length === 1 ? "No stay for this night" : "No stay for " + run.length + " nights",
        why: before && after ? "Between " + before + " and " + after : before ? "After " + before : after ? "Before " + after : "No stays yet",
        open: { type: "day", date: run[0] },
      });
    }
  }

  // 2 and 3. Stays still ahead.
  for (const stay of stays) {
    if (stay.deleted || typeof stay.id !== "string" || !stay.id) continue;
    const first = str(stay.firstNight);
    const lastNight = str(stay.lastNight);
    if (!DATE_RE.test(first) || !DATE_RE.test(lastNight) || lastNight < first || lastNight < today) continue;
    const total = nightOf(stay, {}).total;
    const title = (nameOf(stay) || "A stay") + ", " + total + (total === 1 ? " night" : " nights");
    const date = first > today ? first : today;
    if (!str(stay.nameJp) && !str(stay.addressJp) && zoneOn(s, first) === JAPAN_ZONE) {
      out.push({ id: "stay-jp:" + stay.id, kind: "stay-jp", date, time: "", label: STAY_LABEL, title, why: "No Japanese name or address: nothing to show a driver", open: { type: "stay", id: stay.id } });
    }
    const pics = s.ticketsReady === true ? stayPictures(stay, tickets) : [];
    if (!str(stay.tkRef) && !pics.length) {
      out.push({ id: "stay-booking:" + stay.id, kind: "stay-booking", date, time: "", label: STAY_LABEL, title, why: "No booking number or page", open: { type: "stay-edit", id: stay.id } });
    }
    // Self check-in with nothing typed in how to get in (#136), from 2 days before the first night.
    if (stay.selfCheckin === true && !str(stay.entry) && first >= today && first <= dayPlus(today, ENTRY_AHEAD)) {
      out.push({ id: "entry:" + stay.id, kind: "entry", date: first, time: "", label: ENTRY_LABEL, title, why: "No entry code in MAT yet", open: { type: "stay-edit", id: stay.id, to: "entry" } });
    }
    // Arriving after check-in closes (#159), from 4 days before the first night.
    if (first >= today && first <= dayPlus(today, STAY_AHEAD)) {
      const closes = checkinCloses(stay.note);
      const arrives = closes === null ? null : arrivalAt(s, stay);
      if (arrives !== null && arrives > closes) {
        out.push({ id: "late:" + stay.id, kind: "late", date: first, time: "", label: STAY_LABEL, title, why: "Arrival " + hhmm(arrives) + " is after check-in closes at " + hhmm(closes) + ": contact the property.", open: { type: "stay", id: stay.id } });
      }
    }
    // The stay's pin far from that night's stops (#160).
    const gap = pinGap(s, stay);
    if (gap > PIN_FAR_M) {
      out.push({ id: "pin:" + stay.id, kind: "pin", date, time: "", label: STAY_LABEL, title, why: "The saved pin is " + distanceText(gap) + " from this night’s stops. Right place?", open: { type: "stay", id: stay.id } });
    }
    // The note gives another phone number than Call (#179), from 4 days before the first night.
    if (first <= dayPlus(today, STAY_AHEAD) && otherPhone(stay)) {
      out.push({ id: "phone:" + stay.id, kind: "phone", date, time: "", label: STAY_LABEL, title, why: "The note gives another phone number than Call. Which is right?", open: { type: "stay-edit", id: stay.id } });
    }
    // Reads like self check-in but not marked so (#178), from 4 days before the first night.
    if (stay.selfCheckin !== true && first >= today && first <= dayPlus(today, STAY_AHEAD) && readsSelfCheckin(stay)) {
      out.push({ id: "selfcheck:" + stay.id, kind: "selfcheck", date: first, time: "", label: ENTRY_LABEL, title, why: "Looks like self check-in: tick it so the entry code has a place.", open: { type: "stay-edit", id: stay.id, to: "entry" } });
    }
  }

  // 4 to 6. Stops still ahead.
  for (const stop of list(s.stops)) {
    if (!stop || stop.deleted || typeof stop.id !== "string" || !stop.id || typeof stop.date !== "string" || stop.date < today) continue;
    const time = str(stop.time);
    const title = (str(stop.title) || "A stop") + (time ? ", " + time : "");
    const mine = tickets.filter((t) => t && t.stop === stop.id && typeof t.id === "string" && t.id && !t.gone);
    const base = { date: stop.date, time, title, open: { type: "stop", id: stop.id } };
    if (stop.fixed === true && !isFree(str(stop.detail)) && !mine.length && !ticketMark(stop, tickets, () => true)) {
      out.push({ ...base, id: "ticket:" + stop.id, kind: "ticket", label: TICKET_LABEL, why: "Fixed time, no ticket or reference" });
    }
    const k = ticketKinds(mine);
    // Ticket pictures that look like a flight's, with the stop not marked Boarding pass (#180 C).
    if (k.kind && stop.tkLater !== "boarding" && (looksLikeFlight(stop) || (flightNight(s, stop.date) && lastTimed(s, stop)))) {
      out.push({ ...base, id: "flightmark:" + stop.id, kind: "flightmark", label: FLIGHT_LABEL, why: "Looks like a flight, not marked Boarding pass", open: { type: "stop", id: stop.id, at: "ticket" } });
    }
    if (k.kind === "pp" && !k.list.some((t) => !str(t.who))) {
      const holders = whoseOf(stop, tickets, "", people).holders;
      const others = people.filter((n) => !holders.some((h) => sameName(h, n)));
      if (others.length) {
        const who = holders.length === 1 ? "A code for " + holders[0] : "Codes for " + nameList(holders);
        out.push({ ...base, id: "codes:" + stop.id, kind: "codes", label: TICKET_LABEL, why: who + ", none for " + nameList(others) });
      }
    }
    if (stop.fixed === true && !str(stop.place) && !point(stop)) {
      out.push({ ...base, id: "place:" + stop.id, kind: "place", label: PLACE_LABEL, why: "No place: Directions has only the name to go on" });
    }
  }

  // 7. A stop today or tomorrow whose note still says it is not confirmed (#137).
  const tomorrow = dayPlus(today, 1);
  for (const stop of list(s.stops)) {
    if (!stop || stop.deleted || typeof stop.id !== "string" || !stop.id || typeof stop.date !== "string" || stop.date < today || stop.date > tomorrow) continue;
    const words = staleWords(stop);
    if (!words) continue;
    const time = str(stop.time);
    out.push({
      id: "note:" + stop.id,
      kind: "note",
      date: stop.date,
      time,
      label: NOTE_LABEL,
      title: (str(stop.title) || "A stop") + (time ? ", " + time : ""),
      why: "The note still says ‘" + words + "’. Still true?",
      open: { type: "stop", id: stop.id },
    });
  }

  // 8. An arrival day in Japan with someone's arrival papers not in MAT (#139).
  if (s.ticketsReady === true && s.papersReady === true && people.length) {
    const papers = list(s.papers).filter((p) => p && typeof p.id === "string" && p.id && !p.deleted && !NOT_ARRIVAL.includes(p.kind));
    const holders = [];
    for (const p of papers) for (const t of paperPictures(p, tickets)) if (str(t.who)) holders.push(str(t.who));
    const without = people.filter((n) => !holders.some((h) => sameName(h, n)));
    if (without.length) {
      for (const date of arrivalDays(s)) {
        if (today > date || today < dayPlus(date, -PAPERS_AHEAD)) continue;
        out.push({
          id: "papers:" + date,
          kind: "papers",
          date,
          time: "",
          label: PAPERS_LABEL,
          title: "No arrival documents in MAT for " + nameList(without),
          why: "The arrival form QR can go in Documents.",
          open: { type: "papers" },
        });
      }
    }
  }

  // 9. Someone owed money with no e-Transfer address (#166): nobody can pay
  // them. What they are owed is the slip's, under the trip's Simplify setting.
  for (const l of owedNoAddress(s)) {
    out.push({
      id: "etransfer:" + l.name,
      kind: "etransfer",
      date: today,
      time: "",
      label: PAY_LABEL,
      title: l.name + " is owed " + dollars(l.cents) + " and has no e-Transfer address",
      why: l.name === s.me ? "Add it in Settings." : "Only " + l.name + " can add it, in Settings on their phone.",
      open: { type: l.name === s.me ? "you-mail" : "money" },
    });
  }

  // By date; a date's papers and stays first, then its stops by time (untimed last).
  const stayKind = (l) => l.kind === "papers" || l.kind === "night" || l.kind === "stay-jp" || l.kind === "stay-booking" || l.kind === "entry" || l.kind in SIMFIX3_RANK;
  const mins = (l) => {
    const m = minutesOf(l.time);
    return m === null || m === undefined ? Infinity : m;
  };
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return out.sort((a, b) => {
    if (a.date !== b.date) return cmp(a.date, b.date);
    const ga = stayKind(a) ? 0 : 1;
    const gb = stayKind(b) ? 0 : 1;
    if (ga !== gb) return ga - gb;
    if (ga === 0) return RANK[a.kind] - RANK[b.kind] || cmp(a.title, b.title) || cmp(a.id, b.id);
    const ma = mins(a);
    const mb = mins(b);
    if (ma !== mb) return ma < mb ? -1 : 1;
    return cmp(a.title, b.title) || cmp(a.open.id, b.open.id) || RANK[a.kind] - RANK[b.kind];
  });
}

// Everyone owed money on the slip who has no e-Transfer address (empty or
// spaces), in the trip's order: [{ name, cents }] (#166). The slip's own
// plan: live lines, the trip's one Simplify setting (#165).
export function owedNoAddress(s) {
  const people = list(s && s.people).filter((p) => p && typeof p.name === "string" && p.name);
  if (!people.length) return [];
  const names = people.map((p) => p.name);
  const live = list(s.expenses).filter((e) => e && !e.deleted);
  const owed = {};
  for (const t of owedList(names, live, list(s.payments), tripSimplify(people))) owed[t.to] = (owed[t.to] || 0) + t.cents;
  return people.filter((p) => owed[p.name] > 0 && !str(p.etransfer)).map((p) => ({ name: p.name, cents: owed[p.name] }));
}

// ---- simfix 3: what a stay's own note says (#178, #159, #160, #179) ----

// How far ahead these stay lines are listed: from 4 days before the first night.
const STAY_AHEAD = 4;

// A note or name that reads like self check-in (#178), in any case.
// Not when "no" or "not" comes within the three words before in the same
// sentence ("No self check-in"; a ".", ";" or new line ends it), and not a PIN code, keypad or lockbox for the wifi, a safe or
// luggage (within the three words before or after).
const SELF_RE = /no\s+front\s+desk|no\s+reception|self[\s-]?check[\s-]?in|keypad|key\s?box|lock\s?box|door\s+code|entry\s+code|pin\s+code|unstaffed/gi;
const NOT_BEFORE = /(?<![\p{L}])(?:no|not)(?![\p{L}])/iu;
const OTHER_USE = /^\W*(?:\S+\s+){0,2}?\S*(?:wi-?fi|safe|luggage)/i;
const OTHER_KEY = /^(?:pin\s+code|keypad|lock\s?box)$/i;
const readsSelf = (text) => {
  for (const m of text.matchAll(SELF_RE)) {
    const before = text.slice(0, m.index).split(/\s+/).filter(Boolean).slice(-3).join(" ");
    // A "no" counts only within its own sentence (#188: "No lift. Self check-in" is
    // self check-in); a dot inside a word or number ("hotel.guest", "12.50") ends none.
    const own = text.slice(0, m.index).split(/[;\n]|\.(?=\s|$)/).pop().split(/\s+/).filter(Boolean).slice(-3).join(" ");
    if (NOT_BEFORE.test(own)) continue;
    if (OTHER_KEY.test(m[0]) && (OTHER_USE.test(text.slice(m.index + m[0].length)) || /wi-?fi|safe|luggage/i.test(before))) continue;
    return true;
  }
  return false;
};
export const readsSelfCheckin = (stay) => !!stay && (readsSelf(str(stay.note)) || readsSelf(str(stay.name)));

// A time as a note writes it: "18:00", "18.00", "6pm", "6 pm", "6:30pm", "6 p.m.",
// "24:00", "midnight". BY_CLOCK: the same without a dotted time ("pay by 12.12" is a date),
// except one on the hour ("by 18.00": no date has a day 00; #188).
const CLOCK = String.raw`(?:(?<!\d)\d{1,2}(?:[:.]\d{2}(?:\s*[ap]\.?m\b\.?)?|\s*[ap]\.?m\b\.?)|midnight)`;
const BY_CLOCK = String.raw`(?:(?<!\d)\d{1,2}(?::\d{2}(?:\s*[ap]\.?m\b\.?)?|\.00(?!\d)(?:\s*[ap]\.?m\b\.?)?|\s*[ap]\.?m\b\.?)|midnight)`;
// Minutes past midnight of such a time, or null; "24:00" and "midnight" are 1440.
export function clockMinutes(text) {
  const t = str(text);
  if (/^midnight$/i.test(t)) return 1440;
  const m = /(\d{1,2})(?:[:.](\d{2}))?\s*(?:([ap])\.?m)?/i.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3].toLowerCase() === "p" ? 12 : 0);
  }
  if (h === 24 && min === 0) return 1440;
  return h > 23 ? null : h * 60 + min;
}
// When check-in closes, by the note (#159): "check-in" (or "check in"), then
// within 40 letters, never past another "check" or the end of a sentence or
// part (".", ";", "/", a new line; a dot inside a time or "p.m." is not one),
// "closes (at)", "until", "no later than" or "latest" before a time, or a
// range ("15:00-18:00", "3pm to 6pm", "15:00〜22:00": the second time); or
// "by" a time straight after it ("Check-in by 6pm", never "code sent by
// 15:00"). The first in the note counts. A close at or before the first time
// after "check-in" (its opening), or before 06:00, is the next day's: plus
// 1440 ("until 2am", "3pm to 12am", "Checkin 16:00, breakfast 7:00-9:00").
const WIN = String.raw`(?:(?!check)(?:[^.;/\n]|(?<=\d)\.(?=\d)|(?<=\b[ap])\.|(?<=\b[ap]\.m)\.))`;
const CLOSE_RES = [
  new RegExp(String.raw`check[\s-]?in${WIN}{0,40}?(?:closes?\s+(?:at\s+)?(${CLOCK})|until\s+(${CLOCK})|(?:no\s+later\s+than|latest)\s+(${CLOCK})|${CLOCK}\s*(?:[-–~〜～]+|to)\s*(${CLOCK}))`, "i"),
  new RegExp(String.raw`check[\s-]?in[\s:,-]*by\s+(${BY_CLOCK})`, "i"),
];
const CLOCK_G = new RegExp(CLOCK, "gi");
export function checkinCloses(note) {
  const text = str(note);
  let m = null;
  for (const re of CLOSE_RES) {
    const x = re.exec(text);
    if (x && (!m || x.index < m.index)) m = x;
  }
  if (!m) return null;
  const close = clockMinutes(m.slice(1).find((x) => x !== undefined));
  if (close === null) return null;
  const times = [...m[0].matchAll(CLOCK_G)].map((x) => clockMinutes(x[0]));
  const opens = times.length > 1 ? times[0] : null;
  return close < 360 || (opens !== null && close <= opens) ? close + 1440 : close;
}
const hhmm = (m) => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
// A whole word or name in text, any case (letters either side break it).
const hasWords = (text, words) => new RegExp("(?<![\\p{L}\\p{N}])" + words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}\\p{N}])", "iu").test(text);
const ARRIVE_RE = /(?<![\p{L}])(?:check[\s-]?in|arriv(?:e|es|ed|al|ing))(?![\p{L}])/iu;
// A travel leg, by its title: a bus, train, shuttle, taxi, transfer, ferry, flight, drive, or a route.
const TRAVEL_RE = /(?<![\p{L}])(?:bus(?:es)?|trains?|shinkansen|shuttles?|limousine|tax(?:i|is)|ferry|ferries|transfers?|flights?|drives?|ubers?)(?![\p{L}])|\u2192|->/iu;
// When the group gets to a stay on its first night (#159), in minutes past
// midnight (past 24:00 when a leg runs over), or null. Of the day's timed
// stops, the stay's own are those that name it (name or Japanese name, in the
// title, detail or getting there) or lie within 1 km of its pin: the first of
// them that also says check-in or arrive; else the last of them ("Drop the
// bags" in the morning is not the arrival); else the last that says check-in
// or arrive. A travel leg with minutes to get there arrives that many minutes
// after its time; any other stop, at its time.
export function arrivalAt(s, stay) {
  const date = str(stay && stay.firstNight);
  const pin = point(stay);
  const names = [str(stay && stay.name), str(stay && stay.nameJp)].filter(Boolean);
  const day = stopsFor(list(s && s.stops).filter((x) => x && typeof x === "object" && typeof x.id === "string"), date).filter((x) => minutesOf(x.time) !== null);
  const words = (x) => [x.title, x.detail, x.gettingThere].map(str).join("\n");
  const ours = (x) => names.some((n) => hasWords(words(x), n)) || (pin && point(x) && metres(pin, x) <= 1000);
  const says = (x) => ARRIVE_RE.test(words(x));
  const own = day.filter(ours);
  const pick = own.find(says) || own[own.length - 1] || day.filter(says).pop();
  if (!pick) return null;
  const at = minutesOf(pick.time);
  const travel = Number(pick.travelMin);
  return TRAVEL_RE.test(str(pick.title)) && Number.isFinite(travel) && travel > 0 ? at + Math.round(travel) : at;
}

// How far a stay's pin may be from its night's stops (#160).
const PIN_FAR_M = 3000;
// Metres from a stay's pin to the nearest live stop with a position on its
// first night or the day after; NaN with no pin or no such stop.
export function pinGap(s, stay) {
  const pin = point(stay);
  const first = str(stay && stay.firstNight);
  if (!pin || !DATE_RE.test(first)) return NaN;
  const next = dayPlus(first, 1);
  let best = NaN;
  for (const x of list(s && s.stops)) {
    if (!x || x.deleted || (x.date !== first && x.date !== next) || !point(x)) continue;
    const m = metres(pin, x);
    if (!(m >= best)) best = m;
  }
  return best;
}

// Phone numbers in a note (#179): a run of digits, spaces, dashes, dots and
// brackets starting with "+", "0" or "(" (a booking number seldom does), with
// 9 digits or more; it starts only at the note's start, after a space, after
// a word and a colon ("Tel:"), or after "Tel." or "Phone." (#188), never inside a time or a price, and never runs
// on into a time or amount after it. phoneKey: the digits, an extension
// ("ext 12", "x12", "内線12") left off, "+81" or "0081" read as Japan's
// leading 0, a leading 1 on 11 digits dropped (North America).
const PHONE_RE = /(?<=^|\s|\p{L}[:：]|(?<![\p{L}])(?:[Tt][Ee][Ll]|[Pp][Hh](?:[Oo][Nn][Ee])?)\.)[+(0][\d\s().-]*\d(?!\d|[:：,.]\d)/gu;
export function phoneKey(text) {
  let d = str(text).replace(/\s*(?:ext\.?|x|内線)\s*\d+\s*$/i, "").replace(/\D/g, "");
  if (d.startsWith("0081")) d = d.slice(2);
  if (d.length === 11 && d[0] === "1") d = d.slice(1);
  else if (d.startsWith("81")) {
    d = d.slice(2);
    if (d[0] !== "0") d = "0" + d;
  }
  return d;
}
export const notePhones = (note) => [...str(note).matchAll(PHONE_RE)].map((m) => phoneKey(m[0])).filter((d) => d.length >= 9);
// A stay with a phone whose note gives numbers, none of them that phone.
export function otherPhone(stay) {
  const own = phoneKey(stay && stay.phone);
  if (!own) return false;
  const found = notePhones(stay && stay.note);
  return found.length > 0 && !found.includes(own);
}

// ---- the roll call (issue 96) ----

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const shortDay = (date) => (DATE_RE.test(str(date)) ? MONTHS[Number(date.slice(5, 7)) - 1] + " " + Number(date.slice(8, 10)) : "");
export const stampDay = (date) => (DATE_RE.test(str(date)) ? date.slice(5).replace("-", ".") : "");

export const ROLL_NOTE = "Each person presses the book’s stamp once. Each phone also says whether it is ready for no signal.";

export { groupDay };

// Who has pressed the book's issue stamp (stamp zero): the issue definition is the
// one with no date; a stamp lifted from History (gone) does not count. Empty with
// no issue row in the book. Each stamp carries the day it was pressed, by the
// phone's own date (departureDay, #175), as the person's own book draws it.
export function rollStamps(s) {
  const out = new Map();
  const issue = usableDefs(s && s.stampDefs).find((d) => !d.date);
  if (!issue) return out;
  for (const x of list(s && s.stamps)) {
    if (!x || x.def !== issue.id || x.gone || typeof x.who !== "string" || !x.who || out.has(x.who)) continue;
    out.set(x.who, { who: x.who, seed: x.seed, at: x.at, day: departureDay(x.at) });
  }
  return out;
}

// One person's row: { name, lines: [{ text, not }], stamped: "11.28" | "",
// stampedLabel, opened: "11.25" | "", openedLabel, ready: "ok" | "no",
// readyLabel }. stamped "" draws the empty ring. The owner's ready box is this
// phone's own answer now (ownReady), never the stored one. stamp: this person's
// entry of rollStamps (or null). book: the book has an issue stamp (false: the
// column cannot be answered, nobody is shown stamped and the words are as before).
export function rollRow(e, { owner = false, ownReady = null, stamp = null, book = true } = {}) {
  const name = str(e && e.name);
  const opened = str(e && e.opened);
  const said = shortDay(e && e.said);
  const mark = stampDay(opened);
  const stampedOn = stamp && DATE_RE.test(str(stamp.day)) ? str(stamp.day) : "";
  const out = {
    name,
    lines: [],
    stamped: stampedOn ? stampDay(stampedOn) : "",
    stampedLabel: stampedOn ? "Stamped " + shortDay(stampedOn) : "No stamp yet",
    opened: mark,
    openedLabel: mark ? "Opened " + shortDay(opened) : "Not opened",
    ready: "no",
    readyLabel: "Nothing said yet",
  };
  const readyIs = (r) => {
    out.ready = r === true ? "ok" : "no";
    out.readyLabel = r === true ? "Ready" : r === false ? "Not ready" : "Nothing said yet";
  };
  if (owner) {
    out.lines.push({ text: "This phone", not: false });
    readyIs(ownReady === true ? true : ownReady === false ? false : null);
    return out;
  }
  const r = e && e.ready === true ? true : e && e.ready === false ? false : null;
  if (!mark && !stampedOn) {
    const link = shortDay(e && e.linkDay);
    if (link) out.lines.push({ text: "Not opened yet", not: true }, { text: "Link made " + link, not: false });
    else out.lines.push({ text: "No link yet", not: true });
    return out;
  }
  readyIs(r);
  if (book) {
    if (stampedOn) {
      const on = "Stamped " + shortDay(stampedOn);
      if (r === true) out.lines.push({ text: on + " · ready for no signal", not: false });
      else if (r === false) out.lines.push({ text: on, not: false }, { text: "Phone not ready yet" + (said ? ", said " + said : ""), not: true });
      else out.lines.push({ text: on, not: false }, { text: "Nothing said about no signal yet", not: false });
    } else {
      const was = "Opened " + shortDay(opened);
      out.lines.push({ text: "No stamp yet", not: true }, { text: was + (r === true ? " · ready for no signal" : r === false ? " · phone not ready" : ""), not: false });
    }
    return out;
  }
  if (r === true) out.lines.push({ text: "Ready for no signal" + (said ? ", said " + said : ""), not: false });
  else if (r === false) out.lines.push({ text: "Not ready yet" + (said ? ", said " + said : ""), not: true });
  else out.lines.push({ text: "Opened " + shortDay(opened), not: false }, { text: "Nothing said about no signal yet", not: false });
  return out;
}

// Live flight status in the owner's trip check (backend/Flights.js): while
// the backend has it on, its load gives the owner flightUse { used, cap,
// problems }. -> [] (nothing to say: off, or another person's phone), or the
// lines: "Flight lookups today: 37 of 150", then one per problem as the
// backend words it ("Haneda did not answer as expected at 14:05").
export function flightLines(s) {
  const u = s && s.flightUse;
  if (!u || typeof u !== "object") return [];
  const n = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const out = ["Flight lookups today: " + n(u.used) + " of " + n(u.cap)];
  for (const p of Array.isArray(u.problems) ? u.problems : []) if (typeof p === "string" && p.trim()) out.push(p.trim().slice(0, 120));
  return out;
}
