/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The back-to-top button (issue #189, option D1): a round, dark, see-through
// circle with a thin arrow, standing centred above the bar (above Your next
// ticket on Days). It shows on the main screens only, once that screen
// has scrolled past THRESHOLD, and a tap glides that screen to its top.
// Nothing else is touched: on Days the tap is just a scroll the reader did
// not start through the app, so days.js takes the top as the remembered place
// (version 48) and the day does not change. Where it hides on top of a
// sheet or the undo line is css/totop.css.

import { calm } from "../fx.js";

export const THRESHOLD = 240;
// The circle shows only while the screen is being scrolled: it hides this long after the last scroll event.
export const IDLE_MS = 1500;

// Pure: shown past THRESHOLD while scrolling, or while a finger, pointer or keyboard focus is on it.
export const wanted = ({ top, scrolling, held }) => top > THRESHOLD && (!!scrolling || !!held);

const VIEWS = { days: "vDays", before: "vBefore", tickets: "vTickets", wrapped: "vWrapped", money: "vMoney" };

export function mountToTop(root, tabs) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "to-top";
  btn.setAttribute("aria-label", "Back to the top");
  btn.setAttribute("aria-hidden", "true");
  btn.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 16V4M4.5 9.5 10 4l5.5 5.5"/></svg>';
  root.append(btn);

  let scrolling = false;
  let over = false; // a finger or pointer is on it
  let timer = 0;
  const scroller = () => document.getElementById(VIEWS[tabs.tab()]);
  const update = () => {
    const view = scroller();
    const on = wanted({ top: view ? view.scrollTop : 0, scrolling, held: over || document.activeElement === btn });
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-hidden", on ? "false" : "true");
  };
  const stop = () => {
    clearTimeout(timer);
    timer = 0;
    scrolling = false;
    update();
  };
  // Scrolling now: shown, and hidden again IDLE_MS after the last scroll event.
  const wake = () => {
    scrolling = true;
    clearTimeout(timer);
    timer = setTimeout(stop, IDLE_MS);
    update();
  };
  // Something let go of it (finger, pointer, focus): if it is still showing, it gets one more idle wait.
  const released = () => (btn.classList.contains("is-on") ? wake() : update());

  // Scroll does not bubble, so it is heard on the way down; only a main screen's own scroll counts.
  root.addEventListener(
    "scroll",
    (ev) => {
      if (ev.target !== scroller()) return;
      if (scroller().scrollTop > THRESHOLD) wake();
      else stop();
    },
    { capture: true, passive: true },
  );
  tabs.onShown(stop);

  // A keyboard user tabbing to it: while hidden it cannot take focus, so Tab shows it first (past THRESHOLD).
  document.addEventListener(
    "keydown",
    (ev) => {
      const view = scroller();
      if (ev.key === "Tab" && view && view.scrollTop > THRESHOLD) wake();
    },
    true,
  );
  btn.addEventListener("pointerenter", () => { over = true; update(); });
  btn.addEventListener("pointerleave", () => { over = false; released(); });
  btn.addEventListener("pointercancel", () => { over = false; released(); });
  btn.addEventListener("focus", update);
  btn.addEventListener("blur", released);

  btn.addEventListener("click", () => {
    const view = scroller();
    over = false;
    btn.blur();
    if (view) view.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" });
    wake(); // the glide's scroll events keep it up; the top (or the idle wait) hides it
  });
  update();
  return { update };
}
