/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The optional section's locked files: the one place that knows their format,
// "mat-wl1". Pure: no page, no network, nothing kept but keys in memory. The
// phone opens files with it, the owner's tool (scripts/wrapped-locked.mjs)
// makes them with it.
//
// A pack has two random keys: a for what every link that may see the section
// gets, p for what a look-only link does not. Each video is a stream of its
// own, named by its id; everything else of a class is joined, sorted by id, in
// the stream "A" or "P". A stream is cut in chunks of `cut` bytes, each a file:
// AES-256-GCM, a key per stream (HKDF-SHA-256 of the class's key), the chunk's
// number as nonce. That is safe because a pack's keys are drawn anew each time
// it is locked and each chunk is locked once. What a file is and where it
// belongs is authenticated with it, so one that was changed, cut, renamed or
// moved does not open. A file's name comes from the key too.

export const FORMAT = "mat-wl1";
export const TAG = 16;

const ID = /^[0-9a-f]{32}$/;
const BASE = /^\/[a-z0-9][a-z0-9-]{0,38}\/$/;
const KEY = /^[A-Za-z0-9+/]{43}=$/;
const text = new TextEncoder();
const subtle = () => globalThis.crypto.subtle;

const keyBytes = (raw) => (typeof raw === "string" && KEY.test(raw) ? Uint8Array.from(atob(raw), (c) => c.charCodeAt(0)) : null);

// The answer's lock, checked against the list's piece (characters): { cut,
// base, a, p, hid }, p null and hid empty on a look-only link. null when
// anything is off: then the old way.
export function lockFrom(raw, piece) {
  if (!raw || typeof raw !== "object" || !Number.isInteger(raw.cut) || raw.cut < 1 || raw.cut !== piece / 4) return null;
  if (typeof raw.base !== "string" || !BASE.test(raw.base)) return null;
  const a = keyBytes(raw.a);
  if (!a) return null;
  // p and hid come together or not at all.
  if (raw.p === undefined && raw.hid === undefined) return { cut: raw.cut, base: raw.base, a, p: null, hid: new Set() };
  const p = keyBytes(raw.p);
  if (!p || raw.p === raw.a || !Array.isArray(raw.hid) || !raw.hid.every((id) => typeof id === "string" && ID.test(id))) return null;
  return { cut: raw.cut, base: raw.base, a, p, hid: new Set(raw.hid) };
}

// Which streams a list's assets are in, and where. hid: the ids a look-only
// link does not get (its own list names none of them, and has no hid).
// -> { streams: Map name -> { name, cls, bytes, chunks }, at: Map id -> { stream, from, bytes } }
export function layout(list, hid, cut) {
  const hidden = new Set(hid || []);
  const streams = new Map();
  const at = new Map();
  const add = (name, cls, bytes) => streams.set(name, { name, cls, bytes, chunks: Math.ceil(bytes / cut) });
  const cards = list.cards || [];
  for (const o of [list.video, ...cards.map((c) => c.clip), list.extra]) {
    if (!o || at.has(o.id)) continue;
    add(o.id, hidden.has(o.id) ? "p" : "a", o.bytes);
    at.set(o.id, { stream: o.id, from: 0, bytes: o.bytes });
  }
  const small = new Map();
  for (const o of [list.css, ...(list.fonts || []), ...cards.flatMap((c) => [c.tree, ...(c.pics || [])])]) {
    if (o && !at.has(o.id)) small.set(o.id, o.bytes);
  }
  const ids = [...small.keys()].sort();
  for (const [name, cls] of [["A", "a"], ["P", "p"]]) {
    let from = 0;
    for (const id of ids) {
      if (hidden.has(id) !== (cls === "p")) continue;
      at.set(id, { stream: name, from, bytes: small.get(id) });
      from += small.get(id);
    }
    if (from) add(name, cls, from);
  }
  return { streams, at };
}

// Per base key: what its stream keys may do, and those made so far.
const made = new WeakMap();
const keptOf = (base) => {
  if (!made.has(base)) made.set(base, { usages: ["decrypt"], keys: new Map() });
  return made.get(base);
};

// The two keys as the browser holds them: they can't be read back out.
// usages: what the stream keys made from them may do (the tool: "encrypt" too).
export async function baseKeys(lock, usages = ["decrypt"]) {
  const one = async (raw) => {
    if (!raw) return null;
    const base = await subtle().importKey("raw", raw, "HKDF", false, ["deriveKey", "deriveBits"]);
    made.set(base, { usages: [...usages], keys: new Map() });
    return base;
  };
  return { a: await one(lock.a), p: await one(lock.p) };
}

const hkdf = (info) => ({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: text.encode(info) });

// A stream's key, made once. One that could not be made is not remembered.
function streamKey(base, v, stream) {
  const { usages, keys } = keptOf(base);
  const name = v + "|" + stream;
  if (!keys.has(name)) {
    const key = subtle().deriveKey(hkdf(FORMAT + " key|" + name), base, { name: "AES-GCM", length: 256 }, false, usages);
    keys.set(name, key);
    key.catch(() => keys.delete(name));
  }
  return keys.get(name);
}

// The file name of a stream's chunk n: 32 hex characters.
export async function chunkName(base, v, stream, n) {
  const bits = await subtle().deriveBits(hkdf(FORMAT + " name|" + v + "|" + stream + "|" + n), base, 128);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Says whether two keys are the same, and no more: no stream is ever named "mark", so it is no file's name.
export const markOf = (base, v) => chunkName(base, v, "mark", 0);

function gcm(v, stream, n, bytes) {
  const iv = new Uint8Array(12);
  new DataView(iv.buffer).setUint32(8, n);
  return { name: "AES-GCM", iv, additionalData: text.encode([FORMAT, v, stream, n, bytes].join("|")), tagLength: TAG * 8 };
}

// bytes: the whole stream's length. -> the file: cipher text, then the tag.
export async function seal(base, v, stream, n, bytes, plain) {
  return subtle().encrypt(gcm(v, stream, n, bytes), await streamKey(base, v, stream), plain);
}

// Throws on anything that is not that very chunk.
export async function open(base, v, stream, n, bytes, sealed) {
  return subtle().decrypt(gcm(v, stream, n, bytes), await streamKey(base, v, stream), sealed);
}
