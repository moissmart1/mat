/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// What a phone keeps to open the optional section's locked files with (js/wrappedvault.js). Made-up content; the
// database is a stand-in (tests/vault-idb.mjs), the keys are the browser's own kind.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { baseKeys, chunkName, open, seal } from "../js/wrappedlock.js";
import { VAULT_DB, VAULT_WAIT_MS, createVault } from "../js/wrappedvault.js";
import { vaultIDB } from "./vault-idb.mjs";

const RAW = { a: Uint8Array.from({ length: 32 }, (_, i) => i + 1), p: Uint8Array.from({ length: 32 }, (_, i) => 200 - i) };
const V = "0123456789ab";
const ID = "00112233445566778899aabbccddeeff";
const LINK = "paper-link-of-tess";
const some = async (more = {}) => ({
  link: LINK, who: "Tess", word: { on: true, v: V, label: "Ferry, wrapped", title: { word: "FERRY", side: "made up", name: "The Ferry", dates: "2037" } },
  list: { v: V, piece: 1080, video: { id: ID, bytes: 900 }, cards: [] }, lock: { cut: 270, base: "/paper-boat/", hid: [ID] }, bases: await baseKeys(RAW), at: 1234, ...more,
});
// A vault whose waits run out only when told to.
function vaultOn(idb = vaultIDB()) {
  const timers = new Set();
  const vault = createVault({ indexedDB: idb, later: (fn) => { const t = { fn }; timers.add(t); return t; }, cancel: (t) => timers.delete(t) });
  return { idb, vault, timers, runOut: () => [...timers].forEach((t) => { timers.delete(t); t.fn(); }) };
}
const values = (idb) => idb.dbs.get(VAULT_DB);
const turns = async (n = 60) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
async function until(check, what) {
  for (const end = Date.now() + 10000; !check(); ) {
    if (Date.now() > end) throw new Error("not within 10 s: " + what);
    await new Promise((r) => setTimeout(r, 2));
  }
}

test("written, then read: the same word, list, lock, person and time, and its keys open what the lock's own do", async () => {
  const { vault, idb } = vaultOn();
  const kept = await some();
  assert.equal(await vault.write(kept), true);
  assert.deepEqual([...values(idb).keys()].sort(), ["a", "at", "p", "s", "w"]);
  const { bases, ...got } = await vault.read(LINK);
  const { link, bases: _, ...put } = kept;
  assert.deepEqual(got, put);
  const both = await baseKeys(RAW, ["encrypt", "decrypt"]);
  for (const cls of ["a", "p"]) {
    assert.equal(await chunkName(bases[cls], V, ID, 3), await chunkName(both[cls], V, ID, 3));
    const sealed = await seal(both[cls], V, ID, 0, 5, Buffer.from("paper"));
    assert.equal(Buffer.from(await open(bases[cls], V, ID, 0, 5, sealed)).toString(), "paper");
  }
  await vault.touch(99);
  assert.equal((await vault.read(LINK)).at, 99);
  assert.equal(idb.live, 0, "no database is left open");
});

test("a look-only link's has no second key, and one that lost it opens nothing", async () => {
  const { vault, idb } = vaultOn();
  const { a } = await baseKeys(RAW);
  assert.equal(await vault.write(await some({ bases: { a, p: null }, lock: { cut: 270, base: "/paper-boat/", hid: [] } })), true);
  assert.equal(values(idb).has("p"), false);
  assert.equal((await vault.read(LINK)).bases.p, null);
  assert.equal(await vault.write(await some()), true);
  values(idb).delete("p");
  assert.equal(await vault.read(LINK), null);
});

test("nothing in the database can be read: no key comes out of it, and no word, title, version, id, path, person or link stands in it", async () => {
  const { vault, idb } = vaultOn();
  await vault.write(await some());
  const found = [];
  let keys = 0;
  const walk = async (x) => {
    if (x instanceof CryptoKey) {
      keys++;
      assert.equal(x.extractable, false);
      for (const how of ["raw", "jwk"]) await assert.rejects(crypto.subtle.exportKey(how, x));
      found.push(Buffer.from(JSON.stringify([x.type, x.algorithm, x.usages])));
    } else if (x instanceof ArrayBuffer) found.push(Buffer.from(x));
    else if (ArrayBuffer.isView(x)) found.push(Buffer.from(x.buffer, x.byteOffset, x.byteLength));
    else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) { found.push(Buffer.from(k)); await walk(v); }
    else found.push(Buffer.from(String(x)));
  };
  for (const [k, v] of values(idb)) { found.push(Buffer.from(k)); await walk(v); }
  assert.equal(keys, 3);
  const marks = [...["Ferry", "FERRY", "made up", "2037", V, ID, "paper-boat", "Tess", LINK].map((x) => Buffer.from(x)), ...[RAW.a, RAW.p].map((x) => Buffer.from(x)).flatMap((k) => [k, Buffer.from(k.toString("hex")), Buffer.from(k.toString("base64"))])];
  for (const mark of marks) assert.equal(found.findIndex((b) => b.includes(mark)), -1, String(mark));
});

test("another link's, a record changed by one byte, a missing entry, a key that could be taken out: null", async () => {
  const { vault, idb } = vaultOn();
  await vault.write(await some());
  assert.equal(await vault.read("paper-link-of-aron"), null);
  assert.equal(await vault.read(""), null);
  const good = new Map(values(idb));
  const loose = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const bent = new Uint8Array(good.get("w").sealed.slice(0));
  bent[7] ^= 1;
  for (const [name, value] of [["s"], ["a"], ["w"], ["at"], ["w", { ...good.get("w"), sealed: bent.buffer }], ["s", loose], ["a", good.get("s")], ["p", loose]]) {
    values(idb).clear();
    for (const [k, v] of good) values(idb).set(k, v);
    if (value) values(idb).set(name, value);
    else values(idb).delete(name);
    assert.equal(await vault.read(LINK), null, name);
  }
});

test("a browser that will not keep it: false, nothing is left and nothing thrown", async () => {
  const { vault, idb } = vaultOn();
  await vault.write(await some());
  idb.failPut = (v) => (v instanceof CryptoKey ? new DOMException("no", "DataCloneError") : null);
  assert.equal(await vault.write(await some()), false);
  assert.equal(idb.dbs.size, 0, "nor what was there before");
  assert.equal(idb.live, 0);
  const none = createVault({ indexedDB: null });
  assert.deepEqual([none.can(), await none.write(await some()), await none.read(LINK), await none.touch(1), await none.wipe()], [false, false, null, undefined, undefined]);
  const throws = createVault({ indexedDB: { open() { throw new Error("SecurityError"); }, deleteDatabase() { throw new Error("SecurityError"); } } });
  assert.deepEqual([await throws.write(await some()), await throws.read(LINK), await throws.wipe()], [false, null, undefined]);
  // Nor a key that could be taken out again, or no link.
  const loose = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  for (const more of [{ bases: { a: loose, p: null } }, { bases: { ...(await some()).bases, p: loose } }, { link: "" }, { link: null }]) assert.equal(await vault.write(await some(more)), false);
});

test("a database that never opens: given up after 3 s; when it opens after all, nothing is written", async () => {
  assert.equal(VAULT_WAIT_MS, 3000);
  const { vault, idb, runOut, timers } = vaultOn();
  idb.hang = { open: true, del: true };
  const wrote = vault.write(await some());
  await until(() => idb.opens === 1, "it is being opened");
  runOut();
  await until(() => idb.opens === 2, "what may be left is wiped");
  runOut();
  await until(() => idb.deleted === 1, "deleted");
  runOut();
  assert.equal(await wrote, false);
  idb.hang = {};
  idb.letGo();
  await turns();
  assert.deepEqual([idb.dbs.size, idb.made, idb.live, timers.size], [0, 0, 0, 0]);
});

test("one that opens only after it was given up is closed again at once: an open one would hold up its deletion", async () => {
  const { vault, idb, runOut, timers } = vaultOn();
  await vault.write(await some());
  idb.hang = { open: true };
  const read = vault.read((await some()).link);
  await until(() => timers.size === 1 && idb.opens === 2, "it is being opened");
  runOut();
  assert.equal(await read, null);
  idb.hang = {};
  idb.letGo();
  await turns();
  assert.deepEqual([idb.live, idb.dbs.size], [0, 1]);
});

test("a write that hangs half way is undone when it is given up: it does not land after the wipe", async () => {
  const { vault, idb, runOut, timers } = vaultOn();
  await vault.write(await some()); // one is there, so the transaction has something to change
  idb.hang = { put: true };
  const wrote = vault.write(await some({ at: 5 }));
  const wiped = vault.wipe();
  await until(() => idb.log.includes("clear") && idb.live === 1 && timers.size === 1, "it hangs");
  await turns(5);
  runOut();
  assert.equal(await wrote, false);
  await wiped;
  idb.hang = {};
  idb.letGo();
  await turns();
  assert.deepEqual([idb.dbs.size, idb.live], [0, 0]);
});

test("a wipe asked during a write comes after it; one whose deletion never answers has emptied it all the same", async () => {
  const { vault, idb, runOut } = vaultOn();
  const wrote = vault.write(await some());
  await vault.wipe();
  assert.equal(await wrote, true);
  assert.equal(idb.dbs.size, 0);
  await vault.write(await some());
  idb.hang = { del: true };
  idb.log.length = 0;
  const wiped = vault.wipe();
  await until(() => idb.deleted > 1 && idb.log.includes("clear") && idb.live === 0, "emptied, then deleted");
  await turns(5);
  assert.deepEqual([...values(idb)], []);
  runOut();
  await wiped;
  assert.equal(await vault.read(LINK), null);
});

test("looking for it, wiping it and its time make no database where there is none", async () => {
  const { vault, idb } = vaultOn();
  assert.equal(await vault.read(LINK), null);
  await vault.touch(5);
  await vault.wipe();
  assert.deepEqual([idb.made, idb.dbs.size, idb.live], [0, 0, 0]);
});

// ---- no key can ever be taken out, and nothing else is written ----
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'])\/\/.*$/gm, "$1");
const read = (f) => strip(readFileSync(new URL("../" + f, import.meta.url), "utf8"));
// The arguments of every call of name, as written.
function calls(src, name) {
  const out = [];
  for (let at = src.indexOf(name + "("); at >= 0; at = src.indexOf(name + "(", at + 1)) {
    const args = [""];
    for (let i = at + name.length + 1, deep = 0; ; i++) {
      const c = src[i];
      if (deep === 0 && c === ")") break;
      if ("([{".includes(c)) deep++;
      if (")]}".includes(c)) deep--;
      if (c === "," && deep === 0) args.push("");
      else args[args.length - 1] += c;
    }
    out.push(args.map((x) => x.trim()));
  }
  return out;
}
test("in the section's code no key can be taken out, no flag says more than 1, and one file alone opens a database, its own", () => {
  const files = [...readdirSync(new URL("../js/", import.meta.url)).map((f) => "js/" + f), ...readdirSync(new URL("../js/views/", import.meta.url)).map((f) => "js/views/" + f)].filter((f) => /\/wrapped[a-z]*\.js$/.test(f));
  assert.ok(files.includes("js/wrappedvault.js") && files.includes("js/wrappedlock.js") && files.length >= 9);
  const where = { importKey: 3, generateKey: 1, deriveKey: 3 }; // where "extractable" stands
  const seen = {};
  for (const f of files) {
    const src = read(f);
    for (const no of ["exportKey", "wrapKey", "unwrapKey", "jwk"]) assert.equal(src.includes(no), false, f + ": " + no);
    assert.equal(/extractable\s*:\s*true/.test(src), false, f);
    for (const [name, at] of Object.entries(where)) for (const args of calls(src, name)) {
      assert.equal(args[at], "false", f + ": " + name);
      seen[name] = (seen[name] || 0) + 1;
    }
    const opens = calls(src, "indexedDB.open");
    assert.deepEqual(opens, f === "js/wrappedvault.js" ? [["VAULT_DB", "1"]] : [], f);
  }
  assert.deepEqual(seen, { importKey: 1, generateKey: 1, deriveKey: 1 });
  const model = calls(read("js/wrapped.js"), "setItem");
  assert.ok(model.length >= 5);
  for (const args of model) assert.equal(args[1], '"1"', args.join());
  const vault = read("js/wrappedvault.js");
  for (const no of ["localStorage", "sessionStorage", "caches", "fetch(", "console.", "document", "location"]) assert.equal(vault.includes(no), false, no);
  assert.deepEqual(calls(vault, "store.put"), [["at", '"at"'], ["s", '"s"'], ["a", '"a"'], ["p", '"p"'], ["{ iv, sealed }", '"w"']]);
  assert.equal(calls(vault, ".put").length, 5);
});
