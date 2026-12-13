import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { flightNoOf, bagsFor, hasBags, cutoffs, nextCut, leftWord, ladderAt } from "../js/flightbags.js";

// Made-up flight ZZ204 at 16:25 on Dec 12, boarding pass in the airline's app; people Mika, Aron, Tess.
const stop = (more = {}) => ({ id: "s1", date: "2037-12-12", time: "16:25", title: "Kumo Air ZZ204 to Sapporo", tkLater: "boarding", ...more });
const row = (more = {}) => ({ flight: "ZZ204", date: "", who: "", cabinKg: "7", cabinPcs: "2 pieces", cabinSize: "56 × 36 × 23 cm", checkedKg: "20", checkedPcs: "1 piece", board: "", boardNote: "", dropMin: 30, checkinMin: 45, gateMin: 15, where: "Main terminal", notes: [], checkedOn: "2037-12-01", ...more });

test("flightNoOf: the first flight number in the title, compared form", () => {
  assert.equal(flightNoOf(stop()), "ZZ204");
  assert.equal(flightNoOf({ title: "Jetstar GK 0104" }), "GK104");
  assert.equal(flightNoOf({ title: "NH1181 Toyama to New Chitose" }), "NH1181");
  assert.equal(flightNoOf({ title: "Dinner at Kiri Soba" }), "");
  assert.equal(flightNoOf({}), "");
  assert.equal(flightNoOf(null), "");
});

test("bagsFor: the row for everyone, then a person's own row overlays it cell by cell", () => {
  const bags = [row(), row({ who: "Tess", checkedKg: "0", cabinPcs: "", cabinSize: "", dropMin: 5 })];
  const mika = bagsFor(bags, stop(), "Mika");
  assert.deepEqual([mika.cabinKg, mika.checkedKg, mika.cabinPcs, mika.same], ["7", "20", "2 pieces", false]);
  const tess = bagsFor(bags, stop(), "tess");
  assert.equal(tess.checkedKg, "0", "0 is none on this fare, not unknown");
  assert.equal(tess.cabinKg, "7", "a blank cell falls back");
  assert.equal(tess.cabinPcs, "2 pieces", "a blank cell falls back");
  assert.equal(tess.dropMin, 30, "cut-offs belong to the flight: the everyone row's");
  const blank = bagsFor([row(), row({ who: "Tess", checkedKg: "" })], stop(), "Tess");
  assert.equal(blank.checkedKg, "20", "blank = not known: falls back");
  assert.equal(bagsFor([row()], stop(), "Aron").same, true, "no person rows at all");
  assert.equal(hasBags(bags, stop()), true);
});

test("bagsFor: a person with no row of their own gets the everyone row; only a person's row for someone else is null", () => {
  assert.notEqual(bagsFor([row()], stop(), "Aron"), null);
  assert.equal(bagsFor([row({ who: "Tess" })], stop(), "Mika"), null);
  assert.notEqual(bagsFor([row({ who: "Tess" })], stop(), "Tess"), null);
  assert.equal(bagsFor([row()], stop(), "").cabinKg, "7", "no one named: the everyone row");
});

test("bagsFor: a dated row only on its day, and a dated row is laid over an undated one", () => {
  assert.equal(bagsFor([row({ date: "2037-12-13" })], stop(), "Mika"), null);
  assert.notEqual(bagsFor([row({ date: "2037-12-12" })], stop(), "Mika"), null);
  const both = bagsFor([row(), row({ date: "2037-12-12", cabinKg: "10" })], stop(), "Mika");
  assert.equal(both.cabinKg, "10");
});

test("bagsFor: not a flight with its pass in the airline's app, or no flight number, or another flight", () => {
  const bags = [row()];
  assert.equal(bagsFor(bags, stop({ tkLater: "" }), "Mika"), null);
  assert.equal(bagsFor(bags, stop({ tkLater: "pickup" }), "Mika"), null);
  assert.equal(bagsFor(bags, stop({ title: "Dinner at Kiri Soba" }), "Mika"), null);
  assert.equal(bagsFor(bags, stop({ title: "Kumo Air ZZ205 to Sapporo" }), "Mika"), null);
  assert.equal(bagsFor([], stop(), "Mika"), null);
  assert.equal(bagsFor(undefined, stop(), "Mika"), null);
  assert.equal(hasBags(bags, stop({ tkLater: "" })), false);
});

test("cutoffs: departure minus the minutes, in time order; a blank cell gives none", () => {
  const c = cutoffs(row(), stop());
  assert.deepEqual(c.map((x) => [x.key, x.time, x.jp, x.en]), [
    ["checkin", "15:40", "手続締切", "Check-in closes"],
    ["drop", "15:55", "預け締切", "Bag drop closes"],
    ["gate", "16:10", "搭乗口", "Gate closes"],
  ]);
  assert.deepEqual(cutoffs(row({ checkinMin: "", gateMin: "" }), stop()).map((x) => x.key), ["drop"]);
  assert.deepEqual(cutoffs(row({ dropMin: 0, checkinMin: "", gateMin: "" }), stop())[0].time, "16:25");
});

test("cutoffs: across midnight, and with no departure time", () => {
  const c = cutoffs(row({ checkinMin: "", gateMin: "" }), stop({ time: "00:20" }));
  assert.equal(c[0].time, "23:50");
  assert.equal(c[0].at, -10);
  assert.deepEqual(cutoffs(row(), stop({ time: "" })), []);
  assert.deepEqual(cutoffs(row(), stop({ time: "soon" })), []);
  assert.deepEqual(cutoffs(null, stop()), []);
});

test("nextCut and ladderAt: the first not yet passed, only on the flight's own day", () => {
  const c = cutoffs(row(), stop()); // 15:40, 15:55, 16:10
  const at = (h, m) => h * 60 + m;
  assert.equal(nextCut(c, at(13, 20), true), 0);
  assert.equal(nextCut(c, at(15, 40), true), 1, "at the minute it closes it has passed");
  assert.equal(nextCut(c, at(15, 56), true), 2);
  assert.equal(nextCut(c, at(16, 11), true), -1);
  assert.equal(nextCut(c, at(13, 20), false), -1, "another day: none marked");
  const l = ladderAt(c, at(13, 20), true);
  assert.deepEqual(l.rows, ["next", "", ""]);
  assert.equal(l.left[0], "in 2 h 20 min");
  assert.deepEqual(ladderAt(c, at(15, 56), true).rows, ["past", "past", "next"]);
  assert.deepEqual(ladderAt(c, at(16, 30), true).rows, ["past", "past", "past"]);
  assert.deepEqual(ladderAt(c, at(13, 20), false), { next: -1, rows: ["", "", ""], left: ["", "", ""] });
});

test("leftWord", () => {
  assert.equal(leftWord(155), "in 2 h 35 min");
  assert.equal(leftWord(120), "in 2 h");
  assert.equal(leftWord(40), "in 40 min");
  assert.equal(leftWord(40.9), "in 40 min");
  assert.equal(leftWord(0.4), "now");
  assert.equal(leftWord(0), "now");
});

test("structural: the stub and the Days row print an allowance only through bagsFor", () => {
  const stub = readFileSync(new URL("../js/views/stub.js", import.meta.url), "utf8");
  const tk = readFileSync(new URL("../js/views/ticket.js", import.meta.url), "utf8");
  for (const [name, src] of [["stub.js", stub], ["ticket.js", tk]]) {
    assert.match(src, /bagsFor\(/, name + " reads the allowance through bagsFor");
    // Every place that reads a Bags row's figures does it from bagsFor's answer, never from state.bags directly.
    assert.doesNotMatch(src, /\.bags\.(?:find|filter|map)\(|state\.bags\[/, name + " does not read rows itself");
  }
  assert.equal((stub.match(/className = "bgB"|el\("div", "bgB"\)/g) || []).length, 1, "one place builds the block");
  assert.equal((stub.match(/bagBlock\(/g) || []).length >= 4, true, "the block is built by bagBlock only (defined, later stub, first page, each swipe)");
  assert.equal((tk.match(/"r-fx bgB-d"/g) || []).length, 1, "one place builds the Days line");
});
