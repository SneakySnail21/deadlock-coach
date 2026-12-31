// Questions to the helper page. It answers through its title, in numbered pieces: DC|request|piece|pieces|text
const PAGE = "https://sneakysnail21.github.io/deadlock-coach/?v=2";
let probe = null, web = null, job = null, count = 0;
const waiting = [];

// The game fills in the signed-in player's account by itself.
function account() {
  try {
    if (!probe || !probe.IsValid()) { probe = $.CreatePanel("CitadelAvatarImage", ctx, "", { accountid: "local" }); probe.style.visibility = "collapse"; probe.style.ignoreParentFlow = "true"; }
    let v = String(probe.accountid || probe.steamid || "").replace(/\D/g, "");
    if (v.length === 17) v = (BigInt(v) - BigInt("76561197960265728")).toString();
    return v.length >= 3 && v.length <= 10 && Number(v) > 0 ? v : "";
  } catch (e) { say("account: " + e); return ""; }
}
function onTitle(title) {
  const m = title.match(/^DC\|(\w+)\|(\d+)\|(\d+)\|([\s\S]*)$/);
  if (!m || !job || m[1] !== job.id || job.parts[m[2]] != null) return;
  job.parts[m[2]] = m[4];
  if (++job.got < Number(m[3])) return;
  let text = ""; for (let i = 0; i < job.got; i++) text += job.parts[i];
  let r; try { r = JSON.parse(text); } catch (e) { r = { ok: false, code: "bad_response" }; }
  finish(r);
}
function finish(r) {
  const j = job; job = null;
  if (j) { say(j.command + " answered in " + (Date.now() - j.at) + " ms, ok=" + r.ok + (r.ok ? "" : " " + r.code)); j.done(r); }
  if (!job && waiting.length) { const n = waiting.shift(); send(n[0], n[1], n[2], 0); }
}
// One question at a time; the rest wait their turn.
function ask(command, argument, done) { if (job) waiting.push([command, argument, done]); else send(command, argument, done, 0); }
function send(command, argument, done, tries) {
  const mine = job = { id: "r" + Date.now().toString(36) + ++count, command: command, parts: {}, got: 0, at: Date.now(), done: done };
  if (typeof MOCK !== "undefined") { $.Schedule(0.3, () => { if (job === mine) finish(MOCK[command + (argument ? "." + argument : "")] || { ok: false, code: "not_ready" }); }); return; }
  const acc = account();
  if (!acc) { if (tries < 20) $.Schedule(0.5, () => { if (job === mine) { job = null; send(command, argument, done, tries + 1); } }); else finish({ ok: false, code: "no_account" }); return; }
  if (!web || !web.IsValid()) {
    web = $.CreatePanel("CitadelHTMLPanel", root, ""); web.hittest = false; web.style.width = "2px"; web.style.height = "2px"; web.style.opacity = "0.01"; web.style.ignoreParentFlow = "true";
    $.RegisterEventHandler("HTMLTitle", web, (a, b) => onTitle(String(typeof b === "string" ? b : a)));
  }
  web.SetURL(PAGE + "#" + mine.id + "." + acc + "." + command + "." + (argument || ""));
  $.Schedule(45, () => { if (job === mine) finish({ ok: false, code: "network_error" }); });
}
