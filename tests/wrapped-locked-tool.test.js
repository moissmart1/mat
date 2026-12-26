/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The lock commands (scripts/wrapped-locked.mjs), each as the owner runs it:
// the real backend in memory, a bare repository in a temporary folder as the
// host's, and a server on this Mac that gives what its main holds, as Pages
// does. Made-up content only; the clock moves only by the tool's own waits.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { baseKeys, chunkName, layout, open } from "../js/wrappedlock.js";
import { run, writePack } from "../scripts/wrapped.mjs";
import { entropy, finder, looksLike, madeUpPack } from "../scripts/wrapped-locked.mjs";

const require = createRequire(import.meta.url);
const P = require("../backend/Pure.js");
const { createFakeBackend } = require("./fake-backend.cjs");
const PLAN = require("./fixtures/plan.json");
const { load, withClip } = require("./fixtures/wrapped/fixture.cjs");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = (name) => mkdtempSync(join(tmpdir(), name + "-"));

// Every key any of it uses, as the browser's own code is handed it.
const seenKeys = new Map();
const { subtle } = globalThis.crypto;
const importKey = subtle.importKey;
subtle.importKey = function (form, raw, ...rest) {
  if (form === "raw") seenKeys.set(Buffer.from(raw).toString("hex"), Buffer.from(raw));
  return importKey.call(this, form, raw, ...rest);
};
const forms = () => [...seenKeys.values()].flatMap((k) => [k.toString("base64").slice(0, 43), k.toString("base64url"), k.toString("hex"), encodeURIComponent(k.toString("base64"))]);
function filesUnder(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)) : e.isFile() ? [join(dir, e.name)] : []));
}

const made = load({ change: withClip({ pad: 600000 }) });

async function desk(t, { seed = {} } = {}) {
  const dir = tmp("lock-tool");
  const remote = join(dir, "made-up.git");
  const git = (...args) => execFileSync("git", ["--git-dir", remote, ...args], { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1e8 });
  execFileSync("git", ["init", "-q", "--bare", remote]);
  const w = { dir, remote, git, lines: [], printed: [], asked: [], sent: [], page: null, lose: () => false };
  // What main holds, read once for each commit.
  let up = { commit: "", files: new Map() };
  const blob = (name) => {
    const commit = readFileSync(join(remote, "refs", "heads", "main"), "utf8").trim();
    if (up.commit !== commit) up = { commit, files: new Map(git("ls-tree", "-r", "--name-only", commit).toString().trim().split("\n").map((n) => [n, git("cat-file", "blob", commit + ":" + n)])) };
    return up.files.get(name);
  };
  const server = createServer((req, res) => {
    const name = req.url.replace(/^\/made-up\//, "");
    let said = { status: 404, body: Buffer.from("not found") };
    try {
      if (req.url.startsWith("/made-up/") && blob(name)) said = { status: 200, body: blob(name) };
    } catch {
      // nothing was ever pushed
    }
    if (w.page) said = w.page(name, said, req) || said;
    res.writeHead(said.status);
    res.end(req.method === "HEAD" ? undefined : said.body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }); });
  const origin = "http://127.0.0.1:" + server.address().port;
  const fake = createFakeBackend({ ...structuredClone(PLAN), wrapped: { switch: "owner", pack: made.pack, assets: made.assets, ...seed } });
  fake.ms = 1e12;
  fake.world.clockMs_ = () => fake.ms;
  w.fake = fake;
  w.pack = join(dir, "pack");
  writePack(w.pack, { pack: made.pack, assets: new Map(Object.entries(made.assets)) });
  w.private = join(dir, "private");
  mkdirSync(w.private);
  w.out = join(w.private, "wrapped-locked", made.pack.v);
  w.site = join(w.out, "site");
  w.env = { MAT_OWNER_KEY: fake.personKey("Mika"), MAT_LOCKED_REMOTE: remote, MAT_LOCKED_SITE: origin + "/made-up/" };
  w.ctx = {
    log: (s) => { w.lines.push(s); w.printed.push(s); }, env: w.env, apiUrl: "https://example.test/exec", now: () => fake.ms, sleep: async (ms) => { fake.ms += ms; },
    appSite: origin + "/mat/", privateDir: w.private, words: () => ["paper cranes on the ferry"],
    call: async (url, key, action, args = {}) => {
      w.asked.push(action);
      w.sent.push({ action, args });
      if (w.lose(action)) throw new Error("fetch failed " + JSON.stringify(args));
      return JSON.parse(JSON.stringify(await fake({ key, action, args: JSON.parse(JSON.stringify(args)) })));
    },
  };
  w.run = async (...argv) => {
    w.lines.length = 0;
    w.asked.length = 0;
    try {
      await run(argv, w.ctx);
    } catch (e) {
      w.printed.push(String(e && e.stack), String(e && e.code), String(e && e.message));
      throw e;
    }
    return w.lines.join("\n");
  };
  w.lockOf = () => JSON.parse(fake.props.WRAPPED_LOCKS || "{}")[made.pack.v];
  w.main = () => { try { return git("rev-parse", "main").toString().trim(); } catch { return ""; } };
  w.names = () => git("ls-tree", "-r", "--name-only", "main").toString().trim().split("\n");
  // After every test: no key in any line, any error, any file kept, or left behind by git.
  w.clean = () => {
    assert.ok(seenKeys.size >= 2);
    const all = forms();
    for (const text of [...w.printed, fake.consoleLines.join("\n")]) for (const f of [...all, w.env.MAT_OWNER_KEY, remote, w.env.MAT_LOCKED_SITE]) assert.equal(text.includes(f), false, "printed");
    const raw = [...seenKeys.values()];
    for (const file of filesUnder(dir)) {
      const bytes = readFileSync(file);
      for (const f of [...all, ...raw]) assert.equal(bytes.includes(f), false, "in a file");
    }
  };
  return w;
}
const refused = (w, argv, words) => assert.rejects(w.run(...argv), words, argv.join(" "));

test("lock: new keys in the backend, its lock off; files that open to the pack; again: other keys, other names", async (t) => {
  const w = await desk(t);
  const said = await w.run("lock", w.pack);
  assert.match(said, new RegExp("locked " + made.pack.v + ".*off\\nscan passed: \\d+ files", "s"));
  const one = w.lockOf();
  assert.deepEqual([one.on, one.base, one.cut], [false, "/made-up/", made.pack.piece / 4]);
  const names = readdirSync(w.site).filter((n) => n !== ".nojekyll");
  assert.equal(readFileSync(join(w.site, ".nojekyll")).length, 0);
  assert.equal(statSync(w.site).mode & 0o777, 0o700);
  for (const n of [...names, ".nojekyll"]) assert.equal(statSync(join(w.site, n)).mode & 0o777, 0o600);
  const list = JSON.parse(readFileSync(join(w.out, "made.json"), "utf8"));
  assert.deepEqual([Object.keys(list), list.v, list.files.map((f) => f[0])], [["v", "cut", "files"], made.pack.v, names.sort()]);
  assert.deepEqual(readdirSync(w.out).sort(), ["made.json", "site"], "the list beside the folder, not in it");
  // A phone with what the backend holds opens them.
  const bases = await baseKeys({ a: Buffer.from(one.a, "base64"), p: Buffer.from(one.p, "base64") });
  const { streams, at } = layout(P.wrappedFor(made.pack, "owner", "Mika", null), one.hid, one.cut);
  assert.equal([...streams.values()].reduce((n, s) => n + s.chunks, 0), names.length);
  const { stream, from, bytes } = at.get(made.pack.css.id);
  const parts = [];
  for (let n = 0; n < streams.get(stream).chunks; n++) parts.push(Buffer.from(await open(bases.a, made.pack.v, stream, n, streams.get(stream).bytes, readFileSync(join(w.site, await chunkName(bases.a, made.pack.v, stream, n))))));
  assert.ok(Buffer.concat(parts).subarray(from, from + bytes).equals(made.assets[made.pack.css.id]));
  await w.run("lock", w.pack);
  const two = w.lockOf();
  assert.ok(![one.a, one.p].includes(two.a) && ![one.a, one.p].includes(two.p));
  assert.equal(readdirSync(w.site).some((n) => names.includes(n)), false, "none of the first is left");
  assert.equal(w.main(), "", "nothing is put anywhere by it");
  w.clean();
});

test("lock stops before it writes: the backend refuses, another pack is up, a folder in the repository or not its own", async (t) => {
  const w = await desk(t, { seed: { lock: { a: randomBytes(32).toString("base64"), p: randomBytes(32).toString("base64"), base: "/made-up/", on: true } } });
  const kept = w.fake.props.WRAPPED_LOCKS;
  await refused(w, ["lock", w.pack], /lock is on\. Turn it off first/);
  assert.equal(existsSync(w.out), false);
  assert.equal(w.fake.props.WRAPPED_LOCKS, kept);
  await w.run("lock-off");
  for (const argv of [["lock", w.pack, join(ROOT, "out")], ["lock-check", w.pack, join(ROOT, "out")], ["lock-put", w.pack, join(ROOT, "out")], ["lock-verify", w.pack, join(ROOT, "out")], ["lock-on", w.pack, join(ROOT, "out")], ["lock-down", join(ROOT, "out")]]) await refused(w, argv, /inside the repository/);
  assert.equal(existsSync(join(ROOT, "out")), false);
  const mine = join(w.dir, "mine");
  mkdirSync(join(mine, "site"), { recursive: true });
  writeFileSync(join(mine, "site", "thesis.txt"), "mine");
  await refused(w, ["lock", w.pack, mine], /did not make/);
  assert.equal(readFileSync(join(mine, "site", "thesis.txt"), "utf8"), "mine");
  const live = JSON.parse(w.fake.props.WRAPPED_LIVE);
  w.fake.props.WRAPPED_LIVE = JSON.stringify({ ...live, v: "0".repeat(12) });
  await refused(w, ["lock", w.pack], /not the one that is up/);
  assert.equal(existsSync(w.out), false);
  w.clean();
});

test("the private settings: both there, the app's own origin, one repository, never the app's", async (t) => {
  const w = await desk(t);
  const { MAT_LOCKED_REMOTE: remote, MAT_LOCKED_SITE: site } = w.env;
  const app = new URL(w.ctx.appSite);
  for (const [over, words] of [
    [{ MAT_LOCKED_REMOTE: "" }, /no MAT_LOCKED_REMOTE/], [{ MAT_LOCKED_SITE: undefined }, /no MAT_LOCKED_SITE/], [{ MAT_LOCKED_SITE: "made-up" }, /not an address/],
    [{ MAT_LOCKED_SITE: "https://example.test/made-up/" }, /not where the app is/], [{ MAT_LOCKED_SITE: site.slice(0, -1) }, /slash/], [{ MAT_LOCKED_SITE: site + "?x=1" }, /slash/], [{ MAT_LOCKED_SITE: app.origin + "/" }, /slash/],
    [{ MAT_LOCKED_SITE: site.replace("//", "//me:secretsecret@") }, /slash/], [{ MAT_LOCKED_SITE: w.ctx.appSite, MAT_LOCKED_REMOTE: join(w.dir, "mat.git") }, /the app itself/],
    [{ MAT_LOCKED_REMOTE: join(w.dir, "other.git") }, /not the same/], [{ MAT_LOCKED_REMOTE: "https://me:secretsecret@example.test/made-up.git" }, /password/], [{ MAT_LOCKED_REMOTE: "--upload-pack=x/made-up" }, /plain address/],
  ]) {
    Object.assign(w.env, { MAT_LOCKED_REMOTE: remote, MAT_LOCKED_SITE: site }, over);
    for (const argv of [["lock", w.pack], ["lock-put", w.pack], ["lock-down"], ["lock-rehearse"]]) await assert.rejects(w.run(...argv), (e) => words.test(e.message) && !/secretsecret/.test(e.message), JSON.stringify(over));
    assert.equal(w.asked.length, 0, "the backend is not asked for anything");
  }
});

test("the scan refuses, each by its rule, and lock-put pushes nothing then", async (t) => {
  const w = await desk(t);
  await refused(w, ["lock-check", w.pack], /run lock first/);
  await w.run("lock", w.pack);
  const good = readdirSync(w.site).filter((n) => n !== ".nojekyll");
  const big = good.find((n) => statSync(join(w.site, n)).size > 5000);
  const at = (n) => join(w.site, n);
  const aside = join(w.dir, "aside");
  const cases = [
    ["a plain file", 2, () => writeFileSync(at("notes"), "folded on the ferry"), () => rmSync(at("notes"))],
    ["a name with an extension", 2, () => writeFileSync(at("a".repeat(32) + ".mp4"), randomBytes(99)), () => rmSync(at("a".repeat(32) + ".mp4"))],
    ["a private word as a name", 2, () => writeFileSync(at("paper cranes on the ferry"), randomBytes(99)), () => rmSync(at("paper cranes on the ferry"))],
    ["a folder", 1, () => mkdirSync(at("b".repeat(32))), () => rmSync(at("b".repeat(32)), { recursive: true })],
    ["a link", 1, () => { renameSync(at(big), aside); symlinkSync(aside, at(big)); }, () => { rmSync(at(big)); renameSync(aside, at(big)); }],
    ["a hidden file", 1, () => writeFileSync(at(".DS_Store"), "x"), () => rmSync(at(".DS_Store"))],
    ["no .nojekyll", 1, () => rmSync(at(".nojekyll")), () => writeFileSync(at(".nojekyll"), "")],
    ["something in .nojekyll", 1, () => writeFileSync(at(".nojekyll"), "folded"), () => writeFileSync(at(".nojekyll"), "")],
    ["zeros of the right size", 5, () => writeFileSync(at(big), Buffer.alloc(statSync(at(big)).size))],
    ["one bit changed", 5, () => { const b = readFileSync(at(big)); b[100] ^= 1; writeFileSync(at(big), b); }],
    ["the bytes as they were", 5, () => writeFileSync(at(big), Buffer.concat([Object.values(made.assets).find((b) => b.length > 300000), Buffer.alloc(3e6)]).subarray(0, statSync(at(big)).size))],
    ["cut short", 4, () => writeFileSync(at(big), readFileSync(at(big)).subarray(0, -1))],
    ["one more, with a name that looks right", 3, () => writeFileSync(at("c".repeat(32)), randomBytes(5000)), () => rmSync(at("c".repeat(32)))],
    ["one missing", 3, () => rmSync(at(big))],
  ];
  const was = readFileSync(at(big));
  for (const [name, rule, spoil, mend = () => writeFileSync(at(big), was)] of cases) {
    spoil();
    for (const command of ["lock-check", "lock-put"]) {
      await assert.rejects(w.run(command, w.pack), (e) => e.message.startsWith("The scan, rule " + rule + ": ") && !/ferry|crane|DS_Store|[0-9a-f]{32}/.test(e.message), name + ", " + command);
    }
    mend();
  }
  assert.equal(w.main(), "", "nothing was pushed by any of it");
  assert.match(await w.run("lock-check", w.pack), /scan passed/, "and mended it passes");
  // The keys another lock drew since: none of these files are of it.
  const other = join(w.dir, "other");
  await w.run("lock", w.pack, other);
  await refused(w, ["lock-put", w.pack], /rule 3/);
  // The list beside the folder has to be of these files.
  const list = readFileSync(join(other, "made.json"), "utf8");
  writeFileSync(join(other, "made.json"), readFileSync(join(w.out, "made.json")));
  await refused(w, ["lock-put", w.pack, other], /made\.json is not the list/);
  writeFileSync(join(other, "made.json"), list);
  w.ctx.words = () => null;
  await refused(w, ["lock-put", w.pack, other], /private list is missing/);
  assert.equal(w.main(), "");
  w.clean();
});

test("the scan's last rules by themselves: starts, entropy, words; none of them stops a locked file by chance", () => {
  for (const [head, what] of [["\0\0\0\x20ftypisom", "a video"], ["\xff\xd8\xff\xe0", "a JPEG"], ["\x89PNG\r\n", "a PNG"], ["wOF2", "a font"], ["OTTO", "a font"], ["\0\x01\0\0", "a font"], ["{\"v\":\"0123456789", "text"], ["  [1,2,3,4,5,6,7,8]", "text"], ["<!DOCTYPE html><html>", "text"]]) {
    assert.equal(looksLike(Buffer.concat([Buffer.from(head, "latin1"), Buffer.alloc(what === "text" ? 0 : 40, 200)])), what);
  }
  assert.equal(entropy(Buffer.alloc(5000)), 0);
  assert.equal(entropy(Buffer.from(Array.from({ length: 512 }, (_, i) => i & 255))), 8);
  assert.ok(entropy(Buffer.from("paper cranes on the ferry ".repeat(400))) < 5);
  const words = finder([Buffer.from("Paper Cranes"), Buffer.from("papaya!")], true);
  const file = randomBytes(300000);
  assert.equal(words(file), false);
  for (const at of [0, 777, file.length - 12]) {
    const b = Buffer.from(file);
    b.write("pAPER cRANES", at);
    assert.equal(words(b), true, String(at));
    assert.equal(finder([Buffer.from("Paper Cranes")])(b), false, "as it is written, unless told otherwise");
  }
  assert.equal(words(Buffer.from("paper crane")), false);
  assert.equal(finder([])(file), false);
  for (let i = 0; i < 300; i++) {
    const b = randomBytes(4097);
    assert.equal(looksLike(b), "");
    assert.ok(entropy(b) > 7.9);
  }
});

test("lock-put: one commit with nothing before it, by nobody, of these files alone; the next leaves none of the first", async (t) => {
  const w = await desk(t);
  const copies = () => readdirSync(tmpdir()).filter((n) => n.startsWith("locked-"));
  const before = copies();
  await w.run("lock", w.pack);
  assert.match(await w.run("lock-put", w.pack), /scan passed.*\nput: \d+ files in one commit/s);
  const first = w.main();
  const raw = w.git("cat-file", "commit", "main").toString();
  assert.match(raw, /^tree [0-9a-f]{40}\nauthor site <site@users\.noreply\.github\.com> \d+ \+0000\ncommitter site <site@users\.noreply\.github\.com> \d+ \+0000\n\nsite\n$/);
  assert.deepEqual(w.names().sort(), readdirSync(w.site).sort());
  for (const n of w.names()) assert.ok(w.git("cat-file", "blob", "main:" + n).equals(readFileSync(join(w.site, n))));
  assert.equal(w.git("for-each-ref", "--format=%(refname)").toString(), "refs/heads/main\n");
  await w.run("lock", w.pack);
  await w.run("lock-put", w.pack);
  assert.notEqual(w.main(), first);
  assert.equal(w.git("rev-list", "--all").toString().trim(), w.main(), "the first is on no branch");
  assert.deepEqual(w.names().sort(), readdirSync(w.site).sort());
  assert.deepEqual(copies(), before, "no copy is left behind");
  w.clean();
});

test("lock-put replaces nothing it did not put there: another project, another branch, a tag", async (t) => {
  const w = await desk(t);
  await w.run("lock", w.pack);
  const commit = (files) => {
    const tree = execFileSync("git", ["--git-dir", w.remote, "mktree"], { input: files.map((n) => "100644 blob " + execFileSync("git", ["--git-dir", w.remote, "hash-object", "-w", "--stdin"], { input: "x" }).toString().trim() + "\t" + n + "\n").join("") }).toString().trim();
    return execFileSync("git", ["--git-dir", w.remote, "-c", "user.name=x", "-c", "user.email=x@example.test", "commit-tree", tree, "-m", "x"]).toString().trim();
  };
  const theirs = commit(["index.html", "README.md"]);
  w.git("update-ref", "refs/heads/main", theirs);
  for (const argv of [["lock-put", w.pack], ["lock-rehearse"]]) await refused(w, argv, /did not put there.*Nothing was pushed/);
  assert.equal(w.main(), theirs);
  const fresh = commit(["README.md"]);
  w.git("update-ref", "refs/heads/main", fresh);
  for (const ref of ["refs/heads/old", "refs/tags/one"]) {
    w.git("update-ref", ref, fresh);
    await refused(w, ["lock-put", w.pack], /other branches or tags.*Nothing was pushed/);
    w.git("update-ref", "-d", ref);
  }
  assert.equal(w.main(), fresh);
  await w.run("lock-put", w.pack);
  assert.equal(w.names().includes("README.md"), false, "a new repository's readme goes");
  w.clean();
});

test("lock-verify: all of it from the host; it waits for Pages; a changed and a missing file, and a host that answers for anything, are found", async (t) => {
  const w = await desk(t);
  await w.run("lock", w.pack);
  await refused(w, ["lock-verify", w.pack], /No file is on the host after ten minutes/);
  await w.run("lock-put", w.pack);
  const from = w.fake.ms;
  w.page = () => (w.fake.ms < from + 60000 ? { status: 404, body: Buffer.alloc(0) } : null);
  assert.match(await w.run("lock-verify", w.pack), /on the host: \d+ files, every one whole and locked; median \d+ ms, slowest \d+ ms/);
  assert.ok(w.fake.ms >= from + 60000);
  const one = w.names()[2];
  const cases = [
    [(name, said) => (name === one ? { status: 200, body: Buffer.concat([said.body.subarray(1), Buffer.alloc(1)]) } : null), /not the one that was made/],
    [(name) => (name === one ? { status: 404, body: Buffer.alloc(0) } : null), /: 1 file is not on the host/],
    [(name) => (name === one ? { status: 301, body: Buffer.alloc(0) } : null), /: 1 file is not on the host/],
    [(name) => (name === "" ? { status: 200, body: Buffer.from("a list") } : null), /its folder, or for a name that nobody made/],
    [(name, said) => (said.status === 404 && name ? { status: 200, body: Buffer.from("sorry") } : null), /its folder, or for a name that nobody made/],
  ];
  for (const [page, words] of cases) {
    w.page = page;
    await refused(w, ["lock-verify", w.pack], words);
    await refused(w, ["lock-on", w.pack], words);
    assert.equal(w.lockOf().on, false);
  }
  w.clean();
});

test("lock-on only after a passed verify, then phones get the key; lock-off takes it back", async (t) => {
  const w = await desk(t);
  await refused(w, ["lock-on", w.pack], /run lock first/);
  await w.run("lock", w.pack);
  await refused(w, ["lock-on", w.pack], /No file is on the host/);
  assert.equal(w.lockOf().on, false);
  await w.run("lock-put", w.pack);
  assert.match(await w.run("lock-on", w.pack), /on the host.*\nlock on$/s);
  const phone = async () => (await w.fake({ key: w.env.MAT_OWNER_KEY, action: "wrapped", args: { v: made.pack.v, lock: true } })).data.lock;
  assert.equal((await phone()).base, "/made-up/");
  await refused(w, ["lock", w.pack], /lock is on/);
  await refused(w, ["lock-rehearse"], /A lock is on/);
  assert.match(await w.run("lock-off"), /^lock off/);
  assert.equal(await phone(), undefined);
  // Locked again and not put: what is on the host has other keys.
  await w.run("lock", w.pack);
  await refused(w, ["lock-on", w.pack], /No file is on the host/);
  w.clean();
});

test("lock-down: the keys first, then the host, then it waits until the old names are gone", async (t) => {
  const w = await desk(t);
  assert.match(await w.run("lock-off"), /there is no lock/);
  await w.run("lock", w.pack);
  await w.run("lock-put", w.pack);
  await w.run("lock-on", w.pack);
  // The host can't be reached: the keys are gone all the same.
  renameSync(w.remote, w.remote + "x");
  await refused(w, ["lock-down"], /git ls-remote to the host's repository failed/);
  assert.equal(w.lockOf(), undefined);
  assert.equal(w.fake.props.WRAPPED_LOCKS, "{}");
  renameSync(w.remote + "x", w.remote);
  const names = w.names().filter((n) => n !== ".nojekyll");
  const from = w.fake.ms;
  w.page = (name) => (names.includes(name) && w.fake.ms < from + 9 * 60000 ? { status: 200, body: Buffer.alloc(1) } : null);
  const said = await w.run("lock-down");
  assert.match(said, new RegExp("gone from the host: " + names.length + " files\\n.*deleting the repository", "s"));
  assert.ok(w.fake.ms >= from + 9 * 60000);
  assert.deepEqual(w.names(), [".nojekyll"]);
  assert.match(w.git("cat-file", "commit", "main").toString(), /^tree \w+\nauthor site /, "and no parent");
  w.page = (name) => (name === names[0] ? { status: 200, body: Buffer.alloc(1) } : null);
  await refused(w, ["lock-down", w.out], new RegExp(": 1 file of " + names.length + " still answered"));
  await refused(w, ["lock-down", w.dir], /no made\.json/);
  w.clean();
});

test("lock-down with the backend refusing: nothing is taken off the host before the keys are deleted", async (t) => {
  const w = await desk(t);
  await w.run("lock", w.pack);
  await w.run("lock-put", w.pack);
  const was = w.main();
  w.lose = (action) => action === "wrappedLockTurn";
  await refused(w, ["lock-down"], /No answer from the backend/);
  assert.equal(w.main(), was);
  w.clean();
});

test("lock-rehearse: all of it on the host with made-up bytes, the backend asked only how the lock stands", async (t) => {
  const w = await desk(t);
  const props = JSON.stringify(w.fake.props);
  const said = await w.run("lock-rehearse");
  assert.deepEqual(w.asked, ["wrappedStatus"]);
  assert.equal(JSON.stringify(w.fake.props), props);
  assert.match(said, /^sealed: \d+ files.*\nscanned\nput on the host.*\non the host: .*\ntaken down\ngone from the host: \d+ files\nrehearsal passed$/s);
  assert.deepEqual(w.names(), [".nojekyll"]);
  assert.deepEqual(filesUnder(w.private), [], "nothing is kept");
  // A host that does not do as it should fails it.
  w.page = (name, s) => (s.status === 404 ? { status: 200, body: Buffer.from("x") } : null);
  await refused(w, ["lock-rehearse"], /nobody made/);
  // An older backend, which does not say.
  w.page = null;
  const { wrappedStatus_ } = w.fake.world;
  w.fake.world.wrappedStatus_ = (ctx) => { const r = wrappedStatus_(ctx); delete r.data.lock; return r; };
  await refused(w, ["lock-rehearse"], /release first/);
  w.clean();
});

test("the made-up pack has the shape of a real one: three videos, pictures, a card and a video kept from look-only links", () => {
  const { pack, assets } = madeUpPack();
  const list = P.wrappedFor(pack, "viewer", "", null);
  assert.ok(pack.extra && pack.cards[1].clip && pack.cards.length === 3 && list.cards.length === 2 && !list.cards[1].clip);
  assert.equal(P.wrappedHidden(pack).length, 4);
  assert.equal(assets.size, P.wrappedAssets(pack).length);
});

test("an answer lost, or an error with a key in its words: neither is repeated; another kind of error says only its kind", async (t) => {
  const w = await desk(t);
  let n = 0;
  w.lose = (action) => action === "wrappedLockPut" && ++n === 1;
  await w.run("lock", w.pack);
  assert.equal(w.asked.filter((a) => a === "wrappedLockPut").length, 2, "asked again: the same question twice does no harm");
  const { call } = w.ctx;
  w.ctx.call = async (url, key, action, args) => (action === "wrappedLockGet" ? { ok: false, error: "server", message: "it had " + w.lockOf().a + " and " + key } : call(url, key, action, args));
  w.lose = () => false;
  await assert.rejects(w.run("lock", w.pack), (e) => /wrappedLockGet: server\. it had \(hidden\)=? and \(key\)/.test(e.message));
  w.ctx.call = call;
  w.ctx.words = () => { throw Object.assign(new Error(w.lockOf().a), { code: "EODD" }); };
  await assert.rejects(w.run("lock-check", w.pack), (e) => e.code === "EODD" && e.message === "the tool stopped on an error");
  w.clean();
});
