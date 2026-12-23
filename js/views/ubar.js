/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The undo bar: the one place the store's lastChange and notice are shown.
// mountUndoBar(root, store) adds #ubar to root. Each new change shows its
// line (changeText) for 6 seconds, with Undo only while the change can be
// undone; a newer change replaces it and starts the 6 seconds again. A
// notice from the store shows the same way, without Undo, and is cleared.
// A payment that did not go through (store.toldNow) is said until it is read:
// it has a Close in Undo's place, waits for a line already showing to have its
// time (an Undo most of all), comes back after anything else the bar says
// meanwhile, and after the app is closed.
// What it says of lines held on this phone (state.heldText) is put right, or
// goes, while it shows, once they are sent: nobody types them in again (#92).

import { changeText } from "../format.js";

const SHOW_MS = 6000;

export function mountUndoBar(root, store) {
  const bar = document.createElement("div");
  bar.className = "ubar";
  bar.id = "ubar";
  bar.setAttribute("role", "status");
  bar.hidden = true;
  const words = document.createElement("span");
  words.id = "ubarT";
  const undo = document.createElement("button");
  undo.type = "button";
  undo.id = "ubarU";
  undo.textContent = "Undo";
  bar.append(words, undo);
  root.append(bar);

  let seen = store.state.lastChange ? store.state.lastChange.token : null; // the change last shown
  let undoToken = null; // what Undo undoes, while it shows
  let timer = null;
  let held = null; // the sentence about held lines, while it shows
  let told = null; // the id of the payment's message, while it shows

  function hide() {
    clearTimeout(timer);
    timer = null;
    held = null;
    told = null;
    bar.hidden = true;
    undoToken = null;
  }

  // The time of a line is over: a payment's message still not read comes back.
  function over() {
    hide();
    sayTold();
  }

  function sayTold() {
    const t = store.toldNow()[0];
    if (!t) {
      if (told !== null) hide();
      return;
    }
    if (told === t.id) {
      if (words.textContent !== t.text) words.textContent = t.text; // the amount came
      return;
    }
    // Another line is up: after it. Not the line of the payment itself, taken
    // back since: its Undo undoes nothing.
    const c = store.state.lastChange;
    if (!bar.hidden && told === null && !(undoToken && !(c && c.token === undoToken))) return;
    show(t.text, null);
    clearTimeout(timer);
    timer = null;
    told = t.id;
    undo.textContent = "Close";
    undo.hidden = false;
  }

  function show(text, token) {
    clearTimeout(timer);
    held = null;
    told = null;
    undo.textContent = "Undo";
    words.textContent = text;
    undoToken = token;
    undo.hidden = !token;
    bar.hidden = false;
    bar.style.animation = "none";
    void bar.offsetWidth; // play the arrival again for a new message
    bar.style.animation = "";
    timer = setTimeout(over, SHOW_MS);
  }

  undo.addEventListener("click", () => {
    if (told !== null) {
      const id = told;
      hide();
      store.readTold(id); // the next one, if any, is shown by the redraw
      return;
    }
    const token = undoToken;
    if (!token) return;
    undo.hidden = true;
    undoToken = null;
    store.undo(token); // its "Undone." replaces this line
  });

  // The ring-up note's words (#163): this phone's person and the trip's people.
  const who = (s) => {
    const names = (s.people || []).map((p) => p.name);
    return { me: s.me || names[0] || "", names };
  };

  function render(s) {
    const c = s.lastChange;
    if (held !== null && s.heldText !== held) {
      if (s.heldText) words.textContent = held = s.heldText;
      else hide();
    }
    if (s.notice) {
      const text = s.notice;
      seen = c ? c.token : seen; // the notice is newer than the change
      show(text, null);
      if (text === s.heldText) held = text;
      store.clearNotice();
      return;
    }
    if (c && c.token !== seen) {
      seen = c.token;
      show(changeText(c, who(s)), c.canUndo ? c.token : null);
    } else if (c && c.token === seen && undoToken === c.token) {
      words.textContent = changeText(c, who(s)); // the saved version of the same change
    }
    sayTold();
  }

  store.subscribe(render);
}
