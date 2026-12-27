/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The ways in to the optional section once it is there to be found: the page of
// the Wrapped tab (#vWrapped), and on a look-only link, which has no tabs, a
// slip above its foot line. Both are the same buttons: the whole (its cards), its first
// video, a card's own and the extra one, each opened by a tap. What they say comes from
// js/wrapped.js parts(); the styles are css/wrapped.css.
//
// mountWays(root, { wrapped, view, open, byHand, stays, kind, here, clear, seal }) -> the way in:
//   wrapped, view    js/wrapped.js and js/views/wrapped.js
//   open(what, from) opens "whole", "video", a card's id or "extra", inside a tap or after one
//   byHand()         somebody asked for one: it does not open by itself any more
//   stays()          it is on its way to opening by itself: its fetching is not this one's to stop
//   kind             "page" or "slip"
//   here()           it is on the screen, with nothing over the app
//   clear()          the app is in front and nothing else is open
//   seal             the page's Settings button (js/views/seal.js)
//   early()          while there is no word: what the page says in its place (its
//                    tab is up before the load has answered), or "" for nothing
// The way in:
//   show()           it is on the screen (again): its fetching begins. The page
//                    fetches everything, in the order that lets the first video
//                    open soonest; the slip only the list with its stills, and
//                    the rest of what a tap asks for.
//   hide()           it is not (left, or the app is not in front): whoever
//                    waited, waits no more, and its fetching stops. What has
//                    come is kept; show() goes on from there.
//   update()         the load's word, or what early() says, may have changed.
//
// A tap on what can play opens it at once. Tapped early, a button waits: it says
// "Getting ready" and how far it is, and opens the moment it can play, if the page
// still shows and nothing else has been opened; otherwise the wait is dropped
// without a word. One waits at a time: a tap on another moves the wait, a tap on
// the same one ends it. The extra one is fetched for a tap on it only, and no further once its wait has ended.
//
// Nothing from content is ever markup: words go in as text.

import { letGoUrls } from "../tickets.js";

const SVG = "http://www.w3.org/2000/svg";
const LOOK_MS = 500; // while one waits: time alone may bring it (the backend's next minute)
const WHOLE = "whole";
const EXTRA = "extra";
const NO_NAME = "Video";
const WORDS = { "": "Getting ready", offline: "No signal", failed: "Couldn’t load. Try again" };
// The word in the paper: as wide as the sheet allows, in a drawing 358 wide.
const WIDE = 358;
const SIZE = 113;
const RUN = 331; // how wide that word is
const LARGEST = 128; // a short word grows no larger
const TOP = 13;
const FOOT = 12;
const LINE = 0.86;

export const clockText = (secs) => {
  const s = Math.max(0, Math.round(secs || 0));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};
// "1 minute 20", "29 seconds".
export function spokenTime(secs) {
  const s = Math.max(0, Math.round(secs || 0));
  const [m, rest] = [Math.floor(s / 60), s % 60];
  if (!m) return rest + (rest === 1 ? " second" : " seconds");
  return m + (m === 1 ? " minute" : " minutes") + (rest ? " " + rest : "");
}

export function mountWays(root, { wrapped, view, open, byHand = () => {}, stays = () => false, kind = "page", here, clear, seal = null, early = () => "" }) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const page = kind === "page";
  const parts = new Map(); // what -> its button and what is in it
  const urls = new Map(); // a picture of the cards -> its address
  let waiting = null; // what somebody tapped before it could play
  let timer = 0;
  let on = false; // from show() to hide()
  let version = ""; // of what is drawn
  let inked = 0; // how far down the letters are: never back
  let blank = null; // the line of early(), while the page has only that

  function el(tag, props = {}, ...kids) {
    const n = doc.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") n.className = v;
      else if (k === "role" || k.includes("-")) n.setAttribute(k, v);
      else n[k] = v;
    }
    n.append(...kids);
    return n;
  }
  function svg(tag, attrs = {}, ...kids) {
    const n = doc.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    n.append(...kids);
    return n;
  }
  const set = (n, t) => {
    if (n.textContent !== t) n.textContent = t;
  };
  const attr = (n, k, v) => {
    if (v === null) n.removeAttribute(k);
    else if (n.getAttribute(k) !== v) n.setAttribute(k, v);
  };

  // What waits, for a screen reader: said once, beside the buttons (a button's own words are read as its name).
  const says = el("p", { class: "ww-sr", role: "status" });
  const side = el("i", { "aria-hidden": "true" });
  const dates = el("span");
  const two = el("div", { class: "ww-two" });
  let letters = null; // the word cut out of the paper (the page's large button)

  // ---- the paper with the word cut out of it: holes, with the video's still behind them ----

  function cutOut(word) {
    const text = (attrs) => svg("text", { class: "ww-word", x: 9, ...attrs }, word);
    const grain = /url\(["']?(data:[^"')]*)["']?\)/.exec(win.getComputedStyle(root).getPropertyValue("--grain"));
    const hole = text({ fill: "#000" });
    const line = text({ class: "ww-word ww-line", fill: "none" });
    const sheet = (fill) => svg("rect", { x: 0, y: 0, width: "100%", height: "100%", fill });
    const paper = svg("svg", { "aria-hidden": "true", focusable: "false", preserveAspectRatio: "xMidYMid slice" },
      svg("defs", {},
        svg("mask", { id: "wwCut", maskUnits: "userSpaceOnUse", x: 0, y: 0, width: "100%", height: "100%" }, sheet("#fff"), hole),
        svg("pattern", { id: "wwGrain", width: 160, height: 160, patternUnits: "userSpaceOnUse" }, ...(grain ? [svg("image", { href: grain[1], width: 160, height: 160 })] : []))),
      svg("g", { mask: "url(#wwCut)" }, sheet("#EFE7D3"), sheet("url(#wwGrain)")),
      line);
    const pale = el("img", { class: "ww-pale", alt: "" });
    const full = el("img", { class: "ww-full", alt: "" });
    const box = el("span", { class: "ww-cut is-line" }, pale, full, paper);
    const size = (px) => {
      const high = TOP + LINE * px + FOOT;
      for (const n of [hole, line]) {
        n.setAttribute("font-size", px);
        n.setAttribute("y", TOP + LINE * px);
      }
      paper.setAttribute("viewBox", "0 0 " + WIDE + " " + high);
      box.style.aspectRatio = WIDE + " / " + high;
    };
    size(SIZE);
    return {
      word, box,
      // Fitted to the width once its face is here and it is on the screen.
      fit() {
        try {
          size(SIZE);
          const wide = line.getBBox().width; // getComputedTextLength leaves the letter-spacing out in WebKit
          if (wide > 0) size(Math.min(LARGEST, (SIZE * RUN) / wide));
        } catch {
          // as it was drawn
        }
      },
      // The still of the video; none yet: the letters are outlines on the paper.
      still(poster) {
        const src = poster ? "data:image/jpeg;base64," + poster.data : "";
        box.classList.toggle("is-line", !src);
        for (const n of [pale, full]) if (src && n.getAttribute("src") !== src) n.src = src;
      },
      // Down to where the picture is at full strength: 0 to 1, over the letters' own height.
      ink(p) {
        full.style.clipPath = p >= 1 ? "" : "inset(0 0 " + (76 - 66 * p).toFixed(1) + "% 0)";
      },
    };
  }

  // ---- the buttons ----

  function make(what) {
    const large = page && what === "video";
    const img = el("img", { alt: "", hidden: true });
    const name = el("b");
    const line = el("small");
    const wait = el("small", { class: "ww-wait", hidden: true });
    const go = el("span", { class: "ww-go" }, "Watch");
    const inner = el("i");
    const fill = el("span", { class: "ww-fill", hidden: true, "aria-hidden": "true" }, inner);
    const pic = el("span", { class: "ww-ph" }, img);
    const words = el("span", { class: "ww-tx" }, name, line);
    const cap = el("span", { class: "ww-cap" }, words);
    if (large) cap.append(go, wait);
    else words.append(wait);
    cap.append(fill);
    const withPic = page || what === WHOLE;
    const b = el("button", { type: "button", class: "ww-b" + (large ? " ww-lead" : "") }, ...(withPic ? [pic] : []), cap);
    b.dataset.what = what;
    b.addEventListener("click", () => tap(what));
    const part = { what, b, img, name, line, wait, go: large ? go : null, fill, inner, base: "", got: 0 };
    parts.set(what, part);
    return part;
  }
  const partOf = (what) => parts.get(what) || make(what);

  function picture(part, src, focus) {
    if (src && part.img.getAttribute("src") !== src) part.img.src = src;
    if (focus) part.img.style.objectPosition = focus;
    part.img.hidden = !src;
  }
  function addressOf(cover) {
    if (!cover || !cover.pic) return "";
    if (!urls.has(cover.id)) urls.set(cover.id, win.URL.createObjectURL(cover.pic));
    return urls.get(cover.id);
  }
  const length = (secs) => [el("i", { class: "ww-tri", "aria-hidden": "true" }), el("span", { class: "ww-dot" }, clockText(secs))];

  function lay(order) {
    const nodes = order.map((what) => partOf(what).b);
    if (!page) {
      if (nodes.some((n, i) => root.children[i] !== n)) root.replaceChildren(...nodes, says);
      return;
    }
    if (!side.isConnected) root.replaceChildren(el("h1", { class: "ww-sr" }, "Wrapped"), el("div", { class: "ww-head" }, el("div", { class: "ww-when" }, side, dates), ...(seal ? [seal] : [])), nodes[0], two, says);
    const small = nodes.slice(1);
    if (two.children.length !== small.length || small.some((n, i) => two.children[i] !== n)) two.replaceChildren(...small);
  }

  // Everything of it off the screen: there is no word of it any more, or it is of another version.
  function clean() {
    const images = [...parts.values()].map((part) => part.img).filter(Boolean); // one may still be loading
    parts.clear();
    root.replaceChildren();
    two.replaceChildren();
    letters = null;
    inked = 0;
    const old = [...urls.values()];
    urls.clear();
    if (old.length) letGoUrls(old, images);
  }

  function draw() {
    const word = wrapped.word();
    if (!word) {
      version = "";
      waitFor(early());
      return;
    }
    if (version !== word.v) {
      // Another version: what was drawn is of the last one. Focus stays on the same button.
      const at = [...parts.values()].find((x) => x.b === doc.activeElement);
      clean();
      version = word.v;
      drawAs(word);
      const same = at && parts.get(at.what);
      if (same) same.b.focus({ preventScroll: true });
      return;
    }
    drawAs(word);
  }
  // No word of it: nothing, or, before the load has answered, the head with one line where the dates will stand.
  function waitFor(text) {
    if (!text) {
      clean();
      return;
    }
    if (!blank || !blank.isConnected) {
      clean();
      blank = el("span", { role: "status" });
      root.replaceChildren(el("h1", { class: "ww-sr" }, "Wrapped"), el("div", { class: "ww-head" }, el("div", { class: "ww-when" }, blank), ...(seal ? [seal] : [])));
    }
    set(blank, text);
  }

  function drawAs(word) {
    const all = wrapped.parts();
    const list = all && all.v === word.v ? all : null;
    const title = (list || word).title;
    const videos = list ? list.videos : [{ what: "video", name: "", secs: 0, poster: null, focus: "" }];
    const more = videos.slice(1).map((x) => x.what);
    // The slip has room for one of the cards' videos, and the extra one.
    lay(page ? ["video", WHOLE, ...more] : [WHOLE, "video", ...more.filter((what) => what !== EXTRA).slice(0, 1), ...more.filter((what) => what === EXTRA)]);
    set(side, title.side);
    set(dates, title.dates);
    if (!page) attr(root, "aria-label", word.label);

    const act = page ? "Watch" : "Play";
    for (const { what, name, secs, poster, focus } of videos) {
      const part = parts.get(what);
      if (!part) continue;
      set(part.name, name || NO_NAME);
      if (secs && !part.line.firstChild) part.line.replaceChildren(...length(secs));
      part.base = (name || NO_NAME) + (what === "video" || !name ? "" : " video") + (secs ? ", " + spokenTime(secs) : "");
      part.act = act;
      picture(part, poster ? "data:image/jpeg;base64," + poster.data : "", focus);
    }
    const whole = parts.get(WHOLE);
    const n = list ? list.cards : 0;
    const cards = n + (n === 1 ? " card" : " cards");
    set(whole.name, word.label);
    set(whole.line, n ? cards : "Cards");
    whole.base = word.label + ", " + (n ? cards : "cards");
    whole.act = "Open";
    // The slip has fetched no picture of the cards: the video's still stands in.
    const cover = list && list.cover;
    const src = addressOf(cover);
    if (src) picture(whole, src, cover.focus);
    else if (!page && list && list.poster) picture(whole, "data:image/jpeg;base64," + list.poster.data, "50% 40%");
    else picture(whole, "", "");

    if (page) {
      if (!letters || letters.word !== title.word) {
        if (letters) letters.box.remove();
        letters = cutOut(title.word);
        parts.get("video").b.prepend(letters.box);
        letters.fit();
        const { fit } = letters;
        doc.fonts.load("900 " + SIZE + "px " + win.getComputedStyle(root).getPropertyValue("--f"), title.word).then(fit).catch(() => {});
      }
      const at = wrapped.standing("video");
      inked = at.ready ? 1 : Math.max(inked, at.total ? Math.min(0.99, at.got / at.total) : 0);
      letters.still(list && list.poster);
      letters.ink(inked);
    }
    for (const part of parts.values()) state(part);
  }

  function state(part) {
    const mine = waiting === part.what;
    const at = mine ? standing(part.what) : null;
    const why = at ? at.why : "";
    const words = mine ? WORDS[why] : "";
    part.b.classList.toggle("is-wait", mine);
    attr(part.b, "aria-busy", mine && !why ? "true" : null);
    attr(part.b, "aria-label", part.base + ". " + (words || part.act));
    set(part.wait, !page && why === "failed" ? "Try again" : words);
    part.wait.hidden = !mine;
    (part.go || part.line).hidden = mine;
    part.fill.hidden = !mine || !!why;
    part.got = mine ? Math.max(part.got, at.total ? Math.min(1, at.got / at.total) : 0) : 0;
    part.inner.style.width = (100 * part.got).toFixed(1) + "%";
    if (mine) set(says, words);
  }

  // With a lock the openings are here before anybody taps: their players too, so that a tap only plays. The first
  // video, the extra one, then the cards' own, as many as the view takes.
  function ahead() {
    if (!page || !on || waiting || !here() || !wrapped.locked()) return;
    const all = wrapped.parts();
    if (!all) return;
    const some = all.videos.map((x) => x.what);
    for (const what of ["video", EXTRA, ...some.filter((x) => x !== "video" && x !== EXTRA)]) {
      if (some.includes(what)) view.prepare({ only: what, ahead: true });
    }
  }

  // ---- tapped ----

  // The whole opens at its cards: its video has a button of its own, and follows by Watch again.
  const standing = (what) => wrapped.standing(what === WHOLE ? "cards" : what);
  // What is to be fetched, and first.
  function ask(what) {
    wrapped.first(what === "video" ? "page" : what === WHOLE ? "cards" : what);
    if (wrapped.state().why === "failed" || standing(what).why === "failed") wrapped.retry();
    wrapped.start(page ? WHOLE : what, { alone: true });
    if (page && what === EXTRA) wrapped.start(EXTRA);
  }
  function tap(what) {
    byHand();
    if (standing(what).ready && (what !== WHOLE || view.drawn())) {
      settle();
      open(what, parts.get(what).b);
      return;
    }
    if (waiting === what) {
      if (standing(what).why === "failed") wrapped.retry();
      else drop();
      draw();
      return;
    }
    if (waiting) view.unprepare(made(waiting));
    waiting = what;
    ask(what);
    // The player is made in the tap: an iPhone lets a video start with sound only where somebody asked for it.
    if (what !== WHOLE) view.prepare({ only: what });
    if (!timer) timer = win.setInterval(look, LOOK_MS);
    draw();
    look();
  }
  const made = (what) => (what === WHOLE ? "" : what); // as js/views/wrapped.js has it
  function settle() {
    waiting = null;
    win.clearInterval(timer);
    timer = 0;
    set(says, "");
  }
  // leaving: all of it stops anyway.
  function drop(leaving = false) {
    if (!waiting) return;
    const was = waiting;
    settle();
    view.unprepare(made(was));
    if (leaving) return;
    if (!page) wrapped.start("list", { alone: true });
    else if (was === EXTRA || was === WHOLE) {
      wrapped.first("page");
      if (was === EXTRA) wrapped.start(WHOLE, { alone: true });
    }
  }
  // Whether the one that waits can play now.
  function look() {
    if (!waiting) return;
    const what = waiting;
    if (!wrapped.word() || !here() || !parts.has(what) || standing(what).none) {
      drop();
      draw();
      return;
    }
    if (!standing(what).ready) return;
    // The whole opens on its first card, drawn.
    const made = what !== WHOLE || view.prepare({ cards: true, then: look });
    if (made && what === WHOLE && !view.drawn()) return;
    if (!made || !clear()) {
      drop();
      draw();
      return;
    }
    settle();
    draw();
    open(what, parts.get(what).b);
  }

  wrapped.subscribe(() => {
    if (!here()) return;
    draw();
    look();
    ahead();
  });

  return {
    show() {
      on = true;
      if (page) {
        wrapped.first("page");
        wrapped.start(WHOLE);
      } else wrapped.start("list");
      draw();
      if (letters) letters.fit();
      ahead();
    },
    hide() {
      if (!on) return;
      on = false;
      const leaving = !stays() && !view.isOpen();
      drop(leaving);
      for (const what of parts.keys()) if (what !== WHOLE) view.unprepare(what);
      if (leaving) wrapped.stop();
      draw();
    },
    update() {
      if (waiting) look();
      draw();
    },
  };
}
