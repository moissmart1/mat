/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The paper tags (issue #97, look B): a small tag of paper beside the thing it
// is about, the first time that thing comes up. Nothing is dimmed and the app
// works under it; one tag at a time; the words are in js/tips.js.
//
// mountTips(phone, { storage, busy }) -> { offer(id, anchor, { side, host }), used(id), close(), reset(), current() }
// - offer: draws the tag if it is still due (js/tips.js), no other tag is up, no
//   first-open paper, gate, stamp or undo bar is showing, busy(id) says no sheet
//   stands in the way, and the anchor is on screen. It is placed from the
//   anchor's rectangle (under it; side "above": over it; the other side if its
//   box would fall outside the phone, and nothing, not counted, if neither fits),
//   its notch at the anchor's middle, and put again on resize, scroll and every
//   class change.
//   It counts as shown once, when it is drawn.
// - "Got it", and Escape pressed with the focus on the tag, end it for good. used(id): the person did the thing
//   (whether or not the tag was up): ended for good. The tag closes by itself,
//   not ended, when its anchor goes away (a sheet shut, another screen).
// - It takes no focus and traps none. Reduce Motion: no slide (css).
// - reset(): clears mat.tips (the row "Show the tips again" in You).
// storage: where mat.tips is kept; read on every use, so a reset shows at once.

import { KEY, TIPS, parseKept, due, shown, finish } from "../tips.js";

const GAP = 9;
const SIDE = 12;
const WIDE = 300;
// What always keeps a tag away: the first-open paper and the no-key gate, the stamp that comes up, the undo bar, the arrival-night door (#183).
const IN_THE_WAY = "#gate:not([hidden]), .veil:not([hidden]), #spopScrim:not([hidden]), #ubar:not([hidden]), .door-slip:not([hidden])";

export function mountTips(phone, { storage = null, busy = () => false } = {}) {
  const read = () => {
    try {
      return parseKept(storage ? storage.getItem(KEY) : null);
    } catch {
      return {};
    }
  };
  const write = (kept) => {
    try {
      if (storage) storage.setItem(KEY, JSON.stringify(kept));
    } catch {
      // private mode: it will just come again
    }
  };

  let cur = null; // { id, anchor, side, node, ro }
  const watching = new MutationObserver(() => {
    if (!cur) return;
    if (!ok(cur) || !place()) close();
  });
  watching.observe(phone, { subtree: true, attributes: true, attributeFilter: ["class", "hidden", "inert"] });

  function onScreen(anchor) {
    if (!anchor || !anchor.isConnected || anchor.closest("[inert], [hidden]")) return false;
    const r = anchor.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const p = phone.getBoundingClientRect();
    return r.bottom > p.top && r.top < p.bottom;
  }

  function ok(t) {
    return onScreen(t.anchor) && !phone.querySelector(IN_THE_WAY) && !busy(t.id);
  }

  // Puts the tag by its anchor, on the side asked for or, if its box would fall outside the phone there,
  // the other side. False when it fits on neither (nothing is drawn, nothing is counted).
  function place() {
    if (!cur) return false;
    const { anchor, node, host } = cur;
    const p = phone.getBoundingClientRect();
    const hr = host === phone ? p : host.getBoundingClientRect();
    const r = anchor.getBoundingClientRect();
    const w = Math.min(WIDE, p.width - SIDE * 2);
    node.style.width = w + "px";
    const mid = r.left + r.width / 2 - p.left;
    const left = Math.max(SIDE, Math.min(p.width - SIDE - w, mid - w / 2));
    node.style.left = Math.round(left - (hr.left - p.left)) + "px";
    node.style.setProperty("--px", Math.max(16, Math.min(w - 16, mid - left)) + "px");
    const h = node.offsetHeight;
    const above = r.top - p.top - h - GAP;
    const below = r.bottom - p.top + GAP;
    const fits = (t) => t >= 0 && t + h <= p.height;
    const order = cur.side === "above" ? ["above", "below"] : ["below", "above"];
    const side = order.find((x) => fits(x === "above" ? above : below));
    if (!side) return false;
    cur.side = side;
    const top = side === "above" ? above : below;
    // Inside a sheet that scrolls, the tag scrolls with it.
    node.style.top = Math.round(top - (hr.top - p.top) + (host === phone ? 0 : host.scrollTop)) + "px";
    node.classList.toggle("is-up", side === "below");
    node.classList.toggle("is-down", side === "above");
    return true;
  }

  function close() {
    if (!cur) return;
    cur.ro.disconnect();
    cur.node.remove();
    cur = null;
  }

  function end(id) {
    const kept = read();
    if (!(kept[id] && kept[id].done)) write(finish(id, kept));
    if (cur && cur.id === id) close();
  }

  // host: where the tag is drawn (default the phone); a sheet's own dialog, so a screen reader reaches it there.
  function offer(id, anchor, { side = "below", host = phone } = {}) {
    if (!TIPS[id]) return false;
    if (cur) {
      if (cur.id === id && cur.anchor === anchor) place();
      return false;
    }
    if (!due(id, read())) return false;
    const t = { id, anchor, side, host };
    if (!ok(t)) return false;
    const node = document.createElement("div");
    node.className = "tip";
    node.dataset.tip = id;
    node.setAttribute("role", "status");
    const p = document.createElement("p");
    const b = document.createElement("b");
    b.textContent = "ご案内";
    b.setAttribute("aria-hidden", "true");
    p.append(b, document.createTextNode(TIPS[id].text));
    const got = document.createElement("button");
    got.type = "button";
    got.textContent = "Got it";
    got.addEventListener("click", () => end(id));
    node.append(p, got);
    host.append(node);
    t.node = node;
    t.ro = new ResizeObserver(() => place());
    t.ro.observe(anchor);
    cur = t;
    if (!place()) {
      // It would fall outside the phone on either side: not drawn, not counted.
      close();
      return false;
    }
    write(shown(id, read()));
    return true;
  }

  // Moving the page puts the tag again; one whose anchor has gone or that no longer fits closes (not ended).
  const again = () => {
    if (!cur) return;
    if (!ok(cur) || !place()) close();
  };
  window.addEventListener("resize", again);
  document.addEventListener("scroll", again, true);
  document.addEventListener("transitionend", again, true);
  // Escape ends a tag only from the tag itself (focus on it); the Escape that closes a sheet only closes the tag with it.
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && cur && !ev.isComposing && ev.keyCode !== 229 && cur.node.contains(document.activeElement)) end(cur.id);
  });

  return {
    offer,
    used: (id) => (TIPS[id] ? end(id) : undefined),
    close,
    reset: () => {
      close();
      try {
        if (storage) storage.removeItem(KEY);
      } catch {
        // nothing more can be done
      }
    },
    current: () => (cur ? cur.id : null),
  };
}
