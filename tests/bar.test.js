/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The bottom bar with the Photo Desk's key (look A, the owner's pick 2026-12-11):
// Photos takes You's place, so the bar is still four keys and Ring up in the
// middle. Read from the files: the keys in the bar, the rule that hides You
// only in the phone's bar, and that the Photos key looks like every other key.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const html = read("index.html");
const money = read("css/money.css");
const days = read("css/days.css");
const app = read("js/app.js");
const you = read("js/views/you.js");

// The rail's own query (held sideways, and WIDE), and the phone's bar: exactly the rest.
const RAIL = "@media (orientation:landscape) and (max-height:520px), (min-width:1000px) and (min-height:521px){";
const PHONE_BAR = "@media (orientation:portrait) and (max-width:999px), (orientation:portrait) and (max-height:520px), (min-height:521px) and (max-width:999px){";
// Every block under that query in a stylesheet, joined.
const phoneBar = (css) => css.split(PHONE_BAR).slice(1).map((b) => b.slice(0, b.indexOf("\n}"))).join("\n");

test("the bar holds exactly Days, To-do, Tickets, Wrapped, Money, Photos, Settings and Add, in that order", () => {
  const nav = html.match(/<nav class="nav" id="nav">([\s\S]*?)<\/nav>/);
  assert.ok(nav, "the bar is in index.html");
  const keys = [...nav[1].matchAll(/<button\b([^>]*)>/g)].map(([, a]) => (a.match(/\bid="([^"]+)"/) || a.match(/data-tab="([^"]+)"/))[1]);
  assert.deepEqual(keys, ["days", "beforeBtn", "ticketsBtn", "wrappedBtn", "money", "photosBtn", "youBtn", "ring"]);
  const photos = nav[1].match(/<button\b[^>]*id="photosBtn"[^>]*>([\s\S]*?)<\/button>/);
  assert.match(photos[0], /\bhidden\b/, "hidden until the desk can be opened");
  assert.match(nav[1].match(/<button\b[^>]*id="wrappedBtn"[^>]*>/)[0], /\bhidden\b/, "hidden until the trip is over, on a phone that may see it");
  assert.equal(photos[1], "Photos<small>写真部</small>", "the word and 写真部, no icon, no pill");
});

test("Settings leaves the phone's bar only while Photos is in it; the rail keeps it", () => {
  assert.match(phoneBar(money), /\.nav\.has-photos #youBtn\{display:none\}/);
  assert.ok(money.includes(RAIL), "the rail's query is unchanged");
  // The two queries never both hold: no rule in the rail hides You.
  const rail = money.slice(money.indexOf(RAIL));
  assert.doesNotMatch(rail.slice(0, rail.indexOf("\n}\n")), /youBtn/);
});

test("no rule gives the Photos key its own width, height, background or font", () => {
  for (const [name, css] of [["money.css", money], ["days.css", days]]) {
    for (const m of css.matchAll(/([^{}]*#photosBtn[^{}]*)\{([^}]*)\}/g)) {
      assert.doesNotMatch(m[2], /(^|;)\s*(width|min-width|max-width|height|min-height|max-height|flex|background|font|letter-spacing)\b/, name + ": " + m[0]);
    }
  }
});

test("Settings in the corner (look C): the seals show only where the bar is at the foot, with a trip and not on a view-only link; v87's tags are gone", () => {
  const base = read("css/base.css");
  assert.match(base, /\.set-seal\{display:none;[^}]*min-width:44px;min-height:44px/, "hidden by default, a 44 px target");
  assert.match(phoneBar(base), /\.phone\.has-seal \.set-seal\{display:flex\}/);
  // The rail's query never shows a seal: the Settings key stands in the rail there.
  for (const css of [base, money, days]) {
    for (const block of css.split(RAIL).slice(1)) assert.doesNotMatch(block.slice(0, block.indexOf("\n}")), /set-seal|has-seal/);
  }
  // One seal per screen, each opening Settings; class has-seal only with a trip loaded and not on a view-only link.
  for (const id of ["sealDays", "sealBefore", "sealTickets", "sealWrapped", "sealMoney"]) assert.match(app, new RegExp('settingsSeal\\("' + id + '"\\)'), id);
  assert.match(app, /const settingsSeal = \(id\) => mountSettingsSeal\(store, \{ id, onOpen: \(b\) => openYou\(b\) \}\);/);
  assert.match(app, /const sealsOn = \(\) => store\.state\.status === "ready" && !viewer\(\);/);
  // Version 87's 設定 You tag on Days, its key on Money and its one-time tag are gone.
  for (const [name, src] of [["css/days.css", days], ["css/money.css", money], ["js/app.js", app], ["js/views/days.js", read("js/views/days.js")], ["js/views/money.js", read("js/views/money.js")]]) {
    assert.doesNotMatch(src, /bar-you|youTag|youHist|tip\("youMoved"/, name);
  }
});

test("focus comes back to the seal of the screen showing before the bar's Settings key", () => {
  const at = app.indexOf("function youKey() {");
  const body = app.slice(at, app.indexOf("\n  }", at));
  assert.match(body, /if \(usableKey\(youFrom\)\) return youFrom;/);
  assert.match(body, /\["sealDays", "sealBefore", "sealTickets", "sealWrapped", "sealMoney", "youBtn"\]/);
});

test("the Photos key needs the load's word: trip.photoDesk \"on\", never a look-only link; no test-only way round it", () => {
  const at = app.indexOf("const photosKeyOn = () => {");
  assert.ok(at !== -1);
  const body = app.slice(at, app.indexOf("\n  };", at));
  assert.match(body, /if \(viewer\(\) \|\| !t \|\| t\.photoDesk !== "on"\) return false;/);
  assert.doesNotMatch(app, /NOPHOTOSKEY/);
  assert.doesNotMatch(read("tests/e2e/helpers.cjs"), /NOPHOTOSKEY|photosKey/);
});

test("nothing gives focus to the You key by name: every way back goes through youKey()", () => {
  // The one place left that names it: its own click listener.
  const named = [...app.matchAll(/getElementById\("youBtn"\)/g)].length;
  assert.equal(named, 2, "the listener and layBar's handle");
  assert.match(app, /const youBtn = document\.getElementById\("youBtn"\);/);
  assert.match(app, /document\.getElementById\("youBtn"\)\.addEventListener\("click", \(ev\) => openYou\(ev\.currentTarget\)\);/);
  for (const sheet of ["ready", "tripCheck", "links", "papers"]) assert.doesNotMatch(app, new RegExp(sheet + '\\.open\\(document\\.getElementById\\("youBtn"\\)'), sheet);
  assert.doesNotMatch(you, /getElementById\("youBtn"\)\.focus|const btn = document\.getElementById\("youBtn"\)/, "You's Done goes back through youKey()");
  assert.doesNotMatch(you, /setPhotos/, "the temporary Photo Desk row has left You");
});
