/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Settings in the corner (look C, Mo 2026-12-11): the person's seal (their
// picture, else their initials) at the top right of each screen's head, with
// the word Settings under it. A tap opens the Settings sheet (js/views/you.js).
//
// mountSettingsSeal(store, { id, onOpen }) -> the button
// - One per screen (Days, To-do, Tickets, Wrapped, Money); js/app.js puts each
//   in its screen's head and says, with the class has-seal on the phone,
//   whether any shows (a trip loaded, not a view-only link). css/base.css
//   shows them only where the bar is at the foot: in the rail the Settings
//   key stands in the rail instead.
// - onOpen(button): the tap; the button is where focus goes back to.
// - The ring is decoration (aria-hidden): the button's name is "Settings".
//   With no one chosen yet on this phone the ring is empty (dashed).

import { fillSeal } from "../picture.js";

export const SETTINGS_WORD = "Settings";

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

// The person this phone is, or null.
const meOf = (s) => (s && Array.isArray(s.people) ? s.people.find((p) => p && p.name === s.me) || null : null);

export function mountSettingsSeal(store, { id, onOpen = () => {} } = {}) {
  const b = el("button", "set-seal");
  b.type = "button";
  if (id) b.id = id;
  b.setAttribute("aria-haspopup", "dialog");
  const ring = el("span", "seal-r");
  ring.setAttribute("aria-hidden", "true");
  b.append(ring, el("span", "seal-w", SETTINGS_WORD));
  let drawn = null;
  function draw(s) {
    const me = meOf(s);
    const sig = me ? JSON.stringify([me.name, me.initials || "", typeof me.photo === "string" ? me.photo : ""]) : "";
    if (sig === drawn) return;
    drawn = sig;
    ring.classList.toggle("is-none", !me);
    if (me) fillSeal(ring, me, me.name);
    else {
      ring.classList.remove("has-pic");
      ring.textContent = "";
    }
  }
  draw(store.state);
  store.subscribe(draw);
  b.addEventListener("click", () => onOpen(b));
  return b;
}
