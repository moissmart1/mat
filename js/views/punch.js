/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The new-day punch (effect 2B): on the first open of a new trip day a copy of
// yesterday's ticket lies over today's for a moment. A keyhole is punched
// through it by the date, the Days view jolts once, the clipped piece falls,
// then the copy tips and drops off the foot of the screen. Today's ticket is
// underneath, where the app already put it. About 2.7 s. Whether it plays, and
// its once-only mark, are js/app.js's (js/punch.js punchDue).
//
// mountPunch(daysRoot, { ticketAt, onEnd }) -> { play(i, { today, yesterday }), cancel(), isPlaying(), turning(i) }
// - onEnd(): called once each time a punch that played is gone, however it ended.
// - ticketAt(i): the .tk of day i on the rail (js/views/days.js), read only.
// - play: false (nothing drawn) when either ticket is missing, not the day it
//   should be, not laid out, or today's still turned by the strip's fan; else true.
// - turning(i): day i's ticket is still turned by the fan (a jump to it not yet drawn).
// - One layer is appended to the Days view: exactly the part of it on screen
//   (absolute, overflow hidden, pointer-events none, aria-hidden, inert), so
//   the drop is clipped at the screen's foot and the view's scroll height does
//   not change. The real rail, both real tickets and the strip are never
//   touched, moved or restyled; the view itself only gets is-jolt for 340 ms.
// - Ends at once (layer removed, is-jolt off, every timer, listener and
//   observer gone) on the first pointerdown, keydown, wheel or touchmove, on
//   the page going hidden, on the rail's day list being drawn again, on today's
//   ticket moving under the copy (the no-signal strip coming, a resize), and on
//   cancel() (a tab change). The tap that ended it reaches what is under it.
// Timers and CSS animations only (css/days.css .pn*); no sound; no storage.

import { keyhole } from "../punch.js";

const SVG = "http://www.w3.org/2000/svg";

const el = (tag, cls) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  return n;
};

const PRESS_AT = 500;
const BITE_AT = 680;
const DROP_AT = 1830;
const LIGHT_AT = 2160;
const DONE_AT = 2720;

const r1 = (n) => Math.round(n * 10) / 10;
const px = (p) => p.map((v) => r1(v[0]) + "px " + r1(v[1]) + "px").join(", ");
const pts = (p) => p.map((v) => r1(v[0]) + "," + r1(v[1])).join(" ");

// Every bit of text in the head, as boxes in the copy's own px.
function textBoxes(clone, base) {
  const head = clone.querySelector(".tk-head");
  if (!head) return [];
  const out = [];
  const walk = document.createTreeWalker(head, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width && r.height) out.push({ l: r.left - base.left, r: r.right - base.left, t: r.top - base.top, b: r.bottom - base.top });
    }
  }
  return out;
}

// Where the hole goes: by the date, clear of the print, else on the perforation.
function holeAt(clone) {
  const base = clone.getBoundingClientRect();
  const W = base.width;
  const boxes = textBoxes(clone, base);
  const free = (hx, hy) => !boxes.some((b) => b.r > hx - 12 && b.l < hx + 12 && b.b > hy - 12 && b.t < hy + 22);
  const date = clone.querySelector(".tk-date");
  if (date) {
    const d = date.getBoundingClientRect();
    const hy = d.top - base.top + d.height / 2;
    if (free(W - 44, hy)) return [W - 44, hy];
    if (free(W / 2, hy)) return [W / 2, hy];
  }
  const perf = clone.querySelector(".tk-perf");
  const head = clone.querySelector(".tk-head");
  const line = perf || head;
  const hy = line ? (perf ? line.getBoundingClientRect().top - base.top + 1 : line.getBoundingClientRect().bottom - base.top) : base.height / 2;
  return [W - 44, hy];
}

// A ticket whose box is not its own size: still turned by the strip's fan (css/days.css, a scroll-driven
// animation that tilts each ticket by where it stands). After a jump to today the fan catches up only at
// the next frame drawn; read before it, today's box is still the tilted one of where it stood before
// (CI 2026-12-10: the copy about 356 px wide at x 15 over a 346 px ticket at x 22, ended at 500 ms by inPlace).
const turned = (tk) => {
  const r = tk.getBoundingClientRect();
  return Math.abs(r.width - tk.offsetWidth) > 1 || Math.abs(r.height - tk.offsetHeight) > 1;
};

export function mountPunch(root, { ticketAt, onEnd = () => {} } = {}) {
  let layer = null;
  let timers = [];
  let off = null;

  function end() {
    if (!layer) return;
    for (const t of timers) clearTimeout(t);
    timers = [];
    if (off) off();
    off = null;
    layer.remove();
    layer = null;
    root.classList.remove("is-jolt");
    // However it ended: js/app.js may try the frame prompt that waited for it.
    try {
      onEnd();
    } catch {
      // the caller's trouble
    }
  }

  function play(i, { today, yesterday } = {}) {
    if (layer || typeof ticketAt !== "function" || !(i >= 1)) return false;
    const now = ticketAt(i);
    const prev = ticketAt(i - 1);
    if (!now || !prev || !root.isConnected) return false;
    const dateOf = (tk) => (tk.parentElement ? tk.parentElement.dataset.date : "");
    if (dateOf(now) !== today || dateOf(prev) !== yesterday) return false;
    const t = now.getBoundingClientRect();
    if (!t.width || !t.height || turned(now)) return false;
    const v = root.getBoundingClientRect();
    const rail = now.closest(".rail");
    const height = root.clientHeight;
    const x = t.left - v.left - root.clientLeft;
    const y = t.top - v.top - root.clientTop;
    const top0 = root.scrollTop;
    // Today's ticket still where the copy was laid (in the view's own scrolled content; the jolt moves both alike).
    const inPlace = () => {
      if (!now.isConnected) return false;
      const a = now.getBoundingClientRect();
      const b = root.getBoundingClientRect();
      return Math.abs(a.left - b.left - root.clientLeft - x) < 0.5 && Math.abs(a.top - b.top - root.clientTop + root.scrollTop - (top0 + y)) < 0.5 && Math.abs(a.width - t.width) < 0.5;
    };

    layer = el("div", "pn");
    layer.setAttribute("aria-hidden", "true");
    layer.inert = true;
    layer.style.top = top0 + "px";
    layer.style.height = height + "px";

    // Today's ticket sits in yesterday's shadow until the drop.
    const veil = el("div", "pn-veil");
    Object.assign(veil.style, { left: x + "px", top: y + "px", width: t.width + "px", height: t.height + "px" });

    const lie = el("div", "pn-y");
    Object.assign(lie.style, { left: x + "px", top: y + "px", width: t.width + "px" });
    const shade = el("div", "pn-shade");
    // A copy of yesterday's ticket: no ids, no scroll fan, its own round punch taken out.
    const clone = prev.cloneNode(true);
    clone.removeAttribute("id");
    for (const n of clone.querySelectorAll("[id]")) n.removeAttribute("id");
    for (const n of clone.querySelectorAll(".punch")) n.remove();
    clone.style.animation = "none";
    clone.style.boxShadow = "inset 0 1px 0 rgba(255,255,255,.75),inset 0 -1px 0 rgba(0,0,0,.14)";
    const cut = document.createElementNS(SVG, "svg");
    cut.setAttribute("class", "pn-cut");
    cut.setAttribute("aria-hidden", "true");
    cut.setAttribute("focusable", "false");
    const edge = document.createElementNS(SVG, "polyline");
    cut.append(edge);
    lie.append(shade, clone, cut);
    const chad = el("i", "pn-chad");
    layer.append(veil, lie, chad);
    root.append(layer);

    // The hole, measured on the copy as laid out.
    const W = clone.offsetWidth;
    const H = clone.offsetHeight;
    const [hx, hy] = holeAt(clone);
    const p = keyhole(hx, hy);
    const bite = "polygon(evenodd, 0px 0px, " + W + "px 0px, " + W + "px " + H + "px, 0px " + H + "px, 0px 0px, " + px(p) + ", " + px([p[0]]) + ", 0px 0px)";
    edge.setAttribute("points", pts(p.concat([p[0]])));
    lie.style.transformOrigin = r1(hx) + "px " + r1(hy) + "px";
    chad.style.left = r1(x + hx - 10) + "px";
    chad.style.top = r1(y + hy - 10) + "px";
    chad.style.clipPath = "polygon(" + px(keyhole(10, 10)) + ")";
    // Clear of the screen's foot.
    const drop = Math.round(height - y + 24);
    lie.style.setProperty("--d", drop + "px");
    chad.style.setProperty("--d", drop + "px");

    const stop = () => end();
    const hidden = () => {
      if (document.visibilityState === "hidden") end();
    };
    const jolted = (ev) => {
      if (ev.target === root && ev.animationName === "pnJolt") root.classList.remove("is-jolt");
    };
    const types = ["pointerdown", "keydown", "wheel", "touchmove"];
    for (const type of types) document.addEventListener(type, stop, { capture: true, passive: true });
    document.addEventListener("visibilitychange", hidden);
    root.addEventListener("animationend", jolted);
    // The day list drawn again (or taken away): the copy no longer belongs.
    const watch = rail ? new MutationObserver(stop) : null;
    if (watch) watch.observe(rail, { childList: true });
    // Today's ticket moved under the copy (the no-signal strip or the next ticket's slot coming or going on
    // the phone, the window resized): the copy would no longer sit on it, so it ends.
    const moved = () => {
      if (!inPlace()) end();
    };
    const phone = root.closest(".phone");
    const shift = phone ? new MutationObserver(moved) : null;
    if (shift) shift.observe(phone, { attributes: true, attributeFilter: ["class", "style"] });
    window.addEventListener("resize", moved);
    off = () => {
      for (const type of types) document.removeEventListener(type, stop, { capture: true });
      document.removeEventListener("visibilitychange", hidden);
      root.removeEventListener("animationend", jolted);
      window.removeEventListener("resize", moved);
      if (watch) watch.disconnect();
      if (shift) shift.disconnect();
    };

    // Each step looks first: a shift no observer saw also ends it.
    const later = (fn, ms) => timers.push(setTimeout(() => (inPlace() ? fn() : end()), ms));
    // Pressed.
    later(() => lie.classList.add("is-press"), PRESS_AT);
    // Bitten through: the hole, the kick, the jolt (once), the clipped piece falls.
    later(() => {
      clone.style.clipPath = bite;
      cut.style.opacity = "1";
      lie.classList.remove("is-press");
      lie.classList.add("is-kick");
      root.classList.add("is-jolt");
      chad.classList.add("is-fall");
    }, BITE_AT);
    // Tips, then drops off the screen.
    later(() => {
      lie.classList.remove("is-kick");
      lie.classList.add("is-drop");
    }, DROP_AT);
    // Today's ticket in the light.
    later(() => veil.classList.add("is-lift"), LIGHT_AT);
    later(end, DONE_AT);
    return true;
  }

  // Day i's ticket is laid out but still turned (see turned above): play would refuse it until a frame is drawn.
  function turning(i) {
    const tk = typeof ticketAt === "function" && i >= 0 ? ticketAt(i) : null;
    return !!tk && tk.offsetWidth > 0 && turned(tk);
  }

  return { play, cancel: end, isPlaying: () => !!layer, turning };
}
