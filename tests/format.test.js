import test from "node:test";
import assert from "node:assert/strict";
import { yen, dollars, typed, dayHead, issuer, pt, clock, sentence, changeText, tripSpan, dayShort, ownerName, allOf, theOthers } from "../js/format.js";

test("issue 103: allOf and theOthers follow the number of people, 0 to 6", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((n) => allOf(n)), ["everyone", "everyone", "both", "all three", "all four", "all five", "all six", "everyone"]);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((n) => theOthers(n)), ["the others", "the others", "the other one", "the other two", "the other three", "the other four", "the other five", "the others"]);
  assert.equal(allOf(undefined), "everyone");
  assert.equal(theOthers(2.5), "the others");
});

test("yen and dollars", () => {
  assert.equal(yen(14500), "¥14,500");
  assert.equal(yen(438340), "¥438,340");
  assert.equal(yen(0), "¥0");
  assert.equal(dollars(13063), "C$130.63");
  assert.equal(dollars(5), "C$0.05");
  assert.equal(dollars(394901), "C$3,949.01");
  assert.equal(dollars(0), "C$0.00");
});

test("#6: ownerName is the first person by order, or the organiser with no trip", () => {
  assert.equal(ownerName([{ name: "Riko" }, { name: "Sora" }]), "Riko");
  for (const none of [undefined, null, [], [null], [{}], [{ name: "" }], [{ name: " " }], [{ name: 7 }]]) assert.equal(ownerName(none), "the organiser");
});

test("typed shows the figure as entered", () => {
  assert.equal(typed({ amount: 4200, currency: "JPY" }), "¥4,200");
  assert.equal(typed({ amount: 130, currency: "CAD" }), "C$130.00");
  assert.equal(typed({ amount: 12.5, currency: "CAD" }), "C$12.50");
});

test("dayHead", () => {
  assert.deepEqual(dayHead("pre", []), { jp: "出発前", en: "Before the trip", city: "" });
  assert.deepEqual(dayHead("2037-12-11", [{ date: "2037-12-11", city: "Tokyo" }]), { jp: "12月11日(金)", en: "Fri Dec 11", city: "Tokyo" });
  assert.deepEqual(dayHead("2037-12-10", [{ date: "2037-12-10", city: "" }]), { jp: "12月10日(木)", en: "Thu Dec 10", city: "" });
  assert.deepEqual(dayHead("2037-12-13", []), { jp: "12月13日(日)", en: "Sun Dec 13", city: "" });
});

test("issuer is the first letters of the names in order", () => {
  assert.equal(issuer([{ name: "Mika" }, { name: "Aron" }, { name: "Tess" }]), "MAT");
});

test("tripSpan", () => {
  assert.equal(tripSpan({ start: "2037-12-10", end: "2037-12-20" }), "Dec 10 to 20");
  assert.equal(tripSpan({ start: "2037-12-28", end: "2038-01-03" }), "Dec 28 to Jan 3");
});

test("pt wraps punctuation in spans", () => {
  assert.equal(pt("¥14,500"), '<span class="pt">¥</span>14<span class="pt">,</span>500');
  assert.equal(pt("$1.50"), '<span class="pt">$</span>1<span class="pt">.</span>50');
});

test("pt escapes its input before wrapping", () => {
  const out = pt('<script>alert("x")</script> & \'y\'.');
  assert.equal(out, '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;<span class="pt">.</span>');
  assert.ok(!out.includes("<script"));
});

test("clock is the phone's local time", () => {
  const ms = new Date(2037, 11, 12, 13, 20, 59).getTime();
  assert.equal(clock(ms), "13:20");
  assert.equal(clock(new Date(2037, 11, 12, 7, 5).getTime()), "07:05");
});

test("sentence", () => {
  assert.equal(sentence({ kind: "owed", who: "Aron", cents: 25030 }), "Aron owes you C$250.30.");
  assert.equal(sentence({ kind: "owed", who: null, cents: 57657 }), "You’re owed C$576.57.");
  assert.equal(sentence({ kind: "owe", who: "Mika", cents: 28829 }), "You owe Mika C$288.29.");
  assert.equal(sentence({ kind: "owe", who: null, cents: 600 }), "You owe C$6.00.");
  assert.equal(sentence({ kind: "square", who: null, cents: 0 }), "You’re square.");
  assert.equal(sentence({ kind: "even", who: null, cents: 0 }), "You’re even overall.");
});

test("changeText", () => {
  const dinner = { title: "Dinner", amount: 14500, currency: "JPY" };
  assert.equal(changeText({ action: "add", kind: "expense", item: dinner }), "Added Dinner ¥14,500.");
  assert.equal(changeText({ action: "edit", kind: "expense", item: dinner }), "Changed Dinner.");
  assert.equal(changeText({ action: "delete", kind: "expense", item: dinner }), "Deleted Dinner.");
  assert.equal(changeText({ action: "restore", kind: "expense", item: dinner }), "Brought back Dinner.");
  const pay = { from: "Aron", to: "Mika", cad: 250 };
  assert.equal(changeText({ action: "stamp", kind: "payment", item: pay }), "Stamped C$250.00 to Mika.");
  assert.equal(changeText({ action: "unstamp", kind: "payment", item: pay }), "Stamp removed.");
  assert.equal(changeText({ action: "restamp", kind: "payment", item: pay }), "Stamp put back.");
  assert.equal(changeText({ action: "undo", kind: "expense", item: dinner }), "Undone.");
});

test("dayShort is the register's day: weekday and date, or Before", () => {
  assert.equal(dayShort("2037-12-12"), "Sat 12");
  assert.equal(dayShort("2037-12-10"), "Thu 10");
  assert.equal(dayShort("2038-01-01"), "Fri 1");
  assert.equal(dayShort("pre"), "Before");
});

test("changeText for a stop", () => {
  const sky = { title: "Shibuya Sky", date: "2037-12-12" };
  assert.equal(changeText({ action: "add", kind: "stop", item: sky }), "Added Shibuya Sky.");
  assert.equal(changeText({ action: "edit", kind: "stop", item: sky }), "Changed Shibuya Sky.");
  assert.equal(changeText({ action: "delete", kind: "stop", item: sky }), "Removed Shibuya Sky.");
  assert.equal(changeText({ action: "restore", kind: "stop", item: sky }), "Put back Shibuya Sky.");
  assert.equal(changeText({ action: "undo", kind: "stop", item: sky }), "Undone.");
});

test("changeText: a stay's booking edited or a stay added says the stay's name", () => {
  assert.equal(changeText({ kind: "stay", action: "edit", item: { name: "Tsubame-so Guest House" } }), "Changed Tsubame-so Guest House.");
  assert.equal(changeText({ kind: "stay", action: "add", item: { name: "Lakeside Airport Inn" } }), "Added Lakeside Airport Inn.");
  assert.equal(changeText({ kind: "stay", action: "undo", item: { name: "x" } }), "Undone.");
});

test("#94: the undo bar's line for a paper for the whole trip", () => {
  const item = { id: "paper0000001", title: "eSIM" };
  assert.equal(changeText({ kind: "paper", action: "add", item }), "Added a document: eSIM.");
  assert.equal(changeText({ kind: "paper", action: "edit", item }), "Changed eSIM.");
  assert.equal(changeText({ kind: "paper", action: "delete", item }), "Removed eSIM.");
  assert.equal(changeText({ kind: "paper", action: "undo", item }), "Undone.");
});
