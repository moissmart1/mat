/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Paper 書類 (issue #94): add or change a paper for the whole trip, on the
// stay sheet's pattern (js/views/staysheet.js): the same sheet on the ticket
// stock, scrim, focus, Escape, inert and the keyboard kept clear. Five kind
// keys (Insurance, eSIM, Rail pass, Passport copy, Other), Name (filled from
// the kind until it is typed in), Note, one line, then the stop sheet's own
// Ticket part for a paper (js/views/ticketpart.js, { on: "paper" }: pictures
// or a PDF, each for all of us or one person) and one line on who keeps them.
//
// mountPaperSheet(root, store, keep, { onClose }) -> { add(), edit(paperId), close(how), isOpen() }
// Save sends the paper (store.addPaper, or store.updatePaper with only the
// fields that changed) and waits for the answer (R36), then the picked
// pictures one by one, then closes. Nothing changed and nothing picked: it
// closes. With no signal Save is off and says so. Refused: the backend's
// sentence, and everything typed is kept. Remove this paper takes two taps:
// the first asks, the second removes it (Undo on the bar). The paper removed
// on another phone while it is open: it closes. onClose(how): "done",
// "saved" or "removed"; a close the app makes itself says nothing.
// Every word typed goes in and out with .value or textContent.

import { offWord } from "../format.js";
import { mountTicketPart } from "./ticketpart.js";
import { newId } from "../time.js";

const KINDS = [
  ["insurance", "Insurance", "Travel insurance"],
  ["esim", "eSIM", "eSIM"],
  ["pass", "Rail pass", "Rail pass"],
  ["passport", "Passport copy", "Passport copy"],
  ["other", "Other", ""],
];
const nameOf = (kind) => (KINDS.find((k) => k[0] === kind) || KINDS[4])[2];

const NO_SIGNAL = ". Documents need a connection."; // after why: offWord
const SAVING = "Saving…";
const CHECKING = "No answer from the trip sheet yet. Checking whether it was saved…";
const NO_SIGNAL_UNSAVED = ". That wasn’t saved.";
const NOT_SAVED = "That wasn’t saved. Tap Save to try again.";
const LEFT_UNSAVED = "That document wasn’t saved.";
const NEEDS_NAME = "Give the document a name.";
const REMOVE = "Delete";
const REMOVE_AGAIN = "Tap again to delete";

const MARKUP = `
<div class="sheet-top"><span id="ppHead">Document<i>書類</i></span><button type="button" id="ppDone">Done</button></div>
<div class="st">
  <div class="file-for pp-kinds" id="ppKinds" role="group" aria-label="What kind of paper"></div>
  <label class="st-f"><span>Name</span><input id="ppTitle" maxlength="60" autocomplete="off" enterkeyhint="next"></label>
  <label class="st-f"><span>Note, one line</span><input id="ppNote" maxlength="140" autocomplete="off" enterkeyhint="done"></label>
  <div id="ppTix"></div>
  <p class="st-say pp-who">Every phone on the trip keeps these. Add only what you’d show the others.</p>
  <p class="st-msg" id="ppMsg" role="status"></p>
  <div class="st-btns"><button type="button" id="ppDel" hidden>${REMOVE}</button><button type="button" class="st-save" id="ppSave">Save</button></div>
</div>`;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const str = (v) => (typeof v === "string" ? v : "");

export function mountPaperSheet(root, store, keep, { onClose = () => {} } = {}) {
  const scrim = el("div", "scrim");
  scrim.id = "paperSheetScrim";
  scrim.hidden = true;
  const sheet = el("div", "sheet stop");
  sheet.id = "paperSheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "Document");
  sheet.inert = true;
  sheet.innerHTML = MARKUP;
  root.append(scrim, sheet);

  const $ = (id) => sheet.querySelector("#" + id);
  const head = $("ppHead");
  const done = $("ppDone");
  const kinds = $("ppKinds");
  const title = $("ppTitle");
  const note = $("ppNote");
  const msg = $("ppMsg");
  const save = $("ppSave");
  const del = $("ppDel");
  const tixBox = $("ppTix");
  const part = mountTicketPart(tixBox, store, keep, { on: "paper" });

  let paperId = null;
  let adding = false;
  let kind = "esim";
  let was = null; // the fields as they were filled
  let phase = null; // "saving" while Save waits; "checking" when no answer came
  let refused = "";
  let unsaved = false;
  let asked = false; // Remove tapped once
  let session = 0;

  const isOpen = () => sheet.classList.contains("is-open");
  const current = () => (store.state.papers || []).find((p) => p && p.id === paperId && !p.deleted) || null;
  const online = () => store.state.online !== false;
  const read = () => ({ kind, title: title.value.replace(/\s+/g, " ").trim(), note: note.value.replace(/\s+/g, " ").trim() });
  const fieldsOf = (p) => ({ kind: p.kind || "other", title: str(p.title).trim(), note: str(p.note).trim() });
  const diff = (from, to) => {
    const out = {};
    for (const k of Object.keys(to)) if (to[k] !== from[k]) out[k] = to[k];
    return out;
  };
  const changed = () => {
    const now = read();
    return Object.keys(now).some((k) => now[k] !== was[k]) || part.changed();
  };

  function drawKinds() {
    kinds.replaceChildren(...KINDS.map(([k, label]) => {
      const b = el("button", kind === k ? "is-on" : "", label);
      b.type = "button";
      b.dataset.kind = k;
      b.setAttribute("aria-pressed", String(kind === k));
      b.disabled = phase !== null;
      return b;
    }));
  }

  function update() {
    if (!isOpen()) return;
    const busy = phase !== null;
    title.disabled = busy;
    note.disabled = busy;
    part.setBusy(busy);
    drawKinds();
    sheet.classList.toggle("is-saving", phase === "saving");
    done.disabled = phase === "saving";
    save.textContent = phase === "saving" ? SAVING : "Save";
    del.hidden = adding;
    del.textContent = asked ? REMOVE_AGAIN : REMOVE;
    if (busy) {
      save.disabled = true;
      del.disabled = true;
      msg.textContent = phase === "checking" ? CHECKING : "";
      return;
    }
    const off = !online();
    del.disabled = off;
    if (part.reading()) {
      save.disabled = true;
      return;
    }
    save.disabled = off;
    msg.textContent = off ? offWord(store.state) + (unsaved ? NO_SIGNAL_UNSAVED : NO_SIGNAL) : refused || (unsaved ? NOT_SAVED : "");
  }

  function show() {
    session += 1;
    phase = null;
    refused = "";
    unsaved = false;
    asked = false;
    sheet.classList.add("is-open");
    sheet.inert = false;
    scrim.hidden = false;
    root.classList.add("staysheet-open");
    sheet.scrollTop = 0;
    update();
    done.focus({ preventScroll: true });
  }

  function add() {
    // Before migrate it still opens: Save then says the trip sheet needs updating.
    if (phase) return false;
    // Its id now, so a Save tried again after no answer adds the same paper, never a second.
    paperId = newId();
    adding = true;
    kind = "esim";
    title.value = nameOf(kind);
    note.value = "";
    part.fill({});
    was = { kind, title: title.value, note: "" };
    head.firstChild.textContent = "Add document";
    sheet.setAttribute("aria-label", "Add document");
    show();
    return true;
  }

  function edit(id) {
    if (phase) return false;
    paperId = id;
    const p = current();
    if (!p) {
      paperId = null;
      return false;
    }
    adding = false;
    kind = p.kind || "other";
    title.value = str(p.title);
    note.value = str(p.note);
    part.fill(p);
    was = fieldsOf(p);
    head.firstChild.textContent = "Document";
    sheet.setAttribute("aria-label", "Document: " + str(p.title));
    show();
    return true;
  }

  // how: "done", "saved" or "removed" tell the app; false says nothing.
  function close(how = false) {
    if (!isOpen() || phase === "saving") return;
    const id = paperId;
    paperId = null;
    adding = false;
    phase = null;
    refused = "";
    unsaved = false;
    asked = false;
    session += 1;
    title.disabled = false;
    note.disabled = false;
    done.disabled = false;
    sheet.classList.remove("is-saving");
    sheet.classList.remove("is-open");
    sheet.inert = true;
    scrim.hidden = true;
    root.classList.remove("staysheet-open");
    sheet.style.removeProperty("--kb");
    part.clear();
    if (sheet.contains(document.activeElement)) document.activeElement.blur();
    if (how === "done" || how === "saved" || how === "removed") onClose(id, how);
  }

  function onSave() {
    if (save.disabled || phase) return;
    const now = read();
    if (!now.title) {
      refused = NEEDS_NAME;
      update();
      title.focus();
      return;
    }
    const mine = session;
    const onUnsure = () => {
      if (mine !== session || phase !== "saving") return;
      phase = "checking";
      update();
    };
    let token;
    if (adding) {
      token = store.addPaper(now, { id: paperId, quiet: true, onUnsure });
    } else {
      if (!current()) return;
      const patch = diff(was, now);
      if (!Object.keys(patch).length) {
        if (part.pending()) pictures(paperId, mine);
        else close("saved");
        return;
      }
      token = store.updatePaper(paperId, patch, { quiet: true, onUnsure });
    }
    if (!token) {
      close(false);
      return;
    }
    phase = "saving";
    refused = "";
    unsaved = false;
    if (sheet.contains(document.activeElement)) document.activeElement.blur();
    update();
    store.outcome(token).then((out) => {
      if (mine !== session) {
        if (out && !out.saved) store.notify(LEFT_UNSAVED);
        return;
      }
      phase = null;
      if (out && out.saved) {
        if (out.item) {
          paperId = out.item.id;
          adding = false;
          was = fieldsOf(out.item);
        }
        if (part.pending()) {
          pictures(paperId, mine);
          return;
        }
        close("saved");
        return;
      }
      if (out && out.reason === "refused") refused = out.message;
      else unsaved = true;
      update();
    });
  }

  // The picked pictures, one by one (still saving meanwhile), then it closes.
  // One refused: it stays open with the reason by that picture; Save tries it again.
  function pictures(id, mine) {
    phase = "saving";
    update();
    part.upload(id).then((res) => {
      if (mine !== session) return;
      phase = null;
      if (res.failed) {
        update();
        return;
      }
      close("saved");
    });
  }

  function onRemove() {
    if (adding || del.disabled || phase || !current()) return;
    if (!asked) {
      asked = true;
      update();
      return;
    }
    store.removePaper(paperId);
    close("removed");
  }

  // The phone's keyboard: the sheet sits on top of it, the field in view (as the stay sheet).
  function keepInView() {
    if (!isOpen()) return;
    const vv = globalThis.visualViewport;
    const kb = vv ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0;
    if (kb > 0) sheet.style.setProperty("--kb", kb + "px");
    else sheet.style.removeProperty("--kb");
    const a = document.activeElement;
    if (!a || !sheet.contains(a) || !a.matches("input, textarea")) return;
    const box = (a.closest(".st-f") || a).getBoundingClientRect();
    const view = sheet.getBoundingClientRect();
    const pad = 12;
    if (box.bottom > view.bottom - pad) sheet.scrollTop += box.bottom - view.bottom + pad;
    else if (box.top < view.top + pad) sheet.scrollTop -= view.top + pad - box.top;
  }
  sheet.addEventListener("focusin", () => requestAnimationFrame(keepInView));
  if (globalThis.visualViewport) {
    globalThis.visualViewport.addEventListener("resize", keepInView);
    globalThis.visualViewport.addEventListener("scroll", keepInView);
  }

  // A kind key: the name follows it while it is still the last kind's own name (or empty).
  kinds.addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-kind]");
    if (!b || phase) return;
    const t = title.value.trim();
    if (!t || t === nameOf(kind)) title.value = nameOf(b.dataset.kind);
    kind = b.dataset.kind;
    refused = "";
    update();
  });
  tixBox.addEventListener("input", update);
  const edited = () => {
    if (asked) asked = false;
    if (refused) refused = "";
    update();
  };
  sheet.addEventListener("input", edited);
  sheet.addEventListener("change", edited);
  save.addEventListener("click", onSave);
  del.addEventListener("click", onRemove);
  done.addEventListener("click", () => close("done"));
  // A tap outside closes it only when nothing was changed (R33).
  scrim.addEventListener("click", () => {
    if (isOpen() && !changed()) close("done");
  });
  // Escape closes this sheet only: taken here, so the papers sheet under it stays (js/views/papers.js).
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || ev.isComposing || !isOpen()) return;
    ev.preventDefault();
    close("done");
  });
  sheet.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter" || ev.isComposing) return;
    if (ev.target === title) {
      ev.preventDefault();
      note.focus();
    } else if (ev.target === note) {
      ev.preventDefault();
      note.blur();
    }
  });

  store.subscribe((s) => {
    if (s && s.status === "nokey") {
      phase = null;
      close(false);
      title.value = "";
      note.value = "";
      part.clear();
      msg.textContent = "";
      return;
    }
    if (!isOpen()) return;
    // Removed on another phone while open: it closes (nothing to save it to).
    if (!adding && !current() && phase !== "saving") {
      phase = null;
      close(false);
      return;
    }
    update();
  });

  return { add, edit, close: (how) => close(how === "done" || how === "saved" || how === "removed" ? how : false), isOpen };
}
