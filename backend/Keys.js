// Who is calling (security, 2026-11-18). Every request's key is one of:
// - a person's own key (PERSON_KEYS in Script Properties holds only each
//   key's SHA-256, never a key): the backend then knows who is calling and
//   ignores whatever name the phone sends;
// - the release check's read-only key (CHECK_KEY_HASH, CheckKey.js);
// - the old shared trip key (TRIP_KEY), only while it still exists: run
//   retireSharedLink() (Setup.js) once everyone has their own link.
// Uses getProp_, setProp_, sha256Hex_ (Env.js; in memory in
// tests/fake-backend.cjs) and keyHolder, personKeysFrom, personKeysReadable,
// personKeysDamaged (Pure.js).

var PERSON_KEYS_PROP_ = "PERSON_KEYS";
var LINK_SPENT_PROP_ = "LINK_SPENT";

// PERSON_KEYS as { name: { hash, at } }, read afresh on every call (never
// cached), so a cancelled or replaced link stops working on the next request.
// Throws when the property is there but is not a JSON object (fix round 1):
// the request then answers the plain server sentence, so nobody gets in and
// no phone takes it for a refused key (which would clear it).
function personKeys_() {
  var raw = getProp_(PERSON_KEYS_PROP_);
  if (!personKeysReadable(raw)) throw new Error("PERSON_KEYS is not readable");
  return personKeysFrom(raw);
}

// Writes PERSON_KEYS: every change of a link, from the script editor or the
// owner's phone, goes through here, under the script lock. Before the write
// (issue 92), for each name whose link changes or goes:
// - the mark of the hash taken off is kept in LINK_SPENT, so that a request
//   that arrives late can never bring that link back (setLink_). A list that
//   can't be read is left alone (and setLink_ then refuses every change);
// - the person's SEEN goes, so "opened" means opened on the link they have.
function setPersonKeys_(keys) {
  var now = nowIso_();
  var text = JSON.stringify(keys);
  var old = personKeysFrom(getProp_(PERSON_KEYS_PROP_));
  var next = personKeysFrom(text);
  var hashIn = function (all, name) { return Object.prototype.hasOwnProperty.call(all, name) ? all[name].hash : ""; };
  var changed = Object.keys(old).concat(Object.keys(next)).filter(function (name, i, all) {
    return all.indexOf(name) === i && hashIn(old, name) !== hashIn(next, name);
  });
  var gone = changed.map(function (name) { return hashIn(old, name); }).filter(function (hash) { return hash !== ""; });
  var raw = getProp_(LINK_SPENT_PROP_);
  if (gone.length && linkSpentFrom(raw) !== null) setProp_(LINK_SPENT_PROP_, JSON.stringify(linkSpentWith(raw, gone, now)));
  var seen = seenFrom(getProp_("SEEN"));
  var drop = changed.filter(function (name) { return Object.prototype.hasOwnProperty.call(seen, name); });
  if (drop.length) {
    drop.forEach(function (name) { delete seen[name]; });
    setProp_("SEEN", JSON.stringify(seen));
  }
  setProp_(PERSON_KEYS_PROP_, text);
}

// The holder of a key: { kind: "person", name } | { kind: "check" } |
// { kind: "shared" } | null (refused: bad_key). The shared key is read from
// Script Properties on every request, never from the script cache (fix
// round 1), so deleting TRIP_KEY, by hand or by retireSharedLink, takes
// effect on the next request. Throws when PERSON_KEYS can't be read.
// Also throws (wave C1) when the key matches nobody while one entry of
// PERSON_KEYS is unusable (personKeysDamaged): it may be that person's own
// key, and bad_key would clear their phone. Mending the entry
// (newLinkForPersonN or issueLinks) makes a wrong key bad_key again.
function holderOf_(key) {
  if (typeof key !== "string" || key === "") return null;
  var check = typeof CHECK_KEY_HASH === "string" ? CHECK_KEY_HASH : "";
  var shared = getProp_("TRIP_KEY");
  var raw = getProp_(PERSON_KEYS_PROP_);
  if (!personKeysReadable(raw)) throw new Error("PERSON_KEYS is not readable");
  var holder = keyHolder(key, sha256Hex_(key), shared, personKeysFrom(raw), check);
  if (!holder && personKeysDamaged(raw)) throw new Error("PERSON_KEYS has an unusable entry");
  // Which link of theirs this is, for what is written about it later (noteSeen_, issue 92).
  if (holder && holder.kind === "person") holder.mark = sha256Hex_(key).slice(0, 12);
  return holder;
}
