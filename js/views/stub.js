/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The stub: 切符 Show ticket tears the stop off the day's ticket and holds it
// up on paper-white stock (direction A of the tickets mock-up, which the owner
// chose). The code is on white, about 300 px wide; the facts staff ask for
// are printed under it like a ticket's fields; Put it back, Escape, a tap
// on the dark around it, or a tap where the bottom bar is under it (#142) closes it.
// newOpen(stays): after 30 minutes or more away, or on a new trip day (#161), a
// ticket that is over or not today and anything else held up is put away; one
// that stays (stays(stopId)) but shows another person's code goes back
// to this phone's own (or the stub is put away when there is none; #142).
//
// mountStub(root, store, keep, { clock, checkin, onAdd, onEditPaper }) -> { open(stopId, opener), openStay(stayId, opener), openPaper(paperId, opener), openPage(ticketId, opener), newOpen(), close(restoreFocus), isOpen() }
// root is the phone (#tix is added to it; css/tickets.css puts it over Days,
// and in the computer layout inside the Days pane). keep is js/tickets.js's
// keep. While it is up, #phone has stub-open, so a new release waits to
// reload (js/update.js), and the screen is asked to stay on (Wake Lock,
// where the phone allows it; a refusal is silent).
//
// What it shows, by the stop's pictures (js/tickets.js ticketKinds):
// - per-person codes: one page each, swiped or picked with the seals; it
//   opens on this phone's person first, then the code for everyone (when
//   there is one), then the others in trip order (js/tickets.js openOrder,
//   issue #127: "Show the ticket for all of us" opens on it). Each
//   person's page says whose it is at its head (issue #83, the owner's pick A-2):
//   their seal with their picture, the name, and あなたの券 Your code, or
//   "Mika’s code, not yours" in vermilion. The seals under the code are all in
//   colour, the one in view ringed in vermilion;
// - one code for everyone; a PDF's pages one under another (tap to enlarge).
// Ticket pictures only (version 50, 1A): a stop's booking pages, and a stop
// with no ticket picture, are the booking sheet's (js/views/bookingsheet.js).
// A picture not on this phone yet is fetched now when there is signal
// ("Saving to this phone"), else it says it needs signal once. Every name,
// ref and seat goes in with textContent; a picture only as an <img> from a
// blob: URL made from bytes whose type was checked (js/tickets.js sniff).
// Reduced motion: no tear, it is simply there (css/tickets.css).
//
// A stay's booking (look A, 予約票): open(stayId, opener, { stay: true }), or
// openStay(stayId, opener), shares the slots, the fetching, the zoom, the
// wake lock, closing and focus, and draws its own page (paintStay): the
// app's white stub with the stay's name and the night, the booking's number
// large with a sentence for the front desk, the facts, and the confirmation's
// pages (two columns, tap to enlarge). No tear: it is simply there. The night comes from clock() (the
// trip's zone: { date, minutes }). It closes itself when the stay, or its
// booking, is gone.
//
// A ticket still to come (issue #125, the owner's pick A): a stop with tkLater and
// no ticket picture opens a stub with no picture (paintLater): a dashed box
// saying where the real one is (the airline's app, the counter), the booking
// ref with Copy, and "Add a screenshot of it" (onAdd(stopId): the app opens
// Edit at the Ticket part). Text only: the screen is not kept awake.
//
// A paper for the whole trip (issue #94): openPaper(paperId, opener) draws
// the stub as for a stop's pictures (by person, the same seals and Yours) on
// an indigo band: 書類 Paper · whole trip, 旅行中 Whole trip and the trip's
// dates, the kind (通信 eSIM), the name and the note, and 旅行中有効 at the
// foot, with Edit under it (onEditPaper(paperId): the app opens the paper's
// sheet). The screen is kept on as for a ticket. It closes itself when the
// paper, or its last picture, is gone.
//
// openPage(ticketId, opener): one picture enlarged on its own (the zoom
// layer, nothing behind it), for the booking sheet's pages. Back, Escape or a
// tap close it and give focus back to the opener. pictureSlot, fetchPictures,
// missNode and staffLines are shared with the booking sheet.
//
// A ride (2026-12-11, look A): a stop with a ride line (js/ride.js rideCard;
// never a flight) is drawn as its ride card (js/views/ridecard.js) in place of
// the head, the pictures, the seals and the facts, with or without a picture.
// Its foot's 予約メール Booking email enlarges the stop's first picture (this
// phone's own first, openOrder) over the card; Back returns to the card. Its
// change coupon opens the next ride's card. The screen is kept on, as for a ticket.
//
// A photo frame on the stop (frame-on-cards 2.3): frames ({ model(), subscribe(fn) }, the desk's model)
// gives today's frame lines (js/frames.js cardFrames, the trip's clock); they print under the ride card
// or the stub (.oa-fr, the Days row's own buttons). A tap is onFrame(n): js/app.js puts the stub away and
// opens Photos on that frame. A line that comes or goes while the ticket is up is put in or taken out in
// place: nothing else is drawn again, so an enlarged picture and the page in view stay.

import { header, nightOf, staySpan, stubUsed, tripNow } from "../plan.js";
import { bagsFor, hasBags, cutoffs, ladderAt, ladderNow, flightNoOf as flightNo } from "../flightbags.js";
import { fillSeal } from "../picture.js";
import { dayHead } from "../format.js";
import { WORDS } from "../checkin.js";
import { manageUrl, ticketKinds, openOrder, lineSeatFor, hasStayFacts, stayPictures, paperPictures, sniff, fromBase64, sameName, isBooking, distinctPictures, pictureNumbers, byPageThenId, ticketMark, isFlightStub, flightTime, flightFacts, whoseOf, detailShown, letGoUrls } from "../tickets.js";
import { copyText } from "../clip.js";
import { nightsShort, nightsLong, stayDots, stayDayNums, peopleWord } from "../staywords.js";
import { sealFor } from "./nextticket.js";
import { rideCard } from "../ride.js";
import { rideFace } from "./ridecard.js";
import { frameLine } from "./ticket.js";
import { cardFrames } from "../frames.js";

const NUMBER_WORD = { 2: "TWO", 3: "THREE", 4: "FOUR", 5: "FIVE", 6: "SIX" };

// A ticket still to come, taken out (issue #125, the owner's pick A): where the real one is, by kind.
const ELSE = {
  boarding: { kind: ["搭乗券", "Boarding pass"], jp: "航空会社アプリ", head: "Open the airline’s app", say: "Your boarding pass is there once you’ve checked in. Show that at the gate. Nothing to scan here.", ref: "to check in" },
  pickup: { kind: ["引換", "Ticket to collect"], jp: "窓口", head: "Collect it at the counter", say: "Show the booking ref below. They hand you the ticket. Nothing to scan here.", sayNoRef: "They hand you the ticket there. Nothing to scan here.", ref: "to show there" },
  later: { kind: ["切符", "Ticket"], jp: "まだ", head: "It hasn’t come yet", say: "It’s added here when it does. Until then the booking ref below is what there is.", sayNoRef: "It’s added here when it does.", ref: "" },
};

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const str = (v) => (typeof v === "string" ? v.trim() : "");

// The sentence for staff on a booking, in Japanese and English (the booking sheet's).
export function staffLines(stop) {
  const name = str(stop.tkName);
  const time = /^\d{2}:\d{2}$/.test(stop.time || "") ? stop.time : "";
  const people = str(stop.tkPeople);
  if (!name) return null;
  const jp = name + " の名前で" + (time ? "、" + time + "に" : "") + "予約しています。";
  const en = "We have a booking" + (people ? " for " + people : "") + (time ? " at " + time : "") + " under " + name + ".";
  return { jp, en };
}

// The sentence for the front desk on a stay's booking: in Japanese and
// English, the name it is under, the nights and from when ("本日から" on the
// first night, else the date).
function deskLines(stay, today) {
  const name = str(stay.tkName);
  if (!name) return null;
  const night = nightOf(stay, { today: stay.firstNight, minutes: 720 });
  const total = night.total;
  if (!total) return null;
  const first = stay.firstNight === today;
  const [, m, d] = stay.firstNight.split("-").map(Number);
  const en = dayHead(stay.firstNight, []).en.split(" ").slice(1).join(" "); // "Dec 10"
  return {
    jp: [name + " の名前で、", (first ? "本日から" : m + "月" + d + "日から") + total + "泊予約しています。"],
    en: "We have a booking for " + total + (total === 1 ? " night" : " nights") + " from " + (first ? "today" : en) + " under " + name + ".",
  };
}

// A picture's place while it is not on this phone: saving now (with signal),
// or it needs signal once. until: what to show meanwhile, said after it ("" for nothing).
export const UNTIL_BELOW = " Until then, show the booking ref below; staff can find it.";
// reach: the phone has a connection, so it is not signal that is missing.
export function missNode(saving, until = UNTIL_BELOW, reach = false) {
  const m = el("div", "miss");
  if (saving) {
    m.append("Saving to this phone", el("div", "bar-p"), el("span", "", "Once, then it works with no signal."));
  } else {
    m.append("The picture is not on this phone yet.", el("span", "", (reach ? "It saves when the trip sheet answers." : "It saves the first time this phone opens MAT with signal.") + until));
  }
  return m;
}

// A box for one picture: drawn from the keep when its bytes are what its
// type says (an <img> from a blob: address, handed to onUrl to be let go
// later), else what lack(pic) gives (it may start fetching). zoom: a button
// that enlarges it; page: one of several pages.
// The words for one picture (#150): "Tess’s code", "The ticket" or "Page 2";
// with several in its group (num: { n, of } from pictureNumbers) the number
// in the sequence, "Tess’s code, 1 of 2" or "Page 1 of 2". Display only.
export function pictureWords(pic, { page = false, num = null } = {}) {
  const many = !!num && num.of > 1;
  if (pic.who) return pic.who + "’s code" + (many ? ", " + num.n + " of " + num.of : "");
  if (many) return "Page " + num.n + " of " + num.of;
  return page ? "Page " + pic.page : "The ticket";
}

export function pictureSlot(pic, keep, { zoom = false, page = false, num = null, onUrl = () => {}, lack = () => missNode(false) } = {}) {
  const box = el("div", "stub-code" + (page ? " is-page" : ""));
  box.dataset.id = pic.id;
  const fill = async () => {
    const blob = await keep.get(pic.id);
    const kind = blob ? await sniff(blob) : null;
    // Drawn again meanwhile: this box is gone. Asked after the last wait: an address made for a box that is
    // gone is in no image letGoUrls can see, so the next redraw lets go of it mid-load, which Safari logs.
    if (!box.isConnected) return;
    if (kind && kind === pic.mime && (pic.mime === "image/jpeg" || pic.mime === "image/png")) {
      const url = URL.createObjectURL(blob);
      onUrl(url);
      const img = el("img", "code");
      img.alt = pictureWords(pic, { page, num });
      img.decoding = "async";
      img.src = url;
      if (zoom) {
        box.classList.add("can-zoom");
        box.tabIndex = 0;
        box.setAttribute("role", "button");
        box.setAttribute("aria-label", "Enlarge " + (pic.who ? img.alt : img.alt.toLowerCase()));
      }
      box.replaceChildren(img);
      return;
    }
    box.replaceChildren(lack(pic));
  };
  box.append(el("div", "miss-wait"));
  fill();
  return box;
}

// Fetches the pictures the phone lacks, one at a time, into the keep. failed:
// a Set of ids refused this time (added to, and skipped); still(): false to stop.
export async function fetchPictures(store, keep, pics, failed, still = () => true) {
  const at = keep.gen;
  for (const t of pics) {
    if (!still() || keep.have(t.id) || failed.has(t.id)) continue;
    let got;
    try {
      got = await store.fetchTicket(t.id);
    } catch (err) {
      if (err && err.code === "network") break;
      failed.add(t.id);
      continue;
    }
    const blob = got && got.id === t.id && got.mime === t.mime ? fromBase64(got.data, got.mime) : null;
    if (!blob || !(await keep.put(t.id, blob, { gen: at }))) failed.add(t.id);
  }
}

export function appendDetails(box, stop, factsClass = "facts") {
  if (str(stop.tkHow)) {
    const dl = el("dl", factsClass);
    const row = el("div");
    const dt = el("dt", "", "使い方");
    dt.append(el("i", "", "How to use"));
    row.append(dt, el("dd", "", stop.tkHow));
    dl.append(row);
    box.append(dl);
  }
  const url = manageUrl(stop.tkManage);
  if (url) {
    const link = el("a", "r-map alt", "Manage booking ↗");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    box.append(link);
  }
}

// clock(): { date, minutes } now, in the trip's zone (the night on a stay's booking).
// onAdd(stopId): a ticket still to come's "Add a screenshot" (the app opens Edit at the Ticket part).
// onEditPaper(paperId): a paper's Edit (the app opens the paper's sheet).
export function mountStub(root, store, keep, { clock = null, checkin = null, onAdd = () => {}, onEditPaper = () => {}, frames = null, onFrame = () => {} } = {}) {
  const host = el("div", "tix");
  host.id = "tix";
  host.hidden = true;
  root.append(host);

  let mode = "stop"; // "stop", "stay" for a stay's booking, "paper" for a paper's pictures, or "page" for one picture enlarged alone
  let stopId = null;
  let opener = null;
  let urls = [];
  let lock = null;
  let locked = false;
  let groupKey = null; // the per-person page in view, by whose it is
  let sig = "";
  let fetching = false;
  const failedNow = new Set(); // fetched this opening and refused: not again until it is opened again

  const isOpen = () => !host.hidden;
  const online = () => store.state.online !== false;
  const stopOf = () => (store.state.stops || []).find((s) => s && s.id === stopId && !s.deleted) || null;
  const stayOf = () => (store.state.stays || []).find((s) => s && s.id === stopId && !s.deleted) || null;
  // A stop's ticket pictures (never its booking pages); a stay's booking.
  const paperOf = () => (store.state.papers || []).find((p) => p && p.id === stopId && !p.deleted) || null;
  // A picture added twice shows once: the copy this phone has, if it has one (#150).
  const picsOf = () => (mode === "stay" ? stayPictures(stayOf(), store.state.tickets, keep.have) : mode === "paper" ? paperPictures(paperOf(), store.state.tickets, keep.have) : distinctPictures((store.state.tickets || []).filter((t) => t && t.stop === stopId && !t.gone && !isBooking(t)), keep.have));
  const nowHere = () => {
    const c = clock ? clock() : null;
    return c && typeof c.date === "string" ? c : { date: "", minutes: 0 };
  };

  function forget() {
    letGoUrls(urls, document.images);
    urls = [];
  }

  // ---- the frame lines under the ticket ----
  const frameList = (id) => {
    try {
      const m = frames ? frames.model() : null;
      if (!m || m.on !== true || store.state.viewer === true) return [];
      const c = nowHere();
      return c.date ? cardFrames(m, c)[id] || [] : [];
    } catch {
      return [];
    }
  };
  // A stop's frame lines (.oa-fr), or null when it has none now.
  function frameLines(id) {
    const fl = frameList(id);
    if (!fl.length) return null;
    const box = el("div", "oa-fr");
    box.dataset.sig = JSON.stringify(fl);
    box.append(...fl.map(frameLine));
    return box;
  }
  // The desk changed or the clock moved on while a stop's ticket is up: its lines only, in place.
  function syncFrames() {
    if (!isOpen() || mode !== "stop" || !stopId) return;
    const ov = host.querySelector(".ov.oa");
    if (!ov) return;
    const old = ov.querySelector(":scope > .oa-fr");
    const fresh = frameLines(stopId);
    if ((old ? old.dataset.sig : "") === (fresh ? fresh.dataset.sig : "")) return;
    const had = !!old && old.contains(document.activeElement);
    if (old) old.remove();
    if (!fresh) {
      if (had) {
        const back = host.querySelector("[data-close]");
        if (back) back.focus({ preventScroll: true });
      }
      return;
    }
    const wl = ov.querySelector(":scope > .oa-x");
    if (wl) ov.insertBefore(fresh, wl);
    else ov.append(fresh);
  }
  const withLines = (id, ...parts) => {
    const fl = frameLines(id);
    return fl ? parts.slice(0, -1).concat([fl, parts[parts.length - 1]]) : parts;
  };

  // ---- the screen kept on ----
  async function wake() {
    try {
      if (!navigator.wakeLock || document.visibilityState !== "visible" || lock) return;
      lock = await navigator.wakeLock.request("screen");
      locked = true;
      lock.addEventListener("release", () => {
        lock = null;
      });
      if (!isOpen()) {
        lock.release();
        lock = null;
      }
    } catch {
      lock = null; // refused: say nothing
    }
    paintWakeLine();
  }
  function sleep() {
    try {
      if (lock) lock.release();
    } catch {
      // nothing to do
    }
    lock = null;
  }
  // Nothing to scan on a ticket still to come (issue #125): the screen may sleep.
  const scanless = () => !!host.querySelector(".tstub.is-later");
  document.addEventListener("visibilitychange", () => {
    if (isOpen() && document.visibilityState === "visible" && !scanless()) wake();
  });
  function paintWakeLine() {
    const line = host.querySelector(".oa-x");
    if (line) line.hidden = !locked;
  }

  // ---- the pieces ----

  function facts(stop, seat) {
    const rows = [
      ["予約番号", "Booking ref", str(stop.tkRef)],
      ["名義", "Name on booking", str(stop.tkName)],
      ["人数", "People", str(stop.tkPeople)],
      ["座席", "Seat", str(seat)],
    ].filter((r) => r[2]);
    if (!rows.length) return null;
    const dl = el("dl", "facts");
    for (const [jp, en, v] of rows) {
      const d = el("div");
      const dt = el("dt", "", jp);
      dt.append(el("i", "", en));
      d.append(dt, el("dd", "", v));
      dl.append(d);
    }
    return dl;
  }

  function keptLine(kind, all) {
    const k = el("div", "kept");
    if (!kind) k.append(el("b", "", "文字"), el("span", "", "Text only, always on this phone."));
    else if (all) k.append(el("b", "", "保存済"), el("span", "", "On this phone. Works with no signal."));
    else k.append(el("b", "is-dash", "未保存"), el("span", "", "Not on this phone yet. Needs signal once."));
    return k;
  }

  // The numbers of this paint's pictures (#150), made once at the start of paint().
  let nums = null;

  // A slot for one picture: filled from the keep, or fetched now.
  function slot(pic, opts = {}) {
    return pictureSlot(pic, keep, {
      ...opts,
      num: (nums || pictureNumbers(store.state.tickets, keep.have)).get(pic.id) || null,
      onUrl: (u) => urls.push(u),
      lack: () => {
        const saving = online() && !failedNow.has(pic.id);
        if (saving) fetchNow();
        return missNode(saving, undefined, store.state.hasNetwork === true);
      },
    });
  }

  // Fetches the pictures of this stop the phone lacks, one at a time, then redraws.
  async function fetchNow() {
    if (fetching) return;
    fetching = true;
    try {
      await fetchPictures(store, keep, picsOf(), failedNow, isOpen);
    } finally {
      fetching = false;
    }
    if (isOpen() && mode !== "page") paint(true);
  }

  function zoomOut() {
    rideZoom = null;
    const z = host.querySelector(".zoom");
    if (!z) return false;
    z.remove();
    return true;
  }
  function zoomIn(box) {
    const img = box.querySelector("img");
    if (!img) return;
    const z = el("div", "zoom");
    z.setAttribute("role", "dialog");
    z.setAttribute("aria-label", "Enlarged");
    const back = el("button", "zoom-x", "Back");
    back.type = "button";
    const big = el("img");
    big.src = img.src;
    big.alt = img.alt;
    z.append(back, big);
    host.append(z);
    back.focus({ preventScroll: true });
  }

  // A ride's booking email, enlarged over its card: the picture from the
  // keep, or the missing-picture words (fetched now with signal). Kept up
  // across a redraw (the picture arriving) by its id.
  let rideZoom = null;
  function zoomPic(pic, focus = true) {
    const old = host.querySelector(".zoom");
    if (old) old.remove();
    rideZoom = pic.id;
    const z = el("div", "zoom is-ride");
    z.setAttribute("role", "dialog");
    z.setAttribute("aria-label", "Booking email");
    const back = el("button", "zoom-x", "Back");
    back.type = "button";
    z.append(back, slot(pic));
    host.append(z);
    if (focus) back.focus({ preventScroll: true });
  }

  // ---- drawing ----

  function body(stop, k, people, me) {
    const p = el("div", "stub-p");
    if (k.kind === "pp") {
      // Pages in the order they open (openOrder, issue #127): mine, then the
      // code for everyone, then the others'; never by upload order.
      // By the same name as the numbering groups them (trimmed, any case), under the first spelling met.
      const groups = new Map();
      const spelt = new Map();
      for (const t of openOrder(k.list, me, people, keep.have)) {
        const key = (t.who || "").trim().toLowerCase();
        if (!spelt.has(key)) spelt.set(key, t.who || "");
        const g = spelt.get(key);
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(t);
      }
      const order = [...groups.keys()];
      const seatOf = (who, pics) => str(pics[0].seat) || (who ? lineSeatFor(stop, who, people) : str(stop.tkSeat));
      const pp = el("div", "pp");
      pp.dataset.pp = "";
      order.forEach((who) => {
        const pics = groups.get(who);
        const pg = el("div", "pp-pg");
        pg.dataset.who = who;
        const head = el("div", "stub-who");
        // The page's own seat near the top (#170): the person's picture's, else the booking
        // line's by lineSeatFor (the holder's on theirs only; a line naming none of us, the
        // group's, said so); the code for everyone, the stop's.
        const seat = el("span", "", seatOf(who, pics));
        if (who) {
          // Whose code this is: the seal, the name, and yours or not yours.
          head.classList.add("is-whose");
          const mine = sameName(who, me);
          const person = (store.state.people || []).find((x) => x && sameName(x.name, who));
          const hd = el("span", "wh-head");
          const words = el("span");
          const small = el("small", mine ? "" : "is-not");
          if (mine) {
            const jp = el("span", "", "あなたの券 ");
            jp.setAttribute("aria-hidden", "true");
            small.append(jp, "Your code");
          } else small.append(who + "’s code, not yours");
          words.append(el("b", "", who.toUpperCase()), small);
          hd.append(sealFor(mine ? "me" : "other", { ...person, initials: [...who][0].toUpperCase() }, who, "s46"), words);
          head.append(hd, seat);
        } else head.append(el("b", "", "ALL"), seat);
        pg.append(head, ...pics.map((t) => slot(t, { zoom: pics.length > 1, page: pics.length > 1 })));
        pp.append(pg);
      });
      p.append(pp);
      let seats = order.map((who) => seatOf(who, groups.get(who)));
      if (order.length > 1) {
        const w3 = el("div", "who3");
        order.forEach((who, i) => {
          const b = el("button");
          b.type = "button";
          b.dataset.k = String(i);
          b.setAttribute("aria-label", who ? (sameName(who, me) ? "Your code" : who + "’s code") : "The code for everyone");
          const seal = el("span", "seal" + (i === 0 ? " is-on" : ""), who ? "" : "全");
          if (who) {
            const person = (store.state.people || []).find((x) => x && sameName(x.name, who));
            fillSeal(seal, { ...person, initials: [...who][0].toUpperCase() }, who);
          }
          b.append(seal, sameName(who, me) ? "You" : who || "All");
          w3.append(b);
        });
        p.append(w3);
      }
      return { node: p, seat: seats[0], seats, order };
    }
    if (k.kind === "one") {
      const n = people.length;
      const head = el("div", "stub-who");
      head.append(el("b", "", n > 1 ? n + "名 · ALL " + (NUMBER_WORD[n] || n) : "ALL"), el("span", "", str(stop.tkSeat)));
      p.append(head, slot(k.list[0], { zoom: true }));
      return { node: p, seat: str(stop.tkSeat) };
    }
    const head = el("div", "stub-who");
    // The seat near the top, as the one-code stub has it (#170); with none, how to enlarge.
    head.append(el("b", "", "E-TICKET"), el("span", "", str(stop.tkSeat) || "Tap to enlarge"));
    p.append(head, ...k.list.slice().sort(byPageThenId).map((t) => slot(t, { zoom: true, page: true })));
    return { node: p, seat: str(stop.tkSeat) };
  }

  function signature() {
    if (mode === "paper") {
      const paper = paperOf();
      return JSON.stringify([
        paper && [paper.kind, paper.title, paper.note],
        picsOf().map((t) => [t.id, t.who, t.seat, t.page, keep.have(t.id)]),
        (store.state.people || []).map((p) => [p.name, p.photo ? p.photo.length + ":" + p.photo.slice(-16) : ""]),
        store.state.me, online(), store.state.hasNetwork, store.state.trip && [store.state.trip.start, store.state.trip.end],
      ]);
    }
    if (mode === "stay") {
      const stay = stayOf();
      const now = nowHere();
      return JSON.stringify([
        stay && [stay.name, stay.nameJp, stay.firstNight, stay.lastNight, stay.tkRef, stay.tkName, stay.tkPeople, stay.tkRoom],
        picsOf().map((t) => [t.id, t.who, t.page, keep.have(t.id)]),
        stay ? nightOf(stay, { today: now.date, minutes: now.minutes }) : null, now.date, online(), store.state.hasNetwork,
      ]);
    }
    const stop = stopOf();
    const pics = picsOf();
    return JSON.stringify([
      stop && [stop.title, stop.time, stop.detail, stop.date, stop.tkRef, stop.tkName, stop.tkPeople, stop.tkSeat, stop.tkHow, stop.tkManage, stop.tkLater, stop.boards, stubUsed(store.state, stop, Date.now()), !!(stop && checkin && checkin.open(stop))],
      stop && rideOf(stop, pics),
      stop && store.state.viewer !== true ? [flightNo(stop), (store.state.bags || []).filter((r) => r && r.flight === flightNo(stop))] : null, // bags-signature
      pics.map((t) => [t.id, t.who, t.seat, t.page, keep.have(t.id)]),
      (store.state.people || []).map((p) => [p.name, p.photo ? p.photo.length + ":" + p.photo.slice(-16) : ""]),
      store.state.me, online(), store.state.hasNetwork,
    ]);
  }

  // A stay's booking, held up: the white stub, the number large on white.
  function paintStay() {
    const stay = stayOf();
    const pics = picsOf();
    if (!stay || (!pics.length && !hasStayFacts(stay))) {
      close(false);
      return;
    }
    sig = signature();
    forget();
    const now = nowHere();
    const night = nightOf(stay, { today: now.date, minutes: now.minutes });
    const name = str(stay.name) || str(stay.nameJp);
    const span = staySpan(stay);
    const short = nightsShort(night);
    const long = nightsLong(night);

    const ov = el("div", "ov oa");
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Booking: " + name);
    const top = el("div", "oa-top");
    const back = el("button", "", "Close");
    back.type = "button";
    back.dataset.close = "";
    top.append(el("span", "", "予約票 Booking" + (now.date ? " · " + dayHead(now.date, []).en : "")), back);

    const stub = el("div", "tstub is-up is-stay");
    const band = el("div", "stub-band");
    const bname = el("span", "", "宿泊");
    bname.append(el("i", "", "Stay"));
    band.append(bname);
    const dn = stayDayNums(stay, store.state.days);
    if (dn) {
      const num = el("span", "num");
      num.append(el("small", "", "D"), " " + dn);
      band.append(num);
    }
    const sh = el("div", "stub-h");
    const kind = el("div", "stub-k");
    const kk = el("span", "", "予約票");
    kk.append(el("i", "", "Booking"));
    kind.append(kk, el("span", "", [long, short].filter(Boolean).join(" · ")));
    sh.append(kind, el("div", "stub-t", name));
    if (str(stay.name) && str(stay.nameJp)) sh.append(el("div", "stub-w", str(stay.nameJp)));
    stub.append(band, sh);

    const p = el("div", "stub-p");
    const ref = str(stay.tkRef);
    const said = deskLines(stay, now.date);
    if (ref || said) {
      const big = el("div", "ref-big");
      if (ref) {
        big.append(el("small", "", "予約番号 Booking number"), el("b", [...ref].length > 14 ? "is-long" : "", ref));
      }
      if (said) {
        const jp = el("p");
        jp.append(said.jp[0], el("br"), said.jp[1]);
        big.append(jp, el("span", "", said.en));
      }
      p.append(big);
    }
    const rows = [
      ["お名前", "Name on booking", str(stay.tkName), ""],
      ["人数", "In the room", peopleWord(stay.tkPeople), ""],
      ["部屋", "Room", str(stay.tkRoom), ""],
      ["泊数", "Nights", short, span],
    ].filter((r) => r[2]);
    if (rows.length) {
      const dl = el("dl", "facts");
      for (const [jp, en, v, small] of rows) {
        const d = el("div");
        const dt = el("dt", "", jp);
        dt.append(el("i", "", en));
        const dd = el("dd", "", v);
        if (small) dd.append(el("small", "", small));
        d.append(dt, dd);
        dl.append(d);
      }
      p.append(dl);
    }
    stub.append(p);
    // The confirmation's pages, in order of person then page.
    if (pics.length) {
      const f = el("div", "stub-f");
      const cap = el("div", "pg-cap", "予約確認書 Confirmation, " + (pics.length === 1 ? "1 page" : pics.length + " pages"));
      cap.append(el("span", "", "Tap to enlarge"));
      const pages = el("div", "pages" + (pics.length === 1 ? " is-one" : ""));
      pages.append(...pics.map((t) => slot(t, { zoom: true, page: true })));
      f.append(cap, pages);
      stub.append(el("div", "stub-perf"), f);
    }
    const foot = el("div", "stub-foot");
    foot.append(keptLine(pics.length ? "pics" : null, pics.every((t) => keep.have(t.id))), el("span", "", stayDots(stay)));
    stub.append(foot);
    const wl = el("span", "oa-x", "Screen stays on while the booking is up.");
    wl.hidden = !locked;
    ov.append(top, stub, wl);
    host.replaceChildren(ov);
    groupKey = null;
  }

  // Online check-in is open (#180): a row under the band in place of the airline-app sentence, with the key that
  // ticks this phone's "Checked in" (js/checkin.js). null when it is not open, or the phone has ticked it.
  function checkinRow(stop) {
    if (!checkin || !checkin.open(stop)) return null;
    const row = el("div", "fl-ci");
    const t = el("span");
    const jp = el("b", "", WORDS.jp);
    jp.setAttribute("aria-hidden", "true");
    t.append(jp, WORDS.open, el("small", "", WORDS.how));
    const done = el("button");
    done.type = "button";
    done.id = "flCheckedIn";
    done.setAttribute("aria-label", "I have checked in for " + (str(stop.title) || "this flight"));
    const mark = el("i", "", "済");
    mark.setAttribute("aria-hidden", "true");
    done.append(mark, "Checked in");
    row.append(t, done);
    return row;
  }

  // ---- a flight's cut-off ladder and bags (the Bags tab, look B) ----

  // The ladder's rows for now: the stop's cut-offs from its Bags row, then 出発 Departs; the first not yet
  // passed is marked (with its time left) on the flight's own day only, the ones before it struck.
  function ladderRows(stop, node) {
    const s = store.state;
    const row = s.viewer === true ? null : bagsFor(s.bags, stop, s.me);
    const cuts = cutoffs(row, stop);
    node.replaceChildren();
    if (!cuts.length) return false;
    const at = ladderNow(stop, Date.now(), s);
    const lad = ladderAt(cuts, at.minutes, at.today);
    const line = (cls, time, jp, en, left) => {
      const r = el("div", cls);
      const w = el("span");
      w.append(el("b", "", jp), en);
      r.append(el("time", "", time), w, el("em", "", left));
      node.append(r);
    };
    cuts.forEach((c, i) => line(lad.rows[i] ? "is-" + lad.rows[i] : "", c.time, c.jp, c.en, lad.left[i]));
    line("is-dep", str(stop.time), "出発", "Departs", "");
    return true;
  }

  // The ladder for a flight with its Bags row, or [] (a ladder and, when the live status moved the departure, its line).
  function ladderNodes(stop) {
    const node = el("div", "bgB-l");
    node.dataset.ladder = "";
    if (!ladderRows(stop, node)) return [];
    const live = flightFacts(stop, store.state.flights, Date.now());
    const moved = !!(live && live.box && live.box.isNew);
    return moved ? [node, el("p", "bg-on bgB-n", "Times are for the scheduled departure.")] : [node];
  }

  // The ladder follows the minute in place, so nothing else on the stub is drawn again.
  function syncLadder() {
    if (!isOpen() || mode !== "stop") return;
    const node = host.querySelector("[data-ladder]");
    const stop = stopOf();
    if (node && stop) ladderRows(stop, node);
  }

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // The allowance block for this person on this flight (Bags row for everyone overlaid by theirs, js/flightbags.js
  // bagsFor: the only way an allowance is printed): [perf, box], or [] when the flight has none to print.
  function bagBlock(stop, who) {
    const s = store.state;
    const r = s.viewer === true ? null : bagsFor(s.bags, stop, who);
    if (!r) return [];
    const cells = [];
    const fig = (jp, en, big, unit, sub, word) => {
      const x = el("div");
      const sm = el("small", "", jp);
      sm.append(el("i", "", en));
      const b = el("b", word ? "is-word" : "", big);
      if (unit) b.append(el("u", "", unit));
      x.append(sm, b);
      if (sub) x.append(el("span", "", sub));
      cells.push(x);
    };
    const dash = (jp, en, sub) => fig(jp, en, "—", "", sub, true);
    if (r.cabinKg) fig("機内", "Cabin", r.cabinKg, "kg", [r.cabinPcs, r.cabinSize].filter(Boolean).join(". "));
    else dash("機内", "Cabin", [r.cabinPcs, r.cabinSize].filter(Boolean).join(". "));
    if (r.checkedKg === "0") fig("預け", "Checked", "なし None", "", "on this fare", true);
    else if (r.checkedKg) fig("預け", "Checked", r.checkedKg, "kg", r.checkedPcs);
    else dash("預け", "Checked", r.checkedPcs);
    // Both blank: the cell is left out (two figures, not a dash).
    if (r.board || r.boardNote) {
      if (r.board) fig("板", "Snowboard", r.board, "", r.boardNote, true);
      else dash("板", "Snowboard", r.boardNote);
    }
    const noFigure = !r.cabinKg && !r.cabinPcs && !r.cabinSize && !r.checkedKg && !r.checkedPcs && !r.board && !r.boardNote;
    const notes = (r.where ? [{ mark: "場所", text: r.where, hot: false }] : []).concat(r.notes);
    const on = /^(\d{4})-(\d{2})-(\d{2})$/.exec(r.checkedOn);
    if (noFigure && !notes.length && !on) return [];
    const box = el("div", "bgB");
    box.dataset.bags = "";
    const h = el("div", "bg-h");
    const hs = el("span", "", "手荷物");
    hs.append(el("i", "", r.same ? "Bags on this flight" : sameName(who, s.me) ? "Bags on your fare" : "Bags on this fare"));
    h.append(hs);
    box.append(h);
    if (!noFigure) {
      const f = el("div", "fig" + (cells.length === 2 ? " is-two" : ""));
      f.append(...cells);
      box.append(f);
    }
    if (notes.length) {
      const ul = el("ul", "bg-nt");
      for (const n of notes) {
        const li = el("li", (n.hot ? "is-hot" : "") + (n.mark ? "" : " is-bare"));
        if (n.mark) li.append(el("b", "", n.mark));
        li.append(el("span", "", n.text));
        ul.append(li);
      }
      box.append(ul);
    }
    if (on) box.append(el("p", "bg-on", "確認 Checked " + MONTHS[Number(on[2]) - 1] + " " + Number(on[3]) + " on the airline’s page."));
    return [el("div", "stub-perf"), box];
  }

  // The band and head of a stop's stub: the day's line and number, the kind and time, the title and detail.
  // flight (#140, the owner's pick C): the band says 航空券 E-ticket, not a
  // boarding pass, with the sentence under it and "Day N"; the head has no
  // kind line, and the boarding time (or the departure) is its big figure.
  function stopHead(stop, stub, kindJp, kindEn, { flight = false } = {}) {
    const s = store.state;
    const days = Array.isArray(s.days) ? s.days : [];
    const i = days.findIndex((d) => d && d.date === stop.date);
    const h = header(i >= 0 ? days[i] : { date: stop.date });
    if (h.colour) {
      stub.style.setProperty("--line", h.colour);
      stub.style.setProperty("--line-ink", h.ink);
    }
    const band = el("div", "stub-band");
    // The planner's booking words go when the stop is already held (#185).
    const names = (Array.isArray(s.people) ? s.people : []).map((x) => (x && typeof x.name === "string" ? x.name : "")).filter(Boolean);
    const detail = detailShown(stop, whoseOf(stop, picsOf(), s.me, names), tripNow(s, Date.now()).date);
    if (flight) {
      stub.classList.add("fl-c");
      const name = el("span", "", "航空券");
      name.append(el("i", "", "E-ticket, not a boarding pass"));
      band.append(name);
      if (i >= 0) band.append(el("span", "num", "Day " + (i + 1)));
      // While online check-in is open the row below says it in place of this sentence.
      const ci = checkinRow(stop);
      if (!ci) band.append(el("span", "fl-say", "Your boarding pass is in the airline app after check-in."));
      const sh = el("div", "stub-h");
      const l = el("div", "fl-l");
      l.append(el("div", "stub-t", str(stop.title)));
      if (detail) l.append(el("div", "stub-w", detail));
      sh.append(l);
      const t = flightTime(stop);
      // Live flight status (pick C), only when the load carried facts for this stop; else the box as before.
      const live = flightFacts(stop, s.flights, Date.now());
      if (live && (live.terminal || live.gate)) {
        const g = el("div", "c-gate");
        if (live.terminal) {
          const sp = el("span");
          sp.append(el("i", "", "Terminal"), live.terminal);
          g.append(sp);
        }
        if (live.gate) {
          const sp = el("span");
          sp.append(el("i", "", "Gate"), live.gate);
          g.append(sp);
        }
        l.append(g);
      }
      if (t || (live && live.box)) {
        const box = el("div", "fl-t");
        const b = live && live.box;
        if (b) {
          box.append(el("small", "", b.small));
          if (b.struck) box.append(el("s", "", b.struck));
          box.append(el("b", b.isNew ? "is-new" : b.cut ? "is-cut" : "", b.big));
          if (b.sub) box.append(el("span", "", b.sub));
          if (b.boards) box.append(el("s", "fl-ob", b.boards));
        } else {
          box.append(el("small", "", t.jp + " " + t.en), el("b", "", t.time));
          if (t.sub) box.append(el("span", "", t.sub));
        }
        if (live && live.arr) {
          const a = el("span", "fl-arr");
          a.append("arrives ");
          if (live.arr.struck) a.append(el("s", "", live.arr.struck));
          a.append(live.arr.time + (live.arr.est ? " est." : ""));
          box.append(a);
        }
        if (live && live.over) box.append(el("span", "c-over" + (live.over.ok ? " is-ok" : ""), live.over.text));
        if (live && live.asOf) box.append(el("span", "fl-asof", live.asOf));
        if (live) {
          const say = el("span", "bk-vh", "Flight status: " + live.say);
          box.append(say);
          for (const c of box.children) if (c !== say) c.setAttribute("aria-hidden", "true");
        }
        sh.append(box);
      }
      const lad = ladderNodes(stop);
      return ci ? [band, ci, sh, ...lad] : [band, sh, ...lad];
    }
    // The band names the stub's own date (#169 B), never a place; the day's line only colours it.
    const dh = stop.date ? dayHead(stop.date, []) : null;
    const name = el("span", "", dh ? dh.jp : "切符");
    if (dh) name.append(el("i", "", dh.en));
    band.append(name);
    if (i >= 0) band.append(el("span", "num", "Day " + (i + 1)));
    const sh = el("div", "stub-h");
    const kind = el("div", "stub-k");
    const kk = el("span", "", kindJp);
    kk.append(el("i", "", kindEn));
    kind.append(kk, el("span", "", /^\d{2}:\d{2}$/.test(stop.time || "") ? stop.time : ""));
    sh.append(kind, el("div", "stub-t", str(stop.title)));
    if (detail) sh.append(el("div", "stub-w", detail));
    return [band, sh];
  }

  // The dim line beside "Put it back" (#169 B): out of the case, then used from 2 hours after the stop's time.
  function topLine(stop) {
    const top = el("div", "oa-top");
    const back = el("button", "", "Close");
    back.type = "button";
    back.dataset.close = "";
    const used = stubUsed(store.state, stop, Date.now());
    top.append(el("span", "", used ? "使用済 Used · " + (stop.date ? dayHead(stop.date, []).en : "") : "手元 Out of the case"), back);
    return top;
  }

  // A ticket still to come, taken out: no picture, so where the real one is
  // (the airline's app, the counter), the booking ref with Copy, and the way
  // to add a picture of it. Text only: the screen is not kept awake.
  function paintLater(stop, later, again) {
    sig = signature();
    forget();
    const w = ELSE[later];
    const ov = el("div", "ov oa");
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", w.kind[1] + ", not in MAT: " + str(stop.title));
    const stub = el("div", "tstub is-later" + (again ? " is-up" : ""));
    const p = el("div", "stub-p");
    const box = el("div", "stub-else");
    const jp = el("i", "", w.jp);
    jp.setAttribute("aria-hidden", "true");
    const ref = str(stop.tkRef);
    // With no reference, nothing points at one below.
    box.append(jp, el("b", "", w.head), el("span", "", !ref && w.sayNoRef ? w.sayNoRef : w.say));
    p.append(box);
    if (ref) {
      const r = el("div", "stub-ref");
      const l = el("span");
      const name = str(stop.tkName);
      const cap = el("small");
      const cj = el("span", "", "予約番号 ");
      cj.setAttribute("aria-hidden", "true");
      cap.append(cj, "Booking ref" + (w.ref ? ", " + w.ref : "") + (name ? " · name " + name : ""));
      l.append(cap, el("b", "", ref));
      const cp = el("button", "", "Copy");
      cp.type = "button";
      cp.dataset.copy = "";
      cp.setAttribute("aria-label", "Copy the booking ref " + ref);
      r.append(l, cp);
      p.append(r);
    }
    appendDetails(p, stop);
    const add = el("button", "stub-add", "＋ Add screenshot");
    add.type = "button";
    add.dataset.add = "";
    p.append(add);
    const foot = el("div", "stub-foot");
    foot.append(keptLine(null, true), el("span", "", "当日限り有効"));
    const head = stopHead(stop, stub, w.kind[0], w.kind[1]);
    // A flight marked Boarding pass with no picture yet: the same check-in row, under the band.
    const ci = stop.tkLater === "boarding" ? checkinRow(stop) : null;
    if (ci) head.splice(1, 0, ci);
    // The cut-off ladder under the head and the allowance after the details, for a flight with a Bags row.
    if (stop.tkLater === "boarding") head.push(...ladderNodes(stop));
    const bl = stop.tkLater === "boarding" ? bagBlock(stop, store.state.me) : [];
    stub.append(...head, p, ...(bl.length ? bl : [el("div", "stub-perf")]), foot);
    const fl = frameLines(stop.id);
    ov.append(topLine(stop), stub);
    if (fl) ov.append(fl);
    host.replaceChildren(ov);
    groupKey = null;
  }

  // Copy on a ticket still to come: "Copied ✓" for 2 s.
  let copiedTimer = null;
  async function copyRef(b) {
    const stop = stopOf();
    const ref = stop ? str(stop.tkRef) : "";
    if (!ref || !(await copyText(ref))) return;
    b.textContent = "Copied ✓";
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      if (b.isConnected) b.textContent = "Copy";
    }, 2000);
  }

  // The trip's dates, short: "Dec 10 – 20", "Dec 30 – Jan 2".
  function tripDates() {
    const t = store.state.trip || {};
    const eve = (store.state.eves || []).find((d) => d && typeof d.date === "string");
    const from = eve ? eve.date : t.start;
    if (typeof from !== "string" || typeof t.end !== "string" || !from || !t.end) return "";
    const md = (d) => dayHead(d, []).en.split(" ").slice(1); // ["Dec", "10"]
    const [m1, d1] = md(from);
    const [m2, d2] = md(t.end);
    return m1 + " " + d1 + " – " + (m1 === m2 ? d2 : m2 + " " + d2);
  }

  // Another person's code in view (#142, the owner's pick A): the stub's top
  // band turns vermilion and reads ARON’S CODE, 他人の券 Not yours on the
  // right (a name over 10 letters alone, with "’s code, not yours" on the
  // right). On this phone's own code, or the code for everyone, the band's
  // own children go back as the stub drew them. A flight's sentence (#140)
  // stays under it. who: the person whose page is in view ("" for everyone).
  const bandKept = new WeakMap();
  function whoseBand(ov, who) {
    const stub = ov.querySelector(".tstub");
    const band = stub && stub.querySelector(".stub-band");
    if (!band) return;
    if (!bandKept.has(band)) bandKept.set(band, [...band.children]);
    const own = bandKept.get(band);
    const other = typeof who === "string" && who !== "" && !sameName(who, store.state.me);
    stub.classList.toggle("ot-a", other);
    if (!other) {
      band.replaceChildren(...own);
      return;
    }
    const long = [...who].length > 10;
    const not = el("span", "ot-not");
    const jp = el("i", "", "他人の券");
    jp.setAttribute("aria-hidden", "true");
    not.append(jp, long ? "’s code, not yours" : "Not yours");
    band.replaceChildren(el("span", "", who.toUpperCase() + (long ? "" : "’S CODE")), not, ...own.filter((c) => c.classList.contains("fl-say")));
  }

  // The per-person pages follow the swipe: the seals light, the facts follow,
  // the band says whose (#142).
  function swipeSeals(ov, b, again, onPage = () => {}) {
    const pp = ov.querySelector("[data-pp]");
    // One person's code alone has no seals: the band says whose all the same.
    if (pp && b.order && b.order.length === 1) whoseBand(ov, b.order[0]);
    if (pp && b.order && b.order.length > 1) {
      const seals = [...ov.querySelectorAll(".who3 button")];
      const at = (n) => {
        seals.forEach((x, j) => x.firstElementChild.classList.toggle("is-on", j === n));
        groupKey = b.order[n];
        whoseBand(ov, groupKey);
        onPage(n);
      };
      seals.forEach((x, n) => x.addEventListener("click", () => {
        pp.scrollTo({ left: n * pp.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        at(n);
      }));
      pp.addEventListener("scroll", () => {
        const n = Math.max(0, Math.min(seals.length - 1, Math.round(pp.scrollLeft / Math.max(1, pp.clientWidth))));
        if (b.order[n] !== groupKey) at(n);
      }, { passive: true });
      const keepAt = again && groupKey !== null ? b.order.indexOf(groupKey) : 0;
      groupKey = b.order[0];
      whoseBand(ov, groupKey);
      if (keepAt > 0) {
        requestAnimationFrame(() => {
          // Drawn again meanwhile (a new open back on your own code): this frame is the old stub's.
          if (!pp.isConnected) return;
          pp.scrollLeft = keepAt * pp.clientWidth;
          at(keepAt);
        });
      }
    } else groupKey = null;
  }

  // A paper for the whole trip, taken out: its pictures by person on an indigo band.
  const PAPER_KIND = { insurance: ["保険", "Insurance"], esim: ["通信", "eSIM"], pass: ["周遊券", "Rail pass"], passport: ["旅券", "Passport copy"], other: ["書類", "Document"] };
  function paintPaper(again) {
    const paper = paperOf();
    const pics = picsOf();
    if (!paper || !pics.length) {
      close(false);
      return;
    }
    sig = signature();
    forget();
    const s = store.state;
    const people = (s.people || []).map((p) => p.name);
    const k = ticketKinds(pics, keep.have);
    const kind = PAPER_KIND[paper.kind] || PAPER_KIND.other;
    const ov = el("div", "ov oa");
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Document: " + str(paper.title));
    const top = el("div", "oa-top");
    const back = el("button", "", "Close");
    back.type = "button";
    back.dataset.close = "";
    top.append(el("span", "", "書類 Document · whole trip"), back);
    const was = again ? host.querySelector(".tstub") : null;
    const tearing = was && typeof was.getAnimations === "function" ? was.getAnimations().find((a) => a.animationName === "tear" && a.playState === "running") : null;
    const tearAt = tearing ? tearing.currentTime : null;
    const stub = el("div", "tstub is-doc" + (again && tearAt === null ? " is-up" : ""));
    const band = el("div", "stub-band");
    const name = el("span", "", "旅行中");
    name.append(el("i", "", "Whole trip"));
    band.append(name);
    const dates = tripDates();
    if (dates) band.append(el("span", "num", dates));
    const sh = el("div", "stub-h");
    const kk = el("div", "stub-k");
    const kj = el("span", "", kind[0]);
    kj.append(el("i", "", kind[1]));
    kk.append(kj, el("span"));
    sh.append(kk, el("div", "stub-t", str(paper.title)));
    if (str(paper.note)) sh.append(el("div", "stub-w", str(paper.note)));
    const b = body({ tkSeat: "" }, k, people, s.me);
    const foot = el("div", "stub-foot");
    foot.append(keptLine(k.kind, k.list.every((t) => keep.have(t.id))), el("span", "", "旅行中有効"));
    const ed = el("div", "stub-ed");
    const edit = el("button", "", "Edit");
    edit.type = "button";
    edit.dataset.editPaper = "";
    ed.append(edit);
    stub.append(band, sh, b.node, el("div", "stub-perf"), foot, ed);
    const wl = el("span", "oa-x", "Screen stays on while the document is up.");
    wl.hidden = !locked;
    ov.append(top, stub, wl);
    host.replaceChildren(ov);
    if (tearAt !== null) for (const a of stub.getAnimations()) if (a.animationName === "tear") a.currentTime = tearAt;
    swipeSeals(ov, b, again);
  }

  // A stop's ride card (js/ride.js), or null: never a flight's.
  function rideOf(stop, pics) {
    if (isFlightStub(stop, pics)) return null;
    const s = store.state;
    return rideCard(stop, s.stops || [], s.me, (s.people || []).map((p) => (p && typeof p.name === "string" ? p.name : "")).filter(Boolean));
  }

  // A ride, taken out: its card, drawn in type; no tear (no new motion).
  function paintRide(stop, card, pics) {
    sig = signature();
    forget();
    const ov = el("div", "ov oa");
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Ticket: " + (card.en || card.board));
    const face = rideFace(card, { tkSeat: str(stop.tkSeat), email: pics.length ? { count: pics.length } : null });
    const wl = el("span", "oa-x", "Screen stays on while the ticket is up.");
    wl.hidden = !locked;
    ov.append(...withLines(stop.id, topLine(stop), face, wl));
    const zoomed = rideZoom;
    host.replaceChildren(ov);
    groupKey = null;
    const pic = zoomed ? pics.find((t) => t.id === zoomed) : null;
    if (pic) zoomPic(pic, false);
    else rideZoom = null;
  }
  // Its booking email: this phone's own picture first (openOrder).
  function rideEmail() {
    const s = store.state;
    const first = openOrder(picsOf(), s.me, (s.people || []).map((p) => (p && p.name) || ""), keep.have)[0];
    if (first) zoomPic(first);
  }

  // Draws the stub. again: a redraw of the one up (no tear, the page in view kept).
  function paint(again = false) {
    nums = pictureNumbers(store.state.tickets, keep.have);
    if (mode === "stay") {
      paintStay();
      return;
    }
    if (mode === "paper") {
      paintPaper(again);
      return;
    }
    const s = store.state;
    const stop = stopOf();
    if (!stop) {
      close(false);
      return;
    }
    // Ticket pictures only: a stop with none (a booking) is the booking sheet's;
    // one whose real ticket is still to come says where it is (paintLater).
    const pics = picsOf();
    const card = rideOf(stop, pics);
    if (!pics.length) {
      const mark = ticketMark(stop, s.tickets, keep.have);
      if (mark && mark.later && ELSE[mark.later]) paintLater(stop, mark.later, again);
      else if (card) paintRide(stop, card, pics);
      else close(false);
      return;
    }
    if (card) {
      paintRide(stop, card, pics);
      return;
    }
    sig = signature();
    forget();
    const people = (s.people || []).map((p) => p.name);
    const k = ticketKinds(pics, keep.have);

    const ov = el("div", "ov oa");
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Ticket: " + str(stop.title));
    const top = topLine(stop);

    // A redraw while the stub is still tearing off (its pictures arriving)
    // carries the tear on from where it was, rather than jumping to the end.
    const was = again ? host.querySelector(".tstub") : null;
    const tearing = was && typeof was.getAnimations === "function" ? was.getAnimations().find((a) => a.animationName === "tear" && a.playState === "running") : null;
    const tearAt = tearing ? tearing.currentTime : null;
    const stub = el("div", "tstub" + (again && tearAt === null ? " is-up" : ""));
    const head = stopHead(stop, stub, "切符", k.kind === "pages" ? "E-ticket, " + k.list.length + " pages" : "Ticket", { flight: isFlightStub(stop, pics) });

    const b = body(stop, k, people, s.me);
    const fbox = el("div", "stub-f");
    fbox.dataset.facts = "";
    const f = facts(stop, b.seat);
    if (f) fbox.append(f);
    appendDetails(fbox, stop);
    const foot = el("div", "stub-foot");
    foot.append(keptLine(k.kind, k.list.every((t) => keep.have(t.id))), el("span", "", "当日限り有効"));
    // A flight with a Bags row: the allowance of the person whose page is in view, redrawn as the page changes.
    const whoAt = (n) => (b.order && b.order[n]) || s.me;
    const bw = hasBags(s.bags, stop) && s.viewer !== true ? el("div", "bg-w") : null; // holds the block, redrawn per page
    if (bw) {
      bw.append(...bagBlock(stop, whoAt(0)));
    }
    stub.append(...head, b.node, el("div", "stub-perf"), fbox, ...(bw ? [bw] : []), foot);
    const wl = el("span", "oa-x", "Screen stays on while the stub is up.");
    wl.hidden = !locked;
    ov.append(...withLines(stop.id, top, stub, wl));
    host.replaceChildren(ov);
    if (tearAt !== null) for (const a of stub.getAnimations()) if (a.animationName === "tear") a.currentTime = tearAt;

    // The per-person pages: the seals follow the swipe, the facts follow the page.
    swipeSeals(ov, b, again, (n) => {
      const nf = facts(stop, b.seats[n]);
      fbox.replaceChildren(...(nf ? [nf] : []));
      appendDetails(fbox, stop);
      if (bw) bw.replaceChildren(...bagBlock(stop, whoAt(n)));
    });
  }

  function open(id, from = null, { stay = false, paper = false } = {}) {
    if (typeof id !== "string" || !id) return false;
    mode = paper === true ? "paper" : stay === true ? "stay" : "stop";
    stopId = id;
    opener = from;
    groupKey = null;
    failedNow.clear();
    host.hidden = false;
    paint(false);
    if (!isOpen()) return false;
    root.classList.add("stub-open");
    const back = host.querySelector("[data-close]");
    if (back) back.focus({ preventScroll: true });
    if (!scanless()) wake();
    return true;
  }

  // One picture enlarged on its own (the booking sheet's pages): the zoom layer, nothing behind it.
  async function openPage(id, from = null) {
    const pic = (store.state.tickets || []).find((t) => t && t.id === id && !t.gone);
    if (!pic) return false;
    const blob = await keep.get(id);
    if (!blob || (await sniff(blob)) !== pic.mime || (pic.mime !== "image/jpeg" && pic.mime !== "image/png")) return false;
    close(false);
    mode = "page";
    stopId = id;
    opener = from;
    const url = URL.createObjectURL(blob);
    urls.push(url);
    const box = el("div");
    const img = el("img", "code");
    img.alt = pictureWords(pic, { page: true, num: pictureNumbers(store.state.tickets, keep.have).get(pic.id) || null });
    img.src = url;
    box.append(img);
    host.hidden = false;
    root.classList.add("stub-open");
    zoomIn(box);
    return true;
  }

  function close(restoreFocus = true) {
    if (!isOpen()) return;
    host.hidden = true;
    forget(); // while its images are still in the page: one still loading is let go when it has loaded
    host.replaceChildren();
    sleep();
    locked = false;
    root.classList.remove("stub-open");
    stopId = null;
    mode = "stop";
    sig = "";
    rideZoom = null;
    const back = opener;
    opener = null;
    if (restoreFocus && back && back.isConnected) back.focus({ preventScroll: true });
  }

  // The bottom bar (#nav) lies under the stub (issue #142): a tap where it is
  // puts the stub away and does nothing else; the next tap reaches the bar.
  // Only a pointer's tap (a key's click has no place), and never one on a
  // control of the stub's own drawn there (a seal, Copy, Edit, a code, an
  // enlarged page, Back): what shows on screen does what it says.
  function onBar(ev) {
    if (!ev.detail) return false;
    // The code itself (zoomable or not) and an enlarged page are the stub's own too: a thumb on them is not for the bar.
    if (ev.target instanceof Element && ev.target.closest("button, a, input, [role='button'], .stub-code, .zoom")) return false;
    const nav = root.ownerDocument.getElementById("nav");
    if (!nav || !root.contains(nav)) return false;
    const r = nav.getBoundingClientRect();
    return r.height > 0 && ev.clientX >= r.left && ev.clientX < r.right && ev.clientY >= r.top && ev.clientY < r.bottom;
  }

  host.addEventListener("click", (ev) => {
    if (onBar(ev)) {
      ev.preventDefault();
      close();
      return;
    }
    if (ev.target.closest(".zoom")) {
      // A page enlarged on its own: closing the zoom closes it all.
      if (mode === "page") close();
      else zoomOut();
      return;
    }
    if (ev.target.closest("[data-close]")) {
      close();
      return;
    }
    // A frame's line: Photos on that frame (js/app.js puts the stub away first).
    const frl = ev.target.closest(".oa-fr .r-fr");
    if (frl) {
      onFrame(Number(frl.dataset.frame));
      return;
    }
    // Checked in (#180): this phone's own tick; the row goes and the sentence about the airline's app comes back.
    if (ev.target.closest("#flCheckedIn")) {
      if (checkin) checkin.mark(stopId);
      const back = host.querySelector(".oa-top button");
      if (back) back.focus({ preventScroll: true });
      return;
    }
    const cp = ev.target.closest("[data-copy]");
    if (cp) {
      copyRef(cp);
      return;
    }
    // A ride's change coupon: the next ride's own card, in the same stub.
    const ro = ev.target.closest("[data-ride-open]");
    if (ro) {
      const from = opener;
      open(ro.dataset.rideOpen, from);
      return;
    }
    if (ev.target.closest("[data-ride-email]")) {
      rideEmail();
      return;
    }
    if (ev.target.closest("[data-edit-paper]")) {
      const id = stopId;
      close(false);
      onEditPaper(id);
      return;
    }
    if (ev.target.closest("[data-add]")) {
      const id = stopId;
      close(false);
      onAdd(id);
      return;
    }
    const z = ev.target.closest(".stub-code.can-zoom");
    if (z) {
      zoomIn(z);
      return;
    }
    // The dark around the stub (or the ride card).
    if (!ev.target.closest(".tstub, .rd")) close();
  });
  host.addEventListener("keydown", (ev) => {
    if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches(".stub-code.can-zoom")) {
      ev.preventDefault();
      zoomIn(ev.target);
    }
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || !isOpen() || ev.isComposing) return;
    // Taken here: a sheet under it (the booking sheet) is not closed by the same key.
    ev.preventDefault();
    if (mode === "page" || !zoomOut()) close();
  });
  // The screen kept on follows what is up: a ticket still to come that gains a
  // picture is a ticket now (kept on); a ticket that lost its last one is text (let sleep).
  function followWake() {
    if (!isOpen() || mode === "page") return;
    if (scanless()) {
      sleep();
      locked = false;
      paintWakeLine();
    } else wake();
  }
  const again = () => {
    if (!isOpen()) return;
    // A page enlarged alone: it goes when its picture is removed (on another phone too, review M6).
    if (mode === "page") {
      if (!(store.state.tickets || []).some((t) => t && t.id === stopId && !t.gone)) close();
      return;
    }
    if (signature() !== sig) {
      paint(true);
      followWake();
    }
  };
  store.subscribe(again);
  keep.subscribe(again);
  if (frames && frames.subscribe) frames.subscribe(syncFrames);
  // The trip's clock moves the lines on (from 12:00 becomes until 13:30, a closed window takes its line away).
  setInterval(() => {
    if (isOpen() && document.visibilityState !== "hidden") {
      syncFrames();
      syncLadder();
    }
  }, 15000);
  if (checkin) checkin.subscribe(again);

  // A new open (js/app.js: a return to the app after 30 minutes or more away,
  // the stamp's rule, or on a new trip day; issues #142, #161). stays(stopId):
  // whether a stop's ticket stays up (js/plan.js ticketStays: today, within
  // the hour or under way). Anything else held up (a ticket that is over or
  // not today, a stay's booking, a paper, an enlarged page) is put away. A
  // ticket that stays, left on another person's code, goes back to this
  // phone's own code on the same ticket, or, with none of theirs on it, is put
  // away. One on their own code, or the code for everyone, stays.
  // Returns true while the stub is still up.
  function newOpen(stays = () => false) {
    if (!isOpen()) return false;
    if (mode !== "stop" || !stays(stopId)) {
      close(false);
      return false;
    }
    const pages = [...host.querySelectorAll(".pp-pg")].map((p) => p.dataset.who);
    // The page in view: by the seals, or the only one (one person's code alone has no seals).
    const shown = groupKey !== null ? groupKey : pages.length === 1 ? pages[0] : "";
    const me = store.state.me;
    if (!shown || sameName(shown, me)) return true;
    const mine = pages.find((w) => w && sameName(w, me));
    if (mine === undefined) {
      close(false);
      return false;
    }
    zoomOut();
    groupKey = mine;
    paint(true);
    return true;
  }

  return { open, newOpen, openStay: (id, from = null) => open(id, from, { stay: true }), openPaper: (id, from = null) => open(id, from, { paper: true }), openPage, close, isOpen };
}
