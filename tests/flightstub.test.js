// A flight's stub (#140, the owner's pick C): which stops count, and the big
// figure on its head. Made-up stops.

import test from "node:test";
import assert from "node:assert/strict";
import { isFlightStub, flightTime } from "../js/tickets.js";

const PIC = { id: "tkt000000001", stop: "s1", who: "", page: 1, mime: "image/png" };
const FLIGHT = { id: "s1", title: "Kumo Air 204 to Sapporo", time: "10:05", tkLater: "boarding", boards: "09:20" };

test("a stop with ticket pictures and the boarding pass in the airline's app is a flight's stub", () => {
  assert.equal(isFlightStub(FLIGHT, [PIC]), true);
});

test("no picture, another kind of ticket to come, or none: not a flight's stub", () => {
  assert.equal(isFlightStub(FLIGHT, []), false, "no picture: the ticket-to-come stub says where it is");
  assert.equal(isFlightStub({ ...FLIGHT, tkLater: "pickup" }, [PIC]), false);
  assert.equal(isFlightStub({ ...FLIGHT, tkLater: "later" }, [PIC]), false);
  assert.equal(isFlightStub({ ...FLIGHT, tkLater: "" }, [PIC]), false);
  assert.equal(isFlightStub({ ...FLIGHT, tkLater: undefined }, [PIC]), false);
  assert.equal(isFlightStub(null, [PIC]), false);
  assert.equal(isFlightStub(FLIGHT, null), false);
});

test("nothing is guessed from the title", () => {
  assert.equal(isFlightStub({ id: "s2", title: "Flight to Sapporo", time: "10:05", tkLater: "" }, [PIC]), false);
});

test("the head with a boarding time: Boards, the time, and the departure under it", () => {
  assert.deepEqual(flightTime(FLIGHT), { jp: "搭乗", en: "Boards", time: "09:20", sub: "departs 10:05" });
  assert.deepEqual(flightTime({ ...FLIGHT, time: "" }), { jp: "搭乗", en: "Boards", time: "09:20", sub: "" }, "no departure time: no line under it");
});

test("the head without a boarding time: the departure alone, nothing standing in for it", () => {
  assert.deepEqual(flightTime({ ...FLIGHT, boards: "" }), { jp: "出発", en: "Departs", time: "10:05", sub: "" });
  assert.deepEqual(flightTime({ ...FLIGHT, boards: undefined }), { jp: "出発", en: "Departs", time: "10:05", sub: "" });
  assert.deepEqual(flightTime({ ...FLIGHT, boards: "soon" }), { jp: "出発", en: "Departs", time: "10:05", sub: "" }, "not a time: none");
  assert.equal(flightTime({ ...FLIGHT, boards: "", time: "" }), null, "neither: no figure");
});
