// What there is to do on the cards of the optional section (js/views/
// wrappedplay.js): drag, guess, pick, hear, mark, by mouse, finger and key. A
// plain tap goes on everywhere, so nobody has to do any of it. The cards are
// invented (tests/fixtures/wrapped/play.cjs).
//
// The page's clock is paused (helpers.cjs open): `pass` moves it on; a video runs in real time.

const assert = require("node:assert/strict");
const { NOON12, WITH_PLAN, makeBackend, open, until, atRest, watchPlays, telling } = require("./helpers.cjs");
const { desk, load } = require("../fixtures/wrapped/fixture.cjs");
const { withPlay, withStay } = require("../fixtures/wrapped/play.cjs");

// To the cards of a fresh phone, its own link or a look-only one.
async function toCards(page, { own = "Mika", viewer = null, fixture = load({ change: withPlay() }), gate = null, before = null, byHand = false } = {}) {
  const backend = makeBackend({ ...WITH_PLAN, wrapped: {} }, { now: NOON12 });
  const w = desk(backend, fixture, { to: "all" });
  if (gate) w.gate = gate;
  if (before) await page.addInitScript(before);
  await watchPlays(page);
  await open(page, { backend, own: viewer ? null : own, viewer, tab: "days", ...(byHand && { storage: { "mat.wrappedSeen": "1" } }) });
  if (byHand) {
    await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.started === true && !document.getElementById("setWrapped").hidden), "its row in Settings");
    await page.click("#youBtn");
    await atRest(page, "#you");
    await page.click("#setWrapped");
  }
  await until(async () => {
    await page.clock.runFor(100);
    return page.evaluate(() => !document.getElementById("wrapped").hidden && document.querySelector("#wrapTake")?.dataset.mode === "first");
  }, "the opening screen", 15000);
  await page.click("#wrapSkip");
  await until(async () => {
    await page.clock.runFor(100);
    return (await is(page)).name === "opener";
  }, "the cards", 10000);
  await pass(page, 1000);
  return { w, backend };
}
const pass = (page, ms) => page.clock.runFor(ms);
const cards = (page, fn, arg) => page.evaluate("(" + fn + ")(document.getElementById('wrapCards').shadowRoot, " + (JSON.stringify(arg) || "undefined") + ")");
const is = (page) => page.evaluate(() => {
  const root = document.getElementById("wrapCards")?.shadowRoot;
  const card = root && root.querySelector(".card.on");
  if (!card) return {};
  const { at, step } = globalThis.__matTest.wrapped.state();
  const text = (q) => [...card.querySelectorAll(q)].map((n) => n.textContent);
  const v = root.querySelector("video");
  return {
    at, step, name: card.className.split(" ")[1], state: card.className.split(" ").filter((c) => ["asked", "told", "used", "dragging"].includes(c)).sort().join(" "),
    by: card.dataset.by, zoom: card.dataset.zoom, round: card.dataset.round, kind: card.dataset.kind, guessed: card.dataset.guessed || "",
    p: card.style.getPropertyValue("--p"), n: text(".n span"), cur: [...card.querySelectorAll("[data-s].cur")].map((n) => n.dataset.s).join(),
    question: [...card.querySelectorAll("[data-ask]")].findIndex((n) => n.classList.contains("cur")),
    right: [...card.querySelectorAll("[data-pick].right")].map((n) => n.dataset.pick).join(), picked: [...card.querySelectorAll("[data-pick].picked")].map((n) => n.dataset.pick).join(),
    bar: Number.parseFloat(root.querySelectorAll(".segs b")[at].style.width),
    keys: text(".rd.cur [data-act=part]"), snd: (card.querySelector("[data-ask].cur") || { dataset: {} }).dataset.snd || "",
    video: v && { in: v.parentNode.className.split(" ")[0], seen: getComputedStyle(v).opacity === "1", at: v.currentTime, paused: v.paused, muted: v.muted },
  };
});
const go = async (page, i, step = 0) => {
  await page.evaluate(([i, step]) => globalThis.__matTest.wrapped.go(i, step), [i, step]);
  await pass(page, 1000);
};
const box = (page, q) => cards(page, (root, q) => { const r = root.querySelector(".card.on " + q).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, mid: [r.left + r.width / 2, r.top + r.height / 2] }; }, q);
const press = async (page, q) => page.mouse.click(...(await box(page, q)).mid);
// A tap where there is nothing but the card, on its right or its left.
async function tap(page, side = "right") {
  const spot = await cards(page, (root, side) => {
    for (let y = 780; y > 100; y -= 10) {
      const x = side === "right" ? 330 : 30;
      const met = root.elementFromPoint(x, y);
      if (met && root.querySelector(".stage, .wrap, .card").getRootNode() === root && !met.closest("button,[data-slide],[data-scrub],[data-guess],.x")) return [x, y];
    }
    return null;
  }, side);
  await page.mouse.click(...spot);
}
// The three ways to drag. Each: down at `from`, over the ones between, up at the last.
const ways = {
  async mouse(page, [first, ...rest], { up = true } = {}) {
    await page.mouse.move(...first);
    await page.mouse.down();
    for (const p of rest) await page.mouse.move(...p, { steps: 4 });
    if (up) await page.mouse.up();
  },
  // A real finger in Chrome; WebKit has no way to send one, so there the same pointer events are made in the page.
  async finger(page, [first, ...rest], { up = true, cancel = false, engine } = {}) {
    if (engine === "webkit") {
      await cards(page, (root, { first, rest, up, cancel }) => {
        const on = root.elementFromPoint(...first);
        const send = (type, [x, y]) => on.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: "touch", isPrimary: true, bubbles: true, composed: true, cancelable: true, clientX: x, clientY: y, button: type === "pointermove" ? -1 : 0, buttons: 1 }));
        send("pointerdown", first);
        rest.forEach((p) => send("pointermove", p));
        if (cancel) send("pointercancel", rest[rest.length - 1]);
        else if (up) send("pointerup", rest[rest.length - 1]);
      }, { first, rest, up, cancel });
      return;
    }
    const cdp = await page.context().newCDPSession(page);
    const send = (type, p) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] });
    await send("touchStart", first);
    for (const p of rest) await send("touchMove", p);
    if (cancel) await send("touchCancel");
    else if (up) await send("touchEnd");
    await cdp.detach();
  },
};
const engineOf = (page) => page.context().browser().browserType().name() === "webkit" ? "webkit" : "chrome";
const across = async (page, q, from, to, y = 0.5) => { const b = await box(page, q); return [from, (from + to) / 2, to].map((f) => [b.x + b.w * f, b.y + b.h * y]); };
const waitFor = (page, check, message) => until(async () => {
  await page.clock.runFor(40);
  return check(await is(page));
}, message, 15000);
const WALK = [["opener", 0], ["glide", 1], ["strip-card", 0], ["days-card", 2], ["scale", 2], ["faces-card", 5], ["lines", 4], ["list", 1], ["closer", 0]].flatMap(([name, last]) => Array.from({ length: last + 1 }, (_, i) => name + " " + i));
const place = async (page) => { const s = await is(page); return s.name + " " + s.step; };

module.exports = [
  {
    name: "tapping through everything without playing: every step of every card, on by a tap or a key, and back the same way",
    async run({ page }) {
      await toCards(page);
      for (const on of [() => tap(page), () => page.keyboard.press("ArrowRight")]) {
        await go(page, 0);
        const seen = [await place(page)];
        while (seen.length < WALK.length) {
          await on();
          await pass(page, 1000);
          seen.push(await place(page));
        }
        assert.deepEqual(seen, WALK);
      }
      const end = await is(page);
      assert.equal(end.video, null);
      assert.equal(await cards(page, (root) => root.querySelector("[data-tally]").getClientRects().length), 0, "nothing was guessed: no word of it");
      // Back goes a step at a time, onto each card from its start (as on every card).
      const back = [];
      while ((await place(page)) !== "opener 0" && back.length < 60) {
        await (back.length % 2 ? page.keyboard.press("ArrowLeft") : tap(page, "left"));
        await pass(page, 1000);
        back.push(await place(page));
      }
      assert.ok(back.length < 60 && back.includes("lines 0") && back.includes("glide 0"), back.join(", "));
    },
  },
  {
    name: "a tap on what could be dragged goes on, a wobble of under 6 px too; with reduced motion the same",
    async run({ page }) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await toCards(page);
      for (const [i, q] of [[1, "[data-slide]"], [3, "[data-scrub]"]]) {
        await go(page, i);
        const [x, y] = (await box(page, q)).mid;
        await page.mouse.click(x + 60, y);
        assert.equal((await is(page)).step, 1, q);
        await go(page, i);
        await ways.mouse(page, [[x + 60, y], [x + 65, y]]);
        const s = await is(page);
        assert.deepEqual([s.step, s.state, s.by], [1, "", ""], q + " after a wobble");
      }
      await go(page, 2);
      await press(page, "[data-scrub]");
      await pass(page, 1000);
      assert.equal((await is(page)).name, "days-card");
    },
  },
  ...["mouse", "finger"].map((way) => ({
    name: "a slide, by " + way + ": the picture and the number follow; let go before half way it goes back, after it the step is there, and the click it leaves is not a tap",
    async run({ page }) {
      const opts = { engine: engineOf(page) };
      await toCards(page);
      await go(page, 1);
      assert.deepEqual((await is(page)).n, ["4"]);
      // data-dir="left": towards the left is on.
      await ways[way](page, await across(page, "[data-slide]", 0.9, 0.7), { ...opts, up: false });
      await waitFor(page, (x) => x.n[0] === "9", "the number is with the finger"); // Chrome hands a finger's moves on once a frame
      let s = await is(page);
      assert.deepEqual([s.state, s.step], ["dragging used", 0]);
      assert.ok(Math.abs(Number(s.p) - 0.3) < 0.02, s.p);
      if (way === "mouse") await page.mouse.up();
      else await ways.finger(page, await across(page, "[data-slide]", 0.9, 0.7), opts);
      s = await is(page);
      assert.deepEqual([s.state, s.step, s.p, s.n[0]], ["used", 0, "", "4"], "back where it was");
      await pass(page, 400);
      await ways[way](page, await across(page, "[data-slide]", 0.9, 0.2), opts);
      s = await is(page);
      assert.deepEqual([s.name, s.step, s.by, s.p, s.n[0], s.bar], ["glide", 1, "drag", "", "20", 100]);
      // It is only there at its own step: now the same drag does nothing, and leaves a plain tap to be one.
      await pass(page, 400);
      await tap(page);
      await pass(page, 1000);
      assert.equal((await is(page)).name, "strip-card");
      await page.keyboard.press("ArrowLeft");
      await pass(page, 1000);
      assert.equal((await is(page)).name, "glide");
    },
  })),
  {
    name: "a finger from the very side of the screen, or one the phone takes back, moves nothing",
    async run({ page }) {
      const opts = { engine: engineOf(page) };
      await toCards(page);
      await cards(page, (root) => { root.querySelectorAll("[data-slide]").forEach((n) => Object.assign(n.style, { position: "fixed", left: "0", right: "0" })); });
      await go(page, 1);
      await cards(page, (root) => Object.assign(root.querySelector(".card.on [data-slide]").style, { position: "fixed", left: "0", width: "390px", top: "200px" }));
      const { y, h } = await box(page, "[data-slide]");
      for (const x of [385, 6]) {
        await ways.finger(page, [[x, y + h / 2], [200, y + h / 2], [100, y + h / 2]], { ...opts, up: false });
        assert.deepEqual([(await is(page)).state, (await is(page)).p], ["", ""], "from " + x);
        await ways.finger(page, [[200, y + h / 2], [200, y + h / 2]], { ...opts, cancel: true });
        await pass(page, 400);
        await go(page, 1);
        await cards(page, (root) => Object.assign(root.querySelector(".card.on [data-slide]").style, { position: "fixed", left: "0", width: "390px", top: "200px" }));
      }
      await ways.finger(page, [[350, y + h / 2], [200, y + h / 2], [60, y + h / 2]], { ...opts, cancel: true });
      const s = await is(page);
      assert.deepEqual([s.step, s.p, s.n[0], s.state], [0, "", "4", "used"], "past half way, and taken back");
    },
  },
  {
    name: "a key during a drag lets go of it; the finger going on does nothing more",
    async run({ page }) {
      await toCards(page);
      await go(page, 1);
      const path = await across(page, "[data-slide]", 0.9, 0.3);
      await ways.mouse(page, path, { up: false });
      await page.keyboard.press("ArrowRight");
      let s = await is(page);
      assert.deepEqual([s.name, s.step, s.p, s.state, s.by], ["glide", 1, "", "used", ""]);
      await page.mouse.move(path[0][0], path[0][1]);
      await page.mouse.up();
      s = await is(page);
      assert.deepEqual([s.name, s.step, s.p], ["glide", 1, ""]);
    },
  },
  ...["mouse", "finger"].map((way) => ({
    name: "a scrub, by " + way + ": over the places of a card, and over a card's steps",
    async run({ page }) {
      const opts = { engine: engineOf(page) };
      await toCards(page);
      await go(page, 2);
      assert.equal((await is(page)).cur, "0,0", "the picture and the place, both the first");
      await ways[way](page, await across(page, "[data-scrub]", 0.2, 0.9), opts);
      let s = await is(page);
      assert.deepEqual([s.name, s.cur, s.state], ["strip-card", "2,2", "used"], "it stays where it was let go");
      await pass(page, 400);
      await ways[way](page, await across(page, "[data-scrub]", 0.9, 0.5), opts);
      assert.equal((await is(page)).cur, "1,1");
      await go(page, 3);
      await ways[way](page, await across(page, "[data-scrub]", 0.2, 0.95), opts);
      s = await is(page);
      assert.deepEqual([s.name, s.step, s.bar], ["days-card", 2, 100]);
      await pass(page, 400);
      await ways[way](page, await across(page, "[data-scrub]", 0.9, 0.1), opts);
      assert.equal((await is(page)).step, 0, "and back");
      await pass(page, 400);
      await tap(page);
      assert.equal((await is(page)).step, 1, "a tap goes on from there");
      await go(page, 2);
      assert.equal((await is(page)).cur, "0,0", "come back to, it is at its first place");
    },
  })),
  ...["mouse", "finger"].map((way) => ({
    name: "a guess, by " + way + ": the number follows, letting go shows the answer, which counts from the guess",
    async run({ page }) {
      const opts = { engine: engineOf(page) };
      await toCards(page);
      await go(page, 4);
      await ways[way](page, await across(page, "[data-guess]", 0.2, 0.6), opts);
      assert.deepEqual([(await is(page)).step, (await is(page)).guessed, (await is(page)).state], [way === "mouse" ? 1 : 0, "", ""], "not at its step yet: no guess (a mouse let go is a click there, as on every card)");
      await pass(page, 400);
      await go(page, 4, 1);
      await ways[way](page, await across(page, "[data-guess]", 0.2, 0.634), { ...opts, up: false });
      await waitFor(page, (x) => x.n[0] === "630", "the number is with the finger");
      let s = await is(page);
      assert.deepEqual([s.step, s.guessed, s.n[0], s.state], [1, "1", "630", "dragging used"]);
      const knob = () => cards(page, (root) => { const n = root.querySelector(".card.on [data-guess]"); return [n.style.getPropertyValue("--g"), n.getAttribute("aria-valuenow"), n.getAttribute("role"), n.getAttribute("aria-label"), n.getAttribute("aria-valuemin"), n.getAttribute("aria-valuemax")]; });
      assert.deepEqual(await knob(), ["0.6300", "630", "slider", "Guess the cranes", "0", "1000"]);
      if (way === "mouse") await page.mouse.up();
      else await ways.finger(page, await across(page, "[data-guess]", 0.2, 0.634), opts);
      s = await is(page);
      assert.deepEqual([s.name, s.step], ["scale", 2]);
      assert.equal(await cards(page, (root) => root.querySelector("[data-guess-from]").dataset.from), "630");
      await pass(page, 3000);
      assert.deepEqual((await is(page)).n, ["630", "900"]);
      // The step before keeps the guess.
      await page.keyboard.press("ArrowLeft");
      assert.deepEqual((await is(page)).n, ["630", "630"]);
    },
  })),
  {
    name: "a guess by the keys: the arrows move it while it has the focus, Enter shows the answer; with the focus elsewhere right and left go on and back",
    async run({ page }) {
      await toCards(page);
      await go(page, 4, 1);
      await cards(page, (root) => root.querySelector("[data-guess]").focus());
      for (const k of ["ArrowUp", "ArrowUp", "ArrowDown"]) await page.keyboard.press(k);
      let s = await is(page);
      assert.deepEqual([s.n[0], s.step, s.guessed, s.state], ["250", 1, "1", "used"]);
      for (let i = 0; i < 30; i++) await page.keyboard.press("ArrowDown");
      assert.equal((await is(page)).n[0], "0", "never past its end");
      await page.keyboard.press("Enter");
      assert.equal((await is(page)).step, 2);
      // Right and left are a slider's own too, and it says which way it lies.
      await go(page, 4, 1);
      const slider = (what) => cards(page, (root, what) => { const n = root.querySelector("[data-guess]"); if (what) n[what](); return [n.getAttribute("aria-orientation"), n.getAttribute("aria-valuenow"), root.activeElement === n]; }, what);
      assert.deepEqual(await slider("focus"), ["horizontal", "0", true]);
      for (const k of ["ArrowRight", "ArrowRight", "ArrowLeft"]) await page.keyboard.press(k);
      s = await is(page);
      assert.deepEqual([s.name, s.step, s.n[0], (await slider())[1]], ["scale", 1, "50", "50"]);
      await page.keyboard.press("Enter");
      assert.equal((await is(page)).step, 2);
      // Not at its step, though it still has the focus: the arrows go on and back.
      await page.keyboard.press("ArrowLeft");
      assert.equal((await is(page)).step, 1);
      await slider("blur");
      await page.keyboard.press("ArrowRight");
      assert.deepEqual([(await is(page)).step, (await is(page)).n[0]], [2, "50"]);
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      assert.equal((await is(page)).step, 0);
    },
  },
  {
    name: "a question: the answer shows with what was picked, right or wrong; then a tap on a choice is a plain tap; the last card counts them",
    async run({ page }) {
      await toCards(page);
      await go(page, 5);
      let s = await is(page);
      assert.deepEqual([s.state, s.zoom, s.round, s.kind, s.question, s.right], ["asked", "0", "0", "read", 0, ""]);
      await press(page, "[data-pick=crane]");
      s = await is(page);
      assert.deepEqual([s.state, s.step, s.zoom, s.right, s.picked, s.question], ["told", 1, "out", "crane", "crane", 0]);
      await press(page, "[data-pick=hat]"); // on the right of the card: on
      await pass(page, 1000);
      s = await is(page);
      assert.deepEqual([s.step, s.state, s.round, s.zoom, s.right, s.picked, s.question], [2, "asked", "1", "0", "", "", 1]);
      await tap(page); // a second step of the same question
      assert.deepEqual([(await is(page)).step, (await is(page)).zoom, (await is(page)).state], [3, "1", "asked"]);
      // By key: focus is on a choice, and Enter picks it.
      await cards(page, (root) => root.querySelector(".card.on [data-pick=hat]").focus());
      await page.keyboard.press("Enter");
      s = await is(page);
      assert.deepEqual([s.step, s.state, s.right, s.picked], [4, "told", "kite", "hat"]);
      await page.keyboard.press("ArrowRight");
      s = await is(page);
      assert.deepEqual([s.step, s.state, s.right, s.picked, s.question, s.zoom], [5, "", "", "", -1, "0"], "after the last one there is no question");
      await go(page, 8);
      assert.deepEqual(await cards(page, (root) => { const n = root.querySelector("[data-tally]"); return [n.getClientRects().length > 0, n.textContent]; }), [true, "1 of 2 guessed right"]);
      // Answered again, the last answer counts.
      await go(page, 5, 2);
      await press(page, "[data-pick=kite]");
      await go(page, 8);
      assert.equal(await cards(page, (root) => root.querySelector("[data-tally]").textContent), "2 of 2 guessed right");
    },
  },
  {
    name: "a part to listen to: heard and not seen, to its end; the answer is seen in its place, and stops where it should",
    timeout: 50000, // videos in real time, or two phones: the 30 s are tight on a slow Mac (as in wrapped.e2e.cjs)
    async run({ page }) {
      const { w } = await toCards(page);
      await go(page, 6);
      let s = await is(page);
      assert.deepEqual([s.state, s.kind, s.keys, s.video.paused, s.video.seen], ["asked", "heard", ["Play"], true, false], "it never starts by itself");
      await press(page, ".rd.cur [data-act=part]");
      s = await is(page);
      assert.deepEqual([s.keys, s.snd, s.step], [["Pause"], "playing", 0]);
      await waitFor(page, (x) => x.video.at > 1.3, "it plays");
      s = await is(page);
      assert.deepEqual([s.video.in, s.video.seen, s.video.muted], ["card", false, false]);
      await waitFor(page, (x) => x.snd === "ended", "to the end of its part");
      s = await is(page);
      assert.deepEqual([s.keys, s.video.paused], [["Play again"], true]);
      assert.ok(s.video.at >= 1.9 && s.video.at < 2.5, "at " + s.video.at);
      await press(page, "[data-pick=crane]");
      s = await is(page);
      assert.deepEqual([s.step, s.state, s.keys, s.snd], [1, "told", ["Pause"], "playing"]);
      await waitFor(page, (x) => x.video.in === "vp" && x.video.seen, "the answer is seen");
      s = await is(page);
      assert.ok(s.video.at >= 0.9 && s.video.at < 2.4, "never a picture from outside its part: " + s.video.at);
      await waitFor(page, (x) => x.snd === "ended", "to its end");
      assert.deepEqual((await is(page)).keys, ["Watch again"]);
      // The second: another part for the answer.
      await tap(page);
      await press(page, ".rd.cur [data-act=part]");
      await waitFor(page, (x) => x.video.at > 4.2 && x.video.at < 5.3, "its own part");
      assert.equal((await is(page)).video.seen, false);
      await press(page, ".rd.cur [data-act=part]");
      s = await is(page);
      assert.deepEqual([s.video.paused, s.keys, s.snd, s.step], [true, ["Play again"], "ended", 2], "held by its button, and that is no tap");
      await press(page, "[data-pick=hat]");
      await waitFor(page, (x) => x.video.seen && x.video.at >= 6.4 && x.video.at < 7.8, "the other part");
      await tap(page);
      s = await is(page);
      assert.deepEqual([s.step, s.video.paused], [4, true], "going on stops it");
      await tap(page);
      await pass(page, 1000);
      assert.deepEqual([(await is(page)).name, (await is(page)).video], ["list", null], "and it is gone with its card");
      assert.equal(w.log.filter((r) => r.action === "wrappedHave").length, 0);
    },
  },
  {
    name: "the video still on its way: Play waits for it, tapping goes on without it; one that will not come says Try again, and then it does",
    timeout: 50000, // videos in real time, or two phones: the 30 s are tight on a slow Mac (as in wrapped.e2e.cjs)
    async run({ page }) {
      const fixture = load({ change: withPlay() });
      const id = fixture.pack.cards[6].clip.id;
      let open;
      const held = new Promise((resolve) => (open = resolve));
      const its = ({ args }) => ((args && args.want) || []).some(([x]) => x === id);
      const { w } = await toCards(page, { fixture, byHand: true, gate: (r) => (its(r) ? held : undefined) });
      const key = () => cards(page, (root) => { const b = root.querySelector(".rd.cur [data-act=part]"); return [b.textContent, b.disabled]; });
      await go(page, 6);
      assert.deepEqual([await key(), (await is(page)).video], [["Play", true], null]);
      await press(page, "[data-pick=crane]");
      let s = await is(page);
      assert.deepEqual([s.step, s.state, s.video], [1, "told", null], "the answer in words, with its still");
      open("server");
      w.gate = (r) => (its(r) ? "server" : undefined);
      await until(async () => { await page.clock.runFor(1000); return (await key())[0] === "Try again"; }, "it says so", 15000);
      assert.equal((await key())[1], false);
      w.gate = null;
      await press(page, ".rd.cur [data-act=part]");
      await until(async () => { await page.clock.runFor(100); const k = await key(); return k[0] === "Play" && !k[1]; }, "it is here", 15000);
      s = await is(page);
      assert.deepEqual([s.step, s.video.paused], [1, true], "and still only a tap starts it");
      await press(page, ".rd.cur [data-act=part]");
      await waitFor(page, (x) => x.video.seen, "it plays");
    },
  },
  {
    name: "a video the browser will not play: its still stays, with a Play that tries again; tapping on goes on",
    timeout: 50000, // videos in real time, or two phones: the 30 s are tight on a slow Mac (as in wrapped.e2e.cjs)
    async run({ page }) {
      await toCards(page, { before: () => {
        const play = HTMLMediaElement.prototype.play;
        globalThis.__refuse = false;
        HTMLMediaElement.prototype.play = function () {
          const no = () => new DOMException("no", "NotAllowedError");
          if (globalThis.__refuse === "late") return new Promise((_, reject) => setTimeout(() => reject(no()), 60));
          return globalThis.__refuse ? Promise.reject(no()) : play.call(this);
        };
      } });
      await telling(page, async () => {
        await go(page, 6);
        await page.evaluate(() => { globalThis.__refuse = true; });
        await press(page, "[data-pick=kite]");
        await waitFor(page, (x) => x.snd === "ended", "it was refused");
        let s = await is(page);
        assert.deepEqual([s.step, s.keys, s.video.seen, s.picked], [1, ["Play"], false, "kite"]);
        await page.evaluate(() => { globalThis.__refuse = false; });
        await press(page, ".rd.cur [data-act=part]");
        await waitFor(page, (x) => x.video.seen, "it plays now");
        assert.deepEqual((await is(page)).keys, ["Pause"]);
        await tap(page);
        s = await is(page);
        assert.deepEqual([s.step, s.state, s.keys], [2, "asked", ["Play"]]);
        // Refused a moment later, right after another part was stopped: the word of that one's end is not the answer's.
        await press(page, ".rd.cur [data-act=part]");
        await waitFor(page, (x) => x.video.at > 4.2, "the question is heard");
        await page.evaluate(() => { globalThis.__refuse = "late"; });
        await cards(page, (root) => { root.querySelector("video").addEventListener("pause", () => { globalThis.__paused = true; }); });
        await press(page, "[data-pick=hat]");
        await until(() => page.evaluate(() => globalThis.__paused === true), "the word of its end is there, before the refusal (the page's clock stands still)");
        await waitFor(page, (x) => x.snd === "ended", "it was refused");
        assert.deepEqual([(await is(page)).step, (await is(page)).keys], [3, ["Play"]]);
      });
    },
  },
  {
    name: "a video that says it plays and does not move: after a while its still and Play are back, and the next tap plays it",
    timeout: 50000, // videos in real time, or two phones: the 30 s are tight on a slow Mac (as in wrapped.e2e.cjs)
    async run({ page }) {
      await toCards(page, { before: () => {
        const play = HTMLMediaElement.prototype.play;
        globalThis.__stuck = false;
        HTMLMediaElement.prototype.play = function () {
          return globalThis.__stuck ? new Promise(() => {}) : play.call(this);
        };
      } });
      await telling(page, async () => {
        await go(page, 6);
        for (const [tap, step] of [[".rd.cur [data-act=part]", 0], ["[data-pick=crane]", 1]]) {
          await page.evaluate(() => { globalThis.__stuck = true; });
          await press(page, tap);
          await pass(page, 11000);
          assert.deepEqual([(await is(page)).keys, (await is(page)).step], [["Pause"], step], "before it has moved at all it is given a while");
          await pass(page, 2000);
          const s = await is(page);
          assert.deepEqual([s.keys, s.step, s.snd, s.video], [["Play"], step, "ended", null], "then its still, and Play");
          await page.evaluate(() => { globalThis.__stuck = false; });
          await press(page, ".rd.cur [data-act=part]");
          await waitFor(page, (x) => x.video && x.video.at > 1.3 && x.video.seen === (step === 1), "it plays now");
          // Once it has moved, less: from here on it says it plays and stands where it is.
          await cards(page, (root) => {
            const v = root.querySelector("video");
            const at = v.currentTime;
            Object.defineProperty(v, "currentTime", { configurable: true, get: () => at, set() {} });
          });
          await pass(page, 5000);
          assert.deepEqual((await is(page)).keys, ["Pause"]);
          await pass(page, 2000);
          assert.deepEqual([(await is(page)).keys, (await is(page)).video], [["Play"], null]);
          await press(page, ".rd.cur [data-act=part]");
          await waitFor(page, (x) => x.video && x.video.at > 1.3, "and once more");
        }
      });
    },
  },
  {
    name: "the app put aside while a part plays: it stops, and does not begin again by itself",
    async run({ page }) {
      await toCards(page);
      await go(page, 6);
      await press(page, ".rd.cur [data-act=part]");
      await waitFor(page, (x) => x.video.at > 1.1, "it plays");
      const aside = (hidden) => page.evaluate((hidden) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
        Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
      await aside(true);
      assert.deepEqual([(await is(page)).video.paused, (await is(page)).snd], [true, "ended"]);
      await aside(false);
      await pass(page, 1000);
      assert.deepEqual([(await is(page)).video.paused, (await is(page)).keys, (await is(page)).step], [true, ["Play again"], 0]);
    },
  },
  {
    name: "a look-only link without that video: the questions with their words and stills, and no button; with it, as everyone",
    timeout: 50000, // videos in real time, or two phones: the 30 s are tight on a slow Mac (as in wrapped.e2e.cjs)
    async run({ page, newPhone }) {
      for (const [p, viewer] of [[page, false], [await newPhone(), true]]) {
        const { w } = await toCards(p, { viewer: "Nana", fixture: load({ change: withPlay({ viewer }) }) });
        const id = w.live.pack.cards[6].clip.id;
        assert.equal(w.log.some((r) => ((r.args && r.args.want) || []).some(([x]) => x === id)), viewer, "asked for only if it may have it");
        await go(p, 6);
        assert.deepEqual([(await is(p)).keys, !!(await is(p)).video], viewer ? [["Play"], true] : [[], false]);
        await press(p, "[data-pick=crane]");
        const s = await is(p);
        assert.deepEqual([s.step, s.state, s.right], [1, "told", "crane"]);
        assert.equal(await cards(p, (root) => root.querySelector(".rd.cur .vp img").getClientRects().length), 1);
      }
    },
  },
  {
    name: "the list: a tap on a row marks it and nothing else, by key too; the last step is there only for who marked one",
    async run({ page }) {
      await toCards(page);
      await go(page, 7);
      const rows = () => cards(page, (root) => [...root.querySelectorAll(".card.on [data-mark]")].map((n) => [n.getAttribute("aria-label"), n.getAttribute("aria-pressed"), n.parentNode.className]));
      assert.deepEqual(await rows(), [["A boat", "false", ""], ["A hat", "false", ""], ["A frog", "false", ""]]);
      await press(page, "li:nth-child(2) button");
      assert.deepEqual((await rows())[1], ["A hat", "true", "marked"]);
      let s = await is(page);
      assert.deepEqual([s.step, s.state], [0, "used"]);
      await cards(page, (root) => root.querySelector(".card.on [data-mark]").focus());
      await page.keyboard.press("Enter");
      assert.equal((await rows())[0][1], "true");
      assert.equal(await cards(page, (root) => root.querySelector("[data-marked-count]").textContent), "2");
      await tap(page);
      await tap(page);
      s = await is(page);
      assert.deepEqual([s.name, s.step, s.bar], ["list", 2, 100], "its last step");
      // Unmarked again, all of them: it is not there any more.
      await go(page, 7);
      await press(page, "li:nth-child(1) button");
      await press(page, "li:nth-child(2) button");
      await go(page, 7, 1);
      assert.equal((await is(page)).bar, 100);
      await tap(page);
      await pass(page, 1000);
      assert.equal((await is(page)).name, "closer");
    },
  },
  {
    name: "nothing of what was done is kept: not on the phone, not at the backend, and closed and opened again it is all as new",
    async run({ page }) {
      const { w } = await toCards(page);
      await go(page, 5);
      const stored = () => page.evaluate(async () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, (await indexedDB.databases()).map((d) => d.name).sort(), (await caches.keys()).sort()]));
      const [before, asked] = [await stored(), w.log.length];
      await press(page, "[data-pick=crane]");
      await go(page, 4, 1);
      await ways.mouse(page, await across(page, "[data-guess]", 0.2, 0.6));
      await pass(page, 400);
      await go(page, 7);
      await press(page, "li:nth-child(1) button");
      assert.deepEqual([await stored(), w.log.length], [before, asked]);
      await go(page, 8);
      await press(page, "[data-act=again]");
      await until(async () => { await page.clock.runFor(100); return page.evaluate(() => !!document.querySelector("#wrapSkip") && document.querySelector("#wrapSkip").getClientRects().length > 0); }, "from the start");
    },
  },
  {
    name: "a card that stays is right after the first of the people's, whoever that is",
    timeout: 50000, // videos in real time, or two phones: the 30 s are tight on a slow Mac (as in wrapped.e2e.cjs)
    async run({ page, newPhone }) {
      for (const [p, own, first] of [[page, "Mika", "Mika"], [await newPhone(), "Aron", "Aron"]]) {
        const { w } = await toCards(p, { own, fixture: load({ change: withStay() }) });
        const list = w.live.pack.cards;
        const mine = "c0" + (list.findIndex((c) => c.who === first) + 1);
        await go(p, 2);
        assert.equal((await is(p)).name, "stayer", own + ", whose own is " + mine);
        await go(p, 1);
        assert.notEqual((await is(p)).name, "stayer");
      }
    },
  },
];
