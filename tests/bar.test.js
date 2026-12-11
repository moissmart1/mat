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

test("the bar holds exactly Days, Before, Tickets, Money, Photos, You and Ring up, in that order", () => {
  const nav = html.match(/<nav class="nav" id="nav">([\s\S]*?)<\/nav>/);
  assert.ok(nav, "the bar is in index.html");
  const keys = [...nav[1].matchAll(/<button\b([^>]*)>/g)].map(([, a]) => (a.match(/\bid="([^"]+)"/) || a.match(/data-tab="([^"]+)"/))[1]);
  assert.deepEqual(keys, ["days", "beforeBtn", "ticketsBtn", "money", "photosBtn", "youBtn", "ring"]);
  const photos = nav[1].match(/<button\b[^>]*id="photosBtn"[^>]*>([\s\S]*?)<\/button>/);
  assert.match(photos[0], /\bhidden\b/, "hidden until the desk can be opened");
  assert.equal(photos[1], "Photos<small>写真部</small>", "the word and 写真部, no icon, no pill");
});

test("You leaves the phone's bar only while Photos is in it; the rail keeps it", () => {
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

test("the 設定 You tags show only in the phone's bar while Photos is in it", () => {
  assert.match(days, /\.bar-you\{[^}]*display:none/, "hidden by default");
  assert.match(phoneBar(days), /\.phone\.has-photos \.bar-you\{display:inline-flex\}/);
  assert.match(days, /\.bar-you::after\{content:"";position:absolute;inset:-4px -8px -18px\}/, "a hit area 44 px tall (22 + 4 + 18)");
  assert.match(money, /#youHist\{margin-left:8px;display:none\}/);
  assert.match(phoneBar(money), /\.phone\.has-photos #youHist:not\(\[hidden\]\)\{display:inline-flex\}/);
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
