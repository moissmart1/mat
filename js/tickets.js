/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The real ticket on a stop, the part with no screen: the limits, what a
// picked file is, shrinking a picture before it is sent, turning a PDF into
// pictures of its pages, the pictures kept on this phone (IndexedDB), and
// fetching the ones this phone does not have yet.
//
// - LIMITS: the backend's own (backend/Pure.js TICKET_LIMITS; a test holds
//   them equal). Both sides check them.
// - sniff(blob): "image/jpeg", "image/png", "application/pdf" or null, from
//   the first bytes only, never the file's name or the type the phone says.
//   An SVG is null: it can carry script, so it is never a ticket.
// - shrink(file) -> { mime, w, h, data, blob }: drawn on a canvas at most
//   LIMITS.maxSide on its longer side (never larger than it was), as JPEG at
//   0.9 (a PNG stays PNG only when that is smaller); when that is still over
//   LIMITS.maxChars, lower quality, then smaller, until it fits. data is
//   base64 (no "data:" head); blob the same bytes.
// - pdfPages(file, { max, each, skipFirst }) -> { pages, total, drawn }: the first `max`
//   pages drawn white-backed at about LIMITS.maxSide, one at a time; with
//   skipFirst, drawing starts at page two and i remains the original zero-based index.
//   With each(canvas, i) every drawn page is handed over and its canvas let go (pages is
//   then empty); total is how many the PDF has. pdf.js (vendor/pdfjs, Apache-2.0, 4.10.38, its LICENSE beside it)
//   is loaded only now, the first time a PDF is picked, and is not in the
//   offline shell: attaching needs signal anyway. shrinkCanvas(canvas) then
//   encodes a page as shrink does.
// - createKeep({ indexedDB }) -> the keep: database "mat-tickets", id ->
//   { type, bytes }. have(id) (at once, from what was kept), get(id) -> Blob
//   or null, put(id, blob) -> true when kept, drop(id), subscribe(fn), wipe() (everything off, database deleted, not opened again),
//   restart() (open again, for a new link).
//   lasting is false when there is no IndexedDB (a private window, blocked):
//   pictures are then kept in memory for this visit only. Nothing throws.
// - aheadPictures(s, nowMs): the pictures still ahead, the first two of
//   fetchOrder's groups (the stay you are in, then from today on): what
//   "ready for no signal" counts (js/ready.js). isFetching(store): a pass runs.
// - fetchMissing(store, keep, { force }): fetches, one at a time, every picture this
//   phone lacks, upcoming stops first (soonest first), then past ones; never
//   two requests at once (a second call joins the first), never while the
//   store is saving, never without signal (and stops when it goes), never
//   before migrate, and not at all when nothing lasts (the stub fetches the
//   one it shows instead). Bytes that are not what their type says are not kept.
// - ticketKinds / ticketMark: what a stop's tickets are ("pp" per-person
//   codes, "one" code for everyone, "pages", "ref" facts only) and whether
//   every picture is on this phone. stayMark: the same for a stay's booking
//   ("pics" or "ref"; a picture on a stay has `stay` instead of `stop`).
// - whoseOf(stop, pics, me, people): whose the stop's ticket is ("mine",
//   "all", "none", "ref"), the seat to print and who holds a code of their own.
// - lineSeatFor(stop, who, people): the booking line's seat on one person's
//   own code (#170): the holder's on the holder's code only; a line naming none
//   of us on every code, said to be all of ours.

// A cycle: plan.js imports ticketMark from here. Use tripNow (and anything
// else from plan.js) only inside functions, never at this module's top level,
// or one of the two load orders throws at load.
import { tripNow } from "./plan.js";

export const LIMITS = { maxSide: 1500, maxChars: 450000, perStop: 8, perTrip: 120, chunk: 45000, fact: 60 };
export const NOT_A_TICKET = "Only a photo, a screenshot or a PDF can be a ticket.";
export const TOO_BIG = "That picture is too big even made smaller. Try a screenshot of just the code.";
export const LOST = "A ticket picture was lost on this phone before it was sent. Add it again.";

const SIGS = { "image/jpeg": [0xff, 0xd8, 0xff], "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] };
const PDF_SIG = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const starts = (head, sig) => sig.every((b, i) => head[i] === b);

export async function sniff(blob) {
  let head;
  try {
    head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  } catch {
    return null;
  }
  if (starts(head, SIGS["image/jpeg"])) return "image/jpeg";
  if (starts(head, SIGS["image/png"])) return "image/png";
  if (starts(head, PDF_SIG)) return "application/pdf";
  return null;
}

// ---------- base64 ----------

export async function toBase64(blob) {
  const b = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

// A Blob of these bytes, when they are well-formed base64 of a JPEG or PNG that is the given type; else null.
export function fromBase64(data, mime) {
  if (typeof data !== "string" || data.length % 4 !== 0 || !B64.test(data) || !SIGS[mime]) return null;
  let raw;
  try {
    raw = atob(data);
  } catch {
    return null;
  }
  const b = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i);
  if (!starts(b, SIGS[mime])) return null;
  return new Blob([b], { type: mime });
}

// Lets go of picture addresses (blob: URLs) of a view about to be drawn again.
// One an <img> is still loading is let go only when that load ends: revoked
// mid-load, the load fails, and Safari logs it (a stub drawn again as its own
// pictures arrived did that: the WebKit run, 2026-12-12). images: the page's
// <img> elements (document.images).
export function letGoUrls(urls, images = [], revoke = (u) => URL.revokeObjectURL(u)) {
  for (const u of urls) {
    const busy = [...images].filter((i) => i && i.src === u && !i.complete);
    if (!busy.length) {
      revoke(u);
      continue;
    }
    let left = busy.length;
    const done = () => {
      if (--left === 0) revoke(u);
    };
    for (const i of busy) {
      i.addEventListener("load", done, { once: true });
      i.addEventListener("error", done, { once: true });
    }
  }
}

// ---------- shrinking ----------

async function decodeInBrowser(blob) {
  if (typeof createImageBitmap === "function") {
    const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
    return { width: bmp.width, height: bmp.height, source: bmp, close: () => bmp.close && bmp.close() };
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight, source: img, close: () => {} };
  } finally {
    setTimeout(() => letGoUrls([url]), 0); // decoded (or refused): nothing is reading it now
  }
}

const browser = {
  decode: decodeInBrowser,
  makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  },
  encode: (canvas, mime, q) =>
    new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(NOT_A_TICKET))), mime, q)),
};

async function encodeSource(source, width, height, tryPng, deps) {
  if (!(width > 0 && height > 0)) throw new Error(NOT_A_TICKET);
  let scale = Math.min(1, LIMITS.maxSide / Math.max(width, height));
  let q = 0.9;
  for (let i = 0; i < 12; i++) {
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const canvas = deps.makeCanvas(w, h);
    const ctx = canvas.getContext("2d");
    // A JPEG has no see-through parts: what was see-through is paper-white, not black.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0, w, h);
    let blob = await deps.encode(canvas, "image/jpeg", q);
    if (tryPng) {
      const png = await deps.encode(canvas, "image/png");
      if (png.size < blob.size) blob = png;
    }
    // This try's canvas is done with: let its memory go (minor 3).
    canvas.width = 0;
    canvas.height = 0;
    // What the canvas really made (a phone that cannot make a JPEG makes a PNG).
    const mime = await sniff(blob);
    if (mime !== "image/jpeg" && mime !== "image/png") throw new Error(NOT_A_TICKET);
    if (4 * Math.ceil(blob.size / 3) <= LIMITS.maxChars) return { mime, w, h, data: await toBase64(blob), blob };
    if (q > 0.65) q = Math.round((q - 0.1) * 10) / 10;
    else scale *= 0.8;
    if (Math.max(width, height) * scale < 300) break;
  }
  throw new Error(TOO_BIG);
}

export async function shrink(file, deps = browser) {
  const type = await sniff(file);
  if (type !== "image/jpeg" && type !== "image/png") throw new Error(NOT_A_TICKET);
  const img = await deps.decode(file);
  try {
    return await encodeSource(img.source, img.width, img.height, type === "image/png", deps);
  } finally {
    if (img.close) img.close();
  }
}

export function shrinkCanvas(canvas, deps = browser) {
  return encodeSource(canvas, canvas.width, canvas.height, false, deps);
}

// ---------- a PDF's pages ----------

let pdfLib = null;
function loadPdf() {
  if (!pdfLib) {
    const base = new URL("../vendor/pdfjs/", import.meta.url);
    pdfLib = import(new URL("pdf.min.mjs", base).href).then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.mjs", base).href;
      return lib;
    });
    pdfLib.catch(() => {
      pdfLib = null;
    });
  }
  return pdfLib;
}

export async function pdfPages(file, { max = LIMITS.perStop, skipFirst = false, each = null } = {}) {
  const lib = await loadPdf();
  const data = new Uint8Array(await file.arrayBuffer());
  // No eval, no scripting, no forms: the PDF is only drawn.
  const doc = await lib.getDocument({ data, isEvalSupported: false, enableXfa: false, stopAtErrors: false, verbosity: lib.VerbosityLevel ? lib.VerbosityLevel.ERRORS : 0 }).promise;
  try {
    const total = doc.numPages;
    const pages = [];
    // One page at a time (minor 3): drawn, handed to each(canvas, index) to be
    // shrunk, then its canvas let go, so 8 pages never sit in memory at once.
    const last = Math.min(total, Math.max(0, max));
    const first = skipFirst ? 2 : 1;
    for (let i = first; i <= last; i++) {
      const page = await doc.getPage(i);
      const one = page.getViewport({ scale: 1 });
      const scale = Math.min(4, LIMITS.maxSide / Math.max(one.width, one.height));
      const vp = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      page.cleanup();
      if (each) {
        try {
          await each(canvas, i - 1);
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      } else pages.push(canvas);
    }
    return { pages, total, drawn: Math.max(0, last - first + 1) };
  } finally {
    doc.destroy();
  }
}

// ---------- the keep ----------

export const OPEN_WAIT_MS = 3000;

// A picture that waits for signal is only on the phone once its keep.put has
// finished: until then its data is in memory, and closing MAT (or a reload)
// loses it. So an add waits for the puts of its waiting pictures (`puts`,
// the promises keep.put returned), at most `ms`: a keep that never answers
// must not hold the add up for long. True only when every put kept its
// picture, in time, in a keep that lasts (IndexedDB, not the memory keep);
// false and the add says to keep MAT open instead of "on this phone".
export function keptOrLate(keep, puts, ms = OPEN_WAIT_MS) {
  if (!puts.length) return Promise.resolve(true);
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  const kept = Promise.all(puts.map((p) => Promise.resolve(p).catch(() => false))).then((all) => all.every((ok) => ok === true) && keep.lasting === true);
  return Promise.race([kept, late]).finally(() => clearTimeout(timer));
}

// After a reopen that did not open either, none is tried for this long: a
// hung IndexedDB must not cost every waiting picture its own wait, nor pile up
// open requests.
export const REOPEN_PAUSE_MS = 60 * 1000;

export function createKeep({ indexedDB = globalThis.indexedDB, name = "mat-tickets", openWaitMs = OPEN_WAIT_MS, now = () => Date.now() } = {}) {
  const STORE = "pics";
  const known = new Set();
  const mem = new Map();
  const subs = new Set();
  let db = null;
  let lasting = false;
  // Set by a wipe (a refused key, Forget this phone): the database is not
  // opened again until restart() (a new link), so a Forget never leaves an
  // empty database open behind its own delete.
  let wiped = false;
  // One per wipe: a put begun before a wipe never lands after it.
  let gen = 0;
  // This browser has no IndexedDB at all: nothing is ever kept past this visit.
  const none = !indexedDB || typeof indexedDB.open !== "function";
  let reopening = null;
  let reopenFailedAt = -Infinity;
  const tell = () => {
    for (const fn of [...subs]) {
      try {
        fn();
      } catch {
        // one view's trouble
      }
    }
  };
  // One request in its own transaction; for a write, done when the transaction is.
  const run = (mode, fn) =>
    new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction(STORE, mode);
      } catch (e) {
        reject(e);
        return;
      }
      let result;
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => {
        result = req.result;
        if (mode === "readonly") resolve(result);
      };
      req.onerror = () => reject(req.error || new Error("IndexedDB"));
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error("IndexedDB"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB"));
    });
  // Opens the database; one that never answers (a known WebKit fault) is
  // given up on after openWaitMs and the pictures are kept in memory instead.
  function open() {
    const mine = gen;
    return (async () => {
      if (wiped || !indexedDB || typeof indexedDB.open !== "function") return;
      try {
        const opened = await new Promise((resolve, reject) => {
          let r;
          const timer = setTimeout(() => reject(new Error("IndexedDB did not answer")), openWaitMs);
          const done = (f) => (v) => {
            clearTimeout(timer);
            f(v);
          };
          try {
            r = indexedDB.open(name, 1);
          } catch (e) {
            done(reject)(e);
            return;
          }
          r.onupgradeneeded = () => {
            const d = r.result;
            if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
          };
          r.onsuccess = () => {
            // Answered after the wait was over: close it, the memory keep is in use.
            if (r.result && late) {
              try { r.result.close(); } catch { /* nothing */ }
              return;
            }
            done(resolve)(r.result);
          };
          r.onerror = done(() => reject(r.error || new Error("IndexedDB")));
          r.onblocked = done(() => reject(new Error("IndexedDB blocked")));
          let late = false;
          setTimeout(() => { late = true; }, openWaitMs);
        });
        if (mine !== gen) {
          try { opened.close(); } catch { /* nothing */ }
          return;
        }
        // Another tab or a deletion wants the database: let go of it at once.
        opened.onversionchange = () => {
          try { opened.close(); } catch { /* nothing */ }
          if (db === opened) {
            db = null;
            lasting = false;
          }
        };
        db = opened;
        const keys = await run("readonly", (st) => st.getAllKeys());
        if (mine !== gen) return;
        for (const k of keys || []) known.add(String(k));
        lasting = true;
        // Views drawn before this (the 券 boxes) look again.
        if (known.size) tell();
      } catch {
        db = null;
        lasting = false;
      }
    })();
  }
  let ready = open();

  return {
    get ready() {
      return ready;
    },
    get lasting() {
      return lasting;
    },
    // The wipe number now: pass it to put so a picture begun before a wipe is not kept after it.
    get gen() {
      return gen;
    },
    // No IndexedDB in this browser at all (not one that is only slow or failing).
    get none() {
      return none;
    },
    // The database did not open (it answered too late, or failed): try once
    // more, for a picture waiting to be sent from it (readKept). Not after a
    // wipe; one try at a time; none for REOPEN_PAUSE_MS after one that failed.
    reopen() {
      if (wiped || db || none) return ready;
      if (reopening) return reopening;
      if (now() - reopenFailedAt < REOPEN_PAUSE_MS) return ready;
      const mine = (ready = open().then(() => {
        if (!db) reopenFailedAt = now();
      }));
      reopening = mine;
      mine.finally(() => {
        if (reopening === mine) reopening = null;
      });
      return mine;
    },
    have: (id) => known.has(id) || mem.has(id),
    async get(id) {
      await ready;
      if (mem.has(id)) return mem.get(id);
      if (!db) return null;
      try {
        const v = await run("readonly", (st) => st.get(id));
        if (v && v.bytes && typeof v.type === "string") return new Blob([v.bytes], { type: v.type });
      } catch {
        // evicted or broken: as if it was never kept
      }
      if (known.delete(id)) tell();
      return null;
    },
    // Refused while wiped (until restart(), a new link), as well as for a
    // picture begun before a wipe (wave C2, V-3).
    async put(id, blob, { gen: at = gen } = {}) {
      if (wiped || at !== gen) return false;
      await ready;
      if (wiped || at !== gen) return false;
      if (!db) {
        mem.set(id, blob);
        tell();
        return true;
      }
      try {
        const bytes = await blob.arrayBuffer();
        if (wiped || at !== gen || !db) return false;
        await run("readwrite", (st) => st.put({ type: blob.type, bytes }, id));
        if (at !== gen) return false;
        known.add(id);
        tell();
        return true;
      } catch {
        return false;
      }
    },
    async drop(id) {
      await ready;
      const had = mem.delete(id) || known.delete(id);
      if (db) {
        try {
          await run("readwrite", (st) => st.delete(id));
        } catch {
          // nothing to do
        }
      }
      if (had) tell();
    },
    // What is kept (ids).
    ids: () => [...new Set([...known, ...mem.keys()])],
    // Every picture off this phone (a refused key, Forget this phone): the
    // database deleted, memory emptied, and anything still on its way
    // refused. The database is not opened again here: restart() does that
    // for a new link. memoryOnly (a wipe heard from another tab, which did the
    // deleting): the connection is closed and memory emptied, nothing deleted.
    async wipe({ memoryOnly = false } = {}) {
      gen++;
      wiped = true;
      known.clear();
      mem.clear();
      lasting = false;
      const was = db;
      db = null;
      if (was) {
        try { was.close(); } catch { /* nothing */ }
      }
      tell();
      if (!memoryOnly && indexedDB && typeof indexedDB.deleteDatabase === "function") {
        await new Promise((done) => {
          let req;
          const t = setTimeout(done, openWaitMs);
          try {
            req = indexedDB.deleteDatabase(name);
          } catch {
            clearTimeout(t);
            done();
            return;
          }
          req.onsuccess = req.onerror = req.onblocked = () => {
            clearTimeout(t);
            done();
          };
        });
      }
    },
    // A new link after a wipe: the keep opens its database again, empty.
    restart() {
      if (!wiped) return ready;
      wiped = false;
      ready = open();
      return ready;
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

// A waiting picture's data from the keep, for the store's ticketData: base64,
// or null when the keep works and does not have it (lost). The keep did not
// open (IndexedDB answered too late, as on a slow start): it is tried once
// more; still not open, it rejects, as the picture may well be in it. With no
// IndexedDB at all, null.
export function readKept(keep) {
  return async (id) => {
    let blob = await keep.get(id);
    if (!blob && !keep.lasting && !keep.none) {
      await keep.reopen();
      blob = await keep.get(id);
    }
    if (blob) return toBase64(blob);
    if (!keep.lasting && !keep.none) throw new Error("The ticket keep is not open.");
    return null;
  };
}

// ---------- the You setting: which pictures this phone fetches ----------
// "all" (the default): every picture, in the background, whenever the app is
// open with signal. "open": only a picture being shown (the stub fetches its
// own). Kept in mat.tixFetch; anything else there reads as the default.
const FETCH_KEY = "mat.tixFetch";
const local = (storage) => storage || globalThis.localStorage || null;
export function fetchMode(storage) {
  try {
    const s = local(storage);
    return s && s.getItem(FETCH_KEY) === "open" ? "open" : "all";
  } catch {
    return "all";
  }
}
export function setFetchMode(mode, storage) {
  try {
    const s = local(storage);
    if (s) s.setItem(FETCH_KEY, mode === "open" ? "open" : "all");
  } catch {
    // private mode or full: it lasts this visit only (the default comes back)
  }
}
export const fetchesAll = (storage) => fetchMode(storage) === "all";

// ---------- fetching what this phone lacks ----------

const live = (t) => t && typeof t.id === "string" && t.id && !t.gone;

const nextDay = (date) => {
  const [y, m, d] = String(date).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};

// The live pictures sorted into the order's groups: `first` the pictures
// of the stay you are in (from its first night to the morning after its
// last), `ahead` upcoming stops and stays (soonest first; a stay's at its
// first night, 15:00) and a live paper's (issue #94: always wanted, after
// today's stops), `past` past ones (most recent first); none whose stop,
// stay or paper is removed or not on the plan, and none of this phone's own
// still waiting to be sent. `mine` and `others` (hotfix, Dec 8: pictures came
// too slowly) split first + ahead: this phone's person's own and the ones for
// all of us (no name) first, everyone else's after; every phone still keeps
// everyone's, so a friend's ticket can be shown if their phone dies.
function fetchGroups(s, nowMs) {
  // Today by the Days clock (a day in its own zone is that place's).
  const today = tripNow(s, nowMs).date;
  const stops = new Map((Array.isArray(s.stops) ? s.stops : []).filter((x) => x && !x.deleted).map((x) => [x.id, x]));
  const stays = new Map((Array.isArray(s.stays) ? s.stays : []).filter((x) => x && !x.deleted && /^\d{4}-\d{2}-\d{2}$/.test(String(x.firstNight || ""))).map((x) => [x.id, x]));
  const papers = new Set((Array.isArray(s.papers) ? s.papers : []).filter((x) => x && typeof x.id === "string" && !x.deleted).map((x) => x.id));
  const when = (t) => {
    // A paper is for the whole trip: today, after every stop of the day.
    if (t.paper) return papers.has(t.paper) ? today + " 99:99" : null;
    if (t.stay) {
      const sy = stays.get(t.stay);
      return sy ? sy.firstNight + " 15:00" : null;
    }
    const st = stops.get(t.stop);
    return st ? String(st.date || "") + " " + (st.time || "99:99") : null;
  };
  // The stay you are in: from its first night to the morning after its last.
  const inNow = (t) => {
    const sy = t.stay ? stays.get(t.stay) : null;
    return !!sy && sy.firstNight <= today && today <= nextDay(sy.lastNight || sy.firstNight);
  };
  const list = (Array.isArray(s.tickets) ? s.tickets : []).filter((t) => live(t) && !t.pending && !t.failed);
  const first = [];
  const ahead = [];
  const past = [];
  for (const t of list) {
    const w = when(t);
    // A picture whose stop or stay is removed or not on the plan is never fetched (minor 6).
    if (w === null) continue;
    else if (inNow(t)) first.push([w, t]);
    else if (w.slice(0, 10) >= today) ahead.push([w, t]);
    else past.push([w, t]);
  }
  const up = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  first.sort(up);
  ahead.sort(up);
  past.sort((a, b) => (a[0] > b[0] ? -1 : a[0] < b[0] ? 1 : 0));
  const only = (g) => g.map((x) => x[1]);
  const soon = [...only(first), ...only(ahead)];
  const own = (t) => !nameKey(t.who) || sameName(t.who, s.me);
  return { mine: soon.filter(own), others: soon.filter((t) => !own(t)), past: only(past) };
}

// The live pictures in the order they are fetched: this phone's person's and
// all of us's still ahead (the stay you are in, then upcoming stops and
// stays), then everyone else's still ahead, then past ones (fetchGroups).
export function fetchOrder(s, nowMs) {
  const g = fetchGroups(s, nowMs);
  return [...g.mine, ...g.others, ...g.past];
}

// The pictures still ahead (issue 84): fetchOrder without the past ones, in
// that order. What "every picture still ahead is on this phone" counts.
export function aheadPictures(s, nowMs) {
  const g = fetchGroups(s, nowMs);
  return [...g.mine, ...g.others];
}

// Pictures that are the same bytes (hotfix, Dec 8): fetched once, kept under
// each id. Only when the code is sure: the same line of the planner (from),
// person, page, kind, type, width, height and size (a connection's first page
// on every leg), or the same place's copy distinctPictures already shows once
// (#150). A size of 0 or none is never called the same.
const twinKey = (t) => {
  const size = Number(t.size);
  if (!(size > 0)) return null;
  if (typeof t.from === "string" && t.from) return JSON.stringify(["from", t.from, nameKey(t.who), String(t.page), t.role || "", t.mime || "", String(t.w), String(t.h), size]);
  return sameKey(t);
};

// After a load: pictures the trip no longer has (removed, refused, on a stop
// gone from the plan) come off this phone (minor 4). Never before migrate,
// and never one still on the screen (this phone's own, waiting to be sent).
export async function pruneKeep(store, keep) {
  const s = store.state;
  if (!s.ticketsReady || !Array.isArray(s.tickets)) return;
  const shown = new Set(s.tickets.filter(live).map((t) => t.id));
  for (const id of keep.ids()) if (!shown.has(id)) await keep.drop(id);
}

const running = new WeakMap();
// A picture the backend refused or sent back broken is not asked for again for this long.
export const RETRY_MS = 10 * 60 * 1000;
const failures = new WeakMap(); // store -> Map(id -> when it failed)
// Pictures that got no answer (a timeout, a dropped request): asked again,
// but after the rest, in this pass and the next ones, until one comes.
const slows = new WeakMap(); // store -> Set(id)
export const DRY_MAX = 3;

// allowed(): asked at the top of every picture, so a change of the You setting
// stops a pass at the next one. force (Fetch now, issue 84): the back-off is
// forgotten before the pass starts, so a picture refused or broken a minute
// ago is asked for once more. A pass already running is joined, as always.
// onFirst(): called once, just before the pass's first request (issue 84: a
// pass that asks for nothing, all in back-off, is not shown as fetching).
export function fetchMissing(store, keep, { now = () => Date.now(), allowed = () => true, force = false, onFirst = null } = {}) {
  const cur = running.get(store);
  if (cur) return cur;
  if (!failures.has(store)) failures.set(store, new Map());
  const failed = failures.get(store);
  if (force) failed.clear();
  if (!slows.has(store)) slows.set(store, new Set());
  const slow = slows.get(store);
  const p = (async () => {
    await keep.ready;
    if (!keep.lasting) return;
    // A wipe (a refused key, Forget this phone) while this runs: nothing it fetched is kept.
    const at = keep.gen;
    const tried = new Set();
    // No answer once in this pass: one more try at its end.
    const again = new Set();
    let asked = false;
    // No answer this many times in a row (a dead line the store has not yet called no signal, a page in the background): the pass ends; the next one starts with others.
    let dry = 0;
    for (;;) {
      const s = store.state;
      // No signal (store.js call() says so only when sure, version 74): the pass ends.
      if (!allowed() || !s.ticketsReady || s.online === false || store.busy()) return;
      const t0 = now();
      const order = fetchOrder(s, t0);
      const want = (t) => !keep.have(t.id) && !(failed.has(t.id) && t0 - failed.get(t.id) < RETRY_MS);
      // In order; one that got no answer before waits until the rest have been asked.
      const next =
        order.find((t) => want(t) && !tried.has(t.id) && !slow.has(t.id)) ||
        order.find((t) => want(t) && !tried.has(t.id)) ||
        order.find((t) => want(t) && again.has(t.id));
      if (!next) return;
      const retry = again.has(next.id);
      if (retry) again.delete(next.id);
      tried.add(next.id);
      if (onFirst && !asked) {
        asked = true;
        try {
          onFirst();
        } catch {
          // the hook's own trouble
        }
      }
      let got;
      try {
        got = await store.fetchTicket(next.id);
      } catch (err) {
        if (err && err.code === "network") {
          // No answer for this one (hotfix, Dec 8): the next one, and this
          // one again after the rest. Never no signal by itself: store.js
          // call() decides that, and the top of the loop stops then.
          if (!retry) again.add(next.id);
          slow.add(next.id);
          if (++dry >= DRY_MAX) return;
          continue;
        }
        dry = 0;
        failed.set(next.id, now()); // refused (removed meanwhile): the next one
        continue;
      }
      dry = 0;
      const blob = got && got.id === next.id && got.mime === next.mime ? fromBase64(got.data, got.mime) : null;
      if (!blob) {
        failed.set(next.id, now());
        continue;
      }
      if (at !== keep.gen) return;
      if (!(await keep.put(next.id, blob, { gen: at }))) {
        // The phone is full: this one backs off like a broken one (fix round 1, I2),
        // or every redraw would fetch it again.
        failed.set(next.id, now());
        return;
      }
      slow.delete(next.id);
      // Its twins (the same bytes under another id) are kept from this one, not fetched again.
      const k = twinKey(next);
      if (k === null) continue;
      for (const t of order) {
        if (t.id === next.id || keep.have(t.id) || twinKey(t) !== k) continue;
        if (at !== keep.gen) return;
        if (!(await keep.put(t.id, blob, { gen: at }))) {
          failed.set(t.id, now());
          return;
        }
        slow.delete(t.id);
      }
    }
  })().finally(() => running.delete(store));
  running.set(store, p);
  return p;
}

// Whether a fetching pass is running for this store now.
export const isFetching = (store) => running.has(store);

// ---------- what a stop's tickets are ----------

// The same picture added twice (#150): two live rows on the same stop, stay
// or paper, for the same person (or both for everyone), with the same page,
// role, type, width, height and size (a size above 0: a row with none is never
// called the same). Shown once: one this phone has the bytes of (have(id),
// when given: with no signal the one kept here is the one that opens), then
// the one added last (by at, then the highest id); the others are left out
// of what is shown, never out of the Sheet or History. A removed row never
// wins. Keeps the list's order.
const sameKey = (t) => {
  const size = Number(t.size);
  if (!(size > 0)) return null;
  return JSON.stringify([t.stop || "", t.stay || "", t.paper || "", nameKey(t.who), String(t.page), t.role || "", t.mime || "", String(t.w), String(t.h), size]);
};
const addedLater = (a, b) => {
  const at = (t) => (typeof t.at === "string" ? t.at : "");
  return at(a) !== at(b) ? at(a) > at(b) : String(a.id) > String(b.id);
};
export function distinctPictures(list, have = null) {
  const rows = (Array.isArray(list) ? list : []).filter(live);
  const here = (t) => (typeof have === "function" && have(t.id) ? 1 : 0);
  const best = new Map();
  for (const t of rows) {
    const k = sameKey(t);
    if (k === null) continue;
    const had = best.get(k);
    if (!had || here(t) > here(had) || (here(t) === here(had) && addedLater(t, had))) best.set(k, t);
  }
  return rows.filter((t) => {
    const k = sameKey(t);
    return k === null || best.get(k) === t;
  });
}

// A picture's number among its fellows (#150), for words only: { n, of }
// by picture id. The group is the same place (stop, stay or paper), the same
// person (sameName; empty means all of us) and the same kind (a booking page
// or a ticket). In a group the order is byPageThenId. Only live
// pictures count, and identical copies once (distinctPictures, with have);
// copies: true counts every live row (the Edit sheet lists them all). The
// stored page is never changed.
// The one order of pictures in a group (#150): page, then id by localeCompare
// (as openOrder has it). Every list the views draw and every number
// pictureNumbers gives comes from this order, so "1 of 2" is the first shown.
export const byPageThenId = (a, b) => (Number(a.page) || 0) - (Number(b.page) || 0) || String(a.id).localeCompare(String(b.id));

export function pictureNumbers(list, have = null, { copies = false } = {}) {
  const rows = copies ? (Array.isArray(list) ? list : []).filter(live) : distinctPictures(list, have);
  const groups = new Map();
  for (const t of rows) {
    const k = JSON.stringify([t.stop || "", t.stay || "", t.paper || "", nameKey(t.who), isBooking(t) ? 1 : 0]);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const out = new Map();
  for (const g of groups.values()) {
    g.sort(byPageThenId);
    g.forEach((t, i) => out.set(t.id, { n: i + 1, of: g.length }));
  }
  return out;
}

// A booking page (a confirmation, an itinerary, a receipt: version 50, 1A),
// not a ticket: only when marked, and never a stay's picture (that is its
// booking already). Everything else is a ticket.
export const isBooking = (t) => !!t && t.role === "booking" && !t.stay && !t.paper;

// The stop's tickets (its live pictures that are not booking pages).
// have (optional): which twin of a picture added twice is shown (distinctPictures).
export function ticketKinds(list, have = null) {
  const mine = distinctPictures(list, have).filter((t) => !isBooking(t));
  if (!mine.length) return { kind: null, list: mine };
  const people = new Set(mine.filter((t) => t.who).map((t) => t.who));
  if (people.size) return { kind: "pp", label: people.size === 1 ? "1 code" : people.size + " codes", list: mine };
  if (mine.length === 1) return { kind: "one", label: "1 code", list: mine };
  return { kind: "pages", label: mine.length + " pages", list: mine };
}

export function manageUrl(value) {
  const url = typeof value === "string" ? value.trim() : "";
  return url.length <= 500 && /^https:\/\/\S+$/i.test(url) ? url : "";
}

export const hasFacts = (stop) => !!stop && ["tkRef", "tkName", "tkPeople", "tkSeat", "tkHow", "tkManage"].some((k) => typeof stop[k] === "string" && stop[k].trim() !== "");

// Whose a stop's ticket is, for the person on this phone (me): null when the
// stop has no ticket at all, else { kind, seat, holders, count }.
// - kind: "mine" (a per-person code of mine), "all" (one code, pages, or a
//   per-person stop's picture for everyone when none is mine), "none" (per-
//   person codes, none mine, none for everyone). Ticket pictures only: a stop
//   with none (a booking, or the facts alone) is null.
// - seat: mine, my first picture's seat by page, else the booking line's by
//   lineSeatFor (#170: mine when it is under my name, the group's when it
//   names none of us, else ""); all, the
//   stop's (the code is everyone's, so is its booking's seat); none, "".
// - holders: the names that have their own code, in trip order (people, the
//   state's names in order; a name not among them after, by name); count:
//   how many. me "" (nobody chosen) is nobody's. Names match as the backend
//   matches them (sameName: trimmed, in any case).
// pics: the stop's pictures (only live ones count).
// Two people's names are the same person when they match trimmed and in any
// case (as the backend matches a name: Pure.js, Mcp.js).
const nameKey = (n) => (typeof n === "string" ? n.trim().toLowerCase() : "");
export const sameName = (a, b) => nameKey(a) !== "" && nameKey(a) === nameKey(b);

// Whose a stop's booking is (#170): the one of us its name is (tkName), by any
// of its words split at spaces, slashes and commas ("MIKA K", "K/MIKA"), each
// matched as sameName matches a name; "" when it names none of us, or nobody.
export function bookingHolder(stop, people = []) {
  const words = (stop && typeof stop.tkName === "string" ? stop.tkName : "").split(/[\s/,]+/).filter(Boolean);
  for (const w of words) {
    const n = (Array.isArray(people) ? people : []).find((p) => sameName(p, w));
    if (n) return n;
  }
  return "";
}

// The words after the booking line's seat when it is the group's, not one person's.
export const GROUP_SEAT = ", all of us";

// The booking line's seat (tkSeat) on one person's own code (#170, fix round 1):
// - the booking is under one of us: it is that person's seat, printed on their
//   code only ("" on anyone else's);
// - it names none of us (or nobody): it is the group's line, printed on every
//   code and said to be all of ours ("Car 6, 15-A/B/C, all of us"), never as
//   one person's own seat.
export function lineSeatFor(stop, who, people = []) {
  const seat = stop && typeof stop.tkSeat === "string" ? stop.tkSeat.trim() : "";
  if (!seat) return "";
  const holder = bookingHolder(stop, people);
  if (holder) return sameName(holder, who) ? seat : "";
  return seat + GROUP_SEAT;
}

export function whoseOf(stop, pics, me, people = []) {
  if (!stop) return null;
  const tkSeat = typeof stop.tkSeat === "string" ? stop.tkSeat.trim() : "";
  const k = ticketKinds((Array.isArray(pics) ? pics : []).filter((t) => t && t.stop === stop.id));
  // No ticket picture (a booking, or the facts alone): nothing is whose.
  if (!k.kind) return null;
  const names = Array.isArray(people) ? people : [];
  const rank = (n) => {
    const i = names.findIndex((x) => sameName(x, n));
    return i === -1 ? 1e6 : i;
  };
  const holders = [];
  for (const t of k.list) if (t.who && !holders.some((h) => sameName(h, t.who))) holders.push(t.who);
  holders.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const out = (kind, seat) => ({ kind, seat, holders, count: holders.length });
  if (k.kind !== "pp") return out("all", tkSeat);
  const mine = k.list.filter((t) => sameName(t.who, me)).sort((a, b) => (Number(a.page) || 0) - (Number(b.page) || 0));
  if (mine.length) {
    const own = typeof mine[0].seat === "string" ? mine[0].seat.trim() : "";
    return out("mine", own || lineSeatFor(stop, me, names));
  }
  if (k.list.some((t) => !t.who)) return out("all", tkSeat);
  return out("none", "");
}

// The order a stop's ticket pictures open in, for the person on this phone
// (me), issue #127: my own code first, then the one for everyone, then the
// others' codes in trip order (people, the state's names; a name not among
// them after, by name); each person's pages by page. Ticket pictures only
// (never a booking page, never a removed one), and never by upload order.
// The stub's first page and the pass case's picture both come from here,
// so what whoseOf says (mine, else all) is what opens.
export function openOrder(list, me, people = [], have = null) {
  const names = Array.isArray(people) ? people : [];
  const rank = (who) => {
    if (sameName(who, me)) return 0;
    if (!who) return 1;
    const i = names.findIndex((x) => sameName(x, who));
    return i === -1 ? 1e6 : 2 + i;
  };
  return ticketKinds(list, have).list.slice().sort((a, b) =>
    rank(a.who) - rank(b.who) || nameKey(a.who).localeCompare(nameKey(b.who)) || byPageThenId(a, b));
}

// A stop's booking (the slip, 予約票): null, or { n, saved, ref, name }: n
// its live booking pages, saved when every one is on this phone, ref and name
// the stop's tkRef and tkName. There is one when the stop has a booking page,
// or no ticket picture and some facts (a number alone is a booking). A stop
// with ticket pictures and facts but no booking page has none: its facts are
// on the stub already.
export function bookingOf(stop, tickets, have) {
  if (!stop) return null;
  const pics = distinctPictures((Array.isArray(tickets) ? tickets : []).filter((t) => live(t) && t.stop === stop.id), have);
  const pages = pics.filter(isBooking);
  if (!pages.length && (pics.some((t) => !isBooking(t)) || !hasFacts(stop))) return null;
  const s = (v) => (typeof v === "string" ? v.trim() : "");
  return { n: pages.length, saved: pages.every((t) => have(t.id)), ref: s(stop.tkRef), name: s(stop.tkName) };
}

// A flight's stub (#140, the owner's pick C): a stop with ticket pictures
// whose real boarding pass is in the airline's app (tkLater "boarding"): the
// picture is an e-ticket. Nothing is guessed from the title. pics: the
// stop's live ticket pictures (bookings left out).
export const isFlightStub = (stop, pics) => !!stop && stop.tkLater === "boarding" && Array.isArray(pics) && pics.length > 0;

// The big figure on a flight stub's head (#140 C): { jp, en, time, sub }:
// the boarding time, with "departs HH:MM" under it when the stop has a time;
// else the departure alone (no line under it); null with neither.
export function flightTime(stop) {
  const hhmm = (v) => (typeof v === "string" && /^\d{2}:\d{2}$/.test(v.trim()) ? v.trim() : "");
  const boards = hhmm(stop && stop.boards);
  const departs = hhmm(stop && stop.time);
  if (boards) return { jp: "搭乗", en: "Boards", time: boards, sub: departs ? "departs " + departs : "" };
  if (departs) return { jp: "出発", en: "Departs", time: departs, sub: "" };
  return null;
}

// Live flight status (flight-status brief, the owner's pick C: overprinted on
// the stub's time box). flights: state.flights from load ([{ stopId, no,
// dir "arr"|"dep", status, sched, time, actual, late, terminal, gate, asOf }],
// strings as printed, absent facts null). -> null (the stub exactly as
// today) or what to print:
//   box: null (the time box as today) or { small, struck, big, isNew, cut, sub, boards }
//     small the label; struck an old time printed struck out before big; big
//     the figure; isNew in vermilion; cut the big figure struck (cancelled);
//     sub the line under it; boards the old boarding time, struck out, kept
//     on a delayed departure (Mo, 2026-12-06: the airport gives no new
//     boarding time, so none is shown or made up).
//   arr: null or { struck, time, est }: an arrival not yet landed, under the box.
//   over: null or { text, ok }: the small overprint (ok: printed in ink, not vermilion).
//   terminal, gate: text or null. asOf: "as of HH:MM" or "". say: one sentence.
// A stop with two flights shows the one in play: the departure until it has
// left (or is cancelled), then the arrival. The word "Delayed" carries its
// minutes only when both times read and the difference is 15 min or more.
const HHMM = /^\d{2}:\d{2}$/;
const FL_WORD = { ontime: "定刻 On time", boarding: "搭乗 Boarding", departed: "出発 Departed", landed: "到着 Landed", canceled: "欠航 Cancelled" };
const FL_FINAL = ["landed", "departed", "canceled"];
export function flightFacts(stop, flights, nowMs) {
  if (!stop || !Array.isArray(flights)) return null;
  const mine = flights.filter((f) => f && typeof f === "object" && f.stopId === stop.id && (f.dir === "arr" || f.dir === "dep"));
  if (!mine.length) return null;
  const dep = mine.find((f) => f.dir === "dep");
  const arr = mine.find((f) => f.dir === "arr");
  const f = dep && !(arr && dep.status === "departed") ? dep : arr || dep;
  const t = (v) => (typeof v === "string" && HHMM.test(v) ? v : null);
  const status = typeof f.status === "string" && (FL_WORD[f.status] || f.status === "delayed" || f.status === "arriving") ? f.status : null;
  const sched = t(f.sched);
  const time = t(f.time);
  const late = typeof f.late === "number" && isFinite(f.late) && sched && time ? Math.round(f.late) : null;
  const actual = f.actual === true && !!time;
  const terminal = typeof f.terminal === "string" && f.terminal.trim() ? f.terminal.trim().slice(0, 8) : null;
  const gate = f.dir === "dep" && typeof f.gate === "string" && f.gate.trim() ? f.gate.trim().slice(0, 8) : null;
  if (!status && !time && !terminal && !gate) return null;
  const moved = !!time && !!sched && time !== sched;
  const lateWord = (n) => Math.abs(n) + " min " + (n < 0 ? "early" : "late");
  let over = null;
  if (status === "delayed") over = { text: "遅延 " + (late !== null && late >= 15 ? lateWord(late) : "Delayed"), ok: false };
  else if (status === "canceled") over = { text: FL_WORD.canceled, ok: false };
  else if (status === "ontime" || status === "boarding") over = { text: FL_WORD[status], ok: true };
  else if (status === "departed" && f.dir === "dep") over = { text: FL_WORD.departed, ok: true };
  let box = null;
  let arrLine = null;
  const ft = flightTime(stop);
  if (f.dir === "dep") {
    if (status === "canceled") box = ft ? { small: ft.jp + " " + ft.en, struck: null, big: ft.time, isNew: false, cut: true, sub: ft.sub || null, boards: null } : null;
    else if (status === "departed" && actual) box = { small: "出発 Departed", struck: moved ? sched : null, big: time, isNew: false, cut: false, sub: late !== null && Math.abs(late) >= 15 ? lateWord(late) : null, boards: null };
    else if (moved && status !== "departed") {
      const boards = ft && ft.jp === "搭乗" ? ft.time : null;
      box = { small: "出発 Departs", struck: sched, big: time, isNew: true, cut: false, sub: actual ? null : "est.", boards: boards ? "搭乗 Boards " + boards : null };
    }
  } else {
    if (status === "landed" && actual) {
      box = { small: "到着 Landed", struck: null, big: time, isNew: false, cut: false, sub: late !== null && Math.abs(late) >= 15 ? lateWord(late) : null, boards: null };
      over = null;
    } else if (status === "canceled") {
      box = ft ? { small: ft.jp + " " + ft.en, struck: null, big: ft.time, isNew: false, cut: true, sub: ft.sub || null, boards: null } : null;
    } else if (time || sched) {
      arrLine = { struck: moved ? sched : null, time: time || sched, est: !actual && !!time };
    }
  }
  let asOf = "";
  const at = typeof f.asOf === "string" ? Date.parse(f.asOf) : NaN;
  if (isFinite(at) && !FL_FINAL.includes(status) && nowMs - at > 30 * 60000) {
    const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at));
    asOf = "as of " + p;
  }
  const parts = [];
  if (over) parts.push(over.text.replace(/^\S+ /, ""));
  if (box && !box.cut) parts.push(box.small.replace(/^\S+ /, "") + " " + box.big + (box.sub ? ", " + box.sub : ""));
  if (box && box.boards) parts.push("boarding time " + box.boards.replace(/^\S+ Boards /, "") + " no longer holds");
  if (arrLine) parts.push("arrives " + arrLine.time + (arrLine.est ? ", estimated" : ""));
  if (terminal) parts.push("terminal " + terminal);
  if (gate) parts.push("gate " + gate);
  if (asOf) parts.push(asOf);
  return { dir: f.dir, status, box, arr: arrLine, over, terminal, gate, asOf, say: parts.join(". ") + "." };
}

// A real ticket still to come (version 50): the stop's tkLater when it is one
// of the three, else "".
const LATER = ["boarding", "pickup", "later"];
const laterOf = (stop) => (stop && LATER.includes(stop.tkLater) ? stop.tkLater : "");

// The 券 mark for a stop: null (no ticket, no booking, nothing to come), or
// { kind, label, saved, bk, later }: kind "pp", "one" or "pages" for its
// ticket pictures (bk its booking too, or null; later ""); "bk" for a booking
// alone (label "1 page", "N pages", or "" with no page; saved its pages'), or
// for a real ticket still to come alone (bk null). later: "boarding",
// "pickup" or "later" while the stop has no ticket picture (ignored, never
// cleared, once one is added), else "".
export function ticketMark(stop, tickets, have) {
  if (!stop) return null;
  const pics = (Array.isArray(tickets) ? tickets : []).filter((t) => t && t.stop === stop.id);
  const k = ticketKinds(pics, have);
  const bk = bookingOf(stop, pics, have);
  if (k.kind) return { kind: k.kind, label: k.label, saved: k.list.every((t) => have(t.id)), bk, later: "" };
  const later = laterOf(stop);
  if (bk || later) return { kind: "bk", label: bk && bk.n ? (bk.n === 1 ? "1 page" : bk.n + " pages") : "", saved: bk ? bk.saved : true, bk, later };
  return null;
}

// ---------- a stay's booking (S2 鍵札) ----------

export const STAY_FACTS = ["tkRef", "tkName", "tkPeople", "tkRoom"];
export const hasStayFacts = (stay) => !!stay && STAY_FACTS.some((k) => typeof stay[k] === "string" && stay[k].trim() !== "");

// A stay's live pictures, in order of person then page.
export function stayPictures(stay, tickets, have = null) {
  if (!stay) return [];
  return distinctPictures((Array.isArray(tickets) ? tickets : []).filter((t) => live(t) && t.stay === stay.id), have)
    .sort((a, b) => String(a.who || "").localeCompare(String(b.who || "")) || byPageThenId(a, b));
}

// The key tag's mark for a stay: null (no booking at all), or { kind, label,
// saved }: "pics" ("1 page", "N pages"; saved when every one is on this
// phone) or "ref" (the facts alone).
export function stayMark(stay, tickets, have) {
  if (!stay) return null;
  const pics = stayPictures(stay, tickets, have);
  if (!pics.length) return hasStayFacts(stay) ? { kind: "ref", label: "Reference", saved: true } : null;
  return { kind: "pics", label: pics.length === 1 ? "1 page" : pics.length + " pages", saved: pics.every((t) => have(t.id)) };
}

// ---------- a paper for the whole trip (issue #94) ----------

// A paper's live pictures, in order of person then page.
export function paperPictures(paper, tickets, have = null) {
  if (!paper) return [];
  return distinctPictures((Array.isArray(tickets) ? tickets : []).filter((t) => live(t) && t.paper === paper.id), have)
    .sort((a, b) => String(a.who || "").localeCompare(String(b.who || "")) || byPageThenId(a, b));
}

// A paper's mark: null (no picture yet), or { label, saved }: label as a
// stop's ticket says it ("1 code", "3 codes", "2 pages"); saved when every
// picture is on this phone.
export function paperMark(paper, tickets, have) {
  const pics = paperPictures(paper, tickets, have);
  const k = ticketKinds(pics, have);
  if (!k.kind) return null;
  return { label: k.label, saved: pics.every((t) => have(t.id)) };
}

// Whose a paper is, for the person on this phone (me): as whoseOf says it of
// a stop's pictures (mine, all, none), from the paper's own; null with none.
export function paperWhose(paper, tickets, me, people = []) {
  if (!paper) return null;
  return whoseOf({ id: paper.id, tkSeat: "" }, paperPictures(paper, tickets).map((t) => ({ ...t, stop: paper.id })), me, people);
}

// A stop already held (#185): the planner's booking-status words (To book, Book
// by..., Book online..., Not booked..., To buy...) are dropped from its detail
// on screen, whole or as a segment split on " · " or " | ". Other segments
// stay in order; nothing left is "". The Sheet is never changed.
const BOOKING_WORDS = /^(to book|book by\b.*|book online\b.*|not booked\b.*|to buy\b.*)$/i;
export function heldDetail(detail) {
  const text = typeof detail === "string" ? detail : "";
  const parts = text.split(/ [·|] /).map((x) => x.trim()).filter(Boolean);
  const keep = parts.filter((x) => !BOOKING_WORDS.test(x));
  return keep.length === parts.length ? text.trim() : keep.join(" · ");
}

// What to show of a stop's detail: the booking words go when the stop has
// ticket pictures for this phone's person or for all of us (whose, from
// whoseOf, kind "mine" or "all"), or its date is today or earlier (today: the
// trip clock's date).
export function detailShown(stop, whose, today) {
  const text = stop && typeof stop.detail === "string" ? stop.detail.trim() : "";
  if (!text) return "";
  const held = !!whose && (whose.kind === "mine" || whose.kind === "all");
  const past = !!stop.date && typeof today === "string" && today !== "" && stop.date <= today;
  return held || past ? heldDetail(text) : text;
}
