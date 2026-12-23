/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Days screen: a rail of day tickets (js/views/ticket.js), one per trip
// day, swiped with the browser's own scroll snapping; a counter ("Day 3 of
// 11", then "today", "used" or how long until that day) and a row of squares,
// one per day, filled for used days, that jump to a day.
//
// mountDays(root, store, { clock, where, onStop, onAddStop, onStay, onAllDays })
//   -> { goDay(index, smooth), day() }  (goDay is a jump that names the day)
// - clock: the trip's clock (js/clock.js). Every "now" here comes from
//   clock.now(), never Date.now(), and is judged in the trip's time zone.
// - where: the phone's position (js/where.js), or null. While its choice is
//   unset (an older Not now reads as unset), today's next stop prints
//   "現在地 From here? Turn on" (.r-hereoff, Q4 C): a tap asks the phone, and
//   nothing declines; it stays until Location is on. Never shown while the
//   phone has no signal (the store's online false). Location Off in You
//   stays off: never asked again.
// - onHotel(key): the strip's hotel key was tapped (the compass on tonight's
//   stay, js/app.js openCompass). onMoney(): the strip's 全日程 終了 was
//   tapped while something is left to settle.
// - onAllDays(): the counter was tapped. onStay(stayId): a ticket's stay row
//   was tapped. onAddStop(date): a ticket's ＋ Add a stop was tapped.
//   onStop(stopId, hint): an open stop's Edit was tapped; hint { at: "ticket" }
//   when it was the empty place of a ticket still to come (.r-tk0).
// - tickets: { mark(stop, state), stayMark(stay, state), subscribe(fn) } (the
//   券 box and Show ticket, and a stay's booking on its 宿泊 line,
//   js/tickets.js), or null; onTicket(stopId, button): Show ticket was tapped;
//   onBooking(stopId, button): an open stop's booking slip (.r-bk) was tapped.
//   onDriver(stopId, button): an open stop's 行先 block (its Japanese for a
//   taxi driver) was tapped.
// - The door (#183 L2 C, js/staywords.js doorNow): on arrival night a slip
//   (.door-slip) stands between the strip and the rail with the stay's code,
//   address, Show to driver (onDoorDriver(stayId, button)) and Map; Hotel card
//   is onStay; Type it in is onDoorEdit(stayId). From 15:00 (sooner after the
//   day's last ticket) to 04:00, or until We're in: this phone's own key
//   mat.doorIn holds the stay it was tapped for. The first-open notice waits
//   while it shows. tickets.have(pictureId) says what is on this phone.
// - frames: { model(), subscribe(fn) } (the Photo Desk's model, js/app.js), or
//   null: today's frame lines on their stops (js/frames.js cardFrames), drawn
//   again when it changes. onFrame(n, button): a line, or the slip's Add photo,
//   was tapped. The frame prompt (.fr-slip, after the door's): frameSlip(f)
//   draws it and frameSlip(null) takes it away, only when js/app.js says so at
//   an open (never decided here); it stays through redraws until Not now
//   (onFrameNo(n), focus to the day counter), a shot of mine on its frame, or
//   its window closing (the 15-second tick). Coming or going it keeps the
//   reader's place. slipFrame() is the frame it shows, or null; doorShown().
// - held(): true while a sheet over Days is in use (the stop sheet): coming
//   back to the screen then does not move the rail (R32) until it closes; a
//   later day than Days was last seen on is kept till then (#162).
// - goDay(index, smooth): a jump that names the day: its ticket into view,
//   back to its top from blank ground, today's next stop on screen. day():
//   the date of the ticket in view.
// It opens on today (js/plan.js openDayIndex).
//
// Redrawing while someone is reading: the store changes on every sync and
// the clock is asked again every 15 seconds while the screen is in use. Only
// a ticket whose drawing changed is touched, and in it only the parts that
// changed (a stop row that is the same is kept as it is), so the stop that
// is open, the row that has focus, a height change under way and the gate
// stamp all survive. The day in view stays in view.
//
// The open stop: today's next stop is open by default. Once a person opens
// or closes a stop by hand, that choice holds (the next stop no longer opens
// itself) until the day in view changes. The first stop open in a visit
// (by itself or by hand) shows the line under its Directions key that says
// Maps starts from where the phone is (.r-why); no other stop does.
//
// The next stop in view: when Days opens and when the rail makes a jump that
// names a day (to today on coming back a later day, the demo starting or
// stopping, a day picked from the list or opened from elsewhere), today's open
// next stop is scrolled into view if it is not all on screen (clear of the
// strip and demo banner at the top and the tab bar at the bottom); on such a
// jump, if the screen is scrolled down past the end of the new ticket (its top
// off screen, blank ground under it), it goes back to the top.
// Moving through the days (a swipe, a square, the arrow keys, a click on a
// neighbouring ticket) keeps the reader's place instead (the owner, 2026-11-28): a
// reader at the end of a day lands at the end of the next one, however long;
// any other place is kept, but no further down than the new day goes, and it
// comes back when a longer day follows. It never goes to the top, and today's
// next stop is not pulled into view. Never on a minute tick, a sync or a
// redraw.

import { keyJp } from "../keyjp.js";
import { openDayIndex, dayState, daysToGo, tripNow, zoneOf, zoneWord, zoneClocks, eveBefore, stopsFor, nextStopId, header, dayTotalYen, stayShownFor, hereLine, nearStops, nightOf, NIGHT_ENDS_MIN, outId, paidAskId, oneAsk, minutesOf, stopMin } from "../plan.js";
import { issuer, dayShort, dayHead } from "../format.js";
import { ticketEl } from "./ticket.js";
import { meetText, hasSpot, spotWords } from "../meet.js";
import { copyText } from "../clip.js";
import { summary as bookSummary, countText } from "../stampbook.js";
import { isPhone, isWide } from "../shape.js";
import { mountBoard } from "./board.js";
import { mountArrival } from "./arrival.js";
import { stripFor } from "../board.js";
import { settleState } from "./slip.js";
import { pinOn } from "./compass.js";
import { doorPaper } from "./staycard.js";
import { doorNow, nightsShort } from "../staywords.js";
import { ownerOf } from "../check.js";
import { transitFor, packFor } from "../bags.js";
import { mealsFor, mealNow } from "../meals.js";
import { cardFrames } from "../frames.js";
import { frameState, shortLine, two } from "../photos.js";

const TICK_MS = 15000;
// While a demo runs, a trip minute passes every half second.
const DEMO_MS = 500;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const list = (v) => (Array.isArray(v) ? v : []);
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// A row's markup as it was drawn (before it was opened or closed), to tell
// whether a redrawn row is the same as the one on screen.
const drawn = new WeakMap();

// A row's markup without the text (and the late colour) of its leave-by
// line, and without its distances (they move as the phone does).
const LEAD = /(<b class="r-lv)(?: is-late)?(">)[^<]*(<\/b>)/;
const DIST = /(<span class="dist">)[^<]*(<\/span>)/g;
// And without its 券 (or 予) line and the words on Show ticket's right (whose
// it is, a picture reaching this phone, a person's picture changed: issue
// #83) and on the booking slip's right (its pages reaching this phone), so a
// row keeps its node, and Show ticket or the slip the focus handed back to it.
// A slip or a key that comes or goes changes the rest: the row is redrawn.
const MARK = /<div class="r-fx tk-mark[^"]*">[\s\S]*?<\/div>/;
const TKI = /(<button class="r-tk"[^>]*>[\s\S]*?<i>)[^<]*(<\/i>)/;
const BKI = /(<button class="r-bk"[^>]*>[\s\S]*?<i>)[^<]*(<\/i>)/;
const withoutLead = (html) => html.replace(LEAD, "$1$2$3").replace(DIST, "$1$2").replace(MARK, "").replace(TKI, "$1$2").replace(BKI, "$1$2");

// Puts the fresh rows into `rows` in order, keeping each old row that is
// drawn the same. A row that differs only in its leave-by line's words (the
// next stop, every minute) or its distances from where you are keeps its
// node, and only those words change, so
// focus, its photo, a height change under way and a screen reader are left
// alone. Only rows that changed otherwise, or moved, are touched.
function patchRows(rows, fresh) {
  const old = new Map();
  for (const r of rows.children) if (r.dataset.id) old.set(r.dataset.id, r);
  const want = [...fresh.children].map((r) => {
    const keep = r.dataset.id ? old.get(r.dataset.id) : null;
    if (!keep) return r;
    const was = drawn.get(keep);
    const now = drawn.get(r);
    if (was === now) return keep;
    const lead = keep.querySelector(".r-lv");
    const next = r.querySelector(".r-lv");
    if (!!lead === !!next && withoutLead(was) === withoutLead(now)) {
      if (lead) {
        lead.textContent = next.textContent;
        if (lead.className !== next.className) lead.className = next.className;
      }
      const mk = keep.querySelector(".tk-mark");
      const nmk = r.querySelector(".tk-mark");
      if (mk && nmk && mk.outerHTML !== nmk.outerHTML) mk.replaceWith(nmk);
      const ti = keep.querySelector(".r-tk i");
      const nti = r.querySelector(".r-tk i");
      if (ti && nti && ti.textContent !== nti.textContent) ti.textContent = nti.textContent;
      const bi = keep.querySelector(".r-bk > i");
      const nbi = r.querySelector(".r-bk > i");
      if (bi && nbi && bi.textContent !== nbi.textContent) bi.textContent = nbi.textContent;
      const from = r.querySelectorAll(".dist");
      keep.querySelectorAll(".dist").forEach((d, i) => {
        if (from[i] && d.textContent !== from[i].textContent) d.textContent = from[i].textContent;
      });
      drawn.set(keep, now);
      return keep;
    }
    return r;
  });
  want.forEach((node, i) => {
    const at = rows.children[i];
    if (at !== node) rows.insertBefore(node, at || null);
  });
  while (rows.children.length > want.length) rows.lastElementChild.remove();
}

// The 前夜 strip: its heading replaced when it changed, its rows patched as
// the ticket's own are.
function patchEve(old, fresh) {
  const h = old.querySelector(".eve-h");
  const nh = fresh.querySelector(".eve-h");
  if (h && nh && h.outerHTML !== nh.outerHTML) h.replaceWith(nh);
  const rows = old.querySelector(".rows");
  const nr = fresh.querySelector(".rows");
  if (rows && nr) patchRows(rows, nr);
  // The strip's 宿泊 row: replaced when it changed, added when new, gone when gone.
  const st = old.querySelector(":scope > .tk-stay");
  const ns = fresh.querySelector(":scope > .tk-stay");
  if (st && ns) {
    if (st.outerHTML !== ns.outerHTML) st.replaceWith(ns);
  } else if (ns) old.append(ns);
  else if (st) st.remove();
}

// A head that differs only in its two clocks (T1, every minute): only the
// clocks change, as a leave-by line does, so the rest of the head (the gate
// stamp, the stamp line, focus) is left alone. Returns whether it did so.
function onlyClocks(head, fresh) {
  const zs = head.querySelector(":scope > .zs");
  const nz = fresh.querySelector(":scope > .zs");
  if (!zs || !nz) return false;
  const bare = (n) => {
    const c = n.cloneNode(true);
    const z = c.querySelector(":scope > .zs");
    if (z) z.remove();
    return c.outerHTML;
  };
  if (bare(head) !== bare(fresh)) return false;
  if (zs.outerHTML !== nz.outerHTML) zs.replaceWith(nz);
  return true;
}

// Brings the ticket on screen (`old`) in line with a freshly drawn one,
// part by part. Returns the ticket now on screen. The meal line (.ms) is
// handled as a stay row is: replaced when it changed, added when new, gone
// when gone, so an open stop and the scroll place are kept.
function patchTicket(old, fresh) {
  const notMeals = (n) => !n.classList.contains("ms");
  const a = [...old.children].filter(notMeals);
  const b = [...fresh.children].filter(notMeals);
  const sameShape = a.length === b.length && a.every((n, i) => n.className === b[i].className && n.tagName === b[i].tagName);
  if (!sameShape) {
    old.replaceWith(fresh);
    return fresh;
  }
  // The line's colour (--line, --line-ink) is copied through the CSSOM: the
  // page's CSP refuses a style attribute written with setAttribute (#134),
  // which would leave the ticket with no colour at all.
  if (old.style.cssText !== fresh.style.cssText) {
    if (!fresh.style.cssText) old.removeAttribute("style");
    else old.style.cssText = fresh.style.cssText;
  }
  a.forEach((n, i) => {
    if (n.classList.contains("rows")) patchRows(n, b[i]);
    else if (n.classList.contains("eve")) patchEve(n, b[i]);
    else if (n.outerHTML !== b[i].outerHTML && !onlyClocks(n, b[i])) n.replaceWith(b[i]);
  });
  const ms = old.querySelector(":scope > .ms");
  const nms = fresh.querySelector(":scope > .ms");
  if (ms && nms) {
    if (ms.outerHTML !== nms.outerHTML) ms.replaceWith(nms);
  } else if (nms) {
    const perf = old.querySelector(":scope > .tk-perf");
    if (perf) perf.after(nms);
  } else if (ms) ms.remove();
  return old;
}

export function mountDays(root, store, { clock, where = null, storage = null, onHotel = () => {}, onMoney = () => {}, onAllDays = () => {}, onStay = () => {}, onStop = () => {}, onAddStop = () => {}, onStampBook = () => {}, held = () => false, tickets = null, onTicket = () => {}, onBooking = () => {}, onDriver = () => {}, onPaid = () => {}, onDoorDriver = () => {}, onDoorEdit = () => {}, onMeal = () => {}, seal = null, ready = null, frames = null, onFrame = () => {}, onFrameNo = () => {} } = {}) {
  const count = el("button", "bar-t");
  count.type = "button";
  count.id = "dayCount";
  count.setAttribute("aria-haspopup", "dialog"); // it opens All days (#190)
  const todayKey = el("button", "bar-today");
  todayKey.type = "button";
  todayKey.id = "todayKey";
  todayKey.hidden = true;
  todayKey.setAttribute("aria-label", "Today");
  todayKey.append(el("span", "", "Today"));
  const pager = el("div", "pager");
  pager.id = "pager";
  // The stamp book's way in: a small ring and how many stamps this person has.
  // Only while the book has stamps (the Sheet's definitions); see showStamps.
  const stampBtn = el("button", "bar-stamp");
  stampBtn.type = "button";
  stampBtn.id = "stampBtn";
  stampBtn.hidden = true;
  const stampN = el("span", "bar-stamp-n");
  stampBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle class="d" cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="4.2"/></svg>';
  stampBtn.append(stampN);
  const left = el("div", "bar-l");
  left.append(count, todayKey, stampBtn);
  const bar = el("div", "bar");
  bar.append(left, pager);
  // Settings in the corner (look C, Mo 2026-12-11): the person's seal at the top right of the head
  // (js/views/seal.js, made by js/app.js), over the counter's line and the squares' line.
  if (seal) bar.append(seal);
  const rail = el("div", "rail");
  rail.id = "rail";
  // The demo banner: plain ground and text, above the bar, only while a demo
  // runs. Stop is local (the clock forgets the demo), so it works with no signal.
  const demo = el("div", "demo");
  demo.id = "demo";
  const demoText = el("span", "demo-t");
  const demoTime = el("b", "demo-time");
  const demoStop = el("button", "demo-stop", "Stop");
  demoStop.type = "button";
  demoStop.id = "demoStop";
  demo.append(demoText, demoStop);
  demo.hidden = true;
  demoStop.addEventListener("click", () => clock.stop());
  // The strip (js/views/board.js, #98 C, #99 A): between the top line and the
  // rail. Nothing else stands at the top of Days (version 50, 2A): the strip
  // at the very top of the phone (js/views/net.js) says when this phone is
  // not ready, and the trip check is in You.
  const board = mountBoard({ onHotel, onMoney });
  // The arrival board (effect 3B) is laid over the strip on the first open in Japan (js/views/arrival.js); it adds nothing here.
  const arrival = mountArrival(root, { stripEl: board.el });
  // The notice of the first saving (#184 B): between the board and the rail, only while this phone saves
  // its tickets for the first time (js/ready.js slipLine). Words by textContent.
  const slip = el("div", "here-slip");
  slip.setAttribute("role", "status");
  slip.setAttribute("aria-live", "off"); // the count is not read at every step (rdySay says the start and the end)
  slip.hidden = true;
  const slipP = el("p");
  const slipB = el("b", "", "ご案内");
  slipB.setAttribute("aria-hidden", "true");
  slipP.append(slipB, document.createTextNode("Your tickets, seats and door codes are here, saved so they work with no signal."));
  const slipC = el("div", "here-c");
  slip.append(slipP, slipC);
  // The door (#183 L2 C): a slip at the head of Days on arrival night, with the
  // code, the address, Show to driver and Map. When both are due the door is
  // drawn and the notice waits (it is drawn again once the door is put away).
  const door = el("div", "door-slip");
  door.setAttribute("role", "group");
  door.setAttribute("aria-label", "Tonight’s stay: how to get in");
  door.hidden = true;
  let doorId = ""; // the stay the door is drawn for
  let doorSig = "";
  const DOOR_KEY = "mat.doorIn";
  const doorKept = () => {
    try {
      return (storage && storage.getItem(DOOR_KEY)) || "";
    } catch {
      return "";
    }
  };
  const doorWrite = (id) => {
    try {
      if (!storage) return;
      if (id) storage.setItem(DOOR_KEY, id);
      else storage.removeItem(DOOR_KEY);
    } catch {
      // private mode: the slip comes back at the next open; We're in is not kept
    }
  };
  function drawDoor(s, nowMs) {
    // This phone's We're in is kept for the stay it was tapped on; another stay clears it.
    // Never on a look-only link (issue 103): it has no way in to show.
    const d = s.viewer === true ? null : doorNow(s, nowMs, { have: (x) => !!(tickets && tickets.have && tickets.have(x)), doorIn: "" });
    const kept = doorKept();
    const shown = d && kept !== d.stay.id ? d : null;
    if (kept && d && kept !== d.stay.id) doorWrite("");
    const owner = shown ? ownerOf(s) : false;
    const sig = shown ? JSON.stringify([shown, owner]) : "";
    if (sig === doorSig) return;
    doorSig = sig;
    doorId = shown ? shown.stay.id : "";
    door.hidden = !shown;
    if (!shown) {
      door.replaceChildren();
    } else {
      const head = el("div", "door-h");
      const lead = el("span");
      const jp = el("b", "", "宿泊");
      jp.setAttribute("aria-hidden", "true");
      lead.append(jp, "Tonight");
      const nm = typeof shown.stay.name === "string" && shown.stay.name.trim() ? shown.stay.name.trim() : typeof shown.stay.nameJp === "string" ? shown.stay.nameJp.trim() : "";
      head.append(lead, el("strong", "", nm));
      const nights = nightsShort(shown.night);
      if (nights) head.append(el("i", "", nights));
      door.replaceChildren(head, doorPaper(shown.stay, shown.entry, owner));
    }
    drawSlip();
  }
  door.addEventListener("click", (ev) => {
    if (!doorId) return;
    const t = ev.target;
    if (t.closest(".door-in")) {
      doorWrite(doorId);
      drawDoor(store.state, clock.now());
    } else if (t.closest(".door-card")) onStay(doorId, t.closest(".door-card"));
    else if (t.closest(".door-k1")) onDoorDriver(doorId, t.closest(".door-k1"));
    else if (t.closest(".en-type")) onDoorEdit(doorId);
  });
  let slipSig = "";
  function drawSlip() {
    const line = ready ? ready.slip() : null;
    const sig = (line ? JSON.stringify(line) : "") + (doorSig ? "|door" : "");
    if (sig === slipSig) return;
    slipSig = sig;
    slip.hidden = !line || !!doorSig;
    if (!line) return;
    const a = el("span");
    const box = el("i", "box", line.jp);
    box.setAttribute("aria-hidden", "true");
    if (line.jp) a.append(box);
    a.append(document.createTextNode(line.text));
    const parts = [a];
    if (line.right) parts.push(el("span", "", line.right));
    if (line.pct !== null) {
      const scale = el("em");
      scale.setAttribute("aria-hidden", "true");
      scale.style.setProperty("--at", line.pct + "%");
      parts.push(scale);
    }
    slipC.replaceChildren(...parts);
  }
  // The frame prompt (frame-on-cards 3): one slip after the door's, only when js/app.js says so at an
  // open (frameSlip below); never decided here. Kept across redraws; it goes on Not now, when a shot of
  // mine lands on its frame or its window closes (the 15-second tick), or with the trip.
  const fr = el("div", "fr-slip");
  fr.setAttribute("role", "region");
  fr.hidden = true;
  let frN = null; // the frame the slip is drawn for
  let frSig = "";
  const deskModel = () => {
    try {
      const m = frames ? frames.model() : null;
      return m && m.on === true ? m : null;
    } catch {
      return null;
    }
  };
  // A frame's tip as a sentence: a capital first letter and a full stop.
  const sentence = (t) => {
    const v = typeof t === "string" ? t.trim() : "";
    if (!v) return "";
    const s1 = v.charAt(0).toUpperCase() + v.slice(1);
    return /[.!?。]$/.test(s1) ? s1 : s1 + ".";
  };
  // Inserting or taking out the slip never moves what the reader is looking at: when the view is
  // scrolled, it moves by what the rail moved (a browser that anchors the scroll itself moves nothing).
  function keepRail(change) {
    const scrolled = root.scrollTop > 0;
    const was = rail.getBoundingClientRect().top;
    change();
    const by = rail.getBoundingClientRect().top - was;
    if (scrolled && by) root.scrollTop += by;
  }
  function frameSlip(f) {
    const m = f ? deskModel() : null;
    const total = m ? m.frames.length : 0;
    const sig = f && m ? JSON.stringify([f.n, f.line, f.to, f.tip, f.daily === true, total]) : "";
    if (sig === frSig) return;
    keepRail(() => {
      frSig = sig;
      frN = sig ? f.n : null;
      fr.hidden = !sig;
      if (!sig) {
        fr.replaceChildren();
        fr.removeAttribute("aria-label");
        return;
      }
      const nn = two(f.n);
      fr.setAttribute("aria-label", "Photo frame " + nn);
      const band = el("div", "fr-band");
      band.append(el("span", "", "FRAME " + nn + " OF " + total), el("span", "", "UNTIL " + String(f.to || "").trim()));
      const b = el("div", "fr-b");
      const h = el("p", "fr-h");
      if (f.daily === true) {
        const chip = el("i", "fr-chip", "毎日");
        chip.setAttribute("aria-hidden", "true");
        h.append(chip);
      }
      h.append(shortLine(f.line));
      b.append(h);
      const tip = sentence(f.tip);
      if (tip) b.append(el("p", "fr-s", tip));
      const keys = el("div", "fr-keys");
      const add = el("button", "k shu fr-add", "Add photo");
      add.type = "button";
      const no = el("button", "k line fr-no", "Not now");
      no.type = "button";
      keys.append(add, no);
      b.append(keys);
      fr.replaceChildren(band, b);
    });
  }
  // The 15-second tick and the desk's changes: the slip goes when its window has closed or a shot of mine is on it.
  function checkSlip() {
    if (frN === null) return;
    const m = deskModel();
    const f = m ? m.frames.find((x) => x && x.n === frN) : null;
    const s = store.state;
    const ok = f && s.status === "ready" && s.trip && s.viewer !== true && frameState(f, tripNow(s, clock.now())) === "open" &&
      !m.photos.some((p) => p && p.frame === frN && p.by === m.me && p.state !== "refused");
    if (!ok) frameSlip(null);
  }
  fr.addEventListener("click", (ev) => {
    if (frN === null) return;
    const n = frN;
    const add = ev.target.closest(".fr-add");
    if (add) {
      onFrame(n, add);
      return;
    }
    if (ev.target.closest(".fr-no")) {
      onFrameNo(n);
      frameSlip(null);
      count.focus({ preventScroll: true });
    }
  });
  root.replaceChildren(demo, bar, board.el, door, fr, slip, rail);
  if (ready) ready.subscribe(drawSlip);
  drawSlip();

  let dates = []; // the dates of the drawn tickets, in order
  let states = []; // each one's dayState
  let ahead = []; // before the trip: days until each one, else 0
  const sigs = new Map(); // date -> what its ticket was drawn from
  let cur = -1; // the index of the day in view
  let opened = false; // has it been put on today yet
  let seen = null; // { date, minutes } in the trip's zone when last drawn
  let autoId = null; // today's next stop: open unless a person chose
  let chosen = false; // a person has opened or closed a stop by hand
  let openId = null; // the stop they left open, or null
  let whyId = null; // the first stop open in this visit: it carries the directions line

  const step = () => {
    const pg = rail.firstElementChild;
    if (!pg) return 1;
    const gap = parseFloat(getComputedStyle(rail).columnGap) || 0;
    return pg.offsetWidth + gap || 1;
  };
  const clamp = (i) => Math.max(0, Math.min(dates.length - 1, i));

  // Where an element is in the Days view's own scrolled content (transforms,
  // such as a ticket's tilt, are left out).
  function offsetIn(n) {
    let y = 0;
    while (n && n !== root) {
      y += n.offsetTop;
      n = n.offsetParent;
    }
    return y;
  }

  // The part of the Days view a row can be read in, in the same terms: below
  // the status bar and no-signal strip (the view's top padding) and the demo
  // banner, above the tab bar and the next ticket's slot (js/views/nextticket.js).
  function readable() {
    const pad = parseFloat(getComputedStyle(root).paddingTop) || 0;
    const banner = demo.hidden ? 0 : demo.offsetHeight;
    const nav = document.getElementById("nav");
    const box = root.getBoundingClientRect();
    // Held sideways the bar is a rail beside the view, not over its foot.
    const bar = nav && nav.offsetHeight ? nav.getBoundingClientRect() : null;
    const slot = document.getElementById("nextTicket");
    const st = slot && !slot.hidden && slot.offsetHeight ? slot.getBoundingClientRect() : null;
    const over = (r) => (r && r.left < box.right && r.right > box.left ? Math.max(0, box.bottom - r.top) : 0);
    const under = Math.max(over(bar), over(st));
    const top = root.scrollTop + pad + banner + 8;
    return { top, bottom: Math.max(top, root.scrollTop + root.clientHeight - under - 8) };
  }

  // Today's open next stop, all of it on screen if it is not (its full open
  // height, even while it is still sliding open).
  function revealNext() {
    if (cur < 0 || !autoId || (chosen && openId !== autoId)) return;
    const pg = rail.children[cur];
    const r = pg ? pg.querySelector('.r[data-id="' + CSS.escape(autoId) + '"]') : null;
    if (!r) return;
    const inner = r.querySelector(".r-more > div");
    const y = offsetIn(r);
    const h = r.offsetHeight + (inner ? Math.max(0, inner.scrollHeight - inner.clientHeight) : 0);
    const w = readable();
    let by = 0;
    if (y + h > w.bottom) by = y + h - w.bottom;
    if (y - by < w.top) by = y - w.top;
    if (by) root.scrollTop += by;
  }

  // Scrolled down past the end of the ticket in view (blank ground below
  // it, its top off screen above): back to the top, so the ticket shows.
  function unblank() {
    const pg = rail.children[cur];
    const tk = pg ? pg.firstElementChild : null;
    if (!tk) return;
    const w = readable();
    const top = offsetIn(tk);
    if (w.top > top && w.bottom > top + tk.offsetHeight) root.scrollTop = 0;
  }

  // How far down the view goes on the day in view: its end as far from the
  // bottom edge as the tallest day's (which sets how far the view scrolls;
  // under a shorter day is blank ground).
  function most(i = cur) {
    const pg = rail.children[i];
    if (!pg) return 0;
    const pad = parseFloat(getComputedStyle(rail).paddingBottom) || 0;
    const under = Math.max(0, rail.getBoundingClientRect().bottom - pad - pg.getBoundingClientRect().bottom);
    return Math.max(0, root.scrollHeight - root.clientHeight - under);
  }

  // The reader's place, from the view's own scrolls: how far down they chose
  // to be, and whether that was the end of the day (of a day that scrolls).
  // The view's moves made by keepPlace below are not theirs, so a short day
  // passed through does not lose the place.
  let want = 0;
  let atEnd = false;
  let steer = null; // where keepPlace is moving the view, until it stops
  let steerTimer = null;
  let recheck = false; // a move through the days: measure again once rows have slid
  // Where a jump that names a day (or a reveal after it) last put the view;
  // null once the reader has scrolled away from it. Only while the view
  // still stands there may something arriving later (the slot, the strip)
  // bring the next stop clear: the reader's place is theirs (v48).
  let placedAt = null;
  function noteReader(i = cur) {
    if (placedAt !== null && Math.abs(root.scrollTop - placedAt) > 1) placedAt = null;
    want = root.scrollTop;
    const m = most(i);
    atEnd = m > 0 && want >= m - 2;
    recheck = false;
  }
  // keepPlace's move has stopped. Left short of where it was going (the
  // reader took the view over), where it stopped is their place.
  function steered() {
    clearTimeout(steerTimer);
    const to = steer;
    steer = null;
    if (to !== null && Math.abs(root.scrollTop - to) > 1) noteReader();
  }
  root.addEventListener("scroll", () => {
    if (steer === null) return noteReader();
    // Without scrollend (older iPhone Safari), still a moment after the last scroll.
    clearTimeout(steerTimer);
    steerTimer = setTimeout(steered, 200);
  }, { passive: true });
  root.addEventListener("scrollend", () => {
    if (steer !== null) steered();
  });

  // Moving through the days: at the end of a day, to the end of this one;
  // otherwise back to the reader's place, no further down than this day goes.
  // smooth: it glides there (alongside the rail's own glide), never a jump.
  function keepPlace(smooth) {
    if (!rail.children[cur]) return;
    const m = most();
    const to = atEnd ? m : Math.min(want, m);
    if (Math.abs(root.scrollTop - to) <= 1) return;
    if (steer !== null && Math.abs(steer - to) <= 1) return; // already gliding there
    steer = to;
    root.scrollTo({ top: to, behavior: smooth && !calm() ? "smooth" : "auto" });
  }

  // The day in view is settled. named: a jump that names a day (it goes to
  // that day's top or today's next stop); otherwise a move through the days
  // (a swipe at rest, a square, an arrow key), which keeps the reader's place.
  let settledOn = -1;
  function settle(named, smooth) {
    settledOn = cur;
    recheck = !named;
    if (named) {
      unblank();
      revealNext();
      // Where the jump left the view is the reader's place on this day, even
      // when it did not have to move.
      noteReader();
      placedAt = root.scrollTop;
    } else keepPlace(smooth);
  }

  // A jump to a day: named (the default) for one that names it, false for a
  // move through the days.
  let aim = null; // the day a smooth jump is gliding to, until the strip comes to rest
  function jump(index, smooth = false, named = true) {
    if (!dates.length) return;
    const was = cur;
    const moves = clamp(index) !== cur;
    // A second tap on the day already being glided to (a double-click, an
    // arrow at the first or last day) leaves that glide alone: a scroll
    // issued again to where the rail already stands sends no scrollend, and
    // only that rest ends the glide's protection.
    const again = !moves && smooth && aim === cur;
    if (again) showDay();
    else goDay(index, smooth);
    // A scroll the view has made but not yet told of (its event comes with
    // the next frame) is the reader's place, on the day it was made on. Read
    // only now: reading the view's layout before the squares change makes
    // the current one fade in when the app opens.
    if (was >= 0 && steer === null && Math.abs(root.scrollTop - want) > 1) noteReader(was);
    // The repeat keeps the glide's protection only while the rail is still
    // off that day; once it is there, the protection ends as for any tap.
    aim = moves && smooth && !calm() ? cur : again && offDay() ? aim : null;
    settle(named, smooth);
    // The rail does not move (the day's own square, an arrow at either end):
    // no rest will come to end the re-measure, so none is started.
    if (!moves && !again) recheck = false;
  }

  // 伝言: copy a stop's meeting details and pin a note showing exactly what went.
  const msgTimers = new WeakMap();
  async function copyMeeting(r, key) {
    const s = store.state;
    const stop = list(s.stops).find((x) => x && x.id === r.dataset.id);
    if (!stop) return;
    const day = list(s.eves).concat(list(s.days)).find((d) => d && d.date === stop.date) || null;
    const text = meetText(stop, day, s.trip);
    const hadFocus = document.activeElement === key;
    const ok = await copyText(text);
    if (!r.isConnected || !key.isConnected) return;
    const btns = key.closest(".r-btns");
    // The note stands after the keys, and after the caption that belongs to Directions.
    const anchor = btns.nextElementSibling && btns.nextElementSibling.classList.contains("r-why") ? btns.nextElementSibling : btns;
    let note = r.querySelector(".r-memo");
    if (!note) {
      note = el("div", "r-memo");
      note.setAttribute("role", "status");
      const head = el("div", "r-memo-h");
      const lead = el("span");
      const jp = el("i", "", "伝言");
      jp.setAttribute("aria-hidden", "true");
      lead.append(jp, el("span", "r-memo-t"));
      const tick = el("b", "", "✓");
      tick.setAttribute("aria-hidden", "true");
      head.append(lead, tick);
      note.append(head, el("pre"), el("small", "", "Only the name, time and place. No link, ticket or booking number."));
      anchor.after(note);
    }
    note.querySelector("pre").textContent = text;
    // A screen reader announces a live region that changes, so it is emptied
    // and filled again on the next frame, on every tap.
    const say = note.querySelector(".r-memo-t");
    say.textContent = "";
    const words = ok ? "Copied. Paste it in your chat" : "Couldn’t copy. Press and hold the text to copy it";
    requestAnimationFrame(() => { say.textContent = words; });
    note.classList.toggle("is-failed", !ok);
    note.querySelector(".r-memo-h b").hidden = !ok;
    clearTimeout(msgTimers.get(key));
    const rest = () => {
      if (!key.isConnected) return;
      key.classList.remove("is-done");
      key.replaceChildren(keyJp("伝言"), "Copy meeting details");
    };
    if (ok) {
      key.classList.add("is-done");
      key.textContent = "Copied ✓";
      msgTimers.set(key, setTimeout(rest, 4000));
    } else {
      rest();
    }
    // The fallback copy takes focus with it: back on the key.
    if (hadFocus && (document.activeElement === document.body || !document.activeElement)) key.focus({ preventScroll: true });
    // Bring the note into view above the slot and the bar, as goStop does.
    const w = readable();
    const y = offsetIn(note);
    const h = note.offsetHeight;
    let by = 0;
    if (y + h > w.bottom) by = y + h - w.bottom;
    if (y - by < w.top) by = y - w.top;
    if (by) root.scrollTo({ top: root.scrollTop + by, behavior: calm() ? "auto" : "smooth" });
  }

  function applyOpen() {
    const id = chosen ? openId : autoId;
    if (id && !whyId) whyId = id;
    for (const r of rail.querySelectorAll(".r[data-id]")) {
      const on = r.dataset.id === id;
      if (r.classList.contains("is-open") !== on) r.classList.toggle("is-open", on);
      const b = r.querySelector(".r-b");
      if (b) b.setAttribute("aria-expanded", String(on));
      const more = r.querySelector(".r-more");
      if (more) more.inert = !on;
      const why = r.querySelector(".r-why");
      if (why && why.hidden !== (r.dataset.id !== whyId)) why.hidden = r.dataset.id !== whyId;
      if (!on) {
        const memo = r.querySelector(".r-memo");
        if (memo) memo.remove();
      }
    }
  }

  // The day in view changed: a choice made by hand no longer holds.
  function setCur(i) {
    if (i === cur) return;
    cur = i;
    if (chosen) {
      chosen = false;
      openId = null;
      applyOpen();
    }
  }

  // The Today key (Mo, 2026-12-12, look A): only while some day is today and another day is in view.
  // It changes the head's layout, so while the rail is being swiped or glides (follow) it is left as it was
  // and put right when the rail comes to rest: a reflow in the head mid-glide made WebKit's snap re-aim
  // (days e2e, "a glide stopped between two days", 5 of 12 runs).
  function syncKey() {
    const t = states.indexOf("today");
    const away = dates.length > 0 && t >= 0 && t !== cur;
    const hadFocus = document.activeElement === todayKey;
    todayKey.hidden = !away;
    if (away) todayKey.dataset.dir = t < cur ? "back" : "on";
    count.classList.toggle("with-key", away);
    count.classList.toggle("has-word", away && !!(count.querySelector("i")));
    if (!away && hadFocus) count.focus({ preventScroll: true });
  }

  function showDay(holdKey = false) {
    const word = !dates.length ? "" : states[cur] === "today" ? "today" : states[cur] === "used" ? "used" : ahead[cur] === 1 ? "tomorrow" : ahead[cur] > 1 ? "in " + ahead[cur] + " days" : "";
    const parts = [];
    if (dates.length) parts.push(el("span", "bar-n", "Day " + (cur + 1) + " of " + dates.length));
    if (word) parts.push(" ", el("i", "", word));
    if (dates.length) {
      // The boxed 全日程 mark follows the word (#190 B, A). Its words are drawn by css/days.css (.bar-all), so the counter's own text stays "Day 3 of 11 today".
      const mark = el("em", "bar-all");
      mark.setAttribute("aria-hidden", "true");
      parts.push(mark);
    }
    count.replaceChildren(...parts);
    count.hidden = !dates.length;
    if (!holdKey) syncKey();
    rail.querySelectorAll(".pg[data-date]").forEach(page => {
      page.classList.toggle("is-neighbor", page.dataset.date === dates[cur - 1] || page.dataset.date === dates[cur + 1]);
    });
    pager.querySelectorAll(".sq").forEach((b, i) => {
      b.classList.toggle("is-cur", i === cur);
      b.classList.toggle("is-done", states[i] === "used");
      if (i === cur) b.setAttribute("aria-current", "date");
      else b.removeAttribute("aria-current");
    });
  }

  function goDay(index, smooth = false) {
    if (!dates.length) return;
    setCur(clamp(index));
    showDay();
    rail.scrollTo({ left: cur * step(), behavior: smooth && !calm() ? "smooth" : "auto" });
  }

  // The day in view is kept when the strip changes width (crossing into or
  // out of the two panes): the scroll position is in pixels, so it would land
  // on a neighbouring day. A phone turned sideways already keeps its day, so
  // a change from one phone shape to the other is left alone.
  let knownW = 0;
  let knownPhone = isPhone();
  const resizing = () => knownW > 0 && rail.clientWidth !== knownW && !(knownPhone && isPhone());
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(() => {
      const w = rail.clientWidth;
      if (w === knownW) return;
      const was = knownW;
      const wasPhone = knownPhone;
      knownW = w;
      knownPhone = isPhone();
      if (!was || !w || !dates.length || (wasPhone && knownPhone)) return;
      rail.scrollTo({ left: cur * step(), behavior: "auto" });
    }).observe(rail);
  }

  // The day in view follows the rail as it is swiped.
  function follow() {
    const i = clamp(Math.round(rail.scrollLeft / step()));
    if (aim === null && i !== cur) {
      setCur(i);
      showDay(true);
    }
  }
  rail.addEventListener("scroll", () => {
    if (!dates.length || resizing()) return;
    follow();
    // Swiped by a finger, the rail is also at rest once it has stood still
    // (below): a glide stopped part way may never send scrollend.
    if (!("onscrollend" in rail) || touched) {
      clearTimeout(restTimer);
      restTimer = setTimeout(stillRail, 150);
    }
  }, { passive: true });

  // The rail squarely on the day in view: that page's middle at the rail's.
  // The browser's snapping nearly always leaves it so, but on an iPhone a
  // glide stopped part way (a quick swipe catching the last one's glide) can
  // stay where it stopped, between two days (the owner's recording, 2026-11-28).
  function offDay() {
    const pg = rail.children[cur];
    if (!pg || !rail.clientWidth || resizing()) return 0;
    const a = pg.getBoundingClientRect();
    const b = rail.getBoundingClientRect();
    const by = a.left + a.width / 2 - (b.left + b.width / 2);
    return Math.abs(by) > 2 ? by : 0;
  }
  // Left between two days: on to the nearer one. True while it glides there
  // (its own rest follows); a calm one moves at once.
  function toDay() {
    const by = offDay();
    if (!by) return false;
    rail.scrollTo({ left: rail.scrollLeft + by, behavior: calm() ? "auto" : "smooth" });
    return !calm();
  }

  // A swipe has come to rest on another day. Never with a finger on the rail
  // (when it lifts), and never between two days: the rail is put on one
  // first, so the view keeps the reader's place on a day that is in view.
  let restTimer = null;
  const atRest = () => {
    if (touching) {
      restLate = true;
      return;
    }
    if (!dates.length) {
      aim = null;
      return;
    }
    // The day is read from where the rail stands now: a rest timed by
    // stillness can come before the scroll event of the rail's last move
    // (a busy phone), and the day that event names is the nearer one.
    if (!resizing()) follow();
    if (toDay()) return;
    aim = null;
    syncKey();
    if (cur !== settledOn) settle(false, true);
    else if (recheck) keepPlace(true);
    // Rows slide only while the day in view changes: later ones (a minute
    // tick opening the next stop) never move the view.
    recheck = false;
  };
  rail.addEventListener("scrollend", atRest);
  // Without scrollend (older iPhone Safari), or after a finger, the rail is at
  // rest once it has not moved for 150 ms and no finger is on it: a finger
  // held still mid-drag is a peek at the next day, not a move to it.
  let touching = false;
  let touched = false; // a finger has swiped the rail (a mouse or trackpad never sets it)
  let restLate = false;
  function stillRail() {
    if (touching) restLate = true;
    else atRest();
  }
  // A deliberate swipe or horizontal wheel gesture takes control of the rail.
  rail.addEventListener("touchmove", () => { aim = null; }, { passive: true });
  rail.addEventListener("wheel", ev => {
    if (ev.deltaX || ev.shiftKey) aim = null;
  }, { passive: true });
  rail.addEventListener("touchstart", () => (touching = touched = true), { passive: true });
  const lift = (ev) => {
    if (ev && ev.touches && ev.touches.length) return; // another finger is still on it
    touching = false;
    if (!restLate) return;
    restLate = false;
    clearTimeout(restTimer);
    restTimer = setTimeout(stillRail, 150);
  };
  rail.addEventListener("touchend", lift, { passive: true });
  rail.addEventListener("touchcancel", lift, { passive: true });
  // A row that slid open or shut after a move through the days (the day in
  // view changed, so a stop opened by hand closed and today's next opened):
  // the place is measured again on its final height.
  rail.addEventListener("transitionend", (ev) => {
    // Not while the rail is being swiped or stands between two days: its rest measures again.
    if (recheck && ev.propertyName === "grid-template-rows" && settledOn === cur && !touching && !offDay()) keepPlace(true);
  });
  pager.addEventListener("click", (ev) => {
    const b = ev.target.closest(".sq");
    if (b) jump(Number(b.dataset.i), true, false);
  });
  count.addEventListener("click", () => onAllDays());
  todayKey.addEventListener("click", () => { const t = states.indexOf("today"); if (t >= 0) jump(t, true, false); });
  stampBtn.addEventListener("click", () => onStampBook());
  root.addEventListener("keydown", (ev) => {
    if (ev.target.closest("input, textarea, select")) return;
    if ((ev.key === "Enter" || ev.key === " ") && ev.target.classList.contains("r-b")) {
      ev.preventDefault();
      toggle(ev.target.closest(".r"));
      return;
    }
    arrow(ev);
  });
  // The arrow keys move the days.
  function arrow(ev) {
    // Not on a phone: from the day the strip is gliding to, so two quick presses move two days.
    const from = aim === null || isPhone() ? cur : aim;
    if (ev.key === "ArrowRight") jump(from + 1, true, false);
    if (ev.key === "ArrowLeft") jump(from - 1, true, false);
  }
  // On a computer they also work with nothing focused (focus on the page
  // itself), so a person does not have to click into Days first. Never while
  // a field, the register or a sheet is in use, nor while Before covers the
  // ticket's pane.
  document.addEventListener("keydown", (ev) => {
    if (ev.target !== document.body && ev.target !== document.documentElement) return;
    if (!isWide() || ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
    if (!root.classList.contains("is-active")) return;
    const phone = root.closest(".phone");
    if (phone && /(^|\s)[a-z]+-open(\s|$)/.test(phone.className)) return;
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return; // Tab and the rest are the browser's
    ev.preventDefault(); // its own arrow scrolling would move the strip a second time
    arrow(ev);
  });

  // Opening a stop closes the one that was open; tapping the open one closes it.
  function toggle(r) {
    if (!r || !r.dataset.id) return;
    const was = chosen ? openId : autoId;
    chosen = true;
    recheck = false;
    openId = was === r.dataset.id ? null : r.dataset.id;
    applyOpen();
  }
  // A mouse press on a neighboring control must not focus it and scroll
  // the strip before the click has a chance to select its day.
  // The day a jump is gliding to is never a neighbor: while the glide holds
  // aim, cur stays on that day, and this guard keeps it so should cur ever
  // fall back to the day the glide left, where a click on the chosen day's
  // stay row or a stop only selected the day it was already going to (CI
  // 2026-11-27, stay.e2e).
  const neighborPaper = (ev) => {
    const paper = ev.target.closest(".pg.is-neighbor .tk");
    return paper && !(aim !== null && paper.closest(".pg").dataset.date === dates[aim]) ? paper : null;
  };
  rail.addEventListener("pointerdown", (ev) => {
    if (ev.button === 0 && ev.pointerType === "mouse" && neighborPaper(ev)) ev.preventDefault();
  });
  rail.addEventListener("click", (ev) => {
    // Older browsers deliver clicks as MouseEvents, without a pointer type.
    const mouse = ev.detail > 0 && (ev.pointerType ? ev.pointerType === "mouse" : matchMedia("(hover: hover) and (pointer: fine)").matches);
    const paper = mouse && neighborPaper(ev);
    if (paper) {
      ev.preventDefault();
      jump(dates.indexOf(paper.closest(".pg").dataset.date), true, false);
      return;
    }
    if (where && ev.target.closest(".r-hereoff")) {
      where.ask(); // the phone's own question follows; the stop stays as it is
      return;
    }
    if (ev.target.closest(".tk-stampline")) {
      onStampBook();
      return;
    }
    // A meal's box: its slip. Not a stop: the open stop, the next stop and
    // the held place stay as they are. A box with nothing to open does nothing.
    const meal = ev.target.closest(".ms button.ms-c");
    if (meal) {
      const date = meal.closest(".pg").dataset.date;
      const which = meal.dataset.meal;
      const box = () => rail.querySelector('.pg[data-date="' + CSS.escape(date) + '"] .ms .ms-c[data-meal="' + CSS.escape(which) + '"]');
      onMeal(date, which, () => box() || meal);
      return;
    }
    if (ev.target.closest(".ms")) return;
    const stay = ev.target.closest(".tk-stay");
    if (stay) {
      // A look-only link's stay row is plain print (issue 103): nothing opens.
      if (stay.dataset.stay) onStay(stay.dataset.stay, stay);
      return;
    }
    const add = ev.target.closest(".tk-add");
    if (add) {
      onAddStop(add.dataset.date);
      return;
    }
    // 行先 on an open stop: its driver's screen (the row stays open).
    const dst = ev.target.closest(".dst");
    if (dst) {
      const r = dst.closest(".r[data-id]");
      if (r) onDriver(r.dataset.id, dst);
      return;
    }
    // Who paid? under the stop that has just passed: the register, with the stop's name in "what was it?".
    const who = ev.target.closest(".r-who");
    if (who) {
      const r = who.closest(".r[data-id]");
      if (r) onPaid(r.dataset.id);
      return;
    }
    const show = ev.target.closest(".r-tk");
    if (show) {
      const r = show.closest(".r[data-id]");
      if (r) onTicket(r.dataset.id, show);
      return;
    }
    const slip = ev.target.closest(".r-bk");
    if (slip) {
      const r = slip.closest(".r[data-id]");
      if (r) onBooking(r.dataset.id, slip);
      return;
    }
    const tk0 = ev.target.closest(".r-tk0");
    if (tk0) {
      const r = tk0.closest(".r[data-id]");
      if (r) onStop(r.dataset.id, { at: "ticket", coming: true });
      return;
    }
    // A frame's line (写真): Photos on that frame. The row stays as it is.
    const frl = ev.target.closest(".r-fr");
    if (frl) {
      onFrame(Number(frl.dataset.frame), frl);
      return;
    }
    // Lost? on a closed row (#152 C): the stop opens (the note has its place
    // under the keys) and its meeting details are copied as 伝言 copies them.
    const lost = ev.target.closest(".r-lost");
    if (lost) {
      const r = lost.closest(".r[data-id]");
      const key = r && r.querySelector(".r-msg");
      const sh = globalThis.navigator && typeof navigator.share === "function" ? navigator.share.bind(navigator) : null;
      const st = r && list(store.state.stops).find((x) => x && x.id === r.dataset.id);
      if (sh && st) {
        // Straight from the tap: no await before it. A cancelled share says nothing.
        try {
          const p = sh({ text: meetText(st, list(store.state.eves).concat(list(store.state.days)).find((d) => d && d.date === st.date) || null, store.state.trip) });
          if (p && typeof p.catch === "function") p.catch(() => {});
        } catch (e) { /* cancelled or refused: nothing to say */ }
      } else if (key) {
        if (!r.classList.contains("is-open")) toggle(r);
        copyMeeting(r, key);
      }
      return;
    }
    const msg = ev.target.closest(".r-msg");
    if (msg) {
      const r = msg.closest(".r[data-id]");
      if (r) copyMeeting(r, msg);
      return;
    }
    const edit = ev.target.closest(".r-edit");
    if (edit) {
      const r = edit.closest(".r[data-id]");
      if (r) onStop(r.dataset.id);
      return;
    }
    if (ev.target.closest("a, button")) return;
    // A tap or drag on the note (to select its text) leaves the stop open.
    if (ev.target.closest(".r-memo")) return;
    toggle(ev.target.closest(".r[data-id]"));
  });

  function drawPager() {
    pager.replaceChildren(...dates.map((date, i) => {
      const b = el("button", "sq");
      b.type = "button";
      b.dataset.i = String(i);
      b.setAttribute("aria-label", dayShort(date));
      return b;
    }));
  }

  // Where focus is in the rail, to put it back if a redraw took it away.
  function focusSpot() {
    const a = document.activeElement;
    if (!a || !rail.contains(a)) return null;
    const r = a.closest(".r[data-id]");
    // A ticket's own buttons, found again by their day.
    const own = ["tk-stay", "tk-add", "ms-c"].find((c) => a.classList.contains(c));
    const pg = own ? a.closest(".pg") : null;
    return { node: a, id: r ? r.dataset.id : null, cls: a.className, on: pg ? pg.dataset.date : null, own, stay: own === "tk-stay" ? a.dataset.stay : null, meal: own === "ms-c" ? a.dataset.meal : null, inEve: !!a.closest(".eve") };
  }
  function restoreFocus(spot) {
    if (!spot || document.activeElement === spot.node) return;
    let target = spot.node.isConnected ? spot.node : null;
    if (!target && spot.id) {
      const r = rail.querySelector('.r[data-id="' + CSS.escape(spot.id) + '"]');
      target = r && ((spot.cls && r.getElementsByClassName(spot.cls.split(" ")[0])[0]) || r.querySelector(".r-b"));
    }
    if (!target && spot.on) {
      const pg = rail.querySelector('.pg[data-date="' + CSS.escape(spot.on) + '"]');
      // A ticket can hold two stay rows (the strip's and its own): the same one.
      if (pg && spot.stay) target = [...pg.querySelectorAll(".tk-stay")].find((x) => x.dataset.stay === spot.stay && !!x.closest(".eve") === spot.inEve);
      // A meal's box replaced by a redraw: the same meal's box (a button, or nothing to focus).
      if (pg && spot.meal) target = pg.querySelector('.ms button.ms-c[data-meal="' + CSS.escape(spot.meal) + '"]');
      if (!target && pg && !spot.meal) target = pg.querySelector("." + spot.own);
    }
    if (target) target.focus({ preventScroll: true });
  }

  // "Pretending it’s Sat Dec 12, 07:00", the demo's day and trip-zone time.
  function showDemo() {
    const date = clock.demoDay();
    demo.hidden = !date;
    if (!date) return;
    const m = tripNow(store.state, clock.now()).minutes;
    const hhmm = String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
    // The time is kept with the date: it never wraps onto a line alone.
    const head = "Pretending it’s " + dayHead(date, []).en + ", ";
    if (demoText.firstChild && demoText.firstChild.textContent === head && demoTime.textContent === hhmm) return;
    demoTime.textContent = hhmm;
    demoText.replaceChildren(head, demoTime);
  }

  // The stamp button and its count; the date of today's open stamp for the ticket's line.
  function showStamps(s) {
    // The real time (never the demo's), and the Days clock's day at it.
    const real = Date.now();
    const b = bookSummary(s, real, tripNow(s, real).date);
    const on = s.status === "ready" && b.total > 0 && s.viewer !== true;
    stampBtn.hidden = !on;
    bar.classList.toggle("has-stamp", on);
    if (on) {
      const text = countText(b.n, b.total);
      stampN.textContent = b.n + "/" + b.total;
      stampBtn.setAttribute("aria-label", "Stamp book, " + text);
    }
    return on ? b.openToday : "";
  }

  // The trip was taken off this phone (a refused key, Forget this phone: the
  // store says status "nokey"): nothing of it stays in the page. Merely
  // loading or offline is not this: those keep what is drawn.
  function wipe() {
    arrival.cancel();
    frameSlip(null);
    board.clear();
    dates = [];
    states = [];
    ahead = [];
    sigs.clear();
    cur = -1;
    opened = false;
    seen = null;
    autoId = null;
    openId = null;
    chosen = false;
    rail.replaceChildren();
    pager.replaceChildren();
    count.replaceChildren();
    count.hidden = true;
    todayKey.hidden = true;
    stampBtn.hidden = true;
    stampN.textContent = "";
    bar.classList.remove("has-stamp");
    stampBtn.removeAttribute("aria-label");
  }

  function render(s) {
    showDemo();
    drawDoor(s, clock.now());
    if (s.status === "nokey") {
      wipe();
      return;
    }
    const stampToday = showStamps(s);
    const ok = s.status === "ready" && s.trip && s.trip.start && list(s.days).length;
    if (!ok) {
      arrival.cancel();
      board.update(null);
      if (!dates.length) {
        count.hidden = true;
        todayKey.hidden = true;
        rail.replaceChildren();
        pager.replaceChildren();
      }
      return;
    }
    const days = list(s.days).filter((d) => d && typeof d.date === "string" && d.date);
    const tz = s.trip.tz || "Asia/Tokyo";
    const nowMs = clock.now();
    // The Days clock: on a day in its own zone, that place's date and time.
    const now = tripNow(s, nowMs);
    seen = now;
    const toGo = daysToGo({ ...s.trip, tz }, nowMs, now.date);
    const mark = issuer(list(s.people));
    // A row typed into the Sheet by hand may be blank or have no id.
    const stops = list(s.stops).filter((x) => x && typeof x.id === "string" && x.id && typeof x.date === "string");
    const stays = list(s.stays).filter((x) => x && typeof x === "object");
    const expenses = list(s.expenses).filter((x) => x && typeof x === "object");
    const inView = cur >= 0 ? dates[cur] : null;
    const home = zoneOf(s.trip, null);
    // A look-only link (issue 103): never the phone's position, no hotel key, nothing to tap but the rows.
    const viewer = s.viewer === true;
    // Where the phone is, when usable (js/where.js): memory only.
    const here = where && !viewer ? where.current() : null;
    // The settlement is read only after the last day (js/board.js overFor); the pin is this phone's own.
    const strip = stripFor(s, nowMs, { here, pinOf: (id) => pinOn(storage, id), owed: () => settleState(s) });
    if (strip && viewer) strip.key = null;
    board.update(strip);
    const left = rail.scrollLeft;
    const spot = focusSpot();

    const sameDays = days.length === dates.length && days.every((d, i) => d.date === dates[i]);
    if (!sameDays) {
      dates = days.map((d) => d.date);
      sigs.clear();
      rail.replaceChildren(...dates.map((date) => {
        const pg = el("div", "pg");
        pg.dataset.date = date;
        return pg;
      }));
      drawPager();
    }
    states = days.map((d) => dayState(d.date, now.date));
    ahead = days.map((d) => (toGo > 0 ? daysToGo({ start: d.date, tz }, nowMs, now.date) : 0));

    autoId = null;
    // Today's frame lines (frame-on-cards 2), by stop: never on a look-only link.
    const dm = viewer ? null : deskModel();
    const onCards = dm ? cardFrames(dm, now) : {};
    days.forEach((day, i) => {
      const state = states[i];
      // 前夜: the evening before this day.
      const eve = eveBefore(s.eves, day.date);
      const dayStops = stopsFor(stops, day.date);
      const nextId = state === "today" ? nextStopId(dayStops, now.minutes) : null;
      if (nextId) autoId = nextId;
      // The stop the group is out for (#152 C), when it has a place to meet.
      const outStop = state === "today" ? dayStops.find((x) => x.id === outId({ state, minutes: now.minutes, nextId, stops: dayStops })) : null;
      const model = {
        day,
        number: i + 1,
        count: days.length,
        state,
        header: header(day),
        stops: dayStops,
        // Bags sent ahead: on their way today, and to pack tonight (js/bags.js).
        bag: { transit: transitFor(stops, day.date), pack: packFor(stops, day.date) },
        stays,
        total: dayTotalYen(expenses, day.date),
        today: now.date,
        mark,
        // Before 04:00, today's ticket shows last night's stay (R37).
        stay: stayShownFor(stays, day.date, { today: now.date, minutes: now.minutes }),
        nextId,
        out: outStop && hasSpot(outStop) ? outStop.id : null,
        outSpot: outStop && hasSpot(outStop) ? spotWords(outStop) : "",
        // Only today's ticket changes with the minute; only Day 1 counts down.
        minutes: state === "today" ? now.minutes : null,
        toGo: i === 0 ? toGo : 0,
        tripName: s.trip.name,
        // Today's stamp is open and not yet pressed: the ticket says so.
        stampOpen: stampToday === day.date,
      };
      // A look-only link (issue 103): the ticket draws nothing that changes, copies or asks.
      if (viewer) model.viewer = true;
      // The frame lines, only on today's ticket (its stops, or its evening's when that is today).
      if (state === "today" || (eve && dayState(eve.date, now.date) === "today")) {
        const fl = {};
        for (const st of (eve ? stopsFor(stops, eve.date) : []).concat(dayStops)) if (onCards[st.id]) fl[st.id] = onCards[st.id];
        if (Object.keys(fl).length) model.frames = fl;
      }
      // A flight's bags line (the Bags tab): the rows and whose phone this is; never on a look-only link.
      if (!viewer && Array.isArray(s.bags) && s.bags.length) {
        model.bags = s.bags;
        model.me = s.me;
      }
      // The meal line (option B): the day's three meals from the Meals tab, and
      // which is next on today's ticket (moves twice a day at most).
      const meals = viewer ? null : mealsFor(s.meals, day.date);
      if (meals) {
        model.meals = meals;
        model.mealNow = mealNow(state, now.minutes);
      }
      // A day in its own zone (T1 現地時刻): its word, and the two clocks while it is today.
      const zone = zoneOf(s.trip, day);
      model.zone = zone === home ? null : { word: zoneWord(zone), clocks: state === "today" ? zoneClocks(s, nowMs, zone) : null };
      // 前夜: the evening before this day, with its stops, judged by its own day.
      const eveStops = eve ? stopsFor(stops, eve.date) : [];
      if (eveStops.length) {
        const eveState = dayState(eve.date, now.date);
        const eveNext = eveState === "today" ? nextStopId(eveStops, now.minutes) : null;
        if (eveNext) autoId = eveNext;
        model.eve = { date: eve.date, local: zoneOf(s.trip, eve) !== home, stops: eveStops, state: eveState, minutes: eveState === "today" ? now.minutes : null, nextId: eveNext };
        if (eveNext && here) {
          const hl = hereLine(eveStops.find((x) => x.id === eveNext), now.minutes, here);
          if (hl) model.eve.hereNext = hl;
        }
        // That night's stay ends the strip, as every ticket ends with its own (#93).
        const eveStay = stayShownFor(stays, eve.date);
        if (eveStay && typeof eveStay.id === "string" && eveStay.id) {
          model.eve.stay = eveStay;
          // Before 04:00 the day's own last row is this same stay (R37): never twice,
          // unless it really covers both nights.
          const own = stayShownFor(stays, day.date);
          if (model.stay && model.stay.id === eveStay.id && !(own && own.id === eveStay.id)) model.stay = null;
        }
      }
      // Leave by, from where you are: only with a usable position near the next stop.
      if (nextId && here) {
        const hl = hereLine(dayStops.find((x) => x.id === nextId), now.minutes, here);
        if (hl) model.hereNext = hl;
      }
      // A loose day: the open stops' distances and the nearest, order kept.
      if (state === "today" && here) {
        const near = nearStops(dayStops, here);
        if (Object.keys(near).length) model.near = near;
      }
      // The stops with a ticket: the 券 box and Show ticket. None, no key at all.
      if (tickets && !viewer) {
        const tix = {};
        for (const st of model.eve ? eveStops.concat(dayStops) : dayStops) {
          const m = tickets.mark(st, s);
          if (m) tix[st.id] = m;
        }
        if (Object.keys(tix).length) model.tix = tix;
        // The night's stay with a booking: 券 and the key-tag chip on its line,
        // with that ticket's own night (today's, before 04:00, last night's).
        const m = model.stay && tickets.stayMark ? tickets.stayMark(model.stay, s) : null;
        if (m) model.stayTag = { ...m, ...nightOf(model.stay, { today: day.date, minutes: day.date === now.date ? now.minutes : NIGHT_ENDS_MIN }) };
        const em = model.eve && model.eve.stay && tickets.stayMark ? tickets.stayMark(model.eve.stay, s) : null;
        if (em) model.eve.stayTag = { ...em, ...nightOf(model.eve.stay, { today: model.eve.date, minutes: model.eve.state === "today" ? now.minutes : NIGHT_ENDS_MIN }) };
      }
      // Who paid? (#181 C): under the stop that has just passed, on today's page only, for everyone.
      if (state === "today" && !viewer) {
        const live = expenses.filter((x) => x.day === day.date && !x.deleted && typeof x.addedAt === "string");
        const paid = paidAskId(dayStops, now.minutes, nextId, {
          tz: zone,
          held: (st) => !!(model.tix && model.tix[st.id]) || !!st.tkLater,
          rungSince: (ms) => live.some((x) => Date.parse(x.addedAt) > ms),
        });
        const one = oneAsk({ out: model.out, paid, sinceMin: paid ? now.minutes - stopMin(dayStops.find((x) => x.id === paid) || {}) : 0 });
        if (one.paid) model.paidAsk = one.paid;
        if (!one.out && model.out) { model.out = null; model.outSpot = ""; }
      }
      // The next stop says "From here? Turn on" (Q4 C) while Location is unset
      // (or Not now from an older version, read as unset); never with no
      // signal. Off in You and the phone's no take it away.
      const asked = !!where && (where.state() === "unset" || where.state() === "notnow");
      if (!viewer && (nextId || (model.eve && model.eve.nextId)) && where && where.supported() && s.online !== false && asked) model.ask = true;
      // Lost? needs a place to meet and someone to send it to: never on a look-only link.
      if (viewer) {
        model.out = null;
        model.outSpot = "";
      }
      const sig = JSON.stringify(model);
      if (sigs.get(day.date) === sig) return;
      sigs.set(day.date, sig);
      const fresh = ticketEl(model);
      for (const r of fresh.querySelectorAll(".r[data-id]")) drawn.set(r, r.outerHTML);
      const pg = rail.children[i];
      const old = pg.firstElementChild;
      if (old) patchTicket(old, fresh);
      else pg.append(fresh);
    });
    applyOpen();
    restoreFocus(spot);

    if (!opened) {
      opened = true;
      // Put on today while Days is not the screen showing (the app opened on
      // Money, or in the background): Days counts as last seen today, so
      // coming to it on a later day moves the rail on (R32).
      if (!timer) leftOn = now.date;
      jump(openDayIndex({ ...s.trip, tz }, days, nowMs, now.date));
      return;
    }
    // Keep the day in view where it was, without animation.
    const keep = inView ? dates.indexOf(inView) : -1;
    if (!sameDays) goDay(keep >= 0 ? keep : cur);
    // Moved by the redraw: back on the day in view, never on the spot it was
    // read at (that may be part way through a glide, and writing it stops the
    // glide there, between two days, with no snap and no scrollend).
    else if (rail.scrollLeft !== left) goDay(cur);
    else showDay();
  }

  const tzOf = (s) => s.trip.tz || "Asia/Tokyo";
  const tripReady = (s) => s.status === "ready" && s.trip && s.trip.start;

  // Ask the clock again: redraw when the trip zone's minute or day moved on.
  function tick() {
    showDemo();
    if (timer && period() !== running) retime();
    const s = store.state;
    if (!tripReady(s)) return;
    const now = tripNow(s, clock.now());
    if (!seen || now.date !== seen.date || now.minutes !== seen.minutes) render(s);
    checkSlip();
  }

  // The clock is asked only while the app is on screen and Days is the
  // screen showing; at once when either comes back. Coming back on a later
  // trip day than Days was last seen on, the rail moves to today's ticket
  // (R32); it never moves while the screen is being looked at.
  let timer = null;
  // Fast only while a demo runs; at its end of day it stands still.
  const period = () => (clock.demoDay() && !clock.holding() ? DEMO_MS : TICK_MS);
  let running = TICK_MS; // the period the timer was set with
  function retime() {
    if (!timer) return;
    clearInterval(timer);
    running = period();
    timer = setInterval(tick, running);
  }
  let leftOn = null; // the trip-zone date when Days was last on screen
  // Days on screen again: on a later trip day than leftOn, the rail goes to
  // today's ticket. A sheet over Days still in use counts as being looked at
  // (R32): the earlier date is then kept, and this is tried again each time
  // something over the day comes or goes, so closing it glides to today
  // (issue #162: a ticket left up overnight, put back in the morning).
  function catchUp(smooth = false) {
    if (!leftOn || !timer) return;
    const s = store.state;
    if (tripReady(s) && dates.length && held()) return;
    const back = leftOn;
    leftOn = null;
    if (!tripReady(s) || !dates.length) return;
    const nowMs = clock.now();
    const today = tripNow(s, nowMs).date;
    if (today > back) jump(openDayIndex({ ...s.trip, tz: tzOf(s) }, dates.map((date) => ({ date })), nowMs, today), smooth);
  }
  function wake() {
    const live = document.visibilityState !== "hidden" && root.classList.contains("is-active");
    const s = store.state;
    if (live && !timer) {
      running = period();
      timer = setInterval(tick, running);
      tick();
      catchUp();
    } else if (!live && timer) {
      clearInterval(timer);
      timer = null;
      // A date still kept from an earlier day (a sheet was over Days, #162) stays the one to compare with.
      if (!leftOn) leftOn = tripReady(s) ? tripNow(s, clock.now()).date : null;
    }
  }
  document.addEventListener("visibilitychange", wake);
  new MutationObserver(wake).observe(root, { attributes: true, attributeFilter: ["class"] });
  // The stub, the booking sheet, the stop sheet and Edit stay (held()) mark the phone while they are up.
  const heldOn = root.closest(".phone");
  if (heldOn) new MutationObserver(() => catchUp(true)).observe(heldOn, { attributes: true, attributeFilter: ["class"] });
  // The next ticket's slot comes up over the foot of the day (its tickets
  // arrive after the day is drawn): today's next stop is brought clear of it.
  const phoneEl = root.closest(".phone");
  // The strip at the top coming (net-on: since version 50 it also says, on Days, that pictures
  // are missing) pushes the day down by its height: the next stop is brought clear the same way,
  // with or without the slot (with none, the tab bar can still cover its foot).
  // Either only while the view stands where the app last put it, and no glide is under way:
  // never once the reader has scrolled (a phone losing signal in a subway must not move them).
  if (phoneEl) {
    let slotWas = phoneEl.classList.contains("has-slot");
    let netWas = phoneEl.classList.contains("net-on");
    new MutationObserver(() => {
      const on = phoneEl.classList.contains("has-slot");
      const net = phoneEl.classList.contains("net-on");
      const came = (on && !slotWas) || (net && !netWas);
      slotWas = on;
      netWas = net;
      if (!came) return;
      // Never under something standing over the day (any sheet, the stub, the register, the book).
      const covered = !!phoneEl.querySelector(".sheet.is-open") || /(^|\s)[a-z]+-open(\s|$)/.test(phoneEl.className);
      const placed = steer === null && placedAt !== null && Math.abs(root.scrollTop - placedAt) <= 1;
      if (placed && root.classList.contains("is-active") && dates.length && settledOn === cur && !held() && !covered) {
        revealNext();
        placedAt = root.scrollTop;
      }
    }).observe(phoneEl, { attributes: true, attributeFilter: ["class"] });
  }

  render(store.state);
  store.subscribe(render);
  if (where) where.subscribe(() => render(store.state));
  // A picture reaching this phone turns its 券 box solid.
  if (tickets && tickets.subscribe) tickets.subscribe(() => render(store.state));
  // The desk's changes (its index, a shot added): the frame lines are drawn again; the slip may go.
  if (frames && frames.subscribe) frames.subscribe(() => {
    render(store.state);
    checkSlip();
  });
  // Starting or stopping a demo is a deliberate jump: the rail goes to the
  // day the clock now says is today, whatever R32 would otherwise hold.
  let demoWas = clock.demoDay();
  if (clock.subscribe) {
    clock.subscribe(() => {
      const now = clock.demoDay();
      retime();
      render(store.state);
      if (now === demoWas) return;
      demoWas = now;
      const s = store.state;
      if (tripReady(s) && dates.length) {
        const nowMs = clock.now();
        jump(openDayIndex({ ...s.trip, tz: tzOf(s) }, dates.map((date) => ({ date })), nowMs, tripNow(s, nowMs).date));
      }
    });
  }
  wake();

  // A stop found by name (js/find.js): its day, as a jump that names the day,
  // with that stop open (any other closed) and all of it on screen under the
  // strip. The view's place afterwards is the reader's place (v48). False when
  // the stop is not on the plan.
  function goStop(id) {
    const stop = list(store.state.stops).find((x) => x && x.id === id && !x.deleted);
    let index = stop ? dates.indexOf(stop.date) : -1;
    // A stop on the evening before is on the ticket of the day after it.
    if (stop && index < 0) index = dates.findIndex((d) => { const e = eveBefore(store.state.eves, d); return !!e && e.date === stop.date; });
    if (index < 0) return false;
    jump(index, false);
    const pg = rail.children[cur];
    const r = pg ? pg.querySelector('.r[data-id="' + CSS.escape(id) + '"]') : null;
    if (!r) return false;
    if ((chosen ? openId : autoId) !== id) toggle(r);
    else {
      chosen = true;
      openId = id;
      applyOpen();
    }
    const inner = r.querySelector(".r-more > div");
    const y = offsetIn(r);
    const h = r.offsetHeight + (inner ? Math.max(0, inner.scrollHeight - inner.clientHeight) : 0);
    const w = readable();
    let by = 0;
    if (y + h > w.bottom) by = y + h - w.bottom;
    if (y - by < w.top) by = y - w.top;
    if (by) root.scrollTop += by;
    noteReader();
    placedAt = root.scrollTop;
    const b = r.querySelector(".r-b");
    if (b) b.focus({ preventScroll: true });
    return true;
  }

  return {
    goDay: (index, smooth) => jump(index, smooth),
    arrival,
    goStop,
    // The frame prompt: js/app.js draws it (a frame) or takes it away (null), only at an open.
    frameSlip: (f) => frameSlip(f || null),
    slipFrame: () => frN,
    // The door slip is up (arrival night): the frame prompt waits.
    doorShown: () => !door.hidden,
    day: () => (cur >= 0 ? dates[cur] : null),
    // The .tk of day i on the rail, read only (the new-day punch, js/views/punch.js).
    ticketAt: (i) => {
      const tk = rail.children[i] ? rail.children[i].firstElementChild : null;
      return tk && tk.classList.contains("tk") ? tk : null;
    },
  };
}
