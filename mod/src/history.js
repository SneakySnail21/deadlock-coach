let metric = 0;
function showHistory() { load("history", "", drawHistory, showHistory); }

function drawHistory(h) {
  const page = fresh(), head = el("Panel", page, "CoachHead");
  el("Label", head, "title", t("tab_history"));
  el("Label", head, "fact quiet", h.total ? t("total_line", { n: num(h.total), w: Math.round((100 * h.won) / h.total) }) : t("empty_title"));

  const top = el("Panel", page, "CoachChart"), picks = el("Panel", top, "CoachPicks"), plot = el("Panel", top, "CoachPlot"), chips = [];
  const saved = h.rows.filter((r) => r[10]).slice(0, 24).reverse();
  function chart(i) {
    metric = i; chips.forEach((c, k) => c.SetHasClass("on", k === i)); plot.RemoveAndDeleteChildren();
    if (saved.length < 3) return el("Label", plot, "quiet", t("chart_need"));
    const id = h.facts[i], vals = saved.map((r) => r[10][i]), max = Math.max.apply(null, vals) || 1;
    const usual = t("chart_line", { m: t("m_" + id), v: value(id, vals.reduce((a, b) => a + b, 0) / vals.length) }), line = el("Label", plot, "small quiet", usual);
    const bars = el("Panel", plot, "CoachBars");
    saved.forEach((r, k) => {
      const slot = el("Button", bars, "CoachSlot"); slot.style.width = Math.floor(100 / Math.max(12, saved.length)) + "%";
      const bar = el("Panel", slot, "CoachColumn" + (r[4] ? " won" : "")); bar.style.height = Math.max(3, Math.round((100 * vals[k]) / max)) + "%";
      const text = hero(r[3]) + ", " + day(r[1]) + ". " + t("m_" + id) + ": " + value(id, vals[k]);
      slot.SetPanelEvent("onmouseover", () => { line.text = text; }); slot.SetPanelEvent("onmouseout", () => { if (line.text === text) line.text = usual; });
      slot.SetPanelEvent("onactivate", () => showMatch(r[0]));
    });
  }
  h.facts.forEach((f, i) => chips.push(button(picks, "CoachChip", t("m_" + f), () => chart(i))));
  chart(Math.min(metric, h.facts.length - 1));

  const names = el("Panel", page, "CoachNames"); [["c1", "col_hero"], ["c2", "col_result"], ["c3", "col_kda"], ["c4", "souls"], ["c5", "col_time"], ["c6", "col_date"]].forEach((x) => el("Label", names, x[0] + " small quiet", t(x[1])));
  const rows = el("Panel", page, "CoachList");
  h.rows.forEach((r) => {
    const row = el("Button", rows, "CoachMatch"); row.SetPanelEvent("onactivate", () => showMatch(r[0]));
    el("Panel", row, "CoachBar" + (r[4] ? " won" : ""));
    el("Label", row, "c1", hero(r[3])); el("Label", row, "c2 quiet", t(r[4] ? "won" : "lost")); el("Label", row, "c3", r[5] + "/" + r[6] + "/" + r[7]);
    el("Label", row, "c4", num(r[8])); el("Label", row, "c5 quiet", clock(r[2])); el("Label", row, "c6 quiet", day(r[1])); el("Label", row, "c7", t(r[9] ? "open_short" : "review_short"));
  });
  if (h.rows.length < h.total) el("Label", rows, "small quiet", t("shown_line", { n: h.rows.length }));
  drawn("history of " + h.rows.length);
}
