//! Interface language: Korean or English, from deck.json "lang" ("ko" / "en").
//! Without it the system display language decides (Korean -> ko, anything else -> en).

use serde_json::Value;
use std::sync::atomic::{AtomicU8, Ordering};

const UNSET: u8 = 0;
const KO: u8 = 1;
const EN: u8 = 2;
static LANG: AtomicU8 = AtomicU8::new(UNSET);

#[cfg(windows)]
fn system() -> u8 {
    // primary language id 0x12 is Korean
    let id = unsafe { windows::Win32::Globalization::GetUserDefaultUILanguage() };
    if id & 0x3ff == 0x12 { KO } else { EN }
}

/// macOS: the first of the user's preferred languages ("ko-KR", "en-US", ...), asked once.
#[cfg(not(windows))]
fn system() -> u8 {
    static SYSTEM: std::sync::OnceLock<u8> = std::sync::OnceLock::new();
    *SYSTEM.get_or_init(|| {
        let out = std::process::Command::new("defaults").args(["read", "-g", "AppleLanguages"]).output();
        let text = out.map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
        let first = text.lines().nth(1).unwrap_or("").trim().trim_matches(['"', ',']);
        if first.starts_with("ko") { KO } else { EN }
    })
}

/// Called whenever deck.json is (re)loaded.
pub fn set_from(cfg: &Value) {
    let l = match cfg.get("lang").and_then(Value::as_str) {
        Some("ko") => KO,
        Some("en") => EN,
        _ => system(),
    };
    LANG.store(l, Ordering::Relaxed);
}

pub fn en() -> bool {
    let l = LANG.load(Ordering::Relaxed);
    (if l == UNSET { system() } else { l }) == EN
}

pub fn code() -> &'static str {
    if en() { "en" } else { "ko" }
}

/// crate::tr!("한국어 {x}", "English {x}") -> String in the current language.
#[macro_export]
macro_rules! tr {
    ($ko:literal, $en:literal) => {
        if $crate::i18n::en() { format!($en) } else { format!($ko) }
    };
    ($ko:literal, $en:literal, $($a:tt)*) => {
        if $crate::i18n::en() { format!($en, $($a)*) } else { format!($ko, $($a)*) }
    };
}
