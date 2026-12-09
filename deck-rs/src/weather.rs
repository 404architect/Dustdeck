//! The weather where the user is, from Open-Meteo (free, no account, no key): shown on the
//! tablet's idle clock and on weather buttons. deck.json: "weather": {"city": "Seoul"}; the
//! city is looked up once (Open-Meteo's place search), the weather every 15 minutes, in the
//! background so the tablet's polling never waits for the network.

use crate::util;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const FRESH: Duration = Duration::from_secs(15 * 60);
/// after a failure (no internet, unknown city), wait this long before asking again
const RETRY: Duration = Duration::from_secs(2 * 60);

/// (city asked for, when, the answer)
static CACHE: Mutex<Option<(String, Instant, Value)>> = Mutex::new(None);
static BUSY: AtomicBool = AtomicBool::new(false);
/// city -> (name, latitude, longitude), so a city is looked up once
static PLACES: Mutex<Vec<(String, (String, f64, f64))>> = Mutex::new(Vec::new());

pub fn city(cfg: &Value) -> String {
    cfg.get("weather").map(|w| util::s(w, "city").trim().to_string()).unwrap_or_default()
}

/// {"ok", "name", "temp", "code", "day", "hi", "lo"}, or null when no city is set. The last
/// answer is given at once; an old one is renewed in the background.
pub fn snapshot(cfg: &Value) -> Value {
    let city = city(cfg);
    if city.is_empty() {
        return Value::Null;
    }
    let cached = CACHE.lock().unwrap().clone();
    let (value, stale) = match cached {
        Some((c, at, v)) if c == city => {
            let age = if v["ok"].as_bool() == Some(true) { FRESH } else { RETRY };
            (v, at.elapsed() > age)
        }
        _ => (Value::Null, true),
    };
    if stale {
        refresh(city);
    }
    value
}

/// Asks again now (a weather button pressed), in the background.
pub fn refresh(city: String) {
    if BUSY.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        let v = fetch(&city).unwrap_or_else(|e| {
            crate::log!("weather failed: {e}");
            json!({"ok": false, "error": e})
        });
        *CACHE.lock().unwrap() = Some((city, Instant::now(), v));
        BUSY.store(false, Ordering::SeqCst);
    });
}

fn get(url: &str) -> Result<Value, String> {
    let r = crate::net::request("GET", url, &[], None, 10)?;
    if r.status != 200 {
        return Err(crate::tr!("날씨 서버가 {}(으)로 답했어요", "The weather server answered {}", r.status));
    }
    serde_json::from_slice(&r.body).map_err(|e| e.to_string())
}

fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn place(city: &str) -> Result<(String, f64, f64), String> {
    if let Some((_, p)) = PLACES.lock().unwrap().iter().find(|(c, _)| c == city) {
        return Ok(p.clone());
    }
    let lang = crate::i18n::code();
    let found = get(&format!("https://geocoding-api.open-meteo.com/v1/search?name={}&count=1&language={lang}&format=json", encode(city)))?;
    let p = match found.get("results").and_then(|r| r.get(0)) {
        Some(r) => (
            util::s(r, "name").to_string(),
            r["latitude"].as_f64().ok_or("no latitude")?,
            r["longitude"].as_f64().ok_or("no longitude")?,
        ),
        // Open-Meteo knows many cities only by their English name (not "서울"): ask OpenStreetMap
        None => osm(city, lang).ok_or_else(|| crate::tr!("'{city}'을(를) 찾지 못했어요", "Couldn't find '{city}'"))?,
    };
    PLACES.lock().unwrap().push((city.to_string(), p.clone()));
    Ok(p)
}

/// A place by any name, from OpenStreetMap's Nominatim (one ask per city while Dustdeck runs:
/// the answer is kept in PLACES). The name stays as the user wrote it.
fn osm(city: &str, lang: &str) -> Option<(String, f64, f64)> {
    let url = format!("https://nominatim.openstreetmap.org/search?q={}&format=json&limit=1&accept-language={lang}", encode(city));
    let ua = [("User-Agent".to_string(), "Dustdeck".to_string())];
    let r = crate::net::request("GET", &url, &ua, None, 10).ok().filter(|r| r.status == 200)?;
    let v: Value = serde_json::from_slice(&r.body).ok()?;
    let first = v.get(0)?;
    let num = |k: &str| first[k].as_str().and_then(|t| t.parse::<f64>().ok());
    Some((city.to_string(), num("lat")?, num("lon")?))
}

fn fetch(city: &str) -> Result<Value, String> {
    let (name, lat, lon) = place(city)?;
    let w = get(&format!(
        "https://api.open-meteo.com/v1/forecast?latitude={lat:.3}&longitude={lon:.3}\
         &current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1"
    ))?;
    let cur = &w["current"];
    let day0 = |k: &str| w["daily"][k].get(0).and_then(Value::as_f64).map(|t| t.round() as i64);
    Ok(json!({
        "ok": true, "name": name,
        "temp": cur["temperature_2m"].as_f64().map(|t| t.round() as i64),
        "code": cur["weather_code"].as_i64(),
        "day": cur["is_day"].as_i64() != Some(0),
        "hi": day0("temperature_2m_max"), "lo": day0("temperature_2m_min"),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "asks Open-Meteo over the internet"]
    fn seoul_has_weather() {
        let v = fetch("서울").unwrap();
        eprintln!("{v}");
        assert!(v["temp"].is_i64() && v["code"].is_i64());
    }
}
