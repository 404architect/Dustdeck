//! Interface language: Korean, English, Japanese, German or Spanish, from deck.json "lang".
//! Without it the system display language decides (one we don't have -> English).
//!
//! The code carries Korean and English side by side (tr!). The other languages are files,
//! defaults/lang.*.json: { "text": { English template: its translation }, "deck": { a name in the
//! English starter deck: its translation } }. What is missing there stays English.

use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::OnceLock;

/// The languages by number: CODES[0] is Korean, CODES[1] English.
pub const CODES: [&str; 5] = ["ko", "en", "ja", "de", "es"];
const KO: u8 = 0;
const EN: u8 = 1;
const UNSET: u8 = 255;
static LANG: AtomicU8 = AtomicU8::new(UNSET);

fn known(code: &str) -> Option<u8> {
    CODES.iter().position(|c| *c == code).map(|i| i as u8)
}

#[cfg(windows)]
fn system() -> u8 {
    let id = unsafe { windows::Win32::Globalization::GetUserDefaultUILanguage() };
    // the primary language id is in the low ten bits
    match id & 0x3ff {
        0x12 => KO,
        0x11 => 2,
        0x07 => 3,
        0x0a => 4,
        _ => EN,
    }
}

/// macOS: the first of the user's preferred languages ("ko-KR", "en-US", ...), asked once.
#[cfg(not(windows))]
fn system() -> u8 {
    static SYSTEM: OnceLock<u8> = OnceLock::new();
    *SYSTEM.get_or_init(|| {
        let out = std::process::Command::new("defaults").args(["read", "-g", "AppleLanguages"]).output();
        let text = out.map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
        let first = text.lines().nth(1).unwrap_or("").trim().trim_matches(['"', ',']);
        known(first.split('-').next().unwrap_or("")).unwrap_or(EN)
    })
}

/// Called whenever deck.json is (re)loaded.
pub fn set_from(cfg: &Value) {
    let l = cfg.get("lang").and_then(Value::as_str).and_then(known).unwrap_or_else(system);
    LANG.store(l, Ordering::Relaxed);
}

fn now() -> u8 {
    let l = LANG.load(Ordering::Relaxed);
    if l == UNSET { system() } else { l }
}

pub fn ko() -> bool {
    now() == KO
}

pub fn code() -> &'static str {
    CODES[now() as usize]
}

type Words = HashMap<String, String>;

/// The word lists of a language: (texts, names in the starter deck). None for Korean and English.
fn words(lang: u8) -> Option<&'static (Words, Words)> {
    static ALL: [OnceLock<(Words, Words)>; 3] = [OnceLock::new(), OnceLock::new(), OnceLock::new()];
    const FILES: [&str; 3] = [include_str!("../defaults/lang.ja.json"), include_str!("../defaults/lang.de.json"), include_str!("../defaults/lang.es.json")];
    let i = (lang as usize).checked_sub(2)?;
    Some(ALL.get(i)?.get_or_init(|| {
        let v: Value = serde_json::from_str(FILES[i]).unwrap_or_default();
        let list = |k: &str| v[k].as_object().into_iter().flatten().filter_map(|(a, b)| Some((a.clone(), b.as_str()?.to_string()))).collect();
        (list("text"), list("deck"))
    }))
}

/// A template cut at its {holes}: the text pieces (one more than there are holes) and what stands in each hole.
fn cut(t: &str) -> (Vec<String>, Vec<&str>) {
    let (mut lits, mut holes, mut lit) = (vec![], vec![], String::new());
    let mut rest = t;
    while let Some(i) = rest.find(['{', '}']) {
        lit.push_str(&rest[..i]);
        let c = &rest[i..i + 1];
        if rest[i + 1..].starts_with(c) {
            lit.push_str(c);
            rest = &rest[i + 2..];
        } else if let Some(end) = rest[i..].find('}').filter(|_| c == "{") {
            holes.push(&rest[i + 1..i + end]);
            lits.push(std::mem::take(&mut lit));
            rest = &rest[i + end + 1..];
        } else {
            rest = &rest[i + 1..];
        }
    }
    lit.push_str(rest);
    lits.push(lit);
    (lits, holes)
}

/// `english` was made from the template `from`: the same with the template `to`, whose holes may
/// stand in another order. None where the values can't be told from the text around them.
fn refill(from: &str, english: &str, to: &str) -> Option<String> {
    let (lits, holes) = cut(from);
    let mut rest = english.strip_prefix(lits[0].as_str())?;
    let mut values: Vec<(&str, &str)> = vec![];
    for (i, h) in holes.iter().enumerate() {
        let next = lits[i + 1].as_str();
        let end = if i + 1 == holes.len() {
            rest.len().checked_sub(next.len()).filter(|e| rest.is_char_boundary(*e) && rest[*e..] == *next)?
        } else if next.is_empty() {
            return None;
        } else {
            rest.find(next)?
        };
        values.push((h, &rest[..end]));
        rest = &rest[end + next.len()..];
    }
    if holes.is_empty() && !rest.is_empty() {
        return None;
    }
    let (lits, holes) = cut(to);
    let mut out = lits[0].clone();
    for (h, lit) in holes.iter().zip(&lits[1..]) {
        let at = values.iter().position(|(k, _)| k == h)?;
        out.push_str(values.remove(at).1);
        out.push_str(lit);
    }
    values.is_empty().then_some(out)
}

/// For tr!: the finished English text in the current language, by the template it was made from.
pub fn other(template: &str, english: String) -> String {
    words(now()).and_then(|w| refill(template, &english, w.0.get(template)?)).unwrap_or(english)
}

/// One of a thing's two names, or its translation (the themes).
pub fn name(lang: &str, ko: &str, en: &str) -> String {
    match known(lang) {
        Some(KO) => ko.to_string(),
        l => l.and_then(words).and_then(|w| w.0.get(en)).map_or(en, String::as_str).to_string(),
    }
}

/// Gives the names in a deck (or a piece of one) written in English their translation.
pub fn translate_deck(v: &mut Value, lang: &str) {
    let Some((_, names)) = known(lang).and_then(words) else { return };
    match v {
        Value::Array(l) => l.iter_mut().for_each(|x| translate_deck(x, lang)),
        Value::Object(o) => {
            for (k, x) in o.iter_mut() {
                match x {
                    Value::String(s) if ["name", "label", "sub", "done", "group", "title"].contains(&k.as_str()) => {
                        if let Some(t) = names.get(s.as_str()) { *s = t.clone(); }
                    }
                    Value::String(s) if k == "lang" => *s = lang.to_string(),
                    _ => translate_deck(x, lang),
                }
            }
        }
        _ => {}
    }
}

/// The deck a new installation starts with.
pub fn starter_deck(lang: &str) -> Value {
    let text = if lang == "ko" { include_str!("../defaults/deck.ko.json") } else { include_str!("../defaults/deck.en.json") };
    let mut v = serde_json::from_str(text).unwrap_or_default();
    translate_deck(&mut v, lang);
    v
}

/// crate::tr!("한국어 {x}", "English {x}") -> String in the current language.
#[macro_export]
macro_rules! tr {
    ($ko:literal, $en:literal) => {
        if $crate::i18n::ko() { format!($ko) } else { $crate::i18n::other($en, format!($en)) }
    };
    ($ko:literal, $en:literal, $($a:tt)*) => {
        if $crate::i18n::ko() { format!($ko, $($a)*) } else { $crate::i18n::other($en, format!($en, $($a)*)) }
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refills() {
        assert_eq!(refill("Can't open {x}: {e}", "Can't open a.txt: no: such", "{e} ({x})").unwrap(), "no: such (a.txt)");
        assert_eq!(refill("{} of {}", "3 of 5", "{} von {}").unwrap(), "3 von 5");
        assert_eq!(refill("{{x}} {n:.1}", "{x} 2.5", "{n:.1} {{y}}").unwrap(), "2.5 {y}");
        assert_eq!(refill("Done", "Done", "Fertig").unwrap(), "Fertig");
        assert!(refill("{a}{b}", "12", "{b}{a}").is_none());
        assert!(refill("{a} x", "1 x", "{b} x").is_none());
    }

    /// Every translation has the holes of its English, and every deck is whole.
    #[test]
    fn files() {
        for (i, lang) in CODES.iter().enumerate().skip(2) {
            let (text, deck) = words(i as u8).unwrap();
            assert!(text.len() > 200 && deck.len() > 40, "{lang}: {} {}", text.len(), deck.len());
            for (en, t) in text {
                let (mut a, mut b) = (cut(en).1, cut(t).1);
                a.sort();
                b.sort();
                assert_eq!(a, b, "{lang}: {en}");
            }
            let (a, b) = (starter_deck("en"), starter_deck(lang));
            assert_eq!(b["lang"], **lang);
            assert_eq!(a["pages"].as_array().unwrap().len(), b["pages"].as_array().unwrap().len());
        }
    }
}
