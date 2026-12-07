// Live flight status (flight-status brief, the owner's pick C: overprinted on
// the stub's time box) and the arrival board's live trigger. The facts are
// put straight into the fake backend's Script Properties (FLIGHT_ON,
// FLIGHTS_MAP, FLIGHTS_STATE) as backend/Flights.js keeps them; no feed is
// asked (FLIGHT_NEXT is cached far ahead). Every flight, time and name is
// made up. MAT_FLIGHT_STATUS_SHOTS: a folder for the stub pictures at 390x844.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { WITH_PLAN, makeBackend, open, until, advance } = require("./helpers.cjs");
const { png } = require("./pictures.cjs");

const SHOTS = process.env.MAT_FLIGHT_STATUS_SHOTS || "";
const KEY = "test-key";
const D12 = "2037-12-12";
const SKY = "planstop1203"; // 14:00 on Dec 12: made a flight here
const NOON12 = Date.parse("2037-12-12T12:20:00+09:00");
const VERMILION = "rgb(184, 50, 24)";
const FAR = String(Date.parse("2038-01-01T00:00:00Z"));

let n = 0;
const tid = () => "tkf9" + String(++n).padStart(8, "0");
const as = (backend, action, args) => backend.fake({ key: KEY, actor: "Mika", action, args });

// Facts as Flights.js keeps them for one leg.
function keep(backend, { stop, no, date, dir, f }) {
  const p = backend.fake.props;
  p.FLIGHT_ON = "1";
  const map = JSON.parse(p.FLIGHTS_MAP || "{}");
  map[no + "|" + date] = { ap: dir === "D" ? "HND" : "NRT", dir, dom: "D", date };
  p.FLIGHTS_MAP = JSON.stringify(map);
  const state = JSON.parse(p.FLIGHTS_STATE || "{}");
  state[stop + "|" + no] = { n: 1, next: Number(FAR), fin: false, f };
  p.FLIGHTS_STATE = JSON.stringify(state);
  backend.fake.cache.FLIGHT_NEXT = FAR;
}
const fact = (over) => ({ status: null, sched: "14:00", time: null, actual: false, late: null, terminal: null, gate: null, asOf: new Date(NOON12 - 60000).toISOString(), ...over });

async function flight(facts) {
  const backend = makeBackend(WITH_PLAN, { now: NOON12 });
  const r0 = await as(backend, "updateStop", { id: SKY, patch: { title: "ZZ 204 to Sapporo", detail: "Haneda → New Chitose", tkLater: "boarding", boards: "13:20" } });
  assert.equal(r0.ok, true, r0.message);
  const r = await as(backend, "addTicket", { ticket: { id: tid(), stop: SKY, who: "", seat: "", page: 1, mime: "image/png", w: 300, h: 300, data: png(300, 300, 31) } });
  assert.equal(r.ok, true, r.message);
  backend.fake.cache.FLIGHT_NEXT = FAR;
  if (facts) keep(backend, { stop: SKY, no: "ZZ204", date: D12, ...facts });
  return backend;
}

const row = (id) => '#rail .pg[data-date="' + D12 + '"] .r[data-id="' + id + '"]';
async function stub(page, backend, opts = {}) {
  await open(page, { backend, tab: "days", nowMs: NOON12, storage: { "mat.where": "off" }, ...opts });
  await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready"), "the trip loads");
  await until(() => page.evaluate((sel) => !!document.querySelector(sel), row(SKY)), "the stop draws");
  if (!(await page.evaluate((sel) => document.querySelector(sel).classList.contains("is-open"), row(SKY)))) await page.dispatchEvent(row(SKY) + " .r-b", "click");
  await until(() => page.evaluate((sel) => document.querySelector(sel).classList.contains("is-open"), row(SKY)), "the stop opens");
  await page.dispatchEvent(row(SKY) + " .r-tk", "click");
  await until(() => page.evaluate(() => !!document.querySelector("#tix .tstub.fl-c")), "the flight stub is up");
  await page.evaluate(() => Promise.all(document.getElementById("tix").getAnimations({ subtree: true }).map((a) => { a.finish(); return a.finished; })).catch(() => null));
}
const box = (page) => page.evaluate(() => {
  const b = document.querySelector("#tix .fl-t");
  const g = document.querySelector("#tix .c-gate");
  const big = b.querySelector("b");
  return {
    parts: [...b.children].filter((c) => !c.classList.contains("bk-vh")).map((c) => c.tagName.toLowerCase() + ":" + c.textContent),
    bigColour: getComputedStyle(big).color,
    gate: g ? g.textContent : null,
    say: (b.querySelector(".bk-vh") || {}).textContent || null,
  };
});
const sideways = (page) => page.evaluate(() => ({
  doc: document.scrollingElement.scrollWidth <= innerWidth,
  stub: (() => { const s = document.querySelector("#tix .tstub"); return s.getBoundingClientRect().right <= innerWidth + 0.5; })(),
  box: (() => { const s = document.querySelector("#tix .stub-h"); return [...s.querySelectorAll(".fl-t > *, .c-gate")].every((c) => c.getBoundingClientRect().right <= s.getBoundingClientRect().right + 0.5); })(),
}));
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.screenshot({ path: path.join(SHOTS, name + ".png") });
}

const DELAYED = { dir: "D", f: fact({ status: "delayed", time: "14:35", late: 35, terminal: "1", gate: "12" }) };

const cases = [
  {
    name: "no facts: the flight stub exactly as before (Boards, departs, no overprint, no terminal line)",
    async run({ page }) {
      await stub(page, await flight(null));
      const b = await box(page);
      assert.deepEqual(b.parts, ["small:搭乗 Boards", "b:13:20", "span:departs 14:00"]);
      assert.equal(b.gate, null);
      assert.equal(b.say, null);
      await shot(page, "FL-390x844-none");
    },
  },
  {
    name: "on time: 定刻 On time printed in ink on the box, terminal and gate under the title",
    async run({ page }) {
      await stub(page, await flight({ dir: "D", f: fact({ status: "ontime", terminal: "1", gate: "12" }) }));
      const b = await box(page);
      assert.deepEqual(b.parts, ["small:搭乗 Boards", "b:13:20", "span:departs 14:00", "span:定刻 On time"]);
      assert.equal(b.gate, "Terminal1Gate12");
      assert.match(b.say, /^Flight status: On time\. terminal 1\. gate 12\.$/);
      assert.deepEqual(await sideways(page), { doc: true, stub: true, box: true });
      await shot(page, "FL-390x844-ontime");
    },
  },
  {
    name: "delayed: the old departure struck, the new time in vermilion with est., the old boarding time kept struck out, no new one",
    async run({ page }) {
      await stub(page, await flight(DELAYED));
      const b = await box(page);
      assert.deepEqual(b.parts, ["small:出発 Departs", "s:14:00", "b:14:35", "span:est.", "s:搭乗 Boards 13:20", "span:遅延 35 min late"]);
      assert.equal(b.bigColour, VERMILION);
      assert.deepEqual(await sideways(page), { doc: true, stub: true, box: true });
      await shot(page, "FL-390x844-delayed");
    },
  },
  {
    name: "delayed at 320x568: nothing goes sideways",
    viewport: { width: 320, height: 568 },
    async run({ page }) {
      await stub(page, await flight(DELAYED));
      assert.deepEqual(await sideways(page), { doc: true, stub: true, box: true });
    },
  },
  {
    name: "delayed in landscape: nothing goes sideways",
    viewport: { width: 844, height: 390 },
    async run({ page }) {
      await stub(page, await flight(DELAYED));
      assert.deepEqual(await sideways(page), { doc: true, stub: true, box: true });
    },
  },
  {
    name: "cancelled: the time struck through, 欠航 Cancelled overprinted in vermilion",
    async run({ page }) {
      await stub(page, await flight({ dir: "D", f: fact({ status: "canceled", terminal: "1" }) }));
      const b = await box(page);
      assert.deepEqual(b.parts, ["small:搭乗 Boards", "b:13:20", "span:departs 14:00", "span:欠航 Cancelled"]);
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#tix .fl-t b")).textDecorationLine), "line-through");
      await shot(page, "FL-390x844-cancelled");
    },
  },
  {
    name: "landed: 到着 Landed with the airport's actual time and how early",
    async run({ page }) {
      await stub(page, await flight({ dir: "A", f: fact({ status: "landed", sched: "14:30", time: "14:12", actual: true, late: -18, terminal: "3" }) }));
      const b = await box(page);
      assert.deepEqual(b.parts, ["small:到着 Landed", "b:14:12", "span:18 min early"]);
      assert.equal(b.gate, "Terminal3");
      await shot(page, "FL-390x844-landed");
    },
  },
  {
    name: "the owner's trip check carries the day's lookups and the problems; a friend's phone has no such line",
    async run({ page, newPhone }) {
      const be = await flight({ dir: "D", f: fact({ status: "ontime" }) });
      be.fake.props["FLIGHT_USED_" + D12] = "37";
      be.fake.props.FLIGHT_PROBLEMS = JSON.stringify([{ at: "x", text: "Narita did not answer as expected at 11:05" }]);
      await stub(page, be, { own: "Mika" });
      await until(() => page.evaluate(() => { const n = document.getElementById("ckFlights"); return !!n && n.textContent.length > 0; }), "the owner's lines");
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#ckFlights p")].map((p) => p.textContent)), ["Flight lookups today: 37 of 150", "Narita did not answer as expected at 11:05"]);
      const friend = await newPhone();
      await stub(friend, be, { me: "Aron", own: "Aron" });
      assert.equal(await friend.evaluate(() => { const n = document.getElementById("ckFlights"); return !n || n.hidden || !n.isConnected; }), true);
    },
  },
];

// ---- the arrival board's live trigger ----
const ARRIVAL = Date.parse("2037-12-10T15:00:00+09:00");
const DEC18 = Date.parse("2037-12-18T11:50:00+09:00");
async function arrivalPhone(page, { nowMs, storage, landed, stop = "planstop1101", date = "2037-12-11", no = "ZZ12", asOf }) {
  const backend = makeBackend(WITH_PLAN, { now: nowMs });
  const r = await as(backend, "updateStop", { id: stop, patch: { title: no.slice(0, 2) + " " + no.slice(2) + " to Tokyo", tkLater: "boarding" } });
  assert.equal(r.ok, true, r.message);
  backend.fake.cache.FLIGHT_NEXT = FAR;
  backend.fake.props.FLIGHT_ON = "1";
  const put = () => keep(backend, { stop, no, date, dir: "A", f: fact({ status: "landed", sched: "14:30", time: landed, actual: true, late: -18, terminal: "3", asOf: new Date(asOf).toISOString() }) });
  return { backend, put };
}
const board = (page) => page.evaluate(() => {
  const b = document.querySelector(".arv-b");
  if (!b) return null;
  const t = (n) => [...n.querySelectorAll("i")].map((i) => i.textContent).join("").replace(/\u00a0/g, " ");
  return { row1: [...b.querySelectorAll(".arv-1 > span")].map(t), local: t(b.querySelector(".is-local small")) };
});
const marks = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("mat.arrived") || "[]"));
const started = (page) => until(() => page.evaluate(() => !!globalThis.__matTest && globalThis.__matTest.started === true), "the start's open check has run");

cases.push(
  {
    name: "live trigger: an open with a landed fact plays the board with LANDED and the airport's time; both marks written",
    async run({ page }) {
      const { backend, put } = await arrivalPhone(page, { nowMs: ARRIVAL, landed: "14:12", asOf: ARRIVAL - 40 * 60000 });
      put();
      await open(page, { backend, nowMs: ARRIVAL, tab: "days", storage: { "mat.arrived": "", "mat.where": "off" } });
      await started(page);
      await until(() => board(page), "the board opens");
      await page.clock.runFor(2500);
      const w = await board(page);
      assert.deepEqual(w.row1, ["到着 ARRIVAL", "LANDED 14:12"]);
      assert.equal(w.local, "現地 Local · 18 min early");
      assert.deepEqual((await marks(page)).sort(), ["clock", "planstop1101:ZZ12"]);
    },
  },
  {
    name: "live trigger: the fact arrives about 20 s after the open with nothing touched: it plays",
    async run({ page }) {
      const { backend, put } = await arrivalPhone(page, { nowMs: DEC18, landed: "11:42", stop: "planstop1201", date: "2037-12-12", no: "QQ300", asOf: DEC18 - 5 * 60000 });
      await open(page, { backend, nowMs: DEC18, tab: "days", storage: { "mat.arrived": '["clock"]', "mat.where": "off" } });
      await started(page);
      assert.equal(await board(page), null);
      put();
      backend.fake.props.REV = String(Number(backend.fake.props.REV) + 1);
      await advance(page, backend, 21000);
      await until(() => board(page), "the board opens once the fact is in", 8000);
      assert.deepEqual((await marks(page)).sort(), ["clock", "planstop1201:QQ300"]);
    },
  },
  {
    name: "live trigger: the same, but something was touched since the open: no board",
    async run({ page }) {
      const { backend, put } = await arrivalPhone(page, { nowMs: DEC18, landed: "11:42", stop: "planstop1201", date: "2037-12-12", no: "QQ300", asOf: DEC18 - 5 * 60000 });
      await open(page, { backend, nowMs: DEC18, tab: "days", storage: { "mat.arrived": '["clock"]', "mat.where": "off" } });
      await started(page);
      await page.evaluate(() => document.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
      put();
      backend.fake.props.REV = String(Number(backend.fake.props.REV) + 1);
      await advance(page, backend, 21000);
      await until(() => page.evaluate(() => (globalThis.__matTest.store.state.flights || []).length === 1), "the fact is in", 8000);
      await page.clock.runFor(500);
      assert.equal(await board(page), null);
      assert.deepEqual(await marks(page), ["clock"]);
    },
  },
);

module.exports = cases;
