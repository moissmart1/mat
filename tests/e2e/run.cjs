// Runs the click-through tests: every tests/e2e/*.e2e.cjs, or only those
// whose file name contains one of the words given (npm run e2e -- receipt).
// --engine webkit runs them in WebKit (Safari's engine) instead of Chrome;
// with no words it runs the WebKit slice (tests/e2e/engines.cjs), and
// `--engine webkit .e2e` runs every file. A case may carry
// skip: { webkit: "reason" } for a feature WebKit truly lacks.
//
// An e2e file exports an array of cases, { name, run(ctx), timezoneId?, serviceWorkers?, viewport?, timeout? }
// (viewport: { width, height } in place of 390x844, for a Safari tab or a
// smaller phone; mobile: false for a computer, a mouse and no touch; timezoneId: open the case's pages in that zone instead of Asia/Tokyo;
// serviceWorkers: "allow" lets the app's service worker register, which every
// other case blocks; timeout: the case's own limit in ms in place of 30 s, only for a case that
// runs several whole flows and says, with the times measured, why 30 s is too tight; keeps: true for a case that
// needs what its page put in the browser's cache to be there after a reload, see contextOf), or one async
// function (a single case named after the file). ctx = { page, context,
// browser, newPhone() }; newPhone() opens a second page in a context of its
// own (another phone: its own storage), watched the same way.
//
// Each case gets a fresh browser context: 390x844, mobile, touch, Japan time,
// clipboard allowed (Chrome only: WebKit has no such permission), service workers blocked unless the case allows them. Every request to a host other than localhost is answered
// here, including the real web fonts from local packages. No test needs the network.
// That holds for a case that allows the service worker too: this Playwright
// routes a service worker's own requests through context.route as well.
// A case fails on a thrown error, a console error or an uncaught page error;
// a failure prints its message and saves a screenshot.

const fs = require("fs");
const path = require("path");
const { chromium, webkit } = require("playwright-core");
const { WEBKIT_FILES, engineOf, skipWhy } = require("./engines.cjs");
const { serveFont } = require("./font-routes.cjs");
const { takeTurn } = require("./queue.cjs");
const { parseShard, shardFiles } = require("./shard.cjs");
const steps = require("./steps.cjs");

// Failure screenshots: MAT_SHOTS if set; on the owner's Mac where it has always
// been; anywhere else (a GitHub runner) under the system temp folder.
const MAC_TMP = "/private/tmp/claude-501";
const SHOTS =
  process.env.MAT_SHOTS ||
  (fs.existsSync(MAC_TMP) ? path.join(MAC_TMP, "mat-shots", "failures") : path.join(require("os").tmpdir(), "mat-shots", "failures"));
const CASE_TIMEOUT_MS = 30000;
// The most a case may ask for (its timeout): a case that needs more is to be split.
const CASE_TIMEOUT_MAX_MS = 60000;
// Every case that fails and is queued for a second try is written here in
// full (the message, its stack, the picture), so a failure that passes on the
// retry is never known by its first line only (review I5, 2026-11-29).
const FIRST_FAILURES = path.join(SHOTS, "first-failures.log");
function firstFailure(base, c, error, shot) {
  try {
    fs.mkdirSync(SHOTS, { recursive: true });
    const when = new Date().toISOString();
    fs.appendFileSync(FIRST_FAILURES, [when + " " + base + " > " + c.name, "  " + String(error && error.stack ? error.stack : error).replace(/\n/g, "\n  "), "  screenshot: " + (shot || "none"), ""].join("\n"));
  } catch {
    // nowhere to write it: the line on stdout stays
  }
}
const CLOSE_TIMEOUT_MS = 8000;
// How long a fresh browser may take to open the app once before its first case.
const WARM_TIMEOUT_MS = 120000;

// Which engine this run uses: --engine (or MAT_ENGINE), set in main before any browser starts.
let ENGINE = "chrome";
const CONTEXT = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  timezoneId: "Asia/Tokyo",
  permissions: ["clipboard-read", "clipboard-write"],
  serviceWorkers: "block",
};
// WebKit refuses the clipboard permissions outright (it has none to grant), so its phones go without.
const contextFor = () => (ENGINE === "webkit" ? { ...CONTEXT, permissions: [] } : CONTEXT);

// A phone's own browser context. Playwright's are private ones, and in a private one WebKit empties the page's Cache
// Storage when the page is reloaded: the cache's name is still there, keys() gives none and match() nothing (measured
// 2026-12-26; an iPhone's private tab; Chrome's keeps it). A case that `keeps` gets a WebKit with a folder of its own
// instead, as the app from the Home Screen has; the folder goes with it.
async function contextOf(browser, options, keeps) {
  if (!keeps || ENGINE !== "webkit") return browser.newContext(options);
  const folder = fs.mkdtempSync(path.join(require("os").tmpdir(), "mat-e2e-webkit-"));
  const gone = () => fs.rmSync(folder, { recursive: true, force: true });
  try {
    const context = await webkit.launchPersistentContext(folder, { headless: true, ...options });
    context.on("close", gone);
    return context;
  } catch (e) {
    gone();
    throw e;
  }
}

async function hermetic(context, log = null) {
  // Let the driver pass same-origin assets through without a callback into
  // this runner for every script, image and stylesheet. All other URLs
  // still receive local fixtures, including service-worker requests.
  if (!/^\d+$/.test(process.env.MAT_PORT || "")) throw new Error("Browser routes need the test server port");
  // blob: and data: addresses are the page's own bytes, never a request to answer here: WebKit
  // hands them to the route too (Chrome does not), and an empty answer broke every blob picture.
  const external = new RegExp("^(?!http://localhost:" + process.env.MAT_PORT + "/|blob:|data:)");
  await context.route(external, (route) => {
    const url = new URL(route.request().url());
    const answer = () => (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com" ? serveFont(route, url) : route.fulfill({ status: 200, body: "" }));
    return steps.step(log, "route " + url.hostname + url.pathname.slice(0, 24), answer);
  });
}

// Runs in each WebKit page before the app (see newPage in runCase).
function webkitClipboard() {
  const clip = navigator.clipboard;
  if (!clip) return;
  let last = null;
  const writeText = clip.writeText && clip.writeText.bind(clip);
  const write = clip.write && clip.write.bind(clip);
  if (writeText) clip.writeText = async (t) => { await writeText(t); last = String(t); };
  if (write) {
    clip.write = async (items) => {
      await write(items);
      for (const item of items) {
        if (item.types.includes("text/plain")) {
          last = await (await item.getType("text/plain")).text();
          break;
        }
      }
    };
  }
  clip.readText = async () => {
    if (last === null) throw new DOMException("nothing was copied on this page", "NotAllowedError");
    return last;
  };
}

// The refusal WebKit logs for the <style> Playwright's own screenshot adds (see newPage).
const SHOT_STYLE_REFUSAL = /^Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive/;
// Chrome fetches the tab's icon (<link rel="icon"> in index.html) by itself, at a moment of its own
// and more than once a page. One cut off by a case's setOffline(true) is a console error the app never
// made (run 51830262280, 2026-12-25). Only that file, and only for that reason; anything else counts.
const TAB_ICON = /\/icons\/icon-180\.png$/;
const CUT_OFF = /^Failed to load resource: net::ERR_INTERNET_DISCONNECTED$/;
// <link rel="preconnect"> to the font hosts (index.html) opens a real connection that no route here can
// answer; only the files themselves are answered (serveFont). On a machine whose network breaks it, WebKit
// logs an error (run 51858348431, 2026-12-25). Only that hint, and only for those two hosts.
const NO_PRECONNECT = /^Failed to preconnect to https:\/\/fonts\.(gstatic|googleapis)\.com\/\. /;
function watch(page, problems) {
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    if (page.__matShooting && SHOT_STYLE_REFUSAL.test(msg.text())) return;
    // Where it came from: the address that failed to load, or the file that said it.
    const at = (msg.location() || {}).url || "";
    if (TAB_ICON.test(at) && CUT_OFF.test(msg.text())) return;
    if (NO_PRECONNECT.test(msg.text())) return;
    problems.push("console error: " + msg.text() + (at ? " (" + at + ")" : ""));
  });
  page.on("pageerror", (err) => problems.push("page error: " + steps.faultText(err)));
}

// Opens the app in a fresh browser, outside any case's 30 seconds. On a
// freshly started GitHub Mac the first page Chrome draws can take half a
// minute or more (its helper programs and the app's files are read from a
// cold disk); that wait used to land on the first case of each browser, and
// on 2026-11-21 both first cases of slice 3 timed out together. A case's
// time now measures the case. Nothing is checked here and the page is not
// watched: a browser that cannot open the app still fails its cases.
// One open is not always enough. On run 48653801395 (2026-12-10, slice 3) the browser took 20.7 s
// to start (1.1 to 11 s on other runs) and the open 25 s; for about a minute after it, both browsers'
// first two cases each failed to load the app within 15 s, while calls that take no time on a quiet
// machine took seconds (an init script 2.2 s, exposeFunction 1.6 s, a new page 7.1 s) and a
// screenshot drew no frame within 8 s. Every later case passed, and the same slice's later browsers
// started in 3.2 and 1.6 s. The machine was still cold, not the app stuck. So the app is opened
// again, in a fresh context each time, until one open takes under WARM_QUICK_MS (or the warm-up's
// own two minutes run out); returns how many opens that took.
async function warm(browser, until = Date.now() + WARM_TIMEOUT_MS) {
  for (let opens = 1; ; opens++) {
    const started = Date.now();
    const context = await browser.newContext(contextFor());
    try {
      await hermetic(context);
      const page = await context.newPage();
      await page.goto("http://localhost:" + process.env.MAT_PORT + "/", { timeout: Math.max(1000, until - Date.now()) });
      await page.evaluate(() => document.fonts.ready.then(() => true));
    } finally {
      await withTimeout(context.close(), CLOSE_TIMEOUT_MS).catch(() => {});
    }
    if (Date.now() - started < WARM_QUICK_MS || Date.now() > until - WARM_QUICK_MS) return opens;
  }
}
// An open on a warm machine: 0.9 s on the owner's Mac; a GitHub Mac's first open of a fresh browser
// takes 1.5 to 8 s on most runs (then a second open is cheap), 13 to 26 s on a cold one.
const WARM_QUICK_MS = 5000;

function casesOf(file) {
  const mod = require(file);
  const base = path.basename(file, ".e2e.cjs");
  if (typeof mod === "function") return [{ name: base, run: mod }];
  if (Array.isArray(mod)) return mod;
  throw new Error(base + ": export an array of { name, run } or one async function");
}

function withTimeout(promise, ms) {
  let t;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      t = setTimeout(() => reject(new Error("timed out after " + ms + " ms")), ms);
    }),
  ]).finally(() => clearTimeout(t));
}

async function runCase(browser, fileBase, c) {
  const problems = [];
  const contexts = [];
  const logs = [];
  const phones = [];
  const newPage = async () => {
    const log = steps.begin("phone " + (logs.length + 1));
    logs.push(log);
    const context = await steps.step(log, "newContext", () => contextOf(browser, {
      ...contextFor(),
      viewport: c.viewport || CONTEXT.viewport,
      // mobile: false is a computer: a mouse and a keyboard, no touch.
      ...(c.mobile === false ? { isMobile: false, hasTouch: false } : {}),
      ...(c.screen ? { screen: c.screen } : {}),
      timezoneId: c.timezoneId || CONTEXT.timezoneId,
      serviceWorkers: c.serviceWorkers || CONTEXT.serviceWorkers,
    }, c.keeps), steps.OPEN_MS);
    contexts.push(context);
    await steps.step(log, "routes", () => hermetic(context, log), steps.OPEN_MS);
    const page = await steps.step(log, "newPage", () => context.newPage(), steps.OPEN_MS);
    // On WebKit every Playwright screenshot first adds and removes a <style> in the page (to
    // sync animations; no option turns it off). The app's Content-Security-Policy refuses it
    // and WebKit logs that refusal: a console error the app never made. So that one message,
    // arriving while a screenshot is being taken, is Playwright's and is not counted.
    if (ENGINE === "webkit") {
      const shoot = page.screenshot.bind(page);
      page.screenshot = async (options) => {
        page.__matShooting = (page.__matShooting || 0) + 1;
        try {
          return await shoot(options);
        } finally {
          page.__matShooting--;
        }
      };
    }
    // WebKit has no clipboard-read permission to grant, so a test cannot read the
    // clipboard back. Its phones keep the real clipboard calls and remember the
    // text of each one that succeeded; readText answers that (the app never reads
    // the clipboard itself). A write WebKit refuses is still refused, as on an iPhone.
    if (ENGINE === "webkit") await steps.step(log, "init", () => page.addInitScript(webkitClipboard));
    steps.attach(page, log);
    phones.push(page);
    // MAT_E2E_STEPS: keep the page's own performance timeline before the test clock replaces it.
    if (process.env.MAT_E2E_STEPS) await page.addInitScript(() => { const p = performance; globalThis.__matPaint = () => [p.getEntriesByType("paint"), p.getEntriesByType("navigation")]; });
    watch(page, problems);
    return { context, page };
  };
  let first;
  try {
    first = await newPage();
  } catch (e) {
    // The first phone could not even be set up: the case fails, saying where, and the run
    // goes on in a fresh browser (this one may be what is stuck).
    e.message += "\n      " + logs.map((log) => steps.describe(log)).join("\n      ");
    for (const context of contexts) await withTimeout(context.close(), CLOSE_TIMEOUT_MS).catch(() => {});
    return { error: e, shot: null, stuck: true };
  }
  const ctx = {
    browser,
    context: first.context,
    page: first.page,
    newPhone: async () => (await newPage()).page,
  };
  let error = null;
  try {
    await withTimeout(c.run(ctx), Math.min(c.timeout || CASE_TIMEOUT_MS, CASE_TIMEOUT_MAX_MS));
    if (problems.length) error = new Error(problems.join("\n      "));
  } catch (e) {
    error = e;
    if (problems.length) error.message += "\n      " + problems.join("\n      ");
  }
  // Where every phone of the case was (issue 107): on a failure always, on a pass with MAT_E2E_STEPS=1.
  if (error || process.env.MAT_E2E_STEPS) {
    const lines = logs.map((log) => steps.describe(log));
    if (error) error.message += "\n      " + lines.join("\n      ");
    else console.log("      (" + fileBase + " > " + c.name + ")\n      " + lines.join("\n      "));
  }
  let shot = null;
  if (error) {
    try {
      fs.mkdirSync(SHOTS, { recursive: true });
      shot = path.join(SHOTS, (fileBase + "-" + c.name).replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 120) + ".png");
      await withTimeout(first.page.screenshot({ path: shot }), CLOSE_TIMEOUT_MS);
    } catch {
      shot = null;
    }
    // Every other phone too (issue 107: the one picture was the first phone, whichever had stalled).
    for (const [i, page] of phones.entries()) {
      if (i === 0) continue;
      const more = path.join(SHOTS, (fileBase + "-" + c.name).replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 120) + "-phone" + (i + 1) + ".png");
      try {
        await withTimeout(page.screenshot({ path: more }), CLOSE_TIMEOUT_MS);
        error.message += "\n      screenshot of phone " + (i + 1) + ": " + more;
      } catch {
        // A page held before its first paint (a stylesheet that never came) gives no picture at all.
        error.message += "\n      no screenshot of phone " + (i + 1) + " (it drew no frame within " + CLOSE_TIMEOUT_MS / 1000 + " s)";
      }
    }
  }
  // Pictures the case itself compared (error.pictures: name -> PNG): those above were taken after it, and may look the same.
  for (const [name, png] of Object.entries((error && error.pictures) || {})) {
    const file = path.join(SHOTS, (fileBase + "-" + name).replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 120) + ".png");
    try {
      fs.mkdirSync(SHOTS, { recursive: true });
      fs.writeFileSync(file, png);
      error.message += "\n      compared: " + file;
    } catch {
      // the message says what differed
    }
  }
  // A page left mid-reload or with its clock paused can refuse to close, and
  // waiting on it held a whole run for an hour (2026-11-17). Give each close a
  // few seconds; if one will not go, say so and the run starts a fresh browser.
  let stuck = false;
  for (const context of contexts) {
    try {
      await withTimeout(context.close(), CLOSE_TIMEOUT_MS);
    } catch {
      stuck = true;
    }
  }
  return { error, shot, stuck };
}

async function main() {
  // Arguments: words (file-name filters), --shard N/M (or --shard=N/M, or MAT_SHARD=N/M), --list.
  const words = [];
  let shardText = process.env.MAT_SHARD || "";
  let engineText = process.env.MAT_ENGINE || "chrome";
  let listOnly = false;
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--list") listOnly = true;
    else if (args[i] === "--shard") shardText = args[++i] === undefined ? "missing" : args[i];
    else if (args[i].startsWith("--shard=")) shardText = args[i].slice(8);
    else if (args[i] === "--engine") engineText = args[++i] === undefined ? "missing" : args[i];
    else if (args[i].startsWith("--engine=")) engineText = args[i].slice(9);
    else words.push(args[i]);
  }
  try {
    ENGINE = engineOf(engineText);
  } catch (e) {
    console.log(e.message);
    process.exitCode = 1;
    return;
  }
  // WebKit with no words: the WebKit slice. Words choose files as for Chrome.
  const slice = ENGINE === "webkit" && !words.length ? WEBKIT_FILES : null;
  let files = fs
    .readdirSync(__dirname)
    .filter((f) => f.endsWith(".e2e.cjs"))
    .filter((f) => (slice ? slice.includes(f) : !words.length || words.some((w) => f.includes(w))))
    .sort();
  if (slice && files.length !== slice.length) {
    console.log("The WebKit slice names files that are not here: " + slice.filter((f) => !files.includes(f)).join(", "));
    process.exitCode = 1;
    return;
  }
  if (shardText) {
    let shard;
    try {
      shard = parseShard(shardText);
    } catch (e) {
      console.log(e.message);
      process.exitCode = 1;
      return;
    }
    files = shardFiles(files, shard.n, shard.m);
  }
  files = files.map((f) => path.join(__dirname, f));
  if (!files.length) {
    console.log("No e2e files match " + JSON.stringify(words.join(" ")) + (shardText ? " in shard " + shardText : ""));
    process.exitCode = 1;
    return;
  }
  if (listOnly) {
    for (const f of files) console.log(path.basename(f));
    return;
  }

  // One run at a time on this computer: wait in line (tests/e2e/queue.cjs).
  const leave = await takeTurn();
  const { startServer } = await import("../../scripts/serve.mjs");
  // The runner itself owns the socket. Even a killed runner leaves no child
  // serving stale files. Learn the OS-assigned port before cases load helpers.
  const server = await startServer(Number(process.env.MAT_PORT || 0));
  process.env.MAT_PORT = String(server.address().port);
  let passed = 0;
  let failed = 0;
  // Cases this engine cannot run (skip: { webkit: "why" }), each named with its reason.
  const skipped = [];
  // A case that fails is tried once more, alone. Passing the second time counts
  // as passed, but it is named at the end: it is unreliable and wants fixing.
  const secondTry = [];
  const suites = files.map((file) => {
    const base = path.basename(file, ".e2e.cjs");
    const cases = [];
    for (const c of casesOf(file)) {
      const why = skipWhy(c, ENGINE, base);
      if (why) skipped.push(base + " > " + c.name + " (" + why + ")");
      else cases.push(c);
    }
    return { base, cases };
  }).filter((s) => s.cases.length).sort((a, b) => b.cases.length - a.cases.length);
  const retries = [];
  async function worker(pending, retrying) {
    const launch = async () => {
      const started = Date.now();
      const b = ENGINE === "webkit" ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: "chrome", headless: true });
      const up = Date.now();
      let note = "";
      let opens = 1;
      try {
        // warm stops opening a little before the limit, so it never runs on past it.
        opens = await withTimeout(warm(b, up + WARM_TIMEOUT_MS - CLOSE_TIMEOUT_MS), WARM_TIMEOUT_MS);
      } catch (e) {
        note = "; it did not open the app: " + e.message.split("\n")[0];
      }
      const s = (ms) => (ms / 1000).toFixed(1) + " s";
      const times = opens === 1 ? "once" : opens + " times";
      console.log("      (" + (ENGINE === "webkit" ? "WebKit" : "browser") + " started in " + s(up - started) + ", app opened " + times + " in " + s(Date.now() - up) + note + ")");
      return b;
    };
    let browser = await launch();
    try {
      for (const { base, cases } of pending) {
        for (const c of cases) {
          const { error, shot, stuck } = await runCase(browser, base, c);
          if (error && !retrying && !process.env.MAT_E2E_NO_RETRY) {
            console.log("      (failed once: " + base + " > " + c.name + ": " + error.message.split("\n")[0] + "; queued for a second try; the whole message is in " + FIRST_FAILURES + ")");
            firstFailure(base, c, error, shot);
            retries.push({ base, cases: [c] });
          } else if (error) {
            failed++;
            console.log("FAIL " + base + " > " + c.name);
            console.log("      " + error.message);
            if (shot) console.log("      screenshot: " + shot);
          } else {
            if (retrying) secondTry.push(base + " > " + c.name);
            passed++;
            console.log("ok   " + base + " > " + c.name);
          }
          if (stuck) {
            console.log("      (a page would not close: starting a fresh browser)");
            withTimeout(browser.close(), CLOSE_TIMEOUT_MS).catch(() => {});
            browser = await launch();
          }
        }
      }
    } finally {
      await withTimeout(browser.close(), CLOSE_TIMEOUT_MS).catch(() => {});
    }
  }
  try {
    // Independent files can overlap their navigation and UI waits. Keep
    // cases within each file serial and give each worker its own browser.
    const workers = Math.min(suites.length, require("node:os").availableParallelism(), 2);
    const pending = suites.values();
    const results = await Promise.allSettled(Array.from({ length: workers }, () => worker(pending, false)));
    for (const result of results) if (result.status === "rejected") throw result.reason;
    if (retries.length) await worker(retries, true);
  } finally {
    server.close();
    leave();
  }
  for (const name of skipped) console.log("skip " + ENGINE + ": " + name);
  for (const name of secondTry) console.log("second try: " + name);
  if (ENGINE !== "chrome") console.log("engine: " + ENGINE + (skipped.length ? ", " + skipped.length + " skipped" : ""));
  console.log(passed + " passed, " + failed + " failed");
  if (failed) process.exitCode = 1;
}

// Leave even if a browser that would not close is still holding the process open.
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => setTimeout(() => process.exit(process.exitCode || 0), 300));
