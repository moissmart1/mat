// The optional section looks in the app as its page does by itself: the
// fixture page (tests/fixtures/wrapped/page/, invented) opened alone, and the
// same page packed by the tool and shown by the app, every card and step, less
// motion on. scripts/wrapped-compare.mjs does the comparing, as the tool's
// `compare` does with the real thing.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { ORIGIN } = require("./helpers.cjs");
const { packFolder, walkCards } = require("../../scripts/wrapped.mjs");
const { packPage } = require("../../scripts/wrapped-lib.mjs");
const { compareStates, openCards } = require("../../scripts/wrapped-compare.mjs");
const { asking, playing } = require("../fixtures/wrapped/page/more.cjs");

const DIR = path.join(__dirname, "..", "fixtures", "wrapped");
const PAGE = path.join(DIR, "page");
const media = { video: { bytes: fs.readFileSync(path.join(DIR, "v.mp4")), secs: 2, w: 180, h: 320 }, poster: { w: 90, h: 120, bytes: fs.readFileSync(path.join(DIR, "ochre.jpg")) } };

module.exports = [
  { width: 390, height: 844 },
  { width: 360, height: 640 },
].map((viewport) => ({
  name: "every card and step at " + viewport.width + " by " + viewport.height + ": the same boxes, fonts and colours as the page by itself",
  viewport,
  async run({ page, newPhone }) {
    const alone = await newPhone();
    const made = packFolder(PAGE, await alone.evaluate(walkCards, fs.readFileSync(path.join(PAGE, "index.html"), "utf8")), media);
    for (const p of [page, alone]) await p.emulateMedia({ reducedMotion: "reduce" });
    await alone.goto(ORIGIN + "/tests/fixtures/wrapped/page/index.html");
    await openCards(page, made);
    assert.deepEqual(await compareStates(alone, page), { total: 10, differ: [] });
    // And it does see a difference: a line one pixel larger, on the three cards that have it.
    await alone.addStyleTag({ content: ".fact{font-size:17px !important}" });
    const { differ } = await compareStates(alone, page);
    assert.deepEqual(differ.map((line) => line.split(": element")[0]), ["c01 step 0", "c01 step 1", "c03 step 0", "c05 step 0", "c05 step 1"]);
  },
})).concat({
  name: "the same with a video of its own on one card, before it plays",
  async run({ page, newPhone }) {
    const alone = await newPhone();
    const html = fs.readFileSync(path.join(PAGE, "index.html"), "utf8")
      .replace("</style>", ".wv-slot{position:relative}\n</style>")
      .replace('<figure class="ph">', '<figure class="ph wv-slot">')
      .replace("</figure>", '</figure><p class="wv-time fact">0:03, with sound</p><div class="row"><button type="button" data-act="clip">Play</button></div>');
    const sidecar = JSON.parse(fs.readFileSync(path.join(PAGE, "pack.json"), "utf8"));
    sidecar.cards.c04.clip = "clip.mp4";
    const made = packPage({
      ...(await alone.evaluate(walkCards, html)), ...media, sidecar,
      clips: { c04: { bytes: fs.readFileSync(path.join(DIR, "clip.mp4")), secs: 3.2, w: 180, h: 320 } },
      readPicture: (name) => fs.readFileSync(path.join(PAGE, "p", name + ".jpg")),
      readFont: (src) => fs.readFileSync(path.join(PAGE, src)),
    });
    for (const p of [page, alone]) await p.emulateMedia({ reducedMotion: "reduce" });
    const address = ORIGIN + "/tests/fixtures/wrapped/page/index.html";
    await alone.route(address, (route) => route.fulfill({ status: 200, contentType: "text/html", body: html }));
    await alone.goto(address);
    await openCards(page, made);
    assert.deepEqual(await compareStates(alone, page), { total: 10, differ: [] });
    assert.deepEqual(await page.evaluate(() => { globalThis.__matTest.wrapped.go(3); return globalThis.__matTest.wrapped.clip(); }), { state: "before", video: false });
  },
}, {
  name: "the same with a question that has a Reveal button, open and answered",
  async run({ page, newPhone }) {
    const alone = await newPhone();
    await openBoth(page, alone, asking);
    assert.deepEqual(await compareStates(alone, page), { total: 10, differ: [] });
    const shown = await page.evaluate(() => [0, 1].map((step) => {
      globalThis.__matTest.wrapped.go(4, step);
      const card = document.getElementById("wrapCards").shadowRoot.querySelector(".card.on");
      const all = [...card.querySelectorAll("[data-act=reveal]")];
      return [all.length, all.filter((b) => b.getClientRects().length).length, card.querySelectorAll(".nudge").length];
    }));
    assert.deepEqual(shown, [[1, 1, 0], [1, 0, 0]], "it is in the card, there while it asks, and never flashes on the way to a step");
  },
}, {
  name: "the same with music, Mute in the bar and words that come one after the other",
  async run({ page, newPhone }) {
    const alone = await newPhone();
    const { pack } = await openBoth(page, alone, playing);
    assert.deepEqual(pack.fonts.map((f) => f.family), ["Ferry Dot", "wr-music"]);
    assert.deepEqual(await compareStates(alone, page), { total: 10, differ: [] });
    const bar = (on, root) => on.evaluate((root) => {
      const at = root ? document.querySelector(root).shadowRoot : document;
      return [...at.querySelectorAll(".top button")].map((b) => { const r = b.getBoundingClientRect(); return [b.getAttribute("aria-label"), Math.round(r.left), Math.round(r.top), Math.round(r.width)].join(); });
    }, root);
    const own = await bar(alone, "");
    assert.deepEqual([own.length, await bar(page, "#wrapCards")], [2, own]);
  },
});

// The fixture page with more on it (tests/fixtures/wrapped/page/more.cjs), alone and packed in the app -> the pack.
async function openBoth(page, alone, more) {
  const html = more(fs.readFileSync(path.join(PAGE, "index.html"), "utf8"));
  const made = packFolder(PAGE, await alone.evaluate(walkCards, html), media);
  for (const p of [page, alone]) await p.emulateMedia({ reducedMotion: "reduce" });
  const address = ORIGIN + "/tests/fixtures/wrapped/page/index.html";
  await alone.route(address, (route) => route.fulfill({ status: 200, contentType: "text/html", body: html }));
  await alone.goto(address);
  await openCards(page, made);
  return made;
}
