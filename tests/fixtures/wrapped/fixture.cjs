// The optional section's invented content, for the phone's own tests.
//
// load({ change, after }) -> { pack, assets }: pack.json's cards made into a
//   pack by the tool's own packPage (scripts/wrapped-lib.mjs), assets
//   { id: Buffer }. change(src) alters pack.json's content first (another
//   video, another wording); after(pack, swap, assets) alters what the tool made, for
//   what the tool would refuse: swap(ref, buffer) puts other bytes under a ref
//   of the pack. Whatever is changed, the pack has another v.
// withClip({ pad, viewer }) -> a change for load: the second card gets a video
//   of its own (clip.mp4), a slot round its picture, Play, Done and a time line.
//   pad: about so many bytes longer, for several pieces. viewer: look-only
//   links get it too. name: what it is called; still: a file here that is its
//   still (videoName in src names the main one). long: one of 15.8 s, not 3.2, for what has to happen while it plays. Without it no card has one, as in a pack made before there were any.
// withExtra({ pad, viewer, name, still, long }) -> a change for load: the whole video more a pack may have, on no card.
// desk(backend, fixture, { to }) -> puts that pack (null: none yet) up on
//   a helpers' backend through the real actions (backend/Wrapped.js), and:
//   to          "off" | "owner" | "all": the switch, may be set at any time.
//   live        the fixture that is up.
//   publish(f)  puts another one up.
//   gate        null, or async ({ action, args, n }) -> undefined to answer as
//               usual, "network" to fail as with no signal, or a refusal's code.
//   plain       true: as a backend from before an answer held several pieces, or the list the first of the video:
//               one piece a request, so that which is held is easy to say.
//   answered    null, or (action, data) -> data: changes an answer on its way.
//   lock({ base, on }) locks the pack that is up (js/wrappedlock.js), as the owner's tool would, and turns that on ->
//               { keys, base, files }: what its host then gives (a Map name -> Buffer). turn(to): "on", "off" or "gone".
//   log, asked(action?)  the requests that came from phones, refused ones too.
//   The backend must have the books: a seed with `wrapped: {}`. Every request
//   finds a new minute's budget; the budget has its own tests.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { ownKey } = require("../../e2e/helpers.cjs");
const { packPage, packVersion, piecesOf } = require("../../../scripts/wrapped-lib.mjs");
const { drawKeys, sealPack } = require("../../../scripts/wrapped-locked-lib.mjs");

const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 32);
const read = (file) => fs.readFileSync(path.join(__dirname, file));

// A card of pack.json as the tool's walk hands over a page's element: { t, a: every attribute, k }.
function element(node, root) {
  if (typeof node === "string") return node;
  const a = {};
  if (node.c) a.class = node.c;
  if (node.s) a.style = Object.entries(node.s).map(([k, v]) => k + ":" + v).join(";");
  if (node.pic) Object.assign(a, { src: "p/" + node.pic + ".jpg", alt: node.alt });
  for (const [k, v] of Object.entries(node.a || {})) a["data-" + k] = v;
  if (root && root.who) a["data-who"] = root.who;
  return { t: root ? "section" : node.t, a, k: (node.k || []).map((x) => element(x)) };
}

// The video made longer by empty boxes, one before each part of it but the first and one at the end (its name
// tail): it plays the same, and its pictures are spread over all its pieces. Anything else gets the one at the end.
function longer(bytes, pad, tail) {
  const parts = [];
  for (let at = 0, from = 0; bytes.toString("latin1", 4, 8) === "ftyp" && at < bytes.length; at += bytes.readUInt32BE(at)) {
    if (bytes.toString("latin1", at + 4, at + 8) !== "moof") continue;
    parts.push(bytes.subarray(from, at));
    from = at;
  }
  parts.push(bytes.subarray(parts.reduce((n, b) => n + b.length, 0)));
  const [first, second, ...rest] = parts;
  const empty = (name) => {
    const box = Buffer.concat([Buffer.alloc(4), Buffer.from("free" + name), Buffer.alloc(Math.floor(pad / (rest.length + 1)))]);
    box.writeUInt32BE(box.length);
    return box;
  };
  return Buffer.concat([first, ...(second ? [second] : []), ...rest.flatMap((b) => [empty(""), b]), empty(tail)]);
}

function withClip({ pad = 0, viewer = false, tail = "", name, still, long = false } = {}) {
  return (src) => {
    const card = src.cards[1];
    card.clip = { file: long ? "long.mp4" : "clip.mp4", secs: long ? 15.8 : 3.2, w: 180, h: 320, pad, tail, viewer, name, still };
    card.tree.k[0].c += " wv-slot";
    card.tree.k.splice(1, 0,
      { t: "p", c: "wv-time", k: ["0:03, with sound"] },
      { t: "div", c: "row", k: [{ t: "button", a: { act: "clip" }, k: ["Play"] }, { t: "button", a: { act: "clip-stop" }, k: ["Done"] }] });
    src.css.push(".wv-slot{position:relative}", ".folder[data-clip=playing] .wv-slot{height:42cqh;width:100%}");
  };
}

function withExtra({ pad = 0, viewer = true, name = "First try", still = "grey.jpg", long = false } = {}) {
  return (src) => {
    src.extra = { file: long ? "long.mp4" : "clip.mp4", secs: long ? 15.8 : 3.2, w: 180, h: 320, pad, tail: "xtra", viewer, name, still };
  };
}

function load({ change = null, after = null } = {}) {
  const src = JSON.parse(read("pack.json").toString("utf8"));
  if (change) change(src);
  const { file, pad, tail = "", ...video } = src.video;
  const { file: still, ...poster } = src.poster;
  const { pack, assets: made } = packPage({
    piece: src.piece,
    css: src.css.join("\n"),
    cards: src.cards.map((c) => element(c.tree, c)),
    sidecar: { label: src.label, title: src.title, videoName: src.videoName, videoStill: src.videoStill && { at: 0, focus: src.videoStill.focus }, cover: src.cover, extra: src.extra && { file: src.extra.file, name: src.extra.name, viewer: src.extra.viewer, ...(src.extra.still && { still: { at: 0, focus: "50% 20%" } }) }, people: Object.fromEntries(src.cards.filter((c) => c.who).map((c) => [c.who, c.who])), cards: Object.fromEntries(src.cards.map((c) => [c.id, { viewer: c.viewer, ...(c.clip && { clip: c.clip.file, clipViewer: c.clip.viewer, clipName: c.clip.name, clipPosterAt: c.clip.still && 0 }) }])) },
    readPicture: (name) => read(name + ".jpg"),
    readFont: (from) => fs.readFileSync(require.resolve(from)),
    video: { bytes: longer(read(file), pad, tail), ...video },
    poster: { ...poster, bytes: read(still) },
    videoStill: src.videoStill && { ...poster, bytes: read(src.videoStill.file) },
    extra: src.extra && { bytes: longer(read(src.extra.file), src.extra.pad, src.extra.tail), secs: src.extra.secs, w: src.extra.w, h: src.extra.h, still: src.extra.still && { ...poster, bytes: read(src.extra.still) } },
    clips: Object.fromEntries(src.cards.filter((c) => c.clip).map(({ id, clip: { file: own, pad: more, tail: end, secs, w, h, still: own1 } }) => [id, { bytes: longer(read(own), more, end), secs, w, h, ...(own1 && { poster: { ...poster, bytes: read(own1) } }) }])),
  });
  const assets = Object.fromEntries(made);
  if (after) {
    after(pack, (ref, bytes) => {
      Object.assign(ref, { id: sha(bytes), bytes: bytes.length });
      assets[ref.id] = bytes;
    }, assets);
    pack.v = packVersion(pack);
  }
  return { pack, assets, unchecked: !!after };
}

function desk(backend, fixture, { to = "all" } = {}) {
  const { fake } = backend;
  const { handle } = backend;
  const newMinute = () => Object.keys(fake.cache).filter((k) => k.startsWith("wrap_m_")).forEach((k) => delete fake.cache[k]);
  const owner = async (action, args) => {
    newMinute();
    const env = await fake({ key: ownKey(backend, "Mika"), action, args });
    if (!env.ok) throw new Error("desk: " + action + ": " + env.message);
    return env.data;
  };
  const putUp = async ({ pack, assets, unchecked }) => {
    const ids = Object.keys(assets);
    const { have } = await owner("wrappedHave", { ids, piece: pack.piece });
    for (const id of ids.filter((x) => !have.includes(x))) for (const piece of piecesOf(id, assets[id], pack.piece)) await owner("wrappedPut", piece);
    // What the tool and the backend would both refuse, up all the same: the phone has its own checks.
    const { wrappedTreeFault, wrappedCssFault } = fake.world;
    if (unchecked) Object.assign(fake.world, { wrappedTreeFault: () => "", wrappedCssFault: () => "" });
    try {
      await owner("wrappedPublish", { pack });
    } finally {
      Object.assign(fake.world, { wrappedTreeFault, wrappedCssFault });
    }
  };
  let ready = Promise.resolve();
  const w = {
    live: null, gate: null, plain: false, answered: null, log: [],
    get to() { return fake.props.WRAPPED; },
    set to(v) { fake.props.WRAPPED = v; },
    publish(next) {
      w.live = next;
      ready = ready.then(() => putUp(next));
      return ready;
    },
    async lock({ base = "/paper-boat/", on = true } = {}) {
      await ready;
      const { pack, assets } = w.live;
      const keys = drawKeys();
      const { cut, files } = await sealPack({ pack, assets, keys });
      await owner("wrappedLockPut", { v: pack.v, a: keys.a.toString("base64"), p: keys.p.toString("base64"), base, cut });
      if (on) await w.turn("on");
      return { keys, base, files };
    },
    turn: (to) => owner("wrappedLockTurn", { v: w.live.pack.v, to }),
    asked: (action) => w.log.filter((r) => !action || r.action === action).length,
  };
  backend.handle = async (body) => {
    await ready;
    if (body.action !== "wrapped" && body.action !== "wrappedPieces") return handle(body);
    const args = JSON.parse(JSON.stringify(body.args || {}));
    w.log.push({ action: body.action, args });
    const said = w.gate ? await w.gate({ action: body.action, args, n: w.log.length }) : undefined;
    if (said === "network") throw new Error("network");
    if (said) return { ok: false, error: said, message: "test" };
    await ready;
    newMinute();
    const env = await handle(w.plain ? { ...body, args: { ...args, lead: undefined } } : body);
    if (w.plain && env.ok) for (const k of ["most", "books"]) delete env.data[k];
    return env.ok && w.answered ? { ...env, data: w.answered(body.action, JSON.parse(JSON.stringify(env.data))) || env.data } : env;
  };
  w.to = to;
  if (fixture) w.publish(fixture);
  return w;
}

module.exports = { load, withClip, withExtra, desk, sha };
