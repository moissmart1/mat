/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// The Photo Desk (写真部), look A: a panel over the app with the stamp
// book's mechanics (it rises from the foot, Close, the scrim or Escape put it
// away, focus goes back to whatever opened it). Every day that has frames is
// listed down it, today first, each as a paper slip: an ink band, then one
// row per frame with its number, its words (the every-day one tagged 毎日)
// and a strip of shots, yours first. Tap a shot to look at it, save it to
// this phone, or (your own) remove it.
//
// mountPhotoDesk(root, store, { getDesk, now, storage }) -> { open(opener),
// close(restoreFocus), isOpen(), available(), subscribe(fn) }
// - getDesk(): the desk (js/photos.js createPhotoDesk) or null: a look-only
//   link, a shared link, no trip. Nothing is drawn or fetched without one,
//   and available() is false while the desk is off, not yet known or has no frames.
// - It is a standalone panel: js/app.js opens it from You and, later, from a
//   key in the bottom bar (openPhotoDesk there).
// - Thumbs are asked only while the panel is open, for the days on screen.
//   A full picture only when one is opened.
// - Every frame line, name and message goes in with textContent.

import { deskDates, dayOrder, frameSpan, shotsOn, roomOn, framesFilled, two } from "../photos.js";
import { fillSeal } from "../picture.js";
import { japanClock } from "../stampbook.js";
import { tripNow } from "../plan.js";

const WD = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const Wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const Mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const STRIP_MAX = 4;
const HOW_KEY = "mat.pdHow";
export const FOOT = (n) => n + " frames by Haneda, for one dump at the end.";
export const HOW = "Take it with your camera first, then add it here. The app keeps a smaller copy, the size Instagram posts; your original stays in your camera roll.";
export const NOT_IN = "The frames aren’t in yet.";
export const ASKING = "Getting the frames.";

const parts = (iso) => [Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), Number(iso.slice(8, 10))];
const wday = (iso) => {
  const [y, m, d] = parts(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
// "SAT 12 DEC" and "Sat 12 Dec".
export const dayBig = (iso) => WD[wday(iso)] + " " + parts(iso)[2] + " " + MON[parts(iso)[1] - 1];
export const daySmall = (iso) => Wd[wday(iso)] + " " + parts(iso)[2] + " " + Mon[parts(iso)[1] - 1];

// The strip's width with k squares, the +N key, the add box and the count (px; css/photodesk.css).
const GAP = 12;
export const stripWidth = (k, more, add, count) => k * 50 + Math.max(0, k - 1) * GAP + (more ? GAP + 44 : 0) + (add ? GAP + 74 : 0) + (count ? GAP + 52 : 0);

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const MARKUP = `
<div class="pd-top"><span class="pd-title"><i>写真部</i> Photo Desk</span><span class="pd-n" id="pdN"></span><button type="button" id="pdDone">Close</button></div>
<div class="pd-scroll" id="pdScroll" tabindex="-1">
  <div class="pd-days" id="pdDays"></div>
  <p class="pd-say" id="pdSay" role="status" aria-live="polite"></p>
  <p class="pd-foot" id="pdFoot"></p>
  <p class="pd-foot" id="pdHow" hidden></p>
</div>
<input type="file" accept="image/*" multiple id="pdFile" tabindex="-1" aria-hidden="true" hidden>`;

export function mountPhotoDesk(root, store, { getDesk = () => null, now = () => Date.now(), storage = null } = {}) {
  const scrim = el("div", "scrim");
  scrim.id = "pdScrim";
  scrim.hidden = true;
  const panel = el("div", "pd");
  panel.id = "photoDesk";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-label", "Photo Desk");
  panel.inert = true;
  panel.innerHTML = MARKUP;
  root.append(scrim, panel);
  const $ = (id) => panel.querySelector("#" + id);
  const days = $("pdDays");
  const say = $("pdSay");
  const done = $("pdDone");
  const scroll = $("pdScroll");
  const file = $("pdFile");

  let opened = false;
  let opener = null;
  let addFor = 0; // the frame the file picker was opened for
  let look = null; // { node, id }
  let expanded = new Set(); // frames showing all their shots
  let watched = null; // the desk whose changes are heard
  let unwatch = null;
  let timer = null;
  let seen = null; // IntersectionObserver over the day sections
  const visibleDays = new Set();
  const subs = new Set();

  const desk = () => {
    try {
      return getDesk();
    } catch {
      return null;
    }
  };
  // For a way in: shown while the desk may be open (js/photos.js reachable).
  const available = () => {
    const d = desk();
    return !!d && d.reachable();
  };
  const tellSubs = () => {
    for (const fn of [...subs]) {
      try {
        fn();
      } catch {
        // one listener's trouble
      }
    }
  };
  const person = (name) => (store.state.people || []).find((p) => p && p.name === name) || { name };
  const today = () => {
    try {
      return tripNow(store.state, now()).date;
    } catch {
      return new Date(now()).toISOString().slice(0, 10);
    }
  };

  // Hear the desk that is current (it is made again for a new link).
  function follow() {
    const d = desk();
    if (d === watched) return;
    if (unwatch) unwatch();
    unwatch = null;
    watched = d;
    if (d) unwatch = d.onChange(() => {
      if (opened) render();
      tellSubs();
    });
    tellSubs();
  }

  // ---- drawing ----

  function square(p, me) {
    const d = desk();
    const b = el("button", "pd-sq" + (p.state === "in" ? "" : " is-wait"));
    b.type = "button";
    b.dataset.id = p.id;
    const who = p.by === me ? "Your shot" : p.by + "’s shot";
    b.setAttribute("aria-label", who);
    const url = d ? d.thumb(p.id) : null;
    if (url) {
      const img = el("img");
      img.alt = "";
      img.draggable = false;
      img.src = url;
      b.append(img);
    }
    const seal = el("i", "pd-seal");
    seal.setAttribute("aria-hidden", "true");
    fillSeal(seal, person(p.by), p.by);
    b.append(seal);
    return b;
  }

  function stateText(p) {
    const box = el("span", "pd-st");
    if (p.state === "refused") {
      box.append(el("b", "", "Not added: " + p.message));
      const keys = el("span", "pd-keys");
      const tryB = el("button", "pd-try", "Try again");
      tryB.type = "button";
      tryB.dataset.id = p.id;
      const rm = el("button", "pd-rm", "Remove");
      rm.type = "button";
      rm.dataset.id = p.id;
      keys.append(tryB, rm);
      box.append(keys);
      box.classList.add("is-refused");
      return box;
    }
    if (p.state === "sending") box.append(el("b", "", p.memory ? "Sending. Keep MAT open." : "Sending…"));
    else if (p.memory) box.append(el("b", "", "Sending. Keep MAT open."));
    else box.append(el("b", "", "Waiting for signal."), el("b", "", "Safe on this phone."));
    return box;
  }

  function frameRow(f, m) {
    const row = el("div", "pd-row" + (expanded.has(f.n) ? " is-all" : ""));
    row.dataset.n = String(f.n);
    row.append(el("span", "pd-num", two(f.n)));
    const body = el("div", "pd-body");
    const line = el("p", "pd-line" + (f.daily ? " is-daily" : ""));
    if (f.daily) line.append(el("i", "pd-daily", "毎日"));
    line.append(document.createTextNode(f.line));
    body.append(line);
    const shots = shotsOn(m.photos, f.n, m.me);
    const room = roomOn(m.photos, f.n, m.me);
    const strip = el("div", "pd-strip");
    if (!shots.length) {
      const add = el("button", "pd-add pd-none", "Nobody yet. Add yours");
      add.type = "button";
      add.dataset.n = String(f.n);
      strip.append(add);
    } else {
      const all = expanded.has(f.n);
      // As many squares as the row has room for beside the add box (at most four), then +N; the count only when it fits.
      let k = Math.min(STRIP_MAX, shots.length);
      while (k > 1 && stripWidth(k, k < shots.length, room > 0, false) > m.room) k--;
      const counted = shots.length >= 2 && stripWidth(k, k < shots.length, room > 0, true) <= m.room;
      const show = all ? shots : shots.slice(0, k);
      const mineWaiting = shots.filter((p) => p.by === m.me && p.state !== "in");
      for (const p of show) strip.append(square(p, m.me));
      if (!all && shots.length > k) {
        const more = el("button", "pd-more", "+" + (shots.length - k));
        more.type = "button";
        more.dataset.n = String(f.n);
        more.setAttribute("aria-label", "Show all " + shots.length + " shots");
        strip.append(more);
      }
      if (room > 0) {
        const mine = shots.filter((p) => p.by === m.me).length;
        const add = el("button", "pd-add", mine ? "Add another" : "Add yours");
        add.type = "button";
        add.dataset.n = String(f.n);
        strip.append(add);
      }
      if (counted || (all && shots.length >= 2)) strip.append(el("span", "pd-count", shots.length + " shots"));
      if (mineWaiting.length) {
        // One line of words for your shots not yet in: the newest's state says it.
        const worst = mineWaiting.find((p) => p.state === "refused") || mineWaiting.find((p) => p.state === "sending") || mineWaiting[0];
        body.append(stateText(worst));
      }
    }
    body.insertBefore(strip, body.children[1] || null);
    row.append(body);
    return row;
  }

  function render() {
    follow();
    const d = desk();
    const m = d ? d.model() : { on: false, frames: [], photos: [], me: null };
    $("pdN").textContent = m.on ? framesFilled(m.frames, m.photos) + " / " + m.frames.length : "";
    if (!m.on) {
      // Not asked yet this visit (opening asks): say so, not that the frames aren't in.
      days.replaceChildren(el("p", "pd-empty", d && d.reachable() ? ASKING : NOT_IN));
      $("pdFoot").textContent = "";
      $("pdHow").hidden = true;
      return;
    }
    const keepY = scroll.scrollTop;
    // The room a frame's strip has: the list's width less the row's padding and the number's column.
    const wide = days.clientWidth || Math.min(root.clientWidth || 393, 600) - 32;
    m.room = Math.max(120, wide - 56);
    const order = dayOrder(deskDates(m.frames), today());
    const total = m.frames.length;
    const sections = order.map((date) => {
      const fs = m.frames.filter((f) => f.date === date).sort((a, b) => a.n - b.n);
      const sec = el("section", "pd-day");
      sec.dataset.date = date;
      const head = el("h3", "pd-dh");
      head.append(el("span", "", dayBig(date)));
      if (date === today()) head.append(el("i", "pd-today", "Today"));
      sec.append(head);
      const slip = el("div", "pd-slip");
      const band = el("div", "pd-band");
      band.append(el("b", "", "写真部 PHOTO DESK"), el("span", "", frameSpan(fs) + " / " + total));
      slip.append(band);
      for (const f of fs) slip.append(frameRow(f, m));
      sec.append(slip);
      return sec;
    });
    days.replaceChildren(...sections);
    scroll.scrollTop = keepY;
    $("pdFoot").textContent = FOOT(total);
    observe();
    askThumbs();
    if (look) drawLookInfo();
  }

  // ---- thumbs: only for the days on screen ----

  function observe() {
    if (seen) seen.disconnect();
    visibleDays.clear();
    if (typeof IntersectionObserver !== "function") {
      const first = days.querySelector(".pd-day");
      if (first) visibleDays.add(first.dataset.date);
      return;
    }
    seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) visibleDays.add(e.target.dataset.date);
        else visibleDays.delete(e.target.dataset.date);
      }
      askThumbs();
    }, { root: scroll, rootMargin: "200px 0px" });
    for (const s of days.querySelectorAll(".pd-day")) seen.observe(s);
  }

  function askThumbs() {
    const d = desk();
    if (!opened || !d) return;
    const m = d.model();
    const want = [];
    for (const p of m.photos) {
      if (p.state !== "in" || d.thumb(p.id)) continue;
      const f = m.frames.find((x) => x.n === p.frame);
      if (f && visibleDays.has(f.date)) want.push(p.id);
    }
    if (want.length) d.loadThumbs(want);
  }

  // ---- looking at one shot ----

  function openLook(id) {
    const d = desk();
    if (!d) return;
    closeLook(false);
    const node = el("div", "pd-look");
    node.setAttribute("role", "dialog");
    node.setAttribute("aria-label", "Photo");
    node.tabIndex = -1;
    node.innerHTML = `<div class="pd-lk-top"><button type="button" class="pd-back">Close</button></div>
<div class="pd-lk-pic"><img alt=""></div>
<p class="pd-lk-msg" role="status"></p>
<p class="pd-lk-cap"><b></b><span></span></p>
<p class="pd-lk-who"></p>
<div class="pd-lk-keys"><button type="button" class="pd-save">Save to this phone</button><button type="button" class="pd-del" hidden>Remove</button></div>
<div class="pd-lk-ask" hidden><span>Remove this shot for everyone?</span><button type="button" class="pd-yes">Remove</button><button type="button" class="pd-no">Keep</button></div>`;
    panel.append(node);
    look = { node, id, url: null };
    scroll.inert = true;
    done.inert = true;
    const img = node.querySelector("img");
    const t = d.thumb(id);
    if (t) img.src = t;
    drawLookInfo();
    node.querySelector(".pd-back").focus({ preventScroll: true });
    const mine = look;
    d.full(id).then((r) => {
      if (look !== mine) return;
      if (r && r.url) {
        img.src = r.url;
        mine.url = r.url;
      } else {
        node.querySelector(".pd-lk-msg").textContent = (r && r.message) || "";
      }
    });
  }

  function drawLookInfo() {
    const d = desk();
    if (!look || !d) return;
    const m = d.model();
    const p = m.photos.find((x) => x.id === look.id);
    if (!p) {
      closeLook(true);
      return;
    }
    const f = m.frames.find((x) => x.n === p.frame);
    const node = look.node;
    node.querySelector(".pd-lk-cap b").textContent = two(p.frame);
    node.querySelector(".pd-lk-cap span").textContent = f ? f.line : "";
    const at = Date.parse(p.at);
    const name = p.by === m.me ? "You" : p.by;
    node.querySelector(".pd-lk-who").textContent = name + (isFinite(at) ? " · " + daySmall(new Date(at + 9 * 3600000).toISOString().slice(0, 10)) + " " + japanClock(at) : "");
    node.querySelector(".pd-del").hidden = p.by !== m.me;
  }

  function closeLook(restoreFocus) {
    if (!look) return false;
    const id = look.id;
    look.node.remove();
    look = null;
    scroll.inert = false;
    done.inert = false;
    if (restoreFocus) {
      const sq = days.querySelector('.pd-sq[data-id="' + CSS.escape(id) + '"]');
      if (sq) sq.focus({ preventScroll: true });
      else done.focus({ preventScroll: true });
    }
    return true;
  }

  async function save() {
    const d = desk();
    if (!look || !d) return;
    const m = d.model();
    const p = m.photos.find((x) => x.id === look.id);
    const msg = look.node.querySelector(".pd-lk-msg");
    let url = look.url;
    if (!url) {
      const r = await d.full(look.id);
      url = r && r.url;
      if (!url) {
        msg.textContent = (r && r.message) || "";
        return;
      }
    }
    const initial = p && p.by ? p.by.slice(0, 1).toLowerCase().replace(/[^a-z0-9]/g, "") || "x" : "x";
    const name = "mat-" + two(p ? p.frame : 0) + "-" + initial + ".jpg";
    try {
      // From the data address itself (fetch of a data: address is not allowed by the page's rules).
      const raw = atob(url.slice(url.indexOf(",") + 1));
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const blob = new Blob([bytes], { type: "image/jpeg" });
      const f = typeof File === "function" ? new File([blob], name, { type: "image/jpeg" }) : null;
      if (f && navigator.canShare && navigator.canShare({ files: [f] }) && navigator.share) {
        await navigator.share({ files: [f] });
        return;
      }
    } catch (e) {
      if (e && e.name === "AbortError") return; // the share sheet was put away
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    document.body.append(a);
    a.click();
    a.remove();
  }

  // ---- taps ----

  panel.addEventListener("click", async (ev) => {
    const d = desk();
    if (!d) return;
    const t = ev.target;
    if (look && look.node.contains(t)) {
      if (t.closest(".pd-back")) closeLook(true);
      else if (t.closest(".pd-save")) save();
      else if (t.closest(".pd-del")) {
        look.node.querySelector(".pd-lk-ask").hidden = false;
        look.node.querySelector(".pd-lk-keys").hidden = true;
        look.node.querySelector(".pd-no").focus({ preventScroll: true });
      } else if (t.closest(".pd-no")) {
        look.node.querySelector(".pd-lk-ask").hidden = true;
        look.node.querySelector(".pd-lk-keys").hidden = false;
        look.node.querySelector(".pd-del").focus({ preventScroll: true });
      } else if (t.closest(".pd-yes")) {
        const id = look.id;
        const r = await d.remove(id);
        if (r.ok) closeLook(false);
        else if (look) {
          look.node.querySelector(".pd-lk-msg").textContent = r.message;
          look.node.querySelector(".pd-lk-ask").hidden = true;
          look.node.querySelector(".pd-lk-keys").hidden = false;
        }
      }
      return;
    }
    const add = t.closest(".pd-add");
    if (add) {
      addFor = Number(add.dataset.n);
      say.textContent = "";
      file.value = "";
      file.click();
      return;
    }
    const more = t.closest(".pd-more");
    if (more) {
      expanded.add(Number(more.dataset.n));
      render();
      return;
    }
    const tryB = t.closest(".pd-try");
    if (tryB) {
      d.retry(tryB.dataset.id);
      return;
    }
    const rm = t.closest(".pd-rm");
    if (rm) {
      const r = await d.remove(rm.dataset.id);
      if (!r.ok && r.message) say.textContent = r.message;
      return;
    }
    const sq = t.closest(".pd-sq");
    if (sq) openLook(sq.dataset.id);
  });

  file.addEventListener("change", async () => {
    const d = desk();
    const files = Array.from(file.files || []);
    file.value = "";
    if (!d || !files.length || !addFor) return;
    const r = await d.add(addFor, files);
    const words = [];
    if (r.skipped > 0) words.push(r.skipped === 1 ? "1 photo wasn’t taken: a frame holds 3 of yours." : r.skipped + " photos weren’t taken: a frame holds 3 of yours.");
    if (r.message) words.push(r.message);
    say.textContent = words.join(" ");
  });

  // ---- opening and closing ----

  function open(from = null) {
    if (opened) return;
    follow();
    opened = true;
    opener = from || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    say.textContent = "";
    expanded = new Set();
    const how = $("pdHow");
    let shown = false;
    try {
      shown = !!(storage && storage.getItem(HOW_KEY));
    } catch {
      shown = false;
    }
    how.textContent = HOW;
    how.hidden = shown;
    if (!shown) {
      try {
        if (storage) storage.setItem(HOW_KEY, "1");
      } catch {
        // shown again next time
      }
    }
    scroll.scrollTop = 0;
    render();
    panel.classList.add("is-open");
    panel.inert = false;
    scrim.hidden = false;
    root.classList.add("pd-open");
    done.focus({ preventScroll: true });
    const d = desk();
    if (d) d.refresh();
    clearInterval(timer);
    // While open and in sight, the index is asked every minute.
    timer = setInterval(() => {
      const dd = desk();
      if (dd && document.visibilityState !== "hidden") dd.refresh();
    }, 60000);
  }

  function close(restoreFocus = true) {
    if (!opened) return;
    closeLook(false);
    opened = false;
    clearInterval(timer);
    timer = null;
    if (seen) seen.disconnect();
    seen = null;
    panel.classList.remove("is-open");
    panel.inert = true;
    scrim.hidden = true;
    root.classList.remove("pd-open");
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    if (restoreFocus === true && opener && opener.isConnected && !opener.hidden) opener.focus({ preventScroll: true });
    opener = null;
  }

  done.addEventListener("click", () => close());
  scrim.addEventListener("click", () => close());
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || !opened || ev.isComposing) return;
    if (!closeLook(true)) close();
  });
  store.subscribe((s) => {
    if (s && s.status === "nokey") {
      close(false);
      days.replaceChildren();
    }
    follow();
  });

  return {
    open,
    close: (restoreFocus) => close(restoreFocus),
    isOpen: () => opened,
    available,
    // The desk was made or let go (js/app.js): hear the current one, and draw again if open.
    sync() {
      follow();
      if (opened) render();
    },
    // Hears when the desk comes, goes or changes (for its way in: You, and the bar key to come).
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    // What a way in shows at its right: "3 of 36"; "Open" before this visit has
    // asked (nothing is asked until the desk opens); "" while it can't be opened.
    count() {
      const d = desk();
      if (!d || !d.reachable()) return "";
      if (!d.available()) return "Open";
      const m = d.model();
      return framesFilled(m.frames, m.photos) + " of " + m.frames.length;
    },
  };
}
