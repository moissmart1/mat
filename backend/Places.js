// A meal pick's photo from Google Places (API New): the shop's own first
// photo on its meal slip, with the photographer's name and "Google Maps"
// under it (js/views/mealsheet.js). Off unless Script Property PLACES_KEY is
// set: while it is unset or blank every answer is "off" and nothing is sent.
//
// Three requests, each to Google Places only:
//   Place Details (New), GET places/<id>, field mask id,photos: the
//     Place Details Essentials (IDs Only) SKU, no charge.
//     https://developers.google.com/maps/documentation/places/web-service/place-details
//     https://developers.google.com/maps/documentation/places/web-service/data-fields
//   Place Photos (New), GET <photo name>/media with maxWidthPx and
//     skipHttpRedirect: the Place Details Photos SKU (Enterprise: 1,000 free a
//     month, then paid). The only request that costs, the only one counted.
//     https://developers.google.com/maps/documentation/places/web-service/place-photos
//   Text Search (New), POST places:searchText, field mask places.id: the Text
//     Search Essentials (IDs Only) SKU, no charge. Only in fillMealPlaces, the
//     owner's own run from the script editor.
//     https://developers.google.com/maps/documentation/places/web-service/text-search
//   Prices: https://developers.google.com/maps/billing-and-pricing/pricing
//
// Counted (Script Property PLACES_USED, under the app's lock, before the
// request goes out): photo requests this day and this calendar month, by the
// day in Los Angeles (Google's quotas turn over at midnight Pacific). At most
// PLACES_DAY_CAP a day (default 25, 0 to 32) and 750 a month; at most 20 asks
// per person in ten minutes (the script cache) and 2 places an ask.
//
// Never kept, anywhere: the key, a photo's name, a photo's address, an
// author's name or link. Only a place id is kept (Meals.place_id). The key
// travels in the X-Goog-Api-Key header only. Nothing Google sends is logged:
// a failure logs one fixed sentence with its code.
//
// Reaches the world only through UrlFetchApp.fetch (in placesFetch_, nowhere
// else), getProp_/setProp_, cacheGet_/cachePut_, withLock_, readTableOrNull_,
// columnValues_, cellsAt_, setCellAt_, nowIso_, dayIn_, sha256Hex_, clockMs_,
// bumpRev_, ok_/err_/rev_ and MSG_. No top-level code calls another file's
// function (Apps Script loads the files in no promised order).

var PLACES_HOST_ = "https://places.googleapis.com/v1/";
var PLACES_ID_RE_ = /^[A-Za-z0-9_-]{10,300}$/;
var PLACES_PHOTO_NAME_RE_ = /^places\/[A-Za-z0-9_-]{10,300}\/photos\/[A-Za-z0-9_-]{10,1500}$/;
// The image host of Google's own example, and nothing else: https, lh3.googleusercontent.com, a path, no query, no fragment.
var PLACES_SRC_RE_ = /^https:\/\/lh3\.googleusercontent\.com\/[A-Za-z0-9_\-\/=.~%+,:@]{1,1500}$/;
var PLACES_AUTHOR_RE_ = /^https:\/\/(?:maps|www)\.google\.com\/maps\/contrib\/\d{1,30}(?:\/[A-Za-z0-9_\/-]{0,100})?$/;
var PLACES_PAGE_RE_ = /^https:\/\/(?:www\.google\.com|maps\.google\.com|maps\.app\.goo\.gl)\/[^\s"<>\\]{1,1500}$/;
// The only two paths a GET may take (placesFetch_).
var PLACES_DETAILS_PATH_RE_ = /^places\/[A-Za-z0-9_-]{10,300}$/;
var PLACES_MEDIA_PATH_RE_ = /^places\/[A-Za-z0-9_-]{10,300}\/photos\/[A-Za-z0-9_-]{10,1500}\/media\?maxWidthPx=800&skipHttpRedirect=true$/;
var PLACES_MEDIA_ASK_ = "/media?maxWidthPx=800&skipHttpRedirect=true";

var PLACES_DAY_CAP_ = 25;
var PLACES_DAY_MAX_ = 32;
var PLACES_MONTH_CAP_ = 750;
var PLACES_PERSON_MAX_ = 20;
var PLACES_TZ_ = "America/Los_Angeles";
var PLACES_FILL_MAX_ = 80;

// ---- pure ----

function placesText_(v) {
  return v === null || v === undefined ? "" : String(v).trim();
}

function placesJson_(text) {
  try {
    var v = JSON.parse(text);
    return v !== null && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch (e) {
    return null;
  }
}

// A "//" address made "https://".
function placesHttps_(s) {
  return typeof s === "string" && s.indexOf("//") === 0 ? "https:" + s : s;
}

// PLACES_DAY_CAP as a whole number 0..32; 25 when unset, blank, not a number or out of range.
function placesCap(raw) {
  var t = placesText_(raw);
  if (!/^\d{1,2}$/.test(t)) return PLACES_DAY_CAP_;
  var n = Number(t);
  return n <= PLACES_DAY_MAX_ ? n : PLACES_DAY_CAP_;
}

// PLACES_USED as { day, n, month, m } for the given day ("YYYY-MM-DD"): counts
// from another day or month start again at 0; anything unreadable is all zeros.
function placesUsed(raw, day) {
  var month = String(day).slice(0, 7);
  var out = { day: day, n: 0, month: month, m: 0 };
  var v = typeof raw === "string" ? placesJson_(raw) : null;
  if (!v) return out;
  var whole = function (x) { return typeof x === "number" && isFinite(x) && x >= 0 && Math.floor(x) === x; };
  if (!whole(v.n) || !whole(v.m)) return out;
  if (v.month === month) out.m = v.m;
  if (v.day === day) out.n = v.n;
  return out;
}

// Whether one more photo request fits: n < cap and m < PLACES_MONTH_CAP_.
function placesRoom(used, cap) {
  return used.n < cap && used.m < PLACES_MONTH_CAP_;
}

// The ids a phone may ask about: args.ids as an array of 1 or 2 different
// strings matching PLACES_ID_RE_, or null (the request is refused).
function placesAsk(args) {
  var ids = args && typeof args === "object" ? args.ids : null;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 2) return null;
  for (var i = 0; i < ids.length; i++) if (typeof ids[i] !== "string" || !PLACES_ID_RE_.test(ids[i])) return null;
  if (ids.length === 2 && ids[0] === ids[1]) return null;
  return ids.slice();
}

// Place Details' JSON text -> the first photo that can be used:
// { name, by: [{ name, link }], page }, or null (no photos, not JSON, a name
// that is not a photo name). by: at most 2 authors, displayName trimmed and
// cut at 80, those with no name left out; link: the author's uri with a
// leading "//" made "https://", kept only if it matches PLACES_AUTHOR_RE_,
// else "". page: the photo's googleMapsUri if it matches PLACES_PAGE_RE_, else "".
function placesFirstPhoto(text) {
  var v = placesJson_(text);
  if (!v || !Array.isArray(v.photos)) return null;
  var p = null;
  for (var i = 0; i < v.photos.length && !p; i++) {
    var x = v.photos[i];
    if (x && typeof x === "object" && typeof x.name === "string" && PLACES_PHOTO_NAME_RE_.test(x.name)) p = x;
  }
  if (!p) return null;
  var by = [];
  var list = Array.isArray(p.authorAttributions) ? p.authorAttributions : [];
  for (var j = 0; j < list.length && by.length < 2; j++) {
    var a = list[j];
    if (!a || typeof a !== "object") continue;
    var name = placesText_(typeof a.displayName === "string" ? a.displayName : "").slice(0, 80);
    if (!name) continue;
    var link = placesHttps_(a.uri);
    by.push({ name: name, link: typeof link === "string" && PLACES_AUTHOR_RE_.test(link) ? link : "" });
  }
  var page = typeof p.googleMapsUri === "string" && PLACES_PAGE_RE_.test(p.googleMapsUri) ? p.googleMapsUri : "";
  return { name: p.name, by: by, page: page };
}

// Place Photos' JSON text -> its photoUri (a leading "//" made "https://") if
// it matches PLACES_SRC_RE_, else "".
function placesSrc(text) {
  var v = placesJson_(text);
  var src = v ? placesHttps_(v.photoUri) : null;
  return typeof src === "string" && PLACES_SRC_RE_.test(src) ? src : "";
}

// Text Search's JSON text -> the place ids found, each matching PLACES_ID_RE_ ([] when none or not JSON).
function placesFound(text) {
  var v = placesJson_(text);
  if (!v || !Array.isArray(v.places)) return [];
  var out = [];
  v.places.forEach(function (p) {
    if (p && typeof p.id === "string" && PLACES_ID_RE_.test(p.id)) out.push(p.id);
  });
  return out;
}

// The meal day's search area for Text Search: a rectangle 0.5 degrees each
// way around the day's point in Days (lat, lng as the Sheet keeps them, text
// or numbers), rounded to 6 places; latitude held inside -90..90, longitude
// wrapped across 180 (Google reads low > high as crossing it). null when the
// point is missing or not a coordinate.
var PLACES_COORD_RE_ = /^-?\d{1,3}(\.\d+)?$/;
function placesBox(lat, lng) {
  var a = placesText_(lat), b = placesText_(lng);
  if (!PLACES_COORD_RE_.test(a) || !PLACES_COORD_RE_.test(b)) return null;
  var y = Number(a), x = Number(b);
  if (!isFinite(y) || !isFinite(x) || Math.abs(y) > 90 || Math.abs(x) > 180) return null;
  var r = function (n) { return Math.round(n * 1e6) / 1e6; };
  var wrap = function (n) { return n > 180 ? n - 360 : n < -180 ? n + 360 : n; };
  return { rectangle: {
    low: { latitude: r(Math.max(-90, y - 0.5)), longitude: r(wrap(x - 0.5)) },
    high: { latitude: r(Math.min(90, y + 0.5)), longitude: r(wrap(x + 0.5)) },
  } };
}

// Whether a point (numbers) lies inside a placesBox rectangle, edges
// included; a box whose low longitude is past its high one crosses 180.
// false for no box or a point that is not two finite numbers.
function placesInside(box, lat, lng) {
  var r = box && box.rectangle;
  if (!r || typeof lat !== "number" || typeof lng !== "number" || !isFinite(lat) || !isFinite(lng)) return false;
  if (lat < r.low.latitude || lat > r.high.latitude) return false;
  if (r.low.longitude <= r.high.longitude) return lng >= r.low.longitude && lng <= r.high.longitude;
  return lng >= r.low.longitude || lng <= r.high.longitude;
}

// A Place Details answer's position ({ lat, lng }, numbers) for the place
// asked about, or null when the answer is not about that place or has no
// position.
function placesWhere(text, id) {
  var v = placesJson_(text);
  if (!v || v.id !== id || !v.location) return null;
  var lat = v.location.latitude, lng = v.location.longitude;
  if (typeof lat !== "number" || typeof lng !== "number" || !isFinite(lat) || !isFinite(lng)) return null;
  return { lat: lat, lng: lng };
}

// The words to search a Meals row by: maps_q, else name_jp, else name; trimmed, cut at 200; "" when all are blank.
function placesQuery(row) {
  var r = row || {};
  return (placesText_(r.maps_q) || placesText_(r.name_jp) || placesText_(r.name)).slice(0, 200);
}

// The address fillMealPlaces' log gives to check a place by its id.
function placesCheck_(id) {
  return "https://www.google.com/maps/search/?api=1&query=Google&query_place_id=" + id;
}

// ---- Apps Script ----

// One request to Google Places, and the only place this script reaches it.
// req = { method: "get" | "post", path, mask, body }: path is appended to
// PLACES_HOST_ and must be "places/<id>", "places/<id>/photos/<ref>/media?maxWidthPx=800&skipHttpRedirect=true"
// or "places:searchText"; anything else is not sent. The key goes in the
// X-Goog-Api-Key header and nowhere else; mask in X-Goog-FieldMask (none for
// the media request). -> { code, text }, or null when it could not be made.
// Never rethrown, nothing of the request or the answer logged.
function placesFetch_(key, req) {
  if (typeof key !== "string" || !key || !req || typeof req.path !== "string") return null;
  var media = req.method === "get" && PLACES_MEDIA_PATH_RE_.test(req.path);
  var details = req.method === "get" && PLACES_DETAILS_PATH_RE_.test(req.path);
  var search = req.method === "post" && req.path === "places:searchText";
  if (!media && !details && !search) return null;
  try {
    var opts = { method: req.method, headers: { "X-Goog-Api-Key": key }, muteHttpExceptions: true, followRedirects: false };
    if (!media && typeof req.mask === "string" && req.mask) opts.headers["X-Goog-FieldMask"] = req.mask;
    if (search) {
      opts.contentType = "application/json";
      opts.payload = JSON.stringify(req.body || {});
    }
    var res = UrlFetchApp.fetch(PLACES_HOST_ + req.path, opts);
    return { code: res.getResponseCode(), text: res.getContentText("UTF-8") };
  } catch (e) {
    return null;
  }
}

// PLACES_KEY, or null when unset or blank (trimmed).
function placesKey_() {
  var k = placesText_(getProp_("PLACES_KEY"));
  return k ? k : null;
}

// Takes one photo request from the day's and the month's count, under the
// app's lock (waits 3 s at most): "ok", "cap" (no room: nothing written) or
// "busy" (the lock was not free: nothing written). Counted before the
// request goes out: a request that then fails was still made. A clock that
// cannot be read is "cap": the count never starts again by a fault.
function placesTake_() {
  var got = withLock_(function () {
    var day = dayIn_(nowIso_(), PLACES_TZ_);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "cap";
    var used = placesUsed(getProp_("PLACES_USED"), day);
    if (!placesRoom(used, placesCap(getProp_("PLACES_DAY_CAP")))) return "cap";
    setProp_("PLACES_USED", JSON.stringify({ day: used.day, n: used.n + 1, month: used.month, m: used.m + 1 }));
    return "ok";
  }, 3000);
  return got === "ok" || got === "cap" ? got : "busy";
}

// Ten-minute count of one person's asks, in the script cache only (the shape
// of viewerOver_): true when over PLACES_PERSON_MAX_. Any throw lets the ask through.
function placesPersonOver_(name) {
  try {
    var key = "MP_" + sha256Hex_(String(name)).slice(0, 16) + "_" + Math.floor(clockMs_() / 600000);
    var n = Number(cacheGet_(key)) || 0;
    if (n >= PLACES_PERSON_MAX_) return true;
    cachePut_(key, String(n + 1), 660);
    return false;
  } catch (e) {
    return false;
  }
}

// The one line an error leaves in the executions log: a code only (a
// number, "host" or "busy"), never the key, an id, a name, an address or
// anything Google sent. Never throws.
function placesSaid_(code) {
  try {
    if (typeof console !== "undefined" && console.error) console.error("Places: a photo could not be fetched (" + code + ")");
  } catch (e) {
    // best effort: the answer is the same either way
  }
}

// The action mealPhoto: args = { ids: [placeId, ...] }, 1 or 2 place ids.
// Only a person's own link. -> ok_({ on: false, photos: [] }) while the key
// is unset; else ok_({ on: true, photos: [one per id, in order] }), each
// { id, state: "ok", src, by, page } or { id, state: "none" | "cap" | "error" }.
// Writes PLACES_USED only (and the person's count in the script cache): no
// Log row, no revision moved. An id that is no Meals row's place_id is never
// sent to Google, so the key cannot be used to look at any other place.
function mealPhoto_(args, holder) {
  if (!holder || holder.kind !== "person") return err_("bad_input", MSG_.photoPerson);
  var ids = placesAsk(args);
  if (!ids) return err_("bad_input", MSG_.badRequest);
  var key = placesKey_();
  if (key === null) return ok_({ on: false, photos: [] }, rev_());
  var photos = [];
  try {
    if (placesPersonOver_(holder.name)) {
      ids.forEach(function (id) { photos.push({ id: id, state: "cap" }); });
    } else {
      var known = {};
      (readTableOrNull_("Meals", ["date", "meal", "name"]) || []).forEach(function (r) {
        var c = placesText_(r.place_id);
        if (PLACES_ID_RE_.test(c)) known[c] = true;
      });
      var capped = false;
      for (var i = 0; i < ids.length; i++) {
        var id = ids[i];
        if (!known[id]) {
          photos.push({ id: id, state: "none" });
          continue;
        }
        if (capped) {
          photos.push({ id: id, state: "cap" });
          continue;
        }
        var det = placesFetch_(key, { method: "get", path: "places/" + id, mask: "id,photos" });
        if (det && det.code === 404) {
          photos.push({ id: id, state: "none" });
          continue;
        }
        if (!det || det.code !== 200) {
          placesSaid_(det ? det.code : 0);
          photos.push({ id: id, state: "error" });
          continue;
        }
        var first = placesFirstPhoto(det.text);
        if (!first) {
          photos.push({ id: id, state: "none" });
          continue;
        }
        var took = placesTake_();
        if (took === "cap") {
          capped = true;
          photos.push({ id: id, state: "cap" });
          continue;
        }
        if (took !== "ok") {
          placesSaid_("busy");
          photos.push({ id: id, state: "error" });
          continue;
        }
        var got = placesFetch_(key, { method: "get", path: first.name + PLACES_MEDIA_ASK_ });
        if (!got || got.code !== 200) {
          placesSaid_(got ? got.code : 0);
          photos.push({ id: id, state: "error" });
          continue;
        }
        var src = placesSrc(got.text);
        if (!src) {
          placesSaid_("host");
          photos.push({ id: id, state: "error" });
          continue;
        }
        photos.push({ id: id, state: "ok", src: src, by: first.by, page: first.page });
      }
    }
  } catch (e) {
    placesSaid_(0);
    for (var j = photos.length; j < ids.length; j++) photos.push({ id: ids[j], state: "error" });
  }
  return ok_({ on: true, photos: photos }, rev_());
}

// The owner's, run from the script editor: fills blank place_id cells with
// Text Search (IDs Only, no charge). Not an action: no phone, key or
// connector can run it. A row is looked up when its place_id and status are
// blank and it has words to search by (placesQuery); rows with the same
// words are asked once; at most PLACES_FILL_MAX_ lookups a run. Exactly one
// place found is written; two (a wrong shop's photo is worse than none),
// none or an error write nothing. The writes happen after all the lookups,
// under the app's lock, each only if the row's words are as they were and its
// id cell still blank; anything written moves the revision once. The log
// gives row numbers and place ids only, never a shop's name or the key.
function fillMealPlaces() {
  var key = placesKey_();
  if (key === null) {
    Logger.log("PLACES_KEY is not set. Nothing was looked up.");
    return;
  }
  if (readTableOrNull_("Meals", ["place_id"]) === null) {
    Logger.log("The Meals tab has no place_id column. Run migrate first.");
    return;
  }
  var names = columnValues_("Meals", "name");
  var jps = columnValues_("Meals", "name_jp");
  var qs = columnValues_("Meals", "maps_q");
  var sts = columnValues_("Meals", "status");
  var pids = columnValues_("Meals", "place_id");
  var dates = columnValues_("Meals", "date");
  // Each day's search area, from its point in Days.
  var boxes = {};
  readTable_("Days").forEach(function (d) {
    var day = cellDate_(d.date);
    if (day) boxes[day] = placesBox(d.lat, d.lng);
  });
  var rows = [];
  for (var i = 0; i < names.length; i++) {
    var words = [placesText_(names[i]), placesText_(jps[i]), placesText_(qs[i])];
    var q = placesQuery({ name: words[0], name_jp: words[1], maps_q: words[2] });
    if (placesText_(pids[i]) !== "" || placesText_(sts[i]) !== "" || q === "") continue;
    var day = cellDate_(dates[i]);
    rows.push({ row: i + 2, q: q, words: words, day: day, box: boxes[day] || null });
  }
  var asked = {};
  var lookups = 0;
  rows.forEach(function (t) {
    // With no area Google would fall back to where the request comes from (a
    // Google server, likely in the US), and a bare name could match one place
    // in another country: a row whose day has no point is not looked up.
    if (!t.box) {
      t.nopoint = true;
      return;
    }
    // No region or language bias: the Trip tab names no country, and MAT is
    // the base for trips elsewhere; the day's area keeps the search there.
    var k = t.q + "\n" + JSON.stringify(t.box);
    if (!Object.prototype.hasOwnProperty.call(asked, k)) {
      if (lookups >= PLACES_FILL_MAX_) return;
      lookups++;
      var res = placesFetch_(key, { method: "post", path: "places:searchText", mask: "places.id", body: { textQuery: t.q, pageSize: 2, locationRestriction: t.box } });
      asked[k] = !res ? { code: 0 } : res.code !== 200 ? { code: res.code } : { found: placesFound(res.text) };
    }
    var a = asked[k];
    if (a.found) t.found = a.found;
    else t.code = a.code;
  });
  // Google promises the area only for searches by kind of place, not by a
  // shop's name: the one place found is checked inside the day's area before
  // it is written (Place Details, mask id,location; once per place and area).
  var where = {};
  rows.forEach(function (t) {
    if (!t.found || t.found.length !== 1) return;
    var k = t.found[0] + "\n" + JSON.stringify(t.box);
    if (!Object.prototype.hasOwnProperty.call(where, k)) {
      var det = placesFetch_(key, { method: "get", path: "places/" + t.found[0], mask: "id,location" });
      var at = det && det.code === 200 ? placesWhere(det.text, t.found[0]) : null;
      where[k] = !at ? "unknown" : placesInside(t.box, at.lat, at.lng) ? "inside" : "outside";
    }
    if (where[k] === "inside") t.inside = true;
    else if (where[k] === "outside") t.outside = true;
    else t.unplaced = true;
  });
  var writes = rows.filter(function (t) { return t.inside; });
  if (writes.length) {
    var done = withLock_(function () {
      var at = writes.map(function (t) { return t.row; });
      var nowNames = cellsAt_("Meals", "name", at);
      var nowJps = cellsAt_("Meals", "name_jp", at);
      var nowQs = cellsAt_("Meals", "maps_q", at);
      var nowIds = cellsAt_("Meals", "place_id", at);
      var wrote = 0;
      writes.forEach(function (t, k) {
        var same = placesText_(nowNames[k]) === t.words[0] && placesText_(nowJps[k]) === t.words[1] && placesText_(nowQs[k]) === t.words[2];
        if (!same || placesText_(nowIds[k]) !== "") {
          t.changed = true;
          return;
        }
        t.id = t.found[0];
        setCellAt_("Meals", "place_id", t.row, t.id);
        t.filled = true;
        wrote++;
      });
      if (wrote) bumpRev_();
      return "done";
    });
    if (done !== "done") {
      Logger.log("The app is busy saving. Run it again in a moment.");
      return;
    }
  }
  var filled = 0, hand = 0, none = 0, failed = 0, nopoint = 0, outside = 0;
  rows.forEach(function (t) {
    if (t.nopoint) {
      nopoint++;
      Logger.log("Row " + t.row + ": its day (" + (t.day || "no date") + ") has no lat and lng in Days, so nothing was looked up. Add the day\u2019s point, or type the place id.");
    } else if (t.filled) {
      filled++;
      Logger.log("Row " + t.row + ": filled. Check it: " + placesCheck_(t.id));
    } else if (t.changed) {
      Logger.log("Row " + t.row + ": the row changed while this ran. Run it again.");
    } else if (t.outside) {
      outside++;
      Logger.log("Row " + t.row + ": the one place found is outside the day\u2019s area, nothing written. If it is the right one, type its id into place_id: " + t.found[0] + " (check: " + placesCheck_(t.found[0]) + ")");
    } else if (t.unplaced) {
      failed++;
      Logger.log("Row " + t.row + ": Google gave no position for the one place found, nothing written. Run it again later.");
    } else if (t.found && t.found.length > 1) {
      hand++;
      Logger.log("Row " + t.row + ": more than one place matches, nothing written. If this is the one, type its id into place_id: " + t.found[0] + " (check: " + placesCheck_(t.found[0]) + ")");
    } else if (t.found) {
      none++;
      Logger.log("Row " + t.row + ": no place found. Make maps_q more exact, or type the place id.");
    } else if (t.code !== undefined) {
      failed++;
      Logger.log("Row " + t.row + ": Google did not answer (" + t.code + "). Run it again later.");
    }
  });
  var blank = rows.length - filled;
  Logger.log(filled + " filled, " + hand + " to check by hand, " + none + " not found, " + failed + " failed" + (nopoint ? ", " + nopoint + " with no day point" : "") + (outside ? ", " + outside + " outside the day\u2019s area" : "") + ". " + blank + " still blank.");
}

if (typeof module !== "undefined") module.exports = { placesCap: placesCap, placesUsed: placesUsed, placesRoom: placesRoom, placesAsk: placesAsk, placesFirstPhoto: placesFirstPhoto, placesSrc: placesSrc, placesFound: placesFound, placesQuery: placesQuery, placesBox: placesBox, placesInside: placesInside, placesWhere: placesWhere, PLACES_DAY_CAP_: PLACES_DAY_CAP_, PLACES_DAY_MAX_: PLACES_DAY_MAX_, PLACES_MONTH_CAP_: PLACES_MONTH_CAP_, PLACES_PERSON_MAX_: PLACES_PERSON_MAX_ };
