/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The optional section on the screen, over the whole app: an opening screen (a
// word cut out of paper, the silent video behind it, filling with ink while
// the video arrives), the video with sound, then the cards. What it shows
// comes from js/wrapped.js; its frame is css/wrapped.css. What there is to do on
// a card (drag, guess, pick, mark) is js/views/wrappedplay.js.
//
// A pack with music (js/wrapped.js MUSIC) plays it under the cards from the first
// tap on, with a Mute button beside the X, and its cards change on the beat: a run
// of pictures before the first, a cut to each next one, and on the card for a
// moment --t0 and --gap (ms), from which its styles time its words. The numbers of
// the music are the styles' own: --m-from, --m-to, --m-beat, --m-down and --m-vol
// (js/views/wrappedsound.js nums) on .stage, which has the class has-snd. With less
// motion the cards change at once. A pack without plays as if none of this were here.
//
// mountWrapped(body, { wrapped, phone, reduce, closed }) -> the view:
//   open({ auto, from, only, cards })  auto: it opens by itself (a fault then closes it and
//                    says nothing). from: the control focus goes back to.
//                    cards: at the first card, without the video before it.
//                    only: "video", "extra", or a card's id: just that video, full screen,
//                    with no cards. Here already, it plays at once with sound (call
//                    it inside the tap); else its page says how far it is. At its end
//                    Watch again or Done. It is not having seen the whole.
//                    Call wrapped.start() before it, with the same video.
//                    Refused sound by the browser it stands paused on its first
//                    picture with a large Play; it is never played silently.
//   prepare({ only, cards }) makes the whole of it out of sight, once it is all here: the
//                    opening screen, the video in its player, the cards. Nothing
//                    is on the screen, plays, or holds the app. Again: made anew
//                    only for another version. False: it cannot be made.
//                    only: that video, still to come. Called inside the tap that
//                    asks for it, so that open() may start it with sound later.
//                    cards, then: for open({ cards: true }); then() once they are drawn.
//                    ahead (with only, and a lock: js/wrapped.js locked()): one more, beside the others, before
//                    anybody asks, with its opening in its player, so that a tap only has to play it. False: it can't
//                    yet, or READY_MAX are there.
//   unprepare(what)  what is only prepared goes, or only that one ("": the whole); the fetching is left as it is.
//   ready()          made, and complete the moment it opens. open() then shows it.
//   drawn()          made, and its cards are: open({ cards: true }) shows the first at once.
//   close()          takes it down, and says nothing of having been seen. What was
//                    only prepared goes too.
//   isOpen()         on the screen: not what is only prepared.
//   test             go(card, step), state(), video(), clips(), clip(), music(), sound() and made(), for the click-through tests.
// phone: #phone, which is inert and has the class wrapped-open while it is
// open; closed(): it was on the screen and is closed. The class holds a new version's reload (js/app.js safeToReload).
// reduce(): whether this phone asks for less motion.
//
// The app is never blocked: Skip and the X work in every state, Back and
// Escape close it, and whatever goes wrong here closes it and leaves the app
// as it was. Nothing from content is ever markup: words go in as text.
//
// What is shown is for looking at here: no menu, selection, copy, drag, casting
// or picture in picture, a plain page over it while the app is not in front, and
// nothing in print (css/wrapped.css). Of the cards only the one on the screen is
// in the page: a page saved, or read by a tool, has no more than that. It keeps
// honest people honest and no more: a web page cannot stop a screen recording.

import { offWord } from "../format.js";
import { letGoUrls } from "../tickets.js";
import { OPEN, videoType } from "../wrapped.js";
import { cssFault, drawCard } from "../wrappeddraw.js";
import { mountPlay, stander } from "./wrappedplay.js";

const SVG = "http://www.w3.org/2000/svg";
// The word down the page, drawn for a page 812 high (a shorter one gets a smaller word).
const PAGE = 812;
const BASE = 212;
const RUN = 730; // the letters' steps add up to this
const MIDDLE = 103;
const INK_TOP = 75;
const INK_END = 794;
const CLOCK_FIRST = 450; // the ink has faded before the silent video starts
const OPEN_ANYWAY_MS = 1500; // a browser that does not say it has opened the video
const DIM_MS = 3000;
const LET_GO_MS = 2000; // the address of a video that is not in hand any more, after its player was put down
const COUNT_MS = 720;
const READY_MAX = 3; // videos made ready ahead of a tap, with the one that is open; 1 once one has failed, then none
const STANDS_MS = 1200; // it says it plays, and has not moved in so long
const OPENS_MS = 3000; // a player made ready ahead has its opening, and does not know its video after so long
const BURST_MS = 78; // each of the quick pictures before a card
// A pack with music: its cards change on the beat (js/views/wrappedsound.js). In ms, and in beats.
const LEAD_MS = 50; // a change is at least so far from the tap
const NO_BEAT_MS = 90; // a change with no beat to go by
const PUSH = { duration: 320, easing: "cubic-bezier(.2,.85,.25,1)" }; // the new card settles
const SOONER_MS = 20; // the page has opened onto the first of them so long before the second beat
const LONG_RUN = 4; // so many of the pictures before the first card stand a whole beat, the others half
// The player's own styles inside the cards' shadow root: names for a screen reader, nothing to see; and what
// css/wrapped.css says of the rest: nothing to select, drag or hold down. A tap on a picture is the card's.
const OWN_CSS = ".wr-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}" +
  "*{-webkit-touch-callout:none!important;-webkit-user-select:none!important;user-select:none!important;-webkit-user-drag:none!important}" +
  "img:not([data-pick]):not([data-act]){pointer-events:none!important}" +
  ".wv-slot>video{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;pointer-events:none!important}" +
  // For js/views/wrappedplay.js: a drag is the card's own; a video that is only heard is not seen.
  "[data-slide],[data-scrub],[data-guess]{touch-action:none}[data-tally][hidden]{display:none!important}[data-act=part]:disabled{opacity:.4}[data-part] video{pointer-events:none!important}" +
  ".wr-snd{position:absolute!important;left:0!important;top:0!important;width:2px!important;height:2px!important;opacity:0!important;pointer-events:none!important}";
const NOT_HERE = ["contextmenu", "copy", "cut", "selectstart", "dragstart"];
const ON_TOP = "matWrapped"; // our state in the browser's history, so Back closes it

const clockText = (t) => {
  const s = Math.max(0, Math.floor(t || 0));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};
const MORE = 2; // pieces: once it has run out, it goes on when so many more are here
const mb = (n) => (n / 1e6).toFixed(1);
const getting = (offline) => (offline ? offWord({ hasNetwork: false }) + "." : "Getting the video");
const NOT_GOT = "Couldn’t get the video.";
// What a card's own video says of itself (the card's data-clip, for its styles) -> the words on its button.
const CLIP_WORDS = { wait: "Play", failed: "Try again", before: "Play", playing: "Pause", paused: "Play", ended: "Watch again" };

export function mountWrapped(body, { wrapped, phone, reduce = () => false, closed = () => {} }) {
  const doc = body.ownerDocument;
  const win = doc.defaultView;
  const host = doc.createElement("div");
  host.id = "wrapped";
  host.hidden = true;
  host.tabIndex = -1;
  host.setAttribute("role", "dialog");
  host.setAttribute("aria-modal", "true");
  body.append(host);

  let cur = null; // the open one, or the one made ready (on: it is on the screen)
  const made = new Map(); // what -> one video by itself, made ready ahead of a tap (ahead)
  let readyMax = READY_MAX;
  let serial = 0;
  // Which player's buffer is taking a part: one at a time among all of them (iOS 26.2 fails, just after a start, when two do).
  let giving = null;
  function given(t) {
    if (giving !== t) return;
    giving = null;
    for (const c of [cur, ...made.values()]) if (c && c.take) guard(c, c.take.feed);
  }
  let leaving = false; // our own history.back() is on its way

  // props: properties; "class" and names with a dash or "role" as attributes. kids: elements or texts.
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
  // A video with none of the browser's own keys on it, played in its place on the page.
  function player(props) {
    const v = el("video", { playsInline: true, preload: "auto", disablePictureInPicture: true, disableRemotePlayback: true, ...props });
    v.setAttribute("controlslist", "nodownload noplaybackrate noremoteplayback");
    v.setAttribute("x-webkit-airplay", "deny");
    v.setAttribute("playsinline", "");
    v.setAttribute("webkit-playsinline", "");
    v.setAttribute("aria-hidden", "true");
    return v;
  }
  // A video's file has one address for as long as it is in hand, not a new one each time it is played: Safari goes on
  // asking for it for a moment after its player was put down, and one that has been let go by then is an error in its
  // log. How long that moment is, nothing says.
  const files = new Map(); // Blob -> { url, used: the players that have it }
  function fileUrl(blob) {
    const f = files.get(blob) || { url: win.URL.createObjectURL(blob), used: 0 };
    files.set(blob, f);
    f.used++;
    return f.url;
  }
  // A player was put down. Any other address (a video that came piece by piece) was for that player only.
  function fileDown(url) {
    const f = [...files.values()].find((x) => x.url === url);
    if (f) f.used--;
    else win.setTimeout(() => letGoUrls([url]), LET_GO_MS);
    letGoFiles();
  }
  function letGoFiles() {
    for (const [blob, f] of files) {
      if (f.used || wrapped.holds(blob)) continue;
      files.delete(blob);
      win.setTimeout(() => letGoUrls([f.url]), LET_GO_MS);
    }
  }
  wrapped.subscribe(letGoFiles);
  const speaker = () => svg("svg", { viewBox: "0 0 18 18", "aria-hidden": "true" },
    svg("path", { class: "body", d: "M2 6.6h3.2L9 3.4v11.2L5.2 11.4H2z" }), svg("path", { class: "on", d: "M11.6 6.6a3.4 3.4 0 010 4.8M13.9 4.4a6.5 6.5 0 010 9.2" }), svg("path", { class: "off", d: "M12 6.8l4 4.4M16 6.8l-4 4.4" }));
  const cross = () => svg("svg", { viewBox: "0 0 12 12", "aria-hidden": "true" }, svg("path", { d: "M1 1l10 10M11 1L1 11" }));

  // ---- opening and closing ----

  // Everything of it, out of sight. Null when it cannot be made.
  function make({ auto, only, cards = false, ahead = false }) {
    const c = { auto, only, ahead, wanted: cards, on: false, dead: false, nodes: [], gone: true, from: null, undo: [], turn: 0, v: wrapped.state().v, made: false, typed: false };
    if (ahead) made.set(only, c);
    else cur = c;
    try {
      c.calm = !!reduce();
      titlePage(c, wrapped.word());
      c.take.away(true); // nothing plays yet
      c.undo.push(wrapped.subscribe(() => guard(c, () => update(c))));
      c.take.layout();
      update(c);
    } catch {
      shut(c);
    }
    return c.dead ? null : c;
  }
  // Room among what is made ready ahead for one more player: the whole has several of its own.
  function makeRoom(only) {
    const old = made.get(only);
    if (old) unmake(old);
    while (made.size && (!only || made.size >= readyMax)) unmake([...made.values()].pop());
  }

  function prepare({ only = "", cards = false, then = null, ahead = false } = {}) {
    const { v } = wrapped.state();
    if (ahead) {
      const old = made.get(only);
      if (old && old.v !== v) unmake(old);
      if (made.has(only)) return true;
      if (!only || !v || !wrapped.word() || (cur && cur.on) || made.size + (cur ? 1 : 0) >= readyMax || !wrapped.streams(only) || !wrapped.standing(only).ready) return false;
      return !!make({ auto: false, only, ahead });
    }
    if (cur && !cur.on && (cur.v !== v || cur.only !== only)) unmake(cur);
    if (cur) {
      if (!cur.on) Object.assign(cur, { wanted: cards, then });
      return true;
    }
    if (!wrapped.word()) return false;
    makeRoom(only);
    const c = make({ auto: !only, only, cards });
    if (!c) return false;
    c.then = then;
    if (only) {
      c.take.touched();
      return true;
    }
    // The faces of the opening screen's own words, which the browser fetches only for words it shows.
    const typed = () => (c.typed = true);
    const style = win.getComputedStyle(host);
    const faces = ["--f", "--seal", "--dot"].map((name) => style.getPropertyValue(name));
    wait(c, OPEN_ANYWAY_MS, typed);
    Promise.all(faces.map((face, i) => doc.fonts.load((i ? "400" : "900") + " 20px " + face, c.take.el.textContent))).then(typed, typed);
    return true;
  }
  const unprepare = (what) => {
    if (cur && !cur.on && (what === undefined || cur.only === what)) unmake(cur);
    for (const c of [...made.values()]) if (what === undefined || c.only === what) unmake(c);
  };
  // The cards are waited for when they are here to be drawn; ones still on their way come while the video plays.
  const ready = () => !!cur && !cur.on && !cur.only && cur.v === wrapped.state().v && (cur.made || !wrapped.state().cards.ready) && cur.typed && (cur.film === "none" || cur.take.ready());
  const drawn = () => !!cur && !cur.on && !cur.only && cur.v === wrapped.state().v && cur.made;

  function open({ auto = false, from = null, only = "", cards = false } = {}) {
    if ((cur && cur.on) || !wrapped.word()) return;
    if (cur && (cur.only !== only || cur.v !== wrapped.state().v)) unmake(cur);
    const there = made.get(only);
    if (!cur && there && there.v === wrapped.state().v) {
      made.delete(only);
      cur = there;
      there.ahead = false;
      there.take.shown();
    }
    if (!cur) makeRoom(only);
    const c = cur || make({ auto, only, cards });
    if (!c) return;
    c.wanted = cards;
    if (only) update(c); // what has only just come reaches its player before it is asked to play
    if (cur !== c) return;
    const active = doc.activeElement;
    c.auto = auto;
    c.from = from || (active && active !== body ? active : null);
    try {
      c.on = true;
      host.setAttribute("aria-label", wrapped.word().label);
      phone.inert = true;
      phone.classList.add("wrapped-open");
      host.hidden = false;
      listen(c, win, "popstate", () => {
        if (win.history.state && win.history.state[ON_TOP]) return;
        leave(c);
      });
      listen(c, doc, "keydown", (e) => key(c, e), true);
      notHere(c, doc);
      const cover = el("div", { id: "wrapCover", "aria-hidden": "true" });
      host.append(cover);
      c.nodes.push(cover);
      const away = (yes) => {
        cover.hidden = !yes;
        c.gone = yes;
        c.take.away(yes);
        if (c.shown) c.shown.away(yes);
        if (c.sound) c.sound.away(yes);
      };
      const hidden = () => doc.visibilityState === "hidden";
      c.starting = !!(only && c.film && wrapped.locked()); // replay() below is the first thing asked of its player
      listen(c, doc, "visibilitychange", () => away(hidden()));
      listen(c, win, "pagehide", () => away(true));
      listen(c, win, "pageshow", () => away(hidden()));
      away(hidden());
      onTop();
      host.focus({ preventScroll: true });
      c.take.layout();
      if (cards) wakeSound(c); // it is a tap that asks for them
      if (cards || c.film === "none") wantCards(c);
      else if (only && c.film) c.take.replay(); // inside the tap, so that it may have sound
      c.starting = false;
      update(c);
    } catch {
      close();
    }
  }

  // Off the page, the fetching left as it is.
  function unmake(c) {
    if (cur === c) cur = null;
    if (made.get(c.only) === c) made.delete(c.only);
    c.dead = true;
    for (const fn of [...c.undo.reverse(), () => c.nodes.forEach((n) => n.remove())]) {
      try {
        fn();
      } catch {
        // the next one still has to run
      }
    }
  }

  // One that is made ready ahead just goes; a fault in it is not tried again and again.
  function shut(c) {
    if (c === cur) close();
    else unmake(c);
  }
  function failed(c) {
    readyMax = readyMax > 1 ? 1 : 0;
    unmake(c);
  }

  function close() {
    const c = cur;
    if (!c) return;
    if (c.only && !c.on) {
      unmake(c); // whoever asked for it is still waiting for what is being fetched
      return;
    }
    if (c.on) {
      phone.inert = false;
      phone.classList.remove("wrapped-open");
      host.hidden = true;
    }
    unmake(c);
    const each = [
      () => wrapped.stop(),
      ...(!c.on ? [] : [
        () => host.removeAttribute("aria-label"),
        () => {
          if (c.from && c.from.isConnected) c.from.focus({ preventScroll: true });
          else if (doc.activeElement && doc.activeElement !== body) doc.activeElement.blur();
        },
        () => {
          if (!win.history.state || !win.history.state[ON_TOP]) return;
          leaving = true;
          win.history.back();
        },
        closed,
      ]),
    ];
    for (const fn of each) {
      try {
        fn();
      } catch {
        // the next one still has to run
      }
    }
  }

  // Our state on top of the browser's history. One left there by a page that reloaded while open serves again.
  function onTop() {
    if (win.history.state && win.history.state[ON_TOP]) return;
    win.history.pushState({ [ON_TOP]: 1 }, "");
  }
  // The answer to our own back(). Opened again before it came: the state is put back.
  win.addEventListener("popstate", (e) => {
    if (!leaving) return;
    leaving = false;
    e.stopImmediatePropagation();
    if (cur && cur.on) onTop();
  });

  // Runs fn for one that is still there; a throw closes it.
  function guard(c, fn) {
    if (c.dead) return;
    try {
      fn();
    } catch {
      if (c.ahead) failed(c);
      else shut(c);
    }
  }
  function listen(c, target, type, fn, capture = false) {
    const run = (e) => guard(c, () => fn(e));
    target.addEventListener(type, run, capture);
    c.undo.push(() => target.removeEventListener(type, run, capture));
  }
  const notHere = (c, target) => {
    for (const type of NOT_HERE) listen(c, target, type, (e) => e.preventDefault(), true);
  };
  // fn after ms, unless it has closed or, with turn, something else has begun since.
  function wait(c, ms, fn, turn = null) {
    const t = win.setTimeout(() => guard(c, () => {
      if (turn === null || turn === c.turn) fn();
    }), ms);
    c.undo.push(() => win.clearTimeout(t));
    return t;
  }
  // Inside a tap: what may be heard from here on.
  function wakeSound(c) {
    c.tapped = true;
    if (c.sound) c.sound.wake();
  }
  // Its music, once the list names some; whatever goes wrong with it, there is none. c.muted: the person's own word.
  function withSound(c) {
    c.sounds = true;
    import("./wrappedsound.js").then(({ mountSound }) => {
      if (c.dead) return;
      c.sound = mountSound({ win, bytes: wrapped.music, nums: () => c.nums() });
      c.undo.push(() => c.sound.close());
      c.sound.away(c.gone);
      c.sound.mute(!!c.muted);
      if (c.tapped) c.sound.wake();
      if (c.shown) c.shown.sing();
    }).catch(() => {});
  }
  function leave(c) {
    if (!c.only) wrapped.markSeen();
    close();
  }

  function key(c, e) {
    const step = !c.shown ? null : e.key === "ArrowRight" ? c.shown.next : e.key === "ArrowLeft" ? c.shown.back : null;
    let act = e.key === "Escape" ? () => leave(c) : step;
    // Space is the button's own on a button.
    if (e.key === " " && c.shown && !(e.composedPath()[0] instanceof win.HTMLButtonElement)) act = c.shown.next;
    if (!act || e.altKey || e.ctrlKey || e.metaKey) return;
    if (step && c.shown.takes(e.composedPath()[0])) return; // a slider's own, while it has the focus
    e.preventDefault();
    e.stopPropagation();
    wakeSound(c);
    act();
  }

  // ---- what the fetching has brought ----

  function update(c) {
    const s = wrapped.state();
    if (c.ahead && (!wrapped.word() || (s.v && s.v !== c.v))) {
      unmake(c); // of a version that is not up any more
      return;
    }
    if (!c.on && !c.v) c.v = s.v; // made before the list was here
    if (!c.only && s.music !== "none" && !c.sounds) withSound(c);
    const own = c.only ? wrapped.standing(c.only) : null; // the one video this is about
    const about = wrapped.about(c.only || "video");
    if (about && !c.about) {
      c.about = about;
      c.take.known(about);
    }
    const clip = !!own && c.only !== "video";
    const here = clip ? own.ready : s.video.ready && !(own && own.none);
    const waiting = c.shown ? false : c.wanted ? !s.cards.ready : !here;
    // Nothing more will come, or nothing at all could be had: the app, as if it had never opened.
    if (waiting && (s.over || (own && own.none) || (c.auto && s.why === "failed" && !about))) {
      shut(c);
      return;
    }
    c.take.say(s, own);
    // By itself, one whose rest does not come says so (Try again) before it is given to the player.
    // Let go of under the cards: made anew only when it is asked for again.
    if (here && !c.film && !(c.shown && c.dropped) && !(own && own.why === "failed")) {
      c.film = "asked";
      c.dropped = false;
      if (!wrapped.streams(c.only || "video")) {
        const blob = wrapped.file(c.only || "video");
        if (blob) c.take.film(blob);
        else noFilm(c);
      } else if (!c.take.stream()) {
        if (c.ahead) {
          failed(c);
          return;
        }
        c.film = null;
        wrapped.whole(); // it says so when it has looked at it
      }
      if (c.dead) return;
    }
    // Made ready beforehand, so they are there the moment they are wanted.
    if (!c.only && s.cards.ready && !c.deck) {
      c.deck = makeCards(c).catch(() => null);
      c.deck.then((deck) => {
        c.made = true;
        c.drawn = deck;
        if (!deck && !c.on && c.film === "none" && cur === c) close(); // nothing of it can be shown
        if (c.then && !c.on && cur === c) c.then();
      });
    }
    c.take.feed();
    if (c.sound) c.sound.told();
    if (c.shown) c.shown.told();
    else if (c.on && c.wanted && c.deck) showCards(c);
  }
  // A video that will not open: the cards, nothing said (not on the screen yet: once it is).
  function noFilm(c) {
    if (c.film === "none") return;
    c.film = "none";
    if (c.only) shut(c);
    else if (c.on && !c.shown) wantCards(c);
  }

  function wantCards(c) {
    c.wanted = true;
    c.take.rest();
    wrapped.first("cards");
    if (!c.deck) {
      c.take.mode("wait");
      wrapped.start(); // carries on if it had stopped
    }
    update(c);
  }

  function showCards(c) {
    c.deck.then((deck) => guard(c, () => {
      if (!c.wanted || c.shown) return;
      if (!deck) {
        close(); // nothing it can show
        return;
      }
      wrapped.markSeen();
      c.shown = deck;
      c.take.el.hidden = true;
      deck.host.hidden = false;
      host.focus({ preventScroll: true });
      deck.first();
    }));
  }
  // Back from the cards to the video, inside the tap that asked for it.
  function watchAgain(c) {
    c.shown.host.hidden = true;
    c.shown.off();
    c.shown = null;
    c.wanted = false;
    c.take.el.hidden = false;
    host.focus({ preventScroll: true });
    if (c.film === "none") wantCards(c);
    else if (c.take.ready()) c.take.replay();
    else {
      wrapped.first("video");
      c.take.mode("load");
      update(c);
    }
  }

  // ---- the cards ----

  // Everything the cards are, drawn and out of sight; null when there is nothing it can show.
  async function makeCards(c) {
    const made = await wrapped.cards();
    if (!made || cur !== c || cssFault(made.css)) return null;
    const sheets = [made.css, OWN_CSS].map((text) => {
      const sheet = new win.CSSStyleSheet();
      sheet.replaceSync(text);
      return sheet;
    });
    const faces = await Promise.all(made.fonts.map(async ({ family, buffer, weight, stretch, style }) => {
      try {
        return await new win.FontFace(family, buffer, { weight, stretch, style }).load();
      } catch {
        return null; // the next font its styles name
      }
    }));
    if (cur !== c) return null;
    for (const face of faces) if (face) doc.fonts.add(face);
    c.undo.push(() => faces.forEach((face) => face && doc.fonts.delete(face)));

    const urls = new Map();
    const imgs = []; // every picture, read by the browser beforehand, in the page or not
    c.undo.push(() => letGoUrls(urls.values(), imgs));
    const picUrl = (pics, id) => {
      if (!pics[id]) return "";
      if (!urls.has(id)) urls.set(id, win.URL.createObjectURL(pics[id]));
      return urls.get(id);
    };
    const list = [];
    for (const { id, steps, flash, tree, pics, clip } of made.cards) {
      const card = drawCard(tree, { doc, picUrl: (pic) => picUrl(pics, pic) });
      if (!card) continue;
      if (steps && !card.dataset.steps) card.dataset.steps = String(steps);
      if (flash && !card.dataset.flash) card.dataset.flash = String(flash);
      const burst = (card.dataset.burst || "").split(",").filter(Boolean).map((pic) => picUrl(pics, pic)).filter(Boolean);
      imgs.push(...card.querySelectorAll("img"), ...burst.map((url) => el("img", { src: url })));
      list.push({ id, card, burst, clip });
    }
    if (!list.length) return null;
    // What the content's styles do stays inside the inner box; the clear button lies over it, on the X.
    const at = el("div", { id: "wrapCards" });
    const out = el("button", { id: "wrapOut", type: "button", tabIndex: -1, "aria-hidden": "true" });
    const box = el("div", { id: "wrapBox", hidden: true }, el("div", {}, at), out);
    listen(c, out, "click", () => leave(c));
    const root = at.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = sheets;
    notHere(c, root); // some of these stay inside it
    const deck = engine(c, root, list, out);
    host.append(box);
    c.nodes.push(box);
    return { ...deck, host: box };
  }

  // The cards as they were approved: taps, steps, counts, the quick pictures, one picture growing into the next.
  function engine(c, root, list, out) {
    let { calm } = c;
    const song = wrapped.state().music !== "none"; // also when it does not come
    const tune = () => song && !calm;
    let at = -1;
    let step = 0;
    let busy = false;
    let round = 0; // goes up when they are put away
    const all = list.map((x) => x.card);
    const within = (node, q) => [...node.querySelectorAll(q)];
    const tap = (node, fn) => listen(c, node, "click", (e) => {
      e.stopPropagation();
      fn();
    });

    const fills = all.map(() => el("b"));
    const x = el("button", { class: "x", type: "button", "aria-label": "Close" }, cross());
    const snd = song && el("button", { class: "x snd", type: "button", "aria-label": "Mute", "aria-pressed": "false" }, speaker());
    const top = el("div", { class: "top" }, el("div", { class: "segs" }, ...fills.map((b) => el("i", {}, b))), ...(snd ? [snd] : []), x);
    const burst = el("img", { class: "burst", alt: "" });
    const flash = el("div", { class: "flash" });
    const goBack = el("button", { class: "wr-sr", type: "button" }, "Back");
    const goNext = el("button", { class: "wr-sr", type: "button" }, "Next");
    const says = el("p", { class: "wr-sr", role: "status" });
    const stage = el("div", { class: song ? "stage has-snd" : "stage" }, goBack, goNext, says, top, burst, flash);
    root.append(stage);
    const inAll = (q) => all.flatMap((card) => within(card, q));
    const noBurst = () => {
      burst.style.display = "none";
      burst.removeAttribute("src");
    };

    // The clear button goes where the X is, no larger, so no tap beside it is lost; with no X to be found on
    // the screen, or one of another size, into the corner (css/wrapped.css).
    function overX() {
      const r = x.getBoundingClientRect();
      const b = out.parentNode.getBoundingClientRect();
      const there = [r.width, r.height].every((n) => n >= 24 && n <= 64) && r.left >= b.left && r.top >= b.top && r.right <= b.right && r.bottom <= b.bottom;
      const at = { left: r.left - b.left, top: r.top - b.top, width: r.width, height: r.height };
      for (const [k, n] of Object.entries(at)) out.style[k] = there ? n + "px" : "";
    }
    for (const type of ["resize", "orientationchange"]) listen(c, win, type, overX);

    const fmt = (n, d) => (d ? n.toFixed(d) : Math.round(n).toLocaleString("en-US"));
    function put(node, n) {
      const s = fmt(n, Number(node.dataset.dec || 0));
      const cut = "break" in node.dataset ? s.indexOf(",") + 1 : 0;
      if (cut) node.replaceChildren(s.slice(0, cut), el("br"), s.slice(cut));
      else node.textContent = s;
    }
    function count(node) {
      const to = Number(node.dataset.count);
      const from = Number(node.dataset.from || 0);
      if (calm) {
        put(node, to);
        return;
      }
      const t0 = win.performance.now();
      const tick = (t) => guard(c, () => {
        const k = Math.min(1, (t - t0) / COUNT_MS);
        put(node, k < 1 && node.isConnected ? from + (to - from) * (1 - (1 - k) ** 3) : to);
        if (k < 1 && node.isConnected) win.requestAnimationFrame(tick);
      });
      tick(t0);
    }
    function paint() {
      fills.forEach((b, i) => {
        const n = play.steps(all[i]);
        b.style.width = (i < at ? 100 : i > at ? 0 : n ? 8 + (92 * Math.min(step, n)) / n : 100) + "%";
      });
    }
    // by: "drag" when a finger brought it there: its numbers have moved with it.
    function setStep(card, n, fresh, by = "") {
      step = n;
      sounded = false;
      card.dataset.step = String(n);
      card.dataset.by = by;
      for (const node of within(card, "[data-i]")) {
        const i = Number(node.dataset.i);
        node.classList.toggle("shown", i <= n);
        node.classList.toggle("cur", i === n && !fresh);
      }
      for (const node of within(card, "[data-late]")) {
        const late = Number(node.dataset.late || 1);
        if (n === late && by) put(node, Number(node.dataset.count));
        else if (n === late && !fresh) count(node);
        else if (n < late && node.dataset.from) put(node, Number(node.dataset.from));
        else if (n > late) put(node, Number(node.dataset.count));
      }
      play.stepped(card, n, fresh);
      hush();
      paint();
    }
    // The music is silent while a card has something of its own to be heard: on a card with a video played whole, while
    // a question that is heard is asked, and once a part has sounded, until the step or the card changes.
    let sounded = false;
    function hush() {
      const card = all[at];
      if (c.sound && card) c.sound.hold(sounded || !!here() || (card.classList.contains("asked") && !!card.querySelector("[data-ask].cur[data-part-told]")));
    }
    function muteTo(yes) {
      c.muted = yes;
      snd.setAttribute("aria-label", yes ? "Unmute" : "Mute");
      snd.setAttribute("aria-pressed", String(yes));
      snd.classList.toggle("is-muted", yes);
      if (c.sound) c.sound.mute(yes);
      for (const f of films) if (f.v) f.v.muted = yes;
      play.mute(yes);
    }
    c.nums = () => {
      const style = win.getComputedStyle(stage);
      return Object.fromEntries(["from", "to", "beat", "down", "vol"].map((k) => [k, parseFloat(style.getPropertyValue("--m-" + k))]));
    };
    // ---- a card's own video ----
    // Whole, in memory; in the page only while it plays or is held, on the one card that is on. mode: "",
    // "playing", "paused" or "ended"; with "" the card says how far the fetching is.
    const films = list.flatMap(({ card, clip }) => {
      const act = (name) => within(card, "[data-act=" + name + "]").find((n) => n instanceof win.HTMLButtonElement) || null;
      const f = { card, id: clip && clip.id, secs: clip && clip.secs, button: act("clip"), stop: act("clip-stop"), slot: card.querySelector(".wv-slot"), time: card.querySelector(".wv-time"), mode: "", v: null, url: "" };
      if (!clip || !f.button || !f.slot) {
        if (f.time) f.time.remove(); // beside a plain still it would promise a video
        return [];
      }
      f.own = f.time ? [...f.time.childNodes] : [];
      return [f];
    });
    const here = () => films.find((f) => f.card === all[at]);
    function told() {
      const f = here();
      if (f) say(f);
      play.told();
    }
    function say(f) {
      const s = wrapped.state();
      const is = s.clips[f.id];
      const held = !!is && is.state === "here";
      if (!f.v && !held && (s.over || !is)) {
        // It will never come: the card with its still, and no word of a video.
        films.splice(films.indexOf(f), 1);
        delete f.card.dataset.clip;
        f.card.style.removeProperty("--got");
        for (const n of [f.time, f.button, f.stop]) if (n) n.remove();
        return;
      }
      const stalled = s.phase === "stalled" ? s.why : "";
      const state = f.mode || (held ? "before" : is.state === "broken" || stalled === "failed" ? "failed" : "wait");
      f.card.dataset.clip = state;
      if (state === "wait") f.card.style.setProperty("--got", String(is.total ? is.got / is.total : 0));
      else f.card.style.removeProperty("--got");
      const words = CLIP_WORDS[state];
      if (f.button.textContent !== words) f.button.textContent = words;
      f.button.setAttribute("aria-label", words);
      f.button.disabled = state === "wait";
      if (f.v) clock(f);
      else if (f.time && (state === "wait" || state === "failed")) f.time.textContent = state === "wait" ? getting(stalled === "offline") : NOT_GOT;
      else if (f.time) f.time.replaceChildren(...f.own);
      if (f.card.isConnected) overX();
    }
    // How far it has played: in words, and as the width of this card's bar.
    function clock(f) {
      const long = Number.isFinite(f.v.duration) && f.v.duration > 0 ? f.v.duration : f.secs;
      if (f.time) f.time.textContent = clockText(f.v.currentTime) + " / " + clockText(Math.round(long));
      fills[at].style.width = Math.min(100, (100 * f.v.currentTime) / long) + "%";
    }
    // Its button. The video is made in the tap itself, so that it may have sound.
    function press(f) {
      if (busy || f !== here()) return;
      if (f.v) {
        if (f.v.paused) run(f, () => {});
        else f.v.pause();
        return;
      }
      const blob = wrapped.clip(f.id);
      if (!blob) {
        if (f.card.dataset.clip === "failed") wrapped.retry();
        return;
      }
      if (c.gone) return;
      const v = player();
      const on = (type, fn) => v.addEventListener(type, () => guard(c, () => {
        if (f.v === v) fn();
      }));
      const fails = () => {
        takeOut(f);
        say(f);
      };
      const mode = () => {
        if (v.ended) return;
        f.mode = v.paused ? "paused" : "playing";
        if (v.paused) f.run = null; // held: nothing to watch
        say(f);
      };
      on("play", () => {
        if (c.gone) v.pause(); // from the lock screen
        mode();
      });
      on("pause", mode);
      on("timeupdate", () => clock(f));
      on("error", fails);
      on("ended", () => {
        takeOut(f);
        f.mode = "ended";
        if (step < play.steps(f.card)) setStep(f.card, step + 1);
        say(f);
      });
      f.v = v;
      f.url = fileUrl(blob);
      f.mode = "playing";
      v.src = f.url;
      f.slot.append(v);
      run(f, fails);
      if (f.v) say(f);
    }
    function run(f, refused) {
      const { v } = f;
      let p = null;
      v.muted = !!c.muted;
      try {
        p = v.play();
      } catch {
        refused();
        return;
      }
      // One that says it plays and stands still: its still again, and Play.
      const mine = (f.run = {});
      const stands = stander(v.currentTime);
      const frame = () => guard(c, () => {
        if (f.v !== v || f.run !== mine) return;
        if (stands(win.performance.now(), v.currentTime)) {
          takeOut(f);
          say(f);
        } else win.requestAnimationFrame(frame);
      });
      win.requestAnimationFrame(frame);
      if (p && p.catch) p.catch((e) => guard(c, () => {
        if (f.run === mine) f.run = null;
        if (f.v === v && e.name !== "AbortError") refused(); // aborted: held or put away before it had begun
      }));
    }
    function takeOut(f) {
      const { v, url } = f;
      f.mode = "";
      if (!v) return;
      f.v = null;
      f.url = "";
      v.pause();
      v.removeAttribute("src");
      v.load();
      v.remove();
      fileDown(url);
      if (at >= 0) paint();
    }
    // A tap on, back or on Done while it plays or is held: it goes. True: there was one.
    function halt() {
      const f = here();
      if (!f || !f.v) return false;
      takeOut(f);
      say(f);
      return true;
    }
    // The card is leaving: the next time it is on, it starts over.
    function putBack() {
      const f = here();
      if (!f) return;
      takeOut(f);
      say(f);
    }

    const light = (opacity, duration, easing = "linear") => {
      if (!calm) flash.animate([{ opacity }, { opacity: 0 }], { duration, easing });
    };
    const doFlash = () => light(0.85, 150, "ease-out");
    function doBurst(urls, done) {
      if (calm || !urls.length) {
        done();
        return;
      }
      let i = 0;
      const mine = round;
      burst.style.display = "block";
      busy = true;
      const nx = () => {
        if (mine !== round) return;
        if (i < urls.length) {
          burst.src = urls[i++];
          wait(c, BURST_MS, nx);
          return;
        }
        noBurst();
        busy = false;
        doFlash();
        done();
      };
      nx();
    }
    // A change on its way, one at a time: nothing else is done meanwhile, and a tap ends it there and then (end). stop
    // puts away what moves, then() is what comes after it.
    let flight = null;
    function fly(stop, then) {
      const f = {
        drop() {
          if (flight !== f) return;
          flight = null;
          busy = false;
          stop();
        },
        end() {
          if (flight !== f) return;
          f.drop();
          doFlash();
          then();
        },
      };
      flight = f;
      busy = true;
      return f;
    }
    const onGrid = () => !!c.sound && c.sound.onGrid();
    // The old card pushes in until the next sixteenth of the music.
    function cut(old, then) {
      const ms = onGrid() ? c.sound.msToGrid(4, LEAD_MS) : NO_BEAT_MS;
      const move = old.animate([{ transform: "scale(1)" }, { transform: "scale(1.05)" }], { duration: ms, easing: "cubic-bezier(.4,0,1,.7)", fill: "forwards" });
      wait(c, ms, fly(() => move.cancel(), then).end);
    }
    // The pictures before a card, each from one beat to another: by where the music is, never by the one before.
    function openingRun(urls, then) {
      const beat = c.sound.beat();
      let to = Math.floor(Math.max(0, c.sound.gridMs()) / beat) + 1;
      const turns = urls.map((url, k) => [url, (to += k < LONG_RUN ? 1 : 0.5)]);
      turns[turns.length - 1][1] = Math.ceil(to);
      let move = null;
      const f = fly(() => {
        if (move) move.cancel();
        noBurst();
      }, then);
      burst.style.display = "block";
      const nx = () => {
        if (flight !== f) return;
        if (!turns.length) {
          f.end();
          return;
        }
        const [url, end] = turns.shift();
        const ms = Math.min(3 * beat, Math.max(0, end * beat - c.sound.gridMs())); // the music may have stood still, out of sight
        burst.src = url;
        if (move) move.cancel();
        move = burst.animate([{ transform: "scale(1)" }, { transform: "scale(" + (1 + (0.06 * ms) / beat) + ")" }], { duration: ms, easing: "linear" });
        wait(c, ms, nx);
      };
      nx();
    }
    // When a card's words and pictures come, for its styles: from --t0 on, --gap apart.
    let arrivals = 0;
    const bare = (card) => ["--t0", "--gap"].forEach((k) => card.style.removeProperty(k));
    function arrive(card, first) {
      const beat = onGrid() ? c.sound.beat() : 0;
      const [t0, gap] = !beat ? [300, 340] : first ? [c.sound.msToGrid(1, 150), beat] : [c.sound.msToGrid(2, 140), beat / 2];
      const mine = arrivals;
      card.style.setProperty("--t0", t0 + "ms");
      card.style.setProperty("--gap", gap + "ms");
      wait(c, t0 + 3 * gap + 700, () => {
        if (mine === arrivals) bare(card);
      });
    }
    function rectOf(node) {
      const r = node.getBoundingClientRect();
      const s = stage.getBoundingClientRect();
      return { left: r.left - s.left + "px", top: r.top - s.top + "px", width: r.width + "px", height: r.height + "px" };
    }
    // The last card's picture changes into the next card's shape.
    function morph(from, hero) {
      const img = hero.tagName === "IMG" ? hero : hero.querySelector("img.cur") || hero.querySelector("img");
      if (!img) return;
      const to = rectOf(hero);
      const copy = el("img", { class: img.className, alt: "", src: img.src });
      Object.assign(copy.style, { objectPosition: win.getComputedStyle(img).objectPosition, visibility: "visible", position: "static" });
      const ghost = el("div", { class: "ghost" }, copy);
      Object.assign(ghost.style, to);
      stage.append(ghost);
      hero.style.visibility = "hidden";
      const a = ghost.animate([from, to], { duration: 360, easing: "cubic-bezier(.2,.85,.25,1)" });
      a.onfinish = a.oncancel = () => {
        ghost.remove();
        hero.style.visibility = "";
      };
    }
    function show(i, dir) {
      if (i < 0 || i >= all.length) return;
      if (flight) flight.drop();
      const old = all[at];
      play.drop();
      putBack();
      play.leave();
      let from = null;
      if (old && dir > 0 && !calm && !song) {
        const h = old.querySelector("[data-hero]");
        if (h && (!(Number(old.dataset.step) > 0) || "keephero" in old.dataset)) from = rectOf(h);
      }
      const card = all[i];
      const land = () => {
        if (old) {
          old.classList.remove("on");
          old.remove(); // what grows into the next one is that one's own picture
        }
        at = i;
        arrivals++;
        if (old) bare(old);
        bare(card);
        told();
        card.classList.add("on");
        stage.append(card);
        for (const node of [card, ...within(card, ".picked")]) node.classList.remove("picked");
        play.land(card);
        setStep(card, 0, true);
        within(card, "[data-count]:not([data-late])").forEach(count);
        says.textContent = "Card " + (i + 1) + " of " + all.length;
        const hero = card.querySelector("[data-hero]");
        if (from && hero && !("burst" in card.dataset)) morph(from, hero);
        overX();
      };
      const beaten = (first) => () => {
        land();
        card.animate([{ transform: "scale(1.045)" }, { transform: "none" }], PUSH);
        arrive(card, first);
      };
      const runs = dir > 0 && "burst" in card.dataset;
      if (tune() && runs && list[i].burst.length && onGrid()) openingRun(list[i].burst, beaten(true));
      else if (tune() && dir > 0 && old && !runs) cut(old, beaten(false));
      else if (runs) doBurst(list[i].burst, tune() ? beaten(false) : land);
      else if (tune() && dir > 0) {
        doFlash();
        beaten(false)();
      } else {
        doFlash();
        land();
      }
    }
    function next() {
      if (flight) {
        flight.end();
        return;
      }
      if (busy || at < 0 || play.held(all[at], step)) return;
      advance();
    }
    function advance() {
      play.drop();
      halt();
      const card = all[at];
      if (step >= play.steps(card)) {
        show(at + 1, 1);
        return;
      }
      setStep(card, step + 1);
      if (step < Number(card.dataset.flash || 0)) light(0.5, 110);
    }
    function back() {
      if (flight) {
        flight.end();
        return;
      }
      play.drop();
      if (busy || at < 0 || halt()) return;
      if (step > 0) setStep(all[at], step - 1);
      else show(at - 1, -1);
    }

    listen(c, stage, "click", () => wakeSound(c), true); // whatever is tapped
    // Before the stage's own click: one that a drag leaves behind never gets that far.
    const play = mountPlay({
      win, stage, cards: list, wrapped, player, put, fmt, paint, within, next,
      listen: (...args) => listen(c, ...args),
      guard: (fn) => guard(c, fn),
      later: (ms, fn) => wait(c, ms, fn),
      muted: () => !!c.muted,
      sounds(yes) {
        sounded = yes;
        hush();
      },
      files: { up: fileUrl, down: fileDown },
      gone: () => c.gone,
      at: () => all[at] || null,
      step: () => step,
      busy: () => busy,
      setStep: (card, n, by) => setStep(card, n, false, by),
    });
    listen(c, stage, "click", (e) => {
      const r = stage.getBoundingClientRect();
      // A button pressed by key or by a screen reader has no place on the screen: on.
      if (e.detail !== 0 && e.clientX - r.left < r.width / 3) back();
      else next();
    });
    // A choice on a card with no question of its own (data-ask): the answer is the card's next step.
    for (const b of all.filter((card) => !card.querySelector("[data-ask]")).flatMap((card) => within(card, "[data-pick]"))) {
      listen(c, b, "click", (e) => {
        if (step > 0 || busy) return; // the answer is shown: a tap is a plain tap again
        e.stopPropagation();
        b.classList.add("picked");
        next();
      });
    }
    const known = new Set([...films.flatMap((f) => [f.button, f.stop]), ...play.buttons]);
    for (const b of inAll("[data-act]")) {
      if (b.dataset.act === "again") tap(b, () => watchAgain(c));
      else if (!known.has(b)) b.remove(); // it leads to something this version, or this list, does not have
    }
    for (const f of films) {
      tap(f.button, () => press(f));
      if (f.stop) tap(f.stop, halt);
    }
    c.undo.push(() => films.forEach(takeOut));
    c.undo.push(play.leave);
    tap(goBack, back);
    tap(goNext, next);
    tap(x, () => leave(c));
    if (snd) tap(snd, () => muteTo(!c.muted));

    // None of them in the page.
    function off() {
      if (flight) flight.drop();
      play.drop();
      putBack();
      play.leave();
      round++;
      for (const card of all) {
        card.classList.remove("on");
        card.remove();
      }
      for (const ghost of within(stage, ".ghost")) ghost.remove();
      at = -1;
      busy = false;
      noBurst();
    }
    let begun = false; // by the tap that asked for the cards
    function begin() {
      if (snd) muteTo(!!c.muted);
      if (c.sound) c.sound.begin();
    }
    function first() {
      off();
      if (!begun) begin();
      begun = false;
      show(0, 1);
    }
    return {
      next,
      back,
      first,
      off() {
        off();
        if (c.sound) c.sound.off();
      },
      told() {
        told();
        hush();
      },
      // The music begins now, ahead of first(): its first picture, and how long until that has to be there. Null: it can't.
      opens() {
        if (!tune() || !c.sound || !list[0].burst.length) return null;
        begin();
        begun = c.sound.onGrid();
        return begun ? { url: list[0].burst[0], ms: c.sound.beat() - SOONER_MS } : null;
      },
      // The music, come to cards that are on already.
      sing() {
        c.sound.begin();
        hush();
      },
      // Out of sight it is held where it is, and does not go on by itself afterwards.
      away(yes) {
        const f = here();
        if (yes && f && f.v) f.v.pause();
        if (yes) play.away();
      },
      film: () => ({ state: all[at] ? all[at].dataset.clip || "" : "", video: !!root.querySelector("video") }),
      state: () => ({ at, step, n: all.length }),
      takes: play.takes,
      go(i, n = 0) {
        const was = calm;
        calm = true;
        show(i, 1);
        for (let k = 0; k < n; k++) advance(); // past every question
        calm = was;
      },
    };
  }

  // ---- the opening screen and the player ----

  function titlePage(c, word) {
    // As the list in hand says it, when there is one: it may be newer than the load's word.
    const { title } = wrapped.about() || word;
    const letters = [...title.word];
    const pitch = Math.round(RUN / letters.length);
    const middle = Math.floor(letters.length / 2);
    const group = (attrs) => svg("g", { class: "wt-word", ...attrs }, ...letters.map((l, i) => svg("text", { x: MIDDLE, y: BASE + i * pitch }, l)));
    const page = (fill, more = {}) => svg("rect", { x: 0, y: 0, width: "100%", height: "100%", fill, ...more });
    const button = (words, onTap, more = {}) => {
      const b = el("button", { type: "button", class: "wt-key", ...more }, ...[words].flat());
      listen(c, b, "click", onTap);
      return b;
    };
    const durs = [];
    const dur = () => {
      const n = el("span", { class: "wt-dot" });
      durs.push(n);
      return n;
    };

    let ready = false; // the video is whole and the browser has opened it
    let behind = true; // the picture stands behind the letters, not in the player's frame
    let moving = false; // the page is opening
    let gone = false; // the app is not in front: nothing plays
    let geo = null;
    let dimmer = null;
    const isMode = (m) => take.dataset.mode === m;

    // One video by itself has no cards to go to.
    const lastKey = (more) => (c.only ? button("Done", () => leave(c), more) : button("Skip", skip, more));

    // the picture: the still stands in until the silent video runs
    const still = el("img", { alt: "" });
    const v = player({ muted: true });
    const frame = el("div", { id: "wrapFrame" }, still, v);

    // under a wide picture played upright
    const faint = svg("svg", { "aria-hidden": "true" }, group({ fill: "#15120F", "fill-opacity": ".07" }));
    const over = el("div", { class: "wt-over" }, el("i", {}, "映像"), title.name);
    const now = el("span", { class: "wt-dot" }, "0:00");
    const fill = el("i");
    const pause = button("", togglePause);
    const mute = button("Mute", toggleMute);
    const under = el("div", { class: "wt-under" }, el("div", { class: "wt-time" }, now, el("div", { class: "wt-scale" }, fill), dur()), el("div", { class: "wt-keys" }, pause, mute, lastKey()));
    const upright = el("div", { id: "wrapUp" }, faint, over, under);

    // over the foot of a tall picture, or of a wide one held sideways
    const barNow = el("span", {}, "0:00");
    const barPause = button("", togglePause);
    const barMute = button("Mute", toggleMute);
    const barOf = el("span", { class: "wt-of" }, " of ", dur());
    const bar = el("div", { id: "wrapBar" }, el("span", { class: "wt-dot wt-clock" }, barNow, barOf), barPause, barMute, lastKey());
    const barBox = el("div", { id: "wrapOver" }, bar);
    // Only when the browser would not start it with sound: as large as can be, over the still picture. The same key
    // stands in the bar, with its name.
    const big = button(el("i", { class: "wt-tri" }), togglePause, { id: "wrapBig", class: "wt-ring", hidden: true, tabIndex: -1, "aria-hidden": "true" });

    // the paper, with the word cut out of it
    const hole = group({ fill: "#000" });
    const nth = c.ahead ? "-" + ++serial : ""; // several of these pages at once: each uses its own shapes
    const paper = svg("svg", { id: "wrapPaper", "aria-hidden": "true" },
      svg("defs", {}, svg("mask", { id: "wrapCut" + nth, maskUnits: "userSpaceOnUse", x: 0, y: 0, width: "100%", height: "100%" }, page("#fff"), hole)),
      page("#EFE7D3", { mask: "url(#wrapCut" + nth + ")" }),
      group({ fill: "none", stroke: "#15120F", "stroke-opacity": ".45", "stroke-width": "1" }));

    // while it loads: the word as outlines, filling with ink from the top
    const inkBox = svg("rect", { x: 0, y: 0, width: 230, height: INK_TOP });
    const inkLine = svg("line", { x1: 20, x2: 186, y1: INK_TOP, y2: INK_TOP, stroke: "#15120F", "stroke-width": "1.5" });
    const ink = svg("svg", { id: "wrapInk", "aria-hidden": "true" },
      svg("defs", {}, svg("clipPath", { id: "wrapFill" + nth }, inkBox)),
      page("#EFE7D3"),
      group({ fill: "none", stroke: "#15120F", "stroke-opacity": ".6", "stroke-width": "1.25", "stroke-dasharray": "5 4" }),
      group({ fill: "#D63C1E", "clip-path": "url(#wrapFill" + nth + ")" }),
      inkLine);

    // the column beside the word
    const line = el("div", { class: "wt-line", role: "status" });
    const num = el("span", { class: "wt-dot", id: "wrapNum" });
    const note = el("p", { id: "wrapNote" });
    const again = button("Try again", () => wrapped.retry(), { id: "wrapRetry", hidden: true });
    const play = button(el("i", { class: "wt-tri" }), openThrough, { id: "wrapPlay", class: "wt-ring", disabled: true, "aria-label": "Play" });
    const col = el("div", { id: "wrapCol" },
      el("span", { class: "wt-side", "aria-hidden": "true" }, title.side),
      el("div", { class: "wt-gap" }),
      el("h3", {}, title.name), el("span", { class: "wt-dot" }, title.dates),
      el("div", { class: "wt-rule" }),
      el("div", { class: "wt-load" }, line, num, note, again),
      el("div", { class: "wt-line wt-first" }, "Video ", dur()),
      play, el("span", { class: "wt-ring-w", "aria-hidden": "true" }, "Play"),
      lastKey({ id: "wrapSkip" }));

    const x = button(cross(), () => leave(c), { id: "wrapX", class: "", "aria-label": "Close" });
    const take = el("div", { id: "wrapTake", class: c.only ? "has-ink is-only" : "has-ink" }, upright, frame, barBox, big, paper, ink, col, x);
    take.dataset.mode = "load";
    // Out of sight and one of several: what it is known by (the styles go by it) belongs to the one that is shown.
    const names = c.ahead ? [take, ...take.querySelectorAll("[id]")].filter((n) => !/^wrap(Cut|Fill)/.test(n.id)).map((n) => [n, n.id]) : [];
    for (const [n] of names) n.removeAttribute("id");
    take.hidden = c.ahead;
    host.append(take);
    c.nodes.push(take);
    const what = c.only || "video";
    // What of its video is here: { id, have, pieces }.
    const here = () => (what === "video" ? wrapped.state().video : wrapped.standing(what));
    let address = ""; // the video's own, let go only once the player has put it down (Safari logs an error otherwise)
    let tube = null; // { id, source, buffer, fed, giving, short }: the video on its way into the player, piece by piece
    let inked = 0; // how far down the ink is: it never goes back
    let rebuilt = false; // the player was built anew, once, since it was last started
    // The tube is put down: the others' turn, once what is being done is done.
    function letGoTube() {
      const t = tube;
      tube = null;
      if (t && giving === t) Promise.resolve().then(() => given(t));
    }
    function putDown() {
      letGoTube();
      v.pause();
      v.removeAttribute("src");
      v.load();
      const old = address;
      address = "";
      if (old) fileDown(old);
    }
    c.undo.push(putDown);

    const lengthOf = () => (Number.isFinite(v.duration) && v.duration > 0 ? v.duration : c.about ? c.about.video.secs : 0);
    const shape = () => {
      if (v.videoWidth && v.videoHeight) return v.videoWidth / v.videoHeight;
      return c.about ? c.about.video.w / c.about.video.h : 9 / 16;
    };
    function lengths() {
      const d = lengthOf();
      for (const n of durs) n.textContent = d ? clockText(Math.round(d)) : "";
      if (d) take.style.setProperty("--tick", 500 / d + "%"); // the scale is marked every five seconds
    }
    function mode(m) {
      take.dataset.mode = m;
      take.classList.toggle("has-ink", m === "load" || m === "wait");
      layout();
    }
    const px = (node, box) => {
      for (const [k, n] of Object.entries(box)) node.style[k] = n + "px";
    };

    function layout() {
      const W = host.clientWidth || win.innerWidth;
      const H = host.clientHeight || win.innerHeight;
      const land = W > H;
      const ratio = shape();
      const tall = ratio < 1;
      const s = Math.min(1, H / PAGE);
      take.classList.toggle("is-land", land);
      take.classList.toggle("is-tall", tall);
      take.classList.toggle("is-short", H < 600);
      for (const n of [paper, faint, ink]) n.setAttribute("viewBox", "0 0 " + W / s + " " + H / s);
      col.style.left = Math.round(206 * s + 8) + "px";
      // where the player shows the picture
      let base;
      if (tall || land) {
        const w = Math.min(W, H * ratio);
        base = { left: (W - w) / 2, top: tall ? 0 : (H - w / ratio) / 2, width: w, height: w / ratio };
      } else {
        const h = W / ratio;
        let top = Math.round(Math.max(60, H * 0.36 - h / 2));
        if (top + h + 122 > H) top = Math.max(8, Math.round(H - 122 - h));
        base = { left: 0, top, width: W, height: h };
        over.style.top = top - 30 + "px";
        under.style.top = top + h + 16 + "px";
      }
      const room = tall && H - base.height >= 58; // space under a tall picture for its keys; otherwise they lie over its foot and fade
      take.classList.toggle("has-room", room);
      bar.style.top = room ? Math.round(base.height + (H - base.height - 38) / 2) + "px" : "";
      geo = { W, H, s };
      let move = "none";
      if (behind) {
        // behind the letters: large enough to cover the frame, its middle as near the word as that allows
        const k = Math.max(H / base.height, W / base.width) * (tall ? 1.3 : 1.03);
        const cx = Math.min(Math.max(MIDDLE * s, W - (base.width * k) / 2), (base.width * k) / 2);
        move = "translate(" + (cx - (base.left + base.width / 2)) + "px," + (H / 2 - (base.top + base.height / 2)) + "px) scale(" + k + ")";
      }
      px(frame, base);
      frame.style.transform = move;
    }

    // Words and figures while something is still to come: the video, or the pictures once the cards are wanted.
    function say(s, own) {
      const pictures = isMode("wait");
      const { got, total } = pictures ? s.cards : own || s.video;
      const failed = own ? own.why === "failed" : s.phase === "stalled" && s.why === "failed";
      const offline = s.phase === "stalled" && s.why === "offline";
      if (c.inkOf !== pictures) inked = 0;
      c.inkOf = pictures;
      inked = Math.max(inked, total ? Math.min(1, got / total) : 0);
      const y = INK_TOP + inked * (INK_END - INK_TOP);
      inkBox.setAttribute("height", y);
      inkLine.setAttribute("y1", y);
      inkLine.setAttribute("y2", y);
      const set = (n, t) => {
        if (n.textContent !== t) n.textContent = t;
      };
      set(line, failed ? (pictures ? "Couldn’t get the pictures." : NOT_GOT) : offline || !pictures ? getting(offline) : "Getting the pictures");
      set(num, failed || !total ? "" : pictures ? got + " of " + total : mb(got) + " of " + mb(total) + " MB");
      set(note, offline ? "It carries on when you’re back." : "");
      again.hidden = !failed;
    }

    // The silent video inside the letters. A browser may refuse it: then the still stays.
    function preview() {
      if (!ready || c.starting) return;
      v.muted = true;
      v.loop = true;
      start(() => {
        v.style.opacity = 0;
      });
    }
    function start(refused, began = () => {}) {
      if (gone) return;
      const p = v.play();
      if (p && p.catch) p.then(() => guard(c, began), () => guard(c, refused));
    }

    // Play wakes once the browser has opened the video (or shortly after, if it will not say).
    function film(blob) {
      show(fileUrl(blob));
    }
    function show(url) {
      address = url;
      v.src = url;
      wait(c, OPEN_ANYWAY_MS, () => wake(url));
    }
    function wake(url) {
      if (ready || c.film === "none" || !url || url !== address) return;
      ready = true;
      play.disabled = false;
      if (!isMode("load")) return;
      mode("first");
      wait(c, c.calm ? 0 : CLOCK_FIRST, () => {
        if (isMode("first") && !moving) preview();
      });
    }

    // Played while it arrives: its pieces go in order into a buffer of the browser's own (on an iPhone a
    // ManagedMediaSource, which says when it wants more). False: this browser can't, for this video.
    function stream() {
      const Source = win.MediaSource || win.ManagedMediaSource;
      const type = videoType(wrapped.piece(0, what));
      if (!Source || !type || !Source.isTypeSupported(type)) return false;
      let source;
      try {
        source = new Source();
      } catch {
        return false;
      }
      const t = { id: here().id, source, buffer: null, fed: 0, giving: false, short: 0 };
      tube = t;
      listen(c, source, "sourceopen", () => {
        if (tube !== t || t.buffer) return;
        try {
          t.buffer = source.addSourceBuffer(type);
          source.duration = c.about.video.secs;
        } catch {
          unstream();
          return;
        }
        listen(c, t.buffer, "error", unstream); // before its updateend
        listen(c, t.buffer, "updateend", () => {
          if (tube !== t) return;
          if (t.giving) t.fed++;
          t.giving = false;
          if (giving === t) given(t);
          else feed();
        });
        // Made ready ahead, it waits: what the browser lets go of meanwhile it is given again.
        listen(c, t.buffer, "bufferedchange", () => {
          if (tube === t && !c.on) refill();
        });
        feed();
      });
      listen(c, source, "startstreaming", feed);
      // The browser let go of it, perhaps in the middle of a piece whose updateend then never comes: it would wait
      // for that for good. Put down by us it is no longer the tube.
      listen(c, source, "sourceclose", () => {
        if (tube === t) unstream();
      });
      show(win.URL.createObjectURL(source));
      return true;
    }
    // The buffer's own "updating" is over a moment before its updateend: until that has come, the piece counts as
    // on its way, or it would be given twice.
    const busy = (t) => t.giving || t.buffer.updating;
    function feed() {
      const t = tube;
      if (!t || !t.buffer || busy(t)) return;
      const s = wrapped.state();
      const { id, have, pieces, why } = here();
      if (id && id !== t.id) {
        // Another version went up on the way: never pieces of both.
        if (c.ahead) unmake(c);
        else if (c.shown && isMode("play")) noFilm(c);
        else if (startOver()) wait(c, 0, () => update(c));
        return;
      }
      if (t.short && have < t.short && have < pieces) {
        // No more will come: the cards.
        if (!s.over && !(s.phase === "stalled" && s.why === "failed") && why !== "failed") tick();
        else if (!c.only) wantCards(c);
        else if (startOver()) wait(c, 0, () => update(c)); // its page, which says so
        return;
      }
      if (t.short) {
        t.short = 0;
        tick();
        wakeBar();
      }
      if (pieces && t.fed === pieces) {
        if (t.source.readyState === "open") t.source.endOfStream();
        return;
      }
      if (c.ahead && t.fed >= OPEN) {
        if (!t.opens) t.opens = wait(c, OPENS_MS, () => {
          if (c.ahead && v.readyState < 1) failed(c);
        });
        return;
      }
      // An iPhone's says no before anybody has asked it to play: its opening it gets all the same.
      if (t.fed >= have || (t.source.streaming === false && !c.ahead) || (giving && giving !== t)) return;
      const next = wrapped.piece(t.fed, what);
      if (!next) return; // it is closed, or it is being fetched anew
      try {
        t.buffer.appendBuffer(next);
        t.giving = true;
        giving = t;
        // Out of sight it must not keep the others waiting for ever.
        const nth = t.fed;
        if (c.ahead) wait(c, OPENS_MS, () => {
          if (tube === t && t.giving && t.fed === nth) c.ahead ? failed(c) : given(t);
        });
      } catch (e) {
        if (e.name !== "QuotaExceededError") unstream(); // full: again once some of it has played (tick)
      }
    }
    // What is in the buffer: how much there is to play from here, where it ends, and whether there is only later.
    function inHand() {
      const { buffered, currentTime } = v;
      let end = 0;
      let later = false;
      for (let i = 0; i < buffered.length; i++) {
        if (buffered.start(i) <= currentTime + 0.2) end = Math.max(end, buffered.end(i));
        else later = true;
      }
      return { ahead: end - currentTime, end, later };
    }
    // The browser has let go of its start, before it was played: it gets all of it again.
    function refill() {
      const t = tube;
      if (!wrapped.locked() || !t || !t.buffer || busy(t) || !t.fed || v.currentTime > 0.1) return;
      if (v.buffered.length && v.buffered.start(0) <= 0.2) return;
      if (t.source.readyState === "open") t.buffer.abort();
      t.fed = 0;
      feed();
    }
    // It stands still in want of more: at the end of what has come it waits for a few pieces, not one at a
    // time; where the browser has dropped some of what it was given, it gets all of it again.
    function starved() {
      const t = tube;
      if (!t || !t.buffer || busy(t) || t.short) return;
      const { have, pieces } = here();
      const { ahead, end, later } = inHand();
      if (ahead > 0.2) return;
      if (later || (pieces && t.fed === pieces)) {
        if (v.duration - v.currentTime < 0.2) return; // its end
        if (t.source.readyState === "open") t.buffer.abort();
        t.fed = 0;
      } else if (isMode("play") && t.fed >= have) {
        t.short = have + MORE;
        if (ahead < -0.5) v.currentTime = Math.max(0, end - 0.1); // Safari's clock can run on past it
        win.clearTimeout(dimmer);
        bar.classList.remove("is-dim");
      }
      feed();
    }
    // Once a second: Safari, started while it is still finding its place, now and then says it plays and stands
    // still, or runs past what there is and does not say so. A small step puts it right.
    let last = -1;
    let stood = 0;
    function look() {
      if (!tube || !isMode("play") || moving || v.paused || v.ended || v.seeking || tube.short) {
        stood = 0;
        return;
      }
      stood = v.currentTime === last ? stood + 1 : 0;
      last = v.currentTime;
      const { ahead } = inHand();
      if (ahead <= 0.2) starved();
      else if (stood > 1) {
        stood = 0;
        v.currentTime += 0.1;
      }
    }
    const looking = win.setInterval(() => guard(c, look), 1000);
    c.undo.push(() => win.clearInterval(looking));

    // The browser will not take it after all: the whole file instead.
    function unstream() {
      if (!tube) return;
      if (c.ahead) {
        failed(c);
        return;
      }
      if (rebuild()) return;
      c.dropped = !!c.shown;
      if (startOver() && !c.shown) wrapped.whole();
    }
    // With a lock its parts are all in memory still: once, a new player of the browser's on the same element, which keeps the
    // leave a tap gave it to play with sound, and goes on where it was. False: that was done, or can't be.
    function rebuild() {
      if (rebuilt || c.shown || !tube || !wrapped.locked() || !wrapped.streams(what) || !wrapped.piece(0, what)) return false;
      rebuilt = true;
      if (!moving && !isMode("play")) {
        startOver();
        wait(c, 0, () => update(c));
        return true;
      }
      const [old, at, held, url] = [tube, v.currentTime, v.paused, address];
      letGoTube();
      if (!stream()) {
        tube = old;
        return false;
      }
      fileDown(url);
      const mine = address;
      if (at > 0.1) v.addEventListener("loadedmetadata", () => guard(c, () => {
        if (address === mine) v.currentTime = at;
      }), { once: true });
      if (!held || v.error) start(pauseWords);
      return true;
    }
    // What was fed so far is no use. Not playing yet: as if it had not begun (true). Else the cards; one video
    // by itself has none, and begins again too. While the cards show, Watch again begins it anew.
    function startOver() {
      if (moving || isMode("play")) {
        if (!c.only && !c.shown) {
          noFilm(c);
          return false;
        }
        rest();
      }
      putDown();
      ready = false;
      play.disabled = true;
      inked = 0;
      if (!isMode("load") && !isMode("wait")) mode("load");
      c.film = null;
      return true;
    }

    // Where the page passes through: the upright stroke of the middle letter, found from the letter as drawn.
    function passage() {
      const { W, H, s } = geo;
      let ox = 69;
      try {
        const b = hole.children[middle].getBBox();
        if (b.width > 0) ox = b.x + 26;
      } catch {
        // as measured in the app's own face
      }
      const x = ox * s;
      const y = (BASE + middle * pitch - 66) * s;
      return { x, y, k: 1.3 * Math.max(Math.max(x, W - x) / (11 * s), Math.max(y, H - y) / (60 * s)) };
    }
    // Once, on the end of node's move or after its time, whichever comes first.
    function after(node, ms, fn) {
      const { turn } = c;
      let done = false;
      const go = () => {
        if (done || turn !== c.turn) return;
        done = true;
        fn();
      };
      listen(c, node, "transitionend", (e) => {
        if (e.target === node) go();
      });
      wait(c, ms + 120, go);
    }

    function openPaper() {
      moving = true;
      col.classList.add("is-out");
      take.classList.remove("has-ink");
      const p = passage();
      paper.style.transformOrigin = p.x + "px " + p.y + "px";
      paper.classList.add("is-opening");
      paper.getBoundingClientRect();
      paper.style.transform = "scale(" + p.k + ")";
    }
    // Skip, to cards that begin with a run of pictures on the beat: the page opens through the letters onto the first
    // of them, during the first beat. False: they begin plainly.
    let poster = null; // the still, while that picture stands in for it
    function openOnto() {
      const run = !c.calm && isMode("first") && !moving && c.drawn && c.drawn.opens();
      if (!run) return false;
      wrapped.first("cards");
      v.pause();
      v.style.opacity = 0;
      poster = still.src;
      still.src = run.url;
      px(frame, { left: 0, top: 0, width: geo.W, height: geo.H }); // as the run shows it
      frame.style.transform = "none";
      paper.style.transitionDuration = run.ms + "ms";
      openPaper();
      wait(c, run.ms, () => wantCards(c), c.turn);
      return true;
    }

    // Play: from the start with sound, and the page opens through the letters into the picture.
    function openThrough() {
      wakeSound(c);
      if (!ready || moving) return;
      rebuilt = false;
      if (!c.only) wrapped.markSeen(); // a page that dies on the way does not open it by itself again
      c.wanted = false;
      wrapped.first("video");
      playSound();
      if (c.calm) {
        behind = false;
        mode("play");
        wakeBar();
        return;
      }
      openPaper();
      after(paper, 650, () => {
        paper.classList.remove("is-opening");
        paper.style.transform = "";
        col.classList.remove("is-out");
        frame.classList.add("is-moving");
        behind = false;
        mode("play"); // the paper is gone; the picture settles into its frame
        after(frame, 500, () => {
          frame.classList.remove("is-moving");
          moving = false;
        });
        wakeBar();
      });
    }
    function playSound() {
      wrapped.start(); // carries on if it had stopped
      v.loop = false;
      v.muted = !!c.muted;
      muteWords();
      restarted = v.ended || (v.currentTime > 0 && v.currentTime > lengthOf() - 0.3) ? 2 : 0;
      fromStart();
    }
    // Begun again from its end, and not seen to move since: Safari's engine can still tell of the end (or the stop)
    // it was at, and then stands on the first picture. That is not this one's: from the start once more, twice at
    // most. A stop asked for here ends the doubt.
    let restarted = 0;
    function toldLate() {
      if (!restarted || gone || !(isMode("play") || moving)) return false;
      restarted--;
      fromStart();
      return true;
    }
    function fromStart() {
      try {
        if (v.currentTime > 0.1) v.currentTime = 0;
      } catch {
        // it starts where it is
      }
      v.style.opacity = 1;
      wrapped.playing(what);
      start(() => {
        pauseWords();
        if (!v.paused || v.currentTime > 0.1 || !isMode("play")) return;
        if (v.readyState < 2) v.style.opacity = 0; // no picture of its own yet: the still
        big.hidden = false;
      }, moves);
      refill();
    }
    // It says it plays. From the Home Screen of iOS 26.0 and 26.1 it may stand still all the same: then built anew, once.
    function moves() {
      const at = v.currentTime;
      if (wrapped.locked()) wait(c, STANDS_MS, () => {
        if (isMode("play") && !v.paused && !v.seeking && v.currentTime === at && tube && !tube.short && inHand().ahead > 0.2) rebuild();
      }, c.turn);
    }
    // Inside a tap, from the cards or at the end: the player at once, from the start, with sound.
    function replay() {
      rebuilt = false;
      rest();
      playSound();
      behind = false;
      mode("play");
      wakeBar();
    }
    // Whatever was moving is put down, the video still, the page whole again.
    function rest() {
      wrapped.playing(null);
      big.hidden = true;
      c.turn++;
      restarted = 0;
      v.pause();
      if (tube) tube.short = 0;
      moving = false;
      behind = true;
      if (poster !== null) {
        still.src = poster;
        poster = null;
        paper.style.transitionDuration = "";
        layout();
      }
      paper.classList.remove("is-opening");
      paper.style.transform = "";
      frame.classList.remove("is-moving");
      col.classList.remove("is-out");
    }

    // ---- keys ----
    function skip() {
      wakeSound(c);
      wrapped.markSeen();
      if (openOnto()) return;
      if (!isMode("wait")) wantCards(c);
      else if (wrapped.state().phase === "stalled") close(); // the pictures will not come: the app
    }
    function wakeBar() {
      bar.classList.remove("is-dim");
      win.clearTimeout(dimmer);
      dimmer = wait(c, DIM_MS, () => {
        if (isMode("play") && !v.paused && !(tube && tube.short)) bar.classList.add("is-dim");
      });
    }
    function pauseWords() {
      const words = !v.paused ? "Pause" : c.only && v.ended ? "Watch again" : "Play";
      for (const b of [pause, barPause]) b.replaceChildren(...(words === "Watch again" ? [] : [el("i", { class: v.paused ? "wt-tri" : "wt-pau" })]), el("span", {}, words));
      if (!v.paused) return;
      win.clearTimeout(dimmer);
      bar.classList.remove("is-dim");
    }
    function muteWords() {
      for (const b of [mute, barMute]) b.textContent = v.muted ? "Sound on" : "Mute";
    }
    function togglePause() {
      if (!isMode("play")) return;
      if (c.only && v.ended) replay();
      else if (v.paused) {
        start(pauseWords);
        wakeBar();
      } else {
        restarted = 0;
        v.pause();
      }
    }
    function toggleMute() {
      v.muted = !v.muted;
      if (!c.only && wrapped.state().music !== "none") c.muted = v.muted; // the cards are as the video was
      muteWords();
      wakeBar();
    }
    function tick() {
      if (!isMode("play")) return;
      wrapped.playing(what, v.currentTime);
      const d = lengthOf();
      const { phase, why } = wrapped.state();
      const t = tube && tube.short ? getting(phase === "stalled" && why === "offline") : clockText(v.ended ? Math.round(d) : v.currentTime);
      now.textContent = t;
      barNow.textContent = t;
      barOf.hidden = !!(tube && tube.short);
      bar.classList.toggle("is-out", barOf.hidden);
      fill.style.width = (d ? Math.min(100, (v.currentTime / d) * 100) : 0) + "%";
    }

    listen(c, frame, "click", () => {
      if (isMode("play")) wakeBar();
    });
    listen(c, take, "focusin", (e) => {
      if (isMode("play") && bar.contains(e.target)) wakeBar();
    });
    listen(c, v, "playing", () => {
      v.style.opacity = 1;
    });
    listen(c, v, "timeupdate", () => {
      if (restarted && !v.seeking && v.currentTime > 0.05 && v.currentTime < lengthOf() - 0.3) restarted = 0;
      tick();
      feed();
    });
    for (const type of ["waiting", "seeking"]) listen(c, v, type, starved);
    listen(c, v, "loadedmetadata", () => {
      const url = address;
      lengths();
      layout();
      win.requestAnimationFrame(() => win.requestAnimationFrame(() => guard(c, () => wake(url))));
    });
    listen(c, v, "play", () => {
      big.hidden = true;
      if (gone || c.shown) v.pause(); // from the lock screen, or from a headset's key under the cards
      pauseWords();
    });
    listen(c, v, "pause", () => {
      if (v.paused) toldLate();
      pauseWords();
    });
    listen(c, v, "ended", () => {
      if (toldLate()) return;
      tick();
      if (c.only) pauseWords();
      else if (isMode("play")) wantCards(c);
    });
    listen(c, v, "error", () => {
      if (tube) unstream();
      else if (c.shown && c.film !== "none") {
        c.dropped = true;
        startOver();
      } else noFilm(c);
    });
    for (const type of ["resize", "orientationchange"]) listen(c, win, type, layout);
    if (win.visualViewport) listen(c, win.visualViewport, "resize", layout);
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(() => guard(c, layout)).catch(() => {});
    pauseWords();

    c.take = {
      el: take,
      layout,
      mode,
      say,
      film,
      stream,
      feed,
      rest,
      replay,
      shown() {
        for (const [n, id] of names) n.id = id;
        take.hidden = false;
      },
      ready: () => ready,
      // An iPhone lets a player that was asked for something inside a tap start with sound after it too.
      touched() {
        if (!address) v.load();
      },
      fed: () => (tube ? tube.fed : 0),
      playing: () => tube && tube.id, // which video is on its way into the player
      // Out of sight it stops where it is. Back: the player waits for Play, the silent one goes on.
      away(yes) {
        gone = yes;
        if (yes) {
          restarted = 0;
          v.pause();
        }
        else if (isMode("first") && !moving) preview();
      },
      known(about) {
        if (about.poster) still.src = "data:image/jpeg;base64," + about.poster.data;
        lengths();
        layout();
      },
    };
  }

  const test = {
    go(i, n) {
      if (!cur || !cur.shown) throw new Error("the cards are not on");
      cur.shown.go(i, n);
    },
    state: () => (cur && cur.shown ? cur.shown.state() : null),
    video: () => ({ id: cur && cur.take.playing() }),
    music: () => wrapped.state().music,
    sound: () => (cur && cur.sound && cur.drawn ? cur.sound.state() : null),
    clips: () => Object.values(wrapped.state().clips).every((x) => x.state === "here"),
    clip: () => (cur && cur.shown ? cur.shown.film() : null),
    made: () => [...made.values()].map((c) => ({ what: c.only, fed: c.take.fed(), video: c.take.el.querySelector("video") })),
  };
  // A browser that plays no video while it arrives gets the whole file: known before anything is fetched.
  if (!win.MediaSource && !win.ManagedMediaSource) wrapped.whole();
  const closeAll = () => {
    close();
    for (const c of [...made.values()]) unmake(c);
  };
  return { open, prepare, unprepare, ready, drawn, close: closeAll, isOpen: () => cur !== null && cur.on, test };
}
