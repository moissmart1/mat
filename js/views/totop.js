/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The back-to-top button (issue #189, option D1): a round, dark, see-through
// circle with a thin arrow, standing centred above the bar (above Your next
// ticket on Days). It shows on the four main screens only, once that screen
// has scrolled past THRESHOLD, and a tap glides that screen to its top.
// Nothing else is touched: on Days the tap is just a scroll the reader did
// not start through the app, so days.js takes the top as the remembered place
// (version 48) and the day does not change. Where it hides on top of a
// sheet or the undo line is css/totop.css.

import { calm } from "../fx.js";

export const THRESHOLD = 240;

const VIEWS = { days: "vDays", before: "vBefore", tickets: "vTickets", money: "vMoney" };

export function mountToTop(root, tabs) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "to-top";
  btn.setAttribute("aria-label", "Back to the top");
  btn.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 16V4M4.5 9.5 10 4l5.5 5.5"/></svg>';
  root.append(btn);

  const scroller = () => document.getElementById(VIEWS[tabs.tab()]);
  const update = () => {
    const view = scroller();
    btn.classList.toggle("is-on", !!view && view.scrollTop > THRESHOLD);
  };

  // Scroll does not bubble, so it is heard on the way down; only a main screen's own scroll counts.
  root.addEventListener(
    "scroll",
    (ev) => {
      if (ev.target === scroller()) update();
    },
    { capture: true, passive: true },
  );
  tabs.onShown(update);

  btn.addEventListener("click", () => {
    const view = scroller();
    if (view) view.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" });
  });
  update();
  return { update };
}
