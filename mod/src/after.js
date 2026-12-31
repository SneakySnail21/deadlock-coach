// After a match: ask the page now and then until its review is ready, then tell the player once.
const WAITS = [6, 60, 150, 300, 600, 1200, 1800, 3000, 4500]; // seconds after coming back; data usually takes minutes, sometimes an hour
let entry = null, news = null, round = 0;

const has = (c) => { for (let q = ctx; q; q = q.GetParent()) if (q.BHasClass(c)) return true; return !!(root.FindChildTraverse("Hud") && root.FindChildTraverse("Hud").BHasClass(c)); };
function playing() { return has("connectedToGame") && !has("connectedToHideout") && !has("GameStatePostGame"); }
function mark(on) { news = on ? news : null; if (entry && entry.IsValid()) entry.GetChild(0).text = t(on ? "entry_new" : "entry"); }

function toast(r) {
  const box = own("CoachToast"); box.AddClass("CoachToast"); box.hittest = false;
  el("Label", box, "tipTitle", t("ready_title"));
  el("Label", box, "", t(r.won ? "won" : "lost") + ", " + hero(r.hero) + (r.tips.length ? ". " + t("t_" + r.tips[0].id) : ""));
  if (inMenu) el("Label", box, "small quiet", t("ready_menu"));
  else button(box, "CoachGold", t("ready_open"), () => { box.DeleteAsync(0); openWindow("review", r); ask("seen", r.matchId, () => {}); mark(false); });
  $.Schedule(0.05, () => { if (box.IsValid()) box.AddClass("in"); });
  $.Schedule(20, () => { if (box.IsValid()) { box.RemoveClass("in"); box.DeleteAsync(0.5); } });
  $.Schedule(1, () => { if (box.IsValid()) say("toast on screen " + box.actuallayoutwidth + "x" + box.actuallayoutheight); });
}
function look(mine, i) {
  if (mine !== round || playing()) return;
  // While the hideout is still loading nobody would see the notice.
  if (inMenu && !has("connectedToHideout")) return $.Schedule(2, () => look(mine, i));
  ask("fresh", "", (r) => {
    if (mine !== round || playing()) return;
    if (r.ok && r.value.fresh) { news = r.value.review; say("new match " + news.matchId); mark(true); if (!host) toast(news); return; }
    if (i + 1 < WAITS.length) $.Schedule(WAITS[i + 1] - WAITS[i], () => look(mine, i + 1));
  });
}
function begin() { const mine = ++round; $.Schedule(WAITS[0], () => look(mine, 0)); }
function follow(was) {
  const now = playing();
  if (now !== was) { say(now ? "match started" : "match ended"); if (now) { round++; mark(false); close(); } else begin(); }
  $.Schedule(2, () => follow(now));
}
