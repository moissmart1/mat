/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The hotel card: where you sleep, to hold up to a taxi driver. A sheet on
// the ticket's own stock, opened from a ticket's stay row.
//
// mountStayCard(root, store, { driver, where }) -> { open(stayId), close(restoreFocus), isOpen() }
// root is the phone. The card draws from store.state.stays only, so it opens
// with no signal; nothing is fetched. It redraws on every store change while
// open, and closes itself when its stay is gone. The name and the address are
// large, in Japanese when there is Japanese; under them ここまでお願いします
// (Please take me here.), the note, a map link and the booking link. A stay's optional photo comes
// first, as a stop's does on its ticket. Text from
// the Sheet goes in with textContent; a link only through safeHref.
//
// 運転手さんへ Show to driver: when the stay has a Japanese name or address,
// the card's one bold key opens the driver's screen (js/views/driver.js,
// mounted once by the app and handed in as `driver`) with 宿泊 and the stay's
// name in its dark bar. Done, Escape and the scrim close it, back to the card
// (inert while the screen is up). Closing the card closes it too; a stay that
// loses its Japanese closes it.
//
// With a usable position (js/where.js) and the stay's coordinates, the card
// also says how far (up to 50 km): 現在地 2.4 km from here. Otherwise nothing
// is added. While the card is open it looks again every 15 seconds, so a
// distance from a position no longer usable is taken off.
//
// The booking (look A, 予約票): Edit is always the last key under the note
// (onEdit(stayId): the app closes the card and opens Edit stay). When the stay
// has a booking (js/tickets.js stayMark: pictures, or the facts alone), a
// ruled form closes the name and address block: 予約 Booking, the dates, the
// booking number (or the pages, or the name on it) and the night (by clock, in
// the trip's zone). Under 運転手さんへ is 予約票 Show booking
// (onBooking(stayId, button): the app holds the booking up, js/views/stub.js)
// and a line saying whether its pictures are on this phone. Only rules and
// type, no drawn objects. Without a booking the card is as it was, plus Edit.
//
// 電話 Call (#171): when the stay has a phone, a key beside Map and Booking
// dials it (tel:, digits and a leading + only in the link).
//
// 記入用 For forms (issue 88, look A): when the stay has an address in Latin
// letters (addressEn) or a phone, the card ends, after a tear line, with the
// arrival card's two boxes, each with its own Copy: the stay's name and that
// address (the name once: left off when a comma part of the address is it), and the
// phone as typed. Copy copies exactly what its box shows and says Copied ✓
// for 2 s, or Not copied (the text is then selected, to copy by hand). The
// driver's screen is not given either: it stays Japanese only.
//
// 入室方法 How to get in (issue 136, look C, the red-ruled box): on a self
// check-in stay only (stay.selfCheckin), the entry the owner typed in Edit
// stay, its first line (the door code) large and the lines after it under
// it, with no signal like the rest of the card. On the arrival night (the
// night in force, by the card's own night rule, is the first night) it is
// the first thing in the card; on
// other days it sits under the booking form (or the address). Empty, it says
// the code is not in MAT, and on the owner's phone only (js/check.js
// ownerOf) offers Type it in (onEdit(stayId, "entry"): Edit stay, scrolled to
// Getting in). The entry goes in with textContent only.

import { safeHref, stayMapsUrl, stayDistance, tripNow, nightOf, staySpan } from "../plan.js";
import { copyText } from "../clip.js";
import { stayMark } from "../tickets.js";
import { nightsShort, nightsLong, nightLabel, stayArrow, cardCell, entryWords } from "../staywords.js";
import { ownerOf } from "../check.js";
import { keyJp } from "../keyjp.js";

const MARKUP = `
<div class="sheet-top"><span>Where you sleep<i>宿泊</i></span><button type="button" id="stayDone">Done</button></div>
<div class="sy" id="stayBody"></div>`;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const str = (v) => (typeof v === "string" ? v.trim() : "");

function link(cls, text, href) {
  const a = el("a", cls, text);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}

// A photo address that failed to load is not drawn again (this visit).
const failedPhotos = new Set();

const RECHECK_MS = 15000;

// The booking form on the card: a ruled block, the dates and the booking's
// number, and the night.
function bookingForm(stay, tag) {
  const form = el("div", "bk-form");
  form.setAttribute("role", "group");
  form.setAttribute("aria-label", "Booking");
  const head = el("div", "bk-hd");
  const title = el("span");
  const jpTitle = el("span", "", "予約");
  jpTitle.setAttribute("aria-hidden", "true");
  title.append(jpTitle, " Booking");
  head.append(title);
  const arrow = stayArrow(stay);
  if (arrow) {
    const dates = el("i");
    const seen = el("span", "", arrow);
    seen.setAttribute("aria-hidden", "true");
    dates.append(seen, el("span", "bk-vh", staySpan(stay)));
    head.append(dates);
  }
  const short = nightsShort(tag.night);
  const grid = el("div", "bk-g" + (short ? "" : " is-one"));
  const cell = cardCell(stay, tag.mark);
  const left = el("div");
  const lsmall = el("small");
  const ljp = el("span", "", cell.jp);
  ljp.setAttribute("aria-hidden", "true");
  lsmall.append(ljp, el("i", "", cell.en));
  left.append(lsmall, el("b", "", cell.value));
  grid.append(left);
  if (short) {
    const right = el("div");
    const rsmall = el("small", "", "泊");
    rsmall.setAttribute("aria-hidden", "true");
    rsmall.append(el("i", "", nightLabel(tag.night)));
    const rb = el("b", "", short);
    rb.setAttribute("aria-hidden", "true");
    right.append(rsmall, rb, el("span", "bk-vh", nightsLong(tag.night)));
    grid.append(right);
  }
  form.append(head, grid);
  return form;
}

// 入室方法 How to get in (issue 136): the red-ruled box for one self
// check-in stay's words (staywords.js entryWords). owner: Type it in is drawn
// when it is empty.
export function entryBox(w, owner, door = false) {
  const box = el("div", "en-box" + (w.none ? " is-none" : "") + (w.when === "tonight" ? "" : " is-low"));
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "How to get in");
  const head = el("div", "en-k");
  const title = el("span");
  const jp = el("span", "", "入室方法");
  jp.setAttribute("aria-hidden", "true");
  title.append(jp, " How to get in");
  head.append(title, el("i", "", w.head));
  const inside = el("div", "en-in");
  if (w.none) inside.append(el("b", "en-none", w.none));
  else inside.append(el("b", "en-code" + (w.long ? " is-long" : ""), w.code));
  if (w.how) inside.append(el("span", "en-how", w.how));
  const foot = el("div", "en-kept");
  if (w.none) {
    foot.append(el("span", "", w.foot));
    if (owner) {
      const key = el("button", "en-type", "Type it in");
      key.type = "button";
      foot.append(key);
    }
  } else foot.textContent = w.foot;
  // On the door's paper its own foot takes the place of "On this phone…".
  if (door && !w.none) box.append(head, inside);
  else box.append(head, inside, foot);
  return box;
}

// The arrival-night paper (#183 L2 C): the code, the address, Show to driver
// and Map, one paper for Days' slip. stay: the stay; entry: entryWords or null
// (a front-desk stay: no red box, the name and address lead); owner: this
// phone is the owner's (Type it in). Everything goes in as text.
export function doorPaper(stay, entry, owner = false) {
  const p = el("div", "door-paper");
  // A long note is cut at four lines; the rest is on the Hotel card.
  let words = entry;
  const lines = entry && !entry.none && entry.how ? entry.how.split("\n") : [];
  if (lines.length > 4) words = { ...entry, how: lines.slice(0, 3).join("\n") + "\n… more on the Hotel card" };
  if (words) p.append(entryBox(words, owner, true));
  const jp = str(stay.nameJp);
  const adJp = str(stay.addressJp);
  const ad = el("div", "door-ad");
  ad.append(el("b", "", jp || str(stay.name)));
  const adr = adJp || str(stay.addressEn);
  if (adr) ad.append(el("span", "", adr));
  p.append(ad);
  const keys = el("div", "door-keys");
  if (jp || adJp) {
    const drv = el("button", "door-k1");
    drv.type = "button";
    drv.append(keyJp("運転手さんへ"), "Show to driver");
    drv.setAttribute("aria-label", "運転手さんへ Show to driver");
    keys.append(drv);
  }
  const map = stayMapsUrl(stay);
  if (map) {
    const m = link("door-k2", "", map);
    m.append(keyJp("地図", true), " Map ↗");
    keys.append(m);
  }
  if (keys.children.length === 1) keys.classList.add("is-one");
  if (keys.children.length) p.append(keys);
  const foot = el("div", "door-foot");
  const card = el("button", "door-card");
  card.type = "button";
  card.append("Phone, booking: ", el("u", "", "Hotel card"));
  const inKey = el("button", "door-in");
  inKey.type = "button";
  inKey.setAttribute("aria-label", "We are in. Put this away");
  const seal = el("i", "", "済");
  seal.setAttribute("aria-hidden", "true");
  inKey.append(seal, "We’re in");
  foot.append(card, inKey);
  p.append(foot);
  return p;
}

// The card's contents for one stay. far: "2.4 km from here", or "".
// tag: { mark, night } when the stay has a booking, else null.
// entry: entryWords for a self check-in stay, else null; owner: this phone is the owner's.
function card(stay, far = "", tag = null, entry = null, owner = false) {
  const nodes = [];
  // On the arrival day how to get in comes first, above the photo and the name.
  if (entry && entry.when === "tonight") nodes.push(entryBox(entry, owner));
  const photo = safeHref(stay.photo);
  if (photo && !failedPhotos.has(photo)) {
    const img = el("img", "sy-ph");
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => {
      failedPhotos.add(photo);
      img.remove();
    }, { once: true });
    img.src = photo;
    nodes.push(img);
  }
  const jp = str(stay.nameJp);
  const en = str(stay.name);
  const big = jp || en;
  if (big) nodes.push(el("div", "sy-name", big));
  if (jp && en) nodes.push(el("div", "sy-en", en));
  const address = str(stay.addressJp);
  if (address) nodes.push(el("div", "sy-ad", address));
  if (tag) nodes.push(bookingForm(stay, tag));
  // Other days: under the booking form, or the address.
  if (entry && entry.when !== "tonight") nodes.push(entryBox(entry, owner));
  const ask = el("div", "sy-ask");
  ask.append(el("b", "", "ここまでお願いします"), el("span", "", "Please take me here."));
  nodes.push(ask);
  const note = str(stay.note);
  if (note) nodes.push(el("div", "sy-note", note));
  const btns = el("div", "r-btns");
  const map = stayMapsUrl(stay);
  if (map) {
    const m = link("r-map sy-map", "", map);
    m.append(keyJp("地図", true), " Map ↗");
    btns.append(m);
  }
  const booking = safeHref(stay.link);
  if (booking) btns.append(link("r-map alt", "Booking ↗", booking));
  // Call the stay (#171): its phone as a tel: link, digits and a leading + only.
  const tel = telHref(stay.phone);
  if (tel) {
    const call = el("a", "r-map alt sy-tel");
    call.append(keyJp("電話", true), " Call");
    // The number it dials, as typed (#179 A): the same text as For forms.
    call.append(el("b", "sy-telno", str(stay.phone).trim()));
    call.href = tel;
    call.setAttribute("aria-label", "Call " + (str(stay.name) || str(stay.nameJp) || "the stay") + ", " + str(stay.phone));
    btns.append(call);
  }
  const compass = el("button", "r-map alt sy-cp");
  compass.append(keyJp("方位", true), " Compass");
  compass.type = "button";
  btns.append(compass);
  // Edit stay: always the last key, so the row is always drawn.
  const edit = el("button", "r-edit", "Edit");
  edit.type = "button";
  edit.setAttribute("aria-label", "Edit stay");
  btns.append(edit);
  nodes.push(btns);
  if (jp || address) {
    const drv = el("button", "drv");
    drv.type = "button";
    const words = el("span");
    words.append(keyJp("運転手さんへ"), "Show to driver");
    const arrow = el("i", "", "›");
    arrow.setAttribute("aria-hidden", "true");
    drv.append(words, arrow);
    drv.setAttribute("aria-label", "運転手さんへ Show to driver");
    nodes.push(drv);
  }
  if (tag) {
    const key = el("button", "bk-key");
    key.type = "button";
    const words = el("span");
    words.append(keyJp("予約票"), "Show booking");
    const nl = nightsLong(tag.night);
    const goes = el("i", "", nl ? nl + " ›" : "›");
    goes.setAttribute("aria-hidden", "true");
    key.append(words, goes);
    key.setAttribute("aria-label", "Show booking" + (nl ? ", " + nl.toLowerCase() : ""));
    nodes.push(key);
    const line = el("div", "sy-tkline");
    const m = tag.mark;
    line.append(el("b", m.kind === "pics" && !m.saved ? "is-dash" : "", "券"), el("span", "", m.kind === "ref" ? "Reference only" : m.label + " · " + (m.saved ? "on this phone" : "needs signal once")));
    nodes.push(line);
  }
  if (far) {
    const d = el("div", "sy-dist");
    d.append(el("span", "here", "現在地"), el("span", "dist", far));
    nodes.push(d);
  }
  const forms = forForms(stay);
  if (forms) nodes.push(forms);
  return nodes;
}

// A phone number as a tel: link (#171): its digits, with a + only when the
// number starts with one; an extension ("ext. 2", "extension 2", "x2") and
// anything after it left off, and a "(0)" after a country code dropped (fix
// round 1, M4); "" when fewer than 6 or more than 20 digits are there to dial.
export function telHref(phone) {
  const v = str(phone).split(/\bext(?:ension)?\b\.?|\bx\s*\d/i)[0].replace(/^(\+\d{1,3})[\s-]*\(0\)/, "$1").trim();
  const digits = v.replace(/\D/g, "");
  if (digits.length < 6 || digits.length > 20) return "";
  return "tel:" + (v.startsWith("+") ? "+" : "") + digits;
}

// The address box's text: the stay's name, a comma, the address; the address
// alone when one of its comma parts is the name (in any case). A name that is
// only a piece of a part ("Gion" in "Gion-machi") is still put first.
export function formsAddress(stay) {
  const address = str(stay.addressEn);
  const name = str(stay.name).toLowerCase();
  if (!address) return "";
  if (!name || address.split(",").some((part) => part.trim().toLowerCase() === name)) return address;
  return str(stay.name) + ", " + address;
}

// One ruled box: its small caption, the value, its Copy key.
function formsBox(which, jp, en, value) {
  const box = el("div", "sy-box");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", en);
  box.append(el("span", "sy-cap", jp + " " + en), el("span", "sy-v", value));
  const key = el("button", "", "Copy");
  key.type = "button";
  key.dataset.copy = which;
  key.setAttribute("aria-live", "polite");
  box.append(key);
  return box;
}

// 記入用 For forms, or null when the stay has neither.
function forForms(stay) {
  const address = formsAddress(stay);
  const phone = str(stay.phone);
  if (!address && !phone) return null;
  const part = el("div", "sy-ff");
  const head = el("div", "sy-ff-h");
  const jp = el("b", "", "記入用");
  jp.setAttribute("aria-hidden", "true");
  head.append(jp, "For forms", el("small", "", "What the arrival card asks for"));
  part.append(head);
  if (address) part.append(formsBox("address", "日本の連絡先", "Address in Japan", address));
  if (phone) part.append(formsBox("phone", "電話番号", "Phone", phone));
  return part;
}

// What the driver's screen (js/views/driver.js) shows for one stay.
export const driverWhat = (stay) => ({ mark: "宿泊", title: str(stay.name) || str(stay.nameJp), nameJp: stay.nameJp, addressJp: stay.addressJp });

export function mountStayCard(root, store, { driver = null, where = null, keep = null, clock = null, onCompass = () => {}, onEdit = () => {}, onBooking = () => {} } = {}) {
  const scrim = el("div", "scrim");
  scrim.id = "stayScrim";
  scrim.hidden = true;
  const sheet = el("div", "sheet stay");
  sheet.id = "stay";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "Where you sleep");
  sheet.inert = true;
  sheet.innerHTML = MARKUP;
  root.append(scrim, sheet);

  const body = sheet.querySelector("#stayBody");
  const done = sheet.querySelector("#stayDone");
  let stayId = null;
  let opener = null;
  let backTo = null; // the door's Hotel card key, when the card was opened from it
  let shown = ""; // what the card was last drawn from
  let recheck = null; // while open: is the distance still from a usable position?

  // The driver's screen, over the card (js/views/driver.js, mounted once by
  // the app). mine: it is up for this card, which stays inert under it.
  let mine = false;
  if (driver) driver.onChange((on) => {
    if (!mine) return; // a stop's screen: not this card's business
    if (!on) mine = false;
    sheet.inert = !isOpen() || on;
  });
  const driverOpen = () => mine && !!driver && driver.isOpen();
  function openDriver() {
    const stay = current();
    if (!stay || !driver || driver.isOpen()) return;
    mine = true;
    // Done, Escape or the scrim: back to the card's key (as it is drawn then).
    if (!driver.open(driverWhat(stay), () => (isOpen() ? sheet.querySelector(".drv") : null))) mine = false;
  }
  const closeDriver = () => {
    if (driverOpen()) driver.close(false);
  };
  // Copy in For forms: what its box shows. Copied ✓ (or Not copied) for 2 s.
  const COPIED_MS = 2000;
  async function copyBox(key) {
    if (key.dataset.busy) return;
    const value = key.parentElement.querySelector(".sy-v");
    key.dataset.busy = "1";
    const ok = await copyText(value.textContent);
    if (!key.isConnected) return;
    key.textContent = ok ? "Copied ✓" : "Not copied";
    key.classList.toggle("is-done", ok);
    if (!ok) {
      try {
        getSelection().selectAllChildren(value);
      } catch {
        // no selection here: the text is still there to select by hand
      }
    }
    setTimeout(() => {
      delete key.dataset.busy;
      key.textContent = "Copy";
      key.classList.remove("is-done");
    }, COPIED_MS);
  }
  body.addEventListener("click", (ev) => {
    const copyKey = ev.target.closest("[data-copy]");
    if (copyKey) copyBox(copyKey);
    else if (ev.target.closest(".sy-cp") && stayId) onCompass(stayId);
    else if (ev.target.closest(".drv")) openDriver();
    else if (ev.target.closest(".r-edit") && stayId) onEdit(stayId);
    else if (ev.target.closest(".en-type") && stayId) onEdit(stayId, "entry");
    else if (ev.target.closest(".bk-key") && stayId) onBooking(stayId, ev.target.closest(".bk-key"));
  });

  const current = () => (store.state.stays || []).find((s) => s && s.id === stayId && !s.deleted) || null;
  const isOpen = () => sheet.classList.contains("is-open");
  // The booking: { mark, night } when the stay has a booking (pictures or
  // facts), else null. The night by the trip's clock, in its zone.
  function tagOf(stay) {
    const s = store.state;
    const mark = s.ticketsReady === false ? null : stayMark(stay, s.tickets, (id) => !!keep && keep.have(id));
    if (!mark) return null;
    // By the Days clock (a day in its own zone is that place's).
    const now = tripNow(s, clock ? clock.now() : Date.now());
    return { mark, night: nightOf(stay, { today: now.date, minutes: now.minutes }) };
  }

  function render() {
    // The trip was taken off this phone: the card closes and nothing of it stays drawn.
    if (store.state.status === "nokey") {
      close(false);
      body.replaceChildren();
      shown = "";
      return;
    }
    if (!isOpen()) return;
    const stay = current();
    if (!stay) {
      close(false);
      return;
    }
    // Redrawn with the stay's words; closed when it lost its Japanese.
    if (driverOpen()) driver.update(driverWhat(stay));
    const far = where ? stayDistance(stay, where.current()) : "";
    const tag = tagOf(stay);
    // The pictures, whether each is on this phone, and the night redraw it too.
    const pics = (store.state.tickets || []).filter((t) => t && t.stay === stay.id && !t.gone).map((t) => [t.id, !!keep && keep.have(t.id)]);
    // How to get in, by the trip clock's date (the same clock as the night's).
    const clockNow = tripNow(store.state, clock ? clock.now() : Date.now());
    const entry = entryWords(stay, clockNow.date, clockNow.minutes);
    const owner = ownerOf(store.state);
    const sig = JSON.stringify([stay, far, tag, pics, entry, owner]);
    if (sig === shown) return;
    shown = sig;
    // A key keeps focus across a redraw.
    const a = document.activeElement;
    const had = a && sheet.contains(a) ? [".drv", ".bk-key", ".r-edit", ".en-type", '[data-copy="address"]', '[data-copy="phone"]'].find((c) => a.matches(c)) : null;
    body.replaceChildren(...card(stay, far, tag, entry, owner));
    if (had) {
      const key = body.querySelector(had);
      if (key) key.focus({ preventScroll: true });
    }
  }

  function open(id, row = null) {
    stayId = id;
    if (!current()) {
      stayId = null;
      return false;
    }
    // From a stay row on a ticket (its day and whether the eve's), or from the arrival-night door's Hotel card key (#183).
    const pg = row ? row.closest(".pg") : null;
    opener = pg ? { date: pg.dataset.date, eve: !!row.closest(".eve") } : null;
    backTo = row && !pg && row.classList.contains("door-card") ? row : null;
    shown = "";
    sheet.classList.add("is-open");
    sheet.inert = false;
    scrim.hidden = false;
    root.classList.add("stay-open");
    if (where && !recheck) recheck = setInterval(render, RECHECK_MS);
    sheet.scrollTop = 0;
    render();
    done.focus({ preventScroll: true });
    return true;
  }

  // restoreFocus: give focus back to the stay row on the ticket in view.
  function close(restoreFocus = true) {
    if (!isOpen()) return;
    closeDriver();
    clearInterval(recheck);
    recheck = null;
    const id = stayId;
    stayId = null;
    sheet.classList.remove("is-open");
    sheet.inert = true;
    scrim.hidden = true;
    root.classList.remove("stay-open");
    if (sheet.contains(document.activeElement)) document.activeElement.blur();
    if (restoreFocus === true && backTo && backTo.isConnected) {
      backTo.focus({ preventScroll: true });
    } else if (restoreFocus === true) {
      const rows = [...root.querySelectorAll(".tk-stay")].filter((b) => b.dataset.stay === id);
      const rail = root.querySelector("#rail");
      // The row on the ticket in view: the one nearest the rail's middle.
      const mid = rail ? rail.getBoundingClientRect().left + rail.getBoundingClientRect().width / 2 : 0;
      const off = (b) => Math.abs(b.getBoundingClientRect().left + b.getBoundingClientRect().width / 2 - mid);
      rows.sort((a, b) => off(a) - off(b));
      const original = opener && rows.find(row => row.closest(".pg")?.dataset.date === opener.date && !!row.closest(".eve") === opener.eve);
      (original || rows[0])?.focus({ preventScroll: true });
    }
  }

  done.addEventListener("click", () => close());
  scrim.addEventListener("click", () => close());
  document.addEventListener("keydown", (ev) => {
    // The booking held up over the card closes first (js/views/stub.js).
    if (ev.key === "Escape" && !root.classList.contains("stub-open")) close();
  });
  store.subscribe(render);
  if (where) where.subscribe(render);
  if (keep && keep.subscribe) keep.subscribe(render);
  if (clock && clock.subscribe) clock.subscribe(render);

  return { open, close: (restoreFocus) => close(restoreFocus), isOpen };
}
