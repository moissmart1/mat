// The meal line (option B, Mo's pick 2026-12-08): three boxes 朝食 昼食 夕食
// under each day's heading, the next meal dark on today, a tap opens the
// meal's slip (two picks, Show staff, Map). A made-up trip over the plan
// fixture: a normal day (Dec 12), a ryokan night (Dec 14), a travel day
// (Dec 15). Every place is made up. The phone opens on Mika's own link
// (the shared key's load has no meals).

const assert = require("node:assert/strict");
const { WITH_PLAN, PLAN, open, until, advance, atRest } = require("./helpers.cjs");

const D = (n) => "2037-12-" + n;
const at = (d, hm) => Date.parse(`${d}T${hm}:00+09:00`);
const LONG = "Kissaten Hinode no Atsugiri Toast Honten"; // 40 letters
const M = (date, meal, rank, name, name_jp, more = {}) => ({ date, meal, rank: String(rank), status: "", time: "", name, name_jp, order: "", walk: "", note: "", score: "", maps_q: "", img: "", credit: "", ...more });
const S = (date, meal, status, time, name = "") => ({ date, meal, rank: "", status, time, name, name_jp: "", order: "", walk: "", note: "", score: "", maps_q: "", img: "", credit: "" });
const MEALS = [
  M(D(12), "breakfast", 1, "Kissa Hinode", "喫茶 ひので", { walk: "3 min from the hotel" }),
  M(D(12), "breakfast", 2, "Onigiri Tsubame", "おにぎり つばめ", { walk: "5 min from the hotel" }),
  M(D(12), "lunch", 1, "Kiri Soba", "霧そば", { order: "Ten-zaru: cold soba with tempura", walk: "4 min from Kumo Stn", note: "Cash only · about ¥1,400", score: "Tabelog 3.6", maps_q: "霧そば 雲駅" }),
  M(D(12), "lunch", 2, "Tonkatsu Maru", "とんかつ まる", { order: "Rosu katsu set", walk: "6 min from Kumo Stn", score: "Tabelog 3.5" }),
  M(D(12), "dinner", 1, "Yakitori Sumika", "焼鳥 すみか", { walk: "5 min from Kumo Stn" }),
  M(D(12), "dinner", 2, "Ramen Kogane", "らーめん こがね", { walk: "7 min from Kumo Stn" }),
  M(D(13), "lunch", 1, LONG, "", { walk: "2 min" }),
  M(D(14), "breakfast", 1, "Kissa Hinode", "喫茶 ひので", { walk: "3 min from the hotel" }),
  M(D(14), "lunch", 1, "Yamabiko Shokudo", "山びこ食堂", { walk: "6 min from the park gate" }),
  M(D(14), "lunch", 2, "Soba Tsukikage", "そば 月影", { walk: "8 min from the park gate" }),
  S(D(14), "dinner", "included", "18:30", "At the ryokan"),
  S(D(15), "breakfast", "included", "07:30", "At the ryokan"),
  S(D(15), "lunch", "flight", "", "In the air"),
  S(D(15), "dinner", "planned", "19:00", "Crab at the market"),
];
const STOPS = [
  { id: "mkstop1201", date: D(12), time: "09:30", title: "Meiji Shrine" },
  { id: "mkstop1202", date: D(12), time: "11:00", title: "Backstreets" },
  { id: "mkstop1204", date: D(12), time: "16:30", title: "Buy gloves", detail: "Sports floor" },
  { id: "mkstop1401", date: D(14), time: "10:20", title: "Train to the hot springs", fixed: true },
  { id: "mkstop1501", date: D(15), time: "09:10", title: "Bus down to the station" },
];
const seed = (over = {}) => ({ ...WITH_PLAN, stops: [...PLAN.stops, ...STOPS].map((x) => ({ ...x })), meals: MEALS, ...over });

async function ready(page, nowMs, opts = {}) {
  const backend = await open(page, { seed: opts.seed || seed(), tab: "days", nowMs, own: "Mika", storage: { "mat.where": "off" }, ...opts });
  await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.status === "ready" && document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets draw");
  return backend;
}
const pg = (d) => '#rail .pg[data-date="' + d + '"]';
const box = (d, meal) => pg(d) + ' .ms .ms-c[data-meal="' + meal + '"]';
const boxes = (page, d) => page.evaluate((s) => [...document.querySelectorAll(s + " .ms .ms-c")].map((n) => ({
  meal: n.dataset.meal, tag: n.tagName, cls: n.className, text: n.innerText.replace(/\s+/g, " ").trim(), label: n.getAttribute("aria-label") || "",
})), pg(d));
const slipUp = (page) => atRest(page, "#meal");
const focused = (page) => page.evaluate(() => { const a = document.activeElement; return a ? (a.id || a.className) + "|" + (a.dataset.meal || "") : ""; });

module.exports = [
  {
    name: "11:40 on a normal day: three boxes, lunch is next and dark, breakfast faded, the stops' rows unchanged",
    async run({ page }) {
      await ready(page, at(D(12), "11:40"));
      const b = await boxes(page, D(12));
      assert.deepEqual(b.map((x) => [x.meal, x.tag]), [["breakfast", "BUTTON"], ["lunch", "BUTTON"], ["dinner", "BUTTON"]]);
      assert.deepEqual(b.map((x) => x.text), ["朝食Breakfast Kissa Hinode 3 min · 2 picks", "昼食Lunch Kiri Soba 4 min · 2 picks", "夕食Dinner Yakitori Sumika 5 min · 2 picks"]);
      assert.ok(b[0].cls.includes("is-past") && !b[0].cls.includes("is-next"));
      assert.ok(b[1].cls.includes("is-next"));
      assert.equal(b[1].label, "Lunch, next meal: Kiri Soba, 4 min, 2 picks");
      assert.equal(await page.getAttribute(box(D(12), "lunch"), "aria-current"), "true");
      // The strip sits after the perforation, before the rows, and is not a row.
      const where = await page.evaluate((s) => {
        const ms = document.querySelector(s + " .tk > .ms");
        return { prev: ms.previousElementSibling.className, inRows: !!ms.closest(".rows"), isRow: ms.classList.contains("r"), rows: document.querySelectorAll(s + " .tk > .rows > .r[data-id]").length };
      }, pg(D(12)));
      assert.deepEqual(where, { prev: "tk-perf", inRows: false, isRow: false, rows: PLAN.stops.filter((x) => x.date === D(12)).length + 3 });
      const looks = await page.evaluate((s) => {
        const n = document.querySelector(s);
        const cs = getComputedStyle(n);
        return { bg: cs.backgroundColor, h: n.getBoundingClientRect().height };
      }, box(D(12), "lunch"));
      assert.equal(looks.bg, "rgb(21, 18, 15)");
      assert.ok(looks.h >= 76, "a full tap target");
    },
  },
  {
    name: "a ryokan night: dinner is a box with nothing to open, With the room at 18:30; a tap does nothing",
    async run({ page }) {
      await ready(page, at(D(14), "12:20"));
      const b = await boxes(page, D(14));
      assert.deepEqual(b.map((x) => x.tag), ["BUTTON", "BUTTON", "DIV"]);
      assert.equal(b[2].text, "夕食Dinner With the room 18:30");
      assert.ok(b[2].cls.includes("is-st"));
      assert.equal(b[0].text, "朝食Breakfast Kissa Hinode 3 min", "one pick: no count");
      const open = () => page.evaluate(() => [document.querySelectorAll("#rail .r.is-open").length, document.querySelector("#meal").classList.contains("is-open"), document.getElementById("phone").className]);
      const before = await open();
      await page.click(box(D(14), "dinner"));
      await page.waitForTimeout(150);
      assert.deepEqual(await open(), before);
    },
  },
  {
    name: "a travel day: With the room, In flight, Planned; breakfast is next",
    async run({ page }) {
      await ready(page, at(D(15), "08:10"));
      const b = await boxes(page, D(15));
      assert.deepEqual(b.map((x) => x.text), ["朝食Breakfast With the room 07:30", "昼食Lunch In flight", "夕食Dinner Planned 19:00"]);
      assert.deepEqual(b.map((x) => x.tag), ["DIV", "DIV", "DIV"]);
      assert.ok(b[0].cls.includes("is-next"), "a status meal can be next");
    },
  },
  {
    name: "a tap on lunch opens its slip: two picks, Map is the Maps search; Escape closes and focus is back on the box",
    async run({ page }) {
      await ready(page, at(D(12), "11:40"));
      const openId = await page.evaluate(() => [...document.querySelectorAll("#rail .r.is-open")].map((r) => r.dataset.id).join());
      await page.click(box(D(12), "lunch"));
      await slipUp(page);
      const slip = await page.evaluate(() => ({
        head: document.querySelector("#meal .mls-h").innerText.replace(/\s+/g, " ").trim(),
        picks: [...document.querySelectorAll("#meal .mls-pk")].map((p) => p.innerText.replace(/\s+/g, " ").trim()),
        maps: [...document.querySelectorAll("#meal .mls-pk a.r-map.alt")].map((a) => [a.href, a.target, a.rel]),
        staff: document.querySelectorAll("#meal .mls-staff").length,
        foot: document.querySelector("#meal .mls-f").textContent,
        focus: document.activeElement.id,
      }));
      assert.equal(slip.head, "食 Lunch Sat Dec 12 · 2 picks Close");
      assert.equal(slip.picks.length, 2);
      assert.match(slip.picks[0], /^First pick Tabelog 3\.6 Kiri Soba 霧そば Order Ten-zaru: cold soba with tempura Walk 4 min from Kumo Stn Know Cash only · about ¥1,400 /i);
      assert.match(slip.picks[1], /^Or Tabelog 3\.5 Tonkatsu Maru とんかつ まる Order Rosu katsu set Walk 6 min from Kumo Stn /i);
      assert.deepEqual(slip.maps[0], ["https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("霧そば 雲駅"), "_blank", "noopener"]);
      assert.equal(slip.maps[1][0], "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("とんかつ まる"), "no Maps words: the Japanese name");
      assert.equal(slip.staff, 2);
      assert.equal(slip.foot, "Suggestions only. Nothing is booked.");
      assert.equal(slip.focus, "mealClose");
      await page.keyboard.press("Escape");
      await atRest(page, "#meal", { open: false });
      assert.equal(await focused(page), "ms-c is-next|lunch");
      // Not a stop: the open stop is as it was.
      assert.equal(await page.evaluate(() => [...document.querySelectorAll("#rail .r.is-open")].map((r) => r.dataset.id).join()), openId);
    },
  },
  {
    name: "Show staff holds up the shop's Japanese name with お店の方へ; Done comes back to the slip",
    async run({ page }) {
      await ready(page, at(D(12), "11:40"));
      await page.click(box(D(12), "lunch"));
      await slipUp(page);
      await page.click("#meal .mls-staff >> nth=0");
      await until(() => page.evaluate(() => document.getElementById("driver").classList.contains("is-open")), "the card is up");
      const card = await page.evaluate(() => ({
        to: document.querySelector("#driver .dc-to").textContent,
        name: document.querySelector("#driver .dc-name").textContent,
        ask: document.querySelector("#driver .dc-ask").innerText.replace(/\s+/g, ""),
        bot: document.querySelector("#driver .dc-bot").textContent,
        mark: document.querySelector("#driver .dc-top i").textContent,
        title: document.querySelector("#driver .dc-top span").textContent,
        ad: document.querySelectorAll("#driver .dc-ad").length,
      }));
      assert.deepEqual([card.to, card.name, card.ask, card.mark, card.title, card.ad], ["お店の方へ", "霧そば", "このお店を探しています。", "食", "Kiri Soba", 0]);
      assert.match(card.bot, /^Show this to ask the way, or at the door\./);
      await page.click("#driverDone");
      await until(() => page.evaluate(() => !document.getElementById("driver").classList.contains("is-open")), "the card is down");
      assert.equal(await page.evaluate(() => document.getElementById("meal").classList.contains("is-open")), true, "the slip is still up");
      assert.equal(await page.evaluate(() => document.activeElement.className), "r-map mls-staff");
    },
  },
  {
    name: "a trip with no Meals tab: no strip anywhere, the ticket otherwise the same",
    async run({ page, newPhone }) {
      await ready(page, at(D(12), "11:40"), { seed: seed({ meals: [], missingTabs: ["Meals"] }) });
      assert.equal(await page.evaluate(() => "meals" in globalThis.__matTest.store.state ? globalThis.__matTest.store.state.meals.length : -1), 0);
      assert.equal(await page.locator("#rail .ms").count(), 0);
      const other = await newPhone();
      await ready(other, at(D(12), "11:40"));
      const bare = (p) => p.evaluate((s) => {
        const t = document.querySelector(s + " .tk").cloneNode(true);
        t.querySelectorAll(".ms").forEach((n) => n.remove());
        return t.outerHTML;
      }, pg(D(12)));
      assert.equal(await other.locator(pg(D(12)) + " .ms").count(), 1);
      assert.equal(await bare(page), await bare(other));
    },
  },
  {
    name: "a reload with no signal: the strip and the slip still read",
    async run({ page }) {
      const backend = await ready(page, at(D(12), "11:40"));
      backend.failWith = "network";
      await page.reload();
      await until(() => page.evaluate(() => document.querySelectorAll("#rail .pg .tk").length === 11), "the tickets paint from saved data");
      await until(() => page.evaluate((s) => document.querySelectorAll(s + " .ms .ms-c").length === 3, pg(D(12))), "the strip is drawn");
      await page.click(box(D(12), "dinner"));
      await slipUp(page);
      assert.equal(await page.locator("#meal .mls-pk").count(), 2);
      assert.match(await page.textContent("#meal .mls-pk strong"), /Yakitori Sumika/);
    },
  },
  {
    name: "the clock passes 15:00: dinner becomes next; the open stop stays open and the page does not move",
    async run({ page }) {
      const backend = await ready(page, at(D(12), "14:58"));
      await page.click(pg(D(12)) + ' .r[data-id="mkstop1201"] .r-b');
      await atRest(page, pg(D(12)) + ' .r[data-id="mkstop1201"]');
      const place = () => page.evaluate(() => [document.getElementById("vDays").scrollTop, document.getElementById("rail").scrollLeft, [...document.querySelectorAll("#rail .r.is-open")].map((r) => r.dataset.id).join()]);
      const was = await place();
      assert.equal(was[2], "mkstop1201");
      assert.equal(await page.getAttribute(box(D(12), "lunch"), "class"), "ms-c is-next");
      await advance(page, backend, 3 * 60 * 1000);
      await until(() => page.evaluate((s) => document.querySelector(s).classList.contains("is-next"), box(D(12), "dinner")), "dinner is next");
      assert.equal(await page.getAttribute(box(D(12), "lunch"), "class"), "ms-c is-past");
      assert.deepEqual(await place(), was);
    },
  },
  {
    name: "320 px wide: nothing runs sideways; a 40-letter name is clamped to two lines",
    viewport: { width: 320, height: 640 },
    async run({ page }) {
      await ready(page, at(D(13), "08:00"));
      const m = await page.evaluate((s) => {
        const n = document.querySelector(s + " strong");
        return { lines: Math.round(n.getBoundingClientRect().height / parseFloat(getComputedStyle(n).lineHeight)), full: n.scrollHeight > n.clientHeight + 1, sw: document.documentElement.scrollWidth, w: window.innerWidth };
      }, box(D(13), "lunch"));
      assert.equal(m.sw, m.w);
      assert.equal(m.lines, 2);
      assert.equal(m.full, true, "the rest is clipped");
      // A day with one meal: the other two boxes print their label only.
      const b = await boxes(page, D(13));
      assert.deepEqual(b.map((x) => [x.tag, x.text]), [["DIV", "朝食Breakfast"], ["BUTTON", "昼食Lunch " + LONG + " 2 min"], ["DIV", "夕食Dinner"]]);
    },
  },
  {
    name: "another day than today: no dark box, nothing faded",
    async run({ page }) {
      await ready(page, at(D(12), "11:40"));
      for (const d of [D(14), D(13)]) {
        const b = await boxes(page, d);
        assert.ok(b.length === 3, d);
        assert.ok(b.every((x) => !x.cls.includes("is-next") && !x.cls.includes("is-past")), d);
      }
      assert.equal(await page.locator("#rail .ms .is-next").count(), 1, "only today's");
    },
  },
];
