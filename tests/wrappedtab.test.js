// js/views/wrappedtab.js: how long a video is, as shown and as a screen reader says it.
// The page itself: tests/e2e/wrappedtab.e2e.cjs.
import test from "node:test";
import assert from "node:assert/strict";
import { clockText, spokenTime } from "../js/views/wrappedtab.js";
import { VAULT_KEY, forgetTab, hintDue, keepTab, markTabSeen, tabDue, tabKept, tabToKeep, tabUnseen } from "../js/wrapped.js";
import { clearTrip } from "../js/forget.js";

test("the length of a video, on its button and in its name", () => {
  const all = [[0, "0:00", "0 seconds"], [1, "0:01", "1 second"], [29.4, "0:29", "29 seconds"], [59.6, "1:00", "1 minute"], [80, "1:20", "1 minute 20"], [125, "2:05", "2 minutes 5"]];
  for (const [secs, shown, said] of all) assert.deepEqual([clockText(secs), spokenTime(secs)], [shown, said], String(secs));
  assert.equal(clockText(undefined), "0:00");
});

const memory = () => {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
};

test("what is kept for the tab is one flag, \"1\"; taken off, nothing", () => {
  const s = memory();
  assert.equal(tabKept(s), false);
  keepTab(s, true);
  assert.deepEqual([[...s.m], tabKept(s)], [[["mat.wrappedTab", "1"]], true]);
  keepTab(s, false);
  assert.deepEqual([[...s.m], tabKept(s)], [[], false]);
});

test("a storage that refuses: no flag, and nothing thrown", () => {
  const no = () => {
    throw new Error("no");
  };
  const s = { getItem: no, setItem: no, removeItem: no };
  keepTab(s, true);
  keepTab(s, false);
  assert.equal(tabKept(s), false);
});

test("a refused key, which keeps the small settings, takes the flag off too", () => {
  const s = memory();
  keepTab(s, true);
  clearTrip(s, { keepSettings: true });
  assert.equal(tabKept(s), false);
});

test("the tab's place: by what was kept until a load answers, then by its word alone", () => {
  const base = { viewer: false, over: true, answered: false, word: null, kept: true, handheld: true };
  const due = (more) => tabDue({ ...base, ...more });
  assert.equal(due({}), true);
  assert.equal(due({ kept: false }), false);
  assert.equal(due({ handheld: false }), false);
  assert.equal(due({ viewer: true }), false);
  assert.equal(due({ over: false }), false);
  assert.equal(due({ answered: true }), false, "switched off");
  assert.equal(due({ answered: true, word: {}, kept: false }), true);
  assert.equal(due({ answered: true, word: {}, viewer: true }), false);
});

test("the flag is kept for a word on a phone's own link after the trip, never on a look-only one or during the trip", () => {
  const base = { viewer: false, over: true, word: {} };
  assert.equal(tabToKeep(base), true);
  assert.equal(tabToKeep({ ...base, word: null }), false);
  assert.equal(tabToKeep({ ...base, viewer: true }), false);
  assert.equal(tabToKeep({ ...base, over: false }), false, "still on the trip");
});

test("while the saved trip is not read yet, what was kept holds the tab's place; a phone that kept nothing has none", () => {
  const base = { viewer: false, unread: true, over: false, answered: false, word: null, kept: true, handheld: true };
  assert.equal(tabDue(base), true);
  assert.equal(tabDue({ ...base, kept: false }), false);
  assert.equal(tabDue({ ...base, handheld: false }), false);
  assert.equal(tabDue({ ...base, unread: false }), false, "read, and not over");
});

test("the hint: until the page has been the tab once; its flag is \"1\" and apart from the section's own seen", () => {
  const s = memory();
  s.setItem("mat.wrappedSeen", "1"); // it opened by itself: the tab is still untouched
  assert.equal(tabUnseen(s), true);
  assert.deepEqual([...s.m.keys()], ["mat.wrappedSeen"], "asking leaves nothing behind");
  markTabSeen(s);
  assert.equal(s.getItem("mat.wrappedTabSeen"), "1");
  assert.equal(tabUnseen(s), false);
  keepTab(s, false); // switched off
  assert.equal(tabUnseen(s), false, "switched off and on again: gone for good");
});

test("a wipe or another link takes both of the tab's flags, and the one of what opens it", () => {
  const s = memory();
  keepTab(s, true);
  s.setItem(VAULT_KEY, "1");
  markTabSeen(s);
  forgetTab(s);
  assert.deepEqual([...s.m], []);
  keepTab(s, true);
  s.setItem(VAULT_KEY, "1");
  markTabSeen(s);
  clearTrip(s, { keepSettings: true });
  assert.deepEqual([...s.m], [], "a refused key too");
});

test("a storage that fails: no hint, and nothing thrown", () => {
  const no = () => {
    throw new Error("no");
  };
  assert.equal(tabUnseen({ getItem: no, setItem: no, removeItem: no }), false);
  const full = { getItem: () => null, setItem: no, removeItem: () => {} };
  assert.equal(tabUnseen(full), false, "reads and will not write");
  markTabSeen(full);
  forgetTab({ getItem: no, setItem: no, removeItem: no });
});

test("the hint is on the key in the bar only: not on its own page, a look-only link or a computer", () => {
  const base = { tab: true, active: false, viewer: false, handheld: true, unseen: true };
  assert.equal(hintDue(base), true);
  for (const more of [{ tab: false }, { active: true }, { viewer: true }, { handheld: false }, { unseen: false }]) assert.equal(hintDue({ ...base, ...more }), false, JSON.stringify(more));
});
