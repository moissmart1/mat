// Bags sent ahead (takkyubin), step 1: marks read from the Sign column. Pure: no DOM, no store.
// A stop is a bag line when its sign is exactly 発送, 受取 or 預け (trimmed). Nothing else is read.
// Standalone on purpose: plan.js imports this, so it must not import plan.js back.
const minutesOf = (time) => {
  const m = /^(\d{2}):(\d{2})$/.exec(typeof time === "string" ? time : "");
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h > 23 || min > 59 ? null : h * 60 + min;
};

export const BAG = {
  send: { jp: "発送", en: "Bags out", verb: "Send" },
  collect: { jp: "受取", en: "Bags in", verb: "Collect" },
  leave: { jp: "預け", en: "Bags left", verb: "Leave" },
};
const KINDS = { 発送: "send", 受取: "collect", 預け: "leave" };

export function bagKind(stop) {
  const sign = stop && typeof stop.signJp === "string" ? stop.signJp.trim() : "";
  return Object.prototype.hasOwnProperty.call(KINDS, sign) ? KINDS[sign] : "";
}

export function bagName(stop) {
  const k = bagKind(stop);
  if (!k) return "";
  const title = typeof stop.title === "string" ? stop.title.trim() : "";
  return title ? BAG[k].verb + " " + title : BAG[k].en;
}

// Only real dates (YYYY-MM-DD) pair: a hand-typed "Dec 14" never prints as "undefined NaN".
const live = (stops) => (Array.isArray(stops) ? stops : []).filter((x) => x && !x.deleted && typeof x.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.date));
const key = (x) => {
  const m = minutesOf(x.time);
  return x.date + " " + String(m === null ? 0 : m).padStart(4, "0");
};

// The first live collect after the send, on a later date. A leave pairs with the first collect
// after it on the same date (step 2 only).
export function pairOf(stops, send) {
  if (!send) return null;
  const k = bagKind(send);
  const all = live(stops).filter((x) => bagKind(x) === "collect");
  const after = all
    .filter((x) => (k === "leave" ? x.date === send.date && key(x) > key(send) : x.date > send.date))
    .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return after[0] || null;
}

const sends = (stops) => live(stops).filter((x) => bagKind(x) === "send");

// The sends that are on their way on `date`: after the send's day, before the arrival's.
export function transitFor(stops, date) {
  const out = [];
  for (const s of sends(stops)) {
    const p = pairOf(stops, s);
    if (!p || !(s.date < date && date < p.date)) continue;
    const first = String(p.detail || "").split(/\r?\n/)[0].split(/\.(?:\s|$)/)[0].trim();
    out.push({ what: String(s.title || "").trim(), where: first.slice(0, 60).trim(), date: p.date });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

const dayAfter = (date) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};

// The sends dated the day after `date` that go before noon (an untimed send counts).
export function packFor(stops, date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const next = dayAfter(date);
  const out = [];
  for (const s of sends(stops)) {
    if (s.date !== next) continue;
    const m = minutesOf(s.time);
    if (m !== null && m >= 720) continue;
    const p = pairOf(stops, s);
    out.push({ what: String(s.title || "").trim(), time: m === null ? "" : s.time, back: p ? p.date : "" });
  }
  return out;
}
