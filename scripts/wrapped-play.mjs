// What there is to do on a card of the optional section (js/views/wrappedplay.js
// plays it): whether a card's attributes make sense together. What each may say
// by itself is checked before (WRAPPED_DATA_FORM_ in backend/Pure.js). For
// scripts/wrapped-lib.mjs, at `pack` and again at `check`. A reason names the
// attribute and the rule, never what the card says.

const ZONES = ["slide", "scrub", "guess"];
// An attribute that means nothing without another: on its own element, or anywhere on its card.
const BESIDE = { on: ["slide", "guess"], to: ["slide"], dir: ["slide"], stops: ["scrub"], min: ["guess"], max: ["guess"], unit: ["guess"], start: ["guess"], label: ["guess", "mark"], right: ["ask"], told: ["ask"], part: ["ask"], "part-told": ["part"] };
const WITH = { s: "scrub", "guess-out": "guess", "guess-from": "guess", "marked-count": "mark", "last-if-marked": "mark" };
const ROOT_ONLY = ["stay", "last-if-marked"];
const NOT_ROOT = [...ZONES, "mark", "ask", "s", "part", "tally", "tally-right", "tally-asked"];

// Every element of a tree: { o, a: its attributes, up: the entry it is in, or null }.
function entriesOf(tree) {
  const out = [];
  const walk = (o, up) => {
    if (typeof o === "string") return;
    const x = { o, a: o.a || {}, up };
    out.push(x);
    (o.k || []).forEach((k) => walk(k, x));
  };
  walk(tree, null);
  return out;
}
const has = (x, k) => Object.prototype.hasOwnProperty.call(x.a, k);
const inside = (x, y) => { for (let up = x.up; up; up = up.up) if (up === y) return true; return false; };
const classed = (x, name) => (x.o.c || "").split(" ").includes(name);

export const hasParts = (tree) => entriesOf(tree).some((x) => has(x, "part"));

// The kinds on a card, for `check`: [] for a plain one.
export function kindsOf(tree) {
  const all = entriesOf(tree);
  const count = (k) => all.filter((x) => has(x, k)).length;
  return [...ZONES, "ask", "part", "mark", "tally"].filter((k) => count(k)).map((k) => (["ask", "part", "mark"].includes(k) ? count(k) + " " + k : k));
}

// Why a card can't be played, or "". secs: how long its own video is, 0 when it has none.
export function playFault(tree, secs = 0) {
  const all = entriesOf(tree);
  const [root] = all;
  const some = (k) => all.filter((x) => has(x, k));
  const steps = Number(root.a.steps || 0);
  const num = (x, k) => Number(x.a[k]);

  for (const x of all) {
    for (const k of Object.keys(x.a)) {
      if (BESIDE[k] && !BESIDE[k].some((b) => has(x, b))) return "a data-" + k + " with no data-" + BESIDE[k].join(" or data-") + " beside it";
      if (WITH[k] && !some(WITH[k]).length) return "a data-" + k + " on a card with no data-" + WITH[k];
      if (ROOT_ONLY.includes(k) && x !== root) return "data-" + k + " goes on the card itself";
      if (NOT_ROOT.includes(k) && x === root) return "data-" + k + " goes on something in the card, not on the card itself";
    }
  }

  // Reveal: the other way to a question's answer, beside picking.
  for (const x of all.filter((y) => y.a.act === "reveal")) {
    if (x.o.t !== "button") return "a data-act=\"reveal\" is a button";
    if (!(x.o.k || []).every((k) => typeof k === "string") || (x.o.k || []).join("").trim() !== "Reveal") return "a data-act=\"reveal\" is a button with its text plainly Reveal";
    if (!some("ask").length) return "a data-act=\"reveal\" on a card with no data-ask";
    if (all.some((z) => ZONES.some((k) => has(z, k)) && inside(x, z))) return "a data-act=\"reveal\" inside something to drag";
  }

  // The three drags.
  const zones = all.filter((x) => ZONES.some((k) => has(x, k)));
  for (const z of zones) {
    if (ZONES.filter((k) => has(z, k)).length > 1 || zones.some((y) => inside(z, y))) return "one thing to drag in another";
    if (all.some((x) => inside(x, z) && x.o.t === "button")) return "a button inside something to drag";
  }
  for (const x of some("slide")) {
    if (!has(x, "on") || !has(x, "to")) return "a data-slide needs data-on and data-to";
    if (num(x, "on") > steps || num(x, "to") > steps) return "a data-slide goes to a step past the card's last";
    if (num(x, "on") === num(x, "to")) return "a data-slide goes nowhere: data-on and data-to are the same";
  }
  const scrubs = some("scrub");
  if (scrubs.filter((x) => x.a.scrub === "").length > 1) return "two of data-scrub that share the card's places";
  for (const x of scrubs) {
    if (!has(x, "stops")) return "a data-scrub needs data-stops";
    if (x.a.scrub === "step" && num(x, "stops") - 1 > steps) return "a data-scrub has more stops than the card has steps";
    if (x.a.scrub === "" && Array.from({ length: num(x, "stops") }, (_, i) => String(i)).some((i) => !some("s").some((y) => y.a.s === i))) return "a data-scrub has a stop with no data-s";
  }
  const places = scrubs.filter((x) => x.a.scrub === "").map((x) => num(x, "stops"));
  if (some("s").some((x) => !(num(x, "s") < places[0]))) return "a data-s past the last stop";
  if (some("guess").length > 1) return "two of data-guess on a card";
  for (const x of some("guess")) {
    const need = ["on", "min", "max", "unit", "start"].find((k) => !has(x, k));
    if (need) return "a data-guess needs data-" + need;
    if (!has(x, "label")) return "a data-guess needs an aria-label";
    if (num(x, "on") >= steps) return "a data-guess has no step after it for the answer";
    if (!(num(x, "min") < num(x, "max")) || num(x, "unit") > num(x, "max") - num(x, "min")) return "a data-guess: its scale is empty";
    if (num(x, "start") < num(x, "min") || num(x, "start") > num(x, "max")) return "a data-guess starts outside its scale";
  }
  if (some("guess-from").some((x) => !has(x, "count") || !has(x, "late"))) return "a data-guess-from needs data-count and data-late";

  // The questions.
  const asks = some("ask");
  const picks = some("pick");
  let free = 0;
  for (const x of asks) {
    const from = num(x, "ask");
    const told = has(x, "told") ? num(x, "told") : from + 1;
    if (!has(x, "right")) return "a data-ask needs data-right";
    if (!picks.some((p) => p.a.pick === x.a.right)) return "a data-ask whose data-right is none of the card's choices";
    if (told <= from) return "a data-ask is answered before it is asked";
    if (told > steps) return "a data-ask is answered past the card's last step";
    if (from < free) return "a data-ask begins before the one before it is answered";
    free = told + 1;
  }
  if (asks.length) {
    if (picks.length < 2) return "a data-ask needs two choices at least";
    if (picks.some((x) => x.o.t !== "button" || !/^[A-Za-z0-9_-]{1,20}$/.test(x.a.pick))) return "a choice is a button with a key in data-pick";
    if (new Set(picks.map((x) => x.a.pick)).size !== picks.length) return "two choices have the same key";
  }

  // Parts of the card's own video.
  const parts = some("part");
  const keys = all.filter((x) => x.a.act === "part");
  if (keys.some((b) => !parts.some((x) => inside(b, x)))) return "a data-act=\"part\" outside a data-part";
  for (const x of parts) {
    for (const k of ["part", "part-told"].filter((n) => has(x, n))) {
      const [from, to] = x.a[k].split(",").map(Number);
      if (!(from < to)) return "a data-" + k + " ends before it begins";
      if (!secs) return "a data-" + k + " and pack.json names no video for the card";
      if (to > secs + 0.05) return "a data-" + k + " past the end of the video";
    }
    const own = keys.filter((b) => inside(b, x));
    if (own.length !== 1 || own[0].o.t !== "button") return "a data-part needs one button data-act=\"part\"";
    const place = all.filter((y) => inside(y, x) && classed(y, "vp"));
    if (place.length !== 1 || !all.some((y) => y.o.t === "img" && inside(y, place[0]))) return "a data-part needs one element with the class vp, with a still in it";
  }

  // The list.
  for (const x of some("mark")) {
    if (x.o.t !== "button" || !x.up || x.up === root) return "a data-mark is a button in the row it marks";
    if (!has(x, "label")) return "a data-mark needs an aria-label";
    if (all.some((y) => y !== x && has(y, "mark") && y.up === x.up)) return "two of data-mark in one row";
  }
  if (some("last-if-marked").length && !steps) return "a data-last-if-marked on a card with no steps";
  for (const k of ["tally-right", "tally-asked"]) if (some(k).some((x) => !some("tally").some((t) => t === x || inside(x, t)))) return "a data-" + k + " outside a data-tally";
  return "";
}

// The attributes for a screen reader the page has for itself: the player sets its own (js/views/wrappedplay.js), so
// they are left out of the pack; their words go along as `label`. -> { drop: true } | { label } | null (not one).
const OWN = { guess: { role: "slider", tabindex: "0", "aria-valuemin": null, "aria-valuemax": null, "aria-valuenow": null }, mark: { "aria-pressed": "false" }, tally: { hidden: "" } };
export function spoken(attributes, name, value) {
  const kind = Object.keys(OWN).find((k) => "data-" + k in attributes);
  if (!kind) return null;
  if (name === "aria-label" && kind !== "tally") return { label: value };
  if (!Object.prototype.hasOwnProperty.call(OWN[kind], name)) return null;
  const must = OWN[kind][name];
  return (must === null ? /^-?\d{1,9}$/.test(value) : must === value) ? { drop: true } : null;
}
