// The fixture page (index.html, invented) with more on it, for tests/e2e/wrappedpage.e2e.cjs:
//   asking(html)  its last card asks its question (data-ask), with a Reveal button.
//   playing(html) it has music, as pages with music have it: the face, its numbers, the Mute button and what makes room
//                 for it, and words that come one after the other (arr, --o).
// The page itself stays as it is: it is a pack from before there were any.
const put = (html, pairs) => pairs.reduce((text, [from, to]) => {
  if (text.split(from).length !== 2) throw new Error("the fixture page has changed: " + from.slice(0, 40));
  return text.replace(from, () => to);
}, html);

const ASK_CSS = ".card:not(.asked) .rv{display:none}\n.rv{min-height:44px;padding:0 16px;border:1px solid currentColor;background:none;color:inherit;font:inherit}\n.right{outline:3px solid var(--sea)}\n";
const ASK_JS = [
  '    $$("[data-ask]", c).forEach(function (q) {',
  "      var from = +q.dataset.ask, told = n === from + 1;",
  '      q.classList.toggle("cur", n === from || told); c.classList.toggle("asked", n === from); c.classList.toggle("told", told);',
  '      $$("[data-pick]", c).forEach(function (b) { b.classList.toggle("right", told && b.dataset.pick === q.dataset.right); });',
  "    });",
  "",
].join("\n");
const asking = (html) => put(html, [
  ["</style>", ASK_CSS + "</style>"],
  ['<p class="fact">Who let go of the kite?</p>', '<p class="fact rd" data-ask="0" data-right="1">Who let go of the kite? <button class="rv" type="button" data-act="reveal">Reveal</button></p>'],
  ["    paint();\n  }\n  function doFlash()", ASK_JS + "    paint();\n  }\n  function doFlash()"],
]);

const PLAY_CSS = [
  '@font-face{font-family:"wr-music";src:url(../tone.mp3)}',
  ".stage{--m-from:.3;--m-to:2.7;--m-beat:600;--m-down:0;--m-vol:.5}",
  ".x.snd{position:absolute;right:54px}.x.snd svg{width:18px;height:18px}.snd .off,.snd.is-muted .on{display:none}.snd.is-muted .off{display:inline}",
  ".stage.has-snd .segs{margin-right:44px}",
  ".stage.has-snd .card.on .arr{animation:rise .44s both;animation-delay:calc(var(--t0,0ms) + (var(--o) - 1) * var(--gap,0ms))}",
  "@media (prefers-reduced-motion:reduce){.stage.has-snd .card.on .arr{animation:none}}",
  "",
].join("\n");
const SPEAKER = '<svg viewBox="0 0 18 18" aria-hidden="true"><path class="body" d="M2 6.6h3.2L9 3.4v11.2L5.2 11.4H2z"/><path class="on" d="M11.6 6.6a3.4 3.4 0 010 4.8M13.9 4.4a6.5 6.5 0 010 9.2"/><path class="off" d="M12 6.8l4 4.4M16 6.8l-4 4.4"/></svg>';
const playing = (html) => put(html, [
  ["</style>", PLAY_CSS + "</style>"],
  ['<div class="stage" id="stage">', '<div class="stage has-snd" id="stage">'],
  ['<button class="x" id="x"', '<button class="x snd" id="snd" type="button" aria-label="Mute" aria-pressed="false">' + SPEAKER + '</button><button class="x" id="x"'],
  ['<p class="big rise"><span data-count="3120"', '<p class="big arr" style="--o:1"><span data-count="3120"'],
  ['<p class="fact rise" style="--d:.08s">', '<p class="fact arr" style="--o:2">'],
]);

module.exports = { asking, playing };
