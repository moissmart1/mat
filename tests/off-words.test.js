// "No signal" is said only when the phone itself reports no network
// (js/format.js offWord). A view that types the words itself could say them on
// good Wi-Fi again, so the files that may hold them are listed here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { offWord, onceBack } from "../js/format.js";

const read = (f) => readFileSync(new URL("../js/" + f, import.meta.url), "utf8");

test("offWord and onceBack follow the phone's own word on its network", () => {
  assert.equal(offWord({ online: false, hasNetwork: true }), "Can’t reach the trip sheet");
  assert.equal(offWord({ online: false, hasNetwork: false }), "No signal");
  assert.equal(offWord(null), "No signal");
  assert.equal(onceBack({ hasNetwork: true }), "when the trip sheet answers");
  assert.equal(onceBack({ hasNetwork: false }), "when there is signal");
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
