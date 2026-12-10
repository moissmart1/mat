import test from "node:test";
import assert from "node:assert/strict";
import { bagKind, bagName, pairOf, transitFor, packFor, BAG } from "../js/bags.js";

const D = (n) => "2037-12-" + n;
const s = (id, date, time, sign, more = {}) => ({ id, date, time, title: id, detail: "", signJp: sign, deleted: false, ...more });

test("bagKind: the three words, spaces trimmed, anything else is an ordinary stop", () => {
  assert.equal(bagKind(s("a", D(12), "09:00", "発送")), "send");
  assert.equal(bagKind(s("a", D(12), "09:00", " 受取 ")), "collect");
  assert.equal(bagKind(s("a", D(12), "09:00", "預け")), "leave");
  assert.equal(bagKind(s("a", D(12), "09:00", "渋谷")), "");
  assert.equal(bagKind(s("a", D(12), "09:00", "発送 x")), "");
  assert.equal(bagKind(s("a", D(12), "09:00", "")), "");
  assert.equal(bagKind({}), "");
  assert.equal(bagKind(null), "");
  assert.equal(bagKind({ signJp: "toString" }), "");
  assert.equal(BAG.send.en, "Bags out");
});

test("bagName: the verb and the title as typed, the English when there is no title", () => {
  assert.equal(bagName(s("a", D(12), "09:00", "発送", { title: "Aron's board bag" })), "Send Aron's board bag");
  assert.equal(bagName(s("a", D(12), "09:00", "受取", { title: "the day bags" })), "Collect the day bags");
  assert.equal(bagName(s("a", D(12), "09:00", "預け", { title: "" })), "Bags left");
  assert.equal(bagName(s("a", D(12), "09:00", "")), "");
});

test("pairOf: the next collect on a later date; none; deleted skipped; each send takes the first after it", () => {
  const out1 = s("o1", D(12), "09:30", "発送");
  const out2 = s("o2", D(16), "10:00", "発送");
  const in1 = s("i1", D(14), "19:00", "受取");
  const in2 = s("i2", D(20), "08:00", "受取");
  const all = [out1, out2, in2, in1];
  assert.equal(pairOf(all, out1).id, "i1");
  assert.equal(pairOf(all, out2).id, "i2");
  assert.equal(pairOf([out1], out1), null);
  assert.equal(pairOf([out1, { ...in1, deleted: true }, in2], out1).id, "i2");
  // Same day is not a pair for a send.
  assert.equal(pairOf([out1, s("same", D(12), "18:00", "受取")], out1), null);
  // A collect before the send is not its pair.
  assert.equal(pairOf([out2, in1], out2), null);
  // A leave pairs with the first collect after it on the same date.
  const left = s("l1", D(13), "10:00", "預け");
  assert.equal(pairOf([left, s("c1", D(13), "18:00", "受取"), s("c0", D(13), "08:00", "受取")], left).id, "c1");
  assert.equal(pairOf([left, s("c2", D(14), "18:00", "受取")], left), null);
});

test("transitFor: strictly between the send day and the arrival day, by arrival date", () => {
  const all = [s("o1", D(12), "09:30", "発送", { title: "Aron's bag" }), s("i1", D(14), "19:00", "受取", { detail: "Front desk. Closes 21:00. Cash." })];
  assert.deepEqual(transitFor(all, D(12)), []);
  assert.deepEqual(transitFor(all, D(13)), [{ what: "Aron's bag", where: "Front desk", date: D(14) }]);
  assert.deepEqual(transitFor(all, D(14)), []);
  assert.deepEqual(transitFor(all, D(15)), []);
  // No pair, no line.
  assert.deepEqual(transitFor([all[0]], D(13)), []);
  // The where stops at a line break and at 60 characters.
  const long = [all[0], s("i", D(14), "19:00", "受取", { detail: "x".repeat(80) + "\nsecond" })];
  assert.equal(transitFor(long, D(13))[0].where.length, 60);
  assert.equal(transitFor([all[0], s("i", D(14), "19:00", "受取", { detail: "Desk\nsecond" })], D(13))[0].where, "Desk");
  assert.equal(transitFor([all[0], s("i", D(14), "19:00", "受取")], D(13))[0].where, "");
  // Two bags, ordered by arrival: A (sent the 11th) arrives the 12th, B (sent the 13th) the 15th.
  const two = [s("ob", D(13), "09:00", "発送", { title: "B" }), s("oa", D(11), "09:00", "発送", { title: "A" }), s("i1", D(15), "10:00", "受取"), s("i0", D(14), "10:00", "受取")];
  assert.deepEqual(transitFor(two, D(12)).map((x) => x.what), ["A"]);
  assert.deepEqual(transitFor(two, D(14)).map((x) => x.what), []);
});

test("packFor: the day before only; before noon or untimed", () => {
  const mk = (time, extra = {}) => [s("o", D(12), time, "発送", { title: "Bag" }), s("i", D(14), "19:00", "受取"), ...[extra]].filter((x) => x.id);
  assert.deepEqual(packFor(mk("09:30"), D(11)), [{ what: "Bag", time: "09:30", back: D(14) }]);
  assert.deepEqual(packFor(mk("11:59"), D(11)).length, 1);
  assert.deepEqual(packFor(mk("12:00"), D(11)), []);
  assert.deepEqual(packFor(mk(""), D(11)), [{ what: "Bag", time: "", back: D(14) }]);
  assert.deepEqual(packFor(mk("09:30"), D(10)), []);
  assert.deepEqual(packFor(mk("09:30"), D(12)), []);
  assert.deepEqual(packFor([s("o", D(12), "09:30", "発送", { title: "Bag" })], D(11)), [{ what: "Bag", time: "09:30", back: "" }]);
  assert.deepEqual(packFor([s("o", D(12), "09:30", "発送", { deleted: true })], D(11)), []);
  // A month's end.
  assert.equal(packFor([s("o", "2037-12-01", "09:00", "発送")], "2037-11-30").length, 1);
});

test("a stop with a hand-typed date never pairs (no 'undefined NaN' line)", () => {
  const stops = [
    { id: "s1", date: "2026-12-10", time: "17:00", signJp: "発送", title: "board", detail: "Counter." },
    { id: "c1", date: "Dec 14", time: "18:45", signJp: "受取", title: "board", detail: "Lodge." },
  ];
  assert.equal(pairOf(stops, stops[0]), null);
  assert.deepEqual(transitFor(stops, "2026-12-12"), []);
});
