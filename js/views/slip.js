/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The settlement slip (旅費精算書): who pays whom right now, the stamp spot on
// each open transfer, stamped payments (newest first, folded beyond two),
// show the working, the routing sentence, the e-Transfer address, Remind,
// who can't pay you yet (#166) and the Simplify switch (the owner's alone,
// one setting for the whole trip, #165; another phone says it in words).
//
// mountSlip(el, store) draws into el and redraws on store changes, but only
// when what it shows has changed, so a stamp's hit is not restarted and a
// half-typed amount keeps its place. Names and addresses go in as
// textContent; the stamp's SVG is built from numbers only (js/stamp.js).
//
// remindText and sentCents are pure, and nothing here touches the DOM at
// import time, so tests import this module in Node.

import { owedList, direct, routedVia, balances, tripSimplify } from "../money.js";
import { dollars, yen, pt, dayHead, localDay, tripSpan, issuer, ownerName, willSend } from "../format.js";
import { paidStampSVG, boxSealSVG } from "../stamp.js";
import { wetInk } from "../fx.js";
import { thud } from "../sound.js";
import { drawWorking, routeSentence, whyLines, fillParts, centsNote, CENTS_NOTE } from "./working.js";
import { copyText } from "../clip.js";
import { rateDay } from "../time.js";

const ARM_MS = 8000;
// Settling (effect 1A, Mo 2026-12-06): the last stamp lands; SEAL_MS later a
// 精算済 seal as wide as the receipt comes down across the payments (it hits
// the paper IMPACT_MS after it starts: the thud), the paper dips, the ink
// spreads and the receipt tears off the head; FILE_MS after the seal started
// the slip folds to its filed line (mock-up 2B), the square seal on the head.
const SEAL_MS = 900; // last stamp -> the big seal starts down
const IMPACT_MS = 330; // seal starts -> it hits the paper (the thud)
const FILE_MS = 3700; // seal starts -> the slip is filed
const FOLD = 2;
const MAX_CENTS = 10000000; // $100,000, the backend's limit
const ASK = "Pay each person directly? You’ll make more payments. The totals are the same.";
const ENTER = "Enter what was sent.";
// A stamp on its way looks settled for this long, then says that it waits. An
// ordinary send is two requests one after the other (js/store.js lookFirst):
// their parts, timed from a computer on Dec 23, 2026, add up to about 4 to 6
// seconds, more when the trip has moved and is loaded first (not timed on a
// phone). One with no answer is given up only after 30 (js/api.js). So ten:
// past the ordinary, well before the give-up.
const LATE_MS = 10000;
const capital = (t) => t[0].toUpperCase() + t.slice(1);
const NOT_STAMPED = "That wasn’t stamped. Tap the spot to stamp it again.";

// "250", "250.3", "250.30", "250,30" (a decimal comma, as some keypads type)
// or ".5" -> cents; anything else, zero or too much -> null. Read on the
// string: no floating point.
export function sentCents(str) {
  const m = /^(\d{0,6})(?:[.,](\d{1,2}))?$/.exec(String(str).trim());
  if (!m || (m[1] === "" && m[2] === undefined)) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] || "").padEnd(2, "0"));
  return cents > 0 && cents <= MAX_CENTS ? cents : null;
}

// ---- a payment handed over in yen (#100) ----
// The rate a yen payment is stamped at: today's, to two places (what the line
// says, and what is saved), or null with no rate on the phone (never guessed).
export function stampRate(rateToday) {
  const r = Number(rateToday);
  return isFinite(r) && r > 0 ? Math.round(r * 100) / 100 : null;
}
// What was typed into the yen box, as digits only: no commas, no leading zeros, at most 9.
// Yen has no decimals: anything from a point on is dropped ("24,000.00" is ¥24,000).
export function yenDigits(str) {
  return String(str ?? "").split(".")[0].replace(/\D/g, "").replace(/^0+/, "").slice(0, 9);
}
// Which rate the phone has, in the words of the line under a yen amount
// (coordinator's ruling, fix round 1): never "today’s rate" when it is not.
// The backend's stand-in (rateSource "fallback"): "the stand-in rate". Today's
// rate from a load on an earlier Japan day: "the rate of Fri Dec 11". The last
// good rate when today's could not be fetched ("last"; its day is not known),
// or a rate with no load to date it: "the last rate fetched".
export function rateWords(source, loadedAt, nowMs) {
  if (source === "fallback") return "the stand-in rate";
  if (source !== "live" || !Number.isFinite(loadedAt)) return "the last rate fetched";
  const day = rateDay(loadedAt);
  return day === rateDay(nowMs) ? "today’s rate" : "the rate of " + dayHead(day, []).en;
}
// Whole yen -> the cents it stamps: Math.round((yen / rate) * 100).
export const yenCents = (n, rate) => Math.round((n / rate) * 100);
// Cents -> whole yen at the rate: the other way.
export const centsYen = (cents, rate) => Math.round((cents * rate) / 100);
// "¥111.00": a rate as the slip says it.
export const rateText = (rate) => "¥" + rate.toFixed(2);
// "¥24,000 at ¥111.00": a stamped payment's yen, or "" for one in dollars.
export function paidYenText(p) {
  return p && Number(p.jpy) > 0 && Number(p.rate) > 0 ? yen(p.jpy) + " at " + rateText(Number(p.rate)) : "";
}
// The line under a yen amount, before the second tap: { stamps: "C$216.22",
// small: "¥24,000 at ¥111.00 to the dollar, today’s rate. C$5.51 stays to pay." },
// or null when the box holds no amount. owedCents: what the transfer is;
// which: rateWords() for the rate.
export function convWords(digits, rate, owedCents, which = "today’s rate") {
  const n = Number(yenDigits(digits));
  if (!(n > 0) || !(rate > 0)) return null;
  const cents = yenCents(n, rate);
  const left = owedCents - cents;
  return {
    stamps: dollars(cents),
    small: yen(n) + " at " + rateText(rate) + " to the dollar, " + which + "." + (left > 0 ? " " + dollars(left) + " stays to pay." : ""),
  };
}
// The key beside the amount, from the register (js/views/register.js kCur).
const CUR_KEY = { CAD: ["C$ → ¥", "Enter it in yen"], JPY: ["¥ → C$", "Enter it in dollars"] };
// "24000" -> "24,000" for the yen box.
const grouped = (digits) => (digits ? yen(Number(digits)).slice(1) : "");

// The words of the 振込先 field: the address and its sub-line, or, with no
// address saved (empty or spaces), the sentence that says so.
export function payWords(toName, address) {
  const a = address === undefined || address === null ? "" : String(address).trim();
  if (!a) return { none: toName + " hasn’t added an e-Transfer address yet. Ask " + toName + " how to pay." };
  return { address: a, sub: toName + "’s e-Transfer address" };
}

// The line where the Simplify switch is, on any phone but the owner's (#165):
// "Simplify is on for everyone (Mika’s setting)", with the owner's name. Pure.
export function simpLine(on, owner) {
  return "Simplify is " + (on ? "on" : "off") + " for everyone (" + owner + "’s setting)";
}

// What the backend lets a payment go over by (Pure.js OVERPAY_SLACK_CENTS_).
const OVERPAY_SLACK_CENTS = 100;
// The room a transfer leaves, by the plan the slip draws (Pure.js payRoom):
// with Simplify on, the smaller of what the payer owes and the receiver is
// owed overall; with it off, the transfer itself (the direct pair debt).
// "" when `cents` fits, else the backend's sentence: "That is more than
// Aron owes now (C$48.20)" ("you owe" for the viewer). v: what read() gives;
// t: the open transfer. Pure.
export function overText(v, t, cents) {
  const bal = v.bal || {};
  const room = v.simplify ? Math.max(0, Math.min(-(bal[t.from] || 0), bal[t.to] || 0)) : t.cents;
  if (cents - room <= OVERPAY_SLACK_CENTS) return "";
  return "That is more than " + (t.from === v.me ? "you owe" : t.from + " owes") + " now (" + dollars(room) + ")";
}

// Owed money with no e-Transfer address of your own (#166): who can't pay
// you yet, in the trip's order. "Aron can’t pay you yet: add your e-Transfer
// address"; "Aron and Tess …"; "Aron, Tess and Jo …". Pure.
export function cantPayText(names) {
  const list = (names || []).filter(Boolean);
  if (!list.length) return "";
  const who = list.length === 1 ? list[0] : list.slice(0, -1).join(", ") + " and " + list[list.length - 1];
  return who + " can’t pay you yet: add your e-Transfer address";
}

// Who owes the viewer on the slip while the viewer has no e-Transfer address
// (empty or spaces): their names in the trip's order, or [] (#166). s: what
// read() gives (me, open, address, people). Pure.
export function cantPay(v) {
  if (!v || !v.me || (v.address && v.address[v.me])) return [];
  const from = new Set(v.open.filter((t) => t.to === v.me && t.from !== v.me).map((t) => t.from));
  return v.people.map((p) => p.name).filter((n) => from.has(n));
}

// The line under the form: tells someone with something to pay to send first.
export const footLine = (mine) =>
  mine ? "Send it from your bank, then stamp 済 here. What’s left is always what’s shown here." : "Stamp it the moment you send. What’s left is always what’s shown here.";

const plain = (cents) => Math.floor(cents / 100) + "." + String(cents % 100).padStart(2, "0");

// The message Remind hands to the share sheet.
export function remindText(me, transfer, people) {
  const mine = (people || []).find((p) => p.name === me);
  const address = mine && mine.etransfer ? String(mine.etransfer).trim() : "";
  return transfer.from + ", you owe me " + dollars(transfer.cents) + " for the Japan trip." + (address ? " e-Transfer: " + address : "");
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function button(cls, text) {
  const b = el("button", cls, text);
  b.type = "button";
  return b;
}

// The slip is settled when nothing is left open and something was stamped:
// { count, cents, day, seed } (day: the newest stamp's, on the phone's own
// calendar; seed: its stamp's, for the seal), else null.
// `stamps`: the payments not removed, newest first.
export function settledOf(open, stamps) {
  if (open.length || !stamps.length) return null;
  const ms = Date.parse(stamps[0].stampedAt);
  return {
    count: stamps.length,
    cents: stamps.reduce((a, p) => a + Math.round(p.cad * 100), 0),
    day: localDay(isFinite(ms) ? ms : Date.now()),
    seed: stamps[0].seed,
  };
}

// The filed slip's one line: "Settled Sat Dec 19" / "2 payments, $500.00 in all".
export function filedText(st) {
  return {
    head: "Settled " + dayHead(st.day, []).en,
    sub: st.count + (st.count === 1 ? " payment, " : " payments, ") + dollars(st.cents) + " in all",
  };
}

const COUNT = ["", "One person", "Two people", "Three people", "Four people", "Five people", "Six people", "Seven people", "Eight people", "Nine people", "Ten people"];

// The voucher's 但 line (what it is for): "Japan, Dec 10 to 20, 2037. Three people."
// Text from the Sheet: it goes on the page with textContent only.
export function purposeLine(trip, people) {
  const n = people.length;
  const name = trip && trip.name ? String(trip.name) : "";
  const year = trip && trip.end ? trip.end.slice(0, 4) : "";
  // The year once: after the dates, unless the trip's name already has it.
  const when = trip && trip.start && trip.end ? tripSpan(trip) + (name.includes(year) ? "" : ", " + year) : "";
  const what = [name, when].filter(Boolean).join(", ");
  const who = COUNT[n] || n + " people";
  return (what ? what + ". " : "") + who + ".";
}

// The voucher's number: the payments stamped so far, and this one.
export const voucherNo = (stamps) => "No." + String(stamps + 1).padStart(4, "0");

const keyOf = (t) => t.from + ">" + t.to;
const centsOf = (p) => Math.round(p.cad * 100);
const calm = () => !!(globalThis.matchMedia && globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches);
const newestFirst = (a, b) => (a.stampedAt === b.stampedAt ? 0 : String(b.stampedAt || "") < String(a.stampedAt || "") ? -1 : 1);

// What is left to settle, for the Days strip and the app's opening screen
// (#99): viewerOwed on a state whose lists may not be loaded yet, plus held,
// the yen lines still waiting for a rate (store.state.noRate: Money says they
// are not counted yet). Reads only; changes nothing.
export function settleState(s) {
  const arr = (v) => (Array.isArray(v) ? v : []);
  const held = arr(s.noRate).filter((e) => e && !e.deleted).length;
  return { ...viewerOwed({ ...s, people: arr(s.people), expenses: arr(s.expenses), payments: arr(s.payments) }), held };
}

// Who owes whom, under the trip's one Simplify setting, the owner's (#165:
// every phone draws the same plan; a person's own row is not read):
// { names, live, simplify, provisional, list, bal }. The one source for both the slip and
// the sentence at the top of Money (#say), so they cannot disagree.
export function viewerOwed(s) {
  const names = s.people.map((p) => p.name);
  const live = s.expenses.filter((e) => !e.deleted);
  const simplify = tripSimplify(s.people);
  const provisional = !!s.settlementProvisional;
  return { names, live, simplify, provisional, list: owedList(names, live, s.payments, simplify), bal: balances(names, live, s.payments) };
}

// What the slip shows, from the store's state. null: nothing to show yet.
function read(s) {
  if (!s.trip || !s.trip.start || !s.people.length) return null;
  const { names, live, simplify, provisional, list, bal } = viewerOwed(s);
  const directList = simplify ? direct(names, live, s.payments) : list;
  const open = list.map((t) => ({ ...t, key: keyOf(t), via: simplify ? routedVia(t, directList, names) : null }));
  const stamps = s.payments.filter((p) => !p.removed).sort(newestFirst);
  const address = Object.fromEntries(s.people.map((p) => [p.name, p.etransfer ? String(p.etransfer).trim() : ""]));
  // The Simplify switch is the owner's alone (#165): the first person by order,
  // on their own link (the backend takes it from no other key; review M5).
  const owner = s.personal === true && s.people.length && s.me && s.people[0].name === s.me;
  return { me: s.me, owner: !!owner, ownerName: ownerName(s.people), simplify, provisional, bal, people: s.people, live, payments: s.payments, open, stamps, address, purpose: purposeLine(s.trip, s.people), mark: issuer(s.people), rate: stampRate(s.rateToday), rateWords: rateWords(s.rateSource, s.loadedAt, Date.now()), noSignal: s.hasNetwork === false, waits: capital(willSend(s)) };
}

// onAddress(): the viewer's own e-Transfer address field, opened (#166).
export function mountSlip(slip, store, { onAddress = () => {} } = {}) {
  // What this phone is doing on the slip; never saved.
  // typed: the amount was changed by hand, so a sync must not overwrite it.
  // cur: what the armed amount is in, "CAD" (always on arming) or "JPY" (#100;
  // amt is then whole yen, digits only). swap: { cur, amt, shown } from the
  // last press of the key, so pressing it back gives the figure that was there.
  const ui = { armed: null, amt: "", typed: false, err: false, work: null, lines: false, rm: null, older: false, ask: false, cur: "CAD", swap: null };
  let fresh = new Set(); // payment ids to draw with the hit, once
  let armTimer = null;
  const notice = el("p", "slip-provisional", "Provisional. Some changes haven’t synced. Check the amount again before sending money.");
  notice.id = "slipProvisional";
  let shown = null; // signature of the last drawing
  let view = null;
  // The settled seal. phase: null (not settled), "stamped" (the last stamp
  // has just landed here; the seal is on its way), "sealed" (the big seal is
  // on the receipt, which tears off the head: the slip is drawn in two pieces)
  // or "filed". unfiled: Open was tapped. land: draw the big seal coming
  // down, once (any later draw of the sealed phase draws its end state).
  // gone: the receipt has torn off, so the fold is empty until Open. hold:
  // the filing draw, before the fold starts to close.
  // owed: nothing is left open here, but a stamp is not saved yet and could
  // still be withdrawn (#164): the seal waits for it.
  const seal = { phase: null, unfiled: false, land: false, gone: false, hold: false, owed: false };
  let sealTimers = [];

  function disarm() {
    clearTimeout(armTimer);
    armTimer = null;
    ui.armed = null;
    ui.err = false;
  }

  // The armed row is left alone for ARM_MS, then disarmed. Never while the
  // amount is being edited (it has focus) or the page is hidden (they went
  // to the bank app to check): it never closes or clears under them (iPhone
  // audit, Dec 12); it looks again ARM_MS later. Once the field is left on a
  // visible page the row disarms as before, so a stray tap days later never
  // stamps an old figure (review, Dec 12).
  function editing() {
    const a = document.activeElement;
    return (!!a && a.id === "stampAmt" && slip.contains(a)) || document.visibilityState === "hidden";
  }

  // A figure typed into a row that then disarmed: offered again when that
  // row is armed next, only while what it owes (and the rate, in yen) is
  // still exactly what it was. Otherwise the owed amount, as always.
  let kept = null;

  function startTimer() {
    clearTimeout(armTimer);
    armTimer = setTimeout(() => {
      if (editing()) return startTimer();
      const t = ui.typed && view && view.open.find((x) => x.key === ui.armed);
      kept = t ? { key: t.key, cents: t.cents, rate: view.rate, amt: ui.amt, cur: ui.cur } : null;
      disarm();
      draw();
    }, ARM_MS);
  }

  function shake() {
    if (seal.phase === "sealed") return; // the big seal's press is the shake now
    slip.classList.remove("shake");
    void slip.offsetWidth; // play the shake again
    slip.classList.add("shake");
  }

  function clearSeal() {
    sealTimers.forEach(clearTimeout);
    sealTimers = [];
    Object.assign(seal, { phase: null, unfiled: false, land: false, gone: false, hold: false, owed: false });
  }

  // Follows the slip into and out of being settled. Nothing while a stamp is
  // still on its way: the seal comes once every one is saved. Settled when first drawn
  // (or after a reload): filed at once. Settled while on screen: the big seal
  // comes down and the receipt tears off (all CSS keyframes from the one
  // draw), then the slip is filed; with reduced motion it is simply filed.
  function track(before, v) {
    const st = v && settledOf(v.open, v.stamps);
    if (!st) {
      clearSeal();
      return;
    }
    if (seal.phase) return;
    const here = seal.owed || !!(before && before.open.length); // settled while on screen
    if (v.stamps.some((p) => p.pending)) {
      seal.owed = here;
      return;
    }
    seal.owed = false;
    if (!here || calm()) {
      seal.phase = "filed";
      return;
    }
    seal.phase = "stamped";
    sealTimers.push(setTimeout(() => {
      seal.phase = "sealed";
      seal.land = true;
      draw();
      sealTimers.push(setTimeout(thud, IMPACT_MS));
      sealTimers.push(setTimeout(fileNow, FILE_MS));
    }, SEAL_MS));
  }

  // The receipt has gone: today's filed slip, its fold still open and empty,
  // then the fold closes. The open fold is laid out (a forced reflow) before
  // is-filed goes on, so the fold's transition plays from it.
  function fileNow() {
    Object.assign(seal, { phase: "filed", gone: true, hold: true });
    draw(true);
    void slip.offsetHeight;
    seal.hold = false;
    fileClasses();
  }

  // Filed or not is a class on the slip, so the fold plays between the two.
  function fileClasses() {
    const filed = seal.phase === "filed" && !seal.unfiled && !seal.hold;
    slip.classList.toggle("is-filed", filed);
    slip.classList.toggle("is-gone", seal.phase === "filed" && seal.gone);
    const inner = slip.querySelector(".fold > div");
    if (inner) inner.inert = filed;
  }

  // ---- drawing ----

  const who = (v, name, cap) => (name === v.me ? (cap ? "You" : "you") : name);

  function paidDay(v, p) {
    const ms = Date.parse(p.stampedAt);
    // The day a stamp was made is the time of a change: the phone's own zone, not the trip's.
    if (!isFinite(ms)) return "Paid.";
    return "Paid " + dayHead(localDay(ms), []).en + ".";
  }

  // 振込先: where to send it, printed on the row that is yours to pay.
  function payField(v, t) {
    const w = payWords(t.to, v.address[t.to]);
    const box = el("div", "s-pay");
    const l = el("span", "s-pay-l");
    l.append(el("b", "", "振込先"), "Send it to");
    box.append(l);
    if (w.none) {
      box.append(el("span", "s-pay-a is-none", w.none));
      return box;
    }
    const a = el("span", "s-pay-a", w.address);
    a.append(el("small", "", w.sub));
    const c = button("s-pay-c", "Copy");
    c.dataset.key = t.key;
    c.setAttribute("aria-label", "Copy " + t.to + "’s e-Transfer address");
    if (v.provisional) c.setAttribute("aria-describedby", "slipProvisional");
    box.append(a, c);
    return box;
  }

  function openRow(v, t) {
    const armed = ui.armed === t.key;
    const row = el("div", "s-row is-open");
    row.dataset.key = t.key;
    const left = el("div", "s-l");
    left.append(el("div", "s-who", who(v, t.from, true) + " → " + who(v, t.to)));
    if (armed) {
      const inYen = ui.cur === "JPY";
      const amt = el("label", "s-amt is-edit");
      const input = el("input");
      input.id = "stampAmt";
      input.type = "text";
      input.inputMode = inYen ? "numeric" : "decimal";
      input.autocomplete = "off";
      input.setAttribute("aria-label", inYen ? "Amount handed over, in yen" : "Amount sent, in dollars");
      input.value = inYen ? grouped(ui.amt) : ui.amt;
      amt.append(el("span", "s-cur", inYen ? "¥" : "C$"), input);
      // The register's key: only with a rate on the phone (never guessed).
      if (v.rate) {
        const [label, aria] = CUR_KEY[ui.cur];
        const key = button("s-curk", label);
        key.setAttribute("aria-label", aria);
        amt.append(key);
        amt.classList.add("has-key");
      }
      left.append(amt);
      if (inYen) {
        const conv = el("div", "s-conv");
        conv.setAttribute("aria-live", "polite");
        fillConv(conv, v, t);
        left.append(conv);
      }
      const sub = el("div", "s-sub");
      if (ui.err) sub.append(el("span", "s-err", typeof ui.err === "string" ? ui.err : ENTER));
      else sub.textContent = "Did " + (t.to === v.me ? "it land" : t.to + " get it") + "? Tap again to mark paid.";
      left.append(sub);
    } else {
      const amt = button("s-amt");
      amt.innerHTML = pt(dollars(t.cents)); // pt() escapes before adding its spans
      amt.setAttribute("aria-expanded", String(ui.work === t.key));
      left.append(amt);
    }
    if (t.via) left.append(fillParts(el("p", "s-route"), routeSentence(t, t.via, v.me, v.bal)));
    if (v.me && t.to === v.me && t.from !== v.me) {
      const r = button("remind", "Remind");
      r.dataset.key = t.key;
      left.append(r);
    }
    const spot = button("spot" + (armed ? " is-armed" : ""));
    spot.dataset.key = t.key;
    spot.setAttribute("aria-label", armed ? "Tap again to mark paid" : "Mark " + t.from + " to " + t.to + " as paid");
    spot.append(el("span", "ghost", "済"));
    row.append(left, spot);

    const mine = !!v.me && t.from === v.me;
    if (mine) row.append(payField(v, t));
    const address = v.address[t.to];
    if (armed && address && !mine) {
      const send = el("div", "s-send");
      const to = el("span", "", address);
      to.id = "sendTo";
      const copy = button("", "Copy");
      copy.id = "copyTo";
      if (v.provisional) copy.setAttribute("aria-describedby", "slipProvisional");
      send.append(el("span", "s-send-l", "e-Transfer to"), to, copy);
      row.append(send);
    }
    if (ui.work === t.key) row.append(drawWorking(t.from, { me: v.me, live: v.live, payments: v.payments, linesOpen: ui.lines }));
    return row;
  }

  // "Stamps $216.22" and what it is in yen, under a yen amount; hidden while the box holds none.
  function fillConv(conv, v, t) {
    const w = convWords(ui.amt, v.rate, t.cents, v.rateWords);
    conv.hidden = !w;
    if (!w) return conv.replaceChildren();
    const b = el("b");
    b.innerHTML = pt(w.stamps); // pt() escapes before adding its spans
    conv.replaceChildren("Stamps ", b, el("small", "", w.small));
  }

  // The stamps not saved yet: id -> { at, timer, waits }. One on its way looks
  // like a saved one from the tap. It says that it waits (faded, in the words
  // of a waiting line on the receipt) once the store says so, the phone has no
  // signal, or LATE_MS have passed; and then until it is saved, so it never
  // goes back and forth. The timer says it on time; the clock says it after a
  // sleep that held the timer. Only how the row looks: the settled seal and
  // the summary still go by p.pending.
  const sends = new Map();
  function watchSends(v) {
    const pending = new Map((v ? v.stamps : []).filter((p) => p.pending).map((p) => [p.id, p]));
    for (const [id, s] of sends) {
      if (pending.has(id)) continue;
      clearTimeout(s.timer);
      sends.delete(id);
    }
    for (const [id, p] of pending) {
      let s = sends.get(id);
      if (!s) {
        s = { at: Date.now(), timer: null, waits: false };
        sends.set(id, s);
      }
      if (p.waiting || v.noSignal || Date.now() - s.at >= LATE_MS) s.waits = true;
      if (s.waits) clearTimeout(s.timer);
      else if (s.timer === null) {
        s.timer = setTimeout(() => {
          s.waits = true;
          markPending(view);
        }, LATE_MS);
      }
    }
  }
  const waits = (p) => !!p.pending && !!sends.get(p.id) && sends.get(p.id).waits;

  function paidRow(v, p, hit) {
    const row = el("div", "s-row is-paid" + (waits(p) ? " is-pending" : ""));
    row.dataset.pid = p.id;
    const left = el("div", "s-l");
    const amt = el("div", "s-amt");
    amt.innerHTML = pt(dollars(centsOf(p)));
    left.append(el("div", "s-who", who(v, p.from, true) + " → " + who(v, p.to)), amt);
    // Handed over in yen (#100): what and at which rate, under the dollars.
    const inYen = paidYenText(p);
    if (inYen) left.append(el("div", "s-yen", inYen));
    left.append(el("div", "s-sub", paidSub(v, p)));
    const spot = button("spot");
    spot.dataset.pid = p.id;
    spot.setAttribute("aria-label", "Paid. Undo paid?");
    const stamp = el("div", hit ? "stamp hit" : "stamp");
    const rot = Number(p.rot);
    stamp.style.setProperty("--rot", (isFinite(rot) ? rot : 0) + "deg");
    // Built only from numbers and constants (js/stamp.js), so innerHTML is safe.
    stamp.innerHTML = paidStampSVG(p.seed);
    spot.append(stamp);
    if (hit) wetInk(stamp); // just landed: still wet (js/fx.js)
    row.append(left, spot);
    if (ui.rm === p.id) {
      const rm = el("div", "s-rm");
      const yes = button("rm-yes", "Undo");
      yes.dataset.rm = p.id;
      const keep = button("rm-keep", "Cancel");
      keep.dataset.keep = "";
      rm.append(yes, keep);
      row.append(rm);
    }
    return row;
  }

  function paidSub(v, p) {
    if (waits(p)) return v.waits;
    const done = !v.open.some((t) => t.from === p.from && t.to === p.to);
    return paidDay(v, p) + (done ? " Nothing more to send." : "");
  }

  // A stamp that starts to wait, or is saved, changes in place: redrawing the
  // row would play its hit again, or cut it short.
  function markPending(v) {
    for (const row of slip.querySelectorAll(".s-row.is-paid[data-pid]")) {
      const p = v.stamps.find((x) => x.id === row.dataset.pid);
      if (!p) continue;
      row.classList.toggle("is-pending", waits(p));
      const sub = row.querySelector(".s-sub");
      const want = paidSub(v, p);
      if (sub && sub.textContent !== want) sub.textContent = want;
    }
  }

  function simpBlock(v) {
    const box = el("div", "simp");
    // Another person's phone: the setting in words, where the switch is on the owner's (#165).
    if (!v.owner) {
      const line = el("p", "s-route", simpLine(v.simplify, v.ownerName));
      line.id = "simpLine";
      box.append(line);
      return box;
    }
    const sw = button("simp-sw");
    sw.id = "simp";
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-checked", String(v.simplify));
    const track = el("span", "simp-t");
    track.append(el("i"));
    sw.append(el("span", "simp-l", "Simplify: fewest payments"), track);
    const ask = el("div", "simp-ask");
    ask.id = "simpAsk";
    ask.hidden = !ui.ask;
    const keep = button("simp-keep", "Keep on");
    keep.id = "simpKeep";
    const off = button("simp-off", "Turn off");
    off.id = "simpOff";
    const btns = el("div", "simp-b");
    btns.append(keep, off);
    ask.append(el("p", "simp-q", ASK), btns);
    box.append(sw, ask);
    return box;
  }

  // The settled slip (mock-up 2B): everything under the head in a fold, the
  // filed line with Open, the binder holes and the square seal.
  // The voucher (mock-up 1A): the carbon copy (控) of a 精算書 torn from a
  // pad, its form printed in indigo: a revenue-stamp box, the title, the copy
  // mark and its number, then the column heads.
  function voucherHead(v) {
    const h = el("div", "cf-h");
    const inshi = el("div", "cf-inshi");
    inshi.setAttribute("aria-hidden", "true");
    inshi.append(el("b", "", "収入"), el("b", "", "印紙"));
    const t = el("div", "slip-t cf-t");
    t.append(el("b", "", "旅費精算書"), el("span", "", "Trip settlement · " + v.mark));
    const no = el("div", "cf-no");
    no.append(el("b", "", "控"), el("i", "", voucherNo(v.stamps.length)));
    h.append(inshi, t, no);
    return h;
  }

  // How it adds up (#151 A): one sentence a person, under the transfers. The
  // figures are working() for each person and the settlement's own balance.
  // cents: the shares differ only by rounding (#186 A): the 端数 line under them.
  function whyBlock(lines, cents = false) {
    const box = el("div", "cf-why");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "How it adds up");
    const h = el("div", "cf-why-h");
    const jp = el("b", "", "内訳");
    jp.setAttribute("aria-hidden", "true");
    h.append(jp, el("span", "", "How it adds up"));
    box.append(h);
    for (const l of lines) {
      const p = fillParts(el("p"), l.parts);
      if (l.me) p.className = "is-me";
      box.append(p);
    }
    if (cents) {
      const n = el("p", "cf-why-n");
      const jp = el("b", "", "端数");
      jp.setAttribute("aria-hidden", "true");
      n.append(jp, CENTS_NOTE);
      box.append(n);
    }
    return box;
  }

  function cols() {
    const c = el("div", "cf-cols");
    c.setAttribute("aria-hidden", "true");
    c.append(el("span", "", "支払 → 受取\u3000From → to, amount"), el("span", "", "済 Paid"));
    return c;
  }

  function holes() {
    const h = el("div", "holes");
    h.setAttribute("aria-hidden", "true");
    h.append(el("i"), el("i"));
    return h;
  }

  function foldOf(body) {
    const fold = el("div", "fold");
    const inner = el("div");
    inner.append(...body);
    fold.append(inner);
    return fold;
  }

  function stubOf(st) {
    const t = filedText(st);
    const stub = el("div", "stub");
    const words = el("span");
    words.append(el("b", "", t.head), t.sub);
    const open = button("", "Open");
    open.id = "unfile";
    stub.append(words, open);
    return stub;
  }

  function sealOf(st) {
    const box = el("div", "big boxs");
    box.id = "seal";
    box.style.setProperty("--rot", "-4deg");
    // Built from digits and constants only (js/stamp.js boxSealSVG).
    box.innerHTML = boxSealSVG(st.seed, st.day);
    // The filing draw after the big seal: simply there, faded in.
    if (seal.hold) box.classList.add("in");
    return box;
  }

  // The big seal (effect 1A): as wide as the receipt, across the payments. A
  // shadow that closes in, a soft copy of the print for the ink that spreads,
  // and the print. land: coming down, once; set: its end state.
  function bigSealOf(st) {
    const box = el("div", "big full " + (seal.land ? "land" : "set"));
    seal.land = false;
    box.id = "bigSeal";
    box.setAttribute("aria-hidden", "true");
    const bleed = el("div", "ink bleed");
    const crisp = el("div", "ink crisp");
    // Built from digits and constants only (js/stamp.js boxSealSVG).
    bleed.innerHTML = crisp.innerHTML = boxSealSVG(st.seed, st.day);
    box.append(el("div", "sh"), bleed, crisp);
    return box;
  }

  // The sealed phase: the slip in two pieces of paper, the head and the
  // receipt, joined at a perforation. Nothing on the receipt can be tapped.
  function piecesOf(st, head, body) {
    const piece = (cls, ...kids) => {
      const w = el("div", "tp " + cls);
      const p = el("div", "tp-p");
      p.append(...kids);
      w.append(p);
      return w;
    };
    const bot = piece("bot", ...body, bigSealOf(st));
    bot.inert = true;
    return [piece("top", head, notice), bot];
  }

  // Which focused control to put focus back on after a redraw.
  function focusTarget() {
    const a = document.activeElement;
    if (!a || !slip.contains(a)) return null;
    if (a.id) return { sel: "#" + a.id, a };
    const row = a.closest(".s-row");
    const cls = a.classList[0];
    if (!row || !cls) return null;
    const attr = row.dataset.key !== undefined ? 'data-key="' + CSS.escape(row.dataset.key) + '"' : 'data-pid="' + CSS.escape(row.dataset.pid) + '"';
    return { sel: ".s-row[" + attr + "] ." + cls, a };
  }

  function draw(force) {
    const v = view;
    if (!v) {
      if (shown !== "") slip.replaceChildren();
      shown = "";
      return;
    }
    // Drop what no longer exists.
    if (ui.armed && !v.open.some((t) => t.key === ui.armed)) disarm();
    // Yen with no rate any more: back to the owed amount in dollars.
    if (ui.armed && ui.cur === "JPY" && !v.rate) Object.assign(ui, { cur: "CAD", typed: false, swap: null });
    // Untouched, the armed amount follows the transfer as syncs change it.
    if (ui.armed && !ui.typed) {
      const owed = v.open.find((t) => t.key === ui.armed).cents;
      ui.amt = ui.cur === "JPY" ? String(centsYen(owed, v.rate)) : plain(owed);
    }
    if (ui.work && !v.open.some((t) => t.key === ui.work)) ui.work = null;
    if (ui.rm && !v.stamps.some((p) => p.id === ui.rm)) ui.rm = null;
    if (!v.me || !v.owner) ui.ask = false;

    notice.hidden = !v.provisional;
    for (const copyButton of slip.querySelectorAll("#copyTo, .s-pay-c")) {
      if (v.provisional) copyButton.setAttribute("aria-describedby", notice.id);
      else copyButton.removeAttribute("aria-describedby");
    }
    const hits = calm() ? new Set() : fresh;
    const why = whyLines(v.people.map((p) => p.name), v.me, v.bal, v.live, v.payments);
    const cents = centsNote(v.people.map((p) => p.name), v.live, v.payments);
    const sig = JSON.stringify([
      v.me, v.owner, v.ownerName, v.simplify, v.open, why, cents, v.address, v.purpose, v.mark, v.rate, v.rateWords,
      v.stamps.map((p) => [p.id, p.from, p.to, p.cad, p.seed, p.rot, p.jpy, p.rate, paidDay(v, p)]),
      ui.work ? [v.live.map((e) => [e.id, e.title, e.amount, e.currency, e.rate, e.paidBy, e.split, e.splitMode, e.splitVals, e.day]), v.payments.map((p) => [p.id, p.removed])] : 0,
      { ...ui, amt: undefined, swap: undefined },
      seal.phase === "stamped" ? null : seal.phase,
    ]);
    fresh = new Set();
    if (sig === shown && !force && !hits.size) {
      markPending(v);
      fileClasses();
      return;
    }
    shown = sig;

    const focus = focusTarget();
    const caret = focus && focus.a.id === "stampAmt" ? [focus.a.selectionStart, focus.a.selectionEnd] : null;

    const head = voucherHead(v);
    // Owed money with no address to be paid at (#166): a plain line in the
    // foot line's type, and its button, styled as Remind. Each payer's line
    // goes directly under the row where that payer pays this phone's person
    // (#182). cantPay names only payers of such a row, so every line has one.
    const under = new Map();
    for (const name of cantPay(v)) {
      const t = v.open.find((x) => x.from === name && x.to === v.me);
      if (t && !under.has(t.key)) under.set(t.key, name);
    }
    let addId = "addAddr"; // the first button keeps the id the tests and focus know
    const addBox = (names) => {
      const box = el("div", "s-noaddr");
      const add = button("s-addb", "Add your address");
      if (addId) add.id = addId;
      addId = "";
      box.append(el("p", "", cantPayText(names)), add);
      return box;
    };
    const rows = v.open.flatMap((t) => (under.has(t.key) ? [openRow(v, t), addBox([under.get(t.key)])] : [openRow(v, t)]));
    const stamps = ui.older ? v.stamps : v.stamps.slice(0, FOLD);
    if (!rows.length && !v.stamps.length) rows.push(el("div", "s-row s-none", "Nobody owes anybody."));
    for (const p of stamps) rows.push(paidRow(v, p, hits.has(p.id)));
    if (stamps.length < v.stamps.length) {
      const n = v.stamps.length - stamps.length;
      const older = button("s-older", n + (n === 1 ? " earlier payment" : " earlier payments"));
      older.id = "older";
      rows.push(older);
    }
    const foot = el("div", "slip-f", footLine(!!v.me && v.open.some((t) => t.from === v.me)));
    const but = el("div", "cf-but");
    but.append(el("b", "", "但"), el("span", "", v.purpose));
    const body = [cols(), ...rows, whyBlock(why, cents), but, foot, ...(v.me ? [simpBlock(v)] : [])];
    const st = seal.phase === "sealed" || seal.phase === "filed" ? settledOf(v.open, v.stamps) : null;
    const split = !!st && seal.phase === "sealed";
    const landing = split && seal.land;
    if (split) slip.replaceChildren(...piecesOf(st, head, body));
    else if (st) slip.replaceChildren(holes(), head, notice, foldOf(body), stubOf(st), sealOf(st));
    else slip.replaceChildren(head, notice, ...body);
    slip.classList.toggle("is-tear", split);
    // The press takes the place of the last stamp's shake: a shake left on
    // would play again when the press comes off.
    if (landing) slip.classList.remove("shake");
    slip.classList.toggle("is-press", landing);
    fileClasses();

    if (focus) {
      const again = slip.querySelector(focus.sel);
      if (again) {
        again.focus({ preventScroll: true });
        if (caret && again.setSelectionRange) again.setSelectionRange(caret[0], caret[1]);
      }
    }
  }

  // ---- acting ----

  function stamp(key) {
    const t = view && view.open.find((x) => x.key === key);
    if (!t) return;
    // In yen: the dollars it stamps at today's rate, and every check on those.
    const inYen = ui.cur === "JPY" && view.rate ? Number(yenDigits(ui.amt)) : 0;
    const rate = view.rate;
    let cents = inYen > 0 ? yenCents(inYen, rate) : ui.cur === "JPY" ? null : sentCents(ui.amt);
    if (cents !== null && !(cents > 0 && cents <= MAX_CENTS)) cents = null;
    // More than the trip's plan leaves room for: said here, before any stamp
    // is drawn, in the backend's own words (review M3).
    const over = cents === null ? "" : overText(view, t, cents);
    if (cents === null || over) {
      ui.err = over || true;
      startTimer();
      draw(true);
      return;
    }
    // Disarmed before anything is sent, so a second tap finds no armed spot:
    // one payment per stamp. The stamp lands with the tap; whether another
    // phone stamped it first is looked at behind it, before it is sent (#164,
    // js/store.js stampFresh), and one that did takes it off again.
    disarm();
    const payment = inYen > 0 ? { from: t.from, to: t.to, cad: cents / 100, jpy: inYen, rate } : { from: t.from, to: t.to, cad: cents / 100 };
    try {
      store.stampFresh(payment);
    } catch {
      // Never dropped without a word (review M2): said, and the row is back to stamp again.
      store.notify(NOT_STAMPED);
      return draw(true);
    }
    const lc = store.state.lastChange;
    if (lc && lc.action === "stamp" && lc.item) fresh.add(lc.item.id);
    draw(true);
    thud();
    if (!calm()) setTimeout(shake, 130);
  }

  function tapSpot(key) {
    if (ui.armed === key) return stamp(key);
    const t = view.open.find((x) => x.key === key);
    if (!t) return;
    ui.armed = key;
    ui.amt = plain(t.cents);
    ui.typed = false;
    ui.err = false;
    ui.rm = null;
    ui.cur = "CAD";
    ui.swap = null;
    const k = kept;
    kept = null;
    if (k && k.key === key && k.cents === t.cents && (k.cur === "CAD" || (view.rate && k.rate === view.rate))) Object.assign(ui, { amt: k.amt, typed: true, cur: k.cur });
    startTimer();
    draw();
  }

  // The key beside the armed amount (#100): what is in the box, in the other
  // currency at today's rate (whole yen, or cents). Untouched, it is what is
  // owed there, exactly. Pressed back before anything is typed, the figure
  // that was there comes back as it was.
  function swapCur() {
    const t = view && view.open.find((x) => x.key === ui.armed);
    const rate = view && view.rate;
    if (!t || !rate) return;
    const to = ui.cur === "CAD" ? "JPY" : "CAD";
    let amt;
    if (ui.swap && ui.swap.cur === to && ui.swap.shown === ui.amt) amt = ui.swap.amt;
    else if (!ui.typed) amt = to === "JPY" ? String(centsYen(t.cents, rate)) : plain(t.cents);
    else if (to === "JPY") {
      const c = sentCents(ui.amt);
      amt = c === null ? "" : String(centsYen(c, rate));
    } else {
      const n = Number(yenDigits(ui.amt));
      amt = n > 0 ? plain(yenCents(n, rate)) : "";
    }
    ui.swap = { cur: ui.cur, amt: ui.amt, shown: amt };
    ui.cur = to;
    ui.amt = amt;
    ui.err = false;
    startTimer();
    draw();
  }

  function copy(text, done) {
    return copyText(text).then((ok) => store.notify(ok ? done : "Couldn’t copy that."));
  }

  function remind(key) {
    const t = view.open.find((x) => x.key === key);
    if (!t) return;
    const text = remindText(view.me, t, view.people);
    const nav = globalThis.navigator;
    const fallBack = () => copy(text, "Copied. Paste it in your chat.");
    if (!nav || typeof nav.share !== "function") return fallBack();
    try {
      const p = nav.share({ text });
      // Closing the share sheet rejects with AbortError: not an error.
      if (p && typeof p.catch === "function") p.catch((err) => (err && err.name === "AbortError" ? null : fallBack()));
    } catch {
      fallBack();
    }
  }

  function toggleSimp() {
    if (!view.me || !view.owner) return;
    if (ui.ask) {
      ui.ask = false;
      return draw();
    }
    if (view.simplify) {
      ui.ask = true;
      return draw();
    }
    store.setPerson(view.me, { simplify: true });
  }

  slip.addEventListener("click", (ev) => {
    if (!view) return;
    const t = ev.target;
    if (t.closest("#stampAmt")) return;
    if (t.closest("button.s-curk")) return swapCur();
    if (t.closest("#unfile")) {
      seal.unfiled = true;
      seal.gone = false;
      fileClasses();
      const first = slip.querySelector(".fold button");
      if (first) first.focus({ preventScroll: true });
      return;
    }
    const pc = t.closest("button.s-pay-c[data-key]");
    if (pc) {
      const tr = view.open.find((x) => x.key === pc.dataset.key);
      return tr && copy(view.address[tr.to] || "", "Address copied.");
    }
    if (t.closest(".s-pay")) return;
    const spotBtn = t.closest("button.spot[data-key]");
    if (spotBtn) return tapSpot(spotBtn.dataset.key);
    if (t.closest("#copyTo")) {
      const armed = view.open.find((x) => x.key === ui.armed);
      return armed && copy(view.address[armed.to] || "", "Address copied.");
    }
    const r = t.closest("button.remind[data-key]");
    if (r) return remind(r.dataset.key);
    if (t.closest("[data-paid]")) {
      ui.lines = !ui.lines;
      return draw();
    }
    const amt = t.closest(".s-row.is-open button.s-amt");
    if (amt) {
      const key = amt.closest(".s-row").dataset.key;
      ui.work = ui.work === key ? null : key;
      ui.lines = false;
      return draw();
    }
    const rm = t.closest("[data-rm]");
    if (rm) {
      ui.rm = null;
      store.removePayment(rm.dataset.rm);
      return draw();
    }
    if (t.closest("[data-keep]")) {
      ui.rm = null;
      return draw();
    }
    const paid = t.closest(".s-row.is-paid[data-pid]");
    if (paid) {
      ui.rm = paid.dataset.pid;
      disarm();
      return draw();
    }
    if (t.closest("#older")) {
      ui.older = true;
      return draw();
    }
    if (t.closest("button.s-addb")) return onAddress();
    if (t.closest("#simp")) return toggleSimp();
    if (t.closest("#simpKeep")) {
      ui.ask = false;
      return draw();
    }
    if (t.closest("#simpOff")) {
      ui.ask = false;
      draw();
      if (view.owner) store.setPerson(view.me, { simplify: false });
    }
  });
  slip.addEventListener("input", (ev) => {
    if (ev.target.id !== "stampAmt") return;
    ui.typed = true;
    startTimer(); // typing is not leaving it alone
    if (ui.cur !== "JPY") {
      ui.amt = ev.target.value;
      return;
    }
    // Yen: digits only, shown with thousands commas; the caret keeps its
    // place among the digits. The line under it follows as it is typed.
    const input = ev.target;
    const caret = input.selectionStart ?? input.value.length;
    const before = yenDigits(input.value.slice(0, caret)).length;
    ui.amt = yenDigits(input.value);
    const shown = grouped(ui.amt);
    if (input.value !== shown) {
      input.value = shown;
      let at = 0;
      for (let seen = 0; at < shown.length && seen < before; at++) if (/\d/.test(shown[at])) seen++;
      input.setSelectionRange(at, at);
    }
    const t = view && view.open.find((x) => x.key === ui.armed);
    const conv = input.closest(".s-l") && input.closest(".s-l").querySelector(".s-conv");
    if (t && conv) fillConv(conv, view, t);
  });
  slip.addEventListener("keydown", (ev) => {
    if (ev.target.id === "stampAmt" && ev.key === "Enter" && ui.armed) {
      ev.preventDefault();
      stamp(ui.armed);
    }
  });
  slip.addEventListener("animationend", (ev) => {
    if (ev.target === slip) slip.classList.remove("shake");
  });

  function render(s) {
    const before = view;
    view = read(s);
    watchSends(view);
    track(before, view);
    draw();
  }

  render(store.state);
  store.subscribe(render);
}
