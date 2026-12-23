import test from "node:test";
import assert from "node:assert/strict";
import { phoneReady, sheetFor, slipLine, waitWords, track, refillWait, refillAfter, refillTick, REFILL_START, readyAnswer, seenNote, youRow } from "../js/ready.js";

// Made-up trip: Thu Dec 10 to Sun Dec 20, in Japan.
const DAYS = Array.from({ length: 11 }, (_, i) => ({ date: "2037-12-" + String(10 + i).padStart(2, "0") }));
const STOPS = [
  { id: "past0001", date: "2037-12-10", time: "09:00", title: "Old temple" },
  { id: "sky00001", date: "2037-12-12", time: "14:00", title: "Shibuya Sky" },
  { id: "meiji001", date: "2037-12-12", time: "09:00", title: "Meiji Shrine" },
  { id: "gone0001", date: "2037-12-13", time: "10:00", title: "Removed", deleted: true },
  { id: "late0001", date: "2037-12-14", time: "08:00", title: "Snow bus" },
];
const STAYS = [
  { id: "inn00001", name: "Asakusa hotel", firstNight: "2037-12-10", lastNight: "2037-12-12" },
  { id: "lodge001", name: "Niseko lodge", firstNight: "2037-12-13", lastNight: "2037-12-15" },
];
const T = (id, where, extra = {}) => ({ id, ...where, who: "", page: 1, mime: "image/png", ...extra });
const TICKETS = [
  T("p1", { stop: "past0001" }),
  T("s1", { stop: "sky00001" }, { who: "Mika" }),
  T("s2", { stop: "sky00001" }, { who: "Aron" }),
  T("s3", { stop: "sky00001" }, { who: "Tess" }),
  T("m1", { stop: "meiji001" }),
  T("g1", { stop: "gone0001" }),
  T("l1", { stop: "late0001" }),
  T("i1", { stay: "inn00001" }),
  T("i2", { stay: "inn00001" }, { page: 2 }),
  T("y1", { stay: "lodge001" }),
  T("w1", { stop: "late0001" }, { pending: true }),
  T("f1", { stop: "late0001" }, { failed: true }),
];
const state = (more = {}) => ({
  status: "ready",
  ticketsReady: true,
  loadedAt: 1,
  online: true,
  trip: { start: "2037-12-10", tz: "Asia/Tokyo" },
  days: DAYS,
  stops: STOPS,
  stays: STAYS,
  tickets: TICKETS,
  ...more,
});
const ALL = new Set(TICKETS.map((t) => t.id));
const env = (more = {}) => ({ have: (id) => ALL.has(id), lasting: true, mode: "all", shell: true, kept: true, standalone: false, fetching: false, progress: null, failed: false, ...more });
const lacking = (...ids) => (id) => ALL.has(id) && !ids.includes(id);
const at = (iso) => Date.parse(iso);
const WEEKS = at("2037-11-22T10:00:00+09:00");
const TWO = at("2037-12-08T10:00:00+09:00");
const ONE = at("2037-12-09T10:00:00+09:00");
const THREE = at("2037-12-07T10:00:00+09:00");
const DAY12 = at("2037-12-12T13:00:00+09:00");

test("null: not ready, before migrate, no trip start, or the trip over", () => {
  assert.equal(phoneReady(state({ status: "loading" }), WEEKS, env()), null);
  assert.equal(phoneReady(state({ ticketsReady: false }), WEEKS, env()), null);
  assert.equal(phoneReady(state({ trip: { tz: "Asia/Tokyo" } }), WEEKS, env()), null);
  assert.equal(phoneReady(state(), at("2037-12-21T09:00:00+09:00"), env()), null, "the day after the last day");
  assert.notEqual(phoneReady(state(), at("2037-12-20T23:00:00+09:00"), env()), null, "the last day itself");
});

test("rule 3: what is counted (weeks before: every stop and stay ahead, everyone's)", () => {
  const m = phoneReady(state(), WEEKS, env());
  // past0001 is Dec 10, still ahead weeks before; the deleted stop's, the pending and the failed are not counted.
  assert.equal(m.total, 9);
  assert.equal(m.kind, "ready");
  assert.equal(m.n, 0);
});

test("rule 3 on the trip: a past stop is not counted, the stay you are in is, and its booking page counts", () => {
  const m = phoneReady(state(), DAY12, env({ have: lacking("p1", "i2", "s3", "g1", "w1") }));
  // Counted on Dec 12: the inn (you are in it), Sky (3), Meiji, the bus, the lodge: 8. The past temple is not.
  assert.equal(m.total, 8);
  assert.equal(m.n, 2, "the inn's second page and Tess's code (another person's counts)");
  assert.deepEqual(m.items, ["Thu Dec 10 · Asakusa hotel, booking", "Sat Dec 12 · Shibuya Sky"]);
  assert.equal(phoneReady(state(), DAY12, env({ have: lacking("p1", "g1", "w1", "f1") })).kind, "ready", "a past, deleted, pending or failed picture missing is no matter");
});

test("the missing list names a paper whose pictures are not here, once", () => {
  const papers = [{ id: "paperPASS001", kind: "pass", title: "Rail pass" }];
  const tickets = [T("pp1", { stop: "", stay: "", paper: "paperPASS001" }), T("pp2", { stop: "", stay: "", paper: "paperPASS001" }, { page: 2 })];
  const m = phoneReady(state({ papers, tickets }), WEEKS, env({ have: () => false }));
  assert.deepEqual(m.items, ["Documents · Rail pass"]);
  assert.equal(m.n, 2);
});

test("the kind table, first match wins", () => {
  const two = lacking("s1", "s2");
  const k = (s, e, now = WEEKS) => phoneReady(state(s), now, env(e)).kind;
  assert.equal(k({}, { kept: false, have: two, fetching: true }), "nokeep");
  assert.equal(k({}, { lasting: false }), "nokeep");
  assert.equal(k({ loadedAt: null }, {}), "nokeep");
  assert.equal(k({}, { have: two, fetching: true, progress: { at: 1, of: 2, left: 2 } }), "fetching");
  assert.equal(k({ online: false }, { have: two, failed: true }), "wait");
  assert.equal(k({}, { have: two, failed: true }), "failed");
  assert.equal(k({}, { have: two }), "missing");
  assert.equal(k({}, { shell: false }), "setup");
  assert.equal(k({}, { shell: false, have: two }), "missing");
  assert.equal(k({ online: false }, {}), "ready-off");
  assert.equal(k({}, {}), "ready");
  assert.equal(k({}, { fetching: true }), "ready", "a pass with nothing missing is ready");
});

test("every line string, plural and singular", () => {
  const line = (s, e) => {
    const m = phoneReady(state(s), WEEKS, env(e));
    return [m.jp, m.l1, m.right, m.key];
  };
  const three = lacking("s1", "s2", "s3");
  const one = lacking("s1");
  assert.deepEqual(line({}, {}), ["圏外OK", "Ready for no signal", "trip · all 9 tickets", ""]);
  assert.deepEqual(line({ tickets: [T("m1", { stop: "meiji001" })] }, {}), ["圏外OK", "Ready for no signal", "trip · 1 ticket", ""]);
  assert.deepEqual(line({ tickets: [] }, {}), ["圏外OK", "Ready for no signal", "the trip", ""]);
  assert.deepEqual(line({ online: false }, {}), ["圏外", "No signal · everything is on this phone", "", ""]);
  assert.deepEqual(line({}, { have: three }), ["", "3 tickets not saved for no signal yet", "", "Download now"]);
  assert.deepEqual(line({}, { have: one }), ["", "1 ticket not saved for no signal yet", "", "Download now"]);
  assert.deepEqual(line({}, { have: three, mode: "open" }), ["", "3 tickets not saved for no signal yet", "", "Download now"]);
  assert.deepEqual(line({}, { have: three, fetching: true, progress: { at: 2, of: 3, left: 2 } }), ["保存中", "Saving tickets for no signal · 2 of 3", "", ""]);
  assert.deepEqual(line({}, { have: three, failed: true }), ["", "3 pictures could not be downloaded", "", "Retry"]);
  assert.deepEqual(line({}, { have: one, failed: true }), ["", "1 picture could not be downloaded", "", "Retry"]);
  assert.deepEqual(line({ online: false }, { have: three }), ["", "3 pictures come when signal is back", "", ""]);
  assert.deepEqual(line({ online: false }, { have: one }), ["", "1 picture comes when signal is back", "", ""]);
  assert.deepEqual(line({ online: false }, { have: three, mode: "open" }), ["", "3 pictures need signal once", "", ""]);
  assert.deepEqual(line({ online: false }, { have: one, mode: "open" }), ["", "1 picture needs signal once", "", ""]);
  assert.deepEqual(line({}, { shell: false }), ["", "Setting up for no signal", "A moment", ""]);
  assert.deepEqual(line({}, { kept: false, noStore: true }), ["", "Nothing is kept in this window", "", ""]);
  // Storage that exists but did not answer, or the Home Screen app: never sent to Safari.
  assert.deepEqual(line({}, { lasting: false }), ["", "Pictures can’t be saved right now", "", ""]);
  assert.deepEqual(line({}, { kept: false, noStore: true, standalone: true }), ["", "Pictures can’t be saved right now", "", ""]);
});

test("what a screen reader hears", () => {
  const m = (s, e) => phoneReady(state(s), WEEKS, env(e));
  assert.equal(m({}, {}).aria, "Ready for no signal. The trip and all 9 tickets are on this phone, in Safari. Details");
  assert.equal(m({}, { standalone: true }).aria, "Ready for no signal. The trip and all 9 tickets are on this phone, in the Home Screen app. Details");
  assert.equal(m({}, { have: lacking("s1", "s2", "s3") }).aria, "3 ticket pictures are not on this phone yet. Details");
  assert.equal(m({}, { have: lacking("s1") }).aria, "1 ticket picture is not on this phone yet. Details");
  assert.equal(m({}, { have: lacking("s1", "s2", "s3") }).keyAria, "Download 3 ticket pictures now");
  assert.equal(m({}, { have: lacking("s1", "s2", "s3"), fetching: true, progress: { at: 2, of: 9, left: 8 } }).aria, "Saving ticket pictures so they work with no signal, 2 of 9. Details");
});

test("where: Safari or the Home Screen app", () => {
  assert.equal(phoneReady(state(), WEEKS, env()).where, "safari");
  assert.equal(phoneReady(state(), WEEKS, env({ standalone: true })).where, "home");
});

test("soon: only two days and one day before, with signal, and missing, failed or fetching; the sheet's key", () => {
  const three = lacking("s1", "s2", "s3");
  const soon = (now, s, e) => phoneReady(state(s), now, env({ have: three, ...e })).soon;
  assert.deepEqual(soon(TWO, {}, {}), { key: "Download all 3" });
  assert.deepEqual(soon(ONE, {}, {}), { key: "Download all 3" });
  assert.deepEqual(soon(TWO, {}, { have: lacking("s1") }), { key: "Download now" });
  assert.deepEqual(soon(TWO, {}, { mode: "open" }), { key: "Download all 3" });
  assert.deepEqual(soon(TWO, {}, { failed: true }), { key: "Retry" });
  assert.deepEqual(soon(TWO, {}, { fetching: true, progress: { at: 2, of: 3, left: 2 } }), { key: "Saving 2 of 3" });
  assert.equal(soon(THREE, {}, {}), null, "three days before");
  assert.equal(soon(DAY12, {}, {}), null, "on the trip: never");
  assert.equal(soon(TWO, { online: false }, {}), null, "no signal: wait");
  assert.equal(soon(TWO, {}, { kept: false }), null, "nokeep");
  assert.equal(phoneReady(state(), TWO, env({ shell: false })).soon, null, "setup");
  assert.equal(phoneReady(state(), TWO, env()).toGo, 2);
  assert.equal(sheetFor(phoneReady(state(), TWO, env({ have: three }))).key, "Download all 3");
});

test("the strip: green with no signal when ready, the red sentence when missing, amber from two days before", () => {
  const three = lacking("s1", "s2", "s3");
  const strip = (now, s, e) => phoneReady(state(s), now, env(e)).strip;
  assert.deepEqual(strip(DAY12, { online: false }, {}), { tone: "green", jp: "圏外", text: "No signal · everything is on this phone" });
  assert.deepEqual(strip(DAY12, { online: false }, { have: three }), { tone: "red", text: "No signal. 3 ticket pictures are not on this phone." });
  assert.deepEqual(strip(DAY12, { online: false }, { have: lacking("s1") }), { tone: "red", text: "No signal. 1 ticket picture is not on this phone." });
  assert.deepEqual(strip(DAY12, {}, { have: three }), { tone: "amber", text: "3 tickets not saved for no signal yet", right: "", key: "Download now" });
  assert.deepEqual(strip(TWO, {}, { have: three, failed: true }), { tone: "amber", text: "3 pictures could not be downloaded", right: "", key: "Retry" });
  assert.equal(strip(THREE, {}, { have: three }), null, "earlier than two days before: the line on Days only");
  assert.equal(strip(DAY12, {}, {}), null, "signal and ready: nothing");
  assert.equal(strip(DAY12, { online: false }, { shell: false }), null, "setup: the strip as today");
});

// Version 50 (2A): nothing at the top of Days unless something is wrong; the strip says it, on every tab.
test("the strip, row by row: ready-off, wait, missing, fetching, nokeep, Only when I open one, setup, ready, three days out", () => {
  const three = lacking("s1", "s2", "s3");
  const m = (now, s, e) => phoneReady(state(s), now, env(e));
  const strip = (now, s, e) => m(now, s, e).strip;
  // ready-off: green, as today.
  assert.equal(strip(DAY12, { online: false }, {}).tone, "green");
  // wait: red, as today.
  assert.equal(strip(DAY12, { online: false }, { have: three }).tone, "red");
  // missing, failed with signal, two days before and on the trip, mode all: amber with its key.
  assert.deepEqual(strip(TWO, {}, { have: three }), { tone: "amber", text: "3 tickets not saved for no signal yet", right: "", key: "Download now" });
  assert.deepEqual(strip(DAY12, {}, { have: three, failed: true }), { tone: "amber", text: "3 pictures could not be downloaded", right: "", key: "Retry" });
  // fetching: amber, its progress and Keep MAT open.
  assert.deepEqual(strip(DAY12, {}, { have: three, fetching: true, progress: { at: 3, of: 7, left: 5 } }), { tone: "amber", jp: "保存中", text: "Saving tickets for no signal · 3 of 7", right: "", key: "" });
  // nokeep, two days before or on the trip: amber, the line's own words, no key.
  assert.deepEqual(strip(TWO, {}, { lasting: false }), { tone: "amber", text: "Pictures can’t be saved right now", right: "", key: "" });
  assert.deepEqual(strip(DAY12, {}, { lasting: false }), { tone: "amber", text: "Pictures can’t be saved right now", right: "", key: "" });
  assert.deepEqual(strip(DAY12, {}, { kept: false, noStore: true }), { tone: "amber", text: "Nothing is kept in this window", right: "", key: "" });
  assert.equal(strip(THREE, {}, { lasting: false }), null, "nokeep three days before: no strip");
  assert.equal(strip(DAY12, {}, { queueFailed: true }), null, "unsent changes not saved: the strip's own warning says it, not twice");
  // Only when I open one: no strip on the trip, whatever the kind; one and two days before the amber line says it (the board's face did, #98 C).
  assert.equal(strip(DAY12, {}, { have: three, mode: "open" }), null, "missing, on the trip");
  assert.equal(strip(DAY12, {}, { have: three, mode: "open", failed: true }), null, "failed");
  assert.equal(strip(DAY12, {}, { have: three, mode: "open", fetching: true }), null, "fetching");
  assert.deepEqual(strip(TWO, {}, { have: three, mode: "open" }), { tone: "amber", text: "3 tickets not saved for no signal yet", right: "", key: "Download now" }, "two days before");
  assert.deepEqual(strip(ONE, {}, { have: three, mode: "open" }), { tone: "amber", text: "3 tickets not saved for no signal yet", right: "", key: "Download now" }, "one day before");
  assert.equal(strip(THREE, {}, { have: three, mode: "open" }), null, "three days before");
  // setup, ready, and anything three days out: no strip.
  assert.equal(strip(DAY12, {}, { shell: false }), null, "setup");
  assert.equal(strip(DAY12, {}, {}), null, "ready");
  assert.equal(strip(THREE, {}, { have: three }), null, "missing three days out");
  assert.equal(strip(THREE, {}, { have: three, failed: true }), null, "failed three days out");
});

test("track: a pass's progress", () => {
  assert.equal(track(null, 9, false), null);
  let p = track(null, 9, true);
  assert.deepEqual([p.at, p.of], [1, 9]);
  p = track(p, 9, true);
  assert.deepEqual([p.at, p.of], [1, 9]);
  p = track(p, 8, true);
  assert.deepEqual([p.at, p.of], [2, 9]);
  p = track(p, 9, true); // a ticket added meanwhile: of grows with n
  assert.deepEqual([p.at, p.of], [2, 10]);
  p = track(p, 0, true);
  assert.deepEqual([p.at, p.of], [10, 10], "never above of");
  assert.equal(track(p, 0, false), null);
});

test("the sheet: verdict, rows, notes and key for each kind", () => {
  const sh = (now, s, e) => sheetFor(phoneReady(state(s), now, env(e)));
  const ready = sh(WEEKS, {}, {});
  assert.equal(ready.verdict, "Ready for no signal.");
  assert.deepEqual(ready.rows.map((r) => [r.label, r.value]), [["The trip", "on this phone"], ["Tickets", "all 9 pictures on this phone"]]);
  assert.deepEqual(ready.notes, ["Here in Safari. Safari can clear a site it has not seen for a week, so open MAT now and then. The Home Screen app keeps its own copy: open it once with signal too."]);
  assert.equal(ready.key, "");
  assert.equal(sh(WEEKS, { tickets: [] }, {}).rows[1].value, "no tickets yet");
  assert.deepEqual(sh(WEEKS, {}, { standalone: true }).notes, ["Here in the Home Screen app. Safari keeps its own copy."]);

  const miss = sh(WEEKS, {}, { have: lacking("s1", "s2", "s3"), mode: "open" });
  assert.equal(miss.verdict, "Not ready for no signal yet.");
  assert.deepEqual(miss.rows[1], { id: "tix", label: "Tickets", value: "6 of 9 pictures on this phone", lines: ["Sat Dec 12 · Shibuya Sky"] });
  assert.equal(miss.notes[1], "Ticket pictures are set to “Only when I open one”. Change it in Settings, Ticket pictures.");
  assert.equal(miss.key, "Download now");
  // Up to five lines, then "and N more".
  const many = Array.from({ length: 8 }, (_, i) => ({ id: "x" + i, date: "2037-12-1" + (i + 1 > 9 ? 9 : i + 1), time: "10:00", title: "Made-up stop " + i }));
  const lots = sh(WEEKS, { stops: many, tickets: many.map((x) => T("t" + x.id, { stop: x.id })) }, { have: () => false });
  assert.deepEqual(lots.rows[1].lines, ["Fri Dec 11 · Made-up stop 0", "Sat Dec 12 · Made-up stop 1", "Sun Dec 13 · Made-up stop 2", "Mon Dec 14 · Made-up stop 3", "Tue Dec 15 · Made-up stop 4", "and 3 more"]);

  assert.equal(sh(WEEKS, {}, { have: lacking("s1"), failed: true }).notes[1], "Some pictures would not download. This phone may be full, or the signal dropped. Retry on Wi‑Fi.");
  assert.equal(sh(WEEKS, {}, { have: lacking("s1"), failed: true }).key, "Retry");
  assert.equal(sh(WEEKS, {}, { kept: false, noStore: true }).notes[1], "This window keeps nothing after it is closed (a private window, or storage is off). Open your link in an ordinary Safari window.");
  assert.equal(sh(WEEKS, {}, { lasting: false }).notes[1], "Pictures can’t be saved on this phone right now. Close MAT and open it again.");
  assert.equal(sh(WEEKS, {}, { kept: false, noStore: true, standalone: true }).notes[1], "Pictures can’t be saved on this phone right now. Close MAT and open it again.", "never Safari in the Home Screen app");
  assert.equal(sh(WEEKS, {}, { shell: false }).notes[1], "The app is still saving itself to this phone. It takes a moment with signal.");
  assert.equal(sh(WEEKS, { online: false }, { have: lacking("s1") }).notes[1], "No signal now. The missing pictures come by themselves when it is back.");
  assert.equal(sh(WEEKS, { online: false }, { have: lacking("s1"), mode: "open" }).notes[2], "No signal now. Download them when it is back.");
  assert.equal(sh(TWO, {}, { have: lacking("s1", "s2", "s3") }).key, "Download all 3", "two days before, the sheet's key says what the board's does");
  assert.equal(sh(WEEKS, { online: false }, { have: lacking("s1") }).key, "", "no key with no signal");
});

test("the offline copy's refill backs off: 1, 2, 4, 8, 16, then 30 minutes between tries; a success resets it; storage full stops it", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 12].map(refillWait), [1, 2, 4, 8, 16, 30, 30, 30]);
  // Minutes between tries, counted by the minute's tick, over six failures.
  let st = { ...REFILL_START };
  const gaps = [];
  for (let failed = 0; failed < 6; failed++) {
    st = refillAfter(st, false);
    let minutes = 0;
    for (;;) {
      minutes++;
      const t = refillTick(st);
      st = t.state;
      if (t.go) break;
    }
    gaps.push(minutes);
  }
  assert.deepEqual(gaps, [1, 2, 4, 8, 16, 30]);
  assert.deepEqual(refillAfter(st, true), REFILL_START, "a refill that worked resets it");
  assert.deepEqual(refillAfter(st, null), st, "a newer worker filling its own copy changes nothing");
  const full = refillAfter(REFILL_START, "full");
  assert.equal(full.stopped, true);
  for (let i = 0; i < 100; i++) assert.equal(refillTick(full).go, false, "storage full: no more tries until the next launch");
  assert.equal(refillTick(REFILL_START).go, true, "nothing failed yet: a try on the minute");
});

test("unsent changes this phone could not save: never ready, the line says so, the sheet says to keep MAT open (review round 4, R4-2)", () => {
  const m = phoneReady(state({ online: false }), WEEKS, env({ queueFailed: true }));
  assert.equal(m.kind, "nokeep");
  assert.equal(m.why, "queue");
  assert.equal(m.l1, "Couldn’t save unsent changes");
  assert.equal(m.strip, null, "the strip says what it said before issue 84");
  assert.equal(sheetFor(m).notes[1], "Couldn’t save unsent changes on this device. Keep the app open to avoid losing them.");
  assert.equal(phoneReady(state(), WEEKS, env({ queueFailed: true, standalone: true, noStore: true })).why, "queue");
});

test("issue #126: the newer plan could not be saved: never ready for that copy, online or not; the strip, the You row and the sheet say the offline copy is out of date; ready again once it is saved", () => {
  for (const s of [state(), state({ online: false })]) {
    const m = phoneReady(s, DAY12, env({ cacheFailed: true }));
    assert.equal(m.kind, "nokeep");
    assert.equal(m.why, "cache");
    assert.equal(m.l1, "This phone holds an older plan");
    assert.equal(readyAnswer(m), false, "the organiser hears not ready");
    const sheet = sheetFor(m);
    assert.equal(sheet.verdict, "Not ready for no signal yet.");
    assert.equal(sheet.rows[0].value, "an older plan on this phone");
    assert.ok(sheet.notes.includes("The newest plan couldn’t be saved on this phone (it may be full). With no signal it would show the older one. MAT tries again while it is open."));
    assert.deepEqual(youRow(m), { small: "This phone holds an older plan", value: "Older plan", not: true });
  }
  const m = phoneReady(state(), DAY12, env({ cacheFailed: true }));
  assert.deepEqual(m.strip, { tone: "amber", text: "This phone holds an older plan", right: "", key: "" }, "the amber strip on the trip, no key");
  assert.equal(phoneReady(state(), WEEKS, env({ cacheFailed: true })).strip, null, "weeks before: no strip, as for any nokeep");
  // Unsent changes not saved says that first; a private window says that; nothing kept at all is not "out of date".
  assert.equal(phoneReady(state(), DAY12, env({ cacheFailed: true, queueFailed: true })).why, "queue");
  assert.equal(phoneReady(state(), DAY12, env({ cacheFailed: true, noStore: true })).why, "private");
  assert.equal(phoneReady(state(), DAY12, env({ cacheFailed: true, kept: false })).why, "fails");
  // Saved again: ready.
  assert.equal(phoneReady(state(), DAY12, env({ cacheFailed: false })).kind, "ready");
  assert.equal(phoneReady(state({ online: false }), DAY12, env({ cacheFailed: false })).kind, "ready-off");
});

test("the sheet's last note tells a friend what the organiser can see; the owner's phone says it the other way; the shared link says nothing", () => {
  const m = phoneReady(state(), WEEKS, env());
  const friend = sheetFor(m, { owner: "Mika", mine: "Aron" });
  assert.equal(friend.notes.at(-1), "Mika can see that you have opened MAT and whether this phone is ready for no signal. Nothing else.");
  assert.equal(friend.notes.length, 2);
  const owner = sheetFor(m, { owner: "Mika", mine: "mika " });
  assert.equal(owner.notes.at(-1), "The others’ phones tell you that they have opened MAT and whether they are ready for no signal. Nothing else.");
  assert.deepEqual(sheetFor(m, { owner: "Mika", mine: "" }).notes, sheetFor(m).notes, "the shared link: no note");
  assert.equal(sheetFor(m).notes.length, 1);
  assert.equal(seenNote({ owner: "", mine: "Aron" }), "", "no organiser known: nothing");
  // The note comes last, after a kind's own note.
  const miss = sheetFor(phoneReady(state(), WEEKS, env({ have: lacking("s1"), failed: true })), { owner: "Mika", mine: "Aron" });
  assert.equal(miss.notes[1], "Some pictures would not download. This phone may be full, or the signal dropped. Retry on Wi‑Fi.");
  assert.match(miss.notes[2], /^Mika can see/);
});

test("readyAnswer: ready is true, not ready is false, still deciding is null", () => {
  const kind = (k) => readyAnswer({ kind: k });
  assert.deepEqual(["ready", "ready-off"].map(kind), [true, true]);
  assert.deepEqual(["missing", "failed", "wait", "nokeep"].map(kind), [false, false, false, false]);
  assert.deepEqual(["setup", "fetching", "other"].map(kind), [null, null, null]);
  assert.equal(readyAnswer(null), null, "not decided yet");
  assert.equal(readyAnswer(phoneReady(state(), WEEKS, env())), true);
  assert.equal(readyAnswer(phoneReady(state(), WEEKS, env({ have: lacking("s1"), fetching: true }))), null, "part-way through fetching");
});

// #184 B: the first saving on a phone, whatever the date; the notice's lower line; the fixed waiting phrase.
test("the first pass on a phone says so whatever the date; slipLine; waitWords", () => {
  const three = lacking("s1", "s2", "s3");
  const pr = { at: 9, of: 76, left: 68 };
  const first = phoneReady(state(), THREE, env({ have: three, fetching: true, progress: pr, first: true }));
  assert.equal(first.strip.tone, "amber", "three days out, but it is the first pass");
  assert.equal(first.strip.jp, "保存中");
  assert.equal(first.strip.text, "Saving tickets for no signal · 9 of 76");
  assert.equal(phoneReady(state(), THREE, env({ have: three, fetching: true, progress: pr })).strip, null, "not the first pass, three days out: as before");
  assert.equal(phoneReady(state(), THREE, env({ have: three, first: true })).strip, null, "only a running pass is said early");
  assert.equal(waitWords(60), "about a minute");
  assert.equal(waitWords(120), "about a minute");
  assert.equal(waitWords(121), "a few minutes");
  assert.deepEqual(slipLine(first), { jp: "保存中", text: "Saving 9 of 76", right: "about a minute", pct: 11 });
  assert.deepEqual(slipLine({ kind: "fetching", mode: "all", progress: { at: 50, of: 200, left: 150 } }), { jp: "保存中", text: "Saving 50 of 200", right: "a few minutes", pct: 25 });
  assert.deepEqual(slipLine({ kind: "ready", mode: "all", total: 76 }), { jp: "保存済", text: "All 76 saved. Close MAT whenever you like.", right: "", pct: null });
  assert.deepEqual(slipLine({ kind: "wait", mode: "all", n: 67 }), { jp: "圏外", text: "No signal. 67 come when signal is back.", right: "", pct: null });
  assert.equal(slipLine({ kind: "wait", mode: "open", n: 67 }), null, "Only when I open one: no lower line");
  assert.equal(slipLine({ kind: "failed", mode: "all", n: 3 }), null);
  assert.equal(slipLine(null), null);
});

test("#191: no signal with a boarding pass still in the airline's app says what MAT saved and where the pass is; with none due it stays plain", () => {
  const flight = (more) => STOPS.map((x) => (x.id === "sky00001" ? { ...x, tkLater: "boarding", ...more } : x));
  const m = phoneReady(state({ online: false, stops: flight() }), DAY12, env());
  assert.equal(m.kind, "ready-off");
  assert.equal(m.ext, true);
  assert.deepEqual(m.strip, { tone: "green", jp: "圏外", text: "No signal · plan and tickets saved here. Boarding pass: airline app" });
  assert.ok(!/everything/i.test(m.strip.text + m.aria));
  assert.equal(m.aria, "No signal. The plan and saved tickets are on this phone. The next boarding pass is in the airline’s app, not in MAT. Details");
  assert.match(youRow(m).small, /boarding pass is in the airline’s app/);
  // None due: today's words.
  const plain = phoneReady(state({ online: false }), DAY12, env());
  assert.equal(plain.ext, false);
  assert.equal(plain.strip.text, "No signal · everything is on this phone");
  assert.equal(plain.aria, "No signal. Everything is on this phone. Details");
  // A flight already past, or taken off the plan: plain too.
  assert.equal(phoneReady(state({ online: false, stops: flight({ date: "2037-12-11" }) }), DAY12, env()).ext, false);
  assert.equal(phoneReady(state({ online: false, stops: flight({ deleted: true }) }), DAY12, env()).ext, false);
  // Missing pictures keep their own warning.
  assert.equal(phoneReady(state({ online: false, stops: flight() }), DAY12, env({ have: lacking("s1") })).strip.tone, "red");
  // With signal the line never says "everything".
  assert.equal(phoneReady(state({ stops: flight() }), DAY12, env()).ext, false);
});

// ---- no answer while the phone itself reports a connection: never "No signal" ----

test("with a connection and no answer, the strip, the You row, the notice and the sheet say the trip sheet can't be reached", () => {
  const off = { online: false, hasNetwork: true };
  const at = (e, s = off) => phoneReady(state(s), WEEKS, env(e));
  const saved = at({});
  assert.deepEqual([saved.kind, saved.jp, saved.l1], ["ready-off", "", "Can’t reach the trip sheet · everything is on this phone"]);
  assert.equal(saved.aria, "Can’t reach the trip sheet. Everything is on this phone. Details");
  const three = at({ have: lacking("s1", "s2", "s3") });
  assert.deepEqual([three.kind, three.l1], ["wait", "3 pictures come when the trip sheet answers"]);
  assert.equal(at({ have: lacking("s1") }).l1, "1 picture comes when the trip sheet answers");
  assert.equal(at({ have: lacking("s1"), mode: "open" }).l1, "1 picture is not on this phone yet");
  assert.deepEqual(slipLine(three), { jp: "", text: "Can’t reach the trip sheet. 3 come when it answers.", right: "", pct: null });
  for (const m of [saved, three]) assert.doesNotMatch(JSON.stringify([m, slipLine(m), youRow(m), sheetFor(m)]), /[Nn]o signal now|No signal[.·" ]|圏外|Needs signal/);
  // The phone's own word that it has no network: as before.
  assert.equal(at({}, { online: false, hasNetwork: false }).l1, "No signal · everything is on this phone");
});
