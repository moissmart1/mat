/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The friends' links, on the owner's phone (issue 92, look A, the reissue
// window): a sheet opened from You (#setLinks) that gives someone a new link
// or cancels theirs. Owner's phone only, and only while the load says so
// (state.links): on any other phone none of it exists in the page.
//
// mountLinks(phone, store, { beforeOpen, share, copy, now, address, cryptoObj })
//   -> { update(), allowed(), open(from), close(restoreFocus), isOpen() }
// - The sheet "Links": paper, as the Trip check. Scrim, focus moved in, focus
//   goes back to what opened it; #phone has links-open while it is up (a new
//   release waits). Done, Escape and the scrim close it, but not while a
//   change is on its way, and from a new link not handed over yet only after
//   asking once; the same for one whose answer never came. close() (the app closing it, for another sheet or a tab)
//   never asks.
// - share({ text }) -> Promise, or null when the phone has no share sheet;
//   copy(text) -> Promise<true | false>; address(): the app's own address.
//
// The key (js/linkkey.js) is made here and is in one variable, `held`, until
// the sheet closes, the page is hidden for good (pagehide), the trip or the
// owner's place here goes, or HOLD_MS have passed. It is never in the store,
// storage, the address, the history, an attribute, a field or the console:
// only its last four characters are drawn, and the whole link is put together
// inside the tap that sends or copies it. The backend gets its SHA-256 only.
// An answer that comes after the key was dropped is not drawn (turn).
// Every word is set with textContent.

import { ownerOf, shortDay, stampDay } from "../check.js";
import { groupDay } from "../stampbook.js";
import { clock as timeOf, localDay } from "../format.js";
import { fillSeal } from "../picture.js";
import { newLinkKey, hashOfKey, linkFor, tailOf } from "../linkkey.js";

const HOLD_MS = 10 * 60 * 1000;
// The owner mails himself the six steps (README.md, "MAT: if my phone is lost"): then this says so.
const RUNBOOK_MAILED = false;
const SHARE_TEXT = "Here’s your new link for MAT. The old one doesn’t work any more. Open it in Safari on your phone.";
const SHARE_FIRST = "Here’s your link for MAT. Open it in Safari on your phone."; // they had none
// A tap this soon after a question is drawn is a second tap meant for what stood there before.
const SETTLE_MS = 500;
const GONE = "That link is gone from this phone. Make another.";
const NO_CRYPTO = "This phone can’t make a link. Use the script editor.";
const SENT = "Sent on from this phone.";
const COPIED = "Copied. It stays on the clipboard until you copy something else.";
const NOT_SENT = "That didn’t go. Copy the link instead.";
const NOT_COPIED = "Couldn’t copy that.";

const MARKUP = `
<div class="sheet-top"><span><i class="lk-h" aria-hidden="true">再発行</i><i>Links</i></span><button type="button" id="lkDone">Done</button></div>
<span class="set-vh" id="lkHear" role="status"></span>
<p class="lk-say" id="lkSay" role="status" hidden></p>
<div id="lkBody"></div>`;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
function button(cls, text, onTap) {
  const b = el("button", cls, text);
  b.type = "button";
  b.addEventListener("click", onTap);
  return b;
}
// Kanji that only decorate: the words beside them say the same.
function printed(cls, text) {
  const n = el("i", cls, text);
  n.setAttribute("aria-hidden", "true");
  return n;
}
const str = (v) => (typeof v === "string" ? v : "");
const people = (d) => (d && Array.isArray(d.people) ? d.people : []).filter((p) => p && typeof p === "object" && str(p.name)).map((p) => ({ name: p.name, self: p.self === true, mark: str(p.mark), at: str(p.at), opened: str(p.opened) }));
const leftOver = (d) => (d && Array.isArray(d.left) ? d.left : []).filter((p) => p && typeof p === "object" && typeof p.name === "string").map((p) => ({ name: p.name, mark: str(p.mark) }));
// No answer, or none that can be read: the change may or may not have been made.
const unsureOf = (err) => !!err && !err.late && (err.code === "network" || err.code === "server");
const shareHere = () => (globalThis.navigator && typeof navigator.share === "function" ? (data) => navigator.share(data) : null);

export function mountLinks(phone, store, { beforeOpen = () => {}, share = shareHere, copy = async () => false, now = () => Date.now(), address = () => location.origin + location.pathname, cryptoObj = globalThis.crypto } = {}) {
  const scrim = el("div", "scrim");
  scrim.id = "lkScrim";
  scrim.hidden = true;
  const sheet = el("div", "sheet lk");
  sheet.id = "links";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "Links");
  sheet.inert = true;
  sheet.innerHTML = MARKUP;
  const done = sheet.querySelector("#lkDone");
  const sayLine = sheet.querySelector("#lkSay");
  const body = sheet.querySelector("#lkBody");
  const hear = sheet.querySelector("#lkHear"); // what only a screen reader needs telling

  let opened = false;
  let opener = null;
  let view = "loading"; // loading | failed | list | made
  let list = []; // what links answered: people, then left over
  let left = [];
  let failedWith = "";
  // What a row is doing: { name, kind: "new" | "cancel", was, step: 1 | 2 | "working" | "unsure", drawnMs, unsure }, or null.
  // unsure: a try of it got no answer, so it may have been made.
  let row = null;
  let cancelled = new Set(); // cancelled since the sheet was opened
  let held = null; // { name, key, hash, was, madeMs, shownMs }: the only place a key is
  let handed = false; // the new link was sent or copied
  let asking = false; // "Not handed over yet. Close anyway?"
  let turn = 0; // a request's answer counts only while this is as it was
  let timer = null;

  const allowed = () => ownerOf(store.state) && store.state.links === true && store.state.status !== "nokey";
  const personOf = (name) => (Array.isArray(store.state.people) ? store.state.people : []).find((p) => p && p.name === name) || null;
  const busy = () => !!row && row.step === "working";

  // The key goes, and with it whatever was on its way or on screen about it.
  function drop() {
    held = null;
    handed = false;
    asking = false;
    turn++;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (view === "made") {
      view = "list";
      body.replaceChildren();
    }
  }
  function expire() {
    if (held === null) return;
    const lost = !handed;
    drop();
    row = null;
    if (opened) load(lost ? GONE : "");
  }

  function say(text) {
    sayLine.textContent = text;
    sayLine.hidden = !text;
  }

  // ---- drawing ----

  function dateText(text) {
    return el("i", "lk-dot", text);
  }
  const madeDay = (p) => groupDay(store.state, p.at);

  function stampOf(p) {
    const cell = el("div", "lk-st");
    cell.setAttribute("aria-hidden", "true");
    const day = madeDay(p);
    const mark = (cls, jp) => {
      const s = el("span", "lk-mk" + cls);
      s.append(el("span", "", jp));
      if (day) s.append(el("small", "", stampDay(day)));
      return s;
    };
    if (p.mark === "" && cancelled.has(p.name)) cell.append(mark(" is-void", "無効"));
    else if (p.mark !== "" && p.mark !== "x") cell.append(p.self || p.opened ? mark("", "発行済") : mark(" is-wait", "未開封"));
    return cell;
  }

  function linesOf(p) {
    if (p.self) return [el("small", "", "Yours. This phone is on it."), el("small", "", "Changed from the script editor only.")];
    if (p.mark === "x") return [el("small", "", "This link is damaged. Make a new one.")];
    if (p.mark === "") return [el("small", "", "No link")];
    const line = el("small", "");
    line.append("Made ", dateText(shortDay(madeDay(p))), " · ");
    if (p.opened) line.append("opened ", dateText(shortDay(p.opened)));
    else line.append("not opened yet");
    return [line];
  }

  // The question a row asks, its two answers (the one that changes nothing first), or its buttons.
  function actsOf(p, { gone = false } = {}) {
    const acts = el("div", "lk-acts");
    const pair = (text, keep, keepTap, go, goTap) => {
      const q = el("p", "lk-q", text);
      q.id = "lkAsk";
      acts.setAttribute("role", "group");
      acts.setAttribute("aria-labelledby", "lkAsk");
      const soon = () => now() - row.drawnMs < SETTLE_MS;
      acts.append(q, button("lk-b", keep, keepTap), button("lk-b is-go", go, () => {
        if (row && !soon()) goTap();
      }));
    };
    const back = () => {
      row = null;
      draw();
    };
    const next = () => {
      row.step = 2;
      row.drawnMs = now();
      draw();
    };
    if (!row || row.name !== p.name) {
      if (!gone) acts.append(button("lk-b is-go", "New link", () => ask(p, "new")));
      if (p.mark !== "") acts.append(button("lk-b", "Cancel", () => ask(p, "cancel")));
      for (const b of acts.children) b.setAttribute("aria-label", b.textContent === "Cancel" ? "Cancel " + p.name + "’s link" : "New link for " + p.name);
    } else if (row.step === "working") acts.append(el("p", "lk-q", "Changing…"));
    else if (row.step === "unsure" && asking) pair("No answer yet. Close anyway? " + p.name + " may have no working link until you make another.", "Stay", stay, "Close", () => close());
    else if (row.step === "unsure") pair("No answer. " + p.name + "’s old link may already be off.", "Leave it", leave, "Try again", () => run());
    else if (row.kind === "new") {
      // Someone with no link has none to lose: the words about the old one are left out.
      if (row.step === 1) pair("Give " + p.name + " a new link?" + (row.was ? " The one they have stops working at once." : ""), "Keep it", back, "New link", next);
      else pair((row.was ? p.name + "’s phone will sign out until they open the new one. " : "") + "Make it now?", "Not now", back, "Make it", () => run());
    } else if (row.step === 1) pair("Cancel " + p.name + "’s link? Their phone signs out.", "Keep it", back, "Cancel link", next);
    else pair(p.name + " will have no way in until you make a new link. Cancel it now?", "Not now", back, "Cancel it", () => run());
    return acts;
  }

  function personRow(p) {
    const li = el("div", "lk-row");
    li.setAttribute("role", "listitem");
    li.dataset.name = p.name;
    const who = el("div", "lk-who");
    const seal = fillSeal(el("span", "seal" + (p.self ? " is-on" : "")), personOf(p.name), p.name);
    seal.setAttribute("aria-hidden", "true");
    const words = el("div", "lk-w");
    words.append(el("b", "", p.name), ...linesOf(p));
    if (!p.self) words.append(actsOf(p));
    who.append(seal, words);
    li.append(who, stampOf(p));
    return li;
  }
  function leftRow(p) {
    const li = el("div", "lk-row is-left");
    li.setAttribute("role", "listitem");
    li.dataset.name = p.name;
    const words = el("div", "lk-w");
    words.append(el("small", "", p.name + ": not on the trip any more, still has a link."), actsOf(p, { gone: true }));
    li.append(words);
    return li;
  }

  function drawList() {
    const head = el("div", "lk-sec");
    const t = el("span", "");
    t.append(printed("lk-jp", "合鍵簿"), el("span", "", "Each person’s own link"));
    const c = el("span", "", "Link");
    c.setAttribute("aria-hidden", "true");
    head.append(t, c);
    const rows = el("div", "lk-rows");
    rows.setAttribute("role", "list");
    rows.append(...list.map(personRow), ...left.map(leftRow));
    const foot = el("p", "lk-foot");
    foot.append(el("b", "", "New link"), " stops the old one at once. ", el("b", "", "Cancel"), " leaves them with none. Either way their phone signs out and keeps the lines it had not sent.");
    const out = [head, rows, foot];
    if (RUNBOOK_MAILED) out.push(el("p", "lk-foot", "If this phone is the lost one, the six steps are in your mail: “MAT: if my phone is lost”."));
    body.replaceChildren(...out);
  }

  function drawMade() {
    const { name, key, shownMs: madeMs } = held;
    const at = timeOf(madeMs);
    const lead = el("p", "lk-lead", name + " has a new link." + (held.was ? " The old one stopped working at " + at + "." : ""));
    const tk = el("div", "lk-tk");
    const top = el("div", "lk-k");
    const own = el("span", "");
    own.append(printed("lk-jp", "乗車証"), el("span", "", "Own link"));
    const trip = str(store.state.trip && store.state.trip.start).slice(0, 4);
    top.append(own, el("span", "", "Japan" + (trip ? " " + trip : "")));
    const re = printed("lk-re", "再");
    re.append(el("br"), "発行");
    const end = el("div", "lk-end");
    end.append(el("span", "", "The link ends"), el("i", "lk-dot", "…" + tailOf(key)));
    tk.append(top, el("h2", "", name), el("div", "lk-d", "Made " + shortDay(localDay(madeMs)) + " · " + at), re, el("div", "lk-perf"), end);
    const go = el("div", "lk-go");
    const how = share();
    if (how) {
      const send = button("is-send", "Send it to " + name, () => handOver((text) => how({ text }), SENT, NOT_SENT));
      send.id = "lkSend";
      go.append(send);
    }
    const cp = button("is-copy", "Copy the link", () => handOver((text) => copy(text), COPIED, NOT_COPIED));
    cp.id = "lkCopy";
    go.append(cp);
    body.replaceChildren(lead, tk, go,
      el("p", "lk-foot", "It is on this screen only, this once. Close before it reaches " + name + " and you make another."),
      el("p", "lk-foot", "Don’t open it on this phone: it is " + name + "’s."));
    if (asking) {
      const q = el("div", "lk-close");
      q.id = "lkClose";
      q.setAttribute("role", "group");
      q.setAttribute("aria-label", "Close anyway?");
      q.append(el("p", "lk-q", "Not handed over yet. Close anyway? " + name + " has no working link until you make another."),
        button("lk-b", "Stay", stay),
        button("lk-b is-go", "Close", () => close()));
      go.replaceWith(q);
    }
  }

  function draw() {
    const inBody = body.contains(document.activeElement) || document.activeElement === done || document.activeElement === document.body;
    if (view === "loading") body.replaceChildren(el("p", "lk-foot", "Reading the links…"));
    else if (view === "failed") {
      body.replaceChildren(el("p", "lk-lead", "Couldn’t read the links. " + failedWith), el("div", "lk-acts"));
      body.lastChild.append(button("lk-b is-go", "Try again", () => load()));
    } else if (view === "made") drawMade();
    else drawList();
    sheet.dataset.view = view;
    const off = busy();
    // A change on its way: nothing can be tapped. One whose answer never came: only its own two answers (and Done).
    const only = row && row.step === "unsure" ? row.name : null;
    for (const b of sheet.querySelectorAll("button")) {
      const li = b.closest(".lk-row");
      b.disabled = off || (only !== null && !!li && li.dataset.name !== only);
    }
    sheet.setAttribute("aria-busy", off || view === "loading" ? "true" : "false");
    if (!opened || !inBody || off) return;
    // What was focused has been drawn again: the question's first answer, else the new link's first button, else Done.
    const asked = row && [...body.querySelectorAll(".lk-row")].find((n) => n.dataset.name === row.name);
    const to = (asked && asked.querySelector(".lk-acts button")) || body.querySelector("#lkClose button") || body.querySelector(".lk-go button") || (view === "failed" && body.querySelector("button")) || done;
    to.focus({ preventScroll: true });
    const acts = asked && asked.querySelector(".lk-acts");
    if (acts) acts.scrollIntoView({ block: "nearest" });
  }

  // ---- doing ----

  async function load(message = "") {
    const mine = ++turn;
    row = null;
    view = "loading";
    say(message);
    draw();
    try {
      const d = await store.linksList();
      if (mine !== turn || !opened) return;
      list = people(d);
      left = leftOver(d);
      view = "list";
    } catch (err) {
      if (mine !== turn || !opened) return;
      failedWith = str(err && err.message);
      view = "failed";
    }
    draw();
  }

  function stay() {
    asking = false;
    if (row) row.drawnMs = now();
    draw();
  }

  function ask(p, kind) {
    say("");
    drop(); // a key is only ever for the row it was made for
    row = { name: p.name, kind, was: p.mark, step: 1, drawnMs: now(), unsure: false };
    draw();
  }

  // "Leave it": the key is dropped; the list says how things stand.
  function leave() {
    drop();
    load();
  }

  // The change itself, the first time or again after no answer: the same
  // three values each time (the backend changes nothing the second time).
  async function run() {
    if (!row || busy()) return;
    const r = row;
    r.step = "working";
    asking = false;
    say("");
    hear.textContent = "Changing…";
    const mine = ++turn;
    draw();
    const gone = () => mine !== turn || row !== r;
    if (r.kind === "cancel") {
      try {
        await store.cancelLink(r.name, r.was);
      } catch (err) {
        if (!gone()) failed(r, err);
        return;
      }
      if (gone()) return;
      cancelled.add(r.name);
      list = list.map((p) => (p.name === r.name ? { ...p, mark: "", at: "", opened: "" } : p));
      left = left.filter((p) => p.name !== r.name);
      row = null;
      draw();
      return;
    }
    if (held === null) {
      try {
        const key = newLinkKey(cryptoObj);
        const hash = await hashOfKey(key, cryptoObj);
        if (gone()) return;
        held = { name: r.name, key, hash, was: r.was, madeMs: now() };
        timer = setTimeout(expire, HOLD_MS);
      } catch {
        if (gone()) return;
        row = null;
        say(NO_CRYPTO);
        draw();
        return;
      }
    }
    let d;
    try {
      d = await store.setLink(held.name, held.hash, held.was);
      // An answer about some other link is no answer.
      if (!gone() && !(d && d.mark === held.hash.slice(0, 12))) throw Object.assign(new Error(""), { code: "server" });
    } catch (err) {
      if (!gone()) failed(r, err);
      return;
    }
    if (gone()) return;
    const at = Date.parse(str(d.at));
    held.shownMs = Number.isFinite(at) ? at : now();
    cancelled.delete(r.name);
    handed = false;
    asking = false;
    row = null;
    view = "made";
    draw();
    hear.textContent = held.name + " has a new link.";
    sheet.scrollTop = 0;
  }

  // No answer, or none that says what became of it: the key stays, with the same
  // question. Once a try may have been made, only a final answer ends it: that the
  // link is somewhere else by now, or that no more can be given. A busy lock or a
  // switch turned off says nothing about the try before.
  function failed(r, err) {
    const code = err && !err.late ? err.code : "";
    const words = str(err && err.message);
    const final = code === "stale" || code === "limit" || code === "not_found";
    hear.textContent = "";
    if (unsureOf(err) || (r.unsure && code !== "" && code !== "bad_key" && !final)) {
      r.step = "unsure";
      r.unsure = true;
      r.drawnMs = 0;
      say(unsureOf(err) ? "" : words);
      draw();
      return;
    }
    drop();
    if (final || r.unsure) {
      load(words);
      return;
    }
    row = null;
    say(words);
    draw();
  }

  // Send or Copy, all inside the tap: the link is put together here and handed over, kept nowhere.
  async function handOver(how, doneWords, failWords) {
    if (held === null || view !== "made") return;
    if (now() - held.madeMs >= HOLD_MS) {
      expire();
      return;
    }
    const mine = turn;
    let ok = false;
    let quiet = false;
    try {
      ok = (await how((held.was ? SHARE_TEXT : SHARE_FIRST) + "\n" + linkFor(address(), held.key))) !== false;
    } catch (err) {
      quiet = !!err && err.name === "AbortError"; // the share sheet was closed without sending
    }
    if (mine !== turn) return;
    if (ok) handed = true;
    if (!quiet) say(ok ? doneWords : failWords);
  }

  // ---- the sheet ----

  // Nothing of this is in the page except on the owner's phone.
  function update() {
    if (allowed()) {
      if (!sheet.isConnected) phone.append(scrim, sheet);
      return;
    }
    if (held !== null || opened) close(false);
    drop();
    list = [];
    left = [];
    row = null;
    body.replaceChildren();
    sheet.remove();
    scrim.remove();
  }

  function open(from) {
    if (!allowed()) return;
    beforeOpen();
    update();
    opener = from || document.activeElement;
    opened = true;
    cancelled = new Set();
    sheet.classList.add("is-open");
    sheet.inert = false;
    scrim.hidden = false;
    phone.classList.add("links-open");
    sheet.scrollTop = 0;
    load();
    done.disabled = false;
    done.focus({ preventScroll: true });
  }
  function close(restoreFocus = true) {
    if (!opened) return;
    drop();
    opened = false;
    row = null;
    view = "loading";
    list = [];
    left = [];
    say("");
    hear.textContent = "";
    body.replaceChildren();
    sheet.classList.remove("is-open");
    sheet.inert = true;
    scrim.hidden = true;
    phone.classList.remove("links-open");
    if (sheet.contains(document.activeElement)) document.activeElement.blur();
    const back = opener;
    opener = null;
    if (restoreFocus === true && back && back.isConnected && back.getClientRects().length) back.focus({ preventScroll: true });
  }
  // Done, Escape and the scrim.
  function leaveSheet() {
    if (!opened || busy()) return;
    const unsure = !!row && row.step === "unsure" && row.kind === "new";
    if (held !== null && ((view === "made" && !handed) || unsure)) {
      if (!asking) {
        asking = true;
        draw();
      }
      return;
    }
    close();
  }

  done.addEventListener("click", () => leaveSheet());
  scrim.addEventListener("click", () => leaveSheet());
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !ev.isComposing && opened) leaveSheet();
  });
  // The page is going (a reload, another address, kept for Back): the key goes with it. Not on
  // visibilitychange: the owner leaves for Messages and comes back.
  window.addEventListener("pagehide", () => {
    if (held !== null || opened) close(false);
    drop();
  });

  store.subscribe(update);
  update();

  return { update, allowed, open, close: (restoreFocus) => close(restoreFocus), isOpen: () => opened };
}
