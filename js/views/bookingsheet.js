/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The booking sheet (version 50, 1A, the owner's pick on 2026-11-28): a booking is
// not a ticket. Its slip on an open stop (.r-bk, js/views/ticket.js) opens a
// sheet of the reservation pad, the trip check sheet's paper and print: the
// slip with its counterfoil 控 (the time, the title, the facts), the sentence
// for staff, the confirmation's pages (tap one to enlarge it) and whether
// they are on this phone. Never a torn stub; the screen is not kept awake.
//
// mountBookingSheet(phone, store, keep, { onPage, beforeOpen })
//   -> { open(stopId, opener), close(restoreFocus), update(), isOpen() }
// - open(stopId, opener): the stop's booking (js/tickets.js bookingOf). Focus
//   goes to Done; Done, Escape and the scrim close it and give focus back to
//   the opener (found again on Days if a redraw replaced it). #phone has
//   bk-open while it is up (the undo bar moves to the top, a new release waits).
// - The pages: from the keep first, else fetched now with signal, with the
//   stub's own waiting and failed states (js/views/stub.js pictureSlot,
//   missNode, fetchPictures). onPage(ticketId, box): a page was tapped (the
//   stub enlarges it alone, js/views/stub.js openPage).
// - It redraws on a store or keep change that alters what it shows, and
//   closes itself when the stop, or its booking, is gone.
// - beforeOpen(): app.js closes the other sheets.
// Every word is set with textContent.

import { bookingOf, isBooking, distinctPictures, pictureNumbers, byPageThenId, letGoUrls } from "../tickets.js";
import { dayHead } from "../format.js";
import { appendDetails, pictureSlot, fetchPictures, missNode, staffLines } from "./stub.js";

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const str = (v) => (typeof v === "string" ? v.trim() : "");
const pagesWord = (n) => (n === 1 ? "1 page" : n + " pages");

export function mountBookingSheet(phone, store, keep, { onPage = () => {}, beforeOpen = () => {} } = {}) {
  const scrim = el("div", "scrim");
  scrim.id = "bksScrim";
  scrim.hidden = true;
  const sheet = el("div", "sheet ck bks");
  sheet.id = "bks";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "Booking");
  sheet.inert = true;
  const top = el("div", "sheet-top");
  const title = el("span");
  const h = el("i", "ck-h", "予約票");
  h.setAttribute("aria-hidden", "true");
  title.append(h, el("i", "", "Booking"));
  const done = el("button", "", "Done");
  done.type = "button";
  done.id = "bksDone";
  top.append(title, done);
  const body = el("div", "bks-body");
  sheet.append(top, body);
  phone.append(scrim, sheet);

  let stopId = null;
  let opener = null;
  let opened = false;
  let sig = "";
  let urls = [];
  let fetching = false;
  const failedNow = new Set(); // refused this opening: not again until it is opened again

  const online = () => store.state.online !== false;
  const stopOf = () => (store.state.stops || []).find((s) => s && s.id === stopId && !s.deleted) || null;
  const pagesOf = () => distinctPictures((store.state.tickets || []).filter((t) => t && t.stop === stopId && !t.gone && isBooking(t)), keep.have).sort(byPageThenId);
  // A page still loading is let go when it ends (letGoUrls): the sheet redrawn mid-load would cancel it.
  const forget = () => {
    letGoUrls(urls, document.images);
    urls = [];
  };

  function signature() {
    const stop = stopOf();
    return JSON.stringify([
      stop && [stop.title, stop.time, stop.date, stop.tkRef, stop.tkName, stop.tkPeople, stop.tkSeat, stop.tkHow, stop.tkManage],
      pagesOf().map((t) => [t.id, t.page, t.mime, keep.have(t.id)]),
      online(), store.state.hasNetwork,
    ]);
  }

  // Fetches the pages this phone lacks, one at a time, then redraws.
  async function fetchNow() {
    if (fetching) return;
    fetching = true;
    try {
      await fetchPictures(store, keep, pagesOf(), failedNow, () => opened);
    } finally {
      fetching = false;
    }
    if (opened) draw();
  }

  function facts(stop) {
    const rows = [
      ["予約番号", "Booking ref", str(stop.tkRef)],
      ["名義", "Name", str(stop.tkName)],
      ["人数", "People", str(stop.tkPeople)],
      ["座席", "Seat", str(stop.tkSeat)],
    ].filter((r) => r[2]);
    if (!rows.length) return null;
    const dl = el("dl", "bks-f");
    for (const [jp, en, v] of rows) {
      const d = el("div");
      d.append(el("dt", "", jp + " " + en), el("dd", "", v));
      dl.append(d);
    }
    return dl;
  }

  function draw() {
    const stop = stopOf();
    const bk = stop ? bookingOf(stop, store.state.tickets, keep.have) : null;
    if (!stop || !bk) {
      close(false);
      return;
    }
    sig = signature();
    const hadFocus = body.contains(document.activeElement);
    forget();
    const name = str(stop.title) || "Booking";
    sheet.setAttribute("aria-label", "Booking: " + name);
    const time = /^\d{2}:\d{2}$/.test(stop.time || "") ? stop.time : "";

    // The slip and its counterfoil 控.
    const slip = el("div", "bks-slip");
    const stub = el("div", "rv-stub");
    const hk = el("b", "bks-hk", "控");
    hk.setAttribute("aria-hidden", "true");
    stub.append(el("span", "rv-no", time), hk);
    const b = el("div", "bks-b");
    const day = stop.date ? dayHead(stop.date, []).en : "";
    b.append(el("span", "rv-l", [day, time].filter(Boolean).join(" · ")), el("b", "bks-t", name));
    const f = facts(stop);
    if (f) b.append(f);
    appendDetails(b, stop, "bks-f");
    slip.append(stub, b);
    const parts = [slip];

    // The sentence for staff.
    const said = staffLines(stop);
    if (said) {
      const p = el("p", "bks-say");
      const jp = el("b", "", said.jp);
      jp.lang = "ja";
      p.append(jp, el("span", "", said.en));
      parts.push(p);
    }

    // The confirmation's pages.
    const pages = pagesOf();
    if (pages.length) {
      const cap = el("div", "bks-cap", "予約確認書 Confirmation, " + pagesWord(pages.length));
      cap.append(el("span", "", "Tap to enlarge"));
      const grid = el("div", "bks-pages" + (pages.length === 1 ? " is-one" : ""));
      const nums = pictureNumbers(store.state.tickets, keep.have);
      for (const t of pages) {
        grid.append(pictureSlot(t, keep, {
          zoom: true,
          page: true,
          num: nums.get(t.id) || null,
          onUrl: (u) => urls.push(u),
          lack: () => {
            const saving = online() && !failedNow.has(t.id);
            if (saving) fetchNow();
            // The number stands above the pages here, and only when there is one (review M7).
            return missNode(saving, str(stop.tkRef) ? " Until then, show the booking ref above; staff can find it." : "", store.state.hasNetwork === true);
          },
        }));
      }
      parts.push(cap, grid);
    }

    // Whether it works with no signal.
    const kept = el("p", "bks-kept");
    if (!pages.length) kept.append(el("b", "", "文字"), el("span", "", "Text only, always on this phone."));
    else if (pages.every((t) => keep.have(t.id))) kept.append(el("b", "", "保存済"), el("span", "", "On this phone. Works with no signal."));
    else kept.append(el("b", "is-dash", "未保存"), el("span", "", "Not on this phone yet. Needs signal once."));
    parts.push(kept);
    body.replaceChildren(...parts);
    if (hadFocus && opened) done.focus({ preventScroll: true });
  }

  function open(id, from = null) {
    if (typeof id !== "string" || !id) return false;
    beforeOpen();
    stopId = id;
    opener = from;
    failedNow.clear();
    opened = true;
    draw();
    if (!opened) return false;
    sheet.classList.add("is-open");
    sheet.inert = false;
    scrim.hidden = false;
    phone.classList.add("bk-open");
    sheet.scrollTop = 0;
    done.focus({ preventScroll: true });
    return true;
  }

  function close(restoreFocus = true) {
    if (!opened) return;
    opened = false;
    sheet.classList.remove("is-open");
    sheet.inert = true;
    scrim.hidden = true;
    phone.classList.remove("bk-open");
    if (sheet.contains(document.activeElement)) document.activeElement.blur();
    forget();
    body.replaceChildren();
    sig = "";
    const id = stopId;
    stopId = null;
    const was = opener;
    opener = null;
    if (!restoreFocus) return;
    // The slip on Days, found again if a redraw replaced it.
    const back = was && was.isConnected ? was : id ? document.querySelector('#rail .r[data-id="' + CSS.escape(id) + '"] .r-bk') : null;
    if (back && back.getClientRects().length) back.focus({ preventScroll: true });
  }

  const update = () => {
    if (opened && signature() !== sig) draw();
  };

  done.addEventListener("click", () => close());
  scrim.addEventListener("click", () => close());
  body.addEventListener("click", (ev) => {
    const page = ev.target.closest(".stub-code.can-zoom");
    if (page) onPage(page.dataset.id, page);
  });
  body.addEventListener("keydown", (ev) => {
    if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches(".stub-code.can-zoom")) {
      ev.preventDefault();
      onPage(ev.target.dataset.id, ev.target);
    }
  });
  // Escape: not when the enlarged page above it took the key (js/views/stub.js).
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !ev.isComposing && !ev.defaultPrevented && opened) close();
  });
  store.subscribe(update);
  keep.subscribe(update);

  return { open, close, update, isOpen: () => opened };
}
