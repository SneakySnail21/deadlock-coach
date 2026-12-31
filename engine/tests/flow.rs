use deadlock_coach::{analysis, course, handle, parse_account};
use dmm_plugin_sdk::{Host, PluginError, Value, json};
use std::collections::{BTreeMap, HashMap};

const MATCHES: [u64; 6] = [160588752, 162938062, 163354081, 163487775, 163528608, 163895034];

fn fixture(id: u64) -> Value {
  serde_json::from_str(&std::fs::read_to_string(format!("fixtures/m-{id}.json")).unwrap()).unwrap()
}
fn metrics() -> Value {
  serde_json::from_str(&std::fs::read_to_string("fixtures/metrics.json").unwrap()).unwrap()
}

#[derive(Default)]
struct Fake {
  files: BTreeMap<String, String>,
  storage: HashMap<String, Value>,
  web: HashMap<String, (u16, String)>,
  events: Vec<Value>,
  notes: Vec<String>,
  calls: usize,
  offline: bool,
}

impl Host for Fake {
  fn call(&mut self, method: &str, p: Value) -> Result<Value, PluginError> {
    self.calls += 1;
    let path = p["path"].as_str().unwrap_or_default().to_owned();
    match method {
      "grants.get" => Ok(json!({ "permissions": [], "file": { "name": "data", "kind": "folder" }, "profile": null })),
      "files.info" => {
        let dir = self.files.keys().any(|k| k.starts_with(&format!("{path}/")));
        Ok(json!({ "exists": dir || self.files.contains_key(&path), "kind": if dir { "folder" } else { "file" }, "size": null, "modifiedAt": null }))
      }
      "files.list" => Ok(json!({ "truncated": false, "entries": self.files.keys().filter_map(|k| k.strip_prefix(&format!("{path}/")))
        .map(|n| json!({ "name": n, "kind": "file", "size": 1, "modifiedAt": null })).collect::<Vec<_>>() })),
      "files.read" => {
        let text = self.files.get(&path).ok_or_else(|| PluginError::new("not_found", ""))?;
        let from = p["offset"].as_u64().unwrap_or(0) as usize;
        let mut to = (from + 100_000).min(text.len());
        while !text.is_char_boundary(to) { to -= 1 }
        Ok(json!({ "data": text[from..to], "size": text.len(), "eof": to == text.len() }))
      }
      "files.write" => {
        self.files.insert(path, p["data"].as_str().unwrap().to_owned());
        Ok(json!({ "size": 1 }))
      }
      "storage.get" => Ok(json!({ "value": self.storage.get(p["key"].as_str().unwrap()).cloned().unwrap_or(Value::Null) })),
      "storage.set" => {
        self.storage.insert(p["key"].as_str().unwrap().into(), p["value"].clone());
        Ok(Value::Null)
      }
      "http.fetch" => {
        if self.offline {
          return Err(PluginError::new("network_error", "offline"));
        }
        let url = p["url"].as_str().unwrap();
        let hit = self.web.iter().find(|(k, _)| url.contains(k.as_str())).map(|(_, v)| v.clone()).unwrap_or((404, "{}".into()));
        Ok(json!({ "status": hit.0, "headers": {}, "body": hit.1, "bodyEncoding": "utf8" }))
      }
      "events.snapshot" => Ok(json!({ "latest": [], "cursor": "0" })),
      "events.read" => {
        let events = std::mem::take(&mut self.events);
        Ok(json!({ "cursor": if events.is_empty() { "0" } else { "1" }, "events": events, "hasMore": false }))
      }
      "notifications.show" => {
        self.notes.push(p["title"].as_str().unwrap().into());
        Ok(Value::Null)
      }
      other => panic!("unexpected host call {other}"),
    }
  }
}

fn online(ids: &[u64]) -> Fake {
  let mut f = Fake::default();
  f.web.insert("player-stats/metrics".into(), (200, metrics().to_string()));
  let mut lines = Vec::new();
  for id in ids {
    let meta = fixture(*id);
    let info = &meta["match_info"];
    let me = analysis::find_player(info, 1001).unwrap();
    lines.push(json!({ "match_id": id, "start_time": info["start_time"], "match_duration_s": info["duration_s"], "hero_id": me["hero_id"], "player_team": me["team"],
      "match_result": info["winning_team"], "player_kills": me["kills"], "player_deaths": me["deaths"], "player_assists": me["assists"], "net_worth": me["net_worth"], "game_mode": 1 }));
    f.web.insert(format!("/matches/{id}/metadata"), (200, meta.to_string()));
  }
  f.web.insert("/match-history".into(), (200, Value::from(lines).to_string()));
  f
}

fn run(f: &mut Fake, command: &str, payload: Value) -> Value {
  f.calls = 0;
  let out = handle(command, payload, f).unwrap_or_else(|e| panic!("{command}: {e}"));
  assert!(f.calls <= 256, "{command} made {} host calls, the host allows 256", f.calls);
  out
}
fn ticks(f: &mut Fake, n: usize) {
  for _ in 0..n { run(f, "tick", Value::Null); }
}

#[test]
fn every_player_of_every_real_match_gets_a_sane_report() {
  let bench = metrics();
  let (mut reports, mut with_tips) = (0, 0);
  for id in MATCHES {
    let meta = fixture(id);
    for slot in meta["match_info"]["players"].as_array().unwrap() {
      let r = analysis::report(&meta, slot["account_id"].as_u64().unwrap(), Some(&bench)).unwrap();
      reports += 1;
      assert_eq!(r["d"].as_u64().unwrap() as usize, r["deaths"].as_array().unwrap().len(), "every death is listed");
      for m in r["metrics"].as_array().unwrap() {
        let g = m["good"].as_f64().unwrap();
        assert!((0.0..=100.0).contains(&g));
      }
      let tips = r["tips"].as_array().unwrap();
      assert!(tips.len() <= analysis::MAX_TIPS);
      for t in tips { assert!(course::lesson(t["lesson"].as_str().unwrap()).is_some(), "tip leads to a real lesson: {t}"); }
      with_tips += usize::from(!tips.is_empty());
      let acc = r["facts"]["accuracy"].as_f64().unwrap();
      assert!((0.0..=1.0).contains(&acc));
      let souls: f64 = r["sources"].as_array().unwrap().iter().map(|s| s["value"].as_f64().unwrap()).sum();
      assert!(souls > r["souls"].as_f64().unwrap() * 0.6 && souls < r["souls"].as_f64().unwrap() * 1.6, "sources {souls} vs {}", r["souls"]);
      assert!(r.to_string().len() < 60_000, "report size {}", r.to_string().len());
      assert!(!r.to_string().contains("account"), "no account ids are saved");
    }
  }
  println!("{reports} reports, {with_tips} with tips");
  assert_eq!(reports, 72);
}

#[test]
fn percentile_reads_the_scale_both_ways() {
  let b = metrics();
  assert_eq!(analysis::percentile(&b["deaths"], 7.0), Some(50.0));
  assert_eq!(analysis::percentile(&b["net_worth_per_min"], 1128.0), Some(50.0));
  assert!(analysis::percentile(&b["net_worth_per_min"], 5000.0).unwrap() > 99.0);
  assert!(analysis::percentile(&b["net_worth_per_min"], 0.0).unwrap() < 1.0);
  assert_eq!(analysis::percentile(&json!({}), 1.0), None);
}

#[test]
fn accounts_are_read_in_every_common_form() {
  assert_eq!(parse_account(" 888 "), Some(888));
  assert_eq!(parse_account("76561197960266616"), Some(888));
  assert_eq!(parse_account("[U:1:888]"), Some(888));
  for bad in ["", "0", "-5", "abc", "99999999999999999999"] { assert_eq!(parse_account(bad), None, "{bad}"); }
}

#[test]
fn first_sync_lists_and_saves_matches() {
  let mut f = online(&MATCHES);
  run(&mut f, "set_account", json!({ "account": "1001" }));
  assert_eq!(run(&mut f, "sync", json!({}))["added"], 6);
  assert_eq!(run(&mut f, "history", json!({}))["matches"].as_array().unwrap().len(), 6);
  ticks(&mut f, 8);
  let list = run(&mut f, "history", json!({}))["matches"].clone();
  assert!(list.as_array().unwrap().iter().all(|m| m["saved"] == true));
  let starts: Vec<i64> = list.as_array().unwrap().iter().map(|m| m["start"].as_i64().unwrap()).collect();
  assert!(starts.windows(2).all(|w| w[0] >= w[1]), "newest first");
  assert_eq!(run(&mut f, "sync", json!({}))["added"], 0, "a second sync adds nothing");
  assert!(f.notes.is_empty(), "old matches don't notify");
}

#[test]
fn saved_match_opens_offline_and_keeps_its_note() {
  let mut f = online(&MATCHES[..1]);
  run(&mut f, "set_account", json!({ "account": "1001" }));
  run(&mut f, "open", json!({ "matchId": MATCHES[0] }));
  run(&mut f, "note", json!({ "matchId": MATCHES[0], "note": "заметка" }));
  run(&mut f, "open", json!({ "matchId": MATCHES[0], "refresh": true }));
  f.offline = true;
  assert_eq!(run(&mut f, "open", json!({ "matchId": MATCHES[0] }))["note"], "заметка");
}

#[test]
fn finished_match_waits_for_data_then_saves_and_notifies() {
  let id = MATCHES[2];
  let mut f = online(&[id]);
  let page = f.web.remove(&format!("/matches/{id}/metadata")).unwrap();
  run(&mut f, "set_account", json!({ "account": "1001" }));
  ticks(&mut f, 1);
  f.events.push(json!({ "id": "1", "schemaVersion": 1, "observedAt": "2026-12-31T00:00:00Z", "operationId": null, "type": "match.left", "data": { "matchId": id.to_string(), "lobbyId": "5" } }));
  ticks(&mut f, 40);
  assert_eq!(f.storage["queue"][0]["id"], id, "still waiting, not lost");
  f.web.insert(format!("/matches/{id}/metadata"), page);
  ticks(&mut f, 80);
  assert_eq!(f.storage["queue"].as_array().unwrap().len(), 0);
  assert_eq!(f.notes.len(), 1);
  assert!(f.files.contains_key(&format!("matches/{id}.json")));
}

#[test]
fn offline_and_foreign_matches_do_not_jam_the_queue() {
  let mut f = online(&MATCHES[..2]);
  run(&mut f, "set_account", json!({ "account": "1001" }));
  run(&mut f, "sync", json!({}));
  f.offline = true;
  ticks(&mut f, 10);
  assert_eq!(f.storage["queue"].as_array().unwrap().len(), 2);
  f.offline = false;
  // The first match turns out not to contain the player.
  let mut foreign = fixture(MATCHES[0]);
  for p in foreign["match_info"]["players"].as_array_mut().unwrap() { p["account_id"] = json!(0); }
  f.web.insert(format!("/matches/{}/metadata", MATCHES[0]), (200, foreign.to_string()));
  ticks(&mut f, 200);
  assert_eq!(f.storage["queue"].as_array().unwrap().len(), 0);
  assert!(f.files.contains_key(&format!("matches/{}.json", MATCHES[1])));
}

#[test]
fn damaged_history_is_kept_and_rebuilt() {
  let mut f = online(&MATCHES[..2]);
  run(&mut f, "set_account", json!({ "account": "1001" }));
  for id in &MATCHES[..2] { run(&mut f, "open", json!({ "matchId": id })); }
  f.files.insert("history.json".into(), "{\"matches\": [tr".into());
  assert_eq!(run(&mut f, "history", json!({}))["matches"].as_array().unwrap().len(), 2);
  assert_eq!(f.files["history.broken.json"], "{\"matches\": [tr");
}

#[test]
fn switching_accounts_asks_before_mixing_matches() {
  let mut f = online(&MATCHES[..1]);
  run(&mut f, "set_account", json!({ "account": "1001" }));
  run(&mut f, "open", json!({ "matchId": MATCHES[0] }));
  assert_eq!(handle("set_account", json!({ "account": "1002" }), &mut f).unwrap_err().code, "confirm_switch");
  run(&mut f, "set_account", json!({ "account": "1002", "confirm": true }));
  assert_eq!(run(&mut f, "history", json!({}))["matches"].as_array().unwrap().len(), 1, "saved matches stay");
}

#[test]
fn course_counts_only_matches_played_after_the_goal() {
  let mut f = online(&MATCHES);
  run(&mut f, "set_account", json!({ "account": "1001" }));
  let mut by_time: Vec<(i64, u64)> = MATCHES.iter().map(|id| (fixture(*id)["match_info"]["start_time"].as_i64().unwrap(), *id)).collect();
  by_time.sort();
  for (_, id) in &by_time[..3] { run(&mut f, "open", json!({ "matchId": id })); }
  let view = run(&mut f, "start_lesson", json!({ "lesson": "deaths" }));
  assert_eq!(view["active"]["checks"].as_array().unwrap().len(), 0);
  let old = run(&mut f, "open", json!({ "matchId": by_time[0].1, "refresh": true }));
  assert!(old["goal"].is_null(), "an older match doesn't count");
  let new = run(&mut f, "open", json!({ "matchId": by_time[4].1 }));
  assert_eq!(new["goal"]["lesson"], "deaths");
  assert_eq!(new["goal"]["met"], new["goal"]["value"].as_f64().unwrap() <= new["goal"]["target"].as_f64().unwrap());
  run(&mut f, "open", json!({ "matchId": by_time[4].1, "refresh": true }));
  assert_eq!(f.storage["course"]["active"]["checks"].as_array().map_or(1, Vec::len), 1, "a refresh doesn't count twice");
}

#[test]
fn goals_are_reachable_and_complete_the_lesson() {
  for l in course::LESSONS {
    let recent = [l.fallback; 3];
    let t = course::target(l, &recent);
    if l.higher { assert!(t >= l.fallback.min(l.best) && t <= l.best, "{} {t}", l.id) } else { assert!(t <= l.fallback && t >= l.best, "{} {t}", l.id) }
  }
  let l = course::lesson("deaths").unwrap();
  let mut c = json!({ "active": null, "done": [] });
  course::start(&mut c, l, &[], 100);
  for (i, d) in [(1, 9.0), (2, 5.0), (3, 6.0)] {
    course::check(&mut c, &json!({ "matchId": i, "start": 100 + i, "comparable": true, "facts": { "deaths": d } }));
  }
  assert!(c["active"].is_null());
  assert_eq!(c["done"][0]["lesson"], "deaths");
}

#[test]
fn street_brawl_is_saved_but_not_compared() {
  let mut meta = fixture(MATCHES[0]);
  meta["match_info"]["game_mode"] = json!(4);
  let r = analysis::report(&meta, 1001, Some(&metrics())).unwrap();
  assert_eq!(r["comparable"], false);
  assert_eq!(r["tips"].as_array().unwrap().len(), 0);
  assert!(r["metrics"][0]["good"].is_null());
}

#[test]
fn missing_details_do_not_crash() {
  for key in ["match_paths", "start_time", "winning_team"] {
    let mut meta = fixture(MATCHES[0]);
    meta["match_info"].as_object_mut().unwrap().remove(key);
    assert!(analysis::report(&meta, 1001, None).is_some());
  }
  let bare = json!({ "match_info": { "match_id": 1, "players": [{ "account_id": 5 }] } });
  assert!(analysis::report(&bare, 5, None).is_some());
}

