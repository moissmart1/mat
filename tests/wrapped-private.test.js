/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The optional section's content is private and never in this public
// repository. What can be told from the files alone: no font of its own, no
// style for a class of its page, and a content rule opened for its video and
// for nothing else.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.(m?js|cjs|css|html)$/.test(f.name) ? [join(dir, f.name)] : []));
const read = (f) => readFileSync(join(ROOT, f), "utf8");

// A font rule or a font's bytes. The bare word is in the code that takes such rules out.
const hasFont = (text) => /@font-face\s*(\/\*[\s\S]*?\*\/\s*)*\{/i.test(text) || /data:(font|application\/(x-)?font)/i.test(text);
const hasPageClass = (css) => /\.c-/.test(css.replace(/\/\*[\s\S]*?\*\//g, ""));

// The content rule as version 101 had it, but for the section's video.
const RULE = "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' https://script.google.com https://script.googleusercontent.com https://fonts.googleapis.com https://fonts.gstatic.com; img-src 'self' data: blob: https:; manifest-src 'self' blob:; worker-src 'self'; base-uri 'none'; form-action 'none'";
const parts = (rule) => rule.split(";").map((s) => s.trim()).filter(Boolean);
function ruleOk(rule) {
  const now = parts(rule);
  const at = now.indexOf("media-src blob:");
  if (at !== -1) now.splice(at, 1);
  return JSON.stringify(now) === JSON.stringify(parts(RULE));
}

test("no font rule and no font's bytes in what is published or in the tools", () => {
  assert.equal(hasFont("a{b:c}\n@font-face {font-family:X}"), true);
  assert.equal(hasFont("@FONT-FACE/* x */{"), true);
  assert.equal(hasFont("src:url(data:font/woff2;base64,AA)"), true);
  assert.equal(hasFont('banned = ["@font-face", "url("]'), false);
  const all = ["js", "css", "backend", "scripts"].flatMap(files);
  assert.ok(all.length > 50);
  assert.deepEqual(all.filter((f) => hasFont(read(f))), []);
  assert.equal(hasFont(read("index.html")), false);
});

test("the section's own style sheet names no class of the page and fetches nothing", () => {
  assert.equal(hasPageClass(".wr .c-one{a:b}"), true);
  assert.equal(hasPageClass("/* .c-one */ .wr-c{a:b}"), false);
  assert.equal(hasPageClass(read("css/wrapped.css")), false);
  assert.equal(/url\(/.test(read("css/wrapped.css").replace(/\/\*[\s\S]*?\*\//g, "")), false);
});

test("the page's content rule is the one it had, and media-src blob: alone", () => {
  assert.equal(ruleOk(RULE), true);
  assert.equal(ruleOk(RULE.replace("; manifest-src", "; media-src blob:; manifest-src")), true);
  for (const bad of [RULE + "; media-src blob: https:", RULE + "; media-src *", RULE + "; media-src blob:; media-src blob:", RULE.replace("script-src 'self'", "script-src 'self' blob:"), RULE.replace("font-src https://fonts.gstatic.com", "font-src https://fonts.gstatic.com blob:"), RULE.replace("; base-uri 'none'", "")]) assert.equal(ruleOk(bad), false, bad);
  const rules = [...read("index.html").matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/gi)];
  assert.equal(rules.length, 1);
  assert.equal(ruleOk(rules[0][1]), true);
  assert.ok(parts(rules[0][1]).includes("media-src blob:"));
});

test("the player never makes markup from a text", () => {
  for (const f of ["js/wrapped.js", "js/wrappeddraw.js", "js/views/wrapped.js", "js/views/wrappedplay.js"]) {
    for (const word of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "srcdoc", 'setAttribute("style"', "console."]) assert.equal(read(f).includes(word), false, f + ": " + word);
  }
});
