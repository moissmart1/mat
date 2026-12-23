// A meal pick's photo (look A, Mo's pick 2026-12-20): on a meal's slip each
// pick with a place id shows its shop's own photo from Google Places, with
// "Photo: {author}" and "Google Maps" under it, only once the picture has
// loaded; in every other case the slip is its words and the Photos key
// (look B). The made-up trip of meals.e2e.cjs with place ids on the Dec 12
// picks; the phone is on Mika's own link. Google is the fake backend's
// stand-in (backend/Places.js over a made-up UrlFetchApp) and the picture
// host is routed here: nothing reaches Google. Every place, photo and name is
// made up.

const assert = require("node:assert/strict");
const { WITH_PLAN, PLAN, open, until, advance, atRest } = require("./helpers.cjs");

const D = (n) => "2037-12-" + n;
const at = (d, hm) => Date.parse(`${d}T${hm}:00+09:00`);
const ID1 = "ChIJmadeupKiriSoba0000000001";
const ID2 = "ChIJmadeupTonkatsu000000002";
const ID3 = "ChIJmadeupRamenKogane000003";
const HOST = "https://places.googleapis.com/v1/";
const SRC = (id) => "https://lh3.googleusercontent.com/place-photos/madeup-" + id.slice(-6) + "=s800";
const PAGE = (id) => "https://www.google.com/maps/place//data=!3m4!1e2!3m2!1sMadeUp" + id.slice(-6) + "!2e10";
const AUTHOR_LINK = "https://maps.google.com/maps/contrib/101234567890123456789";
const MAPS = "https://www.google.com/maps/search/?api=1&query=";
// A 2x2 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mNkYPhfz4AEGBkYAQAP5AH/0UAKvQAAAABJRU5ErkJggg==", "base64");

const M = (date, meal, rank, name, name_jp, more = {}) => ({ date, meal, rank: String(rank), status: "", time: "", name, name_jp, order: "", walk: "", note: "", score: "", maps_q: "", img: "", credit: "", why: "", place_id: "", ...more });
const MEALS = [
  M(D(12), "breakfast", 1, "Kissa Hinode", "喫茶 ひので", { walk: "3 min from the hotel" }),
  M(D(12), "lunch", 1, "Kiri Soba", "霧そば", { order: "Ten-zaru: cold soba with tempura", walk: "4 min from Kumo Stn", note: "Cash only · about ¥1,400", score: "Tabelog 3.6", maps_q: "霧そば 雲駅", why: "Locals queue here at noon", place_id: ID1 }),
  M(D(12), "lunch", 2, "Tonkatsu Maru", "とんかつ まる", { order: "Rosu katsu set", walk: "6 min from Kumo Stn", score: "Tabelog 3.5", place_id: ID2 }),
  M(D(12), "dinner", 1, "Yakitori Sumika", "焼鳥 すみか", { walk: "5 min from Kumo Stn" }),
  M(D(12), "dinner", 2, "Ramen Kogane", "らーめん こがね", { walk: "7 min from Kumo Stn", place_id: ID3 }),
];
const seed = () => ({ ...WITH_PLAN, stops: PLAN.stops.map((x) => ({ ...x })), meals: MEALS });

async function ready(page, opts = {}) {
  const backend = await open(page, { seed: seed(), tab: "days", nowMs: at(D(12), "11:40"), own: "Mika", storage: { "mat.where": "off" }, ...opts });
  await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready" && document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
  return backend;
}

// Google, made up: a first photo by `author` for each place in `photos` (id -> its picture's address); any other place a 404.
function google(backend, { photos = { [ID1]: SRC(ID1) }, author = "Aya Madeup", over = null } = {}) {
  backend.fake.props.PLACES_KEY = "places-key-made-up";
  backend.fake.places.answer = (req) => {
    if (over) {
      const got = over(req);
      if (got !== undefined) return got;
    }
    for (const [id, src] of Object.entries(photos)) {
      const name = "places/" + id + "/photos/AXmadeupRef" + id.slice(-6) + "0000000";
      if (req.url === HOST + "places/" + id) return { code: 200, text: JSON.stringify({ id, photos: [{ name, authorAttributions: [{ displayName: author, uri: "//maps.google.com/maps/contrib/101234567890123456789" }], googleMapsUri: PAGE(id) }] }) };
      if (req.url.indexOf(HOST + name + "/media") === 0) return { code: 200, text: JSON.stringify({ name, photoUri: src }) };
    }
    return { code: 404, text: "{}" };
  };
}

// The picture host: every picture a small PNG (a page route wins over the runner's empty answer).
const pictures = (page) => page.route("https://lh3.googleusercontent.com/**", (route) => route.fulfill({ status: 200, contentType: "image/png", body: PNG }));
const asks = (backend) => backend.requests.filter((r) => r.action === "mealPhoto").map((r) => r.args.ids);
// Every request the phone tried, the ones that never got through included.
function tried(backend) {
  const list = [];
  const real = backend.handle;
  backend.handle = (body) => {
    list.push(body.action);
    return real(body);
  };
  return list;
}

const pg = (d) => '#rail .pg[data-date="' + d + '"]';
const box = (d, meal) => pg(d) + ' .ms .ms-c[data-meal="' + meal + '"]';
async function openSlip(page, meal, d = D(12)) {
  await page.click(box(d, meal));
  await atRest(page, "#meal");
}
async function closeSlip(page) {
  await page.click("#mealClose");
  await atRest(page, "#meal", { open: false });
}
const online = (page) => page.evaluate(() => globalThis.__matTest.store.state.online);
// Each pick as drawn: its parts in order and what the photo and keys say.
const slip = (page) => page.evaluate(() => [...document.querySelectorAll("#meal .mls-pk")].map((p) => {
  const fig = p.querySelector(".mls-fig");
  const img = fig && fig.querySelector("img");
  const by = fig && fig.querySelector(".mls-by");
  const gm = fig && fig.querySelector(".mls-gm");
  const more = p.querySelector(".mls-keys a.mls-more");
  const cs = gm && getComputedStyle(gm);
  return {
    parts: [...p.children].map((c) => c.className || c.tagName.toLowerCase()),
    fig: !!fig,
    img: img ? { src: img.getAttribute("src"), alt: img.alt, w: img.naturalWidth, loaded: img.complete && img.naturalWidth > 0, referrer: img.referrerPolicy } : null,
    by: by ? { tag: by.tagName, text: by.textContent, href: by.getAttribute("href"), target: by.getAttribute("target") } : null,
    gm: gm ? { text: gm.textContent, translate: gm.getAttribute("translate"), size: parseFloat(cs.fontSize), weight: cs.fontWeight, color: cs.color, wrap: cs.whiteSpace } : null,
    nop: p.querySelector(".mls-nop") ? p.querySelector(".mls-nop").textContent : null,
    more: more ? { text: more.textContent, href: more.href, target: more.target, rel: more.rel } : null,
    map: p.querySelector(".mls-keys a.r-map.alt:not(.mls-more)").href,
  };
}));
const B_PARTS = (rows) => ["mls-pk-h", "mls-top", ...rows, "mls-keys"];

// Holds every mealPhoto answer until release() (the ask has reached the backend once `waiting` counts it).
function holdAnswers(backend) {
  let release;
  const held = new Promise((r) => (release = r));
  const out = { waiting: 0, release: () => release() };
  const real = backend.handle;
  backend.handle = async (body) => {
    if (body.action === "mealPhoto") {
      out.waiting++;
      await held;
    }
    return real(body);
  };
  return out;
}
// The picture host, held: every picture waits for release(); `asked` counts the pictures asked for.
async function holdPictures(page) {
  let release;
  const held = new Promise((r) => (release = r));
  const out = { asked: 0, release: () => release() };
  await page.route("https://lh3.googleusercontent.com/**", async (route) => {
    out.asked++;
    await held;
    return route.fulfill({ status: 200, contentType: "image/png", body: PNG });
  });
  return out;
}

module.exports = [
  {
    name: 'dark (no key): the slip is words and "写真 Photos on Google Maps ↗" on each pick; no figure; one ask, then none on a second open',
    async run({ page }) {
      const backend = await ready(page);
      await pictures(page);
      await openSlip(page, "lunch");
      await until(() => asks(backend).length === 1, "one ask");
      await page.waitForTimeout(200);
      const s = await slip(page);
      assert.deepEqual(s.map((p) => [p.fig, p.nop, p.more.text, p.more.target, p.more.rel]), [[false, null, "写真 Photos on Google Maps ↗", "_blank", "noopener"], [false, null, "写真 Photos on Google Maps ↗", "_blank", "noopener"]]);
      assert.equal(s[0].more.href, MAPS + encodeURIComponent("霧そば 雲駅") + "&query_place_id=" + ID1, "the shop on Google Maps, as the Map key");
      assert.equal(s[0].more.href, s[0].map);
      assert.deepEqual(s[0].parts, B_PARTS(["p", "p", "p", "p"]));
      await closeSlip(page);
      await openSlip(page, "lunch");
      await page.waitForTimeout(200);
      await closeSlip(page);
      await openSlip(page, "dinner");
      await page.waitForTimeout(300);
      assert.equal(asks(backend).length, 1, "known to be off: no more asks this visit");
      assert.equal(backend.fake.places.calls.length, 0, "nothing sent to Google");
      assert.equal(await page.locator("#meal .mls-fig").count(), 0);
    },
  },
  {
    name: 'a good photo: under the names, "Photo: …" linking to the author and "Google Maps" (12 px or more, translate="no"); the third key reads "写真 More photos ↗" and opens the photo\'s page; the second pick, with no match, keeps "Photos on Google Maps"',
    async run({ page }) {
      const backend = await ready(page);
      google(backend);
      await pictures(page);
      await openSlip(page, "lunch");
      await until(() => page.evaluate(() => !!document.querySelector("#meal .mls-pk .mls-fig")), "the photo is in");
      const [first, second] = await slip(page);
      assert.deepEqual(first.parts, ["mls-pk-h", "mls-top", "mls-fig", "p", "p", "p", "p", "mls-keys"], "under the names, before Why");
      assert.deepEqual(first.img, { src: SRC(ID1), alt: "Photo of Kiri Soba", w: 2, loaded: true, referrer: "no-referrer" });
      assert.deepEqual(first.by, { tag: "A", text: "Photo: Aya Madeup", href: AUTHOR_LINK, target: "_blank" });
      assert.equal(first.gm.text, "Google Maps");
      assert.equal(first.gm.translate, "no");
      assert.ok(first.gm.size >= 12 && first.gm.size <= 16, "12 to 16 px: " + first.gm.size);
      assert.deepEqual([first.gm.weight, first.gm.color, first.gm.wrap], ["400", "rgb(31, 31, 31)", "nowrap"]);
      assert.deepEqual([first.more.text, first.more.href, first.more.target], ["写真 More photos ↗", PAGE(ID1), "_blank"]);
      assert.equal(first.nop, null);
      assert.deepEqual([second.fig, second.more.text, second.nop], [false, "写真 Photos on Google Maps ↗", null]);
      assert.equal(second.more.href, MAPS + encodeURIComponent("とんかつ まる") + "&query_place_id=" + ID2);
      assert.deepEqual(asks(backend), [[ID1, ID2]]);
      assert.equal(await page.evaluate(() => document.querySelector("#meal .mls-fig a.mls-by").rel), "noopener");
    },
  },
  {
    name: "never an empty frame: while the picture is still loading there is no figure in the page; a picture that fails to load leaves none; nothing is logged to the console (no CSP refusal)",
    async run({ page }) {
      const backend = await ready(page);
      google(backend, { photos: { [ID1]: SRC(ID1), [ID3]: "https://lh3.googleusercontent.com/place-photos/broken-0003=s800" } });
      await page.evaluate(() => {
        window.__refused = [];
        document.addEventListener("securitypolicyviolation", (e) => window.__refused.push(e.violatedDirective + " " + e.blockedURI));
      });
      let release;
      const held = new Promise((r) => (release = r));
      let asked = 0;
      await page.route("https://lh3.googleusercontent.com/**", async (route) => {
        asked++;
        if (route.request().url().includes("broken")) return route.fulfill({ status: 200, contentType: "image/png", body: "not a picture" });
        await held;
        return route.fulfill({ status: 200, contentType: "image/png", body: PNG });
      });
      await openSlip(page, "lunch");
      await until(() => asked === 1, "the picture is on its way");
      await page.waitForTimeout(200);
      assert.equal(await page.locator("#meal .mls-fig").count(), 0, "no frame while it loads");
      assert.equal(await page.locator("#meal img").count(), 0, "no picture in the page either");
      assert.equal((await slip(page))[0].more.text, "写真 Photos on Google Maps ↗");
      release();
      await until(() => page.evaluate(() => !!document.querySelector("#meal .mls-fig img")), "the photo goes in once it has loaded");
      assert.equal((await slip(page))[0].img.loaded, true);
      await closeSlip(page);
      await openSlip(page, "dinner");
      await until(() => asked === 2, "the broken picture was asked for");
      await page.waitForTimeout(300);
      assert.equal(await page.locator("#meal .mls-fig").count(), 0, "a picture that fails leaves no frame");
      assert.equal(await page.locator("#meal img").count(), 0);
      const s = await slip(page);
      assert.deepEqual(s.map((p) => p.more.text), ["写真 Photos on Google Maps ↗", "写真 Photos on Google Maps ↗"]);
      await closeSlip(page);
      await openSlip(page, "dinner");
      await page.waitForTimeout(200);
      assert.equal(asks(backend).length, 2, "not asked again for ten minutes");
      assert.deepEqual(await page.evaluate(() => window.__refused), []);
    },
  },
  {
    name: 'no signal: "Can’t load the photo right now." in the picks with a place id, no ask made, the Photos key there; signal back with the slip up: the photo arrives and the line goes',
    async run({ page }) {
      const backend = await ready(page);
      google(backend);
      await pictures(page);
      const sent = tried(backend);
      backend.failWith = "network";
      await advance(page, backend, 20000);
      await until(async () => (await online(page)) === false, "no signal");
      await openSlip(page, "lunch");
      await page.waitForTimeout(200);
      let s = await slip(page);
      assert.deepEqual(s.map((p) => [p.fig, p.nop, p.more.text]), [[false, "Can’t load the photo right now.", "写真 Photos on Google Maps ↗"], [false, "Can’t load the photo right now.", "写真 Photos on Google Maps ↗"]]);
      assert.deepEqual(s[0].parts, ["mls-pk-h", "mls-top", "mls-nop", "p", "p", "p", "p", "mls-keys"], "under the names");
      await closeSlip(page);
      await openSlip(page, "dinner");
      s = await slip(page);
      assert.deepEqual(s.map((p) => p.nop), [null, "Can’t load the photo right now."], "only a pick with a place id");
      await closeSlip(page);
      await openSlip(page, "lunch");
      assert.equal(sent.filter((a) => a === "mealPhoto").length, 0, "no ask made or queued");
      backend.failWith = null;
      await advance(page, backend, 20000);
      await until(async () => (await online(page)) === true, "signal back");
      await until(() => page.evaluate(() => !!document.querySelector("#meal .mls-fig")), "the photo arrives");
      s = await slip(page);
      assert.deepEqual(s.map((p) => [p.fig, p.nop]), [[true, null], [false, null]], "the line goes");
      assert.deepEqual(asks(backend), [[ID1, ID2]]);
    },
  },
  {
    name: "capped and error: both read exactly as B, with no line and no figure",
    async run({ page }) {
      const backend = await ready(page);
      google(backend, { photos: { [ID1]: SRC(ID1), [ID3]: SRC(ID3) }, over: (req) => (req.url === HOST + "places/" + ID3 ? { code: 500, text: "boom" } : undefined) });
      backend.fake.props.PLACES_DAY_CAP = "0";
      await pictures(page);
      await openSlip(page, "lunch");
      await until(() => asks(backend).length === 1, "the lunch ask");
      await page.waitForTimeout(300);
      let s = await slip(page);
      assert.deepEqual(s.map((p) => [p.fig, p.nop, p.more.text]), [[false, null, "写真 Photos on Google Maps ↗"], [false, null, "写真 Photos on Google Maps ↗"]], "capped");
      assert.deepEqual(s[0].parts, B_PARTS(["p", "p", "p", "p"]));
      await closeSlip(page);
      await openSlip(page, "dinner");
      await until(() => asks(backend).length === 2, "the dinner ask");
      await page.waitForTimeout(300);
      s = await slip(page);
      assert.deepEqual(s.map((p) => [p.fig, p.nop, p.more.text]), [[false, null, "写真 Photos on Google Maps ↗"], [false, null, "写真 Photos on Google Maps ↗"]], "an error");
      assert.deepEqual(s[1].parts, B_PARTS(["p"]));
      assert.equal(await page.locator("#meal img").count(), 0);
    },
  },
  {
    name: "nothing on load: opening the app and the day makes no mealPhoto request; opening a slip makes exactly one, for that slip's ids only; reopening within ten minutes makes none",
    async run({ page }) {
      const backend = await ready(page);
      google(backend, { photos: { [ID1]: SRC(ID1), [ID3]: SRC(ID3) } });
      await pictures(page);
      await advance(page, backend, 20000);
      await page.waitForTimeout(200);
      assert.equal(asks(backend).length, 0, "nothing on load or on the 20-second check");
      await openSlip(page, "breakfast");
      await page.waitForTimeout(200);
      assert.equal(asks(backend).length, 0, "no place id: no ask");
      await closeSlip(page);
      await openSlip(page, "lunch");
      await until(() => page.evaluate(() => !!document.querySelector("#meal .mls-fig")), "the photo");
      assert.deepEqual(asks(backend), [[ID1, ID2]]);
      await closeSlip(page);
      await openSlip(page, "lunch");
      await until(() => page.evaluate(() => !!document.querySelector("#meal .mls-fig img")), "the photo again, from memory");
      await page.waitForTimeout(200);
      assert.deepEqual(asks(backend), [[ID1, ID2]], "reopening costs nothing");
      await closeSlip(page);
      await openSlip(page, "dinner");
      await until(() => asks(backend).length === 2, "the dinner ask");
      assert.deepEqual(asks(backend)[1], [ID3], "that slip's ids only");
      assert.equal(backend.fake.places.calls.filter((c) => c.url.includes("/media")).length, 2, "one paid request per photo shown");
    },
  },
  {
    name: 'nothing kept: after a photo showed, localStorage, IndexedDB and Cache Storage hold no "googleusercontent"; after a reload with no signal the slip has no figure',
    async run({ page }) {
      const backend = await ready(page);
      google(backend);
      await pictures(page);
      await openSlip(page, "lunch");
      await until(() => page.evaluate(() => !!document.querySelector("#meal .mls-fig img")), "the photo");
      await advance(page, backend, 20000);
      const kept = await page.evaluate(async () => {
        const out = [];
        for (let i = 0; i < localStorage.length; i++) out.push(localStorage.key(i) + "=" + localStorage.getItem(localStorage.key(i)));
        for (let i = 0; i < sessionStorage.length; i++) out.push(sessionStorage.key(i) + "=" + sessionStorage.getItem(sessionStorage.key(i)));
        const dbs = indexedDB.databases ? await indexedDB.databases() : [];
        for (const d of dbs) {
          const db = await new Promise((res, rej) => { const r = indexedDB.open(d.name); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
          for (const name of db.objectStoreNames) {
            const all = await new Promise((res, rej) => { const r = db.transaction(name).objectStore(name).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
            out.push(d.name + "/" + name + "=" + JSON.stringify(all, (k, v) => (v instanceof Blob ? "[blob]" : v)));
          }
          db.close();
        }
        if (globalThis.caches) {
          for (const name of await caches.keys()) {
            const c = await caches.open(name);
            for (const req of await c.keys()) out.push("cache " + name + " " + req.url + " " + (await (await c.match(req)).text()));
          }
        }
        return out.join("\n");
      });
      assert.ok(kept.includes("mat.cache") || kept.includes("mat-plan"), "the plan is kept");
      for (const bad of ["googleusercontent", "Aya Madeup", "maps/contrib", "/photos/"]) assert.equal(kept.includes(bad), false, bad);
      await closeSlip(page);
      backend.failWith = "network";
      await page.reload();
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets paint from saved data");
      await until(() => page.evaluate((s) => document.querySelectorAll(s + " .ms .ms-c").length === 3, pg(D(12))), "the strip is drawn");
      await openSlip(page, "lunch");
      await page.waitForTimeout(300);
      assert.equal(await page.locator("#meal .mls-fig").count(), 0, "no photo was kept to show");
      assert.equal(await page.locator("#meal .mls-pk").count(), 2, "the words are there");
    },
  },
  {
    name: "the Map key carries the place id",
    async run({ page }) {
      await ready(page);
      await openSlip(page, "lunch");
      let s = await slip(page);
      assert.equal(s[0].map, MAPS + encodeURIComponent("霧そば 雲駅") + "&query_place_id=" + ID1);
      assert.equal(s[1].map, MAPS + encodeURIComponent("とんかつ まる") + "&query_place_id=" + ID2);
      await closeSlip(page);
      await openSlip(page, "dinner");
      s = await slip(page);
      assert.equal(s[0].map, MAPS + encodeURIComponent("焼鳥 すみか"), "no place id: the old address");
      assert.equal(s[1].map, MAPS + encodeURIComponent("らーめん こがね") + "&query_place_id=" + ID3);
    },
  },
  {
    name: '320 px wide: a 60-letter author name wraps, "Google Maps" does not, nothing runs sideways',
    viewport: { width: 320, height: 640 },
    async run({ page }) {
      const backend = await ready(page);
      const LONG = "Hanako Elisabeth Kawaguchi-Matsumoto Fernandez Okonkwo Brown".slice(0, 60);
      assert.equal(LONG.length, 60);
      google(backend, { author: LONG });
      await pictures(page);
      await openSlip(page, "lunch");
      await until(() => page.evaluate(() => !!document.querySelector("#meal .mls-fig")), "the photo");
      const m = await page.evaluate(() => {
        const by = document.querySelector("#meal .mls-fig .mls-by");
        const gm = document.querySelector("#meal .mls-fig .mls-gm");
        const sheet = document.getElementById("meal");
        const fig = document.querySelector("#meal .mls-fig");
        const line = (n) => parseFloat(getComputedStyle(n).lineHeight);
        return {
          byLines: Math.round(by.getBoundingClientRect().height / line(by)),
          gmLines: Math.round(gm.getBoundingClientRect().height / line(gm)),
          gmRight: gm.getBoundingClientRect().right,
          figRight: fig.getBoundingClientRect().right,
          imgW: fig.querySelector("img").getBoundingClientRect().width,
          figW: fig.getBoundingClientRect().width,
          sheetSw: sheet.scrollWidth, sheetCw: sheet.clientWidth,
          sw: document.documentElement.scrollWidth, w: window.innerWidth,
        };
      });
      assert.ok(m.byLines >= 2, "the long name wraps: " + m.byLines);
      assert.equal(m.gmLines, 1, "Google Maps on one line");
      assert.ok(m.gmRight <= m.figRight + 0.5, "Google Maps inside the figure");
      assert.ok(Math.abs(m.imgW - m.figW) < 1, "the picture fills the width");
      assert.equal(m.sheetSw, m.sheetCw, "the slip does not run sideways");
      assert.equal(m.sw, m.w, "nor the page");
    },
  },
  {
    name: "a sync while the slip is up redraws the picks and the photo is still there, without a second ask; Close empties the slip",
    async run({ page }) {
      const backend = await ready(page);
      google(backend);
      await pictures(page);
      await openSlip(page, "lunch");
      await until(() => page.evaluate(() => !!document.querySelector("#meal .mls-fig img")), "the photo");
      await page.evaluate(() => (document.querySelector("#meal .mls-fig img").dataset.e2e = "same"));
      const row = backend.fake.tables.Meals.find((r) => r.name === "Kiri Soba");
      row.why = "A new reason, typed into the Sheet";
      backend.fake.props.REV = String(Number(backend.fake.props.REV) + 1);
      await advance(page, backend, 20000);
      await until(() => page.evaluate(() => /A new reason/.test(document.querySelector("#meal .mls-pk").textContent)), "the picks are redrawn");
      const s = await slip(page);
      assert.equal(s[0].fig, true, "the photo is still there");
      assert.equal(await page.evaluate(() => document.querySelector("#meal .mls-fig img").dataset.e2e), "same", "the same picture, not loaded again");
      assert.equal(s[0].more.text, "写真 More photos ↗");
      assert.deepEqual(asks(backend), [[ID1, ID2]], "no second ask");
      await closeSlip(page);
      assert.equal(await page.evaluate(() => document.querySelector("#meal .mls-b").children.length), 0, "Close empties the slip");
      assert.equal(await page.locator("#meal img").count(), 0);
    },
  },
  {
    name: "a slow answer (review I1): the picture's six seconds count from the answer's arrival, not from the ask, so an answer that took seven seconds still shows its photo",
    async run({ page }) {
      const backend = await ready(page);
      google(backend);
      const answers = holdAnswers(backend);
      const pics = await holdPictures(page);
      await openSlip(page, "lunch");
      await until(() => answers.waiting === 1, "the ask is on its way");
      await advance(page, backend, 7000);
      answers.release();
      await until(() => pics.asked === 1, "the answer came and the picture is on its way");
      await advance(page, backend, 1000);
      pics.release();
      await until(() => page.evaluate(() => !!document.querySelector("#meal .mls-fig img")), "the photo goes in");
      const s = await slip(page);
      assert.deepEqual([s[0].fig, s[0].img.loaded, s[0].more.text], [true, true, "写真 More photos ↗"]);
      assert.deepEqual(asks(backend), [[ID1, ID2]]);
    },
  },
  {
    name: "an answer for a slip closed meanwhile (review I2): kept in memory, no picture loaded while closed; reopening shows the photo with no second ask",
    async run({ page }) {
      const backend = await ready(page);
      google(backend);
      const answers = holdAnswers(backend);
      let pictured = 0;
      await page.route("https://lh3.googleusercontent.com/**", (route) => {
        pictured++;
        return route.fulfill({ status: 200, contentType: "image/png", body: PNG });
      });
      await openSlip(page, "lunch");
      await until(() => answers.waiting === 1, "the ask is on its way");
      await closeSlip(page);
      answers.release();
      await until(() => asks(backend).length === 1, "the answer");
      await page.waitForTimeout(300);
      assert.equal(pictured, 0, "no picture loaded for a closed slip");
      await openSlip(page, "lunch");
      await until(() => page.evaluate(() => !!document.querySelector("#meal .mls-fig img")), "the photo, from memory");
      await page.waitForTimeout(200);
      assert.deepEqual(asks(backend), [[ID1, ID2]], "no second ask");
      assert.equal(backend.fake.places.calls.filter((c) => c.url.includes("/media")).length, 1, "paid for once");
      assert.equal(pictured, 1);
    },
  },
  {
    name: "a photo that goes in above what the person is reading: the words below keep their place on screen",
    viewport: { width: 320, height: 480 },
    async run({ page }) {
      const backend = await ready(page);
      google(backend);
      const pics = await holdPictures(page);
      await openSlip(page, "lunch");
      await until(() => pics.asked === 1, "the picture is on its way");
      const before = await page.evaluate(() => {
        const sheet = document.getElementById("meal");
        const first = document.querySelector("#meal .mls-pk");
        sheet.scrollTop = first.offsetTop + 60;
        const second = document.querySelectorAll("#meal .mls-pk")[1];
        return { above: first.getBoundingClientRect().top < sheet.getBoundingClientRect().top, top: second.getBoundingClientRect().top, room: sheet.scrollHeight - sheet.clientHeight, scroll: sheet.scrollTop };
      });
      assert.ok(before.room > 0, "the slip scrolls at this size");
      assert.ok(before.above, "the first pick's top is above the slip's top");
      pics.release();
      await until(() => page.evaluate(() => !!document.querySelector("#meal .mls-fig img")), "the photo goes in");
      const after = await page.evaluate(() => {
        const sheet = document.getElementById("meal");
        return { top: document.querySelectorAll("#meal .mls-pk")[1].getBoundingClientRect().top, scroll: sheet.scrollTop, fig: document.querySelector("#meal .mls-fig").getBoundingClientRect().height };
      });
      assert.ok(after.fig > 50, "a real figure went in: " + after.fig);
      assert.ok(Math.abs(after.top - before.top) < 1.5, "the second pick stays put: " + before.top + " -> " + after.top);
      assert.ok(after.scroll > before.scroll, "the slip scrolled by the figure");
    },
  },
];
