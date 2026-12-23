/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Money screen: where you stand, the settlement slip (js/views/slip.js)
// and the till receipt.
// mountMoney(root, store, { onRing(day), onLine(id), onHistory(), onAddress() }) draws into
// root and redraws on every store change. Every figure comes from money.js and
// format.js; text from people or the Sheet goes in with textContent only.

import { standing, jpyOf, cadCents, expenseShares, working } from "../money.js";
import { tripDay } from "../time.js";
import { tripNow } from "../plan.js";
import { mountSlip, viewerOwed, paidYenText } from "./slip.js";
import { beforeTrip } from "./working.js";
import { keyJp } from "../keyjp.js";
import { yen, dollars, typed, dayHead, issuer, pt, freshText, sentence, tripSpan, japanTime, ownerName, willSend } from "../format.js";
import { copyText } from "../clip.js";
import { fillSeal } from "../picture.js";

const UNREACHABLE = "Couldn’t reach the trip sheet.";
export const standInRate = (people) => "Yen is being converted at a stand-in rate of 111. Tell " + ownerName(people) + ".";

// The one line about Sheet rows the app has left out (store.state.setAside); people: the trip's, the owner first.
export function setAsideText(list, people) {
  if (!list || !list.length) return "";
  const why = [...new Set(list.map((x) => (x.reason === "name" ? "a name the app doesn’t know" : "an amount the app can’t read")))].join(", or ");
  return list.length === 1
    ? "1 line in the Sheet can’t be read (" + why + "). It’s left out of the totals. Tell " + ownerName(people) + "."
    : list.length + " lines in the Sheet can’t be read (" + why + "). They’re left out of the totals. Tell " + ownerName(people) + ".";
}

// Yen lines saved with no rate (store.state.noRate, #119): shown in yen,
// left out of every dollar figure, and said so. heldYen: their yen together.
const heldOf = (s) => (Array.isArray(s.noRate) ? s.noRate.filter((e) => !e.deleted) : []);
export const heldYen = (list) => list.reduce((a, e) => a + e.amount, 0);
const linesIn = (n) => (n === 1 ? "1 line" : n + " lines");
// Under a subtotal or the total: "1 line in yen not counted yet".
export const heldWords = (n) => linesIn(n) + " in yen not counted yet";
// The top of the settlement summary.
export function heldSummaryText(list) {
  if (!list.length) return "";
  return "Not counted yet: " + linesIn(list.length) + " in yen with no rate (" + yen(heldYen(list)) + "). The dollar figures below leave " + (list.length === 1 ? "it" : "them") + " out.";
}

// The settlement summary under the receipt: plain text to paste into the
// group chat or screenshot. Its figures come from the slip's own source
// (viewerOwed), so rates, rounding and transfers are the slip's. Only the
// fields listed here go in: no e-Transfer addresses, keys, links or notes.
// "Provisional" is #21's signal: this phone has money lines the Sheet
// hasn't confirmed.
const SPLIT = { equal: "Split equally", parts: "Split by parts", exact: "Split by amounts" };
const PROVISIONAL = "Provisional. Some changes haven’t synced.";
// Oldest first, as a summary reads: before the trip, then each day, then the
// order the lines were added in.
const byDay = (a, b) => (a.day === b.day ? 0 : a.day === "pre" ? -1 : b.day === "pre" ? 1 : a.day < b.day ? -1 : 1) ||
  ((a.addedAt || "") < (b.addedAt || "") ? -1 : (a.addedAt || "") > (b.addedAt || "") ? 1 : 0);

export function settlementSummary(state, nowMs) {
  const { live, list, bal, simplify, provisional: owedProvisional } = viewerOwed(state);
  // A payment not saved yet can still be refused or withdrawn: provisional from the tap, before it is late.
  const provisional = owedProvisional || state.payments.some((p) => p.pending && !p.removed);
  const held = heldOf(state);
  const isHeld = new Set(held);
  return {
    trip: state.trip.name,
    preparedAt: nowMs,
    loadedAt: Number.isFinite(state.loadedAt) ? state.loadedAt : null,
    simplified: simplify,
    provisional,
    excluded: setAsideText(state.setAside, state.people),
    held: heldSummaryText(held),
    // A held line sits in its place with its yen only: no dollars, no split.
    expenses: live.concat(held).sort(byDay).map((e) => (isHeld.has(e)
      ? { day: e.day, description: e.title, paidBy: e.paidBy, amount: e.amount, currency: e.currency, held: true }
      : {
          day: e.day, description: e.title, paidBy: e.paidBy, amount: e.amount,
          currency: e.currency, rate: e.rate, cadCents: cadCents(e),
          splitMode: e.splitMode || "equal", sharesCadCents: expenseShares(e),
        })),
    payments: state.payments.filter((p) => !p.removed).map((p) => ({
      from: p.from, to: p.to, cadCents: Math.round(p.cad * 100),
      // Handed over in yen (#100): "¥24,000 at ¥111.00", else "".
      yen: paidYenText(p),
    })),
    balances: bal,
    transfers: list.map(({ from, to, cents }) => ({ from, to, cents })),
  };
}

// The figures part of the text: everything but the Prepared and Last loaded
// lines, so a redraw can tell whether anything that matters has changed.
const TIME_LINE = /^(Prepared|Last loaded) /;
export const summaryFigures = (text) => text.split("\n").filter((line) => !TIME_LINE.test(line)).join("\n");

export function summaryText(summary) {
  const lines = [summary.trip + " — Settlement summary", "Dollar amounts are CAD.",
    "Prepared " + japanTime(summary.preparedAt),
    "Last loaded " + (summary.loadedAt === null ? "unknown" : japanTime(summary.loadedAt))];
  if (summary.held) lines.push(summary.held);
  if (summary.provisional) lines.push(PROVISIONAL);
  if (summary.excluded) lines.push(summary.excluded);
  lines.push("", "Expenses");
  for (const e of summary.expenses) {
    if (e.held) {
      lines.push(dayHead(e.day).en + " · " + e.description + " · " + e.paidBy + " paid " + typed(e) + " (not counted yet, no rate)");
      continue;
    }
    const yenLine = e.currency !== "CAD";
    lines.push(dayHead(e.day).en + " · " + e.description + " · " + e.paidBy + " paid " + typed(e) +
      (yenLine ? " (" + dollars(e.cadCents) + " at " + e.rate + " JPY/CAD)" : ""));
    lines.push("  " + (SPLIT[e.splitMode] || SPLIT.equal) + ": " + Object.entries(e.sharesCadCents).map(([who, cents]) => who + " " + dollars(cents)).join(", "));
  }
  if (!summary.expenses.length) lines.push("None");
  lines.push("", "Recorded payments");
  for (const p of summary.payments) lines.push(p.from + " → " + p.to + "  " + dollars(p.cadCents) + (p.yen ? " (" + p.yen + ")" : ""));
  if (!summary.payments.length) lines.push("None");
  lines.push("", "Balances");
  for (const [who, cents] of Object.entries(summary.balances)) {
    lines.push(who + (cents < 0 ? " owes " + dollars(-cents) : cents > 0 ? " is owed " + dollars(cents) : " is even"));
  }
  lines.push("", summary.simplified ? "Remaining transfers (simplified)" : "Remaining transfers");
  for (const t of summary.transfers) lines.push(t.from + " → " + t.to + "  " + dollars(t.cents));
  if (!summary.transfers.length) lines.push("All settled");
  return lines.join("\n");
}

// Find an item on the receipt (issue 26): pure helpers, no DOM.
export function findQuery(raw) {
  return String(raw ?? "").trim();
}
export function findLines(lines, q) {
  if (!q) return lines;
  const low = q.toLowerCase();
  return lines.filter((e) => String(e.title ?? "").toLowerCase().includes(low));
}
export function findCount(shown, total) {
  return "Showing " + shown + " of " + total + (total === 1 ? " item" : " items");
}
export function noItemText(q) {
  return "No item says \u201c" + q + "\u201d.";
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

// An element whose content is a figure: pt() escapes it before adding spans.
function fig(tag, cls, str) {
  const n = el(tag, cls);
  n.innerHTML = pt(str);
  return n;
}

const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const after = (iso, ms) => ms !== null && typeof iso === "string" && Date.parse(iso) > ms;

// Added by someone else since the viewer last looked.
export function isNewLine(e, me, seenAt) {
  return !!e.addedBy && e.addedBy !== me && after(e.addedAt, seenAt);
}

function isNewStamp(p, me, seenAt) {
  return !p.removed && !!p.stampedBy && p.stampedBy !== me && after(p.stampedAt, seenAt);
}

// Each trip day up to today (all of them after the trip) and any later day
// that already has a line, newest first; then "pre", the oldest, at the bottom.
function receiptDays(s, live, nowMs) {
  const today = tripDay(s.trip, nowMs, tripNow(s, nowMs).date);
  const dates = new Set();
  for (const d of s.days) {
    if (d.date && (today === "post" || (today !== "pre" && d.date <= today))) dates.add(d.date);
  }
  for (const e of live) if (e.day !== "pre") dates.add(e.day);
  return [...[...dates].sort().reverse(), "pre"];
}

function drawLine(e, ctx) {
  const held = ctx.held.has(e);
  const row = el("div", held ? "rc-row is-hold" : "rc-row");
  row.dataset.id = e.id;
  row.setAttribute("role", "button");
  row.tabIndex = 0;
  if (e.pending) row.classList.add("is-pending");
  if (e.failed) row.classList.add("is-failed");
  if (isNewLine(e, ctx.me, ctx.seenAt)) row.classList.add("is-new");

  const payer = ctx.people.find((p) => p.name === e.paidBy);
  const t = el("span", "rc-t", e.title);
  if (e.note) t.append(el("small", "rc-note", e.note));
  const only = !ctx.names.every((n) => e.split.includes(n));
  const uneven = !!e.splitMode && e.splitMode !== "equal";
  if (only || uneven) {
    // "Aron + Tess only · uneven", the names in bold
    const small = el("small");
    if (only) {
      e.split.forEach((n, i) => small.append(...(i ? [" + "] : []), el("b", "", n)));
      small.append(" only");
    }
    if (uneven) small.append((only ? " · " : "") + "uneven");
    t.append(small);
  }
  if (held) {
    // 保留, held: its yen counts on the receipt, its dollars are not known yet (#119).
    const why = el("small", "rc-why");
    const mark = el("i", "rc-hold", "保留");
    mark.lang = "ja";
    mark.setAttribute("aria-hidden", "true");
    why.append(mark, "No rate yet. Not in the dollar totals");
    t.append(why);
    row.setAttribute("aria-label", e.title + ", " + typed(e) + ", held: no rate yet, not in the dollar totals");
  }
  if (e.failed) t.append(el("small", "rc-fail", "not saved, tap to retry"));
  else if (e.pending && !ctx.online) t.append(el("small", "rc-wait", willSend(ctx)));
  row.append(fillSeal(el("span", "mini"), payer, e.paidBy, { named: true }), t, fig("span", "rc-amt", typed(e)));
  return row;
}

function drawDay(day, lines, ctx) {
  const group = el("section", "rc-group");
  group.dataset.day = day;
  const h = dayHead(day, ctx.days);
  const head = el("div", "rc-day");
  head.append(el("span", "", h.en), el("i", "", h.jp));
  if (h.city) head.append(el("span", "rc-city", h.city));
  group.append(head);
  if (!lines.length) {
    const empty = el("div", "rc-empty");
    const add = el("button", "", "Add expense");
    add.type = "button";
    add.dataset.addday = day;
    empty.append(el("span", "", "No expenses yet"), add);
    group.append(empty);
  } else {
    for (const e of lines) group.append(drawLine(e, ctx));
    // The yen is every line's; the dollars are the counted lines' only.
    const held = lines.filter((e) => ctx.held.has(e));
    const counted = lines.filter((e) => !ctx.held.has(e));
    const sub = el("div", "rc-sub");
    sub.append(el("span", "", "小計 subtotal"), fig("b", "rc-cad", dollars(sum(counted, cadCents))), fig("b", "", yen(sum(counted, jpyOf) + heldYen(held))));
    group.append(sub);
    if (held.length) group.append(heldLine(held));
  }
  group.append(el("div", "rule"));
  return group;
}

// "保留 1 line in yen not counted yet ¥3,000", under a subtotal or the total.
function heldLine(held) {
  const row = el("div", "rc-held");
  const words = el("span");
  const mark = el("i", "rc-hold", "保留");
  mark.lang = "ja";
  mark.setAttribute("aria-hidden", "true");
  words.append(mark, heldWords(held.length));
  row.append(words, fig("b", "", yen(heldYen(held))));
  return row;
}

// parts = { head, find }: two nodes built once in mountMoney. The header is
// refilled on every draw; the find line (with the real input) is never rebuilt,
// moved or re-appended, so the keyboard and caret survive every redraw.
// live: the counted lines; held lines (no rate, #119) are in ctx.held.
function drawReceipt(rc, s, live, ctx, parts, query) {
  const held = [...ctx.held];
  const all = live.concat(held);
  const head = parts.head;
  head.replaceChildren(el("b", "", issuer(s.people)), document.createTextNode([s.trip.name, tripSpan(s.trip)].filter(Boolean).join(", ")));
  head.append(el("div", "rc-no", "レシート No." + String(all.length).padStart(4, "0")));
  // Up to date as of the last check that found nothing new, or the last load (#146).
  const checked = Number.isFinite(s.checkedAt) ? s.checkedAt : s.loadedAt;
  if (checked !== null && checked !== undefined) {
    const fresh = el("button", "rc-fresh", freshText(checked));
    fresh.type = "button";
    fresh.id = "fresh";
    head.append(fresh);
  }

  // Newest line first. Sorted oldest first (the sort is stable) and then turned
  // over, so lines with the same time also flip: a later Sheet row sits higher.
  const newestFirst = all.slice().sort((a, b) => ((a.addedAt || "") < (b.addedAt || "") ? -1 : (a.addedAt || "") > (b.addedAt || "") ? 1 : 0)).reverse();
  const matches = findLines(newestFirst, query);
  const matchDays = new Set(matches.map((e) => e.day));
  const days = receiptDays(s, all, ctx.nowMs)
    .filter((day) => !query || matchDays.has(day))
    .map((day) => drawDay(day, matches.filter((e) => e.day === day), ctx));
  if (query && !matches.length) {
    const none = el("div", "rc-empty rc-none");
    const all = el("button", "", "Show all");
    all.type = "button";
    all.id = "rcShowAll";
    none.append(el("span", "", noItemText(query)), all);
    days.push(none, el("div", "rule"));
  }

  const totalYen = sum(live, jpyOf) + heldYen(held);
  const tot = el("div", "rc-tot");
  tot.append(el("span", "", query ? "合計 Trip total" : "合計 Total"), fig("b", "", yen(totalYen)));
  const inDollars = el("div", "rc-sub");
  inDollars.append(el("span", "", "in dollars"), fig("b", "", dollars(sum(live, cadCents))));
  const heldTotal = held.length ? [heldLine(held)] : [];
  // The viewer's own share (#173): their part of every counted line, a line for one
  // person only when it is theirs; in dollars, as everything owed is. The slip's
  // "Your share came to" (working). Nobody chosen on this phone: no line.
  const mine = ctx.names.includes(ctx.me);
  const each = el("div", "rc-sub");
  if (mine) {
    const share = dollars(working(ctx.me, live, []).share);
    const words = el("span");
    // Held yen is not in it (fix round 1, M1): the receipt's own 保留 mark, and its words for the ear.
    if (held.length) {
      const mark = el("i", "rc-hold", "保留");
      mark.lang = "ja";
      mark.setAttribute("aria-hidden", "true");
      words.append(mark);
    }
    words.append("あなたの分 your share");
    each.append(words, fig("b", "", share));
    if (held.length) {
      each.setAttribute("role", "group");
      each.setAttribute("aria-label", "Your share " + share + ", " + heldWords(held.length));
    }
    // Provisional: pointed at Money's own note, as the slip points its figures at its own.
    if (ctx.provisional) each.setAttribute("aria-describedby", "moneyProvisional");
  }
  const foot = el("div", "rc-f");
  foot.append(el("i", "", "毎度ありがとうございます"), document.createTextNode("Thank you, come again."), el("div", "bars"));

  // The frame only when it is not already there (first draw, or after the
  // no-trip branch emptied #rc). Everything below the find line's rule is
  // thrown away and drawn again; nothing at or above it is touched.
  if (parts.find.parentNode !== rc) rc.replaceChildren(parts.head, el("div", "rule"), parts.find, el("div", "rule"));
  const mark = parts.find.nextSibling;
  while (mark.nextSibling) mark.nextSibling.remove();
  rc.append(...days, tot, inDollars, ...heldTotal, ...(mine ? [each] : []), el("div", "rule"), foot);
  return { shown: matches.length, total: all.length };
}

export function mountMoney(root, store, { onRing = () => {}, onLine = () => {}, onHistory = () => {}, onAddress = () => {}, seal = null, now = () => Date.now() } = {}) {
  const say = el("h1");
  say.id = "say";
  const sayP = el("p");
  sayP.id = "sayP";
  // Before the trip and on it, each its own count and sum (#151 A).
  const sayPre = el("p", "say-pre");
  sayPre.id = "sayPre";
  sayPre.hidden = true;
  const preGo = el("button", "", "See them");
  preGo.type = "button";
  preGo.id = "sayPreGo";
  const histBtn = el("button", "hist-btn");
  histBtn.append(keyJp("履歴", true), " History");
  histBtn.type = "button";
  histBtn.id = "histBtn";
  const histN = el("span", "hist-n");
  histN.id = "histN";
  histN.hidden = true;
  histBtn.append(histN);
  const top = el("div", "say");
  // Plain warnings about the figures, under the trip summary: a stand-in rate,
  // and Sheet rows left out of the totals.
  const rateNote = el("p", "say-warn");
  rateNote.id = "rateNote";
  rateNote.hidden = true;
  const asideNote = el("p", "say-warn");
  asideNote.id = "asideNote";
  asideNote.setAttribute("role", "status");
  asideNote.hidden = true;
  const provisionalNote = el("p", "say-warn", "Provisional balance. Some changes haven’t synced.");
  provisionalNote.id = "moneyProvisional";
  provisionalNote.setAttribute("role", "status");
  provisionalNote.hidden = true;
  top.append(say, provisionalNote, sayP, sayPre, rateNote, asideNote, histBtn);
  // Settings in the corner (look C, Mo 2026-12-11): the person's seal at the top right, floated so
  // the sentence wraps beside it (js/views/seal.js, made by js/app.js; css/base.css).
  if (seal) top.prepend(seal);
  const slip = el("div", "slip cf");
  slip.id = "slip";
  // For a screen reader: a stamp on the slip that starts to wait (js/views/slip.js sayWaits). Not in the slip, which is redrawn.
  const slipSay = el("span", "set-vh");
  slipSay.id = "slipSay";
  slipSay.setAttribute("role", "status");
  const rc = el("div", "rc");
  rc.id = "rc";
  // The settlement summary: a second strip of receipt paper under the
  // receipt, shut until its heading is tapped. The text is built when it
  // opens and when Copy summary is tapped; a sync redraws it only when the
  // figures change, so a selection being made on an iPhone isn't wiped.
  const summary = el("section", "rc rc-sum");
  summary.id = "rcSum";
  const sumHead = el("button", "rc-sum-h");
  sumHead.type = "button";
  sumHead.id = "rcSumBtn";
  sumHead.setAttribute("aria-expanded", "false");
  sumHead.setAttribute("aria-controls", "rcSumBody");
  sumHead.append(el("span", "", "Settlement summary"), el("i", "rc-sum-mark"));
  sumHead.lastChild.setAttribute("aria-hidden", "true");
  const sumBody = el("div", "rc-sum-b");
  sumBody.id = "rcSumBody";
  sumBody.hidden = true;
  const content = el("pre", "rc-sum-t");
  content.id = "rcSumText";
  const copyBtn = el("button", "rc-sum-copy", "Copy summary");
  copyBtn.type = "button";
  copyBtn.id = "rcSumCopy";
  const copyRow = el("div", "rc-sum-act");
  copyRow.append(copyBtn);
  sumBody.append(el("div", "rule"), content, copyRow);
  summary.append(sumHead, sumBody);
  let shownFigures = null;
  const buildSummary = () => summaryText(settlementSummary(store.state, now()));
  const showSummary = (text) => {
    content.textContent = text;
    shownFigures = summaryFigures(text);
  };
  const isShown = () => !summary.hidden && !sumBody.hidden;
  // A redraw while it is shown: only when the figures changed.
  const redrawSummary = () => {
    const text = buildSummary();
    if (summaryFigures(text) !== shownFigures) showSummary(text);
  };
  sumHead.addEventListener("click", () => {
    const open = sumBody.hidden;
    sumBody.hidden = !open;
    sumHead.setAttribute("aria-expanded", String(open));
    if (open) showSummary(buildSummary());
  });
  let copiedTimer = null;
  copyBtn.addEventListener("click", () => {
    // Built afresh in the tap's own turn, so Safari still counts the tap.
    const text = buildSummary();
    showSummary(text);
    copyText(Promise.resolve(text)).then((ok) => {
      copyBtn.textContent = ok ? "Copied." : "Couldn’t copy that.";
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => {
        copyBtn.textContent = "Copy summary";
      }, 2000);
    });
  });
  const rcHead = el("div", "rc-h");
  const find = el("div", "rc-find");
  find.id = "rcFind";
  find.setAttribute("role", "search");
  const findRow = el("div", "rc-find-row");
  const findL = el("label", "rc-find-l");
  findL.htmlFor = "rcQuery";
  const findJa = el("i", "", "品名");
  findJa.lang = "ja";
  findJa.setAttribute("aria-hidden", "true");
  findL.append(findJa, document.createTextNode("Find"));
  const input = el("input", "rc-q");
  input.id = "rcQuery";
  input.type = "search";
  input.placeholder = "an item, like ramen";
  input.setAttribute("aria-label", "Find an item on the receipt");
  input.setAttribute("aria-describedby", "rcFindN");
  input.autocomplete = "off";
  input.setAttribute("autocapitalize", "off");
  input.setAttribute("autocorrect", "off");
  input.spellcheck = false;
  input.setAttribute("enterkeyhint", "search");
  const clear = el("button", "rc-clr", "Clear");
  clear.type = "button";
  clear.id = "rcClear";
  clear.hidden = true;
  findRow.append(findL, input, clear);
  const count = el("p", "rc-find-n");
  count.id = "rcFindN";
  count.setAttribute("role", "status");
  count.setAttribute("aria-live", "polite");
  count.hidden = true;
  find.append(findRow, count);
  const parts = { head: rcHead, find };
  top.append(slipSay);
  root.replaceChildren(top, slip, rc, summary);
  mountSlip(slip, store, { onAddress, say: slipSay });

  histBtn.addEventListener("click", () => onHistory());
  preGo.addEventListener("click", () => {
    const group = rc.querySelector('.rc-group[data-day="pre"]');
    if (group) group.scrollIntoView({ block: "start" });
  });
  const act = (target) => {
    if (target.closest("#fresh")) return store.refresh();
    if (target.closest("#rcClear, #rcShowAll")) return clearFind();
    const add = target.closest("[data-addday]");
    if (add) return onRing(add.dataset.addday);
    const row = target.closest(".rc-row[data-id]");
    if (!row) return;
    onLine(row.dataset.id);
  };
  rc.addEventListener("click", (ev) => act(ev.target));
  rc.addEventListener("keydown", (ev) => {
    if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches(".rc-row[data-id]")) {
      ev.preventDefault();
      act(ev.target);
    }
  });

  function clearFind() {
    input.value = "";
    render(store.state);
    input.focus({ preventScroll: true });
  }

  function syncFind(shown, total) {
    const q = findQuery(input.value);
    clear.hidden = !q;
    const words = q ? findCount(shown, total) : "";
    if (count.textContent !== words) count.textContent = words;
    count.hidden = !q;
  }

  function render(s) {
    const names = s.people.map((p) => p.name);
    if (!s.trip || !s.trip.start || !names.length) {
      say.textContent = "";
      sayP.textContent = s.status === "error" ? UNREACHABLE : "";
      provisionalNote.hidden = true;
      rateNote.hidden = true;
      asideNote.hidden = true;
      histBtn.hidden = true;
      slip.hidden = true;
      summary.hidden = true;
      content.textContent = "";
      shownFigures = null;
      input.value = "";
      rc.replaceChildren();
      syncFind(0, 0);
      return;
    }
    histBtn.hidden = false;
    slip.hidden = false;
    // The same reading the slip shows (one source: viewerOwed).
    const { live, list, bal, provisional } = viewerOwed(s);
    say.textContent = s.me ? sentence(standing(s.me, list, bal)) : "";
    // Shown whether or not this phone has picked a name, as the slip's own line is:
    // the totals and the slip are just as provisional (#21 review M1).
    provisionalNote.hidden = !provisional;
    // The words stay dim; the three figures are bold and bright.
    sayP.replaceChildren("The trip so far is ", el("b", "", dollars(sum(live, cadCents))), ", about ", el("b", "", yen(sum(live, jpyOf))),
      ", across ", el("b", "", String(live.length)), live.length === 1 ? " receipt." : " receipts.");
    // Yen lines with no rate are not in those figures (#119).
    const held = heldOf(s);
    if (held.length) sayP.append(" " + held.length + " more in yen " + (held.length === 1 ? "is" : "are") + " not counted yet.");
    // Before the trip: its own line, from the counted lines only. Not printed when there are none.
    const split = beforeTrip(live);
    sayPre.hidden = split.pre.n === 0;
    if (split.pre.n) {
      const over = tripDay(s.trip, now(), tripNow(s, now()).date) === "post";
      const before = el("span", "");
      before.append("Before the trip: ", el("b", "", dollars(split.pre.cents)), " in ", el("b", "", String(split.pre.n)), split.pre.n === 1 ? " booking. " : " bookings. ", preGo);
      const on = el("span", "");
      on.append(over ? "On the trip: " : "On the trip so far: ", el("b", "", dollars(split.trip.cents)), " in ", el("b", "", String(split.trip.n)), split.trip.n === 1 ? " receipt." : " receipts.");
      const hadFocus = document.activeElement === preGo;
      sayPre.replaceChildren(before, on);
      if (hadFocus) preGo.focus({ preventScroll: true }); // a redraw must not drop keyboard focus from See them
    }
    rateNote.hidden = s.rateSource !== "fallback";
    rateNote.textContent = rateNote.hidden ? "" : standInRate(s.people);
    const aside = setAsideText(s.setAside, s.people);
    asideNote.hidden = !aside;
    if (asideNote.textContent !== aside) asideNote.textContent = aside;

    const ctx = { me: s.me, online: s.online, hasNetwork: s.hasNetwork, seenAt: s.seenAt, people: s.people, names, days: s.days, nowMs: now(), held: new Set(held), provisional };
    // The one count of what is new: lines and stamps by someone else since you looked.
    const fresh = live.concat(held).filter((e) => isNewLine(e, s.me, s.seenAt)).length + s.payments.filter((p) => isNewStamp(p, s.me, s.seenAt)).length;
    histN.textContent = String(fresh);
    histN.hidden = fresh === 0;

    const r = drawReceipt(rc, s, live, ctx, parts, findQuery(input.value));
    syncFind(r.shown, r.total);
    summary.hidden = false;
    if (isShown()) redrawSummary();
  }

  input.addEventListener("input", () => render(store.state));
  input.addEventListener("keydown", (ev) => {
    // Enter or Escape while a kana/IME word is being composed belongs to the IME.
    if (ev.isComposing || ev.keyCode === 229) return;
    if (ev.key === "Escape") {
      if (!input.value) return;
      ev.preventDefault();
      clearFind();
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      input.blur();
    }
  });
  render(store.state);
  store.subscribe(render);
}
