//! The big icon collections: Microsoft's Fluent UI System Icons (outline "fl:name" and filled
//! "ff:name") and Fluent Emoji in color ("em:name"), Tabler Icons (lines "tl:name", filled
//! "tf:name") and Phosphor's two-tone icons ("pd:name"), all MIT. They ship as text files in
//! web/, one icon per line, and stay on the PC: the editor loads them when its icon list is
//! opened, and the tablet only gets the drawings its deck uses (public_deck's "icons").
//!
//!   icons-fluent.txt  name \t Korean words \t size \t outline path \t size \t filled path
//!   icons-tabler.txt  the same; its outlines are lines to stroke, not shapes to fill
//!   icons-duotone.txt name \t words \t size \t the pale shape's path \t path
//!   icons-emoji.txt   name \t Korean and English words \t size \t SVG body

use crate::util;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::sync::Mutex;

/// Each collection: its name, its file, and what its icons' names start with.
pub const FILES: [(&str, &str, &[&str]); 4] = [
    ("fluent", "icons-fluent.txt", &["fl", "ff"]),
    ("tabler", "icons-tabler.txt", &["tl", "tf"]),
    ("duotone", "icons-duotone.txt", &["pd"]),
    ("emoji", "icons-emoji.txt", &["em"]),
];

pub fn read(kind: &str) -> Option<Vec<u8>> {
    let (_, file, _) = FILES.iter().find(|f| f.0 == kind)?;
    std::fs::read(util::web_dir().join(file)).ok()
}

fn is_in(icon: &str, prefixes: &[&str]) -> bool {
    icon.split_once(':').is_some_and(|(p, _)| prefixes.contains(&p))
}

fn is_pack(icon: &str) -> bool {
    FILES.iter().any(|f| is_in(icon, f.2))
}

/// Drawings looked up so far (None: no such icon), so the files are read once per new icon.
static KNOWN: Mutex<Option<HashMap<String, Option<Value>>>> = Mutex::new(None);

/// {"fl:home": {"v": 24, "d": path}, "em:apple": {"v": 32, "b": svg}} for every icon named in `v`;
/// "l" instead of "d" is a path to stroke, and "t" beside "d" the pale shape under it.
pub fn used(v: &Value) -> Value {
    fn walk(v: &Value, out: &mut Vec<String>) {
        match v {
            Value::Object(m) => m.iter().for_each(|(k, x)| match x.as_str() {
                Some(s) if k == "icon" && is_pack(s) => {
                    if !out.iter().any(|o| o == s) {
                        out.push(s.to_string());
                    }
                }
                _ => walk(x, out),
            }),
            Value::Array(a) => a.iter().for_each(|x| walk(x, out)),
            _ => {}
        }
    }
    let mut names = vec![];
    walk(v, &mut names);
    let mut guard = KNOWN.lock().unwrap();
    let known = guard.get_or_insert_with(HashMap::new);
    for (kind, _, prefixes) in FILES {
        let want: Vec<&String> = names.iter().filter(|n| is_in(n, prefixes) && !known.contains_key(*n)).collect();
        if want.is_empty() {
            continue;
        }
        let text = read(kind).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
        let mut found: HashMap<String, Option<Value>> = want.iter().map(|n| (n.to_string(), None)).collect();
        for line in text.lines() {
            let mut f = line.split('\t');
            let name = f.next().unwrap_or("");
            for n in want.iter().filter(|n| &n[3..] == name) {
                found.insert(n.to_string(), drawing(&n[..2], line));
            }
        }
        known.extend(found);
    }
    let mut out = Map::new();
    for n in names {
        if let Some(Some(d)) = known.get(&n) {
            out.insert(n, d.clone());
        }
    }
    Value::Object(out)
}

fn drawing(kind: &str, line: &str) -> Option<Value> {
    let f: Vec<&str> = line.split('\t').collect();
    if kind == "pd" {
        return Some(json!({"v": f.get(2)?.parse::<u32>().unwrap_or(256), "t": f.get(3)?, "d": f.get(4)?}));
    }
    let (size, body, key) = match kind {
        "em" => (f.get(2)?, f.get(3)?, "b"),
        "ff" | "tf" => (f.get(4)?, f.get(5)?, "d"),
        "tl" => (f.get(2)?, f.get(3)?, "l"),
        _ => (f.get(2)?, f.get(3)?, "d"),
    };
    (!body.is_empty()).then(|| json!({"v": size.parse::<u32>().unwrap_or(24), key: body}))
}

/// Icon names for a word (Korean or English), for the command line.
#[allow(dead_code)] // the CLI's
pub fn search(q: &str, limit: usize) -> Vec<String> {
    let q = q.trim().to_lowercase();
    let dashed = q.replace(' ', "-"); // names are arrow-left
    let mut hits: Vec<(u8, String)> = vec![];
    for (kind, _, prefixes) in FILES {
        let text = read(kind).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
        for line in text.lines() {
            let f: Vec<&str> = line.split('\t').collect();
            let (name, words) = (f[0], f.get(1).copied().unwrap_or("").to_lowercase());
            let rank = if name == dashed { 0 } else if words.split(',').any(|w| w == q) { 1 } else if name.contains(&dashed) { 2 } else if words.contains(&q) { 3 } else { continue };
            for p in prefixes {
                if drawing(p, line).is_some() {
                    hits.push((rank, format!("{p}:{name}")));
                }
            }
        }
    }
    hits.sort_by_key(|h| h.0);
    hits.into_iter().take(limit).map(|h| h.1).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_and_draws() {
        let v = used(&json!([{"icon": "fl:home"}, {"icon": "ff:home"}, {"icon": "em:alarm-clock"}, {"icon": "em:nope"}, {"icon": "play"},
            {"icon": "tl:coffee"}, {"icon": "tf:heart"}, {"icon": "pd:coffee"}, {"icon": "tl:nope"}]));
        assert_eq!(v.as_object().unwrap().len(), 6);
        assert!(v["tl:coffee"]["l"].is_string() && v["tf:heart"]["d"].is_string() && v["pd:coffee"]["t"].is_string() && v["pd:coffee"]["d"].is_string());
        assert!(v["fl:home"]["d"].as_str().unwrap().starts_with('M') && v["em:alarm-clock"]["b"].as_str().unwrap().contains("<path"));
        assert!(search("마이크", 50).iter().any(|n| n == "fl:mic"));
        assert!(search("arrow left", 50).iter().any(|n| n == "fl:arrow-left"));
        assert!(search("시계", 200).iter().any(|n| n == "em:alarm-clock"));
    }
}
