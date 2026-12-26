// Every request is handled here: handle_(body) -> response envelope.
// This file reaches the outside world only through these primitives, defined
// elsewhere (Sheets.js, Env.js, Rate.js on Apps Script; in memory in
// tests/fake-backend.cjs):
//   readTable_, appendObj_, updateById_, updateWhere_, ensureColumns_, hasColumn_,
//   getProp_, setProp_, delProp_, withLock_, flush_, getRate_, getRateInfo_, tripKey_, nowIso_, sheetUrl_,
//   claudeToken_, ensureClaudeToken_, claudeSeed_, ensureClaudeSeed_, hmacHex_, newId_,
//   plannerId_, plannerRows_, holderOf_, claudeTokenFor_, claudeHolderOf_ (Keys.js),
//   hasTab_, plannerTab_, plannerSetCell_, plannerAppendRow_, torontoNow_, dayIn_, withPlannerLock_,
//   appendObjs_, columnValues_, cellsAt_, deleteRowsAt_ (ticket pictures),
//   deskPost_, deskReady_, cacheGet_, cachePut_ (tickets from the planner's list)
//   planPrint_ (a print of the plan tabs, issue 155)
//   readTables_, readTab_, clockMs_ (the tabs load reads: tablesFor_), rateProps_
// It also uses the pure helpers from Pure.js.

var MSG_ = {
  badRequest: "That request didn’t come through properly.",
  badKey: "This link’s trip key doesn’t match. Ask for a fresh invite link.",
  badAction: "The app asked for something the trip sheet doesn’t know how to do.",
  badActor: "Pick who you are first.",
  badId: "That didn’t say which line it meant.",
  badPatch: "That change didn’t come through properly.",
  patchKey: "Only a line’s details can be changed.",
  editDeleted: "Bring it back first.",
  noExpense: "That line isn’t there any more.",
  noPayment: "That payment isn’t there any more.",
  noPerson: "That person isn’t on this trip.",
  noStop: "That stop isn’t there any more.",
  noStay: "That stay isn’t there any more.",
  noPaper: "That paper isn’t there any more.",
  noDay: "That day isn’t on this trip.",
  stopPatchKey: "Only a stop’s details can be changed.",
  badLogId: "That didn’t say which change to undo.",
  noLog: "That change isn’t in the history.",
  undone: "That’s already been undone.",
  newer: "That was changed again since. Undo the newer change first.",
  cantUndo: "That change can’t be undone.",
  badHistory: "That history request didn’t come through properly.",
  server: "Something went wrong on our side. Try again.",
  noClaude: "The Claude link isn’t set up yet. Ask {owner} to run migrate.",
  noPlanner: "No planner sheet is linked yet. Ask {owner} to link it.",
  plannerUnreadable: "Couldn’t read the planner sheet. Ask {owner} to check its permission.",
  needsMigrate: "The trip sheet needs updating first. Ask {owner} to run migrate.",
  notInPlanner: "That payment isn’t in the planner any more.",
  twoLines: "Two lines carry this payment’s id.",
  notYourPicture: "You can only change your own picture.",
  noTodo: "That one isn’t on the list any more.",
  todoDone: "That one is already done.",
  todoChanged: "That number is another item in the planner now, so nothing was ticked. Check the list again.",
  tickTakenOff: "That number is another item in the planner now: its tick was taken off.",
  claimTakenOff: "That number is another item in the planner now: nobody is on it any more.",
  bothTakenOff: "That number is another item in the planner now: its tick was taken off and nobody is on it any more.",
  claudeTick: "Tick this one in the app.",
  claudeRetick: "Undo this one in the app.",
  claudeStamp: "Press this one in the app.",
  noStamp: "That stamp isn’t in the book.",
  stampNotOpen: "That stamp isn’t open yet.",
  stampClosed: "That stamp’s day has closed.",
  stampLate: "That press took too long to arrive.",
  stampFuture: "This phone’s clock is ahead of the trip’s. Check its date and time.",
  stampLifted: "That stamp was lifted in History.",
  notYourStamp: "You can only change your own stamp.",
  noTicket: "That ticket picture isn’t there any more.",
  ticketsPerStop: "A stop can hold at most 8 ticket pictures.",
  ticketsPerStay: "A stay can hold at most 8 ticket pictures.",
  ticketsPerPaper: "A paper can hold at most 8 pictures.",
  // An old phone (before papers) asking to undo a paper's line: it cannot show the answer.
  paperUndoOld: "Open MAT again to undo that one.",
  ticketsPerTrip: "The trip can hold at most 120 ticket pictures.",
  claudeTicket: "Ticket pictures are added and removed in the app.",
  ticketNeverSent: "That ticket picture never reached the trip sheet. Add it again.",
  // Security (2026-11-18).
  checkOnly: "This key can only read the trip.",
  claudeOwnLink: "Open your own link to copy your Claude link.",
  notYours: "You can only change your own settings.",
  // #165: Simplify is one switch for the whole trip, the owner's (the first person by order).
  simplifyOwnerOnly: "Only {owner} can change this",
  ownLink: "Open your own link to change an e-Transfer address.",
  notYourClaim: "Someone else is on this one. Ask them to hand it back first.",
  // Tickets from the planner's list (auto-add).
  listOwnerOnly: "Only {owner} can bring in tickets from the list.",
  noDesk: "The list’s ticket files aren’t set up yet. Ask {owner} to set up the ticket shelf.",
  listTooSoon: "The list was looked at a moment ago. Try again in half a minute.",
  deskUnreachable: "The list’s ticket files can’t be reached right now. Try again later.",
  noListTab: "The planner has no Tickets tab.",
  listFileTooBig: "That file is too big to fetch: add it by hand.",
  listFileGone: "That file isn’t with the list’s tickets any more.",
  listTwice: "That ticket from the list is already on this stop.",
  // Links from the owner's phone (issue 92).
  linksOwnerOnly: "Only {owner} can change links.",
  linksOff: "Links are changed from the script editor only.",
  linkOwn: "Your own link is changed from the script editor.",
  linkMoved: "That link was changed somewhere else just now. Look again.",
  linkSpentBad: "The list of old links can’t be read. Use the script editor.",
  linkLimit: "That’s enough link changes for one day. Use the script editor for more.",
  // The Photo Desk (Photos.js).
  photoPerson: "Photos are for the people on the trip, on their own link.",
  photoOff: "The Photo Desk isn’t open.",
  photoBad: "That photo couldn’t be used. Try another.",
  photoBig: "That photo is too big even made smaller.",
  photoNoFrame: "That frame isn’t on the list.",
  photoFrameFull: "You have 3 shots on that frame. Remove one to add another.",
  photoTripFull: "The Photo Desk is full.",
  photoNotYours: "You can only remove your own photo.",
  photoGone: "That photo isn’t there any more.",
  photoNeverSent: "That photo never reached the Photo Desk. Add it again.",
  photoBusy: "The Photo Desk is busy just now. It tries again by itself.",
  // A star or the owner's pick (photoMark, Photos.js).
  photoOwnerOnly: "Only {owner} picks the dump.",
  photoDumpFull: "The dump is full: 19 photos and the daily grid. Remove one first.",
  photoMarksFull: "No more changes can be saved.",
  // A mark is never queued on the phone (photoBusy says it tries again by itself).
  photoMarkBusy: "Busy. Try again in a moment.",
  // The optional section (Wrapped.js).
  wrappedBusy: "Busy. Try again in a moment.",
  wrappedFull: "No room left for this piece: {full} and {rows} of {cap} rows are taken. Finish this upload or give it up first, never clean in the middle of one: half an hour after its last piece, clean makes room.",
  wrappedByHand: "That one is set by hand in Script Properties.",
  wrappedPack: "That pack can’t be used ({why}).",
  wrappedGone: "That pack isn’t there any more, or not all of it. Publish it again.",
  wrappedUpload: "An upload was under way in the last half hour, so nothing was cleared. Publish it, or leave it for half an hour, then clean.",
  wrappedUnsure: "What is up now can’t be read, so nothing was cleared. Publish first.",
  wrappedLockOn: "That pack’s lock is on. Turn it off first.",
  wrappedLockNone: "There is no lock for that pack.",
  wrappedLockBad: "That lock can’t be used ({why}).",
  // Look-only links (issue 103).
  viewOnly: "This is a look-only link. It can’t change anything.",
  viewerBusy: "Too many looks just now. It opens again in a few minutes.",
  viewerLimit: "That’s enough at-home links. Cancel one first.",
  viewerName: "That name can’t be used. Use a short name nobody on the trip has.",
};
var STAMP_REFUSALS_ = { not_open: "stampNotOpen", closed: "stampClosed", late: "stampLate", future: "stampFuture" };

// The most expenses one pull adds or changes (R40), so it never holds the lock long.
var PLANNER_MAX_WRITES_ = 10;
// "Before we go" (Task 19, R45, R49): a pull reads the planner at most once
// in 10 minutes unless forced, and never twice in 30 seconds; writes at most
// this many Todos rows; retries at most this many ticks the planner has not
// taken yet.
var TODO_PULL_GAP_MS_ = 10 * 60 * 1000;
var TODO_MAX_WRITES_ = 15;
var TODO_MAX_RETRIES_ = 2;
var TODO_FORCE_GAP_MS_ = 30 * 1000;

// The trip plan: stops, stays and day headers differ only in these. `key` is
// the column a row is found by (and the Log's ref); `fields` are the API
// fields a person can change; `deletable` ones have a deleted_at column.
// Built on call, not at load: Apps Script runs Actions.js before Pure.js.
// Any other kind gives null.
function planKind_(kind) {
  if (kind === "stop") {
    return {
      tab: "Stops", key: "id", deletable: true, fromRow: stopFromRow, toRow: stopToRow, missing: MSG_.noStop,
      fields: ["date", "time", "title", "detail", "gettingThere", "travelMin", "fixed", "place", "signJp", "booked", "link", "photo", "note", "lat", "lng", "tkRef", "tkName", "tkPeople", "tkSeat", "tkHow", "tkManage", "nameJp", "addressJp", "tkLater", "boards", "ride"],
    };
  }
  if (kind === "stay") {
    return {
      tab: "Stays", key: "id", deletable: true, fromRow: stayFromRow, toRow: stayToRow, missing: MSG_.noStay,
      fields: ["name", "nameJp", "addressJp", "firstNight", "lastNight", "note", "place", "link", "photo", "lat", "lng", "tkRef", "tkName", "tkPeople", "tkRoom", "addressEn", "phone", "selfCheckin", "entry"],
    };
  }
  // A paper for the whole trip (issue #94): only its kind, name and note change.
  if (kind === "paper") return { tab: "Papers", key: "id", deletable: true, fromRow: paperFromRow, toRow: paperToRow, missing: MSG_.noPaper, fields: ["kind", "title", "note"] };
  if (kind === "day") return { tab: "Days", key: "date", deletable: false, fromRow: dayFromRow, toRow: dayToRow, missing: MSG_.noDay, fields: DAY_PATCH_KEYS.concat(["lat", "lng"]) };
  return null;
}

var EXPENSE_PATCH_KEYS_ = ["title", "amount", "currency", "paidBy", "split", "splitMode", "splitVals", "day", "note", "kind"];

// Security (2026-11-18): who is calling is decided first, from the key alone
// (holderOf_, Keys.js), before anything else is read or done. A person's key
// makes the request theirs; the release check's key may only read; the old
// shared key works as before (with the e-Transfer rule in setPerson_) until
// it is retired. A request that is not one of these is bad_key, as before.
function handle_(body) {
  if (!isObj_(body)) return err_("bad_input", MSG_.badRequest);
  var holder;
  try {
    holder = holderOf_(body.key);
  } catch (e) {
    // PERSON_KEYS broken by hand (fix round 1): nobody in, and not bad_key,
    // which would make every phone clear itself.
    reportError_("holderOf_", e, [body.key]);
    return err_("server", MSG_.server);
  }
  if (!holder) return err_("bad_key", MSG_.badKey);
  // A look-only link is capped per link (issue 103); friends are never counted.
  if (holder.kind === "viewer" && viewerOver_(holder.mark, body.action)) return err_("busy", MSG_.viewerBusy);
  return handleAs_(holder, body);
}

// Issue 103: at most VIEWER_CAP_ requests per look-only link in ten minutes
// (a phone left open asks about 30 times, so three devices on one link stay
// well under it). Counted in the script cache only. Any throw lets the
// request through: the cap never locks a viewer out by its own fault.
// The optional section's two reads (Wrapped.js) are counted apart, so they can
// never use up what load and rev need. Five devices on one link, each with two
// requests out and asking again every 5 s while it is busy, are 1,200 requests
// in ten minutes, and the answered ones a few hundred more: 1,800 leaves room.
var VIEWER_CAP_ = 300;
var VIEWER_WRAPPED_CAP_ = 1800;
function viewerOver_(mark, action) {
  try {
    var apart = WRAPPED_READ_ACTIONS_.indexOf(action) !== -1;
    var key = (apart ? "VWW_" : "VW_") + mark + "_" + Math.floor(clockMs_() / 600000);
    var n = Number(cacheGet_(key)) || 0;
    if (n >= (apart ? VIEWER_WRAPPED_CAP_ : VIEWER_CAP_)) return true;
    cachePut_(key, String(n + 1), 660);
    return false;
  } catch (e) {
    return false;
  }
}

// The rest of a request once its holder is known: { kind: "person", name },
// { kind: "check" }, { kind: "shared" }, or { kind: "claude", name } (the
// Claude connector, Mcp.js, after its own token check: never reachable from
// outside, and it does not need the shared key to exist).
// A thrown error answers the plain server sentence only; its detail goes to
// the owner's log with anything secret blanked (reportError_).
function handleAs_(holder, body) {
  var env;
  try {
    // A person's key whose name is no longer on the trip opens nothing.
    // Issue 16: the People rows read for that check are the ones the request
    // goes on with (load, a write's names), so People is read once a request.
    // The 20-second check (rev) needs only the names: it reads that one
    // column, not the pictures. load's Script Properties, REV first, are read
    // before People, as load_ alone would (its rev never newer than its data).
    // With the switch on, every tab load needs is read there too, in one go (tablesFor_).
    var pre = { props: null, people: null, tables: null };
    if (holder.kind === "person") {
      var names;
      // A photo action (Photos.js) needs the names only too: the one column, as rev.
      // Except the owner's pick into the dump: who the owner is (the first by
      // order) needs the People rows, read as for any write.
      if (body.action === "rev" || (PHOTO_ACTIONS_.indexOf(body.action) !== -1 && !photoNeedsPeople_(body))) names = peopleNameColumn_();
      else {
        if (body.action === "load") {
          pre.props = loadProps_();
          pre.tables = tablesFor_(LOAD_TABS_, pre.props);
        }
        pre.people = peopleRows_(pre.tables);
        names = namesOf_(pre.people);
      }
      // People read with no names at all (a short or failed read, 2026-12-10)
      // says nothing about this person: the plain server sentence, never
      // bad_key, which would take the trip off their phone. A name missing
      // from a People tab that lists others is a person taken off: bad_key.
      if (!names.length) throw new Error("People lists nobody");
      if (names.indexOf(holder.name) === -1) env = err_("bad_key", MSG_.badKey);
    }
    if (!env) env = dispatch_(body, holder, pre);
  } catch (e) {
    reportError_("handle_", e, [body && body.key]);
    env = err_("server", MSG_.server);
  }
  ownerSaid_(env, pre && pre.people);
  if (typeof env.rev !== "number") env.rev = rev_();
  return env;
}

// The one photo request that reads the whole People tab: photoMark with
// kind "pick" (only the owner may pick; the owner is the first by order).
function photoNeedsPeople_(body) {
  return body.action === "photoMark" && isObj_(body.args) && body.args.kind === "pick";
}

// A refusal that sends you to the owner ("Ask {owner} to run migrate.") says
// the trip's first person, from the People tab; "the organiser" when nobody is
// there or it can't be read. people: the rows read already, or null.
function ownerSaid_(env, people) {
  if (!env || env.ok !== false || typeof env.message !== "string" || env.message.indexOf("{owner}") === -1) return;
  var name = "";
  try {
    name = (people ? namesOf_(people) : peopleNames_())[0] || "";
  } catch (e) {
    name = "";
  }
  env.message = env.message.split("{owner}").join(name || "the organiser");
}

// The detail of an error, for the owner only (the script's executions log),
// with every key, token and id blanked: the "anywhere" list the connector
// keeps out of its replies (mcpSecrets_ in Mcp.js) plus `extra` (the key
// that came with the request). Never in a reply.
function reportError_(where, e, extra) {
  try {
    var secrets = secretsAnywhere_().concat((extra || []).filter(function (x) { return typeof x === "string"; }));
    var text = blankSecrets(String((e && e.stack) || (e && e.message) || e), secrets);
    if (typeof console !== "undefined" && console.error) console.error(where + ": " + text);
  } catch (e2) {
    // the log is best effort: the reply is the same either way
  }
}

// What the check key and the connector may ask for; a person's key and the
// shared key may ask for anything. The check key reads only what a phone's
// start needs, and runs migrate.
var CHECK_ACTIONS_ = ["load", "rev", "history", "migrate"];
// The connector reads and writes through its tools only.
var CLAUDE_ACTIONS_ = ["load", "history", "syncPayments", "addExpense", "addStop", "updateStop", "deleteStop", "saveStay", "deleteStay", "setDay", "undo",
  // Listed only so they answer their own "do this one in the app" sentence.
  "pressStamp", "tickTodo"];

// A look-only link (issue 103) may ask for these two and nothing else.
var VIEWER_ACTIONS_ = ["load", "rev"];

// pre: what handleAs_ has read already ({ props, people }, either null).
function dispatch_(body, holder, pre) {
  var action = body.action;
  var args = body.args === undefined || body.args === null ? {} : body.args;
  // A viewer: every other action, known or not, is refused here, before
  // anything is read; its body.actor is never looked at. (The optional
  // section's two reads go on to its own lock, wrappedAction_.)
  if (holder.kind === "viewer" && VIEWER_ACTIONS_.indexOf(action) === -1 && !(WRAPPED_READ_ACTIONS_.indexOf(action) !== -1 && isObj_(args))) return err_("bad_input", MSG_.viewOnly);
  if (!isObj_(args)) return err_("bad_input", MSG_.badRequest);
  if (holder.kind === "check" && CHECK_ACTIONS_.indexOf(action) === -1) return err_("bad_input", MSG_.checkOnly);
  if (holder.kind === "claude" && CLAUDE_ACTIONS_.indexOf(action) === -1) return err_("bad_input", MSG_.badAction);
  // The optional section (Wrapped.js): the same, and it decides alone who gets what.
  if (WRAPPED_READ_ACTIONS_.indexOf(action) !== -1 || WRAPPED_ADMIN_ACTIONS_.indexOf(action) !== -1) return wrappedAction_(action, args, holder, pre);
  // How load reads the Sheet (LoadReads.js): the owner's own key only, and it decides alone too.
  if (LOAD_READS_ACTIONS_.indexOf(action) !== -1) return loadReadsAction_(action, args, holder, pre);
  // The Photo Desk (Photos.js): no lock, no Log, no rev moved, never the trip Sheet.
  if (PHOTO_ACTIONS_.indexOf(action) !== -1) return photoAction_(action, args, holder, pre);
  // A meal pick's photo from Google Places (Places.js): a read, no lock but its own count, no Log, no rev moved.
  if (action === "mealPhoto") return mealPhoto_(args, holder);
  if (action === "load") return holder.kind === "viewer" ? viewerLoad_(holder) : load_(holder, pre, args);
  if (action === "rev") {
    // Issue 155: a person's 20-second check also looks (once a minute, and
    // just after the revision moved) for plan edits written into the Sheet
    // outside the app (lookAtPlan_). The
    // check key never does: a release's check stays a read (no lock, no
    // property written, no revision moved). Nor a look-only link (issue 103).
    return ok_({}, holder.kind === "person" ? lookAtPlan_() : rev_());
  }
  if (action === "history") return history_(args, holder);
  // One ticket picture's data, for a phone to keep: a read, no lock, no Log.
  // (The check key and the connector never get here: neither may ask for it.)
  if (action === "ticket") return ticket_(args);
  if (action === "migrate") {
    var migrated = withLock_(function () {
      var added = ensureColumns_();
      ensureClaudeToken_();
      ensureClaudeSeed_();
      // The stamp says which backend answered: right after a deploy a request can
      // still land on the previous version, and the release script only trusts
      // an answer that carries this commit's stamp.
      return ok_({ added: added, stamp: typeof BACKEND_STAMP === "string" ? BACKEND_STAMP : "" }, rev_());
    });
    // The Photo Desk's books and self-test (Photos.js), after the lock is let
    // go, never inside it; it never throws and never fails a migrate.
    if (migrated && migrated.ok && migrated.data) migrated.data.photoDesk = photoSetup_();
    // The optional section's books and self-test (Wrapped.js): the same rule.
    if (migrated && migrated.ok && migrated.data) migrated.data.wrapped = wrappedSetup_();
    return migrated;
  }
  // Where things are: run from a terminal like migrate.
  if (action === "locate") return withLock_(locate_);
  // A person's own connector token, for Settings to copy into a link. Never
  // logged, not a write. Only on that person's own key: never the shared
  // key, the check key or the connector itself.
  if (action === "claudeLink") {
    if (holder.kind !== "person") return err_("bad_input", MSG_.claudeOwnLink);
    var token = claudeTokenFor_(holder.name);
    return token ? ok_({ token: token }, rev_()) : err_("not_found", MSG_.noClaude);
  }
  // (linkPlanner is gone: the owner sets PLANNER_ID in Script Properties.)
  // Tickets from the planner's list (auto-add): reads, for the owner on their
  // own key only (the owner's own key); never the check key, the shared key
  // or the connector (neither list names them). No lock: nothing is written
  // but the time of the last look.
  if (action === "planDiffs") {
    if (!ownerOnly_(holder)) return err_("bad_input", "Only the organiser on their own link can take changes from the planner.");
    return planDiffs_(args);
  }
  if (action === "listTickets" || action === "listTicketFile") {
    var first = peopleNames_()[0];
    if (!ownerOnly_(holder)) return err_("bad_input", MSG_.listOwnerOnly.replace("{owner}", first || "the trip’s organiser"));
    return action === "listTickets" ? listTickets_(args) : listTicketFile_(args);
  }
  // Links from the owner's phone (issue 92): the owner's own key again, before
  // the phone's actor is ever read. LINKS_PHONE "off" (Script Properties)
  // stops all three.
  // The at-home links (issue 103) go the same way.
  if (action === "links" || action === "setLink" || action === "cancelLink" || action === "setViewer" || action === "cancelViewer") {
    if (!ownerOnly_(holder)) return err_("bad_input", MSG_.linksOwnerOnly.replace("{owner}", peopleNames_()[0] || "the trip’s organiser"));
    if (getProp_("LINKS_PHONE") === "off") return err_("bad_input", MSG_.linksOff);
    if (action === "setViewer") return setViewer_(args, holder);
    if (action === "cancelViewer") return cancelViewer_(args, holder);
    return action === "links" ? links_(holder) : action === "setLink" ? setLink_(args, holder) : cancelLink_(args, holder);
  }

  var write;
  switch (action) {
    case "addExpense": write = addExpense_; break;
    case "updateExpense": write = updateExpense_; break;
    case "deleteExpense": write = function (a, c) { return setExpenseDeleted_(a, c, true); }; break;
    case "restoreExpense": write = function (a, c) { return setExpenseDeleted_(a, c, false); }; break;
    case "addPayment": write = addPayment_; break;
    case "removePayment": write = function (a, c) { return setPaymentRemoved_(a, c, true); }; break;
    case "restorePayment": write = function (a, c) { return setPaymentRemoved_(a, c, false); }; break;
    case "setPerson": write = setPerson_; break;
    case "addStop": write = addStop_; break;
    case "updateStop": write = updateStop_; break;
    case "deleteStop": write = deleteStop_; break;
    case "restoreStop": write = function (a, c) { return setPlanDeleted_("stop", a, c, false); }; break;
    case "saveStay": write = saveStay_; break;
    case "deleteStay": write = function (a, c) { return setPlanDeleted_("stay", a, c, true); }; break;
    case "restoreStay": write = function (a, c) { return setPlanDeleted_("stay", a, c, false); }; break;
    case "addPaper": write = addPaper_; break;
    case "updatePaper": write = updatePaper_; break;
    case "removePaper": write = function (a, c) { return papersReady_() ? setPlanDeleted_("paper", a, c, true) : err_("needs_migrate", MSG_.needsMigrate); }; break;
    case "setDay": write = setDay_; break;
    case "undo": write = undo_; break;
    case "tickTodo": write = tickTodo_; break;
    case "claimTodo": write = claimTodo_; break;
    case "pressStamp": write = pressStamp_; break;
    case "addTicket": write = addTicket_; break;
    case "removeTicket": write = removeTicket_; break;
    case "setTicketRole": write = setTicketRole_; break;
    case "syncPayments": write = null; break;
    case "syncTodos": write = null; break;
    default: return err_("bad_input", MSG_.badAction);
  }
  var names = pre && pre.people ? namesOf_(pre.people) : peopleNames_();
  // Who the write is made as: a person's key is that person whatever the
  // phone says (an old phone's queued write still carries an actor: it is
  // written as the key's person); the connector is the name Mcp.js gives;
  // only the shared key still takes the phone's word, as before.
  var actor = holder.kind === "person" || holder.kind === "claude" ? holder.name : body.actor;
  if (typeof actor !== "string" || names.indexOf(actor) === -1) return err_("bad_input", MSG_.badActor);
  // Only the connector's own path is "through Claude" (fix round 1).
  var via = holder.kind === "claude" ? "claude" : "app";
  var ctx = { actor: actor, via: via, names: names, holder: holder.kind };
  // The trip's first person on their own key: only they may tie a picture to the planner's list (addTicket).
  if (action === "addTicket") ctx.owner = ownerOnly_(holder);
  // Reads the planner first, then takes the lock itself.
  if (action === "syncPayments") return syncPayments_(args, ctx);
  if (action === "syncTodos") return syncTodos_(args, ctx);
  // Fetching the day's rate can take a few seconds; do it before taking the lock.
  // An edit uses it only for a yen line saved with no rate (#119); the day's
  // rate is almost always kept already, so this is a property read.
  if (action === "addExpense" || action === "updateExpense") ctx.rate = getRate_();
  // A write's planner part (then_) runs after the app's lock is let go (R49).
  return thenOutsideLock_(withLock_(function () { return write(args, ctx); }));
}

// ---- envelopes, rev, log ----

function ok_(data, rev) { return { ok: true, rev: rev, data: data }; }

function err_(code, message) { return { ok: false, error: code, message: message }; }

// REV from Script Properties. If the property is missing (properties were
// reset), start from the Log's highest id so rev never goes backwards.
function rev_() {
  return revOf_(getProp_("REV"));
}

// The rev a REV property's text stands for (rev_).
function revOf_(raw) {
  var n = Number(raw);
  if (raw !== null && raw !== "" && isFinite(n) && n >= 0) return Math.floor(n);
  return maxLogId_();
}

function maxLogId_() {
  var max = 0;
  columnValues_("Log", "id").forEach(function (value) {
    var id = Number(value);
    if (isFinite(id) && id > max) max = id;
  });
  return max;
}

// The next revision. What this request wrote is put into the Sheet first
// (flush_), so nobody who reads the new revision reads the cells from before
// it. When Sheets fails there, the revision moves all the same (what did land
// must reach the phones) and the save fails, as it does when withLock_'s own
// flush fails.
function bumpRev_() {
  var n;
  try {
    flush_();
  } finally {
    n = rev_() + 1;
    setProp_("REV", String(n));
  }
  return n;
}

// The longest a read waits for the write lock, for the small thing it notes,
// while the switch LOAD_READS says "fast" (LoadReads.js).
var READ_LOCK_MS_ = 500;

// Issue 155: a change written into the plan tabs (PLAN_TABS_, Pure.js) by the
// Sheets API or a script moves no revision by itself (only the app's writes,
// the connector's and onEdit's do), so open phones would keep the old plan.
// A person's check (rev) therefore looks at the plan: at most once a minute
// (PLAN_LOOK in the script cache: the time of the last look), and at once
// (at most every ten seconds) when the revision moved since the print was
// kept, so the first check after a save looks before any phone reloads for
// it. A look takes a print of the plan tabs under the app's lock, waiting at
// most a second for it, and compares it with the one kept in Script
// Properties (PLAN_PRINT, "<rev>:<print>"; a SHA-256 of the cells, nothing
// readable): taken at this same revision and different, the revision moves
// once and the new print is kept at the new revision, so the same change
// never moves it twice; taken at another revision (a save moved it since,
// and the phones reload for that), the new print is only kept. The backend's
// own writes move the revision under the same lock, so they never move it
// again here. A look that fails or finds the lock busy is skipped; it logs
// one fixed sentence, never the error's text (which could hold the Sheet's
// id). -> the revision to answer.
// With the switch LOAD_READS on "fast", the print is taken without the lock: planLookApart_.
var PLAN_LOOK_LOCK_MS_ = 1000;
function lookAtPlan_() {
  // REV and the kept print in one read: what rev_() alone cost before.
  // FLIGHT_ON (Flights.js) and LOAD_READS in the same read: no read of their own.
  var props = getProps_(["REV", "PLAN_PRINT", "FLIGHT_ON", "LOAD_READS"]);
  var rev = revOf_(props.REV);
  try {
    var now = Date.parse(nowIso_());
    if (!planLookDue(cacheGet_("PLAN_LOOK"), now, planKeptRev(props.PLAN_PRINT) !== rev)) return rev;
    cachePut_("PLAN_LOOK", String(now), 2 * PLAN_LOOK_GAP_MS_ / 1000);
    var got = props.LOAD_READS === "fast" ? planLookApart_(props, rev) : withLock_(function () {
      var at = rev_();
      var print = planPrint_(PLAN_TABS_);
      var step = planLookStep(getProp_("PLAN_PRINT"), at, print);
      if (step === "bump") at = bumpRev_();
      if (step === "bump" || step === "keep") setProp_("PLAN_PRINT", at + ":" + print);
      return { ok: true, rev: at };
    }, PLAN_LOOK_LOCK_MS_);
    // Live flight status (Flights.js): at most one airport request a look, only while FLIGHT_ON is "1".
    var flown = flightStep_(props.FLIGHT_ON);
    if (typeof flown === "number") return flown;
    if (got && got.ok === true && typeof got.rev === "number") return got.rev;
  } catch (e) {
    if (typeof console !== "undefined" && console.warn) console.warn("lookAtPlan_: skipped");
  }
  return rev_();
}

// A look's print taken without the app's lock (nine whole tabs: a save never
// waits for that). Only to write does it take the lock, waiting at most half
// a second, and only when the revision and the kept print are still those it
// started from: else a save or another look came in between, the print may be
// of neither, and nothing is written (the revision having moved, the next
// look is ten seconds away). A print taken in the moment between a save's new
// revision and its last cells can be kept for that revision; the next look
// then moves it once more than needed, which costs the phones one reload and
// never hides a change. props: REV and PLAN_PRINT as the look read them.
// -> null when there is nothing to write, else what withLock_ gives.
function planLookApart_(props, rev) {
  var print = planPrint_(PLAN_TABS_);
  var step = planLookStep(props.PLAN_PRINT, rev, print);
  if (step !== "bump" && step !== "keep") return null;
  return withLock_(function () {
    var now = getProps_(["REV", "PLAN_PRINT"]);
    if (now.REV !== props.REV || now.PLAN_PRINT !== props.PLAN_PRINT) return { ok: true, rev: revOf_(now.REV) };
    var at = step === "bump" ? bumpRev_() : rev;
    setProp_("PLAN_PRINT", at + ":" + print);
    return { ok: true, rev: at };
  }, READ_LOCK_MS_, true);
}

// Appends one Log row and returns it as written. Called inside the write lock.
// The id is one above both LOGSEQ and the Log's highest id, so ids stay unique
// even if Script Properties were reset.
function appendLog_(ctx, action, kind, ref, summary, before, after, undoes) {
  var seq = Number(getProp_("LOGSEQ"));
  var id = Math.max(isFinite(seq) ? Math.floor(seq) : 0, maxLogId_()) + 1;
  setProp_("LOGSEQ", String(id));
  var row = {
    id: id, at: nowIso_(), who: ctx.actor, via: ctx.via, action: action, kind: kind, ref: ref, summary: summary,
    before: before ? JSON.stringify(before) : "", after: after ? JSON.stringify(after) : "",
    undoes: undoes === null || undoes === undefined ? "" : undoes, undone_by: "",
  };
  appendObj_("Log", row);
  return row;
}

function logRows_() {
  return readTable_("Log").filter(function (r) { return cellText_(r.id) !== ""; });
}

// The id of the Log row that first added this item (for a repeated add).
function firstLogId_(kind, ref, action) {
  var best = null;
  logRows_().forEach(function (r) {
    var id = Number(r.id);
    if (cellText_(r.kind) === kind && cellText_(r.ref) === ref && cellText_(r.action) === action && (best === null || id < best)) best = id;
  });
  return best;
}

// ---- table helpers ----

// The tabs load reads, and those of a look-only link's.
var LOAD_TABS_ = ["People", "StampDefs", "Stamps", "Trip", "Days", "Stops", "Stays", "Expenses", "Settlements", "Todos", "Papers", "Meals", "Bags", "Tickets"];
var VIEWER_TABS_ = ["Trip", "Days", "Stops", "Stays"];

// How one load reads `tabs`. props: its Script Properties, LOAD_READS among
// them, the switch only the owner sets (LoadReads.js).
// Anything but "fast", so also when it is not there: slowTables_, as version
// 107 read them, call for call.
// "fast": each read once, all at once where the Sheets API
// can (readTables_); what it did not give is read when it is asked for, by the
// built-in service (readTab_). The cells are the same either way. Kept for
// this request only, never for another. Never for a write, which reads for
// itself under the lock.
//   rows(tab): as readTable_, and throws like it when the tab is missing;
//   rowsOrNull(tab, columns): as readTableOrNull_;
//   hasColumn(tab, column): as hasColumn_;
//   props: the properties read already, for the rate and the flight count
//   (null: each reads its own).
function tablesFor_(tabs, props) {
  if (!props || props.LOAD_READS !== "fast") return slowTables_();
  var got = tablesRoom_() ? readTables_(tabs) : {};
  var at = function (tab) {
    if (!Object.prototype.hasOwnProperty.call(got, tab)) got[tab] = readTab_(tab);
    return got[tab];
  };
  var there = function (tab) {
    var t = at(tab);
    if (!t) throw new Error("Missing tab: " + tab + ". Run setup().");
    return t;
  };
  var objs = function (t) { return t.rows.map(function (row) { return rowToObj(t.headers, row); }); };
  return {
    rows: function (tab) { return objs(there(tab)); },
    rowsOrNull: function (tab, columns) {
      var t = at(tab);
      return t && columns.every(function (c) { return t.headers.indexOf(c) !== -1; }) ? objs(t) : null;
    },
    hasColumn: function (tab, column) { return there(tab).headers.indexOf(column) !== -1; },
    props: props,
  };
}

// Each tab by itself, when it is asked for.
function slowTables_() {
  return {
    rows: function (tab) { return readTable_(tab); },
    rowsOrNull: function (tab, columns) {
      if (columns.length) return readTableOrNull_(tab, columns);
      return hasTab_(tab) ? readTable_(tab) : null;
    },
    hasColumn: function (tab, column) { return hasColumn_(tab, column); },
    props: null,
  };
}

// Whether a load may still use the Sheets API this minute (LOAD_SHEETS_MINUTE,
// Pure.js; two requests a load). Each load takes a place of its own in the
// script cache, as the optional section's requests do (sheetsSlotsTake_,
// Photos.js): loads side by side would all read one number and write the same
// next one. It puts a mark of its own there and looks whether that is still
// there: of loads that took the same place the last has it, the others take
// another or read tab by tab. It looks twice, as with so few places one that
// writes after another has looked slips through more easily; no lock, so that
// can still happen, and what the minute leaves free is for that.
function tablesRoom_() {
  try {
    var minute = Math.floor(clockMs_() / 60000);
    var places = [];
    for (var i = 0; i < Math.floor(LOAD_SHEETS_MINUTE / 2); i++) places.push("load_m_" + minute + "_" + i);
    for (var tries = 0; tries < places.length; tries++) {
      var mine = sheetsSlots(places, cacheGetAll_(places), 1, Math.random())[0];
      if (mine === undefined) return false;
      var put = {};
      put[mine] = newPersonKey_();
      cachePutAll_(put, 120);
      var kept = function () {
        var now = cacheGetAll_([mine])[mine];
        return now === undefined || now === put[mine];
      };
      if (kept() && kept()) return true;
    }
    return false;
  } catch (e) {
    return true; // no cache, no count: Google says when it is too much
  }
}

// tables (here and below): what tablesFor_ gave, in a load; else the tab is read now.
function peopleRows_(tables) {
  return (tables ? tables.rows("People") : readTable_("People"))
    .filter(function (r) { return cellText_(r.name) !== ""; })
    .sort(function (a, b) { return Number(a.order) - Number(b.order); });
}

function peopleNames_() {
  return namesOf_(peopleRows_());
}

function namesOf_(rows) {
  return rows.map(function (r) { return cellText_(r.name); });
}

// The names on the trip from People's name column alone (no pictures read),
// in the tab's order, not the trip's: enough to say whether someone is on it.
function peopleNameColumn_() {
  return columnValues_("People", "name").map(cellText_).filter(function (n) { return n !== ""; });
}

function findRow_(tab, id) {
  var rows = readTable_(tab);
  for (var i = 0; i < rows.length; i++) if (cellText_(rows[i].id) === id) return rows[i];
  return null;
}

function idArg_(args) {
  return typeof args.id === "string" && args.id !== "" ? args.id : null;
}

// The fields of an expense a person can change, as a fresh object.
function editableOf_(e) {
  return {
    day: e.day, title: e.title, amount: e.amount, currency: e.currency, paidBy: e.paidBy,
    split: Array.isArray(e.split) ? e.split.slice() : undefined,
    splitMode: e.splitMode,
    splitVals: Array.isArray(e.splitVals) ? e.splitVals.slice() : undefined,
    note: e.note, kind: e.kind,
  };
}

function paymentEditableOf_(p) {
  return { from: p.from, to: p.to, cad: p.cad, seed: p.seed, rot: p.rot };
}

// ---- reads ----

// The Trip tab as { key: value }.
function tripInfo_(tables) {
  var trip = {};
  (tables ? tables.rows("Trip") : readTable_("Trip")).forEach(function (r) {
    var k = cellText_(r.key).trim();
    if (k) trip[k] = cellDate_(r.value);
  });
  return trip;
}

// The Script Properties load reads, in one getProperties() (issue 16).
// SEEN (issue 96, the owner's roll call) and PERSON_KEYS (only each link's
// day, for that roll call) come in the same read: no read of their own.
// LOAD_READS: how load reads the tabs (tablesFor_).
var LOAD_PROPS_ = ["LOAD_READS", "REV", "PLANNER_ID", "TODOS_PULLED_AT", "PAYMENTS_PULLED_AT", "PAYMENT_PROBLEMS", "TODO_PROBLEMS", "TICKET_DESK_URL", "TICKET_DESK_KEY", "SEEN", "PERSON_KEYS", "LINKS_PHONE", "FLIGHT_ON", "FLIGHTS_STATE", "FLIGHTS_MAP", "WRAPPED", "WRAPPED_LIVE", "WRAPPED_LINKS", "PHOTO_DESK"];

// Those, and with them the day's rate (Rate.js) and the owner's flight count
// (Flights.js): with the switch on, one read for all of a load.
function loadProps_() {
  return getProps_(LOAD_PROPS_.concat(rateProps_(), flightUseProps_()));
}

// Whether a person's phone shows the Photo Desk's key in its bottom bar (look
// A, 2026-12-11): "on" only on a person's own key with the switch on, else
// "off". Only the switch, read with load's other properties: no photo book,
// no photo function, nothing more is read or sent.
function deskShown_(holder, props) {
  return holder && holder.kind === "person" && props && props.PHOTO_DESK === "on" ? "on" : "off";
}

// holder: who asked (handle_). me is the key's person ("" for the shared or
// check key) and personal whether it is a person's own key, so a phone on
// its own link is that person and offers no choice. Under the check key
// the e-Transfer addresses are left out: it only checks a release.
// pre: LOAD_PROPS_, the tabs and the People rows if handleAs_ read them (issue 16),
// in this order: the properties, REV among them, before anything else, so
// the rev handed back is never newer than the data.
// args: the request's args; only args.ready is read (issue 96: whether the
// person's phone says it is ready for no signal, trusted only as a boolean).
function load_(holder, pre, args) {
  var props = pre && pre.props ? pre.props : loadProps_();
  var rev = revOf_(props.REV);
  // As plannerId_ and deskReady_ (Env.js) read them.
  var plannerLinked = !!props.PLANNER_ID;
  var deskReady = !!props.TICKET_DESK_URL && !!props.TICKET_DESK_KEY;
  var tables = pre && pre.tables ? pre.tables : tablesFor_(LOAD_TABS_, props);
  var rate = getRateInfo_(tables.props);
  var book = stampBook_(tables);
  var data = {
    trip: tripInfo_(tables),
    people: (pre && pre.people ? pre.people : peopleRows_(tables)).map(personFromRow).map(function (p) {
      // The release check's key reads no address and no picture of a person.
      if (holder && holder.kind === "check") {
        p.etransfer = "";
        p.photo = "";
      }
      return p;
    }),
    me: holder && holder.kind === "person" ? holder.name : "",
    personal: !!holder && holder.kind === "person",
    days: tables.rows("Days").filter(function (r) { return cellDate_(r.date) !== ""; }).map(dayFromRow),
    stops: tables.rows("Stops").filter(function (r) { return cellText_(r.id) !== ""; }).map(stopFromRow).map(function (st) {
      // The release check's key reads no booking reference and no name on a booking (as no address).
      if (holder && holder.kind === "check") {
        st.tkRef = "";
        st.tkName = "";
        st.tkHow = "";
        st.tkManage = "";
      }
      return st;
    }),
    stays: tables.rows("Stays").filter(function (r) { return cellText_(r.id) !== ""; }).map(stayFromRow).map(function (sy) {
      // The same for a stay's booking, and for how to get in (issue 136: a door code).
      if (holder && holder.kind === "check") {
        sy.tkRef = "";
        sy.tkName = "";
        sy.entry = "";
      }
      // The connector (Mcp.js) is never given how to get in either.
      if (holder && holder.kind === "claude") delete sy.entry;
      return sy;
    }),
    expenses: tables.rows("Expenses").filter(function (r) { return cellText_(r.id) !== ""; }).map(expenseFromRow).map(function (e) {
      // Issue 135: a title or note is typed by hand and may hold a booking
      // number. The release check's key needs neither (it counts days and stops).
      if (holder && holder.kind === "check") {
        e.title = "";
        e.note = "";
      }
      return e;
    }),
    payments: tables.rows("Settlements").filter(function (r) { return cellText_(r.id) !== ""; }).map(paymentFromRow),
    rateToday: rate.rate,
    rateSource: rate.source,
    // US dollars per Canadian dollar (issue #144), or null: then no US$ is offered.
    usdToday: rate.usd === undefined ? null : rate.usd,
    // The Sheet's address holds its id: only the owner's own link is sent
    // it (issue 101). Friends, the check key, the retired shared key and
    // the connector get "", so it is on no other phone or cache.
    sheetUrl: "",
    plannerLinked: plannerLinked,
    todos: todosShown_(tables).map(function (t) {
      // The same for a Before item's note and booking link (issue 135).
      if (holder && holder.kind === "check") {
        t.note = "";
        t.link = "";
      }
      return t;
    }),
    todosPulledAt: props.TODOS_PULLED_AT || "",
    paymentsPulledAt: props.PAYMENTS_PULLED_AT || "",
    stampDefs: book.defs,
    stamps: book.stamps,
    paymentProblems: plannerProblemsFrom_(props.PAYMENT_PROBLEMS),
    todoProblems: plannerProblemsFrom_(props.TODO_PROBLEMS),
  };
  // The ticket pictures (never their data), once migrate has made the tabs;
  // until then the key is left out and the phones show no tickets.
  // Not those on a removed stop (minor 6) or a removed stay: putting it back brings them back.
  var removed = {};
  data.stops.forEach(function (st) { if (st.deleted) removed[st.id] = true; });
  var removedStays = {};
  data.stays.forEach(function (sy) { if (sy.deleted) removedStays[sy.id] = true; });
  var isOwner = !!holder && holder.kind === "person" && data.people.length > 0 && data.people[0].name === holder.name;
  if (isOwner) data.sheetUrl = sheetUrl_();
  // The Photo Desk's key in the bar (deskShown_): on the trip, so a phone keeps it with the
  // saved trip and has it with no signal. Only a person's own key is given it.
  if (holder && holder.kind === "person") data.trip.photoDesk = deskShown_(holder, props);
  // The optional section (Wrapped.js): only when it is up and open to this link; else no such key.
  var wrapped = wrappedShown_(holder, wrappedView_(holder, pre), props);
  if (wrapped) data.trip.wrapped = wrapped;
  // Live flight status (Flights.js): what the airports last said, for the
  // phones, while FLIGHT_ON is "1". The release check's key and the
  // connector get an empty list. Never a fetch here. The owner, on their own
  // link, alone also gets the day's lookups and the problems.
  var flightsOn = props.FLIGHT_ON === "1";
  data.flights = flightsOn && holder && holder.kind !== "check" && holder.kind !== "claude" ? flightsShown_(props.FLIGHTS_STATE, props.FLIGHTS_MAP, data.stops) : [];
  if (flightsOn && isOwner) data.flightUse = flightUse_(tables.props);
  // Issue 92: the owner's phone may change the friends' links. Nobody else's load has this key.
  if (isOwner && props.LINKS_PHONE !== "off") data.links = true;
  // Papers for the whole trip (issue #94): the live ones, once migrate has made the tab.
  // A removed paper is not sent; its pictures are left out with it.
  // null when the tab is not there.
  var paperRows = tables.rowsOrNull("Papers", ["id", "deleted_at"]);
  if (paperRows !== null) paperRows = paperRows.filter(function (r) { return cellText_(r.id) !== ""; }).map(paperFromRow);
  var removedPapers = {};
  if (paperRows !== null) {
    paperRows.forEach(function (pp) { if (pp.deleted) removedPapers[pp.id] = true; });
    // The release check's key reads no note (a policy or pass number), as no booking ref.
    data.papers = paperRows.filter(function (pp) { return !pp.deleted; }).map(function (pp) {
      if (holder && holder.kind === "check") pp.note = "";
      return pp;
    });
  }
  // Meals (the meal line on each day's ticket), once migrate has made the tab:
  // only on a person's own link (the places show where the group sleeps), never
  // the release check's key, the shared key or the connector.
  var mealRows = tables.rowsOrNull("Meals", ["date", "meal", "name"]);
  if (mealRows !== null && holder && holder.kind === "person") data.meals = mealsFromRows(mealRows);
  // Bags (a flight's allowance and cut-offs): the same rule as the meals.
  var bagRows = tables.rowsOrNull("Bags", ["flight", "who", "cabin_kg"]);
  if (bagRows !== null && holder && holder.kind === "person") data.bags = bagsFromRows(bagRows);
  var tickets = ticketsShown_(tables, removed, removedStays, removedPapers);
  if (tickets !== null) data.tickets = tickets;
  // Tickets from the planner's list (auto-add): only the owner's own phone
  // is told it can look, once the planner, the desk and the planner_id
  // column are there. Everyone else's load has no such key.
  if (tickets !== null && isOwner &&
      plannerLinked && deskReady && tables.hasColumn("Tickets", "planner_id")) data.ticketList = true;
  // Issue 96: a load on a person's own link notes that they have opened MAT
  // (the day, once) and what their phone says about no signal. Never the
  // check key, the shared key or the connector. The trip's first person on
  // their own link is answered the roll call; nobody else has the key.
  // Days are dated where the group is (review I1): Toronto until the trip's
  // first day begins in the trip's zone, the trip-zone day from then on.
  // readyKept (only when the load carried an answer): whether SEEN now holds
  // it, so a phone whose answer was not written (a busy lock) says it again.
  if (holder && holder.kind === "person") {
    var names = data.people.map(function (p) { return p.name; });
    var tz = data.trip.tz || "Asia/Tokyo";
    var start = data.trip.start;
    var day = seenDay(torontoNow_().slice(0, 10), dayIn_(nowIso_(), tz), start);
    var ready = args ? args.ready : undefined;
    // peek (issue 92): a phone looking whose link it was given, before it takes it. Nothing is noted:
    // a friend's link opened on the owner's phone is not that friend opening it. Its next load notes.
    var noted = args && args.peek === true ? { seen: seenFrom(props.SEEN), kept: false } : noteSeen_(holder, day, props.SEEN, ready, names, props.LOAD_READS === "fast");
    if (ready === true || ready === false) data.readyKept = noted.kept;
    if (names.length && names[0] === holder.name) {
      data.roll = rollFrom(noted.seen, names, personKeysFrom(props.PERSON_KEYS), function (at) {
        return seenDay(dayIn_(at, "America/Toronto"), dayIn_(at, tz), start);
      });
    }
  }
  return ok_(data, rev);
}

// A look-only link's load (issue 103), built from nothing by allowlist (it
// never calls load_ and blanks things afterwards). Reads REV and the flight
// properties first (the rev is never newer than the data), then the Trip,
// Days, Stops and Stays tabs only. No lock, no property or row written, no
// URL fetched (no rate, no planner, no desk), no SEEN.
function viewerLoad_(holder) {
  var props = getProps_(["LOAD_READS", "REV", "FLIGHT_ON", "FLIGHTS_STATE", "FLIGHTS_MAP", "WRAPPED", "WRAPPED_LIVE", "WRAPPED_LINKS"]);
  var rev = revOf_(props.REV);
  var tables = tablesFor_(VIEWER_TABS_, props);
  var trip = viewerTrip(tripInfo_(tables));
  var wrapped = wrappedShown_(holder, "viewer", props);
  if (wrapped) trip.wrapped = wrapped;
  var days = tables.rows("Days").filter(function (r) { return cellDate_(r.date) !== ""; }).map(dayFromRow);
  // Only what is on the plan: a removed stop or stay is not sent at all.
  var stops = tables.rows("Stops").filter(function (r) { return cellText_(r.id) !== ""; }).map(stopFromRow).filter(function (st) { return !st.deleted; });
  var stays = tables.rows("Stays").filter(function (r) { return cellText_(r.id) !== ""; }).map(stayFromRow).filter(function (sy) { return !sy.deleted; });
  var none = function () { return { at: "", list: [], more: 0 }; };
  return ok_({
    viewer: true,
    me: "",
    personal: false,
    trip: trip,
    people: [],
    days: days,
    stops: stops.map(viewerStop),
    stays: stays.map(viewerStay),
    expenses: [],
    payments: [],
    todos: [],
    stampDefs: [],
    stamps: [],
    rateToday: null,
    rateSource: "fallback",
    usdToday: null,
    sheetUrl: "",
    plannerLinked: false,
    todosPulledAt: "",
    paymentsPulledAt: "",
    paymentProblems: none(),
    todoProblems: none(),
    // As a friend gets it, from the whole live stops (a flight is found by its tkLater, which viewerStop leaves out).
    flights: props.FLIGHT_ON === "1" ? flightsShown_(props.FLIGHTS_STATE, props.FLIGHTS_MAP, stops) : [],
  }, rev);
}

// SEEN after this person's load (issue 96), written only when it changed,
// under the lock, laid over SEEN read again inside it (two phones loading at
// once keep each other's entry). Never a rev bump, never a Log or History
// row, nothing logged. A busy lock or a failed write leaves it for the next
// load; the load answers as normal either way. day: "YYYY-MM-DD" (seenDay).
// fast (the switch LOAD_READS): it waits at most half a second for the lock
// and flushes nothing (no cell is written).
// -> { seen: SEEN as it now stands (or would), kept: whether it is stored }
function noteSeen_(holder, day, raw, ready, names, fast) {
  var name = holder.name;
  var next = seenAfter(seenFrom(raw), name, day, ready, names);
  if (!next.changed) return { seen: next.seen, kept: true };
  try {
    var wrote = withLock_(function () {
      var now = getProps_(["SEEN", PERSON_KEYS_PROP_]);
      // The link it came on was changed meanwhile (issue 92): it says nothing about the new one.
      var keysNow = personKeysFrom(now[PERSON_KEYS_PROP_]);
      if (holder.mark !== undefined && markOf_(keysNow, name) !== holder.mark) return { ok: false };
      var fresh = seenAfter(seenFrom(now.SEEN), name, day, ready, names);
      if (fresh.changed) setProp_("SEEN", JSON.stringify(fresh.seen));
      return { ok: true, seen: fresh.seen };
    }, fast ? READ_LOCK_MS_ : undefined, fast === true);
    return wrote && wrote.ok === true ? { seen: wrote.seen, kept: true } : { seen: next.seen, kept: false };
  } catch (e) {
    return { seen: next.seen, kept: false };
  }
}

// The last planner pull's problems as stored in a Script Property
// (PAYMENT_PROBLEMS for payments, TODO_PROBLEMS for Book Now), or the empty
// shape when there are none yet or the property is not what we wrote.
// raw: the property's text (null when it is not there; load reads it).
function plannerProblemsFrom_(raw) {
  var none = { at: "", list: [], more: 0 };
  var v;
  try {
    v = JSON.parse(raw || "");
  } catch (e) {
    return none;
  }
  if (!v || typeof v !== "object" || typeof v.at !== "string" || !Array.isArray(v.list) || typeof v.more !== "number") return none;
  var list = [];
  for (var i = 0; i < v.list.length; i++) {
    var p = v.list[i];
    if (!p || typeof p !== "object" || typeof p.id !== "string" || typeof p.message !== "string" || typeof p.what !== "string") return none;
    if (p.row !== null && typeof p.row !== "number") return none;
    list.push({ id: p.id, message: p.message, row: p.row, what: p.what });
  }
  return { at: v.at, list: list, more: v.more };
}

// holder: who asked. Under the release check's key each line's words are
// left out (issue 135: a sentence names an expense's or stop's typed title).
function history_(args, holder) {
  var ref = args.ref;
  if (ref !== undefined && ref !== null && typeof ref !== "string") return err_("bad_input", MSG_.badHistory);
  var before = args.before === undefined || args.before === null ? null : Number(args.before);
  if (before !== null && !isFinite(before)) return err_("bad_input", MSG_.badHistory);
  var limit = Number(args.limit);
  if (args.limit === undefined || args.limit === null || args.limit === "" || !isFinite(limit)) limit = 200;
  limit = Math.max(1, Math.min(500, Math.floor(limit)));

  var rev = rev_();
  var all = logRows_().map(logShape_);
  var picked = all
    .filter(function (e) { return (ref === undefined || ref === null || e.ref === ref) && (before === null || e.id < before); })
    .sort(function (a, b) { return b.id - a.id; });
  // A paper's line (issue #94) is offered for undo only to a phone that knows
  // papers (args.papers): an older one could not show the answer.
  var papersOk = args.papers === true;
  var entries = picked.slice(0, limit).map(function (e) {
    e.canUndo = canUndo(e, all) && (e.kind !== "paper" || papersOk);
    if (holder && holder.kind === "check") e.summary = "";
    return e;
  });
  return ok_({ entries: entries, more: picked.length > limit }, rev);
}

// ---- expenses ----

function addExpense_(args, ctx) {
  var v = validateExpense(args.expense, ctx.names);
  if (!v.ok) return err_("bad_input", v.message);
  var id = v.value.id;
  var existing = findRow_("Expenses", id);
  if (existing) return ok_({ expense: expenseFromRow(existing), logId: firstLogId_("expense", id, "add") }, rev_());

  var e = v.value;
  e.rate = ctx.rate;
  e.addedBy = ctx.actor;
  var row = expenseToRow(e);
  row.added_at = nowIso_();
  // A line a planner pull adds is tied to its payment (R40). Only the pull's
  // own ctx carries it; nothing a phone sends can.
  if (ctx.plannerId) row.planner_id = ctx.plannerId;
  appendObj_("Expenses", row);
  var saved = expenseFromRow(findRow_("Expenses", id));
  var log = appendLog_(ctx, "add", "expense", id, summarize("add", "expense", null, saved), null, saved);
  return ok_({ expense: saved, logId: log.id }, bumpRev_());
}

function updateExpense_(args, ctx) {
  var id = idArg_(args);
  if (!id) return err_("bad_input", MSG_.badId);
  var patch = args.patch;
  if (!isObj_(patch)) return err_("bad_input", MSG_.badPatch);
  var keys = Object.keys(patch);
  for (var i = 0; i < keys.length; i++) {
    if (EXPENSE_PATCH_KEYS_.indexOf(keys[i]) === -1) return err_("bad_input", MSG_.patchKey);
  }
  return editExpense_(id, patch, ctx, false);
}

// The edit itself, for updateExpense and the planner pull. The app's own
// edits write every editable column; onlyChanged (the pull) writes only the
// columns that change, so a hand-typed cell the change leaves alone stays.
function editExpense_(id, patch, ctx, onlyChanged) {
  var row = findRow_("Expenses", id);
  if (!row) return err_("not_found", MSG_.noExpense);
  var cur = expenseFromRow(row);
  if (cur.deleted) return err_("bad_input", MSG_.editDeleted);

  // Validate the whole line as it would be, not the patch alone.
  var merged = editableOf_(cur);
  Object.keys(patch).forEach(function (k) { merged[k] = patch[k]; });
  merged.id = id;
  var v = validateExpense(merged, ctx.names);
  if (!v.ok) return err_("bad_input", v.message);

  var cols = expenseToRow(editableOf_(v.value));
  var was = expenseToRow(editableOf_(cur));
  // A line saved with no rate (a hand-typed yen row, #119) takes today's rate
  // when a person saves it in the app, and from then on counts in dollars (a
  // yen line) or shows its yen (one changed to dollars, as an add gives every
  // line a rate). A planner pull leaves the rate as it is. Undo takes it off again.
  if (!onlyChanged && !(Number(cur.rate) > 0) && Number(ctx.rate) > 0) cols.rate = ctx.rate;
  if (same_(cols, was)) return ok_({ expense: cur, logId: null }, rev_());
  if (onlyChanged) Object.keys(was).forEach(function (k) { if (same_(cols[k], was[k])) delete cols[k]; });
  var saved = expenseFromRow(updateById_("Expenses", id, cols));
  var log = appendLog_(ctx, "edit", "expense", id, summarize("edit", "expense", cur, saved), cur, saved);
  return ok_({ expense: saved, logId: log.id }, bumpRev_());
}

function setExpenseDeleted_(args, ctx, deleted) {
  var id = idArg_(args);
  if (!id) return err_("bad_input", MSG_.badId);
  var row = findRow_("Expenses", id);
  if (!row) return err_("not_found", MSG_.noExpense);
  var cur = expenseFromRow(row);
  if (cur.deleted === deleted) return ok_({ expense: cur, logId: null }, rev_());
  var saved = expenseFromRow(updateById_("Expenses", id, { deleted_at: deleted ? nowIso_() : "" }));
  var action = deleted ? "delete" : "restore";
  var log = appendLog_(ctx, action, "expense", id, summarize(action, "expense", cur, saved), cur, saved);
  return ok_({ expense: saved, logId: log.id }, bumpRev_());
}

// ---- payments from the planner sheet (R39, R40) ----
// A pull reads the planner (never writes it), then, under the lock and
// against the Sheet as it is then, brings the planner's fields of each line
// tied to an included payment up to date and adds the payments with no line,
// through editExpense_ and addExpense_: validated, logged (via "planner") and
// undoable like any other change. At most PLANNER_MAX_WRITES_ of those per
// pull, changes first. A line is tied to its payment by its planner_id cell,
// which only a pull writes; a line rung up by hand whose note starts with a
// payment id in the planner is tied the first time (no Log row, no rev). A
// line deleted in the app stays deleted; nothing is deleted by a pull. The
// planner's id is never in a reply, and neither is a planner cell that is not
// part of a payment the app can use.

// A phone's own pull ({ auto: true }) within this long of the last pull reads
// nothing; Fetch and the connector always read the planner.
var PAYMENT_AUTO_GAP_MS_ = 10 * 60 * 1000;

function syncPayments_(args, ctx) {
  if (args.auto !== undefined && typeof args.auto !== "boolean") return err_("bad_input", MSG_.badRequest);
  if (!plannerId_()) return err_("no_planner", MSG_.noPlanner);
  var started = nowIso_();
  if (args.auto === true) {
    var since = Date.parse(started) - Date.parse(getProp_("PAYMENTS_PULLED_AT") || "");
    if (since >= 0 && since < PAYMENT_AUTO_GAP_MS_) {
      return ok_({ added: 0, changed: 0, same: 0, removed: 0, notCounted: [], problems: [], more: false, capped: false, skipped: true }, rev_());
    }
  }
  if (!hasColumn_("Expenses", "planner_id")) return err_("needs_migrate", MSG_.needsMigrate);
  var rows;
  try {
    rows = plannerRows_();
  } catch (e) {
    return err_("planner_unreadable", MSG_.plannerUnreadable);
  }
  var read = paymentsFromRows(rows);
  if (read.missing) return err_("planner_columns", read.missing);
  var pull = { actor: ctx.actor, via: "planner", names: ctx.names };
  // As for addExpense: fetching the day's rate can take a few seconds.
  if (read.payments.some(function (p) { return p.include; })) pull.rate = getRate_();
  return withLock_(function () {
    // A pull that read the planner later has already landed: this read is the
    // older one and must not put old values back.
    var landed = Date.parse(getProp_("PAYMENTS_READ_AT") || "");
    if (isFinite(landed) && landed > Date.parse(started)) return ok_({ added: 0, changed: 0, same: 0, removed: 0, notCounted: [], problems: [], more: false, capped: false, skipped: true }, rev_());
    var done = pullPayments_(read, pull);
    if (done && done.ok) {
      setProp_("PAYMENTS_READ_AT", started);
      setProp_("PAYMENT_PROBLEMS", JSON.stringify(plannerProblemsToStore_(started, done.data.problems)));
      // A pull cut short (more to bring in) is not done: the next one carries on at once.
      if (!done.data.more) setProp_("PAYMENTS_PULLED_AT", started);
    }
    return done;
  });
}

// The problems of a pull (payments or Book Now) as kept for load: at most 20,
// a message cut to 160, and how many more there were.
function plannerProblemsToStore_(at, problems) {
  var list = problems.slice(0, 20).map(function (p) {
    return { id: p.id, message: plannerCut_(p.message, 160), row: p.row, what: p.what };
  });
  return { at: at, list: list, more: Math.max(0, problems.length - 20) };
}

function pullPayments_(read, ctx) {
  var dayDates = moneyDates_();
  var inPlanner = {};
  read.payments.forEach(function (p) { inPlanner[p.id] = true; });
  // The Expenses tab, read once: each line with the payment it is tied to.
  var lines = readTable_("Expenses")
    .filter(function (r) { return cellText_(r.id) !== ""; })
    .map(function (r) { return { e: expenseFromRow(r), pid: cellText_(r.planner_id) }; });
  lines.forEach(function (l) {
    if (l.pid !== "") return;
    var pid = paymentIdOf(l.e.note);
    if (pid === null || !inPlanner[pid]) return;
    updateById_("Expenses", l.e.id, { planner_id: pid });
    l.pid = pid;
  });

  var out = { added: 0, changed: 0, same: 0, removed: 0, notCounted: [], problems: read.problems.slice(), more: false, capped: read.capped };
  // A tie to a payment the planner no longer lists (renamed or removed there).
  // Not said when the planner was cut at 300: the rest were not read.
  if (!read.capped) {
    lines.forEach(function (l) {
      if (l.pid !== "" && !l.e.deleted && !inPlanner[l.pid]) out.problems.push({ id: l.pid, message: MSG_.notInPlanner, row: null, what: plannerWhat_(l.e.title) });
    });
  }
  var edits = [];
  var adds = [];
  read.payments.forEach(function (p) {
    var tied = lines.filter(function (l) { return l.pid === p.id; });
    var live = tied.filter(function (l) { return !l.e.deleted; });
    if (!p.include) {
      if (live.length) out.notCounted.push(p.id);
      return;
    }
    var x = expenseFromPayment(p, ctx.names, dayDates);
    if (!x.ok) {
      out.problems.push({ id: p.id, message: x.message, row: p.row, what: plannerWhat_(p.description) });
      return;
    }
    if (live.length > 1) {
      out.problems.push({ id: p.id, message: MSG_.twoLines, row: p.row, what: plannerWhat_(p.description) });
      return;
    }
    if (live.length === 1) {
      var patch = plannerPatch_(live[0].e, x.value);
      if (Object.keys(patch).length === 0) out.same++;
      else edits.push({ id: p.id, row: p.row, what: plannerWhat_(p.description), line: live[0].e.id, patch: patch, who: x.value.paidBy });
      return;
    }
    if (tied.length) {
      out.removed++;
      return;
    }
    var e = x.value;
    e.id = newId_();
    adds.push({ id: p.id, row: p.row, what: plannerWhat_(p.description), expense: e });
  });

  var writes = 0;
  var tried = function (job, r, counted) {
    if (!r.ok) out.problems.push({ id: job.id, message: r.message, row: job.row, what: job.what });
    else if (r.data.logId === null) out.same++;
    else {
      out[counted]++;
      writes++;
    }
  };
  edits.forEach(function (job) {
    if (writes === PLANNER_MAX_WRITES_) {
      out.more = true;
      return;
    }
    // Credited to who paid, not to whichever phone happened to ask.
    var asPayer = { actor: job.who, via: ctx.via, names: ctx.names, rate: ctx.rate };
    tried(job, editExpense_(job.line, job.patch, asPayer, true), "changed");
  });
  adds.forEach(function (job) {
    if (writes === PLANNER_MAX_WRITES_) {
      out.more = true;
      return;
    }
    var withTie = { actor: job.expense.paidBy, via: ctx.via, names: ctx.names, rate: ctx.rate, plannerId: job.id };
    tried(job, addExpense_({ expense: job.expense }, withTie), "added");
  });
  return ok_(out, rev_());
}

// The fields the planner owns that differ: title, amount, currency, payer,
// note, and the split (the same people in any order is the same split). The
// planner's payments are equal splits: a line set to shares or exact amounts
// in the app is put back to equal.
function plannerPatch_(cur, v) {
  var patch = {};
  ["title", "amount", "currency", "paidBy", "note"].forEach(function (k) { if (cur[k] !== v[k]) patch[k] = v[k]; });
  if (!same_(cur.split.slice().sort(), v.split.slice().sort()) || cur.splitMode !== "equal") {
    patch.split = v.split;
    patch.splitMode = "equal";
  }
  return patch;
}

// ---- payments ----

function addPayment_(args, ctx) {
  var v = validatePayment(args.payment, ctx.names);
  if (!v.ok) return err_("bad_input", v.message);
  // A payment in yen (#100) needs the jpy and rate columns migrate adds; one
  // in dollars works on an older Sheet as before.
  if (v.value.jpy !== undefined && (!hasColumn_("Settlements", "jpy") || !hasColumn_("Settlements", "rate"))) return err_("needs_migrate", MSG_.needsMigrate);
  var id = v.value.id;
  var existing = findRow_("Settlements", id);
  if (existing) return ok_({ payment: paymentFromRow(existing), logId: firstLogId_("payment", id, "stamp") }, rev_());

  var p = v.value;
  // Never more than is owed now (#164), by the trip's own sums.
  var refused = overpaid_(p, ctx.names);
  if (refused) return refused;
  p.stampedBy = ctx.actor;
  var row = paymentToRow(p);
  row.stamped_at = nowIso_();
  appendObj_("Settlements", row);
  var saved = paymentFromRow(findRow_("Settlements", id));
  var log = appendLog_(ctx, "stamp", "payment", id, summarize("stamp", "payment", null, saved), null, saved);
  return ok_({ payment: saved, logId: log.id }, bumpRev_());
}

// A payment that would pay more than is owed now (#164), by the sums the
// load's lines give (Money.js, over Pure.js moneyLines): refused, nothing
// written, rev unmoved. More than the plan every phone draws leaves room for
// (Pure.js payRoom, by the trip's Simplify setting), by more than C$1.00. A stamp between the same two people in the
// last 24 hours is the likely reason: the refusal says who stamped it and when.
// Returns the refusal's envelope, or null when it may be saved.
function overpaid_(p, names) {
  var lines = moneyLines({
    expenses: readTable_("Expenses").filter(function (r) { return cellText_(r.id) !== ""; }).map(expenseFromRow),
    payments: readTable_("Settlements").filter(function (r) { return cellText_(r.id) !== ""; }).map(paymentFromRow),
  }, names);
  var bal = balances(names, lines.expenses, lines.payments);
  var pair = 0;
  direct(names, lines.expenses, lines.payments).forEach(function (t) { if (t.from === p.from && t.to === p.to) pair = t.cents; });
  var room = payRoom(bal, pair, p.from, p.to, tripSimplify(peopleRows_().map(personFromRow)));
  if (!overpays(p.cad, room)) return null;
  var r = overpayRefusal(p, recentStamp(lines.payments, p.from, p.to, Date.parse(nowIso_())), room);
  var env = err_("overpaid", r.message);
  env.detail = r.detail;
  return env;
}

// A removed stamp put back (#177, fix rounds 1 and 2): refused only when its
// payer has a live payment that was not live at this stamp's removal, stamped
// or put back since (Pure.js paidSince, by the Log), and the put-back would
// then pay more than is owed now (overpaid_, the new stamp's check and
// words). p: { id, from, to, cad } as it would be written; removedAt: the
// row's removed_at cell. Returns the refusal's envelope, or null.
function putBackRefused_(p, removedAt, names) {
  var payments = readTable_("Settlements").filter(function (r) { return cellText_(r.id) !== ""; }).map(paymentFromRow);
  var log = logRows_().filter(function (r) { return cellText_(r.kind) === "payment"; }).map(parseLogRow);
  if (!paidSince(payments, p.from, cellStamp_(removedAt), p.id, log)) return null;
  return overpaid_(p, names);
}

function setPaymentRemoved_(args, ctx, removed) {
  var id = idArg_(args);
  if (!id) return err_("bad_input", MSG_.badId);
  var row = findRow_("Settlements", id);
  if (!row) return err_("not_found", MSG_.noPayment);
  var cur = paymentFromRow(row);
  if (cur.removed === removed) return ok_({ payment: cur, logId: null }, rev_());
  // A removed stamp put back is a payment again (#177): when its payer has stamped since the removal it
  // may pay twice, so it is judged as a new stamp (#164); else it only reverses the removal (fix round 1).
  if (!removed) {
    var refused = putBackRefused_(cur, row.removed_at, ctx.names);
    if (refused) return refused;
  }
  var saved = paymentFromRow(updateById_("Settlements", id, { removed_at: removed ? nowIso_() : "" }));
  var action = removed ? "unstamp" : "restamp";
  var log = appendLog_(ctx, action, "payment", id, summarize(action, "payment", cur, saved), cur, saved);
  return ok_({ payment: saved, logId: log.id }, bumpRev_());
}

// ---- people ----

function setPerson_(args, ctx) {
  if (typeof args.name !== "string") return err_("bad_input", MSG_.badRequest);
  var v = validatePersonPatch(args.patch);
  if (!v.ok) return err_("bad_input", v.message);
  // A picture is only ever set by its owner (Task 16), and needs its column.
  if ("photo" in v.value) {
    if (args.name !== ctx.actor) return err_("bad_input", MSG_.notYourPicture);
    if (!hasColumn_("People", "photo")) return err_("needs_migrate", MSG_.needsMigrate);
  }
  // Security (2026-11-18): on a person's own key, only their own row; on the
  // shared key, no e-Transfer address changes at all (open your own link).
  if (ctx.holder === "person" && args.name !== ctx.actor) return err_("bad_input", MSG_.notYours);
  var row = null;
  peopleRows_().forEach(function (r) { if (!row && cellText_(r.name) === args.name) row = r; });
  if (!row) return err_("not_found", MSG_.noPerson);
  // Simplify is the trip's one setting, the owner's row (#165): from anyone
  // else, or on anyone else's row, it is refused and nothing is written.
  // Other people's old values stay in the Sheet, unread.
  if ("simplify" in v.value) {
    var owner = ctx.names[0];
    // On the owner's own key only, as every owner-only action (review M5): the shared key's actor is the phone's word.
    if (ctx.holder !== "person" || ctx.actor !== owner || args.name !== owner) return err_("bad_input", MSG_.simplifyOwnerOnly);
  }
  var cur = personFromRow(row);
  if (ctx.holder !== "person" && "etransfer" in v.value && v.value.etransfer !== cur.etransfer) return err_("bad_input", MSG_.ownLink);
  var changed = Object.keys(v.value).some(function (k) { return cur[k] !== v.value[k]; });
  if (!changed) return ok_({ person: cur }, rev_());
  var saved = personFromRow(updateWhere_("People", "name", args.name, v.value));
  // A new e-Transfer address is where money gets sent: it goes in the Log.
  // The address itself is only in the snapshots (the Sheet), never the sentence.
  // A Simplify flip alone is a reading preference and is not logged.
  if (saved.etransfer !== cur.etransfer) {
    var was = { name: cur.name, etransfer: cur.etransfer };
    var now = { name: saved.name, etransfer: saved.etransfer };
    appendLog_(ctx, "edit", "person", saved.name, summarize("edit", "person", was, now), was, now);
  }
  // A picture change is its own entry, kind "picture", so it can be undone
  // without making an e-Transfer change undoable. Its snapshots hold the
  // picture so undo can put it back; History never sends them to the phones.
  if (saved.photo !== cur.photo) {
    var hadPic = { name: cur.name, photo: cur.photo };
    var hasPic = { name: saved.name, photo: saved.photo };
    appendLog_(ctx, "edit", "picture", saved.name, summarize("edit", "picture", hadPic, hasPic), hadPic, hasPic);
  }
  return ok_({ person: saved }, bumpRev_());
}

// Undoing a picture change puts back the picture that was there (or none),
// only when it passes the same check as a new one (validatePersonPatch).
// Only its owner may: nobody changes another person's picture (Task 16).
// Answers like any undo, with the person as the item.
function undoPicture_(entry, rows, ctx) {
  if (entry.ref !== ctx.actor) return err_("bad_input", MSG_.notYourPicture);
  if (entry.undoneBy !== null) return err_("stale", MSG_.undone);
  if (!canUndo(entry, rows.map(logShape_))) return err_("stale", MSG_.newer);
  if (!entry.before || !entry.after) return err_("stale", MSG_.cantUndo);
  var row = null;
  peopleRows_().forEach(function (r) { if (!row && cellText_(r.name) === entry.ref) row = r; });
  if (!row) return err_("not_found", MSG_.noPerson);
  if (!hasColumn_("People", "photo")) return err_("needs_migrate", MSG_.needsMigrate);
  var cur = personFromRow(row);
  var target = undoTarget(entry);
  // What is put back is checked like a new picture: a Log cell changed by
  // hand can never put anything else into the People tab.
  var photo = target.photo === undefined || target.photo === null ? "" : target.photo;
  if (!validatePersonPatch({ photo: photo }).ok) return err_("stale", MSG_.cantUndo); // "" (none) passes
  var saved = personFromRow(updateWhere_("People", "name", entry.ref, { photo: photo }));
  var log = appendLog_(ctx, "undo", "picture", entry.ref, "undid: " + entry.summary, { name: cur.name, photo: cur.photo }, { name: saved.name, photo: saved.photo }, entry.id);
  updateById_("Log", entry.id, { undone_by: log.id });
  var rev = bumpRev_();
  var shown = logShape_(log);
  shown.canUndo = true;
  return ok_({ entry: shown, logId: log.id, person: saved }, rev);
}

// ---- the trip plan: stops, stays, day headers ----

// The row whose key cell (an id, or a day's date) is ref. Dates go through
// cellDate_ in case Sheets hands a date cell back as a Date.
function findPlanRow_(plan, ref, rows) {
  rows = rows || readTable_(plan.tab);
  for (var i = 0; i < rows.length; i++) if (cellDate_(rows[i][plan.key]) === ref) return rows[i];
  return null;
}

// The fields of an item a person can change, as a fresh object.
function planFields_(plan, item) {
  var out = {};
  plan.fields.forEach(function (f) { out[f] = item[f]; });
  return out;
}

// The columns of next that differ from cur, both cleaned items. Only these
// are written: a column the change leaves alone keeps whatever the Sheet
// holds, even a hand-typed value the reader cleans away (9:30, a bare link).
function changedCols_(plan, cur, next) {
  var was = plan.toRow(planFields_(plan, cur));
  var now = plan.toRow(planFields_(plan, next));
  var out = {};
  Object.keys(now).forEach(function (k) { if (!same_(now[k], was[k])) out[k] = now[k]; });
  return out;
}

function writePlan_(plan, ref, patch) {
  return plan.fromRow(updateWhere_(plan.tab, plan.key, ref, patch));
}

function tripDates_() {
  return readTable_("Days").map(function (r) { return cellDate_(r.date); }).filter(function (d) { return d !== ""; });
}

// The days money can be on: every trip day except the evening before the
// first (Days.kind "eve"), so a payment or expense dated on the eve is "pre",
// as the register shows it. A stop may still be dated on the eve (tripDates_).
function moneyDates_() {
  return readTable_("Days").filter(function (r) { return dayFromRow(r).kind !== "eve"; })
    .map(function (r) { return cellDate_(r.date); }).filter(function (d) { return d !== ""; });
}

// Appends a new stop or stay, or returns the one already there with the id
// of the Log row that added it (a repeated add).
function addPlanItem_(kind, value, ctx) {
  var plan = planKind_(kind);
  var id = value.id;
  var existing = findPlanRow_(plan, id);
  if (existing) return ok_(planReply_(kind, plan.fromRow(existing), firstLogId_(kind, id, "add")), rev_());
  var row = plan.toRow(value);
  row.deleted_at = "";
  appendObj_(plan.tab, row);
  var saved = plan.fromRow(findPlanRow_(plan, id));
  var log = appendLog_(ctx, "add", kind, id, summarize("add", kind, null, saved), null, saved);
  return ok_(planReply_(kind, saved, log.id), bumpRev_());
}

// Writes an edit of an existing item (cur) to the values in next, unless
// nothing changes. ref is the item's key (its id, or a day's date).
function editPlanItem_(kind, ref, cur, next, ctx) {
  var plan = planKind_(kind);
  var cols = changedCols_(plan, cur, next);
  if (Object.keys(cols).length === 0) return ok_(planReply_(kind, cur, null), rev_());
  var saved = writePlan_(plan, ref, cols);
  var log = appendLog_(ctx, "edit", kind, ref, summarize("edit", kind, cur, saved), cur, saved);
  return ok_(planReply_(kind, saved, log.id), bumpRev_());
}

function planReply_(kind, item, logId) {
  var data = { logId: logId };
  data[kind] = item;
  return data;
}

// Coordinates come only from the app (a pasted Maps link) or locate: the
// connector reads them but cannot set them.
function claudeCoords_(input, ctx) {
  return ctx.via === "claude" && isObj_(input) && (input.lat !== undefined || input.lng !== undefined);
}

function addStop_(args, ctx) {
  if (claudeCoords_(args.stop, ctx)) return err_("bad_input", MSG_.stopPatchKey);
  var v = validateStop(args.stop, tripDates_());
  if (!v.ok) return err_("bad_input", v.message);
  if (factsNeedMigrate_(v.value)) return err_("needs_migrate", MSG_.needsMigrate);
  if (driverNeedsMigrate_(v.value)) return err_("needs_migrate", MSG_.needsMigrate);
  if (laterNeedsMigrate_(v.value)) return err_("needs_migrate", MSG_.needsMigrate);
  return addPlanItem_("stop", v.value, ctx);
}

// Take from the planner (#157) sends was { date, time, title } with an edit or
// a removal: checked here, under the trip lock, so a stop changed from another
// phone after this one looked is refused, not overwritten.
var STOP_CHANGED_MSG_ = "This stop changed since the check. Check again.";

function deleteStop_(args, ctx) {
  if (args.was !== undefined) {
    var id = idArg_(args);
    if (!id) return err_("bad_input", MSG_.badId);
    var row = findPlanRow_(planKind_("stop"), id);
    if (!row) return err_("not_found", planKind_("stop").missing);
    var cur = planKind_("stop").fromRow(row);
    if (!cur.deleted) {
      var was = stopWasOk(args.was, cur, null);
      if (was === null) return err_("bad_input", MSG_.badRequest);
      if (!was) return err_("stale", STOP_CHANGED_MSG_);
    }
  }
  return setPlanDeleted_("stop", args, ctx, true);
}

function updateStop_(args, ctx) {
  var plan = planKind_("stop");
  var id = idArg_(args);
  if (!id) return err_("bad_input", MSG_.badId);
  var patch = args.patch;
  if (!isObj_(patch)) return err_("bad_input", MSG_.badPatch);
  if (claudeCoords_(patch, ctx)) return err_("bad_input", MSG_.stopPatchKey);
  var keys = Object.keys(patch);
  for (var i = 0; i < keys.length; i++) {
    if (plan.fields.indexOf(keys[i]) === -1) return err_("bad_input", MSG_.stopPatchKey);
  }
  var row = findPlanRow_(plan, id);
  if (!row) return err_("not_found", plan.missing);
  var cur = plan.fromRow(row);
  if (cur.deleted) return err_("bad_input", MSG_.editDeleted);
  var was = stopWasOk(args.was, cur, patch);
  if (was === null) return err_("bad_input", MSG_.badRequest);
  if (!was) return err_("stale", STOP_CHANGED_MSG_);

  // Validate the whole stop as it would be, not the patch alone.
  var merged = planFields_(plan, cur);
  keys.forEach(function (k) {
    // A list review may have been open while another phone edited this fact.
    if (args.fillTicketFacts === true && TICKET_FACTS_.indexOf(k) !== -1 && cur[k]) return;
    merged[k] = patch[k];
  });
  merged.id = id;
  var v = validateStop(merged, tripDates_());
  if (!v.ok) return err_("bad_input", v.message);
  if (factsNeedMigrate_(v.value)) return err_("needs_migrate", MSG_.needsMigrate);
  if (driverNeedsMigrate_(v.value)) return err_("needs_migrate", MSG_.needsMigrate);
  if (laterNeedsMigrate_(v.value)) return err_("needs_migrate", MSG_.needsMigrate);
  // A new place: the old coordinates were for the old one (unless new ones came with it).
  if (v.value.place !== cur.place && patch.lat === undefined && patch.lng === undefined) {
    v.value.lat = "";
    v.value.lng = "";
  }
  return editPlanItem_("stop", id, cur, v.value, ctx);
}

// ---- where things are: locate ----
// For each stop, stay and day with no coordinates, asks Apps Script's own
// geocoder (Env.js geocode_, region jp). Each row has its forms of question:
// a stop its place with its day's city, then its title with its day's city
// (and when the day has coordinates, an answer more than LOCATE_NEAR_M from
// them counts as not found: a common name in another city); a stay its Japanese
// address, then its name with its place; a day its city. A stop whose place
// is a Maps link with a position is read without asking.
// Fair to every row: a row costs at most one lookup a call; rows never tried
// go first, rows tried before go last (the longest ago first), each trying
// its next form. Which rows found nothing, and how often, is kept in one
// Script Property, LOCATE_TRIED ({ "stop:<id>": { d: day, n: tries } }),
// pruned to rows still without coordinates. At most LOCATE_MAX_ lookups a
// call (the same question twice in a call is asked once). No History line;
// rev moves when something was found, so phones fetch it.
// -> { found, missing, more } (more: rows never tried remain).

var LOCATE_MAX_ = 40;
var LOCATE_KEY_ = "LOCATE_TRIED";
var LOCATE_NEAR_M_ = 30000;

function locate_() {
  var tabs = ["Stops", "Stays", "Days"];
  for (var t = 0; t < tabs.length; t++) {
    if (!hasColumn_(tabs[t], "lat") || !hasColumn_(tabs[t], "lng")) return err_("needs_migrate", MSG_.needsMigrate);
  }
  var tried = {};
  try {
    var kept = JSON.parse(getProp_(LOCATE_KEY_) || "{}");
    if (kept && typeof kept === "object" && !Array.isArray(kept)) tried = kept;
  } catch (e) {
    tried = {};
  }
  var placeText = function (v) { var s = cellText_(v).trim(); return safeUrl(s) ? "" : s; };
  var clean = function (list) {
    var out = [];
    list.forEach(function (q) {
      q = String(q || "").replace(/\s+/g, " ").trim();
      if (q !== "" && out.indexOf(q) === -1) out.push(q);
    });
    return out;
  };
  // Every row still without coordinates: { key, tab, col, ref, queries, pin }.
  var rows = [];
  var days = readTable_("Days");
  var cityOf = {};
  var dayAt = {}; // a day's coordinates, as known so far
  days.forEach(function (r) {
    cityOf[cellDate_(r.date)] = cellText_(r.city).trim();
    if (coordsOf_(r).lat !== "") dayAt[cellDate_(r.date)] = coordsOf_(r);
  });
  days.forEach(function (r) {
    var date = cellDate_(r.date);
    if (date === "" || coordsOf_(r).lat !== "") return;
    rows.push({ key: "day:" + date, tab: "Days", col: "date", ref: date, day: date, queries: clean([cityOf[date]]) });
  });
  readTable_("Stays").forEach(function (r) {
    var id = cellText_(r.id);
    if (id === "" || cellSet_(r.deleted_at) || coordsOf_(r).lat !== "") return;
    rows.push({ key: "stay:" + id, tab: "Stays", col: "id", ref: id, queries: clean([r.address_jp, cellText_(r.name) + " " + placeText(r.place)]) });
  });
  readTable_("Stops").forEach(function (r) {
    var id = cellText_(r.id);
    if (id === "" || cellSet_(r.deleted_at) || coordsOf_(r).lat !== "") return;
    var city = cityOf[cellDate_(r.date)] || "";
    var place = placeText(r.place);
    rows.push({
      key: "stop:" + id, tab: "Stops", col: "id", ref: id, pin: pointFromLink(cellText_(r.place)), on: cellDate_(r.date),
      queries: clean([place ? place + " " + city : "", cellText_(r.title).trim() + " " + city]),
    });
  });
  // Keep only rows still waiting; untried first (in sheet order), then the longest ago.
  var still = {};
  rows.forEach(function (row) { if (tried[row.key]) still[row.key] = tried[row.key]; });
  tried = still;
  var order = rows.map(function (row, i) { return { row: row, i: i, t: tried[row.key] || null }; });
  order.sort(function (x, y) {
    if (!x.t !== !y.t) return x.t ? 1 : -1;
    if (x.t && y.t && x.t.d !== y.t.d) return x.t.d < y.t.d ? -1 : 1;
    return x.i - y.i;
  });
  var left = LOCATE_MAX_;
  var asked = {};
  var found = 0;
  var missing = 0;
  var more = false;
  var day = today_();
  order.forEach(function (o) {
    var row = o.row;
    var p = row.pin || null;
    if (!p) {
      if (!row.queries.length) return;
      var n = o.t ? Number(o.t.n) || 0 : 0;
      var q = row.queries[n % row.queries.length];
      if (!Object.prototype.hasOwnProperty.call(asked, q)) {
        if (left <= 0) {
          if (!o.t) more = true;
          return;
        }
        left--;
        var got = null;
        try {
          got = geocode_(q, "jp");
        } catch (e) {
          got = null;
        }
        asked[q] = got ? coordsOf_(got) : null;
        if (asked[q] && asked[q].lat === "") asked[q] = null;
      }
      p = asked[q];
      // A stop's answer far from its day's place is another place of that name.
      if (p && row.on && dayAt[row.on] && !(metresBetween_(p, dayAt[row.on]) <= LOCATE_NEAR_M_)) p = null;
    }
    if (!p) {
      missing++;
      tried[row.key] = { d: day, n: (o.t ? Number(o.t.n) || 0 : 0) + 1 };
      return;
    }
    updateWhere_(row.tab, row.col, row.ref, { lat: p.lat, lng: p.lng });
    if (row.day) dayAt[row.day] = p;
    delete tried[row.key];
    found++;
  });
  setProp_(LOCATE_KEY_, JSON.stringify(tried));
  return ok_({ found: found, missing: missing, more: more }, found > 0 ? bumpRev_() : rev_());
}

// A new id adds the stay; a known one edits it. With merge: true (the Claude
// connector) the stay must already be there, and the fields given are laid
// over the row as it is now, under the lock, so a field left out keeps
// whatever another phone just saved. The merged stay is validated whole.
function saveStay_(args, ctx) {
  var plan = planKind_("stay");
  if (args.merge !== undefined && typeof args.merge !== "boolean") return err_("bad_input", MSG_.badRequest);
  var input = args.stay;
  // The row as it is now, for an edit: its address for forms and phone pass
  // unchecked when the save leaves them as they are (fix round 1, I1).
  var now = isObj_(input) && typeof input.id === "string" && input.id !== "" ? findPlanRow_(plan, input.id) : null;
  var kept = now ? plan.fromRow(now) : null;
  if (args.merge === true && isObj_(input) && typeof input.id === "string") {
    if (!kept) return err_("not_found", plan.missing);
    var was = kept;
    if (was.deleted) return err_("bad_input", MSG_.editDeleted);
    var merged = planFields_(plan, was);
    plan.fields.forEach(function (k) { if (input[k] !== undefined) merged[k] = input[k]; });
    merged.id = was.id;
    input = merged;
  }
  // A whole stay (no merge) for one already there that leaves out self
  // check-in or how to get in keeps the row's (#136, fix round 1 M2): only
  // the owner's Getting in sets them, never a retried bulk add.
  if (args.merge !== true && kept && isObj_(input) && (input.selfCheckin === undefined || input.entry === undefined)) {
    var whole = {};
    Object.keys(input).forEach(function (k) { whole[k] = input[k]; });
    if (whole.selfCheckin === undefined) whole.selfCheckin = kept.selfCheckin;
    if (whole.entry === undefined) whole.entry = kept.entry;
    input = whole;
  }
  var v = validateStay(input, kept);
  if (!v.ok) return err_("bad_input", v.message);
  // An older Sheet has no photo column until migrate: refuse a photo rather than drop it.
  if (v.value.photo !== "" && !hasColumn_("Stays", "photo")) return err_("needs_migrate", MSG_.needsMigrate);
  // The same for the booking's four facts.
  if (stayFactsNeedMigrate_(v.value)) return err_("needs_migrate", MSG_.needsMigrate);
  // The same for the address for forms and the phone (issue 88).
  if (stayFormsNeedMigrate_(v.value)) return err_("needs_migrate", MSG_.needsMigrate);
  // The same for self check-in and how to get in (issue 136).
  if (stayEntryNeedsMigrate_(v.value)) return err_("needs_migrate", MSG_.needsMigrate);
  var row = findPlanRow_(plan, v.value.id);
  if (!row) return addPlanItem_("stay", v.value, ctx);
  var cur = plan.fromRow(row);
  if (cur.deleted) return err_("bad_input", MSG_.editDeleted);
  // A new address or place: the old coordinates were for the old one. A new name alone is no move.
  if (v.value.addressJp !== cur.addressJp || v.value.place !== cur.place) {
    v.value.lat = "";
    v.value.lng = "";
  }
  return editPlanItem_("stay", cur.id, cur, v.value, ctx);
}

// ---- papers for the whole trip (issue #94) ----
// addPaper { paper: { id, kind, title, note } }: a new id adds it (with who and
// when); the same id again answers the first add. updatePaper { id, patch }:
// the fields given laid over the row as it is, the whole validated again.
// removePaper { id }: a soft delete (deleted_at); its pictures go with it and
// come back with it (undo from History). Never through the connector.
function papersReady_() {
  return hasTab_("Papers");
}

function addPaper_(args, ctx) {
  if (!papersReady_()) return err_("needs_migrate", MSG_.needsMigrate);
  var v = validatePaper(args.paper);
  if (!v.ok) return err_("bad_input", v.message);
  v.value.addedBy = ctx.actor;
  v.value.addedAt = nowIso_();
  return addPlanItem_("paper", v.value, ctx);
}

function updatePaper_(args, ctx) {
  if (!papersReady_()) return err_("needs_migrate", MSG_.needsMigrate);
  var plan = planKind_("paper");
  var id = idArg_(args);
  if (!id) return err_("bad_input", MSG_.badId);
  if (!isObj_(args.patch)) return err_("bad_input", MSG_.badRequest);
  var row = findPlanRow_(plan, id);
  if (!row) return err_("not_found", plan.missing);
  var cur = plan.fromRow(row);
  if (cur.deleted) return err_("bad_input", MSG_.editDeleted);
  var merged = planFields_(plan, cur);
  plan.fields.forEach(function (k) { if (args.patch[k] !== undefined) merged[k] = args.patch[k]; });
  merged.id = cur.id;
  var v = validatePaper(merged);
  if (!v.ok) return err_("bad_input", v.message);
  return editPlanItem_("paper", cur.id, cur, v.value, ctx);
}

// Putting a removed paper back: its live pictures come back with it, so the
// trip's 120 must hold them (the refusal, or null).
function paperBackRefusal_(id) {
  var rows = readTable_("Tickets");
  var live = countedTickets_(rows, removedStops_(readTable_("Stops")), removedStays_(), removedPapers_());
  var mine = rows.filter(function (r) { return cellText_(r.id) !== "" && cellText_(r.gone) !== "yes" && cellText_(r.paper) === id; }).length;
  return live.length + mine > TICKET_LIMITS.perTrip ? err_("bad_input", MSG_.ticketsPerTrip) : null;
}

function setPlanDeleted_(kind, args, ctx, deleted) {
  var plan = planKind_(kind);
  var id = idArg_(args);
  if (!id) return err_("bad_input", MSG_.badId);
  var row = findPlanRow_(plan, id);
  if (!row) return err_("not_found", plan.missing);
  var cur = plan.fromRow(row);
  if (cur.deleted === deleted) return ok_(planReply_(kind, cur, null), rev_());
  var saved = writePlan_(plan, id, { deleted_at: deleted ? nowIso_() : "" });
  var action = deleted ? "delete" : "restore";
  var log = appendLog_(ctx, action, kind, id, summarize(action, kind, cur, saved), cur, saved);
  return ok_(planReply_(kind, saved, log.id), bumpRev_());
}

function setDay_(args, ctx) {
  var plan = planKind_("day");
  if (typeof args.date !== "string") return err_("bad_input", MSG_.badRequest);
  var v = validateDayPatch(args.patch);
  if (!v.ok) return err_("bad_input", v.message);
  var row = args.date === "" ? null : findPlanRow_(plan, args.date);
  if (!row) return err_("not_found", plan.missing);
  var cur = plan.fromRow(row);
  var next = planFields_(plan, cur);
  Object.keys(v.value).forEach(function (k) { next[k] = v.value[k]; });
  // A new city: the old coordinates were for the old one.
  if (next.city !== cur.city) {
    next.lat = "";
    next.lng = "";
  }
  return editPlanItem_("day", cur.date, cur, next, ctx);
}

// ---- "Before we go": the planner's Book Now tab (Task 19, R45, R46, R49) ----
// The list lives in the Todos tab, keyed by the planner's # (id). A pull
// reads the planner's Book Now tab (no lock held) and, under the app's lock,
// brings item, book_by, status, note and link up to date, appends new
// numbers and marks the ones no longer there gone; it never deletes a row
// and writes no History of its own. A tick or a claim is an ordinary logged,
// undoable change (kind "todo").
//
// The planner is the owner's working document: a wrong Booked there is the
// worst outcome (R49). So a tick is bound to the item's text when it was
// made (ticked_item): it is written to the planner, then or by a later
// pull, only to the row whose # is the id AND whose Item is that text, found
// on a read made just before the write. When a pull finds another Item
// under a # that carries a tick or a claim, it takes them off (one History
// line, not undoable) and never writes for it. Planner reads and writes run
// under their own lock, never while the app's lock is held: the app's lock
// covers only the app's own Sheet. Undo puts back what the planner held when
// the app wrote Booked (planner_was), and only while the planner still says
// exactly Booked: anything else is someone's later edit and is kept. Nothing
// done through the Claude connector writes to the planner. Nothing else is
// ever written to the planner. The planner's id is never in a reply.

var TODO_BOOK_TAB_ = "Book Now";
var TODO_LOG_TAB_ = "Change Log";
var TODO_TICK_WHY_ = "Ticked off in the MAT app";
var TODO_UNTICK_WHY_ = "Tick undone in the MAT app";
var TODO_UNRECORDED_WHY_ = "The MAT app couldn’t record the tick; put back";
// The longest item text a tick may carry (an Item is cut to 300 characters).
var TODO_ITEM_ARG_MAX_ = 1000;
// How far after a pull's planner read a Booked left behind can say it was kept (issue #79).
var TODO_LEFT_AHEAD_MS_ = 10 * 60000;
// How long before a pull's planner read a Booked left behind is still acted on (coordinator's ruling, ticksafe review).
var TODO_LEFT_MAX_AGE_MS_ = 60 * 60000;

// Item texts compared as the same item: runs of spaces (non-breaking ones
// too) count as one, and the ends are trimmed, on both sides.
function sameItem_(a, b) {
  var norm = function (s) { return cellText_(s).replace(/[\s\u00a0]+/g, " ").trim(); };
  return norm(a) === norm(b);
}

// Whether the Sheet has the Todos tab with every column the actions write.
function todosReady_() {
  return hasTab_("Todos") && hasColumn_("Todos", "ticked_item") && hasColumn_("Todos", "planner_was");
}

// The Todos rows, [] while the tab is not there (before migrate).
function todoRows_(tables) {
  if (!tables && !hasTab_("Todos")) return [];
  return (tables ? tables.rowsOrNull("Todos", []) || [] : readTable_("Todos")).filter(function (r) { return cellText_(r.id) !== ""; });
}

function todosShown_(tables) {
  return todoRows_(tables).filter(function (r) { return cellText_(r.gone) !== "yes"; }).map(todoFromRow);
}

// The text a row's tick is bound to: what it was called when ticked.
function tickedItemOf_(row) {
  return cellText_(row.ticked_item) || cellText_(row.item);
}

// What a History entry keeps of an item (its Log row's before and after):
// enough to undo a tick or a claim.
function todoSnap_(t, row) {
  return { id: t.id, item: t.item, status: t.status, claimedBy: t.claimedBy, tickedBy: t.tickedBy, tickedAt: t.tickedAt, tickedItem: t.tickedBy ? tickedItemOf_(row) : "" };
}

function tripYear_() {
  var start = cellText_(tripInfo_().start);
  return DAY_RE_.test(start) ? Number(start.slice(0, 4)) : Number(nowIso_().slice(0, 4));
}

// Runs an env's then_ (the planner part of a write) once the app's lock is
// let go. The app's change is saved by then: a throw here only means the
// planner part is not known to have happened. A then_ sets data.planner only
// once that is known, and nothing after that can throw (afterTick_,
// afterUntick_), so "pending" here is never said over a known outcome.
function thenOutsideLock_(env) {
  if (!env || typeof env.then_ !== "function") return env;
  var next = env.then_;
  delete env.then_;
  try {
    return next(env);
  } catch (e) {
    env.data.planner = "pending";
    return env;
  }
}

function syncTodos_(args, ctx) {
  if (args.force !== undefined && typeof args.force !== "boolean") return err_("bad_input", MSG_.badRequest);
  if (!plannerId_()) return err_("no_planner", MSG_.noPlanner);
  if (!todosReady_()) return err_("needs_migrate", MSG_.needsMigrate);
  var last = getProp_("TODOS_PULLED_AT") || "";
  var since = Date.parse(nowIso_()) - Date.parse(last);
  // Within 10 minutes the stored list is the answer; a forced pull too, within 30 seconds.
  if (since >= 0 && (since < TODO_FORCE_GAP_MS_ || (args.force !== true && since < TODO_PULL_GAP_MS_))) {
    return ok_({ todos: todosShown_(), pulledAt: last, more: false, problems: [], stored: true }, rev_());
  }
  // A refusal still carries the list as stored, so a phone keeps showing it.
  var refuse = function (code, message) {
    var env = err_(code, message);
    env.data = { todos: todosShown_(), pulledAt: last, stored: true };
    return env;
  };
  var rows;
  // When the planner read began: a Booked left behind (todoLeft_) kept
  // before this is in what it reads (issue #79).
  var readAt = nowIso_();
  try {
    rows = plannerTab_(TODO_BOOK_TAB_);
  } catch (e) {
    return refuse("planner_unreadable", MSG_.plannerUnreadable);
  }
  var read = todosFromRows(rows, tripYear_());
  if (read.missing) return refuse("planner_columns", read.missing);
  var pulled = withLock_(function () { return pullTodos_(read, ctx.actor, readAt); });
  if (!pulled.ok) return pulled;

  // The pull is complete once its row writes are: what the retries do never
  // holds it open (a tick that keeps failing must not keep every pull open).
  // Its problems are kept for load either way (a stored answer or a refusal
  // never gets here, so it leaves the last ones alone).
  var at = nowIso_();
  setProp_("TODO_PROBLEMS", JSON.stringify(plannerProblemsToStore_(at, pulled.problems)));
  var pulledAt = "";
  if (!pulled.more) {
    pulledAt = at;
    setProp_("TODOS_PULLED_AT", pulledAt);
  }
  // Ticks the planner has not taken yet, and undone ticks whose Booked it
  // still holds (planner_written "undo"): two a pull, the oldest tick first
  // and the owed put-backs after every tick (their keys start "|", which
  // sorts after a tick time's digits), going on each pull from after the
  // last one tried (TODOS_RETRY_AFTER) and round to the start, so one that
  // always fails starves no other. Each under the planner lock against a
  // fresh read, then recorded under the app's lock.
  var queue = pulled.retry.slice().sort(function (a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; });
  var after = getProp_("TODOS_RETRY_AFTER") || "";
  var start = 0;
  while (start < queue.length && queue[start].key <= after) start++;
  queue = queue.slice(start).concat(queue.slice(0, start)).slice(0, TODO_MAX_RETRIES_);
  queue.forEach(function (job) {
    setProp_("TODOS_RETRY_AFTER", job.key);
    try {
      if (job.was !== undefined) {
        var said = plannerUntick_(job.id, job.item, job.was, job.by, null, true);
        // "taken": the row is no longer owed; this put-back has nothing to record (review round 2).
        if (said !== "taken") settleUntick_(job.id, said, null, job.item);
      }
      else settleTick_(job.id, job.item, job.by, plannerTick_(job.id, job.item, job.by));
    } catch (e) {
      // Best effort (R45): the tick stands and a later pull tries again.
    }
  });
  return ok_({ todos: todosShown_(), pulledAt: pulledAt, more: pulled.more, problems: pulled.problems }, rev_());
}

// The pull's writes to the app's own Sheet, under its lock: read is
// todosFromRows of the Book Now rows; by, who pulls (named in the Change Log
// for a put-back whose undo the Log does not name); readAt, when the planner
// read began (ISO text).
// -> { ok, more, problems, retry }.
function pullTodos_(read, by, readAt) {
  var byId = {};
  todoRows_().forEach(function (r) { byId[cellText_(r.id)] = r; });
  // Every kept-aside was (todoWas_) and Booked left behind (todoLeft_) this
  // pull may look at, in one getProperties() rather than one read an item
  // (issue 16).
  var props = todoWasOf_(read.items.map(function (it) { return it.id; }).concat(Object.keys(byId)), true);
  var wasOf = props.was;
  var leftOf = props.left;
  // A Booked left behind kept after the planner read began is not in that
  // read: it waits for the next pull, untouched. One that says it was kept
  // more than TODO_LEFT_AHEAD_MS_ after this read began cannot be (no request
  // runs that long): junk, cleared.
  var readMs = Date.parse(readAt);
  var leftNow = function (id) {
    var left = todoLeftFrom_(leftOf[id]);
    var at = left ? Date.parse(left.at) : NaN;
    if (left && !(at < readMs)) return at - readMs <= TODO_LEFT_AHEAD_MS_ ? { wait: true } : { left: null, raw: leftOf[id] };
    // Too old to act on: cleared, nothing written.
    if (left && readMs - at > TODO_LEFT_MAX_AGE_MS_) return { left: null, raw: leftOf[id] };
    return { left: left, raw: leftOf[id] };
  };
  var inPlanner = {};
  var jobs = [];
  var problems = read.problems.slice();
  // Who (#91) only where the Todos tab has the column: a Sheet not migrated
  // yet syncs as before (and is never sent a change it can't hold).
  var withWho = hasColumn_("Todos", "who");
  read.items.forEach(function (it) {
    inPlanner[it.id] = true;
    var cols = { item: it.item, book_by: it.bookBy, status: it.status, note: it.note, link: it.link };
    if (withWho) cols.who = it.who;
    var r = byId[it.id];
    if (!r) {
      cols.id = it.id;
      jobs.push({ add: cols });
      return;
    }
    // Issue #79: a Booked the app left behind (todoLeft_) on a row nobody
    // has ticked and nothing is owed on, while the planner row is still that
    // item and says exactly Booked: the row is made owed its put-back.
    var lf = leftOf[it.id] !== null ? leftNow(it.id) : null;
    var left = lf && !lf.wait ? lf.left : null;
    // (Never on a row whose claim this pull takes off: it clears the row.)
    var adopt = left !== null && cellText_(r.ticked_by) === "" && cellText_(r.planner_written) === "" && it.status === "Booked" && sameItem_(it.item, left.item) &&
      !(cellText_(r.claimed_by) !== "" && !sameItem_(it.item, cellText_(r.item)));
    // An undone tick whose Booked the planner still holds: that Booked is the
    // app's own, so the row keeps the status it had before the tick.
    var owed = (cellText_(r.planner_written) === "undo" && sameItem_(it.item, tickedItemOf_(r))) || adopt;
    // Review M1 (ticksafe): the tick that wrote that Booked still stands
    // unrecorded (its record and its take-back both failed): its record is
    // finished, as settleTick_ would have; nothing is written to the planner.
    var record = left !== null && cellText_(r.ticked_by) !== "" && cellText_(r.planner_written) === "" && it.status === "Booked" &&
      sameItem_(it.item, left.item) && sameItem_(tickedItemOf_(r), left.item) && Date.parse(cellStamp_(r.ticked_at)) <= Date.parse(left.at);
    // A true was kept aside (todoWas_) is what the app's latest Booked
    // replaced: an owed row puts that back, not its own (issue 16).
    var keptWas = wasOf[it.id];
    if (owed && it.status === "Booked") cols.status = keptWas !== null ? keptWas : adopt ? left.was : cellText_(r.planner_was);
    var patch = {};
    Object.keys(cols).forEach(function (k) { if (cellDate_(r[k]) !== cols[k]) patch[k] = cols[k]; });
    if (cellText_(r.gone) === "yes") patch.gone = "";
    if (adopt) {
      patch.planner_written = "undo";
      patch.planner_was = left.was;
      patch.ticked_item = left.item;
    } else if (record) {
      patch.planner_written = "yes";
      patch.planner_was = left.was;
      patch.status = "Booked";
    }
    // Cleared once the row says so (adopted or recorded), or at once (anything else).
    var dropLeft = null;
    if (lf && !lf.wait) {
      if (adopt || record) dropLeft = lf.raw;
      else dropTodoLeftIf_(it.id, lf.raw);
    }
    // Another item under this # now: whatever was ticked or claimed was the old one (R49).
    var ticked = cellText_(r.ticked_by) !== "";
    var claimer = cellText_(r.claimed_by);
    var bound = ticked ? tickedItemOf_(r) : cellText_(r.item);
    var takeoff = null;
    var dropped = null;
    if ((ticked || claimer !== "") && !sameItem_(it.item, bound)) {
      ["ticked_by", "ticked_at", "ticked_item", "planner_written", "planner_was", "claimed_by"].forEach(function (k) { patch[k] = ""; });
      takeoff = { old: bound, ticked: ticked, claimer: claimer, row: r };
      problems.push({ id: it.id, message: ticked && claimer !== "" ? MSG_.bothTakenOff : ticked ? MSG_.tickTakenOff : MSG_.claimTakenOff, row: it.row, what: plannerWhat_(it.item) });
    } else if (cellText_(r.planner_written) === "undo" && !owed) {
      // Another item under this # now: the put-back was owed to the old one.
      // While that row still says exactly Booked, the app's Booked is left on
      // it: History says so (dropped).
      ["ticked_item", "planner_written", "planner_was"].forEach(function (k) { patch[k] = ""; });
      if (it.status === "Booked") dropped = tickedItemOf_(r);
    }
    // A true was kept aside goes onto a row still ticked as written, or
    // still owed its put-back (issue 16); anywhere else it is just cleared.
    var dropWas = null;
    if (keptWas !== null) {
      if (!takeoff && ((cellText_(r.ticked_by) !== "" && cellText_(r.planner_written) === "yes") || owed || record)) {
        patch.planner_was = keptWas;
        dropWas = keptWas;
      } else dropTodoWasIf_(it.id, keptWas);
    }
    if (Object.keys(patch).length) jobs.push({ id: it.id, patch: patch, takeoff: takeoff, dropped: dropped, dropWas: dropWas, dropLeft: dropLeft });
  });
  Object.keys(byId).forEach(function (id) {
    if (inPlanner[id]) return;
    // A row gone, or going now, keeps nothing aside (review M4), nor a Booked left behind (issue #79).
    dropTodoWasIf_(id, wasOf[id]);
    if (leftOf[id] !== null && !leftNow(id).wait) dropTodoLeftIf_(id, leftOf[id]);
    if (cellText_(byId[id].gone) !== "yes") jobs.push({ id: id, patch: { gone: "yes" } });
  });

  // One Sheet write per row (the app's Sheet helpers write a row at a time),
  // so a pull is capped and says when more remain.
  var writes = 0;
  var more = false;
  jobs.forEach(function (job) {
    if (writes === TODO_MAX_WRITES_) {
      more = true;
      return;
    }
    if (job.add) appendObj_("Todos", job.add);
    else {
      var before = job.takeoff ? todoFromRow(job.takeoff.row) : null;
      var after = updateById_("Todos", job.id, job.patch);
      if (job.takeoff) logTakeoff_(job.takeoff, before, after);
      if (job.dropped !== null && job.dropped !== undefined) logDropped_(job.id, job.dropped);
      if (job.dropWas !== null && job.dropWas !== undefined) dropTodoWasIf_(job.id, job.dropWas);
      if (job.dropLeft !== null && job.dropLeft !== undefined) dropTodoLeftIf_(job.id, job.dropLeft);
    }
    writes++;
  });
  if (writes) bumpRev_();

  var undoers = null;
  var retry = todoRows_().filter(function (r) {
    if (cellText_(r.gone) === "yes") return false;
    if (cellText_(r.planner_written) === "undo") return true;
    return cellText_(r.ticked_by) !== "" && cellText_(r.planner_written) === "" && !isBooked(r.status);
  }).map(function (r) {
    var id = cellText_(r.id);
    if (cellText_(r.planner_written) === "undo") {
      // An owed put-back (no tick time: its key sorts after every tick's), by whoever undid the tick.
      if (!undoers) undoers = todoUndoers_();
      return { id: id, item: tickedItemOf_(r), was: cellText_(r.planner_was), by: undoers[id] || by, key: "|" + id };
    }
    // Oldest tick first; the key orders the retries and marks where they stopped.
    return { id: id, item: tickedItemOf_(r), by: cellText_(r.ticked_by), key: cellStamp_(r.ticked_at) + "|" + id };
  });
  return { ok: true, more: more, problems: problems, retry: retry };
}

// Who last undid something on each item: { id: name }, from the Log.
function todoUndoers_() {
  var who = {};
  var at = {};
  logRows_().forEach(function (r) {
    var id = cellText_(r.ref);
    var n = Number(r.id);
    if (cellText_(r.kind) === "todo" && cellText_(r.action) === "undo" && !(at[id] >= n)) {
      at[id] = n;
      who[id] = cellText_(r.who);
    }
  });
  return who;
}

// The one History line for a tick or claim a pull took off. Not undoable.
function logTakeoff_(t, beforeTodo, afterRow) {
  var after = todoFromRow(afterRow);
  var gone = [];
  if (t.ticked) gone.push("the tick was taken off");
  if (t.claimer !== "") gone.push(t.claimer + " is no longer on it");
  var said = "changed “" + plannerCut_(t.old, 60) + "”: " + gone.join(" and ");
  appendLog_({ actor: "The planner", via: "app" }, "takeoff", "todo", beforeTodo.id, said, todoSnap_(beforeTodo, t.row), todoSnap_(after, afterRow));
}

// History's one note that a put-back was dropped while the planner row,
// now another item, still says the Booked the app wrote. Not undoable.
function logDropped_(id, old) {
  appendLog_({ actor: "The planner", via: "app" }, "note", "planner", id, "changed “" + plannerCut_(old, 60) + "”: the Booked the app wrote there was left as it is", null, null);
}

// The Book Now item that is this tick's: the row whose # is id, if its Item
// is the text the tick is bound to. null otherwise (renumbered, renamed,
// removed).
function plannerTodo_(bookRows, id, item) {
  var items = todosFromRows(bookRows, tripYear_()).items;
  for (var i = 0; i < items.length; i++) if (items[i].id === id) return sameItem_(items[i].item, item) ? items[i] : null;
  return null;
}

// Under the planner lock: the Change Log as just read (logRows) and the
// Book Now row just found on a read made after it, so the row checked is the
// row written with the smallest gap. Writes `to` into found's Status cell,
// then appends one Change Log row; if the append fails, puts the old Status
// back (best effort, and only while the cell still says what was just
// written). Writes nothing when the Change Log has no header, nor when the
// planner computes the Status cell (a formula in it or spilled into it:
// "formula"), nor when the check could not tell ("pending": retried).
// -> "written" | "pending" | "formula"
function plannerWriteStatus_(logRows, found, to, why, actor) {
  var cell = colLetter(found.statusCol) + found.row;
  var log = changeLogRow(logRows, {
    "Date / time": torontoNow_(), "Agent / session": "MAT app (" + actor + ")", Tab: TODO_BOOK_TAB_, "Cell(s)": cell, Item: found.item,
    "Old value": found.status === "" ? "(empty)" : found.status, "New value": to === "" ? "(empty)" : to,
    Why: why, "Proof / source": "MAT app History", "Verified?": "By " + actor,
  });
  if (!log) return "pending";
  var computed = plannerCellComputed_(TODO_BOOK_TAB_, found.row, found.statusCol);
  if (computed === null) return "pending"; // could not tell: write nothing, try again later
  if (computed) return "formula";
  try {
    plannerSetCell_(TODO_BOOK_TAB_, cell, to);
  } catch (e) {
    return "pending";
  }
  try {
    plannerAppendRow_(TODO_LOG_TAB_, log.headerRow, log.firstCol, log.values);
  } catch (e) {
    try {
      var again = plannerTodo_(plannerTab_(TODO_BOOK_TAB_), found.id, found.item);
      if (again && again.row === found.row && again.statusCol === found.statusCol && again.status === to) plannerSetCell_(TODO_BOOK_TAB_, cell, found.status);
    } catch (e2) { /* best effort */ }
    return "pending";
  }
  return "written";
}

// The planner part of a tick, under the planner lock, never the app's.
// -> { result: "written", was } | { result: "already", status } | { result: "formula" } | { result: "pending" }
function plannerTick_(id, item, actor) {
  var out = withPlannerLock_(function () {
    try {
      var logRows = plannerTab_(TODO_LOG_TAB_);
      var found = plannerTodo_(plannerTab_(TODO_BOOK_TAB_), id, item);
      if (!found) return { result: "pending" };
      // Not exactly Booked: a Booked left behind there (todoLeft_) is gone,
      // so what it says it replaced is no longer true (review I1, ticksafe).
      if (found.status !== "Booked") dropTodoLeft_(id);
      // Booked there already (by hand): nothing to write; the app takes its word.
      if (isBooked(found.status)) return { result: "already", status: found.status };
      var wrote = plannerWriteStatus_(logRows, found, "Booked", TODO_TICK_WHY_, actor);
      if (wrote === "formula") return { result: "formula" };
      if (wrote !== "written") return { result: "pending" };
      // Issue 16: what this Booked replaced is kept aside at once, still
      // under the planner lock, until the app records it (settleTick_). An
      // undo that lands before then, or a put-back waiting for this lock
      // with the was an undo read earlier, puts back this one, never an older.
      try {
        keepTodoWas_(id, found.status);
      } catch (e2) {
        // Best effort: settleTick_ records it. An older value must not stand
        // in for it meanwhile (review M2).
        try { delProp_("TODO_WAS_" + id); } catch (e3) { /* nothing more to do */ }
      }
      return { result: "written", was: found.status };
    } catch (e) {
      return { result: "pending" };
    }
  });
  return out || { result: "pending" };
}

// The planner part of undoing a written tick, under the planner lock: puts
// back `was` only while the row still holds this item and says exactly
// Booked. owed: the put-back an undo left owed (afterUntick_, a pull's
// retry), not settleTick_'s own take-back: its `was` was read under the
// app's lock some time before, so with nothing kept aside the Todos row is
// read again here (review I1): no longer owed means the Booked there is a
// tick recorded since, left alone ("taken": the caller records nothing, the
// row being someone else's by now: review round 2); still owed, its
// planner_was now.
// -> "written" | "kept" (someone changed it since: left alone) |
// "taken" (owed only: no longer owed, left alone, nothing to record) |
// "pending" (could not; the planner may still say Booked)
function plannerUntick_(id, item, was, actor, why, owed) {
  if (typeof was !== "string") return "pending";
  var out = withPlannerLock_(function () {
    try {
      var logRows = plannerTab_(TODO_LOG_TAB_);
      var found = plannerTodo_(plannerTab_(TODO_BOOK_TAB_), id, item);
      if (!found) return "pending";
      if (found.status !== "Booked") {
        dropTodoLeft_(id); // as in plannerTick_: that Booked is gone
        return "kept";
      }
      // Issue 16: a was kept aside is what the app's latest Booked replaced
      // (plannerTick_, under this lock): it wins over the one handed in.
      var kept = todoWas_(id);
      if (kept === null && owed) {
        var row = findRow_("Todos", id);
        if (!row || cellText_(row.planner_written) !== "undo") return "taken";
        was = cellText_(row.planner_was);
      }
      var put = plannerWriteStatus_(logRows, found, kept !== null ? kept : was, why || TODO_UNTICK_WHY_, actor);
      if (put === "written" && kept !== null) dropTodoWasIf_(id, kept);
      return put === "formula" ? "kept" : put;
    } catch (e) {
      return "pending";
    }
  });
  return out || "pending";
}

// The status a tick's Booked replaced, kept aside in a Script Property
// (TODO_WAS_<id>): written under the planner lock the moment the Booked is
// (plannerTick_, issue 16), cleared once the row records it (settleTick_);
// it stays when the app could not write it into the row (the app's lock
// busy twice over while the row still held an older planner_was: second
// fix round, I1). Needs no lock. Undo and a put-back (plannerUntick_) use
// it before the row's planner_was; the next pull (or that undo), under the
// lock, copies it onto a row ticked as written or owed its put-back and
// clears it; any other row, or one gone, just has it cleared.
function todoWas_(id) {
  var v = getProp_("TODO_WAS_" + id);
  return typeof v === "string" ? v : null;
}
function keepTodoWas_(id, was) { setProp_("TODO_WAS_" + id, was); }
// Cleared only while it still says `seen` (null: nothing to clear), so a
// newer Booked's was kept aside meanwhile is never lost (issue 16).
function dropTodoWasIf_(id, seen) { if (seen !== null && seen !== undefined && todoWas_(id) === seen) delProp_("TODO_WAS_" + id); }
// The kept-aside was of each id, { id: text or null }, in one read; with
// left (issue #79), each id's Booked left behind (todoLeft_, raw text or
// null) comes from that same read, as { was, left }.
function todoWasOf_(ids, left) {
  var out = {};
  var lefts = {};
  var keys = [];
  ids.forEach(function (id) {
    if (Object.prototype.hasOwnProperty.call(out, id)) return;
    out[id] = null;
    lefts[id] = null;
    keys.push("TODO_WAS_" + id);
    if (left) keys.push("TODO_LEFT_" + id);
  });
  if (!keys.length) return left ? { was: out, left: lefts } : out;
  var got = getProps_(keys);
  Object.keys(out).forEach(function (id) {
    var v = got["TODO_WAS_" + id];
    out[id] = typeof v === "string" ? v : null;
    var l = got["TODO_LEFT_" + id];
    lefts[id] = typeof l === "string" ? l : null;
  });
  return left ? { was: out, left: lefts } : out;
}

// Issue #79: a Booked the app wrote and then could not take back out (the
// tick undone, or never recorded, and the take-back could not get the
// planner), kept in the Script Property TODO_LEFT_<#> as { item, was, at }:
// the text the tick was bound to, what that Booked replaced, and when this
// was kept. Written outside every lock (best effort: History's "left …
// marked Booked" line is said either way). The next pull whose planner read
// began after `at` settles it, under the app's lock, while the planner row
// is still that item and says exactly Booked: a row nobody has ticked and
// nothing is owed on is made owed its put-back (planner_written "undo",
// planner_was `was`), which that pull's retries then write as for any undo;
// a row still ticked by the tick that wrote it (ticked no later than `at`,
// bound to that item, nothing recorded) has its record finished
// (planner_written "yes", planner_was `was`: nothing written to the planner;
// its undo is then an ordinary one: review M1, ticksafe). Anything else (a
// row ticked since, already owed or recorded, another item, any other
// status, the row gone) just has it cleared; so does one kept more than
// TODO_LEFT_MAX_AGE_MS_ before the read (the owner's planner may have been set
// right and typed Booked by hand since: History's line stays the record).
// plannerTick_ and plannerUntick_ clear it whenever they find the cell not
// exactly Booked (review I1, ticksafe).
function keepTodoLeft_(id, item, was) {
  try {
    setProp_("TODO_LEFT_" + id, JSON.stringify({ item: item, was: was, at: nowIso_() }));
  } catch (e) {
    // An older one must not stand in for it (review M3, ticksafe).
    dropTodoLeft_(id);
  }
}
// Deleted whatever it says (best effort): the Booked it spoke of is gone.
function dropTodoLeft_(id) {
  try { delProp_("TODO_LEFT_" + id); } catch (e) { /* best effort */ }
}
// The parsed TODO_LEFT_<#> value, or null when it is not one (cleared as junk).
function todoLeftFrom_(raw) {
  if (typeof raw !== "string") return null;
  var v;
  try {
    v = JSON.parse(raw);
  } catch (e) {
    return null;
  }
  if (!v || typeof v.item !== "string" || typeof v.was !== "string" || typeof v.at !== "string" || !isFinite(Date.parse(v.at))) return null;
  return v;
}
// Cleared only while it still says `seen` (raw text), so one kept meanwhile stays.
function dropTodoLeftIf_(id, seen) { if (typeof seen === "string" && getProp_("TODO_LEFT_" + id) === seen) delProp_("TODO_LEFT_" + id); }

// Records what the planner did with a tick, under the app's lock, only while
// the tick is still there and bound to the same text. A Booked the app
// cannot record (its lock busy, or the tick undone while the write was on
// its way) is taken back out of the planner (outside the lock), so every
// Booked the app wrote is one it knows of; if even that fails, History says
// so. A Status the planner computes (a formula) is recorded as
// planner_written "formula": the tick is settled, never retried, never
// written. -> "written" | "kept" | "pending"
function settleTick_(id, item, by, out) {
  if (out.result === "pending") return "pending";
  var rec;
  try {
    rec = withLock_(function () {
      var row = findRow_("Todos", id);
      var still = row && cellText_(row.ticked_by) !== "" && sameItem_(tickedItemOf_(row), item) && cellText_(row.gone) !== "yes";
      if (!still) return { ok: true, revert: out.result === "written", gone: true };
      if (out.result === "formula") {
        updateById_("Todos", id, { planner_written: "formula", planner_was: "" });
        bumpRev_();
      } else if (out.result === "written") {
        updateById_("Todos", id, { planner_written: "yes", planner_was: out.was, status: "Booked" });
        dropTodoWasIf_(id, out.was);
        bumpRev_();
      } else if (cellText_(row.status) !== out.status) {
        updateById_("Todos", id, { status: out.status });
        bumpRev_();
      }
      return { ok: true, revert: false };
    });
  } catch (e) {
    rec = { ok: false };
  }
  if (!rec || !rec.ok) {
    // The recording threw or the lock was busy. If the row already says the
    // planner was written (it got that far, or a tick of an owed row said so
    // up front) with the very status this write replaced, the app knows of
    // the Booked: the planner is left as it is. A planner_was that differs
    // (an owed row whose Status was changed by hand meanwhile) is put right
    // below (staleWas).
    var saved;
    var staleWas = false;
    try {
      var again = findRow_("Todos", id);
      saved = again ? cellText_(again.planner_written) : "";
      staleWas = saved === "yes" && out.result === "written" && cellText_(again.planner_was) !== out.was;
    } catch (e2) {
      saved = null; // not known: leave the planner alone rather than undo a recorded write
    }
    if (staleWas) {
      // Second fix round, I1: the row says yes but with an older planner_was
      // (an owed row whose Status was changed by hand meanwhile). Wait for
      // the lock once more and record the true one; if it is still busy,
      // keep the Booked and keep the true was aside (todoWas_), never take
      // the write back out.
      var second;
      try {
        second = withLock_(function () {
          var row = findRow_("Todos", id);
          var still = row && cellText_(row.ticked_by) !== "" && sameItem_(tickedItemOf_(row), item) && cellText_(row.gone) !== "yes" && cellText_(row.planner_written) === "yes";
          if (!still) return { ok: true, done: false };
          updateById_("Todos", id, { planner_was: out.was, status: "Booked" });
          dropTodoWasIf_(id, out.was);
          bumpRev_();
          return { ok: true, done: true };
        });
      } catch (e5) {
        second = { ok: false };
      }
      if (second && second.ok && second.done) return "written";
      if (!second || !second.ok) {
        keepTodoWas_(id, out.was);
        return "written";
      }
      // No longer ticked as written: taken back out as for a tick undone meanwhile.
      rec = { ok: true, revert: true };
    } else if (out.result === "written" && saved !== null && saved !== "") return "written";
    if (out.result === "written" && saved === null) {
      try { logBookedLeft_(id, item, by); } catch (e3) { /* best effort */ }
      return "pending";
    }
    if (!staleWas) rec = { ok: false };
  }
  if (out.result === "formula") {
    // The tick is settled either way: the History line is best effort, and
    // only for a tick still there (one undone meanwhile has nothing to note).
    if (rec.ok && !rec.gone) try { logFormulaLeft_(id, item, by); } catch (e4) { /* best effort */ }
    return rec.ok ? "kept" : "pending";
  }
  if (out.result === "written" && (!rec.ok || rec.revert)) {
    var back = plannerUntick_(id, item, out.was, by, rec.ok ? TODO_UNTICK_WHY_ : TODO_UNRECORDED_WHY_);
    if (back === "pending") {
      // Kept first: it needs no lock, the History line does (issue #79).
      keepTodoLeft_(id, item, out.was);
      try { logBookedLeft_(id, item, by); } catch (e6) { /* best effort */ }
    }
    return "pending";
  }
  return rec.ok ? "written" : "pending";
}

// History's one note that the planner computed an item's Status when it was
// ticked, so the app left the planner alone (the tick stays in the app, and
// nothing writes it later, even if the formula is replaced by text: ruling
// 6a). Said once per item, however often a pull retries (the note's earlier
// wording counts too). Not undoable.
var FORMULA_NOTES_ = ["The planner computes this one’s Status, so it was left alone."];
function logFormulaLeft_(id, item, by) {
  var said = "The planner worked out this one’s Status itself when it was ticked, so the app left it alone.";
  withLock_(function () {
    var seen = logRows_().some(function (r) { return cellText_(r.kind) === "planner" && cellText_(r.ref) === id && (cellText_(r.summary) === said || FORMULA_NOTES_.indexOf(cellText_(r.summary)) !== -1); });
    if (!seen) {
      appendLog_({ actor: by, via: "app" }, "note", "planner", id, said, null, null);
      bumpRev_();
    }
    return { ok: true };
  });
}

// History's note that a Booked the app wrote is still in the planner and the
// app has no record of it (round 2): a person must look. Not undoable.
function logBookedLeft_(id, item, by) {
  withLock_(function () {
    var said = "left “" + plannerCut_(item, 60) + "” marked Booked in the planner: the app couldn’t record it";
    appendLog_({ actor: by, via: "app" }, "note", "planner", id, said, null, null);
    bumpRev_();
    return { ok: true };
  });
}

// The item an action names, when the Todos tab has it and it is not gone.
function liveTodo_(args) {
  var id = idArg_(args);
  if (!id) return { env: err_("bad_input", MSG_.badId) };
  if (!todosReady_()) return { env: err_("needs_migrate", MSG_.needsMigrate) };
  var row = findRow_("Todos", id);
  if (!row || cellText_(row.gone) === "yes") return { env: err_("not_found", MSG_.noTodo) };
  return { id: id, row: row, todo: todoFromRow(row) };
}

// Saved first under the app's lock (the tick stands on its own); the
// planner write follows once the lock is let go (then_, run by dispatch_).
function tickTodo_(args, ctx) {
  // Issue #78: the item the phone showed under that #. A phone from before
  // it was sent sends none: ticked as before (no tick is ever kept on a
  // phone to be sent later, so none can come from an older list than the
  // page open on it).
  if (args.item !== undefined && (typeof args.item !== "string" || args.item.length > TODO_ITEM_ARG_MAX_)) return err_("bad_input", MSG_.badRequest);
  var got = liveTodo_(args);
  if (got.env) return got.env;
  var cur = got.todo;
  // A pull has put another item under that # since the phone drew its list:
  // nothing is ticked, and the phone fetches the list again (R49).
  if (args.item !== undefined && !sameItem_(args.item, cur.item)) return err_("item_changed", MSG_.todoChanged);
  if (cur.done) return err_("bad_input", MSG_.todoDone);
  // The connector never makes a tick (R49 M1): a tick is what reaches the planner.
  if (ctx.via === "claude") return err_("bad_input", MSG_.claudeTick);
  var patch = { ticked_by: ctx.actor, ticked_at: nowIso_(), ticked_item: cur.item };
  // The planner still holds the app's own Booked from before the undo:
  // the tick has it already, nothing to write there.
  var owed = cellText_(got.row.planner_written) === "undo";
  if (owed) {
    patch.planner_written = "yes";
    patch.status = "Booked";
  }
  var row = updateById_("Todos", got.id, patch);
  var saved = todoFromRow(row);
  var log = appendLog_(ctx, "tick", "todo", got.id, summarize("tick", "todo", todoSnap_(cur, got.row), todoSnap_(saved, row)), todoSnap_(cur, got.row), todoSnap_(saved, row));
  var env = ok_({ todo: saved, planner: owed ? "kept" : "pending", logId: log.id }, bumpRev_());
  env.then_ = owed ? function (e) { return afterOwedTick_(e, got.id, cur.item, ctx.actor); } : function (e) { return afterTick_(e, got.id, cur.item, ctx.actor); };
  return env;
}

// A tick of a row whose put-back was owed: the row already says the planner
// holds the app's Booked. That is checked, not taken on trust: a put-back can
// have gone through without the app recording it (its lock busy), and then
// the planner says the old status again. Still Booked (by anyone's hand):
// nothing written, "kept". Not Booked any more: Booked is written and
// recorded as for any tick. Can't tell (planner busy or unreadable): the
// row stays as it was saved, "kept", as before this check.
function afterOwedTick_(env, id, item, by) {
  var out = plannerTick_(id, item, by);
  if (out.result === "pending") return env;
  env.data.planner = out.result === "already" ? "kept" : settleTick_(id, item, by, out);
  return withRowNow_(env, id);
}

function afterTick_(env, id, item, by) {
  env.data.planner = settleTick_(id, item, by, plannerTick_(id, item, by));
  return withRowNow_(env, id);
}

// The reply's todo and rev as they are now, best effort: when the read
// fails the reply keeps the todo and rev of the save, and the phone's next
// look at rev brings the rest.
function withRowNow_(env, id) {
  try {
    var row = findRow_("Todos", id);
    var rev = rev_();
    if (row) env.data.todo = todoFromRow(row);
    env.rev = rev;
  } catch (e) { /* best effort */ }
  return env;
}

function claimTodo_(args, ctx) {
  if (typeof args.on !== "boolean") return err_("bad_input", MSG_.badRequest);
  var got = liveTodo_(args);
  if (got.env) return got.env;
  var cur = got.todo;
  if (args.on && cur.done) return err_("bad_input", MSG_.todoDone);
  // Security (2026-11-18): on a person's own key, nobody takes over someone
  // else's claim (it is theirs); the shared key keeps "Take it over".
  if (args.on && ctx.holder === "person" && cur.claimedBy !== "" && cur.claimedBy !== ctx.actor) return err_("bad_input", MSG_.notYourClaim);
  // On: the actor takes it, from anyone. Off: only the one on it hands it back.
  var next = args.on ? ctx.actor : "";
  if (cur.claimedBy === next || (!args.on && cur.claimedBy !== ctx.actor)) return ok_({ todo: cur, logId: null }, rev_());
  var row = updateById_("Todos", got.id, { claimed_by: next });
  var saved = todoFromRow(row);
  var action = args.on ? "claim" : "unclaim";
  var log = appendLog_(ctx, action, "todo", got.id, summarize(action, "todo", todoSnap_(cur, got.row), todoSnap_(saved, row)), todoSnap_(cur, got.row), todoSnap_(saved, row));
  return ok_({ todo: saved, logId: log.id }, bumpRev_());
}

// Undoing a tick or a claim puts back who was on it and who ticked it, under
// the app's lock. A tick the planner took is then owed back to it
// (planner_written "undo", planner_was kept, the row showing planner_was)
// and taken back out of it (outside that lock, under the planner lock, and
// never through Claude: Claude's undo leaves it to the next pull); if that
// does not go through it stays owed and a pull retries it. Undoing that
// undo ticks it again, written the same way, or, while the put-back is
// still owed, takes back the planner's Booked as it is. Names come from the
// Log row: anyone not on the trip refuses the undo. planner: "written" (the
// planner was changed back or forward), "kept" (nothing to do there, or left
// alone on purpose), "pending" (the planner may still say Booked).
function undoTodo_(entry, rows, ctx) {
  if (entry.undoneBy !== null) return err_("stale", MSG_.undone);
  if (entry.action === "takeoff") return err_("stale", MSG_.cantUndo);
  if (!canUndo(entry, rows.map(logShape_))) return err_("stale", MSG_.newer);
  if (!entry.before || !entry.after) return err_("stale", MSG_.cantUndo);
  if (!todosReady_()) return err_("needs_migrate", MSG_.needsMigrate);
  var row = findRow_("Todos", entry.ref);
  if (!row) return err_("not_found", MSG_.noTodo);
  var cur = todoFromRow(row);
  var written = cellText_(row.planner_written) === "yes";
  var owed = cellText_(row.planner_written) === "undo";
  // A true was kept aside (todoWas_) comes before the row's own.
  var keptWas = todoWas_(entry.ref);
  var was = keptWas !== null && written ? keptWas : cellText_(row.planner_was);
  var boundItem = tickedItemOf_(row);
  var target = undoTarget(entry);
  var text = function (v) { return v === undefined || v === null ? "" : v; };
  var claimedBy = text(target.claimedBy), tickedBy = text(target.tickedBy), tickedAt = text(target.tickedAt), tickedItem = text(target.tickedItem);
  var known = function (v) { return v === "" || ctx.names.indexOf(v) !== -1; };
  if (!known(claimedBy) || !known(tickedBy) || typeof tickedAt !== "string" || typeof tickedItem !== "string") return err_("stale", MSG_.cantUndo);
  // Security (2026-11-18, fix round 1): on a person's own key, and through
  // the connector (the owner's), an undo may move a claim only between
  // nobody and the one asking: never take someone else's off, never put
  // someone else on, whatever kind of entry is undone.
  var others = function (v) { return v !== "" && v !== ctx.actor; };
  if ((ctx.holder === "person" || ctx.holder === "claude") && claimedBy !== cur.claimedBy && (others(claimedBy) || others(cur.claimedBy))) return err_("bad_input", MSG_.notYourClaim);
  if (tickedBy !== "" && tickedItem === "") tickedItem = cur.item;
  var untick = cur.tickedBy !== "" && tickedBy === "";
  var retick = cur.tickedBy === "" && tickedBy !== "";
  // Nor does it put one back (R49 M1); taking one off is fine.
  if (retick && ctx.via === "claude") return err_("bad_input", MSG_.claudeRetick);
  var patch = { claimed_by: claimedBy, ticked_by: tickedBy, ticked_at: tickedAt, ticked_item: tickedBy === "" ? "" : tickedItem };
  if (untick && written) {
    patch.planner_written = "undo";
    patch.status = was;
    patch.planner_was = was;
    patch.ticked_item = boundItem;
  } else if (untick) {
    patch.planner_written = "";
    patch.planner_was = "";
  } else if (retick && owed) {
    patch.planner_written = "yes";
    patch.status = "Booked";
  }
  var savedRow = updateById_("Todos", entry.ref, patch);
  if (untick && keptWas !== null) dropTodoWasIf_(entry.ref, keptWas);
  var saved = todoFromRow(savedRow);
  var log = appendLog_(ctx, "undo", "todo", entry.ref, "undid: " + entry.summary, todoSnap_(cur, row), todoSnap_(saved, savedRow), entry.id);
  updateById_("Log", entry.id, { undone_by: log.id });
  var shown = logShape_(log);
  shown.canUndo = true;
  var env = ok_({ entry: shown, logId: log.id, todo: saved, planner: "kept" }, bumpRev_());
  if (ctx.via === "claude") {
    if (untick && written) {
      // Still under the app's lock here: the note is written directly.
      logOwed_(entry.ref, ctx);
      env.data.planner = "pending";
      env.rev = bumpRev_();
    }
    return env;
  }
  if (untick && written) {
    env.data.planner = "pending";
    env.then_ = function (e) { return afterUntick_(e, entry.ref, boundItem, was, ctx.actor); };
  } else if (retick && owed) {
    env.then_ = function (e) { return afterOwedTick_(e, entry.ref, tickedItem, ctx.actor); };
  } else if (retick && !isBooked(saved.status)) {
    env.data.planner = "pending";
    env.then_ = function (e) { return afterTick_(e, entry.ref, tickedItem, ctx.actor); };
  }
  return env;
}

function afterUntick_(env, id, item, was, by) {
  var said = plannerUntick_(id, item, was, by, null, true);
  // "taken": the row is no longer owed (ticked again since): nothing to
  // record, and recording "kept" could clear a later undo's owed row (review
  // round 2). The phone hears "kept", as before.
  if (said === "taken") {
    env.data.planner = "kept";
    return withRowNow_(env, id);
  }
  // Recording it is best effort: a row left owed is settled by the next pull,
  // which finds the planner put back ("kept") or puts it back itself.
  try { settleUntick_(id, said, { actor: by, via: "app" }, item); } catch (e) { /* best effort */ }
  env.data.planner = said;
  return withRowNow_(env, id);
}

// Records what came of a put-back (plannerUntick_'s answer), under the app's
// lock. Written or kept: nothing is owed any more. Pending: it stays owed. A
// row ticked again while the put-back was on its way, which the put-back
// reached: the planner no longer says Booked, so the tick is owed to it
// instead (a stuck tick, retried by a pull). noteBy (the undo's ctx; not
// for a retry): when it stays owed, History's one note says so. item: the
// text the put-back was bound to. A row ticked again meanwhile is cleared
// only when the planner's cell is not exactly Booked: a re-tick that has
// already written Booked again keeps its "yes". That cell is read once,
// under the app's lock (the one planner read made there, ruling of the
// second fix round: read before the lock, a re-tick landing during the wait
// was wiped; plannerTab_ takes no planner lock, so no lock waits on
// another). When that read fails or no longer finds the item, the row is
// left alone.
// -> "owed" | "settled" | "busy"
function settleUntick_(id, said, noteBy, item) {
  // Whether the planner's cell says exactly Booked; null: not known.
  var plannerBooked = function () {
    if (typeof item !== "string") return null;
    try {
      var found = plannerTodo_(plannerTab_(TODO_BOOK_TAB_), id, item);
      return found ? found.status === "Booked" : null;
    } catch (e) {
      return null;
    }
  };
  var out = withLock_(function () {
    var row = findRow_("Todos", id);
    var pw = row ? cellText_(row.planner_written) : "";
    if (pw === "undo" && said !== "pending") {
      updateById_("Todos", id, { ticked_item: "", planner_written: "", planner_was: "" });
      bumpRev_();
    } else if (pw === "yes" && said === "written" && plannerBooked() === false) {
      updateById_("Todos", id, { planner_written: "", planner_was: "", status: cellText_(row.planner_was) });
      bumpRev_();
    }
    var owed = pw === "undo" && said === "pending";
    if (owed && noteBy) {
      logOwed_(id, noteBy);
      bumpRev_();
    }
    return { ok: true, owed: owed };
  });
  if (!out || !out.ok) return "busy";
  return out.owed ? "owed" : "settled";
}

// History's one note that an undone tick's Booked is still in the planner
// and a pull will put it back. Not undoable. Under the app's lock (the
// caller's).
function logOwed_(id, ctx) {
  appendLog_({ actor: ctx.actor, via: ctx.via }, "note", "planner", id, "The planner still says Booked for this one; the app will put it back at the next fetch.", null, null);
}

// ---- the stamp book ----

// The two tabs live only after migrate; until then the book is empty.
function stampsReady_() {
  return hasTab_("StampDefs") && hasTab_("Stamps") && hasColumn_("StampDefs", "shape") && hasColumn_("Stamps", "gone");
}

function stampDefs_() {
  if (!stampsReady_()) return [];
  return readTable_("StampDefs").filter(function (r) { return cellText_(r.id) !== ""; }).map(stampDefFromRow);
}

// What load shows of the book: the definitions, and everyone's stamps that are
// not lifted. Both empty until migrate has made the tabs. A tab is ready when
// its header has the columns: no separate checks.
function stampBook_(tables) {
  tables = tables || slowTables_();
  var defs = tables.rowsOrNull("StampDefs", ["id", "date", "shape"]);
  if (defs === null) return { defs: [], stamps: [] };
  var stamps = tables.rowsOrNull("Stamps", ["def", "who", "at", "seed", "gone"]);
  return {
    defs: defs.filter(function (r) { return cellText_(r.id) !== ""; }).map(stampDefFromRow),
    stamps: (stamps || [])
      .filter(function (r) { return cellText_(r.def) !== "" && cellText_(r.who) !== "" && cellText_(r.gone) !== "yes"; })
      .map(stampFromRow),
  };
}

var STAMP_AT_RE_ = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

function randomStampSeed_() {
  return 1 + Math.floor(Math.random() * 4294967295);
}

function stampDefById_(defs, id) {
  for (var i = 0; i < defs.length; i++) if (defs[i].id === id) return defs[i];
  return null;
}

// The caller presses a stamp for themselves: { def, at } (at: the time on
// their phone when they pressed, ISO; seed: optional, how the ink wore, 1 to
// 4294967295). Whether it is open is judged by `at` (Japan time) and the
// backend's own clock for how late it arrived: see pressRefusal. Pressed
// twice, it is one stamp (a resend answers the first). A lifted stamp is
// pressed again, with a new time and seed, while its window is open. Never
// through Claude. here: true when the phone was in the day's place as it
// pressed (the app decides; no position is ever sent): kept as "yes" in
// `here`, which a later press sets anew. Anything else is no mark; it never
// refuses a press, and History and undo do not carry it.
function pressStamp_(args, ctx) {
  if (ctx.via === "claude") return err_("bad_input", MSG_.claudeStamp);
  if (!stampsReady_()) return err_("needs_migrate", MSG_.needsMigrate);
  var defs = stampDefs_();
  var def = stampDefById_(defs, typeof args.def === "string" ? args.def : "");
  if (!def) return err_("no_such_stamp", MSG_.noStamp);
  if (typeof args.at !== "string" || !STAMP_AT_RE_.test(args.at) || !isFinite(Date.parse(args.at))) return err_("bad_input", MSG_.badRequest);
  var atMs = Date.parse(args.at);
  var at = new Date(atMs).toISOString();
  var id = def.id + "|" + ctx.actor;
  var row = findRow_("Stamps", id);
  if (row && cellText_(row.gone) !== "yes") return ok_({ stamp: stampFromRow(row), logId: null }, rev_());
  // The resend of a press that was lifted since (the same moment and, when
  // the phone sends one, the same seed): not a new press.
  if (row && cellStamp_(row.at) === at && (args.seed === undefined || Number(row.seed) === args.seed)) return err_("stale", MSG_.stampLifted);
  var why = pressRefusal(def, defs, atMs, Date.parse(nowIso_()));
  if (why) return err_(why, MSG_[STAMP_REFUSALS_[why]]);

  var seed = typeof args.seed === "number" && args.seed % 1 === 0 && args.seed >= 1 && args.seed <= 4294967295 ? args.seed : randomStampSeed_();
  var before = row ? stampSnap_(stampFromRow(row), def.date) : null;
  if (before && before.seed === seed) seed = seed === 4294967295 ? 1 : seed + 1;
  var here = args.here === true ? "yes" : "";
  var savedRow;
  if (row) savedRow = updateById_("Stamps", id, { at: at, seed: seed, gone: "", here: here });
  else {
    appendObj_("Stamps", { id: id, def: def.id, who: ctx.actor, at: at, seed: seed, gone: "", here: here });
    savedRow = findRow_("Stamps", id);
  }
  var saved = stampFromRow(savedRow);
  var after = stampSnap_(saved, def.date);
  var log = appendLog_(ctx, "press", "stamp", id, summarize("press", "stamp", before, after), before, after);
  return ok_({ stamp: saved, logId: log.id }, bumpRev_());
}

// Lifts a press, or (undoing a lift) puts it back as it was. Putting it back
// is a press, so it needs the stamp's window to be open now, and never comes
// through Claude. Lifting is always allowed.
function undoStamp_(entry, rows, ctx) {
  // Nobody acts on someone else's stamp (as for a picture): the Log keeps whose it is, for a press and for a lift.
  if (!entry.after || entry.after.who !== ctx.actor) return err_("bad_input", MSG_.notYourStamp);
  if (entry.undoneBy !== null) return err_("stale", MSG_.undone);
  if (!canUndo(entry, rows.map(logShape_))) return err_("stale", MSG_.newer);
  if (!entry.after) return err_("stale", MSG_.cantUndo);
  if (!stampsReady_()) return err_("needs_migrate", MSG_.needsMigrate);
  var row = findRow_("Stamps", entry.ref);
  if (!row) return err_("not_found", MSG_.noStamp);
  var cur = stampFromRow(row);
  var target = entry.before ? entry.before : { def: entry.after.def, who: entry.after.who, at: entry.after.at, seed: entry.after.seed, gone: true, day: entry.after.day };
  var lift = target.gone === true;
  if (!lift) {
    if (ctx.via === "claude") return err_("bad_input", MSG_.claudeStamp);
    var defs = stampDefs_();
    var def = stampDefById_(defs, cur.def);
    if (!def) return err_("no_such_stamp", MSG_.noStamp);
    var nowMs = Date.parse(nowIso_());
    var why = pressRefusal(def, defs, nowMs, nowMs);
    if (why) return err_(why, MSG_[STAMP_REFUSALS_[why]]);
  }
  var day = entry.after.day;
  var savedRow = updateById_("Stamps", entry.ref, { at: String(target.at), seed: Number(target.seed), gone: lift ? "yes" : "" });
  var saved = stampFromRow(savedRow);
  var log = appendLog_(ctx, "undo", "stamp", entry.ref, "undid: " + entry.summary, stampSnap_(cur, day), stampSnap_(saved, day), entry.id);
  updateById_("Log", entry.id, { undone_by: log.id });
  var shown = logShape_(log);
  shown.canUndo = true;
  return ok_({ entry: shown, logId: log.id, stamp: saved }, bumpRev_());
}

// ---- the real ticket on a stop ----
// The four facts (booking ref, name, people, seat) are stop fields, saved by
// addStop / updateStop like the others. The pictures are rows of the Tickets
// tab (no data) with their base64 in TicketData, one cell per chunk; load
// reads Tickets only. A picture is added with the phone's own id (a resend
// answers the first), its chunks written before its row, so a failure in
// between leaves chunks no row names; the next add sweeps those. Removing is
// a soft delete (gone), undoable; its data rows stay. Never through Claude.

function ticketsReady_() {
  return hasTab_("Tickets") && hasTab_("TicketData") && hasColumn_("Tickets", "gone") && hasColumn_("TicketData", "data") && hasColumn_("Stops", "tk_seat");
}

// A stop with any fact filled on a Sheet whose Stops tab lacks the columns: refused rather than dropped.
function factsNeedMigrate_(stop) {
  var any = stop.tkRef !== "" || stop.tkName !== "" || stop.tkPeople !== "" || stop.tkSeat !== "";
  return (any && !hasColumn_("Stops", "tk_seat")) || (stop.tkHow !== "" && !hasColumn_("Stops", "tk_how")) || (stop.tkManage !== "" && !hasColumn_("Stops", "tk_manage"));
}

// A stop with its Japanese for a taxi driver (#95) on a Sheet whose Stops tab lacks the columns: refused rather than dropped.
// A real ticket still to come (version 50) on a Sheet whose Stops tab lacks tk_later, or a
// boarding time (#140) on one that lacks boards, or a ride line (2026-12-11) on one that lacks
// ride: refused rather than dropped.
function laterNeedsMigrate_(stop) {
  return (stop.tkLater !== "" && !hasColumn_("Stops", "tk_later")) || (stop.boards !== "" && !hasColumn_("Stops", "boards")) || (stop.ride !== "" && !hasColumn_("Stops", "ride"));
}

function driverNeedsMigrate_(stop) {
  return (stop.nameJp !== "" || stop.addressJp !== "") && (!hasColumn_("Stops", "name_jp") || !hasColumn_("Stops", "address_jp"));
}

// A stay with any booking fact filled on a Sheet whose Stays tab lacks the columns: refused rather than dropped.
function stayFactsNeedMigrate_(stay) {
  var any = stay.tkRef !== "" || stay.tkName !== "" || stay.tkPeople !== "" || stay.tkRoom !== "";
  return any && !hasColumn_("Stays", "tk_room");
}

// A stay's address for forms or phone (issue 88) on a Sheet whose Stays tab lacks the columns: refused rather than dropped.
function stayFormsNeedMigrate_(stay) {
  return (stay.addressEn !== "" || stay.phone !== "") && (!hasColumn_("Stays", "address_en") || !hasColumn_("Stays", "phone"));
}

// A self check-in stay or its entry (issue 136) on a Sheet whose Stays tab lacks the columns: refused rather than dropped.
function stayEntryNeedsMigrate_(stay) {
  return (stay.selfCheckin === true || stay.entry !== "") && (!hasColumn_("Stays", "self_checkin") || !hasColumn_("Stays", "entry"));
}

// Whether a Tickets row is on one of the removed stops, stays or papers (a
// row with no stay or paper column, before migrate, is on a stop).
function onRemoved_(r, removedStops, removedStays, removedPapers) {
  var has = Object.prototype.hasOwnProperty;
  var paper = cellText_(r.paper);
  if (paper !== "") return has.call(removedPapers || {}, paper);
  var stay = cellText_(r.stay);
  if (stay !== "") return has.call(removedStays || {}, stay);
  return has.call(removedStops || {}, cellText_(r.stop));
}

// What load shows: every picture not removed, or null before migrate.
// The stay column is not asked for: a Sheet before migrate still shows its stops' pictures.
function ticketsShown_(tables, removedStops, removedStays, removedPapers) {
  var rows = tables.rowsOrNull("Tickets", ["id", "stop", "chunks", "gone"]);
  if (rows === null) return null;
  return rows.filter(function (r) {
    return cellText_(r.id) !== "" && cellText_(r.gone) !== "yes" && !onRemoved_(r, removedStops, removedStays, removedPapers);
  }).map(ticketFromRow);
}

// The ids of removed stops, for the limits: their pictures do not count (minor 6).
function removedStops_(rows) {
  var out = {};
  rows.forEach(function (r) { if (cellText_(r.id) !== "" && cellSet_(r.deleted_at)) out[cellText_(r.id)] = true; });
  return out;
}

// The ids of removed stays: the same for the pictures of a booking.
function removedStays_() {
  var out = {};
  readTable_("Stays").forEach(function (r) { if (cellText_(r.id) !== "" && cellSet_(r.deleted_at)) out[cellText_(r.id)] = true; });
  return out;
}

// The ids of removed papers: the same for a paper's pictures ({} before migrate makes the tab).
function removedPapers_() {
  var out = {};
  if (!papersReady_()) return out;
  readTable_("Papers").forEach(function (r) { if (cellText_(r.id) !== "" && cellSet_(r.deleted_at)) out[cellText_(r.id)] = true; });
  return out;
}

// Pictures that count: not removed, and not on a removed stop, stay or paper.
function countedTickets_(rows, removed, removedStays, removedPapers) {
  return rows.filter(function (r) {
    return cellText_(r.id) !== "" && cellText_(r.gone) !== "yes" && !onRemoved_(r, removed, removedStays, removedPapers);
  });
}

function liveTickets_() {
  return countedTickets_(readTable_("Tickets"), removedStops_(readTable_("Stops")), removedStays_(), removedPapers_());
}

// Whether one more live picture fits where t is (its stop, or its stay): the
// refusal, or null. live: the pictures that count. The 8 is per viewer (issue
// 125): on a place, the pictures for everyone plus a person's own are at most
// 8 for every person, so a picture for everyone counts against all of them
// and a picture for one person against that person only.
function ticketRoomRefusal_(live, t) {
  var here = live.filter(function (r) {
    if (t.paper) return cellText_(r.paper) === t.paper;
    if (cellText_(r.paper) !== "") return false;
    return t.stay ? cellText_(r.stay) === t.stay : cellText_(r.stay) === "" && cellText_(r.stop) === t.stop;
  });
  var all = 0;
  var own = {};
  here.forEach(function (r) {
    var w = cellText_(r.who);
    if (w === "") all += 1;
    else own[w] = (own[w] || 0) + 1;
  });
  var load = all;
  if (t.who) load += own[t.who] || 0;
  else Object.keys(own).forEach(function (w) { load = Math.max(load, all + own[w]); });
  if (load >= TICKET_LIMITS.perStop) return err_("bad_input", t.paper ? MSG_.ticketsPerPaper : t.stay ? MSG_.ticketsPerStay : MSG_.ticketsPerStop);
  return null;
}

// Deletes TicketData rows whose ticket no Tickets row names (a failed add's), bottom up.
function sweepTicketChunks_(known) {
  var ids = columnValues_("TicketData", "ticket");
  var gone = [];
  for (var i = 0; i < ids.length; i++) {
    var t = cellText_(ids[i]);
    if (t === "" || !Object.prototype.hasOwnProperty.call(known, t)) gone.push(i + 2);
  }
  if (gone.length) deleteRowsAt_("TicketData", gone);
}

// { ticket: { id, stop, who, seat, page, mime, w, h, data } } -> { ticket, logId }.
function addTicket_(args, ctx) {
  if (ctx.via === "claude") return err_("bad_input", MSG_.claudeTicket);
  if (!ticketsReady_()) return err_("needs_migrate", MSG_.needsMigrate);
  // The id first (fix round 1, I5): a phone that no longer holds a picture's
  // data can still resend its add to learn whether it landed.
  var given = isObj_(args.ticket) ? args.ticket : null;
  if (!given || typeof given.id !== "string" || !ID_RE_.test(given.id)) return err_("bad_input", "That ticket picture has a bad id.");
  var all = readTable_("Tickets");
  var known = {};
  var existing = null;
  all.forEach(function (r) {
    var id = cellText_(r.id);
    if (id === "") return;
    known[id] = true;
    if (id === given.id) existing = r;
  });
  if (existing) return ok_({ ticket: ticketFromRow(existing), logId: firstLogId_("ticket", given.id, "add") }, rev_());
  if (given.data === undefined || given.data === null) return err_("not_found", MSG_.ticketNeverSent);
  var v = validateTicket(given, ctx.names);
  if (!v.ok) return err_("bad_input", v.message);
  var t = v.value;
  // The tie (from) is the owner's phone's own mark: another traveller's is refused, nothing stored.
  if (t.from !== "" && !ctx.owner) return err_("bad_input", MSG_.listOwnerOnly.replace("{owner}", peopleNames_()[0] || "the trip’s organiser"));
  // On a stay (its booking): the Sheet needs the stay column first, and the stay has to be there.
  var placeTitle;
  var stops = readTable_("Stops");
  if (t.paper !== "") {
    // On a paper (issue #94): the Sheet needs the tab and the paper column first, and the paper has to be there.
    if (!papersReady_() || !hasColumn_("Tickets", "paper")) return err_("needs_migrate", MSG_.needsMigrate);
    var paperRow = findPlanRow_(planKind_("paper"), t.paper);
    if (!paperRow || cellSet_(paperRow.deleted_at)) return err_("not_found", MSG_.noPaper);
    placeTitle = cellText_(paperRow.title);
  } else if (t.stay !== "") {
    if (!hasColumn_("Tickets", "stay")) return err_("needs_migrate", MSG_.needsMigrate);
    var stayRow = findPlanRow_(planKind_("stay"), t.stay);
    if (!stayRow || cellSet_(stayRow.deleted_at)) return err_("not_found", MSG_.noStay);
    placeTitle = cellText_(stayRow.name);
  } else {
    var stopRow = findPlanRow_(planKind_("stop"), t.stop, stops);
    if (!stopRow || cellSet_(stopRow.deleted_at)) return err_("not_found", MSG_.noStop);
    placeTitle = cellText_(stopRow.title);
  }
  var live = countedTickets_(all, removedStops_(stops), removedStays_(), removedPapers_());
  // From the list (auto-add): a second live picture of the same line, page,
  // person and place (a connection's other leg is another stop) is refused
  // under the lock, so two phones, or a run repeated after a lost reply,
  // never add it twice. (A repeat whose answer moved it to another stop is no
  // longer a twin: it is a picture on that stop.)
  if (t.from !== "") {
    if (!hasColumn_("Tickets", "planner_id")) return err_("needs_migrate", MSG_.needsMigrate);
    var twice = live.some(function (r) { return cellText_(r.planner_id) === t.from && cellNum_(r.page) === t.page && cellText_(r.who) === t.who && cellText_(r.stop) === t.stop && cellText_(r.stay) === t.stay && cellText_(r.paper) === t.paper; });
    if (twice) return err_("bad_input", MSG_.listTwice);
  }
  if (live.length >= TICKET_LIMITS.perTrip) return err_("bad_input", MSG_.ticketsPerTrip);
  var full = ticketRoomRefusal_(live, t);
  if (full) return full;

  sweepTicketChunks_(known);
  var chunks = ticketChunks(t.data);
  appendObjs_("TicketData", chunks.map(function (c, i) { return { ticket: t.id, n: String(i), data: c }; }));
  var row = {
    id: t.id, stop: t.stop, who: t.who, seat: t.seat, page: String(t.page), mime: t.mime, w: String(t.w), h: String(t.h),
    size: String(t.data.length), chunks: String(chunks.length), by: ctx.actor, at: nowIso_(), gone: "",
  };
  if (t.from !== "") row.planner_id = t.from;
  if (t.stay !== "") row.stay = t.stay;
  if (t.paper !== "") row.paper = t.paper;
  // A booking page: the Sheet needs the role column first; a ticket (the default) is added as before.
  if (t.role !== "") {
    if (!hasColumn_("Tickets", "role")) return err_("needs_migrate", MSG_.needsMigrate);
    row.role = t.role;
  }
  var saved = ticketFromRow(appendObj_("Tickets", row, true));
  var after = ticketSnap_(saved, placeTitle);
  var log = appendLog_(ctx, "add", "ticket", t.id, summarize("add", "ticket", null, after), null, after);
  return ok_({ ticket: saved, logId: log.id }, bumpRev_());
}

// ---- tickets from the planner's list (auto-add) ----
// listTickets { force } -> { rows, files, at, stored }: the planner's Tickets
// tab (listRowsFrom: only the columns the phone matches with) and the desk's
// list of the ticket files (deskFilesFrom: handles, never a Drive id). The
// desk is asked at most once in 10 minutes unless forced, and never twice in
// 30 seconds (LIST_TICKETS_AT); between, its last list comes from the script
// cache (stored: true), the planner is read afresh. listTicketFile { handle }
// -> { handle, name, mime, data }: one file's bytes, one per request.
var LIST_GAP_MS_ = 10 * 60 * 1000;
var LIST_FORCE_GAP_MS_ = 30 * 1000;
var LIST_CACHE_KEY_ = "LIST_TICKET_FILES";
var LIST_CACHE_S_ = 600;

// The trip's first person on their own key (the owner's own key).
function ownerOnly_(holder) {
  var owner = peopleNames_()[0];
  return !!holder && holder.kind === "person" && !!owner && holder.name === owner;
}

// ---- links from the owner's phone (issue 92) ----
// The phone makes the key and sends its SHA-256 only: a key is never in a
// request, a reply, the Log, the cache or a property here. Callers have
// passed ownerOnly_ (dispatch_). A hash never goes out in full, only its mark
// (linkMark), which also says which link a change was planned against (was).

// New links in any 24 hours. A cancel is neither counted nor stopped: it needs
// a link to take away, and the owner must always be able to.
var LINK_CHANGES_MAX_ = 12;

// PERSON_KEYS as it stands, every entry in it, usable or not (its own keys
// only are ever looked at). Throws when it can't be read.
function rawPersonKeys_() {
  var raw = getProp_(PERSON_KEYS_PROP_);
  if (!personKeysReadable(raw)) throw new Error("PERSON_KEYS is not readable");
  return raw ? JSON.parse(raw) : {};
}

// The mark of this name's entry among `rawKeys`, as its own entry only.
function markOf_(rawKeys, name) {
  return linkMark(hasLink_(rawKeys, name) ? rawKeys[name] : undefined);
}

// Who has a link: { people: [{ name, self, mark, at, opened }], left:
// [{ name, mark }] (entries for names not on the trip any more), room }.
function links_(holder) {
  var rawKeys = rawPersonKeys_();
  var keys = personKeys_();
  var viewers = viewerKeys_();
  var seen = seenFrom(getProp_("SEEN"));
  var names = peopleNames_();
  var trip = tripInfo_();
  var tz = trip.tz || "Asia/Tokyo";
  // Opened on the link they have: a first open dated before the link was made was of an older one.
  var openedOf = function (name) {
    if (!hasLink_(seen, name)) return "";
    var at = hasLink_(keys, name) ? keys[name].at : "";
    var made = at ? seenDay(dayIn_(at, "America/Toronto"), dayIn_(at, tz), trip.start) : "";
    return seen[name].o >= made ? seen[name].o : "";
  };
  return ok_({
    people: names.map(function (name) {
      return {
        name: name, self: name === holder.name, mark: markOf_(rawKeys, name),
        at: hasLink_(keys, name) ? keys[name].at : "",
        opened: openedOf(name),
      };
    }),
    left: Object.keys(rawKeys).filter(function (name) { return names.indexOf(name) === -1; }).map(function (name) {
      return { name: name, mark: markOf_(rawKeys, name) };
    }),
    room: Math.max(0, LINK_CHANGES_MAX_ - linkChangesKept(getProp_("LINK_CHANGES"), nowIso_()).length),
    // Look-only links (issue 103), in the order stored; never among people or left.
    home: Object.keys(viewers).map(function (name) { return { name: name, mark: linkMark(viewers[name]), at: viewers[name].at }; }),
    homeRoom: Math.max(0, VIEWERS_MAX_ - Object.keys(viewers).length),
  }, rev_());
}

// Whether `hash` already opens something: another person's entry, any
// look-only link (issue 103), the release check's key, the shared key, the
// Claude link or the ticket desk.
function linkHashTaken_(hash, keys, name) {
  var taken = Object.keys(keys).some(function (n) { return n !== name && sameKey(hash, keys[n].hash); });
  var viewers = viewerKeys_();
  if (Object.keys(viewers).some(function (n) { return sameKey(hash, viewers[n].hash); })) taken = true;
  if (typeof CHECK_KEY_HASH === "string" && sameKey(hash, CHECK_KEY_HASH)) taken = true;
  ["TRIP_KEY", "CLAUDE_TOKEN", "TICKET_DESK_KEY"].forEach(function (prop) {
    var secret = getProp_(prop);
    if (secret && sameKey(hash, sha256Hex_(secret))) taken = true;
  });
  return taken;
}

// Gives `name` the link whose key has this SHA-256; their old one is refused
// from the next request on. The same hash again changes nothing and answers
// ok (a lost reply, a second tap), before `was` is looked at. A hash that was
// taken off, from anyone, is never taken again (LINK_SPENT): a request that
// arrives late brings nothing back; while that list can't be read no link is
// given at all. Only this name's entry is written: another person's, even a
// damaged one, stays as it is. The History line comes first: a change can
// fail with a line, never be made without one.
function setLink_(args, holder) {
  var name = args.name, hash = args.hash, was = args.was;
  if (!linkableName_(name)) return err_("bad_input", MSG_.badRequest);
  if (peopleNames_().indexOf(name) === -1) return err_("not_found", MSG_.noPerson);
  if (name === holder.name) return err_("bad_input", MSG_.linkOwn);
  if (!linkHashOk(hash) || typeof was !== "string") return err_("bad_input", MSG_.badRequest);
  return withLock_(function () {
    var rawKeys = rawPersonKeys_();
    var keys = personKeys_();
    if (hasLink_(keys, name) && sameKey(hash, keys[name].hash)) {
      return ok_({ name: name, mark: markOf_(rawKeys, name), at: keys[name].at, already: true }, rev_());
    }
    if (markOf_(rawKeys, name) !== was) return err_("stale", MSG_.linkMoved);
    var spent = linkSpentFrom(getProp_(LINK_SPENT_PROP_));
    if (spent === null) return err_("bad_input", MSG_.linkSpentBad);
    if (spent.some(function (e) { return e.m === linkMark({ hash: hash }); })) return err_("stale", MSG_.linkMoved);
    if (linkHashTaken_(hash, keys, name)) return err_("bad_input", MSG_.badRequest);
    var now = nowIso_();
    var kept = linkChangesKept(getProp_("LINK_CHANGES"), now);
    if (kept.length >= LINK_CHANGES_MAX_) return err_("limit", MSG_.linkLimit);
    appendLog_({ actor: holder.name, via: "app" }, "new", "link", name, "gave " + name + " a new link", null, null);
    setProp_("LINK_CHANGES", JSON.stringify(kept.concat([now])));
    rawKeys[name] = { hash: hash, at: now };
    setPersonKeys_(rawKeys);
    return ok_({ name: name, mark: linkMark(rawKeys[name]), at: now }, rev_());
  });
}

// Takes a link away: `name` is on the trip, or left over from someone who was.
function cancelLink_(args, holder) {
  var name = args.name, was = args.was;
  if (typeof name !== "string") return err_("bad_input", MSG_.badRequest);
  if (name === holder.name) return err_("bad_input", MSG_.linkOwn);
  if (peopleNames_().indexOf(name) === -1 && personKeyNamesAll_().indexOf(name) === -1) return err_("not_found", MSG_.noPerson);
  if (typeof was !== "string") return err_("bad_input", MSG_.badRequest);
  return withLock_(function () {
    var rawKeys = rawPersonKeys_();
    if (!hasLink_(rawKeys, name)) return ok_({ name: name, had: false }, rev_());
    if (markOf_(rawKeys, name) !== was) return err_("stale", MSG_.linkMoved);
    appendLog_({ actor: holder.name, via: "app" }, "cancel", "link", name, "cancelled " + name + "’s link", null, null);
    delete rawKeys[name];
    setPersonKeys_(rawKeys);
    return ok_({ name: name, had: true }, rev_());
  });
}

// Read the nightly comparison without a trip lock or a History entry.
function planDiffs_(args) {
  if (args.force !== undefined && typeof args.force !== "boolean") return err_("bad_input", MSG_.badRequest);
  if (!deskReady_()) return err_("no_desk", "The planner check desk is not set up.");
  var stamp = nowIso_();
  var previous = getProp_("PLAN_DIFFS_AT");
  var age = Date.parse(stamp) - Date.parse(previous || "");
  if (age >= 0 && age < (args.force === true ? LIST_FORCE_GAP_MS_ : 300000)) {
    try {
      var cached = JSON.parse(cacheGet_("PLAN_DIFFS_" + previous) || "null");
      if (cached) return ok_(cached, rev_());
    } catch (e) {
      // A missing or unreadable cache may be filled on the next allowed look.
    }
    if (age < LIST_FORCE_GAP_MS_) return err_("too_soon", "Wait a moment before checking the planner again.");
  }
  setProp_("PLAN_DIFFS_AT", stamp);
  var answer = deskPost_({ action: "plannercheck" });
  if (!answer) return err_("desk_unreachable", "The planner check desk could not be reached.");
  if (answer.ok === false) return err_("desk_refused", "The desk refused the planner check.");
  var checked = planDiffsFrom(answer);
  if (!checked) return err_("desk_invalid", "The planner check did not come through properly.");
  try {
    cachePut_("PLAN_DIFFS_" + stamp, JSON.stringify(checked), 300);
  } catch (e) {
    // A large comparison is still returned when it does not fit in the cache.
  }
  return ok_(checked, rev_());
}

// ---- look-only links from the owner's phone (issue 103) ----
// setLink_ and cancelLink_ line for line, on VIEWER_KEYS. Callers have passed
// ownerOnly_ and the LINKS_PHONE switch (dispatch_).

// Whether `hash` already opens something other than this viewer's own entry:
// any person's link, another viewer's, the release check's key, the shared
// key, the Claude link or the ticket desk.
function viewerHashTaken_(hash, viewers, name) {
  var people = personKeys_();
  var taken = Object.keys(people).some(function (n) { return sameKey(hash, people[n].hash); });
  if (Object.keys(viewers).some(function (n) { return n !== name && sameKey(hash, viewers[n].hash); })) taken = true;
  if (typeof CHECK_KEY_HASH === "string" && sameKey(hash, CHECK_KEY_HASH)) taken = true;
  ["TRIP_KEY", "CLAUDE_TOKEN", "TICKET_DESK_KEY"].forEach(function (prop) {
    var secret = getProp_(prop);
    if (secret && sameKey(hash, sha256Hex_(secret))) taken = true;
  });
  return taken;
}

// { name, hash, was } -> { name, mark, at } (already: true for the same hash again).
function setViewer_(args, holder) {
  var name = args.name, hash = args.hash, was = args.was;
  if (!viewerNameOk(name, peopleNames_())) return err_("bad_input", MSG_.viewerName);
  if (!linkHashOk(hash) || typeof was !== "string") return err_("bad_input", MSG_.badRequest);
  return withLock_(function () {
    var viewers = viewerKeys_();
    if (hasLink_(viewers, name) && sameKey(hash, viewers[name].hash)) {
      return ok_({ name: name, mark: linkMark(viewers[name]), at: viewers[name].at, already: true }, rev_());
    }
    if (linkMark(hasLink_(viewers, name) ? viewers[name] : undefined) !== was) return err_("stale", MSG_.linkMoved);
    var spent = linkSpentFrom(getProp_(LINK_SPENT_PROP_));
    if (spent === null) return err_("bad_input", MSG_.linkSpentBad);
    if (spent.some(function (e) { return e.m === linkMark({ hash: hash }); })) return err_("stale", MSG_.linkMoved);
    if (viewerHashTaken_(hash, viewers, name)) return err_("bad_input", MSG_.badRequest);
    if (!hasLink_(viewers, name) && Object.keys(viewers).length >= VIEWERS_MAX_) return err_("limit", MSG_.viewerLimit);
    var now = nowIso_();
    var kept = linkChangesKept(getProp_("LINK_CHANGES"), now);
    if (kept.length >= LINK_CHANGES_MAX_) return err_("limit", MSG_.linkLimit);
    appendLog_({ actor: holder.name, via: "app" }, "new", "link", name, "gave " + name + " a look-only link", null, null);
    setProp_("LINK_CHANGES", JSON.stringify(kept.concat([now])));
    viewers[name] = { hash: hash, at: now };
    setViewerKeys_(viewers);
    return ok_({ name: name, mark: linkMark(viewers[name]), at: now }, rev_());
  });
}

// { name, was } -> { name, had }. Never counted, never stopped by the day's cap.
function cancelViewer_(args, holder) {
  var name = args.name, was = args.was;
  if (!linkableName_(name) || typeof was !== "string") return err_("bad_input", MSG_.badRequest);
  return withLock_(function () {
    var viewers = viewerKeys_();
    if (!hasLink_(viewers, name)) return ok_({ name: name, had: false }, rev_());
    if (linkMark(viewers[name]) !== was) return err_("stale", MSG_.linkMoved);
    appendLog_({ actor: holder.name, via: "app" }, "cancel", "link", name, "cancelled " + name + "’s look-only link", null, null);
    delete viewers[name];
    setViewerKeys_(viewers);
    return ok_({ name: name, had: true }, rev_());
  });
}

function cachedDeskFiles_() {
  try {
    var v = JSON.parse(cacheGet_(LIST_CACHE_KEY_) || "null");
    return v && Array.isArray(v.files) ? deskFilesFrom({ ok: true, files: v.files }) : null;
  } catch (e) {
    return null;
  }
}

function listTickets_(args) {
  if (args.force !== undefined && typeof args.force !== "boolean") return err_("bad_input", MSG_.badRequest);
  if (!plannerId_()) return err_("no_planner", MSG_.noPlanner);
  if (!ticketsReady_() || !hasColumn_("Tickets", "planner_id")) return err_("needs_migrate", MSG_.needsMigrate);
  if (!deskReady_()) return err_("no_desk", MSG_.noDesk);
  var rows;
  try {
    rows = plannerTab_("Tickets");
  } catch (e) {
    return err_("planner_unreadable", MSG_.plannerUnreadable);
  }
  if (rows === null) return err_("planner_columns", MSG_.noListTab);
  var read = listRowsFrom(rows, tripYear_());
  if (read.missing) return err_("planner_columns", read.missing);
  var last = getProp_("LIST_TICKETS_AT") || "";
  var since = Date.parse(nowIso_()) - Date.parse(last);
  var files = null;
  if (since >= 0 && (since < LIST_FORCE_GAP_MS_ || (args.force !== true && since < LIST_GAP_MS_))) files = cachedDeskFiles_();
  var stored = files !== null;
  var at = last;
  // Never twice in 30 seconds, even with no list in the cache (too big, or dropped): the phone is told to wait.
  if (files === null && since >= 0 && since < LIST_FORCE_GAP_MS_) return err_("bad_input", MSG_.listTooSoon);
  if (files === null) {
    var answer = deskPost_({ action: "tickets" });
    if (answer && answer.ok === false && answer.why === "no folder") return err_("no_desk", MSG_.noDesk);
    files = deskFilesFrom(answer);
    if (files === null) return err_("desk_unreachable", MSG_.deskUnreachable);
    at = nowIso_();
    setProp_("LIST_TICKETS_AT", at);
    try {
      cachePut_(LIST_CACHE_KEY_, JSON.stringify({ at: at, files: files }), LIST_CACHE_S_);
    } catch (e) {
      // too big for the cache: the next look asks the desk again
    }
  }
  return ok_({ rows: read.rows, files: files, at: at, stored: stored }, rev_());
}

function listTicketFile_(args) {
  var h = args.handle;
  if (typeof h !== "string" || !DESK_HANDLE_RE_.test(h)) return err_("bad_input", MSG_.badRequest);
  if (!deskReady_()) return err_("no_desk", MSG_.noDesk);
  var answer = deskPost_({ action: "ticketFile", h: h });
  var why = answer && answer.ok === false ? answer.why : "";
  if (why === "too big") return err_("too_big", MSG_.listFileTooBig);
  if (why === "not found" || why === "bad request") return err_("not_found", MSG_.listFileGone);
  var file = deskFileFrom(answer, h);
  if (!file) return err_("desk_unreachable", MSG_.deskUnreachable);
  return ok_({ handle: h, name: file.name, mime: file.mime, data: file.data }, rev_());
}

// { id } -> { id, mime, data }: the chunks joined in order. Refused for a removed or unknown one.
function ticket_(args) {
  if (!ticketsReady_()) return err_("needs_migrate", MSG_.needsMigrate);
  var id = idArg_(args);
  if (!id) return err_("bad_input", MSG_.badId);
  var row = findRow_("Tickets", id);
  if (!row || cellText_(row.gone) === "yes") return err_("not_found", MSG_.noTicket);
  var t = ticketFromRow(row);
  var ids = columnValues_("TicketData", "ticket");
  var at = [];
  for (var i = 0; i < ids.length; i++) if (cellText_(ids[i]) === id) at.push(i + 2);
  var ns = cellsAt_("TicketData", "n", at);
  var parts = cellsAt_("TicketData", "data", at);
  var cells = at.map(function (r, k) { return { n: ns[k], data: parts[k] }; });
  var data = joinTicketChunks(cells, t.chunks, t.size);
  if (data === null) return err_("not_found", MSG_.noTicket);
  return ok_({ id: id, mime: t.mime, data: data }, rev_());
}

function stopTitle_(stopId) {
  var row = findPlanRow_(planKind_("stop"), stopId);
  return row ? cellText_(row.title) : "";
}

// The name History gives a picture's place: its paper's or stay's name, or its stop's title.
function ticketPlaceTitle_(t) {
  if (t.paper) {
    var paper = papersReady_() ? findPlanRow_(planKind_("paper"), t.paper) : null;
    return paper ? cellText_(paper.title) : "";
  }
  if (t.stay) {
    var row = findPlanRow_(planKind_("stay"), t.stay);
    return row ? cellText_(row.name) : "";
  }
  return stopTitle_(t.stop);
}

function removeTicket_(args, ctx) {
  if (ctx.via === "claude") return err_("bad_input", MSG_.claudeTicket);
  if (!ticketsReady_()) return err_("needs_migrate", MSG_.needsMigrate);
  var id = idArg_(args);
  if (!id) return err_("bad_input", MSG_.badId);
  var row = findRow_("Tickets", id);
  if (!row) return err_("not_found", MSG_.noTicket);
  var cur = ticketFromRow(row);
  if (cur.gone) return ok_({ ticket: cur, logId: null }, rev_());
  var saved = ticketFromRow(updateById_("Tickets", id, { gone: "yes" }));
  var title = ticketPlaceTitle_(cur);
  var log = appendLog_(ctx, "remove", "ticket", id, summarize("remove", "ticket", ticketSnap_(cur, title), ticketSnap_(saved, title)), ticketSnap_(cur, title), ticketSnap_(saved, title));
  return ok_({ ticket: saved, logId: log.id }, bumpRev_());
}

// setTicketRole { id, role } -> { ticket, logId }: a picture on a stop marked
// a booking page ("booking") or a ticket (""). Never through Claude, never on
// a stay's picture (that is its booking already). The same role again changes
// nothing (logId null, no rev bump). Logged as an edit, undoable.
function setTicketRole_(args, ctx) {
  if (ctx.via === "claude") return err_("bad_input", MSG_.claudeTicket);
  if (!ticketsReady_() || !hasColumn_("Tickets", "role")) return err_("needs_migrate", MSG_.needsMigrate);
  var id = idArg_(args);
  if (!id) return err_("bad_input", MSG_.badId);
  var role = ticketRole_(args.role);
  if (role === null) return err_("bad_input", TICKET_ROLE_BAD_);
  var row = findRow_("Tickets", id);
  if (!row) return err_("not_found", MSG_.noTicket);
  var cur = ticketFromRow(row);
  if (cur.gone) return err_("not_found", MSG_.noTicket);
  if (cur.stay) return err_("bad_input", "A stay’s pictures are its booking already.");
  if (cur.paper) return err_("bad_input", "A paper’s pictures are never a booking.");
  if ((cur.role || "") === role) return ok_({ ticket: cur, logId: null }, rev_());
  var saved = ticketFromRow(updateById_("Tickets", id, { role: role }));
  var title = ticketPlaceTitle_(cur);
  var before = ticketSnap_(cur, title);
  var after = ticketSnap_(saved, title);
  var log = appendLog_(ctx, "edit", "ticket", id, summarize("edit", "ticket", before, after), before, after);
  return ok_({ ticket: saved, logId: log.id }, bumpRev_());
}

// Whether a logged change to a picture was a change of its kind (setTicketRole,
// or an undo of one): it is put back by kind, and whether it is removed is left alone.
function roleChange_(entry) {
  if (entry.action === "edit") return true;
  var b = entry.before, a = entry.after;
  return entry.action === "undo" && !!b && !!a && (b.gone === true) === (a.gone === true) && (b.role || "") !== (a.role || "");
}

// Undoing an add or a remove (or an undo) puts the picture where the entry
// found it: removed, or back. Coming back, it still has to fit on its stop (or stay).
// Undoing a change of kind (or an undo of one) puts the kind back.
function undoTicket_(entry, rows, ctx) {
  if (ctx.via === "claude") return err_("bad_input", MSG_.claudeTicket);
  if (entry.undoneBy !== null) return err_("stale", MSG_.undone);
  if (!canUndo(entry, rows.map(logShape_))) return err_("stale", MSG_.newer);
  if (!entry.after) return err_("stale", MSG_.cantUndo);
  if (!ticketsReady_()) return err_("needs_migrate", MSG_.needsMigrate);
  var row = findRow_("Tickets", entry.ref);
  if (!row) return err_("not_found", MSG_.noTicket);
  var cur = ticketFromRow(row);
  if (roleChange_(entry)) {
    if (!hasColumn_("Tickets", "role")) return err_("needs_migrate", MSG_.needsMigrate);
    if (cur.gone) return err_("not_found", MSG_.noTicket);
    var back = ticketFromRow(updateById_("Tickets", entry.ref, { role: (entry.before && entry.before.role) || "" }));
    var rtitle = ticketPlaceTitle_(cur) || cellText_(entry.after.stopTitle);
    var rlog = appendLog_(ctx, "undo", "ticket", entry.ref, "undid: " + entry.summary, ticketSnap_(cur, rtitle), ticketSnap_(back, rtitle), entry.id);
    updateById_("Log", entry.id, { undone_by: rlog.id });
    var rshown = logShape_(rlog);
    rshown.canUndo = true;
    return ok_({ entry: rshown, logId: rlog.id, ticket: back }, bumpRev_());
  }
  var gone = entry.before ? entry.before.gone === true : true;
  if (!gone && cur.gone) {
    var others = liveTickets_();
    if (others.length >= TICKET_LIMITS.perTrip) return err_("bad_input", MSG_.ticketsPerTrip);
    var full = ticketRoomRefusal_(others, { stop: cur.stop, stay: cur.stay || "", paper: cur.paper || "", who: cur.who || "" });
    if (full) return full;
  }
  var saved = ticketFromRow(updateById_("Tickets", entry.ref, { gone: gone ? "yes" : "" }));
  var title = ticketPlaceTitle_(cur) || cellText_(entry.after.stopTitle);
  var log = appendLog_(ctx, "undo", "ticket", entry.ref, "undid: " + entry.summary, ticketSnap_(cur, title), ticketSnap_(saved, title), entry.id);
  updateById_("Log", entry.id, { undone_by: log.id });
  var shown = logShape_(log);
  shown.canUndo = true;
  return ok_({ entry: shown, logId: log.id, ticket: saved }, bumpRev_());
}

// ---- undo ----

// Whether a logged change moved an item's coordinates (both sides known and different).
function movedCoords_(entry) {
  var b = entry.before, a = entry.after;
  if (!b || !a || b.lat === undefined || a.lat === undefined) return false;
  return b.lat !== a.lat || b.lng !== a.lng;
}

// Whether a logged change changed one field (both sides known and different).
function changedIn_(entry, key) {
  var b = entry.before, a = entry.after;
  if (!b || !a || b[key] === undefined || a[key] === undefined) return false;
  return JSON.stringify(b[key]) !== JSON.stringify(a[key]);
}

function undo_(args, ctx) {
  var raw = args.logId;
  var logId = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  if (!isFinite(logId)) return err_("bad_input", MSG_.badLogId);
  var rows = logRows_();
  var row = null;
  for (var i = 0; i < rows.length; i++) if (Number(rows[i].id) === logId) { row = rows[i]; break; }
  if (!row) return err_("not_found", MSG_.noLog);

  var entry = parseLogRow(row);
  if (entry.kind === "picture") return undoPicture_(entry, rows, ctx);
  if (entry.kind === "todo") return undoTodo_(entry, rows, ctx);
  if (entry.kind === "stamp") return undoStamp_(entry, rows, ctx);
  if (entry.kind === "ticket") return undoTicket_(entry, rows, ctx);
  var plan = planKind_(entry.kind);
  if (entry.kind !== "expense" && entry.kind !== "payment" && !plan) return err_("stale", MSG_.cantUndo);
  if (entry.kind === "paper" && args.papers !== true) return err_("bad_input", MSG_.paperUndoOld);
  if (entry.undoneBy !== null) return err_("stale", MSG_.undone);
  if (!canUndo(entry, rows.map(logShape_))) return err_("stale", MSG_.newer);
  if (!entry.before && !entry.after) return err_("stale", MSG_.cantUndo);

  var isExpense = entry.kind === "expense";
  var tab = isExpense ? "Expenses" : "Settlements";
  var curRow = plan ? findPlanRow_(plan, entry.ref) : findRow_(tab, entry.ref);
  if (!curRow) return err_("not_found", plan ? plan.missing : isExpense ? MSG_.noExpense : MSG_.noPayment);
  var target = undoTarget(entry);
  var cur, patch, saved;
  // Every editable column plus deleted_at / removed_at; never added_by/at or stamped_by/at,
  // and a rate only as the edit that gave a line its first rate (#119, below).
  // An item that is already marked keeps its original timestamp (undefined is not written).
  // A plan item writes back every field that differs from now, blanks included.
  if (plan) {
    cur = plan.fromRow(curRow);
    patch = changedCols_(plan, cur, target);
    // Coordinates are written back only when that change itself moved them:
    // an older entry (or one from before locate ran) must not wipe them.
    if (!movedCoords_(entry)) {
      delete patch.lat;
      delete patch.lng;
      // But a restored place, address or city is not where the coordinates now
      // are (locate may have found the new one since): clear them so locate asks again.
      var posCols = { stop: ["place"], stay: ["address_jp", "place"], day: ["city"] }[entry.kind] || [];
      if (posCols.some(function (c) { return patch[c] !== undefined; })) {
        patch.lat = "";
        patch.lng = "";
      }
    }
    // Self check-in and how to get in (#136, fix round 1 I1) are written back
    // only when that change itself changed them: a door code typed in the
    // Sheet by hand (no Log row) must not be wiped by the undo of an older,
    // unrelated change to the stay.
    if (entry.kind === "stay") {
      if (!changedIn_(entry, "selfCheckin")) delete patch.self_checkin;
      if (!changedIn_(entry, "entry")) delete patch.entry;
    }
    // A stop's ride line (2026-12-11) likewise: typed in the Sheet, never wiped
    // by the undo of an older change that did not change it.
    if (entry.kind === "stop" && !changedIn_(entry, "ride")) delete patch.ride;
    // A removed paper put back brings its pictures back: only when they fit in the trip's 120.
    if (entry.kind === "paper" && cur.deleted && !target.deleted) {
      var full = paperBackRefusal_(entry.ref);
      if (full) return full;
    }
    if (plan.deletable) patch.deleted_at = target.deleted ? (cur.deleted ? undefined : nowIso_()) : "";
    saved = writePlan_(plan, entry.ref, patch);
  } else if (isExpense) {
    cur = expenseFromRow(curRow);
    patch = expenseToRow(editableOf_(target));
    patch.deleted_at = target.deleted ? (cur.deleted ? undefined : nowIso_()) : "";
    // The rate an edit gave a line saved with none (#119) goes with that edit:
    // undone, the line has no rate again (held); that undo undone, it has it back.
    // A rate is otherwise never written by an undo.
    var wasRate = Number(target.rate) > 0 ? Number(target.rate) : 0;
    var nowRate = Number(cur.rate) > 0 ? Number(cur.rate) : 0;
    if (wasRate !== nowRate && (!wasRate || !nowRate)) patch.rate = wasRate || "";
    saved = expenseFromRow(updateById_(tab, entry.ref, patch));
  } else {
    cur = paymentFromRow(curRow);
    // An undo that puts a removed stamp back (the undo of a removal, or of the undo of a stamp)
    // is a payment again (#177): judged as setPaymentRemoved_ judges a put-back.
    if (cur.removed && !target.removed) {
      var over = putBackRefused_({ id: cur.id, from: target.from, to: target.to, cad: target.cad }, curRow.removed_at, ctx.names);
      if (over) return over;
    }
    patch = paymentToRow(paymentEditableOf_(target));
    patch.removed_at = target.removed ? (cur.removed ? undefined : nowIso_()) : "";
    saved = paymentFromRow(updateById_(tab, entry.ref, patch));
  }

  // The undo's own row: before is the undone change's after, except, for a
  // stay, self check-in and how to get in when that change did not change
  // them (#136, fix round 2 R1): those are the row's own, as the undo left
  // them, so undoing this undo never writes an old, empty code back over one
  // typed in the Sheet.
  var logBefore = entry.after || cur;
  if (entry.kind === "stay" && entry.after && cur) {
    logBefore = {};
    Object.keys(entry.after).forEach(function (k) { logBefore[k] = entry.after[k]; });
    if (!changedIn_(entry, "selfCheckin")) logBefore.selfCheckin = cur.selfCheckin;
    if (!changedIn_(entry, "entry")) logBefore.entry = cur.entry;
  }
  // The same for a stop's ride line: undoing this undo never writes an old line back.
  if (entry.kind === "stop" && entry.after && cur && !changedIn_(entry, "ride")) {
    logBefore = {};
    Object.keys(entry.after).forEach(function (k) { logBefore[k] = entry.after[k]; });
    logBefore.ride = cur.ride;
  }
  var log = appendLog_(ctx, "undo", entry.kind, entry.ref, "undid: " + entry.summary, logBefore, saved, entry.id);
  updateById_("Log", entry.id, { undone_by: log.id });
  var rev = bumpRev_();
  var shown = logShape_(log);
  shown.canUndo = true;
  var data = { entry: shown, logId: log.id };
  data[entry.kind] = saved;
  return ok_(data, rev);
}
