/* Copyright (c) 2026 moissmart1. All rights reserved. No licence is granted: do not copy, adapt or reuse this code or design, and do not use it to train or prompt an AI system to reproduce it. See LICENSE. */
// Stand-ins for the phone's side of the optional section's locked files (js/wrappedkeep.js), for the unit tests.
//
// standCaches() -> a CacheStorage in memory: names (Map name -> Map url -> Buffer), putFails (null, or what put
//   throws), dead (true: it never answers), putStuck (true: only put never does).
// standHost({ files, base, origin }) -> { fetch, asked: [url], answer }: gives the files by name. answer: null, or
//   (name, times it was asked for) -> undefined to answer as usual, a status, "network", a Buffer to give instead, or a Response.
export function standCaches() {
  const names = new Map();
  const me = { names, putFails: null, dead: false, putStuck: false, puts: 0 };
  const urlOf = (x) => (typeof x === "string" ? x : x.url);
  const ok = async (x) => (me.dead ? new Promise(() => {}) : x());
  const open = (map) => ({
    match: (x) => ok(() => (map.has(urlOf(x)) ? new Response(map.get(urlOf(x))) : undefined)),
    put: async (x, res) => {
      me.puts++;
      const body = Buffer.from(await res.arrayBuffer());
      if (me.putStuck) await new Promise(() => {});
      if (me.putFails) throw me.putFails;
      map.set(urlOf(x), body);
    },
    delete: (x) => ok(() => map.delete(urlOf(x))),
    keys: () => ok(() => [...map.keys()].map((url) => ({ url }))),
  });
  return Object.assign(me, {
    keys: () => ok(() => [...names.keys()]),
    delete: (name) => ok(() => names.delete(name)),
    open: (name) => ok(() => {
      if (!names.has(name)) names.set(name, new Map());
      return open(names.get(name));
    }),
  });
}

export function standHost({ files, base, origin = "https://app.test" }) {
  const times = new Map();
  const me = { files, base, origin, asked: [], options: [], answer: null };
  me.fetch = async (url, options) => {
    me.asked.push(url);
    me.options.push(options);
    const name = url.startsWith(origin + base) ? url.slice((origin + base).length) : "";
    times.set(name, (times.get(name) || 0) + 1);
    const said = me.answer ? await me.answer(name, times.get(name)) : undefined;
    if (said === "network") throw new TypeError("Failed to fetch");
    if (typeof said === "number") return new Response("", { status: said });
    if (said instanceof Response) return said;
    const body = said || me.files.get(name);
    return body ? new Response(body) : new Response("", { status: 404 });
  };
  return me;
}
