/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// How long phones need until the optional section's video plays and until all of it is on them (tests/wrapped-clock.mjs).
// Run by hand, not a test:
//   node tests/wrapped-minutes.mjs [another checkout, to compare with]
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TIMES, codeOf, makePack, run } from "./wrapped-clock.mjs";

const here = fileURLToPath(new URL("..", import.meta.url));
const ways = [...(process.argv[2] ? [["there", await codeOf(resolve(process.argv[2]))]] : []), ["here", await codeOf(here)]];
const packs = new Map(ways.map(([, code]) => [code, makePack(code.P)]));
const { P } = ways[0][1];
const { pack } = packs.get(ways[0][1]);
const chars = P.wrappedAssets(pack).filter((a) => !pack.extra || a.id !== pack.extra.id).flatMap((a) => P.wrappedPartChars(a.bytes));
console.log("The pack: " + chars.length + " pieces, " + (chars.reduce((a, b) => a + b, 0) / 1e6).toFixed(1) + " million characters");
const CASES = [[1, 0], [3, 0], [3, 15], [4, 0]].flatMap(([phones, gap]) => [false, true].map((full) => ({ phones, gap, full })));
const STARTS = [0, 40]; // how far into a minute of the clock
for (const [name, T] of Object.entries(TIMES)) {
  console.log("\n" + name + ": " + JSON.stringify(T));
  for (const c of CASES) {
    for (const [way, code] of ways) {
      const got = [];
      for (const into of STARTS) got.push(await run(code, packs.get(code), T, { ...c, into }));
      const most = (k) => Math.round(Math.max(...got.map((r) => r[k])) * 10) / 10;
      const span = (k) => { const l = got.flatMap((r) => r[k]); return Math.min(...l).toFixed(0) + " to " + Math.max(...l).toFixed(0); };
      console.log([(c.phones + (c.phones > 1 ? " phones, " + c.gap + " s apart" : " phone") + ", cache " + (c.full ? "full" : "empty")).padEnd(36), way.padEnd(5), "plays " + span("play") + " s", "all " + span("all") + " s",
        "stood " + most("stood") + " s", "Sheets " + most("sheets") + ", " + most("minute") + " in a minute", most("runs") + " scripts at once", "longest " + most("longest") + " s", most("busy") + " busy", most("late") + " late", most("twice") + " twice", most("entries") + " entries"].join(" | "));
    }
  }
}

// From a tap on Play until the video may play, on a phone that has seen it before (createHeadStart); the player itself
// then takes its own moment.
for (const [name, T] of Object.entries(TIMES).filter(([k]) => k !== "line that turns weak")) {
  console.log("\n" + name + ": Play tapped so long after the app opened, s until the video may play");
  for (const full of [false, true]) {
    for (const [way, code] of ways) {
      const cells = [];
      for (const tap of [5, 10, 20, 40]) {
        const got = [];
        for (const into of STARTS) got.push(await run(code, packs.get(code), T, { tap, full, into }));
        const most = (k) => Math.max(...got.flatMap((r) => r[k])).toFixed(1);
        cells.push(tap + " s: " + most("play") + " (all " + most("all") + ", stood " + most("stood") + ")");
      }
      console.log(["cache " + (full ? "full" : "empty"), way.padEnd(5), ...cells].join(" | "));
    }
  }
}

console.log("\nBefore it opens by itself, all of it, s");
for (const [name, T] of Object.entries(TIMES)) {
  for (const [way, code] of ways) {
    const cells = [];
    for (const full of [false, true]) cells.push("cache " + (full ? "full " : "empty ") + (await run(code, packs.get(code), T, { full, first: "video", quiet: true })).all[0]);
    console.log([name, way, ...cells].join(" | "));
  }
}

// The app opened after the trip, its tab kept from the last start: the load's own seconds are not waited for any more.
for (const [name, T] of Object.entries(TIMES).filter(([k]) => k !== "line that turns weak")) {
  console.log("\n" + name + ": the load takes so long; from the start until the page is filled / the video may play / the load is here, s");
  for (const load of [6, 10]) for (const full of [false, true]) for (const [way, code] of ways) {
    const cells = [];
    for (const tap of [0.5, 3, null]) {
      const r = await run(code, packs.get(code), T, { load, tap, full });
      cells.push((tap === null ? "on Days" : "tapped at " + tap) + ": " + [r.filled, r.play, r.loaded].map((x) => x[0]).join(" / "));
    }
    console.log(["load " + load, "cache " + (full ? "full " : "empty"), way.padEnd(5), ...cells].join(" | "));
  }
}
