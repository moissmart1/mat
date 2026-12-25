/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Tickets tab (定期入れ, the pass case; option A of the tickets-tab
// mock-up, which the owner picked on 2026-11-18). From the trip's first day its key
// stands in Before's place in the bar. A leather case: the next ticket in its
// clear window with a paper-white 切符 Show ticket key under it, then card
// slots for the rest of today, earlier today (still to show), later days, and
// the earlier days in the back pocket, which is folded (使用済 Earlier days,
// Show / Hide; shut on every load). Calmer tab (2026-12-08): the ticket is
// first; tonight's stay, the Before slip and the Papers slip are plain lines
// in a foot (div.pc-foot) inside the case, after the last pocket.
//
// mountPassCase(root, store, { clock, keep, where, onTicket, onBefore, onState })
//   -> { update(), setBefore(open) }
// - root: #vTickets.
// - The order, the pockets and the counts are js/passcase.js passCase; this
//   only draws its result.
// - onTicket(stopId, button): the window, Show ticket or a slot was tapped;
//   the app opens the same stub a stop's Show ticket opens (js/views/stub.js).
// - onBefore(button): the slip's Open; the app shows the Before pad as a sheet.
// - onState({ on, todayLeft, over }): told on every change whether the key is
//   in the bar (the trip's first day has begun, by the Days clock), its badge,
//   and whether the last day is over (plan.js tripOver: no Before slip, #99).
// - setBefore(open): how many Before items are still open (the slip's count;
//   no slip at 0).
// - Tonight's stay: when tonight's stay has a booking (passCase's hook), one
//   line in the foot: 今夜の宿 Tonight's stay, its name, and 予約票 Show booking
//   (onStay(stayId, button): the app holds the booking up, js/views/stub.js).
//   The booking number is on that booking and on the Days hotel card. It
//   shows even with no stop ticket at all.
// - A slot says "on this phone" only when it is not (needs signal, not in MAT,
//   a reference); a saved ticket has no status line (its aria-label still does).
// - A ticket's first picture, small in the window, comes from the keep (the
//   pictures already on this phone, js/tickets.js); nothing is fetched here.
// - Whose each ticket is (passCase's whose, js/tickets.js whoseOf; issue #83,
//   the owner's pick B-2): the window's ticket carries a holder's line along its
//   foot as a commuter pass does (your seal, your name 様 and seat, the other
//   holders' seals; 全 ALL OF US; a dashed seal NONE FOR YOU YET), Show
//   ticket's right side says Yours / All of us / Not yours, and every slot
//   has a whose column (a seal and Yours, All of us or None yet; a reference
//   keeps its number). Every label says it in words too.
// - A ticket still to come (issue #125, the owner's pick A: tkLater and no ticket
//   picture, passCase's later): the window holds it on the same blue stock
//   with a dashed, empty code window naming where the real one is (the
//   airline's app, the counter); under it, where Show ticket stands, the
//   booking ref with Copy (or Show booking with no ref: onBooking(stopId,
//   button), the booking sheet), a line of what to do and "Add a screenshot
//   here" (onAdd(stopId, button): the app opens Edit at the Ticket part). In
//   a pocket it is a dashed slot. A tap on either opens the stub (onTicket),
//   which says where the real ticket is (js/views/stub.js).
// - Papers for the whole trip (issue #94): once the backend
//   sends papers (store.state.papersReady), a line in the foot, 書類 Papers for
//   the whole trip · N · Open (onPapers(button): the app shows the papers sheet,
//   js/views/papers.js). Papers never stand in a pocket here.
// Every title, detail, seat and reference goes in with textContent.

import { passCase, emptyWindowWords } from "../passcase.js";
import { span, tripOver, dayBefore } from "../plan.js";
import { sealFor, photoSig } from "./nextticket.js";
import { sameName, letGoUrls } from "../tickets.js";
import { rideSay } from "./ridecard.js";
import { dayHead } from "../format.js";
import { keyJp } from "../keyjp.js";
import { nightsShort, nightsLong } from "../staywords.js";
import { copyText } from "../clip.js";

// How often the case looks again while the app is on screen: a ticket's time
// passing moves it to Earlier today, and midnight on Day 1 brings the key.
const LOOK_MS = 30000;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
function button(cls) {
  const b = el("button", cls);
  b.type = "button";
  return b;
}
// Japanese beside an English label: decoration, not read out.
function deco(tag, cls, text) {
  const n = el(tag, cls, text);
  n.setAttribute("aria-hidden", "true");
  return n;
}

// A ticket still to come (issue #125, the owner's pick A): its words, by kind.
const LATER = {
  boarding: { jp: "搭乗券", en: "Boarding pass", st: "Not in MAT. It’s in the airline’s app", win: ["航空会社", "アプリ"], winEn: "Airline’s app", aria: "Boarding pass, not in MAT", where: "It is in the airline’s app", say: "Check in with it in the airline’s app. Your boarding pass shows there.", add: "Add a screenshot here ›" },
  pickup: { jp: "引換", en: "Ticket to collect", st: "Not in MAT. You collect it there", win: ["窓口"], winEn: "At the counter", aria: "Ticket to collect, not in MAT", where: "You collect it at the counter", say: "Show it at the counter there.", add: "Add a screenshot here ›" },
  later: { jp: "切符", en: "Ticket", st: "Not in MAT yet", win: ["まだ"], winEn: "Not yet", aria: "Ticket, not in MAT yet", where: "It has not come yet", say: "", add: "Add it here ›" },
};
export const laterWords = (k) => LATER[k] || LATER.later;

// "券 3 codes · on this phone", "券 1 code · needs signal once", "番号のみ Reference only",
// "券 Not in MAT. It’s in the airline’s app" (a ticket still to come).
function statusLine(st, later = "") {
  const line = el("small", "pc-st");
  if (st.kind === "later") {
    line.append(deco("b", "pc-kb is-dash", "券"), laterWords(later).st);
    return line;
  }
  if (st.kind === "ref") {
    line.append(deco("span", "pc-jp", "番号のみ"), " Reference only");
    return line;
  }
  const box = deco("b", "pc-kb" + (st.kind === "needs" ? " is-dash" : ""), "券");
  line.append(box, st.label + (st.kind === "have" ? " · on this phone" : " · needs signal once"));
  return line;
}
const statusWords = (st) => (st.kind === "later" ? "" : st.kind === "ref" ? "reference only" + (st.ref ? ", " + st.ref : "") : st.label + (st.kind === "have" ? ", on this phone" : ", needs signal once"));

// Names in a sentence: "Mika", "Mika and Tess", "Mika, Tess and Aron".
const names = (list) => (list.length < 2 ? list.join("") : list.slice(0, -1).join(", ") + " and " + list[list.length - 1]);
// Whose it is, for a label: ", yours, Car 7 · 10B", ", one code for all of us", ", no code for you yet, Mika and Tess have theirs".
function whoseWords(t) {
  const w = t.whose;
  if (!w || w.kind === "ref") return "";
  if (w.kind === "mine") return ", yours" + (w.seat ? ", " + w.seat : "");
  if (w.kind === "all") return w.count > 0 ? ", a code for all of us" : t.status.label && / pages$/.test(t.status.label) ? ", " + t.status.label + " for all of us" : ", one code for all of us";
  const h = (w.holders || []).filter(Boolean);
  return ", no code for you yet" + (h.length ? ", " + names(h) + (h.length === 1 ? " has theirs" : " have theirs") : "");
}

// A seat breaks only at its " · ", never inside "10A–C".
function seatEl(seat) {
  const n = el("span", "pc-seat");
  seat.split(" · ").forEach((part, i) => {
    if (i) n.append(" · ");
    n.append(el("span", "pc-sp", part));
  });
  return n;
}

export function mountPassCase(root, store, { clock, keep, where = null, onTicket = () => {}, onStay = () => {}, onBefore = () => {}, onState = () => {}, onAdd = () => {}, onBooking = () => {}, onPapers = () => {} } = {}) {
  const section = el("section", "pc");
  section.setAttribute("aria-labelledby", "pcTitle");
  root.replaceChildren(section);

  let beforeOpen = 0;
  let sig = "";
  let urls = [];
  let lastState = "";
  let usedOpen = false; // the back pocket, folded; not stored, shut again on every load

  // Let go only once a picture still loading has finished (letGoUrls): the case redrawn
  // mid-load would otherwise cancel it.
  const forget = () => {
    letGoUrls(urls, document.images);
    urls = [];
  };

  const personOf = (name) => (store.state.people || []).find((p) => p && sameName(p.name, name)) || null;
  const meName = () => (typeof store.state.me === "string" ? store.state.me : "");

  // The holder's line along the foot of the window's ticket, under a rule.
  function nameLine(t) {
    const w = t.whose;
    if (!w || w.kind === "ref") return null;
    const me = meName();
    const line = el("span", "wh-name");
    line.dataset.whose = w.kind;
    const others = (w.holders || []).filter((n) => n && !sameName(n, me));
    if (w.kind === "mine" && t.later) {
      // No code to say whose name it bears: simply yours.
      line.append(sealFor("me", personOf(me), me, "s30"), el("b", "", "YOURS"));
      if (w.seat) line.append(el("span", "wh-name-s", w.seat));
    } else if (w.kind === "mine") {
      const b = el("b", "", me.toUpperCase());
      b.append(el("i", "", "様"));
      line.append(sealFor("me", personOf(me), me, "s30"), b);
      if (w.seat) line.append(el("span", "wh-name-s", w.seat));
    } else if (w.kind === "all") {
      line.append(sealFor("all", null, "", "s30"), el("b", "", "ALL OF US"));
      if (w.seat) line.append(el("span", "wh-name-s", w.seat));
    } else {
      line.append(sealFor("none", null, "", "s30"), el("b", "wh-none", "NONE FOR YOU YET"));
    }
    if (w.kind !== "all" && others.length) {
      const o = el("span", "wh-oth");
      for (const n of others) o.append(sealFor("other", personOf(n), n));
      line.append(o);
    }
    return line;
  }

  // A slot's whose column: a seal and one word (a reference keeps its number instead).
  function whoseCol(t) {
    const w = t.whose;
    const col = el("span", "wh-col");
    col.dataset.whose = w.kind;
    const me = meName();
    if (w.kind === "mine") col.append(sealFor("me", personOf(me), me, "s28"), el("i", "", "Yours"));
    else if (w.kind === "all") col.append(sealFor("all", null, "", "s28"), el("i", "", "All of us"));
    else col.append(sealFor("none", null, "", "s28"), el("i", "", "None yet"));
    return col;
  }

  // A ticket's first picture, small: drawn once the keep hands it over.
  function thumb(id) {
    const box = el("span", "pc-th");
    box.dataset.id = id;
    box.setAttribute("aria-hidden", "true");
    (async () => {
      const blob = keep ? await keep.get(id) : null;
      if (!blob || !box.isConnected) return;
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const img = el("img");
      img.alt = "";
      img.decoding = "async";
      img.src = url;
      box.replaceChildren(img);
    })();
    return box;
  }

  // A ticket still to come, for a label: "Boarding pass, not in MAT: Flight ZZ 204 to Sapporo, 08:10. It is in the airline’s app. Booking ref Q7RM2K".
  const laterAria = (t, day = "") => {
    const w = laterWords(t.later);
    const when = [day, t.time].filter(Boolean).join(" ");
    return w.aria + ": " + (t.title || "Ticket") + (when ? ", " + when : "") + ". " + w.where + "." + (t.ref ? " Booking ref " + t.ref : "");
  };

  // A ride (js/ride.js) in the window: the board text, the line, where from and to and how through the gate, and the seat box.
  const GATE_WORD = { suica: "tap your Suica", ic: "tap an IC card", voucher: "show the voucher", cash: "cash" };
  function rideMain(r, when) {
    const main = el("span", "pc-tm");
    main.append(el("span", "pc-rd-t", r.board));
    const line = [when || r.time, r.track && "Track " + r.track, r.car && "Car " + r.car].filter(Boolean).join(" · ");
    if (line) main.append(el("span", "pc-rd-l", line));
    const to = r.to.en || r.to.jp;
    const route = [r.from.en || r.from.jp, to].filter(Boolean).join(" → ") + (r.arr && to ? " " + r.arr : "");
    const gate = r.gateWord === "paper" ? (r.fare ? "cash, paper ticket" : "paper ticket") : GATE_WORD[r.gateWord] || "";
    const small = [route, gate].filter(Boolean).join(" · ");
    if (small) main.append(el("span", "pc-rd-s", small));
    return main;
  }
  function rideSeat(r) {
    const s = r.seat;
    if (s.mode === "none") return null;
    const box = el("span", "pc-rd-seat" + (s.mode === "mine" ? "" : " is-many"));
    const cap = el("small");
    cap.append(deco("span", "", "席 "), s.mode === "mine" ? "YOUR SEAT" : "SEATS");
    const b = el("b");
    (s.mode === "mine" ? [s.mine] : s.all).forEach((x, i) => {
      if (i) b.append(el("br"));
      b.append(x);
    });
    box.append(cap, b);
    return box;
  }

  function windowTicket(t, today) {
    const b = button("pc-tk" + (t.later ? " is-later" : "") + (t.ride ? " is-ride" : ""));
    // A later day's ticket says its day beside its time, as a later slot does: "Fri 18 · 08:10" (#168);
    // the next day is Tomorrow, the app's word for it (fix round 1, M5).
    const [wd, , dn] = dayHead(t.date, []).en.split(" ");
    const day = t.date === today ? "" : dayBefore(t.date) === today ? "Tomorrow" : wd + " " + dn;
    const when = [day, t.time].filter(Boolean).join(" · ");
    b.dataset.id = t.id;
    b.dataset.act = "win";
    if (t.ride) {
      // The ride's band is ink for every ride, as on its card.
      b.style.setProperty("--line", "var(--print)");
      b.style.setProperty("--line-ink", "var(--stock)");
    } else if (t.colour) {
      b.style.setProperty("--line", t.colour);
      if (t.ink) b.style.setProperty("--line-ink", t.ink); // the same ink the Days ticket and the stub use for this colour
    }
    b.setAttribute("aria-label", t.later ? laterAria(t, day) : t.ride ? "Show ticket: " + rideSay(t.ride) : "Show ticket: " + (t.title || "the next ticket") + (when ? ", " + when : "") + ", " + statusWords(t.status) + whoseWords(t));
    const band = el("span", "pc-band");
    const name = el("span", "pc-bn");
    // As the stub's band (#169 B): the ticket's own date and Day N; the line only colours it.
    // A ride's band names its kind, as its card does.
    if (t.ride) name.append(deco("span", "", t.ride.band.jp), el("i", "", t.ride.band.en));
    else if (t.date) {
      const dh = dayHead(t.date, []);
      name.append(dh.jp, el("i", "", dh.en));
    } else name.append("切符", el("i", "", "Ticket"));
    band.append(name);
    if (t.day > 0) band.append(el("span", "num", "Day " + t.day));
    const body = el("span", "pc-tb");
    if (t.ride) {
      body.append(rideMain(t.ride, [day, t.time].filter(Boolean).join(" ")));
      const seat = rideSeat(t.ride);
      if (seat) {
        const side = el("span", "pc-side");
        side.append(seat);
        body.append(side);
      }
      b.append(band, body);
      const nl = nameLine(t);
      if (nl) b.append(nl);
      return b;
    }
    const main = el("span", "pc-tm");
    const kind = el("span", "pc-kind");
    const kk = el("span");
    if (t.later) kk.append(deco("span", "", laterWords(t.later).jp), el("i", "", laterWords(t.later).en));
    else kk.append(deco("span", "", t.status.kind === "ref" ? "予約" : "切符"), el("i", "", t.status.kind === "ref" ? "Reservation" : "Ticket"));
    kind.append(kk, el("b", "", when));
    main.append(kind, el("span", "pc-title", t.title || "Ticket"));
    if (t.detail) main.append(el("span", "pc-detail", t.detail));
    if (t.lead) {
      const lv = el("span", "pc-lv");
      lv.append(deco("span", "pc-tag", "こんど"), el("span", "pc-lt", t.lead));
      main.append(lv);
    }
    main.append(statusLine(t.status, t.later));
    body.append(main);
    if (t.later) {
      // The code's window, empty and dashed, naming where the real one is.
      const w = laterWords(t.later);
      const side = el("span", "pc-side");
      const box = el("span", "pc-th0");
      const jp = deco("b", "");
      w.win.forEach((part, i) => {
        if (i) jp.append(el("br"));
        jp.append(part);
      });
      box.append(jp, w.winEn);
      side.append(box);
      body.append(side);
    } else if (t.status.kind === "ref" && t.status.ref) {
      const side = el("span", "pc-side");
      const r = el("span", "pc-refno", t.status.ref);
      r.append(deco("small", "", "予約番号"));
      side.append(r);
      body.append(side);
    } else if (t.first) {
      const side = el("span", "pc-side");
      side.append(thumb(t.first));
      // Whose seat it is (whoseOf): yours under your code, the stop's under the code for all of us,
      // none under someone else's (#170: never the booking holder's seat on everyone's).
      const seat = t.whose ? (t.whose.kind === "none" ? "" : t.whose.seat) : t.seat;
      if (seat) side.append(seatEl(seat));
      body.append(side);
    }
    b.append(band, body);
    const nl = nameLine(t);
    if (nl) b.append(nl);
    return b;
  }

  // "31 minutes ago", "5 hours 31 minutes ago", for a screen reader.
  function agoWords(n) {
    const h = Math.floor(n / 60);
    const m = n % 60;
    const part = (v, w) => v + " " + w + (v === 1 ? "" : "s");
    return (h ? part(h, "hour") + (m ? " " + part(m, "minute") : "") : part(m, "minute")) + " ago";
  }

  function slot(t, pocket, today) {
    const wrap = el("div", "pc-slot");
    const b = button("pc-pk is-" + (t.later ? "needs is-later" : t.status.kind) + (pocket === "used" ? " is-used" : pocket === "earlier" ? " is-early" : ""));
    b.dataset.id = t.id;
    b.dataset.act = "slot";
    if (t.colour) b.style.setProperty("--line", t.colour);
    const head = dayHead(t.date, []).en; // "Tue Dec 15"
    const [wd, , dn] = head.split(" ");
    const other = t.date !== today;
    const when = (other ? head + (t.time ? " " : "") : "") + (t.time || (other ? "" : "today"));
    const ago = pocket === "earlier" && t.ago !== null ? agoWords(t.ago) : "";
    if (t.later) {
      const w = laterWords(t.later);
      b.setAttribute("aria-label", (pocket === "used" ? "Used: " : pocket === "earlier" ? "Earlier today: " : "") + w.aria + ": " + (t.title || "Ticket") + ", " + when + (ago ? ", " + ago : "") + ". " + w.where + "." + (t.ref ? " Booking ref " + t.ref : ""));
    } else b.setAttribute("aria-label", (pocket === "used" ? "Used: " : pocket === "earlier" ? "Earlier today: " : "Show ticket: ") + (t.title || "Ticket") + ", " + when + ", " + (ago ? ago + ", " : "") + statusWords(t.status) + whoseWords(t));
    const time = el("span", "pc-t");
    time.append(t.time || "—");
    // A later (or earlier) day's date under the time: the right is whose it is.
    if (other) time.append(el("small", "", wd + " " + dn));
    const n = el("span", "pc-n");
    n.append(el("span", "pc-nt", t.ride ? t.ride.board : t.title || "Ticket"));
    // A ride: its line in place of the status line (it is type, always on this phone).
    if (t.ride && t.ride.line) n.append(el("small", "pc-st pc-rd-ln", t.ride.line));
    if (pocket === "earlier" && t.ago !== null) {
      n.append(el("span", "pc-ago", span(t.ago) + " ago"));
      b.dataset.ago = String(t.ago);
    }
    if (!t.ride && (t.later || t.status.kind !== "have")) n.append(statusLine(t.status, t.later));
    b.append(time, n);
    if (t.status.kind === "ref" && t.status.ref) {
      const r = el("span", "pc-refno", t.status.ref);
      r.append(deco("small", "", "予約番号"));
      b.append(r);
    } else if (t.whose && t.whose.kind !== "ref") b.append(whoseCol(t));
    else b.append(deco("span", "pc-d", "›"));
    wrap.append(b);
    return wrap;
  }

  // Tonight's stay, in type: the label and the night, the name, the booking
  // number, and the key that holds the booking up.
  function stayEl(k) {
    const box = el("div", "pc-stay");
    const label = el("div", "pc-stay-l");
    const lw = el("span");
    lw.append(deco("span", "", "今夜の宿 "), "Tonight’s stay");
    const short = nightsShort(k);
    label.append(lw);
    if (short) label.append(deco("span", "", short));
    box.append(label, el("div", "pc-stay-n", k.name));
    if (k.ref) {
      const r = el("div", "pc-stay-r");
      const sm = el("small");
      sm.append(deco("span", "", "予約番号 "), "Booking no.");
      r.append(sm, el("b", "", k.ref));
      box.append(r);
    }
    const show = button("pc-stay-b");
    show.dataset.act = "stay";
    show.dataset.stay = k.id;
    const w = el("span");
    w.append(keyJp("予約票"), "Show booking");
    const nl = nightsLong(k);
    show.append(w, deco("i", "", nl ? nl + " ›" : "›"));
    show.setAttribute("aria-label", "Show booking: " + k.name + (nl ? ", " + nl.toLowerCase() : ""));
    box.append(show);
    return box;
  }

  // Show ticket's right side: Yours · Car 7 · 10B, All of us · seat, Not yours; a reference its seat.
  function showWords(t) {
    const w = t.whose;
    if (!w || w.kind === "ref") return t.seat;
    if (w.kind === "mine") return w.seat ? "Yours · " + w.seat : "Yours";
    if (w.kind === "all") return w.seat ? "All of us · " + w.seat : "All of us";
    return "Not yours";
  }

  function foil(jp, en, right) {
    const f = el("div", "pc-foil");
    const l = el("span");
    l.append(deco("span", "", jp + " "), el("i", "", en));
    f.append(l, el("span", "", right));
    return f;
  }

  // Under a ticket still to come, where Show ticket stands: the booking ref
  // with Copy (the thing typed to check in), or with none Show booking when
  // there is a booking to show; then a line of what to do, and the way to
  // add a picture of it here.
  function laterKeys(t) {
    const out = [];
    const w = laterWords(t.later);
    if (t.ref) {
      const k = button("pc-show is-ref0");
      k.id = "pcShow";
      k.dataset.act = "ref";
      k.dataset.id = t.id;
      k.setAttribute("aria-label", "Copy the booking ref " + t.ref);
      const l = el("span");
      const cap = el("b");
      cap.append(deco("span", "", "予約番号 "), "Booking ref");
      l.append(cap, el("span", "pc-ref", t.ref));
      k.append(l, el("i", "", "Copy"));
      out.push(k);
    } else if (t.booking) {
      const k = button("pc-show");
      k.id = "pcShow";
      k.dataset.act = "booking";
      k.dataset.id = t.id;
      k.setAttribute("aria-label", "Show booking: " + (t.title || "the booking"));
      const l = el("span");
      l.append(keyJp("予約票"), "Show booking");
      k.append(l);
      out.push(k);
    }
    const say = el("p", "pc-say");
    if (w.say) say.append(w.say + " ");
    const add = button("pc-add");
    add.dataset.act = "add";
    add.dataset.id = t.id;
    add.textContent = w.add;
    say.append(add);
    out.push(say);
    return out;
  }

  // Copy: the reference on the clipboard, "Copied ✓" for 2 s.
  async function copyRef(b) {
    const t = (store.state.stops || []).find((x) => x && x.id === b.dataset.id);
    const ref = t && typeof t.tkRef === "string" ? t.tkRef.trim() : "";
    if (!ref || !(await copyText(ref))) return;
    const i = b.querySelector("i");
    if (!i) return;
    i.textContent = "Copied ✓";
    clearTimeout(b._copied);
    b._copied = setTimeout(() => {
      if (i.isConnected) i.textContent = "Copy";
    }, 2000);
  }

  function draw(c) {
    const spot = (() => {
      const a = document.activeElement;
      if (!a || !section.contains(a)) return null;
      return { act: a.dataset.act || a.id || null, id: a.dataset.id || null };
    })();
    forget();
    const nodes = [];

    const bar = el("div", "bar pc-bar");
    const h = el("h2", "bar-t pc-h", "Tickets");
    h.id = "pcTitle";
    // The space stands outside the date, so a narrow phone breaks the line there.
    h.append(" ", el("i", "", dayHead(c.date, []).en + " · today"));
    bar.append(h);
    if (c.toCome > 0) bar.append(el("span", "pc-come", c.toCome + " to come"));
    nodes.push(bar);

    const box = el("div", "pc-case");
    const top = foil("次", "Next", "");
    // With nothing left today, never "Today · 0 left" over a later day's ticket (#168).
    top.lastChild.append(deco("span", "", "本日 "), !c.tickets ? "Today" : c.todayLeft ? "Today · " + c.todayLeft + " left" : "Nothing left today");
    box.append(top);
    const win = el("div", "pc-win");
    win.id = "pcWin";
    if (c.next && c.next.later) {
      win.append(windowTicket(c.next, c.date));
      box.append(win);
      box.append(...laterKeys(c.next));
    } else if (c.next) {
      win.append(windowTicket(c.next, c.date));
      box.append(win);
      const show = button("pc-show");
      show.id = "pcShow";
      show.dataset.act = "show";
      show.dataset.id = c.next.id;
      const w = el("span");
      w.append(keyJp("切符"), "Show ticket");
      show.append(w);
      const sw = showWords(c.next);
      if (sw) show.append(el("i", "", sw));
      show.setAttribute("aria-label", "Show ticket: " + (c.next.title || "the next ticket") + whoseWords(c.next));
      box.append(show);
    } else {
      const none = el("div", "pc-none");
      if (!c.tickets) none.append(el("b", "", "No tickets on any stop yet."), el("span", "", "Open a stop, tap Edit, then add it under 切符 Ticket."));
      else none.append(el("b", "", "No ticket still to come."), el("span", "", emptyWindowWords(c)));
      win.append(none);
      box.append(win);
    }
    const pocket = (list, name) => {
      const p = el("div", "pc-slots");
      p.dataset.pocket = name;
      for (const t of list) p.append(slot(t, name, c.date));
      return p;
    };
    if (c.today.length) box.append(pocket(c.today, "today"));
    if (c.earlier.length) {
      box.append(foil("本日", "Earlier today · still here to show", String(c.earlier.length)));
      box.append(pocket(c.earlier, "earlier"));
    }
    if (c.later.length) {
      box.append(foil("明日から", "Later days", c.later.length + " in this pocket"));
      box.append(pocket(c.later, "later"));
    }
    if (c.used.length) {
      const f = button("pc-foil pc-fold");
      f.id = "pcUsed";
      f.dataset.act = "used";
      f.setAttribute("aria-expanded", usedOpen ? "true" : "false");
      const l = el("span");
      l.append(deco("span", "", "使用済 "), el("i", "", "Earlier days · " + c.used.length + " used"));
      f.append(l, el("span", "", usedOpen ? "Hide" : "Show ›"));
      box.append(f);
      const up = pocket(c.used, "used");
      up.hidden = !usedOpen;
      box.append(up);
    }
    // The foot: tonight's stay, what is still to book and the papers, plain lines.
    const foot = el("div", "pc-foot");
    if (c.hook) foot.append(stayEl(c.hook));
    if (beforeOpen > 0) {
      const slip = button("pc-slip");
      slip.id = "pcSlip";
      slip.dataset.act = "before";
      slip.setAttribute("aria-label", "To-do: " + beforeOpen + " still to book. Open");
      slip.append(deco("b", "", "予約票"), el("span", "", beforeOpen + " still to book"), el("u", "", "Open"));
      foot.append(slip);
    }
    if (store.state.papersReady) {
      const n = c.papers.length;
      const pp = button("pc-slip pp-tab");
      pp.id = "ppSlip";
      pp.dataset.act = "papers";
      pp.setAttribute("aria-label", "Documents for the whole trip" + (n ? ": " + n : ", none yet") + ". Open");
      pp.append(deco("b", "", "書類"), el("span", "", "Documents for the whole trip" + (n ? " · " + n : "")), el("u", "", "Open"));
      foot.append(pp);
    }
    if (foot.children.length) box.append(foot);
    nodes.push(box);
    section.replaceChildren(...nodes);

    if (spot) {
      let target = null;
      if (spot.act === "used") target = section.querySelector("#pcUsed");
      else if (spot.act === "before") target = section.querySelector("#pcSlip");
      else if (spot.act === "papers") target = section.querySelector("#ppSlip");
      else if (spot.act === "stay") target = section.querySelector('[data-act="stay"]');
      else if (spot.id) target = section.querySelector('[data-act="' + spot.act + '"][data-id="' + CSS.escape(spot.id) + '"]') || section.querySelector('[data-id="' + CSS.escape(spot.id) + '"]');
      // After the trip the Tickets key can be out of the bar (js/app.js layBar): Settings is where this was opened from.
      if (!target) target = section.querySelector("#pcShow") || ["ticketsBtn", "sealTickets", "youBtn"].map((id) => document.getElementById(id)).find((b) => b && b.getClientRects().length);
      if (target) target.focus({ preventScroll: true });
    }
  }

  function update() {
    const s = store.state;
    const nowMs = clock ? clock.now() : Date.now();
    const here = where && typeof where.current === "function" ? where.current() : null;
    const c = passCase(s, nowMs, { have: (id) => !!keep && keep.have(id), here });
    const over = s.status === "ready" && tripOver(s, nowMs);
    const st = JSON.stringify([c.on, c.todayLeft, over]);
    if (st !== lastState) {
      lastState = st;
      onState({ on: c.on, todayLeft: c.todayLeft, over });
    }
    // The trip was taken off this phone: nothing of it stays in the page.
    if (s.status === "nokey" || !c.on) {
      if (sig !== "") {
        forget();
        section.replaceChildren();
        sig = "";
      }
      return;
    }
    // The "in N min" line changes every minute: that text is updated where it
    // stands, so the case, its buttons and the picture are not rebuilt (focus
    // and the picture stay). Anything else that changed redraws.
    // The seals follow the people's pictures and who is on this phone.
    const faces = [(s.people || []).map((p) => [p && p.name, photoSig(p)]), s.me];
    const next = JSON.stringify([c.next ? { ...c.next, lead: !!c.next.lead } : null, { ...c, next: null, earlier: c.earlier.map((t) => ({ ...t, ago: null })) }, beforeOpen, faces, !!s.papersReady, usedOpen]);
    if (next === sig) {
      const lt = section.querySelector("#pcWin .pc-lt");
      const want = c.next && c.next.lead ? c.next.lead : "";
      if (lt && lt.textContent !== want) lt.textContent = want;
      // "N min ago" on the earlier-today slots moves where it stands, too.
      for (const t of c.earlier) {
        const b = section.querySelector('[data-pocket="earlier"] .pc-pk[data-id="' + CSS.escape(t.id) + '"]');
        if (!b || t.ago === null || b.dataset.ago === String(t.ago)) continue;
        const old = b.dataset.ago;
        b.dataset.ago = String(t.ago);
        const sp = b.querySelector(".pc-ago");
        if (sp) sp.textContent = span(t.ago) + " ago";
        b.setAttribute("aria-label", b.getAttribute("aria-label").replace(agoWords(Number(old)), agoWords(t.ago)));
      }
      return;
    }
    sig = next;
    draw(c);
  }

  section.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-act]");
    if (!b || !section.contains(b)) return;
    if (b.dataset.act === "used") {
      usedOpen = !usedOpen;
      update();
    } else if (b.dataset.act === "before") onBefore(b);
    else if (b.dataset.act === "papers") onPapers(b);
    else if (b.dataset.act === "stay") onStay(b.dataset.stay, b);
    else if (b.dataset.act === "ref") copyRef(b);
    else if (b.dataset.act === "add") onAdd(b.dataset.id, b);
    else if (b.dataset.act === "booking") onBooking(b.dataset.id, b);
    else if (b.dataset.id) onTicket(b.dataset.id, b);
  });
  // iPhone Safari draws a pressed look (:active) on touch only when something listens.
  section.addEventListener("touchstart", () => {}, { passive: true });

  store.subscribe(update);
  if (clock && clock.subscribe) clock.subscribe(update);
  if (keep && keep.subscribe) keep.subscribe(update);
  if (where && where.subscribe) where.subscribe(update);
  let timer = null;
  const wake = () => {
    if (document.visibilityState !== "hidden" && !timer) {
      timer = setInterval(update, LOOK_MS);
      update();
    } else if (document.visibilityState === "hidden" && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
  document.addEventListener("visibilitychange", wake);
  wake();
  update();

  return {
    update,
    setBefore(n) {
      const v = Number.isFinite(n) && n > 0 ? n : 0;
      if (v === beforeOpen) return;
      beforeOpen = v;
      update();
    },
  };
}
