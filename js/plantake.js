// Compare against the live plan again when Take it is pressed.
//
// Titles are compared by the desk's own rules (mat-daily Compare.js, the
// nightly planner check), so a difference the desk reports finds its stop here
// (#157 minor 2): [tags] and a cut "…" dropped, accents, case, "&"/"and" and
// every run of non-letters ignored, a hyphen/space ("Zenko-ji" / "Zenkoji")
// the same; a planner title may be the app title's first two or more words
// unless the extra words say the stop changed; a "?" on one side only is
// never the same. The app's own title (the desk prints it cleaned) is found
// without the first-words leniency: a stop is removed or renamed only when it
// is that stop.
const changed = { reason: "Changed since the check." };
const agrees = { reason: "The app already agrees." };
const CHANGE_WORDS = /(?:^| )(?:cancel\w*|not|no|skip\w*|closed|moved|postpone\w*|tbd|maybe|optional)(?: |$)/;

const text = (v) => (v === null || v === undefined ? "" : String(v));
export const cleanTitle = (v) => text(v).replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
export const normTitle = (v) => cleanTitle(v).replace(/(?:…|\.\.\.)$/, "").normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const sameKey = (a, b) => a === b || a.replace(/ /g, "") === b.replace(/ /g, "");
const oneSidedDoubt = (rawA, rawB) => /[?？]/.test(text(rawA)) !== /[?？]/.test(text(rawB));

// The desk's sameTitleCp_: the planner's title and the app's name one stop.
export function sameTitle(rawA, rawB) {
  const a = normTitle(rawA), b = normTitle(rawB);
  if (!a || !b || oneSidedDoubt(rawA, rawB)) return false;
  if (sameKey(a, b)) return true;
  const short = a.length < b.length ? a : b, long = a.length < b.length ? b : a;
  if (!(short.indexOf(" ") > 0 && long.indexOf(short + " ") === 0)) return false;
  return !CHANGE_WORDS.test(long.slice(short.length + 1));
}

// The app's own title as the desk printed it: that stop and no other.
function appTitle(printed, title) {
  const a = normTitle(printed), b = normTitle(title);
  if (!a) return cleanTitle(printed) === cleanTitle(title);
  return !oneSidedDoubt(printed, title) && sameKey(a, b);
}

export function diffKey(date, d) {
  return JSON.stringify([date, d.kind, d.time, d.title, d.planner, d.app, d.appStops]);
}

// The line under a day whose differences were cut at the backend's twelve:
// "" when none were (#157 minor 1).
export function moreLine(n) {
  if (!Number.isInteger(n) || n <= 0) return "";
  return "And " + n + " more on this day. Check again after these.";
}

// { action, id?, patch?, was? } or { reason }. was: the stop as it stood when
// the proposal was made; the backend refuses the save if it is not (#157 minor 3).
export function proposal(date, d, state) {
  if (d.kind === "stay" || d.kind === "noday") return { reason: "Change it by hand." };
  if (![...(state.days || []), ...(state.eves || [])].some(day => day.date === date)) return changed;
  const stops = state.stops.filter(s => s.date === date && !s.deleted);
  const at = (s, time) => (s.time || "") === time;
  const planned = (title, time) => stops.filter(s => at(s, time) && sameTitle(title, s.title));
  const own = (title, time) => stops.filter(s => at(s, time) && appTitle(title, s.title));
  const was = (s) => ({ date: s.date, time: s.time || "", title: s.title });
  if (d.kind === "planner") {
    // The desk pairs a line with no time with the same stop at any time.
    if (stops.some(s => sameTitle(d.title, s.title) && (at(s, d.time) || !d.time || !s.time))) return agrees;
    if (d.title.length > 80) return { reason: "The stop name is too long. Change it by hand." };
    return { action: "addStop", patch: { date, time: d.time, title: d.title } };
  }
  const hits = d.kind === "time" ? planned(d.title, d.app) : own(d.kind === "renamed" ? d.app : d.title, d.time);
  if (d.kind === "time" && !hits.length && planned(d.title, d.planner).length) return agrees;
  if (d.kind === "renamed" && !hits.length && planned(d.planner, d.time).length) return agrees;
  if (hits.length !== 1 || hits[0].pending || hits[0].failed) return changed;
  const hit = hits[0];
  if (d.kind === "app") return { action: "deleteStop", id: hit.id, was: was(hit) };
  if (d.kind === "time") {
    if (planned(d.title, d.planner).length) return agrees;
    return { action: "updateStop", id: hit.id, patch: { time: d.planner }, was: was(hit) };
  }
  if (d.kind === "renamed") {
    if (planned(d.planner, d.time).length) return agrees;
    if (d.planner.length > 80) return { reason: "The stop name is too long. Change it by hand." };
    return { action: "updateStop", id: hit.id, patch: { title: d.planner }, was: was(hit) };
  }
  return changed;
}
