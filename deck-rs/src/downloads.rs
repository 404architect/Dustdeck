//! Downloads in progress, for the PC status tab: files a browser is still writing in the
//! Downloads folder (Chrome / Edge / Brave ".crdownload", Firefox ".part"), with how fast they
//! grow (browsers don't say the full size anywhere readable), and Steam games being downloaded
//! or updated, with how far along (from Steam's own app manifests).

use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

/// file path -> (when, size) last time, for the speed
static LAST: Mutex<Option<HashMap<PathBuf, (Instant, u64)>>> = Mutex::new(None);

fn downloads_dir() -> Option<PathBuf> {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?;
    Some(Path::new(&home).join("Downloads"))
}

/// Browser files still being written: [{"name", "size", "speed"}] (bytes, bytes/s).
fn browser() -> Vec<Value> {
    let mut out = vec![];
    let mut last = LAST.lock().unwrap();
    let prev = last.take().unwrap_or_default();
    let mut now_seen = HashMap::new();
    let Some(dir) = downloads_dir() else { return out };
    let Ok(entries) = std::fs::read_dir(&dir) else { return out };
    for e in entries.flatten() {
        let path = e.path();
        let name = e.file_name().to_string_lossy().to_string();
        let lower = name.to_lowercase();
        let Some(real) = [".crdownload", ".part", ".partial", ".download"].iter().find_map(|x| lower.ends_with(x).then(|| &name[..name.len() - x.len()]))
        else {
            continue;
        };
        let Ok(meta) = e.metadata() else { continue };
        // a file left over from a download given up long ago isn't one in progress
        let fresh = meta.modified().ok().and_then(|m| SystemTime::now().duration_since(m).ok()).is_some_and(|age| age < Duration::from_secs(120));
        if !fresh {
            continue;
        }
        let size = meta.len();
        let t = Instant::now();
        let speed = prev.get(&path).map(|(at, was)| size.saturating_sub(*was) as f64 / t.duration_since(*at).as_secs_f64().max(0.5));
        now_seen.insert(path, (t, size));
        // Chrome names it "Unconfirmed 123456.crdownload" until the name is known
        out.push(json!({"name": real, "size": size, "speed": speed}));
    }
    *last = Some(now_seen);
    out
}

/// Steam's libraries: the install folder and any others listed in libraryfolders.vdf.
fn steam_libraries() -> Vec<PathBuf> {
    #[cfg(windows)]
    let root = {
        use windows::core::w;
        use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
        let mut buf = [0u16; 512];
        let mut n = (buf.len() * 2) as u32;
        let r = unsafe { RegGetValueW(HKEY_CURRENT_USER, w!("Software\\Valve\\Steam"), w!("SteamPath"), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr().cast()), Some(&mut n)) };
        if r.is_err() {
            return vec![];
        }
        let len = buf.iter().position(|&c| c == 0).unwrap_or(0);
        // Steam writes it with forward slashes; the shell (icons) wants backslashes
        PathBuf::from(String::from_utf16_lossy(&buf[..len]).replace('/', "\\"))
    };
    #[cfg(not(windows))]
    let root = match std::env::var_os("HOME") {
        Some(h) => Path::new(&h).join("Library/Application Support/Steam"),
        None => return vec![],
    };
    let mut libs = vec![root.clone()];
    if let Ok(vdf) = std::fs::read_to_string(root.join("steamapps").join("libraryfolders.vdf")) {
        for (k, v) in vdf_pairs(&vdf) {
            if k == "path" {
                let p = PathBuf::from(v.replace("\\\\", "\\"));
                if !libs.iter().any(|l| same_dir(l, &p)) {
                    libs.push(p);
                }
            }
        }
    }
    libs
}

fn same_dir(a: &Path, b: &Path) -> bool {
    let norm = |p: &Path| p.to_string_lossy().replace('/', "\\").trim_end_matches('\\').to_lowercase();
    norm(a) == norm(b)
}

/// The "key" "value" pairs of a Valve KeyValues file, in order (nesting ignored).
fn vdf_pairs(text: &str) -> Vec<(String, String)> {
    text.lines()
        .filter_map(|l| {
            let parts: Vec<&str> = l.split('"').collect();
            // ["\t", key, "\t\t", value, ""]
            (parts.len() >= 5).then(|| (parts[1].to_string(), parts[3].to_string()))
        })
        .collect()
}

/// Games Steam is downloading or updating: [{"name", "done", "total", "running"}] (bytes).
fn steam() -> Vec<Value> {
    let mut out = vec![];
    for lib in steam_libraries() {
        let Ok(entries) = std::fs::read_dir(lib.join("steamapps")) else { continue };
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if !(name.starts_with("appmanifest_") && name.ends_with(".acf")) {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(e.path()) else { continue };
            let kv: HashMap<String, String> = vdf_pairs(&text).into_iter().collect();
            let num = |k: &str| kv.get(k).and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
            let flags = num("StateFlags");
            let (done, total) = (num("BytesDownloaded"), num("BytesToDownload"));
            // 2: an update is needed, 1024: it is running. One needed but never started (queued
            // until the game is played) is left out; one paused halfway stays.
            let running = flags & 1024 != 0;
            if flags & (2 | 1024) != 0 && total > 0 && done < total && (running || done > 0) {
                out.push(json!({"name": kv.get("name").cloned().unwrap_or_default(), "done": done, "total": total,
                                "running": running}));
            }
        }
    }
    out
}

/// Installed Steam games, by name: [{"appid", "name"}] (Steam's own redistributables left out).
pub fn steam_games() -> Vec<Value> {
    let mut out: Vec<(String, String)> = vec![];
    for lib in steam_libraries() {
        let Ok(entries) = std::fs::read_dir(lib.join("steamapps")) else { continue };
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if !(name.starts_with("appmanifest_") && name.ends_with(".acf")) {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(e.path()) else { continue };
            let kv: HashMap<String, String> = vdf_pairs(&text).into_iter().collect();
            let (Some(id), Some(n)) = (kv.get("appid"), kv.get("name")) else { continue };
            let installed = kv.get("StateFlags").and_then(|f| f.parse::<u64>().ok()).is_some_and(|f| f & 4 != 0);
            if installed && id != "228980" && !out.iter().any(|(i, _)| i == id) {
                out.push((id.clone(), n.clone()));
            }
        }
    }
    out.sort_by_key(|(_, n)| n.to_lowercase());
    out.into_iter().map(|(appid, name)| json!({"appid": appid, "name": name})).collect()
}

/// The picture for a game's button: the icon Steam keeps for desktop shortcuts (an .ico up to
/// 256 px, named like the small icon in Steam's library cache) when there is one, otherwise the
/// game's own program: the biggest .exe in its folder that isn't an installer or crash reporter.
pub fn steam_icon(appid: &str) -> Option<String> {
    if appid.is_empty() || !appid.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let libs = steam_libraries();
    let root = libs.first()?;
    let ico = std::fs::read_dir(root.join("appcache").join("librarycache").join(appid)).ok().and_then(|cache| {
        cache.flatten().find_map(|e| {
            let n = e.file_name().to_string_lossy().to_string();
            let hash = n.strip_suffix(".jpg").filter(|h| h.len() == 40 && h.chars().all(|c| c.is_ascii_hexdigit()))?;
            let ico = root.join("steam").join("games").join(format!("{hash}.ico"));
            ico.exists().then(|| ico.to_string_lossy().into_owned())
        })
    });
    ico.or_else(|| {
        let apps = libs.iter().map(|l| l.join("steamapps"));
        let (apps, kv) = apps.into_iter().find_map(|a| {
            let text = std::fs::read_to_string(a.join(format!("appmanifest_{appid}.acf"))).ok()?;
            Some((a, vdf_pairs(&text).into_iter().collect::<HashMap<_, _>>()))
        })?;
        let dir = apps.join("common").join(kv.get("installdir")?);
        let mut best: Option<(u64, PathBuf)> = None;
        fn look(d: &Path, best: &mut Option<(u64, PathBuf)>) {
            for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
                let n = e.file_name().to_string_lossy().to_lowercase();
                let skip = ["unins", "crash", "redist", "setup", "vc_", "dxsetup", "report", "helper", "update"];
                if !n.ends_with(".exe") || skip.iter().any(|k| n.contains(k)) {
                    continue;
                }
                let size = e.metadata().map(|m| m.len()).unwrap_or(0);
                if best.as_ref().is_none_or(|(b, _)| size > *b) {
                    *best = Some((size, e.path()));
                }
            }
        }
        look(&dir, &mut best);
        if best.is_none() {
            // games that keep the program one folder down (bind, Binaries\Win64...)
            for e in std::fs::read_dir(&dir).into_iter().flatten().flatten().filter(|e| e.path().is_dir()) {
                look(&e.path(), &mut best);
                for e2 in std::fs::read_dir(e.path()).into_iter().flatten().flatten().filter(|e| e.path().is_dir()) {
                    look(&e2.path(), &mut best);
                }
            }
        }
        best.map(|(_, p)| p.to_string_lossy().into_owned())
    })
}

/// {"files": [...], "steam": [...]}
pub fn snapshot() -> Value {
    json!({"files": browser(), "steam": steam()})
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_vdf_pairs() {
        let t = "\"AppState\"\n{\n\t\"appid\"\t\t\"227260\"\n\t\"name\"\t\t\"Display Fusion\"\n}";
        assert_eq!(vdf_pairs(t), vec![("appid".into(), "227260".into()), ("name".into(), "Display Fusion".into())]);
    }

    #[test]
    #[ignore = "reads this PC's Downloads folder and Steam"]
    fn shows_this_pc() {
        eprintln!("libraries {:?}", steam_libraries());
        eprintln!("{}", snapshot());
        let games = steam_games();
        eprintln!("games {games:?}");
        for g in &games {
            eprintln!("{} icon {:?}", g["name"], steam_icon(g["appid"].as_str().unwrap()));
        }
        let first = games.first().expect("Steam games on this PC");
        let png = crate::appicon::extract(&steam_icon(first["appid"].as_str().unwrap()).unwrap()).unwrap();
        assert!(png.len() > 500);
    }
}
