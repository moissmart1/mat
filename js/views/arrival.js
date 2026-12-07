/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The arrival board (effect 3B): on the first open in Japan a large departure
// board opens over the top of Days, from the strip that is already there. Its
// cells flicker through characters and lock, row by row: 到着 ARRIVAL and the
// date, 到着 and the city, the time there in amber, the time at home in green.
// The lamp swells once, 到着 blinks twice, it holds, then it closes back to the
// strip. About 6 s. What it says comes from js/board.js arrivalFor; whether it
// plays, and its once-only mark, are js/app.js's.
//
// mountArrival(daysRoot, { stripEl }) -> { play(words, done), cancel(), isPlaying() }
// - play(words): false (nothing drawn) when the strip is not on screen; else
//   true, and done() is called once when the board is gone, however it ended.
// - The layer is laid over Days (absolute, pointer-events none, aria-hidden,
//   inert) and adds nothing to the layout under it; the strip's own hidden
//   reading is what a screen reader hears.
// - Ends at once (layer removed, every timer and listener gone) on the first
//   pointerdown, keydown, wheel or touchmove, on the page going hidden, and on
//   cancel() (a tab change, the strip taken away). The tap that ended it
//   reaches what is under it: nothing here stops an event.
// Timers only; every word by textContent; no sound; nothing leaves the phone.

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const DIGIT = [..."0123456789"];
const LATIN = [..."ABDEGHKMNOPRSTUY"];
const KANJI = [..."出発到着東京行先定刻"];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const poolOf = (ch) => (/[0-9]/.test(ch) ? DIGIT : /[A-Za-z]/.test(ch) ? LATIN : /[぀-ヿ一-鿿]/.test(ch) ? KANJI : null);

// Every character is a cell: the hidden final word holds the width, the one on top flickers.
function cellsOf(text, host) {
  const out = [];
  for (const raw of [...text]) {
    const ch = raw === " " ? " " : raw;
    const c = el("span", "c");
    c.append(el("i", "", ch), el("u"));
    host.append(c);
    out.push({ u: c.lastChild, ch, pool: poolOf(ch) });
  }
  return out;
}

const OPEN_MS = 320;
const FLICKER_MS = 46;
const LAMP_MS = 1100;
const BLINK_MS = 1150;
const HOLD_MS = 1600;

export function mountArrival(root, { stripEl } = {}) {
  let layer = null;
  let timers = [];
  let finish = null;
  let off = null;

  const later = (fn, ms) => {
    const t = setTimeout(fn, ms);
    timers.push(t);
    return t;
  };

  // The visible strip inside the wrapper: where the glass opens from.
  const stripBox = () => {
    if (!stripEl || stripEl.hidden) return null;
    const s = [...stripEl.children].find((n) => !n.hidden && n.getClientRects().length) || null;
    return s ? s.getBoundingClientRect() : null;
  };

  function end() {
    if (!layer) return;
    for (const t of timers) clearTimeout(t);
    timers = [];
    if (off) off();
    off = null;
    layer.remove();
    layer = null;
    const f = finish;
    finish = null;
    if (f) f();
  }

  function play(words, done = () => {}) {
    if (layer || !words) return false;
    const box = stripBox();
    if (!box || !box.width) return false;
    const base = root.getBoundingClientRect();
    layer = el("div", "arv");
    layer.setAttribute("aria-hidden", "true");
    layer.inert = true;
    layer.style.left = box.left - base.left + root.scrollLeft + "px";
    layer.style.top = box.top - base.top + root.scrollTop + "px";
    layer.style.width = box.width + "px";
    finish = done;

    const glass = el("div", "arv-b");
    const inner = el("div", "arv-in");
    const r1 = el("div", "arv-1");
    const r2 = el("div", "arv-2");
    const r3 = el("div", "arv-3");
    const w = (cls, host) => {
      const n = el("span", cls);
      host.append(n);
      return n;
    };
    const inv = el("span", "arv-inv");
    const city = el("span", "arv-city" + ([...words.city].length > 7 ? " is-long" : ""));
    r2.append(inv, city);
    const clock = (cls, label, time) => {
      const g = el("div", "arv-c " + cls);
      const l = el("small");
      const b = el("b");
      g.append(l, b);
      r3.append(g);
      return [cellsOf(label, l), cellsOf(time, b)];
    };
    // A live landing (flight status) may say how early or late it was: "現地 Local · 18 min early".
    const [localL, localT] = clock("is-local", typeof words.localLabel === "string" && words.localLabel ? words.localLabel : "現地 Local", words.local);
    const [homeL, homeT] = clock("is-home", "自宅 Home", words.home);
    // The eight groups, in order: [cells, ms].
    const groups = [
      [cellsOf("到着 ARRIVAL", w("", r1)), 34],
      [cellsOf(words.date, w("", r1)), 34],
      [cellsOf("到着", inv), 170],
      [cellsOf(words.city, city), 135],
      [localL, 34],
      [localT, 110],
      [homeL, 34],
      [homeT, 80],
    ];
    inner.append(r1, r2, r3);
    glass.append(inner);
    layer.append(glass);
    root.append(layer);

    const stop = () => end();
    const hidden = () => {
      if (document.visibilityState === "hidden") end();
    };
    const types = ["pointerdown", "keydown", "wheel", "touchmove"];
    for (const t of types) document.addEventListener(t, stop, { capture: true, passive: true });
    document.addEventListener("visibilitychange", hidden);
    off = () => {
      for (const t of types) document.removeEventListener(t, stop, { capture: true });
      document.removeEventListener("visibilitychange", hidden);
    };

    const lock = (c) => {
      c.u.textContent = c.ch;
      c.u.style.opacity = "1";
      c.u.classList.add("k");
    };
    // One group: every cell at once, staggered; resolves (calls next) after its last cell has locked.
    const fill = (cells, ms, next, k0 = 0) => {
      const n = ms > 60 ? 7 : 3;
      let last = 0;
      cells.forEach((c, k) => {
        const start = k * ms * 0.55;
        if (!c.pool) {
          later(() => lock(c), start);
          last = Math.max(last, start);
          return;
        }
        const changes = n + k;
        for (let j = 0; j < changes; j++) {
          later(() => {
            c.u.textContent = pick(c.pool);
            c.u.style.opacity = ".6";
          }, start + j * FLICKER_MS);
        }
        const at = start + changes * FLICKER_MS;
        later(() => lock(c), at);
        last = Math.max(last, at);
      });
      later(next, last + (ms > 60 ? 220 : 90));
    };

    const full = () => {
      glass.classList.add("is-full");
      inv.classList.add("is-blink");
      later(() => {
        glass.classList.remove("is-open", "is-settled");
        later(end, OPEN_MS);
      }, Math.max(LAMP_MS, BLINK_MS) + HOLD_MS);
    };
    const run = (i) => {
      if (i >= groups.length) return full();
      const [cells, ms] = groups[i];
      if (i === 2) inv.classList.add("is-lit");
      fill(cells, ms, () => run(i + 1));
    };

    // Open: the glass grows from the strip's height to its own.
    void glass.offsetHeight;
    glass.classList.add("is-open");
    // Open and at rest, the clip is let go so the lamp's glow shows past the glass.
    later(() => {
      glass.classList.add("is-settled");
      run(0);
    }, OPEN_MS);
    return true;
  }

  return { play, cancel: end, isPlaying: () => !!layer };
}
