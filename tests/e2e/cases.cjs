// Every browser-test case, by file, without a browser or the test queue:
//   node tests/e2e/cases.cjs   prints [{ file, cases: [name, ...] }] as JSON
//   node tests/e2e/cases.cjs --engine webkit   the WebKit slice's files only
//     (tests/e2e/engines.cjs), less the cases that skip WebKit
// The release gate (scripts/gate-ci.mjs) uses it to know which `ok` lines each
// slice's log on GitHub must show, whatever the workflow under test says.
// Reads the cases the way run.cjs does (casesOf).

const fs = require("fs");
const path = require("path");
const { WEBKIT_FILES, engineOf, skipWhy } = require("./engines.cjs");

function casesOf(file, engine) {
  const mod = require(file);
  const base = path.basename(file, ".e2e.cjs");
  if (typeof mod === "function") return [base];
  if (Array.isArray(mod)) return mod.filter((c) => !(engine && skipWhy(c, engine, base))).map((c) => c.name);
  throw new Error(base + ": export an array of { name, run } or one async function");
}

// engine: none for the whole suite (Chrome's slices); "webkit" for the WebKit slice.
function listCases(dir = __dirname, engine = null) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".e2e.cjs")).sort();
  if (engine === "webkit") {
    const missing = WEBKIT_FILES.filter((f) => !files.includes(f));
    if (missing.length) throw new Error("The WebKit slice names files that are not here: " + missing.join(", "));
  }
  return files
    .filter((f) => engine !== "webkit" || WEBKIT_FILES.includes(f))
    .map((file) => ({ file, cases: casesOf(path.join(dir, file), engine) }));
}

module.exports = { listCases };

if (require.main === module) {
  const at = process.argv.indexOf("--engine");
  const engine = at > 0 ? engineOf(process.argv[at + 1]) : null;
  process.stdout.write(JSON.stringify(listCases(__dirname, engine === "chrome" ? null : engine)) + "\n");
  setTimeout(() => process.exit(0), 50); // a test file's helpers may hold a timer open
}
