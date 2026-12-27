// The browser engines the click-through tests run in, and the WebKit slice.
//
// chrome (the default): Google Chrome, the whole suite, in four slices on GitHub.
// webkit: Playwright's WebKit, the engine under Safari on an iPhone, with the
// same 390x844 touch phone. Bugs reached the owner's iPhone that only a
// WebKit run would have caught (iPhone audit, 2026-12-12). One slice on
// GitHub runs the files the phone leans on most, listed here; the release
// gate reads this same list (node tests/e2e/cases.cjs --engine webkit), so a
// file added here is counted there.
//
// A case that cannot run in an engine says so on the case, with its reason:
//   { name, skip: { webkit: "WebKit has no clipboard permission: ..." }, run }
// Only for a feature that truly cannot exist in that engine; the runner prints
// each skipped case and its reason.

const ENGINES = ["chrome", "webkit"];

// Every case of these files runs in the WebKit slice (file names, not words:
// "days" must not also bring alldays).
const WEBKIT_FILES = [
  "bar", // the bottom bar and its keys
  "bulkslip", // bulk add's slip of pictures (its previews are blob: pictures)
  "days", // the Days pages and their glide
  "flightbags", // a flight's cut-off ladder and bags on its stub
  "frames", // the photo frames on the stop and ride cards
  "passcase", // the pass case friends open at the ticket gate
  "photodesk", // Photos
  "settle", // settling up: the stamp from the tap to saved, late, refused
  "slip", // the settlement slip
  "stamp", // the 済 stamp on a payment
  "tickets", // the Tickets tab
  "totop", // the back-to-top button
  "wrapped", // the optional section: its video, its pictures from memory, its styles
  "wrappedplay", // what there is to do on its cards
  "wrappedlocked", // its videos from locked files: kept, opened and played from the phone
  "wrappedlockedhost", // and how long it waits for their host
  "wrappedinstant", // and its page before the backend has answered
  "wrappedreveal", // Reveal on its questions
  "wrappedmusic", // its music
  "wrappedbeat", // and its cards on the beat
  "wrappedlinks", // who else gets it: the owner's rows in Settings
  "wrappedpage", // and its cards against the page they came from
  "wrappedtab", // and the ways back to it: its tab, and the slip on a look-only link
  "you", // the You 設定 sheet (Settings)
].map((f) => f + ".e2e.cjs");

// "webkit" -> "webkit"; "chrome" or "chromium" -> "chrome"; anything else stops with a sentence.
function engineOf(text) {
  const t = String(text || "chrome").trim().toLowerCase();
  const e = t === "chromium" ? "chrome" : t;
  if (!ENGINES.includes(e)) throw new Error('Bad engine "' + text + '": use ' + ENGINES.join(" or ") + ".");
  return e;
}

// Why case c does not run in this engine, or null. A skip with no reason is refused.
function skipWhy(c, engine, base = "") {
  if (!c.skip) return null;
  const why = c.skip[engine];
  for (const [k, v] of Object.entries(c.skip)) {
    if (!ENGINES.includes(k) || typeof v !== "string" || v.trim().length < 10) {
      throw new Error((base ? base + " > " : "") + c.name + ": skip must be { " + ENGINES.join("|") + ': "the reason the feature cannot exist there" }');
    }
  }
  return why || null;
}

module.exports = { ENGINES, WEBKIT_FILES, engineOf, skipWhy };
