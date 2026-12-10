// Rebuilds the private list the scan checks against (~/.config/mat/private.txt)
// from the live trip (read with the owner's own key: only it is sent the
// Sheet's address, #101): the keys, people's addresses, the Sheet's id, lodging
// names, addresses (Japanese and for forms) and phones, every booking or picture link, each ticket's booking
// reference and name on the booking, how to get in to a self check-in stay (#136), and the meal line's
// places (names, Japanese names, Maps words). Run it after the
// trip's Sheet gains new places or links:
//
//   npm run private
//
// Prints how many strings it kept, never the strings.
//
// Without the owner's own key (MAT_OWNER_KEY; the old shared MAT_KEY was
// retired and its load is refused) the trip is read with the release check's
// key (MAT_CHECK_KEY), whose load blanks what only the owner's load holds:
// the Sheet's address, e-Transfer addresses, people's pictures, booking
// references and names on bookings, a stay's entry, a Before item's link.
// Those come from a local private file instead, outside the repository:
//
//   ~/.config/mat/private-extra.json   (mode 600, refused otherwise)
//
//   {
//     "sheetId": "<the trip Sheet's id>",                                 required
//     "people": [{ "name": "...", "etransfer": "...", "photo": "..." }],  required
//     "stops":  [{ "id": "...", "tkRef": "...", "tkName": "..." }],
//     "stays":  [{ "id": "...", "tkRef": "...", "tkName": "...", "tkRoom": "...", "entry": "..." }],
//     "todos":  [{ "id": "...", "link": "..." }],
//     "meals":  [{ "name": "...", "nameJp": "...", "mapsQ": "...", "status": "" }]
//   }
//
// todos: the Before items' booking links (Todos.link, from the planner's Book
// Now list; booking sites, never a person's MAT link). The id may be left out:
// an item with no id is simply added, which is all the list needs.
// meals: the Meals tab's name, name_jp, maps_q and status (the check key's
// load has no meals at all; status keeps add's longer floor for a no-pick meal).
//
// An item fills only what the load left blank (stops, stays and todos match
// by id, people by name); one with no match is added. Under the check key a
// section (people, stops, stays, todos, meals) in neither the load nor the
// file stops the build. A field the check key blanks that the file carries for
// no item is named after the list is built ("the list has no ..."), and so is
// each stay and each booked stop (booked, or with people or a seat on its
// ticket) whose id the file does not name; never left out quietly. When the
// file is there it is merged under the owner's key too.

import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { KEY_NAMES, PRIVATE_DIR, call, checkKey, ownerKey, privateEnv, readConfig, tripLoaded } from "./release-lib.mjs";

// The strings to keep private, from a live load's data and the env file's
// keys. Pure, so a test can hold it to what it must list.
export function privateStrings(d, env = {}) {
  const out = new Set();
  const add = (s, min = 6) => {
    if (typeof s === "string" && s.trim().length >= min) out.add(s.trim());
  };
  // A booking link that is only a site's front page ("https://www.united.com/")
  // says nothing private, and would stop any release that cites that site.
  const addLink = (s) => {
    if (typeof s !== "string") return;
    const t = s.trim();
    if (/^https?:\/\/[^/?#]+\/?$/i.test(t)) return;
    add(t, 12);
  };
  for (const k of KEY_NAMES) add(env[k]);
  for (const m of String(d.sheetUrl || "").matchAll(/[A-Za-z0-9_-]{25,}/g)) add(m[0]);
  // The trip's own first names are in the public code: a name on a booking
  // that is only one of them is not a secret (and would stop every release).
  const first = new Set((d.people || []).map((p) => String(p.name || "").trim().toLowerCase()).filter(Boolean));
  for (const p of d.people || []) {
    add(p.etransfer);
    add(p.photo, 20);
  }
  for (const s of d.stays || []) {
    add(s.name, 8);
    add(s.nameJp, 4);
    add(s.addressJp, 6);
    // For forms (#88): the address in Latin letters and the phone.
    add(s.addressEn, 8);
    add(s.phone, 6);
    addLink(s.link);
    add(s.photo, 20);
    // The booking on a stay: its reference, the name on it and the room (same rules as a stop's).
    add(s.tkRef, 4);
    if (typeof s.tkName === "string" && !first.has(s.tkName.trim().toLowerCase())) add(s.tkName, 4);
    add(s.tkRoom);
    // How to get in (#136, fix round 1 I2, round 2 R2): the entry's first
    // line when it has 6 letters or more and at least one digit (words alone,
    // "Key box", are no code and would stop releases), and every run of 6 or
    // more digits anywhere in it. A shorter
    // code (4 or 5 digits) is NOT scanned for: most such strings already sit
    // in the tracked files (the PDF reader alone holds 7,399 of the 10,000
    // four-digit ones), so listing them would stop every release. An entry
    // code is kept in the Sheet and on the phones and never goes into the
    // repo; the scan is only a backstop.
    if (typeof s.entry === "string" && s.entry.trim()) {
      const first = s.entry.trim().split(/\r?\n/)[0];
      if (/\d/.test(first)) add(first, 6);
      for (const m of s.entry.matchAll(/\d{6,}/g)) add(m[0], 6);
    }
  }
  for (const s of d.stops || []) {
    addLink(s.link);
    add(s.photo, 20);
    // The ticket's booking reference and the name on the booking (tickets, fix round 1, I4).
    add(s.tkRef, 4);
    if (typeof s.tkName === "string" && !first.has(s.tkName.trim().toLowerCase())) add(s.tkName, 4);
  }
  for (const t of d.todos || []) addLink(t.link);
  // Meals (the meal line): each pick's name, its Japanese name and what Maps is
  // searched with. A Japanese name under 4 characters (a two-character shop
  // name) is not listed: too short to scan for without stopping releases.
  // A meal that needs no pick has words, not a place, unless they run long
  // (a planned dinner's place): its name only from 8 letters. A meal on a
  // flight is never a place: its words ("In flight") are the app's own and
  // would stop every release.
  for (const m of d.meals || []) {
    if (!m || typeof m !== "object") continue;
    if (m.status !== "flight") add(m.name, m.status ? 8 : 6);
    add(m.nameJp, 4);
    add(m.mapsQ, 6);
  }
  return out;
}

// Why a live load can't make the list, or "" when it can. The Sheet's address
// goes only to the owner's own link (#101): a load without it means another
// key, and the list would quietly miss the Sheet's id.
export function loadProblem(res) {
  if (!res || res.ok !== true) return "private: the live trip did not answer (" + ((res && res.error) || "no answer") + ")";
  const url = res.data && typeof res.data.sheetUrl === "string" ? res.data.sheetUrl : "";
  if (!url) return "private: this key is not the owner’s own link, so the load has no Sheet address and the Sheet’s id would be missing. Put the owner’s own key in MAT_OWNER_KEY and run it again.";
  return "";
}

// --- the local private file (private-extra.json) ---------------------------

export const EXTRA_NAME = "private-extra.json";

// What the check key's load blanks (backend/Actions.js load_) that the list
// needs, by section, with the words said when the file carries none of it.
export const CHECK_BLANKED = {
  people: { etransfer: "e-Transfer addresses", photo: "people's pictures" },
  stops: { tkRef: "stops' booking references", tkName: "stops' names on bookings" },
  stays: { tkRef: "stays' booking references", tkName: "stays' names on bookings", entry: "stays' entry (how to get in)" },
  todos: { link: "Before items' booking links" },
  // The check key's load has no meals at all (load_ sends them to a person's own link only).
  meals: { name: "meals' names", nameJp: "meals' Japanese names", mapsQ: "meals' Maps words" },
};

// The sections the list is made from: one that is in neither the load nor
// the file stops the build (it would leave a whole kind out of the scan).
export const NEEDED_SECTIONS = ["people", "stops", "stays", "todos", "meals"];

// The fields the file may fill in, by section (anything else in it is ignored).
const EXTRA_FIELDS = {
  people: ["etransfer", "photo"],
  stops: ["tkRef", "tkName", "link", "photo"],
  stays: ["tkRef", "tkName", "tkRoom", "entry", "addressEn", "phone"],
  todos: ["link"],
  meals: ["name", "nameJp", "mapsQ", "status"],
};

const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);

// Reads the file: { extra } when it can be used, else { problem } (and
// absent: true when there is no file). Never says a value from it. fs is for
// the tests.
export function readExtra(file, fs = { existsSync, statSync, readFileSync }) {
  if (!fs.existsSync(file)) {
    return {
      absent: true,
      problem: "private: " + file + " is missing. Without the owner’s own key (MAT_OWNER_KEY) the check key’s load has no Sheet address, e-Transfer addresses, booking references or names on bookings: write them to that file (mode 600) in the shape at the top of scripts/private.mjs. sheetId and people are required; stops, stays, todos and meals as known (meals is needed: the check key’s load has none).",
    };
  }
  const mode = fs.statSync(file).mode & 0o777;
  if (mode & 0o077) return { problem: "private: " + file + " can be read by others (mode " + mode.toString(8) + "). Run chmod 600 on it and try again." };
  let extra;
  try {
    extra = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return { problem: "private: " + file + " is not valid JSON." };
  }
  if (!isObj(extra)) return { problem: "private: " + file + " must hold one JSON object." };
  const wrong = [];
  if (typeof extra.sheetId !== "string" || !/^[A-Za-z0-9_-]{25,}$/.test(extra.sheetId.trim())) wrong.push("sheetId (the Sheet’s id: 25 or more letters, digits, - or _)");
  if (!Array.isArray(extra.people)) wrong.push("people (a list of { name, etransfer, photo })");
  for (const k of Object.keys(EXTRA_FIELDS)) {
    if (extra[k] !== undefined && (!Array.isArray(extra[k]) || !extra[k].every(isObj))) wrong.push(k + " (must be a list of objects)");
  }
  if (wrong.length) return { problem: "private: " + file + " is missing or has a wrong " + wrong.join(", ") + "." };
  return { extra };
}

// A stop that holds a booking, as the check key's load still shows it: marked
// booked, or with who is on the ticket or a seat (those are not blanked).
const bookedStop = (st) => isObj(st) && !st.deleted && (st.booked === true || (typeof st.tkPeople === "string" && st.tkPeople.trim() !== "") || (typeof st.tkSeat === "string" && st.tkSeat.trim() !== ""));

// The load's data with the file's fields filled in where the load left them
// blank (an item with no match in the load is added), and:
//   gaps:      the words for what the check key blanks that the file carries
//              for no item;
//   missing:   the sections in neither the load nor the file (NEEDED_SECTIONS);
//   uncovered: each stay, and each booked stop, of the load whose id the file
//              does not name ("stay <id>", "booked stop <id>").
// Items match by id, people by name (any case). Pure: data is not changed.
export function mergeExtra(data, extra) {
  const missing = NEEDED_SECTIONS.filter((k) => !Array.isArray((data || {})[k]) && !Array.isArray(extra[k]));
  const named = (k) => new Set((Array.isArray(extra[k]) ? extra[k] : []).map((o) => String(o.id || "").trim()).filter(Boolean));
  const stayIds = named("stays");
  const stopIds = named("stops");
  const uncovered = [];
  for (const sy of (data && Array.isArray(data.stays) ? data.stays : [])) if (isObj(sy) && !sy.deleted && sy.id && !stayIds.has(String(sy.id).trim())) uncovered.push("stay " + sy.id);
  for (const st of (data && Array.isArray(data.stops) ? data.stops : [])) if (bookedStop(st) && st.id && !stopIds.has(String(st.id).trim())) uncovered.push("booked stop " + st.id);
  const d = JSON.parse(JSON.stringify(data || {}));
  if (!d.sheetUrl && typeof extra.sheetId === "string") d.sheetUrl = extra.sheetId.trim();
  const keyOf = (k, o) => (k === "people" ? String(o.name || "").trim().toLowerCase() : String(o.id || "").trim());
  const filled = (v) => typeof v === "string" && v.trim() !== "";
  for (const [k, fields] of Object.entries(EXTRA_FIELDS)) {
    const items = Array.isArray(extra[k]) ? extra[k] : [];
    if (!items.length) continue;
    const list = Array.isArray(d[k]) ? d[k] : (d[k] = []);
    for (const item of items) {
      const id = keyOf(k, item);
      const into = id ? list.find((o) => isObj(o) && keyOf(k, o) === id) : undefined;
      if (into) {
        for (const f of fields) if (filled(item[f]) && !filled(into[f])) into[f] = item[f];
      } else {
        const add = k === "people" ? { name: item.name } : { id: item.id };
        for (const f of fields) if (typeof item[f] === "string") add[f] = item[f];
        list.push(add);
      }
    }
  }
  const gaps = [];
  for (const [k, fields] of Object.entries(CHECK_BLANKED)) {
    const items = Array.isArray(extra[k]) ? extra[k] : [];
    for (const [f, words] of Object.entries(fields)) if (!items.some((o) => Object.prototype.hasOwnProperty.call(o, f))) gaps.push(words);
  }
  return { data: d, gaps, missing, uncovered };
}

async function main() {
  const env = privateEnv();
  const apiUrl = readConfig().apiUrl;
  const read = readExtra(join(PRIVATE_DIR, EXTRA_NAME));
  if (read.problem && !read.absent) {
    console.error(read.problem);
    process.exit(1);
  }
  // 1. The owner's own key reads the whole trip, the Sheet's address with it.
  // The old shared MAT_KEY (retired, refused) is tried only when there is no
  // private file to fall back on, so its refusal is what is said.
  let data = null;
  let gaps = [];
  let uncovered = [];
  const owner = env.MAT_OWNER_KEY || (read.absent ? ownerKey(env) : "");
  if (owner) {
    const res = await call(apiUrl, owner, "load");
    const problem = loadProblem(res);
    if (!problem) data = res.data;
    else if (read.absent || !checkKey(env)) {
      console.error(problem);
      if (read.absent) console.error(read.problem);
      process.exit(1);
    } else console.log("private: the owner key’s load gave no Sheet address (" + ((res && res.error) || "not the owner") + "): using the check key and " + EXTRA_NAME);
  }
  // 2. Else the check key's load, with what it blanks from the private file.
  if (!data) {
    if (read.absent) {
      console.error(read.problem);
      process.exit(1);
    }
    const key = checkKey(env);
    if (!key) {
      console.error("private: no MAT_OWNER_KEY and no MAT_CHECK_KEY (put one in " + join(PRIVATE_DIR, "env") + ")");
      process.exit(1);
    }
    const res = await call(apiUrl, key, "load");
    if (!tripLoaded(res)) {
      console.error("private: the live trip did not answer the check key (" + ((res && res.error) || "no trip in the answer") + ")");
      process.exit(1);
    }
    let missing;
    ({ data, gaps, missing, uncovered } = mergeExtra(res.data, read.extra));
    if (missing.length) {
      console.error("private: the check key’s load has no " + missing.join(", ") + " and " + EXTRA_NAME + " carries none, so the list would leave that whole kind out. Add " + missing.join(", ") + " to the file (shape at the top of scripts/private.mjs) and run it again.");
      process.exit(1);
    }
  } else if (read.extra) {
    data = mergeExtra(data, read.extra).data;
  }
  const out = privateStrings(data, env);
  mkdirSync(PRIVATE_DIR, { recursive: true, mode: 0o700 });
  const file = join(PRIVATE_DIR, "private.txt");
  writeFileSync(file, [...out].join("\n") + "\n", { mode: 0o600 });
  chmodSync(file, 0o600);
  console.log("private: kept " + out.size + " strings in " + file);
  for (const g of gaps) console.log("private: the list has no " + g + " (" + EXTRA_NAME + " carries none)");
  for (const u of uncovered) console.log("private: " + EXTRA_NAME + " does not name " + u + ": its booking reference and name on the booking may be missing from the list");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
