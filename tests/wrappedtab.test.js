// js/views/wrappedtab.js: how long a video is, as shown and as a screen reader says it.
// The page itself: tests/e2e/wrappedtab.e2e.cjs.
import test from "node:test";
import assert from "node:assert/strict";
import { clockText, spokenTime } from "../js/views/wrappedtab.js";

test("the length of a video, on its button and in its name", () => {
  const all = [[0, "0:00", "0 seconds"], [1, "0:01", "1 second"], [29.4, "0:29", "29 seconds"], [59.6, "1:00", "1 minute"], [80, "1:20", "1 minute 20"], [125, "2:05", "2 minutes 5"]];
  for (const [secs, shown, said] of all) assert.deepEqual([clockText(secs), spokenTime(secs)], [shown, said], String(secs));
  assert.equal(clockText(undefined), "0:00");
});
