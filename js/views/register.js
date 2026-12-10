/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The register: the sheet where an expense is rung up or changed. Its own
// number pad, quick chips, payer and split seals, a day stepper, and the
// uneven split panel (js/views/uneven.js).
//
// mountRegister(root, store, { now, storage, onClose }) -> { open(day?, title?), edit(id), close(), newOpen() -> still up, isOpen() }
// onClose(): called each time the register closes.
// root is the phone; the register sits at its bottom over the Money view.
// A new entry starts in yen when the day it is for is a trip day in Japan's
// zone, else in dollars (issue #141, openCur; fix round 1: the entry's day,
// not today), also the next one after ringing up. While nothing is typed and
// the ¥/$ key is untouched it follows its day: stepped to another day, or
// left open with a title typed across a 30-minute absence (newOpen; an
// untouched pad is put away then, #161). The ¥/$ key switches the
// one in hand (a switched entry keeps it), a line being changed keeps its own
// currency, and a half-typed entry keeps its currency when put away and reopened.
// Ring it up on whole dollars of $500 or more on a day in Japan, the ¥/$ key
// untouched, asks "Yen or dollars?" once first (issue #90, yenAsk).
// storage is only used to clear the old mat.cur memory once.
// The dollar is Canadian and says so, C$ (issue #144). On a day not in
// Japan's zone, with a US dollar rate known (usdToday from the backend), the
// currency key also offers US$: C$ → US$ → ¥. A US$ amount is saved as a C$
// line at that rate, its note keeping the original ("US$41.85 → C$57.30").
// The line under the amount says what each figure is: the total turned into
// the other currency, and each share in C$, rounded as the money page splits
// it (issue #143). A new line with the same amount and currency as one already
// on its day, by anyone, queued ones too, asks once whether to add another
// (issue #148). A chip on a typed name only sets the kind (issue #147).


import { defaultRingDay, newId } from "../time.js";
import { tripNow, zoneOf } from "../plan.js";
import { yen, dollars, usd, typed, pt, dayShort, whoWords } from "../format.js";
import { mountUneven, splitOf, toUnits, fromUnits, inCadCents } from "./uneven.js";
import { shares, sharesWeighted } from "../money.js";
import { isWide } from "../shape.js";
import { fillSeal } from "../picture.js";
import { paidMost, lineNames, reasonText, shareCard } from "../turn.js";

// Each quick pick carries a kind, stored with the line and never shown.
export const CHIPS = [
  { label: "Dinner", kind: "food" }, { label: "Lunch", kind: "food" }, { label: "Coffee", kind: "food" },
  { label: "Drinks", kind: "food" }, { label: "Groceries", kind: "food" },
  { label: "Train", kind: "transport" }, { label: "Taxi", kind: "transport" }, { label: "Flight", kind: "transport" },
  { label: "Stay", kind: "stay" },
  { label: "Tickets", kind: "activity" }, { label: "Onsen", kind: "activity" },
  { label: "Shopping", kind: "shopping" },
];

// whoWords (#149, the words line on the display) lives in js/format.js, so the
// undo bar's ring-up note can say the same words (#163).
export { whoWords };

const MAX_DIGITS = 8;
// The biggest amount the backend takes (validateExpense in backend/Pure.js):
// 10,000,000 in either currency, in the register's units (yen, or cents).
// A US$ amount is held to the same figure, and its C$ again when saved.
export const MAX_UNITS = { JPY: 10000000, CAD: 1000000000, USD: 1000000000 };
// The sign before each currency's figures.
export const SIGN = { JPY: "¥", CAD: "C$", USD: "US$" };
const HOLD_MS = 500;
const DAY_MS = 86400000;
// Below this much room above the register, the reasoning lies over the seals
// and keys instead of pushing the register up (a small phone, a Safari tab).
const WHY_MIN_ROOM = 200;
const SIDEWAYS = "(orientation:landscape) and (max-height:520px)";
const WHY_NOTE = "Each box is a tenth of a share. Counts what each of you paid for the group, plus what was sent on the slip. A hint, not a rule: whoever pays, the slip sorts it out.";
const FIELDS = ["title", "amount", "currency", "paidBy", "day", "kind"]; // split, splitMode, splitVals go together
// Ring it up asks "Yen or dollars?" (issue #90) for a whole-dollar amount of
// at least this much, in cents: $500, the owner's figure.
export const YEN_ASK_CENTS = 50000;
// How long the question's keys ignore taps after it appears, so the second tap
// of a double tap on Ring it up answers nothing.
const ASK_GUARD_MS = 400;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Whether `day` ("YYYY-MM-DD") is a trip day in the trip's own zone (Japan):
// between the trip's start and end, and its row, if any, in no other zone.
// The eve ("pre", or a date before the start) and a day in its own zone (the
// Toronto travel day) are not. Pure.
export function yenDay(state, day) {
  const trip = state && state.trip;
  if (!trip || !DATE_RE.test(trip.start || "") || !DATE_RE.test(trip.end || "") || typeof day !== "string" || !DATE_RE.test(day)) return false;
  if (day < trip.start || day > trip.end) return false;
  const row = ((state && state.days) || []).find((x) => x && x.date === day);
  return zoneOf(trip, row) === zoneOf(trip, null);
}

// The currency the register opens an entry in (issue #141): a line being
// changed (line) keeps its own; a half-typed entry put away (kept, with an
// amount) keeps the one it was typed in; a new entry starts in yen when the
// day it is for (day: "YYYY-MM-DD" or "pre") is a trip day in Japan's zone
// (yenDay), else in dollars: before the trip, the eve, the Toronto travel
// day, a day on another zone's clock. (After the trip Ring up opens on the
// last day, a Japan day: yen.) Pure: no DOM.
export function openCur(state, day, { line = null, kept = null } = {}) {
  if (line) return line.currency === "JPY" ? "JPY" : "CAD";
  if (kept && kept.amt) return kept.cur === "JPY" ? "JPY" : "CAD";
  return yenDay(state, day) ? "JPY" : "CAD";
}

// The payer a receipt opens with (#163): this phone's own person (me), so a
// payer picked for one receipt never carries to the next. Only a half-typed
// entry put away with Done (an amount or a title typed: title, the field's
// text) keeps its own payer, while that payer is still on the trip (review M7). Pure.
export function openPayer(draft, me, names, title = "") {
  const typedIn = !!draft && (draft.amt !== "" || String(title || "").trim() !== "");
  const kept = typedIn && (names || []).includes(draft.payer);
  return kept ? draft.payer : me;
}

// Whether Ring up offers US$ (issue #144): whenever a US dollar rate is known
// (state.usdToday, US$ per C$), on any day, a Japan day too (Dec 20 at Dulles
// on the way home). With none, never: no guessing. It is never the starting
// currency (openCur), only a stop on the key. Pure.
export function usdOffered(state) {
  return Number(state && state.usdToday) > 0;
}

// What the currency key turns `cur` into: C$ → US$ → ¥ → C$ where US$ is
// offered (offered: usdOffered), else C$ ↔ ¥. Pure.
export function nextCur(cur, offered) {
  if (cur === "CAD") return offered ? "USD" : "JPY";
  if (cur === "USD") return "JPY";
  return "CAD";
}

// The line under the amount (issue #143): "≈ C$84.96 · C$28.32 each". The
// total in the other currency (C$ for yen and US$, yen for C$), then each
// share in C$, rounded as the money page splits a line (shares in
// js/money.js: whole cents, the odd ones to the first names), so "each" is
// what the settlement will count; "C$28.32–28.33 each" when the cents do not
// divide evenly. One person (or nobody) in the split: the total only. An
// uneven split says "uneven". units: the amount in whole units of cur;
// rate: yen per C$; usdRate: US$ per C$. Pure.
export function convHint({ units, cur, rate, usdRate, split, mode }) {
  if (!(units > 0)) return "";
  if (mode && mode !== "equal") return "uneven";
  const cad = inCadCents(units, cur, rate, usdRate);
  const out = [];
  if (cur === "CAD") {
    if (rate > 0) out.push("≈ " + yen(Math.round((units / 100) * rate)));
  } else if (cad !== null) out.push("≈ " + dollars(cad));
  const names = split || [];
  if (names.length > 1 && cad > 0) {
    const each = Object.values(shares(cad, names));
    const lo = Math.min(...each);
    const hi = Math.max(...each);
    out.push((lo === hi ? dollars(lo) : dollars(lo) + "–" + dollars(hi).slice(2)) + " each");
  }
  return out.join(" · ");
}

// A line already on `line`'s day with the same amount and currency (issue
// #148), by anyone: the lines on screen, queued and held ones included
// (state.expenses has this phone's unsent lines; state.noRate the yen lines
// with no rate). line: { day, amount, currency } as the backend takes it. Pure.
export function dupOf(state, line) {
  const unit = (e) => (e.currency === "JPY" ? Math.round(Number(e.amount)) : Math.round(Number(e.amount) * 100));
  const want = unit(line);
  const all = [...((state && state.expenses) || []), ...((state && state.noRate) || [])];
  // A US$ receipt is also the same line when the note says the same US$ figure
  // ("US$41.85 →"): two phones with different US dollar rates convert it to
  // different C$ cents (I1).
  const us = usdFigure(line.note);
  return all.find((e) => e && !e.deleted && e.day === line.day && (
    ((e.currency === "JPY" ? "JPY" : "CAD") === line.currency && unit(e) === want) || (us !== "" && usdFigure(e.note) === us)
  )) || null;
}

// The "US$41.85" a converted line's note starts with, else "".
export function usdFigure(note) {
  const m = /^(US\$[\d,]+\.\d{2}) →/.exec(String(note || ""));
  return m ? m[1] : "";
}

// The question for a line found by dupOf: "Already rung up: Sandwiches
// C$41.85 by Mika. Add another?" ("by you" for this phone's person). Pure.
export function dupText(e, me) {
  const who = e.addedBy || e.paidBy || "";
  return "Already rung up: " + e.title + " " + (usdFigure(e.note) || typed(e)) + " by " + (who && who === me ? "you" : who) + ". Add another?";
}

// The note a US$ line is saved with (issue #144): "US$41.85 → C$57.30".
export const usdNote = (usCents, cadCents) => usd(usCents) + " → " + dollars(cadCents);
const USD_NOTE_RE = /^US\$[\d,]+\.\d{2} → C\$[\d,]+\.\d{2}$/;

// The kind a chip gives the line (#147): a chip that wrote the name (filled)
// holds it while the name still reads as it was; a chip tagged onto a name the
// friend typed holds it whatever the name becomes. Pure.
export function kindOf(tagged, name) {
  if (!tagged) return "";
  return tagged.filled === false || String(name).trim() === tagged.title ? tagged.kind : "";
}

// The note a changed line is saved with: its own, except a converted US$ note
// once the amount or currency moved (the figure no longer holds). Pure.
export function noteAfterEdit(orig, line) {
  const was = orig ? orig.note || "" : "";
  const moved = !!orig && (line.amount !== orig.amount || line.currency !== orig.currency);
  return moved && USD_NOTE_RE.test(was) ? "" : was;
}

// Whether Ring it up should ask "Yen or dollars?" before ringing up this
// draft (issue #90): an amount typed in dollars, the currency key never
// pressed during this entry, no cents anywhere, at least YEN_ASK_CENTS, a
// legal yen amount as the same digits, on a trip day in the trip's own zone
// (Japan), and new or with its amount changed. Since #141 a new entry for a
// Japan day starts in yen, so this is left for dollars that were never chosen:
// digits typed on a dollar day (the eve) and then stepped onto a Japan day, a
// half-typed one kept from such a day, or a dollar line changed. Pure: no DOM.
export function yenAsk(d, state) {
  if (!d || d.cur !== "CAD" || d.curTouched === true) return false;
  const amt = String(d.amt || "");
  if (amt.includes(".")) return false;
  if (d.mode === "exact" && (d.split || []).some((n) => String((d.exact || {})[n] || "").includes("."))) return false;
  const cents = toUnits(amt, "CAD");
  if (!(cents >= YEN_ASK_CENTS)) return false;
  if (!(Number(amt) <= MAX_UNITS.JPY)) return false;
  if (!yenDay(state, d.day)) return false;
  if (d.editId) return !!d.orig && cents !== Math.round(Number(d.orig.amount) * 100);
  return true;
}

// A yen amount below this many yen, typed with the ¥/$ key untouched, asks
// "¥60 or C$60?" once (pilot fix: after the trip, Dec 20 is a Japan day and
// starts in yen, so a C$60 taxi home typed as 60 would save as ¥60).
export const SMALL_YEN = 100;

// Whether Ring it up should ask "¥60 or C$60?" (the same question as #90):
// yen never chosen (the key untouched), a whole amount from ¥1 to ¥99, not
// asked before for this entry (smallAsked), and new or with its amount
// changed. Ordinary yen (¥450 coffee) never asks. Pure: no DOM.
export function smallYenAsk(d) {
  if (!d || d.cur !== "JPY" || d.curTouched === true || d.smallAsked === true) return false;
  const n = toUnits(d.amt, "JPY");
  if (!(n > 0 && n < SMALL_YEN)) return false;
  if (d.editId) return !!d.orig && (d.orig.currency !== "JPY" || n !== Math.round(Number(d.orig.amount)));
  return true;
}

// Fixed markup only: names and titles go in later with textContent.
const MARKUP = `
<div class="reg-top"><span id="regTitle">Ring up</span><button type="button" id="regDone">Done</button></div>
<div class="lcd">
  <div class="lcd-1"><input id="xWhat" type="text" maxlength="80" placeholder="what was it?" autocomplete="off" enterkeyhint="done" aria-label="What was it"><span id="xAmt">C$0</span></div>
  <div class="lcd-2">
    <div class="step"><button type="button" id="dPrev" aria-label="Earlier day">‹</button><span id="xDay"></span><button type="button" id="dNext" aria-label="Later day">›</button></div>
    <span id="xConv"></span>
  </div>
  <div class="lcd-3" id="xSay" aria-live="polite"></div>
</div>
<div class="chips" id="xQuick"></div>
<button type="button" class="turn" id="xTurn" aria-expanded="false" aria-controls="xWhy" hidden><span><u id="xTurnL"></u></span></button>
<div class="why-slip" id="xWhy" hidden></div>
<div class="who who-b">
  <div><span class="who-l">paid</span><span class="seals" id="xPayer"></span></div>
  <div><span class="who-l who-split">split<button type="button" id="xUneven">Uneven</button></span><span class="seals" id="xSplit"></span></div>
</div>
<div class="pad" id="pad">
  <button type="button" class="key" data-k="7">7</button><button type="button" class="key" data-k="8">8</button><button type="button" class="key" data-k="9">9</button><button type="button" class="key" data-k="del" aria-label="Delete">⌫</button>
  <button type="button" class="key" data-k="4">4</button><button type="button" class="key" data-k="5">5</button><button type="button" class="key" data-k="6">6</button><button type="button" class="key" data-k="cur" id="kCur">C$ → ¥</button>
  <button type="button" class="key" data-k="1">1</button><button type="button" class="key" data-k="2">2</button><button type="button" class="key" data-k="3">3</button><button type="button" class="key go" data-k="go" id="kGo" disabled>Ring<br>it up</button>
  <button type="button" class="key" data-k="0">0</button><button type="button" class="key" data-k="00">00</button><button type="button" class="key" data-k=".">.</button>
</div>
<div class="ask" id="xAsk" role="group" aria-label="Yen or dollars?" tabindex="-1" hidden>
  <button type="button" class="ask-y" id="askYen"><b></b><span></span></button>
  <button type="button" class="ask-d" id="askCad"><b></b><span></span></button>
  <div class="go-off" id="askOff" aria-hidden="true"></div>
  <button type="button" class="ask-b" id="askBack">‹ Back to the keys</button>
</div>
<div class="ask dup" id="xDup" role="group" aria-labelledby="xDupQ" tabindex="-1" hidden>
  <p id="xDupQ"></p>
  <button type="button" class="ask-d" id="dupAdd">Add it</button>
  <button type="button" class="ask-b" id="dupNo">Don’t</button>
</div>`;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function defaultStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

// "pre", then every date of the trip.
function dayOptions(trip) {
  if (!trip || !trip.start || !trip.end) return ["pre"];
  const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const out = ["pre"];
  for (let t = utc(trip.start), end = utc(trip.end); t <= end; t += DAY_MS) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

// The amount as stored, back as the keys would have typed it.
function typedAmount(e) {
  if (e.currency === "JPY") return String(Math.round(e.amount));
  const cents = Math.round(e.amount * 100);
  return cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Whether two lines split differently: who shares it, the mode, or anyone's
// part or amount. Order does not count (the Sheet may hold another order).
function splitDiffers(a, b) {
  const mode = (x) => (x.splitMode === "parts" || x.splitMode === "exact" ? x.splitMode : "equal");
  if (mode(a) !== mode(b) || a.split.length !== b.split.length) return true;
  const val = (x, n) => (mode(x) === "equal" ? null : x.splitVals[x.split.indexOf(n)]);
  return a.split.some((n) => !b.split.includes(n) || val(a, n) !== val(b, n));
}
const calm = () => globalThis.matchMedia && globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function mountRegister(root, store, { now = () => Date.now(), storage = defaultStorage(), onClose = () => {} } = {}) {
  const reg = el("div", "reg");
  reg.id = "reg";
  reg.setAttribute("role", "dialog");
  reg.setAttribute("aria-label", "Ring up an expense");
  reg.inert = true;
  reg.innerHTML = MARKUP;
  root.append(reg);
  const $ = (id) => reg.querySelector("#" + id);
  const what = $("xWhat");
  const amtOut = $("xAmt");
  const go = $("kGo");
  const chips = $("xQuick");
  const payerSeals = $("xPayer");
  const splitSeals = $("xSplit");
  const unevenBtn = $("xUneven");
  const view = () => root.querySelector("#vMoney");

  chips.replaceChildren(
    ...CHIPS.map((c) => {
      const b = el("button", "chip", c.label);
      b.type = "button";
      b.dataset.q = c.label;
      return b;
    }),
  );

  // Older versions remembered the last currency here; a new expense now starts
  // by the day (openCur), so the leftover is cleared once.
  try {
    if (storage) storage.removeItem("mat.cur");
  } catch {
    // storage missing or blocked: nothing to clear
  }

  const names = () => store.state.people.map((p) => p.name);
  const me = () => store.state.me || names()[0] || "";
  // Today by the Days clock (a day in its own zone is that place's; the eve is before the trip).
  const today = () => {
    const s = store.state;
    if (!s.trip || !s.trip.start) return "pre";
    const t = now();
    return defaultRingDay(s.trip, t, tripNow(s, t).date);
  };

  // tagged: { label, kind, title, filled }: the chip whose kind the line
  // carries while its title still reads `title`; filled: the chip wrote that
  // title (another chip may then replace it, #147).
  // curTouched: the ¥/$ key was pressed during this entry (issue #90: then Ring it up never asks).
  // dupAsked: "Already rung up" was asked for this entry (#148: never twice).
  // smallAsked: "¥60 or C$60?" was asked for this entry (never twice).
  const blank = () => ({ amt: "", tagged: null, split: names(), mode: null, parts: {}, exact: {}, curTouched: false, chosen: false, dupAsked: false, smallAsked: false });
  let draft = { ...blank(), editId: null, orig: null, cur: "CAD", payer: "", day: "pre", rate: null, usdRate: null };
  let opened = false;
  // The question in the pad's place: "cur" ("Yen or dollars?", issue #90) or
  // "dup" ("Already rung up", #148), or false; its keys answer once askLive.
  let asking = false;
  let dupMsg = "";
  let askWords = "Yen or dollars?"; // the question's line: #90's, or "¥60 or C$60?"
  let askLive = false;
  let askTimer = null;
  // After the question closes by a tap (an answer or Back) the pad is back in
  // the same place: its keys ignore taps for ASK_GUARD_MS, so the second tap
  // of a double tap presses nothing (review I1).
  let padQuiet = false;
  let padTimer = null;
  function quietPad() {
    clearTimeout(padTimer);
    padQuiet = true;
    padTimer = setTimeout(() => {
      padTimer = null;
      padQuiet = false;
    }, ASK_GUARD_MS);
  }
  function wakePad() {
    clearTimeout(padTimer);
    padTimer = null;
    padQuiet = false;
  }
  let peopleShown = "";
  let whyOpen = false; // the reasoning under the whose-turn line
  let turnShown = null; // signature of the last drawing of the line

  const uneven = mountUneven(reg, { onChange: render });

  function resetLine() {
    Object.assign(draft, blank());
    what.value = "";
    uneven.close();
  }

  function startFresh(day) {
    resetLine();
    const d = day || today();
    Object.assign(draft, { editId: null, orig: null, cur: openCur(store.state, d), payer: me(), day: d });
  }

  // A chip that wrote the name holds its kind while the name still reads so; a
    // chip tagged onto a typed name holds it whatever the name becomes (#147).
  const kindNow = () => kindOf(draft.tagged, what.value);
  // A line being changed keeps its own rate; one with none (a yen line saved
  // with no rate, #119) takes today's when it is saved, as the backend does.
  const rate = () => (draft.orig && draft.orig.rate > 0 ? draft.orig.rate : store.state.rateToday);

  function drawSeals() {
    const people = store.state.people;
    const sig = JSON.stringify(people.map((p) => [p.name, p.initials, p.photo || ""]));
    if (sig === peopleShown) return;
    peopleShown = sig;
    const seals = (label) =>
      people.map((p) => {
        const b = fillSeal(el("button", "seal"), p);
        b.type = "button";
        b.dataset.p = p.name;
        b.setAttribute("aria-label", label(p.name));
        return b;
      });
    payerSeals.replaceChildren(...seals((n) => n + " paid"));
    splitSeals.replaceChildren(...seals((n) => "Split with " + n));
  }

  // The whose-turn line (js/turn.js): who has paid the most so far against
  // their share, and on a tap the reasoning. Names go in as textContent.
  function drawTurn() {
    const s = store.state;
    const res = paidMost(names(), s.expenses, s.payments);
    const line = $("xTurn");
    const why = $("xWhy");
    if (!res) whyOpen = false;
    const sig = JSON.stringify([res, s.me, s.people.map((p) => [p.name, p.initials, p.photo || ""]), whyOpen]);
    if (sig === turnShown) return;
    turnShown = sig;
    line.hidden = !res;
    line.setAttribute("aria-expanded", String(whyOpen));
    why.hidden = !whyOpen;
    if (!res) {
      $("xTurnL").replaceChildren();
      why.replaceChildren();
      return;
    }
    const shown = lineNames(res, s.me);
    const label = $("xTurnL");
    label.replaceChildren("Paid the most so far: ");
    shown.forEach((n, i) => label.append(...(i ? [" and "] : []), el("b", "", n)));
    if (!whyOpen) {
      why.replaceChildren();
      return;
    }
    const top = el("div", "ws-t");
    const close = el("button", "", "Close");
    close.type = "button";
    close.id = "xWhyX";
    top.append(el("span", "", "Paid so far, against each share"), close);
    const rows = res.rows.map((r, i) => {
      const row = el("div", "ws-r");
      const person = s.people.find((p) => p.name === r.name);
      const t = reasonText(r, s.me, i === 0, dollars);
      const body = el("div");
      body.append(el("div", "ws-n", t.head));
      if (t.sub) body.append(el("div", "ws-s", t.sub));
      const c = shareCard(r.put, r.share);
      if (c) {
        const card = el("div", "ws-card");
        card.setAttribute("aria-hidden", "true");
        for (let k = 0; k < 10; k++) card.append(el("i", k < c.full ? "f" : k === c.full && c.half ? "h" : ""));
        if (c.more) card.append(el("em", "", "+" + c.more));
        body.append(card);
      }
      row.append(fillSeal(el("span", "mini"), person, r.name, { named: true }), body);
      return row;
    });
    why.replaceChildren(top, ...rows, el("p", "ws-x", WHY_NOTE));
    fitWhy();
  }

  // The reasoning sits under the line and pushes the register up, as far as
  // there is room above it; its rows scroll past that. With too little room
  // it lies over the seals and keys instead. Held sideways it always takes
  // the keys' column (css/register.css).
  function fitWhy() {
    const why = $("xWhy");
    const phone = reg.parentElement;
    reg.classList.remove("why-over");
    why.style.removeProperty("--why-room");
    if (why.hidden || !phone || (globalThis.matchMedia && globalThis.matchMedia(SIDEWAYS).matches)) return;
    const base = reg.offsetHeight - why.offsetHeight - 8; // 8: its margin above
    const room = phone.clientHeight - base - 16;
    if (room >= WHY_MIN_ROOM) {
      why.style.setProperty("--why-room", room + "px");
      return;
    }
    const line = $("xTurn");
    reg.classList.add("why-over");
    reg.style.setProperty("--why-top", line.offsetTop + line.offsetHeight + 8 + "px");
  }

  // A US$ draft in C$: { cad, vals } (vals: an exact split's figures in C$,
  // in the split's order), or null with no US dollar rate or a figure the
  // backend would refuse.
  function usdInCad() {
    const units = toUnits(draft.amt, "USD");
    const cad = inCadCents(units, "USD", null, draft.usdRate);
    if (!(cad > 0) || cad > MAX_UNITS.CAD) return null;
    const split = splitOf(draft);
    if (split.mode !== "exact") return { cad, vals: split.vals };
    const w = sharesWeighted(cad, draft.split, split.units);
    if (draft.split.some((n) => !(w[n] >= 1))) return null;
    return { cad, vals: draft.split.map((n) => w[n] / 100) };
  }

  function canGo() {
    const units = toUnits(draft.amt, draft.cur);
    return units > 0 && units <= MAX_UNITS[draft.cur] && what.value.trim() !== "" && splitOf(draft).ok && (draft.cur !== "USD" || !!usdInCad());
  }

  function render() {
    drawSeals();
    drawTurn();
    draft.rate = rate();
    draft.usdRate = Number(store.state.usdToday) > 0 ? Number(store.state.usdToday) : null;
    const units = toUnits(draft.amt, draft.cur);
    const sym = SIGN[draft.cur];
    const shown = draft.amt === "" ? "0" : draft.amt.replace(/^\d+/, (w) => String(Number(w)).replace(/\B(?=(\d{3})+(?!\d))/g, ","));
    amtOut.innerHTML = pt(sym + shown);
    $("kCur").textContent = SIGN[draft.cur] + " → " + SIGN[nextCur(draft.cur, usdOffered(store.state, draft.day))];
    $("xDay").textContent = dayShort(draft.day);
    const opts = dayOptions(store.state.trip);
    const i = opts.indexOf(draft.day);
    $("dPrev").disabled = i <= 0;
    $("dNext").disabled = i === -1 || i >= opts.length - 1;

    const split = splitOf(draft);
    $("xConv").textContent = convHint({ units, cur: draft.cur, rate: draft.rate, usdRate: draft.usdRate, split: draft.split, mode: split.mode });
    unevenBtn.classList.toggle("is-on", split.mode !== "equal");

    const kind = kindNow();
    for (const b of chips.children) b.classList.toggle("is-on", !!kind && b.dataset.q === draft.tagged.label);
    // On or off in words too (#149): a screen reader, and the simulation's look, read aria-pressed.
    for (const b of payerSeals.children) {
      const on = b.dataset.p === draft.payer;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-pressed", String(on));
    }
    for (const b of splitSeals.children) {
      const on = draft.split.includes(b.dataset.p);
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-pressed", String(on));
    }

    // The words line, read back on the display (#149). Names go in as text nodes.
    const say = $("xSay");
    const nodes = whoWords(draft.payer, draft.split, store.state.people.map((p) => p.name), split.mode).map((part) => {
      if (typeof part === "string") return document.createTextNode(part);
      if (part.b !== undefined) return el("b", "", part.b);
      return el("span", "is-out", part.out);
    });
    const sayText = nodes.map((n) => n.textContent).join("");
    if (say.textContent !== sayText || !say.firstChild) say.replaceChildren(...nodes);

    $("regTitle").textContent = draft.editId ? "Change this line" : "Ring up";
    if (draft.editId) go.textContent = "Save";
    else go.replaceChildren("Ring", el("br"), "it up");
    go.disabled = !canGo();
    uneven.render(draft);
    drawAsk(shown);
  }

  // The question in the pad's place (issue #90), or the pad back. shown: the
  // digits as the display groups them. Every figure goes in with textContent.
  function drawAsk(shown) {
    reg.classList.toggle("is-ask", !!asking);
    reg.querySelector(".lcd").classList.toggle("is-ask", asking === "cur");
    $("pad").hidden = !!asking;
    $("xAsk").hidden = asking !== "cur";
    $("xDup").hidden = asking !== "dup";
    if (asking === "dup") $("xDupQ").textContent = dupMsg;
    if (asking !== "cur") return;
    // The display: a boxed ? where the currency was, then the digits.
    const amt = [el("span", "q", "?")];
    for (const part of shown.split(/(,)/)) if (part) amt.push(part === "," ? el("span", "pt", ",") : document.createTextNode(part));
    amtOut.replaceChildren(...amt);
    $("xConv").textContent = askWords;
    $("xAsk").setAttribute("aria-label", askWords);
    const n = Number(draft.amt);
    const r = draft.rate;
    const asYen = r > 0 ? "about " + dollars(Math.round((n / r) * 100)) : "";
    const asCad = r > 0 ? "about " + yen(Math.round(n * r)) : "";
    const verb = draft.editId ? "Save as " : "Ring up ";
    const fill = (b, figure, word, about) => {
      b.querySelector("b").textContent = figure;
      const words = b.querySelector("span");
      words.replaceChildren(word);
      if (about) words.append(el("i", "", about));
      b.setAttribute("aria-label", verb + shown + " " + word + (about ? ", " + about : ""));
    };
    fill($("askYen"), yen(n), "yen", asYen);
    // Whole dollars (no cents can get here): "$12,000", not "$12,000.00".
    fill($("askCad"), dollars(n * 100).replace(/\.00$/, ""), "dollars", asCad);
    const off = $("askOff");
    if (draft.editId) off.textContent = "Save";
    else off.replaceChildren("Ring", el("br"), "it up");
  }

  // Everything about the entry stands still while it asks, so the rule cannot
  // change under the question.
  function setAskInert(on) {
    for (const n of [what, reg.querySelector(".step"), chips, $("xTurn"), $("xWhy"), reg.querySelector(".who")]) n.inert = on;
  }

  function openAsk(kind) {
    asking = kind;
    askLive = false;
    clearTimeout(askTimer);
    askTimer = setTimeout(() => {
      askTimer = null;
      askLive = true;
    }, ASK_GUARD_MS);
    stopHold();
    uneven.close();
    whyOpen = false;
    setAskInert(true);
    render();
    // The group itself, never an answer: Enter must never answer.
    $(kind === "dup" ? "xDup" : "xAsk").focus({ preventScroll: true });
  }

  // The question goes, with its timer; nothing is saved here.
  function endAsk() {
    clearTimeout(askTimer);
    askTimer = null;
    askLive = false;
    if (!asking) return;
    asking = false;
    if ($("xAsk").contains(document.activeElement) || $("xDup").contains(document.activeElement)) document.activeElement.blur();
    setAskInert(false);
  }

  function answer(cur) {
    if (asking !== "cur" || !askLive) return;
    endAsk();
    quietPad();
    // The same whole digits, and an exact split's figures, are now in the
    // currency chosen: yen (#90), or dollars (a small yen amount).
    const was = draft.cur;
    draft.cur = cur;
    if (!canGo()) {
      draft.cur = was;
      render();
      return;
    }
    proceed();
  }

  // "Already rung up" answered (#148): Add it rings the line up; Don't puts
  // it away unsaved, and the keys are ready for the next one.
  function dupAnswer(add) {
    if (asking !== "dup" || !askLive) return;
    endAsk();
    quietPad();
    if (add && canGo()) return send();
    if (!add) {
      resetLine();
      draft.cur = openCur(store.state, draft.day);
    }
    render();
    go.focus({ preventScroll: true });
  }

  // Back: the keys again, the amount still typed. A tap waits out the guard
  // like the answers; Escape (force) does not, as it saves nothing.
  function askBack(force) {
    if (!asking || (!askLive && !force)) return;
    endAsk();
    if (!force) quietPad();
    render();
    go.focus({ preventScroll: true });
  }

  // ---- keys ----

  function press(k) {
    if (asking) return; // the keys are put away while it asks
    if (k === "go") return ringUp();
    if (k === "cur") {
      draft.curTouched = true;
      draft.cur = nextCur(draft.cur, usdOffered(store.state, draft.day));
      if (draft.cur === "JPY") {
        draft.amt = draft.amt.split(".")[0];
        for (const n of Object.keys(draft.exact)) draft.exact[n] = draft.exact[n].split(".")[0];
      }
    } else if (k === "del") {
      draft.amt = draft.amt.slice(0, -1);
    } else if (k === ".") {
      if (draft.cur !== "JPY" && !draft.amt.includes(".")) draft.amt = (draft.amt || "0") + "."; // cents in C$ and US$
    } else {
      // Append as much of the key as fits: two decimals, eight digits.
      const dec = draft.amt.split(".")[1];
      let add = dec === undefined ? k : k.slice(0, 2 - dec.length);
      add = add.slice(0, MAX_DIGITS - draft.amt.replace(".", "").length);
      // Nothing past the backend's limit: as much of the key as stays within it.
      while (add && toUnits(draft.amt + add, draft.cur) > MAX_UNITS[draft.cur]) add = add.slice(0, -1);
      if (!add) return;
      draft.amt += add;
      if (/^0+$/.test(draft.amt)) draft.amt = "";
    }
    showGap();
    render();
  }

  // Exact amounts that no longer add up: open the panel on what is left to assign.
  function showGap() {
    if (draft.mode === "exact" && toUnits(draft.amt, draft.cur) > 0 && !splitOf(draft).ok) unevenUp();
  }

  // One sheet at a time: the uneven panel opens with the reasoning folded
  // (render() redraws the whose-turn line), and the reasoning closes the panel.
  function unevenUp() {
    whyOpen = false;
    uneven.open();
  }

  // The line as the backend takes it. A US$ draft goes as C$ at today's US
  // dollar rate, the original kept in its note (#144). A line being changed
  // keeps its note, except a US$ note whose figure no longer holds.
  function fields() {
    const units = toUnits(draft.amt, draft.cur);
    const split = splitOf(draft);
    const line = {
      day: draft.day, title: what.value.trim(), amount: fromUnits(units, draft.cur), currency: draft.cur,
      paidBy: draft.payer, split: draft.split.slice(), splitMode: split.mode, splitVals: split.vals, kind: kindNow(),
    };
    if (draft.cur === "USD") {
      const c = usdInCad() || { cad: 0, vals: split.vals };
      return { ...line, amount: c.cad / 100, currency: "CAD", splitVals: c.vals, note: usdNote(units, c.cad) };
    }
    return { ...line, note: noteAfterEdit(draft.orig, line) };
  }

  function ringUp() {
    if (!canGo()) return;
    // Dollars typed where yen is likely: ask once first (issue #90).
    if (!asking && yenAsk(draft, store.state)) {
      askWords = "Yen or dollars?";
      return openAsk("cur");
    }
    // A small yen amount, likely dollars: ask once (never twice for one entry).
    if (!asking && smallYenAsk(draft)) {
      draft.smallAsked = true;
      const n = toUnits(draft.amt, "JPY");
      askWords = yen(n) + " or " + dollars(n * 100).replace(/\.00$/, "") + "?";
      return openAsk("cur");
    }
    proceed();
  }

  // A new line the same as one already on its day: ask once first (#148).
  // Never for a line being changed, never twice for one entry; it never blocks.
  function proceed() {
    if (!draft.editId && !draft.dupAsked) {
      const hit = dupOf(store.state, fields());
      if (hit) {
        draft.dupAsked = true;
        dupMsg = dupText(hit, me());
        return openAsk("dup");
      }
    }
    send();
  }

  // Rings the draft up as it stands (or saves the edit): Ring it up, or an
  // answer to the question.
  function send() {
    const line = fields();
    if (draft.editId) {
      const patch = {};
      for (const k of FIELDS) if (!same(line[k], draft.orig[k])) patch[k] = line[k];
      if (line.note !== (draft.orig.note || "")) patch.note = line.note;
      if (splitDiffers(line, draft.orig)) Object.assign(patch, { split: line.split, splitMode: line.splitMode, splitVals: line.splitVals });
      try {
        // A yen line with no rate is saved even unchanged: the backend gives it today's rate (#119).
        const unrated = (store.state.noRate || []).some((x) => x.id === draft.editId);
        if (Object.keys(patch).length || unrated) store.updateExpense(draft.editId, patch);
      } finally {
        close();
      }
      return;
    }
    // What stops a second tap is the reset: once the line is handed over the
    // amount is empty, so #kGo is disabled. It happens even if drawing the
    // line throws, so a retap can never send the same line twice.
    const id = newId();
    try {
      store.addExpense({ id, ...line }); // draws the line before it returns
    } finally {
      resetLine();
      draft.cur = openCur(store.state, draft.day); // the next entry is a new expense, on the same day
      draft.payer = me(); // paid by this phone's person again (#163); the split starts as everyone, as before
      render();
    }
    printLine(id);
  }

  // ---- placing things in view ----

  // Scrolls the Money view so `bottom` (a y on screen) clears the register.
  function clear(bottom) {
    const v = view();
    if (!v) return;
    const regTop = v.getBoundingClientRect().bottom - reg.offsetHeight;
    const over = bottom - (regTop - 16);
    if (over > 0) v.scrollBy({ top: over, behavior: calm() ? "auto" : "smooth" });
  }

  function printLine(id) {
    const row = root.querySelector('#rc .rc-row[data-id="' + id + '"]');
    if (!row) return;
    const bottom = row.getBoundingClientRect().bottom; // before the reveal starts it at no height
    row.classList.add("print");
    clear(bottom);
  }

  function showDay(day) {
    const group = root.querySelector('#rc .rc-group[data-day="' + day + '"]');
    if (group) clear(group.getBoundingClientRect().bottom);
  }

  // ---- open and close ----

  function show() {
    opened = true;
    reg.inert = false;
    reg.classList.add("is-open");
    root.classList.add("reg-open");
    render();
    const v = view();
    if (v) v.style.paddingBottom = 96 + reg.offsetHeight + "px";
    showDay(draft.day);
  }

  // title: a name for "what was it?", put in only when nothing has been typed (Who paid? on Days, #181 C).
  let prefilled = ""; // the name Who paid? put in "what was it?", taken out again if Done leaves it untouched
  function open(day, title = "") {
    // Already open and asking (a day's own Ring up on the receipt, the rail's
    // key): nothing about the entry changes under the question (review M1).
    if (asking) return;
    if (draft.editId) startFresh(day);
    else {
      // Paid by this phone's person, unless a half-typed entry keeps its own (#163).
      draft.payer = openPayer(draft, me(), names(), what.value);
      if (!draft.split.length) draft.split = names();
      draft.day = day || today();
      // A half-typed entry put away with Done keeps its own currency, so its
      // digits never change meaning; an empty one starts as a new entry does (#141).
      if (draft.amt === "") Object.assign(draft, { cur: openCur(store.state, draft.day), curTouched: false });
    }
    if (typeof title === "string" && title.trim() && !draft.editId && draft.amt === "" && what.value.trim() === "" && !draft.tagged) what.value = prefilled = title.trim();
    show();
  }

  function edit(id) {
    const e = store.state.expenses.find((x) => x.id === id && !x.deleted) || (store.state.noRate || []).find((x) => x.id === id && !x.deleted);
    if (!e) return false;
    resetLine();
    const mode = e.splitMode === "parts" || e.splitMode === "exact" ? e.splitMode : null;
    Object.assign(draft, {
      editId: id, orig: { ...e }, amt: typedAmount(e), cur: openCur(store.state, e.day, { line: e }), payer: e.paidBy, day: e.day,
      split: names().filter((n) => e.split.includes(n)), mode,
      tagged: { label: e.title, kind: e.kind || "", title: e.title, filled: CHIPS.some((c) => c.label === e.title) },
    });
    e.split.forEach((n, i) => {
      const v = e.splitVals[i];
      if (mode === "parts") draft.parts[n] = v;
      if (mode === "exact") draft.exact[n] = e.currency === "JPY" ? String(v) : typedAmount({ currency: "CAD", amount: v });
    });
    what.value = e.title;
    show();
    return true;
  }

  function close() {
    // A name Who paid? put in and nothing else typed goes with Done: the next open starts blank.
    if (prefilled && what.value === prefilled && draft.amt === "" && !draft.tagged && !draft.editId) what.value = "";
    prefilled = "";
    endAsk(); // the question and its timer go with the register, also when something else closes it
    wakePad();
    if (!opened) return;
    opened = false;
    stopHold();
    if (draft.editId) startFresh();
    uneven.close();
    whyOpen = false;
    drawTurn();
    reg.classList.remove("is-open");
    reg.inert = true;
    root.classList.remove("reg-open");
    const v = view();
    if (v) v.style.paddingBottom = "";
    if (reg.contains(document.activeElement)) document.activeElement.blur();
    onClose();
  }

  // ---- taps ----

  $("pad").addEventListener("click", (ev) => {
    const b = ev.target.closest(".key");
    if (b && !b.disabled && !padQuiet) press(b.dataset.k);
  });
  $("regDone").addEventListener("click", close);
  $("askYen").addEventListener("click", () => answer("JPY"));
  $("askCad").addEventListener("click", () => answer("CAD"));
  $("askBack").addEventListener("click", () => askBack(false));
  $("dupAdd").addEventListener("click", () => dupAnswer(true));
  $("dupNo").addEventListener("click", () => dupAnswer(false));
  $("xTurn").addEventListener("click", () => {
    whyOpen = !whyOpen;
    if (whyOpen && uneven.isOpen()) {
      uneven.close();
      render();
    } else drawTurn();
  });
  $("xWhy").addEventListener("click", (ev) => {
    if (!ev.target.closest("#xWhyX")) return;
    whyOpen = false;
    drawTurn();
    $("xTurn").focus({ preventScroll: true });
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || !opened) return;
    // While it asks, Escape is Back.
    if (asking) return askBack(true);
    // WIDE: Escape is the top-most panel's Done, so the uneven panel's own first.
    if (isWide() && uneven.isOpen()) $("unDone").click();
    else close();
  });
  // WIDE: a computer's keyboard is the register's keys while it is open and
  // nothing is being typed into a field: digits, "." (or ","), Backspace (⌫) and Enter
  // (Ring it up). Enter on a button reached with Tab presses that button; on
  // one last clicked with the mouse (a chip, a key) it is still Ring it up.
  let tabbed = false; // the focus was last moved by Tab, not by a click
  document.addEventListener("pointerdown", () => {
    tabbed = false;
  }, true);
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Tab") tabbed = true;
    // keyCode 229: an input method is at work (Safari confirms a conversion with Enter and isComposing false).
    // While it asks, digits and Enter do nothing (Enter must never answer).
    if (!opened || asking || ev.defaultPrevented || ev.isComposing || ev.keyCode === 229 || ev.ctrlKey || ev.metaKey || ev.altKey || !isWide()) return;
    const at = ev.target instanceof Element ? ev.target : null;
    if (at && at.closest("input, textarea, select, [contenteditable]")) return;
    let k = null;
    // The decimal point: "." or, from a numpad that types a comma, ",".
    if (/^[0-9]$/.test(ev.key) || ev.key === ".") k = ev.key;
    else if (ev.key === ",") k = ".";
    else if (ev.key === "Backspace") k = "del";
    else if (ev.key === "Enter" && !(tabbed && at && at.closest("button, a"))) k = "go";
    if (!k) return;
    ev.preventDefault();
    press(k);
  });
  what.addEventListener("input", render);
  what.addEventListener("keydown", (ev) => {
    // An Enter that confirms a Japanese conversion (isComposing, or keyCode 229
    // in Safari) belongs to the input method: no blur, no ring up.
    if (ev.key !== "Enter" || ev.isComposing || ev.keyCode === 229) return;
    what.blur();
    // WIDE: Enter after the title rings it up, as the keys' Ring it up would.
    if (isWide()) {
      ev.preventDefault();
      press("go");
    }
  });
  chips.addEventListener("click", (ev) => {
    const b = ev.target.closest(".chip");
    if (!b) return;
    const chip = CHIPS.find((c) => c.label === b.dataset.q);
    // A typed name stays: the chip only sets the kind (#147). An empty field,
    // or one a chip filled, takes the chip's word.
    const text = what.value.trim();
    if (text === "" || (draft.tagged && draft.tagged.filled && text === draft.tagged.title)) {
      what.value = chip.label;
      draft.tagged = { ...chip, title: chip.label, filled: true };
    } else draft.tagged = { ...chip, title: text, filled: false };
    render();
  });
  payerSeals.addEventListener("click", (ev) => {
    const b = ev.target.closest(".seal");
    if (!b) return;
    draft.payer = b.dataset.p;
    draft.chosen = true;
    render();
  });

  // A new entry with nothing typed and the ¥/$ key untouched follows its day
  // (fix round 1): yen on a day in Japan, dollars on the eve or the Toronto day.
  // Once digits are typed, or the key pressed, the currency stays as it is.
  function followDay() {
    if (!draft.editId && draft.amt === "" && !draft.curTouched) draft.cur = openCur(store.state, draft.day);
  }

  const stepDay = (n) => {
    const opts = dayOptions(store.state.trip);
    const i = opts.indexOf(draft.day) + n;
    if (i >= 0 && i < opts.length) draft.day = opts[i];
    draft.chosen = true;
    followDay();
    render();
  };

  // A new open (js/app.js: back after 30 minutes or more away, or on a new
  // trip day; issue #161): an untouched pad (a new entry, nothing typed, no
  // chip, the ¥/$ key and the uneven panel never used, no question up, no payer, split or day chosen) is put
  // away. One with anything in it stays; with no amount typed its day is
  // today's again and its currency follows (#141 fix round 1, M1: left open
  // across the flight). Nothing typed is ever changed. Returns true while the
  // register is still up.
  function newOpen() {
    if (!opened) return false;
    const untouched = !asking && !draft.editId && draft.amt === "" && what.value.trim() === "" && !draft.tagged && !draft.curTouched && !draft.mode && !draft.chosen;
    if (untouched) {
      close();
      startFresh(); // the next open is a new receipt: this phone's person paying, today, its currency (#163)
      return false;
    }
    if (asking || draft.editId || draft.amt !== "" || draft.chosen) return true;
    draft.day = today();
    followDay();
    render();
    return true;
  }
  $("dPrev").addEventListener("click", () => stepDay(-1));
  $("dNext").addEventListener("click", () => stepDay(1));

  function openUneven() {
    if (!draft.mode) draft.mode = "parts";
    unevenUp();
    render();
  }
  unevenBtn.addEventListener("click", openUneven);

  // Split seals: a tap turns a person in or out (never the last one); a
  // 500 ms hold opens the uneven panel instead.
  let holdTimer = null;
  let held = false;
  const stopHold = () => {
    clearTimeout(holdTimer);
    holdTimer = null;
  };
  splitSeals.addEventListener("pointerdown", () => {
    held = false;
    stopHold();
    holdTimer = setTimeout(() => {
      holdTimer = null;
      held = true;
      openUneven();
    }, HOLD_MS);
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) splitSeals.addEventListener(type, stopHold);
  splitSeals.addEventListener("contextmenu", (ev) => ev.preventDefault());
  splitSeals.addEventListener("click", (ev) => {
    if (held) {
      held = false;
      return;
    }
    const b = ev.target.closest(".seal");
    if (!b) return;
    const name = b.dataset.p;
    draft.chosen = true;
    if (draft.split.includes(name)) {
      if (draft.split.length > 1) draft.split = draft.split.filter((n) => n !== name);
    } else {
      draft.split = names().filter((n) => n === name || draft.split.includes(n));
    }
    showGap();
    render();
  });

  // The trip was taken off this phone: the sheet closes, the line being typed
  // goes, and no person or turn stays drawn.
  let wiped = false;
  function wipe() {
    close();
    startFresh();
    peopleShown = "";
    payerSeals.replaceChildren();
    splitSeals.replaceChildren();
    turnShown = null;
    whyOpen = false;
    drawTurn();
  }

  store.subscribe(() => {
    if (store.state.status === "nokey") {
      if (!wiped) {
        wiped = true;
        wipe();
      }
      return;
    }
    wiped = false;
    if (opened) render();
  });
  startFresh();
  render();

  return { open, edit, close, newOpen, isOpen: () => opened };
}
