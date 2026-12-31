//! Files in the folder the user granted, and small state in plugin storage.
use dmm_plugin_sdk::{Host, PluginError, Value, api, json};

pub const HISTORY: &str = "history.json";
pub const MAX_HISTORY: usize = 1000;
const CHUNK: u64 = 1024 * 1024;

pub fn read_text(host: &mut impl Host, path: &str) -> Result<Option<String>, PluginError> {
  if !api::files_info(host, Some(path))?.exists {
    return Ok(None);
  }
  let (mut text, mut offset) = (String::new(), 0);
  loop {
    let chunk = api::files_read(host, Some(path), offset, Some(CHUNK), api::Encoding::Utf8)?;
    offset += chunk.data.len() as u64;
    let empty = chunk.data.is_empty();
    text.push_str(&chunk.data);
    if chunk.eof || empty {
      return Ok(Some(text));
    }
  }
}

pub fn read_json(host: &mut impl Host, path: &str) -> Result<Option<Value>, PluginError> {
  let Some(text) = read_text(host, path)? else { return Ok(None) };
  // Editors and PowerShell may leave a byte order mark.
  serde_json::from_str(text.trim_start_matches('\u{feff}')).map(Some)
    .map_err(|e| PluginError::new("damaged_file", format!("{path}: {e}")))
}

pub fn write_json(host: &mut impl Host, path: &str, value: &Value) -> Result<(), PluginError> {
  api::files_write(host, Some(path), &value.to_string(), api::Encoding::Utf8)?;
  Ok(())
}

pub fn match_path(id: u64) -> String {
  format!("matches/{id}.json")
}

/// The saved list, newest first. A damaged list is set aside and rebuilt from the saved matches.
pub fn history(host: &mut impl Host) -> Result<Vec<Value>, PluginError> {
  match read_json(host, HISTORY) {
    Ok(Some(v)) if v["matches"].is_array() => Ok(v["matches"].as_array().cloned().unwrap_or_default()),
    Ok(None) => rebuild(host),
    Ok(Some(_)) => set_aside(host),
    Err(e) if e.code == "damaged_file" => set_aside(host),
    Err(e) => Err(e),
  }
}

fn set_aside(host: &mut impl Host) -> Result<Vec<Value>, PluginError> {
  if let Some(text) = read_text(host, HISTORY)? {
    api::files_write(host, Some("history.broken.json"), &text, api::Encoding::Utf8)?;
  }
  let list = rebuild(host)?;
  save_history(host, &list)?;
  Ok(list)
}

fn rebuild(host: &mut impl Host) -> Result<Vec<Value>, PluginError> {
  if !api::files_info(host, Some("matches"))?.exists {
    return Ok(Vec::new());
  }
  let mut names: Vec<String> = api::files_list(host, Some("matches"))?.entries.into_iter().map(|e| e.name).collect();
  names.sort_by_key(|n| std::cmp::Reverse(n.trim_end_matches(".json").parse::<u64>().unwrap_or(0)));
  let mut list = Vec::new();
  // Two host calls per file, and the host allows 256 in one command.
  for name in names.iter().take(100) {
    if let Ok(Some(report)) = read_json(host, &format!("matches/{name}")) && report["matchId"].is_u64() {
      list.push(entry(&report));
    }
  }
  Ok(list)
}

pub fn save_history(host: &mut impl Host, list: &[Value]) -> Result<(), PluginError> {
  write_json(host, HISTORY, &json!({ "version": 1, "matches": list }))
}

/// Line in the list for a fully saved match.
pub fn entry(report: &Value) -> Value {
  let lessons: Vec<&Value> = report["tips"].as_array().map(|t| t.iter().map(|x| &x["lesson"]).collect()).unwrap_or_default();
  json!({
    "id": report["matchId"], "start": report["start"], "duration": report["duration"], "hero": report["hero"], "won": report["won"],
    "k": report["k"], "d": report["d"], "a": report["a"], "souls": report["souls"], "gameMode": report["gameMode"],
    "saved": true, "comparable": report["comparable"], "facts": report["facts"], "lessons": lessons, "goal": report["goal"],
  })
}

pub fn upsert(list: &mut Vec<Value>, item: Value) {
  let id = item["id"].clone();
  match list.iter_mut().find(|m| m["id"] == id) {
    Some(old) => *old = item,
    None => list.push(item),
  }
  list.sort_by_key(|m| std::cmp::Reverse(m["start"].as_i64().unwrap_or(0)));
  list.truncate(MAX_HISTORY);
}

pub fn state(host: &mut impl Host, key: &str) -> Result<Value, PluginError> {
  Ok(api::storage_get(host, key)?.unwrap_or(Value::Null))
}
