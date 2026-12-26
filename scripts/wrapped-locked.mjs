// The locked files of the optional section on a host of their own (README,
// "Locked files on a host"): the lock commands of scripts/wrapped.mjs, which
// lists them. js/wrappedlock.js has the format.
//
// The host is a public repository, so two things hold here above all:
// - A key is drawn in memory, sent to the backend in the body of a POST and
//   read back from there when it is needed. It is never written to a file, put
//   on a command line or in an address, printed, or left in an error (guarded).
// - Nothing is pushed that this process has not just opened with those keys
//   and found to be the pack's own bytes (scanSite). What is pushed is what
//   was scanned, from memory, not the folder read again.
// It prints versions, counts, sizes and times: never a key, a name of a file,
// or where the host is.

import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { TAG, open } from "../js/wrappedlock.js";
import { PRIVATE_DIR, SITE, withoutKeys } from "./release-lib.mjs";
import { privateWords } from "./scan.mjs";
import { P, Stop, assetId, packVersion, repoFault } from "./wrapped-lib.mjs";
import { chunksOf, drawKeys, sealPack } from "./wrapped-locked-lib.mjs";

const stop = (why) => { throw new Stop(why); };
const mb = (n) => (n / 1e6).toFixed(1) + " MB";
const files = (n) => n + (n === 1 ? " file" : " files");
const digest = (kind, ...parts) => parts.reduce((h, x) => h.update(x), createHash(kind)).digest("hex");
const NAME = /^[0-9a-f]{32}$/;
const PLAIN = ".nojekyll"; // the one file that is not locked, and it is empty
const AUTHOR = ["site", ["site", "users.noreply.github.com"].join("@")];
const MINUTE = 60000;
const EVERY = 15000;

// ---- where the host is ----

// { remote, site, base } from the private settings, or it stops. All that is in
// the remote is replaced, so only one form is taken: the repository on GitHub
// that the address is of, under the app's own account, and never the app's own.
// Nothing may stand before an @ but git's own name: a token there would be put
// on a command line. ctx.localRemote is the tests' stand-in, a folder on this
// Mac; run() gets it from them alone, no setting and no argument can give it.
function hostOf(ctx) {
  const { MAT_LOCKED_REMOTE: remote, MAT_LOCKED_SITE: site } = ctx.env;
  if (!remote || !site) stop("There is no MAT_LOCKED_REMOTE or no MAT_LOCKED_SITE in " + join("~", ".config", "mat", "env") + ".");
  const app = new URL(ctx.appSite || SITE);
  let url = null;
  try {
    url = new URL(site);
  } catch {
    stop("MAT_LOCKED_SITE is not an address.");
  }
  if (url.origin !== app.origin) stop("MAT_LOCKED_SITE is not where the app is: a phone only reads files from the app's own origin.");
  if (url.href !== site || url.username || url.password || !/^\/[a-z0-9][a-z0-9-]{0,38}\/$/.test(url.pathname) || url.search || url.hash) stop("MAT_LOCKED_SITE has to end in the repository's name, in small letters, and a slash.");
  if (url.pathname === app.pathname) stop("MAT_LOCKED_SITE is the app itself.");
  const [, owner, name] = /^(?:git@github\.com:|https:\/\/github\.com\/)([A-Za-z0-9-]+)\/([a-z0-9-]+)\.git$/.exec(remote) || [];
  if (!owner) stop("MAT_LOCKED_REMOTE has to be the address GitHub shows under Code, https://github.com/<owner>/<name>.git or the SSH one, with nothing else in it, a password or a token least of all.");
  if (owner.toLowerCase() !== app.hostname.split(".")[0]) stop("MAT_LOCKED_REMOTE is not under the app's own account.");
  if ("/" + name + "/" !== url.pathname) stop("MAT_LOCKED_REMOTE and MAT_LOCKED_SITE are not the same repository's.");
  return { remote: ctx.localRemote || remote, site, base: url.pathname };
}

// ---- the folder ----

const outOf = (ctx, v, out) => {
  const dir = resolve(out || join(ctx.privateDir || PRIVATE_DIR, "wrapped-locked", v));
  const fault = repoFault(dir);
  return fault ? stop(fault) : dir;
};

function writeOut(out, v, sealed) {
  const site = join(out, "site");
  // Only what this tool made is replaced.
  if (lstatSync(site, { throwIfNoEntry: false }) && !existsSync(join(out, "made.json"))) stop("That folder has a site folder in it that lock did not make. Choose another.");
  rmSync(site, { recursive: true, force: true });
  mkdirSync(site, { recursive: true, mode: 0o700 });
  const list = [...sealed.files].map(([name, buf]) => [name, buf.length, digest("sha256", buf)]).sort((x, y) => (x[0] < y[0] ? -1 : 1));
  // First: a run cut short is one this tool made too, and the scan refuses it.
  writeFileSync(join(out, "made.json"), JSON.stringify({ v, cut: sealed.cut, files: list }) + "\n", { mode: 0o600 });
  for (const [name, buf] of sealed.files) writeFileSync(join(site, name), buf, { mode: 0o600, flag: "wx" });
  writeFileSync(join(site, PLAIN), "", { mode: 0o600, flag: "wx" });
}

// made.json: { v, cut, files: [[name, bytes, sha256]] }, or null.
function readMade(out) {
  try {
    const m = JSON.parse(readFileSync(join(out, "made.json"), "utf8"));
    return Array.isArray(m.files) && m.files.every((f) => Array.isArray(f) && NAME.test(f[0])) ? m : null;
  } catch {
    return null;
  }
}

// ---- the scan ----

// Whether a buffer has one of the needles in it (each of three bytes or more).
// fold: capitals and small letters are the same.
export function finder(needles, fold = false) {
  const as = Uint8Array.from({ length: 256 }, (_, c) => (fold && c >= 65 && c <= 90 ? c + 32 : c));
  const starts = new Map();
  const isStart = new Uint8Array(1 << 24);
  for (const n of needles) {
    const b = Uint8Array.from(n, (c) => as[c]);
    const k = (b[0] << 16) | (b[1] << 8) | b[2];
    isStart[k] = 1;
    starts.set(k, [...(starts.get(k) || []), b]);
  }
  return (buf) => {
    for (let i = 0, k = 0; i < buf.length; i++) {
      k = ((k << 8) | as[buf[i]]) & 0xffffff;
      if (i < 2 || !isStart[k]) continue;
      const at = i - 2;
      if (starts.get(k).some((b) => at + b.length <= buf.length && b.every((c, j) => as[buf[at + j]] === c))) return true;
    }
    return false;
  };
}

// Bits a byte, by how often each value comes.
export function entropy(buf) {
  const n = new Array(256).fill(0);
  for (const c of buf) n[c]++;
  return n.reduce((sum, x) => (x ? sum - (x / buf.length) * Math.log2(x / buf.length) : sum), 0);
}

// What a file that is not locked starts like, or "". Each is long enough that a
// locked one never does by chance.
export function looksLike(buf) {
  const head = buf.toString("latin1", 0, 16);
  if (head.slice(4, 8) === "ftyp") return "a video";
  if (/^\xff\xd8\xff/.test(head)) return "a JPEG";
  if (head.startsWith("\x89PNG")) return "a PNG";
  if (/^(?:wOF[2F]|OTTO|true|ttcf|\0\x01\0\0)/.test(head)) return "a font";
  if (/^[\s\x20-\x7e]+$/.test(head) && /^\s*[[{<]/.test(head)) return "text";
  return "";
}

// A word shorter than this (bytes) turns up in 44 MB of locked bytes by chance.
const WORD = 7;

// All of the rules, or it stops on the first that does not hold and says which:
// never a name, never what is in a file. -> Map name -> Buffer: what was
// scanned, and nothing else is ever pushed. keys: as the backend has them.
export async function scanSite(site, { pack, assets, keys, words }) {
  const no = (rule, why) => stop("The scan, rule " + rule + ": " + why + " Nothing may be put on the host.");
  if (!words) stop("The scan's private list is missing: run npm run private. Nothing may be put on the host.");
  if (!lstatSync(site, { throwIfNoEntry: false })?.isDirectory()) stop("There is no site folder there: run lock first.");
  const entries = readdirSync(site, { withFileTypes: true });
  if (entries.some((e) => !e.isFile())) no(1, "there is something in the folder that is not a plain file (a folder or a link).");
  if (entries.some((e) => e.name.startsWith(".") && e.name !== PLAIN)) no(1, "there is a hidden file in the folder.");
  const got = new Map(entries.map((e) => [e.name, readFileSync(join(site, e.name))]));
  if (!got.has(PLAIN) || got.get(PLAIN).length) no(1, PLAIN + " is not there, or not empty.");
  const locked = [...got].filter(([name]) => name !== PLAIN);
  if (locked.some(([name]) => !NAME.test(name))) no(2, "a file's name is not 32 hex characters.");
  const { chunks } = await chunksOf({ pack, assets, keys });
  const want = new Map(chunks.map((c) => [c.name, c]));
  const extra = locked.filter(([name]) => !want.has(name)).length;
  const missing = chunks.filter((c) => !got.has(c.name)).length;
  if (extra || missing) no(3, extra + " too many and " + missing + " missing, by the pack and the backend's keys.");
  if (chunks.some((c) => got.get(c.name).length !== c.plain.length + TAG)) no(4, "a file is not as long as its part of the pack and its tag.");
  for (const c of chunks) if (!(await opens(c, pack.v, got.get(c.name)))) no(5, "a file does not open to its part of the pack.");
  // The first 64 bytes of each asset; one of fewer than 16 could be there by chance, and rule 5 has it.
  const heads = finder([...assets.values()].filter((b) => b.length >= 16).map((b) => b.subarray(0, 64)));
  const hasWord = finder(words.map((w) => Buffer.from(w)).filter((b) => b.length >= WORD), true);
  for (const [name, buf] of locked) {
    if (heads(buf)) no(6, "a file has the start of one of the pack's own in it.");
    if (looksLike(buf)) no(6, "a file starts like " + looksLike(buf) + ".");
    if (buf.length > 4096 && entropy(buf) < 7.9) no(6, "a file does not look locked.");
    if (hasWord(buf) || hasWord(Buffer.from(name))) no(7, "a word of the private list is in a file or its name.");
  }
  return got;
}

async function opens(c, v, sealed) {
  try {
    return Buffer.from(await open(c.base, v, c.stream, c.n, c.bytes, sealed)).equals(c.plain);
  } catch {
    return false;
  }
}

// ---- the host's repository ----

// git without the owner's hooks. local: without any of his settings either (his
// push needs them: how he signs in). What it says is never repeated: it can
// quote the address.
function git(dir, args, { input, local = true } = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_(?!SSH|ASKPASS)/.test(k)));
  Object.assign(env, { GIT_TERMINAL_PROMPT: "0" }, local && { HOME: dir, XDG_CONFIG_HOME: dir, GIT_CONFIG_NOSYSTEM: "1", TZ: "UTC" });
  const r = spawnSync("git", ["-c", "user.name=" + AUTHOR[0], "-c", "user.email=" + AUTHOR[1], "-c", "core.hooksPath=/dev/null", ...args], { cwd: dir, env, input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) stop("git " + args[0] + (local ? "" : " to the host's repository") + " failed." + (local ? "" : " Look at MAT_LOCKED_REMOTE, the network and your sign-in" + (args[0] === "push" ? ", and whether somebody else has changed main meanwhile" : "") + "."));
  return r.stdout;
}

// The remote's branches and tags: [[ref, commit]].
const refsOf = (dir, remote) => git(dir, ["ls-remote", remote], { local: false }).split("\n").filter(Boolean).map((l) => l.split("\t").reverse()).filter(([ref]) => /^refs\/(?:heads|tags)\//.test(ref));

// What may be there before it is replaced: files of this tool, or what GitHub puts in a new repository.
const REPLACED = /^(?:[0-9a-f]{32}|\.nojekyll|README\.md|LICENSE|\.gitignore)$/;

// One commit with exactly these files and nothing before it becomes all there
// is in the host's repository. got: Map name -> Buffer. -> the names of the
// locked files that were there before.
function putSite({ remote }, got) {
  const dir = mkdtempSync(join(tmpdir(), "locked-"));
  try {
    git(dir, ["init", "-q", "--bare", "--template=", "."]);
    const before = refsOf(dir, remote);
    if (before.some(([ref]) => ref !== "refs/heads/main")) stop("The host's repository has other branches or tags. Take them away first: old files would stay in them. Nothing was pushed.");
    let looked = "";
    let was = [];
    if (before.length) {
      git(dir, ["fetch", "-q", "--depth=1", "--no-tags", remote, "refs/heads/main"], { local: false });
      looked = git(dir, ["rev-parse", "FETCH_HEAD"]).trim();
      was = git(dir, ["ls-tree", "-r", "-z", "--name-only", looked]).split("\0").filter(Boolean);
      if (was.some((name) => !REPLACED.test(name))) stop("The host's repository holds something this tool did not put there, and all of it would be replaced. Is it the right one? Nothing was pushed.");
    }
    mkdirSync(join(dir, "files"), { mode: 0o700 });
    const names = [...got.keys()].sort();
    for (const name of names) writeFileSync(join(dir, "files", name), got.get(name), { mode: 0o600 });
    const ids = git(dir, ["hash-object", "-w", "--no-filters", "--stdin-paths"], { input: names.map((n) => "files/" + n + "\n").join("") }).trim().split("\n");
    const tree = git(dir, ["mktree"], { input: names.map((n, i) => "100644 blob " + ids[i] + "\t" + n + "\n").join("") }).trim();
    const commit = git(dir, ["commit-tree", tree, "-m", "site"]).trim();
    // Rule 8, from what git holds: the message, the author, no parent, and the very bytes that were scanned.
    const who = AUTHOR[0] + " <" + AUTHOR[1] + "> ";
    const said = git(dir, ["cat-file", "commit", commit]).split("\n");
    const right = said.length === 6 && said[0] === "tree " + tree && said[1].startsWith("author " + who) && said[2].startsWith("committer " + who) && said.slice(1, 3).every((l) => / \d+ \+0000$/.test(l)) && said.slice(3).join("\n") === "\nsite\n";
    const holds = git(dir, ["ls-tree", "-r", "-z", "--full-tree", commit]);
    const should = names.map((n) => "100644 blob " + digest("sha1", "blob " + got.get(n).length + "\0", got.get(n)) + "\t" + n + "\0").join("");
    if (!right || holds !== should) stop("The scan, rule 8: the commit is not what was scanned. Nothing was pushed.");
    // Only in place of the very commit looked at above (none: a new repository): git refuses when main has moved since.
    git(dir, ["push", "-q", "--force-with-lease=refs/heads/main:" + looked, remote, commit + ":refs/heads/main"], { local: false });
    // The commit named by its own hash is the one looked at above: it has no parent.
    const after = refsOf(dir, remote);
    if (after.length !== 1 || after[0][0] !== "refs/heads/main" || after[0][1] !== commit) stop("The host's repository does not hold that one commit and nothing else. Look at it, then run this again.");
    return was.filter((name) => NAME.test(name));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---- the host's address ----

async function get(ctx, url, method = "GET") {
  const from = ctx.now();
  try {
    const r = await (ctx.fetch || fetch)(url, { method, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(20000) });
    const body = Buffer.from(await r.arrayBuffer());
    return { status: r.status, body, ms: ctx.now() - from };
  } catch {
    return { status: 0, body: null, ms: 0 };
  }
}

// one(x) for each, six at a time -> those it said no to.
async function left(list, one) {
  const no = [];
  const todo = list.slice();
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (todo.length) {
      const x = todo.shift();
      if (!(await one(x))) no.push(x);
    }
  }));
  return no;
}

// Every file asked for as a phone asks, until all are there and right. chunks:
// what each has to open to; list: made.json's.
async function verifySite(ctx, { site }, v, chunks, list) {
  const until = ctx.now() + 10 * MINUTE;
  const by = new Map(chunks.map((c) => [c.name, c]));
  if (list.length !== by.size || !list.every(([name]) => by.has(name))) stop("made.json is not the list of this pack's files under the backend's keys: run lock again.");
  const times = [];
  const one = async ([name, bytes, sum]) => {
    const r = await get(ctx, site + name);
    if (r.status !== 200) return false;
    if (r.body.length !== bytes || digest("sha256", r.body) !== sum) stop("A file on the host is not the one that was made.");
    if (!(await opens(by.get(name), v, r.body))) stop("A file on the host does not open to its part of the pack.");
    times.push(r.ms);
    return true;
  };
  // A name asked for too early may stay "not there" at the edge for ten minutes: another each time, until one is.
  let next = 0;
  let todo = list;
  for (;;) {
    const probe = todo[next++ % todo.length];
    if (await one(probe)) {
      todo = await left(todo.filter((f) => f !== probe), one);
      if (!todo.length) break;
    }
    if (ctx.now() >= until) stop((todo.length === list.length ? "No file is" : files(todo.length) + (todo.length === 1 ? " is" : " are") + " not") + " on the host after ten minutes. Is Pages turned on for main? Then run this again.");
    await ctx.sleep(EVERY);
  }
  let odd = [site, ...Array.from({ length: 3 }, () => site + randomBytes(16).toString("hex"))];
  while ((odd = await left(odd, async (url) => (await get(ctx, url)).status === 404)).length) {
    if (ctx.now() >= until) stop("The host answers for its folder, or for a name that nobody made, with something else than 404.");
    await ctx.sleep(EVERY);
  }
  times.sort((x, y) => x - y);
  ctx.log("on the host: " + files(list.length) + ", every one whole and locked; median " + times[Math.floor(times.length / 2)] + " ms, slowest " + times[times.length - 1] + " ms");
}

// Until the host has none of these names any more.
async function goneFrom(ctx, { site }, names) {
  const until = ctx.now() + 15 * MINUTE;
  let todo = names;
  while ((todo = await left(todo, async (name) => (await get(ctx, site + name, "HEAD")).status === 404)).length) {
    if (ctx.now() >= until) stop(files(todo.length) + " of " + names.length + " still answered after a quarter of an hour. They are out of the repository: run this again later.");
    await ctx.sleep(2 * EVERY);
  }
  ctx.log("gone from the host: " + files(names.length));
}

// ---- the commands ----

const wordsOf = (ctx) => (ctx.words || privateWords)();
const statusOf = async (ctx) => (await ctx.must(ctx, "wrappedStatus")).data;

async function upNow(ctx, v) {
  const s = await statusOf(ctx);
  if (s.live !== v && s.lock === "on") stop("The lock of the pack that is up is on (" + s.live + "), and this is another one: phones are reading that one's files. Turn it off first.");
  if (s.live !== v) stop("This pack is not the one that is up (" + (s.live || "none") + "): upload, publish and verify it first.");
  return s;
}

// The backend's keys for this pack, in memory only.
async function keysFor(ctx, { base }, pack) {
  const r = await ctx.ask(ctx, "wrappedLockGet", { v: pack.v });
  if (r.error === "not_found") stop("The backend has no lock for this pack: run lock first.");
  if (r.error) stop("wrappedLockGet: " + r.error + ". " + r.message);
  const keys = { a: Buffer.from(String(r.data.a), "base64"), p: Buffer.from(String(r.data.p), "base64") };
  ctx.hide(keys);
  if (keys.a.length !== 32 || keys.p.length !== 32 || r.data.cut !== pack.piece / 4 || JSON.stringify(r.data.hid) !== JSON.stringify(P.wrappedHidden(pack))) stop("The backend's lock is not this pack's: run lock again.");
  if (r.data.base !== base) stop("The backend's lock is for another address than MAT_LOCKED_SITE: run lock again.");
  return keys;
}

async function lock([packDir, outDir], ctx) {
  const { pack, assets } = ctx.readPack(packDir);
  const host = hostOf(ctx);
  const out = outOf(ctx, pack.v, outDir);
  await upNow(ctx, pack.v);
  const keys = drawKeys();
  ctx.hide(keys);
  const sealed = await sealPack({ pack, assets, keys });
  await ctx.must(ctx, "wrappedLockPut", { v: pack.v, a: keys.a.toString("base64"), p: keys.p.toString("base64"), base: host.base, cut: sealed.cut });
  writeOut(out, pack.v, sealed);
  ctx.log("locked " + pack.v + " with new keys; its lock is off");
  await check([packDir, outDir], ctx);
}

// -> what lock-put pushes: the bytes that passed.
async function check([packDir, outDir], ctx) {
  const { pack, assets } = ctx.readPack(packDir);
  const host = hostOf(ctx);
  const out = outOf(ctx, pack.v, outDir);
  const made = readMade(out);
  if (!made || made.v !== pack.v) stop("There are no locked files of this pack there: run lock first.");
  const keys = await keysFor(ctx, host, pack);
  const got = await scanSite(join(out, "site"), { pack, assets, keys, words: wordsOf(ctx) });
  if (made.files.length !== got.size - 1 || !made.files.every(([name, bytes, sum]) => got.get(name)?.length === bytes && digest("sha256", got.get(name)) === sum)) stop("made.json is not the list of these files: run lock again.");
  const sizes = made.files.map((f) => f[1]);
  ctx.log("scan passed: " + files(sizes.length) + ", " + mb(sizes.reduce((n, x) => n + x, 0)) + ", each opens with the backend's keys and is the pack's");
  ctx.log("  " + P.wrappedHidden(pack).length + " of " + assets.size + " assets have the key that look-only links do not get");
  return got;
}

// Only the files of the pack that is up. With its lock on that is still right:
// the scan has just opened them with the very keys that phones are given.
async function put(args, ctx) {
  const { v } = ctx.readPack(args[0]).pack;
  await upNow(ctx, v);
  const got = await check(args, ctx);
  await upNow(ctx, v); // the scan takes a while
  putSite(hostOf(ctx), got);
  ctx.log("put: " + files(got.size - 1) + " in one commit, and nothing else is in the repository");
}

async function verify([packDir, outDir], ctx) {
  const { pack, assets } = ctx.readPack(packDir);
  const host = hostOf(ctx);
  const made = readMade(outOf(ctx, pack.v, outDir));
  if (!made || made.v !== pack.v) stop("There are no locked files of this pack there: run lock first.");
  const keys = await keysFor(ctx, host, pack);
  await verifySite(ctx, host, pack.v, (await chunksOf({ pack, assets, keys })).chunks, made.files);
  return pack.v;
}

// Turns the lock of the pack that is up, then looks: a publish that was under
// way at that moment can have written back how it was.
async function turned(ctx, v, to) {
  await ctx.must(ctx, "wrappedLockTurn", { v, to });
  const s = await statusOf(ctx);
  if (s.live !== v) stop("Another pack came up meanwhile (" + (s.live || "none") + "); its lock is " + s.lock + ". Run this again if it is still wanted.");
  if (s.lock !== to) stop("The lock is " + s.lock + ", not " + to + " as asked: something else wrote it at the same moment, a publish perhaps. Run lock-" + to + " again when that is done.");
}

async function on(args, ctx) {
  const v = await verify(args, ctx);
  await upNow(ctx, v);
  await turned(ctx, v, "on");
  ctx.log("lock on");
}

async function off(args, ctx) {
  const s = await statusOf(ctx);
  if (s.lock !== "on" && s.lock !== "off") return ctx.log("there is no lock for the pack that is up");
  await turned(ctx, s.live, "off");
  ctx.log("lock off: phones read the books again from their next answer");
}

const BY_HAND = " With the backend out of reach the way out is to delete the host's repository by hand (README).";

// Every key in the backend deleted, whatever is up or not. -> of how many packs.
async function allGone(ctx, then) {
  let r;
  try {
    r = await ctx.ask(ctx, "wrappedLockTurn", { all: true, to: "gone" });
  } catch (e) {
    throw e instanceof Stop ? new Stop(e.message + then) : e;
  }
  return r.error ? stop("wrappedLockTurn: " + r.error + ". " + r.message + then) : r.data.packs;
}

// The lists of files made on this Mac: that folder's, else every pack's in the usual place.
function madeLists(ctx, outDir) {
  if (outDir) return [readMade(outOf(ctx, "", outDir)) || stop("There is no made.json in that folder. Nothing was done.")];
  const all = outOf(ctx, "");
  return (existsSync(all) ? readdirSync(all) : []).map((v) => readMade(join(all, v))).filter(Boolean);
}

async function down([outDir], ctx) {
  const host = hostOf(ctx);
  const made = madeLists(ctx, outDir);
  const packs = await allGone(ctx, " Nothing was taken off the host." + BY_HAND);
  ctx.log("every key is deleted in the backend (" + packs + (packs === 1 ? " pack)" : " packs)"));
  const was = putSite(host, new Map([[PLAIN, Buffer.alloc(0)]]));
  ctx.log("the repository is empty but for " + PLAIN);
  const names = [...new Set([...was, ...made.flatMap((m) => m.files.map((f) => f[0]))])];
  if (names.length) await goneFrom(ctx, host, names);
  // A publish or a lock that was under way may have written a key since.
  if (await allGone(ctx, " The host is empty; whether the backend has a key again is not known: run this again." + BY_HAND)) ctx.log("a key had been written again meanwhile: deleted too");
  if ((await statusOf(ctx)).lock !== "none") stop("The backend has a lock again: something else is writing one. Run this again when it is done.");
  ctx.log("the backend has no lock");
  ctx.log("Old commits: GitHub's public activity of the repository shows their ids, and the old files can stay within reach by them for a while. Deleting the repository ends that (github.com, the repository, Settings, at the very end Delete this repository), but not for a fork or a copy that somebody has made. All of it stays locked.");
}

// Random bytes in the shape of a pack: the first video, a card's own and the
// extra one, pictures, and one card a look-only link does not get.
export function madeUpPack() {
  const assets = new Map();
  const keep = (n) => {
    const buf = randomBytes(n);
    const id = assetId(buf);
    assets.set(id, buf);
    return { id, bytes: n };
  };
  const film = (n) => ({ ...keep(n), secs: 9, w: 720, h: 1280 });
  const card = (id, viewer, pics, more = {}) => ({ id, steps: 0, flash: 0, tree: keep(900), pics: pics.map(keep), viewer, who: "", ...more });
  const pack = {
    v: "", label: "Rehearsal", piece: P.WRAPPED_LIMITS.pieceChars, title: { word: "TEST", side: "", name: "", dates: "" },
    poster: { w: 9, h: 16, data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64") },
    video: film(2500000), css: keep(20000), fonts: [],
    cards: [card("c01", true, [120000, 90000]), card("c02", true, [60000], { clip: { ...film(1200000), viewer: false } }), card("c03", false, [150000, 40000])],
    extra: { ...film(900000), viewer: true, name: "Extra" },
  };
  pack.v = packVersion(pack);
  const said = P.validateWrappedPack(pack);
  return said.ok ? { pack, assets } : stop("The made-up pack is not right: " + said.message);
}

async function rehearse(args, ctx) {
  const host = hostOf(ctx);
  const s = await statusOf(ctx);
  if (s.lock === "on") stop("A lock is on: this would replace the files phones are reading. Turn it off first.");
  if (s.lock !== "off" && s.lock !== "none") stop("The live backend knows nothing of locks yet: release first.");
  const { pack, assets } = madeUpPack();
  const keys = drawKeys();
  ctx.hide(keys);
  const out = mkdtempSync(join(tmpdir(), "rehearsal-"));
  try {
    const sealed = await sealPack({ pack, assets, keys });
    writeOut(out, pack.v, sealed);
    ctx.log("sealed: " + files(sealed.files.size) + " of made-up bytes");
    const got = await scanSite(join(out, "site"), { pack, assets, keys, words: wordsOf(ctx) });
    ctx.log("scanned");
    putSite(host, got);
    ctx.log("put on the host, in place of whatever was there");
    const { files: list } = readMade(out);
    await verifySite(ctx, host, pack.v, (await chunksOf({ pack, assets, keys })).chunks, list);
    putSite(host, new Map([[PLAIN, Buffer.alloc(0)]]));
    ctx.log("taken down");
    await goneFrom(ctx, host, list.map((f) => f[0]));
    ctx.log("rehearsal passed");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

// ---- nothing of a key gets out ----

// Every form a key could be written in.
const formsOf = (key) => [encodeURIComponent(key.toString("base64")), key.toString("base64"), key.toString("base64").slice(0, 43), key.toString("base64url"), key.toString("hex")];

// A command whose lines and errors have the owner's key, the lock's keys and
// where the host is blanked. An error that is not the tool's own says its kind.
const guarded = (fn) => async (args, ctx) => {
  const secrets = [ctx.env.MAT_LOCKED_REMOTE, ctx.env.MAT_LOCKED_SITE].filter(Boolean);
  const clean = (text) => secrets.reduce((s, x) => s.split(x).join("(hidden)"), withoutKeys(text, ctx.env));
  try {
    await fn(args, { ...ctx, log: (s) => ctx.log(clean(s)), hide: ({ a, p }) => secrets.push(...formsOf(a), ...formsOf(p)) });
  } catch (e) {
    if (e instanceof Stop) throw new Stop(clean(e.message));
    throw Object.assign(new Error("the tool stopped on an error"), { code: clean((e && (e.code || e.name)) || "unknown") });
  }
};

// ctx beside what run() has: ask, must, readPack (wrapped.mjs); in tests also
// fetch, appSite, localRemote, privateDir and words, stand-ins for the network and this Mac.
export const LOCKED = Object.fromEntries(Object.entries({ lock, "lock-check": check, "lock-put": put, "lock-verify": verify, "lock-on": on, "lock-off": off, "lock-down": down, "lock-rehearse": rehearse }).map(([name, fn]) => [name, guarded(fn)]));
