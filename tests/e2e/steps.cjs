// Where a phone is while it opens (issue 107). Every step of opening a phone
// (its browser context, the routes, the page, the bridge, the clock, the
// address, the fonts) is written down with when it started and how long it
// took, and so are the page's own milestones (the document's response, DOM
// ready, load, first paint). A case that fails says, for every phone it
// opened, which step was still running. Each step that talks only to the
// browser has a limit of its own (STEP_MS), so a stall there fails in seconds
// and names itself. MAT_E2E_STEPS=1 prints every phone's steps, passed or not,
// to see where the time goes.

const logs = new WeakMap();
let phones = 0;

// A fresh record for one phone (before its page exists: the context comes first).
function begin(label) {
  return { label: label || "phone " + ++phones, t0: Date.now(), steps: [] };
}

function attach(page, log) {
  logs.set(page, log);
  // The page's own milestones, as Playwright sees them (no evaluate: a stalled page could not answer one).
  const mark = (name) => log.steps.push({ name, at: Date.now() - log.t0, ms: 0, mark: true });
  page.on("response", (r) => {
    if (r.request().resourceType() === "document") mark("document " + r.status());
  });
  // Asked for and never answered, or lost: the page before it stays (run 51716054620).
  page.on("request", (r) => {
    if (r.resourceType() === "document") mark("document asked for");
  });
  page.on("requestfailed", (r) => {
    if (r.resourceType() === "document") mark("document LOST: " + ((r.failure() || {}).errorText || "no reason given"));
  });
  page.on("domcontentloaded", () => mark("DOM ready"));
  page.on("load", () => mark("load"));
  page.on("crash", () => mark("CRASHED"));
  page.on("close", () => mark("closed"));
}

// All of a page error. Playwright cuts WebKit's text at its first colon into name and message ("Cannot load blob"
// and "ttp://localhost..."), so the message alone does not say what it was; the first line of the stack says where.
function faultText(err) {
  const at = String(err.stack || "").split("\n").map((l) => l.trim()).find((l) => l.startsWith("at "));
  return (err.name ? err.name + ": " : "") + err.message + (at ? " [" + at + "]" : "");
}

function logOf(page) {
  return (page && logs.get(page)) || null;
}

// Runs `work` (a function returning a promise) as step `name` of `log` (null: not written down).
// limitMs: the step fails after that long, by Node's own timer, with an error naming it, so a
// stalled step says where it stopped within seconds instead of ending as the case's 30 seconds.
async function step(log, name, work, limitMs = 0) {
  const s = { name, at: log ? Date.now() - log.t0 : 0, ms: null };
  if (log) log.steps.push(s);
  const start = Date.now();
  let t;
  try {
    const run = Promise.resolve().then(work);
    if (!limitMs) return await run;
    const late = new Promise((_, reject) => (t = setTimeout(() => reject(new Error((log ? log.label + ": " : "") + name + " did not finish within " + limitMs / 1000 + " s")), limitMs)));
    return await Promise.race([run, late]);
  } finally {
    clearTimeout(t);
    s.ms = Date.now() - start;
  }
}

// One line per phone: "phone 2: newContext 0.1 s @0.0, ... goto STILL RUNNING 22.4 s @0.3".
function describe(log, now = Date.now()) {
  const s = (ms) => (ms / 1000).toFixed(1) + " s";
  // Answered off-host requests (the fonts) are many and quick: one summary; one still unanswered is named.
  const routes = log.steps.filter((x) => x.name.startsWith("route ") && x.ms !== null);
  const rest = log.steps.filter((x) => !(x.name.startsWith("route ") && x.ms !== null));
  const parts = rest.map((x) => {
    if (x.mark) return "[" + x.name + " @" + s(x.at) + "]";
    if (x.ms === null) return x.name + " STILL RUNNING " + s(now - log.t0 - x.at) + " @" + s(x.at);
    return x.name + " " + s(x.ms) + " @" + s(x.at);
  });
  if (routes.length) parts.push(routes.length + " off-host requests answered (slowest " + s(Math.max(...routes.map((x) => x.ms))) + ")");
  return log.label + ": " + parts.join(", ");
}

// The limit for each step of opening a phone that talks only to the browser (a context, the
// routes, a page, an init script, the bridge, the clock). Under 32 busy loops on 8 cores the
// slowest of these took 1.2 s (issue 107, 2026-12-03). The same evening, with several builders'
// browser runs, reviews and the simulation sharing the machine, newPage passed 10 s and then 20 s
// and the cases passed on retry: load, not a stall. The limit now sits just under the case's
// 30 s, so it only names the step of a real stall, which the case would time out on anyway.
const STEP_MS = 28000;

// The limit for the three steps that open a case's phone in run.cjs (a context, its routes, a
// page). The first phone is opened before the case's own 30 s start. Measured 2026-12-05
// (wave 1205 fix round 2, R2): a fresh page takes 0.2 to 0.5 s on a quiet machine, but while a
// unit-test run (npm test) shares the machine it took up to 24 s, and with two, 59 and 63 s. Both
// browsers of a run stall in the same second, as in the failure log, and the page does open:
// it is slow, not hung. CPU-only, memory-only and process-start load alone did not do it. A 28 s
// limit failed such a case before it began (stampplace, 1440-wide, "newPage did not finish
// within 28 s", 60 such first failures since 2026-12-04). A real hang still fails here, by name.
// A later phone (newPhone) is opened inside the case, so the case's 30 s still bound it.
const OPEN_MS = 90000;

module.exports = { begin, attach, faultText, logOf, step, describe, STEP_MS, OPEN_MS };
