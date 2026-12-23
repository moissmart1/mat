/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Photos (写真部), look A, the contact sheet: a panel over the app with the
// stamp book's mechanics (it rises from the foot, Close, the scrim or Escape
// put it away, focus goes back to whatever opened it). Down it: the Now card
// (the frame whose window is open, or next), today's strip of frames large
// on a black sheet, the whole roll small, and the dump as it will post (19
// photos and slide 20, the 3×3 grid of the daily frames). Tap any frame and
// its page opens over the sheet; tap a shot there to look at it, star it,
// save it, (the owner) put it in the dump, or (your own) delete it.
//
// mountPhotoDesk(root, store, { getDesk, now, storage, focusBack }) -> { open(opener, opts),
// close(restoreFocus), isOpen(), available(), sync(), subscribe(fn) }
// - getDesk(): the desk (js/photos.js createPhotoDesk) or null: a look-only
//   link, a shared link, no trip. Nothing is drawn or fetched without one.
// - now(): the trip's clock (js/app.js clock.now), so windows follow Days.
// - open(from, { frame }): the Now card shows that frame (brief 2's prompt).
// - Thumbs are asked only while the panel is open, for what is on screen.
//   A full picture only when one is opened.
// - Every frame line, name and message goes in with textContent; the only
//   markup set is the constants below.

import { deskDates, dayOrder, shotsOn, roomOn, two, frameState, leadShot, dumpOf, shortLine, nowFrame, clockMin } from "../photos.js";
import { fillSeal } from "../picture.js";
import { japanClock } from "../stampbook.js";
import { tripNow } from "../plan.js";

const WD = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const Wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const Mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const HOW_KEY = "mat.pdHow";
const DAY_MS = 86400000;
// A thumb asked for and not come is asked again after this long, never in a loop.
const ASK_AGAIN_MS = 20000;
// While open, the Now card and the strip's words follow the clock this often (no request).
const TICK_MS = 30000;

const parts = (iso) => [Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), Number(iso.slice(8, 10))];
const utc = (iso) => {
  const [y, m, d] = parts(iso);
  return Date.UTC(y, m - 1, d);
};
const wday = (iso) => new Date(utc(iso)).getUTCDay();
// "SAT 12 DEC" and "Sat 12 Dec".
export const dayBig = (iso) => WD[wday(iso)] + " " + parts(iso)[2] + " " + MON[parts(iso)[1] - 1];
export const daySmall = (iso) => Wd[wday(iso)] + " " + parts(iso)[2] + " " + Mon[parts(iso)[1] - 1];
const dayAfter = (iso) => new Date(utc(iso) + DAY_MS).toISOString().slice(0, 10);
const daysFrom = (a, b) => Math.round((utc(b) - utc(a)) / DAY_MS);
const hhmm = (min) => two(Math.floor(min / 60) % 24) + ":" + two(min % 60);
const shots = (k) => (k === 1 ? "1 shot" : k + " shots");

// "12–20 DEC", "28 NOV–3 DEC", "12 DEC": the roll's first and last date.
export function rollSpan(dates) {
  if (!dates.length) return "";
  const a = dates[0];
  const b = dates[dates.length - 1];
  const [, ma, da] = parts(a);
  const [, mb, db] = parts(b);
  if (a === b) return da + " " + MON[ma - 1];
  if (a.slice(0, 7) === b.slice(0, 7)) return da + "–" + db + " " + MON[mb - 1];
  return da + " " + MON[ma - 1] + "–" + db + " " + MON[mb - 1];
}

// "Aron", "Aron and Tess", "Aron, Tess and Nana".
export function namesText(names) {
  if (names.length <= 1) return names.join("");
  return names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
}

// Every word this panel puts on the page (brief 3.5), in one place.
export const WORDS = {
  seal: "写真部",
  title: "Photos",
  close: "Close",
  back: "Back",
  take: "Take photo",
  library: "Choose from library",
  star: "☆ Star",
  starred: "★ Starred",
  addDump: "Add to dump",
  removeDump: "Remove from dump",
  save: "Save photo",
  del: "Delete",
  delAsk: "Delete this photo for everyone?",
  delAskMine: "Delete this photo?",
  cancel: "Cancel",
  retry: "Retry",
  stripToday: "Today’s strip",
  stripNext: "Next strip",
  stripLast: "Last strip",
  roll: "The whole roll",
  dump: "What this is for",
  grid: (k) => "The daily grid, " + k + " of 9",
  stock: "MAT 400",
  rollEdge: (n) => "ROLL 01 · " + n + " EXP",
  day: (n) => "DAY " + n,
  today: "TODAY",
  daily: "毎日",
  done: "済",
  now: (t) => "NOW " + t,
  frameOf: (n, total) => "FRAME " + two(n) + " OF " + total,
  openUntil: (to) => "Now, until " + to,
  bestFrom: (from) => "Best from " + from,
  anyToday: "Any time today",
  anyThatDay: "Any time that day",
  window: (from, to) => "From " + from + " to " + to,
  cellSoon: (from) => "from " + from,
  cellOpen: (to) => "now, until " + to,
  cellAny: "any time today",
  shots,
  nobody: "Nobody has shot it yet.",
  shotIt: (names) => namesText(names) + " shot it.",
  added: (k, room) => "You added " + k + ". You can add " + room + " more.",
  full: "You have 3 on this frame. Delete one to add another.",
  rollSay: "A black frame is one we have not shot. Tap a frame to view it or add a photo.",
  dumpSay: "One Instagram post when we are home: the best 19 and the daily grid. This is it so far.",
  posts: (day, n) => "POSTS " + day + (n > 0 ? " · " + n + (n === 1 ? " DAY" : " DAYS") : ""),
  stripSmall: (day, k, n) => day + " · " + k + " OF " + n + " SHOT",
  rollSmall: (k, n) => k + " OF " + n + " SHOT" + (n > k ? " · " + (n - k) + " TO GO" : ""),
  filled: (k) => k + " OF 20 FILLED",
  final: " · FINAL",
  picked: (owner, k) => " · " + owner + " PICKED " + k,
  how: "Take photo keeps only the app’s smaller copy, the size Instagram posts. To keep your original, use your camera, then Choose from library.",
  frameLabel: (n, line, k) => "Frame " + two(n) + ". " + line + ". " + (k ? shots(k) + "." : "No shots yet."),
  slideLabel: (i, n, line) => "Slide " + two(i) + ". Frame " + two(n) + ". " + line + ".",
  gridLabel: "Slide 20. The daily grid.",
  yourShot: "Your shot",
  theirShot: (who) => who + "’s shot",
  photo: "Photo",
  you: "You",
  // Kept as they were.
  asking: "Getting the frames.",
  notIn: "The frames aren’t in yet.",
  // A phone that has never had the frames, with no signal (iPhone audit, Dec 12).
  noSignal: "No signal. The frames load when you’re back online.",
  noAnswer: "Can’t reach the trip sheet. The frames load when it answers.",
  // A shot not yet in says the truth (hotfix, Dec 12): "Waiting for signal."
  // only with no signal; online it is uploading, waiting its turn, or it
  // failed (why, with Retry).
  sending: "Uploading…",
  sendingKeep: "Uploading. Keep MAT open.",
  waiting: "Waiting for signal.",
  waitingSheet: "Waiting for the trip sheet.",
  queued: "Waiting to upload",
  failed: (m) => "Upload failed. " + m,
  failedShort: "Upload failed",
  safe: "Safe on this phone.",
  keepOpen: "Keep MAT open.",
  notAdded: (m) => "Not added: " + m,
  skipped: (n) => (n === 1 ? "1 photo wasn’t taken: a frame holds 3 of yours." : n + " photos weren’t taken: a frame holds 3 of yours."),
};
export const NOT_IN = WORDS.notIn;
export const ASKING = WORDS.asking;
export const NO_SIGNAL = WORDS.noSignal;
export const HOW = WORDS.how;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
function key(cls, text, data = {}) {
  const b = el("button", cls, text);
  b.type = "button";
  for (const [k, v] of Object.entries(data)) b.dataset[k] = String(v);
  return b;
}

const MARKUP = `
<div class="pd-top"><span class="pd-title"><i>写真部</i>Photos</span><span class="pd-n" id="pdN"></span><button type="button" id="pdDone">Close</button></div>
<div class="pd-scroll" id="pdScroll" tabindex="-1">
  <div class="pd-nowbox" id="pdNowBox"></div>
  <p class="pd-say" id="pdSay" role="status" aria-live="polite"></p>
  <div class="pd-body" id="pdBody"></div>
  <p class="pd-foot" id="pdHow" hidden></p>
</div>
<input type="file" accept="image/*" multiple id="pdFile" tabindex="-1" aria-hidden="true" hidden>
<input type="file" accept="image/*" capture="environment" id="pdCam" tabindex="-1" aria-hidden="true" hidden>`;

const LOOK_MARKUP = `<button type="button" class="pd-back">Back</button>
<div class="pd-lk-pic"><img alt=""></div>
<p class="pd-lk-cap"><b></b><span></span></p>
<p class="pd-lk-who"></p>
<div class="pd-lk-keys"><button type="button" class="k pd-star"></button><button type="button" class="k shu pd-pick" hidden></button><button type="button" class="k dark pd-save">Save photo</button><button type="button" class="k dark pd-del" hidden>Delete</button></div>
<div class="pd-lk-ask" hidden><span>Delete this photo for everyone?</span><button type="button" class="k shu pd-yes">Delete</button><button type="button" class="k dark pd-no">Cancel</button></div>
<p class="pd-lk-msg" role="status"></p>`;

export function mountPhotoDesk(root, store, { getDesk = () => null, now = () => Date.now(), storage = null, focusBack = () => {} } = {}) {
  const scrim = el("div", "scrim");
  scrim.id = "pdScrim";
  scrim.hidden = true;
  const panel = el("div", "pd");
  panel.id = "photoDesk";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-label", WORDS.title);
  panel.inert = true;
  panel.innerHTML = MARKUP;
  root.append(scrim, panel);
  const $ = (id) => panel.querySelector("#" + id);
  const top = panel.querySelector(".pd-top");
  const nowBox = $("pdNowBox");
  const body = $("pdBody");
  const say = $("pdSay");
  const done = $("pdDone");
  const scroll = $("pdScroll");
  const file = $("pdFile");
  const cam = $("pdCam");

  let opened = false;
  let opener = null;
  let asked = null; // the frame open(from, { frame }) asked for
  let addFor = 0; // the frame the picker was opened for
  let sayTo = say; // where the add's words go (the frame page's line, or the panel's)
  let page = null; // the frame page: { node, n, from }
  let look = null; // one shot: { node, id, url }
  let marking = false;
  let askRm = null; // the refused shot whose Delete is asking first
  let watched = null;
  let unwatch = null;
  let timer = null;
  let tick = null;
  let seen = null; // IntersectionObserver over the cells that carry a lead shot
  const inSight = new Set();
  const askedAt = new Map(); // thumb id -> when it was last asked for
  const subs = new Set();

  const desk = () => {
    try {
      return getDesk();
    } catch {
      return null;
    }
  };
  const available = () => {
    const d = desk();
    return !!d && d.reachable();
  };
  const tellSubs = () => {
    for (const fn of [...subs]) {
      try {
        fn();
      } catch {
        // one listener's trouble
      }
    }
  };
  const people = () => (store.state.people || []).filter((p) => p && typeof p.name === "string" && p.name);
  const person = (name) => people().find((p) => p.name === name) || { name };
  const orderOf = (name) => {
    const i = people().findIndex((p) => p.name === name);
    return i === -1 ? 99 : i;
  };
  // The trip's day and minute now ({ date, minutes }), on the trip's clock.
  const nowDay = () => {
    const ms = now();
    try {
      const t = tripNow(store.state, ms);
      if (t && typeof t.date === "string" && Number.isFinite(t.minutes)) return { date: t.date, minutes: t.minutes };
    } catch {
      // the plan isn't in: the phone's own clock, as before the windows
    }
    const d = new Date(ms);
    return { date: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
  };
  const tripDays = () => [...new Set((store.state.days || []).map((d) => d && d.date).filter((x) => typeof x === "string"))].sort();

  function follow() {
    const d = desk();
    if (d === watched) return;
    if (unwatch) unwatch();
    unwatch = null;
    watched = d;
    if (d) unwatch = d.onChange(() => {
      if (opened) render();
      tellSubs();
    });
    tellSubs();
  }

  // ---- what a frame stands at ----

  const live = (m, n) => m.photos.filter((p) => p.frame === n && p.state === "in");
  const lead = (m, n) => leadShot(n, m.photos, m.stars, m.picks);
  const starsOf = (m, p) => m.stars.filter((s) => s.frame === p.frame && s.id === p.id);

  // A picture into a cell: the thumb when this phone has it; else the cell
  // waits dark with its number (.is-wait), never a broken picture.
  function picture(box, id) {
    const d = desk();
    box.dataset.lead = id;
    const url = d ? d.thumb(id) : null;
    if (!url) {
      box.classList.add("is-wait");
      return;
    }
    const img = el("img");
    img.alt = "";
    img.draggable = false;
    img.addEventListener("error", () => {
      img.remove();
      box.classList.add("is-wait");
    });
    img.src = url;
    box.prepend(img);
  }

  function chip(into) {
    into.append(el("i", "pd-chip", WORDS.daily));
  }

  // The status lines of a frame, for the Now card and the frame page.
  function statusOf(f, m) {
    const all = shotsOn(m.photos, f.n, m.me);
    const mine = all.filter((p) => p.by === m.me);
    const room = roomOn(m.photos, f.n, m.me);
    let line;
    if (mine.length) line = room > 0 ? WORDS.added(mine.length, room) : WORDS.full;
    else {
      const names = [...new Set(live(m, f.n).map((p) => p.by))].sort((a, b) => orderOf(a) - orderOf(b));
      line = names.length ? WORDS.shotIt(names) : WORDS.nobody;
    }
    const waiting = mine.filter((p) => p.state !== "in");
    const worst = waiting.find((p) => p.state === "refused") || waiting.find((p) => p.state === "sending") || waiting[0] || null;
    return { line, room, worst };
  }

  // A waiting shot's one line: no signal, its turn to come, or failed.
  const waitWord = (p) => (p.why === "offline" ? WORDS.waiting : p.why === "noanswer" ? WORDS.waitingSheet : p.why === "failed" ? WORDS.failedShort : WORDS.queued);

  // The words for your shot not yet in; a refusal has Retry and Delete,
  // and Delete asks first (it is the only copy: it never landed).
  // at: "now" or "fp", so each place's keys have their own data-k.
  function stateText(p, at) {
    const box = el("div", "pd-st");
    if (p.state === "refused") {
      box.classList.add("is-refused");
      box.append(el("b", "", WORDS.notAdded(p.message)));
      const keys = el("span", "pd-st-keys");
      if (askRm === p.id) {
        keys.classList.add("is-ask");
        keys.append(el("span", "pd-st-q", WORDS.delAskMine), key("pd-rm-yes", WORDS.del, { id: p.id, k: at + "-rmyes-" + p.id }), key("pd-rm-no", WORDS.cancel, { id: p.id, k: at + "-rmno-" + p.id }));
      } else keys.append(key("pd-try", WORDS.retry, { id: p.id, k: at + "-try-" + p.id }), key("pd-rm", WORDS.del, { id: p.id, k: at + "-rm-" + p.id }));
      box.append(keys);
      return box;
    }
    if (p.state === "sending") box.append(el("b", "", p.memory ? WORDS.sendingKeep : WORDS.sending));
    else if (p.why === "failed") {
      box.classList.add("is-failed");
      box.append(el("b", "", WORDS.failed(p.message)));
      if (!p.memory) box.append(el("b", "", WORDS.safe));
      const keys = el("span", "pd-st-keys");
      keys.append(key("pd-try", WORDS.retry, { id: p.id, k: at + "-try-" + p.id }));
      box.append(keys);
    } else if (p.memory) box.append(el("b", "", waitWord(p)), el("b", "", WORDS.keepOpen));
    else box.append(el("b", "", waitWord(p)), el("b", "", WORDS.safe));
    return box;
  }

  // On the Now card's paper the library key is ink; on the frame page's dark ground, paper (the pictures).
  function addKeys(n, onPaper) {
    const keys = el("div", "pd-keys");
    const at = onPaper ? "now-" : "fp-";
    keys.append(key("k shu pd-take", WORDS.take, { n, k: at + "take-" + n }), key(onPaper ? "k ink pd-lib" : "k pd-lib", WORDS.library, { n, k: at + "lib-" + n }));
    return keys;
  }

  // ---- A. the Now card ----

  function drawNow(m, day, nf, total) {
    if (!nf) {
      nowBox.replaceChildren();
      return;
    }
    const f = nf.f;
    const card = el("section", "pd-now");
    card.dataset.n = String(f.n);
    const band = el("div", "pd-band");
    band.append(el("span", "", WORDS.now(hhmm(day.minutes))), el("span", "", WORDS.frameOf(f.n, total)));
    const b = el("div", "pd-now-b");
    const st = frameState(f, day);
    const tip = f.tip ? ", " + f.tip : "";
    let eyebrow;
    if (nf.why === "asked" && f.date !== day.date) eyebrow = daySmall(f.date) + (clockMin(f.from) !== null && clockMin(f.to) !== null ? ", " + f.from + "–" + f.to : "");
    else if (st === "open") eyebrow = WORDS.openUntil(f.to) + tip;
    else if (st === "soon") eyebrow = WORDS.bestFrom(f.from) + tip;
    else eyebrow = WORDS.anyToday;
    b.append(el("p", "pd-now-n", eyebrow));
    const h = el("h2", "pd-now-h");
    if (f.daily) chip(h);
    const short = shortLine(f.line);
    h.append(document.createTextNode(short));
    b.append(h);
    if (short !== f.line) b.append(el("p", "pd-now-l", f.line));
    const s = statusOf(f, m);
    b.append(el("p", "pd-now-s", s.line));
    if (s.worst) b.append(stateText(s.worst, "now"));
    if (s.room > 0) b.append(addKeys(f.n, true));
    card.append(band, b);
    nowBox.replaceChildren(card);
  }

  // ---- B. today's strip ----

  function seals(m, n) {
    const row = el("span", "pd-seals");
    const have = new Set(live(m, n).map((p) => p.by));
    for (const p of people()) {
      const s = el("i", "pd-who" + (have.has(p.name) ? "" : " no"));
      s.setAttribute("aria-hidden", "true");
      fillSeal(s, p, p.name);
      row.append(s);
    }
    return row;
  }

  function lineOf(f, cls) {
    const p = el("span", cls);
    if (f.daily) chip(p);
    p.append(document.createTextNode(shortLine(f.line)));
    return p;
  }

  function drawStrip(m, day, upN) {
    const dates = deskDates(m.frames);
    const date = dayOrder(dates, day.date)[0];
    const fs = m.frames.filter((f) => f.date === date).sort((a, b) => a.n - b.n);
    const shot = fs.filter((f) => lead(m, f.n)).length;
    const sec = el("section", "pd-strip");
    const head = el("h3", "pd-h");
    head.append(document.createTextNode(date === day.date ? WORDS.stripToday : date > day.date ? WORDS.stripNext : WORDS.stripLast), el("small", "", WORDS.stripSmall(dayBig(date), shot, fs.length)));
    const sheet = el("div", "pd-sheet");
    const edge = el("div", "pd-edge");
    const at = tripDays().indexOf(date);
    edge.append(el("span", "", WORDS.stock), el("span", "", "▸ " + fs.map((f) => two(f.n)).join(" · ")));
    if (at !== -1) edge.append(el("span", "", WORDS.day(at + 1)));
    const big = el("div", "pd-big");
    for (const f of fs) {
      const b = key("pd-fr" + (f.n === upN ? " is-up" : ""), undefined, { n: f.n, k: "strip-" + f.n, open: f.n });
      const ls = live(m, f.n);
      b.setAttribute("aria-label", WORDS.frameLabel(f.n, shortLine(f.line), ls.length));
      const pic = el("span", "pd-pic");
      const l = lead(m, f.n);
      if (l) {
        picture(pic, l.id);
        pic.append(el("span", "pd-pic-n", two(f.n)));
        if (ls.length >= 2) pic.append(el("span", "pd-more", WORDS.shots(ls.length)));
      } else {
        pic.classList.add("is-none");
        const inner = el("span", "pd-none");
        inner.append(el("b", "", two(f.n)));
        const st = frameState(f, day);
        const words = st === "soon" ? WORDS.cellSoon(f.from) : st === "open" ? WORDS.cellOpen(f.to) : st === "any" ? WORDS.cellAny : "";
        if (words) inner.append(el("span", "", words));
        pic.append(inner);
      }
      const e = el("span", "pd-e");
      e.append(el("span", "", "▸ " + two(f.n)), seals(m, f.n));
      b.append(pic, e, lineOf(f, "pd-ln"));
      big.append(b);
    }
    sheet.append(edge, big);
    sec.append(head, sheet);
    return sec;
  }

  // ---- C. the whole roll ----

  function drawRoll(m, day, upN, shotCount) {
    const total = m.frames.length;
    const dates = deskDates(m.frames);
    const sec = el("section", "pd-rollsec");
    const head = el("h3", "pd-h");
    head.append(document.createTextNode(WORDS.roll), el("small", "", WORDS.rollSmall(shotCount, total)));
    const sheet = el("div", "pd-sheet");
    const edge = el("div", "pd-edge");
    edge.append(el("span", "", WORDS.stock), el("span", "", WORDS.rollEdge(total)), el("span", "", rollSpan(dates)));
    const grid = el("div", "pd-roll");
    for (const date of dates) {
      const fs = m.frames.filter((f) => f.date === date).sort((a, b) => a.n - b.n);
      const isToday = date === day.date;
      const d = el("div", "pd-d" + (isToday ? " is-t" : ""));
      d.dataset.date = date;
      d.append(el("b", "", String(parts(date)[2])), el("span", "", isToday ? WORDS.today : WD[wday(date)]));
      if (fs.every((f) => lead(m, f.n))) d.append(el("span", "pd-stamp", WORDS.done));
      grid.append(d);
      fs.forEach((f, i) => {
        if (i > 0 && i % 4 === 0) grid.append(el("div", "pd-d"));
        const l = lead(m, f.n);
        const c = key("pd-c" + (l ? "" : " is-x") + (date > day.date ? " is-l" : "") + (f.n === upN ? " is-up" : ""), undefined, { n: f.n, k: "roll-" + f.n, open: f.n });
        c.setAttribute("aria-label", WORDS.frameLabel(f.n, shortLine(f.line), live(m, f.n).length));
        c.append(el("i", "", two(f.n)));
        if (l) picture(c, l.id);
        grid.append(c);
      });
    }
    sheet.append(edge, grid);
    sec.append(head, sheet, el("p", "pd-say2", WORDS.rollSay));
    return sec;
  }

  // ---- D. the dump ----

  function drawDump(m, day) {
    const dump = dumpOf(m.frames, m.photos, m.stars, m.picks);
    const byN = new Map(m.frames.map((f) => [f.n, f]));
    const dates = deskDates(m.frames);
    const sec = el("section", "pd-dump");
    const head = el("h3", "pd-h");
    const post = dates.length ? dayAfter(dates[dates.length - 1]) : "";
    head.append(document.createTextNode(WORDS.dump));
    if (post) head.append(el("small", "", WORDS.posts(dayBig(post), daysFrom(day.date, post))));
    sec.append(head, el("p", "pd-dump-p", WORDS.dumpSay));
    const prints = el("div", "pd-prints");
    dump.slides.forEach((s, i) => {
      const f = byN.get(s.n);
      const no = i + 1;
      const pr = key("pd-pr" + (s.id ? "" : " is-none"), undefined, { n: s.n, k: "print-" + no, open: s.n });
      pr.setAttribute("aria-label", WORDS.slideLabel(no, s.n, shortLine(f ? f.line : "")));
      if (s.id) {
        const box = el("span", "pd-pr-pic");
        picture(box, s.id);
        pr.append(box, el("u", "", two(no)));
      } else {
        const inner = el("span", "pd-none");
        inner.append(el("b", "", two(no)), el("span", "pd-pr-l", shortLine(f ? f.line : "")));
        pr.append(inner);
      }
      prints.append(pr);
    });
    // Slide 20: the daily grid, small.
    const firstOpen = dump.grid.find((c) => !c.id) || dump.grid[0];
    if (firstOpen) {
      const pr = key("pd-pr pd-pr20", undefined, { n: firstOpen.n, k: "print-20", open: firstOpen.n });
      pr.setAttribute("aria-label", WORDS.gridLabel);
      pr.append(nine(dump.grid, byN, "pd-g9", false), el("u", "", "20 " + WORDS.daily));
      prints.append(pr);
    }
    sec.append(prints);
    const owner = m.owner || "";
    const dn = el("p", "pd-dn", WORDS.filled(dump.filled) + (dump.final ? WORDS.final : dump.picked > 0 && owner ? WORDS.picked(owner, dump.picked) : ""));
    sec.append(dn);
    if (dump.grid.length) {
      const k = dump.grid.filter((c) => c.id).length;
      const wrap = el("div", "pd-gridl");
      wrap.append(nine(dump.grid, byN, "pd-grid", true), el("p", "pd-grid-t", WORDS.grid(k)));
      sec.append(wrap);
    }
    return sec;
  }

  // Three by three: each cell the daily frame's lead thumb, or black with its day of the month.
  function nine(grid, byN, cls, keys) {
    const g = el("span", cls);
    for (let i = 0; i < 9; i++) {
      const c = grid[i];
      let cell;
      if (c && keys) {
        cell = key("pd-g", undefined, { n: c.n, k: "grid-" + c.n, open: c.n });
        const f = byN.get(c.n);
        cell.setAttribute("aria-label", WORDS.frameLabel(c.n, shortLine(f ? f.line : ""), c.id ? 1 : 0));
      } else cell = el("span", "pd-g");
      if (c && c.id) picture(cell, c.id);
      else if (c) cell.append(el("span", "pd-g-d", String(parts(c.date)[2])));
      g.append(cell);
    }
    return g;
  }
  let lastModel = null; // the model last drawn (the frame page and the shot read it)

  // ---- drawing it all ----

  // Draws again keeping where the person is: the key that had focus (every key drawn here has a data-k of its own).
  function keepFocus(work) {
    const a = document.activeElement;
    const k = a && panel.contains(a) && a.dataset ? a.dataset.k || "" : "";
    work();
    if (!k || a.isConnected) return;
    const back = panel.querySelector('[data-k="' + CSS.escape(k) + '"]');
    if (back) back.focus({ preventScroll: true });
  }

  function render() {
    follow();
    const d = desk();
    const m = d ? d.model() : { on: false, frames: [], photos: [], stars: [], picks: [], me: null };
    lastModel = m.on ? m : null;
    if (!m.on) {
      $("pdN").textContent = "";
      nowBox.replaceChildren();
      body.replaceChildren(el("p", "pd-empty", !d || !d.reachable() ? NOT_IN : typeof d.noSignal === "function" && d.noSignal() ? NO_SIGNAL : typeof d.noAnswer === "function" && d.noAnswer() ? WORDS.noAnswer : ASKING));
      $("pdHow").hidden = true;
      if (page) closeFrame(false);
      return;
    }
    const day = nowDay();
    const total = m.frames.length;
    const shotCount = m.frames.filter((f) => lead(m, f.n)).length;
    $("pdN").textContent = shotCount + " / " + total;
    const nf = nowFrame(m.frames, m.photos, m.me, day, asked);
    const upN = nf ? nf.f.n : 0;
    const keepY = scroll.scrollTop;
    const row = body.querySelector(".pd-prints");
    const keepX = row ? row.scrollLeft : 0;
    keepFocus(() => {
      drawNow(m, day, nf, total);
      body.replaceChildren(drawStrip(m, day, upN), drawRoll(m, day, upN, shotCount), drawDump(m, day));
      scroll.scrollTop = keepY;
      // The prints row keeps its sideways place too (a thumb landing draws it again).
      const again = body.querySelector(".pd-prints");
      if (again && keepX) again.scrollLeft = keepX;
      if (page) drawFrame();
      if (look) drawLookInfo();
    });
    observe();
    askThumbs();
  }

  // ---- thumbs: only for what is on screen ----

  function observe() {
    if (seen) seen.disconnect();
    inSight.clear();
    const cells = scroll.querySelectorAll("[data-lead]");
    if (typeof IntersectionObserver !== "function") {
      for (const c of cells) inSight.add(c);
      return;
    }
    seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) inSight.add(e.target);
        else inSight.delete(e.target);
      }
      askThumbs();
    }, { root: scroll, rootMargin: "200px 0px" });
    for (const c of cells) seen.observe(c);
  }

  function askThumbs() {
    const d = desk();
    if (!opened || !d) return;
    const ids = new Set();
    for (const c of inSight) if (c.isConnected && c.dataset.lead) ids.add(c.dataset.lead);
    if (page) for (const c of page.node.querySelectorAll("[data-lead]")) ids.add(c.dataset.lead);
    const t = Date.now();
    const want = [...ids].filter((id) => !d.thumb(id) && !(askedAt.get(id) > t - ASK_AGAIN_MS));
    for (const id of want) askedAt.set(id, t);
    if (want.length) d.loadThumbs(want);
  }

  // ---- the frame page ----

  const headTop = () => {
    panel.style.setProperty("--pd-head", top.offsetHeight + "px");
  };

  function openFrame(n, from) {
    const d = desk();
    if (!d) return;
    closeLook(false);
    if (page) page.node.remove();
    const node = el("div", "pd-fp");
    node.setAttribute("role", "dialog");
    node.setAttribute("aria-label", WORDS.frameOf(n, (lastModel || { frames: [] }).frames.length));
    node.tabIndex = -1;
    page = { node, n, from: from && from.dataset ? from.dataset.k || "" : "" };
    headTop();
    panel.append(node);
    // Close stays live: the page sits under the panel's head, Close in sight (hotfix, v90).
    scroll.inert = true;
    drawFrame();
    askThumbs();
    const back = node.querySelector(".pd-back");
    if (back) back.focus({ preventScroll: true });
  }

  function drawFrame() {
    const m = lastModel;
    if (!page || !m) return;
    const f = m.frames.find((x) => x.n === page.n);
    if (!f) {
      closeFrame(true);
      return;
    }
    const node = page.node;
    const keepSay = node.querySelector(".pd-fp-say");
    const msg = keepSay ? keepSay.textContent : "";
    const card = el("div", "pd-fp-card");
    const band = el("div", "pd-band");
    band.append(el("span", "", WORDS.frameOf(f.n, m.frames.length)), el("span", "", dayBig(f.date)));
    const b = el("div", "pd-fp-b");
    const h = el("h2", "pd-fp-h");
    if (f.daily) chip(h);
    const short = shortLine(f.line);
    h.append(document.createTextNode(short));
    b.append(h);
    if (short !== f.line) b.append(el("p", "pd-fp-l", f.line));
    const win = clockMin(f.from) !== null && clockMin(f.to) !== null;
    let w = win ? WORDS.window(f.from, f.to) : WORDS.anyThatDay;
    if (win && f.tip) w += ". " + f.tip.charAt(0).toUpperCase() + f.tip.slice(1) + (/[.!?]$/.test(f.tip) ? "" : ".");
    b.append(el("p", "pd-fp-w", w));
    card.append(band, b);
    const all = shotsOn(m.photos, f.n, m.me);
    const parts2 = [key("pd-back", WORDS.back, { k: "fp-back" }), card];
    if (all.length) {
      const edge = el("div", "pd-edge pd-fp-edge");
      const at = tripDays().indexOf(f.date);
      edge.append(el("span", "", WORDS.stock), el("span", "", "▸ " + two(f.n) + " · " + WORDS.shots(all.length).toUpperCase()));
      if (at !== -1) edge.append(el("span", "", WORDS.day(at + 1)));
      const grid = el("div", "pd-shots");
      const l = lead(m, f.n);
      for (const p of all) {
        const sq = key("pd-sq" + (p.state === "in" ? "" : " is-pend") + (l && l.id === p.id ? " is-lead" : ""), undefined, { id: p.id, k: "sq-" + p.id });
        sq.setAttribute("aria-label", p.by === m.me ? WORDS.yourShot : WORDS.theirShot(p.by));
        picture(sq, p.id);
        const k = p.state === "in" ? starsOf(m, p).length : 0;
        if (k) sq.append(el("span", "pd-sq-st", "★ " + k));
        if (p.state === "sending") sq.append(el("span", "pd-sq-w", WORDS.sending));
        else if (p.state === "waiting") sq.append(el("span", "pd-sq-w", waitWord(p)));
        const seal = el("i", "pd-who");
        seal.setAttribute("aria-hidden", "true");
        fillSeal(seal, person(p.by), p.by);
        sq.append(seal);
        grid.append(sq);
      }
      const sheet = el("div", "pd-sheet pd-fp-sheet");
      sheet.append(edge, grid);
      parts2.push(sheet);
    }
    const s = statusOf(f, m);
    parts2.push(el("p", "pd-fp-s", s.line));
    if (s.worst) parts2.push(stateText(s.worst, "fp"));
    if (s.room > 0) parts2.push(addKeys(f.n, false));
    const sayLine = el("p", "pd-fp-say", msg);
    sayLine.setAttribute("role", "status");
    parts2.push(sayLine);
    node.replaceChildren(...parts2);
  }

  function closeFrame(restoreFocus) {
    if (!page) return false;
    closeLook(false);
    const k = page.from;
    page.node.remove();
    page = null;
    scroll.inert = false;
    sayTo = say;
    if (restoreFocus) {
      const back = k ? panel.querySelector('[data-k="' + CSS.escape(k) + '"]') : null;
      if (back) back.focus({ preventScroll: true });
      else done.focus({ preventScroll: true });
    }
    return true;
  }

  // ---- looking at one shot ----

  function openLook(id) {
    const d = desk();
    if (!d) return;
    closeLook(false);
    const node = el("div", "pd-look");
    node.setAttribute("role", "dialog");
    node.setAttribute("aria-label", WORDS.photo);
    node.tabIndex = -1;
    node.innerHTML = LOOK_MARKUP;
    headTop();
    panel.append(node);
    look = { node, id, url: null };
    // Close stays live: the page sits under the panel's head, Close in sight (hotfix, v90).
    scroll.inert = true;
    if (page) page.node.inert = true;
    const img = node.querySelector("img");
    const t = d.thumb(id);
    if (t) img.src = t;
    drawLookInfo();
    node.querySelector(".pd-back").focus({ preventScroll: true });
    const mine = look;
    d.full(id).then((r) => {
      if (look !== mine) return;
      if (r && r.url) {
        img.src = r.url;
        mine.url = r.url;
      } else {
        node.querySelector(".pd-lk-msg").textContent = (r && r.message) || "";
      }
    });
  }

  function drawLookInfo() {
    const m = lastModel;
    if (!look || !m) return;
    const p = m.photos.find((x) => x.id === look.id);
    if (!p) {
      closeLook(true);
      return;
    }
    const f = m.frames.find((x) => x.n === p.frame);
    const node = look.node;
    node.querySelector(".pd-lk-cap b").textContent = two(p.frame);
    node.querySelector(".pd-lk-cap span").textContent = f ? shortLine(f.line) : "";
    const at = Date.parse(p.at);
    const name = p.by === m.me ? WORDS.you : p.by;
    const st = p.state === "in" ? starsOf(m, p) : [];
    const who = st.map((s) => (s.by === m.me ? "you" : s.by)).sort((a, b) => (a === "you" ? -1 : b === "you" ? 1 : orderOf(a) - orderOf(b)));
    node.querySelector(".pd-lk-who").textContent = name + (isFinite(at) ? " · " + daySmall(new Date(at + 9 * 3600000).toISOString().slice(0, 10)) + " " + japanClock(at) : "") + (who.length ? " · ★ " + who.length + " (" + namesText(who) + ")" : "");
    const isIn = p.state === "in";
    const starB = node.querySelector(".pd-star");
    const mineStar = m.stars.find((s) => s.frame === p.frame && s.by === m.me);
    const starred = !!mineStar && mineStar.id === p.id;
    starB.hidden = !isIn;
    starB.textContent = starred ? WORDS.starred : WORDS.star;
    starB.setAttribute("aria-pressed", starred ? "true" : "false");
    const pickB = node.querySelector(".pd-pick");
    const picked = m.picks.some((x) => x.frame === p.frame && x.id === p.id);
    pickB.hidden = !(isIn && m.isOwner);
    pickB.textContent = picked ? WORDS.removeDump : WORDS.addDump;
    pickB.classList.toggle("shu", !picked);
    pickB.classList.toggle("line", picked);
    node.querySelector(".pd-del").hidden = p.by !== m.me;
  }

  function closeLook(restoreFocus) {
    if (!look) return false;
    const id = look.id;
    look.node.remove();
    look = null;
    if (page) page.node.inert = false;
    else {
      scroll.inert = false;
    }
    if (restoreFocus) {
      const sq = (page ? page.node : panel).querySelector('.pd-sq[data-id="' + CSS.escape(id) + '"]');
      if (sq) sq.focus({ preventScroll: true });
      else if (page) {
        const back = page.node.querySelector(".pd-back");
        if (back) back.focus({ preventScroll: true });
      } else done.focus({ preventScroll: true });
    }
    return true;
  }

  async function save() {
    const d = desk();
    if (!look || !d) return;
    const m = d.model();
    const p = m.photos.find((x) => x.id === look.id);
    const msg = look.node.querySelector(".pd-lk-msg");
    let url = look.url;
    if (!url) {
      const r = await d.full(look.id);
      url = r && r.url;
      if (!url) {
        msg.textContent = (r && r.message) || "";
        return;
      }
    }
    const initial = p && p.by ? p.by.slice(0, 1).toLowerCase().replace(/[^a-z0-9]/g, "") || "x" : "x";
    const name = "mat-" + two(p ? p.frame : 0) + "-" + initial + ".jpg";
    try {
      // From the data address itself (fetch of a data: address is not allowed by the page's rules).
      const raw = atob(url.slice(url.indexOf(",") + 1));
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const blob = new Blob([bytes], { type: "image/jpeg" });
      const f = typeof File === "function" ? new File([blob], name, { type: "image/jpeg" }) : null;
      if (f && navigator.canShare && navigator.canShare({ files: [f] }) && navigator.share) {
        await navigator.share({ files: [f] });
        return;
      }
    } catch (e) {
      if (e && e.name === "AbortError") return; // the share sheet was put away
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    document.body.append(a);
    a.click();
    a.remove();
  }

  // A star or the owner's pick, from the shot looked at. Never queued: offline it says so.
  async function markLook(kind) {
    const d = desk();
    const m = lastModel;
    if (!look || !d || !m || marking) return;
    const p = m.photos.find((x) => x.id === look.id);
    if (!p || p.state !== "in") return;
    let id = p.id;
    if (kind === "star") {
      const mine = m.stars.find((s) => s.frame === p.frame && s.by === m.me);
      if (mine && mine.id === p.id) id = "";
    } else if (m.picks.some((x) => x.frame === p.frame && x.id === p.id)) id = "";
    const node = look.node;
    const msg = node.querySelector(".pd-lk-msg");
    msg.textContent = "";
    marking = true;
    let r;
    try {
      r = await d.mark(p.frame, id, kind);
    } finally {
      marking = false;
    }
    if (look && look.node === node && r && !r.ok && r.message) msg.textContent = r.message;
  }

  // ---- taps ----

  function pick(input, n, from) {
    addFor = n;
    sayTo = page && page.node.contains(from) ? page.node.querySelector(".pd-fp-say") || say : say;
    sayTo.textContent = "";
    input.value = "";
    input.click();
  }

  panel.addEventListener("click", async (ev) => {
    const d = desk();
    if (!d) return;
    const t = ev.target instanceof Element ? ev.target : null;
    if (!t) return;
    if (look && look.node.contains(t)) {
      const node = look.node;
      if (t.closest(".pd-back")) closeLook(true);
      else if (t.closest(".pd-save")) save();
      else if (t.closest(".pd-star")) markLook("star");
      else if (t.closest(".pd-pick")) markLook("pick");
      else if (t.closest(".pd-del")) {
        const p = lastModel && lastModel.photos.find((x) => x.id === look.id);
        node.querySelector(".pd-lk-ask span").textContent = p && p.state !== "in" ? WORDS.delAskMine : WORDS.delAsk;
        node.querySelector(".pd-lk-ask").hidden = false;
        node.querySelector(".pd-lk-keys").hidden = true;
        node.querySelector(".pd-no").focus({ preventScroll: true });
      } else if (t.closest(".pd-no")) {
        node.querySelector(".pd-lk-ask").hidden = true;
        node.querySelector(".pd-lk-keys").hidden = false;
        node.querySelector(".pd-del").focus({ preventScroll: true });
      } else if (t.closest(".pd-yes")) {
        const r = await d.remove(look.id);
        if (r.ok) closeLook(true);
        else if (look && look.node === node) {
          node.querySelector(".pd-lk-msg").textContent = r.message;
          node.querySelector(".pd-lk-ask").hidden = true;
          node.querySelector(".pd-lk-keys").hidden = false;
        }
      }
      return;
    }
    if (page && page.node.contains(t) && t.closest(".pd-back")) {
      closeFrame(true);
      return;
    }
    const take = t.closest(".pd-take");
    if (take) return pick(cam, Number(take.dataset.n), take);
    const lib = t.closest(".pd-lib");
    if (lib) return pick(file, Number(lib.dataset.n), lib);
    const tryB = t.closest(".pd-try");
    if (tryB) {
      askRm = null;
      d.retry(tryB.dataset.id);
      return;
    }
    // Delete on a refused shot asks first; Cancel goes back to Retry and Delete.
    const where = page && page.node.contains(t) ? "fp" : "now";
    const rm = t.closest(".pd-rm");
    if (rm) {
      askRm = rm.dataset.id;
      render();
      const no = panel.querySelector('[data-k="' + CSS.escape(where + "-rmno-" + askRm) + '"]');
      if (no) no.focus({ preventScroll: true });
      return;
    }
    const rmNo = t.closest(".pd-rm-no");
    if (rmNo) {
      const id = rmNo.dataset.id;
      askRm = null;
      render();
      const back = panel.querySelector('[data-k="' + CSS.escape(where + "-rm-" + id) + '"]');
      if (back) back.focus({ preventScroll: true });
      return;
    }
    const rmYes = t.closest(".pd-rm-yes");
    if (rmYes) {
      askRm = null;
      const r = await d.remove(rmYes.dataset.id);
      const line = page ? page.node.querySelector(".pd-fp-say") : say;
      if (!r.ok && r.message && line) line.textContent = r.message;
      render();
      return;
    }
    const sq = t.closest(".pd-sq");
    if (sq) {
      openLook(sq.dataset.id);
      return;
    }
    const cell = t.closest("[data-open]");
    if (cell && scroll.contains(cell)) openFrame(Number(cell.dataset.open), cell);
  });

  async function added(input) {
    const d = desk();
    const files = Array.from(input.files || []);
    input.value = "";
    if (!d || !files.length || !addFor) return;
    const line = sayTo;
    const r = await d.add(addFor, files);
    const words = [];
    if (r.skipped > 0) words.push(WORDS.skipped(r.skipped));
    if (r.message) words.push(r.message);
    // The frame page may have been drawn again meanwhile: its line now.
    const target = line.isConnected ? line : page ? page.node.querySelector(".pd-fp-say") || say : say;
    target.textContent = words.join(" ");
  }
  file.addEventListener("change", () => added(file));
  cam.addEventListener("change", () => added(cam));

  // ---- opening and closing ----

  function open(from = null, opts = {}) {
    const want = opts && Number.isInteger(opts.frame) ? opts.frame : null;
    if (opened) {
      if (want !== null) {
        asked = want;
        closeFrame(false);
        scroll.scrollTop = 0;
        render();
      }
      return;
    }
    follow();
    opened = true;
    asked = want;
    opener = from || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    say.textContent = "";
    sayTo = say;
    askedAt.clear();
    const how = $("pdHow");
    let shown = false;
    try {
      shown = !!(storage && storage.getItem(HOW_KEY));
    } catch {
      shown = false;
    }
    how.textContent = HOW;
    how.hidden = shown;
    if (!shown) {
      try {
        if (storage) storage.setItem(HOW_KEY, "1");
      } catch {
        // shown again next time
      }
    }
    scroll.scrollTop = 0;
    render();
    panel.classList.add("is-open");
    panel.inert = false;
    scrim.hidden = false;
    root.classList.add("pd-open");
    done.focus({ preventScroll: true });
    const d = desk();
    if (d) d.refresh();
    clearInterval(timer);
    clearInterval(tick);
    // While open and in sight, the index is asked every minute.
    timer = setInterval(() => {
      const dd = desk();
      if (dd && document.visibilityState !== "hidden") dd.refresh();
    }, 60000);
    // And the Now card, the strip's words and the marked frame follow the clock
    // (no request), but with no frames in yet the index is asked on each tick too.
    tick = setInterval(() => {
      if (!opened) return;
      const dd = desk();
      if (dd && !dd.available() && document.visibilityState !== "hidden") dd.refresh();
      render();
    }, TICK_MS);
  }

  function close(restoreFocus = true) {
    if (!opened) return;
    closeLook(false);
    closeFrame(false);
    opened = false;
    asked = null;
    clearInterval(timer);
    clearInterval(tick);
    timer = null;
    tick = null;
    if (seen) seen.disconnect();
    seen = null;
    inSight.clear();
    panel.classList.remove("is-open");
    panel.inert = true;
    scrim.hidden = true;
    root.classList.remove("pd-open");
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    if (restoreFocus === true) {
      // The key it came from may have gone meanwhile (the bar's Photos key, when the desk said off): focusBack() then.
      if (opener && opener.isConnected && !opener.hidden && opener.getClientRects().length) opener.focus({ preventScroll: true });
      else if (opener) focusBack();
    }
    opener = null;
  }

  done.addEventListener("click", () => close());
  scrim.addEventListener("click", () => close());
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || !opened || ev.isComposing) return;
    if (!closeLook(true) && !closeFrame(true)) close();
  });
  let seenOnline = null;
  store.subscribe((s) => {
    if (s && s.status === "nokey") {
      close(false);
      nowBox.replaceChildren();
      body.replaceChildren();
    }
    follow();
    // Signal came or went: a waiting shot's words follow.
    const on = !!s && s.online !== false;
    if (on !== seenOnline) {
      const was = seenOnline;
      seenOnline = on;
      if (was !== null && opened) render();
      // Signal back with the panel open and no frames in yet: asked at once (iPhone audit, Dec 12).
      if (was === false && on && opened) {
        const d = desk();
        if (d && !d.available()) d.refresh();
      }
    }
  });

  return {
    open,
    close: (restoreFocus) => close(restoreFocus),
    isOpen: () => opened,
    available,
    // The desk was made or let go (js/app.js): hear the current one, and draw again if open.
    sync() {
      follow();
      if (opened) render();
    },
    // Hears when the desk comes, goes or changes (for its way in, the Photos key in the bar).
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}
