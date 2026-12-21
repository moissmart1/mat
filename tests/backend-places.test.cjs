/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// A meal pick's photo from Google Places (backend/Places.js): the pure
// helpers, then the mealPhoto action and fillMealPlaces through the fake
// backend (the real Places.js, Actions.js and Pure.js over a made-up
// UrlFetchApp). Every place, place id, photo, author and key here is made up;
// nothing is ever sent to Google.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const L = require("../backend/Places.js");
const { createFakeBackend, CHECK_KEY } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");

const PKEY = "places-key-made-up";
const HOST = "https://places.googleapis.com/v1/";
const ID1 = "ChIJmadeupKiriSoba0000000001";
const ID2 = "ChIJmadeupTonkatsu000000002";
const ID3 = "ChIJmadeupNotInMeals0000003";
const ref = (id) => "AXmadeupPhotoRef_" + id.slice(-6) + "_0000000000";
const photoName = (id) => "places/" + id + "/photos/" + ref(id);
const SRC = (id) => "https://lh3.googleusercontent.com/place-photos/madeup-" + id.slice(-6) + "=s800";
const AUTHOR_LINK = "https://maps.google.com/maps/contrib/101234567890123456789";
const PAGE = (id) => "https://www.google.com/maps/place//data=!3m4!1e2!3m2!1sMadeUp" + id.slice(-6) + "!2e10";
const row = (over = {}) => ({ date: "2037-12-12", meal: "lunch", rank: "1", status: "", time: "", name: "Kiri Soba", name_jp: "霧そば", order: "Ten-zaru", walk: "4 min", note: "", score: "", maps_q: "霧そば 雲駅", img: "", credit: "", why: "", place_id: "", ...over });
const MEALS = [
  row({ place_id: ID1 }),
  row({ rank: "2", name: "Tonkatsu Maru", name_jp: "とんかつ まる", maps_q: "", place_id: ID2 }),
  row({ meal: "dinner", name: "Ramen Kogane", name_jp: "らーめん こがね", maps_q: "" }),
];

// A photo list as Place Details (New) answers it (made up).
const details = (id, { photos = 1, authors = [{ displayName: "Aya K.", uri: "//maps.google.com/maps/contrib/101234567890123456789", photoUri: "//lh3.googleusercontent.com/a-/madeupface" }] } = {}) => JSON.stringify({
  id,
  photos: Array.from({ length: photos }, (_, i) => ({ name: photoName(id) + (i ? "x" + i : ""), widthPx: 4032, heightPx: 3024, authorAttributions: authors, flagContentUri: "https://www.google.com/local/imagery/report/?cb_client=maps_api_places&image_key=madeup", googleMapsUri: PAGE(id) })),
});
const media = (id) => JSON.stringify({ name: photoName(id), photoUri: SRC(id) });

// Google, made up: Place Details and Place Photos for any id in `known`;
// over(req) may answer first (return undefined to fall through).
function google(fake, { known = [ID1, ID2], over = null } = {}) {
  fake.places.answer = (req) => {
    if (over) {
      const got = over(req);
      if (got !== undefined) return got;
    }
    for (const id of known) {
      if (req.url === HOST + "places/" + id) return { code: 200, text: details(id) };
      if (req.url.indexOf(HOST + photoName(id) + "/media") === 0) return { code: 200, text: media(id) };
    }
    return { code: 404, text: '{"error":{"code":404,"status":"NOT_FOUND"}}' };
  };
}

const clock = { iso: "2037-12-12T03:00:00.000Z" }; // Dec 11 in Los Angeles

function trip({ key = PKEY, meals = MEALS, lockFails, ...over } = {}) {
  clock.iso = "2037-12-12T03:00:00.000Z";
  const fake = createFakeBackend({ ...PLAN, meals, ...over }, { clock: () => clock.iso, lockFails });
  if (key !== null) fake.props.PLACES_KEY = key;
  google(fake);
  const keys = { Mika: fake.personKey("Mika"), Aron: fake.personKey("Aron") };
  const ask = (ids, who = "Mika") => fake({ key: keys[who], action: "mealPhoto", args: { ids } });
  return { fake, keys, ask };
}
const used = (fake) => (fake.props.PLACES_USED === undefined ? null : JSON.parse(fake.props.PLACES_USED));
const kinds = (fake) => fake.places.calls.map((c) => (c.url.endsWith("/media?maxWidthPx=800&skipHttpRedirect=true") ? "media" : c.url.indexOf(HOST + "places/") === 0 ? "details" : c.url));
const LOG_LINE = /^Places: a photo could not be fetched \((\d+|host|busy)\)$/;

// ---------- pure ----------

test("placesCap: 25 unless a whole number from 0 to 32", () => {
  for (const [raw, cap] of [[null, 25], [undefined, 25], ["", 25], ["  ", 25], ["abc", 25], ["-1", 25], ["33", 25], ["1.5", 25], ["0", 0], ["32", 32], [" 7 ", 7], ["40", 25]]) {
    assert.equal(L.placesCap(raw), cap, String(raw));
  }
});

test("placesUsed and placesRoom: another day starts at 0, another month starts the month at 0, unreadable is zeros; no room at the day cap or at 750 in the month", () => {
  const raw = JSON.stringify({ day: "2037-12-11", n: 7, month: "2037-12", m: 40 });
  assert.deepEqual(L.placesUsed(raw, "2037-12-11"), { day: "2037-12-11", n: 7, month: "2037-12", m: 40 });
  assert.deepEqual(L.placesUsed(raw, "2037-12-12"), { day: "2037-12-12", n: 0, month: "2037-12", m: 40 }, "a new day");
  assert.deepEqual(L.placesUsed(raw, "2038-01-01"), { day: "2038-01-01", n: 0, month: "2038-01", m: 0 }, "a new month");
  for (const bad of [null, "", "{", "[]", "7", JSON.stringify({ day: "2037-12-11", n: "x", month: "2037-12", m: -1 })]) {
    assert.deepEqual(L.placesUsed(bad, "2037-12-11"), { day: "2037-12-11", n: 0, month: "2037-12", m: 0 }, String(bad));
  }
  assert.equal(L.placesRoom({ n: 24, m: 100 }, 25), true);
  assert.equal(L.placesRoom({ n: 25, m: 100 }, 25), false, "the day cap");
  assert.equal(L.placesRoom({ n: 0, m: 0 }, 0), false, "a cap of 0");
  assert.equal(L.placesRoom({ n: 0, m: 749 }, 25), true);
  assert.equal(L.placesRoom({ n: 0, m: 750 }, 25), false, "the month cap");
  assert.equal(L.PLACES_MONTH_CAP_, 750);
  assert.equal(L.PLACES_DAY_CAP_ * 31 < 1000 && L.PLACES_DAY_MAX_ * 31 <= 1000, true, "under Google's free 1,000 a month");
});

test("placesAsk: one or two different ids; not an array, none, three, a repeat, a non-string, an id with a slash or a space are refused", () => {
  assert.deepEqual(L.placesAsk({ ids: [ID1] }), [ID1]);
  assert.deepEqual(L.placesAsk({ ids: [ID1, ID2] }), [ID1, ID2]);
  for (const bad of [undefined, null, {}, { ids: ID1 }, { ids: [] }, { ids: [ID1, ID2, ID3] }, { ids: [ID1, ID1] }, { ids: [7] }, { ids: [ID1, null] }, { ids: ["places/" + ID1] }, { ids: ["ChIJ madeup000000"] }, { ids: ["short"] }, { ids: ["x".repeat(301)] }]) {
    assert.equal(L.placesAsk(bad), null, JSON.stringify(bad));
  }
});

test('placesFirstPhoto: the first photo\'s name, two authors at most with their links, its Maps page; a "//" link is made https; a link or page that is not Google\'s is ""; no photos, not JSON or a bad name is null', () => {
  const got = L.placesFirstPhoto(details(ID1));
  assert.deepEqual(got, { name: photoName(ID1), by: [{ name: "Aya K.", link: AUTHOR_LINK }], page: PAGE(ID1) });
  const three = L.placesFirstPhoto(details(ID1, { authors: [
    { displayName: "  Aya K.  ", uri: "https://www.google.com/maps/contrib/1234/photos" },
    { displayName: "", uri: "//maps.google.com/maps/contrib/99" },
    { displayName: "Ben T.", uri: "https://evil.example/maps/contrib/1" },
    { displayName: "Cy D.", uri: "//maps.google.com/maps/contrib/3" },
  ] }));
  assert.deepEqual(three.by, [{ name: "Aya K.", link: "https://www.google.com/maps/contrib/1234/photos" }, { name: "Ben T.", link: "" }], "nameless left out, two at most, a foreign link blank");
  assert.equal(L.placesFirstPhoto(details(ID1, { authors: [{ displayName: "x".repeat(200), uri: "javascript:alert(1)" }] })).by[0].name.length, 80);
  assert.equal(L.placesFirstPhoto(details(ID1, { authors: [{ displayName: "Aya", uri: "javascript:alert(1)" }] })).by[0].link, "");
  assert.deepEqual(L.placesFirstPhoto(details(ID1, { authors: [] })).by, []);
  const page = (p) => L.placesFirstPhoto(JSON.stringify({ photos: [{ name: photoName(ID1), authorAttributions: [], googleMapsUri: p }] })).page;
  assert.equal(page("https://evil.example/maps"), "");
  assert.equal(page("javascript:alert(1)"), "");
  assert.equal(page("https://www.google.com.evil.example/maps"), "");
  assert.equal(page('https://www.google.com/maps/"onload'), "");
  assert.equal(page("https://maps.app.goo.gl/MadeUp123"), "https://maps.app.goo.gl/MadeUp123");
  for (const bad of ["", "not json", "{}", '{"photos":[]}', JSON.stringify({ photos: [{ name: "places/x/photos/y" }] }), JSON.stringify({ photos: [{ name: "https://evil.example/photos/" + ref(ID1) }] }), JSON.stringify({ photos: [{ name: photoName(ID1) + "/../x" }] })]) {
    assert.equal(L.placesFirstPhoto(bad), null, bad);
  }
});

test("placesSrc: only https on lh3.googleusercontent.com with no query", () => {
  assert.equal(L.placesSrc(media(ID1)), SRC(ID1));
  assert.equal(L.placesSrc(JSON.stringify({ photoUri: "//lh3.googleusercontent.com/place-photos/abc=s800" })), "https://lh3.googleusercontent.com/place-photos/abc=s800");
  for (const bad of [
    "http://lh3.googleusercontent.com/a",
    "https://lh3.googleusercontent.com.evil.example/a",
    "https://evil.example/lh3.googleusercontent.com/a",
    "https://lh5.googleusercontent.com/a",
    "https://googleusercontent.com/a",
    "https://lh3.googleusercontent.com/a?x=1",
    "https://lh3.googleusercontent.com/a#x",
    "https://lh3.googleusercontent.com/a b",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
    "https://lh3.googleusercontent.com/" + "a".repeat(1600),
  ]) {
    assert.equal(L.placesSrc(JSON.stringify({ photoUri: bad })), "", bad);
  }
  assert.equal(L.placesSrc("not json"), "");
  assert.equal(L.placesSrc("{}"), "");
});

test("placesFound and placesQuery: the place ids found; the Maps words, else the Japanese name, else the name; cut at 200", () => {
  assert.deepEqual(L.placesFound(JSON.stringify({ places: [{ id: ID1 }, { id: "bad id" }, { id: ID2 }] })), [ID1, ID2]);
  assert.deepEqual(L.placesFound("{}"), []);
  assert.deepEqual(L.placesFound("nope"), []);
  assert.equal(L.placesQuery({ maps_q: " 霧そば 雲駅 ", name_jp: "霧そば", name: "Kiri Soba" }), "霧そば 雲駅");
  assert.equal(L.placesQuery({ maps_q: "", name_jp: "霧そば", name: "Kiri Soba" }), "霧そば");
  assert.equal(L.placesQuery({ maps_q: " ", name_jp: "", name: "Kiri Soba" }), "Kiri Soba");
  assert.equal(L.placesQuery({ maps_q: "", name_jp: "", name: "" }), "");
  assert.equal(L.placesQuery({}), "");
  assert.equal(L.placesQuery({ maps_q: "q".repeat(300) }).length, 200);
});

// ---------- the action ----------

test("dark: with no PLACES_KEY (unset, \"\" or spaces) the answer is on false and UrlFetchApp is never called, nothing is read from Meals and no property is written", async () => {
  for (const key of [null, "", "   "]) {
    const { fake, ask } = trip({ key });
    const props = JSON.stringify(fake.props);
    const reads = fake.tableReads.Meals || 0;
    fake.resetCalls();
    const r = await ask([ID1, ID2]);
    assert.deepEqual([r.ok, r.data], [true, { on: false, photos: [] }], String(key));
    assert.equal(fake.places.calls.length, 0);
    assert.equal(fake.tableReads.Meals || 0, reads, "Meals not read");
    assert.equal(fake.calls["readTableOrNull_:Meals"] || 0, 0);
    assert.equal(JSON.stringify(fake.props), props, "no property written");
    assert.equal(fake.calls.setProp_ || 0, 0);
  }
});

test("a good photo: two requests (Place Details with mask id,photos, then media with maxWidthPx=800 and skipHttpRedirect=true), the answer holds the address, the authors and the page, and PLACES_USED counts one", async () => {
  const { fake, ask } = trip();
  const logRows = fake.tables.Log.length;
  const r = await ask([ID1]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, { on: true, photos: [{ id: ID1, state: "ok", src: SRC(ID1), by: [{ name: "Aya K.", link: AUTHOR_LINK }], page: PAGE(ID1) }] });
  const [d, m] = fake.places.calls;
  assert.equal(fake.places.calls.length, 2);
  assert.deepEqual([d.method, d.url, d.headers["X-Goog-FieldMask"], d.payload], ["get", HOST + "places/" + ID1, "id,photos", undefined]);
  assert.deepEqual([m.method, m.url, "X-Goog-FieldMask" in m.headers], ["get", HOST + photoName(ID1) + "/media?maxWidthPx=800&skipHttpRedirect=true", false]);
  assert.deepEqual(used(fake), { day: "2037-12-11", n: 1, month: "2037-12", m: 1 }, "the day in Los Angeles");
  // No Log row, no revision moved.
  assert.equal(fake.props.REV, "0");
  assert.equal(fake.tables.Log.length, logRows);
});

test("the attribution is in the answer: each author's name and link as Google gave them; a photo with no author has by []", async () => {
  const { fake, ask } = trip();
  google(fake, { over: (req) => (req.url === HOST + "places/" + ID1 ? { code: 200, text: details(ID1, { authors: [{ displayName: "Aya K.", uri: "https://www.google.com/maps/contrib/42" }, { displayName: "Ben T.", uri: "//maps.google.com/maps/contrib/43" }] }) } : req.url === HOST + "places/" + ID2 ? { code: 200, text: details(ID2, { authors: [] }) } : undefined) });
  const r = await ask([ID1, ID2]);
  assert.deepEqual(r.data.photos[0].by, [{ name: "Aya K.", link: "https://www.google.com/maps/contrib/42" }, { name: "Ben T.", link: "https://maps.google.com/maps/contrib/43" }]);
  assert.deepEqual(r.data.photos[1].by, []);
  assert.equal(r.data.photos[1].state, "ok");
});

test("the key travels only in the X-Goog-Api-Key header: no call's address or body holds it, and no address holds \"key=\"", async () => {
  const { fake, ask } = trip();
  await ask([ID1, ID2]);
  fake.world.fillMealPlaces();
  assert.ok(fake.places.calls.length >= 4);
  for (const c of fake.places.calls) {
    assert.equal(c.headers["X-Goog-Api-Key"], PKEY);
    assert.equal(c.url.includes(PKEY), false);
    assert.equal(/key=/i.test(c.url), false);
    assert.equal(String(c.payload || "").includes(PKEY), false);
    assert.equal(c.url.indexOf(HOST), 0, "only Google Places");
    const others = Object.keys(c.headers).filter((h) => h !== "X-Goog-Api-Key");
    for (const h of others) assert.equal(String(c.headers[h]).includes(PKEY), false, h);
  }
});

test("the key is never in an answer or a log: after a good photo, a refusal, a 403 whose body repeats the key, and a fetch that throws with the key in its message, no envelope, Logger line or console line holds it", async () => {
  const { fake, ask } = trip();
  const seen = [];
  seen.push(await ask([ID1]));
  seen.push(await fake({ key: "test-key", action: "mealPhoto", args: { ids: [ID1] } }));
  google(fake, { over: () => ({ code: 403, text: JSON.stringify({ error: { code: 403, message: "API key " + PKEY + " not valid" } }) }) });
  seen.push(await ask([ID2]));
  google(fake, { over: () => { throw new Error("Exception: Address unavailable: " + HOST + "?key=" + PKEY); } });
  seen.push(await ask([ID2], "Aron"));
  fake.world.fillMealPlaces();
  for (const env of seen) assert.equal(JSON.stringify(env).includes(PKEY), false, JSON.stringify(env));
  assert.equal(seen[2].data.photos[0].state, "error");
  assert.equal(seen[3].data.photos[0].state, "error");
  for (const line of [...fake.logged, ...fake.consoleLines]) assert.equal(line.includes(PKEY), false, line);
});

test("no match: an id that is on no Meals row is none and is never sent to Google; a 404 is none; a place with no photos is none and costs nothing (PLACES_USED unchanged)", async () => {
  const { fake, ask } = trip();
  let r = await ask([ID3]);
  assert.deepEqual(r.data, { on: true, photos: [{ id: ID3, state: "none" }] });
  assert.equal(fake.places.calls.length, 0, "never sent");
  google(fake, { known: [ID2] });
  r = await ask([ID1]);
  assert.deepEqual(r.data.photos, [{ id: ID1, state: "none" }], "a 404");
  google(fake, { over: (req) => (req.url === HOST + "places/" + ID1 ? { code: 200, text: JSON.stringify({ id: ID1 }) } : undefined) });
  r = await ask([ID1]);
  assert.deepEqual(r.data.photos, [{ id: ID1, state: "none" }], "no photos");
  assert.deepEqual(kinds(fake), ["details", "details"]);
  assert.equal(used(fake), null, "nothing counted");
  assert.equal(fake.consoleLines.length, 0, "none is not an error");
});

test("capped: at the day cap the answer is cap and no media request is made; PLACES_DAY_CAP 0 caps at once; \"40\" or \"x\" means 25; at 750 in the month it is cap whatever the day; a new day starts again", async () => {
  const { fake, ask } = trip();
  fake.props.PLACES_USED = JSON.stringify({ day: "2037-12-11", n: 25, month: "2037-12", m: 300 });
  let r = await ask([ID1]);
  assert.deepEqual(r.data.photos, [{ id: ID1, state: "cap" }]);
  assert.deepEqual(kinds(fake), ["details"], "no media request");
  for (const raw of ["40", "x"]) {
    fake.props.PLACES_DAY_CAP = raw;
    fake.props.PLACES_USED = JSON.stringify({ day: "2037-12-11", n: 24, month: "2037-12", m: 300 });
    assert.equal((await ask([ID1])).data.photos[0].state, "ok", raw + ": room at 24");
    assert.equal((await ask([ID1])).data.photos[0].state, "cap", raw + ": none at 25");
  }
  fake.props.PLACES_DAY_CAP = "0";
  fake.props.PLACES_USED = JSON.stringify({ day: "2037-12-11", n: 0, month: "2037-12", m: 0 });
  assert.equal((await ask([ID1])).data.photos[0].state, "cap", "0 caps at once");
  delete fake.props.PLACES_DAY_CAP;
  fake.props.PLACES_USED = JSON.stringify({ day: "2037-12-10", n: 3, month: "2037-12", m: 750 });
  assert.equal((await ask([ID1])).data.photos[0].state, "cap", "the month is full");
  clock.iso = "2038-01-01T12:00:00.000Z";
  assert.equal((await ask([ID1])).data.photos[0].state, "ok", "a new month");
  assert.deepEqual(used(fake), { day: "2038-01-01", n: 1, month: "2038-01", m: 1 });
  fake.props.PLACES_USED = JSON.stringify({ day: "2037-12-31", n: 25, month: "2038-01", m: 10 });
  assert.equal((await ask([ID1])).data.photos[0].state, "ok", "a new day");
  assert.deepEqual(used(fake), { day: "2038-01-01", n: 1, month: "2038-01", m: 11 });
});

test("two ids: one ask, each answered in order; when the first takes the last of the cap the second is cap with no paid request made for it", async () => {
  const { fake, ask } = trip();
  let r = await ask([ID2, ID1]);
  assert.deepEqual(r.data.photos.map((p) => [p.id, p.state, p.src]), [[ID2, "ok", SRC(ID2)], [ID1, "ok", SRC(ID1)]]);
  assert.deepEqual(kinds(fake), ["details", "media", "details", "media"]);
  fake.places.calls.length = 0;
  fake.props.PLACES_USED = JSON.stringify({ day: "2037-12-11", n: 24, month: "2037-12", m: 24 });
  r = await ask([ID1, ID2]);
  assert.deepEqual(r.data.photos.map((p) => p.state), ["ok", "cap"]);
  assert.deepEqual(kinds(fake), ["details", "media", "details"], "only the free Place Details for the second, no photo");
  // Once one id has answered cap, the ids after it answer cap without another Place Details.
  fake.places.calls.length = 0;
  fake.props.PLACES_USED = JSON.stringify({ day: "2037-12-11", n: 25, month: "2037-12", m: 25 });
  r = await ask([ID1, ID2]);
  assert.deepEqual(r.data.photos.map((p) => p.state), ["cap", "cap"]);
  assert.deepEqual(kinds(fake), ["details"], "nothing asked for the second");
  assert.deepEqual(used(fake), { day: "2037-12-11", n: 25, month: "2037-12", m: 25 });
});

test("an error is an ok envelope: a 500, a 429, a null fetch, an answer that is not JSON, a photoUri on another host each give state error, one fixed log sentence with only the code, and a media request that failed is still counted", async () => {
  const cases = [
    ["details 500", (req) => (req.url.endsWith(ID1) ? { code: 500, text: "boom " + ID1 } : undefined), "500", 0],
    ["details 429", (req) => (req.url.endsWith(ID1) ? { code: 429, text: "slow down" } : undefined), "429", 0],
    ["details null", (req) => (req.url.endsWith(ID1) ? null : undefined), "0", 0],
    ["media 500", (req) => (req.url.includes("/media") ? { code: 500, text: "boom" } : undefined), "500", 1],
    ["media null", (req) => (req.url.includes("/media") ? null : undefined), "0", 1],
    ["media not JSON", (req) => (req.url.includes("/media") ? { code: 200, text: "<html>" + SRC(ID1) } : undefined), "host", 1],
    ["media another host", (req) => (req.url.includes("/media") ? { code: 200, text: JSON.stringify({ photoUri: "https://evil.example/a.jpg" }) } : undefined), "host", 1],
    ["media throws", (req) => { if (req.url.includes("/media")) throw new Error("timeout " + SRC(ID1)); }, "0", 1],
  ];
  for (const [what, over, code, counted] of cases) {
    const { fake, ask } = trip();
    google(fake, { over });
    const r = await ask([ID1]);
    assert.deepEqual([r.ok, r.data.on, r.data.photos], [true, true, [{ id: ID1, state: "error" }]], what);
    assert.deepEqual(fake.consoleLines, ["Places: a photo could not be fetched (" + code + ")"], what);
    assert.equal(fake.logged.length, 0, what);
    assert.equal(used(fake) ? used(fake).n : 0, counted, what + ": counted");
  }
});

test("the lock busy while counting: error, no media request, nothing counted", async () => {
  let busy = false;
  const { fake, ask } = trip({ lockFails: () => busy });
  busy = true;
  const r = await ask([ID1]);
  assert.deepEqual(r.data.photos, [{ id: ID1, state: "error" }]);
  assert.deepEqual(kinds(fake), ["details"]);
  assert.equal(used(fake), null);
  assert.deepEqual(fake.consoleLines, ["Places: a photo could not be fetched (busy)"]);
});

test("one person's twenty-first ask in ten minutes is cap with no request; another person's still works", async () => {
  const { fake, ask } = trip();
  google(fake, { known: [] }); // every place a 404: asks cost nothing here
  for (let i = 0; i < 20; i++) assert.equal((await ask([ID1])).data.photos[0].state, "none", "ask " + (i + 1));
  const n = fake.places.calls.length;
  const r = await ask([ID1, ID2]);
  assert.deepEqual(r.data.photos, [{ id: ID1, state: "cap" }, { id: ID2, state: "cap" }]);
  assert.equal(fake.places.calls.length, n, "no request");
  assert.equal((await ask([ID1], "Aron")).data.photos[0].state, "none", "Aron is counted apart");
  assert.equal(fake.places.calls.length, n + 1);
  // The count is kept in the script cache only, under a hash of the name.
  const mine = Object.keys(fake.cache).filter((k) => k.indexOf("MP_") === 0);
  assert.equal(mine.length, 2);
  for (const k of mine) {
    assert.match(k, /^MP_[0-9a-f]{16}_\d+$/);
    assert.match(fake.cache[k], /^\d+$/);
  }
});

test("who may ask: a person's own link only; the shared key gets the Photos sentence; the check key, the connector and a look-only link are refused before Places.js runs; none of them causes a fetch", async () => {
  const { fake } = trip();
  const shared = await fake({ key: "test-key", action: "mealPhoto", args: { ids: [ID1] } });
  assert.deepEqual([shared.ok, shared.error, shared.message], [false, "bad_input", "Photos are for the people on the trip, on their own link."]);
  const check = await fake({ key: CHECK_KEY, action: "mealPhoto", args: { ids: [ID1] } });
  assert.deepEqual([check.ok, check.error, check.message], [false, "bad_input", "This key can only read the trip."]);
  const claude = await fake.claude("mealPhoto", { ids: [ID1] });
  assert.deepEqual([claude.ok, claude.error], [false, "bad_input"]);
  const viewer = await fake({ key: fake.viewerKey("Nana"), action: "mealPhoto", args: { ids: [ID1] } });
  assert.deepEqual([viewer.ok, viewer.error], [false, "bad_input"]);
  assert.equal(fake.places.calls.length, 0);
  assert.equal(used(fake), null);
});

test("bad input: no ids, three ids, a repeat, a number", async () => {
  const { fake, keys } = trip();
  for (const args of [{}, { ids: [ID1, ID2, ID3] }, { ids: [ID1, ID1] }, { ids: [7] }, { ids: ID1 }]) {
    const r = await fake({ key: keys.Mika, action: "mealPhoto", args });
    assert.deepEqual([r.ok, r.error, r.message], [false, "bad_input", "That request didn’t come through properly."], JSON.stringify(args));
  }
  assert.equal(fake.places.calls.length, 0);
});

test("nothing is kept: after good photos, dump Script Properties, the script cache, every tab, the Log, Logger and console lines: no photo name, no photo address, no author's name, no key; PLACES_USED holds only two dates and two numbers", async () => {
  const { fake, ask } = trip();
  await ask([ID1, ID2]);
  await ask([ID1], "Aron");
  google(fake, { over: (req) => (req.url.includes("/media") ? { code: 200, text: JSON.stringify({ photoUri: "https://evil.example/" + ref(ID1) }) } : undefined) });
  await ask([ID2]);
  await fake({ key: fake.personKey("Tess"), action: "load", args: {} });
  const { PLACES_KEY, ...props } = fake.props; // the key's own place, set by the owner
  assert.equal(PLACES_KEY, PKEY);
  const dump = JSON.stringify([props, fake.cache, fake.tables, fake.logged, fake.consoleLines]);
  for (const bad of [PKEY, "googleusercontent", "/photos/", ref(ID1), ref(ID2), "Aya K.", "contrib", "maps/place"]) assert.equal(dump.includes(bad), false, bad);
  const u = JSON.parse(fake.props.PLACES_USED);
  assert.deepEqual(Object.keys(u).sort(), ["day", "m", "month", "n"]);
  assert.match(u.day, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(u.month, /^\d{4}-\d{2}$/);
  assert.equal(Number.isInteger(u.n) && Number.isInteger(u.m), true);
  assert.equal(u.n, 4);
});

test("load is unchanged but for placeId: a person's meals carry placeId; a bad place_id cell is \"\"; no key, count or cap is in any load", async () => {
  const { fake, keys, ask } = trip({ meals: [...MEALS, row({ meal: "breakfast", place_id: "bad id with spaces" })] });
  fake.props.PLACES_DAY_CAP = "30";
  await ask([ID1]);
  const d = (await fake({ key: keys.Mika, action: "load", args: {} })).data;
  assert.deepEqual(d.meals.map((m) => [m.meal, m.rank, m.placeId]), [["breakfast", 1, ""], ["lunch", 1, ID1], ["lunch", 2, ID2], ["dinner", 1, ""]]);
  for (const env of [d, (await fake({ key: "test-key", action: "load", args: {} })).data, (await fake({ key: CHECK_KEY, action: "load", args: {} })).data]) {
    const text = JSON.stringify(env);
    for (const bad of [PKEY, "PLACES", "places_used", "googleusercontent"]) assert.equal(text.includes(bad), false, bad);
  }
});

// ---------- fillMealPlaces ----------

const FILL = [
  row({ name: "One Match", name_jp: "", maps_q: "一致 駅前", place_id: "" }), // row 2
  row({ rank: "2", name: "Two Matches", name_jp: "二つ", maps_q: "", place_id: "" }), // row 3
  row({ meal: "dinner", name: "Nothing", name_jp: "", maps_q: "なし", place_id: "" }), // row 4
  row({ meal: "breakfast", name: "Errs", name_jp: "", maps_q: "エラー", place_id: "" }), // row 5
  row({ date: "2037-12-13", meal: "lunch", status: "included", name: "With the room", name_jp: "", maps_q: "" }), // row 6
  row({ date: "2037-12-13", meal: "dinner", name: "Has An Id", place_id: ID3 }), // row 7
  row({ date: "2037-12-14", meal: "dinner", name: "", name_jp: "", maps_q: "" }), // row 8
  row({ date: "2037-12-15", meal: "dinner", name: "Same Words", name_jp: "", maps_q: "一致 駅前", place_id: "" }), // row 9
];
const FOUND = { "一致 駅前": [ID1], "二つ": [ID1, ID2], "なし": [] };
// The meal days' points in Days (made up): Dec 12 and Dec 15 at one spot; every other day none.
const SPOT = { lat: "35.6812", lng: "139.7671" };
const POINTS = { ...PLAN.days, "2037-12-12": { ...PLAN.days["2037-12-12"], ...SPOT }, "2037-12-15": { ...(PLAN.days["2037-12-15"] || {}), ...SPOT } };
const BOX = { rectangle: { low: { latitude: 35.1812, longitude: 139.2671 }, high: { latitude: 36.1812, longitude: 140.2671 } } };
const fillTrip = (over = {}) => trip({ meals: FILL, days: POINTS, ...over });
// Where each place is (Place Details, mask id,location): ID1 inside BOX.
const WHERE = { [ID1]: { latitude: 35.7, longitude: 139.8 }, [ID2]: { latitude: 35.6, longitude: 139.7 } };
function searchGoogle(fake, { during = null, where = WHERE } = {}) {
  fake.places.answer = (req) => {
    const det = req.url.indexOf(HOST + "places/") === 0 ? req.url.slice((HOST + "places/").length) : null;
    if (det !== null && req.method === "get") {
      if (!where[det]) return { code: 404, text: "{}" };
      return { code: 200, text: JSON.stringify({ id: det, location: where[det] }) };
    }
    if (req.url !== HOST + "places:searchText") return { code: 404, text: "{}" };
    if (during) during();
    const q = JSON.parse(req.payload).textQuery;
    if (q === "エラー") return { code: 503, text: "unavailable" };
    return { code: 200, text: JSON.stringify(FOUND[q] && FOUND[q].length ? { places: FOUND[q].map((id) => ({ id })) } : {}) };
  };
}

test("fillMealPlaces: one match is written and the revision moves once; two matches, none and an error write nothing; a status row, a row with an id and a row with no words are skipped; the same words are asked once; the request is POST places:searchText with mask places.id, no region or language bias (MAT is the base for trips outside Japan) and the day's ±0.5° box as a location restriction; the single match's place is checked inside that box (Place Details, mask id,location, once per place and box) before it is written; no log line holds a shop's name or the key", () => {
  const { fake } = fillTrip();
  searchGoogle(fake);
  const rev = fake.props.REV;
  const logRows = fake.tables.Log.length;
  fake.world.fillMealPlaces();
  const ids = fake.tables.Meals.map((r) => r.place_id || "");
  assert.deepEqual(ids, [ID1, "", "", "", "", ID3, "", ID1]);
  assert.equal(Number(fake.props.REV), Number(rev) + 1, "moved once");
  const asked = fake.places.calls.map((c) => [c.method, c.url, c.headers["X-Goog-FieldMask"], c.payload ? JSON.parse(c.payload) : null]);
  assert.deepEqual(asked, [
    ["post", HOST + "places:searchText", "places.id", { textQuery: "一致 駅前", pageSize: 2, locationRestriction: BOX }],
    ["post", HOST + "places:searchText", "places.id", { textQuery: "二つ", pageSize: 2, locationRestriction: BOX }],
    ["post", HOST + "places:searchText", "places.id", { textQuery: "なし", pageSize: 2, locationRestriction: BOX }],
    ["post", HOST + "places:searchText", "places.id", { textQuery: "エラー", pageSize: 2, locationRestriction: BOX }],
    ["get", HOST + "places/" + ID1, "id,location", null],
  ]);
  const check = (id) => "https://www.google.com/maps/search/?api=1&query=Google&query_place_id=" + id;
  assert.deepEqual(fake.logged, [
    "Row 2: filled. Check it: " + check(ID1),
    "Row 3: more than one place matches, nothing written. If this is the one, type its id into place_id: " + ID1 + " (check: " + check(ID1) + ")",
    "Row 4: no place found. Make maps_q more exact, or type the place id.",
    "Row 5: Google did not answer (503). Run it again later.",
    "Row 9: filled. Check it: " + check(ID1),
    "2 filled, 1 to check by hand, 1 not found, 1 failed. 3 still blank.",
  ]);
  for (const line of [...fake.logged, ...fake.consoleLines]) {
    for (const bad of [PKEY, "One Match", "Two Matches", "一致", "二つ", "なし", "Errs", "Same Words"]) assert.equal(line.includes(bad), false, line);
  }
  assert.equal(fake.tables.Log.length, logRows, "no Log row");
});

test("fillMealPlaces: no key or no column says so and looks nothing up; a row that changed between the lookup and the write is skipped; a busy lock says so", () => {
  let t = trip({ key: null, meals: FILL });
  t.fake.world.fillMealPlaces();
  assert.deepEqual(t.fake.logged, ["PLACES_KEY is not set. Nothing was looked up."]);
  assert.equal(t.fake.places.calls.length, 0);

  t = trip({ meals: FILL.map(({ place_id, ...r }) => r), missingColumns: ["Meals.place_id"] });
  t.fake.world.fillMealPlaces();
  assert.deepEqual(t.fake.logged, ["The Meals tab has no place_id column. Run migrate first."]);
  assert.equal(t.fake.places.calls.length, 0);

  t = fillTrip();
  const rev = t.fake.props.REV;
  // Someone retypes row 2's words while the lookups run.
  searchGoogle(t.fake, { during: () => { t.fake.tables.Meals[0].maps_q = "一致 別の店"; } });
  t.fake.world.fillMealPlaces();
  assert.equal(t.fake.tables.Meals[0].place_id || "", "", "row 2 changed: not written");
  assert.equal(t.fake.tables.Meals[7].place_id, ID1, "row 9 still filled");
  assert.ok(t.fake.logged.includes("Row 2: the row changed while this ran. Run it again."));
  assert.equal(t.fake.logged[t.fake.logged.length - 1], "1 filled, 1 to check by hand, 1 not found, 1 failed. 4 still blank.");
  assert.equal(Number(t.fake.props.REV), Number(rev) + 1);

  let busy = false;
  t = fillTrip({ lockFails: () => busy });
  searchGoogle(t.fake);
  busy = true;
  const rev2 = t.fake.props.REV;
  t.fake.world.fillMealPlaces();
  assert.deepEqual(t.fake.logged, ["The app is busy saving. Run it again in a moment."]);
  assert.deepEqual(t.fake.tables.Meals.map((r) => r.place_id || ""), ["", "", "", "", "", ID3, "", ""]);
  assert.equal(t.fake.props.REV, rev2);
});

test("fillMealPlaces: a row whose day has no point in Days is not looked up and nothing is written, with the reason logged; the same words on a day with a point are asked inside that day's box", () => {
  const days = { ...POINTS, "2037-12-15": { ...(PLAN.days["2037-12-15"] || {}), lat: "", lng: "" } };
  const { fake } = fillTrip({ days });
  searchGoogle(fake);
  fake.world.fillMealPlaces();
  assert.deepEqual(fake.tables.Meals.map((r) => r.place_id || ""), [ID1, "", "", "", "", ID3, "", ""], "row 9 (Dec 15, no point) not written");
  const bodies = fake.places.calls.filter((c) => c.method === "post").map((c) => JSON.parse(c.payload));
  assert.equal(bodies.length, 4, "row 9 not asked");
  for (const b of bodies) assert.deepEqual(b.locationRestriction, BOX, "every lookup is held to the day's box");
  assert.ok(fake.logged.includes("Row 9: its day (2037-12-15) has no lat and lng in Days, so nothing was looked up. Add the day\u2019s point, or type the place id."), fake.logged.join("\n"));
  assert.equal(fake.logged[fake.logged.length - 1], "1 filled, 1 to check by hand, 1 not found, 1 failed, 1 with no day point. 4 still blank.");
});

test("fillMealPlaces: the same words on two days with different points are asked once for each box", () => {
  const days = { ...POINTS, "2037-12-15": { ...(PLAN.days["2037-12-15"] || {}), lat: "43.0618", lng: "141.3545" } };
  const { fake } = fillTrip({ days });
  searchGoogle(fake);
  fake.world.fillMealPlaces();
  const same = fake.places.calls.filter((c) => c.method === "post").map((c) => JSON.parse(c.payload)).filter((b) => b.textQuery === "一致 駅前");
  assert.deepEqual(same.map((b) => b.locationRestriction), [BOX, { rectangle: { low: { latitude: 42.5618, longitude: 140.8545 }, high: { latitude: 43.5618, longitude: 141.8545 } } }]);
});

test("fillMealPlaces: a single match whose place lies outside the day's area writes nothing and says so (no position in the log); one Google gives no position for writes nothing", () => {
  // Row 2 (Dec 12) and row 9 (Dec 15, a point in Sapporo, made up): the same shop, found once in each box.
  const days = { ...POINTS, "2037-12-15": { ...(PLAN.days["2037-12-15"] || {}), lat: "43.0618", lng: "141.3545" } };
  let t = fillTrip({ days });
  searchGoogle(t.fake);
  const rev = t.fake.props.REV;
  t.fake.world.fillMealPlaces();
  assert.deepEqual(t.fake.tables.Meals.map((r) => r.place_id || ""), [ID1, "", "", "", "", ID3, "", ""], "row 9: the one match is in Tokyo, not near the Dec 15 point");
  const check = (id) => "https://www.google.com/maps/search/?api=1&query=Google&query_place_id=" + id;
  assert.ok(t.fake.logged.includes("Row 9: the one place found is outside the day\u2019s area, nothing written. If it is the right one, type its id into place_id: " + ID1 + " (check: " + check(ID1) + ")"), t.fake.logged.join("\n"));
  assert.equal(t.fake.logged[t.fake.logged.length - 1], "1 filled, 1 to check by hand, 1 not found, 1 failed, 1 outside the day\u2019s area. 4 still blank.");
  assert.deepEqual(t.fake.places.calls.filter((c) => c.method === "get").map((c) => [c.url, c.headers["X-Goog-FieldMask"]]), [[HOST + "places/" + ID1, "id,location"], [HOST + "places/" + ID1, "id,location"]], "checked once per box");
  for (const line of t.fake.logged) for (const bad of ["35.7", "139.8", "43.0618", "141.3545"]) assert.equal(line.includes(bad), false, line);
  assert.equal(Number(t.fake.props.REV), Number(rev) + 1);

  // Every single match outside: nothing written, the revision stays.
  t = fillTrip();
  searchGoogle(t.fake, { where: { [ID1]: { latitude: 34.69, longitude: 135.5 } } });
  const rev2 = t.fake.props.REV;
  t.fake.world.fillMealPlaces();
  assert.deepEqual(t.fake.tables.Meals.map((r) => r.place_id || ""), ["", "", "", "", "", ID3, "", ""]);
  assert.equal(t.fake.props.REV, rev2);
  assert.equal(t.fake.logged[t.fake.logged.length - 1], "0 filled, 1 to check by hand, 1 not found, 1 failed, 2 outside the day\u2019s area. 5 still blank.");

  // No position, another id, or no answer from Place Details: nothing written.
  for (const answer of [{ code: 200, text: JSON.stringify({ id: ID1 }) }, { code: 200, text: JSON.stringify({ id: ID2, location: WHERE[ID1] }) }, { code: 200, text: "not json" }, { code: 503, text: "x" }]) {
    t = fillTrip();
    searchGoogle(t.fake);
    const search = t.fake.places.answer;
    t.fake.places.answer = (req) => (req.method === "get" ? answer : search(req));
    t.fake.world.fillMealPlaces();
    assert.deepEqual(t.fake.tables.Meals.map((r) => r.place_id || ""), ["", "", "", "", "", ID3, "", ""], answer.text);
    assert.ok(t.fake.logged.includes("Row 2: Google gave no position for the one place found, nothing written. Run it again later."), t.fake.logged.join("\n"));
  }
});

test("placesInside: a point inside the box, edges included; across 180; outside or unreadable is false", () => {
  assert.equal(L.placesInside(BOX, 35.7, 139.8), true);
  assert.equal(L.placesInside(BOX, 35.1812, 140.2671), true, "edges");
  assert.equal(L.placesInside(BOX, 34.69, 135.5), false);
  assert.equal(L.placesInside(BOX, 35.7, 140.3), false);
  const wrap = L.placesBox("0", "179.8");
  assert.equal(L.placesInside(wrap, 0.1, -179.9), true);
  assert.equal(L.placesInside(wrap, 0.1, 179.5), true);
  assert.equal(L.placesInside(wrap, 0.1, 0), false);
  for (const [a, b] of [["35.7", 139.8], [NaN, 139.8], [null, null], [35.7, Infinity]]) assert.equal(L.placesInside(BOX, a, b), false, a + "," + b);
  assert.equal(L.placesInside(null, 35.7, 139.8), false);
});

test("placesBox: ±0.5° around a point, rounded; latitude held inside ±90, longitude wraps across 180; no point or a bad one is null", () => {
  assert.deepEqual(L.placesBox("35.6812", "139.7671"), BOX);
  assert.deepEqual(L.placesBox("-89.8", "179.8"), { rectangle: { low: { latitude: -90, longitude: 179.3 }, high: { latitude: -89.3, longitude: -179.7 } } });
  assert.deepEqual(L.placesBox("0", "-179.9"), { rectangle: { low: { latitude: -0.5, longitude: 179.6 }, high: { latitude: 0.5, longitude: -179.4 } } });
  for (const [a, b] of [["", ""], ["35.6", ""], ["", "139.7"], ["abc", "1"], ["91", "0"], ["0", "181"], [null, undefined], ["1e2", "3"]]) assert.equal(L.placesBox(a, b), null, a + "," + b);
});

test("appsscript.json still asks for exactly its three permissions and one advanced service", () => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "backend", "appsscript.json"), "utf8"));
  assert.deepEqual(m.oauthScopes, ["https://www.googleapis.com/auth/spreadsheets.currentonly", "https://www.googleapis.com/auth/script.external_request", "https://www.googleapis.com/auth/spreadsheets"]);
  assert.deepEqual(m.dependencies, { enabledAdvancedServices: [{ userSymbol: "Sheets", version: "v4", serviceId: "sheets" }] });
});
