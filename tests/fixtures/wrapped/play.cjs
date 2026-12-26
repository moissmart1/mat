// Invented cards with something to do on them (js/views/wrappedplay.js), one
// of each kind, for fixture.cjs's load({ change: withPlay() }): they take the
// place of its five. The video of "lines" is long.mp4 (15.8 s), played in parts.
//
//   c01 opener  plain              c05 scale  a guess at step 1, the answer at 2
//   c02 glide   drag 0 to 1        c06 faces  asked at 0, told at 1; asked at 2, told at 4; then a step
//   c03 strip   3 places           c07 lines  asked 0, told 1 (words, then its part); asked 2, told 3 (sound, then another)
//   c04 days    3 steps            c08 list   two pages of rows, then a last step once one is marked
//                                  c09 closer the tally and Watch again
//
// withPlay({ clip, viewer }): clip false: "lines" has no video; viewer: look-only
// links get it. withStay(): fixture.cjs's own cards with one more after the
// first of the people's, which stays there whoever's card comes first.
// withReveal(): withPlay(), and the questions of "faces" and "lines" have a
// Reveal button. The styles hide the one of the last question of "lines", and
// the part of its first is 8 s, for what has to happen while it plays.
// withMusic({ beat, down, from, to, vol, run, file }): on any cards, music
// (tone.mp3, 3 s of one made-up note, of which 2.4 s loop) and its numbers.
// run: the pictures that run before the first card. file: another "music".
// both(...changes): one after the other.

const img = (pic, more = {}) => ({ t: "img", pic, alt: "A " + pic + " sheet of paper", ...more });
const choice = (key, pic) => ({ t: "button", c: "face", a: { pick: key }, k: [img(pic), key] });
const choices = { t: "div", c: "faces", k: [choice("crane", "red"), choice("kite", "green"), choice("hat", "blue")] };
const row = (words) => ({ t: "li", k: [{ t: "span", k: [words] }, { t: "button", a: { mark: "", label: words } }] });
const heard = (a, pic, words) => ({ t: "div", c: "rd", a, k: [{ t: "div", c: "wv-part", k: [{ t: "div", c: "vp", k: [img(pic)] }] }, { t: "p", k: [words] }, { t: "button", a: { act: "part" }, k: ["Play"] }] });

const CSS = [
  ".used .hint{display:none}",
  ".pane{position:relative;height:40cqh}", ".pane img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}", ".pane .over{clip-path:inset(0 0 0 calc((1 - var(--p,0)) * 100%))}", ".glide[data-step=\"1\"] .over{clip-path:inset(0)}",
  ".big{height:30cqh;position:relative}", ".big img{position:absolute;width:100%;height:100%;object-fit:cover;visibility:hidden}", ".big img.cur{visibility:visible}",
  ".strip,.days{display:flex;height:80px}", ".strip>div,.days>div{flex:1;border:1px solid var(--ink)}", ".strip .cur{background:var(--mark)}",
  ".rule{position:relative;height:60px;border-top:3px solid var(--ink)}", ".rule .knob{position:absolute;left:calc(var(--g) * 100%);width:10px;height:30px;background:var(--mark)}",
  ".rd{display:none}", ".rd.cur{display:block}", ".face.right{background:var(--mark)}",
  ".vp{position:relative;height:30cqh;width:60%}", ".vp img,.vp video{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover}", ".lines.asked .wv-part{visibility:hidden}",
  ".rd button{height:44px}", ".list ul{margin:0;padding:0;list-style:none}", ".list li{position:relative;height:50px}", ".list li button{position:absolute;left:0;top:0;width:72%;height:100%;opacity:.1}", ".marked{background:var(--mark)}",
];

const cards = () => [
  { c: "card opener", k: [{ t: "div", c: "ph", a: { hero: "" }, k: [img("red")] }, { t: "p", c: "fact", k: ["Things to do with paper."] }] },
  { c: "card glide", a: { steps: "1" }, k: [
    { t: "div", c: "pane", a: { hero: "", slide: "", on: "0", to: "1", dir: "left" }, k: [img("violet"), img("green", { c: "over" }), { t: "i", c: "hint", k: ["Drag"] }] },
    { t: "p", c: "n", k: [{ t: "span", a: { count: "20", from: "4", late: "1" }, k: ["4"] }] }] },
  { c: "card strip-card", k: [
    { t: "div", c: "big", a: { hero: "" }, k: ["red", "green", "blue"].map((pic, i) => img(pic, { a: { s: String(i) } })) },
    { t: "div", c: "strip", a: { scrub: "", stops: "3" }, k: ["0", "1", "2"].map((s) => ({ t: "div", a: { s } })) }] },
  { c: "card days-card", a: { steps: "2" }, k: [{ t: "div", c: "days", a: { scrub: "step", stops: "3" }, k: ["First", "Second", "Third"].map((day, i) => ({ t: "div", a: { i: String(i) }, k: [day] })) }] },
  { c: "card scale", a: { steps: "2" }, k: [
    { t: "p", c: "fact", k: ["How many cranes?"] },
    { t: "p", c: "n", k: [{ t: "span", a: { "guess-out": "" }, k: ["200"] }] },
    { t: "p", c: "n", k: [{ t: "span", a: { count: "900", from: "200", late: "2", "guess-from": "" }, k: ["900"] }] },
    { t: "div", c: "rule", a: { guess: "", on: "1", min: "0", max: "1000", unit: "10", start: "200", label: "Guess the cranes" }, s: { "--g": ".2" }, k: [{ t: "i", c: "knob" }] }] },
  { c: "card faces-card", a: { steps: "5" }, k: [
    { t: "p", c: "rd", a: { ask: "0", right: "crane" }, k: ["Who folded first?"] }, { t: "p", c: "rd", a: { ask: "2", told: "4", right: "kite" }, k: ["Whose is this?"] },
    choices, { t: "p", a: { i: "5" }, k: ["That was all of them."] }] },
  { c: "card lines", a: { steps: "4" }, k: [
    heard({ ask: "0", right: "crane", part: "1,2.2" }, "ochre", "Who said fold?"), heard({ ask: "2", right: "hat", part: "4,5", "part-told": "6.5,7.6" }, "grey", "Who hummed this?"), choices, { t: "p", a: { i: "4" }, k: ["Quiet again."] }] },
  { c: "card list", a: { steps: "2", "last-if-marked": "" }, k: [
    { t: "ul", k: [row("A boat"), row("A hat")] }, { t: "ul", a: { i: "1" }, k: [row("A frog")] }, { t: "p", a: { i: "2" }, k: ["You folded ", { t: "span", a: { "marked-count": "" }, k: ["0"] }, " of 3"] }] },
  { c: "card closer", k: [
    { t: "p", c: "fact", a: { tally: "" }, k: [{ t: "span", a: { "tally-right": "" }, k: ["0"] }, " of ", { t: "span", a: { "tally-asked": "" }, k: ["0"] }, " guessed right"] },
    { t: "div", c: "row", k: [{ t: "button", a: { act: "again" }, k: ["Watch again"] }] }] },
];

function withPlay({ clip = true, viewer = false } = {}) {
  return (src) => {
    src.css.push(...CSS);
    src.cards = cards().map((tree, i) => ({ id: "c0" + (i + 1), viewer: true, who: "", tree }));
    const lines = src.cards[6];
    if (clip) lines.clip = { file: "long.mp4", secs: 15.8, w: 180, h: 320, pad: 0, viewer };
    else lines.tree = { c: "card lines", k: [{ t: "p", k: ["No video here."] }] };
  };
}
const withStay = () => (src) => {
  src.cards.splice(2, 0, { viewer: true, who: "", tree: { c: "card stayer", a: { stay: "" }, k: [{ t: "p", c: "fact", k: ["Whose hat is it?"] }] } });
  src.cards.forEach((c, i) => (c.id = "c0" + (i + 1)));
};

const REVEAL_CSS = [
  ".rv{width:120px;border:2px solid var(--ink);background:none}", ".card:not(.asked) .rv,.card .rv.away{display:none}", ".rv.nudge{background:var(--mark)}",
];
const reveal = (more = "") => ({ t: "button", c: "rv" + more, a: { act: "reveal" }, k: ["Reveal"] });
function withReveal(opts) {
  return (src) => {
    withPlay(opts)(src);
    src.css.push(...REVEAL_CSS);
    const asked = (i) => src.cards[i].tree.k.filter((n) => n.a && n.a.ask !== undefined);
    const [faces, lines] = [asked(5), asked(6)];
    faces.forEach((n) => n.k.push(reveal()));
    lines.forEach((n, i) => n.k.push(reveal(i === 1 ? " away" : "")));
    lines[0].a.part = "1,9";
  };
}

const TONE = require.resolve("./tone.mp3");
function withMusic({ beat = 600, down = 0, from = 0.3, to = 2.7, vol = 0.5, run = null, file = TONE } = {}) {
  return (src) => {
    src.css.push(
      '@font-face{font-family:"wr-music";src:url(' + file + ")}",
      ".stage{--m-from:" + from + ";--m-to:" + to + ";--m-beat:" + beat + ";--m-down:" + down + ";--m-vol:" + vol + "}",
      ".snd .on,.snd.is-muted .off{display:inline}.snd .off,.snd.is-muted .on{display:none}",
      ".has-snd .card.on .arr{animation:up .44s both;animation-delay:calc(var(--t0,0ms) + (var(--o) - 1) * var(--gap,0ms))}",
    );
    if (run) src.cards[0].tree.a = { ...src.cards[0].tree.a, burst: run.join() };
  };
}
// For load({ after }): what is small lies joined under a lock, by id: its music last of all and longer than one file, so
// that the last file is all its own. No browser can read it.
const musicLast = (pack, swap) => {
  const song = pack.fonts.find((f) => f.family === "wr-music");
  const ids = [pack.css, ...pack.fonts, ...pack.cards.flatMap((c) => [c.tree, ...c.pics])].filter((a) => a !== song).map((a) => a.id);
  for (let n = 0; ids.some((id) => id >= song.id); n++) swap(song, Buffer.alloc(180000, "music " + n));
};
const both = (...changes) => (src) => changes.forEach((change) => change(src));

module.exports = { withPlay, withReveal, withMusic, withStay, musicLast, both };
