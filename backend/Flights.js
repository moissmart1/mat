// Live flight status from Haneda's and Narita's own feeds (no keys, no
// accounts, no other service). Off unless Script Property FLIGHT_ON is "1";
// deleting it stops every fetch.
//
// Fetches only inside a person's 20-second check, in the once-a-minute look
// lookAtPlan_ already makes (never for the check key, the connector or load),
// and at most one request a look. A cached "next due" time (FLIGHT_NEXT)
// makes a look cost nothing when nothing is due. The request goes out with no
// lock held; what it found is written under the app's lock.
//
// Kept (Script Properties, never the Sheet, the Log or History):
//   FLIGHTS_MAP    where each number was found: { "<no>|<stop date>": { ap, dir, dom, date } | "none" | { i } }
//   FLIGHTS_STATE  each leg's last facts: { "<stop id>|<no>": { n, next, fin, fails, f } }
//   FLIGHT_USED_<JST date>  requests made that Japan day; FLIGHT_DAY_CAP (default 150)
//   FLIGHT_FAILS_<ap> failures in a row; FLIGHT_PAUSE_<ap> resting until (ms)
//   FLIGHT_PROBLEMS the owner's trip check lines: [{ at, text }]
// A fact that changed (status, time, terminal, gate) moves the revision once,
// so every phone loads. Nothing fetched is ever logged: a failure logs one
// fixed sentence.
//
// Reaches the world only through flightFetch_ (Env.js; tests/fake-backend.cjs
// in tests), getProp_/getProps_/setProp_, cacheGet_/cachePut_, withLock_,
// readTable_, nowIso_, dayIn_ and bumpRev_ (Actions.js).

var FLIGHT_LOCK_MS_ = 1000;
var FL_PAGES_MAX_ = 4; // Narita pages asked past the first, at most
var FL_RESTARTS_MAX_ = 2; // times a number's asks begin again after a cut-off list, at most

function flightJson_(raw, empty) {
  try {
    var v = JSON.parse(raw || "null");
    return v !== null && typeof v === "object" ? v : empty;
  } catch (e) {
    return empty;
  }
}

// The owner's trip check lines: one per kind of problem, newest kept.
function flightProblem_(list, text, at) {
  var out = (Array.isArray(list) ? list : []).filter(function (p) { return p && p.text !== text; });
  out.push({ at: at, text: text });
  return out.slice(-FL_PROBLEMS_MAX_);
}

// FLIGHT_DAY_CAP as a number; the default when unset or unreadable.
function flightCap_(raw) {
  var cap = raw === null || raw === undefined || String(raw).trim() === "" ? NaN : Number(raw);
  return isFinite(cap) && cap >= 0 ? Math.floor(cap) : FL_DAY_CAP_;
}

// "14:05" in Japan of an ISO instant.
function flightClock_(iso) {
  var ms = Date.parse(iso);
  if (!isFinite(ms)) return "";
  var d = new Date(ms + 9 * 3600000);
  return (d.getUTCHours() < 10 ? "0" : "") + d.getUTCHours() + ":" + (d.getUTCMinutes() < 10 ? "0" : "") + d.getUTCMinutes();
}

// "Dec 18" of "YYYY-MM-DD".
function flightDayName_(date) {
  var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(cellText_(date));
  return m ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[1]) - 1] + " " + Number(m[2]) : "the trip";
}

// Each trip day's zone and its offset from UTC (minutes), for the stops'
// own moments: { "YYYY-MM-DD": { tz, off } }. A day with no zone of its own
// runs on the trip's (Trip tz, else Japan's).
function flightZones_() {
  var tripTz = cellText_(tripInfo_().tz).trim() || "Asia/Tokyo";
  var out = {};
  readTable_("Days").forEach(function (r) {
    var date = cellDate_(r.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    var tz = cellText_(r.tz).trim() || tripTz;
    var off = zoneOffsetMin_(tz, Date.parse(date + "T12:00:00Z"));
    if (typeof off === "number" && isFinite(off)) out[date] = { tz: tz, off: off };
  });
  return out;
}

// One look, from lookAtPlan_ (a person's check). flightOn: FLIGHT_ON as read
// with REV. -> the new revision when a fact changed, else null. Never throws.
function flightStep_(flightOn) {
  if (flightOn !== "1") return null;
  try {
    var nowIso = nowIso_();
    var now = Date.parse(nowIso);
    if (!isFinite(now)) return null;
    var nextAt = Number(cacheGet_("FLIGHT_NEXT"));
    if (isFinite(nextAt) && nextAt > now) return null;
    var legs = flightLegs(readTable_("Stops").filter(function (r) { return cellText_(r.id) !== ""; }).map(stopFromRow), flightZones_());
    var day = dayIn_(nowIso, "Asia/Tokyo");
    var usedKey = "FLIGHT_USED_" + day;
    var p = getProps_(["FLIGHTS_MAP", "FLIGHTS_STATE", "FLIGHT_DAY_CAP", usedKey, "FLIGHT_PAUSE_HND", "FLIGHT_PAUSE_NRT"]);
    var map = flightJson_(p.FLIGHTS_MAP, {});
    var state = flightJson_(p.FLIGHTS_STATE, {});
    var rest = { HND: Number(p.FLIGHT_PAUSE_HND) || 0, NRT: Number(p.FLIGHT_PAUSE_NRT) || 0 };
    var cap = flightCap_(p.FLIGHT_DAY_CAP);
    var used = Number(p[usedKey]) || 0;
    var next = flightNext(legs, map, state, now, rest);
    // Over the day's cap: quiet, schedule only, until the Japan day turns.
    if (next.pick && used >= cap) next = { pick: null, due: Date.parse(day + "T15:00:00Z") };
    if (!next.pick) {
      // Nothing due: no look again before the next thing could be (at most an hour, at least a minute).
      var wait = next.due === null ? 3600000 : Math.max(60000, Math.min(3600000, next.due - now));
      cachePut_("FLIGHT_NEXT", String(now + wait), Math.ceil(wait / 1000) + 60);
      return null;
    }
    var pick = next.pick;
    // Set before the request: a feed that hangs never holds the checks that come in meanwhile.
    cachePut_("FLIGHT_NEXT", String(now + 60000), 120);
    var req = flightRequest(pick.ask, pick.via || pick.leg.no);
    var res = flightFetch_(req);
    var list = res && res.code === 200 ? flightsFromAnswer(pick.ask.ap, res.text) : null;
    var got = withLock_(function () {
      return flightKeep_(pick, list, nowIso, now, usedKey);
    }, FLIGHT_LOCK_MS_);
    cachePut_("FLIGHT_NEXT", String(now + 60000), 120);
    return got && got.ok === true && typeof got.rev === "number" ? got.rev : null;
  } catch (e) {
    if (typeof console !== "undefined" && console.warn) console.warn("flightStep_: skipped");
    return null;
  }
}

// Under the lock: what one request found, kept. list: the read flights, or
// null when the airport did not answer as expected. -> { ok, rev|null }.
function flightKeep_(pick, list, nowIso, now, usedKey) {
  var p = getProps_(["FLIGHTS_MAP", "FLIGHTS_STATE", "FLIGHT_PROBLEMS", usedKey, "FLIGHT_FAILS_" + pick.ask.ap]);
  var map = flightJson_(p.FLIGHTS_MAP, {});
  var state = flightJson_(p.FLIGHTS_STATE, {});
  var problems = flightJson_(p.FLIGHT_PROBLEMS, []);
  var at = flightClock_(nowIso);
  var ap = pick.ask.ap;
  var leg = pick.leg;
  var mk = leg.no + "|" + leg.date;
  var rev = null;
  setProp_(usedKey, String((Number(p[usedKey]) || 0) + 1));
  if (list === null) {
    var fails = (Number(p["FLIGHT_FAILS_" + ap]) || 0) + 1;
    setProp_("FLIGHT_FAILS_" + ap, String(fails));
    if (fails >= FL_FAILS_) {
      setProp_("FLIGHT_PAUSE_" + ap, String(now + FL_REST_MS_));
      setProp_("FLIGHT_FAILS_" + ap, "0");
    }
    problems = flightProblem_(problems, FL_AIRPORT_NAME_[ap] + " did not answer as expected at " + at, nowIso);
    // A failed look is tried again at the leg's next gap; a failed ask of a discovery, at the next look.
    if (pick.kind === "look") {
      var s0 = isObj_(state[leg.key]) ? state[leg.key] : {};
      s0.n = (s0.n || 0) + 1;
      s0.next = now + 5 * 60000;
      state[leg.key] = s0;
      setProp_("FLIGHTS_STATE", JSON.stringify(state));
    }
    setProp_("FLIGHT_PROBLEMS", JSON.stringify(problems));
    return { ok: true, rev: null };
  }
  setProp_("FLIGHT_FAILS_" + ap, "0");
  var no = pick.via || leg.no;
  var m = flightMatch(list, no, pick.ask, leg.time, leg.startMs);
  var page = pick.ask.page > 0 ? pick.ask.page : 0;
  if (pick.kind === "find") {
    var prog = isObj_(map[mk]) && !map[mk].ap ? map[mk] : {};
    var cut = !!prog.cut || list.cut === true;
    // Restarts of this number's asks so far (a cut-off list): carried on every step, at most FL_RESTARTS_MAX_.
    var again = typeof prog.again === "number" ? prog.again : 0;
    if (m.ok) {
      var facts0 = flightFactsFrom(m.flight, pick.ask, nowIso);
      map[mk] = { ap: ap, dir: pick.ask.dir, dom: pick.ask.dom, date: pick.ask.date, expMs: facts0.expMs };
      if (page) map[mk].page = page;
      if (pick.via) map[mk].via = pick.via;
    } else if (m.why === "share" && !pick.via && ap === "NRT") {
      // Booked under a codeshare number: its operating flight is asked for on the same list.
      map[mk] = { i: pick.i, via: m.via, cut: cut, again: again };
    } else if (m.why === "none" && list.more === true && page < FL_PAGES_MAX_) {
      map[mk] = { i: pick.i, page: page + 1, via: pick.via || undefined, cut: cut, again: again };
    } else if ((m.why === "none" || m.why === "time") && pick.i + 1 < flightAsks(leg.date, leg.abroad).length) {
      // Not on this list, or only another day's flight of the same number: the next ask.
      map[mk] = { i: pick.i + 1, cut: cut || list.more === true, again: again };
    } else if ((m.why === "none" || m.why === "time") && (cut || list.more === true) && again < FL_RESTARTS_MAX_) {
      // A list was cut off on the way: not yet a "none"; the asks begin again in an hour, twice at most,
      // so a number no feed lists (a flight that never touches Haneda or Narita) can't use up the day's cap.
      map[mk] = { i: 0, wait: now + 3600000, again: again + 1 };
    } else {
      map[mk] = "none";
      problems = flightProblem_(problems, "No single match for one flight on " + flightDayName_(leg.date), nowIso);
      setProp_("FLIGHT_PROBLEMS", JSON.stringify(problems));
    }
    setProp_("FLIGHTS_MAP", JSON.stringify(map));
    if (!m.ok) return { ok: true, rev: null };
  }
  var st = isObj_(state[leg.key]) ? state[leg.key] : {};
  st.n = (st.n || 0) + 1;
  if (!m.ok && m.why === "none" && (list.more === true || list.cut === true)) {
    // Not on a list that was cut off: the facts stay as they were, asked again soon.
    st.next = now + 10 * 60000;
    state[leg.key] = st;
    setProp_("FLIGHTS_STATE", JSON.stringify(state));
    return { ok: true, rev: null };
  }
  if (!m.ok) {
    // Found before, gone or doubled now: nothing new shown, the old facts dropped.
    var had = !!st.f;
    st.f = null;
    st.next = now + 10 * 60000;
    state[leg.key] = st;
    problems = flightProblem_(problems, "No single match for one flight on " + flightDayName_(leg.date), nowIso);
    setProp_("FLIGHT_PROBLEMS", JSON.stringify(problems));
    setProp_("FLIGHTS_STATE", JSON.stringify(state));
    if (had) rev = bumpRev_();
    return { ok: true, rev: rev };
  }
  var f = flightFactsFrom(m.flight, pick.ask, nowIso);
  if (f.unknown) {
    problems = flightProblem_(problems, "Unknown status word from " + FL_AIRPORT_NAME_[ap], nowIso);
    setProp_("FLIGHT_PROBLEMS", JSON.stringify(problems));
  }
  var changed = flightFactsChanged(st.f, f);
  st.f = f;
  st.fin = FL_FINAL_.indexOf(f.status) !== -1;
  st.next = now + flightGapMs(now, f.expMs);
  state[leg.key] = st;
  setProp_("FLIGHTS_STATE", JSON.stringify(state));
  if (changed) rev = bumpRev_();
  return { ok: true, rev: rev };
}

// What load_ sends the phones: [{ stopId, no, dir, status, sched, time,
// actual, late, terminal, gate, asOf }] for the legs with facts, from
// FLIGHTS_STATE and FLIGHTS_MAP as load read them. Only stops still on the plan.
function flightsShown_(rawState, rawMap, stops) {
  var state = flightJson_(rawState, {});
  var map = flightJson_(rawMap, {});
  var out = [];
  flightLegs(stops).forEach(function (leg) {
    var st = state[leg.key];
    var found = map[leg.no + "|" + leg.date];
    if (!isObj_(st) || !isObj_(st.f) || !isObj_(found) || !found.ap) return;
    var f = st.f;
    out.push({
      stopId: leg.stopId, no: leg.no, dir: found.dir === "D" ? "dep" : "arr", status: f.status || null,
      sched: f.sched || null, time: f.time || null, actual: f.actual === true, late: typeof f.late === "number" ? f.late : null,
      terminal: f.terminal || null, gate: f.gate || null, asOf: typeof f.asOf === "string" ? f.asOf : null,
    });
  });
  return out;
}

// The Script Properties flightUse_ reads today, for load to read with its own.
function flightUseProps_() {
  return ["FLIGHT_USED_" + dayIn_(nowIso_(), "Asia/Tokyo"), "FLIGHT_DAY_CAP", "FLIGHT_PROBLEMS"];
}

// The owner's line in the trip check: { used, cap, problems: [text] }.
// props: flightUseProps_ as read already in this request; read here when the day turned in between.
function flightUse_(props) {
  var names = flightUseProps_();
  var p = props && Object.prototype.hasOwnProperty.call(props, names[0]) ? props : getProps_(names);
  var cap = flightCap_(p.FLIGHT_DAY_CAP);
  var problems = flightJson_(p.FLIGHT_PROBLEMS, []);
  return {
    used: Number(p[names[0]]) || 0,
    cap: cap,
    problems: (Array.isArray(problems) ? problems : []).map(function (x) { return x && typeof x.text === "string" ? x.text : ""; }).filter(Boolean),
  };
}
