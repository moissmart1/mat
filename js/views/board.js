/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The strip at the top of Days (#98 C, #99 A), between the top line and the
// rail, on the old departure board's black glass and dot screen: two clocks
// (here amber, home green; before the trip "Japan is 14 h ahead" beside them),
// with tonight's hotel on a paper key filling the rest (#98 C, the owner's pick C:
// the compass needle, "1.2 km · Hotel" over 方位 Compass); after the last
// day, 全日程 終了 and what is left to settle.
// What it says comes from js/board.js; this only draws it.
//
// mountBoard({ onHotel(key), onMoney() }) -> { el, update(model), clear() }
// - update(model): stripFor's model, or null (nothing at the top of Days).
//   A word that is the same is left alone, so the strip changes only on the
//   minute. Nothing moves, nothing closes it, nothing is kept.
// - The clocks are one group holding the whole reading as hidden words; the key is a
//   button (onHotel: the compass on tonight's stay; focus is on the key
//   first, so Done gives it back). The over message is a button when there
//   is something left to settle (onMoney), else plain words.
// - clear(): the trip was taken off the phone: out of the page with every
//   word taken off it.
// Every word on it is set with textContent.

const ROSE =
  '<svg viewBox="0 0 28 28" focusable="false"><circle cx="14" cy="14" r="12.2" fill="none" stroke="currentColor" stroke-width="1.6"/>' +
  '<g stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><line x1="14" y1="2.6" x2="14" y2="5.2"/><line x1="14" y1="22.8" x2="14" y2="25.4"/><line x1="2.6" y1="14" x2="5.2" y2="14"/><line x1="22.8" y1="14" x2="25.4" y2="14"/></g>' +
  '<path class="n" d="M14 6.2 L17 14 L11 14 Z"/><path d="M14 21.8 L17 14 L11 14 Z" fill="currentColor"/>' +
  '<circle cx="14" cy="14" r="1.5" fill="var(--paper)" stroke="currentColor" stroke-width=".9"/></svg>';

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
const put = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};
const hide = (node) => {
  node.setAttribute("aria-hidden", "true");
  return node;
};

export function mountBoard({ onHotel = () => {}, onMoney = () => {} } = {}) {
  const wrap = el("div", "brd-wrap");
  wrap.hidden = true;

  // ---- the clocks and the key ----
  const clk = el("div", "brd led clk");
  clk.setAttribute("role", "group");
  const clkIn = el("div", "led-in");
  // The whole reading for a screen reader, as words in the page (VoiceOver does not
  // reliably speak a group's label while swiping); the lit words are hidden from it.
  const reading = el("span", "clk-vh");
  reading.id = "brdSay";
  const clock = () => {
    const c = hide(el("div", "clk-c"));
    c.append(el("small"), el("b"));
    return c;
  };
  const first = clock();
  const second = clock();
  const sep = hide(el("i", "clk-sep"));
  const say = hide(el("div", "clk-say"));
  const sayL1 = el("span");
  const sayL2 = el("b");
  say.append(sayL1, sayL2);
  const key = el("button", "clk-key");
  key.type = "button";
  key.id = "brdKey";
  // The needle: black, its north tip vermilion (drawn, not a font glyph).
  const rose = hide(el("span", "clk-rose"));
  rose.innerHTML = ROSE;
  const keyWords = el("span");
  const keyBig = el("b");
  const keyFar = el("span", "k-far");
  const keyDot = el("span", "k-dot", " · ");
  keyBig.append(keyFar, keyDot, el("span", "k-hotel", "Hotel"));
  const keySmall = el("small");
  keySmall.append(hide(el("i", "", "方位")), document.createTextNode("Compass"));
  keyWords.append(keyBig, keySmall);
  key.append(rose, keyWords);
  clkIn.append(reading, first, sep, second, say, key);
  clk.append(clkIn);
  key.addEventListener("click", () => {
    key.focus({ preventScroll: true });
    onHotel(key);
  });

  // ---- after the last day ----
  let over = null;
  let overBig = null;
  let overSmall = null;
  let overL1 = null;
  let overL2 = null;
  // A button while there is something to settle, plain words once settled.
  function overEl(button) {
    if (over && (over.tagName === "BUTTON") === button) return over;
    const had = !!over && over.contains(document.activeElement);
    const n = el(button ? "button" : "div", "brd led is-over");
    n.id = "brdOver";
    if (button) {
      n.type = "button";
      n.addEventListener("click", () => onMoney());
    }
    const inner = el("div", "led-in");
    const lamp = hide(el("div", "led-big"));
    overSmall = el("small");
    overBig = el("b");
    lamp.append(overSmall, overBig);
    const txt = el("div", "led-txt");
    overL1 = el("span", "led-1");
    overL2 = el("span", "led-2");
    txt.append(overL1, overL2);
    inner.append(lamp, txt);
    if (button) inner.append(hide(el("i", "led-go", "▸")));
    n.append(inner);
    if (over) over.replaceWith(n);
    else wrap.append(n);
    over = n;
    if (had) focusAway();
    return n;
  }

  // Focus in something that went: Days' own first control.
  function focusAway() {
    const view = wrap.closest("section, .view");
    const count = view && view.querySelector("#dayCount");
    if (count && !count.hidden) count.focus({ preventScroll: true });
  }

  function drawClock(node, c) {
    node.classList.toggle("is-home", !!c.home);
    put(node.firstChild, c.small);
    put(node.lastChild, c.big);
  }

  function update(m) {
    if (!m) {
      if (wrap.contains(document.activeElement)) focusAway();
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    if (m.kind === "over") {
      if (clk.isConnected) {
        if (clk.contains(document.activeElement)) focusAway();
        clk.remove();
      }
      const n = overEl(!!m.go);
      wrap.dataset.kind = "over";
      put(overSmall, m.small);
      put(overBig, m.big);
      put(overL1, m.l1);
      put(overL2, m.l2);
      overL2.hidden = !m.l2;
      if (m.go) {
        if (n.getAttribute("aria-label") !== m.aria) n.setAttribute("aria-label", m.aria);
      }
      return;
    }
    if (over) {
      if (over.contains(document.activeElement)) focusAway();
      over.remove();
      over = null;
    }
    if (!clk.isConnected) wrap.append(clk);
    wrap.dataset.kind = "clocks";
    put(reading, m.aria);
    drawClock(first, m.first);
    drawClock(second, m.second);
    say.hidden = !m.say;
    put(sayL1, m.say ? m.say.l1 : "");
    put(sayL2, m.say ? m.say.l2 : "");
    clk.classList.toggle("has-key", !!m.key);
    if (!m.key) {
      if (document.activeElement === key) focusAway();
      key.hidden = true;
      return;
    }
    key.hidden = false;
    key.dataset.stay = m.key.id;
    put(keyFar, m.key.far);
    keyFar.hidden = keyDot.hidden = !m.key.far;
    keyBig.classList.toggle("has-far", !!m.key.far);
    if (key.getAttribute("aria-label") !== m.key.aria) key.setAttribute("aria-label", m.key.aria);
  }

  function clear() {
    update(null);
    for (const n of [...first.children, ...second.children, sayL1, sayL2, keyFar]) n.textContent = "";
    reading.textContent = "";
    key.removeAttribute("aria-label");
    delete key.dataset.stay;
    if (over) {
      over.remove();
      over = null;
    }
  }

  return { el: wrap, update, clear };
}
