// The music under the cards of the optional section (js/wrapped.js, js/views/wrappedsound.js, js/views/wrapped.js): when
// it is fetched, when it sounds and when it gives way, and that nothing ever waits for it. The cards and the music are
// invented (tests/fixtures/wrapped/): a loop from 0.3 s to 2.7 s, at half its volume, a beat of 600 ms.
//
// The browser's Web Audio is a stand-in on the page's own clock (helpers.cjs watchMusic); the last case but two and the last have the real one.

const assert = require("node:assert/strict");
const { WITH_PLAN, NOON12, makeBackend, until, watchMusic, musicOf } = require("./helpers.cjs");
const { desk, load, withClip } = require("../fixtures/wrapped/fixture.cjs");
const { withReveal, withMusic, musicLast, both } = require("../fixtures/wrapped/play.cjs");
const { LONG, phone, titled, onCard, toCards, pass, soon, cards, is, go, press } = require("./wrappedkit.cjs");

const SONG = (...more) => load({ change: both(withClip({ viewer: true, long: true }), withMusic(), ...more) }); // the cards of pack.json
const PLAYED = (...more) => load({ change: both(withReveal(), withMusic(), ...more) }); // those with something to do on them
const withRun = (src) => { src.cards[0].tree.a = { burst: "red,green" }; };
const LINES = 6;
const idOf = (w) => w.live.pack.fonts.find((f) => f.family === "wr-music").id;
const asksMusic = (w) => ({ args }) => (args.want || []).some(([id]) => id === idOf(w));
const of = async (page, ...what) => (await musicOf(page)).filter((x) => what.includes(x.what));
const gains = async (page) => (await of(page, "gain")).map(({ to, ms }) => [to, ms]);
const last = async (page) => (await gains(page)).at(-1);
const starts = async (page, n = 1) => {
  await until(async () => { await pass(page, 20); return (await of(page, "start")).length >= n; }, "the music sounds", LONG);
  return (await of(page, "start")).at(-1);
};
const mute = (page) => cards(page, (root) => {
  const b = root.querySelector(".snd");
  return b ? [b.getAttribute("aria-label"), b.getAttribute("aria-pressed"), b.classList.contains("is-muted"), root.querySelector(".stage").classList.contains("has-snd")] : null;
});
const NOT_MUTED = ["Mute", "false", false, true];
const MUTED = ["Unmute", "true", true, true];
const hide = (page, yes) => page.evaluate((yes) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (yes ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, yes);
const at = async (page, name) => { // on, as by plain taps, to the card so called
  for (let i = 0; i < 12 && (await is(page)).name !== name; i++) {
    await page.evaluate(() => {
      const root = document.getElementById("wrapCards").shadowRoot;
      [...root.querySelectorAll(".wr-sr")].find((n) => n.textContent === "Next").click();
    });
    await pass(page, 1000);
  }
  assert.equal((await is(page)).name, name);
};

// In the page: js/views/wrappedsound.js plays a steady 1 into the browser's own gain, rendered in an OfflineAudioContext, so
// that what comes out is the gain. WebKit's can't be stopped on the way (suspend), so before each step what was asked so
// far is rendered up to there: that is what the module reads as the gain's value. -> [{ name, from, to: where the fade is
// to begin and end, is: five levels, evenly along it }].
const faded = async () => {
  const { mountSound } = await import("/js/views/wrappedsound.js");
  const RATE = 44100;
  const asked = []; // of the gain: [method, ...args]
  let t = 0;
  let value = 0;
  const render = async (secs) => {
    const ctx = new OfflineAudioContext(1, Math.ceil(secs * RATE) + 1, RATE);
    const ones = ctx.createBuffer(1, RATE, RATE);
    ones.getChannelData(0).fill(1);
    const source = Object.assign(ctx.createBufferSource(), { buffer: ones, loop: true });
    const gain = ctx.createGain();
    gain.gain.value = 0;
    for (const [what, ...args] of asked) gain.gain[what](...args);
    source.connect(gain);
    gain.connect(ctx.destination);
    source.start(0);
    return (await ctx.startRendering()).getChannelData(0);
  };
  const param = { get value() { return value; }, set value(v) { if (v !== 0 || asked.length) throw new Error("the gain is set, not faded"); } };
  for (const what of ["cancelScheduledValues", "setValueAtTime", "linearRampToValueAtTime", "cancelAndHoldAtTime"]) {
    if (AudioParam.prototype[what]) param[what] = (...args) => asked.push([what, ...args]);
  }
  class Context {
    state = "running";
    destination = {};
    get currentTime() { return t; }
    createGain() { return { gain: param, connect() {} }; }
    createBufferSource() { return { connect() {}, disconnect() {}, start() {}, stop() {} }; }
    decodeAudioData(file, good) { good({ duration: 3 }); }
  }
  const win = { AudioContext: Context, performance: { now: () => t * 1000 }, setTimeout: () => 0, clearTimeout() {} };
  const sound = mountSound({ win, bytes: () => new ArrayBuffer(8), nums: () => ({ from: 0, to: 3, beat: 600, down: 0, vol: 0.5 }) });
  sound.wake();
  const STEPS = [
    ["it begins", 0, 10, 0, 0.5, () => sound.begin()],
    ["held, 2 s on", 2, 80, 0.5, 0, () => sound.hold(true)],
    ["back, 2 s on", 4, 450, 0, 0.5, () => sound.hold(false)],
    ["muted, 2 s on", 6, 200, 0.5, 0, () => sound.mute(true)],
    ["not muted, half way there", 6.1, 200, 0.25, 0.5, () => sound.mute(false)],
    ["off, 2 s on", 8, 250, 0.5, 0, () => sound.off()],
  ];
  const out = [];
  for (const [i, [name, at, ms, from, to, act]] of STEPS.entries()) {
    t = at;
    act();
    // Up to the next step only: what that one takes back would be taken back from the start.
    const next = (STEPS[i + 1] || [0, 9])[1];
    const all = await render(next);
    value = all.at(-1);
    const part = Math.min(1, ((next - at) * 1000) / ms);
    out.push({ name, from, to: from + (to - from) * part, is: [0, 0.25, 0.5, 0.75, 1].map((x) => all[Math.round((at + (x * part * ms) / 1000) * RATE)]) });
  }
  return out;
};

// What may be wrong with it.
const FAULTS = {
  never: { name: "it never comes", end: "wait", gate: (w) => (r) => (asksMusic(w)(r) ? new Promise(() => {}) : undefined) },
  refused: { name: "it is refused", gate: (w) => (r) => (asksMusic(w)(r) ? "server" : undefined) },
  wrong: { name: "it is not what it should be", answered: (w) => (action, data) => { if (data.parts) data.parts = data.parts.map(([id, n, b64]) => [id, n, id === idOf(w) ? "A".repeat(b64.length) : b64]); return data; } },
  unread: { name: "it can't be read", end: "here", unread: true },
};

module.exports = [
  {
    name: "it is asked for once, after the cards, by itself; up to them the requests are those of the same pack without it",
    async run({ page, newPhone }) {
      const noFace = (src) => { src.css = src.css.filter((line) => !line.includes("wr-music")); };
      const said = async (on, fixture) => {
        const { w } = await toCards(on, { fixture });
        await soon(on, () => globalThis.__matTest.wrapped.clips(), "the cards' videos");
        if (fixture.pack.fonts.length > 1) await until(() => w.log.some(asksMusic(w)), "the music is asked for", LONG);
        const { css, cards } = w.live.pack;
        const look = new Set([css.id, ...cards.flatMap((c) => [c.tree.id, ...c.pics.map((p) => p.id)])]);
        const lines = w.log.map((r) => r.action + " " + (r.args.want || []).map(([id, n]) => (id === css.id ? "css" : id) + ":" + n).join());
        return { w, lines, of: w.log.findLastIndex(({ args }) => (args.want || []).some(([id]) => look.has(id))) };
      };
      const without = await said(await newPhone(), SONG(noFace));
      const { w, lines, of: end } = await said(page, SONG());
      const own = lines.filter((x) => x.includes(idOf(w)));
      assert.deepEqual(own, ["wrappedPieces " + idOf(w) + ":0"]);
      assert.ok(lines.indexOf(own[0]) > end, "after the cards");
      assert.deepEqual(lines.slice(0, end + 1), without.lines.slice(0, without.of + 1));
    },
  },
  {
    name: "while the cards are still to come nothing asks for it",
    async run({ page }) {
      const fixture = SONG();
      const pics = new Set(fixture.pack.cards.flatMap((c) => c.pics.map((p) => p.id)));
      const asksPic = ({ args }) => (args.want || []).some(([id]) => pics.has(id));
      let release;
      const more = new Promise((r) => (release = r));
      const { w } = await phone(page, { fixture, byHand: true, gate: (r) => (asksPic(r) ? more.then(() => undefined) : undefined) });
      await page.evaluate(() => document.getElementById("wrapSkip").click());
      await until(async () => { await pass(page, 100); return w.log.some(asksPic); }, "the pictures are asked for", LONG);
      await pass(page, 1000);
      assert.equal(w.log.filter(asksMusic(w)).length, 0);
      release();
      await onCard(page, "opener");
      await until(async () => { await pass(page, 100); return w.log.some(asksMusic(w)); }, "then it is", LONG);
    },
  },
  ...Object.entries(FAULTS).map(([kind, { name, gate, answered, unread, end = "gone" }]) => ({
    name: name + ": every card is there to the last, with Mute, and nothing is said",
    async run({ page }) {
      await watchMusic(page, { unread });
      const backend = makeBackend({ ...WITH_PLAN, wrapped: {} }, { now: NOON12 });
      const w = (backend.wrapped = desk(backend, SONG(), { to: "all" }));
      if (answered) w.answered = answered(w);
      await toCards(page, { backend, gate: gate && gate(w) });
      assert.deepEqual(await mute(page), NOT_MUTED, kind);
      await at(page, "folder");
      await soon(page, () => globalThis.__matTest.wrapped.clips(), kind + ": the card's own video is here");
      await at(page, "closer");
      await until(async () => { await pass(page, 1000); return w.log.some(asksMusic(w)) && (await page.evaluate(() => globalThis.__matTest.wrapped.music())) === end; }, kind + ": " + end, LONG);
      assert.equal(await page.evaluate(() => document.getElementById("wrapRetry").hidden && document.getElementById("wrapNote").textContent), "", kind);
      assert.equal((await of(page, "start")).length, 0, kind);
    },
  })),
  {
    name: "opened by itself nothing is made; Play makes it inside the tap, and it sounds once the video has ended and the cards begin",
    async run({ page }) {
      await watchMusic(page);
      await phone(page, { fixture: SONG() });
      await titled(page);
      await soon(page, () => globalThis.__matTest.wrapped.sound() !== null, "it is there");
      assert.deepEqual(await musicOf(page), []);
      await page.click("#wrapPlay");
      assert.deepEqual((await of(page, "made", "resumed")).map((x) => [x.what, x.inTap]), [["made", true], ["resumed", true]]);
      await soon(page, () => { const v = document.querySelector("#wrapFrame video"); return !v.muted && v.currentTime > 1; }, "the video plays");
      assert.deepEqual(await of(page, "start"), []);
      await onCard(page, "opener");
      const s = await starts(page);
      assert.deepEqual([s.from, s.loop], [0.3, [true, 0.3, 2.7]]);
      assert.deepEqual((await gains(page))[0], [0.5, 10]);
    },
  },
  {
    name: "Skip starts it at once; when its file comes later it joins where it would be by then",
    async run({ page, newPhone }) {
      await watchMusic(page);
      await toCards(page, { fixture: SONG() });
      assert.equal((await starts(page)).from, 0.3);
      const late = await newPhone();
      await watchMusic(late);
      let release;
      const more = new Promise((r) => (release = r));
      let song = null;
      const { w } = await toCards(late, { fixture: SONG(), still: true, gate: (r) => (song === null || !(r.args.want || []).some(([id]) => id === song) ? undefined : more.then(() => undefined)), onDesk: (w) => (song = idOf(w)) });
      const now = await late.evaluate(() => performance.now());
      await pass(late, 5000);
      assert.deepEqual(await of(late, "start"), []);
      await until(() => w.log.some(asksMusic(w)), "it is asked for", LONG);
      release();
      const s = await starts(late);
      const since = (s.at - now) / 1000 - Math.round((s.at - now) / 2400) * 2.4;
      const off = (((s.from - 0.3 - since) % 2.4) + 2.4) % 2.4; // the card came on in the 100 ms before
      assert.ok(off < 0.102 || off > 2.398, "from " + s.from + ", " + (s.at - now) + " ms after the first card");
    },
  },
  {
    name: "it gives way to a card's own video for as long as the card is on, and is back with the next",
    async run({ page }) {
      await watchMusic(page);
      await toCards(page, { fixture: SONG() });
      await starts(page);
      await at(page, "stepper");
      assert.deepEqual(await last(page), [0.5, 10]);
      await at(page, "folder");
      assert.deepEqual(await last(page), [0, 80]);
      const n = (await gains(page)).length;
      await soon(page, () => globalThis.__matTest.wrapped.clips(), "its video is here");
      await press(page, ".card.on [data-act=clip]");
      await until(async () => { await pass(page, 40); return (await is(page)).video.at > 0.3; }, "it plays", LONG);
      assert.equal((await is(page)).video.muted, false);
      await press(page, ".card.on [data-act=clip-stop]");
      await pass(page, 500);
      assert.equal((await gains(page)).length, n, "and stays away when it is over");
      await at(page, "chooser");
      assert.deepEqual(await last(page), [0.5, 450]);
    },
  },
  {
    name: "it gives way to a question that is heard while it is asked, and to a part once it has sounded, until the next step",
    async run({ page }) {
      await watchMusic(page);
      await toCards(page, { fixture: PLAYED() });
      await starts(page);
      await soon(page, () => globalThis.__matTest.wrapped.clips(), "the parts are here");
      await go(page, LINES);
      assert.equal((await last(page))[0], 0.5, "asked about words: it plays on");
      await press(page, ".card.on .cur [data-act=part]");
      assert.deepEqual(await last(page), [0, 80]);
      await press(page, ".card.on .cur [data-act=part]"); // Pause
      await pass(page, 1000);
      assert.deepEqual(await last(page), [0, 80], "not back by itself");
      await press(page, ".card.on .cur [data-act=reveal]");
      await until(async () => { await pass(page, 40); return (await is(page)).snd === "playing"; }, "the answer's part plays", LONG);
      assert.equal((await last(page))[0], 0);
      await go(page, LINES, 2);
      assert.equal((await last(page))[0], 0, "one that is heard");
      await page.keyboard.press("ArrowRight"); // its answer, and what is heard with it
      assert.equal((await last(page))[0], 0);
      await page.keyboard.press("ArrowRight");
      assert.deepEqual([(await is(page)).step, await last(page)], [4, [0.5, 450]]);
    },
  },
  {
    name: "Mute: it, a part that plays and all that is played after it; Unmute takes all of that back",
    async run({ page }) {
      await watchMusic(page);
      await toCards(page, { fixture: PLAYED() });
      await starts(page);
      await soon(page, () => globalThis.__matTest.wrapped.clips(), "the parts are here");
      await go(page, LINES);
      assert.deepEqual(await mute(page), NOT_MUTED);
      await press(page, ".card.on .cur [data-act=part]");
      assert.equal((await is(page)).video.muted, false);
      await press(page, ".snd");
      assert.deepEqual([await mute(page), (await is(page)).video.muted, (await is(page)).step, (await is(page)).video.paused], [MUTED, true, 0, false]);
      await press(page, ".snd");
      assert.deepEqual([await mute(page), (await is(page)).video.muted], [NOT_MUTED, false]);
      await go(page, LINES, 4);
      await press(page, ".snd");
      assert.deepEqual(await last(page), [0, 200]);
      await go(page, LINES);
      await press(page, ".card.on .cur [data-act=part]");
      assert.equal((await is(page)).video.muted, true, "one begun then");
      await go(page, LINES, 4);
      await press(page, ".snd");
      assert.deepEqual(await last(page), [0.5, 200]);
    },
  },
  {
    name: "Mute, and a card's own video; muted while the trip's video plays, the cards begin muted",
    async run({ page }) {
      await watchMusic(page);
      await phone(page, { fixture: SONG() });
      await titled(page);
      await page.click("#wrapPlay");
      await soon(page, () => document.querySelector("#wrapTake").dataset.mode === "play", "the video plays");
      await page.evaluate(() => [...document.querySelectorAll("#wrapBar button")].find((b) => b.textContent === "Mute").click());
      await page.evaluate(() => [...document.querySelectorAll("#wrapBar button")].find((b) => b.textContent === "Skip").click());
      await onCard(page, "opener");
      await starts(page);
      assert.deepEqual([await mute(page), (await gains(page)).filter(([to]) => to > 0)], [MUTED, []]);
      await soon(page, () => globalThis.__matTest.wrapped.clips(), "the card's video is here");
      await at(page, "folder");
      await press(page, ".card.on [data-act=clip]");
      assert.equal((await is(page)).video.muted, true);
      await press(page, ".snd");
      assert.deepEqual([(await is(page)).video.muted, (await is(page)).video.paused], [false, false]);
    },
  },
  {
    name: "a look-only link gets it too, and still only its own cards",
    async run({ page }) {
      await watchMusic(page);
      const { w } = await toCards(page, { fixture: SONG(), viewer: "Nana" });
      await starts(page);
      assert.equal(w.log.filter(asksMusic(w)).length, 1);
      assert.equal(await page.evaluate(() => globalThis.__matTest.wrapped.state().n), w.live.pack.cards.filter((c) => c.viewer).length);
      assert.ok(w.live.pack.cards.some((c) => !c.viewer));
    },
  },
  {
    name: "a pack with none: no Mute, nothing made, its file never asked for; the quick pictures and the growing one as ever",
    async run({ page }) {
      await watchMusic(page);
      const { w } = await toCards(page, { fixture: load({ change: withClip({ viewer: true }) }) });
      assert.equal(await mute(page), null);
      await page.evaluate(() => globalThis.__matTest.wrapped.go(3, 1));
      const next = () => cards(page, (root) => [...root.querySelectorAll(".wr-sr")].find((n) => n.textContent === "Next").click());
      await next();
      const src = () => cards(page, (root) => { const b = root.querySelector(".burst"); return b.style.display === "block" ? b.src : ""; });
      const seen = [await src()];
      for (let i = 0; i < 3; i++) {
        await pass(page, 77);
        assert.equal(await src(), seen.at(-1));
        await pass(page, 1);
        seen.push(await src());
      }
      assert.deepEqual([new Set(seen).size, seen.at(-1), (await is(page)).name, (await is(page)).t0], [4, "", "closer", ""]);
      await go(page, 0);
      await next();
      assert.equal(await cards(page, (root) => root.querySelectorAll(".ghost").length), 1);
      assert.deepEqual([await musicOf(page), await page.evaluate(() => performance.getEntriesByType("resource").filter((r) => r.name.includes("wrappedsound")).length), w.log.length > 0], [[], 0, true]);
    },
  },
  {
    name: "with less motion it plays, holds and mutes as ever; the cards change at once",
    async run({ page }) {
      await watchMusic(page);
      await toCards(page, { fixture: SONG(withRun), calm: true });
      await starts(page);
      await page.keyboard.press("ArrowRight");
      assert.deepEqual([(await is(page)).name, (await is(page)).t0], ["stepper", ""]);
      await at(page, "folder");
      assert.deepEqual(await last(page), [0, 80]);
      await press(page, ".snd");
      assert.deepEqual([await mute(page), await last(page)], [MUTED, [0, 200]]);
    },
  },
  {
    name: "out of sight it stands still and goes on after; Watch again fades it out, Skip begins it anew, the X closes it",
    async run({ page }) {
      await watchMusic(page);
      await toCards(page, { fixture: SONG() });
      await starts(page);
      await hide(page, true);
      assert.equal((await musicOf(page)).at(-1).what, "suspended");
      await hide(page, false);
      assert.equal((await musicOf(page)).at(-1).what, "resumed");
      await at(page, "closer");
      await press(page, ".card.on [data-act=again]");
      const off = (await of(page, "gain")).at(-1);
      assert.deepEqual([off.to, off.ms], [0, 250]);
      await pass(page, 319);
      assert.equal((await of(page, "stop")).length, 0);
      await pass(page, 1);
      assert.equal((await of(page, "stop")).length, 1);
      await page.evaluate(() => [...document.querySelectorAll("#wrapBar button")].find((b) => b.textContent === "Skip").click());
      await onCard(page, "opener");
      assert.equal((await starts(page, 2)).from, 0.3);
      await page.keyboard.press("Escape");
      assert.deepEqual((await musicOf(page)).slice(-2).map((x) => x.what), ["stop", "closed"]);
      assert.equal((await of(page, "made")).length, 1);
    },
  },
  {
    name: "with a lock it comes from the host; a file of the host's that only it needs, spoilt there and refused by the backend, is as quiet",
    async run({ page, newPhone }) {
      const locked = async (on, fixture, spoilt = async () => () => false, gate = () => null) => {
        const backend = makeBackend({ ...WITH_PLAN, wrapped: {} }, { now: NOON12 });
        const w = (backend.wrapped = desk(backend, fixture, { to: "all" }));
        const { keys, files } = await w.lock({ base: "/paper-boat/" });
        const bad = await spoilt(w, keys);
        const asked = [];
        await on.route("**/paper-boat/*", async (route) => {
          const name = new URL(route.request().url()).pathname.split("/").pop();
          asked.push(name);
          const body = Buffer.from(files.get(name));
          if (bad(name)) body[9] ^= 1;
          await route.fulfill({ status: 200, contentType: "application/octet-stream", body }).catch(() => {}); // the page has gone on
        });
        await watchMusic(on);
        await toCards(on, { backend, gate: gate(w) });
        return { w, asked, bad };
      };
      const { w } = await locked(page, SONG());
      await starts(page);
      assert.equal(w.asked("wrappedPieces"), 0);
      const own = await newPhone();
      const lib = await import("../../js/wrappedlock.js");
      const last = async (w, keys) => { // the last file of what is joined
        const { pack } = w.live;
        const { wrappedFor, wrappedHidden } = require("../../backend/Pure.js");
        const { streams } = lib.layout(wrappedFor(pack, "owner", "", null), new Set(wrappedHidden(pack)), pack.piece / 4);
        const a = streams.get("A");
        const name = await lib.chunkName((await lib.baseKeys(keys))[a.cls], pack.v, "A", a.chunks - 1);
        return (x) => x === name;
      };
      const spoilt = await locked(own, load({ change: withMusic(), after: musicLast }), last, (w) => (r) => (asksMusic(w)(r) ? "server" : undefined));
      await until(async () => { await pass(own, 1000); return (await own.evaluate(() => globalThis.__matTest.wrapped.music())) === "gone"; }, "it is given up", LONG);
      assert.ok(spoilt.asked.some(spoilt.bad));
      assert.ok(spoilt.w.log.filter((r) => r.action === "wrappedPieces").every(asksMusic(spoilt.w)));
      await at(own, "closer");
      assert.deepEqual(await of(own, "start"), []);
    },
  },
  {
    name: "the browser's own Web Audio: after Skip it runs, and the music sounds",
    async run({ page }) {
      await toCards(page, { fixture: SONG(), before: () => {
        const real = globalThis.AudioContext || globalThis.webkitAudioContext;
        globalThis.__real = [];
        const { start } = AudioBufferSourceNode.prototype;
        AudioBufferSourceNode.prototype.start = function (...a) {
          globalThis.__real.push([this.context.state, this.loop, Math.round(this.buffer.duration * 10) / 10, a[1] >= 0.3 && a[1] < 2.7]);
          return start.apply(this, a);
        };
        globalThis.__had = !!real;
      } });
      await soon(page, () => globalThis.__real.length > 0, "a source is started");
      const [[state, loop, secs, inLoop], ...more] = await page.evaluate(() => globalThis.__real);
      assert.deepEqual([state, loop, inLoop, more.length], ["running", true, true, 0]);
      assert.ok(secs >= 2.9 && secs <= 3.2, "it was read: " + secs + " s");
      assert.equal(await page.evaluate(() => globalThis.__matTest.wrapped.sound()), "on");
    },
  },
  {
    name: "while it is there the page's sound is said to be music, so an iPhone's ringer switch leaves it; closed, it is as before",
    async run({ page }) {
      await watchMusic(page);
      await toCards(page, { fixture: SONG(), before: () => {
        Object.defineProperty(navigator, "audioSession", { configurable: true, value: { type: "auto" } });
      } });
      await starts(page);
      await soon(page, () => navigator.audioSession.type === "playback", "said to be music");
      await page.keyboard.press("Escape");
      await soon(page, () => navigator.audioSession.type === "auto", "as it was before");
    },
  },
  {
    name: "a part that breaks off, or stands still, brings it back; one that was stopped does not",
    async run({ page }) {
      await watchMusic(page);
      await toCards(page, { fixture: PLAYED() });
      await starts(page);
      await soon(page, () => globalThis.__matTest.wrapped.clips(), "the parts are here");
      const heard = async () => {
        await go(page, 0);
        await go(page, LINES);
        assert.equal((await last(page))[0], 0.5);
        await press(page, ".card.on .cur [data-act=part]");
        assert.deepEqual(await last(page), [0, 80]);
        const { at: from } = (await is(page)).video;
        await until(async () => { await pass(page, 40); const { video } = await is(page); return video && video.at > from + 0.1; }, "the part plays", LONG);
      };
      const fails = () => cards(page, (root) => root.querySelector("video").dispatchEvent(new Event("error")));
      await heard();
      await fails();
      assert.deepEqual([await last(page), (await is(page)).video], [[0.5, 450], null], "broken off");
      await heard();
      await cards(page, (root) => {
        const v = root.querySelector("video");
        const at = v.currentTime;
        Object.defineProperty(v, "currentTime", { configurable: true, get: () => at, set() {} });
      });
      await until(async () => { await pass(page, 500); return !(await is(page)).video; }, "it is seen to stand still", LONG);
      assert.deepEqual(await last(page), [0.5, 450], "stood still");
      await heard();
      await press(page, ".card.on .cur [data-act=part]"); // Pause
      await fails();
      assert.deepEqual(await last(page), [0, 80], "stopped before");
    },
  },
  {
    name: "each fade, in the browser's own Web Audio: even from where it is to where it goes, however long after the one before",
    async run({ page }) {
      await phone(page, { fixture: SONG() });
      for (const { name, from, to, is } of await page.evaluate(faded)) {
        const even = is.map((_, i) => from + ((to - from) * i) / (is.length - 1));
        assert.ok(is.every((x, i) => Math.abs(x - even[i]) < 0.02), name + ": " + is.map((x) => x.toFixed(3)) + ", not " + even.map((x) => x.toFixed(3)));
      }
    },
  },
];
