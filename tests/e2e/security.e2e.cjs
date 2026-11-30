// Security release (2026-11-18): a personal link per person. A refused key
// takes the trip off the phone; Forget this phone; an old phone's queued
// line after its link was replaced; the release check's read-only key.

const assert = require("node:assert/strict");
const { SEED, WITH_PLAN, NOON12, ORIGIN, open, until, atRest, text, expectText, visible } = require("./helpers.cjs");

const matKeys = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("mat.")).sort());
const drawsTrip = (page) => page.evaluate(() => document.body.innerText.includes("Niseko lodge") || document.body.innerText.includes("Rail passes"));
const store = (page, f) => page.evaluate(f);
// retireSharedLink waits until everyone has opened MAT on their own link
// (SEEN, issue 96): note these people as having done so.
const opened = (fake, names) => {
  const seen = JSON.parse(fake.props.SEEN || "{}");
  for (const n of names) if (!seen[n]) seen[n] = { o: "2026-12-01" };
  fake.props.SEEN = JSON.stringify(seen);
};

async function ready(page, opts = {}) {
  const backend = await open(page, { seed: SEED, nowMs: NOON12, ...opts });
  await until(() => page.evaluate(() => document.querySelectorAll("#rc .rc-row").length > 0), "the receipt draws");
  return backend;
}

async function openYou(page) {
  await page.dispatchEvent("#youBtn", "click");
  await atRest(page, "#you", { message: "the settings sheet opens" });
}

module.exports = [
  {
    name: "a refused key takes the saved trip off the phone and shows the no-key screen; a reload shows nothing of the trip",
    async run({ page }) {
      const backend = await ready(page, { own: "Ajen" });
      assert.ok((await matKeys(page)).includes("mat.cache"));
      assert.equal(await drawsTrip(page), true);
      backend.fake.world.cancelLinkForPerson2(); // Ajen is the second person
      await store(page, () => globalThis.__matTest.store.checkRev());
      await until(() => visible(page, "#gate"), "the no-key screen shows");
      assert.equal(await text(page, "#gate p"), "That trip link didn’t work. Ask for the current one. The trip was taken off this phone.");
      assert.deepEqual(await matKeys(page), ["mat.how"], "the saved trip, the key and every setting are gone, but the how-to seen (wave C2, R1-10)");
      await until(async () => !(await drawsTrip(page)), "nothing of the trip is drawn");
      assert.equal(await page.evaluate(() => document.querySelectorAll("#rc .rc-row").length), 0);

      await page.reload();
      await until(() => visible(page, "#gate"), "the no-key screen after a reload");
      assert.equal(await text(page, "#gate p"), "Nothing of the trip is on this phone yet. Open your MAT link from your email again, or paste it here.");
      assert.equal(await drawsTrip(page), false);
      assert.equal(await store(page, () => globalThis.__matTest.store.state.expenses.length), 0);
      assert.deepEqual(await matKeys(page), ["mat.how"]);
    },
  },
  {
    name: "the shared link, once retired, is refused the same way",
    async run({ page }) {
      const backend = await ready(page);
      for (const n of ["Mo", "Ajen", "Trenton"]) backend.fake.personKey(n);
      opened(backend.fake, ["Mo", "Ajen", "Trenton"]);
      backend.fake.world.retireSharedLink();
      await store(page, () => globalThis.__matTest.store.checkRev());
      await until(() => visible(page, "#gate"), "the no-key screen shows");
      assert.deepEqual(await matKeys(page), ["mat.how"]);
      assert.equal(await drawsTrip(page), false);
    },
  },
  {
    name: "Forget this phone: the row asks once more in itself, then takes everything off and shows the no-key screen",
    async run({ page }) {
      await ready(page, { own: "Mo" });
      await openYou(page);
      const ids = await page.evaluate(() => [...document.querySelectorAll("#you .set > *")].map((e) => e.id).filter(Boolean));
      assert.equal(ids.at(-1), "setForget", "the last row");
      assert.equal(await text(page, "#setForget > span"), "Forget this phoneTakes the trip and your link off this phone");
      assert.equal(await text(page, "#setForgetV"), "Forget");
      await page.dispatchEvent("#setForget", "click");
      assert.equal(await text(page, "#setForgetV"), "Tap again");
      assert.equal(await text(page, "#setForgetS"), "Tap again to take everything off this phone");
      assert.ok((await matKeys(page)).includes("mat.key"), "nothing is forgotten on the first tap");
      // Left alone, the row goes back to how it was.
      await page.clock.fastForward(5100);
      assert.equal(await text(page, "#setForgetV"), "Forget");
      assert.ok((await matKeys(page)).includes("mat.cache"));

      await page.dispatchEvent("#setForget", "click");
      await page.dispatchEvent("#setForget", "click");
      await until(() => visible(page, "#gate"), "the no-key screen shows");
      // The no-key screen (over everything) shows at once; Settings closes once
      // the pictures, the offline copy and the worker are gone, the end of Forget.
      await atRest(page, "#you", { open: false, message: "Settings closed" });
      assert.equal(await text(page, "#gate p"), "Nothing of the trip is on this phone yet. Open your MAT link from your email again, or paste it here.");
      assert.deepEqual(await matKeys(page), []);
      assert.equal(await drawsTrip(page), false);
      await page.reload();
      await until(() => visible(page, "#gate"), "still no trip after a reload");
      assert.equal(await drawsTrip(page), false);
    },
  },
  {
    name: "an old phone with a queued line whose link is then replaced: the line is kept, and goes out as that person once the new link is pasted",
    async run({ page }) {
      const backend = await ready(page, { own: "Ajen" });
      backend.failWith = "network";
      await store(page, () => {
        const s = globalThis.__matTest.store;
        s.addExpense({ day: "2026-12-12", title: "Queued taxi", amount: 3000, currency: "JPY", paidBy: "Ajen", split: ["Mo", "Ajen", "Trenton"], splitMode: "equal", splitVals: [], note: "", kind: "" });
        return s.idle();
      });
      assert.equal(await store(page, () => JSON.parse(localStorage.getItem("mat.queue") || "[]").length), 1);
      backend.failWith = null;
      backend.fake.logged.length = 0;
      backend.fake.world.newLinkForPerson2();
      const fresh = /#k=([0-9a-f]{64})$/.exec(backend.fake.logged.find((l) => l.startsWith("Ajen’s link")))[1];
      await store(page, () => globalThis.__matTest.store.flush());
      await until(() => visible(page, "#gate"), "the no-key screen shows");
      assert.equal(await text(page, "#gate p"), "That trip link didn’t work. Ask for the current one. The trip was taken off this phone. Your unsent line is kept: it goes out once you open your new link.");
      assert.deepEqual(await matKeys(page), ["mat.how", "mat.queue"]);
      assert.equal(backend.fake.tables.Expenses.some((e) => e.title === "Queued taxi"), false);

      await page.fill("#keyPaste", "https://example.test/mat/#k=" + fresh);
      await page.dispatchEvent("#keyGo", "click");
      await until(() => backend.fake.tables.Expenses.some((e) => e.title === "Queued taxi"), "the kept line is sent");
      assert.equal(backend.fake.tables.Expenses.find((e) => e.title === "Queued taxi").added_by, "Ajen");
      await until(() => page.evaluate(() => globalThis.__matTest.store.state.personal === true && globalThis.__matTest.store.state.me === "Ajen"), "the phone is Ajen again");
      await until(async () => !(await visible(page, "#gate")), "the trip is back");
      assert.equal(await page.evaluate(() => (localStorage.getItem("mat.key") || "").length), 64);
    },
  },
  {
    name: "the release check's read-only key: the phone starts, the trip's day count shows, nothing is written",
    async run({ page }) {
      const backend = await open(page, { seed: WITH_PLAN, nowMs: NOON12, tab: "days", key: "test-check-key", me: null });
      await expectText(page, "#dayCount", /^Day 3 of 11/);
      assert.equal(await store(page, () => globalThis.__matTest.store.state.me), null);
      const writes = backend.requests.filter((r) => !["load", "rev", "history"].includes(r.action));
      assert.deepEqual(writes.map((r) => r.action), [], "the start asks for nothing the check key may not have");
    },
  },
  {
    name: "fix round 1, C1: an old Home Screen icon carrying the shared key, on a phone that holds its own link, opened again and again before and after retirement, stays on its own link",
    async run({ page }) {
      const backend = await ready(page, { own: "Ajen", hash: "#k=test-key" });
      const own = backend.ownKeys.Ajen;
      const onOwn = async (why) => {
        await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.personal === true && globalThis.__matTest.store.state.me === "Ajen"), why);
        assert.equal(await page.evaluate(() => localStorage.getItem("mat.key")), own, why + ": the stored key is unchanged");
        assert.equal(await page.evaluate(() => location.hash), "", why + ": the address key is taken out");
        assert.equal(await visible(page, "#gate"), false, why);
        assert.ok((await matKeys(page)).includes("mat.cache"), why + ": nothing wiped");
      };
      await onOwn("first open");
      for (let i = 0; i < 2; i++) {
        await page.goto("about:blank"); // a cold launch: a new page load, not a hash change
        await page.goto(ORIGIN + "/#k=test-key");
        await onOwn("opened again " + (i + 1));
      }
      for (const n of ["Mo", "Trenton"]) backend.fake.personKey(n);
      opened(backend.fake, ["Mo", "Ajen", "Trenton"]);
      backend.fake.world.retireSharedLink();
      for (let i = 0; i < 3; i++) {
        await page.goto("about:blank"); // a cold launch: a new page load, not a hash change
        await page.goto(ORIGIN + "/#k=test-key");
        await onOwn("after retirement " + (i + 1));
        await expectText(page, "#ubarT", "That link didn’t work. This phone stays on the link it already had.");
        assert.equal(await drawsTrip(page), true);
      }
    },
  },
  {
    name: "fix round 1: Forget this phone's second line says how many entries not sent yet will be lost",
    async run({ page }) {
      const backend = await ready(page, { own: "Mo" });
      backend.failWith = "network";
      await store(page, () => {
        const s = globalThis.__matTest.store;
        for (const title of ["One", "Two", "Three"]) s.addExpense({ day: "2026-12-12", title, amount: 1000, currency: "JPY", paidBy: "Mo", split: ["Mo", "Ajen"], splitMode: "equal", splitVals: [], note: "", kind: "" });
        return s.idle();
      });
      await openYou(page);
      await page.dispatchEvent("#setForget", "click");
      assert.equal(await text(page, "#setForgetS"), "Tap again to take everything off this phone. 3 entries not sent yet will be lost.");
    },
  },
  {
    name: "wave C2 V-1, V-2: a link pasted while Forget is still finishing (IndexedDB not answering) is kept after it; Forget ends by itself",
    async run({ page }) {
      const backend = await ready(page, { own: "Mo" });
      // A phone whose IndexedDB never lists its databases.
      await page.evaluate(() => {
        indexedDB.databases = () => new Promise(() => {});
      });
      await openYou(page);
      await page.dispatchEvent("#setForget", "click");
      await page.dispatchEvent("#setForget", "click");
      await until(() => visible(page, "#gate"), "the no-key screen shows");
      assert.equal(await text(page, "#setForgetV"), "Forgetting…");
      const fresh = backend.fake.personKey("Mo");
      await page.fill("#keyPaste", "https://example.test/mat/#k=" + fresh);
      await page.dispatchEvent("#keyGo", "click");
      assert.equal(await store(page, () => localStorage.getItem("mat.key")), null, "not kept while Forget is still clearing");
      // The listing is given up on after 3 seconds; then the pasted link is kept and opens.
      // (The page's clock is paused: moved on in steps until Forget's own limit has passed.)
      let moved = 0;
      await until(async () => {
        if ((await text(page, "#setForgetV")) !== "Forgetting…") return true;
        await page.clock.fastForward(500);
        moved += 500;
        return false;
      }, "Forget ends by itself");
      assert.ok(moved >= 3000, "it waited for the listing up to its limit: " + moved);
      await atRest(page, "#you", { open: false, message: "Forget ended and Settings closed" });
      await until(async () => !(await visible(page, "#gate")), "the trip opens on the pasted link");
      assert.equal(await store(page, () => localStorage.getItem("mat.key")), fresh, "the pasted link stays on the phone");
      assert.ok((await matKeys(page)).includes("mat.cache"));
      assert.equal(await text(page, "#setForgetV"), "Forget");
    },
  },
  {
    name: "wave C2 V-4: a start with no key deletes ticket pictures left on the phone",
    async run({ page }) {
      await ready(page);
      const has = () => page.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === "mat-tickets"));
      await until(has, "the ticket keep is open");
      // A picture left behind (a refusal whose deletion never finished), and no key any more.
      await page.evaluate(() => new Promise((done) => {
        const r = indexedDB.open("mat-tickets", 1);
        r.onsuccess = () => {
          const tx = r.result.transaction("pics", "readwrite");
          tx.objectStore("pics").put({ type: "image/png", bytes: new ArrayBuffer(4) }, "left0001");
          tx.oncomplete = () => {
            r.result.close();
            done();
          };
        };
      }));
      await page.evaluate(() => {
        for (const k of Object.keys(localStorage)) if (k.startsWith("mat.")) localStorage.removeItem(k);
      });
      await page.reload();
      await until(() => visible(page, "#gate"), "the no-key screen");
      await until(async () => !(await has()), "the ticket keep is deleted");
    },
  },
  {
    name: "wave C2 fix round 1: another person's link opens at once; Ajen's unsent line is held, never written as Trenton; the bar and You's Forget row say so; Ajen's own link sends it",
    async run({ page }) {
      const backend = await ready(page, { own: "Ajen" });
      const ajen = backend.ownKeys.Ajen;
      backend.failWith = "network";
      await store(page, () => {
        const s = globalThis.__matTest.store;
        s.addExpense({ day: "2026-12-12", title: "Held taxi", amount: 3000, currency: "JPY", paidBy: "Ajen", split: ["Mo", "Ajen", "Trenton"], splitMode: "equal", splitVals: [], note: "", kind: "" });
        return s.idle();
      });
      backend.failWith = null;
      // Not Mo: the owner's phone does not take a friend's link (issue 92, links.e2e.cjs).
      const trenton = backend.fake.personKey("Trenton");
      const adds = () => backend.requests.filter((r) => r.action === "addExpense").length;
      const addsBefore = adds();
      await page.goto("about:blank");
      await page.goto(ORIGIN + "/#k=" + trenton);
      await until(() => page.evaluate(() => globalThis.__matTest && globalThis.__matTest.store.state.me === "Trenton"), "the phone is Trenton at once");
      await expectText(page, "#ubarT", "1 line by Ajen is kept on this phone, not sent. You → Forget this phone drops it.");
      await store(page, () => globalThis.__matTest.store.idle());
      assert.equal(backend.fake.tables.Expenses.some((e) => e.title === "Held taxi"), false, "never written as Trenton");
      assert.equal(adds(), addsBefore, "never sent under Trenton's link");
      await openYou(page);
      assert.equal(await text(page, "#setForgetS"), "Takes the trip and your link off this phone. 1 line by Ajen is kept on this phone, not sent.");
      await page.keyboard.press("Escape");
      // Ajen's own link opened on this phone again: it goes out, as Ajen.
      await page.goto("about:blank");
      await page.goto(ORIGIN + "/#k=" + ajen);
      await until(() => backend.fake.tables.Expenses.some((e) => e.title === "Held taxi"), "the held line is sent under Ajen's link");
      assert.equal(backend.fake.tables.Expenses.find((e) => e.title === "Held taxi").added_by, "Ajen");
      // Sent: the bar no longer says it is kept, not sent (the page's clock stands still, so it did not just time out).
      await until(async () => !(await visible(page, "#ubar")) || !/not sent/.test(await text(page, "#ubarT")), "the bar takes it back");
    },
  },
];
