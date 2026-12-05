/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// "Show the working" under a slip row, and the sentence that explains a
// routed payment. workingLines and routeSentence are pure (safe in Node);
// drawWorking builds DOM, with every name and title set as textContent.

import { dollars, pt, typed } from "../format.js";
import { working, cadCents } from "../money.js";

const you = (name, me, cap) => (name === me ? (cap ? "You" : "you") : name);
// "pay" for you, "pays" for anyone else.
const verb = (name, me, base) => (name === me ? base : base + "s");

// Why a routed row sends money to someone the payer did not directly owe
// (#151): a list of parts (a string is plain text, { b } a figure or name in
// bold). From the two people's balances (bal: cents each, as balances() gives
// them): "Aron owes C$771.00 in all and you get back C$744.00, so Aron pays
// you. Fewest payments." True for any number of people. Without the balances,
// or when they do not show what the row says, the older wording is used.
export function routeSentence(row, via, me, bal) {
  const owes = bal && bal[row.from] < 0 ? -bal[row.from] : 0;
  const back = bal && bal[row.to] > 0 ? bal[row.to] : 0;
  if (owes > 0 && back > 0) {
    const f = row.from === me;
    const t = row.to === me;
    return [
      you(row.from, me, true), f ? " owe " : " owes ", { b: dollars(owes) }, " in all and ",
      you(row.to, me), t ? " get back " : " gets back ", { b: dollars(back) }, ", so ",
      you(row.from, me), " ", verb(row.from, me, "pay"), " ", you(row.to, me), ". Fewest payments.",
    ];
  }
  const head = you(row.from, me, true) + " " + verb(row.from, me, "pay") + " " + you(row.to, me);
  if (via === "others") return [head + " to cover what the others owe. Fewer payments, same totals."];
  return [head + " because " + you(row.from, me) + " " + verb(row.from, me, "owe") + " " + you(via, me) +
    " and " + you(via, me) + " " + verb(via, me, "owe") + " " + you(row.to, me) + ". Fewer payments, same totals."];
}

// How it adds up for `name` (#151): { b: name } paid X, share Y, gets back Z.
// w is money.js working(); balCents is that person's balance from the
// settlement (balances()): paid - share + sent - received, so the last figure
// is the settlement's own, never worked out again here. Parts: a string is
// plain text, { b } the name, { i } a figure. The viewer is "You".
export function whyWords(name, w, balCents, me) {
  const you2 = name === me;
  const parts = [{ b: you2 ? "You" : name }, " paid ", { i: dollars(w.paid) }, ", share ", { i: dollars(w.share) }];
  if (w.sent > 0) parts.push(", sent ", { i: dollars(w.sent) });
  if (w.received > 0) parts.push(", had ", { i: dollars(w.received) }, " back");
  if (balCents > 0) parts.push(you2 ? ", get back " : ", gets back ", { i: dollars(balCents) });
  else if (balCents < 0) parts.push(you2 ? ", owe " : ", owes ", { i: dollars(-balCents) });
  else parts.push(you2 ? ", are even" : ", is even");
  return parts;
}

// Every person's line: the viewer's first, then the others in the trip's order.
// [{ name, me, parts }]. bal: balances().
export function whyLines(names, me, bal, live, payments) {
  const order = names.includes(me) ? [me, ...names.filter((n) => n !== me)] : names;
  return order.map((n) => ({ name: n, me: n === me, parts: whyWords(n, working(n, live, payments), bal[n], me) }));
}

// Whether the 端数 line goes under the shares (#186 A): every counted line is
// an even split among everyone (no parts, no exact amounts, nobody left out),
// yet the shares are not all equal. Then they differ only by the leftover
// cents of each receipt (money.js shares() gives a leftover cent to the first
// names in the split), so always by a few cents. live: the counted lines.
export function centsNote(names, live, payments) {
  const all = Array.isArray(names) ? names : [];
  const lines = (Array.isArray(live) ? live : []).filter((e) => e && !e.deleted);
  if (all.length < 2 || lines.length < 2) return false;
  const even = lines.every((e) => (e.splitMode || "equal") === "equal" && Array.isArray(e.split) && e.split.length === all.length && all.every((n) => e.split.includes(n)));
  if (!even) return false;
  const sh = all.map((n) => working(n, lines, Array.isArray(payments) ? payments : []).share);
  return Math.max(...sh) !== Math.min(...sh);
}

// The 端数 line's words.
export const CENTS_NOTE = "Cents are rounded on each receipt, so shares can differ by a few cents.";

// Before the trip and on it, from the counted lines only (a yen line with no
// rate is not in `live`'s figures, as everywhere else): { pre: { n, cents }, trip: { n, cents } }.
export function beforeTrip(live) {
  const out = { pre: { n: 0, cents: 0 }, trip: { n: 0, cents: 0 } };
  for (const e of live) {
    const g = e.day === "pre" ? out.pre : out.trip;
    g.n += 1;
    g.cents += cadCents(e);
  }
  return out;
}

// A list of parts as DOM nodes inside `node`, names and figures as text.
export function fillParts(node, parts) {
  node.replaceChildren(...parts.map((p) => {
    if (typeof p === "string") return document.createTextNode(p);
    const k = p.b !== undefined ? "b" : "i";
    return el(k, "", p[k]);
  }));
  return node;
}

// The working for `name`, from money.js working(): [{ label, cents, paid? }].
export function workingLines(name, w, me) {
  const out = [
    { label: name === me ? "You paid" : name + " paid", cents: w.paid, paid: true },
    { label: name === me ? "Your share came to" : name + "’s share came to", cents: w.share },
    { label: "Already sent", cents: w.sent },
  ];
  if (w.received !== 0) out.push({ label: "Already received", cents: w.received });
  return out;
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function figure(cents) {
  const b = el("b");
  b.innerHTML = pt(dollars(cents)); // pt() escapes before adding its spans
  return b;
}

// The panel for `name` (a row's payer). linesOpen: the lines behind "paid"
// are listed. live: expenses not deleted; payments: all of them.
export function drawWorking(name, { me, live, payments, linesOpen }) {
  const box = el("div", "s-work");
  for (const line of workingLines(name, working(name, live, payments), me)) {
    if (line.paid) {
      const b = el("button", "s-wl");
      b.type = "button";
      b.dataset.paid = "";
      b.setAttribute("aria-expanded", String(!!linesOpen));
      b.append(el("span", "", line.label), " ", figure(line.cents));
      box.append(b);
      if (linesOpen) box.append(paidLines(name, live));
      continue;
    }
    const d = el("div", "s-wl");
    d.append(el("span", "", line.label), " ", figure(line.cents));
    box.append(d);
  }
  return box;
}

function paidLines(name, live) {
  const ul = el("ul", "s-lines");
  const mine = live
    .filter((e) => e.paidBy === name)
    .sort((a, b) => (a.day === b.day ? String(a.addedAt || "").localeCompare(String(b.addedAt || "")) : a.day === "pre" ? -1 : b.day === "pre" ? 1 : a.day < b.day ? -1 : 1));
  if (!mine.length) ul.append(el("li", "s-nil", "Nothing yet."));
  for (const e of mine) {
    const li = el("li");
    const amt = el("b");
    amt.innerHTML = pt(typed(e));
    li.append(el("span", "", e.title), " ", amt);
    ul.append(li);
  }
  return ul;
}
