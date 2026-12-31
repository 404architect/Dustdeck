//! PC-only editor helpers (Start menu apps, saving deck.json and icons) and the browser
//! bookmarks, which both the editor and the tablet's bookmark list use.

use crate::actions::shell_open;
use crate::util::{self, OrMsg, Res};
use serde_json::{json, Value};
use std::fs;
use std::sync::Mutex;
use std::time::Instant;

// ---------------------------------------------------------------- Start menu apps

static APPS: Mutex<Option<(Instant, Value)>> = Mutex::new(None);

/// Everything in the Start menu, including Store apps like Spotify, as {name, id}.
#[cfg(windows)]
pub fn start_apps() -> Res<Value> {
    if let Some((t, v)) = APPS.lock().unwrap().as_ref() {
        if t.elapsed().as_secs() < 300 {
            return Ok(v.clone());
        }
    }
    use std::os::windows::process::CommandExt;
    let ps = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress";
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-Command", ps])
        .creation_flags(0x0800_0000)
        .output()
        .msg()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let data: Value = serde_json::from_str(text.trim().trim_start_matches('\u{feff}')).unwrap_or(json!([]));
    let list = if data.is_object() { vec![data] } else { data.as_array().cloned().unwrap_or_default() };
    let mut apps: Vec<Value> = list
        .iter()
        .filter(|a| !util::s(a, "Name").is_empty())
        .map(|a| json!({"name": util::s(a, "Name"), "id": util::s(a, "AppID")}))
        .collect();
    apps.sort_by_key(|a| util::s(a, "name").to_lowercase());
    let v = Value::Array(apps);
    *APPS.lock().unwrap() = Some((Instant::now(), v.clone()));
    Ok(v)
}

/// macOS: the .app bundles in the Applications folders, as {name, id} with the path as id
/// (shell_open starts it with `open`).
#[cfg(not(windows))]
pub fn start_apps() -> Res<Value> {
    let mut dirs = vec![std::path::PathBuf::from("/Applications"), "/System/Applications".into(), "/System/Applications/Utilities".into(), "/Applications/Utilities".into()];
    if let Some(home) = std::env::var_os("HOME") {
        dirs.push(std::path::Path::new(&home).join("Applications"));
    }
    let mut apps: Vec<Value> = vec![];
    for d in dirs {
        for e in fs::read_dir(d).into_iter().flatten().flatten() {
            let p = e.path();
            if p.extension().is_some_and(|x| x == "app") {
                let name = p.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                apps.push(json!({"name": name, "id": p.to_string_lossy()}));
            }
        }
    }
    apps.sort_by_key(|a| util::s(a, "name").to_lowercase());
    Ok(Value::Array(apps))
}

// ---------------------------------------------------------------- bookmarks

const BOOKMARK_ROOTS: [(&str, &str, &str); 4] = [
    ("Chrome", r"%LOCALAPPDATA%\Google\Chrome\User Data", "chrome.exe"),
    ("Brave", r"%LOCALAPPDATA%\BraveSoftware\Brave-Browser\User Data", "brave.exe"),
    ("Edge", r"%LOCALAPPDATA%\Microsoft\Edge\User Data", "msedge.exe"),
    ("Whale", r"%LOCALAPPDATA%\Naver\Naver Whale\User Data", "whale.exe"),
];

pub struct Bookmark {
    pub id: String,
    pub browser: String, // "Chrome" or "Chrome (Profile 1)"
    pub folder: String,
    pub name: String,
    pub url: String,
    /// which root it lives under: "bar" (bookmark bar), "other", "synced" (mobile)
    pub root: &'static str,
    exe: &'static str,
    profile: String,
    /// the profile folder, where the browser keeps its Favicons database
    dir: std::path::PathBuf,
}

fn walk(node: &Value, folder: &str, out: &mut Vec<(String, String, String)>) {
    if util::s(node, "type") == "url" {
        let url = util::s(node, "url");
        if url.starts_with("http://") || url.starts_with("https://") {
            out.push((folder.to_string(), util::s(node, "name").to_string(), url.to_string()));
        }
        return;
    }
    let here = if folder.is_empty() { util::s(node, "name").to_string() } else { format!("{folder} / {}", util::s(node, "name")) };
    for c in node.get("children").and_then(Value::as_array).into_iter().flatten() {
        walk(c, &here, out);
    }
}

/// One browser profile that has a Bookmarks file. `key` is what each Bookmark.browser holds;
/// `title` is what the tablet shows ("Brave", or "Edge · 회사" when a browser has several profiles).
pub struct Profile {
    pub key: String,
    pub title: String,
    pub count: usize,
}

/// Profile names the user gave in the browser ("Profile 2" -> "회사"), from its Local State file.
fn profile_names(root: &std::path::Path) -> std::collections::HashMap<String, String> {
    let text = fs::read_to_string(root.join("Local State")).unwrap_or_default();
    let data: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    data.pointer("/profile/info_cache")
        .and_then(Value::as_object)
        .map(|m| m.iter().map(|(k, v)| (k.clone(), util::s(v, "name").to_string())).collect())
        .unwrap_or_default()
}

/// Bookmarks kept on this PC, and (newer Chrome) those of the signed-in Google account.
const FILES: [&str; 2] = ["Bookmarks", "AccountBookmarks"];

/// Bookmarks from the Chromium browsers' local Bookmarks files, read on this PC only.
pub fn read_all() -> (Vec<Profile>, Vec<Bookmark>) {
    let (mut profiles_out, mut all) = (vec![], vec![]);
    for (browser, root, exe) in BOOKMARK_ROOTS {
        let root = std::path::PathBuf::from(util::expand_env(root));
        let root_dir = root.clone();
        let Ok(rd) = fs::read_dir(&root) else { continue };
        let mut profiles: Vec<String> = rd
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|p| (p == "Default" || p.starts_with("Profile ")) && FILES.iter().any(|f| root.join(p).join(f).is_file()))
            .collect();
        profiles.sort();
        let names = profile_names(&root);
        let several = profiles.len() > 1;
        for prof in profiles {
            let label = if prof == "Default" { browser.to_string() } else { format!("{browser} ({prof})") };
            let shown = names.get(&prof).filter(|n| !n.is_empty()).cloned().unwrap_or_else(|| prof.clone());
            let title = if several { format!("{browser} · {shown}") } else { browser.to_string() };
            let before = all.len();
            let mut ids = std::collections::HashSet::new();
            for file in FILES {
                // a bookmark in both files (local and account) is listed once; repeats within one file stay
                ids.extend(all[before..].iter().map(|b: &Bookmark| b.id.clone()));
                let seen = ids.clone();
                let Ok(text) = fs::read_to_string(root.join(&prof).join(file)) else { continue };
                let Ok(data) = serde_json::from_str::<Value>(&text) else { continue };
                for (key, root) in [("bookmark_bar", "bar"), ("other", "other"), ("synced", "synced")] {
                    let Some(r) = data.get("roots").and_then(|r| r.get(key)) else { continue };
                    let mut found = vec![];
                    walk(r, "", &mut found);
                    for (folder, name, url) in found {
                        let id = util::md5_hex(format!("{label}\n{url}").as_bytes())[..12].to_string();
                        if !seen.contains(&id) {
                            all.push(Bookmark { id, browser: label.clone(), folder, name, url, root, exe, profile: prof.clone(), dir: root_dir.join(&prof) });
                        }
                    }
                }
            }
            profiles_out.push(Profile { key: label, title, count: all.len() - before });
        }
    }
    (profiles_out, all)
}

/// The tablet asks for one icon per row, so the parsed files are kept for a minute.
static CACHE: Mutex<Option<(Instant, std::sync::Arc<(Vec<Profile>, Vec<Bookmark>)>)>> = Mutex::new(None);

fn cached() -> std::sync::Arc<(Vec<Profile>, Vec<Bookmark>)> {
    let mut c = CACHE.lock().unwrap();
    if let Some((t, v)) = c.as_ref() {
        if t.elapsed().as_secs() < 60 {
            return v.clone();
        }
    }
    let v = std::sync::Arc::new(read_all());
    *c = Some((Instant::now(), v.clone()));
    v
}

pub fn bookmarks() -> Vec<Bookmark> {
    read_all().1
}

// ---------------------------------------------------------------- favicons

/// The browser keeps the site icons it has seen in its profile's Favicons database (SQLite).
/// It is open while the browser runs, so a copy in the temp folder is read, refreshed every 5 min.
fn favicon_db(dir: &std::path::Path) -> Option<std::path::PathBuf> {
    let src = dir.join("Favicons");
    let name = format!("dustdeck-favicons-{}.db", &util::md5_hex(src.to_string_lossy().as_bytes())[..10]);
    let dst = std::env::temp_dir().join(name);
    let fresh = fs::metadata(&dst).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|e| e.as_secs() < 300);
    if !fresh {
        let tmp = dst.with_extension("tmp");
        fs::copy(&src, &tmp).ok()?;
        fs::rename(&tmp, &dst).ok()?;
        let wal = std::path::PathBuf::from(format!("{}-wal", src.display()));
        let dst_wal = std::path::PathBuf::from(format!("{}-wal", dst.display()));
        let _ = if wal.is_file() { fs::copy(&wal, &dst_wal).map(|_| ()) } else { fs::remove_file(&dst_wal) };
    }
    Some(dst)
}

fn open_db(path: &std::path::Path) -> Option<rusqlite::Connection> {
    rusqlite::Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).ok()
}

/// Pages that have an icon, so the tablet only asks for those.
fn favicon_pages(dir: &std::path::Path) -> std::collections::HashSet<String> {
    let Some(db) = favicon_db(dir).and_then(|p| open_db(&p)) else { return Default::default() };
    let Ok(mut st) = db.prepare("SELECT DISTINCT page_url FROM icon_mapping") else { return Default::default() };
    st.query_map([], |r| r.get::<_, String>(0)).map(|rows| rows.flatten().collect()).unwrap_or_default()
}

/// The icon of one bookmark as PNG, the size closest to 32 px.
pub fn favicon(id: &str) -> Option<Vec<u8>> {
    let all = cached();
    let b = all.1.iter().find(|b| b.id == id)?;
    let db = open_db(&favicon_db(&b.dir)?)?;
    db.query_row(
        "SELECT b.image_data FROM icon_mapping m JOIN favicon_bitmaps b ON b.icon_id = m.icon_id \n         WHERE m.page_url = ?1 AND length(b.image_data) > 0 ORDER BY b.width < 32, abs(b.width - 32) LIMIT 1",
        [&b.url],
        |r| r.get::<_, Vec<u8>>(0),
    )
    .ok()
    .filter(|d| d.starts_with(b"\x89PNG"))
}

/// Editor: every browser profile with a Bookmarks file, to pick from.
pub fn profiles_json() -> Value {
    Value::Array(read_all().0.into_iter().map(|p| json!({"key": p.key, "title": p.title, "count": p.count})).collect())
}

/// Editor list: everything, with full URLs (PC only).
pub fn bookmarks_json() -> Value {
    Value::Array(
        bookmarks()
            .into_iter()
            .map(|b| json!({"browser": b.browser, "folder": b.folder, "name": b.name, "url": b.url}))
            .collect(),
    )
}

/// Tablet list: names, folders and site names, opened by id so the tablet can't open arbitrary URLs.
/// `path` is the folder below the root ("" = directly on the bookmark bar).
/// Only the profiles picked in the editor (the bookmarks page's "browsers" list) are sent;
/// with none picked, every profile that has bookmarks.
pub fn bookmarks_for_tablet(cfg: &Value) -> Value {
    let picked: Vec<String> = cfg
        .get("pages")
        .and_then(Value::as_array)
        .and_then(|pages| pages.iter().find(|p| p.get("browsers").is_some()))
        .and_then(|p| p.get("browsers"))
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).map(String::from).collect())
        .unwrap_or_default();
    let data = cached();
    let (profiles, all) = (&data.0, &data.1);
    let shown = |key: &str, count: usize| if picked.is_empty() { count > 0 } else { picked.iter().any(|p| p == key) };
    let mut browsers: Vec<Value> = profiles
        .iter()
        .filter(|p| shown(&p.key, p.count))
        .map(|p| json!({"key": p.key, "title": p.title, "count": p.count}))
        .collect();
    // keep the order the user picked them in
    browsers.sort_by_key(|b| picked.iter().position(|p| b["key"] == p.as_str()).unwrap_or(usize::MAX));
    let keys: Vec<String> = browsers.iter().map(|b| util::s(b, "key").to_string()).collect();
    let mut icons: std::collections::HashMap<&std::path::Path, std::collections::HashSet<String>> = Default::default();
    let items: Vec<Value> = all
        .iter()
        .filter(|b| keys.contains(&b.browser))
        .map(|b| {
            let has_icon = icons.entry(&b.dir).or_insert_with(|| favicon_pages(&b.dir)).contains(&b.url);
            let host = b.url.split("://").nth(1).unwrap_or("").split('/').next().unwrap_or("").trim_start_matches("www.").to_string();
            let path = b.folder.split_once(" / ").map(|(_, rest)| rest.to_string()).unwrap_or_default();
            json!({"id": b.id, "browser": b.browser, "root": b.root, "path": path, "icon": has_icon,
                   "name": if b.name.is_empty() { host.clone() } else { b.name.clone() }, "host": host})
        })
        .collect();
    json!({"ok": true, "browsers": browsers, "items": items})
}

/// Opens a bookmark in the browser (and profile) it came from.
pub fn open_bookmark(id: &str) -> Res<()> {
    let b = bookmarks().into_iter().find(|b| b.id == id).ok_or_else(|| crate::tr!("그 즐겨찾기를 찾지 못했어요", "Couldn't find that bookmark"))?;
    let params = format!("--profile-directory=\"{}\" \"{}\"", b.profile, b.url);
    shell_open(b.exe, Some(&params)).or_else(|_| shell_open(&b.url, None))
}

// ---------------------------------------------------------------- automatic backups

// Before a save changes deck.json, the old file goes to backups/deck-YYYYMMDD-HHMMSS.json: at most
// one every few minutes, but always when pages or menus are about to disappear. The newest
// BACKUP_KEEP are kept; the editor's 백업 tab lists them and puts one back.
const BACKUP_EVERY: u64 = 5 * 60;
const BACKUP_KEEP: usize = 100;

fn backup_dir() -> std::path::PathBuf {
    util::path("backups")
}

fn backup_name_ok(n: &str) -> bool {
    n.len() == 25 && n.starts_with("deck-") && n.ends_with(".json")
        && n[5..20].chars().enumerate().all(|(i, c)| if i == 8 { c == '-' } else { c.is_ascii_digit() })
}

/// Backup file names, newest first.
fn backup_names() -> Vec<String> {
    let mut v: Vec<String> = fs::read_dir(backup_dir()).into_iter().flatten().flatten()
        .filter_map(|e| e.file_name().into_string().ok()).filter(|n| backup_name_ok(n)).collect();
    v.sort_unstable_by(|a, b| b.cmp(a));
    v
}

/// Pages plus menus: when the new deck has fewer than the old, something is being taken away.
fn shrinks(old: &[u8], new: &Value) -> bool {
    let count = |d: &Value| d.get("pages").and_then(Value::as_array).map_or(0, |ps| {
        ps.len() + ps.iter().map(|p| p.get("sections").and_then(Value::as_array).map_or(0, Vec::len)).sum::<usize>()
    });
    serde_json::from_slice::<Value>(old).is_ok_and(|o| count(new) < count(&o))
}

/// Held from reading the deck to saving it, by whatever changes it over the network: without it two
/// changes at the same moment (the editor's and the tablet's) could both pass the version check, and
/// one would be lost without a word.
pub fn editing() -> std::sync::MutexGuard<'static, ()> {
    static EDIT: std::sync::Mutex<()> = std::sync::Mutex::new(());
    EDIT.lock().unwrap_or_else(|e| e.into_inner())
}

fn snapshot(old: &[u8], force: bool) {
    let dir = backup_dir();
    if fs::create_dir_all(&dir).is_err() {
        return;
    }
    let names = backup_names();
    let fresh = names.first().and_then(|n| fs::metadata(dir.join(n)).ok()?.modified().ok())
        .is_some_and(|t| util::now_secs().saturating_sub(util::secs(t)) < BACKUP_EVERY);
    if fresh && !force {
        return;
    }
    // the same deck is there already (a restore just kept it)
    if names.first().and_then(|n| fs::read(dir.join(n)).ok()).is_some_and(|b| b == old) {
        return;
    }
    // names go by the second, and one that is there is never written over: wait for the next second
    let mut made = Err(std::io::ErrorKind::AlreadyExists.into());
    for _ in 0..30 {
        let (y, mo, d, h, mi, s) = util::local_time();
        let name = format!("deck-{y:04}{mo:02}{d:02}-{h:02}{mi:02}{s:02}.json");
        made = fs::OpenOptions::new().write(true).create_new(true).open(dir.join(name));
        match &made {
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => std::thread::sleep(std::time::Duration::from_millis(100)),
            _ => break,
        }
    }
    if !made.is_ok_and(|mut f| std::io::Write::write_all(&mut f, old).is_ok()) {
        crate::log!("couldn't write a backup of the deck");
        return;
    }
    for n in backup_names().into_iter().skip(BACKUP_KEEP) {
        let _ = fs::remove_file(dir.join(n));
    }
}

/// [{name, time "2026-12-07 18:12:34", pages, menus, buttons}], newest first.
pub fn backups_json() -> Value {
    let list: Vec<Value> = backup_names().into_iter().map(|n| {
        let d = fs::read(backup_dir().join(&n)).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).unwrap_or(Value::Null);
        let pages = d.get("pages").and_then(Value::as_array).cloned().unwrap_or_default();
        let grids = pages.iter().flat_map(|p| {
            let secs = p.get("sections").and_then(Value::as_array).cloned().unwrap_or_default();
            if secs.is_empty() { vec![p.clone()] } else { secs }
        });
        let buttons: usize = grids.map(|g| g.get("buttons").and_then(Value::as_array).map_or(0, |b| b.iter().filter(|x| !x.is_null()).count())).sum();
        let menus: usize = pages.iter().map(|p| p.get("sections").and_then(Value::as_array).map_or(0, Vec::len)).sum();
        let s = &n[5..20];
        let time = format!("{}-{}-{} {}:{}:{}", &s[0..4], &s[4..6], &s[6..8], &s[9..11], &s[11..13], &s[13..15]);
        json!({"name": n, "time": time, "pages": pages.len(), "menus": menus, "buttons": buttons})
    }).collect();
    json!({"ok": true, "backups": list})
}

/// Puts a backup back as deck.json (the current file is backed up first, so this can be undone too).
pub fn restore_backup(name: &str) -> Res<()> {
    if !backup_name_ok(name) {
        return Err(crate::tr!("백업 이름이 잘못됐어요", "Not a backup name"));
    }
    let bytes = fs::read(backup_dir().join(name)).msg()?;
    let deck: Value = serde_json::from_slice(&bytes).msg()?;
    if let Ok(cur) = fs::read(util::path("deck.json")) {
        snapshot(&cur, true);
    }
    save_deck(&deck)
}

// ---------------------------------------------------------------- saving

pub fn save_deck(new: &Value) -> Res<()> {
    let pages = new.get("pages").and_then(Value::as_array).ok_or_else(|| crate::tr!("pages가 없어요", "No pages"))?;
    for p in pages {
        if !p.is_object() || util::s(p, "name").is_empty() {
            return Err(crate::tr!("페이지 이름이 비었어요", "A page has no name"));
        }
        let ty = p.get("type").and_then(Value::as_str).unwrap_or("buttons");
        if ty == "buttons" && p.get("buttons").is_some_and(|b| !b.is_array()) {
            return Err(crate::tr!("buttons 형식이 잘못됐어요", "buttons is not in the right format"));
        }
        for sec in p.get("sections").and_then(Value::as_array).into_iter().flatten() {
            if !sec.is_object() || sec.get("buttons").is_some_and(|b| !b.is_array()) {
                return Err(crate::tr!("메뉴 형식이 잘못됐어요", "A menu is not in the right format"));
            }
        }
    }
    let text = serde_json::to_string_pretty(new).msg()? + "\n";
    let _w = util::CFG_WRITE.lock();
    let p = util::path("deck.json");
    if let Ok(old) = fs::read(&p) {
        // also before the first save that turns pages of the old kind into widgets
        let old_kind = serde_json::from_slice::<Value>(&old).is_ok_and(|o| crate::tabedit::is_old(&o));
        snapshot(&old, old_kind || shrinks(&old, new));
        fs::write(util::path("deck.json.bak"), old).msg()?;
    }
    // a name of its own: dustdeck-cli may be saving at the same moment
    let tmp = util::path(&format!("deck.json.{}.tmp", std::process::id()));
    let done = fs::write(&tmp, text).msg().and_then(|_| fs::rename(&tmp, &p).msg());
    if done.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    done
}

pub fn save_icon(b64: &str) -> Res<String> {
    use base64::Engine;
    let raw = b64.rsplit(',').next().unwrap_or("");
    let data = base64::engine::general_purpose::STANDARD.decode(raw.trim()).msg()?;
    if !data.starts_with(b"\x89PNG") || data.len() > 2_000_000 {
        return Err(crate::tr!("PNG 이미지만 올릴 수 있어요", "Only PNG images can be uploaded"));
    }
    let dir = util::path("icons");
    fs::create_dir_all(&dir).msg()?;
    let name = format!("{}.png", &util::md5_hex(&data)[..12]);
    fs::write(dir.join(&name), data).msg()?;
    Ok(name)
}

pub fn icon_names() -> Vec<String> {
    let mut v: Vec<String> = fs::read_dir(util::path("icons"))
        .map(|rd| rd.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect())
        .unwrap_or_default();
    v.sort();
    v
}

/// The pictures a set of pages uses ("icon": "img:abc.png" anywhere in them), as base64, for a
/// page export that works on another PC.
pub fn export_images(pages: &Value) -> Value {
    use base64::Engine;
    fn walk(v: &Value, out: &mut Vec<String>) {
        match v {
            Value::Object(m) => {
                for (k, x) in m {
                    if let (true, Some(n)) = (k == "icon", x.as_str().and_then(|s| s.strip_prefix("img:"))) {
                        if !out.iter().any(|o| o == n) {
                            out.push(n.to_string());
                        }
                    }
                    walk(x, out);
                }
            }
            Value::Array(a) => a.iter().for_each(|x| walk(x, out)),
            _ => {}
        }
    }
    let mut names = vec![];
    walk(pages, &mut names);
    let mut out = serde_json::Map::new();
    for n in names {
        let ok = n.len() == 16 && n.ends_with(".png") && n[..12].chars().all(|c| c.is_ascii_hexdigit());
        let data = ok.then(|| fs::read(util::path("icons").join(&n)).or_else(|_| fs::read(util::path("appicons").join(&n))).ok()).flatten();
        if let Some(d) = data {
            out.insert(n, Value::String(base64::engine::general_purpose::STANDARD.encode(d)));
        }
    }
    Value::Object(out)
}

/// Saves the pictures of an imported page file; answers {old name: new name}.
pub fn import_images(images: &Value) -> Res<Value> {
    let mut map = serde_json::Map::new();
    if let Some(m) = images.as_object() {
        if m.len() > 500 {
            return Err(crate::tr!("그림이 너무 많아요", "Too many pictures"));
        }
        for (old, b64) in m {
            let name = save_icon(b64.as_str().unwrap_or(""))?;
            map.insert(old.clone(), Value::String(name));
        }
    }
    Ok(Value::Object(map))
}
