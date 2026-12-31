(function () {
  "use strict";
  const say = (s) => $.Msg("[coach] " + s + "\n");
  const L = $.Language() === "russian" || $.Language() === "ukrainian" ? 0 : 1;
  const t = (k, p) => (TEXT[k] ? TEXT[k][L] : k).replace(/\{(\w+)\}/g, (_, x) => (p && p[x] != null ? p[x] : ""));
  const num = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, L ? "," : "\u00a0");
  const clock = (s) => Math.floor(s / 60) + ":" + ("0" + Math.floor(s % 60)).slice(-2);
  const short = (v) => (typeof v !== "number" ? v : v % 1 ? String(Math.round(v * 10) / 10).replace(".", L ? "." : ",") : num(v));
  const value = (id, v) => (id === "accuracy" || id === "crit_rate" ? Math.round(v * 100) + "%" : num(v));
  const el = (type, parent, cls, text) => { const p = $.CreatePanel(type, parent, ""); (cls || "").split(" ").filter(Boolean).forEach((c) => p.AddClass(c)); if (text != null) p.text = text; return p; };
  const ctx = $.GetContextPanel();
  let root = ctx; while (root.GetParent()) root = root.GetParent();
  let shade = null;

  function close() { if (shade) { shade.DeleteAsync(0); shade = null; } }

  // If the menu goes away some other way, the review must not be waiting when it comes back.
  function shown(p) { for (let q = p; q; q = q.GetParent()) { if (!q.visible) return false; try { if (q.BIsTransparent && q.BIsTransparent()) return false; } catch (e) {} } return true; }
  function guard(mine) { if (shade !== mine) return; if (!shown(ctx)) { say("menu closed, review closed"); return close(); } $.Schedule(0.25, () => guard(mine)); }

  // The shell of the window; every state (loading, problem, review) fills it anew.
  function open() {
    close();
    shade = $.CreatePanel("Panel", ctx, "CoachShade") /* styles only reach panels inside this layout */;
    shade.SetPanelEvent("onactivate", close);
    // With the keyboard focus here, Esc closes the review first and the menu stays.
    shade.SetPanelEvent("oncancel", () => { say("closed by Esc"); close(); });
    try { shade.SetAcceptsFocus(true); shade.SetFocus(); } catch (e) { say("focus: " + e); }
    guard(shade);
    const box = $.CreatePanel("Panel", shade, "CoachPanel"); box.SetPanelEvent("onactivate", () => {});
    return box;
  }
  function closeButton(head) { const x = el("Button", head, "CoachClose"); el("Label", x, "", L ? "Close" : "Закрыть"); x.SetPanelEvent("onactivate", close); }

  function message(text, again) {
    const box = open(), head = el("Panel", box, "CoachHead"); el("Label", head, "title", "Deadlock Coach"); closeButton(head);
    const body = el("Panel", box, "CoachNote"); el("Label", body, "", text);
    if (again) { const b = el("Button", body, "CoachAgain"); el("Label", b, "", t("retry")); b.SetPanelEvent("onactivate", again); }
  }

  function review(r, extra) {
    const box = open();
    const head = el("Panel", box, "CoachHead");
    el("Panel", head, "CoachBar" + (r.won ? " won" : ""));
    el("Label", head, "title", t(r.won ? "won" : "lost") + ", " + NAMES.heroes[r.hero][L]);
    el("Label", head, "fact", r.k + "/" + r.d + "/" + r.a);
    el("Label", head, "fact", t("souls") + ": " + num(r.souls));
    el("Label", head, "fact quiet", Math.round(r.duration / 60) + " " + t("min"));
    closeButton(head);

    const body = el("Panel", box, "CoachBody"), left = el("Panel", body, "CoachLeft"), right = el("Panel", body, "CoachRight");
    el("Label", left, "head", t("fix_title"));
    if (!r.tips.length) el("Label", left, "", t("fix_none"));
    r.tips.forEach((tip) => {
      const p = {}; for (const k in tip.params) p[k] = k === "from" ? clock(tip.params[k]) : short(tip.params[k]);
      const b = el("Panel", left, "CoachTip"); el("Label", b, "tipTitle", t("t_" + tip.id)); el("Label", b, "", t("t_" + tip.id + "_t", p));
    });
    if (r.strengths.length) el("Label", left, "quiet", t("strong", { list: r.strengths.map((s) => t("m_" + s).toLowerCase()).join(", ") }));

    el("Label", right, "head", t("compare_title", { hero: NAMES.heroes[r.hero][L] }));
    r.metrics.slice(0, 8).forEach((m) => {
      const row = el("Panel", right, "CoachRow"), top = el("Panel", row, "CoachRowTop");
      el("Label", top, "small", t("m_" + m.id) + ": " + value(m.id, m.value));
      if (m.good == null) return;
      el("Label", top, "small quiet value", t("better", { n: Math.round(m.good) }));
      const track = el("Panel", row, "CoachTrack"); el("Panel", track, "CoachUsual");
      const dot = el("Panel", track, "CoachDot"); dot.style.marginLeft = Math.min(97, Math.max(0, m.good - 1.5)) + "%";
    });
    if (!r.comparable) el("Label", right, "quiet", t("brawl"));
    const foot = el("Panel", box, "CoachFoot");
    el("Label", foot, "small quiet", (extra.problem ? (TEXT["e_" + extra.problem] ? t("e_" + extra.problem) : t("e_other", { m: extra.problem })) + " " : "") + (L ? "Saved reviews: " : "Сохранено разборов: ") + extra.saved);
    const re = el("Button", foot, "CoachAgain"); el("Label", re, "", t("refresh")); re.SetPanelEvent("onactivate", show);
    say("screen shown: match=" + r.matchId + " saved=" + extra.saved + " total=" + extra.total + " tips=" + r.tips.length + " size=" + box.actuallayoutwidth + "x" + box.actuallayoutheight);
    $.Schedule(1, () => { if (shade) say("after layout: size=" + box.actuallayoutwidth + "x" + box.actuallayoutheight + " left=" + left.actuallayoutwidth + " DONE"); });
  }

  // The game fills in the signed-in player's account by itself.
  let probe = null;
  function account() {
    try {
      if (!probe || !probe.IsValid()) { probe = $.CreatePanel("CitadelAvatarImage", ctx, "", { accountid: "local" }); probe.style.visibility = "collapse"; probe.style.ignoreParentFlow = "true"; }
      let v = String(probe.accountid || probe.steamid || "").replace(/\D/g, "");
      if (v.length === 17) v = (BigInt(v) - BigInt("76561197960265728")).toString();
      return v.length >= 3 && v.length <= 10 && Number(v) > 0 ? v : "";
    } catch (e) { say("account: " + e); return ""; }
  }

  // The helper page answers through its title, in numbered pieces: DC|request|piece|pieces|text
  const PAGE = "https://sneakysnail21.github.io/deadlock-coach/?v=1";
  let web = null, job = null, count = 0;
  function onTitle(title) {
    const m = title.match(/^DC\|(\w+)\|(\d+)\|(\d+)\|([\s\S]*)$/);
    if (!m || !job || m[1] !== job.id || job.parts[m[2]] != null) return;
    job.parts[m[2]] = m[4];
    if (++job.got < Number(m[3])) return;
    let text = ""; for (let i = 0; i < job.got; i++) text += job.parts[i];
    let r; try { r = JSON.parse(text); } catch (e) { r = { ok: false, code: "bad_response" }; }
    finish(r);
  }
  function finish(r) { const j = job; job = null; if (j) { say(j.command + " answered in " + (Date.now() - j.at) + " ms, ok=" + r.ok + (r.ok ? "" : " " + r.code)); j.done(r); } }
  function ask(command, match, done) {
    const acc = account(); if (!acc) return done({ ok: false, code: "no_account" });
    if (!web || !web.IsValid()) {
      web = $.CreatePanel("CitadelHTMLPanel", ctx, ""); web.hittest = false; web.style.width = "2px"; web.style.height = "2px"; web.style.opacity = "0.01"; web.style.ignoreParentFlow = "true";
      $.RegisterEventHandler("HTMLTitle", web, (a, b) => onTitle(String(typeof b === "string" ? b : a)));
    }
    const mine = job = { id: "r" + Date.now().toString(36) + ++count, command: command, parts: {}, got: 0, at: Date.now(), done: done };
    web.SetURL(PAGE + "#" + mine.id + "." + acc + "." + command + "." + (match || ""));
    $.Schedule(45, () => { if (job === mine) finish({ ok: false, code: "network_error" }); });
  }

  function show(tries) {
    if (job) return;
    if (!account() && tries !== 0) { message(t("loading")); $.Schedule(0.5, () => { if (shade) show(typeof tries === "number" ? tries - 1 : 10); }); return; }
    message(t("loading"));
    ask("latest", "", (r) => {
      if (!shade) return; // closed while loading; the answer is saved anyway
      if (r.ok) review(r.value.review, r.value);
      else message(r.code === "no_matches" ? t("empty_title") + ". " + t("empty_text") : TEXT["e_" + r.code] ? t("e_" + r.code) : t("e_other", { m: r.code }), show);
    });
  }

  // An entry in the game's own style: the Esc menu has "SubOptions", the main menu fills its list a little later.
  function entry(tries) {
    const menu = ctx.FindChildTraverse("SubOptions") || root.FindChildTraverse("SubOptions") || root.FindChildTraverse("Menu");
    if (!menu) { if (tries > 0) $.Schedule(1, () => entry(tries - 1)); return; }
    const old = root.FindChildTraverse("CoachEntry"); if (old) old.DeleteAsync(0);
    const b = $.CreatePanel("Button", menu, "CoachEntry"); b.AddClass("nav_menu_item"); b.AddClass("minor");
    const label = $.CreatePanel("Label", b, ""); label.AddClass("menuButtonLabel"); label.text = L ? "MATCH REVIEW" : "РАЗБОР МАТЧА";
    if (menu.GetChildCount() > 1) menu.MoveChildAfter(b, menu.GetChild(0));
    b.SetPanelEvent("onactivate", () => { say("entry pressed"); show(); });
    say("entry added to " + ctx.paneltype);
    if (typeof AUTO !== "undefined") watch(b, 40);
  }
  // Test builds open the screen by themselves as soon as the menu is on screen.
  function watch(b, n) { if (b.actuallayoutwidth > 0) { say("menu visible, entry " + b.actuallayoutwidth + "x" + b.actuallayoutheight); $.Schedule(3, () => show()); } else if (n > 0) $.Schedule(1, () => watch(b, n - 1)); }
  entry(20);
})();
