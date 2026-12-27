/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Starts the app: takes the trip key from the invite link, builds the api and
// the store, mounts the screens (Days, Before we go, Tickets and Money) and boots.

import { API_URL } from "./config.js";
import { createApi, phoneOnline } from "./api.js";
import { createStore } from "./store.js";
import { createClock } from "./clock.js";
import { freshText, offWord } from "./format.js";
import { defaultRingDay, tripDay } from "./time.js";
import { mountDays } from "./views/days.js";
import { mountMoney } from "./views/money.js";
import { settleState } from "./views/slip.js";
import { leftToSettle } from "./board.js";
import { mountFirst } from "./views/first.js";
import { mountRegister } from "./views/register.js";
import { mountLine } from "./views/line.js";
import { mountHistory } from "./views/history.js";
import { mountYou } from "./views/you.js";
import { mountCompass } from "./views/compass.js";
import { mountStayCard, driverWhat } from "./views/staycard.js";
import { mountDriver } from "./views/driver.js";
import { mountAllDays } from "./views/alldays.js";
import { mountStopSheet } from "./views/stopsheet.js";
import { mountUndoBar } from "./views/ubar.js";
import { mountNet } from "./views/net.js";
import { mountTodos } from "./views/todos.js";
import { mountStampBook } from "./views/stampbook.js";
import { stampReturn, popQuiet } from "./stamppop.js";
import { mountStampPop } from "./views/stamppop.js";
import { mountPassCase } from "./views/passcase.js";
import { mountPapers } from "./views/papers.js";
import { mountPaperSheet } from "./views/papersheet.js";
import { mountMealSheet } from "./views/mealsheet.js";
import { mountNextTicket } from "./views/nextticket.js";
import { arrivalFor, landedFor } from "./board.js";
import { punchDue, dayList, dayBefore } from "./punch.js";
import { mountPunch } from "./views/punch.js";
import { mountToTop } from "./views/totop.js";
import { mountTips } from "./views/tips.js";
import { KEY as TIPS_KEY, parseKept, due as dueTip } from "./tips.js";
import { tabName } from "./todos.js";
import { rollingCount } from "./fx.js";
import { createUpdater, otherVersionIn } from "./update.js";
import { APP_VERSION } from "./config.js";
import { isWide, onWide } from "./shape.js";
import { createWhere } from "./where.js";
import { createKeep, fetchMissing, isFetching, ticketMark, stayMark, whoseOf, sameName, fetchesAll, pruneKeep, readKept } from "./tickets.js";
import { createPhotoKeep } from "./photokeep.js";
import { createPhotoDesk, INDEX_STALE_MS, PHOTO_BACKGROUND_ACTIONS } from "./photos.js";
import { mountPhotoDesk } from "./views/photodesk.js";
import { mountSettingsSeal } from "./views/seal.js";
import { isPicture } from "./picture.js";
import { mountReady } from "./views/ready.js";
import { readyAnswer } from "./ready.js";
import { mountStub } from "./views/stub.js";
import { createCheckin } from "./checkin.js";
import { mountStaySheet } from "./views/staysheet.js";
import { mountCheck } from "./views/check.js";
import { mountLinks } from "./views/links.js";
import { copyText } from "./clip.js";
import { mountBookingSheet } from "./views/bookingsheet.js";
import { tripNow, tripOver, zoneOf, daySpan, ticketStays, newTripDay } from "./plan.js";
import { dueFrame, gateNear, heldStops } from "./frames.js";
import { mountBulkAdd } from "./views/bulkadd.js";
import { createTakeBack } from "./takeback.js";
import { clearTrip, forgetPhone } from "./forget.js";
import { createPlanKeep } from "./plankeep.js";
import { createHeadStart, createTakeover, createWrapped, forgetTab, handheld, hintDue, keepTab, markTabSeen, stillness, tabDue, tabKept, tabToKeep, tabUnseen, takeoverDue } from "./wrapped.js";
import { createKeep as createLockedKeep } from "./wrappedkeep.js";
import { createVault } from "./wrappedvault.js";
import { mountWrapped } from "./views/wrapped.js";
import { mountWays } from "./views/wrappedtab.js";

// How often a visible phone asks the backend whether anything changed.
const CHECK_MS = 20000;
const TABS = ["days", "money"];
// A demo left alone longer than this in the background is ended on return.
const DEMO_AWAY_MS = 10 * 60 * 1000;
// How often a running demo checks that the real day is still the one it started on.
const DEMO_GUARD_MS = 30000;

// localStorage, or a stand-in in memory when the browser will not give it.
function phoneStorage() {
  try {
    const s = globalThis.localStorage;
    s.getItem("mat.key");
    return { storage: s, durableStorage: true };
  } catch {
    const mem = new Map();
    const storage = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v)),
      removeItem: (k) => mem.delete(k),
      key: (i) => [...mem.keys()][i] ?? null,
      get length() {
        return mem.size;
      },
    };
    return { storage, durableStorage: false };
  }
}

// The invite link carries the key as #k=<key>. Take it out of the address
// bar, so it is not left in history or a shared URL. Returns { key,
// candidate }:
// - no key stored yet (or the same one): it is kept on the phone and is
//   `key` (so it still works for this visit when the phone will not store it);
// - another key already stored (fix round 1, C1: an old Home Screen icon or
//   invite link carrying the old shared key, or any link someone sends): it
//   is NOT stored. It is `candidate`, tried once by the store (boot), kept
//   only if the trip takes it, and never a reason to clear the phone.
function takeKey(storage) {
  const none = { key: null, candidate: null };
  const hash = location.hash.replace(/^#/, "");
  if (!hash) return none;
  const parts = hash.split("&");
  const found = parts.find((p) => /^k=/.test(p));
  if (found === undefined) return none;
  let key = found.slice(2);
  try {
    key = decodeURIComponent(key);
  } catch {
    // keep it as typed
  }
  const rest = parts.filter((p) => p !== found).join("&");
  history.replaceState(history.state, "", location.pathname + location.search + (rest ? "#" + rest : ""));
  if (!key) return none;
  let stored = null;
  try {
    stored = storage.getItem("mat.key");
  } catch {
    stored = null;
  }
  if (stored && stored !== key) return { key: null, candidate: key };
  try {
    storage.setItem("mat.key", key);
  } catch {
    // nowhere to keep it: it works for this visit only
  }
  return { key, candidate: null };
}

// The phone's storage, except that mat.key falls back to the key from this
// visit (its link, or a pasted one) when the phone could not keep it.
function withKey(storage, keyHere) {
  return {
    getItem(k) {
      let v = null;
      try {
        v = storage.getItem(k);
      } catch {
        v = null;
      }
      return v === null && k === "mat.key" ? keyHere() : v;
    },
    setItem: (k, v) => storage.setItem(k, v),
    removeItem: (k) => storage.removeItem(k),
    key: (i) => storage.key(i),
    get length() {
      return storage.length;
    },
  };
}

// Something is left to settle: a payment open for anyone (the list Money's
// slip draws) or a yen line still waiting for a rate (js/board.js leftToSettle,
// the strip's own rule).
function unsettled(s) {
  if (!s || s.status !== "ready" || !Array.isArray(s.people) || !s.people.length) return false;
  return leftToSettle(settleState(s));
}
const OWED = "money:owed";

// The screens. showTab(tab) shows one, marks its button and makes the
// others inert; with `remember` it keeps the choice (mat.tab) and the trip day
// it was made on (mat.tabDay, by the real time, never the demo clock).
function mountTabs(store, storage) {
  const views = { days: document.getElementById("vDays"), before: document.getElementById("vBefore"), tickets: document.getElementById("vTickets"), wrapped: document.getElementById("vWrapped"), money: document.getElementById("vMoney") };
  const nav = document.getElementById("nav");
  const read = (k) => {
    try {
      return storage.getItem(k);
    } catch {
      return null;
    }
  };
  const keptTab = TABS.includes(read("mat.tab")) ? read("mat.tab") : null;
  const keptDay = read("mat.tabDay");
  // A look-only link (issue 103) has Days and nothing else: whatever is asked, Days shows,
  // nothing is remembered, and there is no Money pane beside it on a computer.
  const viewer = () => store.state.viewer === true;
  let tab = null;
  let settled = false; // the opening screen has been decided with the trip known
  const shownHooks = []; // called with the tab's name each time a tab is shown

  // A computer's window (WIDE) shows Money and Days side by side, Before,
  // Tickets or Wrapped over the Days pane while it is the tab. `tab` stays what a phone
  // would show, so a narrower window goes back to it.
  let wide = isWide();
  let cameFrom = null; // WIDE: the tab the one in the Days pane was opened from
  // The tabs that stand in the Days pane in WIDE.
  const inPane = (t) => t === "before" || t === "tickets" || t === "wrapped";
  // On Tickets, the Before pad can be up as a sheet over it (setSheet).
  let sheet = false;
  const wideNow = () => wide && !viewer();
  const shows = (name, t) => (sheet && t === "tickets" && name === "before") || (wideNow() ? name === "money" || name === (inPane(t) ? t : "days") : name === t);

  const sheetHooks = []; // called with true or false each time the Before sheet comes or goes
  function showTab(t, remember = true) {
    if (viewer()) {
      t = "days";
      remember = false;
    }
    const changed = t !== tab;
    tab = t;
    // Leaving Tickets takes the Before sheet down with it.
    if (sheet && t !== "tickets") {
      sheet = false;
      for (const f of sheetHooks) f(false);
    }
    for (const b of nav.querySelectorAll("button[data-tab]")) {
      const on = b.dataset.tab === t;
      b.classList.toggle("is-active", on);
      // WIDE hides the Days and Money keys (the panes are both there): only Before or Tickets can be the current key.
      if (on && !(wideNow() && !inPane(b.dataset.tab))) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    }
    for (const [name, view] of Object.entries(views)) {
      const on = shows(name, t);
      // Money entered from another tab opens at its top, where the person's own figure is
      // (#172); within one visit (a sheet up and down over it) it keeps its place.
      if (name === "money" && on && !view.classList.contains("is-active")) view.scrollTop = 0;
      view.classList.toggle("is-active", on);
      // Under the Before sheet the Tickets tab is put away until it closes.
      view.inert = !on || (sheet && name === "tickets");
    }
    views.before.classList.toggle("as-sheet", sheet && t === "tickets");
    // The hooks are for arriving: a tap on the tab already showing leaves it as it is.
    if (changed) for (const f of shownHooks) f(t);
    // The Before, Tickets and Wrapped tabs come and go with the trip: none of them is what the app opens on.
    // In WIDE there is nothing to choose between, so what is remembered is left as it was.
    if (!remember || wide || inPane(t)) return;
    const trip = store.state.trip;
    try {
      storage.setItem("mat.tab", t);
      storage.setItem("mat.tabDay", tripNow(store.state, Date.now()).date);
    } catch {
      // private mode: it opens on Days next time
    }
  }

  // The stored screen, except that on a new day of the trip it is the ticket;
  // with nothing stored it is the ticket. After the last day (plan.js
  // tripOver, the strip's own rule), while something is left to settle, Money
  // (#99), whatever was kept.
  function opening(trip) {
    if (viewer()) return "days";
    if (trip && trip.start) {
      const at = Date.now();
      const today = tripDay({ ...trip, tz: trip.tz || "Asia/Tokyo" }, at, tripNow(store.state, at).date);
      if (tripOver(store.state, at) && unsettled(store.state)) return OWED;
      if (!keptTab) return "days";
      if (today !== "pre" && today !== "post" && keptDay !== today) return "days";
    }
    return keptTab || "days";
  }

  function settle(s) {
    if (settled || !(s.trip && s.trip.start)) return;
    settled = true;
    const t = opening(s.trip);
    // Money for what is left to settle is not kept as the person's choice.
    if (t === OWED) showTab("money", false);
    else showTab(t);
  }

  showTab(opening(null), false);
  settle(store.state);
  store.subscribe(settle);
  // A look-only link known (from the saved trip or the first load): Days, whatever was showing.
  let wasViewer = viewer();
  store.subscribe(() => {
    const now = viewer();
    if (now !== wasViewer) {
      wasViewer = now;
      if (tab) showTab(now ? "days" : tab, false);
    }
  });
  // Crossing into or out of WIDE lays the views out again; nothing else changes.
  onWide((w) => {
    wide = w;
    if (tab) showTab(tab, false);
  });
  nav.addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-tab]");
    if (!b) return;
    // A look-only link: no key but Days does anything (CSS hides them; this is the guard behind it).
    if (viewer() && b.dataset.tab !== "days") return;
    settled = true;
    // WIDE: Before takes the Days pane and the Days key brings back the tab it
    // was opened from (Money's pane never went away), so a narrower window
    // shows what it showed before.
    if (wide && inPane(b.dataset.tab) && !inPane(tab)) cameFrom = tab;
    else if (wide && b.dataset.tab === "days" && inPane(tab)) return showTab(cameFrom || "days");
    showTab(b.dataset.tab);
  });
  // The Before pad as a sheet over the Tickets tab (on: true) or not.
  const setSheet = (on) => {
    if (sheet === on || (on && tab !== "tickets")) return;
    sheet = on;
    showTab(tab, false);
    for (const f of sheetHooks) f(on);
  };
  return { showTab, tab: () => tab, onShown: (f) => shownHooks.push(f), setSheet, sheet: () => sheet, onSheet: (f) => sheetHooks.push(f) };
}

let showTonight = () => false;

// Entry point for the Days hotel key.
export function openCompass() {
  return showTonight();
}

function start() {
  const { storage: raw, durableStorage } = phoneStorage();
  let hadKey = false; // before this start: no link at all, or its own is the phone's first
  try {
    hadKey = raw.getItem("mat.key") !== null;
  } catch {
    // none that is kept
  }
  const taken = takeKey(raw);
  let keyHere = taken.key;
  const storage = withKey(raw, () => keyHere);

  const connected = !!API_URL || typeof globalThis.MAT_FAKE_API === "function";
  let store;
  let compass;
  let wrapped; // the optional section, and its screen
  let wrappedView;
  let wrappedRaw = null; // its word as the last load gave it: never in the trip, which is saved on the phone
  let wrappedAnswered = false; // a load has answered since this start
  let unseen = null; // whether the tab's page was never the tab: asked of the storage once (asking tries a write)
  const withoutWord = (answer, args) => {
    const { wrapped: word, ...trip } = (answer && answer.data && answer.data.trip) || {};
    if (!(args && args.peek)) wrappedRaw = word || null; // a peek may be at another link's trip
    return word === undefined ? answer : { ...answer, data: { ...answer.data, trip } };
  };
  const api = createApi({
    url: API_URL,
    getKey: () => storage.getItem("mat.key"),
    // On its own link the backend knows who this is: no name is sent.
    getActor: () => (store && store.state.personal ? undefined : (store && store.state.me) || storage.getItem("mat.me")),
  });
  // The store's own requests (load, rev, money, ticks, tickets), counted while
  // on their way: the Photo Desk sends nothing while any is (money, ticks and
  // tickets go first), and is nudged when they settle.
  // Ticket picture downloads (and the planner list's reads) are background
  // work, counted apart (hotfix, Dec 12): they never hold a photo for ever.
  let storeCalls = 0;
  let backgroundCalls = 0;
  let startLoad = null; // the start's own load: null until it is sent, then whether it is on its way
  const storeApi = (...args) => {
    const bg = PHOTO_BACKGROUND_ACTIONS.has(args[0]);
    const first = args[0] === "load" && startLoad === null && !(args[1] && args[1].peek);
    if (first) startLoad = true;
    if (bg) backgroundCalls++;
    else storeCalls++;
    const p = args[0] === "load" ? api(...args).then((answer) => withoutWord(answer, args[1])) : api(...args);
    // A refused key, believed or not (the store doubts the first one for a minute): the phone does not open the optional
    // section by itself any more before an answer has given it again. Not a peek's: that is another link's key.
    p.catch((e) => {
      if (e && e.code === "bad_key" && !(args[1] && args[1].peek)) wrapped?.keyRefused();
    }).finally(() => {
      if (bg) backgroundCalls--;
      else storeCalls--;
      if (first) startLoad = false;
      if (photoDesk) photoDesk.nudge();
    });
    return p;
  };
  // The Photo Desk (写真部, js/photos.js): its own keep ("mat-photos") and
  // queue, made only for a person on their own link, never for a look-only
  // link; js/store.js never sees either.
  let photoKeep = null;
  let photoDesk = null;
  let photoView = null; // its panel (js/views/photodesk.js), mounted further down
  let photosAfterBoot = false; // the first load of this visit has settled
  let photoStarting = null; // the desk's start (it reads its kept frames), for the frame prompt at the start
  // Money, ticks, tickets and the plan first: a photo waits while the store
  // has anything waiting or on its way, a load or check is out, or ticket
  // pictures are being fetched.
  const photoBusy = () => storeCalls > 0 || backgroundCalls > 0 || store.busy() || store.outbox().unsent > 0 || isFetching(store);
  // What always holds a photo: money, a tick, a load or a check actually on
  // its way. The rest of photoBusy (ticket pictures downloading, a line
  // waiting for its next contact) holds it at most BACKGROUND_WAIT_MS (js/photos.js).
  const photoHeld = () => storeCalls > 0 || store.busy();
  // Made and started once a person's own link has loaded: never on a
  // look-only link (it never even opens "mat-photos"), never on the shared key.
  function startPhotos() {
    if (photoDesk || !connected || !store || !photosAfterBoot) return;
    const s = store.state;
    if (s.status !== "ready" || s.personal !== true || s.viewer === true || !s.me) return;
    if (!photoKeep) photoKeep = createPhotoKeep();
    photoDesk = createPhotoDesk({
      api,
      keep: photoKeep,
      getMe: () => store.state.me,
      // The trip's first person (ownerOf in js/check.js says whether it is this phone's): only they pick the dump.
      getOwner: () => {
        const first = (store.state.people || [])[0];
        return first && typeof first.name === "string" && first.name ? first.name : null;
      },
      isViewer: () => store.state.viewer === true,
      isOnline: () => store.state.online !== false && !(navigator.onLine === false),
      hasNetwork: phoneOnline,
      isBusy: photoBusy,
      isHeld: photoHeld,
      isVisible: () => document.visibilityState !== "hidden",
      // The store's last answer from the backend: a shot's no-answer stops reading as no signal once one comes.
      lastContact: () => store.state.checkedAt || 0,
      // A refused link: the store's own check hears it and takes the trip off as it does today.
      onBadKey: () => store.checkRev().catch(() => {}),
    });
    photoStarting = photoDesk.start();
    if (photoView) photoView.sync();
  }
  // The trip taken off this phone. A refused link: the keep's index and
  // pictures go, the person's own unsent shots stay (sent again only under
  // that person's next link). Forget: the database is deleted (js/forget.js
  // deletes every mat-* database as well). The desk stops either way; the
  // next link's load makes a new one.
  function wipePhotos(forget) {
    if (photoDesk) photoDesk.stop();
    photoDesk = null;
    const k = photoKeep;
    photoKeep = null;
    // Only a keep this visit opened: none is made here (opening one would make
    // an empty mat-photos on a phone that never had one). One from an earlier
    // visit keeps its index until the next start on a person's link replaces
    // it; Forget deletes every mat-* database (js/forget.js).
    try {
      if (k) k.wipe({ keepOut: !forget }).catch(() => {});
    } catch {
      // nothing more can be done here; Forget deletes the database anyway
    }
    if (photoView) photoView.sync();
  }
  // Ticket pictures kept on this phone (IndexedDB): every phone fetches every
  // one after each load with signal, so it opens with none (js/tickets.js),
  // unless You says only when one is opened.
  const keep = createKeep();
  // A start with no key holds no trip: any ticket pictures left in the keep
  // (a refused key whose deletion was held up, or the page closed before it
  // finished) are deleted now (wave C2, V-4). A pasted link restarts it.
  // The plan, when it does not fit in localStorage (issue #133): kept whole
  // in IndexedDB ("mat-plan"). The store saves to it, reads it at a start and
  // takes it off with the trip; a start with no key deletes any left behind.
  const planKeep = createPlanKeep();
  if (!storage.getItem("mat.key")) {
    keep.wipe();
    planKeep.wipe();
  }
  // A Forget this phone still finishing (its deletions): a link pasted
  // meanwhile is kept only after it (wave C2, V-1).
  let forgetting = null;
  // Where the phone is: kept in memory only, never sent or stored (js/where.js);
  // mat.where holds the choice alone. The trip taken off this phone (a refused
  // link, Forget this phone) resets it and keeps no choice: nothing of it is
  // written, and the phone is not asked, until a new link is pasted (as
  // Chicago, chi#12). Started further down, as before.
  let whereResetSinceKey = false;
  const whereKeep = {
    getItem: (k) => raw.getItem(k),
    setItem: (k, v) => {
      if (!whereResetSinceKey) raw.setItem(k, v);
    },
    removeItem: (k) => {
      if (!whereResetSinceKey) raw.removeItem(k);
    },
  };
  const whereCore = createWhere({ storage: whereKeep, geolocation: navigator.geolocation, permissions: navigator.permissions });
  // While no key is held nothing can be chosen: a tap on a screen left open
  // behind the no-key screen neither saves a choice nor asks the phone.
  const where = {
    ...whereCore,
    ask: () => {
      if (!whereResetSinceKey) whereCore.ask();
    },
    turnOff: () => {
      if (!whereResetSinceKey) whereCore.turnOff();
    },
    decline: (date) => {
      if (!whereResetSinceKey) whereCore.decline(date);
    },
  };
  const resetWhere = () => {
    if (whereResetSinceKey) return;
    whereResetSinceKey = true;
    whereCore.reset();
  };
  // A refused key takes the trip off the phone (js/store.js): the stored
  // keys, the key this visit came with, every ticket picture and the
  // Location choice.
  store = createStore({
    api: storeApi,
    storage,
    durableStorage,
    planKeep,
    isHidden: () => document.visibilityState === "hidden",
    hasNetwork: phoneOnline,
    clear: (queue, opts) => {
      compass?.close(false);
      wrappedView?.close();
      wrappedRaw = null;
      if (!(opts && opts.memoryOnly)) forgetTab(raw);
      unseen = null;
      wrapped?.wipe();
      keyHere = null;
      resetWhere();
      // A wipe heard from another tab is memory only: that tab emptied the storage.
      if (opts && opts.memoryOnly) {
        keep.wipe({ memoryOnly: true });
        // The other tab did the deleting: this one's desk only stops (nothing of the keep is touched).
        if (photoDesk) photoDesk.stop();
        photoDesk = null;
        photoKeep = null;
      } else {
        // The small settings that say nothing of the trip stay (wave C2, R1-10).
        // Forget passes keepSettings false: then they go at once, as everything else.
        clearTrip(raw, { queue, keepSettings: !(opts && opts.keepSettings === false) });
        keep.wipe();
        wipePhotos(opts && opts.keepSettings === false);
      }
    },
    // Another tab holds another link now: start again from what storage says.
    reloadPage: () => location.reload(),
    // A waiting picture's data; rejects while the keep has not opened (js/tickets.js readKept).
    ticketData: readKept(keep),
    afterLoad: () => {
      wrappedWord();
      pruneKeep(store, keep);
      if (fetchesAll(raw)) background();
    },
    // Whether this phone is ready for no signal, as the line "This phone" says it: every load
    // tells the backend, so the trip's organiser can see it (issue 96). null: nothing to say yet.
    getReady: () => readyAnswer(ready ? ready.model() : null),
  });

  // A look-only link (issue 103): Days only, nothing comes up by itself, nothing is fetched, no handler acts.
  const viewer = () => store.state.viewer === true;

  // The optional section (js/wrapped.js, js/views/wrapped.js), when the backend's load says this phone
  // may have it. It opens by itself once on each phone, look-only links too, and only on a load answered in
  // this visit: the saved trip says nothing of it, so one that was switched off stays shut. It is fetched with
  // nothing on the screen first, and opens complete. Its requests go through the plain api, never the store's,
  // and wait while the store has any on their way.
  // The start's own load takes seconds in the backend: beside it what the page needs comes (loading), and no more.
  const wrappedYields = () => storeCalls - (startLoad ? 1 : 0) > 0 || backgroundCalls > 0;
  wrapped = createWrapped({
    api,
    storage: raw,
    online: phoneOnline,
    who: () => (viewer() ? "look-only" : store.state.me || ""),
    shown: () => !!wrappedView && wrappedView.isOpen(),
    busy: () => wrappedYields(),
    loading: () => startLoad === true,
    // Its files from their host, kept locked on the phone, when the backend's answer says how to open them.
    keep: createLockedKeep({
      caches: globalThis.caches,
      fetch: (url, options) => fetch(url, options),
      origin: location.origin,
      storage: navigator.storage,
      online: phoneOnline,
      standalone: () => !!(globalThis.matchMedia && globalThis.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true,
    }),
    // And what opens them, so that they open at the next start before the backend has answered.
    vault: createVault(),
    link: () => storage.getItem("mat.key"),
  });
  // Locked files left behind: the page was closed, or the cache did not answer, while the last link's were deleted.
  if (!hadKey) wrapped.forgetKept();
  wrappedView = mountWrapped(document.body, {
    wrapped,
    phone: document.getElementById("phone"),
    reduce: () => !!(globalThis.matchMedia && globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches),
    // The way in it was opened from carries on, unless the app has just let go of all of it.
    closed: () => queueMicrotask(() => wrappedShown()),
  });
  // The app is in front and nothing else is up.
  const wrappedClear = () => {
    const shows = (id) => {
      const screen = document.getElementById(id);
      return !!screen && !screen.closest("[hidden]");
    };
    return document.visibilityState !== "hidden" && !(sheetOpen() || pop.isOpen() || shows("gate") || shows("first"));
  };
  // And nothing is being done, or was touched a moment ago; nor is somebody on the Wrapped tab, choosing for themselves.
  const handsOff = stillness(window);
  const wrappedCalm = () => {
    const at = document.activeElement;
    const typing = !!at && /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName);
    const moving = days.arrival.isPlaying() || punch.isPlaying();
    return handsOff() && !typing && !moving && tabs.tab() !== "wrapped" && wrappedClear();
  };
  const takeover = createTakeover({
    wrapped,
    view: wrappedView,
    due: () => wrappedAnswered && takeoverDue({ word: wrapped.word(), seen: wrapped.seen(), status: store.state.status, busy: false, demo: clock.demoDay() }),
    calm: wrappedCalm,
    front: () => document.visibilityState !== "hidden",
  });
  // Seen before: its first video is fetched before it is asked for. A look-only link fetches it for a tap only.
  const headStart = createHeadStart({
    wrapped,
    due: () => !viewer() && !!wrapped.word() && wrapped.seen() && !clock.demoDay(),
    // Nobody has opened it: its film waits for the start's own load, answered or failed (the list does not).
    calm: () => !startLoad && !wrappedYields() && wrappedCalm(),
    front: () => document.visibilityState !== "hidden",
  });
  // From one of its ways back: the Settings row during the trip, the Wrapped tab after it, or a look-only link's slip.
  // only: one of its videos by itself ("video", "extra", or a card's id). cards: the whole, at its first card.
  const openWrapped = (from, { only = "", cards = false } = {}) => {
    takeover.byHand();
    if (!only) wrapped.first(cards ? "cards" : "video");
    wrapped.start(only || "whole", { alone: true });
    wrappedView.open({ auto: false, from, only, cards });
  };
  // On the page and the slip the video has a button beside it: the whole is its cards.
  const openWay = (what, from = null) => openWrapped(from, what === "whole" ? { cards: true } : { only: what });
  // After every load that answered. A fault in it is its own: the load's other work goes on.
  function wrappedWord() {
    try {
      const early = !wrapped.word();
      wrappedAnswered = true; // from here on only the word says whether there is a tab
      wrapped.loaded(handheld(window) ? wrappedRaw : null); // on a computer there is none
      keepTab(raw, tabToKeep({ viewer: viewer(), over: tripOver(store.state, Date.now()), word: wrapped.word() }));
      takeover.loaded();
      // Its page was opened before the word came: it fills now.
      if (early && tabs.tab() === "wrapped") wrappedShown();
      headStart.loaded();
    } catch {
      // the app as it is
    }
  }
  // Before the first load has answered, on a phone that has its tab from the last one: the list is asked for beside
  // the load, and its answer gives the word, or says that there is none. On another tab only the list, and not where the
  // phone is asked to save data. A key refused here changes nothing: the load says so too.
  // After what the phone itself keeps has been looked at (wrappedEarly): with that nothing is asked.
  let soonAsked = false;
  let vaultAsked = false;
  let vaultDone = false;
  function wrappedSoon() {
    if (!vaultDone) return;
    const s = store.state;
    const here = tabs.tab() === "wrapped";
    if (!connected || taken.candidate || wrappedAnswered || wrapped.word() || s.status !== "ready" || s.personal !== true || !wrappedTab() || clock.demoDay() || !phoneOnline() || document.visibilityState === "hidden") return;
    if (!here && (soonAsked || navigator.connection?.saveData)) return;
    soonAsked = true;
    if (here) wrapped.first("page");
    wrapped.soon(here ? "whole" : "", () => {
      try {
        if (wrapped.word()) {
          if (tabs.tab() === "wrapped") wrappedShown();
          headStart.loaded();
        } else {
          wrappedAnswered = true;
          keepTab(raw, false);
          lookBar();
        }
      } catch {
        // the load says it
      }
    });
  }
  // Once at every start, as soon as the saved trip says whose phone this is: what the phone keeps of the section is there
  // before the load has answered. Where it may not be, only a wipe that was cut short is finished.
  function wrappedEarly() {
    try {
      const s = store.state;
      if (vaultAsked || s.status === "boot") return;
      vaultAsked = true;
      const may = connected && !taken.candidate && !wrappedAnswered && s.status === "ready" && (s.personal === true || viewer()) && handheld(window) && !clock.demoDay();
      Promise.resolve(wrapped.fromVault(may)).catch(() => false).then((had) => {
        vaultDone = true;
        if (had) {
          lookBar();
          markWrapped();
          wrappedShown();
        } else wrappedSoon();
      }).catch(() => {});
    } catch {
      vaultDone = true; // the load says it
    }
  }
  // The signal, or the app itself, is back: what was on its way carries on.
  function wrappedBack() {
    try {
      takeover.again();
      headStart.again();
      if (wrapped.state().phase !== "idle") wrapped.start();
    } catch {
      // the app as it is
    }
  }

  // Every fetching pass goes through here, so the line "This phone" (issue 84,
  // js/views/ready.js) knows when one starts and when it settles. A call
  // while one runs joins it (js/tickets.js) and tells nobody.
  let ready = null;
  let retryForced = false; // Fetch now met the store saving: once more when it is idle
  function pass(opts, forced = false) {
    if (viewer()) return Promise.resolve(); // no ticket pictures on a look-only link
    if (isFetching(store) || !ready) return fetchMissing(store, keep, opts);
    // The line hears of a pass only once it sends a request (fix round I2): a
    // store check every 20 s whose pictures are all backing off asks nothing,
    // and must not flip the line to "fetching" and back.
    let started = false;
    const p = fetchMissing(store, keep, {
      ...opts,
      onFirst: () => {
        started = true;
        ready.passStarted(forced);
      },
    });
    p.finally(() => {
      // Ended only because the store was saving: not a failure; tried again when it is idle.
      const again = store.busy();
      if (again && forced) retryForced = true;
      // Ended because the setting no longer fetches by itself ("Only when I
      // open one" chosen while it ran): not a failure either. Counted as one,
      // pictures that came meanwhile made the line say "would not fetch, Try
      // again" though nothing had failed (CI run 47597415433, phoneready).
      const stopped = !forced && typeof opts.allowed === "function" && !opts.allowed();
      if (started || forced) ready.passSettled(again || stopped, started);
    });
    return p;
  }
  const background = () => pass({ allowed: () => fetchesAll(raw) });
  // Fetch now (the strip's key 取込, the sheet's key): every missing picture
  // once, soonest first, whatever the You setting says. The setting is not changed. A second tap while a pass runs does nothing.
  function fetchNow() {
    if (isFetching(store) || store.state.online === false || !store.state.ticketsReady) return;
    pass({ force: true, allowed: () => true }, true);
  }
  // A picture just kept may unblock the next one once saving ends: look again then.
  store.subscribe(() => {
    if (store.busy() || !store.state.ticketsReady) return;
    if (retryForced) {
      retryForced = false;
      pass({ force: true, allowed: () => true }, true);
    } else if (fetchesAll(raw)) background();
  });

  // Where the phone is (made above, beside the store): asking starts here.
  where.start();

  // The one clock the Days screen reads. A demo of a day runs in that day's
  // zone (its own, Days.tz, else the trip's) and holds before its day ends.
  const rowOn = (date) => (store.state.eves || []).concat(store.state.days || []).find((d) => d && d.date === date) || null;
  const clock = createClock({
    getTz: (date) => zoneOf(store.state.trip, rowOn(date)),
    getSpan: (date) => daySpan(store.state, date),
  });
  const tabs = mountTabs(store, raw);

  const phone = document.getElementById("phone");
  // #phone carries is-viewer while on a look-only link (from the saved trip on, before the first load answers).
  // Its line at the foot (look A) says when the plan was last up to date, or why it can't be (offWord); not announced.
  const vwLine = document.getElementById("vwLine");
  const vwFresh = document.getElementById("vwFresh");
  const markViewer = () => {
    const on = viewer();
    phone.classList.toggle("is-viewer", on);
    if (!on || !vwFresh) return;
    const s = store.state;
    const words = s.online === false ? offWord(s) : typeof s.checkedAt === "number" ? freshText(s.checkedAt) : "";
    if (vwFresh.textContent !== words) vwFresh.textContent = words;
    const label = "View-only link" + (words ? ". " + words : "");
    if (vwLine.getAttribute("aria-label") !== label) vwLine.setAttribute("aria-label", label);
  };
  store.subscribe(markViewer);
  markViewer();
  // The optional section's way back on a look-only link, which has no Settings and no tabs: a slip above the foot
  // line, once it has been seen (js/views/wrappedtab.js).
  const slipEl = document.getElementById("wrappedSlip");
  const slip = mountWays(slipEl, { wrapped, view: wrappedView, kind: "slip", open: openWay, byHand: () => takeover.byHand(), stays: () => takeover.going(), here: () => !slipEl.hidden && !wrappedView.isOpen(), clear: () => wrappedClear() });
  const markWrapped = () => {
    const on = !!(viewer() && wrapped.word() && wrapped.seen());
    if (on !== slipEl.hidden) return;
    slipEl.hidden = !on;
    phone.classList.toggle("has-slip", on);
    if (on && !wrappedView.isOpen()) slip.show();
    else if (!on) {
      slip.hide();
      slip.update();
    }
  };
  store.subscribe(markWrapped);
  wrapped.subscribe(markWrapped);
  markWrapped();
  function wrappedShown() {
    try {
      if (!wrapped.word() || wrappedView.isOpen() || document.visibilityState === "hidden") return;
      if (tabs.tab() === "wrapped") wrappedPage.show();
      if (!slipEl.hidden) slip.show();
    } catch {
      // the app as it is
    }
  }
  // The app is not in front: nothing more is fetched for them until it is again. One that is open is left as it is.
  function wrappedAway() {
    try {
      takeover.away();
      headStart.away();
      if (wrappedView.isOpen()) return;
      wrappedPage.hide();
      slip.hide();
    } catch {
      // the app as it is
    }
  }
  // Is this phone ready for no signal (issue 84): its sheet, and what the
  // strip at the top says (js/views/ready.js).
  ready = readyView = mountReady(phone, store, {
    keep,
    clock,
    storage: raw,
    durable: durableStorage,
    onFetch: () => fetchNow(),
    beforeOpen: () => closeForDays(),
    refillShell: () => refillShell(),
  });
  // A ready answer that changed since the backend last took it is said by a
  // load of its own once it has held 30 s (js/store.js readyTick): looked at
  // on every change of the line, at the 20-second look, and when it is due.
  let readyTimer = null;
  const readyTick = () => {
    clearTimeout(readyTimer);
    readyTimer = null;
    const ms = store.readyTick();
    if (typeof ms === "number" && ms > 0) readyTimer = setTimeout(readyTick, ms + 50);
  };
  ready.subscribe(() => readyTick());
  // Ring up on Days shows Money while the register is open, so each line is
  // seen printing onto the receipt, and goes back to Days when it closes.
  // Borrowed: mat.tab is left as it was.
  let borrowed = false;
  const register = mountRegister(phone, store, {
    storage: raw,
    onClose: () => {
      if (!borrowed) return;
      borrowed = false;
      tabs.showTab("days", false);
    },
  });
  // Take all back (bulk C): this phone's record of each Add from the list,
  // shown on the added screen and in History.
  const takeBack = createTakeBack(store, { storage: raw });
  // One sheet at a time: opening one closes the others.
  const history = mountHistory(phone, store, { takeBack });
  // The Days sheets: the hotel card, the list of every day and the stop sheet.
  // The hotel card's Edit opens Edit stay (js/views/staysheet.js); its Done or a
  // finished Save opens the card again. Show booking holds the booking up.
  // The driver's screen (js/views/driver.js), mounted once: the hotel card's
  // 運転手さんへ and an open stop's 行先 (#95) both hold it up.
  const driver = mountDriver(phone);
  compass = mountCompass(phone, store, { clock, storage: raw, where });
  showTonight = () => {
    if (store.state.status !== "ready") return false;
    const opener = document.activeElement;
    closeForDays();
    return compass.open(null, () => opener?.focus({ preventScroll: true }));
  };
  const stayCard = mountStayCard(phone, store, {
    driver,
    where,
    keep,
    clock,
    onCompass: id => {
      stayCard.close(false);
      compass.open(id, () => {
        if (stayCard.open(id)) phone.querySelector("#stay .sy-cp")?.focus({ preventScroll: true });
      });
    },
    // to "entry": the card's Type it in (issue 136), Edit stay scrolled to Getting in.
    onEdit: (id, to) => {
      stayCard.close(false);
      staySheet.open(id, { to });
    },
    onBooking: (id, button) => stub.openStay(id, button),
  });
  const allDays = mountAllDays(phone, store, { clock, onPick: (i) => days.goDay(i), onFind: (id) => { tabs.showTab("days", false); days.goStop(id); } });
  const stopSheet = mountStopSheet(phone, store, { keep, storage: raw });
  const staySheet = mountStaySheet(phone, store, keep, { onClose: (id) => stayCard.open(id) });
  // The owner's trip check (issue 86): its sheet, opened from You (js/views/check.js).
  // A row's tap has closed the sheet; this opens the thing to fix, over Days.
  const tripCheck = mountCheck(phone, store, {
    clock,
    // The owner's own row of the roll call (issue 96): this phone's answer now.
    ready: { answer: () => readyAnswer(ready.model()), subscribe: (fn) => ready.subscribe(fn) },
    beforeOpen: () => closeForDays(),
    onOpenLine: (to) => {
      closeForDays();
      // Someone owed money with no e-Transfer address (#166): Money, where the slip says it,
      // or You at the address field when it is the owner's own.
      if (to.type === "money" || to.type === "you-mail") {
        tabs.showTab("money", false);
        if (to.type === "you-mail") openYou(null, { to: "mail" });
        return;
      }
      tabs.showTab("days", false);
      if (to.type === "stop") stopSheet.edit(to.id, to.at ? { at: to.at } : undefined);
      else if (to.type === "stay-edit") staySheet.open(to.id, { to: to.to });
      else if (to.type === "stay") stayCard.open(to.id);
      else if (to.type === "day") days.goDay(Math.max(0, (store.state.days || []).findIndex((d) => d && d.date === to.date)), false);
      // No arrival papers (#139): the Papers sheet, where the QR goes.
      else if (to.type === "papers") papers.open(youKey());
    },
  });
  // The friends' links (issue 92): its sheet, opened from You, on the owner's phone only (js/views/links.js).
  // The copy never goes through a field of the page: the link's key is never in it.
  const links = mountLinks(phone, store, {
    beforeOpen: () => closeForDays(),
    copy: (text) => copyText(text, { noField: true }),
  });
  // The stamp book, a panel like History, opened from the Days bar or today's ticket.
  const book = mountStampBook(phone, store, { where });
  // The Photo Desk (写真部): a panel like the stamp book, opened from its key in the
  // bottom bar (写真部 Photos, in You's place: look A, Mo 2026-12-11).
  // Closed after the key it came from went (the desk said off while it was open): focus to the Days key.
  // now: the trip's clock, so the frames' windows follow the Days clock (and the e2e clock).
  photoView = mountPhotoDesk(phone, store, { getDesk: () => photoDesk, storage: raw, focusBack: () => focusAway(), now: () => clock.now() });
  // The way in, the key in the bottom bar (layBar): openPhotoDesk(button) opens the panel
  // (Close gives focus back to the button), photoView.available() says whether the key is
  // there, and photoView.subscribe(fn) hears when that may have changed.
  // opts.frame: a frame number, shown on the Now card (the frame prompt, brief 2).
  const openPhotoDesk = (from, opts) => {
    if (viewer()) return; // a look-only link has no desk (issue 103)
    closeForDays();
    photoView.open(from || null, opts || {});
  };
  // The frames as the Days rows and the stub draw them (frame-on-cards 2): the desk's model while the
  // last load says the desk is on for this person; else nothing. subscribe: the desk came, went or changed.
  const DESK_OFF = { on: false, frames: [], photos: [], stars: [], picks: [], quiet: [], me: null };
  const deskOn = () => !viewer() && !!store.state.trip && store.state.trip.photoDesk === "on";
  const framesFeed = {
    model: () => (photoDesk && deskOn() ? photoDesk.model() : DESK_OFF),
    subscribe: (fn) => photoView.subscribe(fn),
  };
  store.subscribe(() => startPhotos());
  startPhotos();
  // Settings in the corner (look C, Mo 2026-12-11): the person's seal with the word Settings at the
  // top right of each screen's head (js/views/seal.js): Days, To-do, Tickets, Wrapped and Money (the Photos
  // panel has none for now: its head is being redrawn). Each opens Settings and is where focus goes
  // back to. The phone's class has-seal says whether they show: a trip loaded and not a view-only
  // link (css/base.css; in the rail, held sideways or on a computer, the Settings key stands in the
  // rail instead).
  const settingsSeal = (id) => mountSettingsSeal(store, { id, onOpen: (b) => openYou(b) });
  const sealsOn = () => store.state.status === "ready" && !viewer();
  phone.classList.toggle("has-seal", sealsOn());
  store.subscribe(() => phone.classList.toggle("has-seal", sealsOn()));

  // The Wrapped tab's page: fetched when the tab is opened, not before.
  const wrappedPage = mountWays(document.getElementById("vWrapped"), {
    wrapped, view: wrappedView, kind: "page", open: openWay, byHand: () => takeover.byHand(), stays: () => takeover.going(),
    here: () => tabs.tab() === "wrapped" && !wrappedView.isOpen(),
    clear: () => wrappedClear(),
    seal: settingsSeal("sealWrapped"),
    // The tab is up before the load has answered: the page's waiting word, or that nothing can come.
    early: () => (!wrappedTab() ? "" : !store.state.hasNetwork || store.state.online === false ? offWord(store.state) : "Getting ready"),
  });
  tabs.onShown((t) => {
    if (t !== "wrapped") {
      wrappedPage.hide();
      return;
    }
    wrappedSoon();
    wrappedPage.show();
  });

  // The stamp that comes up on open: stamp zero (the roll call) until it is pressed, each trip
  // day's stamp until pressed or dismissed (js/views/stamppop.js). Never over anything else: while a sheet,
  // the register, the book, the demo or a first-open screen is up, nothing comes up, and it is
  // tried again at the next open.
  // A sheet is open (skip: not counting this one). One list, for the stamp pop-up and the paper tags alike.
  const sheetOpen = (skip) => !!tabs.sheet() || [register, line, history, you, bulk, driver, compass, stub, bookingSheet, mealSheet, papers, paperSheet, stayCard, allDays, stopSheet, staySheet, book, photoView, ready, tripCheck, links, wrappedView].some((x) => x !== skip && x.isOpen());
  const popBusy = () => {
    if (viewer()) return true; // a look-only link: no stamp ever comes up (issue 103)
    // Tests that are not about it switch it off (tests/e2e/helpers.cjs open()), beside the fake backend only.
    if (typeof globalThis.MAT_FAKE_API === "function" && globalThis.MAT_TEST_NOPOP === true) return true;
    const s = store.state;
    if (s.status !== "ready" || !s.me || clock.demoDay()) return true;
    // Never over the tickets: the Tickets tab (the pass case) is showing. Never at the door: the quiet below.
    if (tabs.tab() === "tickets") return true;
    return sheetOpen();
  };
  const pop = mountStampPop(phone, store, {
    storage: raw,
    where,
    ready: { model: () => ready.model(), subscribe: (fn) => ready.subscribe(fn) },
    isBusy: popBusy,
    // Never at the door (js/stamppop.js popQuiet, #183): the person's next ticket within 3 hours; for a day
    // stamp also the hour after one, and arrival night from the trip's first day on.
    quiet: (due) => popQuiet(store.state, Date.now(), (x) => !!keep && keep.have(x), due.kind),
    owner: () => tripCheck.owner(),
    // Put down: a board that waited for it is tried now (moments, below).
    onClose: () => moments.afterStamp(),
  });
  // The real ticket, torn off the day's ticket (js/views/stub.js); a stay's
  // booking off its hook, its night by the trip's clock.
  // A ticket still to come's "Add a screenshot" opens Edit at the Ticket part (issue #125).
  // Online check-in (#180 C): this phone's own "Checked in" ticks (mat.checkin), the window by the trip's clock.
  const checkin = createCheckin(raw, store, () => clock.now());
  const stub = mountStub(phone, store, keep, {
    clock: () => tripNow(store.state, clock.now()),
    checkin,
    // A frame's line under the ticket: the stub is put away and Photos opens on that frame
    // (Close gives focus to the same frame's line on Days, when it is there).
    frames: framesFeed,
    onFrame: (n) => {
      if (viewer()) return;
      stub.close(false);
      const back = document.querySelector('#rail .r-fr[data-frame="' + n + '"]');
      openPhotoDesk(back || document.getElementById("dayCount"), { frame: n });
    },
    onAdd: (id) => {
      closeForDays();
      stopSheet.edit(id, { at: "ticket", coming: true });
    },
    // A paper's Edit (issue #94): its sheet, over the papers sheet.
    onEditPaper: (id) => paperSheet.edit(id),
  });
  // A booking (version 50, 1A): its slip on an open stop opens a sheet of the
  // reservation pad; a page tapped there is enlarged alone by the stub.
  // Mounted after the stub, so an enlarged page takes Escape first.
  const bookingSheet = mountBookingSheet(phone, store, keep, {
    beforeOpen: () => closeForDays(),
    onPage: (id, box) => stub.openPage(id, box),
  });
  // Papers for the whole trip (issue #94, look B): the 書類 slip on Tickets
  // opens the papers sheet; a paper with pictures is held up by the stub over
  // it; Add and Edit open the paper's own sheet over it, and closing that
  // leaves the papers sheet where it was. Mounted after the stub, so the stub
  // takes Escape first.
  const paperSheet = mountPaperSheet(phone, store, keep, {
    onClose: () => {
      const back = papers.isOpen() ? document.getElementById("papersAdd") : null;
      if (back) back.focus({ preventScroll: true });
    },
  });
  const papers = mountPapers(phone, store, keep, {
    clock,
    beforeOpen: () => closeForDays(),
    onPaper: (id, row) => stub.openPaper(id, row),
    onEdit: (id) => paperSheet.edit(id),
    onAdd: () => paperSheet.add(),
  });
  // A meal's slip (the meal line): a box with picks on the day's ticket opens
  // it; Show staff holds up the driver's card with the shop's words over it,
  // and closing that comes back to the slip.
  const mealSheet = mountMealSheet(phone, store, {
    onStaff: (pick, back) => driver.open({
      mark: "食",
      title: pick.name || pick.nameJp,
      nameJp: pick.nameJp,
      addressJp: "",
      to: "お店の方へ",
      ask: ["このお店を", "探しています。"],
      foot: "Show this to ask the way, or at the door.",
    }, back),
    photos: (ids) => store.mealPhotos(ids),
  });
  const closeDaySheets = () => {
    compass.close(false);
    driver.close(false);
    mealSheet.close(false);
    stub.close(false);
    paperSheet.close(false);
    papers.close(false);
    bookingSheet.close(false);
    stayCard.close(false);
    allDays.close(false);
    stopSheet.close(false);
    staySheet.close(false);
    book.close(false);
    ready.close(false);
    tripCheck.close(false);
    links.close(false);
    photoView.close(false);
    pop.close(false);
  };
  // A tab switch closes them (they belong to Days).
  document.getElementById("nav").addEventListener("click", (ev) => {
    if (!ev.target.closest("button[data-tab]")) return;
    borrowed = false;
    closeDaySheets();
    closeBeforeSheet(false);
  });
  // A phone is never left pretending unseen (R34): the demo ends by itself
  // when the app comes back after more than 10 minutes away, or on another
  // real trip-zone day than the one it started on. Real time, not the demo's.
  const realToday = () => tripNow(store.state, Date.now()).date;
  let demoOn = null; // the real trip-zone day the demo was started on
  let hiddenAt = null;
  let touched = false; // the person has tapped, scrolled or typed since this open began: nothing comes up over them
  let touches = 0; // every tap, scroll or key, counted (the frame slip after a stamp: none since it was put down)
  for (const type of ["pointerdown", "keydown", "wheel", "touchmove"]) document.addEventListener(type, () => ((touched = true), touches++), { capture: true, passive: true });
  let popHiddenAt = null; // when the page went out of sight (real time): 30 minutes away is an open
  // The one rule: a running demo ends when it was left more than 10 minutes
  // in the background, or the real trip-zone day is no longer the one it
  // started on. Checked on return to the foreground and, while a demo runs,
  // by a slow timer (a visible phone is never left pretending unseen).
  const endStaleDemo = (away) => {
    if (clock.demoDay() && (away > DEMO_AWAY_MS || realToday() !== demoOn)) clock.stop();
  };
  let hiddenDay = null; // the Days clock's date (real time) when the page went out of sight
  // A new open (issue #161): what was left up is put away, except a ticket
  // whose stop is today and starts within the hour or is under way (js/plan.js
  // ticketStays; a stub on another person's code goes back to this phone's
  // own, #142), a register with anything typed in it (an untouched one is put
  // away; #141 fix round 1), a sheet with something typed and not saved, and a
  // form being filled in (a stop, a stay, a paper, tickets being added) with
  // what is under it. Only what is on screen changes, never what is typed,
  // saved or queued. The Links sheet is never put away: a link just made lives
  // only on screen until it is handed over. True when something stays up.
  const putAway = () => {
    const ticket = stub.newOpen((id) => ticketStays(store.state, id, clock.now()));
    const receipt = register.newOpen();
    if ([stopSheet, staySheet, paperSheet, bulk].some((x) => x.isOpen())) return true;
    let kept = ticket || receipt || links.isOpen();
    for (const x of [line, you, allDays]) {
      if (x.typing()) kept = true;
      else x.close(false);
    }
    for (const x of [bookingSheet, mealSheet, compass, stayCard, driver, papers, history, book, photoView, ready, tripCheck]) x.close(false);
    return kept;
  };
  // Then the screen a fresh load opens on (the tabs' opening rule without the
  // kept tab): Days, or Money after the trip while something is left to settle (#99).
  const openFresh = () => {
    borrowed = false;
    // A new open starts Money at its top too, even when it was the screen left showing (#172, fix round 1).
    document.getElementById("vMoney").scrollTop = 0;
    tabs.showTab(tripOver(store.state, Date.now()) && unsettled(store.state) ? "money" : "days", false);
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      hiddenAt = Date.now();
      popHiddenAt = hiddenAt;
      hiddenDay = realToday();
      return;
    }
    const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
    hiddenAt = null;
    endStaleDemo(away);
    const gone = popHiddenAt === null ? 0 : Date.now() - popHiddenAt;
    popHiddenAt = null;
    // A new open: 30 minutes or more away (the stamp's rule), or back on another trip day (#161).
    const onReturn = stampReturn(gone, pop.isPressed());
    const newDay = newTripDay(store.state, hiddenDay, Date.now());
    hiddenDay = null;
    if (!onReturn && !newDay) return;
    touched = false; // a new open begins
    if (onReturn === "days") {
      pop.close(false);
      tabs.showTab("days", false);
    } else if (onReturn) pop.tryOpen();
    // After the stamp's try, so anything up at the return still keeps the stamp down as before (#142).
    if (!putAway()) openFresh();
    openedAt = Date.now();
    moments.tryPlay();
  });
  // The slow timer exists only while a demo runs.
  let demoGuard = null;
  clock.subscribe(() => {
    if (clock.demoDay() && !demoGuard) demoGuard = setInterval(() => endStaleDemo(0), DEMO_GUARD_MS);
    else if (!clock.demoDay() && demoGuard) {
      clearInterval(demoGuard);
      demoGuard = null;
    }
  });
  const you = mountYou(phone, store, {
    storage: raw,
    // Done gives focus back to the way in that is on screen (the seal it was opened from, the seal of
    // the screen showing, or the Settings key in the bar or the rail).
    youKey: () => youKey(),
    demo: clock,
    where,
    getKey: () => storage.getItem("mat.key"),
    // A computer's window shows Days and Money side by side (Before takes the Days pane while it is the tab).
    screen: () => (tabs.tab() === "before" ? "To-do" : tabs.tab() === "tickets" ? "Tickets" : tabs.tab() === "wrapped" ? "Wrapped" : isWide() ? "Days and Money" : tabs.tab() === "days" ? "Days" : "Money"),
    // Try another day: Days follows the demo clock from the picked day's
    // 07:00. Nothing is stored, so a reload ends it.
    onDemo: (date) => {
      you.close(false);
      register.close();
      borrowed = false;
      closeDaySheets();
      tabs.showTab("days", false);
      demoOn = realToday();
      clock.start(date);
      // The clock's own change already jumped the rail; this is for picking
      // the day that is already running, which changes nothing it can see.
      days.goDay(Math.max(0, (store.state.days || []).findIndex((d) => d && d.date === date)));
    },
    onHistory: () => {
      you.close(false);
      history.open();
    },
    // The Tickets tab, while the Wrapped tab has its key's place.
    ticketsHere: () => wrappedTab(),
    onTickets: () => {
      you.close(false);
      tabs.showTab("tickets");
      const key = youKey();
      if (key) key.focus({ preventScroll: true });
    },
    // The optional section again: its row, while there is one and no tab for it.
    wrappedLabel: () => (wrapped.word() && !wrappedTab() ? wrapped.word().label : ""),
    wrappedLive: () => !!wrapped.word(),
    onWrapped: () => {
      you.close(false);
      openWrapped(youKey());
    },
    onTips: () => tips.reset(),
    // Trip check (the owner's phone only): the sheet over Days, You closing first.
    checkCount: () => tripCheck.count(),
    // This phone: the row in You says whether it works with no signal; a tap opens the sheet "This phone".
    phone: { model: () => (ready ? ready.model() : null), subscribe: (fn) => (ready ? ready.subscribe(fn) : () => {}) },
    onPhone: () => {
      you.close(false);
      // Done gives focus back to the You key (the row it came from is in a sheet that has closed).
      ready.open(youKey());
    },
    onCheck: () => {
      you.close(false);
      // Done gives focus back to the You key (the row it came from is in a sheet that has closed).
      tripCheck.open(youKey());
    },
    onLinks: () => {
      you.close(false);
      links.open(youKey());
    },
    // 一括 Add tickets: its own sheet, where You stands (the Money pane on a computer).
    // On the owner's phone it opens straight on the list's slip (bulk C).
    onBulk: () => {
      you.close(false);
      bulk.openStart();
    },
    // 書類 Papers (issue #94 fix round 1): the papers sheet, before and during the trip;
    // Done gives focus back to the You key.
    onPapers: () => {
      you.close(false);
      papers.open(youKey());
    },
    // The notice "4 new tickets from the list": the same sheet, opened on the list's review.
    onListCheck: () => {
      you.close(false);
      bulk.openList();
    },
    // Ticket pictures: back to every one, the fetching starts at once.
    onTixMode: (mode) => {
      if (mode === "all" && store.state.ticketsReady) background();
      ready.update();
    },
    // Forget this phone: the trip, the key and every setting, the offline
    // copy and the worker, then the no-key screen.
    onForget: () => {
      const run = forgetAll();
      forgetting = run;
      run
        .finally(() => {
          if (forgetting === run) forgetting = null;
        })
        .catch(() => {});
      return run;
    },
  });
  async function forgetAll() {
    keyHere = null;
    // Location first: nothing asks the phone or writes mat.where back after this.
    resetWhere();
    wrappedView.close();
    // The store is marked wiped first (nothing is written or sent after it),
    // then the ticket pictures: their open database would hold up its deletion.
    store.forgot();
    stub.close(false);
    const gone = wrapped.wipe();
    await Promise.all([keep.wipe(), planKeep.wipe(), gone]);
    let session = null;
    try {
      session = window.sessionStorage;
    } catch {
      session = null;
    }
    await forgetPhone({
      storages: [raw, session].filter(Boolean),
      indexedDB: globalThis.indexedDB || null,
      caches: globalThis.caches || null,
      serviceWorker: (navigator && navigator.serviceWorker) || null,
      // The worker is registered as "sw.js" next to the page: its scope is
      // that directory, and only a registration with exactly it is ours.
      scope: new URL("./", new URL("sw.js", document.baseURI)).href,
    });
    you.close(false);
  }
  // Bulk add of tickets (js/views/bulkadd.js), opened from You. Whatever
  // closes You closes it too (a tab, another sheet, Forget); what it sorted, or
  // its adding, carries on behind and is there when it is opened again.
  const bulk = mountBulkAdd(phone, store, keep, {
    onOpenDay: (date) => {
      register.close();
      borrowed = false;
      closeDaySheets();
      tabs.showTab("days", false);
      days.goDay(Math.max(0, (store.state.days || []).findIndex((d) => d && d.date === date)));
    },
    onClose: (restoreFocus) => {
      const b = youKey();
      if (restoreFocus && b) b.focus({ preventScroll: true });
    },
    // What the list's look found: the notice in You (the owner's phone only).
    onList: (info) => you.setListNotice(info),
    storage: raw,
    takeBack,
  });
  const closeYou = you.close;
  you.close = (restoreFocus) => {
    bulk.close(false);
    closeYou(restoreFocus);
  };
  const line = mountLine(phone, store, {
    onEdit: (id) => {
      line.close(false);
      register.edit(id);
    },
  });
  const ring = (day, title = "") => {
    if (viewer()) return; // issue 103: nothing is rung up on a look-only link
    if (!(store.state.trip && store.state.trip.start)) return;
    line.close(false);
    history.close(false);
    you.close(false);
    closeDaySheets();
    if (tabs.tab() === "days") {
      borrowed = true;
      tabs.showTab("money", false);
    }
    register.open(day, title);
  };
  // Opening a Days sheet closes the register, the line sheet, History,
  // Settings and the other Days sheets.
  const closeForDays = () => {
    register.close();
    line.close(false);
    history.close(false);
    you.close(false);
    closeDaySheets();
  };
  // "Before we go": the bookings and prep from the planner, on its own tab
  // until the trip's first day. The tab is in the bar only while the list
  // says so; if it goes while it is showing, the person lands on Days. From
  // the first day its place is the Tickets key (the pass case), and the items
  // still open are a slip on the Tickets tab that shows the pad as a sheet.
  const beforeBtn = document.getElementById("beforeBtn");
  const photosBtn = document.getElementById("photosBtn");
  const youBtn = document.getElementById("youBtn");
  // The Photos key: only when the last load said the desk is on for this person (trip.photoDesk,
  // backend deskShown_; kept with the saved trip, so it holds with no signal), never on a look-only
  // link, and not once this visit's own answer has said off or no frames (photos.js reachable).
  // Before any load has said "on": the bar as it was, You in it.
  const photosKeyOn = () => {
    const t = store.state.trip;
    if (viewer() || !t || t.photoDesk !== "on") return false;
    return !photoDesk || photoDesk.reachable();
  };
  const beforeN = document.getElementById("beforeN");
  const ticketsBtn = document.getElementById("ticketsBtn");
  const ticketsN = document.getElementById("ticketsN");
  const pillRoll = rollingCount(beforeN); // a change after the count has settled rolls in
  const tixRoll = rollingCount(ticketsN);
  let listState = { show: false, open: 0, mine: 0 }; // what the Before list last said (mine: how many are yours, #91)
  let caseState = { on: false, todayLeft: 0, over: false }; // what the pass case last said
  let passCase = null;
  // A key that goes while it has focus hands it on: the Days key, or in WIDE
  // (where it is hidden) the rail's first key that shows.
  const focusAway = () => {
    const keys = [...document.querySelectorAll("#nav button")];
    const daysBtn = document.querySelector('#nav button[data-tab="days"]');
    const to = daysBtn && daysBtn.getClientRects().length ? daysBtn : keys.find((k) => k.getClientRects().length);
    if (to) to.focus({ preventScroll: true });
  };
  // The way back to Settings that is on screen now, for Settings and a sheet opened from it to give
  // focus back to: the key Settings was opened from, else the seal of the screen showing (look C,
  // Mo 2026-12-11), else the Settings key in the bar or the rail, else the Days key.
  let youFrom = null; // the key Settings was last opened from (openYou)
  const usableKey = (b) => !!b && b.isConnected && !b.hidden && b.getClientRects().length > 0 && !b.closest("[inert]");
  function youKey() {
    if (usableKey(youFrom)) return youFrom;
    for (const id of ["sealDays", "sealBefore", "sealTickets", "sealWrapped", "sealMoney", "youBtn"]) {
      const b = document.getElementById(id);
      if (usableKey(b)) return b;
    }
    const daysBtn = document.querySelector('#nav button[data-tab="days"]');
    return usableKey(daysBtn) ? daysBtn : [...document.querySelectorAll("#nav button")].find(usableKey) || null;
  }
  // After the trip, on a phone that may see the optional section, its tab has the Tickets key's place; Tickets is
  // then in Settings (js/views/you.js). Not on a look-only link, which has no tabs.
  const wrappedBtn = document.getElementById("wrappedBtn");
  function wrappedTab() {
    return tabDue({ viewer: viewer(), unread: store.state.status === "boot", over: tripOver(store.state, Date.now()), answered: wrappedAnswered, word: wrapped.word(), kept: tabKept(raw), handheld: handheld(window) });
  }
  let keptFor = storage.getItem("mat.key"); // whose link the kept flag is of
  // The key's hint, until its page has been the tab once: the class `fresh` and a "New" tag (css/wrapped.css).
  const newTag = document.createElement("span");
  newTag.className = "new-tag";
  newTag.setAttribute("aria-hidden", "true"); // the key's own name says it
  newTag.textContent = "New";
  function paintHint() {
    const bar = { tab: wrappedTab(), active: tabs.tab() === "wrapped", viewer: viewer(), handheld: handheld(window) };
    // Asked only where the key could wear it.
    if (hintDue({ ...bar, unseen: true })) unseen ??= tabUnseen(raw);
    const on = hintDue({ ...bar, unseen });
    if (on === wrappedBtn.classList.contains("fresh")) return;
    wrappedBtn.classList.toggle("fresh", on);
    if (on) {
      wrappedBtn.append(newTag);
      wrappedBtn.setAttribute("aria-label", "Wrapped, new");
    } else {
      newTag.remove();
      wrappedBtn.removeAttribute("aria-label");
    }
  }
  tabs.onShown((t) => {
    if (t === "wrapped") {
      markTabSeen(raw);
      unseen = false; // for this visit, kept or not
    }
    paintHint();
  });
  let tabWas = false; // as the bar was last laid
  // Lays the bar out from both: Before (before the trip), Tickets (from its first day) or Wrapped (after it) in the second place.
  function layBar() {
    const tripOn = caseState.on;
    const wrap = (tabWas = wrappedTab());
    const showBefore = listState.show && !tripOn;
    const open = listState.open;
    const deskOn = photosKeyOn();
    const youHadFocus = deskOn && document.activeElement === youBtn;
    const hadFocus = (!showBefore && document.activeElement === beforeBtn) || ((!tripOn || wrap) && document.activeElement === ticketsBtn) || (!wrap && document.activeElement === wrappedBtn) || (!deskOn && document.activeElement === photosBtn);
    beforeBtn.hidden = !showBefore;
    ticketsBtn.hidden = !tripOn || wrap;
    wrappedBtn.hidden = !wrap;
    paintHint(); // in the same turn as the key: never the plain one first
    // The Photo Desk's key (look A, Mo 2026-12-11): in You's place while the desk can be opened
    // (css/money.css hides You then, in the phone's bar only). Off, on a look-only link, or not
    // yet started: the bar as it was, You in it.
    photosBtn.hidden = !deskOn;
    document.getElementById("nav").classList.toggle("has-photos", deskOn);
    phone.classList.toggle("has-photos", deskOn);
    // The You key had focus and went: the key in its place takes it (in the rail You stays).
    if (youHadFocus && !youBtn.getClientRects().length) photosBtn.focus({ preventScroll: true });
    // Five keys: Ring up is the middle one (before Money). Four: it is last. The DOM order is the visual and focus order.
    const five = showBefore || tripOn || wrap;
    const ringBtn = document.getElementById("ring");
    const navEl = document.getElementById("nav");
    const moneyBtn = navEl.querySelector('button[data-tab="money"]');
    const wantBefore = five ? moneyBtn : null;
    if (ringBtn && moneyBtn && (five ? ringBtn.nextElementSibling !== moneyBtn : ringBtn.nextElementSibling !== null)) {
      const had = document.activeElement === ringBtn;
      navEl.insertBefore(ringBtn, wantBefore);
      if (had) ringBtn.focus({ preventScroll: true });
    }
    beforeN.hidden = !showBefore || open < 1;
    beforeN.textContent = open > 0 ? String(open) : "";
    // A change while the app is open rolls the new number in; the first count shown, and loading, do not.
    if (showBefore && open > 0) pillRoll.set(open);
    else pillRoll.reset();
    beforeBtn.setAttribute("aria-label", tabName(open, listState.mine || 0));
    // The Tickets key: today's tickets still to come, no badge at none.
    const left = caseState.todayLeft;
    ticketsN.hidden = !tripOn || left < 1;
    ticketsN.textContent = left > 0 ? String(left) : "";
    ticketsN.classList.toggle("is-2", left > 9);
    if (tripOn && left > 0) tixRoll.set(left);
    else tixRoll.reset();
    ticketsBtn.setAttribute("aria-label", left > 0 ? "Tickets, " + left + " still to come today" : "Tickets");
    // The slip on the Tickets tab: the items still open, from the first day on, until the last day is over (#99).
    if (passCase) passCase.setBefore(tripOn && listState.show && !caseState.over ? open : 0);
    // The list has gone (all ticked): its sheet goes with it, and focus that was in it goes to the Tickets key.
    if (!listState.show && tabs.sheet()) closeBeforeSheet(document.getElementById("vBefore").contains(document.activeElement));
    if (!showBefore && tabs.tab() === "before") tabs.showTab("days", false);
    if (!tripOn && tabs.tab() === "tickets") tabs.showTab("days", false);
    // Switched off: Days. The other way nothing moves: whoever is on Tickets when the trip ends stays there.
    if (!wrap && tabs.tab() === "wrapped") tabs.showTab("days", false);
    if (hadFocus && wrap && wrappedBtn.getClientRects().length) wrappedBtn.focus({ preventScroll: true });
    else if (hadFocus) focusAway();
  }
  const todos = mountTodos(document.getElementById("vBefore"), store, {
    clock,
    onState: (st) => {
      listState = st;
      layBar();
    },
  });

  // The Before pad as a sheet over the Tickets tab: a Done key on its top,
  // a scrim behind it; Done, the scrim, Escape or any tab key close it.
  const vBefore = document.getElementById("vBefore");
  const sheetTop = document.createElement("div");
  sheetTop.className = "sheet-top bs-top";
  const sheetName = document.createElement("span");
  sheetName.textContent = "To-do";
  const sheetDone = document.createElement("button");
  sheetDone.type = "button";
  sheetDone.id = "beforeDone";
  sheetDone.textContent = "Done";
  sheetTop.append(sheetName, sheetDone);
  vBefore.prepend(sheetTop);
  // The To-do tab's head: only the seal, at the right, above the pad (not while the pad is a sheet).
  const beforeHead = document.createElement("div");
  beforeHead.className = "set-head";
  beforeHead.append(settingsSeal("sealBefore"));
  sheetTop.after(beforeHead);
  const beforeScrim = document.createElement("div");
  beforeScrim.className = "scrim";
  beforeScrim.id = "beforeScrim";
  beforeScrim.hidden = true;
  phone.append(beforeScrim);
  let sheetOpener = null;
  tabs.onSheet((on) => {
    beforeScrim.hidden = !on;
    phone.classList.toggle("before-open", on);
    if (on) {
      vBefore.scrollTop = 0;
      todos.shown();
    }
  });
  function openBeforeSheet(from) {
    if (tabs.tab() !== "tickets" || !listState.show) return;
    sheetOpener = from || null;
    tabs.setSheet(true);
    sheetDone.focus({ preventScroll: true });
  }
  function closeBeforeSheet(restoreFocus = true) {
    if (!tabs.sheet()) return;
    const back = sheetOpener;
    sheetOpener = null;
    tabs.setSheet(false);
    if (!restoreFocus) return;
    const to = back && back.isConnected ? back : document.getElementById("pcSlip") || (usableKey(ticketsBtn) ? ticketsBtn : youKey());
    if (to && to.getClientRects().length) to.focus({ preventScroll: true });
  }
  sheetDone.addEventListener("click", () => closeBeforeSheet());
  beforeScrim.addEventListener("click", () => closeBeforeSheet());
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !ev.isComposing && !viewer() && tabs.sheet()) closeBeforeSheet();
  });

  // The Tickets tab: the pass case (js/views/passcase.js).
  passCase = mountPassCase(document.getElementById("vTickets"), store, {
    clock,
    keep,
    where,
    onTicket: (id, button) => {
      closeForDays();
      stub.open(id, button);
    },
    // The hook's Show booking: the same booking the hotel card shows.
    onStay: (id, button) => {
      closeForDays();
      stub.openStay(id, button);
    },
    onBefore: (button) => openBeforeSheet(button),
    onPapers: (button) => papers.open(button),
    // A ticket still to come (issue #125): Add a screenshot opens Edit at the
    // Ticket part; with no reference, Show booking opens the booking sheet.
    onAdd: (id) => {
      closeForDays();
      stopSheet.edit(id, { at: "ticket", coming: true });
    },
    onBooking: (id, button) => bookingSheet.open(id, button),
    onState: (st) => {
      caseState = st;
      layBar();
    },
  });
  // The Tickets tab's seal: outside the pass case's own drawing (it redraws its head), laid at the
  // top right of the head line by css/base.css.
  document.getElementById("vTickets").prepend(settingsSeal("sealTickets"));
  layBar(); // the handle exists now: the slip's count and the badge catch up
  // The Wrapped tab comes with the word of a load (or what was kept of the last one), or as the trip's last day ends.
  const lookBar = () => {
    // Another link holds this phone now: what was kept was the last one's.
    const key = storage.getItem("mat.key");
    if (key !== keptFor) {
      if (keptFor) {
        forgetTab(raw);
        wrapped.forgetKept();
        unseen = null;
      }
      keptFor = key;
    }
    if (wrappedTab() !== tabWas) layBar();
    else paintHint(); // another link may have brought it back
    // Its page with no word yet: the signal may have gone or come.
    if (tabs.tab() === "wrapped" && !wrapped.word()) wrappedPage.update();
  };
  store.subscribe(lookBar);
  wrapped.subscribe(lookBar);
  clock.subscribe(lookBar);
  store.subscribe(wrappedEarly);
  wrappedEarly();
  store.subscribe(() => !wrappedAnswered && !soonAsked && queueMicrotask(wrappedSoon)); // the load is sent first
  // The Photos key follows the load's word and the desk (made, let go, switched off, frames known or not).
  photoView.subscribe(() => layBar());
  let keyWas = photosKeyOn();
  store.subscribe(() => {
    const now = photosKeyOn();
    if (now === keyWas) return;
    keyWas = now;
    layBar();
  });
  // While the desk's panel is up, its key's lamp is lit as a tab's is (the tab's key unlit);
  // put away, the tab showing has it back.
  let deskLit = false;
  new MutationObserver(() => {
    const on = phone.classList.contains("pd-open");
    if (on === deskLit) return;
    deskLit = on;
    if (on) {
      for (const b of document.querySelectorAll("#nav button[data-tab]")) {
        b.classList.remove("is-active");
        b.removeAttribute("aria-current");
      }
      photosBtn.classList.add("is-active");
      photosBtn.setAttribute("aria-expanded", "true");
    } else {
      photosBtn.classList.remove("is-active");
      photosBtn.setAttribute("aria-expanded", "false");
      tabs.showTab(tabs.tab(), false);
    }
  }).observe(phone, { attributes: true, attributeFilter: ["class"] });
  photosBtn.addEventListener("click", () => {
    if (viewer() || photosBtn.hidden) return;
    openPhotoDesk(photosBtn);
  });
  // Showing the tab folds the done group and fetches quietly if the list is an hour old.
  tabs.onShown((t) => {
    if (t === "before") todos.shown();
  });
  // Your picture on the Days 券 line goes in as a short blob: address made once
  // per picture, so the day's drawn rows and their signatures never carry the
  // picture's data (a new picture is a new address, and redraws the line).
  const sealUrls = new Map(); // the picture's data address -> its blob: address
  const sealUrl = (photo) => {
    if (!isPicture(photo)) return "";
    if (!sealUrls.has(photo)) {
      let url = "";
      try {
        const bin = atob(photo.slice(photo.indexOf(",") + 1));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
      } catch {
        url = "";
      }
      sealUrls.set(photo, url);
    }
    return sealUrls.get(photo);
  };
  // A stop's 券 mark on Days, with whose it is (js/tickets.js whoseOf): for
  // your own code, your name and picture too, so a changed picture redraws the day.
  const tixMark = (stop, s) => {
    if (!s.ticketsReady) return null;
    const m = ticketMark(stop, s.tickets, keep.have);
    if (!m) return null;
    const people = (s.people || []).filter((p) => p && typeof p.name === "string");
    const me = typeof s.me === "string" ? s.me : "";
    const w = whoseOf(stop, (s.tickets || []).filter((t) => t && t.stop === stop.id), me, people.map((p) => p.name));
    if (!w) return m;
    const out = { ...m, whose: { kind: w.kind, seat: w.seat, count: w.count } };
    if (w.kind === "mine") {
      const p = people.find((x) => sameName(x.name, me));
      out.seal = { name: me, url: p ? sealUrl(p.photo) : "" };
    }
    return out;
  };
  // An open stop's 行先 (#95): the driver's screen with the stop's time and
  // title for the one holding the phone. While it is up a store change
  // redraws it from the stop as it is now; a stop removed, or one that lost
  // its Japanese, closes it. Done gives focus back to the block (found again
  // if a redraw replaced it).
  let driverStop = null;
  const liveStop = (id) => (store.state.stops || []).find((x) => x && x.id === id && !x.deleted) || null;
  const stopWhat = (st) => ({ mark: "行先", title: [st.time, st.title].filter(Boolean).join(" "), nameJp: st.nameJp, addressJp: st.addressJp });
  const openStopDriver = (id, button) => {
    const st = liveStop(id);
    if (!st) return;
    closeForDays();
    const block = () => (button.isConnected ? button : document.querySelector('#rail .r[data-id="' + CSS.escape(id) + '"] .dst'));
    if (driver.open(stopWhat(st), block)) driverStop = id;
  };
  driver.onChange((on) => {
    if (!on) driverStop = null;
  });
  store.subscribe((s) => {
    if (s && s.status === "nokey") {
      driver.close(false);
      return;
    }
    if (!driverStop || !driver.isOpen()) return;
    const st = liveStop(driverStop);
    driver.update(st ? stopWhat(st) : null);
  });
  // A look-only link (issue 103): every callback but All days does nothing (the keys are not drawn; this is the guard behind).
  const days = mountDays(document.getElementById("vDays"), store, {
    clock,
    seal: settingsSeal("sealDays"),
    where,
    storage: raw,
    ready: { slip: () => (viewer() ? null : ready.slip()), subscribe: (fn) => ready.subscribe(fn) },
    // Who paid? under the stop that has just passed (#181 C): the register on that stop's day, its name as the title.
    onPaid: (id) => {
      if (viewer()) return;
      const st = store.state.stops.find((x) => x && x.id === id && !x.deleted);
      if (st) ring(st.date, typeof st.title === "string" ? st.title : "");
    },
    // The strip's hotel key: the compass on tonight's stay (focus goes back to the key).
    onHotel: () => (viewer() ? undefined : openCompass()),
    // The strip's 全日程 終了 while something is left to settle (#99): not kept as the person's choice.
    onMoney: () => (viewer() ? undefined : tabs.showTab("money", false)),
    onStay: (id, row) => {
      if (viewer()) return;
      closeForDays();
      stayCard.open(id, row);
    },
    // The door's Show to driver (#183 L2 C): the stay's Japanese on the driver's screen; Done gives focus back to the key.
    onDoorDriver: (id, key) => {
      if (viewer()) return;
      const stay = (store.state.stays || []).find((x) => x && x.id === id && !x.deleted);
      if (!stay) return;
      closeForDays();
      driver.open(driverWhat(stay), () => (key.isConnected ? key : document.querySelector(".door-slip .door-k1")));
    },
    // The door's Type it in: Edit stay, scrolled to Getting in.
    onDoorEdit: (id) => {
      if (viewer()) return;
      closeForDays();
      staySheet.open(id, { to: "entry" });
    },
    onAllDays: () => {
      closeForDays();
      allDays.open();
      // The Find field is on screen once the sheet has risen.
      setTimeout(() => tip("findStop", document.getElementById("allDaysFind"), "below", document.getElementById("allDays")), 450);
    },
    onStampBook: () => {
      if (viewer()) return;
      closeForDays();
      book.open();
    },
    onAddStop: (date) => {
      if (viewer()) return;
      closeForDays();
      stopSheet.add(date);
    },
    // hint { at: "ticket" }: opened at the Ticket part (a real ticket still to come).
    onStop: (id, hint) => {
      if (viewer()) return;
      closeForDays();
      stopSheet.edit(id, hint);
    },
    // A stop being added or changed is being looked at: the rail stays put.
    held: () => stopSheet.isOpen() || staySheet.isOpen() || stub.isOpen() || bookingSheet.isOpen() || mealSheet.isOpen(),
    tickets: {
      mark: (stop, s) => tixMark(stop, s),
      stayMark: (stay, s) => (s.ticketsReady ? stayMark(stay, s.tickets, keep.have) : null),
      subscribe: (fn) => keep.subscribe(fn),
      have: (x) => keep.have(x),
    },
    // Show ticket: the stub, for a stop's ticket pictures only (it closes itself on a stop with none).
    onTicket: (id, button) => {
      if (viewer()) return;
      closeForDays();
      stub.open(id, button);
    },
    // The booking slip: the booking sheet (it closes the others itself).
    onBooking: (id, button) => (viewer() ? undefined : bookingSheet.open(id, button)),
    onDriver: (id, button) => (viewer() ? undefined : openStopDriver(id, button)),
    // A meal's box: its slip (the other sheets over Days close first).
    onMeal: (date, meal, opener) => {
      if (viewer()) return;
      closeForDays();
      mealSheet.open(date, meal, opener);
    },
    // The frames (frame-on-cards): a line on a stop, and the slip js/app.js puts up at an open (tryFrame).
    frames: framesFeed,
    onFrame: (n, from) => (viewer() ? undefined : openPhotoDesk(from, { frame: n })),
    onFrameNo: (n) => frameMark(FRAME_NO, n),
  });
  // The arrival board (effect 3B, js/views/arrival.js): at an open, the first time in Japan. Its words are
  // js/board.js arrivalFor; the once-only mark is "clock" in the list in mat.arrived ("off" there: never).
  // Only on Days with nothing up and no demo; under a stamp it waits for the stamp to be put down. Written
  // when it starts (also under reduced motion, where nothing plays); unreadable storage: no board, no throw.
  const ARRIVED = "mat.arrived";
  const arrivedMarks = () => {
    try {
      const v = JSON.parse(raw.getItem(ARRIVED) || "[]");
      return Array.isArray(v) ? v.filter((x) => typeof x === "string") : null;
    } catch {
      return null;
    }
  };
  const markArrived = (marks, ...add) => {
    try {
      const more = (add.length ? add : ["clock"]).filter((m) => !marks.includes(m));
      raw.setItem(ARRIVED, JSON.stringify(marks.concat(more)));
      return true;
    } catch {
      return false;
    }
  };
  let arrivalWaits = false; // tried while a stamp was up: tried again when it is put down
  // True when the board took this open (it plays, it waits for the stamp, or Reduce Motion wrote its mark).
  const arrival = () => {
    const s = store.state;
    if (viewer()) return false; // issue 103: no arrival board on a look-only link
    if (s.status !== "ready" || tabs.tab() !== "days" || clock.demoDay() || sheetOpen() || days.arrival.isPlaying()) return false;
    let marks = arrivedMarks();
    // The live trigger first (flight status): a landing the airport reported. The phone-clock board having
    // played for that arrival day, its mark is only written (never both for one arrival).
    const live = marks && landedFor(s, Date.now(), { mark: marks });
    if (live && live.silent) {
      if (!markArrived(marks, live.key)) return false;
      marks = arrivedMarks();
      if (!marks) return false;
    }
    const landed = live && !live.silent ? live : null;
    const words = landed ? landed.words : marks && arrivalFor(s, Date.now(), { phoneOffsetMin: -new Date().getTimezoneOffset(), mark: marks });
    if (!words) return false;
    const marksFor = landed ? [landed.key, "clock"] : ["clock"];
    if (pop.isOpen()) return (arrivalWaits = true);
    if (globalThis.matchMedia && globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      markArrived(marks, ...marksFor);
      return true;
    }
    if (!days.arrival.play(words, () => frameAfter())) return false;
    if (!markArrived(marks, ...marksFor)) days.arrival.cancel();
    return true;
  };
  // A landed fact that arrives within 90 s of an open, nothing touched since (the check after the first
  // open after landing reads the airport's answer a few seconds later): the board is tried then.
  let openedAt = 0;
  const LANDED_LATE_MS = 90000;
  let landedSeen = "";
  store.subscribe((s) => {
    const now = (Array.isArray(s.flights) ? s.flights : []).filter((f) => f && f.dir === "arr" && f.status === "landed").map((f) => f.stopId + ":" + f.no).join(",");
    if (now === landedSeen) return;
    landedSeen = now;
    if (!now || touched || !openedAt || Date.now() - openedAt > LANDED_LATE_MS) return;
    try {
      arrival();
    } catch {
      // the open carries on as it was
    }
  });
  // The new-day punch (effect 2B, js/views/punch.js): at an open on a trip day after the first, once a day.
  // js/punch.js punchDue says when; the once-only mark is today's date in mat.punch ("off" there: never).
  // Looked at just after the open has run its course (a return moves the rail to today in Days' own handler,
  // after this one), never over anything up; under the day's stamp it waits for the stamp to be put down.
  // Written when it starts (also under Reduce Motion, where nothing plays), never when something was up;
  // storage that will not answer: no punch, no throw.
  const PUNCH = "mat.punch";
  const punch = mountPunch(document.getElementById("vDays"), { ticketAt: days.ticketAt, onEnd: () => frameAfter() });
  let punchWaits = false; // tried while a stamp was up: tried again when it is put down
  let punchTimer = 0;
  let punchFrame = 0;
  // Today's ticket still turned by the strip's fan (a jump to today the screen has not drawn yet,
  // js/views/punch.js turning): looked at again just after the next frame, a few frames at most.
  const PUNCH_FRAMES = 10;
  // The punch's look at this open is over (it played and ended, or it did not play): a frame prompt that
  // waited for it is tried. While it plays, its onEnd does this instead.
  const punchSettled = () => {
    if (!punchTimer && !punchFrame && !punch.isPlaying()) frameAfter();
  };
  const punchAfterFrame = (tries) => {
    punchFrame = requestAnimationFrame(() => {
      punchFrame = 0;
      punchTimer = setTimeout(() => {
        try {
          tryPunch(tries);
        } catch {
          punch.cancel();
        }
        punchSettled();
      }, 0);
    });
  };
  const tryPunch = (tries = 0) => {
    punchTimer = 0;
    if (viewer()) return; // issue 103: no new-day punch on a look-only link
    const s = store.state;
    let mark;
    try {
      mark = raw.getItem(PUNCH);
    } catch {
      return;
    }
    const nowMs = Date.now();
    const shown = dayList(s).findIndex((d) => d.date === days.day());
    // The frame prompt up (it came at an open, the punch's chance gone): the punch waits for the next open.
    const up = !s.me || sheetOpen() || !!tips.current() || days.arrival.isPlaying() || punch.isPlaying() || days.slipFrame() !== null;
    const reduced = !!(globalThis.matchMedia && globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const due = (over) => punchDue(s, nowMs, { mark, tab: tabs.tab(), dayShown: shown, busy: up || pop.isOpen(), demo: !!clock.demoDay(), calm: reduced, ...over });
    const write = () => {
      try {
        raw.setItem(PUNCH, tripNow(s, nowMs).date);
        return true;
      } catch {
        return false;
      }
    };
    if (due({})) {
      const today = tripNow(s, nowMs).date;
      if (punch.turning(shown)) {
        if (tries < PUNCH_FRAMES) punchAfterFrame(tries + 1);
        return;
      }
      // A throw part way through never leaves yesterday's copy over today's.
      try {
        if (punch.play(shown, { today, yesterday: dayBefore(today) }) && !write()) punch.cancel();
      } catch {
        punch.cancel();
      }
    } else if (reduced && due({ calm: false })) write();
    else if (pop.isOpen() && due({ busy: up, calm: false })) punchWaits = true;
  };
  const moments = {
    // Whatever goes wrong in a moment, the open carries on to Days: a throw is dropped here.
    tryPlay() {
      try {
        return this.play();
      } catch {
        return false;
      }
    },
    // One moment per open: the arrival board first, else the punch.
    play() {
      arrivalWaits = false;
      punchWaits = false;
      clearTimeout(punchTimer);
      punchTimer = 0;
      cancelAnimationFrame(punchFrame);
      punchFrame = 0;
      if (arrival()) return true;
      punchTimer = setTimeout(() => {
        try {
          tryPunch();
        } catch {
          punch.cancel();
        }
        punchSettled();
      }, 0);
      return false;
    },
    afterStamp() {
      if (arrivalWaits || punchWaits) this.tryPlay();
      // The stamp is put down by a tap on it (it stands over Days, so nothing else was touched).
      frameAfter(true);
    },
  };

  // ---- the frame prompt (frame-on-cards 3) ----
  // Decided only at an open: the page's start once the first load has settled (and the desk has read its
  // kept frames), and a return to the front after FRAME_AWAY_MS or more away. Never on a tick, a sync, a
  // tab change, a sheet closing or a redraw: once up, js/views/days.js keeps it until Not now, a shot of
  // mine on its frame, its window closing, or the trip going.
  // This phone only: mat.frameNo (Not now today) and mat.frameSeen (slips that came up today), each
  // { date, ns }; a new date clears them. Both are mat.* keys, so Forget and a refused link take them.
  const FRAME_NO = "mat.frameNo";
  const FRAME_SEEN = "mat.frameSeen";
  const FRAME_AWAY_MS = 5 * 60 * 1000;
  const frameDay = () => tripNow(store.state, clock.now()).date;
  const frameRead = (k) => {
    try {
      const v = JSON.parse(raw.getItem(k) || "null");
      return v && v.date === frameDay() && Array.isArray(v.ns) ? v.ns.filter((n) => Number.isInteger(n)) : [];
    } catch {
      return [];
    }
  };
  function frameMark(k, n) {
    try {
      const ns = frameRead(k);
      if (!ns.includes(n)) ns.push(n);
      raw.setItem(k, JSON.stringify({ date: frameDay(), ns }));
    } catch {
      // private mode: the slip may come back at the next open
    }
  }
  let frameWaits = false; // a stamp, the arrival board or the punch had this open: tried when it is put down
  function tryFrame() {
    frameWaits = false;
    try {
      if (!photoDesk || viewer() || !deskOn()) return;
      // Tests that are not about it switch it off (tests/e2e/helpers.cjs open()), beside the fake backend only.
      if (typeof globalThis.MAT_FAKE_API === "function" && globalThis.MAT_TEST_NOPOP === true) return;
      const s = store.state;
      if (s.status !== "ready" || s.personal !== true || !s.me || clock.demoDay()) return;
      // Never on Tickets, Money or Before; never over anything up; the door goes first.
      if (tabs.tab() !== "days" || sheetOpen() || days.doorShown() || days.slipFrame() !== null) return;
      // The stamp, the arrival board or the punch has this open (or the punch is still to be looked at,
      // a timer or a frame away): the slip waits, and is tried once when that is over. Not counted until shown.
      if (pop.isOpen() || days.arrival.isPlaying() || punch.isPlaying() || punchTimer || punchFrame) {
        frameWaits = true;
        return;
      }
      frameBase = null;
      const m = photoDesk.model();
      const nowMs = clock.now();
      const nowDay = tripNow(s, nowMs);
      const have = (x) => !!keep && keep.have(x);
      const f = dueFrame(m, nowDay, {
        quiet: m.quiet,
        ticketNear: gateNear(s, nowMs, have),
        held: heldStops(s, nowMs, have),
        seenToday: frameRead(FRAME_SEEN),
        saidNo: frameRead(FRAME_NO),
      });
      if (!f) return;
      frameMark(FRAME_SEEN, f.n);
      days.frameSlip(f);
    } catch {
      // the open carries on without it
    }
  }
  // What had the open is put down: the slip is tried once. After the arrival board or the punch only if
  // nothing was touched since (a tap ends them and reaches the page under them: the person is in use);
  // after the stamp, the taps that put it down are allowed (it covers Days while it is up), none after.
  let frameBase = null; // the touch count when a stamp was put down, while the slip waits on
  function frameAfter(stamp = false) {
    if (!frameWaits) return;
    frameWaits = false;
    if (stamp) frameBase = touches;
    const still = frameBase !== null ? touches === frameBase : !touched;
    if (still) tryFrame();
    else frameBase = null;
  }
  // The one ask for the frames outside the panel (js/photos.js quietAsk), at an open, never while
  // anything is up (the register's question included). Its answer tries the slip once more if untouched.
  function quietFrames() {
    if (!photoDesk || !deskOn() || sheetOpen()) return;
    const p = photoDesk.quietAsk();
    if (p) p.then(() => {
      if (!touched) tryFrame();
    });
  }
  // A return to the front after 5 minutes or more away is an open for the frames (the stamp's is 30).
  let frameHiddenAt = null;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      frameHiddenAt = Date.now();
      return;
    }
    const away = frameHiddenAt === null ? 0 : Date.now() - frameHiddenAt;
    frameHiddenAt = null;
    if (away < FRAME_AWAY_MS) return;
    touched = false; // a new open for the frames
    frameBase = null;
    quietFrames();
    tryFrame();
  });
  tabs.onShown((t) => {
    if (t !== "days") {
      days.arrival.cancel();
      punch.cancel();
    }
  });
  mountMoney(document.getElementById("vMoney"), store, {
    onRing: ring,
    onLine: (id) => {
      register.close();
      history.close(false);
      you.close(false);
      closeDaySheets();
      line.open(id);
    },
    onHistory: () => {
      register.close();
      line.close(false);
      you.close(false);
      closeDaySheets();
      history.open();
    },
    // Owed money with no e-Transfer address (#166): You, at the address field.
    onAddress: () => openYou(null, { to: "mail" }),
    seal: settingsSeal("sealMoney"),
  });
  // Your next ticket in the slot above the bar, on Days (js/views/nextticket.js):
  // the same stub the pass case and the stop open.
  mountNextTicket(phone, store, {
    clock,
    keep,
    where,
    onTicket: (id, button) => {
      closeForDays();
      stub.open(id, button);
    },
  });
  mountUndoBar(phone, store);
  mountToTop(phone, tabs);
  const net = mountNet(phone, store, {
    // Check-in open for a flight of this person's: the strip says so on every tab; a tap opens its stub (#180 C).
    // A look-only link (issue 103): the strip says No signal and nothing else (no saving, ready or check-in line).
    flights: () => (viewer() ? [] : checkin.flights()),
    onFlight: (id, button) => {
      if (viewer()) return;
      closeForDays();
      stub.open(id, button);
    },
    clock,
    // Days has its own notice of the first saving (#184 B): the strip leaves it there.
    hideSaving: () => !!ready.slip() && document.getElementById("vDays").classList.contains("is-active"),
    ready: {
      model: () => (viewer() ? null : ready.model()),
      subscribe: (fn) => ready.subscribe(fn),
      decided: () => viewer() || ready.decided(),
      onFetch: () => (viewer() ? undefined : fetchNow()),
      onOpen: (from) => (viewer() ? undefined : ready.open(from)),
    },
  });
  checkin.subscribe(() => net.update());
  mountFirst(phone, store, {
    connected,
    storage,
    // A key pasted on the no-key screen: keep it and start, without a reload.
    onKey: (key) => {
      if (forgetting) {
        const after = () => takePasted(key);
        forgetting.then(after, after);
      } else takePasted(key);
    },
  });
  // The paper tags (#97, js/views/tips.js): each beside its thing, the first time that thing comes up.
  // Tests that are not about them switch them off (MAT_TEST_NOTIPS, beside the fake backend only).
  const tipsOff = typeof globalThis.MAT_FAKE_API === "function" && globalThis.MAT_TEST_NOTIPS === true;
  const tips = mountTips(phone, { storage: raw, busy: (id) => sheetOpen(id === "findStop" ? allDays : null) });
  const tip = (id, anchor, side, host) => tipsOff || viewer() || tips.offer(id, anchor, { side, host });
  // A tag never arrives mid-scroll or mid-touch: it waits for the page to have been still a moment.
  let lastMove = 0;
  const moved = () => (lastMove = Date.now());
  document.addEventListener("scroll", moved, true);
  document.addEventListener("pointerdown", moved, true);
  const still = (ms) => Date.now() - lastMove >= ms;
  const tipDue = (id) => {
    try {
      return dueTip(id, parseKept(raw.getItem(TIPS_KEY)));
    } catch {
      return false;
    }
  };
  let squaresTimer = 0;
  const squaresSoon = () => {
    if (squaresTimer) return;
    squaresTimer = setTimeout(() => {
      squaresTimer = 0;
      if (!still(1000)) return squaresSoon();
      const pager = document.getElementById("pager");
      if (pager && pager.querySelectorAll(".sq").length >= 2) tip("squares", pager, "below");
      // The day-number tag (#190) takes its turn once the squares tag is spent (one tag at a time).
      if (!tipsOff && !tipDue("squares")) tip("dayCount", document.getElementById("dayCount"), "below");
    }, 1500);
  };
  // The receipt's Find tag: Money shown, six lines or more, the Find line whole inside the phone. Looked at on a tab change,
  // a store change and when the line comes into view, so a line already in view, two panes or a receipt that has just grown count.
  let findItemTimer = 0;
  const findItemSoon = () => {
    if (findItemTimer) return;
    findItemTimer = setTimeout(() => {
      findItemTimer = 0;
      if (!still(600)) return findItemSoon();
      const q = document.getElementById("rcQuery");
      if (!q || document.querySelectorAll("#rc .rc-row").length < 6) return;
      const r = q.getBoundingClientRect();
      const p = phone.getBoundingClientRect();
      if (r.width > 0 && r.top >= p.top && r.bottom <= p.bottom) tip("findItem", q, "above");
    }, 600);
  };
  // Days opens on the next stop, with the squares scrolled away: the tag waits until they are in view.
  if (typeof IntersectionObserver === "function") {
    new IntersectionObserver((seen) => {
      if (seen.some((e) => e.isIntersecting)) squaresSoon();
    }, { threshold: 1 }).observe(document.getElementById("pager"));
  }
  const noSignalNow = () => {
    const m = ready.model();
    if (store.state.online === false && !store.state.hasNetwork && m && m.kind === "ready-off" && ready.decided()) tip("nosignal", document.getElementById("net"), "below");
  };
  const findLineSeen = typeof IntersectionObserver === "function" ? new IntersectionObserver((seen) => {
    if (seen.some((e) => e.isIntersecting)) findItemSoon();
  }, { threshold: 1 }) : null;
  let findLine = null;
  store.subscribe(() => {
    squaresSoon();
    findItemSoon();
    noSignalNow();
    const f = document.getElementById("rcFind");
    if (f && f !== findLine && findLineSeen) {
      findLine = f;
      findLineSeen.observe(f);
    }
  });
  ready.subscribe(noSignalNow);
  // (Version 87's "You moved up here." tag is gone with the 設定 You tag, look C: a phone that kept
  // its seen-mark under mat.tips is not troubled by it, js/tips.js parseKept reads known tags only.)
  tabs.onShown(() => {
    net.update();
    squaresSoon();
    findItemSoon();
  });
  phone.addEventListener("click", (ev) => {
    if (ev.target.closest("#pager .sq, #dayCount")) tips.used("squares");
    if (ev.target.closest("#dayCount")) tips.used("dayCount");
    // Got it on the squares tag: the day-number tag may follow.
    else if (ev.target.closest(".tip button")) squaresSoon();
  });
  phone.addEventListener("input", (ev) => {
    if (ev.target.id === "allDaysFind") tips.used("findStop");
    else if (ev.target.id === "rcQuery") tips.used("findItem");
  });
  function takePasted(key) {
    keyHere = key;
    whereResetSinceKey = false;
    try {
      raw.setItem("mat.key", key);
    } catch {
      // nowhere to keep it: it works for this visit only
    }
    keep.restart();
    wrapped.forgetKept(); // as at a start: what the last link left, if deleting it was cut short
    // Forget this phone unregistered the worker and deleted the offline copy:
    // the trip is back without a reload, so the worker is registered again
    // here, and the line asks again whether the app can open with no signal (fix round C1).
    try {
      if ("serviceWorker" in navigator) {
        Promise.resolve(navigator.serviceWorker.register("sw.js"))
          .then(() => refillShell())
          .catch(() => {});
      }
    } catch {
      // not allowed here
    }
    ready.checkShell();
    store.boot();
  }

  document.getElementById("ring").addEventListener("click", () => {
    if (viewer()) return; // issue 103: the key is not shown; this is the guard behind it
    if (store.state.trip && store.state.trip.start) {
      const at = Date.now();
      ring(defaultRingDay(store.state.trip, at, tripNow(store.state, at).date));
    }
  });
  // Click-through tests reach the register and the store here; only when the
  // fake backend is in the page, never in the real app.
  if (typeof globalThis.MAT_FAKE_API === "function") globalThis.__matTest = { store, register, clock, ready, photoDesk: () => photoDesk, openPhotoDesk, wrappedView, wrappedWay: { fetch: (what) => wrapped.start(what), standing: (what) => wrapped.standing(what), open: openWay }, wrapped: wrappedView.test };
  // Settings (設定): the seal at the top right of each screen (look C, Mo 2026-12-11), or the
  // Settings key in the bar (while the Photos key is not in its place) and in the rail.
  // from: the key tapped (focus goes back to it), or null (a line elsewhere).
  function openYou(from = null, opts = undefined) {
    if (viewer()) return; // issue 103
    youFrom = from;
    register.close();
    line.close(false);
    history.close(false);
    closeDaySheets();
    bulk.close(false);
    you.open(opts);
  }
  document.getElementById("youBtn").addEventListener("click", (ev) => openYou(ev.currentTarget));

  // Staying in step with the other phones: ask whether anything changed
  // every 20 seconds while the app is on screen, at once when it comes back
  // on screen, and when signal returns (after sending what was waiting).
  // One check at a time: on weak signal a slow check is not joined by more.
  let checking = null;
  let inFlight = null;
  const check = () => {
    if (inFlight) return inFlight;
    const st = store.state.status;
    // linkKept: a pasted link that has not reached the trip yet (issue #85):
    // the check asks again, and the trip opens once it answers.
    if (st !== "ready" && st !== "error" && !store.state.linkKept) return Promise.resolve();
    const mine = store.checkRev().finally(() => {
      if (inFlight === mine) inFlight = null;
    });
    inFlight = mine;
    return mine;
  };
  // Each look also asks for the planner's payments, at most every 10 minutes (store.autoPayments).
  // And, on the owner's phone, at the planner's ticket list (auto-add), at most every 10 minutes.
  const look = () => {
    check();
    if (viewer()) return; // a look-only link only asks whether the plan changed (issue 103)
    readyTick();
    store.autoPayments();
    bulk.maybeCheckList();
  };
  const startChecking = () => {
    if (connected && !checking) checking = setInterval(look, CHECK_MS);
  };
  const stopChecking = () => {
    clearInterval(checking);
    checking = null;
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      store.markSeen();
      store.pageHidden();
      wrappedAway();
      // (Each return while a check hangs starts a new one, on purpose: rev only reads.)
      inFlight = null; // a check running as the page left may be cut off: the return asks again, not joins it
      stopChecking();
    } else {
      store.pageShown();
      look();
      startChecking();
      wrappedBack();
      wrappedShown();
      // The Photo Desk: a waiting shot goes now; the index is asked again only
      // while the desk is open (it sends nothing else on its own).
      if (photoDesk) {
        photoDesk.nudge({ clearWait: true });
        if (photoView.isOpen() && photoDesk.indexAge() > INDEX_STALE_MS) photoDesk.refresh();
      }
    }
  });
  // No signal and no answer are told apart by the phone's own word on its network (js/format.js offWord).
  window.addEventListener("offline", () => {
    if (!connected) return;
    store.networkChanged();
    if (photoDesk) photoDesk.nudge(); // a waiting shot's words follow
  });
  window.addEventListener("online", () => {
    if (!connected) return;
    store.networkChanged();
    // A photo waiting out its pause goes now (it still waits for the store to be done).
    if (photoDesk) photoDesk.nudge({ clearWait: true });
    wrappedBack();
    // Photos open with no frames in yet: asked at once, not at the next minute (iPhone audit, Dec 12).
    if (photoDesk && photoView && photoView.isOpen() && !photoDesk.available()) photoDesk.refresh();
    // A pasted key no load has confirmed yet (issue #85): load first; the
    // load sends what is waiting (store afterContact), never before.
    if (store.state.linkKept || store.state.linkChecking) check();
    else store.flush().then(check);
  });
  // Another open copy of the app (a second tab) wrote the unsent queue (#108):
  // this copy's own waiting lines are put back if that write left any out.
  // A removal (a wipe in the other tab) is never answered (js/store.js storageEvent).
  // The same listener hears mat.key removed or the storage cleared (#110: Forget
  // this phone in another tab): the store then takes the trip off this tab by
  // the wipe Forget uses (its clear above: Location reset, pictures, storage).
  // This tab's own copy of the key goes first, or storage would still answer
  // with it (withKey).
  // Only localStorage's events count (M3), and the tab's own copy of the key goes
  // first when storage no longer has it, or storage would still answer with it (withKey).
  const keyGone = () => {
    try {
      if (raw.getItem("mat.key") === null) keyHere = null;
    } catch {
      // storage that will not answer: left to the store
    }
  };
  window.addEventListener("storage", (ev) => {
    if (!ev || (ev.storageArea && ev.storageArea !== raw)) return;
    if (ev.key === null || ev.key === "mat.key") keyGone();
    store.storageEvent(ev);
  });
  // A page shown again from the back/forward cache may have missed those events (#110 M2).
  window.addEventListener("pageshow", (ev) => {
    if (!ev || !ev.persisted) return;
    keyGone();
    store.storageEvent({ key: "mat.key", newValue: null });
  });

  // Once started, the list is fetched if it is an hour old.
  if (connected) store.boot({ candidate: taken.candidate }).then(() => {
    // The Photo Desk starts once the first load of this visit has settled (never before money and the plan).
    photosAfterBoot = true;
    startPhotos();
    todos.wake();
    store.autoPayments();
    bulk.maybeCheckList();
    // History is fetched quietly, so it opens at once (it then keeps itself up to date).
    if (store.state.status === "ready") store.loadHistory();
    // The start's own load has settled (answered, or failed with a kept trip on show): an open.
    if (!touched) pop.tryOpen();
    if (!touched) {
      openedAt = Date.now();
      moments.tryPlay();
    }
    // The frame prompt, once the desk has read the frames it keeps; the one quiet ask 10 seconds on.
    Promise.resolve(photoStarting).then(() => {
      if (!touched) tryFrame();
    });
    setTimeout(quietFrames, 10000);
    // Beside the fake backend only: the open check has run (tests/e2e/stamppop.e2e.cjs waits for it).
    if (globalThis.__matTest) globalThis.__matTest.started = true;
  });
  // A new release reloads the page only when nothing would be lost (js/update.js).
  // Nothing unsent or still sending, no notice waiting to be read (it would be
  // wiped), Add tickets not reading or adding, open or closed (fix round 1, I4),
  // and no unsent changes held only in memory because the phone could not save them (#20).
  nothingUnsent = () =>
    store.outbox().unsent === 0 && !store.busy() && !store.state.notice && !bulk.isBusy() && !store.state.queueStorageFailed && !(photoDesk && photoDesk.holdsInMemory());
  if (document.visibilityState !== "hidden") startChecking();
}

// Asks the active worker to keep the offline copy again (sw.js "mat-keep-shell"):
// register() after Forget revives the same registration, and no install runs
// to refill what Forget deleted. Resolves once the worker answers.
function keepShell(reg) {
  return new Promise((resolve) => {
    if (!reg || !reg.active || typeof MessageChannel !== "function") return resolve(false);
    const channel = new MessageChannel();
    // true (kept), false (a file did not come), "full" (the phone's storage is full).
    channel.port1.onmessage = (ev) => resolve(ev.data === true || ev.data === "full" ? ev.data : false);
    try {
      reg.active.postMessage({ type: "mat-keep-shell" }, [channel.port2]);
    } catch {
      resolve(false);
    }
  });
}

// The offline copy kept again (fix round C1): first a look for a newer worker
// (a revived registration may be from before a release); a new one installing
// fills its own copy, so the message goes only when none appears. One at a
// time; the line asks again whether the copy is kept once it is done.
let refilling = null;
function refillShell() {
  if (refilling) return refilling;
  const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : null;
  if (!sw || typeof sw.getRegistration !== "function") return Promise.resolve(false);
  refilling = Promise.resolve(sw.getRegistration())
    .then(async (reg) => {
      if (!reg) return null;
      try {
        await reg.update();
      } catch {
        // no signal or no answer: the copy is asked for anyway
      }
      if (reg.installing || reg.waiting) return null;
      return keepShell(reg);
    })
    .catch(() => false)
    .then((result) => {
      refilling = null;
      if (readyView) {
        readyView.refillDone(result);
        readyView.checkShell();
      }
      return result;
    });
  return refilling;
}
let readyView = null;

// The offline shell (sw.js). Quietly does nothing where service workers are
// missing or blocked. A new worker takes over at once and tells this page,
// which reloads itself once nothing would be lost (someone may be mid-entry).
// An app on the Home Screen often comes back without loading again, so the
// worker is also asked to look for a new version whenever the app comes back
// on screen. Registered before start(), so a broken start still gets fixed.
// A new release loads on its own (js/update.js). Safe to reload: no sheet,
// register or History open, nothing being typed, nothing still to send.
let nothingUnsent = () => true;
function safeToReload() {
  const phone = document.getElementById("phone");
  if (!phone || /(^|\s)[a-z]+-open(\s|$)/.test(phone.className)) return false;
  const at = document.activeElement;
  if (at && /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName)) return false;
  return nothingUnsent();
}
let sessionStore = null;
try {
  sessionStore = window.sessionStorage;
} catch {
  sessionStore = null;
}
const updater = createUpdater({
  isSafe: safeToReload,
  reload: () => location.reload(),
  storage: { getItem: (k) => (sessionStore ? sessionStore.getItem(k) : null), setItem: (k, v) => { if (sessionStore) sessionStore.setItem(k, v); } },
});
// How often an open app asks whether a new release is out.
const UPDATE_LOOK_MS = 10 * 60 * 1000;

// A second way to find a new release, independent of the worker (which may be
// stopped before it can say so, leaving a page on the old version until the
// next launch): the page reads js/config.js itself. Only when the app comes
// back on screen and at most every UPDATE_LOOK_MS. The address carries a
// query, so the offline worker does not answer it from its kept copy and the
// network is asked; no-store, so the browser's own copy is not used either.
// A failed answer is tried again at the next return; an odd one (a captive
// page) does nothing.
//
// A different APP_VERSION on the server is not yet a reason to reload: a
// reload is answered from the worker's kept copy, and until the worker has
// fetched the release that copy is still this version (the reload would land
// where it started, and the real one would follow a minute later). So the
// page then reads js/config.js once more WITHOUT the query, which is what a
// reload would get. Only when that is another version too does it go to the
// updater (which waits until nothing would be lost and never reloads twice
// within a minute). Otherwise the worker, asked to look in the same return to
// the screen, says so itself when it has taken over.
let lastLook = 0;
function lookForRelease() {
  const now = Date.now();
  if (now - lastLook < UPDATE_LOOK_MS) return;
  const before = lastLook;
  lastLook = now;
  const config = new URL("./config.js", import.meta.url).href;
  const read = (url, cache) =>
    Promise.resolve(fetch(url, { cache })).then((r) => (r && r.ok ? r.text() : Promise.reject(new Error("no answer"))));
  try {
    read(config + "?look=" + now, "no-store")
      .then((text) => {
        if (otherVersionIn(APP_VERSION, text) === null) return null;
        return read(config, "no-cache").then((kept) => {
          if (otherVersionIn(APP_VERSION, kept) !== null) updater.newVersion();
        });
      })
      .catch(() => {
        lastLook = before;
      });
  } catch {
    lastLook = before;
  }
}

// The worker's registration, once there is one (see registerWorker).
let registration = null;
function updateWorker() {
  if (!registration || typeof registration.update !== "function") return;
  try {
    Promise.resolve(registration.update()).catch(() => {});
  } catch {
    // nothing to do: the next look asks again
  }
}

// One listener for the app coming back on screen: a new version that was
// waiting for a safe moment is tried again, and a new release is looked for,
// by the worker and by the page.
function watchForRelease() {
  document.addEventListener("visibilitychange", () => {
    updater.check();
    if (document.visibilityState === "hidden") return;
    lookForRelease();
    updateWorker();
  });
}

function registerWorker() {
  try {
    if (!("serviceWorker" in navigator)) return;
    // The worker says a new version has taken over: answer (so it leaves the
    // reloading to this page) and reload when safe.
    navigator.serviceWorker.addEventListener("message", (ev) => {
      if (!ev.data || ev.data.type !== "mat-new-version") return;
      try {
        if (ev.ports && ev.ports[0]) ev.ports[0].postMessage("ok");
      } catch {
        // the worker reloads the page itself
      }
      updater.newVersion();
    });
    Promise.resolve(navigator.serviceWorker.register("sw.js"))
      .then((r) => {
        registration = r || null;
        setInterval(() => {
          if (document.visibilityState !== "hidden") updateWorker();
        }, UPDATE_LOOK_MS);
      })
      .catch(() => {});
  } catch {
    // not allowed here
  }
}

watchForRelease();
registerWorker();
start();
