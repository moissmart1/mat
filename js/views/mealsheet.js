/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// A meal's slip (the meal line, option B): a tap on a box with picks on the
// day's ticket opens it. The reservation pad's paper (.sheet.ck), read-only:
// the meal and the day, then each pick (two at most): First pick / Or with
// its score, the name, the Japanese name, Why, Order, Walk and Know, and the keys
// 店員 Show staff (only with a Japanese name) and 地図 Map ↗ (a Maps search
// built on the phone, js/meals.js mapsUrl). An optional Commons photo of a
// pick beside its name, with its credit; a photo that fails to load (no
// signal) is left out with its credit.
//
// mountMealSheet(phone, store, { onStaff }) -> { open(date, meal, opener), close(restoreFocus), isOpen() }
// - open(date, meal, opener): false when that meal has no picks. Focus goes to
//   Close; Close, Escape and the scrim close it and give focus back to the
//   opener (an element, or a function giving one: a redraw may replace the box).
// - onStaff(pick, opener): Show staff was tapped (app.js holds up the driver's
//   card with the shop's words; closing it comes back here).
// - It redraws from the store on a sync; when the meal's picks are gone it closes.
// meal-open is on the phone while it is up (a new release waits; no arrow keys).
// Every word from the Sheet goes in with textContent; no URL is taken from it
// but a photo's (https only, and only Commons by the backend).

import { mealsFor, mapsUrl, LABEL } from "../meals.js";
import { dayHead } from "../format.js";
import { keyJp } from "../keyjp.js";

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

// A photo that failed to load is not asked for again (this visit).
const failed = new Set();

export function mountMealSheet(phone, store, { onStaff = () => {} } = {}) {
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
    let credit = null;
    if (pick.img && !failed.has(pick.img)) {
      const img = el("img", "mls-ph");
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      img.referrerPolicy = "no-referrer";
      img.addEventListener("error", () => {
        failed.add(pick.img);
        img.remove();
        if (credit) credit.remove();
        top.classList.remove("has-ph");
      }, { once: true });
      img.src = pick.img;
      top.classList.add("has-ph");
      top.append(img);
      if (pick.credit) credit = el("small", "mls-cr", pick.credit);
    }
    p.append(top);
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
    keys.append(map);
    p.append(keys);
    if (credit) p.append(credit);
    return p;
  }

  function signature(e) {
    return JSON.stringify([at, e && e.picks]);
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
    body.replaceChildren(...e.picks.map(pickEl));
    if (hadFocus && opened && !sheet.contains(document.activeElement)) done.focus({ preventScroll: true });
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

  return { open, close: (restoreFocus) => close(restoreFocus), isOpen: () => opened };
}
