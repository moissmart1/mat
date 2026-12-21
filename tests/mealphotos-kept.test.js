/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// No Places key, photo name or photo address is ever kept (meal pick photos,
// backend/Places.js and js/views/mealsheet.js). Google does not allow a photo
// to be stored, and the key belongs in Script Properties only. A real store
// over stand-in storage, then the source of the phone and of Places.js.
// Every place, photo, author and key here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createApi } from "../js/api.js";
import { createStore } from "../js/store.js";

const require = createRequire(import.meta.url);
const { createFakeBackend } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const ID = "ChIJmadeupKiriSoba0000000001";
const PKEY = "places-key-made-up";
const HOST = "https://places.googleapis.com/v1/";
const REF = "AXmadeupPhotoRefKiriSoba0000000001";
const NAME = "places/" + ID + "/photos/" + REF;
const SRC = "https://lh3.googleusercontent.com/place-photos/madeup-kiri-0001=s800";
const AUTHOR = "Aya Madeup-Photographer";
const PAGE = "https://www.google.com/maps/place//data=!3m4!1e2!3m2!1sMadeUpKiri!2e10";
const NOW = Date.UTC(2037, 11, 12, 3);

function memStorage(init = {}) {
  const map = new Map(Object.entries(init));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
}

// The plan kept in IndexedDB (js/plankeep.js), as the store tests' stand-in: every text put is kept.
function planKeep() {
  const k = { texts: [], rec: null };
  return Object.assign(k, {
    async get() { return k.rec; },
    async put(t) { k.texts.push(String(t)); k.rec = String(t); return true; },
    async drop() { k.rec = null; },
    async wipe() { k.rec = null; },
    restart() {},
  });
}

function phone({ full = false } = {}) {
  const fake = createFakeBackend({ ...PLAN, meals: [{ date: "2037-12-12", meal: "lunch", rank: "1", name: "Kiri Soba", name_jp: "霧そば", place_id: ID }] }, { clock: () => new Date(NOW).toISOString() });
  fake.props.PLACES_KEY = PKEY;
  fake.places.answer = (req) => {
    if (req.url === HOST + "places/" + ID) return { code: 200, text: JSON.stringify({ id: ID, photos: [{ name: NAME, authorAttributions: [{ displayName: AUTHOR, uri: "//maps.google.com/maps/contrib/101234567890123456789" }], googleMapsUri: PAGE }] }) };
    if (req.url.indexOf(HOST + NAME + "/media") === 0) return { code: 200, text: JSON.stringify({ name: NAME, photoUri: SRC }) };
    return { code: 404, text: "{}" };
  };
  const key = fake.personKey("Mika");
  const storage = memStorage({ "mat.key": key, "mat.me": "Mika" });
  if (full) {
    const save = storage.setItem;
    storage.setItem = (k, v) => {
      if (k === "mat.cache") throw new Error("QuotaExceededError");
      save(k, v);
    };
  }
  const fetchImpl = async (url, init) => ({ ok: true, status: 200, text: async () => JSON.stringify(await fake(JSON.parse(init.body))) });
  const api = createApi({ url: "https://example.test/exec", getKey: () => storage.getItem("mat.key"), getActor: () => storage.getItem("mat.me"), fetchImpl, isOnline: () => true });
  const pk = planKeep();
  const store = createStore({ api, storage, now: () => NOW, wait: async () => {}, planKeep: pk });
  return { fake, storage, store, pk };
}

const BAD = ["googleusercontent", "/photos/", REF, AUTHOR, PAGE, "contrib", PKEY];

for (const full of [false, true]) {
  test("a store: after mealPhotos, a load and a save of the plan" + (full ? " (kept in IndexedDB)" : "") + ", nothing kept holds a photo, its author, its page or the key", async () => {
    const p = phone({ full });
    await p.store.boot();
    await p.store.idle();
    assert.equal(p.store.state.status, "ready");
    assert.equal(p.store.state.meals[0].placeId, ID, "the place id is in the plan");
    const got = await p.store.mealPhotos([ID]);
    assert.equal(got.on, true);
    assert.equal(got.photos[0].src, SRC, "the photo came through");
    await p.store.refresh();
    await p.store.idle();
    const kept = [...p.storage.map.entries()].map(([k, v]) => k + "=" + v).join("\n");
    const state = JSON.stringify(p.store.state);
    if (full) assert.ok(p.pk.texts.length > 0, "the plan went to IndexedDB");
    else assert.ok(p.storage.getItem("mat.cache"), "the plan is in localStorage");
    for (const bad of BAD) {
      assert.equal(kept.includes(bad), false, "localStorage holds " + bad);
      assert.equal(p.pk.texts.some((t) => t.includes(bad)), false, "the kept plan holds " + bad);
      assert.equal(state.includes(bad), false, "store.state holds " + bad);
    }
    assert.ok(kept.includes(ID) || p.pk.texts.some((t) => t.includes(ID)), "a place id may be kept");
  });
}

// ---------- the phone's source ----------

function walk(dir, out = []) {
  for (const e of readdirSync(new URL("../" + dir, import.meta.url), { withFileTypes: true })) {
    const p = dir + "/" + e.name;
    if (e.isDirectory()) walk(p, out);
    else if (/\.(m?js|cjs|gs)$/.test(e.name)) out.push(p);
  }
  return out;
}

test("the phone: googleusercontent only in js/meals.js, the mealPhoto action only in js/store.js, the slip keeps nothing, and the worker answers nothing for another origin", () => {
  const js = walk("js");
  assert.deepEqual(js.filter((f) => read(f).includes("googleusercontent")), ["js/meals.js"]);
  assert.deepEqual(js.filter((f) => /\bmealPhoto\b/.test(read(f))), ["js/store.js"]);
  const sheet = read("js/views/mealsheet.js");
  for (const word of ["localStorage", "sessionStorage", "indexedDB", "caches", "IDB", "setItem", "document.cookie"]) assert.equal(new RegExp("\\b" + word.replace(".", "\\.") + "\\b").test(sheet), false, word);
  assert.equal(/store\.state(\.\w+|\[[^\]]*\])*\s*(=[^=]|\+=|-=)/.test(sheet), false, "no store.state assignment");
  const used = new Set([...sheet.matchAll(/\bstore\.(\w+)/g)].map((m) => m[1]));
  assert.deepEqual([...used].sort(), ["state", "subscribe"], "the slip only reads the store and listens to it");
  assert.match(read("sw.js"), /\n\s*if \(url\.origin !== self\.location\.origin\) return;\n/);
});

// ---------- the backend's source ----------

const PLACES = read("backend/Places.js");
// The code alone: whole-line comments taken out (Places.js keeps no comment after code on a line).
const CODE = PLACES.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
// Each top-level function's name and body.
const FUNCS = (() => {
  const heads = [...CODE.matchAll(/^function (\w+)\s*\(/gm)].map((m) => ({ name: m[1], at: m.index }));
  return heads.map((h, i) => ({ name: h.name, body: CODE.slice(h.at, i + 1 < heads.length ? heads[i + 1].at : CODE.length) }));
})();
const where = (pattern) => FUNCS.filter((f) => pattern.test(f.body)).map((f) => f.name);
// The argument text of every call to fn( in the code (its declaration left out).
function argsOf(fn) {
  const out = [];
  const re = new RegExp(fn.replace(/[.$]/g, "\\$&") + "\\s*\\(", "g");
  for (const m of CODE.matchAll(re)) {
    if (/function\s+$/.test(CODE.slice(Math.max(0, m.index - 10), m.index))) continue; // a declaration, not a call
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    for (; i < CODE.length && depth > 0; i++) {
      if (CODE[i] === "(") depth++;
      else if (CODE[i] === ")") depth--;
    }
    out.push(CODE.slice(start, i - 1));
  }
  return out;
}

test("Places.js: UrlFetchApp only inside placesFetch_; the only property written is PLACES_USED; the only cache write is the person's count; the only Sheet write is a place_id cell; no key= anywhere", () => {
  assert.ok(FUNCS.length > 10, "the file's functions were found");
  assert.deepEqual(where(/UrlFetchApp/), ["placesFetch_"]);
  assert.equal(argsOf("UrlFetchApp.fetch").length, 1);
  assert.deepEqual(argsOf("setProp_").map((a) => a.split(",")[0].trim()), ['"PLACES_USED"']);
  assert.equal(argsOf("delProp_").length, 0);
  assert.deepEqual(where(/cachePut_\(/), ["placesPersonOver_"]);
  assert.deepEqual(argsOf("cachePut_").map((a) => a.replace(/\s+/g, " ").trim()), ["key, String(n + 1), 660"]);
  assert.match(FUNCS.find((f) => f.name === "placesPersonOver_").body, /var n = Number\(cacheGet_\(key\)\) \|\| 0;/);
  for (const write of ["appendObj_", "appendObjs_", "updateWhere_", "updateById_", "appendLog_", "logAction_", "deleteRowsAt_", "ensureColumns_", "setValue", "setValues", "plannerSetCell_", "plannerAppendRow_"]) {
    assert.equal(new RegExp("\\b" + write + "\\s*\\(").test(CODE), false, write);
  }
  const cells = argsOf("setCellAt_");
  assert.equal(cells.length, 1);
  assert.match(cells[0], /^"Meals", "place_id", /);
  assert.equal(/key=|\?key/i.test(PLACES), false, "no key= or ?key anywhere in the file");
  assert.deepEqual(where(/cacheDrop_\(/), []);
});

test("Places.js logs only its fixed sentences: no src, photoUri, name, by, page, key or a response's text", () => {
  const logs = [...argsOf("Logger.log"), ...argsOf("console.error"), ...argsOf("console.log"), ...argsOf("console.warn"), ...argsOf("console.info")].map((a) => a.replace(/\s+/g, " ").trim());
  const allowed = [
    '"Places: a photo could not be fetched (" + code + ")"',
    '"PLACES_KEY is not set. Nothing was looked up."',
    '"The Meals tab has no place_id column. Run migrate first."',
    '"The app is busy saving. Run it again in a moment."',
    '"Row " + t.row + ": filled. Check it: " + placesCheck_(t.id)',
    '"Row " + t.row + ": more than one place matches, nothing written. If this is the one, type its id into place_id: " + t.found[0] + " (check: " + placesCheck_(t.found[0]) + ")"',
    '"Row " + t.row + ": no place found. Make maps_q more exact, or type the place id."',
    '"Row " + t.row + ": Google did not answer (" + t.code + "). Run it again later."',
    '"Row " + t.row + ": the row changed while this ran. Run it again."',
    '"Row " + t.row + ": its day (" + (t.day || "no date") + ") has no lat and lng in Days, so nothing was looked up. Add the day\\u2019s point, or type the place id."',
    '"Row " + t.row + ": the one place found is outside the day\\u2019s area, nothing written. If it is the right one, type its id into place_id: " + t.found[0] + " (check: " + placesCheck_(t.found[0]) + ")"',
    '"Row " + t.row + ": Google gave no position for the one place found, nothing written. Run it again later."',
    'filled + " filled, " + hand + " to check by hand, " + none + " not found, " + failed + " failed" + (nopoint ? ", " + nopoint + " with no day point" : "") + (outside ? ", " + outside + " outside the day\\u2019s area" : "") + ". " + blank + " still blank."',
  ];
  assert.deepEqual(logs.filter((l) => !allowed.includes(l)), [], "a log line not on the list");
  assert.equal(logs.length, allowed.length, "each sentence once");
  // The one error line is handed a code: a number, "host" or "busy", never anything Google sent.
  const said = FUNCS.find((f) => f.name === "placesSaid_");
  assert.ok(said, "placesSaid_ writes the error line");
  const saidWith = argsOf("placesSaid_").map((a) => a.trim());
  assert.ok(saidWith.length >= 4);
  for (const a of saidWith) assert.match(a, /^(\w+ \? \w+\.code : 0|0|"host"|"busy")$/, a);
  assert.equal(/reportError_/.test(CODE), false, "never through reportError_");
});

test("no file under backend/ or js/ but Places.js names PLACES_KEY", () => {
  const files = [...walk("backend"), ...walk("js")];
  assert.deepEqual(files.filter((f) => read(f).includes("PLACES_KEY")), ["backend/Places.js"]);
});
