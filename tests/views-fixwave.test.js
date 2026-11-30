import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { setAsideText, standInRate } from "../js/views/money.js";
import { MAX_UNITS } from "../js/views/register.js";
import { createApi } from "../js/api.js";
import { createStore } from "../js/store.js";

const require = createRequire(import.meta.url);
const P = require("../backend/Pure.js");
const { createFakeBackend } = require("./fake-backend.cjs");

test("the receipt's line about rows left out: one, several, and why (F3)", () => {
  const people = [{ name: "Mika" }, { name: "Aron" }];
  assert.equal(setAsideText([], people), "");
  assert.equal(setAsideText([{ id: "a", reason: "name" }], people), "1 line in the Sheet can’t be read (a name the app doesn’t know). It’s left out of the totals. Tell Mika.");
  assert.equal(setAsideText([{ id: "a", reason: "name" }, { id: "b", reason: "name" }], people), "2 lines in the Sheet can’t be read (a name the app doesn’t know). They’re left out of the totals. Tell Mika.");
  assert.equal(setAsideText([{ id: "a", reason: "amount" }], people), "1 line in the Sheet can’t be read (an amount the app can’t read). It’s left out of the totals. Tell Mika.");
  assert.equal(setAsideText([{ id: "a", reason: "name" }, { id: "b", reason: "amount" }], people), "2 lines in the Sheet can’t be read (a name the app doesn’t know, or an amount the app can’t read). They’re left out of the totals. Tell Mika.");
});

test("#6: the lines that send you to the owner name the trip's first person, or the organiser with no trip", () => {
  const lists = [[{ id: "a", reason: "name" }], [{ id: "a", reason: "name" }, { id: "b", reason: "name" }]];
  for (const list of lists) {
    assert.ok(setAsideText(list, [{ name: "Riko" }, { name: "Sora" }]).endsWith("Tell Riko."));
    for (const none of [undefined, [], [{}], [{ name: " " }]]) assert.ok(setAsideText(list, none).endsWith("Tell the organiser."));
  }
  assert.equal(standInRate([{ name: "Riko" }, { name: "Sora" }]), "Yen is being converted at a stand-in rate of 111. Tell Riko.");
  assert.equal(standInRate([]), "Yen is being converted at a stand-in rate of 111. Tell the organiser.");
});

test("#6: changes.html says the owner's name from the trip kept on the phone, else the organiser", () => {
  const html = fs.readFileSync(new URL("../changes.html", import.meta.url), "utf8");
  assert.ok(html.includes('tell <span id="owner">the organiser</span>.</footer>'));
  const code = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  const said = (getItem) => {
    const span = { textContent: "the organiser" };
    new Function("localStorage", "document", code)({ getItem }, { getElementById: (id) => (id === "owner" ? span : null) });
    return span.textContent;
  };
  const kept = (people) => (k) => (k === "mat.cache" ? JSON.stringify({ rev: 1, data: { people } }) : null);
  assert.equal(said(kept([{ name: "Riko" }, { name: "Sora" }])), "Riko");
  for (const none of [() => null, () => "{", kept([]), kept([{ name: "" }]), () => { throw new Error("blocked"); }]) assert.equal(said(none), "the organiser");
});

test("the register's limit is exactly the backend's, in both currencies (F13)", () => {
  const ok = (amount, currency) => P.validateExpense({ id: "exp0000001", day: "pre", title: "x", amount, currency, paidBy: "Mika", split: ["Mika"] }, ["Mika"]).ok;
  assert.equal(ok(MAX_UNITS.JPY, "JPY"), true);
  assert.equal(ok(MAX_UNITS.JPY + 1, "JPY"), false);
  assert.equal(ok(MAX_UNITS.CAD / 100, "CAD"), true);
  assert.equal(ok((MAX_UNITS.CAD + 1) / 100, "CAD"), false);
});

test("a key the trip refuses is told apart from no key at all, and a later boot starts clean (F5)", async () => {
  const fake = createFakeBackend();
  const map = new Map([["mat.key", "wrong-key-1"]]);
  const storage = { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
  const fetchImpl = async (url, init) => ({ ok: true, status: 200, text: async () => JSON.stringify(await fake(JSON.parse(init.body))) });
  const api = createApi({ url: "https://example.test/exec", getKey: () => storage.getItem("mat.key"), getActor: () => "Mika", fetchImpl });
  const store = createStore({ api, storage, wait: async () => {} });
  await store.boot();
  assert.deepEqual([store.state.status, store.state.keyRefused], ["nokey", true]);
  map.delete("mat.key");
  await store.boot();
  assert.deepEqual([store.state.status, store.state.keyRefused], ["nokey", false]);
  map.set("mat.key", "test-key");
  await store.boot();
  assert.deepEqual([store.state.status, store.state.keyRefused], ["ready", false]);
});
