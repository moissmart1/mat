/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The tags that teach what a person would not find alone (issue #97, look B):
// each shown beside its own thing the first time that thing comes up. This is
// the pure part: the words, and what is kept under mat.tips,
// { [id]: { n, done } } (n: how many times the tag was drawn).
// A tag that was only looked past comes once more, then never; "Got it", or
// doing the thing, ends it for good.

export const KEY = "mat.tips";
export const MAX_SHOWN = 2;

export const TIPS = {
  squares: { id: "squares", text: "Tap a square to jump to that day." },
  dayCount: { id: "dayCount", text: "Tap the day number to see every day in a list, and search them." },
  nosignal: { id: "nosignal", text: "No signal is fine. Everything is on this phone, and what you add is sent when it’s back." },
  findStop: { id: "findStop", text: "Type part of a name or place to find a stop on any day." },
  findItem: { id: "findItem", text: "Type part of an item here to find what we paid for it." },
  // Version 87's youMoved ("You moved up here.") is retired with the 設定 You tag (look C, Mo
  // 2026-12-11): a mark kept for it is read as nothing (parseKept), never offered again.
};

// What was stored, as an object; anything that is not that is nothing kept.
export function parseKept(raw) {
  let v = null;
  try {
    v = JSON.parse(raw);
  } catch {
    return {};
  }
  const out = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const id of Object.keys(TIPS)) {
    const e = v[id];
    if (e && typeof e === "object" && Number.isFinite(e.n) && e.n >= 0) out[id] = { n: Math.floor(e.n), done: e.done === true };
  }
  return out;
}

export function due(id, kept) {
  if (!TIPS[id]) return false;
  const e = (kept || {})[id];
  return !e || (!e.done && e.n < MAX_SHOWN);
}

export function shown(id, kept) {
  const e = (kept || {})[id] || { n: 0, done: false };
  return { ...kept, [id]: { n: e.n + 1, done: e.done } };
}

export function finish(id, kept) {
  const e = (kept || {})[id] || { n: 0, done: false };
  return { ...kept, [id]: { n: e.n, done: true } };
}
