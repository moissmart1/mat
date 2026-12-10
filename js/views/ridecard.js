/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The ride card's face (look A, the reserved-seat ticket, the owner's pick of
// 2026-12-11): printed paper and type only, every value with textContent. The
// model is js/ride.js rideCard; this only draws it. Top to bottom: the band,
// the route, the board box, the cells (track, car, seat), the others line,
// the gate frame (or the chips), get off, the change coupon, the foot.
//
// rideFace(card, { tkSeat, email }) -> <article class="rd">
// - tkSeat: the stop's seat text, printed as it is under the cells when the
//   ride line names no seats (never parsed).
// - email: null, or { count } when the stop has ticket pictures: the foot's
//   予約メール Booking email key (data-ride-email).
// The change coupon is a button (data-ride-open = the next ride's stop id).

import { dayHead } from "../format.js";

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
// Japanese beside an English word: decoration, not read out.
function deco(tag, cls, text) {
  const n = el(tag, cls, text);
  n.setAttribute("aria-hidden", "true");
  return n;
}
// A label: Japanese (hidden from a screen reader), then the English.
function lab(jp, en) {
  const l = el("div", "rd-lab");
  l.append(deco("span", "", jp), el("i", "", en));
  return l;
}

const OURS = { 2: "Both are ours.", 3: "All three are ours." };
export const oursLine = (n) => (n < 2 ? "" : OURS[n] || "All " + n + " are ours.");

// "12月12日 Sat"
function bandDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return "";
  const h = dayHead(date, []);
  return h.jp.replace(/\(.*\)$/, "") + " " + h.en.split(" ")[0];
}

const placeName = (p) => p.en || p.jp;

// The one sentence a screen reader hears for the whole face.
export function rideSay(card) {
  const out = [];
  out.push((card.en || card.board) + ".");
  const leaves = ["Leaves", placeName(card.from), card.time, card.track ? "from track " + card.track : ""].filter(Boolean).join(" ");
  if (leaves !== "Leaves") out.push(leaves + ".");
  const seat = card.seat.mode === "mine" ? "your seat " + card.seat.mine : card.seat.mode === "ours" ? (card.seat.all.length > 1 ? "seats " + card.seat.all.join(", ") + ", all ours" : "seat " + card.seat.all[0]) : "";
  const cs = [card.car ? "Car " + card.car : "", seat].filter(Boolean).join(", ");
  if (cs) out.push(cs.charAt(0).toUpperCase() + cs.slice(1) + ".");
  if (card.gate) out.push(card.gate.say.split(". ")[0].replace(/\.$/, "") + ".");
  else if (card.chips.length) out.push(card.chips.map((c) => (c.style === "no" ? "no " + c.text : c.text.replace(/^\S+ /, "").toLowerCase())).join(", ") + ".");
  if (placeName(card.to)) out.push("Get off at " + placeName(card.to) + (card.arr ? ", " + card.arr : "") + ".");
  if (card.change) out.push("Then " + card.change.min + " minutes to change to " + card.change.board + (card.change.time ? " at " + card.change.time : "") + ".");
  return out.join(" ");
}

function chipsEl(chips) {
  const c = el("div", "rd-chips");
  for (const chip of chips) c.append(el("b", chip.style, chip.text));
  return c;
}

// The board text with its destination taken off the end ("特急 スノーモンキー 湯田中" -> "特急 スノーモンキー").
export function boardHead(board, toJp) {
  if (toJp && board.endsWith(toJp) && board.length > toJp.length) return board.slice(0, board.length - toJp.length).trim();
  return board;
}

export function rideFace(card, { tkSeat = "", email = null } = {}) {
  const a = el("article", "rd");
  a.setAttribute("aria-label", rideSay(card));

  // 1. The band: ink ground, stock type, every ride.
  const band = el("div", "rd-band");
  const bn = el("span");
  bn.append(deco("span", "", card.band.jp), el("i", "", card.band.en));
  band.append(bn, el("span", "", bandDate(card.date)));
  a.append(band);

  // 2. The route.
  const from = card.from.jp || card.from.en;
  const to = card.to.jp || card.to.en;
  if (from || to) {
    const route = el("div", "rd-route" + (from && to ? "" : " is-one"));
    const side = (p, time, mark, right) => {
      const st = el("div", "rd-st" + (right ? " is-to" : ""));
      if (p.jp) st.append(el("b", "", p.jp));
      if (p.en) st.append(el("span", "", p.en));
      if (time) {
        const u = el("u", "", time);
        u.append(deco("i", "", mark));
        st.append(u);
      }
      return st;
    };
    if (from) route.append(side(card.from, card.time, "発", false));
    if (from && to) route.append(deco("div", "rd-arrow"));
    if (to) route.append(side(card.to, card.arr, "着", !!from));
    a.append(route);
  }

  // 3. The board box.
  const bd = el("div", "rd-board");
  bd.append(lab("掲示", "THE BOARD SAYS"), el("b", "", card.board), el("span", "", card.en ? card.en + ". That one is ours." : "That one is ours."));
  a.append(bd);

  // 4. The cells.
  const cells = el("div", "rd-cells");
  const tr = el("div", "rd-tr");
  tr.append(lab("のりば", "TRACK"));
  if (card.track) tr.append(el("b", "", card.track));
  else {
    tr.classList.add("is-board");
    tr.append(deco("b", "", "掲示"), el("small", "", "see the board"));
  }
  cells.append(tr);
  if (card.car) {
    const c = el("div", "rd-car");
    c.append(lab("号車", "CAR"), el("b", "", card.car));
    cells.append(c);
  }
  const seat = card.seat;
  if (seat.mode === "mine") {
    const c = el("div", "rd-seat is-me");
    c.append(lab("あなたの席", "YOUR SEAT"), el("b", "", seat.mine));
    cells.append(c);
  } else if (seat.mode === "ours") {
    const c = el("div", "rd-seat is-ours");
    c.append(lab("席", "OUR SEATS"), el("b", "", seat.all.join(" ")));
    cells.append(c);
  }
  cells.dataset.n = String(cells.children.length);
  a.append(cells);

  // 5. The others line, then 6. the gate frame (or the chips).
  const pad = el("div", "rd-pad rd-mid");
  if (seat.mode === "mine" && seat.others.length) {
    const o = el("div", "rd-others");
    for (const s of seat.others) {
      const sp = el("span", "", s.seat);
      if (s.who) sp.append(el("i", "", s.who));
      o.append(sp);
    }
    if (card.kind === "shinkansen" && /A$/i.test(seat.mine)) o.append(el("span", "rd-w", "A 窓 window"));
    pad.append(o);
  } else if (seat.mode === "ours" && oursLine(seat.all.length)) {
    pad.append(el("div", "rd-ours", oursLine(seat.all.length)));
  } else if (seat.mode === "none" && tkSeat) {
    pad.append(el("div", "rd-ours", tkSeat));
  }
  if (card.gate) {
    const g = el("div", "rd-gate");
    // "Suica タッチ" on two lines, as the mock-up prints it; each word kept whole.
    const big = el("b");
    card.gate.big.split(" ").forEach((w, i) => {
      if (i) big.append(el("br"));
      big.append(w);
    });
    g.append(big, el("span", "", card.gate.say));
    pad.append(g);
  } else if (card.chips.length) pad.append(chipsEl(card.chips));
  if (pad.children.length) a.append(pad);

  // 7. Get off.
  if (to) {
    const off = el("div", "rd-pad");
    const row = el("div", "rd-off");
    const b = el("b", "", card.to.jp);
    if (card.to.en) b.append(el("i", "", card.to.en));
    row.append(b, el("u", "", card.arr));
    off.append(lab("降車", "GET OFF"), row);
    if (card.off) off.append(el("div", "rd-small", card.off));
    a.append(el("hr", "rd-perf"), off);
  }

  // 8. The change: a coupon that opens the next ride's own card.
  const ch = card.change;
  if (ch) {
    const btn = el("button", "rd-pad rd-chg");
    btn.type = "button";
    btn.dataset.rideOpen = ch.id;
    const h = el("div", "rd-ch-h");
    h.append(lab("乗換", "THEN CHANGE"), el("span", "rd-min", ch.min + " min to change"));
    const row = el("div", "rd-ch");
    const b = el("b");
    const head = boardHead(ch.board, ch.to.jp);
    if (head !== ch.to.jp) b.append(el("small", "", head));
    if (ch.to.jp) b.append(ch.to.jp);
    if (ch.to.en) b.append(el("i", "", ch.to.en));
    row.append(b, el("u", "", ch.time));
    btn.append(h, row, el("div", "rd-small", "The board says " + ch.board + "." + (ch.walk ? " " + ch.walk : "")));
    if (ch.chips.length) btn.append(chipsEl(ch.chips));
    if (ch.miss) btn.append(el("div", "rd-small", "Missed it: " + ch.miss.replace(/\.$/, "") + "."));
    a.append(el("hr", "rd-perf"), btn);
  }

  // 9. The foot.
  const foot = el("div", "rd-foot");
  foot.append(el("span", "", "MAT"));
  if (email) {
    const e = el("button", "rd-email");
    e.type = "button";
    e.dataset.rideEmail = "";
    e.append(deco("span", "", "予約メール "), "Booking email" + (email.count > 1 ? " · " + email.count : ""));
    foot.append(e);
  }
  a.append(foot);
  return a;
}
