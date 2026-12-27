// The optional section from locked files on a host (js/wrappedkeep.js, js/wrappedlock.js): the same page and the same
// cards, its videos ready before a tap, and the Sheets for whatever the host will not give. Made-up content
// (tests/fixtures/wrapped/), locked as the owner's tool does it and served from memory under a made-up path.
//
// The page's clock is paused (helpers.cjs open): `soon` moves it on.

const assert = require("node:assert/strict");
const { ownKey, until, atRest } = require("./helpers.cjs");
const { areHere, atEase, cachesLeft, ends, getAll, kept, leaveVault, made, marksOf, namesOf, offline, opened, out, phone, plays, soon, started, stored, threeMade, toPage, vaultLeft, watch, way, words } = require("./wrappedlockedkit.cjs");

// What is on the screen, when nothing of it is still to come. Two things made two pictures of the same page differ on a
// slow machine (GitHub, 2026-12-26): the page can play before the recap's own picture is in ("whole" is about the video);
// and Chrome, when pictures come one by one, paints only their part again, which leaves the round corners of a card a
// shade off (10 pixels). So: all pictures in, and hidden for one picture, so that all of it is painted at once. The fades
// over first (.view, css/base.css: real time, not the page's clock): hidden in the middle of one, WebKit showed both screens.
const drawn = async (page, card = false) => {
  await soon(page, (card) => {
    globalThis.__pictures = [...(card ? document.getElementById("wrapCards").shadowRoot.querySelectorAll(".card.on img") : document.querySelectorAll("#vWrapped img"))];
    return document.fonts.status === "loaded" && globalThis.__pictures.every((n) => !n.hidden && n.complete && n.naturalWidth > 0);
  }, "all of its pictures are in", card);
  await page.evaluate(() => Promise.all(globalThis.__pictures.map((n) => n.decode())).then(() => {}));
  const still = (message) => until(() => page.evaluate(() => !document.getAnimations().some((a) => a.playState === "running" && a.timeline === document.timeline && a.effect.getTiming().iterations !== Infinity)), message);
  await still("its fades are over");
  const shoot = () => page.screenshot({ animations: "disabled" });
  const hide = (yes) => page.evaluate((yes) => { document.documentElement.style.visibility = yes ? "hidden" : ""; }, yes);
  let none = null;
  if (!card) { // the cards are drawn whole when they open, and stay visible in one that is hidden
    await hide(true);
    none = await shoot();
    await hide(false);
    await still("nothing moves");
  }
  // WebKit may still give the picture from before: one that is there, twice the same.
  let last = none;
  return until(async () => {
    const now = await shoot();
    const was = last;
    last = now;
    return !(none && now.equals(none)) && !!was && now.equals(was) && now;
  }, "it is painted", 15000);
};
// To the pixel, but for 1 of 255 in a colour: WebKit does not round the bar's shading the same each time it draws it. Those
// are counted and said. If more: how many differ, and where; and the runner keeps both pictures.
const same = async (page, [one, other], what) => {
  if (one.equals(other)) return;
  const { far, near } = await page.evaluate(async (both) => {
    const [a, b] = await Promise.all(both.map(async (text) => {
      const pic = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (c) => c.charCodeAt(0))]));
      const g = Object.assign(document.createElement("canvas"), { width: pic.width, height: pic.height }).getContext("2d");
      g.drawImage(pic, 0, 0);
      return g.getImageData(0, 0, pic.width, pic.height);
    }));
    if (a.width !== b.width || a.height !== b.height) return { far: "another size", near: 0 };
    const [xs, ys] = [[], []];
    let near = 0;
    for (let i = 0; i < a.data.length; i += 4) {
      const off = Math.max(...[0, 1, 2].map((k) => Math.abs(a.data[i + k] - b.data[i + k])));
      if (off === 1) near++;
      if (off <= 1) continue;
      xs.push((i / 4) % a.width);
      ys.push(Math.floor(i / 4 / a.width));
    }
    const ends = (all) => all.reduce(([lo, hi], n) => [Math.min(lo, n), Math.max(hi, n)], [Infinity, -1]).join(" to ");
    return { far: xs.length && xs.length + " pixels, x " + ends(xs) + ", y " + ends(ys), near };
  }, [one, other].map((png) => png.toString("base64")));
  const also = near + " pixels off by 1 of 255";
  if (!far) {
    if (near) console.log("      (" + what + ": " + also + ")");
    return;
  }
  throw Object.assign(new Error(what + " looks different with a lock: " + far + "; " + also), { pictures: { [what + " with a lock"]: one, [what + " without"]: other } });
};
module.exports = [
  {
    name: "the first visit: nothing of it is asked of the Sheets, the page and a card look to the pixel as without a lock, and the first video plays into the cards",
    timeout: 50000, // two phones, and a video in real time
    async run({ page, newPhone }) {
      const { w, host } = await phone(page);
      const other = await newPhone();
      await phone(other, { lock: false });
      const shots = [];
      for (const p of [page, other]) {
        await toPage(p);
        await soon(p, () => ["whole", "cards", "video", "c02"].every((what) => globalThis.__matTest.wrappedWay.standing(what).ready), "it can all play");
        await p.clock.runFor(3000);
        const page1 = await drawn(p);
        await p.click(way("whole"));
        await opened(p);
        await soon(p, () => !!globalThis.__matTest.wrapped.state(), "the cards");
        await p.clock.runFor(5000);
        shots.push([page1, await drawn(p, true)]);
        await out(p);
      }
      await same(page, [shots[0][0], shots[1][0]], "its page");
      await same(page, [shots[0][1], shots[1][1]], "its first card");
      assert.equal(w.asked("wrappedPieces"), 0);
      assert.ok(host.log.length > 0 && host.log.length === new Set(host.log).size, "no file is fetched twice");
      await watch(page, "video");
      await ends(page);
    },
  },
  {
    name: "a later visit with the host silent: only the key is asked for, and everything plays from the phone",
    keeps: true,
    async run({ page }) {
      const { w, host } = await phone(page);
      await getAll(page, host);
      host.answer = () => new Promise(() => {});
      const [files, asked] = [host.log.length, w.asked()];
      await page.reload();
      await started(page);
      await toPage(page);
      for (const what of ["video", "c02", "extra"]) {
        // Its first two files have to be read and unlocked before it can play. A tap in that moment waits, and says so
        // rightly (GitHub, 2026-12-26, a slow one); once they are read, none does, and the host is silent all along.
        await soon(page, (what) => globalThis.__matTest.wrappedWay.standing(what).ready, what + " can play from the phone", what);
        await watch(page, what);
        await out(page);
      }
      assert.equal(host.log.length, files, "nothing was asked of the host");
      assert.deepEqual([w.log.slice(asked).filter((r) => r.action === "wrappedPieces").length], [0]);
      assert.equal(await page.evaluate(() => globalThis.__waited), false);
    },
  },
  {
    name: "on its page three players are ready with their openings before any tap; a tap plays that one in its own task, with sound, and nobody was told to wait",
    async run({ page }) {
      await phone(page);
      await toPage(page);
      for (const what of ["video", "extra", "c02"]) {
        await threeMade(page);
        assert.deepEqual((await made(page)).map(([x]) => x).sort(), ["c02", "extra", "video"]);
        const box = await page.evaluate(() => ({ shut: document.getElementById("wrapped").hidden, seen: [...document.querySelectorAll("video")].filter((v) => v.getClientRects().length).length }));
        assert.deepEqual(box, { shut: true, seen: 0 }, "out of sight");
        await page.evaluate((what) => {
          globalThis.__plays.length = 0;
          globalThis.__mine = globalThis.__matTest.wrapped.made().find((x) => x.what === what).video;
        }, what);
        await page.click(way(what));
        const first = await page.evaluate(() => { const [p] = globalThis.__plays; return p && { mine: p.v === globalThis.__mine, inTap: p.inTap, muted: p.muted }; });
        assert.deepEqual(first, { mine: true, inTap: true, muted: false }, what);
        await plays(page, what + " plays");
        assert.equal(await page.evaluate(() => document.querySelectorAll("#wrapFrame video").length && document.querySelector("#wrapFrame video") === globalThis.__mine), true, "the same player");
        await out(page);
      }
      assert.equal(await page.evaluate(() => globalThis.__waited), false);
      // Off its page none of them is left; back on it they are there again.
      await page.click('#nav button[data-tab="days"]');
      await soon(page, () => globalThis.__matTest.wrapped.made().length === 0 && !document.querySelector("video"), "they are gone with the page");
      await page.click("#wrappedBtn");
      await threeMade(page);
    },
  },
  {
    name: "tapped before its opening is here: Getting ready, and it opens by itself with sound; without the key there is no button and no player",
    async run({ page }) {
      let go;
      let key;
      const files = new Promise((r) => (go = r));
      const answer = new Promise((r) => (key = r));
      // The gate is there before the page is: WebKit may have the list by the time phone() is through.
      const { host } = await phone(page, { answer: () => files.then(() => undefined), gate: async ({ action }) => { if (action === "wrapped") await answer; } });
      await toPage(page);
      await page.clock.runFor(1000);
      // Counted in the page: an assertion that fails on an element of Playwright's writes out all of Playwright for its message
      // (4 GB in 10 s, until the Mac kills the run).
      assert.deepEqual([host.log.length, await page.evaluate((c02) => [document.querySelectorAll("video").length, document.querySelectorAll(c02).length], way("c02"))], [0, [0, 0]]);
      key();
      await soon(page, () => /Paper film/.test(document.querySelector('#vWrapped .ww-b[data-what="video"]')?.getAttribute("aria-label")), "its list is here");
      await page.click(way("video"));
      assert.match(await words(page, "video"), /Getting ready/);
      go();
      await opened(page, "by itself");
      await plays(page);
    },
  },
  {
    name: "the host has none of its files: everything comes from the Sheets and plays, and nothing says so",
    async run({ page }) {
      const { w, host } = await phone(page, { none: true });
      await toPage(page);
      await watch(page, "video");
      await ends(page);
      await out(page);
      await watch(page, "c02");
      const asked = await page.evaluate(() => globalThis.__asked);
      assert.ok(asked >= 3 && asked <= 10 && host.log.length === 0, "it is left alone after a few: " + asked);
      assert.ok(w.asked("wrappedPieces") > 0);
      assert.deepEqual(await kept(page), [0]);
    },
  },
  {
    name: "one file on the host is not what it was: that part comes from the Sheets, the video plays to its end, and the changed file is not kept",
    async run({ page }) {
      let known;
      const armed = new Promise((done) => (known = done)); // the host answers nothing before it is known which file is bad
      const { w, host } = await phone(page, { answer: (name) => armed.then(() => host.answer(name)) });
      const nameOf = await namesOf(host, w);
      const bad = await nameOf(w.live.pack.video.id, 2);
      host.answer = (name) => {
        if (name !== bad) return undefined;
        const other = Buffer.from(host.files.get(name));
        other[1000] ^= 1;
        return other;
      };
      known();
      await toPage(page);
      await watch(page, "video");
      await ends(page);
      const wants = w.log.flatMap((r) => r.args.want || []);
      assert.deepEqual(wants.map(([id]) => id).filter((id, i, all) => all.indexOf(id) === i), [w.live.pack.video.id]);
      assert.ok(wants.length <= 2, JSON.stringify(wants));
      assert.equal(host.log.filter((url) => url.endsWith(bad)).length, 2, "asked once more, no oftener");
      assert.equal(await page.evaluate(async (bad) => { for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) if (r.url.endsWith(bad)) return true; return false; }, bad), false);
    },
  },
  ...[
    ["signed out", async (page) => {
      await page.click(".view.is-active .set-seal, #youBtn");
      await atRest(page, "#you");
      await page.dispatchEvent("#setForget", "click");
      await page.dispatchEvent("#setForget", "click");
      await until(() => page.evaluate(() => !document.getElementById("gate").hidden), "the phone is signed out");
    }],
    ["another link takes the phone", async (page, { backend, host }) => {
      await atEase(page, host);
      await page.evaluate((key) => history.replaceState(null, "", "#k=" + key), ownKey(backend, "Tess"));
      backend.wrapped.gate = () => new Promise(() => {}); // before anything has answered
      await page.reload();
    }],
    ["switched off", async (page, { w }) => {
      w.to = "off";
      await page.evaluate(() => globalThis.__matTest.store.refresh());
    }],
    ["the lock is turned off", async (page, { w, host }) => {
      await atEase(page, host);
      await w.turn("off");
      await page.reload();
      await started(page);
      await page.click("#wrappedBtn");
    }],
  ].map(([how, does]) => ({
    name: how + ": none of its files is left on the phone",
    keeps: true,
    async run({ page }) {
      const got = await phone(page, { own: how.startsWith("another") ? "Aron" : "Mika" }); // the owner's phone stays the owner's
      await toPage(page);
      await until(async () => { await page.clock.runFor(100); return (await kept(page))[0] > 4; }, "some are kept", 15000);
      await does(page, got);
      await until(async () => { await page.clock.runFor(100); return (await cachesLeft(page)).length === 0; }, "no cache of it is left", 15000);
      await page.clock.runFor(3000);
      assert.deepEqual(await cachesLeft(page), [], "nor does one come back");
    },
  })),
  {
    name: "files a cut-short clean-up left are gone at a start with no link, and when a link is taken on: from the address, or pasted",
    keeps: true,
    async run({ page }) {
      const { backend } = await phone(page, { own: "Aron" });
      backend.wrapped.gate = () => new Promise(() => {}); // the section's own answer does not clean up here
      const leave = () => page.evaluate(async () => { await (await caches.open("mat-wl-0123456789ab")).put("/paper-boat/" + "0".repeat(32), new Response("x")); });
      const gone = (message) => until(async () => { await page.clock.runFor(100); return (await cachesLeft(page)).length === 0 && JSON.stringify(await vaultLeft(page)) === "[null,false]"; }, message, 6000);
      for (const flag of [true, false]) {
        await page.evaluate(() => localStorage.clear());
        await leave();
        await leaveVault(page, flag);
        await page.reload();
        await until(() => page.evaluate(() => !!document.getElementById("keyPaste")?.getClientRects().length), "it asks for a link");
        await gone("gone at a start with no link");
      }
      await page.evaluate(() => localStorage.clear());
      await leave();
      await page.reload();
      await until(() => page.evaluate(() => !!document.getElementById("keyPaste")?.getClientRects().length), "it asks for a link");
      await gone("gone at a start with no link");
      await leave();
      await leaveVault(page, true);
      const link = "#k=" + ownKey(backend, "Tess");
      await page.fill("#keyPaste", "https://app.test/" + link);
      await page.keyboard.press("Enter");
      await started(page);
      await gone("gone when a link is pasted");
      for (const flag of [true, false]) {
        await page.evaluate(() => localStorage.clear());
        await leave();
        await leaveVault(page, flag);
        await page.evaluate((link) => history.replaceState(null, "", link), link);
        await page.reload();
        await started(page);
        await gone("gone at a start from a link");
      }
    },
  },
  {
    name: "no key that can be read is on the phone: not in its storages, its databases, its caches, its page or an address; and what is kept cannot be read",
    async run({ page }) {
      const { host, w, backend } = await phone(page);
      const said = [];
      page.on("console", (m) => said.push(m.text()));
      await getAll(page, host);
      await until(async () => (await vaultLeft(page))[0] === "1", "what opens them is kept");
      const { data, keys } = await stored(page);
      const marks = marksOf({ w, host, link: ownKey(backend, "Mika"), who: "Mika" });
      const all = [...data, ...said, ...host.log];
      assert.ok(data.some((x) => x.startsWith("mat-wl-")), "the kept files were looked at");
      for (const mark of marks.keys) assert.equal(all.findIndex((x) => x.includes(mark)), -1, "a key was found");
      assert.deepEqual(keys, [1, 2, 3].map(() => ["mat-wv", false, "refused", "refused"]), "a key object can't be taken out");
      // Nor a word of it where it keeps things itself. A kept file's address and its cache's name do hold the path and the version.
      const own = data.filter((x) => x.startsWith("database mat-wv ") || x.startsWith("storage mat.wrapped") || x.startsWith("mat-wl-"));
      assert.ok(own.some((x) => x.includes("a key object")) && own.some((x) => x.startsWith("storage mat.wrappedVault 1")));
      // (In megabytes of random bytes a word of four letters turns up by chance: there only the longer ones are looked for.)
      for (const mark of marks.words) for (const x of own) if (mark.length > 6 || !x.startsWith("mat-wl-")) assert.equal(x.replace(/^mat-wl-[0-9a-f]{12} \S+/, "").includes(mark), false, mark);
      // Nor any 32 bytes in a row of what it shows.
      for (const [id, bytes] of Object.entries(w.live.assets)) {
        const some = bytes.subarray(Math.floor(bytes.length / 3), Math.floor(bytes.length / 3) + 32);
        if (new Set(some).size > 8) assert.equal(data.findIndex((x) => x.startsWith("mat-wl-") && x.includes(some.toString("latin1"))), -1, id);
      }
    },
  },
  {
    name: "the signal goes once the key is here: what is kept plays; what is not says No signal, and opens when it is back",
    async run({ page }) {
      const { w, host } = await phone(page);
      const nameOf = await namesOf(host, w);
      const { extra } = w.live.pack;
      const held = new Set(await Promise.all([0, 1, 2, 3, 4, 5, 6].map((n) => nameOf(extra.id, n))));
      let go;
      const shut = new Promise((r) => (go = r));
      host.answer = (name) => (held.has(name) ? shut.then(() => undefined) : undefined);
      await toPage(page);
      await areHere(page, ["video", "c02"], "these are here");
      w.gate = () => "network";
      await offline(page, true);
      await page.evaluate(() => { globalThis.__host = "cut"; dispatchEvent(new Event("cut")); });
      await watch(page, "c02");
      await out(page);
      await page.click(way("extra"));
      await soon(page, (at) => [...document.querySelectorAll(at + " :is(small,.ww-go)")].some((n) => !n.hidden && n.textContent === "No signal"), "it says so", way("extra"));
      go();
      w.gate = null;
      await page.evaluate(() => (globalThis.__host = ""));
      await offline(page, false);
      await opened(page, "by itself");
      await plays(page);
      assert.equal(w.asked("wrappedPieces"), 0, "from the host still");
    },
  },
  {
    name: "a phone that will keep nothing: it plays all the same, and nothing is said",
    async run({ page }) {
      await page.addInitScript(() => { Cache.prototype.put = () => Promise.reject(new DOMException("full", "QuotaExceededError")); });
      const { w } = await phone(page);
      await toPage(page);
      await watch(page, "video");
      await ends(page);
      assert.deepEqual([await kept(page), w.asked("wrappedPieces")], [[0], 0]);
    },
  },
  {
    name: "it says it plays and stands still, as from the Home Screen of iOS 26.0: built anew on the same player, once, and it plays",
    async run({ page }) {
      await phone(page);
      await toPage(page);
      await threeMade(page);
      await page.evaluate(() => {
        const { video } = globalThis.__matTest.wrapped.made().find((x) => x.what === "video");
        globalThis.__mine = video;
        globalThis.__sources = [];
        const now = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
        const first = video.getAttribute("src");
        // Its first source never moves.
        Object.defineProperty(video, "currentTime", { configurable: true, get() { return this.getAttribute("src") === first ? 0 : now.get.call(this); }, set(x) { now.set.call(this, x); } });
        new MutationObserver(() => globalThis.__sources.push(video.getAttribute("src"))).observe(video, { attributes: true, attributeFilter: ["src"] });
      });
      await page.click(way("video"));
      await plays(page);
      const is = await page.evaluate(() => ({ same: document.querySelector("#wrapFrame video") === globalThis.__mine, times: new Set(globalThis.__sources.filter(Boolean)).size }));
      assert.deepEqual(is, { same: true, times: 1 });
      await ends(page);
    },
  },
  {
    name: "the browser throws a player's source away before the tap, or will not open one: that player goes, a tap plays all the same",
    async run({ page }) {
      await phone(page);
      await toPage(page);
      await threeMade(page);
      await page.evaluate(() => { const { video } = globalThis.__matTest.wrapped.made().find((x) => x.what === "video"); video.removeAttribute("src"); video.load(); });
      await soon(page, () => !globalThis.__matTest.wrapped.made().some((x) => x.what === "video"), "it is gone");
      assert.ok((await made(page)).length <= 2);
      await watch(page, "video");
      await ends(page);
      await out(page);
      await watch(page, "extra");
    },
  },
  {
    name: "a look-only link: nothing is asked of the host and nothing made ready before a tap; then it plays",
    async run({ page }) {
      const { w, host } = await phone(page, { viewer: "Nana" });
      const slip = "#wrappedSlip";
      await soon(page, () => document.querySelectorAll("#wrappedSlip .ww-b").length > 1 && /cards/.test(document.querySelector("#wrappedSlip small").textContent), "the slip");
      await page.clock.runFor(5000);
      assert.deepEqual([host.log.length, await made(page), await page.evaluate(() => document.querySelectorAll("video").length)], [0, [], 0]);
      await page.click(way("c02", slip));
      await opened(page);
      await plays(page);
      assert.equal(w.asked("wrappedPieces"), 0);
    },
  },
];
