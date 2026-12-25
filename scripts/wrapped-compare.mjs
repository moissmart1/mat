// Whether the optional section looks in the app as its page does by itself
// (scripts/wrapped.mjs compare, tests/e2e/wrappedpage.e2e.cjs): both are taken
// through every card and step with less motion on, and every element's place,
// size, font and colours are compared.
//
// Known and left out of it: the page's link to every day (the app has none),
// and how a card's own video looks while it plays: each card is measured before Play, and the player of one that is
// played in parts is left out (it stands over its still).
// It says card ids, steps and what kind of thing differs, never a word of the
// content.

import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { Stop, packVersion } from "./wrapped-lib.mjs";

const NEAR = 0.5; // px
const SIZES = [[360, 640], [390, 844], [430, 932]];

// Run in the browser: goes to one state and says what is there, in document order.
export async function stateAt({ i, step, inApp }) {
  const root = inApp ? document.getElementById("wrapCards").shadowRoot : document;
  const engine = inApp ? globalThis.__matTest.wrapped : globalThis.__w;
  engine.go(i, step);
  const stage = root.querySelector(".stage");
  const card = stage.querySelector(".card.on");
  if (!card) return null;
  if (inApp && card.querySelector(".wv-slot video")) throw new Error("a card's own video is in the page before Play");
  await Promise.all([...card.querySelectorAll("img")].map((img) => img.decode().catch(() => {})));
  await document.fonts.ready;
  // What moves is put where it ends; what never ends, at its start.
  for (const a of document.getAnimations()) {
    try {
      a.finish();
    } catch {
      a.pause();
      a.currentTime = 0;
    }
  }
  const from = stage.getBoundingClientRect();
  const nodes = [stage, ...stage.querySelectorAll(".top, .segs, .segs i, .segs b, .x"), card, ...card.querySelectorAll("*:not(video)")];
  const { at, step: is } = engine.state();
  return {
    at, step: is,
    nodes: nodes.map((n) => {
      const r = n.getBoundingClientRect();
      const s = getComputedStyle(n);
      return { tag: n.localName, box: r.width || r.height ? [r.left - from.left, r.top - from.top, r.width, r.height] : [0, 0, 0, 0], look: r.width || r.height ? [s.fontFamily, s.fontSize, s.color, s.backgroundColor] : [] }; // one that is not drawn has no look: WebKit leaves what it says there as it was
    }),
  };
}

// What differs between two states, or "": the first thing, by its place in the card.
export function differenceOf(a, b) {
  if (!a || !b) return "it is not there";
  if (a.at !== b.at || a.step !== b.step) return "the step";
  if (a.nodes.length !== b.nodes.length) return "the number of elements: " + a.nodes.length + " and " + b.nodes.length;
  for (const [k, n] of a.nodes.entries()) {
    const m = b.nodes[k];
    if (n.tag !== m.tag) return "element " + k + ": its kind";
    const side = n.box.findIndex((v, j) => !(Math.abs(v - m.box[j]) <= NEAR));
    if (side !== -1) return "element " + k + ": " + ["left", "top", "width", "height"][side] + " " + n.box[side].toFixed(1) + " and " + m.box[side].toFixed(1);
    const look = n.look.findIndex((v, j) => v !== m.look[j]);
    if (look !== -1) return "element " + k + ": " + ["font", "font size", "colour", "background"][look];
  }
  return "";
}

// alone: the page by itself; app: the app with the cards on. each(id, step)
// runs with both at that state -> { total, differ: ["c01 step 0: why"] }.
export async function compareStates(alone, app, each = async () => {}) {
  const cards = await alone.evaluate(() => {
    document.querySelectorAll("#every").forEach((n) => n.remove());
    return [...document.querySelectorAll(".stage > section.card")].map((c) => Number(c.dataset.steps || 0));
  });
  const differ = [];
  let total = 0;
  for (const [i, steps] of cards.entries()) {
    const id = "c" + String(i + 1).padStart(2, "0");
    for (let step = 0; step <= steps; step++) {
      total++;
      const why = differenceOf(await alone.evaluate(stateAt, { i, step, inApp: false }), await app.evaluate(stateAt, { i, step, inApp: true }));
      if (why) differ.push(id + " step " + step + ": " + why);
      await each(id, step);
    }
  }
  return { total, differ };
}

// The pack as compare shows it: every card, in the page's own order, nobody's own.
export function forAll(pack) {
  const all = { ...pack, cards: pack.cards.map((c) => ({ ...c, viewer: true, who: "" })) };
  return { ...all, v: packVersion(all) };
}

// A pack on the backend in memory, opened in the app on `page`, its cards on.
export async function openCards(page, { pack, assets }) {
  const require = createRequire(import.meta.url);
  const { NOON12, WITH_PLAN, makeBackend, open, until } = require("../tests/e2e/helpers.cjs");
  const { desk } = require("../tests/fixtures/wrapped/fixture.cjs");
  const backend = makeBackend({ ...WITH_PLAN, wrapped: {} }, { now: NOON12 });
  await desk(backend, null, { to: "owner" }).publish({ pack: forAll(pack), assets: Object.fromEntries(assets) });
  await open(page, { backend, own: "Mika" });
  const soon = (check, message) => until(async () => {
    await page.clock.runFor(100);
    return page.evaluate(check);
  }, message, 60000);
  await soon(() => !document.getElementById("wrapped").hidden, "it opens");
  await page.click("#wrapSkip");
  await soon(() => { const at = document.getElementById("wrapCards"); return !!at && !at.closest("[hidden]"); }, "the cards are on");
  await soon(() => globalThis.__matTest.wrapped.clips(), "every card's own video is here");
}

// The command: a page's folder against a pack, in Chrome and in WebKit, at three sizes.
export async function compareFolders(pageDir, made, out, log) {
  const { startServer } = await import("./serve.mjs");
  const [app, page] = [await startServer(0), await startServer(0, pageDir)];
  process.env.MAT_PORT = String(app.address().port); // read by tests/e2e/helpers.cjs when it is first loaded
  const { chromium, webkit } = await import("playwright-core");
  mkdirSync(out, { recursive: true, mode: 0o700 });
  let wrong = 0;
  try {
    for (const [engine, launch] of [["chrome", () => chromium.launch({ channel: "chrome" })], ["webkit", () => webkit.launch()]]) {
      const browser = await launch().catch(() => {
        throw new Stop(engine + " could not be started here, so nothing was compared in it.");
      });
      try {
        for (const [width, height] of SIZES) {
          const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block", timezoneId: "Asia/Tokyo", reducedMotion: "reduce" });
          await context.route(/^(?!http:\/\/localhost:|blob:|data:)/, (route) => route.fulfill({ status: 200, body: "" }));
          const [alone, inApp, both] = [await context.newPage(), await context.newPage(), await context.newPage()];
          await alone.goto("http://localhost:" + page.address().port + "/index.html");
          await openCards(inApp, made);
          const name = engine + " " + width + "x" + height;
          const { total, differ } = await compareStates(alone, inApp, async (id, step) => {
            const [a, b] = [await alone.screenshot(), await inApp.screenshot()].map((buf) => "data:image/png;base64," + buf.toString("base64"));
            await both.setViewportSize({ width: 2 * width + 10, height });
            await both.setContent('<meta name="viewport" content="width=device-width"><body style="margin:0;display:flex;gap:10px;background:#888">' + [a, b].map((src) => '<img style="flex:none" width="' + width + '" src="' + src + '">').join(""));
            writeFileSync(join(out, name.replace(" ", "-") + "-" + id + "-" + step + ".png"), await both.screenshot(), { mode: 0o600 });
          });
          wrong += differ.length;
          log(name + ": " + (total - differ.length) + " of " + total + " equal");
          for (const line of differ) log("  " + line);
          await context.close();
        }
      } finally {
        await browser.close();
      }
    }
  } finally {
    app.close();
    page.close();
  }
  log("pictures, the page on the left and the app on the right: " + out);
  if (wrong) throw new Stop(wrong + (wrong === 1 ? " state differs." : " states differ."));
}
