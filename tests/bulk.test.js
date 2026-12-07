/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// js/bulk.js: reading the list and matching dropped files to lines and stops.
// Everything is made up: people A, B and C, invented places, references and codes.
import test from "node:test";
import assert from "node:assert/strict";
import { keyPageLine, flightNumbers, parseCsv, parseList, listRefused, idsAtStart, rowsForFile, sortFiles, factsFor, seatFor, stopLabel, refUsable, nameHasRef, LIST_CUT, listTwice, newStopFrom, placeOf } from "../js/bulk.js";

const HEAD = "ticket_id,booking_key,start_date,start_time,end_date,end_time,type,title,provider,confirmation,traveler,ticket_ref,seat,holder,how_to_use,file_url,manage_url,deadline,deadline_what,notes,status,book_now_no,updated,added_by";
const COLS = HEAD.split(",");
const line = (o) => COLS.map((c) => {
  const v = o[c] === undefined ? "" : String(o[c]);
  return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}).join(",");
const csv = (rows) => [HEAD, ...rows.map(line)].join("\n");

const DAYS = Array.from({ length: 11 }, (_, i) => ({ date: "2037-12-" + String(10 + i).padStart(2, "0") }));
const STOPS = [
  { id: "s-aq", date: "2037-12-15", time: "13:00", title: "Sakuragawa Aquarium" },
  { id: "s-rw1", date: "2037-12-14", time: "11:00", title: "Hoshizora Ropeway, up" },
  { id: "s-rw2", date: "2037-12-17", time: "10:30", title: "Hoshizora Ropeway, night run" },
  { id: "s-mu", date: "2037-12-11", time: "10:00", title: "Aonami Museum" },
  { id: "s-tr1", date: "2037-12-12", time: "09:00", title: "Kitamine train" },
  { id: "s-tr2", date: "2037-12-12", time: "09:40", title: "Lunch stop" },
  { id: "s-ck", date: "2037-12-13", time: "15:00", title: "Check in at Mizuumi lodge" },
  { id: "s-fl", date: "2037-12-10", time: "08:00", title: "Flight out" },
  { id: "s-un", date: "2037-12-16", time: "", title: "Kumo garden" },
  { id: "s-gone", date: "2037-12-16", time: "12:00", title: "Removed one", deleted: true },
];
const PEOPLE = [{ name: "A" }, { name: "B" }, { name: "C" }];
const state = (more = {}) => ({ days: DAYS, stops: STOPS, people: PEOPLE, tickets: [], ...more });
const png = (key, name, extra = {}) => ({ key, name, kind: "image/png", pages: 1, sig: { mime: "image/png", w: 400, h: 400, size: 1000 + key.length, hash: "h-" + key }, ...extra });
const pdf = (key, name, pages, extra = {}) => ({ key, name, kind: "application/pdf", pages, sig: { mime: "image/jpeg", w: 900, h: 1200, size: 5000, hash: "p-" + key }, ...extra });
const R = (o) => ({ status: "active", traveler: "ALL", type: "activity", ...o });

// ---------- the list ----------

test("the CSV: quotes, commas and line breaks inside quotes, a doubled quote, a BOM, CRLF", () => {
  const t = "﻿a,b,c\r\n1,\"two, too\",\"line\nbreak\"\r\n\"say \"\"hi\"\"\",,x\r\n";
  assert.deepEqual(parseCsv(t), [["a", "b", "c"], ["1", "two, too", "line\nbreak"], ['say "hi"', "", "x"]]);
});

test("parseList: rows by column name; a BOM before the header; unknown columns ignored; blank lines skipped", () => {
  const t = "﻿" + HEAD + ",extra_col\nT001,,2037-12-15,13:00,,,activity,Sakuragawa Aquarium,Aqua Co,QX7781,ALL,,,A,,,,,,\"notes, with comma\",active,,,,zzz\n\n";
  const { rows, error } = parseList(t);
  assert.equal(error, null);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ticket_id, "T001");
  assert.equal(rows[0].start_date, "2037-12-15");
  assert.equal(rows[0].notes, "notes, with comma");
  assert.equal(rows[0].extra_col, "zzz");
});

test("parseList: a missing ticket_id or start_date column refuses the list with a sentence", () => {
  const noDate = parseList("ticket_id,title\nT001,Thing\n");
  assert.deepEqual(noDate.rows, []);
  assert.equal(noDate.error, listRefused("start_date"));
  assert.match(noDate.error, /start_date/);
  const noId = parseList("start_date,title\n2037-12-15,Thing\n");
  assert.equal(noId.error, listRefused("ticket_id"));
  assert.equal(parseList("").error, listRefused("ticket_id"));
});

test("a refused list: the files are matched without it", () => {
  const out = sortFiles({ files: [png("f1", "T001 aquarium.png")], rows: [R({ ticket_id: "T001", start_date: "2037-12-15", start_time: "13:00" })], listError: "refused", state: state() });
  assert.equal(out.items.length, 0);
  assert.equal(out.cards.length, 1);
  assert.equal(out.cards[0].kind, "norow");
  assert.deepEqual(out.cards[0].choices.map((c) => c.stop), ["s-aq"]);
});

// ---------- rule 1: ticket ids at the start of the name ----------

test("rule 1: the name starts with a ticket id, any case, then a space, _, - or .", () => {
  const rows = [R({ ticket_id: "T007" }), R({ ticket_id: "T070" }), R({ ticket_id: "T0071" })];
  assert.deepEqual(idsAtStart("T007 e-ticket.pdf", rows), ["T007"]);
  assert.deepEqual(idsAtStart("t007_x.png", rows), ["T007"]);
  assert.deepEqual(idsAtStart("T007-x.png", rows), ["T007"]);
  assert.deepEqual(idsAtStart("T007.pdf", rows), ["T007"]);
  assert.deepEqual(idsAtStart("T0071 x.pdf", rows), ["T0071"]);
  assert.deepEqual(idsAtStart("T007x.pdf", rows), []);
  assert.deepEqual(idsAtStart("my T007 x.pdf", rows), []);
});

test("rule 1: several ids at the start, space-separated, belong to every one of those lines", () => {
  const rows = [R({ ticket_id: "T009" }), R({ ticket_id: "T010" }), R({ ticket_id: "T011" })];
  assert.deepEqual(idsAtStart("T009 T010 T011 Some park order.png", rows), ["T009", "T010", "T011"]);
  assert.deepEqual(rowsForFile("T009 T010 T011 Some park order.png", rows).rows.map((r) => r.ticket_id), ["T009", "T010", "T011"]);
});

// ---------- rule 2: the reference in the name ----------

test("rule 2: a usable confirmation or ticket_ref as whole parts of the name, ignoring case and punctuation", () => {
  const rows = [R({ ticket_id: "T001", confirmation: "QX-77 81" }), R({ ticket_id: "T002", ticket_ref: "ZZ12" }), R({ ticket_id: "T003", ticket_ref: "KM-55021" })];
  assert.equal(rowsForFile("booking qx7781.pdf", rows).rows[0].ticket_id, "T001");
  assert.equal(rowsForFile("e_ticket_km55021.png", rows).rows[0].ticket_id, "T003");
  assert.equal(rowsForFile("e_ticket_km55021.png", rows).ref, "KM-55021");
  // Four characters are too few to trust.
  assert.equal(rowsForFile("zz12.png", rows).how, "none");
  // Inside a longer part of the name: not found.
  assert.equal(rowsForFile("xqx7781y.png", rows).how, "none");
});

// Fix round 1, C1: the reviewer's two cases. Neither may ever be sure.
test("C1: a placeholder reference ('E-ticket') never matches a file whose name has the word", () => {
  const rows = [R({ ticket_id: "T001", ticket_ref: "E-ticket", start_date: "2037-12-11", start_time: "10:00", title: "Museum" })];
  assert.equal(rowsForFile("Klook eticket aquarium.png", rows).how, "none");
  const out = sortFiles({ files: [png("f", "Klook eticket aquarium.png")], rows, state: state() });
  assert.equal(out.items.length, 0, "never sure");
  assert.equal(out.cards[0].kind, "norow");
});

test("C1: a short number ('61211') never matches a screenshot's date and time", () => {
  const stops = STOPS.concat([{ id: "s-cb", date: "2037-12-11", time: "15:00", title: "Coffee break" }]);
  const rows = [R({ ticket_id: "T002", confirmation: "61211", start_date: "2037-12-11", start_time: "14:00", title: "Something" })];
  assert.equal(rowsForFile("Screenshot 2037-12-11 at 09.30.15.png", rows).how, "none");
  const out = sortFiles({ files: [png("f", "Screenshot 2037-12-11 at 09.30.15.png")], rows, state: state({ stops }) });
  assert.equal(out.items.length, 0, "never sure");
  // Nor a long number that is the date, nor one stitched from the date and time.
  assert.equal(rowsForFile("Screenshot 2037-12-11 at 09.30.15.png", [R({ ticket_id: "T003", confirmation: "20371211" })]).how, "none");
  assert.equal(rowsForFile("Screenshot 2037 12 11 09 30 15.png", [R({ ticket_id: "T004", confirmation: "12110930" })]).how, "none");
});

test("C1: refUsable: 6+ with a letter and a digit, or 8+ digits; never a word, date, time or stamp", () => {
  for (const v of ["QZ48810", "GD-7700", "KM-55021", "AB12CD", "123456789", "QX-77 81"]) assert.equal(refUsable(v), true, v);
  for (const v of ["", "E-ticket", "QR code", "Mobile", "On app", "Confirmation", "Invoice", "Receipt", "Booking", "61211", "1234567", "2037-12-11", "20371211", "11122037", "12/11/2037", "09:30", "09.30.15", "0930pm", "IMG_1234", "IMG-20371211", "PXL_20371211_093015", "Screenshot 2037-12-11", "ticket01", "Booking 12", "11Dec2037", "2037dec11"]) assert.equal(refUsable(v), false, v);
});

test("C1: nameHasRef: whole parts only; a number as one whole part", () => {
  assert.equal(nameHasRef("Sky QZ-48810.png", "QZ48810"), true);
  assert.equal(nameHasRef("Sky QZ48810.png", "QZ-48810"), true);
  assert.equal(nameHasRef("SkyQZ48810.png", "QZ48810"), false);
  assert.equal(nameHasRef("Order 123456789.pdf", "123456789"), true);
  assert.equal(nameHasRef("Order 1234567890.pdf", "123456789"), false);
  assert.equal(nameHasRef("Order 12345 6789.pdf", "123456789"), false);
});

test("C1: a file found by its reference is a card that says so, its line's stop the first choice", () => {
  const rows = [R({ ticket_id: "T014", confirmation: "QZ48810", start_date: "2037-12-15", start_time: "13:00", title: "Aquarium" })];
  const out = sortFiles({ files: [png("f", "Aquarium QZ48810.png")], rows, state: state() });
  assert.equal(out.items.length, 0);
  const c = out.cards[0];
  assert.equal(c.kind, "ref");
  assert.equal(c.ask, "Its name has the reference of T014 · check it.");
  assert.equal(c.hint, "“QZ48810” is in the file’s name.");
  assert.deepEqual(c.choices.map((x) => [x.stop, x.who, x.rowIds]), [["s-aq", "", ["T014"]]]);
  assert.equal(c.onList, true);
  // Answered: in, as checked.
  const yes = sortFiles({ files: [png("f", "Aquarium QZ48810.png")], rows, state: state(), answers: new Map([["f#0", c.choices[0]]]) });
  assert.deepEqual(yes.items.map((i) => [i.stop, i.from]), [["s-aq", "card"]]);
  // A line whose stop is itself odd keeps that card, and says the reference too.
  const odd = sortFiles({ files: [png("g", "Boat QZ48810.png")], rows: [R({ ticket_id: "T019", confirmation: "QZ48810", start_date: "2037-12-16", start_time: "19:30", title: "Lantern boat" })], state: state() });
  assert.equal(odd.cards[0].kind, "nostop");
  assert.match(odd.cards[0].hint, /^Its name has the reference of T019 · check it\. /);
});

test("rule 2: several lines with the reference: the one whose traveler is named too; still several, odd", () => {
  const rows = [R({ ticket_id: "T014", confirmation: "AQ55501", traveler: "Avi" }), R({ ticket_id: "T015", confirmation: "AQ55501", traveler: "Bea" })];
  assert.equal(rowsForFile("AQ55501 bea.png", rows).rows[0].ticket_id, "T015");
  const both = rowsForFile("AQ55501.png", rows);
  assert.equal(both.how, "several");
  const out = sortFiles({ files: [png("f", "AQ55501.png")], rows: [R({ ticket_id: "T014", confirmation: "AQ55501", traveler: "A", start_date: "2037-12-15", start_time: "13:00" }), R({ ticket_id: "T015", confirmation: "AQ55501", traveler: "B", start_date: "2037-12-15", start_time: "13:00" })], state: state() });
  assert.equal(out.cards.length, 1);
  assert.equal(out.cards[0].kind, "several");
  assert.deepEqual(out.cards[0].choices.map((c) => [c.stop, c.who]), [["s-aq", "A"], ["s-aq", "B"]]);
});

test("rule 3: no line of the list: odd, offering the stops whose name the file shares", () => {
  const out = sortFiles({ files: [png("f", "hoshizora ropeway.png")], rows: [], state: state() });
  assert.equal(out.cards.length, 1);
  const c = out.cards[0];
  assert.equal(c.kind, "norow");
  assert.equal(c.ask, "Two stops have this name.");
  assert.equal(c.onList, false);
  assert.deepEqual(c.choices.map((x) => x.stop), ["s-rw1", "s-rw2"]);
  // Nothing shared: no choices, only another stop or out.
  assert.deepEqual(sortFiles({ files: [png("g", "IMG_7702.PNG")], state: state() }).cards[0].choices, []);
});

// ---------- a line to a stop ----------

test("the stop on the line's day nearest its time, within 90 minutes: sure", () => {
  const rows = [R({ ticket_id: "T001", start_date: "2037-12-15", start_time: "12:10", title: "Aquarium" })];
  const out = sortFiles({ files: [png("f", "T001 x.png")], rows, state: state() });
  assert.deepEqual(out.items.map((i) => [i.stop, i.who, i.pages, i.from]), [["s-aq", "", 1, "sure"]]);
  assert.equal(out.items[0].label, "T001 · Aquarium");
});

test("two stops close: a word of the title or provider settles it; otherwise odd, offering both", () => {
  const settled = sortFiles({ files: [png("f", "T001 x.png")], rows: [R({ ticket_id: "T001", start_date: "2037-12-12", start_time: "09:20", title: "Kitamine line", provider: "Rail Co" })], state: state() });
  assert.equal(settled.items[0].stop, "s-tr1");
  const odd = sortFiles({ files: [png("f", "T001 x.png")], rows: [R({ ticket_id: "T001", start_date: "2037-12-12", start_time: "09:20", title: "Something" })], state: state() });
  assert.equal(odd.items.length, 0);
  assert.equal(odd.cards[0].kind, "close");
  assert.deepEqual(odd.cards[0].choices.map((c) => c.stop), ["s-tr1", "s-tr2"]);
});

test("no stop that day near the time: odd, 'No stop on Day N at HH:MM', the one choice a stop to add from the line (or pick a stop, or leave it out)", () => {
  const out = sortFiles({ files: [png("f", "T019 lantern boat.png")], rows: [R({ ticket_id: "T019", start_date: "2037-12-16", start_time: "19:30", title: "Lantern boat" })], state: state() });
  const c = out.cards[0];
  assert.equal(c.kind, "nostop");
  assert.equal(c.ask, "No stop on Day 7 at 19:30.");
  assert.equal(c.short, "no stop on D7");
  assert.deepEqual(c.choices, [{ newStop: { date: "2037-12-16", time: "19:30", title: "Lantern boat" }, who: "", rowIds: ["T019"] }]);
  assert.equal(c.label, "T019 · Lantern boat");
});

test("an untimed stop counts only by name", () => {
  const out = sortFiles({ files: [png("f", "T020 x.png")], rows: [R({ ticket_id: "T020", start_date: "2037-12-16", start_time: "10:00", title: "Kumo garden entry" })], state: state() });
  assert.equal(out.items[0].stop, "s-un");
});

test("a date outside the trip's days: odd, 'not in the trip's days'", () => {
  const out = sortFiles({ files: [png("f", "T002 x.png")], rows: [R({ ticket_id: "T002", start_date: "2037-12-05", start_time: "10:00", title: "Before Japan" })], state: state() });
  assert.equal(out.cards[0].kind, "outside");
  assert.equal(out.cards[0].ask, "Not in the trip’s days.");
});

test("lodging: a line with no stay starting that night offers to add the stay (never a stop)", () => {
  const out = sortFiles({ files: [png("f", "T030 x.pdf")], rows: [R({ ticket_id: "T030", type: "lodging", start_date: "2037-12-13", end_date: "2037-12-16", start_time: "15:00", title: "Mizuumi lodge" })], state: state() });
  assert.equal(out.items.length, 0);
  assert.equal(out.cards[0].kind, "newstay");
  assert.equal(out.cards[0].ask, "A stay with no card yet: add it?");
  assert.equal(out.cards[0].hint, "The list dates it Dec 13, 3 nights. No stay in MAT has that night.");
  assert.deepEqual(out.cards[0].choices.map((c) => c.newStay), [{ name: "Mizuumi lodge", firstNight: "2037-12-13", lastNight: "2037-12-15" }]);
  assert.equal(out.cards[0].choices[0].stop, undefined);
});

test("a status other than active (or empty) is left out and listed", () => {
  const rows = [R({ ticket_id: "T040", status: "cancelled", start_date: "2037-12-15", start_time: "13:00" }), R({ ticket_id: "T041", status: "", start_date: "2037-12-15", start_time: "13:00" })];
  const out = sortFiles({ files: [png("f", "T040 x.png"), png("g", "T041 x.png")], rows, state: state() });
  assert.deepEqual(out.out.map((o) => [o.kind, o.why]), [["inactive", "on the list as cancelled"]]);
  assert.deepEqual(out.items.map((i) => i.rowIds), [["T041"]]);
});

test("traveler: a first name on the trip makes the ticket that person's; ALL or empty is for everyone", () => {
  const rows = ["A", "b", "ALL", ""].map((t, i) => R({ ticket_id: "T05" + i, traveler: t, start_date: "2037-12-15", start_time: "13:00", title: "Aquarium" }));
  const files = rows.map((r, i) => png("f" + i, r.ticket_id + " aquarium.png"));
  const out = sortFiles({ files, rows, state: state() });
  assert.deepEqual(out.items.map((i) => i.who), ["A", "B", "", ""]);
});

test("traveler: a name not on the trip is a card (for everyone, or out)", () => {
  const out = sortFiles({ files: [png("f", "T060 x.png")], rows: [R({ ticket_id: "T060", traveler: "Dee", start_date: "2037-12-15", start_time: "13:00" })], state: state() });
  assert.equal(out.cards[0].kind, "stranger");
  assert.deepEqual(out.cards[0].choices.map((c) => [c.stop, c.who]), [["s-aq", ""]]);
});

test("a file that is not a PDF, PNG or JPG is 'not a ticket file', left out", () => {
  const out = sortFiles({ files: [{ key: "i", name: "T001 cal.ics", kind: null, pages: 0 }, { key: "e", name: "mail.eml", kind: null }], rows: [R({ ticket_id: "T001", start_date: "2037-12-15", start_time: "13:00" })], state: state() });
  assert.deepEqual(out.out.map((o) => [o.kind, o.why]), [["notTicket", "not a ticket file"], ["notTicket", "not a ticket file"]]);
  assert.equal(out.items.length + out.cards.length, 0);
});

test("one line, several files: every picture or PDF goes to the same stop; the .ics is not a ticket file", () => {
  const rows = [R({ ticket_id: "T001", start_date: "2037-12-15", start_time: "13:00", title: "Aquarium" })];
  const files = [png("a", "T001 tickets.png"), pdf("b", "T001 invoice.pdf", 1), pdf("c", "T001 email.pdf", 2), { key: "d", name: "T001 calendar.ics", kind: null }];
  const out = sortFiles({ files, rows, state: state() });
  assert.deepEqual(out.items.map((i) => [i.file.key, i.stop, i.pages]), [["c", "s-aq", 2], ["b", "s-aq", 1], ["a", "s-aq", 1]]);
  assert.deepEqual(out.out.map((o) => [o.file.key, o.kind]), [["d", "notTicket"]]);
  assert.equal(out.quiet, 0);
});

test("several ids, all on one stop: attached once there", () => {
  const rows = ["T009", "T010", "T011"].map((id) => R({ ticket_id: id, start_date: "2037-12-16", start_time: "11:00", title: "Kumo garden" }));
  const out = sortFiles({ files: [png("f", "T009 T010 T011 Some park order.png")], rows, state: state() });
  assert.deepEqual(out.items.map((i) => [i.stop, i.rowIds, i.who]), [["s-un", ["T009", "T010", "T011"], ""]]);
});

test("several ids, one per person on one stop: one picture there, for everyone", () => {
  const rows = ["A", "B", "C"].map((t, i) => R({ ticket_id: "T01" + i, traveler: t, start_date: "2037-12-15", start_time: "13:00" }));
  const out = sortFiles({ files: [png("f", "T010 T011 T012 aquarium.png")], rows, state: state() });
  assert.deepEqual(out.items.map((i) => [i.stop, i.who]), [["s-aq", ""]]);
});

test("several ids on different stops: attached to each, counting toward each stop's limit", () => {
  const rows = [R({ ticket_id: "T003", start_date: "2037-12-10", start_time: "08:00", title: "Flight" }), R({ ticket_id: "T024", start_date: "2037-12-14", start_time: "11:00", title: "Ropeway" })];
  const tickets = Array.from({ length: 8 }, (_, i) => ({ id: "x" + i, stop: "s-rw1" }));
  const out = sortFiles({ files: [pdf("f", "T003 T024 Some airline eTicket.pdf", 2)], rows, state: state() });
  assert.deepEqual(out.items.map((i) => [i.stop, i.key, i.pages]), [["s-fl", "f#0", 2], ["s-rw1", "f#1", 2]]);
  assert.equal(out.after, 4);
  // The second stop already full: that placement alone becomes a card.
  const full = sortFiles({ files: [pdf("f", "T003 T024 Some airline eTicket.pdf", 2)], rows, state: state({ tickets }) });
  assert.deepEqual(full.items.map((i) => i.stop), ["s-fl"]);
  assert.equal(full.cards[0].kind, "limit");
  assert.equal(full.cards[0].short, "stop full, 8 of 8");
});

test("several ids on different stops, all one person's: that person's file on each stop (C1); different people: a card (one stop only)", () => {
  const rows = [R({ ticket_id: "T003", traveler: "A", start_date: "2037-12-10", start_time: "08:00" }), R({ ticket_id: "T024", traveler: "A", start_date: "2037-12-14", start_time: "11:00" })];
  const out = sortFiles({ files: [png("f", "T003 T024 x.png")], rows, state: state() });
  assert.equal(out.cards.length, 0);
  assert.deepEqual(out.items.map((i) => [i.stop, i.who, i.rowIds]), [["s-fl", "A", ["T003"]], ["s-rw1", "A", ["T024"]]]);
  const mixed = [rows[0], { ...rows[1], traveler: "B" }];
  const card = sortFiles({ files: [png("f", "T003 T024 x.png")], rows: mixed, state: state() });
  assert.equal(card.items.length, 0);
  assert.equal(card.cards[0].kind, "split");
  assert.deepEqual(card.cards[0].choices.map((c) => [c.stop, c.who, c.rowIds]), [["s-fl", "A", ["T003"]], ["s-rw1", "B", ["T024"]]]);
});

// ---------- already there, limits ----------

test("a file already on its stop is 既 already there, left out; so is the same file dropped twice", () => {
  const rows = [R({ ticket_id: "T006", start_date: "2037-12-11", start_time: "10:00", title: "Museum" })];
  const there = sortFiles({ files: [png("f", "T006 museum.png")], rows, state: state(), isThere: (k, stop) => k === "f" && stop === "s-mu" });
  assert.deepEqual(there.out.map((o) => [o.kind, o.stop]), [["there", "s-mu"]]);
  assert.equal(there.items.length, 0);
  const twice = sortFiles({ files: [png("f", "T006 museum.png"), { ...png("f", "T006 museum copy.png"), key: "g" }], rows, state: state() });
  assert.equal(twice.items.length, 1);
  assert.equal(twice.out[0].kind, "there");
});

test("limits: 8 pictures per stop, counting PDF pages; a file that breaks it is a card 'N pages, M fit'", () => {
  const rows = [R({ ticket_id: "T012", start_date: "2037-12-12", start_time: "09:00", title: "Kitamine pass" })];
  const tickets = [{ id: "a", stop: "s-tr1" }, { id: "b", stop: "s-tr1" }, { id: "g", stop: "s-tr1", gone: true }];
  const out = sortFiles({ files: [pdf("f", "T012 pass.pdf", 11)], rows, state: state({ tickets }) });
  assert.equal(out.items.length, 0);
  const c = out.cards[0];
  assert.equal(c.kind, "limit");
  assert.equal(c.short, "11 pages, 6 fit");
  assert.deepEqual(c.choices.map((x) => [x.stop, x.pages]), [["s-tr1", 6]]);
  assert.equal(out.now, 2);
  // Answered "First 6 pages": in, with 6.
  const yes = sortFiles({ files: [pdf("f", "T012 pass.pdf", 11)], rows, state: state({ tickets }), answers: new Map([["f#0", { stop: "s-tr1", who: "", rowIds: ["T012"], pages: 6 }]]) });
  assert.deepEqual(yes.items.map((i) => [i.stop, i.pages]), [["s-tr1", 6]]);
  assert.equal(yes.after, 8);
});

test("limits: 120 pictures per trip", () => {
  const tickets = Array.from({ length: 119 }, (_, i) => ({ id: "t" + i, stop: "s-fl" }));
  const rows = [R({ ticket_id: "T001", start_date: "2037-12-15", start_time: "13:00" }), R({ ticket_id: "T002", start_date: "2037-12-15", start_time: "13:00" })];
  const out = sortFiles({ files: [png("a", "T001 a.png"), png("b", "T002 b.png")], rows, state: state({ tickets }) });
  assert.equal(out.items.length, 1);
  assert.equal(out.cards[0].kind, "limit");
  assert.match(out.cards[0].short, /trip full/);
  assert.equal(out.after, 120);
});

// ---------- answers, counts, facts ----------

test("answers: a card answered goes in as checked; left out is listed with the card's reason", () => {
  const rows = [R({ ticket_id: "T019", start_date: "2037-12-16", start_time: "19:30", title: "Lantern boat" })];
  const files = [png("f", "T019 x.png"), png("g", "IMG_7702.PNG")];
  const answers = new Map([["f#0", { out: true }], ["g#0", { stop: "s-rw2", who: "", rowIds: [] }]]);
  const out = sortFiles({ files, rows, state: state(), answers });
  assert.deepEqual(out.items.map((i) => [i.stop, i.from]), [["s-rw2", "card"]]);
  assert.deepEqual(out.out.map((o) => [o.label, o.why]), [["T019 · Lantern boat", "left out: no stop on D7"]]);
  assert.equal(out.cards.length, 0);
});

test("answers: a sure line changed in the untied list (another stop, for one person, or out)", () => {
  const rows = [R({ ticket_id: "T001", start_date: "2037-12-15", start_time: "13:00" })];
  const moved = sortFiles({ files: [png("f", "T001 x.png")], rows, state: state(), answers: new Map([["f#0", { stop: "s-mu", who: "B", rowIds: ["T001"] }]]) });
  assert.deepEqual(moved.items.map((i) => [i.stop, i.who, i.from]), [["s-mu", "B", "sure"]]);
  const out = sortFiles({ files: [png("f", "T001 x.png")], rows, state: state(), answers: new Map([["f#0", { out: true }]]) });
  assert.equal(out.items.length, 0);
  assert.equal(out.out[0].why, "left out");
});

test("lines of the list with no file are counted quietly, never cards", () => {
  const rows = ["T001", "T002", "T003"].map((id) => R({ ticket_id: id, start_date: "2037-12-15", start_time: "13:00" }));
  const out = sortFiles({ files: [png("f", "T001 x.png")], rows, state: state() });
  assert.equal(out.quiet, 2);
  assert.equal(out.cards.length, 0);
});

test("a deleted stop is never matched or offered", () => {
  const out = sortFiles({ files: [png("f", "T001 x.png")], rows: [R({ ticket_id: "T001", start_date: "2037-12-16", start_time: "12:00", title: "Removed one" })], state: state() });
  assert.equal(out.items.length, 0);
  assert.ok(!out.cards[0].choices.some((c) => c.stop === "s-gone"));
});

test("facts: the stop's empty ticket fields from the line, never overwriting; a person's seat on their picture", () => {
  const rows = [
    R({ ticket_id: "T001", confirmation: "QX7781", holder: "A", seat: "Car 3 7A-C" }),
    R({ ticket_id: "T002", ticket_ref: "KM55021", holder: "B", seat: "12B", traveler: "B" }),
  ];
  const stops = [{ id: "s1", tkRef: "", tkName: "Already", tkSeat: "" }, { id: "s2" }];
  const items = [{ stop: "s1", who: "", rowIds: ["T001"] }, { stop: "s2", who: "B", rowIds: ["T002"] }];
  // Fix round 1, M6: a person's line gives the stop only its reference, never the name on it.
  assert.deepEqual(factsFor(items, rows, stops), { s1: { tkRef: "QX7781", tkSeat: "Car 3 7A-C" }, s2: { tkRef: "KM55021" } });
  assert.equal(seatFor(items[1], rows), "12B");
  assert.equal(seatFor(items[0], rows), "");
});

test("M6: persons' lines with different references give the stop none; a line for everyone wins", () => {
  const rows = [R({ ticket_id: "T1", confirmation: "AA11111", traveler: "A", holder: "A" }), R({ ticket_id: "T2", confirmation: "BB22222", traveler: "B", holder: "B" }), R({ ticket_id: "T3", confirmation: "CC33333", holder: "Lead" })];
  const stops = [{ id: "s1" }];
  assert.deepEqual(factsFor([{ stop: "s1", who: "A", rowIds: ["T1"] }, { stop: "s1", who: "B", rowIds: ["T2"] }], rows, stops), {});
  assert.deepEqual(factsFor([{ stop: "s1", who: "A", rowIds: ["T1"] }, { stop: "s1", who: "", rowIds: ["T3"] }], rows, stops), { s1: { tkRef: "CC33333", tkName: "Lead" } });
});

test("M1: the only stop near the time, with no word shared and over half an hour off, is a card", () => {
  const at = (time, title) => sortFiles({ files: [png("f", "T001 x.png")], rows: [R({ ticket_id: "T001", start_date: "2037-12-11", start_time: time, title })], state: state() });
  const far = at("11:00", "Bus");
  assert.equal(far.items.length, 0);
  assert.equal(far.cards[0].kind, "far");
  assert.equal(far.cards[0].ask, "Is it this stop?");
  assert.equal(far.cards[0].hint, "Day 2: the list says 11:00, the stop is at 10:00.");
  assert.deepEqual(far.cards[0].choices.map((c) => c.stop), ["s-mu"]);
  assert.deepEqual(at("10:20", "Bus").items.map((i) => i.stop), ["s-mu"]);
  assert.deepEqual(at("11:00", "Museum visit").items.map((i) => i.stop), ["s-mu"]);
});

test("M2: a quote inside a plain cell is a plain character; a list cut inside a quote is said", () => {
  assert.deepEqual(parseCsv('1,x"y,z\n2,w'), [["1", 'x"y', "z"], ["2", "w"]]);
  const ok = parseList(HEAD + "\n" + 'T001,,2037-12-15,13:00,,,activity,Bob\'s "big" boat,,,ALL\nT002,,2037-12-15,14:00\n');
  assert.deepEqual(ok.rows.map((r) => [r.ticket_id, r.title]), [["T001", 'Bob\'s "big" boat'], ["T002", ""]]);
  assert.deepEqual(ok.warn, []);
  const cut = parseList(HEAD + "\nT001,,2037-12-15,13:00,,,activity,\"never closed\nT002,,2037-12-15,14:00\n");
  assert.deepEqual(cut.warn, [LIST_CUT]);
});

test("M3: a ticket_id twice: the first line is used and it is said", () => {
  const t = csv([R({ ticket_id: "T005", start_date: "2037-12-15", title: "First" }), R({ ticket_id: "T005", start_date: "2037-12-16", title: "Second" }), R({ ticket_id: "T006", start_date: "2037-12-15" })]);
  const got = parseList(t);
  assert.deepEqual(got.rows.map((r) => [r.ticket_id, r.title]), [["T005", "First"], ["T006", ""]]);
  assert.deepEqual(got.warn, [listTwice(["T005"])]);
  assert.equal(listTwice(["T005"]), "T005 is on the list twice; only its first line is used.");
});

test("M5: already there is per person: two people's codes with the same first page both go in", () => {
  const rows = [R({ ticket_id: "T1", traveler: "A", start_date: "2037-12-15", start_time: "13:00" }), R({ ticket_id: "T2", traveler: "B", start_date: "2037-12-15", start_time: "13:00" })];
  const same = { mime: "image/jpeg", w: 900, h: 1200, size: 5000, hash: "cover" };
  const files = [pdf("a", "T1 a.pdf", 2, { sig: same }), pdf("b", "T2 b.pdf", 2, { sig: same })];
  const out = sortFiles({ files, rows, state: state() });
  assert.deepEqual(out.items.map((i) => i.who), ["A", "B"]);
  // The stop has A's: only A's is already there.
  const there = sortFiles({ files, rows, state: state(), isThere: (k, stop, who) => stop === "s-aq" && who === "A" });
  assert.deepEqual(there.items.map((i) => i.who), ["B"]);
  assert.deepEqual(there.out.map((o) => o.kind), ["there"]);
});

test("M9: a cut PDF carries which limit cut it", () => {
  const rows = [R({ ticket_id: "T012", start_date: "2037-12-12", start_time: "09:00", title: "Kitamine pass" })];
  const stopFull = sortFiles({ files: [pdf("f", "T012 pass.pdf", 11)], rows, state: state({ tickets: [{ id: "a", stop: "s-tr1" }] }) });
  assert.equal(stopFull.cards[0].choices[0].cut, "stop");
  const ans = new Map([["f#0", stopFull.cards[0].choices[0]]]);
  assert.equal(sortFiles({ files: [pdf("f", "T012 pass.pdf", 11)], rows, state: state({ tickets: [{ id: "a", stop: "s-tr1" }] }), answers: ans }).items[0].cut, "stop");
  const tickets = Array.from({ length: 117 }, (_, i) => ({ id: "t" + i, stop: "s-fl" }));
  const tripFull = sortFiles({ files: [pdf("f", "T012 pass.pdf", 5)], rows, state: state({ tickets }) });
  assert.equal(tripFull.cards[0].choices[0].cut, "trip");
  assert.equal(tripFull.cards[0].choices[0].pages, 3);
});

test("stopLabel: day number, weekday and time, title", () => {
  assert.deepEqual(stopLabel(STOPS[1], DAYS), { d: "D5", when: "Mon 11:00", title: "Hoshizora Ropeway, up" });
});

// ---------- a stay's booking (S2 鍵札) ----------

import { stayFactsFor, newStayFrom, spanOf, placeKey } from "../js/bulk.js";

const STAYS = [
  { id: "y-tsb", name: "Tsubame-so Guest House", nameJp: "つばめ荘", firstNight: "2037-12-10", lastNight: "2037-12-12" },
  { id: "y-riv", name: "Ryokan by the river", firstNight: "2037-12-13", lastNight: "2037-12-14" },
  { id: "y-gone", name: "Removed inn", firstNight: "2037-12-15", lastNight: "2037-12-15", deleted: true },
];
const L = (o) => R({ type: "lodging", ...o });

test("lodging: the one live stay starting that night is sure, on the stay; its order is the first night, 15:00", () => {
  const rows = [L({ ticket_id: "T014", start_date: "2037-12-10", end_date: "2037-12-13", title: "Something else", provider: "Agency" }), R({ ticket_id: "T001", start_date: "2037-12-10", start_time: "08:00", title: "Flight out" })];
  const out = sortFiles({ files: [pdf("f", "T014 Confirmation.pdf", 2), png("g", "T001 boarding.png")], rows, state: state({ stays: STAYS }) });
  assert.deepEqual(out.cards, []);
  assert.deepEqual(out.items.map((i) => [i.stay, i.stop, i.pages]), [[undefined, "s-fl", 1], ["y-tsb", undefined, 2]]);
  assert.equal(placeKey(out.items[1]), "stay:y-tsb");
});

test("lodging: two stays start that night; the name settles it, else a card offering both", () => {
  const two = [...STAYS, { id: "y-two", name: "Hilltop hostel", firstNight: "2037-12-10", lastNight: "2037-12-10" }];
  const named = sortFiles({ files: [png("f", "T014 x.png")], rows: [L({ ticket_id: "T014", start_date: "2037-12-10", title: "Hilltop hostel booking" })], state: state({ stays: two }) });
  assert.deepEqual(named.items.map((i) => i.stay), ["y-two"]);
  const odd = sortFiles({ files: [png("f", "T014 x.png")], rows: [L({ ticket_id: "T014", start_date: "2037-12-10", title: "Somewhere" })], state: state({ stays: two }) });
  assert.equal(odd.cards[0].kind, "stays");
  assert.equal(odd.cards[0].ask, "Two stays start that night.");
  assert.deepEqual(odd.cards[0].choices.map((c) => c.stay), ["y-tsb", "y-two"]);
  // Answered: it goes in on the chosen stay.
  const answered = sortFiles({ files: [png("f", "T014 x.png")], rows: [L({ ticket_id: "T014", start_date: "2037-12-10", title: "Somewhere" })], state: state({ stays: two }), answers: new Map([["f#0", { stay: "y-two", who: "", rowIds: ["T014"] }]]) });
  assert.deepEqual(answered.items.map((i) => [i.stay, i.from]), [["y-two", "card"]]);
});

test("lodging outside the trip's days and a removed stay: the add-it card, one night; no name or date offers nothing", () => {
  const out = sortFiles({ files: [png("f", "T030 airport-inn.pdf")], rows: [L({ ticket_id: "T030", start_date: "2037-12-08", end_date: "2037-12-09", title: "Lakeside Airport Inn" })], state: state({ stays: STAYS }) });
  assert.equal(out.cards[0].kind, "newstay");
  assert.equal(out.cards[0].hint, "The list dates it Dec 8, one night. No stay in MAT has that night.");
  assert.deepEqual(out.cards[0].choices[0].newStay, { name: "Lakeside Airport Inn", firstNight: "2037-12-08", lastNight: "2037-12-08" });
  const removed = sortFiles({ files: [png("f", "T031 x.png")], rows: [L({ ticket_id: "T031", start_date: "2037-12-15", title: "Removed inn" })], state: state({ stays: STAYS }) });
  assert.equal(removed.cards[0].kind, "newstay", "a removed stay is never matched");
  const noName = sortFiles({ files: [png("f", "T032 x.png")], rows: [L({ ticket_id: "T032", start_date: "2037-12-08" })], state: state({ stays: STAYS }) });
  assert.deepEqual(noName.cards[0].choices, []);
  // Answered with the new stay: it goes in as newStay, ordered by its first night.
  const add = sortFiles({ files: [png("f", "T030 airport-inn.pdf")], rows: [L({ ticket_id: "T030", start_date: "2037-12-08", title: "Lakeside Airport Inn" })], state: state({ stays: STAYS }), answers: new Map([["f#0", { newStay: { name: "Lakeside Airport Inn", firstNight: "2037-12-08", lastNight: "2037-12-08" }, who: "", rowIds: ["T030"] }]]) });
  assert.equal(add.items[0].newStay.name, "Lakeside Airport Inn");
  assert.equal(add.items[0].stop, undefined);
});

test("newStayFrom and spanOf: the name (80 letters), first and last night; the dates in short", () => {
  assert.deepEqual(newStayFrom({ provider: "Inn Co", start_date: "2037-12-13", end_date: "2037-12-16" }), { name: "Inn Co", firstNight: "2037-12-13", lastNight: "2037-12-15" });
  assert.equal(newStayFrom({ title: "x".repeat(90), start_date: "2037-12-13" }).name.length, 80);
  assert.deepEqual(newStayFrom({ title: "Inn", start_date: "2037-12-13", end_date: "2037-12-13" }), { name: "Inn", firstNight: "2037-12-13", lastNight: "2037-12-13" });
  assert.equal(newStayFrom({ title: "Inn", start_date: "soon" }), null);
  assert.equal(newStayFrom({ start_date: "2037-12-13" }), null);
  assert.equal(spanOf({ firstNight: "2037-12-13", lastNight: "2037-12-14" }), "Dec 13 to 15");
  assert.equal(spanOf({ firstNight: "2037-12-30", lastNight: "2038-01-01" }), "Dec 30 to Jan 2");
});

test("a stay's limit: 8 pictures per stay; the trip's 120 shared; already there on the stay", () => {
  const tickets = Array.from({ length: 7 }, (_, i) => ({ id: "k" + i, stop: "", stay: "y-tsb", who: "", mime: "image/png", w: 1, h: 1, size: 1 }));
  const out = sortFiles({ files: [pdf("f", "T014 Confirmation.pdf", 3)], rows: [L({ ticket_id: "T014", start_date: "2037-12-10", title: "Tsubame" })], state: state({ stays: STAYS, tickets }) });
  assert.equal(out.cards[0].kind, "limit");
  assert.equal(out.cards[0].hint, "A stay holds 8 pictures; Tsubame-so Guest House has 7.");
  assert.deepEqual(out.cards[0].choices.map((c) => [c.stay, c.pages, c.cut]), [["y-tsb", 1, "stay"]]);
  // A stop's 8 are its own: the stay's pictures never count on a stop.
  const stopOut = sortFiles({ files: [png("g", "T001 x.png")], rows: [R({ ticket_id: "T001", start_date: "2037-12-10", start_time: "08:00", title: "Flight out" })], state: state({ stays: STAYS, tickets }) });
  assert.equal(stopOut.items.length, 1);
  // isThere is asked with the stay as the place.
  const asked = [];
  const there = sortFiles({ files: [png("f", "T014 x.png")], rows: [L({ ticket_id: "T014", start_date: "2037-12-10", title: "Tsubame" })], state: state({ stays: STAYS }), isThere: (k, stopId, who, place) => { asked.push([k, stopId, who, place]); return true; } });
  assert.deepEqual(asked, [["f", "", "", { stay: "y-tsb" }]]);
  assert.deepEqual(there.out.map((o) => [o.kind, o.stay]), [["there", "y-tsb"]]);
});

test("stayFactsFor: tkRef from the confirmation else ticket_ref, tkName from the holder, only where the stay's is empty", () => {
  const rows = [L({ ticket_id: "T014", confirmation: "TSB-4827-KQ", holder: "M. EXAMPLE" }), L({ ticket_id: "T021", ticket_ref: "RIV-1", holder: "" })];
  const items = [{ stay: "y-tsb", rowIds: ["T014"] }, { stay: "y-riv", rowIds: ["T021"] }, { stop: "s-fl", rowIds: ["T014"] }];
  assert.deepEqual(stayFactsFor(items, rows, STAYS), { "y-tsb": { tkRef: "TSB-4827-KQ", tkName: "M. EXAMPLE" }, "y-riv": { tkRef: "RIV-1" } });
  const filled = STAYS.map((x) => (x.id === "y-tsb" ? { ...x, tkRef: "MINE" } : x));
  assert.deepEqual(stayFactsFor(items, rows, filled)["y-tsb"], { tkName: "M. EXAMPLE" });
  // The stops' facts never take a stay's line.
  assert.deepEqual(factsFor([{ stay: "y-tsb", rowIds: ["T014"] }], rows, STOPS), {});
});

test("lodging: a line dated the second night of a 3-night stay is on that stay, not an add card; a date no stay covers still gets the card; a stay starting that date wins", () => {
  const three = [{ id: "y-three", name: "Pine Lodge", firstNight: "2037-12-10", lastNight: "2037-12-12" }];
  const mid = sortFiles({ files: [png("f", "T040 x.png")], rows: [L({ ticket_id: "T040", start_date: "2037-12-11", title: "Pine Lodge extension" })], state: state({ stays: three }) });
  assert.deepEqual(mid.cards, []);
  assert.deepEqual(mid.items.map((i) => i.stay), ["y-three"]);
  const last = sortFiles({ files: [png("f", "T041 x.png")], rows: [L({ ticket_id: "T041", start_date: "2037-12-12", title: "Anything" })], state: state({ stays: three }) });
  assert.deepEqual(last.items.map((i) => i.stay), ["y-three"], "the last night is covered too");
  const after = sortFiles({ files: [png("f", "T042 x.png")], rows: [L({ ticket_id: "T042", start_date: "2037-12-13", title: "Elsewhere inn" })], state: state({ stays: three }) });
  assert.equal(after.cards[0].kind, "newstay");
  assert.equal(after.items.length, 0);
  const both = [...three, { id: "y-new", name: "Cedar Inn", firstNight: "2037-12-11", lastNight: "2037-12-13" }];
  const wins = sortFiles({ files: [png("f", "T043 x.png")], rows: [L({ ticket_id: "T043", start_date: "2037-12-11", title: "Booking" })], state: state({ stays: both }) });
  assert.deepEqual(wins.cards, []);
  assert.deepEqual(wins.items.map((i) => i.stay), ["y-new"]);
});

// ---------- a stop to add (bulk C) ----------

test("newStopFrom: a trip day and a name; no time; a bad time; no name; a day outside the trip; 80 letters", () => {
  assert.deepEqual(newStopFrom(R({ ticket_id: "T010", start_date: "2037-12-16", start_time: "16:30", title: "  Lantern boat " }), DAYS), { date: "2037-12-16", time: "16:30", title: "Lantern boat" });
  assert.deepEqual(newStopFrom(R({ ticket_id: "T010", start_date: "2037-12-16", start_time: "", title: "Lantern boat" }), DAYS), { date: "2037-12-16", time: "", title: "Lantern boat" });
  for (const bad of ["7pm", "24:00", "9:30", "16:30:00", "ab:cd"]) assert.equal(newStopFrom(R({ start_date: "2037-12-16", start_time: bad, title: "Lantern boat" }), DAYS).time, "", bad);
  assert.equal(newStopFrom(R({ start_date: "2037-12-16", start_time: "16:30", title: "", provider: "Boat Co" }), DAYS).title, "Boat Co");
  assert.equal(newStopFrom(R({ start_date: "2037-12-16", start_time: "16:30", title: "  ", provider: "" }), DAYS), null);
  assert.equal(newStopFrom(R({ start_date: "2037-12-08", start_time: "16:30", title: "Lantern boat" }), DAYS), null);
  assert.equal(newStopFrom(R({ start_date: "", title: "Lantern boat" }), DAYS), null);
  assert.equal(newStopFrom(R({ start_date: "2037-12-16", title: "Lantern boat" }), []), null);
  const long = "Lantern boat ".repeat(10);
  const got = newStopFrom(R({ start_date: "2037-12-16", title: long }), DAYS).title;
  assert.equal(got, long.slice(0, 80).trim());
  assert.ok(got.length <= 80);
  assert.equal(newStopFrom(null, DAYS), null);
});

test("the nostop card offers the stop to add only when the line names it", () => {
  const rows = [R({ ticket_id: "T019", start_date: "2037-12-16", start_time: "19:30", title: "", provider: "" })];
  const out = sortFiles({ files: [png("f", "T019 x.png")], rows, state: state() });
  assert.equal(out.cards[0].kind, "nostop");
  assert.deepEqual(out.cards[0].choices, []);
});

test("placeKey and placeOf: a stop to add", () => {
  const ns = { date: "2037-12-16", time: "16:30", title: "Lantern boat" };
  assert.equal(placeKey({ newStop: ns }), "newstop:2037-12-16:16:30:Lantern boat");
  assert.equal(placeKey({ newStop: { ...ns, time: "" } }), "newstop:2037-12-16::Lantern boat");
  assert.deepEqual(placeOf({ newStop: ns, who: "A", rowIds: ["T010"] }), { newStop: ns });
  assert.equal(placeKey({ stop: "s-aq" }), "stop:s-aq");
  assert.deepEqual(placeOf({ stop: "s-aq", newStop: undefined }), { stop: "s-aq" });
});

test("answered with the stop to add: in, on the new stop; two files of one line share it; it is in the trip's order", () => {
  const rows = [R({ ticket_id: "T019", start_date: "2037-12-16", start_time: "19:30", title: "Lantern boat" }), R({ ticket_id: "T001", start_date: "2037-12-15", start_time: "13:00", title: "Sakuragawa Aquarium" })];
  const files = [png("f1", "T019 lantern boat.png"), pdf("f2", "T019 second.pdf", 2), png("f3", "T001 aq.png")];
  const first = sortFiles({ files, rows, state: state() });
  assert.deepEqual(first.cards.map((c) => [c.key, c.kind]), [["f1#0", "nostop"], ["f2#0", "nostop"]]);
  const pick = (c) => ({ ...placeOf(c.choices[0]), who: c.choices[0].who, rowIds: c.choices[0].rowIds, pages: null });
  const answers = new Map(first.cards.map((c) => [c.key, pick(c)]));
  const out = sortFiles({ files, rows, state: state(), answers });
  assert.equal(out.cards.length, 0);
  assert.deepEqual(out.items.map((i) => [i.key, placeKey(i)]), [["f3#0", "stop:s-aq"], ["f1#0", "newstop:2037-12-16:19:30:Lantern boat"], ["f2#0", "newstop:2037-12-16:19:30:Lantern boat"]]);
  assert.equal(new Set(out.items.slice(1).map(placeKey)).size, 1, "one new stop for both files");
  assert.equal(out.after, 4);
});

test("limits on a stop to add: it holds 8, counting every file going to it; nothing is ever already there", () => {
  const rows = [R({ ticket_id: "T019", start_date: "2037-12-16", start_time: "19:30", title: "Lantern boat" })];
  const files = [pdf("f1", "T019 a.pdf", 5), pdf("f2", "T019 b.pdf", 5)];
  const ns = { date: "2037-12-16", time: "19:30", title: "Lantern boat" };
  const answers = new Map([["f1#0", { newStop: ns, who: "", rowIds: ["T019"], pages: null }], ["f2#0", { newStop: ns, who: "", rowIds: ["T019"], pages: null }]]);
  const out = sortFiles({ files, rows, state: state(), answers, isThere: () => true });
  assert.deepEqual(out.items.map((i) => [i.key, i.pages]), [["f1#0", 5]]);
  assert.equal(out.cards.length, 1);
  assert.equal(out.cards[0].kind, "limit");
  assert.equal(out.cards[0].short, "5 pages, 3 fit");
  assert.equal(out.cards[0].hint, "A stop holds 8 pictures; Lantern boat has 5.");
  assert.deepEqual(out.cards[0].choices.map((c) => [placeKey(c), c.pages]), [["newstop:2037-12-16:19:30:Lantern boat", 3]]);
  assert.equal(out.out.filter((o) => o.kind === "there").length, 0);
});

// ---------- the eve (issue 124) ----------
// The evening before the first day (前夜, Days.kind "eve", kept apart in
// state.eves) takes tickets as a day does; it is never numbered "Day 0".

const EVES = [{ date: "2037-12-09", kind: "eve" }];
const EVE_STOP = { id: "s-bus", date: "2037-12-09", time: "21:00", title: "Hoshi night bus" };
const eveState = (more = {}) => state({ eves: EVES, stops: STOPS.concat([EVE_STOP]), ...more });

test("eve: a line dated on the eve goes to the eve's stop, sure, like any day's", () => {
  const out = sortFiles({ files: [pdf("f", "T050 bus.pdf", 2)], rows: [R({ ticket_id: "T050", start_date: "2037-12-09", start_time: "21:00", title: "Night bus" })], state: eveState() });
  assert.deepEqual(out.cards, []);
  assert.deepEqual(out.items.map((i) => [i.stop, i.pages, i.rowIds]), [["s-bus", 2, ["T050"]]]);
});

test("eve: no stop near the time reads 前夜, never Day 0; the stop to add is on the eve and counts as a place", () => {
  const out = sortFiles({ files: [png("f", "T051 x.png")], rows: [R({ ticket_id: "T051", start_date: "2037-12-09", start_time: "17:00", title: "Station lockers" })], state: eveState() });
  const c = out.cards[0];
  assert.equal(c.kind, "nostop");
  assert.equal(c.ask, "No stop on 前夜 at 17:00.");
  assert.equal(c.hint, "前夜 has 1 stop, none close.");
  assert.equal(c.short, "no stop on 前夜");
  assert.deepEqual(c.choices, [{ newStop: { date: "2037-12-09", time: "17:00", title: "Station lockers" }, who: "", rowIds: ["T051"] }]);
  assert.doesNotMatch(JSON.stringify(c), /Day 0|D0|Day -1/);
  // Answered with the stop to add: it goes in.
  const answered = sortFiles({ files: [png("f", "T051 x.png")], rows: [R({ ticket_id: "T051", start_date: "2037-12-09", start_time: "17:00", title: "Station lockers" })], state: eveState(), answers: new Map([["f#0", c.choices[0]]]) });
  assert.deepEqual(answered.items.map((i) => i.newStop && i.newStop.date), ["2037-12-09"]);
});

test("eve: a file not on the list may be offered the eve's stop by name; a far stop's card says 前夜", () => {
  const byName = sortFiles({ files: [png("f", "hoshi bus.png")], rows: [], state: eveState() });
  assert.deepEqual(byName.cards[0].choices.map((x) => x.stop), ["s-bus"]);
  const far = sortFiles({ files: [png("f", "T052 x.png")], rows: [R({ ticket_id: "T052", start_date: "2037-12-09", start_time: "22:15", title: "Ferry" })], state: eveState() });
  assert.equal(far.cards[0].kind, "far");
  assert.equal(far.cards[0].hint, "前夜: the list says 22:15, the stop is at 21:00.");
  assert.equal(far.cards[0].short, "check the stop on 前夜");
});

test("eve: a date before the eve, or the eve's date with no eve on the trip, is still outside; lodging is unchanged", () => {
  const before = sortFiles({ files: [png("f", "T053 x.png")], rows: [R({ ticket_id: "T053", start_date: "2037-12-08", start_time: "21:00", title: "Night bus" })], state: eveState() });
  assert.equal(before.cards[0].kind, "outside");
  const noEve = sortFiles({ files: [png("f", "T054 x.png")], rows: [R({ ticket_id: "T054", start_date: "2037-12-09", start_time: "21:00", title: "Night bus" })], state: state({ stops: STOPS.concat([EVE_STOP]) }) });
  assert.equal(noEve.cards[0].kind, "outside");
  const stay = sortFiles({ files: [png("f", "T055 x.pdf")], rows: [R({ ticket_id: "T055", type: "lodging", start_date: "2037-12-09", end_date: "2037-12-10", title: "Eki inn" })], state: eveState() });
  assert.equal(stay.cards[0].kind, "newstay");
  assert.deepEqual(stay.cards[0].choices.map((c) => c.newStay), [{ name: "Eki inn", firstNight: "2037-12-09", lastNight: "2037-12-09" }]);
});

test("eve: stopLabel names the eve 前夜 and a day by its number; without eves it is as before", () => {
  assert.equal(stopLabel(EVE_STOP, DAYS, EVES).d, "前夜");
  assert.equal(stopLabel({ date: "2037-12-10" }, DAYS, EVES).d, "D1");
  assert.equal(stopLabel(EVE_STOP, DAYS).d, "");
  assert.equal(newStopFrom(R({ start_date: "2037-12-09", title: "Bus" }), DAYS), null);
  assert.deepEqual(newStopFrom(R({ start_date: "2037-12-09", title: "Bus" }), EVES), { date: "2037-12-09", time: "", title: "Bus" });
});

// ---------- a line that covers a connection (issue 125) ----------

const LEGS_STOPS = [
  { id: "s-f1", date: "2037-12-10", time: "10:00", title: "QX101 Alpha → Bravo" },
  { id: "s-f2", date: "2037-12-10", time: "12:20", title: "QX202 Bravo → Charlie" },
  { id: "s-f3", date: "2037-12-11", time: "09:00", title: "QX303 Elsewhere" },
  { id: "s-f2b", date: "2037-12-10", time: "12:30", title: "QX202 Bravo → Charlie", deleted: true },
];
const legState = (more = {}) => ({ days: DAYS, stops: LEGS_STOPS, people: PEOPLE, tickets: [], ...more });
const conn = (o = {}) => R({ ticket_id: "T010", type: "flight", start_date: "2037-12-10", start_time: "10:00", end_date: "2037-12-11", end_time: "16:50", title: "QX101 + QX202 Alpha → Bravo → Charlie", traveler: "A", ...o });

test("a line with two flight numbers puts the same picture on every leg's stop, for the same person", () => {
  const out = sortFiles({ files: [png("f", "T010 A ticket.png")], rows: [conn()], state: legState() });
  assert.equal(out.cards.length, 0);
  assert.deepEqual(out.items.map((i) => [i.stop, i.who, i.pages, i.from]), [["s-f1", "A", 1, "sure"], ["s-f2", "A", 1, "sure"]]);
  assert.deepEqual(out.items.map((i) => i.rowIds), [["T010"], ["T010"]]);
  assert.equal(out.after, 2);
});

test("legs: found by the flight number in the stop's title, on the line's days only; a deleted stop or another day's flight is not a leg", () => {
  const out = sortFiles({ files: [png("f", "T010 x.png")], rows: [conn({ title: "QX101 + QX303 two" })], state: legState() });
  assert.deepEqual(out.items.map((i) => i.stop).sort(), ["s-f1", "s-f3"], "QX303 is on Dec 11, inside the line's start to end date");
  const short = sortFiles({ files: [png("f", "T010 x.png")], rows: [conn({ title: "QX101 + QX303 two", end_date: "2037-12-10" })], state: legState() });
  assert.deepEqual(short.items.map((i) => i.stop), ["s-f1"], "Dec 11 is after the line's end date");
});

test("legs: a flight number found on no stop is not guessed", () => {
  const none = sortFiles({ files: [png("f", "T010 x.png")], rows: [conn({ title: "QX101 + QX999 two" })], state: legState() });
  assert.deepEqual(none.items.map((i) => i.stop), ["s-f1"]);
});

test("legs: only a flight line with two or more numbers; a train or a lone number gets one stop as before", () => {
  const train = sortFiles({ files: [png("f", "T010 x.png")], rows: [conn({ type: "train" })], state: legState() });
  assert.deepEqual(train.items.map((i) => i.stop), ["s-f1"]);
  const lone = sortFiles({ files: [png("f", "T010 x.png")], rows: [conn({ title: "QX101 Alpha → Bravo" })], state: legState() });
  assert.deepEqual(lone.items.map((i) => i.stop), ["s-f1"]);
});

test("legs: each person's own line keeps its own picture on every leg, and the split card is not raised", () => {
  const rows = [conn({ ticket_id: "T010", traveler: "A" }), conn({ ticket_id: "T011", traveler: "B" })];
  const out = sortFiles({ files: [png("f1", "T010 a.png"), png("f2", "T011 b.png")], rows, state: legState() });
  assert.equal(out.cards.length, 0);
  assert.deepEqual(out.items.map((i) => [i.stop, i.who]).sort(), [["s-f1", "A"], ["s-f1", "B"], ["s-f2", "A"], ["s-f2", "B"]]);
});

test("legs: the same picture already on one leg is 'already there' there and goes in on the other", () => {
  const isThere = (key, stop, who) => stop === "s-f1" && who === "A";
  const out = sortFiles({ files: [png("f", "T010 x.png")], rows: [conn()], state: legState(), isThere });
  assert.deepEqual(out.items.map((i) => i.stop), ["s-f2"]);
  assert.deepEqual(out.out.map((o) => [o.kind, o.stop]), [["there", "s-f1"]]);
});

// ---------- a file named for one traveller (issue 125) ----------

test("a file whose name has one traveller's first name is that person's when its line names nobody; an ALL line stays for all", () => {
  const blank = [R({ ticket_id: "T001", start_date: "2037-12-15", start_time: "13:00", title: "Aquarium", traveler: "" })];
  const named = sortFiles({ files: [png("f", "T001 B pass.png")], rows: blank, state: state() });
  assert.deepEqual(named.items.map((i) => [i.stop, i.who]), [["s-aq", "B"]]);
  assert.deepEqual(sortFiles({ files: [png("f", "T001 pass.png")], rows: blank, state: state() }).items.map((i) => i.who), [""]);
  assert.deepEqual(sortFiles({ files: [png("f", "T001 A and B.png")], rows: blank, state: state() }).items.map((i) => i.who), [""], "two names: for all");
  const all = [R({ ticket_id: "T001", start_date: "2037-12-15", start_time: "13:00", title: "Aquarium", traveler: "ALL" })];
  assert.deepEqual(sortFiles({ files: [png("f", "T001 B pass.png")], rows: all, state: state() }).items.map((i) => i.who), [""], "ALL wins over the name");
});

test("the line's own person always wins over a name in the file; the stranger card says only what its choices do", () => {
  const rows = [R({ ticket_id: "T001", start_date: "2037-12-15", start_time: "13:00", title: "Aquarium", traveler: "A" })];
  assert.deepEqual(sortFiles({ files: [png("f", "T001 C.png")], rows, state: state() }).items.map((i) => i.who), ["A"]);
  const stranger = sortFiles({ files: [png("f", "T001 C.png")], rows: [{ ...rows[0], traveler: "Zed" }], state: state() });
  assert.equal(stranger.cards[0].kind, "stranger");
  assert.deepEqual(stranger.cards[0].choices.map((c) => c.who), [""]);
});

// ---------- C1: one person's file naming their outbound and return lines, each a connection ----------

const REAL = [
  { id: "o1", date: "2037-12-10", time: "10:00", title: "QX101 Alpha → Bravo" },
  { id: "o2", date: "2037-12-10", time: "12:20", title: "QX202 Bravo → Charlie" },
  { id: "h1", date: "2037-12-12", time: "16:50", title: "QX303 Charlie → Bravo" },
  { id: "h2", date: "2037-12-12", time: "20:00", title: "QX404 Bravo → Alpha" },
];
const realRows = (who) => [
  conn({ ticket_id: "T001", traveler: who, title: "QX101 + QX202 Alpha → Bravo → Charlie", start_date: "2037-12-10", start_time: "10:00", end_date: "2037-12-11", seat: "4A / 9C" }),
  conn({ ticket_id: "T002", traveler: who, title: "QX303 + QX404 Charlie → Bravo → Alpha", start_date: "2037-12-12", start_time: "16:50", end_date: "2037-12-12", seat: "5A / 6C" }),
];
test("C1: each person's file names an outbound and a return line, each a connection: no card, their file on all four legs, each leg its own seat", () => {
  for (const who of ["A", "B"]) {
    const rows = realRows(who).concat(realRows(who === "A" ? "B" : "A").map((r, i) => ({ ...r, ticket_id: "T00" + (i + 3) })));
    const out = sortFiles({ files: [pdf("f", "T001 T002 Airline " + who + " eTicket.pdf", 1)], rows, state: legState({ stops: REAL }) });
    assert.equal(out.cards.length, 0, JSON.stringify(out.cards));
    assert.deepEqual(out.items.map((i) => [i.stop, i.who]), [["o1", who], ["o2", who], ["h1", who], ["h2", who]]);
    assert.deepEqual(out.items.map((i) => seatFor(i, rows)), ["4A", "9C", "5A", "6C"]);
  }
});

test("C1: a stop's lines of the same person, no connection, no split card; a seat with another count of parts stays whole", () => {
  const rows = [R({ ticket_id: "T003", traveler: "A", start_date: "2037-12-10", start_time: "08:00", seat: "1A / 1B" })];
  const out = sortFiles({ files: [png("f", "T003 x.png")], rows, state: state() });
  assert.equal(seatFor(out.items[0], rows), "1A / 1B");
});

test("I1: a file over two people's lines on a connection is for all on every leg, with both lines", () => {
  const rows = [conn({ ticket_id: "T010", traveler: "A" }), conn({ ticket_id: "T011", traveler: "B" })];
  const out = sortFiles({ files: [png("f", "T010 T011 all.pdf")], rows, state: legState() });
  assert.deepEqual(out.items.map((i) => [i.stop, i.who, i.rowIds]), [["s-f1", "", ["T010", "T011"]], ["s-f2", "", ["T010", "T011"]]]);
});

test("M1: flight numbers only from the start of the title, joined by +; a time or a date after is not a leg", () => {
  assert.deepEqual(flightNumbers("QX101 + QX202 Alpha → Bravo"), ["QX101", "QX202"]);
  assert.deepEqual(flightNumbers("QX101 Alpha → Bravo, at 10"), []);
  assert.deepEqual(flightNumbers("QX101 Alpha departs at 10:00 + Bus on 12 Dec"), []);
  assert.deepEqual(flightNumbers("Bus on 12 Dec + QX101"), []);
  const out = sortFiles({ files: [png("f", "T010 x.png")], rows: [conn({ title: "QX101 Alpha → Bravo, at 10" })], state: legState({ stops: [...LEGS_STOPS, { id: "chk", date: "2037-12-10", time: "09:50", title: "Check in at 10 sharp" }] }) });
  assert.deepEqual(out.items.map((i) => i.stop), ["s-f1"]);
});

test("M2: two stops have a leg's number: the one whose title starts with it; still two: a card (Two stops have QX202), the rest go in", () => {
  const extra = { id: "s-land", date: "2037-12-11", time: "08:00", title: "Land QX202, bus to hotel" };
  const first = sortFiles({ files: [png("f", "T010 x.png")], rows: [conn()], state: legState({ stops: [...LEGS_STOPS, extra] }) });
  assert.deepEqual(first.items.map((i) => i.stop), ["s-f1", "s-f2"]);
  assert.equal(first.cards.length, 0);
  const dup = { id: "s-dup", date: "2037-12-10", time: "12:25", title: "QX202 again" };
  const out = sortFiles({ files: [png("f", "T010 x.png")], rows: [conn()], state: legState({ stops: [...LEGS_STOPS, dup] }) });
  assert.deepEqual(out.items.map((i) => i.stop), ["s-f1"]);
  assert.equal(out.cards.length, 1);
  assert.equal(out.cards[0].kind, "close");
  assert.equal(out.cards[0].ask, "Two stops have QX202.");
  assert.deepEqual(out.cards[0].choices.map((c) => [c.stop, c.who]), [["s-f2", "A"], ["s-dup", "A"]]);
  const answered = sortFiles({ files: [png("f", "T010 x.png")], rows: [conn()], state: legState({ stops: [...LEGS_STOPS, dup] }), answers: new Map([["f#leg0", { stop: "s-dup", who: "A", rowIds: ["T010"] }]]) });
  assert.deepEqual(answered.items.map((i) => i.stop).sort(), ["s-dup", "s-f1"]);
});

// ---------- C1-bis: the legs are found before the time and route words ----------

test("C1-bis: an untimed second leg that shares route words, and a 50-minute connection: no close card, the file on every leg", () => {
  const stops = [
    { id: "o1", date: "2037-12-10", time: "10:00", title: "QX101 Alpha → Bravo" },
    { id: "o2", date: "2037-12-10", time: "10:50", title: "QX202 Bravo → Charlie" },
    { id: "h1", date: "2037-12-12", time: "16:50", title: "QX303 Charlie → Bravo" },
    { id: "h2", date: "2037-12-12", time: "", title: "QX404 Bravo → Alpha, Charlie line" },
    { id: "land", date: "2037-12-12", time: "", title: "Land at Bravo, bus to Alpha" },
  ];
  const rows = [
    conn({ ticket_id: "T001", traveler: "A", title: "QX101 + QX202 Alpha → Bravo → Charlie", start_date: "2037-12-10", start_time: "10:00", end_date: "2037-12-11" }),
    conn({ ticket_id: "T002", traveler: "A", title: "QX303 + QX404 Charlie → Bravo → Alpha", start_date: "2037-12-12", start_time: "16:50", end_date: "2037-12-12" }),
  ];
  const out = sortFiles({ files: [pdf("f", "T001 T002 Airline A eTicket.pdf", 1)], rows, state: legState({ stops }) });
  assert.equal(out.cards.length, 0, JSON.stringify(out.cards.map((c) => c.ask)));
  assert.deepEqual(out.items.map((i) => [i.stop, i.who]), [["o1", "A"], ["o2", "A"], ["h1", "A"], ["h2", "A"]]);
});

test("C1-bis: a connection with an unresolved number falls back to the old path (the stop by time and name)", () => {
  const stops = [{ id: "o1", date: "2037-12-10", time: "10:00", title: "QX101 Alpha → Bravo" }, { id: "o2", date: "2037-12-10", time: "10:30", title: "Other thing" }];
  const out = sortFiles({ files: [png("f", "T010 x.png")], rows: [conn({ title: "QX101 + QX202 two" })], state: legState({ stops }) });
  assert.deepEqual(out.items.map((i) => i.stop), ["o1"]);
});

// ---------- the 8 a stop holds is per viewer (I2) ----------

test("I2: everyone's pictures count against every person; one person's only against theirs", () => {
  const mk = (n, who, stop = "s-aq") => Array.from({ length: n }, (_, i) => ({ id: "t" + who + stop + i, stop, who }));
  const rows = [R({ ticket_id: "T001", start_date: "2037-12-15", start_time: "13:00", title: "Aquarium", traveler: "A" })];
  // 5 for A and 3 for B: a stop with 8 in all, still room for C's own, and for B's none beyond 8 of B's view (3 + 0 for all = 3).
  const tickets = [...mk(5, "A"), ...mk(3, "B")];
  const a = sortFiles({ files: [pdf("f", "T001 x.pdf", 3)], rows, state: state({ tickets }) });
  assert.deepEqual(a.items.map((i) => [i.who, i.pages]), [["A", 3]], "A has 5, so 3 fit");
  const aFull = sortFiles({ files: [pdf("f", "T001 x.pdf", 4)], rows, state: state({ tickets }) });
  assert.equal(aFull.cards[0].kind, "limit");
  assert.equal(aFull.cards[0].room, 3);
  const rowsC = [{ ...rows[0], traveler: "C" }];
  const c = sortFiles({ files: [pdf("f", "T001 x.pdf", 8)], rows: rowsC, state: state({ tickets }) });
  assert.deepEqual(c.items.map((i) => [i.who, i.pages]), [["C", 8]], "C has none of their own: 8 fit although the stop holds 8");
  // A picture for everyone counts against all: with 5 of A's, only 3 for everyone fit; 6 for everyone are refused beyond room.
  const rowsAll = [{ ...rows[0], traveler: "ALL" }];
  const all = sortFiles({ files: [pdf("f", "T001 x.pdf", 4)], rows: rowsAll, state: state({ tickets }) });
  assert.equal(all.cards[0].room, 3);
  // Two files in one run count together for the same person.
  const two = sortFiles({ files: [pdf("f1", "T001 a.pdf", 5), pdf("f2", "T001 b.pdf", 5)], rows: rowsC, state: state() });
  assert.deepEqual(two.items.map((i) => i.pages), [5]);
  assert.equal(two.cards[0].room, 3);
});

// ---------- minors: the legs' cards ----------

test("minors: every unsure leg gets its own card about its lines; a leg placed by an answer takes its own seat part", () => {
  const stops = [
    { id: "o1", date: "2037-12-10", time: "10:00", title: "QX101 Alpha → Bravo" },
    { id: "o2a", date: "2037-12-10", time: "12:20", title: "QX202 Bravo" },
    { id: "o2b", date: "2037-12-10", time: "12:25", title: "QX202 Bravo again" },
    { id: "o3a", date: "2037-12-10", time: "15:00", title: "QX303 Charlie" },
    { id: "o3b", date: "2037-12-10", time: "15:05", title: "QX303 Charlie again" },
  ];
  const rows = [conn({ ticket_id: "T010", traveler: "A", title: "QX101 + QX202 + QX303 x", seat: "1A / 2B / 3C" }), conn({ ticket_id: "T011", traveler: "B", title: "QX101 + QX202 + QX303 x", seat: "1A / 2B / 3C" })];
  const out = sortFiles({ files: [png("f", "T010 T011 x.png")], rows, state: legState({ stops }) });
  assert.deepEqual(out.cards.map((c) => c.ask), ["Two stops have QX202.", "Two stops have QX303."]);
  assert.deepEqual(out.cards.map((c) => c.who), ["", ""], "two people's lines: for all");
  const one = [rows[0]];
  const answered = sortFiles({ files: [png("f", "T010 x.png")], rows: one, state: legState({ stops }), answers: new Map([["f#leg0", sortFiles({ files: [png("f", "T010 x.png")], rows: one, state: legState({ stops }) }).cards[0].choices[1]]]) });
  const leg = answered.items.find((i) => i.stop === "o2b");
  assert.equal(seatFor(leg, one), "2B");
});

// ---------- the key page of a connection's file (issue 125 follow-up) ----------

const lone = (o = {}) => conn({ ticket_id: "T020", title: "QX101 Alpha → Bravo", ...o });
const THREE = [...LEGS_STOPS.slice(0, 2), { id: "s-f3c", date: "2037-12-10", time: "15:00", title: "QX555 Charlie → Delta" }];

test("key page: only a flight line with two or more flight numbers", () => {
  assert.equal(keyPageLine(conn()), true);
  assert.equal(keyPageLine(conn({ title: "QX101 + QX202 + QX555 A → B → C → D" })), true);
  assert.equal(keyPageLine(lone()), false);
  assert.equal(keyPageLine(conn({ type: "train" })), false);
  assert.equal(keyPageLine(null), false);
});

test("key page: a 7-page file on a two-leg line goes on each leg as its first page only, and the tile says why", () => {
  const out = sortFiles({ files: [pdf("f", "T010 A eticket.pdf", 7)], rows: [conn()], state: legState() });
  assert.equal(out.cards.length, 0);
  assert.deepEqual(out.items.map((i) => [i.stop, i.who, i.pages, i.cut]), [["s-f1", "A", 1, "key"], ["s-f2", "A", 1, "key"]]);
  assert.equal(out.after, 2);
});

test("key page: a three-leg line puts page 1 on three legs", () => {
  const rows = [conn({ title: "QX101 + QX202 + QX555 A → B → C → D", end_date: "2037-12-10" })];
  const out = sortFiles({ files: [pdf("f", "T010 A eticket.pdf", 5)], rows, state: legState({ stops: THREE }) });
  assert.deepEqual(out.items.map((i) => [i.stop, i.pages, i.cut]), [["s-f1", 1, "key"], ["s-f2", 1, "key"], ["s-f3c", 1, "key"]]);
  assert.equal(out.after, 3);
});

test("key page: a one-leg line and a non-flight line keep the whole file", () => {
  const one = sortFiles({ files: [pdf("f", "T020 A eticket.pdf", 7)], rows: [lone()], state: legState() });
  assert.deepEqual(one.items.map((i) => [i.pages, i.cut]), [[7, ""]]);
  const train = sortFiles({ files: [pdf("f", "T010 A eticket.pdf", 4)], rows: [conn({ type: "train" })], state: legState() });
  assert.deepEqual(train.items.map((i) => [i.pages, i.cut]), [[4, ""]]);
});

test("key page: a 1-page file is just the file (nothing cut, no note)", () => {
  const out = sortFiles({ files: [pdf("f", "T010 A eticket.pdf", 1)], rows: [conn()], state: legState() });
  assert.deepEqual(out.items.map((i) => [i.pages, i.cut]), [[1, ""], [1, ""]]);
});

test("key page: two people, an outbound file of 2 pages and a return file of 7 pages: 1 page on each of the four legs per person", () => {
  const rows = realRows("A").concat(realRows("B").map((r, i) => ({ ...r, ticket_id: "T00" + (i + 3) })));
  const out = sortFiles({ files: [pdf("a", "T001 T002 Air A.pdf", 7), pdf("b", "T003 T004 Air B.pdf", 2)], rows, state: legState({ stops: REAL }) });
  assert.equal(out.cards.length, 0, JSON.stringify(out.cards));
  assert.equal(out.items.length, 8);
  assert.ok(out.items.every((i) => i.pages === 1));
  assert.deepEqual(out.items.filter((i) => i.who === "A").map((i) => i.cut), ["key", "key", "key", "key"]);
  assert.deepEqual(out.items.filter((i) => i.who === "B").map((i) => i.cut), ["key", "key", "key", "key"]);
  assert.equal(out.after, 8);
});

test("ticket instructions and the whole manage URL fill only empty stop fields", () => {
  const url = "https://example.test/".padEnd(500, "a");
  const row = { ticket_id: "T1", how_to_use: "Use\nthe gate", manage_url: url };
  const fill = (s, r = row) => factsFor([{ stop: "s", who: "", rowIds: ["T1"] }], [r], [{ id: "s", ...s }]);
  assert.deepEqual(fill({}), { s: { tkHow: "Use the gate", tkManage: url } });
  assert.deepEqual(fill({ tkHow: "Keep", tkManage: url }), {});
  assert.deepEqual(fill({ tkHow: "Keep" }, { ...row, manage_url: url + "x" }), {});
});

test("new pictures share personal details only when different travellers agree on that field", () => {
  const a = { ticket_id: "T1", how_to_use: "Gate", manage_url: "https://example.test/a" };
  const b = { ...a, ticket_id: "T2", manage_url: "https://example.test/b" };
  const items = ["A", "B"].map((who, i) => ({ stop: "s", who, rowIds: ["T" + (i + 1)] }));
  const fill = (lines, pics) => factsFor(pics, lines, [{ id: "s" }]);
  assert.deepEqual(fill([a], [items[0], items[0]]), {});
  const onePerson = items.map(it => ({ ...it, who: "A Example" }));
  assert.deepEqual(fill([{ ...a, traveler: "A" }, { ...b, manage_url: a.manage_url }], onePerson), {});
  assert.deepEqual(fill([a, b], items), { s: { tkHow: "Gate" } });
  assert.deepEqual(fill([a, { ...b, manage_url: a.manage_url }], items), { s: { tkHow: "Gate", tkManage: a.manage_url } });
  assert.deepEqual(fill([a, { ...b, how_to_use: "", manage_url: "" }], items), {});
});

test("a new picture cannot partially restore an offer left out of the same review", () => {
  const declined = { s: { tkHow: "Gate", tkManage: "https://example.test/manage" } };
  const row = { ticket_id: "T1", manage_url: declined.s.tkManage, seat: "Bench" };
  const got = factsFor([{ stop: "s", rowIds: ["T1"] }], [row], [{ id: "s" }], { declined });
  assert.deepEqual(got, { s: { tkSeat: "Bench" } });
});
