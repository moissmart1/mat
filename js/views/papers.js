/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// 書類入れ Papers (issue #94, the owner's pick B on 2026-11-30): the papers for the
// whole trip (insurance, an eSIM, a rail pass, a passport copy), opened from
// the 書類 slip that sticks out of the top of the pass case
// (js/views/passcase.js). A sheet of the reservation pad (.sheet.ck, the trip
// check's paper and print): 旅行中 For the whole trip, not for one day and how
// many are on this phone, then a ledger row for each paper (its kind's kanji,
// its name, its note and how many pictures, and whose it is with the seals
// the pockets use), ＋ Add a paper, and a line that they work with no signal.
//
// mountPapers(phone, store, keep, { clock, onPaper, onEdit, onAdd, beforeOpen })
//   -> { open(opener), close(restoreFocus), isOpen() }
// - The rows are js/passcase.js passCase's papers, in the order added.
// - onPaper(paperId, row): a paper with pictures was tapped (the stub holds
//   it up over the sheet, js/views/stub.js openPaper). A paper with none
//   opens its sheet to add them: onEdit(paperId).
// - onAdd(): ＋ Add a paper (the app opens the paper sheet, js/views/papersheet.js).
// - Done, Escape and the scrim close it; focus goes back to the opener.
//   #phone has pp-open while it is up (the undo bar moves to the top).
// Every name and note goes in with textContent.

import { passCase } from "../passcase.js";
import { sealFor } from "./nextticket.js";
import { sameName } from "../tickets.js";

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
function deco(tag, cls, text) {
  const n = el(tag, cls, text);
  n.setAttribute("aria-hidden", "true");
  return n;
}

export function mountPapers(phone, store, keep, { clock = null, onPaper = () => {}, onEdit = () => {}, onAdd = () => {}, beforeOpen = () => {} } = {}) {
  const scrim = el("div", "scrim");
  scrim.id = "papersScrim";
  scrim.hidden = true;
  const sheet = el("div", "sheet ck pps");
  sheet.id = "papers";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "Documents for the whole trip");
  sheet.inert = true;
  const top = el("div", "sheet-top");
  const title = el("span");
  title.append(deco("i", "ck-h", "書類入れ"), el("i", "", "Documents"));
  const done = el("button", "", "Done");
  done.type = "button";
  done.id = "papersDone";
  top.append(title, done);
  const body = el("div", "pps-body");
  sheet.append(top, body);
  phone.append(scrim, sheet);

  let opened = false;
  let opener = null;
  let sig = "";

  const have = (id) => !!keep && keep.have(id);
  const model = () => passCase(store.state, clock ? clock.now() : Date.now(), { have }).papers;
  const personOf = (name) => (store.state.people || []).find((p) => p && sameName(p.name, name)) || null;
  const me = () => (typeof store.state.me === "string" ? store.state.me : "");

  // A row's whose column: the seal and one word, as a pocket's slot has it.
  function whoseCol(w) {
    const col = el("span", "wh-col");
    if (!w) return col;
    col.dataset.whose = w.kind;
    if (w.kind === "mine") col.append(sealFor("me", personOf(me()), me(), "s28"), el("i", "", "Yours"));
    else if (w.kind === "all") col.append(sealFor("all", null, "", "s28"), el("i", "", "All of us"));
    else col.append(sealFor("none", null, "", "s28"), el("i", "", "None yet"));
    return col;
  }
  const whoseWords = (w) => (!w ? "" : w.kind === "mine" ? ", yours" : w.kind === "all" ? ", for all of us" : ", none for you yet");
  // "Policy MT-1 · 2 pages", "1 code · needs signal once", "No picture yet".
  function line(p) {
    const st = p.status;
    const pics = !st ? "No picture yet" : st.label + (st.kind === "have" ? "" : " · needs signal once");
    return [p.note, pics].filter(Boolean).join(" · ");
  }

  function row(p) {
    const b = el("button", "pp-r");
    b.type = "button";
    b.dataset.id = p.id;
    const st = p.status;
    b.setAttribute("aria-label", "Document: " + p.title + (st ? ", " + st.label + (st.kind === "have" ? ", on this phone" : ", needs signal once") : ", no picture yet. Add it") + whoseWords(p.whose));
    const d = el("span", "ck-d");
    d.append(deco("i", "", p.jp));
    const m = el("span", "ck-b");
    m.append(el("b", "", p.title || "Document"), el("span", "ck-w", line(p)));
    b.append(d, m, whoseCol(p.whose));
    return b;
  }

  function draw() {
    const list = model();
    sig = JSON.stringify(list);
    const hadFocus = body.contains(document.activeElement) ? document.activeElement.dataset.id || document.activeElement.className : null;
    const sec = el("div", "ck-sec");
    sec.append(deco("i", "ck-jp", "旅行中"), "For the whole trip, not for one day");
    const kept = list.filter((p) => p.status && p.status.kind === "have").length;
    if (list.length) sec.append(el("em", "", kept + " on this phone"));
    const rows = el("div", "ck-rows");
    rows.hidden = !list.length;
    rows.append(...list.map(row));
    const add = el("button", "pp-new", "＋ Add document");
    add.type = "button";
    add.id = "papersAdd";
    const foot = el("p", "ck-foot", "Kept on this phone like any ticket. Opens with no signal.");
    body.replaceChildren(sec, rows, add, foot);
    if (hadFocus) {
      const back = body.querySelector('.pp-r[data-id="' + CSS.escape(hadFocus) + '"]') || add;
      back.focus({ preventScroll: true });
    }
  }

  function open(from = null) {
    if (opened) return false;
    beforeOpen();
    opener = from;
    opened = true;
    draw();
    sheet.classList.add("is-open");
    sheet.inert = false;
    scrim.hidden = false;
    phone.classList.add("pp-open");
    sheet.scrollTop = 0;
    done.focus({ preventScroll: true });
    return true;
  }

  function close(restoreFocus = true) {
    if (!opened) return;
    opened = false;
    sheet.classList.remove("is-open");
    sheet.inert = true;
    scrim.hidden = true;
    phone.classList.remove("pp-open");
    if (sheet.contains(document.activeElement)) document.activeElement.blur();
    body.replaceChildren();
    sig = "";
    const was = opener;
    opener = null;
    if (!restoreFocus) return;
    const back = was && was.isConnected ? was : document.getElementById("ppSlip");
    if (back && back.getClientRects().length) back.focus({ preventScroll: true });
  }

  const update = () => {
    if (!opened) return;
    if (store.state.status === "nokey") {
      close(false);
      return;
    }
    if (JSON.stringify(model()) !== sig) draw();
  };

  done.addEventListener("click", () => close());
  scrim.addEventListener("click", () => close());
  body.addEventListener("click", (ev) => {
    if (ev.target.closest("#papersAdd")) {
      onAdd();
      return;
    }
    const r = ev.target.closest(".pp-r[data-id]");
    if (!r) return;
    const p = model().find((x) => x.id === r.dataset.id);
    if (!p) return;
    if (p.status) onPaper(p.id, r);
    else onEdit(p.id);
  });
  // Escape: not when the stub over it took the key (js/views/stub.js).
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !ev.isComposing && !ev.defaultPrevented && opened) close();
  });
  store.subscribe(update);
  if (keep && keep.subscribe) keep.subscribe(update);

  return { open, close, update, isOpen: () => opened };
}
