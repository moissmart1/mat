// A stop's time is held against now only through js/plan.js stopMin (a stop
// in its own zone, Stops.tz, is on its day's clock by dayMin). A line outside
// plan.js that reads minutesOf(<stop>.time) beside a now's minutes would
// judge such a stop on the wrong clock (the way home over the date line).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "js");
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith(".js") ? [path.join(dir, e.name)] : []));

test("no stop time is held against now outside plan.js but through stopMin", () => {
  const bad = [];
  for (const file of files(ROOT)) {
    if (path.basename(file) === "plan.js") continue;
    fs.readFileSync(file, "utf8").split("\n").forEach((line, i) => {
      if (/minutesOf\([^()]*\.time\)/.test(line) && /\bnow\.minutes\b|\bnow\(\)|\bminutesNow\b/.test(line)) bad.push(path.relative(ROOT, file) + ":" + (i + 1));
    });
  }
  assert.deepEqual(bad, [], "use stopMin(stop) from js/plan.js");
});
