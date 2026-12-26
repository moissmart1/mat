// How `load` reads the Sheet, and the switch for it: the Script Property
// LOAD_READS. "fast": all its tabs in one go (tablesFor_, Actions.js), and
// neither its roll call (noteSeen_) nor the 20-second check's look at the plan
// (lookAtPlan_) holds up a save or waits long for one. Absent or anything
// else: all of it as version 107 did, call for call.
// Read with load's other properties on every request, so a change counts from
// the next load on; phones notice nothing but the time.
//
// Two actions, for scripts/load-reads.mjs, guarded as the optional section's
// admin actions are (wrappedAction_, Wrapped.js): the trip's first person on
// their own link, nobody else. Whoever else asks gets, byte for byte, what
// an action nobody knows gets (wrappedClosed_), and nothing is read for them.
// Neither takes the lock, writes a cell or a Log row, or moves the revision.
var LOAD_READS_ACTIONS_ = ["loadReads", "loadReadsCheck"];

// pre: what handleAs_ read already; pre.people is the whole People tab.
function loadReadsAction_(action, args, holder, pre) {
  // Anything but a plain yes, an error too, is a no.
  var owner = false;
  try {
    owner = wrappedView_(holder, pre) === "owner";
  } catch (e) {
    owner = false;
  }
  if (!owner) return wrappedClosed_(holder);
  return action === "loadReadsCheck" ? loadReadsCheck_() : loadReadsSwitch_(args);
}

// loadReads { to }: "on" or "off" sets the switch; without `to` it only says.
// -> { reads: "on" | "off" }, read back from the property.
function loadReadsSwitch_(args) {
  if (args.to !== undefined && args.to !== "on" && args.to !== "off") return err_("bad_input", MSG_.badRequest);
  if (args.to !== undefined) setProp_("LOAD_READS", args.to === "on" ? "fast" : "off");
  return ok_({ reads: getProp_("LOAD_READS") === "fast" ? "on" : "off" }, rev_());
}

// loadReadsCheck: every tab load reads, read both ways whatever the switch
// says, and compared cell by cell, kind and value. The new way is two ways: the
// Sheets API, and the built-in service for a tab the API can't vouch for or
// when it refuses; both must give what version 107's reading gives.
// -> { tabs: [{ tab, is: "same" | "different", way: "fast" | "slower",
//      columns }], moved, refused, reads, ms: { before, fast, slower } }
// columns: those with a date, a time or an error, which make a tab be read the
// slower way (none named: a header or a cell the API can't vouch for). moved: the revision moved
// while it read, so a difference may be somebody's save. refused: the API did
// not answer (or its minute was used up), so the fast way was not compared.
// ms: before is version 107's reading, slower the built-in service at one
// call a tab; that one runs last, on tabs Google has just handed out, so it can look
// quicker than it is. Never a cell's text, a row or a number out of the Sheet.
function loadReadsCheck_() {
  var from = rev_();
  var told = { refused: false };
  var t = [clockMs_()];
  var fast = {};
  if (tablesRoom_()) fast = readTables_(LOAD_TABS_, told);
  else told.refused = true;
  t.push(clockMs_());
  var before = LOAD_TABS_.map(function (tab) { return readTableOrNull_(tab, []); });
  t.push(clockMs_());
  var slower = LOAD_TABS_.map(function (tab) { return readTab_(tab); });
  t.push(clockMs_());
  var to = rev_();
  var objs = function (table) { return table ? table.rows.map(function (row) { return rowToObj(table.headers, row); }) : null; };
  var tabs = LOAD_TABS_.map(function (tab, i) {
    var has = Object.prototype.hasOwnProperty.call(fast, tab);
    var same = sameRows(before[i], objs(slower[i])) && (!has || sameRows(before[i], objs(fast[tab])));
    return { tab: tab, is: same ? "same" : "different", way: has ? "fast" : "slower", columns: has ? [] : slowColumns(tab, before[i]) };
  });
  return ok_({
    tabs: tabs, moved: from !== to, refused: told.refused, reads: getProp_("LOAD_READS") === "fast" ? "on" : "off",
    ms: { fast: t[1] - t[0], before: t[2] - t[1], slower: t[3] - t[2] },
  }, to);
}
