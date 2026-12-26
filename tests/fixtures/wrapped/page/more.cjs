// The fixture page (index.html, invented) with more on it, for tests/e2e/wrappedpage.e2e.cjs:
//   asking(html)  its last card asks its question (data-ask), with a Reveal button.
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

module.exports = { asking };
