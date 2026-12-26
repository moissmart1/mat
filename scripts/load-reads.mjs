// How the live backend's `load` reads the Sheet (README, "How load reads the
// Sheet"; backend/LoadReads.js): the check of the quick way against version
// 107's, and the switch.
//
//   node scripts/load-reads.mjs check     both ways over the real Sheet, compared; changes nothing
//   node scripts/load-reads.mjs on        the same check, and the switch only if nothing differs
//   node scripts/load-reads.mjs off       back to version 107's way, at once
//   node scripts/load-reads.mjs status    what the switch says
//
// It prints tabs, columns the app itself named, and times: never a cell, never
// a key. The key is the owner's own (MAT_OWNER_KEY, ~/.config/mat/env), in the
// POST body; the backend refuses every other.

import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { call, privateEnv, readConfig, withoutKeys } from "./release-lib.mjs";

export class Stop extends Error {}
const stop = (why) => { throw new Stop(why); };
const WAIT_MS = 10000;
const TRIES = 4;

// One question, answered or stopped. Asked again when nothing came back or the
// backend is busy; setting the switch twice does no harm.
async function ask(ctx, action, args = {}) {
  const key = ctx.env.MAT_OWNER_KEY;
  if (!key) stop("There is no MAT_OWNER_KEY: the owner's own key, in " + join("~", ".config", "mat", "env") + ".");
  for (let i = 1; ; i++) {
    let r = null;
    try {
      r = await ctx.call(ctx.apiUrl, key, action, args);
    } catch {
      // Its text can quote the request: left out.
    }
    if (r && r.ok === true && r.data) return r.data;
    if (r && r.ok === false && r.error !== "busy") stop("The backend refused " + action + ": " + (r.message || r.error || "no reason") + " (An older backend does not know it; a key that is not the owner's gets the same answer.)");
    if (i >= TRIES) stop((r ? "The backend is still busy." : "No answer from the backend to " + action + ".") + (action === "loadReads" ? " The switch may have moved all the same: look with status." : ""));
    await ctx.sleep(WAIT_MS);
  }
}

// The check, once more when the revision moved meanwhile: somebody's save
// between the two readings looks like a difference. -> why it can't be trusted, or "".
async function compare(ctx) {
  let c = await ask(ctx, "loadReadsCheck");
  if (c.moved) {
    ctx.log("Somebody saved while it was reading: once more.");
    c = await ask(ctx, "loadReadsCheck");
  }
  const tabs = Array.isArray(c.tabs) ? c.tabs : [];
  for (const t of tabs) ctx.log(t.tab + ": " + t.is + (c.refused || t.way === "fast" ? "" : ", read the slower way" + (t.columns.length ? " (" + t.columns.join(", ") + ")" : "")));
  const ms = c.ms || {};
  ctx.log("as version 107: " + ms.before + " ms; all at once: " + (c.refused ? "not done" : ms.fast + " ms") + "; the slower way, every tab: " + ms.slower + " ms");
  if (c.moved) return "Somebody saved again while it was reading, so this says nothing. Try once more in a quiet minute.";
  const differ = tabs.filter((t) => t.is !== "same").map((t) => t.tab);
  if (differ.length) return "Different: " + differ.join(", ") + ". Leave the switch off.";
  if (c.refused) return "Google did not answer the quick way (its requests for this minute may be used up, or a tab is missing), so it was not compared. Try again in a minute.";
  if (!tabs.length) return "The check named no tab.";
  ctx.log("Nothing differs.");
  return "";
}

async function check(ctx) {
  const why = await compare(ctx);
  if (why) stop(why);
}

async function on(ctx) {
  const why = await compare(ctx);
  if (why) stop(why + " The switch was not touched.");
  await turn(ctx, "on");
}

async function turn(ctx, to) {
  const { reads } = await ask(ctx, "loadReads", { to });
  if (reads !== to) stop("The switch still says " + reads + ".");
  ctx.log("quick reading: " + reads);
}

const COMMANDS = {
  check, on,
  off: (ctx) => turn(ctx, "off"),
  status: async (ctx) => ctx.log("quick reading: " + (await ask(ctx, "loadReads")).reads),
};

// ctx: { log, env, apiUrl, call, sleep }; in tests, stand-ins for the network and the clock.
export async function run(args, ctx) {
  if (args.length !== 1 || !Object.prototype.hasOwnProperty.call(COMMANDS, args[0])) stop("Say one of: " + Object.keys(COMMANDS).join(", ") + ".");
  return COMMANDS[args[0]](ctx);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = privateEnv();
  const ctx = { log: (s) => console.log(withoutKeys(s, env)), env, apiUrl: readConfig().apiUrl, call, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
  run(process.argv.slice(2), ctx).catch((e) => {
    console.error("load-reads: " + (e instanceof Stop ? withoutKeys(e.message, env) : "it stopped on an error (" + ((e && (e.code || e.name)) || "unknown") + ")"));
    process.exitCode = 1;
  });
}
