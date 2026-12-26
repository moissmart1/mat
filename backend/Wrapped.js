// The optional section: private content the owner puts up, kept in
// its own books (separate private spreadsheets the backend made
// itself at migrate, wrappedSetup_), never in the trip Sheet and never in this
// repository. Only a phone this file has checked is ever given any of it.
//
// Kept apart from everything else, as the Photo Desk (Photos.js):
// - No Log row, REV read and never moved, the trip Sheet never opened. No lock
//   either, but for one action, wrappedLink: the script lock, properties only.
// - Only the Sheets advanced service, under the existing spreadsheets scope
//   (no new permission). Every request first passes the minute's budget:
//   one count with the Photo Desk's (sheetsTake_, SHEETS_MINUTE), a part of
//   which is the Photo Desk's alone, so that it and the planner sync always
//   keep theirs of the shared quota. A Sheets error of
//   any kind is answered `busy`, never thrown.
// - What is read is kept in the script cache for six hours (wrappedKeep_), and
//   given from there only after every check that what a book gives passes.
// - Script Properties, none ever sent to a phone, logged or put in an error:
//   WRAPPED (the switch: "off", "owner" or "all"; absent or anything else is
//   off), WRAPPED_BOOKS (the books' ids), WRAPPED_LIVE (the pack that is up)
//   and WRAPPED_PREV (the one before it).
// - WRAPPED_LOCKS (Script Property): the keys of a pack's locked files on a
//   public host (js/wrappedlock.js), by its version. Given only in the answer
//   to `wrapped`, to a phone that asks for them and that this file has let in;
//   a look-only link gets one of the two. Never in load, a log or an error.
// - No code sets the switch to "all": the owner types that in by hand.
// - WRAPPED_LINKS (Script Property): the single links the owner has turned on in
//   Settings, a person's own or a look-only one, by name and mark. Under "owner"
//   they are let in too; nothing but wrappedLink writes it. A link that is
//   replaced starts off; another pack put up changes nothing in it.
// - The log gets a fixed word for what went wrong (wrappedReport_), never what
//   Sheets said: its text can quote a range, an id or a cell.

// What anyone the switch is open to may ask for, and what only the owner on
// their own link may (dispatch_ sends both here).
var WRAPPED_READ_ACTIONS_ = ["wrapped", "wrappedPieces"];
var WRAPPED_ADMIN_ACTIONS_ = ["wrappedHave", "wrappedPut", "wrappedPublish", "wrappedSwitch", "wrappedStatus", "wrappedClean", "wrappedLive", "wrappedLockPut", "wrappedLockTurn", "wrappedLockGet", "wrappedLinks", "wrappedLink"];
// Thrown inside this file only, and always caught here: the answer is busy.
var WRAPPED_BUSY_ = { wrappedBusy: true };

// Who is asking, from the holder alone: "owner" (the first person by order in
// the People rows read for this request), "person", "viewer" (a look-only
// link), or null: the shared key, the check key, the connector and anything
// else, who never get any of it.
function wrappedView_(holder, pre) {
  if (!holder) return null;
  if (holder.kind === "viewer") return "viewer";
  if (holder.kind !== "person") return null;
  var names = pre && pre.people ? namesOf_(pre.people) : [];
  return names.length && names[0] === holder.name ? "owner" : "person";
}

// The one rule of who may open the section, for load and for every read: the
// switch, and under "owner" also the links turned on one by one (WRAPPED_LINKS).
// holder.mark: which link of theirs the request came on (holderOf_); a holder
// with none is never listed.
function wrappedLetIn_(holder, view, props) {
  return wrappedOpen(wrappedSwitch(props.WRAPPED), view, wrappedListed(wrappedLinksFrom(props.WRAPPED_LINKS), view, holder.name, holder.mark));
}

// What load adds to the trip: { on: true, v, label, title } when the switch is
// open to this view and a pack is up, else null (the key is then absent,
// never "off"). props: load's one read of the properties. No Sheets call, and
// it never throws: a broken section never breaks a load.
function wrappedShown_(holder, view, props) {
  try {
    if (!view || !props || !wrappedLetIn_(holder, view, props)) return null;
    var live = wrappedLiveFrom(props.WRAPPED_LIVE);
    return live ? { on: true, v: live.v, label: live.label, title: live.title } : null;
  } catch (e) {
    wrappedReport_("wrappedShown_", e, []);
    return null;
  }
}

// What a holder gets who may not have it: exactly what dispatch_ answers them
// for an action nobody knows, so nothing says there is one.
function wrappedClosed_(holder) {
  return err_("bad_input", holder && holder.kind === "viewer" ? MSG_.viewOnly : MSG_.badAction);
}

// The second lock, behind dispatch_'s lists: it decides alone. An admin
// action is the owner's, whatever the switch says; a read needs the switch
// open to this view and a pack that is up.
// pre: what handleAs_ read already; pre.people is the whole People tab.
function wrappedAction_(action, args, holder, pre) {
  var closed = wrappedClosed_(holder);
  var ctx = null;
  try {
    var view = wrappedView_(holder, pre);
    var admin = WRAPPED_ADMIN_ACTIONS_.indexOf(action) !== -1;
    if (!view || (admin && view !== "owner")) return closed;
    var props = getProps_(["REV", "WRAPPED", "WRAPPED_BOOKS", "WRAPPED_LIVE", "WRAPPED_PREV", "WRAPPED_LOCKS", "WRAPPED_LINKS"]);
    var live = wrappedLiveFrom(props.WRAPPED_LIVE);
    if (!admin && (!live || !wrappedLetIn_(holder, view, props))) return closed;
    var books = wrappedBooksFrom(props.WRAPPED_BOOKS);
    var n = Number(props.REV);
    var locks = wrappedLocksFrom(props.WRAPPED_LOCKS);
    ctx = {
      view: view, name: view === "viewer" ? "" : holder.name, props: props, live: live,
      locks: locks, lock: (live && locks[live.v]) || null,
      books: books && books.length === WRAPPED_LIMITS.books + 1 ? books : null, room: 0,
      // REV is always set; when it is not, handleAs_ fills the rev in as for any answer.
      rev: props.REV !== null && props.REV !== "" && isFinite(n) && n >= 0 ? Math.floor(n) : undefined,
    };
  } catch (e) {
    wrappedReport_("wrappedAction_", e, []);
    return closed;
  }
  try {
    if (action === "wrapped") return wrappedManifest_(args, ctx);
    if (action === "wrappedPieces") return wrappedPieces_(args, ctx);
    // From here on only the owner (above).
    if (action === "wrappedSwitch") return wrappedSwitch_(args, ctx);
    if (action === "wrappedStatus") return wrappedStatus_(ctx);
    if (action === "wrappedLockTurn") return wrappedLockTurn_(args, ctx);
    if (action === "wrappedLockGet") return wrappedLockGet_(args, ctx);
    if (action === "wrappedLinks") return ok_(wrappedLinksSaid_(ctx.props, pre), ctx.rev);
    if (action === "wrappedLink") return wrappedLink_(args, ctx, pre);
    if (!ctx.books) return err_("needs_migrate", MSG_.needsMigrate);
    if (action === "wrappedHave") return wrappedHave_(args, ctx);
    if (action === "wrappedPut") return wrappedPut_(args, ctx);
    if (action === "wrappedPublish") return wrappedPublish_(args, ctx, namesOf_(pre.people));
    if (action === "wrappedLive") return wrappedLive_(args, ctx);
    if (action === "wrappedClean") return wrappedClean_(ctx);
    if (action === "wrappedLockPut") return wrappedLockPut_(args, ctx);
    return closed;
  } catch (e) {
    if (e !== WRAPPED_BUSY_) wrappedReport_(action, e, ctx.books);
    return err_("busy", MSG_.wrappedBusy);
  }
}

// Keeps n requests of this minute's budget for this answer, or throws busy
// when that many are not left (then nothing is asked of Sheets at all).
function wrappedRoom_(ctx, n) {
  if (!sheetsTake_("wrapped", n)) throw WRAPPED_BUSY_;
  ctx.room += n;
}

// One Sheets request: out of what wrappedRoom_ kept, else counted now; any
// error it throws is busy. No books (before migrate): busy too.
function wrappedCall_(ctx, fn) {
  if (!ctx.books) throw WRAPPED_BUSY_;
  if (ctx.room < 1) wrappedRoom_(ctx, 1);
  ctx.room -= 1;
  try {
    return fn();
  } catch (e) {
    wrappedReport_("wrappedCall_", e, ctx.books);
    throw WRAPPED_BUSY_;
  }
}

// Ranges of one book in one request -> the rows of each.
function wrappedGet_(ctx, book, ranges) {
  var res = wrappedCall_(ctx, function () {
    return Sheets.Spreadsheets.Values.batchGet(ctx.books[book], { ranges: ranges, valueRenderOption: "UNFORMATTED_VALUE" });
  });
  var vr = (res && res.valueRanges) || [];
  return ranges.map(function (r, i) { return (vr[i] && vr[i].values) || []; });
}

// The pack that is up, { pack, at }, from its row (one request); busy when
// the row is not whole. Its index (without the stills, unfiltered: every
// answer is filtered after it) is kept in the script cache for 6 hours, and
// beside it, for the list, all of it: in as many entries as the index says (whole).
function wrappedPack_(ctx) {
  var got = wrappedPackFrom(wrappedGet_(ctx, 0, ["Packs!A" + ctx.live.row + ":K" + ctx.live.row])[0][0], ctx.live.v);
  if (!got) {
    wrappedReport_("wrappedPack_", "the row is not whole", ctx.books);
    throw WRAPPED_BUSY_;
  }
  var whole = 0;
  try {
    var all = JSON.stringify({ pack: got.pack, at: got.at });
    var keys = wrappedWholeKeys_(ctx.live.v, Math.ceil(all.length / WRAPPED_LIMITS.keptChars));
    wrappedKeep_(keys, all);
    whole = keys.length;
  } catch (e) {
    // the list is read each time
  }
  try {
    cachePut_("wrap_ix_" + ctx.live.v, JSON.stringify({ row: ctx.live.row, whole: whole, pack: wrappedBare(got.pack), at: got.at }), WRAPPED_LIMITS.keptS);
  } catch (e) {
    // too big to keep, or no cache: read each time
  }
  return got;
}

function wrappedIndex_(ctx) {
  return wrappedIndexKept_(ctx) || wrappedPack_(ctx);
}
function wrappedIndexKept_(ctx) {
  try {
    var was = JSON.parse(cacheGet_("wrap_ix_" + ctx.live.v) || "null");
    if (was && was.row === ctx.live.row && was.pack && was.pack.v === ctx.live.v && was.at) return was;
  } catch (e) {
    // unreadable: read again
  }
  return null;
}
// All of it, the stills too, for the list.
function wrappedWhole_(ctx) {
  try {
    var ix = wrappedIndexKept_(ctx);
    var got = ix && wholeIn_(ix.whole, 1, 9) ? JSON.parse(wrappedKeptText_(wrappedWholeKeys_(ctx.live.v, ix.whole)) || "null") : null;
    if (got && got.pack && got.pack.v === ctx.live.v && got.at) return got;
  } catch (e) {
    // no cache, or unreadable: read again
  }
  return wrappedPack_(ctx);
}
function wrappedWholeKeys_(v, n) {
  var keys = [];
  for (var k = 0; k < n; k++) keys.push("wrap_l_" + v + "_" + k);
  return keys;
}

// wrapped { v, lead }: the pack as this view gets it, or { v, same: true }.
// lead: true, from a phone that will want the video: its first pieces come
// with the list (parts, as wrappedPieces gives them), a round trip saved. Not
// there to be had just now, the list comes without them.
// lock: true, from a phone that can open locked files: with a lock on for this
// pack either answer brings what this view gets of it (wrappedLockFor), and the
// list then no pieces. Without it the answer is as it was before there were any.
function wrappedManifest_(args, ctx) {
  var lock = args.lock === true ? wrappedLockFor(ctx.lock, ctx.view) : null;
  if (args.v === ctx.live.v) {
    var same = { v: ctx.live.v, same: true };
    if (lock) same.lock = lock;
    return ok_(same, ctx.rev);
  }
  var got = wrappedWhole_(ctx);
  var list = wrappedFor(got.pack, ctx.view, ctx.name, got.at);
  if (lock) list.lock = lock;
  else if (args.lead === true) {
    var want = got.at[got.pack.video.id].slice(0, WRAPPED_LIMITS.lead).map(function (p, n) { return [got.pack.video.id, n]; });
    var take = wrappedTake_(want, got, ctx);
    wrappedFill_(take, got, ctx);
    list.parts = wrappedParts_(take);
  }
  return ok_(list, ctx.rev);
}

// What was read is kept in the script cache for six hours, so the next phone's
// costs no Sheets request. Nothing is decided here: the switch, the version
// that is up, who asks and what they may have come from the properties and the
// index on every request, before this is reached. A text is its entries
// joined: 64 characters, the SHA-256 of the rest, then the rest. "" when an
// entry is gone, cut or changed. Piece by piece, a call to the cache each: it
// says of one value how big it may be, and nothing of a whole call.
function wrappedKeep_(keys, text) {
  var put = {};
  keys.forEach(function (k, i) {
    put[k] = (i ? "" : sha256Hex_(text)) + text.slice(i * WRAPPED_LIMITS.keptChars, (i + 1) * WRAPPED_LIMITS.keptChars);
  });
  cachePutAll_(put, WRAPPED_LIMITS.keptS);
}
function wrappedKeptText_(keys) {
  var got = cacheGetAll_(keys);
  if (!keys.every(function (k) { return typeof got[k] === "string"; })) return "";
  var all = keys.map(function (k) { return got[k]; }).join("");
  var text = all.slice(64);
  return sha256Hex_(text) === all.slice(0, 64) ? text : "";
}

function wrappedFromCache_(take, kept) {
  try {
    take.forEach(function (p) {
      var keys = kept[p.id + ":" + p.n];
      var data = keys ? wrappedKeptText_(keys) : "";
      if (data.length === p.chars) p.data = data;
    });
  } catch (e) {
    // no cache: read from the books
  }
}

function wrappedToCache_(pieces, kept) {
  try {
    pieces.forEach(function (p) {
      var keys = kept[p.id + ":" + p.n];
      if (keys && p.data !== null) wrappedKeep_(keys, p.data);
    });
  } catch (e) {
    // not kept: the next phone reads it from its book
  }
}

// The pack that was up (ctx.live), or the switch turned off here: what is kept
// of it is unreachable already (above), and makes room at once: two packs'
// entries for six hours would leave the app's own little. So with its index
// gone from the cache it is read again, for which who puts up another keeps a
// request of the minute. Best effort: they run out by themselves.
function wrappedForget_(ctx) {
  try {
    var ix = wrappedIndex_(ctx);
    var kept = wrappedKept(ix.at, ctx.live.v, ix.pack.extra);
    cacheDropAll_(Object.keys(kept).reduce(function (all, k) { return all.concat(kept[k]); }, wrappedWholeKeys_(ctx.live.v, 9)));
  } catch (e) {
    // as above
  }
}

// wrappedPieces { v, want: [[id, n], ...] } -> { v, parts: [[id, n, base64], ...] }
// in the order asked, up to answerChars characters a request (always at least
// one piece). What this view may not have, or is not there, is left out and
// nothing says why. busy: true beside parts: some of it is there and could not
// be read just now. An old v: { v, stale: true, parts: [] }.
function wrappedPieces_(args, ctx) {
  if (args.v !== ctx.live.v) return ok_({ v: ctx.live.v, stale: true, parts: [] }, ctx.rev);
  if (!Array.isArray(args.want) || args.want.length > WRAPPED_LIMITS.wantMax) return err_("bad_input", MSG_.badRequest);
  if (!args.want.length) return ok_({ v: ctx.live.v, parts: [] }, ctx.rev);
  var index = wrappedIndex_(ctx);
  var take = wrappedTake_(args.want, index, ctx);
  var busy = wrappedFill_(take, index, ctx);
  var said = { v: ctx.live.v, parts: wrappedParts_(take) };
  if (busy && !said.parts.length) throw WRAPPED_BUSY_;
  if (busy) said.busy = true;
  return ok_(said, ctx.rev);
}
function wrappedParts_(take) {
  return take.filter(function (p) { return p.data !== null; }).map(function (p) { return [p.id, p.n, p.data]; });
}

// Of the pieces asked for, those this view may have and that are there, as many as one answer holds.
function wrappedTake_(want, index, ctx) {
  var allowed = wrappedAllowed(index.pack, ctx.view);
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var take = [];
  var seen = {};
  var chars = 0;
  for (var i = 0; i < want.length; i++) {
    var w = want[i];
    if (!Array.isArray(w) || typeof w[0] !== "string" || !WRAPPED_ID_RE_.test(w[0]) || !wholeIn_(w[1], 0, WRAPPED_OF_MAX_ - 1)) continue;
    if (!has(allowed, w[0]) || !has(index.at, w[0]) || !index.at[w[0]][w[1]] || seen[w[0] + ":" + w[1]]) continue;
    var at = index.at[w[0]][w[1]];
    if (take.length && chars + at[2] > WRAPPED_LIMITS.answerChars) break;
    chars += at[2];
    seen[w[0] + ":" + w[1]] = true;
    take.push({ id: w[0], n: w[1], book: at[0], row: at[1], chars: at[2], data: null });
  }
  return take;
}

// Their data, from the cache, else one request to Sheets for each book, the
// first asked for first. True: the minute's requests ran out, or Sheets would not, before all was read.
function wrappedFill_(take, index, ctx) {
  // wrappedTake_ has said yes to each of these: only now is a kept copy looked at.
  var kept = wrappedKept(index.at, ctx.live.v, index.pack.extra);
  wrappedFromCache_(take, kept);
  var books = [];
  take.forEach(function (p) { if (p.data === null && books.indexOf(p.book) === -1) books.push(p.book); });
  try {
    books.forEach(function (b) {
      var mine = take.filter(function (p) { return p.data === null && p.book === b; });
      var rows = wrappedGet_(ctx, b, mine.map(function (p) { return wrappedRange_(p.row); }));
      mine.forEach(function (p, k) { p.data = wrappedPieceFrom(rows[k][0], p.id, p.n, p.chars); });
      wrappedToCache_(mine, kept);
    });
  } catch (e) {
    if (e !== WRAPPED_BUSY_) throw e;
    return true;
  }
  return false;
}

// ---- the owner's actions (scripts/wrapped.mjs) ----

var WRAPPED_PIECES_RANGE_ = "Pieces!A2:H";
var WRAPPED_APPEND_ = { valueInputOption: "RAW", insertDataOption: "INSERT_ROWS" };

// wrappedSwitch { to }: "off" or "owner". Everyone ("all") is only ever typed
// into Script Properties by the owner: no code writes it.
function wrappedSwitch_(args, ctx) {
  if (args.to === "all") return err_("bad_input", MSG_.wrappedByHand);
  if (args.to !== "off" && args.to !== "owner") return err_("bad_input", MSG_.badRequest);
  setProp_("WRAPPED", args.to === "owner" ? "owner" : "off");
  if (args.to === "off" && ctx.live) wrappedForget_(ctx);
  return ok_({ switch: args.to }, ctx.rev);
}

// Every link but the owner's, as it stands now: people in their order, then the
// look-only ones, each { kind, name, mark }. mark: "" with no link, "x" when its
// entry can't be used (linkMark).
function wrappedLinksNow_(pre) {
  var keys = rawPersonKeys_();
  var viewers = viewerKeys_();
  return namesOf_(pre.people).slice(1).map(function (name) {
    return { kind: "person", name: name, mark: markOf_(keys, name) };
  }).concat(Object.keys(viewers).map(function (name) {
    return { kind: "viewer", name: name, mark: linkMark(viewers[name]) };
  }));
}

// wrappedLinks -> { switch, live, label, links: [{ kind, name, mark, on }] },
// for the owner's Settings. Never a key, a hash, an id or where anything is kept.
function wrappedLinksSaid_(props, pre) {
  var live = wrappedLiveFrom(props.WRAPPED_LIVE);
  var on = wrappedLinksFrom(props.WRAPPED_LINKS);
  return {
    switch: wrappedSwitch(props.WRAPPED), live: !!live, label: live ? live.label : "",
    links: wrappedLinksNow_(pre).map(function (l) {
      return { kind: l.kind, name: l.name, mark: l.mark, on: wrappedListed(on, l.kind, l.name, l.mark) };
    }),
  };
}

// wrappedLink { kind, name, mark, on }: lets one link in, or takes it off ->
// as wrappedLinks. mark: the link the owner was shown; another one by now is
// stale. Read again and written under the script lock, so that of two taps
// close together neither is lost. Entries of links that are gone or were
// replaced are dropped in the same write.
var WRAPPED_LINK_CAP_ = 40; // turned on in ten minutes; turning off is never counted
function wrappedLink_(args, ctx, pre) {
  var kind = args.kind, name = args.name, mark = args.mark;
  if ((kind !== "person" && kind !== "viewer") || !linkableName_(name) || typeof mark !== "string" || !WRAPPED_MARK_RE_.test(mark) || typeof args.on !== "boolean") return err_("bad_input", MSG_.badRequest);
  return withLock_(function () {
    var props = getProps_(["WRAPPED", "WRAPPED_LIVE", "WRAPPED_LINKS"]);
    if (!wrappedLiveFrom(props.WRAPPED_LIVE)) return err_("bad_input", MSG_.badRequest);
    var links = wrappedLinksNow_(pre);
    var mine = links.filter(function (l) { return l.kind === kind && l.name === name; })[0];
    if (!mine) return err_("bad_input", MSG_.badRequest);
    if (mine.mark !== mark) return err_("stale", MSG_.linkMoved);
    if (args.on && wrappedLinkOver_()) return err_("busy", MSG_.wrappedBusy);
    var was = wrappedLinksFrom(props.WRAPPED_LINKS);
    var next = { person: {}, viewer: {} };
    links.forEach(function (l) {
      var had = wrappedListed(was, l.kind, l.name, l.mark);
      if (l.kind === kind && l.name === name ? args.on : had) next[l.kind][l.name] = had ? was[l.kind][l.name] : { mark: l.mark, at: nowIso_() };
    });
    props.WRAPPED_LINKS = JSON.stringify(next);
    setProp_("WRAPPED_LINKS", props.WRAPPED_LINKS);
    return ok_(wrappedLinksSaid_(props, pre), ctx.rev);
  }, undefined, true);
}

// Counted as viewerOver_ does: in the script cache only, and any throw lets it through.
function wrappedLinkOver_() {
  try {
    var key = "WLINK_" + Math.floor(clockMs_() / 600000);
    var n = Number(cacheGet_(key)) || 0;
    if (n >= WRAPPED_LINK_CAP_) return true;
    cachePut_(key, String(n + 1), 660);
    return false;
  } catch (e) {
    return false;
  }
}

// wrappedStatus: the switch, what is up and what was before it, the live rows
// and characters in each data book, whether migrate has made the books, and
// how the live pack's lock stands. Never an id, a key or where the files are.
function wrappedStatus_(ctx) {
  var prev = wrappedLiveFrom(ctx.props.WRAPPED_PREV);
  var use = ctx.books ? wrappedUse(wrappedPiecesFrom(wrappedGet_(ctx, 0, [WRAPPED_PIECES_RANGE_])[0])) : [];
  return ok_({ switch: wrappedSwitch(ctx.props.WRAPPED), live: ctx.live ? ctx.live.v : "", prev: prev ? prev.v : "", books: use, ready: !!ctx.books, lock: ctx.lock ? (ctx.lock.on ? "on" : "off") : "none" }, ctx.rev);
}

// wrappedHave { ids }: which of them are stored whole.
function wrappedHave_(args, ctx) {
  var ids = args.ids;
  if (!Array.isArray(ids) || ids.length > WRAPPED_LIMITS.assets || !ids.every(function (id) { return typeof id === "string" && WRAPPED_ID_RE_.test(id); })) return err_("bad_input", MSG_.badRequest);
  // As this pack cuts them: an asset cut the other way does not count.
  var piece = args.piece === undefined ? WRAPPED_LIMITS.pieceChars : args.piece;
  if (WRAPPED_LIMITS.pieceSizes.indexOf(piece) === -1) return err_("bad_input", MSG_.badRequest);
  var pieces = wrappedPiecesFrom(wrappedGet_(ctx, 0, [WRAPPED_PIECES_RANGE_])[0]);
  return ok_({ have: ids.filter(function (id) { return wrappedPlaces(pieces, id, undefined, piece) !== null; }) }, ctx.rev);
}

// wrappedPut { id, n, of, data }: one piece. Its bytes first, then its Pieces
// row (the commit): until that lands the data row is an orphan nothing points
// at. A piece that is there already is answered as the first time.
function wrappedPut_(args, ctx) {
  var L = WRAPPED_LIMITS;
  var data = args.data;
  if (typeof args.id !== "string" || !WRAPPED_ID_RE_.test(args.id) || !wholeIn_(args.of, 1, WRAPPED_OF_MAX_) || !wholeIn_(args.n, 0, args.of - 1)) return err_("bad_input", MSG_.badRequest);
  // The size before the base64 is read; every piece but the last is a full one.
  if (typeof data !== "string" || data === "" || data.length > L.pieceChars || data.length % 4 !== 0) return err_("bad_input", MSG_.badRequest);
  var size = L.pieceSizes.filter(function (s) { return args.of <= wrappedVideoPieces(s) && (args.n < args.of - 1 ? data.length === s : data.length <= s); })[0];
  if (!size || (args.n < args.of - 1 && data.charAt(data.length - 1) === "=")) return err_("bad_input", MSG_.badRequest);
  if (!B64_RE_.test(data)) return err_("bad_input", MSG_.badRequest);
  // Room for all three requests first, so a put is never cut short by the budget.
  wrappedRoom_(ctx, 3);
  wrappedMarkUpload_(true);
  var pieces = wrappedPiecesFrom(wrappedGet_(ctx, 0, [WRAPPED_PIECES_RANGE_])[0]);
  var had = pieces.filter(function (p) { return !p.gone && p.id === args.id && p.of === args.of && p.n === args.n; })[0];
  if (had) return had.chars === data.length ? ok_({ id: args.id, n: args.n }, ctx.rev) : err_("bad_input", MSG_.badRequest);
  var use = wrappedUse(pieces);
  var book = wrappedBookFor(use, data.length);
  if (!book) {
    return err_("bad_input", MSG_.wrappedFull.replace("{full}", wrappedFullness(use)).replace("{rows}", use.reduce(function (n, x) { return n + x.rows; }, 0))
      .replace("{cap}", WRAPPED_LIMITS.books * WRAPPED_LIMITS.bookRows));
  }
  var row = photoAppendedRow(wrappedCall_(ctx, function () {
    return Sheets.Spreadsheets.Values.append({ values: [wrappedPieceRow(args.id, args.n, data)] }, ctx.books[book], "Data!A1", WRAPPED_APPEND_);
  }));
  // A row that did not land as one row in column A is not believed.
  if (!row) throw WRAPPED_BUSY_;
  var commit = wrappedCall_(ctx, function () {
    return Sheets.Spreadsheets.Values.append({ values: [[args.id, args.n, args.of, data.length, book, row, nowIso_(), ""]] }, ctx.books[0], "Pieces!A1", WRAPPED_APPEND_);
  });
  if (!photoAppendedRow(commit)) throw WRAPPED_BUSY_;
  return ok_({ id: args.id, n: args.n }, ctx.rev);
}

// Points WRAPPED_LIVE at a pack's row; what was up before (when it was
// another pack) becomes WRAPPED_PREV, in the same write. So do the locks: one
// of a pack that is neither is dropped. They are read again here: a publish
// takes many seconds, and a lock turned off or deleted meanwhile stays so.
function wrappedPointAt_(pack, row, ctx) {
  var props = {};
  var prev = wrappedLiveFrom(ctx.props.WRAPPED_PREV);
  if (ctx.live && ctx.live.v !== pack.v) {
    props.WRAPPED_PREV = JSON.stringify(ctx.live);
    prev = ctx.live;
  }
  props.WRAPPED_LIVE = JSON.stringify({ v: pack.v, row: row, at: nowIso_(), label: pack.label, title: pack.title });
  var locks = getProp_("WRAPPED_LOCKS");
  if (locks) props.WRAPPED_LOCKS = JSON.stringify(wrappedLocksOf_(wrappedLocksFrom(locks), [pack.v, prev && prev.v]));
  setProps_(props);
  if (ctx.live && ctx.live.v !== pack.v) wrappedForget_(ctx);
}

// wrappedPublish { pack }: checked field by field, every who on the trip,
// every asset stored whole, and the styles and every tree read back and
// checked here, whatever the tool said. Then the Packs row, then the pointer.
// The switch is not touched. A refusal names the card or the field, never
// what is in it.
function wrappedPublish_(args, ctx, names) {
  var no = function (why) { return err_("bad_input", MSG_.wrappedPack.replace("{why}", why)); };
  var v = validateWrappedPack(args.pack);
  if (!v.ok) return no(v.message);
  var pack = v.value;
  for (var c = 0; c < pack.cards.length; c++) if (pack.cards[c].who !== "" && names.indexOf(pack.cards[c].who) === -1) return no("card " + (c + 1) + ": who");
  var pieces = wrappedPiecesFrom(wrappedGet_(ctx, 0, [WRAPPED_PIECES_RANGE_])[0]);
  var places = {};
  var missing = 0;
  var count = 0;
  wrappedAssets(pack).forEach(function (a) {
    var at = wrappedPlaces(pieces, a.id, a.bytes, pack.piece);
    if (!at) missing++;
    else {
      places[a.id] = at;
      count += at.length;
    }
  });
  if (missing) return no("not uploaded: " + missing);
  // The styles and the trees are each one piece (their limits are under a piece's size).
  var texts = {};
  var byBook = {};
  [pack.css.id].concat(pack.cards.map(function (card) { return card.tree.id; })).forEach(function (id) {
    if (texts[id] !== undefined) return;
    texts[id] = null;
    (byBook[places[id][0][0]] = byBook[places[id][0][0]] || []).push(id);
  });
  var books = Object.keys(byBook);
  wrappedRoom_(ctx, books.length + 2); // the row, and wrappedForget_'s
  books.forEach(function (b) {
    var rows = wrappedGet_(ctx, Number(b), byBook[b].map(function (id) { return wrappedRange_(places[id][0][1]); }));
    byBook[b].forEach(function (id, k) { texts[id] = wrappedTextOf(wrappedPieceFrom(rows[k][0], id, 0, places[id][0][2])); });
  });
  if (wrappedCssFault(texts[pack.css.id])) return no("the styles: " + wrappedCssFault(texts[pack.css.id]));
  for (var i = 0; i < pack.cards.length; i++) {
    var tree = null;
    try {
      tree = JSON.parse(texts[pack.cards[i].tree.id]);
    } catch (e) {
      // not JSON: refused below
    }
    var fault = wrappedTreeFault(tree, pack.cards[i].pics.map(function (p) { return p.id; }));
    if (fault) return no("card " + (i + 1) + ": " + fault);
  }
  var line = wrappedPackRow(pack, places, nowIso_());
  if (!line) return no("too long");
  var row = photoAppendedRow(wrappedCall_(ctx, function () {
    return Sheets.Spreadsheets.Values.append({ values: [line] }, ctx.books[0], "Packs!A1", WRAPPED_APPEND_);
  }));
  if (!row) throw WRAPPED_BUSY_;
  wrappedPointAt_(pack, row, ctx);
  wrappedMarkUpload_(false);
  return ok_({ v: pack.v, cards: pack.cards.length, viewerCards: pack.cards.filter(function (card) { return card.viewer; }).length, pieces: count }, ctx.rev);
}

// wrappedLive { v }: puts up a pack already in Packs (going back), when all
// of it is still where its row says.
function wrappedLive_(args, ctx) {
  if (typeof args.v !== "string" || !WRAPPED_V_RE_.test(args.v)) return err_("bad_input", MSG_.badRequest);
  if (ctx.live && ctx.live.v === args.v) return ok_({ v: args.v }, ctx.rev);
  wrappedRoom_(ctx, 3); // wrappedForget_'s too
  var got = wrappedGet_(ctx, 0, ["Packs!A2:A", WRAPPED_PIECES_RANGE_]);
  var row = 0;
  got[0].forEach(function (r, i) { if (r && String(r[0]) === args.v) row = i + 2; });
  if (!row) return err_("not_found", MSG_.wrappedGone);
  var kept = wrappedPackFrom(wrappedGet_(ctx, 0, ["Packs!A" + row + ":K" + row])[0][0], args.v);
  var pieces = wrappedPiecesFrom(got[1]);
  var whole = kept && wrappedAssets(kept.pack).every(function (a) {
    return JSON.stringify(wrappedPlaces(pieces, a.id, a.bytes, kept.pack.piece)) === JSON.stringify(kept.at[a.id]);
  });
  if (!whole) return err_("not_found", MSG_.wrappedGone);
  wrappedPointAt_(kept.pack, row, ctx);
  return ok_({ v: args.v }, ctx.rev);
}

// ---- the locked files' keys ----

// Those of the locks that are for one of these versions.
function wrappedLocksOf_(locks, versions) {
  var out = {};
  Object.keys(locks).forEach(function (v) { if (versions.indexOf(v) !== -1) out[v] = locks[v]; });
  return out;
}

// wrappedLockPut { v, a, p, base, cut }: the keys of the live pack's locked
// files and the host's path, stored turned off. Refused while its lock is on:
// phones are opening files with the keys that are there. What is not the live
// pack's or that of the one before it goes in the same write.
function wrappedLockPut_(args, ctx) {
  var no = function (why) { return err_("bad_input", MSG_.wrappedLockBad.replace("{why}", why)); };
  if (!ctx.live || args.v !== ctx.live.v) return no("v");
  if (ctx.lock && ctx.lock.on) return err_("bad_input", MSG_.wrappedLockOn);
  var made = wrappedLockEntry(args, wrappedIndex_(ctx).pack);
  if (!made.ok) return no(made.message);
  var prev = wrappedLiveFrom(ctx.props.WRAPPED_PREV);
  // Again, as they are now: the pack may have been read from its book.
  var now = wrappedLocksFrom(getProp_("WRAPPED_LOCKS"));
  if (now[ctx.live.v] && now[ctx.live.v].on) return err_("bad_input", MSG_.wrappedLockOn);
  var locks = wrappedLocksOf_(now, [prev && prev.v]);
  made.value.at = nowIso_();
  locks[ctx.live.v] = made.value;
  setProp_("WRAPPED_LOCKS", JSON.stringify(locks));
  return ok_({ v: ctx.live.v, hid: made.value.hid.length }, ctx.rev);
}

function wrappedLockOf_(args, ctx) {
  return typeof args.v === "string" && Object.prototype.hasOwnProperty.call(ctx.locks, args.v) ? ctx.locks[args.v] : null;
}

// wrappedLockTurn { v, to }: "on", "off", or "gone": its keys are deleted.
// { all: true, to: "gone" }: every pack's, with nothing up or the property
// damaged too -> { lock: "gone", packs: how many there were }.
function wrappedLockTurn_(args, ctx) {
  ctx.locks = wrappedLocksFrom(getProp_("WRAPPED_LOCKS")); // as they are now
  if (args.all !== undefined) {
    if (args.all !== true || args.to !== "gone" || args.v !== undefined) return err_("bad_input", MSG_.badRequest);
    setProp_("WRAPPED_LOCKS", "{}");
    return ok_({ lock: "gone", packs: Object.keys(ctx.locks).length }, ctx.rev);
  }
  if (args.to !== "on" && args.to !== "off" && args.to !== "gone") return err_("bad_input", MSG_.badRequest);
  var entry = wrappedLockOf_(args, ctx);
  if (!entry) return err_("not_found", MSG_.wrappedLockNone);
  if (args.to === "gone") delete ctx.locks[args.v];
  else entry.on = args.to === "on";
  setProp_("WRAPPED_LOCKS", JSON.stringify(ctx.locks));
  return ok_({ v: args.v, lock: args.to }, ctx.rev);
}

// wrappedLockGet { v }: for the tool, which checks the files with it and keeps nothing.
function wrappedLockGet_(args, ctx) {
  var x = wrappedLockOf_(args, ctx);
  if (!x) return err_("not_found", MSG_.wrappedLockNone);
  return ok_({ v: args.v, a: x.a, p: x.p, base: x.base, cut: x.cut, on: x.on, hid: x.hid }, ctx.rev);
}

// An upload is under way from its first piece until it is published, and at
// most this long after its last one: then it is taken for given up.
var WRAPPED_UPLOAD_MS_ = 30 * 60000;
function wrappedMarkUpload_(on) {
  try {
    if (on) cachePut_("wrap_up", String(clockMs_()), WRAPPED_UPLOAD_MS_ / 1000);
    else cacheDrop_("wrap_up");
  } catch (e) {
    // the pieces' own times say it too
  }
}
// By the mark a put leaves before it writes anything (a put cut short, or one
// still on its way, has no Pieces row yet), or by a piece no kept pack uses
// that was put up after the last publish.
function wrappedUploading_(ctx, spare) {
  var mark = 0;
  try {
    mark = Number(cacheGet_("wrap_up")) || 0;
  } catch (e) {
    // the pieces' own times then
  }
  if (mark && clockMs_() - mark < WRAPPED_UPLOAD_MS_) return true;
  var now = Date.parse(nowIso_());
  var up = ctx.live ? Date.parse(ctx.live.at) || 0 : 0;
  return spare.some(function (p) { return p.at > up && now - p.at < WRAPPED_UPLOAD_MS_; });
}

// wrappedClean: empties every data row that neither the live pack nor the one
// before it uses, whatever left it there: another pack's, one marked gone by a
// clean that was cut short, or bytes whose Pieces row never landed. Refused
// while an upload is under way (above), and when either pack cannot be read.
// An emptied row's key becomes "-" and the row stays: an append goes under the
// first run of filled rows and inserts, so a row left empty would draw the
// next piece in there and move the ones below it.
function wrappedClean_(ctx) {
  var prev = wrappedLiveFrom(ctx.props.WRAPPED_PREV);
  if ((ctx.props.WRAPPED_LIVE && !ctx.live) || (ctx.props.WRAPPED_PREV && !prev)) return err_("bad_input", MSG_.wrappedUnsure);
  // Room for the longest clean at once: every book read, the marks, every book written.
  wrappedRoom_(ctx, 2 * WRAPPED_LIMITS.books + 2);
  // The data rows first, then the Pieces, then the upload's mark: a put seen
  // in the first and not in the second has left its mark by the third.
  var keys = [];
  var b;
  for (b = 1; b <= WRAPPED_LIMITS.books; b++) keys[b] = wrappedGet_(ctx, b, ["Data!A2:A"])[0];
  var ups = [ctx.live, prev].filter(function (x) { return x; });
  var got = wrappedGet_(ctx, 0, [WRAPPED_PIECES_RANGE_].concat(ups.map(function (x) { return "Packs!A" + x.row + ":K" + x.row; })));
  var keep = {};
  for (var i = 0; i < ups.length; i++) {
    var kept = wrappedPackFrom(got[i + 1][0], ups[i].v);
    if (!kept) return err_("bad_input", MSG_.wrappedUnsure);
    Object.keys(kept.at).forEach(function (id) { kept.at[id].forEach(function (p) { keep[p[0] + ":" + p[1]] = true; }); });
  }
  var spare = wrappedPiecesFrom(got[0]).filter(function (p) { return !p.gone && keep[p.book + ":" + p.row] !== true; });
  if (wrappedUploading_(ctx, spare)) return err_("bad_input", MSG_.wrappedUpload);
  // Marked first: a run cut short leaves bytes nothing points at, never a piece that looks whole and is not.
  if (spare.length) {
    wrappedCall_(ctx, function () {
      return Sheets.Spreadsheets.Values.batchUpdate({ valueInputOption: "RAW", data: spare.map(function (p) { return { range: "Pieces!H" + p.ir, values: [["yes"]] }; }) }, ctx.books[0]);
    });
  }
  var none = [WRAPPED_EMPTIED_];
  for (var c = 0; c < WRAPPED_LIMITS.cells; c++) none.push("");
  var cleared = 0;
  for (b = 1; b <= WRAPPED_LIMITS.books; b++) {
    var rows = [];
    keys[b].forEach(function (r, k) {
      var key = r && r.length ? String(r[0]) : "";
      if (key !== "" && key !== WRAPPED_EMPTIED_ && keep[b + ":" + (k + 2)] !== true) rows.push(k + 2);
    });
    if (rows.length) wrappedEmpty_(ctx, b, rows, none);
    cleared += rows.length;
  }
  return ok_({ cleared: cleared }, ctx.rev);
}
var WRAPPED_EMPTIED_ = "-";
function wrappedEmpty_(ctx, book, rows, none) {
  wrappedCall_(ctx, function () {
    return Sheets.Spreadsheets.Values.batchUpdate({ valueInputOption: "RAW", data: rows.map(function (r) { return { range: wrappedRange_(r), values: [none] }; }) }, ctx.books[book]);
  });
}

// One line for the owner's log: a fixed word for the kind of error, and the
// functions it came through. The error's own words are left out.
function wrappedReport_(where, e, books) {
  try {
    var said = String((e && e.message) || e);
    var word = "other";
    if (/quota|\b429\b|rate limit/i.test(said)) word = "quota";
    else if (/permission|\b403\b/i.test(said)) word = "permission";
    else if (/parse range|grid limits/i.test(said)) word = "range";
    else if (/not found|\b404\b/i.test(said)) word = "not found";
    else if (/timed? ?out|deadline/i.test(said)) word = "too slow";
    else if (/too large|exceeds/i.test(said)) word = "too large";
    var through = [];
    String((e && e.stack) || "").split("\n").forEach(function (line) {
      var m = /^\s+at ([A-Za-z_$][A-Za-z0-9_$.]{0,40}) \([^()]*:(\d{1,6}):\d{1,6}\)$/.exec(line);
      if (m && through.length < 4) through.push(m[1] + ":" + m[2]);
    });
    reportError_(where, { message: word + (through.length ? " (" + through.join(" < ") + ")" : "") }, books || []);
  } catch (e2) {
    // the log is best effort
  }
}

// migrate, after its lock is let go: makes the books that are missing, then,
// until it has passed once, a self-test at full piece size on the live account
// (one made-up row in the last data book, read back and cleared). That it
// passed is noted in the index book's Probe tab. Never throws, never fails a
// migrate, never touches the switch, and the answer never carries an id.
// -> "ready, write <ms>, read <ms>", "ready, already" or "failed: <step>".
function wrappedSetup_() {
  var step = "create";
  var books = null;
  try {
    books = wrappedBooksFrom(getProp_("WRAPPED_BOOKS"));
    if (!books) return "failed: create";
    while (books.length < WRAPPED_LIMITS.books + 1) {
      var i = books.length;
      var made = Sheets.Spreadsheets.create(wrappedBookSpec(i));
      var id = made && made.spreadsheetId;
      if (typeof id !== "string" || !/^[A-Za-z0-9_-]{20,80}$/.test(id)) return "failed: create";
      Sheets.Spreadsheets.batchUpdate(wrappedTextFormat(i), id);
      books.push(id);
      // Written after each one: a migrate cut short carries on next time.
      setProp_("WRAPPED_BOOKS", JSON.stringify(books));
    }
    step = "note";
    var noted = Sheets.Spreadsheets.Values.batchGet(books[0], { ranges: ["Probe!A2:A"], valueRenderOption: "UNFORMATTED_VALUE" });
    var had = (noted && noted.valueRanges && noted.valueRanges[0] && noted.valueRanges[0].values) || [];
    if (had.some(function (r) { return r[0] === "passed"; })) return "ready, already";
    var last = books[WRAPPED_LIMITS.books];
    var probe = wrappedProbeRow();
    var opts = { valueInputOption: "RAW", insertDataOption: "INSERT_ROWS" };
    step = "append";
    var t0 = clockMs_();
    var row = photoAppendedRow(Sheets.Spreadsheets.Values.append({ values: [probe] }, last, "Data!A1", opts));
    if (!row) return "failed: append";
    var t1 = clockMs_();
    step = "read";
    var got = Sheets.Spreadsheets.Values.batchGet(last, { ranges: [wrappedRange_(row)], valueRenderOption: "UNFORMATTED_VALUE" });
    var t2 = clockMs_();
    var cells = got && got.valueRanges && got.valueRanges[0] && got.valueRanges[0].values ? got.valueRanges[0].values[0] : null;
    var same = Array.isArray(cells) && cells.length === probe.length && probe.every(function (c, k) { return cells[k] === c; });
    step = "clear";
    Sheets.Spreadsheets.Values.clear({}, last, wrappedRange_(row));
    if (!same) return "failed: read";
    step = "note";
    Sheets.Spreadsheets.Values.append({ values: [["passed", nowIso_()]] }, books[0], "Probe!A1", opts);
    return "ready, write " + (t1 - t0) + ", read " + (t2 - t1);
  } catch (e) {
    wrappedReport_("wrappedSetup_", e, books);
    return "failed: " + step;
  }
}

// A data row's range: its key and its 24 cells.
function wrappedRange_(row) {
  return "Data!A" + row + ":Y" + row;
}
