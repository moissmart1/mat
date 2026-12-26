// Pure logic. Plain global functions so Apps Script can run it as-is;
// the footer lets Node tests load the same file.

var TABS = {
  Trip: ["key", "value"],
  People: ["name", "initials", "order", "etransfer", "simplify", "email", "photo"],
  // tz: a day in its own time zone (blank: the trip's); kind: "eve" for the
  // evening before the first day; main (issue 102): the day's main thing, the
  // big line of its row in All days (blank: the app picks). All three typed in
  // the Sheet only: no action writes them.
  Days: ["date", "city", "title", "line_jp", "line_en", "line_colour", "from_jp", "from_en", "to_jp", "to_en", "lat", "lng", "tz", "kind", "main"],
  Stops: ["id", "date", "time", "title", "detail", "getting_there", "travel_min", "fixed", "place", "sign_jp", "booked", "link", "photo", "note", "deleted_at", "lat", "lng", "tk_ref", "tk_name", "tk_people", "tk_seat", "name_jp", "address_jp", "tk_later", "boards", "tk_how", "tk_manage", "tz", "ride"],
  // address_en, phone (issue 88): the stay as a visitor writes it on a form, and its phone.
  // self_checkin, entry (issue 136): "yes" for a self check-in stay, and how
  // to get in (the door code first). The entry is private: never in History's
  // words, the release check's load or the connector.
  Stays: ["id", "name", "name_jp", "address_jp", "first_night", "last_night", "note", "place", "link", "photo", "deleted_at", "lat", "lng", "tk_ref", "tk_name", "tk_people", "tk_room", "address_en", "phone", "self_checkin", "entry"],
  Expenses: ["id", "day", "title", "amount", "currency", "rate", "paid_by", "split", "split_mode", "split_vals", "note", "kind", "receipt", "added_by", "added_at", "deleted_at", "planner_id"],
  Settlements: ["id", "from", "to", "cad", "stamped_by", "stamped_at", "seed", "rot", "removed_at", "jpy", "rate"],
  Log: ["id", "at", "who", "via", "action", "kind", "ref", "summary", "before", "after", "undoes", "undone_by"],
  Todos: ["id", "item", "book_by", "status", "note", "link", "claimed_by", "ticked_by", "ticked_at", "ticked_item", "planner_written", "planner_was", "gone", "who"],
  StampDefs: ["id", "date", "name_ja", "name_en", "place", "motif", "ink", "shape"],
  Stamps: ["id", "def", "who", "at", "seed", "gone", "here"],
  // The real ticket on a stop: one row per picture (no data), and the
  // pictures' base64 in chunks, one cell each (README, The ticket on a stop).
  // planner_id: the line of the planner's Tickets list a picture came from
  // ("T007:<print>"), set only by an add from the list (auto-add).
  // stay: the stay a picture is on (a booking), set instead of stop.
  // role: "" a ticket (every picture until version 50), "booking" a booking
  // page (confirmation, itinerary, receipt); a stay's pictures are always "".
  // paper: the paper a picture is on (issue #94), set instead of stop or stay.
  Tickets: ["id", "stop", "who", "seat", "page", "mime", "w", "h", "size", "chunks", "by", "at", "gone", "planner_id", "stay", "role", "paper"],
  TicketData: ["ticket", "n", "data"],
  // Papers for the whole trip (issue #94): insurance, an eSIM, a rail pass, a
  // passport copy. Their pictures are Tickets rows with paper set.
  Papers: ["id", "kind", "title", "note", "added_by", "added_at", "deleted_at"],
  // Meals (the meal line on each day's ticket): one row per pick (rank 1 or
  // 2), or one row for a meal that needs no pick (status: included, flight,
  // planned). Typed into the Sheet only and read-only in the app: no action
  // writes it. img, credit: an optional Commons photo of a pick and its credit. why: one line on why it was recommended. place_id: the shop's Google place id (Places.js), the only thing of Google's kept.
  Meals: ["date", "meal", "rank", "status", "time", "name", "name_jp", "order", "walk", "note", "score", "maps_q", "img", "credit", "why", "place_id"],
  // Bags (the allowance on a flight's stub): one row per flight, or per flight and
  // person where fares differ (who: a People name; blank = everyone). Typed into
  // the Sheet only and read-only in the app: no action writes it.
  Bags: ["flight", "date", "who", "cabin_kg", "cabin_pcs", "cabin_size", "checked_kg", "checked_pcs", "board", "board_note", "drop_min", "checkin_min", "gate_min", "where", "notes", "checked_on"],
};

var KINDS = ["food", "transport", "stay", "activity", "shopping"];

// Every column is plain text (so Sheets never turns "1/2" into a date or
// "0012" into 12) except these numbers and booleans.
var NUMBER_COLUMNS_ = ["amount", "rate", "cad", "seed", "rot", "order", "travel_min", "jpy"];
var LOG_NUMBER_COLUMNS_ = ["id", "undoes", "undone_by"];
var BOOLEAN_COLUMNS_ = ["simplify", "fixed", "booked"];

function isTextColumn(tab, header) {
  // Meals is all text: its "order" is what to order, not People's number.
  if (tab === "Meals") return true;
  // Bags is all text too, so 7 stays 7 and 0 stays 0.
  if (tab === "Bags") return true;
  if (NUMBER_COLUMNS_.indexOf(header) !== -1 || BOOLEAN_COLUMNS_.indexOf(header) !== -1) return false;
  if (tab === "Log" && LOG_NUMBER_COLUMNS_.indexOf(header) !== -1) return false;
  return true;
}

var ID_RE_ = /^[A-Za-z0-9][A-Za-z0-9_-]{7,39}$/;
var DAY_RE_ = /^\d{4}-\d{2}-\d{2}$/;

function sanitizeCell(v) {
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(v)) return "'" + v;
  return v;
}

// Undoes sanitizeCell on read, whether or not Sheets kept the apostrophe in a
// plain-text cell: "'" followed by = + - @ tab or CR loses that one apostrophe.
function unsanitizeCell(v) {
  if (typeof v === "string" && /^'[=+\-@\t\r]/.test(v)) return v.slice(1);
  return v;
}

function rowToObj(headers, row) {
  var o = {};
  for (var i = 0; i < headers.length; i++) o[headers[i]] = i < row.length ? unsanitizeCell(row[i]) : "";
  return o;
}

// ---- a whole tab from the Sheets API (readTables_, Sheets.js) ----

// An error as a cell shows it ("#N/A", "#REF!", "#NAME?"), or one still being worked out.
var GRID_ERROR_RE_ = /^(#\S*[!?]|#N\/\S+|Loading\.*)$/;

// A tab's cells as the API gives them (trailing empty cells and rows left
// out) -> { headers, rows } as getValues() gives them: every row as wide as
// the widest, "" for an empty cell. null when it can't be sure of being the
// same: no header row, a header that is not text, an error in a cell, or a
// value that is not a text, a number or a yes/no.
function gridTable(values) {
  if (!Array.isArray(values) || !values.length) return null;
  var width = 0;
  for (var i = 0; i < values.length; i++) {
    if (!Array.isArray(values[i])) return null;
    width = Math.max(width, values[i].length);
  }
  var full = [];
  var named = false;
  for (var r = 0; r < values.length; r++) {
    var row = [];
    for (var c = 0; c < width; c++) {
      var v = c < values[r].length ? values[r][c] : "";
      if (v === undefined || v === null) v = "";
      if (typeof v === "string") {
        if (GRID_ERROR_RE_.test(v)) return null;
      } else if (r === 0 || (typeof v !== "number" && typeof v !== "boolean")) return null;
      if (r === 0 && v !== "") named = true;
      row.push(v);
    }
    full.push(row);
  }
  return named ? { headers: full[0], rows: full.slice(1) } : null;
}

// The columns that hold a number in any row, neighbours together: [{ from, to }], 0-based.
function numberSpans(table) {
  var out = [];
  for (var c = 0; c < table.headers.length; c++) {
    if (!table.rows.some(function (row) { return typeof row[c] === "number"; })) continue;
    if (out.length && out[out.length - 1].to === c - 1) out[out.length - 1].to = c;
    else out.push({ from: c, to: c });
  }
  return out;
}

// Whether two readings of a tab's rows (as rowToObj gives them; null: no such
// tab) are the same in every column, kind and value. Rows with nothing in
// them at the end of the first don't count: the API leaves them out, and
// nothing reads them.
function sameRows(was, now) {
  if (was === null || now === null) return was === now;
  var own = Object.prototype.hasOwnProperty;
  var n = was.length;
  while (n > now.length && Object.keys(was[n - 1]).every(function (k) { return was[n - 1][k] === ""; })) n--;
  if (n !== now.length) return false;
  return now.every(function (b, i) {
    var a = was[i];
    return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(function (k) {
      if (!own.call(b, k)) return false;
      if (a[k] instanceof Date && b[k] instanceof Date) return a[k].getTime() === b[k].getTime();
      return a[k] === b[k];
    });
  });
}

// The columns that hold a date, a time or an error in any row: what keeps a
// tab from being read by the API. Only names the app itself gave (TABS).
function slowColumns(tab, rows) {
  return (TABS[tab] || []).filter(function (k) {
    return (rows || []).some(function (r) { return r[k] instanceof Date || (typeof r[k] === "string" && GRID_ERROR_RE_.test(r[k])); });
  });
}

// Whether every number in columns from..to is the same number in `again`:
// those cells read once more with dates as words, from row 2 down.
function sameNumbers(table, from, to, again) {
  if (!Array.isArray(again)) return false;
  return table.rows.every(function (row, r) {
    for (var c = from; c <= to; c++) {
      if (typeof row[c] === "number" && (!Array.isArray(again[r]) || again[r][c - from] !== row[c])) return false;
    }
    return true;
  });
}

function objToRow(headers, obj) {
  return headers.map(function (h) {
    var v = obj[h];
    return v === undefined || v === null ? "" : sanitizeCell(v);
  });
}

// ---- input checking ----

function fail_(message) { return { ok: false, message: message }; }

function isObj_(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }

function round2_(n) {
  var s = String(n);
  if (s.indexOf("e") !== -1) return Math.round(n * 100) / 100;
  return Number(Math.round(Number(s + "e2")) + "e-2");
}

function cents_(n) { return Math.round(Number(String(round2_(n)) + "e2")); }

function realDay_(s) {
  var y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
  if (m < 1 || m > 12 || d < 1) return false;
  var leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  var dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= dim[m - 1];
}

function validateExpense(input, peopleNames) {
  if (!isObj_(input)) return fail_("That didn’t come through properly.");
  var id = input.id, day = input.day, title = input.title, amount = input.amount;
  if (typeof id !== "string" || !ID_RE_.test(id)) return fail_("That line has a bad id.");
  if (typeof day !== "string" || (day !== "pre" && (!DAY_RE_.test(day) || !realDay_(day)))) return fail_("Pick a day.");
  if (typeof title !== "string") return fail_("Say what it was for.");
  title = title.trim();
  if (!title) return fail_("Say what it was for.");
  if (title.length > 80) return fail_("Keep the name under 80 letters.");
  if (typeof amount !== "number" || !isFinite(amount)) return fail_("Put in an amount.");
  if (input.currency !== "JPY" && input.currency !== "CAD") return fail_("Use yen or Canadian dollars.");
  var currency = input.currency;
  amount = currency === "JPY" ? Math.round(amount) : round2_(amount);
  if (!(amount > 0)) return fail_("The amount has to be more than zero.");
  if (amount > 10000000) return fail_("That amount is too big.");
  if (typeof input.paidBy !== "string" || peopleNames.indexOf(input.paidBy) === -1) return fail_("Pick who paid.");
  var split = input.split;
  if (!Array.isArray(split) || split.length === 0) return fail_("Pick who shares it.");
  for (var i = 0; i < split.length; i++) {
    if (typeof split[i] !== "string" || peopleNames.indexOf(split[i]) === -1) return fail_("Someone in the split isn’t on this trip.");
    if (split.indexOf(split[i]) !== i) return fail_("Someone is in the split twice.");
  }
  var note = input.note === undefined || input.note === null ? "" : input.note;
  if (typeof note !== "string") return fail_("The note didn’t come through properly.");
  note = note.trim();
  if (note.length > 200) return fail_("Keep the note under 200 letters.");
  var kind = input.kind === undefined || input.kind === null ? "" : input.kind;
  if (kind !== "" && KINDS.indexOf(kind) === -1) return fail_("That kind isn’t one we know.");
  var mode = input.splitMode === undefined || input.splitMode === null || input.splitMode === "" ? "equal" : input.splitMode;
  var vals = input.splitVals === undefined || input.splitVals === null ? [] : input.splitVals;
  if (!Array.isArray(vals)) return fail_("The split didn’t come through properly.");
  if (mode === "equal") {
    vals = [];
  } else if (mode === "parts") {
    if (vals.length !== split.length) return fail_("Give every person a share.");
    for (var p = 0; p < vals.length; p++) {
      if (typeof vals[p] !== "number" || vals[p] % 1 !== 0 || vals[p] < 1 || vals[p] > 99) return fail_("Shares must be whole numbers from 1 to 99.");
    }
  } else if (mode === "exact") {
    if (vals.length !== split.length) return fail_("Give every person an amount.");
    var sum = 0;
    var rounded = [];
    for (var x = 0; x < vals.length; x++) {
      var v = vals[x];
      if (typeof v !== "number" || !isFinite(v) || !(v > 0)) return fail_("Every amount has to be more than zero.");
      var units = currency === "JPY" ? Math.round(v) : cents_(v);
      if (units < 1) return fail_("Every amount has to be at least " + (currency === "JPY" ? "one yen." : "one cent."));
      sum += units;
      rounded.push(currency === "JPY" ? units : units / 100);
    }
    var total = currency === "JPY" ? amount : cents_(amount);
    if (sum !== total) return fail_("The amounts don’t add up to the total.");
    vals = rounded;
  } else {
    return fail_("That way of splitting isn’t one we know.");
  }
  return {
    ok: true,
    value: { id: id, day: day, title: title, amount: amount, currency: currency, paidBy: input.paidBy, split: split.slice(), splitMode: mode, splitVals: vals.slice(), note: note, kind: kind },
  };
}

function validatePayment(input, peopleNames) {
  if (!isObj_(input)) return fail_("That didn’t come through properly.");
  if (typeof input.id !== "string" || !ID_RE_.test(input.id)) return fail_("That payment has a bad id.");
  if (typeof input.from !== "string" || peopleNames.indexOf(input.from) === -1) return fail_("Pick who paid.");
  if (typeof input.to !== "string" || peopleNames.indexOf(input.to) === -1) return fail_("Pick who got paid.");
  if (input.from === input.to) return fail_("Nobody can pay themselves.");
  if (typeof input.cad !== "number" || !isFinite(input.cad)) return fail_("Put in an amount.");
  var cad = round2_(input.cad);
  if (!(cad > 0)) return fail_("The amount has to be more than zero.");
  if (cad > 100000) return fail_("That amount is too big.");
  if (typeof input.seed !== "number" || input.seed % 1 !== 0 || input.seed < 1) return fail_("That payment is missing its stamp.");
  if (typeof input.rot !== "number" || !isFinite(input.rot)) return fail_("That payment is missing its stamp.");
  var value = { id: input.id, from: input.from, to: input.to, cad: cad, seed: input.seed, rot: input.rot };
  // A payment handed over in yen (#100): the yen (whole, above zero) and the
  // rate it was turned into dollars at, both or neither. cad is still what
  // counts, and must be the yen at that rate to the cent.
  var hasJpy = input.jpy !== undefined && input.jpy !== null;
  var hasRate = input.rate !== undefined && input.rate !== null;
  if (hasJpy || hasRate) {
    var jpy = input.jpy;
    var rate = input.rate;
    if (!hasJpy || !hasRate || typeof jpy !== "number" || typeof rate !== "number" || !isFinite(jpy) || !isFinite(rate) || jpy % 1 !== 0 || !(jpy > 0) || !(rate > 0) || Math.abs(cad - jpy / rate) > 0.01 + 1e-9) {
      return fail_(PAYMENT_YEN_MISMATCH_);
    }
    value.jpy = jpy;
    value.rate = rate;
  }
  return { ok: true, value: value };
}
var PAYMENT_YEN_MISMATCH_ = "That yen amount doesn\u2019t match its dollars.";

// A person's picture (Task 16): a square JPEG the phone has already shrunk,
// as a data address, or "" for none. Nothing else is ever stored or drawn.
var PHOTO_RE_ = /^data:image\/jpeg;base64,[A-Za-z0-9+\/]+={0,2}$/;
var PHOTO_MAX_ = 12000;
var PHOTO_BAD_ = "That picture couldn\u2019t be used. Try another.";
var PHOTO_HEAD_ = "data:image/jpeg;base64,";
// The address's shape, and its base64 part in whole 4-character groups.
function isPhoto_(ph) {
  return PHOTO_RE_.test(ph) && (ph.length - PHOTO_HEAD_.length) % 4 === 0;
}

function validatePersonPatch(patch) {
  if (!isObj_(patch)) return fail_("That didn’t come through properly.");
  var out = {};
  var keys = Object.keys(patch);
  if (keys.length === 0) return fail_("Nothing to change.");
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (k === "etransfer") {
      if (typeof patch.etransfer !== "string") return fail_("The e-Transfer address didn’t come through properly.");
      var t = patch.etransfer.trim();
      if (t.length > 80) return fail_("Keep the e-Transfer address under 80 letters.");
      out.etransfer = t;
    } else if (k === "simplify") {
      if (typeof patch.simplify !== "boolean") return fail_("Simplify has to be on or off.");
      out.simplify = patch.simplify;
    } else if (k === "photo") {
      var ph = patch.photo;
      if (typeof ph !== "string" || ph.length > PHOTO_MAX_ || (ph !== "" && !isPhoto_(ph))) return fail_(PHOTO_BAD_);
      out.photo = ph;
    } else {
      return fail_("You can only change the e-Transfer address, Simplify and your picture.");
    }
  }
  return { ok: true, value: out };
}

// ---- stops, stays and day headers ----

var DAY_PATCH_KEYS = ["city", "title", "lineJp", "lineEn", "lineColour", "fromJp", "fromEn", "toJp", "toEn"];
var TIME_RE_ = /^([01]\d|2[0-3]):[0-5]\d$/;
var COLOUR_RE_ = /^#[0-9A-Fa-f]{6}$/;

// The trimmed link when it is http(s) with no spaces and not too long, else "".
function safeUrl(v) {
  if (typeof v !== "string") return "";
  var t = v.trim();
  return t.length <= 500 && /^https?:\/\/\S+$/i.test(t) ? t : "";
}

// A picture address has to be https (a stop's photo is only checked as a link;
// a stay's is held to the https the message promises).
function safeHttpsUrl(v) {
  var u = safeUrl(v);
  return /^https:/i.test(u) ? u : "";
}

function optPhoto_(v, message) {
  if (v === undefined || v === null) return { ok: true, value: "" };
  if (typeof v !== "string") return fail_(message);
  if (v.trim() === "") return { ok: true, value: "" };
  // safeUrl takes nothing over 500 letters: say so, not that it isn't https.
  if (v.trim().length > 500) return fail_("That picture link is too long.");
  var u = safeHttpsUrl(v);
  return u ? { ok: true, value: u } : fail_(message);
}

function dayLabel(date) {
  var s = String(date);
  if (!DAY_RE_.test(s) || !realDay_(s)) return s;
  var d = new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))));
  var wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  var mo = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  return wd + " " + mo + " " + d.getUTCDate();
}

function validDay_(v) { return typeof v === "string" && DAY_RE_.test(v) && realDay_(v); }

// Optional text: absent is "", otherwise a string trimmed and kept to max letters.
function optText_(v, max, tooLong) {
  if (v === undefined || v === null) return { ok: true, value: "" };
  if (typeof v !== "string") return fail_("That didn’t come through properly.");
  var t = v.trim();
  if (t.length > max) return fail_(tooLong);
  return { ok: true, value: t };
}

// Optional link: absent or blank is "", otherwise it has to be http(s).
function optLink_(v, message) {
  if (v === undefined || v === null) return { ok: true, value: "" };
  if (typeof v !== "string") return fail_(message);
  if (v.trim() === "") return { ok: true, value: "" };
  var u = safeUrl(v);
  return u ? { ok: true, value: u } : fail_(message);
}

// A place is plain words or a pasted Maps link; anything starting http has to be a good link.
function optPlace_(v) {
  var r = optText_(v, 200, "Keep the place under 200 letters.");
  if (!r.ok) return r;
  if (/^https?:/i.test(r.value) && !safeUrl(r.value)) return fail_("That map link didn’t come through properly.");
  return r;
}

function optFlag_(v, message) {
  if (v === undefined || v === null) return { ok: true, value: false };
  if (typeof v !== "boolean") return fail_(message);
  return { ok: true, value: v };
}

// ---- where things are (lat, lng: numbers kept as text, "" when unknown) ----

var COORD_RE_ = /^-?\d{1,3}(\.\d+)?$/;
var COORD_BAD_ = "That map position didn\u2019t come through properly.";

// A coordinate as the Sheet keeps it: the number as text, else "".
function coordText_(v, max) {
  if (v === undefined || v === null || v === "") return "";
  var t = String(v).trim();
  if (!COORD_RE_.test(t)) return "";
  var n = Number(t);
  return isFinite(n) && Math.abs(n) <= max ? String(n) : "";
}

// { lat, lng } from a row: both or neither.
function coordsOf_(o) {
  var lat = coordText_(o.lat, 90);
  var lng = coordText_(o.lng, 180);
  return lat !== "" && lng !== "" ? { lat: lat, lng: lng } : { lat: "", lng: "" };
}

// Optional coordinates sent by the app (from a pasted Maps link): two
// strings, both empty (not on the map) or both a coordinate.
function optCoords_(lat, lng) {
  if ((lat === undefined || lat === null) && (lng === undefined || lng === null)) return { ok: true, value: { lat: "", lng: "" } };
  if (typeof lat !== "string" || typeof lng !== "string") return fail_(COORD_BAD_);
  if (lat.trim() === "" && lng.trim() === "") return { ok: true, value: { lat: "", lng: "" } };
  var c = { lat: coordText_(lat, 90), lng: coordText_(lng, 180) };
  if (c.lat === "" || c.lng === "") return fail_(COORD_BAD_);
  return { ok: true, value: c };
}

// Metres between two { lat, lng } (numbers or text), along the ground; NaN when either is not a coordinate.
function metresBetween_(a, b) {
  var p = coordsOf_(a || {}), q = coordsOf_(b || {});
  if (p.lat === "" || q.lat === "") return NaN;
  var rad = Math.PI / 180;
  var dLat = (Number(q.lat) - Number(p.lat)) * rad, dLng = (Number(q.lng) - Number(p.lng)) * rad;
  var h = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(Number(p.lat) * rad) * Math.cos(Number(q.lat) * rad) * Math.pow(Math.sin(dLng / 2), 2);
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// The position in a pasted Google Maps link (the place's pin !3d..!4d.., else,
// only in a place or search link, the map's centre @lat,lng), or null. Never
// from a directions link (its start may be where someone was) or a bare map
// view. The same rule as js/geo.js pointFromLink.
function pointFromLink(text) {
  if (typeof text !== "string") return null;
  var s = text.trim();
  if (/\/dir\//i.test(s)) return null;
  var m = /!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/.exec(s);
  if (!m && /\/(?:place|search)\//i.test(s)) m = /@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/.exec(s);
  if (!m) return null;
  var c = coordsOf_({ lat: m[1], lng: m[2] });
  return c.lat === "" ? null : c;
}

function validateStop(input, dayDates) {
  if (!isObj_(input)) return fail_("That didn’t come through properly.");
  if (typeof input.id !== "string" || !ID_RE_.test(input.id)) return fail_("That stop has a bad id.");
  if (!validDay_(input.date) || dayDates.indexOf(input.date) === -1) return fail_("Pick a day of the trip.");
  if (typeof input.title !== "string" || input.title.trim() === "") return fail_("Say what it is.");
  var title = input.title.trim();
  if (title.length > 80) return fail_("Keep the name under 80 letters.");
  var time = input.time === undefined || input.time === null ? "" : input.time;
  if (typeof time !== "string" || (time !== "" && !TIME_RE_.test(time))) return fail_("Use a time like 14:30.");
  var travel = input.travelMin === undefined || input.travelMin === null || input.travelMin === "" ? 0 : input.travelMin;
  if (typeof travel !== "number" || travel % 1 !== 0 || travel < 0 || travel > 600) return fail_("Minutes to get there must be a whole number from 0 to 600.");
  var detail = optText_(input.detail, 120, "Keep the detail under 120 letters.");
  if (!detail.ok) return detail;
  var there = optText_(input.gettingThere, 300, "Keep the directions under 300 letters.");
  if (!there.ok) return there;
  var fixed = optFlag_(input.fixed, "Fixed has to be on or off.");
  if (!fixed.ok) return fixed;
  var place = optPlace_(input.place);
  if (!place.ok) return place;
  var sign = optText_(input.signJp, 20, "Keep the sign name under 20 letters.");
  if (!sign.ok) return sign;
  var booked = optFlag_(input.booked, "Booked has to be on or off.");
  if (!booked.ok) return booked;
  var link = optLink_(input.link, "That link has to start with https://.");
  if (!link.ok) return link;
  var photo = optLink_(input.photo, "That photo link has to start with https://.");
  if (!photo.ok) return photo;
  var note = optText_(input.note, 300, "Keep the note under 300 letters.");
  if (!note.ok) return note;
  var at = optCoords_(input.lat, input.lng);
  if (!at.ok) return at;
  var facts = {};
  for (var i = 0; i < TICKET_FACTS_.length; i++) {
    var key = TICKET_FACTS_[i];
    var max = key === "tkHow" ? 200 : key === "tkManage" ? 500 : TICKET_LIMITS.fact;
    var fact = optText_(input[key], max, "Keep each ticket detail under " + max + " letters.");
    if (key === "tkManage" && fact.ok && fact.value && !safeHttpsUrl(fact.value)) return fail_("The manage link has to start with https://.");
    if (!fact.ok) return fact;
    facts[key] = fact.value;
  }
  // For a taxi driver (#95): the stay's own words and limits.
  var nameJp = optText_(input.nameJp, 80, "Keep the Japanese name under 80 letters.");
  if (!nameJp.ok) return nameJp;
  var addressJp = optText_(input.addressJp, 200, "Keep the address under 200 letters.");
  if (!addressJp.ok) return addressJp;
  // A real ticket still to come (version 50): not a fact shown to staff.
  var later = tkLaterOf_(input.tkLater);
  if (later === null) return fail_("That ticket still to come didn’t come through properly.");
  // When a flight boards (#140): "HH:MM" or "", typed beside "Boarding pass".
  var boards = input.boards === undefined || input.boards === null ? "" : input.boards;
  if (typeof boards !== "string" || (boards !== "" && !TIME_RE_.test(boards))) return fail_("Use a boarding time like 09:20.");
  // A train's or bus's ride card line (js/ride.js; 2026-12-11): typed in the Sheet, kept as text.
  var ride = optText_(input.ride, 400, "Keep the ride line under 400 letters.");
  if (!ride.ok) return ride;
  return {
    ok: true,
    value: { id: input.id, date: input.date, time: time, title: title, detail: detail.value, gettingThere: there.value, travelMin: travel, fixed: fixed.value, place: place.value, signJp: sign.value, booked: booked.value, link: link.value, photo: photo.value, note: note.value, lat: at.value.lat, lng: at.value.lng, tkRef: facts.tkRef, tkName: facts.tkName, tkPeople: facts.tkPeople, tkSeat: facts.tkSeat, tkHow: facts.tkHow, tkManage: facts.tkManage, nameJp: nameJp.value, addressJp: addressJp.value, tkLater: later, boards: boards, ride: ride.value },
  };
}

// A stop's real ticket still to come: "" (none), "boarding" (a boarding pass
// at check-in), "pickup" (collected there) or "later" (it has not come yet).
// undefined and null are ""; anything else is null (refused).
var TK_LATER_ = ["", "boarding", "pickup", "later"];
function tkLaterOf_(v) {
  if (v === undefined || v === null) return "";
  return typeof v === "string" && TK_LATER_.indexOf(v) !== -1 ? v : null;
}

// { ok, value: the row's own } when v is the row's value now (trimmed alike), else null.
function keptForm_(v, was) {
  if (typeof v !== "string" || typeof was !== "string" || was.trim() === "") return null;
  return v.trim() === was.trim() ? { ok: true, value: was } : null;
}

// The longest entry on a self check-in stay (issue 136).
var ENTRY_MAX_ = 200;

// A stay's phone: digits, spaces, +, - and brackets, at least one digit.
var PHONE_RE_ = /^(?=.*[0-9])[0-9 +()\-]+$/;

// kept (an edit; fix round 1, I1): the stay's address for forms and phone as
// the row holds them now. A value the save leaves as it is passes unchecked,
// so one typed by hand in the Sheet never blocks a note or booking edit;
// only a new value is held to the limits and the phone's pattern.
function validateStay(input, kept) {
  if (!isObj_(input)) return fail_("That didn’t come through properly.");
  if (typeof input.id !== "string" || !ID_RE_.test(input.id)) return fail_("That stay has a bad id.");
  if (typeof input.name !== "string" || input.name.trim() === "") return fail_("Say where you’re staying.");
  var name = input.name.trim();
  if (name.length > 80) return fail_("Keep the name under 80 letters.");
  var nameJp = optText_(input.nameJp, 80, "Keep the Japanese name under 80 letters.");
  if (!nameJp.ok) return nameJp;
  var addressJp = optText_(input.addressJp, 200, "Keep the address under 200 letters.");
  if (!addressJp.ok) return addressJp;
  if (!validDay_(input.firstNight) || !validDay_(input.lastNight)) return fail_("Pick the first and last night.");
  if (input.lastNight < input.firstNight) return fail_("The last night can’t be before the first.");
  var note = optText_(input.note, 300, "Keep the note under 300 letters.");
  if (!note.ok) return note;
  var place = optPlace_(input.place);
  if (!place.ok) return place;
  var link = optLink_(input.link, "That link has to start with https://.");
  if (!link.ok) return link;
  var photo = optPhoto_(input.photo, "That photo link has to start with https://.");
  if (!photo.ok) return photo;
  // The booking on a stay: four facts, as a stop's ticket has (Room where a stop says Seat).
  var facts = {};
  for (var i = 0; i < STAY_FACTS_.length; i++) {
    var fact = optText_(input[STAY_FACTS_[i]], TICKET_LIMITS.fact, "Keep each booking detail under " + TICKET_LIMITS.fact + " letters.");
    if (!fact.ok) return fact;
    facts[STAY_FACTS_[i]] = fact.value;
  }
  // For forms (issue 88): the address in Latin letters and the phone.
  var keptAddress = keptForm_(input.addressEn, kept && kept.addressEn);
  var addressEn = keptAddress || optText_(input.addressEn, 160, "Keep the address for forms under 160 letters.");
  if (!addressEn.ok) return addressEn;
  var keptPhone = keptForm_(input.phone, kept && kept.phone);
  var phone = keptPhone || optText_(input.phone, 24, "Keep the phone number under 24 letters.");
  if (!phone.ok) return phone;
  if (!keptPhone && phone.value !== "" && !PHONE_RE_.test(phone.value)) return fail_("A phone number has only digits, spaces, +, - and brackets.");
  // Self check-in (issue 136): a yes or no, and how to get in, line breaks kept.
  // An entry the save leaves as it is passes unchecked, as the address for forms.
  if (input.selfCheckin !== undefined && typeof input.selfCheckin !== "boolean") return fail_("That didn’t come through properly.");
  var entry = keptForm_(input.entry, kept && kept.entry) || optText_(input.entry, ENTRY_MAX_, "Keep the entry under " + ENTRY_MAX_ + " letters.");
  if (!entry.ok) return entry;
  return {
    ok: true,
    value: { id: input.id, name: name, nameJp: nameJp.value, addressJp: addressJp.value, firstNight: input.firstNight, lastNight: input.lastNight, note: note.value, place: place.value, link: link.value, photo: photo.value, tkRef: facts.tkRef, tkName: facts.tkName, tkPeople: facts.tkPeople, tkRoom: facts.tkRoom, addressEn: addressEn.value, phone: phone.value, selfCheckin: input.selfCheckin === true, entry: entry.value.replace(/\r\n?/g, "\n") },
  };
}

// ---- papers for the whole trip (issue #94) ----
// A paper as the phone sends it: { id, kind, title, note }. kind is one of
// PAPER_KINDS; title up to 60 letters (needed); note up to 140, one line.
var PAPER_KINDS = ["insurance", "esim", "pass", "passport", "other"];
var PAPER_LIMITS = { title: 60, note: 140 };
// A paper's id: the app's own ids, or a short one typed into the Sheet by hand ("p1").
var PAPER_ID_RE_ = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
function validatePaper(input) {
  if (!isObj_(input)) return fail_("That didn’t come through properly.");
  if (typeof input.id !== "string" || !PAPER_ID_RE_.test(input.id)) return fail_("That paper has a bad id.");
  if (PAPER_KINDS.indexOf(input.kind) === -1) return fail_("Pick what kind of paper it is.");
  if (typeof input.title !== "string" || input.title.trim() === "") return fail_("Give the paper a name.");
  var title = input.title.replace(/\s+/g, " ").trim();
  if (title.length > PAPER_LIMITS.title) return fail_("Keep the name under " + PAPER_LIMITS.title + " letters.");
  var note = optText_(typeof input.note === "string" ? input.note.replace(/\s+/g, " ") : input.note, PAPER_LIMITS.note, "Keep the note under " + PAPER_LIMITS.note + " letters.");
  if (!note.ok) return note;
  return { ok: true, value: { id: input.id, kind: input.kind, title: title, note: note.value } };
}

function validateDayPatch(patch) {
  if (!isObj_(patch)) return fail_("That didn’t come through properly.");
  var keys = Object.keys(patch);
  if (keys.length === 0) return fail_("Nothing to change.");
  var out = {};
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (DAY_PATCH_KEYS.indexOf(k) === -1) return fail_("Only a day’s city, title, line and places can be changed.");
    var v = patch[k];
    if (typeof v !== "string") return fail_("That didn’t come through properly.");
    v = v.trim();
    if (k === "lineColour") {
      if (v !== "" && !COLOUR_RE_.test(v)) return fail_("Use a colour like #2FB6E8.");
    } else if (k === "title") {
      if (v.length > 80) return fail_("Keep the title under 80 letters.");
    } else if (v.length > 60) {
      return fail_("Keep each line, city and place under 60 letters.");
    }
    out[k] = v;
  }
  return { ok: true, value: out };
}

// ---- sheet row -> API shape ----

function cellDate_(v) {
  if (v instanceof Date) {
    if (isNaN(v.getTime())) return "";
    if (typeof Utilities !== "undefined" && typeof Session !== "undefined") return Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd");
    return v.toISOString().slice(0, 10);
  }
  return v === undefined || v === null ? "" : String(v);
}

function cellStamp_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? "" : v.toISOString();
  return v === undefined || v === null ? "" : String(v);
}

function cellText_(v) { return v === undefined || v === null ? "" : String(v); }

function cellNum_(v) {
  if (v === "" || v === undefined || v === null) return 0;
  var n = Number(v);
  return isFinite(n) ? n : 0;
}

function cellList_(v) {
  if (v === undefined || v === null || v === "") return [];
  if (Array.isArray(v)) return v.map(cellText_);
  return String(v).split(",").map(function (s) { return s.trim(); }).filter(function (s) { return s !== ""; });
}

function cellSet_(v) { return v !== undefined && v !== null && v !== "" && !(v instanceof Date && isNaN(v.getTime())); }

function expenseFromRow(o) {
  return {
    id: cellText_(o.id),
    day: cellDate_(o.day),
    title: cellText_(o.title),
    amount: cellNum_(o.amount),
    currency: cellText_(o.currency),
    rate: cellNum_(o.rate),
    paidBy: cellText_(o.paid_by),
    split: cellList_(o.split),
    splitMode: cellText_(o.split_mode) || "equal",
    splitVals: cellList_(o.split_vals).map(Number),
    note: cellText_(o.note),
    kind: cellText_(o.kind),
    addedBy: cellText_(o.added_by),
    addedAt: cellStamp_(o.added_at),
    deleted: cellSet_(o.deleted_at),
  };
}

function paymentFromRow(o) {
  var p = {
    id: cellText_(o.id),
    from: cellText_(o.from),
    to: cellText_(o.to),
    cad: cellNum_(o.cad),
    stampedBy: cellText_(o.stamped_by),
    stampedAt: cellStamp_(o.stamped_at),
    seed: cellNum_(o.seed),
    rot: cellNum_(o.rot),
    removed: cellSet_(o.removed_at),
  };
  // Handed over in yen (#100): only when both cells hold a figure.
  var jpy = cellNum_(o.jpy);
  var rate = cellNum_(o.rate);
  if (jpy > 0 && rate > 0) {
    p.jpy = jpy;
    p.rate = rate;
  }
  return p;
}

function personFromRow(o) {
  var off = o.simplify === false || String(o.simplify).trim().toUpperCase() === "FALSE";
  return { name: cellText_(o.name), initials: cellText_(o.initials), etransfer: cellText_(o.etransfer), simplify: !off, photo: cellText_(o.photo) };
}

function cellBool_(v) { return v === true || String(v).trim().toUpperCase() === "TRUE"; }

// A stop's time cell as "HH:MM", or "" when it holds no readable time. Typed
// by hand it may lack the leading zero (9:30). Sheets may hand a time cell
// back as a fraction of a day (0.5 is 12:00) or as a Date on its zero day in
// the sheet's zone: like cellDate_, that Date is read in the script's zone,
// and only on Apps Script; a reading with stray seconds (an old zone's local
// mean time on that 1899 day) is not trusted and counts as no time.
function cellTime_(v) {
  if (v instanceof Date) {
    if (isNaN(v.getTime()) || typeof Utilities === "undefined" || typeof Session === "undefined") return "";
    var hms = Utilities.formatDate(v, Session.getScriptTimeZone(), "HH:mm:ss");
    return /^([01]\d|2[0-3]):[0-5]\d:00$/.test(hms) ? hms.slice(0, 5) : "";
  }
  if (typeof v === "number") {
    if (!isFinite(v) || v < 0 || v >= 1) return "";
    var m = Math.round(v * 1440);
    if (m >= 1440) return "";
    return (m < 600 ? "0" : "") + Math.floor(m / 60) + ":" + (m % 60 < 10 ? "0" : "") + (m % 60);
  }
  var t = cellText_(v).trim();
  if (/^\d:[0-5]\d$/.test(t)) t = "0" + t;
  return TIME_RE_.test(t) ? t : "";
}

// Minutes to get there: a whole number from 0 up (rounded); anything else 0.
function cellMinutes_(v) {
  var n = cellNum_(v);
  return n > 0 ? Math.round(n) : 0;
}

function stopFromRow(o) {
  return {
    id: cellText_(o.id),
    date: cellDate_(o.date),
    time: cellTime_(o.time),
    title: cellText_(o.title),
    detail: cellText_(o.detail),
    gettingThere: cellText_(o.getting_there),
    travelMin: cellMinutes_(o.travel_min),
    fixed: cellBool_(o.fixed),
    place: cellText_(o.place),
    signJp: cellText_(o.sign_jp),
    booked: cellBool_(o.booked),
    link: safeUrl(cellText_(o.link)),
    photo: safeUrl(cellText_(o.photo)),
    note: cellText_(o.note),
    deleted: cellSet_(o.deleted_at),
    lat: coordsOf_(o).lat,
    lng: coordsOf_(o).lng,
    tkRef: cellText_(o.tk_ref),
    tkName: cellText_(o.tk_name),
    tkPeople: cellText_(o.tk_people),
    tkSeat: cellText_(o.tk_seat),
    tkHow: cellText_(o.tk_how).slice(0, 200),
    tkManage: safeHttpsUrl(cellText_(o.tk_manage)),
    nameJp: cellText_(o.name_jp),
    addressJp: cellText_(o.address_jp),
    // Typed in the Sheet too: trimmed and in any case, only the four values read; anything else is "".
    tkLater: tkLaterOf_(cellText_(o.tk_later).trim().toLowerCase()) || "",
    // When a flight boards (#140), read as the time column is.
    boards: cellTime_(o.boards),
    // A stop in its own time zone (typed in the Sheet only, read as Days.tz is:
    // "America/New_York"; blank: its day's zone). Its time and boarding time are
    // that zone's clock: the leg home after the date line (js/plan.js stopClocks).
    tz: dayZone_(o.tz),
    // The ride card's line (js/ride.js), as typed; a cell over 400 letters is no line (never one cut short).
    ride: cellText_(o.ride).length > 400 ? "" : cellText_(o.ride),
  };
}

function stayFromRow(o) {
  return {
    id: cellText_(o.id),
    name: cellText_(o.name),
    nameJp: cellText_(o.name_jp),
    addressJp: cellText_(o.address_jp),
    firstNight: cellDate_(o.first_night),
    lastNight: cellDate_(o.last_night),
    note: cellText_(o.note),
    place: cellText_(o.place),
    link: safeUrl(cellText_(o.link)),
    photo: safeHttpsUrl(cellText_(o.photo)),
    deleted: cellSet_(o.deleted_at),
    lat: coordsOf_(o).lat,
    lng: coordsOf_(o).lng,
    tkRef: cellText_(o.tk_ref),
    tkName: cellText_(o.tk_name),
    tkPeople: cellText_(o.tk_people),
    tkRoom: cellText_(o.tk_room),
    addressEn: cellText_(o.address_en),
    phone: cellText_(o.phone),
    // Typed in the Sheet too: "yes" (or TRUE, a ticked box) in any case is a self check-in stay.
    selfCheckin: SELF_CHECKIN_YES_.indexOf(cellText_(o.self_checkin).trim().toLowerCase()) !== -1,
    entry: cellText_(o.entry),
  };
}

var SELF_CHECKIN_YES_ = ["yes", "true"];

function paperFromRow(o) {
  return {
    id: cellText_(o.id),
    kind: PAPER_KINDS.indexOf(cellText_(o.kind).trim()) !== -1 ? cellText_(o.kind).trim() : "other",
    title: cellText_(o.title),
    note: cellText_(o.note),
    addedBy: cellText_(o.added_by),
    addedAt: cellStamp_(o.added_at),
    deleted: cellSet_(o.deleted_at),
  };
}

// ---- bags (the allowance on a flight's stub) ----

var BAGS_MAX_ = 80;
var BAG_NOTES_MAX_ = 4;

function bagText_(v, max) { return cellText_(v).trim().slice(0, max); }
function bagKg_(v) { var t = cellText_(v).trim(); return /^\d{1,3}(\.\d)?$/.test(t) ? t : ""; }
function bagMin_(v) {
  var t = cellText_(v).trim();
  if (!/^\d{1,3}$/.test(t)) return "";
  var n = Number(t);
  return n >= 0 && n <= 300 ? n : "";
}

// The notes cell -> at most four { mark, text, hot }: one per line, a line
// starting "!" is hot, the mark is the part before the first ":" (up to four
// characters, else no mark and the whole line is the text).
function bagNotes_(v) {
  var out = [];
  cellText_(v).split(/\r?\n/).forEach(function (line) {
    if (out.length >= BAG_NOTES_MAX_) return;
    var t = line.trim();
    if (!t) return;
    var hot = t.charAt(0) === "!";
    if (hot) t = t.slice(1).trim();
    var mark = "";
    var i = t.search(/[:：]/);
    if (i > 0 && i <= 4) { mark = t.slice(0, i).trim(); t = t.slice(i + 1).trim(); }
    if (!t) return;
    out.push({ mark: mark, text: t.slice(0, 140), hot: hot });
  });
  return out;
}

// One Bags row -> { flight, date, who, cabinKg, cabinPcs, cabinSize, checkedKg,
// checkedPcs, board, boardNote, dropMin, checkinMin, gateMin, where, notes,
// checkedOn }, or null when the flight is blank.
function bagFromRow(o) {
  var flight = flightNoKey(o.flight);
  if (!flight) return null;
  var date = cellDate_(o.date).trim();
  var on = cellDate_(o.checked_on).trim();
  return {
    flight: flight,
    date: DAY_RE_.test(date) ? date : "",
    who: bagText_(o.who, 40),
    cabinKg: bagKg_(o.cabin_kg),
    cabinPcs: bagText_(o.cabin_pcs, 80),
    cabinSize: bagText_(o.cabin_size, 80),
    checkedKg: bagKg_(o.checked_kg),
    checkedPcs: bagText_(o.checked_pcs, 80),
    board: bagText_(o.board, 80),
    boardNote: bagText_(o.board_note, 80),
    dropMin: bagMin_(o.drop_min),
    checkinMin: bagMin_(o.checkin_min),
    gateMin: bagMin_(o.gate_min),
    where: bagText_(o.where, 140),
    notes: bagNotes_(o.notes),
    checkedOn: DAY_RE_.test(on) && Number(on.slice(5, 7)) >= 1 && Number(on.slice(5, 7)) <= 12 && Number(on.slice(8, 10)) >= 1 && Number(on.slice(8, 10)) <= 31 ? on : "",
  };
}

// The Bags rows as the phones get them, in sheet order, at most BAGS_MAX_.
function bagsFromRows(rows) {
  var out = [];
  (rows || []).forEach(function (r) {
    var b = bagFromRow(r);
    if (b && out.length < BAGS_MAX_) out.push(b);
  });
  return out;
}

// ---- meals (the meal line on each day's ticket) ----

var MEAL_KINDS_ = ["breakfast", "lunch", "dinner"];
var MEAL_STATUSES_ = ["included", "flight", "planned"];
var MEAL_MAX_ = 160;
var MEAL_WHY_MAX_ = 240;
var MEALS_MAX_ = 150;
// A pick's photo: only a Commons picture (the food guide's), never any other host.
var MEAL_IMG_RE_ = /^https:\/\/upload\.wikimedia\.org\/\S+$/;
var MEAL_PLACE_RE_ = /^[A-Za-z0-9_-]{10,300}$/;

function mealText_(v, max) { return cellText_(v).trim().slice(0, max); }

// One Meals row -> { date, meal, rank, status, time, name, nameJp, order,
// walk, note, score, mapsQ, img, credit, why, placeId }, or null when its date is not a day
// or its meal is not one of the three.
function mealFromRow(o) {
  var date = cellDate_(o.date).trim();
  var meal = cellText_(o.meal).trim().toLowerCase();
  if (!DAY_RE_.test(date) || MEAL_KINDS_.indexOf(meal) === -1) return null;
  var rank = cellText_(o.rank).trim();
  var status = cellText_(o.status).trim().toLowerCase();
  var img = cellText_(o.img).trim();
  return {
    date: date,
    meal: meal,
    rank: rank === "2" ? 2 : 1,
    status: MEAL_STATUSES_.indexOf(status) !== -1 ? status : "",
    time: cellTime_(o.time),
    name: mealText_(o.name, MEAL_MAX_),
    nameJp: mealText_(o.name_jp, 60),
    order: mealText_(o.order, MEAL_MAX_),
    walk: mealText_(o.walk, MEAL_MAX_),
    note: mealText_(o.note, MEAL_MAX_),
    score: mealText_(o.score, MEAL_MAX_),
    mapsQ: mealText_(o.maps_q, 120),
    img: img.length <= 500 && MEAL_IMG_RE_.test(img) ? img : "",
    credit: mealText_(o.credit, MEAL_MAX_),
    why: mealText_(o.why, MEAL_WHY_MAX_),
    placeId: MEAL_PLACE_RE_.test(cellText_(o.place_id).trim()) ? cellText_(o.place_id).trim() : "",
  };
}

// The Meals rows as the phones get them: by date, meal (breakfast, lunch,
// dinner) and rank; at most two picks a meal, and a meal with a status row
// only that row; at most MEALS_MAX_ in all.
function mealsFromRows(rows) {
  var list = (rows || []).map(function (r, i) { var m = mealFromRow(r); return m ? { m: m, i: i } : null; })
    .filter(function (x) { return x !== null; });
  list.sort(function (a, b) {
    if (a.m.date !== b.m.date) return a.m.date < b.m.date ? -1 : 1;
    var k = MEAL_KINDS_.indexOf(a.m.meal) - MEAL_KINDS_.indexOf(b.m.meal);
    if (k) return k;
    return a.m.rank - b.m.rank || a.i - b.i;
  });
  var statusOf = {};
  list.forEach(function (x) { var key = x.m.date + " " + x.m.meal; if (x.m.status && !statusOf[key]) statusOf[key] = x; });
  var count = {};
  var out = [];
  for (var j = 0; j < list.length && out.length < MEALS_MAX_; j++) {
    var x = list[j];
    var key = x.m.date + " " + x.m.meal;
    if (statusOf[key]) {
      if (statusOf[key] === x) out.push(x.m);
      continue;
    }
    count[key] = (count[key] || 0) + 1;
    if (count[key] <= 2) out.push(x.m);
  }
  return out;
}

function dayFromRow(o) {
  var colour = cellText_(o.line_colour).trim();
  return {
    date: cellDate_(o.date),
    city: cellText_(o.city),
    title: cellText_(o.title),
    lineJp: cellText_(o.line_jp),
    lineEn: cellText_(o.line_en),
    lineColour: COLOUR_RE_.test(colour) ? colour : "",
    fromJp: cellText_(o.from_jp),
    fromEn: cellText_(o.from_en),
    toJp: cellText_(o.to_jp),
    toEn: cellText_(o.to_en),
    lat: coordsOf_(o).lat,
    lng: coordsOf_(o).lng,
    tz: dayZone_(o.tz),
    kind: cellText_(o.kind).trim().toLowerCase() === "eve" ? "eve" : "",
    // "" on an older Sheet without the column (until migrate).
    main: cellText_(o.main),
  };
}

// A Days.tz cell when it looks like a zone name ("America/New_York"), at
// most 40 letters; else "" (the trip's zone). The app checks it is a real one.
var DAY_ZONE_RE_ = /^[A-Za-z]+(\/[A-Za-z0-9_+-]+){1,2}$/;
function dayZone_(v) {
  var t = cellText_(v).trim();
  return t.length <= 40 && DAY_ZONE_RE_.test(t) ? t : "";
}

// ---- API shape -> sheet row ----
// Timestamps (added_at, deleted_at, stamped_at, removed_at) are left to the
// action that writes the row. Optional fields that are absent are left out, so
// the result can also be used as a patch.

function put_(o, key, v) { if (v !== undefined) o[key] = v; }

function expenseToRow(e) {
  var o = {};
  put_(o, "id", e.id);
  put_(o, "day", e.day);
  put_(o, "title", e.title);
  put_(o, "amount", e.amount);
  put_(o, "currency", e.currency);
  put_(o, "rate", e.rate);
  put_(o, "paid_by", e.paidBy);
  put_(o, "split", Array.isArray(e.split) ? e.split.join(",") : undefined);
  put_(o, "split_mode", e.splitMode);
  put_(o, "split_vals", Array.isArray(e.splitVals) ? e.splitVals.join(",") : undefined);
  put_(o, "note", e.note);
  put_(o, "kind", e.kind);
  put_(o, "added_by", e.addedBy);
  return o;
}

function paymentToRow(p) {
  var o = {};
  put_(o, "id", p.id);
  put_(o, "from", p.from);
  put_(o, "to", p.to);
  put_(o, "cad", p.cad);
  put_(o, "stamped_by", p.stampedBy);
  put_(o, "seed", p.seed);
  put_(o, "rot", p.rot);
  put_(o, "jpy", p.jpy);
  put_(o, "rate", p.rate);
  return o;
}

function stopToRow(s) {
  var o = {};
  put_(o, "id", s.id);
  put_(o, "date", s.date);
  put_(o, "time", s.time);
  put_(o, "title", s.title);
  put_(o, "detail", s.detail);
  put_(o, "getting_there", s.gettingThere);
  put_(o, "travel_min", s.travelMin);
  put_(o, "fixed", s.fixed);
  put_(o, "place", s.place);
  put_(o, "sign_jp", s.signJp);
  put_(o, "booked", s.booked);
  put_(o, "link", s.link);
  put_(o, "photo", s.photo);
  put_(o, "note", s.note);
  put_(o, "lat", s.lat);
  put_(o, "lng", s.lng);
  put_(o, "tk_ref", s.tkRef);
  put_(o, "tk_name", s.tkName);
  put_(o, "tk_people", s.tkPeople);
  put_(o, "tk_seat", s.tkSeat);
  put_(o, "tk_how", s.tkHow);
  put_(o, "tk_manage", s.tkManage);
  put_(o, "name_jp", s.nameJp);
  put_(o, "address_jp", s.addressJp);
  put_(o, "tk_later", s.tkLater);
  put_(o, "boards", s.boards);
  put_(o, "ride", s.ride);
  return o;
}

function stayToRow(s) {
  var o = {};
  put_(o, "id", s.id);
  put_(o, "name", s.name);
  put_(o, "name_jp", s.nameJp);
  put_(o, "address_jp", s.addressJp);
  put_(o, "first_night", s.firstNight);
  put_(o, "last_night", s.lastNight);
  put_(o, "note", s.note);
  put_(o, "place", s.place);
  put_(o, "link", s.link);
  put_(o, "photo", s.photo);
  put_(o, "lat", s.lat);
  put_(o, "lng", s.lng);
  put_(o, "tk_ref", s.tkRef);
  put_(o, "tk_name", s.tkName);
  put_(o, "tk_people", s.tkPeople);
  put_(o, "tk_room", s.tkRoom);
  put_(o, "address_en", s.addressEn);
  put_(o, "phone", s.phone);
  put_(o, "self_checkin", s.selfCheckin === undefined ? undefined : s.selfCheckin === true ? "yes" : "");
  put_(o, "entry", s.entry);
  return o;
}

// added_by and added_at only on an add (an edit never names them).
function paperToRow(p) {
  var o = {};
  put_(o, "id", p.id);
  put_(o, "kind", p.kind);
  put_(o, "title", p.title);
  put_(o, "note", p.note);
  put_(o, "added_by", p.addedBy);
  put_(o, "added_at", p.addedAt);
  return o;
}

function dayToRow(d) {
  var o = {};
  put_(o, "date", d.date);
  put_(o, "city", d.city);
  put_(o, "title", d.title);
  put_(o, "line_jp", d.lineJp);
  put_(o, "line_en", d.lineEn);
  put_(o, "line_colour", d.lineColour);
  put_(o, "from_jp", d.fromJp);
  put_(o, "from_en", d.fromEn);
  put_(o, "to_jp", d.toJp);
  put_(o, "to_en", d.toEn);
  put_(o, "lat", d.lat);
  put_(o, "lng", d.lng);
  return o;
}

// The rows setup() writes into an empty Sheet (also used by the test backend).
function setupSeedRows() {
  var days = [];
  for (var d = 10; d <= 20; d++) days.push({ date: "2037-12-" + d });
  return {
    Trip: [
      { key: "name", value: "Japan 2037" }, { key: "start", value: "2037-12-10" }, { key: "end", value: "2037-12-20" },
      { key: "home", value: "CAD" }, { key: "currency", value: "JPY" }, { key: "tz", value: "Asia/Tokyo" },
    ],
    People: [
      { name: "Mika", initials: "MI", order: 1, etransfer: "", simplify: true, email: "", photo: "" },
      { name: "Aron", initials: "AR", order: 2, etransfer: "", simplify: true, email: "", photo: "" },
      { name: "Tess", initials: "TE", order: 3, etransfer: "", simplify: true, email: "", photo: "" },
    ],
    Days: days,
  };
}

// ---- exchange rate ----

// Where the rate in use came from: today's stored rate is "live", an earlier
// day's (RATE_LAST) is "last", none at all means the stand-in 111, "fallback".
function rateSource(todayKeyValue, lastValue) {
  if (Number(todayKeyValue) > 0) return "live";
  if (Number(lastValue) > 0) return "last";
  return "fallback";
}

// The trip key check: whole keys only, and the time taken does not depend on
// where two keys of the same length first differ.
function sameKey(given, key) {
  if (typeof given !== "string" || typeof key !== "string" || key === "" || given.length !== key.length) return false;
  var diff = 0;
  for (var i = 0; i < key.length; i++) diff |= given.charCodeAt(i) ^ key.charCodeAt(i);
  return diff === 0;
}

// ---- personal keys (security, 2026-11-18) ----

// Bytes as lower-case hex. Apps Script's computeDigest gives signed bytes
// (-128..127); each is taken as its low 8 bits.
function hexOfBytes(bytes) {
  var out = "";
  for (var i = 0; i < bytes.length; i++) out += ("0" + (bytes[i] & 0xff).toString(16)).slice(-2);
  return out;
}

var KEY_HASH_RE_ = /^[0-9a-f]{64}$/;

// ---- plan edits made outside the app (issue 155) ----

// The tabs a phone's plan is read from: what a change written into the Sheet
// by hand, the Sheets API or a script must reach open phones for. Not the
// money (Expenses, Settlements: only the app and the planner's pull write
// them, and both move the revision), People (pictures: large, and changed in
// the app), the Log, the stamps or TicketData (a picture's data: large; its
// Tickets row changes with it).
var PLAN_TABS_ = ["Trip", "Days", "Stops", "Stays", "Papers", "Tickets", "Todos", "Meals", "Bags"];
// At most one look a minute, whatever the number of phones asking; when the
// revision moved since the print was kept (a save in the app, the
// connector, a hand edit), the next check looks at once, at most once every
// ten seconds, so that the phones reloading for that save are not handed a
// plan that an edit made just after it would leave behind.
var PLAN_LOOK_GAP_MS_ = 60 * 1000;
var PLAN_LOOK_MOVED_GAP_MS_ = 10 * 1000;

// Whether a look at the plan tabs is due: `last` is the cached time of the
// last one (ms as text, or null), nowMs this request's time, moved whether
// the revision moved since the print was kept. A last time that cannot be
// read, or one ahead of now (a clock set back), is due.
function planLookDue(last, nowMs, moved) {
  if (typeof nowMs !== "number" || !isFinite(nowMs)) return false;
  var t = last === null || last === undefined || last === "" ? NaN : Number(last);
  if (!isFinite(t) || nowMs < t) return true;
  return nowMs - t >= (moved ? PLAN_LOOK_MOVED_GAP_MS_ : PLAN_LOOK_GAP_MS_);
}

// The revision a kept print (PLAN_PRINT) was taken at; null when it can't be read.
function planKeptRev(kept) {
  var m = /^(\d+):(.+)$/.exec(typeof kept === "string" ? kept : "");
  return m ? Number(m[1]) : null;
}

// What a look does, from the print kept (PLAN_PRINT: "<rev>:<print>", or
// null), the trip's revision now and the print just taken (null: none
// taken). "none": nothing. "same": nothing changed. "keep": keep the new
// print without moving the revision (the first look, a kept print that can't
// be read, or one taken at another revision: a write moved it since, and the
// phones reload for that move). "bump": the plan changed at this same
// revision, written outside the app: move the revision once.
function planLookStep(kept, rev, print) {
  if (typeof print !== "string" || print === "") return "none";
  var m = /^(\d+):(.+)$/.exec(typeof kept === "string" ? kept : "");
  if (!m || Number(m[1]) !== rev) return "keep";
  return m[2] === print ? "same" : "bump";
}

// ---- the owner's roll call (issue 96) ----
// SEEN, one Script Property: { "<name>": { o, r, d } } for each person who
// has opened MAT on their own link. o: the day of the first such load,
// written once. r: 1 or 0, the last ready answer that person's phone sent
// (absent until one is). d: the day r last changed. Days are "YYYY-MM-DD"
// from the backend's own clock. Nothing else is kept: no time of day, no
// count, no device, nothing from a key.
var seenOwn_ = function (obj, k) { return Object.prototype.hasOwnProperty.call(obj, k); };

// SEEN as stored, keeping only entries of that shape (an entry with a good
// o and a broken r or d keeps its o alone). Anything unreadable (missing,
// not JSON, an array, not an object) is {}.
function seenFrom(raw) {
  var out = {};
  if (typeof raw !== "string" || raw === "") return out;
  var obj;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    return out;
  }
  if (!isObj_(obj)) return out;
  Object.keys(obj).forEach(function (name) {
    var v = obj[name];
    if (name === "" || name === "__proto__" || !isObj_(v) || typeof v.o !== "string" || !DAY_RE_.test(v.o)) return;
    var e = { o: v.o };
    if ((v.r === 0 || v.r === 1) && typeof v.d === "string" && DAY_RE_.test(v.d)) {
      e.r = v.r;
      e.d = v.d;
    }
    out[name] = e;
  });
  return out;
}

// SEEN after `name` loaded on their own link on `day`, with the ready
// answer their phone sent (only true or false count; anything else leaves r
// and d as they are). Entries for names not in `names` (the trip's people)
// are dropped. -> { seen, changed }; seen is a new object.
function seenAfter(seen, name, day, ready, names) {
  var list = Array.isArray(names) ? names : [];
  var out = {};
  var changed = false;
  var src = isObj_(seen) ? seen : {};
  Object.keys(src).forEach(function (k) {
    if (list.indexOf(k) === -1) {
      changed = true;
      return;
    }
    var e = { o: src[k].o };
    if (seenOwn_(src[k], "r")) {
      e.r = src[k].r;
      e.d = src[k].d;
    }
    out[k] = e;
  });
  if (typeof name !== "string" || name === "" || name === "__proto__" || list.indexOf(name) === -1 || typeof day !== "string" || !DAY_RE_.test(day)) {
    return { seen: out, changed: changed };
  }
  if (!seenOwn_(out, name)) {
    out[name] = { o: day };
    changed = true;
  }
  if (ready === true || ready === false) {
    var r = ready ? 1 : 0;
    if (!seenOwn_(out[name], "r") || out[name].r !== r) {
      out[name].r = r;
      out[name].d = day;
      changed = true;
    }
  }
  return { seen: out, changed: changed };
}

// The day a roll-call fact is dated (issue 96, review I1): where the group
// is. homeDay is the day in Toronto, tripDay the day in the trip's zone, both
// "YYYY-MM-DD" at the same moment; start the trip's first day. The Toronto day
// until the trip's first day has begun in the trip's zone, the trip-zone day
// from then on. A trip with no start: always Toronto.
function seenDay(homeDay, tripDay, start) {
  return typeof start === "string" && DAY_RE_.test(start) && typeof tripDay === "string" && DAY_RE_.test(tripDay) && tripDay >= start ? tripDay : homeDay;
}

// The roll call the owner's load is answered: one entry per person, in trip
// order. keys: PERSON_KEYS as personKeysFrom reads it (only each link's day
// is used). dayOf(iso) -> "YYYY-MM-DD": the day a link's ISO time is dated
// (seenDay's rule); without it, the ISO time's own first ten characters.
// -> [{ name, opened, ready, said, linkDay }]
function rollFrom(seen, names, keys, dayOf) {
  var s = isObj_(seen) ? seen : {};
  var k = isObj_(keys) ? keys : {};
  return (Array.isArray(names) ? names : []).map(function (name) {
    var e = seenOwn_(s, name) ? s[name] : null;
    var iso = seenOwn_(k, name) && k[name] && typeof k[name].at === "string" ? k[name].at : "";
    var at = !iso ? "" : typeof dayOf === "function" ? String(dayOf(iso) || "") : iso.slice(0, 10);
    return {
      name: name,
      opened: e ? e.o : "",
      ready: e && seenOwn_(e, "r") ? e.r === 1 : null,
      said: e && seenOwn_(e, "r") ? e.d : "",
      linkDay: DAY_RE_.test(at) ? at : "",
    };
  });
}

// PERSON_KEYS as stored ({ "<name>": { hash, at } }), keeping only entries
// whose hash is 64 hex characters. Anything else (missing, not JSON, not an
// object) is no personal keys at all.
function personKeysFrom(raw) {
  var out = {};
  if (typeof raw !== "string" || raw === "") return out;
  var obj;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    return out;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  Object.keys(obj).forEach(function (name) {
    var v = obj[name];
    if (name !== "" && name !== "__proto__" && v && typeof v === "object" && typeof v.hash === "string" && KEY_HASH_RE_.test(v.hash)) {
      out[name] = { hash: v.hash, at: typeof v.at === "string" ? v.at : "" };
    }
  });
  return out;
}

// Whether a stored PERSON_KEYS can be read: absent or empty (no personal
// keys yet), or a JSON object. Anything else (broken JSON, an array, null, a
// string) is a property someone broke by hand: not readable.
function personKeysReadable(raw) {
  if (raw === null || raw === undefined || raw === "") return true;
  if (typeof raw !== "string") return false;
  try {
    var obj = JSON.parse(raw);
    return !!obj && typeof obj === "object" && !Array.isArray(obj);
  } catch (e) {
    return false;
  }
}

// Whether a readable PERSON_KEYS holds an entry that personKeysFrom leaves
// out (wave C1): a hash cut short or a value mangled by hand. A key that
// matches nobody may then be that person's own, so it is not refused as
// bad_key (which would clear their phone) until the entry is mended.
function personKeysDamaged(raw) {
  if (typeof raw !== "string" || raw === "" || !personKeysReadable(raw)) return false;
  return Object.keys(JSON.parse(raw)).length !== Object.keys(personKeysFrom(raw)).length;
}

// Whether a PERSON_KEYS read as `raw` lists nobody although personal links
// were issued: the shared key was retired (retired "yes") or is not there
// (`shared` empty). Script Properties that read back empty for a moment
// would otherwise refuse every friend's own key as bad_key, which takes the
// trip off their phone (2026-12-10): such a request answers the plain server
// sentence instead. A brand-new trip still holds its shared key, so a wrong
// key there is bad_key as before.
function personKeysLost(raw, shared, retired) {
  if (Object.keys(personKeysFrom(raw)).length > 0) return false;
  return retired === "yes" || typeof shared !== "string" || shared === "";
}

// ---- links from the owner's phone (issue 92) ----
// The phone makes a key and sends only its SHA-256: no key ever reaches here.

// The 12-character mark of a stored entry: "" when there is none (undefined),
// "x" when it is there but unusable, else the first 12 characters of its hash.
// It says which link a change was planned against; it opens nothing.
function linkMark(rawEntry) {
  if (rawEntry === undefined) return "";
  return rawEntry && typeof rawEntry === "object" && typeof rawEntry.hash === "string" && KEY_HASH_RE_.test(rawEntry.hash) ? rawEntry.hash.slice(0, 12) : "x";
}

// Whether `hash` is 64 lowercase hex characters.
function linkHashOk(hash) {
  return typeof hash === "string" && KEY_HASH_RE_.test(hash);
}

// LINK_CHANGES (a JSON list of ISO times) without those 24 hours old or
// older, and without anything that is not a time. Unreadable: [].
var LINK_DAY_MS_ = 24 * 60 * 60 * 1000;
function linkChangesKept(raw, nowIso) {
  var list;
  try {
    list = JSON.parse(raw || "[]");
  } catch (e) {
    return [];
  }
  if (!Array.isArray(list)) return [];
  var from = Date.parse(nowIso) - LINK_DAY_MS_;
  return list.filter(function (t) { return typeof t === "string" && Date.parse(t) > from; });
}

// LINK_SPENT: the marks of hashes taken off, [{ a: ISO time, m: mark }],
// oldest first. null when it is there but is not exactly that (a hand edit):
// nobody can then tell which links were taken off. Absent: [].
function linkSpentFrom(raw) {
  if (raw === null || raw === undefined || raw === "") return [];
  var list;
  try {
    list = JSON.parse(raw);
  } catch (e) {
    return null;
  }
  if (!Array.isArray(list)) return null;
  var good = list.every(function (e) { return e && typeof e === "object" && typeof e.a === "string" && isFinite(Date.parse(e.a)) && typeof e.m === "string" && /^[0-9a-f]{12}$/.test(e.m); });
  return good ? list : null;
}

// LINK_SPENT with these hashes added at nowIso. Kept for 14 days and at most
// LINK_SPENT_MAX_ of them, the newest (about 3.5 KB of a property's 9): past
// that the oldest goes. Twelve new links a day and the editor's own runs stay
// far under it for days, and a request can only be minutes late.
var LINK_SPENT_MAX_ = 60;
var LINK_SPENT_MS_ = 14 * 24 * 60 * 60 * 1000;
function linkSpentWith(raw, hashes, nowIso) {
  var from = Date.parse(nowIso) - LINK_SPENT_MS_;
  var kept = (linkSpentFrom(raw) || []).filter(function (e) { return Date.parse(e.a) > from; }).map(function (e) { return { a: e.a, m: e.m }; });
  hashes.forEach(function (h) { kept.push({ a: nowIso, m: h.slice(0, 12) }); });
  return kept.slice(-LINK_SPENT_MAX_);
}

// Who holds a key: { kind: "person", name } | { kind: "check" } |
// { kind: "shared" } | null. given is the key as sent, givenHash its SHA-256
// in hex, shared the shared trip key (null or "" once retired: then nothing
// matches it), people PERSON_KEYS as personKeysFrom reads it, checkHash the
// release check's key hash. Every stored hash is compared, the same way
// whatever matches (no early exit), and an empty key never matches anything.
function keyHolder(given, givenHash, shared, people, checkHash) {
  if (typeof given !== "string" || given === "" || typeof givenHash !== "string" || !KEY_HASH_RE_.test(givenHash)) return null;
  var person = null;
  var names = Object.keys(people || {});
  for (var i = 0; i < names.length; i++) {
    var hit = sameKey(givenHash, people[names[i]].hash);
    if (hit && person === null) person = names[i];
  }
  var check = typeof checkHash === "string" && KEY_HASH_RE_.test(checkHash) && sameKey(givenHash, checkHash);
  var isShared = typeof shared === "string" && shared !== "" && sameKey(given, shared);
  if (person !== null) return { kind: "person", name: person };
  if (check) return { kind: "check" };
  if (isShared) return { kind: "shared" };
  return null;
}

// ---- look-only links (issue 103) ----
// A viewer (someone at home) holds a link that sees Days and nothing else.
// VIEWER_KEYS keeps only each key's SHA-256, as PERSON_KEYS does.

// The viewer whose stored hash is givenHash, or null. Every entry is
// compared, the same way whatever matches (no early exit), as keyHolder does.
function viewerOf(givenHash, viewers) {
  if (typeof givenHash !== "string" || !KEY_HASH_RE_.test(givenHash)) return null;
  var found = null;
  var names = Object.keys(viewers || {});
  for (var i = 0; i < names.length; i++) {
    var hit = sameKey(givenHash, viewers[names[i]].hash);
    if (hit && found === null) found = names[i];
  }
  return found;
}

// A name a look-only link can be kept under: its own trim, 1 to 24
// characters, no control character or line break, not "__proto__", and
// nobody's on the trip (compared in lower case), so a viewer is never taken
// for a person anywhere a name is shown or checked.
function viewerNameOk(name, peopleNames) {
  if (typeof name !== "string" || name !== name.trim() || name.length < 1 || name.length > 24 || name === "__proto__") return false;
  for (var i = 0; i < name.length; i++) {
    var c = name.charCodeAt(i);
    // Control characters (C0, DEL, C1) and the line and paragraph separators.
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029) return false;
  }
  var low = name.toLowerCase();
  return !(peopleNames || []).some(function (n) { return typeof n === "string" && n.toLowerCase() === low; });
}

// What a viewer's load carries, by allowlist: each starts from nothing (or
// from a blank row, so every key is there) and copies only what is named
// here. A column added later stays blank for a viewer until it is listed.
// (detail and title are words js/meet.js already pastes into a chat; note
// and gettingThere are where a code gets typed by hand, so they stay out.)
var VIEWER_TRIP_KEYS_ = ["name", "start", "end", "tz"];
var VIEWER_STOP_KEYS_ = ["id", "date", "time", "title", "detail", "place", "signJp", "fixed", "booked", "photo", "lat", "lng", "travelMin", "boards", "tz"];
var VIEWER_STAY_KEYS_ = ["id", "name", "firstNight", "lastNight"];
function viewerCopy_(out, from, keys) {
  keys.forEach(function (k) { if (from && Object.prototype.hasOwnProperty.call(from, k)) out[k] = from[k]; });
  return out;
}
function viewerTrip(trip) { return viewerCopy_({}, trip, VIEWER_TRIP_KEYS_); }
function viewerStop(stop) { return viewerCopy_(stopFromRow({}), stop, VIEWER_STOP_KEYS_); }
function viewerStay(stay) { return viewerCopy_(stayFromRow({}), stay, VIEWER_STAY_KEYS_); }

// ---- each person's Claude link (issue 18) ----

// CLAUDE_TURNS (how many times each person's Claude link was replaced) as
// { "<name>": n }, or null when it can't be trusted (fix round 1, review I2).
// floorRaw is CLAUDE_TURNS_FLOOR, the copy newClaudeLinkForPerson writes
// beside it in the same write. Trusted only when both are absent or empty
// (no link replaced yet), or both are JSON objects that list the same names,
// each with a whole number from 1, CLAUDE_TURNS never below the floor. A lost,
// emptied or mistyped value is therefore null (nobody's own Claude link
// works), never turn 0, which would bring a replaced link back.
function claudeTurnsRead(raw, floorRaw) {
  var turns = claudeTurnsObj_(raw);
  var floor = claudeTurnsObj_(floorRaw);
  if (turns === null || floor === null) return null;
  var names = Object.keys(turns);
  var floorNames = Object.keys(floor);
  if (names.length !== floorNames.length) return null;
  for (var i = 0; i < floorNames.length; i++) {
    var name = floorNames[i];
    if (!Object.prototype.hasOwnProperty.call(turns, name) || turns[name] < floor[name]) return null;
  }
  return turns;
}

// One of the two as { name: n }: {} when absent or empty; null when it is
// anything but a JSON object whose every entry is a whole number from 1 (up
// to 2^53 - 1) under a name that is not "" or "__proto__".
function claudeTurnsObj_(raw) {
  if (raw === null || raw === undefined || raw === "") return {};
  if (typeof raw !== "string") return null;
  var obj;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    return null;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  var out = {};
  var names = Object.keys(obj);
  for (var i = 0; i < names.length; i++) {
    var name = names[i];
    var n = obj[name];
    if (name === "" || name === "__proto__") return null;
    if (typeof n !== "number" || !isFinite(n) || n % 1 !== 0 || n < 1 || n > 9007199254740991) return null;
    out[name] = n;
  }
  return out;
}

// Who holds a connector token: { kind: "claude", name } for a person's own
// token, { kind: "claude", name: owner, legacy: true } for the old one-token
// link, or null. own is [{ name, token }]; legacy the old token, or null when
// it is not to be honoured; owner the trip's first person. Every token is
// compared, the same way whatever matches (no early exit), with sameKey; an
// empty token never matches; a person's own token wins over the old one.
function claudeHolder(given, own, legacy, owner) {
  if (typeof given !== "string" || given === "") return null;
  var list = Array.isArray(own) ? own : [];
  var person = null;
  for (var i = 0; i < list.length; i++) {
    var x = list[i];
    var token = x && typeof x.token === "string" ? x.token : "";
    var usable = token !== "" && typeof x.name === "string" && x.name !== "";
    // sameKey never matches an empty key, so a skipped entry costs the same.
    var hit = sameKey(given, token);
    if (usable && hit && person === null) person = x.name;
  }
  var old = typeof legacy === "string" && legacy !== "" && sameKey(given, legacy);
  if (person !== null) return { kind: "claude", name: person };
  if (old && typeof owner === "string" && owner !== "") return { kind: "claude", name: owner, legacy: true };
  return null;
}

// Text for the owner's log with anything secret blanked: each of `secrets`
// (keys, tokens, ids of 5 characters or more) wherever it appears, and any
// run of 20 or more letters, digits, - or _ (the shape of a key, a token or
// a spreadsheet id) in case one was not on the list.
function blankSecrets(text, secrets) {
  var s = String(text);
  (secrets || []).forEach(function (x) {
    if (typeof x === "string" && x.length >= 5) s = s.split(x).join("(hidden)");
  });
  return s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, "(hidden)").replace(/[A-Za-z0-9_-]{20,}/g, "(hidden)");
}

// Whether to fetch today's rate: only when today's is not stored yet and the
// last failed fetch (failAtIso) was not within the past hour.
function shouldFetchRate(todayKeyValue, failAtIso, nowIso) {
  if (Number(todayKeyValue) > 0) return false;
  var failAt = failAtIso ? Date.parse(failAtIso) : NaN;
  var now = Date.parse(nowIso);
  if (isNaN(failAt) || isNaN(now)) return true;
  var since = now - failAt;
  return !(since >= 0 && since < 60 * 60 * 1000);
}

// ---- history and undo ----

// ---- never more than is owed (#164) ----

// The money lines the sums can read, as the phones keep them (js/store.js
// unreadable): live expenses whose names are on the trip, with an amount,
// and a rate on a yen line; payments not removed, between two people on the
// trip, above zero. d: { expenses, payments } as load gives them. Pure.
function moneyLines(d, names) {
  var isName = function (n) { return typeof n === "string" && names.indexOf(n) !== -1; };
  var pos = function (n) { return typeof n === "number" && isFinite(n) && n > 0; };
  var expenses = (d.expenses || []).filter(function (x) {
    if (x.deleted || !isName(x.paidBy) || !Array.isArray(x.split) || !x.split.length || !x.split.every(isName)) return false;
    if (!pos(x.amount) || (x.currency !== "JPY" && x.currency !== "CAD")) return false;
    if (x.currency === "JPY" && !pos(x.rate)) return false;
    if (x.splitMode === "parts" || x.splitMode === "exact") {
      if (!Array.isArray(x.splitVals) || x.splitVals.length !== x.split.length || !x.splitVals.every(pos)) return false;
    }
    return true;
  });
  var payments = (d.payments || []).filter(function (x) {
    return !x.removed && isName(x.from) && isName(x.to) && x.from !== x.to && pos(x.cad);
  });
  return { expenses: expenses, payments: payments };
}

// What a payment may be, in cents, a C$1.00 slack aside, by the plan every
// phone draws (the trip's one Simplify setting, #165): with Simplify on, the
// smaller of what the payer owes overall and the receiver is owed overall
// (a fewest-payments transfer is never more than either); with it off, what
// the payer owes the receiver directly (pairCents, as direct() gives it).
// Judged by the trip's setting, never the larger of the two, so a second
// stamp of the same transfer finds no room in either plan (review I1).
// bal: cents each, as balances() gives them. Pure.
var OVERPAY_SLACK_CENTS_ = 100;
function payRoom(bal, pairCents, from, to, simplify) {
  if (simplify === false) return Math.max(0, Number(pairCents) || 0);
  var owes = Math.max(0, -(Number(bal && bal[from]) || 0));
  var owed = Math.max(0, Number(bal && bal[to]) || 0);
  return Math.min(owes, owed);
}

// Whether a payment of `cad` dollars pays more than `room` cents by more
// than the slack (a yen payment counts its dollars at the rate it was
// stamped at, so today's rate and rounding stay within it). Pure.
function overpays(cad, room) {
  return Math.round(Number(cad) * 100) - room > OVERPAY_SLACK_CENTS_;
}

// The newest payment from `from` to `to` stamped in the 24 hours before
// nowMs (payments: the live ones), or null. Pure.
var RECENT_STAMP_MS_ = 24 * 3600000;
function recentStamp(payments, from, to, nowMs) {
  var best = null;
  (payments || []).forEach(function (p) {
    if (!p || p.removed || p.from !== from || p.to !== to) return;
    var at = Date.parse(p.stampedAt);
    if (!isFinite(at) || nowMs - at > RECENT_STAMP_MS_ || at - nowMs > RECENT_STAMP_MS_) return;
    if (!best || at > Date.parse(best.stampedAt)) best = p;
  });
  return best;
}

// Whether `from` has a live payment, other than `exceptId` itself, that was
// not live when `exceptId` was removed: one stamped since, or one put back
// since (it keeps its old stamped_at; fix round 2) (#177).
// A removed stamp is put back unchecked when its payer has no such payment:
// that only reverses the removal, and a live stamp is never judged again when
// the sums move. Once there is one, the put-back may pay twice, so it is judged
// as a new stamp. payments: as paymentFromRow gives them. log: the Log's
// payment rows as parseLogRow gives them ({ id, kind, ref, after }); each
// row's after is the payment as that change left it, and ids run in order.
// The removal is the newest Log row that left `exceptId` removed; a payment is
// "since" when its newest row before that one left it removed, or it has
// none before it. With no Log row for the removal, or none for a payment (a
// row typed in the Sheet), its stamped_at against `removedAt` (an ISO
// instant) decides; an unknown removal time counts as yes (judged). Pure.
function paidSince(payments, from, removedAt, exceptId, log) {
  var rows = (log || []).filter(function (e) { return e && e.kind === "payment" && isFinite(Number(e.id)); });
  rows.sort(function (a, b) { return Number(a.id) - Number(b.id); });
  var liveAfter = function (e) { return !!(e.after && typeof e.after === "object" && e.after.removed !== true); };
  var cut = null;
  rows.forEach(function (e) { if (String(e.ref) === exceptId && !liveAfter(e)) cut = Number(e.id); });
  var since = Date.parse(removedAt);
  return (payments || []).some(function (p) {
    if (!p || p.removed || p.id === exceptId || p.from !== from) return false;
    var mine = rows.filter(function (e) { return String(e.ref) === p.id; });
    if (cut !== null && mine.length) {
      var before = mine.filter(function (e) { return Number(e.id) < cut; });
      return !before.length || !liveAfter(before[before.length - 1]);
    }
    if (!isFinite(since)) return true;
    var at = Date.parse(p.stampedAt);
    return isFinite(at) && at >= since;
  });
}

// "14:30": an instant's hour and minute in Japan (UTC+9, no summer time),
// for a refusal's sentence; the phone says it on its own clock. Pure.
function japanClock_(iso) {
  var ms = Date.parse(iso);
  if (!isFinite(ms)) return "";
  var d = new Date(ms + 9 * 3600000);
  var two = function (n) { return (n < 10 ? "0" : "") + n; };
  return two(d.getUTCHours()) + ":" + two(d.getUTCMinutes());
}

// The refusal of a payment that pays too much (#164): its sentence and
// what the phone needs to say it on its own clock. recent: a payment
// between the same two people in the last 24 hours (recentStamp), or null,
// named only when its amount covers the excess;
// room: what may be paid, in cents (payRoom). Pure.
function overpayRefusal(p, recent, room) {
  // Said only when that stamp explains the excess (review M4): a typed amount
  // above what is left after a part payment says what is owed now instead.
  var excess = Math.round(Number(p.cad) * 100) - room;
  if (recent && excess <= Math.round(Number(recent.cad) * 100) + OVERPAY_SLACK_CENTS_) {
    return {
      message: (recent.stampedBy || recent.from) + " already stamped this at " + japanClock_(recent.stampedAt),
      detail: { by: recent.stampedBy || recent.from, at: recent.stampedAt },
    };
  }
  return { message: "That is more than " + p.from + " owes now (" + money_(room / 100, "CAD") + ")", detail: { who: p.from, owes: room } };
}

// " (¥24,000 at ¥111.00)" for a payment handed over in yen (#100), else "".
function paymentYen_(p) {
  if (!(Number(p.jpy) > 0 && Number(p.rate) > 0)) return "";
  return " (" + money_(p.jpy, "JPY") + " at \u00a5" + Number(p.rate).toFixed(2) + ")";
}

function money_(n, currency) {
  var neg = n < 0;
  var s = currency === "JPY" ? String(Math.round(Math.abs(n))) : Math.abs(n).toFixed(2);
  var parts = s.split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (neg ? "-" : "") + (currency === "JPY" ? "\u00a5" : "C$") + parts.join(".");
}

function same_(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

function expenseDiff_(before, after) {
  if (before.amount !== after.amount || before.currency !== after.currency) {
    return "changed " + after.title + " " + money_(before.amount, before.currency) + " \u2192 " + money_(after.amount, after.currency);
  }
  if (before.title !== after.title) return "renamed " + before.title + " to " + after.title;
  var changed = [];
  if (before.paidBy !== after.paidBy) changed.push("payer");
  if (!same_(before.split, after.split) || before.splitMode !== after.splitMode || !same_(before.splitVals, after.splitVals)) changed.push("split");
  if (before.day !== after.day) changed.push("day");
  if (before.note !== after.note) changed.push("note");
  // A yen line saved with no rate that an edit gave today's rate (#119).
  if (!(Number(before.rate) > 0) && Number(after.rate) > 0 && after.currency === "JPY") changed.push("rate");
  return "changed " + after.title + (changed.length ? ": " + changed.join(", ") : "");
}

var STOP_FIELD_LABELS_ = [["detail", "detail"], ["gettingThere", "directions"], ["travelMin", "travel time"], ["fixed", "fixed time"], ["place", "place"], ["signJp", "sign name"], ["booked", "booked"], ["link", "link"], ["photo", "photo"], ["note", "note"], ["lat", "map"], ["lng", "map"], ["tkRef", "ticket"], ["tkName", "ticket"], ["tkPeople", "ticket"], ["tkSeat", "ticket"], ["tkHow", "ticket"], ["tkManage", "ticket"], ["nameJp", "Japanese name"], ["addressJp", "Japanese address"], ["tkLater", "ticket to come"], ["boards", "boarding time"], ["ride", "ride line"]];

function stopDiff_(before, after) {
  if (before.title !== after.title) return "renamed " + before.title + " to " + after.title;
  if (before.date !== after.date || before.time !== after.time) {
    return "moved " + after.title + " to " + dayLabel(after.date) + (after.time ? " " + after.time : "");
  }
  var changed = [];
  for (var i = 0; i < STOP_FIELD_LABELS_.length; i++) {
    var label = STOP_FIELD_LABELS_[i][1];
    if (before[STOP_FIELD_LABELS_[i][0]] !== after[STOP_FIELD_LABELS_[i][0]] && changed.indexOf(label) === -1) changed.push(label);
  }
  return "changed " + after.title + (changed.length ? ": " + changed.join(", ") : "");
}

function summarize(action, kind, before, after) {
  // The address itself never goes in a sentence: it stays in the Sheet.
  if (kind === "person") return "changed " + (after || before).name + "\u2019s e-Transfer address";
  // The picture itself never goes in a sentence either, and no pronoun does.
  if (kind === "picture") {
    if (!before || !before.photo) return "set a picture";
    if (!after || !after.photo) return "removed the picture";
    return "changed the picture";
  }
  if (kind === "payment") {
    var pay = after || before;
    var what = pay.from + " \u2192 " + pay.to + " " + money_(pay.cad, "CAD") + paymentYen_(pay);
    if (action === "stamp") return "stamped " + what;
    if (action === "unstamp") return "removed the stamp " + what;
    if (action === "restamp") return "put back the stamp " + what;
    return "changed the stamp " + what;
  }
  if (kind === "stop") {
    var stop = after || before;
    if (action === "add") return "added " + stop.title + " to " + dayLabel(stop.date);
    if (action === "delete") return "removed " + stop.title + " from " + dayLabel(stop.date);
    if (action === "restore") return "put back " + stop.title + " on " + dayLabel(stop.date);
    if (before && after) return stopDiff_(before, after);
    return "changed " + stop.title;
  }
  if (kind === "stay") {
    var stayName = (after || before).name;
    if (action === "add") return "added the stay " + stayName;
    if (action === "delete") return "removed the stay " + stayName;
    if (action === "restore") return "put back the stay " + stayName;
    // The booking's four facts are named as a stop's are: "ticket", never their values;
    // the address for forms and the phone by those words (issue 88), never theirs either.
    var stayChanged = [];
    if (before && after) {
      if (STAY_FACTS_.some(function (f) { return (before[f] || "") !== (after[f] || ""); })) stayChanged.push("ticket");
      if ((before.addressEn || "") !== (after.addressEn || "")) stayChanged.push("address for forms");
      if ((before.phone || "") !== (after.phone || "")) stayChanged.push("phone");
      // Self check-in (issue 136): by those words; the entry is a door code, never in a sentence.
      if (!!before.selfCheckin !== !!after.selfCheckin) stayChanged.push("self check-in");
      if ((before.entry || "") !== (after.entry || "")) stayChanged.push("entry");
    }
    return "changed the stay " + stayName + (stayChanged.length ? ": " + stayChanged.join(", ") : "");
  }
  // A paper for the whole trip: its name, never its note or its pictures.
  if (kind === "paper") {
    var paperName = (after || before).title;
    if (action === "add") return "added a paper: " + paperName;
    if (action === "delete") return "removed a paper: " + paperName;
    if (action === "restore") return "put back a paper: " + paperName;
    return "changed a paper: " + paperName;
  }
  // A stamp in the book: the day it is for (a snapshot's `day`), never a place or a drawing.
  if (kind === "stamp") {
    var st = after || before;
    return !st.day ? "stamped the book" : "stamped " + shortDay_(st.day);
  }
  if (kind === "day") return "changed the ticket for " + dayLabel((after || before).date);
  // A ticket picture on a stop: whose it is and the stop's name, never the picture.
  if (kind === "ticket") {
    var tk = after || before;
    // A paper's picture is a picture, not a ticket.
    var thing = cellText_(tk.paper) ? "picture" : "ticket";
    var whose = cellText_(tk.who) ? cellText_(tk.who) + "\u2019s " + thing : "a " + thing;
    var on = cellText_(tk.stopTitle) || (cellText_(tk.stay) ? "a stay" : cellText_(tk.paper) ? "a paper" : "a stop");
    if (action === "remove") return "removed " + whose + " from " + on;
    // Marked a booking or a ticket (setTicketRole): the page and the stop, never the picture.
    if (action === "edit") return (tk.role === "booking" ? "made a booking: " : "made a ticket: ") + "page " + (cellNum_(tk.page) || 1) + ", " + on;
    return "added " + whose + " to " + on;
  }
  // A "Before we go" item: its own text (cut) and names, never a planner value.
  if (kind === "todo") {
    var what = plannerCut_(cellText_((after || before).item), 60);
    if (action === "tick") return "ticked off: " + what;
    var was = before ? cellText_(before.claimedBy) : "";
    if (action === "unclaim") return "handed back: " + what;
    if (action === "claim" && was !== "") return "took over: " + what + ", from " + was;
    if (action === "claim") return "is on: " + what;
    return "changed " + what;
  }
  var item = after || before;
  var tag = item.title + " " + money_(item.amount, item.currency);
  if (action === "add") return "rang up " + tag;
  if (action === "delete") return "deleted " + tag;
  if (action === "restore") return "brought back " + tag;
  if (action === "edit" && before && after) return expenseDiff_(before, after);
  return "changed " + item.title;
}

function undoTarget(entry) {
  if (entry.before) return JSON.parse(JSON.stringify(entry.before));
  var t = JSON.parse(JSON.stringify(entry.after));
  if (entry.kind === "payment") t.removed = true;
  else t.deleted = true;
  return t;
}

function canUndo(entry, allEntries) {
  if (entry.kind === "person") return false;
  // A tick or claim the planner took off (Task 19, R49) is a fact, not a change to undo.
  if (entry.kind === "todo" && entry.action === "takeoff") return false;
  // A note that the planner kept a Booked the app could not record (round 2).
  if (entry.kind === "planner") return false;
  // A link changed from the owner's phone (issue 92): the old key is gone, there is nothing to put back.
  if (entry.kind === "link") return false;
  if (entry.undoneBy !== null && entry.undoneBy !== undefined && entry.undoneBy !== "") return false;
  for (var i = 0; i < allEntries.length; i++) {
    var o = allEntries[i];
    if (Number(o.id) > Number(entry.id) && o.kind === entry.kind && String(o.ref) === String(entry.ref)) return false;
  }
  return true;
}

function cellId_(v) {
  if (v === "" || v === undefined || v === null) return null;
  var n = Number(v);
  return isFinite(n) ? n : null;
}

function cellJson_(v) {
  if (v === "" || v === undefined || v === null) return null;
  try { return JSON.parse(String(v)); } catch (e) { return null; }
}

function logShape_(o) {
  return {
    id: Number(o.id),
    at: cellStamp_(o.at),
    who: cellText_(o.who),
    via: o.via === "claude" || o.via === "planner" ? o.via : "app",
    action: cellText_(o.action),
    kind: cellText_(o.kind),
    ref: cellText_(o.ref),
    summary: cellText_(o.summary),
    undoes: cellId_(o.undoes),
    undoneBy: cellId_(o.undone_by),
  };
}

function parseLogRow(o) {
  var e = logShape_(o);
  e.before = cellJson_(o.before);
  e.after = cellJson_(o.after);
  return e;
}

function entryFromRow(o, allRows) {
  var e = logShape_(o);
  e.canUndo = canUndo(e, allRows.map(logShape_));
  return e;
}

// ---- payments from the planner sheet (R39) ----
// The planner is a separate Google Sheet with a Payments tab; what it holds
// is read as untrusted text. These turn its rows into expenses for the app's
// own validation (validateExpense) to check.

// A payment id: up to 20 letters, digits, _ and -, with at least one letter
// and one digit (X7, P005), so a plain word or number is never one (R40).
var PAYMENT_ID_RE_ = /^(?=[^A-Za-z]*[A-Za-z])(?=[^0-9]*[0-9])[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/;
var PLANNER_NEEDS_ = ["payment_id", "payer", "description", "amount", "currency", "amount_cad", "split_between", "split_type", "include_in_split"];
var PLANNER_MAX_ROWS_ = 300;
var PLANNER_KINDS_ = { lodging: "stay", transport: "transport", flight: "transport", food: "food", shopping: "shopping" };

function plannerText_(v) { return v === undefined || v === null ? "" : String(v).trim(); }

// A number, or text such as "CA$1,234.50" or "¥24,750"; null when blank,
// NaN when there but unreadable.
function plannerNum_(v) {
  if (typeof v === "number") return isFinite(v) ? v : NaN;
  if (plannerText_(v) === "") return null;
  if (typeof v !== "string") return NaN;
  var s = v.replace(/CA\$/gi, "").replace(/[$¥\s,]/g, "");
  if (s === "") return NaN;
  var n = Number(s);
  return isFinite(n) ? n : NaN;
}

// include_in_split: yes, or a ticked checkbox (true / TRUE).
function plannerYes_(v) {
  var t = plannerText_(v).toLowerCase();
  return v === true || t === "yes" || t === "true";
}

// A blank row, looking only at the table's own columns (the first `width`;
// all of them when width is left out): a cell further right, a note or a
// filled-down checkbox past the header, does not make a row part of the table.
function plannerBlank_(row, width) {
  if (!Array.isArray(row)) return true;
  var cells = typeof width === "number" ? row.slice(0, width) : row;
  return cells.every(function (c) { return plannerText_(c) === ""; });
}

// How many columns a table spans: up to its header row's last named cell.
function headWidth_(head) {
  for (var c = head.length - 1; c >= 0; c--) if (head[c] !== "") return c + 1;
  return 0;
}

// rows: the Payments tab as Sheets hands it back, row 1 the column names
// (null or [] when there is no tab or it is empty).
// -> { payments, problems: [{ id, message, row, what }], missing, capped }:
// row is the sheet's own row number (the first data row is 2) and what a few
// words of that row's description; missing is why the tab can't be read at
// all (else null); capped: more than 300 rows.
function paymentsFromRows(rows) {
  var list = Array.isArray(rows) ? rows : [];
  var none = function (message) { return { payments: [], problems: [], missing: message, capped: false }; };
  if (!list.length) return none("The planner has no Payments tab to read.");
  var head = (Array.isArray(list[0]) ? list[0] : []).map(function (h) { return plannerText_(h).toLowerCase(); });
  for (var i = 0; i < PLANNER_NEEDS_.length; i++) {
    if (head.indexOf(PLANNER_NEEDS_[i]) === -1) return none("The planner’s Payments tab is missing the column " + PLANNER_NEEDS_[i] + ".");
  }
  var width = headWidth_(head);
  var cell = function (row, name) {
    var c = head.indexOf(name);
    return c === -1 ? "" : row[c];
  };
  var payments = [];
  var problems = [];
  var seen = {};
  var read = 0;
  var capped = false;
  for (var r = 1; r < list.length; r++) {
    var row = list[r];
    if (plannerBlank_(row, width)) continue;
    if (read === PLANNER_MAX_ROWS_) {
      capped = true;
      break;
    }
    read++;
    var id = plannerText_(cell(row, "payment_id"));
    var what = plannerWhat_(cell(row, "description"));
    if (!PAYMENT_ID_RE_.test(id)) {
      problems.push({ id: "", message: "That payment’s id isn’t usable.", row: r + 1, what: what });
      continue;
    }
    if (seen[id] === true) {
      problems.push({ id: id, message: "That payment id is in the planner twice.", row: r + 1, what: what });
      continue;
    }
    seen[id] = true;
    payments.push({
      id: id,
      row: r + 1,
      datePaid: plannerText_(cell(row, "date_paid")),
      payer: plannerText_(cell(row, "payer")),
      description: plannerText_(cell(row, "description")),
      category: plannerText_(cell(row, "category")),
      vendor: plannerText_(cell(row, "vendor")),
      bookingRef: plannerText_(cell(row, "booking_ref")),
      amount: plannerNum_(cell(row, "amount")),
      currency: plannerText_(cell(row, "currency")),
      amountCad: plannerNum_(cell(row, "amount_cad")),
      cadExact: plannerText_(cell(row, "cad_is_exact")),
      splitBetween: plannerText_(cell(row, "split_between")).split(",").map(plannerText_).filter(function (s) { return s !== ""; }),
      splitType: plannerText_(cell(row, "split_type")),
      include: plannerYes_(cell(row, "include_in_split")),
    });
  }
  return { payments: payments, problems: problems, missing: null, capped: capped };
}

// A few words of a planner cell for a problem line: spaces collapsed, cut to 60.
function plannerWhat_(v) {
  return plannerCut_(plannerText_(v).replace(/\s+/g, " "), 60);
}

// s cut to max letters: at max - 1, less a trailing part-word, then "…".
function plannerCut_(s, max) {
  if (s.length <= max) return s;
  var t = s.slice(0, max - 1);
  if (s.charAt(max - 1) !== " " && t.charAt(t.length - 1) !== " " && t.lastIndexOf(" ") > 0) t = t.slice(0, t.lastIndexOf(" "));
  return t.replace(/\s+$/, "") + "…";
}

// The person among people that name means, in their own spelling, or null.
function plannerPerson_(name, people) {
  var want = plannerText_(name).toLowerCase();
  for (var i = 0; i < people.length; i++) if (people[i].trim().toLowerCase() === want) return people[i];
  return null;
}

// An included payment as the expense fields the planner owns, plus the day
// and kind a new expense starts with. -> { ok, value } | { ok: false, message }
function expenseFromPayment(p, people, dayDates) {
  if (p.splitType.toLowerCase() !== "equal") return fail_("Only payments split equally can be brought in.");
  // A name not on the trip is never repeated back: it is the planner's text.
  var paidBy = plannerPerson_(p.payer, people);
  if (p.payer === "" || paidBy === null) return fail_("The payer isn’t one of the people on this trip.");
  if (!p.splitBetween.length) return fail_("That payment has nobody to split it between.");
  var split = [];
  for (var i = 0; i < p.splitBetween.length; i++) {
    var who = plannerPerson_(p.splitBetween[i], people);
    if (who === null) return fail_("Someone in the split isn’t one of the people on this trip.");
    split.push(who);
  }
  if (p.amountCad !== null && isNaN(p.amountCad)) return fail_("That payment’s CAD amount can’t be read.");
  var charged = p.currency.toUpperCase();
  var useCad = p.amountCad > 0;
  var amount, currency;
  if (useCad) {
    amount = round2_(p.amountCad);
    currency = "CAD";
  } else if ((charged === "JPY" || charged === "CAD") && p.amount > 0) {
    currency = charged;
    amount = charged === "JPY" ? Math.round(p.amount) : round2_(p.amount);
  } else {
    return fail_("That payment has no usable amount.");
  }
  var title = p.description.replace(/\s+/g, " ").trim();
  if (title === "") return fail_("That payment has no description.");

  var day = "pre";
  if (dayDates.indexOf(p.datePaid) !== -1) day = p.datePaid;
  else if (validDay_(p.datePaid) && dayDates.length && p.datePaid > dayDates[0]) day = dayDates[dayDates.length - 1];

  var parts = [p.id, p.vendor, p.bookingRef ? "ref " + p.bookingRef : ""];
  if (useCad && typeof p.amount === "number" && isFinite(p.amount)) {
    if (charged === "JPY") parts.push(money_(p.amount, "JPY") + " charged");
    else if (charged !== "CAD" && charged !== "") parts.push(p.amount + " " + p.currency);
  }
  if (useCad && p.cadExact.toLowerCase().indexOf("yes") !== 0) parts.push("CAD amount is an estimate");
  var note = parts.filter(function (x) { return x !== ""; }).join(" · ");

  return {
    ok: true,
    value: {
      title: plannerCut_(title, 80), amount: amount, currency: currency, paidBy: paidBy, split: split, day: day,
      kind: PLANNER_KINDS_[p.category.toLowerCase()] || "activity", note: plannerCut_(note, 200),
    },
  };
}

// The payment an expense was brought in from: its note's first part (before
// " · "), when that is a payment id. Expenses rung up by hand in this format
// are recognised the same way.
function paymentIdOf(note) {
  if (typeof note !== "string") return null;
  var i = note.indexOf(" · ");
  var head = i === -1 ? note : note.slice(0, i);
  return PAYMENT_ID_RE_.test(head) ? head : null;
}

// ---- "Before we go": the planner's Book Now tab (Task 19, R45) ----
// The planner's Book Now tab lists bookings and prep. Its rows are untrusted
// text; these turn them into to-do items and build the one Change Log row a
// tick (or its undo) appends there. Nothing here talks to the planner.

var TODO_NEEDS_ = ["#", "item", "book by", "status"];
var CHANGE_LOG_NEEDS_ = ["#", "tab", "old value", "new value"];
var MONTHS_ = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

// Planner text cut to max characters (never inside a surrogate pair), with "…".
var TODO_ITEM_MAX_ = 300;
var TODO_NOTE_MAX_ = 2000;
var TODO_WHO_MAX_ = 40;
function cutText_(s, max) {
  if (s.length <= max) return s;
  var t = s.slice(0, max - 1);
  if (/[\uD800-\uDBFF]$/.test(t)) t = t.slice(0, -1);
  return t + "…";
}

// A whole number from 0 up, as a number or as text such as "17" or "17.0";
// null for anything else.
function wholeNum_(v) {
  if (typeof v === "number") return isFinite(v) && v >= 0 && v % 1 === 0 ? v : null;
  if (typeof v !== "string") return null;
  var t = v.trim();
  return /^\d+(\.0+)?$/.test(t) ? Number(t) : null;
}

function pad2_(n) { return (n < 10 ? "0" : "") + n; }

// A month's number (1 to 12) from its name or a short form of three letters
// or more ("Dec", "Sept", "December"); 0 when it is none.
function monthNum_(name) {
  var m = name.toLowerCase();
  if (m.length < 3) return 0;
  for (var i = 0; i < MONTHS_.length; i++) if (MONTHS_[i].indexOf(m) === 0) return i + 1;
  return 0;
}

// A Book by cell as "YYYY-MM-DD", or "" when it holds no date this reads.
// Read with dates as the sheet shows them, it arrives as ISO text
// ("2037-12-05"), as month-name text ("Dec 5", "Dec 5, 2037", "5 Dec",
// "5 Dec 2037"; year, when there is none, the trip's) or, when the cell is
// formatted as a number, as Sheets' serial day (days from 1899-12-30).
function bookByDay(v, year) {
  if (typeof v === "number") {
    if (!isFinite(v) || v < 1 || v > 2958465) return "";
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000).toISOString().slice(0, 10);
  }
  if (typeof v !== "string") return "";
  var t = v.trim();
  if (DAY_RE_.test(t)) return realDay_(t) ? t : "";
  var md = /^([A-Za-z]+)\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(t);
  var dm = /^(\d{1,2})\s+([A-Za-z]+)\.?(?:,?\s+(\d{4}))?$/.exec(t);
  var mon, day, y;
  if (md) { mon = monthNum_(md[1]); day = Number(md[2]); y = md[3]; }
  else if (dm) { mon = monthNum_(dm[2]); day = Number(dm[1]); y = dm[3]; }
  else return "";
  y = y ? Number(y) : year;
  if (!mon || typeof y !== "number" || !isFinite(y) || y < 1000 || y > 9999) return "";
  var s = y + "-" + pad2_(mon) + "-" + pad2_(day);
  return realDay_(s) ? s : "";
}

// The first row (index) whose trimmed, lower-cased cells include all of needs, or -1.
function headerAt_(list, needs) {
  for (var r = 0; r < list.length; r++) {
    var head = (Array.isArray(list[r]) ? list[r] : []).map(function (h) { return plannerText_(h).toLowerCase(); });
    if (needs.every(function (n) { return head.indexOf(n) !== -1; })) return r;
  }
  return -1;
}

function headOf_(row) {
  return (Array.isArray(row) ? row : []).map(function (h) { return plannerText_(h).toLowerCase(); });
}

// rows: the Book Now tab as Sheets hands it back from A1 (null or [] when
// there is no tab or it is empty); year: the trip's. The table ends at the
// first fully blank row after an item, or at a row that is the header again
// (a second table below is never read with the first one's columns). Item is
// cut to 300 characters, Notes to 2,000 and Who to 40. Who (#91: who the
// booking waits on, free text) is optional, read by its header wherever it
// is: no Who column, every item's who is "".
// -> { items: [{ id, item, bookBy, status, note, link, row, statusCol, who }],
// problems: [{ id, message, row, what }], missing }: missing is why the tab
// can't be read at all (else null); row is the item's 1-based row in the tab
// (the sheet's own row number) and statusCol the 0-based column of Status,
// for writing back; a problem's what is a few words of its Item.
function todosFromRows(rows, year) {
  var list = Array.isArray(rows) ? rows : [];
  var none = function (message) { return { items: [], problems: [], missing: message }; };
  if (!list.length) return none("The planner has no Book Now tab to read.");
  var h = headerAt_(list, TODO_NEEDS_);
  if (h === -1) return none("The planner’s Book Now tab has no row with the columns #, Item, Book by and Status.");
  var head = headOf_(list[h]);
  var width = headWidth_(head);
  var cell = function (row, name) {
    var c = head.indexOf(name);
    return c === -1 || !Array.isArray(row) ? "" : row[c];
  };
  var items = [];
  var problems = [];
  var seen = {};
  for (var r = h + 1; r < list.length; r++) {
    var row = list[r];
    if (items.length && plannerBlank_(row, width)) break;
    if (headerAt_([row], TODO_NEEDS_) === 0) break;
    var item = cutText_(plannerText_(cell(row, "item")), TODO_ITEM_MAX_);
    if (item === "") continue;
    var num = wholeNum_(cell(row, "#"));
    if (num === null) continue;
    var id = String(num);
    if (seen[id] === true) {
      problems.push({ id: id, message: "That number is in the Book Now tab twice.", row: r + 1, what: plannerWhat_(item) });
      continue;
    }
    seen[id] = true;
    var link = safeUrl(plannerText_(cell(row, "booking link")));
    items.push({
      id: id,
      item: item,
      bookBy: bookByDay(cell(row, "book by"), year),
      status: plannerText_(cell(row, "status")),
      note: cutText_(plannerText_(cell(row, "notes")), TODO_NOTE_MAX_),
      link: /^https:\/\//i.test(link) ? link : "",
      row: r + 1,
      statusCol: head.indexOf("status"),
      who: cutText_(plannerText_(cell(row, "who")), TODO_WHO_MAX_),
    });
  }
  return { items: items, problems: problems, missing: null };
}

// Whether a planner status says booked: it starts with the word (any case).
function isBooked(status) {
  return /^booked\b/i.test(cellText_(status).trim());
}

// A Todos row as the app sees it. Done: the planner says booked, or someone ticked it.
function todoFromRow(o) {
  var tickedBy = cellText_(o.ticked_by);
  var status = cellText_(o.status);
  return {
    id: cellText_(o.id),
    item: cellText_(o.item),
    bookBy: cellDate_(o.book_by),
    status: status,
    note: cellText_(o.note),
    link: safeUrl(cellText_(o.link)),
    claimedBy: cellText_(o.claimed_by),
    tickedBy: tickedBy,
    tickedAt: cellStamp_(o.ticked_at),
    done: isBooked(status) || tickedBy !== "",
    // The tick met a formula in the planner's Status: the planner works it out.
    plannerComputes: tickedBy !== "" && cellText_(o.planner_written) === "formula",
    // Who the planner says it waits on (#91): free text, "" before migrate adds the column.
    who: cellText_(o.who),
  };
}

// ---- the stamp book ----

// Japan time is fixed UTC+9 (no daylight saving). A day stamp is open from
// 00:00 on its date until 03:00 the next day: 27 hours.
var JAPAN_OFFSET_MS_ = 9 * 3600000;
var STAMP_OPEN_MS_ = 27 * 3600000;
var STAMP_LATE_MS_ = 48 * 3600000;
var STAMP_AHEAD_MS_ = 5 * 60000;

function shortDay_(date) {
  var s = String(date);
  if (!validDay_(s)) return s;
  var mo = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(s.slice(5, 7)) - 1];
  return mo + " " + Number(s.slice(8, 10));
}

// When a stamp can be pressed, as epoch ms { opens, closes }. A day stamp
// (date YYYY-MM-DD): from 00:00 Japan time on that date for 27 hours. The
// issue stamp (date ""): from the beginning until the last day stamp closes
// (never, when the book has no day stamps). Any other date: never open.
function stampWindow(def, defs) {
  var date = cellDate_(def && def.date);
  if (date === "") {
    var latest = null;
    var list = Array.isArray(defs) ? defs : [];
    for (var i = 0; i < list.length; i++) {
      var d = cellDate_(list[i] && list[i].date);
      if (d === "" || !validDay_(d)) continue;
      var c = Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) - JAPAN_OFFSET_MS_ + STAMP_OPEN_MS_;
      if (latest === null || c > latest) latest = c;
    }
    return { opens: 0, closes: latest === null ? Infinity : latest };
  }
  if (!validDay_(date)) return { opens: Infinity, closes: -Infinity };
  var opens = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) - JAPAN_OFFSET_MS_;
  return { opens: opens, closes: opens + STAMP_OPEN_MS_ };
}

// Why a press made at atMs (the phone's time) and received at nowMs is
// refused: "" (it is fine), "future" (the phone's time is ahead of ours by
// more than 5 minutes), "not_open", "closed" (atMs is outside the stamp's
// window) or "late" (it arrived more than 48 hours after it was pressed).
function pressRefusal(def, defs, atMs, nowMs) {
  if (!isFinite(atMs) || !isFinite(nowMs)) return "future";
  if (atMs > nowMs + STAMP_AHEAD_MS_) return "future";
  var w = stampWindow(def, defs);
  if (atMs < w.opens) return "not_open";
  if (atMs >= w.closes) return "closed";
  if (nowMs - atMs > STAMP_LATE_MS_) return "late";
  return "";
}

// A StampDefs row, every column as text.
function stampDefFromRow(o) {
  return {
    id: cellText_(o.id), date: cellDate_(o.date), name_ja: cellText_(o.name_ja), name_en: cellText_(o.name_en),
    place: cellText_(o.place), motif: cellText_(o.motif), ink: cellText_(o.ink), shape: cellText_(o.shape),
  };
}

// A Stamps row as the app sees it ("gone" only on a lifted one).
function stampFromRow(o) {
  var s = { def: cellText_(o.def), who: cellText_(o.who), at: cellStamp_(o.at), seed: cellNum_(o.seed) };
  if (cellText_(o.gone) === "yes") s.gone = true;
  // Pressed with the phone in the place: only this yes is ever kept, never where.
  if (cellText_(o.here) === "yes") s.here = true;
  return s;
}

// What the Log keeps of a press: the stamp, whether it is lifted, and the
// day it is for (so History can say "Jan 5" without reading the definitions).
function stampSnap_(s, day) {
  return { def: s.def, who: s.who, at: s.at, seed: s.seed, gone: s.gone === true, day: day };
}

// A column's A1 letters from its 0-based index: 0 is A, 26 is AA.
function colLetter(i) {
  var s = "";
  for (var n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// The row to append to the planner's Change Log, from its rows as Sheets
// hands them back from A1 and the values by column name (any case): # is one
// above the largest whole number in that column, or blank when it has none
// (never a guessed 1); a column the log lacks is
// skipped, one this does not fill is left blank. -> { headerRow (1-based),
// firstCol (0-based: the table's first non-empty header cell, which Sheets'
// append writes from), values (first to last non-empty header cell) } | null when there is no tab or no row with #, Tab, Old value and
// New value.
function changeLogRow(rows, fields) {
  var list = Array.isArray(rows) ? rows : [];
  var h = headerAt_(list, CHANGE_LOG_NEEDS_);
  if (h === -1) return null;
  var head = headOf_(list[h]);
  var numCol = head.indexOf("#");
  var max = null;
  for (var r = h + 1; r < list.length; r++) {
    var n = Array.isArray(list[r]) ? wholeNum_(list[r][numCol]) : null;
    if (n !== null && (max === null || n > max)) max = n;
  }
  var named = {};
  Object.keys(fields).forEach(function (k) { named[k.trim().toLowerCase()] = fields[k]; });
  var firstCol = -1, lastCol = headWidth_(head) - 1;
  head.forEach(function (name, c) { if (name !== "" && firstCol === -1) firstCol = c; });
  var values = [];
  for (var c = firstCol; c <= lastCol; c++) {
    var name = head[c];
    if (c === numCol) values.push(max === null ? "" : max + 1);
    else values.push(Object.prototype.hasOwnProperty.call(named, name) ? named[name] : "");
  }
  return { headerRow: h + 1, firstCol: firstCol, values: values };
}

// ---- the real ticket on a stop ----
// The same limits as js/tickets.js (the phone checks them before sending;
// the backend checks them again). A picture is a JPEG or PNG the phone made,
// at most maxSide pixels on its longer side and maxChars base64 characters;
// at most perStop pictures on a stop and perTrip in the whole trip. The
// picture is kept in chunks of at most `chunk` characters, one Sheet cell
// each (a cell holds at most 50,000). Each fact is text up to `fact` letters.
var TICKET_LIMITS = { maxSide: 1500, maxChars: 450000, perStop: 8, perTrip: 120, chunk: 45000, fact: 60 };
var TICKET_FACTS_ = ["tkRef", "tkName", "tkPeople", "tkSeat", "tkHow", "tkManage"];
var STAY_FACTS_ = ["tkRef", "tkName", "tkPeople", "tkRoom"];
var TICKET_MIMES_ = { "image/jpeg": [0xff, 0xd8, 0xff], "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] };
var B64_RE_ = /^[A-Za-z0-9+\/]+={0,2}$/;
var B64_CHARS_ = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
var TICKET_BAD_ = "That picture couldn’t be used. Try another.";

// The first n bytes of a base64 string (n at most 9), as numbers.
function b64Head_(s, n) {
  var out = [];
  var bits = 0, acc = 0;
  for (var i = 0; i < s.length && out.length < n; i++) {
    var v = B64_CHARS_.indexOf(s.charAt(i));
    if (v === -1) break;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
      acc &= (1 << bits) - 1;
    }
  }
  return out;
}

function wholeIn_(v, lo, hi) {
  return typeof v === "number" && v % 1 === 0 && v >= lo && v <= hi;
}

// A picture as the phone sends it to addTicket: { id, stop, who, seat, page,
// mime, w, h, data }. who is "" (for everyone) or one of the people; data is
// base64 whose first bytes are the mime's signature (so an SVG, or anything
// else named a JPEG, is refused). The size is checked before the base64 is
// read, so a huge one costs nothing.
function validateTicket(input, peopleNames) {
  if (!isObj_(input)) return fail_(TICKET_BAD_);
  if (typeof input.id !== "string" || !ID_RE_.test(input.id)) return fail_("That ticket picture has a bad id.");
  // A picture is on a stop, on a stay (its booking) or on a paper (issue #94):
  // exactly one, each by the id rule.
  var given = function (v) { return v !== undefined && v !== null && v !== ""; };
  var onStop = given(input.stop);
  var onStay = given(input.stay);
  var onPaper = given(input.paper);
  if ((onStop ? 1 : 0) + (onStay ? 1 : 0) + (onPaper ? 1 : 0) !== 1) return fail_("That didn’t say which stop it is for.");
  if (onStop && (typeof input.stop !== "string" || !ID_RE_.test(input.stop))) return fail_("That didn’t say which stop it is for.");
  if (onStay && (typeof input.stay !== "string" || !ID_RE_.test(input.stay))) return fail_("That didn’t say which stop it is for.");
  if (onPaper && (typeof input.paper !== "string" || !PAPER_ID_RE_.test(input.paper))) return fail_("That didn’t say which paper it is for.");
  var who = input.who === undefined || input.who === null ? "" : input.who;
  if (typeof who !== "string" || (who !== "" && peopleNames.indexOf(who) === -1)) return fail_("That person isn’t on this trip.");
  var seat = optText_(input.seat, TICKET_LIMITS.fact, "Keep the seat under " + TICKET_LIMITS.fact + " letters.");
  if (!seat.ok) return seat;
  if (!wholeIn_(input.page, 1, TICKET_LIMITS.perStop)) return fail_(TICKET_BAD_);
  var sig = Object.prototype.hasOwnProperty.call(TICKET_MIMES_, input.mime) ? TICKET_MIMES_[input.mime] : null;
  if (!sig) return fail_("Only a photo, a screenshot or a PDF can be a ticket.");
  if (!wholeIn_(input.w, 1, TICKET_LIMITS.maxSide) || !wholeIn_(input.h, 1, TICKET_LIMITS.maxSide)) return fail_(TICKET_BAD_);
  var data = input.data;
  if (typeof data !== "string" || data === "") return fail_(TICKET_BAD_);
  if (data.length > TICKET_LIMITS.maxChars) return fail_("That picture is too big. Try a smaller one.");
  if (data.length % 4 !== 0 || !B64_RE_.test(data)) return fail_(TICKET_BAD_);
  var head = b64Head_(data, sig.length);
  for (var i = 0; i < sig.length; i++) if (head[i] !== sig[i]) return fail_(TICKET_BAD_);
  // from: the list line it came from (auto-add), or "" for a picture added by hand.
  var from = input.from === undefined || input.from === null ? "" : input.from;
  if (typeof from !== "string" || (from !== "" && !TICKET_FROM_RE_.test(from))) return fail_("That ticket’s line on the list didn’t come through properly.");
  var role = ticketRole_(input.role);
  if (role === null) return fail_(TICKET_ROLE_BAD_);
  // A stay's pictures are its booking already, a paper's are never one: never marked.
  if (onStay || onPaper) role = "";
  return { ok: true, value: { id: input.id, stop: onStop ? input.stop : "", stay: onStay ? input.stay : "", paper: onPaper ? input.paper : "", who: who, seat: seat.value, page: input.page, mime: input.mime, w: input.w, h: input.h, data: data, from: from, role: role } };
}

// A picture's kind: "" a ticket (the default, so nothing is ever demoted
// unasked), "booking" a booking page. undefined, null and "" are a ticket;
// anything else is null (refused).
var TICKET_ROLES_ = ["", "booking"];
var TICKET_ROLE_BAD_ = "That picture’s kind didn’t come through properly.";
function ticketRole_(v) {
  if (v === undefined || v === null) return "";
  return typeof v === "string" && TICKET_ROLES_.indexOf(v) !== -1 ? v : null;
}

// A picture's tie to its line of the planner's Tickets list: letters, digits and ":" only, short.
var TICKET_FROM_RE_ = /^[A-Za-z0-9:]{1,40}$/;

// data cut into the cells it is kept in, in order.
function ticketChunks(data) {
  var out = [];
  for (var i = 0; i < data.length; i += TICKET_LIMITS.chunk) out.push(data.slice(i, i + TICKET_LIMITS.chunk));
  return out;
}

// The picture put back together from its TicketData cells ({ n, data }, any
// order): sorted by n as a number, each of 0 to count - 1 exactly once, and
// size characters in all. null when anything is missing or doubled.
function joinTicketChunks(cells, count, size) {
  if (!wholeIn_(count, 1, 1000)) return null;
  var parts = [];
  for (var i = 0; i < cells.length; i++) {
    var k = Number(cellText_(cells[i].n));
    if (!wholeIn_(k, 0, count - 1) || parts[k] !== undefined) return null;
    parts[k] = cellText_(cells[i].data);
  }
  for (var j = 0; j < count; j++) if (parts[j] === undefined) return null;
  var data = parts.join("");
  return data.length === size ? data : null;
}

// A Tickets row as load and the actions give it (never its data); gone only on a removed one.
function ticketFromRow(o) {
  var t = {
    id: cellText_(o.id), stop: cellText_(o.stop), who: cellText_(o.who), seat: cellText_(o.seat),
    page: cellNum_(o.page), mime: cellText_(o.mime), w: cellNum_(o.w), h: cellNum_(o.h),
    size: cellNum_(o.size), chunks: cellNum_(o.chunks), by: cellText_(o.by), at: cellStamp_(o.at),
  };
  if (cellText_(o.gone) === "yes") t.gone = true;
  if (cellText_(o.planner_id) !== "") t.from = cellText_(o.planner_id);
  // On a stay (its booking): only when the cell is filled, so a stop's picture reads as before.
  if (cellText_(o.stay) !== "") t.stay = cellText_(o.stay);
  // On a paper (issue #94): the same.
  if (cellText_(o.paper) !== "") t.paper = cellText_(o.paper);
  // A booking page (not a ticket): only when marked, so every other picture reads as before.
  // Typed in the Sheet by hand: read trimmed and in any case ("Booking ", review M3).
  if (cellText_(o.role).trim().toLowerCase() === "booking") t.role = "booking";
  return t;
}

// ---- tickets from the planner's list (auto-add) ----
// The owner's phone asks for the planner's Tickets tab and the desk's list of
// the ticket files, compares them with the trip's pictures and, after the
// owner looks, adds what is new through addTicket (js/autoadd.js).

// The columns of the list the phone uses (matching and the stop's facts); the
// rest (file links and notes) never leave the backend.
var LIST_COLS_ = ["ticket_id", "start_date", "start_time", "end_date", "end_time", "type", "title", "provider", "confirmation", "traveler", "ticket_ref", "seat", "holder", "status", "how_to_use", "manage_url"];
var LIST_MAX_ROWS_ = 300;
var LIST_CELL_MAX_ = 200;

// A list date as YYYY-MM-DD: a real date cell (a number), 2037-12-11,
// 2037/12/11, 12/11/2037 (month first, unless the first is over 12), Dec 11,
// Dec 11, 2037, 11 Dec, a weekday in front ("Fri, Dec 11, 2037"); "" for
// anything else. year fills in one with no year.
function listDay(v, year) {
  if (typeof v === "number") return bookByDay(v, year);
  var t = plannerText_(v).replace(/^[A-Za-z]{3,9}\.?,?\s+(?=[A-Za-z0-9])/, function (w) { return monthNum_(w.replace(/[^A-Za-z]/g, "")) ? w : ""; });
  var got = bookByDay(t, year);
  if (got) return got;
  var ymd = /^(\d{4})[\/.](\d{1,2})[\/.](\d{1,2})$/.exec(t);
  var mdy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  var y, m, d;
  if (ymd) { y = Number(ymd[1]); m = Number(ymd[2]); d = Number(ymd[3]); }
  else if (mdy) {
    y = Number(mdy[3]);
    m = Number(mdy[1]);
    d = Number(mdy[2]);
    if (m > 12 && d <= 12) { var x = m; m = d; d = x; }
  } else return "";
  var s = y + "-" + pad2_(m) + "-" + pad2_(d);
  return m >= 1 && m <= 12 && realDay_(s) ? s : "";
}

// A list time as HH:MM (24-hour): a time cell (a fraction of a day, or a date
// and time), 9:30, 09:30, 9:30:00, 9:30 AM, 9:30:00 pm; "" for anything else.
function listTime(v) {
  if (typeof v === "number") {
    if (!isFinite(v) || v < 0) return "";
    var mins = Math.round((v - Math.floor(v)) * 1440) % 1440;
    return pad2_(Math.floor(mins / 60)) + ":" + pad2_(mins % 60);
  }
  var m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([AaPp])\.?[Mm]\.?$|^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(plannerText_(v));
  if (!m) return "";
  var h = Number(m[1] || m[4]), min = Number(m[2] || m[5]);
  if (m[3]) {
    if (h < 1 || h > 12) return "";
    h = (h % 12) + (/[Pp]/.test(m[3]) ? 12 : 0);
  }
  return h <= 23 && min <= 59 ? pad2_(h) + ":" + pad2_(min) : "";
}

// rows: the planner's Tickets tab as Sheets hands it back from A1 (row 1 the
// column names). -> { rows: [{ ticket_id, start_date, ... }] (only
// LIST_COLS_, each a string, dates and times as above; a ticket_id twice
// keeps its first line), missing } (missing: why it can't be used, else null).
function listRowsFrom(rows, year) {
  var list = Array.isArray(rows) ? rows : [];
  var head = headOf_(list[0]);
  if (head.indexOf("ticket_id") === -1) return { rows: [], missing: "The planner’s Tickets tab has no ticket_id column." };
  if (head.indexOf("start_date") === -1) return { rows: [], missing: "The planner’s Tickets tab has no start_date column." };
  var out = [], seen = {};
  list.slice(1, LIST_MAX_ROWS_ + 1).forEach(function (r) {
    if (!Array.isArray(r)) return;
    var o = {};
    LIST_COLS_.forEach(function (c) {
      var at = head.indexOf(c);
      var v = at === -1 ? "" : r[at];
      if (c === "manage_url") {
        o[c] = safeHttpsUrl(v);
        return;
      }
      var text = c === "start_date" || c === "end_date" ? listDay(v, year) : c === "start_time" || c === "end_time" ? listTime(v) : plannerText_(v).replace(/[\r\n\t]+/g, " ");
      o[c] = text.slice(0, LIST_CELL_MAX_);
    });
    if (o.ticket_id === "" || Object.prototype.hasOwnProperty.call(seen, o.ticket_id)) return;
    seen[o.ticket_id] = true;
    out.push(o);
  });
  return { rows: out, missing: null };
}

var DESK_KINDS_ = ["application/pdf", "image/png", "image/jpeg"];
var DESK_HANDLE_RE_ = /^[0-9a-f]{32}$/;
var DESK_PRINT_RE_ = /^[0-9a-f]{12}$/;
// The most a ticket file from the desk may be (the desk refuses bigger ones).
var DESK_FILE_MAX_ = 4000000;

function planDiffFrom_(d) {
  if (!isObj_(d)) return null;
  var text = function (s) { return typeof s === "string" ? s.trim().slice(0, 120) : null; };
  var timed = function (s) { return typeof s === "string" && TIME_RE_.test(s); };
  var title = text(d.title), app = text(d.app), planner = text(d.planner);
  switch (d.kind) {
    case "time":
      return title && timed(d.app) && timed(d.planner) ? { kind: d.kind, title: title, app: d.app, planner: d.planner } : null;
    case "renamed":
      return timed(d.time) && app && planner ? { kind: d.kind, time: d.time, app: app, planner: planner } : null;
    case "planner":
    case "app":
      return title && (d.time === "" || timed(d.time)) ? { kind: d.kind, time: d.time, title: title } : null;
    case "stay":
      return app !== null && planner !== null ? { kind: d.kind, app: app, planner: planner } : null;
    case "noday":
      return typeof d.appStops === "number" && isFinite(d.appStops) && d.appStops >= 0 && Math.floor(d.appStops) === d.appStops ? { kind: d.kind, appStops: d.appStops } : null;
    default:
      return null;
  }
}

// A stop write's optional was { date, time, title }: the stop as the phone saw
// it when it offered the change (Take from the planner, #157). true: no was,
// the stop still is that, or it already is that with patch laid over it (a
// retry of a write that landed); false: it changed since; null: not that shape.
function stopWasOk(was, cur, patch) {
  if (was === undefined) return true;
  if (!isObj_(was) || ["date", "time", "title"].some(function (k) { return typeof was[k] !== "string"; })) return null;
  var text = function (v) { return v === null || v === undefined ? "" : String(v); };
  var same = function (want) { return ["date", "time", "title"].every(function (k) { return text(cur[k]) === want[k]; }); };
  if (same(was)) return true;
  if (!isObj_(patch)) return false;
  var after = { date: was.date, time: was.time, title: was.title };
  Object.keys(after).forEach(function (k) { if (typeof patch[k] === "string") after[k] = patch[k]; });
  return same(after);
}

// The most differences a day shows; more is how many past them the desk found
// (the phone says "and N more", as the nightly email does).
var PLAN_DIFFS_PER_DAY_ = 12;

// Only the bounded, checked shape of the desk answer crosses into the app.
function planDiffsFrom(answer) {
  if (!isObj_(answer) || answer.ok !== true || !Array.isArray(answer.days) || !Array.isArray(answer.leftOut)) return null;
  var days = [];
  answer.days.slice(0, 60).forEach(function (day) {
    if (!isObj_(day) || !validDay_(day.date) || typeof day.eve !== "boolean" || !Array.isArray(day.diffs)) return;
    days.push({ date: day.date, eve: day.eve, diffs: day.diffs.slice(0, PLAN_DIFFS_PER_DAY_).map(planDiffFrom_).filter(Boolean),
      more: Math.max(0, day.diffs.length - PLAN_DIFFS_PER_DAY_) });
  });
  return { days: days, leftOut: answer.leftOut.slice(0, 60).filter(validDay_) };
}

// The desk's answer to "tickets", checked: [{ h, name, mime, size, print, at }]
// (at most 200, names cut to 120 letters), or null when it is not that shape.
function deskFilesFrom(answer) {
  if (!isObj_(answer) || answer.ok !== true || !Array.isArray(answer.files)) return null;
  var out = [];
  for (var i = 0; i < answer.files.length && out.length < 200; i++) {
    var f = answer.files[i];
    if (!isObj_(f) || typeof f.h !== "string" || !DESK_HANDLE_RE_.test(f.h) || typeof f.print !== "string" || !DESK_PRINT_RE_.test(f.print)) continue;
    if (DESK_KINDS_.indexOf(f.mime) === -1 || typeof f.name !== "string") continue;
    var size = typeof f.size === "number" && isFinite(f.size) && f.size >= 0 ? Math.floor(f.size) : 0;
    out.push({ h: f.h, name: f.name.replace(/[\r\n\t]+/g, " ").trim().slice(0, 120) || "A file", mime: f.mime, size: size, print: f.print, at: typeof f.at === "string" ? f.at.slice(0, 30) : "" });
  }
  return out;
}

// The desk's answer to "ticketFile", checked: { name, mime, data } or null.
function deskFileFrom(answer, handle) {
  if (!isObj_(answer) || answer.ok !== true || answer.h !== handle) return null;
  if (DESK_KINDS_.indexOf(answer.mime) === -1 || typeof answer.data !== "string" || answer.data === "") return null;
  if (answer.data.length > Math.ceil(DESK_FILE_MAX_ / 3) * 4 || answer.data.length % 4 !== 0 || !B64_RE_.test(answer.data)) return null;
  return { name: typeof answer.name === "string" ? answer.name.replace(/[\r\n\t]+/g, " ").trim().slice(0, 120) || "A file" : "A file", mime: answer.mime, data: answer.data };
}

// What the Log keeps of a picture: its row (no data), whether it is removed,
// and the stop's name for the sentence (a stay's name when it is on a stay,
// under the same field, so old entries read as before).
function ticketSnap_(t, stopTitle) {
  var snap = { id: t.id, stop: t.stop, who: t.who, seat: t.seat, page: t.page, mime: t.mime, w: t.w, h: t.h, size: t.size, chunks: t.chunks, by: t.by, at: t.at, gone: t.gone === true, stopTitle: cellText_(stopTitle) };
  if (t.stay) snap.stay = t.stay;
  if (t.paper) snap.paper = t.paper;
  if (t.role === "booking") snap.role = "booking";
  return snap;
}

// ---- live flight status (Haneda and Narita's own feeds) ----
// Pure parts only: which numbers a flight stop names, what each feed is
// asked, how an answer is read, which flight in it is ours, the status word,
// the times, and when the next look is due. Flights.js does the fetching.
// The feeds are undocumented: everything here reads defensively, and anything
// it does not read cleanly gives nothing (never a wrong status) and a problem
// line for the owner's trip check. No flight, airport or time of the real
// trip is in this file or its tests.

var FL_HND_URL_ = "https://tokyo-haneda.com/en/app/api/v2/flight/search";
var FL_NRT_URL_ = "https://www.narita-airport.jp/api/bff/searchFlight/";
var FL_AIRPORT_NAME_ = { HND: "Haneda", NRT: "Narita" };
var FL_LEG_CAP_ = 80; // requests a leg, at most
var FL_DAY_CAP_ = 150; // requests a Japan day, unless FLIGHT_DAY_CAP says otherwise
var FL_FAILS_ = 5; // failures in a row before an airport rests
var FL_REST_MS_ = 2 * 60 * 60 * 1000;
var FL_DISCOVER_LEAD_MS_ = 6 * 60 * 60 * 1000; // discovery starts this long before the stop's own time
var FL_DISCOVER_AFTER_MS_ = 36 * 60 * 60 * 1000; // and is not begun later than this after it
var FL_DEP_TIME_SLACK_MIN_ = 20;
var FL_PROBLEMS_MAX_ = 8;
var FL_ASKS_MAX_ = 12;

// Every flight number a stop names (title and detail), as "ZZ12": the two
// letters (or letter and digit) and the number with no leading zeros, each
// once, in order. A number written as a clock time ("T3 12:50") is not one.
function flightNumbers(title, detail) {
  var text = cellText_(title) + "\n" + cellText_(detail);
  var re = /\b([A-Z][A-Z0-9]|[0-9][A-Z])\s?0*(\d{1,4})\b(?![:.]\d)/g;
  var out = [];
  var m;
  while ((m = re.exec(text)) !== null) {
    var no = m[1] + String(Number(m[2]));
    if (out.indexOf(no) === -1) out.push(no);
  }
  return out;
}

// A flight number as the feeds write it ("ZZ 0012", "zz12", "ZZ012"),
// compared form: "ZZ12"; "" when it is not one. A bare number takes the
// airline code given (Haneda lists some that way).
function flightNoKey(v, airline) {
  var t = cellText_(v).toUpperCase().replace(/\s+/g, "");
  var m = /^([A-Z][A-Z0-9]|[0-9][A-Z])0*(\d{1,4})$/.exec(t);
  if (m) return m[1] + String(Number(m[2]));
  var code = cellText_(airline).toUpperCase().replace(/\s+/g, "");
  if (/^\d{1,4}$/.test(t) && /^([A-Z][A-Z0-9]|[0-9][A-Z])$/.test(code)) return code + String(Number(t));
  return "";
}

// "YYYY-MM-DD" plus n days.
function flDayPlus_(date, n) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cellText_(date));
  if (!m) return "";
  var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n));
  return d.toISOString().slice(0, 10);
}

// The feeds asked to find a number first seen on a stop dated `date`, in
// order (at most FL_ASKS_MAX_): Haneda arrivals intl (that day and the next),
// Haneda departures intl, Narita arrivals intl then domestic (both days),
// Narita departures intl then domestic, Haneda arrivals and departures
// domestic. Each: { ap, dir ("A"|"D"), dom ("I"|"D"), date }.
// abroad: the stop's day runs on another zone than Japan's (a departure
// abroad): then no departure from Japan is asked for, only arrivals.
function flightAsks(date, abroad) {
  var next = flDayPlus_(date, 1);
  if (!next) return [];
  var q = function (ap, dir, dom, d) { return { ap: ap, dir: dir, dom: dom, date: d }; };
  return [
    q("HND", "A", "I", date), q("HND", "A", "I", next), q("HND", "D", "I", date),
    q("NRT", "A", "I", date), q("NRT", "A", "I", next), q("NRT", "A", "D", date), q("NRT", "A", "D", next),
    q("NRT", "D", "I", date), q("NRT", "D", "D", date),
    q("HND", "A", "D", date), q("HND", "D", "D", date),
  ].filter(function (a) { return !abroad || a.dir === "A"; }).slice(0, FL_ASKS_MAX_);
}

// The request for one ask and number: { method, url, body } (body: a string,
// or null). Haneda: a plain JSON POST, the number left empty (the answer is
// read here, as in the probe). Narita: a GET with the airline's code.
function flightRequest(ask, no) {
  var ymd = cellText_(ask.date);
  if (ask.ap === "HND") {
    return {
      method: "post", url: FL_HND_URL_,
      body: JSON.stringify({ flightType: ask.dom === "D" ? 1 : 2, arrivalType: ask.dir === "D" ? 1 : 2, searchDt: ymd.replace(/-/g, ""), airportCodes: [], airlineCodes: [], flightNumber: "", status: [] }),
    };
  }
  var code = cellText_(no).slice(0, 2);
  return {
    method: "get",
    url: FL_NRT_URL_ + "?locale=en&domInter=" + (ask.dom === "D" ? "D" : "I") + "&flightDepArr=" + (ask.dir === "D" ? "D" : "A") + "&date=" + ymd + "&page=" + (ask.page > 0 ? Math.floor(ask.page) : 0) + "&time=00:00&size=100&keyword=" + encodeURIComponent(code),
    body: null,
  };
}

// A time in a feed's field: { date: "YYYY-MM-DD" | "", min } or null. Reads
// "14:05", "1405", "2037-12-10 14:05", "2037-12-10T14:05:00+09:00",
// "2037/12/10 14:05"; `day` (a date field beside it) fills a missing date.
function flightTimeOf(v, day) {
  if (typeof v !== "string" && typeof v !== "number") return null;
  var t = String(v).trim();
  if (t === "") return null;
  var date = "";
  var dm = /(\d{4})[-\/]?(\d{2})[-\/]?(\d{2})(?=[T\s]|$)/.exec(t);
  var hm = /(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)(?::\d{2})?(?![\d])/.exec(t.replace(/[+-]\d{2}:\d{2}$/, ""));
  if (dm) date = dm[1] + "-" + dm[2] + "-" + dm[3];
  var min = null;
  if (hm) min = Number(hm[1]) * 60 + Number(hm[2]);
  else if (/^\d{4}$/.test(t) && Number(t.slice(0, 2)) < 24 && Number(t.slice(2)) < 60) min = Number(t.slice(0, 2)) * 60 + Number(t.slice(2));
  if (min === null) return null;
  var fill = false;
  if (!date && day !== undefined && day !== null) {
    var dd = /^(\d{4})[-\/]?(\d{2})[-\/]?(\d{2})$/.exec(cellText_(day).trim());
    if (dd) {
      date = dd[1] + "-" + dd[2] + "-" + dd[3];
      fill = true;
    }
  }
  // fill: the date came from a field beside the time, not the time's own
  // (Narita gives one date for both times): then it is not trusted across midnight.
  return fill ? { date: date, min: min, fill: true } : { date: date, min: min };
}

// "HH:MM" of a read time.
function flHhmm_(t) {
  return t ? (t.min < 600 ? "0" : "") + Math.floor(t.min / 60) + ":" + (t.min % 60 < 10 ? "0" : "") + (t.min % 60) : null;
}

// Minutes from a to b (read times): by their dates when both have one, else
// the nearer way round the clock.
function flMinutesBetween_(a, b) {
  if (!a || !b) return null;
  if (a.date && b.date && !a.fill && !b.fill) {
    var da = Date.parse(a.date + "T00:00:00Z");
    var db = Date.parse(b.date + "T00:00:00Z");
    if (isFinite(da) && isFinite(db)) return Math.round((db - da) / 60000) + b.min - a.min;
  }
  var d = b.min - a.min;
  if (d >= 720) d -= 1440;
  if (d < -720) d += 1440;
  return d;
}

// The ms (UTC) of a read time on the airport's clock (Asia/Tokyo, UTC+9,
// no summer time); fallbackDate when it has no date of its own. null when
// there is no date to place it on.
function flMsOf_(t, fallbackDate) {
  if (!t) return null;
  var date = t.date || cellText_(fallbackDate);
  var base = Date.parse(date + "T00:00:00Z");
  return isFinite(base) ? base + (t.min - 9 * 60) * 60000 : null;
}

// The airport's status word in the app's own set, case-blind, exact words
// only: ontime, delayed, boarding, departed, arriving, landed, canceled; ""
// for none (a blank word, or a known word that says nothing the app prints:
// check-in open, go to the gate, a new time, by bus); null for a word not
// known (shown as nothing, and one line in the owner's trip check).
var FL_WORDS_ = {
  "on time": "ontime", "scheduled": "", "delayed": "delayed", "boarding": "boarding", "departed": "departed",
  "final call": "boarding", "final boarding call": "boarding", "gate close": "boarding", "gate closed": "boarding",
  "arriving": "arriving", "arrived": "landed", "landed": "landed", "baggage available": "landed", "in terminal": "landed", "customs": "landed",
  "canceled": "canceled", "cancelled": "canceled",
  "check in": "", "check-in": "", "go to gate": "", "new time": "", "by bus": "", "code share": "",
};
function flightWord(word) {
  if (word === undefined || word === null) return "";
  if (typeof word !== "string") return null;
  var w = word.trim().toLowerCase().replace(/\s+/g, " ");
  if (w === "") return "";
  return Object.prototype.hasOwnProperty.call(FL_WORDS_, w) && FL_WORDS_[w] !== null ? FL_WORDS_[w] : null;
}
var FL_FINAL_ = ["landed", "departed", "canceled"];

// A feed's answer read into a list of flights, or null when it is not what
// the probe found (not JSON, no list, a list item that is not an object).
// Each flight: { nos: ["ZZ12", ...], sched, changed (read times or null),
// word (the airport's text), terminal, gate (text or "") }.
function flightsFromAnswer(ap, text) {
  var got;
  try {
    got = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (!isObj_(got)) return null;
  var list = ap === "HND" ? got.flightlists : isObj_(got.flights) ? got.flights.data : undefined;
  if (!Array.isArray(list)) return null;
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    if (!isObj_(it)) return null;
    out.push(ap === "HND" ? flHnd_(it) : flNrt_(it));
  }
  // more: Narita has a next page; cut: Haneda counts more than it listed.
  // Either way a number not found in it is not "none".
  out.more = ap === "NRT" && got.flights.hasNextPage === true;
  out.cut = ap === "HND" && typeof got.count === "number" && got.count > list.length;
  return out;
}

function flText_(v) {
  return typeof v === "string" || typeof v === "number" ? String(v).trim() : "";
}

// Haneda dates each time with its own field (date.key, date.change_date): kept as the time's own date.
function flTrust_(t) {
  return t ? { date: t.date, min: t.min } : t;
}

// Haneda's status word: its text when known; else (an English word not
// listed, or a delay reason in Japanese) its category, always arrived,
// departed, delayed, canceled or blank; only when that is not known either
// is the text kept, to be counted unknown.
var FL_HND_CATEGORY_ = { arrived: "Arrived", departed: "Departed", delayed: "Delayed", canceled: "Canceled", cancelled: "Canceled", "": "" };
function flHndWord_(st) {
  if (flightWord(st.text) !== null) return st.text;
  var c = st.category === undefined || st.category === null ? "" : st.category;
  if (typeof c !== "string") return st.text;
  c = c.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(FL_HND_CATEGORY_, c) ? FL_HND_CATEGORY_[c] : st.text;
}

function flHnd_(it) {
  var nos = [];
  (Array.isArray(it.airlines) ? it.airlines : []).forEach(function (a) {
    if (!isObj_(a)) return;
    var k = flightNoKey(a.flightNumber, a.airline);
    if (k && nos.indexOf(k) === -1) nos.push(k);
  });
  var date = isObj_(it.date) ? it.date : {};
  var gate = "";
  (Array.isArray(it.options) ? it.options : []).forEach(function (o) {
    if (gate || !isObj_(o) || !/gate/i.test(flText_(o.type) + " " + flText_(o.title))) return;
    var items = Array.isArray(o.items) ? o.items : [o.items];
    var g = items.map(function (x) { return isObj_(x) ? flText_(x.text || x.value || x.name) : flText_(x); }).filter(Boolean)[0];
    if (g && /^[A-Z0-9-]{1,6}$/i.test(g)) gate = g;
  });
  return {
    nos: nos,
    sched: flTrust_(flightTimeOf(it.on_time, date.key)),
    changed: date.change_date ? flTrust_(flightTimeOf(it.change_time, date.change_date)) : flightTimeOf(it.change_time, date.key),
    word: isObj_(it.status) ? flHndWord_(it.status) : it.status,
    terminal: isObj_(it.terminal) ? flText_(it.terminal.terminal) : "",
    gate: gate,
    share: false,
  };
}

function flNrt_(it) {
  var nos = [];
  var k = flightNoKey(it.flightCode);
  if (k) nos.push(k);
  (Array.isArray(it.codeShare) ? it.codeShare : []).forEach(function (c) {
    var ck = isObj_(c) ? flightNoKey(c.codeShareNo, c.letterCode) : "";
    if (ck && nos.indexOf(ck) === -1) nos.push(ck);
  });
  var word = isObj_(it.status) ? it.status.status : it.status;
  // Narita's "CODE SHARE" is the word on any flight with no status yet (the
  // operating row itself, its codeshare numbers listed): read as blank.
  if (typeof word === "string" && word.trim().toUpperCase() === "CODE SHARE") word = "";
  // A changed gate first (changeGateNo), else the gate.
  var g = Array.isArray(it.gate) ? it.gate.map(function (x) { return isObj_(x) ? flText_(x.changeGateNo) || flText_(x.gateNo) : ""; }).filter(Boolean)[0] || "" : "";
  return {
    nos: nos,
    sched: flightTimeOf(it.scheduledTime, it.date),
    changed: flightTimeOf(it.changeScheduledTime, it.date),
    word: word,
    terminal: flText_(it.displayTerminal),
    gate: /^[A-Z0-9-]{1,6}$/i.test(g) ? g : "",
    // Narita's rows are the operating flights (CODE SHARE is only "no status yet"): never set aside.
    share: false,
  };
}

// The one flight in a read list that is ours: { ok: true, flight } or
// { ok: false, why: "none" | "two" | "time" }. Ours = the number equals the
// operating number or a codeshare in its list; exactly one such flight; for a
// departure, its scheduled time within 20 min of the stop's own ("HH:MM").
// For an arrival, the scheduled landing must fall after the stop's own
// moment (startMs: the stop's date and time on its own day's clock) and
// within FL_ARR_MAX_MS_ of it: a daily flight's other days never match.
// Without a stop moment, no arrival matches. Narita (#4): a number found
// only on a CODE SHARE row -> { ok: false, why: "share", via } with the
// operating number that row names, to be asked for in its place.
var FL_ARR_MAX_MS_ = 22 * 60 * 60 * 1000;
function flightMatch(flights, no, ask, stopTime, startMs) {
  var hits = (flights || []).filter(function (f) { return f && !f.share && f.nos.indexOf(no) !== -1; });
  if (hits.length === 0) {
    var shares = (flights || []).filter(function (f) { return f && f.share && f.nos.indexOf(no) !== -1; });
    if (shares.length === 1) {
      var others = shares[0].nos.filter(function (n) { return n !== no; });
      if (others.length === 1) return { ok: false, why: "share", via: others[0] };
    }
    return { ok: false, why: shares.length > 1 ? "two" : "none" };
  }
  if (hits.length > 1) return { ok: false, why: "two" };
  var f = hits[0];
  if (!f.sched) return { ok: false, why: "time" };
  if (ask.dir === "D") {
    var own = flightTimeOf(stopTime);
    if (!own || !TIME_RE_.test(cellText_(stopTime))) return { ok: false, why: "time" };
    var d = Math.abs(flMinutesBetween_({ date: "", min: own.min }, { date: "", min: f.sched.min }));
    if (d > FL_DEP_TIME_SLACK_MIN_) return { ok: false, why: "time" };
  } else {
    var landMs = flMsOf_(f.sched, ask.date);
    if (typeof startMs !== "number" || !isFinite(startMs) || landMs === null || landMs <= startMs || landMs - startMs > FL_ARR_MAX_MS_) return { ok: false, why: "time" };
  }
  return { ok: true, flight: f };
}

// What the phones are told of a matched flight: the facts, all text as
// printed (absent: null). status: the app's word or null (an unknown word:
// unknown true); late: minutes (changed - scheduled) when both read.
function flightFactsFrom(f, ask, asOfIso) {
  var status = flightWord(f.word);
  var sched = f.sched;
  var changed = f.changed;
  var actual = !!changed && (status === "landed" || status === "departed");
  var out = {
    status: status || null,
    unknown: status === null,
    sched: flHhmm_(sched),
    time: changed ? flHhmm_(changed) : null,
    actual: actual,
    late: sched && changed ? flMinutesBetween_(sched.date ? sched : { date: "", min: sched.min }, changed.date ? changed : { date: "", min: changed.min }) : null,
    terminal: f.terminal || null,
    gate: ask.dir === "D" && f.gate ? f.gate : null,
    asOf: asOfIso,
    schedMs: null,
    expMs: null,
  };
  var schedMs = flMsOf_(sched, ask.date);
  out.schedMs = schedMs;
  out.expMs = schedMs !== null && typeof out.late === "number" ? schedMs + out.late * 60000 : schedMs;
  return out;
}

// Whether two facts differ in what a phone prints.
function flightFactsChanged(a, b) {
  if (!a || !b) return !!a !== !!b;
  var keys = ["status", "sched", "time", "actual", "late", "terminal", "gate"];
  for (var i = 0; i < keys.length; i++) if (a[keys[i]] !== b[keys[i]]) return true;
  return false;
}

// The window a leg is looked at in (ms): arrivals from 14 h before the
// expected arrival to 4 h after; departures from 6 h before to 1 h after.
function flightWindow(dir, expMs) {
  if (typeof expMs !== "number" || !isFinite(expMs)) return null;
  return dir === "D" ? { from: expMs - 6 * 3600000, to: expMs + 3600000 } : { from: expMs - 14 * 3600000, to: expMs + 4 * 3600000 };
}

// The gap before the next look at a leg: 30 min while the expected time is
// more than 3 h away, 10 min inside 3 h, 5 min inside 45 min.
function flightGapMs(nowMs, expMs) {
  var away = expMs - nowMs;
  if (away > 3 * 3600000) return 30 * 60000;
  if (away > 45 * 60000) return 10 * 60000;
  return 5 * 60000;
}

// The flight legs on the plan: one per (flight stop, number), for live stops
// marked Boarding pass (tkLater "boarding") with a date.
// stops: as stopFromRow gives them. -> [{ key, stopId, no, date, time, startMs }]
// zones: { "YYYY-MM-DD": { tz, off } } the zone of each trip day and its
// offset from UTC in minutes (a day not listed: Japan's, +540). startMs is
// the stop's own moment on its day's clock (noon when it has no time);
// abroad: its day runs on another zone than Japan's.
var FL_JAPAN_ZONES_ = ["Asia/Tokyo", "Japan"];
function flightLegs(stops, zones) {
  var out = [];
  (stops || []).forEach(function (st) {
    if (!st || st.deleted || st.tkLater !== "boarding" || !/^\d{4}-\d{2}-\d{2}$/.test(cellText_(st.date))) return;
    var z = zones && isObj_(zones[st.date]) ? zones[st.date] : null;
    var off = z && typeof z.off === "number" && isFinite(z.off) ? z.off : 540;
    var abroad = !!z && typeof z.tz === "string" && z.tz !== "" && FL_JAPAN_ZONES_.indexOf(z.tz) === -1;
    flightNumbers(st.title, st.detail).forEach(function (no) {
      var t = flightTimeOf(st.time) || { date: "", min: 12 * 60 };
      var base = Date.parse(st.date + "T00:00:00Z");
      out.push({ key: st.id + "|" + no, stopId: st.id, no: no, date: st.date, time: cellText_(st.time), startMs: isFinite(base) ? base + (t.min - off) * 60000 : null, abroad: abroad });
    });
  });
  return out;
}

// The one thing to do now, if any: { kind: "find", leg, ask, i } (the next
// ask of a number's discovery), { kind: "look", leg, ask } (a look at a found
// leg), or null; and due: the ms when something next could be (null: never).
// map: FLIGHTS_MAP ({ "<no>|<date>": { ap, dir, dom, date, page, via } |
// "none" | { i: next ask, page, via, cut, wait } }: page the Narita page to
// ask, via the operating number a CODE SHARE row named, cut a list was cut
// off on the way, wait no ask before then); state: FLIGHTS_STATE ({ key: { n, next, fin, f } });
// rest: { HND: ms, NRT: ms } (an airport resting until then).
function flightNext(legs, map, state, nowMs, rest) {
  var due = null;
  var later = function (ms) { if (typeof ms === "number" && isFinite(ms) && (due === null || ms < due)) due = ms; };
  var resting = function (ap) { return rest && typeof rest[ap] === "number" && rest[ap] > nowMs; };
  var pick = null;
  for (var i = 0; i < legs.length && !pick; i++) {
    var leg = legs[i];
    var mk = leg.no + "|" + leg.date;
    var found = map[mk];
    if (found === "none") continue;
    if (!isObj_(found) || !found.ap) {
      var prog = isObj_(found) ? found : {};
      var at = typeof prog.i === "number" ? prog.i : 0;
      var asks = flightAsks(leg.date, leg.abroad);
      if (at >= asks.length || leg.startMs === null) continue;
      if (nowMs < leg.startMs - FL_DISCOVER_LEAD_MS_) { later(leg.startMs - FL_DISCOVER_LEAD_MS_); continue; }
      if (nowMs > leg.startMs + FL_DISCOVER_AFTER_MS_) continue;
      if (typeof prog.wait === "number" && prog.wait > nowMs) { later(prog.wait); continue; }
      if (resting(asks[at].ap)) { later(rest[asks[at].ap]); continue; }
      var a = asks[at];
      pick = { kind: "find", leg: leg, ask: { ap: a.ap, dir: a.dir, dom: a.dom, date: a.date, page: prog.page > 0 ? prog.page : 0 }, i: at, via: typeof prog.via === "string" ? prog.via : "" };
      continue;
    }
    var st = isObj_(state[leg.key]) ? state[leg.key] : {};
    if (st.fin || (st.n || 0) >= FL_LEG_CAP_) continue;
    var exp = st.f && typeof st.f.expMs === "number" ? st.f.expMs : typeof found.expMs === "number" ? found.expMs : null;
    var w = flightWindow(found.dir, exp);
    if (!w || nowMs > w.to) continue;
    var when = Math.max(w.from, typeof st.next === "number" ? st.next : 0);
    if (nowMs < when) { later(when); continue; }
    if (resting(found.ap)) { later(rest[found.ap]); continue; }
    pick = { kind: "look", leg: leg, ask: { ap: found.ap, dir: found.dir, dom: found.dom, date: found.date, page: found.page > 0 ? found.page : 0 }, via: typeof found.via === "string" ? found.via : "" };
  }
  return { pick: pick, due: pick ? nowMs : due };
}

// ---- the Photo Desk (写真部) ----
// The pure half of backend/Photos.js. The limits are js/photos.js LIMITS
// (a test holds the two equal): a photo is a JPEG the phone made, at most
// 1080 wide and 1350 tall (what Instagram posts), at most maxChars base64
// characters, kept in chunks of `chunk` (one cell each, at most `chunks`);
// its thumb is a JPEG at most thumbSide on its longer side and thumbChars
// characters (one cell). perFrame live shots per person per frame; perTrip
// live shots and rowsMax index rows in all; perPerson index rows per person
// (removed ones counted); bookRows photos to a data book, `books` data books.
// marksMax rows in the Picks tab (stars and picks, cleared ones counted);
// dumpPicks the owner's picks on frames that are not daily (the dump's 19).
var PHOTO_LIMITS = {
  maxW: 1080, maxH: 1350, maxChars: 360000, chunk: 45000, chunks: 8, thumbSide: 320, thumbChars: 30000,
  perFrame: 3, perTrip: 330, rowsMax: 360, perPerson: 150, bookRows: 40, books: 9,
  thumbsPerCall: 8, fullPerCall: 3, apiPerMinute: 30, marksMax: 2000, dumpPicks: 19,
};
// The Sheets API takes 60 requests a minute from the account the app runs as.
// The Photo Desk and the optional section get this many of them together (the
// rest is the planner's), and photos of them the section never gets.
var SHEETS_MINUTE = { all: 45, photos: 15 };
// Of that rest, load may take this many (two a load: tablesFor_, Actions.js); a
// load beyond them reads by the built-in service, so the planner never goes without.
var LOAD_SHEETS_MINUTE = 8;

// Whether who ("photos" or "wrapped") may make n more requests in a minute in
// which { photos, wrapped } have been made. The Photo Desk's most stays its own.
function sheetsRoom(used, who, n) {
  if (who === "photos") return used.photos + n <= PHOTO_LIMITS.apiPerMinute && used.photos + used.wrapped + n <= SHEETS_MINUTE.all;
  return Math.max(used.photos, SHEETS_MINUTE.photos) + used.wrapped + n <= SHEETS_MINUTE.all;
}
var DESK_PHOTO_BAD_ = "That photo couldn’t be used. Try another.";
var DESK_PHOTO_BIG_ = "That photo is too big even made smaller.";
var DESK_PHOTO_JPEG_ = [0xff, 0xd8, 0xff];

// One base64 JPEG of at most max characters: "" when it is one, else "bad" or "big".
function photoB64Fault_(data, max) {
  if (typeof data !== "string" || data === "") return "bad";
  if (data.length > max) return "big";
  if (data.length % 4 !== 0 || !B64_RE_.test(data)) return "bad";
  var head = b64Head_(data, DESK_PHOTO_JPEG_.length);
  for (var i = 0; i < DESK_PHOTO_JPEG_.length; i++) if (head[i] !== DESK_PHOTO_JPEG_[i]) return "bad";
  return "";
}

// A photo as the phone sends it to addPhoto: { id, frame, w, h, data, thumb }
// (the id is checked before this, by the action). The sizes are checked
// before the base64 is read, so a huge one costs nothing.
function validatePhoto(input) {
  if (!isObj_(input)) return fail_(DESK_PHOTO_BAD_);
  if (!wholeIn_(input.frame, 1, 99)) return fail_(DESK_PHOTO_BAD_);
  if (!wholeIn_(input.w, 1, PHOTO_LIMITS.maxW) || !wholeIn_(input.h, 1, PHOTO_LIMITS.maxH)) return fail_(DESK_PHOTO_BAD_);
  var d = photoB64Fault_(input.data, PHOTO_LIMITS.maxChars);
  if (d) return fail_(d === "big" ? DESK_PHOTO_BIG_ : DESK_PHOTO_BAD_);
  var t = photoB64Fault_(input.thumb, PHOTO_LIMITS.thumbChars);
  if (t) return fail_(t === "big" ? DESK_PHOTO_BIG_ : DESK_PHOTO_BAD_);
  return { ok: true, value: { id: input.id, frame: input.frame, w: input.w, h: input.h, data: input.data, thumb: input.thumb } };
}

// The data book (1 to `books`) the next photo goes in, from how many index rows there are (removed ones too).
function photoBookFor(indexRows) {
  return Math.min(PHOTO_LIMITS.books, 1 + Math.floor(Math.max(0, indexRows) / PHOTO_LIMITS.bookRows));
}

// A data row: the id, then the picture's chunks, padded with "" to 8 cells.
function photoDataRow(id, data) {
  var row = [id];
  for (var i = 0; i < PHOTO_LIMITS.chunks; i++) row.push(data.slice(i * PHOTO_LIMITS.chunk, (i + 1) * PHOTO_LIMITS.chunk));
  return row;
}

// The picture back from a data row's cells (as Values.batchGet hands them
// back): only when cell A is the id and the first `chunks` cells joined are
// `size` characters long; else null.
function photoFromData(cells, id, chunks, size) {
  if (!Array.isArray(cells) || String(cells[0]) !== id) return null;
  if (!wholeIn_(chunks, 1, PHOTO_LIMITS.chunks)) return null;
  var parts = [];
  for (var i = 1; i <= chunks; i++) parts.push(cells[i] === undefined || cells[i] === null ? "" : String(cells[i]));
  var data = parts.join("");
  return data.length === size ? data : null;
}

// The sheet row an append landed on, from its answer (Values.append): only
// when exactly one row was written and its range starts in column A; else null.
function photoAppendedRow(res) {
  var u = res && res.updates;
  if (!u || u.updatedRows !== 1 || typeof u.updatedRange !== "string") return null;
  var m = /!\$?A\$?(\d+)(?::|$)/.exec(u.updatedRange);
  if (!m) return null;
  var row = Number(m[1]);
  return row >= 2 ? row : null;
}

// A cell as text, trimmed ("" for nothing).
function photoText_(v) {
  return v === undefined || v === null ? "" : String(v).trim();
}

// A date cell: "YYYY-MM-DD" typed as text (or a formatted date that starts
// with one), or a date Sheets hands back as a day number; "" otherwise.
function photoDate_(v) {
  if (typeof v === "number" && isFinite(v) && v > 20000 && v < 80000) {
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000).toISOString().slice(0, 10);
  }
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(photoText_(v));
  return m ? m[1] + "-" + m[2] + "-" + m[3] : "";
}

// A time of day: "H:MM" or "HH:MM" typed as text (00:00 to 23:59; a time
// cell read as its formatted string may carry ":SS", dropped), or a
// time-typed cell handed back as a fraction of a day; "HH:MM", else "".
function photoClock_(v) {
  if (typeof v === "number") {
    if (!isFinite(v) || v < 0 || v >= 1) return "";
    var m = Math.round(v * 1440);
    if (m >= 1440) return "";
    var h = Math.floor(m / 60);
    var mm = m % 60;
    return (h < 10 ? "0" : "") + h + ":" + (mm < 10 ? "0" : "") + mm;
  }
  var t = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?$/.exec(photoText_(v));
  if (!t || Number(t[1]) > 23 || Number(t[2]) > 59) return "";
  return (t[1].length === 1 ? "0" : "") + t[1] + ":" + t[2];
}

// The Frames tab (n | date | daily | line | from | to | stop | cue | tip) as
// rows from row 2: the usable frames, in number order, the first row of a
// number winning. A frame needs a whole number 1 to 99, a date and its words
// (at most 300 letters). The rest is optional, each "" when blank or not
// valid: the window on the frame's date (from and to, kept only together and
// only when to is later than from), the Stops row's id, the minute it is
// called out (cue), and a tip of at most 80 letters. A row of the first four
// columns alone (the tab before migrate) is a frame as before.
function photoFramesFrom(values) {
  var out = [];
  var seen = {};
  (Array.isArray(values) ? values : []).forEach(function (r) {
    if (!Array.isArray(r)) return;
    var n = Number(photoText_(r[0]));
    var date = photoDate_(r[1]);
    var line = photoText_(r[3]);
    if (!wholeIn_(n, 1, 99) || !date || !line || line.length > 300 || seen[n]) return;
    seen[n] = true;
    var from = photoClock_(r[4]);
    var to = photoClock_(r[5]);
    if (!from || !to || to <= from) from = to = "";
    var stop = photoText_(r[6]);
    var tip = photoText_(r[8]);
    out.push({
      n: n, date: date, daily: photoText_(r[2]).toLowerCase() === "yes", line: line,
      from: from, to: to, stop: ID_RE_.test(stop) ? stop : "", cue: photoClock_(r[7]), tip: tip.length > 80 ? "" : tip,
    });
  });
  out.sort(function (a, b) { return a.n - b.n; });
  return out;
}

// The Index tab's columns A to K as rows from row 2 (L, the thumbs, is never
// read with them): { rows, total }. rows: one per photo id, the first row of
// an id winning, ir its sheet row; total: every index row there is.
function photoRowsFrom(values) {
  var list = Array.isArray(values) ? values : [];
  var rows = [];
  var seen = {};
  for (var i = 0; i < list.length; i++) {
    var r = list[i];
    if (!Array.isArray(r)) continue;
    var id = photoText_(r[0]);
    if (!id || seen[id]) continue;
    seen[id] = true;
    rows.push({
      id: id, frame: Number(r[1]), by: photoText_(r[2]), at: photoText_(r[3]), w: Number(r[4]), h: Number(r[5]),
      size: Number(r[6]), chunks: Number(r[7]), book: Number(r[8]), row: Number(r[9]), gone: photoText_(r[10]).toLowerCase() === "yes", ir: i + 2,
    });
  }
  return { rows: rows, total: list.length };
}

// A photo as a phone sees it: never its book, row, size or data.
function photoPublic(r) {
  return { id: r.id, frame: r.frame, by: r.by, at: r.at, w: r.w, h: r.h };
}

// The photos still up, in sheet order, as a phone sees them.
function photosLive(rows) {
  return rows.filter(function (r) { return !r.gone; }).map(photoPublic);
}

// The Picks tab (frame | id | by | kind | at) as rows from row 2, against the
// live index rows (each { id, frame }): { stars, picks, total }. Rows are only
// ever appended, so the last row wins: for a star the last per person and
// frame, for a pick (the owner's) the last per frame. A winner whose id is ""
// (cleared), is not a live shot, or is a shot on another frame counts for
// nothing. stars [{ frame, id, by }] by frame, then person; picks
// [{ frame, id }] by frame; total: every row there is.
function photoMarksFrom(values, liveRows) {
  var list = Array.isArray(values) ? values : [];
  var live = {};
  (Array.isArray(liveRows) ? liveRows : []).forEach(function (r) {
    if (r && typeof r.id === "string") live[r.id] = r;
  });
  var starAt = {};
  var pickAt = {};
  list.forEach(function (r) {
    if (!Array.isArray(r)) return;
    var frame = Number(photoText_(r[0]));
    var id = photoText_(r[1]);
    var by = photoText_(r[2]);
    var kind = photoText_(r[3]);
    if (!wholeIn_(frame, 1, 99)) return;
    if (kind === "star" && by) starAt[by + "\u0000" + frame] = { frame: frame, id: id, by: by };
    else if (kind === "pick") pickAt[frame] = { frame: frame, id: id };
  });
  var holds = function (m) {
    return m.id !== "" && Object.prototype.hasOwnProperty.call(live, m.id) && Number(live[m.id].frame) === m.frame;
  };
  var values_ = function (o) { return Object.keys(o).map(function (k) { return o[k]; }); };
  var stars = values_(starAt).filter(holds);
  stars.sort(function (a, b) { return a.frame - b.frame || (a.by < b.by ? -1 : a.by > b.by ? 1 : 0); });
  var picks = values_(pickAt).filter(holds);
  picks.sort(function (a, b) { return a.frame - b.frame; });
  return { stars: stars, picks: picks, total: list.length };
}

// The Quiet tab (date | from | to | why), typed by hand, as rows from row 2:
// the times nobody is called out. A row needs a date and a window (to later
// than from), its why at most 20 letters; rows that fail are left out, and
// at most the first 60 that pass are kept.
function photoQuietFrom(values) {
  var out = [];
  (Array.isArray(values) ? values : []).forEach(function (r) {
    if (!Array.isArray(r) || out.length >= 60) return;
    var date = photoDate_(r[0]);
    var from = photoClock_(r[1]);
    var to = photoClock_(r[2]);
    var why = photoText_(r[3]);
    if (!date || !from || !to || to <= from || why.length > 20) return;
    out.push({ date: date, from: from, to: to, why: why });
  });
  return out;
}

// Whether the owner may pick a shot on `frame` into the dump: on a daily
// frame always (it chooses that day's cell of the grid), on a frame that has
// a pick already (it is replaced), else while the picks on frames that are
// not daily number fewer than dumpPicks.
function photoPickRoom(frames, picks, frame) {
  var daily = {};
  var plain = {};
  (Array.isArray(frames) ? frames : []).forEach(function (f) {
    if (!f) return;
    if (f.daily) daily[f.n] = true;
    else plain[f.n] = true;
  });
  if (daily[frame]) return true;
  var list = Array.isArray(picks) ? picks : [];
  if (list.some(function (p) { return p.frame === frame; })) return true;
  return list.filter(function (p) { return plain[p.frame]; }).length < PHOTO_LIMITS.dumpPicks;
}

// PHOTO_BOOKS (a JSON array of spreadsheet ids): the ids, in order; [] when
// blank; null when it cannot be read (then nothing is made or used).
function photoBooksFrom(raw) {
  if (raw === null || raw === undefined || raw === "") return [];
  var list;
  try {
    list = JSON.parse(raw);
  } catch (e) {
    return null;
  }
  if (!Array.isArray(list) || list.length > PHOTO_LIMITS.books + 1) return null;
  for (var i = 0; i < list.length; i++) if (typeof list[i] !== "string" || !/^[A-Za-z0-9_-]{20,80}$/.test(list[i])) return null;
  return list;
}

// What Sheets.Spreadsheets.create is given for book i (0 the index book,
// 1 to 9 the data books): its title, and its tabs with their header rows and
// fixed sheet ids (photoTextFormat then makes every cell of them plain text).
var PHOTO_INDEX_COLS_ = ["id", "frame", "by", "at", "w", "h", "size", "chunks", "book", "row", "gone", "thumb"];
var PHOTO_DATA_COLS_ = ["id", "d0", "d1", "d2", "d3", "d4", "d5", "d6", "d7"];
var PHOTO_FRAME_COLS_ = ["n", "date", "daily", "line", "from", "to", "stop", "cue", "tip"];
var PHOTO_PICK_COLS_ = ["frame", "id", "by", "kind", "at"];
var PHOTO_QUIET_COLS_ = ["date", "from", "to", "why"];
function photoBookSpec(i) {
  var tab = function (id, title, cols) {
    return {
      properties: { sheetId: id, title: title, gridProperties: { rowCount: 50, columnCount: cols.length, frozenRowCount: 1 } },
      data: [{ startRow: 0, startColumn: 0, rowData: [{ values: cols.map(function (c) { return { userEnteredValue: { stringValue: c } }; }) }] }],
    };
  };
  if (i === 0) {
    return {
      properties: { title: "MAT photo desk index" },
      sheets: [tab(0, "Frames", PHOTO_FRAME_COLS_), tab(1, "Index", PHOTO_INDEX_COLS_), tab(2, "Probe", ["probe", "digits"]), tab(3, "Picks", PHOTO_PICK_COLS_), tab(4, "Quiet", PHOTO_QUIET_COLS_)],
    };
  }
  return { properties: { title: "MAT photo desk " + i }, sheets: [tab(0, "Data", PHOTO_DATA_COLS_)] };
}

// The batchUpdate that makes every cell of book i's tabs plain text.
function photoTextFormat(i) {
  var ids = i === 0 ? [0, 1, 2, 3, 4] : [0];
  return {
    requests: ids.map(function (id) {
      return { repeatCell: { range: { sheetId: id }, cell: { userEnteredFormat: { numberFormat: { type: "TEXT" } } }, fields: "userEnteredFormat.numberFormat" } };
    }),
  };
}

// The self-test's made-up rows (migrate): a data row of an id and eight full
// chunks whose first characters are "+", "/", "=" and digits, and a probe
// row of a full-size thumb and a short all-digit cell. Not a picture.
function photoProbeRows() {
  var abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var block = "";
  while (block.length < PHOTO_LIMITS.chunk) block += abc;
  var fill = function (head, n) { return (head + block).slice(0, n); };
  var heads = ["+", "/", "=", "0", "12", "=+", "9/", "/="];
  var data = ["photoprobe0000000001"];
  for (var i = 0; i < PHOTO_LIMITS.chunks; i++) data.push(fill(heads[i], PHOTO_LIMITS.chunk));
  return { data: data, probe: [fill("=0", PHOTO_LIMITS.thumbChars), "0012"] };
}

// ---- the optional section (Wrapped.js) ----
// The pure half of backend/Wrapped.js. Its content is private and lives in
// the section's own books; nothing here says what it is. One piece is one
// data row: `cells` cells of `chunk` base64 characters (pieceChars in all,
// 810,000 bytes). `books` data books, each filled by what it holds: bookChars
// characters (13 full pieces, the Photo Desk's proven size), and never more
// than bookRows pieces, however small.
var WRAPPED_LIMITS = {
  chunk: 45000, cells: 24, pieceChars: 1080000,
  // A pack is cut in full pieces, or in halves should full ones be slow on the web app.
  pieceSizes: [1080000, 540000],
  books: 8, bookChars: 14040000, bookRows: 80,
  videoPieces: 24,
  // A card's own video ("clip"): at most this many full pieces, and this many in a pack. And the one whole video
  // more a pack may have ("extra"), on no card.
  clipPieces: 10, clips: 2, extraPieces: 19,
  assets: 200, cards: 40, picsPerCard: 24, fonts: 4,
  pictureBytes: 600000, fontBytes: 200000, cssBytes: 200000, treeBytes: 60000, posterChars: 90000,
  nodes: 600, depth: 12, text: 2000,
  wantMax: 24, label: 40, word: 8,
  // Characters of pieces one answer holds (four full ones), and how many of
  // the video's first come with the list for a phone that asks for them.
  answerChars: 4320000, lead: 2,
  // Kept in the script cache (wrappedKept): characters an entry (it takes
  // 100 KB, the first one a print of 64 beside them), pieces' entries a pack,
  // seconds (the most the cache takes).
  keptChars: 98200, keptMax: 400, keptS: 21600,
};
// An asset's id: the first 32 hex characters of the SHA-256 of its bytes.
var WRAPPED_ID_RE_ = /^[0-9a-f]{32}$/;
var WRAPPED_V_RE_ = /^[0-9a-f]{12}$/;
// Where a picture is held when its box cuts it: across, down.
var WRAPPED_FOCUS_RE_ = /^(?:\d{1,2}|100)% (?:\d{1,2}|100)%$/;
// The Packs tab: v | at | six cells of the pack | three of its poster. Each
// cell of the pack starts with this mark, so none ever starts with "=", "'"
// or a space, whatever the text cut there.
var WRAPPED_IX_CELLS_ = 6;
var WRAPPED_POSTER_CELLS_ = 3;
var WRAPPED_IX_MARK_ = "~";
var WRAPPED_PACK_COLS_ = ["v", "at", "ix1", "ix2", "ix3", "ix4", "ix5", "ix6", "poster1", "poster2", "poster3"];
var WRAPPED_PIECE_COLS_ = ["id", "n", "of", "chars", "book", "row", "at", "gone"];
var WRAPPED_PROBE_COLS_ = ["probe", "at"];

// What a card's tree may hold. The phone's js/wrappeddraw.js has the same
// lists (a test holds the two equal).
var WRAPPED_TAGS_ = ["div", "p", "span", "b", "i", "small", "ul", "ol", "li", "figure", "figcaption", "br", "button", "img"];
var WRAPPED_DATA_ = ["steps", "i", "count", "from", "dec", "late", "break", "burst", "hero", "keephero", "pick", "act", "flash",
  // What there is to do on a card (js/views/wrappedplay.js).
  "slide", "scrub", "guess", "mark", "on", "to", "dir", "stops", "s", "min", "max", "unit", "start", "label", "guess-out", "guess-from",
  "ask", "right", "told", "part", "part-told", "tally", "tally-right", "tally-asked", "marked-count", "last-if-marked", "stay"];
var WRAPPED_DATA_MAX_ = 400;
// Those read as a number: a plain one, in a sane range. Empty is read as none
// given, but a count has to say to what.
var WRAPPED_STEP_RE_ = /^(?:\d|[1-3]\d|40)?$/;
var WRAPPED_DATA_NUM_ = {
  steps: WRAPPED_STEP_RE_, i: WRAPPED_STEP_RE_, late: WRAPPED_STEP_RE_, flash: WRAPPED_STEP_RE_, dec: /^[0-3]?$/,
  count: /^-?\d{1,9}(?:\.\d{1,6})?$/, from: /^(?:-?\d{1,9}(?:\.\d{1,6})?)?$/,
};
// And what the ones for things to do may say: nothing, a step, a whole number, a short key, from,to in seconds of the
// card's own video, or one line of words (label, for a screen reader).
var WRAPPED_BARE_RE_ = /^$/;
var WRAPPED_AT_RE_ = /^(?:\d|[1-3]\d|40)$/;
var WRAPPED_WHOLE_RE_ = /^-?\d{1,9}$/;
var WRAPPED_DATA_FORM_ = {
  slide: WRAPPED_BARE_RE_, guess: WRAPPED_BARE_RE_, mark: WRAPPED_BARE_RE_, "guess-out": WRAPPED_BARE_RE_, "guess-from": WRAPPED_BARE_RE_,
  tally: WRAPPED_BARE_RE_, "tally-right": WRAPPED_BARE_RE_, "tally-asked": WRAPPED_BARE_RE_, "marked-count": WRAPPED_BARE_RE_,
  "last-if-marked": WRAPPED_BARE_RE_, stay: WRAPPED_BARE_RE_,
  scrub: /^(?:step)?$/, dir: /^(?:left|right)$/, stops: /^(?:[2-9]|[1-3]\d|40)$/,
  on: WRAPPED_AT_RE_, to: WRAPPED_AT_RE_, ask: WRAPPED_AT_RE_, told: WRAPPED_AT_RE_, s: WRAPPED_AT_RE_,
  min: WRAPPED_WHOLE_RE_, max: WRAPPED_WHOLE_RE_, start: WRAPPED_WHOLE_RE_, unit: /^[1-9]\d{0,8}$/,
  right: /^[A-Za-z0-9_-]{1,20}$/, part: /^\d{1,3}(?:\.\d{1,3})?,\d{1,3}(?:\.\d{1,3})?$/, "part-told": /^\d{1,3}(?:\.\d{1,3})?,\d{1,3}(?:\.\d{1,3})?$/, label: /^[^\u0000-\u001f\u007f]{1,120}$/,
};
var WRAPPED_CLASS_RE_ = /^[A-Za-z0-9_ -]{0,120}$/;
var WRAPPED_STYLE_KEY_RE_ = /^(?:object-position|--[a-z][a-z0-9-]{0,15})$/;
var WRAPPED_STYLE_VALUE_RE_ = /^[-+.% 0-9a-zA-Z]{1,40}$/;
// What the cards' styles may never hold, looked for in lower case.
var WRAPPED_CSS_BANNED_ = ["url(", "@import", "@font-face", "@namespace", "@charset", "expression(", "image-set(", "image(", "element(", "src(", "\\", "<", "javascript:", "-moz-binding", "behavior:"];

// The switch (Script Property WRAPPED): "off" unless it is exactly one of the other two.
function wrappedSwitch(raw) {
  return raw === "owner" || raw === "all" ? raw : "off";
}

// Whether the switch is open to this view ("owner", "person", "viewer"; anything else never).
// listed: true (and nothing like it) when the owner has turned this one link on
// (wrappedListed); it counts under "owner" only.
function wrappedOpen(sw, view, listed) {
  if (view !== "owner" && view !== "person" && view !== "viewer") return false;
  if (sw === "all") return true;
  return sw === "owner" && (view === "owner" || listed === true);
}

// Which link of a person's or a look-only one it is (linkMark's, never its "x").
var WRAPPED_MARK_RE_ = /^[0-9a-f]{12}$/;

// WRAPPED_LINKS: the single links the owner has turned on, { person: { name:
// { mark, at } }, viewer: { the same } }. Not whole: nobody. An entry that is
// not whole is left out.
function wrappedLinksFrom(raw) {
  var none = { person: {}, viewer: {} };
  if (typeof raw !== "string" || raw === "") return none;
  var o;
  try {
    o = JSON.parse(raw);
  } catch (e) {
    return none;
  }
  if (!isObj_(o) || !isObj_(o.person) || !isObj_(o.viewer)) return none;
  var out = { person: {}, viewer: {} };
  ["person", "viewer"].forEach(function (kind) {
    Object.keys(o[kind]).forEach(function (name) {
      var x = o[kind][name];
      if (name === "" || name === "__proto__" || !isObj_(x) || typeof x.mark !== "string" || !WRAPPED_MARK_RE_.test(x.mark) || typeof x.at !== "string") return;
      out[kind][name] = { mark: x.mark, at: x.at };
    });
  });
  return out;
}

// Whether this very link is among them: its kind, its name and its mark. A
// link that was replaced, or made again under the same name, has another mark.
function wrappedListed(links, view, name, mark) {
  if (view !== "person" && view !== "viewer") return false;
  if (typeof name !== "string" || typeof mark !== "string" || !WRAPPED_MARK_RE_.test(mark)) return false;
  return Object.prototype.hasOwnProperty.call(links[view], name) && links[view][name].mark === mark;
}

// One line of text of lo to hi characters, with no control character.
function wrappedLine_(v, lo, hi) {
  return typeof v === "string" && v.length >= lo && v.length <= hi && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(v);
}

// Exactly these keys, each there.
function wrappedKeys_(o, keys) {
  if (!isObj_(o)) return false;
  var got = Object.keys(o);
  return got.length === keys.length && got.every(function (k) { return keys.indexOf(k) !== -1; });
}

function wrappedTitle_(t) {
  if (!wrappedKeys_(t, ["word", "side", "name", "dates"])) return null;
  if (typeof t.word !== "string" || t.word.length > WRAPPED_LIMITS.word || !/^[A-Z]+$/.test(t.word)) return null;
  if (!wrappedLine_(t.side, 0, 40) || !wrappedLine_(t.name, 0, 40) || !wrappedLine_(t.dates, 0, 40)) return null;
  return { word: t.word, side: t.side, name: t.name, dates: t.dates };
}

// WRAPPED_LIVE (or WRAPPED_PREV): { v, row, at, label, title }, or null when
// it is absent or not whole (then there is nothing to show).
function wrappedLiveFrom(raw) {
  if (typeof raw !== "string" || raw === "") return null;
  var o;
  try {
    o = JSON.parse(raw);
  } catch (e) {
    return null;
  }
  if (!isObj_(o) || typeof o.v !== "string" || !WRAPPED_V_RE_.test(o.v) || !wholeIn_(o.row, 2, 1000000)) return null;
  var title = wrappedTitle_(o.title);
  if (!title || !wrappedLine_(o.label, 1, WRAPPED_LIMITS.label)) return null;
  return { v: o.v, row: o.row, at: typeof o.at === "string" ? o.at : "", label: o.label, title: title };
}

// WRAPPED_BOOKS (a JSON array of spreadsheet ids, the index book first): the
// ids; [] when blank; null when it cannot be read (then nothing is made or used).
function wrappedBooksFrom(raw) {
  if (raw === null || raw === undefined || raw === "") return [];
  var list;
  try {
    list = JSON.parse(raw);
  } catch (e) {
    return null;
  }
  if (!Array.isArray(list) || list.length > WRAPPED_LIMITS.books + 1) return null;
  for (var i = 0; i < list.length; i++) if (typeof list[i] !== "string" || !/^[A-Za-z0-9_-]{20,80}$/.test(list[i])) return null;
  return list;
}

// What Sheets.Spreadsheets.create is given for book i (0 the index book, 1 to 8 the data books).
function wrappedBookSpec(i) {
  var tab = function (id, title, cols) {
    return {
      properties: { sheetId: id, title: title, gridProperties: { rowCount: 50, columnCount: cols.length, frozenRowCount: 1 } },
      data: [{ startRow: 0, startColumn: 0, rowData: [{ values: cols.map(function (c) { return { userEnteredValue: { stringValue: c } }; }) }] }],
    };
  };
  if (i === 0) {
    return {
      properties: { title: "MAT wrapped index" },
      sheets: [tab(0, "Packs", WRAPPED_PACK_COLS_), tab(1, "Pieces", WRAPPED_PIECE_COLS_), tab(2, "Probe", WRAPPED_PROBE_COLS_)],
    };
  }
  var cols = ["key"];
  for (var c = 1; c <= WRAPPED_LIMITS.cells; c++) cols.push("c" + c);
  return { properties: { title: "MAT wrapped " + i }, sheets: [tab(0, "Data", cols)] };
}

// The batchUpdate that makes every cell of book i's tabs plain text.
function wrappedTextFormat(i) {
  return {
    requests: (i === 0 ? [0, 1, 2] : [0]).map(function (id) {
      return { repeatCell: { range: { sheetId: id }, cell: { userEnteredFormat: { numberFormat: { type: "TEXT" } } }, fields: "userEnteredFormat.numberFormat" } };
    }),
  };
}

// How an asset of this many bytes is cut: the base64 characters of each of its pieces.
function wrappedPartChars(bytes, piece) {
  var size = piece || WRAPPED_LIMITS.pieceChars;
  var left = Math.ceil(bytes / 3) * 4;
  var out = [];
  while (left > 0) {
    out.push(Math.min(left, size));
    left -= size;
  }
  return out;
}
// The most pieces a video may have: as many bytes whichever way it is cut.
function wrappedVideoPieces(piece) {
  return WRAPPED_LIMITS.videoPieces * WRAPPED_LIMITS.pieceChars / piece;
}
var WRAPPED_OF_MAX_ = wrappedVideoPieces(WRAPPED_LIMITS.pieceSizes[1]);

// A data row: "<id>:<n>", then the piece in 24 cells, padded with "".
function wrappedPieceRow(id, n, data) {
  var row = [id + ":" + n];
  for (var i = 0; i < WRAPPED_LIMITS.cells; i++) row.push(data.slice(i * WRAPPED_LIMITS.chunk, (i + 1) * WRAPPED_LIMITS.chunk));
  return row;
}

// The piece back from a data row's cells: only when the row is that piece's
// and all of it is there; else null.
function wrappedPieceFrom(cells, id, n, chars) {
  if (!Array.isArray(cells) || String(cells[0]) !== id + ":" + n) return null;
  var parts = [];
  for (var i = 1; i <= WRAPPED_LIMITS.cells; i++) parts.push(cells[i] === undefined || cells[i] === null ? "" : String(cells[i]));
  var data = parts.join("");
  return data.length === chars && chars > 0 ? data : null;
}

// The Pieces tab from row 2 down: every row that reads as a piece, ir its sheet row.
function wrappedPiecesFrom(values) {
  var out = [];
  (Array.isArray(values) ? values : []).forEach(function (r, i) {
    if (!Array.isArray(r)) return;
    var p = {
      id: photoText_(r[0]), n: Number(photoText_(r[1]) || NaN), of: Number(photoText_(r[2]) || NaN), chars: Number(photoText_(r[3]) || NaN),
      book: Number(photoText_(r[4]) || NaN), row: Number(photoText_(r[5]) || NaN), at: Date.parse(photoText_(r[6])) || 0, gone: photoText_(r[7]) !== "", ir: i + 2,
    };
    if (!WRAPPED_ID_RE_.test(p.id) || !wholeIn_(p.of, 1, WRAPPED_OF_MAX_) || !wholeIn_(p.n, 0, p.of - 1)) return;
    if (!wholeIn_(p.chars, 1, WRAPPED_LIMITS.pieceChars) || !wholeIn_(p.book, 1, WRAPPED_LIMITS.books) || !wholeIn_(p.row, 2, 1000000)) return;
    out.push(p);
  });
  return out;
}

// Where an asset's pieces are, [[book, row, chars], ...] in order, or null
// when one is missing or gone. bytes, when given: each must also be as long as
// an asset of that size is cut. piece: how the pack is cut (full pieces when
// not given); the same asset may be there cut both ways.
function wrappedPlaces(pieces, id, bytes, piece) {
  var size = piece || WRAPPED_LIMITS.pieceChars;
  var mine = pieces.filter(function (p) { return p.id === id && !p.gone; });
  var want = bytes === undefined ? null : wrappedPartChars(bytes, size);
  // Its bytes not said: every number of pieces it is stored in is tried.
  var ofs = want ? [want.length] : mine.map(function (p) { return p.of; });
  for (var i = 0; i < ofs.length; i++) {
    var out = [];
    for (var n = 0; n < ofs[i]; n++) {
      var p = mine.filter(function (x) {
        return x.n === n && x.of === ofs[i] && (want ? x.chars === want[n] : n < x.of - 1 ? x.chars === size : x.chars <= size);
      })[0];
      if (!p) break;
      out.push([p.book, p.row, p.chars]);
    }
    if (out.length && out.length === ofs[i]) return out;
  }
  return null;
}

// What each data book holds that is not gone, book 1 first: { rows, chars }.
function wrappedUse(pieces) {
  var out = [];
  for (var b = 0; b < WRAPPED_LIMITS.books; b++) out.push({ rows: 0, chars: 0 });
  pieces.forEach(function (p) {
    if (p.gone || !out[p.book - 1]) return;
    out[p.book - 1].rows++;
    out[p.book - 1].chars += p.chars;
  });
  return out;
}

// The data book (1 to 8) a piece of so many characters goes in: the first with
// room for it; 0 when none has.
function wrappedBookFor(use, chars) {
  for (var b = 0; b < WRAPPED_LIMITS.books; b++) {
    if (use[b].rows < WRAPPED_LIMITS.bookRows && use[b].chars + chars <= WRAPPED_LIMITS.bookChars) return b + 1;
  }
  return 0;
}

// How full the books are, for people: "34.4 of 112.3 million characters".
function wrappedFullness(use) {
  var sum = use.reduce(function (n, x) { return n + x.chars; }, 0);
  return (sum / 1e6).toFixed(1) + " of " + (WRAPPED_LIMITS.books * WRAPPED_LIMITS.bookChars / 1e6).toFixed(1) + " million characters";
}

// The self-test's made-up piece (migrate): a full row whose cells start with
// the characters a cell could be misread by. Not content.
function wrappedProbeRow() {
  var abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var block = "";
  while (block.length < WRAPPED_LIMITS.chunk) block += abc;
  var heads = ["+", "/", "=", "0", "12", "=+", "9/", "/="];
  var row = ["probe:0"];
  for (var i = 0; i < WRAPPED_LIMITS.cells; i++) row.push((heads[i % heads.length] + block).slice(0, WRAPPED_LIMITS.chunk));
  return row;
}

// A pack as wrappedPublish takes it: every field's type, pattern and limit,
// and no key it does not know. A refusal names the field, never its content.
function validateWrappedPack(pack) {
  var L = WRAPPED_LIMITS;
  // The names of its videos, their stills beside the poster and the cover may be left out, as in every pack made before there were any.
  var has = function (o, k) { return isObj_(o) && Object.prototype.hasOwnProperty.call(o, k); };
  var given = function (o, keys) { return keys.filter(function (k) { return has(o, k); }); };
  var still = function (o, more) {
    return wrappedKeys_(o, ["w", "h", "data"].concat(more || [])) && wholeIn_(o.w, 1, 4096) && wholeIn_(o.h, 1, 4096) && !photoB64Fault_(o.data, L.posterChars);
  };
  if (!wrappedKeys_(pack, ["v", "label", "piece", "title", "poster", "video", "css", "fonts", "cards"].concat(given(pack, ["videoName", "videoStill", "cover", "extra"])))) return fail_("its fields");
  if (typeof pack.v !== "string" || !WRAPPED_V_RE_.test(pack.v)) return fail_("v");
  if (!wrappedLine_(pack.label, 1, L.label)) return fail_("label");
  if (L.pieceSizes.indexOf(pack.piece) === -1) return fail_("piece");
  if (!wrappedTitle_(pack.title)) return fail_("title");
  if (!still(pack.poster)) return fail_("poster");
  if (has(pack, "videoName") && !wrappedLine_(pack.videoName, 1, L.label)) return fail_("videoName");
  var focus = function (s) { return typeof s === "string" && WRAPPED_FOCUS_RE_.test(s); };
  if (has(pack, "videoStill") && (!still(pack.videoStill, ["focus"]) || !focus(pack.videoStill.focus))) return fail_("videoStill");
  var sizes = {};
  var count = 0;
  // An asset: its id and its size; the same id never with two sizes.
  var asset = function (o, max) {
    if (typeof o.id !== "string" || !WRAPPED_ID_RE_.test(o.id) || !wholeIn_(o.bytes, 1, max)) return false;
    if (sizes[o.id] === undefined) {
      sizes[o.id] = o.bytes;
      count++;
    }
    return sizes[o.id] === o.bytes;
  };
  var video = pack.video;
  if (!wrappedKeys_(video, ["id", "bytes", "secs", "w", "h"]) || !asset(video, L.videoPieces * L.pieceChars / 4 * 3)) return fail_("video");
  if (typeof video.secs !== "number" || !(video.secs > 0 && video.secs <= 3600) || !wholeIn_(video.w, 1, 4096) || !wholeIn_(video.h, 1, 4096)) return fail_("video");
  if (!wrappedKeys_(pack.css, ["id", "bytes"]) || !asset(pack.css, L.cssBytes)) return fail_("css");
  if (!Array.isArray(pack.fonts) || pack.fonts.length > L.fonts) return fail_("fonts");
  for (var f = 0; f < pack.fonts.length; f++) {
    var font = pack.fonts[f];
    if (!wrappedKeys_(font, ["id", "bytes", "family", "weight", "stretch", "style"]) || !asset(font, L.fontBytes)) return fail_("fonts " + (f + 1));
    if (typeof font.family !== "string" || !/^[A-Za-z0-9 _-]{1,40}$/.test(font.family)) return fail_("fonts " + (f + 1) + ": family");
    if (typeof font.weight !== "string" || !/^[a-z0-9 ]{1,20}$/.test(font.weight)) return fail_("fonts " + (f + 1) + ": weight");
    if (typeof font.stretch !== "string" || !/^[a-z0-9%. -]{1,40}$/.test(font.stretch)) return fail_("fonts " + (f + 1) + ": stretch");
    if (typeof font.style !== "string" || !/^[a-z0-9. -]{1,30}$/.test(font.style)) return fail_("fonts " + (f + 1) + ": style");
  }
  if (!Array.isArray(pack.cards) || pack.cards.length < 1 || pack.cards.length > L.cards) return fail_("cards");
  var ids = {};
  // A video beside the first one: the fields each has, more: its others, most: its full pieces.
  var film = function (o, more, most) {
    return wrappedKeys_(o, ["id", "bytes", "secs", "w", "h", "viewer"].concat(more)) && asset(o, most * L.pieceChars / 4 * 3) &&
      typeof o.secs === "number" && o.secs > 0 && o.secs <= 600 && wholeIn_(o.w, 1, 4096) && wholeIn_(o.h, 1, 4096) && typeof o.viewer === "boolean";
  };
  var clips = [];
  for (var c = 0; c < pack.cards.length; c++) {
    var card = pack.cards[c];
    var where = "card " + (c + 1);
    // clip is left out by a card that has none, and by every pack made before there were any.
    var hasClip = isObj_(card) && Object.prototype.hasOwnProperty.call(card, "clip");
    if (!wrappedKeys_(card, ["id", "steps", "flash", "tree", "pics", "viewer", "who"].concat(hasClip ? ["clip"] : []))) return fail_(where + ": its fields");
    if (typeof card.id !== "string" || !/^c\d{2}$/.test(card.id) || ids[card.id]) return fail_(where + ": id");
    ids[card.id] = true;
    if (!wholeIn_(card.steps, 0, 40) || !wholeIn_(card.flash, 0, 40)) return fail_(where + ": steps");
    if (typeof card.viewer !== "boolean") return fail_(where + ": viewer");
    if (!wrappedLine_(card.who, 0, 40)) return fail_(where + ": who");
    if (!wrappedKeys_(card.tree, ["id", "bytes"]) || !asset(card.tree, L.treeBytes)) return fail_(where + ": tree");
    if (!Array.isArray(card.pics) || card.pics.length > L.picsPerCard) return fail_(where + ": pics");
    for (var k = 0; k < card.pics.length; k++) {
      if (!wrappedKeys_(card.pics[k], ["id", "bytes"]) || !asset(card.pics[k], L.pictureBytes)) return fail_(where + ": pics");
    }
    if (hasClip) {
      var clip = card.clip;
      if (!film(clip, given(clip, ["name", "poster"]), L.clipPieces) || (clip.viewer && !card.viewer)) return fail_(where + ": clip");
      if ((has(clip, "name") && !wrappedLine_(clip.name, 1, L.label)) || (has(clip, "poster") && !still(clip.poster))) return fail_(where + ": clip");
      clips.push({ id: clip.id, where: where });
    }
  }
  // The cover is a picture of the cards' own: nothing more to keep, and who may have it is known.
  if (has(pack, "cover")) {
    var cover = pack.cover;
    if (!wrappedKeys_(cover, ["id", "bytes", "focus"]) || !focus(cover.focus)) return fail_("cover");
    if (!pack.cards.some(function (o) { return o.pics.some(function (x) { return x.id === cover.id && x.bytes === cover.bytes; }); })) return fail_("cover");
  }
  if (clips.length > L.clips) return fail_("too many clips");
  // A clip is nothing else in the pack: what it is filed as decides who may have it.
  var others = {};
  [video, pack.css].concat(pack.fonts).forEach(function (o) { others[o.id] = true; });
  pack.cards.forEach(function (o) {
    others[o.tree.id] = true;
    o.pics.forEach(function (x) { others[x.id] = true; });
  });
  for (var q = 0; q < clips.length; q++) {
    if (others[clips[q].id]) return fail_(clips[q].where + ": clip");
    others[clips[q].id] = true;
  }
  if (has(pack, "extra")) {
    var extra = pack.extra;
    if (!film(extra, ["name"].concat(given(extra, ["still"])), L.extraPieces) || !wrappedLine_(extra.name, 1, L.label) || others[extra.id]) return fail_("extra");
    if (has(extra, "still") && (!still(extra.still, ["focus"]) || !focus(extra.still.focus))) return fail_("extra");
  }
  if (count > L.assets) return fail_("too many assets");
  return { ok: true, value: pack };
}

// Every asset a pack names, once each: [{ id, bytes }], in the order a phone wants them.
function wrappedAssets(pack) {
  var seen = {};
  var out = [];
  var add = function (o) {
    if (seen[o.id]) return;
    seen[o.id] = true;
    out.push({ id: o.id, bytes: o.bytes });
  };
  add(pack.css);
  pack.fonts.forEach(add);
  pack.cards.forEach(function (c) { add(c.tree); });
  add(pack.video);
  pack.cards.forEach(function (c) { c.pics.forEach(add); });
  pack.cards.forEach(function (c) { if (c.clip) add(c.clip); });
  if (pack.extra) add(pack.extra); // last: only who taps it asks for it
  return out;
}

// Whether this view gets the clip of a card it gets: a look-only link only
// when the clip itself is marked for it.
function wrappedClipFor_(card, view) {
  return !!card.clip && (view !== "viewer" || card.clip.viewer === true);
}

// Whether this view gets the whole video more: a look-only link only when it is marked for it.
function wrappedExtraFor_(pack, view) {
  return !!pack.extra && (view !== "viewer" || pack.extra.viewer === true);
}

// The one place the cards are filtered and ordered. A look-only link: only
// the cards marked for it, in the pack's order. A person: every card, their
// own (who is their name) in the first of the who cards' places, the others
// in their order. Anyone else: none.
function wrappedCards_(pack, view, name) {
  if (view === "viewer") return pack.cards.filter(function (c) { return c.viewer === true; });
  if (view !== "owner" && view !== "person") return [];
  var cards = pack.cards.slice();
  var first = -1;
  var mine = -1;
  for (var i = 0; i < cards.length; i++) {
    if (!cards[i].who) continue;
    if (first === -1) first = i;
    if (mine === -1 && name && cards[i].who === name) mine = i;
  }
  if (mine > first) cards.splice(first, 0, cards.splice(mine, 1)[0]);
  return cards;
}

// Of this minute's requests the section may still make those with no entry of
// their own yet: which of its count's names (Photos.js) are free, from a
// place picked by chance, so that runs side by side seldom take the same one.
function sheetsSlots(names, taken, n, chance) {
  var free = names.filter(function (k) { return !Object.prototype.hasOwnProperty.call(taken, k); });
  var from = Math.floor(chance * free.length);
  return free.slice(from).concat(free.slice(0, from)).slice(0, n);
}

// What `wrapped` answers for this view, built from nothing by allowlist: a
// card's viewer and who are never in it. null for a view that gets nothing.
// at (where its pieces are): how much one answer holds (most, in characters)
// and each piece's book, so that a phone asks for pieces of one book together,
// which is one request to Sheets. A phone from before either asks piece by piece.
function wrappedFor(pack, view, name, at) {
  if (view !== "owner" && view !== "person" && view !== "viewer") return null;
  var asset = function (o) { return { id: o.id, bytes: o.bytes }; };
  var poster = function (o) { return { w: o.w, h: o.h, data: o.data }; };
  var t = pack.title;
  var v = pack.video;
  var list = {
    v: pack.v, label: pack.label, piece: pack.piece,
    title: { word: t.word, side: t.side, name: t.name, dates: t.dates },
    poster: poster(pack.poster),
    video: { id: v.id, bytes: v.bytes, secs: v.secs, w: v.w, h: v.h },
    css: asset(pack.css),
    fonts: pack.fonts.map(function (f) { return { id: f.id, bytes: f.bytes, family: f.family, weight: f.weight, stretch: f.stretch, style: f.style }; }),
    // By place for a look-only link: a number left out would say a card is hidden.
    cards: wrappedCards_(pack, view, name).map(function (c, i) {
      var out = { id: view === "viewer" ? "c" + (i < 9 ? "0" : "") + (i + 1) : c.id, steps: c.steps, flash: c.flash, tree: asset(c.tree), pics: c.pics.map(asset) };
      if (wrappedClipFor_(c, view)) {
        out.clip = { id: c.clip.id, bytes: c.clip.bytes, secs: c.clip.secs, w: c.clip.w, h: c.clip.h };
        if (c.clip.name) out.clip.name = c.clip.name;
        if (c.clip.poster) out.clip.poster = poster(c.clip.poster);
      }
      return out;
    }),
  };
  if (pack.videoName) list.videoName = pack.videoName;
  var s = pack.videoStill;
  if (s) list.videoStill = { w: s.w, h: s.h, data: s.data, focus: s.focus };
  if (pack.cover && wrappedAllowed(pack, view)[pack.cover.id]) list.cover = { id: pack.cover.id, bytes: pack.cover.bytes, focus: pack.cover.focus };
  if (wrappedExtraFor_(pack, view)) {
    var e = pack.extra;
    list.extra = { id: e.id, bytes: e.bytes, secs: e.secs, w: e.w, h: e.h, name: e.name };
    if (e.still) list.extra.still = { w: e.still.w, h: e.still.h, data: e.still.data, focus: e.still.focus };
  }
  if (at) {
    list.most = WRAPPED_LIMITS.answerChars;
    list.books = {};
    Object.keys(wrappedAllowed(pack, view)).forEach(function (id) { list.books[id] = at[id].map(function (p) { return p[0]; }); });
  }
  return list;
}

// A pack without its stills: what the pieces' answers need of it, small enough for the script cache.
function wrappedBare(pack) {
  var without = function (o, names) {
    var rest = {};
    Object.keys(o).forEach(function (k) { if (names.indexOf(k) === -1) rest[k] = o[k]; });
    return rest;
  };
  var out = without(pack, ["poster", "videoStill"]);
  if (pack.extra) out.extra = without(pack.extra, ["still"]);
  out.cards = pack.cards.map(function (c) {
    if (!c.clip || !c.clip.poster) return c;
    var card = without(c, []);
    card.clip = without(c.clip, ["poster"]);
    return card;
  });
  return out;
}

// The asset ids this view may be given a piece of, as { id: true }: the
// video, the styles, the fonts, the trees, pictures and clips of its own cards,
// and the whole video more when that is for it.
function wrappedAllowed(pack, view) {
  var out = {};
  if (view !== "owner" && view !== "person" && view !== "viewer") return out;
  out[pack.video.id] = true;
  out[pack.css.id] = true;
  pack.fonts.forEach(function (f) { out[f.id] = true; });
  wrappedCards_(pack, view, "").forEach(function (c) {
    out[c.tree.id] = true;
    c.pics.forEach(function (p) { out[p.id] = true; });
    if (wrappedClipFor_(c, view)) out[c.clip.id] = true;
  });
  if (wrappedExtraFor_(pack, view)) out[pack.extra.id] = true;
  return out;
}

// A Packs row (v | at | the pack without its poster, with where each piece
// is | the poster), or null when the pack is too long for its cells.
// places: { id: [[book, row, chars], ...] }.
function wrappedPackRow(pack, places, at) {
  var bare = {};
  Object.keys(pack).forEach(function (k) { bare[k] = k === "poster" ? { w: pack.poster.w, h: pack.poster.h } : pack[k]; });
  var text = JSON.stringify({ pack: bare, at: places });
  var size = WRAPPED_LIMITS.chunk - WRAPPED_IX_MARK_.length;
  if (text.length > WRAPPED_IX_CELLS_ * size) return null;
  var row = [pack.v, at];
  var i;
  for (i = 0; i < WRAPPED_IX_CELLS_; i++) {
    var cut = text.slice(i * size, (i + 1) * size);
    row.push(cut === "" ? "" : WRAPPED_IX_MARK_ + cut);
  }
  for (i = 0; i < WRAPPED_POSTER_CELLS_; i++) row.push(pack.poster.data.slice(i * WRAPPED_LIMITS.chunk, (i + 1) * WRAPPED_LIMITS.chunk));
  return row;
}

// A Packs row back, { pack, at }, only when it is whole and still a pack; else null.
function wrappedPackFrom(cells, v) {
  if (!Array.isArray(cells) || String(cells[0]) !== v) return null;
  var text = "";
  var data = "";
  var i;
  var cell = function (n) { return cells[n] === undefined || cells[n] === null ? "" : String(cells[n]); };
  for (i = 0; i < WRAPPED_IX_CELLS_; i++) text += cell(2 + i).slice(WRAPPED_IX_MARK_.length);
  for (i = 0; i < WRAPPED_POSTER_CELLS_; i++) data += cell(2 + WRAPPED_IX_CELLS_ + i);
  var got;
  try {
    got = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (!isObj_(got) || !isObj_(got.pack) || !isObj_(got.pack.poster) || !isObj_(got.at) || got.pack.v !== v) return null;
  got.pack.poster.data = data;
  if (!validateWrappedPack(got.pack).ok) return null;
  var whole = wrappedAssets(got.pack).every(function (a) {
    var at = Object.prototype.hasOwnProperty.call(got.at, a.id) ? got.at[a.id] : null;
    var want = wrappedPartChars(a.bytes, got.pack.piece);
    return Array.isArray(at) && at.length === want.length && at.every(function (p, n) {
      return Array.isArray(p) && wholeIn_(p[0], 1, WRAPPED_LIMITS.books) && wholeIn_(p[1], 2, 1000000) && p[2] === want[n];
    });
  });
  return whole ? { pack: got.pack, at: got.at } : null;
}

// The script cache's names for a pack's pieces: { "id:n": [key, ...] }, one key
// for each keptChars characters, the pack's version in each. Counted in the
// pack's own order, whoever asks, up to keptMax entries: a piece that would
// pass it is not there, and is read from its book every time. The extra video
// never is: few ask for it. The script cache holds about 1,000 entries for the
// whole app and past that drops those nearest their end first, which would be
// the app's own short ones and the minutes' counts. So two packs' together,
// should the one that was up not have been cleared away (Wrapped.js
// wrappedForget_), still leave more than 150 to the rest. A pack as big as it
// may be needs more (one of 31 MB about 480): what comes last in it, a card's
// own video, is then read by each phone, in two or three requests to Sheets.
function wrappedKept(at, v, extra) {
  var out = {};
  var room = WRAPPED_LIMITS.keptMax;
  Object.keys(at).forEach(function (id) {
    if (extra && id === extra.id) return;
    at[id].forEach(function (p, n) {
      var need = Math.ceil(p[2] / WRAPPED_LIMITS.keptChars);
      if (need > room) return;
      room -= need;
      out[id + ":" + n] = [];
      for (var k = 0; k < need; k++) out[id + ":" + n].push("wrap_p_" + v + "_" + id + "_" + n + "_" + k);
    });
  });
  return out;
}

// ---- the section's locked files on a host (js/wrappedlock.js has their format) ----

var WRAPPED_LOCK_KEY_RE_ = /^[A-Za-z0-9+\/]{43}=$/;
var WRAPPED_LOCK_BASE_RE_ = /^\/[a-z0-9][a-z0-9-]{0,38}\/$/;
// The most hidden ids in a lock: two packs' entries fit in one Script Property (9 KB).
var WRAPPED_LOCK_HID_ = 120;

// The assets a look-only link does not get, sorted: they are locked with a key it is never given.
function wrappedHidden(pack) {
  var shown = wrappedAllowed(pack, "viewer");
  return wrappedAssets(pack).map(function (a) { return a.id; }).filter(function (id) { return shown[id] !== true; }).sort();
}

// WRAPPED_LOCKS: { v: { a, p, base, cut, on, hid, at } }. {} when it is absent
// or can't be read; an entry that is not whole is left out.
function wrappedLocksFrom(raw) {
  var out = {};
  var o = null;
  try {
    o = JSON.parse(raw || "null");
  } catch (e) {
    return out;
  }
  if (!isObj_(o)) return out;
  Object.keys(o).forEach(function (v) {
    var x = o[v];
    if (!WRAPPED_V_RE_.test(v) || !wrappedKeys_(x, ["a", "p", "base", "cut", "on", "hid", "at"])) return;
    if (typeof x.on !== "boolean" || typeof x.at !== "string" || !Array.isArray(x.hid) || x.hid.length > WRAPPED_LOCK_HID_) return;
    if (!x.hid.every(function (id) { return typeof id === "string" && WRAPPED_ID_RE_.test(id); })) return;
    if (WRAPPED_LIMITS.pieceSizes.indexOf(x.cut * 4) === -1 || wrappedLockFault_(x)) return;
    out[v] = x;
  });
  return out;
}

// The field of a lock that is wrong, or "".
function wrappedLockFault_(x) {
  if (typeof x.a !== "string" || !WRAPPED_LOCK_KEY_RE_.test(x.a)) return "a";
  if (typeof x.p !== "string" || !WRAPPED_LOCK_KEY_RE_.test(x.p) || x.p === x.a) return "p";
  if (typeof x.base !== "string" || !WRAPPED_LOCK_BASE_RE_.test(x.base)) return "base";
  return "";
}

// What wrappedLockPut was sent, for this pack: an entry that is off, or a
// refusal that names the field and never what was in it.
function wrappedLockEntry(args, pack) {
  var fault = wrappedLockFault_(args);
  if (fault) return fail_(fault);
  if (args.cut !== pack.piece / 4) return fail_("cut");
  var hid = wrappedHidden(pack);
  if (hid.length > WRAPPED_LOCK_HID_) return fail_("too much is kept from look-only links");
  return { ok: true, value: { a: args.a, p: args.p, base: args.base, cut: args.cut, on: false, hid: hid } };
}

// What a view gets of a lock that is on, or null. A look-only link: one key,
// and nothing that says there is another.
function wrappedLockFor(entry, view) {
  if (!entry || entry.on !== true) return null;
  if (view === "viewer") return { cut: entry.cut, base: entry.base, a: entry.a };
  if (view !== "owner" && view !== "person") return null;
  return { cut: entry.cut, base: entry.base, a: entry.a, p: entry.p, hid: entry.hid };
}

// Why the cards' styles can't be used, or "" when they can.
function wrappedCssFault(text) {
  if (typeof text !== "string") return "not text";
  if (text.length > WRAPPED_LIMITS.cssBytes) return "too long";
  var low = text.toLowerCase();
  for (var i = 0; i < WRAPPED_CSS_BANNED_.length; i++) if (low.indexOf(WRAPPED_CSS_BANNED_[i]) !== -1) return "it has " + WRAPPED_CSS_BANNED_[i];
  return "";
}

// Why a card's tree can't be drawn, or "" when it can; never what it says.
// picIds: the pictures the card names. Elements and texts both count as
// nodes; the root is level 1.
function wrappedTreeFault(tree, picIds) {
  var pics = Array.isArray(picIds) ? picIds : [];
  var nodes = 0;
  var walk = function (o, level) {
    if (++nodes > WRAPPED_LIMITS.nodes) return "too many nodes";
    if (typeof o === "string") return level === 1 ? "not a card" : o.length > WRAPPED_LIMITS.text ? "a text is too long" : "";
    if (!isObj_(o)) return "not a node";
    if (level > WRAPPED_LIMITS.depth) return "too deep";
    var keys = Object.keys(o);
    for (var i = 0; i < keys.length; i++) if (["t", "c", "a", "s", "k", "pic", "alt"].indexOf(keys[i]) === -1) return "an unknown field";
    // The root is always the card's own section: it has no tag of its own.
    if (level === 1 ? o.t !== undefined : typeof o.t !== "string" || WRAPPED_TAGS_.indexOf(o.t) === -1) return "a tag";
    if (o.c !== undefined && (typeof o.c !== "string" || !WRAPPED_CLASS_RE_.test(o.c))) return "a class";
    if (o.t === "img") {
      if (typeof o.pic !== "string" || pics.indexOf(o.pic) === -1) return "a picture";
      if (o.alt !== undefined && (typeof o.alt !== "string" || o.alt.length > WRAPPED_LIMITS.text)) return "the words of a picture";
    } else if (o.pic !== undefined || o.alt !== undefined) return "a picture on another tag";
    if (o.a !== undefined) {
      if (!isObj_(o.a)) return "an attribute";
      var names = Object.keys(o.a);
      for (var j = 0; j < names.length; j++) {
        var v = o.a[names[j]];
        if (WRAPPED_DATA_.indexOf(names[j]) === -1 || typeof v !== "string" || v.length > WRAPPED_DATA_MAX_) return "an attribute";
        if (Object.prototype.hasOwnProperty.call(WRAPPED_DATA_NUM_, names[j]) && !WRAPPED_DATA_NUM_[names[j]].test(v)) return "a number";
        if (Object.prototype.hasOwnProperty.call(WRAPPED_DATA_FORM_, names[j]) && !WRAPPED_DATA_FORM_[names[j]].test(v)) return "what an attribute says";
        if (names[j] === "burst" && v !== "" && !v.split(",").every(function (id) { return pics.indexOf(id) !== -1; })) return "a picture";
      }
    }
    if (o.s !== undefined) {
      if (!isObj_(o.s)) return "a style";
      var props = Object.keys(o.s);
      for (var p = 0; p < props.length; p++) {
        if (!WRAPPED_STYLE_KEY_RE_.test(props[p]) || typeof o.s[props[p]] !== "string" || !WRAPPED_STYLE_VALUE_RE_.test(o.s[props[p]])) return "a style";
      }
    }
    if (o.k !== undefined) {
      if (!Array.isArray(o.k) || ((o.t === "img" || o.t === "br") && o.k.length)) return "its children";
      for (var k = 0; k < o.k.length; k++) {
        var said = walk(o.k[k], level + 1);
        if (said) return said;
      }
    }
    return "";
  };
  return walk(tree, 1);
}

// The text (UTF-8) a base64 string holds, or null when it is not base64 or
// not UTF-8. For the styles and the trees only: small ones.
function wrappedTextOf(b64) {
  if (typeof b64 !== "string" || b64 === "" || b64.length % 4 !== 0 || !B64_RE_.test(b64)) return null;
  var out = [];
  var part = "";
  var hex = "0123456789abcdef";
  var acc = 0;
  var bits = 0;
  for (var i = 0; i < b64.length; i++) {
    var v = B64_CHARS_.indexOf(b64.charAt(i));
    if (v === -1) break;
    acc = ((acc << 6) | v) & 0xffff;
    bits += 6;
    if (bits < 8) continue;
    bits -= 8;
    var byte = (acc >> bits) & 0xff;
    part += "%" + hex.charAt(byte >> 4) + hex.charAt(byte & 15);
    if (part.length > 30000) {
      out.push(part);
      part = "";
    }
  }
  out.push(part);
  try {
    return decodeURIComponent(out.join(""));
  } catch (e) {
    return null;
  }
}

if (typeof module !== "undefined") {
  module.exports = { gridTable, numberSpans, sameNumbers, sameRows, slowColumns, LOAD_SHEETS_MINUTE, SHEETS_MINUTE, sheetsRoom, moneyLines, payRoom, overpays, recentStamp, paidSince, overpayRefusal, OVERPAY_SLACK_CENTS_, TABS, KINDS, isTextColumn, sanitizeCell, unsanitizeCell, rowToObj, objToRow, validateExpense, validatePayment, validatePersonPatch, validateStop, validateStay, validatePaper, PAPER_KINDS, PAPER_LIMITS, paperFromRow, paperToRow, mealFromRow, mealsFromRows, bagFromRow, bagsFromRows, BAGS_MAX_, MEAL_MAX_, MEAL_WHY_MAX_, MEALS_MAX_, validateDayPatch, DAY_PATCH_KEYS, safeUrl, safeHttpsUrl, dayLabel, stopFromRow, stopToRow, stayFromRow, stayToRow, dayFromRow, dayToRow, expenseFromRow, paymentFromRow, personFromRow, cellDate_, cellStamp_, summarize, undoTarget, canUndo, entryFromRow, parseLogRow, expenseToRow, paymentToRow, setupSeedRows, shouldFetchRate, rateSource, sameKey, hexOfBytes, personKeysFrom, personKeysReadable, personKeysDamaged, personKeysLost, linkMark, linkHashOk, linkChangesKept, linkSpentFrom, linkSpentWith, LINK_SPENT_MAX_, seenFrom, seenAfter, seenDay, rollFrom, keyHolder, claudeTurnsRead, claudeHolder, viewerOf, viewerNameOk, viewerTrip, viewerStop, viewerStay, blankSecrets, paymentsFromRows, expenseFromPayment, paymentIdOf, todosFromRows, bookByDay, todoFromRow, isBooked, colLetter, changeLogRow, shortDay_, stampWindow, pressRefusal, stampDefFromRow, stampFromRow, stampSnap_, plannerWhat_, coordsOf_, pointFromLink, metresBetween_, TICKET_LIMITS, validateTicket, ticketChunks, joinTicketChunks, ticketFromRow, ticketSnap_, listDay, listTime, listRowsFrom, planDiffsFrom, stopWasOk, deskFilesFrom, deskFileFrom, LIST_COLS_, ticketRole_, tkLaterOf_, ENTRY_MAX_, PLAN_TABS_, PLAN_LOOK_GAP_MS_, PLAN_LOOK_MOVED_GAP_MS_, planLookDue, planKeptRev, planLookStep, flightNumbers, flightNoKey, flightAsks, flightRequest, flightTimeOf, flightWord, flightsFromAnswer, flightMatch, flightFactsFrom, flightFactsChanged, flightWindow, flightGapMs, flightLegs, flightNext, FL_HND_URL_, FL_NRT_URL_, FL_LEG_CAP_, FL_DAY_CAP_, FL_FAILS_, FL_REST_MS_, FL_FINAL_, FL_ASKS_MAX_, FL_ARR_MAX_MS_, PHOTO_LIMITS, DESK_PHOTO_BAD_, DESK_PHOTO_BIG_, validatePhoto, photoBookFor, photoDataRow, photoFromData, photoAppendedRow, photoClock_, photoFramesFrom, photoMarksFrom, photoQuietFrom, photoPickRoom, PHOTO_FRAME_COLS_, PHOTO_PICK_COLS_, PHOTO_QUIET_COLS_, photoRowsFrom, photoPublic, photosLive, photoBooksFrom, photoBookSpec, photoTextFormat, photoProbeRows, WRAPPED_LIMITS, WRAPPED_TAGS_, WRAPPED_DATA_, WRAPPED_DATA_MAX_, WRAPPED_DATA_NUM_, WRAPPED_DATA_FORM_, WRAPPED_CLASS_RE_, WRAPPED_STYLE_KEY_RE_, WRAPPED_STYLE_VALUE_RE_, WRAPPED_CSS_BANNED_, WRAPPED_ID_RE_, wrappedSwitch, wrappedOpen, wrappedLinksFrom, wrappedListed, wrappedLiveFrom, wrappedBooksFrom, wrappedBookSpec, wrappedTextFormat, wrappedPartChars, wrappedVideoPieces, wrappedPieceRow, wrappedPieceFrom, wrappedPiecesFrom, wrappedPlaces, wrappedUse, wrappedBookFor, wrappedFullness, wrappedProbeRow, validateWrappedPack, wrappedLine_, wrappedBare, WRAPPED_FOCUS_RE_, wrappedAssets, wrappedFor, wrappedAllowed, wrappedPackRow, wrappedPackFrom, wrappedKept, wrappedHidden, wrappedLocksFrom, wrappedLockEntry, wrappedLockFor, sheetsSlots, wrappedCssFault, wrappedTreeFault, wrappedTextOf };
}
