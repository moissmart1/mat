/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// "Before we go" (Task 20), the pure part: the due line's wording, counted on
// the Toronto calendar, and the order of the open and done items. Every item
// here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { homeToday, dueLine, dueText, openTodos, doneTodos, isDone, plannerPending, tickedLine, isStale, showBeforeTab, tabName, untickOutcome, todoProblemHead, waitsOn, isMine, mineCount, waitLine, waitWords } from "../js/todos.js";

const item = (o) => ({ id: "1", item: "x", bookBy: "", status: "", note: "", link: "", claimedBy: "", tickedBy: "", tickedAt: "", done: false, ...o });

test("homeToday is the date on the Toronto calendar, whatever the instant's date in Japan", () => {
  // 2026-11-16 23:30 in Toronto is already Nov 17 in Japan and in UTC.
  assert.equal(homeToday(Date.parse("2026-11-17T04:30:00Z")), "2026-11-16");
  assert.equal(homeToday(Date.parse("2026-11-17T05:30:00Z")), "2026-11-17");
});

test("the due line: in N days, tomorrow, today, late; heavier within 3 days", () => {
  const today = "2026-11-16";
  assert.equal(dueText(dueLine("2026-12-05", today)), "by Sat Dec 5 · in 19 days");
  assert.equal(dueLine("2026-12-05", today).state, "later");
  assert.equal(dueLine("2026-12-05", today).strong, false);

  const d4 = dueLine("2026-11-20", today);
  assert.equal(dueText(d4), "by Fri Nov 20 · in 4 days");
  assert.equal(d4.strong, false);
  const d3 = dueLine("2026-11-19", today);
  assert.equal(dueText(d3), "by Thu Nov 19 · in 3 days");
  assert.equal(d3.state, "soon");
  assert.equal(d3.strong, true);

  const tomorrow = dueLine("2026-11-17", today);
  assert.equal(dueText(tomorrow), "by Tue Nov 17 · tomorrow");
  assert.equal(tomorrow.state, "tomorrow");
  assert.equal(tomorrow.strong, true);

  const now = dueLine("2026-11-16", today);
  assert.equal(dueText(now), "by Mon Nov 16 · today");
  assert.equal(now.state, "today");
  assert.equal(now.strong, true);

  const late1 = dueLine("2026-11-15", today);
  assert.equal(dueText(late1), "was due Sun Nov 15 · 1 day late");
  assert.equal(late1.state, "late");
  const late2 = dueLine("2026-11-14", today);
  assert.equal(dueText(late2), "was due Sat Nov 14 · 2 days late");
});

test("the due line counts whole calendar days across a month and a year end", () => {
  assert.equal(dueText(dueLine("2026-12-01", "2026-11-30")), "by Tue Dec 1 · tomorrow");
  assert.equal(dueText(dueLine("2027-01-02", "2026-12-31")), "by Sat Jan 2 · in 2 days");
});

test("no date, or a date that is not one, gives no due line", () => {
  for (const v of ["", null, undefined, "Dec 5", "2026-13-01", "2026-02-30", 42]) {
    assert.equal(dueLine(v, "2026-11-16"), null, String(v));
    assert.equal(dueText(dueLine(v, "2026-11-16")), "");
  }
});

test("open items: earliest book-by first, undated last, ties and undated in planner order; done ones left out", () => {
  const list = [
    item({ id: "1", bookBy: "" }),
    item({ id: "2", bookBy: "2026-12-01" }),
    item({ id: "3", bookBy: "2026-11-20" }),
    item({ id: "4", bookBy: "", tickedBy: "Mo", done: true }),
    item({ id: "5", bookBy: "" }),
    item({ id: "6", bookBy: "2026-12-01" }),
    item({ id: "7", bookBy: "2026-11-01", status: "Booked", done: true }),
    item({ id: "8", bookBy: "2026-11-02" }),
  ];
  assert.deepEqual(openTodos(list).map((t) => t.id), ["8", "3", "2", "6", "1", "5"]);
});

test("done items: ticked ones newest first, then the planner's own bookings in planner order", () => {
  const list = [
    item({ id: "1", status: "Booked" }),
    item({ id: "2", tickedBy: "Mo", tickedAt: "2026-11-20T10:00:00.000Z", status: "Booked" }),
    item({ id: "3" }),
    item({ id: "4", tickedBy: "Ajen", tickedAt: "2026-11-21T09:00:00.000Z" }),
    item({ id: "5", status: "booked (paid)" }),
  ];
  assert.deepEqual(doneTodos(list).map((t) => t.id), ["4", "2", "1", "5"]);
});

test("done is a tick or the planner saying booked; the planner is pending when a tick is not booked there yet", () => {
  assert.equal(isDone(item({})), false);
  assert.equal(isDone(item({ status: "Pending" })), false);
  assert.equal(isDone(item({ status: " booked " })), true);
  assert.equal(isDone(item({ tickedBy: "Mo" })), true);
  assert.equal(isDone(item({ done: true })), true);
  assert.equal(plannerPending(item({ tickedBy: "Mo", status: "Not booked" })), true);
  assert.equal(plannerPending(item({ tickedBy: "Mo", status: "Booked" })), false);
  assert.equal(plannerPending(item({ tickedBy: "Mo", status: "Not booked", pending: true })), false, "not while the tick is still on its way");
  assert.equal(plannerPending(item({ status: "Booked" })), false);
});

test("a tick on a Status the planner computes is done and never pending, and its line says the planner works it out", () => {
  const t = item({ tickedBy: "Mo", tickedAt: new Date(2026, 11, 3, 9, 30).toISOString(), status: "Not booked", plannerComputes: true });
  assert.equal(isDone(t), true);
  assert.equal(plannerPending(t), false);
  // Fix round 6a: past tense, true even after the formula is replaced (was: "The planner works this one out itself.").
  assert.equal(tickedLine(t), "Ticked by Mo. The planner worked this one out itself, so the app left it as it was.");
  assert.equal(tickedLine({ ...t, status: "Booked" }), "Ticked by Mo. The planner worked this one out itself, so the app left it as it was.");
});

test("the done line: who ticked it and the day (the phone's own calendar), or booked in the planner", () => {
  const at = new Date(2026, 11, 3, 9, 30).toISOString(); // Dec 3, 09:30 on this machine's clock
  assert.equal(tickedLine(item({ tickedBy: "Mo", tickedAt: at })), "済 Mo · Dec 3");
  assert.equal(tickedLine(item({ tickedBy: "Mo", tickedAt: "" })), "済 Mo");
  assert.equal(tickedLine(item({ status: "Booked" })), "Booked in the planner");
});

test("stale: never fetched, or fetched 60 minutes ago or more", () => {
  const now = Date.parse("2026-11-16T15:00:00Z");
  assert.equal(isStale("", now), true);
  assert.equal(isStale(undefined, now), true);
  assert.equal(isStale("not a time", now), true);
  assert.equal(isStale("2026-11-16T14:01:00Z", now), false);
  assert.equal(isStale("2026-11-16T14:00:00Z", now), true);
});

test("the Before tab shows: always before the trip once the list has loaded, from the first day only while something is open, never before the list has loaded", () => {
  // Before the trip: even with nothing open.
  assert.equal(showBeforeTab({ loaded: true, beforeTrip: true, openCount: 4 }), true);
  assert.equal(showBeforeTab({ loaded: true, beforeTrip: true, openCount: 0 }), true);
  // From the first day on: only while something is open.
  assert.equal(showBeforeTab({ loaded: true, beforeTrip: false, openCount: 1 }), true);
  assert.equal(showBeforeTab({ loaded: true, beforeTrip: false, openCount: 0 }), false);
  // The list has never loaded: no tab, whatever else is true.
  assert.equal(showBeforeTab({ loaded: false, beforeTrip: true, openCount: 3 }), false);
  assert.equal(showBeforeTab({ loaded: false, beforeTrip: false, openCount: 3 }), false);
  assert.equal(showBeforeTab({ loaded: false, beforeTrip: true, openCount: 0 }), false);
  assert.equal(showBeforeTab(), false);
});

test("the Before tab's accessible name carries the open count, and none at 0", () => {
  assert.equal(tabName(18), "Before we go, 18 open");
  assert.equal(tabName(1), "Before we go, 1 open");
  assert.equal(tabName(0), "Before we go");
  // #91: with the items waiting on this phone's person.
  assert.equal(tabName(5, 2), "Before we go, 5 open, 2 yours");
  assert.equal(tabName(5, 0), "Before we go, 5 open");
  assert.equal(tabName(0, 0), "Before we go");
});

test("the undo bar's line for each change to an item", async () => {
  const { changeText } = await import("../js/format.js");
  const it = { item: "Tea class" };
  assert.equal(changeText({ kind: "todo", action: "tick", item: it }), "Ticked off Tea class.");
  assert.equal(changeText({ kind: "todo", action: "claim", item: it }), "You’re on Tea class.");
  assert.equal(changeText({ kind: "todo", action: "takeover", item: it }), "Took over Tea class.");
  assert.equal(changeText({ kind: "todo", action: "unclaim", item: it }), "Handed back Tea class.");
  assert.equal(changeText({ kind: "todo", action: "undo", item: it }), "Undone.");
});

test("wave A 1: a Book Now problem's first line: number, row and a few words, each left out when missing", () => {
  assert.equal(todoProblemHead({ id: "4", row: 7, what: "Made-up item" }), "#4 · row 7 · Made-up item");
  assert.equal(todoProblemHead({ id: "4", row: null, what: "" }), "#4");
  assert.equal(todoProblemHead({ id: "", row: 7, what: "x" }), "row 7 · x");
  assert.equal(todoProblemHead({}), "A Book Now row");
  assert.equal(todoProblemHead(), "A Book Now row");
});

test("wave A 5: untickOutcome: pending, kept after a written tick, and nothing to say otherwise", () => {
  const written = item({ tickedBy: "Mo", status: "Booked", done: true });
  const off = (o) => ({ todo: item({ tickedBy: "", ...o }) });
  assert.equal(untickOutcome(written, { planner: "pending", ...off({ status: "Not booked" }) }), "pending");
  assert.equal(untickOutcome(written, { planner: "kept", ...off({ status: "Not booked" }) }), "kept");
  assert.equal(untickOutcome(written, { planner: "written", ...off({ status: "Not booked" }) }), null);
  assert.equal(untickOutcome(item({ tickedBy: "Mo", status: "Not booked" }), { planner: "kept", ...off({ status: "Not booked" }) }), null, "never written: nothing there to keep");
  assert.equal(untickOutcome(item({ tickedBy: "Mo", status: "Booked" }), { planner: "kept", ...off({ status: "Booked" }) }), null, "booked by hand before the tick: still booked, nothing to say");
  assert.equal(untickOutcome(item({ tickedBy: "Mo", status: "Booked", plannerComputes: true }), { planner: "kept", ...off({ status: "" }) }), null, "a computed Status");
  assert.equal(untickOutcome(item({ tickedBy: "" }), { planner: "pending", todo: item({ tickedBy: "Mo" }) }), null, "an undo that ticks again is no untick");
  assert.equal(untickOutcome(written, { planner: "pending" }), null);
  assert.equal(untickOutcome(null, null), null);
});

// ---------- #91: who each booking waits on (the planner's Who column) ----------

const PEOPLE = [{ name: "Mo" }, { name: "Ajen" }, { name: "Trenton" }];
const w = (who, people = PEOPLE) => waitsOn(item({ who }), people);
const NOBODY = { all: false, names: [] };

test("#91 waitsOn: one name in any case, two names, the everyone words, all three named; a stranger is dropped; empty is nobody", () => {
  assert.deepEqual(w("Ajen"), { all: false, names: ["Ajen"] });
  assert.deepEqual(w("  aJEN "), { all: false, names: ["Ajen"] });
  assert.deepEqual(w("Ajen and Mo"), { all: false, names: ["Ajen", "Mo"] });
  for (const two of ["Ajen, Mo", "Ajen & Mo", "Ajen + Mo", "Ajen/Mo", "ajen AND mo", "Ajen,Mo,ajen", "Ajen\nMo", "Ajen;Mo"]) assert.deepEqual(w(two), { all: false, names: ["Ajen", "Mo"] }, two);
  for (const all of ["Everyone", "everybody", "ALL", "All of us", "all  of   us", "all 3", "All three", "Mo, everyone"]) assert.deepEqual(w(all), { all: true, names: [] }, all);
  assert.deepEqual(w("Mo, Ajen and Trenton"), { all: true, names: [] }, "every person named is all of us");
  assert.deepEqual(w("Mo & Ajen & Trenton & Bob"), { all: true, names: [] });
  // Free text from the planner that is nobody's name is never printed.
  assert.deepEqual(w("Bob"), NOBODY);
  assert.deepEqual(w("Ajen and Bob"), { all: false, names: ["Ajen"] });
  assert.deepEqual(w("Moe"), NOBODY, "a name is matched whole, not by its start");
  assert.deepEqual(w("Andrea"), NOBODY, "the word and only splits as a word");
  assert.deepEqual(w("<b>Mo</b>"), NOBODY);
  for (const none of ["", "   ", undefined, null, 42, " , & / "]) assert.deepEqual(waitsOn(item({ who: none }), PEOPLE), NOBODY, String(none));
  assert.deepEqual(waitsOn(item({}), PEOPLE), NOBODY, "no Who column: nobody");
  // No people loaded yet: nobody can be matched, and no list is everyone.
  assert.deepEqual(w("Ajen", []), NOBODY);
  assert.deepEqual(waitsOn(item({ who: "Ajen" }), undefined), NOBODY);
  assert.deepEqual(w("everyone", []), { all: true, names: [] });
  assert.deepEqual(waitsOn(null, PEOPLE), NOBODY);
});

test("#91 isMine: open, and claimed by me, or claimed by nobody and waiting on me or on all of us", () => {
  const m = (o) => isMine(item(o), "Ajen", PEOPLE);
  assert.equal(m({ who: "Ajen" }), true);
  assert.equal(m({ who: "everyone" }), true);
  assert.equal(m({ who: "Mo and Ajen" }), true);
  assert.equal(m({ who: "Mo" }), false);
  assert.equal(m({ who: "" }), false);
  assert.equal(m({ who: "", claimedBy: "Ajen" }), true, "claimed by me");
  assert.equal(m({ who: "Mo", claimedBy: "Ajen" }), true, "I took it over");
  assert.equal(m({ who: "Ajen", claimedBy: "Trenton" }), false, "someone else is doing it");
  assert.equal(m({ who: "everyone", claimedBy: "Mo" }), false);
  assert.equal(m({ who: "Ajen", status: "Booked" }), false, "done in the planner");
  assert.equal(m({ who: "Ajen", tickedBy: "Mo" }), false, "ticked");
  assert.equal(m({ claimedBy: "Ajen", tickedBy: "Ajen" }), false);
  assert.equal(isMine(item({ who: "Ajen" }), "", PEOPLE), false, "nobody chosen on this phone");
  assert.equal(isMine(item({ who: "", claimedBy: "" }), "", PEOPLE), false);
  assert.equal(isMine(null, "Ajen", PEOPLE), false);
});

test("#91 mineCount: the open items that are mine (the picture's five slips on Ajen's phone: 2)", () => {
  const slips = [
    item({ id: "1", who: "Ajen" }),
    item({ id: "2", who: "Mo", claimedBy: "Mo" }),
    item({ id: "3", who: "Everyone" }),
    item({ id: "4", who: "Ajen", claimedBy: "Trenton" }),
    item({ id: "5" }),
    item({ id: "6", who: "Ajen", status: "Booked" }),
  ];
  assert.equal(mineCount(slips, "Ajen", PEOPLE), 2);
  assert.equal(mineCount(slips, "Mo", PEOPLE), 2, "Mo's own claim and everyone's");
  assert.equal(mineCount(slips, "Trenton", PEOPLE), 2, "the one he took over and everyone's");
  assert.equal(mineCount([], "Ajen", PEOPLE), 0);
  assert.equal(mineCount(undefined, "Ajen", PEOPLE), 0);
  assert.equal(mineCount([null, item({ who: "Ajen" })], "Ajen", PEOPLE), 1);
});

test("#91 waitLine: only when someone other than the one waited on is doing it", () => {
  const line = (o, me = "Ajen") => waitLine(item(o), me, PEOPLE);
  assert.equal(line({ who: "Ajen", claimedBy: "Trenton" }), "Waiting on you · Trenton’s doing it");
  assert.equal(line({ who: "Ajen", claimedBy: "Mo" }, "Mo"), "Waiting on Ajen · you’re doing it");
  assert.equal(line({ who: "Ajen", claimedBy: "Trenton" }, "Mo"), "Waiting on Ajen · Trenton’s doing it");
  assert.equal(line({ who: "everyone", claimedBy: "Mo" }), "Waiting on all of us · Mo’s doing it");
  assert.equal(line({ who: "Ajen and Mo", claimedBy: "Trenton" }, "Trenton"), "Waiting on Ajen and Mo · you’re doing it");
  assert.equal(line({ who: "Ajen and Mo", claimedBy: "Trenton" }, "Mo"), "Waiting on you and Ajen · Trenton’s doing it", "you first");
  assert.equal(line({ who: "Ajen and Mo", claimedBy: "Mo" }), "Waiting on you and Mo · Mo’s doing it", "the one doing it is not the only one waited on");
  // Nothing to say: nobody doing it, nobody waited on, or the one waited on is doing it.
  assert.equal(line({ who: "Ajen" }), "");
  assert.equal(line({ who: "", claimedBy: "Mo" }), "");
  assert.equal(line({ who: "Bob", claimedBy: "Mo" }), "");
  assert.equal(line({ who: "Ajen", claimedBy: "Ajen" }), "");
  assert.equal(line({ who: "ajen", claimedBy: "Ajen" }, "Mo"), "");
  assert.equal(waitLine(null, "Ajen", PEOPLE), "");
});

test("#91 waitWords: who it waits on in words for this phone, you first", () => {
  assert.equal(waitWords({ all: true, names: [] }, "Mo"), "all of us");
  assert.equal(waitWords({ all: false, names: ["Ajen"] }, "Ajen"), "you");
  assert.equal(waitWords({ all: false, names: ["Ajen"] }, "Mo"), "Ajen");
  assert.equal(waitWords({ all: false, names: ["Ajen", "Mo"] }, "Mo"), "you and Ajen");
  assert.equal(waitWords({ all: false, names: ["Ajen", "Mo", "Kai"] }, "Trenton"), "Ajen, Mo and Kai");
  assert.equal(waitWords({ all: false, names: [] }, "Mo"), "");
  assert.equal(waitWords(null, "Mo"), "");
});
