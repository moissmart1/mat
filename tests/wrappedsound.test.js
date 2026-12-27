// The music of the optional section (js/views/wrappedsound.js) without a browser: a stand-in for Web Audio on a clock
// moved by hand. The numbers are made up.
import test from "node:test";
import assert from "node:assert/strict";
import { mountSound } from "../js/views/wrappedsound.js";

const NUMS = { from: 0.5, to: 2.9, beat: 600, down: 0, vol: 0.8 }; // a loop of 2.4 s
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, (what || "") + ": " + a + ", not " + b);

// w: { win, did: what was asked of the browser, pass(ms), sound }. read: "ok", "refused", "throws" or "callback" (an
// old Safari). wakes: whether resume() is granted. late: the output is heard so many s later. navigator: the page's, if it
// has one. broken: a context can't be made.
function world({ none = false, read = "ok", wakes = true, bytes = new ArrayBuffer(8), nums = NUMS, late = 0, secs = 3, navigator = null, broken = false } = {}) {
  const w = { t: 1000, did: [], timers: [], bytes, wakes, gains: [] };
  class Context {
    constructor() {
      w.kindAtMaking = navigator?.audioSession?.type;
      if (broken) throw new Error("no more of them");
      w.ctx = this;
      w.did.push("made");
      Object.assign(this, { state: "suspended", at: 0, since: w.t, destination: {}, outputLatency: late });
    }
    get currentTime() { return this.at + (this.state === "running" ? (w.t - this.since) / 1000 : 0); }
    turn(state) {
      this.at = this.currentTime;
      this.since = w.t;
      this.state = state;
    }
    async resume() {
      w.did.push("resumed");
      if (!w.wakes) throw new Error("no tap");
      this.turn("running");
    }
    async suspend() { w.did.push("suspended"); this.turn("suspended"); }
    async close() { w.did.push("closed"); this.turn("closed"); }
    createGain() {
      const gain = {
        value: 1,
        cancelScheduledValues: (t) => near(t, this.currentTime),
        setValueAtTime: (v, t) => { near(t, this.currentTime); near(v, gain.value); },
        linearRampToValueAtTime: (to, t) => { gain.value = to; w.gains.push([to, Math.round((t - this.currentTime) * 1000)]); },
      };
      return { gain, connect() {} };
    }
    createBufferSource() {
      const s = { connect() {}, disconnect() {}, start: (when, offset) => w.did.push(["start", offset, s.loop, s.loopStart, s.loopEnd]), stop: () => w.did.push("stop") };
      return s;
    }
    decodeAudioData(file, good, bad) {
      w.did.push("read");
      assert.notEqual(file, w.bytes, "a copy: the browser takes what it is given");
      if (read === "throws") throw new Error("no");
      if (read === "callback") {
        w.good = () => good({ duration: secs });
        return undefined;
      }
      return read === "ok" ? Promise.resolve({ duration: secs }) : Promise.reject(new Error("no")).finally(() => bad(new Error("no")));
    }
  }
  w.win = {
    ...(!none && { AudioContext: Context }), ...(navigator && { navigator }), performance: { now: () => w.t },
    setTimeout: (fn, ms) => w.timers.push({ at: w.t + ms, fn }) , clearTimeout: (n) => { if (n) w.timers[n - 1] = null; },
  };
  w.turns = async () => { for (let i = 0; i < 10; i++) await null; };
  w.pass = async (ms) => {
    w.t += ms;
    w.timers.forEach((x, i) => {
      if (!x || x.at > w.t) return;
      w.timers[i] = null;
      x.fn();
    });
    await w.turns();
  };
  w.sound = mountSound({ win: w.win, bytes: () => w.bytes, nums: () => nums });
  w.starts = () => w.did.filter((x) => x[0] === "start");
  w.awake = async () => {
    w.sound.wake();
    await w.turns();
    return w;
  };
  return w;
}

test("nothing is made before a tap; then it begins at the loop's first moment", async () => {
  const w = world();
  w.sound.begin();
  w.sound.hold(true);
  w.sound.hold(false);
  w.sound.told();
  await w.pass(100);
  assert.deepEqual([w.did, w.sound.state()], [[], "wait"]);
  w.sound.off();
  await w.awake();
  assert.deepEqual([w.did, w.sound.state()], [["made", "resumed", "read"], "off"]);
  w.sound.begin();
  assert.deepEqual([w.starts(), w.sound.state()], [[["start", 0.5, true, 0.5, 2.9]], "on"]);
});

test("what comes late joins where the music would be by then: a tap, the file, the browser's leave", async () => {
  const tap = world();
  tap.sound.begin();
  await tap.pass(5000);
  await tap.awake();
  near(tap.starts()[0][1], 0.5 + (5 % 2.4), "a tap");
  const file = world({ bytes: null });
  await file.awake();
  file.sound.begin();
  await file.pass(2500);
  assert.equal(file.sound.state(), "wait");
  file.bytes = new ArrayBuffer(8);
  file.sound.told();
  await file.turns();
  near(file.starts()[0][1], 0.5 + (2.5 % 2.4), "the file");
  const leave = world({ wakes: false });
  await leave.awake();
  leave.sound.begin();
  await leave.pass(1000);
  assert.deepEqual(leave.starts(), []);
  leave.wakes = true;
  await leave.awake();
  near(leave.starts()[0][1], 1.5, "the browser's leave");
  // The beat goes on over all of it.
  near(leave.sound.gridMs(), 1000);
  await leave.pass(300);
  near(leave.sound.gridMs(), 1300);
});

test("the beat: how long until the next line, never sooner than asked, from its first beat on", async () => {
  for (const [down, late] of [[0, 0], [150, 0], [0, 0.04]]) {
    const w = await world({ nums: { ...NUMS, down }, late }).awake();
    w.sound.begin();
    for (const pass of [0, 1, 99, 100, 101, 149, 250, 333, 599, 600, 1234]) {
      await w.pass(pass);
      const at = w.sound.gridMs();
      near(at, w.t - 1000 - down - late * 1000, "where it is");
      for (const [div, lead] of [[1, 150], [2, 140], [4, 50]]) {
        const ms = w.sound.msToGrid(div, lead);
        const line = (at + ms) / (600 / div);
        near(line, Math.round(line), "on a line");
        assert.ok(ms >= lead - 1e-6 && ms < lead + 600 / div, ms + " for " + [div, lead]);
      }
    }
  }
});

test("every fade: at the start, held, back, muted, off and stopped", async () => {
  const w = await world().awake();
  w.sound.begin();
  w.sound.hold(true);
  w.sound.hold(true);
  w.sound.hold(false);
  w.sound.mute(true);
  w.sound.hold(true);
  w.sound.mute(false);
  w.sound.hold(false);
  assert.deepEqual(w.gains, [[0.8, 10], [0, 80], [0.8, 450], [0, 200], [0, 80], [0, 200], [0.8, 450]]);
  w.sound.off();
  assert.deepEqual(w.gains.at(-1), [0, 250]);
  await w.pass(319);
  assert.equal(w.did.includes("stop"), false);
  await w.pass(1);
  assert.deepEqual([w.did.at(-1), w.sound.state()], ["stop", "off"]);
  // Begun again before that: the old one stops then and there, and its end does not reach the new one.
  w.sound.begin();
  w.sound.off();
  await w.pass(100);
  w.sound.begin();
  await w.pass(1000);
  assert.deepEqual([w.did.filter((x) => x === "stop").length, w.starts().length, w.sound.state()], [2, 3, "on"]);
});

test("onGrid: not before it begins, nor muted, held or off", async () => {
  const { sound } = world();
  const seen = [sound.onGrid()];
  for (const [what, ...args] of [["begin"], ["mute", true], ["mute", false], ["hold", true], ["hold", false], ["off"]]) {
    sound[what](...args);
    seen.push(sound.onGrid());
  }
  assert.deepEqual(seen, [false, true, false, true, false, true, false]);
});

test("numbers that make no sense: a bad loop is the whole file, a bad beat is none, a bad volume is full; nothing is thrown", async () => {
  for (const bad of [{ from: NaN }, { from: -1 }, { from: 3, to: 2 }, { to: 9 }, { to: Infinity }]) {
    const w = await world({ nums: { ...NUMS, ...bad } }).awake();
    w.sound.begin();
    assert.deepEqual([w.starts()[0], w.sound.onGrid()], [["start", 0, true, 0, 3], true], JSON.stringify(bad));
  }
  for (const bad of [{ beat: NaN }, { beat: 0 }, { beat: 249 }, { beat: 2001 }, { down: -1 }, { down: 600 }, { down: NaN }]) {
    const w = await world({ nums: { ...NUMS, ...bad } }).awake();
    w.sound.begin();
    assert.deepEqual([w.starts().length, w.sound.onGrid()], [1, false], JSON.stringify(bad));
  }
  for (const vol of [0, -1, 1.5, NaN]) {
    const w = await world({ nums: { ...NUMS, vol } }).awake();
    w.sound.begin();
    assert.deepEqual(w.gains.at(-1), [1, 10]);
  }
});

test("a browser without it, and music it can't read: nothing is thrown, and it is not tried twice", async () => {
  const none = world({ none: true });
  for (const what of ["wake", "begin", "told", "off", "close"]) none.sound[what]();
  none.sound.hold(true);
  none.sound.mute(true);
  none.sound.away(true);
  assert.deepEqual([none.sound.state(), none.sound.onGrid(), none.did], ["none", false, []]);
  for (const read of ["refused", "throws"]) {
    const w = await world({ read }).awake();
    w.sound.begin();
    await w.pass(1000);
    await w.awake();
    assert.deepEqual([w.sound.state(), w.did.filter((x) => x === "read").length, w.starts().length, w.sound.onGrid()], ["gone", 1, 0, true], read);
  }
  const old = await world({ read: "callback" }).awake();
  old.sound.begin();
  old.good();
  assert.equal(old.sound.state(), "on");
});

test("out of sight it stands still, back it goes on; a tap out of sight wakes nothing; closed for good", async () => {
  const w = await world().awake();
  w.sound.begin();
  w.sound.away(true);
  w.sound.away(true);
  assert.deepEqual([w.did.at(-1), w.did.filter((x) => x === "suspended").length, w.sound.state()], ["suspended", 1, "wait"]);
  w.sound.wake();
  await w.turns();
  assert.equal(w.ctx.state, "suspended");
  w.sound.away(false);
  await w.turns();
  assert.deepEqual([w.ctx.state, w.starts().length, w.sound.state()], ["running", 1, "on"]);
  w.sound.close();
  w.sound.begin();
  w.sound.wake();
  w.sound.told();
  await w.pass(1000);
  assert.deepEqual([w.did.slice(-2), w.starts().length, w.sound.state()], [["stop", "closed"], 1, "gone"]);
});

// The page's kind of sound (Safari's navigator.audioSession). set: every kind it was given.
function session(type = "auto", { refuses = false } = {}) {
  const s = { set: [] };
  Object.defineProperty(s, "type", {
    get: () => type,
    set: (v) => {
      if (refuses) throw new Error("not allowed");
      s.set.push(v);
      type = v;
    },
  });
  return s;
}

test("said to be music from the tap that makes it until it is closed, then the page's sound is of the kind it was", async () => {
  for (const before of ["auto", "ambient"]) {
    const audioSession = session(before);
    const w = world({ navigator: { audioSession } });
    w.sound.begin();
    assert.equal(audioSession.type, before, "nothing before a tap");
    await w.awake();
    assert.deepEqual([w.kindAtMaking, audioSession.type], ["playback", "playback"]);
    await w.awake();
    w.sound.off();
    w.sound.begin();
    assert.equal(audioSession.type, "playback");
    w.sound.close();
    w.sound.close();
    assert.deepEqual([audioSession.type, audioSession.set], [before, ["playback", before]]);
  }
});

test("a page that has no word for it, or refuses the word: the music plays as ever", async () => {
  for (const navigator of [{}, { audioSession: session("auto", { refuses: true }) }]) {
    const w = await world({ navigator }).awake();
    w.sound.begin();
    assert.deepEqual([w.starts().length, w.sound.state()], [1, "on"]);
    w.sound.close();
    assert.equal(w.sound.state(), "gone");
  }
});

test("no music to be had: the page's kind of sound is not touched, or is put back", async () => {
  const none = session();
  const w = await world({ none: true, navigator: { audioSession: none } }).awake();
  w.sound.begin();
  w.sound.close();
  assert.deepEqual(none.set, []);
  const broken = session();
  const b = await world({ broken: true, navigator: { audioSession: broken } }).awake();
  assert.deepEqual([b.sound.state(), broken.type, broken.set], ["gone", "auto", ["playback", "auto"]]);
});
