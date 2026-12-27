/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The optional section on a clock of its own: the phone's own js/wrapped.js and the real backend files, with what a
// request takes on the live backend (TIMES). For tests/wrapped-minutes.mjs (by hand) and one test (wrapped.test.js).
// The pack is made up and has the size of a real one. No live backend is asked anything.
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

// Seconds. Measured on 25 December 2026 from a computer on a good line: a question with no piece in its answer 1.9,
// 2.1 and 3.7; one full piece 3.4 and 4.0 from its book, 1.9 and 3.5 from the cache; eight requests side by side no
// slower than one. The script's own start (start, one after another) is measured; how the rest divides is worked out
// from that; that an answer of four pieces grows by these amounts a million characters is assumed.
// host: of the locked files' host (js/wrappedkeep.js) the first byte, one after another, as measured there; and what
// the phone takes to read one it has kept, assumed.
const host = { ttfb: [0.22, 0.16, 0.32, 0.13], phone: 0.004 };
export const TIMES = {
  even: { start: [2], read: 0.8, readM: 0.3, cache: 0.05, cacheM: 0.12, line: 25, host },
  uneven: { start: [3.7, 2.1, 1.9, 2.1], read: 0.8, readM: 0.3, cache: 0.05, cacheM: 0.12, line: 25, host },
  // line: Mbit/s. Or, of a line that changes: [from this many s on, Mbit/s], ...
  "weak line": { start: [2], read: 0.8, readM: 0.3, cache: 0.05, cacheM: 0.12, line: 4, host },
  "line that turns weak": { start: [2], read: 0.8, readM: 0.3, cache: 0.05, cacheM: 0.12, line: [[0, 25], [8, 2]], host },
};

const ORIGIN = "https://app.test";
const BASE = "/paper-boat/";
const idOf = (b) => crypto.createHash("sha256").update(b).digest("hex").slice(0, 32);

// The code of one checkout of this repository.
export async function codeOf(root) {
  const require = createRequire(join(root, "tests", "x.js"));
  return {
    P: require("../backend/Pure.js"), createFakeBackend: require("./fake-backend.cjs").createFakeBackend, plan: require("./fixtures/plan.json"),
    phone: await import(pathToFileURL(join(root, "js/wrapped.js")).href),
    // Not in a checkout from before there were locked files.
    keep: await import(pathToFileURL(join(root, "js/wrappedkeep.js")).href).catch(() => null),
    lock: await import(pathToFileURL(join(root, "js/wrappedlock.js")).href).catch(() => null),
  };
}

// 32.9 MB: 16 pieces of video, 70 pictures, 22 trees, styles, two fonts, and two cards' own videos of 4 and 10 pieces;
// and an extra one of 10.4 MB, where there is such a thing, which nobody asks for here.
export function makePack(P) {
  const assets = {};
  let made = 0;
  const keep = (bytes, head = "") => {
    const buf = Buffer.alloc(bytes, "filler " + made++ + " ");
    buf.write(head, 0, "latin1");
    const id = idOf(buf);
    assets[id] = buf;
    return { id, bytes };
  };
  const pics = Array.from({ length: 70 }, (_, i) => keep(60000 + i * 1500, "\xff\xd8\xff\xe0"));
  const cards = Array.from({ length: 22 }, (_, i) => ({ id: "c" + String(i + 1).padStart(2, "0"), steps: 0, flash: 0, tree: keep(3000), pics: pics.filter((_, k) => k % 22 === i).map((p) => ({ ...p })), viewer: true, who: "" }));
  cards[9].clip = { ...keep(2600000), secs: 15.8, w: 720, h: 1280, viewer: true };
  cards[20].clip = { ...keep(7300000), secs: 38, w: 720, h: 1280, viewer: true };
  const pack = {
    label: "Ferry, wrapped", piece: P.WRAPPED_LIMITS.pieceChars,
    title: { word: "FERRY", side: "made up", name: "The Ferry", dates: "2037" },
    poster: { w: 540, h: 960, data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(300, 5)]).toString("base64") },
    video: { ...keep(12900000), secs: 80, w: 720, h: 1280 },
    css: keep(30000),
    fonts: [400, 700].map((w) => ({ ...keep(60000), family: "Ferry Sans", weight: String(w), stretch: "100%", style: "normal" })),
    cards,
  };
  if (P.WRAPPED_LIMITS.extraPieces) pack.extra = { ...keep(10400000), name: "Kite film", secs: 60, w: 720, h: 1280, viewer: true };
  pack.v = idOf(Buffer.from(JSON.stringify(pack))).slice(0, 12);
  return { pack, assets };
}

async function settle() {
  for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
}

// phones: how many open it, gap s after one another, the first one `into` s into a minute of the clock. full: somebody
// has had all of it before, and the script cache still has it.
// tap: the section has been seen before; Play is tapped so many seconds after the app opened, which first makes a load
// of its own (LOAD_S) and then rests for a moment (STILL_S) before it may be called calm. play is then from the tap on.
// quiet: with nothing on the screen, on its way to opening by itself.
// load: the start's own load takes so many seconds in the backend and brings LOAD_BYTES on the same line; the tab was kept
// from the last start, so its page is tapped after `tap` s (null: never, Days stays), before the load has answered.
// filled is then when the page has its list, play when the video may begin, loaded when the load is here (all from the start).
// -> { play, cards: [when all but the videos is here], all: [each phone's s], sheets: requests to Sheets, minute: the most in one, runs: scripts at once at most,
//      longest: the longest one (s), busy: how often the backend said so, entries: in the cache, twice: pieces that came
//      to a phone again, late: requests given up at 60 s }
// lock: the pack is locked and its files are on their host. kept: what of them this phone has from an earlier visit,
// "none", "openings" (of every video) or "all". host: "up", "down": every file fails after its first-byte time, or "silent":
// it takes the question and never answers. An answer begins behind what the line has to bring before it, the worst there is.
// watch: the video is played from the moment it may, and the phone is told where it is, as the player does.
// With it it goes on until all is here, and the result has beside the rest: host (files asked of it), pieces
// (questions to wrappedPieces), openings (s until every video's opening is here), can ({ what: s until it may begin }).
const [LOAD_S, STILL_S] = [3, 1.5];
export const LOAD_BYTES = 286000; // measured, and as if the line packed none of it
export async function run({ P, createFakeBackend, phone: { createWrapped, createHeadStart, OPEN }, plan, keep: keeping, lock: format }, made, T, { load = null, tap = null, quiet = false, phones = 1, gap = 0, into = 0, full = false, first = "page", photos = 0, lock = false, kept = "none", host = "up", watch = false } = {}) {
  const events = [];
  let t = 1e12 - (1e12 % 600000) + into * 1000;
  let order = 0;
  const at = (ms, fn) => events.push({ ms, fn, n: order++ });
  const fake = createFakeBackend({ ...plan, wrapped: { switch: "all", ...made, ...(lock && { lock: { a: Buffer.alloc(32, 1).toString("base64"), p: Buffer.alloc(32, 2).toString("base64"), base: BASE, on: true } }) } });
  const w = fake.world;
  w.clockMs_ = () => t;
  const names = ["Mika", "Aron", "Tess"];
  const keys = [...names.map((n) => fake.personKey(n)), fake.viewerKey("Nana")];
  let cost = { reads: 0, readM: 0, cache: 0, cacheM: 0 }; // of the request being answered
  const minutes = {};
  let busy = 0;
  const { Values } = w.Sheets.Spreadsheets;
  const { batchGet } = Values;
  Values.batchGet = (...a) => {
    const got = batchGet(...a);
    cost.reads++;
    cost.readM += JSON.stringify(got).length / 1e6;
    const m = Math.floor(t / 60000);
    minutes[m] = (minutes[m] || 0) + 1;
    return got;
  };
  const { cacheGetAll_: get, cachePutAll_: put } = w;
  const weigh = (values) => {
    cost.cache++;
    cost.cacheM += Object.values(values).reduce((n, x) => n + x.length, 0) / 1e6;
  };
  w.cacheGetAll_ = (names) => {
    const got = get(names);
    weigh(got);
    return got;
  };
  if (full) {
    const all = P.wrappedAssets(made.pack).flatMap((a) => P.wrappedPartChars(a.bytes).map((_, n) => [a.id, n]));
    await fake({ key: keys[0], action: "wrapped", args: {} });
    for (let i = 0; i < all.length; i++) {
      if (i % 20 === 19) Object.keys(fake.cache).filter((k) => k.startsWith("wrap_m_")).forEach((k) => delete fake.cache[k]);
      await fake({ key: keys[0], action: "wrappedPieces", args: { v: made.pack.v, want: [all[i]] } });
    }
    Object.keys(fake.cache).filter((k) => k.startsWith("wrap_m_")).forEach((k) => delete fake.cache[k]);
    Object.keys(minutes).forEach((k) => delete minutes[k]);
  }
  if (photos) for (let m = 0; m < 10; m++) w.cachePut_("photo_m_" + (Math.floor(t / 60000) + m), String(photos), 1200);
  // A piece is there for the others only once the script that read it has put it there.
  let later = [];
  w.cachePutAll_ = (values, secs) => {
    weigh(values);
    if (Object.keys(values).some((k) => k.startsWith("wrap_m_"))) put(values, secs);
    else later.push(() => put(values, secs));
  };
  let running = 0;
  let runs = 0;
  let longest = 0;
  let starts = 0;
  let twice = 0;
  let late = 0;
  let seed = 7; // the same chance each time
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const lines = typeof T.line === "number" ? [[0, T.line]] : T.line;
  const start = t;
  let [asked, pieces, firsts] = [0, 0, 0];
  // When a line has brought in bits, beginning at ms.
  const brought = (ms, bits) => {
    for (;;) {
      const s = (ms - start) / 1000;
      const k = lines.findLastIndex(([from]) => s >= from - 1e-9);
      const until = k + 1 < lines.length ? start + lines[k + 1][0] * 1000 : Infinity;
      const takes = bits / (lines[k][1] * 1000);
      if (ms + takes <= until) return ms + takes;
      bits -= (until - ms) * lines[k][1] * 1000;
      ms = until;
    }
  };
  const phoneReady = (x) => x.phone.standing("video").ready;
  const word = { on: true, v: made.pack.v, label: made.pack.label, title: made.pack.title };
  const all = [];
  for (let i = 0; i < phones; i++) all.push((() => {
    let coming = 0; // answers on their way down
    let free = 0; // when this phone's line has brought in what came before
    const came = new Set();
    // The phone's own keeping of the locked files, on this clock: the names are made up and opening takes no time.
    const keep = lock ? (() => {
      const bodies = new Map(); // address -> the file's length
      const named = (v, stream, n) => idOf(Buffer.from([v, stream, n].join("|")));
      const { streams } = format.layout(P.wrappedFor(made.pack, "owner", "", null), new Set(P.wrappedHidden(made.pack)), made.pack.piece / 4);
      const here = new Map(); // what the phone has kept
      for (const s of streams.values()) for (let n = 0; n < s.chunks; n++) {
        const url = ORIGIN + BASE + named(made.pack.v, s.name, n);
        bodies.set(url, Math.min(made.pack.piece / 4, s.bytes - (n * made.pack.piece) / 4) + format.TAG);
        if (kept === "all" || (kept === "openings" && s.name.length > 1 && n < OPEN)) here.set(url, true);
      }
      const answer = (url) => ({ status: 200, arrayBuffer: async () => new ArrayBuffer(bodies.get(url)) });
      const cache = {
        keys: async () => [...here.keys()].map((url) => ({ url })),
        match: (url) => new Promise((resolve) => at(t + T.host.phone * 1000, () => resolve(here.has(url) ? answer(url) : undefined))),
        put: async (url) => { here.set(url, true); }, delete: async (url) => here.delete(url),
      };
      return keeping.createKeep({
        caches: { keys: async () => [], open: async () => cache, delete: async () => true }, origin: ORIGIN, online: () => true, later: (fn, ms) => at(t + ms, fn), cancel: () => {}, now: () => t,
        lib: { TAG: format.TAG, layout: format.layout, baseKeys: async () => ({ a: 1, p: 2 }), chunkName: async (base, v, stream, n) => named(v, stream, n), markOf: async (base) => "mark " + base, open: async (base, v, stream, n, bytes, sealed) => sealed.slice(0, -format.TAG) },
        fetch: (url) => new Promise((resolve, reject) => {
          asked++;
          if (host === "silent") return;
          at(t + T.host.ttfb[firsts++ % T.host.ttfb.length] * 1000, () => {
            if (host === "down") {
              reject(new TypeError("Failed to fetch"));
              return;
            }
            const size = bodies.get(url);
            const from = Math.max(free, t);
            const there = (free = brought(from, size * 8));
            coming++;
            at(there, () => coming--);
            // It comes in eight pieces.
            let k = 0;
            const read = () => new Promise((done) => {
              if (k === 8) {
                done({ done: true });
                return;
              }
              const [a, b] = [Math.floor((size * k) / 8), Math.floor((size * ++k) / 8)];
              at(k === 8 ? there : brought(from, b * 8), () => done({ done: false, value: new Uint8Array(b - a) }));
            });
            at(from, () => resolve({ status: 200, body: { getReader: () => ({ read, cancel: async () => {} }) } }));
          });
        }),
      });
    })() : null;
    const api = (action, args, { timeoutMs = Infinity } = {}) => new Promise((resolve, reject) => {
      if (action === "wrappedPieces") pieces++;
      const asked = t;
      let open = true;
      if (timeoutMs < Infinity) at(t + timeoutMs, () => {
        if (!open) return;
        late++;
        open = false;
        reject(Object.assign(new Error("timeout"), { code: "network" }));
      });
      at(t, async () => {
        runs = Math.max(runs, ++running);
        cost = { reads: 0, readM: 0, cache: 0, cacheM: 0 };
        later = [];
        const r = JSON.parse(JSON.stringify(await fake({ key: keys[i], action, args })));
        const puts = later;
        if (r.error === "busy") busy++;
        const secs = T.start[starts++ % T.start.length] + cost.reads * T.read + cost.readM * T.readM + cost.cache * T.cache + cost.cacheM * T.cacheM;
        longest = Math.max(longest, secs);
        const over = t + secs * 1000;
        const bytes = JSON.stringify(r).length * 0.76; // packed on its way, base64 is little more than what it says
        at(over, () => {
          running--;
          puts.forEach((fn) => fn());
          if (!open) return; // given up: the line is free of it
          // On one that is given up on the way what had come by then was for nothing.
          const from = Math.max(free, t);
          const there = brought(from, bytes * 8);
          free = Math.max(from, Math.min(there, asked + timeoutMs));
          coming++;
          at(there, () => {
            coming--;
            if (!open) return;
            open = false;
            for (const [id, n] of (r.data && r.data.parts) || []) came.has(id + n) ? twice++ : came.add(id + n);
            (r.ok ? resolve({ data: r.data }) : reject(Object.assign(new Error(r.error), { code: r.error })));
          });
        });
      });
    });
    const phone = createWrapped({
      api, storage: { getItem: () => null, setItem() {} }, online: () => true, now: () => t, later: (fn, ms) => at(t + ms, fn),
      digest: async () => null, chance, who: () => "phone " + i, shown: () => (tap === null && !quiet && load === null) || (watch && !!all[i] && all[i].play !== null), loading: () => load !== null && all[i] && all[i].loaded === null, indexedDB: { deleteDatabase() {} }, keep,
    });
    const from = t + i * gap * 1000;
    const open = () => {
      phone.first(first);
      phone.start("whole", { quiet });
    };
    const x = { phone, from: from + (load === null ? tap || 0 : 0) * 1000, play: null, stood: 0, all: null, filled: null, loaded: null, openings: null, cards: null, can: {} };
    if (load !== null) {
      const head = createHeadStart({ wrapped: phone, due: () => !!phone.word(), calm: () => tap === null && x.loaded !== null && t >= from + STILL_S * 1000, saving: () => false, later: (fn, ms) => at(t + ms, fn) });
      let page = false;
      const show = () => {
        page = true;
        phone.first("page");
        phone.start("whole");
      };
      at(from, () => {
        if (phone.soon) phone.soon("", () => {
          if (page) show();
          head.loaded();
        });
      });
      if (tap !== null) at(from + tap * 1000, show);
      at(from + load * 1000, () => {
        // Answers that come together share the line: at worst it waits for as much of each other one as it is itself.
        const there = Math.min(brought(Math.max(free, t), LOAD_BYTES * 8), brought(t, LOAD_BYTES * 8 * (coming + 1)));
        free = brought(Math.max(free, t), LOAD_BYTES * 8);
        at(there, () => {
          x.loaded = t;
          phone.loaded(word);
          if (page) show();
          head.loaded();
        });
      });
    } else if (tap === null) at(from, () => {
      phone.loaded(word);
      open();
    });
    else {
      at(from + LOAD_S * 1000, () => {
        phone.loaded(word);
        if (createHeadStart) createHeadStart({ wrapped: phone, due: () => true, calm: () => t >= from + (LOAD_S + STILL_S) * 1000, saving: () => false, later: (fn, ms) => at(t + ms, fn) }).loaded();
      });
      at(from + tap * 1000, open);
    }
    return x;
  })());
  const end = t + 60 * 60000;
  const films = ["video", ...made.pack.cards.filter((c) => c.clip).map((c) => c.id), ...(made.pack.extra ? ["extra"] : [])];
  const done = (x) => (load !== null && !lock ? x.loaded !== null && x.play !== null : x.all !== null && x.play !== null && (load === null || x.loaded !== null));
  while (!all.every(done)) {
    events.sort((a, b) => a.ms - b.ms || a.n - b.n);
    const e = events.shift();
    if (!e || e.ms > end) throw new Error("not done in an hour");
    t = Math.max(t, e.ms);
    await e.fn();
    await settle();
    for (const x of all) {
      if (t < x.from) continue;
      const { video } = x.phone.state();
      const secs = made.pack.video.secs;
      if (x.filled === null && x.phone.state().v) x.filled = t;
      if (x.play === null && (tap === null || load !== null ? video.ready : phoneReady(x))) x.play = t;
      // How long the video, played from the moment it may, has had to stand still for more of it.
      if (x.play !== null && x.had !== undefined && video.have > x.had) x.stood = Math.max(x.stood, (t - x.play) / 1000 - (x.had / video.pieces) * secs);
      x.had = video.have;
      if (watch && x.play !== null) x.phone.playing("video", Math.min((t - x.play) / 1000, secs));
      if (x.cards === null && x.phone.standing("cards").ready) x.cards = t;
      if (x.all === null && x.phone.complete() === "yes") x.all = t;
      if (lock) {
        const at = films.map((what) => [what, x.phone.standing(what)]);
        for (const [what, s] of at) if (s.ready && !(what in x.can)) x.can[what] = Math.round((t - x.from) / 100) / 10;
        if (x.openings === null && at.every(([, s]) => s.have >= Math.min(OPEN, s.pieces || Infinity))) x.openings = t;
      }
    }
  }
  const of = (k) => all.map((x) => x[k] === null ? null : Math.round((x[k] - x.from) / 100) / 10);
  return {
    play: of("play"), all: of("all"), filled: of("filled"), cards: of("cards"), loaded: of("loaded"), stood: Math.max(0, ...all.map((x) => x.stood)), sheets: Object.values(minutes).reduce((a, b) => a + b, 0), minute: Math.max(0, ...Object.values(minutes)),
    runs, longest, busy, twice, late, entries: Object.keys(fake.cache).filter((k) => /^wrap_[pl]_/.test(k)).length,
    ...(lock && { host: asked, pieces, openings: of("openings"), can: all.map((x) => x.can) }),
  };
}
