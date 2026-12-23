/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// A meal's slip (the meal line, option B): a tap on a box with picks on the
// day's ticket opens it. The reservation pad's paper (.sheet.ck), read-only:
// the meal and the day, then each pick (two at most): First pick / Or with
// its score, the name, the Japanese name, the shop's own photo when one has
// loaded, Why, Order, Walk and Know, and the keys 店員 Show staff (only with a
// Japanese name), 地図 Map ↗ and 写真 Photos on Google Maps ↗ (Maps addresses
// built on the phone, js/meals.js mapsUrl).
//
// The photo (look A, Mo's pick 2026-12-20): for a pick with a place id, its
// shop's first photo from Google Places (backend/Places.js), asked for with
// photos(ids) once the slip is open and online, one ask at a time, two places
// at most. The picture goes in only once it has loaded, under the names, with
// "Photo: {author}" (a link to the author's page when Google gives one) and
// "Google Maps" under it, and the third key reads 写真 More photos ↗ (the
// source photo on Google Maps). Never an empty frame: no signal, the feature
// off, no match, the cap reached or any error leave the slip as words and the
// Photos key (look B); a pick with a place id says "No photo without signal."
// while the phone has none. Google does not allow a photo to be kept: the
// answer is held in this module's memory for this visit only (10 minutes, so
// reopening a slip costs nothing), never written anywhere.
//
// mountMealSheet(phone, store, { onStaff, photos, now }) -> { open(date, meal, opener), close(restoreFocus), isOpen() }
// - open(date, meal, opener): false when that meal has no picks. Focus goes to
//   Close; Close, Escape and the scrim close it and give focus back to the
//   opener (an element, or a function giving one: a redraw may replace the box).
// - onStaff(pick, opener): Show staff was tapped (app.js holds up the driver's
//   card with the shop's words; closing it comes back here).
// - photos(ids) -> Promise<{ on, photos }> (the store's mealPhotos, js/app.js); none given: no photo is ever asked for.
// - now() -> ms, for the memory's ten minutes.
// - It redraws from the store on a sync and when signal comes or goes; when
//   the meal's picks are gone it closes. A photo already in the page stays.
// meal-open is on the phone while it is up (a new release waits; no arrow keys).
// Every word from the Sheet or Google goes in with textContent; an address is
// set only from what js/meals.js photoOf or mapsUrl gives.

import { mealsFor, mapsUrl, LABEL, photoOf, photoCredit } from "../meals.js";
import { dayHead } from "../format.js";
import { phoneOnline } from "../api.js";
import { keyJp } from "../keyjp.js";

// How long an answer is used again (an ok photo) or not asked again (none,
// cap, error, a failed ask); how long a picture may take to load after its ask.
const FRESH_MS = 10 * 60 * 1000;
const LOAD_MS = 6000;

// Memory, this visit only (module variables, nothing else).
// dark: an answer said the feature is off: no more asks until the page reloads.
let dark = false;
// place id -> { photo, at }: ok answers, dropped at once if the picture fails.
const shown = new Map();
// place id -> when it answered none, cap or error, or its ask failed.
const quiet = new Map();

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export function mountMealSheet(phone, store, { onStaff = () => {}, photos = null, now = () => Date.now() } = {}) {
  const scrim = el("div", "scrim");
  scrim.id = "mealScrim";
  scrim.hidden = true;
  const sheet = el("div", "sheet ck mls");
  sheet.id = "meal";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "Meal");
  sheet.inert = true;
  const head = el("div", "mls-h");
  const tag = el("span");
  const which = el("span", "mls-w");
  const mark = el("b", "", "食");
  mark.setAttribute("aria-hidden", "true");
  tag.append(mark, which);
  const day = el("strong");
  const done = el("button", "", "Close");
  done.type = "button";
  done.id = "mealClose";
  head.append(tag, day, done);
  const body = el("div", "mls-b");
  const foot = el("p", "mls-f", "Suggestions only. Nothing is booked.");
  sheet.append(head, body, foot);
  phone.append(scrim, sheet);

  let at = null; // { date, meal }
  let opener = null;
  let opened = false;
  let sig = "";
  // The picks drawn now: { pick, el, top, more, fig, photo }.
  let drawn = [];
  let asking = false;
  // Place ids whose picture is loading.
  const loading = new Set();

  const online = () => store.state.online !== false && phoneOnline();
  const freshPhoto = (id) => shown.has(id) && now() - shown.get(id).at < FRESH_MS;
  const isQuiet = (id) => quiet.has(id) && now() - quiet.get(id) < FRESH_MS;

  const entryOf = () => {
    if (!at) return null;
    const day = mealsFor(store.state.meals, at.date);
    const e = day ? day.find((x) => x.meal === at.meal) : null;
    return e && !e.status && e.picks.length ? e : null;
  };

  function pickEl(pick, i) {
    const p = el("div", "mls-pk");
    const h = el("div", "mls-pk-h");
    h.append(el("span", "", i === 0 ? "First pick" : "Or"));
    if (pick.score) h.append(el("i", "", pick.score));
    p.append(h);
    const top = el("div", "mls-top");
    const names = el("div");
    names.append(el("strong", "", pick.name || pick.nameJp));
    if (pick.nameJp && pick.name) {
      const jp = el("em", "", pick.nameJp);
      jp.lang = "ja";
      names.append(jp);
    }
    top.append(names);
    p.append(top);
    if (pick.placeId && !dark && !online()) p.append(el("div", "mls-nop", phoneOnline() ? "Can’t load the photo right now." : "No photo without signal."));
    for (const [word, text] of [["Why", pick.why], ["Order", pick.order], ["Walk", pick.walk], ["Know", pick.note]]) {
      if (!text) continue;
      const r = el("p");
      r.append(el("b", "", word), el("span", "", text));
      p.append(r);
    }
    const keys = el("div", "mls-keys");
    if (pick.nameJp) {
      const staff = el("button", "r-map mls-staff");
      staff.type = "button";
      staff.dataset.i = String(i);
      staff.append(keyJp("店員", true), " Show staff");
      keys.append(staff);
    }
    const map = el("a", "r-map alt", "地図 Map ↗");
    map.href = mapsUrl(pick);
    map.target = "_blank";
    map.rel = "noopener";
    const more = el("a", "r-map alt mls-more", "写真 Photos on Google Maps ↗");
    more.href = mapsUrl(pick);
    more.target = "_blank";
    more.rel = "noopener";
    keys.append(map, more);
    p.append(keys);
    return { pick, el: p, top, keys, more, fig: null, photo: null };
  }

  // The figure for a loaded picture: the picture, "Photo: …" and "Google Maps".
  function figureOf(pick, photo, img) {
    img.alt = "Photo of " + (pick.name || pick.nameJp);
    const fig = el("figure", "mls-fig");
    const cap = el("figcaption");
    const words = photoCredit(photo.by);
    if (words) {
      const link = photo.by[0] && photo.by[0].link;
      let by;
      if (link) {
        by = el("a", "mls-by", words);
        by.href = link;
        by.target = "_blank";
        by.rel = "noopener";
      } else {
        by = el("span", "mls-by", words);
      }
      cap.append(by);
    }
    const gm = el("span", "mls-gm", "Google Maps");
    gm.setAttribute("translate", "no");
    cap.append(gm);
    fig.append(img, cap);
    return fig;
  }

  // Puts a figure under a pick's names; the third key then opens the photo on Google Maps.
  function place(d, fig, photo) {
    const nop = d.el.querySelector(".mls-nop");
    if (nop) nop.remove();
    d.top.after(fig);
    d.fig = fig;
    d.photo = photo;
    d.more.textContent = "写真 More photos ↗";
    d.more.href = photo.page || mapsUrl(d.pick);
  }

  // Loads a picture off the page and puts it in once it has loaded, never
  // before; on an error or past the deadline nothing goes in, the address is
  // forgotten and the place is not asked about again for ten minutes.
  function load(id, photo, deadline) {
    if (loading.has(id)) return;
    loading.add(id);
    const img = document.createElement("img");
    let over = false;
    const finish = (ok) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      loading.delete(id);
      if (!ok) {
        shown.delete(id);
        quiet.set(id, now());
        img.removeAttribute("src");
        return;
      }
      const d = opened ? drawn.find((x) => x.pick.placeId === id && !x.fig) : null;
      if (!d) return;
      // Above what the person is reading: the words below keep their place.
      const above = d.el.getBoundingClientRect().top < sheet.getBoundingClientRect().top;
      const was = d.keys.getBoundingClientRect().top;
      place(d, figureOf(d.pick, photo, img), photo);
      if (above) {
        const moved = d.keys.getBoundingClientRect().top - was;
        if (moved) sheet.scrollTop += moved;
      }
    };
    const timer = setTimeout(() => finish(false), Math.max(0, deadline - now()));
    img.addEventListener("load", () => finish(true), { once: true });
    img.addEventListener("error", () => finish(false), { once: true });
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.src = photo.src;
  }

  // One ask for the open slip's places that have no answer in memory (two at
  // most), only while online and the feature is not known to be off.
  function ask() {
    if (!opened || typeof photos !== "function" || dark || asking || !online()) return;
    const ids = [];
    for (const d of drawn) {
      const id = d.pick.placeId;
      if (!id || ids.includes(id) || d.fig || loading.has(id) || freshPhoto(id) || isQuiet(id)) continue;
      ids.push(id);
    }
    if (!ids.length) return;
    const want = ids.slice(0, 2);
    const meal = JSON.stringify(at);
    asking = true;
    Promise.resolve()
      .then(() => photos(want))
      .then(
        (answer) => {
          if (answer && answer.on === false) {
            dark = true;
            return;
          }
          // The answer is kept in memory even when the slip closed or changed
          // meal since (it was paid for): only the picture is not loaded then.
          const here = opened && JSON.stringify(at) === meal;
          const list = answer && Array.isArray(answer.photos) ? answer.photos : [];
          for (const id of want) {
            const photo = photoOf(list.find((x) => x && x.id === id));
            if (!photo) {
              quiet.set(id, now());
              continue;
            }
            shown.set(id, { photo, at: now() });
            // The picture's time counts from the answer's arrival, not the ask's.
            if (here) load(id, photo, now() + LOAD_MS);
          }
        },
        () => {
          for (const id of want) quiet.set(id, now());
        },
      )
      .finally(() => {
        asking = false;
        ask();
      });
  }

  function signature(e) {
    return JSON.stringify([at, e && e.picks, online(), phoneOnline()]);
  }

  function draw() {
    const e = entryOf();
    if (!e) {
      close(false);
      return;
    }
    const next = signature(e);
    if (next === sig) return;
    sig = next;
    const hadFocus = sheet.contains(document.activeElement);
    const [, en] = LABEL[e.meal];
    which.textContent = en;
    day.textContent = dayHead(at.date).en + " · " + (e.picks.length === 2 ? "2 picks" : "1 pick");
    sheet.setAttribute("aria-label", en + ", " + dayHead(at.date).en);
    // A photo already in the page stays with its pick through the redraw.
    const had = new Map();
    for (const d of drawn) if (d.fig && !had.has(d.pick.placeId)) had.set(d.pick.placeId, d);
    drawn = e.picks.map(pickEl);
    for (const d of drawn) {
      const old = d.pick.placeId ? had.get(d.pick.placeId) : null;
      if (!old) continue;
      had.delete(d.pick.placeId);
      place(d, old.fig, old.photo);
    }
    body.replaceChildren(...drawn.map((d) => d.el));
    // A photo still fresh in memory goes back in, on load, without an ask.
    if (online()) {
      for (const d of drawn) {
        const id = d.pick.placeId;
        if (id && !d.fig && freshPhoto(id)) load(id, shown.get(id).photo, now() + LOAD_MS);
      }
    }
    if (hadFocus && opened && !sheet.contains(document.activeElement)) done.focus({ preventScroll: true });
    ask();
  }

  function open(date, meal, from = null) {
    if (typeof date !== "string" || typeof meal !== "string") return false;
    if (opened) close(false);
    at = { date, meal };
    if (!entryOf()) {
      at = null;
      return false;
    }
    opener = from;
    opened = true;
    sig = "";
    draw();
    sheet.classList.add("is-open");
    sheet.inert = false;
    scrim.hidden = false;
    phone.classList.add("meal-open");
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
    phone.classList.remove("meal-open");
    if (sheet.contains(document.activeElement)) document.activeElement.blur();
    body.replaceChildren();
    drawn = [];
    sig = "";
    at = null;
    const was = opener;
    opener = null;
    if (!restoreFocus) return;
    const back = typeof was === "function" ? was() : was;
    if (back && back.isConnected && back.getClientRects().length) back.focus({ preventScroll: true });
  }

  done.addEventListener("click", () => close());
  scrim.addEventListener("click", () => close());
  body.addEventListener("click", (ev) => {
    const staff = ev.target.closest(".mls-staff");
    if (!staff) return;
    const e = entryOf();
    const i = Number(staff.dataset.i);
    const pick = e && e.picks[i];
    if (pick) onStaff(pick, () => body.querySelector('.mls-staff[data-i="' + i + '"]') || done);
  });
  // Escape: the driver's card over it takes the key first (js/views/driver.js).
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !ev.isComposing && !ev.defaultPrevented && opened) close();
  });
  store.subscribe(() => {
    if (opened) draw();
  });
  // The phone's own word on its network: the no-signal line comes and goes with it.
  for (const name of ["online", "offline"]) {
    window.addEventListener(name, () => {
      if (opened) draw();
    });
  }

  return { open, close: (restoreFocus) => close(restoreFocus), isOpen: () => opened };
}
