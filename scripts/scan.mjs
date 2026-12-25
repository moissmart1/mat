// The repository is public. This looks through every tracked text file for
// what must never be in it: a real address, a deployment or Sheet id, or any
// string from the private list (~/.config/mat/private.txt: the keys, and
// names, links and addresses from the trip's own Sheet; `npm run private`
// rebuilds it from the live trip).
//
//   npm run scan
//   node scripts/scan.mjs --patterns-only   where there is no private list (the
//                                           pull request check): the address
//                                           and id rules only. The release
//                                           gate always uses the full list.
//
// It never prints what it found, only where.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { PRIVATE_DIR, ROOT, git, readConfig } from "./release-lib.mjs";

const BINARY = /\.(png|jpe?g|ico|gif|webp|woff2?|ttf|otf|mp3|wav|m4a|pdf)$/i;
const MAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const SAFE_MAIL = /@(?:[a-z0-9-]+\.)*(example\.(com|net|org)|test|anthropic\.com)$/i;
const NOT_MAIL = /\.(png|jpe?g|svg|js|mjs|cjs|css|json|html|md)$/i;
const DEPLOY = /AKfy[A-Za-z0-9_-]{20,}/g;
const GOOGLE_ID = /(?<![A-Za-z0-9_-])1[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g;

// An entry is checked when it has 6 characters or more, or 4 or 5 and it has
// a digit or is all upper case (a booking code), so a short code is caught
// without flagging common four and five letter words.
export function worthChecking(s) {
  if (s.length >= 6) return true;
  if (s.length < 4) return false;
  return /\d/.test(s) || (/[A-Z]/.test(s) && s === s.toUpperCase());
}

// The list, and beside it the optional section's own words when there are
// any (wrapped-private.txt, written by `node scripts/wrapped.mjs private`).
export function privateWords(file = join(PRIVATE_DIR, "private.txt")) {
  if (!existsSync(file)) return null;
  const more = join(dirname(file), "wrapped-private.txt");
  return [file, more].filter((f) => existsSync(f)).flatMap((f) => readFileSync(f, "utf8").split("\n")).map((s) => s.trim()).filter(worthChecking);
}

// [{ rule, line }] for one file's text.
export function findings(text, { deployId = "", words = [] } = {}) {
  const out = [];
  const lower = text.toLowerCase();
  const lineOf = (i) => text.slice(0, i).split("\n").length;
  for (const m of text.matchAll(MAIL)) {
    if (!SAFE_MAIL.test(m[0]) && !NOT_MAIL.test(m[0])) out.push({ rule: "an address that is not an example address", line: lineOf(m.index) });
  }
  for (const m of text.matchAll(DEPLOY)) {
    if (m[0] !== deployId) out.push({ rule: "a deployment id other than the app's own", line: lineOf(m.index) });
  }
  for (const m of text.matchAll(GOOGLE_ID)) out.push({ rule: "what looks like a Google file id", line: lineOf(m.index) });
  for (const w of words) {
    const i = lower.indexOf(w.toLowerCase());
    if (i !== -1) out.push({ rule: "a string from the private list", line: lineOf(i) });
  }
  return out;
}

// [{ file, rule, line }] for every tracked file.
export function scanTree(root = ROOT, { patternsOnly = false } = {}) {
  const words = patternsOnly ? privateWords() || [] : privateWords();
  if (words === null) {
    return [{ file: "(setup)", rule: "the private list is missing: run `npm run private` (it needs ~/.config/mat/env)", line: 0 }];
  }
  const { deployId } = readConfig(root);
  const out = [];
  for (const file of git(["ls-files"], root).split("\n").filter(Boolean)) {
    if (BINARY.test(file) || !existsSync(join(root, file))) continue;
    const text = readFileSync(join(root, file), "utf8");
    for (const f of findings(text, { deployId, words })) out.push({ file, ...f });
  }
  return out;
}

// [{ commit, file, rule, line }] for every commit in `commits`: its message,
// every path in its tree, and the contents of every file in its tree, read
// from Git's objects (not from a diff, which a NUL byte or a `-diff`/`binary`
// attribute, even one in .git/info/attributes, turns into "Binary files
// differ" with nothing to read). So an intermediate version that is no longer
// in the checkout is read as well. A file shared by many commits is read once,
// and a finding is said once. Fails closed: a shallow repository or a git
// error throws, and with no private list the answer is a finding. It never
// says what it found, only where. Used by the push check (scanOutgoing) and by
// the gate before it pushes a ci/ branch.
export function scanCommits(commits, root = ROOT, { words, deployId } = {}) {
  const list = words === undefined ? privateWords() : words;
  if (list === null) return [{ commit: "(setup)", file: "(setup)", rule: "the private list is missing: run `npm run private` (it needs ~/.config/mat/env)", line: 0 }];
  const rules = { words: list, deployId: deployId === undefined ? readConfig(root).deployId : deployId };
  const read = (...args) => execFileSync("git", ["--no-replace-objects", ...args], {
    cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024,
  });
  if (read("rev-parse", "--is-shallow-repository").trim() !== "false") throw new Error("Incomplete history (a shallow clone)");
  const out = [];
  const seenBlob = new Set();
  const seenPath = new Set();
  for (const sha of commits) {
    const commit = sha.slice(0, 7);
    for (const f of findings(read("show", "-s", "--format=%B", sha), rules)) out.push({ commit, file: "(commit message)", ...f });
    for (const entry of read("ls-tree", "-rz", sha).split("\0").filter(Boolean)) {
      const tab = entry.indexOf("\t");
      const [, type, oid] = entry.slice(0, tab).split(" ");
      const path = entry.slice(tab + 1);
      // A path that holds something private is never said, not even for its contents.
      const named = findings(path, rules);
      const where = named.length ? "(a file name)" : path;
      if (!seenPath.has(path)) {
        seenPath.add(path);
        for (const f of named) out.push({ commit, file: where, rule: f.rule, line: 0 });
      }
      if (type !== "blob" || BINARY.test(path) || seenBlob.has(oid)) continue;
      seenBlob.add(oid);
      for (const f of findings(read("cat-file", "blob", oid), rules)) out.push({ commit, file: where, ...f });
    }
  }
  return out;
}

// For the push check: how many findings in every commit the push sends (a new
// branch: everything not already on origin's dev or main). Throws when there
// is no private list or the history is incomplete.
export function scanOutgoing(root, localSha, remoteSha) {
  const read = (...args) => execFileSync("git", ["--no-replace-objects", ...args], {
    cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024,
  });
  if (read("rev-parse", "--is-shallow-repository").trim() !== "false") throw new Error("Incomplete history");
  const words = privateWords();
  if (words === null) throw new Error("Missing private list");
  const exclude = /^0+$/.test(remoteSha)
    ? read("for-each-ref", "--format=%(objectname)", "refs/remotes/origin/dev", "refs/remotes/origin/main").trim().split(/\s+/).filter(Boolean)
    : [remoteSha];
  const commits = read("rev-list", localSha, "--not", ...exclude).trim().split(/\s+/).filter(Boolean);
  return scanCommits(commits, root, { words, deployId: readConfig(root).deployId }).length;
}

function main() {
  const patternsOnly = process.argv.includes("--patterns-only");
  const found = scanTree(ROOT, { patternsOnly });
  if (!found.length) {
    console.log("scan: nothing private in the tracked files" + (patternsOnly && privateWords() === null ? " (address and id rules only: no private list here)" : ""));
    return;
  }
  for (const f of found) console.log("scan: " + f.file + ":" + f.line + "  " + f.rule);
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
