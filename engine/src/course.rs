//! The course: one lesson at a time, one measurable goal, checked on matches played after it was set.
use crate::analysis::{int, num};
use serde_json::{Value, json};

pub struct Lesson {
  pub id: &'static str,
  pub fact: &'static str,
  pub higher: bool,
  /// Change asked for, relative to the player's own recent matches.
  pub step: f64,
  /// Goal without any history, and the bound past which asking for more makes no sense.
  pub fallback: f64,
  pub best: f64,
  pub unit: f64,
  pub drill: Option<&'static str>,
}

pub const LESSONS: &[Lesson] = &[
  Lesson { id: "deaths", fact: "deaths", higher: false, step: 0.8, fallback: 7.0, best: 3.0, unit: 1.0, drill: Some("escape4") },
  Lesson { id: "lasthits", fact: "last_hits_per_min", higher: true, step: 1.12, fallback: 4.0, best: 8.0, unit: 0.1, drill: Some("lasthit") },
  Lesson { id: "lane", fact: "deaths_early", higher: false, step: 0.6, fallback: 1.0, best: 0.0, unit: 1.0, drill: Some("retreat") },
  Lesson { id: "farm", fact: "souls_per_min", higher: true, step: 1.1, fallback: 1000.0, best: 1600.0, unit: 10.0, drill: Some("lasthit") },
  Lesson { id: "positioning", fact: "deaths_alone", higher: false, step: 0.6, fallback: 2.0, best: 0.0, unit: 1.0, drill: Some("retreat") },
  Lesson { id: "items", fact: "shopping_gap", higher: false, step: 0.8, fallback: 360.0, best: 180.0, unit: 30.0, drill: None },
  Lesson { id: "accuracy", fact: "accuracy", higher: true, step: 1.06, fallback: 0.52, best: 0.68, unit: 0.01, drill: Some("lasthit") },
  Lesson { id: "objectives", fact: "objective_per_min", higher: true, step: 1.2, fallback: 120.0, best: 450.0, unit: 5.0, drill: None },
  Lesson { id: "fights", fact: "damage_per_min", higher: true, step: 1.12, fallback: 700.0, best: 1500.0, unit: 10.0, drill: Some("dodge") },
];

/// Matches that must meet the goal before the lesson counts as learned.
pub const NEEDED: i64 = 2;

pub fn lesson(id: &str) -> Option<&'static Lesson> {
  LESSONS.iter().find(|l| l.id == id)
}

/// A goal a little better than the player's recent average, never past what good players do.
pub fn target(l: &Lesson, recent: &[f64]) -> f64 {
  if recent.is_empty() {
    return l.fallback;
  }
  let average = recent.iter().sum::<f64>() / recent.len() as f64;
  let units = average * l.step / l.unit;
  let raw = (if l.higher { units.ceil() } else { units.floor() }) * l.unit;
  let goal = if l.higher { raw.min(l.best) } else { raw.max(l.best) };
  (goal * 10_000.0).round() / 10_000.0
}

pub fn met(l: &Lesson, target: f64, value: f64) -> bool {
  if l.higher { value + 1e-9 >= target } else { value <= target + 1e-9 }
}

/// Next lesson: what recent matches complained about most, otherwise the first one not done.
pub fn suggest(course: &Value, recent: &[Value]) -> &'static str {
  let done = |id: &str| course["done"].as_array().is_some_and(|d| d.iter().any(|x| x["lesson"] == id));
  let mut best = (0, "");
  for l in LESSONS.iter().filter(|l| !done(l.id)) {
    let votes = recent.iter().filter(|e| e["lessons"].as_array().is_some_and(|t| t.iter().any(|x| x == l.id))).count();
    if votes > best.0 {
      best = (votes, l.id);
    }
  }
  if best.0 > 0 { best.1 } else { LESSONS.iter().find(|l| !done(l.id)).map_or(LESSONS[0].id, |l| l.id) }
}

pub fn start(course: &mut Value, l: &Lesson, recent: &[f64], after: i64) {
  course["active"] = json!({ "lesson": l.id, "fact": l.fact, "higher": l.higher, "target": target(l, recent), "after": after, "met": 0, "checks": [] });
}

/// Checks a match against the active goal. Returns the result to store with the match, if it counts.
pub fn check(course: &mut Value, report: &Value) -> Option<Value> {
  if !report["comparable"].as_bool().unwrap_or(false) || !course["active"].is_object() {
    return None;
  }
  let active = &mut course["active"];
  let l = lesson(active["lesson"].as_str()?)?;
  if int(report, "start") <= int(active, "after") {
    return None;
  }
  let id = report["matchId"].clone();
  if active["checks"].as_array()?.iter().any(|c| c["matchId"] == id) {
    return None;
  }
  let value = report["facts"].get(l.fact)?.as_f64()?;
  let goal = num(active, "target");
  let ok = met(l, goal, value);
  let result = json!({ "matchId": id, "lesson": l.id, "fact": l.fact, "higher": l.higher, "target": goal, "value": value, "met": ok });
  active["checks"].as_array_mut()?.push(result.clone());
  if ok {
    active["met"] = json!(int(active, "met") + 1);
  }
  if int(active, "met") >= NEEDED {
    let finished = json!({ "lesson": l.id, "target": goal, "at": report["start"], "tries": active["checks"].as_array()?.len() });
    match course["done"].as_array_mut() {
      Some(done) => {
        done.retain(|d| d["lesson"] != l.id);
        done.push(finished);
      }
      None => course["done"] = json!([finished]),
    }
    course["active"] = Value::Null;
  }
  Some(result)
}
