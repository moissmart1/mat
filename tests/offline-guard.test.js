// Guard: nothing may set the app offline except the approved path in js/store.js.
//
// Version 74 fixed a live bug: ONE failed request set state.online = false and showed
// "No signal" on good Wi-Fi. A network failure must go through store.js call(), which asks
// noAnswerMeans() and, when unsure, confirmSignal() (an 8 s confirming "rev") before
// offline is set. Only a failure that was never sent (navigator.onLine false) or the
// confirming rev itself may set it at once.
//
// APPROVED is the whole list of functions allowed to set offline, as [file, function name]:
//   js/store.js  call()  the single place; it sets offline only when noAnswerMeans() says "off".
// Setting online TO true is always fine and is not checked.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const APPROVED = [["js/store.js", "call"]];
const HOW =
  "Route network failures through store.js confirmSignal (call() + noAnswerMeans); see version 74. " +
  "Never set online to false anywhere else.";

function jsFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...jsFiles(p));
    else if (/\.(m?js|cjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

// Blank out comments and string contents (same length, so offsets and lines stay true).
function strip(src) {
  let out = "";
  let i = 0;
  const blank = (s) => s.replace(/[^\n]/g, " ");
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (c === "/" && n === "/") {
      const e = src.indexOf("\n", i);
      const end = e === -1 ? src.length : e;
      out += blank(src.slice(i, end)); i = end;
    } else if (c === "/" && n === "*") {
      const e = src.indexOf("*/", i + 2);
      const end = e === -1 ? src.length : e + 2;
      out += blank(src.slice(i, end)); i = end;
    } else if (c === "/" && /[(,=:[!&|?{};+\-*%<>~^]$|^$/.test(out.replace(/\s+$/, "").slice(-1)) || (c === "/" && /(return|typeof|case)$/.test(out.replace(/\s+$/, "")))) {
      // a regex literal (a "/" where a value is expected): skip it, quotes inside included
      let j = i + 1, cls = false;
      while (j < src.length && src[j] !== "\n" && (cls || src[j] !== "/")) {
        if (src[j] === "\\") j += 1; else if (src[j] === "[") cls = true; else if (src[j] === "]") cls = false;
        j += 1;
      }
      out += blank(src.slice(i, j + 1)); i = j + 1;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      out += c + blank(src.slice(i + 1, j)) + c; i = j + 1;
    } else { out += c; i += 1; }
  }
  return out;
}

// Every way of writing offline: an assignment, an object key, or a property write whose
// value is not the literal true. Local declarations (const online = ...) are not state.
const SETS = [
  /\bonline\s*=(?!=)\s*(?!\s)(?!true\b)/g,           // state.online = x  /  online = x
  /\bonline\s*:\s*(?:false\b|!|0\b|null\b|undefined\b)/g, // { online: false } in a state update (online: s.online is a read)
  /\[\s*(["'`])online\1\s*\]\s*=(?!=)\s*(?!\s)(?!true\b)/g, // state["online"] = x
  /["'`]online["'`]\s*[,)]/g,                  // defineProperty / Reflect.set(state, "online", x)
];
const lineOf = (s, at) => s.slice(0, at).split("\n").length;

function findings(rel, code) {
  const hits = [];
  for (const re of SETS) {
    for (const m of code.matchAll(re)) {
      const before = code.slice(Math.max(0, m.index - 12), m.index);
      if (/(const|let|var)\s+$/.test(before)) continue; // a local variable
      hits.push({ rel, at: m.index, line: lineOf(code, m.index) });
    }
  }
  return hits;
}

// [start, end) of the body of `function name(` in stripped code, by brace matching.
function bodyOf(code, name) {
  const m = new RegExp(`function\\s+${name}\\s*\\(`).exec(code);
  if (!m) return null;
  let i = code.indexOf("{", code.indexOf(")", m.index));
  const start = i;
  for (let d = 0; i < code.length; i += 1) {
    if (code[i] === "{") d += 1;
    if (code[i] === "}" && --d === 0) return [start, i + 1];
  }
  return null;
}

const files = [...jsFiles(path.join(ROOT, "js")), ...(fs.existsSync(path.join(ROOT, "sw.js")) ? [path.join(ROOT, "sw.js")] : [])];
const stripped = new Map(files.map((f) => [path.relative(ROOT, f), strip(fs.readFileSync(f, "utf8"))]));

test("offline is set only by the approved function in js/store.js", () => {
  const bad = [];
  for (const [rel, code] of stripped) {
    const ranges = APPROVED.filter(([f]) => f === rel).map(([, fn]) => {
      const r = bodyOf(code, fn);
      assert.ok(r, `approved function ${fn}() is gone from ${rel}; update APPROVED in tests/offline-guard.test.js`);
      return r;
    });
    for (const h of findings(rel, code)) {
      if (!ranges.some(([a, b]) => h.at >= a && h.at < b)) bad.push(`${rel}:${h.line}`);
    }
  }
  assert.deepEqual(bad, [], `Something sets the app offline outside the approved path (${bad.join(", ")}). ${HOW}`);
});

test("the approved offline set in call() is gated by noAnswerMeans and the network code", () => {
  const code = stripped.get("js/store.js");
  const raw = fs.readFileSync(path.join(ROOT, "js/store.js"), "utf8");
  const [a, b] = bodyOf(code, "call");
  const body = code.slice(a, b);
  const hits = findings("js/store.js", code).filter((h) => h.at >= a && h.at < b);
  assert.equal(hits.length, 1, `call() must set offline in exactly one place. ${HOW}`);
  const g = /noAnswerMeans\(\{[^}]*\}\)\s*===\s*"off"\s*\)\s*\{/.exec(raw.slice(a, b)); // raw text: strings are blanked in `body`, offsets are the same
  assert.ok(g, `the offline set in call() must sit under noAnswerMeans(...) === "off". ${HOW}`);
  assert.ok(hits[0].at - a > g.index, `the offline set must come after the noAnswerMeans check. ${HOW}`);
  assert.match(raw.slice(a, b), /confirmSignal\(\)/, `call() must still start confirmSignal when unsure. ${HOW}`);
});
