/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The stamp that comes up when MAT is opened (version 51): stamp zero, the
// book's first stamp and the answer to the owner's roll call, until it is pressed;
// and on the trip, each day's stamp the same way. Which one is due is
// js/stamppop.js (dueStamp); this draws it and presses it.
//
// mountStampPop(phone, store, { now, where, ready, isBusy, quiet, owner, storage })
//   -> { tryOpen(), close(restoreFocus), isOpen(), isPressed(), update() }
// - now(): the real time (the phone's clock). where: the phone's position, for
//   the 現地 chop. ready: { model(), subscribe(fn) }, this phone's line about no
//   signal (the roll call's small line). isBusy(): true while anything else is
//   up (a sheet, the register, the stamp book, the demo, the first-open screens):
//   nothing comes up then, and it is tried again at the next open, not later in
//   this one. owner(): this is the owner's own link (he calls the roll; he is not asked
//   for stamp zero). quiet(due): true when the stamp that is due must stay down
//   at this open (js/stamppop.js popQuiet: at the door, #183); tried again at the next open.
//   onClose(): called each time it is put down, however (the arrival board waits for it, js/app.js).
// - tryOpen() is called by js/app.js at an open: the page's start, or a return
//   to the app after 30 minutes or more away. Never a tab change.
// - Not now (also the scrim and Escape) leaves a day stamp in its row for today.
//   Stamp zero waits until the next open. A press is the book's own press (js/views/stampbook.js
//   pressDef): the same row in the Sheet's Stamps tab, shown in History, lifted
//   from there. Once pressed, it never comes up again, on any of the person's
//   phones: the press is theirs, in state.stamps.
// - The press: the ring is replaced by the stamp (its own tilt, wet ink, the
//   thud, the 現地 chop when the phone was in the place), the words change, Done
//   is added and takes focus. It closes on a new open or if the stamp
//   leaves state.stamps (the backend refused it; the store's notice says why).
// - Positions never leave the phone: only a yes goes with a press.
// Every word goes in with textContent; the drawing comes from bookStampSVG,
// which escapes its own text.

import { dueStamp, countWord } from "../stamppop.js";
import { chop, pressDef, RULE, stampSVG, whoNodes } from "./stampbook.js";
import { countText, dayNumber, departureDay, japanClock, monthDay, tiltOf, weekdayOf } from "../stampbook.js";
import { shortDay } from "../check.js";
import { ownerName } from "../format.js";
import { tripNow } from "../plan.js";
import { calm, wetInk } from "../fx.js";
import { thud, primeSound } from "../sound.js";

const MARKUP = `
<div class="rcc-top"><span><i id="spopJp" aria-hidden="true"></i><span id="spopTitle"></span></span><button type="button" id="spopLater">Not now</button></div>
<div class="rcc-page">
  <div class="rcc-h"><b>スタンプ帳 Stamp book</b><span id="spopNo"></span></div>
  <div class="rcc-well" id="spopWell"></div>
  <p class="rcc-cap" id="spopCap"></p>
</div>
<div class="bk-today" id="spopToday" hidden><div class="bk-th" id="spopTH"></div><div class="bk-who" id="spopWho"></div></div>
<p class="rcc-say" id="spopSay"></p>
<div id="spopDoneHost"></div>`;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const list = (v) => (Array.isArray(v) ? v : []);

export function mountStampPop(phone, store, { now = () => Date.now(), where = null, ready = null, isBusy = () => false, quiet = () => false, owner = () => false, storage = null, onClose = () => {} } = {}) {
  const scrim = el("div", "scrim");
  scrim.id = "spopScrim";
  scrim.hidden = true;
  const panel = el("div", "rcc");
  panel.id = "spop";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.inert = true;
  panel.tabIndex = -1;
  panel.innerHTML = MARKUP;
  phone.append(scrim, panel);

  const $ = (id) => panel.querySelector("#" + id);
  const later = $("spopLater");
  const well = $("spopWell");
  const cap = $("spopCap");
  const say = $("spopSay");
  const doneHost = $("spopDoneHost");

  let opened = false;
  let cur = null; // the stamp shown: { kind, def, defs, no }
  let pressed = false;
  let pressing = false; // inside press(): the store's own change on the way is not news
  let opener = null;

  const unsaved = new Map(); // A full phone still remembers until reload.
  const dayKey = () => "mat.stampLater." + store.state.me;
  function dismissedDay() {
    const key = dayKey();
    if (unsaved.has(key)) return unsaved.get(key);
    try {
      return storage && storage.getItem(key);
    } catch {
      return null;
    }
  }

  function dismiss() {
    if (cur && cur.kind === "day" && !pressed) {
      const key = dayKey();
      try {
        storage.setItem(key, cur.def.date);
        unsaved.delete(key);
      } catch {
        unsaved.set(key, cur.def.date);
      }
    }
    close();
  }

  const mineOf = (s) => list(s.stamps).find((x) => x && x.def === cur.def.id && x.who === s.me && !x.gone) || null;
  const ownerNow = () => ownerName(store.state.people);
  const started = () => {
    const s = store.state;
    return !!(s.trip && s.trip.start) && tripNow(s, now()).date >= s.trip.start;
  };

  // ---- the line about this phone (stamp zero, before the press and after) ----

  function readyLine() {
    let m = null;
    try {
      m = ready && typeof ready.model === "function" ? ready.model() : null;
    } catch {
      m = null;
    }
    if (!m) return null;
    if (m.kind === "ready" || m.kind === "ready-off") return { lamp: true, text: "This phone is ready for no signal." };
    return typeof m.l1 === "string" && m.l1 ? { lamp: false, text: m.l1 + "." } : null;
  }

  function drawSay() {
    if (!cur) return;
    const s = store.state;
    say.replaceChildren();
    if (cur.kind === "day") {
      say.append(el("small", "", RULE));
      return;
    }
    const mine = pressed ? mineOf(s) : null;
    const offline = !!mine && (s.online === false || (mine.pending === true && !store.busy()));
    const owner0 = ownerNow();
    say.append(
      document.createTextNode(
        pressed
          ? offline
            ? "You’re in, " + s.me + ". " + owner0 + (s.hasNetwork ? " sees it when the trip sheet answers." : " sees it when this phone next has signal.")
            : "You’re in, " + s.me + ". " + owner0 + "’s check-in shows your stamp, and this won’t come up again."
          : owner0 + " is checking that everyone has MAT working" + (started() ? "." : " before the trip."),
      ),
    );
    const r = readyLine();
    if (r) {
      const small = el("small");
      if (r.lamp) small.append(el("i", "lamp"));
      small.append(document.createTextNode(r.text));
      say.append(small);
    }
  }

  // ---- drawing ----

  function drawToday() {
    const box = $("spopToday");
    box.hidden = cur.kind !== "day";
    if (box.hidden) return;
    $("spopTH").replaceChildren(el("i", "", "今日"), " Today");
    $("spopWho").replaceChildren(...whoNodes(store.state, cur.def));
  }

  function ring() {
    const d = cur.def;
    const b = el("button", "rcc-ghost");
    b.type = "button";
    b.id = "spopPress";
    const day = cur.kind === "day";
    // Stamp zero is the departure stamp whatever the Sheet row calls it (C-1: 出発 / Departure stamp).
    const big = day ? dayNumber(d.date) : "出発";
    const sub = day ? d.place : "Departure stamp";
    b.setAttribute("aria-label", day ? "Press the stamp for " + monthDay(d.date) : "Press the departure stamp");
    const letters = el("b", "", big);
    letters.setAttribute("aria-hidden", "true");
    b.append(letters, el("small", "", "PRESS"));
    if (sub) b.append(el("em", "", sub));
    b.addEventListener("click", press);
    return b;
  }

  function capWords(stamp) {
    const d = cur.def;
    const s = store.state;
    const day = cur.kind === "day";
    if (!stamp) {
      if (day) return [monthDay(d.date) + (d.place ? " · " + d.place : ""), "Today’s stamp. It closes tonight."];
      return ["The first stamp in your book", "Press it and " + ownerNow() + " knows you’re in."];
    }
    const total = cur.defs.length;
    const mine = cur.defs.filter((x) => list(s.stamps).some((y) => y && y.def === x.id && y.who === s.me && !y.gone)).length;
    if (day) {
      const at = Date.parse(stamp.at);
      const when = isFinite(at) ? "pressed " + japanClock(at) : "pressed";
      const first = d.place ? d.place + " · " + when : when[0].toUpperCase() + when.slice(1);
      return [first, (stamp.here === true ? "Pressed in " + (d.place || "the place") + ". " : "") + countText(mine, total) + " in your book."];
    }
    const days = cur.defs.filter((x) => x.date).length;
    const stamped = shortDay(departureDay(stamp.at));
    return ["Stamped" + (stamped ? " " + stamped : ""), "The first stamp in your book." + (days ? " " + countWord(days) + " more wait in Japan." : "")];
  }

  function drawCap(stamp) {
    const [a, b] = capWords(stamp);
    cap.replaceChildren(document.createTextNode(a), el("i", "", b));
  }

  function draw() {
    const day = cur.kind === "day";
    panel.classList.toggle("is-day", day);
    panel.setAttribute("aria-label", day ? "Today’s stamp" : "Check-in");
    $("spopJp").textContent = day ? "今日" : "点呼";
    $("spopTitle").textContent = day ? "Today’s stamp" : "Check-in";
    $("spopNo").textContent = day
      ? "No. " + cur.no + " · " + weekdayOf(cur.def.date) + " " + monthDay(cur.def.date)
      : "No. 0 · " + (started() ? "the book" : "before we go");
    pressed = false;
    later.textContent = "Not now";
    doneHost.replaceChildren();
    well.replaceChildren(ring());
    well.style.removeProperty("--rot");
    drawCap(null);
    drawToday();
    drawSay();
  }

  // ---- the press ----

  function press() {
    if (!opened || pressed || !cur) return;
    primeSound();
    pressing = true;
    let token = null;
    try {
      token = pressDef(store, where, cur.def);
    } finally {
      pressing = false;
    }
    if (!token) {
      // Someone pressed it meanwhile (another phone, another tab): nothing to do here.
      close(false);
      return;
    }
    const stamp = mineOf(store.state);
    if (!stamp) {
      close(false);
      return;
    }
    pressed = true;
    well.replaceChildren();
    well.style.setProperty("--rot", tiltOf(stamp.seed) + "deg");
    well.innerHTML = stampSVG(store.state, cur.def, cur.defs, stamp); // escaped by bookStampSVG
    const svg = well.firstElementChild;
    if (stamp.here === true) well.append(chop());
    if (!calm()) {
      svg.classList.add("hit");
      wetInk(svg);
    }
    thud();
    drawCap(stamp);
    drawToday();
    drawSay();
    later.textContent = "Done";
    const done = el("button", "rcc-done", "Done");
    done.type = "button";
    done.addEventListener("click", () => close());
    doneHost.replaceChildren(done);
    done.focus({ preventScroll: true });
  }

  // ---- opening and closing ----

  function tryOpen() {
    if (opened) return false;
    const s = store.state;
    if (s.status !== "ready" || isBusy()) return false;
    const due = dueStamp(s, now(), { owner: !!owner(), dismissedDay: dismissedDay() });
    if (!due || quiet(due)) return false;
    cur = due;
    opener = document.activeElement;
    draw();
    opened = true;
    panel.classList.add("is-open");
    panel.inert = false;
    scrim.hidden = false;
    phone.classList.add("spop-open");
    panel.scrollTop = 0;
    // Focus on the dialog itself: a ring drawn round the press button at open is not the C look; Tab reaches the button.
    panel.focus({ preventScroll: true });
    return true;
  }

  function close(restoreFocus = true) {
    if (!opened) return;
    opened = false;
    cur = null;
    pressed = false;
    panel.classList.remove("is-open");
    panel.inert = true;
    scrim.hidden = true;
    phone.classList.remove("spop-open");
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    const back = opener;
    opener = null;
    if (restoreFocus === true && back && back.isConnected && back.getClientRects().length) back.focus({ preventScroll: true });
    // A board that waited for it must never stop the return to Days.
    try {
      onClose();
    } catch {
      // nothing: the stamp is down
    }
  }

  // The store changed: a pop-up still waiting closes itself when its stamp stops being due
  // (pressed on another phone, its window closed); one showing a press follows it (the
  // Today row, "Mika sees it later" once the press is known to be waiting) and closes if the
  // press was taken away (the backend refused it: its notice says why).
  function update() {
    if (!opened || !cur || pressing) return;
    const s = store.state;
    if (s.status === "nokey" || !s.me) {
      close(false);
      return;
    }
    if (pressed) {
      if (!mineOf(s)) {
        close(false);
        return;
      }
      drawToday();
      drawSay();
      return;
    }
    const due = dueStamp(s, now(), { owner: !!owner(), dismissedDay: dismissedDay() });
    if (!due || due.def.id !== cur.def.id) {
      close(false);
      return;
    }
    cur = due;
    drawToday();
  }

  later.addEventListener("click", dismiss);
  scrim.addEventListener("click", dismiss);
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !ev.isComposing && opened) dismiss();
  });
  store.subscribe(update);
  if (ready && typeof ready.subscribe === "function") ready.subscribe(() => opened && drawSay());

  return { tryOpen, close: (restoreFocus) => close(restoreFocus), isOpen: () => opened, isPressed: () => pressed, update };
}
