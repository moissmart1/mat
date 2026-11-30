import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("feature pushes check every outgoing commit including its message", t => {
  const root = mkdtempSync(join(tmpdir(), "mat-push-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "repo");
  mkdirSync(cwd);
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const write = text => writeFileSync(join(cwd, "sample"), text);
  const commit = message => { git("add", "."); git("commit", "-qm", message); return git("rev-parse", "HEAD"); };
  const marker = "invented-private-marker";
  writeFileSync(join(root, "private.txt"), marker);
  git("init", "-q");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "test@example.test");
  mkdirSync(join(cwd, "js"));
  writeFileSync(join(cwd, "js/config.js"), "// test");
  write("base");
  const base = commit("base");
  git("update-ref", "refs/remotes/origin/dev", base);
  const zero = "0".repeat(40);
  const check = (remote, ok) => {
    const hook = fileURLToPath(new URL("../scripts/prepush.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [hook], { cwd, encoding: "utf8",
      env: { ...process.env, MAT_PRIVATE_DIR: root },
      input: `HEAD ${git("rev-parse", "HEAD")} refs/heads/topic ${remote}\n` });
    assert.equal(result.status, ok ? 0 : 1, result.stderr);
    assert.ok(!result.stderr.includes(marker));
  };
  write("first"); commit("first");
  write("second"); commit("second");
  check(zero, true);
  write(marker); commit("middle"); write("clean"); const clean = commit("tip");
  check(base, false);
  check(zero, false);
  write("message only"); commit(marker);
  check(clean, false);
  check("a".repeat(40), false);
});

test("a release push with no gate receipt is refused at once, without asking the live backend for its stamp", async t => {
  const { createServer } = await import("node:http");
  const { spawn } = await import("node:child_process");
  let hits = 0;
  const server = createServer((req, res) => { hits++; res.setHeader("content-type", "application/json"); res.end('{"ok":true,"data":{"stamp":"other"}}'); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const root = mkdtempSync(join(tmpdir(), "mat-push-"));
  t.after(() => { server.close(); rmSync(root, { recursive: true, force: true }); });
  const cwd = join(root, "repo");
  mkdirSync(join(cwd, "js"), { recursive: true });
  mkdirSync(join(cwd, "backend"));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "test@example.test");
  writeFileSync(join(cwd, "js/config.js"), `export const API_URL = "http://127.0.0.1:${server.address().port}/exec";\n`);
  writeFileSync(join(cwd, "backend/Stamp.js"), 'var BACKEND_STAMP = "abc1234567";\n');
  git("add", ".");
  git("commit", "-qm", "release");
  const hook = fileURLToPath(new URL("../scripts/prepush.mjs", import.meta.url));
  const child = spawn(process.execPath, [hook], { cwd, env: { ...process.env, MAT_PRIVATE_DIR: root } });
  let stderr = "";
  child.stderr.on("data", d => { stderr += d; });
  child.stdin.end(`HEAD ${git("rev-parse", "HEAD")} refs/heads/main ${"0".repeat(40)}\n`);
  const started = Date.now();
  const status = await new Promise(resolve => child.on("close", resolve));
  assert.equal(status, 1, stderr);
  assert.match(stderr, /has not passed the gate/);
  assert.equal(hits, 0, "the live backend was not asked");
  // The old order waited about 30 s on the live backend before refusing; 20 s
  // tells the two apart with room for a busy machine (11.4 s seen under load).
  assert.ok(Date.now() - started < 20000, "refused without waiting on the backend");
});
