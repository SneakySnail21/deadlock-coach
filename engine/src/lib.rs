//! Deadlock Coach backend: finds finished matches, analyses and saves them, and runs the course.
pub mod analysis;
pub mod course;
pub mod store;

use analysis::int;
use dmm_plugin_sdk::events::{EventRead, HostEventData, HostEventType};
use dmm_plugin_sdk::{Host, PluginError, Value, api, json};
use store::state;

const API: &str = "https://api.deadlock-api.com/v1";
const EVENTS: &[HostEventType] = &[HostEventType::MatchLeft, HostEventType::GameExited];
/// `tick` runs every two seconds.
const FIRST_WAIT: i64 = 15;
const MAX_TRIES: i64 = 14;
/// How many past matches are analysed on the first run.
const FIRST_RUN: usize = 10;

fn err(code: &str, message: impl Into<String>) -> PluginError {
  PluginError::new(code, message)
}

fn get(host: &mut impl Host, path: &str) -> Result<Value, PluginError> {
  let response = api::http_fetch(host, &api::FetchRequest::get(format!("{API}{path}")))?;
  match response.status {
    200 => serde_json::from_slice(&response.bytes()?).map_err(|e| err("bad_response", e.to_string())),
    404 => Err(err("not_ready", "The match data is not available yet")),
    429 => Err(err("rate_limited", "The statistics service asks to wait")),
    code => Err(err("service_error", format!("The statistics service answered {code}"))),
  }
}

fn account(host: &mut impl Host) -> Result<u64, PluginError> {
  state(host, "account")?.as_u64().filter(|a| *a > 0).ok_or_else(|| err("no_account", "Pick your account first"))
}

/// SteamID3 number, or SteamID64 converted to it.
pub fn parse_account(text: &str) -> Option<u64> {
  const BASE: u64 = 76_561_197_960_265_728;
  let digits = text.trim().trim_start_matches("[U:1:").trim_end_matches(']');
  let id: u64 = digits.parse().ok()?;
  let id = if id >= BASE { id - BASE } else { id };
  (id > 0 && id <= u64::from(u32::MAX)).then_some(id)
}

/// Benchmarks for a hero and match length. Kept while the plugin stores fewer than a few dozen.
fn benchmarks(host: &mut impl Host, info: &Value, me: &Value) -> Option<Value> {
  let (from, to) = analysis::duration_bracket(analysis::num(info, "duration_s"));
  let hero = int(me, "hero_id");
  let key = format!("bench.{hero}.{from}");
  let week = int(info, "start_time") / 604_800;
  let cached = state(host, &key).ok()?;
  if cached["week"].as_i64() == Some(week) {
    return Some(cached["data"].clone());
  }
  match get(host, &format!("/analytics/player-stats/metrics?hero_ids={hero}&min_duration_s={from}&max_duration_s={to}")) {
    Ok(data) => {
      let _ = api::storage_set(host, &key, json!({ "week": week, "data": data }));
      Some(data)
    }
    // An old benchmark beats none; without any the report still has everything but the comparison.
    Err(_) => cached["data"].is_object().then(|| cached["data"].clone()),
  }
}

/// Fetches, analyses and saves one match.
fn save_match(host: &mut impl Host, id: u64) -> Result<Value, PluginError> {
  let account = account(host)?;
  let meta = get(host, &format!("/matches/{id}/metadata"))?;
  let info = analysis::match_info(&meta);
  let me = analysis::find_player(info, account).ok_or_else(|| err("not_in_match", "Your account isn't in this match's data"))?;
  let bench = if int(info, "game_mode") == 1 { benchmarks(host, info, me) } else { None };
  let mut report = analysis::report(&meta, account, bench.as_ref()).ok_or_else(|| err("not_in_match", "Your account isn't in this match's data"))?;

  let mut progress = state(host, "course")?;
  if !progress.is_object() {
    progress = json!({ "active": null, "done": [] });
  }
  if let Some(goal) = course::check(&mut progress, &report) {
    report["goal"] = goal;
    api::storage_set(host, "course", progress)?;
  } else if let Ok(Some(old)) = store::read_json(host, &store::match_path(id)) {
    // Refreshing a saved match keeps the goal it was played under and the user's note.
    report["goal"] = old["goal"].clone();
    report["note"] = old["note"].clone();
  }
  store::write_json(host, &store::match_path(id), &report)?;
  let mut list = store::history(host)?;
  store::upsert(&mut list, store::entry(&report));
  store::save_history(host, &list)?;
  Ok(report)
}

/// Basic line for a match known only from the match history.
fn basic(m: &Value) -> Value {
  let won = int(m, "match_result") == int(m, "player_team");
  json!({
    "id": m["match_id"], "start": m["start_time"], "duration": m["match_duration_s"], "hero": m["hero_id"], "won": won,
    "k": m["player_kills"], "d": m["player_deaths"], "a": m["player_assists"], "souls": m["net_worth"], "gameMode": m["game_mode"], "saved": false,
  })
}

fn enqueue(queue: &mut Value, id: u64, wait: i64) -> bool {
  if !queue.is_array() {
    *queue = json!([]);
  }
  let Some(list) = queue.as_array_mut() else { return false };
  if list.iter().any(|q| q["id"] == id) {
    return false;
  }
  list.push(json!({ "id": id, "tries": 0, "wait": wait }));
  true
}

/// Reads the match list and queues what isn't saved yet.
fn sync(host: &mut impl Host) -> Result<Value, PluginError> {
  let account = account(host)?;
  let remote = get(host, &format!("/players/{account}/match-history"))?;
  let mut remote = remote.as_array().cloned().unwrap_or_default();
  remote.sort_by_key(|m| std::cmp::Reverse(int(m, "start_time")));
  let mut list = store::history(host)?;
  let first = list.is_empty();
  let mut queue = state(host, "queue")?;
  let mut added = 0;
  for (i, m) in remote.iter().take(store::MAX_HISTORY).enumerate() {
    let Some(id) = m["match_id"].as_u64() else { continue };
    if list.iter().any(|x| x["id"] == id) {
      continue;
    }
    list.push(basic(m));
    added += 1;
    if (!first || i < FIRST_RUN) && added <= 30 {
      enqueue(&mut queue, id, 0);
    }
  }
  if added > 0 {
    list.sort_by_key(|m| std::cmp::Reverse(int(m, "start")));
    list.truncate(store::MAX_HISTORY);
    store::save_history(host, &list)?;
    api::storage_set(host, "queue", queue.clone())?;
  }
  Ok(json!({ "added": added, "pending": queue.as_array().map_or(0, Vec::len), "total": list.len() }))
}

/// Works on one queued match. Failures wait longer each time; hopeless matches leave the queue.
fn work_queue(host: &mut impl Host) -> Result<Option<Value>, PluginError> {
  let mut queue = state(host, "queue")?;
  let Some(list) = queue.as_array_mut().filter(|l| !l.is_empty()) else { return Ok(None) };
  let Some(i) = list.iter().position(|q| int(q, "wait") <= 0) else {
    for q in list.iter_mut() {
      q["wait"] = json!(int(q, "wait") - 1);
    }
    api::storage_set(host, "queue", queue)?;
    return Ok(None);
  };
  let (id, tries, live) = (list[i]["id"].as_u64().unwrap_or(0), int(&list[i], "tries") + 1, list[i]["live"] == true);
  let result = save_match(host, id);
  match &result {
    Ok(_) => { list.remove(i); }
    Err(e) if e.code == "not_in_match" || tries >= MAX_TRIES => { list.remove(i); }
    Err(e) => {
      // 30 s, 1, 2, 4 and then every 8 minutes: data usually appears within minutes, sometimes within an hour.
      list[i]["tries"] = json!(tries);
      list[i]["wait"] = json!(FIRST_WAIT << (tries - 1).min(4));
      list[i]["error"] = json!(e.code);
    }
  }
  api::storage_set(host, "queue", queue)?;
  Ok(result.ok().filter(|_| live))
}

fn watch(host: &mut impl Host) -> Result<(), PluginError> {
  let types = EVENTS.to_vec();
  let cursor = state(host, "cursor")?.as_str().map(str::to_owned);
  let Some(after) = cursor else {
    let snapshot = api::events_snapshot(host, &types)?;
    return api::storage_set(host, "cursor", json!(snapshot.cursor));
  };
  let batch = match api::events_read(host, &EventRead { types, after: after.clone(), limit: 100 }) {
    Ok(batch) => batch,
    // The app restarted or the log rolled over: start from now and look at the match list instead.
    Err(e) if e.code == "cursor_expired" || e.code == "invalid_params" => {
      api::storage_set(host, "cursor", Value::Null)?;
      return api::storage_set(host, "resync", json!(1));
    }
    Err(e) => return Err(e),
  };
  let mut queue = state(host, "queue")?;
  let mut changed = false;
  for event in &batch.events {
    match &event.event {
      HostEventData::MatchLeft(m) => {
        if let Ok(id) = m.match_id.parse::<u64>() && id > 0 && enqueue(&mut queue, id, FIRST_WAIT) {
          if let Some(last) = queue.as_array_mut().and_then(|q| q.last_mut()) {
            last["live"] = json!(true);
          }
          changed = true;
        }
      }
      // Catches matches the console log missed.
      HostEventData::GameExited(_) => api::storage_set(host, "resync", json!(FIRST_WAIT))?,
      _ => {}
    }
  }
  if changed {
    api::storage_set(host, "queue", queue)?;
  }
  if batch.cursor != after {
    api::storage_set(host, "cursor", json!(batch.cursor))?;
  }
  Ok(())
}

fn tick(host: &mut impl Host) -> Result<Value, PluginError> {
  if account(host).is_err() {
    return Ok(Value::Null);
  }
  watch(host)?;
  if let Some(wait) = state(host, "resync")?.as_i64() {
    if wait > 1 {
      api::storage_set(host, "resync", json!(wait - 1))?;
    } else {
      api::storage_set(host, "resync", Value::Null)?;
      if sync(host).is_err() {
        api::storage_set(host, "resync", json!(FIRST_WAIT * 10))?;
      }
      return Ok(Value::Null);
    }
  }
  if let Some(report) = work_queue(host)? {
    let en = state(host, "lang")? == "en";
    let title = if en { "Match review is ready" } else { "Разбор матча готов" };
    let body = match (report["goal"]["met"].as_bool(), en) {
      (Some(true), true) => "You met your course goal in this match.",
      (Some(true), false) => "Цель курса в этом матче выполнена.",
      (Some(false), true) => "The course goal wasn't met. Open Deadlock Coach to see why.",
      (Some(false), false) => "Цель курса не выполнена. Откройте Deadlock Coach, чтобы понять почему.",
      (None, true) => "Open Deadlock Coach to see the tips.",
      (None, false) => "Откройте Deadlock Coach, чтобы посмотреть советы.",
    };
    let _ = api::notifications_show(host, title, body);
  }
  Ok(Value::Null)
}

fn recent(list: &[Value]) -> Vec<Value> {
  list.iter().filter(|m| m["comparable"] == true).take(5).cloned().collect()
}

fn course_view(host: &mut impl Host) -> Result<Value, PluginError> {
  let mut progress = state(host, "course")?;
  if !progress.is_object() {
    progress = json!({ "active": null, "done": [] });
  }
  let list = store::history(host)?;
  let recent = recent(&list);
  let lessons: Vec<Value> = course::LESSONS.iter().map(|l| {
    let values: Vec<f64> = recent.iter().filter_map(|m| m["facts"][l.fact].as_f64()).collect();
    json!({ "id": l.id, "fact": l.fact, "higher": l.higher, "target": course::target(l, &values), "drill": l.drill,
      "now": (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64) })
  }).collect();
  Ok(json!({ "active": progress["active"], "done": progress["done"], "needed": course::NEEDED, "suggested": course::suggest(&progress, &recent), "lessons": lessons }))
}

pub fn handle(command: &str, payload: Value, host: &mut impl Host) -> Result<Value, PluginError> {
  let id = || payload["matchId"].as_u64().ok_or_else(|| err("invalid_params", "matchId is missing"));
  match command {
    "tick" => tick(host),
    "status" => {
      let folder = api::grants(host)?.file.is_some();
      let profile = if folder { store::read_json(host, "profile.json").ok().flatten().unwrap_or(Value::Null) } else { Value::Null };
      let queue = state(host, "queue")?;
      Ok(json!({
        "account": state(host, "account")?, "lang": state(host, "lang")?, "folder": folder, "accounts": profile["accounts"],
        "queue": queue.as_array().cloned().unwrap_or_default(),
      }))
    }
    "set_account" => {
      let text = payload["account"].as_str().unwrap_or_default();
      let id = parse_account(text).ok_or_else(|| err("bad_account", "This doesn't look like a Steam ID"))?;
      let old = state(host, "account")?;
      if old.as_u64().is_some_and(|o| o != id) && store::history(host)?.iter().any(|m| m["saved"] == true) && payload["confirm"] != true {
        return Err(err("confirm_switch", "Saved matches belong to another account"));
      }
      if old.as_u64() != Some(id) {
        // Lines without details describe the previous account; saved matches stay.
        let kept: Vec<Value> = store::history(host)?.into_iter().filter(|m| m["saved"] == true).collect();
        store::save_history(host, &kept)?;
        api::storage_set(host, "queue", Value::Null)?;
      }
      api::storage_set(host, "account", json!(id))?;
      Ok(json!({ "account": id }))
    }
    "set_lang" => {
      let lang = if payload["lang"] == "en" { "en" } else { "ru" };
      api::storage_set(host, "lang", json!(lang))?;
      Ok(json!({ "lang": lang }))
    }
    "sync" => sync(host),
    "history" => {
      let list = store::history(host)?;
      Ok(json!({ "matches": list }))
    }
    "open" => {
      let id = id()?;
      if payload["refresh"] != true && let Some(saved) = store::read_json(host, &store::match_path(id)).ok().flatten() && saved["matchId"] == id {
        return Ok(saved);
      }
      save_match(host, id)
    }
    "note" => {
      let id = id()?;
      let mut report = store::read_json(host, &store::match_path(id))?.ok_or_else(|| err("not_saved", "The match isn't saved"))?;
      let note: String = payload["note"].as_str().unwrap_or_default().chars().take(1000).collect();
      report["note"] = json!(note);
      store::write_json(host, &store::match_path(id), &report)?;
      Ok(json!({ "note": note }))
    }
    "course" => course_view(host),
    "start_lesson" => {
      let l = payload["lesson"].as_str().and_then(course::lesson).ok_or_else(|| err("invalid_params", "Unknown lesson"))?;
      let list = store::history(host)?;
      let values: Vec<f64> = recent(&list).iter().filter_map(|m| m["facts"][l.fact].as_f64()).collect();
      let mut progress = state(host, "course")?;
      if !progress.is_object() {
        progress = json!({ "active": null, "done": [] });
      }
      let after = list.first().map_or(0, |m| int(m, "start"));
      course::start(&mut progress, l, &values, after);
      api::storage_set(host, "course", progress)?;
      course_view(host)
    }
    "stop_lesson" => {
      let mut progress = state(host, "course")?;
      if progress.is_object() {
        progress["active"] = Value::Null;
        api::storage_set(host, "course", progress)?;
      }
      course_view(host)
    }
    "training" => Ok(json!({ "runs": store::read_json(host, "training/results.json")?.map_or(json!([]), |v| v["runs"].clone()) })),
    _ => Err(err("unknown_command", format!("Unknown command {command}"))),
  }
}

dmm_plugin_sdk::export_plugin!(handle);
