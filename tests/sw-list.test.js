// sw.js keeps a hand-written list of the shell files (there is no build
// step). This checks that list against the repo.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { ROOT, readSw, shellList as listIn, shellHash, writtenVersion } from "../scripts/stamp-sw.mjs";

const SRC = readSw();
const shellList = () => listIn(SRC);

function filesUnder(dir) {
  const out = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir + "/" + entry.name;
    if (entry.isDirectory()) out.push(...filesUnder(rel));
    else if (!entry.name.startsWith(".")) out.push(rel);
  }
  return out;
}

test("SW_VERSION is the hash of the shell files", () => {
  const written = writtenVersion(SRC);
  assert.ok(written, 'sw.js has const SW_VERSION = "...";');
  assert.equal(written, shellHash(), "shell changed: run npm run stamp");
});

test("the hash changes when any shell file changes", () => {
  const list = shellList();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mat-sw-"));
  try {
    for (const f of list) {
      const file = f === "./" ? "index.html" : f;
      fs.mkdirSync(path.join(tmp, path.dirname(file)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, file), path.join(tmp, file));
    }
    const before = shellHash(tmp, list);
    assert.equal(before, shellHash(), "same files, same hash");
    fs.appendFileSync(path.join(tmp, "css/money.css"), "\n");
    assert.notEqual(shellHash(tmp, list), before, "one byte more in one file, a new hash");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("the shell list names every file the app needs", () => {
  const list = new Set(shellList());
  const needed = [
    "./",
    "index.html",
    "manifest.webmanifest",
    ...filesUnder("css"),
    ...filesUnder("js"),
    ...fs.readdirSync(path.join(ROOT, "icons")).filter((f) => f.endsWith(".png")).map((f) => "icons/" + f),
  ];
  const missing = needed.filter((f) => !list.has(f));
  assert.deepEqual(missing, [], "missing from SHELL in sw.js");
});

test("the shell list names only files that exist, never tools, tests, backend or scripts", () => {
  const list = shellList();
  assert.equal(new Set(list).size, list.length, "no file twice");
  for (const f of list) {
    if (f === "./") continue;
    assert.ok(fs.existsSync(path.join(ROOT, f)) && fs.statSync(path.join(ROOT, f)).isFile(), f + " is in SHELL but does not exist");
    assert.equal(/^(tools|tests|backend|scripts)\//.test(f), false, f + " must not be cached");
    assert.equal(f, path.posix.normalize(f), f + " is written plainly");
  }
});

test("the worker never touches the trip backend", () => {
  assert.ok(SRC.includes('"script.google.com"') && SRC.includes('"script.googleusercontent.com"'));
  assert.match(SRC, /if \(BACKEND_HOSTS\.includes\(url\.hostname\)\) return;/);
});

// caches.open makes a cache when it is not there. Only the worker's own fills (install, and the
// page's "mat-keep-shell" ask, which deletes what it could not fill) may make a mat-shell- cache;
// a fetch or the page's look at the copy that opened it just after a refill failed left an empty
// one behind (phoneready flake, CI run 46096048563). Lookups use caches.match with cacheName.
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'])\/\/.*$/gm, "$1");
test("only the worker's fills open the shell cache; the page never opens a cache", () => {
  const opens = code(SRC).match(/caches\s*\.open\(\s*SHELL_CACHE\s*\)/g) || [];
  assert.equal(opens.length, 2, "caches.open(SHELL_CACHE) only in install and the mat-keep-shell fill");
  const pageFiles = filesUnder("js").filter((f) => f.endsWith(".js"));
  const opening = pageFiles.filter((f) => /caches\s*\.open\(/.test(code(fs.readFileSync(path.join(ROOT, f), "utf8"))));
  // One exception. The optional section's files are fetched and kept by the page itself, in a cache of their own: a
  // cache is the only place for so much, and it can't be filled without being opened. What is in there is locked: never
  // the key, nor anything that can be read without it. It is told apart from the shell's by its name.
  const KEEPER = "js/wrappedkeep.js";
  assert.deepEqual(opening, [KEEPER], "every other page file looks with caches.match({ cacheName }), never caches.open");
  const keeper = code(fs.readFileSync(path.join(ROOT, KEEPER), "utf8"));
  const found = (re) => (keeper.match(re) || []).map((x) => x.replace(/\s+/g, " "));
  assert.deepEqual(found(/\bKEPT\s*=[^;]*;/g), ['KEPT = "mat-wl-";']);
  assert.deepEqual(found(/\bcaches\s*\.open\([^)]*\)/g), ["caches.open(name)"], "exactly one");
  assert.deepEqual(found(/\bconst name = [^;]*;(?=[^{}]*caches\s*\.open\(name\))/g), ["const name = KEPT + v;"], "its name is built from its own prefix");
  assert.equal(/mat-shell|mat-fonts|SHELL_CACHE/.test(keeper), false, "it never names the worker's caches");
  assert.deepEqual(found(/\bcaches\s*\.delete\([^)]*\)/g), ["caches.delete(name)"]);
  assert.match(keeper, /names\.filter\(\(name\) => name\.startsWith\(KEPT\) && [^)]*\)\.map\(\(name\) => within\(\(\) => caches\.delete\(name\)\)\)/, "and deletes only its own");
  // Nor does the worker touch those: a new version deletes old shells only, and it answers from its two caches alone.
  assert.match(code(SRC), /names\.filter\(\(n\) => n\.startsWith\("mat-shell-"\) && n !== SHELL_CACHE\)/);
  assert.deepEqual((code(SRC).match(/caches\s*\.delete\([^)]*\)/g) || []).sort(), ["caches.delete(SHELL_CACHE)", "caches.delete(n)"]);
  assert.equal(code(SRC).match(/caches\s*\.match\(/g).length, code(SRC).match(/caches\s*\.match\([^)]*, only\)/g).length);
});

// A merge of two branches that both stamped left its marks in sw.js, and every
// other test passed: the stamp matched, and nothing here ran the file (2026-12-26).
test("no file a phone loads carries a merge's marks, and the worker is a script that parses", async () => {
  const { execFileSync } = await import("node:child_process");
  const marked = ["sw.js", "index.html", ...filesUnder("js"), ...filesUnder("css")]
    .filter((f) => /\.(js|html|css)$/.test(f) && fs.existsSync(path.join(ROOT, f)))
    .filter((f) => /^(<{7} |={7}$|>{7} )/m.test(fs.readFileSync(path.join(ROOT, f), "utf8")));
  assert.deepEqual(marked, []);
  execFileSync(process.execPath, ["--check", path.join(ROOT, "sw.js")], { stdio: "pipe" });
});
