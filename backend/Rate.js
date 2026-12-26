// Yen per Canadian dollar for today's Japan date. Fetched at most once a day
// (kept in Script Properties as RATE_<YYYY-MM-DD>). A failed fetch is noted in
// RATE_FAIL_AT and not retried for an hour (see shouldFetchRate in Pure.js);
// meanwhile, and on any failure, the last good rate, or 111 if there has never
// been one. getRateInfo_ also says which of those it is (rateSource in Pure.js).
//
// US dollars per Canadian dollar (issue #144) come from the same fetch and are
// kept the same way: RATE_USD_<YYYY-MM-DD>, RATE_USD_LAST, and their own
// RATE_USD_FAIL_AT. Their fallback is the last good figure, else none (null):
// the phone then offers no US$, so a US dollar figure is never guessed. A
// fetch made for the US dollar alone never changes today's yen rate.

var RATE_URL_ = "https://open.er-api.com/v6/latest/CAD";
var RATE_FALLBACK_ = 111;

function rateKey_() {
  return "RATE_" + Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd");
}

// Today's US dollar key, beside the yen key ("RATE_2037-12-10" -> "RATE_USD_2037-12-10").
function usdKey_(key) {
  return key.replace(/^RATE_/, "RATE_USD_");
}

// US dollars per Canadian dollar has stayed between about 0.6 and 1.1; an
// absurd figure is refused rather than stamped onto a line.
function usdSane_(usd) {
  return isFinite(usd) && usd > 0.4 && usd < 1.5;
}

// One fetch. Stores today's yen rate unless one is kept already, and today's
// US dollar figure. Returns { rate, usd } (usd null when the reply had no sane
// one), or { error } saying why there is no yen rate.
function fetchRate_(key) {
  var error;
  var usd = null;
  try {
    var res = UrlFetchApp.fetch(RATE_URL_, { muteHttpExceptions: true });
    var code = res.getResponseCode();
    if (code === 200) {
      var rates = JSON.parse(res.getContentText()).rates || {};
      var jpy = Number(rates.JPY);
      var u = Number(rates.USD);
      if (usdSane_(u)) {
        usd = u;
        setProp_(usdKey_(key), String(u));
        setProp_("RATE_USD_LAST", String(u));
        delProp_("RATE_USD_FAIL_AT");
      } else {
        setProp_("RATE_USD_FAIL_AT", nowIso_());
      }
      // Refuse an absurd figure rather than stamp it onto every expense today.
      if (isFinite(jpy) && jpy > 30 && jpy < 500) {
        var kept = Number(getProp_(key));
        if (kept > 0) {
          jpy = kept; // fetched for the US dollar: today's yen rate stays as it was
        } else {
          setProp_(key, String(jpy));
          setProp_("RATE_LAST", String(jpy));
        }
        delProp_("RATE_FAIL_AT"); // deleted, not emptied: an empty Script Property blocks the properties page from saving
        return { rate: jpy, usd: usd };
      }
      error = "an unexpected rate (" + jpy + ")";
    } else {
      error = "HTTP " + code;
    }
  } catch (e) {
    error = String((e && e.message) || e);
  }
  // A fetch made only for the US dollar (today's yen rate kept) never marks the yen as failed.
  if (!(Number(getProp_(key)) > 0)) setProp_("RATE_FAIL_AT", nowIso_());
  if (usd === null) setProp_("RATE_USD_FAIL_AT", nowIso_());
  return { error: error, usd: usd };
}

// The Script Properties getRateInfo_ reads today, for load to read with its own.
function rateProps_() {
  var key = rateKey_();
  return [key, usdKey_(key), "RATE_FAIL_AT", "RATE_LAST", "RATE_USD_FAIL_AT", "RATE_USD_LAST"];
}

// { rate, source, usd }: rate and source as above; usd is today's US dollars
// per Canadian dollar, else the last good one, else null.
// props: rateProps_ as read already in this request; read here without them,
// or when the day turned in between.
function getRateInfo_(props) {
  var key = rateKey_();
  var ukey = usdKey_(key);
  var p = props && Object.prototype.hasOwnProperty.call(props, key) ? props : getProps_(rateProps_());
  var now = nowIso_();
  var rate = Number(p[key]) > 0 ? Number(p[key]) : null;
  var usd = Number(p[ukey]) > 0 ? Number(p[ukey]) : null;
  var wantYen = rate === null && shouldFetchRate(p[key], p.RATE_FAIL_AT, now);
  var wantUsd = usd === null && shouldFetchRate(p[ukey], p.RATE_USD_FAIL_AT, now);
  if (wantYen || wantUsd) {
    var got = fetchRate_(key);
    if (got.rate) rate = got.rate;
    if (got.usd) usd = got.usd;
  }
  if (usd === null && Number(p.RATE_USD_LAST) > 0) usd = Number(p.RATE_USD_LAST);
  if (rate !== null) return { rate: rate, source: "live", usd: usd };
  var source = rateSource(null, p.RATE_LAST);
  return { rate: source === "last" ? Number(p.RATE_LAST) : RATE_FALLBACK_, source: source, usd: usd };
}

function getRate_() {
  return getRateInfo_().rate;
}

// Run by setup(): fetches today's rate now (whatever the hourly back-off says)
// and throws a plain error if it cannot, so a host that refuses Google's
// servers is found with the owner at the keyboard, not by the trip's first line.
function requireLiveRate_() {
  var key = rateKey_();
  if (Number(getProp_(key)) > 0) return;
  var got = fetchRate_(key);
  if (got.rate) return;
  throw new Error("Couldn’t fetch today’s yen rate from open.er-api.com: " + got.error + ". The app would fall back to " + RATE_FALLBACK_ + ".");
}
