/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The optional section: the only code that turns its content into elements.
// A card comes as data, { c, a, s, k } with children { t, c, a, s, pic, alt, k }
// or strings, and only what is on the lists here is ever made. A card with
// anything else on it is refused whole. Content is never markup, never an
// address, never a handler: strings become text nodes, and a picture's address
// is the one the player made for its bytes.
//
// drawCard(tree, { doc, picUrl }) -> a <section>, or null (refused).
//   picUrl(id) -> the blob: address of that picture, or "" (it did not come).
// treeFault(tree), cssFault(text) -> "" or why not. The backend checks the same
// when a pack is published (backend/Pure.js wrappedTreeFault, wrappedCssFault);
// tests/wrappeddraw.test.js puts the same cases to both.

const TAGS = ["div", "p", "span", "b", "i", "small", "ul", "ol", "li", "figure", "figcaption", "br", "button", "img"];
export const DATA = ["steps", "i", "count", "from", "dec", "late", "break", "burst", "hero", "keephero", "pick", "act", "flash",
  // What there is to do on a card (js/views/wrappedplay.js).
  "slide", "scrub", "guess", "mark", "on", "to", "dir", "stops", "s", "min", "max", "unit", "start", "label", "guess-out", "guess-from",
  "ask", "right", "told", "part", "part-told", "tally", "tally-right", "tally-asked", "marked-count", "last-if-marked", "stay"];
const KEYS = ["t", "c", "a", "s", "k", "pic", "alt"];
const CLASS = /^[A-Za-z0-9_ -]{0,120}$/;
const CUSTOM = /^--[a-z][a-z0-9-]{0,15}$/;
const STYLE = /^[-+.% 0-9a-zA-Z]{1,40}$/;
const PIC = /^[0-9a-f]{32}$/;
// What the player reads as a number is one, in range (FORMS).
const STEP = /^(?:\d|[1-3]\d|40)?$/;
// And what the ones for things to do may say: nothing, a step, a whole number, a short key, from,to in seconds of the
// card's own video, or one line of words (label, for a screen reader).
const BARE = /^$/;
const AT = /^(?:\d|[1-3]\d|40)$/;
const WHOLE = /^-?\d{1,9}$/;
const PART = /^\d{1,3}(?:\.\d{1,3})?,\d{1,3}(?:\.\d{1,3})?$/;
export const FORMS = {
  steps: STEP, i: STEP, late: STEP, flash: STEP, dec: /^[0-3]?$/, count: /^-?\d{1,9}(?:\.\d{1,6})?$/, from: /^(?:-?\d{1,9}(?:\.\d{1,6})?)?$/,
  slide: BARE, guess: BARE, mark: BARE, "guess-out": BARE, "guess-from": BARE, tally: BARE, "tally-right": BARE, "tally-asked": BARE, "marked-count": BARE, "last-if-marked": BARE, stay: BARE,
  scrub: /^(?:step)?$/, dir: /^(?:left|right)$/, stops: /^(?:[2-9]|[1-3]\d|40)$/, on: AT, to: AT, ask: AT, told: AT, s: AT,
  min: WHOLE, max: WHOLE, start: WHOLE, unit: /^[1-9]\d{0,8}$/, right: /^[A-Za-z0-9_-]{1,20}$/, part: PART, "part-told": PART, label: /^[^\u0000-\u001f\u007f]{1,120}$/,
};
const NODES = 600;
const DEPTH = 12;
const TEXT = 2000;
const DATA_TEXT = 400;
const CSS_LENGTH = 200000;
const CSS_NEVER = ["url(", "@import", "@font-face", "@namespace", "@charset", "expression(", "image-set(", "image(", "element(", "src(", "\\", "<", "javascript:", "-moz-binding", "behavior:"];

const isObject = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const attributeOk = (k, v) =>
  DATA.includes(k) && typeof v === "string" && v.length <= DATA_TEXT && (!FORMS[k] || FORMS[k].test(v)) && (k !== "burst" || v === "" || v.split(",").every((id) => PIC.test(id)));

// Elements and texts both count as nodes; the card itself is the first level.
export function treeFault(tree) {
  let nodes = 0;
  const look = (node, depth) => {
    if (++nodes > NODES) return "nodes";
    if (typeof node === "string") return node.length > TEXT ? "text" : "";
    if (!isObject(node)) return "node";
    if (depth > DEPTH) return "depth";
    if (Object.keys(node).some((k) => !KEYS.includes(k))) return "key";
    const { t, c, a, s, k, pic, alt } = node;
    if (depth === 1 ? t !== undefined : !TAGS.includes(t)) return "tag";
    if (c !== undefined && !(typeof c === "string" && CLASS.test(c))) return "class";
    if (a !== undefined && !(isObject(a) && Object.keys(a).every((x) => attributeOk(x, a[x])))) return "attribute";
    if (s !== undefined && !(isObject(s) && Object.keys(s).every((x) => (x === "object-position" || CUSTOM.test(x)) && typeof s[x] === "string" && STYLE.test(s[x])))) return "style";
    if (t === "img" ? !(typeof pic === "string" && PIC.test(pic)) : pic !== undefined || alt !== undefined) return "picture";
    if (alt !== undefined && !(typeof alt === "string" && alt.length <= TEXT)) return "picture";
    if (k === undefined) return "";
    if (!Array.isArray(k) || ((t === "img" || t === "br") && k.length)) return "children";
    for (const child of k) {
      const why = look(child, depth + 1);
      if (why) return why;
    }
    return "";
  };
  return isObject(tree) ? look(tree, 1) : "node";
}

export function drawCard(tree, { doc, picUrl }) {
  if (treeFault(tree)) return null;
  const make = (node) => {
    if (typeof node === "string") return doc.createTextNode(node);
    const el = doc.createElement(node.t || "section");
    if (node.c) el.className = node.c;
    for (const [k, v] of Object.entries(node.a || {})) el.dataset[k.replace(/-(.)/g, (_, x) => x.toUpperCase())] = v;
    for (const [k, v] of Object.entries(node.s || {})) el.style.setProperty(k, v);
    if (node.t === "button") el.type = "button";
    if (node.t === "img") {
      el.alt = node.alt || "";
      const url = picUrl(node.pic);
      if (url) el.src = url;
    }
    for (const child of node.k || []) el.append(make(child));
    return el;
  };
  return make(tree);
}

export function cssFault(text) {
  if (typeof text !== "string") return "not a text";
  if (text.length > CSS_LENGTH) return "too long";
  const low = text.toLowerCase();
  return CSS_NEVER.find((word) => low.includes(word)) || "";
}
