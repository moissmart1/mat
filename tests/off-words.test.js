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

test("review 3: what a payment not saved says, whoever's it is, and in yen", () => {
  const at = new Date(2037, 11, 11, 13, 20);
  const t = { kind: "refused", from: "Aron", to: "Mika", cad: 50, others: [{ by: "Mika", at: at.toISOString(), cad: 40 }] };
  assert.equal(toldText(t, "Aron", at.getTime()), "Your payment of C$50.00 to Mika wasn’t saved. Mika had already recorded C$40.00 at 13:20, so it was more than you owe now.");
  assert.equal(toldText({ ...t, jpy: 5550 }, "Mika", at.getTime()), "Aron’s payment of ¥5,550 to you wasn’t saved. You had already recorded C$40.00 at 13:20, so it was more than Aron owes now.");
  assert.equal(toldText({ ...t, others: [], why: "That is more than Aron owes now (C$10.00)" }, "Tess", 0), "Aron’s payment of C$50.00 to Mika wasn’t saved. That is more than Aron owes now (C$10.00).");
});

test("structure: no other file types \"No signal\" as its own claim", () => {
  // Each of these says it only for a phone that reports no network: store.js
  // (a write that provably never left), photos.js and photodesk.js (why
  // offline), ready.js (reach false), tips.js (noSignalNow in app.js).
  const allowed = new Set(["format.js", "store.js", "photos.js", "ready.js", "tips.js", "views/photodesk.js"]);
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
