// Who is calling (security, 2026-11-18). Every request's key is one of:
// - a person's own key (PERSON_KEYS in Script Properties holds only each
//   key's SHA-256, never a key): the backend then knows who is calling and
//   ignores whatever name the phone sends;
// - the release check's read-only key (CHECK_KEY_HASH, CheckKey.js);
// - the old shared trip key (TRIP_KEY), only while it still exists: run
//   retireSharedLink() (Setup.js) once everyone has their own link.
// - a look-only link (VIEWER_KEYS, issue 103): reads the trip only, and
//   never gets a Claude link or the connector (it is not a person).
// And one more kind of caller, the Claude connector (Mcp.js), by the token
// in its address (issue 18), never by a key:
// - a person's own connector token: never stored, worked out on every
//   request from CLAUDE_SEED, the person's name, the stored hash of their own
//   key (PERSON_KEYS) and their turn (CLAUDE_TURNS, checked against
//   CLAUDE_TURNS_FLOOR), so it exists only while
//   they are in the People tab with a personal link, and stops with it. A
//   viewer is never in People or PERSON_KEYS, so no token is ever worked out
//   for one;
// - the old one-token link (CLAUDE_TOKEN), as the owner, only while the
//   trip's first person has a personal link, until retireOldClaudeLink().
// Uses getProp_, getProps_, setProp_, setProps_, sha256Hex_, hmacHex_, claudeSeed_, claudeToken_
// (Env.js; in memory in tests/fake-backend.cjs), keyHolder, personKeysFrom,
// personKeysReadable, personKeysDamaged, claudeTurnsRead, claudeHolder
// (Pure.js), peopleNames_ (Actions.js) and hasLink_, linkableName_
// (Setup.js). Nothing here logs.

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
  var text = JSON.stringify(keys);
  var changed = spendChanged_(personKeysFrom(getProp_(PERSON_KEYS_PROP_)), personKeysFrom(text));
  var seen = seenFrom(getProp_("SEEN"));
  var drop = changed.filter(function (name) { return Object.prototype.hasOwnProperty.call(seen, name); });
  if (drop.length) {
    drop.forEach(function (name) { delete seen[name]; });
    setProp_("SEEN", JSON.stringify(seen));
  }
  setProp_(PERSON_KEYS_PROP_, text);
}

// The names whose hash differs between `old` and `next` (both as
// personKeysFrom reads them); the mark of every hash that changes or goes is
// added to LINK_SPENT first, so a late request can never bring it back (a
// list that can't be read is left alone, and every setter then refuses).
function spendChanged_(old, next) {
  var hashIn = function (all, name) { return Object.prototype.hasOwnProperty.call(all, name) ? all[name].hash : ""; };
  var changed = Object.keys(old).concat(Object.keys(next)).filter(function (name, i, all) {
    return all.indexOf(name) === i && hashIn(old, name) !== hashIn(next, name);
  });
  var gone = changed.map(function (name) { return hashIn(old, name); }).filter(function (hash) { return hash !== ""; });
  var raw = getProp_(LINK_SPENT_PROP_);
  if (gone.length && linkSpentFrom(raw) !== null) setProp_(LINK_SPENT_PROP_, JSON.stringify(linkSpentWith(raw, gone, nowIso_())));
  return changed;
}

// ---- look-only links (issue 103) ----
// VIEWER_KEYS: { "<name>": { hash, at } }, the shape of PERSON_KEYS, hashes
// only (the owner's phone makes the key). A viewer is not a person: never in
// People, SEEN, the roll call or a split.
var VIEWER_KEYS_PROP_ = "VIEWER_KEYS";
var VIEWERS_MAX_ = 4;

// VIEWER_KEYS as personKeysFrom reads it. Never throws: a property that
// can't be read is no viewers at all, so a broken VIEWER_KEYS never keeps a
// friend out (holderOf_ reads it only for a key that matched nobody else).
function viewerKeys_() {
  try {
    return personKeysFrom(getProp_(VIEWER_KEYS_PROP_));
  } catch (e) {
    return {};
  }
}

// Writes VIEWER_KEYS, under the script lock. As setPersonKeys_, a hash taken
// off goes into LINK_SPENT first. SEEN is never touched: a viewer has none.
function setViewerKeys_(keys) {
  var text = JSON.stringify(keys);
  spendChanged_(viewerKeys_(), personKeysFrom(text));
  setProp_(VIEWER_KEYS_PROP_, text);
}

// The holder of a key: { kind: "person", name } | { kind: "check" } |
// { kind: "shared" } | { kind: "viewer", name, mark } (a look-only link,
// issue 103) | null (refused: bad_key). The shared key is read from
// Script Properties on every request, never from the script cache (fix
// round 1), so deleting TRIP_KEY, by hand or by retireSharedLink, takes
// effect on the next request. Throws when PERSON_KEYS can't be read.
// Also throws (2026-12-10) when the key matches nobody and PERSON_KEYS lists
// nobody although links were issued (personKeysLost: SHARED_RETIRED, or no
// TRIP_KEY): a property read back empty must not refuse every friend.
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
  var hash = sha256Hex_(key);
  var holder = keyHolder(key, hash, shared, personKeysFrom(raw), check);
  // A look-only link (issue 103): asked only when nobody else's key matched,
  // so a friend's request costs no extra read; before the damaged-entry
  // throw, so a person's broken entry never keeps a viewer out.
  if (!holder) {
    var viewer = viewerOf(hash, viewerKeys_());
    if (viewer !== null) return { kind: "viewer", name: viewer, mark: hash.slice(0, 12) };
  }
  if (!holder && personKeysDamaged(raw)) throw new Error("PERSON_KEYS has an unusable entry");
  // PERSON_KEYS lists nobody once links were issued (2026-12-10): a read that
  // came back empty, not a refusal; bad_key would clear every friend's phone.
  if (!holder && personKeysLost(raw, shared, getProp_("SHARED_RETIRED"))) throw new Error("PERSON_KEYS reads empty after links were issued");
  // Which link of theirs this is, for what is written about it later (noteSeen_, issue 92).
  if (holder && holder.kind === "person") holder.mark = hash.slice(0, 12);
  return holder;
}

// ---- each person's Claude link (issue 18) ----

var CLAUDE_TURNS_PROP_ = "CLAUDE_TURNS";
// The copy of CLAUDE_TURNS written beside it (fix round 1, review I2): the
// lowest turn each person can have. With it, losing, emptying or mistyping
// CLAUDE_TURNS (or the floor) makes nobody's own link work, instead of
// silently taking someone back to an earlier, replaced, link.
var CLAUDE_FLOOR_PROP_ = "CLAUDE_TURNS_FLOOR";

// CLAUDE_TURNS as { name: n }, read afresh on every call. Throws when it
// can't be trusted (claudeTurnsRead, Pure.js): the connector then answers
// Internal error to every token and claudeLink the plain server sentence, so
// nobody gets in and no phone takes it for a refused key.
function claudeTurns_() {
  // Both in one read (re-review m3): a request that lands while
  // newClaudeLinkForPerson writes them never sees one old and one new.
  var both = getProps_([CLAUDE_TURNS_PROP_, CLAUDE_FLOOR_PROP_]);
  var turns = claudeTurnsRead(both[CLAUDE_TURNS_PROP_], both[CLAUDE_FLOOR_PROP_]);
  if (turns === null) throw new Error("CLAUDE_TURNS is not readable");
  return turns;
}

// Both in one write: never one without the other.
function setClaudeTurns_(turns) {
  var text = JSON.stringify(turns);
  var both = {};
  both[CLAUDE_TURNS_PROP_] = text;
  both[CLAUDE_FLOOR_PROP_] = text;
  setProps_(both);
}

// One person's connector token, from the seed, their name, the stored hash
// of their own key and their turn. Pure given its arguments.
function claudeTokenOf_(seed, name, hash, turn) {
  return hmacHex_(seed, JSON.stringify(["mat-claude-link", 1, name, hash, turn]));
}

// The token of everyone on the trip who has a personal link, as
// [{ name, token }]; [] when there is no seed. Throws when PERSON_KEYS or
// CLAUDE_TURNS can't be read.
function claudeTokens_() {
  var seed = claudeSeed_();
  if (!seed) return [];
  var keys = personKeys_();
  var turns = claudeTurns_();
  var out = [];
  peopleNames_().forEach(function (name) {
    if (!linkableName_(name) || !hasLink_(keys, name)) return;
    out.push({ name: name, token: claudeTokenOf_(seed, name, keys[name].hash, hasLink_(turns, name) ? turns[name] : 0) });
  });
  return out;
}

// The token to hand a person for their Claude link, or null (no seed yet, or
// no personal link). Only ever called for the holder of that person's own key.
function claudeTokenFor_(name) {
  var all = claudeTokens_();
  for (var i = 0; i < all.length; i++) if (all[i].name === name) return all[i].token;
  return null;
}

// Who a connector request is from, by the token in its address: see
// claudeHolder (Pure.js). The old token counts only while the trip's first
// person has a personal link. Throws when PERSON_KEYS or CLAUDE_TURNS can't
// be read.
function claudeHolderOf_(t) {
  if (typeof t !== "string" || t === "") return null;
  var names = peopleNames_();
  var owner = names.length ? names[0] : null;
  var legacy = owner !== null && hasLink_(personKeys_(), owner) ? claudeToken_() : null;
  return claudeHolder(t, claudeTokens_(), legacy, owner);
}
