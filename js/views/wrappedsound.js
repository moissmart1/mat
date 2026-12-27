/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The music of the optional section (js/views/wrapped.js), when its pack has
// some: one short piece that loops under the cards, and where its beat is. No
// page here, and nothing of what the section says. Fetched only for a pack that
// names music.
//
// Through Web Audio, so that it can fade and loops without a gap. Nothing is
// made before a tap (wake), and no fault of it is ever said or thrown: then
// there is no music, and all the rest is as it was.
//
// mountSound({ win, bytes, nums }) ->
//   bytes()      its file (an ArrayBuffer), or null: not here yet
//   nums()       { from, to: the loop in the file (s), beat (ms), down: how far into the loop the first beat is (ms),
//                vol (0 to 1) }, asked at each begin(). Any of them may be nonsense: a bad loop is the whole file, a
//                bad beat is none
//   wake()       inside a tap: the browser lets it sound from here on
//   begin()      the music begins now, and the beat is counted from here. What is not here or not awake yet joins
//                later, where the music would be by then
//   off()        it fades out and stops
//   hold(yes)    something else sounds: it is silent meanwhile, and goes on underneath
//   mute(yes), muted()  the person's own word
//   told()       more has been fetched
//   away(yes)    the app is not in front
//   close()      for good
//   onGrid()     whether there is a beat to go by: begun, heard, and its length makes sense
//   gridMs()     where it is, in ms from its first beat
//   msToGrid(div, lead)  how long until the next of `div` lines to a beat that is at least `lead` ms away
//   beat()       ms
//   state()      "none" (this browser can't), "gone" (its file is no music), "off", "wait" (begun, not sounding yet) or "on"

const HOLD_MS = 80; // gone before something else is heard
const BACK_MS = 450;
const MUTE_MS = 200;
const OFF_MS = 250;
const STOP_MS = 320; // after off(): the fade is over
const START_MS = 10;

const isLoop = ({ from, to }) => from >= 0 && from < to && Number.isFinite(to);
const isBeat = ({ beat, down }) => beat >= 250 && beat <= 2000 && down >= 0 && down < beat;

export function mountSound({ win, bytes, nums }) {
  const Context = win.AudioContext || win.webkitAudioContext;
  const now = () => win.performance.now();
  let ctx = null;
  let gain = null;
  let buffer = null; // the music, read by the browser
  let reading = false;
  let gone = !Context;
  let source = null; // it sounds
  let zero = 0; // where the context's clock stood when the music began, or would have
  let begun = 0; // the page's clock then
  let want = false; // between begin() and off()
  let held = false;
  let quiet = false; // muted
  let hidden = false;
  let stopping = null;
  let n = { from: 0, to: 0, beat: 0, down: 0, vol: 1 };

  // An iPhone silences this kind of sound with its ringer switch, and plays a video's. Said to be music, it is played
  // like the video's. Only Safari has the word for it.
  const session = win.navigator && win.navigator.audioSession;
  let was = null; // the page's kind of sound before the music
  function kind(music) {
    if (!session) return;
    try {
      if (music) {
        if (was === null) was = session.type;
        session.type = "playback";
      } else if (was !== null) {
        session.type = was;
        was = null;
      }
    } catch {
      // refused: the music is then as it was before, heard with the ringer on
    }
  }

  // Runs what may be refused; the browser's promise is nobody's either.
  function dare(fn) {
    try {
      const p = fn();
      if (p && p.catch) p.catch(() => {});
      return p;
    } catch {
      return null;
    }
  }

  function make() {
    if (ctx || gone) return !!ctx;
    try {
      kind(true);
      ctx = new Context();
      gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(ctx.destination);
      return true;
    } catch {
      ctx = null;
      gone = true;
      kind(false);
      return false;
    }
  }
  function read() {
    const file = !buffer && !reading && !gone && ctx && bytes();
    if (!file) return;
    reading = true;
    const good = (b) => {
      if (buffer || !b) return;
      buffer = b;
      play();
    };
    const bad = () => {
      if (!buffer) gone = true;
    };
    try {
      const p = ctx.decodeAudioData(file.slice(0), good, bad); // Safari before 14.1 has no promise
      if (p && p.then) p.then(good, bad);
    } catch {
      bad();
    }
  }

  function level(ms) {
    if (!gain) return;
    const to = quiet || held || !want ? 0 : n.vol;
    const g = gain.gain;
    const t = ctx.currentTime;
    try {
      // From where it is now, said outright: cancelAndHoldAtTime sets no start once the last fade is over, and the next
      // one would be counted from back then.
      const { value } = g;
      g.cancelScheduledValues(t);
      g.setValueAtTime(value, t);
      g.linearRampToValueAtTime(to, t + ms / 1000);
    } catch {
      g.value = to;
    }
  }
  function stop() {
    win.clearTimeout(stopping);
    const s = source;
    source = null;
    if (!s) return;
    dare(() => s.stop());
    dare(() => s.disconnect());
  }
  // As soon as it is wanted, here and awake: at the place it would be at by now.
  function play() {
    if (!want || source || !buffer || !ctx || ctx.state !== "running") return;
    const { from, to } = isLoop(n) && n.to <= buffer.duration + 0.05 ? n : { from: 0, to: buffer.duration };
    const since = Math.max(0, (now() - begun) / 1000);
    try {
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.connect(gain);
      s.loop = true;
      s.loopStart = from;
      s.loopEnd = to;
      s.start(0, from + (since % (to - from)));
      source = s;
    } catch {
      return;
    }
    zero = ctx.currentTime - since;
    level(START_MS);
  }

  const awake = () => !!ctx && ctx.state === "running";
  function rouse() {
    if (!ctx || hidden || awake()) return;
    const p = dare(() => ctx.resume());
    if (p && p.then) p.then(play, () => {});
  }
  function gridMs() {
    const ms = source && awake() ? (ctx.currentTime - zero - (ctx.outputLatency || 0)) * 1000 : now() - begun;
    return ms - (isBeat(n) ? n.down : 0);
  }

  return {
    wake() {
      if (hidden || !make()) return;
      rouse();
      read();
      play();
    },
    begin() {
      if (!Context) return;
      stop();
      const { vol, ...rest } = nums();
      n = { ...rest, vol: vol > 0 && vol <= 1 ? vol : 1 };
      begun = now();
      want = true;
      held = false;
      rouse(); // it may have gone to sleep since the tap
      read();
      play();
    },
    off() {
      if (!want) return;
      want = false;
      held = false;
      level(OFF_MS);
      win.clearTimeout(stopping);
      stopping = win.setTimeout(() => {
        if (!want) stop();
      }, STOP_MS);
    },
    hold(yes) {
      if (held === yes) return;
      held = yes;
      level(yes ? HOLD_MS : BACK_MS);
    },
    mute(yes) {
      if (quiet === yes) return;
      quiet = yes;
      level(MUTE_MS);
    },
    muted: () => quiet,
    told() {
      read();
      play();
    },
    away(yes) {
      if (hidden === yes) return;
      hidden = yes;
      if (yes && ctx) dare(() => ctx.suspend());
      else rouse();
    },
    close() {
      want = false;
      gone = true;
      stop();
      const old = ctx;
      ctx = null;
      gain = null;
      if (old) dare(() => old.close());
      kind(false);
    },
    onGrid: () => want && !quiet && !held && isBeat(n),
    gridMs,
    msToGrid(div, lead) {
      const line = n.beat / div;
      const at = gridMs();
      return Math.ceil((at + lead) / line) * line - at;
    },
    beat: () => n.beat,
    state: () => (!Context ? "none" : gone ? "gone" : !want ? "off" : source && awake() ? "on" : "wait"),
  };
}
