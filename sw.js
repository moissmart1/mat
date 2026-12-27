/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The offline shell. Keeps the app's own files on the phone so it opens
// with no signal, and keeps the Google Fonts it has seen.
//
// - The shell (SHELL below) is cached on install, under a cache named with
//   SW_VERSION, and served cache-first. There is no build step, so SHELL is
//   written by hand: tests/sw-list.test.js fails when a file under css/ or
//   js/, index.html, the manifest or an icon is missing from it, or when it
//   names a file that does not exist. SW_VERSION is a short hash of every
//   shell file, written by `npm run stamp` (scripts/stamp-sw.mjs); the same
//   test fails when it no longer matches the files, so a changed shell always
//   reaches the phones as a new worker.
// - A new worker takes over at once (skipWaiting, then clients.claim) and
//   deletes the older shells. It then tells every open page, which reloads
//   itself when nothing would be lost (js/update.js); see tellPages below.
// - Google Fonts: stale-while-revalidate. When a font cannot be fetched and
//   none is kept, the answer is an empty one, never an error.
// - Not in the shell: vendor/pdfjs (pdf.js, loaded only when a PDF is picked
//   to attach, which needs signal anyway).
// - Never touched: the trip backend (script.google.com and
//   script.googleusercontent.com), and anything else not listed here.
// - Only OK answers are ever kept.

const SW_VERSION = "cd6249a432";
const SHELL_CACHE = "mat-shell-" + SW_VERSION;
const FONT_CACHE = "mat-fonts";

const SHELL = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "css/base.css",
  "css/before.css",
  "css/board.css",
  "css/bulk.css",
  "css/check.css",
  "css/days.css",
  "css/meals.css",
  "css/history.css",
  "css/links.css",
  "css/money.css",
  "css/nextticket.css",
  "css/passcase.css",
  "css/ready.css",
  "css/register.css",
  "css/ride.css",
  "css/sheet.css",
  "css/stampbook.css",
  "css/photodesk.css",
  "css/compass.css",
  "css/stamppop.css",
  "css/tickets.css",
  "css/totop.css",
  "css/wrapped.css",
  "js/api.js",
  "js/photokeep.js",
  "js/photos.js",
  "js/views/photodesk.js",
  "js/app.js",
  "js/autoadd.js",
  "js/plantake.js",
  "js/views/plantake.js",
  "js/board.js",
  "js/bulk.js",
  "js/bulkbatch.js",
  "js/bulkslip.js",
  "js/check.js",
  "js/checkin.js",
  "js/clip.js",
  "js/clock.js",
  "js/config.js",
  "js/diag.js",
  "js/find.js",
  "js/format.js",
  "js/forget.js",
  "js/frames.js",
  "js/fx.js",
  "js/geo.js",
  "js/keyjp.js",
  "js/linkkey.js",
  "js/meet.js",
  "js/money.js",
  "js/nextticket.js",
  "js/passcase.js",
  "js/picture.js",
  "js/bags.js",
  "js/meals.js",
  "js/flightbags.js",
  "js/plan.js",
  "js/ride.js",
  "js/plankeep.js",
  "js/punch.js",
  "js/ready.js",
  "js/shape.js",
  "js/sound.js",
  "js/stamp.js",
  "js/stampbook.js",
  "js/compass.js",
  "js/stamppop.js",
  "js/staywords.js",
  "js/store.js",
  "js/takeback.js",
  "js/tickets.js",
  "js/time.js",
  "js/tips.js",
  "js/todos.js",
  "js/turn.js",
  "js/update.js",
  "js/where.js",
  "js/wrapped.js",
  "js/wrappeddraw.js",
  "js/wrappedkeep.js",
  "js/wrappedlock.js",
  "js/wrappedvault.js",
  "js/views/alldays.js",
  "js/views/arrival.js",
  "js/views/board.js",
  "js/views/bulkadd.js",
  "js/views/check.js",
  "js/views/days.js",
  "js/views/driver.js",
  "js/views/first.js",
  "js/views/history.js",
  "js/views/line.js",
  "js/views/links.js",
  "js/views/money.js",
  "js/views/net.js",
  "js/views/nextticket.js",
  "js/views/passcase.js",
  "js/views/ridecard.js",
  "js/views/punch.js",
  "js/views/ready.js",
  "js/views/register.js",
  "js/views/seal.js",
  "js/views/slip.js",
  "js/views/stampbook.js",
  "js/views/compass.js",
  "js/views/stamppop.js",
  "js/views/staycard.js",
  "js/views/staysheet.js",
  "js/views/stopsheet.js",
  "js/views/stub.js",
  "js/views/bookingsheet.js",
  "js/views/papers.js",
  "js/views/papersheet.js",
  "js/views/mealsheet.js",
  "js/views/tap.js",
  "js/views/ticketpart.js",
  "js/views/ticket.js",
  "js/views/tips.js",
  "js/views/todos.js",
  "js/views/totop.js",
  "js/views/ubar.js",
  "js/views/uneven.js",
  "js/views/working.js",
  "js/views/wrapped.js",
  "js/views/wrappedplay.js",
  "js/views/wrappedsound.js",
  "js/views/wrappedtab.js",
  "js/views/you.js",
];

const SHELL_URLS = new Set(SHELL.map((path) => new URL(path, self.registration.scope).href));
const BACKEND_HOSTS = ["script.google.com", "script.googleusercontent.com"];
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

let wasUpdate = false;
self.addEventListener("activate", (event) => {
  const activated = new Promise((resolve) => {
    const settle = () => (self.registration.active && self.registration.active.state === "activated" ? resolve() : setTimeout(settle, 50));
    setTimeout(settle, 0);
  });
  event.waitUntil(
    caches
      .keys()
      .then((names) => {
        const old = names.filter((n) => n.startsWith("mat-shell-") && n !== SHELL_CACHE);
        return Promise.all(old.map((n) => caches.delete(n))).then(() => old.length > 0);
      })
      .then((updated) =>
        self.clients.claim().then(() => {
          wasUpdate = updated;
        }),
      ),
  );
  // Only once this worker is fully in charge: a page that reloads sooner
  // would wait for the worker, and the worker for the page.
  activated.then(() => {
    if (wasUpdate) tellPages();
  });
});

// This worker replaced an older one: every open page is on the old version.
// Each is asked to reload itself when nothing would be lost (js/update.js
// answers). A page that does not answer is from before pages knew how, and
// is reloaded from here.
const PAGE_ANSWER_MS = 2500;
function tellPages() {
  return self.clients
    .matchAll({ type: "window" })
    .then((pages) => Promise.all(pages.map(tellPage)))
    .catch(() => {});
}
function tellPage(page) {
  return new Promise((resolve) => {
    let answered = false;
    try {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        answered = true;
        resolve();
      };
      page.postMessage({ type: "mat-new-version" }, [channel.port2]);
    } catch (e) {
      // no answer will come: reloaded below
    }
    setTimeout(() => {
      if (answered) return;
      Promise.resolve()
        // Without the part after #: with it the page would only scroll, not reload.
        .then(() => (typeof page.navigate === "function" ? page.navigate(String(page.url).split("#")[0]) : null))
        .catch(() => {})
        .then(resolve);
    }, PAGE_ANSWER_MS);
  });
}

// An answer for a font that could not be fetched: empty, so the page falls
// back to the system faces without an error.
function emptyFont(request) {
  const css = new URL(request.url).hostname === "fonts.googleapis.com";
  return css ? new Response("", { status: 200, headers: { "Content-Type": "text/css" } }) : new Response(null, { status: 204 });
}

async function font(event) {
  const request = event.request;
  const cache = await caches.open(FONT_CACHE);
  const kept = await cache.match(request);
  const fresh = fetch(request)
    .then(async (response) => {
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  if (kept) {
    event.waitUntil(fresh);
    return kept;
  }
  return (await fresh) || emptyFont(request);
}

// Opening the app with nothing kept and no signal: a plain page, not an error.
function offlinePage() {
  const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    "<title>MAT</title><body style=\"margin:0;min-height:100vh;display:grid;place-items:center;background:#1A1614;color:#F4F0EA;" +
    'font:700 17px/1.4 system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box"><p>No signal. Open again when you have some.</p></body>';
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

async function shell(request) {
  const navigate = request.mode === "navigate";
  // Looked up with cacheName, never caches.open: open makes the cache when it is not there, and
  // after Forget or a refill that failed an empty mat-shell- cache must not come back from a fetch.
  const only = { cacheName: SHELL_CACHE };
  // Opening the app is always the kept front page.
  const kept = navigate ? await caches.match("./", only) : await caches.match(request, only);
  if (kept) return kept;
  try {
    return await fetch(request);
  } catch {
    return navigate ? offlinePage() : Response.error();
  }
}

// The page asks for the offline copy to be kept again (issue 84, fix round
// C1). Forget this phone deletes it and unregisters this worker; a link pasted
// then brings the trip back without a reload, and register() from that page
// revives this same registration, so no install runs to fill the copy again.
// addAll keeps all of SHELL or nothing; when it fails (a file did not come, on
// weak signal) a cache left incomplete is deleted, so an empty mat-shell- cache
// never stands for a kept copy. The page asks again on the minute.
// Answers true on the port once every shell file is kept, false if not, "full" when the phone's storage is full.
function shellComplete(cache) {
  return Promise.all(SHELL.map((url) => cache.match(new Request(url)))).then((hits) => hits.every(Boolean));
}
self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "mat-keep-shell") return;
  const port = event.ports && event.ports[0];
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        cache.addAll(SHELL.map((url) => new Request(url, { cache: "reload" }))).then(
          () => true,
          // The phone's storage full: "full", so the page stops asking until its next launch.
          (err) => shellComplete(cache).then((kept) => (kept ? true : caches.delete(SHELL_CACHE).then(() => (err && err.name === "QuotaExceededError" ? "full" : false)))),
        ),
      )
      .catch(() => false)
      .then((ok) => {
        if (port) port.postMessage(ok);
      }),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (BACKEND_HOSTS.includes(url.hostname)) return;
  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(font(event));
    return;
  }
  if (url.origin !== self.location.origin) return;
  // Opening the app (with any query) or one of its files.
  const navigate = request.mode === "navigate";
  if (SHELL_URLS.has(navigate ? url.origin + url.pathname : url.href)) event.respondWith(shell(request));
});
