// The Photo Desk (写真部): the travellers' photos for the paper's numbered
// frames, kept in photo books (separate private spreadsheets the backend
// made itself at migrate, photoSetup_), never in the trip Sheet.
//
// Kept apart from everything else (the brief's section 3.6):
// - No lock of any kind: a photo is one append of its bytes to a data book,
//   then one append of its index row (the commit) to the index book. One row
//   in one append is atomic on Google's side, so two phones need no lock.
//   Limits are checked without a lock, so two adds in the same second can
//   pass a limit by one: accepted.
// - The trip Sheet is never opened here, REV is read and never moved, and
//   the Log is never written: a photo never makes a phone reload the plan.
// - Only the Sheets advanced service, under the existing spreadsheets scope
//   (no new permission). Every request first passes sheetsTake_: at most
//   PHOTO_LIMITS.apiPerMinute a minute by all photo code together, and
//   SHEETS_MINUTE.all with the optional section's, so the planner sync keeps
//   the rest of the shared Sheets API quota. A Sheets
//   error of any kind (a 429 included) is answered as `busy`, never thrown:
//   the phone keeps what it has and tries later.
// - PHOTO_BOOKS (Script Property) holds the books' ids: never sent to a
//   phone, logged or put in an error (reportError_ blanks them).
// - PHOTO_DESK (Script Property) anything but "on": every photo action
//   answers photo_off. migrate turns it on only after a live self-test.
// - Only a person on their own link: the look-only viewer, the release
//   check's key, the Claude connector and the shared key are refused.

var PHOTO_ACTIONS_ = ["photos", "photoThumbs", "photo", "addPhoto", "removePhoto", "photoMark"];
// Thrown inside this file only, and always caught here: the answer is busy.
var PHOTO_BUSY_ = { photoBusy: true };
var PHOTO_INDEX_CACHE_ = "photo_index";
var PHOTO_INDEX_CACHE_S_ = 20;
// Set for 10 minutes once the index book is found without the Picks and
// Quiet tabs or Frames' columns E to I (before migrate's photoGrow_): the
// index is then read in the old shape straight away, and photoMark is busy.
var PHOTO_OLD_SHAPE_ = "photo_old_shape";
var PHOTO_OLD_SHAPE_S_ = 600;
var PHOTO_RANGES_ = ["Frames!A2:I", "Index!A2:K", "Picks!A2:E", "Quiet!A2:D"];
var PHOTO_OLD_RANGES_ = ["Frames!A2:D", "Index!A2:K"];
// What Sheets says when a range names a tab that is not there or columns past
// the tab's edge: the old shape. Any other error is not taken for it.
var PHOTO_SHAPE_ERR_ = /unable to parse range|exceeds grid limits/i;
// The self-test's limit: both writes and reads together (migrate).
var PHOTO_SLOW_MS_ = 20000;

// pre: what handleAs_ read already; pre.people (the whole People tab) only
// for an owner's pick, so the owner is known from it; null otherwise.
function photoAction_(action, args, holder, pre) {
  // The second lock behind CHECK_ACTIONS_, CLAUDE_ACTIONS_ (and the viewer's
  // list): no photo action is in any of them, and none passes here.
  if (!holder || holder.kind !== "person") return err_("bad_input", MSG_.photoPerson);
  var props = getProps_(["REV", "PHOTO_DESK", "PHOTO_BOOKS"]);
  if (props.PHOTO_DESK !== "on") return err_("photo_off", MSG_.photoOff);
  var books = photoBooksFrom(props.PHOTO_BOOKS);
  if (!books || books.length !== PHOTO_LIMITS.books + 1) return err_("photo_off", MSG_.photoOff);
  var n = Number(props.REV);
  // REV is always set; when it is not, handleAs_ fills the rev in as for any answer.
  var rev = props.REV !== null && props.REV !== "" && isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
  // The owner: the trip's first person by order, from the People rows read
  // for this request (only a pick reads them; for anything else false).
  var owner = !!(pre && pre.people) && namesOf_(pre.people)[0] === holder.name;
  var ctx = { actor: holder.name, books: books, rev: rev, owner: owner };
  try {
    if (action === "photos") return photosList_(args, ctx);
    if (action === "photoThumbs") return photoThumbs_(args, ctx);
    if (action === "photo") return photoFull_(args, ctx);
    if (action === "addPhoto") return addPhoto_(args, ctx);
    if (action === "photoMark") return photoMark_(args, ctx);
    return removePhoto_(args, ctx);
  } catch (e) {
    if (e !== PHOTO_BUSY_) reportError_("photoAction_", e, books);
    // A mark is never queued on the phone: its sentence says to try again.
    return err_("busy", action === "photoMark" ? MSG_.photoMarkBusy : MSG_.photoBusy);
  }
}

// One Sheets request: counted against the minute's budget first (none left:
// busy, Sheets is not called); any error it throws is busy too. seen, when
// given, is told the error (seen.error) for the caller to look at.
function photoCall_(ctx, fn, seen) {
  if (!sheetsTake_("photos", 1)) throw PHOTO_BUSY_;
  try {
    return fn();
  } catch (e) {
    if (seen) seen.error = e;
    reportError_("photoCall_", e, ctx.books);
    throw PHOTO_BUSY_;
  }
}

// The minute's budget, one for the Photo Desk and the optional section
// (Wrapped.js): true when who may make n more requests (and counts them).
// Kept in the script cache by the minute, each one's own part apart, so that
// neither wipes out what the other counts at the same moment; what may be
// made goes by both (sheetsRoom). The section's phones ask for several things
// side by side, and runs that read one number at once would all write the same
// next one: so each of its requests has an entry of its own (sheetsSlots),
// with a mark of its own in it, and looks whether that is still there: of runs
// that took the same one the last has it, the others take another or are
// refused. No lock: the script lock is for saving, the other is the planner's
// (Env.js), and neither may wait for this. Two may still both be let through
// when one reads before and writes after the other has looked; this minute's
// 45 leave 15 of the account's 60 for that and the planner.
function sheetsTake_(who, n) {
  if (who !== "photos") return sheetsSlotsTake_(n);
  var had = sheetsHad_();
  if (!sheetsRoom(had.used, "photos", n)) return false;
  try {
    cachePut_(had.photos, String(had.used.photos + n), 120);
  } catch (e) {
    // a cache that will not keep it: the request goes ahead
  }
  return true;
}
function sheetsSlotsTake_(n) {
  for (var tries = 0; n > 0 && tries < 4; tries++) {
    var had = sheetsHad_();
    if (!sheetsRoom(had.used, "wrapped", n)) return false;
    try {
      var put = {};
      sheetsSlots(had.slots, had.taken, n, Math.random()).forEach(function (k) { put[k] = newPersonKey_(); });
      cachePutAll_(put, 120);
      var now = cacheGetAll_(Object.keys(put));
      n -= Object.keys(put).filter(function (k) { return now[k] === undefined || now[k] === put[k]; }).length;
    } catch (e) {
      return true; // as above
    }
  }
  return n <= 0;
}
// This minute's count: the names of its entries, what is taken, and how many each has used.
function sheetsHad_() {
  var minute = Math.floor(clockMs_() / 60000);
  var photos = "photo_m_" + minute;
  var slots = [];
  for (var i = 0; i < SHEETS_MINUTE.all - SHEETS_MINUTE.photos; i++) slots.push("wrap_m_" + minute + "_" + i);
  var had = {};
  try {
    had = cacheGetAll_(slots.concat([photos]));
  } catch (e) {
    // no cache, no count: Sheets itself says when it is too much
  }
  return { photos: photos, slots: slots, taken: had, used: {
    photos: Number(had[photos]) || 0, wrapped: slots.filter(function (k) { return Object.prototype.hasOwnProperty.call(had, k); }).length,
  } };
}

// The frames, the index rows (columns A to K), the stars and picks and the
// quiet times from one request, kept for 20 seconds in the script cache;
// fresh: read past the cache (an add, a mark).
// -> { frames, rows, total, stars, picks, marksTotal, quiet, old }.
//
// Before migrate has grown the index book (photoGrow_) the Picks and Quiet
// tabs and Frames' columns E to I are not there, and Sheets refuses the whole
// request, saying so (PHOTO_SHAPE_ERR_). Only then is the old shape read, in a
// second request (a second unit of the budget): no stars, picks or quiet
// times, old: true (photoMark is busy), remembered for 10 minutes
// (PHOTO_OLD_SHAPE_) so the old shape is read straight away. Any other
// refusal (a 429) is busy, as before: never taken for the old shape.
function photoIndex_(ctx, fresh) {
  if (!fresh) {
    var kept = cacheGet_(PHOTO_INDEX_CACHE_);
    if (kept) {
      try {
        var was = JSON.parse(kept);
        if (was && Array.isArray(was.frames) && Array.isArray(was.rows) && typeof was.total === "number" &&
          Array.isArray(was.stars) && Array.isArray(was.picks) && Array.isArray(was.quiet) && typeof was.marksTotal === "number") return was;
      } catch (e) {
        // unreadable: read again
      }
    }
  }
  var read = function (ranges, seen) {
    return photoCall_(ctx, function () {
      return Sheets.Spreadsheets.Values.batchGet(ctx.books[0], { ranges: ranges, valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "FORMATTED_STRING" });
    }, seen);
  };
  var old = cacheGet_(PHOTO_OLD_SHAPE_) === "1";
  var res;
  if (old) res = read(PHOTO_OLD_RANGES_);
  else {
    var seen = {};
    try {
      res = read(PHOTO_RANGES_, seen);
    } catch (e) {
      // The minute's budget spent (no Sheets error), or any refusal that is
      // not about the shape: busy, as before.
      if (e !== PHOTO_BUSY_ || !seen.error) throw e;
      if (!PHOTO_SHAPE_ERR_.test(String((seen.error && seen.error.message) || seen.error))) throw e;
      res = read(PHOTO_OLD_RANGES_);
      old = true;
      try {
        cachePut_(PHOTO_OLD_SHAPE_, "1", PHOTO_OLD_SHAPE_S_);
      } catch (e2) {
        // not kept: the next read tries the new shape first again
      }
    }
  }
  var vr = (res && res.valueRanges) || [];
  var rows = photoRowsFrom(vr[1] && vr[1].values);
  var marks = old ? { stars: [], picks: [], total: 0 } : photoMarksFrom(vr[2] && vr[2].values, rows.rows.filter(function (r) { return !r.gone; }));
  var idx = {
    frames: photoFramesFrom(vr[0] && vr[0].values), rows: rows.rows, total: rows.total,
    stars: marks.stars, picks: marks.picks, marksTotal: marks.total, quiet: old ? [] : photoQuietFrom(vr[3] && vr[3].values), old: old,
  };
  try {
    cachePut_(PHOTO_INDEX_CACHE_, JSON.stringify(idx), PHOTO_INDEX_CACHE_S_);
  } catch (e) {
    // too big to keep, or no cache: read each time
  }
  return idx;
}

function photoForget_() {
  try {
    cacheDrop_(PHOTO_INDEX_CACHE_);
  } catch (e) {
    // it runs out in 20 seconds anyway
  }
}

// 1 to max ids, each by the id rule, without doubles; null when not.
function photoIds_(v, max) {
  if (!Array.isArray(v) || v.length < 1 || v.length > max) return null;
  var out = [];
  for (var i = 0; i < v.length; i++) {
    if (typeof v[i] !== "string" || !ID_RE_.test(v[i])) return null;
    if (out.indexOf(v[i]) === -1) out.push(v[i]);
  }
  return out;
}

// photos { mark }: the frames, the live photos (never a thumb, a book or a
// row), the stars, the owner's picks and the quiet times, or
// { mark, same: true } when the phone's mark is still right. (A phone from
// before the stars reads frames and photos and leaves the rest.)
function photosList_(args, ctx) {
  var idx = photoIndex_(ctx, false);
  var live = photosLive(idx.rows);
  var mark = sha256Hex_(JSON.stringify([idx.frames, live, idx.stars, idx.picks, idx.quiet]));
  if (args.mark === mark) return ok_({ mark: mark, same: true }, ctx.rev);
  return ok_({ mark: mark, frames: idx.frames, photos: live, stars: idx.stars, picks: idx.picks, quiet: idx.quiet }, ctx.rev);
}

// photoMark { frame, id, kind }: a star ("star": anyone, one shot per frame
// each) or the owner's pick into the dump ("pick"); id "" clears it. One row
// appended to the Picks tab; the last row per person and frame (a star) or
// per frame (a pick) is the one that counts (photoMarksFrom). Never queued
// on the phone, so a refusal is said at once.
function photoMark_(args, ctx) {
  var kind = args.kind;
  var id = args.id;
  var frame = args.frame;
  if ((kind !== "star" && kind !== "pick") || typeof id !== "string" || (id !== "" && !ID_RE_.test(id)) || !wholeIn_(frame, 1, 99)) {
    return err_("bad_input", MSG_.badRequest);
  }
  var idx = photoIndex_(ctx, true);
  // Before migrate: nowhere to write it.
  if (idx.old) return err_("busy", MSG_.photoMarkBusy);
  if (!idx.frames.some(function (f) { return f.n === frame; })) return err_("bad_input", MSG_.photoNoFrame);
  if (id !== "") {
    var shot = idx.rows.filter(function (r) { return r.id === id && !r.gone; })[0];
    if (!shot || shot.frame !== frame) return err_("not_found", MSG_.photoGone);
  }
  if (kind === "pick" && !ctx.owner) return err_("bad_input", MSG_.photoOwnerOnly);
  if (kind === "pick" && id !== "" && !photoPickRoom(idx.frames, idx.picks, frame)) return err_("bad_input", MSG_.photoDumpFull);
  if (idx.marksTotal >= PHOTO_LIMITS.marksMax) return err_("bad_input", MSG_.photoMarksFull);
  var opts = { valueInputOption: "RAW", insertDataOption: "INSERT_ROWS" };
  var res = photoCall_(ctx, function () {
    return Sheets.Spreadsheets.Values.append({ values: [[frame, id, ctx.actor, kind, nowIso_()]] }, ctx.books[0], "Picks!A1", opts);
  });
  photoForget_();
  if (!photoAppendedRow(res)) throw PHOTO_BUSY_;
  return ok_({ frame: frame, id: id, kind: kind }, ctx.rev);
}

// photoThumbs { ids }: the live ones' thumbs, { thumbs: { id: base64 } }.
function photoThumbs_(args, ctx) {
  var ids = photoIds_(args.ids, PHOTO_LIMITS.thumbsPerCall);
  if (!ids) return err_("bad_input", MSG_.badRequest);
  var idx = photoIndex_(ctx, false);
  var want = idx.rows.filter(function (r) { return !r.gone && ids.indexOf(r.id) !== -1 && r.ir >= 2; });
  var thumbs = {};
  if (!want.length) return ok_({ thumbs: thumbs }, ctx.rev);
  var res = photoCall_(ctx, function () {
    return Sheets.Spreadsheets.Values.batchGet(ctx.books[0], { ranges: want.map(function (r) { return "Index!L" + r.ir; }), valueRenderOption: "UNFORMATTED_VALUE" });
  });
  var vr = (res && res.valueRanges) || [];
  want.forEach(function (r, i) {
    var v = vr[i] && vr[i].values && vr[i].values[0] ? vr[i].values[0][0] : "";
    if (typeof v === "string" && v !== "") thumbs[r.id] = v;
  });
  return ok_({ thumbs: thumbs }, ctx.rev);
}

// photo { ids }: the live ones' full pictures, { photos: { id: base64 } };
// each only when its data row is whole. One id asked and not given: photoGone.
function photoFull_(args, ctx) {
  var ids = photoIds_(args.ids, PHOTO_LIMITS.fullPerCall);
  if (!ids) return err_("bad_input", MSG_.badRequest);
  var idx = photoIndex_(ctx, false);
  var want = idx.rows.filter(function (r) {
    return !r.gone && ids.indexOf(r.id) !== -1 && r.book >= 1 && r.book <= PHOTO_LIMITS.books && r.book % 1 === 0 && r.row >= 2 && r.row % 1 === 0;
  });
  var photos = {};
  var byBook = {};
  want.forEach(function (r) { (byBook[r.book] = byBook[r.book] || []).push(r); });
  Object.keys(byBook).forEach(function (b) {
    var rows = byBook[b];
    var res = photoCall_(ctx, function () {
      return Sheets.Spreadsheets.Values.batchGet(ctx.books[Number(b)], { ranges: rows.map(function (r) { return "Data!A" + r.row + ":I" + r.row; }), valueRenderOption: "UNFORMATTED_VALUE" });
    });
    var vr = (res && res.valueRanges) || [];
    rows.forEach(function (r, i) {
      var cells = vr[i] && vr[i].values ? vr[i].values[0] : null;
      var data = photoFromData(cells, r.id, r.chunks, r.size);
      if (data !== null) photos[r.id] = data;
    });
  });
  if (ids.length === 1 && !photos[ids[0]]) return err_("not_found", MSG_.photoGone);
  return ok_({ photos: photos }, ctx.rev);
}

// addPhoto { photo: { id, frame, w, h, data, thumb } }: the bytes first, then
// the index row. The same id again (a reply that never came) is answered
// with the first, never added twice.
function addPhoto_(args, ctx) {
  var given = args.photo;
  if (!isObj_(given) || typeof given.id !== "string" || !ID_RE_.test(given.id)) return err_("bad_input", MSG_.photoBad);
  var idx = photoIndex_(ctx, true);
  var had = idx.rows.filter(function (r) { return r.id === given.id; })[0];
  if (had) {
    if (had.by !== ctx.actor) return err_("bad_input", MSG_.photoBad);
    if (had.gone) return err_("not_found", MSG_.photoGone);
    return ok_({ photo: photoPublic(had) }, ctx.rev);
  }
  // A phone that lost the bytes can still learn whether the id landed (above).
  if (given.data === undefined || given.data === null || given.data === "") return err_("not_found", MSG_.photoNeverSent);
  var v = validatePhoto(given);
  if (!v.ok) return err_("bad_input", v.message === DESK_PHOTO_BIG_ ? MSG_.photoBig : MSG_.photoBad);
  var p = v.value;
  if (!idx.frames.some(function (f) { return f.n === p.frame; })) return err_("bad_input", MSG_.photoNoFrame);
  var live = idx.rows.filter(function (r) { return !r.gone; });
  var mineHere = live.filter(function (r) { return r.by === ctx.actor && r.frame === p.frame; }).length;
  if (mineHere >= PHOTO_LIMITS.perFrame) return err_("bad_input", MSG_.photoFrameFull);
  var mineAll = idx.rows.filter(function (r) { return r.by === ctx.actor; }).length;
  if (live.length >= PHOTO_LIMITS.perTrip || idx.total >= PHOTO_LIMITS.rowsMax || mineAll >= PHOTO_LIMITS.perPerson) return err_("bad_input", MSG_.photoTripFull);
  var book = photoBookFor(idx.total);
  var opts = { valueInputOption: "RAW", insertDataOption: "INSERT_ROWS" };
  // Write 1, the bytes. A row that did not land as one row in column A is not believed.
  var bytes = photoCall_(ctx, function () {
    return Sheets.Spreadsheets.Values.append({ values: [photoDataRow(p.id, p.data)] }, ctx.books[book], "Data!A1", opts);
  });
  var row = photoAppendedRow(bytes);
  if (!row) throw PHOTO_BUSY_;
  // Write 2, the commit. Until it lands the data row is an orphan nothing points at.
  var at = nowIso_();
  var chunks = Math.ceil(p.data.length / PHOTO_LIMITS.chunk);
  var line = [p.id, p.frame, ctx.actor, at, p.w, p.h, p.data.length, chunks, book, row, "", p.thumb];
  var commit = photoCall_(ctx, function () {
    return Sheets.Spreadsheets.Values.append({ values: [line] }, ctx.books[0], "Index!A1", opts);
  });
  photoForget_();
  if (!photoAppendedRow(commit)) throw PHOTO_BUSY_;
  return ok_({ photo: { id: p.id, frame: p.frame, by: ctx.actor, at: at, w: p.w, h: p.h } }, ctx.rev);
}

// removePhoto { id }: your own only. Its index row's gone cell says yes; rows
// are never deleted, moved or sorted, so no other photo's row number moves.
function removePhoto_(args, ctx) {
  if (typeof args.id !== "string" || !ID_RE_.test(args.id)) return err_("not_found", MSG_.photoGone);
  var idx = photoIndex_(ctx, false);
  var had = idx.rows.filter(function (r) { return r.id === args.id; })[0];
  if (!had) return err_("not_found", MSG_.photoGone);
  if (had.by !== ctx.actor) return err_("bad_input", MSG_.photoNotYours);
  if (had.gone) return ok_({ id: had.id }, ctx.rev);
  photoCall_(ctx, function () {
    return Sheets.Spreadsheets.Values.update({ values: [["yes"]] }, ctx.books[0], "Index!K" + had.ir, { valueInputOption: "RAW" });
  });
  photoForget_();
  return ok_({ id: had.id }, ctx.rev);
}

// migrate, once all ten books are there: grows an index book made before the
// stars (version 87 and earlier) to today's shape. Frames gains columns E to
// I, and the Picks and Quiet tabs are added when missing. Then each of the
// three (Frames E1:I1, Picks A1:E1, Quiet A1:D1) whose header is blank is
// made plain text and given its header, the header written last: a run cut
// short after a tab or the columns were added is finished by the next one.
// It writes no frame row, no time and no quiet row, and a header that has
// anything is never changed. Never throws and never fails a migrate; the
// answer carries no id. -> "; tabs added" (something was added or written),
// "; tabs ok" (nothing to do) or "; failed: grow".
function photoGrow_(books) {
  try {
    var id = books[0];
    var got = Sheets.Spreadsheets.get(id, { fields: "sheets.properties(sheetId,title,gridProperties.columnCount)" });
    var tabs = {};
    var taken = {};
    ((got && got.sheets) || []).forEach(function (s) {
      var p = s && s.properties;
      if (!p || typeof p.title !== "string") return;
      tabs[p.title] = p;
      taken[p.sheetId] = true;
    });
    var frames = tabs.Frames;
    if (!frames || typeof frames.sheetId !== "number") return "; failed: grow";
    var cols = Number(frames.gridProperties && frames.gridProperties.columnCount) || 0;
    var wide = PHOTO_FRAME_COLS_.length;
    var grow = [];
    if (cols < wide) grow.push({ appendDimension: { sheetId: frames.sheetId, dimension: "COLUMNS", length: wide - cols } });
    [["Picks", 3, PHOTO_PICK_COLS_], ["Quiet", 4, PHOTO_QUIET_COLS_]].forEach(function (t) {
      if (tabs[t[0]]) return;
      var props = { title: t[0], gridProperties: { rowCount: 50, columnCount: t[2].length, frozenRowCount: 1 } };
      // A sheet id already taken: Sheets chooses one (nothing depends on the ids).
      if (!taken[t[1]]) props.sheetId = t[1];
      grow.push({ addSheet: { properties: props } });
    });
    var added = false;
    if (grow.length) {
      var made = Sheets.Spreadsheets.batchUpdate({ requests: grow }, id);
      added = true;
      ((made && made.replies) || []).forEach(function (r) {
        var p = r && r.addSheet && r.addSheet.properties;
        if (p && typeof p.title === "string") tabs[p.title] = p;
      });
    }
    // [range of the header, its words, the range made plain text (null: the sheet id is not known)]
    var sheetOf = function (title) { return tabs[title] && typeof tabs[title].sheetId === "number" ? tabs[title].sheetId : null; };
    var parts = [
      ["Frames!E1:I1", PHOTO_FRAME_COLS_.slice(4), { sheetId: frames.sheetId, startColumnIndex: 4, endColumnIndex: wide }],
      ["Picks!A1:E1", PHOTO_PICK_COLS_, sheetOf("Picks") === null ? null : { sheetId: sheetOf("Picks") }],
      ["Quiet!A1:D1", PHOTO_QUIET_COLS_, sheetOf("Quiet") === null ? null : { sheetId: sheetOf("Quiet") }],
    ];
    var heads = Sheets.Spreadsheets.Values.batchGet(id, { ranges: parts.map(function (x) { return x[0]; }), valueRenderOption: "UNFORMATTED_VALUE" });
    var vr = (heads && heads.valueRanges) || [];
    var blank = parts.filter(function (x, i) {
      var cells = vr[i] && vr[i].values && vr[i].values[0] ? vr[i].values[0] : [];
      return !cells.some(function (c) { return photoText_(c) !== ""; });
    });
    var format = blank.filter(function (x) { return x[2]; }).map(function (x) {
      return { repeatCell: { range: x[2], cell: { userEnteredFormat: { numberFormat: { type: "TEXT" } } }, fields: "userEnteredFormat.numberFormat" } };
    });
    if (format.length) Sheets.Spreadsheets.batchUpdate({ requests: format }, id);
    blank.forEach(function (x) {
      Sheets.Spreadsheets.Values.update({ values: [x[1]] }, id, x[0], { valueInputOption: "RAW" });
      added = true;
    });
    try {
      cacheDrop_(PHOTO_OLD_SHAPE_);
    } catch (e) {
      // it runs out in 10 minutes anyway
    }
    photoForget_();
    return added ? "; tabs added" : "; tabs ok";
  } catch (e) {
    reportError_("photoGrow_", e, books || []);
    return "; failed: grow";
  }
}

// migrate, after its lock is let go: makes the books that are missing, grows
// an older index book (photoGrow_), then a self-test at full size on the live
// account; PHOTO_DESK is turned on only when it passes and was blank. Never
// throws, never fails a migrate, and the answer never carries an id.
// -> "off", "failed: <step>", or "on, write <ms>, read <ms>", the last two
// (once the books are all there) followed by what photoGrow_ said.
function photoSetup_() {
  var step = "create";
  var books = null;
  var grown = "";
  try {
    var props = getProps_(["PHOTO_DESK", "PHOTO_BOOKS"]);
    if (props.PHOTO_DESK === "off") return "off";
    books = photoBooksFrom(props.PHOTO_BOOKS);
    if (!books) return "failed: create";
    while (books.length < PHOTO_LIMITS.books + 1) {
      var i = books.length;
      var made = Sheets.Spreadsheets.create(photoBookSpec(i));
      var id = made && made.spreadsheetId;
      if (typeof id !== "string" || !/^[A-Za-z0-9_-]{20,80}$/.test(id)) return "failed: create";
      Sheets.Spreadsheets.batchUpdate(photoTextFormat(i), id);
      books.push(id);
      // Written after each one: a migrate cut short carries on next time.
      setProp_("PHOTO_BOOKS", JSON.stringify(books));
    }
    // An index book from before the stars gains its columns and tabs (own try/catch inside).
    grown = photoGrow_(books);
    // Already on: its self-test passed once; a later migrate writes nothing more in the books.
    if (props.PHOTO_DESK === "on") return "on, already" + grown;
    var probe = photoProbeRows();
    var opts = { valueInputOption: "RAW", insertDataOption: "INSERT_ROWS" };
    var t0 = clockMs_();
    // Data book 9, the last to be used, and the index book's Probe tab.
    step = "append";
    var dataRow = photoAppendedRow(Sheets.Spreadsheets.Values.append({ values: [probe.data] }, books[PHOTO_LIMITS.books], "Data!A1", opts));
    var probeRow = photoAppendedRow(Sheets.Spreadsheets.Values.append({ values: [probe.probe] }, books[0], "Probe!A1", opts));
    if (!dataRow || !probeRow) return "failed: append" + grown;
    var t1 = clockMs_();
    step = "read";
    var got = Sheets.Spreadsheets.Values.batchGet(books[PHOTO_LIMITS.books], { ranges: ["Data!A" + dataRow + ":I" + dataRow], valueRenderOption: "UNFORMATTED_VALUE" });
    var gotProbe = Sheets.Spreadsheets.Values.batchGet(books[0], { ranges: ["Probe!A" + probeRow + ":B" + probeRow], valueRenderOption: "UNFORMATTED_VALUE" });
    var t2 = clockMs_();
    var same = function (res, want) {
      var cells = res && res.valueRanges && res.valueRanges[0] && res.valueRanges[0].values ? res.valueRanges[0].values[0] : null;
      if (!Array.isArray(cells) || cells.length !== want.length) return false;
      for (var k = 0; k < want.length; k++) if (typeof cells[k] !== "string" || cells[k].length !== want[k].length || cells[k] !== want[k]) return false;
      return true;
    };
    var readOk = same(got, probe.data) && same(gotProbe, probe.probe);
    step = "clear";
    Sheets.Spreadsheets.Values.clear({}, books[PHOTO_LIMITS.books], "Data!A" + dataRow + ":I" + dataRow);
    Sheets.Spreadsheets.Values.clear({}, books[0], "Probe!A" + probeRow + ":B" + probeRow);
    if (!readOk) return "failed: read" + grown;
    if (clockMs_() - t0 > PHOTO_SLOW_MS_) return "failed: slow" + grown;
    var desk = getProp_("PHOTO_DESK");
    if (desk === null || desk === "") setProp_("PHOTO_DESK", "on");
    else if (desk !== "on") return "passed, PHOTO_DESK left as typed" + grown;
    return "on, write " + (t1 - t0) + ", read " + (t2 - t1) + grown;
  } catch (e) {
    reportError_("photoSetup_", e, books || []);
    return "failed: " + step + grown;
  }
}
