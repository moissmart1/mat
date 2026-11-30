/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The strip at the top of Days (#98 C, #99 A), between the top line and the
// rail, on the old departure board's black glass and dot screen: two clocks
// (here amber, home green) and the call line, with tonight's hotel on a paper
// key at the end; after the last day, 全日程 終了 and what is left to settle.
// What it says comes from js/board.js; this only draws it.
//
// mountBoard({ onHotel(key), onMoney() }) -> { el, update(model), clear() }
// - update(model): stripFor's model, or null (nothing at the top of Days).
//   A word that is the same is left alone, so the strip changes only on the
//   minute. Nothing moves, nothing closes it, nothing is kept.
// - The clocks are one group whose label is the whole reading; the key is a
//   button (onHotel: the compass on tonight's stay; focus is on the key
//   first, so Done gives it back). The over message is a button when there
//   is something left to settle (onMoney), else plain words.
// - clear(): the trip was taken off the phone: out of the page with every
//   word taken off it.
// Every word on it is set with textContent.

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
  const keyWords = el("span");
  const keyBig = el("b");
  const keySmall = el("small");
  keyWords.append(keyBig, keySmall);
  key.append(hide(el("span", "hb-seal", "宿")), keyWords);
  clkIn.append(first, sep, second, say, key);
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
    if (clk.getAttribute("aria-label") !== m.aria) clk.setAttribute("aria-label", m.aria);
    drawClock(first, m.first);
    drawClock(second, m.second);
    put(sayL1, m.say.l1);
    put(sayL2, m.say.l2);
    say.classList.toggle("is-no", !!m.say.no);
    clk.classList.toggle("has-key", !!m.key);
    if (!m.key) {
      if (document.activeElement === key) focusAway();
      key.hidden = true;
      return;
    }
    key.hidden = false;
    key.dataset.stay = m.key.id;
    put(keyBig, m.key.big);
    put(keySmall, m.key.small);
    if (key.getAttribute("aria-label") !== m.key.aria) key.setAttribute("aria-label", m.key.aria);
  }

  function clear() {
    update(null);
    for (const n of [...first.children, ...second.children, sayL1, sayL2, keyBig, keySmall]) n.textContent = "";
    clk.removeAttribute("aria-label");
    key.removeAttribute("aria-label");
    delete key.dataset.stay;
    if (over) {
      over.remove();
      over = null;
    }
  }

  return { el: wrap, update, clear };
}
