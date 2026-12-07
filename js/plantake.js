// Compare against the live plan again when Take it is pressed.
const loose = (s) => s.normalize("NFKD").toLowerCase().replace(/[\p{M}\p{P}\p{Z}\s]/gu, "");
const changed = { reason: "Changed since the check." };
const agrees = { reason: "The app already agrees." };

export function diffKey(date, d) {
  return JSON.stringify([date, d.kind, d.time, d.title, d.planner, d.app, d.appStops]);
}

export function proposal(date, d, state) {
  if (d.kind === "stay" || d.kind === "noday") return { reason: "Change it by hand." };
  if (![...(state.days || []), ...(state.eves || [])].some(day => day.date === date)) return changed;
  const stops = state.stops.filter(s => s.date === date && !s.deleted);
  const matches = (title, time) => {
    const key = loose(title);
    return stops.filter(s => (s.time || "") === time && (key ? loose(s.title) === key : s.title === title));
  };
  const beforeTime = d.kind === "time" ? d.app : d.time;
  const beforeTitle = d.kind === "renamed" ? d.app : d.title;
  const hits = matches(beforeTitle, beforeTime);
  if (d.kind === "planner") {
    if (hits.length) return agrees;
    if (d.title.length > 80) return { reason: "The stop name is too long. Change it by hand." };
    return { action: "addStop", patch: { date, time: d.time, title: d.title } };
  }
  if (hits.length !== 1 || hits[0].pending || hits[0].failed) return changed;
  const id = hits[0].id;
  if (d.kind === "app") return { action: "deleteStop", id };
  if (d.kind === "time") {
    if (matches(d.title, d.planner).length) return agrees;
    return { action: "updateStop", id, patch: { time: d.planner } };
  }
  if (d.kind === "renamed") {
    if (matches(d.planner, d.time).length) return agrees;
    if (d.planner.length > 80) return { reason: "The stop name is too long. Change it by hand." };
    return { action: "updateStop", id, patch: { title: d.planner } };
  }
  return changed;
}
