/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// How long one to four phones need until all of the optional section is on
// them, when they open it within a minute: the phone's own js/wrapped.js and
// the real backend files, on a clock of their own. Run by hand, not a test:
//   node tests/wrapped-minutes.mjs
// The pack is made up and has the size of a real one. What a request takes is
// assumed (TIMES), never measured: no live backend is asked anything.
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { createWrapped } from "../js/wrapped.js";

const require = createRequire(import.meta.url);
const P = require("../backend/Pure.js");
const { createFakeBackend } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");

// Seconds: the script's start and its checks; one read of a book; a piece got
// from the cache; a piece put there; the answer's way to the phone.
const TIMES = {
  usual: { start: 0.9, read: 1.4, get: 0.3, put: 0.4, down: 0.8 },
  slow: { start: 1.5, read: 3, get: 0.6, put: 0.8, down: 1.5 },
};
const STARTS = [0, 15, 30, 45]; // how far into a minute of the clock the first one opens it
const GAP = 15; // seconds between one phone and the next

const WAYS = {
  before: { cache: false, room: (used, who, n) => (who === "photos" ? used.photos + n <= 30 : used.wrapped + n <= 20) },
  "A only": { cache: true, room: (used, who, n) => (who === "photos" ? used.photos + n <= 30 : used.wrapped + n <= 20) },
  "A and B": { cache: true, room: null },
};

const idOf = (b) => crypto.createHash("sha256").update(b).digest("hex").slice(0, 32);

// 18 pieces of video, 52 pictures, 20 trees, styles, two fonts, and a card's own video of 6 pieces.
function makePack() {
  const assets = {};
  let made = 0;
  const keep = (bytes, head = "") => {
    const buf = Buffer.alloc(bytes, "filler " + made++ + " ");
    buf.write(head, 0, "latin1");
    const id = idOf(buf);
    assets[id] = buf;
    return { id, bytes };
  };
  const pics = Array.from({ length: 52 }, (_, i) => keep(45000 + i * 3750, "\xff\xd8\xff\xe0"));
  const cards = Array.from({ length: 20 }, (_, i) => ({ id: "c" + String(i + 1).padStart(2, "0"), steps: 0, flash: 0, tree: keep(3000), pics: pics.filter((_, k) => k % 20 === i).map((p) => ({ ...p })), viewer: true, who: "" }));
  cards[1].clip = { ...keep(4700000), secs: 15.8, w: 720, h: 1280, viewer: true };
  const pack = {
    label: "Ferry, wrapped", piece: P.WRAPPED_LIMITS.pieceChars,
    title: { word: "FERRY", side: "made up", name: "The Ferry", dates: "2037" },
    poster: { w: 540, h: 960, data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(300, 5)]).toString("base64") },
    video: { ...keep(14256000), secs: 76, w: 720, h: 1280 },
    css: keep(30000),
    fonts: [400, 700].map((w) => ({ ...keep(60000), family: "Ferry Sans", weight: String(w), stretch: "100%", style: "normal" })),
    cards,
  };
  pack.v = idOf(Buffer.from(JSON.stringify(pack))).slice(0, 12);
  return { pack, assets };
}

async function settle() {
  for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
}

// -> { secs: [each phone's time], asked: requests to Sheets, most: in one minute, longest: the longest script run, atOnce, entries }
async function run(made, way, phones, into, T, gap = GAP) {
  const events = [];
  let t = 1e12 - (1e12 % 600000) + into * 1000;
  let order = 0;
  const at = (ms, fn) => events.push({ ms, fn, n: order++ });
  const fake = createFakeBackend({ ...PLAN, wrapped: { switch: "all", ...made } });
  const w = fake.world;
  w.clockMs_ = () => t;
  if (way.room) w.sheetsRoom = way.room;
  const minutes = {};
  let cost = null; // of the request being answered
  const batchGet = w.Sheets.Spreadsheets.Values.batchGet;
  w.Sheets.Spreadsheets.Values.batchGet = (...a) => {
    cost.reads++;
    const m = Math.floor(t / 60000);
    minutes[m] = (minutes[m] || 0) + 1;
    return batchGet(...a);
  };
  const get = w.cacheGetAll_;
  const put = w.cachePutAll_;
  w.cacheGetAll_ = (keys) => {
    if (!way.cache) return {};
    const got = get(keys);
    if (Object.keys(got).length) cost.gets++; // nothing there: no time to speak of
    return got;
  };
  // There for the others only once the book has been read and the entries put.
  w.cachePutAll_ = (values, secs) => {
    if (!way.cache) return;
    cost.puts++;
    at(t + (T.start + cost.reads * T.read + T.put) * 1000, () => put(values, secs));
  };
  let running = 0;
  let atOnce = 0;
  let longest = 0;
  const word = { on: true, v: made.pack.v, label: made.pack.label, title: made.pack.title };
  const names = ["Mika", "Aron", "Tess"];
  const keys = [...names.map((n) => fake.personKey(n)), fake.viewerKey("Nana")];
  const done = Array(phones).fill(null);
  const all = Array.from({ length: phones }, (_, i) => {
    const api = (action, args) => new Promise((resolve, reject) => {
      const ask = async () => {
        atOnce = Math.max(atOnce, ++running);
        cost = { reads: 0, gets: 0, puts: 0 };
        const r = await fake({ key: keys[i], action, args });
        const secs = T.start + cost.reads * T.read + cost.gets * T.get + cost.puts * T.put;
        longest = Math.max(longest, secs);
        at(t + secs * 1000, () => running--);
        at(t + (secs + (r.ok ? T.down : 0)) * 1000, () => (r.ok ? resolve({ data: r.data }) : reject(Object.assign(new Error(r.error), { code: r.error }))));
      };
      at(t, ask);
    });
    const phone = createWrapped({
      api, storage: { getItem: () => null, setItem() {} }, online: () => true, now: () => t, later: (fn, ms) => at(t + ms, fn),
      digest: async () => null, who: () => "phone " + i, indexedDB: { deleteDatabase() {} },
    });
    const from = t + i * gap * 1000;
    at(from, () => {
      phone.loaded(word);
      phone.first("page");
      phone.start("whole");
    });
    return { phone, from };
  });
  const end = t + 30 * 60000;
  while (done.some((d) => d === null)) {
    events.sort((a, b) => a.ms - b.ms || a.n - b.n);
    const e = events.shift();
    if (!e || e.ms > end) throw new Error("not done in half an hour");
    t = Math.max(t, e.ms);
    await e.fn();
    await settle();
    all.forEach(({ phone, from }, i) => {
      if (done[i] === null && t >= from && phone.complete() === "yes") done[i] = (t - from) / 1000;
    });
  }
  const entries = Object.keys(fake.cache).filter((k) => k.startsWith("wrap_p_")).length;
  return { secs: done, asked: Object.values(minutes).reduce((a, b) => a + b, 0), most: Math.max(...Object.values(minutes)), longest, atOnce, entries };
}

const made = makePack();
const chars = P.wrappedAssets(made.pack).flatMap((a) => P.wrappedPartChars(a.bytes));
console.log("The pack: " + chars.length + " pieces, " + (chars.reduce((a, b) => a + b, 0) / 1e6).toFixed(1) + " million characters");
const span = (list) => Math.round(Math.min(...list)) + " to " + Math.round(Math.max(...list));
for (const [name, T] of Object.entries(TIMES)) {
  console.log("\n" + name + ": " + JSON.stringify(T) + " s; the first phone 0, 15, 30 or 45 s into a minute, the next ones " + GAP + " s apart");
  for (const [label, way] of Object.entries(WAYS)) {
    for (let phones = 1; phones <= 4; phones++) {
      const runs = [];
      for (const into of STARTS) runs.push(await run(made, way, phones, into, T));
      const most = (k) => Math.max(...runs.map((r) => r[k]));
      console.log([label.padEnd(8), phones + (phones > 1 ? " phones" : " phone "), "first done " + span(runs.map((r) => Math.min(...r.secs))) + " s", "last " + span(runs.map((r) => Math.max(...r.secs))) + " s",
        "Sheets " + span(runs.map((r) => r.asked)) + ", " + most("most") + " in a minute", "longest run " + most("longest").toFixed(1) + " s", most("atOnce") + " at once", most("entries") + " entries"].join(" | "));
    }
    const late = await run(made, way, 2, 0, T, 240);
    console.log(label.padEnd(8) + " | the second one four minutes after the first: " + Math.round(late.secs[1]) + " s, Sheets " + late.asked + " for both");
  }
}
