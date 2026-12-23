// The settled seal (effect 1A, Mo 2026-12-06, then mock-up 2B): when the
// last open payment is stamped, 900 ms later a 精算済 seal as wide as the
// receipt comes down across the payments (a thud 330 ms after it starts), the
// paper dips, the ink spreads and the receipt tears off the head; 3700 ms
// after the seal started the slip folds to one filed line with two binder
// holes and the square seal on the head. Open shows the payments again; Undo
// brings the slip back as it was. It plays once, only on the phone where the
// slip became settled on screen. Reduced motion: no seal coming down, no tear,
// no fold, simply filed. The seal's thud is the stamp's own sound, under its
// own setting.

const assert = require("node:assert/strict");
const fs = require("fs");
const { SEED, NOON12, open, advance, until, text, expectText, visible } = require("./helpers.cjs");

const SHOTS = require("./shots.cjs")("money-trio");
const shot = async (page, name) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: SHOTS + "/" + name + ".png" });
};

// The seed's open transfers (Simplify on): Tess → Mika C$1,121.35, Aron → Mika C$221.73.
// TESS already stamped leaves Aron's as the last one open.
const pay = (n, from, cad, at) => ({ id: "sealpay" + n + "aaaa", from, to: "Mika", cad, seed: 300 + n, rot: 3, stampedBy: "Mika", stampedAt: at, removed: false });
const TESS = pay(1, "Tess", 1121.35, "2037-12-11T03:00:00.000Z");
const ARON = pay(2, "Aron", 221.73, "2037-12-12T03:00:00.000Z");
const LAST_OPEN = { ...SEED, payments: [TESS] };
const SETTLED = { ...SEED, payments: [TESS, ARON] };
const SPOT = '#slip button.spot[data-key="Aron>Mika"]';

async function countThuds(page) {
  await page.addInitScript(() => {
    globalThis.__thuds = 0;
    const AC = globalThis.AudioContext;
    if (!AC) return;
    const make = AC.prototype.createOscillator;
    AC.prototype.createOscillator = function () {
      globalThis.__thuds++;
      return make.call(this);
    };
  });
}
const thuds = (page) => page.evaluate(() => globalThis.__thuds);

async function ready(page, opts = {}) {
  const backend = await open(page, { seed: LAST_OPEN, nowMs: NOON12, ...opts });
  await until(() => page.evaluate(() => document.querySelectorAll("#slip .s-row").length > 0), "the slip draws");
  return backend;
}

async function stampLast(page) {
  await page.click(SPOT);
  await until(() => page.evaluate(() => !!document.querySelector("#slip .spot.is-armed")), "armed");
  await page.click(SPOT);
  await until(() => page.evaluate(() => document.querySelectorAll("#slip .s-row.is-open").length === 0), "nothing left open");
  // The seal waits until the stamp is saved: one that is not can still be withdrawn (#164).
  await page.evaluate(() => globalThis.__matTest.store.idle());
}

// js/views/slip.js: the last stamp -> the big seal starts (SEAL_MS), the seal
// hits the paper (IMPACT_MS after it starts), the slip is filed (FILE_MS after it starts).
const SEAL_MS = 900;
const IMPACT_MS = 330;
const FILE_MS = 3700;

const state = (page) =>
  page.evaluate(() => {
    const slip = document.getElementById("slip");
    const seal = document.getElementById("seal");
    const big = document.getElementById("bigSeal");
    const inner = slip.querySelector(".fold > div");
    return {
      filed: slip.classList.contains("is-filed"),
      seal: seal ? [...seal.classList].filter((c) => c !== "big" && c !== "boxs").sort().join(" ") || "on" : null,
      fold: !!inner,
      inert: inner ? inner.inert : null,
      foldHeight: inner ? Math.round(inner.getBoundingClientRect().height) : null,
      open: slip.querySelectorAll(".s-row.is-open").length,
      paid: slip.querySelectorAll(".s-row.is-paid").length,
      big: big ? [...big.classList].filter((c) => c !== "big" && c !== "full").sort().join(" ") : null,
      tear: slip.querySelectorAll(".tp").length,
      gone: slip.classList.contains("is-gone"),
    };
  });
const foldShut = (page) => until(async () => (await state(page)).foldHeight === 0, "the slip folds shut");
// The plain open slip: Aron's transfer open, Tess's stamped, nothing of the seal.
const PLAIN = { filed: false, seal: null, fold: false, inert: null, foldHeight: null, open: 1, paid: 1, big: null, tear: 0, gone: false };
const sealStarts = async (page, backend) => {
  await advance(page, backend, SEAL_MS);
  await until(async () => (await state(page)).tear === 2, "the big seal starts down");
};
// The moment's CSS animations all start on the draw where the seal starts:
// held at `ms` after it, so a look or a picture sees one exact frame.
const MOMENT = ["press", "recoil", "tpull", "ttear", "tfree", "bigsh", "bigshoff", "bigdown", "bigdry", "bigbleed", "bigline", "bigink"];
const frame = (page, ms) =>
  page.evaluate(
    ([ms, names]) => {
      for (const a of document.getElementById("slip").getAnimations({ subtree: true })) {
        if (!names.includes(a.animationName)) continue;
        a.pause();
        a.currentTime = ms;
      }
    },
    [ms, MOMENT]
  );
const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
// Where the head's title and the first row are on the screen.
const places = (page) =>
  page.evaluate(() =>
    ["#slip .cf-t b", "#slip .cf-cols", "#slip .s-row"].map((sel) => {
      const b = document.querySelector(sel).getBoundingClientRect();
      return [b.left, b.top, b.width, b.height];
    })
  );

async function filedFits(page) {
  const fit = await page.evaluate(() => {
    const slip = document.getElementById("slip").getBoundingClientRect();
    const seal = document.getElementById("seal").getBoundingClientRect();
    // The title's own letters, not its block (a block runs the slip's width).
    const range = document.createRange();
    range.selectNodeContents(document.querySelector("#slip .cf-t b, #slip .slip-t b"));
    const title = range.getBoundingClientRect();
    const btn = document.getElementById("unfile").getBoundingClientRect();
    return {
      sideways: document.documentElement.scrollWidth > innerWidth,
      sealInside: seal.left >= slip.left - 8 && seal.right <= slip.right + 8,
      titleClear: title.right <= seal.left + 4 || title.bottom <= seal.top,
      titleOneLine: title.height < 40,
      btnInside: btn.right <= slip.right && btn.left >= slip.left,
    };
  });
  assert.deepEqual(fit, { sideways: false, sealInside: true, titleClear: true, titleOneLine: true, btnInside: true });
}

function sizeCase(size, mobile, tag) {
  return {
    name: tag + ": the big seal and the tear stay on the screen, and the filed slip fits, with no sideways scroll",
    viewport: size,
    ...(mobile ? {} : { mobile: false }),
    async run({ page }) {
      const backend = await ready(page);
      await shot(page, "1A-" + tag + "-last-open");
      await stampLast(page);
      await sealStarts(page, backend);
      await page.evaluate(() => document.getElementById("slip").scrollIntoView({ block: "center" }));
      await frame(page, 500);
      assert.ok(await noSideways(page), "no sideways scroll at impact");
      await shot(page, "1A-" + tag + "-impact");
      await frame(page, 2000);
      await shot(page, "1A-" + tag + "-inked");
      await frame(page, 3205);
      assert.ok(await noSideways(page), "no sideways scroll at the end of the tear");
      await frame(page, 3300);
      await shot(page, "1A-" + tag + "-torn");
      await advance(page, backend, FILE_MS);
      await until(async () => (await state(page)).filed, "filed");
      await foldShut(page);
      await page.evaluate(() => document.getElementById("slip").scrollIntoView({ block: "center" }));
      await page.waitForTimeout(250);
      await shot(page, "1A-" + tag + "-filed");
      await filedFits(page);
      await page.click("#unfile");
      await until(async () => !(await state(page)).filed, "opened");
      await page.waitForTimeout(500);
      await shot(page, "1A-" + tag + "-opened");
    },
  };
}

module.exports = [
  {
    name: "the last stamp: 900 ms later the big seal comes down with a thud, the receipt tears off, then the slip is filed to one line",
    async run({ page }) {
      await countThuds(page);
      const backend = await ready(page);
      assert.deepEqual(await state(page), PLAIN);
      await stampLast(page);
      assert.equal(await thuds(page), 1, "the stamp's thud");
      // The stamp lands first; nothing of the seal yet.
      assert.deepEqual({ ...(await state(page)), paid: 0 }, { ...PLAIN, open: 0, paid: 0 });
      await advance(page, backend, SEAL_MS - 10);
      assert.equal((await state(page)).big, null, "not before 900 ms");
      await advance(page, backend, 10);
      await until(async () => (await state(page)).big !== null, "the big seal starts down");
      const down = await state(page);
      assert.equal(down.big, "land");
      assert.equal(down.tear, 2, "the slip in two pieces");
      assert.equal(down.filed, false);
      assert.equal(await thuds(page), 1, "no thud until it hits the paper");
      assert.equal(await page.evaluate(() => document.querySelector("#slip .tp.bot").inert), true, "nothing on the receipt can be tapped");
      const svg = await page.evaluate(() => document.getElementById("bigSeal").innerHTML);
      assert.ok(svg.includes("精算済") && svg.includes("SETTLED 2037.12.12"), "精算済 and today's date");
      await advance(page, backend, IMPACT_MS);
      assert.equal(await thuds(page), 2, "the seal thuds as it hits, with the stamp's sound");
      // Filed 3700 ms after the seal started: the receipt has gone, the fold closes.
      await advance(page, backend, FILE_MS - IMPACT_MS);
      await until(async () => (await state(page)).filed, "filed");
      await foldShut(page);
      const filed = await state(page);
      assert.deepEqual({ big: filed.big, tear: filed.tear, gone: filed.gone, seal: filed.seal }, { big: null, tear: 0, gone: true, seal: "in" });
      assert.equal(filed.inert, true, "the folded payments cannot be reached");
      assert.ok(await visible(page, "#unfile"));
      await expectText(page, "#slip .stub b", "Settled Sat Dec 12");
      await expectText(page, "#slip .stub > span", "Settled Sat Dec 122 payments, C$1,343.08 in all");
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#slip .holes")).display), "flex");
      await expectText(page, "#say", "You’re square.");
      await advance(page, backend, 5000);
      assert.equal(await thuds(page), 2, "two thuds in all");
    },
  },
  {
    name: "a redraw mid-moment (a sync) draws the seal's end state and never plays it again",
    async run({ page }) {
      await countThuds(page);
      const backend = await ready(page);
      await stampLast(page);
      await sealStarts(page, backend);
      assert.equal((await state(page)).big, "land");
      // A load brings a change the slip shows (the rate's source): the slip is drawn again.
      backend.fake.setRate(111, "fallback");
      await page.evaluate(() => globalThis.__matTest.store.refresh());
      await until(async () => (await state(page)).big === "set", "drawn again, at its end state");
      const s = await state(page);
      assert.equal(s.tear, 2);
      assert.equal(await page.evaluate(() => document.getElementById("slip").classList.contains("is-press")), false, "the paper is not pressed again");
      await advance(page, backend, FILE_MS);
      await until(async () => (await state(page)).filed, "filed");
      assert.equal(await thuds(page), 2, "still two thuds");
      assert.equal((await state(page)).big, null);
    },
  },
  {
    name: "Open after filing shows the payments, without the big seal",
    async run({ page }) {
      const backend = await ready(page);
      await stampLast(page);
      await sealStarts(page, backend);
      await advance(page, backend, FILE_MS);
      await until(async () => (await state(page)).filed, "filed");
      await foldShut(page);
      await page.click("#unfile");
      await until(async () => !(await state(page)).filed, "Open unfolds it");
      await until(async () => (await state(page)).foldHeight > 100, "the payments show again");
      const s = await state(page);
      assert.deepEqual({ inert: s.inert, gone: s.gone, big: s.big, paid: s.paid }, { inert: false, gone: false, big: null, paid: 2 });
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#slip .fold > div")).visibility), "visible");
      assert.equal(await visible(page, "#unfile"), false);
      assert.ok(await visible(page, "#seal"), "the square seal stays on the head");
    },
  },
  {
    name: "Undo after filing takes the stamp off and the slip comes back as it was",
    async run({ page }) {
      const backend = await ready(page);
      await stampLast(page);
      await sealStarts(page, backend);
      await advance(page, backend, FILE_MS);
      await until(async () => (await state(page)).filed, "filed");
      await expectText(page, "#ubarT", "Stamped C$221.73 to Mika.");
      await page.click("#ubarU");
      await until(async () => (await state(page)).open === 1, "the open row is back");
      assert.deepEqual(await state(page), PLAIN);
      assert.equal(await page.locator("#slip .holes, #slip .stub, #slip .tp, #bigSeal").count(), 0);
      assert.equal(await page.evaluate(() => document.getElementById("slip").className), "slip cf");
      await expectText(page, "#say", "Aron owes you C$221.73.");
    },
  },
  {
    name: "Undo before the seal comes down: no seal comes",
    async run({ page }) {
      await countThuds(page);
      const backend = await ready(page);
      await stampLast(page);
      await page.click("#ubarU");
      await until(async () => (await state(page)).open === 1, "the open row is back");
      await advance(page, backend, SEAL_MS + FILE_MS + 1000);
      assert.deepEqual(await state(page), PLAIN);
      assert.equal(await thuds(page), 1, "only the stamp's own thud");
    },
  },
  {
    name: "Undo mid-moment: the slip comes back as it was and nothing more plays",
    async run({ page }) {
      await countThuds(page);
      const backend = await ready(page);
      await stampLast(page);
      await sealStarts(page, backend);
      await advance(page, backend, 1000);
      assert.equal(await thuds(page), 2);
      await page.click("#ubarU");
      await until(async () => (await state(page)).open === 1, "the open row is back");
      assert.deepEqual(await state(page), PLAIN);
      await advance(page, backend, 5000);
      assert.deepEqual(await state(page), PLAIN);
      assert.equal(await page.locator("#slip .holes, #slip .stub, #slip .tp, #bigSeal").count(), 0);
      assert.equal(await page.evaluate(() => document.getElementById("slip").className), "slip cf");
      assert.equal(await thuds(page), 2, "no more thuds");
    },
  },
  {
    name: "reduced motion: no big seal, no tear, no fold, simply filed",
    async run({ page }) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await countThuds(page);
      const backend = await ready(page);
      await stampLast(page);
      const s = await state(page);
      assert.equal(s.filed, true, "filed at once");
      assert.equal(s.seal, "on", "the square seal is simply there");
      assert.deepEqual({ big: s.big, tear: s.tear }, { big: null, tear: 0 });
      assert.ok(parseFloat(await page.evaluate(() => getComputedStyle(document.querySelector("#slip .fold")).transitionDuration)) < 0.01, "no fold");
      await advance(page, backend, SEAL_MS + FILE_MS);
      assert.deepEqual({ big: (await state(page)).big, tear: (await state(page)).tear }, { big: null, tear: 0 });
      assert.equal(await thuds(page), 1, "only the stamp's own thud");
      await shot(page, "1A-393x852-reduced-motion");
    },
  },
  {
    name: "with the sound off, the seal makes none",
    async run({ page }) {
      await countThuds(page);
      const backend = await ready(page, { storage: { "mat.sound": "off" } });
      await stampLast(page);
      await sealStarts(page, backend);
      await advance(page, backend, IMPACT_MS + 100);
      assert.equal(await thuds(page), 0);
    },
  },
  {
    name: "a slip already settled when Money opens is drawn filed, without the big seal",
    async run({ page }) {
      await countThuds(page);
      const backend = await ready(page, { seed: SETTLED });
      const s = await state(page);
      assert.deepEqual({ filed: s.filed, seal: s.seal, big: s.big, tear: s.tear, gone: s.gone }, { filed: true, seal: "on", big: null, tear: 0, gone: false });
      await expectText(page, "#slip .stub b", "Settled Sat Dec 12");
      await advance(page, backend, SEAL_MS + FILE_MS);
      assert.equal((await state(page)).big, null);
      assert.equal(await thuds(page), 0);
    },
  },
  {
    name: "a reload after the moment: drawn filed at once, the big seal never comes again",
    async run({ page }) {
      const backend = await ready(page);
      await stampLast(page);
      await sealStarts(page, backend);
      await advance(page, backend, FILE_MS);
      await until(async () => (await state(page)).filed, "filed");
      await page.reload();
      await until(() => page.evaluate(() => !!document.querySelector("#slip .stub")), "the slip draws");
      const s = await state(page);
      assert.deepEqual({ filed: s.filed, seal: s.seal, big: s.big, tear: s.tear, gone: s.gone }, { filed: true, seal: "on", big: null, tear: 0, gone: false });
      await advance(page, backend, SEAL_MS + FILE_MS);
      assert.deepEqual({ big: (await state(page)).big, tear: (await state(page)).tear }, { big: null, tear: 0 });
    },
  },
  {
    name: "nothing shifts as the slip splits into two pieces",
    async run({ page }) {
      const backend = await ready(page);
      await stampLast(page);
      // The last stamp's shake (130 ms on the page's clock, 0.2 s of CSS) is over first.
      await advance(page, backend, 130);
      await page.waitForTimeout(400);
      const before = await places(page);
      await advance(page, backend, SEAL_MS - 130);
      await until(async () => (await state(page)).tear === 2, "split");
      await frame(page, 0);
      const after = await places(page);
      for (let i = 0; i < before.length; i++)
        for (let k = 0; k < 4; k++) assert.ok(Math.abs(before[i][k] - after[i][k]) < 0.5, "shifted: " + JSON.stringify({ i, before: before[i], after: after[i] }));
    },
  },
  sizeCase({ width: 393, height: 852 }, true, "393x852"),
  sizeCase({ width: 390, height: 844 }, true, "390x844"),
  sizeCase({ width: 320, height: 568 }, true, "320x568"),
  sizeCase({ width: 844, height: 390 }, true, "844x390"),
  sizeCase({ width: 1440, height: 900 }, false, "1440x900"),
];
