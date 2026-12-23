/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Edit stay (宿泊): a stay's booking, opened from the hotel card's Edit
// (S-edit of the stay-ticket mock-up). The name, Japanese address and nights come from
// the planner and are not changed here; this adds the booking: the stop
// sheet's own Ticket part (js/views/ticketpart.js, { on: "stay" }: pictures or
// a PDF, and Booking ref, Name on booking, People, Room), the address in
// Latin letters and the phone (issue 88: the card's For forms) and the note.
// On the owner's phone only (js/check.js ownerOf), between the Ticket part and
// the address: 入室 Getting in (issue 136), Front desk or Self check-in (one
// choice, aria-pressed) and, with Self check-in on, the entry (the door code
// first, then how to get in; up to 200 letters, line breaks kept). Front desk
// saves selfCheckin false and leaves the entry as typed. open(id, { to:
// "entry" }) scrolls to that part (the card's Type it in, the trip check).
//
// mountStaySheet(root, store, keep, { onClose }) -> { open(stayId, { to }), close(restoreFocus), isOpen() }
// root is the phone. Built as the stop sheet is (js/views/stopsheet.js): the
// same sheet on the ticket stock, scrim, focus, Escape, inert, the Days pane
// on a computer, and staysheet-open on the phone while it is up so a new
// release waits. The fields are filled once, when it opens.
//
// Save sends only the fields that changed (store.saveStay, merge: true, so
// nothing typed in the Sheet is overwritten) and waits for the answer (R36),
// then sends the picked pictures one by one (each with its progress), then
// closes. Nothing changed and nothing picked: it closes. With no signal Save
// is off and it says so (pictures already picked stay picked). Refused: the
// backend's sentence, and everything typed is kept. The stay removed on
// another phone while it is open: it closes. onClose(how): "done" (Done,
// Escape, the scrim with nothing changed) or "saved"; the app opens the
// hotel card again then. A close the app makes itself (another sheet, the
// trip taken off this phone) says nothing.

import { dayHead, offWord } from "../format.js";
import { staySpan, nightOf } from "../plan.js";
import { mountTicketPart } from "./ticketpart.js";
import { ownerOf } from "../check.js";

const NO_SIGNAL = ". Stays need a connection."; // after why: offWord
const SAVING = "Saving…";
const CHECKING = "No answer from the trip sheet yet. Checking whether it was saved…";
const NO_SIGNAL_UNSAVED = ". That wasn’t saved.";
const NOT_SAVED = "That wasn’t saved. Tap Save to try again.";
const LEFT_UNSAVED = "That stay’s booking wasn’t saved.";

const MARKUP = `
<div class="sheet-top"><span id="syHead">Edit stay<i>宿泊</i></span><button type="button" id="syDone">Done</button></div>
<div class="st">
  <div class="st-day" id="syDay"></div>
  <p class="st-say">The name, Japanese address and nights come from the planner. Here you add the booking and the details for forms.</p>
  <div id="syTix"></div>
  <div class="en-edit" id="syEntryPart" hidden>
    <div class="st-sec"><b aria-hidden="true">入室</b>Getting in<i>Only people on this trip see it</i></div>
    <div class="en-pick" role="group" aria-label="Getting in"><button type="button" id="syDesk" aria-pressed="true">Front desk</button><button type="button" id="sySelf" aria-pressed="false">Self check-in</button></div>
    <label class="st-f" id="syEntryF"><span>Entry: the door code first, then how to get in</span><textarea id="syEntry" rows="3" maxlength="200" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea></label>
    <p class="en-hint" id="syEntryHint">The first line is printed large on the card. Empty, the card says the code is not in MAT yet.</p>
  </div>
  <label class="st-f"><span>Address in Latin letters</span><input id="syAddrEn" maxlength="160" autocomplete="off" placeholder="As you’d write it on a form"></label>
  <label class="st-f"><span>Phone</span><input id="syPhone" type="tel" inputmode="tel" maxlength="24" autocomplete="off"></label>
  <label class="st-f"><span>Note</span><textarea id="syNote" maxlength="300" rows="2"></textarea></label>
  <p class="st-msg" id="syMsg" role="status"></p>
  <div class="st-btns"><button type="button" class="st-save" id="sySave">Save</button></div>
</div>`;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const str = (v) => (typeof v === "string" ? v : "");

export function mountStaySheet(root, store, keep, { onClose = () => {} } = {}) {
  const scrim = el("div", "scrim");
  scrim.id = "staySheetScrim";
  scrim.hidden = true;
  const sheet = el("div", "sheet stop");
  sheet.id = "staySheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "Edit stay");
  sheet.inert = true;
  sheet.innerHTML = MARKUP;
  root.append(scrim, sheet);

  const $ = (id) => sheet.querySelector("#" + id);
  const done = $("syDone");
  const dayLine = $("syDay");
  const msg = $("syMsg");
  const save = $("sySave");
  const note = $("syNote");
  const addressEn = $("syAddrEn");
  const phone = $("syPhone");
  const tixBox = $("syTix");
  const entryPart = $("syEntryPart");
  const deskKey = $("syDesk");
  const selfKey = $("sySelf");
  const entry = $("syEntry");
  const entryF = $("syEntryF");
  const entryHint = $("syEntryHint");
  let selfOn = false; // the Self check-in key as it is now
  const part = mountTicketPart(tixBox, store, keep, { on: "stay" });

  let stayId = null;
  let was = null; // the fields as they were filled
  let phase = null; // "saving" while Save waits; "checking" when no answer came
  let refused = "";
  let unsaved = false;
  let session = 0;

  const isOpen = () => sheet.classList.contains("is-open");
  const current = () => (store.state.stays || []).find((s) => s && s.id === stayId && !s.deleted) || null;
  const online = () => store.state.online !== false;

  // The entry keeps its line breaks; only its ends are trimmed (as the backend does).
  const entryOf = (v) => str(v).replace(/\r\n?/g, "\n").trim();
  const read = () => ({ ...part.read(), addressEn: addressEn.value.trim(), phone: phone.value.trim(), note: note.value.trim(), selfCheckin: selfOn, entry: entryOf(entry.value) });
  const fieldsOf = (stay) => ({ ...part.fieldsOf(stay), addressEn: str(stay.addressEn).trim(), phone: str(stay.phone).trim(), note: str(stay.note).trim(), selfCheckin: stay.selfCheckin === true, entry: entryOf(stay.entry) });
  // Front desk or Self check-in: one choice; the entry and its hint show with Self check-in only.
  function pick(on) {
    selfOn = on;
    deskKey.setAttribute("aria-pressed", String(!on));
    selfKey.setAttribute("aria-pressed", String(on));
    deskKey.classList.toggle("is-on", !on);
    selfKey.classList.toggle("is-on", on);
    entryF.hidden = !on;
    entryHint.hidden = !on;
  }
  const diff = (from, to) => {
    const out = {};
    for (const k of Object.keys(to)) if (to[k] !== from[k]) out[k] = to[k];
    return out;
  };
  const changed = () => {
    const now = read();
    return Object.keys(now).some((k) => now[k] !== was[k]) || part.changed();
  };

  function update() {
    if (!isOpen()) return;
    const busy = phase !== null;
    note.disabled = busy;
    addressEn.disabled = busy;
    phone.disabled = busy;
    deskKey.disabled = busy;
    selfKey.disabled = busy;
    entry.disabled = busy;
    part.setBusy(busy);
    sheet.classList.toggle("is-saving", phase === "saving");
    done.disabled = phase === "saving";
    save.textContent = phase === "saving" ? SAVING : "Save";
    if (busy) {
      save.disabled = true;
      msg.textContent = phase === "checking" ? CHECKING : "";
      return;
    }
    if (part.reading()) {
      save.disabled = true;
      return;
    }
    const off = !online();
    save.disabled = off;
    msg.textContent = off ? offWord(store.state) + (unsaved ? NO_SIGNAL_UNSAVED : NO_SIGNAL) : refused || (unsaved ? NOT_SAVED : "");
  }

  function fill(stay) {
    note.value = str(stay.note);
    addressEn.value = str(stay.addressEn);
    phone.value = str(stay.phone);
    entry.value = str(stay.entry);
    pick(stay.selfCheckin === true);
    // Getting in: the owner's phone only.
    entryPart.hidden = !ownerOf(store.state);
    part.fill(stay);
    was = fieldsOf(stay);
    const span = staySpan(stay);
    const total = nightOf(stay, {}).total;
    const nights = total ? total + (total === 1 ? " night" : " nights") : "";
    dayLine.replaceChildren(el("b", "", str(stay.name).trim() || str(stay.nameJp).trim()), el("i", "", [span, nights].filter(Boolean).join(" · ")));
  }

  // opts.to "entry": scrolled to Getting in (the owner's phone only).
  function open(id, opts = {}) {
    if (phase) return false;
    stayId = id;
    const stay = current();
    if (!stay) {
      stayId = null;
      return false;
    }
    session += 1;
    phase = null;
    refused = "";
    unsaved = false;
    fill(stay);
    sheet.classList.add("is-open");
    sheet.inert = false;
    scrim.hidden = false;
    root.classList.add("staysheet-open");
    sheet.scrollTop = 0;
    update();
    done.focus({ preventScroll: true });
    if (opts && opts.to === "entry" && !entryPart.hidden) {
      const top = entryPart.getBoundingClientRect().top - sheet.getBoundingClientRect().top;
      sheet.scrollTop = Math.max(0, sheet.scrollTop + top - 12);
    }
    return true;
  }

  // how: "done" or "saved" tell the app (it opens the card again); false says nothing.
  function close(how = false) {
    if (!isOpen() || phase === "saving") return;
    const id = stayId;
    stayId = null;
    phase = null;
    refused = "";
    unsaved = false;
    session += 1;
    note.disabled = false;
    addressEn.disabled = false;
    phone.disabled = false;
    deskKey.disabled = false;
    selfKey.disabled = false;
    entry.disabled = false;
    done.disabled = false;
    sheet.classList.remove("is-saving");
    sheet.classList.remove("is-open");
    sheet.inert = true;
    scrim.hidden = true;
    root.classList.remove("staysheet-open");
    sheet.style.removeProperty("--kb");
    part.clear();
    if (sheet.contains(document.activeElement)) document.activeElement.blur();
    if (how === "done" || how === "saved") onClose(id, how);
  }

  function onSave() {
    if (save.disabled || phase) return;
    if (!current()) return;
    const patch = diff(was, read());
    if (!Object.keys(patch).length) {
      if (part.pending()) pictures(stayId, session);
      else close("saved");
      return;
    }
    const mine = session;
    const onUnsure = () => {
      if (mine !== session || phase !== "saving") return;
      phase = "checking";
      update();
    };
    phase = "saving";
    refused = "";
    unsaved = false;
    if (sheet.contains(document.activeElement)) document.activeElement.blur();
    const token = store.saveStay(stayId, patch, { quiet: true, onUnsure });
    if (!token) {
      phase = null;
      close(false);
      return;
    }
    update();
    store.outcome(token).then((out) => {
      if (mine !== session) {
        if (out && !out.saved) store.notify(LEFT_UNSAVED);
        return;
      }
      phase = null;
      if (out && out.saved) {
        if (out.item) was = fieldsOf(out.item);
        if (part.pending()) {
          pictures(stayId, mine);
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

  // The picked pictures, one by one (still saving meanwhile). All saved, or
  // waiting on the phone for signal: it closes. One refused: it stays open
  // with the reason by that picture; Save tries it again.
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

  // The phone's keyboard: the sheet sits on top of it, the field in view (as the stop sheet).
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

  // A picture picked or taken off (the Ticket part says so with an input event).
  tixBox.addEventListener("input", update);
  const edited = () => {
    if (!refused) return;
    refused = "";
    update();
  };
  sheet.addEventListener("input", edited);
  sheet.addEventListener("change", edited);
  save.addEventListener("click", onSave);
  const choose = (on) => {
    if (phase || on === selfOn) return;
    pick(on);
    edited();
    update();
  };
  deskKey.addEventListener("click", () => choose(false));
  selfKey.addEventListener("click", () => choose(true));
  done.addEventListener("click", () => close("done"));
  // A tap outside closes it only when nothing was changed (R33).
  scrim.addEventListener("click", () => {
    if (isOpen() && !changed()) close("done");
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !ev.isComposing && isOpen()) close("done");
  });
  // The keyboard's Next goes through the four facts, then the address and
  // the phone; on Phone it puts the keyboard away.
  const order = [...part.inputs(), addressEn, phone];
  order.forEach((f, i) => { f.enterKeyHint = i === order.length - 1 ? "done" : "next"; });
  sheet.addEventListener("keydown", (ev) => {
    const i = order.indexOf(ev.target);
    if (ev.key !== "Enter" || i < 0 || ev.isComposing) return;
    ev.preventDefault();
    if (order[i + 1]) order[i + 1].focus();
    else ev.target.blur();
  });

  function wipe() {
    phase = null;
    close(false);
    note.value = "";
    addressEn.value = "";
    phone.value = "";
    entry.value = "";
    pick(false);
    part.clear();
    dayLine.replaceChildren();
    msg.textContent = "";
  }

  store.subscribe((s) => {
    if (s && s.status === "nokey") {
      wipe();
      return;
    }
    if (!isOpen()) return;
    // Removed on another phone while open: it closes (nothing to save it to).
    if (!current() && phase !== "saving") {
      phase = null;
      close(false);
      return;
    }
    update();
  });

  return { open, close: (restoreFocus) => close(restoreFocus === "done" || restoreFocus === "saved" ? restoreFocus : false), isOpen };
}
