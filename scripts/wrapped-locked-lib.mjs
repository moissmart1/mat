// The optional section's locked files, made in memory (js/wrappedlock.js has
// the format). Used by the owner's tool (scripts/wrapped-locked.mjs) and by the
// phone's tests. It writes nothing and says nothing.

import { randomBytes } from "node:crypto";
import { baseKeys, chunkName, layout, seal } from "../js/wrappedlock.js";
import { P } from "./wrapped-lib.mjs";

// Two new keys. Every lock draws its own: never used twice, never kept.
export function drawKeys() {
  return { a: randomBytes(32), p: randomBytes(32) };
}

// What each file of a locked pack is: { cut, hid, chunks: [{ name, base,
// stream, n, bytes, plain }] }, plain being the bytes that go in it.
// assets: Map or object, id -> Buffer.
export async function chunksOf({ pack, assets, keys, usages = ["decrypt"] }) {
  const cut = pack.piece / 4;
  const hid = P.wrappedHidden(pack);
  const bases = await baseKeys(keys, usages);
  const { streams, at } = layout(P.wrappedFor(pack, "owner", "", null), hid, cut);
  const whole = new Map([...streams.values()].map((s) => [s.name, Buffer.alloc(s.bytes)]));
  for (const [id, { stream, from, bytes }] of at) {
    const buf = assets instanceof Map ? assets.get(id) : assets[id];
    if (!buf || buf.length !== bytes) throw new Error("an asset the pack names is not there, or not whole");
    whole.get(stream).set(buf, from);
  }
  const chunks = [];
  for (const s of streams.values()) {
    for (let n = 0; n < s.chunks; n++) {
      const base = bases[s.cls];
      chunks.push({ name: await chunkName(base, pack.v, s.name, n), base, stream: s.name, n, bytes: s.bytes, plain: whole.get(s.name).subarray(n * cut, (n + 1) * cut) });
    }
  }
  if (new Set(chunks.map((c) => c.name)).size !== chunks.length) throw new Error("two files of one name");
  return { cut, hid, chunks };
}

// Every file of a locked pack. keys: { a, p }, 32 bytes each, from drawKeys().
// -> { cut, hid: [ids], files: Map name -> Buffer }
export async function sealPack({ pack, assets, keys }) {
  const { cut, hid, chunks } = await chunksOf({ pack, assets, keys, usages: ["encrypt", "decrypt"] });
  const files = new Map();
  for (const c of chunks) files.set(c.name, Buffer.from(await seal(c.base, pack.v, c.stream, c.n, c.bytes, c.plain)));
  return { cut, hid, files };
}
