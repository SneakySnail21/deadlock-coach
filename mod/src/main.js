// The menu entry, in the game's own style. The Esc menu has its list at once, the main menu fills it a little later.
function addEntry(tries) {
  const menu = root.FindChildTraverse("SubOptions") || root.FindChildTraverse("Menu");
  if (!menu) { if (tries > 0) $.Schedule(1, () => addEntry(tries - 1)); return; }
  const old = root.FindChildTraverse("CoachEntry"); if (old) old.DeleteAsync(0);
  entry = $.CreatePanel("Button", menu, "CoachEntry"); entry.AddClass("nav_menu_item"); entry.AddClass("minor");
  el("Label", entry, "menuButtonLabel", t(news ? "entry_new" : "entry"));
  if (menu.GetChildCount() > 1) menu.MoveChildAfter(entry, menu.GetChild(0));
  entry.SetPanelEvent("onactivate", () => openWindow("review"));
  say("entry added to " + ctx.paneltype);
}
addEntry(20);
begin();
follow(playing());
if (typeof TEST !== "undefined") TEST();
