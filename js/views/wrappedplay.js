/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// What there is to do on a card of the optional section (js/views/wrapped.js
// shows the cards). Read from the card's data attributes alone (js/wrappeddraw.js
// has their names, README "Things to do on a card" what each means):
//
//   slide   drag from one step to another         guess  drag to a number
//   scrub   drag across places, or across steps   mark   tap the rows that are yours
//   ask     pick one, then the answer, some with a part of the card's own video
//
// The card's steps stay the single truth: each of these is a second way to a step
// that a plain tap reaches too, so doing nothing is fine and nobody can get stuck.
// But a question with a Reveal button (data-act="reveal") that shows: its answer
// comes by picking or by that button, and a tap on only makes it flash.
// What was picked, guessed and marked is in memory until the section closes.
//
// mountPlay({ win, stage, cards, listen, guard, later, muted, sounds, wrapped, player, files, gone, at, step, busy, setStep, next, put, fmt, paint, within }) ->
//   cards           [{ card, clip: { id, secs } or null }]
//   listen(target, type, fn, capture), guard(fn)  both let a throw close the section
//   later(ms, fn)   fn after ms, unless the section has closed
//   muted()         whether a part is to be played without its sound
//   sounds(yes)     a part of a card's video begins to be heard; false: it would not play after all, or broke off
//   player(), files { up(blob) -> url, down(url) }  a video of the section's own kind, and its address
//   gone()          the app is not in front
//   at(), step(), busy()  the card that is on (or null), its step, whether nothing may be done now
//   setStep(card, n, by), next(), paint()  the engine's own
// The player's half:
//   steps(card)     how many it has now
//   land(card)      it is on the screen, before its first step is set
//   stepped(card, n, fresh)  its step was set
//   held(card, n)   whether a tap on from step n is held: it would show the answer. The card's Reveal then flashes
//   told()          the fetching has brought more
//   mute(yes)       what plays now is muted, or not any more
//   leave()         the card goes: its video is taken out
//   drop()          whatever is being dragged is let go of, with nothing done
//   away()          the app is not in front any more
//   takes(node)     the arrow keys are this one's own: a guess that can be made now
//   buttons         the buttons that are its own
//
// stander(from) -> (now, time) => boolean: asked once a frame with the clock's ms and where a video stands, whether one
// that says it plays, from there, stands still.

const ZONES = "[data-slide],[data-scrub],[data-guess]";
const MOVED = 6; // px: less is a tap
const EDGE = 16; // px from the side: the browser's own way back starts there
const AFTER_MS = 350; // the click a drag leaves behind
const HALF = 0.5;
const KEY_UNITS = 5; // of a guess, for each press of an arrow
const STUCK_MS = 6000; // a video that says it plays and does not move for so long: its still again, and Play
const FIRST_MS = 12000; // the same before it has moved at all: a phone may take a while to begin
const GAP_MS = 1000; // between two frames: the page itself stood still, and nothing is said of the video
const NUDGE_MS = 480; // Reveal's flash
const HIDDEN = "wr-snd"; // a video that is heard and not seen (OWN_CSS in js/views/wrapped.js)

export function stander(from) {
  let [at, since, last, moved] = [-1, 0, 0, false];
  return (now, time) => {
    if (time !== at || now - last > GAP_MS) since = now;
    [at, last, moved] = [time, now, moved || time > from + 0.05];
    return now - since > (moved ? STUCK_MS : FIRST_MS);
  };
}

export function mountPlay({ win, stage, cards, listen, guard, later, muted, sounds, wrapped, player, files, gone, at, step, busy, setStep, next, put, fmt, paint, within }) {
  const all = (q) => cards.flatMap(({ card }) => within(card, q));
  const num = (node, k) => Number(node.dataset[k]);
  const steps = (card) => Number(card.dataset.steps || 0) - ("lastIfMarked" in card.dataset && !card.querySelector(".marked") ? 1 : 0);

  // ---- dragged: slide, scrub, guess ----

  let drag = null; // { zone, id: the pointer's, x0, on: it has moved enough, p, i }
  let ended = -Infinity; // when the last one ended

  function zoneOf(node) {
    const zone = node instanceof win.Element ? node.closest(ZONES) : null;
    if (!zone || !at() || !at().contains(zone)) return null;
    return "on" in zone.dataset && num(zone, "on") !== step() ? null : zone;
  }
  // The place a finger is at, of those the card has.
  function setPlace(card, i) {
    for (const node of within(card, "[data-s]")) node.classList.toggle("cur", num(node, "s") === i);
  }
  // The numbers that belong to a step, on their way there: p from 0 to 1.
  function lateAt(card, to, p) {
    for (const node of within(card, "[data-late]")) {
      if (Number(node.dataset.late || 1) === to && node.dataset.from) put(node, num(node, "from") + (num(node, "count") - num(node, "from")) * p);
    }
  }
  const guesses = new Map(); // zone -> the number it stands at
  function setGuess(zone, to) {
    const card = zone.closest(".card");
    const [min, max] = [num(zone, "min"), num(zone, "max")];
    const n = Math.max(min, Math.min(max, to));
    guesses.set(zone, n);
    zone.style.setProperty("--g", ((n - min) / (max - min)).toFixed(4));
    zone.setAttribute("aria-valuenow", String(n));
    card.dataset.guessed = "1";
    for (const node of within(card, "[data-guess-out]")) node.textContent = fmt(n);
    for (const node of within(card, "[data-guess-from]")) node.dataset.from = String(n);
  }

  function moveTo(x) {
    const { zone } = drag;
    const card = at();
    const r = zone.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (x - r.left) / r.width));
    if ("slide" in zone.dataset) {
      drag.p = zone.dataset.dir === "left" ? 1 - f : f;
      card.style.setProperty("--p", drag.p.toFixed(3));
      lateAt(card, num(zone, "to"), drag.p);
    } else if ("scrub" in zone.dataset) {
      const stops = num(zone, "stops");
      const i = Math.min(stops - 1, Math.floor(f * stops));
      if (i === drag.i) return;
      drag.i = i;
      if (zone.dataset.scrub === "step") setStep(card, Math.min(i, steps(card)));
      else setPlace(card, i);
    } else {
      const [min, unit] = [num(zone, "min"), num(zone, "unit")];
      setGuess(zone, Math.round((min + f * (num(zone, "max") - min)) / unit) * unit);
    }
  }
  function end(undone) {
    const { zone, on, p } = drag;
    const card = zone.closest(".card");
    drag = null;
    if (!on) return;
    ended = win.performance.now();
    card.classList.remove("dragging");
    if ("slide" in zone.dataset) {
      card.style.removeProperty("--p");
      if (!undone && p >= HALF) setStep(card, num(zone, "to"), "drag");
      else lateAt(card, num(zone, "to"), 0);
    } else if ("guess" in zone.dataset && !undone) next();
  }
  const drop = () => {
    if (drag) end(true);
  };

  listen(stage, "pointerdown", (e) => {
    if (drag && !e.isPrimary) return; // a second finger
    drop(); // one whose end never came
    if (busy() || e.button > 0) return;
    const zone = zoneOf(e.target);
    if (!zone) return;
    const r = stage.getBoundingClientRect();
    if (e.pointerType === "touch" && (e.clientX - r.left < EDGE || r.right - e.clientX < EDGE)) return;
    drag = { zone, id: e.pointerId, x0: e.clientX, on: false, p: 0, i: -1 };
  });
  listen(stage, "pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.on) {
      if (Math.abs(e.clientX - drag.x0) < MOVED) return;
      drag.on = true;
      at().classList.add("dragging", "used");
      try {
        drag.zone.setPointerCapture(e.pointerId);
      } catch {
        // it goes on as long as it is over the cards
      }
    }
    moveTo(e.clientX);
  });
  listen(stage, "pointerup", (e) => {
    if (drag && e.pointerId === drag.id) end(false);
  });
  listen(stage, "pointercancel", (e) => {
    if (drag && e.pointerId === drag.id) end(true);
  });
  // Before anything else hears it. A button pressed by key (detail 0) is no part of a drag.
  listen(stage, "click", (e) => {
    if (e.detail !== 0 && win.performance.now() - ended < AFTER_MS) e.stopPropagation();
  }, true);

  for (const zone of all("[data-guess]")) {
    const { min, max, start, label } = zone.dataset;
    guesses.set(zone, Number(start));
    zone.tabIndex = 0;
    for (const [k, v] of Object.entries({ role: "slider", "aria-orientation": "horizontal", "aria-label": label || "", "aria-valuemin": min, "aria-valuemax": max, "aria-valuenow": start })) zone.setAttribute(k, v);
    listen(zone, "keydown", (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const way = ["ArrowUp", "ArrowRight"].includes(e.key) ? 1 : ["ArrowDown", "ArrowLeft"].includes(e.key) ? -1 : 0;
      if (e.key !== "Enter" && !(way && zoneOf(zone))) return;
      e.preventDefault();
      e.stopPropagation();
      if (!way) {
        next();
        return;
      }
      zone.closest(".card").classList.add("used");
      setGuess(zone, guesses.get(zone) + way * KEY_UNITS * num(zone, "unit"));
    });
  }

  // ---- asked: pick one ----

  const picks = new Map(); // the question -> the key that was picked
  const answerAt = (ask) => ("told" in ask.dataset ? num(ask, "told") : num(ask, "ask") + 1);

  const reveals = new Map(cards.filter(({ card }) => card.querySelector("[data-ask]")).map(({ card }) => [card, within(card, "button[data-act=reveal]")]));
  const revealsOf = (card) => reveals.get(card) || [];

  // The question of this step, or its answer. Between two of them there is none.
  function question(card, n, fresh) {
    const asks = within(card, "[data-ask]");
    if (!asks.length) return;
    quiet();
    const k = asks.findIndex((ask) => n >= num(ask, "ask") && n <= answerAt(ask));
    const ask = asks[k];
    const answered = !!ask && n === answerAt(ask);
    for (const b of revealsOf(card)) b.classList.remove("nudge");
    asks.forEach((x) => x.classList.toggle("cur", x === ask));
    card.classList.toggle("asked", !!ask && !answered);
    card.classList.toggle("told", answered);
    card.dataset.zoom = answered ? "out" : String(ask ? n - num(ask, "ask") : 0);
    if (ask) {
      card.dataset.round = String(k);
      card.dataset.kind = "part" in ask.dataset ? "heard" : "read";
    }
    for (const b of within(card, "[data-pick]")) {
      b.classList.toggle("right", answered && b.dataset.pick === ask.dataset.right);
      b.classList.toggle("picked", answered && b.dataset.pick === picks.get(ask));
    }
    if (!ask || !("part" in ask.dataset)) return;
    label(ask);
    if (answered && !fresh) hear(ask, true);
  }
  for (const { card } of cards) {
    if (!card.querySelector("[data-ask]")) continue;
    for (const b of within(card, "[data-pick]")) {
      listen(b, "click", (e) => {
        if (busy() || !card.classList.contains("asked")) return; // the answer is shown: a tap is a plain tap again
        e.stopPropagation();
        const ask = card.querySelector("[data-ask].cur");
        picks.set(ask, b.dataset.pick);
        setStep(card, answerAt(ask));
      });
    }
  }
  // Not a pick: nothing is marked as picked or counted for it.
  for (const b of [...reveals.values()].flat()) {
    listen(b, "click", (e) => {
      e.stopPropagation();
      const card = at();
      if (busy() || !card || !card.contains(b) || !card.classList.contains("asked")) return;
      setStep(card, answerAt(card.querySelector("[data-ask].cur")));
    });
  }
  let flash = 0; // which one is the last
  function held(card, n) {
    const shown = revealsOf(card).filter((b) => b.getClientRects().length); // where the styles hide it, a tap goes on
    if (!shown.length || !card.classList.contains("asked") || n + 1 < answerAt(card.querySelector("[data-ask].cur"))) return false;
    const mine = ++flash;
    for (const b of shown) b.classList.remove("nudge");
    card.getBoundingClientRect(); // so that it begins anew
    for (const b of shown) b.classList.add("nudge");
    later(NUDGE_MS, () => {
      if (mine === flash) for (const b of shown) b.classList.remove("nudge");
    });
    return true;
  }
  // How many were right, of those that were picked; nothing of it while there is none.
  for (const node of all("[data-tally]")) node.hidden = true;
  function tally(card) {
    for (const node of within(card, "[data-tally]")) node.hidden = !picks.size;
    const right = [...picks].filter(([ask, key]) => ask.dataset.right === key).length;
    for (const node of within(card, "[data-tally-right]")) node.textContent = String(right);
    for (const node of within(card, "[data-tally-asked]")) node.textContent = String(picks.size);
  }

  // ---- heard: parts of the card's own video ----
  // One player for the card, made when the card comes on so that a tap has it ready. For a question it is only heard;
  // for an answer it is seen, in the round's own place, over its still. It starts inside a tap and never by itself.

  const films = new Map(cards.filter(({ card }) => card.querySelector("[data-part]")).map(({ card, clip }) => [card, clip ? clip.id : ""]));
  const keyOf = (ask) => ask.querySelector("[data-act=part]");
  const buttons = new Set([...films.keys()].flatMap((card) => within(card, "[data-part] [data-act=part]")));
  const played = new Set(); // the questions heard once
  const refused = new Set(); // the browser would not play it, or it was not here: Play
  let film = null; // { card, v, url }
  let now = null; // what is playing: { ask, seen, from, to, on: it has begun }

  const blobOf = (card) => (films.get(card) ? wrapped.clip(films.get(card)) : null);
  const inHand = (card) => (!!film && film.card === card) || !!blobOf(card);
  function label(ask) {
    const b = keyOf(ask);
    const card = ask.closest(".card");
    if (!b) return;
    const s = wrapped.state();
    const is = s.clips[films.get(card)];
    const here = inHand(card);
    if (!here && (!is || s.over)) {
      for (const x of within(card, "[data-part] [data-act=part]")) x.remove(); // it will never come: the words and the stills
      return;
    }
    const lost = !here && !!is && (is.state === "broken" || (s.phase === "stalled" && s.why === "failed"));
    const words = now && now.ask === ask ? "Pause" : lost ? "Try again" : !here || refused.has(ask) ? "Play" : card.classList.contains("told") ? "Watch again" : played.has(ask) ? "Play again" : "Play";
    if (b.textContent !== words) b.textContent = words;
    b.disabled = !here && !lost;
  }
  function ready(card) {
    if (film || !blobOf(card)) return;
    const f = { card, v: player(), url: files.up(blobOf(card)) };
    film = f;
    const on = (type, fn) => f.v.addEventListener(type, () => guard(() => {
      if (film === f) fn();
    }));
    on("play", () => {
      if (gone() || !now) f.v.pause(); // from the lock screen
    });
    on("pause", () => {
      if (now && now.on && f.v.paused) quiet(); // not the word, come late, of the part before it
    });
    on("ended", quiet);
    on("timeupdate", look);
    on("loadedmetadata", () => {
      if (now && Math.abs(f.v.currentTime - now.from) > 0.3) f.v.currentTime = now.from;
    });
    on("error", broke);
    f.v.className = HIDDEN;
    f.v.src = f.url;
    card.append(f.v);
  }
  // It does not play, whatever it says: out with it, its still is under it. The next tap has one made anew.
  function broke() {
    const ask = now && now.ask;
    if (ask) refused.add(ask);
    takeOut();
    if (!ask) return;
    label(ask);
    sounds(false);
  }
  function takeOut() {
    if (!film) return;
    const { v, url } = film;
    quiet();
    film = null;
    v.pause();
    v.removeAttribute("src");
    v.load();
    v.remove();
    files.down(url);
  }
  // Nothing plays: at the end of its part, held, or the step is left. The last picture stays until then.
  function quiet() {
    if (!now) return;
    const { ask, to } = now;
    const { v } = film;
    now = null;
    v.pause();
    if (v.currentTime > to + 0.05) v.currentTime = to; // the next part's first picture never stands there
    ask.dataset.snd = "ended";
    label(ask);
  }
  // Once a frame while it plays: it is seen only within its part, and stops at the end of it.
  function look() {
    if (!now) return;
    const { v } = film;
    if (v.currentTime >= now.to) {
      quiet();
      return;
    }
    const inPart = now.seen && v.readyState >= 2 && !v.seeking && v.currentTime >= now.from - 0.05;
    if (inPart) v.classList.remove(HIDDEN);
  }
  function hear(ask, seen) {
    const card = ask.closest(".card");
    quiet();
    ready(card);
    if (!film || gone()) {
      refused.add(ask); // not here yet: its button plays it once it is
      label(ask);
      return;
    }
    const { v } = film;
    const [from, to] = ((seen && ask.dataset.partTold) || ask.dataset.part).split(",").map(Number);
    const place = (seen && ask.querySelector(".vp")) || card;
    v.classList.add(HIDDEN);
    if (v.parentNode !== place) place.append(v);
    const mine = { ask, seen, from, to, on: false };
    const stands = stander(from);
    now = mine;
    if (!seen) played.add(ask);
    v.muted = muted();
    sounds(true);
    v.currentTime = from; // before anything of it is here too: then it opens there
    const no = () => {
      if (now !== mine) return; // left before it had begun
      refused.add(ask);
      quiet();
      sounds(false);
    };
    let p = null;
    try {
      p = v.play();
    } catch {
      no();
      return;
    }
    if (p && p.then) p.then(() => guard(() => {
      mine.on = true;
      refused.delete(ask);
      if (now === mine) label(ask);
    }), () => guard(no));
    else mine.on = true;
    ask.dataset.snd = "playing";
    label(ask);
    const frame = () => guard(() => {
      if (now !== mine) return;
      look();
      if (now !== mine) return;
      if (stands(win.performance.now(), v.currentTime)) {
        broke();
        return;
      }
      win.requestAnimationFrame(frame);
    });
    win.requestAnimationFrame(frame);
  }
  for (const b of buttons) {
    listen(b, "click", (e) => {
      e.stopPropagation();
      const ask = b.closest("[data-ask]");
      const card = at();
      if (busy() || !card || !card.contains(b)) return;
      if (now && now.ask === ask) quiet();
      else if (inHand(card)) hear(ask, card.classList.contains("told"));
      else wrapped.retry();
    });
  }

  // ---- marked: tap the ones that are yours ----

  for (const b of all("[data-mark]")) {
    b.setAttribute("aria-label", b.dataset.label || "");
    b.setAttribute("aria-pressed", "false");
    listen(b, "click", (e) => {
      e.stopPropagation();
      if (busy()) return;
      const card = b.closest(".card");
      b.setAttribute("aria-pressed", String(b.parentNode.classList.toggle("marked")));
      card.classList.add("used");
      for (const node of within(card, "[data-marked-count]")) node.textContent = String(within(card, ".marked").length);
      paint();
    });
  }

  return {
    takes: (node) => node instanceof win.Element && node.matches("[data-guess]") && zoneOf(node) === node,
    steps,
    held,
    buttons: [...buttons, ...[...reveals.values()].flat()],
    drop,
    mute(yes) {
      if (film) film.v.muted = yes;
    },
    leave: takeOut,
    land(card) {
      if (card.querySelector("[data-scrub]:not([data-scrub=step])")) setPlace(card, 0);
      ready(card);
      tally(card);
      // The pictures a finger runs through are ready to be shown, so the first drag does not wait for them.
      for (const img of within(card, "[data-s] img, img[data-s], [data-slide] img")) if (img.src) img.decode().catch(() => {});
    },
    stepped: question,
    told() {
      const card = at();
      if (!films.has(card)) return;
      ready(card);
      const ask = card.querySelector("[data-ask].cur[data-part]");
      if (ask) label(ask);
    },
    away() {
      drop();
      quiet();
    },
  };
}
