// Runs the page's commands in Node on the fixture matches. Usage: node tests/page.mjs   (needs engine/fixtures, see engine/fixtures.mjs)
import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict";
const root = path.resolve(import.meta.dirname, "..");
for (const f of ["host.js", "commands.js"]) (0, eval)(fs.readFileSync(path.join(root, "docs", f), "utf8"));
const fx = path.join(root, "engine/fixtures"), ids = fs.readdirSync(fx).filter((f) => f.startsWith("m-")).map((f) => f.slice(2, -5));
const info = Object.fromEntries(ids.map((i) => [i, JSON.parse(fs.readFileSync(`${fx}/m-${i}.json`)).match_info]));
ids.sort((a, b) => info[a].start_time - info[b].start_time);

function world(known) {
  const w = { map: new Map(), online: true, known: [...known], ready: new Set(known), clock: 0, requests: 0 };
  const store = { get: (k) => w.map.get(k) ?? null, set: (k, v) => w.map.set(k, v), delete: (k) => w.map.delete(k), keys: () => [...w.map.keys()] };
  const fetchText = async (url) => {
    w.requests++;
    if (!w.online) return { error: "offline" };
    if (url.includes("player-stats")) return { status: 200, body: fs.readFileSync(`${fx}/metrics.json`, "utf8") };
    const id = url.match(/matches\/(\d+)\//)?.[1];
    if (id) return w.ready.has(id) ? { status: 200, body: JSON.stringify({ match_info: info[id] }) } : { status: 404, body: "{}" };
    return { status: 200, body: JSON.stringify(w.known.map((i) => { const m = info[i], p = m.players.find((x) => x.account_id === 1001); return { match_id: m.match_id, start_time: m.start_time, match_duration_s: m.duration_s, hero_id: p.hero_id, player_team: p.team, match_result: m.winning_team, player_kills: p.kills, player_deaths: p.deaths, player_assists: p.assists, net_worth: p.net_worth, game_mode: 1 }; })) };
  };
  const call = createCoach(fs.readFileSync(path.join(root, "docs/coach.wasm")), store, fetchText);
  w.run = (command, argument = "") => createCommands(call, store, () => w.clock)(1001, command, String(argument));
  w.finish = (id) => { w.known.push(id); w.clock = info[id].start_time + info[id].duration_s + 60; };
  return w;
}
const tests = {
  async "latest review comes without heavy parts"() {
    const w = world(ids), r = await w.run("latest");
    assert.equal(r.review.matchId, Number(ids.at(-1))); assert.equal(r.total, 6);
    for (const k of ["players", "items", "timeline", "deaths"]) assert.ok(!(k in r.review), k);
  },
  async "history is newest first and says what is saved"() {
    const w = world(ids); await w.run("latest"); const h = await w.run("history");
    assert.equal(h.rows.length, 6); assert.ok(h.rows.every((r, i) => !i || h.rows[i - 1][1] >= r[1]));
    assert.equal(h.rows.filter((r) => r[9]).length, 1); assert.equal(h.rows[0][10].length, h.facts.length);
  },
  async "opening an old match saves it"() { const w = world(ids); await w.run("latest"); await w.run("open", ids[0]); assert.equal((await w.run("history")).rows.filter((r) => r[9]).length, 2); },
  async "a lesson starts, is checked by the next match and can be dropped"() {
    const w = world(ids.slice(0, 5)); await w.run("latest");
    const c = await w.run("start", "deaths"); assert.equal(c.active.lesson, "deaths"); assert.equal(c.lessons.length, 9);
    w.finish(ids[5]); w.ready.add(ids[5]); const r = await w.run("latest"); assert.equal(r.review.goal.lesson, "deaths");
    assert.equal((await w.run("course")).active.checks.length, 1); assert.equal((await w.run("stop")).active, null);
  },
  async "a finished match is announced once, and only when its data is ready"() {
    const w = world(ids.slice(0, 5)); w.clock = info[ids[4]].start_time + 9000;
    assert.equal((await w.run("fresh")).fresh, false, "old matches are not news");
    w.finish(ids[5]); const early = await w.run("fresh"); assert.deepEqual([early.fresh, early.waiting], [false, true]);
    w.ready.add(ids[5]); const now = await w.run("fresh"); assert.equal(now.fresh, true); assert.equal(now.review.matchId, Number(ids[5]));
    await w.run("seen", ids[5]); assert.equal((await w.run("fresh")).fresh, false);
  },
  async "opening an older review does not hide the news about a match still without data"() {
    const w = world(ids.slice(0, 5)); await w.run("fresh"); w.finish(ids[5]);
    const shown = await w.run("latest"); assert.equal(shown.review.matchId, Number(ids[4])); await w.run("seen", shown.review.matchId);
    w.ready.add(ids[5]); const now = await w.run("fresh"); assert.equal(now.fresh, true); assert.equal(now.review.matchId, Number(ids[5]));
    await w.run("seen", now.review.matchId); assert.equal((await w.run("fresh")).fresh, false);
    await w.run("seen", ids[0]); assert.equal((await w.run("fresh")).fresh, false, "an old match does not turn the clock back");
  },
  async "a match from yesterday is not announced"() { const w = world(ids.slice(0, 5)); await w.run("fresh"); w.finish(ids[5]); w.ready.add(ids[5]); w.clock += 86400; assert.equal((await w.run("fresh")).fresh, false); },
  async "without a connection saved matches still open"() { const w = world(ids); await w.run("latest"); w.online = false; const r = await w.run("latest"); assert.equal(r.review.matchId, Number(ids.at(-1))); assert.equal(r.problem, "network_error"); },
  async "a first start without a connection says so"() { const w = world(ids); w.online = false; await assert.rejects(w.run("latest"), { code: "network_error" }); },
  async "unknown questions are refused"() { const w = world(ids); await assert.rejects(w.run("constructor"), { code: "unknown_command" }); },
};
let failed = 0;
for (const [name, test] of Object.entries(tests)) try { await test(); console.log("ok  ", name); } catch (e) { failed++; console.log("FAIL", name, "\n    ", e.message.split("\n").slice(0, 4).join(" ")); }
console.log(failed ? `${failed} FAILED` : "ALL PASSED"); process.exit(failed ? 1 : 0);
