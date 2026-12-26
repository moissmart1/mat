/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The app's state: painted from the last load at once, kept in step with the
// backend, with every change shown before the backend confirms it.
//
// How it holds together:
// - `base` is the backend's data as last known: the last load plus the saved
//   result of every write since.
// - `ops` are changes not yet confirmed (sending, queued without signal,
//   refused, or an undo on its way). state.expenses/payments/people are
//   `base` with `ops` laid over it in order, each touched item flagged
//   `pending` or `failed`.
// - Writes to the same item go out one at a time, in the order they were
//   made (a per-item chain), so an edit waits for its add and an undo waits
//   for the write it undoes. A write whose item has nothing in flight starts
//   at once.
// - Adds of expenses are kept in mat.queue from the moment they are made
//   until the backend has them, and resent on the next contact. A stamp whose
//   reply never came is kept too (in memory only: a reload fetches the truth)
//   and resent with the same id on the next contact. (A stop add is not
//   queued: stop writes need a connection.) Any other write that
//   gets no reply is rolled back, said to be unconfirmed, and the next contact
//   reloads, so the screen shows whatever the backend holds. Only a write the
//   phone knows never left (it said it had no network) is said not saved.
// - An Undo of a write whose fate was unknown (or whose reply said it changed
//   nothing, because an earlier unconfirmed one had landed) waits for a load,
//   then undoes the backend's own record of it from the item's history.
// - An add (or stamp) that is undone after its request left the phone may
//   or may not be on the backend. It is kept in mat.queue as an undo to
//   finish, until the backend confirms it: resend the add (the backend
//   returns the first one, with its log id) and then undo that. A line that
//   provably never left the phone is simply forgotten.
//
// Who you are (security, 2026-11-18): when load says personal, the phone is
// the link's own person (me from the backend, no choice offered, and queued
// lines are written as that person). A key the backend refuses (bad_key)
// takes the trip off the phone: everything in memory, and every mat.* key
// in storage (clear, given to createStore; by default js/forget.js
// clearTrip), keeping only this person's own unsent lines in mat.queue.
//
// Everything outside comes in through createStore's arguments.

import { newId } from "./time.js";
import { untickOutcome } from "./todos.js";
import { LOST as TICKET_LOST } from "./tickets.js";
import { clearTrip } from "./forget.js";
import { stampedText, toldText } from "./format.js";
import { stopClocks } from "./plan.js";

const BUSY_RETRIES = 3;
const BUSY_DELAY_MS = 400;
const UNDO_FAILED = "Couldn’t undo that. Try again from History.";
// The request provably never left the phone.
const NOT_SAVED = "No signal. That wasn’t saved.";
// No reply: it may or may not be on the backend; the next contact shows which.
const UNCONFIRMED = "Couldn’t confirm that. Checking…";
const STALE = "That was changed again since. Undo the newer change first.";
const NO_SIGNAL = "No signal. Try again.";
// A tick refused because the planner put another item under that # since this
// phone drew its list (issue #78): the list is fetched again.
const TODO_CHANGED = "That number is another item in the planner now, so nothing was ticked. Check the list again.";
// A pull from the planner writes a few rows at a time: asked again while more
// remain, up to this many calls in a row.
const TODO_PULLS = 4;

// How often an open phone asks for the planner's payments on its own.
const PAY_AUTO_MS = 10 * 60 * 1000;
const DATA_KEYS = ["trip", "people", "days", "stops", "stays", "expenses", "payments", "rateToday", "rateSource", "usdToday", "sheetUrl", "plannerLinked", "todos", "todosPulledAt", "paymentsPulledAt", "stampDefs", "stamps", "paymentProblems", "todoProblems", "tickets", "ticketList", "roll", "papers", "links", "flights", "flightUse", "meals", "bags"];
// Every kind of item the store keeps, the field it is found by and the flag
// that marks it gone. Stays and day headers only ever change here through an
// undo from History (their writes come in later tasks). A todo is an item
// of the planner's Book Now list ("Before we go"): ticked and claimed here.
// A stamp of the book (js/stampbook.js) is one person's press of one stamp:
// found by its definition and who pressed it ("def|who", as the backend's Log
// names it), and marked gone when it is lifted from History.
// A ticket is one picture of a stop's ticket (js/tickets.js), marked gone when removed.
// A paper is one of the papers for the whole trip (issue #94): insurance, an
// eSIM, a rail pass, a passport copy; its pictures are tickets with paper set.
const LIST = { expense: "expenses", payment: "payments", person: "people", stop: "stops", stay: "stays", day: "days", todo: "todos", stamp: "stamps", ticket: "tickets", paper: "papers" };
const KEY_FIELD = { expense: "id", payment: "id", person: "name", stop: "id", stay: "id", day: "date", todo: "id", ticket: "id", paper: "id" };
const FLAG = { expense: "deleted", payment: "removed", stop: "deleted", stay: "deleted", stamp: "gone", ticket: "gone", paper: "deleted" };
const keyOf = (kind, x) => (kind === "stamp" ? x.def + "|" + x.who : x[KEY_FIELD[kind]]);
// Adds kept in mat.queue and resent with the same id until the backend has
// them. A stop add is not one of them: stop writes need a connection, so
// with no reply it is rolled back like any other write (and never resent).
// A ticket picture is one too: its data stays in the phone's keep (IndexedDB),
// never in mat.queue, and is read back from there to send (ticketData).
const ADD_API = { expense: "addExpense", payment: "addPayment", stamp: "pressStamp", ticket: "addTicket" };
// Adds that wait on the phone when it knows it has no signal.
const QUEUED_API = ["addExpense", "addTicket"];
// A press still queued this long after the moment it was made is dropped:
// the backend would refuse it as late, and its day has closed.
const STAMP_DROP_MS = 48 * 3600000;
const STAMP_DROPPED = "That stamp’s day has closed.";
// A stamp of the slip is sent only when a look at the trip that answered at
// most this long ago showed nobody else's payment between the two (#164);
// otherwise the trip is loaded first (js/store.js lookFirst).
const STAMP_FRESH_MS = 5000;
// A stamp never waits for good: this long after a check first said the trip
// has moved, it is sent at the next check that answers, whatever the loads did
// (lookFirst). The backend answers a known id with the row it has, and refuses
// a payment of more than is owed (backend/Actions.js addPayment_). This
// phone's own money lines made after the stamp wait for it no longer either.
const STAMP_WAIT_MS = 60000;
// When the app is opened, or is back on screen, and a stamp's time is over (it
// ran on meanwhile), the load has this long after the first check's answer to
// show the same payment made on another phone (moved). Once an opening, and
// for STAMP_GRACES openings at most: visits shorter than this still send it.
const STAMP_GRACE_MS = 5000;
const STAMP_GRACES = 3;
// A stamp on its way looks saved for this long, then the page says that it
// waits (lookLate). An ordinary send is two requests one after the other
// (lookFirst): their parts, timed from a computer on Dec 23, 2026, add up to
// about 4 to 6 seconds, more when the trip has moved and is loaded first (not
// timed on a phone). One with no answer is given up only after 30 (js/api.js).
// So ten: past the ordinary, well before the give-up.
const STAMP_LATE_MS = 10000;
// While something waits to be sent and the phone reports a connection, it is
// asked again this soon after a try that got no answer; from then on at the
// app's usual 20 seconds (retrySoon).
export const RETRY_MS = [5000, 10000, 20000];
// Runs fn in ms; returns what cancels it. Under Node it never holds the process open.
const defaultLater = (fn, ms) => {
  const t = setTimeout(fn, ms);
  if (t && typeof t.unref === "function") t.unref();
  return () => clearTimeout(t);
};

// A stop as the backend gives it back, before the fields are filled in.
const STOP_BLANK = { date: "", time: "", title: "", detail: "", gettingThere: "", travelMin: 0, fixed: false, place: "", signJp: "", booked: false, link: "", photo: "", note: "", lat: "", lng: "", tkHow: "", tkManage: "", nameJp: "", addressJp: "", ride: "" };
// The same for a stay (bulk add's "Add the stay").
const STAY_BLANK = { name: "", nameJp: "", addressJp: "", firstNight: "", lastNight: "", note: "", place: "", link: "", photo: "", lat: "", lng: "", tkRef: "", tkName: "", tkPeople: "", tkRoom: "", addressEn: "", phone: "", selfCheckin: false, entry: "" };
// The same for a paper (issue #94).
const PAPER_BLANK = { kind: "other", title: "", note: "", addedBy: "", addedAt: "" };
// Every History read and undo says this phone knows papers (issue #94): the
// backend offers a paper's line for undo only then, since an older phone
// could not show the answer.

const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const defaultWait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const codeOf = (err) => (err && err.code) || "server";
// No usable reply: no signal, or a reply that was not an envelope (or the
// backend's own "server" error).
const noReply = (err) => codeOf(err) === "network" || codeOf(err) === "server";
// The request provably never left the phone.
const neverSent = (err) => !!(err && err.notSent);
// The backend may have saved it: no reply to a request that did leave. Only an
// explicit refusal (bad_input, not_found, stale, bad_key), busy (the lock was
// never taken) or a request that never left proves nothing was saved.
const fateUnknown = (err) => noReply(err) && !neverSent(err);
// Worth trying again on the next contact.
const transient = (err) => noReply(err) || codeOf(err) === "busy";

// No signal is said only when it is sure (the owner, 2026-12-06: "No signal"
// on good Wi-Fi, "every single time"). One request with no answer is not
// enough: back from the background a phone's first requests often fail at
// once while its connection wakes, and a slow reply (past API_TIMEOUT_MS) or
// an error page from Google's side (the browser reports it as a failed
// request) fails the same way while the trip sheet still answers. What one request that got no answer (a counted failure: on
// screen, nothing answered since it started) says:
//   "off": no signal now. The phone itself says it has no network (Airplane
//          Mode: the request never left), or this was the confirming ask.
//   "ask": ask once more (one rev) before saying so.
export function noAnswerMeans({ notSent = false, confirming = false } = {}) {
  return notSent || confirming ? "off" : "ask";
}
// The first seconds back on screen, when a failure says nothing (the
// connection waking): the confirming ask waits until they are over.
export const RETURN_GRACE_MS = 3000;
// -> ms to wait before the confirming ask: 0, or what is left of the first seconds back.
export function confirmDelay(nowMs, shownAt, graceMs = RETURN_GRACE_MS) {
  const left = shownAt + graceMs - nowMs;
  return Number.isFinite(left) && left > 0 ? Math.min(left, graceMs) : 0;
}
const refusedAsStale = (err) => codeOf(err) === "stale" || codeOf(err) === "not_found";

// s cut to max letters as the backend's plannerCut_ does: at max - 1, less a
// trailing part-word, then "…".
function cutText(s, max) {
  if (s.length <= max) return s;
  let t = s.slice(0, max - 1);
  if (s.charAt(max - 1) !== " " && t.charAt(t.length - 1) !== " " && t.lastIndexOf(" ") > 0) t = t.slice(0, t.lastIndexOf(" "));
  return t.replace(/\s+$/, "") + "…";
}

function bare(item) {
  if (!item) return item;
  const out = { ...item };
  delete out.pending;
  delete out.failed;
  delete out.waiting;
  delete out.saving;
  return out;
}

const isName = (names, n) => typeof n === "string" && names.includes(n);
const positive = (n) => typeof n === "number" && isFinite(n) && n > 0;

// Why money.js cannot use a row from the Sheet, or null when it can: a name
// that is not one of the people, an amount it cannot read, or ("rate") a yen
// line with no rate.
function unreadable(kind, x, names) {
  if (kind === "expense") {
    if (!isName(names, x.paidBy)) return "name";
    if (!Array.isArray(x.split) || !x.split.length || !x.split.every((n) => isName(names, n))) return "name";
    if (!positive(x.amount) || (x.currency !== "JPY" && x.currency !== "CAD")) return "amount";
    if (x.splitMode === "parts" || x.splitMode === "exact") {
      if (!Array.isArray(x.splitVals) || x.splitVals.length !== x.split.length || !x.splitVals.every(positive)) return "amount";
    }
    // A yen line whose only fault is no rate: its yen is readable, its dollars
    // are not known yet (#119). Shown on the receipt in yen, kept out of the maths.
    if (x.currency === "JPY" && !positive(x.rate)) return "rate";
    return null;
  }
  if (!isName(names, x.from) || !isName(names, x.to)) return "name";
  if (!positive(x.cad)) return "amount";
  return null;
}

// What a pull from the planner says it did.
function plannerNotice(d) {
  const plural = (n, one, many) => (n === 1 ? one : many);
  let said;
  if (d.added && d.changed) said = "Added " + d.added + " and changed " + d.changed + " to match the planner.";
  else if (d.added) said = "Added " + d.added + plural(d.added, " payment", " payments") + " from the planner.";
  else if (d.changed) said = "Changed " + d.changed + plural(d.changed, " payment", " payments") + " to match the planner.";
  else said = "Nothing new in the planner.";
  const bad = Array.isArray(d.problems) ? d.problems.length : 0;
  if (bad) said += " " + bad + plural(bad, " payment needs a look in the planner.", " payments need a look in the planner.") + " See Settings for which.";
  if (d.capped) said += " Only the first 300 payments were read.";
  if (d.more) said += " More to bring in: tap Import again.";
  return said;
}

function isData(d) {
  return !!d && typeof d === "object" && Array.isArray(d.expenses) && Array.isArray(d.payments) && Array.isArray(d.people);
}

// A look-only link (issue 103): what a write would have said, and the notice when such a
// link is opened on a phone that already has its own (it is not taken).
const VIEW_ONLY = "This is a view-only link. It can’t change anything.";
const ADDRESS_KEY_LOOK_ONLY = "That is a view-only link. This phone stays on its own link.";
// A key that came in the address and the trip refused (the phone keeps its own).
const ADDRESS_KEY_REFUSED = "That link didn’t work. This phone stays on the link it already had.";
// An address key that could not be checked (no answer, or the trip sheet
// answering with an error): it is not kept, and the phone says so (wave C2, F-8).
const ADDRESS_KEY_UNCHECKED_SIGNAL = "That link couldn’t be checked just now. Open it again once you have signal.";
const ADDRESS_KEY_UNCHECKED = "That link couldn’t be checked just now. Open it again in a few minutes.";
// A refusal (bad_key) of a key that has opened the trip on this phone before
// (2026-12-10: a short read on the backend once refused valid keys): the first
// one is doubted. The saved trip stays, the bar says this, and the phone asks
// again KEY_DOUBT_MS later; only a refusal at least that long after the first
// takes the trip off. When the first one came is kept as mat.keyDoubt, so a
// reload in between does not start the minute again.
export const KEY_DOUBTED = "The trip didn’t recognise this phone just now; trying again.";
export const KEY_DOUBT_MS = 60000;
const KEY_DOUBT = "mat.keyDoubt";
// Unsent lines written by someone other than the person of the key this
// phone now works under: held on the phone, never sent (wave C2 fix round 1,
// I1/I2). heldLine is said in You's Forget row too; heldNotice once on the bar.
export function heldLine(n, who) {
  return (n === 1 ? "1 line" : n + " lines") + " by " + (who || "someone else") + (n === 1 ? " is" : " are") + " kept on this phone, not sent.";
}
export function heldNotice(n, who) {
  return heldLine(n, who) + " Settings → Sign out drops " + (n === 1 ? "it." : "them.");
}

// ticketData(id) -> Promise<base64 | null>: a ticket picture's data from the
// phone's keep, to send one that was queued (its data is never in mat.queue).
// null: the keep works and does not have it (lost). Rejects: the keep could
// not be read (it did not open): a picture that reached a lasting keep waits
// and is tried again; one that never did is as missing.
// afterLoad(): called after every load that answered (js/tickets.js
// fetchMissing hangs here).
// hasNetwork() -> false when the phone itself reports no network (js/api.js
// phoneOnline): what tells "No signal" from a trip sheet that can't be reached.
// getReady() -> true | false | null: whether this phone is ready for no
// signal, as the line "This phone" judges it (null: nothing to say yet).
// Every load sends it (issue 96), so the trip's organiser can see whose
// phone is ready; null sends nothing. The answer the backend last took is
// kept as mat.readySaid ("1" or "0"); readyTick() makes one load when the
// answer has changed since and held for READY_HOLD_MS.
export function createStore({ hasNetwork = () => true, later = defaultLater, api, storage, durableStorage = true, now = () => Date.now(), wait = defaultWait, clear = (queue, opts) => { if (!(opts && opts.memoryOnly)) clearTrip(storage, { queue, keepSettings: !(opts && opts.keepSettings === false) }); }, reloadPage = () => {}, ticketData = async () => null, afterLoad = null, isHidden = () => false, getReady = () => null, planKeep = null }) {
  // How many times the page went to the background. A request that failed
  // while the page was hidden, or that was running when it went hidden, was
  // most likely cut off by the phone, not by a lost signal: it is not news
  // (issue 14). The app asks again at once when the page is back on screen.
  let hiddenCount = 0;
  const pageHidden = () => {
    hiddenCount++;
    stopRetry(); // the app asks at once when the page is back
    stopDue();
    movedRun = null; // a load running now may be cut off: the return starts its own
  };
  // The first check after the page is back on screen is tried twice before a
  // network failure counts: Safari often fails the first request on a
  // connection that went stale in the background (issue 14).
  let retryFirst = false;
  // When the page last came back on screen (RETURN_GRACE_MS, noAnswerMeans).
  let shownAt = -Infinity;
  const pageShown = () => {
    retryStep = 0;
    retryFirst = true;
    shownAt = now();
    opening();
    // Asleep past a stamp's 10 seconds: said at once, not at the next answer.
    if (!wiped && ops.some((op) => op.known && !op.late)) {
      derive();
      emit();
    }
  };
  const RETURN_RETRY_MS = 1500;
  // Set once the trip was taken off this phone: nothing more is written to
  // storage or sent with the refused key until boot() starts again.
  let wiped = false;
  // The key this copy is working under (set by boot, null once the trip is taken off): another
  // tab storing a different one is told apart from this copy's own (storageEvent, #110).
  let heldKey = null;
  // When the first doubted refusal of heldKey came (now()'s ms; KEY_DOUBTED),
  // or null: none since the last answer.
  let keyDoubtAt = null;
  // mat.keyDoubt holds keyDoubtAt (its write took): gone from there, another
  // tab's answer ended the doubt, and this copy's own time is dropped too.
  let doubtKept = false;
  // Another tab took the key off this storage and this one signed out with it (keyMoved): a key stored there since starts it again.
  let signedOutThere = false;
  // The held lines last said on the bar ("n|who"), so they are said once
  // per visit and again only when they change (fix round 1).
  let heldSaid = null;
  let heldShown = null; // the lines that sentence was about
  // How many times the trip was taken off (fix round 1, I1): a reply that
  // left before a wipe and lands after it is dropped, never drawn.
  let wipes = 0;
  // Each boot() is a new one: a reply to a request made under an earlier boot
  // (an earlier pasted key) is not this boot's, and never refuses or opens it.
  let boots = 0;
  // ---- storage, never allowed to throw ----
  const getItem = (k) => {
    try {
      const v = storage.getItem(k);
      return v === undefined ? null : v;
    } catch {
      return null;
    }
  };
  const setItem = (k, v) => {
    if (wiped) return false;
    try {
      storage.setItem(k, v);
      return true;
    } catch {
      return false;
    }
  };
  const removeItem = (k) => {
    try {
      if (typeof storage.removeItem === "function") storage.removeItem(k);
    } catch {
      // nothing more can be done
    }
  };
  const getJson = (k) => {
    const raw = getItem(k);
    if (raw === null) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };

  const state = {
    status: "boot", online: true, rev: null, me: null,
    // hasNetwork: the phone itself reports a connection, asked afresh at each
    // look. "No signal" is said only when this is false (js/format.js offWord);
    // online false beside it means the trip sheet can't be reached.
    get hasNetwork() {
      return hasNetwork() !== false;
    },
    trip: null, people: [], days: [], eves: [], stops: [], stays: [], expenses: [], payments: [], rateToday: null, rateSource: null, usdToday: null, sheetUrl: "", plannerLinked: false, todos: [], todosPulledAt: "", paymentsPulledAt: "", stampDefs: [], stamps: [], paymentProblems: { at: "", list: [], more: 0 }, todoProblems: { at: "", list: [], more: 0 }, tickets: [], ticketsReady: false, ticketList: false,
    // papers: the papers for the whole trip (issue #94); papersReady: the
    // backend sends them (migrate has made the Papers tab).
    papers: [], papersReady: false,
    // meals: the meal line's rows (the Meals tab, read-only), [] when the load had none.
    meals: [],
    // bags: a flight's allowance and cut-offs (the Bags tab, read-only, js/flightbags.js), [] when the load had none.
    bags: [],
    // roll: the owner's roll call (issue 96): [{ name, opened, ready, said, linkDay }]
    // when the load had one (the trip's first person, on their own link), else null.
    roll: null,
    // links: the owner's phone may change the friends' links (issue 92): the load said exactly true.
    links: false,
    // checkedAt (#146): when this phone last knew it had the trip's latest:
    // a load, a rev check that found nothing new, or our own write moving rev
    // on by exactly one. What "Up to date HH:MM" says. loadedAt stays the last
    // full load (the rate's day and ready for no signal read it).
    loadedAt: null, checkedAt: null, seenAt: null, lastChange: null, notice: null, told: [], setAside: [], noRate: [], keyRefused: false,
    // linkKept: a key is stored but no trip has loaded in this storage yet, and
    // the load got no answer (a link pasted with no signal, or a relaunch still
    // without it): status is "nokey" until a load lands, the no-key screen says
    // the link is kept, and the app's checks keep trying (issue #85). Never
    // after a refusal.
    linkKept: false,
    // linkFault, while a link is kept: "signal" (no answer at all: no signal,
    // a dead network) or "sheet" (the trip sheet answered with an error).
    // linkChecking: a key with no trip yet whose first load since boot() has
    // not answered (the screen says it is checking the link).
    linkFault: null, linkChecking: false,
    // personal: this phone opened its own person's link (load said so); me is then theirs.
    // cleared: the trip was taken off this phone after its key was refused ({ kept: own unsent lines kept }).
    personal: false, cleared: null, queueStorageFailed: false,
    // viewer: this phone is on a look-only link (issue 103): Days only, it sends nothing but load and rev.
    viewer: false,
    // held: { n, who } while unsent lines by someone other than the key's person are kept here, never sent (wave C2 fix round 1).
    held: null,
    // heldText: what the bar was last told of them, as it stands: corrected, or null, once they are sent (#92 review R1).
    heldText: null,
    // cacheStorageFailed: the trip as shown could not be saved as this
    // phone's offline copy (issue #126); mat.cache still holds an older one.
    cacheStorageFailed: false,
    history: { entries: [], more: false, loading: false, error: null, firstPageError: null },
  };

  const subs = new Set();
  let base = null;
  let myName = null;
  let ops = []; // unconfirmed changes, in the order they were made
  let resolving = []; // undone adds/stamps whose backend side is not settled yet
  const writes = new Map(); // token -> write op, for undo(token)
  const chains = new Map(); // "kind:id" -> tail promise of that item's writes (never rejects)
  const background = new Set(); // flushes and probes started on their own
  let settled = []; // { seq, kind, item } confirmed by a write, newest last
  let writeSeq = 0;
  let loadCount = 0;
  let appliedLoad = 0;
  let flushing = null;
  let historyLoaded = false;
  // A write got no reply: the first load started after this many loads shows
  // the truth (null when none is owed).
  let reloadAfter = null;
  let contactReload = null;
  let unsureUndos = []; // undos of unconfirmed writes, waiting for a contact
  let loadWaiters = []; // { after, resolve }: waiting for a load started after `after` loads

  // ---- deriving and telling ----

  // One view that throws must not stop the others, or the store.
  function emit() {
    for (const fn of [...subs]) {
      try {
        fn(state);
      } catch (err) {
        if (typeof globalThis.reportError === "function") globalThis.reportError(err);
      }
    }
  }

  function derive() {
    if (base) for (const k of DATA_KEYS) state[k] = base[k];
    // A look-only link (issue 103): from the load, and from the saved trip until the next one answers.
    state.viewer = !!base && base.viewer === true;
    // Only an array is a roll call: an old backend, a friend's load or a saved trip from before has none.
    if (!Array.isArray(state.roll)) state.roll = null;
    state.links = state.links === true;
    // Live flight status (backend/Flights.js): a list from a backend that has it on, else none.
    if (!Array.isArray(state.flights)) state.flights = [];
    // Meals: an old backend, a cache from before, the shared key or the check key send none.
    if (!Array.isArray(state.meals)) state.meals = [];
    // Bags: the same.
    if (!Array.isArray(state.bags)) state.bags = [];
    if (!state.flightUse || typeof state.flightUse !== "object") state.flightUse = null;
    // A cache or a backend from before the book has neither list.
    if (!Array.isArray(state.stampDefs)) state.stampDefs = [];
    // A backend where migrate has not made the ticket tabs sends no tickets at all.
    state.ticketsReady = !!base && Array.isArray(base.tickets);
    // The same for the papers (issue #94): no Papers tab, no papers key.
    state.papersReady = !!base && Array.isArray(base.papers);
    const lists = {};
    // A cache kept before the plan existed has no stops, stays or days.
    for (const kind of Object.keys(LIST)) lists[kind] = base && Array.isArray(base[LIST[kind]]) ? base[LIST[kind]].slice() : [];
    // Rows from the Sheet the money maths cannot read (a hand edit with a
    // name the app does not know, say) are kept out of it and listed.
    const names = lists.person.map((x) => x.name);
    const aside = [];
    for (const kind of ["expense", "payment"]) {
      lists[kind] = lists[kind].filter((x) => {
        const reason = unreadable(kind, x, names);
        // A yen line with no rate stays through the changes below (an edit on
        // this phone may give it a rate) and is parted out after them (#119).
        if (!reason || reason === "rate") return true;
        aside.push({ kind, id: x.id, title: kind === "expense" ? x.title : x.from + " \u2192 " + x.to, reason });
        return false;
      });
    }
    state.setAside = aside;
    // Undo keeps a separate operation while it reconciles a possibly landed add.
    state.settlementProvisional = resolving.some((op) =>
      (op.kind === "expense" || op.kind === "payment") && (op.lost || op.delayed)
    );
    lookLate();
    for (const op of ops) {
      if ((op.kind === "expense" || op.kind === "payment") && !inTurn(op)) {
        // Once delayed, a retry remains provisional until the write is acknowledged.
        // op.delayed is deliberately sticky (derive sets it and never clears it; the
        // op is dropped once acknowledged) and is not saved to mat.queue: ops restored
        // from it come back queued, which sets it again (#21 review M3).
        if (op.late || op.status === "queued" || op.status === "failed" || op.lost || !state.online) op.delayed = true;
        if (op.delayed) state.settlementProvisional = true;
      }
      const list = lists[op.kind];
      const i = list.findIndex((x) => keyOf(op.kind, x) === op.id);
      const next = op.view(i >= 0 ? bare(list[i]) : null);
      if (!next) continue;
      const shown = bare(next);
      if (op.kind !== "person") {
        if (op.status === "failed") shown.failed = true;
        else shown.pending = true;
        // Waiting on the phone, not on its way: a stamp keeps saying so while it is tried again.
        if (op.kind === "payment" && isAdd(op)) {
          if (op.known ? op.late : op.waited || !state.online) shown.waiting = true;
        } else if (op.kind === "payment") shown.saving = true; // a stamp put back is not kept in mat.queue: closing the app now loses it
      }
      if (i >= 0) list[i] = shown;
      else list.push(shown);
    }
    // Yen lines with no rate (#119): state.noRate, the live ones, for the
    // receipt and the summary; never in state.expenses, so the money maths,
    // the slip and Simplify see only lines with dollars.
    state.noRate = lists.expense.filter((x) => unreadable("expense", x, names) === "rate" && !x.deleted);
    lists.expense = lists.expense.filter((x) => unreadable("expense", x, names) !== "rate");
    for (const kind of Object.keys(LIST)) state[LIST[kind]] = lists[kind];
    // The evening before the first day (Days.kind "eve", typed in the Sheet)
    // is not a trip day: it is kept apart, in order, so nothing that counts or
    // numbers the days ever sees it. The kept base and the cache are as loaded.
    state.eves = state.days.filter((d) => d && d.kind === "eve");
    state.days = state.days.filter((d) => !(d && d.kind === "eve"));
    // A stop in its own zone (Stops.tz) is placed on its day's clock (js/plan.js stopClocks).
    state.stops = stopClocks(state.trip, state.eves.concat(state.days), state.stops);
    state.me = myName && state.people.some((p) => p.name === myName) ? myName : null;
  }

  // ---- a stamp on its way, or waiting ----
  // The slip's stamp looks saved from the tap while it is sent in the ordinary
  // way, its look, its load and its turn behind another included. Only the
  // words of the page go by this (the row, the strip's count, the Provisional
  // lines), so they change together; nothing is sent or kept by it.
  // op.late: it waits, and says so until it is saved. A try got no answer, the
  // phone has no signal, it is another person's (heldBack), it was here before
  // this opening (op.waited), one it goes after is late, or STAMP_LATE_MS have
  // passed since the tap.
  const goesFirst = (op) => op.kind === "payment" && isLiveAdd(op) && !op.over && !heldBack(op); // as stampAhead has it
  function lookLate() {
    let lateAhead = false;
    for (const op of ops) {
      if (op.kind !== "payment" || !isAdd(op)) continue;
      if (op.known && !op.late) op.late = !!(op.waited || op.lost || lateAhead || !state.online || !state.hasNetwork || heldBack(op) || now() - op.madeAt >= STAMP_LATE_MS);
      if (goesFirst(op) && (op.known ? op.late : op.waited)) lateAhead = true;
    }
  }
  // Not waiting but on its way: a stamp that is not late, or a money line that
  // waits for nothing but the stamps made before it (stampAhead), none of them late.
  function inTurn(op) {
    if (op.known) return !op.late;
    if (op.delayed || (!op.behind && !op.again) || doubtStart() !== null) return false;
    return state.online && state.hasNetwork && !heldBack(op) && !ops.slice(0, ops.indexOf(op)).some((o) => goesFirst(o) && !(o.known && !o.late));
  }

  function changed() {
    dropStalePresses();
    derive();
    sayHeld();
    emit();
    retrySoon();
    if (dueCancel && !ops.some((op) => op.known && isLiveAdd(op))) stopDue(); // no stamp waits any more
    if (!wiped && freeLines()) track(flush());
  }

  // Lines held back (heldBack): state.held for You's Forget row, and the bar
  // says so once per visit and whenever the count or the person changes, when
  // no other notice is waiting (a later one does not take it off You's row).
  function sayHeld() {
    const h = wiped ? null : heldNow();
    state.held = h;
    // Once one of them has gone out (its own person's link was opened here), "not sent" is wrong of it:
    // the sentence is put right, on the bar too. Never before: a line only waiting is still not sent.
    const left = heldShown ? heldShown.filter((op) => isLiveAdd(op) || resolving.includes(op)) : null;
    if (!wiped && left && left.length < heldShown.length) {
      const names = [...new Set(left.map(authorOf))];
      const text = left.length ? heldNotice(left.length, names.length === 1 ? names[0] : null) : null;
      if (state.notice === state.heldText) state.notice = text;
      state.heldText = text;
      heldShown = left.length ? left : null;
    }
    const sig = h ? h.n + "|" + (h.who || "") : null;
    if (sig === null) heldSaid = null;
    else if (sig !== heldSaid && !state.notice) {
      heldSaid = sig;
      state.notice = state.heldText = heldNotice(h.n, h.who);
      heldShown = heldOps();
    }
  }

  function find(kind, id) {
    const hit = state[LIST[kind]].find((x) => keyOf(kind, x) === id);
    if (hit) return hit;
    // A yen line with no rate is on the receipt too, and can be changed (#119).
    return (kind === "expense" && state.noRate.find((x) => x.id === id)) || null;
  }

  function track(promise) {
    background.add(promise);
    promise.finally(() => background.delete(promise));
    return promise;
  }

  // ---- persistence ----

  // A write that fails (the phone's storage full: issue #126) leaves the
  // older saved copy as it was, still usable with no signal, and says so:
  // cacheStorageFailed holds until a plan at least as new as the one that
  // failed is saved (checkRev tries again). So that a phone closed meanwhile
  // still knows when it opens again (with no signal too), the failed
  // revision is marked in mat.cacheStale (a few bytes, best effort: they
  // usually fit when the trip does not; "" when the revision is not known,
  // and then any save that works clears it). The wipe takes it with every
  // other mat.* key (js/forget.js clearTrip).
  const STALE_KEY = "mat.cacheStale";
  function staleRev() {
    const v = getItem(STALE_KEY);
    if (v === null) return null;
    const n = Number(v);
    return v.trim() !== "" && Number.isFinite(n) ? n : -Infinity;
  }
  // A plan at revision rev is at least as new as the one whose save failed (or nothing failed).
  function newEnough(rev) {
    const m = staleRev();
    return m === null || m === -Infinity || (typeof rev === "number" && rev >= m);
  }
  // The plan as saved, when it does not fit in mat.cache (issue #133, the owner:
  // "full plan"): the whole plan goes to IndexedDB (js/plankeep.js, given as
  // planKeep), and mat.cacheIn says so ({ in: "idb", rev }, a few bytes),
  // written once IndexedDB has it; the older mat.cache then goes. Every save
  // tries mat.cache first; once one fits again, the mark and the IndexedDB
  // copy go. A save still on its way to IndexedDB when a newer one is made
  // changes nothing after it (saveSeq). The mark changing is what another tab
  // hears (storageEvent), as it would hear mat.cache.
  const PLAN_IN = "mat.cacheIn";
  let saveSeq = 0;
  let planJob = null; // the newest save or removal waiting for IndexedDB
  let planRunning = null;
  let planWritten = false; // this copy put a plan in IndexedDB (a removal is then worth making)
  function planMark() {
    const m = getJson(PLAN_IN);
    return m && typeof m === "object" && m.in === "idb" ? m : null;
  }
  // The plan is saved on this phone, in either place.
  const planSaved = () => getItem("mat.cache") !== null || getItem(PLAN_IN) !== null;
  // The saved copy's revision, wherever it is (null: none, or not known).
  function savedRev() {
    const m = planMark();
    if (m) return typeof m.rev === "number" ? m.rev : null;
    const stored = getJson("mat.cache");
    return stored && typeof stored.rev === "number" ? stored.rev : null;
  }
  function markStale(rev) {
    const m = staleRev();
    // The mark keeps the newest revision that failed.
    if (!(m !== null && typeof rev === "number" && m > rev)) setItem(STALE_KEY, typeof rev === "number" ? String(rev) : "");
  }
  // A plan at revision rev was saved: all is well when it is at least as new as the one that failed.
  function settleSaved(rev) {
    if (newEnough(rev)) {
      removeItem(STALE_KEY);
      state.cacheStorageFailed = false;
    } else state.cacheStorageFailed = true; // saved, but older than the plan that failed (a boot from the older copy)
  }
  function toPlanKeep(job) {
    planJob = job;
    if (!planRunning) planRunning = track(runPlanJobs());
  }
  async function runPlanJobs() {
    try {
      while (planJob) {
        const job = planJob;
        planJob = null;
        if (job.drop) {
          // A mark that appeared since (another tab kept a plan there) is left
          // alone; nor is a record newer than the plan that fitted (review I2).
          if (getItem(PLAN_IN) === null) await planKeep.drop(job.upTo);
          planWritten = false;
          continue;
        }
        // Never over a newer plan another tab kept there ("newer", review I1).
        const out = await planKeep.put(job.text, job.rev);
        const ok = out === true;
        if (ok) planWritten = true;
        // A wipe since (nothing more is written), or a newer save since (it decides).
        if (wiped || job.wipes !== wipes || job.seq !== saveSeq) {
          if (ok && !wiped && job.wipes === wipes && !planJob && getItem(PLAN_IN) === null) planJob = { drop: true, upTo: job.rev };
          continue;
        }
        const was = state.cacheStorageFailed;
        const mark = planMark();
        const marked = getItem(PLAN_IN) !== null;
        let newMark = false;
        // A copy as new or newer another tab saved meanwhile (in mat.cache, or
        // marked) is never replaced by this one, and the mark never goes down
        // (as #126 M1; review I1, I2): it is the offline copy.
        const there = marked ? null : getJson("mat.cache");
        const known = (r) => typeof r === "number" && typeof job.rev === "number";
        if (out === "newer" || (ok && mark && known(mark.rev) && mark.rev > job.rev)) {
          adoptSaved();
        } else if (ok && there && known(there.rev) && there.rev >= job.rev) {
          adoptSaved();
          planJob = planJob || { drop: true, upTo: job.rev };
        } else if (ok && getItem("mat.key") === heldKey && setItem(PLAN_IN, JSON.stringify({ in: "idb", rev: job.rev }))) {
          // The key this copy works under is still the stored one (another tab
          // may have taken the trip off, and this tab not heard yet): only then
          // is the mark written, and the older copy removed after it.
          removeItem("mat.cache");
          settleSaved(job.rev);
          newMark = !marked;
        } else state.cacheStorageFailed = true;
        // The views look again: the flag, or where the plan is kept (This phone reads the mark).
        if (state.cacheStorageFailed !== was || newMark) emit();
      }
    } finally {
      planRunning = null;
    }
  }
  function saveCache() {
    if (!base) return;
    // A newer plan another tab kept in IndexedDB is never replaced by an
    // older one here (the mark says its revision; review I1).
    const kept = planKeep ? planMark() : null;
    if (kept && typeof kept.rev === "number" && typeof state.rev === "number" && kept.rev > state.rev && !wiped) {
      ++saveSeq; // a save of this copy's still on its way changes nothing after this
      if (state.cacheStorageFailed && adoptSaved()) emit();
      return;
    }
    const seq = ++saveSeq;
    const text = JSON.stringify({ data: base, rev: state.rev, loadedAt: state.loadedAt, checkedAt: state.checkedAt });
    const saved = setItem("mat.cache", text);
    if (wiped) return;
    if (!saved) {
      markStale(state.rev);
      // The whole plan goes to IndexedDB; until it has it, nothing changes (#133).
      if (planKeep) toPlanKeep({ seq, text, rev: state.rev, wipes });
      else state.cacheStorageFailed = true;
      return;
    }
    // It fits again: the mark goes first (it would point past the newer copy), then the IndexedDB copy.
    const marked = getItem(PLAN_IN) !== null;
    if (marked) removeItem(PLAN_IN);
    if (planKeep && (marked || planWritten || planRunning)) toPlanKeep({ drop: true, upTo: state.rev });
    settleSaved(state.rev);
  }
  // A plan saved elsewhere (another tab) at least as new as what failed here,
  // and as new as this copy's: this copy's out-of-date state ends, with nothing
  // written. Says whether it did.
  function adoptSaved() {
    const stored = savedRev();
    if (stored === null || typeof state.rev !== "number" || stored < state.rev || !newEnough(stored)) return false;
    removeItem(STALE_KEY);
    state.cacheStorageFailed = false;
    return true;
  }
  // The check's second try at the offline copy (issue #126). Nothing newer
  // than what failed to save here (a boot from the older copy): it waits for
  // a load. A newer plan another copy of the app (a second tab) saved since
  // is never written over (review M1): it is the offline copy, and when it is
  // at least as new as the one that failed, all is well. Says whether
  // anything changed.
  function retryCache() {
    const was = state.cacheStorageFailed;
    if (!newEnough(state.rev)) return false;
    const storedRev = savedRev();
    if (storedRev !== null && typeof state.rev === "number" && storedRev > state.rev) {
      if (newEnough(storedRev)) {
        removeItem(STALE_KEY);
        state.cacheStorageFailed = false;
      }
    } else saveCache();
    return state.cacheStorageFailed !== was;
  }

  const isAdd = (op) => op.api === ADD_API[op.kind];
  const isLiveAdd = (op) => isAdd(op) && !op.undone && ops.includes(op);
  const isLiveQueuedAdd = (op) => op.api === "addExpense" && isLiveAdd(op);
  // The request may have reached the backend.
  const mayHaveLanded = (op) => op.inFlight || op.lost || op.logId !== null;

  let memoryQueue = null; // Last queue snapshot when the device could not keep it durably.

  // mat.queue is shared by every open copy of the app on this storage (two
  // tabs of one browser; on Android also an installed app and its browser's
  // tabs, never on an iPhone, where a Home Screen app has storage of its
  // own), and each keeps its own lines in memory (#108). So a write never replaces the saved queue with this copy's
  // lines: it reads the saved queue and changes only this copy's entries, by
  // key. queueKeys holds every key this copy has read (restoreQueue) or
  // written; an entry whose key is in it but no longer among this copy's
  // lines was sent, undone or dropped here and is taken out; any other entry
  // is another tab's, kept as it is, in place.
  let queueKeys = new Set();

  // One entry's identity across copies: kind and id (a press also its moment,
  // since the same stamp can be pressed again after a lift). null for anything
  // restoreQueue would never read: left out on the next write.
  function entryKey(q) {
    if (!q || typeof q !== "object") return null;
    const str = (v) => (typeof v === "string" ? v : "");
    if (q.undo === true) {
      const a = q.args && typeof q.args === "object" ? q.args : null;
      if (!a || !ADD_API[q.kind]) return null;
      if (q.kind === "stamp") return typeof a.def === "string" ? "undo:stamp:" + a.def + "|" + str(q.actor) + "|" + str(a.at) : null;
      return a[q.kind] && typeof a[q.kind].id === "string" ? "undo:" + q.kind + ":" + a[q.kind].id : null;
    }
    if (q.stamp && typeof q.stamp === "object") return typeof q.stamp.def === "string" ? "stamp:" + q.stamp.def + "|" + str(q.who) + "|" + str(q.stamp.at) : null;
    if (q.ticket && typeof q.ticket === "object") return typeof q.ticket.id === "string" ? "ticket:" + q.ticket.id : null;
    if (q.payment && typeof q.payment === "object") return typeof q.payment.id === "string" ? "payment:" + q.payment.id : null;
    if (q.expense && typeof q.expense === "object") return typeof q.expense.id === "string" ? "expense:" + q.expense.id : null;
    return null;
  }

  // The saved form of one live add (see ownQueue).
  function liveEntry(op) {
    return op.kind === "payment"
      ? { payment: op.args.payment, stampedAt: op.after.stampedAt, stampedBy: op.after.stampedBy, sent: op.inFlight || op.lost, ...(op.known ? { known: op.known.slice() } : {}), ...(op.movedAt ? { movedAt: op.movedAt } : {}), ...(op.triedAt ? { triedAt: op.triedAt } : {}), ...(op.graces ? { graces: op.graces } : {}) }
      : op.kind === "stamp"
      ? { stamp: op.args, who: op.after.who, sent: op.inFlight || op.lost }
      : op.kind === "ticket"
      ? { ticket: ticketMeta(op.args.ticket), by: op.after.by, at: op.after.at, size: op.after.size, sent: op.inFlight || op.lost, kept: op.kept === true }
      : {
          expense: op.args.expense,
          addedAt: op.after.addedAt,
          rate: op.after.rate,
          addedBy: op.after.addedBy,
          failed: op.status === "failed",
          sent: op.inFlight || op.lost,
        };
  }

  // This copy's own entries, in the order they were made.
  function ownQueue() {
    const live = ops.filter(isLiveAdd).map(liveEntry);
    const undos = resolving.map((op) => ({ undo: true, kind: op.kind, args: op.kind === "ticket" ? { ticket: ticketMeta(op.args.ticket) } : op.args, logId: op.logId, actor: op.actor || null }));
    return live.concat(undos);
  }

  // Lines taken back (#111). Another tab may hold a line this copy takes back
  // (it restored it from the saved queue when it opened), and would send it.
  // So a take-back also notes the line's key in mat.taken, { key: moment }, which
  // every tab reads before it sends a queued line, when it hears of a change to
  // the queue or to mat.taken, and when it restores the queue. The note is kept
  // TAKEN_KEEP_MS (long past any tab that is still holding the line: a tab that
  // never heard the event sees the note at its next send) and at most TAKEN_MAX
  // of them, newest first; a wipe takes it with the rest (clearTrip).
  const TAKEN_KEEP_MS = 14 * 24 * 3600 * 1000;
  const TAKEN_MAX = 50;

  // The notes still in force: one is dropped only when it is old AND no saved
  // queue holds its line (an old note whose line is still in the saved queue,
  // in a copy some tab might restore, stays). Past TAKEN_MAX notes the oldest
  // go first, by age only: only then can a tab still holding a taken-back line
  // send it (after 50 take-backs since, which one phone does not make in a trip).
  function takenMap() {
    const stored = getJson("mat.taken");
    const out = new Map();
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return out;
    const t = now();
    let queued = null;
    const inQueue = (k) => {
      if (queued === null) {
        queued = new Set();
        const q = getJson("mat.queue");
        for (const e of Array.isArray(q) ? q : []) {
          const ek = entryKey(e);
          if (ek !== null) queued.add(ek);
        }
      }
      return queued.has(k);
    };
    for (const [k, at] of Object.entries(stored)) if (typeof at === "number" && (t - at <= TAKEN_KEEP_MS || inQueue(k))) out.set(k, at);
    return out;
  }

  function markTaken(op) {
    if (wiped) return;
    const k = entryKey(liveEntry(op));
    if (k === null) return;
    const map = takenMap();
    map.set(k, now());
    const newest = [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, TAKEN_MAX); // oldest go first past the cap
    setItem("mat.taken", JSON.stringify(Object.fromEntries(newest)));
  }

  // This copy's unsent lines that another tab took back are taken back here
  // too, as Undo does (so one that is already on its way is also undone on the
  // backend), without noting it again: the note is the other tab's.
  function dropTakenBack() {
    if (wiped) return;
    const taken = takenMap();
    if (!taken.size) return;
    for (const op of ops.slice()) {
      if (!isLiveAdd(op) || op.resolving) continue;
      const k = entryKey(liveEntry(op));
      if (k === null || !taken.has(k)) continue;
      op.undone = true;
      track(takeBack(op, { mark: false }));
    }
  }

  // The saved queue with this copy's entries laid over it (see queueKeys).
  // Read and written in one go, with nothing awaited between.
  function mergedQueue(own) {
    const mine = new Map();
    for (const q of own) {
      const k = entryKey(q);
      if (k !== null && !mine.has(k)) mine.set(k, q);
    }
    const stored = getJson("mat.queue");
    const out = [];
    const placed = new Set();
    // A line another tab took back is not written back by a copy that has not heard of it yet (#111).
    const taken = takenMap();
    for (const k of taken.keys()) if (mine.has(k) && !k.startsWith("undo:")) mine.delete(k);
    for (const q of Array.isArray(stored) ? stored : []) {
      const k = entryKey(q);
      if (k === null || placed.has(k)) continue;
      if (mine.has(k)) out.push(mine.get(k)); // ours, as it is now
      else if (!queueKeys.has(k)) out.push(q); // another tab's
      else continue; // ours, sent or taken back since
      placed.add(k);
    }
    for (const [k, q] of mine) if (!placed.has(k)) out.push(q);
    for (const k of mine.keys()) queueKeys.add(k);
    return out;
  }

  function saveQueue() {
    if (wiped) return;
    const own = ownQueue();
    const queue = mergedQueue(own);
    const saved = setItem("mat.queue", JSON.stringify(queue));
    // The warning (#20) is about this copy's own lines not being kept.
    memoryQueue = own.length && (!saved || !durableStorage) ? queue : null;
    state.queueStorageFailed = memoryQueue !== null;
  }

  // Another tab wrote mat.queue (the page's storage event). Its write may have
  // been made from a view of the queue that did not have this copy's latest
  // entries yet; if any of them is missing, write them again (merged, so the
  // other tab's own stay). Only a missing key counts, never a different copy
  // of the same entry (two tabs that both restored one line hold it in
  // different states): so two tabs never answer each other's events back
  // and forth.
  function queueChanged() {
    if (wiped || state.status === "boot") return;
    // The trip was taken off this storage in the other tab (Forget, or its key
    // refused): nothing is put back.
    if (getItem("mat.key") === null || !planSaved()) return;
    dropTakenBack();
    const own = ownQueue();
    if (!own.length) return;
    const stored = getJson("mat.queue");
    const there = new Set();
    for (const q of Array.isArray(stored) ? stored : []) {
      const k = entryKey(q);
      if (k !== null) there.add(k);
    }
    if (own.every((q) => there.has(entryKey(q)))) return;
    saveQueue();
    changed();
  }

  // The page's storage event, { key, newValue }. Only a write of mat.queue is
  // looked at, never a removal: saveQueue always writes a list, so mat.queue
  // is removed only by a wipe (Forget, or a refused key: clearTrip, which
  // removes the keys one at a time in an order the browser picks, so at the
  // queue's removal the key and the saved trip can still be there; review I1).
  // A wipe that keeps lines writes them last, after the key is gone, and
  // queueChanged's own guard leaves that alone.
  function storageEvent(ev) {
    if (!ev) return;
    if (ev.key === null || ev.key === "mat.key") {
      keyMoved();
      return;
    }
    if (ev.key === "mat.queue" && ev.newValue !== null && ev.newValue !== undefined) queueChanged();
    else if (ev.key === "mat.taken" && ev.newValue !== null && ev.newValue !== undefined && !wiped && state.status !== "boot") dropTakenBack();
    // A payment's message read (or a new one) in another tab.
    else if (ev.key === "mat.told" && !wiped && state.status !== "boot") {
      state.told = [];
      state.told = savedTold();
      emit();
    }
    // Another tab saved the plan (#133: the mark, when it went to IndexedDB):
    // when this copy's own save failed, a newer one saved there ends that.
    else if ((ev.key === PLAN_IN || ev.key === "mat.cache") && ev.newValue !== null && ev.newValue !== undefined && !wiped && state.status === "ready") {
      // A mark older than the plan this copy shows (review I1): what is saved
      // is not it, and the check saves it again.
      const m = ev.key === PLAN_IN ? planMark() : null;
      if (m && typeof m.rev === "number" && typeof state.rev === "number" && m.rev < state.rev) {
        if (!state.cacheStorageFailed) {
          state.cacheStorageFailed = true;
          emit();
        }
      } else if (state.cacheStorageFailed && adoptSaved()) emit();
    }
  }

  // What storage now says of the key (an event about mat.key, or the whole
  // storage cleared; or a page shown again from the back/forward cache), set
  // against the key this copy works under (#110):
  // - gone: another tab took the trip off this storage (Forget this phone, a
  //   refused key). This tab takes it off its memory only, and shows the
  //   no-key screen: storage was emptied by the tab that did it, and whatever
  //   it left (a refused key keeps its person's lines) is left as it is.
  // - another key: another tab holds another link now. This tab drops its
  //   trip and its waiting lines from memory without sending them, and
  //   reloads, so it starts from what storage says.
  // - gone, then a key again: the two can arrive as two events. This tab
  //   signed out at the first and reloads at the second. It sends nothing in
  //   between (wiped), and only a sign-out another tab caused counts.
  // The same key again (a link pasted twice) is nothing.
  function keyMoved() {
    const v = getItem("mat.key");
    if (wiped && signedOutThere && v !== null) {
      signedOutThere = false;
      reloadPage();
      return;
    }
    if (wiped || heldKey === null) return;
    if (v === heldKey) return;
    takeTripOff({ keep: false, memoryOnly: true });
    state.keyRefused = false;
    state.cleared = null;
    state.status = "nokey";
    emit();
    if (v !== null) reloadPage();
    else signedOutThere = true;
  }

  // ---- talking to the backend ----

  // Answers had from the backend so far. A request that fails for lack of
  // signal after another one has answered since it started is old news: the
  // signal is back, so it does not mark the phone offline again.
  let contacts = 0;
  // Signal just came back (the phone thought it had none) through an answer
  // other than a load or a check: when something waits on the phone, a check
  // runs at once (it sends what waits after seeing what the backend has, as
  // every check does), not at the next 20-second one. A load or a check that
  // answered sees to it itself.
  function signalBack(action) {
    if (action === "load" || action === "rev") return;
    Promise.resolve().then(() => {
      if (wiped || state.status !== "ready" || !state.online) return;
      const waiting = resolving.length > 0 || ops.some((op) => isLiveAdd(op) && op.status === "queued");
      if (waiting) track(checkRev());
    });
  }

  // A failure that is not enough on its own (noAnswerMeans "ask"): one rev,
  // whose own failure says no signal. Shared by every failure meanwhile. Any
  // answer since, or the page going hidden, and it is not sent. In the first
  // seconds back on screen it waits until they are over, and nobody waits on
  // it. Otherwise it is sent at once and resolves when it has answered (or
  // not), so a read's caller knows before it goes on (see call()).
  // The confirming "rev" gives up after 8 s, not the 30 s of other asks: a network
  // that swallows requests (a captive portal) shows No signal in about 38 s, not 60,
  // and 8 s still covers an Apps Script cold start (usually 3 to 6 s).
  const CONFIRM_TIMEOUT_MS = 8000;
  let confirmRun = null;
  function confirmSignal() {
    if (!state.online) return undefined;
    if (confirmRun) return confirmRun.now ? confirmRun : undefined;
    const delay = confirmDelay(now(), shownAt);
    const hiddenAt = hiddenCount;
    const contactsAt = contacts;
    confirmRun = (async () => {
      if (delay > 0) await wait(delay);
      if (wiped || !state.online || contacts !== contactsAt || hiddenCount !== hiddenAt || isHidden()) return;
      try {
        await call("rev", {}, undefined, { confirming: true });
      } catch {
        // call() has said what it means
      }
      if (!state.online) changed();
    })().finally(() => {
      confirmRun = null;
    });
    if (delay > 0) return undefined;
    confirmRun.now = true;
    return track(confirmRun);
  }

  // noWait: the caller never waits on the confirming ask. A write whose
  // sheet waits on it (op.quiet) says "Checking whether it was saved…" at
  // once, as before, and looks itself (settleQuiet). Every other caller
  // waits, so the next write knows whether to keep its line on the phone.
  async function call(action, args, opts, { quiet = false, confirming = false, noWait = false } = {}) {
    if (wiped) throw refusedError();
    // A look-only link (issue 103) sends load and rev and nothing else: the phone's own backstop
    // (the screens never offer a write, and the backend refuses one anyway).
    if (state.viewer && action !== "load" && action !== "rev") throw viewOnlyError();
    // While a refusal is doubted (KEY_DOUBTED) only load and rev go out, to
    // ask again: nothing is written under a key that may be refused. Lines
    // stay queued on the phone; anything else is told why, and was never sent.
    if (action !== "load" && action !== "rev" && doubtStart() !== null) throw doubtedError();
    const wipesAt = wipes;
    const bootsAt = boots;
    const hiddenAt = hiddenCount;
    const contactsAt = contacts;
    for (let attempt = 0; ; attempt++) {
      // A retry that wakes after a wipe or a new start (a new link) belongs to
      // the old one: never sent (re-review 2, m3). Nor a line whose writer is
      // no longer the key's person: its saved copy is held (heldBack).
      if (wipes !== wipesAt || boots !== bootsAt || (opts && typeof opts.actor === "string" && keyPerson() !== null && opts.actor !== keyPerson())) throw lateError();
      // This copy speaks only under the key it holds, never one read from
      // storage at send time (wave C2 fix round 2): the person its lines were
      // checked against (heldBack) is that key's. Another tab that stored
      // another key since stops it here: the key-changed path (memory
      // dropped, the page reloads), nothing sent.
      if (heldKey !== null && getItem("mat.key") !== heldKey) {
        keyMoved();
        throw lateError();
      }
      const keyOpts = heldKey !== null ? { ...(opts || {}), key: heldKey } : opts;
      const sendOpts = confirming ? { ...(keyOpts || {}), timeoutMs: CONFIRM_TIMEOUT_MS } : keyOpts;
      try {
        const r = sendOpts ? await api(action, args, sendOpts) : await api(action, args);
        if (wipes !== wipesAt) throw lateError();
        const wasOnline = state.online;
        state.online = true;
        contacts += 1;
        // The key opened something again: a doubted refusal was not one.
        if (keyDoubtAt !== null || getItem(KEY_DOUBT) !== null) endDoubt();
        if (!wasOnline) signalBack(action);
        // Contact after a write that got no reply: show what the backend has.
        // (refresh and checkRev see to it themselves.)
        if (reloadAfter !== null && action !== "load" && action !== "rev") reloadOnContact();
        return r;
      } catch (err) {
        if (err && err.late) throw err; // the trip was taken off meanwhile: nothing more to do with it
        if (wipes !== wipesAt) throw lateError();
        const code = err && err.code;
        if (code === "busy" && attempt < BUSY_RETRIES) {
          await wait(BUSY_DELAY_MS);
          continue;
        }
        // No answer: no signal only when sure (noAnswerMeans). A quiet try
        // (the first check back on screen) counts only when the phone itself
        // says it has no network.
        if (code === "network" && !isHidden() && hiddenCount === hiddenAt && contacts === contactsAt) {
          if (noAnswerMeans({ notSent: neverSent(err), confirming }) === "off") {
            const was = state.online;
            state.online = false;
            // The quiet try's caller waits before it says anything: shown now.
            if (was && quiet) changed();
          } else if (!quiet) {
            const confirm = confirmSignal();
            if (confirm && !noWait) await confirm;
            if (wipes !== wipesAt) throw lateError();
          }
        }
        // A key pasted since this request went out replaced the one it was refused for.
        if (code === "bad_key" && boots !== bootsAt) throw lateError();
        // A key that opened the trip here before: the first refusal is doubted (KEY_DOUBTED).
        if (code === "bad_key" && doubtRefusal()) throw doubtedError();
        if (code === "bad_key") {
          keyDoubtAt = null;
          doubtKept = false;
          state.status = "nokey";
          state.keyRefused = true; // a key was tried and the trip said no
          takeTripOff();
        }
        throw err;
      }
    }
  }

  // Why a kept link has not opened yet: no answer at all, or the trip sheet
  // answered with an error (busy, a garbled reply, not set up).
  function faultOf(err) {
    return err && err.code === "network" ? "signal" : "sheet";
  }

  function lateError() {
    const err = refusedError();
    err.late = true;
    return err;
  }

  function refusedError() {
    const err = new Error("This link’s trip key doesn’t match. Ask for a fresh invite link.");
    err.code = "bad_key";
    return err;
  }

  // Whether this refusal of the key is doubted, not believed (KEY_DOUBTED).
  // Only on a phone where this key has opened the trip (its saved trip is
  // here: a pasted key or one fresh from the address has none, and is
  // refused at once, as before), never on a look-only link. The first
  // refusal starts the minute, says so on the bar and asks again once it is
  // over; any refusal within the minute is doubted too; one at least a
  // minute after the first is believed. Any answer meanwhile ends the doubt (call()).
  function doubtRefusal() {
    if (wiped || base === null || heldKey === null || state.viewer) return false;
    const t = now();
    const start = doubtStart();
    // A clock put back since the first one: the minute starts again.
    if (start === null || t < start) {
      keyDoubtAt = t;
      doubtKept = setItem(KEY_DOUBT, String(t));
      state.notice = KEY_DOUBTED;
      askAgainLater(t);
      return true;
    }
    return t - start < KEY_DOUBT_MS;
  }

  // When the doubted refusal now open came (ms), or null: none. Read afresh
  // from mat.keyDoubt each time (a reload or another tab must not start the
  // minute again, and another tab's answer ends it); from memory only when
  // storage could not keep it.
  function doubtStart() {
    const kept = getItem(KEY_DOUBT);
    if (typeof kept === "string" && /^\d+$/.test(kept)) {
      keyDoubtAt = Number(kept);
      doubtKept = true;
    } else if (doubtKept) {
      keyDoubtAt = null;
      doubtKept = false;
    }
    return keyDoubtAt;
  }

  // The key opened something (an answer, or an address key taken): no doubt left.
  function endDoubt() {
    keyDoubtAt = null;
    doubtKept = false;
    removeItem(KEY_DOUBT);
  }

  // One check KEY_DOUBT_MS after a doubted refusal, so the phone hears
  // either way even if nothing else asks. Not tracked (idle() never waits a
  // minute for it); dropped if the doubt ended or the trip went meanwhile.
  function askAgainLater(at) {
    const bootAt = boots;
    Promise.resolve()
      .then(() => wait(KEY_DOUBT_MS))
      .then(() => {
        if (wiped || boots !== bootAt || doubtStart() !== at) return;
        track(checkRev());
      })
      .catch(() => {});
  }

  // A doubted refusal, as its callers take it: a transient fault ("server":
  // a line is kept and tried again, the saved trip stays), with the bar's
  // words. Nothing was saved (refused, or never sent): notSent, so nothing
  // is taken as possibly landed.
  function doubtedError() {
    const err = new Error(KEY_DOUBTED);
    err.code = "server";
    err.doubted = true;
    err.notSent = true;
    return err;
  }

  // Never sent: the phone is on a look-only link (issue 103).
  function viewOnlyError() {
    const err = new Error(VIEW_ONLY);
    err.code = "bad_input";
    err.notSent = true;
    return err;
  }

  // Who an entry of mat.queue was made by (null when it does not say).
  function queuedBy(q) {
    if (!q || typeof q !== "object") return null;
    const who = q.undo === true ? q.actor : q.stamp ? q.who : q.payment ? q.stampedBy : q.ticket ? q.by : q.addedBy;
    return typeof who === "string" ? who : null;
  }

  // The backend refused this phone's key (a definitive bad_key: never a
  // network failure or busy). The trip comes off the phone: memory and
  // storage, except this person's own unsent entries, which stay in mat.queue
  // for when they open their new link. The no-key screen then shows.
  function takeTripOff({ keep = true, memoryOnly = false } = {}) {
    if (wiped && keep) return;
    heldKey = null;
    keyDoubtAt = null;
    doubtKept = false;
    const queue = keep ? memoryQueue || getJson("mat.queue") : null;
    queueKeys = new Set();
    // With nobody known (an earlier refusal already took mat.me off), the
    // queue is already only this person's: kept as it is (fix round 1, C2).
    // Never a ticket picture: every one comes off the phone, unsent ones too.
    const notPicture = (q) => q && typeof q === "object" && !q.ticket && !(q.undo === true && q.kind === "ticket");
    const mine = !Array.isArray(queue) ? [] : myName ? queue.filter((q) => notPicture(q) && queuedBy(q) === myName) : queue.filter(notPicture);
    // Another person's lines held on this phone (heldBack, on a person's own
    // key) are kept too (fix round 2): the bar said they are kept, and the
    // author rule never sends them under anyone else's link.
    const others = !Array.isArray(queue) || !myName || keyPerson() === null ? [] : queue.filter((q) => notPicture(q) && queuedBy(q) !== myName);
    const keptLines = mine.concat(others);
    // This person's unsent ticket pictures, which go with the rest: the screen says how many (wave C2, V-5).
    const pictures = !Array.isArray(queue) ? 0 : queue.filter((q) => q && typeof q === "object" && q.ticket && typeof q.ticket === "object" && q.undo !== true && (!myName || queuedBy(q) === myName)).length;
    // Only say the trip was taken off when there was one here (a wrong key
    // pasted on an empty phone has nothing to take off).
    const had = base !== null || planSaved() || (Array.isArray(queue) && queue.length > 0);
    wiped = true;
    wipes++;
    const kept = keptLines.length ? JSON.stringify(keptLines) : null;
    try {
      // Forget (keep false) takes the small settings too; a refusal keeps them (wave C2, R1-10).
      clear(kept, { memoryOnly, keepSettings: keep });
    } catch {
      // storage that cannot be cleared: memory is cleared all the same
    }
    if (!memoryOnly) {
      removeItem(STALE_KEY); // with the trip it was about (clear takes it too)
      removeItem(PLAN_IN);
    }
    // The plan kept in IndexedDB goes as mat.cache does (#133): deleted, or,
    // heard from another tab (which deletes it), only let go of.
    planJob = null;
    planWritten = false;
    if (planKeep) {
      try {
        track(Promise.resolve(planKeep.wipe({ memoryOnly })).catch(() => {}));
      } catch {
        // nothing more can be done
      }
    }
    memoryQueue = kept && (!durableStorage || getItem("mat.queue") !== kept) ? keptLines : null;
    base = null;
    ops = [];
    resolving = [];
    writes.clear();
    settled = [];
    unsureUndos = [];
    myName = null;
    readySaidHere = null;
    readyHeld = { answer: null, since: 0, attempts: 0 };
    for (const k of DATA_KEYS) state[k] = Array.isArray(state[k]) ? [] : null;
    Object.assign(state, {
      eves: [],
      rev: null, me: null, personal: false, viewer: false, sheetUrl: "", plannerLinked: false, todosPulledAt: "", paymentsPulledAt: "", roll: null, links: false,
      paymentProblems: { at: "", list: [], more: 0 }, todoProblems: { at: "", list: [], more: 0 },
      loadedAt: null, checkedAt: null, lastChange: null, notice: null, told: [], setAside: [], noRate: [],
      history: { entries: [], more: false, loading: false, error: null, firstPageError: null },
      cleared: had ? (pictures ? { kept: mine.length, pictures } : { kept: mine.length }) : null,
      held: null,
      linkKept: false, linkFault: null, linkChecking: false,
      queueStorageFailed: memoryQueue !== null,
      cacheStorageFailed: false,
      settlementProvisional: false,
    });
    historyLoaded = false;
    emit();
  }

  // The link's own person, when load says so (also from the saved trip, so a
  // phone with no signal is still that person). A line queued earlier under
  // another name is held, never sent: the backend would write it as this
  // link's person (heldBack, wave C2 fix round 1).
  function takeIdentity(data) {
    const personal = !!data && data.personal === true && typeof data.me === "string" && data.me !== "";
    state.personal = personal;
    if (personal && myName !== data.me) {
      myName = data.me;
      setItem("mat.me", myName);
    }
  }

  // Our own write moved the backend on by exactly one: keep rev in step so
  // checkRev does not reload for it. Anything else leaves rev for checkRev.
  // That is also a check: nobody else wrote in between (#146).
  function stepRev(rev) {
    if (typeof rev === "number" && typeof state.rev === "number" && rev === state.rev + 1) {
      state.rev = rev;
      state.checkedAt = now();
    }
  }

  // Runs fn after everything already queued for this item; at once (in the
  // same tick) when nothing is.
  function enqueue(key, fn) {
    const prev = chains.get(key);
    const run = prev ? prev.then(fn) : (async () => fn())();
    const tail = run.catch(() => {});
    chains.set(key, tail);
    tail.then(() => {
      if (chains.get(key) === tail) chains.delete(key);
    });
    return run;
  }

  const chainKey = (kind, id) => kind + ":" + id;

  function removeOp(op) {
    ops = ops.filter((o) => o !== op);
  }

  function putBase(kind, item) {
    if (!base) return;
    const list = Array.isArray(base[LIST[kind]]) ? base[LIST[kind]].slice() : [];
    const i = list.findIndex((x) => keyOf(kind, x) === keyOf(kind, item));
    if (i >= 0) list[i] = item;
    else list.push(item);
    base = { ...base, [LIST[kind]]: list };
  }

  // A write's confirmed result: into base now, and kept so that a load sent
  // before it settled cannot wipe it.
  function confirm(kind, item) {
    writeSeq += 1;
    settled.push({ seq: writeSeq, kind, item: copy(item) });
    putBase(kind, copy(item));
  }

  // ---- reading ----

  // Proof of contact: send anything that is waiting, and finish undos of
  // unconfirmed writes against what was just loaded.
  function afterContact() {
    const waiting = resolving.length > 0 || ops.some((op) => isLiveAdd(op) && op.status === "queued");
    if (waiting) track(flush());
    for (const op of unsureUndos.splice(0)) track(enqueue(chainKey(op.kind, op.id), () => undoUnsure(op, false)));
  }

  function reloadOnContact() {
    if (contactReload) return;
    contactReload = track(refresh().finally(() => {
      contactReload = null;
    }));
  }

  // ---- this phone's ready answer (issue 96) ----

  // How long a changed answer must hold before a load of its own tells the backend.
  const READY_HOLD_MS = 30000;
  let loadsRunning = 0;
  let readyHeld = { answer: null, since: 0, attempts: 0 };
  let readyLoad = null;
  // What the backend last took in this visit (review M2): a phone whose storage
  // refuses mat.readySaid still never says the same answer twice.
  let readySaidHere = null;
  const saidAlready = (a) => readySaidHere === a || getItem("mat.readySaid") === (a ? "1" : "0");

  function readyNow() {
    try {
      const a = getReady();
      return a === true || a === false ? a : null;
    } catch {
      return null;
    }
  }
  // What a load sends: the answer when there is one, nothing otherwise.
  function readyArgs() {
    if (state.viewer) return {}; // a look-only link says nothing about this phone (issue 103)
    const a = readyNow();
    return a === null ? {} : { ready: a };
  }

  // Loads are rare on a quiet trip, so an answer that changed after the last
  // one would never be said. Called on every change of the answer and on the
  // app's 20-second look: once the answer (true or false) differs from what
  // the backend last took (mat.readySaid) and has held READY_HOLD_MS, one
  // ordinary load (refresh, as after a change of rev). Never two at once,
  // never beside another load, never while saving, never with no signal or
  // in the background: then it waits for the next call. Only on a person's
  // own link (nothing is kept for the shared one).
  // -> ms until the answer will have held long enough (to call again then), or null.
  function readyTick() {
    const a = readyNow();
    const t = now();
    if (a !== readyHeld.answer) readyHeld = { answer: a, since: t, attempts: 0 };
    if (a === null || wiped || state.status !== "ready" || !state.personal) return null;
    if (readyLoad || saidAlready(a)) return null;
    // After the first retry, back off to at most one dedicated load per 16 minutes.
    const delay = READY_HOLD_MS * 2 ** Math.max(0, readyHeld.attempts - 1);
    const left = readyHeld.since + delay - t;
    if (left > 0) return left;
    if (loadsRunning > 0 || !state.online || busy() || isHidden()) return null;
    // A load that does not take is tried again no sooner than READY_HOLD_MS on.
    readyHeld = { answer: a, since: t, attempts: Math.min(6, readyHeld.attempts + 1) };
    readyLoad = track(refresh().finally(() => {
      readyLoad = null;
    }));
    return null;
  }

  // A write got no reply: the next contact reloads.
  function wantReload() {
    reloadAfter = loadCount;
  }

  async function refresh() {
    const startSeq = writeSeq;
    const askedAt = now();
    const mine = ++loadCount;
    const bootAt = boots;
    const args = readyArgs();
    let r;
    loadsRunning += 1;
    try {
      r = await call("load", args);
    } catch (err) {
      if (bootAt !== boots) return false; // an earlier boot's key: not this one's to judge
      state.linkChecking = false;
      // A key with no trip yet whose load got no answer (a link pasted with no
      // signal, or the app opened again still without it): the key is kept,
      // the no-key screen says so, and the app's checks try again (issue #85).
      // Never after a refusal: call() took the trip and the key off.
      const refused = wiped || state.keyRefused || (err && err.code === "bad_key");
      if (!base && !refused && getItem("mat.key")) {
        state.status = "nokey";
        state.linkKept = true;
        state.linkFault = faultOf(err);
      } else if (state.status !== "nokey") state.status = base ? "ready" : "error";
      changed();
      return false;
    }
    finally {
      loadsRunning -= 1;
    }
    if (bootAt !== boots) return false; // an earlier boot's key: its trip is not opened
    // The backend has this phone's answer now (issue 96), unless it says it
    // could not keep it (readyKept false: a busy lock; review M1), and then it
    // is said again once it has held another 30 s. An older backend says
    // nothing either way: taken as kept, so it is never asked again and again.
    if ((args.ready === true || args.ready === false) && !(r && r.data && r.data.readyKept === false)) {
      if (readyHeld.answer === args.ready) readyHeld.attempts = 0;
      readySaidHere = args.ready;
      setItem("mat.readySaid", args.ready ? "1" : "0");
    }
    state.linkChecking = false;
    if (reloadAfter !== null && mine > reloadAfter) reloadAfter = null;
    if (mine < appliedLoad) return true; // a newer load already landed
    appliedLoad = mine;
    const data = copy(r.data);
    base = data;
    takeIdentity(data);
    for (const s of settled) if (s.seq > startSeq) putBase(s.kind, copy(s.item));
    settled = settled.filter((s) => s.seq > startSeq);
    state.rev = r.rev;
    state.loadedAt = now();
    state.checkedAt = state.loadedAt;
    state.status = "ready";
    state.linkKept = false;
    state.linkFault = null;
    movedRun = null; // what waits may go on this load
    lookedAtStamps(askedAt);
    nameOthers(askedAt);
    saveCache();
    changed();
    afterContact();
    wakeLoadWaiters(mine);
    if (typeof afterLoad === "function") {
      try {
        afterLoad();
      } catch {
        // the hook's own trouble
      }
    }
    return true;
  }

  // Resolves once a load started after `after` loads has been applied.
  function nextLoad(after) {
    return new Promise((resolve) => loadWaiters.push({ after, resolve }));
  }

  function wakeLoadWaiters(upTo) {
    const due = loadWaiters.filter((w) => w.after < upTo);
    loadWaiters = loadWaiters.filter((w) => w.after >= upTo);
    for (const w of due) w.resolve();
  }

  let checksRunning = 0;
  async function checkRev() {
    checksRunning += 1;
    try {
      await askRev();
    } finally {
      checksRunning -= 1;
    }
  }
  async function askRev() {
    // Storage can recover even while the backend is still unreachable.
    if (state.queueStorageFailed && durableStorage && state.status === "ready") saveQueue();
    // So can the offline copy (issue #126): saved now, the views are told.
    if (state.cacheStorageFailed && state.status === "ready" && retryCache()) emit();
    let r;
    const retry = retryFirst;
    retryFirst = false;
    const askedAt = now();
    try {
      if (retry) {
        try {
          r = await call("rev", {}, undefined, { quiet: true });
        } catch (err) {
          if (!(err && err.code === "network")) throw err;
          await wait(RETURN_RETRY_MS);
          r = await call("rev", {});
        }
      } else {
        r = await call("rev", {});
      }
    } catch (err) {
      // Still no answer, or the sheet answering badly. A late error is an
      // earlier boot's key being refused: it says nothing about this one.
      if (state.linkKept && !(err && err.late)) state.linkFault = faultOf(err);
      changed();
      return;
    }
    if (r.rev !== state.rev || reloadAfter !== null) {
      // What waits goes now, not after the load: it can hang where this
      // answered. A stamp still waits for it, until its time is over.
      const load = movedLoad();
      moved();
      if (state.status === "ready" && somethingWaits()) track(flush());
      await load;
      return;
    }
    // Nothing new: the trip here is the latest, as of now (#146). Not saved
    // with the trip on every check: a cold start shows the last saved time.
    state.checkedAt = now();
    lookedAtStamps(askedAt);
    changed();
    afterContact();
  }

  const somethingWaits = () => resolving.length > 0 || ops.some((op) => isLiveAdd(op) && op.status === "queued");

  // The load after a check that said the trip has moved. One at a time: a
  // stamp's look, the app's own check and the opening share it. Resolves
  // whether it answered.
  let movedRun = null;
  function movedLoad() {
    if (movedRun) return movedRun;
    const waiting = ops.filter((o) => o.known && isLiveAdd(o) && !o.inFlight);
    const run = (async () => {
      let ok = false;
      try {
        ok = await refresh();
      } finally {
        if (movedRun === run) movedRun = null;
      }
      if (!ok && !wiped && waiting.length) {
        for (const op of waiting) op.waited = true;
        changed();
      }
      return ok;
    })();
    movedRun = run;
    return run;
  }

  // A check has just said the trip has moved: noted with every stamp that
  // waits, the first time (op.movedAt, kept in mat.queue: a reload, a closed
  // app or a hidden page changes nothing). op.due: STAMP_WAIT_MS have passed
  // since, so it goes at this answer. A clock set back since starts the time
  // again, once. The first such answer of an opening starts the load's few
  // seconds (STAMP_GRACE_MS) for a stamp whose time is over by their end; the
  // opening is counted with the stamp there and then, as it may end unsaid.
  function moved() {
    const t = now();
    const first = graceUntil === null;
    if (first || graceUntil - t > STAMP_GRACE_MS) graceUntil = t + STAMP_GRACE_MS;
    let left = Infinity;
    let noted = false;
    for (const op of ops) {
      if (!op.known || !isLiveAdd(op) || op.inFlight || heldBack(op)) continue;
      delete op.lookedAt; // that look is out of date
      if (!(op.movedAt <= t)) {
        op.movedAt = t;
        noted = true;
      }
      let goesAt = op.movedAt + STAMP_WAIT_MS;
      if (first) op.graced = false;
      if (first && goesAt < graceUntil && (op.graces || 0) < STAMP_GRACES) {
        op.graced = noted = true;
        op.graces = (op.graces || 0) + 1;
      }
      if (op.graced) goesAt = Math.max(goesAt, graceUntil);
      op.due = t >= goesAt;
      if (op.due) op.again = op.status === "queued";
      else left = Math.min(left, goesAt - t);
    }
    if (noted) saveQueue();
    if (left === Infinity) return;
    stopDue();
    dueCancel = later(() => {
      dueCancel = null;
      if (!isHidden() && state.hasNetwork) track(askForStamps());
    }, left);
  }
  let graceUntil = null; // null: no such answer yet in this opening
  function opening() {
    graceUntil = null;
    for (const op of ops) op.due = false;
  }
  let dueCancel = null;
  function stopDue() {
    if (dueCancel) dueCancel();
    dueCancel = null;
  }

  // A check for the stamps alone, with no load behind it: when their time is
  // over (moved), and when the app opens with one waiting, beside its load.
  async function askForStamps() {
    if (wiped || state.status !== "ready" || !ops.some((op) => op.known && isLiveAdd(op))) return;
    const askedAt = now();
    let r;
    try {
      r = await call("rev", {});
    } catch {
      return; // the usual tries go on
    }
    if (r.rev === state.rev && reloadAfter === null) {
      state.checkedAt = askedAt;
      lookedAtStamps(askedAt);
    } else moved();
    changed();
    if (somethingWaits()) track(flush());
  }

  // After the backend refused an undo as stale or gone: say so and show what
  // the backend has now.
  async function showBackendAfterRefusedUndo(err) {
    state.notice = (err && err.message) || STALE;
    changed();
    await refresh();
    if (historyLoaded) await loadHistory();
  }

  function restoreQueue() {
    const queue = memoryQueue || getJson("mat.queue");
    if (!Array.isArray(queue)) return;
    const taken = takenMap();
    for (const q of queue) {
      if (!q || typeof q !== "object") continue;
      // Read here, so this copy's (see queueKeys): a later write keeps it while
      // it is waiting here and takes it out once it is sent or taken back.
      const k = entryKey(q);
      if (k !== null) queueKeys.add(k);
      // A line another tab took back is not restored (#111); the write that follows takes it out.
      if (k !== null && q.undo !== true && taken.has(k)) continue;
      if (q.undo === true) {
        const kind = q.kind;
        // A press carries { def, at, seed }; the press is found by its definition and who made it.
        const who = typeof q.actor === "string" ? q.actor : myName;
        const item = q.args && typeof q.args === "object" ? (kind === "stamp" ? (typeof q.args.def === "string" && who ? { id: q.args.def + "|" + who } : null) : q.args[kind]) : null;
        if (!ADD_API[kind] || !item || typeof item.id !== "string") continue;
        if (resolving.some((o) => o.kind === kind && o.id === item.id)) continue;
        const op = {
          token: newId(), kind, id: item.id, action: kind === "expense" || kind === "ticket" ? "add" : "stamp", api: ADD_API[kind],
          args: copy(q.args), before: null, after: copy(item), view: () => null,
          status: "queued", undone: true, inFlight: false, lost: true,
          logId: typeof q.logId === "number" ? q.logId : null,
          actor: typeof q.actor === "string" ? q.actor : null,
        };
        startResolving(op);
        continue;
      }
      if (q.stamp && typeof q.stamp === "object" && typeof q.stamp.def === "string" && typeof q.stamp.at === "string") {
        const who = typeof q.who === "string" ? q.who : myName;
        if (!who || ops.some((o) => o.kind === "stamp" && o.id === q.stamp.def + "|" + who)) continue;
        const op = pressOp({ def: q.stamp.def, at: q.stamp.at, seed: q.stamp.seed, here: q.stamp.here === true }, who);
        op.status = "queued";
        op.lost = q.sent !== false;
        writes.set(op.token, op);
        ops.push(op);
        continue;
      }
      if (q.ticket && typeof q.ticket === "object" && typeof q.ticket.id === "string") {
        if (ops.some((o) => o.kind === "ticket" && o.id === q.ticket.id)) continue;
        const op = ticketOp(q.ticket, { by: typeof q.by === "string" ? q.by : myName, at: typeof q.at === "string" ? q.at : undefined, size: q.size });
        op.status = "queued";
        op.lost = q.sent !== false;
        // Whether its picture reached a lasting keep (kept: false = memory only, gone after a close).
        // An entry from before this was noted (no kept at all) is read as kept: it waits for an
        // unreadable keep rather than being called lost, since the picture may well be in it.
        op.kept = q.kept !== false;
        writes.set(op.token, op);
        ops.push(op);
        continue;
      }
      if (q.payment && typeof q.payment === "object" && typeof q.payment.id === "string") {
        if (ops.some((o) => o.kind === "payment" && o.id === q.payment.id)) continue;
        const op = stampOp(q.payment, {
          stampedBy: typeof q.stampedBy === "string" ? q.stampedBy : myName,
          stampedAt: typeof q.stampedAt === "string" ? q.stampedAt : undefined,
        });
        // Closed or reloaded before it was saved: still looked at first (#164).
        if (Array.isArray(q.known)) op.known = q.known.filter((id) => typeof id === "string");
        if (Number.isFinite(q.movedAt)) op.movedAt = q.movedAt; // its time runs on (moved)
        if (Number.isFinite(q.triedAt)) op.triedAt = q.triedAt;
        if (Number.isInteger(q.graces) && q.graces > 0) op.graces = q.graces;
        op.waited = true;
        op.status = "queued";
        op.lost = q.sent !== false;
        writes.set(op.token, op);
        ops.push(op);
        continue;
      }
      if (!q.expense || typeof q.expense.id !== "string") continue;
      if (ops.some((o) => o.kind === "expense" && o.id === q.expense.id)) continue;
      const op = addOp(q.expense, {
        addedBy: typeof q.addedBy === "string" ? q.addedBy : myName,
        addedAt: typeof q.addedAt === "string" ? q.addedAt : undefined,
        rate: typeof q.rate === "number" ? q.rate : undefined,
      });
      op.status = q.failed ? "failed" : "queued";
      op.lost = q.sent !== false;
      writes.set(op.token, op);
      ops.push(op);
    }
  }

  // ---- who wrote a line (wave C2 fix round 1, I1/I2) ----

  // The person of the key this phone works under, once a load or the saved
  // trip says it is a person's own key; null otherwise (the shared key, or
  // nothing loaded yet).
  function keyPerson() {
    return state.personal && typeof myName === "string" && myName !== "" ? myName : null;
  }

  // Who wrote a line: the name it was written under (an entry restored from
  // mat.queue with none counts as the saved trip's person, restoreQueue).
  function authorOf(op) {
    const a = op.kind === "expense" ? op.after && op.after.addedBy : op.kind === "payment" ? op.after && op.after.stampedBy : op.kind === "stamp" ? op.after && op.after.who : op.kind === "ticket" ? op.after && op.after.by : null;
    return typeof a === "string" && a !== "" ? a : typeof op.actor === "string" && op.actor !== "" ? op.actor : null;
  }

  // A line (or the undo of one) written by someone other than the key's
  // person is never sent: the backend would write it as the key's person.
  // It stays on the phone (mat.queue) until that person's own link is opened
  // here again, or Forget this phone drops it.
  function heldBack(op) {
    const p = keyPerson();
    return p !== null && authorOf(op) !== p;
  }

  function heldOps() {
    return ops.filter((op) => isLiveAdd(op) && heldBack(op)).concat(resolving.filter(heldBack));
  }

  // { n, who } when lines are held, else null (who: the one author, or null for several or none known).
  function heldNow() {
    const list = heldOps();
    if (!list.length) return null;
    const names = [...new Set(list.map(authorOf))];
    return { n: list.length, who: names.length === 1 ? names[0] : null };
  }

  // candidate: a key that came in the address while another key is stored
  // (fix round 1, C1). It is tried once, for this visit only, and kept only
  // when the backend takes it AND it is a person's own key (wave C2, F-7: a
  // key that is not, the release check's or a shared one, never replaces the
  // stored key). Refused, it is dropped and the phone carries on with its
  // own key: only a refusal of the stored key takes the trip off. Not
  // checked (no signal, a server error): dropped, nothing stored, and the
  // phone says so (F-8). Another person's own key opens at once; any unsent
  // lines of someone else's stay on the phone, held (heldBack). Except on the
  // owner's phone (issue 92: the trip's first person on their own link, who
  // has the friends' links in their messages): there another person's key is
  // not taken, so a tap on a link just sent never signs the owner out. Two
  // ways on: a phone that holds unsent lines by that person (it was theirs,
  // or lent to them) takes it, so they go out; the owner's own link is always
  // taken, so the owner can come back the same way.
  // The load only looks (peek: the backend does not note it as that person's
  // first open); the load after a key is taken does.

  // Why the candidate's key must not replace the stored one, as the sentence
  // to say, or null to take it. Who the owner is
  // comes from the candidate's own load (its People, newest). Whose key is
  // stored: the trip on this phone; with none (nothing saved, or a saved plan
  // that did not answer) the stored key is asked, once, so that a phone with
  // no trip yet never loses the owner's key.
  async function ownersPhone(data) {
    const first = Array.isArray(data.people) && data.people[0] ? data.people[0].name : null;
    if (typeof first !== "string" || first === "" || typeof data.me !== "string" || data.me === first) return null;
    const stays = "That is " + data.me + "’s link. This phone stays on yours. To change it: Settings → Sign out.";
    if (base) return keyPerson() === first ? stays : null;
    try {
      const mine = await api("load", { peek: true }, { key: heldKey });
      return mine && mine.data && mine.data.personal === true && mine.data.me === first ? stays : null;
    } catch (err) {
      // Refused: the stored key opens nothing any more, there is nothing to keep it for.
      const code = err && err.code;
      return code === "bad_key" ? null : code === "network" ? ADDRESS_KEY_UNCHECKED_SIGNAL : ADDRESS_KEY_UNCHECKED;
    }
  }
  // This phone holds an unsent line, picture or undo by this person.
  const holdsLinesBy = (who) => ops.filter(isLiveAdd).concat(resolving).some((op) => authorOf(op) === who);

  async function tryCandidate(candidate) {
    const bootAt = boots;
    let r;
    try {
      r = await api("load", { peek: true }, { key: candidate });
    } catch (err) {
      if (bootAt !== boots || wiped) return; // a link pasted since: this address key is not tried any more
      const code = err && err.code;
      state.notice = code === "bad_key" ? ADDRESS_KEY_REFUSED : code === "network" ? ADDRESS_KEY_UNCHECKED_SIGNAL : ADDRESS_KEY_UNCHECKED;
      return;
    }
    // A look-only link (issue 103) never replaces a phone's own link: the owner testing it
    // stays himself. Only a phone already on a look-only link takes it (its replacement).
    const looks = !!(r && r.data && r.data.viewer === true);
    if (looks && !state.viewer) {
      if (bootAt === boots && !wiped) state.notice = ADDRESS_KEY_LOOK_ONLY;
      return;
    }
    const personal = !!(r && r.data && r.data.personal === true);
    if (!(personal || looks) || wiped) return;
    // A link pasted since this boot began replaced the key: the address key
    // never overwrites it, and its trip is not opened (round 3 review, I1).
    if (bootAt !== boots) return;
    if (!holdsLinesBy(r.data.me)) {
      const why = await ownersPhone(r.data);
      if (bootAt !== boots || wiped) return;
      if (why !== null) {
        state.notice = why;
        return;
      }
    }
    const before = myName;
    // Who this is, before the key is stored (re-review m2): never a moment
    // with the new key and the old person (whose lines would then go out).
    takeIdentity(r.data);
    setItem("mat.key", candidate);
    heldKey = candidate; // this tab now holds the new key (wave A re-review R1)
    // The new key opened the trip: a refusal doubted under the old one is over.
    endDoubt();
    // A new link: what the backend last took from this phone was said under the old one.
    removeItem("mat.readySaid");
    readySaidHere = null;
    readyHeld = { answer: null, since: 0, attempts: 0 };
    // Fix round 2: the reply it already has is the phone's trip at once, so
    // the saved trip says who this is even if the next load fails (else the
    // old shared link could replace the key again from a stale saved trip).
    if (isData(r.data)) {
      // Another person's link: the previous person's saved plan goes from
      // both places first, so a save that fails never leaves it to open with
      // no signal as theirs (review M4).
      if (before !== myName) {
        removeItem("mat.cache");
        removeItem(PLAN_IN);
        if (planKeep) toPlanKeep({ drop: true, upTo: Infinity });
      }
      base = copy(r.data);
      takeIdentity(base);
      state.rev = r.rev;
      state.loadedAt = now();
      state.checkedAt = state.loadedAt;
      state.status = "ready";
      state.linkChecking = false;
      saveCache();
    }
    changed();
  }

  async function boot({ candidate = null } = {}) {
    const mine = ++boots;
    heldSaid = null;
    state.keyRefused = false;
    state.linkKept = false;
    state.linkFault = null;
    state.linkChecking = false;
    wiped = false;
    signedOutThere = false;
    state.cleared = null;
    const key = getItem("mat.key");
    heldKey = key || null;
    keyDoubtAt = null; // a doubt from before a reload is in mat.keyDoubt (doubtStart)
    doubtKept = false;
    movedRun = null; // an earlier key's load is not this one's
    stopDue();
    opening();
    myName = getItem("mat.me");
    state.told = key ? savedTold() : [];
    const seen = Number(getItem("mat.seen"));
    state.seenAt = getItem("mat.seen") !== null && isFinite(seen) ? seen : null;
    if (!key) {
      state.status = "nokey";
      changed();
      return;
    }
    if (planKeep) planKeep.restart();
    let cache = getJson("mat.cache");
    // Nothing saved here and no save tried (no mark, no mat.cache, no
    // failed-save mark): a plan database left behind (a tab that wrote after
    // a Forget elsewhere, review M3) is deleted.
    if (planKeep && getItem(PLAN_IN) === null && cache === null && getItem(STALE_KEY) === null) {
      planKeep.wipe();
      planKeep.restart();
    }
    // The newest plan is in IndexedDB (#133): read from there, within the
    // keep's time limit. No answer: as before, the older copy (said to be
    // older) or none.
    const mark = planKeep ? planMark() : null;
    let unread = null; // the revision of a plan IndexedDB holds but did not give
    if (mark) {
      let text = null;
      try {
        text = await planKeep.get();
      } catch {
        text = null;
      }
      if (mine !== boots || wiped) return;
      let kept = null;
      try {
        kept = text === null ? null : JSON.parse(text);
      } catch {
        kept = null;
      }
      if (kept && typeof kept === "object" && isData(kept.data)) {
        cache = kept;
        // Older than the mark says (a write that landed late, review M1): opened, and said to be older.
        if (typeof mark.rev === "number" && !(typeof kept.rev === "number" && kept.rev >= mark.rev)) unread = mark.rev;
      } else unread = typeof mark.rev === "number" ? mark.rev : Infinity;
    }
    state.cacheStorageFailed = false;
    if (cache && typeof cache === "object" && isData(cache.data)) {
      base = cache.data;
      state.rev = typeof cache.rev === "number" ? cache.rev : null;
      state.loadedAt = typeof cache.loadedAt === "number" ? cache.loadedAt : null;
      // A copy saved before #146 has no checkedAt: the load's own time.
      state.checkedAt = typeof cache.checkedAt === "number" && state.loadedAt !== null && cache.checkedAt >= state.loadedAt ? cache.checkedAt : state.loadedAt;
      state.status = "ready";
      // A newer plan failed to save before this phone was closed (review I1):
      // the copy it opens with is older, and says so, with no signal too.
      state.cacheStorageFailed = !newEnough(state.rev) || (unread !== null && !(typeof state.rev === "number" && state.rev >= unread));
    }
    // Who you are, from the saved trip, until the load says again.
    if (base) takeIdentity(base);
    // No trip on this phone yet: the no-key screen says the link is being
    // checked until the load answers (issue #85).
    else {
      state.status = "nokey";
      state.linkChecking = true;
    }
    // Whatever painting the cache does, the load still goes out.
    try {
      restoreQueue();
      changed();
    } catch {
      // a broken cache or queue: the load below replaces it
    }
    if (typeof candidate === "string" && candidate !== "" && candidate !== key) await tryCandidate(candidate);
    if (mine !== boots) return; // a later boot (a link pasted meanwhile) carries on from here
    const load = movedLoad();
    if (ops.some((op) => op.known)) track(askForStamps());
    if (await load) await flush();
  }

  // ---- writes ----

  // op: { token, kind, id, action, api, args, before, after, view, status,
  //       undone, logId, inFlight, lost, resolving, uop }
  function addOp(expense, { addedBy, addedAt, rate } = {}) {
    const after = {
      ...copy(expense),
      rate: rate !== undefined ? rate : base ? base.rateToday : state.rateToday,
      addedBy: addedBy || null,
      addedAt: addedAt || new Date(now()).toISOString(),
      deleted: false,
    };
    return {
      token: newId(), kind: "expense", id: expense.id, action: "add", api: "addExpense",
      args: { expense: copy(expense) }, before: null, after,
      view: (cur) => ({ ...(cur || {}), ...after }),
      status: "sending", undone: false, logId: null, inFlight: false, lost: false,
      actor: after.addedBy,
    };
  }

  function begin(op) {
    writes.set(op.token, op);
    ops.push(op);
    // A write its caller waits on (op.quiet) is shown on the bar once saved.
    if (op.quiet) op.outcome = new Promise((resolve) => { op.finish = resolve; });
    else if (!op.silent) showChange(op, op.after);
    if (isAdd(op)) {
      retryStep = 0; // something new to send: tried again soon, whatever waited before it
      stopRetry();
    }
    if (QUEUED_API.includes(op.api) && !state.online) {
      // Known to be without signal: keep it on the phone (so it provably never
      // left) and check for signal; the next contact sends it.
      op.status = "queued";
      settleTicket(op, { saved: false, reason: "queued" });
      saveQueue();
      changed();
      track(checkRev());
      return op.token;
    }
    if (isAdd(op)) saveQueue();
    changed();
    send(op);
    return op.token;
  }

  // This phone's own money lines made after a stamp (or any payment not saved
  // yet: version 99 kept no op.known) go after it: an expense
  // that lowers what is owed, sent first, would have the backend refuse the
  // stamp. The line waits until the stamp is in, withdrawn, refused or undone,
  // or has had no answer for STAMP_WAIT_MS since its first send (op.over). Lines
  // made before the stamp, and all that is not money, never wait for it.
  const isMoneyAdd = (op) => isAdd(op) && (op.kind === "expense" || op.kind === "payment");
  function stampAhead(op) {
    for (const o of ops) {
      if (o === op) return false;
      if (o.kind === "payment" && isLiveAdd(o) && !o.over && !heldBack(o)) return true;
    }
    return false;
  }
  // The lines that waited for a stamp and need not any more: true when there
  // are some. Each is told once; after that it waits like any other line.
  function freeLines() {
    const free = ops.filter((op) => op.behind && op.status === "queued" && isLiveAdd(op) && !heldBack(op) && !stampAhead(op));
    for (const op of free) {
      op.behind = false;
      op.again = true;
    }
    return free.length > 0;
  }

  function send(op) {
    return enqueue(chainKey(op.kind, op.id), () => runWrite(op));
  }

  async function runWrite(op) {
    // An undone add is only ever sent by finishUndo.
    if (op.undone && isAdd(op)) return;
    // Another person's line is never sent under this key (fix round 1): it stays waiting.
    if (isAdd(op) && heldBack(op)) {
      op.status = "queued";
      settleTicket(op, { saved: false, reason: "queued" });
      changed();
      return;
    }
    // A money line made after a stamp that is not in yet waits for it (stampAhead).
    op.behind = op.again = false;
    if (isMoneyAdd(op) && stampAhead(op)) {
      op.behind = true;
      op.status = "queued";
      saveQueue();
      changed();
      return;
    }
    // A queued picture's data comes back from the keep; lost there, it is dropped and said.
    // One whose request may have landed is asked about without its data
    // (fix round 1, I5): the backend answers the first add, or that it never had it.
    op.keepWait = false;
    const filled = op.kind === "ticket" && isAdd(op) ? await fillTicket(op) : true;
    // Taken back (here, or in another tab: dropTakenBack) while the picture was being read: never sent (#111 review I2).
    if (isAdd(op) && (op.undone || !ops.includes(op))) {
      settleTicket(op, { saved: false, reason: "undone" });
      return;
    }
    // The keep could not be read, and the picture had reached a lasting keep:
    // it is in there, so it is not lost. It stays waiting (the next contact
    // tries again), and is never sent without its data on a guess. One that
    // never reached a lasting keep (memory only) cannot be in it: as missing.
    if (filled === "unsure" && op.kept) {
      op.keepWait = true;
      op.status = "queued";
      settleTicket(op, { saved: false, reason: "queued" });
      changed();
      return;
    }
    if ((!filled || filled === "unsure") && !op.lost) {
      removeOp(op);
      state.notice = TICKET_LOST;
      settleTicket(op, { saved: false, reason: "lost" });
      saveQueue();
      changed();
      return;
    }
    op.status = "sending";
    if (op.known && !(await lookFirst(op))) return;
    if (op.kind === "payment" && isAdd(op) && !(op.triedAt <= now())) op.triedAt = now(); // its first send, not when its wait began
    op.inFlight = true;
    if (isAdd(op)) saveQueue();
    try {
      const r = await call(op.api, op.args, isAdd(op) && op.actor ? { actor: op.actor } : undefined, { noWait: !!op.quiet });
      op.inFlight = false;
      const item = r.data[op.kind];
      op.logId = r.data.logId === undefined ? null : r.data.logId;
      op.status = "done";
      removeOp(op);
      confirm(op.kind, item);
      // A resent add is answered with the backend's current rev, which may
      // hold other phones' changes: never take it as this write's own step.
      if (op.lost) track(checkRev());
      else if (op.logId !== null) stepRev(r.rev);
      if (op.logId === null && !isAdd(op)) op.noop = true; // the backend already had it so
      settleTicket(op, { saved: true, item: copy(item) });
      const lc = state.lastChange;
      if (op.quiet) {
        showChange(op, item);
        op.finish({ saved: true, item: copy(item) });
      } else if (lc && lc.token === op.token) state.lastChange = { ...lc, item: copy(item) };
    } catch (err) {
      op.inFlight = false;
      if (fateUnknown(err)) op.lost = true;
      if (op.undone && isAdd(op)) {
        // finishUndo decides what still has to happen
      } else if (isAdd(op) && (noReply(err) || ((op.kind === "ticket" || op.kind === "payment") && transient(err)))) {
        // A picture or a payment that met a busy trip sheet waits too (fix round 1, I1): nothing else could send it again.
        op.status = "queued"; // the same id resent later is safe
        op.waited = true;
        // STAMP_WAIT_MS since its first send (op.triedAt), and still no answer:
        // what was made after it need not wait for it any more.
        if (op.kind === "payment") op.over = op.over || now() - op.triedAt >= STAMP_WAIT_MS;
        settleTicket(op, { saved: false, reason: "queued", busy: codeOf(err) === "busy" });
      } else if (op.api === "addTicket") {
        // Refused: gone from the screen. The sheet that sent it says why;
        // one that was waiting on the phone (the sheet long closed) is said here.
        removeOp(op);
        if (op.settled) state.notice = (err && err.message) || UNCONFIRMED;
        settleTicket(op, { saved: false, reason: "refused", message: (err && err.message) || UNCONFIRMED });
      } else if (op.api === "addExpense") {
        op.status = "failed";
      } else if (op.api === "addPayment" && !wiped && codeOf(err) !== "bad_key") {
        removeOp(op);
        refusedPayment(op, err);
      } else if (op.quiet) {
        removeOp(op);
        settleQuiet(op, err);
      } else if (op.kind === "todo" && codeOf(err) === "item_changed") {
        // The # holds another item now: nothing was saved. The list as the
        // backend has it now is fetched, so the screen shows the new item.
        removeOp(op);
        state.notice = TODO_CHANGED;
        track(refresh());
      } else {
        removeOp(op);
        state.notice = failNotice(err);
        // A stop or a todo (a tick, a claim) with no reply is asked about at
        // once, not at the next 20-second check, so one that did land (a slow
        // tick outlasting the 30-second wait) is back on screen before anyone
        // taps it again. (A reload only: the write is never resent.)
        if ((op.kind === "stop" || op.kind === "todo") && fateUnknown(err)) track(checkRev());
      }
    }
    saveQueue();
    saveCache();
    changed();
  }

  // The undo bar's line for a write (`item` as it is now).
  function showChange(op, item) {
    state.lastChange = { token: op.token, action: op.action, kind: op.kind, item: bare(copy(item)), canUndo: true };
    if (op.action === "edit") state.lastChange.before = bare(op.before);
  }

  // A write its caller waits on did not go through: the caller is told how
  // (op.finish) and says it itself, so no notice. With no reply, the caller
  // hears at once that it is unsure (op.onUnsure), and the outcome follows
  // the first load after it: saved when the backend has it, else not landed.
  function settleQuiet(op, err) {
    if (neverSent(err)) {
      op.finish({ saved: false, reason: "notSent" });
      return;
    }
    if (!noReply(err)) {
      op.finish({ saved: false, reason: "refused", message: (err && err.message) || UNCONFIRMED });
      return;
    }
    if (typeof op.onUnsure === "function") {
      try {
        op.onUnsure();
      } catch {
        // the caller's own trouble
      }
    }
    wantReload();
    nextLoad(loadCount).then(() => {
      const item = (base && Array.isArray(base[LIST[op.kind]]) ? base[LIST[op.kind]] : []).find((x) => keyOf(op.kind, x) === op.id) || null;
      const landed = !!item && (!op.before || sameAs(item, op.patch));
      if (!landed) {
        op.finish({ saved: false, reason: "notLanded" });
        return;
      }
      showChange(op, item);
      changed();
      op.finish({ saved: true, item: copy(item) });
    });
    track(checkRev());
  }

  // What a write that did not go through says. A write with no reply is
  // rolled back for now, and the next contact reloads to show the truth.
  function failNotice(err) {
    if (err && err.doubted) return KEY_DOUBTED;
    if (neverSent(err)) return NOT_SAVED;
    if (noReply(err)) {
      wantReload();
      return UNCONFIRMED;
    }
    // A stamp of a transfer stamped already (#164): said with the time on this phone's clock.
    const by = codeOf(err) === "overpaid" && err.detail ? err.detail : null;
    if (by && typeof by.by === "string" && by.by && Number.isFinite(Date.parse(by.at))) return stampedText(by.by, Date.parse(by.at), now());
    return (err && err.message) || UNCONFIRMED;
  }

  // opts.quiet: the caller waits on store.outcome(token) and tells the
  // person itself (a stop sheet); opts.onUnsure: called when no reply came.
  // opts.args: what to send, when it is not { id } (or { id, patch } for an edit).
  // opts.extra: what the backend is known to add to this change, shown with it
  // but not sent (a yen line with no rate takes today's rate, #119).
  function change(kind, id, action, apiAction, patch, { quiet = false, onUnsure = null, args: given = null, extra = null } = {}) {
    const before = find(kind, id);
    if (!before) return null;
    const after = { ...bare(before), ...patch, ...(extra || {}) };
    const args = given ? copy(given) : action === "edit" ? { id, patch: copy(patch) } : { id };
    return begin({
      token: newId(), kind, id, action, api: apiAction, args, patch: copy(patch),
      before: bare(before), after,
      view: (cur) => (cur ? { ...cur, ...patch, ...(extra || {}) } : null),
      status: "sending", undone: false, logId: null, inFlight: false, lost: false, actor: myName,
      quiet, onUnsure,
    });
  }

  // An edit of a line that waits for a stamp (stampAhead) and has never been
  // sent: the backend does not have it yet, so the line itself is put right,
  // here and in mat.queue, and goes as edited. null: any other line.
  function editBehind(id, patch) {
    const op = ops.find((o) => o.behind && o.id === id && isLiveAdd(o) && !o.inFlight && !o.lost);
    if (!op) return null;
    Object.assign(op.args.expense, copy(patch));
    Object.assign(op.after, copy(patch));
    if (state.lastChange && state.lastChange.token === op.token) showChange(op, op.after);
    saveQueue();
    changed();
    return op.token;
  }

  function addExpense(draft) {
    const expense = { id: newId(), ...copy(draft) };
    return begin(addOp(expense, { addedBy: myName }));
  }

  // A new stop, shown at once and sent as addStop. Not queued: with no
  // signal, or no reply, it is rolled back like an edit (see runWrite).
  // opts.id: the id to use (a retry passes the first try's, so the backend
  // keeps one stop); opts.quiet and opts.onUnsure as for change().
  function addStop(draft, { id, quiet = false, onUnsure = null } = {}) {
    const stop = { ...copy(draft), id: typeof id === "string" && id ? id : newId() };
    const after = { ...STOP_BLANK, ...copy(stop), deleted: false };
    return begin({
      token: newId(), kind: "stop", id: stop.id, action: "add", api: "addStop",
      args: { stop: copy(stop) }, before: null, after,
      view: (cur) => ({ ...(cur || {}), ...after }),
      status: "sending", undone: false, logId: null, inFlight: false, lost: false, actor: myName,
      quiet, onUnsure,
    });
  }

  // A stay's booking and note (Edit stay): only the fields given, sent as
  // saveStay with merge: true, so the backend lays them over the row as it is
  // under the lock and nothing typed in the Sheet is overwritten. Not queued:
  // like a stop's edit it needs a connection, and with no reply it is rolled back.
  function saveStay(id, patch, opts = {}) {
    return change("stay", id, "edit", "saveStay", patch, { ...opts, args: { stay: { id, ...copy(patch) }, merge: true } });
  }

  // A new stay, as addStop: shown at once, sent as saveStay { stay } (a new
  // id adds it). Bulk add's "Add the stay" only.
  function addStay(draft, { id, quiet = false, onUnsure = null } = {}) {
    const stay = { ...copy(draft), id: typeof id === "string" && id ? id : newId() };
    const after = { ...STAY_BLANK, ...copy(stay), deleted: false };
    return begin({
      token: newId(), kind: "stay", id: stay.id, action: "add", api: "saveStay",
      args: { stay: copy(stay) }, before: null, after,
      view: (cur) => ({ ...(cur || {}), ...after }),
      status: "sending", undone: false, logId: null, inFlight: false, lost: false, actor: myName,
      quiet, onUnsure,
    });
  }

  // ---- papers for the whole trip (issue #94) ----
  // As a stay's: shown at once, sent with no queue (with no signal, or no
  // reply, rolled back like a stop's edit). addPaper sends { paper } (the id
  // kept for a retry: opts.id); updatePaper { id, patch }, only the fields
  // given; removePaper { id }, its Undo on the bar, History's in History.
  function addPaper(draft, { id, quiet = false, onUnsure = null } = {}) {
    const paper = { ...copy(draft), id: typeof id === "string" && id ? id : newId() };
    const after = { ...PAPER_BLANK, ...copy(paper), addedBy: myName || "", addedAt: new Date(now()).toISOString(), deleted: false };
    return begin({
      token: newId(), kind: "paper", id: paper.id, action: "add", api: "addPaper",
      args: { paper: copy(paper) }, before: null, after,
      view: (cur) => ({ ...(cur || {}), ...after }),
      status: "sending", undone: false, logId: null, inFlight: false, lost: false, actor: myName,
      quiet, onUnsure,
    });
  }

  // How a write made with opts.quiet ended: { saved: true, item } (item as
  // the backend has it), or { saved: false, reason } with reason "refused"
  // (and the backend's message), "notSent" (it provably never left the
  // phone) or "notLanded" (no reply, and the backend does not have it).
  // With no reply it resolves only after a load, however long that takes.
  function outcome(token) {
    const op = writes.get(token);
    return op && op.outcome ? op.outcome : Promise.resolve(null);
  }

  // jpy, rate: a payment handed over in yen (#100), both or neither; cad is
  // still the amount that counts (the yen at that rate, to the cent).
  function newPayment({ from, to, cad, jpy, rate }) {
    const rnd = new Uint32Array(2);
    globalThis.crypto.getRandomValues(rnd);
    const payment = {
      id: newId(), from, to, cad,
      seed: 1 + (rnd[0] % 999999),
      rot: (rnd[1] % 201) / 10 - 13, // -13.0 to 7.0
    };
    payment.rot = Math.round(payment.rot * 10) / 10;
    if (positive(jpy) && positive(rate)) Object.assign(payment, { jpy, rate });
    return payment;
  }

  function addPayment(payment) {
    return begin(stampOp(newPayment(payment), { stampedBy: myName }));
  }

  // The slip's stamp (#164): drawn, and kept in mat.queue, at once, in the
  // same tick as the tap; returns its token. The check runs behind it
  // (lookFirst): a small request, and a load only when the trip has moved. The
  // same payment made on another phone meanwhile (stampedSince) withdraws the
  // drawn stamp, never sent, and what happened is said until it is read
  // (tell). op.known: the ids of the payments between the two this phone knew
  // of at the tap, kept in mat.queue too, so a reload or a day with no signal
  // changes nothing. With no answer it waits in the queue, unsent, for
  // STAMP_WAIT_MS at most once the backend answers at all; this phone's later
  // money lines wait behind it (stampAhead), and nothing else does.
  function stampFresh({ from, to, cad, jpy, rate }) {
    const payment = newPayment({ from, to, cad, jpy, rate });
    const op = stampOp(payment, { stampedBy: myName });
    const same = (x) => x && x.from === from && x.to === to;
    const mine = [...writes.values(), ...resolving].filter((o) => o.kind === "payment" && isAdd(o) && same(o.after));
    // Every payment of theirs this phone has seen or made, removed ones too (a
    // stamp undone a moment ago may still be on the backend).
    op.known = [...new Set(state.payments.filter(same).map((x) => x.id).concat(mine.map((o) => o.id)))];
    op.madeAt = now();
    // Its time is up: said there and then (lookLate). Drawn only; nothing is sent by it.
    later(() => {
      if (op.late || wiped || !ops.includes(op)) return;
      op.late = true;
      derive();
      emit();
    }, STAMP_LATE_MS);
    // And an earlier one of this phone's still waiting is not stopped by this one.
    for (const o of mine) if (o.known) o.known.push(payment.id);
    return begin(op);
  }

  // The payment that stops this stamp: the same one, made on another phone.
  // Between the same two people, the same way, within C$1.00 (the backend's
  // own allowance, Pure.js OVERPAY_SLACK_CENTS_), and not one this phone knew
  // of at the tap; newest first. One in yen counts as the dollars of its own
  // rate (its cad). Any other amount is another payment, and both count.
  // null: none, or this stamp is on the backend already (its reply was lost).
  const inYen = (p) => (positive(p.jpy) ? Number(p.jpy) : 0);
  const centsIn = (p) => Math.round((inYen(p) && positive(p.rate) ? p.jpy / p.rate : Number(p.cad)) * 100);
  const samePayment = (a, b) => Math.abs(centsIn(a) - centsIn(b)) <= 100;
  const newestStamp = (a, b) => String(b.stampedAt || "").localeCompare(String(a.stampedAt || ""));
  // The live payments between a payment's two people that the trip here holds.
  const pairPayments = (p) => (base && Array.isArray(base.payments) ? base.payments : []).filter((x) => !x.removed && x.id !== p.id && x.from === p.from && x.to === p.to).sort(newestStamp);
  function stampedSince(op) {
    const p = op.args.payment;
    if (base && Array.isArray(base.payments) && base.payments.some((x) => x.id === op.id)) return null;
    return pairPayments(p).find((x) => !op.known.includes(x.id) && samePayment(x, p)) || null;
  }

  // The trip as the backend had it at askedAt has just come (a load, or a
  // check that found nothing new): every stamp not saved yet is held against
  // it, and the same one made on another phone meanwhile withdraws it. Before
  // anything is drawn, so the two are never on the slip together. Never one on
  // its way at this moment (its own reply says), nor another person's line,
  // nor while the page is hidden: that one stays, unsent, until it is back.
  function lookedAtStamps(askedAt) {
    let gone = false;
    for (const op of ops.slice()) {
      if (!op.known || !isLiveAdd(op) || op.inFlight || heldBack(op)) continue;
      op.lookedAt = askedAt;
      const since = stampedSince(op);
      if (!since) {
        if (op.status === "queued") op.again = true;
        continue;
      }
      if (isHidden()) continue;
      op.undone = true;
      removeOp(op);
      markTaken(op);
      // One that got no reply may be on its way in still: taken back on the backend too, as Undo does.
      if (op.lost) startResolving(op);
      if (state.lastChange && state.lastChange.token === op.token) state.lastChange = null;
      tell({ id: op.id, kind: "same", by: since.stampedBy || since.from, at: since.stampedAt, cad: since.cad, ...(inYen(since) ? { jpy: since.jpy } : {}) });
      gone = true;
    }
    if (gone) saveQueue();
    return gone;
  }

  // Before a slip's stamp is sent: true when it may go. A look that answered
  // moments ago is enough; else a check, and only when the trip has moved a
  // load, which is not waited for here (what waits is sent when it answers).
  // One whose time is over goes at the check that answered (op.due, moved).
  // false: withdrawn or taken back meanwhile, or not ready: it waits, unsent.
  async function lookFirst(op) {
    op.again = false;
    let due = op.due === true; // goes by its time, not by a look
    op.due = false;
    const notReady = (waited = true) => {
      op.status = "queued";
      if (waited) op.waited = true;
      saveQueue();
      changed();
      return false;
    };
    const age = typeof op.lookedAt === "number" ? now() - op.lookedAt : -1;
    if (!due && !(age >= 0 && age <= STAMP_FRESH_MS)) {
      if (movedRun) return notReady(!!op.waited);
      const askedAt = now();
      let r;
      try {
        r = await call("rev", {});
      } catch {
        return op.undone || !ops.includes(op) ? false : notReady();
      }
      if (op.undone || !ops.includes(op)) return false;
      if (r.rev === state.rev && reloadAfter === null) {
        state.checkedAt = askedAt;
        if (lookedAtStamps(askedAt)) changed();
      } else {
        moved();
        if (!op.due) {
          track(movedLoad());
          return notReady(!!op.waited);
        }
        due = true;
      }
    }
    if (op.undone || !ops.includes(op)) return false;
    // A match seen while the page was hidden: withdrawn if it is back now.
    if (stampedSince(op)) {
      if (!lookedAtStamps(op.lookedAt)) return notReady();
      changed();
      return false;
    }
    if (heldBack(op)) return notReady();
    op.due = false;
    if (!due) {
      delete op.movedAt; // looked at and on its way: that wait is over
      delete op.graces;
    }
    return true;
  }

  // ---- a payment that did not go through is said until it is read ----
  // state.told: [{ id, ... }] (js/format.js toldText has the shapes), oldest
  // first; kept as mat.told, so closing the app does not lose one. The bar
  // (js/views/ubar.js) shows each until its Close (readTold). A wipe takes
  // them with the trip.
  function tell(t) {
    keepTold(savedTold().filter((x) => x.id !== t.id).concat(t));
  }
  function savedTold() {
    const saved = getJson("mat.told");
    const ok = Array.isArray(saved) ? saved.filter((x) => x && typeof x.id === "string" && typeof x.kind === "string") : [];
    return ok.concat(state.told.filter((x) => !ok.some((y) => y.id === x.id)));
  }
  function keepTold(list) {
    state.told = list;
    if (list.length) setItem("mat.told", JSON.stringify(list));
    else removeItem("mat.told");
  }
  const toldNow = () => state.told.map((t) => ({ id: t.id, text: toldText(t, state.me, now()) }));
  function readTold(id) {
    keepTold(savedTold().filter((x) => x.id !== id));
    emit();
  }

  // The backend refused a payment: it is taken back here, and said with its
  // own amount, whose payment came first and how much that was. The refusal
  // names who and when only, so the trip is loaded for the amount.
  function refusedPayment(op, err) {
    const p = op.args.payment;
    const over = codeOf(err) === "overpaid";
    const d = over && err.detail && typeof err.detail.by === "string" && Number.isFinite(Date.parse(err.detail.at)) ? err.detail : null;
    if (state.lastChange && state.lastChange.token === op.token) state.lastChange = null;
    tell({
      id: p.id, kind: "refused", from: p.from, to: p.to, cad: p.cad, ...(inYen(p) ? { jpy: p.jpy } : {}),
      others: d ? [{ by: d.by, at: d.at }] : [], ...(over ? { over: true, open: now(), known: op.known || null } : {}),
    });
    if (!over) {
      state.notice = (err && err.message) || UNCONFIRMED; // why, once; that it is not saved stays
      return;
    }
    nameOthers(-Infinity);
    track(refresh());
  }
  // askedAt: when the trip here was asked for. After the refusal (t.open), what it holds is all there is to say.
  function nameOthers(askedAt) {
    if (!state.told.some((t) => t.open)) return;
    keepTold(state.told.map((t) => {
      if (!t.open) return t;
      const at = t.others.length ? t.others[0].at : null;
      const since = pairPayments(t).filter((x) => (Array.isArray(t.known) && !t.known.includes(x.id)) || (at !== null && x.stampedAt === at));
      const out = { ...t, ...(since.length ? { others: since.map((x) => ({ by: x.stampedBy || x.from, at: x.stampedAt, cad: x.cad, ...(inYen(x) ? { jpy: x.jpy } : {}) })) } : {}) };
      if (askedAt >= t.open) {
        delete out.open;
        delete out.known;
      }
      return out;
    }));
  }

  function stampOp(payment, { stampedBy, stampedAt } = {}) {
    const after = { ...copy(payment), stampedBy: stampedBy || null, stampedAt: stampedAt || new Date(now()).toISOString(), removed: false };
    return {
      token: newId(), kind: "payment", id: payment.id, action: "stamp", api: "addPayment",
      args: { payment: copy(payment) }, before: null, after,
      view: (cur) => ({ ...(cur || {}), ...after }),
      status: "sending", undone: false, logId: null, inFlight: false, lost: false, actor: after.stampedBy,
    };
  }

  // ---- ticket pictures ----

  // What is kept of a picture's add on the phone: everything but its data.
  function ticketMeta(t) {
    const out = { ...(t || {}) };
    delete out.data;
    return out;
  }

  // A picture to add: shown at once (pending), sent as addTicket { ticket },
  // kept in mat.queue (without its data) until the backend has it. Silent:
  // no undo bar line per picture (the stop sheet shows each one's progress);
  // History has each one.
  function ticketOp(t, { by, at, size } = {}) {
    // On a stay (its booking): stay instead of stop, kept through mat.queue and a reload.
    const onStay = typeof t.stay === "string" && t.stay !== "";
    // On a paper (issue #94): paper instead of stop, the same way.
    const onPaper = !onStay && typeof t.paper === "string" && t.paper !== "";
    const meta = { id: t.id, stop: onStay || onPaper ? "" : t.stop, who: t.who || "", seat: t.seat || "", page: t.page, mime: t.mime, w: t.w, h: t.h };
    if (onStay) meta.stay = t.stay;
    if (onPaper) meta.paper = t.paper;
    // A booking page (version 50): marked so, through mat.queue and a reload; a stay's or a paper's never.
    if (t.role === "booking" && !onStay && !onPaper) meta.role = "booking";
    // From the planner's list (auto-add): the line it came from, so the backend never takes it twice.
    if (typeof t.from === "string" && t.from) meta.from = t.from;
    const chars = typeof t.data === "string" ? t.data.length : Number(size) || 0;
    const after = { ...meta, size: chars, chunks: Math.max(1, Math.ceil(chars / 45000)), by: by || null, at: at || new Date(now()).toISOString() };
    const op = {
      token: newId(), kind: "ticket", id: t.id, action: "add", api: "addTicket",
      args: { ticket: typeof t.data === "string" ? { ...meta, data: t.data } : meta }, before: null, after,
      view: (cur) => ({ ...(cur || {}), ...after }),
      status: "sending", undone: false, logId: null, inFlight: false, lost: false, actor: by || null, silent: true,
      settled: false, kept: false,
    };
    op.outcome = new Promise((resolve) => {
      op.finish = resolve;
    });
    return op;
  }

  // The first word on how a picture went: saved, refused, lost, or waiting on the phone. Once only.
  function settleTicket(op, out) {
    if (op.kind !== "ticket" || op.settled || typeof op.finish !== "function") return;
    op.settled = true;
    op.finish(out);
  }

  async function fillTicket(op) {
    if (typeof op.args.ticket.data === "string" && op.args.ticket.data) return true;
    let data = null;
    try {
      data = await ticketData(op.id);
    } catch {
      return "unsure";
    }
    if (typeof data !== "string" || !data) return false;
    op.args = { ticket: { ...op.args.ticket, data } };
    return true;
  }

  // t: { id?, stop or stay, who, seat, page, mime, w, h, data }. Returns the token
  // (ticketOutcome(token) says how it went); the caller keeps the picture in
  // the keep first, under t.id, so a resend after a reload can find it.
  // kept: a promise of true once the picture is in a lasting keep (the
  // caller's keep.put); noted in mat.queue, so after a close an unreadable
  // keep is waited for only when the picture can be in it.
  function addTicket(t, { kept = null } = {}) {
    const pic = { ...copy(t), id: typeof t.id === "string" && t.id ? t.id : newId() };
    const op = ticketOp(pic, { by: myName });
    const token = begin(op);
    if (kept && typeof kept.then === "function") {
      kept.then((ok) => {
        if (ok !== true || op.kept || !ops.includes(op)) return;
        op.kept = true;
        saveQueue();
      }, () => {});
    }
    return token;
  }

  // { saved: true, item } | { saved: false, reason: "queued" (waiting on the
  // phone for signal) | "refused" (with the backend's message) | "lost" }.
  function ticketOutcome(token) {
    const op = writes.get(token);
    return op && op.kind === "ticket" ? op.outcome : Promise.resolve(null);
  }

  // One picture's data, { id, mime, data }, straight from the backend (a read, never queued).
  async function fetchTicket(id) {
    if (state.viewer) return null; // issue 103: a look-only link has no ticket pictures
    const r = await call("ticket", { id });
    return r.data;
  }

  // Tickets from the planner's list (auto-add), the owner's phone only: plain
  // reads, never queued, nothing kept here (the sheet holds what they bring,
  // in memory). listTickets -> { rows, files, at, stored }; listTicketFile ->
  // { handle, name, mime, data }. Rejects as call does (a refused key takes
  // the trip off the phone as for any request).
  async function listTickets({ force = false } = {}) {
    if (state.viewer) return null; // issue 103
    const r = await call("listTickets", { force: force === true });
    return r.data;
  }
  async function listTicketFile(handle) {
    if (state.viewer) return null; // issue 103
    const r = await call("listTicketFile", { handle });
    return r.data;
  }

  // A meal's photos from Google Places, by place id: a plain read, never
  // queued, and nothing of the answer is kept here, in state or in storage.
  // -> { on, photos } as the backend answers. Rejects as call does.
  async function mealPhotos(ids) {
    if (state.viewer) return { on: false, photos: [] };
    const r = await call("mealPhoto", { ids }, { timeoutMs: 8000 });
    return r.data;
  }

  // ---- the stamp book ----

  // A press: shown at once (a stamp of mine, with the seed that wears its
  // ink), sent as pressStamp { def, at, seed }. Kept in mat.queue like a line
  // until the backend has it, resent with the same def (the backend answers a
  // second press of the same stamp with the first), and never shown on the
  // undo bar: it is lifted from History.
  // here: the phone was in the day's place as it was pressed (a yes only; no position).
  function pressOp({ def, at, seed, here }, who) {
    const after = { def, who, at, seed, gone: false };
    const args = { def, at, seed };
    if (here === true) {
      after.here = true;
      args.here = true;
    }
    return {
      token: newId(), kind: "stamp", id: def + "|" + who, action: "press", api: "pressStamp",
      args, before: null, after,
      view: (cur) => ({ ...(cur || {}), ...after }),
      status: "sending", undone: false, logId: null, inFlight: false, lost: false, actor: who, silent: true,
    };
  }

  // Returns the press's token, or null when there is nothing to press: no
  // such stamp, nobody chosen yet, one of mine already shown, or this one's
  // press still on its way (a second tap is not a second request).
  // opts.here: true when the phone is in the day's place (js/plan.js inPlace).
  function pressStamp(defId, { here = false } = {}) {
    if (!myName || !state.stampDefs.some((d) => d && d.id === defId)) return null;
    const id = defId + "|" + myName;
    if (ops.some((o) => o.kind === "stamp" && o.id === id && !o.undone)) return null;
    const held = find("stamp", id);
    if (held && !held.gone) return null;
    const rnd = new Uint32Array(1);
    globalThis.crypto.getRandomValues(rnd);
    const seed = 1 + (rnd[0] % 4294967295);
    return begin(pressOp({ def: defId, at: new Date(now()).toISOString(), seed, here: here === true }, myName));
  }

  // A press still queued more than 48 hours after the moment it was made is
  // dropped, with a line saying so: its day has closed. (One that may have
  // landed is checked against the next load.)
  function dropStalePresses() {
    const t = now();
    const stale = ops.filter((o) => o.kind === "stamp" && isLiveAdd(o) && o.status === "queued" && t - Date.parse(o.after.at) > STAMP_DROP_MS);
    if (!stale.length) return false;
    for (const op of stale) {
      removeOp(op);
      if (mayHaveLanded(op)) wantReload();
    }
    saveQueue();
    state.notice = STAMP_DROPPED;
    return true;
  }

  // Removing (or deleting) an item whose add the backend has not confirmed:
  // never a request about an item it may not have. The add is taken back,
  // as Undo does: forgotten if it provably never left, otherwise resent and
  // undone on the next contact. null when there is no such add.
  function takeBackLive(kind, id) {
    const op = ops.find((o) => o.kind === kind && o.id === id && isLiveAdd(o));
    if (!op) return null;
    op.undone = true;
    state.lastChange = { token: newId(), action: "undo", kind, item: bare(undoneView(op, bare(find(kind, id)))), canUndo: false };
    takeBack(op);
    return state.lastChange.token;
  }

  // What an item looks like once `op` is undone. The keys the change added
  // are put back too (pick gives undefined where before had none): a ticket
  // has no role key, so "Made a booking" undone shows a ticket at once (review I2).
  function undoneView(op, cur) {
    if (!op.before) return { ...(cur || op.after), [FLAG[op.kind]]: true };
    return { ...(cur || {}), ...(op.patch ? pick(op.before, op.patch) : {}), ...op.before };
  }

  // ---- undoing an add or a stamp ----

  // Remember (in mat.queue too) that this add must end up undone on the
  // backend, and show it gone meanwhile.
  function startResolving(op) {
    op.resolving = true;
    op.uop = { kind: op.kind, id: op.id, status: "sending", view: (cur) => (cur ? { ...cur, [FLAG[op.kind]]: true } : null) };
    ops.push(op.uop);
    resolving.push(op);
    saveQueue();
  }

  function stopResolving(op) {
    op.resolving = false;
    resolving = resolving.filter((o) => o !== op);
    removeOp(op.uop);
    saveQueue();
  }

  // Makes the backend agree that `op` is undone. Returns "done", "wait" (the
  // add's fate is unknown and there is no proof of signal yet) or "offline".
  async function finishUndo(op, contact) {
    if (!op.resolving) return "done";
    if (heldBack(op)) return "wait"; // the undo of another person's line goes with it, or not at all
    try {
      if (op.logId === null) {
        if (!op.lost) {
          // refused outright, never on the backend
          stopResolving(op);
          return "done";
        }
        if (!contact) return "wait";
        let r;
        // A picture's data from the keep; lost there, the backend never had more than its id.
        // Without its data, a picture that may have landed is still asked about
        // (fix round 1, I5): not_found below means it never did.
        if (op.kind === "ticket" && !(await fillTicket(op)) && !op.lost) {
          stopResolving(op);
          return "done";
        }
        try {
          r = await call(op.api, op.args, op.actor ? { actor: op.actor } : undefined); // same id: the backend returns the first one
        } catch (err) {
          if (transient(err)) return "offline";
          stopResolving(op); // refused: it is not on the backend
          return "done";
        }
        op.logId = r.data.logId === undefined ? null : r.data.logId;
        confirm(op.kind, r.data[op.kind]);
        saveQueue();
        if (op.logId === null) {
          stopResolving(op);
          return "done";
        }
      }
      let r;
      try {
        r = await call("undo", { logId: op.logId, papers: true });
      } catch (err) {
        if (transient(err)) {
          op.uop.delayed = true;
          return "offline";
        }
        stopResolving(op);
        if (refusedAsStale(err)) {
          // Already undone (an earlier undo whose reply was lost) is fine;
          // anything else is told.
          changed();
          await refresh();
          const item = find(op.kind, op.id);
          if (!(item && item[FLAG[op.kind]])) state.notice = (err && err.message) || STALE;
          if (historyLoaded) await loadHistory();
        } else {
          state.notice = UNDO_FAILED;
          await refresh();
        }
        return "done";
      }
      confirm(op.kind, r.data[op.kind]);
      stepRev(r.rev);
      stopResolving(op);
      return "done";
    } finally {
      saveCache();
      changed();
    }
  }

  // Takes an add back: forgotten when it provably never left the phone,
  // otherwise resolved as add-then-undo on the next contact.
  function takeBack(op, { mark = true } = {}) {
    removeOp(op);
    if (mark) markTaken(op);
    if (!mayHaveLanded(op)) {
      saveQueue();
      changed();
      return Promise.resolve();
    }
    startResolving(op);
    changed();
    return enqueue(chainKey(op.kind, op.id), () => finishUndo(op, false));
  }

  // A settled write whose effect on the backend this phone cannot tell from
  // its reply: no reply at all, or "nothing changed" (an earlier unconfirmed
  // write, or another phone, had already done it).
  const unsure = (op) => !isAdd(op) && op.logId === null && (op.lost || op.noop);

  function undo(token) {
    const op = writes.get(token);
    if (!op || op.undone) return Promise.resolve();
    op.undone = true;
    if (isAdd(op)) {
      state.lastChange = { token: newId(), action: "undo", kind: op.kind, item: bare(undoneView(op, bare(find(op.kind, op.id)))), canUndo: false };
      return takeBack(op);
    }
    if (!ops.includes(op) && unsure(op)) {
      // Nothing is shown as undone until the backend says what there is to undo.
      return enqueue(chainKey(op.kind, op.id), () => undoUnsure(op, true));
    }
    const shownBefore = bare(find(op.kind, op.id));
    state.lastChange = { token: newId(), action: "undo", kind: op.kind, item: bare(undoneView(op, shownBefore)), canUndo: false };
    const uop = { kind: op.kind, id: op.id, status: "sending", view: (cur) => undoneView(op, cur) };
    ops.push(uop);
    changed();
    return enqueue(chainKey(op.kind, op.id), async () => {
      if (op.logId === null) {
        removeOp(uop);
        changed();
        // The write turned out unsure: settle it against the backend.
        if (unsure(op)) return undoUnsure(op, true);
        // the write never landed: nothing to undo
        return;
      }
      try {
        const r = await call("undo", { logId: op.logId, papers: true });
        removeOp(uop);
        confirm(op.kind, r.data[op.kind]);
        stepRev(r.rev);
        saveCache();
        // An undone tick that left something in the planner says so (a new line on the bar).
        const left = op.kind === "todo" ? untickOutcome(shownBefore, r.data) : null;
        if (left) state.lastChange = { token: newId(), action: "undo", kind: "todo", item: copy(r.data.todo), canUndo: false, planner: left };
      } catch (err) {
        removeOp(uop);
        op.undone = false;
        if (refusedAsStale(err)) {
          await showBackendAfterRefusedUndo(err);
          return;
        }
        if (fateUnknown(err)) wantReload();
        state.notice = err && err.doubted ? KEY_DOUBTED : fateUnknown(err) ? UNCONFIRMED : refusedWords(err);
        await afterOverpaid(err);
      }
      changed();
    });
  }

  // An undo the backend refused with its own sentence says that sentence
  // (tickets, fix round 1, minor 12: "A stop can hold at most 8 …"). A removed
  // stamp put back that would pay too much (#177) is told as a refused new
  // stamp is (#164): who stamped it and when on this phone's clock, or what is owed now.
  // A put-back refused as an overpayment (#177) was refused because of a
  // payment this phone may not have yet (another phone's stamp): the plan is
  // fetched once, so the slip shows it at once (fix round 1).
  async function afterOverpaid(err) {
    if (codeOf(err) !== "overpaid") return;
    changed();
    await refresh();
  }

  function refusedWords(err) {
    if (codeOf(err) === "overpaid") return failNotice(err);
    return err && err.code === "bad_input" && typeof err.message === "string" && err.message ? err.message : UNDO_FAILED;
  }

  // An absent value is the empty one (a ticket has no role key: "Made a ticket" sends role "", review I6).
  const plainVal = (v) => JSON.stringify(v === undefined || v === null ? "" : typeof v === "string" ? v.trim() : v);
  const sameAs = (item, fields) => Object.keys(fields).every((k) => plainVal(item[k]) === plainVal(fields[k]));

  // Undo of an unsure write (runs on the item's chain). With `load`, first
  // loads so the screen and the decision use what the backend holds; without
  // a contact it waits for the next one (afterContact calls back with
  // load = false, just after a load).
  async function undoUnsure(op, load) {
    if (load && !(await refresh())) {
      unsureUndos.push(op);
      return;
    }
    const item = base ? (base[LIST[op.kind]] || []).find((x) => keyOf(op.kind, x) === op.id) || null : null;
    // A stop add (the only add that comes here: it is not resent like a
    // queued one) has no patch: it landed when the backend has its id, which
    // only this phone could have made.
    const isNew = !op.before;
    const landed = !!item && (isNew || sameAs(item, op.patch));
    if (isNew ? !item : item && !landed && sameAs(item, pick(op.before, op.patch))) {
      // The change is not on the backend: there is nothing to undo.
      done(item || { ...op.after, [FLAG[op.kind]]: true });
      return;
    }
    let entries;
    try {
      entries = (await call("history", { ref: op.id, papers: true })).data.entries;
    } catch (err) {
      if (transient(err)) unsureUndos.push(op);
      else failed();
      return;
    }
    const top = entries.filter((e) => e.kind === op.kind).sort((a, b) => b.id - a.id)[0];
    const ours = landed && top && top.action === op.action && top.who === op.actor && top.undoneBy === null && top.canUndo;
    if (!ours) {
      failed();
      return;
    }
    let r;
    try {
      r = await call("undo", { logId: top.id, papers: true });
    } catch (err) {
      op.undone = false;
      if (refusedAsStale(err)) {
        await showBackendAfterRefusedUndo(err);
        return;
      }
      if (fateUnknown(err)) wantReload();
      failed(codeOf(err) === "overpaid" ? refusedWords(err) : UNDO_FAILED);
      await afterOverpaid(err);
      return;
    }
    confirm(op.kind, r.data[op.kind]);
    stepRev(r.rev);
    saveCache();
    done(r.data[op.kind]);
    if (historyLoaded) await loadHistory();

    function done(shown) {
      state.lastChange = { token: newId(), action: "undo", kind: op.kind, item: copy(shown), canUndo: false };
      changed();
    }
    function failed(words = UNDO_FAILED) {
      op.undone = false;
      state.notice = words;
      changed();
    }
  }

  function pick(from, keysOf) {
    const out = {};
    for (const k of Object.keys(keysOf)) out[k] = from ? from[k] : undefined;
    return out;
  }

  function retry(id) {
    const op = ops.find((o) => o.api === "addExpense" && o.id === id && o.status === "failed" && !o.undone);
    if (!op) return Promise.resolve();
    op.status = "sending";
    saveQueue();
    changed();
    return send(op);
  }

  const unsavedAdd = (id) => ops.find((o) => isLiveQueuedAdd(o) && o.id === id);

  // Lines and stamps the backend does not have yet: `unsent` counts every
  // one still to go (sending or waiting, not refused); `waiting` those held
  // on the phone for the next contact.
  // Something is on its way to the backend, or waiting its turn: an edit, an
  // undo, a stop, a picture, a line. A reload now could drop it (only lines
  // and stamps are kept on the phone until they land).
  function busy() {
    return chains.size > 0 || flushing !== null || ops.some((o) => o.status === "sending");
  }

  // outbox().waiting: those that wait, not one on its way or only having its turn (inTurn).
  function outbox() {
    // Held lines (another person's) are not on their way: not counted.
    const live = ops.filter((o) => isLiveAdd(o) && o.status !== "failed" && !heldBack(o));
    return { unsent: live.length, waiting: live.filter((o) => (o.late || o.status === "queued") && !inTurn(o)).length };
  }

  // A line that is still pending or failed, with no way forward: take it back
  // and say "Undone." on the undo bar, as undo does. A confirmed line is left
  // alone (false).
  function discard(id) {
    const op = unsavedAdd(id);
    if (!op) return false;
    op.undone = true;
    const lc = state.lastChange;
    if (lc && lc.token === op.token) {
      state.lastChange = { token: newId(), action: "undo", kind: op.kind, item: bare(op.after), canUndo: false };
    }
    takeBack(op);
    return true;
  }

  // Sends queued lines, then finishes undos left open. One pass at a time.
  function flush() {
    if (flushing) return flushing;
    // A refusal doubted (KEY_DOUBTED): the lines wait on the phone until it is settled.
    if (doubtStart() !== null) return Promise.resolve();
    if (dropStalePresses()) changed();
    flushing = (async () => {
      let stuck = false; // a line got no answer: only the stamps still go
      for (const op of ops.slice()) {
        if (!isAdd(op) || op.status !== "queued" || (stuck && !op.known)) continue;
        dropTakenBack(); // taken back in another tab since (#111)
        if (op.undone || !ops.includes(op)) continue; // undone since the pass began
        if (heldBack(op)) continue; // another person's line: held on the phone
        await send(op);
        if (op.keepWait) continue; // its picture could not be read from the keep: the rest still go
        // A stamp not in yet, or a line that waits for it (stampAhead), stops
        // nothing else. Its own undo runs on its chain, after it, never before.
        if (op.status === "queued" && (op.behind || (op.kind === "payment" && state.online))) continue;
        if (op.status === "queued" && !op.undone) {
          if (!state.online) return; // still no signal
          stuck = true;
        }
      }
      if (stuck) return;
      for (const op of resolving.slice()) {
        if (!op.resolving) continue;
        const result = await enqueue(chainKey(op.kind, op.id), () => finishUndo(op, true));
        if (result === "offline") return;
      }
    })().finally(() => {
      flushing = null;
      // Its look came, or its stamp went, while this pass was past it: another
      // pass. Not after one that got no answer: the next contact sends it.
      freeLines();
      const again = ops.filter((op) => op.again && isLiveAdd(op) && op.status === "queued" && !heldBack(op));
      for (const op of again) op.again = false; // once: a pass that stops short of it does not start another
      if (!wiped && state.online && again.length) track(flush());
    });
    return flushing;
  }

  // ---- trying again soon ----
  // Something waits to be sent (a line, a stamp, a picture, an undo) and the
  // phone reports a connection: one check RETRY_MS[0] after the try that got
  // no answer, then after RETRY_MS[1] and [2]. Each is an ordinary check
  // (checkRev): it asks what the backend has, and only its answer sends what
  // waits (afterContact), under the same id, so a payment whose reply was lost
  // is never saved twice. After the last one the app's 20-second look goes on
  // alone. Nothing left to send ends it; the page hidden, or the phone with no
  // network, stops it, and coming back (pageShown, networkChanged) or
  // something new to send (begin) starts it from the first.
  let retryStep = 0;
  let retryCancel = null;
  let retrying = false;

  function stopRetry() {
    if (retryCancel) retryCancel();
    retryCancel = null;
  }

  function retrySoon() {
    const unsent = resolving.concat(ops.filter((o) => isLiveAdd(o) && o.status !== "failed")).filter((o) => !heldBack(o));
    if (wiped || !unsent.length) {
      retryStep = 0;
      stopRetry();
      return;
    }
    if (retryCancel || retrying || retryStep >= RETRY_MS.length) return;
    if (!unsent.some((o) => o.resolving || o.status === "queued")) return; // on its way now
    if (state.status !== "ready" || isHidden() || !state.hasNetwork || doubtStart() !== null) return;
    retryCancel = later(retryNow, RETRY_MS[retryStep]);
  }

  function retryNow() {
    retryCancel = null;
    if (wiped || isHidden() || !state.hasNetwork) return;
    // Asking already (the app's own look, or lines going out): this try waits its turn again.
    if (checksRunning > 0 || flushing || movedRun) {
      retrySoon();
      return;
    }
    retryStep += 1;
    retrying = true;
    track(checkRev().finally(() => {
      retrying = false;
      retrySoon();
    }));
  }

  // The phone's own word on its network changed (the page's online and offline
  // events): what is said of it is drawn again.
  function networkChanged() {
    retryStep = 0;
    if (!state.hasNetwork) stopRetry();
    if (!wiped) derive(); // a stamp on its way waits now (lookLate)
    emit();
    retrySoon();
  }

  async function setPerson(name, patch) {
    const before = find("person", name);
    if (!before) return false;
    const op = { kind: "person", id: name, status: "sending", view: (cur) => (cur ? { ...cur, ...patch } : null) };
    ops.push(op);
    changed();
    return enqueue(chainKey("person", name), async () => {
      let ok = false;
      try {
        const r = await call("setPerson", { name, patch: copy(patch) });
        confirm("person", r.data.person);
        if (Object.keys(patch).some((k) => before[k] !== patch[k])) stepRev(r.rev);
        saveCache();
        ok = true;
      } catch (err) {
        state.notice = failNotice(err);
      }
      removeOp(op);
      changed();
      return ok;
    });
  }

  // The caller's own connector token, for Settings to put into a link. Resolves
  // with it, or rejects with the call's error (.code "network" for no
  // signal). Kept nowhere: not in state, storage or the cache.
  async function claudeToken() {
    if (state.viewer) throw viewOnlyError(); // issue 103
    const r = await call("claudeLink", {});
    const token = r && r.data ? r.data.token : null;
    if (typeof token === "string" && token) return token;
    const err = new Error("The trip sheet sent back something unexpected.");
    err.code = "server";
    throw err;
  }

  // The friends' links, from the owner's phone (issue 92): plain calls, never
  // an op, never queued, nothing kept here or in storage. This store never
  // sees a key: only its SHA-256 (hash) and the mark of the link it replaces
  // (was). Each rejects as call does.
  async function linksList() {
    if (state.viewer) return null; // issue 103
    return (await call("links", {})).data;
  }
  async function setLink(name, hash, was) {
    return (await call("setLink", { name, hash, was })).data;
  }
  async function cancelLink(name, was) {
    return (await call("cancelLink", { name, was })).data;
  }
  // The at-home look-only links (issue 103), the same way: only the hash and the mark go out.
  async function setViewer(name, hash, was) {
    return (await call("setViewer", { name, hash, was })).data;
  }
  async function cancelViewer(name, was) {
    return (await call("cancelViewer", { name, was })).data;
  }
  // Who else gets the optional section, link by link (Settings, the owner's phone only), the same way: plain
  // calls, nothing kept. mark: which link of theirs the list showed. Each answers with the whole list.
  async function wrappedLinks() {
    if (state.viewer) return null;
    return (await call("wrappedLinks", {})).data;
  }
  async function setWrappedLink(kind, name, mark, on) {
    return (await call("wrappedLink", { kind, name, mark, on })).data;
  }

  // ---- payments from the planner sheet ----

  // Asks the backend to bring in the planner's payments (R39): a plain call,
  // never queued. On success it reloads, so the lines are on the receipt, and
  // says what came in; resolves with the counts, or null when it did not
  // go through (the notice says why).
  async function syncPayments() {
    if (state.viewer) return null; // issue 103: a look-only link asks for nothing
    let r;
    try {
      r = await call("syncPayments", {});
    } catch (err) {
      state.notice = neverSent(err) && !err.doubted ? NO_SIGNAL : failNotice(err);
      changed();
      return null;
    }
    const d = r.data;
    await refresh();
    state.notice = plannerNotice(d);
    changed();
    return { added: d.added, changed: d.changed, same: d.same, removed: d.removed, notCounted: d.notCounted, problems: d.problems, more: !!d.more, capped: !!d.capped };
  }

  // The planner's payments, asked for on their own while the app is open
  // (the owner, 2026-11-17: "needs to be updated more often"): at most once every
  // PAY_AUTO_MS on this phone, and not while the last pull by any phone (load
  // says when) is that recent; the backend holds to the same gap. Quiet: it
  // says something only when lines came in or changed. Resolves with the
  // counts, or null when it did not ask or it did not go through.
  let autoBusy = false;
  let autoAt = -Infinity;
  async function autoPayments() {
    if (state.viewer || autoBusy || state.status !== "ready" || state.plannerLinked !== true) return null;
    const t = now();
    const last = Date.parse(state.paymentsPulledAt || "");
    if (t - autoAt < PAY_AUTO_MS) return null;
    if (Number.isFinite(last) && t - last >= 0 && t - last < PAY_AUTO_MS) return null;
    autoBusy = true;
    autoAt = t;
    try {
      let r;
      try {
        r = await call("syncPayments", { auto: true });
      } catch (err) {
        // Never sent (no signal): ask again on the next look, not in 10 minutes.
        if (neverSent(err)) autoAt = -Infinity;
        return null;
      }
      const d = (r && r.data) || {};
      if (d.skipped) return null;
      // Cut short (ten at a time): carry on at the next look, not in 10 minutes.
      if (d.more) autoAt = -Infinity;
      // The list under Planner payments on You: brought up to date when it differs, without a word.
      const shown = (state.paymentProblems && state.paymentProblems.list) || [];
      const key = (l) => l.slice(0, 20).map((x) => x.id + "|" + x.row + "|" + x.message).join("\n");
      const stale = Array.isArray(d.problems) && (d.problems.length !== shown.length + ((state.paymentProblems && state.paymentProblems.more) || 0) || key(d.problems) !== key(shown));
      if (d.added || d.changed || stale) {
        await refresh();
        // Never over something already being said (a failed save matters more).
        if (!state.notice && (d.added || d.changed)) state.notice = plannerNotice(d);
        changed();
      }
      return { added: d.added, changed: d.changed, same: d.same, removed: d.removed, notCounted: d.notCounted, problems: d.problems, more: !!d.more, capped: !!d.capped };
    } finally {
      autoBusy = false;
    }
  }

  // ---- "Before we go": the planner's Book Now list ----

  // Brings the list in from the planner: a plain call, never queued. While
  // the backend says more rows remain it is asked again (force), up to
  // TODO_PULLS calls in a row. Resolves { ok: true, more, pulledAt, stored }
  // (stored: the backend answered with its stored list, read from the
  // planner at pulledAt) or { ok: false, code, message }; unless quiet, a
  // failure is said the usual way. An unfinished pull keeps the last fetched
  // time.
  async function syncTodos({ force = false, quiet = false } = {}) {
    if (state.viewer) return { ok: false, code: "bad_input", message: VIEW_ONLY }; // issue 103
    let r = null;
    let more = false;
    // What the backend answered: into base (an unfinished pull keeps the last
    // fetched time). A real pull's problems replace the ones shown, kept as
    // the backend keeps them (at most 20, and how many more); a stored answer
    // leaves them alone.
    const keep = (got) => {
      const d = (got && got.data) || {};
      if (!base || !Array.isArray(d.todos)) return;
      const pulledAt = typeof d.pulledAt === "string" && d.pulledAt ? d.pulledAt : base.todosPulledAt || "";
      base = { ...base, todos: copy(d.todos), todosPulledAt: pulledAt };
      if (!d.stored && Array.isArray(d.problems)) {
        // This fetch's time (a pull cut short keeps the old pulledAt), each message cut to 160 as the backend stores it.
        const list = copy(d.problems.slice(0, 20)).map((p) => (p && typeof p.message === "string" ? { ...p, message: cutText(p.message, 160) } : p));
        base.todoProblems = { at: (typeof d.pulledAt === "string" && d.pulledAt) || new Date(now()).toISOString(), list, more: Math.max(0, d.problems.length - 20) };
      }
      saveCache();
    };
    try {
      for (let n = 0; n < TODO_PULLS; n++) {
        r = await call("syncTodos", { force: n === 0 ? force : true });
        more = !!(r.data && r.data.more);
        if (!more) break;
      }
    } catch (err) {
      // A later call failed: what the earlier ones brought in still counts.
      if (r) keep(r);
      if (!quiet) state.notice = neverSent(err) && !err.doubted ? NO_SIGNAL : failNotice(err);
      changed();
      return { ok: false, code: codeOf(err), message: (err && err.message) || "" };
    }
    keep(r);
    changed();
    return { ok: true, more, pulledAt: state.todosPulledAt || "", stored: !!(r && r.data && r.data.stored) };
  }

  // A tick, shown at once (done, by me, now); the backend then tries to
  // write Booked into the planner. It carries the item as this phone shows
  // it (the list is drawn from the store on every change), and the backend
  // refuses it when that # holds another item by now (issue #78).
  function tickTodo(id) {
    const cur = find("todo", id);
    if (!cur) return null;
    const item = typeof cur.item === "string" ? cur.item : "";
    return change("todo", id, "tick", "tickTodo", { tickedBy: myName, tickedAt: new Date(now()).toISOString(), done: true }, { args: { id, item } });
  }

  // on: I take it (from anyone: "claim", or "takeover" from someone else);
  // off: I hand it back ("unclaim").
  function claimTodo(id, on) {
    const cur = find("todo", id);
    if (!cur) return null;
    const action = !on ? "unclaim" : cur.claimedBy && cur.claimedBy !== myName ? "takeover" : "claim";
    return change("todo", id, action, "claimTodo", { claimedBy: on ? myName : "" }, { args: { id, on: !!on } });
  }

  // ---- history ----

  let historySeq = 0; // numbers each first-page load
  // Resolves with what this load itself fetched, { entries, more, error },
  // even when a newer load has since replaced state.history (null when an
  // older page was asked for and there is none).
  async function loadHistory({ older = false } = {}) {
    if (state.viewer) return null; // issue 103: a look-only link reads no history
    const h = state.history;
    if (older && (!h.more || !h.entries.length)) return null;
    const seq = older ? historySeq : ++historySeq;
    // A first-page load starts clean: an error left by an earlier fetch is not shown over it.
    state.history = { ...h, loading: true, error: older ? h.error : null };
    emit();
    const args = older ? { before: h.entries[h.entries.length - 1].id } : {};
    let got;
    try {
      const r = await call("history", { ...args, papers: true });
      got = { entries: r.data.entries, more: !!r.data.more, error: null };
      // A first-page load started after this one has the newer say.
      if (seq !== historySeq) {
        changed();
        return got;
      }
      state.history = {
        entries: older ? h.entries.concat(r.data.entries) : r.data.entries, more: !!r.data.more,
        loading: false, error: null, firstPageError: older ? h.firstPageError : null,
      };
      historyLoaded = true;
    } catch (err) {
      got = { entries: [], more: false, error: codeOf(err) };
      if (seq !== historySeq) {
        changed();
        return got;
      }
      state.history = { ...state.history, loading: false, error: got.error, firstPageError: older ? h.firstPageError : got.error };
    }
    changed();
    return got;
  }

  async function historyFor(ref) {
    if (state.viewer) return []; // issue 103
    try {
      const r = await call("history", { ref, papers: true });
      return r.data.entries;
    } finally {
      changed();
    }
  }

  function undoEntry(logId) {
    const entry = state.history.entries.find((e) => e.id === logId);
    // A picture change belongs to its person: it waits behind their other changes.
    const key = entry ? chainKey(entry.kind === "picture" ? "person" : entry.kind, entry.ref) : "log:" + logId;
    return enqueue(key, async () => {
      const shownBefore = entry && entry.kind === "todo" ? bare(find("todo", entry.ref)) : null;
      let r;
      try {
        r = await call("undo", { logId, papers: true });
      } catch (err) {
        if (refusedAsStale(err)) {
          await showBackendAfterRefusedUndo(err);
          return false;
        }
        // No reply: it may have been undone; the next contact shows which.
        state.notice = noReply(err) ? failNotice(err) : refusedWords(err);
        changed();
        await afterOverpaid(err);
        return false;
      }
      // The kind the reply names: an expense, a payment, a stop, a stay or a
      // day; a picture's undo answers with its person (found by the second rule).
      const kind = r.data.entry && LIST[r.data.entry.kind] ? r.data.entry.kind : Object.keys(LIST).find((k) => r.data[k]);
      const item = r.data[kind];
      confirm(kind, item);
      stepRev(r.rev);
      saveCache();
      state.lastChange = { token: newId(), action: "undo", kind, item: copy(item), canUndo: false };
      // An undone tick that left something in the planner says so.
      const left = kind === "todo" ? untickOutcome(shownBefore, r.data) : null;
      if (left) state.lastChange.planner = left;
      const top = r.data.entry;
      const rest = state.history.entries.map((e) => {
        if (e.id === logId) return { ...e, undoneBy: r.data.logId, canUndo: false };
        if (e.kind === kind && e.ref === keyOf(kind, item)) return { ...e, canUndo: false };
        return e;
      });
      state.history = { ...state.history, entries: top ? [top, ...rest] : rest };
      changed();
      await loadHistory(); // the tape starts again from its first page, with whatever others did meanwhile
      return true;
    });
  }

  // ---- small settings ----

  function setMe(name) {
    // A phone on its own link is that person: no choice (security). A look-only link is nobody (issue 103).
    if (state.personal || state.viewer) return;
    myName = name;
    setItem("mat.me", name);
    changed();
  }

  // You → Forget this phone (after app.js cleared the storage, the caches
  // and the worker): the same as a refused key, keeping nothing, and the
  // no-key screen says only that the phone needs a link.
  // How many entries not sent yet this phone holds (Forget this phone says so).
  function unsentCount() {
    return ops.filter(isLiveAdd).length + resolving.length;
  }

  function forgot() {
    takeTripOff({ keep: false });
    state.keyRefused = false;
    state.cleared = null;
    state.status = "nokey";
    emit();
  }

  function markSeen() {
    state.seenAt = now();
    setItem("mat.seen", String(state.seenAt));
    emit();
  }

  function notify(text) {
    state.notice = text;
    emit();
  }

  function clearNotice() {
    state.notice = null;
    emit();
  }

  // Resolves once every write, undo, flush and probe started so far has settled.
  async function idle() {
    const live = () => [...chains.values(), flushing, ...background].filter(Boolean);
    for (;;) {
      const pending = live();
      if (!pending.length) return;
      await Promise.all(pending);
      const after = live();
      if (after.length === pending.length && after.every((p, i) => p === pending[i])) return;
    }
  }

  return {
    state,
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    boot, refresh, checkRev, flush, idle, queueChanged, storageEvent, readyTick,
    setMe, setPerson, markSeen, pageHidden, pageShown, networkChanged, forgot, unsentCount, notify, clearNotice, toldNow, readTold, claudeToken, linksList, setLink, cancelLink, setViewer, cancelViewer, wrappedLinks, setWrappedLink, syncPayments, autoPayments,
    syncTodos, tickTodo, claimTodo,
    pressStamp,
    addTicket, ticketOutcome, fetchTicket, listTickets, listTicketFile, mealPhotos,
    planDiffs: async (force = false) => (await call("planDiffs", { force })).data,
    // opts as for change(): bulk add's list mode waits on each (quiet, onUnsure).
    removeTicket: (id, opts) => takeBackLive("ticket", id) || change("ticket", id, "remove", "removeTicket", { gone: true }, opts || {}),
    // A picture on a stop marked a booking page ("booking") or a ticket (""):
    // shown at once, sent as setTicketRole, an edit with its Undo on the bar.
    // Not while the picture's own add is still waiting: the backend does not have it yet (review M1).
    setTicketRole: (id, role) => (ops.some((o) => o.kind === "ticket" && o.id === id && isLiveAdd(o)) ? null : change("ticket", id, "edit", "setTicketRole", { role: role === "booking" ? "booking" : "" }, { args: { id, role: role === "booking" ? "booking" : "" } })),
    addExpense,
    // An edit of a line with no rate gives it today's rate, whatever its
    // currency (the backend's editExpense_, #119): shown so at once when this
    // phone knows the rate.
    updateExpense: (id, patch) => {
      const unrated = state.noRate.some((x) => x.id === id) && positive(state.rateToday);
      return editBehind(id, patch) || change("expense", id, "edit", "updateExpense", patch, unrated ? { extra: { rate: state.rateToday } } : {});
    },
    deleteExpense: (id) => takeBackLive("expense", id) || change("expense", id, "delete", "deleteExpense", { deleted: true }),
    restoreExpense: (id) => change("expense", id, "restore", "restoreExpense", { deleted: false }),
    addPayment,
    stampFresh,
    removePayment: (id) => takeBackLive("payment", id) || change("payment", id, "unstamp", "removePayment", { removed: true }),
    restorePayment: (id) => change("payment", id, "restamp", "restorePayment", { removed: false }),
    addStop,
    updateStop: (id, patch, opts) => change("stop", id, "edit", "updateStop", patch, opts),
    saveStay, addStay,
    addPaper,
    updatePaper: (id, patch, opts) => change("paper", id, "edit", "updatePaper", patch, opts || {}),
    removePaper: (id, opts) => change("paper", id, "delete", "removePaper", { deleted: true }, opts || {}),
    outcome,
    deleteStop: (id, opts) => change("stop", id, "delete", "deleteStop", { deleted: true }, opts),
    restoreStop: (id) => change("stop", id, "restore", "restoreStop", { deleted: false }),
    retry, discard, unsaved: (id) => !!unsavedAdd(id), outbox, busy, undo, undoEntry, loadHistory, historyFor,
  };
}
