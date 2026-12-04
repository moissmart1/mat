// Rebuilds the private list the scan checks against (~/.config/mat/private.txt)
// from the live trip (read with the owner's own key: only it is sent the
// Sheet's address, #101): the keys, people's addresses, the Sheet's id, lodging
// names, addresses (Japanese and for forms) and phones, every booking or picture link, each ticket's booking
// reference and name on the booking, and how to get in to a self check-in stay (#136). Run it after the
// trip's Sheet gains new places or links:
//
//   npm run private
//
// Prints how many strings it kept, never the strings.

import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { KEY_NAMES, PRIVATE_DIR, call, ownerKey, privateEnv, readConfig } from "./release-lib.mjs";

// The strings to keep private, from a live load's data and the env file's
// keys. Pure, so a test can hold it to what it must list.
export function privateStrings(d, env = {}) {
  const out = new Set();
  const add = (s, min = 6) => {
    if (typeof s === "string" && s.trim().length >= min) out.add(s.trim());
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
    add(s.link, 12);
    add(s.photo, 20);
    // The booking on a stay: its reference, the name on it and the room (same rules as a stop's).
    add(s.tkRef, 4);
    if (typeof s.tkName === "string" && !first.has(s.tkName.trim().toLowerCase())) add(s.tkName, 4);
    add(s.tkRoom);
    // How to get in (#136): its first line (the door code) from 4 letters,
    // each run of 4 or more digits in it (the code alone, "4271" from "4271
    // #"), and each line after it from 12 (a short common word such as
    // "Door" would stop every release).
    if (typeof s.entry === "string" && s.entry.trim()) {
      const lines = s.entry.trim().split(/\r?\n/);
      add(lines[0], 4);
      for (const m of lines[0].matchAll(/\d{4,}/g)) add(m[0], 4);
      for (const line of lines.slice(1)) add(line, 12);
    }
  }
  for (const s of d.stops || []) {
    add(s.link, 12);
    add(s.photo, 20);
    // The ticket's booking reference and the name on the booking (tickets, fix round 1, I4).
    add(s.tkRef, 4);
    if (typeof s.tkName === "string" && !first.has(s.tkName.trim().toLowerCase())) add(s.tkName, 4);
  }
  for (const t of d.todos || []) add(t.link, 12);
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

async function main() {
  const env = privateEnv();
  // The whole trip is read with the owner's own key (MAT_OWNER_KEY), else the
  // old shared MAT_KEY: the check key's load leaves out e-Transfer addresses
  // and booking references.
  const key = ownerKey(env);
  if (!key) {
    console.error("private: no MAT_OWNER_KEY or MAT_KEY (put one in " + join(PRIVATE_DIR, "env") + ")");
    process.exit(1);
  }
  const res = await call(readConfig().apiUrl, key, "load");
  const problem = loadProblem(res);
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  const out = privateStrings(res.data, env);
  mkdirSync(PRIVATE_DIR, { recursive: true, mode: 0o700 });
  const file = join(PRIVATE_DIR, "private.txt");
  writeFileSync(file, [...out].join("\n") + "\n", { mode: 0o600 });
  chmodSync(file, 0o600);
  console.log("private: kept " + out.size + " strings in " + file);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
