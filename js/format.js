/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// How figures, days and sentences are written on screen. Pure: no DOM.

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WK = ["日", "月", "火", "水", "木", "金", "土"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// The trip's owner: the first person by order, or "the organiser" with no trip loaded.
export const ORGANISER = "the organiser";
export function ownerName(people) {
  const first = Array.isArray(people) ? people[0] : null;
  return first && typeof first.name === "string" && first.name.trim() ? first.name : ORGANISER;
}

const grouped = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

// Whole yen: yen(14500) -> "¥14,500".
export function yen(n) {
  const v = Math.round(n);
  return (v < 0 ? "-" : "") + "¥" + grouped(Math.abs(v));
}

// Integer cents with a sign before them: "C$130.63".
const cash = (sign, cents) => {
  const v = Math.round(cents);
  const abs = Math.abs(v);
  return (v < 0 ? "-" : "") + sign + grouped(Math.floor(abs / 100)) + "." + String(abs % 100).padStart(2, "0");
};

// Integer Canadian cents: dollars(13063) -> "C$130.63". The app's dollar is
// Canadian, and says so wherever it shows (issue #144).
export const dollars = (cents) => cash("C$", cents);

// Integer US cents: usd(4185) -> "US$41.85" (issue #144: rung up in US
// dollars, saved in Canadian).
export const usd = (cents) => cash("US$", cents);

// The figure as it was entered: yen for a yen line, dollars for a dollar line.
export function typed(e) {
  return e.currency === "CAD" ? dollars(Math.round(e.amount * 100)) : yen(e.amount);
}

const parts = (date) => date.split("-").map(Number); // "2037-12-11" -> [2037, 12, 11]
const weekday = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

// A receipt day heading: { jp, en, city }.
export function dayHead(day, days) {
  if (day === "pre") return { jp: "出発前", en: "Before the trip", city: "" };
  const [y, m, d] = parts(day);
  const w = weekday(y, m, d);
  const row = (days || []).find((x) => x.date === day);
  return { jp: m + "月" + d + "日(" + WK[w] + ")", en: WD[w] + " " + MON[m - 1] + " " + d, city: (row && row.city) || "" };
}

const WD_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// A date's weekday: { jp: "水", en: "Wed", long: "Wednesday" }.
export function weekdayOf(day) {
  const [y, m, d] = parts(day);
  const w = weekday(y, m, d);
  return { jp: WK[w], en: WD[w], long: WD_LONG[w] };
}

// The register's day: "Sat 12", or "Before" for before the trip.
export function dayShort(day) {
  if (day === "pre") return "Before";
  const [y, m, d] = parts(day);
  return WD[weekday(y, m, d)] + " " + d;
}

// The trip's dates in short: "Dec 10 to 20", or "Dec 28 to Jan 3".
export function tripSpan(trip) {
  const [, m1, d1] = parts(trip.start);
  const [, m2, d2] = parts(trip.end);
  return MON[m1 - 1] + " " + d1 + " to " + (m1 === m2 ? "" : MON[m2 - 1] + " ") + d2;
}

// The issuer's mark: first letters of the names, in order ("MAT").
export function issuer(people) {
  return people.map((p) => [...String(p.name)][0] || "").join("").toUpperCase();
}

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

// HTML for a figure, escaped first, with . , ¥ $ each in <span class="pt">.
export function pt(str) {
  return String(str)
    .replace(/[&<>"']/g, (c) => ESC[c])
    .replace(/[.,¥$]/g, '<span class="pt">$&</span>');
}

// "13:20" in the phone's own time zone.
export function clock(ms) {
  const d = new Date(ms);
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

// Why the trip is not answering, in the words every screen uses. "No signal"
// only when the phone itself reports no network; with a connection (wifi,
// say) and still no answer, that is what is said. s: the store's state.
export const offWord = (s) => (s && s.hasNetwork === true ? "Can’t reach the trip sheet" : "No signal");
// When what waits on this phone will go: "It goes up when there is signal."
export const onceBack = (s) => (s && s.hasNetwork === true ? "when the trip sheet answers" : "when there is signal");

// A stamp refused because the same transfer was stamped already (#164):
// "Aron already stamped this at 14:30", the time on this phone's clock.
export function stampedText(by, ms, nowMs = ms, what = "this") {
  return by + " already stamped " + what + " " + atText(ms, nowMs);
}

// "at 14:30", or "on Sat Dec 12 at 14:30" when that is not today, on this phone's clock.
export function atText(ms, nowMs) {
  const day = localDay(ms);
  return (day && day !== localDay(nowMs) ? "on " + dayHead(day).en + " " : "") + "at " + clock(ms);
}

// What a line waiting on this phone says, on the receipt and on the slip.
export const willSend = (s) => "will send when " + (s && s.hasNetwork === true ? "the trip sheet answers" : "signal returns");

// A payment as it was handed over: "C$50.00", or in yen "¥24,000".
const handed = (p) => (Number(p.jpy) > 0 ? yen(p.jpy) : dollars(Math.round(p.cad * 100)));

// What a payment that did not go through says, until it is read
// (js/store.js told). Short: at most two lines of the bar at 390 px and three
// at 320 px, so it never covers a sheet's Done. t: { kind: "same", by, at,
// cad, jpy } the same payment is there already; { kind: "refused", from, cad,
// jpy, over, others } the backend refused it, over: as more than is owed.
// others: [{ by, at, cad, jpy }], the payments recorded meanwhile, newest
// first (no cad: the amount is not known yet). me: this phone's person.
export function toldText(t, me, nowMs) {
  if (t.kind === "same") return stampedText(t.by, Date.parse(t.at), nowMs, Number(t.cad) > 0 ? handed(t) : "this");
  const lead = handed(t) + " not saved. ";
  const others = Array.isArray(t.others) ? t.others : [];
  if (!others.length) return lead + (t.over ? "It’s more than is owed now." : "Stamp it again.");
  const names = [...new Set(others.map((o) => (o.by === me ? "You" : o.by)))];
  const known = others.every((o) => Number(o.cad) > 0);
  const sum = others.length === 1 ? handed(others[0]) : dollars(others.reduce((n, o) => n + Math.round(o.cad * 100), 0));
  return lead + (names.length === 1 ? names[0] : "Others") + " stamped " + (known ? sum : "first") + ". Check what’s owed.";
}

// "Fri Dec 20, 14:12 Japan time": a moment in Japan's time (UTC+9, no summer
// time) whatever zone the phone is in; "" when ms is not a time.
export function japanTime(ms) {
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms + 9 * 3600000);
  const two = (n) => String(n).padStart(2, "0");
  return WD[d.getUTCDay()] + " " + MON[d.getUTCMonth()] + " " + d.getUTCDate() + ", " + two(d.getUTCHours()) + ":" + two(d.getUTCMinutes()) + " Japan time";
}

// The day of a moment in the phone's own time zone, as "YYYY-MM-DD" ("" when ms is not a time).
export function localDay(ms) {
  if (!isFinite(ms)) return "";
  const d = new Date(ms);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

// "Up to date 13:20": how fresh the figures on screen are (the receipt and Settings both show it).
export function freshText(ms) {
  return "Up to date " + clock(ms);
}

// The words for everyone on a trip of n people (issue 103): "both", "all
// three" ... "all six", else "everyone". And, for one of them, the rest:
// "the other one" ... "the other five", else "the others".
const COUNT_WORDS = ["", "one", "two", "three", "four", "five", "six"];
export function allOf(n) {
  if (n === 2) return "both";
  return Number.isInteger(n) && n >= 3 && n <= 6 ? "all " + COUNT_WORDS[n] : "everyone";
}
export function theOthers(n) {
  return Number.isInteger(n) && n >= 2 && n <= 6 ? "the other " + COUNT_WORDS[n - 1] : "the others";
}

// Who a change came through, after its sentence: " (through Claude)", " (from the planner)" or "".
export function viaText(via) {
  return via === "claude" ? " (through Claude)" : via === "planner" ? " (from the planner)" : "";
}

// A history entry as one sentence: "Aron rang up Tempura ¥101".
export function historySentence(entry) {
  return entry.who + " " + entry.summary + viaText(entry.via);
}

// Where the viewer stands, from money.js standing().
export function sentence(s) {
  if (s.kind === "owed") return s.who ? s.who + " owes you " + dollars(s.cents) + "." : "You’re owed " + dollars(s.cents) + ".";
  if (s.kind === "owe") return s.who ? "You owe " + s.who + " " + dollars(s.cents) + "." : "You owe " + dollars(s.cents) + ".";
  if (s.kind === "even") return "You’re even overall.";
  return "You’re square.";
}

// The words line on the display (#149): who paid and who is in the split, as
// a list of parts: a string is plain text, { b } a name in bold, { out } the
// boxed "not ..." at the end. Names only, never "you": a second person reads it
// over a shoulder. Order is the trip's order of people. Pure.
export function whoWords(payer, split, names, mode) {
  const inSplit = names.filter((n) => (split || []).includes(n));
  const out = names.filter((n) => !inSplit.includes(n));
  const list = (arr) => arr.flatMap((n, i) => (i ? [", ", { b: n }] : [{ b: n }]));
  const parts = payer ? [{ b: payer }, " paid · "] : [];
  const uneven = !!mode && mode !== "equal";
  if (inSplit.length > 4) parts.push(uneven ? "split unevenly " : "split ", { b: String(inSplit.length) }, " ways");
  else if (uneven) parts.push("split unevenly: ", ...list(inSplit));
  else if (inSplit.length === 1 && names.length > 1) parts.push("for ", { b: inSplit[0] }, " only");
  else parts.push("split ", ...list(inSplit));
  if (out.length) parts.push(" · ", { out: "not " + out.join(", ") });
  return parts;
}

// What the ring-up note adds after the amount (#163): who paid and who is in
// the split, in the words line's own words (whoWords) without its boxed
// "not ..." part, whenever the payer is not this phone's person (me) or the
// split is not everyone; else "". e: the line; names: the trip's people in
// order. Pure.
export function ringWords(e, me, names) {
  if (!e || !Array.isArray(names) || !names.length) return "";
  const split = Array.isArray(e.split) ? e.split : [];
  const everyone = names.every((n) => split.includes(n));
  if (e.paidBy === me && everyone) return "";
  const parts = whoWords(e.paidBy, split, names, e.splitMode);
  if (parts.length && typeof parts[parts.length - 1] === "object" && parts[parts.length - 1].out !== undefined) parts.splice(-2, 2);
  return parts.map((x) => (typeof x === "string" ? x : x.b)).join("");
}

// The undo bar's line for the store's lastChange. who: { me, names } (the
// phone's person and the trip's people), for the ring-up note's words (#163).
export function changeText(c, who = null) {
  const item = c.item || {};
  if (c.kind === "stop") {
    switch (c.action) {
      case "add": return "Added " + item.title + ".";
      case "edit": return "Changed " + item.title + ".";
      case "delete": return "Removed " + item.title + ".";
      case "restore": return "Put back " + item.title + ".";
      default: return "Undone.";
    }
  }
  // A stay: its booking edited (Edit stay), or one added by bulk add.
  if (c.kind === "stay") {
    switch (c.action) {
      case "add": return "Added " + item.name + ".";
      case "edit": return "Changed " + item.name + ".";
      case "delete": return "Removed " + item.name + ".";
      case "restore": return "Put back " + item.name + ".";
      default: return "Undone.";
    }
  }
  // A paper for the whole trip (issue #94).
  if (c.kind === "paper") {
    switch (c.action) {
      case "add": return "Added a document: " + item.title + ".";
      case "edit": return "Changed " + item.title + ".";
      case "delete": return "Removed " + item.title + ".";
      case "restore": return "Put back " + item.title + ".";
      default: return "Undone.";
    }
  }
  // A ticket picture on a stop (js/tickets.js).
  if (c.kind === "ticket") {
    if (c.action === "add") return "Added a ticket picture.";
    if (c.action === "remove") return "Removed a ticket picture.";
    // Marked a booking page or a ticket (setTicketRole).
    if (c.action === "edit") return item.role === "booking" ? "Made a booking." : "Made a ticket.";
    return "Undone.";
  }
  if (c.kind === "todo") {
    switch (c.action) {
      case "tick": return "Marked " + item.item + " done.";
      case "claim": return "You’re on " + item.item + ".";
      case "takeover": return "Took over " + item.item + ".";
      case "unclaim": return "Unassigned " + item.item + ".";
      // An undone tick, with what it left in the planner (js/todos.js untickOutcome).
      default:
        if (c.planner === "pending") return "Undone. The planner couldn’t be changed back, so it may still say Booked.";
        if (c.planner === "kept") return "Undone. The planner’s Status was changed there since, so it was left as it is.";
        return "Undone.";
    }
  }
  switch (c.action) {
    case "add": {
      const words = who ? ringWords(item, who.me, who.names) : "";
      return "Added " + item.title + " " + typed(item) + (words ? " · " + words : "") + ".";
    }
    case "edit": return "Changed " + item.title + ".";
    case "delete": return "Deleted " + item.title + ".";
    case "restore": return "Brought back " + item.title + ".";
    case "stamp": return "Stamped " + dollars(Math.round(item.cad * 100)) + " to " + item.to + ".";
    case "unstamp": return "Stamp removed.";
    case "restamp": return "Stamp put back.";
    default: return "Undone.";
  }
}
