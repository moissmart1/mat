/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
import { tripNow } from "../plan.js";
import { readChoice, plainOff } from "../where.js";
import { tonightStay, stayTarget, distanceM, bearing, headingOf, turn, pointOf, distanceText, wayText, isSpot, norm, HERE_M, DOOR_M, goodDoorFix } from "../compass.js";

const PIN_KEY = "mat.pin.";
// How long after Start with no heading before the dial says there is no compass.
const NO_HEADING_MS = 2500;
// End the session ten minutes after the last interaction.
const IDLE_MS = 10 * 60 * 1000;
// The dial is redrawn only for a change of at least this many degrees.
const MIN_TURN = 1;

const MSG = {
  unpinFailed: "Couldn’t remove the pin on this phone.",
  pinFailed: "Couldn’t save the pin on this phone.",
  start: "Tap Start, then hold the phone flat in front of you.",
  noSpot: "This phone doesn’t know where the hotel is yet. When you’re there, tap Pin location.",
  finding: "Finding where you are…",
  pinning: "Pinning…",
  flat: "Approximate heading. Hold the phone flat, away from metal.",
  noCompass: "No compass on this phone: north is at the top.",
  compassOff: "The phone didn’t allow the compass, so north is at the top. To ask again, close the app fully and reopen it.",
  locOff: "Location is off for this app. Allow it in the phone’s settings for this browser, then tap Start.",
  noLoc: "This phone can’t share its location here.",
  // #138: worded for each case. Only declined in MAT (Not now) has no line: Use my location takes its place.
  whereOff: "Location is off in Settings. Turn it on there to use the compass.",
  whereRefused: "This phone said no to Location for MAT. Location in Settings says how to allow it.",
  lost: "Can’t find where you are right now. Try again in the open.",
  noStays: "No hotel tonight",
};

const MARKUP = `
<div class="sheet-top"><span>Back to the hotel<i>帰り道</i></span><button type="button" id="cpDone">Done</button></div>
<div class="cp" id="cpBody">
  <div class="cp-pick" id="cpPick" role="group" aria-label="Which hotel" hidden></div>
  <div class="cp-to" id="cpTo"><b id="cpName"></b><span id="cpEn"></span></div>
  <div class="cp-dial" id="cpDial" aria-hidden="true">
    <svg class="cp-face" id="cpFace" viewBox="0 0 200 200" focusable="false">
      <circle cx="100" cy="100" r="96" class="cp-rim"/>
      <circle cx="100" cy="100" r="78" class="cp-ring"/>
      <g id="cpTicks"></g>
      <text x="100" y="40" class="cp-n">北</text>
      <text x="160" y="104" class="cp-l">東</text>
      <text x="100" y="168" class="cp-l">南</text>
      <text x="40" y="104" class="cp-l">西</text>
      <text x="100" y="22" class="cp-ne">N</text>
    </svg>
    <svg class="cp-needle" id="cpNeedle" viewBox="0 0 200 200" focusable="false">
      <path d="M100 30 L111 100 L100 92 L89 100 Z" class="cp-tip"/>
      <path d="M100 170 L111 100 L100 108 L89 100 Z" class="cp-tail"/>
    </svg>
    <span class="cp-hub">宿</span>
  </div>
  <div class="lcd cp-lcd" id="cpLcd">
    <div class="cp-far" id="cpFar">– – –</div>
    <div class="cp-way" id="cpWay" aria-live="polite"></div>
    <div class="cp-door" id="cpDoor" hidden>Standing at the door? <button type="button" id="cpDoorPin">Pin location</button></div>
  </div>
  <p class="cp-msg" id="cpMsg"></p>
  <button type="button" class="cp-go" id="cpGo">Start</button>
  <div class="cp-pin" id="cpPinRow">
    <span id="cpPinT"></span>
    <span class="cp-pin-b"><button type="button" id="cpPin">Pin location</button><button type="button" id="cpUnpin" hidden>Unpin</button></span>
  </div>

</div>`;

// The spot pinned on this phone for a stay (Pin location), or null.
export function pinOn(storage, id) {
  try {
    return storage ? JSON.parse(storage.getItem(PIN_KEY + id)) : null;
  } catch {
    return null;
  }
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const str = (v) => (typeof v === "string" ? v.trim() : "");

// The stays that can be picked: not deleted, by first night.
function liveStays(s) {
  return (Array.isArray(s.stays) ? s.stays : [])
    .filter((x) => x && x.id && !x.deleted && (str(x.name) || str(x.nameJp)))
    .sort((a, b) => String(a.firstNight || "9").localeCompare(String(b.firstNight || "9")));
}

export function mountCompass(root, store, { clock, storage, where } = {}) {
  const scrim = el("div", "scrim");
  scrim.id = "compassScrim";
  scrim.hidden = true;
  const sheet = el("div", "sheet stay compass");
  sheet.id = "compass";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "Back to the hotel");
  sheet.inert = true;
  sheet.innerHTML = MARKUP;
  root.append(scrim, sheet);
  sheet.addEventListener("touchstart", () => {}, { passive: true });

  const $ = (id) => sheet.querySelector("#" + id);
  const done = $("cpDone");
  const pick = $("cpPick");
  const nameEl = $("cpName");
  const enEl = $("cpEn");
  const face = $("cpFace");
  const needle = $("cpNeedle");
  const far = $("cpFar");
  const way = $("cpWay");
  const msg = $("cpMsg");
  const go = $("cpGo");
  const pinRow = $("cpPinRow");
  const pinT = $("cpPinT");
  const pinBtn = $("cpPin");
  const unpinBtn = $("cpUnpin");
  // The distance's small print (#160 C): over DOOR_M from the plan's spot, with no pin of this phone's.
  const door = $("cpDoor");

  // The dial's ticks: every 10°, longer every 30°.
  const ticks = $("cpTicks");
  const NS = "http://www.w3.org/2000/svg";
  for (let a = 0; a < 360; a += 10) {
    const t = document.createElementNS(NS, "line");
    const long = a % 30 === 0;
    t.setAttribute("x1", "100");
    t.setAttribute("x2", "100");
    t.setAttribute("y1", long ? "6" : "8");
    t.setAttribute("y2", long ? "17" : "13");
    t.setAttribute("class", long ? "cp-t is-long" : "cp-t");
    t.setAttribute("transform", "rotate(" + a + " 100 100)");
    ticks.append(t);
  }

  let opened = false;
  let back = null; // gets focus on close
  let stayId = null;
  let chosenId = null;
  let running = false;
  let pinning = false;
  let here = null;
  let heading = null;
  let compassRefused = false;
  let locProblem = null;
  let watchId = null;
  let session = 0;
  let idleTimer = null;
  let noHeadingTimer = null;
  let spot = null;
  let hotelBearing = null;
  let faceAt = 0;
  let needleAt = 0;

  const pinOf = (id) => pinOn(storage, id);

  const stays = () => liveStays(store.state);
  // Why location can't be used here, or null: "off" (Off in You), "refused"
  // (the phone said no) or "notnow" (only declined in MAT, by Not now on the
  // Days question, #138).
  function stopped() {
    const no = choice => choice === "off" || choice === "refused" || choice === "notnow";
    const w = where.state();
    if (no(w)) return w;
    // A second tab may have turned Location off before its storage event arrives.
    const c = readChoice(storage);
    return no(c) ? c : null;
  }
  const blocked = () => !!stopped();
  // One tap on Use my location turns it on (#138): only declined in MAT, or a
  // plain "off" from before #138 (Off in You or the old Not now, which nothing
  // tells apart: the tap is the person's own choice, then the phone's prompt).
  const offer = (why) => why === "notnow" || (why === "off" && where.supported() && plainOff(storage));
  const screenAngle = () => {
    try {
      if (screen.orientation && typeof screen.orientation.angle === "number") return screen.orientation.angle;
    } catch {
      // older phones
    }
    return typeof window.orientation === "number" ? window.orientation : 0;
  };

  // ---- drawing ----

  let shownPick = "";
  function drawPick(list) {
    pick.hidden = list.length < 2;
    const sig = JSON.stringify(list.map((s) => [s.id, s.name, s.nameJp]));
    if (sig !== shownPick) {
      shownPick = sig;
      pick.replaceChildren(
        ...list.map((s) => {
          const b = el("button", "", str(s.name) || str(s.nameJp));
          b.type = "button";
          b.dataset.stay = s.id;
          return b;
        }),
      );
    }
    for (const b of pick.children) {
      const on = b.dataset.stay === stayId;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    }
  }

  function say(text) {
    if (msg.textContent !== text) msg.textContent = text;
  }

  // Store and clock updates can change tonight’s stay while the sheet is open.
  function render() {
    if (!opened) return;
    const list = stays();
    const s = chosenId ? list.find(stay => stay.id === chosenId) : tonightStay(list, tripNow(store.state, clock.now()));
    const nextId = s?.id || null;
    if (nextId !== stayId) stop();
    stayId = nextId;
    const pin = stayId ? pinOf(stayId) : null;
    spot = s ? stayTarget(s, pin) : null;
    if (running && (!s || (!spot && !pinning) || blocked())) stop();
    drawPick(list);

    sheet.classList.toggle("is-empty", !s);
    if (!s) {
      nameEl.textContent = "";
      enEl.textContent = "";
      far.textContent = "– – –";
      way.textContent = "";
      door.hidden = true;
      say(MSG.noStays);
      go.hidden = true;
      pinRow.hidden = true;
      return;
    }
    const jp = str(s.nameJp);
    const en = str(s.name);
    nameEl.textContent = jp || en;
    enEl.textContent = jp && en ? en : "";
    enEl.hidden = !(jp && en);

    const t = spot;
    hotelBearing = t && here ? bearing(here, t) : null;
    sheet.classList.toggle("has-spot", !!t);
    sheet.classList.toggle("is-live", running && !!here && !!t);
    sheet.classList.toggle("has-heading", running && heading !== null);

    // The LCD: how far, and which way in words.
    // Only on a fix of 200 m or better: a rough one is no reason to doubt the plan.
    door.hidden = !(t && here && !pin && !pinning && goodDoorFix(here.accuracy) && distanceM(here, t) > DOOR_M);
    if (t && here) {
      const m = distanceM(here, t);
      const deg = hotelBearing;
      const p = pointOf(deg);
      const f = distanceText(m);
      if (far.textContent !== f) far.textContent = f;
      const w = (m > HERE_M ? p.jp + " · " : "") + wayText(m, deg, here.accuracy);
      if (way.textContent !== w) way.textContent = w;
    } else {
      if (far.textContent !== "– – –") far.textContent = "– – –";
      const w = t ? (t.from === "pin" ? "Pinned on this phone" : "From the plan") : "Not pinned yet";
      if (way.textContent !== w) way.textContent = w;
    }

    // The one line that says what is going on.
    const why = stopped();
    const offered = offer(why);
    if (pinning) say(MSG.pinning);
    else if (offered) say("");
    else if (why) say(!where.supported() ? MSG.noLoc : why === "refused" ? MSG.whereRefused : MSG.whereOff);
    else if (locProblem) say(MSG[locProblem]);
    else if (!t) say(MSG.noSpot);
    else if (!running) say(MSG.start);
    else if (!here && !compassRefused) say(MSG.finding);
    else if (heading === null && compassRefused) say(MSG.compassOff);
    else if (heading === null && noHeadingTimer === null) say(MSG.noCompass);
    else if (heading === null) say(MSG.finding);
    else say(MSG.flat);

    // Only declined in MAT (or a plain off): one tap turns Location on, as Use it does, and starts.
    go.hidden = offered ? false : !t || (running && !locProblem);
    go.textContent = offered ? "Use my location" : locProblem ? "Try again" : "Start";

    // The pin: always on offer, so a hotel whose plan link is off can be put right.
    pinRow.hidden = false;
    pinT.textContent = pin ? "Pinned on this phone" : t ? "Not where the plan says?" : "Standing at the hotel?";
    pinBtn.textContent = pinning ? "Pinning…" : pin ? "Move pin here" : "Pin location";
    pinBtn.disabled = pinning;
    unpinBtn.hidden = !pin;

    drawDial();
  }

  function drawDial() {
    const desiredFace = -(heading ?? 0);
    const desiredNeedle = (hotelBearing ?? 0) + desiredFace;
    const faceTurn = turn(norm(faceAt), norm(desiredFace));
    const needleTurn = turn(norm(needleAt), norm(desiredNeedle));
    // A still phone jitters by fractions of a degree: redraw from 1 degree up.
    if (Math.abs(faceTurn) < MIN_TURN && Math.abs(needleTurn) < MIN_TURN) return;
    if (faceTurn) {
      faceAt += faceTurn;
      face.style.transform = "rotate(" + faceAt + "deg)";
    }
    if (needleTurn) {
      needleAt += needleTurn;
      needle.style.transform = "rotate(" + needleAt + "deg)";
    }
  }

  function onOrient(ev) {
    const h = headingOf(ev, screenAngle());
    if (!running || compassRefused || h === null || h === heading) return;
    const first = heading === null;
    heading = h;
    if (first) render();
    else drawDial();
  }

  function stop() {
    session++;
    running = false;
    pinning = false;
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    window.removeEventListener("deviceorientation", onOrient);
    window.removeEventListener("deviceorientationabsolute", onOrient);
    clearTimeout(idleTimer);
    clearTimeout(noHeadingTimer);
    noHeadingTimer = null;
    here = null;
    hotelBearing = null;
    heading = null;
    compassRefused = false;
    locProblem = null;
  }

  function resetIdle() {
    clearTimeout(idleTimer);
    if (running) idleTimer = setTimeout(() => { stop(); render(); }, IDLE_MS);
  }

  function start(pin) {
    stop();
    if (!opened || document.hidden || !stayId || blocked() || (!spot && !pin)) return render();
    const token = session;
    const active = () => token === session && opened && !document.hidden && !blocked();
    const fail = err => {
      if (!active()) return;
      stop();
      locProblem = err?.code === 1 ? "locOff" : "lost";
      render();
    };
    running = true;
    pinning = pin;
    resetIdle();
    if (!pin) {
      const orient = globalThis.DeviceOrientationEvent;
      const listen = ok => {
        if (!active()) return;
        compassRefused = !ok;
        if (ok) {
          window.addEventListener("deviceorientation", onOrient);
          window.addEventListener("deviceorientationabsolute", onOrient);
          noHeadingTimer = setTimeout(() => { noHeadingTimer = null; render(); }, NO_HEADING_MS);
        }
        render();
      };
      try {
        if (orient?.requestPermission) orient.requestPermission().then(r => listen(r === "granted"), () => listen(false));
        else listen(true);
      } catch { listen(false); }
    }
    try {
      watchId = navigator.geolocation.watchPosition(pos => {
        if (!active()) return;
        const { latitude: lat, longitude: lng, accuracy } = pos.coords;
        if (!isSpot({ lat, lng })) return fail();
        if (pin) {
          stop();
          try {
            storage.setItem(PIN_KEY + stayId, JSON.stringify({ lat: +lat.toFixed(5), lng: +lng.toFixed(5) }));
          } catch { locProblem = "pinFailed"; }
        } else {
          if (here && here.lat === lat && here.lng === lng && here.accuracy === accuracy) return;
          here = { lat, lng, accuracy };
        }
        render();
      }, fail, { enableHighAccuracy: true, maximumAge: pin ? 0 : 5000, timeout: 20000 });
    } catch { fail(); }
    render();
  }

  function open(id = null, returnFocus = null) {
    if (store.state.status !== "ready") return false;
    stop();
    chosenId = id;
    back = returnFocus;
    opened = true;
    render();
    sheet.classList.add("is-open");
    sheet.inert = false;
    scrim.hidden = false;
    root.classList.add("compass-open");
    sheet.scrollTop = 0;
    done.focus({ preventScroll: true });
    return true;
  }

  function close(restore = true) {
    if (!opened) return;
    stop();
    opened = false;
    chosenId = stayId = spot = null;
    faceAt = needleAt = 0;
    face.style.transform = needle.style.transform = "";
    pick.replaceChildren();
    shownPick = "";
    for (const n of [nameEl, enEl, far, way, msg, pinT]) n.textContent = "";
    sheet.classList.remove("is-open");
    sheet.inert = true;
    scrim.hidden = true;
    root.classList.remove("compass-open");
    if (restore) back?.();
    back = null;
  }

  done.addEventListener("click", () => close());
  scrim.addEventListener("click", () => close());
  document.addEventListener("keydown", ev => {
    // Close only this sheet: the hotel card under it must not see the same Escape.
    if (ev.key === "Escape" && opened && !ev.isComposing) { ev.stopImmediatePropagation(); close(); }
  });
  go.addEventListener("click", () => {
    if (offer(stopped())) where.ask();
    start(false);
  });
  pinBtn.addEventListener("click", () => start(true));
  $("cpDoorPin").addEventListener("click", () => start(true));
  unpinBtn.addEventListener("click", () => {
    try { storage.removeItem(PIN_KEY + stayId); }
    catch { locProblem = "unpinFailed"; }
    render();
  });
  pick.addEventListener("click", ev => {
    const b = ev.target.closest("button[data-stay]");
    if (b) { chosenId = b.dataset.stay; render(); }
  });
  sheet.addEventListener("pointerdown", resetIdle);
  sheet.addEventListener("keydown", resetIdle);
  const pause = () => { stop(); render(); };
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  window.addEventListener("pagehide", pause);
  where.subscribe(render);
  window.addEventListener("storage", ev => {
    if (ev.key === "mat.where" && ["off", "refused", "notnow"].includes(ev.newValue)) pause();
  });
  store.subscribe(() => { if (store.state.status !== "ready") close(false); else render(); });
  clock.subscribe(render);
  return { open, close, isOpen: () => opened };
}
