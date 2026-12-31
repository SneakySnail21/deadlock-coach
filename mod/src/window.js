// The window with its three tabs.
let host = null, body = null, tab = "review", turn = 0;

function close() { turn++; if (host) { host.DeleteAsync(0); host = null; body = null; } }
// The Esc menu can go away without asking us; the window must not be waiting when it comes back.
function shown(p) { for (let q = p; q; q = q.GetParent()) { if (!q.visible) return false; try { if (q.BIsTransparent && q.BIsTransparent()) return false; } catch (e) {} } return true; }
function guard(mine) { if (host !== mine) return; if (inMenu && !shown(ctx)) { say("menu closed, window closed"); return close(); } $.Schedule(0.25, () => guard(mine)); }

function openWindow(first, preset) {
  close();
  host = own("CoachWindow"); host.AddClass("CoachShade"); host.hittest = true;
  host.SetPanelEvent("onactivate", close);
  // With the keyboard focus here, Esc closes the window first and the menu stays.
  host.SetPanelEvent("oncancel", () => { say("closed by Esc"); close(); });
  try { host.SetAcceptsFocus(true); host.SetFocus(); } catch (e) { say("focus: " + e); }
  guard(host);
  const box = el("Panel", host, "CoachBox"); box.SetPanelEvent("onactivate", () => {});
  const top = el("Panel", box, "CoachTop"), tabs = {};
  [["review", "tab_review"], ["history", "tab_matches"], ["course", "tab_course"]].forEach((x) => { tabs[x[0]] = button(top, "CoachTab", t(x[1]), () => go(x[0])); });
  el("Panel", top, "CoachTopGap"); button(top, "CoachClose", t("close"), close);
  body = el("Panel", box, "CoachBody");
  function go(name, ready) {
    tab = name; for (const k in tabs) tabs[k].SetHasClass("on", k === name);
    fresh(); ({ review: showReview, history: showHistory, course: showCourse })[name](ready);
  }
  openWindow.go = go;
  go(first || "review", preset);
}
const go = (name, ready) => { if (host) openWindow.go(name, ready); };
function fresh() { turn++; body.RemoveAndDeleteChildren(); return body; }

function message(text, again) {
  const note = el("Panel", fresh(), "CoachNote"); el("Label", note, "", text);
  if (again) button(note, "CoachGold", t("retry"), again);
}
// Asks the page and draws the answer, unless the player has moved on meanwhile.
function load(command, argument, draw, again) {
  message(t("loading")); const mine = turn;
  ask(command, argument, (r) => {
    if (!host || turn !== mine) return;
    if (!r.ok) return message(problemText(r.code), again);
    draw(r.value);
  });
}
function drawn(what) { const b = body; $.Schedule(1, () => { if (body === b && b && b.IsValid()) say(what + " on screen " + b.actuallayoutwidth + "x" + b.actuallayoutheight + " DONE"); }); }
