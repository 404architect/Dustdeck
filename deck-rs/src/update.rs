//! New version notice. Once a day (and shortly after start) asks GitHub for the latest release;
//! when it is newer than this build, the tray says so once and offers the download page, and
//! the editor and the tablet show it. Nothing is downloaded or replaced: the user does that.
//! Off with deck.json "updateCheck": false, and always off in the Store package (the Store updates it).

use crate::util;
use serde_json::{json, Value};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const REPO: &str = "404architect/dustdeck";

/// The newer release, if there is one: (version, page).
static NEWER: Mutex<Option<(String, String)>> = Mutex::new(None);

fn on(cfg: &Value) -> bool {
    !util::packaged() && cfg.get("updateCheck").and_then(Value::as_bool) != Some(false)
}

fn enabled() -> bool {
    util::load_config().map(|(c, _)| on(&c)).unwrap_or(true)
}

/// {"version": "2.0.8", "url": "..."} or null, for the editor and the tablet.
pub fn available(cfg: &Value) -> Value {
    if !on(cfg) {
        return Value::Null;
    }
    match &*NEWER.lock().unwrap() {
        Some((v, u)) => json!({"version": v, "url": u}),
        None => Value::Null,
    }
}

/// The download page of the newer version (the tray menu's line), if there is one and checking is on.
pub fn newer() -> Option<(String, String)> {
    if !enabled() {
        return None;
    }
    NEWER.lock().unwrap().clone()
}

pub fn start() {
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_secs(20));
        let mut last: Option<Instant> = None;
        let mut told = String::new();
        loop {
            if enabled() && last.is_none_or(|t| t.elapsed() >= Duration::from_secs(24 * 3600)) {
                last = Some(Instant::now());
                match check() {
                    Ok(Some((v, url))) => {
                        if v != told {
                            crate::log!("new version {v}: {url}");
                            crate::tray::balloon_link(
                                &crate::tr!("Dustdeck {v}이 나왔어요", "Dustdeck {v} is out"),
                                &crate::tr!("눌러서 다운로드 페이지를 여세요", "Click to open the download page"),
                                &url,
                            );
                            told = v.clone();
                        }
                        *NEWER.lock().unwrap() = Some((v, url));
                    }
                    Ok(None) => *NEWER.lock().unwrap() = None,
                    Err(e) => {
                        crate::log!("update check failed: {e}");
                        last = Some(Instant::now() - Duration::from_secs(23 * 3600)); // try again in an hour
                    }
                }
            }
            // short naps, so turning the check back on is noticed soon
            std::thread::sleep(Duration::from_secs(600));
        }
    });
}

/// "v2.0.8" -> [2, 0, 8]
fn parts(v: &str) -> Vec<u32> {
    v.trim_start_matches(['v', 'V']).split('.').map(|p| p.trim().parse().unwrap_or(0)).collect()
}

/// The latest release when it is newer than this build.
fn check() -> Result<Option<(String, String)>, String> {
    let body = get("api.github.com", &format!("/repos/{REPO}/releases/latest"))?;
    let v: Value = serde_json::from_slice(&body).map_err(|e| format!("bad reply: {e}"))?;
    let tag = v.get("tag_name").and_then(Value::as_str).ok_or("no tag_name in reply")?;
    let page = format!("https://github.com/{REPO}/releases/");
    let url = v.get("html_url").and_then(Value::as_str).filter(|u| u.starts_with(&page)).unwrap_or(&page).to_string();
    let latest = tag.trim_start_matches(['v', 'V']).to_string();
    Ok((parts(&latest) > parts(env!("CARGO_PKG_VERSION"))).then_some((latest, url)))
}

fn get(host: &str, path: &str) -> Result<Vec<u8>, String> {
    let headers = [("Accept".to_string(), "application/vnd.github+json".to_string())];
    let r = crate::net::request("GET", &format!("https://{host}{path}"), &headers, None, 15)?;
    if r.status != 200 {
        return Err(format!("GitHub answered {}", r.status));
    }
    Ok(r.body)
}
