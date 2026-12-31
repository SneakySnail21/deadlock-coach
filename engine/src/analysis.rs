//! Turns raw match metadata into a report. Pure: no host calls, so it is tested on real matches.
use serde_json::{Map, Value, json};

/// Distance within which a hero counts as taking part in a fight.
const NEAR: f64 = 1800.0;
const NORMAL_MODE: i64 = 1;

pub fn num(v: &Value, key: &str) -> f64 {
  v.get(key).and_then(Value::as_f64).unwrap_or(0.0)
}

pub fn int(v: &Value, key: &str) -> i64 {
  v.get(key).and_then(|x| x.as_i64().or_else(|| x.as_f64().map(|f| f as i64))).unwrap_or(0)
}

fn list<'a>(v: &'a Value, key: &str) -> &'a [Value] {
  v.get(key).and_then(Value::as_array).map_or(&[], Vec::as_slice)
}

fn round(v: f64, digits: i32) -> f64 {
  let k = 10f64.powi(digits);
  (v * k).round() / k
}

pub fn match_info(meta: &Value) -> &Value {
  meta.get("match_info").unwrap_or(meta)
}

/// Where `value` falls among other players, 0-100, straight from the API's percentile points.
pub fn percentile(bench: &Value, value: f64) -> Option<f64> {
  let mut points = Vec::new();
  for p in [1, 5, 10, 25, 50, 75, 90, 95, 99] {
    points.push((f64::from(p), bench.get(format!("percentile{p}"))?.as_f64()?));
  }
  if value < points[0].1 {
    return Some(0.5);
  }
  if value > points[8].1 {
    return Some(99.5);
  }
  // Equal neighbours (deaths, denies) make a plateau: take its middle.
  let same: Vec<f64> = points.iter().filter(|p| p.1 == value).map(|p| p.0).collect();
  if let (Some(first), Some(last)) = (same.first(), same.last()) {
    return Some((first + last) / 2.0);
  }
  points.windows(2).find(|w| value > w[0].1 && value < w[1].1).map(|w| {
    let share = (value - w[0].1) / (w[1].1 - w[0].1);
    w[0].0 + share * (w[1].0 - w[0].0)
  })
}

/// Positions by second for every slot.
struct Paths<'a> {
  interval: f64,
  x_res: f64,
  y_res: f64,
  paths: &'a [Value],
}

impl<'a> Paths<'a> {
  fn new(info: &'a Value) -> Self {
    let p = info.get("match_paths").unwrap_or(&Value::Null);
    Self {
      interval: num(p, "interval_s").max(1.0),
      x_res: num(p, "x_resolution").max(1.0),
      y_res: num(p, "y_resolution").max(1.0),
      paths: list(p, "paths"),
    }
  }

  /// `None` when the slot is dead, missing or outside the recording.
  fn at(&self, slot: i64, time: f64) -> Option<(f64, f64)> {
    let path = self.paths.iter().find(|p| int(p, "player_slot") == slot)?;
    let i = (time / self.interval).max(0.0) as usize;
    if list(path, "health").get(i)?.as_f64()? <= 0.0 {
      return None;
    }
    let (x, y) = (list(path, "x_pos").get(i)?.as_f64()?, list(path, "y_pos").get(i)?.as_f64()?);
    Some((
      num(path, "x_min") + x / self.x_res * (num(path, "x_max") - num(path, "x_min")),
      num(path, "y_min") + y / self.y_res * (num(path, "y_max") - num(path, "y_min")),
    ))
  }
}

pub fn find_player<'a>(info: &'a Value, account_id: u64) -> Option<&'a Value> {
  if account_id == 0 {
    return None;
  }
  list(info, "players").iter().find(|p| p.get("account_id").and_then(Value::as_u64) == Some(account_id))
}

fn last_stats(player: &Value) -> &Value {
  list(player, "stats").last().unwrap_or(&Value::Null)
}

/// Souls at `time`, interpolated between the snapshots.
fn souls_at(player: &Value, time: f64) -> f64 {
  let (mut t0, mut v0) = (0.0, 0.0);
  for s in list(player, "stats") {
    let (t1, v1) = (num(s, "time_stamp_s"), num(s, "net_worth"));
    if t1 >= time {
      return if t1 > t0 { v0 + (v1 - v0) * (time - t0) / (t1 - t0) } else { v1 };
    }
    (t0, v0) = (t1, v1);
  }
  v0
}

fn deaths(info: &Value, me: &Value) -> Vec<Value> {
  let paths = Paths::new(info);
  let (slot, team) = (int(me, "player_slot"), int(me, "team"));
  let players = list(info, "players");
  list(me, "death_details")
    .iter()
    .map(|d| {
      let time = num(d, "game_time_s");
      let pos = d.get("death_pos").unwrap_or(&Value::Null);
      let (x, y) = (num(pos, "x"), num(pos, "y"));
      let (mut allies, mut enemies, mut seen) = (0, 0, false);
      for p in players {
        let other = int(p, "player_slot");
        if other == slot {
          continue;
        }
        // A few seconds earlier: who was there when the fight could still be refused.
        let Some((px, py)) = paths.at(other, time - 3.0) else { continue };
        seen = true;
        if (px - x).hypot(py - y) <= NEAR {
          if int(p, "team") == team { allies += 1 } else { enemies += 1 }
        }
      }
      let killer = players.iter().find(|p| int(p, "player_slot") == int(d, "killer_player_slot"));
      let ttk = num(d, "time_to_kill_s");
      let enemies = enemies.max(i64::from(killer.is_some_and(|k| int(k, "team") != team)));
      let mut tags = Vec::new();
      if seen && allies == 0 { tags.push("alone") }
      if seen && enemies >= allies + 2 { tags.push("outnumbered") }
      if ttk > 0.0 && ttk < 3.0 { tags.push("burst") }
      if time < 600.0 { tags.push("early") }
      json!({
        "t": time, "killer": killer.map(|k| int(k, "hero_id")), "ttk": round(ttk, 1),
        "respawn": num(d, "death_duration_s"), "allies": seen.then_some(allies), "enemies": seen.then_some(enemies),
        "x": x.round(), "y": y.round(), "tags": tags,
      })
    })
    .collect()
}

fn tagged(deaths: &[Value], tag: &str) -> usize {
  deaths.iter().filter(|d| list(d, "tags").iter().any(|t| t == tag)).count()
}

fn soul_sources(stats: &Value) -> Vec<Value> {
  let mut out: Vec<(&str, f64)> =
    vec![("heroes", 0.0), ("lane", 0.0), ("neutrals", 0.0), ("objectives", 0.0), ("breakables", 0.0), ("denies", 0.0), ("other", 0.0)];
  for g in list(stats, "gold_sources") {
    let name = match int(g, "source") {
      1 | 6 => "heroes",
      2 => "lane",
      3 => "neutrals",
      4 => "objectives",
      5 | 12 => "breakables",
      7 => "denies",
      _ => "other",
    };
    if let Some(slot) = out.iter_mut().find(|o| o.0 == name) {
      slot.1 += num(g, "gold") + num(g, "gold_orbs");
    }
  }
  out.iter().filter(|o| o.1 > 0.0).map(|o| json!({ "source": o.0, "value": o.1 })).collect()
}

/// Shop purchases carry upgrade id 1; learned and improved abilities carry 0 or an ability upgrade id.
fn bought(me: &Value) -> impl Iterator<Item = &Value> {
  list(me, "items").iter().filter(|i| int(i, "upgrade_id") == 1)
}

/// Purchases plus event gifts, which add flags above the first byte (385 and the like).
fn items(me: &Value) -> impl Iterator<Item = &Value> {
  list(me, "items").iter().filter(|i| { let id = int(i, "upgrade_id"); id < 65_536 && id & 0xff == 1 })
}

/// Longest stretch without buying, after the opening and before the end. `(seconds, start)`.
fn longest_shopping_gap(me: &Value, duration: f64) -> (f64, f64) {
  // Late in a match all slots may be full, so only the first 30 minutes count.
  let end = duration.min(1800.0);
  let mut times: Vec<f64> = bought(me).map(|i| num(i, "game_time_s")).filter(|t| *t < end).collect();
  times.push(end);
  times.sort_by(f64::total_cmp);
  let mut best = (0.0, 0.0);
  let mut from: f64 = 300.0;
  for t in times {
    if t - from > best.0 {
      best = (t - from, from);
    }
    from = from.max(t);
  }
  best
}

/// `(id, benchmark field, higher is better)`
const METRICS: &[(&str, &str, bool)] = &[
  ("souls_per_min", "net_worth_per_min", true),
  ("last_hits", "last_hits", true),
  ("denies", "denies", true),
  ("deaths", "deaths", false),
  ("damage_per_min", "player_damage_per_min", true),
  ("objective_per_min", "boss_damage_per_min", true),
  ("accuracy", "accuracy", true),
  ("crit_rate", "crit_shot_rate", true),
  ("taken_per_min", "player_damage_taken_per_min", false),
  ("healing_per_min", "healing_per_min", true),
];

fn facts(info: &Value, me: &Value, deaths: &[Value]) -> Map<String, Value> {
  let duration = num(info, "duration_s").max(1.0);
  let minutes = duration / 60.0;
  let s = last_stats(me);
  let share = |a: f64, b: f64| if a + b > 0.0 { a / (a + b) } else { 0.0 };
  let gap = longest_shopping_gap(me, duration);
  let hits = num(s, "hero_bullets_hit");
  let mut f = Map::new();
  let mut put = |k: &str, v: f64| f.insert(k.into(), json!(round(v, 4)));
  put("souls_per_min", num(me, "net_worth") / minutes);
  put("last_hits", num(me, "last_hits"));
  put("last_hits_per_min", num(me, "last_hits") / minutes);
  put("denies", num(me, "denies"));
  put("deaths", num(me, "deaths"));
  put("damage_per_min", num(s, "player_damage") / minutes);
  put("objective_per_min", num(s, "boss_damage") / minutes);
  put("accuracy", share(num(s, "shots_hit"), num(s, "shots_missed")));
  put("crit_rate", if hits > 0.0 { share(num(s, "hero_bullets_hit_crit"), hits) } else { 0.0 });
  put("taken_per_min", num(s, "player_damage_taken") / minutes);
  put("healing_per_min", (num(s, "player_healing") + num(s, "self_healing")).max(0.0) / minutes);
  put("deaths_alone", tagged(deaths, "alone") as f64);
  put("deaths_early", tagged(deaths, "early") as f64);
  put("shopping_gap", gap.0);
  put("shopping_gap_from", gap.1);
  put("souls_lost", num(s, "gold_death_loss"));
  f
}

struct Tips(Vec<(f64, Value)>);

impl Tips {
  fn add(&mut self, severity: f64, id: &str, lesson: &str, params: Value) {
    self.0.push((severity, json!({ "id": id, "lesson": lesson, "params": params })));
  }
}

pub const MAX_TIPS: usize = 3;

fn tips(info: &Value, me: &Value, f: &Map<String, Value>, metrics: &[Value], deaths: &[Value]) -> Vec<Value> {
  let duration = num(info, "duration_s");
  let get = |k: &str| f.get(k).and_then(Value::as_f64).unwrap_or(0.0);
  // "Goodness": 100 is always the best end of the scale.
  let good = |id: &str| metrics.iter().find(|m| m["id"] == id).and_then(|m| m["good"].as_f64());
  let typical = |id: &str| metrics.iter().find(|m| m["id"] == id).map_or(0.0, |m| num(m, "p50"));
  let count = deaths.len() as f64;
  let mut t = Tips(Vec::new());

  let alone = get("deaths_alone");
  if alone >= 3.0 && alone >= count * 0.5 {
    t.add(60.0 + alone * 4.0, "deaths_alone", "positioning", json!({ "n": alone, "of": count }));
  }
  let outnumbered = tagged(deaths, "outnumbered") as f64;
  if outnumbered >= 3.0 && outnumbered >= count * 0.4 {
    t.add(55.0 + outnumbered * 3.0, "deaths_outnumbered", "positioning", json!({ "n": outnumbered, "of": count }));
  }
  let burst = tagged(deaths, "burst") as f64;
  if burst >= 3.0 && burst >= count * 0.4 {
    t.add(45.0 + burst * 3.0, "deaths_burst", "items", json!({ "n": burst, "of": count }));
  }
  let early = get("deaths_early");
  if early >= 2.0 {
    t.add(48.0 + early * 6.0, "deaths_early", "lane", json!({ "n": early }));
  }
  if let Some(g) = good("deaths") && g < 35.0 {
    t.add(90.0 - g, "deaths_many", "deaths", json!({ "n": get("deaths"), "typical": typical("deaths"), "lost": get("souls_lost") }));
  }
  if let Some(g) = good("souls_per_min") && g < 40.0 {
    t.add(88.0 - g, "farm_low", "farm", json!({ "n": get("souls_per_min").round(), "typical": typical("souls_per_min").round() }));
  }
  if let Some(g) = good("last_hits") && g < 35.0 {
    t.add(80.0 - g, "last_hits_low", "lasthits", json!({ "n": get("last_hits"), "typical": typical("last_hits") }));
  }
  if let Some(g) = good("accuracy") && g < 30.0 {
    t.add(68.0 - g, "accuracy_low", "accuracy", json!({ "n": (get("accuracy") * 100.0).round(), "typical": (typical("accuracy") * 100.0).round() }));
  }
  if let Some(g) = good("objective_per_min") && g < 30.0 {
    t.add(66.0 - g, "objectives_low", "objectives", json!({ "n": get("objective_per_min").round(), "typical": typical("objective_per_min").round() }));
  }
  if let Some(g) = good("damage_per_min") && g < 25.0 {
    t.add(62.0 - g, "damage_low", "fights", json!({ "n": get("damage_per_min").round(), "typical": typical("damage_per_min").round() }));
  }
  if let Some(g) = good("denies") && g < 25.0 {
    t.add(45.0 - g, "denies_low", "lasthits", json!({ "n": get("denies"), "typical": typical("denies") }));
  }
  let gap = get("shopping_gap");
  if gap > 420.0 {
    t.add(40.0 + (gap - 420.0) / 20.0, "shopping_gap", "items", json!({ "minutes": round(gap / 60.0, 1), "from": get("shopping_gap_from") }));
  }

  // The lane: souls at nine minutes against the players opposite.
  let lane = int(me, "assigned_lane");
  if duration > 600.0 && lane != 0 {
    let rivals: Vec<f64> = list(info, "players").iter()
      .filter(|p| int(p, "assigned_lane") == lane && int(p, "team") != int(me, "team"))
      .map(|p| souls_at(p, 540.0)).collect();
    if !rivals.is_empty() {
      let theirs = rivals.iter().sum::<f64>() / rivals.len() as f64;
      let mine = souls_at(me, 540.0);
      if theirs > 0.0 && mine < theirs * 0.85 {
        t.add(50.0 + (1.0 - mine / theirs) * 60.0, "lane_lost", "lane", json!({ "n": mine.round(), "rivals": theirs.round() }));
      }
    }
  }

  t.0.sort_by(|a, b| b.0.total_cmp(&a.0));
  // One tip per lesson, or three tips could all say the same thing.
  let mut seen = Vec::new();
  let mut out = Vec::new();
  for (_, tip) in t.0 {
    if seen.contains(&tip["lesson"]) || out.len() == MAX_TIPS {
      continue;
    }
    seen.push(tip["lesson"].clone());
    out.push(tip);
  }
  out
}

pub fn outcome(info: &Value, me: &Value) -> bool {
  int(info, "winning_team") == int(me, "team")
}

/// Duration bracket used for benchmarks: totals such as deaths only compare within matches of similar length.
pub fn duration_bracket(duration: f64) -> (u32, u32) {
  match duration {
    d if d < 1500.0 => (0, 1499),
    d if d < 2100.0 => (1500, 2099),
    d if d < 2700.0 => (2100, 2699),
    _ => (2700, 7000),
  }
}

/// `None` when the account isn't in the match.
pub fn report(meta: &Value, account_id: u64, bench: Option<&Value>) -> Option<Value> {
  let info = match_info(meta);
  let me = find_player(info, account_id)?;
  let deaths = deaths(info, me);
  let facts = facts(info, me, &deaths);
  let comparable = int(info, "game_mode") == NORMAL_MODE && num(info, "duration_s") >= 600.0;
  let mut metrics = Vec::new();
  for (id, field, higher) in METRICS {
    let value = facts.get(*id).and_then(Value::as_f64).unwrap_or(0.0);
    let b = bench.filter(|_| comparable).and_then(|b| b.get(*field));
    let place = b.and_then(|b| percentile(b, value));
    metrics.push(json!({
      "id": id, "value": value, "good": place.map(|p| round(if *higher { p } else { 100.0 - p }, 1)),
      "p25": b.map(|b| num(b, "percentile25")), "p50": b.map(|b| num(b, "percentile50")), "p75": b.map(|b| num(b, "percentile75")),
      "higher": higher,
    }));
  }
  let tips = if comparable { tips(info, me, &facts, &metrics, &deaths) } else { Vec::new() };
  let mut strengths: Vec<&Value> = metrics.iter()
    .filter(|m| m["id"] != "taken_per_min" && m["good"].as_f64().is_some_and(|g| g >= 70.0)).collect();
  strengths.sort_by(|a, b| num(b, "good").total_cmp(&num(a, "good")));
  let strengths: Vec<Value> = strengths.iter().take(2).map(|m| m["id"].clone()).collect();

  let team = int(me, "team");
  let players = list(info, "players");
  let average = |mine: bool, time: f64| {
    let v: Vec<f64> = players.iter().filter(|p| (int(p, "team") == team) == mine).map(|p| souls_at(p, time)).collect();
    if v.is_empty() { 0.0 } else { (v.iter().sum::<f64>() / v.len() as f64).round() }
  };
  let timeline: Vec<Value> = list(me, "stats").iter().map(|s| {
    let t = num(s, "time_stamp_s");
    json!({ "t": t, "me": num(s, "net_worth"), "team": average(true, t), "enemy": average(false, t) })
  }).collect();
  let table: Vec<Value> = players.iter().map(|p| {
    let s = last_stats(p);
    json!({
      "hero": int(p, "hero_id"), "ally": int(p, "team") == team, "me": std::ptr::eq(p, me), "k": int(p, "kills"), "d": int(p, "deaths"),
      "a": int(p, "assists"), "souls": int(p, "net_worth"), "damage": int(s, "player_damage"), "objectives": int(s, "boss_damage"),
      "healing": int(s, "player_healing") ,
    })
  }).collect();
  let items: Vec<Value> = items(me)
    .map(|i| json!({ "t": int(i, "game_time_s"), "id": i["item_id"], "sold": int(i, "sold_time_s") })).collect();

  Some(json!({
    "v": 1, "matchId": info["match_id"], "start": int(info, "start_time"), "duration": int(info, "duration_s"),
    "gameMode": int(info, "game_mode"), "won": outcome(info, me), "hero": int(me, "hero_id"), "level": int(me, "level"),
    "k": int(me, "kills"), "d": int(me, "deaths"), "a": int(me, "assists"), "souls": int(me, "net_worth"),
    "comparable": comparable, "benchmarked": metrics.iter().any(|m| !m["good"].is_null()),
    "metrics": metrics, "facts": facts, "tips": tips, "strengths": strengths,
    "sources": soul_sources(last_stats(me)), "timeline": timeline, "deaths": deaths, "items": items, "players": table,
  }))
}
