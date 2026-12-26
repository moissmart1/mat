// One-time setup, run by hand from the script editor. Safe to run twice.
// The trip key goes only to Script Properties (and, from showInvite, to the
// execution log). It is never returned and never written into the Sheet.
// The owner functions further down (issueLinks and the rest) are also run
// from the script editor: no menu, no dialog, no new permission.

function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABS).forEach(function (tab) {
    var sh = ss.getSheetByName(tab) || ss.insertSheet(tab);
    var wanted = TABS[tab];
    var have = sh.getLastColumn() === 0 ? [] : headersOf_(sh);
    wanted.forEach(function (h) {
      if (have.indexOf(h) === -1) {
        sh.getRange(1, have.length + 1).setValue(h);
        have.push(h);
      }
    });
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, have.length).setFontWeight("bold");
    have.forEach(function (h, i) {
      if (isTextColumn(tab, h)) sh.getRange(1, i + 1, sh.getMaxRows(), 1).setNumberFormat("@");
    });
  });

  var seed = setupSeedRows();
  seedIfEmpty_("Trip", seed.Trip);
  seedIfEmpty_("People", seed.People);
  seedIfEmpty_("Days", seed.Days);

  var plain = ss.getSheetByName("Sheet1");
  if (plain && plain.getLastRow() === 0 && plain.getLastColumn() === 0 && ss.getSheets().length > 1) ss.deleteSheet(plain);

  var props = PropertiesService.getScriptProperties();
  // A shared key only for a brand-new trip: once anyone has a personal link,
  // or the shared one was ever retired (SHARED_RETIRED, set by
  // retireSharedLink), setup never brings a shared key back.
  if (!props.getProperty("TRIP_KEY") && props.getProperty("SHARED_RETIRED") !== "yes" && !props.getProperty("PERSON_KEYS")) props.setProperty("TRIP_KEY", Utilities.getUuid().replace(/-/g, "").slice(0, 24));
  // The Claude connector's old token and the seed of each person's own one.
  // Not shown here: each person copies theirs in the app (Settings → Claude link).
  ensureClaudeToken_();
  ensureClaudeSeed_();

  // Last, so the tabs are there either way: a rate host that refuses Google's
  // servers must show up now, not as a silent stand-in rate on every line.
  requireLiveRate_();
}

function seedIfEmpty_(tab, objs) {
  var sh = sheet_(tab);
  if (sh.getLastRow() >= 2) return;
  var headers = headersOf_(sh);
  var rows = objs.map(function (o) { return objToRow(headers, o); });
  sh.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

// The old shared key, printed only while it exists. Personal links replace
// it (issueLinks, below).
function showInvite() {
  // The key is cached for six hours (tripKey_ in Env.js): forget the cached
  // copy so a key changed by hand in Script Properties takes effect now.
  forgetTripKey_();
  var key = getProp_("TRIP_KEY");
  if (!key) {
    Logger.log("There is no shared link any more: personal links replace it. Run linksStatus to see who has one, issueLinks for anyone without.");
    return;
  }
  Logger.log("Shared trip key (personal links replace it: run issueLinks, then retireSharedLink once everyone uses theirs): " + key);
}

// ---- personal links (security, 2026-11-18) ----
// Each person has their own link (#k=<their key>). Only each key's SHA-256
// is kept (PERSON_KEYS, Keys.js). A new key is written once, to this run's
// log, which only the script's owner can open: copy it from there and send
// it to that person. No function here ever prints a key again.

// The app's address for a link: the Script Property SITE_URL when it is a
// plain https:// address, else "" (the log then says to put it in front).
function siteUrl_() {
  var site = getProp_("SITE_URL");
  return typeof site === "string" && /^https:\/\/[^\s#?]+$/.test(site.replace(/#.*$/, "")) ? site.replace(/#.*$/, "") : "";
}

function logLink_(name, key) {
  Logger.log(name + "’s link: " + siteUrl_() + "#k=" + key);
}

// Once, after the links, when they lack the app's address.
function logSiteHint_() {
  if (!siteUrl_()) Logger.log("(Put the app’s address in front of each link, or set the Script Property SITE_URL to that address for next time.)");
}

function dayOf_(iso) {
  return typeof iso === "string" && iso.length >= 10 ? iso.slice(0, 10) : "an unknown date";
}

// Whether `keys` (PERSON_KEYS as read) holds a link for this name, as its
// own entry (never an inherited one such as "constructor").
function hasLink_(keys, name) {
  return Object.prototype.hasOwnProperty.call(keys, name);
}

// A name a link can be kept under (fix round 1): a string that is not
// "__proto__" (which a plain object cannot hold as its own key).
function linkableName_(name) {
  return typeof name === "string" && name !== "" && name !== "__proto__";
}

var UNREADABLE_ADVICE_ = "PERSON_KEYS can’t be read (it is not what issueLinks writes). Nobody can open the trip until it is fixed. If only its punctuation is broken (a quote, brace or comma), mend the text in Project Settings → Script Properties: every link keeps working. Deleting or emptying it cancels every personal link: each phone then clears itself, and issueLinks makes new links to send to everyone.";

// Every name PERSON_KEYS holds an entry for, usable or not (personKeys_
// leaves an unusable one out). [] when it is missing or can't be read.
function personKeyNamesAll_() {
  try {
    var raw = JSON.parse(getProp_("PERSON_KEYS") || "{}");
    return raw && typeof raw === "object" && !Array.isArray(raw) ? Object.keys(raw) : [];
  } catch (e) {
    return [];
  }
}

// PERSON_KEYS, or null after saying in the log that it can't be read.
function personKeysOrSay_() {
  try {
    return personKeys_();
  } catch (e) {
    Logger.log(UNREADABLE_ADVICE_);
    return null;
  }
}

// Makes a link for everyone on the trip who has none, and logs each new one
// once. Those who already have one are listed, without a key. Links kept for
// names no longer on the trip are removed (named in the log).
function issueLinks() {
  if (personKeysOrSay_() === null) return;
  // Fix round 2: with nobody in the People tab (or no People tab), the
  // leftover removal below would delete every link: change nothing.
  var listed;
  try {
    listed = peopleNames_();
  } catch (e) {
    Logger.log("Not done: the People tab can’t be read. Nothing was changed.");
    return;
  }
  if (!listed.length) {
    Logger.log("Not done: the People tab lists nobody. Nothing was changed.");
    return;
  }
  var made = [];
  var had = [];
  var gone = [];
  var odd = [];
  var r = withLock_(function () {
    var keys = personKeys_();
    var names = peopleNames_();
    // Every entry, usable or not (wave C1 fix round 1): an unusable one left
    // for a name no longer on the trip is removed too (writing keys drops it).
    personKeyNamesAll_().forEach(function (name) {
      if (names.indexOf(name) === -1) {
        if (hasLink_(keys, name)) delete keys[name];
        gone.push(name);
      }
    });
    names.forEach(function (name) {
      if (!linkableName_(name)) {
        odd.push(name);
        return;
      }
      if (hasLink_(keys, name)) {
        had.push(name + ": already has a link (issued " + dayOf_(keys[name].at) + ").");
        return;
      }
      var key = newPersonKey_();
      keys[name] = { hash: sha256Hex_(key), at: nowIso_() };
      made.push({ name: name, key: key });
    });
    if (made.length || gone.length) setPersonKeys_(keys);
    return { ok: true };
  });
  if (!r || r.ok !== true) {
    Logger.log("The app is busy saving. Run issueLinks again in a moment.");
    return;
  }
  gone.forEach(function (name) { Logger.log("Removed the link of someone no longer on the trip: " + name + "."); });
  odd.forEach(function (name) { Logger.log(name + ": no link made: that name can’t be used. Change it in the People tab."); });
  had.forEach(function (line) { Logger.log(line); });
  made.forEach(function (m) { logLink_(m.name, m.key); });
  if (made.length) logSiteHint_();
  else Logger.log("Nobody needed a new link.");
}

// The person at this place in the People tab's order (1 = the first), or null.
function personAt_(n) {
  var names = peopleNames_();
  return n >= 1 && n <= names.length ? names[n - 1] : null;
}

// Replaces person n's link: the old one stops working at once.
function newLinkFor_(n) {
  var name = personAt_(n);
  if (name === null) {
    Logger.log("There is no person " + n + " on this trip.");
    return;
  }
  if (!linkableName_(name)) {
    Logger.log(name + ": no link made: that name can’t be used. Change it in the People tab.");
    return;
  }
  if (personKeysOrSay_() === null) return;
  var key = newPersonKey_();
  var r = withLock_(function () {
    var keys = personKeys_();
    keys[name] = { hash: sha256Hex_(key), at: nowIso_() };
    setPersonKeys_(keys);
    return { ok: true };
  });
  if (!r || r.ok !== true) {
    Logger.log("The app is busy saving. Run it again in a moment.");
    return;
  }
  Logger.log(name + "’s old link no longer works.");
  logLink_(name, key);
  logSiteHint_();
}

// Cancels person n's link: it stops working on the next request.
function cancelLinkFor_(n) {
  var name = personAt_(n);
  if (name === null) {
    Logger.log("There is no person " + n + " on this trip.");
    return;
  }
  if (personKeysOrSay_() === null) return;
  var had = false;
  var r = withLock_(function () {
    var keys = personKeys_();
    had = hasLink_(keys, name);
    if (had) {
      delete keys[name];
      setPersonKeys_(keys);
    }
    return { ok: true };
  });
  if (!r || r.ok !== true) {
    Logger.log("The app is busy saving. Run it again in a moment.");
    return;
  }
  Logger.log(had ? name + ": link cancelled." : name + " had no link.");
}

function newLinkForPerson1() { newLinkFor_(1); }
function newLinkForPerson2() { newLinkFor_(2); }
function newLinkForPerson3() { newLinkFor_(3); }
function newLinkForPerson4() { newLinkFor_(4); }
function newLinkForPerson5() { newLinkFor_(5); }
function newLinkForPerson6() { newLinkFor_(6); }
function cancelLinkForPerson1() { cancelLinkFor_(1); }
function cancelLinkForPerson2() { cancelLinkFor_(2); }
function cancelLinkForPerson3() { cancelLinkFor_(3); }
function cancelLinkForPerson4() { cancelLinkFor_(4); }
function cancelLinkForPerson5() { cancelLinkFor_(5); }
function cancelLinkForPerson6() { cancelLinkFor_(6); }

// ---- each person's Claude link (issue 18) ----
// A person's Claude link follows their trip link (Keys.js): cancelling or
// replacing the trip link stops it too. These replace one person's Claude
// link alone, and retire the old one-token link. None of them logs a token.

var TURNS_UNREADABLE_ = "CLAUDE_TURNS can’t be trusted: it can’t be read, or it doesn’t match CLAUDE_TURNS_FLOOR (newClaudeLinkForPerson writes both, the same). No one’s own Claude link works until it is mended, so no replaced Claude link can come back. In Project Settings → Script Properties, make the two list the same names, each with a whole number from 1, CLAUDE_TURNS never lower; where they differ, keep the higher number for each person (if one of them still reads right and is never lower, copy it over the other). Never delete or empty either one on its own. If neither can be mended: run newLinkForPersonN for each person whose Claude link was ever replaced (their new trip link ends every earlier Claude link of theirs), and only then set both to {}.";

// Replaces person n's Claude link: the one in their Claude stops working on
// the next request; their trip link and phone are untouched. Never logs a token.
function newClaudeLinkFor_(n) {
  var name = personAt_(n);
  if (name === null) {
    Logger.log("There is no person " + n + " on this trip.");
    return;
  }
  var keys = personKeysOrSay_();
  if (keys === null) return;
  try {
    claudeTurns_();
  } catch (e) {
    Logger.log(TURNS_UNREADABLE_);
    return;
  }
  var notIssued = name + " has no personal link, so no Claude link either. Run issueLinks first.";
  if (!linkableName_(name) || !hasLink_(keys, name)) {
    Logger.log(notIssued);
    return;
  }
  var done = false;
  var r = withLock_(function () {
    var now = personKeys_();
    if (!hasLink_(now, name)) return { ok: true };
    var turns = claudeTurns_();
    turns[name] = (hasLink_(turns, name) ? turns[name] : 0) + 1;
    setClaudeTurns_(turns);
    done = true;
    return { ok: true };
  });
  if (!r || r.ok !== true) {
    Logger.log("The app is busy saving. Run it again in a moment.");
    return;
  }
  Logger.log(done ? name + "’s Claude link no longer works. They copy a new one in the app: Settings → Claude link." : notIssued);
}

function newClaudeLinkForPerson1() { newClaudeLinkFor_(1); }
function newClaudeLinkForPerson2() { newClaudeLinkFor_(2); }
function newClaudeLinkForPerson3() { newClaudeLinkFor_(3); }
function newClaudeLinkForPerson4() { newClaudeLinkFor_(4); }
function newClaudeLinkForPerson5() { newClaudeLinkFor_(5); }
function newClaudeLinkForPerson6() { newClaudeLinkFor_(6); }

// Deletes the old one-token Claude link (CLAUDE_TOKEN). After this only each
// person's own Claude link works, and migrate never makes the old one again
// (CLAUDE_OLD_RETIRED). Refused while there is no CLAUDE_SEED: nobody could
// copy their own link yet.
function retireOldClaudeLink() {
  if (!claudeSeed_()) {
    Logger.log("Not retired: run migrate first, then copy your own Claude link in the app.");
    return;
  }
  setProp_("CLAUDE_OLD_RETIRED", "yes");
  if (!getProp_("CLAUDE_TOKEN")) {
    Logger.log("The old Claude link was already retired.");
    return;
  }
  delProp_("CLAUDE_TOKEN");
  Logger.log("The old Claude link is retired: it stops working now. Each person’s own Claude link still works.");
}

// Who has a link and since when, links kept for names no longer on the trip,
// and whether the shared link still works. Never a key.
function linksStatus() {
  var keys = personKeysOrSay_();
  if (keys === null) return;
  var names = peopleNames_();
  // An entry that is there but not a usable { hash, at } (personKeysFrom
  // leaves it out): said as unreadable, not as no link.
  var raw = {};
  try {
    raw = JSON.parse(getProp_("PERSON_KEYS") || "{}") || {};
  } catch (e) {
    raw = {};
  }
  names.forEach(function (name, i) {
    var said = hasLink_(keys, name) ? "has a link (issued " + dayOf_(keys[name].at) + ")"
      : Object.prototype.hasOwnProperty.call(raw, name) ? "unreadable entry for " + name + " (run newLinkForPerson" + (i + 1) + " to give a new link)"
      : "no link yet";
    Logger.log((i + 1) + ". " + name + ": " + said);
  });
  var stale = Object.keys(keys).filter(function (name) { return names.indexOf(name) === -1; });
  if (stale.length && !names.length) Logger.log("Still has a link: " + stale.join(", ") + ". The People tab lists nobody.");
  else if (stale.length) Logger.log("Not on the trip any more, still has a link: " + stale.join(", ") + ". Run issueLinks to remove it.");
  // An unusable entry for a name not on the trip (wave C1 fix round 1).
  var staleBroken = Object.keys(raw).filter(function (name) { return names.indexOf(name) === -1 && !hasLink_(keys, name); });
  if (staleBroken.length && !names.length) Logger.log("Unreadable entry: " + staleBroken.join(", ") + ". The People tab lists nobody.");
  else if (staleBroken.length) Logger.log("Not on the trip any more, unreadable entry: " + staleBroken.join(", ") + ". Run issueLinks to remove it.");
  Logger.log(getProp_("TRIP_KEY") ? "The shared link still works." : "The shared link is retired.");
  var home = Object.keys(viewerKeys_()).length;
  Logger.log(home === 0 ? "No at-home links." : home === 1 ? "1 at-home link (homeLinksStatus lists it)." : home + " at-home links (homeLinksStatus lists them).");
  var oldClaude = !!getProp_("CLAUDE_TOKEN");
  Logger.log(oldClaude ? "The old Claude link (one for the whole trip) still works. Once yours is copied from the app into Claude, run retireOldClaudeLink." : "The old Claude link is retired.");
  // Fix round 1: a CLAUDE_TURNS that can't be trusted stops everyone's own Claude link; say so.
  try {
    claudeTurns_();
  } catch (e) {
    Logger.log(TURNS_UNREADABLE_);
  }
}

// The look-only links (issue 103), for when the owner's phone is not at
// hand: names and the day each was made. Never a key or a hash.
function homeLinksStatus() {
  var viewers = viewerKeys_();
  var names = Object.keys(viewers);
  if (!names.length) {
    Logger.log("No at-home links.");
    return;
  }
  names.forEach(function (name) { Logger.log(name + ": at-home link (made " + dayOf_(viewers[name].at) + ")."); });
}

// Cancels every look-only link at once: each stops working on its next request.
function cancelHomeLinks() {
  var names = [];
  var r = withLock_(function () {
    names = Object.keys(viewerKeys_());
    setViewerKeys_({});
    return { ok: true };
  });
  if (!r || r.ok !== true) {
    Logger.log("The app is busy saving. Run cancelHomeLinks again in a moment.");
    return;
  }
  Logger.log(names.length ? "At-home links cancelled: " + names.join(", ") + "." : "There were no at-home links.");
}

// Deletes the shared key, only once everyone has a personal link and has
// opened MAT on it (SEEN, the roll call's record of first opens). After
// this only personal links, the check key and the Claude link work, and
// setup() never makes a shared key again (SHARED_RETIRED).
function retireSharedLink() {
  var keys = personKeysOrSay_();
  if (keys === null) return;
  var names = peopleNames_();
  if (!names.length) {
    Logger.log("Not retired: the People tab lists nobody.");
    return;
  }
  var without = names.filter(function (name) { return !hasLink_(keys, name); });
  if (without.length) {
    Logger.log("Not retired: " + without.join(", ") + (without.length === 1 ? " has" : " have") + " no personal link yet. Run issueLinks first.");
    return;
  }
  if (!getProp_("TRIP_KEY")) {
    setProp_("SHARED_RETIRED", "yes");
    forgetTripKey_();
    Logger.log("The shared link was already retired.");
    return;
  }
  // Wave C1: a link that was issued but never opened may have been lost on
  // the way. SEEN (issue 96) notes the first time each person opened MAT on
  // their own link; until everyone has, the shared link stays.
  var seen = seenFrom(getProp_("SEEN"));
  var unopened = names.filter(function (name) { return !Object.prototype.hasOwnProperty.call(seen, name); });
  if (unopened.length) {
    var who = unopened.length === 1 ? unopened[0] + " hasn’t" : unopened.slice(0, -1).join(", ") + " and " + unopened[unopened.length - 1] + " haven’t";
    Logger.log("Not retired: " + who + " opened MAT on their own link yet. Retire it once they have: until then the shared link is how they get in.");
    return;
  }
  setProp_("SHARED_RETIRED", "yes");
  delProp_("TRIP_KEY");
  forgetTripKey_();
  Logger.log("The shared link is retired: it stops working now. Personal links, the check key and the Claude link still work.");
}

// The planner sheet (R39, R46): run once from the script editor after
// setting PLANNER_ID, and again whenever the script asks for a new permission.
// Running it is how the owner grants the Sheets permission the pull and the
// "Before we go" write-back need. It logs how many payment rows and Book Now
// items there are, or what is wrong, and whether the Change Log is there:
// never a value from the sheet and never its id.
function checkPlanner() {
  // Google lets an owner grant only some of a script's permissions, and does
  // not ask again by itself when a new one is added. This asks for whatever
  // is still missing (the Sheets permission for the planner) and stops this
  // run; the next run then goes through.
  if (typeof ScriptApp !== "undefined" && ScriptApp.requireAllScopes) ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  if (!plannerId_()) {
    Logger.log("Planner: not linked yet. Set the Script Property PLANNER_ID to the planner’s spreadsheet id first.");
    return;
  }
  checkPlannerPayments_();
  checkPlannerTodos_();
}

function checkPlannerPayments_() {
  var rows;
  try {
    rows = plannerRows_();
  } catch (e) {
    Logger.log("Planner: couldn’t read its Payments tab. Check the id and that this account can open the sheet.");
    return;
  }
  var read = paymentsFromRows(rows);
  if (read.missing) {
    Logger.log("Planner: " + read.missing);
    return;
  }
  var width = headWidth_(headOf_(rows[0]));
  var n = rows.slice(1).filter(function (r) { return !plannerBlank_(r, width); }).length;
  Logger.log("Planner: " + n + " payment rows, columns ok");
}

function checkPlannerTodos_() {
  try {
    // The year only fills in dates, which this does not show.
    var read = todosFromRows(plannerTab_("Book Now"), Number(nowIso_().slice(0, 4)));
    Logger.log("Book Now: " + (read.missing || read.items.length + " items, columns ok"));
    if (!read.missing) {
      // The app never writes over a formula: say how many Status cells are one
      // (or are filled by one placed elsewhere).
      var formulas = 0;
      try {
        read.items.forEach(function (it) {
          var computed = plannerCellComputed_("Book Now", it.row, it.statusCol);
          if (computed === null) throw new Error("unknown"); // a cell it could not tell: no count
          if (computed) formulas++;
        });
        Logger.log("Book Now: " + formulas + " Status cells are formulas (the app leaves those alone).");
      } catch (e2) {
        Logger.log("Book Now: couldn’t check its Status cells for formulas.");
      }
    }
  } catch (e) {
    Logger.log("Book Now: couldn’t read it.");
  }
  try {
    Logger.log("Change Log: " + (changeLogRow(plannerTab_("Change Log"), {}) ? "found" : "not found"));
  } catch (e) {
    Logger.log("Change Log: couldn’t read it.");
  }
}

// ---- the ticket shelf (auto-add): the key the newsletter desk answers to ----
// The desk (another script of the owner's, which can read Drive) hands the
// ticket files to this backend only with this key. Run once from the script
// editor: it makes a random key (64 hex characters: two random UUIDs joined, about 244 random bits), keeps it only
// in this script's Script Properties (TICKET_DESK_KEY) and logs only its
// SHA-256, to paste into the desk's Script Property MAT_KEY_HASH. Running it
// again logs the same hash and changes nothing. To replace the key, delete
// TICKET_DESK_KEY and run it again, then paste the new hash into the desk.
// The desk's web address goes in the Script Property TICKET_DESK_URL by hand.
function ticketDeskKey() {
  var key = getProp_("TICKET_DESK_KEY");
  var made = false;
  if (!key) {
    key = newPersonKey_();
    setProp_("TICKET_DESK_KEY", key);
    made = true;
  }
  // Only the hash is ever logged.
  var hash = sha256Hex_(key);
  key = null;
  Logger.log((made ? "Made the ticket desk key. " : "The ticket desk key is already there. ") + "Paste this into the desk’s Script Property MAT_KEY_HASH: " + hash);
  // Only a sentence about the desk's address, never the address itself.
  var desk = getProp_("TICKET_DESK_URL");
  var deskSaid = !desk ? "Set the Script Property TICKET_DESK_URL to the desk’s web app address."
    : /^https:\/\/script\.google\.com\//.test(desk) ? "TICKET_DESK_URL is set."
    : "TICKET_DESK_URL is set but is not a script.google.com address: the desk won’t be asked.";
  Logger.log(deskSaid);
}
// ---- load's reading, compared on the real Sheet ----
// Run from the script editor. Reads every tab load reads in both ways: tab by
// tab as version 107 did (readTableOrNull_), and as load does now (readTables_;
// readTab_ for a tab that leaves out). Logs for each tab whether every cell is
// the same in kind and value, and how long each way took. It writes nothing
// anywhere, takes no lock, and never logs a cell's text: only a tab, a row
// number, a column's name and the two kinds. Run it while nobody is saving; a
// save in between shows as a difference, so run it once more before trusting one.
function checkLoadReads() {
  var t0 = clockMs_();
  var quick = readTables_(LOAD_TABS_);
  var t1 = clockMs_();
  var old = {};
  LOAD_TABS_.forEach(function (tab) { old[tab] = readTableOrNull_(tab, []); });
  var t2 = clockMs_();
  var differs = 0;
  LOAD_TABS_.forEach(function (tab) {
    var has = Object.prototype.hasOwnProperty.call(quick, tab);
    var plain = readTab_(tab);
    var objs = function (t) { return t ? t.rows.map(function (row) { return rowToObj(t.headers, row); }) : null; };
    var diffs = rowsDiffer(old[tab], objs(plain)).map(function (d) { return "built-in service: " + d; });
    if (has) diffs = diffs.concat(rowsDiffer(old[tab], objs(quick[tab])).map(function (d) { return "Sheets API: " + d; }));
    if (diffs.length) differs++;
    var why = has ? "read by the Sheets API" : "read by the built-in service" + (old[tab] === null ? " (no such tab)" : dateColumns_(old[tab]));
    Logger.log(tab + ": " + (diffs.length ? "DIFFERENT, " : "the same, ") + (old[tab] || []).length + " rows, " + why + (diffs.length ? ". " + diffs.slice(0, 5).join("; ") : ""));
  });
  Logger.log("Tab by tab " + (t2 - t1) + " ms, all at once " + (t1 - t0) + " ms.");
  Logger.log(differs ? differs + " of the tabs differ. Run it once more; if they still do: Do not release." : "Nothing differs.");
}

// Which columns hold a date or an error, for a tab the API's cells were not trusted for.
function dateColumns_(rows) {
  var cols = {};
  rows.forEach(function (r) {
    Object.keys(r).forEach(function (k) { if (r[k] instanceof Date || (typeof r[k] === "string" && GRID_ERROR_RE_.test(r[k]))) cols[k] = true; });
  });
  var names = Object.keys(cols);
  return names.length ? " (a date, a time or an error in " + names.join(", ") + ")" : " (the API refused, or a cell it can’t vouch for)";
}
