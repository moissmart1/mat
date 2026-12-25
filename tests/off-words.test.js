// "No signal" is said only when the phone itself reports no network
// (js/format.js offWord). A view that types the words itself could say them on
// good Wi-Fi again, so the files that may hold them are listed here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { offWord, onceBack, stampedText, toldText } from "../js/format.js";

const read = (f) => readFileSync(new URL("../js/" + f, import.meta.url), "utf8");

test("offWord and onceBack follow the phone's own word on its network", () => {
  assert.equal(offWord({ online: false, hasNetwork: true }), "Can’t reach the trip sheet");
  assert.equal(offWord({ online: false, hasNetwork: false }), "No signal");
  assert.equal(offWord(null), "No signal");
  assert.equal(onceBack({ hasNetwork: true }), "when the trip sheet answers");
  assert.equal(onceBack({ hasNetwork: false }), "when there is signal");
});

test("review 4: a stamp of another day is said with its day", () => {
  const at = new Date(2037, 11, 11, 23, 50).getTime();
  assert.equal(stampedText("Mika", at, at + 60000), "Mika already stamped this at 23:50");
  assert.equal(stampedText("Mika", at, at + 20 * 60000), "Mika already stamped this on Fri Dec 11 at 23:50");
});

test("re-review 4 and 5: what a payment that did not go through says: who, the amount and what to do, in yen too", () => {
  const at = new Date(2037, 11, 11, 13, 20);
  const t = { kind: "refused", from: "Aron", to: "Mika", cad: 50, over: true, others: [{ by: "Mika", at: at.toISOString(), cad: 40 }] };
  assert.equal(toldText(t, "Aron", at.getTime()), "C$50.00 not saved. Mika stamped C$40.00. Check what’s owed.");
  assert.equal(toldText({ ...t, jpy: 5550 }, "Mika", at.getTime()), "¥5,550 not saved. You stamped C$40.00. Check what’s owed.");
  assert.equal(toldText({ ...t, others: [{ by: "Mika", at: t.others[0].at }] }, "Aron", 0), "C$50.00 not saved. Mika stamped first. Check what’s owed.");
  assert.equal(toldText({ ...t, others: [{ by: "Mika", cad: 40 }, { by: "Aron", cad: 5.5 }] }, "Tess", 0), "C$50.00 not saved. Others stamped C$45.50. Check what’s owed.");
  assert.equal(toldText({ ...t, others: [] }, "Aron", 0), "C$50.00 not saved. It’s more than is owed now.");
  assert.equal(toldText({ ...t, over: undefined, others: [] }, "Aron", 0), "C$50.00 not saved. Stamp it again.");
  const same = { kind: "same", by: "Mika", at: at.toISOString(), cad: 50 };
  assert.equal(toldText(same, "Aron", at.getTime()), "Mika already stamped C$50.00 at 13:20");
  assert.equal(toldText({ ...same, jpy: 5550 }, "Aron", at.getTime() + 86400000), "Mika already stamped ¥5,550 on Fri Dec 11 at 13:20");
});

test("re-review 5: the longest of them is two lines of the bar on a phone 390 wide and three at 320", () => {
  // The bar's room for words is 264 and 194 px, a letter of its type 7 on average:
  // 37 and 27 letters a line. The browser case in settle.e2e.cjs measures it.
  const lines = (s, room) => s.split(" ").reduce(([n, at], w) => (at && at + 1 + w.length > room ? [n + 1, w.length] : [n, at ? at + 1 + w.length : w.length]), [1, 0])[0];
  const at = new Date(2037, 11, 23, 23, 58);
  for (const t of [
    { kind: "refused", from: "Aron", to: "Mika", cad: 1480, over: true, others: [{ by: "Yasmina", at: at.toISOString(), cad: 1040 }] },
    { kind: "refused", from: "Aron", to: "Mika", cad: 1480, jpy: 164280, over: true, others: [{ by: "Yasmina", at: at.toISOString(), cad: 1040, jpy: 115440 }] },
    { kind: "refused", from: "Aron", to: "Mika", cad: 1480, over: true, others: [] },
    { kind: "same", by: "Yasmina", at: at.toISOString(), cad: 1480 },
  ]) {
    const s = toldText(t, "Aron", at.getTime() + 86400000);
    assert.ok(lines(s, 37) <= 2, s);
    assert.ok(lines(s, 27) <= 3, s);
  }
});

test("structure: no other file types \"No signal\" as its own claim", () => {
  // Each of these says it only for a phone that reports no network: store.js
  // (a write that provably never left), photos.js and photodesk.js (why
  // offline), ready.js (reach false), tips.js (noSignalNow in app.js), wrappedtab.js (why offline, js/wrapped.js).
  const allowed = new Set(["format.js", "store.js", "photos.js", "ready.js", "tips.js", "views/photodesk.js", "views/wrappedtab.js"]);
  const files = readdirSync(new URL("../js/", import.meta.url), { recursive: true }).map(String).filter((f) => f.endsWith(".js"));
  const saying = files.filter((f) => read(f).split("\n").some((l) => !/^\s*(\/\/|\*)/.test(l) && /["'`]No signal(?! \?)[.·" ]/.test(l.replace(/\s\/\/ .*$/, ""))));
  assert.deepEqual(saying.filter((f) => !allowed.has(f)), []);
});

test("structure: the app hands the store and the Photo Desk the phone's own word, and hears it change", () => {
  const app = read("app.js");
  assert.equal(app.match(/hasNetwork: phoneOnline,/g).length, 2);
  for (const e of ["online", "offline"]) {
    const at = app.indexOf('window.addEventListener("' + e + '"');
    assert.match(app.slice(at, at + 200), /store\.networkChanged\(\)/, e);
  }
});
