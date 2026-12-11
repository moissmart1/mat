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
//   (no new permission). Every request first passes photoBudget_: at most
//   PHOTO_LIMITS.apiPerMinute a minute by all photo code together, so the
//   planner sync keeps at least half of the shared Sheets API quota. A Sheets
//   error of any kind (a 429 included) is answered as `busy`, never thrown:
//   the phone keeps what it has and tries later.
// - PHOTO_BOOKS (Script Property) holds the books' ids: never sent to a
//   phone, logged or put in an error (reportError_ blanks them).
// - PHOTO_DESK (Script Property) anything but "on": every photo action
//   answers photo_off. migrate turns it on only after a live self-test.
// - Only a person on their own link: the look-only viewer, the release
//   check's key, the Claude connector and the shared key are refused.

var PHOTO_ACTIONS_ = ["photos", "photoThumbs", "photo", "addPhoto", "removePhoto"];
// Thrown inside this file only, and always caught here: the answer is busy.
var PHOTO_BUSY_ = { photoBusy: true };
var PHOTO_INDEX_CACHE_ = "photo_index";
var PHOTO_INDEX_CACHE_S_ = 20;
// The self-test's limit: both writes and reads together (migrate).
var PHOTO_SLOW_MS_ = 20000;

function photoAction_(action, args, holder) {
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
  var ctx = { actor: holder.name, books: books, rev: rev };
  try {
    if (action === "photos") return photosList_(args, ctx);
    if (action === "photoThumbs") return photoThumbs_(args, ctx);
    if (action === "photo") return photoFull_(args, ctx);
    if (action === "addPhoto") return addPhoto_(args, ctx);
    return removePhoto_(args, ctx);
  } catch (e) {
    if (e !== PHOTO_BUSY_) reportError_("photoAction_", e, books);
    return err_("busy", MSG_.photoBusy);
  }
}

// One Sheets request: counted against the minute's budget first (none left:
// busy, Sheets is not called); any error it throws is busy too.
function photoCall_(ctx, fn) {
  if (!photoBudget_()) throw PHOTO_BUSY_;
  try {
    return fn();
  } catch (e) {
    reportError_("photoCall_", e, ctx.books);
    throw PHOTO_BUSY_;
  }
}

// The minute's budget: a counter in the script cache keyed by the minute.
// True when one more request may be made (and counts it).
function photoBudget_() {
  var key = "photo_m_" + Math.floor(clockMs_() / 60000);
  var used = Number(cacheGet_(key)) || 0;
  if (used >= PHOTO_LIMITS.apiPerMinute) return false;
  try {
    cachePut_(key, String(used + 1), 120);
  } catch (e) {
    // a cache that will not keep it: the request goes ahead
  }
  return true;
}

// The frames and the index rows (columns A to K) from one request, kept for
// 20 seconds in the script cache; fresh: read past the cache (an add).
// -> { frames, rows, total }.
function photoIndex_(ctx, fresh) {
  if (!fresh) {
    var kept = cacheGet_(PHOTO_INDEX_CACHE_);
    if (kept) {
      try {
        var was = JSON.parse(kept);
        if (was && Array.isArray(was.frames) && Array.isArray(was.rows) && typeof was.total === "number") return was;
      } catch (e) {
        // unreadable: read again
      }
    }
  }
  var res = photoCall_(ctx, function () {
    return Sheets.Spreadsheets.Values.batchGet(ctx.books[0], { ranges: ["Frames!A2:D", "Index!A2:K"], valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "FORMATTED_STRING" });
  });
  var vr = (res && res.valueRanges) || [];
  var rows = photoRowsFrom(vr[1] && vr[1].values);
  var idx = { frames: photoFramesFrom(vr[0] && vr[0].values), rows: rows.rows, total: rows.total };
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

// photos { mark }: the frames and the live photos (never a thumb, a book or a
// row), or { mark, same: true } when the phone's mark is still right.
function photosList_(args, ctx) {
  var idx = photoIndex_(ctx, false);
  var live = photosLive(idx.rows);
  var mark = sha256Hex_(JSON.stringify([idx.frames, live]));
  if (args.mark === mark) return ok_({ mark: mark, same: true }, ctx.rev);
  return ok_({ mark: mark, frames: idx.frames, photos: live }, ctx.rev);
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

// migrate, after its lock is let go: makes the books that are missing, then
// a self-test at full size on the live account; PHOTO_DESK is turned on only
// when it passes and was blank. Never throws, never fails a migrate, and
// the answer never carries an id. -> "off", "failed: <step>", or "on, write <ms>, read <ms>".
function photoSetup_() {
  var step = "create";
  var books = null;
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
    // Already on: its self-test passed once; a later migrate writes nothing in the books.
    if (props.PHOTO_DESK === "on") return "on, already";
    var probe = photoProbeRows();
    var opts = { valueInputOption: "RAW", insertDataOption: "INSERT_ROWS" };
    var t0 = clockMs_();
    // Data book 9, the last to be used, and the index book's Probe tab.
    step = "append";
    var dataRow = photoAppendedRow(Sheets.Spreadsheets.Values.append({ values: [probe.data] }, books[PHOTO_LIMITS.books], "Data!A1", opts));
    var probeRow = photoAppendedRow(Sheets.Spreadsheets.Values.append({ values: [probe.probe] }, books[0], "Probe!A1", opts));
    if (!dataRow || !probeRow) return "failed: append";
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
    if (!readOk) return "failed: read";
    if (clockMs_() - t0 > PHOTO_SLOW_MS_) return "failed: slow";
    var desk = getProp_("PHOTO_DESK");
    if (desk === null || desk === "") setProp_("PHOTO_DESK", "on");
    else if (desk !== "on") return "passed, PHOTO_DESK left as typed";
    return "on, write " + (t1 - t0) + ", read " + (t2 - t1);
  } catch (e) {
    reportError_("photoSetup_", e, books || []);
    return "failed: " + step;
  }
}
