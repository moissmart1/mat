/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Is this phone ready for no signal (issue 84)? Pure: no DOM, no storage, no
// clock of its own. Said about THIS storage (Safari's, or the Home Screen
// app's: they are separate). Ready when all four hold:
//  1. the trip is kept here: status "ready", a number loadedAt, and mat.key
//     and mat.cache in the phone's storage, or the plan in IndexedDB when it
//     did not fit there (mat.cacheIn, issue #133) (env.kept), and the plan as shown
//     is the one saved (env.cacheFailed false: a newer one that could not be
//     saved leaves an older copy, issue #126);
//  2. pictures last here (env.lasting: IndexedDB open);
//  3. every picture still ahead is here (tickets.js aheadPictures: the stay
//     you are in, then every stop and stay from today on, everyone's; not
//     past ones, not deleted or off the plan, not this phone's own waiting
//     to be sent), by env.have(id);
//  4. the app itself opens with no signal (env.shell: a service worker
//     controls the page).
// "Only when I open one" (env.mode "open") never changes the count, only the
// reason given.
//
// phoneReady(state, nowMs, env) -> null (no line anywhere) or
//   { kind, n, total, where, toGo, mode, soon, strip, l1, jp, right, key, aria, keyAria, items, sheet }
// env = { have, lasting, mode, shell, kept, standalone, online, fetching, progress, failed, noStore, queueFailed, cacheFailed, first }
// first: this phone has never yet been ready (mat.readyOnce unset): the strip says a first pass whatever the date.
// noStore: this window has no lasting storage at all (no IndexedDB, or the
// phone's storage is a stand-in in memory): a private window. Otherwise a
// nokeep is storage that exists but did not answer (WebKit's IndexedDB hang),
// and the words say to close MAT and open it again (never, in the Home
// Screen app, to go to Safari).
// kind, first match wins: nokeep, fetching, wait, failed, missing, setup,
// ready-off, ready. soon: one and two days before, with signal, while
// pictures are missing, failed or fetching: { key }, what the sheet's key
// says ("Fetch all 12 now"); null otherwise. strip: what the strip at the top
// says (null: nothing of this), on every tab, Days too (Days has no line of
// its own): ready-off green; wait red; missing, failed or fetching with
// signal from two days before to the last day amber, with its key, but for
// "Only when I open one" (the person chose it) only while soon (one and two
// days before: the departure board said it then, #98 C moved it here);
// nokeep from two days before amber, its own words, no key (but not for
// unsent changes: the strip says that already).
// track(prev, n, fetching) -> the progress { at, of, left } or null.

import { tripNow, daysToGo } from "./plan.js";
import { aheadPictures, sameName } from "./tickets.js";
import { dayHead, offWord } from "./format.js";

const AMBER = ["nokeep", "fetching", "wait", "failed", "missing", "setup"];
export const isAmber = (kind) => AMBER.includes(kind);
// The kinds that say pictures are missing while there is signal: they carry a key.
const MISSING = ["missing", "failed", "fetching"];

const pics = (n) => (n === 1 ? "1 picture" : n + " pictures");
const tickets = (n) => (n === 1 ? "1 ticket picture" : n + " ticket pictures");
const ONLY_OPEN = "“Only when I open one”";

// No signal, and a boarding pass still to come that is in the airline's app, not in MAT (#191).
const OFF_EXT = " · plan and tickets saved here. Boarding pass: airline app";
const OFF_EXT_ARIA = ". The plan and saved tickets are on this phone. The next boarding pass is in the airline’s app, not in MAT. Details";

export const KEY_JP = "取込";

// Progress of a pass: when one starts, of = n; while it runs, at = of - n + 1
// (never above of; if n grows, of grows with it); no pass, null.
export function track(prev, n, fetching) {
  if (!fetching) return null;
  const left = Math.max(0, n | 0);
  if (!prev) return { at: left > 0 ? 1 : 0, of: left, left };
  const done = Math.max(0, prev.of - prev.left);
  const of = Math.max(prev.of, done + left);
  return { at: Math.min(of, of - left + 1), of, left };
}

// off: why the trip is not answering (offWord): "No signal", or, while the
// phone reports a connection, "Can’t reach the trip sheet" (reach true, no 圏外).
function lineWords(kind, n, mode, total, progress, ext = false, off = "No signal", reach = false) {
  switch (kind) {
    case "ready":
      return { jp: "圏外OK", l1: "Ready for no signal", right: total === 0 ? "the trip" : total === 1 ? "trip · 1 ticket" : "trip · all " + total + " tickets" };
    case "ready-off":
      return { jp: reach ? "" : "圏外", l1: off + (ext ? OFF_EXT : " · everything is on this phone"), right: "" };
    case "missing":
      return { jp: "", l1: n === 1 ? "1 ticket not saved for no signal yet" : n + " tickets not saved for no signal yet", right: "", key: "Download now" };
    case "fetching":
      return { jp: "保存中", l1: "Saving tickets for no signal · " + progress.at + " of " + progress.of, right: "" };
    case "failed":
      return { jp: "", l1: pics(n) + " could not be downloaded", right: "", key: "Retry" };
    case "wait":
      if (reach) return { jp: "", l1: mode === "open" ? pics(n) + (n === 1 ? " is" : " are") + " not on this phone yet" : pics(n) + (n === 1 ? " comes" : " come") + " when the trip sheet answers", right: "" };
      return mode === "open"
        ? { jp: "", l1: n === 1 ? "1 picture needs signal once" : n + " pictures need signal once", right: "" }
        : { jp: "", l1: n === 1 ? "1 picture comes when signal is back" : n + " pictures come when signal is back", right: "" };
    case "setup":
      return { jp: "", l1: "Setting up for no signal", right: "A moment" };
    case "nokeep-queue":
      return { jp: "", l1: "Couldn’t save unsent changes", right: "" };
    case "nokeep-fails":
      return { jp: "", l1: "Pictures can’t be saved right now", right: "" };
    case "nokeep-cache":
      return { jp: "", l1: "This phone holds an older plan", right: "" };
    default:
      return { jp: "", l1: "Nothing is kept in this window", right: "" };
  }
}

function ariaFor(kind, n, total, where, progress, l1, ext = false, off = "No signal") {
  const place = where === "home" ? "in the Home Screen app" : "in Safari";
  switch (kind) {
    case "ready": {
      const what = total === 0 ? "The trip is" : total === 1 ? "The trip and 1 ticket are" : "The trip and all " + total + " tickets are";
      return "Ready for no signal. " + what + " on this phone, " + place + ". Details";
    }
    case "ready-off":
      return off + (ext ? OFF_EXT_ARIA : ". Everything is on this phone. Details");
    case "missing":
      return tickets(n) + (n === 1 ? " is" : " are") + " not on this phone yet. Details";
    case "fetching":
      return "Saving ticket pictures so they work with no signal, " + progress.at + " of " + progress.of + ". Details";
    case "failed":
      return tickets(n) + " could not be downloaded. Details";
    default:
      return l1 + ". Details";
  }
}

// "No signal now. " or "Can’t reach the trip sheet now. ": the model's own words.
const nowOff = (m) => (m.reach ? offWord({ hasNetwork: true }) : offWord(null)) + " now. ";

// The You row for this phone: null (no row) or { small, value, not }. Words only: the row
// opens the sheet "This phone" and never fetches by itself.
export function youRow(m) {
  if (!m) return null;
  switch (m.kind) {
    case "ready":
      return { small: m.total === 0 ? "Works with no signal: the trip" : m.total === 1 ? "Works with no signal: the trip and 1 ticket" : "Works with no signal: the trip and all " + m.total + " tickets", value: "Ready", not: false };
    case "ready-off":
      return { small: nowOff(m) + (m.ext ? "The plan and tickets are saved here; the next boarding pass is in the airline’s app" : "Everything is on this phone"), value: "Ready", not: false };
    case "missing":
      return { small: m.n === 1 ? "1 picture is not on this phone yet" : m.n + " pictures are not on this phone yet", value: m.n + " to download", not: true };
    case "fetching":
      return { small: "Saving tickets for no signal", value: m.progress.at + " of " + m.progress.of, not: true };
    case "failed":
      return { small: m.l1, value: "Retry", not: true };
    case "wait":
      return { small: m.l1, value: m.reach ? m.n + " to download" : "Needs signal", not: true };
    case "setup":
      return { small: m.l1, value: "A moment", not: true };
    case "nokeep":
      return { small: m.l1, value: m.why === "cache" ? "Older plan" : "Not kept", not: true };
    default:
      return null;
  }
}

// One and two days before (section 5): what the sheet's key says.
function soonKey(kind, n, progress) {
  if (kind === "fetching") return "Saving " + progress.at + " of " + progress.of;
  if (kind === "failed") return "Retry";
  return n === 1 ? "Download now" : "Download all " + n;
}

// How long a pass has to go, in a fixed phrase (never seconds: they would jump).
export const waitWords = (left) => (left <= 120 ? "about a minute" : "a few minutes");

// The lower line of the notice at the head of Days (#184 B), from the model:
// null (nothing to say there) or { jp, text, right, pct }. pct (0 to 100) only
// while saving, for the printed scale. "Only when I open one" has no lower line.
export function slipLine(m) {
  if (!m || m.mode === "open") return null;
  if (m.kind === "fetching" && m.progress) {
    const { at, of, left } = m.progress;
    return { jp: "保存中", text: "Saving " + at + " of " + of, right: waitWords(left), pct: of > 0 ? Math.round(((of - left) / of) * 100) : 0 };
  }
  if (m.kind === "ready" || m.kind === "ready-off") return { jp: "保存済", text: (m.total === 1 ? "1 saved" : "All " + m.total + " saved") + ". Close MAT whenever you like.", right: "", pct: null };
  if (m.kind === "wait" && m.reach) return { jp: "", text: "Can’t reach the trip sheet. " + (m.n === 1 ? "1 comes" : m.n + " come") + " when it answers.", right: "", pct: null };
  if (m.kind === "wait") return { jp: "圏外", text: "No signal. " + (m.n === 1 ? "1 comes" : m.n + " come") + " when signal is back.", right: "", pct: null };
  return null;
}

// The missing pictures, one line per stop, stay or paper, in the order they are fetched.
function missingItems(s, missing) {
  const stops = new Map((Array.isArray(s.stops) ? s.stops : []).filter((x) => x && x.id).map((x) => [x.id, x]));
  const stays = new Map((Array.isArray(s.stays) ? s.stays : []).filter((x) => x && x.id).map((x) => [x.id, x]));
  const papers = new Map((Array.isArray(s.papers) ? s.papers : []).filter((x) => x && x.id).map((x) => [x.id, x]));
  const seen = new Set();
  const out = [];
  for (const t of missing) {
    const k = t.paper ? "p:" + t.paper : t.stay ? "y:" + t.stay : "s:" + t.stop;
    if (seen.has(k)) continue;
    seen.add(k);
    if (t.paper) {
      const pp = papers.get(t.paper);
      if (pp) out.push("Documents · " + (String(pp.title || "").trim() || "Document"));
    } else if (t.stay) {
      const sy = stays.get(t.stay);
      if (sy) out.push(dayHead(sy.firstNight).en + " · " + (String(sy.name || "").trim() || "Stay") + ", booking");
    } else {
      const st = stops.get(t.stop);
      if (st) out.push(dayHead(st.date).en + " · " + (String(st.title || "").trim() || "Stop"));
    }
  }
  return out;
}

const lastDay = (days) => (Array.isArray(days) ? days : []).map((d) => (d && typeof d.date === "string" ? d.date : "")).filter(Boolean).sort().pop() || "";

// A boarding pass still to come that lives in the airline's app (a stop marked tkLater "boarding"), today or later.
const passOutside = (s, today) => (Array.isArray(s.stops) ? s.stops : []).some((x) => x && !x.deleted && x.tkLater === "boarding" && typeof x.date === "string" && x.date >= today);

export function phoneReady(s, nowMs, env) {
  if (!s || s.status !== "ready" || s.ticketsReady !== true || !s.trip || !s.trip.start) return null;
  const today = tripNow(s, nowMs).date;
  const end = lastDay(s.days);
  if (end && today > end) return null;
  const toGo = daysToGo({ ...s.trip, tz: s.trip.tz || "Asia/Tokyo" }, nowMs, today);
  const ahead = aheadPictures(s, nowMs);
  const missing = ahead.filter((t) => !env.have(t.id));
  const n = missing.length;
  const total = ahead.length;
  const mode = env.mode === "open" ? "open" : "all";
  const where = env.standalone ? "home" : "safari";
  const online = s.online !== false;
  const reach = !online && s.hasNetwork === true; // the phone has a connection; the trip sheet does not answer
  const off = offWord(s);
  const kept = env.kept === true && typeof s.loadedAt === "number" && env.queueFailed !== true && env.cacheFailed !== true;
  let kind;
  if (!kept || env.lasting !== true) kind = "nokeep";
  else if (env.fetching && n > 0) kind = "fetching";
  else if (n > 0 && !online) kind = "wait";
  else if (n > 0 && env.failed) kind = "failed";
  else if (n > 0) kind = "missing";
  else if (!env.shell) kind = "setup";
  else if (!online) kind = "ready-off";
  else kind = "ready";
  const progress = kind === "fetching" ? env.progress || { at: 1, of: n, left: n } : null;
  // The first pass on a phone that has never been ready (mat.readyOnce): said whatever the date.
  const first = env.first === true;
  // Private window only when there is no storage at all and this is not the Home Screen app.
  const why =
    kind !== "nokeep" ? "" : env.queueFailed === true ? "queue" : env.noStore === true && !env.standalone ? "private" : env.cacheFailed === true && env.kept === true ? "cache" : "fails";
  const ext = passOutside(s, today);
  const w = lineWords(why === "fails" ? "nokeep-fails" : why === "queue" ? "nokeep-queue" : why === "cache" ? "nokeep-cache" : kind, n, mode, total, progress, ext, off, reach);
  const soon = MISSING.includes(kind) && online && (toGo === 1 || toGo === 2) ? { key: soonKey(kind, n, progress) } : null;
  let strip = null;
  if (kind === "ready-off") strip = { tone: "green", jp: w.jp, text: w.l1 };
  else if (kind === "wait") strip = { tone: "red", text: off + ". " + tickets(n) + (n === 1 ? " is" : " are") + " not on this phone." };
  // "Only when I open one" is the person's choice: no strip for it, but one and two days before.
  else if (MISSING.includes(kind) && online && ((toGo <= 2 && (mode === "all" || soon)) || (kind === "fetching" && first))) strip = { tone: "amber", ...(w.jp ? { jp: w.jp } : {}), text: w.l1, right: w.right || "", key: w.key || "" };
  // Unsent changes not saved (why "queue"): the strip already says so in full (js/views/net.js KEEP_OPEN), not twice.
  else if (kind === "nokeep" && why !== "queue" && toGo <= 2) strip = { tone: "amber", text: w.l1, right: "", key: "" };
  return {
    kind,
    why,
    n,
    total,
    where,
    toGo,
    mode,
    first,
    progress,
    soon,
    strip,
    l1: w.l1,
    jp: w.jp,
    right: w.right,
    key: w.key || "",
    ext: kind === "ready-off" && ext,
    ...(reach ? { reach } : {}),
    aria: ariaFor(kind, n, total, where, progress, w.l1, ext, off),
    keyAria: w.key ? (kind === "failed" ? "Retry: download " + tickets(n) : "Download " + tickets(n) + " now") : "",
    items: missingItems(s, missing),
  };
}

// What this phone says about no signal, for the trip's organiser (issue 96):
// true ready (ready, ready-off), false not ready (missing, failed, wait,
// nokeep), null nothing yet (setup, fetching, not decided). A phone part-way
// through fetching is not written as not ready and then ready a minute later.
export function readyAnswer(m) {
  if (!m || typeof m !== "object") return null;
  if (m.kind === "ready" || m.kind === "ready-off") return true;
  if (m.kind === "missing" || m.kind === "failed" || m.kind === "wait" || m.kind === "nokeep") return false;
  return null;
}

// The last note of the sheet (issue 96): what the organiser can see. owner:
// the trip's first person; mine: this phone's person on their own link (""
// on the shared link, where nothing is kept and nothing is said).
export function seenNote({ owner = "", mine = "" } = {}) {
  const o = typeof owner === "string" ? owner.trim() : "";
  const m = typeof mine === "string" ? mine.trim() : "";
  if (!o || !m) return "";
  if (sameName(o, m)) return "The others’ phones tell you that they have opened MAT and whether they are ready for no signal. Nothing else.";
  return o + " can see that you have opened MAT and whether this phone is ready for no signal. Nothing else.";
}

// The sheet a tap on the line opens ("This phone"), as rows of words.
// who: { owner, mine } for the last note (seenNote).
// -> { verdict, rows: [{ label, value, lines? }], notes: [..], key }
export function sheetFor(m, who = {}) {
  const ready = m.kind === "ready" || m.kind === "ready-off";
  const rows = [{ id: "trip", label: "The trip", value: m.why === "cache" ? "an older plan on this phone" : "on this phone" }];
  const here = m.total - m.n;
  if (m.n === 0) rows.push({ id: "tix", label: "Tickets", value: m.total === 0 ? "no tickets yet" : m.total === 1 ? "1 picture on this phone" : "all " + m.total + " pictures on this phone" });
  else {
    const lines = m.items.slice(0, 5);
    if (m.items.length > 5) lines.push("and " + (m.items.length - 5) + " more");
    rows.push({ id: "tix", label: "Tickets", value: here + " of " + m.total + (m.total === 1 ? " picture" : " pictures") + " on this phone", lines });
  }
  const notes = [];
  notes.push(
    m.where === "home"
      ? "Here in the Home Screen app. Safari keeps its own copy."
      : "Here in Safari. Safari can clear a site it has not seen for a week, so open MAT now and then. The Home Screen app keeps its own copy: open it once with signal too.",
  );
  if (m.mode === "open") notes.push("Ticket pictures are set to " + ONLY_OPEN + ". Change it in Settings, Ticket pictures.");
  if (m.kind === "failed") notes.push("Some pictures would not download. This phone may be full, or the signal dropped. Retry on Wi‑Fi.");
  if (m.kind === "nokeep")
    notes.push(
      m.why === "queue"
        ? "Couldn’t save unsent changes on this device. Keep the app open to avoid losing them."
        : m.why === "private"
        ? "This window keeps nothing after it is closed (a private window, or storage is off). Open your link in an ordinary Safari window."
        : m.why === "cache"
        ? "The newest plan couldn’t be saved on this phone (it may be full). With no signal it would show the older one. MAT tries again while it is open."
        : "Pictures can’t be saved on this phone right now. Close MAT and open it again.",
    );
  if (m.kind === "setup") notes.push("The app is still saving itself to this phone. It takes a moment with signal.");
  if (m.kind === "wait") notes.push(nowOff(m) + (m.mode === "open" ? "Download them " : "The missing pictures come by themselves ") + (m.reach ? "when it answers." : "when it is back."));
  const seen = seenNote(who);
  if (seen) notes.push(seen);
  // The key: only when the line has one. One and two days before it spells out how many.
  const key = !m.key ? "" : m.kind === "failed" ? "Retry" : m.soon ? m.soon.key : "Download now";
  return { verdict: ready ? "Ready for no signal." : "Not ready for no signal yet.", rows, notes, key };
}

// ---- asking the worker to keep the offline copy again (fix round C1, roaming) ----
// After a refill that failed (a file did not come), the next try waits 1, 2,
// 4, 8, 16, then 30 minutes (and 30 from then on); a refill that worked sets
// it back. The phone's storage full: no more tries until the next launch.
// refillAfter(state, result) -> the next state { failures, wait, stopped };
// result: true (kept), "full" (storage full), false (failed); null leaves it
// as it was (a newer worker installing fills its own copy). wait: the minutes
// to let pass before the next try.
export const REFILL_MAX_MIN = 30;
export const refillWait = (failures) => Math.min(REFILL_MAX_MIN, 2 ** Math.max(0, failures - 1));
export const REFILL_START = { failures: 0, wait: 0, stopped: false };
export function refillAfter(state, result) {
  const s = state || REFILL_START;
  if (result === true) return { ...REFILL_START };
  if (result === "full") return { failures: s.failures + 1, wait: 0, stopped: true };
  if (result === false) {
    const failures = s.failures + 1;
    return { failures, wait: refillWait(failures), stopped: false };
  }
  return s;
}
// One minute has passed: { state, go } — go says to try now.
export function refillTick(state) {
  const s = state || REFILL_START;
  if (s.stopped) return { state: s, go: false };
  if (s.wait > 1) return { state: { ...s, wait: s.wait - 1 }, go: false };
  return { state: { ...s, wait: 0 }, go: true };
}
