// Shared helpers. All files of the mod are joined into one function, so they see each other's names.
const say = (s) => $.Msg("[coach] " + s + "\n");
const L = $.Language() === "russian" || $.Language() === "ukrainian" ? 0 : 1;
const t = (k, p) => (TEXT[k] ? TEXT[k][L] : k).replace(/\{(\w+)\}/g, (_, x) => (p && p[x] != null ? p[x] : ""));
const hero = (id) => (NAMES.heroes[id] ? NAMES.heroes[id][L] : "#" + id);
const num = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, L ? "," : "\u00a0");
const dot = (v, digits) => String(Math.round(v * Math.pow(10, digits)) / Math.pow(10, digits)).replace(".", L ? "." : ",");
const clock = (s) => Math.floor(s / 60) + ":" + ("0" + Math.floor(s % 60)).slice(-2);
const two = (n) => ("0" + n).slice(-2);
const day = (s) => { const d = new Date(s * 1000); return L ? two(d.getMonth() + 1) + "/" + two(d.getDate()) + " " + two(d.getHours()) + ":" + two(d.getMinutes()) : two(d.getDate()) + "." + two(d.getMonth() + 1) + " " + two(d.getHours()) + ":" + two(d.getMinutes()); };
// The same rules for every number the player sees.
function value(id, v) {
  if (id === "accuracy" || id === "crit_rate") return Math.round(v * 100) + "%";
  if (id === "shopping_gap") return clock(v) + " " + t("min");
  if (id === "last_hits_per_min") return dot(v, 1);
  return num(v);
}
const goalText = (g) => t(g.higher ? "at_least" : "at_most", { m: t("m_" + g.fact), v: value(g.fact, g.target) });
const problemText = (code) => (code === "no_matches" ? t("empty_title") + ". " + t("empty_text") : TEXT["e_" + code] ? t("e_" + code) : t("e_other", { m: code }));

function el(type, parent, cls, text) {
  const p = $.CreatePanel(type, parent, "");
  (cls || "").split(" ").forEach((c) => { if (c) p.AddClass(c); });
  if (text != null) p.text = text;
  return p;
}
function button(parent, cls, text, press) { const b = el("Button", parent, cls); el("Label", b, "", text); b.SetPanelEvent("onactivate", press); return b; }

const ctx = $.GetContextPanel();
let root = ctx; while (root.GetParent()) root = root.GetParent();
const inMenu = ctx.paneltype === "CitadelHudEscapeMenu"; // otherwise this copy of the script serves the main menu
// A panel of our own at the top of this window. Its layout brings our styles, which would not reach it otherwise.
function own(name) {
  const old = root.FindChildTraverse(name); if (old) old.DeleteAsync(0);
  const p = $.CreatePanel("Panel", root, name);
  if (!p.BLoadLayout("s2r://panorama/layout/deadlock_coach.vxml_c", false, false)) say("layout did not load");
  return p;
}
