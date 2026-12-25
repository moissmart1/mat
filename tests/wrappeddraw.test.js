// The optional section's cards (js/wrappeddraw.js): data becomes elements
// from short lists and nothing else, text stays text, and the lists say the
// same as the backend's. All content is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import "./stand-in-dom.mjs";
import { cssFault, drawCard, treeFault } from "../js/wrappeddraw.js";

const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const { load } = require("./fixtures/wrapped/fixture.cjs");

const PIC = "0123456789abcdef0123456789abcdef";
const doc = {
  createElement: (tag) => {
    const n = globalThis.document.createElement(tag);
    n.styles = {};
    n.style = { setProperty: (k, v) => (n.styles[k] = v) };
    return n;
  },
  createTextNode: (t) => t,
};
const draw = (tree, picUrl = (id) => "blob:x/" + id) => drawCard(tree, { doc, picUrl });
const root = (k, more = {}) => ({ c: "card", k: Array.isArray(k) ? k : [k], ...more });
const deep = (levels, k = []) => (levels > 1 ? { t: "div", k: [deep(levels - 1, k)] } : { t: "p", k });

const GOOD = {
  "an empty card": { c: "card" },
  "every tag": root(["div", "p", "span", "b", "i", "small", "ul", "ol", "li", "figure", "figcaption", "br", "button"].map((t) => ({ t }))),
  "every attribute": root({ t: "p", a: Object.fromEntries(["steps", "i", "count", "from", "dec", "late", "break", "burst", "hero", "keephero", "pick", "act", "flash"].map((k) => [k, k === "burst" ? PIC : "1"])) }),
  "a burst of two, and of none": root([{ t: "p", a: { burst: PIC + "," + PIC } }, { t: "p", a: { burst: "" } }]),
  "numbers at their ends": root([...["", "0", "40"].flatMap((v) => ["steps", "i", "late", "flash"].map((k) => [k, v])), ["dec", ""], ["dec", "3"], ["count", "-3"], ["count", "123456789.123456"], ["from", "-2.5"], ["from", ""]].map(([k, v]) => ({ t: "p", a: { [k]: v } }))),
  "600 nodes, a text one of them": root(["x", ...Array.from({ length: 598 }, () => ({ t: "br" }))]),
  "a text below the twelfth level": root(deep(11, ["x"])),
  "a line break with an empty list": root({ t: "br", k: [] }),
  "styles": root({ t: "p", s: { "object-position": "40% 50%", "--d": ".08s", "--tone-2": "#nope".slice(1) } }),
  "a picture": root({ t: "img", pic: PIC, alt: "A made-up picture" }),
  "a long text": root("x".repeat(2000)),
  "twelve levels": root(deep(11)),
};
const BAD = {
  "nothing": null,
  "a text for a card": "card",
  "a list for a card": [],
  "a tag of the root's own": { t: "div", c: "card" },
  ...Object.fromEntries(["script", "style", "a", "iframe", "svg", "video", "input", "form", "link", "section", "IMG", "", "x-y", 5].map((t) => ["tag " + JSON.stringify(t), root({ t })])),
  "a node with no tag": root({ c: "x" }),
  "a key it does not know": root({ t: "p", href: "https://example.test" }),
  "a handler": root({ t: "p", onclick: "x()" }),
  "a class with a quote": root({ t: "p", c: 'x" onload="y' }),
  "a class too long": root({ t: "p", c: "x".repeat(121) }),
  "an attribute it does not know": root({ t: "p", a: { src: "x" } }),
  "an attribute that is not text": root({ t: "p", a: { i: 1 } }),
  "an attribute too long": root({ t: "p", a: { burst: "x".repeat(401) } }),
  "a style it does not know": root({ t: "p", s: { position: "fixed" } }),
  "a style with an address": root({ t: "p", s: { "--d": "url(x)" } }),
  "a custom style's odd name": root({ t: "p", s: { "--D": "1" } }),
  "a style too long": root({ t: "p", s: { "--d": "1".repeat(41) } }),
  "a style that is not text": root({ t: "p", s: { "--d": 1 } }),
  "a picture by address": root({ t: "img", pic: "https://example.test/x.jpg" }),
  "a picture with no id": root({ t: "img", alt: "x" }),
  "an alt that is not text": root({ t: "img", pic: PIC, alt: 5 }),
  "a picture on another tag": root({ t: "div", pic: PIC }),
  "children that are not a list": root({ t: "p", k: "x" }),
  "a number for a text": root([5]),
  "a text too long": root("x".repeat(2001)),
  "thirteen levels": root(deep(12)),
  ...Object.fromEntries([...["41", "100", "-1", "1.5", " 1", "1\n", "x"].flatMap((v) => ["steps", "i", "late", "flash"].map((k) => [k, v])), ["dec", "4"], ["dec", "10"], ["count", ""], ["count", "1e3"], ["count", "--3"], ["count", "+3"], ["count", "1234567890"], ["count", "1.1234567"], ["count", ".5"], ["count", "Infinity"], ["from", "x"], ["from", "3."]].map(([k, v]) => [k + " of " + JSON.stringify(v), root({ t: "p", a: { [k]: v } })])),
  "a burst that is not ids": root({ t: "p", a: { burst: "one,two" } }),
  "a burst with a gap": root({ t: "p", a: { burst: PIC + ",," + PIC } }),
  "children in a picture": root({ t: "img", pic: PIC, k: ["x"] }),
  "children in a line break": root({ t: "br", k: ["x"] }),
  "601 nodes, a text one of them": root(["x", ...Array.from({ length: 599 }, () => ({ t: "br" }))]),
  "601 nodes": root(Array.from({ length: 600 }, () => ({ t: "br" }))),
};

test("what is on the lists is drawn, and a card with anything else on it is refused whole", () => {
  for (const [name, tree] of Object.entries(GOOD)) {
    assert.equal(treeFault(tree), "", name);
    assert.equal(draw(tree).tag, "section", name);
  }
  for (const [name, tree] of Object.entries(BAD)) {
    assert.notEqual(treeFault(tree), "", name);
    assert.equal(draw(tree), null, name);
  }
});

test("a name every object has is not a name on the lists", () => {
  for (const key of ["constructor", "__proto__", "toString"]) {
    assert.notEqual(treeFault(JSON.parse('{"c":"card","k":[{"t":"p","a":{"' + key + '":"x"}}]}')), "", key);
    assert.notEqual(treeFault(JSON.parse('{"c":"card","k":[{"t":"' + key + '"}]}')), "", key);
  }
});

test("text is text, a picture's address is only the one the player made, a button never submits", () => {
  const card = draw(root([{ t: "p", c: "fact", a: { i: "2" }, s: { "--d": ".1s" }, k: ["<img src=x onerror=y>", { t: "b", k: ["&amp;"] }] }, { t: "img", pic: PIC, alt: "One" }, { t: "button", a: { pick: "" }, k: ["Yes"] }]));
  const [p, img, button] = card.children;
  assert.equal(p.textContent, "<img src=x onerror=y>&amp;");
  assert.equal(p.children.length, 1);
  assert.equal(p.className, "fact");
  assert.deepEqual({ ...p.dataset }, { i: "2" });
  assert.deepEqual(p.styles, { "--d": ".1s" });
  assert.deepEqual([img.src, img.alt], ["blob:x/" + PIC, "One"]);
  assert.equal(button.type, "button");
  const missing = draw(root({ t: "img", pic: PIC, alt: "One" }), () => "");
  assert.equal(missing.children[0].src, undefined, "a missing picture has no address at all");
});

const CSS_BAD = ["url(", "@import", "@font-face", "@namespace", "@charset", "expression(", "image-set(", "image(", "element(", "src(", "\\", "<", "javascript:", "-moz-binding", "behavior:"];
test("styles: fine ones pass; one that could fetch, run or escape is refused, in any case", () => {
  const { pack, assets } = load();
  const css = assets[pack.css.id].toString("utf8");
  assert.equal(cssFault(css), "");
  for (const word of CSS_BAD) {
    assert.notEqual(cssFault(css + "\n.a{b:" + word), "", word);
    assert.notEqual(cssFault(word.toUpperCase()), "", word.toUpperCase());
  }
  assert.notEqual(cssFault("a".repeat(200001)), "", "too long");
  assert.notEqual(cssFault(null), "", "not a text");
});

test("the fixture's cards all draw", () => {
  const { pack, assets } = load();
  for (const c of pack.cards) assert.equal(treeFault(JSON.parse(assets[c.tree.id].toString("utf8"))), "", c.id);
});

// The backend refuses the same things when a pack is published (backend/Pure.js
// wrappedTreeFault and wrappedCssFault): each case above through both.
const pure = readFileSync(join(ROOT, "backend", "Pure.js"), "utf8");
test("the lists equal the backend's", { skip: /function wrappedTreeFault\(/.test(pure) ? false : "waits for the backend's half to be merged in" }, () => {
  const back = require("../backend/Pure.js");
  for (const [name, tree] of [...Object.entries(GOOD), ...Object.entries(BAD)]) {
    assert.equal(!back.wrappedTreeFault(tree, [PIC]), !treeFault(tree), name);
  }
  for (const css of [".a{color:red}", "a".repeat(200001), ...CSS_BAD, ...CSS_BAD.map((w) => w.toUpperCase())]) {
    assert.equal(!back.wrappedCssFault(css), !cssFault(css), css.slice(0, 40));
  }
});

test("this file never makes markup from content", () => {
  const src = readFileSync(join(ROOT, "js", "wrappeddraw.js"), "utf8").replace(/\/\/.*$/gm, "");
  for (const word of ["innerHTML", "outerHTML", "insertAdjacent", "setAttribute", "document.write", "eval(", "srcdoc"]) assert.equal(src.includes(word), false, word);
});
