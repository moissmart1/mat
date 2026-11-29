import test from "node:test";
import assert from "node:assert/strict";
import { copyText } from "../js/clip.js";

// A fake page: no clipboard API, a textarea that records what was done to it.
function fakePage(copyResult) {
  const calls = [];
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
  globalThis.document = {
    body: { append() { calls.push("append"); } },
    createElement() {
      return {
        style: {}, value: "", setAttribute() {}, select() { calls.push("select"); },
        setSelectionRange(a, b) { calls.push("range " + a + "-" + b); }, remove() { calls.push("remove"); },
      };
    },
    execCommand(c) { calls.push(c); return copyResult; },
  };
  return calls;
}

test("the selection copy sets the selection range for iPhone", async () => {
  const calls = fakePage(true);
  assert.equal(await copyText("Shibuya Sky"), true);
  assert.deepEqual(calls, ["append", "select", "range 0-11", "copy", "remove"]);
});
test("the selection copy answers false when nothing was copied", async () => {
  fakePage(false);
  assert.equal(await copyText("x"), false);
  fakePage(undefined);
  assert.equal(await copyText("x"), false);
});
