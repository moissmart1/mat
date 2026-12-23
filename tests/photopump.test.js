/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Photo Desk's upload queue (js/photos.js createPhotoDesk) with a
// stand-in api, the real keep over an IndexedDB stand-in, and timers the
// test moves: one shot in flight, oldest first; nothing leaves the phone's
// list before the backend says ok; a timeout or a server error keeps it and
// backs off; the same id is sent again; a refusal is kept as refused and
// not sent again; photo_off pauses; it waits while the store is busy; a
// viewer's phone never starts it; a shot added with no signal goes once
// the signal is back. Pictures are made-up text.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPhotoDesk, BACKOFF_MS, UPLOAD_TIMEOUT_MS, QUIET_ASK_MS, BACKGROUND_WAIT_MS, PHOTO_BACKGROUND_ACTIONS } from "../js/photos.js";
import { createPhotoKeep } from "../js/photokeep.js";
import { fakePhotoIDB } from "./photo-idb.mjs";

const FRAMES = [
  { n: 1, date: "2037-12-12", daily: false, line: "A cat on a wall" },
  { n: 2, date: "2037-12-12", daily: false, line: "Something blue" },
];
const fail = (code, message = "test") => Object.assign(new Error(message), { code });
const tick = async (n = 20) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};

// answers: action -> (args, opts) => value | Promise | throws.
// held: undefined leaves isHeld out (everything busy holds, the old rule); a boolean passes isHeld.
function world({ answers = {}, online = true, network = false, busy = false, held, viewer = false, idb = fakePhotoIDB(), locks = null } = {}) {
  const w = { online, network, busy, held, viewer, visible: true, contact: 0, t: Date.parse("2037-12-12T04:00:00Z"), calls: [], timers: [], hold: null };
  const api = async (action, args = {}, opts = {}) => {
    w.calls.push({ action, args, opts });
    if (!w.online) throw fail("network");
    if (answers[action]) return answers[action](args, opts);
    if (action === "photos") return { data: { mark: "m1", frames: FRAMES, photos: [] } };
    if (action === "addPhoto") {
      if (w.hold) await w.hold;
      const p = args.photo;
      return { data: { photo: { id: p.id, frame: p.frame, by: "Mika", at: "2037-12-12T04:00:00.000Z", w: p.w, h: p.h } } };
    }
    return { data: {} };
  };
  w.keep = createPhotoKeep({ indexedDB: idb });
  w.idb = idb;
  let seq = 0;
  w.desk = createPhotoDesk({
    api,
    keep: w.keep,
    getMe: () => "Mika",
    isViewer: () => w.viewer,
    isOnline: () => w.online,
    hasNetwork: () => w.network,
    isBusy: () => w.busy,
    isHeld: held === undefined ? undefined : () => w.held,
    isVisible: () => w.visible,
    lastContact: () => w.contact,
    now: () => w.t,
    locks,
    shrink: async () => ({ w: 1080, h: 810, data: "/9j/" + "A".repeat(96), thumb: "/9j/" + "B".repeat(16) }),
    setTimer: (fn, ms) => {
      const t = { fn, at: w.t + ms, id: ++seq };
      w.timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      w.timers = w.timers.filter((x) => x !== t);
    },
  });
  // Moves the clock and runs every timer now due.
  w.advance = async (ms) => {
    w.t += ms;
    for (;;) {
      const due = w.timers.filter((x) => x.at <= w.t);
      if (!due.length) break;
      w.timers = w.timers.filter((x) => x.at > w.t);
      for (const x of due) x.fn();
      await tick();
    }
    await tick();
  };
  w.adds = () => w.calls.filter((c) => c.action === "addPhoto");
  return w;
}

// Started, and opened once (the open desk asks for the index).
async function started(w) {
  await w.desk.start();
  // The index is never asked beside money (review, Dec 12): asked with nothing on its way.
  const [busy, held] = [w.busy, w.held];
  Object.assign(w, { busy: false, held: false });
  await w.desk.refresh();
  Object.assign(w, { busy, held });
  await tick();
  return w;
}
const file = () => new Blob(["x"]);
// The shots' ids in the order they were made (by time: the clock moves a second between them).
async function addShots(w, frame, k) {
  for (let i = 0; i < k; i++) {
    await w.desk.add(frame, [file()]);
    w.t += 1000;
  }
}

test("one shot in flight, oldest first; nothing leaves the list before the backend says ok", async () => {
  const w = await started(world());
  w.online = false;
  await addShots(w, 1, 2);
  await addShots(w, 2, 1);
  const ids = (await w.keep.outAll()).map((r) => r.id);
  assert.equal(ids.length, 3);
  let release;
  w.hold = new Promise((r) => (release = r));
  w.online = true;
  w.desk.nudge({ clearWait: true });
  await tick();
  assert.equal(w.adds().length, 1);
  assert.equal(w.adds()[0].args.photo.id, ids[0]);
  assert.equal(w.adds()[0].opts.timeoutMs, UPLOAD_TIMEOUT_MS);
  assert.equal(w.desk.model().photos.find((p) => p.id === ids[0]).state, "sending");
  assert.equal((await w.keep.outAll()).length, 3, "still all on the phone while the first is out");
  await w.advance(1000);
  assert.equal(w.adds().length, 1, "never two at once");
  release();
  await w.advance(0);
  await w.advance(0);
  await w.advance(0);
  assert.deepEqual(w.adds().map((c) => c.args.photo.id), ids);
  assert.equal((await w.keep.outAll()).length, 0);
  assert.equal(await w.keep.getFull(ids[0]), "/9j/" + "A".repeat(96));
  assert.deepEqual(w.desk.model().photos.map((p) => [p.id, p.state]), ids.map((id) => [id, "in"]));
});

test("a shot the backend has stays on the desk while the keep moves it (no blink between waiting and in)", async () => {
  const w = await started(world());
  let release;
  const held = new Promise((r) => (release = r));
  const confirm = w.keep.confirm.bind(w.keep);
  w.keep.confirm = async (id) => {
    await held;
    return confirm(id);
  };
  await w.desk.add(1, [file()]);
  await tick();
  assert.equal(w.adds().length, 1);
  assert.deepEqual(w.desk.model().photos.map((p) => p.state), ["in"], "in the index while the keep is still moving it");
  release();
  await w.advance(0);
  assert.deepEqual(w.desk.model().photos.map((p) => p.state), ["in"]);
  assert.equal((await w.keep.outAll()).length, 0);
});

test("a timeout or a server error keeps the shot and backs off 15 s, 60 s, 5 min, 10 min; the same id is sent again", async () => {
  let n = 0;
  const w = await started(world({ answers: { addPhoto: () => { n++; throw fail(n % 2 ? "network" : "server"); } } }));
  await w.desk.add(1, [file()]);
  await tick();
  assert.equal(w.adds().length, 1);
  const id = w.adds()[0].args.photo.id;
  let kept = await w.keep.getOut(id);
  assert.equal(kept.tries, 1);
  assert.equal(kept.next, w.t + BACKOFF_MS[0]);
  await w.advance(BACKOFF_MS[0] - 1);
  assert.equal(w.adds().length, 1);
  await w.advance(1);
  assert.equal(w.adds().length, 2);
  assert.equal(w.adds()[1].args.photo.id, id);
  kept = await w.keep.getOut(id);
  assert.equal(kept.tries, 2);
  assert.equal(kept.next, w.t + BACKOFF_MS[1]);
  await w.advance(BACKOFF_MS[1]);
  await w.advance(BACKOFF_MS[2]);
  await w.advance(BACKOFF_MS[3]);
  await w.advance(BACKOFF_MS[3]);
  assert.equal(w.adds().length, 6);
  assert.ok(w.adds().every((c) => c.args.photo.id === id));
  assert.equal((await w.keep.getOut(id)).state, "waiting");
});

test("a refusal is kept as refused with its words, never sent again on its own; Try again sends it", async () => {
  let refuse = true;
  const w = await started(world({ answers: { addPhoto: (a) => {
    if (refuse) throw fail("bad_input", "You have 3 shots on that frame. Remove one to add another.");
    return { data: { photo: { ...a.photo, by: "Mika", at: "t" } } };
  } } }));
  await w.desk.add(1, [file()]);
  await tick();
  const id = w.adds()[0].args.photo.id;
  const shot = w.desk.model().photos.find((p) => p.id === id);
  assert.equal(shot.state, "refused");
  assert.equal(shot.message, "You have 3 shots on that frame. Remove one to add another.");
  assert.equal((await w.keep.getOut(id)).state, "refused");
  await w.advance(60 * 60 * 1000);
  w.desk.nudge({ clearWait: true });
  await tick();
  assert.equal(w.adds().length, 1);
  refuse = false;
  await w.desk.retry(id);
  await tick();
  assert.equal(w.adds().length, 2);
  assert.equal(await w.keep.getOut(id), null);
  // Remove on a refused one takes it off the phone.
  refuse = true;
  await w.desk.add(2, [file()]);
  await tick();
  const second = w.adds()[2].args.photo.id;
  assert.equal((await w.desk.remove(second)).ok, true);
  assert.equal(await w.keep.getOut(second), null);
});

test("photo_off: the shot stays, the pump stops and the desk hides until photos answers again", async () => {
  let off = false;
  const w = await started(world({ answers: {
    addPhoto: (a) => {
      if (off) throw fail("photo_off");
      return { data: { photo: { ...a.photo, by: "Mika", at: "t" } } };
    },
    photos: () => {
      if (off) throw fail("photo_off");
      return { data: { mark: "m2", frames: FRAMES, photos: [] } };
    },
  } }));
  assert.equal(w.desk.available(), true);
  off = true;
  await w.desk.add(1, [file()]);
  await tick();
  assert.equal(w.adds().length, 1);
  assert.equal(w.desk.available(), false);
  const id = w.adds()[0].args.photo.id;
  assert.ok(await w.keep.getOut(id));
  await w.advance(30 * 60 * 1000);
  w.desk.nudge({ clearWait: true });
  await tick();
  assert.equal(w.adds().length, 1);
  off = false;
  await w.desk.refresh();
  await tick();
  assert.equal(w.desk.available(), true);
  assert.equal(w.adds().length, 2);
  assert.equal(await w.keep.getOut(id), null);
});

test("it waits while the store is busy (money, ticks, tickets first)", async () => {
  const w = await started(world({ busy: true }));
  await w.desk.add(1, [file()]);
  await w.advance(30000);
  assert.equal(w.adds().length, 0);
  w.busy = false;
  await w.advance(5000);
  assert.equal(w.adds().length, 1);
});

// Hotfix, Dec 12: on Wi-Fi a shot sat behind the phone's ticket picture
// downloads (busy, never held by money) and was never sent.
test("background work alone (ticket pictures downloading) holds a shot at most BACKGROUND_WAIT_MS; then it goes beside it", async () => {
  const w = await started(world({ busy: true, held: false }));
  await w.desk.add(1, [file()]);
  await w.advance(BACKGROUND_WAIT_MS - 5000);
  assert.equal(w.adds().length, 0, "it waits a little for the background work");
  await w.advance(10000);
  assert.equal(w.adds().length, 1, "then it goes, though the pictures are still downloading");
  assert.equal(w.desk.model().photos[0].state, "in");
});

test("money, a tick or a load on its way (held) holds a shot however long; it goes once that settles", async () => {
  const w = await started(world({ busy: true, held: true }));
  await w.desk.add(1, [file()]);
  await w.advance(5 * 60000);
  assert.equal(w.adds().length, 0);
  // Held by money for a while, then only background work: the wait starts again from there.
  w.held = false;
  // A second at a time, so every 4-second look runs on time.
  for (let i = 0; i < (BACKGROUND_WAIT_MS - 5000) / 1000; i++) await w.advance(1000);
  assert.equal(w.adds().length, 0);
  // Within BACKGROUND_WAIT_MS and two looks of the money settling.
  for (let i = 0; i < 13; i++) await w.advance(1000);
  assert.equal(w.adds().length, 1);
});

test("a waiting shot says why: offline only with no signal, queued online, failed with the reason and Retry", async () => {
  const w = await started(world({ busy: true, held: true }));
  await w.desk.add(1, [file()]);
  const one = () => w.desk.model().photos[0];
  assert.deepEqual([one().state, one().why], ["waiting", "queued"], "online and waiting its turn: never offline");
  w.online = false;
  assert.deepEqual([one().state, one().why], ["waiting", "offline"]);
  // It goes and the backend is busy: failed, with the backend's own sentence; it tries again by itself.
  let answer = () => {
    throw fail("busy", "The Photo Desk is busy just now. It tries again by itself.");
  };
  const w2 = await started(world({ answers: { addPhoto: (...a) => answer(...a) } }));
  await w2.desk.add(1, [file()]);
  await tick();
  const p = w2.desk.model().photos[0];
  assert.deepEqual([p.state, p.why, p.message], ["waiting", "failed", "The Photo Desk is busy just now. It tries again by itself."]);
  // A request that never came back: no signal until something answers
  // (iPhone audit, Dec 12); then, the phone having signal, a plain reason.
  answer = () => {
    throw fail("network");
  };
  await w2.desk.retry(p.id);
  await tick();
  assert.deepEqual([w2.desk.model().photos[0].why, w2.desk.model().photos[0].message], ["offline", "Couldn’t reach the Photo Desk."]);
  w2.t += 5000;
  w2.contact = w2.t; // the store's check answered
  assert.deepEqual([w2.desk.model().photos[0].why, w2.desk.model().photos[0].message], ["failed", "Couldn’t reach the Photo Desk."]);
  assert.equal(w2.adds().length, 2, "Retry sent it again at once, past its pause");
  answer = (args) => ({ data: { photo: { id: args.photo.id, frame: 1, by: "Mika", at: "2037-12-12T04:00:00.000Z", w: 1080, h: 810 } } });
  await w2.desk.retry(p.id);
  await tick();
  assert.equal(w2.desk.model().photos[0].state, "in");
});

// iPhone audit, Dec 12: a shot added just as the signal dropped said
// "Upload failed ... Retry" for seconds while the phone still called itself
// online. A try that got no answer is no signal at once; a refusal or a
// server error is never called no signal; any answer since ends it.
test("audit 1212: a shot whose try got no answer says offline at once, until the desk or the store hears an answer", async () => {
  let answer = () => {
    throw fail("network");
  };
  const w = await started(world({ answers: { addPhoto: (...a) => answer(...a) } }));
  await w.desk.add(1, [file()]);
  await tick();
  const one = () => w.desk.model().photos[0];
  assert.equal(w.adds().length, 1);
  assert.deepEqual([one().state, one().why], ["waiting", "offline"], "online by the phone's word, but no answer: no signal");
  assert.equal(w.desk.noSignal(), true);
  // An answer from the desk (its index) since: the phone has signal, so it failed.
  await w.desk.refresh();
  await tick();
  assert.deepEqual([one().state, one().why], ["waiting", "failed"]);
  assert.equal(w.desk.noSignal(), false);
  // A server error is said as it is, never as no signal.
  answer = () => {
    throw fail("server", "The trip sheet sent back something unexpected.");
  };
  await w.desk.retry(one().id);
  await tick();
  assert.deepEqual([one().why, one().message], ["failed", "The trip sheet sent back something unexpected."]);
  // No answer again, and then the store's check answers: failed, with Retry.
  answer = () => {
    throw fail("network");
  };
  w.t += 1000;
  await w.desk.retry(one().id);
  await tick();
  assert.equal(one().why, "offline");
  w.t += 1000;
  w.contact = w.t;
  assert.equal(one().why, "failed");
});

test("audit 1212: never-loaded desk: noSignal says so offline and after an index ask that got no answer; an answer ends it", async () => {
  const w = world({ online: false });
  await w.desk.start();
  await w.desk.refresh();
  assert.equal(w.calls.length, 0, "nothing asked offline");
  assert.equal(w.desk.reachable(), true);
  assert.equal(w.desk.noSignal(), true);
  w.online = true;
  assert.equal(w.desk.noSignal(), false, "the phone back online: asking, not no signal");
  let up = false;
  const w2 = world({ answers: { photos: () => { if (!up) throw fail("network"); return { data: { mark: "m1", frames: FRAMES, photos: [] } }; } } });
  await w2.desk.start();
  await w2.desk.refresh();
  assert.equal(w2.desk.noSignal(), true, "the ask got no answer");
  assert.equal(w2.desk.available(), false);
  up = true;
  await w2.desk.refresh();
  assert.equal(w2.desk.noSignal(), false);
  assert.equal(w2.desk.available(), true);
});

test("review 1212: the index is never asked beside money, a tick or a load; it is asked again soon after", async () => {
  const w = world({ busy: true, held: true });
  await w.desk.start();
  await w.desk.refresh();
  await w.desk.refresh();
  assert.equal(w.calls.filter((c) => c.action === "photos").length, 0, "not beside money");
  w.busy = false;
  w.held = false;
  await w.advance(4000);
  assert.equal(w.calls.filter((c) => c.action === "photos").length, 1, "asked once, soon after");
  assert.equal(w.desk.available(), true);
  // Background work alone (ticket pictures) never holds the index.
  const w2 = world({ busy: true, held: false });
  await w2.desk.start();
  await w2.desk.refresh();
  assert.equal(w2.calls.filter((c) => c.action === "photos").length, 1);
});

// The class of bug: a background request (a ticket picture) counted as
// money, so the photo waits behind it for ever. js/app.js counts the store's
// requests through PHOTO_BACKGROUND_ACTIONS and hands the desk isHeld.
test("structure: js/app.js gives the desk isHeld, and ticket pictures and waiting lines never hold a photo", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /isHeld:\s*photoHeld/);
  const held = /const photoHeld = \(\) => ([^;]+);/.exec(app);
  assert.ok(held, "photoHeld is defined in one line");
  assert.doesNotMatch(held[1], /isFetching|outbox|backgroundCalls/, "ticket pictures and waiting lines never hold a photo");
  for (const a of ["ticket", "listTickets", "listTicketFile"]) assert.ok(PHOTO_BACKGROUND_ACTIONS.has(a), a);
  assert.match(app, /PHOTO_BACKGROUND_ACTIONS\.has\(args\[0\]\)/);
});

test("a shot with no answer while the phone reports a connection waits for the trip sheet, never for signal", async () => {
  const w = await started(world({ network: true, answers: { addPhoto: () => { throw fail("network"); } } }));
  await w.desk.add(1, [file()]);
  await tick();
  const one = () => w.desk.model().photos[0];
  assert.equal(one().why, "noanswer");
  assert.deepEqual([w.desk.noSignal(), w.desk.noAnswer()], [false, true]);
  w.network = false;
  assert.equal(one().why, "offline");
  assert.deepEqual([w.desk.noSignal(), w.desk.noAnswer()], [true, false]);
});

// The view's words: "Waiting for signal." only for why offline.
test("structure: the desk view says Waiting for signal. only when the shot's why is offline", () => {
  const view = readFileSync(new URL("../js/views/photodesk.js", import.meta.url), "utf8");
  const uses = view.split("\n").filter((l) => /WORDS\.waiting\b/.test(l) && !/^\s*\/\//.test(l));
  assert.equal(uses.length, 1, uses.join("\n"));
  assert.match(uses[0], /why === "offline" \? WORDS\.waiting/);
});

test("a look-only viewer's phone never starts it: no request, nothing added", async () => {
  const w = world({ viewer: true });
  await w.desk.start();
  await tick();
  assert.equal(w.calls.length, 0);
  assert.equal(w.desk.available(), false);
  const r = await w.desk.add(1, [file()]);
  assert.equal(r.added, 0);
  assert.equal(w.idb.stores.out ? w.idb.stores.out.size : 0, 0);
});

test("an add made with no signal is kept and sent once the signal is back", async () => {
  const w = await started(world());
  w.online = false;
  const r = await w.desk.add(1, [file()]);
  assert.equal(r.added, 1);
  await w.advance(60000);
  assert.equal(w.adds().length, 0);
  const shot = w.desk.model().photos[0];
  assert.equal(shot.state, "waiting");
  assert.equal(shot.memory, false);
  w.online = true;
  w.desk.nudge({ clearWait: true });
  await tick();
  assert.equal(w.adds().length, 1);
  assert.equal(w.desk.model().photos[0].state, "in");
});

test("what an add may take: room for the rest of 3, the others not taken and counted", async () => {
  const w = await started(world());
  w.online = false;
  await w.desk.add(1, [file(), file()]);
  const r = await w.desk.add(1, [file(), file(), file()]);
  assert.deepEqual([r.added, r.skipped], [1, 2]);
  assert.equal((await w.keep.outAll()).length, 3);
  const none = await w.desk.add(1, [file()]);
  assert.deepEqual([none.added, none.skipped], [0, 1]);
});

test("no IndexedDB and no signal: the add is refused; with signal it is sent from memory", async () => {
  const w = await started(world({ idb: null }));
  w.online = false;
  const r = await w.desk.add(1, [file()]);
  assert.equal(r.added, 0);
  assert.equal(r.message, "This browser can’t keep photos for later. Add it when you have signal.");
  w.online = true;
  await w.desk.refresh();
  w.busy = true;
  const s = await w.desk.add(1, [file()]);
  assert.equal(s.added, 1);
  assert.equal(w.desk.model().photos[0].memory, true);
  assert.equal(w.desk.holdsInMemory(), true);
  w.busy = false;
  await w.advance(5000);
  assert.equal(w.adds().length, 1);
  assert.equal(w.desk.holdsInMemory(), false);
});

test("bad_key stops the pump and hands over to the store", async () => {
  let told = 0;
  const w = world({ answers: { addPhoto: () => { throw fail("bad_key"); } } });
  // The desk was made with its own onBadKey: a second desk over the same keep with a counter.
  const desk = createPhotoDesk({
    api: async (action) => {
      w.calls.push({ action });
      if (action === "photos") return { data: { mark: "m", frames: FRAMES, photos: [] } };
      throw fail("bad_key");
    },
    keep: w.keep,
    getMe: () => "Mika",
    shrink: async () => ({ w: 10, h: 10, data: "/9j/AAAA", thumb: "/9j/AAAA" }),
    onBadKey: () => told++,
    setTimer: () => null,
    clearTimer: () => {},
  });
  await desk.start();
  await desk.refresh();
  await tick();
  await desk.add(1, [file()]);
  await tick();
  assert.equal(told, 1);
  assert.equal((await w.keep.outAll()).length, 1, "the shot stays on the phone");
  desk.nudge({ clearWait: true });
  await tick();
  assert.equal(w.calls.filter((c) => c.action === "addPhoto").length, 1);
});

test("the backend has it but the keep can't move it: marked landed, never uploaded again on the next visit", async () => {
  const idb = fakePhotoIDB();
  const w = await started(world({ idb }));
  w.online = false;
  await w.desk.add(1, [file()]);
  const id = (await w.keep.outAll())[0].id;
  // The keep refuses the move and the drop; only the line's update goes through.
  const realConfirm = w.keep.confirm;
  const realDrop = w.keep.dropOut;
  w.keep.confirm = async () => false;
  w.keep.dropOut = async () => false;
  w.online = true;
  w.desk.nudge({ clearWait: true });
  await tick();
  assert.equal(w.adds().length, 1);
  assert.equal((await w.keep.getOut(id)).state, "landed");
  w.desk.stop();
  w.keep.confirm = realConfirm;
  w.keep.dropOut = realDrop;
  // The next visit: a new desk over the same database sends nothing and drops it.
  const again = world({ idb });
  again.calls = w.calls;
  await again.desk.start();
  await tick();
  again.desk.nudge({ clearWait: true });
  await tick();
  assert.equal(w.adds().length, 1, "not uploaded again");
  assert.equal(await again.keep.getOut(id), null);
});

test("Remove tapped while the pump reads the shot again is told it is sending; the upload goes on", async () => {
  const w = await started(world());
  w.online = false;
  await w.desk.add(1, [file()]);
  const id = (await w.keep.outAll())[0].id;
  let openGate;
  const gate = new Promise((r) => (openGate = r));
  const realGet = w.keep.getOut;
  w.keep.getOut = async (x) => {
    await gate;
    return realGet(x);
  };
  w.online = true;
  w.desk.nudge({ clearWait: true });
  await tick();
  assert.equal(w.adds().length, 0, "still reading the shot again");
  const r = await w.desk.remove(id);
  assert.deepEqual(r, { ok: false, message: "That one is sending right now. Try again in a moment." });
  openGate();
  await tick();
  assert.equal(w.adds().length, 1);
  assert.equal(await realGet(id), null);
});

test("started, nothing waiting and the desk not open: nothing is sent, however long; the way in shows until an answer says off", async () => {
  let off = false;
  const w = world({ answers: { photos: () => {
    if (off) throw fail("photo_off");
    return { data: { mark: "m1", frames: FRAMES, photos: [] } };
  } } });
  await w.desk.start();
  await tick();
  w.desk.nudge({ clearWait: true });
  await w.advance(60 * 60 * 1000);
  assert.deepEqual(w.calls, [], "no request on its own");
  assert.equal(w.desk.reachable(), true, "the way in shows before asking");
  assert.equal(w.desk.available(), false);
  // Opened: it asks once, and the frames are known.
  await w.desk.refresh();
  assert.deepEqual(w.calls.map((c) => c.action), ["photos"]);
  assert.equal(w.desk.available(), true);
  // The switch turned off: the next answer hides the way in.
  off = true;
  await w.desk.refresh();
  assert.equal(w.desk.reachable(), false);
  // A new visit over the same keep: frames kept from before, nothing asked.
  const again = world({ idb: w.idb });
  await again.desk.start();
  await tick();
  assert.deepEqual(again.calls, []);
  assert.equal(again.desk.available(), true);
});

test("quietAsk: once when the index is 3 hours old and nothing is busy; never busy, hidden, offline, a viewer's, or fresh", async () => {
  assert.equal(QUIET_ASK_MS, 3 * 60 * 60 * 1000);
  const asks = (w) => w.calls.filter((c) => c.action === "photos").length;
  // Never asked on this phone: it asks once, and not again while the answer is fresh.
  const w = world();
  assert.equal(w.desk.quietAsk(), null, "not started");
  await w.desk.start();
  await tick();
  await w.desk.quietAsk();
  assert.equal(asks(w), 1);
  assert.equal(w.desk.available(), true, "the frames are known");
  assert.equal(w.desk.quietAsk(), null);
  await w.advance(QUIET_ASK_MS - 1000);
  assert.equal(w.desk.quietAsk(), null, "under 3 hours");
  await w.advance(1000);
  for (const [k, v] of [["busy", true], ["visible", false], ["online", false]]) {
    const was = w[k];
    w[k] = v;
    assert.equal(w.desk.quietAsk(), null, k);
    w[k] = was;
  }
  assert.equal(asks(w), 1);
  await w.desk.quietAsk();
  assert.equal(asks(w), 2, "3 hours on, idle: once more");
  // A kept index's age counts across visits.
  const again = world({ idb: w.idb });
  again.t = w.t + 60000;
  await again.desk.start();
  await tick();
  assert.equal(again.desk.quietAsk(), null);
  // A viewer's desk never starts, so never asks.
  const v = world({ viewer: true });
  await v.desk.start();
  assert.equal(v.desk.quietAsk(), null);
  assert.deepEqual(v.calls, []);
});
