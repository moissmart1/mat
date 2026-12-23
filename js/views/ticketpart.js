/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Ticket part of a stop's Edit sheet (js/views/stopsheet.js), under its
// other fields, as the tickets mock-up's three attach steps: the pictures
// already on the stop (each with Remove), Add pictures or a PDF (the phone's
// own picker), each picked picture as a thumbnail with who it is for (the
// whole group, js/format.js allOf: "All three" for three, "Both" for two, /
// M / A / T: one file is for everyone, as many files as people are theirs in
// trip order, one tap changes it) and, for a person, their seat;
// then the four facts shown with the ticket.
// A ticket or a booking (version 50, 1A): on a stop, each picked file and
// each picture already on it has a second pill row, 切符 Ticket (the default)
// or 予約 Booking. A picked file marked Booking has no For row and no seat
// (a booking is for everyone) and is sent with role "booking"; a picture on
// the stop is marked at once (store.setTicketRole, Undo on the bar), not on
// Save. The heading reads 券 Ticket or booking. Under the facts, one more pill
// row: Real ticket still to come? No / Boarding pass / Collect there / Later
// (tkLater), saved with the stop's other fields; with Boarding pass, a
// Boards time (boards, issue #140: the flight stub prints it). A stay shows none of this.
//
// mountTicketPart(box, store, keep, { on }) -> { fill(stop), read(), fieldsOf(stop),
//   changed(), pending(), setBusy(on), upload(stopId), clear(), inputs() }
// With { on: "stay" } it is a stay's booking (js/views/staysheet.js): the
// pictures are those with t.stay === the stay's id and are sent with stay
// (no stop), the fourth fact is Room (tkRoom) where a stop has Seats or time,
// and the words say stay and booking. Without it every word and call is as
// it was for a stop.
// With { on: "paper" } it is a paper for the whole trip (issue #94,
// js/views/papersheet.js): the pictures are those with t.paper === the
// paper's id, sent with paper; no facts, no booking pills, no ticket to come.
// - fill(stop, { coming }): the stop's facts and pictures, nothing picked (stop is {} for a new one);
//   coming: opened from a ticket still to come's Add (a ticket picked clears tkLater, fix round 1).
// - read(): the facts as the backend takes them ({ tkRef, tkName, tkPeople, tkSeat }).
// - upload(stopId) -> { saved, waiting, failed }: sends each picked picture in
//   turn (kept in the keep first, so one that has to wait for signal is still
//   on the phone), showing each one's progress; one refused leaves the others
//   going and stays in the list with the reason.
// Every file is read by its first bytes (js/tickets.js sniff): an SVG or any
// other file is refused at once with a sentence. A PDF is turned into
// pictures of its pages here, before anything is sent; more pages than the
// stop has room for are said before Save, not after. Text goes in with
// textContent; a thumbnail is an <img> from a blob: URL of bytes the phone
// made itself (or checked, from the keep).

import { LIMITS, NOT_A_TICKET, sniff, shrink, shrinkCanvas, pdfPages, keptOrLate, isBooking, pictureNumbers, byPageThenId, letGoUrls } from "../tickets.js";
import { newId } from "../time.js";
import { fillSeal } from "../picture.js";
import { allOf, onceBack } from "../format.js";

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const str = (v) => (typeof v === "string" ? v : "");
const STOP_FACTS = [
  ["tkRef", "Booking ref"],
  ["tkName", "Name on booking"],
  ["tkPeople", "People"],
  ["tkSeat", "Seats or time"],
  ["tkHow", "How to use"],
  ["tkManage", "Manage booking"],
];
const STAY_FACTS = [
  ["tkRef", "Booking ref"],
  ["tkName", "Name on booking"],
  ["tkPeople", "People"],
  ["tkRoom", "Room"],
];
const mb = (chars) => {
  const bytes = (chars * 3) / 4;
  return (bytes < 50000 ? "under 0.1" : (Math.round(bytes / 100000) / 10).toFixed(1)) + " MB";
};

// What is true of pictures that are waiting: every one met a busy trip sheet
// (not a lack of signal), or they wait for signal. Not kept on this phone
// (out.unkept: the keep's write failed or never ended, or only the memory
// keep): never "Saved on this phone"; closing MAT would lose it.
// s: the store's state (whether it is signal that is missing: onceBack).
export function waitingSentence(out, s = null) {
  if (out.waiting > 0 && out.busy === out.waiting) return "The trip sheet is busy. It will go up in a moment." + (out.unkept ? " Keep MAT open until it goes up." : "");
  if (out.unkept) return "Keep MAT open until it goes up.";
  if (out.busy > 0) return "Saved on this phone. It goes up in a moment, or " + onceBack(s) + ".";
  return "Saved on this phone. It goes up " + onceBack(s) + ".";
}

export function mountTicketPart(box, store, keep, { on = "stop" } = {}) {
  const onPaper = on === "paper";
  // A paper is like a stay here (no booking pills, no ticket to come), with no facts at all.
  const onStay = on === "stay" || onPaper;
  const FACTS = onPaper ? [] : onStay ? STAY_FACTS : STOP_FACTS;
  // The words that differ on a stay, or on a paper.
  const W = onPaper
    ? { none: "No picture on this paper yet.", shown: "", full: "This sheet stops at " + LIMITS.perStop + " pictures on a paper in all, so there is no room here.", holds: "a paper holds", rest: "The rest are on the paper.", file: "ppTkFile", field: "pp" }
    : onStay
    ? { none: "No booking on this stay yet.", shown: "Shown with the booking", full: "This sheet stops at " + LIMITS.perStop + " pictures on a stay in all, so there is no room here. Add tickets counts each person’s own.", holds: "a stay holds", rest: "The rest are on the stay.", file: "syTkFile", field: "sy" }
    : { none: "No ticket on this stop yet.", shown: "Shown with the ticket", full: "This sheet stops at " + LIMITS.perStop + " pictures on a stop in all, so there is no room here. Add tickets counts each person’s own.", holds: "a stop holds", rest: "The rest are on the stop.", file: "stTkFile", field: "st" };
  box.classList.add("tkp");
  const head = el("div", "st-sec tkp-h");
  const count = el("i", "", "Optional");
  if (onPaper) head.append(el("b", "", "写"), "Pictures", count);
  else if (onStay) head.append(el("b", "", "切符"), "Ticket", count);
  else head.append(el("b", "", "券"), "Ticket or booking", count);
  const have = el("div", "tkp-have");
  const none = el("p", "st-none", W.none);
  const pick = el("label", "tkp-add");
  const input = el("input");
  input.type = "file";
  input.accept = "image/jpeg,image/png,application/pdf";
  input.multiple = true;
  input.id = W.file;
  pick.append(input, el("span", "", "Add pictures or a PDF"));
  const picked = el("div", "tkp-picked");
  const say = el("p", "tkp-say");
  say.setAttribute("role", "status");
  const facts = el("div", "tkp-facts");
  const fhead = el("div", "st-sec tkp-fh");
  fhead.append(el("b", "", "控"), W.shown);
  const fields = {};
  const pair = () => el("div", "st-2");
  const rows = [pair(), pair()];
  if (!onStay && !onPaper) rows.push(pair());
  FACTS.forEach(([k, label], i) => {
    const l = el("label", "st-f");
    const f = el("input");
    f.id = W.field + k[0].toUpperCase() + k.slice(1);
    f.maxLength = k === "tkManage" ? 500 : k === "tkHow" ? 200 : LIMITS.fact;
    if (k === "tkManage") f.type = "url";
    f.autocomplete = "off";
    f.enterKeyHint = i === FACTS.length - 1 ? "done" : "next";
    l.append(el("span", "", label), f);
    rows[Math.floor(i / 2)].append(l);
    fields[k] = f;
  });
  facts.append(fhead, ...rows);
  // A real ticket still to come (a stop's only): saved with the facts by read().
  const LATER_OPTS = [["", "No"], ["boarding", "Boarding pass"], ["pickup", "Collect there"], ["later", "Later"]];
  let later = "";
  let laterWas = "";
  const laterRow = el("div", "file-for tkp-later");
  function drawLater() {
    laterRow.replaceChildren("Real ticket still to come? ", ...LATER_OPTS.map(([v, label]) => {
      const b = el("button", later === v ? "is-on" : "", label);
      b.type = "button";
      b.dataset.later = v;
      b.setAttribute("aria-pressed", String(later === v));
      b.disabled = busy;
      return b;
    }));
  }
  // When the flight boards (#140): shown while Boarding pass is the choice, saved with the facts.
  const HHMM = /^\d{2}:\d{2}$/;
  const timeIn = (v) => (typeof v === "string" && HHMM.test(v.trim()) ? v.trim() : "");
  const boardsBox = el("label", "st-f st-time tkp-boards");
  const boardsIn = el("input");
  boardsIn.type = "time";
  boardsIn.id = W.field + "Boards";
  boardsBox.append(el("span", "", "Boards"), boardsIn);
  boardsBox.hidden = true;
  const drawBoards = () => {
    boardsBox.hidden = later !== "boarding";
    boardsIn.disabled = busy;
  };
  if (!onStay) facts.append(laterRow, boardsBox);
  // Opened from a ticket still to come's own Add (fix round 1, I1): a picture
  // picked as a ticket here IS what was coming, so the pills go to No and it
  // is saved so with the picture (Undo on the bar takes both back). Dropped
  // again, the pills are as they were. From the stop's Edit, a picture keeps
  // the choice (a flight's e-ticket beside a boarding pass in the app).
  let comingNow = false;
  let comingCleared = false;
  function followComing() {
    if (!comingNow) return;
    const ticket = picks.some((p) => p.role !== "booking");
    if (ticket && later !== "") {
      later = "";
      comingCleared = true;
    } else if (!ticket && comingCleared) {
      later = laterWas;
      comingCleared = false;
    } else return;
    drawLater();
    drawBoards();
    box.dispatchEvent(new Event("input", { bubbles: true }));
  }
  box.replaceChildren(head, have, none, picked, pick, say, ...(onPaper ? [] : [facts]));

  let stop = null;
  let was = {};
  let picks = []; // { key, name, size, mime, w, h, data, blob, url, who, seat, page, role, row, state }
  let urls = [];
  const haveUrls = new Map(); // a picture on the stop -> its thumbnail's address, made once
  let busy = false;
  let reading = 0; // files still being turned into pictures

  const people = () => (store.state.people || []).map((p) => p.name).filter(Boolean);
  // The live pictures on a stop (t.stop) or, on a stay, on that stay (t.stay), or on a paper (t.paper).
  const liveOn = (id) => (store.state.tickets || []).filter((t) => t && (onPaper ? t.paper === id : onStay ? t.stay === id : t.stop === id) && !t.gone);
  const placeOf = (t) => (onPaper ? t.paper : onStay ? t.stay : t.stop);
  const room = () => {
    const onStop = stop && stop.id ? liveOn(stop.id).length : 0;
    const inTrip = (store.state.tickets || []).filter((t) => t && !t.gone).length;
    return Math.max(0, Math.min(LIMITS.perStop - onStop - picks.length, LIMITS.perTrip - inTrip - picks.length));
  };

  const url = (blob) => {
    const u = URL.createObjectURL(blob);
    urls.push(u);
    return u;
  };

  // A thumbnail from a blob (one URL each) or an address made already.
  function thumb(blob, made = null) {
    const th = el("div", "th");
    if (blob || made) {
      const img = el("img");
      img.alt = "";
      img.src = made || url(blob);
      th.append(img);
    } else th.append(el("b", "", "券"));
    return th;
  }

  function whoLabel(t) {
    // Several in a group are numbered in sequence, 1 of 2 (#150); every row listed counts.
    const num = pictureNumbers(liveOn(placeOf(t)), null, { copies: true }).get(t.id);
    const many = !!num && num.of > 1;
    if (t.who) return t.who + "’s code" + (many ? ", " + num.n + " of " + num.of : "");
    if (many) return "Page " + num.n + " of " + num.of;
    return liveOn(placeOf(t)).length > 1 ? "Page " + t.page : "For " + allOf(people().length);
  }

  // The pictures already on the stop, each with Remove (at once, Undo on the bar).
  function drawHave() {
    const list = stop && stop.id ? liveOn(stop.id).slice().sort((a, b) => (a.who || "~").localeCompare(b.who || "~") || byPageThenId(a, b)) : [];
    const nodes = list.map((t) => {
      const r = el("div", "file is-on");
      r.dataset.id = t.id;
      const th = thumb(null, haveUrls.get(t.id) || null);
      if (!haveUrls.has(t.id) && keep.have(t.id)) {
        keep.get(t.id).then(async (blob) => {
          if (!blob || haveUrls.has(t.id) || (await sniff(blob)) !== t.mime) return;
          haveUrls.set(t.id, url(blob));
          if (r.isConnected) th.replaceChildren(thumb(null, haveUrls.get(t.id)).firstChild);
        });
      }
      const n = el("div", "file-n", whoLabel(t));
      n.append(el("i", "", [t.seat, t.pending ? "Saving…" : ""].filter(Boolean).join(" · ") || mb(t.size || 0)));
      const x = el("button", "file-rm", "Remove");
      x.type = "button";
      x.dataset.rm = t.id;
      x.disabled = busy || !!t.pending || store.state.online === false;
      x.setAttribute("aria-label", "Remove " + whoLabel(t));
      r.append(th, n, x);
      // A ticket or a booking: marked at once (not on Save), never while saving or still being sent.
      // Off with no signal too, as Remove is: the change could not be saved (review M2).
      if (!onStay) r.append(roleRow("set", t.id, isBooking(t) ? "booking" : "", busy || !!t.pending || store.state.online === false));
      return r;
    });
    have.replaceChildren(...nodes);
    none.hidden = nodes.length > 0 || picks.length > 0;
    const n = list.length + picks.length;
    count.textContent = n ? n + (n === 1 ? " picture" : " pictures") : "Optional";
  }

  function forRow(p) {
    const fr = el("div", "file-for");
    fr.append("For ");
    // Both, All three, ... or Everyone: as many as are on the trip (issue 103).
    const all = allOf(people().length);
    const opts = [["", all.charAt(0).toUpperCase() + all.slice(1)], ...people().map((name) => [name, null])];
    for (const [v, label] of opts) {
      const b = el("button", p.who === v ? "is-on" : "", label || "");
      if (!label) {
        const person = (store.state.people || []).find((x) => x && x.name === v);
        b.append(fillSeal(el("span", "mini"), { ...person, initials: [...v][0].toUpperCase() }, v));
      }
      b.type = "button";
      b.dataset.for = p.key + "|" + v;
      b.setAttribute("aria-pressed", String(p.who === v));
      if (v) b.setAttribute("aria-label", "For " + v);
      b.disabled = busy;
      fr.append(b);
    }
    return fr;
  }

  // 切符 Ticket or 予約 Booking: the For row's pills a second time. how: "pick"
  // (a picked file, by its key) or "set" (a picture on the stop, by its id).
  function roleRow(how, key, role, off) {
    const fr = el("div", "file-for file-role");
    fr.append("This is ");
    for (const [v, jp, en] of [["", "切符", "Ticket"], ["booking", "予約", "Booking"]]) {
      const b = el("button", role === v ? "is-on" : "", jp + " " + en);
      b.type = "button";
      b.dataset[how === "pick" ? "role" : "setrole"] = key + "|" + v;
      b.setAttribute("aria-pressed", String(role === v));
      b.disabled = off;
      fr.append(b);
    }
    return fr;
  }

  function drawPicked() {
    picked.replaceChildren(...picks.map((p) => {
      const r = el("div", "file");
      r.dataset.key = p.key;
      if (p.state === "failed") r.classList.add("is-failed");
      const n = el("div", "file-n", p.name);
      const st = p.state === "saving" ? "Saving…" : p.state === "failed" ? p.message : mb(p.data.length);
      n.append(el("i", "", st));
      const x = el("button", "file-x", "×");
      x.type = "button";
      x.dataset.drop = p.key;
      x.disabled = busy;
      x.setAttribute("aria-label", "Remove " + p.name);
      if (!p.url) p.url = url(p.blob);
      r.append(thumb(null, p.url), n, x);
      // A booking is for everyone: no For row and no seat.
      const booking = !onStay && p.role === "booking";
      if (!booking) r.append(forRow(p));
      if (!onStay) r.append(roleRow("pick", p.key, p.role || "", busy));
      // A paper's picture has no seat.
      if (p.who && !booking && !onPaper) {
        const l = el("label", "st-f file-seat");
        const f = el("input");
        f.value = p.seat;
        f.maxLength = LIMITS.fact;
        f.autocomplete = "off";
        f.dataset.seat = p.key;
        f.disabled = busy;
        l.append(el("span", "", p.who + "’s seat"), f);
        r.append(l);
      }
      return r;
    }));
    drawHave();
  }

  // Turns picked files into pictures, in the order picked. One file: for all
  // three; as many as there are people: theirs, in trip order.
  async function take(files) {
    const list = [...files];
    if (!list.length) return;
    reading += 1;
    let refused = 0;
    let cut = "";
    const ppl = people();
    const forEach = list.length > 1 && list.length === ppl.length;
    try {
      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        const type = await sniff(file);
        const who = forEach ? ppl[i] : "";
        const name = str(file.name).slice(0, 60) || "Picture";
        if (type === "application/pdf") {
          const space = room();
          if (!space) {
            cut = W.full;
            continue;
          }
          say.textContent = "Reading the PDF…";
          let got;
          let failedPage = false;
          try {
            got = await pdfPages(file, {
              max: space,
              // Each page shrunk as soon as it is drawn (minor 3); one that
              // cannot be is said, and the pages before it are kept (minor 2).
              each: async (canvas, k) => {
                if (failedPage) return;
                try {
                  const pic = await shrinkCanvas(canvas);
                  picks.push({ key: newId(), name: name + " · page " + (k + 1), who, seat: "", page: k + 1, role: "", ...pic });
                } catch {
                  failedPage = true;
                }
              },
            });
          } catch {
            cut = "That PDF couldn’t be read here. Try a screenshot of the ticket instead.";
            continue;
          }
          if (failedPage) cut = "Not every page of that PDF could be made into a picture on this phone. Try a screenshot of the ticket instead.";
          else if (got.total > got.drawn) {
            cut = "This PDF has " + got.total + " pages; " + W.holds + " " + LIMITS.perStop + " pictures, so only the first " + got.drawn + (got.drawn === 1 ? " page" : " pages") + " will be kept.";
          }
          // One page alone is named after the file.
          if (got.total === 1 && picks.length && picks[picks.length - 1].name === name + " · page 1") picks[picks.length - 1].name = name;
          continue;
        }
        if (type !== "image/jpeg" && type !== "image/png") {
          refused += 1;
          continue;
        }
        if (!room()) {
          cut = W.full;
          continue;
        }
        try {
          const pic = await shrink(file);
          picks.push({ key: newId(), name, who, seat: "", page: 1, role: "", ...pic });
        } catch (e) {
          cut = (e && e.message) || NOT_A_TICKET;
        }
      }
    } catch {
      // Anything else that went wrong reading the files (minor 2): said, and what was made is kept.
      cut = cut || "A file couldn’t be read on this phone. Try a screenshot of the ticket instead.";
    } finally {
      reading -= 1;
      say.textContent = [refused ? (refused === 1 ? "That file can’t be a ticket. " : refused + " files can’t be tickets. ") + NOT_A_TICKET : "", cut].filter(Boolean).join(" ");
      drawPicked();
      followComing();
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  input.addEventListener("change", () => {
    const files = input.files;
    take(files).finally(() => {
      input.value = "";
    });
  });
  box.addEventListener("click", (ev) => {
    const lt = ev.target.closest("[data-later]");
    if (lt && !busy) {
      later = lt.dataset.later;
      comingCleared = false; // the person's own choice stands
      drawLater();
      drawBoards();
      box.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    const pr = ev.target.closest("[data-role]");
    if (pr && !busy) {
      const [key, role] = pr.dataset.role.split("|");
      const p = picks.find((x) => x.key === key);
      if (p) {
        p.role = role;
        drawPicked();
        followComing();
      }
      return;
    }
    const sr = ev.target.closest("[data-setrole]");
    if (sr && !busy && !sr.disabled) {
      const [id, role] = sr.dataset.setrole.split("|");
      const t = liveOn(stop ? stop.id : "").find((x) => x.id === id);
      if (t && (isBooking(t) ? "booking" : "") !== role) {
        store.setTicketRole(id, role);
        drawHave();
      }
      return;
    }
    const f = ev.target.closest("[data-for]");
    if (f && !busy) {
      const [key, who] = f.dataset.for.split("|");
      const p = picks.find((x) => x.key === key);
      if (p) {
        p.who = who;
        drawPicked();
      }
      return;
    }
    const d = ev.target.closest("[data-drop]");
    if (d && !busy) {
      picks = picks.filter((x) => x.key !== d.dataset.drop);
      say.textContent = "";
      drawPicked();
      followComing();
      box.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    const rm = ev.target.closest("[data-rm]");
    if (rm && !busy && !rm.disabled) {
      store.removeTicket(rm.dataset.rm);
      drawHave();
    }
  });
  box.addEventListener("input", (ev) => {
    const s = ev.target.closest && ev.target.closest("[data-seat]");
    if (!s) return;
    const p = picks.find((x) => x.key === s.dataset.seat);
    if (p) p.seat = s.value;
  });

  function clear() {
    letGoUrls(urls, document.images); // a preview still loading is let go when it ends
    urls = [];
    haveUrls.clear();
    picks = [];
    say.textContent = "";
    picked.replaceChildren();
    have.replaceChildren();
  }

  const laterIn = (v) => (LATER_OPTS.some(([k]) => k && k === v) ? v : "");
  function fieldsOf(s) {
    const out = {};
    for (const [k] of FACTS) out[k] = str(s && s[k]).trim();
    if (!onStay) {
      out.tkLater = laterIn(s && s.tkLater);
      out.boards = timeIn(s && s.boards);
    }
    return out;
  }

  function fill(s, { coming = false } = {}) {
    clear();
    comingNow = !onStay && coming === true;
    comingCleared = false;
    stop = s && s.id ? s : null;
    for (const [k] of FACTS) fields[k].value = str(s && s[k]);
    was = fieldsOf(s);
    later = laterWas = onStay ? "" : laterIn(s && s.tkLater);
    boardsIn.value = onStay ? "" : timeIn(s && s.boards);
    drawLater();
    drawBoards();
    drawHave();
  }

  function read() {
    const out = {};
    for (const [k] of FACTS) out[k] = fields[k].value.trim();
    if (!onStay) {
      out.tkLater = later;
      out.boards = timeIn(boardsIn.value);
    }
    return out;
  }

  const changed = () => picks.length > 0 || reading > 0 || FACTS.some(([k]) => fields[k].value.trim() !== was[k]) || later !== laterWas || (!onStay && timeIn(boardsIn.value) !== was.boards);

  function setBusy(on) {
    if (busy === on) return;
    busy = on;
    input.disabled = on;
    pick.classList.toggle("is-off", on);
    for (const [k] of FACTS) fields[k].disabled = on;
    drawLater();
    drawBoards();
    drawPicked();
  }

  async function upload(stopId) {
    const out = { saved: 0, waiting: 0, failed: 0, busy: 0 };
    stop = (store.state[onPaper ? "papers" : onStay ? "stays" : "stops"] || []).find((s) => s && s.id === stopId) || { id: stopId };
    const todo = picks.filter((p) => p.state !== "saved");
    const at = keep.gen; // a wipe meanwhile: nothing more is kept or sent
    const waitingKept = []; // the keep.put of each picture that waits on the phone
    for (const p of todo) {
      if (at !== keep.gen || store.state.status === "nokey") break;
      p.state = "saving";
      p.message = "";
      drawPicked();
      say.textContent = "Saving " + (todo.indexOf(p) + 1) + " of " + todo.length + "…";
      const id = newId();
      // Into the keep too, so a picture that has to wait for signal is sent from
      // there after a reload. Not waited for (fix round 1, I3): a keep that
      // never answers must not hold up Save; the data travels with the add.
      // One that waits for signal is waited for after the loop (keptOrLate).
      const kept = keep.put(id, p.blob, { gen: at });
      // A booking page (a stop's only): for everyone, no seat, numbered among the stop's booking pages.
      const booking = !onStay && p.role === "booking";
      const who = booking ? "" : p.who;
      const sameWho = liveOn(stopId).filter((t) => (booking ? isBooking(t) : !isBooking(t) && (t.who || "") === who)).length;
      const where = onPaper ? { paper: stopId } : onStay ? { stay: stopId } : { stop: stopId };
      const pic = { id, ...where, who, seat: booking ? "" : p.seat.trim(), page: Math.min(LIMITS.perStop, Math.max(p.page, sameWho + 1)), mime: p.mime, w: p.w, h: p.h, data: p.data };
      if (booking) pic.role = "booking";
      const token = store.addTicket(pic, { kept: kept.then((ok) => ok === true && keep.lasting) });
      const res = await store.ticketOutcome(token);
      if (res && res.saved) {
        p.state = "saved";
        out.saved += 1;
      } else if (res && res.reason === "queued") {
        p.state = "saved";
        out.waiting += 1;
        waitingKept.push(kept);
        if (res.busy) out.busy += 1;
      } else {
        p.state = "failed";
        p.message = (res && res.message) || "That picture wasn’t saved.";
        out.failed += 1;
        keep.drop(id);
      }
      picks = picks.filter((x) => x.state !== "saved");
      drawPicked();
    }
    // Only "waiting on this phone" once they are in the keep: closing MAT before then would lose them.
    if (waitingKept.length) out.unkept = (await keptOrLate(keep, waitingKept)) !== true;
    // The sheet closes when nothing failed, so this is said on the bar too.
    if (out.unkept) store.notify(waitingSentence(out, store.state));
    say.textContent = out.failed
      ? (out.failed === 1 ? "One picture wasn’t saved. " : out.failed + " pictures weren’t saved. ") + W.rest
      : out.waiting
      ? waitingSentence(out, store.state)
      : "";
    return out;
  }

  store.subscribe(() => {
    if (box.isConnected && !box.closest("[inert]")) drawHave();
  });
  keep.subscribe(() => {
    if (box.isConnected && !box.closest("[inert]")) drawHave();
  });

  return {
    fill, read, fieldsOf, changed, setBusy, upload, clear,
    pending: () => picks.filter((p) => p.state !== "saved").length,
    reading: () => reading > 0,
    inputs: () => [...FACTS.map(([k]) => fields[k]), ...(onStay ? [] : [boardsIn])],
  };
}
