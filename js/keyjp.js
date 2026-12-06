// The Japanese word on a key (Q3 B): smaller and lighter than the English
// that follows it, and not read out (the English carries the meaning). One
// class, .kj (css/base.css). `tail` is for a label that was one string,
// "地図 Directions": the space after it stays in the text, so textContent is
// what it always was.
export function keyJp(jp, tail = false) {
  const b = document.createElement("b");
  b.className = tail ? "kj kj-sp" : "kj";
  b.setAttribute("aria-hidden", "true");
  b.textContent = jp;
  return b;
}
