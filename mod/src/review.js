function showReview(ready) {
  if (ready) return drawReview(ready, null);
  load("latest", "", (v) => { drawReview(v.review, v); ask("seen", v.review.matchId, () => {}); if (!news || news.matchId === v.review.matchId) mark(false); }, () => showReview());
}
const showMatch = (id) => load("open", id, (v) => drawReview(v.review, null), () => showMatch(id));

function drawReview(r, latest) {
  const page = fresh(), head = el("Panel", page, "CoachHead");
  el("Panel", head, "CoachBar" + (r.won ? " won" : ""));
  el("Label", head, "title", t(r.won ? "won" : "lost") + ", " + hero(r.hero));
  el("Label", head, "fact", r.k + "/" + r.d + "/" + r.a);
  el("Label", head, "fact", t("souls") + ": " + num(r.souls));
  el("Label", head, "fact quiet", Math.round(r.duration / 60) + " " + t("min") + ", " + day(r.start));
  if (r.goal) el("Label", page, "CoachGoal" + (r.goal.met ? " met" : ""), t(r.goal.met ? "goal_met" : "goal_missed", { what: goalText(r.goal), value: value(r.goal.fact, r.goal.value) }));

  const cols = el("Panel", page, "CoachCols"), left = el("Panel", cols, "CoachLeft"), right = el("Panel", cols, "CoachRight");
  if (r.comparable) {
    el("Label", left, "head", t("fix_title"));
    if (!r.tips.length) el("Label", left, "", t("fix_none"));
    r.tips.forEach((tip) => {
      const p = {}; for (const k in tip.params) p[k] = k === "from" ? clock(tip.params[k]) : typeof tip.params[k] === "number" ? (tip.params[k] % 1 ? dot(tip.params[k], 1) : num(tip.params[k])) : tip.params[k];
      const b = el("Panel", left, "CoachTip"); el("Label", b, "tipTitle", t("t_" + tip.id)); el("Label", b, "", t("t_" + tip.id + "_t", p));
      button(b, "CoachLink", t("to_lesson"), () => { picked = tip.lesson; go("course"); });
    });
    if (r.strengths.length) el("Label", left, "quiet", t("strong", { list: r.strengths.map((s) => t("m_" + s).toLowerCase()).join(", ") }));
  } else el("Label", left, "quiet", t("brawl"));

  el("Label", right, "head", r.comparable ? t("compare_title", { hero: hero(r.hero) }) : hero(r.hero));
  if (r.comparable && !r.benchmarked) el("Label", right, "small quiet", t("no_bench"));
  r.metrics.slice(0, 8).forEach((m) => {
    const row = el("Panel", right, "CoachRow"), line = el("Panel", row, "CoachLine");
    el("Label", line, "small", t("m_" + m.id) + ": " + value(m.id, m.value));
    if (m.good == null) return;
    el("Label", line, "small quiet toRight", t("better", { n: Math.round(m.good) }));
    const track = el("Panel", row, "CoachTrack"); el("Panel", track, "CoachUsual");
    el("Panel", track, "CoachDot").style.marginLeft = Math.min(97, Math.max(0, m.good - 1.5)) + "%";
  });
  if (r.benchmarked) el("Label", right, "small quiet", t("band"));
  const foot = el("Panel", page, "CoachFoot");
  if (latest) { el("Label", foot, "small quiet", (latest.problem ? problemText(latest.problem) + " " : "") + t("saved_count", { n: latest.saved })); button(foot, "CoachGold", t("refresh"), () => showReview()); }
  else { el("Label", foot, "", ""); button(foot, "CoachGold", t("to_history"), () => go("history")); }
  drawn("review " + r.matchId);
}
