import { dayHead } from "../format.js";
import { diffKey, moreLine, proposal } from "../plantake.js";

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function values(d) {
  const stop = [d.time, d.title].filter(Boolean).join(" · ");
  switch (d.kind) {
    case "time": return [d.title, d.planner, d.app];
    case "renamed": return [d.time, d.planner, d.app];
    case "planner": return ["Add stop", stop, "No stop"];
    case "app": return ["Remove stop", "No stop", stop];
    case "stay": return ["Stay", d.planner || "No stay", d.app || "No stay"];
    case "noday": return ["Day", "No column", d.appStops + (d.appStops === 1 ? " stop" : " stops")];
  }
}

function cell(label, value) {
  const box = el("div", "sl-c");
  const words = el("span");
  words.append(el("small", "", label), el("b", "", value));
  box.append(words);
  return box;
}

export function mountPlanTake(entry, panel, store, storage) {
  let report = null, session = 0, busy = false, message = "";
  let showLeft = false, left = new Set();
  const taken = new Map();
  const owner = () => store.state.personal && store.state.me && store.state.people[0]?.name === store.state.me;
  const pref = "mat.plannerLeft";
  const toggle = (open) => {
    entry.setAttribute("aria-expanded", String(open));
    entry.lastElementChild.textContent = open ? "Close" : "Open";
    panel.hidden = !open;
  };

  function close() {
    session++;
    toggle(false);
    report = null;
    message = "";
    showLeft = false;
    left.clear();
    taken.clear();
    panel.replaceChildren();
  }

  async function load(force) {
    const mine = ++session;
    report = null;
    message = "Checking the planner…";
    draw();
    try {
      const result = await store.planDiffs(force);
      if (mine !== session || !owner()) return;
      report = result;
      message = "";
    } catch (err) {
      if (mine !== session || !owner()) return;
      message = err.message || "The planner check could not be reached.";
    }
    draw();
  }

  function button(label, fn, disabled = false) {
    const b = el("button", "sl-o", label);
    b.type = "button";
    b.disabled = disabled;
    b.addEventListener("click", fn);
    return b;
  }

  async function take(date, diff, key, expected) {
    if (!owner() || busy || panel.hidden) return;
    const mine = session;
    busy = true;
    message = "Checking the stop…";
    draw();
    try {
      const fresh = await store.refresh();
      if (mine !== session || !owner()) return;
      if (!fresh) {
        message = "The app could not check the stop. Try again when there is signal.";
        return;
      }
      const p = proposal(date, diff, store.state);
      if (!p.action || p.action !== expected.action || p.id !== expected.id) {
        message = p.reason || "Changed since the check.";
        return;
      }
      // was: the stop as this phone saw it; the backend checks it under its
      // lock, so a change from another phone in between is refused (#157 minor 3).
      const args = p.action === "deleteStop" ? { id: p.id, was: p.was }
        : p.action === "updateStop" ? { id: p.id, patch: p.patch, was: p.was } : null;
      const opts = { quiet: true, ...(args ? { args } : {}), onUnsure() {
        if (mine === session) { message = "Waiting to confirm the change."; draw(); }
      } };
      message = "Saving…";
      draw();
      const token = p.action === "addStop" ? store.addStop(p.patch, opts)
        : p.action === "deleteStop" ? store.deleteStop(p.id, opts) : store.updateStop(p.id, p.patch, opts);
      const out = token && await store.outcome(token);
      if (mine !== session || !owner()) return;
      if (out?.saved) {
        taken.set(key, { ...p, id: out.item.id });
        message = "Taken. Undo from History.";
      } else message = out?.message || "The change was not saved.";
    } catch {
      if (mine === session && owner()) message = "The change could not be confirmed. Check again.";
    } finally {
      busy = false;
      if (!panel.hidden) draw();
    }
  }

  function stillTaken(key) {
    const p = taken.get(key);
    if (!p) return false;
    const stop = store.state.stops.find(s => s.id === p.id);
    return p.action === "deleteStop" ? !!stop?.deleted : stop && !stop.deleted && Object.entries(p.patch).every(([k, v]) => stop[k] === v);
  }

  function leave(key) {
    left.add(key);
    try { storage.setItem(pref, JSON.stringify([...left].slice(-800))); }
    catch { message = "Left for this visit. This phone could not keep the choice."; }
    draw();
  }

  function row(date, diff, key) {
    const r = el("div", "sl-q");
    const [label, planner, app] = values(diff);
    const heading = el("div", "sl-qt");
    heading.append(el("b", "", label));
    const grid = el("div", "sl-grid");
    grid.append(cell("Planner", planner), cell("App", app));
    r.append(heading, grid);
    const p = proposal(date, diff, store.state);
    if (stillTaken(key)) r.append(el("p", "sl-key", "Taken"));
    else {
      if (p.action) r.append(button("Take it", () => take(date, diff, key, p), busy));
      else r.append(el("p", "sl-key", p.reason));
      if (left.has(key)) r.append(el("p", "sl-key", "Left on this phone"));
      else r.append(button("Leave it", () => leave(key), busy));
    }
    return r;
  }

  function draw() {
    if (panel.hidden) return;
    const nodes = [];
    if (message) {
      const status = el("p", "sl-key", message);
      status.setAttribute("role", "status");
      nodes.push(status);
    }
    if (report) {
      const toggleLeft = button("Show the ones left", () => { showLeft = !showLeft; draw(); }, busy);
      toggleLeft.setAttribute("role", "switch");
      toggleLeft.setAttribute("aria-checked", String(showLeft));
      toggleLeft.append(el("small", "", showLeft ? "On" : "Off"));
      nodes.push(toggleLeft);
      const seen = new Set();
      let count = 0;
      for (const day of report.days) {
        const rows = [];
        for (const diff of day.diffs) {
          const key = diffKey(day.date, diff);
          if (seen.has(key) || (!showLeft && left.has(key))) continue;
          seen.add(key);
          rows.push(row(day.date, diff, key));
        }
        const more = moreLine(day.more);
        if (!rows.length && !more) continue;
        const h = dayHead(day.date, store.state.days);
        const heading = el("h3", "sl-hd");
        heading.append(el("b", "", h.en), el("span", "", day.eve ? "前夜 · " + h.jp : h.jp));
        nodes.push(heading, ...rows);
        if (more) nodes.push(el("p", "sl-key", more));
        count += rows.length + (more ? 1 : 0);
      }
      if (!count) nodes.push(el("p", "sl-key", "No differences to show."));
      if (report.leftOut.length) nodes.push(el("p", "sl-key", "Left out of the check: " + report.leftOut.join(", ")));
    }
    if (report || message !== "Checking the planner…") nodes.push(button("Check again", () => load(true), busy));
    panel.replaceChildren(...nodes);
  }

  entry.addEventListener("click", () => {
    if (!panel.hidden) return close();
    if (!owner()) return;
    toggle(true);
    try {
      const saved = JSON.parse(storage.getItem(pref));
      left = new Set(Array.isArray(saved) ? saved.filter(k => typeof k === "string").slice(-800) : []);
    } catch { left = new Set(); }
    load(false);
  });

  let lastStops = "";
  return { close, update() {
    entry.hidden = !owner();
    if (entry.hidden && !panel.hidden) close();
    if (panel.hidden || !report) return;
    const sig = JSON.stringify(store.state.stops.map(s => [s.id, s.date, s.time, s.title, s.deleted, s.pending, s.failed]));
    if (sig !== lastStops) { lastStops = sig; draw(); }
  } };
}
