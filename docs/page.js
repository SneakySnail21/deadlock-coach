"use strict";
// Talks to the mod: it opens this page as  #<request>.<account>.<command>.<match>  and reads the answer from the page title,
// sent in numbered pieces "DC|<request>|<piece>|<pieces>|<text>" because a title is short.
(() => {
  const PIECE = 1200, GAP = 60;
  const store = {
    get: (k) => localStorage.getItem("coach:" + k), set: (k, v) => localStorage.setItem("coach:" + k, v), delete: (k) => localStorage.removeItem("coach:" + k),
    keys: () => Object.keys(localStorage).filter((k) => k.startsWith("coach:")).map((k) => k.slice(6)),
  };
  async function fetchText(url) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20000);
    try { const r = await fetch(url, { signal: stop.signal, credentials: "omit", referrerPolicy: "no-referrer" }); return { status: r.status, body: await r.text() }; }
    catch (e) { return { error: e.name === "AbortError" ? "timeout" : String(e.message || e) }; } finally { clearTimeout(timer); }
  }
  const engine = fetch("coach.wasm").then((r) => { if (!r.ok) throw new Error("coach.wasm " + r.status); return r.arrayBuffer(); }).then((b) => createCoach(b, store, fetchText));

  async function run(account, command, match) {
    const call = await engine;
    if ((await call("status")).account !== account) await call("set_account", { account: String(account), confirm: true });
    if (command === "latest") {
      let offline = null;
      try { await call("sync"); } catch (e) { offline = e.code || "other"; }
      const list = (await call("history")).matches;
      if (!list.length) throw Object.assign(new Error("no matches"), { code: offline || "no_matches" });
      // The newest match may not have its data yet; then the newest one that has is shown.
      let review = null, waiting = 0;
      for (const m of list.slice(0, 5)) { try { review = await call("open", { matchId: m.id }); break; } catch (e) { waiting++; offline = e.code || "other"; if (e.code === "network_error" || e.code === "rate_limited") { const saved = list.find((x) => x.saved); if (saved) review = await call("open", { matchId: saved.id }); break; } } }
      if (!review) throw Object.assign(new Error("no data"), { code: offline || "not_ready" });
      return { review: slim(review), waiting, problem: offline, saved: (await call("history")).matches.filter((m) => m.saved).length, total: list.length };
    }
    if (command === "open") return { review: slim(await call("open", { matchId: match })) };
    throw Object.assign(new Error("unknown command"), { code: "unknown_command" });
  }
  const slim = ({ players, items, timeline, deaths, ...r }) => r;

  let turn = 0;
  async function answer() {
    const m = location.hash.match(/^#(\w+)\.(\d+)\.(\w+)\.(\d*)$/);
    if (!m) return;
    const mine = ++turn; let text;
    try { text = JSON.stringify({ ok: true, value: await run(Number(m[2]), m[3], Number(m[4] || 0)) }); } catch (e) { text = JSON.stringify({ ok: false, code: e.code || "other", message: String(e.message || e).slice(0, 200) }); }
    // Escaped to plain characters, so a piece never cuts one in half.
    text = text.replace(/[^\x20-\x7e]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
    const pieces = Math.ceil(text.length / PIECE);
    for (let round = 0; round < 4; round++) for (let i = 0; i < pieces; i++) {
      if (mine !== turn) return;
      document.title = ["DC", m[1], i, pieces, text.slice(i * PIECE, (i + 1) * PIECE)].join("|");
      await new Promise((r) => setTimeout(r, GAP));
    }
    catchUp();
  }
  // After the answer is out, quietly save a few earlier matches, so the history fills up by itself.
  async function catchUp() {
    if (catchUp.busy) return;
    catchUp.busy = true;
    try { const call = await engine; for (let i = 0; i < 30; i++) { if (!(await call("status")).queue.some((q) => q.wait <= 0)) break; await call("tick", null); await new Promise((r) => setTimeout(r, 1500)); } } catch { /* next time */ }
    catchUp.busy = false;
  }
  addEventListener("hashchange", answer);
  answer();
})();
