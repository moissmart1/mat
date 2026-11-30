/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// A new personal link, made on the owner's phone (issue 92). The key never
// leaves it but in the link itself, when the owner sends or copies that: the
// backend is given only its SHA-256. No imports, nothing at import time.
//
// newLinkKey(cryptoObj): 64 lowercase hex characters from 32 random bytes
//   (the shape backend/Env.js newPersonKey_ makes). Throws when the phone has
//   no getRandomValues: there is no other source of randomness.
// hashOfKey(key, cryptoObj): Promise of the SHA-256 of its UTF-8 text, 64
//   lowercase hex (the backend's sha256Hex_). Rejects when there is no subtle.
// linkFor(base, key): base + "#k=" + key. base is the app's own address, with
//   no query and no fragment; anything else is refused.
// tailOf(key): its last four characters, the only part ever drawn.
// No error made here ever holds a key.

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export function newLinkKey(cryptoObj = globalThis.crypto) {
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== "function") throw new Error("no randomness on this phone");
  return hex(cryptoObj.getRandomValues(new Uint8Array(32)));
}

export async function hashOfKey(key, cryptoObj = globalThis.crypto) {
  if (!cryptoObj || !cryptoObj.subtle || typeof cryptoObj.subtle.digest !== "function") throw new Error("no SHA-256 on this phone");
  return hex(new Uint8Array(await cryptoObj.subtle.digest("SHA-256", new TextEncoder().encode(key))));
}

export function linkFor(base, key) {
  if (typeof base !== "string" || base === "" || /[?#]/.test(base)) throw new Error("not a plain address");
  return base + "#k=" + key;
}

export function tailOf(key) {
  return key.slice(-4);
}
