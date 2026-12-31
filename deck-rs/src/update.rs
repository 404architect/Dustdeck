//! New version notice. Once a day (and shortly after start) asks GitHub for the latest release;
//! when it is newer than this build, the tray says so once, and the editor and the tablet show it.
//! Nothing is downloaded until the user picks "Update" in the tray menu (update_now): then the
//! release zip replaces the program files in place (deck.json and the other files of the user's
//! are not in the zip) and the new version starts.
//! Off with deck.json "updateCheck": false, and always off in the Store package (the Store updates it).

use crate::util;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const REPO: &str = "404architect/dustdeck";

/// The newer release, if there is one: (version, page).
static NEWER: Mutex<Option<(String, String)>> = Mutex::new(None);
/// An update is being downloaded or put in place.
static BUSY: AtomicBool = AtomicBool::new(false);

pub fn busy() -> bool {
    BUSY.load(Ordering::Relaxed)
}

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
                                &crate::tr!("트레이 아이콘 메뉴에서 바로 업데이트할 수 있어요. 눌러서 바뀐 점 보기", "Update from the tray icon's menu. Click to see what's new"),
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

/// The tray's "Update" / "Check for updates": asks GitHub now, and when there is a newer version
/// downloads it, puts it in place and restarts into it. Says how it went in a balloon.
pub fn update_now() {
    if BUSY.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(|| {
        let result = (|| -> Result<Option<String>, String> {
            let Some((v, url)) = check()? else { return Ok(None) };
            *NEWER.lock().unwrap() = Some((v.clone(), url));
            install(&v)?;
            Ok(Some(v))
        })();
        match result {
            Ok(Some(v)) => {
                crate::log!("updated to {v}: restarting");
                restart();
            }
            Ok(None) => {
                *NEWER.lock().unwrap() = None;
                crate::tray::balloon(
                    &crate::tr!("최신 버전이에요", "You're up to date"),
                    &crate::tr!("지금 쓰는 {v}이 가장 새 버전이에요", "{v} is the latest version", v = env!("CARGO_PKG_VERSION")),
                );
            }
            Err(e) => {
                crate::log!("update failed: {e}");
                crate::tray::balloon(&crate::tr!("업데이트하지 못했어요", "Couldn't update"), &e);
            }
        }
        BUSY.store(false, Ordering::SeqCst);
    });
}

/// Files a finished update left behind: the old exes, renamed because a running exe can't be
/// overwritten. Called at every start (the old process is gone by then).
pub fn clean_up() {
    if let Ok(list) = std::fs::read_dir(util::base()) {
        for e in list.flatten() {
            if e.file_name().to_string_lossy().ends_with(".exe.old") {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
}

#[cfg(windows)]
fn install(v: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use std::path::Path;
    let base = util::base().to_path_buf();
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    // a build run from deck-rs/target finds its files elsewhere: replacing them would mix things up
    if exe.parent() != Some(base.as_path()) {
        return Err(crate::tr!("개발용 빌드는 업데이트하지 않아요", "A development build is not updated"));
    }
    // the release's zip for Windows
    let body = get("api.github.com", &format!("/repos/{REPO}/releases/latest"))?;
    let rel: Value = serde_json::from_slice(&body).map_err(|e| format!("bad reply: {e}"))?;
    let asset = rel.get("assets").and_then(Value::as_array).into_iter().flatten()
        .find(|a| a.get("name").and_then(Value::as_str).is_some_and(|n| n.ends_with("-windows-x64.zip")))
        .filter(|a| a.get("browser_download_url").and_then(Value::as_str).is_some_and(|u| u.starts_with(&format!("https://github.com/{REPO}/releases/download/"))))
        .ok_or_else(|| crate::tr!("새 버전의 파일을 찾지 못했어요", "The new version's file was not found"))?;
    let digest = asset.get("digest").and_then(Value::as_str).unwrap_or_default().to_ascii_lowercase();
    let asset = util::s(asset, "browser_download_url").to_string();
    let r = crate::net::download(&asset, 120)?;
    if r.status != 200 || !r.body.starts_with(b"PK") {
        return Err(crate::tr!("다운로드하지 못했어요 ({})", "Download failed ({})", r.status));
    }
    // the file GitHub has, whole and unchanged
    {
        use sha2::Digest;
        let got: String = sha2::Sha256::digest(&r.body).iter().map(|b| format!("{b:02x}")).collect();
        if digest != format!("sha256:{got}") {
            return Err(crate::tr!("받은 파일이 원본과 달라요. 잠시 뒤 다시 해 주세요", "The download doesn't match the original. Try again later"));
        }
    }
    // unpack next to the program (same drive, and somewhere it can surely write if it can update)
    let work = base.join(".update");
    let _ = std::fs::remove_dir_all(&work);
    std::fs::create_dir_all(&work).map_err(|e| e.to_string())?;
    let zip = work.join("update.zip");
    std::fs::write(&zip, &r.body).map_err(|e| e.to_string())?;
    let tar = std::env::var("SystemRoot").map(|r| Path::new(&r).join("System32").join("tar.exe")).unwrap_or_else(|_| "tar.exe".into());
    let ok = std::process::Command::new(tar).arg("-xf").arg(&zip).arg("-C").arg(&work)
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .status().map(|s| s.success()).unwrap_or(false);
    let src = work.join(format!("Dustdeck-{v}"));
    if !ok || !src.join("dustdeck.exe").is_file() || !src.join("web").join("index.html").is_file() {
        let _ = std::fs::remove_dir_all(&work);
        return Err(crate::tr!("받은 파일을 풀지 못했어요", "Couldn't unpack the download"));
    }
    // a running exe can be renamed but not overwritten: move the old ones aside first
    let mut moved = vec![];
    for name in ["dustdeck.exe", "dustdeck-cli.exe"] {
        let (cur, old) = (base.join(name), base.join(format!("{name}.old")));
        if cur.is_file() && src.join(name).is_file() {
            let _ = std::fs::remove_file(&old);
            if let Err(e) = std::fs::rename(&cur, &old) {
                undo(&moved);
                let _ = std::fs::remove_dir_all(&work);
                return Err(crate::tr!("프로그램 파일을 바꿀 수 없어요: {e}", "Can't replace the program files: {e}"));
            }
            moved.push((cur, old));
        }
    }
    if let Err(e) = copy_tree(&src, &base) {
        undo(&moved);
        let _ = std::fs::remove_dir_all(&work);
        return Err(crate::tr!("새 파일을 넣지 못했어요: {e}", "Couldn't put the new files in place: {e}"));
    }
    let _ = std::fs::remove_dir_all(&work);
    Ok(())
}

#[cfg(not(windows))]
fn install(_v: &str) -> Result<(), String> {
    Err(crate::tr!("macOS에서는 다운로드 페이지에서 받아 주세요", "On macOS, download it from the release page"))
}

/// Puts the renamed exes back after a failed update.
#[cfg(windows)]
fn undo(moved: &[(std::path::PathBuf, std::path::PathBuf)]) {
    for (cur, old) in moved {
        let _ = std::fs::remove_file(cur);
        let _ = std::fs::rename(old, cur);
    }
}

#[cfg(windows)]
fn copy_tree(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        let dst = to.join(e.file_name());
        if e.file_type()?.is_dir() {
            copy_tree(&e.path(), &dst)?;
        } else {
            std::fs::copy(e.path(), &dst)?;
        }
    }
    Ok(())
}

/// Ends this process and starts the new exe a moment later, once the port is free. A small
/// hidden cmd does the starting, so any new version comes up cleanly, also one that does not
/// know to wait (it would see the port busy and only open the editor).
fn restart() {
    let exe = util::base().join(if cfg!(windows) { "dustdeck.exe" } else { "dustdeck" });
    #[cfg(windows)]
    let started = {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("cmd.exe")
            .raw_arg(format!("/c ping -n 3 127.0.0.1 >nul & start \"\" \"{}\" --after-update", exe.display()))
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .spawn()
    };
    #[cfg(not(windows))]
    let started = std::process::Command::new(&exe).arg("--after-update").spawn();
    match started {
        Ok(_) => {
            crate::tray::remove_icon();
            #[cfg(windows)]
            crate::fps::stop_session();
            std::process::exit(0);
        }
        Err(e) => crate::tray::balloon(
            &crate::tr!("업데이트했어요", "Updated"),
            &crate::tr!("새 버전을 켜지 못했어요. Dustdeck을 다시 실행해 주세요 ({e})", "Couldn't start the new version. Please start Dustdeck again ({e})"),
        ),
    }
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
