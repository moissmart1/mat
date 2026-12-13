/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// One day as a railway ticket: the line's band with the day number, the route
// in large type, the date, a perforation, the day's stops as printed rows and
// a fine-print footer. Ported from the mockup's ticket(), built node by node:
// every name, title and note from the Sheet goes in with textContent, and a
// link or photo from the Sheet becomes an href or src only through safeHref.
//
// ticketEl(model) -> HTMLElement (an <article class="tk">), where
// model = { day, number, count, state, header, stops, stays, total, mark,
//           stay, nextId, minutes, toGo, tripName, stampOpen }
// - day: the Days row ({ date, city, title, ... }); header: header(day) from
//   js/plan.js; stops: stopsFor(...) for the day, in order; stays: every stay;
//   number:
//   1-based; mark: the issuer's mark ("MAT"); tripName: printed when the day
//   has no route and no city.
// - state: dayState(...) ("used", "today", "ahead"); minutes: the trip zone's
//   minutes past midnight; nextId: today's next stop (nextStopId, which keeps
//   a stop just started for a while, R38), else null;
//   total: the day's logged yen (dayTotalYen), printed as the fare when above
//   zero; toGo: days until the trip starts (daysToGo), counted down on Day 1;
//   stampOpen: today's stamp in the stamp book is open and not yet pressed,
//   so the ticket carries a line, .tk-stampline, that opens the book.
// - ask: Location is not on and the phone can be asked: today's next stop
//   prints 現在地 "From here? Turn on" under its leave-by line (.r-hereoff,
//   Q4 C; the Days view sees to the tap and to when it shows). No box, no
//   Not now. Without it the ticket is exactly as it was.
// - hereNext: leave-by from where you are (plan.js hereLine) for today's next
//   stop, or absent: a 現在地 line under its name (distance, minutes on
//   foot) and the leave line from the walking minutes, in vermilion when late.
//   Absent, the next stop reads exactly as it did.
// - near: { [stopId]: { dist, near } } (plan.js nearStops) on today's
//   ticket: each open stop gets its 現在地 distance, the nearest the 近い tag.
//   The order is never changed.
// - stay: the night's stay (stayShownFor: on today's ticket before 04:00,
//   last night's), or null. Drawn after the stops as one
//   button, .tk-stay[data-stay], that opens the hotel card; no stay, no row.
// After the stops (before the stay) every ticket has ＋ Add a stop, a button
// .tk-add[data-date]; each open stop has an Edit button, .r-edit, beside its
// links. Both open the stop sheet (the Days view sees to the taps).
// Every row is drawn closed: the Days view opens one (.is-open on the .r, and
// aria-expanded on its [role=button], and un-inerts its .r-more).
// A used day's gate stamp is made once per day, place and mark, and reused.
// - stayTag: { kind, label, saved, n, total, state } (js/tickets.js stayMark
//   and js/plan.js nightOf for that ticket's night) when the night's stay has
//   a booking: the 宿泊 line carries 券 and the night in plain type. Absent, the line
//   reads exactly as it did.
// - zone: on a day whose zone is not the trip's (T1 現地時刻), { word,
//   clocks } where word names the zone ("Eastern") and clocks, only while the
//   day is today, is { local, japan, japanDate } (js/plan.js zoneClocks): the
//   two clocks over a hotel desk, 現地 and 日本, at the end of .tk-head
//   (.zs > .zc ×2), then the line .zs-say "Times on this ticket are local,
//   Eastern." On any other day only that line. null on a day in the trip's
//   zone: the ticket is then node for node as it was.
// - eve: the evening before this day (前夜, a Days row of kind "eve"), when it
//   has stops: { date, local, stops, state, minutes, nextId, hereNext?, stay?,
//   stayTag? }, a strip between the band and .tk-head (.eve > .eve-h, .rows,
//   and that night's .tk-stay row when stay is set) whose rows are
//   drawn as any stop's, judged by its own state and minutes; local: its zone
//   is not the trip's (現地 on the right). No ＋ Add a stop for it.
// - out: on today's ticket, the stop the group is out for (js/plan.js outId,
//   only when it has a place to meet), or null: its closed row carries a line
//   under its name, .r-lost, 集合 Lost? Send the meeting spot (#152 C), that
//   copies the meeting details as the open stop's 伝言 key does (the Days
//   view sees to the tap). Under a stop that is under way the row is dimmed
//   but the line is not.
// - frames: on today's ticket, { [stopId]: [{ n, text, when, done }] } (js/frames.js
//   cardFrames): each a line of its own on the stop's row (.r-fr, 写真 Frame 09 ·
//   its words · until 13:30, or added and dimmed), a button in the middle
//   column after Lost?, never inside .r-b; the row gets has-fr. Absent, the
//   row reads exactly as it did. frameLine(x) is shared with the stub.
// - tix: { [stopId]: { kind, label, saved, bk } } (js/tickets.js ticketMark)
//   for the stops that have a ticket or a booking. Ticket pictures: the 券 box
//   under the name (solid when every picture is on this phone, dashed when one
//   still needs signal) and, when open, 切符 Show ticket (.r-tk) above the
//   links. A booking (bk: { n, saved, ref, name }, version 50, 1A): when open,
//   the cream slip of the reservation pad (.r-bk, 控 and its number) after
//   Show ticket; a booking alone (kind "bk") has 予 and "Booking · 2 pages"
//   (or its number) in indigo under the name, and no Show ticket. A real
//   ticket still to come (later: "boarding", "pickup", "later", while there
//   is no ticket picture) has a dashed 券 and its words under the name, and
//   when open a dashed empty place (.r-tk0) where Show ticket will stand,
//   with a sentence, before the slip. Absent, a
//   stop reads exactly as it did. With whose ({ kind, seat, count }, js/tickets.js
//   whoseOf) the 券 line says whose it is (a seal and words: Yours, all of
//   us, none for you yet) and so does Show ticket's right side; seal
//   ({ name, url }) is your picture for your own code (url a blob: address).
// - meals: the day's three meals (js/meals.js mealsFor), or absent/null when
//   the day has no Meals rows; mealNow: { next, past } (mealNow). The strip
//   .ms after .tk-perf (mealStripEl): never inside .rows, never a .r.
// A stop with its Japanese name or address (nameJp, addressJp; #95) prints
// it when open, under 行先 For a taxi driver, before the links: one button,
// .dst, that opens the driver's screen (the Days view sees to the tap). A
// house number in the address never breaks at its hyphens (js/views/driver.js
// putNoBreaks). Without them the open stop reads exactly as it did.
// - viewer: a look-only link (issue 103). No key that changes, copies or asks
//   anything is drawn: no Add a stop, Edit, Copy meeting details, Lost?, Who
//   paid?, From here?, 行先, ticket or booking line, fare, luggage marks; the
//   stay row is a plain div; an open stop's map key is 地図 Map ↗, the place
//   on a map (js/plan.js viewMapsUrl), never directions from the phone.

import { minutesOf, issueLine, isPast, nextLine, mapsUrl, viewMapsUrl, safeHref, gateDate } from "../plan.js";
import { dayHead, yen, weekdayOf } from "../format.js";
import { keyJp } from "../keyjp.js";
import { rng, gateStampSVG } from "../stamp.js";
import { nightsShort, nightsLong } from "../staywords.js";
import { sealFor } from "./nextticket.js";
import { detailShown } from "../tickets.js";
import { putNoBreaks } from "./driver.js";
import { bagKind, bagName, BAG } from "../bags.js";
import { bagsFor, cutoffs } from "../flightbags.js";
import { LABEL as MEAL_LABEL, boxWords, boxLabel } from "../meals.js";

const SVG = "http://www.w3.org/2000/svg";

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const str = (v) => (typeof v === "string" ? v.trim() : "");

// The large type shrinks with the name's length, as the mockup's fsFor does.
// A Latin letter is about half as wide as a Japanese character, so it counts
// as a little over half of one. `wide`: the name has the ticket's whole width
// to itself (no arrow, no second station), so it may be twice as long.
export function fsFor(name, wide = false) {
  let n = 0;
  for (const c of name) n += c.codePointAt(0) < 0x2e80 ? 0.55 : 1;
  if (wide) n /= 2;
  return n <= 2 ? 46 : n <= 3 ? 38 : n <= 4 ? 31 : n <= 5 ? 26 : 22;
}

// A station: its name large (Japanese when there is one), English under it.
function station(jp, en, cls, wide = false) {
  const s = el("div", cls);
  const big = jp || en;
  const b = el("b", "", big);
  const size = fsFor(big, wide);
  if (wide) b.style.fontSize = size + "px";
  else {
    // Full-width glyphs plus the station heading’s .07em tracking.
    const ems = Math.max(1, Array.from(big).length) * 1.07;
    s.style.setProperty("--station-width", Math.ceil(ems * size) + "px");
    // Leave a little room for glyph rounding at fractional pixel sizes.
    b.style.fontSize = "clamp(14px, calc(97cqi / " + ems + "), " + size + "px)";
  }
  s.append(b);
  if (jp && en) s.append(el("span", "", en));
  return s;
}

function arrow() {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "arr");
  svg.setAttribute("viewBox", "0 0 48 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", "M0 8h30V0l18 12-18 12v-8H0z");
  svg.append(path);
  return svg;
}

function band(h, number) {
  const b = el("div", "tk-band");
  if (h.line) {
    const name = el("span", "", h.line.jp || h.line.en);
    if (h.line.jp && h.line.en) name.append(el("i", "", h.line.en));
    b.append(name);
  } else if (h.city) {
    b.append(el("span", "", h.city));
  }
  const num = el("span", "num");
  num.append(el("small", "", "D"), " " + String(number).padStart(2, "0"));
  b.append(num);
  return b;
}

function route(h, tripName) {
  const r = el("div", "tk-route");
  if (h.route) {
    const { fromJp, fromEn, toJp, toEn } = h.route;
    r.append(station(fromJp, fromEn, "stn"), arrow(), station(toJp, toEn, "stn to"));
    return r;
  }
  // No route: the city alone, or the trip's name, across the whole ticket.
  r.classList.add("is-one");
  const name = h.city || str(tripName);
  if (name) r.append(station("", name, "stn", true));
  return r;
}

// A photo address that failed to load is not drawn again (this visit).
const failedPhotos = new Set();

// The stop's photo as an <img>, or null.
function stopPhoto(stop) {
  const photo = safeHref(stop.photo);
  if (!photo || failedPhotos.has(photo)) return null;
  const img = el("img", "r-ph");
  img.alt = "";
  img.loading = "lazy";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.addEventListener("error", () => {
    failedPhotos.add(photo);
    img.remove();
  }, { once: true });
  img.src = photo;
  return img;
}

// What shows when the stop is open: the photo, how to get there, the note,
// and the buttons (directions from here, and the stop's own link). Under the
// keys, drawn hidden, the line that says where directions start: the Days
// view shows it on the first stop opened in a visit (.r-why).
function more(stop, tix, viewer = false) {
  if (viewer) return lookOnly(stop);
  const wrap = el("div", "r-more");
  wrap.inert = true;
  const inner = el("div");
  const img = stopPhoto(stop);
  if (img) inner.append(img);
  const go = str(stop.gettingThere);
  if (go) inner.append(el("div", "r-go", go));
  const note = str(stop.note);
  if (note) inner.append(el("div", "r-note", note));
  // 切符 Show ticket: a stub-shaped key (the Days view opens the stub), only for ticket pictures.
  if (tix && tix.kind !== "bk") {
    const show = el("button", "r-tk");
    show.type = "button";
    const w = el("span");
    w.append(keyJp("切符"), "Show ticket");
    show.append(w, el("i", "", showWords(tix)));
    inner.append(show);
  }
  // A real ticket still to come: its empty place where Show ticket will stand, and a sentence.
  if (tix && tix.later && LATER[tix.later]) inner.append(...laterPlace(tix.later));
  // The booking's slip, after Show ticket (the Days view opens the booking sheet).
  if (tix && tix.bk) inner.append(slip(tix.bk));
  // 行先 (#95): the stop's Japanese, printed for a taxi driver; the whole
  // block is the key to the driver's screen (the Days view sees to the tap).
  const dest = destination(stop);
  if (dest) inner.append(dest);
  const btns = el("div", "r-btns");
  const link = (cls, text, href) => {
    const a = el("a", cls, text);
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener";
    return a;
  };
  const map = mapsUrl(stop);
  if (map) {
    const dir = link("r-map", "", map);
    dir.append(keyJp("地図", true), " Directions from here ↗");
    btns.append(dir);
  }
  const own = safeHref(stop.link);
  if (own) btns.append(link("r-map alt", "Ticket or booking ↗", own));
  // Opens the stop sheet on this stop (js/views/stopsheet.js).
  const edit = el("button", "r-edit", "Edit");
  edit.type = "button";
  btns.append(edit);
  // 伝言: copies the stop's name, time and place (the Days view sees to the tap).
  const msg = el("button", "r-msg");
  msg.type = "button";
  msg.append(keyJp("伝言"), "Copy meeting details");
  btns.append(msg);
  inner.append(btns);
  if (map) {
    const why = el("p", "r-why", "Opens Maps from where your phone is, by train and bus.");
    why.hidden = true;
    inner.append(why);
  }
  wrap.append(inner);
  return wrap;
}

// An open stop on a look-only link (issue 103): its photo and one key, the
// place on a map. Nothing that changes, copies or reads where the phone is.
function lookOnly(stop) {
  const wrap = el("div", "r-more");
  wrap.inert = true;
  const inner = el("div");
  const img = stopPhoto(stop);
  if (img) inner.append(img);
  const map = viewMapsUrl(stop);
  if (map) {
    const btns = el("div", "r-btns");
    const a = el("a", "r-map");
    a.href = map;
    a.target = "_blank";
    a.rel = "noopener";
    a.append(keyJp("地図", true), " Map ↗");
    btns.append(a);
    inner.append(btns);
  }
  wrap.append(inner);
  return wrap;
}

// 行先, For a taxi driver: the Japanese name (large) and the address, then
// 運転手さんへ Show it large. null when the stop has neither.
function destination(stop) {
  const name = str(stop.nameJp);
  const address = str(stop.addressJp);
  if (!name && !address) return null;
  const b = el("button", "dst");
  b.type = "button";
  b.setAttribute("aria-label", "運転手さんへ Show to driver");
  const h = el("span", "dst-h");
  h.append(el("b", "", "行先"), "For a taxi driver");
  b.append(h);
  if (name) {
    const n = el("span", "dst-n", name);
    n.lang = "ja";
    b.append(n);
  }
  if (address) {
    const a = putNoBreaks(el("span", "dst-a"), address);
    a.lang = "ja";
    b.append(a);
  }
  const k = el("span", "dst-k");
  const w = el("span");
  w.append(keyJp("運転手さんへ"), "Show it large");
  const go = el("i", "", "›");
  go.setAttribute("aria-hidden", "true");
  k.append(w, go);
  b.append(k);
  return b;
}

const pagesWord = (n) => (n === 1 ? "1 page" : n + " pages");

// The 予 line under a stop's name for a booking alone, in indigo: its pages
// ("Booking · 2 pages", and "needs signal once" while one is not on this
// phone), else its number ("Booking · TEST6K"), else "Booking".
function bookingLine(bk) {
  const fx = el("div", "r-fx tk-mark bk-mark");
  fx.append(el("b", "", "予"), " ");
  const words = bk.n ? "Booking · " + pagesWord(bk.n) + (bk.saved ? "" : " · needs signal once") : bk.ref ? "Booking · " + bk.ref : "Booking";
  fx.append(el("span", "", words));
  return fx;
}

// A real ticket still to come (version 50): the words for each kind.
const LATER = {
  boarding: { mark: "Boarding pass comes at check-in", jp: "搭乗券", en: "Boarding pass", aria: "Boarding pass, not issued yet. Add it", say: "It comes from the airline’s app when you check in. Add it here then, and this becomes Show ticket." },
  pickup: { mark: "Ticket is collected there", jp: "引換", en: "Ticket to collect", aria: "Ticket to collect, not collected yet. Add it", say: "You collect it there, with the booking below." },
  later: { mark: "Ticket still to come", jp: "切符", en: "Ticket", aria: "Ticket, not come yet. Add it", say: "It has not come yet. Add it here when it does, and this becomes Show ticket." },
};

// The dashed 券 line under a stop's name while its real ticket is still to come.
function laterLine(later) {
  const fx = el("div", "r-fx tk-mark");
  fx.append(el("b", "is-dash", "券"), " ", el("span", "", LATER[later].mark));
  return fx;
}

// Where Show ticket will stand: the dashed, empty place (the Days view opens Edit at the Ticket part).
function laterPlace(later) {
  const w = LATER[later];
  const b = el("button", "r-tk0");
  b.type = "button";
  b.setAttribute("aria-label", w.aria);
  const sp = el("span");
  sp.append(el("b", "", w.jp), w.en);
  b.append(sp, el("i", "", "Not yet"));
  return [b, el("p", "r-tk0n", w.say)];
}

// The slip of the reservation pad on an open stop (the Days view opens the booking sheet).
function slip(bk) {
  const b = el("button", "r-bk");
  b.type = "button";
  const pages = bk.n ? pagesWord(bk.n) : "";
  b.setAttribute("aria-label", "Booking" + (bk.ref ? ", reference " + bk.ref : bk.name ? ", under " + bk.name : "") + (pages ? ", " + pages : "") + ". Open");
  const h = el("b", "r-bk-h", "控");
  h.setAttribute("aria-hidden", "true");
  const m = el("span", "r-bk-m");
  m.append(el("small", "", "予約 Booking"), el("b", "", bk.ref || bk.name || "Confirmation"));
  b.append(h, m, el("i", "", !bk.n ? "›" : !bk.saved ? "needs signal ›" : pages + " ›"));
  return b;
}

// The 券 line under a stop's name: the box (dashed when a picture still
// needs signal), then whose it is: your seal and seat, 全 and all of us, or a
// dashed seal and none for you yet. A booking alone has its 予 line instead.
function markLine(tix) {
  if (tix.kind === "bk") return tix.later && LATER[tix.later] ? laterLine(tix.later) : bookingLine(tix.bk);
  const fx = el("div", "r-fx tk-mark");
  fx.append(el("b", tix.saved ? "" : "is-dash", "券"), " ");
  const w = tix.whose;
  const k = w ? w.kind : "";
  if (!w) {
    fx.append(el("span", "", tix.label + " · " + (tix.saved ? "on this phone" : "needs signal once")));
    return fx;
  }
  fx.classList.add("is-whose");
  const words = el("span", "wh-w");
  if (k === "mine") {
    words.append(el("u", "", "Yours"), " · " + (!tix.saved ? "needs signal once" : w.seat || "on this phone"));
  } else if (k === "none") {
    words.append("None for you yet");
  } else if (!tix.saved) {
    words.append(el("u", "", "All of us"), " · needs signal once");
  } else if (tix.kind === "pages") {
    words.append(tix.label + " for all of us");
  } else if (w.count > 0) {
    // Codes of their own for some, and a page for everyone: that page is yours.
    words.append("A code for all of us");
  } else {
    words.append("One code for all of us");
  }
  const seal = k === "mine" ? sealFor("me", null, tix.seal ? tix.seal.name : "", "s20") : sealFor(k === "none" ? "none" : "all", null, "", "s20");
  // Your picture, from its blob: address (the app makes it once per picture).
  if (k === "mine" && tix.seal && /^blob:/.test(tix.seal.url || "")) {
    const img = el("img");
    img.alt = "";
    img.draggable = false;
    img.src = tix.seal.url;
    seal.classList.add("has-pic");
    seal.replaceChildren(img);
  }
  const sp = el("span", "wh-l");
  sp.append(seal, words);
  fx.append(sp);
  return fx;
}

// Show ticket's right side: Yours · 1 of 3, Not yours · 2 codes, else the label.
function showWords(tix) {
  const w = tix.whose;
  if (!w) return tix.label;
  if (w.kind === "mine") return w.count > 1 ? "Yours · 1 of " + w.count : "Yours";
  if (w.kind === "none") return "Not yours · " + tix.label;
  // Per-person codes with a page for everyone, none yours: the key says so as the 券 line does.
  if (w.kind === "all" && w.count > 0) return "All of us";
  return tix.label;
}

// The Days line of a flight with a Bags row for this phone's person: "7 kg cabin · 20 kg checked · bag drop by 15:55".
// A part with no value is left out; a 計量 note says the cabin bag is weighed; checked 0 is "no checked bag".
function bagsDays(stop, model) {
  const r = bagsFor(model.bags, stop, model.me);
  if (!r) return "";
  const weighed = r.notes.some((n) => n.mark === "計量");
  const drop = cutoffs(r, stop).find((c) => c.key === "drop");
  return [
    r.cabinKg ? r.cabinKg + " kg cabin" + (weighed ? ", weighed" : "") : "",
    r.checkedKg === "0" ? "no checked bag" : r.checkedKg ? r.checkedKg + " kg checked" : "",
    drop ? "bag drop by " + drop.time : "",
  ].filter(Boolean).join(" · ");
}

function row(stop, model) {
  const { state, minutes, nextId } = model;
  const next = state === "today" && stop.id === nextId;
  const r = el("div", "r");
  r.dataset.id = stop.id;
  if (state === "used" || (state === "today" && isPast(stop, minutes, nextId))) r.classList.add("is-done");
  if (next) r.classList.add("is-next");

  // The name and the line under it: the part that opens and closes the stop.
  const body = el("div", "r-b");
  body.setAttribute("role", "button");
  body.tabIndex = 0;
  body.setAttribute("aria-expanded", "false");
  // A look-only link (issue 103): no luggage mark, no position, no ticket, nothing to tap but the row.
  const viewer = model.viewer === true;
  const bag = viewer ? null : bagKind(stop);
  if (bag) r.classList.add("is-bag");
  const title = bag ? bagName(stop) : str(stop.title);
  const near = !viewer && model.near && model.near[stop.id] ? model.near[stop.id] : null;
  if (title || next) {
    const n = el("div", "r-n");
    if (next) n.append(el("span", "tag", "こんど"));
    else if (near && near.near) n.append(el("span", "tag near", "近い"));
    if (title) n.append(title);
    body.append(n);
  }
  // A bag line: its mark and English straight under the name (発送 Bags out), nothing drawn.
  if (bag) {
    const bx = el("div", "r-fx bag");
    bx.append(el("b", "", BAG[bag].jp), " ", el("span", "", BAG[bag].en));
    body.append(bx);
  }
  // A time that cannot slip: 指定 beside the English, under the name.
  if (stop.fixed === true) {
    const fx = el("div", "r-fx");
    fx.append(el("b", "", "指定"), " ", el("span", "", "Fixed time"));
    body.append(fx);
  }
  const tix = !viewer && model.tix && model.tix[stop.id] ? model.tix[stop.id] : null;
  if (tix) {
    body.append(markLine(tix));
  }
  // A flight's bags line (Bags tab): this phone's person's allowance and the bag drop time, never on a used day.
  const bagsLine = !viewer && state !== "used" && model.bags ? bagsDays(stop, model) : "";
  if (bagsLine) {
    const bx = el("div", "r-fx bgB-d");
    bx.append(el("b", "", "荷"), " ", el("span", "", bagsLine));
    body.append(bx);
  }
  const here = next && !viewer && model.hereNext ? model.hereNext : null;
  if (here) body.append(hereRow(here.dist));
  else if (near) body.append(hereRow(near.dist));
  const lead = here ? here.lead : next ? nextLine(stop, minutes) : "";
  const detail = detailShown(stop, tix ? tix.whose : null, model.today);
  if (lead || detail) {
    const s = el("div", "r-s");
    if (lead) s.append(el("b", here && here.late ? "r-lv is-late" : "r-lv", lead));
    if (lead && detail) s.append(" ");
    if (detail) s.append(detail);
    body.append(s);
  }
  // Who paid? (#181 C): printed under the stop that has just passed, at full strength on a dimmed row.
  if (state === "today" && !viewer && model.paidAsk === stop.id) {
    r.classList.add("is-ask");
    const ask = el("button", "r-who");
    ask.type = "button";
    const jp = el("b", "", "支払");
    jp.setAttribute("aria-hidden", "true");
    const words = el("span", "", "Who paid? ");
    words.append(el("u", "", "Add expense"));
    ask.append(jp, words);
    body.append(ask);
  }
  r.append(el("div", "r-t", minutesOf(stop.time) === null ? "—" : stop.time), body, el("div", "r-j", bag ? "" : str(stop.signJp)));
  // Q4 C: Location is not on and can be asked: the next stop says so right under its leave-by line.
  if (next && !viewer && model.ask && !here) r.append(hereOff());
  // Lost? (#152 C): its own button in the middle column, never inside .r-b (a role=button).
  if (!viewer && model.out && model.out === stop.id) {
    const lost = el("button", "r-lost");
    lost.type = "button";
    const spot = str(model.outSpot);
    lost.setAttribute("aria-label", (spot ? "Meet at " + spot + ". " : "") + "Lost? Send this to the chat");
    const lj = el("b", "", "集合");
    lj.setAttribute("aria-hidden", "true");
    const sp = el("span", "");
    sp.append(el("strong", "", spot ? "Meet at " + spot : ""), el("small", "", "Lost? "));
    sp.lastChild.append(el("u", "", "Send this to the chat"));
    lost.append(lj, sp);
    r.classList.add("has-lost");
    r.append(lost);
  }
  // The frame lines (写真, frame-on-cards brief 2.2): today's frames on this stop, each its own button in
  // the middle column, never inside .r-b. Never on a look-only link.
  const frs = !viewer && model.frames && Array.isArray(model.frames[stop.id]) ? model.frames[stop.id] : [];
  if (frs.length) {
    r.classList.add("has-fr");
    for (const x of frs) r.append(frameLine(x));
  }
  r.append(more(stop, tix, viewer));
  return r;
}

// One frame's line: 写真 Frame 09 · its words · until 13:30 (or added, dimmed). A button: it opens
// Photos on that frame (the Days view and the stub see to the tap). Words by textContent.
export function frameLine(x) {
  const b = el("button", "r-fr" + (x.done ? " is-done" : ""));
  b.type = "button";
  b.dataset.frame = String(x.n);
  const nn = String(x.n).padStart(2, "0");
  const small = x.done ? "added" : str(x.when);
  b.setAttribute("aria-label", "Frame " + nn + ". " + str(x.text) + ". " + (small ? small + ". " : "") + "Open Photos.");
  const jp = el("b", "", "写真");
  jp.setAttribute("aria-hidden", "true");
  const sp = el("span");
  sp.append(el("strong", "", "Frame " + nn), " · " + str(x.text));
  if (small) sp.append(" ", el("small", "", "· " + small));
  b.append(jp, sp);
  return b;
}

// Drawn once per day, place and mark; a redraw reuses the string.
const stamps = new Map();

// A used day's gate stamp, the same on every phone: seeded from the date's
// digits; its place the day's last station, else the city.
function gate(day, h, mark) {
  const seed = Number(day.date.replace(/-/g, "")) || 1;
  const place = str(day.toJp) || h.city;
  const key = seed + "|" + place + "|" + mark;
  if (!stamps.has(key)) {
    stamps.set(key, { svg: gateStampSVG(seed, place, gateDate(day.date), mark), rot: (-14 + rng(seed)() * 22).toFixed(1) + "deg" });
  }
  const { svg, rot } = stamps.get(key);
  const insp = el("div", "insp");
  insp.style.setProperty("--rot", rot);
  insp.innerHTML = svg; // escaped by gateStampSVG
  return insp;
}

// The right-hand side of the date row: 当日限り有効, or on Day 1 before the
// trip how many days until it is valid.
function validity(number, toGo) {
  if (number === 1 && toGo > 0) {
    const s = el("span", "", "あと" + toGo + "日");
    s.append(el("i", "", toGo === 1 ? "Valid tomorrow" : "Valid in " + toGo + " days"));
    return s;
  }
  return el("span", "", "当日限り有効");
}

// Under the date, on the day whose stamp is open and not yet pressed: a line
// that opens the stamp book (the Days view sees to the tap).
function stampLine() {
  const b = el("button", "tk-stampline");
  b.type = "button";
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle class="d" cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="4.2"/></svg>';
  b.append(el("span", "", "Today’s stamp is open"), el("i", "", "›"));
  return b;
}

// 現在地, "you are here": the red box printed wherever the phone's position was used.
export function hereBox() {
  return el("span", "here", "現在地");
}

// 現在地 and a distance, boxed under a stop's name like 指定. Where it has to
// wrap (a narrow phone), only after the dot: "1.2 km ·" / "20 min on foot".
function hereRow(text) {
  const fx = el("div", "r-fx at");
  const kept = text.replace(/ /g, "\u00a0").replace("\u00a0·\u00a0", "\u00a0· ");
  fx.append(hereBox(), el("span", "dist", kept));
  return fx;
}

// "現在地 From here? Turn on" (Q4 C): under the next stop's leave-by line, in
// the place where the 現在地 distance prints once Location is on. A button in
// the middle column, never inside .r-b (a role=button); the hollow 現在地 box
// reads as "not on". The Days view sees to the tap.
function hereOff() {
  const b = el("button", "r-hereoff");
  b.type = "button";
  b.setAttribute("aria-label", "Use where you are for leave-by times. Turn on");
  const box = el("span", "here is-off", "現在地");
  box.setAttribute("aria-hidden", "true");
  const words = el("span", "", "From here? ");
  words.append(el("u", "", "Turn on"));
  b.append(box, words);
  return b;
}

// 宿泊 Tonight and the stay's name: a button that opens the hotel card.
// tag: { kind, label, saved, n, total, state } when the stay has a booking
// (look A, 予約票): 券 and how it stands under the name, and the night in
// plain type on the right ("1 / 3泊"). Without it the row is as it always was.
// viewer (issue 103): the same drawing as a div: nothing to open, not focusable.
function stayRow(stay, tag = null, viewer = false) {
  const b = el(viewer ? "div" : "button", "tk-stay");
  if (!viewer) {
    b.type = "button";
    b.dataset.stay = stay.id;
  }
  const label = el("span", "tk-stay-l");
  label.append(el("b", "", "宿泊"), el("span", "", "Tonight"));
  b.append(label);
  const name = str(stay.name) || str(stay.nameJp);
  if (!tag || viewer) {
    if (name) b.append(el("span", "tk-stay-n", name));
    return b;
  }
  b.classList.add("has-bk");
  const mid = el("span");
  if (name) mid.append(el("span", "tk-stay-n", name));
  const fx = el("span", "r-fx");
  const pics = tag.kind === "pics";
  fx.append(el("b", pics && !tag.saved ? "is-dash" : "", "券"), el("span", "", !pics ? "Reference only" : "Booking · " + (tag.saved ? "on this phone" : "needs signal once")));
  mid.append(fx);
  const nt = el("span", "tk-stay-nt", nightsShort(tag));
  nt.setAttribute("aria-hidden", "true");
  b.append(mid, nt);
  const nights = nightsLong(tag).toLowerCase();
  b.setAttribute("aria-label", "Tonight: " + name + ". Booking, " + nights + ".");
  return b;
}

const hhmm = (n) => String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");

// A clock face at this many minutes past midnight (numbers only, no text).
function clockFace(minutes) {
  const hh = Math.floor(minutes / 60);
  const mm = minutes % 60;
  const ha = ((hh % 12) + mm / 60) * 30;
  const ma = mm * 6;
  let ticks = "";
  for (let i = 0; i < 12; i++) ticks += '<path d="M22 4.5v' + (i % 3 ? 2.2 : 4) + '" transform="rotate(' + i * 30 + ' 22 22)"/>';
  const wrap = el("span", "zc-face");
  wrap.innerHTML = '<svg viewBox="0 0 44 44" aria-hidden="true" focusable="false"><circle cx="22" cy="22" r="20" fill="#fff" stroke="#15120F" stroke-width="2.4"/><g stroke="#15120F" stroke-width="1.5">' + ticks +
    '</g><path d="M22 22V11.5" stroke="#15120F" stroke-width="3" stroke-linecap="round" transform="rotate(' + ha + ' 22 22)"/><path d="M22 22V6.5" stroke="#15120F" stroke-width="1.8" stroke-linecap="round" transform="rotate(' + ma + ' 22 22)"/><circle cx="22" cy="22" r="2.2" fill="#D63C1E"/></svg>';
  return wrap.firstChild;
}

// One clock and its words: 現地 Eastern 07:00, or 日本 Japan 21:00 水 Wed.
function zoneClock(jp, en, minutes, wd, dim) {
  const c = el("div", dim ? "zc is-dim" : "zc");
  c.setAttribute("aria-hidden", "true");
  const words = el("div");
  const small = el("small", "", jp);
  small.append(el("i", "", en));
  const b = el("b", "", hhmm(minutes));
  if (wd) b.append(el("em", "", wd));
  words.append(small, b);
  c.append(clockFace(minutes), words);
  return c;
}

// T1 現地時刻: the two clocks (only while the day is today) and the line.
function zoneStrip(zone) {
  const zs = el("div", "zs");
  const c = zone.clocks;
  if (c) {
    const wd = weekdayOf(c.japanDate);
    zs.append(zoneClock("現地", zone.word, c.local, "", false), zoneClock("日本", "Japan", c.japan, wd.jp + " " + wd.en, true));
    zs.append(el("span", "zs-vh", "Local time " + hhmm(c.local) + ", " + zone.word + ". Japan " + hhmm(c.japan) + ", " + wd.long + "."));
  } else {
    zs.classList.add("is-say");
  }
  const say = el("p", "zs-say");
  say.append(el("b", "", "現地"), "Times on this ticket are local, " + zone.word + ".");
  zs.append(say);
  return zs;
}

// 前夜: the evening before, a strip at the head of the day after it.
function eveStrip(eve, model) {
  const d = el("div", "eve");
  const h = el("div", "eve-h");
  const left = el("span");
  left.append(el("b", "", "前夜"), "The evening before · " + dayHead(eve.date).en);
  h.append(left);
  if (eve.local) h.append(el("span", "", "現地"));
  const rows = el("div", "rows");
  const judged = { state: eve.state, minutes: eve.minutes, nextId: eve.nextId, today: model.today, tix: model.tix, hereNext: eve.hereNext || null, ask: !!model.ask, viewer: model.viewer === true, frames: model.frames || null };
  rows.append(...eve.stops.map((stop) => row(stop, judged)));
  d.append(h, rows);
  if (eve.stay) d.append(stayRow(eve.stay, eve.stayTag || null, model.viewer === true));
  return d;
}

// The meal line (option B): three boxes, 朝食 昼食 夕食, between the
// perforation and the stops. A box with picks is a button (the Days view
// opens its slip); a meal that needs no pick, or has no row, is a div.
// model.meals: mealsFor(...) (js/meals.js); model.mealNow: mealNow(...).
export function mealStripEl(model) {
  const now = model.mealNow || { next: null, past: [] };
  const strip = el("div", "ms");
  strip.setAttribute("role", "group");
  strip.setAttribute("aria-label", "Meals");
  for (const entry of model.meals) {
    const open = !entry.status && entry.picks.length > 0;
    const c = el(open ? "button" : "div", "ms-c");
    if (open) c.type = "button";
    if (entry.status) c.classList.add("is-st");
    if (now.past.includes(entry.meal)) c.classList.add("is-past");
    const next = now.next === entry.meal;
    if (next) {
      c.classList.add("is-next");
      c.setAttribute("aria-current", "true");
    }
    c.dataset.meal = entry.meal;
    const [jp, en] = MEAL_LABEL[entry.meal];
    const label = el("small");
    label.append(el("b", "", jp), en);
    c.append(label);
    const w = boxWords(entry);
    if (w.main) c.append(el("strong", "", w.main));
    if (w.sub) c.append(el("i", "", w.sub));
    if (open) c.setAttribute("aria-label", boxLabel(entry, next));
    strip.append(c);
  }
  return strip;
}

export function ticketEl(model) {
  const { day, number, header: h, stops, mark, tripName, state, toGo } = model;
  const viewer = model.viewer === true;
  // A look-only link (issue 103) prints no fare, no meal line, no luggage and no stamp line.
  const total = viewer ? 0 : model.total;
  const bag = viewer ? null : model.bag;
  const date = day.date;
  const tk = el("article", "tk");
  // The line's colour; without a valid one the band stays neutral (css/days.css).
  if (h.colour) {
    tk.style.setProperty("--line", h.colour);
    tk.style.setProperty("--line-ink", h.ink);
  }

  const head = el("div", "tk-head");
  const kind = el("div", "tk-kind");
  const k = el("span", "", "一日乗車券");
  k.append(el("i", "", "1-Day Ticket"));
  const fare = el("span", "fare", total > 0 ? yen(total) : "");
  // The day's spending says what it is (#174 A).
  if (total > 0) {
    const w = el("small", "", "支出");
    w.append(el("i", "", "Spent"));
    fare.prepend(w);
  }
  kind.append(k, fare);
  head.append(kind, route(h, tripName));
  if (h.title) head.append(el("div", "tk-title", h.title));
  const dh = dayHead(date);
  const when = el("span", "", dh.jp);
  when.append(el("i", "", dh.en));
  const dateRow = el("div", "tk-date");
  dateRow.append(when, validity(number, toGo));
  head.append(dateRow);
  if (model.stampOpen && !viewer) head.append(stampLine());
  if (model.zone) head.append(zoneStrip(model.zone));
  if (state === "used") head.append(gate(day, h, mark));

  const rows = el("div", "rows");
  if (stops.length) rows.append(...stops.map((stop) => row(stop, model)));
  else rows.append(el("div", "r-none", "Nothing planned yet."));

  // Pack tonight: the bag that goes in the morning (a send tomorrow before noon), on a day not yet used.
  if (state !== "used" && bag) {
    for (const p of bag.pack) {
      const pr = el("div", "r is-bag is-pack");
      const pb = el("div", "r-b");
      const px = el("div", "r-fx bag");
      const what = str(p.what);
      px.append(el("b", "", "荷造"), " ", el("span", "", (what ? what + " goes tomorrow" : "Bags go tomorrow") + (p.time ? ", " + p.time : "")));
      pb.append(el("div", "r-n", "Pack tonight"), px, el("div", "r-s", (p.back ? "It is back on " + dayHead(p.back).en + ". " : "") + "Keep an overnight bag with you."));
      pr.append(el("div", "r-t", "今夜"), pb, el("div", "r-j"));
      rows.append(pr);
    }
  }

  const foot = el("div", "tk-foot");
  foot.append(el("span", "", issueLine(date, number, mark)), el("span", "", "Good for this day only"));

  // A used day is punched on the perforation, clear of the print.
  const perf = el("div", "tk-perf");
  if (state === "used") perf.append(el("span", "punch"));
  tk.append(band(h, number));
  if (model.eve && model.eve.stops.length) tk.append(eveStrip(model.eve, model));
  tk.append(head, perf);
  if (model.meals && !viewer) tk.append(mealStripEl(model));
  // On its way: a bag sent ahead, between the send and its arrival (not on a used day).
  if (state !== "used" && bag) {
    for (const t of bag.transit) {
      const line = el("div", "tk-bagline");
      const sp = el("span", "");
      sp.append("On its way: " + str(t.what) + ". ", el("strong", "", (t.where ? t.where + ", " : "") + dayHead(t.date).en + "."));
      line.append(el("b", "", "輸送中"), sp);
      tk.append(line);
    }
  }
  tk.append(rows);
  // A stay typed into the Sheet by hand with no id cannot be opened: no row.
  const stay = model.stay;
  // ＋ Add a stop: after the day's stops, before the night's stay. Never on a look-only link.
  if (!viewer) {
    const add = el("button", "tk-add", "＋ Add a stop");
    add.type = "button";
    add.dataset.date = date;
    tk.append(add);
  }
  if (stay && typeof stay.id === "string" && stay.id) tk.append(stayRow(stay, model.stayTag || null, viewer));
  tk.append(foot);
  return tk;
}
