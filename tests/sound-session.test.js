// An iPhone's ringer switch silences Web Audio unless the page says its sound is music (navigator.audioSession): every
// file that makes such sound says so, or is named here as one the switch is meant to silence.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const FOLLOWS_THE_SWITCH = [
  "js/sound.js", // the short stamp sound: a phone set to silent wants none
];
const root = new URL("../", import.meta.url);
const read = (file) => readFileSync(new URL(file, root), "utf8");

test("every file with Web Audio says its sound is music, or follows the ringer switch on purpose", () => {
  const sounding = readdirSync(new URL("js/", root), { recursive: true })
    .map((f) => "js/" + f.replaceAll("\\", "/"))
    .filter((f) => /\.[cm]?js$/.test(f) && read(f).includes("AudioContext"));
  assert.ok(sounding.includes("js/views/wrappedsound.js"), "the files are found");
  assert.deepEqual(sounding.filter((f) => !read(f).includes("audioSession") && !FOLLOWS_THE_SWITCH.includes(f)), []);
  assert.deepEqual(FOLLOWS_THE_SWITCH.filter((f) => !sounding.includes(f)), [], "named, but makes no such sound");
});
