let picked = null;
function showCourse() { load("course", "", drawCourse, showCourse); }

function drawCourse(c) {
  const page = fresh(), a = c.active, card = el("Panel", page, "CoachActive" + (a ? "" : " empty"));
  if (a) {
    const words = el("Panel", card, "CoachActiveText");
    el("Label", words, "small quiet", t("goal_title")); el("Label", words, "title", goalText(a)); el("Label", words, "small", t("goal_left", { a: a.met, b: c.needed }));
    button(card, "CoachPlain toRight", t("goal_drop"), () => load("stop", "", drawCourse, showCourse));
  } else el("Label", card, "", t("goal_none"));

  const cols = el("Panel", page, "CoachCols"), list = el("Panel", cols, "CoachLessons"), side = el("Panel", cols, "CoachLesson"), items = {};
  function pick(id) {
    picked = id; for (const k in items) items[k].SetHasClass("on", k === id); side.RemoveAndDeleteChildren();
    const l = c.lessons.filter((x) => x.id === id)[0], x = LESSON[id];
    el("Label", side, "head", x.t[L]); el("Label", side, "", x.why[L]);
    el("Label", side, "sub", t("how")); x.how.forEach((s) => { const p = el("Panel", side, "CoachStep"); el("Panel", p, "CoachPoint"); el("Label", p, "", s[L]); });
    el("Label", side, "sub", goalText(l)); if (l.now != null) el("Label", side, "small quiet", t("now", { v: value(l.fact, l.now) }));
    if (a && a.lesson === id) el("Label", side, "small quiet", t("goal_active")); else button(side, "CoachGold", t("goal_set"), () => load("start", id, drawCourse, showCourse));
  }
  c.lessons.forEach((l) => {
    const b = items[l.id] = button(list, "CoachItem", LESSON[l.id].t[L], () => pick(l.id));
    const note = c.done.indexOf(l.id) >= 0 ? t("done_mark") : !a && l.id === c.suggested ? t("advised") : ""; if (note) el("Label", b, "small quiet toRight", note);
  });
  const known = (id) => c.lessons.some((l) => l.id === id);
  pick(known(picked) ? picked : a ? a.lesson : c.suggested);
  drawn("course");
}
