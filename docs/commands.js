"use strict";
// What the mod can ask for. `call` runs the review engine, `store` is this browser's storage, `now` is the time in seconds.
globalThis.createCommands = function (call, store, now = () => Date.now() / 1000) {
  const FACTS = ["souls_per_min", "last_hits_per_min", "deaths", "accuracy", "damage_per_min"], LIST = 200, RECENT = 6 * 3600;
  const fail = (code, message) => Object.assign(new Error(message || code), { code });
  const slim = ({ players, items, timeline, deaths, sources, ...r }) => r;
  const list = async () => (await call("history")).matches;

  async function newest() {
    let problem = null;
    try { await call("sync"); } catch (e) { problem = e.code || "other"; }
    const matches = await list();
    if (!matches.length) throw fail(problem || "no_matches");
    // The newest match may not have its data yet; then the newest one that has it is shown.
    let review = null, waiting = 0;
    for (const m of matches.slice(0, 5)) {
      try { review = await call("open", { matchId: m.id }); break; } catch (e) {
        waiting++; problem = e.code || "other";
        if (e.code !== "network_error" && e.code !== "rate_limited") continue;
        const saved = matches.find((x) => x.saved); if (saved) review = await call("open", { matchId: saved.id });
        break;
      }
    }
    return { matches, review, waiting, problem };
  }
  const course = async () => { const c = await call("course"); return { ...c, done: c.done.map((d) => d.lesson) }; };

  const commands = {
    async latest() {
      const n = await newest();
      if (!n.review) throw fail(n.problem || "not_ready");
      return { review: slim(n.review), waiting: n.waiting, problem: n.problem, saved: (await list()).filter((m) => m.saved).length, total: n.matches.length };
    },
    async open(id) { return { review: slim(await call("open", { matchId: Number(id) })) }; },
    async history() {
      const matches = await list();
      const rows = matches.slice(0, LIST).map((m) => [m.id, m.start, m.duration, m.hero, m.won ? 1 : 0, m.k, m.d, m.a, m.souls, m.saved ? 1 : 0, m.saved && m.comparable ? FACTS.map((f) => Math.round((m.facts[f] || 0) * 1000) / 1000) : 0]);
      return { facts: FACTS, rows, total: matches.length, won: matches.filter((m) => m.won).length };
    },
    course,
    async start(lesson) { await call("start_lesson", { lesson }); return course(); },
    async stop() { await call("stop_lesson"); return course(); },
    // Has a match ended that the player hasn't been told about? The first question ever only remembers where things stand.
    async fresh() {
      const n = await newest(), top = n.matches[0], seen = Number(store.get("seen") || 0);
      if (!seen) { store.set("seen", String(top.start)); return { fresh: false }; }
      if (top.start <= seen || top.start + top.duration < now() - RECENT) return { fresh: false };
      if (!n.review || n.review.matchId !== top.id) return { fresh: false, waiting: true };
      return { fresh: true, review: slim(n.review) };
    },
    // The player has read this match's review. Only up to it: a newer match may still be waiting for its data.
    async seen(id) { const m = (await list()).find((x) => x.id === Number(id)); if (m) store.set("seen", String(Math.max(m.start, Number(store.get("seen") || 0)))); return {}; },
  };

  return async function run(account, command, argument) {
    if (!Object.hasOwn(commands, command)) throw fail("unknown_command");
    if ((await call("status")).account !== account) { await call("set_account", { account: String(account), confirm: true }); store.delete("seen"); }
    return commands[command](argument);
  };
};
